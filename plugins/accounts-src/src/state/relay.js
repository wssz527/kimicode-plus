import { computeRelayWaitTarget, formatShortResetTime, relayAlternateAccounts, relayCandidates, relayQuotaFresh } from "../model/quota.js";
import { createHandledEntries } from "../model/handled.js";
import { relayAccountName, relayCurrentAccount, relayEntries, relayStillWaiting } from "../model/recovery.js";
import {
  buildSwitchBindingParams,
  dispatchAccountSwitched,
  formatError,
  isConfirmationStaleError,
  mountFloating,
  preflightAccount,
  readAccounts,
  readAction,
} from "../services/accounts.js";
import { flushDisposers } from "../ui/common.js";
import { mountRelayCard } from "../ui/relay-card.js";
import { createRelayPreferences } from "./preferences.js";

let freshReadSequence = 0;
const freshParams = () => ({ accountsRead: ++freshReadSequence });

// accounts.list includes the current account when it is still eligible.
// Recheck before both a switch and a separate continuation after queuing.
function coreAllowsRelay(state, accountId) {
  const candidates = state?.relay?.candidates;
  return !Array.isArray(candidates) || candidates.some(candidate => candidate?.accountId === accountId);
}

const CONFIRMED_CONTINUE_STATUSES = new Set([
  "ok", "confirmed", "delivered", "sent", "continued", "succeeded", "success", "started", "resumed", "completed",
]);
const ADVANCED_CONTINUE_STATUSES = new Set([
  ...CONFIRMED_CONTINUE_STATUSES, "already_advanced", "alreadyadvanced", "advanced",
]);
const ACCOUNT_STATE_EVENTS = new Set([
  "account.switched", "account.switch_queued",
  "account.logged_out", "account.signed_out", "account.vault_locked",
]);

function nonEmptyTurnId(value) {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function hasOwn(obj, key) {
  return Boolean(obj && typeof obj === "object" && Object.hasOwn(obj, key));
}

function currentAccountIdOf(state) {
  return state?.currentAccountId || state?.accounts?.find(account => account.current)?.id || "";
}

function sameCurrentAccount(a, b) {
  if (!a || !b || a.identity !== b.identity) return false;
  if (a.userId && b.userId && a.userId !== b.userId) return false;
  if (a.workspaceId && b.workspaceId && a.workspaceId !== b.workspaceId) return false;
  return true;
}

function currentMatches(state, target) {
  if (!state || !target || state.signedIn === false) return false;
  const savedId = currentAccountIdOf(state);
  const savedAccount = savedId ? state?.accounts?.find(account => account.id === savedId) : undefined;
  const profileUserId = state?.currentProfile?.userId || "";
  const savedUserId = savedAccount?.userId || "";
  const userId = profileUserId || savedUserId;
  const profileWorkspaceId = state?.currentProfile?.workspaceId || "";
  const savedWorkspaceId = savedAccount?.workspaceId || "";
  if (target.id && savedId && target.id !== savedId) return false;
  if (target.userId && profileUserId && profileUserId !== target.userId) return false;
  if (target.userId && savedUserId && savedUserId !== target.userId) return false;
  if (target.workspaceId && profileWorkspaceId && profileWorkspaceId !== target.workspaceId) return false;
  if (target.workspaceId && savedWorkspaceId && savedWorkspaceId !== target.workspaceId) return false;
  if (target.userId && userId) return target.userId === userId;
  return Boolean(target.id && target.id === savedId);
}

function accountMatchesTarget(account, target) {
  if (!account || typeof account !== "object" || !target?.id) return false;
  if (account.id !== target.id) return false;
  if (target.userId && account.userId && account.userId !== target.userId) return false;
  if (target.workspaceId && account.workspaceId && account.workspaceId !== target.workspaceId) return false;
  return true;
}

function eventMatchesTarget(event, target) {
  if (!event || !target?.id) return false;
  const eventId = event.accountId || event.account?.id || "";
  if (eventId !== target.id) return false;
  if (event.accountId && event.account?.id && event.accountId !== event.account.id) return false;
  const eventUserId = event.userId || event.account?.userId || "";
  if (target.userId && eventUserId && eventUserId !== target.userId) return false;
  const eventWorkspaceId = event.workspaceId || event.account?.workspaceId || "";
  if (target.workspaceId && eventWorkspaceId && eventWorkspaceId !== target.workspaceId) return false;
  return true;
}

function isTargetInvalid(target, latestTarget, preflight) {
  return !latestTarget || latestTarget.status === "relogin_required" || latestTarget.quota?.status === "auth_rejected"
    || latestTarget.credentialSaved === false || Boolean(preflight?.requiresLogin)
    || Boolean(target.userId && latestTarget.userId !== target.userId)
    || Boolean(target.userId && preflight?.target?.userId && preflight.target.userId !== target.userId)
    || Boolean(latestTarget.userId && preflight?.target?.userId && latestTarget.userId !== preflight.target.userId)
    || Boolean(target.workspaceId && latestTarget.workspaceId && latestTarget.workspaceId !== target.workspaceId)
    || Boolean(target.workspaceId && preflight?.target?.workspaceId && preflight.target.workspaceId !== target.workspaceId);
}

function entryMatches(original, current) {
  if (!original || !current || !current.waiting) return false;
  if (current.sessionId !== original.sessionId || current.key !== original.key) return false;
  if (original.turnId && current.turnId && current.turnId !== original.turnId) return false;
  if (original.contextRevision && current.contextRevision && current.contextRevision !== original.contextRevision) return false;
  return true;
}

function sessionMatchesEntry(session, original) {
  if (!session || session.archived || !original) return false;
  const sessionTurnId = session.turnId ?? session.turn_id ?? session.latestTurnId ?? session.lastTurnId;
  if (original.turnId && sessionTurnId && String(sessionTurnId) !== String(original.turnId)) return false;
  const sessionRev = session.contextRevision ?? session.context_revision;
  if (original.contextRevision && sessionRev && String(sessionRev) !== String(original.contextRevision)) return false;
  return true;
}

function classifyContinueReceipt(result, flow, target, { allowNoPositive = false } = {}) {
  if (!result || typeof result !== "object" || Array.isArray(result)) {
    return { kind: "unconfirmed", reason: "续跑回执异常" };
  }
  const err = result.continueError || result.error || result.failure;
  if (err) return { kind: "unconfirmed", reason: formatError(err) };
  const sessionIds = [result.id, result.sessionId, result.session_id, result.turn?.sessionId, result.turn?.session_id];
  if (sessionIds.some(id => id && id !== flow.entry.sessionId)) {
    return { kind: "unconfirmed", reason: "续跑回执会话与原会话不一致" };
  }
  if ((target?.id && [result.accountId, result.account_id].some(id => id && id !== target.id))
      || (target?.userId && [result.accountUserId, result.account_user_id].some(id => id && id !== target.userId))) {
    return { kind: "unconfirmed", reason: "续跑回执账号与目标账号不一致" };
  }
  if (result.unknown === true || result.deliveryUnknown === true || result.continueUnknown === true
      || result.uncertain === true || result.ambiguous === true || result.unconfirmed === true
      || result.failed === true || result.cancelled === true || result.canceled === true
      || result.skipped === true || result.rejected === true) {
    return { kind: "unconfirmed", reason: "续跑送达状态未知或失败" };
  }
  if (hasOwn(result, "alreadyAdvanced") && result.alreadyAdvanced !== undefined && typeof result.alreadyAdvanced !== "boolean") {
    return { kind: "unconfirmed", reason: "续跑回执字段异常" };
  }
  const isAdvanced = result.alreadyAdvanced === true;
  const allowedStatuses = isAdvanced ? ADVANCED_CONTINUE_STATUSES : CONFIRMED_CONTINUE_STATUSES;
  for (const field of [result.status, result.continueStatus, result.deliveryStatus, result.delivery]) {
    if (field === undefined) continue;
    if (typeof field !== "string" || !allowedStatuses.has(field.trim().toLowerCase())) {
      return { kind: "unconfirmed", reason: `续跑状态未确认（${typeof field === "string" && field.trim() ? field.trim() : "异常"}）` };
    }
  }
  for (const key of ["ok", "continued", "delivered", "sent"]) {
    if (!hasOwn(result, key) || result[key] === undefined) continue;
    if (typeof result[key] !== "boolean") {
      return { kind: "unconfirmed", reason: "续跑回执字段异常" };
    }
  }
  if (result.ok === false || result.submitted === false || result.accepted === false
      || result.started === false || result.resumed === false) {
    return { kind: "unconfirmed", reason: "续跑未确认送达" };
  }
  if (isAdvanced) {
    if (result.continued === true || result.delivered === true || result.sent === true) {
      return { kind: "unconfirmed", reason: "续跑回执状态互相矛盾" };
    }
    return { kind: "alreadyAdvanced" };
  }
  if (result.continued === false || result.delivered === false || result.sent === false) {
    return { kind: "unconfirmed", reason: "续跑未确认送达" };
  }
  const turnIds = [
    nonEmptyTurnId(result.turnId),
    nonEmptyTurnId(result.turn_id),
    nonEmptyTurnId(result.turn?.id),
    nonEmptyTurnId(result.turn?.turnId),
    nonEmptyTurnId(result.turn?.turn_id),
  ].filter(Boolean);
  if (new Set(turnIds).size > 1) {
    return { kind: "unconfirmed", reason: "续跑回执回合标识互相矛盾" };
  }
  const hasPositive = result.continued === true || result.delivered === true
    || result.sent === true || result.ok === true || turnIds.length > 0;
  if (hasPositive || allowNoPositive) return { kind: "delivered" };
  return { kind: "unconfirmed", reason: "续跑回执缺少确认信息" };
}

function inspectInlineContinue(details, flow, target) {
  if (!details || typeof details !== "object") return { kind: "none" };
  if (details.continueError) return { kind: "unconfirmed", reason: formatError(details.continueError) };
  if (details.deliveryUnknown === true || details.continueUnknown === true
      || details.uncertain === true || details.ambiguous === true || details.unconfirmed === true) {
    return { kind: "unconfirmed", reason: "续跑送达状态未知" };
  }
  const isTopAdvanced = details.alreadyAdvanced === true;
  const allowedStatuses = isTopAdvanced ? ADVANCED_CONTINUE_STATUSES : CONFIRMED_CONTINUE_STATUSES;
  for (const field of [details.continueStatus, details.deliveryStatus, details.delivery]) {
    if (field === undefined) continue;
    if (typeof field !== "string" || !allowedStatuses.has(field.trim().toLowerCase())) {
      return { kind: "unconfirmed", reason: `续跑状态未确认（${typeof field === "string" && field.trim() ? field.trim() : "异常"}）` };
    }
  }
  const hasContinued = hasOwn(details, "continued") && details.continued !== undefined;
  const hasResult = hasOwn(details, "continueResult") && details.continueResult !== undefined;
  const hasAdvanced = hasOwn(details, "alreadyAdvanced") && details.alreadyAdvanced !== undefined;
  const hasAttempted = details.continueAttempted === true;
  if (!hasContinued && !hasResult && !hasAdvanced && !hasAttempted) return { kind: "none" };

  if (hasContinued && typeof details.continued !== "boolean") {
    return { kind: "unconfirmed", reason: "续跑回执字段异常" };
  }
  if (hasAdvanced && typeof details.alreadyAdvanced !== "boolean") {
    return { kind: "unconfirmed", reason: "续跑回执字段异常" };
  }
  if (isTopAdvanced && details.continued === true) {
    return { kind: "unconfirmed", reason: "续跑回执状态互相矛盾" };
  }

  if (hasResult) {
    const classified = classifyContinueReceipt(details.continueResult, flow, target, {
      allowNoPositive: details.continued === true,
    });
    if (classified.kind === "unconfirmed") return classified;
    if (classified.kind === "alreadyAdvanced") {
      if (details.continued === true) return { kind: "unconfirmed", reason: "续跑回执状态互相矛盾" };
      return classified;
    }
    if (isTopAdvanced) return { kind: "unconfirmed", reason: "续跑回执状态互相矛盾" };
    if (hasContinued && details.continued !== true) return { kind: "unconfirmed", reason: "续跑未确认送达" };
    return { kind: "delivered" };
  }

  if (isTopAdvanced) return { kind: "alreadyAdvanced" };
  if (details.continued === true) return { kind: "delivered" };
  return { kind: "unconfirmed", reason: "续跑未确认送达" };
}

export function createRelayController(ctx, styles, transactions, refreshQuotas) {
  const subscriptions = [];
  const handled = createHandledEntries();
  const abort = new AbortController();
  let checked = new Set();
  let entries = [];
  let latestSnapshot;
  let snapshotGeneration = 0;
  let recoveryGeneration = 0;
  let accountGeneration = 0;
  let autoJob;
  let manualJob;
  let draining = false;
  let disposed = false;
  let card;
  let floating;
  let viewGeneration = 0;
  let renderCard;

  const prefs = createRelayPreferences(ctx.storage, (key, value) => {
    if (key !== "enabled") return;
    if (value) void check(true);
    else if (card?.phase === "confirm" || card?.phase === "checking" || card?.phase === "result") dismiss();
    else collapse();
  });

  function updateEntries(snapshot) {
    const next = relayEntries(snapshot);
    const currentKeys = new Set(next.filter(entry => entry.waiting).map(entry => entry.key));
    handled.prune(entries, currentKeys);
    checked = new Set([...checked].filter(key => currentKeys.has(key)));
    entries = next;
  }

  function requestSnapshot(params) {
    const generation = ++snapshotGeneration;
    const request = readAction(ctx.core, "recovery.get", params, abort.signal).then(snapshot => {
      if (!disposed && generation === snapshotGeneration) updateEntries(snapshot);
      return snapshot;
    });
    latestSnapshot = request;
    return request;
  }

  async function readLatestSnapshot(params) {
    let request = requestSnapshot(params);
    while (!disposed) {
      try {
        const snapshot = await request;
        if (request === latestSnapshot) return snapshot;
      } catch (cause) {
        if (request === latestSnapshot) throw cause;
      }
      request = latestSnapshot;
    }
  }

  async function freshAccountState(shouldStop) {
    while (!disposed && !shouldStop?.()) {
      const generation = accountGeneration;
      const state = await readAccounts(ctx.core, abort.signal, freshParams());
      if (shouldStop?.()) return undefined;
      if (generation === accountGeneration) return state;
    }
  }
  const readSessions = () => readAction(ctx.core, "sessions.list", freshParams(), abort.signal);
  const active = flow => !disposed && card === flow;

  function collapse() {
    ++viewGeneration;
    const view = floating;
    floating = undefined;
    renderCard = undefined;
    view?.dispose();
    if (card?.phase === "result" && !card.retry && !card.keep) card = undefined;
  }

  function dismiss(remember = false) {
    if (remember && card) handled.add(card.entry.key);
    collapse();
    card = undefined;
    if (remember && !disposed) void check();
  }

  function showCard(flow) {
    if (!active(flow)) return false;
    if (floating) return true;
    const generation = ++viewGeneration;
    const isCurrent = () => active(flow) && generation === viewGeneration;
    const handle = mountFloating(ctx, isCurrent, element => {
      const view = mountRelayCard(ctx, styles, element, flow, {
        canEdit: () => isCurrent() && flow.phase === "confirm",
        collapse: () => { if (isCurrent()) collapse(); },
        dismiss: () => { if (isCurrent() && flow.phase === "result") dismiss(true); },
        ignore: () => { if (isCurrent() && flow.phase === "confirm") dismiss(true); },
        confirm: wait => { if (isCurrent()) return confirmSwitch(flow, wait); },
        requestForceConfirm: () => {
          const targetId = flow.candidate?.account?.id;
          if (!isCurrent() || flow.phase !== "confirm" || !flow.canQueue
              || flow.preflight?.canForceSwitch !== true || flow.preflight?.target?.id !== targetId) return;
          flow.forceConfirmPending = true;
          setPhase(flow, "confirm", "请二次确认是否仍然立即切换：受影响会话后续步骤将改用新账号，进行中的流式请求不保证不受影响。", "warning");
        },
        cancelForceConfirm: () => {
          if (!isCurrent() || flow.phase !== "confirm" || !flow.forceConfirmPending) return;
          flow.forceConfirmPending = false;
          setPhase(flow, "confirm", "有会话仍在运行，建议排队等待空闲后切号。", "warning");
        },
        confirmForce: () => {
          const targetId = flow.candidate?.account?.id;
          if (isCurrent() && flow.phase === "confirm" && flow.canQueue && flow.forceConfirmPending
              && flow.preflight?.canForceSwitch === true && flow.preflight?.target?.id === targetId) {
            return confirmSwitch(flow, false, true);
          }
        },
        retry: () => { if (isCurrent() && flow.phase === "result" && flow.retry) return continueSession(flow); },
      });
      if (!view) return;
      renderCard = view.render;
      return () => {
        if (renderCard === view.render) renderCard = undefined;
        view.dispose();
      };
    }, true);
    if (!isCurrent() || (!handle.mounted && !renderCard)) {
      handle.dispose();
      return false;
    }
    floating = handle;
    return true;
  }

  async function inspect(manual, startRecoveryGen = recoveryGeneration) {
    const isStaleAuto = () => !manual && (recoveryGeneration !== startRecoveryGen || Boolean(manualJob));
    const abandonStaleAuto = () => {
      if (!manualJob && !autoJob) void check();
      return { message: "撞限状态已更新，正在重新检查。" };
    };
    if ((card?.phase === "confirm" || card?.keep || card?.retry) && !entries.some(entry => entryMatches(card.entry, entry))) {
      finish(card, "原会话已离开本次撞限等待。", "info", { handledResult: true });
    }
    if (card) {
      if (manual && !floating) {
        const opened = showCard(card);
        return { opened, message: opened ? "已重新打开本次撞限接力。" : "当前无法显示撞限接力确认卡。" };
      }
      return { opened: Boolean(floating), message: floating ? card.message : "接力已收起，可通过「立即检查撞限接力」打开。" };
    }
    const pending = entries.filter(entry => entry.waiting && !handled.has(entry.key) && (manual || !checked.has(entry.key)));
    if (!pending.length) return { message: "没有新的会话等待撞限接力。" };
    let state = await freshAccountState(isStaleAuto);
    if (disposed || card) return {};
    if (isStaleAuto()) return abandonStaleAuto();
    if (!state) return {};
    const startAccountGen = accountGeneration;
    if (state.vaultUnlocked !== true) return { message: "解锁凭据库后可检查接力账号。" };
    if (state.pendingSwitch || state.addFlow?.active) return { message: "请先完成当前的切号或登录流程。" };
    const source = relayCurrentAccount(state);
    const sourceAccountId = currentAccountIdOf(state);
    const sourceBindingEpoch = state.bindingEpoch || 0;
    if (!source) return { message: "请先登录 Kimi Code 账号。" };
    if (relayAlternateAccounts(state).some(account => !relayQuotaFresh(account.quota, Date.now()))) {
      try {
        await refreshQuotas();
      } catch (cause) {
        if (!disposed) ctx.log?.("warn", `刷新接力账号额度失败：${formatError(cause)}`);
      }
      if (disposed || card) return {};
      if (isStaleAuto()) return abandonStaleAuto();
      state = await freshAccountState(isStaleAuto);
      if (disposed || card) return {};
      if (isStaleAuto()) return abandonStaleAuto();
      if (!state) return {};
    }
    const settings = await prefs.getPrefs();
    if (disposed || card) return {};
    if (isStaleAuto()) return abandonStaleAuto();
    const current = relayCurrentAccount(state);
    const currentId = currentAccountIdOf(state);
    if (!settings.enabled || accountGeneration !== startAccountGen || state.vaultUnlocked !== true
        || state.pendingSwitch || state.addFlow?.active
        || (sourceBindingEpoch && state.bindingEpoch && state.bindingEpoch !== sourceBindingEpoch)
        || !sameCurrentAccount(current, source)
        || (sourceAccountId && currentId && sourceAccountId !== currentId)) {
      return { message: "账号状态已变化，请重新检查。" };
    }
    const candidates = relayCandidates(state, Date.now());
    const wanted = new Set(pending.map(entry => entry.key));
    const focused = ctx.activeSessionId?.();
    const available = entries.filter(entry => entry.waiting && wanted.has(entry.key) && !handled.has(entry.key));
    const entry = available.find(item => item.sessionId === focused) || available[0];
    if (!entry) return { message: "会话已离开本次撞限等待。" };
    if (!candidates.length) {
      const waitTarget = computeRelayWaitTarget(state, Date.now());
      for (const item of available) checked.add(item.key);
      if (waitTarget?.known && waitTarget.waitUntil) {
        const timeStr = formatShortResetTime(waitTarget.waitUntil);
        const winLabel = waitTarget.blockingWindow ? `${waitTarget.blockingWindow}预计 ${timeStr} 重置` : `预计 ${timeStr} 重置`;
        return {
          waitTarget,
          message: `暂无立即可切换的账号。最早可等待「${waitTarget.label || waitTarget.accountId}」（${winLabel}，届时将先刷新额度确认）。`,
        };
      }
      return {
        waitTarget,
        message: "暂无符合安全接力条件的可用账号（需具备可用额度、非未知窗口且允许切换）。请等待额度恢复或添加账号后重试。",
      };
    }
    card = {
      entry, source, sourceAccountId, sourceBindingEpoch: state.bindingEpoch || 0,
      candidates, candidate: candidates[0], autoContinue: settings.autoContinueAfterSwitch,
      phase: "confirm", message: "确认前会核对目标账号和原会话。你可以选择切号后续跑。",
    };
    const opened = showCard(card);
    if (!opened) dismiss();
    return { opened, message: opened ? "已找到可接力账号。" : "当前无法显示撞限接力确认卡。" };
  }

  async function drain() {
    while (!disposed && (manualJob || autoJob)) {
      const manual = Boolean(manualJob);
      const job = manualJob || autoJob;
      if (manual) manualJob = undefined;
      else autoJob = undefined;
      try {
        const settings = await prefs.getPrefs();
        if (!settings.enabled || disposed) {
          job.resolve({ message: "撞限接力提示已关闭。" });
          continue;
        }
        const startRecoveryGen = recoveryGeneration;
        await readLatestSnapshot(manual ? { force: true } : {});
        if (disposed) {
          job.resolve({});
          continue;
        }
        if (!manual && (recoveryGeneration !== startRecoveryGen || manualJob)) {
          if (!manualJob && !autoJob) void check();
          job.resolve({ message: "撞限状态已更新，正在重新检查。" });
          continue;
        }
        job.resolve(await inspect(manual, startRecoveryGen));
      } catch (cause) {
        const message = `检查撞限接力失败：${formatError(cause)}`;
        if (!disposed) ctx.log?.("warn", message);
        job.resolve({ message });
      }
    }
    draining = false;
  }

  function check(manual = false) {
    if (disposed) return Promise.resolve({});
    let job = manual ? manualJob : autoJob;
    if (!job) {
      let resolve;
      const promise = new Promise(done => { resolve = done; });
      job = { promise, resolve };
      if (manual) manualJob = job;
      else autoJob = job;
    }
    if (!draining) {
      draining = true;
      void Promise.resolve().then(drain);
    }
    return job.promise;
  }

  function setPhase(flow, phase, message, tone = "info") {
    flow.phase = phase;
    flow.message = message;
    flow.tone = tone;
    if (card === flow) renderCard?.();
  }

  function finish(flow, message, tone, { retry = false, handledResult = false, keep = false } = {}) {
    flow.retry = retry;
    flow.keep = keep;
    flow.forceConfirmPending = false;
    flow.canQueue = false;
    flow.canQueueTargetId = undefined;
    flow.queuedAt = undefined;
    if (handledResult) handled.add(flow.entry.key);
    setPhase(flow, "result", message, tone);
    if (!floating && !retry && !keep && card === flow) card = undefined;
  }

  async function continueSession(flow, existingRelease, { fromSwitch = false } = {}) {
    if (!active(flow)) {
      existingRelease?.();
      return;
    }
    const release = existingRelease || transactions.acquire("relay-continue");
    if (!release) {
      finish(flow, "另一项账号操作正在进行。你仍可回到原会话或稍后重试。", "warning", { retry: true });
      return;
    }
    const target = flow.candidate.account;
    const currentName = `当前账号「${relayAccountName(target)}」`;
    const accountChangedBefore = fromSwitch && Boolean(flow.accountChanged);
    flow.retry = false;
    flow.accountChanged = false;
    setPhase(flow, "continuing", `${currentName}，正在核对原会话并准备续跑…`);
    let submitted = false;
    let alreadyAdvanced = false;
    try {
      let recGen = recoveryGeneration;
      let [snapshot, sessions] = await Promise.all([readLatestSnapshot(freshParams()), readSessions()]);
      let accountState = await freshAccountState();
      let acctGen = accountGeneration;
      if (!active(flow)) return;
      if (recoveryGeneration !== recGen) {
        recGen = recoveryGeneration;
        [snapshot, sessions] = await Promise.all([readLatestSnapshot(freshParams()), readSessions()]);
        if (!active(flow)) return;
      }
      if (accountGeneration !== acctGen) {
        acctGen = accountGeneration;
        accountState = await freshAccountState();
        if (!active(flow)) return;
      }
      const session = sessions?.items?.find(item => item.id === flow.entry.sessionId);
      const latestEntry = relayEntries(snapshot).find(item => entryMatches(flow.entry, item));
      if (!sessionMatchesEntry(session, flow.entry) || !relayStillWaiting(snapshot, flow.entry.key) || !latestEntry) {
        finish(flow, `${currentName}。原会话已离开本次撞限等待，请查看会话进度。`, "info", { handledResult: true });
        return;
      }
      if (accountChangedBefore || flow.accountChanged
          || !currentMatches(accountState, target)
          || (fromSwitch && flow.postSwitchBindingEpoch && accountState.bindingEpoch
            && accountState.bindingEpoch !== flow.postSwitchBindingEpoch)
          || accountState.vaultUnlocked === false
          || accountState.pendingSwitch || accountState.addFlow?.active) {
        finish(flow, `当前账号「${relayCurrentAccount(accountState)?.name || "未登录"}」与接力目标不同或已变化。请核对账号后回到原会话或重试续跑。`, "warning", { retry: true });
        return;
      }
      const latestTarget = accountState.accounts?.find(account => account.id === target.id);
      if ((Array.isArray(accountState.accounts) && accountState.accounts.length > 0 && !latestTarget)
          || (latestTarget && (latestTarget.status === "relogin_required" || latestTarget.quota?.status === "auth_rejected"
            || latestTarget.credentialSaved === false
            || (target.userId && latestTarget.userId && latestTarget.userId !== target.userId)
            || (target.workspaceId && latestTarget.workspaceId && latestTarget.workspaceId !== target.workspaceId)))) {
        finish(flow, `${currentName}。目标账号状态已变化，请核对账号后重试。`, "warning", { retry: true });
        return;
      }
      if (!coreAllowsRelay(accountState, target.id)) {
        finish(flow, `${currentName}。当前额度或接力条件已变化，请刷新额度后重试。`, "warning", { retry: true });
        return;
      }
      if (session.busy || session.main_turn_active || (session.pending_interaction && session.pending_interaction !== "none")) {
        throw new Error("原会话正在运行或等待处理");
      }
      const params = {
        id: flow.entry.sessionId,
        expectedAccountId: target.id || "",
        expectedAccountUserId: target.userId || "",
      };
      if (flow.entry.contextRevision) params.expectedContextRevision = flow.entry.contextRevision;
      if (flow.entry.turnId) params.expectedTurnId = flow.entry.turnId;
      if (flow.bindingEpoch > 0) params.expectedBindingEpoch = flow.bindingEpoch;
      const result = await ctx.core.request("sessions.continue", params);
      if (!active(flow)) return;
      const receiptOutcome = classifyContinueReceipt(result, flow, target);
      if (receiptOutcome.kind === "unconfirmed") {
        finish(flow, `续跑未确认：${receiptOutcome.reason}。原会话仍可打开，请先查看进度，再决定是否重试。`, "warning", { retry: true });
        return;
      }
      submitted = receiptOutcome.kind === "delivered";
      alreadyAdvanced = receiptOutcome.kind === "alreadyAdvanced";
      const endingState = await freshAccountState();
      if (!active(flow)) return;
      const accountChanged = flow.accountChanged || !currentMatches(endingState, target);
      const receipt = submitted ? "续跑请求已送达原会话。" : "原会话已推进或离开本次撞限等待。";
      const endingName = relayCurrentAccount(endingState)?.name || "未登录";
      finish(flow, `当前账号「${endingName}」。${receipt}${accountChanged ? "账号已再次变化，请查看原会话。" : ""}`,
        accountChanged ? "warning" : "success", { handledResult: true });
    } catch (cause) {
      if (!active(flow)) return;
      if (submitted) {
        finish(flow, "续跑已送达原会话。当前账号未核实，请查看原会话和账号列表。", "warning", { handledResult: true });
      } else if (alreadyAdvanced) {
        finish(flow, "原会话已推进或离开本次撞限等待。当前账号未核实，请查看原会话和账号列表。", "warning", { handledResult: true });
      } else {
        finish(flow, `续跑未确认：${formatError(cause)}。原会话仍可打开，请先查看进度，再决定是否重试。`, "warning", { retry: true });
      }
    } finally {
      release();
    }
  }

  async function completeSwitch(flow, details, fromEvent = false, existingRelease) {
    if (!active(flow)) {
      existingRelease?.();
      return;
    }
    if (!fromEvent) dispatchAccountSwitched();
    flow.backupWarning = details.backupCleanupWarning;
    flow.forceConfirmPending = false;
    flow.canQueue = false;
    flow.canQueueTargetId = undefined;
    flow.queuedAt = undefined;
    if (details.bindingEpoch) {
      flow.bindingEpoch = details.bindingEpoch;
      flow.postSwitchBindingEpoch = details.bindingEpoch;
    }
    const target = flow.candidate.account;
    if (flow.autoContinue) {
      const inline = inspectInlineContinue(details, flow, target);
      if (inline.kind === "unconfirmed") {
        setPhase(flow, "continuing", "切号已生效，正在复核当前登录账号…");
        try {
          const endingState = await freshAccountState();
          if (!active(flow)) return;
          const endingName = relayCurrentAccount(endingState)?.name || "未登录";
          finish(flow, `当前账号「${endingName}」，切号已生效，但续跑未确认：${inline.reason}。原会话仍可打开，请先查看进度，再决定是否重试。`,
            "warning", { retry: true });
        } catch {
          if (active(flow)) finish(flow, `切号已生效，但续跑未确认：${inline.reason}。原会话仍可打开，请先查看进度。`, "warning", { retry: true });
        } finally {
          existingRelease?.();
        }
        return;
      }
      if (inline.kind === "delivered" || inline.kind === "alreadyAdvanced") {
        setPhase(flow, "continuing", "切号已生效，正在复核当前登录账号…");
        const delivered = inline.kind === "delivered";
        try {
          const endingState = await freshAccountState();
          if (!active(flow)) return;
          const accountChanged = flow.accountChanged || !currentMatches(endingState, target);
          const endingName = relayCurrentAccount(endingState)?.name || "未登录";
          const receipt = delivered ? "续跑请求已送达原会话。" : "原会话已推进或离开本次撞限等待。";
          finish(flow, `当前账号「${endingName}」。${receipt}${accountChanged ? "账号已再次变化，请查看原会话。" : ""}`,
            accountChanged ? "warning" : "success", { handledResult: true });
        } catch {
          if (active(flow)) {
            finish(flow, delivered
              ? "续跑已送达原会话。当前账号未核实，请查看原会话和账号列表。"
              : "原会话已推进或离开本次撞限等待。当前账号未核实，请查看原会话和账号列表。",
            "warning", { handledResult: true });
          }
        } finally {
          existingRelease?.();
        }
        return;
      }
      return continueSession(flow, existingRelease, { fromSwitch: true });
    }
    try {
      setPhase(flow, "continuing", "切号已提交，正在复核当前登录账号…");
      const state = await freshAccountState();
      if (!active(flow)) return;
      const name = relayCurrentAccount(state)?.name || "未登录";
      const matches = currentMatches(state, target) && !flow.accountChanged;
      finish(flow, `当前账号「${name}」。${matches ? "已切换账号，可打开原会话手动继续。" : "当前账号已变化，请核对后再继续。"}`,
        matches ? "success" : "warning", { keep: true });
    } catch (cause) {
      if (active(flow)) finish(flow, `切号已提交，当前账号未核实。${formatError(cause)}。请回到原会话查看。`, "warning", { keep: true });
    } finally {
      existingRelease?.();
    }
  }

  function queuedEvent(flow, event) {
    if (!active(flow) || flow.phase !== "queued") return;
    const target = flow.candidate.account;
    const targetId = target.id;
    const eventQueuedAt = event.queuedAt ?? event.pendingSwitch?.queuedAt;
    if (event.type === "account.switched" && eventMatchesTarget(event, target)
        && (!flow.queuedAt || !eventQueuedAt || eventQueuedAt === flow.queuedAt)) {
      void completeSwitch(flow, event, true);
    } else if (event.type === "account.switch_failed"
        && ((event.accountId || event.account?.id) === targetId || (!event.accountId && !event.account?.id))) {
      if (flow.queuedAt && eventQueuedAt && eventQueuedAt < flow.queuedAt) return;
      flow.preflight = null;
      flow.canQueue = false;
      flow.canQueueTargetId = undefined;
      flow.forceConfirmPending = false;
      flow.queuedAt = undefined;
      setPhase(flow, "confirm", `排队切号失败：${formatError(event.error)}。可重新确认。`, "danger");
    } else if (event.type === "account.switch_cancelled" || event.type === "account.switched"
        || (event.type === "account.switch_queued" && (
          event.pendingSwitch?.targetId !== targetId
          || (target.userId && event.pendingSwitch?.targetUserId && event.pendingSwitch.targetUserId !== target.userId)
          || (target.workspaceId && event.pendingSwitch?.targetWorkspaceId && event.pendingSwitch.targetWorkspaceId !== target.workspaceId)
          || (flow.queuedAt && event.pendingSwitch?.queuedAt > flow.queuedAt)
        ))) {
      if (event.type === "account.switch_cancelled" && flow.queuedAt && eventQueuedAt && eventQueuedAt < flow.queuedAt) return;
      flow.preflight = null;
      flow.canQueue = false;
      flow.canQueueTargetId = undefined;
      flow.forceConfirmPending = false;
      flow.queuedAt = undefined;
      setPhase(flow, "confirm", "排队切号已取消或被替换。可重新核对后继续。", "warning");
    }
  }

  async function confirmSwitch(flow, waitUntilIdle = false, forceConfirm = false) {
    const target = flow?.candidate?.account;
    if (!active(flow) || !target?.id || flow.phase !== "confirm"
        || (waitUntilIdle && !flow.canQueue)
        || (forceConfirm && (!flow.canQueue || !flow.forceConfirmPending))) return;
    if ((waitUntilIdle || forceConfirm) && flow.canQueueTargetId && flow.canQueueTargetId !== target.id) {
      flow.preflight = null;
      flow.canQueue = false;
      flow.canQueueTargetId = undefined;
      flow.forceConfirmPending = false;
      setPhase(flow, "confirm", "目标账号已变化，请重新确认后再切换。", "warning");
      return;
    }
    const release = transactions.acquire("relay-switch");
    if (!release) {
      setPhase(flow, "confirm", "另一项账号操作正在进行，请稍后确认。", "warning");
      return;
    }
    let releaseHere = true;
    const confirmedPreflight = forceConfirm ? flow.preflight : null;
    flow.accountChanged = false;
    setPhase(flow, "checking", `正在核对目标账号「${relayAccountName(target)}」和原会话…`);
    const retry = (message, tone = "warning") => setPhase(flow, "confirm", message, tone);
    try {
      const sessions = await readSessions();
      if (!active(flow)) return;
      const session = sessions?.items?.find(item => item.id === flow.entry.sessionId);
      if (!sessionMatchesEntry(session, flow.entry)) {
        finish(flow, "原会话已离开本次撞限等待，请查看会话进度。", "info", { handledResult: true });
        return;
      }
      const preflight = await preflightAccount(ctx.core, target.id, { model: session?.model, signal: abort.signal });
      if (!active(flow)) return;
      let recGen = recoveryGeneration;
      let [snapshot, state] = await Promise.all([readLatestSnapshot(freshParams()), freshAccountState()]);
      let acctGen = accountGeneration;
      const settings = await prefs.getPrefs();
      if (!active(flow)) return;
      if (!settings.enabled) {
        dismiss();
        return;
      }
      if (recoveryGeneration !== recGen) {
        recGen = recoveryGeneration;
        snapshot = await readLatestSnapshot(freshParams());
        if (!active(flow)) return;
      }
      if (accountGeneration !== acctGen) {
        acctGen = accountGeneration;
        state = await freshAccountState();
        if (!active(flow)) return;
      }
      const latestTarget = state.accounts?.find(account => account.id === target.id);
      const latestEntry = relayEntries(snapshot).find(item => entryMatches(flow.entry, item));
      if (!sessionMatchesEntry(session, flow.entry) || !relayStillWaiting(snapshot, flow.entry.key) || !latestEntry) {
        finish(flow, "原会话已离开本次撞限等待，请查看会话进度。", "info", { handledResult: true });
        return;
      }
      const current = relayCurrentAccount(state);
      const currentId = currentAccountIdOf(state);
      const sourcePrincipalMismatch = Boolean(
        preflight.sourcePrincipal && (
          (flow.source.userId && preflight.sourcePrincipal.userId && preflight.sourcePrincipal.userId !== flow.source.userId)
          || (flow.source.workspaceId && preflight.sourcePrincipal.workspaceId
            && preflight.sourcePrincipal.workspaceId !== flow.source.workspaceId)
        ),
      );
      if (flow.accountChanged || !sameCurrentAccount(current, flow.source)
          || (flow.sourceAccountId && currentId && flow.sourceAccountId !== currentId)
          || sourcePrincipalMismatch
          || preflight.target.current || latestTarget?.current || state.currentAccountId === target.id) {
        flow.preflight = null;
        flow.canQueue = false;
        flow.canQueueTargetId = undefined;
        flow.forceConfirmPending = false;
        retry("当前账号已变化。请核对账号，原会话仍可打开。");
        return;
      }
      if (state.pendingSwitch || state.addFlow?.active) {
        flow.forceConfirmPending = false;
        retry("请先完成当前的切号或登录流程，再确认接力。");
        return;
      }
      if (forceConfirm && confirmedPreflight && (
        (confirmedPreflight.bindingEpoch && preflight.bindingEpoch && confirmedPreflight.bindingEpoch !== preflight.bindingEpoch)
        || confirmedPreflight.target?.id !== preflight.target?.id
        || (confirmedPreflight.target?.userId && preflight.target?.userId && confirmedPreflight.target.userId !== preflight.target.userId)
        || (confirmedPreflight.sourcePrincipal?.userId && preflight.sourcePrincipal?.userId
          && confirmedPreflight.sourcePrincipal.userId !== preflight.sourcePrincipal.userId)
      )) {
        flow.preflight = preflight;
        flow.forceConfirmPending = false;
        retry("确认信息已过期（账号绑定周期已变化），已刷新预检，请重新确认后再切换。");
        return;
      }
      if (preflight.bindingEpoch && state.bindingEpoch && preflight.bindingEpoch !== state.bindingEpoch) {
        flow.preflight = null;
        flow.canQueue = false;
        flow.canQueueTargetId = undefined;
        flow.forceConfirmPending = false;
        retry("确认信息已过期（账号绑定周期已变化），请重新确认后再切换。");
        return;
      }
      const latestBindingEpoch = preflight.bindingEpoch || state.bindingEpoch || 0;
      if ((flow.sourceBindingEpoch || confirmedPreflight?.bindingEpoch) && !latestBindingEpoch) {
        flow.forceConfirmPending = false;
        retry("无法核实账号绑定周期，请刷新账号后重新确认。");
        return;
      }
      if (flow.sourceBindingEpoch && latestBindingEpoch !== flow.sourceBindingEpoch) {
        flow.sourceBindingEpoch = latestBindingEpoch;
        flow.preflight = null;
        flow.canQueue = false;
        flow.canQueueTargetId = undefined;
        flow.forceConfirmPending = false;
        retry("确认信息已过期（账号绑定周期已变化），请重新确认后再切换。");
        return;
      }
      flow.preflight = preflight;
      if (preflight.bindingEpoch) flow.bindingEpoch = preflight.bindingEpoch;
      else if (state.bindingEpoch) flow.bindingEpoch = state.bindingEpoch;
      const busy = Boolean(preflight.busySessions?.length)
        || (preflight.canSwitch === false && Boolean(preflight.impactItems?.length));
      const locked = !state.vaultUnlocked || !preflight.vaultUnlocked;
      const expired = isTargetInvalid(target, latestTarget, preflight);
      if (!locked && !expired && !coreAllowsRelay(state, target.id)) {
        flow.canQueue = false;
        flow.canQueueTargetId = undefined;
        flow.forceConfirmPending = false;
        retry("目标账号的额度或接力条件已变化，请刷新额度后重新确认。");
        return;
      }
      flow.canQueue = busy && !locked && !expired && preflight.canForceSwitch === true;
      flow.canQueueTargetId = flow.canQueue ? target.id : undefined;
      if (locked || expired || (!(preflight.canSwitch && !busy) && !((waitUntilIdle || forceConfirm) && flow.canQueue))) {
        flow.forceConfirmPending = false;
        retry(locked ? "加密凭据库已锁定，请解锁后重试。" : expired ? "接力账号已失效，请在账号管理中重新登录。"
          : flow.canQueue ? "有会话仍在运行，建议「排队等待空闲后切号」；若确需立即切换可点「仍然立即切换」。"
          : "目标账号暂无法切换，请重新检查。");
        return;
      }
      flow.events = [];
      setPhase(flow, waitUntilIdle ? "queueing" : "switching", waitUntilIdle
        ? "正在提交排队切号…" : `正在切换到「${relayAccountName(target)}」…`);
      const bindingSource = confirmedPreflight || preflight;
      const bindingParams = buildSwitchBindingParams(bindingSource, state, { includeWhenMissing: forceConfirm });
      const switchPayload = {
        id: target.id,
        ...bindingParams,
        ...(session?.model ? { activeModel: session.model } : {}),
      };
      if (forceConfirm) {
        switchPayload.force = true;
        switchPayload.confirmForce = true;
        switchPayload.expectedSessionId = flow.entry.sessionId;
        switchPayload.expectedContextRevision = flow.entry.contextRevision || "";
        switchPayload.expectedTurnId = flow.entry.turnId || "";
        if (flow.autoContinue && flow.entry.turnId) switchPayload.continueTurnId = flow.entry.turnId;
      } else if (waitUntilIdle) {
        switchPayload.waitUntilIdle = true;
        if (flow.entry.sessionId) switchPayload.expectedSessionId = flow.entry.sessionId;
        if (flow.entry.contextRevision) switchPayload.expectedContextRevision = flow.entry.contextRevision;
        if (flow.entry.turnId) switchPayload.expectedTurnId = flow.entry.turnId;
      } else if (Object.keys(bindingParams).length > 0 && flow.entry.sessionId) {
        switchPayload.expectedSessionId = flow.entry.sessionId;
        if (flow.entry.contextRevision) switchPayload.expectedContextRevision = flow.entry.contextRevision;
        if (flow.entry.turnId) switchPayload.expectedTurnId = flow.entry.turnId;
        if (flow.autoContinue && flow.entry.turnId) switchPayload.continueTurnId = flow.entry.turnId;
      }
      const result = await ctx.core.request("accounts.switch", switchPayload);
      if (!active(flow)) return;
      const switchClean = Boolean(result && typeof result === "object" && !result.error
        && result.unknown !== true && result.deliveryUnknown !== true);
      const switchedTarget = switchClean && result.switched === true && result.queued !== true
        && accountMatchesTarget(result.account, target);
      const queuedTarget = waitUntilIdle && switchClean && result.queued === true && result.switched !== true
        && result.pendingSwitch?.targetId === target.id
        && !(target.userId && result.pendingSwitch?.targetUserId && result.pendingSwitch.targetUserId !== target.userId)
        && !(target.workspaceId && result.pendingSwitch?.targetWorkspaceId && result.pendingSwitch.targetWorkspaceId !== target.workspaceId);
      if (switchedTarget) {
        if (waitUntilIdle) {
          for (const event of flow.events.splice(0)) {
            if (event.type === "account.switched" && !eventMatchesTarget(event, target)) flow.accountChanged = true;
          }
        }
        releaseHere = false;
        // The submitted payload proves that continuation was requested even
        // when the switch response omits all optional continuation fields.
        const receipt = switchPayload.continueTurnId ? { ...result, continueAttempted: true } : result;
        await completeSwitch(flow, receipt, false, release);
      } else if (queuedTarget) {
        flow.forceConfirmPending = false;
        flow.queuedAt = result.pendingSwitch.queuedAt;
        setPhase(flow, "queued", `已排队切换到「${relayAccountName(target)}」，会话空闲后执行切号。`);
        releaseHere = false;
        release();
        for (const event of flow.events.splice(0)) {
          if (!active(flow)) break;
          if (flow.phase === "queued") queuedEvent(flow, event);
          else if (event.type === "account.switched" && !eventMatchesTarget(event, target)) flow.accountChanged = true;
        }
      } else {
        flow.preflight = null;
        flow.canQueue = false;
        flow.canQueueTargetId = undefined;
        flow.forceConfirmPending = false;
        flow.events = [];
        retry("切号结果未确认。请先在账号管理中核对当前账号。");
      }
    } catch (cause) {
      if (!active(flow)) return;
      flow.events = [];
      if (isConfirmationStaleError(cause)) {
        flow.forceConfirmPending = false;
        flow.preflight = null;
        flow.canQueue = false;
        flow.canQueueTargetId = undefined;
        try {
          const sessions = await readSessions();
          if (!active(flow)) return;
          const session = sessions?.items?.find(item => item.id === flow.entry.sessionId);
          if (!sessionMatchesEntry(session, flow.entry)) {
            finish(flow, "原会话已离开本次撞限等待，请查看会话进度。", "info", { handledResult: true });
            return;
          }
          const [freshPreflight, snapshot, state] = await Promise.all([
            preflightAccount(ctx.core, target.id, { model: session?.model, signal: abort.signal }),
            readLatestSnapshot(freshParams()),
            freshAccountState(),
          ]);
          if (!active(flow)) return;
          const refreshedEntry = relayEntries(snapshot).find(item => entryMatches(flow.entry, item));
          if (!sessionMatchesEntry(session, flow.entry) || !relayStillWaiting(snapshot, flow.entry.key) || !refreshedEntry) {
            finish(flow, "原会话已离开本次撞限等待，请查看会话进度。", "info", { handledResult: true });
            return;
          }
          const latestCurrent = relayCurrentAccount(state);
          const latestCurrentId = currentAccountIdOf(state);
          const latestTarget = state.accounts?.find(account => account.id === target.id);
          if (!sameCurrentAccount(latestCurrent, flow.source)
              || (flow.sourceAccountId && latestCurrentId && flow.sourceAccountId !== latestCurrentId)
              || freshPreflight.target?.current || latestTarget?.current || state.currentAccountId === target.id) {
            retry("当前账号已变化，确认信息已过期。请核对账号，原会话仍可打开。", "warning");
            return;
          }
          flow.entry = refreshedEntry;
          flow.preflight = freshPreflight;
          if (freshPreflight.bindingEpoch || state.bindingEpoch) {
            flow.sourceBindingEpoch = freshPreflight.bindingEpoch || state.bindingEpoch;
          }
          if (freshPreflight.bindingEpoch) flow.bindingEpoch = freshPreflight.bindingEpoch;
          else if (state.bindingEpoch) flow.bindingEpoch = state.bindingEpoch;
          const busyNow = Boolean(freshPreflight.busySessions?.length)
            || (freshPreflight.canSwitch === false && Boolean(freshPreflight.impactItems?.length));
          const lockedNow = !state.vaultUnlocked || !freshPreflight.vaultUnlocked;
          const expiredNow = isTargetInvalid(target, latestTarget, freshPreflight);
          flow.canQueue = busyNow && !lockedNow && !expiredNow && freshPreflight.canForceSwitch === true;
          flow.canQueueTargetId = flow.canQueue ? target.id : undefined;
          retry(`确认信息已过期，已刷新最新预检：${formatError(cause)}。请重新核对并确认。`, "warning");
        } catch {
          if (active(flow)) retry(`确认信息已过期：${formatError(cause)}。请重新核对后再切换。`, "warning");
        }
      } else if (cause?.code === "ACCOUNT_SWITCH_BUSY") {
        flow.preflight = null;
        flow.forceConfirmPending = false;
        flow.canQueue = true;
        flow.canQueueTargetId = target.id;
        retry(`核对后有新任务开始运行。${formatError(cause)}`);
      } else {
        flow.preflight = null;
        flow.forceConfirmPending = false;
        flow.canQueue = false;
        flow.canQueueTargetId = undefined;
        retry(`切号失败：${formatError(cause)}。原会话仍可打开。`, "danger");
      }
    } finally {
      if (releaseHere) release();
    }
  }

  const onRecovery = snapshot => {
    if (disposed || !snapshot || typeof snapshot !== "object") return;
    ++recoveryGeneration;
    if (snapshot.type === "recovery.rate_limited" || snapshot.type === "recovery.resumed"
        || entries.some(entry => entry.waiting) || relayEntries(snapshot).some(entry => entry.waiting)) void check();
  };
  const onAccounts = event => {
    if (disposed || !event) return;
    if (ACCOUNT_STATE_EVENTS.has(event.type)) ++accountGeneration;
    if (!card) return;
    if (card.phase === "queueing") {
      if (typeof event.type === "string" && event.type.startsWith("account.switch")) card.events.push(event);
    } else if (card.phase === "queued") queuedEvent(card, event);
    else if (event.type === "account.switched") {
      if (["confirm", "checking"].includes(card.phase) || !eventMatchesTarget(event, card.candidate?.account)) {
        card.accountChanged = true;
      }
    }
  };
  const subscribe = ctx.events?.subscribe || ctx.events?.on;
  for (const [scope, listener] of [["recovery", onRecovery], ["accounts", onAccounts]]) {
    try {
      subscriptions.push(subscribe?.call(ctx.events, scope, listener));
    } catch (cause) {
      ctx.log?.("warn", `订阅 ${scope} 事件失败：${formatError(cause)}`);
    }
  }
  const onActiveSession = () => void check();
  globalThis.addEventListener?.("ekd:active-session", onActiveSession);
  subscriptions.push(() => globalThis.removeEventListener?.("ekd:active-session", onActiveSession));
  void check();

  return {
    check,
    getPrefs: prefs.getPrefs,
    savePref: prefs.savePref,
    subscribePrefs: prefs.subscribe,
    dispose() {
      disposed = true;
      abort.abort();
      autoJob?.resolve({});
      manualJob?.resolve({});
      autoJob = undefined;
      manualJob = undefined;
      flushDisposers(subscriptions);
      prefs.dispose();
      dismiss();
      entries = [];
      handled.clear();
      checked.clear();
    },
  };
}

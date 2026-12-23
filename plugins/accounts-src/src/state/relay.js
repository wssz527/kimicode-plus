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

function currentMatches(state, target) {
  const savedId = state?.currentAccountId || state?.accounts?.find(account => account.current)?.id;
  const userId = state?.currentProfile?.userId || state?.accounts?.find(account => account.id === savedId)?.userId;
  if (target.id && savedId && target.id !== savedId) return false;
  if (target.userId && userId) return target.userId === userId;
  return Boolean(target.id && target.id === savedId);
}

export function createRelayController(ctx, styles, transactions, refreshQuotas) {
  const subscriptions = [];
  const handled = createHandledEntries();
  const abort = new AbortController();
  let checked = new Set();
  let entries = [];
  let latestSnapshot;
  let snapshotGeneration = 0;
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

  async function freshAccountState() {
    while (!disposed) {
      const generation = accountGeneration;
      const state = await readAccounts(ctx.core, abort.signal, freshParams());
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
          if (!isCurrent() || flow.phase !== "confirm" || !flow.canQueue || flow.preflight?.canForceSwitch !== true) return;
          flow.forceConfirmPending = true;
          setPhase(flow, "confirm", "请二次确认是否仍然立即切换：受影响会话后续步骤将改用新账号，进行中的流式请求不保证不受影响。", "warning");
        },
        cancelForceConfirm: () => {
          if (!isCurrent() || flow.phase !== "confirm" || !flow.forceConfirmPending) return;
          flow.forceConfirmPending = false;
          setPhase(flow, "confirm", "有会话仍在运行，建议排队等待空闲后切号。", "warning");
        },
        confirmForce: () => {
          if (isCurrent() && flow.phase === "confirm" && flow.canQueue && flow.forceConfirmPending && flow.preflight?.canForceSwitch === true) {
            return confirmSwitch(flow, false, true);
          }
        },
        retry: () => { if (isCurrent() && flow.retry) return continueSession(flow); },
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

  async function inspect(manual) {
    if ((card?.phase === "confirm" || card?.keep || card?.retry) && !entries.some(entry => entry.key === card.entry.key && entry.waiting)) {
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
    let state = await readAccounts(ctx.core, abort.signal);
    if (disposed) return {};
    if (state.vaultUnlocked !== true) return { message: "解锁凭据库后可检查接力账号。" };
    if (state.pendingSwitch || state.addFlow?.active) return { message: "请先完成当前的切号或登录流程。" };
    const source = relayCurrentAccount(state);
    if (!source) return { message: "请先登录 Kimi Code 账号。" };
    if (relayAlternateAccounts(state).some(account => !relayQuotaFresh(account.quota, Date.now()))) {
      try {
        await refreshQuotas();
      } catch (cause) {
        if (!disposed) ctx.log?.("warn", `刷新接力账号额度失败：${formatError(cause)}`);
      }
      if (disposed) return {};
      state = await readAccounts(ctx.core, abort.signal);
    }
    const settings = await prefs.getPrefs();
    if (disposed || !settings.enabled || state.vaultUnlocked !== true || state.pendingSwitch || state.addFlow?.active
        || relayCurrentAccount(state)?.identity !== source.identity) return { message: "账号状态已变化，请重新检查。" };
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
      entry, source, candidates, candidate: candidates[0], autoContinue: settings.autoContinueAfterSwitch,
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
        await readLatestSnapshot(manual ? { force: true } : {});
        job.resolve(disposed ? {} : await inspect(manual));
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
    renderCard?.();
  }

  function finish(flow, message, tone, { retry = false, handledResult = false, keep = false } = {}) {
    flow.retry = retry;
    flow.keep = keep;
    if (handledResult) handled.add(flow.entry.key);
    setPhase(flow, "result", message, tone);
    if (!floating && !retry && !keep) card = undefined;
  }

  async function continueSession(flow, existingRelease) {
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
    flow.retry = false;
    setPhase(flow, "continuing", `${currentName}，正在核对原会话并准备续跑…`);
    let submitted = false;
    try {
      const [snapshot, sessions] = await Promise.all([readLatestSnapshot(freshParams()), readSessions()]);
      const accountState = await freshAccountState();
      if (!active(flow)) return;
      const session = sessions?.items?.find(item => item.id === flow.entry.sessionId);
      if (!session || session.archived || !relayStillWaiting(snapshot, flow.entry.key)) {
        finish(flow, `${currentName}。原会话已离开本次撞限等待，请查看会话进度。`, "info", { handledResult: true });
        return;
      }
      if (!currentMatches(accountState, target) || accountState.pendingSwitch || accountState.addFlow?.active) {
        finish(flow, `当前账号「${relayCurrentAccount(accountState)?.name || "未登录"}」与接力目标不同。请核对账号后回到原会话或重试续跑。`, "warning", { retry: true });
        return;
      }
      if (!coreAllowsRelay(accountState, target.id)) {
        finish(flow, `${currentName}。当前额度或接力条件已变化，请刷新额度后重试。`, "warning", { retry: true });
        return;
      }
      flow.accountChanged = false;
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
      submitted = !result?.alreadyAdvanced;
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
      } else {
        finish(flow, `续跑未确认：${formatError(cause)}。原会话仍可打开，请先查看进度，再决定是否重试。`, "warning", { retry: true });
      }
    } finally {
      release();
    }
  }

  async function completeSwitch(flow, details, fromEvent = false, existingRelease) {
    if (!fromEvent) dispatchAccountSwitched();
    flow.backupWarning = details.backupCleanupWarning;
    flow.forceConfirmPending = false;
    if (details.bindingEpoch) flow.bindingEpoch = details.bindingEpoch;
    if (flow.autoContinue) {
      if (details.continueError) {
        try {
          const endingState = await freshAccountState();
          if (!active(flow)) return;
          const endingName = relayCurrentAccount(endingState)?.name || "未登录";
          finish(flow, `当前账号「${endingName}」，切号已生效，但续跑未确认：${details.continueError}。原会话仍可打开，请先查看进度，再决定是否重试。`,
            "warning", { retry: true });
        } catch {
          if (active(flow)) finish(flow, `切号已生效，但续跑未确认：${details.continueError}。原会话仍可打开，请先查看进度。`, "warning", { retry: true });
        } finally {
          existingRelease?.();
        }
        return;
      }
      if (details.continued === true || details.continueResult?.alreadyAdvanced) {
        try {
          const endingState = await freshAccountState();
          if (!active(flow)) return;
          const target = flow.candidate.account;
          const accountChanged = flow.accountChanged || !currentMatches(endingState, target);
          const endingName = relayCurrentAccount(endingState)?.name || "未登录";
          const receipt = details.continued ? "续跑请求已送达原会话。" : "原会话已推进或离开本次撞限等待。";
          finish(flow, `当前账号「${endingName}」。${receipt}${accountChanged ? "账号已再次变化，请查看原会话。" : ""}`,
            accountChanged ? "warning" : "success", { handledResult: true });
        } catch (cause) {
          if (active(flow)) finish(flow, "续跑已送达原会话。当前账号未核实，请查看原会话和账号列表。", "warning", { handledResult: true });
        } finally {
          existingRelease?.();
        }
        return;
      }
      return continueSession(flow, existingRelease);
    }
    try {
      setPhase(flow, "continuing", "切号已提交，正在复核当前登录账号…");
      const state = await freshAccountState();
      if (!active(flow)) return;
      const name = relayCurrentAccount(state)?.name || "未登录";
      const matches = currentMatches(state, flow.candidate.account) && !flow.accountChanged;
      finish(flow, `当前账号「${name}」。${matches ? "已切换账号，可打开原会话手动继续。" : "当前账号已变化，请核对后再继续。"}`,
        matches ? "success" : "warning", { keep: true });
    } catch (cause) {
      if (active(flow)) finish(flow, `切号已提交，当前账号未核实。${formatError(cause)}。请回到原会话查看。`, "warning", { keep: true });
    } finally {
      existingRelease?.();
    }
  }

  function queuedEvent(flow, event) {
    const targetId = flow.candidate.account.id;
    if (event.type === "account.switched" && event.accountId === targetId) {
      void completeSwitch(flow, event, true);
    } else if (event.type === "account.switch_failed" && event.accountId === targetId) {
      setPhase(flow, "confirm", `排队切号失败：${formatError(event.error)}。可重新确认。`, "danger");
    } else if (event.type === "account.switch_cancelled" || event.type === "account.switched"
        || (event.type === "account.switch_queued" && (event.pendingSwitch?.targetId !== targetId || event.pendingSwitch?.queuedAt > flow.queuedAt))) {
      flow.canQueue = false;
      setPhase(flow, "confirm", "排队切号已取消或被替换。可重新核对后继续。", "warning");
    }
  }

  async function confirmSwitch(flow, waitUntilIdle = false, forceConfirm = false) {
    if (!active(flow) || flow.phase !== "confirm"
        || (waitUntilIdle && !flow.canQueue)
        || (forceConfirm && (!flow.canQueue || !flow.forceConfirmPending))) return;
    const release = transactions.acquire("relay-switch");
    if (!release) {
      setPhase(flow, "confirm", "另一项账号操作正在进行，请稍后确认。", "warning");
      return;
    }
    let releaseHere = true;
    const target = flow.candidate.account;
    const confirmedPreflight = forceConfirm ? flow.preflight : null;
    flow.accountChanged = false;
    setPhase(flow, "checking", `正在核对目标账号「${relayAccountName(target)}」和原会话…`);
    const retry = (message, tone = "warning") => setPhase(flow, "confirm", message, tone);
    try {
      const sessions = await readSessions();
      if (!active(flow)) return;
      const session = sessions?.items?.find(item => item.id === flow.entry.sessionId);
      const preflight = await preflightAccount(ctx.core, target.id, { model: session?.model, signal: abort.signal });
      const [snapshot, state] = await Promise.all([readLatestSnapshot(freshParams()), freshAccountState()]);
      const settings = await prefs.getPrefs();
      if (!active(flow) || !settings.enabled) return;
      const latestTarget = state.accounts?.find(account => account.id === target.id);
      if (!session || session.archived || !relayStillWaiting(snapshot, flow.entry.key)) {
        flow.forceConfirmPending = false;
        finish(flow, "原会话已离开本次撞限等待，请查看会话进度。", "info");
        return;
      }
      if (flow.accountChanged || relayCurrentAccount(state)?.identity !== flow.source.identity || preflight.target.current) {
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
      )) {
        flow.preflight = preflight;
        flow.forceConfirmPending = false;
        retry("确认信息已过期（账号绑定周期已变化），已刷新预检，请重新确认后再切换。");
        return;
      }
      flow.preflight = preflight;
      if (preflight.bindingEpoch) flow.bindingEpoch = preflight.bindingEpoch;
      else if (state.bindingEpoch) flow.bindingEpoch = state.bindingEpoch;
      const busy = Boolean(preflight.busySessions?.length)
        || (preflight.canSwitch === false && Boolean(preflight.impactItems?.length));
      const locked = !state.vaultUnlocked || !preflight.vaultUnlocked;
      const expired = !latestTarget || latestTarget.status === "relogin_required" || latestTarget.quota?.status === "auth_rejected"
        || latestTarget.credentialSaved === false || preflight.requiresLogin || Boolean(target.userId && latestTarget.userId !== target.userId);
      if (!locked && !expired && !coreAllowsRelay(state, target.id)) {
        flow.canQueue = false;
        flow.forceConfirmPending = false;
        retry("目标账号的额度或接力条件已变化，请刷新额度后重新确认。");
        return;
      }
      flow.canQueue = busy && !locked && !expired && preflight.canForceSwitch === true;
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
      if (result?.switched && result.account?.id === target.id) {
        releaseHere = false;
        await completeSwitch(flow, result, false, release);
      } else if (waitUntilIdle && result?.queued && result.pendingSwitch?.targetId === target.id) {
        flow.forceConfirmPending = false;
        flow.queuedAt = result.pendingSwitch.queuedAt;
        setPhase(flow, "queued", `已排队切换到「${relayAccountName(target)}」，会话空闲后执行切号。`);
        releaseHere = false;
        release();
        for (const event of flow.events.splice(0)) {
          if (flow.phase !== "queued") break;
          queuedEvent(flow, event);
        }
      } else {
        flow.forceConfirmPending = false;
        retry("切号结果未确认。请先在账号管理中核对当前账号。");
      }
    } catch (cause) {
      if (!active(flow)) return;
      if (isConfirmationStaleError(cause)) {
        flow.forceConfirmPending = false;
        flow.preflight = null;
        flow.canQueue = false;
        try {
          const sessions = await readSessions();
          if (!active(flow)) return;
          const session = sessions?.items?.find(item => item.id === flow.entry.sessionId);
          const [freshPreflight, snapshot, state] = await Promise.all([
            preflightAccount(ctx.core, target.id, { model: session?.model, signal: abort.signal }),
            readLatestSnapshot(freshParams()),
            freshAccountState(),
          ]);
          if (!active(flow)) return;
          const refreshedEntries = relayEntries(snapshot);
          const refreshedEntry = refreshedEntries.find(item => item.sessionId === flow.entry.sessionId && item.waiting)
            || refreshedEntries.find(item => item.key === flow.entry.key && item.waiting);
          if (!session || session.archived || !refreshedEntry) {
            finish(flow, "原会话已离开本次撞限等待，请查看会话进度。", "info", { handledResult: true });
            return;
          }
          flow.entry = refreshedEntry;
          flow.source = relayCurrentAccount(state) || flow.source;
          flow.preflight = freshPreflight;
          if (freshPreflight.bindingEpoch) flow.bindingEpoch = freshPreflight.bindingEpoch;
          else if (state.bindingEpoch) flow.bindingEpoch = state.bindingEpoch;
          const busyNow = Boolean(freshPreflight.busySessions?.length)
            || (freshPreflight.canSwitch === false && Boolean(freshPreflight.impactItems?.length));
          flow.canQueue = busyNow && Boolean(state.vaultUnlocked && freshPreflight.vaultUnlocked) && freshPreflight.canForceSwitch === true;
          retry(`确认信息已过期，已刷新最新预检：${formatError(cause)}。请重新核对并确认。`, "warning");
        } catch {
          if (active(flow)) retry(`确认信息已过期：${formatError(cause)}。请重新核对后再切换。`, "warning");
        }
      } else if (cause?.code === "ACCOUNT_SWITCH_BUSY") {
        flow.preflight = null;
        flow.forceConfirmPending = false;
        flow.canQueue = true;
        retry(`核对后有新任务开始运行。${formatError(cause)}`);
      } else {
        flow.forceConfirmPending = false;
        retry(`切号失败：${formatError(cause)}。原会话仍可打开。`, "danger");
      }
    } finally {
      if (releaseHere) release();
    }
  }

  const onRecovery = snapshot => {
    if (disposed || !snapshot || typeof snapshot !== "object") return;
    if (snapshot.type === "recovery.rate_limited" || snapshot.type === "recovery.resumed"
        || entries.some(entry => entry.waiting) || relayEntries(snapshot).some(entry => entry.waiting)) void check();
  };
  const onAccounts = event => {
    if (disposed || !event) return;
    if (event.type === "account.switched") ++accountGeneration;
    if (!card) return;
    if (card.phase === "queueing") {
      if (typeof event.type === "string" && event.type.startsWith("account.switch")) card.events.push(event);
    } else if (card.phase === "queued") queuedEvent(card, event);
    else if (event.type === "account.switched") {
      const expectedId = ["confirm", "checking"].includes(card.phase) ? null : card.candidate.account.id;
      if (event.accountId !== expectedId) card.accountChanged = true;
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

import { requestApprove } from '../services/approvals.js';
import { probeGuardCAS, readSharedRevocation, persistSharedRevocation, removeSharedRevocation } from '../services/revocations.js';
import { DURATION_OPTIONS, DEFAULT_DURATION_MINUTES, PRESETS, PRESET_ORDER, sanitizeCustomPrefixes, compilePassRules, MAX_CUSTOM_INPUT_BYTES } from '../model/policy.js';
import { normalizePath, isAbsolutePath, isRootPath, isWindowsPath } from '../model/path.js';
import { evaluateApproval, extractCandidatePaths, extractPendingApprovals } from '../model/approval.js';
import { errorText, firstNonEmptyString, firstNonEmptyRawString, utf8ByteLength } from '../model/text.js';
import { SAFETY_POLL_MS, formatClock } from './expiry.js';
import { readRevocationTombstones, persistRevocationTombstone } from './revocation.js';
import { PASS_STORAGE_PREFIX, passGuardStorageKey, STORAGE_AUDIT_LOG, STORAGE_FORM_PREFS, MAX_AUDIT_ENTRIES, isActiveGuard, normalizeStoredPass, serializePass, normalizeAuditList, revokeGuard, updateGuard } from '../services/guard-store.js';
import { STYLE_ATTR, STYLE_VALUE, applyThemeToElement, createStyleRegistry } from '../ui/dom.js';
import { KEY_ICON_PATH } from '../ui/icons.js';
import { createToolbar } from '../ui/toolbar.js';
import { createPanel } from '../ui/panel.js';
const PLUGIN_ID = "kimicode-plus.pass";
const COMMAND_OPEN = "kimicode-plus.pass.open";
const COMMAND_REVOKE = "kimicode-plus.pass.revoke";

let passIssueNonce = 0;

function makeUniquePassId(sessionId, issuedAt) {
  passIssueNonce += 1;
  const rand = (globalThis.crypto?.randomUUID?.() || `${Math.random().toString(36).slice(2, 10)}${passIssueNonce.toString(36)}`)
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 12);
  return `${sessionId}:${issuedAt}:${rand}`;
}


async function activate(ctx) {
  let disposed = false;
  const cleanupHandles = [];
  const activeTimeouts = new Set();
  const themedRoots = new Set();
  const panelRenderers = new Set();
  const toolbarRenderers = new Set();
  const styleRegistry = createStyleRegistry();

  let panelHandle = null;
  let tickTimer = null;
  let safetyPollTimer = null;
  let sessionMetaSeq = 0;
  let storageCAS = "unknown";
  const uncertainStore = new Set();

  const passes = new Map();
  const countdownViews = new Map();
  const issueInProgress = new Set();
  const unverifiedGuards = new Map();
  const pendingRevocations = new Map();
  const sessionMetaCache = new Map();
  const inFlightApprovals = new Set();
  const approvedInteractions = new Set();
  const uncertainApprovals = new Set();
  const blockedInteractions = new Set();
  const checkingSessions = new Set();
  const pendingRecheckSessions = new Set();
  let storageWriteChain = Promise.resolve();

  function enqueueStorageWrite(label, writeFn) {
    const run = storageWriteChain.then(writeFn).then(() => ({ ok: true, label })).catch(cause => ({
      ok: false,
      label,
      error: cause,
    }));
    storageWriteChain = run.then(() => {});
    return run;
  }

  const state = {
    currentSessionId: "",
    loadingSession: false,
    sessionError: "",
    notice: "",
    noticeTone: "neutral",
    auditLog: [],
    auditFilter: "all",
    form: {
      presets: new Set(["tests", "readonly"]),
      customCheck: sanitizeCustomPrefixes(""),
      durationMinutes: DEFAULT_DURATION_MINUTES,
      customText: "",
    },
  };

  function refreshCustomCheck(cwd = sessionMetaCache.get(state.currentSessionId)?.cwd || "") {
    state.form.customCheck = sanitizeCustomPrefixes(state.form.customText, cwd ? { windows: isWindowsPath(cwd) } : {});
  }

  function trackCleanup(handle) {
    if (handle) cleanupHandles.push(handle);
  }

  function scheduleTimeout(fn, delayMs) {
    if (disposed) return null;
    const id = setTimeout(() => {
      activeTimeouts.delete(id);
      if (!disposed) fn();
    }, delayMs);
    activeTimeouts.add(id);
    return id;
  }

  function getActiveSessionId(eventDetail) {
    const fromEvent = typeof eventDetail === "string"
      ? eventDetail.trim()
      : (eventDetail && typeof eventDetail === "object"
          ? firstNonEmptyString(eventDetail.sessionId, eventDetail.id)
          : "");
    const fromCtx = firstNonEmptyString(
      typeof ctx?.activeSessionId === "function" ? ctx.activeSessionId() : "",
      typeof ctx?.sessions?.activeId === "function" ? ctx.sessions.activeId() : "",
    );
    return fromEvent || fromCtx;
  }

  function getActivePass(sessionId, nowMs = Date.now()) {
    const pass = passes.get(sessionId);
    return storageCAS === "ready" && pass && nowMs < pass.expiresAt && !pendingRevocations.has(pass.passId) ? pass : null;
  }

  function reconcileLocalRevocations() {
    let changed = false;
    for (const tombstone of readRevocationTombstones().values()) {
      if (pendingRevocations.has(tombstone.passId)) continue;
      queueRevocationRetry(trackRevocation(tombstone));
      changed = true;
    }
    if (changed) notifyAllUI();
  }

  async function verifySharedRevocation(pass) {
    const tombstone = await readSharedRevocation(ctx.storage, pass);
    if (disposed) return false;
    reconcileLocalRevocations();
    if (tombstone) {
      if (!pendingRevocations.has(tombstone.passId)) queueRevocationRetry(trackRevocation(tombstone));
      notifyAllUI();
    }
    return !tombstone && !pendingRevocations.has(pass.passId);
  }

  function markStoreUncertain(pass) {
    if (uncertainStore.has(pass.passId)) return;
    uncertainStore.add(pass.passId);
    notifyAllUI();
  }

  async function reconcileSharedGuard(pass) {
    try {
      const guard = await ctx.storage.get(passGuardStorageKey(pass.sessionId));
      if (disposed || !await verifySharedRevocation(pass)) return false;
      if (uncertainStore.delete(pass.passId)) notifyAllUI();
      if (guard?.passId === pass.passId && guard.allowedRoot === pass.cwd && isActiveGuard(guard)) return true;
      if (passes.get(pass.sessionId)?.passId === pass.passId) {
        passes.delete(pass.sessionId);
        syncActiveTimers();
        if (pass.sessionId === state.currentSessionId) {
          state.notice = "共享通行证已撤销、到期或被其他窗口替换，请在聊天中手动确认。";
          state.noticeTone = "warning";
        }
        notifyAllUI();
      }
      return false;
    } catch (cause) {
      if (!disposed) markStoreUncertain(pass);
      return false;
    }
  }

  function trackRevocation(tombstone, { failed = true } = {}) {
    const { passId, sessionId } = tombstone;
    uncertainStore.delete(passId);
    if (passes.get(sessionId)?.passId === passId) {
      passes.delete(sessionId);
      syncActiveTimers();
    }
    let pending = pendingRevocations.get(passId);
    if (!pending) {
      unverifiedGuards.delete(passGuardStorageKey(sessionId));
      pending = { tombstone, retryDelayMs: 1000, timer: null, syncing: false, failed: Boolean(failed) };
      pendingRevocations.set(passId, pending);
    } else if (failed) {
      pending.failed = true;
    }
    return pending;
  }

  function queueRevocationRetry(pending) {
    if (storageCAS !== "ready" || pending.timer !== null || pending.syncing) return;
    pending.timer = scheduleTimeout(() => void syncRevocation(pending), pending.retryDelayMs);
    pending.retryDelayMs = Math.min(pending.retryDelayMs * 2, 30_000);
  }

  async function syncRevocation(pending) {
    if (disposed || pending.syncing) return null;
    if (pending.timer !== null) {
      clearTimeout(pending.timer);
      activeTimeouts.delete(pending.timer);
      pending.timer = null;
    }
    pending.syncing = true;
    try {
      await revokeGuard(ctx.storage, pending.tombstone);
      void removeSharedRevocation(ctx.storage, pending.tombstone).catch(() => {});
      persistRevocationTombstone(pending.tombstone, true);
      pendingRevocations.delete(pending.tombstone.passId);
      return { ok: true };
    } catch (error) {
      pending.failed = true;
      try {
        await persistSharedRevocation(ctx.storage, pending.tombstone);
      } catch (writeError) {
        ctx.log?.("warn", `写入共享撤销记录失败：${errorText(writeError)}`);
      }
      return { ok: false, error };
    } finally {
      pending.syncing = false;
      if (!disposed && pendingRevocations.has(pending.tombstone.passId)) queueRevocationRetry(pending);
      if (!disposed) notifyAllUI();
    }
  }

  async function incrementPassCount(pass, field) {
    pass[field] += 1;
    try {
      await updateGuard(ctx.storage, pass, current => isActiveGuard(current) ? {
        ...current, sessionTitle: pass.sessionTitle, [field]: (Number(current[field]) || 0) + 1,
      } : null);
    } catch (cause) {
      ctx.log?.("warn", `更新通行证计数失败：${errorText(cause)}`);
    } finally {
      if (!disposed) reconcileLocalRevocations();
    }
  }

  async function persistAuditLog() {
    if (!ctx?.storage?.set || disposed) {
      return { ok: false, error: new Error("宿主存储不可用或插件已停用") };
    }
    const result = await enqueueStorageWrite("audit", () => ctx.storage.set(STORAGE_AUDIT_LOG, state.auditLog));
    return result.ok ? { ok: true } : { ok: false, error: result.error };
  }

  async function persistFormPrefs() {
    if (!ctx?.storage?.set || disposed) return { ok: false, error: new Error("宿主存储不可用") };
    if (utf8ByteLength(state.form.customText) > MAX_CUSTOM_INPUT_BYTES) return { ok: false, error: new Error("自定义规则超出字节上限") };
    const result = await enqueueStorageWrite("formPrefs", () => ctx.storage.set(STORAGE_FORM_PREFS, {
      presets: Array.from(state.form.presets),
      durationMinutes: state.form.durationMinutes,
      customText: state.form.customText,
    }));
    return result.ok ? { ok: true } : { ok: false, error: result.error };
  }

  function appendAudit(entry) {
    const record = {
      id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      at: Date.now(),
      sessionId: entry.sessionId || "",
      sessionTitle: entry.sessionTitle || "",
      interactionId: entry.interactionId || "",
      outcome: entry.outcome || "blocked",
      toolName: entry.toolName || "",
      command: entry.command || "",
      targetCwd: entry.targetCwd || "",
      rule: entry.rule || "",
      code: entry.code || "",
      reason: entry.reason || "",
    };
    state.auditLog = [record, ...state.auditLog].slice(0, MAX_AUDIT_ENTRIES);
    while (utf8ByteLength(JSON.stringify(state.auditLog)) > 28 * 1024) state.auditLog.pop();
    persistAuditLog();
  }

  function setNotice(text, tone = "neutral") {
    state.notice = text;
    state.noticeTone = tone;
    notifyAllUI();
  }

  function notifyPanels() {
    if (disposed) return;
    for (const draw of panelRenderers) {
      try {
        draw();
      } catch (cause) {
        ctx.log?.("warn", `刷新通行证面板失败：${errorText(cause)}`);
      }
    }
  }

  function notifyToolbars() {
    if (disposed) return;
    for (const draw of toolbarRenderers) {
      try {
        draw();
      } catch (cause) {
        ctx.log?.("warn", `刷新工具栏徽章失败：${errorText(cause)}`);
      }
    }
  }

  function notifyAllUI() {
    notifyToolbars();
    notifyPanels();
  }

  function applyThemeAll(theme) {
    if (disposed) return;
    for (const root of themedRoots) {
      applyThemeToElement(root, theme);
    }
  }

  function stopActiveTimers() {
    if (tickTimer !== null) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
    if (safetyPollTimer !== null) {
      clearInterval(safetyPollTimer);
      safetyPollTimer = null;
    }
  }

  function syncActiveTimers() {
    if (disposed || (passes.size === 0 && unverifiedGuards.size === 0)) {
      stopActiveTimers();
      return;
    }
    if (tickTimer === null) {
      tickTimer = setInterval(onCountdownTick, 1000);
    }
    if (safetyPollTimer === null) {
      safetyPollTimer = setInterval(() => {
        if (disposed) return;
        const now = Date.now();
        if (pruneExpiredPasses(now)) notifyAllUI();
        reconcileLocalRevocations();
        for (const [key, pass] of unverifiedGuards) {
          if (now >= pass.expiresAt) {
            unverifiedGuards.delete(key);
            uncertainStore.delete(pass.passId);
          }
          else void restoreGuard(key);
        }
        for (const sid of Array.from(passes.keys())) {
          void checkSessionApprovals(sid);
        }
        syncActiveTimers();
      }, SAFETY_POLL_MS);
    }
  }

  function expirePass(sessionId, pass) {
    if (!passes.has(sessionId)) return;
    passes.delete(sessionId);
    uncertainStore.delete(pass.passId);
    void revokeGuard(ctx.storage, pass).catch(cause => {
      ctx.log?.("warn", `同步通行证到期状态失败：${errorText(cause)}`);
    });
    appendAudit({
      sessionId,
      sessionTitle: pass.sessionTitle,
      outcome: "expired",
      targetCwd: pass.cwd,
      code: "EXPIRED",
      reason: `通行证到期已自动作废（累计自动放行 ${pass.approvedCount} 次，拦截 ${pass.blockedCount} 次）`,
    });
    if (sessionId === state.currentSessionId) {
      state.notice = "当前会话通行证已到期并自动作废。";
      state.noticeTone = "warning";
    }
  }

  function pruneExpiredPasses(nowMs = Date.now()) {
    let changed = false;
    for (const [sid, pass] of Array.from(passes.entries())) {
      if (nowMs >= pass.expiresAt) {
        expirePass(sid, pass);
        changed = true;
      }
    }
    if (changed) syncActiveTimers();
    return changed;
  }

  function updateLiveCountdowns(nowMs) {
    const pass = getActivePass(state.currentSessionId, nowMs);
    if (!pass) return;
    for (const [root, update] of countdownViews) {
      if (!root.isConnected || root.closest?.("[hidden]")) continue;
      const hidden = root.ownerDocument.visibilityState === "hidden";
      if (!hidden || Math.floor(nowMs / 1000) % 15 === 0) update(pass, nowMs);
    }
  }

  function onCountdownTick() {
    if (disposed) return;
    const now = Date.now();
    if (pruneExpiredPasses(now)) notifyAllUI();
    else updateLiveCountdowns(now);
  }

  async function fetchSessionMeta(sessionId, { silent = false } = {}) {
    if (disposed || !sessionId) return null;
    const seq = ++sessionMetaSeq;
    if (!silent) {
      state.loadingSession = true;
      state.sessionError = "";
      notifyPanels();
    }
    try {
      const view = await ctx.core.request("sessions.view", { id: sessionId });
      if (disposed) return null;
      const sess = view?.session && typeof view.session === "object" ? view.session : {};
      const meta = {
        id: sessionId,
        title: firstNonEmptyString(sess.title, sess.name) || `会话 ${sessionId.slice(0, 8)}`,
        cwd: firstNonEmptyRawString(sess.cwd, sess.workspace, sess.workdir),
        updatedAt: Date.now(),
      };
      sessionMetaCache.set(sessionId, meta);
      if (sessionId === state.currentSessionId) refreshCustomCheck(meta.cwd);
      if (seq === sessionMetaSeq && sessionId === state.currentSessionId) {
        state.loadingSession = false;
        state.sessionError = "";
      }
      notifyAllUI();
      return { meta, view };
    } catch (cause) {
      if (disposed) return null;
      if (seq === sessionMetaSeq && sessionId === state.currentSessionId) {
        state.loadingSession = false;
        state.sessionError = `读取当前会话信息失败：${errorText(cause)}`;
        notifyPanels();
      }
      return null;
    }
  }

  async function checkSessionApprovals(sessionId, preloadedView = null) {
    if (disposed || !sessionId) return;
    reconcileLocalRevocations();
    const pass = getActivePass(sessionId, Date.now());
    if (!pass) return;

    if (checkingSessions.has(sessionId)) {
      pendingRecheckSessions.add(sessionId);
      return;
    }
    checkingSessions.add(sessionId);

    try {
      if (!await reconcileSharedGuard(pass)) return;
      const view = preloadedView || await ctx.core.request("sessions.view", { id: sessionId });
      if (disposed) return;

      const freshPass = getActivePass(sessionId, Date.now());
      if (!freshPass) return;

      const sessObj = view?.session && typeof view.session === "object" ? view.session : {};
      const meta = {
        id: sessionId,
        title: firstNonEmptyString(sessObj.title, sessObj.name, freshPass.sessionTitle) || `会话 ${sessionId.slice(0, 8)}`,
        cwd: firstNonEmptyRawString(sessObj.cwd, freshPass.cwd),
        updatedAt: Date.now(),
      };
      sessionMetaCache.set(sessionId, meta);
      if (sessionId === state.currentSessionId) refreshCustomCheck(meta.cwd);
      if (meta.title && freshPass.sessionTitle !== meta.title) {
        freshPass.sessionTitle = meta.title;
      }

      const pendingList = extractPendingApprovals(view, meta);
      const liveIds = new Set(pendingList.map(item => `${sessionId}:${item.interactionId}`));
      for (const key of Array.from(approvedInteractions)) {
        if (key.startsWith(`${sessionId}:`) && !liveIds.has(key)) {
          approvedInteractions.delete(key);
        }
      }
      for (const key of Array.from(uncertainApprovals)) {
        if (key.startsWith(`${sessionId}:`) && !liveIds.has(key)) {
          uncertainApprovals.delete(key);
        }
      }

      for (const candidate of pendingList) {
        if (disposed) return;
        const stillValidPass = getActivePass(sessionId, Date.now());
        if (!stillValidPass) return;

        const approvalKey = `${sessionId}:${candidate.interactionId}`;
        if (
          inFlightApprovals.has(approvalKey)
          || approvedInteractions.has(approvalKey)
          || uncertainApprovals.has(approvalKey)
        ) {
          continue;
        }

        const verdict = evaluateApproval(candidate, stillValidPass, Date.now());
        const extracted = verdict.allowed ? extractCandidatePaths(candidate, stillValidPass.cwd) : null;
        if (!verdict.allowed || extracted?.truncated) {
          const blockKey = `${approvalKey}:${stillValidPass.issuedAt}`;
          if (!blockedInteractions.has(blockKey)) {
            blockedInteractions.add(blockKey);
            void incrementPassCount(stillValidPass, "blockedCount");
            appendAudit({
              sessionId,
              sessionTitle: stillValidPass.sessionTitle,
              interactionId: candidate.interactionId,
              outcome: "blocked",
              toolName: verdict.toolName || candidate.toolName,
              command: verdict.command || candidate.command,
              targetCwd: verdict.targetCwd || candidate.targetCwd,
              code: !verdict.allowed ? verdict.code : "PASS_PATH_TRUNCATED",
              reason: !verdict.allowed
                ? `安全拦截（已交回人工审批）：${verdict.reason}`
                : "安全拦截（已交回人工审批）：候选路径超长或数量超过上限（32），无法完成完整路径安全校验。",
            });
            notifyAllUI();
          }
          continue;
        }

        inFlightApprovals.add(approvalKey);
        try {
          if (disposed) return;
          const recheckPass = getActivePass(sessionId, Date.now());
          if (
            !recheckPass
            || recheckPass.passId !== stillValidPass.passId
            || Date.now() >= recheckPass.expiresAt
          ) return;

          if (!await reconcileSharedGuard(recheckPass)) return;
          if (disposed || getActivePass(sessionId)?.passId !== recheckPass.passId) return;

          await requestApprove(ctx, sessionId, candidate.interactionId, recheckPass, extracted);
          if (disposed) return;
          // 审批已提交且宿主返回成功：即便在途期间用户点击了撤销，宿主侧
          // 执行结果不可撤回，审计必须如实记录为 approved。
          approvedInteractions.add(approvalKey);
          void incrementPassCount(recheckPass, "approvedCount");
          appendAudit({
            sessionId,
            sessionTitle: recheckPass.sessionTitle,
            interactionId: candidate.interactionId,
            outcome: "approved",
            toolName: verdict.toolName,
            command: verdict.command,
            targetCwd: verdict.targetCwd,
            rule: verdict.matchedRule,
            code: verdict.code,
            reason: passes.has(sessionId)
              ? `自动放行：${verdict.reason}`
              : `自动放行：${verdict.reason}（审批在撤销前已提交并生效）`,
          });
          notifyAllUI();
        } catch (cause) {
          if (disposed) return;
          const errCode = firstNonEmptyString(cause?.code, cause?.data?.code);
          const errStatus = Number(cause?.status || cause?.statusCode || 0);
          if (errCode === "APPROVAL_OUTCOME_UNKNOWN" || errStatus === 504) {
            uncertainApprovals.add(approvalKey);
            appendAudit({
              sessionId,
              sessionTitle: stillValidPass.sessionTitle,
              interactionId: candidate.interactionId,
              outcome: "error",
              toolName: verdict.toolName,
              command: verdict.command,
              targetCwd: verdict.targetCwd,
              rule: verdict.matchedRule,
              code: "APPROVAL_OUTCOME_UNKNOWN",
              reason: `审批提交结果未知（504）：已锁定该交互不再重复自动放行，请先复核官方交互状态（${errorText(cause)}）。`,
            });
          } else if (errCode === "PASS_REVOKED") {
            const currentLocal = passes.get(sessionId);
            if (currentLocal && currentLocal.passId === stillValidPass.passId) {
              passes.delete(sessionId);
              if (passes.size === 0) stopActiveTimers();
            }
            appendAudit({
              sessionId,
              sessionTitle: stillValidPass.sessionTitle,
              interactionId: candidate.interactionId,
              outcome: "blocked",
              toolName: verdict.toolName,
              command: verdict.command,
              targetCwd: verdict.targetCwd,
              rule: verdict.matchedRule,
              code: "PASS_REVOKED",
              reason: `宿主拒绝自动放行（通行证已撤销、过期或未激活）：${errorText(cause)}`,
            });
          } else if (errCode === "CONFIRMATION_STALE") {
            appendAudit({
              sessionId,
              sessionTitle: stillValidPass.sessionTitle,
              interactionId: candidate.interactionId,
              outcome: "blocked",
              toolName: verdict.toolName,
              command: verdict.command,
              targetCwd: verdict.targetCwd,
              rule: verdict.matchedRule,
              code: errCode,
              reason: `账号切换或上下文刷新期间暂缓自动放行（${errorText(cause)}），稍后将重新核对。`,
            });
          } else if (errCode === "APPROVAL_EXPIRED" || errStatus === 409) {
            uncertainApprovals.add(approvalKey);
            appendAudit({
              sessionId,
              sessionTitle: stillValidPass.sessionTitle,
              interactionId: candidate.interactionId,
              outcome: "blocked",
              toolName: verdict.toolName,
              command: verdict.command,
              targetCwd: verdict.targetCwd,
              rule: verdict.matchedRule,
              code: errCode || "APPROVAL_EXPIRED",
              reason: `审批已过期或已被处理（409）：已停止对该交互重复自动放行（${errorText(cause)}）。`,
            });
          } else {
            if (errStatus === 401 || errStatus === 403) uncertainApprovals.add(approvalKey);
            appendAudit({
              sessionId,
              sessionTitle: stillValidPass.sessionTitle,
              interactionId: candidate.interactionId,
              outcome: "error",
              toolName: verdict.toolName,
              command: verdict.command,
              targetCwd: verdict.targetCwd,
              rule: verdict.matchedRule,
              code: errCode || "APPROVE_RPC_ERROR",
              reason: errCode === "PASS_PATH_ESCAPE" ? `宿主检测到越界路径，请手动确认（${errorText(cause)}）。`
                : errStatus === 401 || errStatus === 403 ? `审批权限不足，请在聊天中手动确认（${errorText(cause)}）。`
                : `自动放行提交失败（请手动审批）：${errorText(cause)}`,
            });
          }
          notifyAllUI();
        } finally {
          inFlightApprovals.delete(approvalKey);
        }
      }
    } catch (cause) {
      ctx.log?.("warn", `检查会话 ${sessionId} 待审批交互失败：${errorText(cause)}`);
    } finally {
      checkingSessions.delete(sessionId);
      if (!disposed && pendingRecheckSessions.has(sessionId)) {
        pendingRecheckSessions.delete(sessionId);
        if (passes.has(sessionId)) {
          scheduleTimeout(() => void checkSessionApprovals(sessionId), 150);
        }
      }
    }
  }

  async function issuePassForCurrentSession() {
    if (disposed) return;
    const sessionId = state.currentSessionId || getActiveSessionId();
    if (!sessionId) {
      setNotice("请先打开或选中一个会话后再签发通行证。", "warning");
      return;
    }

    if (storageCAS !== "ready" || issueInProgress.has(sessionId)) return;
    issueInProgress.add(sessionId);
    try {
      await issueForSession(sessionId);
    } finally {
      issueInProgress.delete(sessionId);
      notifyPanels();
    }
  }

  async function issueForSession(sessionId) {
    let meta = sessionMetaCache.get(sessionId);
    let preloadedView = null;
    if (!meta || !meta.cwd) {
      const fetched = await fetchSessionMeta(sessionId, { silent: false });
      if (disposed) return;
      meta = fetched?.meta || sessionMetaCache.get(sessionId);
      preloadedView = fetched?.view || null;
    }

    const cwd = firstNonEmptyRawString(meta?.cwd);
    if (!cwd || !isAbsolutePath(cwd) || isRootPath(normalizePath(cwd))) {
      setNotice("当前会话未绑定有效工作目录（或为系统根目录），为保障路径安全无法签发通行证。", "danger");
      return;
    }

    if (sessionId !== state.currentSessionId) return;
    const selectedPresets = PRESET_ORDER.filter(id => state.form.presets.has(id));
    const customCheck = sanitizeCustomPrefixes(state.form.customText, { windows: isWindowsPath(cwd) });
    if (!selectedPresets.includes("readonly") && customCheck.valid.length === 0) {
      setNotice("请至少勾选一个安全预设规则，或填写至少一条合法的自定义安全前缀。", "warning");
      return;
    }

    const durationMinutes = DURATION_OPTIONS.includes(state.form.durationMinutes)
      ? state.form.durationMinutes
      : DEFAULT_DURATION_MINUTES;
    const now = Date.now();
    const pass = {
      passId: makeUniquePassId(sessionId, now),
      sessionId,
      sessionTitle: meta?.title || `会话 ${sessionId.slice(0, 8)}`,
      cwd,
      issuedAt: now,
      expiresAt: now + durationMinutes * 60 * 1000,
      durationMinutes,
      presets: selectedPresets,
      customPrefixes: customCheck.valid,
      approvedCount: 0,
      blockedCount: 0,
    };

    const key = passGuardStorageKey(sessionId);
    try {
      const current = await ctx.storage.get(key);
      if (disposed) return;
      if (isActiveGuard(current)) {
        throw new Error("该会话已存在有效通行证，请先撤销现有通行证后再签发");
      }
      let result;
      try {
        result = await ctx.storage.compareAndSet(key, current, serializePass(pass));
      } catch (cause) {
        const stored = await ctx.storage.get(key).catch(() => undefined);
        if (stored?.passId !== pass.passId || !isActiveGuard(stored)) throw cause;
        result = { swapped: true };
      }
      if (!result.swapped) throw new Error("其他窗口已更新该会话通行证，请刷新后重试");
      if (disposed) {
        await revokeGuard(ctx.storage, pass);
        return;
      }
    } catch (cause) {
      if (!disposed) setNotice(`签发通行证失败：${errorText(cause)}。`, "danger");
      return;
    }

    compilePassRules(pass);
    passes.set(sessionId, pass);
    void persistFormPrefs();

    const autoLabels = [
      ...selectedPresets.filter(id => PRESETS[id] && !PRESETS[id].requiresConfirmation).map(id => PRESETS[id].label),
      ...(customCheck.valid.length > 0 ? [`自定义 ${customCheck.valid.length} 条`] : []),
    ];
    const manualLabels = selectedPresets.filter(id => PRESETS[id]?.requiresConfirmation).map(id => PRESETS[id].label);
    const ruleSummary = [
      autoLabels.length ? `自动放行：${autoLabels.join("、")}` : "",
      manualLabels.length ? `仍需逐次确认：${manualLabels.join("、")}` : "",
    ].filter(Boolean).join("；");

    appendAudit({
      sessionId,
      sessionTitle: pass.sessionTitle,
      outcome: "issued",
      targetCwd: cwd,
      code: "ISSUED",
      reason: `已签发 ${durationMinutes} 分钟临时通行证（规则：${ruleSummary}；到期：${formatClock(pass.expiresAt)}）`,
    });

    const rejectedHint = customCheck.rejected.length > 0
      ? `（已自动忽略 ${customCheck.rejected.length} 条不安全自定义前缀）`
      : "";
    state.notice = `已为当前会话签发 ${durationMinutes} 分钟限时通行证${rejectedHint}。`;
    state.noticeTone = "success";

    syncActiveTimers();
    notifyAllUI();
    void checkSessionApprovals(sessionId, preloadedView);
  }

  async function revokePass(targetSessionId, reasonText = "用户手动撤销当前会话通行证") {
    const sid = firstNonEmptyString(targetSessionId, state.currentSessionId, getActiveSessionId());
    if (!sid) {
      setNotice("当前没有选中的会话。", "neutral");
      return false;
    }
    const target = passes.get(sid);
    if (!target) {
      const pending = [...pendingRevocations.values()].find(entry => entry.tombstone.sessionId === sid);
      if (pending) return (await syncRevocation(pending))?.ok === true;
      setNotice("当前会话没有生效中的通行证。", "neutral");
      return false;
    }

    const tombstone = readRevocationTombstones().get(target.passId) || {
      sessionId: sid, passId: target.passId, revokedAt: new Date().toISOString(),
    };
    persistRevocationTombstone(tombstone);
    const pending = trackRevocation(tombstone, { failed: false });
    const sync = syncRevocation(pending);
    notifyAllUI();
    const result = await sync;
    if (!result || disposed) return false;
    if (result.ok) {
      appendAudit({
        sessionId: sid,
        sessionTitle: target.sessionTitle,
        outcome: "revoked",
        targetCwd: target.cwd,
        code: "REVOKED",
        reason: `${reasonText}（本次共放行 ${target.approvedCount} 次，拦截 ${target.blockedCount} 次）`,
      });
      setNotice("已立即撤销当前会话通行证，后续审批将恢复人工确认。", "neutral");
    } else {
      appendAudit({
        sessionId: sid,
        sessionTitle: target.sessionTitle,
        outcome: "error",
        code: "REVOKE_SYNC_FAILED",
        reason: `共享守卫撤销写回失败：${errorText(result.error)}`,
      });
      notifyAllUI();
    }
    return result.ok;
  }

  function clearAuditLog() {
    state.auditLog = [];
    void persistAuditLog();
    setNotice("已清空审计日志。", "neutral");
  }

  function openPanel() {
    if (disposed) return;
    const sid = getActiveSessionId();
    if (sid && sid !== state.currentSessionId) {
      state.currentSessionId = sid;
      refreshCustomCheck();
    }
    panelHandle?.open?.();
    notifyAllUI();
    if (state.currentSessionId) {
      void fetchSessionMeta(state.currentSessionId, { silent: Boolean(sessionMetaCache.get(state.currentSessionId)) });
    }
  }

  function handleActiveSessionChange(event) {
    if (disposed) return;
    const nextId = getActiveSessionId(event?.detail);
    if (nextId === state.currentSessionId) return;
    state.currentSessionId = nextId;
    refreshCustomCheck();
    state.sessionError = "";
    state.notice = "";
    notifyAllUI();
    if (nextId && (panelRenderers.size > 0 || passes.has(nextId))) {
      void fetchSessionMeta(nextId, { silent: Boolean(sessionMetaCache.get(nextId)) });
    }
  }

  const renderToolbarWidget = createToolbar({ ctx, state, styleRegistry, themedRoots, countdownViews, toolbarRenderers,
    isDisposed: () => disposed, getActivePass, openPanel, revokePass });
  const renderPanelSurface = createPanel({ ctx, state, styleRegistry, themedRoots, countdownViews, panelRenderers,
    isDisposed: () => disposed, storageStatus: () => storageCAS, storeUncertain: () => uncertainStore.size > 0,
    issueInProgress, getActivePass, openPanel, revokePass, sessionMetaCache, issuePassForCurrentSession, notifyPanels,
    persistFormPrefs, passes, fetchSessionMeta, checkSessionApprovals, pendingRevocations, syncRevocation, notifyAllUI,
    clearAuditLog });

  async function restorePersistedState() {
    if (!ctx?.storage?.get) return;
    const [savedAudit, savedPrefs] = await Promise.all([
      ctx.storage.get(STORAGE_AUDIT_LOG).catch(() => undefined),
      ctx.storage.get(STORAGE_FORM_PREFS).catch(() => undefined),
    ]);
    if (disposed) return;
    state.auditLog = normalizeAuditList(savedAudit);
    if (Array.isArray(savedPrefs?.presets)) {
      state.form.presets = new Set(savedPrefs.presets.filter(id => Boolean(PRESETS[id])));
    }
    if (DURATION_OPTIONS.includes(Number(savedPrefs?.durationMinutes))) {
      state.form.durationMinutes = Number(savedPrefs.durationMinutes);
    }
    if (typeof savedPrefs?.customText === "string") state.form.customText = savedPrefs.customText;
    refreshCustomCheck();

    try {
      await restoreGuardPrefix(PASS_STORAGE_PREFIX);
    } catch (cause) {
      ctx.log?.("warn", `恢复通行证持久化状态失败：${errorText(cause)}`);
    }
  }

  async function restoreGuardPrefix(prefix) {
    const keys = await ctx.storage.list(prefix);
    // The host returns at most 500 sorted keys. Split fully populated prefixes
    // so older revoked sessions cannot hide active ones from startup recovery.
    if (keys.length === 500) {
      if (keys.includes(prefix)) await restoreGuard(prefix);
      for (const char of "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()%") {
        if (disposed) return;
        await restoreGuardPrefix(prefix + char);
      }
      return;
    }
    for (const key of keys) {
      if (disposed) return;
      await restoreGuard(key);
    }
  }

  async function restoreGuard(key) {
    try {
      const pass = normalizeStoredPass(await ctx.storage.get(key), key);
      if (disposed || !pass) {
        unverifiedGuards.delete(key);
        return;
      }
      if (storageCAS !== "ready") {
        state.legacyPass = true;
        return;
      }
      try {
        if (await verifySharedRevocation(pass)) {
          compilePassRules(pass);
          uncertainStore.delete(pass.passId);
          passes.set(pass.sessionId, pass);
        }
        unverifiedGuards.delete(key);
        syncActiveTimers();
        notifyAllUI();
      } catch (cause) {
        unverifiedGuards.set(key, pass);
        markStoreUncertain(pass);
      }
    } catch (cause) {
      ctx.log?.("warn", `读取会话通行证失败：${errorText(cause)}`);
    }
  }

  ctx?.onDispose?.(dispose);
  state.currentSessionId = getActiveSessionId();
  reconcileLocalRevocations();
  storageCAS = await probeGuardCAS(ctx.storage);
  if (!disposed) for (const pending of pendingRevocations.values()) queueRevocationRetry(pending);
  await restorePersistedState();
  if (disposed) {
    return { status: "disposed", dispose() {} };
  }

  trackCleanup(ctx.ui?.onThemeChange?.(applyThemeAll));

  globalThis.addEventListener?.("ekd:active-session", handleActiveSessionChange);
  trackCleanup(() => {
    globalThis.removeEventListener?.("ekd:active-session", handleActiveSessionChange);
  });

  if (ctx?.rightPanel?.mount) {
    panelHandle = ctx.rightPanel.mount({
      title: "临时免确认",
      render: element => renderPanelSurface(element),
    });
    trackCleanup(panelHandle);
    if (ctx?.entry?.add) {
      trackCleanup(
        ctx.entry.add({
          id: "pass-panel",
          title: "临时免确认",
          icon: KEY_ICON_PATH,
          open: () => openPanel(),
        }),
      );
    }
  }

  if (typeof ctx?.ui?.mount === "function") {
    trackCleanup(ctx.ui.mount("composer-toolbar", element => renderToolbarWidget(element)));
  }

  if (ctx?.commands?.register) {
    try {
      await ctx.commands.register(COMMAND_OPEN, {
        title: "打开临时免确认",
        run: () => {
          openPanel();
          return { opened: true, sessionId: state.currentSessionId };
        },
      });
      trackCleanup(() => {
        void ctx.commands?.unregister?.(COMMAND_OPEN)?.catch?.(() => {});
      });
    } catch (cause) {
      ctx.log?.("warn", `注册命令 ${COMMAND_OPEN} 失败：${errorText(cause)}`);
    }

    try {
      await ctx.commands.register(COMMAND_REVOKE, {
        title: "立即关闭当前对话临时免确认",
        run: async args => {
          const explicit = typeof args === "string"
            ? args.trim()
            : (args && typeof args === "object" && typeof args.sessionId === "string" ? args.sessionId.trim() : "");
          const targetId = explicit || state.currentSessionId || getActiveSessionId();
          const revoked = await revokePass(targetId);
          return { revoked, sessionId: targetId };
        },
      });
      trackCleanup(() => {
        void ctx.commands?.unregister?.(COMMAND_REVOKE)?.catch?.(() => {});
      });
    } catch (cause) {
      ctx.log?.("warn", `注册命令 ${COMMAND_REVOKE} 失败：${errorText(cause)}`);
    }
  }

  if (typeof globalThis !== "undefined" && typeof globalThis.addEventListener === "function") {
    const onAccountSwitched = () => {
      if (disposed || passes.size === 0) return;
      const revokedSessions = Array.from(passes.values());
      passes.clear();
      stopActiveTimers();
      for (const pass of revokedSessions) {
        appendAudit({
          sessionId: pass.sessionId,
          sessionTitle: pass.sessionTitle,
          outcome: "revoked",
          code: "ACCOUNT_SWITCHED",
          reason: "检测到账号已切换，已自动撤销当前会话的临时免确认通行证。",
        });
      }
      notifyAllUI();
    };
    globalThis.addEventListener("ekd:account-switched", onAccountSwitched);
    trackCleanup(() => globalThis.removeEventListener("ekd:account-switched", onAccountSwitched));
  }

  syncActiveTimers();
  if (passes.size > 0) {
    for (const sid of Array.from(passes.keys())) {
      void checkSessionApprovals(sid);
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    stopActiveTimers();
    for (const id of activeTimeouts) {
      clearTimeout(id);
    }
    activeTimeouts.clear();
    panelHandle = null;

    for (const handle of cleanupHandles.splice(0, cleanupHandles.length)) {
      try {
        if (typeof handle === "function") handle();
        else handle?.dispose?.();
      } catch {
        // ignore cleanup errors
      }
    }

    styleRegistry.disposeAll();
    if (typeof document !== "undefined" && document.head) {
      for (const node of Array.from(document.head.querySelectorAll(`style[${STYLE_ATTR}="${STYLE_VALUE}"]`))) {
        node.remove();
      }
    }

    panelRenderers.clear();
    toolbarRenderers.clear();
    themedRoots.clear();
    countdownViews.clear();
    unverifiedGuards.clear();
    uncertainStore.clear();
    passes.clear();
    sessionMetaCache.clear();
    inFlightApprovals.clear();
    approvedInteractions.clear();
    blockedInteractions.clear();
    checkingSessions.clear();
    pendingRecheckSessions.clear();
  }



  return {
    status: "active",
    dispose,
  };
}

export { PLUGIN_ID, COMMAND_OPEN, COMMAND_REVOKE, activate };

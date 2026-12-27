import { getActiveSessionId } from "./actions.js";
import { errorText, parseTimestampMs, normalizedStatus, finiteNumber } from "../model/format.js";
import { detectToolLoopAlert, extractToolEvents, mergeToolEvents } from "../model/tool-loop.js";
import { detectCacheMissSpikeAlert } from "../model/cache-drop.js";
import { extractTaskRecords } from "../model/task-progress.js";
import { retainUncoveredAlerts } from "../state/alerts.js";

const MAX_SCAN_SESSIONS = 6;
const MAX_CACHE_TURN_SESSIONS = 3;
const READ_ONLY_ACTIONS = new Set([
  "sessions.list",
  "sessions.view",
  "sessions.history",
  "tasks.list",
  "cache.summary",
  "cache.sessions",
  "cache.turns",
]);
const INITIAL_RETRY_DELAY_MS = 150;

export const GUARD_RPC_TIMEOUT_MS = 1200;
export const GUARD_SCAN_TIMEOUT_MS = 5000;

function isTemporaryTimeoutError(err, rpcTimedOut) {
  if (rpcTimedOut) return true;
  if (!err) return false;
  if (err.name === "AbortError") return false;
  if (err.name === "TimeoutError") return true;
  if (err.status === 408 || err.status === 504) return true;
  const code = typeof err.code === "string" ? err.code : "";
  if (code === "PLUGIN_CAPABILITY_DENIED") return false;
  if (/timeout|timed_out|etimedout/i.test(code)) return true;
  return /超时|timed?\s*out|etimedout/i.test(errorText(err));
}

function waitWithSignal(ms, signal) {
  if (signal.aborted) return Promise.reject(signal.reason);
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export function createScanDeadline(core, {
  rpcTimeoutMs = GUARD_RPC_TIMEOUT_MS,
  totalTimeoutMs = GUARD_SCAN_TIMEOUT_MS,
  retryReadOnlyTimeout = false,
  retryDelayMs = INITIAL_RETRY_DELAY_MS,
} = {}) {
  const scan = new AbortController();
  const deadlineAt = Date.now() + totalTimeoutMs;
  const timer = setTimeout(() => scan.abort(new Error("体检达到总时限")), totalTimeoutMs);
  return {
    signal: scan.signal,
    async request(action, params) {
      const maxRetries = retryReadOnlyTimeout && READ_ONLY_ACTIONS.has(action) ? 1 : 0;
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        if (scan.signal.aborted) throw scan.signal.reason;
        const rpc = new AbortController();
        const cancel = () => rpc.abort(scan.signal.reason);
        scan.signal.addEventListener("abort", cancel, { once: true });
        let rpcTimedOut = false;
        const timeout = setTimeout(() => {
          rpcTimedOut = true;
          rpc.abort(new Error(`${action} 读取超时`));
        }, rpcTimeoutMs);
        let rejectOnAbort;
        const abort = new Promise((_, reject) => {
          rejectOnAbort = () => reject(rpc.signal.reason);
          rpc.signal.addEventListener("abort", rejectOnAbort, { once: true });
        });
        try {
          return await Promise.race([
            Promise.resolve().then(() => core.request(action, params, { signal: rpc.signal, timeoutMs: rpcTimeoutMs })),
            abort,
          ]);
        } catch (err) {
          if (attempt >= maxRetries || scan.signal.aborted || !isTemporaryTimeoutError(err, rpcTimedOut)) {
            throw err;
          }
          if (deadlineAt - Date.now() <= retryDelayMs) throw err;
        } finally {
          clearTimeout(timeout);
          scan.signal.removeEventListener("abort", cancel);
          rpc.signal.removeEventListener("abort", rejectOnAbort);
        }
        await waitWithSignal(retryDelayMs, scan.signal);
      }
    },
    dispose() {
      clearTimeout(timer);
      scan.abort(new Error("体检已结束"));
    },
  };
}

export function createGuardScanner({ ctx, state, isDisposed, getPanelRoot, notifyUI, setNotice, journal, taskViews, toolStreaks,
  inspectTasks, recordAlerts, scheduleTaskDeadline, onComplete, getVisibleAlerts }) {
  let scanInFlight = false;
  let scanQueued = false;
  let historyUnavailable = false;
  let scanScope;
  let scanGeneration = 0;
  async function runScan(reason = "manual") {
    if (isDisposed()) return { scannedAt: state.lastScanAt, alertCount: 0, highCount: 0, warningCount: 0 };
    if (scanInFlight) {
      scanQueued = scanQueued === "manual" ? scanQueued : reason;
      return {
        scannedAt: state.lastScanAt,
        alertCount: getVisibleAlerts().length,
        highCount: getVisibleAlerts().filter(a => a.severity === "high").length,
        warningCount: getVisibleAlerts().filter(a => a.severity === "warning").length,
      };
    }

    scanInFlight = true;
    const generation = ++scanGeneration;
    const scope = createScanDeadline(ctx.core, { retryReadOnlyTimeout: !state.lastScanAt });
    scanScope = scope;
    const isCurrent = () => !isDisposed() && generation === scanGeneration;
    const request = scope.request;
    state.scanning = true;
    state.activeSessionId = getActiveSessionId(ctx);
    notifyUI();

    const errors = [];
    const nowMs = Date.now();

    try {
      if (!isCurrent()) return { scannedAt: nowMs, alertCount: 0, highCount: 0, warningCount: 0 };

      const [sessionsRes, cacheSummaryRes, cacheSessionsRes] = await Promise.allSettled([
        request("sessions.list"),
        request("cache.summary"),
        request("cache.sessions", { limit: 10 }),
      ]);
      if (!isCurrent()) return { scannedAt: nowMs, alertCount: 0, highCount: 0, warningCount: 0 };

      let sessionList = [];
      if (sessionsRes.status === "fulfilled") {
        const val = sessionsRes.value;
        sessionList = Array.isArray(val?.items) ? val.items : (Array.isArray(val) ? val : []);
      } else {
        errors.push(`会话列表：${errorText(sessionsRes.reason)}`);
      }

      if (cacheSummaryRes.status === "fulfilled" && cacheSummaryRes.value && typeof cacheSummaryRes.value === "object") {
        state.cacheSummary = cacheSummaryRes.value;
      } else if (cacheSummaryRes.status === "rejected") {
        errors.push(`缓存概览：${errorText(cacheSummaryRes.reason)}`);
      }

      const cacheRows = cacheSessionsRes.status === "fulfilled" && Array.isArray(cacheSessionsRes.value)
        ? cacheSessionsRes.value
        : [];
      if (cacheSessionsRes.status === "rejected") {
        errors.push(`会话缓存：${errorText(cacheSessionsRes.reason)}`);
      }

      const cacheRowById = new Map();
      for (const row of cacheRows) {
        if (row && typeof row.sessionId === "string" && row.sessionId.trim()) {
          cacheRowById.set(row.sessionId.trim(), row);
        }
      }

      const sessionById = new Map();
      for (const s of sessionList) {
        if (s && typeof s.id === "string" && s.id.trim()) {
          sessionById.set(s.id.trim(), s);
        }
      }

      const activeId = getActiveSessionId(ctx);
      state.activeSessionId = activeId;

      const candidateIds = [];
      const addCandidate = id => {
        const clean = typeof id === "string" ? id.trim() : "";
        if (!clean || candidateIds.includes(clean)) return;
        candidateIds.push(clean);
      };

      if (activeId) addCandidate(activeId);

      const nonArchived = sessionList
        .filter(s => s && typeof s.id === "string" && !s.archived)
        .sort((a, b) => {
          const busyA = (a.busy || a.main_turn_active || ["running", "background", "awaiting_approval"].includes(normalizedStatus(a.phase || a.status))) ? 1 : 0;
          const busyB = (b.busy || b.main_turn_active || ["running", "background", "awaiting_approval"].includes(normalizedStatus(b.phase || b.status))) ? 1 : 0;
          if (busyA !== busyB) return busyB - busyA;
          return parseTimestampMs(b.updated_at || b.updatedAt) - parseTimestampMs(a.updated_at || a.updatedAt);
        });

      for (const s of nonArchived) {
        if (candidateIds.length >= MAX_SCAN_SESSIONS) break;
        addCandidate(s.id);
      }

      for (const row of cacheRows) {
        if (candidateIds.length >= MAX_SCAN_SESSIONS) break;
        if (row.openBackground > 0) addCandidate(row.sessionId);
      }

      const nextAlerts = [];
      const nextInspected = [];
      const nextRunningTasks = [];
      const covered = new Map(["TOOL_LOOP", "TASK_STALLED", "CACHE_MISS_SPIKE"].map(kind => [kind, new Set()]));

      const sessionResults = await Promise.all(
        candidateIds.map(async sid => {
          const meta = sessionById.get(sid) || null;
          const cacheRow = cacheRowById.get(sid) || null;
          const revision = journal.revision();
          const [viewRes, tasksRes] = await Promise.allSettled([
            request("sessions.view", { id: sid }),
            request("tasks.list", { id: sid }),
          ]);

          const view = viewRes.status === "fulfilled" && viewRes.value && typeof viewRes.value === "object"
            ? viewRes.value
            : null;
          let history = null;
          const hasViewMessages = Boolean(
            (Array.isArray(view?.messages) && view.messages.length > 0)
            || (Array.isArray(view?.turns) && view.turns.length > 0),
          );
          if (reason === "manual" && getPanelRoot()?.getClientRects?.().length && state.detailsOpen.inspected && !hasViewMessages && !historyUnavailable) {
            try {
              history = await request("sessions.history", { id: sid, pageSize: 30 });
            } catch (histErr) {
              errors.push(`${sid} 历史：${errorText(histErr)}`);
              if (histErr?.code === "PLUGIN_CAPABILITY_DENIED" || histErr?.status === 403) {
                historyUnavailable = true;
              }
            }
          }

          const tasksPayload = tasksRes.status === "fulfilled" ? tasksRes.value : null;
          const taskCoverage = tasksRes.status === "fulfilled" && (Array.isArray(tasksPayload) || Array.isArray(tasksPayload?.tasks) || Array.isArray(tasksPayload?.items));
          if (viewRes.status === "rejected") errors.push(`${meta?.title || sid} 对话：${errorText(viewRes.reason)}`);
          if (!taskCoverage) errors.push(`${meta?.title || sid} 任务：${tasksRes.status === "rejected" ? errorText(tasksRes.reason) : "格式不可用"}`);
          return { sid, meta, cacheRow, view, history, tasksPayload, revision, taskCoverage };
        }));
      if (!isCurrent()) return { scannedAt: nowMs, alertCount: 0, highCount: 0, warningCount: 0 };

      const cacheTargetIds = [];
      const addCacheTarget = id => {
        const clean = typeof id === "string" ? id.trim() : "";
        if (!clean || cacheTargetIds.includes(clean)) return;
        cacheTargetIds.push(clean);
      };
      if (activeId) addCacheTarget(activeId);
      for (const alert of state.alerts) if (alert.kind === "CACHE_MISS_SPIKE" && cacheTargetIds.length < MAX_CACHE_TURN_SESSIONS) addCacheTarget(alert.sessionId);
      const sortedCacheRows = [...cacheRows].sort((a, b) => {
        const aHit = finiteNumber(a?.recent?.hitRate);
        const bHit = finiteNumber(b?.recent?.hitRate);
        if (aHit === null && bHit === null) return 0;
        if (aHit === null) return 1;
        if (bHit === null) return -1;
        return aHit - bHit;
      });
      for (const row of sortedCacheRows) {
        if (cacheTargetIds.length >= MAX_CACHE_TURN_SESSIONS) break;
        if (row?.reported === "NOT_REPORTED" || row?.reported === "NO_SAMPLES") continue;
        addCacheTarget(row.sessionId);
      }

      const cacheTurnResults = await Promise.all(
        cacheTargetIds.map(async sid => {
          try {
            const turns = await request("cache.turns", { id: sid, sessionId: sid, limit: 12 });
            return { sid, turns: Array.isArray(turns) ? turns : [] };
          } catch (error) {
            errors.push(`${sessionById.get(sid)?.title || sid} 缓存回合：${errorText(error)}`);
            return { sid, turns: null };
          }
        }));
      if (!isCurrent()) return { scannedAt: nowMs, alertCount: 0, highCount: 0, warningCount: 0 };

      for (const item of sessionResults) {
        const title = item.view?.session?.title || item.meta?.title || item.cacheRow?.title || item.sid;
        if (item.view || item.history) covered.get("TOOL_LOOP").add(item.sid);
        const live = toolStreaks.get(item.sid);
        const toolAlert = detectToolLoopAlert({
          sessionId: item.sid,
          sessionTitle: title,
          view: item.view,
          history: item.history,
          events: mergeToolEvents(extractToolEvents(item.view, item.history), live?.events || [], live?.turnId),
          threshold: state.settings.toolFailThreshold,
          nowMs,
        });
        if (toolAlert) nextAlerts.push(toolAlert);

        const taskRecords = extractTaskRecords(item.tasksPayload, item.view);
        const authoritativeIds = item.taskCoverage ? new Set(extractTaskRecords(item.tasksPayload).map(task => task.taskId)) : null;
        const coverage = item.taskCoverage ? "complete" : "limited";
        const entry = journal.commit(item.sid, taskRecords.filter(task => !authoritativeIds || authoritativeIds.has(task.taskId)), item.revision, coverage);
        if (item.view) {
          taskViews.set(item.sid, item.view);
          if (taskViews.size > 100) taskViews.delete(taskViews.keys().next().value);
        }
        const canConfirmApprovalAbsence = Boolean(item.view || taskViews.has(item.sid));
        const hasExistingApprovalAlert = state.alerts.some(alert =>
          alert.kind === "TASK_STALLED" && alert.sessionId === item.sid && alert.reasonCode === "approval");
        if (item.taskCoverage && (canConfirmApprovalAbsence || !hasExistingApprovalAlert)) {
          covered.get("TASK_STALLED").add(item.sid);
        }
        const { alerts: taskAlerts, inspectedTasks } = inspectTasks(item.sid, title, entry, nowMs);
        nextAlerts.push(...taskAlerts);
        nextRunningTasks.push(...inspectedTasks);

        const rowHit = item.cacheRow?.recent?.hitRate;
        const cacheMissLabel = item.cacheRow?.recent
          ? (item.cacheRow.recent.reported === "NOT_REPORTED"
            ? "未上报"
            : item.cacheRow.recent.reported === "NO_SAMPLES"
              ? "暂无样本"
              : (typeof rowHit === "number" && Number.isFinite(rowHit)
                ? `${Math.round((1 - (rowHit > 1 ? rowHit / 100 : rowHit)) * 1000) / 10}%`
                : "--"))
          : "--";

        nextInspected.push({
          sessionId: item.sid,
          title,
          isActive: item.sid === activeId,
          busy: Boolean(item.view?.session?.busy || item.view?.session?.main_turn_active || item.meta?.busy),
          runningTaskCount: inspectedTasks.filter(task => task.active).length,
          coverage: item.view && item.taskCoverage ? "complete" : "limited",
          toolLoopCount: toolAlert ? toolAlert.failCount : 0,
          toolLoopName: toolAlert ? toolAlert.toolName : "",
          cacheMissLabel,
          updatedAt: item.view?.session?.updated_at || item.meta?.updated_at || "",
        });
      }

      for (const entry of cacheTurnResults) {
        if (!entry.turns) continue;
        covered.get("CACHE_MISS_SPIKE").add(entry.sid);
        const row = cacheRowById.get(entry.sid) || null;
        const meta = sessionById.get(entry.sid) || null;
        const title = meta?.title || row?.title || entry.sid;
        const cacheAlert = detectCacheMissSpikeAlert({
          sessionId: entry.sid,
          sessionTitle: title,
          turns: entry.turns,
          sessionRow: row,
          missThresholdPct: state.settings.cacheMissThresholdPct,
          minInputTokens: state.settings.cacheMinInputTokens,
          nowMs,
        });
        if (cacheAlert) {
          nextAlerts.push(cacheAlert);
          const inspectedRow = nextInspected.find(item => item.sessionId === entry.sid);
          if (inspectedRow) {
            inspectedRow.cacheMissLabel = `${cacheAlert.aggregateMissPct}%`;
          }
        }
      }

      const scanSessionIds = new Set(sessionResults.map(item => item.sid));
      const streamedSessionIds = new Set(journal.sessions.keys());
      const currentSessions = sessionsRes.status === "fulfilled" ? new Set([...sessionById.keys(), activeId]) : null;
      if (currentSessions) {
        for (const id of streamedSessionIds) if (!currentSessions.has(id)) { journal.sessions.delete(id); taskViews.delete(id); }
      }
      recordAlerts(nextAlerts);
      state.alerts = retainUncoveredAlerts(state.alerts, nextAlerts, covered).filter(alert => !currentSessions || currentSessions.has(alert.sessionId));
      state.inspectedSessions = nextInspected;
      state.runningTasks = state.runningTasks.filter(task => !scanSessionIds.has(task.sessionId) && (!currentSessions || currentSessions.has(task.sessionId))).concat(nextRunningTasks);
      scheduleTaskDeadline();
      onComplete();
      state.lastScanAt = nowMs;
      state.scanError = errors.length > 0 ? errors.join("；") : "";

      if (reason === "manual" && !state.scanError) {
        const visibleCount = getVisibleAlerts(nowMs).length;
        if (visibleCount > 0) setNotice("ok", `发现 ${visibleCount} 项提醒`);
        else if (state.notice?.tone === "ok") state.notice = null;
      } else if (state.scanError && state.notice?.tone === "ok") {
        state.notice = null;
      }
    } catch (err) {
      if (isCurrent()) {
        state.scanError = `巡检失败：${errorText(err)}`;
        if (state.notice?.tone === "ok") state.notice = null;
      }
    } finally {
      scope.dispose();
      if (scanScope === scope) scanScope = null;
      scanInFlight = false;
      state.scanning = false;
      if (isCurrent()) notifyUI();
      if (isCurrent() && scanQueued) {
        const queuedReason = scanQueued;
        scanQueued = false;
        void runScan(queuedReason);
      }
    }

    const visible = getVisibleAlerts();
    return {
      scannedAt: state.lastScanAt,
      alertCount: visible.length,
      highCount: visible.filter(a => a.severity === "high").length,
      warningCount: visible.filter(a => a.severity === "warning").length,
    };
  }

  return {
    runScan,
    dispose() {
      scanGeneration += 1;
      scanQueued = false;
      scanScope?.dispose();
    },
  };
}

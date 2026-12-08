import { watchPluginSettings } from "../../../cockpit-src/src/services/settings-events.js";
import { createScanDeadline, createGuardScanner } from "../services/scanner.js";
import { createTaskJournal } from "../state/observations.js";
import { boundedAdd } from "../state/alerts.js";
import { streamToolEvent } from "../model/tool-loop.js";
import { createGuardPanel } from "../ui/panel.js";
import { createGuardFloating } from "../ui/floating.js";
import { parseTimestampMs, truncateText, errorText } from "../model/format.js";
import { detectToolLoopAlert } from "../model/tool-loop.js";
import { detectStalledTaskAlerts } from "../model/task-progress.js";
import { detectCacheMissSpikeAlert } from "../model/cache-drop.js";
import { SETTING_KEYS, DEFAULT_SETTINGS, normalizeSettings } from "../services/settings.js";
import { PLUGIN_ID, COMMAND_OPEN, COMMAND_SCAN_NOW, COMMAND_GUARD_SNAPSHOT, createCockpitLink } from "../services/cockpit-link.js";
import { safeSubscribe, getActiveSessionId, createGuardActions } from "../services/actions.js";

export { PLUGIN_ID, COMMAND_OPEN, COMMAND_SCAN_NOW, COMMAND_COCKPIT_ALERTS, COMMAND_GUARD_SNAPSHOT, reconcileGuardAcknowledgements, COCKPIT_LINK_RETRY_DELAYS } from "../services/cockpit-link.js";
export { evaluateTaskProgress, classifyTaskKind } from "../model/stall-policy.js";
export { createScanDeadline } from "../services/scanner.js";
export { SETTING_BOUNDS, DEFAULT_SETTINGS, normalizeSettings } from "../services/settings.js";
export { parseTimestampMs, formatDuration, formatTokens } from "../model/format.js";
export { isToolCallFailed, extractToolEvents, detectToolLoopAlert } from "../model/tool-loop.js";
export * from "../model/task-progress.js";
export * from "../model/cache-drop.js";
const AUDIT_STORAGE_KEY = "guard.auditLog";
const AUDIT_LIMIT = 20;

export async function activate(ctx) {
  let disposed = false;
  const activatedAt = Date.now();
  let taskDeadline = null;
  const toolStreaks = new Map();
  const lastActivity = new Map();
  let panelRoot;
  const journal = createTaskJournal();
  const taskViews = new Map();
  const pendingCacheScopes = new Set();
  let pollTimer;
  let settingsLoad;
  let settingsRevision = 0;
  let lastFocus = 0;
  const cacheSessions = new Set();
  let eventDebounceTimer = null;
  let noticeTimer = null;
  let panelHandle = null;
  const panelRenderers = new Set();
  const registeredCommands = [];
  const subscriptions = [];
  const linkedCockpitAlerts = new Set();
  const canLinkCockpit = ctx?.plugin?.surface !== "popout" && ctx?.plugin?.surface !== "hud";
  const cockpitLink = canLinkCockpit ? createCockpitLink(ctx.commands, linkedCockpitAlerts, () => syncFloatingBanner({ link: false })) : null;

  const state = {
    settings: { ...DEFAULT_SETTINGS },
    scanning: false,
    lastScanAt: 0,
    scanError: "",
    notice: null,
    activeSessionId: getActiveSessionId(ctx),
    alerts: [],
    inspectedSessions: [],
    runningTasks: [],
    cacheSummary: null,
    auditLog: [],
    busyKeys: new Set(),
    dismissedKeys: new Set(),
    snoozedTasks: new Map(),
    dismissedBannerFingerprints: new Set(),
    bannerSelectedId: "",
    bannerIndex: 0,
    alertFilter: "",
    seenAuditFingerprints: new Set(),
    taskObservations: new Map(),
    detailsOpen: {
      inspected: true,
      thresholds: false,
      audit: false,
    },
  };

  function isAlertMuted(alert, nowMs = Date.now()) {
    if (alert.dismissKey && state.dismissedKeys.has(alert.dismissKey)) return true;
    if (alert.snoozeKey) {
      const until = state.snoozedTasks.get(alert.snoozeKey) || 0;
      if (until > nowMs) return true;
      if (until > 0) state.snoozedTasks.delete(alert.snoozeKey);
    }
    return false;
  }

  function getVisibleAlerts(nowMs = Date.now()) {
    return state.alerts
      .filter(alert => !isAlertMuted(alert, nowMs))
      .sort((a, b) => {
        const sevRank = s => (s === "high" ? 0 : 1);
        const diff = sevRank(a.severity) - sevRank(b.severity);
        if (diff !== 0) return diff;
        return (b.at || 0) - (a.at || 0);
      });
  }

  function getMutedCount(nowMs = Date.now()) {
    return state.alerts.filter(alert => isAlertMuted(alert, nowMs)).length;
  }

  function getUnackedHighAlerts(nowMs = Date.now()) {
    return getVisibleAlerts(nowMs).filter(
      alert => alert.severity === "high" && !state.dismissedBannerFingerprints.has(alert.fingerprint),
    );
  }

  function setNotice(tone, text, ttlMs = 4500) {
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    state.notice = text ? { tone, text } : null;
    notifyUI();
    if (text && ttlMs > 0) {
      noticeTimer = setTimeout(() => {
        noticeTimer = null;
        if (disposed) return;
        state.notice = null;
        notifyUI();
      }, ttlMs);
    }
  }

  async function persistAuditLog() {
    if (disposed || !ctx?.storage?.set) return;
    try {
      await ctx.storage.set(AUDIT_STORAGE_KEY, state.auditLog.slice(0, AUDIT_LIMIT));
    } catch {
      // ignore storage write failure
    }
  }

  function appendAudit(eventType, message, sessionTitle = "") {
    const entry = {
      at: Date.now(),
      type: eventType,
      message: truncateText(message, 180),
      sessionTitle: truncateText(sessionTitle, 80),
    };
    state.auditLog = [entry, ...state.auditLog].slice(0, AUDIT_LIMIT);
    void persistAuditLog();
  }

  function loadSettingsFromStorage() {
    if (disposed || !ctx?.storage?.get) return Promise.resolve(state.settings);
    if (settingsLoad) return settingsLoad;
    const revision = settingsRevision;
    settingsLoad = Promise.all(SETTING_KEYS.map(async key => {
      try { return [key, await ctx.storage.get(key)]; }
      catch { return [key, state.settings[key]]; }
    })).then(entries => {
      if (!disposed && revision === settingsRevision) state.settings = normalizeSettings(Object.fromEntries(entries));
      return state.settings;
    }).finally(() => { settingsLoad = null; });
    return settingsLoad;
  }

  async function loadAuditFromStorage() {
    if (!ctx.storage?.get) return;
    try {
      const saved = await ctx.storage.get(AUDIT_STORAGE_KEY);
      if (!disposed && Array.isArray(saved)) {
        state.auditLog = saved.filter(item => typeof item?.message === "string").slice(0, AUDIT_LIMIT);
      }
    } catch {}
  }

  function guardAlertSnapshot() {
    return {
      version: 1, source: PLUGIN_ID, updatedAt: Date.now(),
      alerts: (state.settings.linkCockpit ? getVisibleAlerts().filter(alert => !state.dismissedBannerFingerprints.has(alert.fingerprint)).slice(0, 20) : []).map(alert => ({
        id: alert.id.slice(0, 160), sessionId: alert.sessionId.slice(0, 160), sessionTitle: truncateText(alert.sessionTitle, 160),
        kind: alert.severity === "warning" ? (alert.kind === "TASK_STALLED" ? "TASK_STALL_SUSPECTED" : "CACHE_DROP_NOTICE") : alert.kind,
        level: alert.level, severity: alert.severity, reasonCode: alert.reasonCode,
        summary: alert.kind === "CACHE_MISS_SPIKE" ? `最新可比较回合的缓存命中相对下降 ${alert.relativeDropPct}%` : truncateText(alert.summary, 200),
        taskId: alert.taskId, agentId: alert.agentId, interactionId: alert.interactionId,
        stalledMs: alert.stalledMs, at: alert.at, sinceMs: alert.sinceMs,
        evidenceSource: alert.evidenceSource, lastProgressMs: alert.lastProgressMs,
      })),
    };
  }

  function notifyUI() {
    if (disposed) return;
    for (const render of panelRenderers) {
      try { render(); } catch {}
    }
    syncFloatingBanner();
  }

  function recordAlerts(alerts) {
    for (const alert of alerts) {
      if (state.seenAuditFingerprints.has(alert.fingerprint)) continue;
      state.seenAuditFingerprints.add(alert.fingerprint);
      if (state.seenAuditFingerprints.size > 120) {
        state.seenAuditFingerprints.delete(state.seenAuditFingerprints.values().next().value);
      }
      const [label, message] = {
        TOOL_LOOP: ["工具熔断告警", `工具 ${alert.toolName} 连续失败 ${alert.failCount} 次：${alert.summary}`],
        TASK_STALLED: [alert.level === "suspected_stall" ? "任务进展关注" : "后台任务异常", alert.summary],
        CACHE_MISS_SPIKE: ["缓存异常预警", `近期有效轮次缓存失效率达 ${alert.aggregateMissPct}%（${alert.highMissCount}/${alert.eligibleCount} 轮超阈值）`],
      }[alert.kind];
      appendAudit(label, message, alert.sessionTitle);
    }
  }

  function updateAlerts(kind, sessionId, alerts) {
    state.alerts = state.alerts.filter(alert => alert.kind !== kind || alert.sessionId !== sessionId).concat(alerts);
    recordAlerts(alerts);
    notifyUI();
  }

  function sessionTitle(id) {
    return state.inspectedSessions.find(session => session.sessionId === id)?.title || id;
  }

  function inspectTasks(sessionId, title, entry, nowMs) {
    return detectStalledTaskAlerts({
      sessionId, sessionTitle: title, tasks: [...entry.tasks.values()], view: taskViews.get(sessionId),
      stallMinutes: state.settings.taskStallMinutes, subagentStallMinutes: state.settings.subagentStallMinutes,
      nowMs, taskObservations: state.taskObservations, coverage: entry.coverage,
    });
  }

  function scheduleTaskDeadline() {
    clearTimeout(taskDeadline);
    taskDeadline = null;
    let nextDelay = Infinity;
    for (const task of state.runningTasks) if (task.nextCheckMs > 0) nextDelay = Math.min(nextDelay, task.nextCheckMs);
    if (!disposed && Number.isFinite(nextDelay)) {
      taskDeadline = setTimeout(() => updateStreamedTasks(), nextDelay);
      taskDeadline?.unref?.();
    }
  }

  function updateStreamedTasks(onlyId) {
    const nowMs = Date.now();
    for (const [sessionId, entry] of journal.sessions) {
      if (onlyId && sessionId !== onlyId) continue;
      const { alerts, inspectedTasks } = inspectTasks(sessionId, sessionTitle(sessionId), entry, nowMs);
      state.runningTasks = state.runningTasks.filter(task => task.sessionId !== sessionId).concat(inspectedTasks);
      if (entry.coverage === "complete") {
        state.alerts = state.alerts.filter(alert => alert.kind !== "TASK_STALLED" || alert.sessionId !== sessionId).concat(alerts);
      } else {
        const coveredTaskIds = new Set(inspectedTasks.filter(task => task.terminal || task.coverage === "complete").map(task => task.taskId));
        const alertByTaskId = new Map(alerts.map(alert => [alert.taskId, alert]));
        state.alerts = state.alerts.filter(alert => {
          if (alert.kind !== "TASK_STALLED" || alert.sessionId !== sessionId) return true;
          if (alertByTaskId.has(alert.taskId)) return false;
          if (coveredTaskIds.has(alert.taskId)) return false;
          if (!entry.tasks.has(alert.taskId) && (entry.listRevisions.has("") || entry.listRevisions.has(alert.agentId || "main"))) return false;
          return true;
        }).concat(alerts);
      }
      recordAlerts(alerts);
    }
    scheduleTaskDeadline();
    notifyUI();
  }

  function scheduleCacheRefresh(sessionId) {
    if (!sessionId || !ctx.core?.request) return;
    boundedAdd(cacheSessions, sessionId, 6);
    if (eventDebounceTimer !== null) return;
    eventDebounceTimer = setTimeout(async () => {
      eventDebounceTimer = null;
      const pending = [...cacheSessions];
      cacheSessions.clear();
      const scope = createScanDeadline(ctx.core);
      pendingCacheScopes.add(scope);
      try {
        await Promise.all(pending.map(async id => {
          try {
            const turns = await scope.request("cache.turns", { id, sessionId: id, limit: 12 });
            if (disposed) return;
            const alert = detectCacheMissSpikeAlert({
              sessionId: id, sessionTitle: sessionTitle(id), turns,
              missThresholdPct: state.settings.cacheMissThresholdPct, minInputTokens: state.settings.cacheMinInputTokens,
            });
            updateAlerts("CACHE_MISS_SPIKE", id, alert ? [alert] : []);
          } catch { /* Keep the previous alert until a successful cache read. */ }
        }));
      } finally {
        scope.dispose();
        pendingCacheScopes.delete(scope);
      }
    }, state.settings.scanIntervalSeconds * 1000);
    eventDebounceTimer?.unref?.();
  }

  function handleActivity(event) {
    const id = String(event?.session_id || event?.sessionId || "");
    if (disposed || !id) return;
    const payload = event.payload || {};
    const type = event.type;
    const seq = Number(event._seq ?? event.seq);
    const stream = event._bootId || "";
    const last = lastActivity.get(id);
    if (Number.isFinite(seq)) {
      if (last?.stream === stream && seq <= last.seq) return;
      if (lastActivity.size >= 500 && !last) lastActivity.delete(lastActivity.keys().next().value);
      lastActivity.set(id, { stream, seq });
    }
    const publishedAt = parseTimestampMs(payload.at ?? event.at);
    const taskEvent = ["task.list", "task.updated", "task.ended"].includes(type);
    if (publishedAt > 0 && publishedAt < activatedAt && !taskEvent) return;
    if (journal.apply(id, event)) updateStreamedTasks(id);
    if (taskEvent) return;
    const agentId = String(event.agent_id || event.agentId || "main");
    const boundary = type === "turn.started" || type === "turn.ended" || type === "turns.failed";
    if (!boundary && type !== "tool.call.started" && type !== "tool.result") return;
    const record = toolStreaks.get(id) || { turnId: "", events: [] };
    const turnId = String(event.turn_id || event.turnId || payload.turn_id || payload.turnId || record.turnId);
    if (type !== "turn.started" && turnId && record.turnId && turnId !== record.turnId && agentId === "main") return;
    if (boundary && agentId !== "main") return;
    if (boundary) {
      record.turnId = turnId;
      record.events = [{ kind: "boundary", turnId, at: publishedAt || Date.now() }];
      if (type !== "turn.started") scheduleCacheRefresh(id);
    } else {
      const sample = streamToolEvent(event, turnId, Date.now());
      if (!sample) return;
      const duplicate = sample.id && record.events.findIndex(item => item.id === sample.id && item.turnId === sample.turnId);
      if (sample.id && duplicate >= 0) {
        if (!record.events[duplicate].inFlight) return;
        record.events.splice(duplicate, 1, sample);
      } else record.events.push(sample);
      record.turnId ||= turnId;
      record.events = record.events.slice(-60);
    }
    toolStreaks.set(id, record);
    if (toolStreaks.size > 100) toolStreaks.delete(toolStreaks.keys().next().value);
    const alert = detectToolLoopAlert({ sessionId: id, sessionTitle: sessionTitle(id), events: record.events, threshold: state.settings.toolFailThreshold });
    updateAlerts("TOOL_LOOP", id, alert ? [alert] : []);
  }

  const { runScan, dispose: disposeScan } = createGuardScanner({
    ctx, state, isDisposed: () => disposed, getPanelRoot: () => panelRoot, notifyUI, setNotice, journal, taskViews,
    toolStreaks, inspectTasks, recordAlerts, scheduleTaskDeadline, getVisibleAlerts,
    onComplete: () => cockpitLink?.sync(guardAlertSnapshot(), { verify: true }),
  });
  const actions = createGuardActions({
    ctx, state, isDisposed: () => disposed, notifyUI, appendAudit, setNotice, runScan, linkedCockpitAlerts,
    invalidateSettings: () => { settingsRevision += 1; },
  });
  const { disposeFloatingBanner, syncFloatingBanner } = createGuardFloating({
    ctx, state, isDisposed: () => disposed, getPanel: () => panelHandle, getUnackedHighAlerts, guardAlertSnapshot,
    cockpitLink, linkedCockpitAlerts, openSession: actions.openSession, runScan,
  });
  const renderRightPanel = createGuardPanel({
    ctx, state, panelRenderers, getVisibleAlerts, getMutedCount, runScan, auditLimit: AUDIT_LIMIT, persistAuditLog, notifyUI, ...actions,
    setPanelRoot(next, previous) { if (!previous || panelRoot === previous) panelRoot = next; },
  });
  await Promise.all([loadSettingsFromStorage(), loadAuditFromStorage()]);
  if (disposed) return { status: "disposed", dispose() {} };

  if (ctx?.rightPanel?.mount) {
    panelHandle = ctx.rightPanel.mount({
      title: "防卡死提醒",
      render: renderRightPanel,
    });
    if (ctx?.plugin?.surface === "popout") {
      panelHandle.open?.();
      void runScan("open");
    } else if (ctx?.entry?.add) {
      subscriptions.push(
        ctx.entry.add({
          id: "guard-panel",
          title: "防卡死提醒",
          open: () => {
            panelHandle?.open?.();
            void runScan("entry");
          },
        }));
    }
  }

  if (ctx?.commands?.register) {
    try {
      await ctx.commands.register(COMMAND_OPEN, {
        title: "打开防卡死提醒面板",
        run: () => {
          panelHandle?.open?.();
          void runScan("command");
          return { opened: Boolean(panelHandle) };
        },
      });
      registeredCommands.push(COMMAND_OPEN);
    } catch (err) {
      ctx.log?.("warn", `注册命令 ${COMMAND_OPEN} 失败：${errorText(err)}`);
    }

    try {
      await ctx.commands.register(COMMAND_SCAN_NOW, {
        title: "立即检查卡死与报错",
        run: () => runScan("command"),
      });
      registeredCommands.push(COMMAND_SCAN_NOW);
    } catch (err) {
      ctx.log?.("warn", `注册命令 ${COMMAND_SCAN_NOW} 失败：${errorText(err)}`);
    }
    if (canLinkCockpit) {
      try {
        await ctx.commands.register(COMMAND_GUARD_SNAPSHOT, {
          title: "获取防卡死提醒摘要",
          run: () => guardAlertSnapshot(),
        });
        registeredCommands.push(COMMAND_GUARD_SNAPSHOT);
      } catch (err) {
        ctx.log?.("warn", `注册命令 ${COMMAND_GUARD_SNAPSHOT} 失败：${errorText(err)}`);
      }
    }
  }

  subscriptions.push(safeSubscribe(ctx, "activity", handleActivity));
  const onSettingsChange = () => {
    if (!disposed) void loadSettingsFromStorage().then(() => { if (!disposed) updateStreamedTasks(); });
  };
  const stopSettingsWatch = watchPluginSettings(PLUGIN_ID, onSettingsChange);
  const onFocus = () => {
    if (Date.now() - lastFocus < 1000) return;
    lastFocus = Date.now();
    onSettingsChange();
    cockpitLink?.sync(guardAlertSnapshot(), { reprobe: true });
  };
  globalThis.addEventListener?.("focus", onFocus);
  if (typeof ctx.core?.request === "function") {
    pollTimer = setInterval(() => { void runScan("poll"); }, 30_000);
    pollTimer?.unref?.();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    disposeScan();
    for (const scope of pendingCacheScopes) scope.dispose();
    pendingCacheScopes.clear();
    clearInterval(pollTimer);
    cockpitLink?.dispose(guardAlertSnapshot());
    clearTimeout(taskDeadline);
    if (eventDebounceTimer) {
      clearTimeout(eventDebounceTimer);
      eventDebounceTimer = null;
    }
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    globalThis.removeEventListener?.("focus", onFocus);
    stopSettingsWatch();
    journal.sessions.clear();
    taskViews.clear();
    toolStreaks.clear();
    lastActivity.clear();
    cacheSessions.clear();
    for (const sub of subscriptions.splice(0, subscriptions.length)) {
      try { sub?.dispose?.(); } catch {}
    }
    disposeFloatingBanner();
    if (panelHandle) {
      const h = panelHandle;
      panelHandle = null;
      try { h.dispose(); } catch {}
    }
    for (const cmd of registeredCommands.splice(0, registeredCommands.length)) {
      try {
        void ctx?.commands?.unregister?.(cmd)?.catch?.(() => {});
      } catch {}
    }
    panelRenderers.clear();
    state.taskObservations.clear();
    state.busyKeys.clear();
  }

  ctx?.onDispose?.(dispose);

  return { status: "active", dispose };
}

import { watchPluginSettings } from "../services/settings-events.js";
import { createTaskEventQueue } from "../state/view-cache.js";
import { createRefreshQueue } from "../state/polling.js";
import { createSurfaceRegistry } from "../state/store.js";
import { taskActivityObservation, taskIdentity } from "../model/stall-policy.js";
import { createCockpitCards } from "../ui/cards.js";
import { createCockpitPanel } from "../ui/panel.js";
import { createCockpitHud, createFrameScheduler } from "../ui/hud.js";
import { PLUGIN_ID, COMMAND_OPEN, COMMAND_TOGGLE_HUD, COMMAND_RECEIVE_GUARD_ALERTS, COMMAND_GUARD_SNAPSHOT, normalizeGuardAlerts, budgetHudGuardSnapshot, mergeGuardAlerts, guardAlertKey } from "../model/guard-alerts.js";
import { COMMAND_RECEIVE_RELAY_SNAPSHOT, COMMAND_RELAY_SNAPSHOT, COMMAND_RELAY_OPEN, normalizeRelaySnapshot, mergeRelayStatus } from "../model/relay-status.js";
import { STORAGE_FLOATING_OPEN, STORAGE_FLOATING_COLLAPSED, STORAGE_HUD_GUARD_ALERTS, STORAGE_HUD_RELAY_SNAPSHOT, STORAGE_HUD_COLLAPSED, DEFAULT_SETTINGS, normalizeSettings } from "../services/storage.js";
import { errorText, formatDuration, truncateText, firstNonEmptyString } from "../model/format.js";
import { normalizeSessionItem, viewHasActiveApprovals, stripApprovalsFromView, classifyCockpitSessions } from "../model/session-classifier.js";
import { HUD_EXPANDED_WIDTH, HUD_COLLAPSED_WIDTH, HUD_COLLAPSED_SUSPECTED_WIDTH, HUD_COLLAPSED_DISCONNECTED_WIDTH, HUD_RESIZE_EPSILON_PX, HUD_RESIZE_DEBOUNCE_MS, hasHostFeature, resolveCollapsedLayoutMode, measureHudTargetHeight, isNativeHudSurface } from "../services/hud-bridge.js";
import { createSessionRefresh } from "../services/sessions.js";
import { safeSubscribe, turnIdOf, activityTime, applyTurnBoundary, rememberEndedInteraction } from "../services/activity.js";
import { applyThemeToElement, createStyleRegistry, STYLE_ATTR, STYLE_VALUE, ACTIVITY_ICON_PATH } from "../ui/dom.js";

export * from "../model/guard-alerts.js";
export * from "../model/relay-status.js";
export { evaluateTaskProgress, classifyTaskKind } from "../model/stall-policy.js";
export { normalizeSettings, STORAGE_HUD_COLLAPSED } from "../services/storage.js";
export { shortWorkdir, formatDuration, formatTokens } from "../model/format.js";
export { classifyCockpitSessions, extractPendingApprovals } from "../model/session-classifier.js";
export { hasHostFeature, resolveCollapsedLayoutMode, measureHudTargetHeight, isNativeHudSurface } from "../services/hud-bridge.js";
const CONFIRM_TIMEOUT_MS = 5000;
const SETTINGS_RELOAD_TTL_MS = 30000;

export async function activate(ctx) {
  let disposed = false;
  const cleanupHandles = [];
  const activeTimeouts = new Set();
  const renderedRoots = new Set();
  const surfaceListeners = new Set();
  const styleRegistry = createStyleRegistry();

  let pollTimer = null;
  let tickTimer = null;
  let activityDebounceTimer = null;
  let needsForcedViews = false;
  const surfaceRegistry = createSurfaceRegistry();
  let lastFocusRefresh = 0;
  let hasSessionSnapshot = false;
  let guardSnapshotGreatestTime = 0;
  let guardStorageWrites = Promise.resolve();
  let relaySnapshotGreatestTime = 0;
  let relayStorageWrites = Promise.resolve();
  const activityTypes = new Set([
    "turn.started", "turn.ended", "turns.failed", "tool.call.started", "tool.result",
    "interaction.pending", "interaction.ended", "task.list", "task.updated", "task.ended", "task.output",
    "subagent.started", "subagent.completed", "subagent.failed", "turn.updated", "turn.step.completed",
  ]);
  const visibleRoots = new Set();
  let mainHandle = null;
  let mainHostEl = null;
  let panelHandle = null;
  let floatingHandle = null;
  let latestSessions = [];
  let lastSettingsLoadMs = 0;
  let lastHudHeight = 0;
  let lastHudWidth = 0;
  let pendingHudHeight = 0;
  let pendingHudWidth = 0;
  let hudResizeTimer = null;
  let hudHintTimer = null;
  let hudPrefsRestored = !ctx?.storage?.get;
  let hudPrefsResolved = false;
  let hudCollapsedTouched = false;
  let pendingImmediateHudResize = false;
  let currentTheme = ctx?.ui?.theme?.() || null;
  let guardAlertsSeq = 0;
  let relaySnapshotSeq = 0;

  const hudControllers = new WeakMap();
  const observedHeights = new WeakMap();
  const viewCache = new Map();
  const tasksCache = new Map();
  const activityById = new Map();
  const firstSeenApprovals = new Map();
  const runningSinceMap = new Map();
  const taskObservations = new Map();
  const seenAutoHudApprovals = new Set();

  const initialWindowHeight = (
    typeof window !== "undefined"
    && Number.isFinite(window.innerHeight)
    && window.innerHeight > 0
  ) ? Math.round(window.innerHeight) : 0;

  const state = {
    loading: true,
    refreshing: false,
    disconnected: false,
    error: "",
    partialErrorCount: 0,
    notice: "",
    noticeTone: "neutral",
    lastUpdatedMs: 0,
    filter: "all",
    hudFilter: "all",
    hudCollapsed: false,
    hudActualHeight: initialWindowHeight,
    hudPinned: true,
    hudPinBusy: false,
    hudHint: "",
    settings: { ...DEFAULT_SETTINGS },
    approvals: [],
    stalledOrError: [],
    guardAlerts: [],
    running: [],
    recentIdle: [],
    showRecentInActive: false,
    scannedCount: 0,
    busyActions: new Set(),
    cardErrors: new Map(),
    expandedSummaries: new Set(),
    confirmKey: "",
    confirmTimer: null,
    nativeHudOpen: false,
    floatingHudOpen: false,
    floatingHudCollapsed: false,
    suspected: [],
    guardSyncError: "",
    guardSnapshotUpdatedAt: 0,
    relayRun: null,
    relaySnapshotUpdatedAt: 0,
    readback: new Set(),
  };

  function trackCleanup(item) {
    if (!item) return;
    cleanupHandles.push(item);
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

  function clearTrackedTimeout(id) {
    if (id === null || id === undefined) return;
    clearTimeout(id);
    activeTimeouts.delete(id);
  }

  function clearConfirm() {
    if (state.confirmTimer !== null) {
      clearTrackedTimeout(state.confirmTimer);
      state.confirmTimer = null;
    }
    state.confirmKey = "";
  }

  function armConfirm(key) {
    clearConfirm();
    state.confirmKey = key;
    state.confirmTimer = scheduleTimeout(() => {
      state.confirmTimer = null;
      if (state.confirmKey === key) {
        state.confirmKey = "";
        notifyRender();
      }
    }, CONFIRM_TIMEOUT_MS);
    notifyRender();
  }

  function setNotice(text, tone = "neutral") {
    state.notice = text;
    state.noticeTone = tone;
    notifyRender();
  }

  function showHudHint(text) {
    state.hudHint = text;
    if (hudHintTimer !== null) {
      clearTrackedTimeout(hudHintTimer);
      hudHintTimer = null;
    }
    if (text) {
      hudHintTimer = scheduleTimeout(() => {
        hudHintTimer = null;
        if (state.hudHint === text) {
          state.hudHint = "";
          notifyRender();
        }
      }, 3200);
    }
    notifyRender();
  }

  function supportsCompactHud() {
    return hasHostFeature(ctx, "hud.compact");
  }

  function resolveActualHudHeight(returned) {
    if (returned && typeof returned === "object" && Number.isFinite(returned.height) && returned.height > 0) {
      return Math.round(returned.height);
    }
    if (typeof window !== "undefined" && Number.isFinite(window.innerHeight) && window.innerHeight > 0) {
      return Math.round(window.innerHeight);
    }
    return 0;
  }

  function applyCollapsedLayoutClass(root) {
    if (!root) return;
    if (!state.hudCollapsed) {
      root.classList.remove("is-collapsed");
      root.classList.remove("is-collapsed-compact");
      root.classList.remove("is-collapsed-centered");
      root.classList.add("is-expanded");
      root.setAttribute("data-ekdp-hud-collapsed", "false");
      root.removeAttribute("data-ekdp-hud-collapsed-mode");
      return;
    }
    const mode = resolveCollapsedLayoutMode({
      supportsCompact: supportsCompactHud(),
      actualHeight: state.hudActualHeight || resolveActualHudHeight(null),
    });
    root.classList.remove("is-expanded");
    root.classList.add("is-collapsed");
    root.classList.toggle("is-collapsed-compact", mode === "compact");
    root.classList.toggle("is-collapsed-centered", mode === "centered");
    root.setAttribute("data-ekdp-hud-collapsed", "true");
    root.setAttribute("data-ekdp-hud-collapsed-mode", mode);
  }

  function persistHudCollapsed() {
    if (!ctx?.storage?.set) return;
    void ctx.storage.set(STORAGE_HUD_COLLAPSED, state.hudCollapsed).catch(() => {});
  }

  function setHudCollapsed(nextCollapsed, { persist = true, immediateResize = true } = {}) {
    const target = Boolean(nextCollapsed);
    hudCollapsedTouched = true;
    const changed = state.hudCollapsed !== target;
    state.hudCollapsed = target;
    if (persist) persistHudCollapsed();
    if (immediateResize) pendingImmediateHudResize = true;
    if (changed || immediateResize) {
      notifyRender();
    }
  }

  function computeTargetHudWidth() {
    if (!state.hudCollapsed) return HUD_EXPANDED_WIDTH;
    if (state.disconnected) return HUD_COLLAPSED_DISCONNECTED_WIDTH;
    if (state.suspected.length > 0) return HUD_COLLAPSED_SUSPECTED_WIDTH;
    return HUD_COLLAPSED_WIDTH;
  }

  function applyHudResize(targetHeight, root, { force = false, targetWidth = computeTargetHudWidth() } = {}) {
    if (disposed || typeof ctx?.ui?.resizeHud !== "function") return;
    if (!Number.isFinite(targetHeight) || targetHeight <= 0) return;
    const baseline = force && state.hudActualHeight > 0 ? state.hudActualHeight : lastHudHeight;
    const widthChanged = Number.isFinite(targetWidth) && targetWidth > 0 && lastHudWidth !== targetWidth;
    if (!widthChanged && baseline > 0 && Math.abs(targetHeight - baseline) < HUD_RESIZE_EPSILON_PX) return;
    lastHudHeight = targetHeight;
    lastHudWidth = targetWidth;
    const handleResult = returned => {
      if (disposed) return;
      const actual = resolveActualHudHeight(returned);
      if (actual > 0 && actual !== state.hudActualHeight) {
        state.hudActualHeight = actual;
        if (root && root.isConnected) {
          applyCollapsedLayoutClass(root);
        }
      }
    };
    try {
      const resizeOpts = { width: targetWidth, collapsed: state.hudCollapsed };
      const result = ctx.ui.resizeHud(targetHeight, resizeOpts);
      if (result && typeof result.then === "function") {
        result.then(handleResult, () => {
          handleResult(null);
        });
      } else {
        handleResult(result);
      }
    } catch {
      handleResult(null);
    }
  }

  const frameResize = createFrameScheduler(root => measureAndResize(root));
  function scheduleHudResizeFromDom(root, { immediate = false } = {}) {
    if (immediate) {
      frameResize.dispose();
      measureAndResize(root, true);
    } else frameResize.schedule(root);
  }

  function measureAndResize(root, immediate = false) {
    if (disposed || typeof ctx?.ui?.resizeHud !== "function") return;
    if (!hudPrefsRestored && !hudCollapsedTouched) return;
    const targetHeight = measureHudTargetHeight(root, {
      collapsed: state.hudCollapsed,
      supportsCompact: supportsCompactHud(),
      observedHeights,
    });
    if (!Number.isFinite(targetHeight) || targetHeight <= 0) return;
    const targetWidth = computeTargetHudWidth();

    const baseline = immediate && state.hudActualHeight > 0 ? state.hudActualHeight : lastHudHeight;
    const widthChanged = lastHudWidth !== targetWidth;
    if (!widthChanged && baseline > 0 && Math.abs(targetHeight - baseline) < HUD_RESIZE_EPSILON_PX && hudResizeTimer === null) {
      return;
    }
    if (!immediate && hudResizeTimer !== null && pendingHudWidth === targetWidth && Math.abs(targetHeight - pendingHudHeight) < HUD_RESIZE_EPSILON_PX) {
      return;
    }

    pendingHudHeight = targetHeight;
    pendingHudWidth = targetWidth;
    if (hudResizeTimer !== null) {
      clearTrackedTimeout(hudResizeTimer);
      hudResizeTimer = null;
    }

    if (immediate || lastHudHeight === 0) {
      applyHudResize(targetHeight, root, { force: immediate, targetWidth });
      return;
    }

    hudResizeTimer = scheduleTimeout(() => {
      hudResizeTimer = null;
      const latestHeight = pendingHudHeight;
      const latestWidth = pendingHudWidth;
      if (lastHudHeight > 0 && lastHudWidth === latestWidth && Math.abs(latestHeight - lastHudHeight) < HUD_RESIZE_EPSILON_PX) {
        return;
      }
      applyHudResize(latestHeight, root, { targetWidth: latestWidth });
    }, HUD_RESIZE_DEBOUNCE_MS);
  }

  async function toggleHudPin() {
    if (disposed || state.hudPinBusy) return;
    const nextPinned = !state.hudPinned;
    if (typeof ctx?.ui?.setAlwaysOnTop !== "function") {
      showHudHint("当前核心暂不支持切换置顶，默认保持置顶");
      return;
    }
    state.hudPinBusy = true;
    notifyRender();
    try {
      const result = await ctx.ui.setAlwaysOnTop(nextPinned);
      if (disposed) return;
      state.hudPinned = typeof result === "boolean"
        ? result
        : (typeof result?.alwaysOnTop === "boolean" ? result.alwaysOnTop : nextPinned);
    } catch (cause) {
      if (disposed) return;
      showHudHint(`切换置顶失败：${errorText(cause)}`);
    } finally {
      state.hudPinBusy = false;
      notifyRender();
    }
  }

  async function openCockpitFromHud() {
    if (disposed) return;
    if (!isCurrentWindowHud()) {
      openMainArea();
      return;
    }
    if (typeof ctx?.commands?.invoke === "function") {
      try {
        await ctx.commands.invoke(COMMAND_OPEN);
        return;
      } catch (cause) {
        ctx.log?.("warn", `从悬浮小窗展开任务总览失败：${errorText(cause)}`);
      }
    }
    showHudHint("请在主窗口打开「任务总览」");
  }

  function hasNativeHudApi() {
    return typeof ctx?.ui?.openHud === "function";
  }

  function isCurrentWindowHud() {
    if (ctx?.plugin?.surface === "hud") return true;
    for (const root of renderedRoots) {
      if (isNativeHudSurface(ctx, root)) return true;
    }
    return isNativeHudSurface(ctx, null);
  }

  function notifyRender() {
    if (disposed) return;
    for (const listener of surfaceListeners) {
      try {
        listener();
      } catch (cause) {
        ctx.log?.("warn", `刷新任务总览视图失败：${errorText(cause)}`);
      }
    }
  }

  function applyThemeAll(theme) {
    if (disposed) return;
    currentTheme = theme;
    for (const root of renderedRoots) {
      applyThemeToElement(root, theme, ctx);
    }
  }

  function updateLiveClocks() {
    if (disposed) return;
    if (state.approvals.length === 0 && state.stalledOrError.length === 0 && state.suspected.length === 0 && state.running.length === 0) return;
    const now = Date.now();
    for (const root of visibleRoots) {
      if (!root.isConnected || root.ownerDocument.visibilityState === "hidden") continue;
      const nodes = root.querySelectorAll("[data-ekdp-live-since]");
      for (const node of nodes) {
        const since = Number(node.getAttribute("data-ekdp-live-since"));
        const prefix = node.getAttribute("data-ekdp-live-prefix") || "";
        if (Number.isFinite(since) && since > 0) {
          node.textContent = `${prefix}${formatDuration(Math.max(0, now - since))}`;
        }
      }
    }
  }

  async function loadSettings(force = false) {
    const now = Date.now();
    if (!force && lastSettingsLoadMs > 0 && now - lastSettingsLoadMs < SETTINGS_RELOAD_TTL_MS) {
      return;
    }
    lastSettingsLoadMs = now;
    if (!ctx?.storage?.get) return;
    const previous = state.settings;
    try {
      const [stallMinutes, subagentStallMinutes, pollSeconds, hudAutoShow] = await Promise.all([
        ctx.storage.get("stallMinutes").catch(() => undefined),
        ctx.storage.get("subagentStallMinutes").catch(() => undefined),
        ctx.storage.get("pollSeconds").catch(() => undefined),
        ctx.storage.get("hudAutoShow").catch(() => undefined),
      ]);
      if (disposed) return;
      state.settings = normalizeSettings({
        stallMinutes: stallMinutes !== undefined ? stallMinutes : DEFAULT_SETTINGS.stallMinutes,
        subagentStallMinutes,
        pollSeconds: pollSeconds !== undefined ? pollSeconds : DEFAULT_SETTINGS.pollSeconds,
        hudAutoShow: hudAutoShow !== undefined ? hudAutoShow : DEFAULT_SETTINGS.hudAutoShow,
      });
      if (state.settings.pollSeconds !== previous.pollSeconds) resetPollTimer();
      if (Object.keys(previous).some(key => previous[key] !== state.settings[key])) {
        updateSessionClassification();
        notifyRender();
      }
    } catch {
      // keep existing settings
    }
  }

  function applyGuardAlerts(alerts, updatedAt) {
    if (updatedAt && updatedAt < guardSnapshotGreatestTime) return false;
    guardSnapshotGreatestTime = Math.max(guardSnapshotGreatestTime, updatedAt || 0);
    state.guardAlerts = alerts;
    updateSessionClassification();
    notifyRender();
    return true;
  }

  function saveHudGuardAlerts(alerts) {
    if (!state.nativeHudOpen || !ctx.storage?.set) return;
    const snapshot = budgetHudGuardSnapshot(alerts, Date.now());
    guardStorageWrites = guardStorageWrites.then(async () => {
      if (disposed) return;
      try {
        await ctx.storage.set(STORAGE_HUD_GUARD_ALERTS, snapshot);
        state.guardSyncError = snapshot.dropped ? `悬浮小窗省略了 ${snapshot.dropped} 条较早提醒` : "";
        state.guardSnapshotUpdatedAt = snapshot.updatedAt;
      } catch (cause) {
        state.guardSyncError = `悬浮小窗提醒同步失败：${errorText(cause)}`;
      }
      notifyRender();
    });
  }

  function restoreGuardAlerts() {
    if (disposed || isCurrentWindowHud() || (!canRefreshSurfaces() && !state.nativeHudOpen) || typeof ctx?.commands?.invoke !== "function") return;
    const seq = ++guardAlertsSeq;
    void Promise.resolve().then(() => ctx.commands.invoke(COMMAND_GUARD_SNAPSHOT)).then(snapshot => {
      if (disposed || seq !== guardAlertsSeq || snapshot?.source !== "kimicode-plus.guard" || snapshot.version !== 1 || !Array.isArray(snapshot.alerts)) return;
      const alerts = normalizeGuardAlerts(snapshot.alerts);
      if (applyGuardAlerts(alerts, Number(snapshot.updatedAt) || 0)) saveHudGuardAlerts(alerts);
    }).catch(error => {
      if (!disposed && seq === guardAlertsSeq && ["PLUGIN_COMMAND_UNKNOWN", "PLUGIN_COMMAND_UNAVAILABLE"].includes(error?.code)) {
        applyGuardAlerts([], 0);
        saveHudGuardAlerts([]);
      }
    });
  }

  function receiveGuardAlerts(input) {
    if (disposed || isCurrentWindowHud() || input?.source !== "kimicode-plus.guard" || input.version !== 1 || !Array.isArray(input.alerts)) return { received: [] };
    guardAlertsSeq += 1;
    const alerts = normalizeGuardAlerts(input.alerts);
    if (!applyGuardAlerts(alerts, Number(input.updatedAt) || 0)) return { received: [] };
    saveHudGuardAlerts(alerts);
    const visibleIds = new Set(latestSessions.map(item => normalizeSessionItem(item)?.id));
    const accepted = new Set(alerts.filter(alert => visibleIds.has(alert.sessionId)).map(guardAlertKey));
    return { received: canRefreshSurfaces() && !state.loading && !state.disconnected && !(state.error && !state.scannedCount)
      ? input.alerts.filter(alert => typeof alert?.id === "string" && accepted.has(guardAlertKey(alert))).map(alert => alert.id) : [] };
  }

  function applyRelayRun(run, updatedAt) {
    if (updatedAt && updatedAt < relaySnapshotGreatestTime) return false;
    relaySnapshotGreatestTime = Math.max(relaySnapshotGreatestTime, updatedAt || 0);
    state.relayRun = run || null;
    state.relaySnapshotUpdatedAt = updatedAt || state.relaySnapshotUpdatedAt;
    updateSessionClassification();
    maybeAutoShowHud();
    notifyRender();
    return true;
  }

  function saveHudRelaySnapshot(run, updatedAt = Date.now()) {
    if (!state.nativeHudOpen || !ctx.storage?.set) return;
    const payload = {
      source: "kimicode-plus.relay",
      version: 1,
      updatedAt: Number.isFinite(updatedAt) && updatedAt > 0 ? Math.round(updatedAt) : Date.now(),
      run: run || null,
    };
    relayStorageWrites = relayStorageWrites.then(async () => {
      if (disposed) return;
      try {
        await ctx.storage.set(STORAGE_HUD_RELAY_SNAPSHOT, payload);
      } catch {
        // ignore HUD relay snapshot persistence failure
      }
    });
  }

  function restoreRelaySnapshot() {
    if (disposed || isCurrentWindowHud() || (!canRefreshSurfaces() && !state.nativeHudOpen) || typeof ctx?.commands?.invoke !== "function") return;
    const seq = ++relaySnapshotSeq;
    void Promise.resolve().then(() => ctx.commands.invoke(COMMAND_RELAY_SNAPSHOT)).then(raw => {
      if (disposed || seq !== relaySnapshotSeq) return;
      const normalized = normalizeRelaySnapshot(raw);
      if (!normalized) return;
      if (applyRelayRun(normalized.run, normalized.updatedAt)) {
        saveHudRelaySnapshot(normalized.run, normalized.updatedAt);
      }
    }).catch(error => {
      if (!disposed && seq === relaySnapshotSeq && ["PLUGIN_COMMAND_UNKNOWN", "PLUGIN_COMMAND_UNAVAILABLE"].includes(error?.code)) {
        if (state.relayRun) {
          applyRelayRun(null, Date.now());
          saveHudRelaySnapshot(null, Date.now());
        }
      }
    });
  }

  function receiveRelaySnapshot(input) {
    if (disposed || isCurrentWindowHud()) return { received: false };
    const normalized = normalizeRelaySnapshot(input);
    if (!normalized) return { received: false };
    relaySnapshotSeq += 1;
    if (!applyRelayRun(normalized.run, normalized.updatedAt)) return { received: false };
    saveHudRelaySnapshot(normalized.run, normalized.updatedAt);
    return { received: true, active: Boolean(normalized.run) };
  }

  async function openRelayRunner({ closeMain = false } = {}) {
    if (disposed) return;
    if (typeof ctx?.commands?.invoke !== "function") {
      if (isCurrentWindowHud()) showHudHint("请在主窗口打开「任务接力」");
      else setNotice("任务接力插件暂不可用。", "warning");
      return;
    }
    try {
      if (closeMain && !isCurrentWindowHud()) closeMainArea();
      await ctx.commands.invoke(COMMAND_RELAY_OPEN, { tab: "runner" });
    } catch {
      if (isCurrentWindowHud()) showHudHint("任务接力插件暂不可用");
      else setNotice("任务接力插件暂不可用。", "warning");
    }
  }

  async function restoreHudPrefs() {
    try {
      if (!ctx?.storage?.get) return;
      const reads = [
        ctx.storage.get(STORAGE_HUD_COLLAPSED).catch(() => undefined),
      ];
      if (!isCurrentWindowHud()) {
        reads.push(
          ctx.storage.get(STORAGE_FLOATING_OPEN).catch(() => undefined),
          ctx.storage.get(STORAGE_FLOATING_COLLAPSED).catch(() => undefined),
        );
      }
      const results = await Promise.all(reads);
      if (disposed) return;
      const hudCollapsedSaved = results[0];
      if (!hudCollapsedTouched && hudCollapsedSaved !== undefined) {
        state.hudCollapsed = Boolean(hudCollapsedSaved);
      }
      if (!isCurrentWindowHud()) {
        const openSaved = results[1];
        const floatingCollapsedSaved = results[2];
        state.floatingHudCollapsed = floatingCollapsedSaved !== undefined
          ? Boolean(floatingCollapsedSaved)
          : Boolean(hudCollapsedSaved);
        if (openSaved === true) {
          if (hasNativeHudApi()) {
            void openNativeHud({ silentFallback: true, persist: false });
          } else {
            openFloatingHud(false);
          }
        }
      } else if (typeof ctx?.ui?.getAlwaysOnTop === "function") {
        try {
          const pinInfo = await ctx.ui.getAlwaysOnTop();
          if (!disposed) {
            if (typeof pinInfo === "boolean") state.hudPinned = pinInfo;
            else if (typeof pinInfo?.alwaysOnTop === "boolean") state.hudPinned = pinInfo.alwaysOnTop;
          }
        } catch {
          // keep default pinned state
        }
      }
    } catch {
      // ignore storage read error
    } finally {
      hudPrefsRestored = true;
      hudPrefsResolved = true;
      if (!disposed && isCurrentWindowHud()) {
        pendingImmediateHudResize = true;
        notifyRender();
      }
    }
  }

  function persistFloatingPrefs() {
    if (!ctx?.storage?.set) return;
    void ctx.storage.set(STORAGE_FLOATING_OPEN, state.nativeHudOpen || state.floatingHudOpen).catch(() => {});
    if (hasNativeHudApi() && !state.floatingHudOpen) return;
    void ctx.storage.set(STORAGE_FLOATING_COLLAPSED, state.floatingHudCollapsed).catch(() => {});
    void ctx.storage.set(STORAGE_HUD_COLLAPSED, state.floatingHudCollapsed).catch(() => {});
  }

  function maybeAutoShowHud() {
    if (disposed || !state.settings.hudAutoShow) return;
    const newIds = [];
    for (const item of state.approvals) {
      if (!seenAutoHudApprovals.has(item.key)) {
        seenAutoHudApprovals.add(item.key);
        newIds.push(item.key);
      }
    }
    if (newIds.length === 0) return;

    if (isCurrentWindowHud()) {
      if (state.hudCollapsed) {
        setHudCollapsed(false, { persist: false, immediateResize: true });
      }
      return;
    }

    if (hasNativeHudApi()) {
      if (!state.nativeHudOpen && hudPrefsResolved) {
        void openNativeHud({ silentFallback: true });
      }
    } else if (!state.floatingHudOpen || state.floatingHudCollapsed) {
      state.floatingHudCollapsed = false;
      openFloatingHud(true);
    }
  }

  async function readHudSnapshot() {
    if (isCurrentWindowHud() && ctx.storage?.get) {
      try {
        const snapshot = await ctx.storage.get(STORAGE_HUD_GUARD_ALERTS);
        if (disposed) return;
        if (Array.isArray(snapshot?.alerts)) {
          const updatedAt = Number(snapshot.updatedAt) || 0;
          if ((!updatedAt && !guardSnapshotGreatestTime && snapshot.expiresAt > Date.now()) || updatedAt >= guardSnapshotGreatestTime && updatedAt > 0) {
            state.guardAlerts = normalizeGuardAlerts(snapshot.alerts);
            guardSnapshotGreatestTime = updatedAt;
            state.guardSnapshotUpdatedAt = updatedAt;
          }
        }
        state.guardSyncError = snapshot?.dropped ? `省略了 ${snapshot.dropped} 条较早提醒` : "";
      } catch (cause) {
        state.guardSyncError = `提醒同步暂不可用：${errorText(cause)}`;
      }
      try {
        const relayRaw = await ctx.storage.get(STORAGE_HUD_RELAY_SNAPSHOT);
        if (disposed) return;
        const normalized = normalizeRelaySnapshot(relayRaw);
        if (normalized && normalized.updatedAt >= relaySnapshotGreatestTime) {
          state.relayRun = normalized.run;
          relaySnapshotGreatestTime = normalized.updatedAt;
          state.relaySnapshotUpdatedAt = normalized.updatedAt;
        }
      } catch {
        // ignore relay snapshot read error in HUD
      }
    }
  }

  function updateSessionClassification(liveIds = new Set(latestSessions.map(raw => normalizeSessionItem(raw)?.id))) {
    const viewsById = new Map();
    const viewFetchedAtById = new Map();
    for (const [sid, entry] of viewCache.entries()) {
      if (entry?.view) {
        viewsById.set(sid, entry.view);
        viewFetchedAtById.set(sid, entry.fetchStartedAt || entry.fetchedAt || 0);
      }
    }
    const tasksById = new Map();
    for (const [sid, tasks] of tasksCache.entries()) {
      tasksById.set(sid, tasks);
    }

    const nowMs = Date.now();
    const classified = classifyCockpitSessions({
      rawSessions: latestSessions,
      viewsById,
      viewFetchedAtById,
      tasksById,
      activityById,
      firstSeenApprovals,
      runningSinceMap,
      stallMinutes: state.settings.stallMinutes,
      subagentStallMinutes: state.settings.subagentStallMinutes,
      taskObservations,
      nowMs,
    });

    if (hasSessionSnapshot) state.guardAlerts = state.guardAlerts.filter(alert => liveIds.has(alert.sessionId));
    const mergedGuard = mergeGuardAlerts(classified, state.guardAlerts, hasSessionSnapshot ? liveIds : new Set(state.guardAlerts.map(alert => alert.sessionId)));
    const issueSessions = new Set(
      [...mergedGuard.stalledOrError, ...mergedGuard.suspected]
        .filter(item => item.kind !== "CACHE_MISS_SPIKE")
        .map(item => item.sessionId),
    );
    const mergedRelay = mergeRelayStatus({
      approvals: classified.approvals,
      stalledOrError: mergedGuard.stalledOrError,
      suspected: mergedGuard.suspected,
      running: classified.running.filter(item => !issueSessions.has(item.sessionId)),
    }, state.relayRun, nowMs);

    const activeApprovalKeys = new Set(mergedRelay.approvals.map(a => a.key));
    for (const key of firstSeenApprovals.keys()) {
      if (!activeApprovalKeys.has(key)) firstSeenApprovals.delete(key);
    }
    for (const key of seenAutoHudApprovals) {
      if (!activeApprovalKeys.has(key)) seenAutoHudApprovals.delete(key);
    }
    for (const key of state.expandedSummaries) {
      if (!activeApprovalKeys.has(key)) state.expandedSummaries.delete(key);
    }
    for (const key of state.cardErrors.keys()) {
      if (!activeApprovalKeys.has(key) && !liveIds.has(key)) state.cardErrors.delete(key);
    }

    state.approvals = mergedRelay.approvals.map(decorateSessionBadges);
    state.stalledOrError = mergedRelay.stalledOrError.map(decorateSessionBadges);
    state.suspected = mergedRelay.suspected.map(decorateSessionBadges);
    state.running = mergedRelay.running.map(decorateSessionBadges);
    state.recentIdle = classified.recentIdle.filter(item => !issueSessions.has(item.sessionId)).map(decorateSessionBadges);
    state.scannedCount = classified.scannedCount;
  }

  const keepaliveById = new Map();
  const recoveryById = new Map();

  function applyKeepAliveSnapshot(raw) {
    if (!raw || typeof raw !== "object" || !Array.isArray(raw.items)) return false;
    keepaliveById.clear();
    for (const item of raw.items) {
      const sid = firstNonEmptyString(item?.sessionId, item?.session_id);
      if (!sid || !item.active) continue;
      const rem = Number(item.remainingCount);
      const label = Number.isFinite(rem) && rem > 0 ? `保活中（剩 ${rem} 次）` : "缓存保活中";
      keepaliveById.set(sid, label);
    }
    return true;
  }

  function applyRecoverySnapshot(raw) {
    if (!raw || typeof raw !== "object") return false;
    if (!Array.isArray(raw.entries) && !Array.isArray(raw.rateLimitedSessions)) return false;
    recoveryById.clear();
    const entries = Array.isArray(raw.entries) ? raw.entries : [];
    for (const entry of entries) {
      if (!entry || entry.kind === "planner") continue;
      const rawId = firstNonEmptyString(entry.id);
      const sid = rawId.startsWith("session:") ? rawId.slice("session:".length) : rawId;
      if (!sid) continue;
      const st = String(entry.status || "").toUpperCase();
      if (st === "WAITING" || st === "RESUMING") {
        recoveryById.set(sid, st === "RESUMING" ? "429 自动续跑中" : "429 等待恢复");
      }
    }
    const rateLimited = Array.isArray(raw.rateLimitedSessions) ? raw.rateLimitedSessions : [];
    for (const item of rateLimited) {
      const sid = firstNonEmptyString(item?.sessionId, item?.session_id, item?.id);
      if (!sid || recoveryById.has(sid)) continue;
      recoveryById.set(sid, raw.enabled ? "429 等待恢复" : "429 待切号/恢复");
    }
    return true;
  }

  function decorateSessionBadges(item) {
    if (!item || !item.sessionId) return item;
    const keepaliveTag = keepaliveById.get(item.sessionId) || "";
    const recoveryTag = recoveryById.get(item.sessionId) || "";
    if (!keepaliveTag && !recoveryTag) return item;
    return { ...item, keepaliveTag, recoveryTag };
  }

  function refreshKeepAliveListOnly() {
    if (disposed || typeof ctx?.core?.request !== "function") return;
    void Promise.resolve()
      .then(() => ctx.core.request("keepalive.list", {}))
      .then(raw => {
        if (disposed || !applyKeepAliveSnapshot(raw)) return;
        updateSessionClassification();
        notifyRender();
      })
      .catch(() => {});
  }

  function refreshAuxiliaryStatus() {
    if (disposed || typeof ctx?.core?.request !== "function") return;
    refreshKeepAliveListOnly();
    void Promise.resolve()
      .then(() => ctx.core.request("recovery.get", {}))
      .then(raw => {
        if (disposed || !applyRecoverySnapshot(raw)) return;
        updateSessionClassification();
        notifyRender();
      })
      .catch(() => {});
  }

  function pruneCachedViewApprovals(sessionId, interactionId = null) {
    if (!sessionId) return;
    const cached = viewCache.get(sessionId);
    if (cached?.view && viewHasActiveApprovals(cached.view)) {
      viewCache.set(sessionId, {
        ...cached,
        view: stripApprovalsFromView(cached.view, interactionId),
      });
    }
    const targetId = interactionId ? String(interactionId).trim() : "";
    const beforeLen = state.approvals.length;
    if (beforeLen > 0) {
      state.approvals = state.approvals.filter(item => {
        if (item.sessionId !== sessionId) return true;
        if (!targetId) return false;
        return item.interactionId !== targetId;
      });
      if (state.approvals.length !== beforeLen) {
        notifyRender();
      }
    }
  }

  function ensureActivityHint(sessionId, now = Date.now()) {
    let hint = activityById.get(sessionId);
    if (!hint) {
      hint = {
        lastActivityMs: now,
        turnStartedMs: 0,
        activeTool: "",
        lastError: "",
        pending: new Map(),
        endedIds: new Map(),
        allEndedAtMs: 0,
        allEndedReceivedMs: 0,
        taskEvents: createTaskEventQueue(),
        optimisticApprovals: new Map(),
        get tasks() { return this.taskEvents.visible(); },
      };
      activityById.set(sessionId, hint);
    }
    return hint;
  }

  function handleActivityEvent(event) {
    if (disposed || !event || typeof event !== "object") return;
    const payload = event.payload && typeof event.payload === "object" ? event.payload : {};
    if (event.origin?.kind === "keepalive_probe" || payload.origin?.kind === "keepalive_probe") return;
    const sessionId = firstNonEmptyString(event.session_id, event.sessionId);
    const type = firstNonEmptyString(event.type);
    if (!activityTypes.has(type)) return;
    const now = Date.now();
    const publishedMs = activityTime(event);

    if (sessionId) {
      const hint = ensureActivityHint(sessionId, now);
      const agentId = firstNonEmptyString(event.agent_id, event.agentId);
      const childEvent = Boolean(agentId && agentId !== "main");
      const turnBoundary = type === "turn.started" || type === "turn.ended" || type === "turns.failed";
      const latest = latestSessions.find(raw => normalizeSessionItem(raw)?.id === sessionId);
      if (turnBoundary && !childEvent && !applyTurnBoundary(hint, event, now, {
        turnId: turnIdOf(latest), updatedAtMs: normalizeSessionItem(latest)?.updatedAtMs,
      })) return;
      hint.lastActivityMs = now;
      if (turnBoundary && !childEvent) {
        if (type !== "turn.started") {
          hint.pending.clear();
          hint.allEndedAtMs = Math.max(hint.allEndedAtMs || 0, publishedMs);
          hint.allEndedReceivedMs = Math.max(hint.allEndedReceivedMs || 0, now);
          hint.viewRevision = (hint.viewRevision || 0) + 1;
          viewCache.delete(sessionId);
          runningSinceMap.delete(sessionId);
          updateSessionClassification();
          notifyRender();
        }
      } else if (type === "tool.call.started" && !childEvent) {
        if (payload.toolName) hint.activeTool = String(payload.toolName);
      } else if (type === "tool.result" && !childEvent && !taskIdentity(payload)) {
        hint.activeTool = "";
      } else if (type === "interaction.pending" && payload.interactionId) {
        const iid = String(payload.interactionId);
        const endedEntry = hint.endedIds.get(iid);
        const alreadyEndedById = Boolean(endedEntry && (!publishedMs || publishedMs <= endedEntry.endedAtMs));
        const alreadyEndedByAll = Boolean(hint.allEndedAtMs > 0 && publishedMs > 0 && publishedMs <= hint.allEndedAtMs);
        if (!alreadyEndedById && !alreadyEndedByAll) {
          hint.pending.set(iid, {
            kind: payload.kind || "approval",
            toolName: payload.toolName || "",
            sinceMs: publishedMs || now,
            publishedMs,
            receivedMs: now,
          });
        }
      } else if (type === "interaction.ended") {
        const endMs = publishedMs;
        if (payload.interactionId) {
          const iid = String(payload.interactionId);
          rememberEndedInteraction(hint, iid, endMs, now);
          pruneCachedViewApprovals(sessionId, iid);
        } else {
          hint.pending.clear();
          hint.allEndedAtMs = Math.max(hint.allEndedAtMs || 0, endMs);
          hint.allEndedReceivedMs = Math.max(hint.allEndedReceivedMs || 0, now);
          pruneCachedViewApprovals(sessionId, null);
        }
      } else if (type === "task.list" && Array.isArray(payload.tasks)) {
        hint.taskEvents.put(payload.tasks, { replace: true, agent: agentId });
        if (tasksCache.has(sessionId)) tasksCache.set(sessionId, hint.taskEvents.reconcileMembership(tasksCache.get(sessionId), 0));
      } else if ((type === "task.updated" || type === "task.ended") && taskIdentity(payload)) {
        hint.taskEvents.put([type === "task.ended" && !payload.status ? { ...payload, status: "ended" } : payload], { agent: agentId });
      } else {
        const tasks = new Map((tasksCache.get(sessionId) || []).map(task => [taskIdentity(task), task]));
        for (const [id, task] of hint.tasks) tasks.set(id, task);
        const patch = taskActivityObservation(event, [...tasks.values()]);
        if (patch) hint.taskEvents.put([patch]);
      }
    }

    if (canRefreshSurfaces() || (type === "interaction.pending" && state.settings.hudAutoShow)) {
      scheduleRefresh(type === "interaction.pending" || type === "interaction.ended");
    }
  }

  function canRefreshSurfaces() {
    return !disposed && [...visibleRoots].some(root =>
      root.isConnected && root.ownerDocument.visibilityState !== "hidden" && !root.closest?.("[hidden]"),
    );
  }

  function scheduleRefresh(forceViews = false) {
    needsForcedViews ||= forceViews;
    if (activityDebounceTimer !== null) return;
    activityDebounceTimer = scheduleTimeout(() => {
      activityDebounceTimer = null;
      const force = needsForcedViews;
      needsForcedViews = false;
      const pending = force && state.settings.hudAutoShow && [...activityById.values()].some(hint => hint.pending.size);
      if (canRefreshSurfaces() || pending) void refreshAll({ forceViews: force });
    }, 300);
  }

  function resetPollTimer() {
    clearInterval(pollTimer);
    pollTimer = null;
    if (!canRefreshSurfaces()) {
      clearInterval(tickTimer);
      tickTimer = null;
      return;
    }
    pollTimer = setInterval(() => {
      if (canRefreshSurfaces()) {
        void refreshAll();
        if (state.relayRun && !isCurrentWindowHud()) restoreRelaySnapshot();
      }
    }, state.settings.pollSeconds * 1000);
    tickTimer ??= setInterval(updateLiveClocks, 1000);
  }

  function watchSurface(root) {
    const doc = root.ownerDocument;
    const onVisibility = () => {
      resetPollTimer();
      if (canRefreshSurfaces()) {
        scheduleRefresh(true);
        restoreGuardAlerts();
        restoreRelaySnapshot();
      }
    };
    const observer = typeof IntersectionObserver === "function" ? new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) visibleRoots.add(root);
      else visibleRoots.delete(root);
      onVisibility();
    }) : null;
    if (observer) observer.observe(root);
    else {
      visibleRoots.add(root);
      onVisibility();
    }
    doc.addEventListener?.("visibilitychange", onVisibility);
    const onDocThemeChange = event => {
      if (disposed) return;
      const detail = event?.detail;
      applyThemeAll(detail !== undefined && detail !== null ? detail : ctx.ui?.theme?.());
    };
    const attachDocTheme = Boolean(doc && (typeof document === "undefined" || doc !== document) && typeof doc.addEventListener === "function");
    if (attachDocTheme) doc.addEventListener("ekd:theme-change", onDocThemeChange);
    return () => {
      observer?.disconnect();
      doc.removeEventListener?.("visibilitychange", onVisibility);
      if (attachDocTheme) doc.removeEventListener?.("ekd:theme-change", onDocThemeChange);
      visibleRoots.delete(root);
      resetPollTimer();
    };
  }

  async function jumpToSession(sessionId, { closeMain = false } = {}) {
    if (!sessionId || disposed) return;
    const actionKey = `open:${sessionId}`;
    if (state.busyActions.has(actionKey)) return;
    state.busyActions.add(actionKey);
    state.cardErrors.delete(sessionId);
    notifyRender();
    try {
      if (closeMain) closeMainArea();
      if (typeof ctx?.sessions?.open === "function") {
        try {
          await ctx.sessions.open(sessionId);
        } catch (cause) {
          if (cause?.code !== "PLUGIN_SESSION_UNAVAILABLE") throw cause;
          setNotice("已定位目标会话，请在主窗口查看。", "neutral");
        }
      } else {
        await ctx.core.request("sessions.open", { id: sessionId });
      }
    } catch (cause) {
      const msg = `打开对话失败：${errorText(cause)}`;
      state.cardErrors.set(sessionId, msg);
      setNotice(msg, "danger");
    } finally {
      state.readback.delete(actionKey);
      state.busyActions.delete(actionKey);
      notifyRender();
    }
  }

  async function submitApproval(approval, decision) {
    if (!approval?.sessionId || !approval?.interactionId || disposed) return;
    const hintBefore = activityById.get(approval.sessionId);
    const endedEntry = hintBefore?.endedIds?.get(approval.interactionId);
    const stillRendered = state.approvals.some(
      item => item.sessionId === approval.sessionId && item.interactionId === approval.interactionId,
    );
    const cachedFetchStart = viewCache.get(approval.sessionId)?.fetchStartedAt || 0;
    const endedAllSinceApproval = Boolean(
      hintBefore?.allEndedReceivedMs > 0
      && (!cachedFetchStart || hintBefore.allEndedReceivedMs >= cachedFetchStart),
    );
    if (!stillRendered || endedEntry || endedAllSinceApproval) {
      pruneCachedViewApprovals(approval.sessionId, approval.interactionId);
      setNotice("该审批已结束，无需重复提交。", "neutral");
      notifyRender();
      return;
    }
    const actionKey = `approve:${approval.key}`;
    if (state.busyActions.has(actionKey)) return;
    state.busyActions.add(actionKey);
    state.cardErrors.delete(approval.key);
    notifyRender();
    try {
      await ctx.core.request("sessions.approve", {
        id: approval.sessionId,
        interactionId: approval.interactionId,
        value: { decision },
      });
      if (disposed) return;
      const hint = ensureActivityHint(approval.sessionId);
      rememberEndedInteraction(hint, approval.interactionId, 0, Date.now());
      hint.optimisticApprovals.set(approval.interactionId, Date.now());
      if (hint.optimisticApprovals.size > 128) hint.optimisticApprovals.delete(hint.optimisticApprovals.keys().next().value);
      hint.viewRevision = (hint.viewRevision || 0) + 1;
      pruneCachedViewApprovals(approval.sessionId, approval.interactionId);
      setNotice(decision === "approved" ? `已批准「${approval.toolName}」` : `已拒绝「${approval.toolName}」`, "success");
      await refreshAll({ forceViews: true, afterCurrent: true });
    } catch (cause) {
      if (disposed) return;
      const errCode = String(cause?.code || "").toUpperCase();
      const errStatus = Number(cause?.status || 0);
      const errDetail = errorText(cause);
      if (
        errStatus === 409
        || errCode === "APPROVAL_EXPIRED"
        || /APPROVAL_EXPIRED|ended|already|not found|已结束|已失效|不存在/i.test(`${errCode} ${errDetail}`)
      ) {
        const endedNow = Date.now();
        const hint = ensureActivityHint(approval.sessionId);
        hint.pending.delete(approval.interactionId);
        rememberEndedInteraction(hint, approval.interactionId, 0, endedNow);
        pruneCachedViewApprovals(approval.sessionId, approval.interactionId);
      }
      const msg = `${decision === "approved" ? "批准" : "拒绝"}失败：${errDetail}`;
      state.cardErrors.set(approval.key, msg);
      setNotice(msg, "danger");
    } finally {
      state.readback.delete(actionKey);
      state.busyActions.delete(actionKey);
      notifyRender();
    }
  }

  function finishReadback() {
    const unavailable = state.error || state.partialErrorCount;
    setNotice(unavailable ? "已发送指令，暂未读到最新状态，可刷新重试。" : "已回读最新状态。", unavailable ? "warning" : "success");
  }

  async function abortSession(sessionId, sessionTitle) {
    if (!sessionId || disposed) return;
    const actionKey = `abort:${sessionId}`;
    if (state.busyActions.has(actionKey)) return;
    clearConfirm();
    state.busyActions.add(actionKey);
    state.cardErrors.delete(sessionId);
    notifyRender();
    try {
      await ctx.core.request("sessions.abort", { id: sessionId });
      if (disposed) return;
      state.readback.add(actionKey);
      setNotice(`已发送中止指令，正在回读「${sessionTitle || sessionId}」的状态`, "neutral");
      await refreshAll({ forceViews: true, afterCurrent: true });
      if (!disposed) finishReadback();
    } catch (cause) {
      if (disposed) return;
      const msg = `中止回合失败：${errorText(cause)}`;
      state.cardErrors.set(sessionId, msg);
      setNotice(msg, "danger");
    } finally {
      state.readback.delete(actionKey);
      state.busyActions.delete(actionKey);
      notifyRender();
    }
  }

  async function stopBackgroundTask(sessionId, task) {
    if (!sessionId || !task?.taskId || disposed) return;
    const actionKey = `stop-task:${sessionId}:${task.taskId}`;
    if (state.busyActions.has(actionKey)) return;
    clearConfirm();
    state.busyActions.add(actionKey);
    state.cardErrors.delete(sessionId);
    notifyRender();
    try {
      await ctx.core.request("tasks.stop", {
        id: sessionId,
        taskId: task.taskId,
        agentId: task.agentId || "main",
      });
      if (disposed) return;
      state.readback.add(actionKey);
      setNotice(`已发送停止指令，正在回读「${truncateText(task.description, 40)}」的状态`, "neutral");
      await refreshAll({ forceViews: true, afterCurrent: true });
      if (!disposed) finishReadback();
    } catch (cause) {
      if (disposed) return;
      const msg = `停止后台任务失败：${errorText(cause)}`;
      state.cardErrors.set(sessionId, msg);
      setNotice(msg, "danger");
    } finally {
      state.readback.delete(actionKey);
      state.busyActions.delete(actionKey);
      notifyRender();
    }
  }

  function closeFloatingHud(persist = true) {
    if (floatingHandle) {
      try {
        floatingHandle.dispose();
      } catch {
        // ignore dispose errors
      }
      floatingHandle = null;
    }
    state.floatingHudOpen = false;
    if (persist) persistFloatingPrefs();
    notifyRender();
  }

  function openFloatingHud(persist = true) {
    if (disposed || isCurrentWindowHud()) return;
    if (!ctx?.ui?.mount) {
      setNotice("当前宿主不支持应用内悬浮层，无法展示悬浮小窗。", "warning");
      return;
    }
    if (floatingHandle) {
      state.floatingHudOpen = true;
      if (persist) persistFloatingPrefs();
      notifyRender();
      return;
    }
    try {
      floatingHandle = ctx.ui.mount("floating", element => renderFloatingHud(element));
      state.floatingHudOpen = true;
      if (persist) persistFloatingPrefs();
      notifyRender();
    } catch (cause) {
      setNotice(`打开悬浮小窗失败：${errorText(cause)}`, "danger");
    }
  }

  async function openNativeHud({ silentFallback = false, persist = true } = {}) {
    if (disposed) return false;
    if (!hasNativeHudApi()) {
      openFloatingHud(persist);
      if (!silentFallback) {
        setNotice("当前版本暂不支持独立悬浮窗口，已切换为应用内右下角悬浮小窗。", "neutral");
      }
      return true;
    }
    try {
      await ctx.ui.openHud();
      if (disposed) return false;
      state.nativeHudOpen = true;
      saveHudGuardAlerts(state.guardAlerts);
      restoreGuardAlerts();
      saveHudRelaySnapshot(state.relayRun, state.relaySnapshotUpdatedAt || Date.now());
      restoreRelaySnapshot();
      if (persist) persistFloatingPrefs();
      closeFloatingHud(false);
      if (!silentFallback) {
        setNotice("已开启悬浮小窗。", "success");
      }
      notifyRender();
      return true;
    } catch (cause) {
      if (disposed) return false;
      if (silentFallback && !persist) {
        await new Promise(resolve => {
          const timer = scheduleTimeout(resolve, 400);
          if (timer === null) resolve();
        });
        if (disposed) return false;
        try {
          await ctx.ui.openHud();
          if (disposed) return false;
          state.nativeHudOpen = true;
          saveHudGuardAlerts(state.guardAlerts);
          restoreGuardAlerts();
          saveHudRelaySnapshot(state.relayRun, state.relaySnapshotUpdatedAt || Date.now());
          restoreRelaySnapshot();
          closeFloatingHud(false);
          notifyRender();
          return true;
        } catch {
          if (disposed) return false;
        }
      }
      state.nativeHudOpen = false;
      openFloatingHud(persist);
      if (!silentFallback) {
        setNotice(`独立悬浮小窗暂不可用（${errorText(cause)}），已回退为应用内悬浮小窗。`, "warning");
      }
      return false;
    }
  }

  async function closeNativeHud(opts = {}) {
    const ignoreDisposed = Boolean(opts && opts.ignoreDisposed);
    if (disposed && !ignoreDisposed) return;
    if (typeof ctx?.ui?.closeHud === "function") {
      try {
        await ctx.ui.closeHud();
      } catch (cause) {
        if (isCurrentWindowHud()) {
          ctx.window?.close?.().catch?.(() => {});
        } else if (!disposed) {
          setNotice(`关闭悬浮小窗失败：${errorText(cause)}`, "danger");
        }
      }
    } else if (isCurrentWindowHud()) {
      if (typeof ctx?.window?.close === "function") {
        await ctx.window.close().catch(() => {});
      } else if (typeof panelHandle?.close === "function") {
        panelHandle.close();
      } else if (typeof window !== "undefined" && typeof window.close === "function") {
        window.close();
      }
    }
    state.nativeHudOpen = false;
    if (!opts || opts.persist !== false) persistFloatingPrefs();
    if (!disposed) notifyRender();
  }

  async function toggleHud() {
    if (disposed) return { open: false, mode: "none" };
    if (isCurrentWindowHud()) {
      await closeNativeHud();
      return { open: false, mode: "native" };
    }
    if (hasNativeHudApi()) {
      if (state.nativeHudOpen) {
        await closeNativeHud();
        setNotice("已关闭悬浮小窗。", "neutral");
        return { open: false, mode: "native" };
      }
      const ok = await openNativeHud();
      return { open: state.nativeHudOpen || state.floatingHudOpen, mode: ok ? "native" : "floating" };
    }
    if (state.floatingHudOpen) {
      closeFloatingHud(true);
      setNotice("已关闭悬浮小窗。", "neutral");
      return { open: false, mode: "floating" };
    }
    openFloatingHud(true);
    return { open: state.floatingHudOpen, mode: "floating" };
  }

  function closeMainArea() {
    const handle = mainHandle;
    mainHandle = null;
    mainHostEl = null;
    if (handle) {
      try {
        handle.dispose();
      } catch {
        // ignore dispose errors
      }
    }
  }

  function openMainArea() {
    if (disposed || isCurrentWindowHud()) return;
    if (ctx?.mainArea) {
      if (mainHandle && !mainHostEl?.isConnected) {
        mainHandle = null;
        mainHostEl = null;
      }
      if (!mainHandle) {
        mainHandle = ctx.mainArea.mount({
          mode: "page",
          render: element => {
            mainHostEl = element;
            const cleanup = renderCockpitSurface(element, { compact: false, isMainArea: true });
            return () => {
              if (mainHostEl === element) {
                mainHostEl = null;
                mainHandle = null;
              }
              cleanup();
            };
          },
        });
      } else {
        notifyRender();
      }
      void refreshAll({ forceViews: true });
      return;
    }
    if (panelHandle) {
      panelHandle.open();
      void refreshAll({ forceViews: true });
    }
  }

  const refreshSnapshot = createSessionRefresh({
    ctx, state, isDisposed: () => disposed, loadSettings, readHudSnapshot,
    setSessions(sessions) { latestSessions = sessions; hasSessionSnapshot = true; },
    refreshAuxiliaryStatus,
    viewCache, tasksCache, activityById, runningSinceMap, updateSessionClassification, maybeAutoShowHud, notifyRender, setNotice,
  });
  const refreshAll = createRefreshQueue(refreshSnapshot, () => disposed);
  const cards = createCockpitCards({ ctx, state, clearConfirm, armConfirm, notifyRender, submitApproval, jumpToSession, stopBackgroundTask, setNotice, abortSession, showHudHint, openRelayRunner });
  const { renderNativeHudBody, renderFloatingHud } = createCockpitHud({
    ctx, state, isDisposed: () => disposed, getTheme: () => currentTheme, styleRegistry, renderedRoots, visibleRoots, surfaceListeners,
    surfaceRegistry, watchSurface, hudControllers, observedHeights, scheduleHudResizeFromDom, applyCollapsedLayoutClass,
    consumeImmediateResize() { const pending = pendingImmediateHudResize; pendingImmediateHudResize = false; return pending; },
    persistFloatingPrefs, showHudHint, notifyRender, refreshAll, setHudCollapsed, toggleHudPin, openCockpitFromHud,
    closeNativeHud, openMainArea, closeFloatingHud, hasNativeHudApi, ...cards,
  });
  const renderCockpitSurface = createCockpitPanel({
    ctx, state, isDisposed: () => disposed, getTheme: () => currentTheme, styleRegistry, renderedRoots, surfaceListeners,
    surfaceRegistry, watchSurface, hudControllers, renderNativeHudBody, hasNativeHudApi, toggleHud, openMainArea, refreshAll,
    closeMainArea, notifyRender, jumpToSession, ...cards,
  });
  trackCleanup(ctx.ui?.onThemeChange?.(applyThemeAll));

  const onThemeChangeEvent = event => {
    if (disposed) return;
    const detail = event?.detail;
    const next = detail !== undefined && detail !== null ? detail : ctx.ui?.theme?.();
    applyThemeAll(next);
  };
  if (typeof globalThis.addEventListener === "function") {
    globalThis.addEventListener("ekd:theme-change", onThemeChangeEvent);
    trackCleanup(() => globalThis.removeEventListener?.("ekd:theme-change", onThemeChangeEvent));
  }
  if (typeof window !== "undefined" && window !== globalThis && typeof window.addEventListener === "function") {
    window.addEventListener("ekd:theme-change", onThemeChangeEvent);
    trackCleanup(() => window.removeEventListener?.("ekd:theme-change", onThemeChangeEvent));
  }
  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("ekd:theme-change", onThemeChangeEvent);
    trackCleanup(() => document.removeEventListener?.("ekd:theme-change", onThemeChangeEvent));
  }

  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    const onResize = () => {
      if (disposed) return;
      if (isCurrentWindowHud()) {
        const nextH = Number.isFinite(window.innerHeight) && window.innerHeight > 0
          ? Math.round(window.innerHeight)
          : 0;
        if (nextH > 0 && nextH !== state.hudActualHeight) {
          state.hudActualHeight = nextH;
          for (const root of renderedRoots) {
            if (root.dataset?.ekdpHud === "true") {
              applyCollapsedLayoutClass(root);
            }
          }
        }
      } else if (ctx?.plugin?.surface === "popout") {
        notifyRender();
      }
    };
    const onFocus = () => {
      const now = Date.now();
      if (disposed || now - lastFocusRefresh < 1000) return;
      lastFocusRefresh = now;
      void loadSettings(true);
      if (canRefreshSurfaces()) scheduleRefresh();
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("focus", onFocus);
    trackCleanup(() => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("focus", onFocus);
    });
  }

  // Subscribe to real-time sanitized activity, recovery, and automation keepalive events.
  trackCleanup(safeSubscribe(ctx, "activity", handleActivityEvent));
  trackCleanup(safeSubscribe(ctx, "recovery", event => {
    if (disposed || !event || typeof event !== "object") return;
    if ("entries" in event || "rateLimitedSessions" in event) {
      applyRecoverySnapshot(event);
      updateSessionClassification();
      notifyRender();
    } else if (event.type === "recovery.resumed" || event.type === "recovery.rate_limited") {
      if (canRefreshSurfaces()) scheduleRefresh();
    }
  }));
  trackCleanup(safeSubscribe(ctx, "automation", event => {
    if (disposed || !event || typeof event !== "object") return;
    if (event.type === "keepalive.changed" || event.type === "keepalive.reset") {
      void refreshKeepAliveListOnly();
    }
  }));
  trackCleanup(watchPluginSettings(PLUGIN_ID, () => { if (!disposed) void loadSettings(true); }));
  const onActiveSession = () => { if (canRefreshSurfaces()) scheduleRefresh(); };
  globalThis.addEventListener?.("ekd:active-session", onActiveSession);
  trackCleanup(() => globalThis.removeEventListener?.("ekd:active-session", onActiveSession));

  // Mount UI surfaces.
  if (ctx?.sidebarNav?.add && ctx?.plugin?.surface !== "hud" && ctx?.plugin?.surface !== "popout") {
    trackCleanup(
      ctx.sidebarNav.add({
        id: "cockpit-nav",
        title: "任务总览",
        icon: ACTIVITY_ICON_PATH,
        open: () => openMainArea(),
      }),
    );
  }

  if (ctx?.rightPanel?.mount) {
    panelHandle = ctx.rightPanel.mount({
      title: "任务总览",
      render: element => renderCockpitSurface(element, { compact: true, isMainArea: false }),
    });
    trackCleanup(panelHandle);
    if (ctx?.plugin?.surface === "popout" || ctx?.plugin?.surface === "hud") {
      panelHandle.open?.();
    } else if (ctx?.entry?.add) {
      trackCleanup(
        ctx.entry.add({
          id: "cockpit-panel",
          title: "任务总览",
          icon: ACTIVITY_ICON_PATH,
          open: () => {
            panelHandle?.open?.();
            scheduleRefresh();
          },
        }),
      );
    }
  } else if (ctx?.plugin?.surface === "hud" && ctx?.mainArea?.mount) {
    mainHandle = ctx.mainArea.mount({
      mode: "page",
      render: element => renderCockpitSurface(element, { compact: true, isMainArea: true }),
    });
    trackCleanup(mainHandle);
  } else if (ctx?.plugin?.surface === "hud" && ctx?.ui?.mount) {
    trackCleanup(ctx.ui.mount("floating", element => renderCockpitSurface(element, { compact: true, isMainArea: false })));
  }

  // Register commands only in the main window so the HUD window never hijacks command routing.
  if (ctx?.commands?.register && !isCurrentWindowHud()) {
    try {
      await ctx.commands.register(COMMAND_OPEN, {
        title: "打开任务总览",
        run: () => {
          openMainArea();
          return { opened: true };
        },
      });
      trackCleanup(() => {
        void ctx.commands?.unregister?.(COMMAND_OPEN)?.catch?.(() => {});
      });
    } catch (cause) {
      ctx.log?.("warn", `注册命令 ${COMMAND_OPEN} 失败：${errorText(cause)}`);
    }

    try {
      await ctx.commands.register(COMMAND_TOGGLE_HUD, {
        title: "切换悬浮小窗",
        run: () => toggleHud(),
      });
      trackCleanup(() => {
        void ctx.commands?.unregister?.(COMMAND_TOGGLE_HUD)?.catch?.(() => {});
      });
    } catch (cause) {
      ctx.log?.("warn", `注册命令 ${COMMAND_TOGGLE_HUD} 失败：${errorText(cause)}`);
    }

    try {
      await ctx.commands.register(COMMAND_RECEIVE_GUARD_ALERTS, {
        title: "接收防卡死提醒摘要",
        run: receiveGuardAlerts,
      });
      trackCleanup(() => {
        void ctx.commands?.unregister?.(COMMAND_RECEIVE_GUARD_ALERTS)?.catch?.(() => {});
      });
    } catch (cause) {
      ctx.log?.("warn", `注册命令 ${COMMAND_RECEIVE_GUARD_ALERTS} 失败：${errorText(cause)}`);
    }

    try {
      await ctx.commands.register(COMMAND_RECEIVE_RELAY_SNAPSHOT, {
        title: "接收任务接力状态摘要",
        run: receiveRelaySnapshot,
      });
      trackCleanup(() => {
        void ctx.commands?.unregister?.(COMMAND_RECEIVE_RELAY_SNAPSHOT)?.catch?.(() => {});
      });
    } catch (cause) {
      ctx.log?.("warn", `注册命令 ${COMMAND_RECEIVE_RELAY_SNAPSHOT} 失败：${errorText(cause)}`);
    }
  }
  if (typeof globalThis.addEventListener === "function" && !isCurrentWindowHud()) {
    let pageUnloading = false;
    const onUnload = () => {
      pageUnloading = true;
    };
    const onHudState = event => {
      if (disposed) return;
      const detail = event?.detail;
      if (!detail || typeof detail !== "object") return;
      if (detail.pluginId && detail.pluginId !== PLUGIN_ID) return;
      const nextOpen = Boolean(detail.open);
      const isTeardown = detail.reason === "teardown" || detail.reason === "system";
      if (state.nativeHudOpen !== nextOpen) {
        state.nativeHudOpen = nextOpen;
        if (nextOpen) {
          saveHudGuardAlerts(state.guardAlerts);
          saveHudRelaySnapshot(state.relayRun, state.relaySnapshotUpdatedAt || Date.now());
        }
        if (hudPrefsResolved && !pageUnloading && !(isTeardown && !nextOpen)) persistFloatingPrefs();
        notifyRender();
      }
    };
    globalThis.addEventListener("beforeunload", onUnload);
    globalThis.addEventListener("pagehide", onUnload);
    globalThis.addEventListener("ekd:hud-state", onHudState);
    trackCleanup(() => {
      globalThis.removeEventListener?.("beforeunload", onUnload);
      globalThis.removeEventListener?.("pagehide", onUnload);
      globalThis.removeEventListener?.("ekd:hud-state", onHudState);
    });
  }

  await loadSettings(true);
  if (!disposed) {
    await restoreHudPrefs();
  }
  if (!disposed) {
    resetPollTimer();
    if (canRefreshSurfaces()) scheduleRefresh(true);
  }

  function dispose() {
    if (disposed) return;
    const shouldCloseNativeHud = Boolean(state.nativeHudOpen || isCurrentWindowHud());
    disposed = true;
    clearConfirm();
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (tickTimer !== null) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
    for (const id of activeTimeouts) {
      clearTimeout(id);
    }
    activeTimeouts.clear();
    activityDebounceTimer = null;
    hudResizeTimer = null;
    hudHintTimer = null;
    lastHudHeight = 0;
    pendingHudHeight = 0;

    for (const root of renderedRoots) {
      hudControllers.get(root)?.dispose?.();
    }

    closeFloatingHud(false);
    if (shouldCloseNativeHud) {
      void closeNativeHud({ ignoreDisposed: true, persist: false });
    }
    closeMainArea();
    panelHandle = null;

    for (const handle of cleanupHandles.splice(0, cleanupHandles.length)) {
      try {
        if (typeof handle === "function") handle();
        else handle?.dispose?.();
      } catch {
        // ignore cleanup failures
      }
    }

    styleRegistry.disposeAll();
    if (typeof document !== "undefined" && document.head) {
      for (const node of Array.from(document.head.querySelectorAll(`style[${STYLE_ATTR}="${STYLE_VALUE}"]`))) {
        node.remove();
      }
    }

    frameResize.dispose();
    surfaceRegistry.dispose();
    visibleRoots.clear();
    surfaceListeners.clear();
    renderedRoots.clear();
    viewCache.clear();
    tasksCache.clear();
    activityById.clear();
    firstSeenApprovals.clear();
    runningSinceMap.clear();
    taskObservations.clear();
    state.readback.clear();
    seenAutoHudApprovals.clear();
    state.busyActions.clear();
    state.cardErrors.clear();
    state.expandedSummaries.clear();
  }

  ctx?.onDispose?.(dispose);

  return {
    status: "active",
    dispose,
  };
}

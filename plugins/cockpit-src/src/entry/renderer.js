import { watchPluginSettings } from "../services/settings-events.js";
import { createTaskEventQueue } from "../state/view-cache.js";
import { createRefreshQueue } from "../state/polling.js";
import { createSurfaceRegistry } from "../state/store.js";
import { createIssueHiddenStore, canDismissIssue } from "../state/ignored-issues.js";
import { taskSlot, taskInstanceKey, taskEndedAtOf, observeTaskRestart, idToken } from "../model/task-failure.js";
import { taskActivityObservation, taskIdentity } from "../model/stall-policy.js";
import { createCockpitCards, stopTaskKey, stoppableTasks } from "../ui/cards.js";
import { createCockpitPanel } from "../ui/panel.js";
import { createCockpitHud, createFrameScheduler } from "../ui/hud.js";
import { PLUGIN_ID, COMMAND_OPEN, COMMAND_TOGGLE_HUD, COMMAND_RECEIVE_GUARD_ALERTS, COMMAND_GUARD_SNAPSHOT, normalizeGuardAlerts, budgetHudGuardSnapshot, guardReceipt, stampGuardAlerts } from "../model/guard-alerts.js";
import { COMMAND_RECEIVE_RELAY_SNAPSHOT, COMMAND_RELAY_SNAPSHOT, COMMAND_RELAY_OPEN, normalizeRelaySnapshot } from "../model/relay-status.js";
import { STORAGE_FLOATING_OPEN, STORAGE_FLOATING_COLLAPSED, STORAGE_HUD_GUARD_ALERTS, STORAGE_HUD_RELAY_SNAPSHOT, STORAGE_HUD_COLLAPSED, DEFAULT_SETTINGS, normalizeSettings } from "../services/storage.js";
import { errorText, formatDuration, truncateText, firstNonEmptyString } from "../model/format.js";
import { approvalListIdentity, approvalTurnMatches, normalizeSessionItem, viewHasActiveApprovals, stripApprovalsFromView, classifyCockpitSessions, assembleCockpitClassification } from "../model/session-classifier.js";
import { HUD_COMPACT_EXPANDED_MIN_HEIGHT, HUD_EXPANDED_WIDTH, HUD_COLLAPSED_WIDTH, HUD_COLLAPSED_SUSPECTED_WIDTH, HUD_COLLAPSED_DISCONNECTED_WIDTH, HUD_RESIZE_EPSILON_PX, HUD_RESIZE_DEBOUNCE_MS, hasHostFeature, resolveCollapsedLayoutMode, measureHudTargetHeight, isNativeHudSurface } from "../services/hud-bridge.js";
import { createSessionRefresh } from "../services/sessions.js";
import { createAwaySummary } from "../model/away-summary.js";
import { parallelEdits } from "../model/parallel-edits.js";
import { verificationForView } from "../model/verification.js";
import { safeSubscribe, turnIdOf, activityTime, applyTurnBoundary, rememberEndedInteraction } from "../services/activity.js";
import { applyThemeToElement, createStyleRegistry, ACTIVITY_ICON_PATH } from "../ui/dom.js";

export * from "../model/guard-alerts.js";
export * from "../model/relay-status.js";
export { evaluateTaskProgress, classifyTaskKind } from "../model/stall-policy.js";
export { normalizeSettings, STORAGE_HUD_COLLAPSED } from "../services/storage.js";
export { shortWorkdir, formatDuration, formatTokens } from "../model/format.js";
export { classifyCockpitSessions, extractPendingApprovals } from "../model/session-classifier.js";
export { hasHostFeature, resolveCollapsedLayoutMode, measureHudTargetHeight, isNativeHudSurface } from "../services/hud-bridge.js";
const CONFIRM_TIMEOUT_MS = 5000;
const SETTINGS_RELOAD_TTL_MS = 30000;
const HUD_SETTINGS_RELOAD_TTL_MS = 4000;
const HUD_SNAPSHOT_INTERVAL_MS = 3000;
const PROVIDER_CHECK_MS = 15000;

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
  let openingNativeHudPromise = null;
  let closingNativeHudPromise = null;
  let userClosedHud = false;
  let lastRequestedHudOpen = false;
  let observedHudOpen = false;
  let finishHudRetry = null;
  let hudSnapshotsReady = false;
  let lastHudSnapshotReadMs = 0;
  let readingHudSnapshot = null;
  let lastGuardContent = "";
  let lastGuardDropped = 0;
  let lastGuardSyncError = "";
  let lastRelayContent = "";
  const activityTypes = new Set([
    "turn.started", "turn.ended", "turns.failed", "tool.call.started", "tool.result",
    "interaction.pending", "interaction.ended", "task.list", "task.updated", "task.ended", "task.output",
    "subagent.started", "subagent.completed", "subagent.failed", "turn.updated", "turn.step.completed",
  ]);
  const visibleRoots = new Set();
  const focusTarget = typeof window !== "undefined" && typeof window.addEventListener === "function"
    ? window
    : (typeof globalThis.addEventListener === "function" ? globalThis : null);
  let mainHandle = null;
  let mainHostEl = null;
  let panelHandle = null;
  let floatingHandle = null;
  let latestSessions = [];
  let lastSettingsLoadMs = 0;
  let settingsLoadSeq = 0;
  let legacyGuardExpiry = null;
  let providerCheck = null;
  let guardProvider = { missing: false };
  let relayProvider = { missing: false };
  let resizeSeq = 0;
  let confirmedHudSize = null;
  let constrainedTarget = null;
  let resizingHud = null;
  let pendingHudSize = null;
  let hudResizeTimer = null;
  let hudHintTimer = null;
  let hudPrefsRestored = !ctx?.storage?.get;
  let hudPrefsResolved = false;
  let hudCollapsedTouched = false;
  let hudPinTouched = false;
  let pendingImmediateHudResize = false;
  let initialRefreshState = "idle"; // "idle" | "in_flight" | "done"
  let wasVisible = false;
  let pageHidden = false;
  let lastIgnoredReadMs = 0;
  let readingIgnored = null;
  let expiryTimer = null;
  let nextScheduledExpiryMs = 0;
  let activeJumpCtrl = null;
  let activeJumpKey = "";
  let activeJumpSeq = 0;
  const jumpOwnerSeq = new Map();
  let currentTheme = ctx?.ui?.theme?.() || null;
  let guardAlertsSeq = 0;
  let relaySnapshotSeq = 0;

  const hudControllers = new WeakMap();
  const observedHeights = new WeakMap();
  const verificationCache = new WeakMap();
  let editOverlaps = new Map();
  const awaySummary = createAwaySummary();
  let hasTrustedSnapshot = false;
  let awayActive = false;
  let pendingAwayReturn = false;
  let refreshSeq = 0;
  let activeRefreshSeq = 0;
  let activeRefreshForced = false;
  let awayReturnMinSeq = 0;
  let holdsSeq = 0;
  let holdsAppliedSeq = 0;
  let holdsRefreshInFlight = null;
  let holdsRefreshQueued = null;
  const confirmedHeightCache = new Map();
  const guardBindings = new Map();
  let guardGlobalGen = 0;
  const viewCache = new Map();
  const tasksCache = new Map();
  const activityById = new Map();
  const firstSeenApprovals = new Map();
  const runningSinceMap = new Map();
  const taskObservations = new Map();
  const seenAutoHudApprovals = new Set();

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
    hudActualHeight: 0,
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
    get nativeHudOpening() { return Boolean(openingNativeHudPromise) && !userClosedHud; },
    floatingHudOpen: false,
    floatingHudCollapsed: false,
    suspected: [],
    guardSyncError: "",
    relayRun: null,
    relaySnapshotUpdatedAt: 0,
    readback: new Set(),
    awaySummary: null,
    sessionHolds: null,
    scheduleFailures: null,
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
    if (isCurrentWindowHud()) return showHudHint(text);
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

  // Keep the last sync result separate from the visible notice. Dismissal
  // lasts through repeated identical reads/writes, until the result changes.
  function updateGuardSyncError(message) {
    if (message === lastGuardSyncError) return false;
    lastGuardSyncError = message;
    state.guardSyncError = message;
    return true;
  }

  function dismissHudHints() {
    state.guardSyncError = "";
    showHudHint("");
  }

  function supportsCompactHud() {
    return hasHostFeature(ctx, "hud.compact");
  }

  function hudDimension(...values) {
    const value = values.find(value => Number.isFinite(value) && value > 0);
    return value ? Math.round(value) : 0;
  }

  function confirmHudSize(size, root) {
    confirmedHudSize = size;
    if (state.hudActualHeight === size.height) return;
    state.hudActualHeight = size.height;
    if (size.collapsed && root.isConnected) applyCollapsedLayoutClass(root);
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
      actualHeight: state.hudActualHeight,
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
    if (changed) state.hudActualHeight = 0;
    if (persist) persistHudCollapsed();
    if (immediateResize) pendingImmediateHudResize = true;
    if (changed || immediateResize) {
      notifyRender();
    }
  }

  function computeTargetHudWidth() {
    if (!state.hudCollapsed) return HUD_EXPANDED_WIDTH;
    if (state.disconnected) return HUD_COLLAPSED_DISCONNECTED_WIDTH;
    const base = state.suspected.length ? HUD_COLLAPSED_SUSPECTED_WIDTH : HUD_COLLAPSED_WIDTH;
    const extraDigits = [state.approvals, state.stalledOrError, state.suspected, state.running]
      .reduce((sum, items) => sum + Math.max(0, String(items.length).length - 1), 0);
    return Math.min(HUD_EXPANDED_WIDTH, base + extraDigits * 7);
  }

  function sameHudSize(size, target) {
    return size && size.width === target.width && size.collapsed === target.collapsed
      && Math.abs(size.height - target.height) < HUD_RESIZE_EPSILON_PX;
  }

  function buildExpandedHeightCacheKey(root, width, collapsed) {
    if (collapsed) return `collapsed:${width}:${supportsCompactHud() ? 1 : 0}`;
    // This is the exact render signature, including actual banner and snippet text.
    const content = hudControllers.get(root)?.cachedSig || "";
    const dpr = typeof window !== "undefined" && Number.isFinite(window.devicePixelRatio) ? window.devicePixelRatio : 1;
    const fontScale = (typeof document !== "undefined" && document?.documentElement?.style?.fontSize) || "";
    const computedFont = typeof globalThis.getComputedStyle === "function" && typeof document !== "undefined" && document?.documentElement
      ? (globalThis.getComputedStyle(document.documentElement)?.fontSize || "") : "";
    const fontsStatus = typeof document !== "undefined" && document?.fonts?.status || "";
    return JSON.stringify([width, content, dpr, fontScale, computedFont, fontsStatus]);
  }

  function rememberConfirmedHeight(key, height) {
    if (!key || !(height > 0)) return;
    confirmedHeightCache.delete(key);
    confirmedHeightCache.set(key, height);
    if (confirmedHeightCache.size > 32) {
      confirmedHeightCache.delete(confirmedHeightCache.keys().next().value);
    }
  }

  async function applyHudResize(target, root, retry = false) {
    if (disposed || sameHudSize(resizingHud || confirmedHudSize, target)) return;
    const seq = ++resizeSeq;
    const { height, width, collapsed } = target;
    const widthChanged = confirmedHudSize?.width !== width || (resizingHud !== null && resizingHud.width !== width);
    resizingHud = { ...target };
    let result;
    try {
      result = await ctx.ui.resizeHud(height, { width, collapsed });
    } catch {
      if (disposed || seq !== resizeSeq) return;
      resizingHud = null;
      confirmedHudSize = null;
      if (!retry && !pendingHudSize && root.isConnected) queueHudResize(target, root, true);
      return;
    }
    if (disposed || seq !== resizeSeq) return;
    // Older cores echo the requested bounds even when the OS constrained the viewport.
    // Ignore pre-expansion stale innerHeight when toggling collapsed or resizing width.
    const observed = resizingHud.viewport;
    const prevCollapsed = confirmedHudSize?.collapsed;
    resizingHud = null;
    const echoedHeight = hudDimension(result?.bounds?.height, result?.height);
    const liveInnerHeight = hudDimension(globalThis.window?.innerHeight);
    const viewportWidth = hudDimension(globalThis.window?.innerWidth);
    const widthSettled = !viewportWidth || viewportWidth === width;
    const canTrustLiveHeight = ((!widthChanged && prevCollapsed === collapsed)
      || (!collapsed && liveInnerHeight >= HUD_COMPACT_EXPANDED_MIN_HEIGHT))
      && liveInnerHeight > 0 && echoedHeight > 0 && liveInnerHeight < echoedHeight;
    const resolvedHeight = observed?.height
      || (canTrustLiveHeight ? liveInnerHeight : (echoedHeight || liveInnerHeight || height));
    const actual = {
      collapsed,
      width: hudDimension(observed?.width, result?.bounds?.width, result?.width, width),
      height: resolvedHeight,
    };
    confirmHudSize(actual, root);
    constrainedTarget = retry && !sameHudSize(actual, target) ? target : null;
    const viewportClipped = !observed && liveInnerHeight && liveInnerHeight < height;
    if (sameHudSize(actual, target) && !collapsed && !viewportClipped && (widthSettled || observed)) {
      rememberConfirmedHeight(target.cacheKey, actual.height);
    }
    if (!root.isConnected || pendingHudSize) return;
    if (!sameHudSize(actual, target)) {
      // Give transient OS limits one retry. A hard limit must not start a resize loop.
      if (!retry) queueHudResize(target, root, true);
    }
    if (!collapsed && widthChanged) frameResize.schedule(root);
  }

  function queueHudResize(target, root, retry = false) {
    pendingHudSize = target;
    hudResizeTimer = scheduleTimeout(() => {
      hudResizeTimer = null;
      pendingHudSize = null;
      if (root.isConnected) void applyHudResize(target, root, retry);
    }, HUD_RESIZE_DEBOUNCE_MS);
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
    const width = computeTargetHudWidth();
    const collapsed = state.hudCollapsed;
    const cacheKey = buildExpandedHeightCacheKey(root, width, collapsed);
    const cachedHeight = !collapsed ? confirmedHeightCache.get(cacheKey) : undefined;
    const widthAlreadyMatches = typeof window !== "undefined" && Number.isFinite(window.innerWidth) && window.innerWidth === width;
    let height;
    // Use cached confirmed height immediately on unchanged re-expand when we
    // don't yet have a newer DOM height forced after width settle.
    if (cachedHeight && immediate && !widthAlreadyMatches) {
      height = cachedHeight;
    } else {
      const measureWide = !collapsed && typeof window !== "undefined" && window.innerWidth < width;
      const previousWidth = root.style.width;
      try {
        if (measureWide) root.style.width = `${width}px`;
        height = measureHudTargetHeight(root, { collapsed, supportsCompact: supportsCompactHud(), observedHeights });
      } finally {
        if (measureWide) root.style.width = previousWidth;
      }
    }
    if (!Number.isFinite(height) || height <= 0) return;
    const target = { height, width, collapsed, cacheKey };
    if (sameHudSize(constrainedTarget, target) && constrainedTarget.cacheKey === cacheKey) return;
    constrainedTarget = null;
    if (!immediate && sameHudSize(pendingHudSize, target)) return;
    clearTrackedTimeout(hudResizeTimer);
    hudResizeTimer = null;
    pendingHudSize = null;
    if (sameHudSize(resizingHud || confirmedHudSize, target)) return;
    if (immediate || !confirmedHudSize) {
      void applyHudResize(target, root);
      return;
    }
    queueHudResize(target, root);
  }

  async function toggleHudPin() {
    if (disposed || state.hudPinBusy) return;
    hudPinTouched = true;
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
    const ttl = isCurrentWindowHud() ? HUD_SETTINGS_RELOAD_TTL_MS : SETTINGS_RELOAD_TTL_MS;
    if (!force && lastSettingsLoadMs > 0 && now - lastSettingsLoadMs < ttl) {
      return;
    }
    lastSettingsLoadMs = now;
    if (!ctx?.storage?.get) return;
    const seq = ++settingsLoadSeq;
    const previous = state.settings;
    try {
      const [stallMinutes, subagentStallMinutes, pollSeconds, hudAutoShow] = await Promise.all([
        ctx.storage.get("stallMinutes").catch(() => previous.stallMinutes),
        ctx.storage.get("subagentStallMinutes").catch(() => previous.subagentStallMinutes),
        ctx.storage.get("pollSeconds").catch(() => previous.pollSeconds),
        ctx.storage.get("hudAutoShow").catch(() => previous.hudAutoShow),
      ]);
      if (disposed || seq !== settingsLoadSeq) return;
      state.settings = normalizeSettings({ stallMinutes, subagentStallMinutes, pollSeconds, hudAutoShow });
      if (state.settings.pollSeconds !== previous.pollSeconds) resetPollTimer();
      if (Object.keys(previous).some(key => previous[key] !== state.settings[key])) {
        updateSessionClassification();
        maybeAutoShowHud();
        notifyRender();
      }
    } catch {
      // keep existing settings
    }
  }

  function needsProviderCheck() {
    return !disposed && !pageHidden && !isCurrentWindowHud() && typeof ctx.commands?.list === "function"
      && (canRefreshSurfaces() || state.nativeHudOpen) && (state.guardAlerts.length || state.relayRun);
  }

  // Commands are declared on enable, even while their handlers are starting.
  // Only two successful, consecutive absences can invalidate a restored snapshot.
  function scheduleProviderCheck() {
    if (providerCheck !== null || !needsProviderCheck()) return;
    providerCheck = scheduleTimeout(async () => {
      const guard = guardProvider, relay = relayProvider;
      try {
        if (!needsProviderCheck()) return;
        const commands = await ctx.commands.list();
        if (!needsProviderCheck() || !Array.isArray(commands)) return;
        const present = new Set(commands.map(command => command?.pluginId));
        if (guard === guardProvider && state.guardAlerts.length) {
          const missing = !present.has("kimicode-plus.guard");
          if (guard.missing && missing) {
            guardAlertsSeq++;
            applyGuardAlerts([], Math.max(Date.now(), guardSnapshotGreatestTime));
            saveHudGuardAlerts([]);
          }
          guard.missing = missing;
        }
        if (relay === relayProvider && state.relayRun) {
          const missing = !present.has("kimicode-plus.relay");
          if (relay.missing && missing) {
            relaySnapshotSeq++;
            applyRelayRun(null, Math.max(Date.now(), relaySnapshotGreatestTime));
            saveHudRelaySnapshot(null, relaySnapshotGreatestTime);
          }
          relay.missing = missing;
        }
      } catch {
        guard.missing = relay.missing = false;
      } finally {
        providerCheck = null;
        scheduleProviderCheck();
      }
    }, PROVIDER_CHECK_MS);
  }

  function applyGuardAlerts(alerts, updatedAt) {
    if (!Number.isSafeInteger(updatedAt) || (updatedAt && updatedAt < guardSnapshotGreatestTime)) return false;
    guardSnapshotGreatestTime = Math.max(guardSnapshotGreatestTime, updatedAt || Date.now());
    clearTrackedTimeout(legacyGuardExpiry);
    guardProvider = { missing: false };
    guardGlobalGen = Math.max(guardGlobalGen + 1, guardSnapshotGreatestTime);
    state.guardAlerts = stampGuardAlerts(state.guardAlerts, alerts, guardGlobalGen);
    updateSessionClassification();
    notifyRender();
    return true;
  }

  function saveHudGuardAlerts(alerts) {
    if (!hudSnapshotsReady || !ctx.storage?.set || !guardSnapshotGreatestTime) return;
    const snapshot = budgetHudGuardSnapshot(alerts, guardSnapshotGreatestTime);
    guardStorageWrites = guardStorageWrites.then(async () => {
      if (disposed) return;
      try {
        await ctx.storage.set(STORAGE_HUD_GUARD_ALERTS, snapshot);
        updateGuardSyncError(snapshot.dropped ? `悬浮小窗省略了 ${snapshot.dropped} 条较早提醒` : "");
      } catch (cause) {
        updateGuardSyncError(`悬浮小窗提醒同步失败：${errorText(cause)}`);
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
      if (applyGuardAlerts(alerts, Number(snapshot.updatedAt) || 0)) saveHudGuardAlerts(state.guardAlerts);
    }).catch(() => {});
  }

  function receiveGuardAlerts(input) {
    if (disposed || isCurrentWindowHud() || input?.source !== "kimicode-plus.guard" || input.version !== 1 || !Array.isArray(input.alerts)) return { received: [] };
    guardAlertsSeq += 1;
    const alerts = normalizeGuardAlerts(input.alerts);
    if (!applyGuardAlerts(alerts, Number(input.updatedAt) || 0)) return { received: [] };
    saveHudGuardAlerts(state.guardAlerts);
    if (!canRefreshSurfaces() || state.loading || state.disconnected || (state.error && !state.scannedCount)) {
      return { received: [] };
    }
    // Never use a historical pairing as a receipt for a hidden alert.
    const visible = new Set([...state.stalledOrError, ...state.suspected].map(item => item.guardReceipt).filter(Boolean));
    const accepted = new Set();
    const rejected = new Set();
    for (const alert of state.guardAlerts) {
      const receipt = guardReceipt(alert);
      if (visible.has(receipt)) {
        accepted.add(alert.id);
      } else {
        rejected.add(alert.id);
      }
    }
    // The wire ACK only carries an id. An ambiguous id cannot safely suppress a banner.
    return { received: [...accepted].filter(id => !rejected.has(id)) };
  }

  function applyRelayRun(run, updatedAt) {
    if (updatedAt && updatedAt < relaySnapshotGreatestTime) return false;
    relaySnapshotGreatestTime = Math.max(relaySnapshotGreatestTime, updatedAt || 0);
    relayProvider = { missing: false };
    state.relayRun = run || null;
    state.relaySnapshotUpdatedAt = updatedAt || state.relaySnapshotUpdatedAt;
    updateSessionClassification();
    maybeAutoShowHud();
    notifyRender();
    return true;
  }

  function saveHudRelaySnapshot(run, updatedAt) {
    if (!hudSnapshotsReady || !ctx.storage?.set || !updatedAt) return;
    const payload = {
      source: "kimicode-plus.relay",
      version: 1,
      updatedAt,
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
    }).catch(() => {});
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
    // Query always-on-top in parallel so slow pin RPC never delays collapsed
    // preference restoration, HUD sizing, or initial data fetching.
    const pinPromise = isCurrentWindowHud() && typeof ctx?.ui?.getAlwaysOnTop === "function"
      ? Promise.resolve().then(() => ctx.ui.getAlwaysOnTop()).then(pinInfo => {
          if (disposed || hudPinTouched) return;
          if (typeof pinInfo === "boolean") state.hudPinned = pinInfo;
          else if (typeof pinInfo?.alwaysOnTop === "boolean") state.hudPinned = pinInfo.alwaysOnTop;
          notifyRender();
        }).catch(() => {})
      : Promise.resolve();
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
        if (openSaved === true && !userClosedHud) {
          if (hasNativeHudApi()) {
            void openNativeHud({ silentFallback: true, persist: false });
          } else {
            openFloatingHud(false);
          }
        }
      }
    } catch {
      // ignore storage read error
    } finally {
      hudPrefsRestored = true;
      hudPrefsResolved = true;
      // A first scan can finish while storage is still answering. Reconsider
      // only approvals that are still pending, after any saved open has begun.
      maybeAutoShowHud();
      if (!disposed && isCurrentWindowHud()) {
        pendingImmediateHudResize = true;
        notifyRender();
      }
    }
    void pinPromise;
  }

  async function saveHudPreference(key, value) {
    try {
      await ctx.storage.set(key, value);
      // Send close immediately even if an older open write is still pending.
      // If writes finish out of order, restore the latest intent.
      if (!disposed && key === STORAGE_FLOATING_OPEN && value !== lastRequestedHudOpen) {
        void saveHudPreference(key, lastRequestedHudOpen);
      }
    } catch {
      // A storage outage must never prevent the local close.
    }
  }

  function persistFloatingPrefs() {
    if (!ctx?.storage?.set) return;
    lastRequestedHudOpen = !userClosedHud && (state.nativeHudOpen || state.floatingHudOpen);
    void saveHudPreference(STORAGE_FLOATING_OPEN, lastRequestedHudOpen);
    if (isCurrentWindowHud() || (hasNativeHudApi() && !state.floatingHudOpen)) return;
    void saveHudPreference(STORAGE_FLOATING_COLLAPSED, state.floatingHudCollapsed);
  }

  function maybeAutoShowHud() {
    if (disposed || pageHidden || userClosedHud || !hudPrefsResolved || !state.settings.hudAutoShow) return;
    const newIds = [];
    for (const item of state.approvals) {
      if (item.source !== "relay" && !item.confirmed) continue;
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
      if (!state.nativeHudOpen) {
        void openNativeHud({ silentFallback: true });
      }
    } else if (!state.floatingHudOpen || state.floatingHudCollapsed) {
      state.floatingHudCollapsed = false;
      openFloatingHud(true);
    }
  }

  async function mergeHudSnapshots(opening) {
    const keys = [STORAGE_HUD_GUARD_ALERTS, STORAGE_HUD_RELAY_SNAPSHOT];
    if (!opening) keys.push(STORAGE_FLOATING_OPEN);
    const [guard, relay, openPref] = await Promise.allSettled(keys.map(async key => ctx.storage?.get?.(key)));
    if (disposed || (opening && (userClosedHud || (!state.nativeHudOpen && !openingNativeHudPromise)))) return false;
    // Both main-window close APIs can share the same unavailable bridge.
    // Only a true -> false transition seen by this HUD is a close request.
    if (openPref?.value === true) observedHudOpen = true;
    if (openPref?.value === false && observedHudOpen && !userClosedHud) {
      observedHudOpen = false;
      void closeNativeHud();
      return false;
    }
    const snapshot = guard.value;
    const guardTime = Number(snapshot?.updatedAt) || 0;
    const legacy = !guardTime && !guardSnapshotGreatestTime && Number.isFinite(snapshot?.expiresAt) && snapshot.expiresAt > Date.now();
    const validGuard = Array.isArray(snapshot?.alerts)
      && (snapshot.source === undefined || snapshot.source === "kimicode-plus.guard")
      && (snapshot.version === undefined || snapshot.version === 1 || snapshot.version === 2)
      && ((Number.isSafeInteger(guardTime) && guardTime > 0) || legacy);
    const normalized = normalizeRelaySnapshot(relay.value, 0);
    let changed = false;

    if (validGuard && guardTime >= guardSnapshotGreatestTime) {
      lastGuardDropped = Number.isSafeInteger(snapshot.dropped) && snapshot.dropped > 0 ? snapshot.dropped : 0;
      const content = JSON.stringify([snapshot.alerts, legacy ? snapshot.expiresAt : null]);
      if (guardTime > guardSnapshotGreatestTime || ((!opening || legacy) && content !== lastGuardContent)) {
        guardSnapshotGreatestTime = guardTime;
        guardProvider = { missing: false };
        guardGlobalGen = Math.max(guardGlobalGen + 1, guardTime || Date.now());
        state.guardAlerts = stampGuardAlerts(state.guardAlerts, normalizeGuardAlerts(snapshot.alerts), guardGlobalGen);
        clearTrackedTimeout(legacyGuardExpiry);
        if (legacy) {
          legacyGuardExpiry = scheduleTimeout(() => {
            state.guardAlerts = [];
            lastGuardContent = "";
            lastGuardDropped = 0;
            if (!opening) updateGuardSyncError("");
            updateSessionClassification();
            notifyRender();
          }, snapshot.expiresAt - Date.now());
        }
        lastGuardContent = content;
        changed = true;
      }
    }
    if (!opening) {
      const error = guard.status === "rejected" ? `提醒同步暂不可用：${errorText(guard.reason)}`
        : lastGuardDropped ? `省略了 ${lastGuardDropped} 条较早提醒` : "";
      if (updateGuardSyncError(error)) changed = true;
    }
    if (normalized && normalized.updatedAt >= relaySnapshotGreatestTime) {
      const content = JSON.stringify(normalized.run);
      if (normalized.updatedAt > relaySnapshotGreatestTime || (!opening && content !== lastRelayContent)) {
        relaySnapshotGreatestTime = normalized.updatedAt;
        state.relaySnapshotUpdatedAt = normalized.updatedAt;
        relayProvider = { missing: false };
        state.relayRun = normalized.run;
        lastRelayContent = content;
        changed = true;
      }
    }
    if (opening) {
      hudSnapshotsReady = true;
      if (guard.status === "fulfilled" && guardSnapshotGreatestTime > (validGuard ? guardTime : 0)) {
        saveHudGuardAlerts(state.guardAlerts);
      }
      if (relay.status === "fulfilled" && relaySnapshotGreatestTime > (normalized?.updatedAt || 0)) {
        saveHudRelaySnapshot(state.relayRun, relaySnapshotGreatestTime);
      }
      await Promise.all([guardStorageWrites, relayStorageWrites]);
    }
    return changed;
  }

  async function prepareHudSnapshots() {
    if (await mergeHudSnapshots(true) && !disposed) {
      updateSessionClassification();
      notifyRender();
    }
  }

  function readHudSnapshot() {
    if (disposed || !isCurrentWindowHud() || !ctx.storage?.get) return;
    if (!readingHudSnapshot) {
      lastHudSnapshotReadMs = Date.now();
      readingHudSnapshot = mergeHudSnapshots(false).finally(() => { readingHudSnapshot = null; });
    }
    return readingHudSnapshot;
  }

  async function tickVisibleHud() {
    if (!canRefreshSurfaces()) return;
    updateLiveClocks();
    if (!readingIgnored && Date.now() - lastIgnoredReadMs >= HUD_SNAPSHOT_INTERVAL_MS) {
      lastIgnoredReadMs = Date.now();
      readingIgnored = ignoredIssues.reload().then(changed => {
        if (changed && canRefreshSurfaces()) {
          updateSessionClassification();
          notifyRender();
        }
      }).finally(() => { readingIgnored = null; });
    }
    if (!isCurrentWindowHud()) return;
    void loadSettings();
    if (readingHudSnapshot || Date.now() - lastHudSnapshotReadMs < HUD_SNAPSHOT_INTERVAL_MS) return;
    if (await readHudSnapshot() && canRefreshSurfaces()) {
      updateSessionClassification();
      maybeAutoShowHud();
      notifyRender();
    }
  }

  function scheduleExpiryTimer(targetMs) {
    if (disposed || !canRefreshSurfaces()) {
      clearTrackedTimeout(expiryTimer);
      expiryTimer = null;
      nextScheduledExpiryMs = 0;
      return;
    }
    if (!targetMs) {
      clearTrackedTimeout(expiryTimer);
      expiryTimer = null;
      nextScheduledExpiryMs = 0;
      return;
    }
    if (expiryTimer !== null && nextScheduledExpiryMs === targetMs) return;
    clearTrackedTimeout(expiryTimer);
    nextScheduledExpiryMs = targetMs;
    const delay = Math.max(50, Math.min(24 * 60 * 60_000, targetMs - Date.now()));
    expiryTimer = scheduleTimeout(() => {
      expiryTimer = null;
      nextScheduledExpiryMs = 0;
      if (disposed || !canRefreshSurfaces()) return;
      updateSessionClassification();
      notifyRender();
    }, delay);
  }

  const ignoredIssues = createIssueHiddenStore({
    isHud: isCurrentWindowHud,
    ctx,
    onNotice: (text, tone) => setNotice(text, tone),
    onReconcile() {
      if (disposed) return;
      updateSessionClassification();
      notifyRender();
    },
  });


  function liveIssue(item, nowMs) {
    const identity = taskInstanceKey(item, nowMs);
    return [...state.stalledOrError, ...state.suspected].find(row =>
      row.key === item.key && taskInstanceKey(row, nowMs) === identity);
  }

  async function dismissIssue(item) {
    if (!item || disposed) return;
    const nowMs = Date.now();
    // P1-01: re-resolve against the live state item so a stale closure cannot dismiss the wrong instance.
    const live = liveIssue(item, nowMs);
    if (!canDismissIssue(live, nowMs)) return;
    const result = await ignoredIssues.dismissItems([live], nowMs);
    if (disposed) return;
    if (result.count > 0) {
      updateSessionClassification();
      notifyRender();
    }
  }

  async function dismissAllIssues(itemsSnapshot) {
    if (!Array.isArray(itemsSnapshot) || !itemsSnapshot.length || disposed) return;
    const nowMs = Date.now();
    const liveByKey = new Map([...state.stalledOrError, ...state.suspected].map(x => [x.key, x]));
    const valid = [];
    for (const snap of itemsSnapshot) {
      const live = liveByKey.get(snap?.key);
      if (live && canDismissIssue(live, nowMs) && taskInstanceKey(live, nowMs) === taskInstanceKey(snap, nowMs)) valid.push(live);
    }
    if (!valid.length) return;
    const result = await ignoredIssues.dismissItems(valid, nowMs);
    if (disposed) return;
    if (result.count > 0) {
      updateSessionClassification();
      notifyRender();
    }
  }

  async function snoozeIssue(item) {
    if (!item || disposed) return;
    const live = liveIssue(item, Date.now());
    if (!live) return;
    const result = await ignoredIssues.snoozeItem(live, Date.now());
    if (disposed) return;
    if (result.snoozed) {
      updateSessionClassification();
      notifyRender();
    }
  }

  function updateSessionClassification(liveIds = new Set(latestSessions.map(raw => normalizeSessionItem(raw)?.id))) {
    const viewsById = new Map();
    const viewFetchedAtById = new Map();
    const staleApprovalViews = new Set();
    const staleDisplayViews = new Set();
    for (const [sid, entry] of viewCache.entries()) {
      if (entry?.view) {
        viewsById.set(sid, entry.view);
        if (!entry.approvalCurrent) staleApprovalViews.add(sid);
        if (!entry.displayCurrent) staleDisplayViews.add(sid);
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
      staleApprovalViews,
      staleDisplayViews,
      tasksById,
      activityById,
      firstSeenApprovals,
      runningSinceMap,
      stallMinutes: state.settings.stallMinutes,
      subagentStallMinutes: state.settings.subagentStallMinutes,
      taskObservations,
      hiddenStore: ignoredIssues,
      observeTerminal: ignoredIssues.isIgnored,
      nowMs,
    });

    if (hasSessionSnapshot) state.guardAlerts = state.guardAlerts.filter(alert => liveIds.has(alert.sessionId));
    scheduleProviderCheck();
    const assembled = assembleCockpitClassification({
      classified,
      guardAlerts: state.guardAlerts,
      liveIds: hasSessionSnapshot ? liveIds : new Set(state.guardAlerts.map(alert => alert.sessionId)),
      guardBindings,
      hiddenStore: ignoredIssues,
      relayRun: state.relayRun,
      nowMs,
    });

    const activeApprovalKeys = new Set(assembled.approvals.map(a => a.key));
    for (const key of firstSeenApprovals.keys()) {
      if (!activeApprovalKeys.has(key)) firstSeenApprovals.delete(key);
    }
    for (const key of seenAutoHudApprovals.keys()) {
      if (!activeApprovalKeys.has(key)) seenAutoHudApprovals.delete(key);
    }
    for (const key of state.expandedSummaries) {
      if (!activeApprovalKeys.has(key)) state.expandedSummaries.delete(key);
    }
    for (const key of state.cardErrors.keys()) {
      if (!activeApprovalKeys.has(key) && !liveIds.has(key)) state.cardErrors.delete(key);
    }

    const edits = [];
    if (!state.disconnected && !state.error && !isCurrentWindowHud()) {
      for (const [sessionId, view] of viewsById) {
        const cached = viewCache.get(sessionId);
        if (!liveIds.has(sessionId) || !cached?.displayCurrent || cached.error) continue;
        const cwd = view.session?.cwd;
        if (cwd && (!cached.listCwd || cached.listCwd === cwd)) edits.push({ sessionId, cwd, view });
      }
    }
    editOverlaps = parallelEdits(edits);
    state.approvals = assembled.approvals.map(decorateSessionBadges);
    state.stalledOrError = assembled.stalledOrError.map(decorateSessionBadges);
    state.suspected = assembled.suspected.map(decorateSessionBadges);
    if (state.confirmKey.startsWith("stop-task:") && !findStoppableTask(state.confirmKey)) clearConfirm();
    if (!state.suspected.length) {
      if (state.hudFilter === "suspected") state.hudFilter = "all";
      if (state.filter === "suspected") state.filter = "all";
    }
    state.running = assembled.running.map(decorateSessionBadges);
    state.recentIdle = assembled.recentIdle.map(decorateSessionBadges);
    state.hasBlockedSessions = assembled.hasBlockedSessions;
    state.scannedCount = classified.scannedCount;
    scheduleExpiryTimer(assembled.nextExpiryMs);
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

  function verificationForSession(sessionId) {
    const entry = viewCache.get(sessionId);
    if (!entry?.view || typeof entry.view !== "object" || !entry.displayCurrent || entry.error) return null;
    if (verificationCache.has(entry.view)) return verificationCache.get(entry.view);
    const badge = verificationForView(entry.view) || null;
    verificationCache.set(entry.view, badge);
    return badge;
  }

  function decorateSessionBadges(item) {
    if (!item || !item.sessionId) return item;
    const keepaliveTag = keepaliveById.get(item.sessionId) || "";
    const recoveryTag = recoveryById.get(item.sessionId) || "";
    const verification = verificationForSession(item.sessionId);
    const overlap = item.source === "relay" ? 0 : editOverlaps.get(item.sessionId);
    if (!keepaliveTag && !recoveryTag && !verification && !overlap) return item;
    return { ...item, keepaliveTag, recoveryTag, verification, overlap };
  }

  function normalizeHoldsSnapshot(raw) {
    if (!raw || typeof raw !== "object" || typeof raw.revision !== "string" || !raw.revision.trim() || !Array.isArray(raw.items) || raw.items.length > 64) {
      return null;
    }
    const items = [];
    for (const item of raw.items) {
      if (!item || typeof item !== "object") return null;
      const id = firstNonEmptyString(item.id);
      const until = firstNonEmptyString(item.until);
      if (!id || !Number.isFinite(Date.parse(until)) || items.some(entry => entry.id === id)) return null;
      if (Date.parse(until) <= Date.now()) continue;
      items.push({ id, until });
    }
    return { revision: raw.revision, items };
  }

  function sameHoldsSnapshot(a, b) {
    if (a === b) return true;
    if (!a || !b || a.revision !== b.revision || a.items.length !== b.items.length) return false;
    for (let i = 0; i < a.items.length; i += 1) {
      if (a.items[i].id !== b.items[i].id || a.items[i].until !== b.items[i].until) return false;
    }
    return true;
  }

  function applySessionHoldsSnapshot(snap) {
    if (!snap || sameHoldsSnapshot(state.sessionHolds, snap)) return false;
    state.sessionHolds = snap;
    notifyRender();
    return true;
  }

  function refreshSessionHolds({ afterCurrent = false } = {}) {
    if (disposed || typeof ctx?.core?.request !== "function") return Promise.resolve(false);
    if (!holdsRefreshInFlight) {
      const seq = ++holdsSeq;
      holdsRefreshInFlight = Promise.resolve()
        .then(() => ctx.core.request("automation.holds", {}))
        .then(raw => {
          if (disposed || seq < holdsAppliedSeq) return false;
          const snap = normalizeHoldsSnapshot(raw);
          if (!snap) return false;
          holdsAppliedSeq = seq;
          applySessionHoldsSnapshot(snap);
          return true;
        })
        .catch(() => false)
        .finally(() => {
          holdsRefreshInFlight = null;
          if (!holdsRefreshQueued) return;
          const next = holdsRefreshQueued;
          holdsRefreshQueued = null;
          if (disposed) {
            next.resolve(false);
            return;
          }
          refreshSessionHolds().then(next.resolve, () => next.resolve(false));
        });
      return holdsRefreshInFlight;
    }
    if (!afterCurrent) return holdsRefreshInFlight;
    if (!holdsRefreshQueued) {
      holdsRefreshQueued = {};
      holdsRefreshQueued.promise = new Promise(resolve => {
        holdsRefreshQueued.resolve = resolve;
      });
    }
    return holdsRefreshQueued.promise;
  }

  function isHoldConflictError(cause) {
    const status = Number(cause?.status ?? cause?.statusCode ?? cause?.httpStatus ?? 0);
    if (status === 409) return true;
    const code = String(cause?.code || "").toUpperCase();
    if (code === "409" || code.includes("CONFLICT") || code.includes("REVISION_MISMATCH") || code.includes("STALE_REVISION")) {
      return true;
    }
    return /\b409\b/.test(errorText(cause));
  }

  async function setSessionHold(id, held) {
    const sessionId = firstNonEmptyString(id);
    if (!sessionId || disposed || typeof ctx?.core?.request !== "function") return false;
    const actionKey = `hold:${sessionId}`;
    if (state.busyActions.has(actionKey)) return false;
    const nextHeld = Boolean(held);
    state.busyActions.add(actionKey);
    state.cardErrors.delete(sessionId);
    notifyRender();
    try {
      if (!state.sessionHolds) {
        await refreshSessionHolds();
        if (disposed) return false;
      }
      if (!state.sessionHolds) {
        const msg = `${nextHeld ? "暂停自动化" : "恢复自动化"}失败：当前核心暂不支持`;
        state.cardErrors.set(sessionId, msg);
        setNotice(msg, "warning");
        return false;
      }
      const expectedRevision = state.sessionHolds.revision;
      const writeSeq = ++holdsSeq;
      const raw = await ctx.core.request("automation.hold.set", {
        id: sessionId,
        held: nextHeld,
        expectedRevision,
      });
      if (disposed) return false;
      const snap = normalizeHoldsSnapshot(raw);
      if (snap && writeSeq >= holdsAppliedSeq) {
        holdsAppliedSeq = writeSeq;
        applySessionHoldsSnapshot(snap);
      }
      state.readback.add(actionKey);
      notifyRender();
      const readbackOk = await refreshSessionHolds({ afterCurrent: true });
      if (disposed) return false;
      if (!readbackOk && !snap) {
        const msg = `${nextHeld ? "暂停自动化" : "恢复自动化"}的结果暂时无法确认，请刷新查看`;
        state.cardErrors.set(sessionId, msg);
        setNotice(msg, "warning");
        return false;
      }
      const actualHeld = Boolean(state.sessionHolds?.items?.some(item => item.id === sessionId));
      if (!readbackOk) {
        setNotice("暂时无法确认是否生效，请刷新查看。", "warning");
      } else if (actualHeld === nextHeld) {
        setNotice(nextHeld ? "本会话的自动化已暂停，1 小时后自动恢复。" : "本会话的自动化已恢复。", "success");
      } else {
        setNotice("接管状态已更新，请以最新状态为准。", "neutral");
      }
      return true;
    } catch (cause) {
      if (disposed) return false;
      if (isHoldConflictError(cause)) {
        const refreshed = await refreshSessionHolds({ afterCurrent: true });
        if (disposed) return false;
        const msg = cause?.code === "SESSION_AUTOMATION_IN_FLIGHT" || cause?.code === "HOLD_LIMIT_REACHED"
          ? errorText(cause) : refreshed ? "接管状态已变更，已刷新最新状态，请确认后重试。" : "接管状态未能核实，请刷新后重试。";
        state.cardErrors.set(sessionId, msg);
        setNotice(msg, "warning");
        return false;
      }
      const msg = `${nextHeld ? "暂停自动化" : "恢复自动化"}失败：${errorText(cause)}`;
      state.cardErrors.set(sessionId, msg);
      setNotice(msg, "danger");
      return false;
    } finally {
      state.readback.delete(actionKey);
      state.busyActions.delete(actionKey);
      if (!disposed) notifyRender();
    }
  }

  function syncAwaySummary() {
    const next = awaySummary.read() || null;
    if (next === state.awaySummary) return false;
    state.awaySummary = next;
    notifyRender();
    return true;
  }

  function recordAwayLeave() {
    if (disposed || isCurrentWindowHud() || awayActive || !hasTrustedSnapshot) return;
    // A failed first refresh still owns the original baseline, even while disconnected.
    if (!pendingAwayReturn && (state.loading || state.disconnected || state.refreshing || state.error || state.partialErrorCount)) return;
    awayActive = true;
    if (pendingAwayReturn) {
      pendingAwayReturn = false;
      return;
    }
    awaySummary.leave(state);
    syncAwaySummary();
  }

  function handleAwayReturn() {
    if (disposed || isCurrentWindowHud() || !awayActive || !canRefreshSurfaces()) return false;
    awayActive = false;
    pendingAwayReturn = true;
    awayReturnMinSeq = refreshSeq + 1;
    void refreshAll({ forceViews: true, afterCurrent: true });
    return true;
  }

  function handleSnapshotReady() {
    if (disposed || isCurrentWindowHud()) return;
    hasTrustedSnapshot = true;
    if (awayActive) return;
    if (pendingAwayReturn) {
      if (activeRefreshSeq < awayReturnMinSeq || (activeRefreshSeq === awayReturnMinSeq && !activeRefreshForced)) return;
      pendingAwayReturn = false;
      awaySummary.returnTo(state);
      syncAwaySummary();
      return;
    }
    awaySummary.update(state);
    syncAwaySummary();
  }

  function dismissAwaySummary() {
    if (disposed) return;
    awaySummary.dismiss();
    syncAwaySummary();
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

  let readingSummary = false;
  async function refreshScheduleSummary() {
    if (readingSummary || disposed || isCurrentWindowHud()) return;
    readingSummary = true;
    let next = null;
    try {
      const raw = await ctx.core.request("schedule.summary", {});
      if ([raw?.failed, raw?.skipped].every(n => Number.isSafeInteger(n) && n >= 0)) {
        next = { failed: raw.failed, skipped: raw.skipped };
      }
    } catch {
      // An older host or an unavailable scheduler cannot attest to the counts.
    } finally {
      readingSummary = false;
    }
    if (disposed || (state.scheduleFailures?.failed === next?.failed && state.scheduleFailures?.skipped === next?.skipped)) return;
    state.scheduleFailures = next;
    notifyRender();
  }

  function refreshAuxiliaryStatus() {
    if (disposed || typeof ctx?.core?.request !== "function") return;
    refreshKeepAliveListOnly();
    void refreshScheduleSummary();
    void refreshSessionHolds();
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
    const targetId = idToken(interactionId);
    const beforeLen = state.approvals.length;
    if (beforeLen > 0) {
      state.approvals = state.approvals.filter(item => {
        if (item.sessionId !== sessionId) return true;
        if (!targetId) return item.source === "relay";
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
        taskEvents: createTaskEventQueue(record => {
          if (record.detached === false || taskEndedAtOf(record)) return;
          observeTaskRestart({ ...record, sessionId, active: true, rawStatus: record.status },
            ignoredIssues, Date.now());
        }),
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
        }
        viewCache.delete(sessionId);
        runningSinceMap.delete(sessionId);
        updateSessionClassification();
        notifyRender();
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
        const task = { ...payload };
        if (type === "task.ended" && !task.status) task.status = "ended";
        if (!turnIdOf(task) && turnIdOf(event)) task.turnId = turnIdOf(event);
        hint.taskEvents.put([task], { agent: agentId });
      } else {
        const tasks = new Map((tasksCache.get(sessionId) || []).map(task => [taskSlot(task), task]));
        for (const [id, task] of hint.tasks) tasks.set(id, task);
        const explicit = taskIdentity(payload) || event.task_id || event.taskId;
        const candidates = [...tasks.values()].filter(task => !explicit || !agentId || (task.agentId || task.agent_id || "main") === agentId);
        const patch = taskActivityObservation(event, candidates);
        if (patch) {
          const owner = candidates.find(task => taskIdentity(task) === patch.taskId
            && (explicit || (task.childAgentId || task.child_agent_id) === (payload.subagentId || payload.child_agent_id || payload.childAgentId || agentId)));
          if (owner) hint.taskEvents.put([patch], { agent: owner.agentId || owner.agent_id || "main" });
        }
      }
      if (type.startsWith("task.") && state.confirmKey.startsWith("stop-task:")) {
        // Confirmation is a live capability. Do not leave the old button armed
        // for the duration of the activity debounce or a slow list request.
        updateSessionClassification();
        notifyRender();
      }
    }

    if (!pageHidden && (canRefreshSurfaces() || (type === "interaction.pending" && state.settings.hudAutoShow))) {
      scheduleRefresh(type === "interaction.pending" || type === "interaction.ended");
    }
  }

  function canRefreshSurfaces() {
    return !disposed && !pageHidden && [...visibleRoots].some(root =>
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
      if (canRefreshSurfaces() || pending) void refreshAll({ forceViews: force, afterCurrent: true });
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
    tickTimer ??= setInterval(tickVisibleHud, 1000);
  }

  function watchSurface(root) {
    const doc = root.ownerDocument;
    const onVisibility = () => {
      resetPollTimer();
      scheduleProviderCheck();
      const nowVisible = canRefreshSurfaces();
      const returnedFromHidden = nowVisible && !wasVisible;
      const leftVisible = !nowVisible && wasVisible;
      wasVisible = nowVisible;
      if (nowVisible) {
        // P1-07: immediately re-evaluate terminal TTLs & snoozes AND render on becoming visible.
        updateSessionClassification();
        notifyRender();
        void ignoredIssues.reload(Date.now()).then(changed => {
          if (changed && !disposed) {
            updateSessionClassification();
            notifyRender();
          }
        });
        if (initialRefreshState === "idle") {
          initialRefreshState = "in_flight";
          void refreshAll({ forceViews: true }).finally(() => {
            if (initialRefreshState === "in_flight") initialRefreshState = "done";
          });
        } else if (returnedFromHidden) {
          if (!handleAwayReturn()) {
            // Only refresh on genuine hidden->visible transition (not duplicate callbacks during initial in-flight).
            scheduleRefresh(true);
          }
        }
        restoreGuardAlerts();
        restoreRelaySnapshot();
      } else {
        if (leftVisible) recordAwayLeave();
        clearTrackedTimeout(activityDebounceTimer);
        activityDebounceTimer = null;
        clearTrackedTimeout(expiryTimer);
        expiryTimer = null;
        nextScheduledExpiryMs = 0;
      }
    };
    const observer = typeof IntersectionObserver === "function" ? new IntersectionObserver(entries => {
      const entry = entries?.[entries.length - 1];
      if (!entry || disposed) return;
      if (entry.isIntersecting) visibleRoots.add(root);
      else visibleRoots.delete(root);
      onVisibility();
    }) : null;
    if (observer) observer.observe(root);
    else {
      visibleRoots.add(root);
      onVisibility();
    }
    const onPageHide = () => {
      pageHidden = true;
      refreshSnapshot.cancelPublication();
      clearTrackedTimeout(providerCheck);
      providerCheck = null;
      onVisibility();
    };
    const onPageShow = () => {
      pageHidden = false;
      onVisibility();
    };
    globalThis.addEventListener?.("pagehide", onPageHide);
    globalThis.addEventListener?.("pageshow", onPageShow);
    doc.addEventListener?.("visibilitychange", onVisibility);
    const onDocThemeChange = event => {
      if (disposed) return;
      const detail = event?.detail;
      applyThemeAll(detail !== undefined && detail !== null ? detail : ctx.ui?.theme?.());
    };
    const attachDocTheme = Boolean(doc && (typeof document === "undefined" || doc !== document) && typeof doc.addEventListener === "function");
    if (attachDocTheme) doc.addEventListener("ekd:theme-change", onDocThemeChange);
    const docWindow = doc?.defaultView;
    const attachDocWindowFocus = Boolean(
      docWindow
      && docWindow !== focusTarget
      && typeof docWindow.addEventListener === "function",
    );
    const onDocWindowBlur = () => recordAwayLeave();
    const onDocWindowFocus = () => { handleAwayReturn(); };
    if (attachDocWindowFocus) {
      docWindow.addEventListener("blur", onDocWindowBlur);
      docWindow.addEventListener("focus", onDocWindowFocus);
    }
    return () => {
      observer?.disconnect();
      globalThis.removeEventListener?.("pagehide", onPageHide);
      globalThis.removeEventListener?.("pageshow", onPageShow);
      doc.removeEventListener?.("visibilitychange", onVisibility);
      if (attachDocTheme) doc.removeEventListener?.("ekd:theme-change", onDocThemeChange);
      if (attachDocWindowFocus) {
        docWindow.removeEventListener?.("blur", onDocWindowBlur);
        docWindow.removeEventListener?.("focus", onDocWindowFocus);
      }
      visibleRoots.delete(root);
      if (wasVisible && !canRefreshSurfaces()) {
        wasVisible = false;
        recordAwayLeave();
      }
      resetPollTimer();
    };
  }

  async function jumpToSession(sessionId, { closeMain = false } = {}) {
    if (!sessionId || disposed) return;
    const actionKey = `open:${sessionId}`;
    // P2-05: deduplicate only repeated clicks on the SAME currently active target.
    // Switching A -> B -> A cancels B and starts a fresh A immediately.
    if (activeJumpKey === actionKey) return;
    if (activeJumpKey) {
      const prevKey = activeJumpKey;
      try { activeJumpCtrl?.abort(); } catch { /* ignore */ }
      activeJumpCtrl = null;
      if (prevKey && prevKey !== actionKey) {
        state.busyActions.delete(prevKey);
        state.readback.delete(prevKey);
      }
    }
    const jumpSeq = ++activeJumpSeq;
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    activeJumpCtrl = controller;
    activeJumpKey = actionKey;
    jumpOwnerSeq.set(actionKey, jumpSeq);
    state.busyActions.add(actionKey);
    state.cardErrors.delete(sessionId);
    notifyRender();
    try {
      if (closeMain) closeMainArea();
      if (typeof ctx?.sessions?.open === "function") {
        try {
          if (controller) await ctx.sessions.open(sessionId, { signal: controller.signal });
          else await ctx.sessions.open(sessionId);
        } catch (cause) {
          const code = String(cause?.code || "").toUpperCase();
          if (code === "PLUGIN_ABORTED" || cause?.name === "AbortError" || controller?.signal?.aborted) {
            return;
          }
          if (code !== "PLUGIN_SESSION_UNAVAILABLE") throw cause;
          setNotice("当前环境无法自动跳转，请在主窗口手动选择该会话。", "neutral");
        }
      } else {
        await ctx.core.request("sessions.open", { id: sessionId });
      }
    } catch (cause) {
      const code = String(cause?.code || "").toUpperCase();
      if (code === "PLUGIN_ABORTED" || cause?.name === "AbortError" || controller?.signal?.aborted || jumpSeq !== activeJumpSeq) {
        return;
      }
      const msg = `打开对话失败：${errorText(cause)}`;
      state.cardErrors.set(sessionId, msg);
      setNotice(msg, "danger");
    } finally {
      if (activeJumpSeq === jumpSeq) {
        activeJumpCtrl = null;
        activeJumpKey = "";
      }
      if (jumpOwnerSeq.get(actionKey) === jumpSeq) {
        jumpOwnerSeq.delete(actionKey);
        state.readback.delete(actionKey);
        state.busyActions.delete(actionKey);
      }
      if (!disposed) notifyRender();
    }
  }

  async function submitApproval(approval, decision) {
    if (!approval?.sessionId || !approval?.interactionId || disposed) return;
    const hintBefore = activityById.get(approval.sessionId);
    const endedEntry = hintBefore?.endedIds?.get(approval.interactionId);
    // P1-01: verify live approval state (kind, direct-approve eligibility, interactionId)
    // before sending sessions.approve so a stale button can never submit an old decision.
    const liveApproval = state.approvals.find(
      item => idToken(item.sessionId) === idToken(approval.sessionId)
        && idToken(item.interactionId) === idToken(approval.interactionId)
        && idToken(item.agentId || "main") === idToken(approval.agentId || "main"),
    );
    const cached = viewCache.get(approval.sessionId);
    const session = normalizeSessionItem(latestSessions.find(raw => normalizeSessionItem(raw)?.id === approval.sessionId));
    const revision = hintBefore?.viewRevision || 0;
    const stillRendered = Boolean(session && cached?.viewRevision === revision
      && approval.viewRevision === revision && liveApproval?.viewRevision === revision
      && approval.listIdentity === cached.listIdentity && cached.listIdentity === approvalListIdentity(session)
      && approvalTurnMatches(session, cached.view, hintBefore)
      && liveApproval?.canDirectApprove && liveApproval.kind === "approval"
      && approval.kind === liveApproval.kind && cached?.approvalCurrent
      && liveApproval.evidence === cached.view && approval.evidence === liveApproval.evidence
      && hintBefore?.pending?.get(approval.interactionId)?.kind !== "question"
      && !state.disconnected && !state.error);
    const cachedFetchStart = viewCache.get(approval.sessionId)?.fetchStartedAt || 0;
    const endedAllSinceApproval = Boolean(
      hintBefore?.allEndedReceivedMs > 0
      && (!cachedFetchStart || hintBefore.allEndedReceivedMs >= cachedFetchStart),
    );
    if (!stillRendered || endedEntry || endedAllSinceApproval) {
      if (endedEntry || endedAllSinceApproval) pruneCachedViewApprovals(approval.sessionId, approval.interactionId);
      setNotice(liveApproval && liveApproval.kind === "question" ? "该交互已改为提问，请打开对话回复。" : "该审批已结束，无需重复提交。", "neutral");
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
      if (disposed || (activityById.get(approval.sessionId)?.viewRevision || 0) !== revision) return;
      const hint = ensureActivityHint(approval.sessionId);
      rememberEndedInteraction(hint, approval.interactionId, 0, Date.now());
      hint.optimisticApprovals.set(approval.interactionId, Date.now());
      if (hint.optimisticApprovals.size > 128) hint.optimisticApprovals.delete(hint.optimisticApprovals.keys().next().value);
      hint.viewRevision = (hint.viewRevision || 0) + 1;
      pruneCachedViewApprovals(approval.sessionId, approval.interactionId);
      setNotice(decision === "approved" ? `已批准「${approval.toolName}」` : `已拒绝「${approval.toolName}」`, "success");
      await refreshAll({ forceViews: true, afterCurrent: true });
    } catch (cause) {
      if (disposed || (activityById.get(approval.sessionId)?.viewRevision || 0) !== revision) return;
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

  function findStoppableTask(actionKey) {
    for (const item of state.stalledOrError) {
      const live = stoppableTasks(item).find(task => stopTaskKey(item.sessionId, task) === actionKey);
      if (live) return live;
    }
    return null;
  }

  async function stopBackgroundTask(sessionId, candidate) {
    if (!sessionId || !candidate?.taskId || disposed) return;
    const actionKey = stopTaskKey(sessionId, candidate);
    if (state.confirmKey !== actionKey || state.busyActions.has(actionKey)) return;
    updateSessionClassification();
    const task = findStoppableTask(actionKey);
    clearConfirm();
    if (!task) {
      notifyRender();
      return;
    }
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

  function rememberHudDismissal() {
    userClosedHud = true;
    hudSnapshotsReady = false;
    finishHudRetry?.();
    persistFloatingPrefs();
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
    if (persist) rememberHudDismissal();
    notifyRender();
  }

  function openFloatingHud(persist = true) {
    if (disposed || userClosedHud || isCurrentWindowHud()) return;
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

  function openNativeHud(options) {
    if (openingNativeHudPromise) return openingNativeHudPromise;
    if (state.nativeHudOpen) return Promise.resolve(true);
    openingNativeHudPromise = performNativeHudOpen(options).finally(() => {
      openingNativeHudPromise = null;
      if (!state.nativeHudOpen) hudSnapshotsReady = false;
      notifyRender();
    });
    notifyRender();
    return openingNativeHudPromise;
  }

  async function performNativeHudOpen({ silentFallback = false, persist = true } = {}) {
    if (disposed || userClosedHud) return false;
    if (!hasNativeHudApi()) {
      openFloatingHud(persist);
      if (!silentFallback) {
        setNotice("当前版本暂不支持独立悬浮窗口，已切换为应用内右下角悬浮小窗。", "neutral");
      }
      return false;
    }
    await prepareHudSnapshots();
    if (disposed || userClosedHud) return false;
    try {
      try {
        await ctx.ui.openHud();
      } catch (cause) {
        if (disposed || userClosedHud || !silentFallback || persist) throw cause;
        await new Promise(resolve => {
          const timer = scheduleTimeout(resolve, 400);
          finishHudRetry = () => {
            clearTrackedTimeout(timer);
            resolve();
          };
        });
        finishHudRetry = null;
        if (disposed || userClosedHud) return false;
        await ctx.ui.openHud();
      }
    } catch (cause) {
      if (disposed || userClosedHud) return false;
      state.nativeHudOpen = false;
      openFloatingHud(persist);
      if (!silentFallback) {
        setNotice(`独立悬浮小窗暂不可用（${errorText(cause)}），已回退为应用内悬浮小窗。`, "warning");
      }
      return false;
    }
    if (disposed || userClosedHud) {
      // Older bridges can fulfill openHud even after an earlier close found
      // no window. Finish that close before reclaiming the late window.
      if (closingNativeHudPromise) await closingNativeHudPromise;
      await closeNativeHud({ ignoreDisposed: true, persist: false });
      return false;
    }
    state.nativeHudOpen = true;
    scheduleProviderCheck();
    restoreGuardAlerts();
    restoreRelaySnapshot();
    if (persist) persistFloatingPrefs();
    closeFloatingHud(false);
    if (!silentFallback) setNotice("已开启悬浮小窗。", "success");
    return true;
  }

  function closeNativeHud({ ignoreDisposed = false, persist = true } = {}) {
    if (disposed && !ignoreDisposed) return Promise.resolve(false);
    if (closingNativeHudPromise) return closingNativeHudPromise;
    if (persist) rememberHudDismissal();
    closingNativeHudPromise = performNativeHudClose().finally(() => {
      closingNativeHudPromise = null;
    });
    return closingNativeHudPromise;
  }

  async function performNativeHudClose() {
    const self = isCurrentWindowHud();
    // window.close is scoped to the calling child and needs no core round
    // trip. The main window may only use HUD-specific operations.
    const attempts = [
      self && ctx.window?.close && (() => ctx.window.close()),
      ctx.ui?.closeHud && (() => ctx.ui.closeHud()),
      !self && ctx.window?.closeHud && (() => ctx.window.closeHud()),
      self && panelHandle?.close && (() => panelHandle.close()),
      self && globalThis.window?.close && (() => window.close()),
    ];
    let failure;
    for (const attempt of attempts) {
      if (!attempt) continue;
      try {
        await attempt();
        state.nativeHudOpen = false;
        hudSnapshotsReady = false;
        notifyRender();
        return true;
      } catch (cause) {
        failure = cause;
      }
    }
    if (!disposed) setNotice("关闭悬浮小窗失败：" + (failure ? errorText(failure) : "当前核心不支持关闭悬浮小窗"), "danger");
    return false;
  }

  async function toggleHud() {
    if (disposed) return { open: false, mode: "none" };
    if (isCurrentWindowHud() || state.nativeHudOpen || state.nativeHudOpening) {
      const closed = await closeNativeHud();
      if (closed && !isCurrentWindowHud()) setNotice("已关闭悬浮小窗。", "neutral");
      return { open: !closed && state.nativeHudOpen, mode: "native" };
    }
    if (state.floatingHudOpen) {
      closeFloatingHud(true);
      setNotice("已关闭悬浮小窗。", "neutral");
      return { open: false, mode: "floating" };
    }
    // A new explicit open must not let an older, cancelled open win.
    if (openingNativeHudPromise) await openingNativeHudPromise;
    if (closingNativeHudPromise) await closingNativeHudPromise;
    userClosedHud = false;
    if (hasNativeHudApi()) {
      const ok = await openNativeHud();
      return { open: state.nativeHudOpen || state.floatingHudOpen, mode: ok ? "native" : "floating" };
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

  const refreshPaused = () => disposed || pageHidden
    || (renderedRoots.size > 0 && [...renderedRoots].every(root => root.ownerDocument.visibilityState === "hidden"));
  const refreshSnapshot = createSessionRefresh({
    ctx, state, isPaused: refreshPaused, loadSettings, readHudSnapshot,
    setSessions(sessions) { latestSessions = sessions; hasSessionSnapshot = true; },
    refreshAuxiliaryStatus,
    viewCache, tasksCache, activityById, runningSinceMap, updateSessionClassification, maybeAutoShowHud, notifyRender, setNotice,
    onSnapshotReady: handleSnapshotReady,
  });
  const refreshAll = createRefreshQueue(options => {
    activeRefreshSeq = ++refreshSeq;
    activeRefreshForced = Boolean(options?.forceViews);
    return refreshSnapshot(options);
  }, refreshPaused);
  const cards = createCockpitCards({ ctx, state, clearConfirm, armConfirm, notifyRender, submitApproval, jumpToSession, stopBackgroundTask, setNotice, abortSession, showHudHint, openRelayRunner, dismissIssue, snoozeIssue, setSessionHold });
  const { renderNativeHudBody, renderFloatingHud } = createCockpitHud({
    ctx, state, isDisposed: () => disposed, getTheme: () => currentTheme, styleRegistry, renderedRoots, visibleRoots, surfaceListeners,
    surfaceRegistry, watchSurface, hudControllers, observedHeights, scheduleHudResizeFromDom, applyCollapsedLayoutClass,
    consumeImmediateResize() { const pending = pendingImmediateHudResize; pendingImmediateHudResize = false; return pending; },
    persistFloatingPrefs, dismissHudHints, dismissAllIssues, notifyRender, refreshAll, setHudCollapsed, toggleHudPin, openCockpitFromHud,
    closeNativeHud, openMainArea, closeFloatingHud, hasNativeHudApi, updateLiveClocks, ...cards,
  });
  const renderCockpitSurface = createCockpitPanel({
    ctx, state, isDisposed: () => disposed, getTheme: () => currentTheme, styleRegistry, renderedRoots, surfaceListeners,
    surfaceRegistry, watchSurface, hudControllers, renderNativeHudBody, hasNativeHudApi, toggleHud, dismissHudHints, dismissAllIssues, openMainArea, refreshAll,
    closeMainArea, notifyRender, jumpToSession, setSessionHold, dismissAwaySummary, ...cards,
  });
  ctx?.onDispose?.(dispose);
  if (disposed) return { status: "disposed", dispose };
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
        constrainedTarget = null;
        const viewport = { width: hudDimension(window.innerWidth), height: hudDimension(window.innerHeight) };
        if (resizingHud) {
          resizingHud.viewport = viewport;
          return;
        }
        if (!confirmedHudSize || !viewport.width || !viewport.height) return;
        const actual = { ...viewport, collapsed: state.hudCollapsed };
        if (sameHudSize(confirmedHudSize, actual)) return;
        for (const root of renderedRoots) {
          if (root.dataset?.ekdpHud !== "true") continue;
          confirmHudSize(actual, root);
          scheduleHudResizeFromDom(root);
        }
      } else if (ctx?.plugin?.surface === "popout") {
        notifyRender();
      }
    };
    window.addEventListener("resize", onResize);
    trackCleanup(() => {
      window.removeEventListener("resize", onResize);
    });
  }
  if (focusTarget) {
    const onBlur = () => recordAwayLeave();
    const onFocus = () => {
      if (disposed) return;
      const returnedFromAway = handleAwayReturn();
      const now = Date.now();
      if (now - lastFocusRefresh < 1000) return;
      lastFocusRefresh = now;
      void loadSettings(true);
      void ignoredIssues.reload(now).then(changed => {
        if (changed && !disposed) {
          updateSessionClassification();
          notifyRender();
        }
      });
      if (!returnedFromAway && canRefreshSurfaces()) scheduleRefresh();
    };
    focusTarget.addEventListener("blur", onBlur);
    focusTarget.addEventListener("focus", onFocus);
    trackCleanup(() => {
      focusTarget.removeEventListener("blur", onBlur);
      focusTarget.removeEventListener("focus", onFocus);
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
    } else if (event.type === "holds.changed") {
      void refreshSessionHolds({ afterCurrent: true });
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
    const register = async (name, title, run) => {
      try {
        await ctx.commands.register(name, { title, run });
        const unregister = () => { void ctx.commands?.unregister?.(name)?.catch?.(() => {}); };
        if (disposed) unregister();
        else trackCleanup(unregister);
      } catch (cause) {
        if (!disposed) ctx.log?.("warn", `注册命令 ${name} 失败：${errorText(cause)}`);
      }
    };
    await Promise.all([
      register(COMMAND_OPEN, "打开任务总览", () => {
        openMainArea();
        return { opened: true };
      }),
      register(COMMAND_TOGGLE_HUD, "切换悬浮小窗", toggleHud),
      register(COMMAND_RECEIVE_GUARD_ALERTS, "接收防卡死提醒摘要", receiveGuardAlerts),
      register(COMMAND_RECEIVE_RELAY_SNAPSHOT, "接收任务接力状态摘要", receiveRelaySnapshot),
    ]);
    if (disposed) return { status: "disposed", dispose };
  }
  if (typeof globalThis.addEventListener === "function" && !isCurrentWindowHud()) {
    let pageUnloading = false;
    const onUnload = () => {
      pageUnloading = true;
    };
    const onResume = () => { pageUnloading = false; };
    const onHudState = event => {
      if (disposed) return;
      const detail = event?.detail;
      if (!detail || typeof detail !== "object") return;
      if (detail.pluginId && detail.pluginId !== PLUGIN_ID) return;
      const nextOpen = Boolean(detail.open);
      const isTeardown = detail.reason === "teardown" || detail.reason === "system";
      if (!nextOpen && detail.reason === "failed") return;
      if (nextOpen && userClosedHud) {
        if (!openingNativeHudPromise) void closeNativeHud({ persist: false });
        return;
      }
      if (!nextOpen && !isTeardown && !pageUnloading && !userClosedHud) rememberHudDismissal();
      if (state.nativeHudOpen !== nextOpen) {
        state.nativeHudOpen = nextOpen;
        scheduleProviderCheck();
        if (!nextOpen) hudSnapshotsReady = false;
        else if (!openingNativeHudPromise) {
          void prepareHudSnapshots().then(() => {
            if (disposed || !state.nativeHudOpen) return;
            restoreGuardAlerts();
            restoreRelaySnapshot();
          });
        }
        if (nextOpen && hudPrefsResolved && !pageUnloading) persistFloatingPrefs();
        notifyRender();
      }
    };
    globalThis.addEventListener("pageshow", onResume);
    globalThis.addEventListener("beforeunload", onUnload);
    globalThis.addEventListener("pagehide", onUnload);
    globalThis.addEventListener("ekd:hud-state", onHudState);
    trackCleanup(() => {
      globalThis.removeEventListener?.("pageshow", onResume);
      globalThis.removeEventListener?.("beforeunload", onUnload);
      globalThis.removeEventListener?.("pagehide", onUnload);
      globalThis.removeEventListener?.("ekd:hud-state", onHudState);
    });
  }

  await Promise.all([
    loadSettings(true),
    ignoredIssues.reload(),
    restoreHudPrefs(),
  ]);
  if (!disposed) {
    updateSessionClassification();
    maybeAutoShowHud();
    notifyRender();
    resetPollTimer();
    if (canRefreshSurfaces() && initialRefreshState === "idle") {
      initialRefreshState = "in_flight";
      void refreshAll({ forceViews: true }).finally(() => {
        if (initialRefreshState === "in_flight") initialRefreshState = "done";
      });
    }
  }

  function dispose() {
    if (disposed) return;
    const shouldCloseNativeHud = Boolean(state.nativeHudOpen || (!userClosedHud && isCurrentWindowHud()));
    disposed = true;
    refreshSnapshot.cancelPublication();
    hudSnapshotsReady = false;
    finishHudRetry?.();
    clearConfirm();
    awaySummary.reset();
    state.awaySummary = null;
    state.sessionHolds = null;
    awayActive = false;
    pendingAwayReturn = false;
    ignoredIssues.dispose();
    if (activeJumpCtrl) {
      try { activeJumpCtrl.abort(); } catch { /* ignore */ }
      activeJumpCtrl = null;
    }
    expiryTimer = null;
    nextScheduledExpiryMs = 0;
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
    confirmedHudSize = null;
    resizingHud = null;
    pendingHudSize = null;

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

    frameResize.dispose();
    surfaceRegistry.dispose();
    visibleRoots.clear();
    surfaceListeners.clear();
    renderedRoots.clear();
    confirmedHeightCache.clear();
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

  return {
    status: "active",
    dispose,
  };
}

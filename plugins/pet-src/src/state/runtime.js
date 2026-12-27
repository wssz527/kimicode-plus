import {
  BLOB_MAX_COUNT,
  BLOB_MAX_PLUGIN_BYTES,
  COCKPIT_COMMAND_OPEN,
  DEFAULT_SETTINGS,
  EDGE_MARGIN,
  MAX_VIEW_CANDIDATES,
  PET_SIZES,
  POLL_BASE_MS,
  POLL_MAX_MS,
  STORAGE_KEYS,
  VIEW_CACHE_TTL_MS,
  clamp,
  errorText,
  firstNonEmptyString,
  normalizeSettings,
} from "../model/constants.js";
import { BUILTIN_ARTWORK } from "../model/artwork-data.js";
import {
  ARTWORK_FRAME_COUNT,
  ARTWORK_FRAME_SIZE,
  createGridConfigCache,
  drawBuiltinPet,
  drawSpriteFrame,
  normalizeBuiltinAction,
  normalizeBuiltinVariant,
} from "../model/sprite-grid.js";
import { parsePendingInteraction } from "../model/approvals.js";
import {
  classifyPetSession,
  classifySessionSummary,
  normalizeListResponse,
  normalizeSessionItem,
  parseTimestampMs,
} from "../model/session.js";
import { createDecodeBudgetTracker, createSheetDecoder } from "../services/decode.js";
import { createThumbnailService } from "../services/thumbnails.js";
import { createBlobImportService } from "../services/blob.js";
import { createAnimationLoop } from "./loop.js";

export function safeSubscribe(ctx, scopeName, listener) {
  const fn = typeof ctx?.events?.on === "function"
    ? ctx.events.on.bind(ctx.events)
    : (typeof ctx?.events?.subscribe === "function" ? ctx.events.subscribe.bind(ctx.events) : null);
  if (!fn) {
    return { dispose() {}, ok: false, reason: "unsupported" };
  }
  try {
    const handle = fn(scopeName, listener);
    if (handle && typeof handle.dispose === "function") {
      return { dispose: () => handle.dispose(), ok: true, reason: "" };
    }
    if (typeof handle === "function") {
      return { dispose: handle, ok: true, reason: "" };
    }
    return { dispose() {}, ok: false, reason: "invalid_handle" };
  } catch (cause) {
    ctx.log?.("warn", `订阅 ${scopeName} 事件失败：${errorText(cause)}`);
    return { dispose() {}, ok: false, reason: "failed" };
  }
}

export function createPetRuntime(ctx) {
  let disposed = false;

  const activeTimeouts = new Set();
  const subscriptions = [];
  const registeredCommands = [];
  const panelRenderers = new Set();
  const previewCanvases = new Set();

  const viewCache = new Map();
  const activityById = new Map();
  const sessionSubscriptions = new Map();
  const sessionSignatures = new Map();
  const builtinArtwork = new Map();

  let panelHandle = null;
  let floatingHandle = null;
  let floatingSyncFn = null;
  let floatingCanvas = null;
  let floatingScheme = "light";

  let linkingVisible = false;
  let activityDebounceTimer = null;
  let pollBackoffTimer = null;
  let prioritizeSessionViews = false;
  let noticeTimer = null;
  let overrideTimer = null;
  let refreshSeq = 0;
  let latestSessions = [];
  let lastSummarySignature = "";

  let systemReducedMotion = false;
  let reducedMotion = false;
  let motionMediaQuery = null;
  let onMotionChange = null;
  let interactSeq = 0;

  let configVersion = 1;
  const gridCache = createGridConfigCache();

  const state = {
    settings: { ...DEFAULT_SETTINGS },
    motionMode: "auto",
    onboardingDismissed: false,
    showOnboardingGuide: false,
    position: { x: null, y: null, dockSide: "right" },
    activeSource: { type: "builtin", blobId: "", variant: "classic" },
    sheetConfigs: {},
    blobs: [],
    blobTotalBytes: 0,
    blobQuotaBytes: BLOB_MAX_PLUGIN_BYTES,
    blobMaxCount: BLOB_MAX_COUNT,
    loadingBlobs: false,
    importing: false,
    importReport: null,
    activeSheetError: "",
    notice: null,
    panelPreviewAction: "",
    showAllAttention: false,
    sessions: {
      approvals: [],
      errors: [],
      running: [],
      scannedCount: 0,
      lastUpdatedMs: 0,
    },
    syncHealth: {
      mode: "realtime",
      reason: "",
      backoffMs: POLL_BASE_MS,
      failures: 0,
      lastSyncAtMs: 0,
    },
    dismissedBubbleKey: "",
    tempOverride: null,
    tempBubble: null,
    dragging: false,
    snapping: false,
    facing: 1,
    patrolMode: "idle",
    patrolTargetX: null,
    patrolNextSwitchAt: Date.now() + 9000,
    calmSinceMs: Date.now(),
    animFrame: 0,
    cockpitAvailable: true,
    deleteConfirmId: "",
  };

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

  function notifyPanels() {
    if (disposed) return;
    for (const render of panelRenderers) {
      try { render(); } catch {}
    }
  }

  function notifyFloating() {
    if (disposed) return;
    try { floatingSyncFn?.(); } catch {}
  }

  function notifyAllUI() {
    notifyFloating();
    notifyPanels();
  }

  function setNotice(tone, text) {
    clearTrackedTimeout(noticeTimer);
    state.notice = text ? { tone, text } : null;
    notifyPanels();
    if (text) {
      noticeTimer = scheduleTimeout(() => {
        noticeTimer = null;
        state.notice = null;
        notifyPanels();
      }, 6000);
    }
  }

  function getPetPixelSize() {
    return PET_SIZES[state.settings.size] || PET_SIZES.md;
  }

  function getViewportSize() {
    const w = typeof window !== "undefined" && Number.isFinite(window.innerWidth) && window.innerWidth > 0
      ? window.innerWidth
      : 1280;
    const h = typeof window !== "undefined" && Number.isFinite(window.innerHeight) && window.innerHeight > 0
      ? window.innerHeight
      : 800;
    return { width: w, height: h };
  }

  function clampPosition(pos) {
    const size = getPetPixelSize();
    const vp = getViewportSize();
    const maxX = Math.max(EDGE_MARGIN, vp.width - size - EDGE_MARGIN);
    const maxY = Math.max(EDGE_MARGIN, vp.height - size - EDGE_MARGIN);
    let x = typeof pos?.x === "number" && Number.isFinite(pos.x)
      ? pos.x
      : Math.max(EDGE_MARGIN, vp.width - size - 24);
    let y = typeof pos?.y === "number" && Number.isFinite(pos.y)
      ? pos.y
      : Math.max(EDGE_MARGIN, vp.height - size - 96);

    const dockSide = pos?.dockSide === "left" || pos?.dockSide === "right" ? pos.dockSide : "free";
    if (state.settings.dockToEdge && dockSide === "left") {
      x = EDGE_MARGIN;
    } else if (state.settings.dockToEdge && dockSide === "right") {
      x = maxX;
    }
    return {
      x: clamp(Math.round(x), EDGE_MARGIN, maxX),
      y: clamp(Math.round(y), EDGE_MARGIN, maxY),
      dockSide,
    };
  }

  async function saveSettingKey(key, value) {
    if (!ctx?.storage?.set || disposed) return;
    try {
      await ctx.storage.set(key, value);
    } catch (cause) {
      ctx.log?.("warn", `保存配置 ${key} 失败：${errorText(cause)}`);
    }
  }

  async function persistPosition() {
    await saveSettingKey(STORAGE_KEYS.position, state.position);
  }

  async function persistActiveSource() {
    await saveSettingKey(STORAGE_KEYS.activeSource, state.activeSource);
  }

  async function persistSheetConfigs() {
    await saveSettingKey(STORAGE_KEYS.sheetConfigs, state.sheetConfigs);
  }

  function bumpConfigVersion(blobId = "") {
    configVersion += 1;
    gridCache.invalidate(blobId || undefined);
  }

  function setSheetConfig(blobId, config) {
    if (!blobId) return;
    state.sheetConfigs[blobId] = config;
    bumpConfigVersion(blobId);
  }

  const decodeBudget = createDecodeBudgetTracker();

  const decoder = createSheetDecoder({
    ctx,
    isDisposed: () => disposed,
    getActiveBlobId: () => (state.activeSource.type === "blob" ? state.activeSource.blobId : ""),
    budgetTracker: decodeBudget,
    onAutoGridInferred: (blobId, inferred) => {
      if (!state.sheetConfigs[blobId]) {
        setSheetConfig(blobId, inferred);
        void persistSheetConfigs();
      } else {
        bumpConfigVersion(blobId);
      }
    },
  });

  const thumbnails = createThumbnailService({
    ctx,
    isDisposed: () => disposed,
    budgetTracker: decodeBudget,
    onQueueIdleNotify: notifyPanels,
  });

  function getActiveSheetConfig(blobId) {
    if (!blobId) return null;
    const cached = decoder.getCachedSheet(blobId);
    const thumb = thumbnails.peek(blobId);
    const dims = cached
      ? { width: cached.width, height: cached.height }
      : (thumb?.origWidth ? { width: thumb.origWidth, height: thumb.origHeight } : null);
    return gridCache.resolve(
      blobId,
      configVersion,
      state.sheetConfigs[blobId],
      dims,
      corrected => {
        state.sheetConfigs[blobId] = corrected;
        configVersion += 1;
        void persistSheetConfigs();
      },
    );
  }

  function getCurrentAction() {
    if (state.dragging) return "drag";
    if (state.tempOverride && Date.now() < state.tempOverride.until) {
      return state.tempOverride.action;
    }
    if (state.tempOverride && Date.now() >= state.tempOverride.until) {
      state.tempOverride = null;
    }

    if (state.settings.linkSessions) {
      if (state.sessions.approvals.length > 0) return "approve";
      if (state.sessions.errors.length > 0) return "error";
      if (state.sessions.running.length > 0) return "work";
    }

    if (state.settings.patrolEnabled && !reducedMotion) {
      if (state.patrolMode === "walk") return "walk";
      if (state.patrolMode === "sleep") return "sleep";
    } else if (state.settings.patrolEnabled && state.patrolMode === "sleep") {
      return "sleep";
    }
    return "idle";
  }

  function getApprovalBubbleKey() {
    return `approval:${state.sessions.approvals.map(a => a.key).join(",")}`;
  }

  function getErrorBubbleKey() {
    return `error:${state.sessions.errors.map(e => e.sessionId).join(",")}`;
  }

  function getCurrentBubble() {
    if (state.dragging) return null;
    const now = Date.now();
    if (state.tempBubble && now >= state.tempBubble.until) {
      state.tempBubble = null;
    }

    if (state.settings.linkSessions && state.sessions.approvals.length > 0) {
      const first = state.sessions.approvals[0];
      const count = state.sessions.approvals.length;
      const key = getApprovalBubbleKey();
      if (state.dismissedBubbleKey !== key) {
        return {
          tone: "approve",
          text: count === 1 ? "1 个待审批 · 点击前往" : `${count} 个待审批 · 点击前往`,
          title: `${first.sessionTitle} · ${first.toolName}`,
          sessionId: first.sessionId,
          dismissible: true,
          key,
        };
      }
    }

    if (state.tempBubble && now < state.tempBubble.until) {
      return {
        tone: state.tempBubble.tone || "neutral",
        text: state.tempBubble.text,
        sessionId: "",
        dismissible: false,
        key: "temp",
      };
    }

    if (!state.settings.linkSessions) return null;

    if (state.sessions.errors.length > 0) {
      const first = state.sessions.errors[0];
      const count = state.sessions.errors.length;
      const key = getErrorBubbleKey();
      if (state.dismissedBubbleKey === key) return null;
      return {
        tone: "error",
        text: count === 1 ? "1 个会话异常 · 点击查看" : `${count} 个会话异常 · 点击查看`,
        title: `${first.sessionTitle} · ${first.reason}`,
        sessionId: first.sessionId,
        dismissible: true,
        key,
      };
    }

    return null;
  }

  function getFloatingDisplayAction() {
    const live = getCurrentAction();
    if (state.dragging || live === "approve" || live === "error") return live;
    if (state.tempOverride && Date.now() < state.tempOverride.until) return live;
    if (state.panelPreviewAction) return state.panelPreviewAction;
    return live;
  }

  function resolveAnimationFps(action) {
    if (state.activeSource.type === "blob" && state.activeSource.blobId) {
      return clamp(getActiveSheetConfig(state.activeSource.blobId)?.fps || 8, 1, 24);
    }
    const kind = normalizeBuiltinAction(action, state.facing).kind;
    if (kind === "run" || kind === "jump" || kind === "happy" || kind === "wave") return 7;
    if (kind === "approve" || kind === "error" || kind === "work" || kind === "review" || kind === "look") return 5;
    if (kind === "sleep") return 2;
    return 3;
  }

  function hasVisibleSurface() {
    if (globalThis.document?.visibilityState === "hidden") return false;
    return Boolean(
      (state.settings.visible && floatingCanvas?.isConnected)
      || [...previewCanvases].some(item => item.visible && item.canvas.isConnected),
    );
  }

  function needsWalkRaf() {
    return Boolean(
      state.settings.visible
      && floatingCanvas?.isConnected
      && state.settings.patrolEnabled
      && !reducedMotion
      && !state.dragging
      && state.patrolMode === "walk"
      && typeof state.patrolTargetX === "number",
    );
  }

  function canPatrolWake() {
    return Boolean(
      state.settings.visible
      && floatingCanvas?.isConnected
      && state.settings.patrolEnabled
      && !state.dragging,
    );
  }

  function stepPatrol(now, dtSec) {
    if (reducedMotion || state.dragging || !state.settings.visible || !state.settings.patrolEnabled) {
      if (state.patrolMode === "walk") state.patrolMode = "idle";
      return false;
    }
    if (state.settings.linkSessions && (
      state.sessions.approvals.length > 0
      || state.sessions.errors.length > 0
      || state.sessions.running.length > 0
    )) {
      state.patrolMode = "idle";
      return false;
    }
    if (state.tempOverride && now < state.tempOverride.until) return false;

    const size = getPetPixelSize();
    const vp = getViewportSize();
    const maxX = Math.max(EDGE_MARGIN, vp.width - size - EDGE_MARGIN);

    if (now >= state.patrolNextSwitchAt) {
      const calmAge = now - state.calmSinceMs;
      if (state.patrolMode === "walk") {
        state.patrolMode = "idle";
        state.patrolTargetX = null;
        state.patrolNextSwitchAt = now + 7000 + Math.floor(Math.random() * 6000);
        if (state.settings.dockToEdge && state.position.dockSide !== "free") {
          state.position = clampPosition(state.position);
          return true;
        }
      } else if (calmAge > 45000 && state.patrolMode !== "sleep" && Math.random() < 0.45) {
        state.patrolMode = "sleep";
        state.patrolNextSwitchAt = now + 14000 + Math.floor(Math.random() * 8000);
      } else if (state.patrolMode === "sleep") {
        state.patrolMode = "idle";
        state.patrolNextSwitchAt = now + 6000;
      } else {
        const span = state.settings.dockToEdge ? 42 : 96;
        let anchorX = state.position.x;
        if (state.settings.dockToEdge && state.position.dockSide === "right") {
          anchorX = maxX;
          state.patrolTargetX = state.position.x > maxX - 10 ? Math.max(EDGE_MARGIN, maxX - span) : maxX;
        } else if (state.settings.dockToEdge && state.position.dockSide === "left") {
          anchorX = EDGE_MARGIN;
          state.patrolTargetX = state.position.x < EDGE_MARGIN + 10 ? Math.min(maxX, EDGE_MARGIN + span) : EDGE_MARGIN;
        } else {
          const delta = (Math.random() < 0.5 ? -1 : 1) * (36 + Math.random() * span);
          state.patrolTargetX = clamp(Math.round(anchorX + delta), EDGE_MARGIN, maxX);
        }
        if (Math.abs(state.patrolTargetX - state.position.x) >= 12) {
          state.patrolMode = "walk";
          state.facing = state.patrolTargetX < state.position.x ? -1 : 1;
          state.patrolNextSwitchAt = now + 4500;
        } else {
          state.patrolNextSwitchAt = now + 6000;
        }
      }
    }

    if (state.patrolMode === "walk" && typeof state.patrolTargetX === "number") {
      const diff = state.patrolTargetX - state.position.x;
      if (Math.abs(diff) <= 1.5) {
        state.position.x = Math.round(state.patrolTargetX);
        state.patrolMode = "idle";
        state.patrolTargetX = null;
        state.patrolNextSwitchAt = now + 7000 + Math.floor(Math.random() * 5000);
        return true;
      }
      const speed = 26;
      const step = Math.sign(diff) * Math.min(Math.abs(diff), speed * dtSec);
      state.position.x = clamp(state.position.x + step, EDGE_MARGIN, maxX);
      state.facing = diff < 0 ? -1 : 1;
      return true;
    }

    return false;
  }

  function getBuiltinArtwork(variant) {
    if (typeof Image === "undefined") return null;
    const id = normalizeBuiltinVariant(variant);
    const cached = builtinArtwork.get(id);
    if (cached) return cached;
    const art = { image: null, ready: null };
    builtinArtwork.set(id, art);
    const image = new Image();
    image.src = `data:image/webp;base64,${BUILTIN_ARTWORK[id]}`;
    art.ready = (typeof image.decode === "function" ? image.decode() : Promise.resolve()).then(() => {
      if (disposed || image.naturalWidth !== ARTWORK_FRAME_SIZE * ARTWORK_FRAME_COUNT || image.naturalHeight !== ARTWORK_FRAME_SIZE) return;
      art.image = image;
      if (state.activeSource.type === "builtin" && normalizeBuiltinVariant(state.activeSource.variant) === id) {
        renderAllCanvases();
      }
    }, () => {});
    return art;
  }

  function drawPetOnCanvas(canvas, cssSize, action, scheme) {
    if (!canvas || !canvas.isConnected) return;
    const dpr = Math.max(1, Math.min(2, typeof window !== "undefined" ? (window.devicePixelRatio || 1) : 1));
    const targetW = Math.round(cssSize * dpr);
    const targetH = Math.round(cssSize * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      canvas.style.width = `${cssSize}px`;
      canvas.style.height = `${cssSize}px`;
    }
    const ctx2d = canvas.getContext("2d");
    if (!ctx2d) return;

    if (state.activeSource.type === "blob" && state.activeSource.blobId) {
      // P2-03 & P2-04: O(1) cached sheet & grid lookup without mutating LRU every frame; re-decode on demand if evicted.
      const sheet = decoder.getCachedSheet(state.activeSource.blobId);
      if (sheet?.canvas) {
        const cfg = getActiveSheetConfig(state.activeSource.blobId);
        drawSpriteFrame(ctx2d, targetW, targetH, sheet.canvas, {
          action,
          frame: state.animFrame,
          facing: state.facing,
          config: cfg,
          reducedMotion,
          trimFrames: sheet.trimFrames || 0,
        });
        return;
      }
      if (!state.activeSheetError && hasVisibleSurface()) {
        void ensureActiveSheetLoaded();
      }
    }

    drawBuiltinPet(ctx2d, targetW, targetH, {
      action,
      frame: state.animFrame,
      facing: state.facing,
      reducedMotion,
      scheme,
      variant: state.activeSource.variant,
      artwork: getBuiltinArtwork(state.activeSource.variant)?.image,
    });
  }

  function renderAllCanvases() {
    if (disposed) return;
    const floatingAction = getFloatingDisplayAction();
    const previewAction = state.panelPreviewAction || getCurrentAction();
    if (floatingCanvas && state.settings.visible) {
      drawPetOnCanvas(floatingCanvas, getPetPixelSize(), floatingAction, floatingScheme);
    }
    for (const item of previewCanvases) {
      if (!item.canvas.isConnected) continue;
      drawPetOnCanvas(item.canvas, item.size, previewAction, item.getScheme());
    }
  }

  const loop = createAnimationLoop({
    isDisposed: () => disposed,
    hasVisibleSurface,
    isReducedMotion: () => reducedMotion,
    needsWalkRaf,
    canPatrolWake,
    getDisplayAction: () => state.panelPreviewAction || getFloatingDisplayAction(),
    resolveFps: resolveAnimationFps,
    getPatrolNextSwitchAt: () => state.patrolNextSwitchAt,
    stepPatrol,
    advanceFrame: () => {
      state.animFrame = (state.animFrame + 1) % 1024;
    },
    onPatrolMoved: notifyFloating,
    renderAllCanvases,
    scheduleTimeout,
    clearTrackedTimeout,
  });

  function syncAnimationLoop(opts) {
    loop.sync(opts);
  }

  function triggerTempAction(action, bubbleText = "", durationMs = 2000) {
    clearTrackedTimeout(overrideTimer);
    const until = Date.now() + durationMs;
    state.tempOverride = { action, until };
    if (bubbleText) {
      state.tempBubble = { text: bubbleText, tone: "neutral", until };
    }
    state.animFrame = 0;
    notifyAllUI();
    renderAllCanvases();
    overrideTimer = scheduleTimeout(() => {
      overrideTimer = null;
      if (state.tempOverride && Date.now() >= state.tempOverride.until) {
        state.tempOverride = null;
      }
      if (state.tempBubble && Date.now() >= state.tempBubble.until) {
        state.tempBubble = null;
      }
      notifyFloating();
      renderAllCanvases();
      syncAnimationLoop();
    }, durationMs + 40);
    syncAnimationLoop();
  }

  function buildTaskStatusFeedback() {
    if (!state.settings.linkSessions) {
      return { kind: "disabled", action: "wave", text: "未开启任务联动", durationMs: 2000 };
    }
    if (state.sessions.approvals.length > 0) {
      return { kind: "approve", action: "approve", text: "", durationMs: 1800, restoreKey: getApprovalBubbleKey() };
    }
    if (state.sessions.errors.length > 0) {
      return { kind: "error", action: "error", text: "", durationMs: 1800, restoreKey: getErrorBubbleKey() };
    }
    if (state.sessions.running.length > 0) {
      const count = state.sessions.running.length;
      return {
        kind: "busy",
        action: "review",
        text: `上次查看时有 ${count} 个任务运行中`,
        durationMs: 2200,
      };
    }
    if (!state.sessions.lastUpdatedMs) {
      return { kind: "empty", action: "wave", text: "尚无任务数据", durationMs: 2000 };
    }
    return { kind: "idle", action: "wave", text: "上次查看时没有运行中的任务", durationMs: 2000 };
  }

  function inspectTaskStatus() {
    if (disposed || state.dragging) return null;
    const feedback = buildTaskStatusFeedback();
    if (state.patrolMode === "walk") {
      state.patrolMode = "idle";
      state.patrolTargetX = null;
    }
    if (feedback.restoreKey) {
      if (state.dismissedBubbleKey === feedback.restoreKey) {
        state.dismissedBubbleKey = "";
      }
      state.tempBubble = null;
      triggerTempAction(feedback.action, "", feedback.durationMs);
      return feedback;
    }
    triggerTempAction(feedback.action, feedback.text, feedback.durationMs);
    return feedback;
  }

  function triggerPlayfulInteraction(doubleClick = false) {
    const cycle = [
      { action: "happy", phrases: ["摸摸头～状态满格！", "干得漂亮，继续加油！"] },
      { action: "wave", phrases: ["嗨～我在角落陪你写代码！", "随时叫我，一直在～"] },
      { action: "jump", phrases: ["跳一个给你打气！", "活力满满，冲鸭～"] },
      { action: "celebrate", phrases: ["今天节奏超棒！", "需要我帮你盯待审批吗？"] },
    ];
    const picked = doubleClick ? cycle[3] : cycle[interactSeq++ % cycle.length];
    const msg = state.sessions.running.length > 0
      ? `${state.sessions.running.length} 个对话正在专注推进～`
      : picked.phrases[Math.floor(Math.random() * picked.phrases.length)];
    triggerTempAction(picked.action, msg, doubleClick ? 2400 : 1900);
  }

  function selectBuiltinPet(variant) {
    state.activeSource = { type: "builtin", blobId: "", variant: normalizeBuiltinVariant(variant) };
    state.activeSheetError = "";
    state.panelPreviewAction = "";
    void persistActiveSource();
    notifyAllUI();
    renderAllCanvases();
  }

  function selectBlobPet(blobId) {
    if (!blobId) return;
    state.activeSource = { type: "blob", blobId };
    state.activeSheetError = "";
    decoder.touchDecodedSheet(blobId);
    void persistActiveSource();
    void ensureActiveSheetLoaded();
    notifyAllUI();
    renderAllCanvases();
  }

  function dismissOnboarding(dismissed = true) {
    state.onboardingDismissed = Boolean(dismissed);
    state.showOnboardingGuide = !state.onboardingDismissed;
    void saveSettingKey(STORAGE_KEYS.onboardingDismissed, state.onboardingDismissed);
    notifyPanels();
  }

  function toggleOnboardingGuide() {
    state.showOnboardingGuide = !state.showOnboardingGuide;
    notifyPanels();
  }

  function syncReducedMotionFlag() {
    if (state.motionMode === "smooth") reducedMotion = false;
    else if (state.motionMode === "reduced") reducedMotion = true;
    else reducedMotion = systemReducedMotion;
  }

  async function toggleMotionMode() {
    const nextMode = reducedMotion ? "smooth" : "reduced";
    state.motionMode = nextMode;
    syncReducedMotionFlag();
    if (reducedMotion && state.patrolMode === "walk") {
      state.patrolMode = "idle";
    }
    await saveSettingKey(STORAGE_KEYS.motionMode, nextMode);
    if (disposed) return;
    notifyAllUI();
    syncAnimationLoop();
  }

  async function loadPersistedState() {
    if (!ctx?.storage?.get) return;
    const keys = [
      STORAGE_KEYS.visible,
      STORAGE_KEYS.size,
      STORAGE_KEYS.dockToEdge,
      STORAGE_KEYS.linkSessions,
      STORAGE_KEYS.patrolEnabled,
      STORAGE_KEYS.position,
      STORAGE_KEYS.activeSource,
      STORAGE_KEYS.sheetConfigs,
      STORAGE_KEYS.motionMode,
      STORAGE_KEYS.onboardingDismissed,
    ];
    const results = await Promise.all(
      keys.map(k => ctx.storage.get(k).catch(() => undefined)),
    );
    if (disposed) return;

    state.settings = normalizeSettings({
      visible: results[0],
      size: results[1],
      dockToEdge: results[2],
      linkSessions: results[3],
      patrolEnabled: results[4],
    });
    state.position = results[5] && typeof results[5] === "object"
      ? clampPosition(results[5])
      : clampPosition({});
    if (results[6] && typeof results[6] === "object" && results[6].type === "blob" && typeof results[6].blobId === "string" && results[6].blobId) {
      state.activeSource = { type: "blob", blobId: results[6].blobId };
    } else {
      state.activeSource = { type: "builtin", blobId: "", variant: normalizeBuiltinVariant(results[6]?.variant) };
    }
    if (results[7] && typeof results[7] === "object" && !Array.isArray(results[7])) {
      state.sheetConfigs = { ...results[7] };
      bumpConfigVersion();
    }
    if (results[8] === "smooth" || results[8] === "reduced" || results[8] === "auto") {
      state.motionMode = results[8];
    }
    state.onboardingDismissed = Boolean(results[9]);
    state.showOnboardingGuide = !state.onboardingDismissed;
    syncReducedMotionFlag();
  }

  async function ensureActiveSheetLoaded({ fallbackSource = null } = {}) {
    if (state.activeSource.type !== "blob" || !state.activeSource.blobId) {
      state.activeSheetError = "";
      return true;
    }
    const blobId = state.activeSource.blobId;
    try {
      const entry = await decoder.decodeImageBlobToCanvas(blobId);
      if (disposed) return false;
      if (!entry) throw new Error("无法加载精灵图集");
      state.activeSheetError = "";
      notifyAllUI();
      renderAllCanvases();
      return true;
    } catch (cause) {
      if (disposed) return false;
      state.activeSheetError = errorText(cause);
      ctx.log?.("warn", `加载图集 ${blobId} 失败，回退内置小宠：${state.activeSheetError}`);
      if (state.activeSource.blobId === blobId) {
        state.activeSource = fallbackSource || { type: "builtin", blobId: "", variant: "classic" };
        void persistActiveSource();
      }
      notifyAllUI();
      renderAllCanvases();
      return false;
    }
  }

  async function refreshBlobList() {
    if (disposed || !ctx?.storage?.blobs?.list) return;
    state.loadingBlobs = true;
    notifyPanels();
    try {
      const result = await ctx.storage.blobs.list("");
      if (disposed) return;
      state.blobs = Array.isArray(result?.items) ? result.items : [];
      state.blobTotalBytes = Number(result?.totalBytes) || 0;
      state.blobQuotaBytes = Number(result?.quotaBytes) || BLOB_MAX_PLUGIN_BYTES;
      state.blobMaxCount = Number(result?.maxCount) || BLOB_MAX_COUNT;

      const blobIdSet = new Set(state.blobs.map(b => b.id));
      if (state.activeSource.type === "blob" && state.activeSource.blobId && !blobIdSet.has(state.activeSource.blobId)) {
        state.activeSource = { type: "builtin", blobId: "", variant: "classic" };
        state.activeSheetError = "";
        void persistActiveSource();
      }
      let prunedConfig = false;
      for (const cfgId of Object.keys(state.sheetConfigs)) {
        if (!blobIdSet.has(cfgId)) {
          delete state.sheetConfigs[cfgId];
          decoder.deleteSheet(cfgId);
          thumbnails.releaseThumbnail(cfgId);
          thumbnails.clearFailure(cfgId);
          prunedConfig = true;
        }
      }
      if (prunedConfig) {
        bumpConfigVersion();
        void persistSheetConfigs();
      }
    } catch (cause) {
      if (!disposed) {
        setNotice("error", `读取图集列表失败：${errorText(cause)}`);
      }
    } finally {
      if (!disposed) {
        state.loadingBlobs = false;
        notifyPanels();
      }
    }

    if (!disposed && state.activeSource.type === "blob" && state.activeSource.blobId && hasVisibleSurface()) {
      void ensureActiveSheetLoaded();
    }
  }

  async function deleteBlobItem(blobId) {
    if (!blobId || disposed || !ctx?.storage?.blobs?.delete) return;
    try {
      await ctx.storage.blobs.delete(blobId);
      if (disposed) return;
      decoder.deleteSheet(blobId);
      thumbnails.releaseThumbnail(blobId);
      thumbnails.clearFailure(blobId);
      delete state.sheetConfigs[blobId];
      bumpConfigVersion(blobId);
      state.deleteConfirmId = "";
      if (state.activeSource.type === "blob" && state.activeSource.blobId === blobId) {
        state.activeSource = { type: "builtin", blobId: "", variant: "classic" };
        state.activeSheetError = "";
        await persistActiveSource();
      }
      await persistSheetConfigs();
      await refreshBlobList();
      setNotice("success", "已删除图集并释放存储配额。");
      notifyAllUI();
      renderAllCanvases();
    } catch (cause) {
      if (!disposed) {
        setNotice("error", `删除图集失败：${errorText(cause)}`);
      }
    }
  }

  const blobImport = createBlobImportService({
    ctx,
    state,
    isDisposed: () => disposed,
    decoder,
    getActiveSheetConfig,
    setSheetConfig,
    persistSheetConfigs,
    persistActiveSource,
    refreshBlobList,
    ensureActiveSheetLoaded,
    setNotice,
    triggerTempAction,
    notifyPanels,
    notifyAllUI,
  });

  async function openSessionById(sessionId) {
    if (!sessionId || disposed) return;
    try {
      if (typeof ctx?.sessions?.open === "function") {
        try {
          await ctx.sessions.open(sessionId);
          return;
        } catch (cause) {
          if (cause?.code !== "PLUGIN_SESSION_UNAVAILABLE") throw cause;
        }
      }
      if (typeof ctx?.core?.request === "function") {
        await ctx.core.request("sessions.open", { id: sessionId });
      }
    } catch (cause) {
      setNotice("error", `跳转会话失败：${errorText(cause)}`);
    }
  }

  async function openCockpit() {
    if (disposed || !ctx?.commands?.invoke) {
      setNotice("error", "当前环境不支持调用跨插件命令。");
      return;
    }
    try {
      await ctx.commands.invoke(COCKPIT_COMMAND_OPEN);
    } catch (cause) {
      state.cockpitAvailable = false;
      setNotice("error", `未检测到已启用的「任务总览」插件（${errorText(cause)}）`);
      notifyPanels();
    }
  }

  function canLinkSessions() {
    return !disposed && Boolean(
      state.settings.linkSessions
      && state.settings.visible
      && floatingCanvas?.isConnected
      && floatingCanvas.ownerDocument.visibilityState !== "hidden",
    );
  }

  function stopPollingBackoff() {
    clearTrackedTimeout(pollBackoffTimer);
    pollBackoffTimer = null;
  }

  function schedulePollingBackoff(delayMs = state.syncHealth.backoffMs) {
    stopPollingBackoff();
    if (!canLinkSessions() || state.syncHealth.mode !== "polling") return;
    const wait = clamp(Number(delayMs) || POLL_BASE_MS, POLL_BASE_MS, POLL_MAX_MS);
    state.syncHealth.backoffMs = wait;
    pollBackoffTimer = scheduleTimeout(async () => {
      pollBackoffTimer = null;
      if (!canLinkSessions() || state.syncHealth.mode !== "polling") return;
      // Retry realtime subscriptions opportunistically while polling.
      retryFailedSubscriptions();
      if (state.syncHealth.mode !== "polling") return;
      const beforeSig = lastSummarySignature;
      const ok = await refreshSessionStatus({ forceViews: false });
      if (disposed || !canLinkSessions() || state.syncHealth.mode !== "polling") return;
      const changed = lastSummarySignature !== beforeSig;
      if (!ok) {
        state.syncHealth.failures += 1;
        state.syncHealth.backoffMs = Math.min(POLL_MAX_MS, Math.round(state.syncHealth.backoffMs * 2));
      } else if (changed) {
        state.syncHealth.failures = 0;
        state.syncHealth.backoffMs = POLL_BASE_MS;
      } else {
        state.syncHealth.failures = 0;
        state.syncHealth.backoffMs = Math.min(POLL_MAX_MS, Math.round(state.syncHealth.backoffMs * 2));
      }
      notifyAllUI();
      schedulePollingBackoff(state.syncHealth.backoffMs);
    }, wait);
  }

  function updateSyncHealth(mode, reason = "") {
    const prevMode = state.syncHealth.mode;
    const prevReason = state.syncHealth.reason;
    state.syncHealth.mode = mode;
    state.syncHealth.reason = reason;
    if (mode === "polling") {
      if (prevMode !== "polling") {
        state.syncHealth.backoffMs = POLL_BASE_MS;
      }
      if (!pollBackoffTimer) {
        schedulePollingBackoff(state.syncHealth.backoffMs);
      }
    } else {
      stopPollingBackoff();
      state.syncHealth.backoffMs = POLL_BASE_MS;
      state.syncHealth.failures = 0;
    }
    if (prevMode !== mode || prevReason !== reason) {
      notifyAllUI();
    }
  }

  function getDesiredSessionIds() {
    const desired = new Set();
    if (!canLinkSessions()) return desired;
    const activeId = ctx.activeSessionId?.();
    if (activeId) desired.add(activeId);
    const sessions = latestSessions.map(normalizeSessionItem).filter(session => session && !session.archived);
    sessions.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    for (const session of sessions.slice(0, MAX_VIEW_CANDIDATES)) desired.add(session.id);
    return desired;
  }

  function retryFailedSubscriptions() {
    for (const [id, entry] of Array.from(sessionSubscriptions.entries())) {
      if (entry.ok) continue;
      entry.dispose?.();
      sessionSubscriptions.delete(id);
    }
    syncSessionSubscriptions();
  }

  function syncSessionSubscriptions() {
    const desired = getDesiredSessionIds();
    for (const [id, sub] of sessionSubscriptions) {
      if (desired.has(id)) continue;
      sub.dispose?.();
      sessionSubscriptions.delete(id);
      sessionSignatures.delete(id);
    }

    const hasEventApi = typeof ctx?.events?.on === "function" || typeof ctx?.events?.subscribe === "function";
    let anyFailed = false;
    let failureReason = "";

    for (const id of desired) {
      let sub = sessionSubscriptions.get(id);
      if (!sub) {
        sub = safeSubscribe(ctx, `session:${id}`, event => {
          if (firstNonEmptyString(event?.session?.id, event?.session_id, event?.sessionId) === id) handleActivityEvent(event);
        });
        sessionSubscriptions.set(id, sub);
      }
      if (!sub.ok) {
        anyFailed = true;
        failureReason = sub.reason || "failed";
      }
    }

    if (!canLinkSessions()) {
      updateSyncHealth("off", "");
      return;
    }

    // P2-02: Enter low-frequency backoff polling when event subscription is unavailable or failed.
    if (!hasEventApi) {
      updateSyncHealth("polling", "宿主未提供实时事件订阅");
    } else if (anyFailed) {
      updateSyncHealth("polling", failureReason === "failed" ? "实时事件订阅失败" : "实时事件通道不可用");
    } else {
      updateSyncHealth("realtime", "");
    }
  }

  function shouldFetchSessionView(session, nowMs) {
    if (session.archived) return false;
    const hint = activityById.get(session.id);
    const result = classifyPetSession(session, null, hint);
    if (result.approvals?.length || result.phase !== "idle") return true;
    if (hint && nowMs - hint.lastActivityMs < 5 * 60 * 1000) return true;
    const activeId = typeof ctx?.activeSessionId === "function" ? ctx.activeSessionId() : "";
    if (activeId && session.id === activeId) return true;
    return false;
  }

  async function refreshSessionStatus({ forceViews = false } = {}) {
    if (disposed || !state.settings.linkSessions || !ctx?.core?.request) return false;
    syncSessionSubscriptions();
    const seq = ++refreshSeq;

    let rawSessions = [];
    try {
      const resp = await ctx.core.request("sessions.list", {});
      if (disposed || seq !== refreshSeq) return false;
      rawSessions = normalizeListResponse(resp);
    } catch {
      return false;
    }

    // A realtime update can arrive during either await, even within the same millisecond.
    // Keep only those newer rows and let the rest of this list refresh normally.
    const updatedDuringRead = id => activityById.get(id)?.eventSeq === seq;
    const newer = latestSessions.filter(row => updatedDuringRead(normalizeSessionItem(row)?.id));
    if (newer.length) {
      const keep = new Set(newer.map(row => normalizeSessionItem(row).id));
      rawSessions = [...rawSessions.filter(row => !keep.has(normalizeSessionItem(row)?.id)), ...newer];
    }
    const nowMs = Date.now();
    latestSessions = rawSessions;
    const normalized = rawSessions.map(normalizeSessionItem).filter(Boolean);
    const liveIds = new Set(normalized.map(s => s.id));
    syncSessionSubscriptions();
    for (const id of viewCache.keys()) {
      if (!liveIds.has(id)) viewCache.delete(id);
    }
    for (const id of activityById.keys()) {
      if (!liveIds.has(id)) activityById.delete(id);
    }
    for (const id of sessionSignatures.keys()) {
      if (!updatedDuringRead(id)) sessionSignatures.delete(id);
    }

    const refreshable = normalized.filter(session => !updatedDuringRead(session.id));
    const forced = forceViews ? refreshable.filter(session => {
      const view = viewCache.get(session.id)?.view;
      if (!view || session.archived) return false;
      const cachedSession = normalizeSessionItem({ ...view.session, id: session.id });
      const result = classifyPetSession(cachedSession, view);
      return Array.isArray(view.approvals) && view.approvals.some(approval => approval?.id)
        || result.approvals?.length || result.phase === "running" || result.phase === "background";
    }) : [];
    const forcedIds = new Set(forced.map(session => session.id));

    for (const session of refreshable) {
      if (!session.pendingCleared) continue;
      const hint = activityById.get(session.id);
      if (!hint?.pending?.size) continue;
      // Only clear pending entries not strictly newer than this snapshot (legacy zero-timestamp snapshots clear all).
      if (session.updatedAtMs === 0) {
        hint.pending.clear();
      } else {
        for (const [pid, info] of Array.from(hint.pending.entries())) {
          const obs = Number(info?.observedAtMs) || 0;
          if (obs === 0 || session.updatedAtMs >= obs) {
            hint.pending.delete(pid);
          }
        }
      }
    }

    const candidates = [
      ...forced,
      ...refreshable
        .filter(session => !forcedIds.has(session.id) && shouldFetchSessionView(session, nowMs))
        .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
        .slice(0, Math.max(0, MAX_VIEW_CANDIDATES - forced.length)),
    ];

    await Promise.all(
      candidates.map(async session => {
        const cached = viewCache.get(session.id);
        const hint = activityById.get(session.id);
        const hasFreshEvent = Boolean(hint && cached && hint.lastActivityMs > cached.fetchedAt);
        if (
          !forceViews
          && cached
          && !hasFreshEvent
          && cached.updatedAtMs === session.updatedAtMs
          && nowMs - cached.fetchedAt < VIEW_CACHE_TTL_MS
        ) {
          return;
        }
        try {
          const view = await ctx.core.request("sessions.view", { id: session.id });
          if (disposed || seq !== refreshSeq || updatedDuringRead(session.id)) return;
          if (view?.session?.id !== session.id) return;
          viewCache.set(session.id, {
            view,
            fetchedAt: Date.now(),
            updatedAtMs: session.updatedAtMs,
          });
        } catch {
          // graceful fallback to list metadata
        }
      }),
    );

    if (disposed || seq !== refreshSeq) return false;
    state.syncHealth.lastSyncAtMs = Date.now();
    updateSummary();
    return true;
  }

  function updateSummary(endedSessionId = "") {
    const viewsById = new Map();
    for (const [sid, item] of viewCache.entries()) {
      if (item?.view) viewsById.set(sid, item.view);
    }

    const prevApprovals = state.sessions.approvals;
    const next = classifySessionSummary({ rawSessions: latestSessions, viewsById, activityById });
    state.sessions = {
      ...next,
      lastUpdatedMs: Date.now(),
    };
    lastSummarySignature = JSON.stringify([
      next.approvals.map(a => a.key),
      next.errors.map(e => [e.sessionId, e.reason]),
      next.running.map(r => r.sessionId),
    ]);

    if (next.approvals.length === 0 && next.errors.length === 0 && next.running.length === 0) {
      if (prevApprovals.length) state.dismissedBubbleKey = "";
      if (endedSessionId && prevApprovals.some(item => item.sessionId === endedSessionId)) {
        triggerTempAction("celebrate", "待审批已处理！", 1800);
      }
    } else {
      state.calmSinceMs = Date.now();
      state.patrolMode = "idle";
    }

    notifyAllUI();
    renderAllCanvases();
    // P2-03: Idempotent sync — keeps running loop intact instead of tearing it down on every status event.
    syncAnimationLoop();
  }

  function sessionActivityHint(sessionId, now) {
    if (!activityById.has(sessionId)) {
      activityById.set(sessionId, {
        lastActivityMs: now,
        lastError: "",
        pending: new Map(),
        endedInteractions: new Map(),
        endedAllAtMs: 0,
        lastEndedAtMs: 0,
      });
    }
    const hint = activityById.get(sessionId);
    hint.lastActivityMs = now;
    hint.eventSeq = refreshSeq;
    return hint;
  }

  function endSessionInteractions(sessionId, hint, interactionId, now = Date.now()) {
    hint.lastEndedAtMs = now;
    if (interactionId) {
      hint.endedInteractions.set(interactionId, now);
      hint.pending.delete(interactionId);
    } else {
      hint.endedAllAtMs = now;
      const approvals = viewCache.get(sessionId)?.view?.approvals;
      for (const approval of Array.isArray(approvals) ? approvals : []) {
        if (approval?.id) hint.endedInteractions.set(approval.id, now);
      }
      for (const id of hint.pending.keys()) hint.endedInteractions.set(id, now);
      hint.pending.clear();
    }
    viewCache.delete(sessionId);
  }

  function finishSessionTurn(sessionId, hint, now, reason) {
    endSessionInteractions(sessionId, hint, "", now);
    hint.turnEndedMs = now;
    hint.lastError = reason;
  }

  function scheduleSessionRefresh(forceViews = false) {
    if (!canLinkSessions()) return;
    prioritizeSessionViews ||= forceViews;
    if (activityDebounceTimer != null) return;
    activityDebounceTimer = scheduleTimeout(() => {
      activityDebounceTimer = null;
      const force = prioritizeSessionViews;
      prioritizeSessionViews = false;
      if (canLinkSessions()) void refreshSessionStatus({ forceViews: force });
    }, 300);
  }

  function handleActivityEvent(event) {
    if (!canLinkSessions() || !event || typeof event !== "object") return;
    const now = Date.now();
    if (event.session?.id) {
      const session = { ...event.session, phase: firstNonEmptyString(event.session.phase, event.phase) };
      const sid = session.id;
      const latestTurn = Array.isArray(event.turns) ? event.turns.at(-1) : null;
      const turnStartedMs = parseTimestampMs(latestTurn?.started_at ?? latestTurn?.startedAt);
      const turnEndedMs = parseTimestampMs(latestTurn?.ended_at ?? latestTurn?.endedAt);
      const signature = JSON.stringify([
        sid, session.title, session.phase, session.status, session.activity, session.busy, session.main_turn_active,
        session.pending_interaction, session.last_turn_reason, event.turnsError, turnStartedMs, turnEndedMs,
        Array.isArray(event.approvals) ? event.approvals.map(item => [item?.id, item?.toolName]) : null,
      ]);
      if (signature === sessionSignatures.get(sid)) return;
      sessionSignatures.set(sid, signature);

      const hint = sessionActivityHint(sid, now);
      const previous = latestSessions.find(item => item.id === sid);
      const oldView = viewCache.get(sid)?.view;
      const current = normalizeSessionItem(session);
      const turnsError = firstNonEmptyString(event.turnsError);
      const newError = turnsError && turnsError !== hint.viewError;
      const explicitIdle = !current.busy && !current.mainTurnActive && (current.activity === "idle" || current.status === "idle");
      const stopped = explicitIdle && !current.hasPendingInteraction && !event.approvals?.length
        && (turnEndedMs > (hint.turnEndedMs || 0) || previous?.busy || previous?.main_turn_active);
      if (current.mainTurnActive && turnStartedMs > (hint.turnStartedMs || 0) && turnStartedMs > (hint.turnEndedMs || 0)) {
        hint.turnStartedMs = turnStartedMs;
        hint.turnEndedMs = 0;
        hint.lastError = "";
        hint.ignoredTurnsError = hint.viewError;
        hint.endedInteractions.clear();
        hint.endedAllAtMs = 0;
        hint.lastEndedAtMs = 0;
      }
      hint.viewError = turnsError;
      if (stopped || newError) {
        finishSessionTurn(sid, hint, now, firstNonEmptyString(turnsError, latestTurn?.error?.message, latestTurn?.error?.code));
        scheduleSessionRefresh();
      } else if (current.pendingCleared && (oldView?.approvals?.length || hint.pending.size)) {
        endSessionInteractions(sid, hint, "", now);
        scheduleSessionRefresh();
      } else {
        if (Array.isArray(event.approvals)) hint.pending.clear();
        viewCache.set(sid, { view: event, fetchedAt: now, updatedAtMs: current.updatedAtMs });
      }
      latestSessions = [...latestSessions.filter(item => item.id !== sid), session];
      updateSummary();
      return;
    }

    const sessionId = firstNonEmptyString(event.session_id, event.sessionId);
    const type = firstNonEmptyString(event.type);
    const payload = event.payload && typeof event.payload === "object" ? event.payload : {};
    if (!sessionId || !["turn.started", "turn.ended", "turns.failed", "interaction.pending", "interaction.ended"].includes(type)) return;

    const hint = sessionActivityHint(sessionId, now);
    sessionSignatures.delete(sessionId);
    if (type === "turn.started") {
      hint.turnStartedMs = now;
      hint.turnEndedMs = 0;
      hint.lastError = "";
      hint.ignoredTurnsError = hint.viewError;
      hint.endedInteractions.clear();
      hint.endedAllAtMs = 0;
      hint.lastEndedAtMs = 0;
    } else if (type === "turn.ended" || type === "turns.failed") {
      const reason = type === "turns.failed"
        ? (payload.code ? `回合异常（${payload.code}）` : "回合异常中断")
        : (payload.state === "failed" ? (payload.errorCode ? `回合失败（${payload.errorCode}）` : "回合执行失败") : "");
      finishSessionTurn(sessionId, hint, now, reason);
      updateSummary();
    } else if (type === "interaction.pending" && payload.interactionId) {
      const id = String(payload.interactionId);
      const endedAt = hint.endedInteractions.get(id) || 0;
      if (!endedAt || now > endedAt) {
        hint.endedInteractions.delete(id);
        hint.pending.set(id, {
          toolName: payload.toolName || "待审批操作",
          observedAtMs: now,
        });
        updateSummary();
      }
    } else if (type === "interaction.ended") {
      const id = firstNonEmptyString(payload.interactionId);
      endSessionInteractions(sessionId, hint, id, now);
      latestSessions = latestSessions.map(session => {
        if (session.id !== sessionId) return session;
        const pending = parsePendingInteraction(session.pending_interaction, session.pendingInteraction);
        const shouldClear = !id || !pending.id || pending.id === id;
        if (!shouldClear) return session;
        const next = { ...session, pending_interaction: "none" };
        if (String(next.phase || "").toLowerCase() === "awaiting_approval") {
          next.phase = next.busy || next.main_turn_active ? "running" : "idle";
        }
        return next;
      });
      updateSummary(sessionId);
    }

    scheduleSessionRefresh(type === "interaction.pending" || type === "interaction.ended");
  }

  function syncSessionVisibility() {
    syncSessionSubscriptions();
    const visible = canLinkSessions();
    if (visible === linkingVisible) return;
    linkingVisible = visible;
    if (visible) {
      scheduleSessionRefresh(true);
    } else {
      clearTrackedTimeout(activityDebounceTimer);
      activityDebounceTimer = null;
      stopPollingBackoff();
      prioritizeSessionViews = false;
      refreshSeq += 1;
    }
  }

  function hasVisiblePanelPreview() {
    if (globalThis.document?.visibilityState === "hidden") return false;
    return [...previewCanvases].some(entry => entry.visible && entry.canvas?.isConnected !== false);
  }

  function releaseInvisibleResources() {
    if (!hasVisibleSurface()) {
      // P1-02 & P2-04: Release offscreen canvases when all surfaces are hidden, preserving activeSource.
      decoder.releaseAllSheets();
      thumbnails.releaseAll({ resetEvicted: true });
    } else if (!hasVisiblePanelPreview()) {
      thumbnails.releaseAll({ resetEvicted: true });
      decoder.releaseInactiveSheets();
    }
  }

  async function updateSettings(patch) {
    const prevLink = state.settings.linkSessions;
    const prevVisible = state.settings.visible;
    const next = normalizeSettings({ ...state.settings, ...patch });
    state.settings = next;
    state.position = clampPosition(state.position);

    const writes = [];
    for (const [k] of Object.entries(patch || {})) {
      if (k in STORAGE_KEYS) {
        writes.push(saveSettingKey(STORAGE_KEYS[k], next[k]));
      }
    }
    await Promise.all(writes);
    if (disposed) return;

    if (prevLink && !next.linkSessions) {
      state.sessions = { approvals: [], errors: [], running: [], scannedCount: 0, lastUpdatedMs: 0 };
    }
    syncSessionVisibility();
    if (!prevVisible && next.visible) {
      void ensureActiveSheetLoaded();
      triggerTempAction("greet", "我回来啦～", 1800);
    } else if (prevVisible && !next.visible) {
      releaseInvisibleResources();
    }

    notifyAllUI();
    syncAnimationLoop();
  }

  function cycleSize() {
    const order = ["sm", "md", "lg"];
    const idx = order.indexOf(state.settings.size);
    const nextSize = order[(idx + 1) % order.length];
    void updateSettings({ size: nextSize });
  }

  function resetPetPosition() {
    state.position = clampPosition({ x: null, y: null, dockSide: "right" });
    state.snapping = true;
    notifyFloating();
    void persistPosition();
    scheduleTimeout(() => {
      state.snapping = false;
      notifyFloating();
    }, 240);
  }

  function onWindowResize() {
    if (disposed) return;
    state.position = clampPosition(state.position);
    notifyFloating();
  }

  function onWindowFocus() {
    if (disposed || state.dragging || !ctx?.storage?.get) return;
    const settingKeys = [
      STORAGE_KEYS.visible,
      STORAGE_KEYS.size,
      STORAGE_KEYS.dockToEdge,
      STORAGE_KEYS.linkSessions,
      STORAGE_KEYS.patrolEnabled,
      STORAGE_KEYS.motionMode,
    ];
    void Promise.all(settingKeys.map(k => ctx.storage.get(k).catch(() => undefined))).then(vals => {
      if (disposed) return;
      const prevLink = state.settings.linkSessions;
      state.settings = normalizeSettings({
        visible: vals[0],
        size: vals[1],
        dockToEdge: vals[2],
        linkSessions: vals[3],
        patrolEnabled: vals[4],
      });
      if (vals[5] === "smooth" || vals[5] === "reduced" || vals[5] === "auto") {
        state.motionMode = vals[5];
      }
      syncReducedMotionFlag();
      if (reducedMotion && state.patrolMode === "walk") {
        state.patrolMode = "idle";
      }
      state.position = clampPosition(state.position);
      if (prevLink !== state.settings.linkSessions || linkingVisible !== canLinkSessions()) {
        syncSessionVisibility();
      } else if (state.syncHealth.mode === "polling") {
        retryFailedSubscriptions();
      }
      notifyAllUI();
      syncAnimationLoop();
    });
  }

  function onVisibilityChange() {
    syncSessionVisibility();
    if (hasVisibleSurface()) {
      if (state.settings.visible && floatingCanvas?.isConnected) {
        void ensureActiveSheetLoaded();
      }
      if (state.syncHealth.mode === "polling") {
        retryFailedSubscriptions();
      }
    } else {
      releaseInvisibleResources();
    }
    syncAnimationLoop();
  }

  function onActiveSession() {
    syncSessionSubscriptions();
    scheduleSessionRefresh(true);
  }

  function initMediaAndWindowListeners() {
    if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
      try {
        motionMediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
        systemReducedMotion = Boolean(motionMediaQuery.matches);
        syncReducedMotionFlag();
        onMotionChange = e => {
          if (disposed) return;
          systemReducedMotion = Boolean(e.matches);
          syncReducedMotionFlag();
          if (reducedMotion && state.patrolMode === "walk") {
            state.patrolMode = "idle";
          }
          syncAnimationLoop();
          notifyAllUI();
        };
        motionMediaQuery.addEventListener?.("change", onMotionChange);
      } catch {
        systemReducedMotion = false;
        syncReducedMotionFlag();
      }
    }

    if (typeof window !== "undefined") {
      window.addEventListener("resize", onWindowResize);
      window.addEventListener("focus", onWindowFocus);
    }
  }

  function startGlobalVisibilityWiring() {
    globalThis.document?.addEventListener?.("visibilitychange", onVisibilityChange);
    globalThis.addEventListener?.("ekd:active-session", onActiveSession);
    onVisibilityChange();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    syncSessionVisibility();
    stopPollingBackoff();
    globalThis.document?.removeEventListener?.("visibilitychange", onVisibilityChange);
    globalThis.removeEventListener?.("ekd:active-session", onActiveSession);
    loop.stop();

    for (const id of activeTimeouts) clearTimeout(id);
    activeTimeouts.clear();

    if (motionMediaQuery && onMotionChange) {
      try { motionMediaQuery.removeEventListener?.("change", onMotionChange); } catch {}
    }
    motionMediaQuery = null;
    onMotionChange = null;

    if (typeof window !== "undefined") {
      window.removeEventListener("resize", onWindowResize);
      window.removeEventListener("focus", onWindowFocus);
    }

    for (const sub of subscriptions.splice(0, subscriptions.length)) {
      try { sub?.dispose?.(); } catch {}
    }
    for (const sub of sessionSubscriptions.values()) {
      try { sub?.dispose?.(); } catch {}
    }
    sessionSubscriptions.clear();
    sessionSignatures.clear();

    if (floatingHandle) {
      const h = floatingHandle;
      floatingHandle = null;
      try { h.dispose?.(); } catch {}
    }
    if (panelHandle) {
      const h = panelHandle;
      panelHandle = null;
      try { h.dispose?.(); } catch {}
    }

    for (const cmd of registeredCommands.splice(0, registeredCommands.length)) {
      try {
        void ctx?.commands?.unregister?.(cmd)?.catch?.(() => {});
      } catch {}
    }

    floatingSyncFn = null;
    floatingCanvas = null;
    panelRenderers.clear();
    previewCanvases.clear();
    decoder.dispose();
    thumbnails.dispose();
    for (const art of builtinArtwork.values()) {
      if (art?.image) {
        try { art.image.src = ""; } catch {}
        art.image = null;
      }
    }
    builtinArtwork.clear();
    viewCache.clear();
    activityById.clear();
  }

  return {
    ctx,
    state,
    subscriptions,
    registeredCommands,
    panelRenderers,
    previewCanvases,
    decoder,
    thumbnails,
    gridCache,
    loop,
    isDisposed: () => disposed,
    isReducedMotion: () => reducedMotion,
    getPanelHandle: () => panelHandle,
    setPanelHandle: h => { panelHandle = h; },
    getFloatingHandle: () => floatingHandle,
    setFloatingHandle: h => { floatingHandle = h; },
    setFloatingBinding(canvas, syncFn) {
      floatingCanvas = canvas;
      floatingSyncFn = syncFn;
    },
    clearFloatingBinding(canvas, syncFn) {
      if (floatingSyncFn === syncFn) floatingSyncFn = null;
      if (floatingCanvas === canvas) floatingCanvas = null;
    },
    setFloatingScheme(scheme) {
      floatingScheme = scheme;
    },
    scheduleTimeout,
    clearTrackedTimeout,
    setNotice,
    notifyPanels,
    notifyFloating,
    notifyAllUI,
    getPetPixelSize,
    getViewportSize,
    clampPosition,
    getActiveSheetConfig,
    setSheetConfig,
    getCurrentAction,
    getFloatingDisplayAction,
    getCurrentBubble,
    getBuiltinArtwork,
    renderAllCanvases,
    syncAnimationLoop,
    triggerTempAction,
    triggerPlayfulInteraction,
    inspectTaskStatus,
    selectBuiltinPet,
    selectBlobPet,
    dismissOnboarding,
    toggleOnboardingGuide,
    syncReducedMotionFlag,
    toggleMotionMode,
    saveSettingKey,
    persistPosition,
    persistActiveSource,
    persistSheetConfigs,
    loadPersistedState,
    ensureActiveSheetLoaded,
    refreshBlobList,
    importFiles: blobImport.importFiles,
    deleteBlobItem,
    openSessionById,
    openCockpit,
    refreshSessionStatus,
    syncSessionVisibility,
    releaseInvisibleResources,
    updateSettings,
    cycleSize,
    resetPetPosition,
    initMediaAndWindowListeners,
    startGlobalVisibilityWiring,
    dispose,
  };
}

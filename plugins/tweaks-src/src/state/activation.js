import { DEFAULT_CONFIG, buildCompositeStylesheet, normalizeConfig } from "../model/css-plan.js";
import { sanitizeHex } from "../model/contrast.js";
import { computeSkinHotVars } from "../model/skin-css.js";
import { BUILTIN_SKINS, findSkinById } from "../model/skin-presets.js";
import {
  DEFAULT_PREFERENCES,
  OFFICIAL_SKIN_ID,
  cloneSkin,
  normalizePreferences,
  normalizeSkin,
  sanitizeSkinId,
  uniqueImportedSkin,
} from "../model/skin-schema.js";
import { collectSkinBlobIds, createBlobAssetManager } from "../services/blob-assets.js";
import {
  applySkinHotVars,
  claimRootOwner,
  clearRootOwner,
  clearSemanticAnchors,
  clearSkinHotVars,
  createHostStyleManager,
  detectHostScheme,
  isRootOwner,
  nextTweaksOwnerId,
  notifyHostThemeSync,
  probeSemanticAnchors,
  syncSemanticAnchors,
  syncSkinRootAttributes,
} from "../services/host-style.js";
import { TWEAKS_OWNER_ID, getSidebarTidyService } from "../services/host-style.js";
import { isVisibleDocument, observeHostDom, shouldAnimate } from "../services/host-observer.js";
import {
  deleteCustomSkinFromStorage,
  isRelevantStorageEvent,
  readConfigFromStorage,
  readSkinStateFromStorage,
  readSkinStateMetaOnly,
  saveCustomSkinToStorage,
  writeConfigPatchToStorage,
  writeSkinStateMeta,
} from "../services/settings-store.js";
import { createSoundEngine } from "../services/sound-engine.js";
import { createThumbnails } from "../services/thumbnails.js";
import { createBackdropManager, createComposerEffectManager, createFloatingSkinRenderer } from "../ui/floating-layer.js";
import { createStudioPanelRenderer } from "../ui/studio-panel.js";
import { prefersReducedMotion, safeQuery, warnOnce, watchLowPowerBattery, watchMotionPreference } from "../utils/dom.js";

export const UPDATED_EVENT = "ekdp-tweaks:updated";
export const SKIN_STATE_EVENT = "ekdp-tweaks:skin-state";
export const COMMAND_OPEN = "kimicode-plus.tweaks.open";
export const COMMAND_RESET = "kimicode-plus.tweaks.reset";
export const COMMAND_CYCLE = "kimicode-plus.tweaks.cycle";
export const COMMAND_TOGGLE_SWITCHER = "kimicode-plus.tweaks.toggle-switcher";

const PALETTE_ICON_PATH = "M12 2a10 10 0 0 0 0 20 1.8 1.8 0 0 0 1.8-1.8c0-.5-.2-.9-.5-1.2a1.8 1.8 0 0 1 1.3-3h2.1A5.3 5.3 0 0 0 22 10.7C22 5.9 17.5 2 12 2zm-5.5 9a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm3-4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm5 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm3 4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z";
const ANCHOR_OBSERVER_DELAY_MS = 180;
const REMOUNT_HANDOFF_KEY = Symbol.for("ekdp.tweaks-remount-handoff.v1");
const PENDING_BLOB_CLEANUP_KEY = Symbol.for("ekdp.tweaks-pending-blob-cleanup.v1");
const REMOUNT_HANDOFF_FALLBACK_MS = 6000;
const REMOUNT_BLOB_FALLBACK_MS = 60000;
const STORAGE_RETRY_DELAYS_MS = Object.freeze([1000, 2000, 4000, 8000]);
const MAX_RECENT_SKINS = 3;
const BUILTIN_SKIN_ID_SET = new Set(BUILTIN_SKINS.map((s) => s.id));

function cloneDraft(draft) {
  return draft?.skin ? { ...draft, skin: cloneSkin(draft.skin) } : null;
}

function buildNextRecentSkinIds(currentRecent, prevActiveId, nextActiveId, validCustomIds) {
  const allowedCustom = validCustomIds ? new Set(validCustomIds) : null;
  const isAvailable = (id) => {
    if (!id || id === nextActiveId) return false;
    if (BUILTIN_SKIN_ID_SET.has(id)) return true;
    return allowedCustom ? allowedCustom.has(id) : true;
  };
  const next = [];
  const push = (id) => {
    if (!isAvailable(id) || next.includes(id)) return;
    next.push(id);
  };
  if (prevActiveId && prevActiveId !== nextActiveId) {
    push(prevActiveId);
  }
  for (const id of Array.isArray(currentRecent) ? currentRecent : []) {
    push(id);
  }
  return next.slice(0, MAX_RECENT_SKINS);
}

function revokeBlobUrlSafe(url) {
  if (!url || typeof url !== "string" || !url.startsWith("blob:")) return;
  try { globalThis.URL?.revokeObjectURL?.(url); } catch {}
}

function getPendingBlobCleanups() {
  let list = globalThis[PENDING_BLOB_CLEANUP_KEY];
  if (!Array.isArray(list)) {
    list = [];
    globalThis[PENDING_BLOB_CLEANUP_KEY] = list;
  }
  return list;
}

function collectReferencedCssText(doc) {
  const styleText = doc?.head?.querySelector?.('style[data-ekdp-tweaks="1"]')?.textContent || "";
  return typeof styleText === "string" ? styleText : "";
}

function flushDeferredBlobCleanup(doc, { force = false } = {}) {
  const list = globalThis[PENDING_BLOB_CLEANUP_KEY];
  if (!Array.isArray(list) || list.length === 0) return;
  const activeCss = force ? "" : collectReferencedCssText(doc);
  const remaining = [];
  for (const batch of list) {
    if (!batch || !Array.isArray(batch.urls)) continue;
    const stillUsed = [];
    for (const url of batch.urls) {
      if (!force && activeCss && activeCss.includes(url)) {
        stillUsed.push(url);
      } else {
        revokeBlobUrlSafe(url);
      }
    }
    if (stillUsed.length === 0) {
      if (batch.timer) clearTimeout(batch.timer);
      batch.timer = null;
    } else {
      batch.urls = stillUsed;
      remaining.push(batch);
    }
  }
  globalThis[PENDING_BLOB_CLEANUP_KEY] = remaining;
}

function deferBlobCleanup(urls, docProvider) {
  const valid = (Array.isArray(urls) ? urls : []).filter((u) => typeof u === "string" && u.startsWith("blob:"));
  if (valid.length === 0) return;
  const batch = { urls: [...new Set(valid)], timer: null };
  batch.timer = setTimeout(() => {
    batch.timer = null;
    flushDeferredBlobCleanup(docProvider(), { force: false });
    // After the safety fallback deadline, release anything still unreferenced
    // (if the DOM no longer has our stylesheet at all, force-clean the batch).
    const css = collectReferencedCssText(docProvider());
    if (!css) {
      flushDeferredBlobCleanup(docProvider(), { force: true });
    }
  }, REMOUNT_BLOB_FALLBACK_MS);
  getPendingBlobCleanups().push(batch);
}

const STREAMING_CONTENT_SELECTOR = ".chat-messages, .msg-list, .message-list, .turns, .turn-list, .a-msg, .u-turn, .u-bub, .q-bub, pre, code";

function shouldIgnoreAnchorRecords(records, route = "chat") {
  if (!records?.length) return true;
  for (const record of records) {
    const target = record?.target;
    if (!target || target.nodeType !== 1) continue;
    if (typeof target.closest !== "function") return false;
    if (target.closest("[data-ekdp-managed]")) continue;
    if (route === "chat" && target.closest(STREAMING_CONTENT_SELECTOR)) continue;
    return false;
  }
  return true;
}

function getSkinBlobKey(skin) {
  if (!skin || skin.id === OFFICIAL_SKIN_ID) return "";
  const ids = [...collectSkinBlobIds(skin)].sort();
  return ids.join("|");
}

export async function activateTweaks(ctx) {
  let disposed = false;
  let anchorObserver = null;
  let anchorTimer = null;
  let anchorTarget = null;
  let sidebarTidyDispose = null;
  let sidebarTidyEnabled = false;
  let lowPower = false;
  let vibrancyActive = false;
  let hotVarRafId = null;
  let pendingHotVars = null;
  let storageReloadQueued = false;
  let storageRetryTimer = null;
  let storageRetryAttempt = 0;
  let hasLoadedConfig = false;
  let hasLoadedSkinState = false;
  let explicitUserOverride = false;
  let skinStateMetaUnavailable = false;
  let preservedHandoffDom = false;

  const instanceId = nextTweaksOwnerId();

  let config = { ...DEFAULT_CONFIG };
  let activeSkinId = OFFICIAL_SKIN_ID;
  let customSkins = [];
  let persistedCustomSkinIds = [];
  let persistedSkinStateSnapshot = null;
  let preferences = normalizePreferences(DEFAULT_PREFERENCES);
  let previewSkin = null;
  let editorDraft = null;
  let skinWriteChain = Promise.resolve();
  let pendingSkinWrites = 0;
  let writeSeq = 0;
  let selectionSeq = 0;
  let assetUrls = new Map();
  let lastResolvedBlobKey = "";
  let anchorReport = { route: "chat", regions: [] };
  let blobQuota = { totalBytes: 0, quotaBytes: 32 * 1024 * 1024, count: 0, maxCount: 256 };
  let currentScheme = ctx?.ui?.theme?.()?.scheme || detectHostScheme(globalThis.document);

  let lastValidCustomHex = "";
  let lastAppliedCss = null;
  let lastAppliedSkinId = null;
  let lastAppliedActive = null;
  let lastAppliedWallpaper = null;
  let lastAppliedEffectiveScheme = null;
  let lastAppliedComposerEffect = null;
  let loadSeq = 0;
  let assetSeq = 0;
  let previewOwner;
  let panelHandle = null;
  let floatingHandle = null;
  let requestedView = "gallery";
  let pendingViewSwitch = null;

  let sessionWatchStop = null;
  const lastSessionStates = new Map();
  const subscribers = new Set();

  const getDoc = () => globalThis.document;
  const styleManager = createHostStyleManager(getDoc, { ownerId: instanceId });
  const backdropManager = createBackdropManager(getDoc, { ownerId: instanceId });
  const composerFxManager = createComposerEffectManager(getDoc, { ownerId: instanceId });
  const blobAssets = createBlobAssetManager(ctx);
  const thumbnails = createThumbnails(ctx);
  const soundEngine = createSoundEngine();
  const disposables = [];

  function cancelPendingHandoffCleanup() {
    const handoff = globalThis[REMOUNT_HANDOFF_KEY];
    if (handoff && typeof handoff === "object" && handoff.fallbackTimer) {
      clearTimeout(handoff.fallbackTimer);
      handoff.fallbackTimer = null;
    }
  }

  function clearStorageRetry() {
    if (storageRetryTimer) {
      clearTimeout(storageRetryTimer);
      storageRetryTimer = null;
    }
  }

  function scheduleStorageRetry() {
    if (disposed || storageRetryTimer) return;
    if (storageRetryAttempt >= STORAGE_RETRY_DELAYS_MS.length) return;
    const delay = STORAGE_RETRY_DELAYS_MS[storageRetryAttempt];
    storageRetryAttempt += 1;
    storageRetryTimer = setTimeout(() => {
      storageRetryTimer = null;
      if (disposed || previewOwner || !isRootOwner(getDoc(), instanceId)) return;
      void reloadFromStorage();
    }, delay);
  }

  function resolveCurrentHostScheme() {
    const doc = getDoc();
    const domScheme = doc?.documentElement
      ? (doc.documentElement.getAttribute?.("data-color-scheme") || doc.documentElement.getAttribute?.("data-theme") || "")
      : "";
    if (domScheme === "dark" || domScheme === "light") return domScheme;
    if (doc?.documentElement?.classList?.contains?.("dark")) return "dark";
    if (doc?.documentElement?.classList?.contains?.("light")) return "light";
    return currentScheme === "dark" ? "dark" : "light";
  }

  function resolveEffectiveScheme(skin, hostScheme) {
    if (!skin || skin.id === OFFICIAL_SKIN_ID) return hostScheme;
    if (skin.appearance === "light") return "light";
    if (skin.appearance === "dark") return "dark";
    return hostScheme;
  }

  function broadcastSkinState() {
    const active = disposed ? { id: OFFICIAL_SKIN_ID, name: "官方原版" } : getEffectiveSkin();
    globalThis.dispatchEvent?.(new CustomEvent(SKIN_STATE_EVENT, {
      detail: {
        skinId: active.id,
        skinName: active.name,
        isPreview: disposed ? false : Boolean(previewSkin),
        quickSwitcherMode: disposed ? "auto" : preferences.quickSwitcherMode,
      },
    }));
  }

  function notifySubscribers() {
    for (const listener of [...subscribers]) {
      try { listener(); } catch {}
    }
    broadcastSkinState();
  }

  function getEffectiveSkin() {
    if (previewSkin) return previewSkin;
    return findSkinById(activeSkinId, customSkins);
  }

  function getAllSkins() {
    return [...BUILTIN_SKINS, ...customSkins];
  }

  function cancelHotVarRaf() {
    if (hotVarRafId !== null) {
      if (typeof globalThis.cancelAnimationFrame === "function") {
        globalThis.cancelAnimationFrame(hotVarRafId);
      } else {
        clearTimeout(hotVarRafId);
      }
      hotVarRafId = null;
    }
    pendingHotVars = null;
  }

  function scheduleHotVars(hotVars) {
    pendingHotVars = hotVars;
    if (hotVarRafId !== null) return;
    const flush = () => {
      hotVarRafId = null;
      const doc = getDoc();
      if (disposed || !isRootOwner(doc, instanceId)) return;
      const vars = pendingHotVars;
      pendingHotVars = null;
      applySkinHotVars(doc, vars);
    };
    if (typeof globalThis.requestAnimationFrame === "function") {
      hotVarRafId = globalThis.requestAnimationFrame(flush);
    } else {
      flush();
    }
  }

  function syncSidebarTidy() {
    const enabled = !disposed && config.sidebarTidy;
    if (!enabled) {
      if (sidebarTidyEnabled || sidebarTidyDispose) {
        sidebarTidyEnabled = false;
        sidebarTidyDispose?.();
        sidebarTidyDispose = null;
      }
      return;
    }
    // Registration must stay retryable: a missing or failing host service never
    // latches sidebarTidyEnabled, so later syncs (storage/theme/visibility)
    // register the owner as soon as the service becomes available.
    if (sidebarTidyEnabled) return;
    const service = getSidebarTidyService();
    if (typeof service?.sync !== "function") {
      warnOnce(
        "sidebar-tidy-service",
        "宿主侧栏整理共享服务 ekdp.sidebar-tidy.v1 不可用（需 0.2.23+ 核心）：开关已保存，服务就绪后自动生效",
      );
      return;
    }
    try {
      const dispose = service.sync(TWEAKS_OWNER_ID, true);
      if (typeof dispose !== "function") return;
      sidebarTidyDispose = dispose;
      sidebarTidyEnabled = true;
    } catch (error) {
      warnOnce("sidebar-tidy-service-error", `侧栏整理 owner 注册失败，将在下次同步时重试：${error?.message || error}`);
    }
  }

  function stopAnchorObserver() {
    if (anchorTimer) {
      clearTimeout(anchorTimer);
      anchorTimer = null;
    }
    anchorObserver?.();
    anchorObserver = null;
    anchorTarget = null;
  }

  function syncAnchorObserver(skinActive, composerEffect = "none") {
    const doc = getDoc();
    if (disposed || !doc?.documentElement) return;
    if (!skinActive && composerEffect === "none") {
      stopAnchorObserver();
      clearSemanticAnchors(doc);
      anchorReport = { route: "chat", regions: [] };
      return;
    }
    if (skinActive) anchorReport = syncSemanticAnchors(doc, { enabled: true });
    const target = safeQuery(doc, "#app") || safeQuery(doc, ".app") || doc.body;
    if (!target || (anchorObserver && anchorTarget === target)) return;
    stopAnchorObserver();
    anchorTarget = target;
    anchorObserver = observeHostDom({ target, childList: true, subtree: true }, (records) => {
      if (disposed || !isRootOwner(getDoc(), instanceId) || !isVisibleDocument(getDoc) || shouldIgnoreAnchorRecords(records, anchorReport.route) || anchorTimer) return;
      anchorTimer = setTimeout(() => {
        anchorTimer = null;
        const currentDoc = getDoc();
        if (disposed || !isRootOwner(currentDoc, instanceId)) return;
        if (getEffectiveSkin().id !== OFFICIAL_SKIN_ID) anchorReport = syncSemanticAnchors(currentDoc, { enabled: true });
        if (preferences.composerEffect !== "none") composerFxManager.sync(preferences.composerEffect, { lowPower: lowPower || vibrancyActive });
      }, ANCHOR_OBSERVER_DELAY_MS);
    });
  }

  function stopSessionSoundWatcher() {
    if (sessionWatchStop) {
      try { sessionWatchStop.dispose?.(); } catch {}
      try { if (typeof sessionWatchStop === "function") sessionWatchStop(); } catch {}
      sessionWatchStop = null;
    }
    lastSessionStates.clear();
  }

  function classifySessionSoundState(session) {
    if (!session || typeof session !== "object") return "idle";
    const status = String(session.status || session.state || "").toLowerCase();
    if (session.pending_interaction === "approval" || status.includes("approv") || status.includes("wait") || session.pendingApproval || session.needsApproval) return "approval";
    if (status.includes("error") || status.includes("fail")) return "error";
    if (session.main_turn_active || session.busy || status === "turn" || status.includes("run") || status.includes("stream") || status.includes("busy") || status === "active") return "running";
    return "idle";
  }

  function handleSessionSnapshot(list) {
    if (disposed) return;
    const skin = getEffectiveSkin();
    if (!skin?.sound?.enabled || preferences.soundMuted) return;
    const sessions = Array.isArray(list) ? list : (Array.isArray(list?.sessions) ? list.sessions : []);
    for (const session of sessions) {
      const id = String(session?.id || session?.sessionId || "");
      if (!id) continue;
      const nextState = classifySessionSoundState(session);
      const prevState = lastSessionStates.get(id);
      lastSessionStates.set(id, nextState);
      if (!prevState || prevState === nextState) continue;
      if (nextState === "running" && prevState === "idle") {
        soundEngine.triggerCue(skin, "start", { muted: preferences.soundMuted, assetUrls });
      } else if (nextState === "idle" && prevState === "running") {
        soundEngine.triggerCue(skin, "complete", { muted: preferences.soundMuted, assetUrls });
      } else if (nextState === "approval") {
        soundEngine.triggerCue(skin, "approval", { muted: preferences.soundMuted, assetUrls });
      } else if (nextState === "error") {
        soundEngine.triggerCue(skin, "error", { muted: preferences.soundMuted, assetUrls });
      }
    }
  }

  function syncSessionSoundWatcher() {
    const skin = getEffectiveSkin();
    const shouldWatch = Boolean(
      !disposed
      && skin
      && skin.id !== OFFICIAL_SKIN_ID
      && skin.sound?.enabled
      && !preferences.soundMuted
      && ctx?.events?.on,
    );
    if (!shouldWatch) {
      stopSessionSoundWatcher();
      return;
    }
    if (sessionWatchStop) return;
    let subscription;
    const follow = () => {
      subscription?.dispose();
      subscription = undefined;
      lastSessionStates.clear();
      const id = ctx.activeSessionId?.() || ctx.sessions?.activeId?.();
      if (!id) return;
      subscription = ctx.events.on(`session:${id}`, event => {
        if (event?.session?.id === id) handleSessionSnapshot([event.session]);
      });
    };
    globalThis.addEventListener?.("ekd:active-session", follow);
    sessionWatchStop = () => {
      globalThis.removeEventListener?.("ekd:active-session", follow);
      subscription?.dispose();
    };
    follow();
  }

  function applyCompositeVisuals({ notify = true } = {}) {
    if (disposed) return;
    const doc = getDoc();
    if (!isRootOwner(doc, instanceId)) return;
    // Never overwrite preserved remount handoff visuals with default official
    // state while the first async storage read is still in flight (e.g. if a
    // theme-change or focus event fires mid-load), unless the user explicitly
    // initiated a reset or skin selection.
    if (!hasLoadedSkinState && preservedHandoffDom && !explicitUserOverride && !previewSkin && !previewOwner) return;
    claimRootOwner(doc, instanceId);
    const effective = getEffectiveSkin();
    const hostScheme = resolveCurrentHostScheme();
    const effectiveScheme = resolveEffectiveScheme(effective, hostScheme);
    const result = buildCompositeStylesheet({
      tweaksConfig: config,
      skin: effective,
      preferences,
      assetUrls,
      useHotVarDefaults: true,
    });

    const styleMounted = styleManager.isStyleMounted();
    const cssChanged = !styleMounted || result.css !== lastAppliedCss;
    const skinPolarityChanged = lastAppliedActive !== result.skinActive
      || lastAppliedSkinId !== effective.id
      || lastAppliedEffectiveScheme !== effectiveScheme;
    const attrsChanged = skinPolarityChanged
      || lastAppliedWallpaper !== result.wallpaperActive
      || lastAppliedComposerEffect !== result.composerEffect;

    if (attrsChanged) {
      syncSkinRootAttributes(doc, {
        active: result.skinActive,
        skinId: effective.id,
        wallpaperActive: result.wallpaperActive,
        effectiveScheme,
        composerEffect: result.composerEffect,
      });
      lastAppliedActive = result.skinActive;
      lastAppliedSkinId = effective.id;
      lastAppliedWallpaper = result.wallpaperActive;
      lastAppliedEffectiveScheme = effectiveScheme;
      lastAppliedComposerEffect = result.composerEffect;
    }

    if (cssChanged) {
      styleManager.applyStylesheet(result.css);
      lastAppliedCss = result.css;
    }

    applySkinHotVars(doc, result.skinActive ? result.hotVars : null);
    backdropManager.sync(result.wallpaperActive);
    composerFxManager.sync(result.composerEffect, { lowPower: lowPower || vibrancyActive });
    syncSidebarTidy();
    syncAnchorObserver(result.skinActive, result.composerEffect);
    syncSessionSoundWatcher();
    if (skinPolarityChanged || (cssChanged && result.skinActive)) {
      notifyHostThemeSync(doc);
    }
    if (hasLoadedSkinState || explicitUserOverride) {
      flushDeferredBlobCleanup(doc, { force: false });
    }
    if (notify) notifySubscribers();
  }

  async function refreshActiveAssetsAndApply() {
    const seq = ++assetSeq;
    const effective = getEffectiveSkin();
    if (!effective || effective.id === OFFICIAL_SKIN_ID) {
      assetUrls = new Map();
      lastResolvedBlobKey = "";
      blobAssets.pinActiveBlobs([]);
      applyCompositeVisuals();
      return;
    }
    const nextBlobKey = getSkinBlobKey(effective);
    if (!nextBlobKey) {
      assetUrls = new Map();
      lastResolvedBlobKey = "";
      blobAssets.pinActiveBlobs([]);
      applyCompositeVisuals();
      return;
    }
    if (nextBlobKey === lastResolvedBlobKey && assetUrls.size > 0) {
      applyCompositeVisuals();
      return;
    }
    const nextMap = await blobAssets.resolveSkinAssetUrls(effective);
    if (disposed || seq !== assetSeq) return;
    assetUrls = nextMap;
    lastResolvedBlobKey = nextBlobKey;
    applyCompositeVisuals();
  }

  function applyConfig(nextConfig) {
    if (disposed) return;
    const normalized = normalizeConfig(nextConfig, { fallbackCustomAccentHex: lastValidCustomHex });
    const cleanHex = sanitizeHex(normalized.customAccentHex);
    if (cleanHex) lastValidCustomHex = cleanHex;
    config = normalized;
    applyCompositeVisuals();
  }

  async function reloadFromStorage() {
    const seq = ++loadSeq;
    const [cfgResult, skinState] = await Promise.all([
      readConfigFromStorage(ctx, { fallbackCustomAccentHex: lastValidCustomHex }),
      readSkinStateFromStorage(ctx),
    ]);
    if (disposed || seq !== loadSeq || pendingSkinWrites > 0) return;

    const failedConfigKeys = new Set(cfgResult.failedKeys || []);
    let nextCfg = cfgResult.config;
    if (cfgResult.hadError && hasLoadedConfig) {
      const merged = { ...cfgResult.config };
      for (const key of failedConfigKeys) {
        merged[key] = config[key];
      }
      nextCfg = normalizeConfig(merged, { fallbackCustomAccentHex: lastValidCustomHex });
    }
    const allConfigFailed = cfgResult.hadError && failedConfigKeys.size >= Object.keys(DEFAULT_CONFIG).length;

    const activeCustomPackFailed = !skinState.metaReadFailed
      && Array.isArray(skinState.failedPackIds)
      && skinState.failedPackIds.includes(skinState.activeSkinId);

    if (skinState.metaReadFailed) {
      // Transient RPC/storage failure: keep currently applied in-memory skin
      // (or preserved remount handoff DOM) intact rather than flashing back to
      // official default, and schedule bounded backoff retries.
      if (!hasLoadedSkinState) {
        skinStateMetaUnavailable = true;
      }
      if (!allConfigFailed && (!preservedHandoffDom || hasLoadedSkinState)) {
        const cleanHex = sanitizeHex(nextCfg.customAccentHex);
        if (cleanHex) lastValidCustomHex = cleanHex;
        config = nextCfg;
        hasLoadedConfig = true;
      }
      scheduleStorageRetry();
      if (hasLoadedSkinState || preservedHandoffDom) {
        return;
      }
      await refreshActiveAssetsAndApply();
      return;
    }

    skinStateMetaUnavailable = false;
    const persistedIds = Array.isArray(skinState.customSkinIds) ? [...skinState.customSkinIds] : [];
    const failedPackSet = new Set(Array.isArray(skinState.failedPackIds) ? skinState.failedPackIds : []);
    persistedSkinStateSnapshot = {
      activeSkinId: skinState.activeSkinId,
      preferences: normalizePreferences(skinState.preferences),
      customSkinIds: [...persistedIds],
    };

    // Preserve any previously loaded in-memory custom skins whose pack read
    // transiently failed, keeping the persisted customSkinIds index intact so
    // subsequent metadata writes never drop unreadable custom skin IDs.
    const mergedSkinsById = new Map(skinState.customSkins.map((s) => [s.id, s]));
    if (failedPackSet.size > 0) {
      for (const prev of customSkins) {
        if (failedPackSet.has(prev.id) && !mergedSkinsById.has(prev.id)) {
          mergedSkinsById.set(prev.id, prev);
        }
      }
    }
    const mergedCustomSkins = persistedIds.map((id) => mergedSkinsById.get(id)).filter(Boolean);

    if (activeCustomPackFailed && !mergedSkinsById.has(skinState.activeSkinId)) {
      persistedCustomSkinIds = persistedIds;
      customSkins = mergedCustomSkins;
      scheduleStorageRetry();
      if (hasLoadedSkinState || preservedHandoffDom) {
        return;
      }
    }

    if (!allConfigFailed) {
      const cleanHex = sanitizeHex(nextCfg.customAccentHex);
      if (cleanHex) lastValidCustomHex = cleanHex;
      config = nextCfg;
      hasLoadedConfig = true;
    }

    activeSkinId = skinState.activeSkinId;
    preferences = skinState.preferences;
    persistedCustomSkinIds = persistedIds;
    customSkins = mergedCustomSkins;
    syncThumbnailRetention();
    hasLoadedSkinState = true;
    explicitUserOverride = false;
    preservedHandoffDom = false;

    if (cfgResult.hadError || skinState.hadError) {
      scheduleStorageRetry();
    } else {
      clearStorageRetry();
      storageRetryAttempt = 0;
    }
    await refreshActiveAssetsAndApply();
  }

  function onTweaksUpdated(event) {
    if (disposed) return;
    const { config: draft, owner } = event?.detail || {};
    if (draft) {
      previewOwner = owner;
      loadSeq += 1;
      applyConfig(draft);
    } else if (owner === previewOwner) {
      previewOwner = undefined;
      void reloadFromStorage();
    }
  }

  function onWindowStorage(event) {
    if (disposed || previewOwner) return;
    if (!isRelevantStorageEvent(event)) return;
    if (storageReloadQueued) return;
    storageReloadQueued = true;
    queueMicrotask(() => {
      storageReloadQueued = false;
      if (disposed || previewOwner) return;
      void reloadFromStorage();
    });
  }

  async function probeHostVibrancy() {
    try {
      const view = getDoc()?.defaultView ?? globalThis;
      const nav = view.navigator ?? globalThis.navigator;
      if (!/^Mac/i.test(nav?.platform || nav?.userAgentData?.platform || "")) return;
      const fn = view.kimiDesktop?.getVibrancy ?? globalThis.kimiDesktop?.getVibrancy;
      if (typeof fn !== "function") return;
      const next = Boolean(await fn());
      if (disposed || next === vibrancyActive) return;
      vibrancyActive = next;
      updateWindowActivity();
      notifySubscribers();
    } catch {
      // Host vibrancy API absent or rejected: keep existing state.
    }
  }

  function updateWindowActivity() {
    const doc = getDoc();
    if (disposed || !isRootOwner(doc, instanceId)) return;
    // data-ekdp-window-active means "visible and focused" only. Animation
    // freezing (hidden/blur/reduced-motion/low-power/macos-vibrancy) is
    // data-ekdp-motion-frozen, so static layers like scanlines/aurora keep
    // rendering while continuous particle animations do not fight macOS
    // NSVisualEffectView vibrancy compositing.
    const active = shouldAnimate(getDoc);
    const motionConstrained = lowPower || vibrancyActive;
    const frozen = !active || prefersReducedMotion() || motionConstrained;
    const root = doc?.documentElement;
    if (active) root?.setAttribute?.("data-ekdp-window-active", "1");
    else root?.removeAttribute?.("data-ekdp-window-active");
    if (frozen) root?.setAttribute?.("data-ekdp-motion-frozen", "1");
    else root?.removeAttribute?.("data-ekdp-motion-frozen");
    if (!hasLoadedSkinState && preservedHandoffDom) return;
    if (preferences.composerEffect !== "none") composerFxManager.sync(preferences.composerEffect, { lowPower: motionConstrained });
    if (!active) {
      if (anchorTimer) { clearTimeout(anchorTimer); anchorTimer = null; }
      return;
    }
    if (getEffectiveSkin().id !== OFFICIAL_SKIN_ID) anchorReport = syncSemanticAnchors(doc, { enabled: true });
  }

  async function readTrustedMetaBase() {
    const latest = await readSkinStateMetaOnly(ctx);
    if (latest.metaReadFailed) {
      return { ok: false, error: new Error("皮肤元数据暂时不可读，已拒绝覆写以保护已有配置") };
    }
    skinStateMetaUnavailable = false;
    if (latest.found) {
      const base = {
        activeSkinId: latest.activeSkinId,
        preferences: normalizePreferences(latest.preferences),
        customSkinIds: [...latest.customSkinIds],
      };
      persistedSkinStateSnapshot = base;
      persistedCustomSkinIds = [...base.customSkinIds];
      return { ok: true, base };
    }
    if (persistedSkinStateSnapshot) {
      return {
        ok: true,
        base: {
          activeSkinId: persistedSkinStateSnapshot.activeSkinId,
          preferences: normalizePreferences(persistedSkinStateSnapshot.preferences),
          customSkinIds: [...persistedSkinStateSnapshot.customSkinIds],
        },
      };
    }
    return {
      ok: true,
      base: {
        activeSkinId,
        preferences: normalizePreferences(preferences),
        customSkinIds: [...persistedCustomSkinIds],
      },
    };
  }

  // Field-level read-modify-write for skin.state: always re-reads the latest
  // persisted snapshot before applying only the requested mutation, so a failed
  // initial load or unreadable custom pack can NEVER overwrite activeSkinId,
  // favoriteSkinIds, composerEffect, or customSkinIds with default values.
  async function mutateSkinStateMeta(mutator) {
    const readRes = await readTrustedMetaBase();
    if (!readRes.ok) {
      return { ok: false, error: readRes.error };
    }
    const next = mutator(readRes.base);
    const normalizedNext = {
      activeSkinId: next.activeSkinId,
      preferences: normalizePreferences(next.preferences),
      customSkinIds: [...(Array.isArray(next.customSkinIds) ? next.customSkinIds : readRes.base.customSkinIds)],
    };
    try {
      if (!await writeSkinStateMeta(ctx, normalizedNext)) throw new Error("当前运行环境缺少存储写入能力");
      persistedSkinStateSnapshot = normalizedNext;
      persistedCustomSkinIds = [...normalizedNext.customSkinIds];
      return { ok: true, state: normalizedNext };
    } catch (error) {
      return { ok: false, error };
    }
  }

  function syncThumbnailRetention() {
    if (disposed) return;
    const ids = new Set();
    for (const skin of customSkins) {
      for (const id of collectSkinBlobIds(skin)) ids.add(id);
    }
    if (previewSkin) {
      for (const id of collectSkinBlobIds(previewSkin)) ids.add(id);
    }
    if (editorDraft?.skin) {
      for (const id of collectSkinBlobIds(editorDraft.skin)) ids.add(id);
    }
    thumbnails.retain([...ids]);
  }

  function enqueueSkinWrite(task) {
    const myWriteSeq = ++writeSeq;
    loadSeq += 1;
    pendingSkinWrites += 1;
    const run = () => Promise.resolve()
      .then(() => task(myWriteSeq))
      .finally(() => {
        pendingSkinWrites = Math.max(0, pendingSkinWrites - 1);
      });
    const next = skinWriteChain.then(run, run);
    skinWriteChain = next.catch(() => {});
    return next;
  }

  async function switchToSkin(skinId) {
    cancelHotVarRaf();
    clearStorageRetry();
    storageRetryAttempt = 0;
    loadSeq += 1;
    explicitUserOverride = true;
    preservedHandoffDom = false;
    const mySelectionSeq = ++selectionSeq;
    const target = findSkinById(skinId, customSkins);
    const prevActiveId = activeSkinId;
    activeSkinId = target.id;
    previewSkin = null;
    preferences = normalizePreferences({
      ...preferences,
      recentSkinIds: buildNextRecentSkinIds(
        preferences.recentSkinIds,
        prevActiveId,
        target.id,
        customSkins.map((s) => s.id),
      ),
    });
    syncThumbnailRetention();
    const applyPromise = refreshActiveAssetsAndApply();
    const writePromise = enqueueSkinWrite(async (myWriteSeq) => {
      if (disposed) {
        return { ok: false, skinId: target.id, persisted: false, error: "插件已停用" };
      }
      const saved = await mutateSkinStateMeta((base) => ({
        ...base,
        activeSkinId: target.id,
        preferences: normalizePreferences({
          ...base.preferences,
          recentSkinIds: buildNextRecentSkinIds(
            base.preferences.recentSkinIds,
            base.activeSkinId,
            target.id,
            base.customSkinIds,
          ),
        }),
      }));
      if (!disposed && saved.ok && saved.state) {
        if (myWriteSeq === writeSeq && mySelectionSeq === selectionSeq) {
          preferences = saved.state.preferences;
          applyCompositeVisuals();
        } else if (mySelectionSeq === selectionSeq) {
          preferences = normalizePreferences({
            ...saved.state.preferences,
            recentSkinIds: preferences.recentSkinIds,
          });
        }
      }
      return {
        ok: saved.ok,
        skinId: target.id,
        persisted: saved.ok,
        error: saved.error ? String(saved.error.message || saved.error) : "",
      };
    });
    const [, result] = await Promise.all([applyPromise, writePromise]);
    return result;
  }

  function onWindowFocus() {
    if (disposed) return;
    updateWindowActivity();
    void probeHostVibrancy();
  }

  function onVisibilityChange() {
    if (disposed) return;
    updateWindowActivity();
    if (isVisibleDocument(getDoc)) void probeHostVibrancy();
    if (config.sidebarTidy) syncSidebarTidy();
  }

  const runtime = {
    getSnapshot() {
      const eff = getEffectiveSkin();
      const hostScheme = resolveCurrentHostScheme();
      return {
        tweaksConfig: config,
        activeSkinId,
        effectiveSkin: eff,
        customSkins,
        preferences,
        assetUrls,
        anchorReport,
        blobQuota,
        scheme: hostScheme,
        effectiveScheme: resolveEffectiveScheme(eff, hostScheme),
        isPreview: Boolean(previewSkin),
        lowPower: lowPower || vibrancyActive,
        vibrancyActive,
      };
    },
    getAllSkins,
    hasBlobApi: () => blobAssets.hasBlobApi(),
    getActiveBlobUrlCount: () => blobAssets.getActiveBlobUrlCount(),
    getThumbnail(blobId) {
      if (disposed || !blobId) return Promise.resolve("");
      return thumbnails.get(blobId);
    },
    readDraft() {
      return cloneDraft(editorDraft);
    },
    writeDraft(objOrNull) {
      if (!disposed) editorDraft = cloneDraft(objOrNull);
    },
    subscribe(listener) {
      subscribers.add(listener);
      return () => subscribers.delete(listener);
    },
    getRequestedTab: () => requestedView,
    setRequestedTab(tab) {
      requestedView = tab;
    },
    consumeRequestedTab() {
      const next = pendingViewSwitch;
      pendingViewSwitch = null;
      return next;
    },
    openStudio(view = "gallery") {
      requestedView = view;
      pendingViewSwitch = view;
      panelHandle?.open?.();
      void runtime.refreshDiagnostics();
      notifySubscribers();
    },
    // Ultra-fast hot path: rAF-coalesced root CSS var updates for live sliders (0 stylesheet recompilation, 0 palette re-derivation)
    setPreviewHotVars(skin) {
      if (!skin) return;
      previewSkin = skin.palette?.light && skin.wallpaper && skin.material ? skin : normalizeSkin(skin);
      scheduleHotVars(computeSkinHotVars(previewSkin));
    },
    setPreviewSkin(skin, { hotOnly = false } = {}) {
      if (hotOnly && skin) {
        runtime.setPreviewHotVars(skin);
        return;
      }
      cancelHotVarRaf();
      previewSkin = skin ? normalizeSkin(skin) : null;
      syncThumbnailRetention();
      const nextBlobKey = getSkinBlobKey(getEffectiveSkin());
      if (nextBlobKey === lastResolvedBlobKey) {
        applyCompositeVisuals();
      } else {
        void refreshActiveAssetsAndApply();
      }
    },
    selectSkin(skinId) {
      return switchToSkin(skinId);
    },
    resetToOfficial() {
      // Local visual reset must apply immediately regardless of storage health
      // (clearing skin CSS, backdrop, hot vars, and skin root attrs while
      // preserving independent composerEffect preference per product contract).
      return switchToSkin(OFFICIAL_SKIN_ID);
    },
    async cycleSkin() {
      const all = getAllSkins();
      const idx = all.findIndex((s) => s.id === activeSkinId);
      const next = all[(idx + 1) % all.length] || all[0];
      await runtime.selectSkin(next.id);
      return next;
    },
    updatePreferences(patch) {
      return enqueueSkinWrite(async (myWriteSeq) => {
        if (disposed) {
          return { ok: false, persisted: false, error: "插件已停用" };
        }
        const saved = await mutateSkinStateMeta((base) => ({
          ...base,
          preferences: normalizePreferences({ ...base.preferences, ...patch }),
        }));
        if (disposed) {
          return { ok: false, persisted: false, error: "插件已停用" };
        }
        if (saved.ok && saved.state) {
          if (myWriteSeq === writeSeq) {
            preferences = saved.state.preferences;
            if (!hasLoadedSkinState && !explicitUserOverride && saved.state.activeSkinId) {
              activeSkinId = saved.state.activeSkinId;
            }
            applyCompositeVisuals();
          } else {
            preferences = normalizePreferences({
              ...saved.state.preferences,
              recentSkinIds: preferences.recentSkinIds,
            });
          }
        } else if (myWriteSeq === writeSeq) {
          preferences = normalizePreferences({ ...preferences, ...patch });
          applyCompositeVisuals();
        }
        return {
          ok: saved.ok,
          persisted: saved.ok,
          error: saved.error ? String(saved.error.message || saved.error) : "",
        };
      });
    },
    toggleFavorite(skinId) {
      return enqueueSkinWrite(async (myWriteSeq) => {
        if (disposed) {
          return { ok: false, persisted: false, error: "插件已停用" };
        }
        const saved = await mutateSkinStateMeta((base) => {
          const set = new Set(base.preferences.favoriteSkinIds || []);
          if (set.has(skinId)) set.delete(skinId);
          else set.add(skinId);
          return {
            ...base,
            preferences: normalizePreferences({ ...base.preferences, favoriteSkinIds: [...set] }),
          };
        });
        if (disposed) {
          return { ok: false, persisted: false, error: "插件已停用" };
        }
        if (saved.ok && saved.state) {
          if (myWriteSeq === writeSeq) {
            preferences = saved.state.preferences;
            applyCompositeVisuals();
          } else {
            preferences = normalizePreferences({
              ...saved.state.preferences,
              recentSkinIds: preferences.recentSkinIds,
            });
          }
        } else if (myWriteSeq === writeSeq) {
          const set = new Set(preferences.favoriteSkinIds || []);
          if (set.has(skinId)) set.delete(skinId);
          else set.add(skinId);
          preferences = normalizePreferences({ ...preferences, favoriteSkinIds: [...set] });
          applyCompositeVisuals();
        }
        return {
          ok: saved.ok,
          persisted: saved.ok,
          error: saved.error ? String(saved.error.message || saved.error) : "",
        };
      });
    },
    async updateTweaksConfig(patch) {
      config = normalizeConfig({ ...config, ...patch }, { fallbackCustomAccentHex: lastValidCustomHex });
      if (sanitizeHex(config.customAccentHex)) lastValidCustomHex = sanitizeHex(config.customAccentHex);
      await writeConfigPatchToStorage(ctx, patch).catch(() => {});
      applyCompositeVisuals();
    },
    saveCustomSkin(skin, { activate = true, imported = false, createOnly = false } = {}) {
      cancelHotVarRaf();
      const mySelectionSeq = activate ? ++selectionSeq : selectionSeq;
      return enqueueSkinWrite(async (myWriteSeq) => {
        if (disposed) {
          throw new Error("插件已停用，已取消保存");
        }
        const readRes = await readTrustedMetaBase();
        if (!readRes.ok) {
          throw new Error("皮肤索引暂时不可读，已取消保存以防覆盖已有自定义皮肤列表");
        }
        const takenIds = new Set([
          ...BUILTIN_SKINS.map((s) => s.id),
          ...readRes.base.customSkinIds,
          ...customSkins.map((s) => s.id),
        ]);
        const candidate = imported || (createOnly && takenIds.has(skin.id)) ? uniqueImportedSkin(skin, takenIds) : skin;
        const normalizedId = normalizeSkin({ ...candidate, builtin: false, tier: "custom" }).id;
        if (BUILTIN_SKIN_ID_SET.has(normalizedId)) throw new Error("不能覆盖内置皮肤");
        const resolvedActiveId = activate ? normalizedId : readRes.base.activeSkinId;
        const resolvedPreferences = normalizePreferences({
          ...readRes.base.preferences,
          recentSkinIds: buildNextRecentSkinIds(
            readRes.base.preferences.recentSkinIds, readRes.base.activeSkinId, resolvedActiveId, readRes.base.customSkinIds,
          ),
        });
        const { skin: saved, index } = await saveCustomSkinToStorage(ctx, candidate, {
          activeSkinId: readRes.base.activeSkinId,
          preferences: resolvedPreferences,
          customSkinIds: readRes.base.customSkinIds,
          expectedSkin: customSkins.find((item) => item.id === normalizedId),
          activate,
        });
        persistedCustomSkinIds = index;
        persistedSkinStateSnapshot = {
          activeSkinId: resolvedActiveId,
          preferences: resolvedPreferences,
          customSkinIds: [...index],
        };
        const map = new Map(customSkins.map((s) => [s.id, s]));
        map.set(saved.id, saved);
        customSkins = index.map((id) => map.get(id)).filter(Boolean);
        if (myWriteSeq === writeSeq) {
          preferences = resolvedPreferences;
        } else {
          preferences = normalizePreferences({
            ...resolvedPreferences,
            recentSkinIds: preferences.recentSkinIds,
          });
        }
        if (activate && mySelectionSeq === selectionSeq && !disposed) {
          explicitUserOverride = true;
          preservedHandoffDom = false;
          activeSkinId = saved.id;
          previewSkin = null;
        }
        syncThumbnailRetention();
        if (activate && mySelectionSeq !== selectionSeq) {
          notifySubscribers();
        } else {
          await refreshActiveAssetsAndApply();
        }
        void runtime.refreshDiagnostics();
        return saved;
      });
    },
    deleteCustomSkin(skinId) {
      return enqueueSkinWrite(async (myWriteSeq) => {
        if (disposed) {
          throw new Error("插件已停用，已取消删除");
        }
        const readRes = await readTrustedMetaBase();
        if (!readRes.ok) {
          throw new Error("皮肤索引暂时不可读，已取消删除以防破坏自定义皮肤列表");
        }
        const cleanId = sanitizeSkinId(skinId, "");
        const nextCustomIdsBase = readRes.base.customSkinIds.filter((id) => id !== cleanId);
        const nextActiveId = readRes.base.activeSkinId === cleanId ? OFFICIAL_SKIN_ID : readRes.base.activeSkinId;
        const nextPreferences = normalizePreferences({
          ...readRes.base.preferences,
          favoriteSkinIds: readRes.base.preferences.favoriteSkinIds.filter((id) => id !== cleanId),
          recentSkinIds: buildNextRecentSkinIds(
            readRes.base.preferences.recentSkinIds,
            "",
            nextActiveId,
            nextCustomIdsBase,
          ),
        });
        const nextIds = await deleteCustomSkinFromStorage(ctx, skinId, {
          activeSkinId: readRes.base.activeSkinId,
          preferences: nextPreferences,
          customSkinIds: readRes.base.customSkinIds,
        });
        persistedCustomSkinIds = nextIds;
        persistedSkinStateSnapshot = {
          activeSkinId: nextActiveId,
          preferences: nextPreferences,
          customSkinIds: [...nextIds],
        };
        const map = new Map(customSkins.map((s) => [s.id, s]));
        map.delete(cleanId);
        customSkins = nextIds.map((id) => map.get(id)).filter(Boolean);
        if (myWriteSeq === writeSeq) {
          preferences = nextPreferences;
        } else {
          preferences = normalizePreferences({
            ...nextPreferences,
            recentSkinIds: preferences.recentSkinIds.filter((id) => id !== cleanId),
          });
        }
        if (activeSkinId === cleanId) {
          activeSkinId = OFFICIAL_SKIN_ID;
          previewSkin = null;
        }
        syncThumbnailRetention();
        await refreshActiveAssetsAndApply();
        void runtime.refreshDiagnostics();
      });
    },
    async uploadAsset(file, kind, prefix) {
      const uploaded = await blobAssets.uploadAssetFile(file, kind, prefix);
      void runtime.refreshDiagnostics();
      return uploaded;
    },
    async importSkinZip(file) {
      const result = await blobAssets.importSkinZipFile(file);
      const saved = await runtime.saveCustomSkin(result.skin, { activate: true, imported: true });
      return { skin: saved, importedMediaCount: result.importedMediaCount };
    },
    async exportSkinZip(skin) {
      return blobAssets.exportSkinAsZip(skin);
    },
    async cleanupOrphans() {
      const latest = await readSkinStateFromStorage(ctx);
      if (latest.metaReadFailed || latest.hadError || latest.customSkinIds.length !== latest.customSkins.length) {
        return { deletedCount: 0, reclaimedBytes: 0, skipped: true, reason: "皮肤配置暂未读取完整，已跳过清理以保护正在使用的素材，请稍后重试" };
      }
      const referencedSkins = [
        ...customSkins,
        ...latest.customSkins,
      ];
      if (previewSkin) referencedSkins.push(previewSkin);
      if (editorDraft?.skin) referencedSkins.push(editorDraft.skin);
      if (editorDraft?.readHistory) referencedSkins.push(...editorDraft.readHistory());
      const out = await blobAssets.cleanupOrphanBlobs(referencedSkins);
      syncThumbnailRetention();
      await runtime.refreshDiagnostics();
      return { ...out, skipped: false };
    },
    async refreshDiagnostics() {
      const doc = getDoc();
      const eff = getEffectiveSkin();
      anchorReport = eff.id === OFFICIAL_SKIN_ID
        ? probeSemanticAnchors(doc)
        : syncSemanticAnchors(doc, { enabled: true });
      if (blobAssets.hasBlobApi()) {
        try {
          const listed = await blobAssets.listBlobs("");
          blobQuota = {
            totalBytes: listed.totalBytes,
            quotaBytes: listed.quotaBytes,
            count: listed.items.length,
            maxCount: listed.maxCount,
          };
        } catch {
          // ignore
        }
      }
      notifySubscribers();
    },
    testSound(skin, eventKind) {
      return soundEngine.triggerCue(skin, eventKind, { muted: false, assetUrls, force: true });
    },
  };

  function clearOwnedDomVisuals(doc) {
    if (isRootOwner(doc, instanceId)) {
      doc?.documentElement?.removeAttribute?.("data-ekdp-window-active");
      doc?.documentElement?.removeAttribute?.("data-ekdp-motion-frozen");
      clearSkinHotVars(doc);
      clearSemanticAnchors(doc);
      syncSkinRootAttributes(doc, { active: false, composerEffect: "none" });
      clearRootOwner(doc, instanceId);
      notifyHostThemeSync(doc);
    }
    composerFxManager.remove();
    backdropManager.remove();
    styleManager.removeStylesheet();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    clearStorageRetry();
    cancelHotVarRaf();
    sidebarTidyDispose?.();
    sidebarTidyDispose = null;
    sidebarTidyEnabled = false;
    stopAnchorObserver();
    stopSessionSoundWatcher();
    for (const d of disposables) {
      try { if (typeof d === "function") d(); else d?.dispose?.(); } catch {}
    }
    disposables.length = 0;
    try { floatingHandle?.dispose?.(); } catch {}
    try { panelHandle?.dispose?.(); } catch {}
    floatingHandle = null;
    panelHandle = null;
    editorDraft = null;
    thumbnails.dispose();
    globalThis.removeEventListener?.(UPDATED_EVENT, onTweaksUpdated);
    globalThis.removeEventListener?.("storage", onWindowStorage);
    const doc = getDoc();
    doc?.removeEventListener?.("visibilitychange", onVisibilityChange);
    doc?.defaultView?.removeEventListener?.("focus", onWindowFocus);
    doc?.defaultView?.removeEventListener?.("blur", updateWindowActivity);

    const wasOwner = isRootOwner(doc, instanceId);
    const handoff = globalThis[REMOUNT_HANDOFF_KEY];
    const shouldHandoff = Boolean(
      handoff
      && typeof handoff === "object"
      && handoff.active === true
      && (!handoff.expiresAt || Date.now() <= handoff.expiresAt)
      && wasOwner
      && (lastAppliedActive || styleManager.hasExistingNonEmptyStylesheet() || Boolean(doc?.querySelector?.("[data-ekdp-composer-fx]"))),
    );
    if (shouldHandoff) {
      // Host UI remount in progress: preserve the active skin stylesheet,
      // backdrop, hot vars, root attributes, and referenced blob: URLs until
      // the next Tweaks instance takes over and replaces them cleanly.
      styleManager.detachObserver();
      composerFxManager.stopMotion();
      deferBlobCleanup(blobAssets.detachActiveUrls(), getDoc);
      if (handoff.fallbackTimer) clearTimeout(handoff.fallbackTimer);
      handoff.fallbackTimer = setTimeout(() => {
        handoff.fallbackTimer = null;
        clearOwnedDomVisuals(getDoc());
        flushDeferredBlobCleanup(getDoc(), { force: true });
      }, REMOUNT_HANDOFF_FALLBACK_MS);
    } else {
      clearOwnedDomVisuals(doc);
      blobAssets.dispose();
      if (wasOwner) {
        flushDeferredBlobCleanup(doc, { force: true });
      }
    }

    soundEngine.dispose();
    subscribers.clear();
    // Only broadcast official state when THIS instance actually owned the DOM
    // and performed final non-handoff teardown; a late old instance or handoff
    // must never broadcast `official` over a live newer instance.
    if (!shouldHandoff && wasOwner) {
      broadcastSkinState();
    }
  }

  ctx?.onDispose?.(dispose);
  if (disposed) return { status: "disposed", dispose };

  // Take ownership of any handoff DOM immediately (without clearing existing
  // skin styles or composer effects while async storage reads are in flight).
  cancelPendingHandoffCleanup();
  claimRootOwner(getDoc(), instanceId);
  styleManager.claimExistingStylesheet();
  backdropManager.claimExisting();
  const claimedComposerFx = composerFxManager.claimExisting();
  preservedHandoffDom = styleManager.hasExistingNonEmptyStylesheet() || Boolean(claimedComposerFx);

  const themeSub = ctx?.ui?.onThemeChange?.((theme) => {
    const nextScheme = theme?.scheme === "dark" ? "dark" : "light";
    if (nextScheme === currentScheme) return;
    currentScheme = nextScheme;
    if (!hasLoadedSkinState && preservedHandoffDom) return;
    applyCompositeVisuals();
  });
  if (themeSub) disposables.push(themeSub);

  globalThis.addEventListener?.(UPDATED_EVENT, onTweaksUpdated);
  globalThis.addEventListener?.("storage", onWindowStorage);
  getDoc()?.addEventListener?.("visibilitychange", onVisibilityChange);
  getDoc()?.defaultView?.addEventListener?.("focus", onWindowFocus);
  getDoc()?.defaultView?.addEventListener?.("blur", updateWindowActivity);
  disposables.push(watchLowPowerBattery((low) => {
    if (disposed) return;
    lowPower = low;
    updateWindowActivity();
    notifySubscribers();
  }));
  // Runtime preference switches (reduced-motion media query, connection
  // saveData) must re-run the single freeze computation in
  // updateWindowActivity, or data-ekdp-motion-frozen goes stale.
  disposables.push(watchMotionPreference(() => {
    if (disposed) return;
    updateWindowActivity();
  }));
  updateWindowActivity();
  void probeHostVibrancy();

  await reloadFromStorage();
  if (disposed) return { status: "disposed", dispose };

  if (ctx?.rightPanel?.mount) {
    panelHandle = ctx.rightPanel.mount({
      title: "外观与皮肤",
      render: createStudioPanelRenderer(runtime),
    });
    if (ctx?.plugin?.surface === "popout") {
      panelHandle.open?.();
    } else if (ctx?.entry?.add) {
      const entrySub = ctx.entry.add({
        id: "skin-studio",
        title: "外观与皮肤",
        icon: PALETTE_ICON_PATH,
        open: () => runtime.openStudio("gallery"),
      });
      if (entrySub) disposables.push(entrySub);
    }
  }

  if (ctx?.ui?.mount && ctx?.plugin?.surface !== "popout") {
    floatingHandle = ctx.ui.mount("floating", createFloatingSkinRenderer(runtime));
  }

  if (ctx?.commands?.register) {
    const registerCmd = async (id, title, run) => {
      if (disposed) return;
      try {
        const sub = await ctx.commands.register(id, { title, run });
        if (disposed) {
          void ctx.commands?.unregister?.(id)?.catch?.(() => {});
          return;
        }
        if (typeof sub?.dispose === "function") {
          disposables.push(sub);
        } else {
          disposables.push(() => {
            void ctx.commands?.unregister?.(id)?.catch?.(() => {});
          });
        }
      } catch {
        // command registration is optional when capability not granted
      }
    };
    await Promise.all([
      registerCmd(COMMAND_OPEN, "打开外观与皮肤工坊", () => {
        runtime.openStudio("gallery");
        return { opened: true };
      }),
      registerCmd(COMMAND_RESET, "恢复官方默认皮肤（安全重置）", async () => {
        await runtime.resetToOfficial();
        return { skinId: OFFICIAL_SKIN_ID };
      }),
      registerCmd(COMMAND_CYCLE, "切换到下一套皮肤", async () => {
        const next = await runtime.cycleSkin();
        return { skinId: next.id, name: next.name };
      }),
      registerCmd(COMMAND_TOGGLE_SWITCHER, "显示或隐藏快捷换肤钮", async () => {
        const nextMode = preferences.quickSwitcherMode === "hidden" ? "always" : "hidden";
        await runtime.updatePreferences({ quickSwitcherMode: nextMode });
        return { quickSwitcherMode: nextMode };
      }),
    ]);
  }

  return { status: "active", dispose, runtime };
}

import { DEFAULT_CONFIG, buildCompositeStylesheet, normalizeConfig } from "../model/css-plan.js";
import { sanitizeHex } from "../model/contrast.js";
import { computeSkinHotVars } from "../model/skin-css.js";
import { BUILTIN_SKINS, findSkinById } from "../model/skin-presets.js";
import {
  DEFAULT_PREFERENCES,
  OFFICIAL_SKIN_ID,
  normalizePreferences,
  normalizeSkin,
} from "../model/skin-schema.js";
import { collectSkinBlobIds, createBlobAssetManager } from "../services/blob-assets.js";
import {
  applySkinHotVars,
  clearSemanticAnchors,
  clearSkinHotVars,
  createHostStyleManager,
  detectHostScheme,
  isDocumentHidden,
  notifyHostThemeSync,
  probeSemanticAnchors,
  setTweaksSidebarTidyState,
  syncSemanticAnchors,
  syncSkinRootAttributes,
  tidyHeaderSafe,
} from "../services/host-style.js";
import {
  deleteCustomSkinFromStorage,
  isRelevantStorageEvent,
  readConfigFromStorage,
  readSkinStateFromStorage,
  saveCustomSkinToStorage,
  writeConfigPatchToStorage,
  writeSkinStateMeta,
} from "../services/settings-store.js";
import { createSoundEngine } from "../services/sound-engine.js";
import { createBackdropManager, createComposerEffectManager, createFloatingSkinRenderer } from "../ui/floating-layer.js";
import { createStudioPanelRenderer } from "../ui/studio-panel.js";
import { safeQuery } from "../utils/dom.js";

export const UPDATED_EVENT = "ekdp-tweaks:updated";
export const SKIN_STATE_EVENT = "ekdp-tweaks:skin-state";
export const COMMAND_OPEN = "kimicode-plus.tweaks.open";
export const COMMAND_RESET = "kimicode-plus.tweaks.reset";
export const COMMAND_CYCLE = "kimicode-plus.tweaks.cycle";
export const COMMAND_TOGGLE_SWITCHER = "kimicode-plus.tweaks.toggle-switcher";

const PALETTE_ICON_PATH = "M12 2a10 10 0 0 0 0 20 1.8 1.8 0 0 0 1.8-1.8c0-.5-.2-.9-.5-1.2a1.8 1.8 0 0 1 1.3-3h2.1A5.3 5.3 0 0 0 22 10.7C22 5.9 17.5 2 12 2zm-5.5 9a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm3-4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm5 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm3 4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z";
const TIDY_OBSERVER_DELAY_MS = 120;
const ANCHOR_OBSERVER_DELAY_MS = 180;

const PLUGIN_OWNED_SELECTOR = '[data-ekdp-skin-studio="1"], [data-ekdp-skin-backdrop="1"], [data-ekdp-composer-fx], #ekdp-floating-layer, .ekdp-slot-floating';
const STREAMING_CONTENT_SELECTOR = ".chat-messages, .msg-list, .message-list, .turns, .turn-list, .a-msg, .u-turn, .u-bub, .q-bub, pre, code";

function isHeaderRecord(records, observedParent, observedHeader) {
  if (!records || records.length === 0) return true;
  if (!observedParent) return true;
  const allParentOnly = records.every((record) => {
    if (record.target !== observedParent) return false;
    const touched = [...(record.addedNodes || []), ...(record.removedNodes || [])];
    return !touched.some((node) => node === observedHeader || node?.matches?.(".ch"));
  });
  return !allParentOnly;
}

function getSkinBlobKey(skin) {
  if (!skin || skin.id === OFFICIAL_SKIN_ID) return "";
  const ids = [...collectSkinBlobIds(skin)].sort();
  return ids.join("|");
}

export async function activateTweaks(ctx) {
  let disposed = false;
  let tidyObserver = null;
  let observedHeader = null;
  let observedParent = null;
  let observedMountRoot = null;
  let tidyTimer = null;
  let anchorObserver = null;
  let anchorTimer = null;
  let hotVarRafId = null;
  let pendingHotVars = null;
  let pendingVisibilityCheck = false;
  let storageReloadQueued = false;

  let config = { ...DEFAULT_CONFIG };
  let activeSkinId = OFFICIAL_SKIN_ID;
  let customSkins = [];
  let preferences = { ...DEFAULT_PREFERENCES, favoriteSkinIds: [] };
  let previewSkin = null;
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
  const styleManager = createHostStyleManager(getDoc);
  const backdropManager = createBackdropManager(getDoc);
  const composerFxManager = createComposerEffectManager(getDoc);
  const blobAssets = createBlobAssetManager(ctx);
  const soundEngine = createSoundEngine();
  const disposables = [];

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

  function notifySubscribers() {
    for (const listener of [...subscribers]) {
      try { listener(); } catch {}
    }
    const active = getEffectiveSkin();
    globalThis.dispatchEvent?.(
      new CustomEvent(SKIN_STATE_EVENT, {
        detail: {
          skinId: active.id,
          skinName: active.name,
          isPreview: Boolean(previewSkin),
          quickSwitcherMode: preferences.quickSwitcherMode,
        },
      }),
    );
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
      if (disposed) return;
      const vars = pendingHotVars;
      pendingHotVars = null;
      applySkinHotVars(getDoc(), vars);
    };
    if (typeof globalThis.requestAnimationFrame === "function") {
      hotVarRafId = globalThis.requestAnimationFrame(flush);
    } else {
      flush();
    }
  }

  function stopTidyObserver() {
    if (tidyTimer) {
      clearTimeout(tidyTimer);
      tidyTimer = null;
    }
    if (tidyObserver) {
      tidyObserver.disconnect();
      tidyObserver = null;
    }
    observedHeader = null;
    observedParent = null;
    observedMountRoot = null;
    pendingVisibilityCheck = false;
  }

  function stopAnchorObserver() {
    if (anchorTimer) {
      clearTimeout(anchorTimer);
      anchorTimer = null;
    }
    if (anchorObserver) {
      anchorObserver.disconnect();
      anchorObserver = null;
    }
  }

  function syncSidebarTidy() {
    const doc = getDoc();
    if (disposed || !doc?.documentElement) return;
    if (!config.sidebarTidy) {
      pendingVisibilityCheck = false;
      setTweaksSidebarTidyState(doc, false);
      return;
    }
    if (isDocumentHidden(doc)) {
      pendingVisibilityCheck = true;
      return;
    }
    pendingVisibilityCheck = false;
    setTweaksSidebarTidyState(doc, tidyHeaderSafe(doc));
  }

  function createTidyObserver() {
    if (typeof MutationObserver !== "function") return null;
    return new MutationObserver((records) => {
      if (disposed || !config.sidebarTidy) {
        stopTidyObserver();
        return;
      }
      const doc = getDoc();
      if (isDocumentHidden(doc)) {
        pendingVisibilityCheck = true;
        return;
      }
      if (observedMountRoot) {
        if (!safeQuery(doc, "aside.side .ch") && !safeQuery(doc, "aside.side")) return;
        syncSidebarTidy();
        rebindTidyObserverTarget();
        return;
      }
      if (!observedHeader && observedParent && safeQuery(doc, "aside.side .ch")) {
        syncSidebarTidy();
        rebindTidyObserverTarget();
        return;
      }
      if (!isHeaderRecord(records, observedParent, observedHeader)) return;
      scheduleTidyCheck();
    });
  }

  function rebindTidyObserverTarget() {
    const doc = getDoc();
    if (disposed || !config.sidebarTidy || !doc?.documentElement || typeof MutationObserver !== "function") return;
    const nextHeader = safeQuery(doc, "aside.side .ch");
    const candidateParent = nextHeader?.parentElement || safeQuery(doc, "aside.side");
    const nextParent = candidateParent && candidateParent !== doc.body && candidateParent !== doc.documentElement
      ? candidateParent
      : null;
    const nextMountRoot = !nextHeader && !nextParent ? (doc.body || doc.documentElement) : null;

    if (
      tidyObserver
      && observedHeader === nextHeader
      && observedParent === nextParent
      && observedMountRoot === nextMountRoot
      && (!observedHeader || observedHeader.isConnected)
      && (!observedParent || observedParent.isConnected)
      && (!observedMountRoot || observedMountRoot.isConnected !== false)
    ) {
      return;
    }

    if (tidyObserver) {
      tidyObserver.disconnect();
      tidyObserver = null;
    }
    observedHeader = nextHeader;
    observedParent = nextParent;
    observedMountRoot = nextMountRoot;

    tidyObserver = createTidyObserver();
    if (!tidyObserver) return;

    if (observedMountRoot) {
      tidyObserver.observe(observedMountRoot, { childList: true, subtree: true });
      return;
    }
    if (observedParent) {
      tidyObserver.observe(observedParent, observedHeader ? { childList: true } : { childList: true, subtree: true });
    }
    if (observedHeader) {
      tidyObserver.observe(observedHeader, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["class", "style", "hidden", "aria-hidden"],
      });
    }
  }

  function scheduleTidyCheck() {
    const doc = getDoc();
    if (disposed || !config.sidebarTidy) return;
    if (isDocumentHidden(doc)) {
      pendingVisibilityCheck = true;
      if (tidyTimer) { clearTimeout(tidyTimer); tidyTimer = null; }
      return;
    }
    if (tidyTimer) return;
    tidyTimer = setTimeout(() => {
      tidyTimer = null;
      if (disposed || !config.sidebarTidy) return;
      if (isDocumentHidden(getDoc())) {
        pendingVisibilityCheck = true;
        return;
      }
      syncSidebarTidy();
      rebindTidyObserverTarget();
    }, TIDY_OBSERVER_DELAY_MS);
  }

  function syncTidyObserver() {
    const doc = getDoc();
    if (disposed || !doc?.documentElement) return;
    if (!config.sidebarTidy) {
      stopTidyObserver();
      setTweaksSidebarTidyState(doc, false);
      return;
    }
    syncSidebarTidy();
    rebindTidyObserverTarget();
  }

  // Fast O(1) first-line MutationObserver filter:
  // ignores text/characterData, plugin-owned nodes, and streaming message updates once in chat route.
  function shouldIgnoreAnchorRecords(records) {
    if (!Array.isArray(records) || records.length === 0) return true;
    const inChat = anchorReport.route === "chat";
    for (let i = 0; i < records.length; i += 1) {
      const target = records[i]?.target;
      if (!target || target.nodeType !== 1) continue;
      if (typeof target.closest !== "function") return false;
      if (target.closest(PLUGIN_OWNED_SELECTOR)) continue;
      if (inChat && target.closest(STREAMING_CONTENT_SELECTOR)) continue;
      return false;
    }
    return true;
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

    if (skinActive) {
      anchorReport = syncSemanticAnchors(doc, { enabled: true });
    }

    if (!anchorObserver && typeof MutationObserver === "function") {
      const targetRoot = safeQuery(doc, "#app") || safeQuery(doc, ".app") || doc.body;
      if (!targetRoot) return;
      anchorObserver = new MutationObserver((records) => {
        if (disposed || isDocumentHidden(getDoc())) return;
        if (shouldIgnoreAnchorRecords(records)) return;
        if (anchorTimer) return;
        anchorTimer = setTimeout(() => {
          anchorTimer = null;
          if (disposed) return;
          const eff = getEffectiveSkin();
          if (eff.id !== OFFICIAL_SKIN_ID) {
            anchorReport = syncSemanticAnchors(getDoc(), { enabled: true });
          }
          if (preferences.composerEffect !== "none") {
            composerFxManager.sync(preferences.composerEffect);
          }
        }, ANCHOR_OBSERVER_DELAY_MS);
      });
      anchorObserver.observe(targetRoot, { childList: true, subtree: true });
    }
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
    if (status.includes("approv") || status.includes("wait") || session.pendingApproval || session.needsApproval) return "approval";
    if (status.includes("error") || status.includes("fail")) return "error";
    if (status.includes("run") || status.includes("stream") || status.includes("busy") || status.includes("active")) return "running";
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
      && ctx?.sessions?.watch,
    );
    if (!shouldWatch) {
      stopSessionSoundWatcher();
      return;
    }
    if (sessionWatchStop) return;
    try {
      sessionWatchStop = ctx.sessions.watch((event) => {
        if (event?.sessions || Array.isArray(event)) handleSessionSnapshot(event);
        else if (event?.session) handleSessionSnapshot([event.session]);
      });
    } catch {
      sessionWatchStop = null;
    }
  }

  function applyCompositeVisuals({ notify = true } = {}) {
    if (disposed) return;
    const doc = getDoc();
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
    composerFxManager.sync(result.composerEffect);
    syncTidyObserver();
    syncAnchorObserver(result.skinActive, result.composerEffect);
    syncSessionSoundWatcher();
    if (skinPolarityChanged || (cssChanged && result.skinActive)) {
      notifyHostThemeSync(doc);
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
    const [{ config: nextCfg }, skinState] = await Promise.all([
      readConfigFromStorage(ctx, { fallbackCustomAccentHex: lastValidCustomHex }),
      readSkinStateFromStorage(ctx),
    ]);
    if (disposed || seq !== loadSeq) return;
    const cleanHex = sanitizeHex(nextCfg.customAccentHex);
    if (cleanHex) lastValidCustomHex = cleanHex;
    config = nextCfg;
    activeSkinId = skinState.activeSkinId;
    preferences = skinState.preferences;
    customSkins = skinState.customSkins;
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

  function onVisibilityChange() {
    if (disposed) return;
    const doc = getDoc();
    if (isDocumentHidden(doc)) {
      if (tidyTimer) { clearTimeout(tidyTimer); tidyTimer = null; }
      if (config.sidebarTidy) pendingVisibilityCheck = true;
      if (preferences.composerEffect !== "none") {
        composerFxManager.sync(preferences.composerEffect);
      }
      return;
    }
    if (config.sidebarTidy && (pendingVisibilityCheck || !observedHeader?.isConnected)) {
      pendingVisibilityCheck = false;
      syncSidebarTidy();
      rebindTidyObserverTarget();
    }
    const eff = getEffectiveSkin();
    if (eff.id !== OFFICIAL_SKIN_ID) {
      anchorReport = syncSemanticAnchors(doc, { enabled: true });
    }
    if (preferences.composerEffect !== "none") {
      composerFxManager.sync(preferences.composerEffect);
    }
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
      };
    },
    getAllSkins,
    hasBlobApi: () => blobAssets.hasBlobApi(),
    getActiveBlobUrlCount: () => blobAssets.getActiveBlobUrlCount(),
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
      const nextBlobKey = getSkinBlobKey(getEffectiveSkin());
      if (nextBlobKey === lastResolvedBlobKey) {
        applyCompositeVisuals();
      } else {
        void refreshActiveAssetsAndApply();
      }
    },
    async selectSkin(skinId) {
      cancelHotVarRaf();
      const target = findSkinById(skinId, customSkins);
      activeSkinId = target.id;
      previewSkin = null;
      await writeSkinStateMeta(ctx, {
        activeSkinId,
        preferences,
        customSkinIds: customSkins.map((s) => s.id),
      }).catch(() => {});
      await refreshActiveAssetsAndApply();
    },
    async resetToOfficial() {
      cancelHotVarRaf();
      previewSkin = null;
      activeSkinId = OFFICIAL_SKIN_ID;
      await writeSkinStateMeta(ctx, {
        activeSkinId: OFFICIAL_SKIN_ID,
        preferences,
        customSkinIds: customSkins.map((s) => s.id),
      }).catch(() => {});
      await refreshActiveAssetsAndApply();
    },
    async cycleSkin() {
      const all = getAllSkins();
      const idx = all.findIndex((s) => s.id === activeSkinId);
      const next = all[(idx + 1) % all.length] || all[0];
      await runtime.selectSkin(next.id);
      return next;
    },
    async updatePreferences(patch) {
      preferences = normalizePreferences({ ...preferences, ...patch });
      await writeSkinStateMeta(ctx, {
        activeSkinId,
        preferences,
        customSkinIds: customSkins.map((s) => s.id),
      }).catch(() => {});
      applyCompositeVisuals();
    },
    async toggleFavorite(skinId) {
      const set = new Set(preferences.favoriteSkinIds || []);
      if (set.has(skinId)) set.delete(skinId);
      else set.add(skinId);
      await runtime.updatePreferences({ favoriteSkinIds: [...set] });
    },
    async updateTweaksConfig(patch) {
      config = normalizeConfig({ ...config, ...patch }, { fallbackCustomAccentHex: lastValidCustomHex });
      if (sanitizeHex(config.customAccentHex)) lastValidCustomHex = sanitizeHex(config.customAccentHex);
      await writeConfigPatchToStorage(ctx, patch).catch(() => {});
      applyCompositeVisuals();
    },
    async saveCustomSkin(skin, { activate = true } = {}) {
      cancelHotVarRaf();
      const existingIds = customSkins.map((s) => s.id);
      const { skin: saved, index } = await saveCustomSkinToStorage(ctx, skin, {
        activeSkinId,
        preferences,
        customSkinIds: existingIds,
        activate,
      });
      const map = new Map(customSkins.map((s) => [s.id, s]));
      map.set(saved.id, saved);
      customSkins = index.map((id) => map.get(id)).filter(Boolean);
      if (activate) {
        activeSkinId = saved.id;
        previewSkin = null;
      }
      await refreshActiveAssetsAndApply();
      void runtime.refreshDiagnostics();
      return saved;
    },
    async deleteCustomSkin(skinId) {
      const existingIds = customSkins.map((s) => s.id);
      const nextIds = await deleteCustomSkinFromStorage(ctx, skinId, {
        activeSkinId,
        preferences,
        customSkinIds: existingIds,
      });
      const map = new Map(customSkins.map((s) => [s.id, s]));
      map.delete(skinId);
      customSkins = nextIds.map((id) => map.get(id)).filter(Boolean);
      if (activeSkinId === skinId) {
        activeSkinId = OFFICIAL_SKIN_ID;
        previewSkin = null;
      }
      await refreshActiveAssetsAndApply();
      void runtime.refreshDiagnostics();
    },
    async uploadAsset(file, kind, prefix) {
      const uploaded = await blobAssets.uploadAssetFile(file, kind, prefix);
      void runtime.refreshDiagnostics();
      return uploaded;
    },
    async importSkinZip(file) {
      const result = await blobAssets.importSkinZipFile(file);
      const saved = await runtime.saveCustomSkin(result.skin, { activate: true });
      return { skin: saved, importedMediaCount: result.importedMediaCount };
    },
    async exportSkinZip(skin) {
      return blobAssets.exportSkinAsZip(skin);
    },
    async cleanupOrphans() {
      const out = await blobAssets.cleanupOrphanBlobs(customSkins);
      await runtime.refreshDiagnostics();
      return out;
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

  function dispose() {
    if (disposed) return;
    disposed = true;
    cancelHotVarRaf();
    stopTidyObserver();
    stopAnchorObserver();
    stopSessionSoundWatcher();
    for (const d of disposables) {
      try { d?.dispose?.(); } catch {}
    }
    disposables.length = 0;
    try { floatingHandle?.dispose?.(); } catch {}
    try { panelHandle?.dispose?.(); } catch {}
    floatingHandle = null;
    panelHandle = null;
    globalThis.removeEventListener?.(UPDATED_EVENT, onTweaksUpdated);
    globalThis.removeEventListener?.("storage", onWindowStorage);
    getDoc()?.removeEventListener?.("visibilitychange", onVisibilityChange);
    setTweaksSidebarTidyState(getDoc(), false);
    clearSkinHotVars(getDoc());
    clearSemanticAnchors(getDoc());
    syncSkinRootAttributes(getDoc(), { active: false, composerEffect: "none" });
    composerFxManager.remove();
    backdropManager.remove();
    styleManager.removeStylesheet();
    notifyHostThemeSync(getDoc());
    blobAssets.dispose();
    soundEngine.dispose();
    subscribers.clear();
  }

  ctx?.onDispose?.(dispose);
  if (disposed) return { status: "disposed", dispose };

  const themeSub = ctx?.ui?.onThemeChange?.((theme) => {
    const nextScheme = theme?.scheme === "dark" ? "dark" : "light";
    if (nextScheme === currentScheme) return;
    currentScheme = nextScheme;
    applyCompositeVisuals();
  });
  if (themeSub) disposables.push(themeSub);

  globalThis.addEventListener?.(UPDATED_EVENT, onTweaksUpdated);
  globalThis.addEventListener?.("storage", onWindowStorage);
  getDoc()?.addEventListener?.("visibilitychange", onVisibilityChange);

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
    await registerCmd(COMMAND_OPEN, "打开外观与皮肤工坊", () => {
      runtime.openStudio("gallery");
      return { opened: true };
    });
    await registerCmd(COMMAND_RESET, "恢复官方默认皮肤（安全重置）", async () => {
      await runtime.resetToOfficial();
      return { skinId: OFFICIAL_SKIN_ID };
    });
    await registerCmd(COMMAND_CYCLE, "切换到下一套皮肤", async () => {
      const next = await runtime.cycleSkin();
      return { skinId: next.id, name: next.name };
    });
    await registerCmd(COMMAND_TOGGLE_SWITCHER, "显示或隐藏快捷换肤钮", async () => {
      const nextMode = preferences.quickSwitcherMode === "hidden" ? "always" : "hidden";
      await runtime.updatePreferences({ quickSwitcherMode: nextMode });
      return { quickSwitcherMode: nextMode };
    });
  }

  return { status: "active", dispose, runtime };
}

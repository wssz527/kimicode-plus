import { DEFAULT_CONFIG, buildStylesheet, normalizeConfig } from "../model/css-plan.js";
import { sanitizeHex } from "../model/contrast.js";
import {
  createHostStyleManager,
  isDocumentHidden,
  setTweaksSidebarTidyState,
  tidyHeaderSafe,
} from "../services/host-style.js";
import { isRelevantStorageEvent, readConfigFromStorage } from "../services/settings-store.js";

export const UPDATED_EVENT = "ekdp-tweaks:updated";
const TIDY_OBSERVER_DELAY_MS = 120;

function safeQuery(root, selector) {
  if (!root || typeof root.querySelector !== "function") return null;
  try {
    return root.querySelector(selector);
  } catch {
    return null;
  }
}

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

export async function activateTweaks(ctx) {
  let disposed = false;
  let tidyObserver = null;
  let observedHeader = null;
  let observedParent = null;
  let observedMountRoot = null;
  let tidyTimer = null;
  let pendingVisibilityCheck = false;
  let storageReloadQueued = false;
  let config = { ...DEFAULT_CONFIG };
  let lastValidCustomHex = "";
  let loadSeq = 0;
  let previewOwner;

  const getDoc = () => globalThis.document;
  const styleManager = createHostStyleManager(getDoc);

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
    const safe = tidyHeaderSafe(doc);
    setTweaksSidebarTidyState(doc, safe);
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
        if (!safeQuery(doc, "aside.side .ch") && !safeQuery(doc, "aside.side")) {
          return;
        }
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
    ) {
      if (
        (!observedHeader || observedHeader.isConnected)
        && (!observedParent || observedParent.isConnected)
        && (!observedMountRoot || observedMountRoot.isConnected !== false)
      ) {
        return;
      }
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
      tidyObserver.observe(
        observedParent,
        observedHeader ? { childList: true } : { childList: true, subtree: true },
      );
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
      if (tidyTimer) {
        clearTimeout(tidyTimer);
        tidyTimer = null;
      }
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

  function applyConfig(nextConfig) {
    if (disposed) return;
    const normalized = normalizeConfig(nextConfig, { fallbackCustomAccentHex: lastValidCustomHex });
    const cleanHex = sanitizeHex(normalized.customAccentHex);
    if (cleanHex) lastValidCustomHex = cleanHex;
    config = normalized;
    const css = buildStylesheet(config);
    styleManager.applyStylesheet(css);
    syncTidyObserver();
  }

  async function reloadFromStorage() {
    const seq = ++loadSeq;
    const { config: next } = await readConfigFromStorage(ctx, { fallbackCustomAccentHex: lastValidCustomHex });
    if (disposed || seq !== loadSeq) return;
    applyConfig(next);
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
      if (tidyTimer) {
        clearTimeout(tidyTimer);
        tidyTimer = null;
      }
      if (config.sidebarTidy) pendingVisibilityCheck = true;
      return;
    }
    if (config.sidebarTidy && (pendingVisibilityCheck || !observedHeader?.isConnected)) {
      pendingVisibilityCheck = false;
      syncSidebarTidy();
      rebindTidyObserverTarget();
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    stopTidyObserver();
    globalThis.removeEventListener?.(UPDATED_EVENT, onTweaksUpdated);
    globalThis.removeEventListener?.("storage", onWindowStorage);
    getDoc()?.removeEventListener?.("visibilitychange", onVisibilityChange);
    setTweaksSidebarTidyState(getDoc(), false);
    styleManager.removeStylesheet();
  }

  ctx?.onDispose?.(dispose);
  if (disposed) return { status: "disposed", dispose };

  globalThis.addEventListener?.(UPDATED_EVENT, onTweaksUpdated);
  globalThis.addEventListener?.("storage", onWindowStorage);
  getDoc()?.addEventListener?.("visibilitychange", onVisibilityChange);

  await reloadFromStorage();
  if (disposed) return { status: "disposed", dispose };

  return { status: "active", dispose };
}

import { OFFICIAL_SKIN_ID } from "../model/skin-schema.js";
import { getHostDomObserver, observeHostDom } from "./host-observer.js";
import { SKIN_HOT_VAR_NAMES } from "../model/skin-css.js";
import { removeCssVar, safeQuery, safeQueryAll, safeQueryFirst, setCssVar } from "../utils/dom.js";

export const STYLE_ATTR = "data-ekdp-tweaks";
export const STYLE_ATTR_VALUE = "1";
export const STYLE_OWNER_ATTR = "data-ekdp-tweaks-owner";
export const ROOT_OWNER_ATTR = "data-ekdp-tweaks-root-owner";
export const MONITOR_SIDEBAR_TIDY_CLASS = "ksb-sidebar-tidy";

const OWNER_SEQ_KEY = Symbol.for("ekdp.tweaks-owner-seq.v1");

export function nextTweaksOwnerId() {
  const next = (Number(globalThis[OWNER_SEQ_KEY]) || 0) + 1;
  globalThis[OWNER_SEQ_KEY] = next;
  return `tweaks-${next}`;
}

export function isOwnedTweaksNode(node, ownerId) {
  if (!node) return false;
  if (!ownerId) return true;
  const current = node.getAttribute?.(STYLE_OWNER_ATTR);
  return !current || current === ownerId;
}

export function claimRootOwner(doc = globalThis.document, ownerId = "") {
  const root = doc?.documentElement;
  if (!root || !ownerId) return;
  if (root.getAttribute?.(ROOT_OWNER_ATTR) !== ownerId) {
    root.setAttribute?.(ROOT_OWNER_ATTR, ownerId);
  }
}

export function isRootOwner(doc = globalThis.document, ownerId = "") {
  const root = doc?.documentElement;
  if (!root || !ownerId) return true;
  const current = root.getAttribute?.(ROOT_OWNER_ATTR);
  return !current || current === ownerId;
}

export function clearRootOwner(doc = globalThis.document, ownerId = "") {
  const root = doc?.documentElement;
  if (!root || !isRootOwner(doc, ownerId)) return;
  if (root.hasAttribute?.(ROOT_OWNER_ATTR)) {
    root.removeAttribute?.(ROOT_OWNER_ATTR);
  }
}
export const SIDEBAR_TIDY_OWNERS_ATTR = "data-ekdp-sidebar-tidy-owners";
export const TWEAKS_OWNER_ID = "tweaks";
export const MONITOR_OWNER_ID = "monitor";

export const SKIN_ACTIVE_ATTR = "data-ekdp-skin-active";
export const SKIN_ID_ATTR = "data-ekdp-skin-id";
export const SKIN_WALLPAPER_ATTR = "data-ekdp-skin-wallpaper";
export const SKIN_EFFECTIVE_SCHEME_ATTR = "data-ekdp-effective-scheme";
export const COMPOSER_EFFECT_ATTR = "data-ekdp-composer-effect";
export const SKIN_ROUTE_ATTR = "data-ekds-route";
export const SKIN_REGION_ATTR = "data-ekds-region";
export const SKIN_PART_ATTR = "data-ekds-part";

export function detectHostScheme(doc = globalThis.document) {
  const root = doc?.documentElement;
  if (root) {
    const cs = root.getAttribute?.("data-color-scheme") || root.getAttribute?.("data-theme") || "";
    if (cs === "dark" || cs === "light") return cs;
    if (root.classList?.contains?.("dark") || root.classList?.contains?.("theme-dark")) return "dark";
    if (root.classList?.contains?.("light") || root.classList?.contains?.("theme-light")) return "light";
  }
  try {
    return globalThis.matchMedia?.("(prefers-color-scheme: dark)")?.matches ? "dark" : "light";
  } catch {
    return "light";
  }
}

// Triggers host UIKit's watchHostTheme without changing the actual scheme value,
// so host <style data-ekd-kit-styles> immediately re-snapshots live CSS tokens
// (preventing stale dark/light snapshots on other plugin cards after skin changes).
export function notifyHostThemeSync(doc = globalThis.document) {
  const root = doc?.documentElement;
  if (!root || typeof root.setAttribute !== "function") return;
  for (const attr of ["data-color-scheme", "data-theme"]) {
    const cur = root.getAttribute?.(attr);
    if (cur !== null && cur !== undefined) {
      root.setAttribute(attr, cur);
      return;
    }
  }
}

const REGION_PROBES = Object.freeze([
  { key: "app-shell", label: "主窗口", selectors: [".app", "#app > div"] },
  { key: "sidebar", label: "左侧栏", selectors: ["aside.side", ".side"] },
  { key: "chat-main", label: "对话主区", selectors: [".con", ".chat-main", "[data-ekd-chat-main]", ".chat"] },
  { key: "chat-header", label: "顶部栏", selectors: ["header.chat-header", ".chat-header"] },
  { key: "messages", label: "消息区", selectors: [".chat-messages", ".msg-list", ".message-list", ".turns", ".turn-list"] },
  { key: "composer", label: "输入框", selectors: [".composer-card", ".composer", ".composer-wrap", ".composer-box", ".composer-shell"] },
  { key: "right-panel", label: "右侧面板", selectors: [".pt-shell", "aside.session-info"] },
]);

const WELCOME_SELECTORS = Object.freeze([".empty-composer", ".empty-drag"]);
const MESSAGE_SELECTORS = Object.freeze([".u-turn", ".a-msg", ".u-bub"]);

// Per-document O(1) anchor element reference cache & applied hot-var cache
const anchorCacheByDoc = new WeakMap();
const hotVarsByDoc = new WeakMap();
let anchorQueryCount = 0;

export function resetAnchorProbeStats() {
  anchorQueryCount = 0;
}

export function getAnchorProbeStats() {
  return { queries: anchorQueryCount };
}

function getDocAnchorCache(doc) {
  let cache = anchorCacheByDoc.get(doc);
  if (!cache) {
    cache = { regions: new Map(), welcomeEl: null, messageEl: null };
    anchorCacheByDoc.set(doc, cache);
  }
  return cache;
}

export function readSidebarTidyOwners(doc = globalThis.document) {
  const raw = doc?.documentElement?.getAttribute?.(SIDEBAR_TIDY_OWNERS_ATTR) || "";
  return new Set(raw.split(",").map((part) => part.trim()).filter(Boolean));
}

export function getSidebarTidyService() {
  try {
    return globalThis[Symbol.for("ekdp.sidebar-tidy.v1")] || null;
  } catch {
    return null;
  }
}

export function detectMonitorSidebarTidy(doc = globalThis.document) {
  const root = doc?.documentElement;
  return Boolean(root?.classList?.contains?.(MONITOR_SIDEBAR_TIDY_CLASS) || readSidebarTidyOwners(doc).has(MONITOR_OWNER_ID));
}

export function detectHostSurfaceSupport(doc = globalThis.document) {
  const matchedSelectors = [];
  const chatMainHit = safeQueryFirst(doc, [".chat-main", "[data-ekd-chat-main]", ".chat", ".con"]);
  const chatMessagesHit = safeQueryFirst(doc, [".chat-messages", ".msg-list", ".message-list", ".turns", ".turn-list", ".a-msg", ".u-turn"]);
  const composerHit = safeQueryFirst(doc, [".composer-card", ".composer", ".composer-wrap", ".composer-box", ".composer-shell"]);
  const sidebarHit = safeQueryFirst(doc, ["aside.side", ".side"]);
  const sidebarHeaderHit = safeQueryFirst(doc, ["aside.side .ch"]);
  const chatHeaderHit = safeQueryFirst(doc, ["header.chat-header", ".chat-header"]);
  const rightPanelHit = safeQueryFirst(doc, [".pt-shell", "aside.session-info"]);
  const welcomeHit = safeQueryFirst(doc, WELCOME_SELECTORS);

  for (const hit of [chatMainHit, chatMessagesHit, composerHit, sidebarHit, sidebarHeaderHit, chatHeaderHit, rightPanelHit]) {
    if (hit) matchedSelectors.push(hit.selector);
  }

  const chatMain = Boolean(chatMainHit);
  const chatMessages = Boolean(chatMessagesHit);
  const composer = Boolean(composerHit);
  const sidebar = Boolean(sidebarHit);
  const sidebarHeader = Boolean(sidebarHeaderHit);
  const chatHeader = Boolean(chatHeaderHit);
  const rightPanel = Boolean(rightPanelHit);
  const welcome = Boolean(welcomeHit);

  const widescreenSupported = chatMain || chatMessages || composer;
  const typographySupported = chatMain || chatMessages;
  const densitySupported = chatMain || chatMessages || sidebar;
  const cornerSupported = composer || chatMain || chatMessages;
  const sidebarTidySupported = sidebar;
  const monitorSidebarTidyActive = detectMonitorSidebarTidy(doc);
  const hostDomObserverReady = typeof getHostDomObserver()?.observe === "function";
  const sidebarTidyServiceReady = typeof getSidebarTidyService()?.sync === "function";

  const missingReasons = {};
  if (!widescreenSupported) {
    missingReasons.widescreen = "当前视图未挂载对话主区或输入框，返回聊天页后将自动按设置生效";
  }
  if (!typographySupported) {
    missingReasons.typography = "当前视图未检测到对话消息容器，返回聊天页后字号将生效";
  }
  if (!sidebarTidySupported) {
    missingReasons.sidebarTidy = "当前视图未检测到左侧栏（aside.side），打开侧栏后才会生效";
  }
  if (!hostDomObserverReady) {
    missingReasons.hostDomObserver = "宿主共享 DOM 观察总线未就绪（需 0.2.23+ 核心），皮肤锚点与样式自愈暂以事件补偿";
  }
  if (!sidebarTidyServiceReady) {
    missingReasons.sidebarTidyService = "宿主侧栏整理共享服务未就绪（需 0.2.23+ 核心），服务可用后会自动生效";
  }

  return {
    chatMain,
    chatMessages,
    composer,
    sidebar,
    sidebarHeader,
    chatHeader,
    rightPanel,
    welcome,
    route: welcome && !chatMessages ? "home" : "chat",
    widescreenSupported,
    typographySupported,
    densitySupported,
    cornerSupported,
    sidebarTidySupported,
    monitorSidebarTidyActive,
    hostDomObserverReady,
    sidebarTidyServiceReady,
    matchedSelectors,
    missingReasons,
  };
}

export function syncSkinRootAttributes(doc = globalThis.document, { active = false, skinId = OFFICIAL_SKIN_ID, wallpaperActive = false, effectiveScheme = "", composerEffect = "none" } = {}) {
  const root = doc?.documentElement;
  if (!root) return;
  if (composerEffect && composerEffect !== "none") {
    if (root.getAttribute?.(COMPOSER_EFFECT_ATTR) !== composerEffect) root.setAttribute?.(COMPOSER_EFFECT_ATTR, composerEffect);
  } else if (root.hasAttribute?.(COMPOSER_EFFECT_ATTR)) {
    root.removeAttribute?.(COMPOSER_EFFECT_ATTR);
  }
  if (!active || !skinId || skinId === OFFICIAL_SKIN_ID) {
    if (root.hasAttribute?.(SKIN_ACTIVE_ATTR)) root.removeAttribute?.(SKIN_ACTIVE_ATTR);
    if (root.hasAttribute?.(SKIN_ID_ATTR)) root.removeAttribute?.(SKIN_ID_ATTR);
    if (root.hasAttribute?.(SKIN_WALLPAPER_ATTR)) root.removeAttribute?.(SKIN_WALLPAPER_ATTR);
    if (root.hasAttribute?.(SKIN_EFFECTIVE_SCHEME_ATTR)) root.removeAttribute?.(SKIN_EFFECTIVE_SCHEME_ATTR);
    if (root.hasAttribute?.(SKIN_ROUTE_ATTR)) root.removeAttribute?.(SKIN_ROUTE_ATTR);
    return;
  }
  if (root.getAttribute?.(SKIN_ACTIVE_ATTR) !== "1") root.setAttribute?.(SKIN_ACTIVE_ATTR, "1");
  if (root.getAttribute?.(SKIN_ID_ATTR) !== skinId) root.setAttribute?.(SKIN_ID_ATTR, skinId);
  if (effectiveScheme && root.getAttribute?.(SKIN_EFFECTIVE_SCHEME_ATTR) !== effectiveScheme) {
    root.setAttribute?.(SKIN_EFFECTIVE_SCHEME_ATTR, effectiveScheme);
  }
  if (wallpaperActive) {
    if (root.getAttribute?.(SKIN_WALLPAPER_ATTR) !== "1") root.setAttribute?.(SKIN_WALLPAPER_ATTR, "1");
  } else if (root.hasAttribute?.(SKIN_WALLPAPER_ATTR)) {
    root.removeAttribute?.(SKIN_WALLPAPER_ATTR);
  }
}

export function applySkinHotVars(doc = globalThis.document, hotVars = null) {
  const root = doc?.documentElement;
  if (!root?.style) return false;
  if (!hotVars) {
    clearSkinHotVars(doc);
    return false;
  }
  let prev = hotVarsByDoc.get(doc);
  if (!prev) {
    prev = new Map();
    hotVarsByDoc.set(doc, prev);
  }
  let mutated = false;
  for (const name of SKIN_HOT_VAR_NAMES) {
    const val = hotVars[name];
    if (val === undefined || val === null) {
      if (prev.has(name)) {
        removeCssVar(root, name);
        prev.delete(name);
        mutated = true;
      }
      continue;
    }
    const strVal = String(val);
    if (prev.get(name) !== strVal) {
      setCssVar(root, name, strVal);
      prev.set(name, strVal);
      mutated = true;
    }
  }
  return mutated;
}

export function clearSkinHotVars(doc = globalThis.document) {
  const root = doc?.documentElement;
  const prev = doc ? hotVarsByDoc.get(doc) : null;
  if (root?.style) {
    for (const name of SKIN_HOT_VAR_NAMES) {
      removeCssVar(root, name);
    }
  }
  if (prev) prev.clear();
}

function resolveRegionWithCache(doc, cache, probe, markAttribute) {
  const cached = cache.regions.get(probe.key);
  if (cached?.element?.isConnected) {
    if (!markAttribute || cached.element.getAttribute?.(SKIN_REGION_ATTR) === probe.key) {
      return cached;
    }
    cached.element.setAttribute?.(SKIN_REGION_ATTR, probe.key);
    return cached;
  }
  anchorQueryCount += 1;
  const hit = safeQueryFirst(doc, probe.selectors);
  if (hit?.element) {
    cache.regions.set(probe.key, hit);
    if (markAttribute && hit.element.getAttribute?.(SKIN_REGION_ATTR) !== probe.key) {
      hit.element.setAttribute?.(SKIN_REGION_ATTR, probe.key);
    }
    return hit;
  }
  cache.regions.delete(probe.key);
  return null;
}

function resolveRouteWithCache(doc, cache) {
  let hasMessages = Boolean(cache.messageEl?.isConnected);
  if (!hasMessages) {
    anchorQueryCount += 1;
    const hit = safeQueryFirst(doc, MESSAGE_SELECTORS);
    cache.messageEl = hit?.element || null;
    hasMessages = Boolean(cache.messageEl);
  }
  if (hasMessages) return "chat";

  let hasWelcome = Boolean(cache.welcomeEl?.isConnected);
  if (!hasWelcome) {
    anchorQueryCount += 1;
    const hit = safeQueryFirst(doc, WELCOME_SELECTORS);
    cache.welcomeEl = hit?.element || null;
    hasWelcome = Boolean(cache.welcomeEl);
  }
  return hasWelcome ? "home" : "chat";
}

export function probeSemanticAnchors(doc = globalThis.document) {
  const report = { route: "chat", regions: [] };
  if (!doc?.documentElement) return report;
  const cache = getDocAnchorCache(doc);
  for (const probe of REGION_PROBES) {
    const hit = resolveRegionWithCache(doc, cache, probe, false);
    report.regions.push({
      key: probe.key,
      label: probe.label,
      matched: Boolean(hit),
      selector: hit?.selector || "",
    });
  }
  report.route = resolveRouteWithCache(doc, cache);
  return report;
}

export function syncSemanticAnchors(doc = globalThis.document, { enabled = false } = {}) {
  const report = { route: "chat", regions: [] };
  if (!doc?.documentElement) return report;
  if (!enabled) {
    clearSemanticAnchors(doc);
    return report;
  }

  const cache = getDocAnchorCache(doc);
  for (const probe of REGION_PROBES) {
    const hit = resolveRegionWithCache(doc, cache, probe, true);
    report.regions.push({
      key: probe.key,
      label: probe.label,
      matched: Boolean(hit),
      selector: hit?.selector || "",
    });
  }

  const route = resolveRouteWithCache(doc, cache);
  report.route = route;
  if (doc.documentElement.getAttribute?.(SKIN_ROUTE_ATTR) !== route) {
    doc.documentElement.setAttribute?.(SKIN_ROUTE_ATTR, route);
  }
  return report;
}

export function clearSemanticAnchors(doc = globalThis.document) {
  if (!doc) return;
  const cache = anchorCacheByDoc.get(doc);
  if (cache) {
    for (const entry of cache.regions.values()) {
      entry?.element?.removeAttribute?.(SKIN_REGION_ATTR);
    }
    cache.regions.clear();
    cache.welcomeEl = null;
    cache.messageEl = null;
  }
  doc.documentElement?.removeAttribute?.(SKIN_ROUTE_ATTR);
  for (const node of safeQueryAll(doc, `[${SKIN_REGION_ATTR}]`)) {
    node.removeAttribute?.(SKIN_REGION_ATTR);
  }
  for (const node of safeQueryAll(doc, `[${SKIN_PART_ATTR}]`)) {
    node.removeAttribute?.(SKIN_PART_ATTR);
  }
}

export function createHostStyleManager(docProvider = () => globalThis.document, { ownerId = nextTweaksOwnerId() } = {}) {
  let styleEl = null;
  let headObserver = null;
  let mountedCss = "";
  let observerTarget = null;

  function isStyleMounted() {
    const doc = docProvider();
    return Boolean(doc?.head && styleEl && styleEl.isConnected && styleEl.parentNode === doc.head);
  }

  function hasExistingNonEmptyStylesheet() {
    const doc = docProvider();
    if (!doc?.head) return false;
    const node = isStyleMounted() ? styleEl : safeQuery(doc.head, `style[${STYLE_ATTR}="${STYLE_ATTR_VALUE}"]`);
    return Boolean(node && typeof node.textContent === "string" && node.textContent.trim().length > 0);
  }

  function claimExistingStylesheet() {
    const doc = docProvider();
    if (!doc?.head) return null;
    const existing = safeQuery(doc.head, `style[${STYLE_ATTR}="${STYLE_ATTR_VALUE}"]`);
    if (existing && existing.parentNode === doc.head) {
      styleEl = existing;
      styleEl.setAttribute?.(STYLE_OWNER_ATTR, ownerId);
      mountedCss = typeof existing.textContent === "string" ? existing.textContent : "";
      return styleEl;
    }
    return null;
  }

  // Keep our stylesheet after host UIKit's <style data-ekd-kit-styles> so skin
  // tokens win the cascade: the host rebuilds that node on re-entry and the
  // fresh node can land after ours. Only our node ever gets re-appended.
  function isStyleTrailing(doc) {
    if (!styleEl || styleEl.parentNode !== doc?.head) return false;
    const kitStyle = safeQuery(doc.head, "style[data-ekd-kit-styles]");
    if (!kitStyle || kitStyle === styleEl) return true;
    if (typeof styleEl.compareDocumentPosition === "function") {
      return Boolean(styleEl.compareDocumentPosition(kitStyle) & 2); // PRECEDING: kit before ours
    }
    const children = [...(doc.head.children || [])];
    return children.indexOf(kitStyle) < children.indexOf(styleEl);
  }

  function ensureMounted() {
    const doc = docProvider();
    if (!doc?.head || !isRootOwner(doc, ownerId)) return null;
    const node = ensureStyleElement();
    if (node && node.textContent !== mountedCss) node.textContent = mountedCss;
    if (observerTarget !== doc.head) {
      headObserver?.();
      headObserver = null;
      observerTarget = null;
      // The style node deliberately carries no data-ekdp-managed marker: the
      // host bus drops records whose changed nodes are all managed, which
      // would silence exactly the external-removal event this guard heals.
      // Record the target only after a successful subscription: a failed attempt
      // (bus briefly unavailable) stays retryable on the next ensureMounted call
      // and never registers twice.
      const dispose = observeHostDom({ target: doc.head, childList: true }, () => {
        const currentDoc = docProvider();
        if (!isRootOwner(currentDoc, ownerId)) return;
        if (styleEl && !isOwnedTweaksNode(styleEl, ownerId)) return;
        if (!isStyleMounted() || !isStyleTrailing(currentDoc)) ensureMounted();
      });
      if (dispose) {
        headObserver = dispose;
        observerTarget = doc.head;
      }
    }
    return node;
  }

  function ensureStyleElement() {
    const doc = docProvider();
    if (!doc?.head) return null;
    if (!styleEl || !styleEl.isConnected || styleEl.parentNode !== doc.head) {
      const existing = safeQuery(doc.head, `style[${STYLE_ATTR}="${STYLE_ATTR_VALUE}"]`);
      if (existing && existing.parentNode === doc.head) {
        styleEl = existing;
      } else {
        styleEl = doc.createElement("style");
        styleEl.setAttribute(STYLE_ATTR, STYLE_ATTR_VALUE);
        doc.head.append(styleEl);
      }
    }
    styleEl.setAttribute?.(STYLE_OWNER_ATTR, ownerId);
    if (!isStyleTrailing(doc)) doc.head.append(styleEl);
    return styleEl;
  }

  function applyStylesheet(css) {
    mountedCss = typeof css === "string" ? css : "";
    return ensureMounted();
  }

  function detachObserver() {
    headObserver?.();
    headObserver = null;
    observerTarget = null;
  }

  function removeStylesheet() {
    const doc = docProvider();
    mountedCss = "";
    detachObserver();
    if (styleEl) {
      if (isOwnedTweaksNode(styleEl, ownerId)) {
        styleEl.remove?.();
      }
      styleEl = null;
    }
    if (doc?.head?.querySelectorAll) {
      try {
        for (const stale of doc.head.querySelectorAll(`style[${STYLE_ATTR}="${STYLE_ATTR_VALUE}"]`)) {
          if (isOwnedTweaksNode(stale, ownerId)) {
            stale.remove?.();
          }
        }
      } catch {
        // ignore query errors on minimal test documents
      }
    }
  }

  return {
    ownerId,
    isStyleMounted,
    hasExistingNonEmptyStylesheet,
    claimExistingStylesheet,
    ensureStyleElement,
    applyStylesheet,
    detachObserver,
    removeStylesheet,
  };
}

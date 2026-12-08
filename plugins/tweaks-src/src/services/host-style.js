export const STYLE_ATTR = "data-ekdp-tweaks";
export const STYLE_ATTR_VALUE = "1";
export const SIDEBAR_TIDY_CLASS = "ekdp-tweaks-sidebar-tidy";
export const MONITOR_SIDEBAR_TIDY_CLASS = "ksb-sidebar-tidy";
export const SIDEBAR_TIDY_OWNERS_ATTR = "data-ekdp-sidebar-tidy-owners";
export const TWEAKS_OWNER_ID = "tweaks";
export const MONITOR_OWNER_ID = "monitor";

function safeQuery(root, selector) {
  if (!root || typeof root.querySelector !== "function") return null;
  try {
    return root.querySelector(selector);
  } catch {
    return null;
  }
}

function safeQueryFirst(root, selectors) {
  for (const selector of selectors) {
    const found = safeQuery(root, selector);
    if (found) return { selector, element: found };
  }
  return null;
}

function collectDescendants(root, out = []) {
  if (!root || !root.children) return out;
  for (const child of root.children) {
    out.push(child);
    collectDescendants(child, out);
  }
  return out;
}

export function isDocumentHidden(doc = globalThis.document) {
  if (!doc) return false;
  return doc.hidden === true || doc.visibilityState === "hidden";
}

export function readSidebarTidyOwners(doc = globalThis.document) {
  const raw = doc?.documentElement?.getAttribute?.(SIDEBAR_TIDY_OWNERS_ATTR) || "";
  const owners = new Set();
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (trimmed) owners.add(trimmed);
  }
  return owners;
}

export function writeSidebarTidyOwners(doc = globalThis.document, owners = new Set()) {
  const root = doc?.documentElement;
  if (!root) return;
  const list = [...owners].filter(Boolean);
  if (list.length === 0) {
    root.removeAttribute?.(SIDEBAR_TIDY_OWNERS_ATTR);
  } else {
    root.setAttribute?.(SIDEBAR_TIDY_OWNERS_ATTR, list.join(","));
  }
}

export function detectMonitorSidebarTidy(doc = globalThis.document) {
  const root = doc?.documentElement;
  if (!root) return false;
  if (root.classList?.contains?.(MONITOR_SIDEBAR_TIDY_CLASS)) return true;
  return readSidebarTidyOwners(doc).has(MONITOR_OWNER_ID);
}

export function setTweaksSidebarTidyState(doc = globalThis.document, active = false) {
  const root = doc?.documentElement;
  if (!root) return;
  const owners = readSidebarTidyOwners(doc);
  if (active) {
    owners.add(TWEAKS_OWNER_ID);
    writeSidebarTidyOwners(doc, owners);
    root.classList?.toggle?.(SIDEBAR_TIDY_CLASS, true);
  } else {
    owners.delete(TWEAKS_OWNER_ID);
    writeSidebarTidyOwners(doc, owners);
    root.classList?.remove?.(SIDEBAR_TIDY_CLASS);
  }
}

// Guard aligned with Monitor's sidebar-tidy check: skip when aside.side .ch
// renders extra visible controls outside .ch-brand and .ch-collapse so
// flattening the header never overlaps controls such as a device selector.
export function tidyHeaderSafe(doc = globalThis.document) {
  const header = safeQuery(doc, "aside.side .ch");
  if (!header) return true;
  const allowed = new Set();
  for (const selector of [".ch-brand", ".ch-collapse"]) {
    const element = safeQuery(header, selector);
    if (!element) continue;
    for (let node = element; node && node !== header; node = node.parentElement) {
      allowed.add(node);
    }
    for (const descendant of collectDescendants(element)) {
      allowed.add(descendant);
    }
  }
  const allNodes = collectDescendants(header);
  return !allNodes.some((element) => {
    if (allowed.has(element)) return false;
    if (typeof element.getBoundingClientRect === "function") {
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    }
    return !element.hidden;
  });
}

export function detectHostSurfaceSupport(doc = globalThis.document) {
  const matchedSelectors = [];
  const chatMainHit = safeQueryFirst(doc, [".chat-main", "[data-ekd-chat-main]", ".chat"]);
  const chatMessagesHit = safeQueryFirst(doc, [".chat-messages", ".msg-list", ".message-list", ".turns", ".turn-list", ".a-msg", ".u-turn"]);
  const composerHit = safeQueryFirst(doc, [".composer-card", ".composer", ".composer-wrap", ".composer-box", ".composer-shell"]);
  const sidebarHit = safeQueryFirst(doc, ["aside.side", ".side"]);
  const sidebarHeaderHit = safeQueryFirst(doc, ["aside.side .ch"]);

  for (const hit of [chatMainHit, chatMessagesHit, composerHit, sidebarHit, sidebarHeaderHit]) {
    if (hit) matchedSelectors.push(hit.selector);
  }

  const chatMain = Boolean(chatMainHit);
  const chatMessages = Boolean(chatMessagesHit);
  const composer = Boolean(composerHit);
  const sidebar = Boolean(sidebarHit);
  const sidebarHeader = Boolean(sidebarHeaderHit);
  const widescreenSupported = chatMain || chatMessages || composer;
  const typographySupported = chatMain || chatMessages;
  const densitySupported = chatMain || chatMessages || sidebar;
  const cornerSupported = composer || chatMain || chatMessages;
  const sidebarTidySupported = sidebar;
  const monitorSidebarTidyActive = detectMonitorSidebarTidy(doc);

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

  return {
    chatMain,
    chatMessages,
    composer,
    sidebar,
    sidebarHeader,
    widescreenSupported,
    typographySupported,
    densitySupported,
    cornerSupported,
    sidebarTidySupported,
    monitorSidebarTidyActive,
    matchedSelectors,
    missingReasons,
  };
}

export function createHostStyleManager(docProvider = () => globalThis.document) {
  let styleEl = null;

  function ensureStyleElement() {
    const doc = docProvider();
    if (!doc?.head) return null;
    if (styleEl && styleEl.isConnected && styleEl.parentNode === doc.head) {
      return styleEl;
    }
    const existing = safeQuery(doc.head, `style[${STYLE_ATTR}="${STYLE_ATTR_VALUE}"]`);
    if (existing && existing.parentNode === doc.head) {
      styleEl = existing;
      return styleEl;
    }
    styleEl = doc.createElement("style");
    styleEl.setAttribute(STYLE_ATTR, STYLE_ATTR_VALUE);
    doc.head.append(styleEl);
    return styleEl;
  }

  function applyStylesheet(css) {
    const el = ensureStyleElement();
    if (!el) return null;
    const expected = typeof css === "string" ? css : "";
    if ((el.textContent ?? "") !== expected) {
      el.textContent = expected;
    }
    return el;
  }

  function removeStylesheet() {
    const doc = docProvider();
    if (styleEl) {
      styleEl.remove?.();
      styleEl = null;
    }
    if (doc?.head?.querySelectorAll) {
      try {
        for (const stale of doc.head.querySelectorAll(`style[${STYLE_ATTR}="${STYLE_ATTR_VALUE}"]`)) {
          stale.remove?.();
        }
      } catch {
        // ignore query errors on minimal test documents
      }
    }
  }

  return {
    ensureStyleElement,
    applyStylesheet,
    removeStylesheet,
  };
}

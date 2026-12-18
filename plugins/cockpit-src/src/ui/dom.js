import { surfaceClasses as mapClasses, styleRegistry, drawIcon } from "../../../build/shared/dom.js";
import { bindViewEvent } from "../state/store.js";
import STYLES from "../styles/cockpit.css";
import { isNativeHudSurface } from "../services/hud-bridge.js";

export const STYLE_ATTR = "data-ekdp-cockpit-style";
export const STYLE_VALUE = "renderer";
export const ACTIVITY_ICON_PATH = "M22 12h-4l-3 9L9 3l-3 9H2";
export const REFRESH_ICON_PATH = "M4 4v5h5M20 20v-5h-5M4 9a9 9 0 0 1 14.85-3.36L20 7M20 15a9 9 0 0 1-14.85 3.36L4 17";
export const HUD_ICON_PATH = "M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6Zm8 6h6v5h-6v-5Z";
export const CLOSE_ICON_PATH = "M18 6 6 18M6 6l12 12";
export const EXPAND_ICON_PATH = "M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7";
export const CHEVRON_UP_PATH = "m18 15-6-6-6 6";
export const CHEVRON_DOWN_PATH = "m6 9 6 6 6-6";
export const BACK_ICON_PATH = "M19 12H5m6-6-6 6 6 6";
export const PIN_ICON_PATH = "M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z";

export const SHARED_CLASSES = {
  "ekdp-ck-title": "ekdp-p-title",
  "ekdp-ck-btn": "ekdp-p-btn ekdp-p-btn-sm",
  "ekdp-ck-icon-btn": "ekdp-kit-icon-btn",
  "ekdp-ck-card": "ekdp-p-card",
  "ekdp-ck-badge": "ekdp-kit-badge",
};

export const surfaceClasses = value => mapClasses(SHARED_CLASSES, value);

export function el(doc, tag, attrs, children) {
  const node = doc.createElement(tag);
  if (attrs && typeof attrs === "object") {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === "text") {
        node.textContent = String(value);
      } else if (key === "class") {
        node.className = surfaceClasses(value);
      } else if (key === "style" && typeof value === "string") {
        node.style.cssText = value;
      } else if (key === "disabled") {
        node.disabled = Boolean(value);
      } else if (key.startsWith("on") && typeof value === "function") {
        bindViewEvent(node, key.slice(2).toLowerCase(), value);
      } else {
        node.setAttribute(key, String(value));
      }
    }
  }
  if (Array.isArray(children)) {
    for (const child of children) {
      if (child === null || child === undefined || child === false) continue;
      if (typeof child === "string" || typeof child === "number") {
        node.append(doc.createTextNode(String(child)));
      } else {
        node.append(child);
      }
    }
  } else if (typeof children === "string" || typeof children === "number") {
    node.textContent = String(children);
  } else if (children) {
    node.append(children);
  }
  return node;
}

export function svgIcon(doc, pathD, size = 14) {
  return drawIcon(doc, [pathD], size, "1.8");
}

export function resolveThemeScheme(theme, doc) {
  const raw = typeof theme === "string"
    ? theme
    : (theme?.scheme ?? theme?.theme ?? theme?.colorScheme ?? "");
  const normalized = String(raw || "").trim().toLowerCase();
  if (normalized === "dark" || normalized === "light") return normalized;
  const docScheme = doc?.documentElement?.dataset?.colorScheme
    || doc?.documentElement?.getAttribute?.("data-color-scheme")
    || doc?.documentElement?.dataset?.ekdpScheme
    || "";
  if (docScheme === "dark" || docScheme === "light") return docScheme;
  return "light";
}

export function applyThemeToElement(element, theme, ctx = null) {
  const doc = element?.ownerDocument || (typeof document !== "undefined" ? document : null);
  const scheme = resolveThemeScheme(theme, doc);
  element.dataset.ekdpScheme = scheme;
  element.dataset.colorScheme = scheme;
  if (element.style) {
    element.style.colorScheme = scheme;
  }
  if (isNativeHudSurface(ctx, element) && doc?.documentElement) {
    doc.documentElement.dataset.colorScheme = scheme;
    doc.documentElement.dataset.ekdpScheme = scheme;
    if (doc.documentElement.style) {
      doc.documentElement.style.colorScheme = scheme;
    }
  }
}

export function createStyleRegistry() {
  return styleRegistry(STYLE_ATTR, STYLE_VALUE, STYLES);
}

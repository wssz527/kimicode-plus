import { surfaceClasses as mapClasses, observeTheme as observeHostTheme, drawIcon } from "../../../build/shared/dom.js";
export { observeHostTheme };
const SHARED_CLASSES = {
  "pet-title": "ekdp-p-title",
  "pet-card": "ekdp-p-card",
  "pet-badge": "ekdp-kit-badge",
  "pet-btn": "ekdp-p-btn ekdp-p-btn-sm",
  "pet-input": "ekdp-p-input",
  "pet-select": "ekdp-p-select",
};

export const surfaceClasses = value => mapClasses(SHARED_CLASSES, value);

export function el(doc, tag, attrs = {}, children = []) {
  const node = doc.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "text") {
      node.textContent = String(value);
    } else if (key === "class") {
      node.className = surfaceClasses(value);
    } else if (key === "style" && typeof value === "string") {
      node.setAttribute("style", value);
    } else if (key === "checked" || key === "disabled" || key === "selected" || key === "open" || key === "multiple") {
      node[key] = Boolean(value);
    } else if (key === "value") {
      node.value = String(value);
    } else if (key.startsWith("on") && typeof value === "function") {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else {
      node.setAttribute(key, String(value));
    }
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === undefined || child === null || child === false) continue;
    if (typeof child === "string" || typeof child === "number") {
      node.append(doc.createTextNode(String(child)));
    } else {
      node.append(child);
    }
  }
  return node;
}

export function svgIcon(doc, pathD, size = 15) {
  return drawIcon(doc, [pathD], size);
}

export function splitPetStyles(cssText) {
  const marker = "/* === PET_PANEL_CSS === */";
  const idx = String(cssText || "").indexOf(marker);
  if (idx < 0) return { floatingCss: String(cssText || ""), panelCss: String(cssText || "") };
  return {
    floatingCss: cssText.slice(0, idx).trim(),
    panelCss: cssText.slice(idx + marker.length).trim(),
  };
}

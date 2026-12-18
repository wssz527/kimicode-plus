import { surfaceClasses as mapClasses, observeTheme as observeHostTheme, drawIcon } from "../../../build/shared/dom.js";
export { observeHostTheme };
import { bindViewEvent } from "../../../build/shared/view.js";
export const ICONS = Object.freeze({
  shield: ["M12 3l7 3v5c0 4.5-2.9 8.4-7 10-4.1-1.6-7-5.5-7-10V6l7-3Z"],
  refresh: [
    "M20 11a8 8 0 0 0-14.5-4.6L4 8",
    "M4 4v4h4",
    "M4 13a8 8 0 0 0 14.5 4.6L20 16",
    "M20 20v-4h-4",
  ],
  alert: [
    "M10.3 3.9 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z",
    "M12 9v4",
    "M12 17h.01",
  ],
  stop: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z", "M9 9h6v6H9z"],
  open: ["M14 5h5v5", "M10 14 19 5", "M19 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"],
  close: ["M18 6 6 18", "M6 6l12 12"],
  check: ["M20 6 9 17l-5-5"],
  clock: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z", "M12 6v6l4 2"],
  sliders: ["M4 6h16", "M4 12h16", "M4 18h16", "M8 4v4", "M16 10v4", "M10 16v4"],
});

export const SHARED_CLASSES = {
  "guard-title": "ekdp-p-title",
  "guard-btn": "ekdp-p-btn ekdp-p-btn-sm",
  "guard-empty": "ekdp-p-empty",
  "guard-card": "ekdp-p-card",
  "guard-badge": "ekdp-kit-badge",
  "guard-b-btn": "ekdp-p-btn ekdp-p-btn-sm",
};

export const surfaceClasses = value => mapClasses(SHARED_CLASSES, value);

export function el(doc, tag, attrs = {}, children = []) {
  const node = doc.createElement(tag);
  for (const [key, val] of Object.entries(attrs || {})) {
    if (val === undefined || val === null || val === false) continue;
    if (key === "class") {
      node.className = surfaceClasses(val);
    } else if (key === "text") {
      node.textContent = String(val);
    } else if (key === "value" && ("value" in node)) {
      node.value = String(val);
    } else if (key === "checked" && ("checked" in node)) {
      node.checked = Boolean(val);
    } else if (key === "disabled") {
      node.disabled = Boolean(val);
    } else if (key === "open" && tag === "details") {
      node.open = Boolean(val);
    } else if (key.startsWith("on") && typeof val === "function") {
      bindViewEvent(node, key.slice(2).toLowerCase(), val);
    } else {
      node.setAttribute(key, val === true ? "" : String(val));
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

export function createSvg(doc, paths, size = 15) {
  return drawIcon(doc, paths, size);
}

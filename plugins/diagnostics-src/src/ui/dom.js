import { surfaceClasses as mapClasses, drawIcon } from "../../../build/shared/dom.js";
import { createFrameDom } from "../../../build/shared/frame-dom.js";
const ICONS = Object.freeze({
  stethoscope: [
    "M4 4v5a4 4 0 0 0 8 0V4",
    "M4 4h2",
    "M10 4h2",
    "M8 13v2a5 5 0 0 0 10 0v-2",
    "M18 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
  ],
  refresh: [
    "M20 11a8 8 0 0 0-14.5-4.6L4 8",
    "M4 4v4h4",
    "M4 13a8 8 0 0 0 14.5 4.6L20 16",
    "M20 20v-4h-4",
  ],
  copy: [
    "M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1Z",
    "M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1",
  ],
  download: [
    "M12 3v12",
    "m7 10 5 5 5-5",
    "M4 19h16",
  ],
  open: [
    "M14 5h5v5",
    "M10 14 19 5",
    "M19 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5",
  ],
  play: [
    "M6 4l14 8-14 8V4Z",
  ],
  check: [
    "M20 6 9 17l-5-5",
  ],
  alert: [
    "M10.3 3.9 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z",
    "M12 9v4",
    "M12 17h.01",
  ],
  chevronDown: [
    "m6 9 6 6 6-6",
  ],
  chevronRight: [
    "m9 6 6 6-6 6",
  ],
  search: [
    "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z",
    "m21 21-4.3-4.3",
  ],
  server: [
    "M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5Z",
    "M4 15a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-4Z",
    "M8 7h.01",
    "M8 17h.01",
  ],
  wrench: [
    "M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9l-3.8 3.8Z",
  ],
  plugOff: [
    "M12 22v-5",
    "M9 8V2",
    "M15 8V2",
    "M7 8h10v4a5 5 0 0 1-10 0V8Z",
    "M3 3l18 18",
  ],
  layers: [
    "m12 2 9 5-9 5-9-5 9-5Z",
    "m3 12 9 5 9-5",
    "m3 17 9 5 9-5",
  ],
});
export function appendNode(parent, child) {
  if (!parent || child === null || child === undefined) return;
  if (typeof parent.append === "function") {
    parent.append(child);
  } else if (typeof parent.appendChild === "function") {
    parent.appendChild(child);
  }
}

export function clearNode(node) {
  if (!node) return;
  if (typeof node.replaceChildren === "function") {
    node.replaceChildren();
  }
  node.textContent = "";
}

const SHARED_CLASSES = {
  "diag-mono": "ekdp-p-mono",
  "diag-title": "ekdp-p-title",
  "diag-select": "ekdp-p-select",
  "diag-input": "ekdp-p-input",
  "diag-btn": "ekdp-p-btn ekdp-p-btn-sm",
  "diag-tabs": "ekdp-p-tabs",
  "diag-card": "ekdp-p-card",
  "diag-badge": "ekdp-kit-badge",
  "diag-fallback-textarea": "ekdp-p-textarea",
};

const surfaceClasses = value => mapClasses(SHARED_CLASSES, value);

const { el, patchNode, patchChildren, iconKeys } = createFrameDom(surfaceClasses);
export { el, patchNode, patchChildren };

export function createIcon(doc, name, size = 14) {
  const svg = drawIcon(doc, ICONS[name] || [], size);
  iconKeys.set(svg, `${name}:${size}`);
  return svg;
}

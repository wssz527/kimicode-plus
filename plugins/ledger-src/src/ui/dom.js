import { surfaceClasses as mapClasses, drawIcon } from "../../../build/shared/dom.js";
const ICONS = Object.freeze({
  ledger: [
    "M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2",
    "M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v0a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2Z",
    "m9 14 2 2 4-4",
  ],
  refresh: [
    "M20 11a8 8 0 0 0-14.5-4.6L4 8",
    "M4 4v4h4",
    "M4 13a8 8 0 0 0 14.5 4.6L20 16",
    "M20 20v-4h-4",
  ],
  target: [
    "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z",
    "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z",
    "M12 2v2",
    "M12 20v2",
    "M2 12h2",
    "M20 12h2",
  ],
  open: [
    "M14 5h5v5",
    "M10 14 19 5",
    "M19 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5",
  ],
  copy: [
    "M9 9h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Z",
    "M5 15H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v1",
  ],
  download: [
    "M12 3v12",
    "m7 10 5 5 5-5",
    "M5 20h14",
  ],
  save: [
    "M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z",
    "M17 21v-8H7v8",
    "M7 3v5h8",
  ],
  trash: [
    "M3 6h18",
    "M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2",
    "M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6",
  ],
  chevronDown: ["m6 9 6 6 6-6"],
  chevronRight: ["m9 6 6 6-6 6"],
  check: ["M20 6 9 17l-5-5"],
  alert: [
    "M10.3 3.9 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z",
    "M12 9v4",
    "M12 17h.01",
  ],
  history: [
    "M3 12a9 9 0 1 0 3-6.7L3 8",
    "M3 3v5h5",
    "M12 7v5l3 2",
  ],
});

export function createIcon(name, size = 14) {
  return drawIcon(document, ICONS[name] || [], size);
}

const SHARED_CLASSES = {
  "ekl-mono": "ekdp-p-mono",
  "ekl-title": "ekdp-p-title",
  "ekl-btn": "ekdp-p-btn ekdp-p-btn-sm",
  "ekl-select": "ekdp-p-select",
  "ekl-tab": "ekdp-p-tab",
  "ekl-textarea": "ekdp-p-textarea",
  "ekl-tabs": "ekdp-p-tabs",
  "ekl-card": "ekdp-p-card",
  "ekl-badge": "ekdp-kit-badge",
  "ekl-empty": "ekdp-p-empty",
};

const surfaceClasses = value => mapClasses(SHARED_CLASSES, value);

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = surfaceClasses(className);
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

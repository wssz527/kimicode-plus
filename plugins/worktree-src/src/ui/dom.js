import { surfaceClasses as mapClasses, drawIcon } from "../../../build/shared/dom.js";
import { createFrameDom } from "../../../build/shared/frame-dom.js";
const ICONS = Object.freeze({
  gitFork: [
    "M6 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z",
    "M18 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z",
    "M12 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z",
    "M18 9v1a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V9",
    "M12 12v3",
  ],
  gitBranch: [
    "M6 3v12",
    "M18 6a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
    "M6 18a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
    "M18 9a9 9 0 0 1-9 9",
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
  check: [
    "M20 6 9 17l-5-5",
  ],
  download: [
    "M12 3v12",
    "m7 10 5 5 5-5",
    "M4 19h16",
  ],
  shieldCheck: [
    "M12 2 4 5v6c0 5.2 3.4 9.7 8 11 4.6-1.3 8-5.8 8-11V5l-8-3Z",
    "m9 12 2 2 4-4",
  ],
  alertOctagon: [
    "M7.86 2h8.28L22 7.86v8.28L16.14 22H7.86L2 16.14V7.86L7.86 2Z",
    "M12 8v4",
    "M12 16h.01",
  ],
  alertTriangle: [
    "M10.3 3.9 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z",
    "M12 9v4",
    "M12 17h.01",
  ],
  folder: [
    "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z",
  ],
  folderPlus: [
    "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z",
    "M12 11v6",
    "M9 14h6",
  ],
  chevronDown: [
    "m6 9 6 6 6-6",
  ],
  chevronRight: [
    "m9 6 6 6-6 6",
  ],
  externalLink: [
    "M14 5h5v5",
    "M10 14 19 5",
    "M19 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5",
  ],
  search: [
    "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z",
    "m21 21-4.3-4.3",
  ],
  trash: [
    "M3 6h18",
    "M8 6V4h8v2",
    "M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6",
  ],
  fileCode: [
    "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6Z",
    "M14 2v6h6",
  ],
  x: [
    "M18 6 6 18",
    "M6 6l12 12",
  ],
  clock: [
    "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z",
    "M12 6v6l4 2",
  ],
});
const SHARED_CLASSES = {
  "wt-mono": "ekdp-p-mono",
  "wt-title": "ekdp-p-title",
  "wt-btn": "ekdp-p-btn ekdp-p-btn-sm",
  "wt-input": "ekdp-p-input",
  "wt-search-input": "ekdp-p-input",
  "wt-card": "ekdp-p-card",
  "wt-badge": "ekdp-kit-badge",
  "wt-fallback-textarea": "ekdp-p-textarea",
};

const surfaceClasses = value => mapClasses(SHARED_CLASSES, value);

const { el, patchNode, patchChildren, iconKeys } = createFrameDom(surfaceClasses);
export { el, patchNode, patchChildren };

export function createIcon(doc, name, size = 14, extraClass = "") {
  const svg = drawIcon(doc, ICONS[name] || [], size, "1.8");
  iconKeys.set(svg, `${name}:${size}:${extraClass}`);
  if (extraClass) svg.setAttribute("class", extraClass);
  return svg;
}

const SVG_NS = "http://www.w3.org/2000/svg";

export const BOOKMARK_ICON_PATH =
  "M6 3.75A1.75 1.75 0 0 1 7.75 2h8.5A1.75 1.75 0 0 1 18 3.75v17.2a.55.55 0 0 1-.88.44L12 17.48l-5.12 3.91a.55.55 0 0 1-.88-.44V3.75Z";

const ICON_PATHS = {
  bookmark: [
    "M6 4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v17l-6-4.5L6 21V4Z",
  ],
  spark: [
    "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z",
  ],
  plus: [
    "M12 5v14",
    "M5 12h14",
  ],
  search: [
    "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Z",
    "M20 20l-4.2-4.2",
  ],
  send: [
    "M22 2L11 13",
    "M22 2l-7 20-4-9-9-4 20-7Z",
  ],
  copy: [
    "M9 9h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Z",
    "M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1",
  ],
  download: [
    "M12 3v12",
    "M7 10l5 5 5-5",
    "M4 19h16",
  ],
  shield: [
    "M12 3l7 3v5c0 4.8-3 8.8-7 10-4-1.2-7-5.2-7-10V6l7-3Z",
    "M9.5 12.2l1.8 1.8 3.6-4",
  ],
  pin: [
    "M12 17v5",
    "M8 3h8l-1 6 3 3v2H6v-2l3-3-1-6Z",
  ],
  edit: [
    "M4 20h4l10.5-10.5a2 2 0 0 0-4-4L4 16v4Z",
  ],
  trash: [
    "M3 6h18",
    "M8 6V4h8v2",
    "M6 6l1 14h10l1-14",
  ],
  external: [
    "M14 4h6v6",
    "M10 14L20 4",
    "M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5",
  ],
  refresh: [
    "M20 12a8 8 0 1 1-2.3-5.6",
    "M20 4v6h-6",
  ],
  image: [
    "M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5Z",
    "M8.5 9.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z",
    "M20 16l-5-5-8 8",
  ],
  close: [
    "M6 6l12 12",
    "M18 6l-12 12",
  ],
};

export function createIcon(doc, name, size = 14) {
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const paths = ICON_PATHS[name] || ICON_PATHS.bookmark;
  for (const d of paths) {
    const path = doc.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.appendChild(path);
  }
  return svg;
}

const SHARED_CLASSES = {
  "ekdp-snip-title": "ekdp-p-title",
  "ekdp-snip-tabs": "ekdp-p-tabs",
  "ekdp-snip-tab": "ekdp-p-tab",
  "ekdp-snip-input": "ekdp-p-input",
  "ekdp-snip-textarea": "ekdp-p-textarea",
  "ekdp-snip-select": "ekdp-p-select",
  "ekdp-snip-btn": "ekdp-p-btn ekdp-p-btn-sm",
  "ekdp-snip-card": "ekdp-p-card",
  "ekdp-snip-badge": "ekdp-kit-badge",
  "ekdp-snip-empty": "ekdp-p-empty",
};

function surfaceClasses(value) {
  const classes = String(value);
  const names = classes.split(/\s+/);
  const shared = names.map(name => Object.hasOwn(SHARED_CLASSES, name) ? SHARED_CLASSES[name] : "").filter(Boolean);
  if (shared.some(name => name.startsWith("ekdp-p-btn "))) {
    if (names.some(name => /(?:^|--|is-)primary$/.test(name))) shared.push("ekdp-p-btn-primary");
    else if (names.some(name => /(?:^|--|is-)danger$/.test(name))) shared.push("ekdp-p-btn-danger");
    else if (names.some(name => /(?:^|--|is-)(?:ghost|quiet)$/.test(name))) shared.push("ekdp-p-btn-ghost");
  }
  return shared.length ? classes + " " + shared.join(" ") : classes;
}

export function el(doc, tag, className = "", text = "") {
  const node = doc.createElement(tag);
  if (className) node.className = surfaceClasses(className);
  if (text !== "" && text !== undefined && text !== null) {
    node.textContent = String(text);
  }
  return node;
}

export function button(doc, label, onClick, extraClass = "") {
  const node = el(doc, "button", `ekdp-snip-btn ${extraClass}`, label);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

export function setPressed(node, pressed, label) {
  node.classList.toggle("is-active", pressed);
  node.setAttribute(`aria-${label || "pressed"}`, String(pressed));
}

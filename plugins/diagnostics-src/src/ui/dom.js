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

const propsByNode = new WeakMap();
const listenersByNode = new WeakMap();
const iconKeys = new WeakMap();
const properties = new Set(["disabled", "value", "readOnly", "checked", "selected"]);

function applyProps(node, props, previous = {}) {
  for (const key of new Set([...Object.keys(previous), ...Object.keys(props)])) {
    const value = props[key];
    if (key.startsWith("on")) {
      let listeners = listenersByNode.get(node);
      if (!listeners) listenersByNode.set(node, listeners = new Map());
      const existing = listeners.get(key);
      if (existing) existing.handler = value;
      else if (typeof value === "function") {
        const listener = { handler: value };
        listeners.set(key, listener);
        node.addEventListener(key.slice(2).toLowerCase(), event => listener.handler?.(event));
      }
      continue;
    }
    if (key === "text") continue;
    if (key === "className") {
      if (value !== previous[key]) node.className = surfaceClasses(value || "");
    } else if (properties.has(key)) {
      const next = key === "value" ? String(value ?? "") : Boolean(value);
      if (node[key] !== next || (key === "value" && String(node.tagName || "").toUpperCase() === "SELECT")) node[key] = next;
    } else if (value !== previous[key]) {
      if (value == null || value === false) node.removeAttribute(key);
      else node.setAttribute(key, value === true ? "" : String(value));
    }
  }
  propsByNode.set(node, props);
}

export function el(doc, tag, props = {}, children = []) {
  const node = doc.createElement(tag);
  for (const child of Array.isArray(children) ? children : [children]) {
    if (child == null || child === false) continue;
    if (typeof child === "string" || typeof child === "number") {
      const text = String(child);
      node.append(typeof doc.createTextNode === "function" ? doc.createTextNode(text) : el(doc, "span", { text }));
    } else {
      node.append(child);
    }
  }
  applyProps(node, props ?? {});
  if (props?.text != null) node.textContent = String(props.text);
  return node;
}

function nodeKey(node) {
  return node?.getAttribute?.("data-render-key");
}

function sameKind(current, next) {
  if (current?.nodeType !== next.nodeType || current?.tagName !== next.tagName) return false;
  const icon = iconKeys.get(next);
  if (icon) return icon === iconKeys.get(current);
  const key = nodeKey(next);
  if (key != null || nodeKey(current) != null) return key === nodeKey(current);
  const firstClass = node => propsByNode.get(node)?.className?.split(" ", 1)[0];
  return firstClass(current) === firstClass(next);
}

export function patchNode(current, next) {
  if (current === next) return;
  if (current.nodeType === 3) {
    if (current.nodeValue !== next.nodeValue) current.nodeValue = next.nodeValue;
    return;
  }
  const props = propsByNode.get(next);
  if (!props) return;
  const previous = propsByNode.get(current);
  if (props.text != null) {
    if (String(props.text) !== current.textContent) current.textContent = String(props.text);
  } else {
    if (previous?.text != null) current.textContent = "";
    patchChildren(current, Array.from(next.childNodes));
  }
  applyProps(current, props, previous);
}

export function patchChildren(host, desired) {
  const current = Array.from(host.childNodes);
  const keyed = new Map(current.filter(node => nodeKey(node) != null).map(node => [nodeKey(node), node]));
  const retained = new Set();
  const nodes = [];
  for (const next of desired) {
    if (!next) continue;
    const key = nodeKey(next);
    const match = key != null ? keyed.get(key) : current.find(node => !retained.has(node) && sameKind(node, next));
    if (match && sameKind(match, next)) {
      retained.add(match);
      patchNode(match, next);
      nodes.push(match);
    } else {
      nodes.push(next);
    }
  }
  for (const old of current) if (!retained.has(old)) old.remove();
  for (const [index, node] of nodes.entries()) {
    const reference = host.childNodes[index];
    if (node === reference) continue;
    if (reference) host.insertBefore(node, reference);
    else host.append(node);
  }
}

export function createIcon(doc, name, size = 14) {
  const ns = "http://www.w3.org/2000/svg";
  const makeSvg = tag => (typeof doc.createElementNS === "function" ? doc.createElementNS(ns, tag) : doc.createElement(tag));
  const svg = makeSvg("svg");
  iconKeys.set(svg, `${name}:${size}`);
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.9");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const paths = ICONS[name] || [];
  for (const d of paths) {
    const path = makeSvg("path");
    path.setAttribute("d", d);
    appendNode(svg, path);
  }
  return svg;
}

import { surfaceClasses as mapClasses, observeTheme as observeHostTheme, drawIcon } from "../../../build/shared/dom.js";
export const BELL_ICON_PATH =
  "M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0";
const ICONS = Object.freeze({
  bell: [
    "M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9",
    "M13.73 21a2 2 0 0 1-3.46 0",
  ],
  plus: ["M12 5v14", "M5 12h14"],
  send: ["M22 2 11 13", "M22 2 15 22 11 13 2 9 22 2"],
  play: ["M6 4l14 8-14 8V4Z"],
  trash: [
    "M3 6h18",
    "M8 6V4h8v2",
    "M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6",
  ],
  edit: [
    "M12 20h9",
    "M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5Z",
  ],
  upload: [
    "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4",
    "M17 8l-5-5-5 5",
    "M12 3v12",
  ],
  volume: [
    "M11 5 6 9H2v6h4l5 4V5Z",
    "M15.54 8.46a5 5 0 0 1 0 7.07",
    "M19.07 4.93a10 10 0 0 1 0 14.14",
  ],
  moon: ["M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79Z"],
  check: ["M20 6 9 17l-5-5"],
  alert: [
    "M10.3 3.9 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z",
    "M12 9v4",
    "M12 17h.01",
  ],
  shield: ["M12 3l7 3v5c0 4.5-2.9 8.4-7 10-4.1-1.6-7-5.5-7-10V6l7-3Z"],
});
export function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return "0 B";
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MiB`;
}

export function formatDateTime(ts) {
  const n = typeof ts === "number" ? ts : Date.parse(String(ts || ""));
  if (!Number.isFinite(n) || n <= 0) return "--";
  const d = new Date(n);
  const pad = v => String(v).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
const SHARED_CLASSES = {
  "nt-title": "ekdp-p-title",
  "nt-tabs": "ekdp-p-tabs",
  "nt-tab": "ekdp-p-tab",
  "nt-card": "ekdp-p-card",
  "nt-btn": "ekdp-p-btn ekdp-p-btn-sm",
  "nt-input": "ekdp-p-input",
  "nt-select": "ekdp-p-select",
  "nt-empty": "ekdp-p-empty",
};

const surfaceClasses = value => mapClasses(SHARED_CLASSES, value);

function el(doc, tag, attrs = null, children = []) {
  const node = doc.createElement(tag);
  let deferredSelectValue;
  if (attrs && typeof attrs === "object") {
    for (const [key, val] of Object.entries(attrs)) {
      if (val === undefined || val === null || val === false) continue;
      if (key === "class") {
        node.className = surfaceClasses(val);
      } else if (key === "text") {
        node.textContent = String(val);
      } else if (key === "value" && tag === "select") {
        deferredSelectValue = String(val);
      } else if (key === "value" && (tag === "input" || tag === "textarea")) {
        node.value = String(val);
      } else if (key === "checked" && tag === "input") {
        node.checked = Boolean(val);
      } else if (key === "disabled") {
        node.disabled = Boolean(val);
      } else if (key === "hidden") {
        node.hidden = Boolean(val);
      } else if (key === "open" && tag === "details") {
        node.open = Boolean(val);
      } else if (key.startsWith("on") && typeof val === "function") {
        node.addEventListener(key.slice(2).toLowerCase(), val);
      } else {
        node.setAttribute(key, val === true ? "" : String(val));
      }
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
  if (deferredSelectValue !== undefined) {
    node.value = deferredSelectValue;
  }
  return node;
}

function createSvg(doc, paths, size = 14) {
  return drawIcon(doc, paths, size);
}

export { ICONS, el, createSvg, observeHostTheme };

export function inlineConfirmation(doc, { button, prompt, confirm, run, icons = [] }) {
  const region = el(doc, "div", { class: "nt-confirm" });
  const trigger = el(doc, "button", { type: "button", class: "nt-btn is-danger is-xs", onClick: open }, [
    icons.length ? createSvg(doc, icons, 12) : null, button,
  ]);
  function close() {
    region.replaceChildren(trigger);
  }
  function open() {
    const approve = el(doc, "button", { type: "button", class: "nt-btn is-danger is-xs", text: confirm, onClick: async () => {
      approve.disabled = true;
      cancel.disabled = true;
      try { await run(); } finally { close(); }
    } });
    const cancel = el(doc, "button", { type: "button", class: "nt-btn is-xs", text: "取消", onClick: () => {
      close();
      trigger.focus?.();
    } });
    region.replaceChildren(el(doc, "span", { class: "nt-hint", text: prompt }), approve, cancel);
    cancel.focus?.();
  }
  close();
  return region;
}

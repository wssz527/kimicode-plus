import { truncateText } from "../model/text.js";

export const PLUGIN_ID = "kimicode-plus.relay";

export const RELAY_ICON = "M6 3.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5ZM6 15.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5ZM18 4.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5ZM6 8.5v7M18 9.5c0 4.5-12 2.5-12 6";

export const PLAY_ICON = "M7 5l12 7-12 7V5Z";
export const PAUSE_ICON = "M7 5h3v14H7V5Zm7 0h3v14h-3V5Z";
export const STOP_ICON = "M6 6h12v12H6V6Z";
export const SKIP_ICON = "M5 5l9 7-9 7V5Zm11 0h2v14h-2V5Z";
export const CHECK_ICON = "M5 13l4 4L19 7";
export const REFRESH_ICON = "M4 4v5h5M20 20v-5h-5M4 9a9 9 0 0 1 14.85-3.36L20 7M20 15a9 9 0 0 1-14.85 3.36L4 17";
export const BACK_ICON = "M19 12H5m6-6-6 6 6 6";
export const FOLDER_ICON = "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z";
export const EXTERNAL_ICON = "M14 5h5v5m0-5-9 9M19 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5";
export const PLUS_ICON = "M12 5v14M5 12h14";
export const HELP_ICON = "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Zm-2.5-12a2.5 2.5 0 0 1 4.8.9c0 1.6-2.3 2.1-2.3 3.3m0 3h.01";
export const CHEVRON_DOWN_ICON = "m6 9 6 6 6-6";
export const SPARKLE_ICON = "M12 3l1.7 4.6L18.5 9l-4.8 1.5L12 15l-1.7-4.5L5.5 9l4.8-1.4L12 3Z";
export const CLOSE_ICON = "M18 6 6 18M6 6l12 12";

const SHARED_CLASSES = {
  "rl-title": "ekdp-p-title",
  "rl-tabs": "ekdp-p-tabs",
  "rl-tab": "ekdp-p-tab",
  "rl-badge": "ekdp-kit-badge",
  "rl-btn": "ekdp-p-btn ekdp-p-btn-sm",
  "rl-input": "ekdp-p-input",
  "rl-select": "ekdp-p-select",
  "rl-textarea": "ekdp-p-textarea",
  "rl-empty": "ekdp-p-empty",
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

export function el(doc, tag, attrs, children) {
  const node = doc.createElement(tag);
  let deferredSelectValue;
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
      } else if (key === "value" && tag === "select") {
        deferredSelectValue = String(value);
      } else if (key === "value" && (tag === "input" || tag === "textarea")) {
        node.value = String(value);
      } else if (key === "checked" && tag === "input") {
        node.checked = Boolean(value);
      } else if (key.startsWith("on") && typeof value === "function") {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else {
        node.setAttribute(key, String(value));
      }
    }
  }
  if (Array.isArray(children)) {
    for (const child of children) {
      if (child === null || child === undefined || child === false) continue;
      node.append(typeof child === "string" ? doc.createTextNode(child) : child);
    }
  }
  if (deferredSelectValue !== undefined) {
    node.value = deferredSelectValue;
  }
  return node;
}

export function makeSvg(doc, pathD, size = 14) {
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.75");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const path = doc.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", pathD);
  svg.append(path);
  return svg;
}

export function shortDirLabel(pathStr) {
  const raw = String(pathStr ?? "").trim();
  if (!raw) return "";
  const parts = raw.split(/[\\/]+/).filter(Boolean);
  if (parts.length <= 2) return truncateText(raw, 36);
  return truncateText(parts.slice(-2).join("/"), 36);
}

export function formatClock(isoOrDate) {
  const date = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(date.getTime())) return "--:--:--";
  const pad = n => String(n).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function formatDateTime(iso) {
  if (!iso) return "--";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  const pad = n => String(n).padStart(2, "0");
  return `${date.getMonth() + 1}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function renderTemplateChainPreview(doc, stages) {
  const items = [];
  (stages || []).forEach((st, idx) => {
    if (idx > 0) {
      items.push(el(doc, "span", { class: "rl-chain-arrow", "aria-hidden": "true", text: "→" }));
    }
    const isGate = idx > 0 && st.gate === "manual_confirm";
    items.push(el(doc, "span", {
      class: `rl-chain-pill${isGate ? " is-gate" : ""}`,
      text: isGate ? `${st.name} · 等你确认` : st.name,
    }));
  });
  return el(doc, "div", { class: "rl-chain-preview" }, items);
}

export function replacePreservingView(container, children) {
  const focused = container.ownerDocument.activeElement;
  const focusKey = container.contains(focused) ? focused?.getAttribute("data-rl-focus") : "";
  const selection = focusKey && Number.isInteger(focused.selectionStart) ? [focused.selectionStart, focused.selectionEnd, focused.selectionDirection] : null;
  const scroll = new Map([...container.querySelectorAll("[data-rl-scroll]")].map(node => [node.getAttribute("data-rl-scroll"), [node.scrollTop, node.scrollLeft]]));
  const details = new Set([...container.querySelectorAll("[data-rl-details]")].filter(node => node.open).map(node => node.getAttribute("data-rl-details")));
  container.replaceChildren(...children);
  for (const node of container.querySelectorAll("[data-rl-details]")) node.open = details.has(node.getAttribute("data-rl-details"));
  for (const node of container.querySelectorAll("[data-rl-scroll]")) {
    const saved = scroll.get(node.getAttribute("data-rl-scroll"));
    if (saved) [node.scrollTop, node.scrollLeft] = saved;
  }
  if (!focusKey) return;
  const replacement = [...container.querySelectorAll("[data-rl-focus]")].find(node => node.getAttribute("data-rl-focus") === focusKey);
  replacement?.focus?.({ preventScroll: true });
  if (selection) replacement?.setSelectionRange?.(...selection);
}

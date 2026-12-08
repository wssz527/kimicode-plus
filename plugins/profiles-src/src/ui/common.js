export const LAYERS_ICON_PATH = "M12 3 2 8l10 5 10-5-10-5ZM2 13l10 5 10-5M2 18l10 5 10-5";

export const ICONS = Object.freeze({
  layers: [
    "M12 3 2 8l10 5 10-5-10-5Z",
    "M2 13l10 5 10-5",
    "M2 18l10 5 10-5",
  ],
  refresh: [
    "M20 11a8 8 0 0 0-14.5-4.6L4 8",
    "M4 4v4h4",
    "M4 13a8 8 0 0 0 14.5 4.6L20 16",
    "M20 20v-4h-4",
  ],
  plus: ["M12 5v14", "M5 12h14"],
  camera: [
    "M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z",
    "M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  ],
  folder: [
    "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z",
  ],
  check: ["M20 6 9 17l-5-5"],
  close: ["M18 6 6 18", "M6 6l12 12"],
  alert: [
    "M10.3 3.9 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z",
    "M12 9v4",
    "M12 17h.01",
  ],
  back: ["M15 18l-6-6 6-6"],
  up: ["M18 15l-6-6-6 6"],
  down: ["M6 9l6 6 6-6"],
  trash: [
    "M3 6h18",
    "M8 6V4h8v2",
    "M6 6l1 14h10l1-14",
  ],
  copy: [
    "M9 9h11v11H9z",
    "M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1",
  ],
  diff: [
    "M12 3v18",
    "M5 8h4",
    "M7 6v4",
    "M15 16h4",
  ],
});

export const DECISIONS = Object.freeze([
  { value: "allow", label: "允许" },
  { value: "ask", label: "询问" },
  { value: "deny", label: "拒绝" },
]);

export const DECISION_LABELS = Object.freeze({
  allow: "允许",
  ask: "询问",
  deny: "拒绝",
});

export const SCOPES = Object.freeze([
  { value: "user", label: "用户级" },
  { value: "project", label: "项目级" },
]);

export const SCOPE_LABELS = Object.freeze({
  user: "用户级",
  project: "项目级",
});

export function displayBasename(rawPath) {
  const trimmed = String(rawPath ?? "").trim().replace(/[\\/]+$/, "");
  if (!trimmed) return "";
  const parts = trimmed.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || trimmed;
}

export function truncateText(text, maxLen = 120) {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

export function formatDateTime(ts) {
  const num = Number(ts);
  if (!Number.isFinite(num) || num <= 0) return "--";
  const d = new Date(num);
  const pad = v => String(v).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

const SHARED_CLASSES = {
  "pf-title": "ekdp-p-title",
  "pf-btn": "ekdp-p-btn ekdp-p-btn-sm",
  "pf-icon-btn": "ekdp-kit-icon-btn",
  "pf-card": "ekdp-p-card",
  "pf-mono": "ekdp-p-mono",
  "pf-empty": "ekdp-p-empty",
  "pf-input": "ekdp-p-input",
  "pf-select": "ekdp-p-select",
  "pf-textarea": "ekdp-p-textarea",
  "pf-f-btn": "ekdp-p-btn ekdp-p-btn-sm",
};

export function surfaceClasses(value) {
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

export function el(doc, tag, attrs = {}, children = []) {
  const node = doc.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") {
      node.className = surfaceClasses(value);
    } else if (key === "text") {
      node.textContent = String(value);
    } else if (key === "disabled") {
      node.disabled = Boolean(value);
    } else if (key === "checked") {
      node.checked = Boolean(value);
    } else if (key === "value") {
      node.value = String(value);
    } else if (key === "open") {
      node.open = Boolean(value);
    } else if (key.startsWith("on") && typeof value === "function") {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else {
      node.setAttribute(key, value === true ? "" : String(value));
    }
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === "string" || typeof child === "number") {
      node.append(doc.createTextNode(String(child)));
    } else {
      node.append(child);
    }
  }
  return node;
}

export function createSvg(doc, paths, size = 15) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = doc.createElementNS(ns, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.75");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  for (const d of paths) {
    const path = doc.createElementNS(ns, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

export function observeHostTheme(ctx, root) {
  const applyTheme = theme => {
    const scheme = theme?.scheme === "dark" ? "dark" : "light";
    root.dataset.ekdpScheme = scheme;
    root.dataset.colorScheme = scheme;
  };
  applyTheme(ctx.ui?.theme?.());
  const themeSub = ctx.ui?.onThemeChange?.(applyTheme);
  return () => themeSub?.dispose?.();
}

export function createSwitchButton(doc, kit, options) {
  if (kit?.createSwitch) {
    const control = kit.createSwitch(options);
    control.dataset.pfKitSwitch = "true";
    return control;
  }
  const { checked, label, description, disabled = false, onChange } = options;
  const wrap = el(doc, "div", { class: "pf-switch-row" });
  const copy = el(doc, "div", { class: "pf-switch-copy" }, [
    el(doc, "span", { class: "pf-switch-label", text: label }),
    description ? el(doc, "span", { class: "pf-switch-desc", text: description }) : null,
  ]);
  const btn = el(doc, "button", {
    type: "button",
    role: "switch",
    class: `pf-switch${checked ? " is-on" : ""}`,
    "aria-checked": checked ? "true" : "false",
    "aria-label": label,
    disabled,
    onClick: () => {
      if (disabled) return;
      onChange?.(!checked);
    },
  }, [el(doc, "span", { class: "pf-switch-thumb" })]);
  wrap.append(copy, btn);
  return wrap;
}

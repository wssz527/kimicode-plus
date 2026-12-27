/* 由 plugins/notifier-src/build/bundle.mjs 生成 */

// plugins/notifier-src/src/state/commands.js
var PLUGIN_ID = "kimicode-plus.notifier";
var COMMAND_OPEN = "kimicode-plus.notifier.open";
var COMMAND_TEST = "kimicode-plus.notifier.test";

// plugins/build/shared/dom.js
function observeTheme(ctx, root, applyScheme = () => {
}) {
  const applyTheme = (theme) => {
    const scheme = theme?.scheme === "dark" ? "dark" : "light";
    root.dataset.ekdpScheme = scheme;
    root.dataset.colorScheme = scheme;
    applyScheme(scheme);
  };
  applyTheme(ctx.ui?.theme?.());
  const themeSub = ctx.ui?.onThemeChange?.(applyTheme);
  return () => themeSub?.dispose?.();
}
function surfaceClasses(mapping, value) {
  const classes = String(value);
  const names = classes.split(/\s+/);
  const shared = names.map((name) => Object.hasOwn(mapping, name) ? mapping[name] : "").filter(Boolean);
  if (shared.some((name) => name.startsWith("ekdp-p-btn "))) {
    if (names.some((name) => /(?:^|--|is-)primary$/.test(name))) shared.push("ekdp-p-btn-primary");
    else if (names.some((name) => /(?:^|--|is-)danger$/.test(name))) shared.push("ekdp-p-btn-danger");
    else if (names.some((name) => /(?:^|--|is-)(?:ghost|quiet)$/.test(name))) shared.push("ekdp-p-btn-ghost");
  }
  return shared.length ? classes + " " + shared.join(" ") : classes;
}
function drawIcon(doc, paths, size, stroke = "1.9") {
  const create = (tag) => typeof doc.createElementNS === "function" ? doc.createElementNS("http://www.w3.org/2000/svg", tag) : doc.createElement(tag);
  const svg = create("svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", stroke);
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  for (const d of paths) {
    const path = create("path");
    path.setAttribute("d", d);
    if (typeof svg.append === "function") svg.append(path);
    else svg.appendChild(path);
  }
  return svg;
}

// plugins/notifier-src/src/ui/dom.js
var BELL_ICON_PATH = "M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0";
var ICONS = Object.freeze({
  bell: [
    "M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9",
    "M13.73 21a2 2 0 0 1-3.46 0"
  ],
  plus: ["M12 5v14", "M5 12h14"],
  send: ["M22 2 11 13", "M22 2 15 22 11 13 2 9 22 2"],
  play: ["M6 4l14 8-14 8V4Z"],
  trash: [
    "M3 6h18",
    "M8 6V4h8v2",
    "M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"
  ],
  edit: [
    "M12 20h9",
    "M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5Z"
  ],
  upload: [
    "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4",
    "M17 8l-5-5-5 5",
    "M12 3v12"
  ],
  volume: [
    "M11 5 6 9H2v6h4l5 4V5Z",
    "M15.54 8.46a5 5 0 0 1 0 7.07",
    "M19.07 4.93a10 10 0 0 1 0 14.14"
  ],
  moon: ["M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79Z"],
  check: ["M20 6 9 17l-5-5"],
  alert: [
    "M10.3 3.9 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z",
    "M12 9v4",
    "M12 17h.01"
  ],
  shield: ["M12 3l7 3v5c0 4.5-2.9 8.4-7 10-4.1-1.6-7-5.5-7-10V6l7-3Z"]
});
function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return "0 B";
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MiB`;
}
function formatDateTime(ts) {
  const n = typeof ts === "number" ? ts : Date.parse(String(ts || ""));
  if (!Number.isFinite(n) || n <= 0) return "--";
  const d = new Date(n);
  const pad = (v) => String(v).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
var SHARED_CLASSES = {
  "nt-title": "ekdp-p-title",
  "nt-tabs": "ekdp-p-tabs",
  "nt-tab": "ekdp-p-tab",
  "nt-card": "ekdp-p-card",
  "nt-btn": "ekdp-p-btn ekdp-p-btn-sm",
  "nt-input": "ekdp-p-input",
  "nt-select": "ekdp-p-select",
  "nt-empty": "ekdp-p-empty"
};
var surfaceClasses2 = (value) => surfaceClasses(SHARED_CLASSES, value);
function el(doc, tag, attrs = null, children = []) {
  const node = doc.createElement(tag);
  let deferredSelectValue;
  if (attrs && typeof attrs === "object") {
    for (const [key, val] of Object.entries(attrs)) {
      if (val === void 0 || val === null || val === false) continue;
      if (key === "class") {
        node.className = surfaceClasses2(val);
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
    if (child === void 0 || child === null || child === false) continue;
    if (typeof child === "string" || typeof child === "number") {
      node.append(doc.createTextNode(String(child)));
    } else {
      node.append(child);
    }
  }
  if (deferredSelectValue !== void 0) {
    node.value = deferredSelectValue;
  }
  return node;
}
function createSvg(doc, paths, size = 14) {
  return drawIcon(doc, paths, size);
}
function inlineConfirmation(doc, { button, prompt, confirm, run, icons = [] }) {
  const region = el(doc, "div", { class: "nt-confirm" });
  const trigger = el(doc, "button", { type: "button", class: "nt-btn is-danger is-xs", onClick: open }, [
    icons.length ? createSvg(doc, icons, 12) : null,
    button
  ]);
  function close() {
    region.replaceChildren(trigger);
  }
  function open() {
    const approve = el(doc, "button", { type: "button", class: "nt-btn is-danger is-xs", text: confirm, onClick: async () => {
      approve.disabled = true;
      cancel.disabled = true;
      try {
        await run();
      } finally {
        close();
      }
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

// plugins/notifier-src/src/styles/notifier.css
var notifier_default = '.ekdp-notifier-host { display: flex; flex-direction: column; flex: 1 1 auto; min-width: 0; min-height: 0; height: 100%; color-scheme: light; color: var(--ekdp-text); font: 13px/1.5 var(--ekdp-font-ui); }\n.ekdp-notifier-host:is([data-ekdp-scheme="dark"], [data-color-scheme="dark"]) { color-scheme: dark; }\n:where(.ekdp-notifier-host) * { box-sizing: border-box; }\n:where(.ekdp-notifier-host) .nt-shell { display: flex; flex-direction: column; flex: 1 1 auto; min-width: 0; min-height: 0; background: var(--ekdp-bg); -webkit-app-region: no-drag; }\n:where(.ekdp-notifier-host) .nt-shell.is-settings { border: 1px solid var(--ekdp-line); border-radius: 8px; overflow: hidden; }\n:where(.ekdp-notifier-host) button, :where(.ekdp-notifier-host) input, :where(.ekdp-notifier-host) select, :where(.ekdp-notifier-host) summary { -webkit-app-region: no-drag; font-family: inherit; }\n:where(.ekdp-notifier-host) button:focus-visible, :where(.ekdp-notifier-host) input:focus-visible, :where(.ekdp-notifier-host) select:focus-visible, :where(.ekdp-notifier-host) summary:focus-visible { outline: 2px solid var(--ekdp-accent); outline-offset: 1px; }\n:where(.ekdp-notifier-host) .nt-head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; padding: 12px 14px 10px; border-bottom: 1px solid var(--ekdp-line); background: var(--ekdp-bg); }\n:where(.ekdp-notifier-host) .nt-head-left { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1 1 180px; }\n:where(.ekdp-notifier-host) .nt-head > .nt-btn { flex-shrink: 0; }\n:where(.ekdp-notifier-host) .nt-head-icon { display: inline-flex; align-items: center; justify-content: center; color: var(--ekdp-accent); flex-shrink: 0; }\n:where(.ekdp-notifier-host) .nt-title-wrap { display: flex; flex-direction: column; min-width: 0; }\n:where(.ekdp-notifier-host) .nt-title-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }\n:where(.ekdp-notifier-host) .nt-title { line-height: 1.3; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n:where(.ekdp-notifier-host) .nt-sub { font-size: 11.5px; color: var(--ekdp-text-muted); font-variant-numeric: tabular-nums; }\n:where(.ekdp-notifier-host) .nt-pill { display: inline-flex; align-items: center; gap: 5px; padding: 2px 7px; border-radius: 999px; font-size: 11px; font-weight: 500; background: var(--ekdp-bg-secondary); color: var(--ekdp-text-muted); white-space: nowrap; }\n:where(.ekdp-notifier-host) .nt-pill.is-ok { background: color-mix(in srgb, var(--ekdp-success) 14%, transparent); color: var(--ekdp-success); }\n:where(.ekdp-notifier-host) .nt-pill.is-warn { background: color-mix(in srgb, var(--ekdp-warning) 15%, transparent); color: var(--ekdp-warning); }\n:where(.ekdp-notifier-host) .nt-pill.is-danger { background: color-mix(in srgb, var(--ekdp-danger) 15%, transparent); color: var(--ekdp-danger); }\n:where(.ekdp-notifier-host) .nt-pill.is-accent { background: color-mix(in srgb, var(--ekdp-accent) 14%, transparent); color: var(--ekdp-accent); }\n.ekdp-notifier-host .nt-tabs { display: flex; flex-wrap: nowrap; align-items: center; flex-shrink: 0; gap: 2px; margin: 10px 14px 0; padding: 2px; border: 1px solid var(--ekdp-line); border-radius: 8px; background: var(--ekdp-bg); overflow-x: auto; scrollbar-width: none; }\n:where(.ekdp-notifier-host) .nt-tabs::-webkit-scrollbar { display: none; }\n:where(.ekdp-notifier-host) .nt-tab { flex: 1 0 auto; display: inline-flex; align-items: center; justify-content: center; gap: 4px; min-height: 23px; padding: 5px 12px; border: 0; border-radius: 6px; background: transparent; color: var(--ekdp-text-muted); font-size: 13px; font-weight: 500; cursor: pointer; white-space: nowrap; transition: background 120ms ease, color 120ms ease; }\n:where(.ekdp-notifier-host) .nt-tab:hover { background: var(--ekdp-hover); color: var(--ekdp-text); }\n:where(.ekdp-notifier-host) .nt-tab[aria-selected="true"] { background: var(--color-surface-raised, var(--ekdp-active)); border-color: transparent; color: var(--ekdp-text); font-weight: 500; }\n:where(.ekdp-notifier-host) .nt-tab-count { font-size: 10.5px; padding: 0 5px; border-radius: 999px; background: var(--ekdp-hover); color: var(--ekdp-text-muted); font-variant-numeric: tabular-nums; }\n:where(.ekdp-notifier-host) .nt-tab[aria-selected="true"] .nt-tab-count { background: color-mix(in srgb, var(--ekdp-accent) 14%, transparent); color: var(--ekdp-accent); }\n:where(.ekdp-notifier-host) .nt-notice-wrap { padding: 8px 14px 0; }\n:where(.ekdp-notifier-host) .nt-notice { padding: 7px 10px; border-radius: 6px; border: 1px solid var(--ekdp-line); background: var(--ekdp-bg-secondary); font-size: 12px; color: var(--ekdp-text); display: flex; align-items: center; justify-content: space-between; gap: 8px; }\n:where(.ekdp-notifier-host) .nt-notice.is-ok { border-color: color-mix(in srgb, var(--ekdp-success) 36%, transparent); background: color-mix(in srgb, var(--ekdp-success) 10%, transparent); color: var(--ekdp-success); }\n:where(.ekdp-notifier-host) .nt-notice.is-warn { border-color: color-mix(in srgb, var(--ekdp-warning) 40%, transparent); background: color-mix(in srgb, var(--ekdp-warning) 10%, transparent); color: var(--ekdp-warning); }\n:where(.ekdp-notifier-host) .nt-notice.is-error { border-color: color-mix(in srgb, var(--ekdp-danger) 40%, transparent); background: color-mix(in srgb, var(--ekdp-danger) 10%, transparent); color: var(--ekdp-danger); }\n:where(.ekdp-notifier-host) .nt-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 12px 14px 18px; }\n:where(.ekdp-notifier-host) .nt-pane { display: flex; flex-direction: column; gap: 12px; }\n:where(.ekdp-notifier-host) .nt-pane[hidden] { display: none; }\n:where(.ekdp-notifier-host) .nt-sec-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }\n:where(.ekdp-notifier-host) .nt-sec-title { margin: 0; font-size: 12.5px; font-weight: 600; color: var(--ekdp-text); }\n:where(.ekdp-notifier-host) .nt-sec-sub { font-size: 11.5px; color: var(--ekdp-text-muted); font-variant-numeric: tabular-nums; }\n:where(.ekdp-notifier-host) .nt-card { display: flex; flex-direction: column; gap: 8px; padding: 12px 14px; background: var(--ekdp-surface); border: 0; border-radius: var(--radius-xl, 16px); }\n:where(.ekdp-notifier-host) .nt-card.is-muted { opacity: 0.72; }\n:where(.ekdp-notifier-host) .nt-card.is-editor { background: var(--ekdp-bg-secondary); border: 1px solid var(--ekdp-border); }\n:where(.ekdp-notifier-host) .nt-card-top { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px 8px; }\n:where(.ekdp-notifier-host) .nt-card-top > .nt-switch { flex-shrink: 0; }\n:where(.ekdp-notifier-host) .nt-card-title-row { display: flex; align-items: center; gap: 6px; min-width: 0; flex: 1 1 auto; }\n:where(.ekdp-notifier-host) .nt-card-title { font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n:where(.ekdp-notifier-host) .nt-url-preview { font-family: var(--ekdp-font-mono); font-size: 11.5px; color: var(--ekdp-text-muted); background: var(--ekdp-bg-secondary); padding: 4px 7px; border-radius: 6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n:where(.ekdp-notifier-host) .nt-chip-row { display: flex; flex-wrap: wrap; gap: 5px; }\n:where(.ekdp-notifier-host) .nt-chip { display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border-radius: 999px; font-size: 11px; background: var(--ekdp-bg-secondary); border: 1px solid var(--ekdp-line); color: var(--ekdp-text-muted); }\n:where(.ekdp-notifier-host) .nt-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }\n:where(.ekdp-notifier-host) .nt-btn { display: inline-flex; align-items: center; justify-content: center; gap: 5px; height: 32px; padding: 0 12px; border: 1px solid transparent; border-radius: var(--radius-button, 10px); font-size: 13px; font-weight: 500; cursor: pointer; white-space: nowrap; }\n:where(.ekdp-notifier-host) .nt-btn:where(:not(.is-primary,.is-danger,.is-ghost)):hover:not(:disabled) { background: color-mix(in srgb, var(--ekdp-text) 6%, var(--ekdp-hover)); }\n:where(.ekdp-notifier-host) .nt-btn:disabled { opacity: 0.5; cursor: not-allowed; }\n:where(.ekdp-notifier-host) .nt-btn.is-xs { height: 28px; padding: 0 10px; border-radius: 8px; font-size: 12px; }\n:where(.ekdp-notifier-host) .nt-btn.is-primary { border-color: var(--ekdp-accent); }\n:where(.ekdp-notifier-host) .nt-btn.is-primary:hover:not(:disabled) { filter: brightness(0.95); }\n:where(.ekdp-notifier-host) .nt-btn.is-danger { border-color: color-mix(in srgb, var(--ekdp-danger) 45%, transparent); }\n:where(.ekdp-notifier-host) .nt-btn.is-ghost { background: transparent; border-color: transparent; }\n:where(.ekdp-notifier-host) .nt-btn.is-ghost:hover:not(:disabled) { background: var(--ekdp-hover); }\n:where(.ekdp-notifier-host) .nt-tpl-grid { display: flex; flex-wrap: wrap; gap: 5px; }\n:where(.ekdp-notifier-host) .nt-tpl-btn { height: 28px; padding: 0 10px; border-radius: 8px; border: 1px solid transparent; background: var(--ekdp-hover); color: var(--ekdp-text-muted); font-size: 12px; font-weight: 500; cursor: pointer; }\n:where(.ekdp-notifier-host) .nt-tpl-btn[aria-pressed="true"] { border-color: var(--ekdp-accent); background: color-mix(in srgb, var(--ekdp-accent) 12%, transparent); color: var(--ekdp-accent); font-weight: 500; }\n:where(.ekdp-notifier-host) .nt-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }\n:where(.ekdp-notifier-host) .nt-label { font-size: 11.5px; color: var(--ekdp-text-muted); font-weight: 500; }\n:where(.ekdp-notifier-host) .nt-input, :where(.ekdp-notifier-host) .nt-select { width: 100%; height: 30px; padding: 0 8px; }\n:where(.ekdp-notifier-host) .nt-input.is-mono { font-family: var(--ekdp-font-mono); font-size: 12px; }\n:where(.ekdp-notifier-host) .nt-grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(136px, 1fr)); gap: 8px; }\n:where(.ekdp-notifier-host) .nt-setting-rows { display: flex; flex-direction: column; gap: 0; border-top: 1px solid var(--ekdp-line); }\n:where(.ekdp-notifier-host) .nt-setting-rows > .nt-field { display: flex; flex-direction: row; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 12px; padding: 8px 0; }\n:where(.ekdp-notifier-host) .nt-setting-rows > .nt-field + .nt-field { border-top: 1px solid var(--ekdp-line); }\n:where(.ekdp-notifier-host) .nt-setting-rows .nt-label { flex: 1 1 140px; min-width: 0; font-size: 12.5px; color: var(--ekdp-text); font-weight: 400; line-height: 1.4; }\n:where(.ekdp-notifier-host) .nt-setting-rows .nt-input { flex: 0 0 auto; min-height: 28px; width: 108px; max-width: 100%; height: 28px; font-variant-numeric: tabular-nums; }\n:where(.ekdp-notifier-host) .nt-setting-rows .nt-input[type="number"] { width: 88px; text-align: right; }\n:where(.ekdp-notifier-host) .nt-setting-rows .nt-input:disabled { opacity: 0.5; cursor: not-allowed; }\n:where(.ekdp-notifier-host) .nt-hint { margin: 0; font-size: 11.5px; color: var(--ekdp-text-muted); line-height: 1.45; }\n:where(.ekdp-notifier-host) .nt-check-row { display: flex; align-items: flex-start; gap: 7px; font-size: 12px; line-height: 1.45; color: var(--ekdp-text); cursor: pointer; }\n:where(.ekdp-notifier-host) .nt-check-row input { flex: 0 0 auto; margin: 2px 0 0; accent-color: var(--ekdp-accent); cursor: pointer; }\n:where(.ekdp-notifier-host) .nt-check-row input:disabled { cursor: not-allowed; opacity: 0.5; }\n:where(.ekdp-notifier-host) .nt-check-row:has(input:disabled) { color: var(--ekdp-text-muted); cursor: not-allowed; }\n:where(.ekdp-notifier-host) .nt-setting-rows + .nt-check-row { border-top: 1px solid var(--ekdp-line); padding-top: 8px; }\n:where(.ekdp-notifier-host) .nt-check-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 6px; }\n:where(.ekdp-notifier-host) .nt-switch { display: inline-flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--ekdp-text); cursor: pointer; user-select: none; min-width: 0; }\n:where(.ekdp-notifier-host) .nt-switch-text { font-size: 12px; color: var(--ekdp-text-muted); white-space: nowrap; }\n:where(.ekdp-notifier-host) .nt-switch input { margin: 0; cursor: pointer; flex: 0 0 auto; }\n:where(.ekdp-notifier-host) .nt-switch input:not(.ekdp-p-switch) { accent-color: var(--ekdp-accent); }\n:where(.ekdp-notifier-host) .nt-switch input:disabled { cursor: not-allowed; opacity: 0.5; }\n:where(.ekdp-notifier-host) .nt-setting-row { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px 12px; width: 100%; padding: 8px 0; }\n:where(.ekdp-notifier-host) .nt-setting-label { flex: 1 1 140px; min-width: 0; font-size: 12.5px; color: var(--ekdp-text); line-height: 1.4; }\n:where(.ekdp-notifier-host) .nt-test-res { font-size: 11.5px; padding: 6px 8px; border-radius: 6px; background: var(--ekdp-bg-secondary); border: 1px solid var(--ekdp-line); word-break: break-word; font-variant-numeric: tabular-nums; }\n:where(.ekdp-notifier-host) .nt-test-res.is-ok { border-color: color-mix(in srgb, var(--ekdp-success) 36%, transparent); background: color-mix(in srgb, var(--ekdp-success) 9%, transparent); color: var(--ekdp-success); }\n:where(.ekdp-notifier-host) .nt-test-res.is-error { border-color: color-mix(in srgb, var(--ekdp-danger) 38%, transparent); background: color-mix(in srgb, var(--ekdp-danger) 9%, transparent); color: var(--ekdp-danger); }\n:where(.ekdp-notifier-host) .nt-empty { padding: 16px 12px; display: flex; flex-direction: column; gap: 6px; }\n:where(.ekdp-notifier-host) .nt-empty strong { font-size: 13px; }\n:where(.ekdp-notifier-host) .nt-empty p { margin: 0; font-size: 12px; color: var(--ekdp-text-muted); }\n:where(.ekdp-notifier-host) .nt-event-controls { display: flex; flex-direction: column; gap: 0; margin-top: 2px; border-top: 1px solid var(--ekdp-line); }\n:where(.ekdp-notifier-host) .nt-event-controls > .nt-switch + .nt-switch { border-top: 1px solid var(--ekdp-line); }\n:where(.ekdp-notifier-host) .nt-sound-pick { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 8px; padding-top: 8px; border-top: 1px solid var(--ekdp-line); }\n:where(.ekdp-notifier-host) .nt-sound-pick .nt-select { flex: 1 1 150px; min-width: 0; min-height: 28px; height: 28px; }\n:where(.ekdp-notifier-host) .nt-sound-pick .nt-btn { flex: 0 0 auto; }\n:where(.ekdp-notifier-host) .nt-sound-pick:has(.nt-select:disabled) { opacity: 0.65; }\n:where(.ekdp-notifier-host) .nt-slider-row { display: flex; align-items: center; gap: 10px; }\n:where(.ekdp-notifier-host) .nt-slider { flex: 1 1 auto; accent-color: var(--ekdp-accent); cursor: pointer; }\n:where(.ekdp-notifier-host) .nt-slider-val { min-width: 40px; text-align: right; font-size: 12.5px; font-weight: 600; font-variant-numeric: tabular-nums; }\n:where(.ekdp-notifier-host) .nt-quota-bar { width: 100%; height: 6px; border-radius: 999px; background: var(--ekdp-bg-secondary); overflow: hidden; border: 1px solid var(--ekdp-line); }\n:where(.ekdp-notifier-host) .nt-quota-fill { height: 100%; background: var(--ekdp-accent); border-radius: 999px; }\n:where(.ekdp-notifier-host) .nt-quota-fill.is-warn { background: var(--ekdp-warning); }\n:where(.ekdp-notifier-host) .nt-quota-fill.is-danger { background: var(--ekdp-danger); }\n:where(.ekdp-notifier-host) .nt-list { display: flex; flex-direction: column; gap: 6px; }\n:where(.ekdp-notifier-host) .nt-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 7px 9px; border-radius: 6px; background: var(--ekdp-bg-secondary); min-width: 0; }\n:where(.ekdp-notifier-host) .nt-row-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 auto; }\n:where(.ekdp-notifier-host) .nt-row-title { font-size: 12.5px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n:where(.ekdp-notifier-host) .nt-row-sub { font-size: 11px; color: var(--ekdp-text-muted); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n:where(.ekdp-notifier-host) .nt-audit-row { display: flex; flex-direction: column; gap: 4px; padding: 8px 9px; border-radius: 6px; background: var(--ekdp-bg-secondary); border: 1px solid var(--ekdp-line); font-size: 11.5px; }\n:where(.ekdp-notifier-host) .nt-audit-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }\n:where(.ekdp-notifier-host) .nt-audit-tags { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; }\n:where(.ekdp-notifier-host) .nt-audit-target { font-family: var(--ekdp-font-mono); font-size: 11px; color: var(--ekdp-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n:where(.ekdp-notifier-host) .nt-audit-detail { color: var(--ekdp-text-muted); word-break: break-word; }\n:where(.ekdp-notifier-host) .nt-code { margin: 0; padding: 8px; border-radius: 6px; background: var(--ekdp-bg); border: 1px solid var(--ekdp-line); font-family: var(--ekdp-font-mono); font-size: 11px; line-height: 1.45; overflow-x: auto; color: var(--ekdp-text-muted); white-space: pre; }\n:where(.ekdp-notifier-host) .nt-file-input { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }\n@media (prefers-reduced-motion: reduce) {\n  :where(.ekdp-notifier-host) .nt-tab, :where(.ekdp-notifier-host) .nt-btn, :where(.ekdp-notifier-host) .nt-quota-fill { transition: none; }\n}\n\n.ekdp-notifier-host .nt-slot { display: contents; }\n.ekdp-notifier-host .nt-confirm { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }\n.ekdp-notifier-host .nt-pill[hidden], .ekdp-notifier-host .nt-chip[hidden], .ekdp-notifier-host .nt-test-res[hidden] { display: none; }\n';

// plugins/notifier-src/src/model/events.js
var EVENT_REPLAY_GRACE_MS = 5e3;
var EVENT_TYPES = Object.freeze([
  {
    id: "approval_needed",
    label: "需要人工审批",
    desc: "会话工具调用或操作等待人工批准时触发",
    urgent: true,
    defaultSound: "builtin:alert-double",
    feishuTemplate: "orange"
  },
  {
    id: "turn_completed",
    label: "长任务回合完成",
    desc: "主回合完成且耗时达到最小阈值时触发",
    urgent: false,
    defaultSound: "builtin:chime",
    feishuTemplate: "green"
  },
  {
    id: "turn_error",
    label: "回合异常中断",
    desc: "回合报错或执行失败中断时触发",
    urgent: true,
    defaultSound: "builtin:alert-double",
    feishuTemplate: "red"
  },
  {
    id: "quota_recovered",
    label: "额度恢复 / 续跑",
    desc: "429 额度恢复或自动续跑触发时触发",
    urgent: false,
    defaultSound: "builtin:soft-chord",
    feishuTemplate: "blue"
  }
]);
var EVENT_TYPE_MAP = Object.freeze(
  Object.fromEntries(EVENT_TYPES.map((item) => [item.id, item]))
);
function formatIsoTimestamp(nowMs) {
  return new Date(nowMs).toISOString();
}
function formatDurationSec(sec) {
  const n = Math.max(0, Math.round(Number(sec) || 0));
  if (n < 60) return `${n} 秒`;
  const m = Math.floor(n / 60);
  const rem = n % 60;
  return rem > 0 ? `${m} 分 ${rem} 秒` : `${m} 分钟`;
}
function truncateText(text, maxLen = 140) {
  const s = String(text ?? "").replace(/\s+/g, " ").trim();
  if (s.length <= maxLen) return s;
  return `${s.slice(0, maxLen - 1)}…`;
}
function stripHtmlTags(text) {
  return String(text ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}
var SAFE_SESSION_TITLE_MAX = 24;
function sanitizeSessionLabel(sessionId = "", sessionTitle = "") {
  const id = stripHtmlTags(String(sessionId || "")).replace(/[^\w.-]+/g, "_");
  const title = stripHtmlTags(String(sessionTitle || ""));
  if (title) {
    return truncateText(title, SAFE_SESSION_TITLE_MAX) + (id ? ` (${id.slice(0, 8)})` : "");
  }
  if (id) {
    return id.length > 12 ? `${id.slice(0, 12)}…` : id;
  }
  return "全局";
}
function buildMinimalApprovalNotification({ sessionId = "", sessionTitle = "", pendingCount = 1, toolCategory = "" } = {}) {
  const count = Math.max(1, Math.round(Number(pendingCount) || 1));
  const category = stripHtmlTags(String(toolCategory || "")).trim();
  const safeCategory = /^[\w\u4e00-\u9fa5 ·-]{1,20}$/.test(category) ? category : "";
  return {
    event: "approval_pending",
    title: "等待人工审批",
    summary: safeCategory ? `会话有 ${count} 项待审批交互（${safeCategory}），请回到 Kimi Code 客户端确认。` : `会话有 ${count} 项待审批交互，请回到 Kimi Code 客户端确认。`,
    sessionLabel: sanitizeSessionLabel(sessionId, sessionTitle)
  };
}
function isQuotaErrorCode(code) {
  if (code === 429) return true;
  const s = String(code ?? "").trim().toLowerCase();
  return s === "429" || s.includes("429") || s.includes("rate_limit") || s.includes("quota");
}
function stableEventTimestampMs(raw, payload = null) {
  const sources = raw && typeof raw === "object" ? [raw, payload && typeof payload === "object" ? payload : null] : [];
  for (const src of sources) {
    if (!src) continue;
    for (const field of ["timestamp", "ts", "at", "endedAt", "ended_at", "detectedAt", "createdAt", "created_at"]) {
      const value = src[field];
      if (typeof value === "number" && Number.isFinite(value) && value > 0) {
        return Math.round(value);
      }
      if (typeof value === "string" && value.trim()) {
        const parsed = Date.parse(value.trim());
        if (Number.isFinite(parsed)) return parsed;
      }
    }
  }
  return 0;
}
function buildTurnEventKey(sessionId, turnId, outcome, timestampMs, streamIdentity = "") {
  const sid = String(sessionId || "").trim();
  const tid = String(turnId || "").trim();
  if (tid) return `turn:${sid}:${tid}:${outcome}`;
  const identity = String(streamIdentity || "").trim() || String(timestampMs > 0 ? timestampMs : "");
  if (identity) return `turn:${sid}:${outcome}:${identity}`;
  return "";
}
function buildRequestErrorKey(sessionId, requestId, turnId, statusCode, errorCode, timestampMs, streamIdentity = "") {
  const sid = String(sessionId || "").trim();
  const identity = String(requestId || "").trim() || String(streamIdentity || "").trim() || String(turnId || "").trim() || String(timestampMs > 0 ? timestampMs : "");
  if (!identity) return "";
  const code = String(statusCode ?? errorCode ?? "").trim() || "unknown";
  return `reqerr:${sid}:${identity}:${code}`;
}
function buildRecoveryEventKey(eventId, bootScopedSeq, timestampMs, sessionId) {
  const identity = String(eventId ?? "").trim() || String(bootScopedSeq ?? "").trim() || String(timestampMs > 0 ? timestampMs : "");
  if (!identity) return "";
  return `recovery:${identity}:${String(sessionId || "").trim()}`;
}
function eventStreamIdentityOf(raw) {
  if (!raw || typeof raw !== "object") return "";
  for (const field of ["eventId", "event_id", "requestId", "request_id", "id"]) {
    const value = raw[field];
    if (value === void 0 || value === null) continue;
    const text = typeof value === "number" ? Number.isFinite(value) ? String(value) : "" : String(value).trim();
    if (text) return text;
  }
  const bootId = String(raw._bootId ?? raw.bootId ?? "").trim();
  const seqVal = raw._seq ?? raw.seq;
  if (bootId && seqVal !== void 0 && seqVal !== null) {
    const seqText = typeof seqVal === "number" ? Number.isFinite(seqVal) ? String(seqVal) : "" : String(seqVal).trim();
    if (seqText) return `${bootId}:${seqText}`;
  }
  return "";
}

// plugins/notifier-src/src/model/filter.js
function parseMinutesOfDay(hhmm) {
  const m = /^(\d{2}):(\d{2})$/.exec(String(hhmm || ""));
  if (!m) return null;
  return Number.parseInt(m[1], 10) * 60 + Number.parseInt(m[2], 10);
}
function isWithinDndWindow(date, startHHMM, endHHMM) {
  const start = parseMinutesOfDay(startHHMM);
  const end = parseMinutesOfDay(endHHMM);
  if (start === null || end === null || start === end) return false;
  const d = date instanceof Date ? date : new Date(date);
  const cur = d.getHours() * 60 + d.getMinutes();
  if (start < end) {
    return cur >= start && cur < end;
  }
  return cur >= start || cur < end;
}
function evaluateFilterDecision({
  eventKind,
  sessionId = "",
  durationSec = null,
  nowMs = Date.now(),
  config,
  cooldownMap
}) {
  const evMeta = EVENT_TYPE_MAP[eventKind];
  const evRule = config?.events?.[eventKind];
  if (!evMeta || !evRule) {
    return { allowWebhook: false, allowSound: false, reason: "未知事件类型" };
  }
  if (!evRule.webhook && !evRule.sound) {
    return { allowWebhook: false, allowSound: false, reason: "事件已关闭" };
  }
  const filters = config.filters || {};
  if (eventKind === "turn_completed" && filters.minTurnDurationSec > 0) {
    if (typeof durationSec !== "number" || !Number.isFinite(durationSec) || durationSec < filters.minTurnDurationSec) {
      return {
        allowWebhook: false,
        allowSound: false,
        reason: `耗时 ${typeof durationSec === "number" ? `${Math.round(durationSec)}s` : "未知"} 低于最小阈值 ${filters.minTurnDurationSec}s`
      };
    }
  }
  if (filters.dndEnabled && isWithinDndWindow(new Date(nowMs), filters.dndStart, filters.dndEnd)) {
    const urgentPass = Boolean(filters.dndAllowUrgent && evMeta.urgent);
    if (!urgentPass) {
      return {
        allowWebhook: false,
        allowSound: false,
        skippedByDnd: true,
        reason: `静默时段（${filters.dndStart}–${filters.dndEnd}）已跳过`
      };
    }
  }
  const cooldownMs = Math.max(0, Number(filters.cooldownSec) || 0) * 1e3;
  const cdKey = cooldownKey(sessionId, eventKind);
  if (eventKind !== "approval_needed" && cooldownMs > 0 && cooldownMap instanceof Map) {
    const lastAt = cooldownMap.get(cdKey);
    if (typeof lastAt === "number" && nowMs - lastAt < cooldownMs) {
      return {
        allowWebhook: false,
        allowSound: false,
        reason: `冷却防抖中（${filters.cooldownSec}s 内已触发）`
      };
    }
  }
  return {
    allowWebhook: Boolean(evRule.webhook),
    allowSound: Boolean(evRule.sound && evRule.soundId !== "none"),
    soundId: evRule.soundId,
    reason: ""
  };
}
function cooldownKey(sessionId, eventKind) {
  return `${sessionId || "global"}::${eventKind}`;
}
function nextDndBoundary(now, startHHMM, endHHMM) {
  const start = parseMinutesOfDay(startHHMM);
  const end = parseMinutesOfDay(endHHMM);
  if (start === null || end === null || start === end) return 0;
  return Math.min(...[start, end].map((minutes) => {
    const boundary = new Date(now);
    boundary.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
    if (+boundary <= now) boundary.setDate(boundary.getDate() + 1);
    return +boundary;
  }));
}

// plugins/notifier-src/src/model/config.js
var STORAGE_CONFIG_KEY = "notifier.config";
var CHANNEL_TYPES = Object.freeze([
  {
    id: "feishu",
    label: "飞书",
    shortLabel: "飞书",
    placeholder: "https://open.feishu.cn/open-apis/bot/v2/hook/...",
    hint: "飞书 / Lark 自定义机器人 HTTPS Webhook，可选签名校验（HMAC-SHA256）。"
  },
  {
    id: "dingtalk",
    label: "钉钉",
    shortLabel: "钉钉",
    placeholder: "https://oapi.dingtalk.com/robot/send?access_token=...",
    hint: "钉钉自定义机器人 HTTPS Webhook，发送 Markdown 消息并支持可选加签。"
  },
  {
    id: "telegram",
    label: "Telegram",
    shortLabel: "Telegram",
    placeholder: "123456789:AAH...",
    hint: "通过官方 api.telegram.org 发送 Bot 消息，需填写 Bot Token 与目标 Chat ID。"
  },
  {
    id: "bark",
    label: "Bark (iOS)",
    shortLabel: "Bark",
    placeholder: "https://api.day.app/<device_key>",
    hint: "向 Bark HTTPS 端点发送 JSON 推送，可选分组、铃声与通知级别。"
  },
  {
    id: "custom",
    label: "通用 Webhook",
    shortLabel: "HTTPS",
    placeholder: "https://hooks.example.com/kimicode-plus",
    hint: "POST 标准化 JSON 载荷（source / event / title / summary / sessionId / timestamp）。"
  }
]);
var BARK_LEVELS = Object.freeze([
  { value: "", label: "默认" },
  { value: "active", label: "默认响铃（active）" },
  { value: "timeSensitive", label: "时效性通知（timeSensitive）" },
  { value: "passive", label: "静默收入通知栏" },
  { value: "critical", label: "重要警告（critical）" }
]);
var CHANNEL_TYPE_MAP = Object.freeze(
  Object.fromEntries(CHANNEL_TYPES.map((item) => [item.id, item]))
);
function createDefaultConfig() {
  const events = {};
  for (const ev of EVENT_TYPES) {
    events[ev.id] = {
      webhook: true,
      sound: true,
      soundId: ev.defaultSound
    };
  }
  return {
    version: 1,
    channels: [],
    events,
    filters: {
      minTurnDurationSec: 30,
      cooldownSec: 30,
      dndEnabled: false,
      dndStart: "23:00",
      dndEnd: "08:00",
      dndAllowUrgent: true
    },
    audio: {
      masterVolume: 70
    }
  };
}
function clampInt(raw, min, max, fallback) {
  const n = typeof raw === "number" ? raw : Number.parseFloat(String(raw ?? "").trim());
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}
function normalizeHHMM(raw, fallback) {
  const s = typeof raw === "string" ? raw.trim() : "";
  const m = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (!m) return fallback;
  const hh = Number.parseInt(m[1], 10);
  const mm = Number.parseInt(m[2], 10);
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return fallback;
  }
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}
function generateId(prefix = "ch") {
  try {
    if (globalThis.crypto?.randomUUID) {
      return `${prefix}_${globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
    }
  } catch {
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
function normalizeChannel(raw, vaultSummary = null) {
  const src = raw && typeof raw === "object" ? raw : {};
  const type = CHANNEL_TYPE_MAP[src.type] ? src.type : "custom";
  const allEventIds = EVENT_TYPES.map((e) => e.id);
  const events = Array.isArray(src.events) ? src.events.filter((id) => Boolean(EVENT_TYPE_MAP[id])) : allEventIds;
  const barkLevel = BARK_LEVELS.some((l) => l.value === src.barkLevel) ? src.barkLevel : "";
  const summary = vaultSummary && typeof vaultSummary === "object" ? vaultSummary : null;
  const summaryForChannel = summary && String(summary.channelId || "") === String(src.id || "") ? summary : null;
  return {
    id: typeof src.id === "string" && src.id.trim() ? src.id.trim() : generateId("ch"),
    name: typeof src.name === "string" ? src.name.trim().slice(0, 60) : "",
    type,
    originalType: type,
    enabled: typeof src.enabled === "boolean" ? src.enabled : true,
    events: events.length > 0 ? [...new Set(events)] : allEventIds,
    url: "",
    secret: "",
    feishuMsgType: src.feishuMsgType === "text" ? "text" : "interactive",
    botToken: "",
    chatId: typeof src.chatId === "string" ? src.chatId.trim() : "",
    barkGroup: typeof src.barkGroup === "string" ? src.barkGroup.trim().slice(0, 60) : "",
    barkSound: typeof src.barkSound === "string" ? src.barkSound.trim().slice(0, 60) : "",
    barkLevel,
    host: typeof src.host === "string" ? src.host.trim() : summaryForChannel?.host || "",
    hasUrl: typeof src.hasUrl === "boolean" ? src.hasUrl : summaryForChannel ? Boolean(summaryForChannel.hasUrl) : Boolean(src.url),
    hasBotToken: typeof src.hasBotToken === "boolean" ? src.hasBotToken : summaryForChannel ? Boolean(summaryForChannel.hasBotToken) : Boolean(src.botToken),
    hasSecret: typeof src.hasSecret === "boolean" ? src.hasSecret : summaryForChannel ? Boolean(summaryForChannel.hasSecret) : Boolean(src.secret)
  };
}
var CHANNEL_CREDENTIAL_FIELDS = Object.freeze(["url", "botToken", "secret"]);
function clearChannelCredentialFields(draft) {
  for (const field of CHANNEL_CREDENTIAL_FIELDS) {
    delete draft[field];
  }
  draft.hasUrl = false;
  draft.hasBotToken = false;
  draft.hasSecret = false;
}
function stripChannelSecrets(channel) {
  const ch = channel && typeof channel === "object" ? channel : {};
  const clean = { ...ch };
  delete clean.url;
  delete clean.secret;
  delete clean.botToken;
  if (typeof clean.hasUrl !== "boolean") clean.hasUrl = false;
  if (typeof clean.hasBotToken !== "boolean") clean.hasBotToken = false;
  if (typeof clean.hasSecret !== "boolean") clean.hasSecret = false;
  return clean;
}
var MAX_CHANNELS = 64;
function normalizeConfig(raw) {
  const defaults = createDefaultConfig();
  const src = raw && typeof raw === "object" ? raw : {};
  const channels = Array.isArray(src.channels) ? src.channels.map((item) => stripChannelSecrets(normalizeChannel(item))) : [];
  const events = {};
  const rawEvents = src.events && typeof src.events === "object" ? src.events : {};
  for (const ev of EVENT_TYPES) {
    const cur = rawEvents[ev.id] && typeof rawEvents[ev.id] === "object" ? rawEvents[ev.id] : {};
    const soundId = typeof cur.soundId === "string" && cur.soundId.trim() ? cur.soundId.trim() : ev.defaultSound;
    events[ev.id] = {
      webhook: typeof cur.webhook === "boolean" ? cur.webhook : defaults.events[ev.id].webhook,
      sound: typeof cur.sound === "boolean" ? cur.sound : defaults.events[ev.id].sound,
      soundId
    };
  }
  const rawFilters = src.filters && typeof src.filters === "object" ? src.filters : {};
  const filters = {
    minTurnDurationSec: clampInt(rawFilters.minTurnDurationSec, 0, 3600, defaults.filters.minTurnDurationSec),
    cooldownSec: clampInt(rawFilters.cooldownSec, 0, 3600, defaults.filters.cooldownSec),
    dndEnabled: typeof rawFilters.dndEnabled === "boolean" ? rawFilters.dndEnabled : defaults.filters.dndEnabled,
    dndStart: normalizeHHMM(rawFilters.dndStart, defaults.filters.dndStart),
    dndEnd: normalizeHHMM(rawFilters.dndEnd, defaults.filters.dndEnd),
    dndAllowUrgent: typeof rawFilters.dndAllowUrgent === "boolean" ? rawFilters.dndAllowUrgent : defaults.filters.dndAllowUrgent
  };
  const rawAudio = src.audio && typeof src.audio === "object" ? src.audio : {};
  const audio = {
    masterVolume: clampInt(rawAudio.masterVolume, 0, 100, defaults.audio.masterVolume)
  };
  return { version: 1, channels, events, filters, audio };
}
function validateHttpsUrl(raw) {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) {
    return { ok: false, error: "请填写 HTTPS Webhook 地址" };
  }
  if (trimmed.length > 2048) {
    return { ok: false, error: "Webhook 地址过长（不超过 2048 字符）" };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Webhook 地址格式无效，请填写完整 https:// 链接" };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, error: "安全限制：仅允许 https:// 协议端点" };
  }
  if (!parsed.hostname) {
    return { ok: false, error: "Webhook 地址缺少有效域名" };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "Webhook 地址不能在 URL 中内嵌用户名或密码" };
  }
  return { ok: true, url: parsed.toString(), parsed };
}
function validateTelegramToken(raw) {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) {
    return { ok: false, error: "请填写 Telegram Bot Token" };
  }
  if (!/^\d+:[A-Za-z0-9_-]{10,256}$/.test(trimmed)) {
    return { ok: false, error: "Bot Token 格式无效（应为数字 ID 与密钥以冒号分隔）" };
  }
  return { ok: true, token: trimmed };
}
function validateChannelDraft(draft) {
  if (Array.isArray(draft?.events) && draft.events.length === 0) {
    return { ok: false, error: "请至少勾选 1 类订阅事件" };
  }
  const ch = normalizeChannel(draft);
  if (!ch.name) {
    return { ok: false, error: "请填写渠道名称" };
  }
  const typeSwitched = Boolean(draft?.originalType) && draft.originalType !== ch.type;
  const existing = typeof draft === "object" && draft ? {
    hasUrl: typeSwitched ? false : Boolean(draft.hasUrl),
    hasBotToken: typeSwitched ? false : Boolean(draft.hasBotToken),
    hasSecret: typeSwitched ? false : Boolean(draft.hasSecret)
  } : { hasUrl: false, hasBotToken: false, hasSecret: false };
  const secretInput = {
    secret: typeof draft?.secret === "string" ? draft.secret.trim() : ""
  };
  if (ch.type === "telegram") {
    if (typeof draft?.botToken === "string" && draft.botToken.trim()) {
      const tokenRes = validateTelegramToken(draft.botToken.trim());
      if (!tokenRes.ok) return tokenRes;
    } else if (!existing.hasBotToken) {
      return { ok: false, error: "请填写 Telegram Bot Token（已保存的凭据可留空）" };
    }
    if (!ch.chatId) {
      return { ok: false, error: "请填写 Telegram Chat ID（数字 ID 或 @频道名）" };
    }
    if (/\s/.test(ch.chatId)) {
      return { ok: false, error: "Chat ID 不能包含空白字符" };
    }
    if (typeSwitched) {
      if (typeof draft?.botToken !== "string" || !draft.botToken.trim()) {
        return { ok: false, error: "渠道类型已切换，请重新填写 Telegram Bot Token" };
      }
      secretInput.clearSecret = true;
    }
    secretInput.botToken = typeof draft?.botToken === "string" ? draft.botToken.trim() : "";
    return { ok: true, channel: ch, secretInput };
  }
  if (typeof draft?.url === "string" && draft.url.trim()) {
    const urlRes = validateHttpsUrl(draft.url.trim());
    if (!urlRes.ok) return urlRes;
    if (ch.type === "bark") {
      const segs = urlRes.parsed.pathname.split("/").filter(Boolean);
      if (segs.length === 0) {
        return { ok: false, error: "Bark 地址需包含设备密钥路径，例如 https://api.day.app/<device_key>" };
      }
    }
    secretInput.url = draft.url.trim();
    if (typeSwitched && !secretInput.secret) {
      secretInput.clearSecret = true;
    }
    return { ok: true, channel: ch, secretInput };
  }
  if (!existing.hasUrl) {
    return { ok: false, error: "请填写 HTTPS Webhook 地址（已保存的凭据可留空）" };
  }
  if (typeSwitched) {
    return { ok: false, error: "渠道类型已切换，请重新填写新类型的 HTTPS Webhook 地址" };
  }
  return { ok: true, channel: ch, secretInput };
}
var CONFIG_BYTE_LIMIT = 28 * 1024;
var configEncoder = new TextEncoder();
function configSnapshot(config, channels = config.channels) {
  const snapshot = { ...config, channels: channels.map(stripChannelSecrets) };
  const json = JSON.stringify(snapshot);
  if (configEncoder.encode(json).length >= CONFIG_BYTE_LIMIT) {
    throw new Error("通知配置超过 28 KiB，请缩短渠道名称或删除不再使用的渠道后重试。");
  }
  return JSON.parse(json);
}
function wipeChannelDraft(draft) {
  if (!draft) return;
  for (const field of CHANNEL_CREDENTIAL_FIELDS) delete draft[field];
}

// plugins/notifier-src/src/services/vault.js
function tailMask(raw) {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (!s) return "****";
  if (s.length <= 4) return "****";
  return `…${s.slice(-4)}`;
}
function describeChannelTarget(channel) {
  if (!channel || typeof channel !== "object") return "--";
  const type = channel.type;
  if (type === "telegram") {
    return channel.hasBotToken ? `api.telegram.org${channel.chatId ? ` · Chat ${tailMask(channel.chatId)}` : ""}` : "Telegram 凭据未保存";
  }
  if (channel.host) {
    return channel.hasUrl ? `${channel.host}${channel.hasSecret ? " · 已加签" : ""}` : "凭据未保存";
  }
  return channel.hasUrl ? "已加密保存" : "凭据未保存";
}
function applyChannelSummary(channel, summary) {
  channel.hasUrl = Boolean(summary?.hasUrl);
  channel.hasBotToken = Boolean(summary?.hasBotToken);
  channel.hasSecret = Boolean(summary?.hasSecret);
  channel.host = typeof summary?.host === "string" ? summary.host : "";
}
function channelHasCredential(channel) {
  return Boolean(channel?.hasUrl || channel?.hasBotToken || channel?.hasSecret);
}
function channelCanSend(channel) {
  return channel.type === "telegram" ? channel.hasBotToken : channel.hasUrl;
}

// plugins/notifier-src/src/ui/channels.js
function createChannelPane({ doc, state, channelsPane, actions, testSingleChannel, openPanel, previewSound, bump }) {
  const { switchChannelDraftType, saveChannelDraft, cancelEditChannel, startEditChannel, toggleChannelEnabled, deleteChannel } = actions;
  const editorSlot = el(doc, "div", { class: "nt-slot" });
  const channelList = el(doc, "div", { class: "nt-slot" });
  channelsPane.append(editorSlot, channelList);
  let editor;
  let syncCards = [];
  function syncVault() {
    editor?.sync();
    for (const update of syncCards) update();
  }
  function discardEditor() {
    const hadEditor = Boolean(editor);
    editor?.wipe();
    editor = void 0;
    editorSlot.replaceChildren();
    return hadEditor;
  }
  function buildChannelEditor() {
    const draft = state.channelDraft;
    const typeMeta = CHANNEL_TYPE_MAP[draft.type] || CHANNEL_TYPE_MAP.custom;
    const isNew = state.editingChannelId === "__new__";
    const keepPlaceholder = "留空则保留已加密保存的凭据";
    const vaultBadge = el(doc, "span", { class: "nt-pill", role: "status" });
    const credentialBadge = el(doc, "span", { class: "nt-pill" });
    const statusRow = el(doc, "div", { class: "nt-chip-row" }, [vaultBadge, credentialBadge]);
    const credentialHint = el(doc, "p", { class: "nt-hint" });
    const credentialFields = [];
    const error = el(doc, "div", { class: "nt-test-res is-error", role: "alert" });
    let attemptedSecretSave = false;
    function needsSecretSave() {
      if (isNew || draft.type !== draft.originalType || !channelCanSend(draft)) return true;
      return credentialFields.some(({ key }) => Boolean(String(draft[key] || "").trim()));
    }
    function credentialField(label, key, flag, placeholder) {
      const caption = el(doc, "span", { class: "nt-label" });
      const input = el(doc, "input", {
        type: "password",
        class: "nt-input is-mono",
        autocomplete: "off",
        value: draft[key] || "",
        onInput: (event) => {
          draft[key] = event.target.value;
        }
      });
      credentialFields.push({ caption, input, key, flag, label, placeholder });
      return el(doc, "label", { class: "nt-field" }, [caption, input]);
    }
    const fields = [
      el(doc, "div", { class: "nt-field" }, [
        el(doc, "span", { class: "nt-label", text: "渠道模板" }),
        el(doc, "div", { class: "nt-tpl-grid" }, CHANNEL_TYPES.map((t) => el(doc, "button", {
          type: "button",
          class: "nt-tpl-btn",
          "aria-pressed": draft.type === t.id ? "true" : "false",
          text: t.label,
          onClick: () => switchChannelDraftType(t.id)
        }))),
        el(doc, "p", { class: "nt-hint", text: typeMeta.hint }),
        statusRow,
        credentialHint
      ]),
      el(doc, "div", { class: "nt-field" }, [
        el(doc, "label", { class: "nt-label", text: "渠道名称" }),
        el(doc, "input", {
          type: "text",
          class: "nt-input",
          placeholder: `例如：研发群${typeMeta.shortLabel}机器人`,
          value: draft.name,
          onInput: (e) => {
            draft.name = e.target.value;
          }
        })
      ])
    ];
    if (draft.type === "telegram") {
      fields.push(
        credentialField("Bot Token", "botToken", "hasBotToken", "数字 ID:密钥"),
        el(doc, "div", { class: "nt-field" }, [
          el(doc, "label", { class: "nt-label", text: "目标 Chat ID" }),
          el(doc, "input", {
            type: "text",
            class: "nt-input is-mono",
            placeholder: "例如：-1001234567890 或 123456789",
            value: draft.chatId,
            onInput: (e) => {
              draft.chatId = e.target.value;
            }
          })
        ])
      );
    } else {
      fields.push(
        credentialField("HTTPS 推送地址", "url", "hasUrl", typeMeta.placeholder)
      );
    }
    if (draft.type === "feishu") {
      fields.push(
        el(doc, "div", { class: "nt-grid2" }, [
          el(doc, "div", { class: "nt-field" }, [
            el(doc, "label", { class: "nt-label", text: "消息格式" }),
            el(doc, "select", {
              class: "nt-select",
              value: draft.feishuMsgType,
              onChange: (e) => {
                draft.feishuMsgType = e.target.value === "text" ? "text" : "interactive";
              }
            }, [
              el(doc, "option", { value: "interactive", text: "交互卡片（interactive）" }),
              el(doc, "option", { value: "text", text: "纯文本（text）" })
            ])
          ]),
          credentialField("签名密钥（可选）", "secret", "hasSecret", "留空则不加签")
        ])
      );
    } else if (draft.type === "dingtalk") {
      fields.push(
        credentialField("签名密钥（可选）", "secret", "hasSecret", "留空则不加签")
      );
    } else if (draft.type === "bark") {
      fields.push(
        el(doc, "div", { class: "nt-grid2" }, [
          el(doc, "div", { class: "nt-field" }, [
            el(doc, "label", { class: "nt-label", text: "分组 group（可选）" }),
            el(doc, "input", {
              type: "text",
              class: "nt-input",
              placeholder: "默认 KimiCode+",
              value: draft.barkGroup,
              onInput: (e) => {
                draft.barkGroup = e.target.value;
              }
            })
          ]),
          el(doc, "div", { class: "nt-field" }, [
            el(doc, "label", { class: "nt-label", text: "铃声 sound（可选）" }),
            el(doc, "input", {
              type: "text",
              class: "nt-input",
              placeholder: "例如：minuet / bell",
              value: draft.barkSound,
              onInput: (e) => {
                draft.barkSound = e.target.value;
              }
            })
          ])
        ]),
        el(doc, "div", { class: "nt-field" }, [
          el(doc, "label", { class: "nt-label", text: "通知级别 level（可选）" }),
          el(doc, "select", {
            class: "nt-select",
            value: draft.barkLevel,
            onChange: (e) => {
              draft.barkLevel = e.target.value;
            }
          }, BARK_LEVELS.map((lv) => el(doc, "option", { value: lv.value, text: lv.label })))
        ])
      );
    } else if (draft.type === "custom") {
      fields.push(
        el(doc, "div", { class: "nt-field" }, [
          el(doc, "span", { class: "nt-label", text: "发送给接口的示例数据" }),
          el(doc, "pre", {
            class: "nt-code",
            text: JSON.stringify({
              source: "kimicode-plus",
              event: "turn_completed",
              title: "长任务回合已完成",
              summary: "本轮任务已完成，耗时 1 分 12 秒。",
              sessionId: "sess_...",
              timestamp: "2026-12-03T08:30:00.000Z"
            }, null, 2)
          })
        ])
      );
    }
    fields.push(
      el(doc, "div", { class: "nt-field" }, [
        el(doc, "span", { class: "nt-label", text: "订阅事件" }),
        el(doc, "div", { class: "nt-check-grid" }, EVENT_TYPES.map((ev) => el(doc, "label", { class: "nt-check-row" }, [
          el(doc, "input", {
            type: "checkbox",
            checked: draft.events.includes(ev.id),
            onChange: (e) => {
              if (e.target.checked) {
                if (!draft.events.includes(ev.id)) draft.events.push(ev.id);
              } else {
                draft.events = draft.events.filter((id) => id !== ev.id);
              }
            }
          }),
          ev.label
        ])))
      ])
    );
    const save = el(doc, "button", {
      type: "button",
      class: "nt-btn is-primary",
      onClick: async () => {
        attemptedSecretSave = needsSecretSave();
        await saveChannelDraft();
        if (editor?.draft === draft) sync();
      }
    });
    const cancel = el(doc, "button", { type: "button", class: "nt-btn", text: "取消", onClick: cancelEditChannel });
    fields.push(error, el(doc, "div", { class: "nt-actions" }, [save, cancel]));
    const node = el(doc, "div", { class: "nt-card is-editor" }, [
      el(doc, "div", { class: "nt-sec-head" }, [
        el(doc, "strong", { text: isNew ? "新增推送渠道" : `编辑渠道：${draft.name || "未命名"}` }),
        el(doc, "span", { class: "nt-sec-sub", text: "通过本地加密通道发送，保护你的密钥" })
      ]),
      ...fields
    ]);
    const sync = () => {
      const vaultChecked = state.vaultLoaded || state.vaultError;
      const showVaultNotice = attemptedSecretSave && vaultChecked && !state.vaultUnlocked;
      const canSend = channelCanSend(draft);
      vaultBadge.hidden = !showVaultNotice;
      vaultBadge.className = "nt-pill is-warn";
      vaultBadge.textContent = state.vaultError ? "密钥保护暂不可用" : "请先解锁密钥保护";
      credentialBadge.hidden = !canSend;
      credentialBadge.textContent = canSend ? `已保存密钥 · ${describeChannelTarget(draft)}` : "";
      statusRow.hidden = vaultBadge.hidden && credentialBadge.hidden;
      credentialHint.hidden = !showVaultNotice || Boolean(state.channelFormError);
      credentialHint.textContent = state.vaultError ? "当前无法保存渠道密钥，本地提示音和过滤规则仍可直接设置。" : "请先解锁密钥保护再保存渠道，本地提示音和过滤规则仍可直接设置。";
      for (const { caption, input, key, flag, label, placeholder } of credentialFields) {
        const stored = draft[flag];
        caption.textContent = stored ? `${label}（已保存）` : label;
        input.placeholder = stored ? keepPlaceholder : placeholder;
        if (draft[key] === void 0 && input.value) input.value = "";
        if (input.value !== (draft[key] || "")) input.value = draft[key] || "";
        input.readOnly = state.saving;
      }
      save.disabled = state.saving;
      cancel.disabled = state.saving;
      save.textContent = state.saving ? "保存中…" : isNew ? "保存渠道" : "更新渠道";
      error.hidden = !state.channelFormError;
      error.textContent = state.channelFormError;
    };
    const wipe = () => {
      for (const { input } of credentialFields) input.value = "";
    };
    return { node, draft, type: draft.type, sync, wipe };
  }
  function renderChannelsPane() {
    const draft = state.channelDraft;
    if (editor?.draft !== draft || editor?.type !== draft?.type) {
      discardEditor();
      if (draft) {
        editor = buildChannelEditor();
        editorSlot.append(editor.node);
      }
    }
    syncCards = [];
    syncVault();
    const nodes = [
      el(doc, "div", { class: "nt-sec-head" }, [
        el(doc, "h3", { class: "nt-sec-title", text: "推送渠道" }),
        state.channelDraft ? null : el(doc, "button", {
          type: "button",
          class: "nt-btn is-primary is-xs",
          onClick: () => startEditChannel(null)
        }, [createSvg(doc, ICONS.plus, 12), "添加渠道"])
      ])
    ];
    if (state.config.channels.length === 0 && !state.channelDraft) {
      nodes.push(
        el(doc, "div", { class: "nt-empty" }, [
          el(doc, "strong", { text: "还没有添加推送渠道" }),
          el(doc, "p", { text: "先试听本地铃声。需要在手机或群里收到提醒时，再添加飞书、钉钉、Telegram、Bark 或自定义渠道。" }),
          el(doc, "div", { class: "nt-actions" }, [
            el(doc, "button", { type: "button", class: "nt-btn is-primary", onClick: () => {
              openPanel("sounds", false);
              void previewSound("builtin:chime");
            } }, [createSvg(doc, ICONS.play, 12), "试听本地铃声"]),
            el(doc, "button", { type: "button", class: "nt-btn", onClick: () => {
              openPanel("rules", false);
            } }, "设置提醒规则")
          ])
        ])
      );
    } else {
      for (const ch of state.config.channels) {
        const typeMeta = CHANNEL_TYPE_MAP[ch.type] || CHANNEL_TYPE_MAP.custom;
        const testRes = state.testResults.get(ch.id);
        const eventChips = (ch.events || []).map((evId) => el(doc, "span", { class: "nt-chip", text: EVENT_TYPE_MAP[evId]?.label || evId }));
        const target = el(doc, "div", { class: "nt-url-preview" });
        const signature = el(doc, "span", { class: "nt-chip", text: "HMAC 加签" });
        eventChips.push(signature);
        const syncCredential = () => {
          target.textContent = describeChannelTarget(ch);
          signature.hidden = !(ch.hasSecret && (ch.type === "feishu" || ch.type === "dingtalk"));
        };
        syncCards.push(syncCredential);
        syncCredential();
        if (ch.type === "feishu") {
          eventChips.push(el(doc, "span", { class: "nt-chip", text: ch.feishuMsgType === "text" ? "纯文本" : "卡片" }));
        }
        if (ch.type === "bark" && ch.barkLevel) {
          eventChips.push(el(doc, "span", { class: "nt-chip", text: ch.barkLevel }));
        }
        nodes.push(
          el(doc, "div", { class: `nt-card ${ch.enabled ? "" : "is-muted"}` }, [
            el(doc, "div", { class: "nt-card-top" }, [
              el(doc, "div", { class: "nt-card-title-row" }, [
                el(doc, "span", { class: "nt-pill is-accent", text: typeMeta.shortLabel }),
                el(doc, "span", { class: "nt-card-title", text: ch.name || "未命名渠道" })
              ]),
              el(doc, "label", { class: "nt-switch" }, [
                el(doc, "span", { class: "nt-switch-text", text: ch.enabled ? "已启用" : "已停用" }),
                el(doc, "input", {
                  type: "checkbox",
                  role: "switch",
                  class: "ekdp-p-switch",
                  checked: ch.enabled,
                  "aria-label": `启用 ${ch.name}`,
                  onChange: (e) => {
                    void toggleChannelEnabled(ch.id, e.target.checked);
                  }
                })
              ])
            ]),
            target,
            el(doc, "div", { class: "nt-chip-row" }, eventChips),
            testRes ? el(doc, "div", {
              class: `nt-test-res ${testRes.testing ? "" : testRes.ok ? "is-ok" : "is-error"}`,
              role: testRes.ok === false ? "alert" : "status",
              text: testRes.testing ? testRes.summary : `${testRes.ok ? "成功" : "失败"}${testRes.status ? ` · HTTP ${testRes.status}` : ""} · ${testRes.summary}${testRes.ok ? "" : "。核对渠道配置或解锁凭据库后重新测试。"}`
            }) : null,
            el(doc, "div", { class: "nt-actions" }, [
              el(doc, "button", {
                type: "button",
                class: "nt-btn is-xs",
                disabled: Boolean(testRes?.testing),
                onClick: () => {
                  void testSingleChannel(ch.id);
                }
              }, [createSvg(doc, ICONS.send, 12), testRes?.testing ? "发送中…" : "发送测试推送"]),
              el(doc, "button", {
                type: "button",
                class: "nt-btn is-xs",
                onClick: () => startEditChannel(ch)
              }, [createSvg(doc, ICONS.edit, 12), "编辑"]),
              inlineConfirmation(doc, { button: "删除", prompt: "删除此渠道和已存凭据？", confirm: "确认删除", icons: ICONS.trash, run: () => deleteChannel(ch.id) })
            ])
          ])
        );
      }
    }
    channelList.replaceChildren(...nodes);
  }
  return { renderChannelsPane, syncVault, discardEditor };
}

// plugins/notifier-src/src/services/audio.js
var MAX_BLOB_FILE_BYTES = 8 * 1024 * 1024;
var DEFAULT_BLOB_QUOTA_BYTES = 32 * 1024 * 1024;
var AUDIO_CLEANUP_SAFETY_MS = 12e4;
var AUDIO_PLAY_START_TIMEOUT_MS = 2500;
var BLOB_NAME_PREFIX = "sounds/";
var BUILTIN_SOUNDS = Object.freeze([
  {
    id: "none",
    label: "静音",
    desc: "不播放提示音"
  },
  {
    id: "builtin:chime",
    label: "清铃（chime）",
    desc: "清脆双音铃声，适合任务完成提醒"
  },
  {
    id: "builtin:soft-chord",
    label: "柔和和弦（soft-chord）",
    desc: "轻柔大七和弦，适合额度恢复与长任务完成"
  },
  {
    id: "builtin:alert-double",
    label: "双音警示（alert-double）",
    desc: "清晰双脉冲提示音，适合审批等待与报错中断"
  }
]);
var BUILTIN_SOUND_MAP = Object.freeze(
  Object.fromEntries(BUILTIN_SOUNDS.map((item) => [item.id, item]))
);
var ALLOWED_AUDIO_MIMES = Object.freeze({
  "audio/mpeg": "audio/mpeg",
  "audio/mp3": "audio/mpeg",
  "audio/x-mpeg": "audio/mpeg",
  "audio/wav": "audio/wav",
  "audio/x-wav": "audio/wav",
  "audio/wave": "audio/wav",
  "audio/vnd.wave": "audio/wav",
  "audio/ogg": "audio/ogg",
  "application/ogg": "audio/ogg",
  "audio/webm": "audio/webm",
  "audio/mp4": "audio/mp4",
  "audio/x-m4a": "audio/mp4",
  "audio/m4a": "audio/mp4"
});
var EXT_TO_AUDIO_MIME = Object.freeze({
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".webm": "audio/webm",
  ".m4a": "audio/mp4"
});
var BASE64_BYTE_CHUNK = 3 * 8192;
var MAX_AUDIO_SLOTS = 2;
var MAX_PENDING_BLOB_READS = 6;
function bytesToBase64(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (typeof data.toBase64 === "function") return data.toBase64();
  const parts = [];
  for (let i = 0; i < data.length; i += BASE64_BYTE_CHUNK) {
    parts.push(globalThis.btoa(String.fromCharCode(...data.subarray(i, i + BASE64_BYTE_CHUNK))));
  }
  return parts.join("");
}
function base64ToBytes(base64) {
  const encoded = String(base64 ?? "").replace(/\s+/g, "");
  if (typeof Uint8Array.fromBase64 === "function") return Uint8Array.fromBase64(encoded);
  const padding = encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0;
  const bytes = new Uint8Array(Math.max(0, Math.floor(encoded.length * 3 / 4) - padding));
  const chunk = BASE64_BYTE_CHUNK * 4 / 3;
  let offset = 0;
  for (let i = 0; i < encoded.length; i += chunk) {
    const binary = globalThis.atob(encoded.slice(i, i + chunk));
    for (let j = 0; j < binary.length; j++) bytes[offset++] = binary.charCodeAt(j);
  }
  return bytes;
}
function resolveAudioMime(fileName, rawType) {
  const normalizedRaw = typeof rawType === "string" ? rawType.split(";")[0].trim().toLowerCase() : "";
  if (normalizedRaw && ALLOWED_AUDIO_MIMES[normalizedRaw]) {
    return ALLOWED_AUDIO_MIMES[normalizedRaw];
  }
  const name = typeof fileName === "string" ? fileName.trim().toLowerCase() : "";
  const dotIdx = name.lastIndexOf(".");
  if (dotIdx >= 0) {
    const ext = name.slice(dotIdx);
    if (EXT_TO_AUDIO_MIME[ext]) return EXT_TO_AUDIO_MIME[ext];
  }
  return "";
}
function sanitizeBlobFileName(rawName) {
  const base = String(rawName ?? "sound.mp3").replace(/[\\/\x00-\x1f\x7f]+/g, "_").replace(/^\.+/, "").trim();
  const safe = base || `sound_${Date.now()}.mp3`;
  const maxBaseLen = 180;
  return `${BLOB_NAME_PREFIX}${safe.slice(0, maxBaseLen)}`;
}
function displayBlobName(name) {
  const s = typeof name === "string" ? name.trim() : "";
  return s.startsWith(BLOB_NAME_PREFIX) ? s.slice(BLOB_NAME_PREFIX.length) : s;
}
async function readFileAsBytes(file) {
  if (typeof file?.arrayBuffer === "function") {
    const buf = await file.arrayBuffer();
    return new Uint8Array(buf);
  }
  if (typeof FileReader !== "undefined") {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(new Uint8Array(reader.result));
      reader.onerror = () => reject(new Error("读取本地音频文件失败"));
      reader.readAsArrayBuffer(file);
    });
  }
  throw new Error("当前环境无法读取本地文件");
}
function createAudioPlayer(ctx) {
  let audioCtx = null;
  let disposed = false;
  let pendingBlobReads = 0;
  const slots = /* @__PURE__ */ new Set();
  const stopped = () => ({ played: false, label: "播放已停止" });
  function stop() {
    for (const slot of [...slots]) {
      slot.canceled = true;
      slot.resolveStop(false);
      slot.stop?.();
      slots.delete(slot);
    }
  }
  function waitForStart(promise, slot) {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("音频播放启动超时")), AUDIO_PLAY_START_TIMEOUT_MS);
    });
    return Promise.race([promise, timeout, slot.stopped]).finally(() => clearTimeout(timer));
  }
  async function playBuiltin(soundId, volume, slot) {
    const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (typeof Ctor !== "function") throw new Error("当前运行环境不支持 Web Audio API");
    if (!audioCtx || audioCtx.state === "closed") audioCtx = new Ctor();
    const liveAc = audioCtx;
    if (liveAc.state === "suspended") await waitForStart(liveAc.resume(), slot);
    if (slot.canceled) return stopped();
    const label = BUILTIN_SOUND_MAP[soundId]?.label || BUILTIN_SOUND_MAP["builtin:chime"].label;
    const master = liveAc.createGain();
    const peak = 0.34 * volume;
    master.gain.setValueAtTime(1, liveAc.currentTime);
    master.connect(liveAc.destination);
    const now = liveAc.currentTime;
    const tones = /* @__PURE__ */ new Set();
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      slots.delete(slot);
      for (const tone of tones) tone();
      master.disconnect();
    };
    slot.stop = cleanup;
    const scheduleTone = ({ freq, start: start2, duration, type = "sine", gainScale = 1, attack = 0.012 }) => {
      const osc = liveAc.createOscillator();
      const gain = liveAc.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + start2);
      const level = Math.max(1e-4, peak * gainScale);
      gain.gain.setValueAtTime(1e-4, now + start2);
      gain.gain.linearRampToValueAtTime(level, now + start2 + attack);
      gain.gain.exponentialRampToValueAtTime(1e-4, now + start2 + duration);
      osc.connect(gain);
      gain.connect(master);
      const release = () => {
        osc.onended = null;
        if (slot.canceled) {
          try {
            osc.stop();
          } catch {
          }
        }
        osc.disconnect();
        gain.disconnect();
        tones.delete(release);
        if (!tones.size) cleanup();
      };
      tones.add(release);
      osc.onended = release;
      osc.start(now + start2);
      osc.stop(now + start2 + duration + 0.02);
    };
    if (soundId === "builtin:soft-chord") {
      [349.23, 440, 523.25, 659.25].forEach((freq, idx) => {
        scheduleTone({ freq, start: idx * 0.055, duration: 0.72, gainScale: 0.52, attack: 0.03 });
      });
    } else if (soundId === "builtin:alert-double") {
      scheduleTone({ freq: 880, start: 0, duration: 0.14, type: "triangle", gainScale: 0.85 });
      scheduleTone({ freq: 1174.66, start: 0.11, duration: 0.16, gainScale: 0.9 });
      scheduleTone({ freq: 880, start: 0.32, duration: 0.14, type: "triangle", gainScale: 0.85 });
      scheduleTone({ freq: 1174.66, start: 0.43, duration: 0.22, gainScale: 0.95 });
    } else {
      scheduleTone({ freq: 1046.5, start: 0, duration: 0.34, gainScale: 0.85 });
      scheduleTone({ freq: 2093, start: 0, duration: 0.18, type: "triangle", gainScale: 0.22 });
      scheduleTone({ freq: 1318.51, start: 0.14, duration: 0.44, gainScale: 0.9 });
    }
    return { played: true, label };
  }
  async function playBlob(blobId, volume, slot) {
    if (!ctx?.storage?.blobs?.get) throw new Error("当前环境无法读取自定义铃声");
    let data;
    pendingBlobReads += 1;
    try {
      data = await ctx.storage.blobs.get(blobId);
    } catch (error) {
      if (slot.canceled) return stopped();
      throw error;
    } finally {
      pendingBlobReads = Math.max(0, pendingBlobReads - 1);
    }
    if (slot.canceled) return stopped();
    if (typeof data?.dataBase64 !== "string") throw new Error("未找到对应的自定义音频文件");
    if (data.dataBase64.length > Math.ceil(MAX_BLOB_FILE_BYTES / 3) * 4) throw new Error("音频超过 8 MiB 上限");
    if (typeof Audio !== "function" || typeof URL.createObjectURL !== "function") {
      throw new Error("当前运行环境不支持自定义铃声播放");
    }
    const label = displayBlobName(data.name) || blobId;
    const url = URL.createObjectURL(new Blob([base64ToBytes(data.dataBase64)], { type: data.contentType || "audio/mpeg" }));
    data = null;
    let audio;
    let playbackTimer;
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      slots.delete(slot);
      clearTimeout(playbackTimer);
      slot.resolveStop(false);
      if (audio) {
        audio.removeEventListener("ended", cleanup);
        audio.removeEventListener("error", cleanup);
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
        audio = null;
      }
      URL.revokeObjectURL(url);
    };
    slot.stop = cleanup;
    try {
      audio = new Audio(url);
      audio.volume = volume;
      audio.addEventListener("ended", cleanup, { once: true });
      audio.addEventListener("error", cleanup, { once: true });
      playbackTimer = setTimeout(cleanup, AUDIO_CLEANUP_SAFETY_MS);
      const played = await waitForStart(Promise.resolve(audio.play()).then(() => true), slot);
      return { played, label };
    } catch (error) {
      cleanup();
      throw error;
    }
  }
  function start(soundId, volumePct, { replaceExisting = false } = {}) {
    const volume = clampInt(volumePct, 0, 100, 70) / 100;
    if (disposed || !soundId || soundId === "none" || volume === 0) {
      return { accepted: false, result: Promise.resolve({ played: false, label: "静音" }) };
    }
    const isBlob = soundId.startsWith("blob:");
    if (replaceExisting) stop();
    if (slots.size >= MAX_AUDIO_SLOTS || isBlob && pendingBlobReads >= MAX_PENDING_BLOB_READS) {
      return { accepted: false, result: Promise.resolve({ played: false, label: "提示音播放已达上限，请稍后重试。" }) };
    }
    const slot = { canceled: false, stop: null, resolveStop: null };
    slot.stopped = new Promise((resolve) => {
      slot.resolveStop = resolve;
    });
    slots.add(slot);
    const playback = isBlob ? playBlob(soundId.slice(5), volume, slot) : playBuiltin(soundId, volume, slot);
    const result = playback.catch((error) => {
      slot.canceled = true;
      slot.stop?.();
      slots.delete(slot);
      throw error;
    }).finally(() => {
      if (!slot.stop) slots.delete(slot);
    });
    return { accepted: true, result };
  }
  function play(soundId, volumePct, options) {
    return start(soundId, volumePct, options).result;
  }
  function dispose() {
    disposed = true;
    stop();
    slots.clear();
    void audioCtx?.close().catch(() => {
    });
    audioCtx = null;
  }
  return { start, play, stop, dispose };
}

// plugins/notifier-src/src/ui/sounds.js
function createSoundsPane({ doc, state, soundsPane, setMasterVolume, previewSound, uploadAudioFile, deleteBlobAudio }) {
  function buildSoundOptions(doc2, currentSoundId) {
    const opts = BUILTIN_SOUNDS.map((item) => el(doc2, "option", {
      value: item.id,
      text: item.label
    }));
    for (const blob of state.blobs.items) {
      opts.push(el(doc2, "option", {
        value: `blob:${blob.id}`,
        text: `自定义：${displayBlobName(blob.name)}`
      }));
    }
    if (currentSoundId && !BUILTIN_SOUND_MAP[currentSoundId] && !state.blobs.items.some((b) => `blob:${b.id}` === currentSoundId)) {
      opts.push(el(doc2, "option", {
        value: currentSoundId,
        text: "已移除的自定义音频"
      }));
    }
    return opts;
  }
  function renderSoundsPane() {
    const volValueLabel = el(doc, "span", {
      class: "nt-slider-val",
      text: `${state.config.audio.masterVolume}%`
    });
    const volumeCard = el(doc, "div", { class: "nt-card" }, [
      el(doc, "div", { class: "nt-card-top" }, [
        el(doc, "div", { class: "nt-card-title-row" }, [
          createSvg(doc, ICONS.volume, 14),
          el(doc, "h3", { class: "nt-sec-title", text: "总音量控制" })
        ]),
        el(doc, "span", { class: "nt-sec-sub", text: "同时作用于内置与自定义提示音" })
      ]),
      el(doc, "div", { class: "nt-slider-row" }, [
        el(doc, "input", {
          type: "range",
          min: "0",
          max: "100",
          step: "1",
          class: "nt-slider",
          "aria-label": "提示音总音量",
          value: String(state.config.audio.masterVolume),
          onInput: (e) => {
            const v = clampInt(e.target.value, 0, 100, 70);
            state.config.audio.masterVolume = v;
            volValueLabel.textContent = `${v}%`;
          },
          onChange: (e) => {
            void setMasterVolume(e.target.value);
          }
        }),
        volValueLabel
      ])
    ]);
    const builtinCard = el(doc, "div", { class: "nt-card" }, [
      el(doc, "div", { class: "nt-sec-head" }, [
        el(doc, "h3", { class: "nt-sec-title", text: "内置提示音" }),
        el(doc, "span", { class: "nt-sec-sub", text: "即开即用" })
      ]),
      el(doc, "div", { class: "nt-list" }, BUILTIN_SOUNDS.filter((s) => s.id !== "none").map((sound) => el(doc, "div", { class: "nt-row" }, [
        el(doc, "div", { class: "nt-row-main" }, [
          el(doc, "span", { class: "nt-row-title", text: sound.label }),
          el(doc, "span", { class: "nt-row-sub", text: sound.desc })
        ]),
        el(doc, "button", {
          type: "button",
          class: "nt-btn is-xs",
          onClick: () => {
            void previewSound(sound.id);
          }
        }, [createSvg(doc, ICONS.play, 11), "试听"])
      ])))
    ]);
    const quotaBytes = Math.max(1, state.blobs.quotaBytes || DEFAULT_BLOB_QUOTA_BYTES);
    const usedPct = Math.min(100, Math.round(state.blobs.totalBytes / quotaBytes * 100));
    const fillClass = usedPct >= 90 ? "is-danger" : usedPct >= 70 ? "is-warn" : "";
    const fileInput = el(doc, "input", {
      type: "file",
      accept: ".mp3,.wav,.ogg,.webm,.m4a,audio/*",
      class: "nt-file-input",
      onChange: (e) => {
        const picked = e.target.files?.[0];
        e.target.value = "";
        if (picked) void uploadAudioFile(picked);
      }
    });
    const blobChildren = [
      fileInput,
      el(doc, "div", { class: "nt-sec-head" }, [
        el(doc, "h3", { class: "nt-sec-title", text: "我的自定义铃声" }),
        el(doc, "button", {
          type: "button",
          class: "nt-btn is-primary is-xs",
          disabled: !state.blobs.supported || state.uploadingBlob,
          onClick: () => fileInput.click()
        }, [createSvg(doc, ICONS.upload, 12), state.uploadingBlob ? "导入中…" : "导入本地音频"])
      ]),
      el(doc, "div", { class: "nt-sec-head" }, [
        el(doc, "span", {
          class: "nt-sec-sub",
          text: `已用空间：${formatBytes(state.blobs.totalBytes)} / ${formatBytes(quotaBytes)}（${usedPct}%）`
        }),
        el(doc, "span", { class: "nt-sec-sub", text: `${state.blobs.items.length} 个铃声` })
      ]),
      el(doc, "div", { class: "nt-quota-bar", "aria-label": "自定义铃声存储空间" }, [
        el(doc, "div", { class: `nt-quota-fill ${fillClass}`, style: `width:${usedPct}%` })
      ]),
      el(doc, "p", { class: "nt-hint", text: "支持 mp3 / wav / ogg / webm / m4a，单个 ≤ 8 MB，总空间 32 MB；导入后可在「规则」页绑定到任意提醒。" })
    ];
    if (!state.blobs.supported) {
      blobChildren.push(
        el(doc, "div", { class: "nt-test-res is-error", text: "当前环境暂不支持保存自定义铃声。" })
      );
    } else if (state.blobs.loading && state.blobs.items.length === 0) {
      blobChildren.push(el(doc, "p", { class: "nt-hint", text: "正在加载自定义铃声…" }));
    } else if (state.blobs.items.length === 0) {
      blobChildren.push(
        el(doc, "div", { class: "nt-empty" }, [
          el(doc, "strong", { text: "还没有自定义铃声" }),
          el(doc, "p", { text: "点击上方「导入本地音频」上传喜欢的提示音，支持随时试听与删除。" })
        ])
      );
    } else {
      blobChildren.push(
        el(doc, "div", { class: "nt-list" }, state.blobs.items.map((item) => {
          const label = displayBlobName(item.name);
          return el(doc, "div", { class: "nt-row" }, [
            el(doc, "div", { class: "nt-row-main" }, [
              el(doc, "span", { class: "nt-row-title", text: label }),
              el(doc, "span", {
                class: "nt-row-sub",
                text: `${item.contentType || "audio"} · ${formatBytes(item.size)}`
              })
            ]),
            el(doc, "div", { class: "nt-actions" }, [
              el(doc, "button", {
                type: "button",
                class: "nt-btn is-xs",
                onClick: () => {
                  void previewSound(`blob:${item.id}`);
                }
              }, [createSvg(doc, ICONS.play, 11), "试听"]),
              inlineConfirmation(doc, { button: "删除", prompt: "删除此铃声并恢复相关规则的默认铃声？", confirm: "确认删除", icons: ICONS.trash, run: () => deleteBlobAudio(item.id, label) })
            ])
          ]);
        }))
      );
    }
    soundsPane.replaceChildren(
      volumeCard,
      builtinCard,
      el(doc, "div", { class: "nt-card" }, blobChildren)
    );
  }
  return { buildSoundOptions, renderSoundsPane };
}

// plugins/build/shared/storage.js
function same(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && same(a[key], b[key]));
}
function isUnsupportedCas(error) {
  const code = error?.code;
  const status = Number(error?.status || error?.statusCode);
  return code === "PLUGIN_STORAGE_UNAVAILABLE" || code === "PLUGIN_ACTION_UNKNOWN" || status === 404 || status === 501;
}
async function updateStoredValue(storage, key, update, { fallback, attempts = 8 } = {}) {
  if (!storage?.set) throw new Error("存储不可用");
  if (typeof storage.compareAndSet !== "function") {
    const current = fallback === void 0 ? await storage.get(key) : fallback;
    const next = await update(current, 0);
    await storage.set(key, next);
    return next;
  }
  let expected = await storage.get(key);
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const next = await update(expected, attempt);
    try {
      const result = await storage.compareAndSet(key, expected, next);
      if (result?.swapped) return next;
      if (result?.found === false) expected = void 0;
      else if (Object.hasOwn(result ?? {}, "current")) expected = result.current;
      else expected = await storage.get(key);
    } catch (error) {
      if (!isUnsupportedCas(error)) throw error;
      await storage.set(key, next);
      return next;
    }
  }
  throw new Error("多个窗口正在同时更新，请稍后重试");
}

// plugins/notifier-src/src/state/audit.js
var STORAGE_AUDIT_KEY = "notifier.auditLog";
var AUDIT_LIMIT = 30;
var AUDIT_BYTE_LIMIT = 28 * 1024;
var encoder = new TextEncoder();
function fitAuditLog(entries) {
  const log = entries.slice(0, AUDIT_LIMIT);
  while (encoder.encode(JSON.stringify(log)).length >= AUDIT_BYTE_LIMIT) log.pop();
  return log;
}
function createAuditStore({ ctx, state, isDisposed, bump, errorText, setNotice }) {
  let pendingWrite = Promise.resolve();
  let savedLog = [];
  const sanitize = (entry) => ({
    id: errorText(entry.id || generateId("log")),
    at: Number(entry.at) || Date.now(),
    estimated: Boolean(entry.estimated),
    kind: errorText(entry.kind || "webhook"),
    event: errorText(entry.event || "test"),
    target: errorText(entry.target || "--"),
    status: errorText(entry.status || "ok"),
    detail: entry.detail ? errorText(entry.detail) : ""
  });
  const normalizeLog = (raw) => Array.isArray(raw) ? fitAuditLog(raw.slice(0, AUDIT_LIMIT).filter(Boolean).map(sanitize)) : [];
  function mergeLogs(base, local, remote) {
    const baseLog = normalizeLog(base);
    const localLog = normalizeLog(local);
    const remoteLog = normalizeLog(remote);
    if (same(localLog, baseLog)) return remoteLog;
    if (same(remoteLog, baseLog)) return localLog;
    const baseIds = new Set(baseLog.map((entry) => entry.id));
    const localIds = new Set(localLog.map((entry) => entry.id));
    const retained = remoteLog.filter((entry) => !baseIds.has(entry.id) || localIds.has(entry.id));
    const retainedIds = new Set(retained.map((entry) => entry.id));
    const added = localLog.filter((entry) => !baseIds.has(entry.id) && !retainedIds.has(entry.id));
    return fitAuditLog([...added, ...retained]);
  }
  async function loadAuditLog() {
    if (!ctx?.storage?.get) return;
    try {
      const saved = await ctx.storage.get(STORAGE_AUDIT_KEY);
      if (isDisposed()) return;
      savedLog = normalizeLog(saved);
      state.auditLog = savedLog;
    } catch (error) {
      if (isDisposed()) return;
      ctx.log?.("warn", `读取提醒记录失败：${errorText(error)}`);
      state.auditError = "读取提醒记录失败。";
    }
    bump("tabs", "logs");
  }
  function persistSnapshot(snapshot) {
    if (!ctx?.storage?.set) return Promise.resolve(snapshot);
    const write = pendingWrite.then(async () => {
      try {
        const saved = await updateStoredValue(
          ctx.storage,
          STORAGE_AUDIT_KEY,
          (current) => mergeLogs(savedLog, snapshot, current),
          { fallback: savedLog }
        );
        savedLog = normalizeLog(saved);
        if (state.auditLog === snapshot) state.auditLog = savedLog;
        if (!isDisposed() && state.auditError) {
          state.auditError = "";
          bump("logs");
        }
        return savedLog;
      } catch (error) {
        ctx.log?.("warn", `保存提醒记录失败：${errorText(error)}`);
        if (!isDisposed()) {
          state.auditError = "提醒记录保留在当前窗口，暂未写入本地。";
          bump("logs");
        }
        return null;
      }
    });
    pendingWrite = write;
    return write;
  }
  async function appendAudit(entry) {
    if (isDisposed()) return;
    const item = sanitize(entry);
    state.auditLog = fitAuditLog([item, ...state.auditLog]);
    bump("tabs", "logs");
    await persistSnapshot(state.auditLog);
  }
  async function clearAuditLog() {
    if (isDisposed()) return;
    const previous = state.auditLog;
    const empty = [];
    state.auditLog = empty;
    bump("tabs", "logs");
    const saved = await persistSnapshot(empty);
    if (isDisposed()) return;
    if (saved) {
      if (state.auditLog === empty) state.auditLog = saved;
      if (!same(saved, empty)) bump("tabs", "logs");
      setNotice("ok", "已清空推送与播音记录。");
    } else {
      const currentIds = new Set(state.auditLog.map((entry) => entry.id));
      state.auditLog = fitAuditLog([...state.auditLog, ...previous.filter((entry) => !currentIds.has(entry.id))]);
      bump("tabs", "logs");
      setNotice("error", "清空提醒记录失败，已有记录仍可查看。");
    }
  }
  return { loadAuditLog, appendAudit, clearAuditLog };
}

// plugins/notifier-src/src/ui/audit.js
function createAuditPane({ doc, state, logsPane, clearAuditLog }) {
  function renderLogsPane() {
    const head = el(doc, "div", { class: "nt-sec-head" }, [
      el(doc, "h3", { class: "nt-sec-title", text: `提醒与推送记录（最近 ${AUDIT_LIMIT} 条）` }),
      state.auditLog.length ? inlineConfirmation(doc, { button: "清空记录", prompt: "清空全部提醒记录？", confirm: "确认清空", run: clearAuditLog }) : null,
      state.auditError ? el(doc, "p", { class: "nt-hint", role: "alert", text: state.auditError }) : null
    ]);
    if (state.auditLog.length === 0) {
      logsPane.replaceChildren(
        head,
        el(doc, "div", { class: "nt-empty" }, [
          el(doc, "strong", { text: "还没有提醒记录" }),
          el(doc, "p", { text: "点右上角「测试推送」或触发对话提醒后，这里会记录触发时间、目标渠道与发送结果。" })
        ])
      );
      return;
    }
    const rows = state.auditLog.map((item) => {
      const statusClass = item.status === "ok" ? "is-ok" : item.status === "skipped" ? "is-warn" : "is-danger";
      const statusText = item.status === "ok" ? "成功" : item.status === "skipped" ? "已跳过" : "失败";
      const evLabel = item.event === "test" ? "测试推送" : EVENT_TYPE_MAP[item.event === "approval_pending" ? "approval_needed" : item.event]?.label || item.event;
      const kindLabel = item.kind === "sound" ? "播音" : item.kind === "filter" ? "过滤" : "渠道推送";
      return el(doc, "div", { class: "nt-audit-row" }, [
        el(doc, "div", { class: "nt-audit-top" }, [
          el(doc, "div", { class: "nt-audit-tags" }, [
            el(doc, "span", { class: `nt-pill ${statusClass}`, text: statusText }),
            el(doc, "span", { class: "nt-pill", text: kindLabel }),
            el(doc, "span", { class: "nt-pill is-accent", text: evLabel })
          ]),
          el(doc, "span", { class: "nt-sec-sub", text: `${formatDateTime(item.at)}${item.estimated ? "（估计）" : ""}` })
        ]),
        el(doc, "div", { class: "nt-audit-target", text: item.target }),
        item.detail ? el(doc, "div", { class: "nt-audit-detail", text: item.detail }) : null
      ]);
    });
    logsPane.replaceChildren(head, el(doc, "div", { class: "nt-list" }, rows));
  }
  return { renderLogsPane };
}

// plugins/notifier-src/src/ui/panel.js
function createPanel(ctx, {
  state,
  bump,
  surfaces,
  channelActions,
  testSingleChannel,
  testAllEnabledChannels,
  clearAuditLog,
  refreshVaultStatus,
  setNotice,
  setMasterVolume,
  previewSound,
  uploadAudioFile,
  deleteBlobAudio,
  stopSound,
  updateEventRule,
  saveFilterDraft,
  openPanel
}) {
  return function renderSurface(container, { surface = "right-panel" } = {}) {
    const doc = container.ownerDocument || document;
    const host = doc.createElement("div");
    host.className = "ekdp-notifier-host";
    host.style.cssText = surface === "settings" ? "display:flex;flex-direction:column;width:100%;min-height:460px;" : "display:flex;flex-direction:column;flex:1 1 auto;min-width:0;min-height:0;height:100%;";
    container.replaceChildren(host);
    host.classList.add("ekdp-notifier-host");
    const styleEl = doc.createElement("style");
    styleEl.textContent = notifier_default;
    const shell = el(doc, "div", { class: `nt-shell ekdp-p-root ${surface === "settings" ? "is-settings" : ""}` });
    const headSlot = el(doc, "div", { class: "nt-head" });
    const tabsSlot = el(doc, "div", { class: "nt-tabs", role: "tablist", "aria-label": "推送与提示音分区" });
    const noticeWrap = el(doc, "div", { class: "nt-notice-wrap", hidden: true });
    const bodyEl = el(doc, "div", { class: "nt-body" });
    const channelsPane = el(doc, "div", { class: "nt-pane", role: "tabpanel" });
    const rulesPane = el(doc, "div", { class: "nt-pane", role: "tabpanel", hidden: true });
    const soundsPane = el(doc, "div", { class: "nt-pane", role: "tabpanel", hidden: true });
    const logsPane = el(doc, "div", { class: "nt-pane", role: "tabpanel", hidden: true });
    bodyEl.append(channelsPane, rulesPane, soundsPane, logsPane);
    shell.append(headSlot, tabsSlot, noticeWrap, bodyEl);
    host.append(styleEl, shell);
    const stopTheme = observeTheme(ctx, host);
    const renderedVersions = {
      header: -1,
      notice: -1,
      tabs: -1,
      channels: -1,
      vault: -1,
      rules: -1,
      sounds: -1,
      logs: -1
    };
    const headerStatus = el(doc, "span", { class: "nt-pill", role: "status" });
    const testLabel = el(doc, "span", { text: "测试推送" });
    const testButton = el(doc, "button", { type: "button", class: "nt-btn is-xs", onClick: () => void testAllEnabledChannels() }, [
      createSvg(doc, ICONS.send, 12),
      testLabel
    ]);
    headSlot.append(el(doc, "div", { class: "nt-head-left" }, [
      el(doc, "span", { class: "nt-head-icon" }, [createSvg(doc, ICONS.bell, 16)]),
      el(doc, "div", { class: "nt-title-wrap" }, [
        el(doc, "div", { class: "nt-title-row" }, [el(doc, "h2", { class: "nt-title", text: "消息推送与提示音" }), headerStatus]),
        el(doc, "span", { class: "nt-sub", text: "需要你批准或任务结束时提醒你" })
      ])
    ]), testButton);
    let rulesDndStatus;
    let dndTimer;
    let unmounted = false;
    let visible = container.hidden !== true;
    function renderHeader() {
      const { channels, filters } = state.config;
      const enabledCount = channels.filter((channel) => channel.enabled).length;
      const inDnd = filters.dndEnabled && isWithinDndWindow(new Date(Date.now()), filters.dndStart, filters.dndEnd);
      const quiet = `静默时段中（${filters.dndStart}–${filters.dndEnd}）`;
      const channelStatus = enabledCount ? `已启用 ${enabledCount} 渠道` : "未启用渠道";
      headerStatus.className = `nt-pill ${inDnd ? "is-warn" : enabledCount ? "is-ok" : ""}`;
      headerStatus.textContent = [inDnd ? quiet : channelStatus, state.sending > 0 ? `发送中 ${state.sending}` : ""].filter(Boolean).join(" · ");
      if (rulesDndStatus) rulesDndStatus.hidden = !inDnd;
      testButton.disabled = state.testingAll || enabledCount === 0;
      testLabel.textContent = state.testingAll ? "测试中…" : "测试推送";
    }
    function scheduleDndRefresh() {
      clearTimeout(dndTimer);
      dndTimer = void 0;
      const { dndEnabled, dndStart, dndEnd } = state.config.filters;
      if (unmounted || !visible || container.hidden || doc.visibilityState === "hidden" || !dndEnabled) return;
      const now = Date.now();
      const next = nextDndBoundary(now, dndStart, dndEnd);
      if (next > now) dndTimer = setTimeout(() => {
        renderHeader();
        scheduleDndRefresh();
      }, next - now);
    }
    function onVisibilityChanged() {
      renderHeader();
      scheduleDndRefresh();
      if (visible && doc.visibilityState !== "hidden") void refreshVaultStatus();
    }
    function renderNotice() {
      if (!state.notice) {
        noticeWrap.hidden = true;
        noticeWrap.replaceChildren();
        return;
      }
      noticeWrap.hidden = false;
      const toneClass = state.notice.tone === "error" ? "is-error" : state.notice.tone === "warn" ? "is-warn" : "is-ok";
      noticeWrap.replaceChildren(
        el(doc, "div", {
          class: `nt-notice ${toneClass}`,
          role: state.notice.tone === "error" ? "alert" : "status"
        }, [
          el(doc, "span", { text: state.notice.text }),
          el(doc, "button", {
            type: "button",
            class: "nt-btn is-ghost is-xs",
            text: "关闭",
            onClick: () => setNotice("", "")
          })
        ])
      );
    }
    function renderTabs() {
      const defs = [
        { id: "channels", label: "渠道", count: state.config.channels.length },
        { id: "rules", label: "规则", count: null },
        { id: "sounds", label: "提示音", count: state.blobs.items.length },
        { id: "logs", label: "日志", count: state.auditLog.length }
      ];
      tabsSlot.replaceChildren(
        ...defs.map((tab) => el(doc, "button", {
          type: "button",
          class: "nt-tab",
          role: "tab",
          "aria-selected": state.activeTab === tab.id ? "true" : "false",
          onClick: () => {
            if (state.activeTab === tab.id) return;
            state.activeTab = tab.id;
            bump("tabs");
          }
        }, [
          tab.label,
          tab.count !== null ? el(doc, "span", { class: "nt-tab-count", text: String(tab.count) }) : null
        ]))
      );
      channelsPane.hidden = state.activeTab !== "channels";
      rulesPane.hidden = state.activeTab !== "rules";
      soundsPane.hidden = state.activeTab !== "sounds";
      logsPane.hidden = state.activeTab !== "logs";
    }
    function filterField(draft, key, label, type, attrs = {}) {
      return el(doc, "label", { class: "nt-field" }, [
        el(doc, "span", { class: "nt-label", text: label }),
        el(doc, "input", {
          ...attrs,
          type,
          class: "nt-input",
          value: String(draft[key]),
          onInput: (event) => {
            draft[key] = event.target.value;
          }
        })
      ]);
    }
    function renderRulesPane() {
      if (!state.filterDraft) {
        state.filterDraft = { ...state.config.filters };
      }
      const fDraft = state.filterDraft;
      rulesDndStatus = el(doc, "span", { class: "nt-pill is-warn", text: "当前生效", hidden: true });
      const eventCards = EVENT_TYPES.map((ev) => {
        const rule = state.config.events[ev.id] || { webhook: true, sound: true, soundId: ev.defaultSound };
        return el(doc, "div", { class: "nt-card" }, [
          el(doc, "div", { class: "nt-card-top" }, [
            el(doc, "div", { class: "nt-card-title-row" }, [
              el(doc, "span", { class: "nt-card-title", text: ev.label }),
              ev.urgent ? el(doc, "span", { class: "nt-pill is-warn", text: "高优" }) : null
            ])
          ]),
          el(doc, "p", { class: "nt-hint", text: ev.desc }),
          el(doc, "div", { class: "nt-event-controls" }, [
            el(doc, "label", { class: "nt-switch nt-setting-row" }, [
              el(doc, "span", { class: "nt-setting-label", text: "发手机/群通知" }),
              el(doc, "input", {
                type: "checkbox",
                role: "switch",
                class: "ekdp-p-switch",
                checked: rule.webhook,
                onChange: (e) => {
                  void updateEventRule(ev.id, { webhook: e.target.checked });
                }
              })
            ]),
            el(doc, "label", { class: "nt-switch nt-setting-row" }, [
              el(doc, "span", { class: "nt-setting-label", text: "播放提示音" }),
              el(doc, "input", {
                type: "checkbox",
                role: "switch",
                class: "ekdp-p-switch",
                checked: rule.sound,
                onChange: (e) => {
                  void updateEventRule(ev.id, { sound: e.target.checked });
                }
              })
            ])
          ]),
          el(doc, "div", { class: "nt-sound-pick" }, [
            el(doc, "select", {
              class: "nt-select",
              "aria-label": `${ev.label} 绑定提示音`,
              disabled: !rule.sound,
              value: rule.soundId,
              onChange: (e) => {
                void updateEventRule(ev.id, { soundId: e.target.value });
              }
            }, buildSoundOptions(doc, rule.soundId)),
            el(doc, "button", {
              type: "button",
              class: "nt-btn is-xs",
              disabled: !rule.sound || rule.soundId === "none",
              onClick: () => {
                void previewSound(rule.soundId);
              }
            }, [createSvg(doc, ICONS.play, 11), "试听"])
          ])
        ]);
      });
      const filterCard = el(doc, "div", { class: "nt-card" }, [
        el(doc, "div", { class: "nt-sec-head" }, [
          el(doc, "h3", { class: "nt-sec-title", text: "防刷屏设置" })
        ]),
        el(doc, "div", { class: "nt-grid2 nt-setting-rows" }, [
          filterField(fDraft, "minTurnDurationSec", "回合完成最小耗时（秒）", "number", { min: "0", max: "3600" }),
          filterField(fDraft, "cooldownSec", "同会话同事件冷却（秒）", "number", { min: "0", max: "3600" })
        ]),
        el(doc, "p", { class: "nt-hint", text: "短于最小耗时的普通问答不会触发「长任务回合完成」；冷却限制同一会话的完成、报错和恢复提醒。每项待审批交互都会提醒。" })
      ]);
      const dndCard = el(doc, "div", { class: "nt-card" }, [
        el(doc, "div", { class: "nt-card-top" }, [
          el(doc, "div", { class: "nt-card-title-row" }, [
            createSvg(doc, ICONS.moon, 14),
            el(doc, "h3", { class: "nt-sec-title", text: "静默时段（免打扰）" }),
            rulesDndStatus
          ]),
          el(doc, "label", { class: "nt-switch" }, [
            el(doc, "span", { class: "nt-switch-text", text: fDraft.dndEnabled ? "已开启" : "已关闭" }),
            el(doc, "input", {
              type: "checkbox",
              role: "switch",
              class: "ekdp-p-switch",
              checked: fDraft.dndEnabled,
              onChange: (e) => {
                fDraft.dndEnabled = e.target.checked;
                bump("rules");
              }
            })
          ])
        ]),
        el(doc, "div", { class: "nt-grid2 nt-setting-rows" }, [
          filterField(fDraft, "dndStart", "开始时间", "time", { disabled: !fDraft.dndEnabled }),
          filterField(fDraft, "dndEnd", "结束时间（支持跨午夜）", "time", { disabled: !fDraft.dndEnabled })
        ]),
        el(doc, "label", { class: "nt-check-row" }, [
          el(doc, "input", {
            type: "checkbox",
            checked: fDraft.dndAllowUrgent,
            disabled: !fDraft.dndEnabled,
            onChange: (e) => {
              fDraft.dndAllowUrgent = e.target.checked;
            }
          }),
          "静默期内仅跳过普通完成/恢复通知，仍放行审批与报错"
        ]),
        state.filterFormError ? el(doc, "div", { class: "nt-test-res is-error", role: "alert", text: state.filterFormError }) : null,
        el(doc, "div", { class: "nt-actions" }, [
          el(doc, "button", {
            type: "button",
            class: "nt-btn is-primary",
            text: "保存过滤与静默规则",
            onClick: () => {
              void saveFilterDraft();
            }
          })
        ])
      ]);
      rulesPane.replaceChildren(
        el(doc, "div", { class: "nt-sec-head" }, [
          el(doc, "h3", { class: "nt-sec-title", text: "哪些情况需要提醒" }),
          el(doc, "span", { class: "nt-sec-sub", text: "4 类提醒场景" })
        ]),
        ...eventCards,
        filterCard,
        dndCard
      );
    }
    const { renderChannelsPane, syncVault, discardEditor } = createChannelPane({ doc, state, channelsPane, actions: channelActions, testSingleChannel, openPanel, previewSound, bump });
    const { buildSoundOptions, renderSoundsPane } = createSoundsPane({ doc, state, soundsPane, setMasterVolume, previewSound, uploadAudioFile, deleteBlobAudio });
    const { renderLogsPane } = createAuditPane({ doc, state, logsPane, clearAuditLog });
    function sync() {
      if (renderedVersions.header !== state.versions.header) {
        renderedVersions.header = state.versions.header;
        renderHeader();
        scheduleDndRefresh();
      }
      if (renderedVersions.notice !== state.versions.notice) {
        renderedVersions.notice = state.versions.notice;
        renderNotice();
      }
      if (renderedVersions.tabs !== state.versions.tabs) {
        renderedVersions.tabs = state.versions.tabs;
        renderTabs();
      }
      if (renderedVersions.channels !== state.versions.channels) {
        renderedVersions.channels = state.versions.channels;
        renderChannelsPane();
      }
      if (renderedVersions.vault !== state.versions.vault) {
        renderedVersions.vault = state.versions.vault;
        syncVault();
      }
      if (renderedVersions.rules !== state.versions.rules) {
        renderedVersions.rules = state.versions.rules;
        renderRulesPane();
        renderHeader();
      }
      if (renderedVersions.sounds !== state.versions.sounds) {
        renderedVersions.sounds = state.versions.sounds;
        renderSoundsPane();
      }
      if (renderedVersions.logs !== state.versions.logs) {
        renderedVersions.logs = state.versions.logs;
        renderLogsPane();
      }
    }
    let observer;
    doc.addEventListener?.("visibilitychange", onVisibilityChanged);
    if (surface === "right-panel" && typeof IntersectionObserver === "function") {
      observer = new IntersectionObserver(([entry]) => {
        if (unmounted || visible === entry.isIntersecting) return;
        visible = entry.isIntersecting;
        onVisibilityChanged();
      });
      observer.observe(host);
    }
    const surfaceEntry = {
      sync,
      cleanup() {
        if (unmounted) return;
        unmounted = true;
        observer?.disconnect();
        doc.removeEventListener?.("visibilitychange", onVisibilityChanged);
        clearTimeout(dndTimer);
        surfaces.delete(surfaceEntry);
        if (discardEditor()) channelActions.cancelEditChannel();
        stopSound();
        stopTheme();
        host.remove();
      }
    };
    surfaces.add(surfaceEntry);
    sync();
    if (visible && doc.visibilityState !== "hidden") void refreshVaultStatus();
    return () => surfaceEntry.cleanup();
  };
}

// plugins/notifier-src/src/state/channels.js
function createChannelActions({ state, isDisposed, bump, refreshVaultStatus, coreRequest, persistConfig, setNotice, errorText }) {
  const deleting = /* @__PURE__ */ new Set();
  function startEditChannel(channel = null) {
    if (state.saving || deleting.has(channel?.id)) return;
    wipeChannelDraft(state.channelDraft);
    state.channelFormError = "";
    void refreshVaultStatus();
    if (channel) {
      state.editingChannelId = channel.id;
      state.channelDraft = normalizeChannel(channel);
    } else {
      state.editingChannelId = "__new__";
      state.channelDraft = normalizeChannel({
        id: generateId("ch"),
        name: "",
        type: "feishu",
        enabled: true,
        events: EVENT_TYPES.map((e) => e.id)
      });
    }
    bump("channels");
  }
  function cancelEditChannel() {
    wipeChannelDraft(state.channelDraft);
    state.editingChannelId = null;
    state.channelDraft = null;
    state.channelFormError = "";
    bump("channels");
  }
  async function saveChannelDraft() {
    if (isDisposed() || !state.channelDraft || state.saving || deleting.has(state.channelDraft.id)) return;
    const draft = state.channelDraft;
    state.saving = true;
    state.channelFormError = "";
    bump("channels");
    try {
      await refreshVaultStatus();
      if (isDisposed() || state.channelDraft !== draft) return;
      if (!state.vaultUnlocked) {
        state.channelFormError = "请先在凭据页解锁凭据库，再保存渠道。";
        return;
      }
      const checked = validateChannelDraft(draft);
      if (!checked.ok) {
        state.channelFormError = checked.error;
        return;
      }
      const nextCh = checked.channel;
      const previous = state.config.channels.find((item) => item.id === nextCh.id);
      if (!previous && state.config.channels.length >= MAX_CHANNELS) {
        state.channelFormError = `最多支持配置 ${MAX_CHANNELS} 个推送渠道，请先删除不需要的渠道再新增。`;
        return;
      }
      const replace = (channels, replacement) => channels.some((item) => item.id === replacement.id) ? channels.map((item) => item.id === replacement.id ? replacement : item) : [...channels, replacement];
      configSnapshot(state.config, replace(state.config.channels, nextCh));
      const secretInput = checked.secretInput || {};
      const saveParams = {
        channelId: nextCh.id,
        type: nextCh.type
      };
      if (typeof secretInput.url === "string" && secretInput.url) saveParams.url = secretInput.url;
      if (typeof secretInput.botToken === "string" && secretInput.botToken) saveParams.botToken = secretInput.botToken;
      if (typeof secretInput.secret === "string" && secretInput.secret) saveParams.secret = secretInput.secret;
      if (secretInput.clearSecret === true) saveParams.clearSecret = true;
      let saveRes;
      try {
        saveRes = await coreRequest("notify.channel.save", saveParams);
      } finally {
        wipeChannelDraft(saveParams);
        wipeChannelDraft(secretInput);
      }
      if (isDisposed()) return;
      const summary = saveRes?.channel;
      if (summary) applyChannelSummary(nextCh, summary);
      if (state.channelDraft === draft) {
        wipeChannelDraft(draft);
        applyChannelSummary(draft, summary || nextCh);
        draft.originalType = nextCh.type;
        bump("vault");
      }
      await persistConfig((config) => {
        if (!config.channels.some((item) => item.id === nextCh.id) && config.channels.length >= MAX_CHANNELS) {
          throw new Error(`最多支持配置 ${MAX_CHANNELS} 个推送渠道，请先删除不需要的渠道再新增。`);
        }
        return { ...config, channels: replace(config.channels, nextCh) };
      });
      if (isDisposed()) return;
      if (state.channelDraft === draft) cancelEditChannel();
      void refreshVaultStatus();
      setNotice("ok", `已保存推送渠道「${nextCh.name}」，凭据已加密写入凭据库。`);
      bump("header", "tabs", "channels");
    } catch (err) {
      if (!isDisposed()) {
        state.channelFormError = `保存失败：${errorText(err)}`;
        bump("channels");
      }
    } finally {
      state.saving = false;
      if (!isDisposed()) bump("channels");
    }
  }
  function switchChannelDraftType(typeId) {
    const draft = state.channelDraft;
    if (!draft || draft.type === typeId || state.saving) return;
    draft.type = typeId;
    clearChannelCredentialFields(draft);
    const channel = state.config.channels.find((item) => item.id === draft.id);
    if (typeId === draft.originalType && channel) {
      applyChannelSummary(draft, channel);
      state.channelFormError = "";
    } else {
      state.channelFormError = "渠道类型已切换，请重新填写新类型的地址或 Bot Token 后保存。";
    }
    bump("channels");
  }
  async function toggleChannelEnabled(channelId, enabled) {
    if (isDisposed()) return;
    try {
      const write = persistConfig((config) => ({
        ...config,
        channels: config.channels.map((ch) => ch.id === channelId ? { ...ch, enabled: Boolean(enabled) } : ch)
      }));
      bump("header", "tabs", "channels");
      await write;
    } catch (err) {
      setNotice("error", `保存渠道状态失败：${errorText(err)}`);
    }
  }
  async function deleteChannel(channelId) {
    if (isDisposed() || state.saving || deleting.has(channelId)) return;
    const target = state.config.channels.find((ch) => ch.id === channelId);
    if (!target) return;
    deleting.add(channelId);
    let removed = null;
    let removedIndex = -1;
    let configRemoved = false;
    let credentialsCleared = false;
    try {
      await refreshVaultStatus();
      if (isDisposed()) return;
      const current = state.config.channels.find((ch) => ch.id === channelId);
      if (!current) return;
      const hasCredential = channelHasCredential(current);
      if ((!state.vaultLoaded || !state.vaultUnlocked) && hasCredential) {
        setNotice("warn", "此渠道保存有加密凭据。请先解锁凭据库，再确认删除。");
        return;
      }
      removed = { ...current, events: [...current.events || []] };
      removedIndex = state.config.channels.findIndex((ch) => ch.id === channelId);
      await persistConfig((config) => ({
        ...config,
        channels: config.channels.filter((ch) => ch.id !== channelId)
      }));
      configRemoved = true;
      if (state.vaultUnlocked) {
        await coreRequest("notify.channel.delete", { channelId });
      }
      credentialsCleared = true;
      if (isDisposed()) return;
      state.testResults.delete(channelId);
      if (state.editingChannelId === channelId) cancelEditChannel();
      setNotice("ok", `已删除推送渠道「${target.name}」。`);
    } catch (err) {
      if (isDisposed()) return;
      let restored = false;
      if (configRemoved && !credentialsCleared && removed) {
        try {
          await persistConfig((config) => {
            if (config.channels.some((ch) => ch.id === channelId)) return config;
            const channels = [...config.channels];
            channels.splice(Math.min(removedIndex, channels.length), 0, removed);
            return { ...config, channels };
          });
          restored = true;
        } catch {
          if (!state.config.channels.some((ch) => ch.id === channelId)) {
            const channels = [...state.config.channels];
            channels.splice(Math.min(removedIndex, channels.length), 0, removed);
            state.config = { ...state.config, channels };
          }
        }
      }
      if (configRemoved && !credentialsCleared) {
        setNotice("error", restored ? `清理渠道凭据失败，渠道配置已恢复，可重试：${errorText(err)}` : `清理渠道凭据失败，渠道恢复写入失败，请重试：${errorText(err)}`);
      } else {
        setNotice("error", `删除渠道失败，渠道仍可重试：${errorText(err)}`);
      }
    } finally {
      deleting.delete(channelId);
      if (!isDisposed()) bump("header", "tabs", "channels", "vault");
    }
  }
  return { startEditChannel, cancelEditChannel, saveChannelDraft, switchChannelDraftType, toggleChannelEnabled, deleteChannel };
}

// plugins/notifier-src/src/services/delivery.js
function sanitizeErrorText(err, redactFn) {
  const text = stripHtmlTags(err?.message ?? err ?? "未知错误");
  const redacted = (redactFn ? redactFn(text) : text).replace(/https?:\/\/[^\s<>"']+/gi, "[REDACTED]").replace(/\b\d{5,}:[a-z0-9_-]{10,}\b/gi, "[REDACTED]");
  return truncateText(redacted, 180);
}
function webhookDedupeKey(channelId, eventKey) {
  if (!eventKey) return "";
  const key = `${channelId}:${eventKey}`;
  const bytes = new TextEncoder().encode(key);
  if (bytes.length <= 256) return key;
  let hash = 14695981039346656037n;
  for (const byte of bytes) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 1099511628211n);
  return `${channelId}:event:${hash.toString(16)}`;
}

// plugins/notifier-src/src/state/lru.js
var LruMap = class extends Map {
  constructor(limit) {
    super();
    this.limit = limit;
  }
  get(key) {
    if (!super.has(key)) return void 0;
    const value = super.get(key);
    super.delete(key);
    super.set(key, value);
    return value;
  }
  set(key, value) {
    super.delete(key);
    super.set(key, value);
    if (this.size > this.limit) super.delete(this.keys().next().value);
    return this;
  }
};

// plugins/notifier-src/src/state/controller.js
var SEEN_EVENT_LIMIT = 1e3;
var CONFIG_RETRY_DELAYS_MS = [150, 300, 600, 1200];
var CONFIG_LOAD_ERROR_TEXT = "读取已有设置失败，稍后会自动重试，恢复前不会覆盖旧规则。";
var CONFIG_UNLOADED_WRITE_ERROR = "还没读到原有设置，暂不能覆盖保存";
var FILTER_DRAFT_KEYS = ["minTurnDurationSec", "cooldownSec", "dndEnabled", "dndStart", "dndEnd", "dndAllowUrgent"];
function safeSubscribe(ctx, scope, handler) {
  if (!ctx?.events?.on) return { dispose() {
  } };
  try {
    const sub = ctx.events.on(scope, handler);
    if (sub && typeof sub.dispose === "function") return sub;
    if (typeof sub === "function") return { dispose: sub };
  } catch {
  }
  return { dispose() {
  } };
}
function parseFiniteNumber(raw) {
  if (raw == null || typeof raw === "boolean") return null;
  if (typeof raw === "string" && !raw.trim()) return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}
function resolvePayloadDurationSec(payload) {
  for (const raw of [payload.durationSec, payload.duration_sec]) {
    const sec = parseFiniteNumber(raw);
    if (sec !== null) return Math.max(0, Math.round(sec));
  }
  for (const raw of [payload.durationMs, payload.duration_ms]) {
    const ms = parseFiniteNumber(raw);
    if (ms !== null) return Math.max(0, Math.round(ms / 1e3));
  }
  return null;
}
function resolveInteractionKind(rawKind) {
  if (rawKind === void 0 || rawKind === null) return "";
  if (typeof rawKind !== "string") return null;
  const kind = rawKind.trim().toLowerCase();
  if (!kind) return "";
  if (kind === "approval" || kind === "question") return kind;
  return null;
}
function isEndedInteraction(record) {
  return String(record?.status ?? "").trim().toLowerCase() === "ended";
}
function getActiveSessionId(ctx) {
  try {
    const id = typeof ctx?.activeSessionId === "function" ? ctx.activeSessionId() : typeof ctx?.sessions?.activeId === "function" ? ctx.sessions.activeId() : "";
    return typeof id === "string" ? id.trim() : "";
  } catch {
    return "";
  }
}
function createNotifierController(ctx, { backgroundMonitoring = true, onDispose } = {}) {
  let disposed = false;
  let noticeTimer = null;
  let activeSessionSub = null;
  let activeSessionId = getActiveSessionId(ctx);
  let activePanelHandle = null;
  let entryHandle = null;
  const subscriptions = [];
  const registeredCommands = [];
  const surfaces = /* @__PURE__ */ new Set();
  const audioPlayer = createAudioPlayer(ctx);
  const cooldownMap = new LruMap(1024);
  const turnStartedAt = new LruMap(SEEN_EVENT_LIMIT);
  const seenEventKeys = new LruMap(SEEN_EVENT_LIMIT);
  const sessionTitleCache = new LruMap(SEEN_EVENT_LIMIT);
  const quotaBlockedSessions = new LruMap(SEEN_EVENT_LIMIT);
  const recentFallbackRecoveries = new LruMap(SEEN_EVENT_LIMIT);
  let vaultRefresh;
  let vaultChannelSummaries = null;
  let configWrites = Promise.resolve();
  let committedConfig = ctx?.storage?.get ? null : createDefaultConfig();
  let configLoaded = !ctx?.storage?.get;
  let configLoadNotified = false;
  let configRetryIndex = 0;
  let configRetryTimer = null;
  let configLoadPromise = null;
  let configLoadSeq = 0;
  let configSavedVersion = 0;
  const pendingConfigChanges = [];
  const activatedAtMs = Date.now();
  const redact = (str) => ctx?.redact?.text ? ctx.redact.text(str) : str;
  const errorText = (err) => sanitizeErrorText(err, redact);
  const state = {
    config: createDefaultConfig(),
    auditLog: [],
    auditError: "",
    sending: 0,
    blobs: {
      items: [],
      totalBytes: 0,
      quotaBytes: DEFAULT_BLOB_QUOTA_BYTES,
      supported: Boolean(ctx?.storage?.blobs),
      loading: false
    },
    activeTab: "channels",
    editingChannelId: null,
    channelDraft: null,
    channelFormError: "",
    filterDraft: null,
    filterFormError: "",
    saving: false,
    uploadingBlob: false,
    testingAll: false,
    testResults: /* @__PURE__ */ new Map(),
    notice: null,
    vaultUnlocked: false,
    vaultLoaded: false,
    vaultError: false,
    versions: {
      header: 0,
      notice: 0,
      tabs: 0,
      channels: 0,
      vault: 0,
      rules: 0,
      sounds: 0,
      logs: 0
    }
  };
  let filterDraftBase = { ...state.config.filters };
  function bump(...keys) {
    for (const k of keys) {
      if (Object.prototype.hasOwnProperty.call(state.versions, k)) {
        state.versions[k] += 1;
      }
    }
    notifySurfaces();
  }
  function notifySurfaces() {
    if (disposed) return;
    for (const surface of [...surfaces]) {
      try {
        surface.sync();
      } catch {
      }
    }
  }
  function setNotice(tone, text, ttlMs = 4500) {
    if (disposed) return;
    state.notice = text ? { tone, text } : null;
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    if (state.notice && ttlMs > 0) {
      noticeTimer = setTimeout(() => {
        noticeTimer = null;
        if (!disposed) {
          state.notice = null;
          bump("notice");
        }
      }, ttlMs);
    }
    bump("notice");
  }
  async function coreRequest(action, params = {}) {
    if (!ctx?.core?.request || typeof ctx.core.request !== "function") {
      throw new Error("核心请求通道不可用");
    }
    return ctx.core.request(action, params);
  }
  function refreshVaultStatus() {
    if (vaultRefresh) return vaultRefresh;
    vaultRefresh = (async () => {
      try {
        const status = await coreRequest("notify.channel.status", {});
        if (disposed) return;
        state.vaultUnlocked = status?.unlocked === true;
        state.vaultLoaded = typeof status?.unlocked === "boolean";
        state.vaultError = !state.vaultLoaded;
        vaultChannelSummaries = state.vaultUnlocked ? status.channels || null : null;
        if (state.vaultUnlocked) {
          for (const channel of state.config.channels) {
            applyChannelSummary(channel, status.channels?.[channel.id]);
          }
          const draft = state.channelDraft;
          if (draft && draft.type === draft.originalType) applyChannelSummary(draft, status.channels?.[draft.id]);
        }
      } catch (err) {
        if (disposed) return;
        state.vaultLoaded = false;
        state.vaultError = true;
        state.vaultUnlocked = false;
        vaultChannelSummaries = null;
        ctx.log?.("warn", `读取凭据库渠道状态失败：${errorText(err)}`);
      } finally {
        vaultRefresh = void 0;
        if (!disposed) bump("vault");
      }
    })();
    return vaultRefresh;
  }
  function refreshVaultIfNeeded() {
    if (!state.channelDraft && state.config.channels.length === 0) return Promise.resolve();
    return refreshVaultStatus();
  }
  function applyVaultSummaries(config) {
    if (!state.vaultUnlocked || !vaultChannelSummaries) return;
    for (const channel of config.channels) {
      applyChannelSummary(channel, vaultChannelSummaries[channel.id]);
    }
  }
  function clearConfigRetry() {
    if (configRetryTimer) {
      clearTimeout(configRetryTimer);
      configRetryTimer = null;
    }
  }
  function clearConfigLoadFailure() {
    clearConfigRetry();
    configRetryIndex = 0;
    configLoadNotified = false;
    if (state.notice?.text === CONFIG_LOAD_ERROR_TEXT) {
      setNotice("", "");
    }
  }
  function scheduleConfigRetry() {
    if (disposed || configLoaded || configRetryTimer) return;
    if (configRetryIndex >= CONFIG_RETRY_DELAYS_MS.length) return;
    const delayMs = CONFIG_RETRY_DELAYS_MS[configRetryIndex];
    configRetryIndex += 1;
    configRetryTimer = setTimeout(() => {
      configRetryTimer = null;
      if (!disposed && !configLoaded) {
        void loadConfig();
      }
    }, delayMs);
  }
  function syncFilterDraftFromConfig(filters) {
    if (!state.filterDraft) {
      state.filterDraft = { ...filters };
    } else {
      const nextDraft = { ...state.filterDraft };
      for (const key of FILTER_DRAFT_KEYS) {
        if (nextDraft[key] === filterDraftBase[key]) {
          nextDraft[key] = filters[key];
        }
      }
      state.filterDraft = nextDraft;
    }
    filterDraftBase = { ...filters };
  }
  async function loadConfig() {
    if (disposed || !ctx?.storage?.get || configLoaded) return configLoaded;
    if (configLoadPromise) return configLoadPromise;
    clearConfigRetry();
    const reqSeq = ++configLoadSeq;
    const startSavedVersion = configSavedVersion;
    const task = (async () => {
      let rawConfig;
      try {
        rawConfig = await ctx.storage.get(STORAGE_CONFIG_KEY);
      } catch (err) {
        if (disposed) return false;
        ctx.log?.("warn", `读取通知配置失败：${errorText(err)}`);
        if (!configLoaded) {
          if (!configLoadNotified) {
            configLoadNotified = true;
            setNotice("error", CONFIG_LOAD_ERROR_TEXT, 0);
          }
          scheduleConfigRetry();
        }
        return false;
      }
      if (disposed || reqSeq !== configLoadSeq) return configLoaded;
      if (configSavedVersion !== startSavedVersion) {
        if (configLoaded) clearConfigLoadFailure();
        return configLoaded;
      }
      committedConfig = normalizeConfig(rawConfig);
      configLoaded = true;
      clearConfigLoadFailure();
      let view = committedConfig;
      for (const pending of pendingConfigChanges) {
        try {
          view = normalizeConfig(pending(view));
        } catch {
        }
      }
      applyVaultSummaries(view);
      state.config = view;
      syncFilterDraftFromConfig(state.config.filters);
      bump("header", "tabs", "channels", "rules", "sounds");
      if (surfaces.size > 0 && state.config.channels.length > 0 && !state.vaultLoaded) {
        void refreshVaultStatus();
      }
      return true;
    })().finally(() => {
      if (configLoadPromise === task) configLoadPromise = null;
    });
    configLoadPromise = task;
    return task;
  }
  async function commitNextConfig() {
    const change = pendingConfigChanges[0];
    try {
      if (!configLoaded && ctx?.storage?.get) {
        const loaded = await loadConfig();
        if (disposed) return;
        if (!loaded || !committedConfig) {
          throw new Error(CONFIG_UNLOADED_WRITE_ERROR);
        }
      }
      const saved = await updateStoredValue(
        ctx.storage,
        STORAGE_CONFIG_KEY,
        (current) => configSnapshot(normalizeConfig(change(normalizeConfig(current ?? committedConfig)))),
        committedConfig ? { fallback: committedConfig } : void 0
      );
      committedConfig = normalizeConfig(saved);
      configLoaded = true;
      configSavedVersion += 1;
      clearConfigLoadFailure();
    } finally {
      pendingConfigChanges.shift();
      let view = committedConfig || createDefaultConfig();
      for (const pending of pendingConfigChanges) {
        try {
          view = normalizeConfig(pending(view));
        } catch {
        }
      }
      applyVaultSummaries(view);
      state.config = view;
    }
  }
  function persistConfig(change = (current) => current) {
    const optimistic = normalizeConfig(change(state.config));
    configSnapshot(optimistic);
    state.config = optimistic;
    if (disposed || !ctx?.storage?.set) return Promise.resolve(state.config);
    pendingConfigChanges.push(change);
    const write = configWrites.then(commitNextConfig);
    configWrites = write.catch(() => {
    });
    return write.then(() => state.config);
  }
  async function refreshBlobs() {
    if (!ctx?.storage?.blobs?.list) {
      state.blobs.supported = false;
      bump("sounds", "rules");
      return;
    }
    state.blobs.supported = true;
    state.blobs.loading = true;
    bump("sounds");
    try {
      const res = await ctx.storage.blobs.list();
      if (disposed) return;
      const items = Array.isArray(res?.items) ? res.items : [];
      state.blobs.items = items;
      state.blobs.totalBytes = Number(res?.totalBytes) || 0;
      state.blobs.quotaBytes = Number(res?.quotaBytes) || DEFAULT_BLOB_QUOTA_BYTES;
    } catch (err) {
      if (!disposed) {
        setNotice("error", `读取自定义音频库失败：${errorText(err)}`);
      }
    } finally {
      state.blobs.loading = false;
      if (!disposed) bump("tabs", "sounds", "rules");
    }
  }
  async function uploadAudioFile(file) {
    if (disposed || !file || state.uploadingBlob) return;
    if (!ctx?.storage?.blobs?.put) {
      setNotice("error", "当前未授予独立 Blob 存储能力（storage:blob），无法导入自定义音频。");
      return;
    }
    if (file.size <= 0) {
      setNotice("error", "音频文件为空，请选择有效的音频文件。");
      return;
    }
    if (file.size > MAX_BLOB_FILE_BYTES) {
      setNotice("error", `音频文件过大（${formatBytes(file.size)}），单文件上限为 8 MiB。`);
      return;
    }
    const contentType = resolveAudioMime(file.name, file.type);
    if (!contentType) {
      setNotice("error", "不支持该音频格式，仅支持 MP3、WAV、OGG、WebM 或 M4A。");
      return;
    }
    const quotaBytes = state.blobs.quotaBytes || DEFAULT_BLOB_QUOTA_BYTES;
    if (state.blobs.totalBytes + file.size > quotaBytes) {
      setNotice("error", `音频库剩余配额不足（已用 ${formatBytes(state.blobs.totalBytes)} / ${formatBytes(quotaBytes)}）。`);
      return;
    }
    state.uploadingBlob = true;
    bump("sounds");
    try {
      const bytes = await readFileAsBytes(file);
      if (disposed) return;
      const dataBase64 = bytesToBase64(bytes);
      const name = sanitizeBlobFileName(file.name);
      const meta = await ctx.storage.blobs.put({ name, contentType, dataBase64 });
      if (disposed) return;
      await refreshBlobs();
      setNotice("ok", `已导入自定义提示音「${displayBlobName(meta?.name || name)}」。`);
    } catch (err) {
      if (!disposed) {
        setNotice("error", `导入音频失败：${errorText(err)}`);
      }
    } finally {
      state.uploadingBlob = false;
      if (!disposed) bump("sounds");
    }
  }
  async function deleteBlobAudio(blobId, displayName) {
    if (disposed || !ctx?.storage?.blobs?.delete) return;
    try {
      audioPlayer.stop();
      await ctx.storage.blobs.delete(blobId);
      if (disposed) return;
      const targetSoundId = `blob:${blobId}`;
      if (EVENT_TYPES.some((ev) => state.config.events[ev.id]?.soundId === targetSoundId)) {
        await persistConfig((config) => {
          let changed = false;
          const events = { ...config.events };
          for (const ev of EVENT_TYPES) {
            if (events[ev.id]?.soundId === targetSoundId) {
              events[ev.id] = { ...events[ev.id], soundId: ev.defaultSound };
              changed = true;
            }
          }
          return changed ? { ...config, events } : config;
        });
      }
      await refreshBlobs();
      setNotice("ok", `已删除自定义音频「${displayName || blobId}」。`);
    } catch (err) {
      if (!disposed) {
        setNotice("error", `删除音频失败：${errorText(err)}`);
      }
    }
  }
  async function previewSound(soundId) {
    if (disposed) return;
    if (!soundId || soundId === "none") {
      setNotice("warn", "当前选择为静音，未播放提示音。");
      return;
    }
    if (state.config.audio.masterVolume <= 0) {
      setNotice("warn", "当前总音量为 0%，请调高音量后试听。");
      return;
    }
    try {
      const res = await audioPlayer.play(soundId, state.config.audio.masterVolume, { replaceExisting: true });
      if (res.played) setNotice("ok", `正在试听：${res.label}`);
      else if (res.label !== "播放已停止") setNotice("warn", res.label);
    } catch (err) {
      setNotice("error", `试听失败：${errorText(err)}`);
    }
  }
  function resolveSoundLabel(soundId) {
    if (!soundId || soundId === "none") return "静音";
    if (BUILTIN_SOUND_MAP[soundId]) return BUILTIN_SOUND_MAP[soundId].label;
    if (soundId.startsWith("blob:")) {
      const id = soundId.slice(5);
      const hit = state.blobs.items.find((item) => item.id === id);
      return hit ? `自定义 · ${displayBlobName(hit.name)}` : "自定义音频";
    }
    return soundId;
  }
  async function sendToChannel(channel, notification) {
    const ch = normalizeChannel(channel);
    const label = CHANNEL_TYPE_MAP[ch.type]?.shortLabel || ch.type;
    const target = `${label} · ${ch.name || "未命名"}${ch.host ? ` (${ch.host})` : ch.hasUrl ? " (已加密保存)" : " (未保存)"}`;
    let result;
    let sending = false;
    try {
      if (!channelCanSend(ch)) {
        throw new Error("渠道尚未保存加密凭据，请先在凭据库解锁状态下保存渠道");
      }
      sending = true;
      state.sending += 1;
      bump("header");
      const res = await coreRequest("notify.channel.send", {
        channelId: ch.id,
        type: ch.type,
        event: notification.event,
        title: notification.title,
        summary: notification.summary,
        sessionId: notification.sessionId,
        sessionLabel: notification.sessionLabel,
        timestampIso: notification.timestamp || formatIsoTimestamp(Date.now()),
        feishuMsgType: ch.feishuMsgType || void 0,
        chatId: ch.chatId || void 0,
        barkGroup: ch.barkGroup || void 0,
        barkSound: ch.barkSound || void 0,
        barkLevel: ch.barkLevel || void 0,
        dedupeKey: notification.dedupeKey || void 0
      });
      const ok2 = res?.ok === true;
      const deduped = ok2 && res?.deduped === true;
      result = {
        ok: ok2,
        status: Number(res?.status) || 0,
        summary: errorText(res?.summary || (deduped ? "已投递，跳过重复发送" : ok2 ? "已送达" : "发送失败")),
        attempts: Number(res?.attempts) || 0,
        skipped: deduped || res?.inFlight === true
      };
    } catch (err) {
      result = { ok: false, status: Number(err?.status || err?.statusCode) || 0, summary: errorText(err) };
    } finally {
      if (sending && !disposed) {
        state.sending -= 1;
        bump("header");
      }
    }
    const { ok, status, summary, attempts, skipped } = result;
    await appendAudit({
      kind: "webhook",
      at: notification.at,
      estimated: notification.estimated,
      event: notification.event,
      target,
      status: skipped ? "skipped" : ok ? "ok" : "failed",
      detail: [status && `HTTP ${status}`, summary, attempts > 0 && `尝试 ${attempts} 次`].filter(Boolean).join(" · ")
    });
    return result;
  }
  async function testSingleChannel(channelId) {
    const ch = state.config.channels.find((item) => item.id === channelId);
    if (!ch || disposed || state.testResults.get(channelId)?.testing) return null;
    state.testResults.set(channelId, { testing: true, ok: null, status: 0, summary: "正在发送测试推送…", at: Date.now() });
    bump("channels");
    const result = await sendToChannel(ch, {
      event: "test",
      title: "通知渠道测试",
      summary: "来自 KimiCode+ 消息推送与提示音插件的测试消息。",
      sessionId: activeSessionId || "",
      sessionLabel: activeSessionId ? sanitizeSessionLabel(activeSessionId, sessionTitleCache.get(activeSessionId)) : "测试会话"
    });
    if (!disposed) {
      state.testResults.set(channelId, {
        testing: false,
        ok: result.ok,
        status: result.status,
        summary: result.summary,
        at: Date.now()
      });
      setNotice(
        result.ok ? "ok" : "error",
        result.ok ? `「${ch.name}」测试推送成功（HTTP ${result.status}）。` : `「${ch.name}」测试推送失败：${result.summary}`
      );
      bump("channels");
    }
    return result;
  }
  async function testAllEnabledChannels() {
    if (disposed || state.testingAll) return { total: 0, succeeded: 0, failed: 0, results: [] };
    const enabledChannels = state.config.channels.filter((ch) => ch.enabled);
    if (enabledChannels.length === 0) {
      setNotice("warn", "尚无已启用的推送渠道，请先添加并启用至少一个推送渠道。");
      return { total: 0, succeeded: 0, failed: 0, results: [] };
    }
    state.testingAll = true;
    bump("header", "channels");
    const settled = await Promise.all(enabledChannels.map((ch) => testSingleChannel(ch.id)));
    state.testingAll = false;
    const valid = settled.filter(Boolean);
    const succeeded = valid.filter((r) => r.ok).length;
    const failed = valid.length - succeeded;
    if (!disposed) {
      setNotice(
        failed === 0 ? "ok" : succeeded > 0 ? "warn" : "error",
        `批量测试完成：${succeeded}/${valid.length} 个渠道送达${failed > 0 ? `，${failed} 个失败` : ""}。`
      );
      bump("header", "channels");
    }
    return { total: valid.length, succeeded, failed, results: valid };
  }
  function rememberEvent(key) {
    if (!key) return true;
    if (seenEventKeys.get(key)) return false;
    seenEventKeys.set(key, true);
    return true;
  }
  function dispatchEvent(eventKind, {
    title,
    summary,
    sessionId = "",
    sessionLabel = "",
    eventKey = "",
    durationSec = null,
    outboundEvent = eventKind,
    nowMs = Date.now(),
    timestamp = 0
  }) {
    if (disposed) return;
    const at = timestamp || nowMs;
    const estimated = !timestamp;
    const decision = evaluateFilterDecision({ eventKind, sessionId, durationSec, nowMs, config: state.config, cooldownMap });
    if (!decision.allowWebhook && !decision.allowSound) {
      if (decision.reason) void appendAudit({ at, estimated, kind: "filter", event: eventKind, target: "提醒规则", status: "skipped", detail: decision.reason });
      return;
    }
    let dispatched = false;
    if (decision.allowWebhook) {
      const resolvedLabel = sessionLabel || sanitizeSessionLabel(sessionId, sessionTitleCache.get(sessionId));
      for (const channel of state.config.channels) {
        if (!channel.enabled || channel.events.length && !channel.events.includes(eventKind)) continue;
        dispatched ||= channelCanSend(channel);
        const dedupeKey = webhookDedupeKey(channel.id, eventKey);
        void sendToChannel(channel, {
          event: outboundEvent,
          title,
          summary,
          sessionId,
          sessionLabel: redact(resolvedLabel),
          timestamp: formatIsoTimestamp(at),
          at,
          estimated,
          dedupeKey
        });
      }
    }
    if (decision.allowSound && state.config.audio.masterVolume > 0) {
      const playback = audioPlayer.start(decision.soundId, state.config.audio.masterVolume);
      dispatched ||= playback.accepted;
      void auditEventSound(eventKind, decision.soundId, at, estimated, playback.result);
    }
    if (dispatched && eventKind !== "approval_needed") cooldownMap.set(cooldownKey(sessionId, eventKind), nowMs);
  }
  async function auditEventSound(event, soundId, at, estimated, playback) {
    const target = `提示音 · ${resolveSoundLabel(soundId)}`;
    try {
      const result = await playback;
      if (disposed) return;
      await appendAudit({ at, estimated, kind: "sound", event, target, status: result.played ? "ok" : "skipped", detail: result.played ? "已播放" : result.label });
    } catch (err) {
      await appendAudit({ at, estimated, kind: "sound", event, target, status: "failed", detail: errorText(err) });
    }
  }
  function rememberSessionMeta(session) {
    if (!session || typeof session !== "object") return;
    const id = typeof session.id === "string" ? session.id.trim() : "";
    if (!id) return;
    const title = typeof session.title === "string" ? session.title.trim() : "";
    if (title) sessionTitleCache.set(id, title);
    const busy = Boolean(session.busy || session.main_turn_active || session.mainTurnActive);
    if (busy && !turnStartedAt.has(id)) {
      turnStartedAt.set(id, { startedAt: Date.now(), turnId: "" });
    }
  }
  function isHistorical(timestamp) {
    return timestamp > 0 && timestamp < activatedAtMs - EVENT_REPLAY_GRACE_MS;
  }
  function notifyApproval(sessionId, interactionId, identity, pendingCount = 1, toolCategory = "", timestamp = 0, nowMs = Date.now()) {
    const eventKey = interactionId || identity ? `approval:${sessionId}:${interactionId || identity}` : "";
    if (!rememberEvent(eventKey)) return;
    const { title, summary, sessionLabel } = buildMinimalApprovalNotification({
      sessionId,
      sessionTitle: sessionTitleCache.get(sessionId),
      pendingCount,
      toolCategory
    });
    dispatchEvent("approval_needed", { title, summary, sessionId, sessionLabel, eventKey, timestamp, nowMs, outboundEvent: "approval_pending" });
  }
  function handleActivityEvent(raw) {
    if (disposed || !raw || typeof raw !== "object") return;
    const type = String(raw.type || "").trim();
    const sessionId = String(raw.session_id || raw.sessionId || "").trim();
    if (!sessionId) return;
    const turnId = String(raw.turn_id || raw.turnId || raw.payload?.turnId || raw.payload?.turn_id || "").trim();
    const payload = raw.payload || {};
    if (raw.origin?.kind === "keepalive_probe" || payload.origin?.kind === "keepalive_probe") return;
    const timestamp = stableEventTimestampMs(raw, payload);
    if (isHistorical(timestamp)) return;
    const nowMs = Date.now();
    const streamIdentity = eventStreamIdentityOf(payload) || eventStreamIdentityOf(raw);
    if (type === "turn.started") {
      turnStartedAt.set(sessionId, { startedAt: timestamp || nowMs, turnId });
      return;
    }
    if (type === "interaction.pending") {
      if (!isEndedInteraction(payload)) {
        const kind = resolveInteractionKind(payload.kind);
        if (kind === "approval" || kind === "") {
          const id = String(payload.interactionId || payload.interaction_id || "").trim();
          notifyApproval(sessionId, id, streamIdentity || timestamp, 1, kind, timestamp, nowMs);
        }
      }
      return;
    }
    if (type !== "turn.ended" && type !== "turns.failed") return;
    const code = payload.errorCode ?? payload.error_code ?? payload.code;
    const status = payload.statusCode ?? payload.status_code;
    const stateName = String(payload.state || payload.status || "").toLowerCase();
    const failed = type === "turns.failed" || ["failed", "error"].includes(stateName) || Boolean(code) || Number(status) >= 400;
    const turnKey = buildTurnEventKey(sessionId, turnId, failed ? "failed" : "completed", timestamp, streamIdentity);
    const eventKey = type === "turns.failed" && !turnId ? buildRequestErrorKey(sessionId, payload.requestId ?? payload.request_id, turnId, status, code, timestamp, streamIdentity) : turnKey;
    if (!rememberEvent(eventKey)) return;
    if (["canceled", "cancelled", "interrupted", "aborted"].includes(stateName) && !failed) return;
    const start = turnStartedAt.get(sessionId);
    const matchesStart = start && (!turnId || !start.turnId || start.turnId === turnId);
    if (matchesStart) turnStartedAt.delete(sessionId);
    const payloadDurationSec = resolvePayloadDurationSec(payload);
    const durationSec = payloadDurationSec !== null ? payloadDurationSec : matchesStart ? Math.max(0, Math.round(((timestamp || nowMs) - start.startedAt) / 1e3)) : null;
    if (failed) {
      if (isQuotaErrorCode(status) || isQuotaErrorCode(code)) {
        markQuotaBlocked(sessionId, timestamp || nowMs, turnId ? turnKey : eventKey);
      }
      const detail = code ?? status;
      dispatchEvent("turn_error", {
        eventKey,
        title: type === "turns.failed" ? "会话回合请求失败" : "会话回合异常中断",
        summary: detail ? `接口返回异常代码 ${errorText(detail)}，回合已中断。` : "回合请求失败中断。",
        sessionId,
        durationSec,
        nowMs,
        timestamp
      });
      return;
    }
    const blockedAt = quotaBlockedSessions.get(sessionId);
    if (blockedAt !== void 0 && (!timestamp || timestamp >= blockedAt)) {
      quotaBlockedSessions.delete(sessionId);
      recentFallbackRecoveries.set(sessionId, nowMs);
      dispatchEvent("quota_recovered", {
        eventKey: turnKey && `${turnKey}:recovery`,
        title: "429 额度已恢复并继续执行",
        summary: "此前触发 429 限流的会话已成功完成一个回合，额度恢复确认。",
        sessionId,
        nowMs,
        timestamp
      });
    }
    dispatchEvent("turn_completed", {
      eventKey,
      title: "长任务回合已完成",
      sessionId,
      durationSec,
      nowMs,
      timestamp,
      summary: durationSec === null ? "主回合已完成。" : `本轮任务已完成，耗时 ${formatDurationSec(durationSec)}。`
    });
  }
  function markQuotaBlocked(sessionId, timestamp, failureKey) {
    if (!rememberEvent(failureKey && `quota:${failureKey}`)) return;
    recentFallbackRecoveries.delete(sessionId);
    quotaBlockedSessions.set(sessionId, Math.max(quotaBlockedSessions.get(sessionId) || 0, timestamp));
  }
  function handleRecoveryEvent(raw) {
    if (disposed || raw?.type !== "recovery.resumed") return;
    const payload = raw.payload || {};
    const sessionId = String(raw.sessionId || raw.session_id || payload.sessionId || payload.session_id || "").trim();
    const timestamp = stableEventTimestampMs(raw, payload);
    if (isHistorical(timestamp)) return;
    const eventKey = buildRecoveryEventKey(eventStreamIdentityOf(raw) || eventStreamIdentityOf(payload), "", timestamp, sessionId);
    if (!rememberEvent(eventKey)) return;
    const blockedAt = quotaBlockedSessions.get(sessionId);
    if (blockedAt !== void 0 && timestamp && timestamp < blockedAt) return;
    if (Date.now() - recentFallbackRecoveries.get(sessionId) < EVENT_REPLAY_GRACE_MS) return;
    quotaBlockedSessions.delete(sessionId);
    dispatchEvent("quota_recovered", {
      eventKey,
      title: "429 额度恢复并已自动续跑",
      sessionId,
      timestamp,
      summary: (raw.mode || payload.mode) === "continue" ? "检测到额度恢复，已通过原生续跑继续未完成回合。" : "检测到额度恢复，已触发自动续跑。"
    });
  }
  function handleSessionEvent(raw) {
    if (disposed || !raw || typeof raw !== "object") return;
    const session = raw.session;
    if (session) rememberSessionMeta(session);
    const sessionId = String(session?.id || raw.sessionId || raw.session_id || activeSessionId || "").trim();
    const timestamp = stableEventTimestampMs(raw) || Date.parse(session?.updated_at || session?.updatedAt || "") || 0;
    if (!sessionId || isHistorical(timestamp)) return;
    if (Array.isArray(raw.approvals)) {
      const pendingApprovals = raw.approvals.filter((approval) => {
        if (!approval || typeof approval !== "object" || isEndedInteraction(approval)) return false;
        const kind = resolveInteractionKind(approval.kind);
        return Boolean(String(approval.id || "").trim()) && (kind === "approval" || kind === "");
      });
      for (const approval of pendingApprovals) {
        const id = String(approval.id).trim();
        const approvalAt = stableEventTimestampMs(approval);
        if (!isHistorical(approvalAt)) notifyApproval(sessionId, id, "", pendingApprovals.length, "", approvalAt);
      }
    }
    let turn = null;
    if (Array.isArray(raw.turns)) {
      for (let i = raw.turns.length - 1; i >= 0; i -= 1) {
        if (raw.turns[i]?.origin?.kind === "keepalive_probe") continue;
        turn = raw.turns[i];
        break;
      }
    }
    const sessionError = raw.error || session?.error;
    const error = sessionError || turn?.error;
    if (!error || !(isQuotaErrorCode(error.statusCode ?? error.status_code) || isQuotaErrorCode(error.code ?? error))) return;
    const errorTs = stableEventTimestampMs(error, sessionError ? null : turn) || timestamp;
    if (isHistorical(errorTs)) return;
    const key = !sessionError && buildTurnEventKey(sessionId, turn?.id || turn?.turnId || turn?.turn_id, "failed", errorTs) || `session-error:${sessionId}:${eventStreamIdentityOf(raw) || error.message || error.code || 429}`;
    markQuotaBlocked(sessionId, errorTs || Date.now(), key);
  }
  async function loadSessionsMetadata() {
    if (disposed || !ctx?.core?.request) return;
    try {
      const res = await ctx.core.request("sessions.list");
      if (disposed) return;
      const items = Array.isArray(res?.items) ? res.items : Array.isArray(res) ? res : [];
      for (const item of items) {
        rememberSessionMeta(item);
      }
    } catch {
    }
  }
  function syncActiveSessionSubscription(nextId) {
    const clean = typeof nextId === "string" ? nextId.trim() : "";
    if (clean === activeSessionId && activeSessionSub) return;
    if (activeSessionSub) {
      try {
        activeSessionSub.dispose?.();
      } catch {
      }
      activeSessionSub = null;
    }
    activeSessionId = clean;
    if (clean && !disposed) {
      activeSessionSub = safeSubscribe(ctx, `session:${clean}`, handleSessionEvent);
    }
  }
  function onActiveSessionWindowEvent() {
    if (disposed) return;
    syncActiveSessionSubscription(getActiveSessionId(ctx));
  }
  async function updateEventRule(eventId, patch) {
    if (disposed || !state.config.events[eventId]) return;
    try {
      const write = persistConfig((config) => {
        const current = config.events[eventId];
        return current ? { ...config, events: { ...config.events, [eventId]: { ...current, ...patch } } } : config;
      });
      bump("rules");
      await write;
    } catch (err) {
      setNotice("error", `保存事件规则失败：${errorText(err)}`);
      bump("rules");
    }
  }
  async function saveFilterDraft() {
    if (disposed || !state.filterDraft) return;
    const minDur = Number(String(state.filterDraft.minTurnDurationSec ?? "").trim());
    const cd = Number(String(state.filterDraft.cooldownSec ?? "").trim());
    if (!Number.isFinite(minDur) || minDur < 0 || minDur > 3600) {
      state.filterFormError = "最小运行耗时阈值须在 0–3600 秒之间";
      bump("rules");
      return;
    }
    if (!Number.isFinite(cd) || cd < 0 || cd > 3600) {
      state.filterFormError = "防抖冷却时间须在 0–3600 秒之间";
      bump("rules");
      return;
    }
    state.filterFormError = "";
    const nextFilters = {
      minTurnDurationSec: Math.round(minDur),
      cooldownSec: Math.round(cd),
      dndEnabled: Boolean(state.filterDraft.dndEnabled),
      dndStart: normalizeHHMM(state.filterDraft.dndStart, "23:00"),
      dndEnd: normalizeHHMM(state.filterDraft.dndEnd, "08:00"),
      dndAllowUrgent: Boolean(state.filterDraft.dndAllowUrgent)
    };
    const hadLoaded = configLoaded;
    const draftPatch = {};
    if (!hadLoaded) {
      for (const key of FILTER_DRAFT_KEYS) {
        if (state.filterDraft[key] !== filterDraftBase[key]) {
          draftPatch[key] = nextFilters[key];
        }
      }
    }
    try {
      const write = persistConfig((config) => ({
        ...config,
        filters: hadLoaded ? { ...nextFilters } : { ...config.filters, ...draftPatch }
      }));
      await write;
      if (disposed) return;
      state.filterDraft = { ...state.config.filters };
      filterDraftBase = { ...state.config.filters };
      setNotice("ok", "过滤与静默时段规则已保存并生效。");
    } catch (err) {
      setNotice("error", `保存规则失败：${errorText(err)}`);
    }
    bump("header", "rules");
  }
  async function setMasterVolume(nextVol) {
    if (disposed) return;
    const masterVolume = clampInt(nextVol, 0, 100, 70);
    let write;
    try {
      write = persistConfig((config) => ({ ...config, audio: { ...config.audio, masterVolume } }));
    } catch {
      setNotice("error", "音量已在当前窗口生效，写入设置失败，请重试。");
      return;
    }
    bump("sounds");
    try {
      await write;
    } catch {
      setNotice("error", "音量已在当前窗口生效，写入设置失败，请重试。");
    }
  }
  function openPanel(tab = null, reveal = true) {
    if (!disposed && !configLoaded && !configLoadPromise) void loadConfig();
    if (tab && ["channels", "rules", "sounds", "logs"].includes(tab)) {
      state.activeTab = tab;
      bump("tabs");
    }
    if (reveal) {
      activePanelHandle?.open?.();
      if (typeof IntersectionObserver !== "function") void refreshVaultIfNeeded();
    }
  }
  async function init() {
    await Promise.all([loadConfig(), loadAuditLog(), refreshBlobs()]);
    if (disposed) return;
    if (!backgroundMonitoring) return;
    if (ctx?.rightPanel?.mount) {
      activePanelHandle = ctx.rightPanel.mount({
        title: "消息推送",
        render: (element) => renderSurface(element, { surface: "right-panel" })
      });
    }
    if (ctx?.entry?.add) {
      entryHandle = ctx.entry.add({
        id: "notifier-panel",
        title: "消息推送",
        icon: BELL_ICON_PATH,
        open: () => openPanel("channels")
      });
    }
    if (ctx?.commands?.register) {
      try {
        await ctx.commands.register(COMMAND_OPEN, {
          title: "打开消息推送与提示音设置",
          run: () => {
            openPanel("channels");
            return { opened: Boolean(activePanelHandle) };
          }
        });
        if (disposed) {
          await ctx.commands.unregister?.(COMMAND_OPEN);
          return;
        }
        registeredCommands.push(COMMAND_OPEN);
      } catch (err) {
        ctx.log?.("warn", `注册命令 ${COMMAND_OPEN} 失败：${errorText(err)}`);
      }
      try {
        await ctx.commands.register(COMMAND_TEST, {
          title: "发送测试推送消息",
          run: () => testAllEnabledChannels()
        });
        if (disposed) {
          await ctx.commands.unregister?.(COMMAND_TEST);
          return;
        }
        registeredCommands.push(COMMAND_TEST);
      } catch (err) {
        ctx.log?.("warn", `注册命令 ${COMMAND_TEST} 失败：${errorText(err)}`);
      }
    }
    if (disposed) return;
    syncActiveSessionSubscription(getActiveSessionId(ctx));
    globalThis.addEventListener?.("ekd:active-session", onActiveSessionWindowEvent);
    subscriptions.push(safeSubscribe(ctx, "activity", handleActivityEvent));
    subscriptions.push(safeSubscribe(ctx, "recovery", handleRecoveryEvent));
    void loadSessionsMetadata();
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    onDispose?.(controller);
    clearTimeout(noticeTimer);
    clearConfigRetry();
    vaultChannelSummaries = null;
    wipeChannelDraft(state.channelDraft);
    state.channelDraft = null;
    state.filterDraft = null;
    state.testResults.clear();
    state.blobs.items = [];
    for (const cache of [cooldownMap, turnStartedAt, seenEventKeys, sessionTitleCache, quotaBlockedSessions, recentFallbackRecoveries]) cache.clear();
    audioPlayer.dispose();
    globalThis.removeEventListener?.("ekd:active-session", onActiveSessionWindowEvent);
    for (const handle of [...subscriptions, activeSessionSub, entryHandle, activePanelHandle]) {
      try {
        handle?.dispose?.();
      } catch {
      }
    }
    for (const surface of [...surfaces]) {
      try {
        surface.cleanup();
      } catch {
      }
    }
    surfaces.clear();
    subscriptions.length = 0;
    activeSessionSub = null;
    activePanelHandle = null;
    entryHandle = null;
    activeSessionId = "";
    for (const cmd of registeredCommands.splice(0, registeredCommands.length)) {
      try {
        void ctx?.commands?.unregister?.(cmd)?.catch?.(() => {
        });
      } catch {
      }
    }
  }
  const isDisposed = () => disposed;
  const { loadAuditLog, appendAudit, clearAuditLog } = createAuditStore({ ctx, state, isDisposed, bump, errorText, setNotice });
  const channelActions = createChannelActions({ state, isDisposed, bump, refreshVaultStatus, coreRequest, persistConfig, setNotice, errorText });
  const mountSurface = createPanel(ctx, {
    state,
    bump,
    surfaces,
    channelActions,
    testSingleChannel,
    testAllEnabledChannels,
    clearAuditLog,
    refreshVaultStatus: refreshVaultIfNeeded,
    setNotice,
    setMasterVolume,
    previewSound,
    uploadAudioFile,
    deleteBlobAudio,
    stopSound: audioPlayer.stop,
    updateEventRule,
    saveFilterDraft,
    openPanel
  });
  function renderSurface(container, options) {
    if (!disposed && !configLoaded && !configLoadPromise) void loadConfig();
    return mountSurface(container, options);
  }
  const controller = {
    init,
    dispose,
    renderSurface,
    openPanel,
    testAllEnabledChannels
  };
  return controller;
}

// plugins/notifier-src/src/entry/renderer.js
var LIVE_CONTROLLER_KEY = /* @__PURE__ */ Symbol.for("kimicode-plus.notifier.liveController");
function getLiveController() {
  return globalThis[LIVE_CONTROLLER_KEY] || null;
}
function setLiveController(ctrl) {
  if (ctrl) {
    globalThis[LIVE_CONTROLLER_KEY] = ctrl;
  } else {
    delete globalThis[LIVE_CONTROLLER_KEY];
  }
}
async function activate(ctx) {
  const existing = getLiveController();
  if (existing) {
    try {
      existing.dispose();
    } catch {
    }
    setLiveController(null);
  }
  const controller = createNotifierController(ctx, { backgroundMonitoring: true, onDispose: (value) => {
    if (getLiveController() === value) setLiveController(null);
  } });
  setLiveController(controller);
  ctx?.onDispose?.(() => controller.dispose());
  await controller.init();
  return {
    status: "active",
    dispose: () => controller.dispose()
  };
}
async function renderSettings(ctx, element) {
  const current = getLiveController();
  if (current) {
    return current.renderSurface(element, { surface: "settings" });
  }
  const standalone = createNotifierController(ctx, { backgroundMonitoring: false });
  let disposed = false;
  ctx?.onDispose?.(() => {
    disposed = true;
    standalone.dispose();
  });
  await standalone.init();
  if (disposed) return () => {
  };
  const unmount = standalone.renderSurface(element, { surface: "settings" });
  return () => {
    try {
      unmount();
    } catch {
    }
    standalone.dispose();
  };
}
export {
  AUDIT_LIMIT,
  BARK_LEVELS,
  BELL_ICON_PATH,
  BUILTIN_SOUNDS,
  CHANNEL_TYPES,
  COMMAND_OPEN,
  COMMAND_TEST,
  DEFAULT_BLOB_QUOTA_BYTES,
  EVENT_TYPES,
  MAX_BLOB_FILE_BYTES,
  PLUGIN_ID,
  activate,
  base64ToBytes,
  buildMinimalApprovalNotification,
  buildRecoveryEventKey,
  buildRequestErrorKey,
  buildTurnEventKey,
  bytesToBase64,
  createDefaultConfig,
  describeChannelTarget,
  displayBlobName,
  evaluateFilterDecision,
  eventStreamIdentityOf,
  formatBytes,
  formatDateTime,
  formatDurationSec,
  isWithinDndWindow,
  normalizeChannel,
  normalizeConfig,
  renderSettings,
  resolveAudioMime,
  sanitizeBlobFileName,
  sanitizeErrorText,
  sanitizeSessionLabel,
  stableEventTimestampMs,
  stripChannelSecrets,
  validateChannelDraft,
  validateHttpsUrl,
  validateTelegramToken
};

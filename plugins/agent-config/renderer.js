/* 由 plugins/agent-config-src/build/bundle.mjs 生成 */

// plugins/agent-config-src/src/model/ids.js
var PLUGIN_ID = "kimicode-plus.agent-config";
var OPEN_COMMAND_ID = "kimicode-plus.agent-config.open";

// plugins/build/shared/dom.js
function createNode(doc, tag, className, text) {
  const node = doc.createElement(tag);
  node.className = className;
  if (text !== void 0) node.textContent = text;
  return node;
}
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

// plugins/agent-config-src/src/styles/settings.css
var settings_default = '.ekdp-ac-page {\n  container-type: inline-size; color: var(--ekdp-text); font-family: var(--ekdp-font-ui);\n  font-size: var(--ekdp-text-sm); line-height: 1.5; display: flex; flex-direction: column;\n  gap: var(--ekdp-space-4); width: 100%; box-sizing: border-box;\n}\n.ekdp-ac-page *, .ekdp-ac-page *::before, .ekdp-ac-page *::after { box-sizing: border-box; }\n.ekdp-ac-page-header {\n  display: flex; align-items: flex-start; gap: var(--ekdp-space-3); padding-bottom: var(--ekdp-space-3);\n  border-bottom: 1px solid var(--ekdp-line);\n}\n.ekdp-ac-page-heading { gap: 4px; min-width: 0; flex: 1 1 240px; }\n.ekdp-ac-page-title { margin: 0; font-size: 16px; font-weight: 600; color: var(--ekdp-text); }\n.ekdp-ac-page-subtitle { margin: 0; font-size: var(--ekdp-text-xs); line-height: 1.5; color: var(--ekdp-text-secondary); }\n.ekdp-ac-page-actions { display: inline-flex; align-items: center; gap: var(--ekdp-space-2); }\n.ekdp-ac-divider { height: 1px; background: var(--ekdp-line); border: 0; margin: var(--ekdp-space-1) 0; }\n.ekdp-ac-root {\n  container-type: inline-size; color: var(--ekdp-text); font-family: var(--ekdp-font-ui);\n  font-size: var(--ekdp-text-sm); line-height: 1.5; display: flex; flex-direction: column;\n  gap: var(--ekdp-space-3); width: 100%; box-sizing: border-box; outline: none;\n}\n.ekdp-ac-root *, .ekdp-ac-root *::before, .ekdp-ac-root *::after { box-sizing: border-box; }\n.ekdp-ac-section-head {\n  display: flex; align-items: center; justify-content: space-between; gap: var(--ekdp-space-2); flex-wrap: wrap;\n}\n.ekdp-ac-section-title { margin: 0; font-size: var(--ekdp-text-md); font-weight: 600; color: var(--ekdp-text); }\n.ekdp-ac-card { width: 100%; }\n.ekdp-ac-card .ekdp-kit-card-body { display: flex; flex-direction: column; gap: var(--ekdp-space-3); }\n.ekdp-ac-card .ekdp-kit-card-foot { justify-content: space-between; flex-wrap: wrap; }\n.ekdp-ac-card-head { gap: var(--ekdp-space-2); }\n.ekdp-ac-card-title-group { display: inline-flex; align-items: center; gap: var(--ekdp-space-2); min-width: 0; }\n.ekdp-ac-card-title { margin: 0; font-size: var(--ekdp-text-md); font-weight: 600; color: var(--ekdp-text); }\n.ekdp-ac-purpose { margin: 0; font-size: var(--ekdp-text-xs); line-height: 1.5; color: var(--ekdp-text-secondary); }\n.ekdp-ac-toolbar { gap: var(--ekdp-space-2); }\n.ekdp-ac-toolbar-label { font-size: var(--ekdp-text-xs); font-weight: 500; color: var(--ekdp-text-secondary); }\n.ekdp-ac-toolbar-actions { display: inline-flex; align-items: center; gap: var(--ekdp-space-1); }\n.ekdp-ac-pool-list { gap: 6px; }\n.ekdp-ac-pool-card {\n  position: relative; display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 10px;\n  align-items: center; padding: 8px 10px; border: 1px solid var(--ekdp-line);\n  border-radius: var(--ekdp-radius-md); background: var(--ekdp-bg-secondary);\n  transition: border-color 120ms ease, background-color 120ms ease, opacity 120ms ease, box-shadow 120ms ease;\n}\n.ekdp-ac-pool-card:hover { border-color: var(--ekdp-border); }\n.ekdp-ac-pool-card:focus-visible { outline: none; box-shadow: 0 0 0 2px color-mix(in srgb, var(--ekdp-accent) 45%, transparent); }\n.ekdp-ac-pool-card.is-default { border-color: color-mix(in srgb, var(--ekdp-accent) 38%, var(--ekdp-line)); }\n.ekdp-ac-pool-card.is-dragging { opacity: 0.45; border-style: dashed; border-color: var(--ekdp-accent); }\n.ekdp-ac-pool-card.is-drop-before {\n  border-color: var(--ekdp-accent);\n  background: color-mix(in srgb, var(--ekdp-accent) 10%, var(--ekdp-bg-secondary));\n  box-shadow: 0 -2px 0 0 var(--ekdp-accent);\n}\n.ekdp-ac-pool-card.is-drop-after {\n  border-color: var(--ekdp-accent);\n  background: color-mix(in srgb, var(--ekdp-accent) 10%, var(--ekdp-bg-secondary));\n  box-shadow: 0 2px 0 0 var(--ekdp-accent);\n}\n.ekdp-ac-pool-handle { display: inline-flex; align-items: center; gap: 6px; flex: none; }\n.ekdp-ac-grip {\n  display: inline-grid; place-items: center; width: 18px; height: 24px; color: var(--ekdp-text-muted);\n  cursor: grab; user-select: none;\n}\n.ekdp-ac-pool-card:hover .ekdp-ac-grip { color: var(--ekdp-text-secondary); }\n.ekdp-ac-grip:active { cursor: grabbing; color: var(--ekdp-text); }\n.ekdp-ac-rank {\n  display: inline-grid; place-items: center; min-width: 22px; height: 22px; padding: 0 6px;\n  border: 1px solid var(--ekdp-line); border-radius: var(--ekdp-radius-sm); background: var(--ekdp-surface);\n  color: var(--ekdp-text); font-family: var(--ekdp-font-mono); font-size: 11px; font-weight: 600;\n  font-variant-numeric: tabular-nums;\n}\n.ekdp-ac-pool-card:first-child .ekdp-ac-rank {\n  border-color: color-mix(in srgb, var(--ekdp-accent) 45%, transparent);\n  background: color-mix(in srgb, var(--ekdp-accent) 14%, transparent); color: var(--ekdp-accent);\n}\n.ekdp-ac-pool-fields {\n  display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); gap: 8px; min-width: 0;\n  align-items: center;\n}\n.ekdp-ac-pool-model, .ekdp-ac-pool-desc { min-width: 0; width: 100%; }\n.ekdp-ac-pool-model .ekdp-kit-select { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.ekdp-ac-pool-actions { display: inline-flex; align-items: center; gap: 4px; flex: none; }\n.ekdp-ac-default-btn { min-width: 58px; }\n.ekdp-ac-icon-btn {\n  display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; padding: 0;\n  border: 1px solid transparent; border-radius: var(--ekdp-radius-sm); background: transparent;\n  color: var(--ekdp-text-secondary); cursor: pointer;\n  transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;\n}\n.ekdp-ac-icon-btn:hover:not(:disabled) { background: var(--ekdp-hover); color: var(--ekdp-text); }\n.ekdp-ac-icon-btn:focus-visible { outline: none; box-shadow: 0 0 0 2px color-mix(in srgb, var(--ekdp-accent) 45%, transparent); }\n.ekdp-ac-icon-btn:disabled { opacity: 0.35; cursor: not-allowed; }\n.ekdp-ac-icon-btn.is-danger:hover:not(:disabled) {\n  background: color-mix(in srgb, var(--ekdp-danger) 14%, transparent); color: var(--ekdp-danger);\n}\n.ekdp-ac-number-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--ekdp-space-3); }\n.ekdp-ac-number-row { gap: var(--ekdp-space-2); }\n.ekdp-ac-number-input-wrap { display: inline-flex; align-items: center; gap: 6px; }\n.ekdp-ac-number-input { width: 108px !important; font-family: var(--ekdp-font-mono); font-variant-numeric: tabular-nums; }\n.ekdp-ac-unit { font-size: var(--ekdp-text-xs); color: var(--ekdp-text-secondary); white-space: nowrap; }\n.ekdp-ac-rule-head {\n  display: grid; grid-template-columns: 92px minmax(0, 1.3fr) 96px minmax(0, 1fr) 112px; gap: 8px;\n  padding: 0 0 6px; border-bottom: 1px solid var(--ekdp-line); font-size: 11px; font-weight: 500;\n  color: var(--ekdp-text-muted);\n}\n.ekdp-ac-rule-row {\n  display: grid; grid-template-columns: 92px minmax(0, 1.3fr) 96px minmax(0, 1fr) 112px;\n  grid-template-areas: "decision pattern scope reason remove"; gap: 8px; align-items: center; padding: 8px 0;\n  border-bottom: 1px solid var(--ekdp-line);\n}\n.ekdp-ac-rule-row:last-child { border-bottom: 0; }\n.ekdp-ac-rule-decision { grid-area: decision; }\n.ekdp-ac-rule-pattern { grid-area: pattern; }\n.ekdp-ac-rule-pattern .ekdp-kit-input { font-family: var(--ekdp-font-mono); }\n.ekdp-ac-rule-scope { grid-area: scope; }\n.ekdp-ac-rule-reason { grid-area: reason; }\n.ekdp-ac-rule-remove { grid-area: remove; justify-self: end; }\n.ekdp-ac-rule-meta { grid-column: 1 / -1; gap: var(--ekdp-space-2); }\n.ekdp-ac-rule-extra { font-size: 11px; color: var(--ekdp-text-muted); }\n.ekdp-ac-hint { margin: 0; font-size: var(--ekdp-text-xs); line-height: 1.5; color: var(--ekdp-text-muted); }\n.ekdp-ac-inline-link {\n  display: inline; padding: 0; border: 0; background: none; color: var(--ekdp-accent); font: inherit;\n  text-decoration: underline; text-underline-offset: 2px; cursor: pointer;\n}\n.ekdp-ac-inline-link:hover { opacity: 0.85; }\n.ekdp-ac-issue {\n  margin: 0; padding: 6px 9px; border-radius: var(--ekdp-radius-sm);\n  background: color-mix(in srgb, var(--ekdp-danger) 12%, transparent); color: var(--ekdp-danger);\n  font-size: var(--ekdp-text-xs); line-height: 1.45; width: 100%;\n}\n.ekdp-ac-banner {\n  display: flex; align-items: flex-start; justify-content: space-between; gap: var(--ekdp-space-2);\n  padding: 8px 10px; border: 1px solid var(--ekdp-line); border-radius: var(--ekdp-radius-md);\n  font-size: var(--ekdp-text-xs); line-height: 1.45;\n}\n.ekdp-ac-banner-copy { gap: 2px; min-width: 0; flex: 1 1 auto; }\n.ekdp-ac-banner-title { font-weight: 600; }\n.ekdp-ac-banner-actions { display: inline-flex; align-items: center; gap: 6px; flex: none; }\n.ekdp-ac-banner.is-error {\n  border-color: color-mix(in srgb, var(--ekdp-danger) 38%, transparent);\n  background: color-mix(in srgb, var(--ekdp-danger) 10%, transparent); color: var(--ekdp-danger);\n}\n.ekdp-ac-banner.is-warning {\n  border-color: color-mix(in srgb, var(--ekdp-warning) 42%, transparent);\n  background: color-mix(in srgb, var(--ekdp-warning) 11%, transparent); color: var(--ekdp-warning);\n}\n.ekdp-ac-banner.is-success {\n  border-color: color-mix(in srgb, var(--ekdp-success) 38%, transparent);\n  background: color-mix(in srgb, var(--ekdp-success) 10%, transparent); color: var(--ekdp-success);\n}\n.ekdp-ac-foot-bar { width: 100%; gap: var(--ekdp-space-2); }\n.ekdp-ac-foot-left { display: inline-flex; align-items: center; gap: var(--ekdp-space-2); }\n.ekdp-ac-foot-right { display: inline-flex; align-items: center; gap: var(--ekdp-space-2); }\n.ekdp-ac-status { font-size: var(--ekdp-text-xs); color: var(--ekdp-text-secondary); }\n.ekdp-ac-status.is-success { color: var(--ekdp-success); }\n.ekdp-ac-status.is-warning { color: var(--ekdp-warning); }\n.ekdp-ac-status.is-error { color: var(--ekdp-danger); }\n.ekdp-ac-empty-box .ekdp-kit-empty { padding: var(--ekdp-space-4) var(--ekdp-space-3); }\n.ekdp-ac-empty-box .ekdp-kit-empty-title { font-size: var(--ekdp-text-sm); }\n.ekdp-ac-invalid-input { border-color: var(--ekdp-danger) !important; }\n@container (max-width: 560px) {\n  .ekdp-ac-number-grid { grid-template-columns: minmax(0, 1fr); }\n  .ekdp-ac-pool-card { grid-template-columns: auto minmax(0, 1fr); align-items: start; }\n  .ekdp-ac-pool-fields { grid-template-columns: minmax(0, 1fr); gap: 6px; }\n  .ekdp-ac-pool-actions { grid-column: 1 / -1; justify-content: flex-end; padding-top: 2px; }\n  .ekdp-ac-rule-head { display: none; }\n  .ekdp-ac-rule-row {\n    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);\n    grid-template-areas: "decision scope"\n      "pattern pattern"\n      "reason remove";\n  }\n}\n@media (prefers-reduced-motion: reduce) {\n  .ekdp-ac-pool-card, .ekdp-ac-icon-btn { transition: none !important; }\n}\n\n:where(.ekdp-ac-root) [hidden] { display: none !important; }\n:where(.ekdp-ac-root) .ekdp-ac-rule-controls { grid-area: remove; display: flex; gap: 3px; align-items: center; justify-content: flex-end; flex-wrap: wrap; }\n:where(.ekdp-ac-root) .ekdp-ac-rule-row.is-rule-match { outline: 1px solid var(--ekdp-accent); outline-offset: 2px; }\n:where(.ekdp-ac-root) .ekdp-ac-comparison { max-width: 100%; min-width: 0; }\n:where(.ekdp-ac-root) .ekdp-ac-comparison pre { margin: 4px 0 8px; max-height: 12rem; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; }\n';

// plugins/agent-config-src/src/ui/shared.js
var STYLE_ATTR = "data-ekdp-ac-styles";
var STYLE_SCOPE = "renderer";
var READBACK_MISMATCH_MESSAGE = "官方核心读回的值与刚提交的不一致，可能被当前版本忽略。请核对后再修改其他项。";
var TIMING = {
  derive: {
    label: "下次派生",
    tone: "info",
    note: "已有的子代理保持旧值，新派生的子代理使用新配置。"
  },
  turn: {
    label: "下一轮",
    tone: "neutral",
    note: "当前回合继续使用旧上限，下一轮开始生效。"
  },
  now: {
    label: "即时生效",
    tone: "success",
    note: "保存后下一次权限判定立即使用新配置，运行中的会话也适用。"
  }
};
var DECISIONS = [
  { value: "allow", label: "允许" },
  { value: "ask", label: "询问" },
  { value: "deny", label: "拒绝" }
];
var SCOPES = [
  { value: "user", label: "用户级" },
  { value: "project", label: "项目级" }
];
var styleRefsByRoot = globalThis[/* @__PURE__ */ Symbol.for(`${PLUGIN_ID}.styles`)] ??= /* @__PURE__ */ new WeakMap();
var rowSeq = 0;
var panelSeq = 0;
function nextRowId(prefix) {
  rowSeq += 1;
  return `${prefix}-${rowSeq}`;
}
function nextPanelId(settings) {
  panelSeq += 1;
  return `${settings ? "settings" : "slot"}-${panelSeq}`;
}
function acquireStyles(target) {
  const doc = target.ownerDocument || document;
  const rootNode = target.getRootNode();
  const ShadowRootType = doc.defaultView?.ShadowRoot ?? globalThis.ShadowRoot;
  const root = ShadowRootType && rootNode instanceof ShadowRootType ? rootNode : doc.head;
  if (!root) return () => {
  };
  let entry = styleRefsByRoot.get(root);
  if (!entry) {
    const styleEl = doc.createElement("style");
    styleEl.setAttribute(STYLE_ATTR, STYLE_SCOPE);
    styleEl.textContent = settings_default;
    root.append(styleEl);
    entry = { el: styleEl, count: 0 };
    styleRefsByRoot.set(root, entry);
  }
  entry.count += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--entry.count === 0) {
      entry.el.remove();
      styleRefsByRoot.delete(root);
    }
  };
}
function setButtonDisabled(button, disabled) {
  if (!button) return;
  const flag = Boolean(disabled);
  button.disabled = flag;
  if (flag) button.setAttribute("disabled", "");
  else button.removeAttribute("disabled");
}
function createSvgIcon(doc, kind) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = doc.createElementNS(ns, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  if (kind === "grip") {
    svg.setAttribute("width", "14");
    svg.setAttribute("height", "14");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("fill", "currentColor");
    const points = [
      [5.5, 3.5],
      [10.5, 3.5],
      [5.5, 8],
      [10.5, 8],
      [5.5, 12.5],
      [10.5, 12.5]
    ];
    for (const [cx, cy] of points) {
      const c = doc.createElementNS(ns, "circle");
      c.setAttribute("cx", String(cx));
      c.setAttribute("cy", String(cy));
      c.setAttribute("r", "1.15");
      svg.append(c);
    }
    return svg;
  }
  svg.setAttribute("width", "13");
  svg.setAttribute("height", "13");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.6");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  const path = doc.createElementNS(ns, "path");
  if (kind === "up") {
    path.setAttribute("d", "M3.5 10L8 5.5L12.5 10");
  } else if (kind === "down") {
    path.setAttribute("d", "M3.5 6L8 10.5L12.5 6");
  } else if (kind === "trash") {
    path.setAttribute("d", "M2.5 4.25H13.5M5.5 4.25V2.75H10.5V4.25M4.5 4.25L5.2 13.25H10.8L11.5 4.25");
  }
  svg.append(path);
  return svg;
}
function buildBanner(doc, kit, disposerBag, { tone, title, message, actionLabel, onAction, actions: choices }) {
  const box = doc.createElement("div");
  box.className = `ekdp-ac-banner is-${tone}`;
  box.setAttribute("role", tone === "error" || tone === "warning" ? "alert" : "status");
  const copy = createNode(doc, "div", "ekdp-ac-banner-copy ekdp-p-col");
  if (title) {
    const titleEl = createNode(doc, "div", "ekdp-ac-banner-title", title);
    copy.append(titleEl);
  }
  if (message) {
    const msgEl = doc.createElement("div");
    msgEl.textContent = message;
    copy.append(msgEl);
  }
  box.append(copy);
  if (choices?.length || actionLabel && typeof onAction === "function") {
    const actions = createNode(doc, "div", "ekdp-ac-banner-actions");
    for (const choice of choices ?? [{ label: actionLabel, run: onAction }]) {
      const btn = kit.createButton({
        label: choice.label,
        variant: "secondary",
        size: "sm",
        onClick: () => void choice.run(box)
      });
      disposerBag.push(() => btn.dispose?.());
      actions.append(btn);
    }
    box.append(actions);
  }
  return box;
}
function disposeAllIn(bag) {
  for (const fn of bag.splice(0, bag.length)) {
    try {
      fn();
    } catch {
    }
  }
}
function renderSectionHeader(doc, kit, options, state, refreshAll, disposers) {
  const header = createNode(doc, "div", "ekdp-ac-section-head ekdp-p-row ekdp-p-between ekdp-p-wrap");
  const copy = doc.createElement("div");
  const title = createNode(doc, "h3", "ekdp-ac-section-title ekdp-p-title", options.sectionHeading);
  copy.append(title);
  if (options.description) {
    const description = createNode(doc, "p", "ekdp-ac-purpose", options.description);
    copy.append(description);
  }
  const button = kit.createButton({
    label: options.refreshLabel || "刷新配置",
    variant: "ghost",
    size: "sm",
    disabled: Boolean(state.saving) || state.refreshing || state.loading,
    onClick: () => void refreshAll()
  });
  disposers.push(() => button.dispose?.());
  header.append(copy, button);
  return header;
}

// plugins/build/shared/timeout.js
var MIN_TIMEOUT_MS = 1e3;
var MAX_TIMEOUT_MS = 72e5;
var timeoutRange = "1–7200 秒（1000–7200000 毫秒，精确到 1 毫秒）";
function parseTimeout(raw, defaultUnit = "s") {
  const text = String(raw ?? "").trim();
  if (!text) return { value: null, error: null };
  const match = /^(\d+(?:\.\d+)?)\s*(ms|s|min)?$/i.exec(text);
  const unit = match?.[2]?.toLowerCase() ?? defaultUnit;
  const digits = unit === "ms" ? 0 : 3;
  const [whole = "", fraction = ""] = (match?.[1] ?? "").split(".");
  const precision = fraction.replace(/0+$/, "").length;
  const factor = { ms: 1, s: 1e3, min: 6e4 }[unit];
  const value = Math.round(Number(match?.[1]) * factor);
  if (!match || !whole || precision > digits || value < MIN_TIMEOUT_MS || value > MAX_TIMEOUT_MS) {
    return { value: null, error: `请输入 ${timeoutRange}，例如 1.5s 或 1501ms。` };
  }
  return { value, error: null };
}
function readTimeoutMs(pool) {
  if (!pool || pool.clearTimeout === true) return 0;
  const direct = pool.timeoutMs ?? pool.timeout_ms;
  if (direct != null && direct !== "") {
    const value2 = Number(direct);
    return Number.isSafeInteger(value2) && value2 > 0 ? value2 : 0;
  }
  const legacy = pool.timeoutSeconds == null ? Number(pool.timeoutMinutes) * 60 : Number(pool.timeoutSeconds);
  const value = Math.round(legacy * 1e3);
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}
function timeoutSecondsText(ms) {
  return ms > 0 ? String(ms / 1e3) : "";
}
function formatTimeout(ms, empty = "未设置") {
  return ms > 0 ? `${timeoutSecondsText(ms)} 秒` : empty;
}

// plugins/agent-config-src/src/services/agents.js
function errorMessage(cause) {
  if (!cause) return "未知错误";
  if (typeof cause === "string") return cause;
  if (typeof cause.message === "string" && cause.message.trim()) return cause.message.trim();
  return String(cause);
}
function isConflictError(cause) {
  if (!cause || typeof cause !== "object") {
    return typeof cause === "string" && (/\b409\b/.test(cause) || /AGENT_CONFIG_CONFLICT|冲突|版本.*不一致|已更新|revision/i.test(cause));
  }
  if (cause.status === 409) return true;
  if (typeof cause.code === "string" && /AGENT_CONFIG_CONFLICT|CONFLICT|REVISION|STALE/i.test(cause.code)) return true;
  if (typeof cause.message === "string") {
    if (/\b409\b/.test(cause.message) || /AGENT_CONFIG_CONFLICT|冲突|版本.*不一致|已被其他操作更新|revision/i.test(cause.message)) {
      return true;
    }
  }
  if (cause.cause && cause.cause !== cause) {
    return isConflictError(cause.cause);
  }
  return false;
}
var NORMALIZED_POOL = /* @__PURE__ */ Symbol("normalizedPool");
var NORMALIZED_RULES = /* @__PURE__ */ Symbol("normalizedRules");
function clonePlainValue(value) {
  if (Array.isArray(value)) return value.map(clonePlainValue);
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = clonePlainValue(v);
    return out;
  }
  return value;
}
function cloneRuleRow(rule) {
  return {
    ...rule,
    rest: clonePlainValue(rule?.rest && typeof rule.rest === "object" && !Array.isArray(rule.rest) ? rule.rest : {})
  };
}
function normalizePoolResponse(raw) {
  if (raw && typeof raw === "object" && raw[NORMALIZED_POOL] === true) {
    const result2 = {
      revision: raw.revision,
      entries: Array.isArray(raw.entries) ? raw.entries.map((item) => ({ ...item })) : [],
      defaultModel: raw.defaultModel,
      timeoutText: raw.timeoutText,
      stepsText: raw.stepsText,
      readbackMatched: raw.readbackMatched
    };
    Object.defineProperty(result2, NORMALIZED_POOL, { value: true });
    return result2;
  }
  const data = raw && typeof raw === "object" ? raw : {};
  const entries = [];
  if (Array.isArray(data.entries)) {
    for (const item of data.entries) {
      if (!item || typeof item !== "object") continue;
      const key = typeof item.key === "string" ? item.key.trim() : "";
      const desc = typeof item.desc === "string" ? item.desc : typeof item.description === "string" ? item.description : "";
      if (key || desc) {
        entries.push({ id: nextRowId("pool"), key, desc });
      }
    }
  }
  const timeoutMs = readTimeoutMs(data);
  const stepsNum = Number(data.maxStepsPerTurn);
  const result = {
    revision: typeof data.revision === "string" ? data.revision : data.revision != null ? String(data.revision) : "",
    entries,
    defaultModel: typeof data.defaultModel === "string" ? data.defaultModel.trim() : "",
    timeoutText: timeoutSecondsText(timeoutMs),
    stepsText: Number.isFinite(stepsNum) && stepsNum > 0 ? String(Math.round(stepsNum)) : "",
    readbackMatched: data.readbackMatched !== false
  };
  Object.defineProperty(result, NORMALIZED_POOL, { value: true });
  return result;
}
function normalizeRulesResponse(raw) {
  if (raw && typeof raw === "object" && raw[NORMALIZED_RULES] === true) {
    const result2 = {
      revision: raw.revision,
      rules: Array.isArray(raw.rules) ? raw.rules.map(cloneRuleRow) : [],
      dangerousCommandGuard: raw.dangerousCommandGuard,
      readbackMatched: raw.readbackMatched
    };
    Object.defineProperty(result2, NORMALIZED_RULES, { value: true });
    return result2;
  }
  const data = raw && typeof raw === "object" ? raw : {};
  const rules = [];
  if (Array.isArray(data.rules)) {
    for (const item of data.rules) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const rest = clonePlainValue(item);
      delete rest.decision;
      delete rest.scope;
      delete rest.pattern;
      delete rest.reason;
      rules.push({
        id: nextRowId("rule"),
        decision: typeof item.decision === "string" && item.decision ? item.decision : "ask",
        scope: typeof item.scope === "string" && item.scope ? item.scope : "user",
        pattern: typeof item.pattern === "string" ? item.pattern : "",
        reason: typeof item.reason === "string" ? item.reason : "",
        rest
      });
    }
  }
  const result = {
    revision: typeof data.revision === "string" ? data.revision : data.revision != null ? String(data.revision) : "",
    rules,
    dangerousCommandGuard: Boolean(data.dangerousCommandGuard),
    readbackMatched: data.readbackMatched !== false
  };
  Object.defineProperty(result, NORMALIZED_RULES, { value: true });
  return result;
}
function readModels(ctx, options) {
  return typeof ctx.models?.list === "function" ? ctx.models.list(void 0, options) : ctx.core.request("models.list", void 0, options);
}

// plugins/build/shared/models.js
var CAPABILITY_LABELS = {
  image_in: "图片",
  video_in: "视频",
  tool_use: "工具",
  thinking: "思考",
  always_thinking: "始终思考"
};
function normalizeModelOptions(payload) {
  const items = Array.isArray(payload) ? payload : payload && typeof payload === "object" && Array.isArray(payload.items) ? payload.items : [];
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const full = String(raw.model || raw.id || "").trim();
    if (!full) continue;
    const declared = String(raw.provider || "").trim();
    const slashIdx = full.indexOf("/");
    const splitProvider = slashIdx > 0 && slashIdx < full.length - 1 ? full.slice(0, slashIdx).trim() : "";
    const splitModel = slashIdx > 0 && slashIdx < full.length - 1 ? full.slice(slashIdx + 1) : full;
    const provider = declared || splitProvider;
    const model = declared ? full.startsWith(`${declared}/`) ? full.slice(declared.length + 1).trim() : full : splitModel.trim();
    if (!model) continue;
    const key = provider ? `${provider}/${model}` : model;
    if (seen.has(key)) continue;
    seen.add(key);
    const displayName = String(raw.displayName || raw.display_name || raw.name || key).trim() || key;
    const rawCaps = Array.isArray(raw.capabilities) ? raw.capabilities : [];
    const capLabels = [];
    for (const cap of rawCaps) {
      if (typeof cap !== "string" || !cap) continue;
      const mapped = CAPABILITY_LABELS[cap] || cap;
      if (!capLabels.includes(mapped)) capLabels.push(mapped);
    }
    const labelParts = [displayName];
    if (provider) labelParts.push(provider);
    if (capLabels.length > 0) labelParts.push(capLabels.join(" · "));
    out.push({
      key,
      provider,
      model,
      displayName,
      label: labelParts.join(" · ")
    });
  }
  out.sort((a, b) => a.displayName.localeCompare(b.displayName, "zh-Hans-CN"));
  return out;
}
function resolveEffectiveDefaultModel(entries, preferredDefault) {
  const keys = entries.map((item) => item.key.trim()).filter(Boolean);
  if (keys.length === 0) return "";
  const trimmedDefault = String(preferredDefault ?? "").trim();
  if (trimmedDefault && keys.includes(trimmedDefault)) return trimmedDefault;
  return keys[0];
}

// plugins/agent-config-src/src/state/pool.js
function parseIntInRange(text, min, max) {
  const trimmed = String(text ?? "").trim();
  if (!/^-?\d+$/.test(trimmed)) return null;
  const num = Number(trimmed);
  if (!Number.isInteger(num) || num < min || num > max) return null;
  return num;
}
function validateNumberInput(savedValue, text, min, max, unit) {
  const trimmed = String(text ?? "").trim();
  if (savedValue === "" && trimmed === "") return null;
  if (trimmed === "") return `不能留空，请填写 ${min}–${max} 之间的整数（单位：${unit}）。`;
  if (parseIntInRange(trimmed, min, max) === null) {
    return `请填写 ${min}–${max} 之间的整数（单位：${unit}）。`;
  }
  return null;
}
function validatePoolEntries(entries) {
  const keys = entries.map((item) => item.key.trim()).filter(Boolean);
  if (keys.length !== entries.length) return "每一行都要选择模型，或移除空行。";
  if (new Set(keys).size !== keys.length) return "同一个模型只能出现一次。";
  return null;
}
function reorderList(entries, sourceId, targetId, position) {
  const fromIndex = entries.findIndex((item) => item.id === sourceId);
  const toIndex = entries.findIndex((item) => item.id === targetId);
  if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) return entries;
  const next = entries.slice();
  const [moved] = next.splice(fromIndex, 1);
  if (!moved) return entries;
  const rawTarget = position === "after" ? toIndex + 1 : toIndex;
  const insertIndex = fromIndex < rawTarget ? rawTarget - 1 : rawTarget;
  next.splice(Math.max(0, Math.min(next.length, insertIndex)), 0, moved);
  return next;
}

// plugins/agent-config-src/src/state/sync.js
var listeners = /* @__PURE__ */ new Set();
var localEvents = /* @__PURE__ */ new WeakSet();
var moduleOriginId = `ac-${globalThis.crypto?.randomUUID?.() ?? `${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`}`;
var channelName = "kimicode-plus.config-refresh";
var hostChange = "ekd:official-config-changed";
var pluginChange = "ekdp-ac:state-changed";
function notifyChange(scope, sourceId) {
  for (const listener of listeners) listener(scope, sourceId);
  if (typeof window === "undefined") return;
  if (typeof window.CustomEvent === "function") {
    const event = new window.CustomEvent(pluginChange, { detail: { scope, sourceId } });
    localEvents.add(event);
    window.dispatchEvent(event);
  }
  if (typeof window.BroadcastChannel !== "function") return;
  const channel = new window.BroadcastChannel(channelName);
  channel.postMessage({ scope, sourceId, originId: moduleOriginId });
  channel.close();
}
function subscribeToChanges(scope, sourceId, callback) {
  const notify = (changedScope, source) => {
    if (source !== sourceId && (!changedScope || changedScope === scope)) callback();
  };
  listeners.add(notify);
  const host = typeof window === "undefined" ? null : window;
  const refresh = (event) => notify(event.detail?.scope, event.detail?.sourceId);
  const refreshPlugin = (event) => {
    if (!localEvents.has(event)) notify(event.detail?.scope, event.detail?.sourceId);
  };
  host?.addEventListener(hostChange, refresh);
  host?.addEventListener(pluginChange, refreshPlugin);
  const channel = typeof host?.BroadcastChannel === "function" ? new host.BroadcastChannel(channelName) : null;
  if (channel) {
    channel.onmessage = (event) => {
      if (event.data?.originId === moduleOriginId) return;
      notify(event.data?.scope);
    };
  }
  return () => {
    listeners.delete(notify);
    host?.removeEventListener(hostChange, refresh);
    host?.removeEventListener(pluginChange, refreshPlugin);
    channel?.close();
  };
}
function createRefresh() {
  let current;
  function invalidate() {
    const previous = current;
    current = void 0;
    previous?.abort();
  }
  return {
    invalidate,
    start() {
      invalidate();
      const request = new AbortController();
      current = request;
      return { signal: request.signal, isCurrent: () => current === request };
    }
  };
}
function conflictBanner({ refresh, latest, draft, retry, canRetry }) {
  return {
    tone: "error",
    title: "版本冲突",
    message: "另一处已修改配置。你的草稿仍在，可先查看差异，再选择怎样继续。",
    actions: [
      { label: "对比差异", run: async (box) => {
        const snapshot = await latest();
        if (!box.isConnected || !snapshot) return;
        const comparison = box.ownerDocument.createElement("div");
        for (const [title, value] of [["最新配置", snapshot.value], ["你的草稿", draft()]]) {
          const heading = box.ownerDocument.createElement("strong");
          const text = box.ownerDocument.createElement("pre");
          heading.textContent = title;
          text.textContent = JSON.stringify(value, null, 2);
          comparison.append(heading, text);
        }
        box.querySelector(".ekdp-ac-comparison")?.remove();
        comparison.className = "ekdp-ac-comparison";
        box.append(comparison);
        if (canRetry && !canRetry()) return;
        const confirm = box.ownerDocument.createElement("button");
        confirm.type = "button";
        confirm.className = "ekdp-p-btn";
        confirm.textContent = "强制确认：用我的草稿覆盖此版本";
        confirm.addEventListener("click", () => void retry(snapshot.revision));
        comparison.append(confirm);
      } },
      { label: "重新加载最新配置", run: refresh }
    ]
  };
}

// plugins/agent-config-src/src/ui/pool-section.js
var STEPS_MIN = 1;
var STEPS_MAX = 5e3;
function mountSubagentSection(ctx, hostEl, options = {}) {
  const doc = hostEl.ownerDocument || document;
  const kit = ctx.ui.kit;
  const panelId = nextPanelId(options.settings);
  const releaseStyles = acquireStyles(hostEl);
  const mountDisposers = [];
  let disposed = false;
  const root = createNode(doc, options.settings ? "section" : "div", "ekdp-ac-root ekdp-p-root");
  root.dataset.ekdpAcSection = options.settings ? "settings-subagent" : "agent-subagent";
  const stopTheme = observeTheme(ctx, root);
  mountDisposers.push(stopTheme);
  const state = {
    loading: true,
    loaded: false,
    loadError: null,
    remote: null,
    baseRevision: {},
    refreshing: false,
    entries: [],
    serverEntryCount: 0,
    defaultModel: "",
    poolDirty: false,
    timeoutSaved: "",
    timeoutText: "",
    timeoutDirty: false,
    stepsSaved: "",
    stepsText: "",
    stepsDirty: false,
    modelOptions: [],
    modelKeys: /* @__PURE__ */ new Set(),
    selectOptions: [{ value: "", label: "选择模型" }],
    modelOptionsError: null,
    saving: null,
    banner: null,
    poolNotice: null,
    timeoutNotice: null,
    stepsNotice: null,
    draggingId: null,
    dropTarget: null,
    pendingFocusEntryId: null
  };
  let contentDisposers = [];
  const reads = createRefresh();
  const busyChanged = () => options.onBusyChange?.(Boolean(state.saving || state.refreshing));
  const beginSave = (key) => {
    reads.invalidate();
    state.refreshing = false;
    state.saving = key;
    busyChanged();
  };
  const hasDraft = () => state.poolDirty || state.timeoutDirty || state.stepsDirty;
  function updateDraft(key, dirty) {
    if (dirty && !state[`${key}Dirty`]) state.baseRevision[key] = state.remote?.revision;
    if (!dirty) delete state.baseRevision[key];
    state[`${key}Dirty`] = dirty;
    state[`${key}Notice`] = null;
  }
  const openProviders = () => {
    if (typeof ctx.ui?.openSettings !== "function") return;
    void ctx.ui.openSettings("providers").catch((err) => {
      if (disposed) return;
      state.modelOptionsError = errorMessage(err);
      render();
    });
  };
  async function fetchModels(signal) {
    try {
      return { items: normalizeModelOptions(await readModels(ctx, { signal })), error: null };
    } catch (err) {
      return { error: errorMessage(err) };
    }
  }
  function refreshPoolDirty() {
    const entries = (list) => list.map(({ key, desc }) => [key.trim(), desc.trim()]);
    const current = state.remote ?? { entries: [], defaultModel: "" };
    const base = state.poolBase ?? current;
    const dirty = JSON.stringify(entries(state.entries)) !== JSON.stringify(entries(base.entries)) || resolveEffectiveDefaultModel(state.entries, state.defaultModel) !== resolveEffectiveDefaultModel(base.entries, base.defaultModel);
    if (!state.poolDirty && dirty) state.poolBase = current;
    if (!dirty) state.poolBase = null;
    updateDraft("pool", dirty);
  }
  function restorePoolDraft() {
    if (!state.remote) return;
    state.entries = state.remote.entries.map((entry) => ({ ...entry }));
    state.defaultModel = state.remote.defaultModel;
    state.poolBase = null;
    delete state.baseRevision.pool;
    state.poolDirty = false;
  }
  function applyPoolSnapshot(raw, { preservePoolDraft = false, preserveTimeoutDraft = false, preserveStepsDraft = false } = {}) {
    const snap = normalizePoolResponse(raw);
    state.remote = snap;
    state.loaded = true;
    state.loadError = null;
    state.serverEntryCount = snap.entries.length;
    if (!preservePoolDraft) {
      restorePoolDraft();
    }
    if (!preserveTimeoutDraft) {
      state.timeoutSaved = snap.timeoutText;
      state.timeoutText = snap.timeoutText;
      delete state.baseRevision.timeout;
      state.timeoutDirty = false;
    }
    if (!preserveStepsDraft) {
      state.stepsSaved = snap.stepsText;
      state.stepsText = snap.stepsText;
      delete state.baseRevision.steps;
      state.stepsDirty = false;
    }
    return snap;
  }
  async function refreshAll({ silent = false, discard = false } = {}) {
    if (disposed || state.saving) return;
    const { signal, isCurrent } = reads.start();
    state.refreshing = true;
    busyChanged();
    if (!silent && state.loaded && !hasDraft()) render();
    try {
      const [raw, models] = await Promise.all([
        ctx.core.request("agents.pool.get", void 0, { signal }),
        fetchModels(signal)
      ]);
      if (disposed || !isCurrent()) return;
      const preserve = !discard;
      applyPoolSnapshot(raw, {
        preservePoolDraft: preserve && state.poolDirty,
        preserveTimeoutDraft: preserve && state.timeoutDirty,
        preserveStepsDraft: preserve && state.stepsDirty
      });
      const options2 = models.items ?? state.modelOptions;
      state.modelOptions = options2;
      state.modelKeys = new Set(options2.map((model) => model.key));
      state.selectOptions = [{ value: "", label: "选择模型" }, ...options2.map((model) => ({ value: model.key, label: model.label }))];
      state.modelOptionsError = models.error;
      if (discard) state.banner = null;
    } catch (err) {
      if (disposed || !isCurrent()) return;
      state.loadError = errorMessage(err);
    } finally {
      if (!disposed && isCurrent()) {
        state.loading = false;
        state.refreshing = false;
        busyChanged();
        if (!silent || !hasDraft()) render();
      }
    }
  }
  function handleSaveError(sectionKey, err, retry = savePool) {
    if (isConflictError(err)) {
      state.banner = conflictBanner({
        refresh: () => refreshAll({ discard: true }),
        latest: async () => {
          try {
            const raw = await ctx.core.request("agents.pool.get");
            if (disposed) return null;
            const snapshot = normalizePoolResponse(raw);
            return { revision: snapshot.revision, value: sectionKey === "pool" ? { entries: snapshot.entries.map(({ key, desc }) => ({ key, desc })), defaultModel: snapshot.defaultModel } : snapshot[`${sectionKey}Text`] };
          } catch (cause) {
            if (!disposed) {
              state.banner = { tone: "error", title: "对比失败", message: errorMessage(cause) };
              render();
            }
            return null;
          }
        },
        draft: () => sectionKey === "pool" ? { entries: state.entries.map(({ key, desc }) => ({ key, desc })), defaultModel: state.defaultModel } : state[`${sectionKey}Text`],
        retry
      });
    } else {
      state.banner = {
        tone: "error",
        title: "保存失败",
        message: errorMessage(err)
      };
    }
    if (sectionKey === "pool") state.poolNotice = null;
    if (sectionKey === "timeout") state.timeoutNotice = null;
    if (sectionKey === "steps") state.stepsNotice = null;
  }
  async function savePool(forceRevision) {
    if (disposed || state.saving || !state.poolDirty) return;
    const issue = validatePoolEntries(state.entries);
    if (issue) return;
    beginSave("pool");
    state.banner = null;
    state.poolNotice = null;
    render();
    try {
      const cleaned = state.entries.map((entry) => ({
        key: entry.key.trim(),
        desc: entry.desc.trim()
      }));
      const isClearing = cleaned.length === 0;
      const defaultModel = isClearing ? "" : resolveEffectiveDefaultModel(cleaned, state.defaultModel);
      const sentRevision = forceRevision ?? state.baseRevision.pool ?? state.remote?.revision;
      const payload = isClearing ? { revision: sentRevision, clearPool: true, entries: [] } : { revision: sentRevision, clearPool: false, entries: cleaned, defaultModel };
      const res = await ctx.core.request("agents.pool.set", payload);
      if (disposed) return;
      const snap = applyPoolSnapshot(res, {
        preservePoolDraft: false,
        preserveTimeoutDraft: state.timeoutDirty,
        preserveStepsDraft: state.stepsDirty
      });
      if (snap.revision) {
        if (state.timeoutDirty && state.baseRevision.timeout === sentRevision) state.baseRevision.timeout = snap.revision;
        if (state.stepsDirty && state.baseRevision.steps === sentRevision) state.baseRevision.steps = snap.revision;
      }
      notifyChange("pool", panelId);
      if (!snap.readbackMatched) {
        state.banner = {
          tone: "warning",
          title: "读回校验不一致",
          message: READBACK_MISMATCH_MESSAGE,
          actionLabel: "重新读取",
          onAction: () => void refreshAll()
        };
      } else {
        state.poolNotice = {
          tone: "success",
          text: isClearing ? "模型池已清空并读回核对，下次派生后子代理将跟随调用方模型。" : `已按当前顺位保存 ${cleaned.length} 个模型（默认：${defaultModel}），下次派生生效。`
        };
      }
    } catch (err) {
      if (disposed) return;
      handleSaveError("pool", err);
    } finally {
      if (!disposed) {
        state.saving = null;
        busyChanged();
        render();
      }
    }
  }
  async function saveLimit(field, forceRevision) {
    const { key, requestKey, min, max, unit, effect } = field;
    if (disposed || state.saving) return;
    const parsed = key === "timeout" ? parseTimeout(state.timeoutText) : null;
    const value = parsed ? parsed.value : parseIntInRange(state[`${key}Text`], min, max);
    if (!state[`${key}Dirty`] || parsed?.error || !parsed && value === null) return;
    beginSave(key);
    state.banner = null;
    state[`${key}Notice`] = null;
    render();
    try {
      const sentRevision = forceRevision ?? state.baseRevision[key] ?? state.remote?.revision;
      const response = await ctx.core.request("agents.pool.set", { revision: sentRevision, ...key === "timeout" && value === null ? { clearTimeout: true } : { [requestKey]: value } });
      if (disposed) return;
      const snapshot = applyPoolSnapshot(response, {
        preservePoolDraft: state.poolDirty,
        preserveTimeoutDraft: key !== "timeout" && state.timeoutDirty,
        preserveStepsDraft: key !== "steps" && state.stepsDirty
      });
      if (snapshot.revision) {
        if (state.poolDirty && state.baseRevision.pool === sentRevision) state.baseRevision.pool = snapshot.revision;
        if (key !== "timeout" && state.timeoutDirty && state.baseRevision.timeout === sentRevision) state.baseRevision.timeout = snapshot.revision;
        if (key !== "steps" && state.stepsDirty && state.baseRevision.steps === sentRevision) state.baseRevision.steps = snapshot.revision;
      }
      notifyChange("pool", panelId);
      if (!snapshot.readbackMatched) {
        state.banner = {
          tone: "warning",
          title: "读回校验不一致",
          message: READBACK_MISMATCH_MESSAGE,
          actionLabel: "重新读取",
          onAction: () => void refreshAll()
        };
      } else {
        state[`${key}Notice`] = { tone: "success", text: `已保存为 ${key === "timeout" ? formatTimeout(value) : `${value} ${unit}`}并读回核对，${effect}。` };
      }
    } catch (err) {
      if (!disposed) handleSaveError(key, err, (revision) => saveLimit(field, revision));
    } finally {
      if (!disposed) {
        state.saving = null;
        busyChanged();
        render();
      }
    }
  }
  function renderLimit(field) {
    const { key, title, description, ariaLabel, timing, min, max, unit } = field;
    const savedKey = `${key}Saved`;
    const textKey = `${key}Text`;
    const dirtyKey = `${key}Dirty`;
    const noticeKey = `${key}Notice`;
    const body = doc.createElement("div");
    const head = createNode(doc, "div", "ekdp-ac-card-head ekdp-p-row ekdp-p-wrap ekdp-p-between");
    const group = createNode(doc, "div", "ekdp-ac-card-title-group ekdp-p-wrap");
    const heading = createNode(doc, "h4", "ekdp-ac-card-title", title);
    const badge = kit.createBadge({ label: timing.label, tone: timing.tone });
    badge.title = timing.note;
    group.append(heading, badge);
    head.append(group);
    const purpose = createNode(doc, "p", "ekdp-ac-purpose", description);
    const issueEl = createNode(doc, "p", "ekdp-ac-issue");
    const currentIssue = () => key === "timeout" ? parseTimeout(state[textKey]).error : validateNumberInput(state[savedKey], state[textKey], min, max, unit);
    const canSave = () => !state.saving && state[dirtyKey] && !currentIssue();
    const save = kit.createButton({
      label: state.saving === key ? "保存中…" : "保存",
      variant: "primary",
      size: "sm",
      loading: state.saving === key,
      disabled: !canSave(),
      onClick: () => void saveLimit(field)
    });
    const input = kit.createInput({
      type: key === "timeout" ? "text" : "number",
      min,
      max,
      step: 1,
      value: state[textKey],
      placeholder: key === "timeout" ? "例如 1.5s" : `${min}–${max}`,
      disabled: Boolean(state.saving),
      ariaLabel,
      onInput(next) {
        state[textKey] = next;
        const timeout = parseTimeout(next);
        updateDraft(key, key === "timeout" ? Boolean(timeout.error) || timeout.value !== parseTimeout(state[savedKey]).value : next.trim() !== state[savedKey]);
        updateStatus();
        updateIssue();
        setButtonDisabled(discard, !state[dirtyKey] || Boolean(state.saving));
      }
    });
    function updateIssue() {
      const issue = currentIssue();
      issueEl.hidden = !issue;
      issueEl.textContent = issue || "";
      input.classList.toggle("ekdp-ac-invalid-input", Boolean(issue));
      if (issue) input.setAttribute("aria-invalid", "true");
      else input.removeAttribute("aria-invalid");
      setButtonDisabled(save, !canSave());
    }
    const onKeyDown = (event) => {
      if (event.key === "Enter" && canSave()) {
        event.preventDefault();
        void saveLimit(field);
      } else if (event.key === "Escape") {
        state[textKey] = state[savedKey] = state.remote?.[textKey] ?? "";
        updateDraft(key, false);
        render();
      }
    };
    input.classList.add("ekdp-ac-number-input");
    input.addEventListener("keydown", onKeyDown);
    updateIssue();
    const wrap = createNode(doc, "span", "ekdp-ac-number-input-wrap");
    const unitLabel = createNode(doc, "span", "ekdp-ac-unit", unit);
    wrap.append(input, unitLabel);
    const row = createNode(doc, "div", "ekdp-ac-number-row ekdp-p-row ekdp-p-wrap");
    row.append(wrap, save);
    body.append(head, purpose, row, issueEl);
    const status = createNode(doc, "span", "ekdp-ac-status");
    status.setAttribute("role", "status");
    function updateStatus() {
      const notice = state[noticeKey];
      status.textContent = notice?.text ?? (state[dirtyKey] ? "未保存" : "");
      status.className = `ekdp-ac-status is-${notice?.tone ?? "neutral"}`;
    }
    updateStatus();
    const discard = kit.createButton({
      label: "放弃修改",
      variant: "ghost",
      size: "sm",
      disabled: !state[dirtyKey] || Boolean(state.saving),
      onClick: () => {
        state[textKey] = state[savedKey] = state.remote?.[textKey] ?? "";
        updateDraft(key, false);
        render();
      }
    });
    row.append(discard);
    body.append(status);
    contentDisposers.push(() => discard.dispose?.());
    const card = kit.createCard({ body });
    card.classList.add("ekdp-ac-card");
    contentDisposers.push(() => input.removeEventListener("keydown", onKeyDown));
    for (const control of [badge, input, save, card]) contentDisposers.push(() => control.dispose?.());
    return card;
  }
  function movePoolEntry(id, delta) {
    const index = state.entries.findIndex((item) => item.id === id);
    const target = index + delta;
    if (index === -1 || target < 0 || target >= state.entries.length) return;
    const next = state.entries.slice();
    const [moved] = next.splice(index, 1);
    if (!moved) return;
    next.splice(target, 0, moved);
    state.entries = next;
    refreshPoolDirty();
    state.poolNotice = null;
    state.pendingFocusEntryId = id;
    render();
  }
  function render() {
    if (disposed) return;
    disposeAllIn(contentDisposers);
    root.replaceChildren();
    root.append(renderSectionHeader(doc, kit, options, state, refreshAll, contentDisposers));
    if (state.loading && !state.loaded) {
      const loader = kit.createLoadingState({ label: "正在读取子代理配置…" });
      contentDisposers.push(() => loader.dispose?.());
      root.append(loader);
      return;
    }
    if (state.loadError && !state.loaded) {
      root.append(
        buildBanner(doc, kit, contentDisposers, {
          tone: "error",
          title: "无法读取子代理配置",
          message: state.loadError,
          actionLabel: "重试读取",
          onAction: () => void refreshAll()
        })
      );
      return;
    }
    if (state.loadError) {
      root.append(
        buildBanner(doc, kit, contentDisposers, {
          tone: "error",
          title: "刷新失败",
          message: state.loadError,
          actionLabel: "重试",
          onAction: () => void refreshAll()
        })
      );
    }
    if (state.banner) {
      root.append(buildBanner(doc, kit, contentDisposers, state.banner));
    }
    const poolIssue = validatePoolEntries(state.entries);
    const effectiveDefault = resolveEffectiveDefaultModel(state.entries, state.defaultModel);
    const poolBody = doc.createElement("div");
    const poolHead = createNode(doc, "div", "ekdp-ac-card-head ekdp-p-row ekdp-p-wrap ekdp-p-between");
    const poolTitleGroup = createNode(doc, "div", "ekdp-ac-card-title-group ekdp-p-wrap");
    const poolTitle = createNode(doc, "h4", "ekdp-ac-card-title", "子代理模型池");
    const poolTimingBadge = kit.createBadge({ label: TIMING.derive.label, tone: TIMING.derive.tone });
    poolTimingBadge.title = TIMING.derive.note;
    contentDisposers.push(() => poolTimingBadge.dispose?.());
    poolTitleGroup.append(poolTitle, poolTimingBadge);
    const poolDirtyBadge = kit.createBadge({ label: "未保存", tone: "warning" });
    poolDirtyBadge.style.display = state.poolDirty ? "" : "none";
    contentDisposers.push(() => poolDirtyBadge.dispose?.());
    poolTitleGroup.append(poolDirtyBadge);
    poolHead.append(poolTitleGroup);
    poolBody.append(poolHead);
    const poolPurpose = createNode(doc, "p", "ekdp-ac-purpose", "子代理按优先级顺位从模型池中选择模型；可设置默认模型、编辑用途说明，支持拖拽或上下箭头排序。清空后保存将改为跟随调用方模型。");
    poolBody.append(poolPurpose);
    const poolToolbar = createNode(doc, "div", "ekdp-ac-toolbar ekdp-p-row ekdp-p-wrap ekdp-p-between");
    const poolLabel = createNode(doc, "span", "ekdp-ac-toolbar-label", state.entries.length > 0 ? `池内模型（按优先级从高到低，共 ${state.entries.length} 项）` : "池内模型（按优先级从高到低）");
    const poolToolbarActions = createNode(doc, "div", "ekdp-ac-toolbar-actions ekdp-p-wrap");
    const addModelBtn = kit.createButton({
      label: "添加模型",
      variant: "secondary",
      size: "sm",
      disabled: Boolean(state.saving),
      onClick: () => {
        const id = nextRowId("pool");
        state.entries = [...state.entries, { id, key: "", desc: "" }];
        refreshPoolDirty();
        state.poolNotice = null;
        render();
      }
    });
    const clearPoolBtn = kit.createButton({
      label: "清空",
      variant: "ghost",
      size: "sm",
      disabled: Boolean(state.saving) || state.entries.length === 0,
      onClick: () => {
        state.entries = [];
        state.defaultModel = "";
        refreshPoolDirty();
        state.poolNotice = null;
        render();
      }
    });
    contentDisposers.push(() => addModelBtn.dispose?.(), () => clearPoolBtn.dispose?.());
    poolToolbarActions.append(addModelBtn, clearPoolBtn);
    poolToolbar.append(poolLabel, poolToolbarActions);
    poolBody.append(poolToolbar);
    const poolIssueEl = createNode(doc, "p", "ekdp-ac-issue");
    poolIssueEl.hidden = !poolIssue;
    poolIssueEl.textContent = poolIssue || "";
    const poolSaveBtn = kit.createButton({
      label: state.saving === "pool" ? "保存中…" : "保存模型池",
      variant: "primary",
      size: "sm",
      loading: state.saving === "pool",
      disabled: Boolean(state.saving) || !state.poolDirty || Boolean(poolIssue),
      onClick: () => void savePool()
    });
    contentDisposers.push(() => poolSaveBtn.dispose?.());
    const syncPoolLiveState = () => {
      const nextIssue = validatePoolEntries(state.entries);
      poolIssueEl.hidden = !nextIssue;
      poolIssueEl.textContent = nextIssue || "";
      poolDirtyBadge.style.display = state.poolDirty ? "" : "none";
      setButtonDisabled(poolSaveBtn, Boolean(state.saving) || !state.poolDirty || Boolean(nextIssue));
      updateFooter();
    };
    if (state.entries.length === 0) {
      const emptyWrap = createNode(doc, "div", "ekdp-ac-empty-box");
      if (state.modelOptions.length === 0) {
        const providerAction = typeof ctx.ui?.openSettings === "function" ? { label: "打开模型供应商设置", variant: "secondary", size: "sm", onClick: openProviders } : void 0;
        const emptyEl = kit.createEmptyState({
          title: "尚未读取到可选模型",
          description: state.modelOptionsError ? `读取模型列表失败：${state.modelOptionsError}` : "请先在官方「模型供应商」中配置可用模型，再添加到子代理模型池。",
          action: providerAction
        });
        contentDisposers.push(() => emptyEl.dispose?.());
        emptyWrap.append(emptyEl);
      } else {
        const desc = state.serverEntryCount > 0 && state.poolDirty ? "已清空当前列表，点击下方「保存模型池」后生效，子代理将改为跟随调用方的模型。" : "例如为日常实现和代码审查各选一个模型。未配置时，子代理跟随调用方的模型。";
        const emptyEl = kit.createEmptyState({
          title: "模型池为空",
          description: desc
        });
        contentDisposers.push(() => emptyEl.dispose?.());
        emptyWrap.append(emptyEl);
      }
      poolBody.append(emptyWrap);
    } else {
      const poolList = createNode(doc, "div", "ekdp-ac-pool-list ekdp-p-col");
      poolList.setAttribute("role", "list");
      poolList.setAttribute("aria-label", "子代理模型优先级列表");
      const clearDropClasses = () => {
        for (const node of poolList.querySelectorAll(".ekdp-ac-pool-card")) {
          node.classList.remove("is-dragging", "is-drop-before", "is-drop-after");
        }
      };
      state.entries.forEach((entry, index) => {
        const trimmedKey = entry.key.trim();
        const isDefault = Boolean(trimmedKey) && trimmedKey === effectiveDefault;
        const card = doc.createElement("div");
        card.className = `ekdp-ac-pool-card${isDefault ? " is-default" : ""}`;
        card.setAttribute("role", "listitem");
        card.setAttribute("tabindex", "0");
        card.dataset.entryId = entry.id;
        const onDragStart = (event) => {
          if (state.saving) {
            event.preventDefault();
            return;
          }
          state.draggingId = entry.id;
          card.classList.add("is-dragging");
          if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", entry.id);
          }
        };
        const onDragOver = (event) => {
          if (!state.draggingId || state.draggingId === entry.id) return;
          event.preventDefault();
          if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
          const rect = card.getBoundingClientRect();
          const position = event.clientY < rect.top + rect.height / 2 ? "before" : "after";
          state.dropTarget = { id: entry.id, position };
          card.classList.toggle("is-drop-before", position === "before");
          card.classList.toggle("is-drop-after", position === "after");
        };
        const onDragLeave = (event) => {
          if (!card.contains(event.relatedTarget)) {
            card.classList.remove("is-drop-before", "is-drop-after");
            if (state.dropTarget?.id === entry.id) state.dropTarget = null;
          }
        };
        const onDrop = (event) => {
          if (!state.draggingId) return;
          event.preventDefault();
          const sourceId = state.draggingId;
          const position = state.dropTarget?.id === entry.id ? state.dropTarget.position : "before";
          state.draggingId = null;
          state.dropTarget = null;
          clearDropClasses();
          if (sourceId && sourceId !== entry.id) {
            state.entries = reorderList(state.entries, sourceId, entry.id, position);
            refreshPoolDirty();
            state.poolNotice = null;
            render();
          }
        };
        const onDragEnd = () => {
          state.draggingId = null;
          state.dropTarget = null;
          clearDropClasses();
        };
        const onKeyDown = (event) => {
          if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
            event.preventDefault();
            movePoolEntry(entry.id, event.key === "ArrowUp" ? -1 : 1);
          }
        };
        card.addEventListener("dragover", onDragOver);
        card.addEventListener("dragleave", onDragLeave);
        card.addEventListener("drop", onDrop);
        card.addEventListener("keydown", onKeyDown);
        contentDisposers.push(() => {
          card.removeEventListener("dragover", onDragOver);
          card.removeEventListener("dragleave", onDragLeave);
          card.removeEventListener("drop", onDrop);
          card.removeEventListener("keydown", onKeyDown);
        });
        const handle = createNode(doc, "div", "ekdp-ac-pool-handle");
        const grip = createNode(doc, "span", "ekdp-ac-grip");
        grip.draggable = !state.saving;
        grip.addEventListener("dragstart", onDragStart);
        grip.addEventListener("dragend", onDragEnd);
        grip.title = "拖动调整优先级顺位（也支持 Alt+↑ / ↓）";
        grip.setAttribute("aria-hidden", "true");
        grip.append(createSvgIcon(doc, "grip"));
        const rank = createNode(doc, "span", "ekdp-ac-rank");
        rank.title = `优先级第 ${index + 1} 位`;
        rank.textContent = String(index + 1);
        handle.append(grip, rank);
        const fields = createNode(doc, "div", "ekdp-ac-pool-fields");
        const modelWrap = createNode(doc, "div", "ekdp-ac-pool-model");
        const selectOptions = trimmedKey && !state.modelKeys.has(trimmedKey) ? [state.selectOptions[0], { value: trimmedKey, label: `${trimmedKey}（模型缺失）` }, ...state.selectOptions.slice(1)] : state.selectOptions;
        const modelSelect = kit.createSelect({
          value: entry.key,
          options: selectOptions,
          disabled: Boolean(state.saving),
          ariaLabel: `第 ${index + 1} 位子代理模型`,
          onChange: (nextKey) => {
            const wasDefault = entry.key.trim() && entry.key.trim() === effectiveDefault;
            entry.key = nextKey;
            if (wasDefault) {
              state.defaultModel = nextKey.trim();
            }
            refreshPoolDirty();
            state.poolNotice = null;
            render();
          }
        });
        contentDisposers.push(() => modelSelect.dispose?.());
        modelWrap.append(modelSelect);
        const descWrap = createNode(doc, "div", "ekdp-ac-pool-desc");
        const descInput = kit.createInput({
          value: entry.desc,
          placeholder: "用途说明（例如 日常实现 / 深度审查）",
          disabled: Boolean(state.saving),
          ariaLabel: `${entry.key || "模型"} 的用途说明`,
          onInput: (nextVal) => {
            entry.desc = nextVal;
            refreshPoolDirty();
            state.poolNotice = null;
            syncPoolLiveState();
          }
        });
        contentDisposers.push(() => descInput.dispose?.());
        descWrap.append(descInput);
        fields.append(modelWrap, descWrap);
        const actions = createNode(doc, "div", "ekdp-ac-pool-actions");
        if (isDefault) {
          const defBadge = kit.createBadge({ label: "默认", tone: "info" });
          defBadge.title = "当前默认子代理模型";
          contentDisposers.push(() => defBadge.dispose?.());
          actions.append(defBadge);
        } else {
          const setDefBtn = kit.createButton({
            label: "设为默认",
            variant: "ghost",
            size: "sm",
            disabled: Boolean(state.saving) || !trimmedKey,
            ariaLabel: `将 ${trimmedKey || "当前模型"} 设为默认`,
            onClick: () => {
              state.defaultModel = trimmedKey;
              refreshPoolDirty();
              state.poolNotice = null;
              render();
            }
          });
          setDefBtn.classList.add("ekdp-ac-default-btn");
          contentDisposers.push(() => setDefBtn.dispose?.());
          actions.append(setDefBtn);
        }
        const upBtn = doc.createElement("button");
        upBtn.type = "button";
        upBtn.className = "ekdp-ac-icon-btn";
        upBtn.disabled = Boolean(state.saving) || index === 0;
        upBtn.setAttribute("aria-label", "上移优先级");
        upBtn.title = "上移优先级 (Alt+↑)";
        upBtn.append(createSvgIcon(doc, "up"));
        const onUp = () => movePoolEntry(entry.id, -1);
        upBtn.addEventListener("click", onUp);
        const downBtn = doc.createElement("button");
        downBtn.type = "button";
        downBtn.className = "ekdp-ac-icon-btn";
        downBtn.disabled = Boolean(state.saving) || index === state.entries.length - 1;
        downBtn.setAttribute("aria-label", "下移优先级");
        downBtn.title = "下移优先级 (Alt+↓)";
        downBtn.append(createSvgIcon(doc, "down"));
        const onDown = () => movePoolEntry(entry.id, 1);
        downBtn.addEventListener("click", onDown);
        const delBtn = doc.createElement("button");
        delBtn.type = "button";
        delBtn.className = "ekdp-ac-icon-btn is-danger";
        delBtn.disabled = Boolean(state.saving);
        delBtn.setAttribute("aria-label", "移除这个模型");
        delBtn.title = "移除这个模型";
        delBtn.append(createSvgIcon(doc, "trash"));
        const onDel = () => {
          state.entries = state.entries.filter((item) => item.id !== entry.id);
          if (state.defaultModel === entry.key.trim()) {
            state.defaultModel = resolveEffectiveDefaultModel(state.entries, "");
          }
          refreshPoolDirty();
          state.poolNotice = null;
          render();
        };
        delBtn.addEventListener("click", onDel);
        contentDisposers.push(() => {
          upBtn.removeEventListener("click", onUp);
          downBtn.removeEventListener("click", onDown);
          delBtn.removeEventListener("click", onDel);
        });
        actions.append(upBtn, downBtn, delBtn);
        card.append(handle, fields, actions);
        poolList.append(card);
      });
      poolBody.append(poolList);
      if (state.pendingFocusEntryId) {
        const focusId = state.pendingFocusEntryId;
        state.pendingFocusEntryId = null;
        const targetCard = poolList.querySelector(`.ekdp-ac-pool-card[data-entry-id="${focusId}"]`);
        if (targetCard) {
          queueMicrotask(() => {
            if (!disposed && targetCard.isConnected) targetCard.focus();
          });
        }
      }
    }
    poolBody.append(poolIssueEl);
    if (state.entries.length > 0) {
      const poolHint = createNode(doc, "p", "ekdp-ac-hint");
      poolHint.append("支持拖动行手柄、点击上下箭头或按 Alt+↑ / ↓ 调整顺位。单个模型的能力与上下文上限请在 ");
      if (typeof ctx.ui?.openSettings === "function") {
        const link = doc.createElement("button");
        link.type = "button";
        link.className = "ekdp-ac-inline-link";
        link.textContent = "模型供应商";
        link.addEventListener("click", openProviders);
        contentDisposers.push(() => link.removeEventListener("click", openProviders));
        poolHint.append(link);
      } else {
        poolHint.append("模型供应商");
      }
      poolHint.append(" 中配置。");
      poolBody.append(poolHint);
    }
    const poolFootLeft = createNode(doc, "div", "ekdp-ac-foot-left ekdp-p-wrap");
    const status = createNode(doc, "span", "ekdp-ac-status");
    status.setAttribute("role", "status");
    poolFootLeft.append(status);
    const poolFootRight = createNode(doc, "div", "ekdp-ac-foot-right ekdp-p-wrap");
    const resetPoolBtn = kit.createButton({
      label: "放弃修改",
      variant: "ghost",
      size: "sm",
      onClick: () => {
        restorePoolDraft();
        state.banner = null;
        state.poolNotice = null;
        render();
      }
    });
    contentDisposers.push(() => resetPoolBtn.dispose?.());
    poolFootRight.append(resetPoolBtn);
    function updateFooter() {
      const notice = state.poolNotice;
      status.className = `ekdp-ac-status is-${notice?.tone ?? "neutral"}`;
      status.textContent = notice?.text ?? (state.poolDirty ? "未保存" : "");
      setButtonDisabled(resetPoolBtn, Boolean(state.saving) || !state.poolDirty);
    }
    updateFooter();
    poolFootRight.append(poolSaveBtn);
    const poolFoot = createNode(doc, "div", "ekdp-ac-foot-bar ekdp-p-row ekdp-p-wrap ekdp-p-between");
    poolFoot.append(poolFootLeft, poolFootRight);
    const poolCard = kit.createCard({ body: poolBody, footer: poolFoot });
    poolCard.classList.add("ekdp-ac-card");
    contentDisposers.push(() => poolCard.dispose?.());
    root.append(poolCard);
    const numberGrid = createNode(doc, "div", "ekdp-ac-number-grid");
    numberGrid.append(
      renderLimit({
        key: "timeout",
        requestKey: "timeoutMs",
        title: "子代理超时",
        ariaLabel: "子代理超时",
        timing: TIMING.derive,
        unit: "秒",
        effect: "下次派生生效",
        description: `单个子代理最长运行时间。范围 ${timeoutRange}，留空清除限制。`
      }),
      renderLimit({
        key: "steps",
        requestKey: "maxStepsPerTurn",
        title: "单轮最大步数",
        ariaLabel: "单轮最大步数",
        timing: TIMING.turn,
        min: STEPS_MIN,
        max: STEPS_MAX,
        unit: "步",
        effect: "下一轮生效",
        description: "单个回合中智能体最多执行的步骤数，用于防止长任务无限发散（范围 1–5000 步）。"
      })
    );
    root.append(numberGrid);
  }
  mountDisposers.push(subscribeToChanges("pool", panelId, () => void refreshAll({ silent: true })));
  hostEl.append(root);
  render();
  void refreshAll();
  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    reads.invalidate();
    disposeAllIn(contentDisposers);
    disposeAllIn(mountDisposers);
    root.remove();
    releaseStyles();
  };
  return { dispose: cleanup, refresh: refreshAll };
}

// plugins/build/shared/rules.js
var TOOL = /[\p{L}\p{N}_.:-]/u;
function parseRulePattern(pattern) {
  const text = String(pattern ?? "");
  const start = text.length - text.trimStart().length;
  const end = text.trimEnd().length;
  const fail = (position, message) => ({ error: { position, message } });
  let pos = start;
  while (pos < end && TOOL.test(text[pos])) pos += 1;
  const tool = text.slice(start, pos);
  if (!tool) return fail(pos, "请填写有效的工具名。");
  if (pos === end) return { tool, argument: null };
  if (text[pos] !== "(") return fail(pos, "工具名后只能跟参数括号。");
  const open = pos;
  const stack = [open];
  let quote = "";
  let quotePosition = 0;
  for (pos += 1; pos < end; pos += 1) {
    const char = text[pos];
    if (char === "\\") {
      if (pos + 1 >= end) return fail(pos, "转义符后缺少字符。");
      pos += 1;
    } else if (quote) {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'" || char === "`") {
      quote = char;
      quotePosition = pos;
    } else if (char === "(") {
      stack.push(pos);
    } else if (char === ")") {
      stack.pop();
      if (stack.length > 0) continue;
      const argument = text.slice(open + 1, pos).trim();
      if (!argument || /^(?:"\s*"|'\s*'|`\s*`)$/.test(argument)) return fail(open + 1, "参数模式不能为空。");
      if (pos + 1 < end) return fail(pos + 1, "参数括号后有多余字符。");
      return { tool, argument };
    }
  }
  return quote ? fail(quotePosition, "引号没有闭合。") : fail(stack.at(-1), "左括号没有闭合。");
}
function validateRulePattern(pattern) {
  const { error } = parseRulePattern(pattern);
  return error ? `第 ${error.position + 1} 个字符：${error.message}` : null;
}
function patternMatches(pattern, argument) {
  const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let expression = "";
  for (let i = 0; i < pattern.length; i += 1) {
    const char = pattern[i];
    if (char === "\\" && i + 1 < pattern.length) expression += escape(pattern[++i]);
    else if (char === "*") expression += ".*";
    else if (char === "?") expression += ".";
    else expression += escape(char);
  }
  return new RegExp(`^${expression}$`, "s").test(argument);
}
function simulateRules(rules, input, { project = true } = {}) {
  const text = String(input ?? "").trim();
  if (!text) return null;
  const call = /^[\p{L}\p{N}_.:-]+(?:\(|$)/u.test(text) ? parseRulePattern(text) : { tool: "bash", argument: text };
  if (call.error) return { error: call.error };
  for (const [index, rule] of rules.entries()) {
    if (rule.scope === "project" && !project) continue;
    const parsed = parseRulePattern(rule.pattern);
    if (parsed.tool === call.tool && (parsed.argument === null || call.argument !== null && patternMatches(parsed.argument, call.argument))) {
      return { index, decision: rule.decision };
    }
  }
  return { index: -1, decision: null };
}

// plugins/agent-config-src/src/state/rules.js
function serializeRuleRow(row) {
  const payload = {
    ...row.rest,
    decision: row.decision,
    scope: row.scope,
    pattern: row.pattern.trim()
  };
  const reason = row.reason.trim();
  if (reason) payload.reason = reason;
  return payload;
}

// plugins/agent-config-src/src/ui/permissions-section.js
function mountPermissionsSection(ctx, hostEl, options = {}) {
  const doc = hostEl.ownerDocument || document;
  const kit = ctx.ui.kit;
  const panelId = nextPanelId(options.settings);
  const releaseStyles = acquireStyles(hostEl);
  const mountDisposers = [];
  let disposed = false;
  const root = createNode(doc, options.settings ? "section" : "div", "ekdp-ac-root ekdp-p-root");
  root.dataset.ekdpAcSection = options.settings ? "settings-permissions" : "agent-permissions";
  const stopTheme = observeTheme(ctx, root);
  mountDisposers.push(stopTheme);
  const state = {
    loading: true,
    loaded: false,
    loadError: null,
    remote: null,
    baseRevision: {},
    refreshing: false,
    rules: [],
    rulesDirty: false,
    dangerousCommandGuard: false,
    saving: null,
    banner: null,
    guardNotice: null,
    rulesNotice: null,
    simulation: "",
    focusRule: null
  };
  let contentDisposers = [];
  const reads = createRefresh();
  const busyChanged = () => options.onBusyChange?.(Boolean(state.saving || state.refreshing));
  const beginSave = (key) => {
    reads.invalidate();
    state.refreshing = false;
    state.saving = key;
    busyChanged();
  };
  const hasDraft = () => state.rulesDirty;
  function updateDraft(key, dirty) {
    if (dirty && !state[`${key}Dirty`]) state.baseRevision[key] = state.remote?.revision;
    if (!dirty) delete state.baseRevision[key];
    state[`${key}Dirty`] = dirty;
    state[`${key}Notice`] = null;
  }
  function refreshRulesDirty() {
    const baseline = state.rulesBase ?? state.remote;
    const serialize = (value) => JSON.stringify((value ?? []).map(serializeRuleRow));
    const dirty = serialize(state.rules) !== serialize(baseline?.rules);
    if (!state.rulesDirty && dirty) state.rulesBase = state.remote;
    if (!dirty) state.rulesBase = null;
    updateDraft("rules", dirty);
  }
  function restoreRulesDraft() {
    if (!state.remote) return;
    state.rules = state.remote.rules.map(cloneRuleRow);
    state.rulesBase = null;
    delete state.baseRevision.rules;
    state.rulesDirty = false;
  }
  function applyRulesSnapshot(raw, { preserveRulesDraft = false } = {}) {
    const snap = normalizeRulesResponse(raw);
    state.remote = snap;
    state.loaded = true;
    state.loadError = null;
    state.dangerousCommandGuard = snap.dangerousCommandGuard;
    if (!preserveRulesDraft) {
      restoreRulesDraft();
    }
    return snap;
  }
  async function refreshAll({ silent = false, discard = false } = {}) {
    if (disposed || state.saving) return;
    const { signal, isCurrent } = reads.start();
    state.refreshing = true;
    busyChanged();
    if (!silent && state.loaded && !hasDraft()) render();
    try {
      const raw = await ctx.core.request("agents.rules.get", void 0, { signal });
      if (disposed || !isCurrent()) return;
      const preserve = !discard;
      applyRulesSnapshot(raw, { preserveRulesDraft: preserve && state.rulesDirty });
      if (discard) state.banner = null;
    } catch (err) {
      if (disposed || !isCurrent()) return;
      state.loadError = errorMessage(err);
    } finally {
      if (!disposed && isCurrent()) {
        state.loading = false;
        state.refreshing = false;
        busyChanged();
        if (!silent || !hasDraft()) render();
      }
    }
  }
  function handleSaveError(sectionKey, err, retry = saveRules, guardValue) {
    if (isConflictError(err)) {
      state.banner = conflictBanner({
        refresh: () => refreshAll({ discard: true }),
        latest: async () => {
          try {
            const raw = await ctx.core.request("agents.rules.get");
            if (disposed) return null;
            const snapshot = normalizeRulesResponse(raw);
            return { revision: snapshot.revision, value: sectionKey === "guard" ? snapshot.dangerousCommandGuard : snapshot.rules.map(serializeRuleRow) };
          } catch (cause) {
            if (!disposed) {
              state.banner = { tone: "error", title: "对比失败", message: errorMessage(cause) };
              render();
            }
            return null;
          }
        },
        draft: () => sectionKey === "guard" ? guardValue : state.rules.map(serializeRuleRow),
        retry
      });
    } else {
      state.banner = {
        tone: "error",
        title: "保存失败",
        message: errorMessage(err)
      };
    }
    if (sectionKey === "guard") state.guardNotice = null;
    if (sectionKey === "rules") state.rulesNotice = null;
  }
  async function toggleGuard(nextValue, forceRevision) {
    if (disposed || state.saving) return;
    const previous = state.dangerousCommandGuard;
    state.dangerousCommandGuard = Boolean(nextValue);
    beginSave("guard");
    state.banner = null;
    state.guardNotice = null;
    render();
    try {
      const base = forceRevision ? normalizeRulesResponse(await ctx.core.request("agents.rules.get")) : state.remote;
      if (disposed) return;
      if (!base?.revision || forceRevision && base.revision !== forceRevision) throw Object.assign(new Error("规则版本已更新"), { status: 409 });
      const sentRevision = base.revision;
      const res = await ctx.core.request("agents.rules.set", {
        revision: sentRevision,
        rules: base.rules.map(serializeRuleRow),
        dangerousCommandGuard: Boolean(nextValue)
      });
      if (disposed) return;
      const snap = applyRulesSnapshot(res, { preserveRulesDraft: state.rulesDirty });
      if (state.rulesDirty && state.baseRevision.rules === sentRevision && snap.revision) {
        state.baseRevision.rules = snap.revision;
      }
      notifyChange("rules", panelId);
      if (!snap.readbackMatched) {
        state.banner = {
          tone: "warning",
          title: "读回校验不一致",
          message: READBACK_MISMATCH_MESSAGE,
          actionLabel: "重新读取",
          onAction: () => void refreshAll()
        };
      } else {
        state.guardNotice = {
          tone: "success",
          text: snap.dangerousCommandGuard ? "危险命令防护已开启并读回核对，下一次权限判定立即生效。" : "危险命令防护已关闭并读回核对，下一次权限判定立即生效。"
        };
      }
    } catch (err) {
      if (disposed) return;
      state.dangerousCommandGuard = previous;
      handleSaveError("guard", err, (revision) => toggleGuard(nextValue, revision), nextValue);
    } finally {
      if (!disposed) {
        state.saving = null;
        busyChanged();
        render();
      }
    }
  }
  async function saveRules(forceRevision) {
    if (disposed || state.saving) return;
    if (!state.rulesDirty || state.rules.some((rule) => Boolean(validateRulePattern(rule.pattern)))) return;
    beginSave("rules");
    state.banner = null;
    state.rulesNotice = null;
    render();
    try {
      const serialized = state.rules.map(serializeRuleRow);
      const res = await ctx.core.request("agents.rules.set", {
        revision: forceRevision ?? state.baseRevision.rules ?? state.remote?.revision,
        rules: serialized
      });
      if (disposed) return;
      const snap = applyRulesSnapshot(res, { preserveRulesDraft: false });
      notifyChange("rules", panelId);
      if (!snap.readbackMatched) {
        state.banner = {
          tone: "warning",
          title: "读回校验不一致",
          message: READBACK_MISMATCH_MESSAGE,
          actionLabel: "重新读取",
          onAction: () => void refreshAll()
        };
      } else {
        state.rulesNotice = {
          tone: "success",
          text: `已保存 ${serialized.length} 条权限规则并读回核对，下一次权限判定立即生效。`
        };
      }
    } catch (err) {
      if (disposed) return;
      handleSaveError("rules", err);
    } finally {
      if (!disposed) {
        state.saving = null;
        busyChanged();
        render();
      }
    }
  }
  function render() {
    if (disposed) return;
    disposeAllIn(contentDisposers);
    root.replaceChildren();
    root.append(renderSectionHeader(doc, kit, options, state, refreshAll, contentDisposers));
    if (state.loading && !state.loaded) {
      const loader = kit.createLoadingState({ label: "正在读取权限配置…" });
      contentDisposers.push(() => loader.dispose?.());
      root.append(loader);
      return;
    }
    if (state.loadError && !state.loaded) {
      root.append(
        buildBanner(doc, kit, contentDisposers, {
          tone: "error",
          title: "无法读取权限配置",
          message: state.loadError,
          actionLabel: "重试读取",
          onAction: () => void refreshAll()
        })
      );
      return;
    }
    if (state.loadError) {
      root.append(
        buildBanner(doc, kit, contentDisposers, {
          tone: "error",
          title: "刷新失败",
          message: state.loadError,
          actionLabel: "重试",
          onAction: () => void refreshAll()
        })
      );
    }
    if (state.banner) {
      root.append(buildBanner(doc, kit, contentDisposers, state.banner));
    }
    const guardBody = doc.createElement("div");
    const guardHead = createNode(doc, "div", "ekdp-ac-card-head ekdp-p-row ekdp-p-wrap ekdp-p-between");
    const guardTitleGroup = createNode(doc, "div", "ekdp-ac-card-title-group ekdp-p-wrap");
    const guardTitle = createNode(doc, "h4", "ekdp-ac-card-title", "危险命令防护");
    const guardBadge = kit.createBadge({ label: TIMING.now.label, tone: TIMING.now.tone });
    guardBadge.title = TIMING.now.note;
    contentDisposers.push(() => guardBadge.dispose?.());
    guardTitleGroup.append(guardTitle, guardBadge);
    guardHead.append(guardTitleGroup);
    guardBody.append(guardHead);
    const guardSwitch = kit.createSwitch({
      checked: state.dangerousCommandGuard,
      label: "启用危险命令防护",
      description: "对已知危险命令先拦截询问，不会静默放行。切换即刻保存，不影响下方尚未保存的权限规则编辑。",
      disabled: Boolean(state.saving),
      onChange: (checked) => void toggleGuard(checked)
    });
    contentDisposers.push(() => guardSwitch.dispose?.());
    guardBody.append(guardSwitch);
    if (state.saving === "guard") {
      const status2 = createNode(doc, "span", "ekdp-ac-status", "正在保存危险命令防护设置…");
      guardBody.append(status2);
    } else if (state.guardNotice) {
      const status2 = doc.createElement("span");
      status2.className = `ekdp-ac-status is-${state.guardNotice.tone}`;
      status2.setAttribute("role", "status");
      status2.textContent = state.guardNotice.text;
      guardBody.append(status2);
    }
    const guardCard = kit.createCard({ body: guardBody });
    guardCard.classList.add("ekdp-ac-card");
    contentDisposers.push(() => guardCard.dispose?.());
    root.append(guardCard);
    const hasRuleIssue = () => state.rules.some((rule) => Boolean(validateRulePattern(rule.pattern)));
    const rulesBody = doc.createElement("div");
    const rulesHead = createNode(doc, "div", "ekdp-ac-card-head ekdp-p-row ekdp-p-wrap ekdp-p-between");
    const rulesTitleGroup = createNode(doc, "div", "ekdp-ac-card-title-group ekdp-p-wrap");
    const rulesTitle = createNode(doc, "h4", "ekdp-ac-card-title", "工具权限规则");
    const rulesBadge = kit.createBadge({ label: TIMING.now.label, tone: TIMING.now.tone });
    rulesBadge.title = TIMING.now.note;
    const rulesDirtyBadge = kit.createBadge({ label: "未保存", tone: "warning" });
    rulesDirtyBadge.style.display = state.rulesDirty ? "" : "none";
    contentDisposers.push(() => rulesBadge.dispose?.(), () => rulesDirtyBadge.dispose?.());
    rulesTitleGroup.append(rulesTitle, rulesBadge, rulesDirtyBadge);
    rulesHead.append(rulesTitleGroup);
    rulesBody.append(rulesHead);
    const rulesPurpose = createNode(doc, "p", "ekdp-ac-purpose", "规则按工具名或参数模式决定直接允许、先询问还是拒绝，从上往下，先匹配的规则生效。");
    rulesBody.append(rulesPurpose);
    const rulesToolbar = createNode(doc, "div", "ekdp-ac-toolbar ekdp-p-row ekdp-p-wrap ekdp-p-between");
    const rulesLabel = createNode(doc, "span", "ekdp-ac-toolbar-label", state.rules.length > 0 ? `规则列表（共 ${state.rules.length} 条）` : "规则列表");
    const addRuleBtn = kit.createButton({
      label: "添加规则",
      variant: "secondary",
      size: "sm",
      disabled: Boolean(state.saving),
      onClick: () => {
        state.rules = [
          ...state.rules,
          { id: nextRowId("rule"), decision: "ask", scope: "user", pattern: "", reason: "", rest: {} }
        ];
        refreshRulesDirty();
        state.rulesNotice = null;
        render();
      }
    });
    contentDisposers.push(() => addRuleBtn.dispose?.());
    rulesToolbar.append(rulesLabel, addRuleBtn);
    rulesBody.append(rulesToolbar);
    const rulesSaveBtn = kit.createButton({
      label: state.saving === "rules" ? "保存中…" : "保存权限规则",
      variant: "primary",
      size: "sm",
      loading: state.saving === "rules",
      disabled: Boolean(state.saving) || !state.rulesDirty || hasRuleIssue(),
      onClick: () => void saveRules()
    });
    contentDisposers.push(() => rulesSaveBtn.dispose?.());
    const syncRulesLiveState = () => {
      rulesDirtyBadge.style.display = state.rulesDirty ? "" : "none";
      setButtonDisabled(rulesSaveBtn, Boolean(state.saving) || !state.rulesDirty || hasRuleIssue());
      updateFooter();
      updateSimulation();
    };
    const ruleRows = [];
    if (state.rules.length === 0) {
      const emptyWrap = createNode(doc, "div", "ekdp-ac-empty-box");
      const emptyEl = kit.createEmptyState({
        title: "暂无自定义权限规则",
        description: "未配置时沿用默认权限。试试 read 或 write(src/*)，然后在下方输入示例。"
      });
      contentDisposers.push(() => emptyEl.dispose?.());
      emptyWrap.append(emptyEl);
      rulesBody.append(emptyWrap);
    } else {
      const headRow = createNode(doc, "div", "ekdp-ac-rule-head");
      headRow.setAttribute("aria-hidden", "true");
      for (const label of ["决策", "模式表达式", "作用域", "说明", ""]) {
        const cell = doc.createElement("span");
        cell.textContent = label;
        headRow.append(cell);
      }
      rulesBody.append(headRow);
      const listEl = createNode(doc, "div", "ekdp-ac-rule-list ekdp-p-col");
      const scopeKeys = SCOPES.map((item) => item.value);
      const decisionKeys = DECISIONS.map((item) => item.value);
      for (const [index, rule] of state.rules.entries()) {
        const row = createNode(doc, "div", "ekdp-ac-rule-row");
        ruleRows.push(row);
        const decisionOptions = decisionKeys.includes(rule.decision) ? DECISIONS : [...DECISIONS, { value: rule.decision, label: `${rule.decision}（原值）` }];
        const scopeOptions = scopeKeys.includes(rule.scope) ? SCOPES : [...SCOPES, { value: rule.scope, label: `${rule.scope}（原值）` }];
        const decisionCell = createNode(doc, "div", "ekdp-ac-rule-decision");
        const decisionSelect = kit.createSelect({
          value: rule.decision,
          options: decisionOptions,
          disabled: Boolean(state.saving),
          ariaLabel: "权限决策",
          onChange: (val) => {
            rule.decision = val;
            refreshRulesDirty();
            state.rulesNotice = null;
            syncRulesLiveState();
          }
        });
        contentDisposers.push(() => decisionSelect.dispose?.());
        decisionCell.append(decisionSelect);
        const initialIssue = validateRulePattern(rule.pattern);
        const extraKeys = Object.keys(rule.rest || {});
        const meta = createNode(doc, "div", "ekdp-ac-rule-meta ekdp-p-row ekdp-p-wrap");
        const issueEl = createNode(doc, "p", "ekdp-ac-issue");
        issueEl.hidden = !initialIssue;
        issueEl.textContent = initialIssue || "";
        if (extraKeys.length > 0) {
          const extraNote = createNode(doc, "span", "ekdp-ac-rule-extra", `保留扩展字段：${extraKeys.join("、")}`);
          meta.append(extraNote);
        }
        meta.append(issueEl);
        meta.hidden = extraKeys.length === 0 && !initialIssue;
        const patternCell = createNode(doc, "div", "ekdp-ac-rule-pattern");
        const patternInput = kit.createInput({
          value: rule.pattern,
          placeholder: "例如 bash(rm -rf*)",
          disabled: Boolean(state.saving),
          ariaLabel: "模式表达式",
          onInput: (val) => {
            rule.pattern = val;
            refreshRulesDirty();
            state.rulesNotice = null;
            const nextIssue = validateRulePattern(val);
            issueEl.hidden = !nextIssue;
            issueEl.textContent = nextIssue || "";
            meta.hidden = extraKeys.length === 0 && !nextIssue;
            patternInput.classList.toggle("ekdp-ac-invalid-input", Boolean(nextIssue));
            if (nextIssue) patternInput.setAttribute("aria-invalid", "true");
            else patternInput.removeAttribute("aria-invalid");
            syncRulesLiveState();
          }
        });
        if (initialIssue) {
          patternInput.classList.add("ekdp-ac-invalid-input");
          patternInput.setAttribute("aria-invalid", "true");
        }
        contentDisposers.push(() => patternInput.dispose?.());
        patternCell.append(patternInput);
        const scopeCell = createNode(doc, "div", "ekdp-ac-rule-scope");
        const scopeSelect = kit.createSelect({
          value: rule.scope,
          options: scopeOptions,
          disabled: Boolean(state.saving),
          ariaLabel: "作用域",
          onChange: (val) => {
            rule.scope = val;
            refreshRulesDirty();
            state.rulesNotice = null;
            syncRulesLiveState();
          }
        });
        contentDisposers.push(() => scopeSelect.dispose?.());
        scopeCell.append(scopeSelect);
        const reasonCell = createNode(doc, "div", "ekdp-ac-rule-reason");
        const reasonInput = kit.createInput({
          value: rule.reason,
          placeholder: "说明（可选）",
          disabled: Boolean(state.saving),
          ariaLabel: "规则说明",
          onInput: (val) => {
            rule.reason = val;
            refreshRulesDirty();
            state.rulesNotice = null;
            syncRulesLiveState();
          }
        });
        contentDisposers.push(() => reasonInput.dispose?.());
        reasonCell.append(reasonInput);
        const delBtn = doc.createElement("button");
        delBtn.type = "button";
        delBtn.className = "ekdp-ac-icon-btn is-danger ekdp-ac-rule-remove";
        delBtn.disabled = Boolean(state.saving);
        delBtn.setAttribute("aria-label", "删除这条规则");
        delBtn.title = "删除这条规则";
        delBtn.append(createSvgIcon(doc, "trash"));
        const onDelete = () => {
          state.rules = state.rules.filter((item) => item.id !== rule.id);
          refreshRulesDirty();
          state.rulesNotice = null;
          render();
        };
        delBtn.addEventListener("click", onDelete);
        contentDisposers.push(() => delBtn.removeEventListener("click", onDelete));
        const controls = createNode(doc, "div", "ekdp-ac-rule-controls");
        for (const [offset, label] of [[-1, "上移"], [1, "下移"]]) {
          const move = kit.createButton({
            label,
            variant: "ghost",
            size: "sm",
            disabled: Boolean(state.saving) || !state.rules[index + offset],
            onClick: () => {
              const other = index + offset;
              [state.rules[index], state.rules[other]] = [state.rules[other], state.rules[index]];
              refreshRulesDirty();
              state.focusRule = { id: rule.id, offset };
              render();
            }
          });
          contentDisposers.push(() => move.dispose?.());
          controls.append(move);
          const nextOffset = state.rules[index + state.focusRule?.offset] ? state.focusRule?.offset : -state.focusRule?.offset;
          if (state.focusRule?.id === rule.id && nextOffset === offset) {
            queueMicrotask(() => {
              if (!disposed && move.isConnected) move.focus();
            });
            state.focusRule = null;
          }
        }
        controls.append(delBtn);
        row.append(decisionCell, patternCell, scopeCell, reasonCell, controls, meta);
        listEl.append(row);
      }
      rulesBody.append(listEl);
    }
    const rulesHint = createNode(doc, "p", "ekdp-ac-hint", "模式表达式填写工具名，或「工具名(参数匹配)」，例如 read、bash(rm -rf*)、write(src/*)。");
    rulesBody.append(rulesHint);
    const simulationResult = createNode(doc, "p", "ekdp-ac-hint");
    simulationResult.setAttribute("role", "status");
    function updateSimulation() {
      const match = simulateRules(state.rules, state.simulation);
      for (const [index, row] of ruleRows.entries()) row.classList.toggle("is-rule-match", match?.index === index);
      if (!match) simulationResult.textContent = "只模拟列表中的规则。未命中时由宿主权限流程决定。";
      else if (match.error) simulationResult.textContent = `第 ${match.error.position + 1} 个字符：${match.error.message}`;
      else if (match.index < 0) simulationResult.textContent = "未命中，交由宿主权限流程。";
      else simulationResult.textContent = `命中第 ${match.index + 1} 条 · ${{ allow: "放行", ask: "确认", deny: "拦截" }[match.decision] ?? match.decision}`;
    }
    const simulationInput = kit.createInput({
      ariaLabel: "模拟命令或工具调用",
      placeholder: "例如 write(src/index.js)",
      value: state.simulation,
      onInput: (value) => {
        state.simulation = value;
        updateSimulation();
      }
    });
    contentDisposers.push(() => simulationInput.dispose?.());
    rulesBody.append(createNode(doc, "h5", "ekdp-ac-card-title", "试一试权限规则"), simulationInput, simulationResult);
    updateSimulation();
    const rulesFootLeft = createNode(doc, "div", "ekdp-ac-foot-left ekdp-p-wrap");
    const status = createNode(doc, "span", "ekdp-ac-status");
    status.setAttribute("role", "status");
    rulesFootLeft.append(status);
    const rulesFootRight = createNode(doc, "div", "ekdp-ac-foot-right ekdp-p-wrap");
    const resetRulesBtn = kit.createButton({
      label: "放弃修改",
      variant: "ghost",
      size: "sm",
      onClick: () => {
        restoreRulesDraft();
        state.banner = null;
        state.rulesNotice = null;
        render();
      }
    });
    contentDisposers.push(() => resetRulesBtn.dispose?.());
    rulesFootRight.append(resetRulesBtn);
    function updateFooter() {
      const notice = state.rulesNotice;
      status.className = `ekdp-ac-status is-${notice?.tone ?? "neutral"}`;
      status.textContent = notice?.text ?? (state.rulesDirty ? "未保存" : "");
      setButtonDisabled(resetRulesBtn, Boolean(state.saving) || !state.rulesDirty);
    }
    updateFooter();
    rulesFootRight.append(rulesSaveBtn);
    const rulesFoot = createNode(doc, "div", "ekdp-ac-foot-bar ekdp-p-row ekdp-p-wrap ekdp-p-between");
    rulesFoot.append(rulesFootLeft, rulesFootRight);
    const rulesCard = kit.createCard({ body: rulesBody, footer: rulesFoot });
    rulesCard.classList.add("ekdp-ac-card");
    contentDisposers.push(() => rulesCard.dispose?.());
    root.append(rulesCard);
  }
  mountDisposers.push(subscribeToChanges("rules", panelId, () => void refreshAll({ silent: true })));
  hostEl.append(root);
  render();
  void refreshAll();
  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    reads.invalidate();
    disposeAllIn(contentDisposers);
    disposeAllIn(mountDisposers);
    root.remove();
    releaseStyles();
  };
  return { dispose: cleanup, refresh: refreshAll };
}

// plugins/agent-config-src/src/entry/renderer.js
async function activate(ctx) {
  let disposed = false;
  const disposers = [];
  const activeSlotCleanups = /* @__PURE__ */ new Set();
  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    disposeAllIn(disposers);
    for (const release of Array.from(activeSlotCleanups)) {
      try {
        release();
      } catch {
      }
    }
    activeSlotCleanups.clear();
  };
  ctx.onDispose?.(cleanup);
  if (disposed) return cleanup;
  const trackSlotCleanup = (fn) => {
    const wrapped = () => {
      activeSlotCleanups.delete(wrapped);
      fn();
    };
    activeSlotCleanups.add(wrapped);
    return wrapped;
  };
  if (typeof ctx.ui?.mountSettingsSlot === "function") {
    try {
      const subagentHandle = ctx.ui.mountSettingsSlot("agent-subagent", (el) => {
        if (disposed) return;
        return trackSlotCleanup(mountSubagentSection(ctx, el, {
          sectionHeading: "子智能体模型池与运行上限",
          description: "为分派出去的小任务选模型。"
        }).dispose);
      });
      if (disposed) subagentHandle?.dispose?.();
      else if (subagentHandle) disposers.push(() => subagentHandle.dispose?.());
    } catch (err) {
      ctx.log?.("warn", `挂载 agent-subagent 设置槽位失败：${errorMessage(err)}`);
    }
    if (disposed) return cleanup;
    try {
      const permissionsHandle = ctx.ui.mountSettingsSlot("agent-permissions", (el) => {
        if (disposed) return;
        return trackSlotCleanup(mountPermissionsSection(ctx, el, {
          sectionHeading: "权限规则与危险命令防护",
          description: "决定什么时候需要你点允许。"
        }).dispose);
      });
      if (disposed) permissionsHandle?.dispose?.();
      else if (permissionsHandle) disposers.push(() => permissionsHandle.dispose?.());
    } catch (err) {
      ctx.log?.("warn", `挂载 agent-permissions 设置槽位失败：${errorMessage(err)}`);
    }
  }
  if (disposed) return cleanup;
  if (ctx.commands && typeof ctx.commands.register === "function") {
    try {
      await ctx.commands.register(OPEN_COMMAND_ID, {
        title: "打开智能体与权限配置",
        run: async () => {
          if (disposed) return;
          if (typeof ctx.ui?.openSettings === "function") {
            await ctx.ui.openSettings("agent");
          }
        }
      });
      const unregister = () => {
        void ctx.commands?.unregister?.(OPEN_COMMAND_ID)?.catch?.(() => {
        });
      };
      if (disposed) unregister();
      else disposers.push(unregister);
    } catch (err) {
      ctx.log?.("warn", `注册命令 ${OPEN_COMMAND_ID} 失败：${errorMessage(err)}`);
    }
  }
  return cleanup;
}
async function renderSettings(ctx, element) {
  const doc = element.ownerDocument || document;
  const kit = ctx.ui.kit;
  const releaseStyles = acquireStyles(element);
  const disposers = [];
  let disposed = false;
  const page = createNode(doc, "div", "ekdp-ac-page ekdp-p-root");
  page.dataset.ekdpPlugin = PLUGIN_ID;
  const stopTheme = observeTheme(ctx, page);
  disposers.push(stopTheme);
  const header = createNode(doc, "header", "ekdp-ac-page-header ekdp-p-wrap ekdp-p-between");
  const heading = createNode(doc, "div", "ekdp-ac-page-heading ekdp-p-col");
  const title = createNode(doc, "h2", "ekdp-ac-page-title", "智能体与权限配置");
  const subtitle = createNode(doc, "p", "ekdp-ac-page-subtitle", "为分派出去的小任务选模型，决定什么时候需要你点允许。");
  heading.append(title, subtitle);
  const actions = createNode(doc, "div", "ekdp-ac-page-actions ekdp-p-wrap");
  let subagentHandle = null;
  let permissionsHandle = null;
  const refreshAllBtn = kit.createButton({
    label: "刷新全部",
    variant: "secondary",
    size: "sm",
    onClick: () => {
      void subagentHandle?.refresh?.();
      void permissionsHandle?.refresh?.();
    }
  });
  disposers.push(() => refreshAllBtn.dispose?.());
  actions.append(refreshAllBtn);
  const topButtons = [refreshAllBtn];
  const busySections = /* @__PURE__ */ new Set();
  const syncBusy = (section) => (busy) => {
    if (busy) busySections.add(section);
    else busySections.delete(section);
    for (const button of topButtons) setButtonDisabled(button, busySections.size > 0);
  };
  if (typeof ctx.ui?.openSettings === "function") {
    const openAgentTabBtn = kit.createButton({
      label: "前往智能体设置页",
      variant: "ghost",
      size: "sm",
      onClick: () => {
        void ctx.ui.openSettings("agent").catch(() => {
        });
      }
    });
    disposers.push(() => openAgentTabBtn.dispose?.());
    actions.append(openAgentTabBtn);
    topButtons.push(openAgentTabBtn);
  }
  header.append(heading, actions);
  const subagentSlot = doc.createElement("div");
  const divider = createNode(doc, "hr", "ekdp-ac-divider");
  const permissionsSlot = doc.createElement("div");
  page.append(header, subagentSlot, divider, permissionsSlot);
  element.append(page);
  subagentHandle = mountSubagentSection(ctx, subagentSlot, {
    settings: true,
    sectionHeading: "子代理配置",
    description: "配置子代理可用模型池、默认模型、优先级顺位、运行时限与单轮步数上限。",
    refreshLabel: "刷新子代理配置",
    onBusyChange: syncBusy("pool")
  });
  permissionsHandle = mountPermissionsSection(ctx, permissionsSlot, {
    settings: true,
    sectionHeading: "权限规则",
    description: "管理危险命令防护开关与工具调用权限规则，写入均受版本校验保护。",
    refreshLabel: "刷新权限配置",
    onBusyChange: syncBusy("rules")
  });
  disposers.push(
    () => subagentHandle?.dispose?.(),
    () => permissionsHandle?.dispose?.()
  );
  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    disposeAllIn(disposers);
    page.remove();
    releaseStyles();
  };
  ctx.onDispose?.(cleanup);
  return cleanup;
}
export {
  OPEN_COMMAND_ID,
  PLUGIN_ID,
  activate,
  renderSettings
};

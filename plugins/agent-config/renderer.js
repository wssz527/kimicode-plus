export const PLUGIN_ID = "kimicode-plus.agent-config";
export const OPEN_COMMAND_ID = "kimicode-plus.agent-config.open";

const STYLE_ATTR = "data-ekdp-ac-styles";
const STYLE_SCOPE = "renderer";
const SYNC_EVENT = "ekdp-ac:state-changed";

const TIMEOUT_MIN = 1;
const TIMEOUT_MAX = 120;
const STEPS_MIN = 1;
const STEPS_MAX = 5000;

const CONFLICT_MESSAGE = "配置已被其他操作更新，请先刷新再保存";
const READBACK_MISMATCH_MESSAGE = "官方核心读回的值与刚提交的不一致，可能被当前版本忽略。请核对后再修改其他项。";

const TIMING = {
  derive: {
    label: "下次派生",
    tone: "info",
    note: "已有的子代理保持旧值，新派生的子代理使用新配置。",
  },
  turn: {
    label: "下一轮",
    tone: "neutral",
    note: "当前回合继续使用旧上限，下一轮开始生效。",
  },
  now: {
    label: "即时生效",
    tone: "success",
    note: "保存后下一次权限判定立即使用新配置，运行中的会话也适用。",
  },
};

const DECISIONS = [
  { value: "allow", label: "允许" },
  { value: "ask", label: "询问" },
  { value: "deny", label: "拒绝" },
];

const SCOPES = [
  { value: "user", label: "用户级" },
  { value: "project", label: "项目级" },
];

const CAPABILITY_LABELS = {
  image_in: "图片",
  video_in: "视频",
  tool_use: "工具",
  thinking: "思考",
  always_thinking: "始终思考",
};

const AC_STYLES = `
.ekdp-ac-page {
  container-type: inline-size; color: var(--ekdp-text); font-family: var(--ekdp-font-ui);
  font-size: var(--ekdp-text-sm); line-height: 1.5; display: flex; flex-direction: column;
  gap: var(--ekdp-space-4); width: 100%; box-sizing: border-box;
}
.ekdp-ac-page *, .ekdp-ac-page *::before, .ekdp-ac-page *::after { box-sizing: border-box; }
.ekdp-ac-page-header {
  display: flex; align-items: flex-start; gap: var(--ekdp-space-3); padding-bottom: var(--ekdp-space-3);
  border-bottom: 1px solid var(--ekdp-line);
}
.ekdp-ac-page-heading { gap: 4px; min-width: 0; flex: 1 1 240px; }
.ekdp-ac-page-title { margin: 0; font-size: 16px; font-weight: 600; color: var(--ekdp-text); }
.ekdp-ac-page-subtitle { margin: 0; font-size: var(--ekdp-text-xs); line-height: 1.5; color: var(--ekdp-text-secondary); }
.ekdp-ac-page-actions { display: inline-flex; align-items: center; gap: var(--ekdp-space-2); }
.ekdp-ac-divider { height: 1px; background: var(--ekdp-line); border: 0; margin: var(--ekdp-space-1) 0; }
.ekdp-ac-root {
  container-type: inline-size; color: var(--ekdp-text); font-family: var(--ekdp-font-ui);
  font-size: var(--ekdp-text-sm); line-height: 1.5; display: flex; flex-direction: column;
  gap: var(--ekdp-space-3); width: 100%; box-sizing: border-box; outline: none;
}
.ekdp-ac-root *, .ekdp-ac-root *::before, .ekdp-ac-root *::after { box-sizing: border-box; }
.ekdp-ac-section-head {
  display: flex; align-items: center; justify-content: space-between; gap: var(--ekdp-space-2); flex-wrap: wrap;
}
.ekdp-ac-section-title { margin: 0; font-size: var(--ekdp-text-md); font-weight: 600; color: var(--ekdp-text); }
.ekdp-ac-card { width: 100%; }
.ekdp-ac-card .ekdp-kit-card-body { display: flex; flex-direction: column; gap: var(--ekdp-space-3); }
.ekdp-ac-card .ekdp-kit-card-foot { justify-content: space-between; flex-wrap: wrap; }
.ekdp-ac-card-head { gap: var(--ekdp-space-2); }
.ekdp-ac-card-title-group { display: inline-flex; align-items: center; gap: var(--ekdp-space-2); min-width: 0; }
.ekdp-ac-card-title { margin: 0; font-size: var(--ekdp-text-md); font-weight: 600; color: var(--ekdp-text); }
.ekdp-ac-purpose { margin: 0; font-size: var(--ekdp-text-xs); line-height: 1.5; color: var(--ekdp-text-secondary); }
.ekdp-ac-toolbar { gap: var(--ekdp-space-2); }
.ekdp-ac-toolbar-label { font-size: var(--ekdp-text-xs); font-weight: 500; color: var(--ekdp-text-secondary); }
.ekdp-ac-toolbar-actions { display: inline-flex; align-items: center; gap: var(--ekdp-space-1); }
.ekdp-ac-pool-list { gap: 6px; }
.ekdp-ac-pool-card {
  position: relative; display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 10px;
  align-items: center; padding: 8px 10px; border: 1px solid var(--ekdp-line);
  border-radius: var(--ekdp-radius-md); background: var(--ekdp-bg-secondary);
  transition: border-color 120ms ease, background-color 120ms ease, opacity 120ms ease, box-shadow 120ms ease;
}
.ekdp-ac-pool-card:hover { border-color: var(--ekdp-border); }
.ekdp-ac-pool-card:focus-visible { outline: none; box-shadow: 0 0 0 2px color-mix(in srgb, var(--ekdp-accent) 45%, transparent); }
.ekdp-ac-pool-card.is-default { border-color: color-mix(in srgb, var(--ekdp-accent) 38%, var(--ekdp-line)); }
.ekdp-ac-pool-card.is-dragging { opacity: 0.45; border-style: dashed; border-color: var(--ekdp-accent); }
.ekdp-ac-pool-card.is-drop-before {
  border-color: var(--ekdp-accent);
  background: color-mix(in srgb, var(--ekdp-accent) 10%, var(--ekdp-bg-secondary));
  box-shadow: 0 -2px 0 0 var(--ekdp-accent);
}
.ekdp-ac-pool-card.is-drop-after {
  border-color: var(--ekdp-accent);
  background: color-mix(in srgb, var(--ekdp-accent) 10%, var(--ekdp-bg-secondary));
  box-shadow: 0 2px 0 0 var(--ekdp-accent);
}
.ekdp-ac-pool-handle { display: inline-flex; align-items: center; gap: 6px; flex: none; }
.ekdp-ac-grip {
  display: inline-grid; place-items: center; width: 18px; height: 24px; color: var(--ekdp-text-muted);
  cursor: grab; user-select: none;
}
.ekdp-ac-pool-card:hover .ekdp-ac-grip { color: var(--ekdp-text-secondary); }
.ekdp-ac-grip:active { cursor: grabbing; color: var(--ekdp-text); }
.ekdp-ac-rank {
  display: inline-grid; place-items: center; min-width: 22px; height: 22px; padding: 0 6px;
  border: 1px solid var(--ekdp-line); border-radius: var(--ekdp-radius-sm); background: var(--ekdp-surface);
  color: var(--ekdp-text); font-family: var(--ekdp-font-mono); font-size: 11px; font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.ekdp-ac-pool-card:first-child .ekdp-ac-rank {
  border-color: color-mix(in srgb, var(--ekdp-accent) 45%, transparent);
  background: color-mix(in srgb, var(--ekdp-accent) 14%, transparent); color: var(--ekdp-accent);
}
.ekdp-ac-pool-fields {
  display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); gap: 8px; min-width: 0;
  align-items: center;
}
.ekdp-ac-pool-model, .ekdp-ac-pool-desc { min-width: 0; width: 100%; }
.ekdp-ac-pool-model .ekdp-kit-select { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ekdp-ac-pool-actions { display: inline-flex; align-items: center; gap: 4px; flex: none; }
.ekdp-ac-default-btn { min-width: 58px; }
.ekdp-ac-icon-btn {
  display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; padding: 0;
  border: 1px solid transparent; border-radius: var(--ekdp-radius-sm); background: transparent;
  color: var(--ekdp-text-secondary); cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
}
.ekdp-ac-icon-btn:hover:not(:disabled) { background: var(--ekdp-hover); color: var(--ekdp-text); }
.ekdp-ac-icon-btn:focus-visible { outline: none; box-shadow: 0 0 0 2px color-mix(in srgb, var(--ekdp-accent) 45%, transparent); }
.ekdp-ac-icon-btn:disabled { opacity: 0.35; cursor: not-allowed; }
.ekdp-ac-icon-btn.is-danger:hover:not(:disabled) {
  background: color-mix(in srgb, var(--ekdp-danger) 14%, transparent); color: var(--ekdp-danger);
}
.ekdp-ac-number-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--ekdp-space-3); }
.ekdp-ac-number-row { gap: var(--ekdp-space-2); }
.ekdp-ac-number-input-wrap { display: inline-flex; align-items: center; gap: 6px; }
.ekdp-ac-number-input { width: 108px !important; font-family: var(--ekdp-font-mono); font-variant-numeric: tabular-nums; }
.ekdp-ac-unit { font-size: var(--ekdp-text-xs); color: var(--ekdp-text-secondary); white-space: nowrap; }
.ekdp-ac-rule-head {
  display: grid; grid-template-columns: 92px minmax(0, 1.3fr) 96px minmax(0, 1fr) 28px; gap: 8px;
  padding: 0 0 6px; border-bottom: 1px solid var(--ekdp-line); font-size: 11px; font-weight: 500;
  color: var(--ekdp-text-muted);
}
.ekdp-ac-rule-row {
  display: grid; grid-template-columns: 92px minmax(0, 1.3fr) 96px minmax(0, 1fr) 28px;
  grid-template-areas: "decision pattern scope reason remove"; gap: 8px; align-items: center; padding: 8px 0;
  border-bottom: 1px solid var(--ekdp-line);
}
.ekdp-ac-rule-row:last-child { border-bottom: 0; }
.ekdp-ac-rule-decision { grid-area: decision; }
.ekdp-ac-rule-pattern { grid-area: pattern; }
.ekdp-ac-rule-pattern .ekdp-kit-input { font-family: var(--ekdp-font-mono); }
.ekdp-ac-rule-scope { grid-area: scope; }
.ekdp-ac-rule-reason { grid-area: reason; }
.ekdp-ac-rule-remove { grid-area: remove; justify-self: end; }
.ekdp-ac-rule-meta { grid-column: 1 / -1; gap: var(--ekdp-space-2); }
.ekdp-ac-rule-extra { font-size: 11px; color: var(--ekdp-text-muted); }
.ekdp-ac-hint { margin: 0; font-size: var(--ekdp-text-xs); line-height: 1.5; color: var(--ekdp-text-muted); }
.ekdp-ac-inline-link {
  display: inline; padding: 0; border: 0; background: none; color: var(--ekdp-accent); font: inherit;
  text-decoration: underline; text-underline-offset: 2px; cursor: pointer;
}
.ekdp-ac-inline-link:hover { opacity: 0.85; }
.ekdp-ac-issue {
  margin: 0; padding: 6px 9px; border-radius: var(--ekdp-radius-sm);
  background: color-mix(in srgb, var(--ekdp-danger) 12%, transparent); color: var(--ekdp-danger);
  font-size: var(--ekdp-text-xs); line-height: 1.45; width: 100%;
}
.ekdp-ac-banner {
  display: flex; align-items: flex-start; justify-content: space-between; gap: var(--ekdp-space-2);
  padding: 8px 10px; border: 1px solid var(--ekdp-line); border-radius: var(--ekdp-radius-md);
  font-size: var(--ekdp-text-xs); line-height: 1.45;
}
.ekdp-ac-banner-copy { gap: 2px; min-width: 0; flex: 1 1 auto; }
.ekdp-ac-banner-title { font-weight: 600; }
.ekdp-ac-banner-actions { display: inline-flex; align-items: center; gap: 6px; flex: none; }
.ekdp-ac-banner.is-error {
  border-color: color-mix(in srgb, var(--ekdp-danger) 38%, transparent);
  background: color-mix(in srgb, var(--ekdp-danger) 10%, transparent); color: var(--ekdp-danger);
}
.ekdp-ac-banner.is-warning {
  border-color: color-mix(in srgb, var(--ekdp-warning) 42%, transparent);
  background: color-mix(in srgb, var(--ekdp-warning) 11%, transparent); color: var(--ekdp-warning);
}
.ekdp-ac-banner.is-success {
  border-color: color-mix(in srgb, var(--ekdp-success) 38%, transparent);
  background: color-mix(in srgb, var(--ekdp-success) 10%, transparent); color: var(--ekdp-success);
}
.ekdp-ac-foot-bar { width: 100%; gap: var(--ekdp-space-2); }
.ekdp-ac-foot-left { display: inline-flex; align-items: center; gap: var(--ekdp-space-2); }
.ekdp-ac-foot-right { display: inline-flex; align-items: center; gap: var(--ekdp-space-2); }
.ekdp-ac-status { font-size: var(--ekdp-text-xs); color: var(--ekdp-text-secondary); }
.ekdp-ac-status.is-success { color: var(--ekdp-success); }
.ekdp-ac-status.is-warning { color: var(--ekdp-warning); }
.ekdp-ac-status.is-error { color: var(--ekdp-danger); }
.ekdp-ac-empty-box .ekdp-kit-empty { padding: var(--ekdp-space-4) var(--ekdp-space-3); }
.ekdp-ac-empty-box .ekdp-kit-empty-title { font-size: var(--ekdp-text-sm); }
.ekdp-ac-invalid-input { border-color: var(--ekdp-danger) !important; }
@container (max-width: 560px) {
  .ekdp-ac-number-grid { grid-template-columns: minmax(0, 1fr); }
  .ekdp-ac-pool-card { grid-template-columns: auto minmax(0, 1fr); align-items: start; }
  .ekdp-ac-pool-fields { grid-template-columns: minmax(0, 1fr); gap: 6px; }
  .ekdp-ac-pool-actions { grid-column: 1 / -1; justify-content: flex-end; padding-top: 2px; }
  .ekdp-ac-rule-head { display: none; }
  .ekdp-ac-rule-row {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) 28px;
    grid-template-areas: "decision scope remove"
      "pattern pattern pattern"
      "reason reason reason";
  }
}
@media (prefers-reduced-motion: reduce) {
  .ekdp-ac-pool-card, .ekdp-ac-icon-btn { transition: none !important; }
}
`;

const styleRefsByDoc = globalThis[Symbol.for(`${PLUGIN_ID}.styles`)] ??= new WeakMap();
let rowSeq = 0;
let panelSeq = 0;

function createNode(doc, tag, className, text) {
  const node = doc.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function nextRowId(prefix) {
  rowSeq += 1;
  return `${prefix}-${rowSeq}`;
}

function nextPanelId(settings) {
  panelSeq += 1;
  return `${settings ? "settings" : "slot"}-${panelSeq}`;
}

function acquireStyles(doc) {
  const targetDoc = doc || (typeof document !== "undefined" ? document : null);
  if (!targetDoc || !targetDoc.head) return () => {};
  let entry = styleRefsByDoc.get(targetDoc);
  if (!entry) {
    let styleEl = targetDoc.head.querySelector(`style[${STYLE_ATTR}="${STYLE_SCOPE}"]`);
    if (!styleEl) {
      styleEl = targetDoc.createElement("style");
      styleEl.setAttribute(STYLE_ATTR, STYLE_SCOPE);
      styleEl.textContent = AC_STYLES;
      targetDoc.head.append(styleEl);
    }
    entry = { el: styleEl, count: 0 };
    styleRefsByDoc.set(targetDoc, entry);
  }
  entry.count += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const current = styleRefsByDoc.get(targetDoc);
    if (!current) return;
    current.count -= 1;
    if (current.count <= 0) {
      current.el.remove();
      styleRefsByDoc.delete(targetDoc);
    }
  };
}

function observeTheme(ctx, root) {
  const applyTheme = (theme) => {
    const scheme = theme?.scheme === "dark" ? "dark" : "light";
    root.dataset.ekdpScheme = scheme;
    root.dataset.colorScheme = scheme;
  };
  applyTheme(ctx.ui?.theme?.());
  const themeSub = ctx.ui?.onThemeChange?.(applyTheme);
  return () => themeSub?.dispose?.();
}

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
      [5.5, 3.5], [10.5, 3.5],
      [5.5, 8], [10.5, 8],
      [5.5, 12.5], [10.5, 12.5],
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

function normalizeModelOptions(payload) {
  const items = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object" && Array.isArray(payload.items)
      ? payload.items
      : [];
  const out = [];
  const seen = new Set();
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const full = String(raw.model || raw.id || "").trim();
    if (!full) continue;
    const declared = String(raw.provider || "").trim();
    const slashIdx = full.indexOf("/");
    const splitProvider = slashIdx > 0 && slashIdx < full.length - 1 ? full.slice(0, slashIdx) : "";
    const splitModel = slashIdx > 0 && slashIdx < full.length - 1 ? full.slice(slashIdx + 1) : full;
    const provider = declared || splitProvider;
    const model = declared && full.startsWith(`${declared}/`) ? full.slice(declared.length + 1) : splitModel;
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
      label: labelParts.join(" · "),
    });
  }
  out.sort((a, b) => a.displayName.localeCompare(b.displayName, "zh-Hans-CN"));
  return out;
}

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

function validateRulePattern(pattern) {
  const trimmed = String(pattern ?? "").trim();
  if (!trimmed) return "填写工具名或匹配表达式。";
  const open = trimmed.indexOf("(");
  const close = trimmed.indexOf(")");
  if (open === -1) {
    if (close !== -1) return "存在未配对的右括号。";
    if (/\s/.test(trimmed)) return "不带参数的工具名不能包含空格；如需匹配参数，请使用 工具名(参数模式) 格式。";
    return null;
  }
  if (open === 0) return "左括号前要写工具名。";
  if (/\s/.test(trimmed.slice(0, open))) return "左括号前的工具名不能包含空格。";
  if (!trimmed.endsWith(")")) return "括号没有闭合。";
  return null;
}

function normalizePoolResponse(raw) {
  const data = raw && typeof raw === "object" ? raw : {};
  const entries = [];
  if (Array.isArray(data.entries)) {
    for (const item of data.entries) {
      if (!item || typeof item !== "object") continue;
      const key = typeof item.key === "string" ? item.key.trim() : "";
      const desc = typeof item.desc === "string"
        ? item.desc
        : (typeof item.description === "string" ? item.description : "");
      if (key || desc) {
        entries.push({ id: nextRowId("pool"), key, desc });
      }
    }
  }
  const timeoutNum = Number(data.timeoutMinutes);
  const stepsNum = Number(data.maxStepsPerTurn);
  return {
    revision: typeof data.revision === "string" ? data.revision : (data.revision != null ? String(data.revision) : ""),
    entries,
    defaultModel: typeof data.defaultModel === "string" ? data.defaultModel.trim() : "",
    timeoutText: Number.isFinite(timeoutNum) && timeoutNum > 0 ? String(Math.round(timeoutNum)) : "",
    stepsText: Number.isFinite(stepsNum) && stepsNum > 0 ? String(Math.round(stepsNum)) : "",
    readbackMatched: data.readbackMatched !== false,
  };
}

function normalizeRulesResponse(raw) {
  const data = raw && typeof raw === "object" ? raw : {};
  const rules = [];
  if (Array.isArray(data.rules)) {
    for (const item of data.rules) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const rest = { ...item };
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
        rest,
      });
    }
  }
  return {
    revision: typeof data.revision === "string" ? data.revision : (data.revision != null ? String(data.revision) : ""),
    rules,
    dangerousCommandGuard: Boolean(data.dangerousCommandGuard),
    readbackMatched: data.readbackMatched !== false,
  };
}

function serializeRuleRow(row) {
  const payload = {
    ...row.rest,
    decision: row.decision,
    scope: row.scope,
    pattern: row.pattern.trim(),
  };
  const reason = row.reason.trim();
  if (reason) payload.reason = reason;
  return payload;
}

function resolveEffectiveDefaultModel(entries, preferredDefault) {
  const keys = entries.map((item) => item.key.trim()).filter(Boolean);
  if (keys.length === 0) return "";
  const trimmedDefault = String(preferredDefault ?? "").trim();
  if (trimmedDefault && keys.includes(trimmedDefault)) return trimmedDefault;
  return keys[0];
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

function buildBanner(doc, kit, disposerBag, { tone, title, message, actionLabel, onAction }) {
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

  if (actionLabel && typeof onAction === "function") {
    const actions = createNode(doc, "div", "ekdp-ac-banner-actions");
    const btn = kit.createButton({
      label: actionLabel,
      variant: tone === "error" ? "danger" : "secondary",
      size: "sm",
      onClick: onAction,
    });
    disposerBag.push(() => btn.dispose?.());
    actions.append(btn);
    box.append(actions);
  }
  return box;
}

function disposeAllIn(bag) {
  for (const fn of bag.splice(0, bag.length)) {
    try {
      fn();
    } catch {
      // ignore cleanup failures
    }
  }
}

function broadcastSync(scope, sourceId, data) {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(SYNC_EVENT, { detail: { scope, sourceId, data } }));
  } catch {
    // ignore event dispatch errors in headless environments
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
    disabled: Boolean(state.saving) || state.loading,
    onClick: () => void refreshAll(),
  });
  disposers.push(() => button.dispose?.());
  header.append(copy, button);
  return header;
}

function mountSubagentSection(ctx, hostEl, options = {}) {
  const doc = hostEl.ownerDocument || document;
  const kit = ctx.ui.kit;
  const panelId = nextPanelId(options.settings);
  const releaseStyles = acquireStyles(doc);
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
    revision: "",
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
    modelOptionsError: null,
    saving: null,
    banner: null,
    poolNotice: null,
    timeoutNotice: null,
    stepsNotice: null,
    draggingId: null,
    dropTarget: null,
    pendingFocusEntryId: null,
  };

  let contentDisposers = [];

  const openProviders = () => {
    if (typeof ctx.ui?.openSettings !== "function") return;
    void ctx.ui.openSettings("providers").catch((err) => {
      if (disposed) return;
      state.modelOptionsError = errorMessage(err);
      render();
    });
  };

  async function fetchModels() {
    try {
      const raw = typeof ctx.models?.list === "function"
        ? await ctx.models.list()
        : await ctx.core.request("models.list");
      if (disposed) return;
      state.modelOptions = normalizeModelOptions(raw);
      state.modelOptionsError = null;
    } catch (err) {
      if (disposed) return;
      state.modelOptionsError = errorMessage(err);
    }
  }

  function applyPoolSnapshot(raw, { preservePoolDraft = false, preserveTimeoutDraft = false, preserveStepsDraft = false } = {}) {
    const snap = normalizePoolResponse(raw);
    state.revision = snap.revision;
    state.loaded = true;
    state.loadError = null;
    state.serverEntryCount = snap.entries.length;
    if (!preservePoolDraft) {
      state.entries = snap.entries;
      state.defaultModel = snap.defaultModel;
      state.poolDirty = false;
    }
    state.timeoutSaved = snap.timeoutText;
    if (!preserveTimeoutDraft) {
      state.timeoutText = snap.timeoutText;
      state.timeoutDirty = false;
    }
    state.stepsSaved = snap.stepsText;
    if (!preserveStepsDraft) {
      state.stepsText = snap.stepsText;
      state.stepsDirty = false;
    }
    return snap;
  }

  async function refreshAll({ silent = false } = {}) {
    if (disposed) return;
    if (!silent) {
      state.loading = !state.loaded;
      state.banner = null;
    }
    try {
      const [poolRaw] = await Promise.all([
        ctx.core.request("agents.pool.get"),
        fetchModels(),
      ]);
      if (disposed) return;
      applyPoolSnapshot(poolRaw);
      state.poolNotice = null;
      state.timeoutNotice = null;
      state.stepsNotice = null;
    } catch (err) {
      if (disposed) return;
      state.loadError = errorMessage(err);
    } finally {
      if (!disposed) {
        state.loading = false;
        render();
      }
    }
  }

  function handleSaveError(sectionKey, err) {
    if (isConflictError(err)) {
      state.banner = {
        tone: "error",
        title: "版本冲突",
        message: CONFLICT_MESSAGE,
        actionLabel: "刷新配置",
        onAction: () => void refreshAll(),
      };
    } else {
      state.banner = {
        tone: "error",
        title: "保存失败",
        message: errorMessage(err),
      };
    }
    if (sectionKey === "pool") state.poolNotice = null;
    if (sectionKey === "timeout") state.timeoutNotice = null;
    if (sectionKey === "steps") state.stepsNotice = null;
  }

  async function savePool() {
    if (disposed || state.saving) return;
    const issue = validatePoolEntries(state.entries);
    if (issue) return;
    state.saving = "pool";
    state.banner = null;
    state.poolNotice = null;
    render();
    try {
      const cleaned = state.entries.map((entry) => ({
        key: entry.key.trim(),
        desc: entry.desc.trim(),
      }));
      const isClearing = cleaned.length === 0;
      const defaultModel = isClearing ? "" : resolveEffectiveDefaultModel(cleaned, state.defaultModel);
      const payload = isClearing
        ? { revision: state.revision, clearPool: true, entries: [] }
        : { revision: state.revision, clearPool: false, entries: cleaned, defaultModel };
      const res = await ctx.core.request("agents.pool.set", payload);
      if (disposed) return;
      const snap = applyPoolSnapshot(res, {
        preservePoolDraft: false,
        preserveTimeoutDraft: state.timeoutDirty,
        preserveStepsDraft: state.stepsDirty,
      });
      broadcastSync("pool", panelId, res);
      if (!snap.readbackMatched) {
        state.banner = {
          tone: "warning",
          title: "读回校验不一致",
          message: READBACK_MISMATCH_MESSAGE,
          actionLabel: "重新读取",
          onAction: () => void refreshAll(),
        };
      } else {
        state.poolNotice = {
          tone: "success",
          text: isClearing
            ? "模型池已清空并读回核对，下次派生后子代理将跟随调用方模型。"
            : `已按当前顺位保存 ${cleaned.length} 个模型（默认：${defaultModel}），下次派生生效。`,
        };
      }
    } catch (err) {
      if (disposed) return;
      handleSaveError("pool", err);
    } finally {
      if (!disposed) {
        state.saving = null;
        render();
      }
    }
  }

  async function saveLimit(field) {
    const { key, requestKey, min, max, unit, effect } = field;
    if (disposed || state.saving) return;
    const value = parseIntInRange(state[`${key}Text`], min, max);
    if (value === null) return;
    state.saving = key;
    state.banner = null;
    state[`${key}Notice`] = null;
    render();
    try {
      const response = await ctx.core.request("agents.pool.set", { revision: state.revision, [requestKey]: value });
      if (disposed) return;
      const snapshot = applyPoolSnapshot(response, {
        preservePoolDraft: state.poolDirty,
        preserveTimeoutDraft: key !== "timeout" && state.timeoutDirty,
        preserveStepsDraft: key !== "steps" && state.stepsDirty,
      });
      broadcastSync("pool", panelId, response);
      if (!snapshot.readbackMatched) {
        state.banner = {
          tone: "warning", title: "读回校验不一致", message: READBACK_MISMATCH_MESSAGE,
          actionLabel: "重新读取", onAction: () => void refreshAll(),
        };
      } else {
        state[`${key}Notice`] = { tone: "success", text: `已保存为 ${value} ${unit}并读回核对，${effect}。` };
      }
    } catch (err) {
      if (!disposed) handleSaveError(key, err);
    } finally {
      if (!disposed) {
        state.saving = null;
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
    const canSave = () => !state.saving && state[dirtyKey] && parseIntInRange(state[textKey], min, max) !== null;
    const save = kit.createButton({
      label: state.saving === key ? "保存中…" : "保存", variant: "primary", size: "sm",
      loading: state.saving === key, disabled: !canSave(), onClick: () => void saveLimit(field),
    });
    const input = kit.createInput({
      type: "number", min, max, step: 1, value: state[textKey], placeholder: `${min}–${max}`,
      disabled: Boolean(state.saving), ariaLabel,
      onInput(next) {
        state[textKey] = next;
        state[dirtyKey] = next.trim() !== state[savedKey];
        state[noticeKey] = null;
        updateIssue();
      },
    });
    function updateIssue() {
      const issue = validateNumberInput(state[savedKey], state[textKey], min, max, unit);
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
        state[textKey] = state[savedKey];
        state[dirtyKey] = false;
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
    const notice = state[noticeKey];
    if (notice) {
      const status = doc.createElement("span");
      status.className = `ekdp-ac-status is-${notice.tone}`;
      status.setAttribute("role", "status");
      status.textContent = notice.text;
      body.append(status);
    }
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
    state.poolDirty = true;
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
          onAction: () => void refreshAll(),
        }),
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
          onAction: () => void refreshAll(),
        }),
      );
    }

    if (state.banner) {
      root.append(buildBanner(doc, kit, contentDisposers, state.banner));
    }

    // --- 1. Subagent Model Pool Card ---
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
    poolDirtyBadge.hidden = !state.poolDirty;
    contentDisposers.push(() => poolDirtyBadge.dispose?.());
    poolTitleGroup.append(poolDirtyBadge);
    poolHead.append(poolTitleGroup);
    poolBody.append(poolHead);

    const poolPurpose = createNode(doc, "p", "ekdp-ac-purpose", "子代理按优先级顺位从模型池中选择模型；可设置默认模型、编辑用途说明，支持拖拽或上下箭头排序。清空后保存将改为跟随调用方模型。");
    poolBody.append(poolPurpose);

    const poolToolbar = createNode(doc, "div", "ekdp-ac-toolbar ekdp-p-row ekdp-p-wrap ekdp-p-between");
    const poolLabel = createNode(doc, "span", "ekdp-ac-toolbar-label", state.entries.length > 0
      ? `池内模型（按优先级从高到低，共 ${state.entries.length} 项）`
      : "池内模型（按优先级从高到低）");
    const poolToolbarActions = createNode(doc, "div", "ekdp-ac-toolbar-actions ekdp-p-wrap");

    const addModelBtn = kit.createButton({
      label: "添加模型",
      variant: "secondary",
      size: "sm",
      disabled: Boolean(state.saving),
      onClick: () => {
        const id = nextRowId("pool");
        state.entries = [...state.entries, { id, key: "", desc: "" }];
        state.poolDirty = true;
        state.poolNotice = null;
        render();
      },
    });
    const clearPoolBtn = kit.createButton({
      label: "清空",
      variant: "ghost",
      size: "sm",
      disabled: Boolean(state.saving) || state.entries.length === 0,
      onClick: () => {
        state.entries = [];
        state.defaultModel = "";
        state.poolDirty = true;
        state.poolNotice = null;
        render();
      },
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
      disabled: Boolean(state.saving) || Boolean(poolIssue),
      onClick: () => void savePool(),
    });
    contentDisposers.push(() => poolSaveBtn.dispose?.());

    const syncPoolLiveState = () => {
      const nextIssue = validatePoolEntries(state.entries);
      poolIssueEl.hidden = !nextIssue;
      poolIssueEl.textContent = nextIssue || "";
      poolDirtyBadge.hidden = !state.poolDirty;
      setButtonDisabled(poolSaveBtn, Boolean(state.saving) || Boolean(nextIssue));
    };

    if (state.entries.length === 0) {
      const emptyWrap = createNode(doc, "div", "ekdp-ac-empty-box");
      if (state.modelOptions.length === 0) {
        const providerAction = typeof ctx.ui?.openSettings === "function"
          ? { label: "打开模型供应商设置", variant: "secondary", size: "sm", onClick: openProviders }
          : undefined;
        const emptyEl = kit.createEmptyState({
          title: "尚未读取到可选模型",
          description: state.modelOptionsError
            ? `读取模型列表失败：${state.modelOptionsError}`
            : "请先在官方「模型供应商」中配置可用模型，再添加到子代理模型池。",
          action: providerAction,
        });
        contentDisposers.push(() => emptyEl.dispose?.());
        emptyWrap.append(emptyEl);
      } else {
        const desc = state.serverEntryCount > 0 && state.poolDirty
          ? "已清空当前列表，点击下方「保存模型池」后生效，子代理将改为跟随调用方的模型。"
          : "当前未配置池内模型，子代理将直接跟随调用方的模型。";
        const emptyEl = kit.createEmptyState({
          title: "模型池为空",
          description: desc,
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
        card.draggable = true;

        const blockDrag = () => { card.draggable = false; };
        const allowDrag = () => { card.draggable = true; };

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
          event.preventDefault();
          const sourceId = state.draggingId || event.dataTransfer?.getData("text/plain");
          const position = state.dropTarget?.id === entry.id ? state.dropTarget.position : "before";
          state.draggingId = null;
          state.dropTarget = null;
          clearDropClasses();
          if (sourceId && sourceId !== entry.id) {
            state.entries = reorderList(state.entries, sourceId, entry.id, position);
            state.poolDirty = true;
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

        card.addEventListener("dragstart", onDragStart);
        card.addEventListener("dragover", onDragOver);
        card.addEventListener("dragleave", onDragLeave);
        card.addEventListener("drop", onDrop);
        card.addEventListener("dragend", onDragEnd);
        card.addEventListener("keydown", onKeyDown);
        contentDisposers.push(() => {
          card.removeEventListener("dragstart", onDragStart);
          card.removeEventListener("dragover", onDragOver);
          card.removeEventListener("dragleave", onDragLeave);
          card.removeEventListener("drop", onDrop);
          card.removeEventListener("dragend", onDragEnd);
          card.removeEventListener("keydown", onKeyDown);
        });

        const handle = createNode(doc, "div", "ekdp-ac-pool-handle");
        const grip = createNode(doc, "span", "ekdp-ac-grip");
        grip.title = "拖动调整优先级顺位（也支持 Alt+↑ / ↓）";
        grip.setAttribute("aria-hidden", "true");
        grip.append(createSvgIcon(doc, "grip"));
        const rank = createNode(doc, "span", "ekdp-ac-rank");
        rank.title = `优先级第 ${index + 1} 位`;
        rank.textContent = String(index + 1);
        handle.append(grip, rank);

        const fields = createNode(doc, "div", "ekdp-ac-pool-fields");

        const modelWrap = createNode(doc, "div", "ekdp-ac-pool-model");
        const selectOptions = [{ value: "", label: "选择模型" }];
        const known = state.modelOptions.some((opt) => opt.key === entry.key);
        if (entry.key && !known) {
          selectOptions.push({ value: entry.key, label: `${entry.key}（当前供应商中找不到这个模型）` });
        }
        for (const opt of state.modelOptions) {
          selectOptions.push({ value: opt.key, label: opt.label });
        }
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
            state.poolDirty = true;
            state.poolNotice = null;
            render();
          },
        });
        contentDisposers.push(() => modelSelect.dispose?.());
        modelWrap.addEventListener("mouseenter", blockDrag);
        modelWrap.addEventListener("mouseleave", allowDrag);
        modelWrap.addEventListener("focusin", blockDrag);
        modelWrap.addEventListener("focusout", allowDrag);
        contentDisposers.push(() => {
          modelWrap.removeEventListener("mouseenter", blockDrag);
          modelWrap.removeEventListener("mouseleave", allowDrag);
          modelWrap.removeEventListener("focusin", blockDrag);
          modelWrap.removeEventListener("focusout", allowDrag);
        });
        modelWrap.append(modelSelect);

        const descWrap = createNode(doc, "div", "ekdp-ac-pool-desc");
        const descInput = kit.createInput({
          value: entry.desc,
          placeholder: "用途说明（例如 日常实现 / 深度审查）",
          disabled: Boolean(state.saving),
          ariaLabel: `${entry.key || "模型"} 的用途说明`,
          onInput: (nextVal) => {
            entry.desc = nextVal;
            if (!state.poolDirty) {
              state.poolDirty = true;
            }
            state.poolNotice = null;
            syncPoolLiveState();
          },
        });
        contentDisposers.push(() => descInput.dispose?.());
        descWrap.addEventListener("mouseenter", blockDrag);
        descWrap.addEventListener("mouseleave", allowDrag);
        descWrap.addEventListener("focusin", blockDrag);
        descWrap.addEventListener("focusout", allowDrag);
        contentDisposers.push(() => {
          descWrap.removeEventListener("mouseenter", blockDrag);
          descWrap.removeEventListener("mouseleave", allowDrag);
          descWrap.removeEventListener("focusin", blockDrag);
          descWrap.removeEventListener("focusout", allowDrag);
        });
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
              state.poolDirty = true;
              state.poolNotice = null;
              render();
            },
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
          state.poolDirty = true;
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
      poolHint.append("支持直接拖拽卡片、点击上下箭头或按 Alt+↑ / ↓ 调整顺位。单个模型的能力与上下文上限请在 ");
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
    if (state.poolNotice) {
      const status = doc.createElement("span");
      status.className = `ekdp-ac-status is-${state.poolNotice.tone}`;
      status.setAttribute("role", "status");
      status.textContent = state.poolNotice.text;
      poolFootLeft.append(status);
    }
    const poolFootRight = createNode(doc, "div", "ekdp-ac-foot-right ekdp-p-wrap");
    if (state.poolDirty) {
      const resetPoolBtn = kit.createButton({
        label: "放弃修改",
        variant: "ghost",
        size: "sm",
        disabled: Boolean(state.saving),
        onClick: () => void refreshAll(),
      });
      contentDisposers.push(() => resetPoolBtn.dispose?.());
      poolFootRight.append(resetPoolBtn);
    }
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
        key: "timeout", requestKey: "timeoutMinutes", title: "子代理超时", ariaLabel: "子代理超时分钟数",
        timing: TIMING.derive, min: TIMEOUT_MIN, max: TIMEOUT_MAX, unit: "分钟", effect: "下次派生生效",
        description: "单个子代理最长运行时间，超时后该子代理会被终止（范围 1–120 分钟）。",
      }),
      renderLimit({
        key: "steps", requestKey: "maxStepsPerTurn", title: "单轮最大步数", ariaLabel: "单轮最大步数",
        timing: TIMING.turn, min: STEPS_MIN, max: STEPS_MAX, unit: "步", effect: "下一轮生效",
        description: "单个回合中智能体最多执行的步骤数，用于防止长任务无限发散（范围 1–5000 步）。",
      }),
    );
    root.append(numberGrid);
  }

  const onSync = (event) => {
    const detail = event?.detail;
    if (!detail || detail.scope !== "pool" || detail.sourceId === panelId || state.saving) return;
    if (detail.data && typeof detail.data === "object") {
      applyPoolSnapshot(detail.data, {
        preservePoolDraft: state.poolDirty,
        preserveTimeoutDraft: state.timeoutDirty,
        preserveStepsDraft: state.stepsDirty,
      });
      render();
    }
  };
  const onOfficialChanged = () => {
    if (state.saving || state.poolDirty || state.timeoutDirty || state.stepsDirty) return;
    void refreshAll({ silent: true });
  };

  if (typeof window !== "undefined") {
    window.addEventListener(SYNC_EVENT, onSync);
    window.addEventListener("ekd:official-config-changed", onOfficialChanged);
    mountDisposers.push(() => {
      window.removeEventListener(SYNC_EVENT, onSync);
      window.removeEventListener("ekd:official-config-changed", onOfficialChanged);
    });
  }

  hostEl.append(root);
  render();
  void refreshAll();

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    disposeAllIn(contentDisposers);
    disposeAllIn(mountDisposers);
    root.remove();
    releaseStyles();
  };

  return { dispose: cleanup, refresh: refreshAll };
}

function mountPermissionsSection(ctx, hostEl, options = {}) {
  const doc = hostEl.ownerDocument || document;
  const kit = ctx.ui.kit;
  const panelId = nextPanelId(options.settings);
  const releaseStyles = acquireStyles(doc);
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
    revision: "",
    rules: [],
    rulesDirty: false,
    dangerousCommandGuard: false,
    saving: null,
    banner: null,
    guardNotice: null,
    rulesNotice: null,
  };

  let contentDisposers = [];

  function applyRulesSnapshot(raw, { preserveRulesDraft = false } = {}) {
    const snap = normalizeRulesResponse(raw);
    state.revision = snap.revision;
    state.loaded = true;
    state.loadError = null;
    state.dangerousCommandGuard = snap.dangerousCommandGuard;
    if (!preserveRulesDraft) {
      state.rules = snap.rules;
      state.rulesDirty = false;
    }
    return snap;
  }

  async function refreshAll({ silent = false } = {}) {
    if (disposed) return;
    if (!silent) {
      state.loading = !state.loaded;
      state.banner = null;
    }
    try {
      const raw = await ctx.core.request("agents.rules.get");
      if (disposed) return;
      applyRulesSnapshot(raw);
      state.guardNotice = null;
      state.rulesNotice = null;
    } catch (err) {
      if (disposed) return;
      state.loadError = errorMessage(err);
    } finally {
      if (!disposed) {
        state.loading = false;
        render();
      }
    }
  }

  function handleSaveError(sectionKey, err) {
    if (isConflictError(err)) {
      state.banner = {
        tone: "error",
        title: "版本冲突",
        message: CONFLICT_MESSAGE,
        actionLabel: "刷新配置",
        onAction: () => void refreshAll(),
      };
    } else {
      state.banner = {
        tone: "error",
        title: "保存失败",
        message: errorMessage(err),
      };
    }
    if (sectionKey === "guard") state.guardNotice = null;
    if (sectionKey === "rules") state.rulesNotice = null;
  }

  async function toggleGuard(nextValue) {
    if (disposed || state.saving) return;
    const previous = state.dangerousCommandGuard;
    state.dangerousCommandGuard = Boolean(nextValue);
    state.saving = "guard";
    state.banner = null;
    state.guardNotice = null;
    render();
    try {
      const res = await ctx.core.request("agents.rules.set", {
        revision: state.revision,
        dangerousCommandGuard: Boolean(nextValue),
      });
      if (disposed) return;
      const snap = applyRulesSnapshot(res, { preserveRulesDraft: state.rulesDirty });
      broadcastSync("rules", panelId, res);
      if (!snap.readbackMatched) {
        state.banner = {
          tone: "warning",
          title: "读回校验不一致",
          message: READBACK_MISMATCH_MESSAGE,
          actionLabel: "重新读取",
          onAction: () => void refreshAll(),
        };
      } else {
        state.guardNotice = {
          tone: "success",
          text: snap.dangerousCommandGuard
            ? "危险命令防护已开启并读回核对，下一次权限判定立即生效。"
            : "危险命令防护已关闭并读回核对，下一次权限判定立即生效。",
        };
      }
    } catch (err) {
      if (disposed) return;
      state.dangerousCommandGuard = previous;
      handleSaveError("guard", err);
    } finally {
      if (!disposed) {
        state.saving = null;
        render();
      }
    }
  }

  async function saveRules() {
    if (disposed || state.saving) return;
    if (state.rules.some((rule) => Boolean(validateRulePattern(rule.pattern)))) return;
    state.saving = "rules";
    state.banner = null;
    state.rulesNotice = null;
    render();
    try {
      const serialized = state.rules.map(serializeRuleRow);
      const res = await ctx.core.request("agents.rules.set", {
        revision: state.revision,
        rules: serialized,
      });
      if (disposed) return;
      const snap = applyRulesSnapshot(res, { preserveRulesDraft: false });
      broadcastSync("rules", panelId, res);
      if (!snap.readbackMatched) {
        state.banner = {
          tone: "warning",
          title: "读回校验不一致",
          message: READBACK_MISMATCH_MESSAGE,
          actionLabel: "重新读取",
          onAction: () => void refreshAll(),
        };
      } else {
        state.rulesNotice = {
          tone: "success",
          text: `已保存 ${serialized.length} 条权限规则并读回核对，下一次权限判定立即生效。`,
        };
      }
    } catch (err) {
      if (disposed) return;
      handleSaveError("rules", err);
    } finally {
      if (!disposed) {
        state.saving = null;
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
          onAction: () => void refreshAll(),
        }),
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
          onAction: () => void refreshAll(),
        }),
      );
    }

    if (state.banner) {
      root.append(buildBanner(doc, kit, contentDisposers, state.banner));
    }

    // --- 1. Dangerous Command Guard Card ---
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
      onChange: (checked) => void toggleGuard(checked),
    });
    contentDisposers.push(() => guardSwitch.dispose?.());
    guardBody.append(guardSwitch);

    if (state.saving === "guard") {
      const status = createNode(doc, "span", "ekdp-ac-status", "正在保存危险命令防护设置…");
      guardBody.append(status);
    } else if (state.guardNotice) {
      const status = doc.createElement("span");
      status.className = `ekdp-ac-status is-${state.guardNotice.tone}`;
      status.setAttribute("role", "status");
      status.textContent = state.guardNotice.text;
      guardBody.append(status);
    }

    const guardCard = kit.createCard({ body: guardBody });
    guardCard.classList.add("ekdp-ac-card");
    contentDisposers.push(() => guardCard.dispose?.());
    root.append(guardCard);

    // --- 2. Tool Permission Rules Card ---
    const hasRuleIssue = () => state.rules.some((rule) => Boolean(validateRulePattern(rule.pattern)));

    const rulesBody = doc.createElement("div");
    const rulesHead = createNode(doc, "div", "ekdp-ac-card-head ekdp-p-row ekdp-p-wrap ekdp-p-between");
    const rulesTitleGroup = createNode(doc, "div", "ekdp-ac-card-title-group ekdp-p-wrap");
    const rulesTitle = createNode(doc, "h4", "ekdp-ac-card-title", "工具权限规则");
    const rulesBadge = kit.createBadge({ label: TIMING.now.label, tone: TIMING.now.tone });
    rulesBadge.title = TIMING.now.note;
    const rulesDirtyBadge = kit.createBadge({ label: "未保存", tone: "warning" });
    rulesDirtyBadge.hidden = !state.rulesDirty;
    contentDisposers.push(() => rulesBadge.dispose?.(), () => rulesDirtyBadge.dispose?.());
    rulesTitleGroup.append(rulesTitle, rulesBadge, rulesDirtyBadge);
    rulesHead.append(rulesTitleGroup);
    rulesBody.append(rulesHead);

    const rulesPurpose = createNode(doc, "p", "ekdp-ac-purpose", "规则按工具名或参数模式决定直接允许、先询问还是拒绝，从上往下逐条判定。保存时完整保留规则原有的扩展字段。");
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
          { id: nextRowId("rule"), decision: "ask", scope: "user", pattern: "", reason: "", rest: {} },
        ];
        state.rulesDirty = true;
        state.rulesNotice = null;
        render();
      },
    });
    contentDisposers.push(() => addRuleBtn.dispose?.());
    rulesToolbar.append(rulesLabel, addRuleBtn);
    rulesBody.append(rulesToolbar);

    const rulesSaveBtn = kit.createButton({
      label: state.saving === "rules" ? "保存中…" : "保存权限规则",
      variant: "primary",
      size: "sm",
      loading: state.saving === "rules",
      disabled: Boolean(state.saving) || hasRuleIssue(),
      onClick: () => void saveRules(),
    });
    contentDisposers.push(() => rulesSaveBtn.dispose?.());

    const syncRulesLiveState = () => {
      rulesDirtyBadge.hidden = !state.rulesDirty;
      setButtonDisabled(rulesSaveBtn, Boolean(state.saving) || hasRuleIssue());
    };

    if (state.rules.length === 0) {
      const emptyWrap = createNode(doc, "div", "ekdp-ac-empty-box");
      const emptyEl = kit.createEmptyState({
        title: "暂无自定义权限规则",
        description: "未配置规则时，所有工具调用按官方默认权限流程处理。",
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

      for (const rule of state.rules) {
        const row = createNode(doc, "div", "ekdp-ac-rule-row");

        const decisionOptions = decisionKeys.includes(rule.decision)
          ? DECISIONS
          : [...DECISIONS, { value: rule.decision, label: `${rule.decision}（原值）` }];
        const scopeOptions = scopeKeys.includes(rule.scope)
          ? SCOPES
          : [...SCOPES, { value: rule.scope, label: `${rule.scope}（原值）` }];

        const decisionCell = createNode(doc, "div", "ekdp-ac-rule-decision");
        const decisionSelect = kit.createSelect({
          value: rule.decision,
          options: decisionOptions,
          disabled: Boolean(state.saving),
          ariaLabel: "权限决策",
          onChange: (val) => {
            rule.decision = val;
            state.rulesDirty = true;
            state.rulesNotice = null;
            syncRulesLiveState();
          },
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
            state.rulesDirty = true;
            state.rulesNotice = null;
            const nextIssue = validateRulePattern(val);
            issueEl.hidden = !nextIssue;
            issueEl.textContent = nextIssue || "";
            meta.hidden = extraKeys.length === 0 && !nextIssue;
            patternInput.classList.toggle("ekdp-ac-invalid-input", Boolean(nextIssue));
            if (nextIssue) patternInput.setAttribute("aria-invalid", "true");
            else patternInput.removeAttribute("aria-invalid");
            syncRulesLiveState();
          },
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
            state.rulesDirty = true;
            state.rulesNotice = null;
            syncRulesLiveState();
          },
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
            state.rulesDirty = true;
            state.rulesNotice = null;
            syncRulesLiveState();
          },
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
          state.rulesDirty = true;
          state.rulesNotice = null;
          render();
        };
        delBtn.addEventListener("click", onDelete);
        contentDisposers.push(() => delBtn.removeEventListener("click", onDelete));

        row.append(decisionCell, patternCell, scopeCell, reasonCell, delBtn, meta);

        listEl.append(row);
      }

      rulesBody.append(listEl);
    }

    const rulesHint = createNode(doc, "p", "ekdp-ac-hint", "模式表达式填写工具名，或「工具名(参数匹配)」，例如 read、bash(rm -rf*)、write(src/*)。");
    rulesBody.append(rulesHint);

    const rulesFootLeft = createNode(doc, "div", "ekdp-ac-foot-left ekdp-p-wrap");
    if (state.rulesNotice) {
      const status = doc.createElement("span");
      status.className = `ekdp-ac-status is-${state.rulesNotice.tone}`;
      status.setAttribute("role", "status");
      status.textContent = state.rulesNotice.text;
      rulesFootLeft.append(status);
    }
    const rulesFootRight = createNode(doc, "div", "ekdp-ac-foot-right ekdp-p-wrap");
    if (state.rulesDirty) {
      const resetRulesBtn = kit.createButton({
        label: "放弃修改",
        variant: "ghost",
        size: "sm",
        disabled: Boolean(state.saving),
        onClick: () => void refreshAll(),
      });
      contentDisposers.push(() => resetRulesBtn.dispose?.());
      rulesFootRight.append(resetRulesBtn);
    }
    rulesFootRight.append(rulesSaveBtn);

    const rulesFoot = createNode(doc, "div", "ekdp-ac-foot-bar ekdp-p-row ekdp-p-wrap ekdp-p-between");
    rulesFoot.append(rulesFootLeft, rulesFootRight);

    const rulesCard = kit.createCard({ body: rulesBody, footer: rulesFoot });
    rulesCard.classList.add("ekdp-ac-card");
    contentDisposers.push(() => rulesCard.dispose?.());
    root.append(rulesCard);
  }

  const onSync = (event) => {
    const detail = event?.detail;
    if (!detail || detail.scope !== "rules" || detail.sourceId === panelId || state.saving) return;
    if (detail.data && typeof detail.data === "object") {
      applyRulesSnapshot(detail.data, { preserveRulesDraft: state.rulesDirty });
      render();
    }
  };
  const onOfficialChanged = () => {
    if (state.saving || state.rulesDirty) return;
    void refreshAll({ silent: true });
  };

  if (typeof window !== "undefined") {
    window.addEventListener(SYNC_EVENT, onSync);
    window.addEventListener("ekd:official-config-changed", onOfficialChanged);
    mountDisposers.push(() => {
      window.removeEventListener(SYNC_EVENT, onSync);
      window.removeEventListener("ekd:official-config-changed", onOfficialChanged);
    });
  }

  hostEl.append(root);
  render();
  void refreshAll();

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    disposeAllIn(contentDisposers);
    disposeAllIn(mountDisposers);
    root.remove();
    releaseStyles();
  };

  return { dispose: cleanup, refresh: refreshAll };
}

export async function activate(ctx) {
  let disposed = false;
  const disposers = [];
  const activeSlotCleanups = new Set();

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
        }).dispose);
      });
      if (subagentHandle) disposers.push(() => subagentHandle.dispose?.());
    } catch (err) {
      ctx.log?.("warn", `挂载 agent-subagent 设置槽位失败：${errorMessage(err)}`);
    }

    try {
      const permissionsHandle = ctx.ui.mountSettingsSlot("agent-permissions", (el) => {
        if (disposed) return;
        return trackSlotCleanup(mountPermissionsSection(ctx, el, {
          sectionHeading: "权限规则与危险命令防护",
        }).dispose);
      });
      if (permissionsHandle) disposers.push(() => permissionsHandle.dispose?.());
    } catch (err) {
      ctx.log?.("warn", `挂载 agent-permissions 设置槽位失败：${errorMessage(err)}`);
    }
  }

  if (ctx.commands && typeof ctx.commands.register === "function") {
    try {
      await ctx.commands.register(OPEN_COMMAND_ID, {
        title: "打开智能体与权限配置",
        run: async () => {
          if (disposed) return;
          if (typeof ctx.ui?.openSettings === "function") {
            await ctx.ui.openSettings("plugins");
          }
        },
      });
      disposers.push(() => {
        void ctx.commands?.unregister?.(OPEN_COMMAND_ID).catch(() => {});
      });
    } catch (err) {
      ctx.log?.("warn", `注册命令 ${OPEN_COMMAND_ID} 失败：${errorMessage(err)}`);
    }
  }

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    disposeAllIn(disposers);
    for (const release of Array.from(activeSlotCleanups)) {
      try {
        release();
      } catch {
        // ignore slot cleanup failures
      }
    }
    activeSlotCleanups.clear();
  };

  ctx.onDispose?.(cleanup);
  return cleanup;
}

export async function renderSettings(ctx, element) {
  const doc = element.ownerDocument || document;
  const kit = ctx.ui.kit;
  const releaseStyles = acquireStyles(doc);
  const disposers = [];
  let disposed = false;

  const page = createNode(doc, "div", "ekdp-ac-page ekdp-p-root");
  page.dataset.ekdpPlugin = PLUGIN_ID;

  const stopTheme = observeTheme(ctx, page);
  disposers.push(stopTheme);

  const header = createNode(doc, "header", "ekdp-ac-page-header ekdp-p-wrap ekdp-p-between");
  const heading = createNode(doc, "div", "ekdp-ac-page-heading ekdp-p-col");
  const title = createNode(doc, "h2", "ekdp-ac-page-title", "智能体与权限配置");
  const subtitle = createNode(doc, "p", "ekdp-ac-page-subtitle", "通过带版本校验的受控原语统一管理子代理模型池、超时与步数上限、危险命令防护及工具权限规则，写入后均自动读回核对。");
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
    },
  });
  disposers.push(() => refreshAllBtn.dispose?.());
  actions.append(refreshAllBtn);

  if (typeof ctx.ui?.openSettings === "function") {
    const openAgentTabBtn = kit.createButton({
      label: "前往智能体设置页",
      variant: "ghost",
      size: "sm",
      onClick: () => {
        void ctx.ui.openSettings("agent").catch(() => {});
      },
    });
    disposers.push(() => openAgentTabBtn.dispose?.());
    actions.append(openAgentTabBtn);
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
  });
  permissionsHandle = mountPermissionsSection(ctx, permissionsSlot, {
    settings: true,
    sectionHeading: "权限规则",
    description: "管理危险命令防护开关与工具调用权限规则，写入均受版本校验保护。",
    refreshLabel: "刷新权限配置",
  });
  disposers.push(
    () => subagentHandle?.dispose?.(),
    () => permissionsHandle?.dispose?.(),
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

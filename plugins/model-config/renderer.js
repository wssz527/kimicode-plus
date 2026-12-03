export const PLUGIN_ID = "kimicode-plus.model-config";
export const OPEN_COMMAND_ID = "kimicode-plus.model-config.open";

const STYLE_ATTR = "data-ekdp-mc-styles";
const STYLE_SCOPE = "renderer";
const SYNC_EVENT = "ekdp-mc:models-updated";
const FOCUS_EVENT = "ekdp-mc:focus-editor";
const MAX_SAFE_TOKENS = 1_000_000_000;

export const KNOWN_CAPABILITIES = [
  { key: "image_in", label: "图片输入", short: "图片" },
  { key: "video_in", label: "视频输入", short: "视频" },
  { key: "tool_use", label: "工具调用", short: "工具" },
];

export const THINKING_MODES = [
  { key: "none", label: "关闭", hint: "不声明思考能力，也不发送思考力度" },
  { key: "toggle", label: "可切换", hint: "声明 thinking 能力，按思考力度决定本次请求是否思考" },
  { key: "always", label: "始终思考", hint: "声明 always_thinking，每次请求均启用思考" },
];

export const STANDARD_EFFORTS = ["low", "medium", "high", "xhigh", "max"];

const CONTEXT_PRESETS = [
  { label: "128K", value: 131072 },
  { label: "256K", value: 262144 },
  { label: "512K", value: 524288 },
  { label: "1M", value: 1048576 },
];

const OUTPUT_PRESETS = [
  { label: "8K", value: 8192 },
  { label: "16K", value: 16384 },
  { label: "32K", value: 32768 },
  { label: "64K", value: 65536 },
];

const PANEL_STYLES = `
.ekdp-mc-root {
  color: var(--ekdp-text, var(--color-text, rgba(0, 0, 0, 0.9)));
  font-family: var(--ekdp-font-ui, var(--font-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, "PingFang SC", sans-serif));
  font-size: var(--ekdp-text-sm, var(--text-sm, 12.5px));
  line-height: 1.5;
  display: flex;
  flex-direction: column;
  gap: var(--ekdp-space-3, 12px);
  box-sizing: border-box;
  width: 100%;
  outline: none;
}
.ekdp-mc-root *,
.ekdp-mc-root *::before,
.ekdp-mc-root *::after {
  box-sizing: border-box;
}
.ekdp-mc-root.is-focused {
  box-shadow: 0 0 0 2px var(--ekdp-accent, var(--color-accent, #1783ff));
  border-radius: var(--ekdp-radius-lg, 12px);
}
.ekdp-mc-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--ekdp-space-3, 12px);
  flex-wrap: wrap;
}
.ekdp-mc-heading {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  flex: 1 1 220px;
}
.ekdp-mc-title-row {
  display: flex;
  align-items: center;
  gap: var(--ekdp-space-2, 8px);
  flex-wrap: wrap;
}
.ekdp-mc-title {
  margin: 0;
  font-size: var(--ekdp-text-md, 14px);
  font-weight: 600;
  color: var(--ekdp-text, var(--color-text));
}
.ekdp-mc-subtitle {
  margin: 0;
  font-size: var(--ekdp-text-xs, 11.5px);
  color: var(--ekdp-text-secondary, var(--color-text-secondary));
}
.ekdp-mc-toolbar {
  display: flex;
  align-items: center;
  gap: var(--ekdp-space-2, 8px);
  flex-wrap: wrap;
}
.ekdp-mc-search-wrap {
  flex: 1 1 200px;
  min-width: 160px;
}
.ekdp-mc-filter-wrap {
  flex: 0 1 180px;
  min-width: 136px;
}
.ekdp-mc-toolbar-actions {
  display: flex;
  align-items: center;
  gap: var(--ekdp-space-2, 8px);
  flex-shrink: 0;
}
.ekdp-mc-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--ekdp-space-2, 8px);
  flex-wrap: wrap;
  padding: 9px 12px;
  border-radius: var(--ekdp-radius-md, 8px);
  border: 1px solid var(--ekdp-border, var(--color-border));
  background: var(--ekdp-bg-secondary, var(--color-bg-secondary));
  font-size: var(--ekdp-text-xs, 11.5px);
}
.ekdp-mc-banner--dirty {
  border-color: var(--ekdp-warning, var(--color-warning, #b4761f));
  background: color-mix(in srgb, var(--ekdp-warning, #b4761f) 10%, var(--ekdp-surface, #ffffff));
}
.ekdp-mc-banner--error {
  border-color: var(--ekdp-danger, var(--color-danger, #c64b52));
  background: color-mix(in srgb, var(--ekdp-danger, #c64b52) 10%, var(--ekdp-surface, #ffffff));
  color: var(--ekdp-danger, var(--color-danger, #c64b52));
}
.ekdp-mc-banner--success {
  border-color: var(--ekdp-success, var(--color-success, #27865a));
  background: color-mix(in srgb, var(--ekdp-success, #27865a) 10%, var(--ekdp-surface, #ffffff));
  color: var(--ekdp-success, var(--color-success, #27865a));
}
.ekdp-mc-banner-copy {
  display: flex;
  align-items: center;
  gap: var(--ekdp-space-2, 8px);
  flex-wrap: wrap;
  min-width: 0;
  flex: 1 1 200px;
}
.ekdp-mc-banner-actions {
  display: flex;
  align-items: center;
  gap: var(--ekdp-space-2, 8px);
  flex-shrink: 0;
}
.ekdp-mc-groups {
  display: flex;
  flex-direction: column;
  gap: var(--ekdp-space-3, 12px);
}
.ekdp-mc-group {
  border: 1px solid var(--ekdp-line, var(--color-line));
  border-radius: var(--ekdp-radius-lg, 12px);
  background: var(--ekdp-surface, var(--color-surface));
  overflow: hidden;
}
.ekdp-mc-group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--ekdp-space-2, 8px);
  padding: 9px 12px;
  background: var(--ekdp-bg-secondary, var(--color-bg-secondary));
  border-bottom: 1px solid var(--ekdp-line, var(--color-line));
  flex-wrap: wrap;
}
.ekdp-mc-group-title {
  display: flex;
  align-items: center;
  gap: var(--ekdp-space-2, 8px);
  min-width: 0;
}
.ekdp-mc-provider-name {
  font-family: var(--ekdp-font-mono, ui-monospace, monospace);
  font-size: var(--ekdp-text-sm, 12.5px);
  font-weight: 600;
  color: var(--ekdp-text, var(--color-text));
  word-break: break-all;
}
.ekdp-mc-group-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.ekdp-mc-list {
  display: flex;
  flex-direction: column;
}
.ekdp-mc-item {
  border-top: 1px solid var(--ekdp-line, var(--color-line));
}
.ekdp-mc-item:first-child {
  border-top: 0;
}
.ekdp-mc-item.is-expanded {
  box-shadow: inset 3px 0 0 var(--ekdp-accent, var(--color-accent, #1783ff));
}
.ekdp-mc-item-row {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--ekdp-space-2, 8px);
  padding: 10px 12px;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.12s ease;
}
.ekdp-mc-item-row:hover {
  background: var(--ekdp-hover, var(--color-hover));
}
.ekdp-mc-item-row:focus-visible {
  outline: 2px solid var(--ekdp-accent, var(--color-accent, #1783ff));
  outline-offset: -2px;
}
.ekdp-mc-item-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1 1 180px;
}
.ekdp-mc-item-name-line {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex-wrap: wrap;
}
.ekdp-mc-item-name {
  font-weight: 600;
  color: var(--ekdp-text, var(--color-text));
  word-break: break-word;
}
.ekdp-mc-item-id {
  font-family: var(--ekdp-font-mono, ui-monospace, monospace);
  font-size: var(--ekdp-text-xs, 11px);
  color: var(--ekdp-text-muted, var(--color-text-muted));
  word-break: break-all;
}
.ekdp-mc-dirty-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: var(--ekdp-warning, var(--color-warning, #b4761f));
  flex-shrink: 0;
}
.ekdp-mc-item-summary {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  justify-content: flex-end;
  flex-shrink: 0;
  max-width: 55%;
}
.ekdp-mc-tag {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border-radius: 999px;
  font-size: var(--ekdp-text-xs, 11px);
  line-height: 1.35;
  border: 1px solid var(--ekdp-line, var(--color-line));
  background: var(--ekdp-bg-secondary, var(--color-bg-secondary));
  color: var(--ekdp-text-secondary, var(--color-text-secondary));
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.ekdp-mc-tag--accent {
  border-color: color-mix(in srgb, var(--ekdp-accent, #1783ff) 35%, transparent);
  background: color-mix(in srgb, var(--ekdp-accent, #1783ff) 12%, transparent);
  color: var(--ekdp-accent, var(--color-accent, #1783ff));
}
.ekdp-mc-chevron {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  color: var(--ekdp-text-muted, var(--color-text-muted));
  transition: transform 0.14s ease;
  flex-shrink: 0;
}
.ekdp-mc-item.is-expanded .ekdp-mc-chevron {
  transform: rotate(180deg);
}
.ekdp-mc-editor {
  padding: 12px 14px 14px;
  border-top: 1px dashed var(--ekdp-line, var(--color-line));
  background: var(--ekdp-bg, var(--color-bg));
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.ekdp-mc-readonly-note {
  padding: 8px 10px;
  border-radius: var(--ekdp-radius-sm, 6px);
  border: 1px solid var(--ekdp-line, var(--color-line));
  background: var(--ekdp-bg-secondary, var(--color-bg-secondary));
  color: var(--ekdp-text-secondary, var(--color-text-secondary));
  font-size: var(--ekdp-text-xs, 11.5px);
}
.ekdp-mc-suggest-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--ekdp-space-2, 8px);
  flex-wrap: wrap;
  padding: 8px 10px;
  border-radius: var(--ekdp-radius-md, 8px);
  border: 1px solid var(--ekdp-line, var(--color-line));
  background: var(--ekdp-bg-secondary, var(--color-bg-secondary));
}
.ekdp-mc-suggest-note {
  font-size: var(--ekdp-text-xs, 11.5px);
  color: var(--ekdp-text-secondary, var(--color-text-secondary));
  flex: 1 1 200px;
}
.ekdp-mc-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.ekdp-mc-section-label {
  font-size: var(--ekdp-text-xs, 11.5px);
  font-weight: 600;
  color: var(--ekdp-text-secondary, var(--color-text-secondary));
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.ekdp-mc-pills {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.ekdp-mc-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid var(--ekdp-border, var(--color-border));
  background: var(--ekdp-surface, var(--color-surface));
  color: var(--ekdp-text-secondary, var(--color-text-secondary));
  font-family: inherit;
  font-size: var(--ekdp-text-xs, 11.5px);
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}
.ekdp-mc-pill:hover:not(:disabled) {
  background: var(--ekdp-hover, var(--color-hover));
  color: var(--ekdp-text, var(--color-text));
}
.ekdp-mc-pill:focus-visible {
  outline: 2px solid var(--ekdp-accent, var(--color-accent, #1783ff));
  outline-offset: 1px;
}
.ekdp-mc-pill[aria-pressed="true"] {
  border-color: var(--ekdp-accent, var(--color-accent, #1783ff));
  background: color-mix(in srgb, var(--ekdp-accent, #1783ff) 14%, var(--ekdp-surface, #ffffff));
  color: var(--ekdp-accent, var(--color-accent, #1783ff));
}
.ekdp-mc-pill:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}
.ekdp-mc-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: currentColor;
  opacity: 0.35;
}
.ekdp-mc-pill[aria-pressed="true"] .ekdp-mc-dot {
  opacity: 1;
}
.ekdp-mc-custom-caps {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: var(--ekdp-text-xs, 11px);
  color: var(--ekdp-text-muted, var(--color-text-muted));
}
.ekdp-mc-thinking-grid {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.ekdp-mc-switch-box {
  padding: 6px 10px;
  border-radius: var(--ekdp-radius-md, 8px);
  border: 1px solid var(--ekdp-line, var(--color-line));
  background: var(--ekdp-surface, var(--color-surface));
}
.ekdp-mc-limits-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 12px;
}
.ekdp-mc-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.ekdp-mc-presets {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}
.ekdp-mc-preset {
  height: 24px;
  padding: 0 8px;
  border-radius: var(--ekdp-radius-sm, 6px);
  border: 1px solid var(--ekdp-border, var(--color-border));
  background: var(--ekdp-surface, var(--color-surface));
  color: var(--ekdp-text-secondary, var(--color-text-secondary));
  font-family: var(--ekdp-font-mono, ui-monospace, monospace);
  font-size: 11px;
  cursor: pointer;
  transition: background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}
.ekdp-mc-preset:hover:not(:disabled) {
  background: var(--ekdp-hover, var(--color-hover));
  color: var(--ekdp-text, var(--color-text));
}
.ekdp-mc-preset[aria-pressed="true"] {
  border-color: var(--ekdp-accent, var(--color-accent, #1783ff));
  background: color-mix(in srgb, var(--ekdp-accent, #1783ff) 14%, var(--ekdp-surface, #ffffff));
  color: var(--ekdp-accent, var(--color-accent, #1783ff));
}
.ekdp-mc-preset:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}
.ekdp-mc-help {
  margin: 0;
  font-size: var(--ekdp-text-xs, 11px);
  color: var(--ekdp-text-muted, var(--color-text-muted));
  font-variant-numeric: tabular-nums;
}
.ekdp-mc-error {
  margin: 0;
  font-size: var(--ekdp-text-xs, 11px);
  color: var(--ekdp-danger, var(--color-danger, #c64b52));
}
.ekdp-mc-editor-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--ekdp-space-2, 8px);
  flex-wrap: wrap;
  padding-top: 8px;
  border-top: 1px solid var(--ekdp-line, var(--color-line));
}
.ekdp-mc-status {
  font-size: var(--ekdp-text-xs, 11.5px);
  color: var(--ekdp-text-secondary, var(--color-text-secondary));
  flex: 1 1 180px;
}
.ekdp-mc-status.is-error {
  color: var(--ekdp-danger, var(--color-danger, #c64b52));
}
.ekdp-mc-status.is-success {
  color: var(--ekdp-success, var(--color-success, #27865a));
}
.ekdp-mc-editor-actions {
  display: flex;
  align-items: center;
  gap: var(--ekdp-space-2, 8px);
  flex-shrink: 0;
}
.ekdp-mc-quick-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--ekdp-space-3, 12px);
  flex-wrap: wrap;
}
.ekdp-mc-quick-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1 1 200px;
}
.ekdp-mc-quick-title {
  font-weight: 600;
  font-size: var(--ekdp-text-sm, 12.5px);
  color: var(--ekdp-text, var(--color-text));
}
.ekdp-mc-quick-meta {
  font-size: var(--ekdp-text-xs, 11.5px);
  color: var(--ekdp-text-secondary, var(--color-text-secondary));
}
@media (prefers-reduced-motion: reduce) {
  .ekdp-mc-item-row,
  .ekdp-mc-chevron,
  .ekdp-mc-pill,
  .ekdp-mc-preset {
    transition: none !important;
  }
}
`;

const styleRefCounts = new WeakMap();

function acquireStyles(doc) {
  const targetDoc = doc || (typeof document !== "undefined" ? document : null);
  if (!targetDoc) return () => {};
  const count = (styleRefCounts.get(targetDoc) || 0) + 1;
  styleRefCounts.set(targetDoc, count);
  const selector = `style[${STYLE_ATTR}="${STYLE_SCOPE}"]`;
  let styleEl = targetDoc.querySelector(selector);
  if (!styleEl) {
    styleEl = targetDoc.createElement("style");
    styleEl.setAttribute(STYLE_ATTR, STYLE_SCOPE);
    styleEl.textContent = PANEL_STYLES;
    (targetDoc.head || targetDoc.documentElement || targetDoc.body)?.append(styleEl);
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const next = Math.max(0, (styleRefCounts.get(targetDoc) || 1) - 1);
    if (next === 0) {
      styleRefCounts.delete(targetDoc);
      targetDoc.querySelector(selector)?.remove();
    } else {
      styleRefCounts.set(targetDoc, next);
    }
  };
}

function applyThemeTokens(root, ctx) {
  const theme = typeof ctx?.ui?.theme === "function" ? ctx.ui.theme() : null;
  const scheme = theme?.scheme === "dark" ? "dark" : "light";
  root.setAttribute("data-ekdp-scheme", scheme);
  if (theme?.tokens && typeof theme.tokens === "object") {
    for (const [token, value] of Object.entries(theme.tokens)) {
      if (typeof token === "string" && token.startsWith("--") && typeof value === "string" && value.trim()) {
        root.style.setProperty(token, value);
      }
    }
  }
}

function observeTheme(root, ctx, doc) {
  applyThemeTokens(root, ctx);
  const htmlEl = doc?.documentElement;
  if (!htmlEl || typeof MutationObserver !== "function") return () => {};
  const observer = new MutationObserver(() => applyThemeTokens(root, ctx));
  observer.observe(htmlEl, { attributes: true, attributeFilter: ["data-color-scheme", "class", "style"] });
  return () => observer.disconnect();
}

export function formatTokenSize(size) {
  if (!Number.isSafeInteger(size) || size < 1) return "";
  if (size % 1000 !== 0) {
    if (size % 1048576 === 0) return `${size / 1048576}M`;
    if (size % 1024 === 0) return `${size / 1024}K`;
  }
  return String(size);
}

export function parseTokenSize(raw) {
  const text = String(raw ?? "").trim().replace(/[,\s_]/g, "");
  if (!text) return { value: null, error: "" };
  const match = /^(\d+(?:\.\d+)?)([KM])B?$/i.exec(text);
  let value = 0;
  if (match) {
    const unit = match[2].toUpperCase();
    value = Number(match[1]) * (unit === "K" ? 1024 : 1048576);
  } else if (/^\d+$/.test(text)) {
    value = Number(text);
  }
  if (!Number.isSafeInteger(value) || value < 1 || value > MAX_SAFE_TOKENS) {
    return { value: null, error: "请输入正整数，或等效的 K / M 数值（例如 128K、1M）。" };
  }
  return { value, error: "" };
}

function cleanEfforts(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || trimmed.toLowerCase() === "no" || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function splitModelKey(rawKey) {
  const text = String(rawKey ?? "").trim();
  const slash = text.indexOf("/");
  if (slash <= 0 || slash === text.length - 1) return { provider: "", model: text };
  return { provider: text.slice(0, slash), model: text.slice(slash + 1) };
}

function extractModelItems(response) {
  if (Array.isArray(response)) return response;
  if (response && Array.isArray(response.items)) return response.items;
  return [];
}

function readOptionalPositiveInt(obj, ...keys) {
  if (!obj || typeof obj !== "object") return undefined;
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;
    const val = obj[key];
    if (val === null) return null;
    if (typeof val === "number" && Number.isSafeInteger(val) && val > 0) return val;
  }
  return undefined;
}

export function normalizeModelItem(raw, knownOutputs = null) {
  const id = String(raw?.id ?? "").trim();
  const split = splitModelKey(id);
  const provider = String(raw?.provider ?? "").trim() || split.provider;
  let modelId = String(raw?.model ?? "").trim() || split.model || id;
  if (provider && modelId.startsWith(`${provider}/`)) {
    modelId = modelId.slice(provider.length + 1);
  }
  const qualifiedKey = provider ? `${provider}/${modelId}` : (id || modelId);
  const name = String(raw?.name ?? raw?.display_name ?? raw?.displayName ?? "").trim() || modelId || id;

  const rawCaps = Array.isArray(raw?.capabilities) ? raw.capabilities.filter(v => typeof v === "string" && v.trim()) : [];
  const capSet = new Set(rawCaps.map(v => v.trim()));
  const knownCapKeys = new Set(KNOWN_CAPABILITIES.map(c => c.key));
  const knownCaps = KNOWN_CAPABILITIES.map(c => c.key).filter(k => capSet.has(k));
  const customCaps = [...capSet].filter(k => !knownCapKeys.has(k) && k !== "thinking" && k !== "always_thinking");

  const supportEfforts = cleanEfforts(raw?.support_efforts ?? raw?.supportEfforts);
  const adaptiveThinking = Boolean(raw?.adaptive_thinking ?? raw?.adaptiveThinking);
  const thinking = capSet.has("always_thinking")
    ? "always"
    : (capSet.has("thinking") || adaptiveThinking || supportEfforts.length > 0 ? "toggle" : "none");

  const maxContextRaw = Number(raw?.max_context_size ?? raw?.maxContextSize ?? 0);
  const maxContextSize = Number.isSafeInteger(maxContextRaw) && maxContextRaw > 0 ? maxContextRaw : 0;

  let maxOutputSize = readOptionalPositiveInt(raw, "max_output_size", "maxOutputSize");
  if (maxOutputSize === undefined && knownOutputs && knownOutputs.has(qualifiedKey)) {
    maxOutputSize = knownOutputs.get(qualifiedKey);
  }

  const managed = provider.startsWith("managed:");
  const readonly = managed || !provider;
  const readonlyReason = managed
    ? "内置订阅供应商由官方托管，模型能力与输出上限为只读。"
    : (!provider ? "该模型缺少所属供应商信息，无法直接写入配置。" : "");

  return {
    id: id || qualifiedKey,
    qualifiedKey,
    provider,
    modelId,
    name,
    knownCaps,
    customCaps,
    thinking,
    adaptiveThinking: thinking === "toggle" ? adaptiveThinking : false,
    supportEfforts: thinking === "none" ? [] : supportEfforts,
    maxContextSize,
    maxOutputSize,
    managed,
    readonly,
    readonlyReason,
  };
}

export function createDraftFromModel(model) {
  return {
    caps: new Set(model.knownCaps),
    thinking: model.thinking,
    adaptiveThinking: model.thinking === "toggle" ? model.adaptiveThinking : false,
    efforts: new Set(model.supportEfforts),
    contextText: model.maxContextSize > 0 ? formatTokenSize(model.maxContextSize) : "",
    outputText: typeof model.maxOutputSize === "number" && model.maxOutputSize > 0 ? formatTokenSize(model.maxOutputSize) : "",
    outputTouched: false,
    outputCleared: false,
    suggestNote: "",
  };
}

function sameList(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function computeDraftPatch(model, draft) {
  const edit = {};
  const errors = { context: "", output: "" };

  const nextCaps = KNOWN_CAPABILITIES.map(c => c.key).filter(k => draft.caps.has(k));
  if (!sameList(nextCaps, model.knownCaps)) {
    edit.capabilities = nextCaps;
  }

  if (draft.thinking !== model.thinking) {
    edit.thinking = draft.thinking;
  }

  if (draft.thinking === "toggle") {
    const nextAdaptive = Boolean(draft.adaptiveThinking);
    if (nextAdaptive !== model.adaptiveThinking || (model.thinking !== "toggle" && nextAdaptive)) {
      edit.adaptive_thinking = nextAdaptive;
    }
  }

  const effortOrder = [...new Set([...STANDARD_EFFORTS, ...model.supportEfforts, ...draft.efforts])];
  const nextEfforts = effortOrder.filter(e => draft.efforts.has(e));
  if (draft.thinking !== "none" && !sameList(nextEfforts, model.supportEfforts)) {
    edit.support_efforts = nextEfforts;
  }

  const baseContextText = model.maxContextSize > 0 ? formatTokenSize(model.maxContextSize) : "";
  const contextText = draft.contextText.trim();
  const contextTextChanged = contextText !== baseContextText;
  let effectiveContext = model.maxContextSize;

  if (contextTextChanged) {
    const parsedContext = parseTokenSize(contextText);
    if (parsedContext.error || parsedContext.value === null) {
      errors.context = parsedContext.error || "上下文窗口必须为正整数。";
    } else {
      effectiveContext = parsedContext.value;
      if (parsedContext.value !== model.maxContextSize) {
        edit.max_context_size = parsedContext.value;
      }
    }
  }

  let effectiveOutput = model.maxOutputSize;
  const outputText = draft.outputText.trim();

  if (draft.outputTouched) {
    if (draft.outputCleared || !outputText) {
      effectiveOutput = null;
      if (draft.outputCleared || typeof model.maxOutputSize === "number") {
        edit.max_output_size = null;
      }
    } else {
      const parsedOutput = parseTokenSize(outputText);
      if (parsedOutput.error) {
        errors.output = parsedOutput.error;
      } else if (parsedOutput.value !== null) {
        effectiveOutput = parsedOutput.value;
        if (effectiveContext > 0 && parsedOutput.value > effectiveContext) {
          errors.output = "最大输出上限不能超过上下文窗口。";
        } else if (parsedOutput.value !== model.maxOutputSize) {
          edit.max_output_size = parsedOutput.value;
        }
      }
    }
  } else if (
    edit.max_context_size !== undefined
    && typeof model.maxOutputSize === "number"
    && model.maxOutputSize > effectiveContext
  ) {
    errors.output = "当前最大输出上限高于新上下文窗口，请同时调整或清除最大输出上限。";
  }

  const hasError = Boolean(errors.context || errors.output);
  const hasChanges = Object.keys(edit).length > 0;
  const dirty = hasChanges || hasError;

  return {
    edit,
    errors,
    hasError,
    hasChanges,
    dirty,
    effectiveContext,
    effectiveOutput,
  };
}

export function applySuggestionToDraft(model, draft, suggestion, officialMatch) {
  const applied = [];
  let skippedOutput = false;
  const hasPublic = Boolean(suggestion && typeof suggestion === "object" && Object.keys(suggestion).length > 0);
  const fromOfficial = Boolean(
    officialMatch
    && (officialMatch.thinking !== "none" || officialMatch.knownCaps.length > 0),
  );

  for (const cap of KNOWN_CAPABILITIES) {
    if (hasPublic && typeof suggestion[cap.key] === "boolean") {
      if (suggestion[cap.key]) draft.caps.add(cap.key);
      else draft.caps.delete(cap.key);
      applied.push(cap.short);
    } else if (officialMatch && officialMatch.knownCaps.includes(cap.key)) {
      draft.caps.add(cap.key);
      applied.push(cap.short);
    }
  }

  if (hasPublic && typeof suggestion.thinking === "boolean") {
    draft.thinking = suggestion.thinking
      ? (officialMatch?.thinking === "always" ? "always" : "toggle")
      : "none";
    applied.push("思考模式");
  } else if (officialMatch && officialMatch.thinking !== "none") {
    draft.thinking = officialMatch.thinking;
    applied.push("思考模式");
  }

  if (draft.thinking !== "toggle") {
    draft.adaptiveThinking = false;
  } else if (officialMatch?.adaptiveThinking) {
    draft.adaptiveThinking = true;
  }
  if (draft.thinking !== "none" && officialMatch?.supportEfforts?.length) {
    draft.efforts = new Set(officialMatch.supportEfforts);
  }

  const suggestedContext = Number(suggestion?.max_context_size);
  if (Number.isSafeInteger(suggestedContext) && suggestedContext > 0) {
    draft.contextText = formatTokenSize(suggestedContext);
    applied.push(`上下文 ${formatTokenSize(suggestedContext)}`);
  }

  const parsedCurrentContext = parseTokenSize(draft.contextText).value ?? model.maxContextSize;
  const suggestedOutput = Number(suggestion?.max_output_size);
  if (Number.isSafeInteger(suggestedOutput) && suggestedOutput > 0) {
    if (parsedCurrentContext > 0 && suggestedOutput > parsedCurrentContext) {
      skippedOutput = true;
    } else {
      draft.outputText = formatTokenSize(suggestedOutput);
      draft.outputTouched = true;
      draft.outputCleared = false;
      applied.push(`最大输出 ${formatTokenSize(suggestedOutput)}`);
    }
  }

  const sources = [];
  if (hasPublic) sources.push("models.dev 公共模型目录");
  if (fromOfficial) sources.push("官方模型目录");

  return {
    applied,
    skippedOutput,
    sourceLabel: sources.join("、"),
  };
}

function errorMessage(err, fallback = "操作失败，请重试。") {
  if (!err) return fallback;
  if (typeof err === "string" && err.trim()) return err.trim();
  if (typeof err.message === "string" && err.message.trim()) return err.message.trim();
  return fallback;
}

function setButtonState(btn, { label, disabled, loading } = {}) {
  if (!btn) return;
  if (typeof label === "string") {
    const labelSpan = btn.querySelector(".ekdp-kit-btn-label");
    if (labelSpan) labelSpan.textContent = label;
    else btn.textContent = label;
  }
  if (typeof loading === "boolean") {
    btn.classList.toggle("is-loading", loading);
    btn.setAttribute("aria-busy", String(loading));
  }
  if (typeof disabled === "boolean") {
    btn.disabled = disabled;
    if (disabled) btn.setAttribute("disabled", "");
    else btn.removeAttribute("disabled");
  }
}

function createChevronIcon(doc) {
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", "14");
  svg.setAttribute("height", "14");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "currentColor");
  svg.setAttribute("aria-hidden", "true");
  const path = doc.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", "M6.7 9.3a1 1 0 0 1 1.4 0L12 13.2l3.9-3.9a1 1 0 1 1 1.4 1.4l-4.6 4.6a1 1 0 0 1-1.4 0l-4.6-4.6a1 1 0 0 1 0-1.4Z");
  svg.append(path);
  return svg;
}

function fallbackKit(doc) {
  return {
    createButton(opts = {}) {
      const btn = doc.createElement("button");
      btn.type = opts.type || "button";
      btn.className = `ekdp-kit-btn ekdp-kit-btn--${opts.variant || "secondary"} ekdp-kit-btn--${opts.size || "md"}`;
      btn.textContent = opts.label || "";
      if (opts.ariaLabel) btn.setAttribute("aria-label", opts.ariaLabel);
      if (opts.disabled) btn.disabled = true;
      const onClick = opts.onClick ? (e) => opts.onClick(e) : null;
      if (onClick) btn.addEventListener("click", onClick);
      btn.dispose = () => {
        if (onClick) btn.removeEventListener("click", onClick);
      };
      return btn;
    },
    createInput(opts = {}) {
      const input = doc.createElement("input");
      input.type = opts.type || "text";
      input.className = "ekdp-kit-input";
      input.value = opts.value || "";
      if (opts.placeholder) input.placeholder = opts.placeholder;
      if (opts.ariaLabel) input.setAttribute("aria-label", opts.ariaLabel);
      if (opts.disabled) input.disabled = true;
      const onInput = opts.onInput ? (e) => opts.onInput(input.value, e) : null;
      const onChange = opts.onChange ? (e) => opts.onChange(input.value, e) : null;
      if (onInput) input.addEventListener("input", onInput);
      if (onChange) input.addEventListener("change", onChange);
      input.dispose = () => {
        if (onInput) input.removeEventListener("input", onInput);
        if (onChange) input.removeEventListener("change", onChange);
      };
      return input;
    },
    createSelect(opts = {}) {
      const select = doc.createElement("select");
      select.className = "ekdp-kit-select";
      if (opts.ariaLabel) select.setAttribute("aria-label", opts.ariaLabel);
      if (opts.disabled) select.disabled = true;
      for (const item of opts.options || []) {
        const option = doc.createElement("option");
        option.value = item.value;
        option.textContent = item.label;
        if (item.disabled) option.disabled = true;
        select.append(option);
      }
      if (opts.value !== undefined) select.value = opts.value;
      const onChange = opts.onChange ? (e) => opts.onChange(select.value, e) : null;
      if (onChange) select.addEventListener("change", onChange);
      select.dispose = () => {
        if (onChange) select.removeEventListener("change", onChange);
      };
      return select;
    },
    createSwitch(opts = {}) {
      const wrap = doc.createElement("div");
      wrap.className = "ekdp-kit-switch-row";
      let checked = Boolean(opts.checked);
      const copy = doc.createElement("div");
      copy.className = "ekdp-kit-switch-copy";
      if (opts.label) {
        const label = doc.createElement("span");
        label.className = "ekdp-kit-switch-label";
        label.textContent = opts.label;
        copy.append(label);
      }
      if (opts.description) {
        const desc = doc.createElement("span");
        desc.className = "ekdp-kit-switch-desc";
        desc.textContent = opts.description;
        copy.append(desc);
      }
      const button = doc.createElement("button");
      button.type = "button";
      button.className = "ekdp-kit-switch";
      button.setAttribute("role", "switch");
      button.setAttribute("aria-checked", String(checked));
      if (opts.ariaLabel) button.setAttribute("aria-label", opts.ariaLabel);
      if (opts.disabled) button.disabled = true;
      const thumb = doc.createElement("span");
      thumb.className = "ekdp-kit-switch-thumb";
      button.append(thumb);
      const setChecked = (next) => {
        checked = Boolean(next);
        button.setAttribute("aria-checked", String(checked));
        button.classList.toggle("is-checked", checked);
      };
      setChecked(checked);
      const onClick = (e) => {
        if (button.disabled) return;
        setChecked(!checked);
        opts.onChange?.(checked, e);
      };
      button.addEventListener("click", onClick);
      wrap.append(copy, button);
      Object.defineProperty(wrap, "checked", { get: () => checked });
      Object.defineProperty(wrap, "button", { get: () => button });
      wrap.setChecked = setChecked;
      wrap.dispose = () => button.removeEventListener("click", onClick);
      return wrap;
    },
    createBadge(opts = {}) {
      const badge = doc.createElement("span");
      badge.className = `ekdp-kit-badge ekdp-kit-badge--${opts.tone || "neutral"}`;
      badge.textContent = opts.label || "";
      badge.dispose = () => {};
      return badge;
    },
    createCard(opts = {}) {
      const card = doc.createElement("section");
      card.className = "ekdp-kit-card";
      const body = doc.createElement("div");
      body.className = "ekdp-kit-card-body";
      if (typeof opts.body === "string") body.textContent = opts.body;
      else if (opts.body) body.append(opts.body);
      card.append(body);
      card.dispose = () => opts.body?.dispose?.();
      return card;
    },
    createLoadingState(opts = {}) {
      const box = doc.createElement("div");
      box.className = "ekdp-kit-loading";
      box.textContent = opts.label || "加载中…";
      box.dispose = () => {};
      return box;
    },
    createEmptyState(opts = {}) {
      const box = doc.createElement("div");
      box.className = "ekdp-kit-empty";
      const title = doc.createElement("div");
      title.className = "ekdp-kit-empty-title";
      title.textContent = opts.title || "";
      box.append(title);
      if (opts.description) {
        const desc = doc.createElement("p");
        desc.className = "ekdp-kit-empty-desc";
        desc.textContent = opts.description;
        box.append(desc);
      }
      box.dispose = () => {};
      return box;
    },
  };
}

function getKit(ctx, doc) {
  return ctx?.ui?.kit || fallbackKit(doc);
}

function recordSavedModelOutputs(knownOutputs, payload) {
  if (!payload || typeof payload !== "object") return;
  const recordOne = (rawKey, modelObj, fallbackProvider) => {
    if (!modelObj || typeof modelObj !== "object") return;
    const outVal = readOptionalPositiveInt(modelObj, "max_output_size", "maxOutputSize");
    const stored = outVal === undefined ? null : outVal;
    const key = String(rawKey || "").trim();
    const provider = String(modelObj.provider || fallbackProvider || "").trim();
    const modelId = String(modelObj.model || "").trim();
    if (key) {
      knownOutputs.set(key, stored);
      if (provider && !key.includes("/")) {
        knownOutputs.set(`${provider}/${key}`, stored);
      }
    }
    if (provider && modelId) {
      const bare = modelId.startsWith(`${provider}/`) ? modelId.slice(provider.length + 1) : modelId;
      knownOutputs.set(`${provider}/${bare}`, stored);
    }
  };
  if (payload.model && typeof payload.model === "object") {
    recordOne(payload.key, payload.model, payload.provider);
  }
  if (Array.isArray(payload.models)) {
    for (const entry of payload.models) {
      if (!entry || typeof entry !== "object") continue;
      recordOne(entry.key, entry.model, payload.provider);
    }
  }
}

function mountModelConfigPanel(ctx, container, options = {}) {
  const doc = container.ownerDocument || document;
  const win = doc.defaultView || (typeof window !== "undefined" ? window : null);
  const kit = getKit(ctx, doc);
  const releaseStyles = acquireStyles(doc);
  const root = doc.createElement("section");
  root.className = "ekdp-mc-root";
  root.tabIndex = -1;
  root.setAttribute("aria-label", "模型能力与输出上限配置");

  const stopThemeObserver = observeTheme(root, ctx, doc);

  const instanceId = `mc-${Math.random().toString(36).slice(2, 10)}`;
  let disposed = false;
  let selfDispatching = false;
  let loading = true;
  let loadError = "";
  let globalNotice = null;
  let batchSaving = false;
  let searchQuery = "";
  let providerFilter = "__all__";
  let expandedKey = "";
  let models = [];
  const knownOutputs = new Map();
  const drafts = new Map();
  const rowFeedback = new Map();
  const savingKeys = new Set();
  const suggestingKeys = new Set();
  const persistentDisposers = [];
  let bannerDisposers = [];
  let listDisposers = [];
  let focusTimer = null;

  function disposeBannerHandles() {
    for (const fn of bannerDisposers.splice(0, bannerDisposers.length)) {
      try {
        fn();
      } catch {
        // ignore cleanup errors
      }
    }
  }

  function trackBanner(node) {
    if (node && typeof node.dispose === "function") {
      bannerDisposers.push(() => node.dispose());
    }
    return node;
  }

  function disposeListHandles() {
    for (const fn of listDisposers.splice(0, listDisposers.length)) {
      try {
        fn();
      } catch {
        // ignore cleanup errors
      }
    }
  }

  function trackList(node) {
    if (node && typeof node.dispose === "function") {
      listDisposers.push(() => node.dispose());
    }
    return node;
  }

  function trackPersistent(node) {
    if (node && typeof node.dispose === "function") {
      persistentDisposers.push(() => node.dispose());
    }
    return node;
  }

  function getOrCreateDraft(model) {
    let draft = drafts.get(model.qualifiedKey);
    if (!draft) {
      draft = createDraftFromModel(model);
      drafts.set(model.qualifiedKey, draft);
    }
    return draft;
  }

  function collectDirtyEntries() {
    const entries = [];
    for (const model of models) {
      if (model.readonly) continue;
      const draft = drafts.get(model.qualifiedKey);
      if (!draft) continue;
      const patch = computeDraftPatch(model, draft);
      if (patch.dirty) {
        entries.push({ model, draft, patch });
      }
    }
    return entries;
  }

  function notifyOtherViews() {
    if (!win || typeof win.dispatchEvent !== "function") return;
    selfDispatching = true;
    try {
      const EventCtor = win.CustomEvent || (typeof CustomEvent !== "undefined" ? CustomEvent : null);
      if (EventCtor) {
        win.dispatchEvent(new EventCtor(SYNC_EVENT, { detail: { source: instanceId } }));
        win.dispatchEvent(new EventCtor("ekd:config-saved"));
      }
    } catch {
      // ignore synthetic environment dispatch failures
    } finally {
      selfDispatching = false;
    }
  }

  async function fetchModels({ preserveDrafts = true } = {}) {
    loading = true;
    loadError = "";
    renderContent();
    try {
      const response = await ctx.core.request("models.list");
      if (disposed) return;
      const items = extractModelItems(response).map(item => normalizeModelItem(item, knownOutputs));
      models = items;
      const activeKeys = new Set(items.map(m => m.qualifiedKey));
      for (const key of [...drafts.keys()]) {
        if (!activeKeys.has(key) || !preserveDrafts) {
          drafts.delete(key);
        }
      }
      if (expandedKey && !activeKeys.has(expandedKey)) {
        expandedKey = "";
      }
      rebuildProviderOptions();
    } catch (err) {
      if (disposed) return;
      loadError = errorMessage(err, "无法读取模型列表，请检查核心服务状态后重试。");
    } finally {
      if (!disposed) {
        loading = false;
        renderHeaderAndToolbar();
        renderContent();
      }
    }
  }

  async function saveSingleModel(model) {
    if (model.readonly || savingKeys.has(model.qualifiedKey) || batchSaving) return;
    const draft = getOrCreateDraft(model);
    const patch = computeDraftPatch(model, draft);
    if (patch.hasError) {
      rowFeedback.set(model.qualifiedKey, { tone: "error", text: patch.errors.context || patch.errors.output });
      renderContent();
      return;
    }
    if (!patch.hasChanges) {
      rowFeedback.set(model.qualifiedKey, { tone: "neutral", text: "当前模型没有待保存的修改。" });
      renderContent();
      return;
    }

    savingKeys.add(model.qualifiedKey);
    rowFeedback.set(model.qualifiedKey, { tone: "neutral", text: "正在保存并核对…" });
    globalNotice = null;
    renderHeaderAndToolbar();
    renderContent();

    try {
      const result = await ctx.core.request("providers.updateModel", {
        providerId: model.provider,
        model: model.qualifiedKey,
        edit: patch.edit,
      });
      if (disposed) return;
      recordSavedModelOutputs(knownOutputs, result);
      drafts.delete(model.qualifiedKey);
      notifyOtherViews();

      let refreshed = true;
      try {
        const latest = await ctx.core.request("models.list");
        if (!disposed) {
          models = extractModelItems(latest).map(item => normalizeModelItem(item, knownOutputs));
          rebuildProviderOptions();
        }
      } catch {
        refreshed = false;
      }
      if (disposed) return;
      rowFeedback.set(model.qualifiedKey, {
        tone: "success",
        text: refreshed
          ? "已保存并重新拉取模型列表核对生效。"
          : "配置已写入，但重新拉取列表失败，请点击右上角刷新。",
      });
    } catch (err) {
      if (disposed) return;
      rowFeedback.set(model.qualifiedKey, {
        tone: "error",
        text: `保存失败：${errorMessage(err, "请检查参数后重试。")}`,
      });
    } finally {
      savingKeys.delete(model.qualifiedKey);
      if (!disposed) {
        renderHeaderAndToolbar();
        renderContent();
      }
    }
  }

  async function saveAllDirty() {
    if (batchSaving) return;
    const dirtyEntries = collectDirtyEntries();
    if (!dirtyEntries.length) return;

    const invalid = dirtyEntries.find(item => item.patch.hasError);
    if (invalid) {
      expandedKey = invalid.model.qualifiedKey;
      globalNotice = {
        tone: "error",
        text: `模型 ${invalid.model.name} 存在输入错误：${invalid.patch.errors.context || invalid.patch.errors.output}`,
      };
      renderContent();
      return;
    }

    const actionable = dirtyEntries.filter(item => item.patch.hasChanges);
    if (!actionable.length) return;

    const byProvider = new Map();
    for (const entry of actionable) {
      const list = byProvider.get(entry.model.provider) || [];
      list.push(entry);
      byProvider.set(entry.model.provider, list);
    }

    batchSaving = true;
    globalNotice = null;
    renderHeaderAndToolbar();
    renderContent();

    let savedCount = 0;
    const failedProviders = [];

    try {
      for (const [providerId, group] of byProvider.entries()) {
        if (disposed) return;
        try {
          const result = await ctx.core.request("providers.updateModels", {
            providerId,
            models: group.map(item => ({
              model: item.model.qualifiedKey,
              edit: item.patch.edit,
            })),
          });
          if (disposed) return;
          recordSavedModelOutputs(knownOutputs, result);
          for (const item of group) {
            drafts.delete(item.model.qualifiedKey);
            rowFeedback.set(item.model.qualifiedKey, { tone: "success", text: "已通过批量保存核对生效。" });
            savedCount += 1;
          }
        } catch (err) {
          const msg = errorMessage(err, "批量保存失败");
          failedProviders.push(`${providerId}（${msg}）`);
          for (const item of group) {
            rowFeedback.set(item.model.qualifiedKey, { tone: "error", text: `批量保存失败：${msg}` });
          }
        }
      }

      if (savedCount > 0) {
        notifyOtherViews();
      }

      let refreshed = true;
      try {
        const latest = await ctx.core.request("models.list");
        if (!disposed) {
          models = extractModelItems(latest).map(item => normalizeModelItem(item, knownOutputs));
          rebuildProviderOptions();
        }
      } catch {
        refreshed = false;
      }

      if (disposed) return;
      if (failedProviders.length === 0) {
        globalNotice = {
          tone: "success",
          text: refreshed
            ? `已批量保存 ${savedCount} 个模型，并重新拉取列表验证生效。`
            : `已批量保存 ${savedCount} 个模型，但刷新列表失败，请手动刷新。`,
        };
      } else {
        globalNotice = {
          tone: "error",
          text: `成功保存 ${savedCount} 个模型；以下供应商保存失败：${failedProviders.join("；")}`,
        };
      }
    } finally {
      batchSaving = false;
      if (!disposed) {
        renderHeaderAndToolbar();
        renderContent();
      }
    }
  }

  async function requestSuggestion(model) {
    if (model.readonly || suggestingKeys.has(model.qualifiedKey) || savingKeys.has(model.qualifiedKey) || batchSaving) {
      return;
    }
    const draft = getOrCreateDraft(model);
    suggestingKeys.add(model.qualifiedKey);
    draft.suggestNote = "正在查询推荐参数…";
    renderContent();

    try {
      const [officialRes, suggestionRes] = await Promise.allSettled([
        ctx.core.request("models.list"),
        ctx.core.request("providers.modelSuggestion", {
          providerId: model.provider,
          model: model.qualifiedKey,
        }),
      ]);
      if (disposed) return;

      const officialItems = officialRes.status === "fulfilled"
        ? extractModelItems(officialRes.value).map(item => normalizeModelItem(item, knownOutputs))
        : [];
      const officialMatch = officialItems.find(
        item => item.provider === model.provider && (item.qualifiedKey === model.qualifiedKey || item.modelId === model.modelId),
      ) || null;
      const suggestion = suggestionRes.status === "fulfilled" ? suggestionRes.value?.suggestion : null;

      if (!suggestion && !officialMatch) {
        const hasErr = officialRes.status === "rejected" || suggestionRes.status === "rejected";
        draft.suggestNote = hasErr
          ? "暂时无法读取模型目录，请稍后重试。"
          : "公共目录暂未收录该模型的推荐参数。";
        renderContent();
        return;
      }

      const applied = applySuggestionToDraft(model, draft, suggestion, officialMatch);
      if (!applied.applied.length && !applied.skippedOutput) {
        draft.suggestNote = "未发现该模型的新增推荐参数。";
      } else {
        const parts = [];
        if (applied.sourceLabel) parts.push(`参考来源：${applied.sourceLabel}`);
        if (applied.applied.length) parts.push(`已填充 ${applied.applied.join("、")}`);
        if (applied.skippedOutput) parts.push("推荐输出上限超过当前上下文，已保留原输出设置");
        parts.push("请核对后保存。");
        draft.suggestNote = parts.join("；");
      }
    } catch (err) {
      if (disposed) return;
      draft.suggestNote = `获取推荐参数失败：${errorMessage(err, "请重试。")}`;
    } finally {
      suggestingKeys.delete(model.qualifiedKey);
      if (!disposed) {
        renderHeaderAndToolbar();
        renderContent();
      }
    }
  }

  const header = doc.createElement("header");
  header.className = "ekdp-mc-header";
  const heading = doc.createElement("div");
  heading.className = "ekdp-mc-heading";
  const titleRow = doc.createElement("div");
  titleRow.className = "ekdp-mc-title-row";
  const titleEl = doc.createElement("h3");
  titleEl.className = "ekdp-mc-title";
  titleEl.textContent = "模型能力与上限";
  const summaryBadges = doc.createElement("div");
  summaryBadges.className = "ekdp-mc-group-meta";
  titleRow.append(titleEl, summaryBadges);
  const subtitleEl = doc.createElement("p");
  subtitleEl.className = "ekdp-mc-subtitle";
  subtitleEl.textContent = "管理各供应商模型的输入能力、思考模式与力度、上下文窗口及最大输出上限，支持推荐参数填充与批量保存。";
  heading.append(titleRow, subtitleEl);
  header.append(heading);

  const toolbar = doc.createElement("div");
  toolbar.className = "ekdp-mc-toolbar";
  const searchWrap = doc.createElement("div");
  searchWrap.className = "ekdp-mc-search-wrap";
  const searchInput = trackPersistent(kit.createInput({
    value: "",
    placeholder: "搜索模型名称、ID 或供应商…",
    ariaLabel: "搜索模型",
    onInput: (val) => {
      searchQuery = val.trim().toLowerCase();
      renderContent();
    },
  }));
  searchWrap.append(searchInput);

  const filterWrap = doc.createElement("div");
  filterWrap.className = "ekdp-mc-filter-wrap";
  let providerSelect = null;

  function rebuildProviderOptions() {
    const providerSet = new Set();
    for (const model of models) {
      providerSet.add(model.provider || "__unknown__");
    }
    const providers = [...providerSet].sort((a, b) => a.localeCompare(b));
    const opts = [
      { value: "__all__", label: "全部供应商" },
      { value: "__editable__", label: "仅可编辑模型" },
      { value: "__dirty__", label: "仅待保存修改" },
      ...providers.map(p => ({
        value: p,
        label: p === "__unknown__" ? "未关联供应商" : p,
      })),
    ];
    if (!opts.some(o => o.value === providerFilter)) {
      providerFilter = "__all__";
    }
    if (providerSelect) {
      providerSelect.dispose?.();
      providerSelect.remove();
    }
    providerSelect = kit.createSelect({
      value: providerFilter,
      options: opts,
      ariaLabel: "按供应商筛选",
      onChange: (val) => {
        providerFilter = val;
        renderContent();
      },
    });
    filterWrap.replaceChildren(providerSelect);
  }

  const toolbarActions = doc.createElement("div");
  toolbarActions.className = "ekdp-mc-toolbar-actions";
  const refreshBtn = trackPersistent(kit.createButton({
    label: "刷新列表",
    variant: "secondary",
    size: "md",
    onClick: () => {
      globalNotice = null;
      void fetchModels({ preserveDrafts: true });
    },
  }));
  toolbarActions.append(refreshBtn);
  toolbar.append(searchWrap, filterWrap, toolbarActions);

  const bannerHost = doc.createElement("div");
  const contentHost = doc.createElement("div");

  root.append(header, toolbar, bannerHost, contentHost);
  container.replaceChildren(root);

  let headerBadgeDisposers = [];
  function renderHeaderAndToolbar() {
    for (const fn of headerBadgeDisposers.splice(0, headerBadgeDisposers.length)) {
      try {
        fn();
      } catch {
        // ignore
      }
    }
    summaryBadges.replaceChildren();

    const editableCount = models.filter(m => !m.readonly).length;
    const dirtyCount = collectDirtyEntries().length;

    const totalBadge = kit.createBadge({ label: `共 ${models.length} 个模型`, tone: "neutral" });
    headerBadgeDisposers.push(() => totalBadge.dispose?.());
    summaryBadges.append(totalBadge);

    if (editableCount > 0) {
      const editBadge = kit.createBadge({ label: `可编辑 ${editableCount}`, tone: "info" });
      headerBadgeDisposers.push(() => editBadge.dispose?.());
      summaryBadges.append(editBadge);
    }

    if (dirtyCount > 0) {
      const dirtyBadge = kit.createBadge({ label: `待保存 ${dirtyCount}`, tone: "warning" });
      headerBadgeDisposers.push(() => dirtyBadge.dispose?.());
      summaryBadges.append(dirtyBadge);
    }

    setButtonState(refreshBtn, {
      label: loading ? "刷新中…" : "刷新列表",
      disabled: loading || batchSaving,
      loading,
    });
  }

  function renderBanners() {
    disposeBannerHandles();
    const dirtyEntries = collectDirtyEntries();
    bannerHost.replaceChildren();

    if (globalNotice) {
      const noticeEl = doc.createElement("div");
      noticeEl.className = `ekdp-mc-banner ekdp-mc-banner--${globalNotice.tone === "error" ? "error" : "success"}`;
      noticeEl.setAttribute("role", "status");
      noticeEl.setAttribute("aria-live", "polite");
      const copy = doc.createElement("span");
      copy.className = "ekdp-mc-banner-copy";
      copy.textContent = globalNotice.text;
      const dismissBtn = trackBanner(kit.createButton({
        label: "知道了",
        variant: "ghost",
        size: "sm",
        onClick: () => {
          globalNotice = null;
          renderBanners();
        },
      }));
      noticeEl.append(copy, dismissBtn);
      bannerHost.append(noticeEl);
    }

    if (dirtyEntries.length > 0) {
      const providerCount = new Set(dirtyEntries.map(item => item.model.provider)).size;
      const dirtyBar = doc.createElement("div");
      dirtyBar.className = "ekdp-mc-banner ekdp-mc-banner--dirty";
      const copy = doc.createElement("div");
      copy.className = "ekdp-mc-banner-copy";
      copy.textContent = `当前有 ${dirtyEntries.length} 个模型存在未保存改动（涉及 ${providerCount} 个供应商）。`;

      const actions = doc.createElement("div");
      actions.className = "ekdp-mc-banner-actions";
      const discardBtn = trackBanner(kit.createButton({
        label: "放弃全部修改",
        variant: "ghost",
        size: "sm",
        disabled: batchSaving,
        onClick: () => {
          drafts.clear();
          rowFeedback.clear();
          globalNotice = null;
          renderHeaderAndToolbar();
          renderContent();
        },
      }));
      const batchBtn = trackBanner(kit.createButton({
        label: batchSaving ? "批量保存中…" : `批量保存全部 (${dirtyEntries.length})`,
        variant: "primary",
        size: "sm",
        disabled: batchSaving,
        loading: batchSaving,
        onClick: () => void saveAllDirty(),
      }));
      actions.append(discardBtn, batchBtn);
      dirtyBar.append(copy, actions);
      bannerHost.append(dirtyBar);
    }
  }

  function filterModels() {
    return models.filter(model => {
      if (providerFilter === "__editable__" && model.readonly) return false;
      if (providerFilter === "__dirty__") {
        const draft = drafts.get(model.qualifiedKey);
        if (!draft || !computeDraftPatch(model, draft).dirty) return false;
      } else if (providerFilter !== "__all__" && providerFilter !== "__editable__") {
        const key = model.provider || "__unknown__";
        if (key !== providerFilter) return false;
      }
      if (!searchQuery) return true;
      const haystack = [
        model.name,
        model.modelId,
        model.qualifiedKey,
        model.provider,
        ...model.knownCaps,
        ...model.customCaps,
        model.thinking,
      ].join(" ").toLowerCase();
      return haystack.includes(searchQuery);
    });
  }

  function renderModelSummaryTags(model, draft) {
    const wrap = doc.createElement("div");
    wrap.className = "ekdp-mc-item-summary";

    const caps = draft ? KNOWN_CAPABILITIES.filter(c => draft.caps.has(c.key)) : KNOWN_CAPABILITIES.filter(c => model.knownCaps.includes(c.key));
    const thinking = draft ? draft.thinking : model.thinking;
    const contextVal = draft
      ? (parseTokenSize(draft.contextText).value ?? model.maxContextSize)
      : model.maxContextSize;
    const outputVal = draft
      ? (draft.outputTouched
        ? (draft.outputCleared ? null : parseTokenSize(draft.outputText).value)
        : model.maxOutputSize)
      : model.maxOutputSize;

    for (const cap of caps) {
      const tag = doc.createElement("span");
      tag.className = "ekdp-mc-tag";
      tag.textContent = cap.short;
      wrap.append(tag);
    }
    if (thinking !== "none") {
      const tag = doc.createElement("span");
      tag.className = "ekdp-mc-tag ekdp-mc-tag--accent";
      tag.textContent = thinking === "always" ? "始终思考" : "思考";
      wrap.append(tag);
    }
    if (contextVal > 0) {
      const tag = doc.createElement("span");
      tag.className = "ekdp-mc-tag";
      tag.textContent = `上下文 ${formatTokenSize(contextVal)}`;
      wrap.append(tag);
    }
    if (typeof outputVal === "number" && outputVal > 0) {
      const tag = doc.createElement("span");
      tag.className = "ekdp-mc-tag";
      tag.textContent = `输出 ${formatTokenSize(outputVal)}`;
      wrap.append(tag);
    }
    if (model.readonly) {
      wrap.append(trackList(kit.createBadge({ label: "只读", tone: "neutral" })));
    } else if (draft && computeDraftPatch(model, draft).dirty) {
      wrap.append(trackList(kit.createBadge({ label: "待保存", tone: "warning" })));
    }

    const chevron = doc.createElement("span");
    chevron.className = "ekdp-mc-chevron";
    chevron.append(createChevronIcon(doc));
    wrap.append(chevron);
    return wrap;
  }

  function renderEditor(model) {
    const editor = doc.createElement("div");
    editor.className = "ekdp-mc-editor";
    const draft = getOrCreateDraft(model);
    const patch = computeDraftPatch(model, draft);
    const isSaving = savingKeys.has(model.qualifiedKey) || batchSaving;
    const isSuggesting = suggestingKeys.has(model.qualifiedKey);
    const locked = model.readonly || isSaving;

    if (model.readonly) {
      const note = doc.createElement("div");
      note.className = "ekdp-mc-readonly-note";
      note.textContent = model.readonlyReason;
      editor.append(note);
    } else {
      const suggestBar = doc.createElement("div");
      suggestBar.className = "ekdp-mc-suggest-bar";
      const suggestNote = doc.createElement("span");
      suggestNote.className = "ekdp-mc-suggest-note";
      suggestNote.setAttribute("role", "status");
      suggestNote.textContent = draft.suggestNote || "可从公共模型目录与官方目录查询该模型的推荐能力、上下文窗口与最大输出上限。";
      const suggestBtn = trackList(kit.createButton({
        label: isSuggesting ? "查询中…" : "获取推荐参数",
        variant: "secondary",
        size: "sm",
        disabled: locked || isSuggesting,
        loading: isSuggesting,
        onClick: () => void requestSuggestion(model),
      }));
      suggestBar.append(suggestNote, suggestBtn);
      editor.append(suggestBar);
    }

    const capSection = doc.createElement("div");
    capSection.className = "ekdp-mc-section";
    const capLabel = doc.createElement("div");
    capLabel.className = "ekdp-mc-section-label";
    capLabel.textContent = "输入与调用能力";
    const capPills = doc.createElement("div");
    capPills.className = "ekdp-mc-pills";
    capPills.setAttribute("role", "group");
    capPills.setAttribute("aria-label", "输入与调用能力");
    for (const cap of KNOWN_CAPABILITIES) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "ekdp-mc-pill";
      btn.disabled = locked;
      btn.setAttribute("aria-pressed", String(draft.caps.has(cap.key)));
      const dot = doc.createElement("span");
      dot.className = "ekdp-mc-dot";
      dot.setAttribute("aria-hidden", "true");
      btn.append(dot, doc.createTextNode(`${cap.label} (${cap.key})`));
      btn.addEventListener("click", () => {
        if (locked) return;
        if (draft.caps.has(cap.key)) draft.caps.delete(cap.key);
        else draft.caps.add(cap.key);
        rowFeedback.delete(model.qualifiedKey);
        renderHeaderAndToolbar();
        renderContent();
      });
      capPills.append(btn);
    }
    capSection.append(capLabel, capPills);

    if (model.customCaps.length > 0) {
      const customWrap = doc.createElement("div");
      customWrap.className = "ekdp-mc-custom-caps";
      customWrap.append(doc.createTextNode("扩展能力（保存时自动保留）："));
      for (const extra of model.customCaps) {
        const tag = doc.createElement("span");
        tag.className = "ekdp-mc-tag";
        tag.textContent = extra;
        customWrap.append(tag);
      }
      capSection.append(customWrap);
    }
    editor.append(capSection);

    const thinkSection = doc.createElement("div");
    thinkSection.className = "ekdp-mc-section";
    const thinkLabel = doc.createElement("div");
    thinkLabel.className = "ekdp-mc-section-label";
    thinkLabel.textContent = "思考模式与力度";
    const thinkGrid = doc.createElement("div");
    thinkGrid.className = "ekdp-mc-thinking-grid";

    const modePills = doc.createElement("div");
    modePills.className = "ekdp-mc-pills";
    modePills.setAttribute("role", "group");
    modePills.setAttribute("aria-label", "思考模式");
    for (const mode of THINKING_MODES) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "ekdp-mc-pill";
      btn.disabled = locked;
      btn.title = mode.hint;
      btn.setAttribute("aria-pressed", String(draft.thinking === mode.key));
      btn.textContent = mode.label;
      btn.addEventListener("click", () => {
        if (locked) return;
        draft.thinking = mode.key;
        if (mode.key !== "toggle") draft.adaptiveThinking = false;
        rowFeedback.delete(model.qualifiedKey);
        renderHeaderAndToolbar();
        renderContent();
      });
      modePills.append(btn);
    }

    const activeModeMeta = THINKING_MODES.find(m => m.key === draft.thinking);
    const modeHint = doc.createElement("p");
    modeHint.className = "ekdp-mc-help";
    modeHint.textContent = activeModeMeta ? activeModeMeta.hint : "";

    const switchBox = doc.createElement("div");
    switchBox.className = "ekdp-mc-switch-box";
    const adaptiveSwitch = trackList(kit.createSwitch({
      checked: draft.thinking === "toggle" && draft.adaptiveThinking,
      label: "自适应思考 (adaptive_thinking)",
      description: draft.thinking === "toggle"
        ? "允许模型按任务复杂度动态调整思考深度。"
        : "仅在「可切换」思考模式下可配置自适应思考。",
      disabled: locked || draft.thinking !== "toggle",
      ariaLabel: "自适应思考",
      onChange: (checked) => {
        if (locked || draft.thinking !== "toggle") return;
        draft.adaptiveThinking = checked;
        rowFeedback.delete(model.qualifiedKey);
        renderHeaderAndToolbar();
        renderContent();
      },
    }));
    switchBox.append(adaptiveSwitch);

    const effortWrap = doc.createElement("div");
    effortWrap.className = "ekdp-mc-section";
    const effortLabel = doc.createElement("div");
    effortLabel.className = "ekdp-mc-section-label";
    effortLabel.textContent = "支持的思考力度 (support_efforts)";
    const effortPills = doc.createElement("div");
    effortPills.className = "ekdp-mc-pills";
    effortPills.setAttribute("role", "group");
    effortPills.setAttribute("aria-label", "支持的思考力度");
    const allEfforts = [...new Set([...STANDARD_EFFORTS, ...model.supportEfforts, ...draft.efforts])];
    for (const effort of allEfforts) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "ekdp-mc-pill";
      btn.disabled = locked || draft.thinking === "none";
      btn.setAttribute("aria-pressed", String(draft.thinking !== "none" && draft.efforts.has(effort)));
      btn.textContent = effort;
      btn.addEventListener("click", () => {
        if (locked || draft.thinking === "none") return;
        if (draft.efforts.has(effort)) draft.efforts.delete(effort);
        else draft.efforts.add(effort);
        rowFeedback.delete(model.qualifiedKey);
        renderHeaderAndToolbar();
        renderContent();
      });
      effortPills.append(btn);
    }
    effortWrap.append(effortLabel, effortPills);

    thinkGrid.append(modePills, modeHint, switchBox, effortWrap);
    thinkSection.append(thinkLabel, thinkGrid);
    editor.append(thinkSection);

    const limitsGrid = doc.createElement("div");
    limitsGrid.className = "ekdp-mc-limits-grid";

    const contextField = doc.createElement("div");
    contextField.className = "ekdp-mc-field";
    const contextLabel = doc.createElement("div");
    contextLabel.className = "ekdp-mc-section-label";
    contextLabel.textContent = "上下文窗口 (max_context_size)";
    const contextHelp = doc.createElement("p");
    contextHelp.className = "ekdp-mc-help";
    const contextErr = doc.createElement("p");
    contextErr.className = "ekdp-mc-error";
    contextErr.setAttribute("role", "status");

    const outputField = doc.createElement("div");
    outputField.className = "ekdp-mc-field";
    const outputLabel = doc.createElement("div");
    outputLabel.className = "ekdp-mc-section-label";
    outputLabel.textContent = "最大输出上限 (max_output_size)";
    const outputHelp = doc.createElement("p");
    outputHelp.className = "ekdp-mc-help";
    const outputErr = doc.createElement("p");
    outputErr.className = "ekdp-mc-error";
    outputErr.setAttribute("role", "status");

    const contextPresetButtons = [];
    const outputPresetButtons = [];
    let clearOutputPresetBtn = null;
    let saveBtn = null;
    let resetBtn = null;
    let statusEl = null;

    function syncLiveValidation() {
      const livePatch = computeDraftPatch(model, draft);
      const parsedCtx = parseTokenSize(draft.contextText);
      const parsedOut = parseTokenSize(draft.outputText);

      contextErr.textContent = livePatch.errors.context;
      contextHelp.textContent = livePatch.errors.context
        ? ""
        : (parsedCtx.value
          ? `${parsedCtx.value.toLocaleString("zh-CN")} tokens · 支持正整数或 K / M`
          : "请输入正整数或等效 K / M 值");

      outputErr.textContent = livePatch.errors.output;
      if (livePatch.errors.output) {
        outputHelp.textContent = "";
      } else if (draft.outputCleared) {
        outputHelp.textContent = "将发送 max_output_size: null，清除显式输出上限并恢复模型默认。";
      } else if (parsedOut.value) {
        outputHelp.textContent = `${parsedOut.value.toLocaleString("zh-CN")} tokens · 需不大于上下文窗口`;
      } else if (model.maxOutputSize === undefined) {
        outputHelp.textContent = "留空保持现有配置不变；点击「不限制」可显式清除上限。";
      } else {
        outputHelp.textContent = "留空使用模型默认输出上限。";
      }

      for (const item of contextPresetButtons) {
        item.btn.setAttribute("aria-pressed", String(!parsedCtx.error && parsedCtx.value === item.value));
      }
      for (const item of outputPresetButtons) {
        item.btn.setAttribute("aria-pressed", String(!draft.outputCleared && !parsedOut.error && parsedOut.value === item.value));
      }
      if (clearOutputPresetBtn) {
        const isUnbounded = draft.outputCleared || (model.maxOutputSize === null && !draft.outputText.trim());
        clearOutputPresetBtn.setAttribute("aria-pressed", String(isUnbounded));
      }

      if (saveBtn) {
        setButtonState(saveBtn, {
          label: isSaving ? "保存中…" : "保存此模型",
          disabled: locked || livePatch.hasError || !livePatch.hasChanges,
          loading: isSaving,
        });
      }
      if (resetBtn) {
        setButtonState(resetBtn, {
          disabled: locked || (!livePatch.dirty && !draft.suggestNote),
        });
      }
      if (statusEl && !rowFeedback.has(model.qualifiedKey)) {
        statusEl.className = "ekdp-mc-status";
        if (model.readonly) {
          statusEl.textContent = "内置托管模型只读。";
        } else if (livePatch.hasError) {
          statusEl.className = "ekdp-mc-status is-error";
          statusEl.textContent = "请先修正标红的数值边界错误。";
        } else if (livePatch.hasChanges) {
          statusEl.textContent = "存在未保存修改，可单条保存或使用顶部批量保存。";
        } else {
          statusEl.textContent = "当前无未保存修改。";
        }
      }
      renderHeaderAndToolbar();
      renderBanners();
    }

    const contextInput = trackList(kit.createInput({
      value: draft.contextText,
      placeholder: "例如 128K 或 131072",
      disabled: locked,
      ariaLabel: "上下文窗口",
      onInput: (val) => {
        draft.contextText = val;
        rowFeedback.delete(model.qualifiedKey);
        syncLiveValidation();
      },
    }));
    const contextPresetsRow = doc.createElement("div");
    contextPresetsRow.className = "ekdp-mc-presets";
    for (const preset of CONTEXT_PRESETS) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "ekdp-mc-preset";
      btn.textContent = preset.label;
      btn.disabled = locked;
      btn.addEventListener("click", () => {
        if (locked) return;
        draft.contextText = preset.label;
        contextInput.value = preset.label;
        rowFeedback.delete(model.qualifiedKey);
        syncLiveValidation();
      });
      contextPresetButtons.push({ btn, value: preset.value });
      contextPresetsRow.append(btn);
    }
    contextField.append(contextLabel, contextInput, contextPresetsRow, contextHelp, contextErr);

    const outputInput = trackList(kit.createInput({
      value: draft.outputText,
      placeholder: model.maxOutputSize === undefined ? "保持原值（或输入如 16K）" : "留空使用默认（如 16K）",
      disabled: locked,
      ariaLabel: "最大输出上限",
      onInput: (val) => {
        draft.outputText = val;
        draft.outputTouched = true;
        draft.outputCleared = false;
        rowFeedback.delete(model.qualifiedKey);
        syncLiveValidation();
      },
    }));
    const outputPresetsRow = doc.createElement("div");
    outputPresetsRow.className = "ekdp-mc-presets";
    for (const preset of OUTPUT_PRESETS) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "ekdp-mc-preset";
      btn.textContent = preset.label;
      btn.disabled = locked;
      btn.addEventListener("click", () => {
        if (locked) return;
        draft.outputText = preset.label;
        draft.outputTouched = true;
        draft.outputCleared = false;
        outputInput.value = preset.label;
        rowFeedback.delete(model.qualifiedKey);
        syncLiveValidation();
      });
      outputPresetButtons.push({ btn, value: preset.value });
      outputPresetsRow.append(btn);
    }
    clearOutputPresetBtn = doc.createElement("button");
    clearOutputPresetBtn.type = "button";
    clearOutputPresetBtn.className = "ekdp-mc-preset";
    clearOutputPresetBtn.textContent = "不限制";
    clearOutputPresetBtn.disabled = locked;
    clearOutputPresetBtn.addEventListener("click", () => {
      if (locked) return;
      draft.outputText = "";
      draft.outputTouched = true;
      draft.outputCleared = true;
      outputInput.value = "";
      rowFeedback.delete(model.qualifiedKey);
      syncLiveValidation();
    });
    outputPresetsRow.append(clearOutputPresetBtn);
    outputField.append(outputLabel, outputInput, outputPresetsRow, outputHelp, outputErr);

    limitsGrid.append(contextField, outputField);
    editor.append(limitsGrid);

    const footer = doc.createElement("div");
    footer.className = "ekdp-mc-editor-foot";
    statusEl = doc.createElement("span");
    statusEl.className = "ekdp-mc-status";
    statusEl.setAttribute("role", "status");
    const feedback = rowFeedback.get(model.qualifiedKey);
    if (feedback) {
      statusEl.textContent = feedback.text;
      if (feedback.tone === "error") statusEl.classList.add("is-error");
      else if (feedback.tone === "success") statusEl.classList.add("is-success");
    }

    const actions = doc.createElement("div");
    actions.className = "ekdp-mc-editor-actions";
    if (!model.readonly) {
      resetBtn = trackList(kit.createButton({
        label: "重置草稿",
        variant: "ghost",
        size: "sm",
        disabled: locked || (!patch.dirty && !draft.suggestNote),
        onClick: () => {
          drafts.delete(model.qualifiedKey);
          rowFeedback.delete(model.qualifiedKey);
          renderHeaderAndToolbar();
          renderContent();
        },
      }));
      saveBtn = trackList(kit.createButton({
        label: isSaving ? "保存中…" : "保存此模型",
        variant: "primary",
        size: "sm",
        disabled: locked || patch.hasError || !patch.hasChanges,
        loading: isSaving,
        onClick: () => void saveSingleModel(model),
      }));
      actions.append(resetBtn, saveBtn);
    }

    footer.append(statusEl, actions);
    editor.append(footer);
    syncLiveValidation();
    return editor;
  }

  function renderContent() {
    disposeListHandles();
    renderBanners();
    contentHost.replaceChildren();

    if (loading && models.length === 0) {
      contentHost.append(trackList(kit.createLoadingState({ label: "正在读取模型目录…" })));
      return;
    }

    if (loadError && models.length === 0) {
      contentHost.append(trackList(kit.createEmptyState({
        title: "读取模型列表失败",
        description: loadError,
        action: {
          label: "重试加载",
          variant: "primary",
          onClick: () => void fetchModels({ preserveDrafts: true }),
        },
      })));
      return;
    }

    const visible = filterModels();
    if (visible.length === 0) {
      const hasFilter = Boolean(searchQuery || providerFilter !== "__all__");
      contentHost.append(trackList(kit.createEmptyState({
        title: hasFilter ? "没有匹配的模型" : "暂无可用模型",
        description: hasFilter
          ? "请调整搜索关键词或供应商筛选条件。"
          : "请先在官方「模型供应商」设置中添加并保存供应商及模型，随后点击刷新。",
        action: hasFilter
          ? {
            label: "清空筛选",
            variant: "secondary",
            onClick: () => {
              searchQuery = "";
              providerFilter = "__all__";
              searchInput.value = "";
              rebuildProviderOptions();
              renderContent();
            },
          }
          : {
            label: "刷新模型列表",
            variant: "secondary",
            onClick: () => void fetchModels({ preserveDrafts: true }),
          },
      })));
      return;
    }

    const groups = new Map();
    for (const model of visible) {
      const groupKey = model.provider || "__unknown__";
      const list = groups.get(groupKey) || [];
      list.push(model);
      groups.set(groupKey, list);
    }

    const orderedProviders = [...groups.keys()].sort((a, b) => {
      const aManaged = a.startsWith("managed:") ? 1 : 0;
      const bManaged = b.startsWith("managed:") ? 1 : 0;
      if (aManaged !== bManaged) return aManaged - bManaged;
      return a.localeCompare(b);
    });

    const groupsContainer = doc.createElement("div");
    groupsContainer.className = "ekdp-mc-groups";

    for (const providerKey of orderedProviders) {
      const groupModels = groups.get(providerKey);
      const groupEl = doc.createElement("div");
      groupEl.className = "ekdp-mc-group";

      const head = doc.createElement("div");
      head.className = "ekdp-mc-group-head";
      const groupTitle = doc.createElement("div");
      groupTitle.className = "ekdp-mc-group-title";
      const providerLabel = doc.createElement("span");
      providerLabel.className = "ekdp-mc-provider-name";
      providerLabel.textContent = providerKey === "__unknown__" ? "未关联供应商" : providerKey;
      groupTitle.append(providerLabel);

      const groupMeta = doc.createElement("div");
      groupMeta.className = "ekdp-mc-group-meta";
      groupMeta.append(trackList(kit.createBadge({ label: `${groupModels.length} 个模型`, tone: "neutral" })));
      if (providerKey.startsWith("managed:")) {
        groupMeta.append(trackList(kit.createBadge({ label: "官方托管只读", tone: "neutral" })));
      }
      head.append(groupTitle, groupMeta);

      const listEl = doc.createElement("div");
      listEl.className = "ekdp-mc-list";

      for (const model of groupModels) {
        const isExpanded = expandedKey === model.qualifiedKey;
        const draft = drafts.get(model.qualifiedKey);
        const isDirty = Boolean(draft && !model.readonly && computeDraftPatch(model, draft).dirty);

        const itemEl = doc.createElement("div");
        itemEl.className = isExpanded ? "ekdp-mc-item is-expanded" : "ekdp-mc-item";

        const rowBtn = doc.createElement("button");
        rowBtn.type = "button";
        rowBtn.className = "ekdp-mc-item-row";
        rowBtn.setAttribute("aria-expanded", String(isExpanded));
        rowBtn.addEventListener("click", () => {
          expandedKey = isExpanded ? "" : model.qualifiedKey;
          renderContent();
        });

        const main = doc.createElement("div");
        main.className = "ekdp-mc-item-main";
        const nameLine = doc.createElement("div");
        nameLine.className = "ekdp-mc-item-name-line";
        if (isDirty) {
          const dot = doc.createElement("span");
          dot.className = "ekdp-mc-dirty-dot";
          dot.setAttribute("aria-hidden", "true");
          nameLine.append(dot);
        }
        const nameSpan = doc.createElement("span");
        nameSpan.className = "ekdp-mc-item-name";
        nameSpan.textContent = model.name;
        nameLine.append(nameSpan);

        const idSpan = doc.createElement("span");
        idSpan.className = "ekdp-mc-item-id";
        idSpan.textContent = model.modelId || model.qualifiedKey;

        main.append(nameLine, idSpan);
        rowBtn.append(main, renderModelSummaryTags(model, draft));
        itemEl.append(rowBtn);

        if (isExpanded) {
          itemEl.append(renderEditor(model));
        }
        listEl.append(itemEl);
      }

      groupEl.append(head, listEl);
      groupsContainer.append(groupEl);
    }

    contentHost.append(groupsContainer);
  }

  const onSyncEvent = (event) => {
    if (disposed || selfDispatching) return;
    if (event?.detail?.source === instanceId) return;
    void fetchModels({ preserveDrafts: true });
  };
  const onExternalConfigSaved = () => {
    if (disposed || selfDispatching) return;
    void fetchModels({ preserveDrafts: true });
  };
  const focusPanel = () => {
    if (disposed || !root.isConnected) return;
    root.scrollIntoView?.({ behavior: "smooth", block: "start" });
    root.focus?.();
    root.classList.add("is-focused");
    if (focusTimer) clearTimeout(focusTimer);
    focusTimer = setTimeout(() => {
      root.classList.remove("is-focused");
      focusTimer = null;
    }, 1200);
  };
  const onFocusEvent = () => {
    focusPanel();
  };
  win?.addEventListener?.(SYNC_EVENT, onSyncEvent);
  win?.addEventListener?.("ekd:config-saved", onExternalConfigSaved);
  win?.addEventListener?.(FOCUS_EVENT, onFocusEvent);

  options.onMounted?.({ root, focus: focusPanel });

  rebuildProviderOptions();
  renderHeaderAndToolbar();
  void fetchModels({ preserveDrafts: false });

  return () => {
    if (disposed) return;
    disposed = true;
    if (focusTimer) {
      clearTimeout(focusTimer);
      focusTimer = null;
    }
    win?.removeEventListener?.(SYNC_EVENT, onSyncEvent);
    win?.removeEventListener?.("ekd:config-saved", onExternalConfigSaved);
    win?.removeEventListener?.(FOCUS_EVENT, onFocusEvent);
    stopThemeObserver();
    disposeBannerHandles();
    disposeListHandles();
    for (const fn of headerBadgeDisposers.splice(0, headerBadgeDisposers.length)) {
      try {
        fn();
      } catch {
        // ignore
      }
    }
    providerSelect?.dispose?.();
    for (const fn of persistentDisposers.splice(0, persistentDisposers.length)) {
      try {
        fn();
      } catch {
        // ignore
      }
    }
    drafts.clear();
    rowFeedback.clear();
    knownOutputs.clear();
    savingKeys.clear();
    suggestingKeys.clear();
    root.remove();
    releaseStyles();
    options.onUnmounted?.(root);
  };
}

function mountProviderFormEntry(ctx, container, onOpen) {
  const doc = container.ownerDocument || document;
  const kit = getKit(ctx, doc);
  const releaseStyles = acquireStyles(doc);
  const root = doc.createElement("div");
  root.className = "ekdp-mc-root";
  const stopThemeObserver = observeTheme(root, ctx, doc);
  let disposed = false;

  const inner = doc.createElement("div");
  inner.className = "ekdp-mc-quick-card";

  const copy = doc.createElement("div");
  copy.className = "ekdp-mc-quick-copy";
  const title = doc.createElement("span");
  title.className = "ekdp-mc-quick-title";
  title.textContent = "模型能力与输出上限";
  const meta = doc.createElement("span");
  meta.className = "ekdp-mc-quick-meta";
  meta.textContent = "配置图片/视频/工具能力、思考力度、上下文窗口与最大输出上限，支持推荐参数填充。";
  copy.append(title, meta);

  const openBtn = kit.createButton({
    label: "配置模型能力与上限",
    variant: "secondary",
    size: "sm",
    onClick: () => void onOpen(),
  });
  inner.append(copy, openBtn);

  const card = kit.createCard({ body: inner });
  root.append(card);
  container.replaceChildren(root);

  void ctx.core.request("models.list").then(res => {
    if (disposed) return;
    const items = extractModelItems(res).map(item => normalizeModelItem(item));
    const editable = items.filter(m => !m.readonly).length;
    meta.textContent = items.length > 0
      ? `当前共 ${items.length} 个模型（可编辑 ${editable} 个自定义供应商模型），支持一键获取推荐参数与批量保存。`
      : "当前尚未检测到已保存模型；保存供应商后可在此快捷进入能力与上限配置。";
  }).catch(() => {
    // keep default helper text
  });

  return () => {
    if (disposed) return;
    disposed = true;
    stopThemeObserver();
    openBtn.dispose?.();
    card.dispose?.();
    root.remove();
    releaseStyles();
  };
}

export async function activate(ctx) {
  let disposed = false;
  const disposers = [];
  const activePanels = new Set();
  let pendingFocusUntil = 0;
  let pendingFocusTimer = null;

  const focusMountedPanel = () => {
    for (const panel of activePanels) {
      if (panel.root?.isConnected) {
        pendingFocusUntil = 0;
        panel.focus();
        return true;
      }
    }
    return false;
  };

  const dispatchFocusEvent = () => {
    if (typeof window === "undefined" || typeof CustomEvent !== "function") return;
    try {
      window.dispatchEvent(new CustomEvent(FOCUS_EVENT));
    } catch {
      // ignore
    }
  };

  const openModelConfig = async () => {
    if (disposed) return;
    pendingFocusUntil = Date.now() + 3000;
    const openSettings = typeof ctx.ui?.openSettings === "function"
      ? (tab) => ctx.ui.openSettings(tab)
      : (typeof ctx.host?.openSettings === "function" ? (tab) => ctx.host.openSettings(tab) : null);
    if (openSettings) {
      let opened = false;
      for (const tab of ["general", "kimicode-plus", "plugins-ekd"]) {
        try {
          await openSettings(tab);
          opened = true;
          break;
        } catch {
          // try next settings target
        }
      }
      if (!opened) {
        pendingFocusUntil = 0;
      }
    }
    if (disposed) return;
    if (focusMountedPanel()) return;
    dispatchFocusEvent();
    if (pendingFocusTimer) clearTimeout(pendingFocusTimer);
    pendingFocusTimer = setTimeout(() => {
      pendingFocusTimer = null;
      if (disposed || pendingFocusUntil <= Date.now()) return;
      if (focusMountedPanel()) return;
      dispatchFocusEvent();
    }, 120);
  };

  if (typeof ctx.ui?.mountSettingsSlot === "function") {
    try {
      const slotHandle = ctx.ui.mountSettingsSlot("general", (el) => {
        if (disposed) return;
        let panelRef = null;
        return mountModelConfigPanel(ctx, el, {
          onMounted: (ref) => {
            panelRef = ref;
            activePanels.add(ref);
            if (pendingFocusUntil > Date.now()) {
              pendingFocusUntil = 0;
              const schedule = typeof requestAnimationFrame === "function"
                ? requestAnimationFrame
                : (fn) => setTimeout(fn, 0);
              schedule(() => {
                if (!disposed && ref.root?.isConnected) {
                  ref.focus();
                }
              });
            }
          },
          onUnmounted: () => {
            if (panelRef) activePanels.delete(panelRef);
          },
        });
      });
      if (slotHandle) disposers.push(() => slotHandle.dispose?.());
    } catch (err) {
      ctx.log?.("warn", `挂载 general 设置插槽失败：${errorMessage(err)}`);
    }
  }

  if (typeof ctx.ui?.mount === "function") {
    try {
      const providerFormHandle = ctx.ui.mount("provider-form", (el) => {
        if (disposed) return;
        return mountProviderFormEntry(ctx, el, openModelConfig);
      });
      if (providerFormHandle) disposers.push(() => providerFormHandle.dispose?.());
    } catch {
      // 宿主尚未提供 provider-form 槽位时静默回退到 general 设置插槽与插件设置页
    }
  }

  if (ctx.commands && typeof ctx.commands.register === "function") {
    try {
      await ctx.commands.register(OPEN_COMMAND_ID, {
        title: "配置模型能力与上限",
        run: openModelConfig,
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
    pendingFocusUntil = 0;
    if (pendingFocusTimer) {
      clearTimeout(pendingFocusTimer);
      pendingFocusTimer = null;
    }
    activePanels.clear();
    for (const fn of disposers.splice(0, disposers.length)) {
      try {
        fn();
      } catch {
        // ignore teardown failures
      }
    }
  };

  ctx.onDispose?.(cleanup);
  return cleanup;
}

export const PLUGIN_ID = "kimicode-plus.model-config";
export const OPEN_COMMAND_ID = "kimicode-plus.model-config.open";

const STYLE_ATTR = "data-ekdp-mc-styles";
const TABLE_MOUNT_ATTR = "data-ekdp-mc-mount";
const DRAWER_ID = "ekdp-mc-drawer";
const SYNC_EVENT = "ekdp-mc:models-updated";
const FOCUS_EVENT = "ekdp-mc:focus-editor";
const MAX_SAFE_TOKENS = 1_000_000_000;
const FALLBACK_DELAY_MS = 1500;
const SLIDERS_ICON_PATHS = [
  "M3.7 5.1h6.4a1 1 0 0 1 0 2H3.7a1 1 0 0 1 0-2Z",
  "M15.5 4.2a3.7 3.7 0 1 0 0 7.4 3.7 3.7 0 0 0 0-7.4Zm0 2a1.7 1.7 0 1 1 0 3.4 1.7 1.7 0 0 1 0-3.4Z",
  "M13.9 15.1h6.4a1 1 0 0 1 0 2h-6.4a1 1 0 0 1 0-2Z",
  "M8.5 12.4a3.7 3.7 0 1 0 0 7.4 3.7 3.7 0 0 0 0-7.4Zm0 2a1.7 1.7 0 1 1 0 3.4 1.7 1.7 0 0 1 0-3.4Z",
];
const CHEVRON_DOWN_PATHS = ["M6.7 9.3a1 1 0 0 1 1.4 0L12 13.2l3.9-3.9a1 1 0 1 1 1.4 1.4l-4.6 4.6a1 1 0 0 1-1.4 0l-4.6-4.6a1 1 0 0 1 0-1.4Z"];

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
  --ekdp-bg: var(--color-bg, #ffffff);
  --ekdp-bg-secondary: var(--color-bg-secondary, var(--panel, #f5f5f5));
  --ekdp-surface: var(--color-surface, #ffffff);
  --ekdp-text: var(--color-text, rgba(0, 0, 0, 0.9));
  --ekdp-text-secondary: var(--color-text-secondary, #626262);
  --ekdp-text-muted: var(--color-text-muted, #686868);
  --ekdp-line: var(--color-line, rgba(0, 0, 0, 0.12));
  --ekdp-border: var(--color-border, var(--color-line, rgba(0, 0, 0, 0.16)));
  --ekdp-hover: var(--color-hover, rgba(0, 0, 0, 0.05));
  --ekdp-accent: var(--color-accent, var(--blue, #1783ff));
  --ekdp-success: var(--color-success, #27865a);
  --ekdp-warning: var(--color-warning, #b4761f);
  --ekdp-danger: var(--color-danger, #c64b52);
  --ekdp-radius-sm: var(--radius-sm, 6px);
  --ekdp-radius-md: var(--radius-md, 8px);
  --ekdp-radius-lg: var(--radius-lg, 12px);
  --ekdp-font-ui: var(--font-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, "PingFang SC", sans-serif);
  --ekdp-font-mono: var(--font-mono, ui-monospace, "SF Mono", Menlo, Consolas, monospace);
  --ekdp-text-xs: var(--text-xs, 11.5px);
  --ekdp-text-sm: var(--text-sm, 12.5px);
  --ekdp-text-md: var(--text-md, 14px);
  --ekdp-space-1: var(--space-1, 4px);
  --ekdp-space-2: var(--space-2, 8px);
  --ekdp-space-3: var(--space-3, 12px);
  color: var(--ekdp-text); font-family: var(--ekdp-font-ui); font-size: var(--ekdp-text-sm); line-height: 1.5;
  display: flex; flex-direction: column; gap: var(--ekdp-space-3); box-sizing: border-box; width: 100%;
  outline: none;
}
.ekdp-mc-root:is([data-ekdp-scheme="dark"], [data-color-scheme="dark"]),
:is(html[data-color-scheme="dark"], [data-color-scheme="dark"], [data-ekdp-scheme="dark"]) .ekdp-mc-root {
  --ekdp-bg: var(--color-bg, #121212);
  --ekdp-bg-secondary: var(--color-bg-secondary, var(--panel2, #1a1a1a));
  --ekdp-surface: var(--color-surface, var(--panel, #1b1b1b));
  --ekdp-text: var(--color-text, rgba(255, 255, 255, 0.9));
  --ekdp-text-secondary: var(--color-text-secondary, #b4b4b4);
  --ekdp-text-muted: var(--color-text-muted, #8f8f8f);
  --ekdp-line: var(--color-line, rgba(255, 255, 255, 0.12));
  --ekdp-border: var(--color-border, var(--color-line, rgba(255, 255, 255, 0.16)));
  --ekdp-hover: var(--color-hover, rgba(255, 255, 255, 0.06));
  --ekdp-accent: var(--color-accent, var(--blue, #4da3ff));
  --ekdp-success: var(--color-success, #67ca8c);
  --ekdp-warning: var(--color-warning, #e3b654);
  --ekdp-danger: var(--color-danger, #ff8a8c);
}
.ekdp-mc-root *, .ekdp-mc-root *::before, .ekdp-mc-root *::after { box-sizing: border-box; }
.ekdp-mc-root .ekdp-p-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 5px;
  min-height: 28px; padding: 0 10px; border-radius: var(--ekdp-radius-sm, 6px);
  border: 1px solid var(--ekdp-border); background: var(--ekdp-surface); color: var(--ekdp-text);
  font-family: var(--ekdp-font-ui); font-size: var(--ekdp-text-xs); font-weight: 500; line-height: 1;
  white-space: nowrap; flex-shrink: 0; cursor: pointer;
  transition: background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease, opacity 0.12s ease;
}
.ekdp-mc-root .ekdp-p-btn:hover:not(:disabled) {
  background: var(--ekdp-hover);
  border-color: color-mix(in srgb, var(--ekdp-text) 22%, transparent);
}
.ekdp-mc-root .ekdp-p-btn.ekdp-p-btn-primary { border-color: transparent; background: var(--ekdp-accent); color: #ffffff; }
.ekdp-mc-root .ekdp-p-btn.ekdp-p-btn-primary:hover:not(:disabled) { border-color: transparent; background: color-mix(in srgb, var(--ekdp-accent) 88%, #000000); color: #ffffff; }
.ekdp-mc-root .ekdp-p-btn.ekdp-p-btn-ghost { border-color: transparent; background: transparent; color: var(--ekdp-text-secondary); }
.ekdp-mc-root .ekdp-p-btn.ekdp-p-btn-ghost:hover:not(:disabled) { border-color: transparent; background: var(--ekdp-hover); color: var(--ekdp-text); }
.ekdp-mc-root.is-focused { box-shadow: 0 0 0 2px var(--ekdp-accent); border-radius: var(--ekdp-radius-lg); }
.ekdp-mc-header { display: flex; align-items: flex-start; gap: var(--ekdp-space-3); }
.ekdp-mc-header-actions { display: flex; align-items: center; gap: var(--ekdp-space-2); flex-shrink: 0; }
.ekdp-mc-heading { gap: 3px; min-width: 0; flex: 1 1 220px; }
.ekdp-mc-title-row { gap: var(--ekdp-space-2); }
.ekdp-mc-title { margin: 0; font-size: var(--ekdp-text-md); font-weight: 600; color: var(--ekdp-text); }
.ekdp-mc-subtitle { margin: 0; font-size: var(--ekdp-text-xs); color: var(--ekdp-text-secondary); }
.ekdp-mc-toolbar { gap: var(--ekdp-space-2); }
.ekdp-mc-search-wrap { flex: 1 1 200px; min-width: 160px; }
.ekdp-mc-filter-wrap { flex: 0 1 180px; min-width: 136px; }
.ekdp-mc-toolbar-actions { gap: var(--ekdp-space-2); flex-shrink: 0; }
.ekdp-mc-banner { gap: var(--ekdp-space-2); border: 1px solid var(--ekdp-border); font-size: var(--ekdp-text-xs); }
.ekdp-mc-banner--dirty { border-color: var(--ekdp-warning); }
.ekdp-mc-banner--error { border-color: var(--ekdp-danger); }
.ekdp-mc-banner--success { border-color: var(--ekdp-success); }
.ekdp-mc-banner-copy { gap: var(--ekdp-space-2); min-width: 0; flex: 1 1 200px; }
.ekdp-mc-banner-actions { gap: var(--ekdp-space-2); flex-shrink: 0; }
.ekdp-mc-groups { gap: var(--ekdp-space-3); }
.ekdp-mc-group.ekdp-p-card { overflow: hidden; padding: 0; }
.ekdp-mc-group-head {
  gap: var(--ekdp-space-2); padding: 9px 12px; background: var(--ekdp-bg-secondary);
  border-bottom: 1px solid var(--ekdp-line);
}
.ekdp-mc-group-title { gap: var(--ekdp-space-2); min-width: 0; }
.ekdp-mc-provider-name {
  font-family: var(--ekdp-font-mono); font-size: var(--ekdp-text-sm); font-weight: 600; color: var(--ekdp-text);
  word-break: break-all;
}
.ekdp-mc-group-meta { gap: 6px; }
.ekdp-mc-item { border-top: 1px solid var(--ekdp-line); }
.ekdp-mc-item:first-child { border-top: 0; }
.ekdp-mc-item.is-expanded { box-shadow: inset 3px 0 0 var(--ekdp-accent); }
.ekdp-mc-item-row {
  width: 100%; gap: var(--ekdp-space-2); padding: 10px 12px; border: 0; background: transparent; color: inherit;
  font: inherit; text-align: left; cursor: pointer; transition: background-color 0.12s ease;
}
.ekdp-mc-item-row:hover { background: var(--ekdp-hover); }
.ekdp-mc-item-row:focus-visible { outline: 2px solid var(--ekdp-accent); outline-offset: -2px; }
.ekdp-mc-item-main { gap: 2px; min-width: 0; flex: 1 1 180px; }
.ekdp-mc-item-name-line { gap: 6px; min-width: 0; }
.ekdp-mc-item-name { font-weight: 600; color: var(--ekdp-text); word-break: break-word; }
.ekdp-mc-item-id {
  font-family: var(--ekdp-font-mono); font-size: var(--ekdp-text-xs); color: var(--ekdp-text-muted);
  word-break: break-all;
}
.ekdp-mc-dirty-dot { width: 7px; height: 7px; border-radius: 999px; background: var(--ekdp-warning); flex-shrink: 0; }
.ekdp-mc-item-summary { gap: 6px; justify-content: flex-end; flex-shrink: 0; max-width: 55%; }
.ekdp-mc-tag { line-height: 1.35; border: 1px solid var(--ekdp-line); font-variant-numeric: tabular-nums; white-space: nowrap; }
.ekdp-mc-tag--accent { border-color: color-mix(in srgb, var(--ekdp-accent) 35%, transparent); }
.ekdp-mc-chevron {
  display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px;
  color: var(--ekdp-text-muted); transition: transform 0.14s ease; flex-shrink: 0;
}
.ekdp-mc-item.is-expanded .ekdp-mc-chevron { transform: rotate(180deg); }
.ekdp-mc-editor { padding: 12px 14px 14px; border-top: 1px dashed var(--ekdp-line); background: var(--ekdp-bg); gap: 12px; }
.ekdp-mc-readonly-note {
  padding: 8px 10px; border-radius: var(--ekdp-radius-sm); border: 1px solid var(--ekdp-line);
  background: var(--ekdp-bg-secondary); color: var(--ekdp-text-secondary); font-size: var(--ekdp-text-xs);
}
.ekdp-mc-suggest-bar {
  gap: var(--ekdp-space-2); padding: 8px 10px; border-radius: var(--ekdp-radius-md);
  border: 1px solid var(--ekdp-line); background: var(--ekdp-bg-secondary);
}
.ekdp-mc-suggest-note { font-size: var(--ekdp-text-xs); color: var(--ekdp-text-secondary); flex: 1 1 200px; }
.ekdp-mc-section { gap: 6px; }
.ekdp-mc-section-label { font-size: var(--ekdp-text-xs); font-weight: 600; color: var(--ekdp-text-secondary); gap: 8px; }
.ekdp-mc-pills { gap: 6px; }
.ekdp-mc-pill { gap: 6px; height: 28px; padding: 0 10px; border-radius: 999px; color: var(--ekdp-text-secondary); font-size: var(--ekdp-text-xs); font-weight: 500; transition: background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease; }
.ekdp-mc-pill:hover:not(:disabled) { background: var(--ekdp-hover); color: var(--ekdp-text); }
.ekdp-mc-pill[aria-pressed="true"] {
  border-color: var(--ekdp-accent); background: color-mix(in srgb, var(--ekdp-accent) 14%, var(--ekdp-surface));
  color: var(--ekdp-accent);
}
.ekdp-mc-pill:disabled { opacity: 0.48; cursor: not-allowed; }
.ekdp-mc-dot { width: 6px; height: 6px; border-radius: 999px; background: currentColor; opacity: 0.35; }
.ekdp-mc-pill[aria-pressed="true"] .ekdp-mc-dot { opacity: 1; }
.ekdp-mc-custom-caps { gap: 6px; font-size: var(--ekdp-text-xs); color: var(--ekdp-text-muted); }
.ekdp-mc-thinking-grid { gap: 8px; }
.ekdp-mc-switch-box {
  padding: 6px 10px; border-radius: var(--ekdp-radius-md); border: 1px solid var(--ekdp-line);
  background: var(--ekdp-surface);
}
.ekdp-mc-limits-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
.ekdp-mc-field { gap: 6px; }
.ekdp-mc-presets { gap: 5px; }
.ekdp-mc-preset { height: 24px; padding: 0 8px; border-radius: var(--ekdp-radius-sm); color: var(--ekdp-text-secondary); font-family: var(--ekdp-font-mono); font-size: 11px; transition: background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease; }
.ekdp-mc-preset:hover:not(:disabled) { background: var(--ekdp-hover); color: var(--ekdp-text); }
.ekdp-mc-preset[aria-pressed="true"] {
  border-color: var(--ekdp-accent); background: color-mix(in srgb, var(--ekdp-accent) 14%, var(--ekdp-surface));
  color: var(--ekdp-accent);
}
.ekdp-mc-preset:disabled { opacity: 0.48; cursor: not-allowed; }
.ekdp-mc-help { margin: 0; font-size: var(--ekdp-text-xs); color: var(--ekdp-text-muted); font-variant-numeric: tabular-nums; }
.ekdp-mc-error { margin: 0; font-size: var(--ekdp-text-xs); color: var(--ekdp-danger); }
.ekdp-mc-editor-foot { gap: var(--ekdp-space-2); padding-top: 8px; border-top: 1px solid var(--ekdp-line); }
.ekdp-mc-status { font-size: var(--ekdp-text-xs); color: var(--ekdp-text-secondary); flex: 1 1 180px; }
.ekdp-mc-status.is-error { color: var(--ekdp-danger); }
.ekdp-mc-status.is-success { color: var(--ekdp-success); }
.ekdp-mc-editor-actions { gap: var(--ekdp-space-2); flex-shrink: 0; }
.ekdp-mc-quick-card { gap: var(--ekdp-space-3); }
.ekdp-mc-quick-copy { gap: 2px; min-width: 0; flex: 1 1 200px; }
.ekdp-mc-quick-title { font-weight: 600; font-size: var(--ekdp-text-sm); color: var(--ekdp-text); }
.ekdp-mc-quick-meta { font-size: var(--ekdp-text-xs); color: var(--ekdp-text-secondary); }
@media (prefers-reduced-motion: reduce) {
  .ekdp-mc-item-row, .ekdp-mc-chevron, .ekdp-mc-pill, .ekdp-mc-preset { transition: none !important; }
}
.ekdp-mc-footer-meta { margin: 0; font-size: var(--ekdp-text-xs); }
.ekdp-mc-root .ekdp-p-btn, .ekdp-mc-root .ekdp-kit-btn { white-space: nowrap; flex-shrink: 0; }
`;

const TABLE_STYLES = `
.pf .pmt[data-ekdp-mc-table="1"] :is(.pmt-grid.pmt-head, .pmt-grid[data-ekdp-mc-row="1"]),
:is(.settings-dialog, .ui-dialog, [role="dialog"]) .pf .pmt[data-ekdp-mc-table="1"] :is(.pmt-grid.pmt-head, .pmt-grid[data-ekdp-mc-row="1"]) {
  grid-template-columns: minmax(0, 1.32fr) minmax(0, .66fr) minmax(0, .96fr) 26px 120px;
  row-gap: 8px;
  align-items: center;
}
.pf .pmt[data-ekdp-mc-table="1"][data-ekdp-mc-selecting="1"] :is(.pmt-grid.pmt-head, .pmt-grid[data-ekdp-mc-row="1"]),
:is(.settings-dialog, .ui-dialog, [role="dialog"]) .pf .pmt[data-ekdp-mc-table="1"][data-ekdp-mc-selecting="1"] :is(.pmt-grid.pmt-head, .pmt-grid[data-ekdp-mc-row="1"]) {
  grid-template-columns: 22px minmax(0, 1.32fr) minmax(0, .66fr) minmax(0, .96fr) 26px 120px;
}
.pf .pmt[data-ekdp-mc-table="1"][data-ekdp-mc-cols="3"] :is(.pmt-grid.pmt-head, .pmt-grid[data-ekdp-mc-row="1"]),
:is(.settings-dialog, .ui-dialog, [role="dialog"]) .pf .pmt[data-ekdp-mc-table="1"][data-ekdp-mc-cols="3"] :is(.pmt-grid.pmt-head, .pmt-grid[data-ekdp-mc-row="1"]) {
  grid-template-columns: minmax(0, 1.45fr) minmax(0, .82fr) 26px 120px;
}
.pf .pmt[data-ekdp-mc-table="1"][data-ekdp-mc-cols="3"][data-ekdp-mc-selecting="1"] :is(.pmt-grid.pmt-head, .pmt-grid[data-ekdp-mc-row="1"]),
:is(.settings-dialog, .ui-dialog, [role="dialog"]) .pf .pmt[data-ekdp-mc-table="1"][data-ekdp-mc-cols="3"][data-ekdp-mc-selecting="1"] :is(.pmt-grid.pmt-head, .pmt-grid[data-ekdp-mc-row="1"]) {
  grid-template-columns: 22px minmax(0, 1.45fr) minmax(0, .82fr) 26px 120px;
}
@media (max-width: 720px) {
  .pf .pmt[data-ekdp-mc-table="1"] :is(.pmt-grid.pmt-head, .pmt-grid[data-ekdp-mc-row="1"]),
  :is(.settings-dialog, .ui-dialog, [role="dialog"]) .pf .pmt[data-ekdp-mc-table="1"] :is(.pmt-grid.pmt-head, .pmt-grid[data-ekdp-mc-row="1"]) {
    grid-template-columns: minmax(0, 1.15fr) minmax(0, .6fr) minmax(0, .85fr) 26px 104px;
  }
  .pf .pmt[data-ekdp-mc-table="1"][data-ekdp-mc-selecting="1"] :is(.pmt-grid.pmt-head, .pmt-grid[data-ekdp-mc-row="1"]),
  :is(.settings-dialog, .ui-dialog, [role="dialog"]) .pf .pmt[data-ekdp-mc-table="1"][data-ekdp-mc-selecting="1"] :is(.pmt-grid.pmt-head, .pmt-grid[data-ekdp-mc-row="1"]) {
    grid-template-columns: 22px minmax(0, 1.15fr) minmax(0, .6fr) minmax(0, .85fr) 26px 104px;
  }
}
@media (max-width: 600px) {
  .pf .pmt[data-ekdp-mc-table="1"] :is(.pmt-grid.pmt-head, .pmt-grid[data-ekdp-mc-row="1"]),
  :is(.settings-dialog, .ui-dialog, [role="dialog"]) .pf .pmt[data-ekdp-mc-table="1"] :is(.pmt-grid.pmt-head, .pmt-grid[data-ekdp-mc-row="1"]) {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .ekdp-mc-head-col, .ekdp-mc-head-sel { display: none !important; }
}
[data-ekdp-mc-mount][hidden], [data-ekdp-mc-mount] [hidden] { display: none !important; }
.ekdp-mc-table-toolbar, .ekdp-mc-drawer, .ekdp-mc-row-btn, .ekdp-mc-row-readonly, .ekdp-mc-head-col, .ekdp-mc-sel {
  --mc-text: var(--color-text, var(--ekdp-text, rgba(0, 0, 0, 0.9)));
  --mc-muted: var(--color-text-muted, var(--ekdp-text-muted, #666666));
  --mc-surface: var(--color-surface, var(--ekdp-surface, #f8f9fa));
  --mc-bg: var(--color-bg, var(--ekdp-bg, #ffffff));
  --mc-border: var(--color-border, var(--color-line, rgba(0, 0, 0, 0.16)));
  --mc-border-soft: var(--color-line, rgba(0, 0, 0, 0.1));
  --mc-hover: var(--color-hover, rgba(0, 0, 0, 0.05));
  --mc-accent: var(--color-accent, var(--ekdp-accent, #1783ff));
  --mc-accent-text: var(--color-accent, #1783ff);
  --mc-accent-soft: color-mix(in srgb, var(--mc-accent) 13%, transparent);
  --mc-success: var(--color-success, #0e7a38);
  --mc-warning: var(--color-warning, #b4761f);
  --mc-warning-bg: color-mix(in srgb, var(--mc-warning) 11%, transparent);
  --mc-danger: var(--color-danger, #c64b52);
  --mc-font: var(--font-ui, var(--ekdp-font-ui, system-ui, -apple-system, sans-serif));
  --mc-mono: var(--font-mono, var(--ekdp-font-mono, ui-monospace, Menlo, monospace));
  box-sizing: border-box;
  font-family: var(--mc-font);
}
:is(html[data-color-scheme="dark"], [data-color-scheme="dark"], [data-ekdp-scheme="dark"]) :is(.ekdp-mc-table-toolbar, .ekdp-mc-drawer, .ekdp-mc-row-btn, .ekdp-mc-row-readonly, .ekdp-mc-head-col, .ekdp-mc-sel),
:is(.ekdp-mc-table-toolbar, .ekdp-mc-drawer, .ekdp-mc-row-btn, .ekdp-mc-row-readonly, .ekdp-mc-head-col, .ekdp-mc-sel):is([data-ekdp-scheme="dark"], [data-color-scheme="dark"]) {
  --mc-text: var(--color-text, var(--ekdp-text, rgba(255, 255, 255, 0.9)));
  --mc-muted: var(--color-text-muted, var(--ekdp-text-muted, #9a9a9a));
  --mc-surface: var(--color-surface, var(--ekdp-surface, #1d1f23));
  --mc-bg: var(--color-bg, var(--ekdp-bg, #131518));
  --mc-border: var(--color-border, var(--color-line, rgba(255, 255, 255, 0.16)));
  --mc-border-soft: var(--color-line, rgba(255, 255, 255, 0.1));
  --mc-hover: var(--color-hover, rgba(255, 255, 255, 0.07));
  --mc-accent: var(--color-accent, #2e8eff);
  --mc-accent-text: #6eb2ff;
  --mc-accent-soft: color-mix(in srgb, var(--mc-accent) 18%, transparent);
  --mc-success: var(--color-success, #67ca8c);
  --mc-warning: var(--color-warning, #e3b654);
  --mc-warning-bg: color-mix(in srgb, var(--mc-warning) 14%, transparent);
  --mc-danger: var(--color-danger, #ff8a8c);
}
.ekdp-mc-drawer *, .ekdp-mc-drawer *::before, .ekdp-mc-drawer *::after { box-sizing: border-box; }
.ekdp-mc-head-sel { display: inline-block; width: 22px; height: 1px; pointer-events: none; }
.ekdp-mc-head-col {
  display: inline-flex; align-items: center; justify-content: flex-start; min-width: 0;
  font-size: 11.5px; font-weight: 500; color: var(--mc-muted); white-space: nowrap;
  overflow: hidden; text-overflow: ellipsis; padding-left: 2px;
}
.ekdp-mc-table-toolbar {
  display: flex; align-items: center; justify-content: flex-end; gap: 6px; flex-wrap: wrap;
  margin: 0 0 8px; color: var(--mc-text); -webkit-app-region: no-drag;
}
.ekdp-mc-tb-status { margin-right: auto; font-size: 12px; color: var(--mc-muted); min-width: 0; overflow-wrap: anywhere; }
.ekdp-mc-tb-status[data-tone="ok"] { color: var(--mc-success); }
.ekdp-mc-tb-status[data-tone="error"] { color: var(--mc-danger); }
.ekdp-mc-sel { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 28px; cursor: pointer; flex: none; }
.ekdp-mc-sel[data-empty="1"] { visibility: hidden; pointer-events: none; }
.ekdp-mc-sel-input {
  appearance: none; -webkit-appearance: none; width: 16px; height: 16px; margin: 0; padding: 0;
  border: 1px solid var(--mc-border); border-radius: 5px; background: var(--mc-bg);
  cursor: pointer; position: relative; flex: none; transition: border-color .12s ease, background .12s ease;
}
.ekdp-mc-sel-input:hover:not(:disabled) { border-color: var(--mc-accent); }
.ekdp-mc-sel-input:checked { border-color: var(--mc-accent); background: var(--mc-accent); }
.ekdp-mc-sel-input:checked::after {
  content: ""; position: absolute; left: 4px; top: 1px; width: 5px; height: 9px;
  border: solid #fff; border-width: 0 1.8px 1.8px 0; transform: rotate(42deg);
}
.ekdp-mc-sel-input:focus-visible { outline: 2px solid var(--mc-accent); outline-offset: 2px; }
.ekdp-mc-tb-btn, .ekdp-mc-row-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 4px; flex: none;
  height: 28px; padding: 0 9px; border: 1px solid var(--mc-border); border-radius: 7px;
  background: var(--mc-surface); color: var(--mc-text); font-family: var(--mc-font);
  font-size: 12px; font-weight: 500; line-height: 1; white-space: nowrap; cursor: pointer;
  -webkit-app-region: no-drag; transition: border-color .14s ease, background .14s ease, color .14s ease;
}
.ekdp-mc-tb-btn:hover:not(:disabled), .ekdp-mc-row-btn:hover:not(:disabled) {
  border-color: color-mix(in srgb, var(--mc-accent) 65%, transparent);
  background: var(--mc-accent-soft); color: var(--mc-accent-text);
}
.ekdp-mc-tb-btn[aria-expanded="true"], .ekdp-mc-row-btn[aria-expanded="true"] {
  border-color: var(--mc-accent); background: var(--mc-accent-soft); color: var(--mc-accent-text);
}
.ekdp-mc-tb-btn:disabled, .ekdp-mc-row-btn:disabled { opacity: .48; cursor: not-allowed; }
.ekdp-mc-tb-btn:focus-visible, .ekdp-mc-row-btn:focus-visible { outline: 2px solid var(--mc-accent); outline-offset: 2px; }
.ekdp-mc-tb-btn--compact { height: 25px; padding: 0 8px; font-size: 11.5px; }
.ekdp-mc-row-btn { height: 32px; width: 100%; min-width: 0; padding: 0 8px; overflow: hidden; }
.ekdp-mc-row-btn-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ekdp-mc-row-dot { width: 6px; height: 6px; border-radius: 999px; background: var(--mc-accent); flex: none; }
.ekdp-mc-row-caret { display: inline-flex; flex: none; transition: transform .16s ease; }
.ekdp-mc-row-btn[aria-expanded="true"] .ekdp-mc-row-caret { transform: rotate(180deg); }
.ekdp-mc-row-readonly {
  display: inline-flex; align-items: center; justify-content: center; height: 32px; width: 100%;
  min-width: 0; padding: 0 8px; border: 1px dashed var(--mc-border-soft); border-radius: 7px;
  background: transparent; color: var(--mc-muted); font-size: 11.5px; white-space: nowrap;
  overflow: hidden; text-overflow: ellipsis; user-select: none;
}
.ekdp-mc-drawer {
  grid-column: 1 / -1; display: flex; flex-direction: column; gap: 12px;
  margin: 2px 0 6px; padding: 13px 14px; border: 1px solid var(--mc-border); border-radius: 10px;
  background: var(--mc-surface); color: var(--mc-text); font-size: 12.5px; line-height: 1.5;
  cursor: default; -webkit-app-region: no-drag; min-width: 0;
}
.ekdp-mc-drawer[data-ekdp-mc-batch="1"] { margin: 0 0 10px; }
.ekdp-mc-d-head {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
  padding-bottom: 9px; border-bottom: 1px solid var(--mc-border-soft);
}
.ekdp-mc-d-title { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.ekdp-mc-d-name { font-size: 12.5px; font-weight: 600; color: var(--mc-text); }
.ekdp-mc-d-id { font-family: var(--mc-mono); font-size: 11.5px; color: var(--mc-muted); overflow-wrap: anywhere; }
.ekdp-mc-d-suggest { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ekdp-mc-d-body { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.ekdp-mc-d-top { display: grid; grid-template-columns: minmax(0, auto) minmax(0, 1fr); gap: 12px 18px; align-items: start; }
@media (max-width: 620px) { .ekdp-mc-d-top { grid-template-columns: 1fr; } }
.ekdp-mc-d-sec { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.ekdp-mc-d-label { font-size: 11.5px; font-weight: 600; color: var(--mc-muted); }
.ekdp-mc-d-pills { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.ekdp-mc-d-pill {
  display: inline-flex; align-items: center; gap: 6px; height: 27px; padding: 0 10px;
  border: 1px solid var(--mc-border); border-radius: 7px; background: var(--mc-bg);
  color: var(--mc-text); font: inherit; font-size: 12px; font-weight: 500; line-height: 1;
  white-space: nowrap; flex-shrink: 0; cursor: pointer;
  transition: border-color .12s ease, background .12s ease, color .12s ease;
}
.ekdp-mc-d-pill:hover:not(:disabled) { border-color: color-mix(in srgb, var(--mc-accent) 55%, transparent); background: var(--mc-hover); }
.ekdp-mc-d-pill[aria-pressed="true"] {
  border-color: var(--mc-accent); background: var(--mc-accent-soft); color: var(--mc-accent-text); font-weight: 600;
}
.ekdp-mc-d-pill[data-kind="mode"][data-mode="none"][aria-pressed="true"] {
  border-color: var(--mc-border); background: var(--mc-hover); color: var(--mc-text);
}
.ekdp-mc-d-pill:disabled { opacity: .45; cursor: not-allowed; }
.ekdp-mc-d-pill:focus-visible { outline: 2px solid var(--mc-accent); outline-offset: 2px; }
.ekdp-mc-d-dot { width: 6px; height: 6px; border-radius: 50%; background: color-mix(in srgb, currentColor 32%, transparent); }
.ekdp-mc-d-pill[aria-pressed="true"] .ekdp-mc-d-dot { background: currentColor; }
.ekdp-mc-d-div { width: 1px; height: 16px; margin: 0 2px; background: var(--mc-border-soft); }
.ekdp-mc-d-limits { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; align-items: start; }
@media (max-width: 560px) { .ekdp-mc-d-limits { grid-template-columns: 1fr; } }
.ekdp-mc-d-input {
  width: 100%; min-width: 0; height: 30px; padding: 0 10px; border: 1px solid var(--mc-border);
  border-radius: 7px; background: var(--mc-bg); color: var(--mc-text); font: inherit;
  font-size: 12.5px; font-variant-numeric: tabular-nums; outline: none;
  transition: border-color .12s ease, box-shadow .12s ease;
}
.ekdp-mc-d-input:focus { border-color: var(--mc-accent); box-shadow: 0 0 0 2px var(--mc-accent-soft); }
.ekdp-mc-d-input[aria-invalid="true"] { border-color: var(--mc-danger); }
.ekdp-mc-d-input:disabled { opacity: .5; cursor: not-allowed; }
.ekdp-mc-d-presets { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
.ekdp-mc-d-preset {
  height: 22px; padding: 0 8px; border: 1px solid var(--mc-border); border-radius: 999px;
  background: transparent; color: var(--mc-muted); font: inherit; font-size: 11px; font-weight: 500;
  font-variant-numeric: tabular-nums; white-space: nowrap; flex-shrink: 0; cursor: pointer;
  transition: border-color .12s ease, background .12s ease, color .12s ease;
}
.ekdp-mc-d-preset:hover:not(:disabled) { border-color: var(--mc-accent); color: var(--mc-text); }
.ekdp-mc-d-preset[aria-pressed="true"] {
  border-color: var(--mc-accent); background: var(--mc-accent-soft); color: var(--mc-accent-text); font-weight: 600;
}
.ekdp-mc-d-preset:disabled { opacity: .45; cursor: not-allowed; }
.ekdp-mc-d-meta { font-size: 11.5px; line-height: 1.4; margin: 0; color: var(--mc-muted); }
.ekdp-mc-d-issue { font-size: 11.5px; line-height: 1.4; margin: 0; color: var(--mc-danger); }
.ekdp-mc-d-notice {
  padding: 8px 10px; border-radius: 7px; border: 1px solid var(--mc-border);
  background: var(--mc-bg); color: var(--mc-muted); font-size: 12px; margin: 0;
}
.ekdp-mc-d-notice--warn {
  border-color: color-mix(in srgb, var(--mc-warning) 50%, transparent);
  background: var(--mc-warning-bg); color: var(--mc-text);
}
.ekdp-mc-d-foot {
  display: flex; flex-wrap: wrap; gap: 8px; align-items: center;
  padding-top: 9px; border-top: 1px solid var(--mc-border-soft);
}
.ekdp-mc-d-status { margin-right: auto; font-size: 12px; color: var(--mc-muted); overflow-wrap: anywhere; }
.ekdp-mc-d-status[data-tone="ok"] { color: var(--mc-success); }
.ekdp-mc-d-status[data-tone="error"] { color: var(--mc-danger); }
.ekdp-mc-d-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.ekdp-mc-d-primary {
  display: inline-flex; align-items: center; justify-content: center; gap: 4px;
  height: 28px; padding: 0 13px; border: 0; border-radius: 7px; background: var(--mc-accent);
  color: #fff; font-family: var(--mc-font); font-size: 12.5px; font-weight: 500;
  white-space: nowrap; flex-shrink: 0; cursor: pointer;
}
.ekdp-mc-d-primary:hover:not(:disabled) { filter: brightness(0.95); }
.ekdp-mc-d-primary:disabled { opacity: .48; cursor: not-allowed; }
.ekdp-mc-d-quiet {
  display: inline-flex; align-items: center; justify-content: center; gap: 4px;
  height: 28px; padding: 0 11px; border: 1px solid var(--mc-border); border-radius: 7px;
  background: transparent; color: var(--mc-text); font-family: var(--mc-font);
  font-size: 12.5px; white-space: nowrap; flex-shrink: 0; cursor: pointer;
}
.ekdp-mc-d-quiet:hover:not(:disabled) { background: var(--mc-hover); }
.ekdp-mc-d-quiet:disabled { opacity: .48; cursor: not-allowed; }
@media (prefers-reduced-motion: reduce) {
  .ekdp-mc-tb-btn, .ekdp-mc-row-btn, .ekdp-mc-row-caret, .ekdp-mc-d-pill, .ekdp-mc-d-input, .ekdp-mc-d-preset, .ekdp-mc-sel-input { transition: none; }
}
`;

const stylesByContainer = globalThis[Symbol.for(`${PLUGIN_ID}.styles.v2`)] ??= new WeakMap();

function createNode(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function resolveStyleContainer(targetEl) {
  const isDoc = targetEl && targetEl.nodeType === 9;
  const doc = isDoc ? targetEl : (targetEl?.ownerDocument || (typeof document !== "undefined" ? document : null));
  if (!doc) return null;
  const rootNode = !isDoc && typeof targetEl?.getRootNode === "function" ? targetEl.getRootNode() : doc;
  const isShadow = Boolean(
    rootNode
    && rootNode !== doc
    && ((typeof ShadowRoot !== "undefined" && rootNode instanceof ShadowRoot)
      || (rootNode.nodeType === 11 && "host" in rootNode)),
  );
  if (isShadow) {
    return { doc, container: rootNode };
  }
  const container = doc.head || doc.documentElement || doc.body;
  return container ? { doc, container } : null;
}

function acquireStyles(targetEl, scope = "panel") {
  const resolved = resolveStyleContainer(targetEl);
  if (!resolved) return () => {};
  const { doc, container } = resolved;
  let scopedMap = stylesByContainer.get(container);
  if (!scopedMap) {
    scopedMap = new Map();
    stylesByContainer.set(container, scopedMap);
  }
  let entry = scopedMap.get(scope);
  if (!entry || entry.style.isConnected === false) {
    const style = doc.createElement("style");
    style.setAttribute(STYLE_ATTR, scope);
    style.textContent = scope === "table" ? TABLE_STYLES : PANEL_STYLES;
    container.append(style);
    entry = { style, refs: 0 };
    scopedMap.set(scope, entry);
  }
  entry.refs += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    entry.refs -= 1;
    if (entry.refs <= 0) {
      entry.style.remove?.();
      scopedMap.delete(scope);
      if (scopedMap.size === 0) stylesByContainer.delete(container);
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

function stripFirstSlashSegment(value) {
  const text = String(value ?? "").trim();
  const idx = text.indexOf("/");
  return idx > 0 && idx < text.length - 1 ? text.slice(idx + 1) : text;
}

export function setNativeInputValue(input, nextValue) {
  if (!input) return false;
  const str = String(nextValue);
  if (input.value === str) return false;
  const win = input.ownerDocument?.defaultView || (typeof window !== "undefined" ? window : globalThis);
  const proto = win?.HTMLInputElement?.prototype
    || (typeof HTMLInputElement !== "undefined" ? HTMLInputElement.prototype : null);
  const nativeSetter = proto ? Object.getOwnPropertyDescriptor(proto, "value")?.set : null;
  if (typeof nativeSetter === "function") {
    try {
      nativeSetter.call(input, str);
    } catch {
      input.value = str;
    }
  } else {
    input.value = str;
  }
  if (typeof input.dispatchEvent === "function") {
    const EventCtor = win?.Event || (typeof Event !== "undefined" ? Event : null);
    if (EventCtor) {
      input.dispatchEvent(new EventCtor("input", { bubbles: true }));
      input.dispatchEvent(new EventCtor("change", { bubbles: true }));
    } else {
      input.dispatchEvent({ type: "input", bubbles: true });
      input.dispatchEvent({ type: "change", bubbles: true });
    }
  }
  return true;
}

export function buildCatalogBackfillEdit(model, suggestion) {
  if (!model || !suggestion || typeof suggestion !== "object") return {};
  const edit = {};

  const currentCaps = KNOWN_CAPABILITIES.map(c => c.key).filter(k => model.knownCaps.includes(k));
  const nextCapSet = new Set(currentCaps);
  for (const cap of KNOWN_CAPABILITIES) {
    if (typeof suggestion[cap.key] === "boolean") {
      if (suggestion[cap.key]) nextCapSet.add(cap.key);
      else nextCapSet.delete(cap.key);
    }
  }
  const nextCaps = KNOWN_CAPABILITIES.map(c => c.key).filter(k => nextCapSet.has(k));
  if (!sameList(nextCaps, currentCaps)) {
    edit.capabilities = nextCaps;
  }

  if (typeof suggestion.thinking === "boolean") {
    const targetThinking = suggestion.thinking
      ? (model.thinking === "always" ? "always" : "toggle")
      : "none";
    if (targetThinking !== model.thinking) {
      edit.thinking = targetThinking;
    }
  }

  let targetContext = model.maxContextSize || 0;
  const suggestedContext = Number(suggestion.max_context_size);
  if (Number.isSafeInteger(suggestedContext) && suggestedContext > 0) {
    targetContext = suggestedContext;
    if (targetContext !== model.maxContextSize) {
      edit.max_context_size = targetContext;
    }
  }

  const suggestedOutput = Number(suggestion.max_output_size);
  if (Number.isSafeInteger(suggestedOutput) && suggestedOutput > 0 && (targetContext <= 0 || suggestedOutput <= targetContext)) {
    if (suggestedOutput !== model.maxOutputSize) {
      edit.max_output_size = suggestedOutput;
    }
  } else if (typeof model.maxOutputSize === "number" && targetContext > 0 && model.maxOutputSize > targetContext) {
    edit.max_output_size = null;
  }

  return edit;
}

function isHiddenNode(node, stopAt = null) {
  let current = node;
  while (current && current !== stopAt) {
    if (current.hidden) return true;
    if (typeof current.getAttribute === "function" && current.getAttribute("hidden") !== null) return true;
    if (current.style?.display === "none") return true;
    const styleAttr = typeof current.getAttribute === "function" ? current.getAttribute("style") : "";
    if (styleAttr && /(?:^|;)\s*display\s*:\s*none\b/i.test(styleAttr)) return true;
    if (typeof globalThis.getComputedStyle === "function") {
      try {
        if (globalThis.getComputedStyle(current)?.display === "none") return true;
      } catch {
        // ignore synthetic DOM errors
      }
    }
    current = current.parentElement;
  }
  return false;
}

function modelInputs(row) {
  if (!row) return [];
  const direct = [...(row.children || [])].filter(
    child => child.tagName === "INPUT" && !child.hasAttribute?.(TABLE_MOUNT_ATTR),
  );
  if (direct.length) return direct;
  return [...row.querySelectorAll("input.ui-input, input")].filter(
    input => !input.closest?.(`[${TABLE_MOUNT_ATTR}]`) && input.type !== "checkbox",
  );
}

function modelInput(row) {
  return modelInputs(row)[0] || null;
}

function formTextInputs(form) {
  if (!form) return [];
  const isTextCandidate = (input) => (
    input.type !== "password"
    && input.type !== "checkbox"
    && !input.closest?.(".pf-key-wrap")
    && !input.closest?.(".pmt")
    && !input.closest?.(`[${TABLE_MOUNT_ATTR}]`)
  );
  const fields = [...(form.querySelectorAll?.(".pf-field") || [])];
  const fromFields = fields.flatMap(field => [...(field.querySelectorAll?.("input") || [])]).filter(isTextCandidate);
  if (fromFields.length) return fromFields;
  return [...(form.querySelectorAll?.("input") || [])].filter(isTextCandidate);
}

export function resolveTableProviderId(form, normalizedItems, rowModelIds = [], options = {}) {
  if (!form) {
    return { providerId: "", status: "missing", readonly: true, managed: false, reason: "未检测到官方供应商表单。" };
  }
  if (form.closest?.(".ap")) {
    return { providerId: "", status: "new-form", readonly: true, managed: false, reason: "新建供应商尚未保存，保存后再配置模型能力与限制。" };
  }
  const hostSupportsSlashKey = Boolean(options.hostSupportsSlashKey);
  const byProvider = new Map();
  for (const item of normalizedItems || []) {
    if (!item?.provider) continue;
    let bucket = byProvider.get(item.provider);
    if (!bucket) {
      bucket = { exactIds: new Set(), qualifiedIds: new Set() };
      byProvider.set(item.provider, bucket);
    }
    if (item.modelId) bucket.exactIds.add(item.modelId);
    if (item.id) bucket.qualifiedIds.add(item.id);
    if (item.qualifiedKey) bucket.qualifiedIds.add(item.qualifiedKey);
  }

  const cleanRowIds = [...new Set((rowModelIds || []).map(v => String(v ?? "").trim()).filter(Boolean))];
  const countMatches = (providerId) => {
    const bucket = byProvider.get(providerId);
    if (!bucket) return 0;
    let count = 0;
    for (const rowId of cleanRowIds) {
      if (
        bucket.exactIds.has(rowId)
        || bucket.qualifiedIds.has(`${providerId}/${rowId}`)
        || (!hostSupportsSlashKey && rowId.includes("/") && bucket.exactIds.has(stripFirstSlashSegment(rowId)))
      ) {
        count += 1;
      }
    }
    return count;
  };

  const inputs = formTextInputs(form);
  const nonUrlInput = inputs.find(input => !/^https?:\/\//i.test(String(input.value ?? "").trim()));
  const nameVal = String((nonUrlInput || inputs[0])?.value ?? "").trim();
  const rowMatchedProviders = [...byProvider.keys()].filter(pid => countMatches(pid) > 0);

  if (nameVal && byProvider.has(nameVal)) {
    if (cleanRowIds.length > 0 && countMatches(nameVal) === 0 && rowMatchedProviders.length > 0) {
      return {
        providerId: "",
        status: "ambiguous",
        readonly: true,
        managed: false,
        reason: "供应商名称与模型表内容冲突，无法唯一匹配，已切换为只读。",
      };
    }
    const managed = nameVal.startsWith("managed:");
    return {
      providerId: nameVal,
      status: managed ? "managed" : "ready",
      readonly: managed,
      managed,
      reason: managed ? "内置订阅供应商由官方托管，模型能力与限制为只读。" : "",
    };
  }

  if (rowMatchedProviders.length === 1) {
    const pid = rowMatchedProviders[0];
    const managed = pid.startsWith("managed:");
    return {
      providerId: pid,
      status: managed ? "managed" : "ready",
      readonly: managed,
      managed,
      reason: managed ? "内置订阅供应商由官方托管，模型能力与限制为只读。" : "",
    };
  }

  if (rowMatchedProviders.length > 1) {
    return {
      providerId: "",
      status: "ambiguous",
      readonly: true,
      managed: false,
      reason: "多个供应商包含相同模型 ID 且无法从名称唯一识别，已保持只读。",
    };
  }

  return {
    providerId: "",
    status: "unmatched",
    readonly: true,
    managed: false,
    reason: "未匹配到已保存的供应商，请先点击官方表单「保存」。",
  };
}

export function resolveRowModelRecord({
  providerId,
  rowModelId,
  rawItems = [],
  normalizedItems = [],
  rowContextText = "",
  hostSupportsSlashKey = false,
  sessionSavedModels = null,
  knownOutputs = null,
  allRowModelIds = [],
}) {
  const cleanId = String(rowModelId ?? "").trim();
  if (!providerId || !cleanId) {
    return { saved: false, writeKey: "", model: null, slashReadbackLimited: false };
  }
  const writeKey = `${providerId}/${cleanId}`;
  const hasSlash = cleanId.includes("/");
  const managed = providerId.startsWith("managed:");

  const providerNormalized = normalizedItems.filter(item => item.provider === providerId);
  const exactNorm = providerNormalized.find(item => item.id === writeKey || item.modelId === cleanId) || null;
  const exactRaw = !hasSlash
    ? Boolean(exactNorm)
    : rawItems.some(raw => {
        const p = String(raw?.provider ?? "").trim();
        const id = String(raw?.id ?? "").trim();
        const m = String(raw?.model ?? "").trim();
        return p === providerId && (id === writeKey || m === cleanId || m === writeKey);
      });

  const hasCollision = hasSlash && !hostSupportsSlashKey && allRowModelIds.some(
    other => other && other !== cleanId && stripFirstSlashSegment(other) === cleanId,
  );

  if (exactNorm && (!hasSlash || (exactRaw && !hasCollision))) {
    const model = {
      ...exactNorm,
      id: writeKey,
      qualifiedKey: writeKey,
      provider: providerId,
      modelId: cleanId,
      managed,
      readonly: managed,
    };
    return { saved: true, writeKey, model, slashReadbackLimited: false };
  }

  if (hasSlash && !hostSupportsSlashKey) {
    const mangledSuffix = stripFirstSlashSegment(cleanId);
    const mangledHit = providerNormalized.find(item => item.modelId === mangledSuffix) || null;
    const cached = sessionSavedModels?.get(writeKey) || null;
    if (mangledHit || cached) {
      const parsedCtx = parseTokenSize(rowContextText).value || 0;
      const baseModel = cached
        ? { ...cached, id: writeKey, qualifiedKey: writeKey, provider: providerId, modelId: cleanId, managed, readonly: managed }
        : {
            id: writeKey,
            qualifiedKey: writeKey,
            provider: providerId,
            modelId: cleanId,
            name: cleanId,
            knownCaps: [],
            customCaps: [],
            thinking: "none",
            adaptiveThinking: false,
            supportEfforts: [],
            maxContextSize: parsedCtx,
            maxOutputSize: knownOutputs?.has(writeKey) ? knownOutputs.get(writeKey) : undefined,
            managed,
            readonly: managed,
            readonlyReason: managed ? "内置订阅供应商由官方托管，模型能力与限制为只读。" : "",
          };
      return {
        saved: true,
        writeKey,
        model: baseModel,
        slashReadbackLimited: true,
        hasSessionSnapshot: Boolean(cached),
      };
    }
  }

  return { saved: false, writeKey, model: null, slashReadbackLimited: false };
}

function createSvgIcon(doc, paths, size = 12) {
  if (typeof doc.createElementNS !== "function") {
    const fallback = doc.createElement("span");
    fallback.setAttribute("aria-hidden", "true");
    return fallback;
  }
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "currentColor");
  svg.setAttribute("aria-hidden", "true");
  for (const d of paths) {
    const path = doc.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

function insertBeforeNode(ref, node) {
  if (!ref) return;
  if (typeof ref.before === "function") ref.before(node);
  else ref.parentElement?.insertBefore?.(node, ref);
}

function insertAfterNode(ref, node) {
  if (!ref) return;
  if (typeof ref.after === "function") ref.after(node);
  else if (ref.parentElement) {
    if (ref.nextElementSibling && typeof ref.parentElement.insertBefore === "function") {
      ref.parentElement.insertBefore(node, ref.nextElementSibling);
    } else {
      ref.parentElement.append(node);
    }
  }
}

function prependChild(parent, child) {
  const first = parent.children?.[0];
  if (first) insertBeforeNode(first, child);
  else parent.append(child);
}

function setTextIfChanged(node, text) {
  if (node && node.textContent !== text) node.textContent = text;
}

function setHiddenFlag(node, hidden) {
  const next = Boolean(hidden);
  if (node && node.hidden !== next) node.hidden = next;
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
  return createSvgIcon(doc, CHEVRON_DOWN_PATHS, 14);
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
      const select = createNode(doc, "select", "ekdp-kit-select");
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
      const wrap = createNode(doc, "div", "ekdp-kit-switch-row");
      let checked = Boolean(opts.checked);
      const copy = createNode(doc, "div", "ekdp-kit-switch-copy");
      if (opts.label) {
        const label = createNode(doc, "span", "ekdp-kit-switch-label", opts.label);
        copy.append(label);
      }
      if (opts.description) {
        const desc = createNode(doc, "span", "ekdp-kit-switch-desc", opts.description);
        copy.append(desc);
      }
      const button = doc.createElement("button");
      button.type = "button";
      button.className = "ekdp-kit-switch";
      button.setAttribute("role", "switch");
      button.setAttribute("aria-checked", String(checked));
      if (opts.ariaLabel) button.setAttribute("aria-label", opts.ariaLabel);
      if (opts.disabled) button.disabled = true;
      const thumb = createNode(doc, "span", "ekdp-kit-switch-thumb");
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
      const card = createNode(doc, "section", "ekdp-kit-card");
      const body = createNode(doc, "div", "ekdp-kit-card-body");
      if (typeof opts.body === "string") body.textContent = opts.body;
      else if (opts.body) body.append(opts.body);
      card.append(body);
      card.dispose = () => opts.body?.dispose?.();
      return card;
    },
    createLoadingState(opts = {}) {
      const box = createNode(doc, "div", "ekdp-kit-loading", opts.label || "加载中…");
      box.dispose = () => {};
      return box;
    },
    createEmptyState(opts = {}) {
      const box = createNode(doc, "div", "ekdp-kit-empty");
      const title = createNode(doc, "div", "ekdp-kit-empty-title", opts.title || "");
      box.append(title);
      if (opts.description) {
        const desc = createNode(doc, "p", "ekdp-kit-empty-desc", opts.description);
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
  const releaseStyles = acquireStyles(container, "panel");
  const root = createNode(doc, "section", "ekdp-mc-root ekdp-p-root");
  root.tabIndex = -1;
  root.setAttribute("aria-label", "模型能力总览与快捷配置");

  const stopTheme = observeTheme(ctx, root);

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
  const bannerDisposers = [];
  const listDisposers = [];
  let focusTimer = null;

  function disposeHandles(queue) {
    for (const cleanup of queue.splice(0)) {
      try { cleanup(); } catch { /* One handle must not prevent the others from releasing. */ }
    }
  }

  const track = (queue, node) => {
    if (node?.dispose) queue.push(() => node.dispose());
    return node;
  };
  const trackBanner = (node) => track(bannerDisposers, node);
  const trackList = (node) => track(listDisposers, node);

  const trackPersistent = (node) => track(persistentDisposers, node);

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
    renderHeaderAndToolbar();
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

  const header = createNode(doc, "header", "ekdp-mc-header ekdp-p-wrap ekdp-p-between");
  const heading = createNode(doc, "div", "ekdp-mc-heading ekdp-p-col");
  const titleRow = createNode(doc, "div", "ekdp-mc-title-row ekdp-p-row ekdp-p-wrap");
  const titleEl = createNode(doc, "h3", "ekdp-mc-title", "模型能力总览");
  const summaryBadges = createNode(doc, "div", "ekdp-mc-group-meta ekdp-p-row ekdp-p-wrap");
  titleRow.append(titleEl, summaryBadges);
  const subtitleEl = createNode(
    doc,
    "p",
    "ekdp-mc-subtitle",
    "在「设置 → 模型供应商」编辑表单的模型表右侧可直接展开配置；此处提供跨供应商总览、搜索筛选与快捷编辑。",
  );
  heading.append(titleRow, subtitleEl);
  header.append(heading);

  const openSettingsFn = typeof ctx.ui?.openSettings === "function"
    ? (tab) => ctx.ui.openSettings(tab)
    : (typeof ctx.host?.openSettings === "function" ? (tab) => ctx.host.openSettings(tab) : null);
  if (openSettingsFn) {
    const headerActions = createNode(doc, "div", "ekdp-mc-header-actions");
    const openProvidersBtn = trackPersistent(kit.createButton({
      label: "前往提供商设置",
      variant: "secondary",
      size: "sm",
      onClick: () => {
        void Promise.resolve(openSettingsFn("providers")).catch(() => {});
      },
    }));
    openProvidersBtn.setAttribute?.("data-ekdp-mc-open-providers", "1");
    headerActions.append(openProvidersBtn);
    header.append(headerActions);
  }

  const toolbar = createNode(doc, "div", "ekdp-mc-toolbar ekdp-p-row ekdp-p-wrap");
  const searchWrap = createNode(doc, "div", "ekdp-mc-search-wrap");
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

  const filterWrap = createNode(doc, "div", "ekdp-mc-filter-wrap");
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

  const toolbarActions = createNode(doc, "div", "ekdp-mc-toolbar-actions ekdp-p-row");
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
  if (options.settings && ctx.plugin?.id) {
    const footer = createNode(doc, "p", "ekdp-mc-footer-meta ekdp-p-muted", `插件 ${ctx.plugin.id} · v${ctx.plugin.version || "1.0.0"} · API v${ctx.plugin.dataVersion || 2}`);
    root.append(footer);
  }
  container.replaceChildren(root);

  const headerBadgeDisposers = [];
  function renderHeaderAndToolbar() {
    disposeHandles(headerBadgeDisposers);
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
    disposeHandles(bannerDisposers);
    const dirtyEntries = collectDirtyEntries();
    bannerHost.replaceChildren();

    if (globalNotice) {
      const noticeEl = doc.createElement("div");
      noticeEl.className = `ekdp-mc-banner ekdp-p-banner ekdp-p-between ekdp-p-wrap ekdp-mc-banner--${globalNotice.tone === "error" ? "error" : "success"}`;
      noticeEl.dataset.tone = globalNotice.tone === "error" ? "danger" : "success";
      noticeEl.setAttribute("role", "status");
      noticeEl.setAttribute("aria-live", "polite");
      const copy = createNode(doc, "span", "ekdp-mc-banner-copy ekdp-p-row ekdp-p-wrap", globalNotice.text);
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
      const dirtyBar = createNode(doc, "div", "ekdp-mc-banner ekdp-p-banner ekdp-p-between ekdp-p-wrap ekdp-mc-banner--dirty");
      dirtyBar.dataset.tone = "warning";
      const copy = createNode(doc, "div", "ekdp-mc-banner-copy ekdp-p-row ekdp-p-wrap", `当前有 ${dirtyEntries.length} 个模型存在未保存改动（涉及 ${providerCount} 个供应商）。`);

      const actions = createNode(doc, "div", "ekdp-mc-banner-actions ekdp-p-row");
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
    const wrap = createNode(doc, "div", "ekdp-mc-item-summary ekdp-p-row ekdp-p-wrap");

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
      const tag = createNode(doc, "span", "ekdp-mc-tag ekdp-p-badge", cap.short);
      wrap.append(tag);
    }
    if (thinking !== "none") {
      const tag = createNode(doc, "span", "ekdp-mc-tag ekdp-p-badge ekdp-mc-tag--accent", thinking === "always" ? "始终思考" : "思考");
      tag.dataset.tone = "info";
      wrap.append(tag);
    }
    if (contextVal > 0) {
      const tag = createNode(doc, "span", "ekdp-mc-tag ekdp-p-badge", `上下文 ${formatTokenSize(contextVal)}`);
      wrap.append(tag);
    }
    if (typeof outputVal === "number" && outputVal > 0) {
      const tag = createNode(doc, "span", "ekdp-mc-tag ekdp-p-badge", `输出 ${formatTokenSize(outputVal)}`);
      wrap.append(tag);
    }
    if (model.readonly) {
      wrap.append(trackList(kit.createBadge({ label: "只读", tone: "neutral" })));
    } else if (draft && computeDraftPatch(model, draft).dirty) {
      wrap.append(trackList(kit.createBadge({ label: "待保存", tone: "warning" })));
    }

    const chevron = createNode(doc, "span", "ekdp-mc-chevron");
    chevron.append(createChevronIcon(doc));
    wrap.append(chevron);
    return wrap;
  }

  function renderEditor(model) {
    const editor = createNode(doc, "div", "ekdp-mc-editor ekdp-p-col");
    const draft = getOrCreateDraft(model);
    const patch = computeDraftPatch(model, draft);
    const isSaving = savingKeys.has(model.qualifiedKey) || batchSaving;
    const isSuggesting = suggestingKeys.has(model.qualifiedKey);
    const locked = model.readonly || isSaving;

    if (model.readonly) {
      const note = createNode(doc, "div", "ekdp-mc-readonly-note", model.readonlyReason);
      editor.append(note);
    } else {
      const suggestBar = createNode(doc, "div", "ekdp-mc-suggest-bar ekdp-p-row ekdp-p-wrap ekdp-p-between");
      const suggestNote = createNode(doc, "span", "ekdp-mc-suggest-note");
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

    const capSection = createNode(doc, "div", "ekdp-mc-section ekdp-p-col");
    const capLabel = createNode(doc, "div", "ekdp-mc-section-label ekdp-p-row ekdp-p-between", "输入与调用能力");
    const capPills = createNode(doc, "div", "ekdp-mc-pills ekdp-p-row ekdp-p-wrap");
    capPills.setAttribute("role", "group");
    capPills.setAttribute("aria-label", "输入与调用能力");
    for (const cap of KNOWN_CAPABILITIES) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "ekdp-mc-pill ekdp-p-btn ekdp-p-btn-sm";
      btn.disabled = locked;
      btn.setAttribute("aria-pressed", String(draft.caps.has(cap.key)));
      const dot = createNode(doc, "span", "ekdp-mc-dot");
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
      const customWrap = createNode(doc, "div", "ekdp-mc-custom-caps ekdp-p-row ekdp-p-wrap");
      customWrap.append(doc.createTextNode("扩展能力（保存时自动保留）："));
      for (const extra of model.customCaps) {
        const tag = createNode(doc, "span", "ekdp-mc-tag ekdp-p-badge", extra);
        customWrap.append(tag);
      }
      capSection.append(customWrap);
    }
    editor.append(capSection);

    const thinkSection = createNode(doc, "div", "ekdp-mc-section ekdp-p-col");
    const thinkLabel = createNode(doc, "div", "ekdp-mc-section-label ekdp-p-row ekdp-p-between", "思考模式与力度");
    const thinkGrid = createNode(doc, "div", "ekdp-mc-thinking-grid ekdp-p-col");

    const modePills = createNode(doc, "div", "ekdp-mc-pills ekdp-p-row ekdp-p-wrap");
    modePills.setAttribute("role", "group");
    modePills.setAttribute("aria-label", "思考模式");
    for (const mode of THINKING_MODES) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "ekdp-mc-pill ekdp-p-btn ekdp-p-btn-sm";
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
    const modeHint = createNode(doc, "p", "ekdp-mc-help", activeModeMeta ? activeModeMeta.hint : "");

    const switchBox = createNode(doc, "div", "ekdp-mc-switch-box");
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

    const effortWrap = createNode(doc, "div", "ekdp-mc-section ekdp-p-col");
    const effortLabel = createNode(doc, "div", "ekdp-mc-section-label ekdp-p-row ekdp-p-between", "支持的思考力度 (support_efforts)");
    const effortPills = createNode(doc, "div", "ekdp-mc-pills ekdp-p-row ekdp-p-wrap");
    effortPills.setAttribute("role", "group");
    effortPills.setAttribute("aria-label", "支持的思考力度");
    const allEfforts = [...new Set([...STANDARD_EFFORTS, ...model.supportEfforts, ...draft.efforts])];
    for (const effort of allEfforts) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "ekdp-mc-pill ekdp-p-btn ekdp-p-btn-sm";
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

    const limitsGrid = createNode(doc, "div", "ekdp-mc-limits-grid");

    const contextField = createNode(doc, "div", "ekdp-mc-field ekdp-p-col");
    const contextLabel = createNode(doc, "div", "ekdp-mc-section-label ekdp-p-row ekdp-p-between", "上下文窗口 (max_context_size)");
    const contextHelp = createNode(doc, "p", "ekdp-mc-help");
    const contextErr = createNode(doc, "p", "ekdp-mc-error");
    contextErr.setAttribute("role", "status");

    const outputField = createNode(doc, "div", "ekdp-mc-field ekdp-p-col");
    const outputLabel = createNode(doc, "div", "ekdp-mc-section-label ekdp-p-row ekdp-p-between", "最大输出上限 (max_output_size)");
    const outputHelp = createNode(doc, "p", "ekdp-mc-help");
    const outputErr = createNode(doc, "p", "ekdp-mc-error");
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
    const contextPresetsRow = createNode(doc, "div", "ekdp-mc-presets ekdp-p-row ekdp-p-wrap");
    for (const preset of CONTEXT_PRESETS) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "ekdp-mc-preset ekdp-p-btn ekdp-p-btn-sm";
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
    const outputPresetsRow = createNode(doc, "div", "ekdp-mc-presets ekdp-p-row ekdp-p-wrap");
    for (const preset of OUTPUT_PRESETS) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "ekdp-mc-preset ekdp-p-btn ekdp-p-btn-sm";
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
    clearOutputPresetBtn.className = "ekdp-mc-preset ekdp-p-btn ekdp-p-btn-sm";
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

    const footer = createNode(doc, "div", "ekdp-mc-editor-foot ekdp-p-row ekdp-p-wrap ekdp-p-between");
    statusEl = doc.createElement("span");
    statusEl.className = "ekdp-mc-status";
    statusEl.setAttribute("role", "status");
    const feedback = rowFeedback.get(model.qualifiedKey);
    if (feedback) {
      statusEl.textContent = feedback.text;
      if (feedback.tone === "error") statusEl.classList.add("is-error");
      else if (feedback.tone === "success") statusEl.classList.add("is-success");
    }

    const actions = createNode(doc, "div", "ekdp-mc-editor-actions ekdp-p-row");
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
    disposeHandles(listDisposers);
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

    const groupsContainer = createNode(doc, "div", "ekdp-mc-groups ekdp-p-col");

    for (const providerKey of orderedProviders) {
      const groupModels = groups.get(providerKey);
      const groupEl = createNode(doc, "div", "ekdp-mc-group ekdp-p-card");

      const head = createNode(doc, "div", "ekdp-mc-group-head ekdp-p-row ekdp-p-wrap ekdp-p-between");
      const groupTitle = createNode(doc, "div", "ekdp-mc-group-title ekdp-p-row");
      const providerLabel = createNode(doc, "span", "ekdp-mc-provider-name", providerKey === "__unknown__" ? "未关联供应商" : providerKey);
      groupTitle.append(providerLabel);

      const groupMeta = createNode(doc, "div", "ekdp-mc-group-meta ekdp-p-row ekdp-p-wrap");
      groupMeta.append(trackList(kit.createBadge({ label: `${groupModels.length} 个模型`, tone: "neutral" })));
      if (providerKey.startsWith("managed:")) {
        groupMeta.append(trackList(kit.createBadge({ label: "官方托管只读", tone: "neutral" })));
      }
      head.append(groupTitle, groupMeta);

      const listEl = createNode(doc, "div", "ekdp-mc-list ekdp-p-col");

      for (const model of groupModels) {
        const isExpanded = expandedKey === model.qualifiedKey;
        const draft = drafts.get(model.qualifiedKey);
        const isDirty = Boolean(draft && !model.readonly && computeDraftPatch(model, draft).dirty);

        const itemEl = doc.createElement("div");
        itemEl.className = isExpanded ? "ekdp-mc-item is-expanded" : "ekdp-mc-item";

        const rowBtn = doc.createElement("button");
        rowBtn.type = "button";
        rowBtn.className = "ekdp-mc-item-row ekdp-p-row ekdp-p-between";
        rowBtn.setAttribute("aria-expanded", String(isExpanded));
        rowBtn.addEventListener("click", () => {
          expandedKey = isExpanded ? "" : model.qualifiedKey;
          renderContent();
        });

        const main = createNode(doc, "div", "ekdp-mc-item-main ekdp-p-col");
        const nameLine = createNode(doc, "div", "ekdp-mc-item-name-line ekdp-p-row ekdp-p-wrap");
        if (isDirty) {
          const dot = createNode(doc, "span", "ekdp-mc-dirty-dot");
          dot.setAttribute("aria-hidden", "true");
          nameLine.append(dot);
        }
        const nameSpan = createNode(doc, "span", "ekdp-mc-item-name", model.name);
        nameLine.append(nameSpan);

        const idSpan = createNode(doc, "span", "ekdp-mc-item-id", model.modelId || model.qualifiedKey);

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
  win?.addEventListener?.("ekd:official-config-changed", onExternalConfigSaved);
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
    win?.removeEventListener?.("ekd:official-config-changed", onExternalConfigSaved);
    win?.removeEventListener?.(FOCUS_EVENT, onFocusEvent);
    stopTheme();
    disposeHandles(bannerDisposers);
    disposeHandles(listDisposers);
    disposeHandles(headerBadgeDisposers);
    providerSelect?.dispose?.();
    disposeHandles(persistentDisposers);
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

function recordSavedSessionModels(sessionSavedModels, knownOutputs, providerId, ids, payload) {
  recordSavedModelOutputs(knownOutputs, payload);
  if (!payload || typeof payload !== "object") return;
  const saveEntry = (rawKey, modelObj, fallbackId) => {
    if (!modelObj || typeof modelObj !== "object") return;
    const bareId = fallbackId || String(modelObj.model || "").trim();
    const key = providerId && bareId
      ? `${providerId}/${bareId.startsWith(`${providerId}/`) ? bareId.slice(providerId.length + 1) : bareId}`
      : String(rawKey || "").trim();
    if (!key) return;
    const normalized = normalizeModelItem({ ...modelObj, id: key, provider: providerId || modelObj.provider, model: bareId || modelObj.model }, knownOutputs);
    sessionSavedModels.set(key, normalized);
  };
  if (payload.model && typeof payload.model === "object") {
    saveEntry(payload.key, payload.model, ids?.[0]);
  }
  if (Array.isArray(payload.models)) {
    payload.models.forEach((entry, idx) => {
      if (entry && typeof entry === "object") saveEntry(entry.key, entry.model, ids?.[idx]);
    });
  }
}

function summarizeModelCapabilities(model, managed) {
  if (!model) return managed ? "只读" : "未保存";
  const parts = [];
  for (const cap of KNOWN_CAPABILITIES) {
    if (model.knownCaps.includes(cap.key)) parts.push(cap.short);
  }
  if (model.thinking === "always") parts.push("始终思考");
  else if (model.thinking === "toggle") parts.push("思考");
  if (model.customCaps.length) parts.push(`其他 ${model.customCaps.length} 项`);
  if (!parts.length) parts.push("默认");
  if (model.maxContextSize > 0) parts.push(formatTokenSize(model.maxContextSize));
  if (typeof model.maxOutputSize === "number" && model.maxOutputSize > 0) {
    parts.push(`输出 ${formatTokenSize(model.maxOutputSize)}`);
  }
  return parts.join(" · ");
}

function hasCustomModelConfig(model) {
  if (!model) return false;
  return model.knownCaps.length > 0
    || model.thinking !== "none"
    || model.supportEfforts.length > 0
    || model.adaptiveThinking
    || (typeof model.maxOutputSize === "number" && model.maxOutputSize > 0);
}

function mountFallbackCard(ctx, container, onOpen) {
  const doc = container.ownerDocument || document;
  const kit = getKit(ctx, doc);
  const releaseStyles = acquireStyles(container, "panel");
  const root = createNode(doc, "div", "ekdp-mc-root ekdp-p-root");
  root.setAttribute("data-ekdp-mc-fallback", "1");
  const stopTheme = observeTheme(ctx, root);

  const inner = createNode(doc, "div", "ekdp-mc-quick-card ekdp-p-row ekdp-p-wrap ekdp-p-between");
  const copy = createNode(doc, "div", "ekdp-mc-quick-copy ekdp-p-col");
  copy.append(
    createNode(doc, "span", "ekdp-mc-quick-title", "模型能力与输出上限"),
    createNode(doc, "span", "ekdp-mc-quick-meta", "未检测到模型表时，可打开插件设置总览查看或配置模型能力、思考力度与输出上限。"),
  );
  const openBtn = kit.createButton({
    label: "打开模型能力总览",
    variant: "secondary",
    size: "sm",
    onClick: () => void onOpen(),
  });
  openBtn.setAttribute?.("data-ekdp-mc-fallback-open", "1");
  inner.append(copy, openBtn);

  const card = kit.createCard({ body: inner });
  root.append(card);
  container.replaceChildren(root);

  return () => {
    stopTheme();
    openBtn.dispose?.();
    card.dispose?.();
    root.remove();
    releaseStyles();
  };
}

function createTableDrawer({
  doc,
  ctx,
  currentTable,
  trigger,
  rowNode,
  batch = false,
  providerId,
  ids,
  model,
  slashReadbackLimited = false,
  hasSessionSnapshot = false,
  officialDirty = false,
  managed = false,
  scheme = "light",
  onRequestClose,
  onSaved,
}) {
  let baseModel = model || {
    id: `${providerId}/${ids[0] || ""}`,
    qualifiedKey: `${providerId}/${ids[0] || ""}`,
    provider: providerId,
    modelId: ids[0] || "",
    name: ids[0] || "",
    knownCaps: [],
    customCaps: [],
    thinking: "none",
    adaptiveThinking: false,
    supportEfforts: [],
    maxContextSize: 0,
    maxOutputSize: undefined,
    managed,
    readonly: managed,
    readonlyReason: "",
  };
  let draft = createDraftFromModel(baseModel);
  const effortOrder = [...new Set([...STANDARD_EFFORTS, ...baseModel.supportEfforts])];
  let saving = false;
  let suggesting = false;

  const node = createNode(doc, "div", "ekdp-mc-drawer");
  node.id = DRAWER_ID;
  node.setAttribute("role", "region");
  node.setAttribute("aria-label", batch ? "批量能力模板" : "能力与限制");
  node.setAttribute(TABLE_MOUNT_ATTR, "1");
  node.dataset.ekdpScheme = scheme;
  node.dataset.colorScheme = scheme;
  if (batch) node.setAttribute("data-ekdp-mc-batch", "1");
  node.setAttribute("draggable", "false");
  node.addEventListener("input", e => e?.stopPropagation?.());
  node.addEventListener("change", e => e?.stopPropagation?.());
  node.addEventListener("dragstart", e => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
  });

  const head = createNode(doc, "div", "ekdp-mc-d-head");
  const titleWrap = createNode(doc, "div", "ekdp-mc-d-title");
  titleWrap.append(
    createNode(doc, "span", "ekdp-mc-d-name", batch ? "批量能力模板" : "能力与限制"),
    createNode(doc, "span", "ekdp-mc-d-id", batch ? `${providerId} · ${ids.length} 个模型` : `${providerId} / ${ids[0]}`),
  );
  head.append(titleWrap);

  let suggestNote = null;
  let suggestBtn = null;
  if (!batch && !managed) {
    const suggestBar = createNode(doc, "div", "ekdp-mc-d-suggest");
    suggestNote = createNode(doc, "span", "ekdp-mc-d-meta");
    suggestNote.setAttribute("role", "status");
    suggestBtn = createNode(doc, "button", "ekdp-mc-tb-btn ekdp-mc-tb-btn--compact", "填入目录建议");
    suggestBtn.type = "button";
    suggestBtn.setAttribute("data-ekdp-mc-action", "suggest");
    suggestBar.append(suggestNote, suggestBtn);
    head.append(suggestBar);
  }

  const body = createNode(doc, "div", "ekdp-mc-d-body");
  if (managed) {
    body.append(createNode(doc, "p", "ekdp-mc-d-notice", "内置订阅供应商由官方托管，模型能力与限制为只读。"));
  }
  if (!batch && !managed && slashReadbackLimited) {
    const warnText = hasSessionSnapshot
      ? "当前核心版本无法回显已存值，保存后会直接写入生效（当前显示本次会话已保存的值）。"
      : "当前核心版本无法回显已存值，保存后会直接写入生效。";
    const warn = createNode(doc, "p", "ekdp-mc-d-notice ekdp-mc-d-notice--warn", warnText);
    warn.setAttribute("data-ekdp-mc-slash-notice", "1");
    body.append(warn);
  }
  if (!batch && !managed && officialDirty) {
    body.append(createNode(doc, "p", "ekdp-mc-d-notice", "官方表单有未保存的模型改动。在此保存后会同步上下文，并在官方保存后保留增强配置。"));
  }
  if (batch) {
    body.append(
      createNode(doc, "p", "ekdp-mc-d-meta", "同一模板会更新所选模型的输入、工具与思考配置，保留各自上下文与最大输出上限。"),
      createNode(doc, "p", "ekdp-mc-d-id", ids.join("、")),
    );
  }

  const capButtons = new Map();
  const capPills = createNode(doc, "div", "ekdp-mc-d-pills");
  capPills.setAttribute("role", "group");
  capPills.setAttribute("aria-label", "输入与调用能力");
  for (const cap of KNOWN_CAPABILITIES) {
    const btn = createNode(doc, "button", "ekdp-mc-d-pill");
    btn.type = "button";
    btn.setAttribute("data-kind", "capability");
    btn.setAttribute("data-capability", cap.key);
    const dot = createNode(doc, "span", "ekdp-mc-d-dot");
    dot.setAttribute("aria-hidden", "true");
    btn.append(dot, doc.createTextNode ? doc.createTextNode(cap.label) : createNode(doc, "span", "", cap.label));
    btn.addEventListener("click", () => {
      if (managed || saving) return;
      if (draft.caps.has(cap.key)) draft.caps.delete(cap.key);
      else draft.caps.add(cap.key);
      sync();
    });
    capButtons.set(cap.key, btn);
    capPills.append(btn);
  }

  const capSec = createNode(doc, "div", "ekdp-mc-d-sec");
  capSec.append(createNode(doc, "span", "ekdp-mc-d-label", "输入与调用能力"), capPills);
  if (baseModel.customCaps.length) {
    capSec.append(createNode(doc, "p", "ekdp-mc-d-meta", `已保留自定义能力 · ${baseModel.customCaps.join("、")}`));
  }

  const modeButtons = new Map();
  const modePills = createNode(doc, "div", "ekdp-mc-d-pills");
  modePills.setAttribute("role", "group");
  modePills.setAttribute("aria-label", "思考模式");
  for (const mode of THINKING_MODES) {
    const btn = createNode(doc, "button", "ekdp-mc-d-pill", mode.label);
    btn.type = "button";
    btn.setAttribute("data-kind", "mode");
    btn.setAttribute("data-mode", mode.key);
    btn.title = mode.hint;
    btn.addEventListener("click", () => {
      if (managed || saving) return;
      draft.thinking = mode.key;
      if (mode.key !== "toggle") draft.adaptiveThinking = false;
      sync();
    });
    modeButtons.set(mode.key, btn);
    modePills.append(btn);
  }

  const adaptiveBtn = createNode(doc, "button", "ekdp-mc-d-pill");
  adaptiveBtn.type = "button";
  adaptiveBtn.setAttribute("data-kind", "adaptive");
  adaptiveBtn.title = "仅在「可切换」思考模式下可配置自适应思考";
  const aDot = createNode(doc, "span", "ekdp-mc-d-dot");
  aDot.setAttribute("aria-hidden", "true");
  adaptiveBtn.append(aDot, doc.createTextNode ? doc.createTextNode("自适应思考") : createNode(doc, "span", "", "自适应思考"));
  adaptiveBtn.addEventListener("click", () => {
    if (managed || saving || draft.thinking !== "toggle") return;
    draft.adaptiveThinking = !draft.adaptiveThinking;
    sync();
  });
  const divider = createNode(doc, "span", "ekdp-mc-d-div");
  divider.setAttribute("aria-hidden", "true");
  modePills.append(divider, adaptiveBtn);

  const effortButtons = new Map();
  const effortPills = createNode(doc, "div", "ekdp-mc-d-pills");
  effortPills.setAttribute("role", "group");
  effortPills.setAttribute("aria-label", "支持的思考强度");
  for (const eff of effortOrder) {
    const btn = createNode(doc, "button", "ekdp-mc-d-pill", eff);
    btn.type = "button";
    btn.setAttribute("data-kind", "effort");
    btn.setAttribute("data-effort", eff);
    btn.addEventListener("click", () => {
      if (managed || saving || draft.thinking === "none") return;
      if (draft.efforts.has(eff)) draft.efforts.delete(eff);
      else draft.efforts.add(eff);
      sync();
    });
    effortButtons.set(eff, btn);
    effortPills.append(btn);
  }

  const thinkSec = createNode(doc, "div", "ekdp-mc-d-sec");
  thinkSec.append(
    createNode(doc, "span", "ekdp-mc-d-label", "思考模式"),
    modePills,
    createNode(doc, "span", "ekdp-mc-d-label", "支持的思考强度"),
    effortPills,
  );
  const topGrid = createNode(doc, "div", "ekdp-mc-d-top");
  topGrid.append(capSec, thinkSec);
  body.append(topGrid);

  let contextInput = null;
  let outputInput = null;
  let contextMeta = null;
  let contextIssue = null;
  let outputMeta = null;
  let outputIssue = null;
  let clearOutputBtn = null;
  const contextPresetBtns = [];
  const outputPresetBtns = [];

  if (!batch) {
    const limits = createNode(doc, "div", "ekdp-mc-d-limits");

    const ctxSec = createNode(doc, "div", "ekdp-mc-d-sec");
    contextInput = createNode(doc, "input", "ekdp-mc-d-input");
    contextInput.type = "text";
    contextInput.value = draft.contextText;
    contextInput.placeholder = "如 128K、256K、1M";
    contextInput.setAttribute("autocomplete", "off");
    contextInput.setAttribute("spellcheck", "false");
    contextInput.setAttribute("aria-label", "上下文长度");
    contextInput.setAttribute("data-ekdp-mc-field", "context");
    contextInput.addEventListener("input", () => {
      draft.contextText = contextInput.value;
      sync();
    });
    const ctxPresets = createNode(doc, "div", "ekdp-mc-d-presets");
    for (const preset of CONTEXT_PRESETS) {
      const btn = createNode(doc, "button", "ekdp-mc-d-preset", preset.label);
      btn.type = "button";
      btn.addEventListener("click", () => {
        if (managed || saving) return;
        contextInput.value = preset.label;
        draft.contextText = preset.label;
        sync();
      });
      contextPresetBtns.push({ value: preset.value, btn });
      ctxPresets.append(btn);
    }
    contextMeta = createNode(doc, "p", "ekdp-mc-d-meta");
    contextIssue = createNode(doc, "p", "ekdp-mc-d-issue");
    contextIssue.setAttribute("role", "status");
    ctxSec.append(createNode(doc, "span", "ekdp-mc-d-label", "上下文长度 (max_context_size)"), contextInput, ctxPresets, contextMeta, contextIssue);

    const outSec = createNode(doc, "div", "ekdp-mc-d-sec");
    outputInput = createNode(doc, "input", "ekdp-mc-d-input");
    outputInput.type = "text";
    outputInput.value = draft.outputText;
    outputInput.placeholder = "如 16K、32K，留空使用默认值";
    outputInput.setAttribute("autocomplete", "off");
    outputInput.setAttribute("spellcheck", "false");
    outputInput.setAttribute("aria-label", "最大输出长度");
    outputInput.setAttribute("data-ekdp-mc-field", "output");
    outputInput.addEventListener("input", () => {
      draft.outputText = outputInput.value;
      draft.outputTouched = true;
      draft.outputCleared = false;
      sync();
    });
    const outPresets = createNode(doc, "div", "ekdp-mc-d-presets");
    for (const preset of OUTPUT_PRESETS) {
      const btn = createNode(doc, "button", "ekdp-mc-d-preset", preset.label);
      btn.type = "button";
      btn.addEventListener("click", () => {
        if (managed || saving) return;
        outputInput.value = preset.label;
        draft.outputText = preset.label;
        draft.outputTouched = true;
        draft.outputCleared = false;
        sync();
      });
      outputPresetBtns.push({ value: preset.value, btn });
      outPresets.append(btn);
    }
    clearOutputBtn = createNode(doc, "button", "ekdp-mc-d-preset", "不限制");
    clearOutputBtn.type = "button";
    clearOutputBtn.addEventListener("click", () => {
      if (managed || saving) return;
      outputInput.value = "";
      draft.outputText = "";
      draft.outputTouched = true;
      draft.outputCleared = true;
      sync();
    });
    outPresets.append(clearOutputBtn);
    outputMeta = createNode(doc, "p", "ekdp-mc-d-meta");
    outputIssue = createNode(doc, "p", "ekdp-mc-d-issue");
    outputIssue.setAttribute("role", "status");
    outSec.append(createNode(doc, "span", "ekdp-mc-d-label", "最大输出上限 (max_output_size)"), outputInput, outPresets, outputMeta, outputIssue);

    limits.append(ctxSec, outSec);
    body.append(limits);
  }

  const foot = createNode(doc, "div", "ekdp-mc-d-foot");
  const statusEl = createNode(doc, "span", "ekdp-mc-d-status");
  statusEl.setAttribute("role", "status");
  const actions = createNode(doc, "div", "ekdp-mc-d-actions");
  const discardBtn = createNode(doc, "button", "ekdp-mc-d-quiet", "放弃修改");
  discardBtn.type = "button";
  discardBtn.hidden = true;
  discardBtn.addEventListener("click", () => onRequestClose(true));
  const closeBtn = createNode(doc, "button", "ekdp-mc-d-quiet", "收起");
  closeBtn.type = "button";
  closeBtn.addEventListener("click", () => onRequestClose(false));
  actions.append(discardBtn, closeBtn);

  let saveBtn = null;
  if (!managed) {
    saveBtn = createNode(doc, "button", "ekdp-mc-d-primary", batch ? `保存到 ${ids.length} 个模型` : "保存");
    saveBtn.type = "button";
    saveBtn.setAttribute("data-ekdp-mc-action", "save");
    actions.append(saveBtn);
  }
  foot.append(statusEl, actions);
  node.append(head, body, foot);

  function setStatus(text, tone = "") {
    setTextIfChanged(statusEl, text);
    statusEl.dataset.tone = tone || "";
  }

  function buildBatchEdit() {
    const edit = {
      capabilities: KNOWN_CAPABILITIES.map(c => c.key).filter(k => draft.caps.has(k)),
      thinking: draft.thinking,
    };
    if (draft.thinking === "toggle") edit.adaptive_thinking = Boolean(draft.adaptiveThinking);
    if (draft.thinking !== "none") {
      edit.support_efforts = effortOrder.filter(e => draft.efforts.has(e));
    }
    return { edit, errors: { context: "", output: "" }, hasError: false, hasChanges: true, dirty: false };
  }

  function getPatch() {
    return batch ? buildBatchEdit() : computeDraftPatch(baseModel, draft);
  }

  function sync(showStatus = true) {
    const locked = managed || saving;
    for (const [key, btn] of capButtons) {
      btn.setAttribute("aria-pressed", String(draft.caps.has(key)));
      btn.disabled = locked;
    }
    for (const [modeKey, btn] of modeButtons) {
      btn.setAttribute("aria-pressed", String(draft.thinking === modeKey));
      btn.disabled = locked;
    }
    adaptiveBtn.setAttribute("aria-pressed", String(draft.thinking === "toggle" && draft.adaptiveThinking));
    adaptiveBtn.disabled = locked || draft.thinking !== "toggle";
    for (const [eff, btn] of effortButtons) {
      btn.setAttribute("aria-pressed", String(draft.efforts.has(eff)));
      btn.disabled = locked || draft.thinking === "none";
    }
    if (suggestBtn) suggestBtn.disabled = locked || suggesting;
    closeBtn.disabled = saving;
    discardBtn.disabled = saving;

    const patch = getPatch();
    if (!batch && contextInput && outputInput) {
      contextInput.disabled = locked;
      outputInput.disabled = locked;
      for (const item of contextPresetBtns) {
        item.btn.disabled = locked;
        item.btn.setAttribute("aria-pressed", String(parseTokenSize(draft.contextText).value === item.value));
      }
      const parsedOut = parseTokenSize(draft.outputText);
      const outCleared = draft.outputCleared || (!draft.outputText.trim() && (draft.outputTouched || baseModel.maxOutputSize === null));
      for (const item of outputPresetBtns) {
        item.btn.disabled = locked;
        item.btn.setAttribute("aria-pressed", String(!outCleared && parsedOut.value === item.value));
      }
      if (clearOutputBtn) {
        clearOutputBtn.disabled = locked;
        clearOutputBtn.setAttribute("aria-pressed", String(outCleared));
      }
      contextInput.setAttribute("aria-invalid", String(Boolean(patch.errors.context)));
      outputInput.setAttribute("aria-invalid", String(Boolean(patch.errors.output)));
      setTextIfChanged(contextIssue, patch.errors.context || "");
      setTextIfChanged(outputIssue, patch.errors.output || "");
      const parsedCtx = parseTokenSize(draft.contextText);
      setTextIfChanged(
        contextMeta,
        patch.errors.context || !parsedCtx.value ? "" : `${parsedCtx.value.toLocaleString("zh-CN")} tokens · 支持 K / M 简写`,
      );
      setTextIfChanged(
        outputMeta,
        patch.errors.output
          ? ""
          : (parsedOut.value
            ? `${parsedOut.value.toLocaleString("zh-CN")} tokens · 留空或点「不限制」恢复默认`
            : "留空使用模型默认输出上限"),
      );
    }

    if (saveBtn) {
      saveBtn.disabled = locked || patch.hasError || !patch.hasChanges;
    }
    if (showStatus && !saving) {
      discardBtn.hidden = true;
      if (managed) setStatus("内置订阅模型只读");
      else if (!batch && patch.dirty) setStatus("有未保存的修改。");
      else setStatus(batch ? "确认模板后保存到所选模型。" : "保存后立即生效，并与官方表单保持同步。");
    }
  }

  if (suggestBtn) {
    suggestBtn.addEventListener("click", async () => {
      if (suggesting || saving || managed) return;
      suggesting = true;
      setTextIfChanged(suggestNote, "正在查询目录建议…");
      sync(false);
      try {
        const key = `${providerId}/${ids[0]}`;
        const res = await ctx.core.request("providers.modelSuggestion", { providerId, model: key });
        if (!node.isConnected) return;
        const suggestion = res?.suggestion;
        if (!suggestion || typeof suggestion !== "object" || !Object.keys(suggestion).length) {
          setTextIfChanged(suggestNote, "目录暂无该模型的可用建议。");
          return;
        }
        const applied = applySuggestionToDraft(baseModel, draft, suggestion, null);
        if (contextInput) contextInput.value = draft.contextText;
        if (outputInput) outputInput.value = draft.outputText;
        setTextIfChanged(
          suggestNote,
          applied.applied.length
            ? `已填入建议（${applied.applied.join("、")}），核对后点击保存。`
            : "目录建议与当前配置一致。",
        );
      } catch {
        if (node.isConnected) setTextIfChanged(suggestNote, "目录暂时无法读取，请稍后重试。");
      } finally {
        suggesting = false;
        if (node.isConnected) sync();
      }
    });
  }

  if (saveBtn) {
    saveBtn.addEventListener("click", async () => {
      const patch = getPatch();
      if (managed || saving || patch.hasError || !patch.hasChanges) return;
      saving = true;
      sync(false);
      setStatus("正在保存…");
      try {
        let result;
        if (batch) {
          result = await ctx.core.request("providers.updateModels", {
            providerId,
            models: ids.map(id => ({ model: `${providerId}/${id}`, edit: patch.edit })),
          });
        } else {
          result = await ctx.core.request("providers.updateModel", {
            providerId,
            model: `${providerId}/${ids[0]}`,
            edit: patch.edit,
          });
        }
        if (!batch && patch.edit.max_context_size !== undefined) {
          syncOfficialContextInput(currentTable, ids[0], patch.edit.max_context_size);
        }
        await onSaved({ batch, providerId, ids, edit: patch.edit, result });
        if (!node.isConnected) return;
        if (batch) {
          onRequestClose(true);
          return;
        }
        baseModel = {
          ...baseModel,
          knownCaps: KNOWN_CAPABILITIES.map(c => c.key).filter(k => draft.caps.has(k)),
          thinking: draft.thinking,
          adaptiveThinking: draft.thinking === "toggle" ? Boolean(draft.adaptiveThinking) : false,
          supportEfforts: draft.thinking === "none" ? [] : effortOrder.filter(e => draft.efforts.has(e)),
          maxContextSize: patch.edit.max_context_size ?? baseModel.maxContextSize,
          maxOutputSize: Object.prototype.hasOwnProperty.call(patch.edit, "max_output_size")
            ? patch.edit.max_output_size
            : baseModel.maxOutputSize,
        };
        draft = createDraftFromModel(baseModel);
        if (contextInput) contextInput.value = draft.contextText;
        if (outputInput) outputInput.value = draft.outputText;
        discardBtn.hidden = true;
        setStatus("已保存并核对。上下文与增强配置已与官方表单同步。", "ok");
      } catch (err) {
        if (node.isConnected) setStatus(`保存失败：${errorMessage(err, "请重试。")}`, "error");
      } finally {
        saving = false;
        if (node.isConnected) sync(false);
      }
    });
  }

  sync();

  return {
    node,
    trigger,
    rowNode,
    batch,
    isSaving: () => saving,
    isDirty: () => !managed && !batch && getPatch().dirty,
    promptUnsaved: () => {
      setStatus("有未保存的修改。可继续编辑，或点击「放弃修改」关闭。");
      discardBtn.hidden = false;
      discardBtn.focus?.();
    },
    setScheme: (nextScheme) => {
      node.dataset.ekdpScheme = nextScheme;
      node.dataset.colorScheme = nextScheme;
    },
    focusClose: () => closeBtn.focus?.(),
  };
}

function syncOfficialContextInput(tableState, modelId, maxContextSize) {
  if (!tableState || !Number.isSafeInteger(maxContextSize) || maxContextSize < 1) return;
  for (const [rowNode, row] of tableState.rows) {
    if (String(row.input?.value ?? "").trim() !== modelId) continue;
    const ctxInput = modelInputs(rowNode)[1];
    if (ctxInput) setNativeInputValue(ctxInput, String(maxContextSize));
  }
}

function mountProviderFormEntry(ctx, container, onOpen, options = {}) {
  const doc = container.ownerDocument || document;
  const win = doc.defaultView || (typeof window !== "undefined" ? window : null);
  const fallbackDelayMs = Number.isFinite(options.fallbackDelayMs) && options.fallbackDelayMs >= 0
    ? options.fallbackDelayMs
    : FALLBACK_DELAY_MS;
  const instanceId = `mc-tbl-${Math.random().toString(36).slice(2, 10)}`;
  const hostSupportsSlashKey = Boolean(
    Array.isArray(ctx.host?.features) && ctx.host.features.includes("models.slashKey"),
  );

  let disposed = false;
  let selfDispatching = false;
  let currentScheme = ctx.ui?.theme?.()?.scheme === "dark" ? "dark" : "light";
  let tableState = null;
  let openDrawer = null;
  let fallbackCleanup = null;
  let fallbackTimer = null;
  let scanTimer = null;
  let modelsLoaded = false;
  let rawModelItems = [];
  let normalizedModels = [];
  let pendingFetch = null;
  let fetchGeneration = 0;
  const knownOutputs = new Map();
  const sessionSavedModels = new Map();

  function dispatchSavedEvents() {
    if (!win || typeof win.dispatchEvent !== "function") return;
    selfDispatching = true;
    try {
      const EventCtor = win.CustomEvent || (typeof CustomEvent !== "undefined" ? CustomEvent : null);
      if (EventCtor) {
        win.dispatchEvent(new EventCtor("ekd:config-saved"));
        win.dispatchEvent(new EventCtor(SYNC_EVENT, { detail: { source: instanceId } }));
      }
    } catch {
      // ignore synthetic environment dispatch failures
    } finally {
      selfDispatching = false;
    }
  }

  function applySchemeToTable() {
    if (!tableState) return;
    tableState.scheme = currentScheme;
    const nodes = [tableState.toolbar, tableState.headCol, tableState.headSel];
    for (const row of tableState.rows.values()) {
      nodes.push(row.selection, row.tailNode);
    }
    for (const n of nodes) {
      if (!n) continue;
      n.dataset.ekdpScheme = currentScheme;
      n.dataset.colorScheme = currentScheme;
    }
    openDrawer?.setScheme(currentScheme);
  }

  const themeSub = ctx.ui?.onThemeChange?.((theme) => {
    currentScheme = theme?.scheme === "dark" ? "dark" : "light";
    applySchemeToTable();
  });

  async function fetchModelsSnapshot(force = false) {
    if (disposed) return normalizedModels;
    if (pendingFetch && !force) return pendingFetch;
    const gen = ++fetchGeneration;
    const req = Promise.resolve(ctx.core.request("models.list"))
      .then((res) => {
        if (disposed || gen !== fetchGeneration) return normalizedModels;
        rawModelItems = extractModelItems(res);
        normalizedModels = rawModelItems.map(item => normalizeModelItem(item, knownOutputs));
        modelsLoaded = true;
        return normalizedModels;
      })
      .finally(() => {
        if (pendingFetch === req) pendingFetch = null;
      });
    pendingFetch = req;
    return req;
  }

  function closeDrawer(force = false) {
    if (!openDrawer) return true;
    if (openDrawer.isSaving() && !force) return false;
    if (!force && openDrawer.isDirty()) {
      openDrawer.promptUnsaved();
      return false;
    }
    const drawer = openDrawer;
    openDrawer = null;
    drawer.trigger?.setAttribute?.("aria-expanded", "false");
    drawer.node.remove();
    if (!force && drawer.trigger?.isConnected) drawer.trigger.focus?.();
    return true;
  }

  function showInfoDrawer(trigger, rowNode, message) {
    closeDrawer(true);
    const node = createNode(doc, "div", "ekdp-mc-drawer");
    node.id = DRAWER_ID;
    node.setAttribute("role", "region");
    node.setAttribute("aria-label", "能力与限制");
    node.setAttribute(TABLE_MOUNT_ATTR, "1");
    node.dataset.ekdpScheme = currentScheme;
    node.dataset.colorScheme = currentScheme;
    const head = createNode(doc, "div", "ekdp-mc-d-head");
    head.append(createNode(doc, "span", "ekdp-mc-d-name", "能力与限制"));
    const body = createNode(doc, "div", "ekdp-mc-d-body");
    body.append(createNode(doc, "p", "ekdp-mc-d-notice", message));
    const foot = createNode(doc, "div", "ekdp-mc-d-foot");
    const status = createNode(doc, "span", "ekdp-mc-d-status", "保存供应商后即可直接在此行展开编辑。");
    const closeBtn = createNode(doc, "button", "ekdp-mc-d-quiet", "收起");
    closeBtn.type = "button";
    closeBtn.addEventListener("click", () => closeDrawer(true));
    foot.append(status, closeBtn);
    node.append(head, body, foot);
    if (rowNode) rowNode.append(node);
    else if (tableState?.toolbar) insertAfterNode(tableState.toolbar, node);
    trigger?.setAttribute?.("aria-expanded", "true");
    openDrawer = {
      node,
      trigger,
      rowNode,
      batch: !rowNode,
      isSaving: () => false,
      isDirty: () => false,
      promptUnsaved: () => {},
      setScheme: (s) => { node.dataset.ekdpScheme = s; node.dataset.colorScheme = s; },
      focusClose: () => closeBtn.focus?.(),
    };
    closeBtn.focus?.();
  }

  function hasOfficialModelEdits(ts, providerId) {
    if (!ts || !providerId) return false;
    for (const [rowNode, row] of ts.rows) {
      const inputs = modelInputs(rowNode);
      const id = String(inputs[0]?.value ?? "").trim();
      if (!id) continue;
      if (!row.record?.saved) return true;
      if (row.record.slashReadbackLimited) continue;
      const ctxVal = Number(String(inputs[1]?.value ?? "").trim());
      if (inputs[1] && Number.isFinite(ctxVal) && ctxVal > 0 && row.record.model?.maxContextSize > 0 && ctxVal !== row.record.model.maxContextSize) {
        return true;
      }
    }
    return false;
  }

  function openModelDrawer({ trigger, rowNode, batch = false, providerId, ids, record, managed }) {
    if (!tableState) return;
    if (openDrawer) {
      const sameTrigger = openDrawer.trigger === trigger;
      if (!closeDrawer(false)) return;
      if (sameTrigger) return;
    }
    const drawer = createTableDrawer({
      doc,
      ctx,
      currentTable: tableState,
      trigger,
      rowNode,
      batch,
      providerId,
      ids,
      model: record?.model || null,
      slashReadbackLimited: Boolean(record?.slashReadbackLimited),
      hasSessionSnapshot: Boolean(record?.hasSessionSnapshot),
      officialDirty: !batch && !managed && hasOfficialModelEdits(tableState, providerId),
      managed: Boolean(managed),
      scheme: currentScheme,
      onRequestClose: (force) => closeDrawer(force),
      onSaved: async ({ batch: wasBatch, providerId: savedPid, ids: savedIds, result }) => {
        recordSavedSessionModels(sessionSavedModels, knownOutputs, savedPid, savedIds, result);
        dispatchSavedEvents();
        if (wasBatch && tableState) {
          tableState.selecting = false;
          tableState.feedback = `已保存 ${savedIds.length} 个模型。后续点击官方保存时会自动保留这些配置。`;
          tableState.feedbackTone = "ok";
          for (const row of tableState.rows.values()) {
            if (row.select) row.select.checked = false;
          }
          updateSelectionUI(tableState);
        }
        try {
          await fetchModelsSnapshot(true);
        } catch {
          // keep local sessionSavedModels
        }
        if (!disposed && tableState) renderTable(tableState);
      },
    });
    openDrawer = drawer;
    if (rowNode) rowNode.append(drawer.node);
    else if (tableState.toolbar) insertAfterNode(tableState.toolbar, drawer.node);
    trigger?.setAttribute?.("aria-expanded", "true");
  }

  function updateSelectionUI(ts) {
    if (!ts) return;
    const rows = [...ts.rows.values()];
    const selectable = rows.filter(r => Boolean(r.record?.saved) && !ts.managed && !ts.readonly);
    let selectedCount = 0;
    if (ts.selecting) ts.table.setAttribute("data-ekdp-mc-selecting", "1");
    else ts.table.removeAttribute("data-ekdp-mc-selecting");
    setHiddenFlag(ts.headSel, !ts.selecting);

    for (const row of rows) {
      const canSelect = Boolean(row.record?.saved) && !ts.managed && !ts.readonly;
      setHiddenFlag(row.selection, !ts.selecting);
      if (row.selection) {
        if (canSelect) row.selection.removeAttribute("data-empty");
        else row.selection.setAttribute("data-empty", "1");
      }
      if (row.select) {
        row.select.disabled = !canSelect || ts.backfilling;
        if (!canSelect) row.select.checked = false;
        if (ts.selecting && row.select.checked) selectedCount += 1;
      }
    }

    const statusText = ts.backfilling
      ? (ts.feedback || "正在按目录补全…")
      : (ts.selecting ? `已选 ${selectedCount} 个模型` : (ts.feedback || ""));
    setTextIfChanged(ts.statusEl, statusText);
    ts.statusEl.dataset.tone = ts.backfilling || ts.selecting ? "" : (ts.feedbackTone || "");
    setTextIfChanged(ts.batchToggleBtn, ts.selecting ? "退出批量配置" : "批量配置");
    setHiddenFlag(ts.selectAllBtn, !ts.selecting);
    setHiddenFlag(ts.batchEditBtn, !ts.selecting);
    ts.backfillBtn.disabled = ts.backfilling || selectable.length === 0 || (ts.selecting && selectedCount === 0);
    ts.batchToggleBtn.disabled = ts.backfilling;
    ts.selectAllBtn.disabled = ts.backfilling || selectable.length === 0;
    ts.batchEditBtn.disabled = ts.backfilling || selectedCount === 0;
  }

  async function runCatalogBackfill(ts) {
    if (!ts || ts.backfilling || ts.readonly || ts.managed || !ts.providerId) return;
    if (openDrawer && !closeDrawer(false)) return;
    ts.backfilling = true;
    ts.backfillBtn.setAttribute("aria-busy", "true");
    ts.feedback = "正在查询目录并补全模型能力与限制…";
    ts.feedbackTone = "";
    updateSelectionUI(ts);
    try {
      await fetchModelsSnapshot(true);
      if (disposed || tableState !== ts) return;
      renderTable(ts);
      const providerId = ts.providerId;
      if (!providerId || ts.readonly || ts.managed) {
        ts.feedback = "当前供应商不支持按目录补全。";
        ts.feedbackTone = "error";
        updateSelectionUI(ts);
        return;
      }
      const targetRows = [];
      const seen = new Set();
      let unsavedCount = 0;
      for (const row of ts.rows.values()) {
        if (!row.modelId) continue;
        if (!row.record?.saved) {
          unsavedCount += 1;
          continue;
        }
        if (ts.selecting && !row.select?.checked) continue;
        if (!seen.has(row.modelId)) {
          seen.add(row.modelId);
          targetRows.push(row);
        }
      }
      if (!targetRows.length) {
        ts.feedback = ts.selecting
          ? "请先选择至少一个已保存模型，再按目录补全。"
          : (unsavedCount > 0 ? "请先点击官方表单「保存」，再按目录补全。" : "当前没有可补全的已保存模型。");
        ts.feedbackTone = "";
        updateSelectionUI(ts);
        return;
      }

      const res = await ctx.core.request("providers.modelSuggestion", {
        providerId,
        models: targetRows.map(r => `${providerId}/${r.modelId}`),
      });
      if (disposed || tableState !== ts) return;
      const suggestions = res?.suggestions && typeof res.suggestions === "object" ? res.suggestions : {};
      const updates = [];
      let matched = 0;
      let unchanged = 0;
      let unmatched = 0;
      for (const row of targetRows) {
        const suggestion = suggestions[row.modelId] ?? suggestions[`${providerId}/${row.modelId}`];
        if (!suggestion || typeof suggestion !== "object" || !Object.keys(suggestion).length) {
          unmatched += 1;
          continue;
        }
        matched += 1;
        const edit = buildCatalogBackfillEdit(row.record.model, suggestion);
        if (Object.keys(edit).length > 0) {
          updates.push({ id: row.modelId, model: `${providerId}/${row.modelId}`, edit });
        } else {
          unchanged += 1;
        }
      }
      if (!matched) {
        ts.feedback = "未在目录中匹配到当前供应商的模型。";
        ts.feedbackTone = "";
        updateSelectionUI(ts);
        return;
      }
      if (!updates.length) {
        ts.feedback = `已核对 ${matched} 个模型，能力与限制均已与目录一致。`;
        ts.feedbackTone = "ok";
        updateSelectionUI(ts);
        return;
      }

      const result = await ctx.core.request("providers.updateModels", {
        providerId,
        models: updates.map(({ model, edit }) => ({ model, edit })),
      });
      if (disposed || tableState !== ts) return;
      for (const { id, edit } of updates) {
        if (edit.max_context_size !== undefined) {
          syncOfficialContextInput(ts, id, edit.max_context_size);
        }
      }
      recordSavedSessionModels(sessionSavedModels, knownOutputs, providerId, updates.map(u => u.id), result);
      if (ts.selecting) {
        ts.selecting = false;
        for (const r of ts.rows.values()) {
          if (r.select) r.select.checked = false;
        }
      }
      const details = [];
      if (unchanged > 0) details.push(`${unchanged} 个已最新`);
      if (unmatched > 0) details.push(`${unmatched} 个未命中`);
      ts.feedback = `已按目录补全 ${updates.length} 个模型${details.length ? `（${details.join("，")}）` : ""}。`;
      ts.feedbackTone = "ok";
      dispatchSavedEvents();
      try {
        await fetchModelsSnapshot(true);
      } catch {
        // ignore refresh failure
      }
      if (!disposed && tableState === ts) renderTable(ts);
    } catch (err) {
      if (!disposed && tableState === ts) {
        ts.feedback = `按目录补全失败：${errorMessage(err, "请重试。")}`;
        ts.feedbackTone = "error";
      }
    } finally {
      ts.backfilling = false;
      ts.backfillBtn?.removeAttribute("aria-busy");
      if (!disposed && tableState === ts) updateSelectionUI(ts);
    }
  }

  function createToolbar(ts) {
    const statusEl = createNode(doc, "span", "ekdp-mc-tb-status");
    statusEl.setAttribute("role", "status");
    const backfillBtn = createNode(doc, "button", "ekdp-mc-tb-btn", "按目录补全");
    backfillBtn.type = "button";
    backfillBtn.title = "按模型目录补全已保存模型的能力与长度限制";
    backfillBtn.setAttribute("data-ekdp-mc-action", "backfill");
    backfillBtn.addEventListener("click", () => void runCatalogBackfill(ts));

    const batchToggleBtn = createNode(doc, "button", "ekdp-mc-tb-btn", "批量配置");
    batchToggleBtn.type = "button";
    batchToggleBtn.setAttribute("data-ekdp-mc-action", "batch-toggle");
    batchToggleBtn.addEventListener("click", () => {
      if (openDrawer?.batch && !closeDrawer(false)) return;
      ts.feedback = "";
      ts.feedbackTone = "";
      ts.selecting = !ts.selecting;
      if (!ts.selecting) {
        for (const r of ts.rows.values()) {
          if (r.select) r.select.checked = false;
        }
      }
      updateSelectionUI(ts);
    });

    const selectAllBtn = createNode(doc, "button", "ekdp-mc-tb-btn", "全选已保存");
    selectAllBtn.type = "button";
    selectAllBtn.hidden = true;
    selectAllBtn.setAttribute("data-ekdp-mc-action", "select-all");
    selectAllBtn.addEventListener("click", () => {
      for (const r of ts.rows.values()) {
        if (r.select) r.select.checked = Boolean(r.record?.saved);
      }
      updateSelectionUI(ts);
    });

    const batchEditBtn = createNode(doc, "button", "ekdp-mc-d-primary", "编辑能力模板");
    batchEditBtn.type = "button";
    batchEditBtn.hidden = true;
    batchEditBtn.setAttribute("data-ekdp-mc-action", "batch-edit");
    batchEditBtn.setAttribute("aria-controls", DRAWER_ID);
    batchEditBtn.setAttribute("aria-expanded", "false");
    batchEditBtn.addEventListener("click", async () => {
      const selectedIds = [...new Set([...ts.rows.values()].filter(r => r.select?.checked && r.modelId).map(r => r.modelId))];
      if (!selectedIds.length || !ts.providerId || ts.readonly || ts.managed) return;
      openModelDrawer({
        trigger: batchEditBtn,
        rowNode: null,
        batch: true,
        providerId: ts.providerId,
        ids: selectedIds,
        record: null,
        managed: false,
      });
    });

    const toolbar = createNode(doc, "div", "ekdp-mc-table-toolbar");
    toolbar.setAttribute(TABLE_MOUNT_ATTR, "1");
    toolbar.setAttribute("role", "group");
    toolbar.setAttribute("aria-label", "模型能力与批量配置");
    toolbar.dataset.ekdpScheme = currentScheme;
    toolbar.dataset.colorScheme = currentScheme;
    toolbar.append(statusEl, backfillBtn, batchToggleBtn, selectAllBtn, batchEditBtn);
    insertBeforeNode(ts.table, toolbar);

    ts.toolbar = toolbar;
    ts.statusEl = statusEl;
    ts.backfillBtn = backfillBtn;
    ts.batchToggleBtn = batchToggleBtn;
    ts.selectAllBtn = selectAllBtn;
    ts.batchEditBtn = batchEditBtn;
  }

  function createRowTailNode(ts, rowNode, row, readonlyMode) {
    const rowButtons = [...(rowNode.children || [])].filter(
      c => c.tagName === "BUTTON" && !c.hasAttribute?.(TABLE_MOUNT_ATTR),
    );
    const removeBtn = rowButtons.find(b => {
      const label = b.getAttribute?.("aria-label") || "";
      return label === "移除模型" || label === "Remove model";
    }) || rowButtons.at(-1);

    if (readonlyMode) {
      const badge = createNode(doc, "span", "ekdp-mc-row-readonly", "只读");
      badge.setAttribute(TABLE_MOUNT_ATTR, "1");
      badge.setAttribute("data-ekdp-mc-readonly", "1");
      badge.dataset.ekdpScheme = currentScheme;
      badge.dataset.colorScheme = currentScheme;
      if (removeBtn) insertAfterNode(removeBtn, badge);
      else rowNode.append(badge);
      return { tailNode: badge, tailKind: "readonly", labelSpan: badge, dotSpan: null };
    }

    const labelSpan = createNode(doc, "span", "ekdp-mc-row-btn-label", "能力与限制");
    const dotSpan = createNode(doc, "span", "ekdp-mc-row-dot");
    dotSpan.setAttribute("aria-hidden", "true");
    dotSpan.hidden = true;
    const caret = createNode(doc, "span", "ekdp-mc-row-caret");
    caret.setAttribute("aria-hidden", "true");
    caret.append(createSvgIcon(doc, CHEVRON_DOWN_PATHS, 12));

    const trigger = createNode(doc, "button", "ekdp-mc-row-btn");
    trigger.type = "button";
    trigger.setAttribute(TABLE_MOUNT_ATTR, "1");
    trigger.setAttribute("data-ekdp-mc-trigger", "1");
    trigger.setAttribute("aria-controls", DRAWER_ID);
    trigger.setAttribute("aria-expanded", "false");
    trigger.dataset.ekdpScheme = currentScheme;
    trigger.dataset.colorScheme = currentScheme;
    trigger.append(createSvgIcon(doc, SLIDERS_ICON_PATHS, 12), labelSpan, dotSpan, caret);
    trigger.addEventListener("click", async (event) => {
      event?.preventDefault?.();
      event?.stopPropagation?.();
      if (openDrawer?.trigger === trigger) {
        closeDrawer(false);
        return;
      }
      const clickedId = String(row.input?.value ?? "").trim();
      if (!clickedId) {
        showInfoDrawer(trigger, rowNode, "请先填写模型 ID 并保存官方供应商表单。");
        return;
      }
      if (!modelsLoaded) {
        try {
          await fetchModelsSnapshot(false);
        } catch {
          showInfoDrawer(trigger, rowNode, "模型列表读取失败，请稍后重试。");
          return;
        }
        if (disposed || tableState !== ts) return;
        renderTable(ts);
      }
      if (String(row.input?.value ?? "").trim() !== clickedId) return;
      if (!ts.providerId || ts.readonly) {
        showInfoDrawer(trigger, rowNode, ts.readonlyReason || "当前表单暂不可编辑模型能力。");
        return;
      }
      const latestRecord = row.record;
      if (!latestRecord?.saved) {
        showInfoDrawer(trigger, rowNode, "请先在官方供应商表单中保存这个模型。");
        return;
      }
      openModelDrawer({
        trigger,
        rowNode,
        batch: false,
        providerId: ts.providerId,
        ids: [clickedId],
        record: latestRecord,
        managed: ts.managed,
      });
    });

    if (removeBtn) insertAfterNode(removeBtn, trigger);
    else rowNode.append(trigger);
    return { tailNode: trigger, tailKind: "button", labelSpan, dotSpan };
  }

  function renderTable(ts) {
    if (!ts || !ts.table?.isConnected) return;
    const allGrids = [...ts.table.querySelectorAll(".pmt-grid")];
    const head = allGrids.find(r => r.classList.contains("pmt-head")) || null;
    const dataRows = allGrids.filter(r => !r.classList.contains("pmt-head"));
    const allRowIds = dataRows.map(r => String(modelInput(r)?.value ?? "").trim()).filter(Boolean);

    const firstInputs = dataRows.length ? modelInputs(dataRows[0]) : [];
    if (firstInputs.length === 2) ts.table.setAttribute("data-ekdp-mc-cols", "3");
    else ts.table.removeAttribute("data-ekdp-mc-cols");

    const resolution = modelsLoaded
      ? resolveTableProviderId(ts.form, normalizedModels, allRowIds, { hostSupportsSlashKey })
      : (ts.form.closest?.(".ap")
        ? { providerId: "", status: "new-form", readonly: true, managed: false, reason: "新建供应商尚未保存，保存后再配置模型能力与限制。" }
        : { providerId: ts.providerId || "", status: "loading", readonly: false, managed: false, reason: "" });

    const prevProviderId = ts.providerId;
    ts.providerId = resolution.providerId;
    ts.managed = Boolean(resolution.managed);
    ts.readonly = Boolean(resolution.readonly && !resolution.managed);
    ts.readonlyReason = resolution.reason || "";
    ts.status = resolution.status;

    if (prevProviderId !== ts.providerId) {
      if (openDrawer) closeDrawer(true);
      ts.selecting = false;
      ts.feedback = "";
      ts.feedbackTone = "";
      for (const r of ts.rows.values()) {
        if (r.select) r.select.checked = false;
      }
    }

    ts.table.setAttribute("data-ekdp-mc-table", "1");
    setHiddenFlag(ts.toolbar, !ts.providerId || ts.managed || ts.readonly);

    if (head) {
      if (!ts.headSel || ts.headSel.parentElement !== head) {
        ts.headSel?.remove();
        ts.headSel = createNode(doc, "span", "ekdp-mc-head-sel");
        ts.headSel.setAttribute(TABLE_MOUNT_ATTR, "1");
        ts.headSel.setAttribute("aria-hidden", "true");
        ts.headSel.hidden = !ts.selecting;
        prependChild(head, ts.headSel);
      }
      if (!ts.headCol || ts.headCol.parentElement !== head) {
        ts.headCol?.remove();
        ts.headCol = createNode(doc, "span", "ekdp-mc-head-col", "能力与限制");
        ts.headCol.setAttribute(TABLE_MOUNT_ATTR, "1");
        ts.headCol.setAttribute("data-ekdp-mc-head", "1");
        ts.headCol.dataset.ekdpScheme = currentScheme;
        ts.headCol.dataset.colorScheme = currentScheme;
        head.append(ts.headCol);
      }
    }

    for (const [node, row] of ts.rows) {
      if (!dataRows.includes(node) || modelInput(node) !== row.input) {
        if (openDrawer?.rowNode === node) closeDrawer(true);
        row.selection?.remove();
        row.tailNode?.remove();
        node.removeAttribute("data-ekdp-mc-row");
        ts.rows.delete(node);
      }
    }

    const wantPassiveReadonly = ts.readonly;

    for (const rowNode of dataRows) {
      const input = modelInput(rowNode);
      if (!input) continue;
      rowNode.setAttribute("data-ekdp-mc-row", "1");
      let row = ts.rows.get(rowNode);
      if (!row) {
        const select = createNode(doc, "input", "ekdp-mc-sel-input");
        select.type = "checkbox";
        select.addEventListener("input", e => e?.stopPropagation?.());
        select.addEventListener("change", e => {
          e?.stopPropagation?.();
          updateSelectionUI(ts);
        });
        const selection = createNode(doc, "label", "ekdp-mc-sel");
        selection.setAttribute(TABLE_MOUNT_ATTR, "1");
        selection.hidden = !ts.selecting;
        selection.append(select);
        prependChild(rowNode, selection);

        row = { input, selection, select, tailNode: null, tailKind: "", labelSpan: null, dotSpan: null, modelId: "", record: null };
        const tail = createRowTailNode(ts, rowNode, row, wantPassiveReadonly);
        Object.assign(row, tail);
        ts.rows.set(rowNode, row);
      } else if ((wantPassiveReadonly && row.tailKind !== "readonly") || (!wantPassiveReadonly && row.tailKind !== "button")) {
        if (openDrawer?.rowNode === rowNode) closeDrawer(true);
        row.tailNode?.remove();
        const tail = createRowTailNode(ts, rowNode, row, wantPassiveReadonly);
        Object.assign(row, tail);
      }

      const id = String(input.value ?? "").trim();
      if (row.modelId !== id && row.select) row.select.checked = false;
      row.modelId = id;
      const ctxText = String(modelInputs(rowNode)[1]?.value ?? "").trim();
      row.record = ts.providerId && !ts.readonly
        ? resolveRowModelRecord({
            providerId: ts.providerId,
            rowModelId: id,
            rawItems: rawModelItems,
            normalizedItems: normalizedModels,
            rowContextText: ctxText,
            hostSupportsSlashKey,
            sessionSavedModels,
            knownOutputs,
            allRowModelIds: allRowIds,
          })
        : { saved: false, writeKey: "", model: null, slashReadbackLimited: false };

      if (wantPassiveReadonly) {
        const badgeText = ts.status === "new-form"
          ? "保存后配置"
          : (ts.status === "ambiguous" ? "只读(未唯一匹配)" : "保存后配置");
        setTextIfChanged(row.tailNode, badgeText);
        row.tailNode.setAttribute("title", ts.readonlyReason || "当前表单暂不支持行内写入");
        row.tailNode.setAttribute("data-ekdp-mc-readonly-status", ts.status || "readonly");
      } else {
        const summaryText = row.record.slashReadbackLimited
          ? "含 / 模型（可写入）"
          : summarizeModelCapabilities(row.record.model, ts.managed);
        setTextIfChanged(row.labelSpan, ts.managed ? "只读" : "能力与限制");
        if (row.dotSpan) {
          row.dotSpan.hidden = ts.managed || !hasCustomModelConfig(row.record.model);
        }
        row.tailNode.setAttribute("data-ekdp-mc-summary", summaryText);
        row.tailNode.setAttribute(
          "title",
          ts.managed
            ? "内置订阅模型只读，点击查看能力与限制"
            : `${summaryText} — 点击展开配置模型能力、思考力度与上下限`,
        );
        row.tailNode.setAttribute("aria-label", `${id || "新模型"}的能力与限制，${summaryText}`);
      }
      row.select?.setAttribute("aria-label", `选择模型 ${id}`);
    }

    updateSelectionUI(ts);
  }

  function clearFallback() {
    if (fallbackTimer) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    if (fallbackCleanup) {
      fallbackCleanup();
      fallbackCleanup = null;
    }
  }

  function scheduleFallback() {
    if (disposed || tableState || fallbackCleanup || fallbackTimer) return;
    fallbackTimer = setTimeout(() => {
      fallbackTimer = null;
      if (disposed || tableState || fallbackCleanup) return;
      if (findTargetFormAndTable()) {
        syncTableMount();
        return;
      }
      fallbackCleanup = mountFallbackCard(ctx, container, onOpen);
    }, fallbackDelayMs);
  }

  function detachTable() {
    closeDrawer(true);
    if (!tableState) return;
    const ts = tableState;
    tableState = null;
    ts.table?.removeAttribute?.("data-ekdp-mc-table");
    ts.table?.removeAttribute?.("data-ekdp-mc-selecting");
    ts.table?.removeAttribute?.("data-ekdp-mc-cols");
    ts.toolbar?.remove?.();
    ts.headSel?.remove?.();
    ts.headCol?.remove?.();
    for (const [rowNode, row] of ts.rows) {
      row.selection?.remove?.();
      row.tailNode?.remove?.();
      rowNode.removeAttribute?.("data-ekdp-mc-row");
    }
    ts.rows.clear();
    ts.releaseStyles?.();
  }

  function findTargetFormAndTable() {
    const scopeRoot = container.closest?.(".pf") || null;
    if (scopeRoot && !isHiddenNode(scopeRoot, doc.body)) {
      const tbl = scopeRoot.querySelector?.(".pmt");
      if (tbl && !isHiddenNode(tbl, doc.body)) return { form: scopeRoot, table: tbl };
    }
    const parent = container.parentElement;
    if (parent) {
      const parentForms = [...(parent.querySelectorAll?.(".pf") || [])].filter(f => !isHiddenNode(f, doc.body));
      const picked = parentForms.find(f => !f.closest?.(".ap") && f.querySelector?.(".pmt")) || parentForms[0] || null;
      const tbl = picked?.querySelector?.(".pmt");
      if (picked && tbl && !isHiddenNode(tbl, doc.body)) return { form: picked, table: tbl };
    }
    const candidates = [...(doc.querySelectorAll?.(".pf") || [])].filter(f => !isHiddenNode(f, doc.body));
    const preferred = candidates.find(f => !f.closest?.(".ap") && f.querySelector?.(".pmt"))
      || candidates.find(f => f.querySelector?.(".pmt"))
      || null;
    if (!preferred) return null;
    const tbl = preferred.querySelector?.(".pmt");
    return tbl && !isHiddenNode(tbl, doc.body) ? { form: preferred, table: tbl } : null;
  }

  function syncTableMount() {
    if (disposed) return;
    const found = findTargetFormAndTable();
    if (!found) {
      detachTable();
      scheduleFallback();
      return;
    }
    clearFallback();
    if (tableState && tableState.table === found.table && tableState.form === found.form) {
      renderTable(tableState);
      return;
    }
    detachTable();
    const ts = {
      form: found.form,
      table: found.table,
      rows: new Map(),
      toolbar: null,
      statusEl: null,
      backfillBtn: null,
      batchToggleBtn: null,
      selectAllBtn: null,
      batchEditBtn: null,
      headSel: null,
      headCol: null,
      providerId: "",
      status: "",
      managed: false,
      readonly: false,
      readonlyReason: "",
      selecting: false,
      backfilling: false,
      feedback: "",
      feedbackTone: "",
      scheme: currentScheme,
      releaseStyles: acquireStyles(found.table, "table"),
    };
    tableState = ts;
    createToolbar(ts);
    renderTable(ts);
    if (!modelsLoaded) {
      void fetchModelsSnapshot(false)
        .then(() => {
          if (!disposed && tableState === ts) renderTable(ts);
        })
        .catch(() => {
          // keep rendered state; trigger click retries on demand
        });
    }
  }

  function scheduleScan() {
    if (disposed || scanTimer) return;
    scanTimer = setTimeout(() => {
      scanTimer = null;
      syncTableMount();
    }, 0);
  }

  function isOwnNode(node) {
    return Boolean(
      node && node.nodeType === 1 && typeof node.matches === "function"
      && node.matches(`[${TABLE_MOUNT_ATTR}], [${STYLE_ATTR}], [data-ekdp-mc-fallback]`),
    );
  }

  function onMutations(records) {
    if (disposed) return;
    if (Array.isArray(records) && records.length > 0) {
      const relevant = records.some(record => {
        const target = record?.target;
        if (target && typeof target.closest === "function" && target.closest(`[${TABLE_MOUNT_ATTR}], [${STYLE_ATTR}], [data-ekdp-mc-fallback]`)) {
          return false;
        }
        if (record.type === "childList") {
          const changed = [...(record.addedNodes || []), ...(record.removedNodes || [])];
          if (changed.length > 0 && changed.every(isOwnNode)) return false;
        }
        return true;
      });
      if (!relevant) return;
    }
    scheduleScan();
  }

  const ObserverCtor = win?.MutationObserver || (typeof MutationObserver === "function" ? MutationObserver : null);
  let observer = null;
  if (ObserverCtor) {
    const observeRoot = container.closest?.(".settings-dialog, .ui-dialog, [role=\"dialog\"]")
      || container.parentElement
      || doc.body;
    if (observeRoot) {
      observer = new ObserverCtor(onMutations);
      observer.observe(observeRoot, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["style", "hidden", "class"],
      });
    }
  }

  const onOfficialInput = (event) => {
    if (disposed || !tableState) return;
    const target = event?.target;
    if (!target || target.tagName !== "INPUT") return;
    if (target.closest?.(`[${TABLE_MOUNT_ATTR}]`)) return;
    if (tableState.form.contains?.(target)) {
      renderTable(tableState);
    }
  };

  const onExternalRefresh = (event) => {
    if (disposed || selfDispatching) return;
    if (event?.detail?.source === instanceId) return;
    void fetchModelsSnapshot(true)
      .then(() => {
        if (!disposed && tableState) renderTable(tableState);
      })
      .catch(() => {});
  };

  const onKeyDown = (event) => {
    if (disposed || !openDrawer) return;
    if (event?.key === "Escape") {
      event.preventDefault?.();
      event.stopImmediatePropagation?.();
      closeDrawer(false);
    }
  };

  doc.addEventListener?.("input", onOfficialInput);
  win?.addEventListener?.("ekd:config-saved", onExternalRefresh);
  win?.addEventListener?.("ekd:official-config-changed", onExternalRefresh);
  win?.addEventListener?.(SYNC_EVENT, onExternalRefresh);
  win?.addEventListener?.("keydown", onKeyDown, true);

  syncTableMount();

  return () => {
    if (disposed) return;
    disposed = true;
    observer?.disconnect?.();
    observer = null;
    if (scanTimer) {
      clearTimeout(scanTimer);
      scanTimer = null;
    }
    clearFallback();
    detachTable();
    doc.removeEventListener?.("input", onOfficialInput);
    win?.removeEventListener?.("ekd:config-saved", onExternalRefresh);
    win?.removeEventListener?.("ekd:official-config-changed", onExternalRefresh);
    win?.removeEventListener?.(SYNC_EVENT, onExternalRefresh);
    win?.removeEventListener?.("keydown", onKeyDown, true);
    themeSub?.dispose?.();
    knownOutputs.clear();
    sessionSavedModels.clear();
  };
}

export async function activate(ctx) {
  let disposed = false;
  const disposers = [];
  let pendingFocusTimer = null;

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
    const openSettings = typeof ctx.ui?.openSettings === "function"
      ? (tab) => ctx.ui.openSettings(tab)
      : (typeof ctx.host?.openSettings === "function" ? (tab) => ctx.host.openSettings(tab) : null);
    if (openSettings) {
      for (const tab of ["plugins-ekd", "plugins", "kimicode-plus"]) {
        try {
          await openSettings(tab);
          break;
        } catch {
          // try next settings target
        }
      }
    }
    if (disposed) return;
    dispatchFocusEvent();
    if (pendingFocusTimer) clearTimeout(pendingFocusTimer);
    pendingFocusTimer = setTimeout(() => {
      pendingFocusTimer = null;
      if (!disposed) dispatchFocusEvent();
    }, 120);
  };

  if (typeof ctx.ui?.mount === "function") {
    try {
      const providerFormHandle = ctx.ui.mount("provider-form", (el) => {
        if (disposed) return;
        return mountProviderFormEntry(ctx, el, openModelConfig);
      });
      if (providerFormHandle) disposers.push(() => providerFormHandle.dispose?.());
    } catch (err) {
      ctx.log?.("warn", `挂载 provider-form 槽位失败：${errorMessage(err)}`);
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
    if (pendingFocusTimer) {
      clearTimeout(pendingFocusTimer);
      pendingFocusTimer = null;
    }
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

export function renderSettings(ctx, element) {
  const cleanup = mountModelConfigPanel(ctx, element, { settings: true });
  ctx.onDispose?.(cleanup);
  return cleanup;
}

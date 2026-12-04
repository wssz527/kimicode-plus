export const PLUGIN_ID = "kimicode-plus.worktree";

const STORAGE_PREFS_KEY = "worktree.prefs.v1";
const AUTO_REFRESH_MS = 20000;
const EVENT_DEBOUNCE_MS = 1800;
const WORKTREE_QUERY_CONCURRENCY = 3;
const MAX_WATCHED_PATHS = 24;
const MAX_SESSION_SUBS = 6;
const MAX_CONFLICT_SESSIONS = 64;
const MAX_STATUS_FILES = 200;

const TOKEN_TO_EKDP = Object.freeze([
  ["--ekdp-bg", "--color-bg"],
  ["--ekdp-bg-secondary", "--color-bg-secondary"],
  ["--ekdp-surface", "--color-surface"],
  ["--ekdp-surface-elevated", "--color-surface-elevated"],
  ["--ekdp-text", "--color-text"],
  ["--ekdp-text-secondary", "--color-text-secondary"],
  ["--ekdp-text-muted", "--color-text-muted"],
  ["--ekdp-line", "--color-line"],
  ["--ekdp-border", "--color-border"],
  ["--ekdp-hover", "--color-hover"],
  ["--ekdp-active", "--color-active"],
  ["--ekdp-accent", "--color-accent"],
  ["--ekdp-success", "--color-success"],
  ["--ekdp-warning", "--color-warning"],
  ["--ekdp-danger", "--color-danger"],
  ["--ekdp-radius-sm", "--radius-sm"],
  ["--ekdp-radius-md", "--radius-md"],
  ["--ekdp-radius-lg", "--radius-lg"],
  ["--ekdp-font-ui", "--font-ui"],
  ["--ekdp-font-mono", "--font-mono"],
  ["--ekdp-text-xs", "--text-xs"],
  ["--ekdp-text-sm", "--text-sm"],
  ["--ekdp-text-md", "--text-md"],
]);

const ICONS = Object.freeze({
  gitFork: [
    "M6 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z",
    "M18 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z",
    "M12 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z",
    "M18 9v1a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V9",
    "M12 12v3",
  ],
  gitBranch: [
    "M6 3v12",
    "M18 6a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
    "M6 18a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
    "M18 9a9 9 0 0 1-9 9",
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
  check: [
    "M20 6 9 17l-5-5",
  ],
  download: [
    "M12 3v12",
    "m7 10 5 5 5-5",
    "M4 19h16",
  ],
  shieldCheck: [
    "M12 2 4 5v6c0 5.2 3.4 9.7 8 11 4.6-1.3 8-5.8 8-11V5l-8-3Z",
    "m9 12 2 2 4-4",
  ],
  alertOctagon: [
    "M7.86 2h8.28L22 7.86v8.28L16.14 22H7.86L2 16.14V7.86L7.86 2Z",
    "M12 8v4",
    "M12 16h.01",
  ],
  alertTriangle: [
    "M10.3 3.9 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z",
    "M12 9v4",
    "M12 17h.01",
  ],
  folder: [
    "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z",
  ],
  folderPlus: [
    "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z",
    "M12 11v6",
    "M9 14h6",
  ],
  chevronDown: [
    "m6 9 6 6 6-6",
  ],
  chevronRight: [
    "m9 6 6 6-6 6",
  ],
  externalLink: [
    "M14 5h5v5",
    "M10 14 19 5",
    "M19 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5",
  ],
  search: [
    "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z",
    "m21 21-4.3-4.3",
  ],
  trash: [
    "M3 6h18",
    "M8 6V4h8v2",
    "M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6",
  ],
  fileCode: [
    "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6Z",
    "M14 2v6h6",
  ],
  x: [
    "M18 6 6 18",
    "M6 6l12 12",
  ],
  clock: [
    "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z",
    "M12 6v6l4 2",
  ],
});

const STYLES = `
:root,
:root[data-color-scheme="light"] {
  --ekdp-bg: var(--color-bg, #ffffff);
  --ekdp-bg-secondary: var(--color-bg-secondary, #f5f5f5);
  --ekdp-surface: var(--color-surface, #ffffff);
  --ekdp-surface-elevated: var(--color-surface-elevated, #ffffff);
  --ekdp-text: var(--color-text, rgba(0, 0, 0, 0.9));
  --ekdp-text-secondary: var(--color-text-secondary, #626262);
  --ekdp-text-muted: var(--color-text-muted, #686868);
  --ekdp-line: var(--color-line, rgba(0, 0, 0, 0.12));
  --ekdp-border: var(--color-border, rgba(0, 0, 0, 0.16));
  --ekdp-hover: var(--color-hover, rgba(0, 0, 0, 0.045));
  --ekdp-active: var(--color-active, rgba(0, 0, 0, 0.09));
  --ekdp-accent: var(--color-accent, var(--blue, #1783ff));
  --ekdp-success: var(--color-success, #27865a);
  --ekdp-warning: var(--color-warning, #b4761f);
  --ekdp-danger: var(--color-danger, #c64b52);
  --ekdp-radius-sm: var(--radius-sm, 6px);
  --ekdp-radius-md: var(--radius-md, 8px);
  --ekdp-radius-lg: var(--radius-lg, 8px);
  --ekdp-font-ui: var(--font-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, "PingFang SC", sans-serif);
  --ekdp-font-mono: var(--font-mono, ui-monospace, "SF Mono", Menlo, Consolas, monospace);
  --ekdp-text-xs: var(--text-xs, 11px);
  --ekdp-text-sm: var(--text-sm, 12.5px);
  --ekdp-text-md: var(--text-md, 14px);
}

:root[data-color-scheme="dark"] {
  --ekdp-bg: var(--color-bg, #121212);
  --ekdp-bg-secondary: var(--color-bg-secondary, #1a1a1a);
  --ekdp-surface: var(--color-surface, #1f1f1f);
  --ekdp-surface-elevated: var(--color-surface-elevated, #262626);
  --ekdp-text: var(--color-text, rgba(255, 255, 255, 0.84));
  --ekdp-text-secondary: var(--color-text-secondary, #b4b4b4);
  --ekdp-text-muted: var(--color-text-muted, #969696);
  --ekdp-line: var(--color-line, rgba(255, 255, 255, 0.12));
  --ekdp-border: var(--color-border, rgba(255, 255, 255, 0.16));
  --ekdp-hover: var(--color-hover, rgba(255, 255, 255, 0.06));
  --ekdp-active: var(--color-active, rgba(255, 255, 255, 0.11));
  --ekdp-accent: var(--color-accent, var(--blue, #1a88ff));
  --ekdp-success: var(--color-success, #67ca8c);
  --ekdp-warning: var(--color-warning, #e3b654);
  --ekdp-danger: var(--color-danger, #ff8a8c);
}

.wt-app {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  background: var(--ekdp-bg);
  color: var(--ekdp-text);
  font-family: var(--ekdp-font-ui);
  font-size: var(--ekdp-text-sm);
  line-height: 1.45;
  overflow: hidden;
  position: relative;
}

.wt-num {
  font-variant-numeric: tabular-nums;
}

.wt-mono {
  font-family: var(--ekdp-font-mono);
}

.wt-header {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  background: var(--ekdp-bg);
  border-bottom: 1px solid var(--ekdp-line);
}

.wt-title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.wt-title-group {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.wt-title-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: var(--ekdp-radius-sm);
  background: color-mix(in srgb, var(--ekdp-accent) 13%, transparent);
  color: var(--ekdp-accent);
  flex-shrink: 0;
}

.wt-title {
  margin: 0;
  font-size: var(--ekdp-text-md);
  font-weight: 600;
  color: var(--ekdp-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.wt-readonly-tag {
  display: inline-flex;
  align-items: center;
  height: 18px;
  padding: 0 6px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 500;
  color: var(--ekdp-text-secondary);
  background: var(--ekdp-bg-secondary);
  border: 1px solid var(--ekdp-line);
  flex-shrink: 0;
}

.wt-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
}

.wt-toolbar-group {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}

.wt-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 28px;
  padding: 0 9px;
  border: 1px solid var(--ekdp-border);
  border-radius: var(--ekdp-radius-sm);
  background: var(--ekdp-surface);
  color: var(--ekdp-text);
  font-family: var(--ekdp-font-ui);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}

.wt-btn:hover:not(:disabled) {
  background: var(--ekdp-hover);
}

.wt-btn:active:not(:disabled) {
  background: var(--ekdp-active);
}

.wt-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.wt-btn--primary {
  background: var(--ekdp-accent);
  border-color: var(--ekdp-accent);
  color: #ffffff;
}

.wt-btn--primary:hover:not(:disabled) {
  background: color-mix(in srgb, var(--ekdp-accent) 88%, #000000);
}

.wt-btn--ghost {
  background: transparent;
  border-color: transparent;
  color: var(--ekdp-text-secondary);
}

.wt-btn--ghost:hover:not(:disabled) {
  background: var(--ekdp-hover);
  color: var(--ekdp-text);
}

.wt-btn--sm {
  height: 24px;
  padding: 0 7px;
  font-size: 11.5px;
}

.wt-btn--icon {
  width: 26px;
  height: 26px;
  padding: 0;
}

.wt-btn:focus-visible,
.wt-input:focus-visible,
.wt-switch:focus-visible,
.wt-session-pill:focus-visible,
.wt-filter-pill:focus-visible,
.wt-expand-btn:focus-visible,
.wt-repo-toggle:focus-visible,
.wt-copy-btn:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--ekdp-accent) 45%, transparent);
}

.wt-switch {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 8px;
  border: 1px solid var(--ekdp-line);
  border-radius: var(--ekdp-radius-sm);
  background: var(--ekdp-bg-secondary);
  color: var(--ekdp-text-secondary);
  font-family: var(--ekdp-font-ui);
  font-size: 11.5px;
  cursor: pointer;
  white-space: nowrap;
  user-select: none;
}

.wt-switch:hover {
  background: var(--ekdp-hover);
  color: var(--ekdp-text);
}

.wt-switch-track {
  position: relative;
  display: inline-block;
  width: 26px;
  height: 14px;
  border-radius: 999px;
  background: var(--ekdp-border);
  transition: background-color 0.14s ease;
  flex-shrink: 0;
}

.wt-switch-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 10px;
  height: 10px;
  border-radius: 999px;
  background: #ffffff;
  transition: transform 0.14s ease;
}

.wt-switch.is-on .wt-switch-track {
  background: var(--ekdp-accent);
}

.wt-switch.is-on .wt-switch-thumb {
  transform: translateX(12px);
}

.wt-switch.is-on {
  color: var(--ekdp-text);
}

.wt-meta-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
  font-size: var(--ekdp-text-xs);
  color: var(--ekdp-text-muted);
}

.wt-watch-drawer {
  padding: 8px 10px;
  border-radius: var(--ekdp-radius-md);
  border: 1px solid var(--ekdp-line);
  background: var(--ekdp-bg-secondary);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.wt-watch-form {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.wt-input {
  flex: 1 1 auto;
  min-width: 0;
  height: 28px;
  padding: 0 8px;
  border: 1px solid var(--ekdp-border);
  border-radius: var(--ekdp-radius-sm);
  background: var(--ekdp-surface);
  color: var(--ekdp-text);
  font-family: var(--ekdp-font-ui);
  font-size: 12px;
}

.wt-input.wt-mono {
  font-family: var(--ekdp-font-mono);
  font-size: 11.5px;
}

.wt-input::placeholder {
  color: var(--ekdp-text-muted);
}

.wt-watch-hint {
  font-size: 11px;
  color: var(--ekdp-text-muted);
  margin: 0;
}

.wt-watch-hint.is-error {
  color: var(--ekdp-danger);
}

.wt-watch-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.wt-watch-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 5px 8px;
  border-radius: var(--ekdp-radius-sm);
  border: 1px solid var(--ekdp-line);
  background: var(--ekdp-surface);
  min-width: 0;
}

.wt-watch-item-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1 1 auto;
}

.wt-watch-item-path {
  font-family: var(--ekdp-font-mono);
  font-size: 11.5px;
  color: var(--ekdp-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wt-watch-item-sub {
  font-size: 11px;
  color: var(--ekdp-text-muted);
}

.wt-watch-item-sub.is-danger {
  color: var(--ekdp-danger);
}

.wt-watch-item-sub.is-warning {
  color: var(--ekdp-warning);
}

.wt-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.wt-content-wrap {
  width: 100%;
  max-width: 1280px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.wt-radar-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.wt-radar-safe {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border-radius: var(--ekdp-radius-md);
  border: 1px solid color-mix(in srgb, var(--ekdp-success) 34%, var(--ekdp-line));
  background: color-mix(in srgb, var(--ekdp-success) 8%, var(--ekdp-surface));
}

.wt-radar-safe-head {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.wt-status-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 600;
  white-space: nowrap;
}

.wt-status-pill--success {
  background: color-mix(in srgb, var(--ekdp-success) 16%, transparent);
  color: var(--ekdp-success);
}

.wt-status-pill--danger {
  background: color-mix(in srgb, var(--ekdp-danger) 16%, transparent);
  color: var(--ekdp-danger);
}

.wt-status-pill--warning {
  background: color-mix(in srgb, var(--ekdp-warning) 16%, transparent);
  color: var(--ekdp-warning);
}

.wt-radar-safe-text {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--ekdp-text);
}

.wt-kpi-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(92px, 1fr));
  gap: 6px;
}

.wt-kpi-card {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 7px 9px;
  border-radius: var(--ekdp-radius-sm);
  border: 1px solid var(--ekdp-line);
  background: var(--ekdp-surface);
}

.wt-kpi-label {
  font-size: 11px;
  color: var(--ekdp-text-muted);
}

.wt-kpi-val {
  font-size: 16px;
  font-weight: 600;
  color: var(--ekdp-text);
  font-variant-numeric: tabular-nums;
  line-height: 1.25;
}

.wt-kpi-val.is-danger {
  color: var(--ekdp-danger);
}

.wt-kpi-val.is-warning {
  color: var(--ekdp-warning);
}

.wt-radar-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border-radius: var(--ekdp-radius-md);
  border: 1px solid var(--ekdp-line);
  background: var(--ekdp-surface);
}

.wt-radar-box--danger {
  border-color: color-mix(in srgb, var(--ekdp-danger) 42%, var(--ekdp-line));
  border-left: 3px solid var(--ekdp-danger);
  background: color-mix(in srgb, var(--ekdp-danger) 7%, var(--ekdp-surface));
}

.wt-radar-box--warning {
  border-color: color-mix(in srgb, var(--ekdp-warning) 42%, var(--ekdp-line));
  border-left: 3px solid var(--ekdp-warning);
  background: color-mix(in srgb, var(--ekdp-warning) 7%, var(--ekdp-surface));
}

.wt-radar-box-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.wt-radar-box-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--ekdp-text);
}

.wt-radar-box--danger .wt-radar-box-title {
  color: var(--ekdp-danger);
}

.wt-radar-box--warning .wt-radar-box-title {
  color: var(--ekdp-warning);
}

.wt-radar-box-desc {
  margin: 0;
  font-size: 11.5px;
  color: var(--ekdp-text-secondary);
}

.wt-radar-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.wt-conflict-card {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 9px 10px;
  border-radius: var(--ekdp-radius-sm);
  border: 1px solid var(--ekdp-line);
  background: var(--ekdp-surface);
}

.wt-conflict-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.wt-conflict-file {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-family: var(--ekdp-font-mono);
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ekdp-danger);
  word-break: break-all;
}

.wt-shared-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ekdp-text);
}

.wt-conflict-wts {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.wt-conflict-wt-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 11.5px;
  color: var(--ekdp-text-secondary);
}

.wt-sessions-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
}

.wt-session-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  height: 24px;
  padding: 0 8px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--ekdp-accent) 32%, var(--ekdp-line));
  background: color-mix(in srgb, var(--ekdp-accent) 9%, var(--ekdp-surface));
  color: var(--ekdp-text);
  font-family: var(--ekdp-font-ui);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.12s ease, border-color 0.12s ease;
}

.wt-session-pill:hover:not(:disabled) {
  background: color-mix(in srgb, var(--ekdp-accent) 18%, var(--ekdp-surface));
  border-color: var(--ekdp-accent);
}

.wt-session-pill:disabled {
  opacity: 0.6;
  cursor: wait;
}

.wt-session-pill.is-current {
  border-color: var(--ekdp-accent);
  background: color-mix(in srgb, var(--ekdp-accent) 16%, var(--ekdp-surface));
}

.wt-session-pill-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 200px;
}

.wt-session-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: var(--ekdp-accent);
  flex-shrink: 0;
}

.wt-session-dot.is-busy {
  background: var(--ekdp-success);
}

.wt-session-dot.is-pending {
  background: var(--ekdp-warning);
}

.wt-filter-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

.wt-filter-pills {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
}

.wt-filter-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid var(--ekdp-line);
  background: var(--ekdp-bg-secondary);
  color: var(--ekdp-text-secondary);
  font-family: var(--ekdp-font-ui);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
}

.wt-filter-pill:hover {
  background: var(--ekdp-hover);
  color: var(--ekdp-text);
}

.wt-filter-pill.is-active {
  border-color: color-mix(in srgb, var(--ekdp-accent) 50%, var(--ekdp-line));
  background: color-mix(in srgb, var(--ekdp-accent) 13%, transparent);
  color: var(--ekdp-accent);
  font-weight: 600;
}

.wt-search-wrap {
  position: relative;
  display: flex;
  align-items: center;
  flex: 1 1 180px;
  max-width: 300px;
  min-width: 140px;
}

.wt-search-icon {
  position: absolute;
  left: 8px;
  color: var(--ekdp-text-muted);
  pointer-events: none;
  display: inline-flex;
}

.wt-search-input {
  width: 100%;
  padding-left: 26px;
  padding-right: 24px;
}

.wt-search-clear {
  position: absolute;
  right: 4px;
  width: 20px;
  height: 20px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--ekdp-text-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.wt-search-clear:hover {
  background: var(--ekdp-hover);
  color: var(--ekdp-text);
}

.wt-repos-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.wt-repo-group {
  border: 1px solid var(--ekdp-line);
  border-radius: var(--ekdp-radius-md);
  background: var(--ekdp-bg-secondary);
  overflow: hidden;
}

.wt-repo-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 11px;
  background: var(--ekdp-surface);
  border-bottom: 1px solid var(--ekdp-line);
  flex-wrap: wrap;
}

.wt-repo-toggle {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  border: 0;
  background: transparent;
  color: var(--ekdp-text);
  padding: 0;
  font-family: var(--ekdp-font-ui);
  cursor: pointer;
  min-width: 0;
  text-align: left;
}

.wt-repo-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--ekdp-text);
  word-break: break-word;
}

.wt-repo-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
}

.wt-repo-subpath {
  width: 100%;
  padding: 0 11px 8px;
  background: var(--ekdp-surface);
  border-bottom: 1px solid var(--ekdp-line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 11px;
  color: var(--ekdp-text-muted);
}

.wt-wt-grid {
  padding: 10px;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
}

@media (min-width: 760px) {
  .wt-wt-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.wt-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 11px;
  border-radius: var(--ekdp-radius-md);
  border: 1px solid var(--ekdp-line);
  background: var(--ekdp-surface);
  min-width: 0;
}

.wt-card.is-conflict {
  border-color: color-mix(in srgb, var(--ekdp-danger) 48%, var(--ekdp-line));
}

.wt-card.is-shared:not(.is-conflict) {
  border-color: color-mix(in srgb, var(--ekdp-warning) 48%, var(--ekdp-line));
}

.wt-card.is-missing {
  border-style: dashed;
  opacity: 0.88;
}

.wt-card-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.wt-branch-wrap {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  min-width: 0;
}

.wt-branch-name {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 13px;
  font-weight: 600;
  color: var(--ekdp-text);
  word-break: break-word;
}

.wt-head-chip {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 6px;
  border-radius: 4px;
  border: 1px solid var(--ekdp-line);
  background: var(--ekdp-bg-secondary);
  color: var(--ekdp-text-secondary);
  font-family: var(--ekdp-font-mono);
  font-size: 11px;
  flex-shrink: 0;
}

.wt-badge {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 19px;
  padding: 0 6px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 600;
  white-space: nowrap;
  background: var(--ekdp-bg-secondary);
  color: var(--ekdp-text-secondary);
  border: 1px solid var(--ekdp-line);
}

.wt-badge--accent {
  background: color-mix(in srgb, var(--ekdp-accent) 13%, transparent);
  border-color: color-mix(in srgb, var(--ekdp-accent) 30%, transparent);
  color: var(--ekdp-accent);
}

.wt-badge--success {
  background: color-mix(in srgb, var(--ekdp-success) 13%, transparent);
  border-color: color-mix(in srgb, var(--ekdp-success) 30%, transparent);
  color: var(--ekdp-success);
}

.wt-badge--warning {
  background: color-mix(in srgb, var(--ekdp-warning) 15%, transparent);
  border-color: color-mix(in srgb, var(--ekdp-warning) 34%, transparent);
  color: var(--ekdp-warning);
}

.wt-badge--danger {
  background: color-mix(in srgb, var(--ekdp-danger) 15%, transparent);
  border-color: color-mix(in srgb, var(--ekdp-danger) 36%, transparent);
  color: var(--ekdp-danger);
}

.wt-path-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 4px 7px;
  border-radius: var(--ekdp-radius-sm);
  background: var(--ekdp-bg-secondary);
  min-width: 0;
}

.wt-path-text {
  font-family: var(--ekdp-font-mono);
  font-size: 11.5px;
  color: var(--ekdp-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
  flex: 1 1 auto;
}

.wt-copy-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  height: 22px;
  padding: 0 6px;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: var(--ekdp-text-muted);
  font-family: var(--ekdp-font-ui);
  font-size: 11px;
  cursor: pointer;
  flex-shrink: 0;
}

.wt-copy-btn:hover {
  background: var(--ekdp-hover);
  color: var(--ekdp-text);
}

.wt-copy-btn.is-copied {
  color: var(--ekdp-success);
}

.wt-stats-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
}

.wt-stat-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 7px;
  border-radius: var(--ekdp-radius-sm);
  border: 1px solid var(--ekdp-line);
  background: var(--ekdp-bg-secondary);
  font-size: 11.5px;
  color: var(--ekdp-text-secondary);
  font-variant-numeric: tabular-nums;
}

.wt-stat-pill strong {
  font-weight: 600;
  color: var(--ekdp-text);
}

.wt-stat-pill.is-dirty {
  border-color: color-mix(in srgb, var(--ekdp-warning) 36%, var(--ekdp-line));
  background: color-mix(in srgb, var(--ekdp-warning) 10%, var(--ekdp-surface));
}

.wt-stat-pill.is-dirty strong {
  color: var(--ekdp-warning);
}

.wt-stat-pill.is-staged {
  border-color: color-mix(in srgb, var(--ekdp-success) 34%, var(--ekdp-line));
  background: color-mix(in srgb, var(--ekdp-success) 10%, var(--ekdp-surface));
}

.wt-stat-pill.is-staged strong {
  color: var(--ekdp-success);
}

.wt-stat-pill.is-unstaged {
  border-color: color-mix(in srgb, var(--ekdp-warning) 34%, var(--ekdp-line));
  background: color-mix(in srgb, var(--ekdp-warning) 10%, var(--ekdp-surface));
}

.wt-stat-pill.is-unstaged strong {
  color: var(--ekdp-warning);
}

.wt-stat-pill.is-untracked {
  border-color: color-mix(in srgb, var(--ekdp-accent) 32%, var(--ekdp-line));
  background: color-mix(in srgb, var(--ekdp-accent) 9%, var(--ekdp-surface));
}

.wt-stat-pill.is-untracked strong {
  color: var(--ekdp-accent);
}

.wt-card-sessions {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.wt-sub-label {
  font-size: 11px;
  color: var(--ekdp-text-muted);
}

.wt-files-box {
  border-top: 1px solid var(--ekdp-line);
  padding-top: 7px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.wt-expand-btn {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 4px 6px;
  border: 0;
  border-radius: var(--ekdp-radius-sm);
  background: transparent;
  color: var(--ekdp-text-secondary);
  font-family: var(--ekdp-font-ui);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
}

.wt-expand-btn:hover {
  background: var(--ekdp-hover);
  color: var(--ekdp-text);
}

.wt-expand-left {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.wt-file-list {
  display: flex;
  flex-direction: column;
  gap: 3px;
  max-height: 240px;
  overflow-y: auto;
  padding: 2px 0;
}

.wt-file-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 6px;
  padding: 4px 7px;
  border-radius: 5px;
  background: var(--ekdp-bg-secondary);
  font-family: var(--ekdp-font-mono);
  font-size: 11.5px;
  color: var(--ekdp-text);
  word-break: break-all;
}

.wt-file-row.is-conflict {
  background: color-mix(in srgb, var(--ekdp-danger) 12%, var(--ekdp-surface));
  border: 1px solid color-mix(in srgb, var(--ekdp-danger) 38%, transparent);
  color: var(--ekdp-danger);
}

.wt-file-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1 1 auto;
}

.wt-file-peer {
  font-family: var(--ekdp-font-ui);
  font-size: 10.5px;
  color: var(--ekdp-text-secondary);
}

.wt-truncated-note {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: var(--ekdp-radius-sm);
  border: 1px solid color-mix(in srgb, var(--ekdp-warning) 36%, var(--ekdp-line));
  background: color-mix(in srgb, var(--ekdp-warning) 10%, var(--ekdp-surface));
  color: var(--ekdp-warning);
  font-size: 11.5px;
}

.wt-banner {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-radius: var(--ekdp-radius-sm);
  border: 1px solid var(--ekdp-line);
  background: var(--ekdp-bg-secondary);
  font-size: 12px;
}

.wt-banner.is-danger {
  border-color: color-mix(in srgb, var(--ekdp-danger) 40%, var(--ekdp-line));
  background: color-mix(in srgb, var(--ekdp-danger) 9%, var(--ekdp-bg-secondary));
  color: var(--ekdp-danger);
}

.wt-banner.is-warning {
  border-color: color-mix(in srgb, var(--ekdp-warning) 40%, var(--ekdp-line));
  background: color-mix(in srgb, var(--ekdp-warning) 9%, var(--ekdp-bg-secondary));
  color: var(--ekdp-warning);
}

.wt-banner-body {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  flex: 1 1 auto;
}

.wt-fallback-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px;
  border: 1px solid var(--ekdp-border);
  border-radius: var(--ekdp-radius-md);
  background: var(--ekdp-bg-secondary);
}

.wt-fallback-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  font-weight: 500;
}

.wt-fallback-textarea {
  width: 100%;
  min-height: 92px;
  max-height: 180px;
  padding: 8px;
  border: 1px solid var(--ekdp-border);
  border-radius: var(--ekdp-radius-sm);
  background: var(--ekdp-surface);
  color: var(--ekdp-text);
  font-family: var(--ekdp-font-mono);
  font-size: 11px;
  resize: vertical;
}

.wt-state-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 8px;
  padding: 28px 16px;
  border: 1px dashed var(--ekdp-line);
  border-radius: var(--ekdp-radius-md);
  background: var(--ekdp-bg-secondary);
}

.wt-state-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  border-radius: 999px;
  background: var(--ekdp-surface);
  border: 1px solid var(--ekdp-line);
  color: var(--ekdp-text-secondary);
}

.wt-state-icon.is-danger {
  color: var(--ekdp-danger);
  border-color: color-mix(in srgb, var(--ekdp-danger) 36%, var(--ekdp-line));
}

.wt-state-title {
  margin: 0;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ekdp-text);
}

.wt-state-desc {
  margin: 0;
  font-size: 12px;
  color: var(--ekdp-text-secondary);
  max-width: 380px;
}

.wt-empty-form {
  width: 100%;
  max-width: 420px;
  margin-top: 4px;
}

.wt-toast {
  position: absolute;
  left: 12px;
  right: 12px;
  bottom: 12px;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-radius: var(--ekdp-radius-sm);
  border: 1px solid var(--ekdp-border);
  background: var(--ekdp-surface-elevated);
  color: var(--ekdp-text);
  font-size: 12px;
}

.wt-toast.is-success {
  border-color: color-mix(in srgb, var(--ekdp-success) 44%, var(--ekdp-line));
  color: var(--ekdp-success);
}

.wt-toast.is-danger {
  border-color: color-mix(in srgb, var(--ekdp-danger) 44%, var(--ekdp-line));
  color: var(--ekdp-danger);
}

.wt-spin {
  animation: wt-rotate 0.9s linear infinite;
}

@keyframes wt-rotate {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

@media (prefers-reduced-motion: reduce) {
  .wt-spin {
    animation: none;
  }
  .wt-btn,
  .wt-switch-track,
  .wt-switch-thumb,
  .wt-session-pill {
    transition: none;
  }
}
`;

function el(doc, tag, props, children) {
  const node = doc.createElement(tag);
  if (props && typeof props === "object") {
    for (const [key, val] of Object.entries(props)) {
      if (val === undefined || val === null || val === false) continue;
      if (key === "className") {
        node.className = String(val);
      } else if (key === "text") {
        node.textContent = String(val);
      } else if (key === "value") {
        node.value = String(val);
      } else if (key === "disabled") {
        node.disabled = Boolean(val);
      } else if (key === "checked") {
        node.checked = Boolean(val);
      } else if (key === "readOnly") {
        node.readOnly = Boolean(val);
      } else if (key.startsWith("on") && typeof val === "function") {
        node.addEventListener(key.slice(2).toLowerCase(), val);
      } else if (val === true) {
        node.setAttribute(key, "");
      } else {
        node.setAttribute(key, String(val));
      }
    }
  }
  if (Array.isArray(children)) {
    for (const child of children) {
      if (child === undefined || child === null || child === false) continue;
      if (typeof child === "string" || typeof child === "number") {
        node.appendChild(doc.createTextNode(String(child)));
      } else {
        node.appendChild(child);
      }
    }
  }
  return node;
}

function createIcon(doc, name, size = 14, extraClass = "") {
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = doc.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  if (extraClass) {
    svg.setAttribute("class", extraClass);
  }
  const paths = ICONS[name] || [];
  for (const d of paths) {
    const pathEl = doc.createElementNS(svgNS, "path");
    pathEl.setAttribute("d", d);
    svg.appendChild(pathEl);
  }
  return svg;
}

function applySandboxTheme(doc, theme) {
  if (!theme || typeof theme !== "object") return;
  const scheme = theme.scheme === "light" ? "light" : "dark";
  const docEl = doc.documentElement;
  if (!docEl) return;
  if (docEl.dataset) docEl.dataset.colorScheme = scheme;
  if (docEl.style) {
    docEl.style.colorScheme = scheme;
    const tokens = theme.tokens && typeof theme.tokens === "object" ? theme.tokens : {};
    for (const [key, val] of Object.entries(tokens)) {
      if (key.startsWith("--") && val !== undefined && val !== null) {
        docEl.style.setProperty(key, String(val));
      }
    }
    for (const [ekdpVar, colorVar] of TOKEN_TO_EKDP) {
      if (tokens[ekdpVar]) {
        docEl.style.setProperty(ekdpVar, String(tokens[ekdpVar]));
      } else if (tokens[colorVar]) {
        docEl.style.setProperty(ekdpVar, String(tokens[colorVar]));
      }
    }
  }
}

function errorMessage(err) {
  if (!err) return "未知错误";
  if (typeof err === "string") return err;
  if (typeof err.message === "string" && err.message.trim()) return err.message.trim();
  return String(err);
}

function isCoreDisconnectedError(err) {
  const code = String(err?.code || "").toUpperCase();
  const status = Number(err?.status || 0);
  if (code === "PLUGIN_CORE_UNAVAILABLE" || code === "PLUGIN_SANDBOX_DISPOSED") return true;
  if (status === 503) return true;
  const msg = errorMessage(err).toLowerCase();
  return msg.includes("核心服务尚未就绪") || msg.includes("econnrefused") || msg.includes("failed to fetch");
}

function normalizePathKey(raw) {
  let p = String(raw || "").trim();
  if (!p) return "";
  p = p.replace(/\\/g, "/");
  while (p.length > 1 && p.endsWith("/") && !/^[A-Za-z]:\/$/.test(p)) {
    p = p.slice(0, -1);
  }
  return p;
}

function isAbsolutePath(raw) {
  const p = String(raw || "").trim();
  if (!p || p.length > 2000 || p.includes("\0")) return false;
  return p.startsWith("/") || /^[A-Za-z]:[\\/]/.test(p) || /^\\\\[^\\]+\\[^\\]+/.test(p);
}

function pathBasename(raw) {
  const norm = normalizePathKey(raw);
  if (!norm || norm === "/") return norm || "仓库";
  const parts = norm.split("/").filter(Boolean);
  return parts[parts.length - 1] || norm;
}

function deriveRepoName(repoCommonDir, mainPath) {
  if (mainPath) {
    const base = pathBasename(mainPath);
    if (base && base !== ".git") return base;
  }
  const common = normalizePathKey(repoCommonDir);
  if (!common) return "未命名仓库";
  if (common.endsWith("/.git")) {
    const parent = common.slice(0, -5);
    return pathBasename(parent) || "未命名仓库";
  }
  const base = pathBasename(common);
  return base.endsWith(".git") && base.length > 4 ? base.slice(0, -4) : base;
}

function shortHead(head) {
  const clean = String(head || "").trim();
  if (!clean) return "";
  return clean.slice(0, 7);
}

function formatClockTime(ts) {
  if (!ts) return "--:--:--";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "--:--:--";
  const pad = n => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function formatIsoLocal(ts) {
  const d = new Date(ts || Date.now());
  if (Number.isNaN(d.getTime())) return "";
  const pad = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function extractSessionCwd(sessionObj) {
  if (!sessionObj || typeof sessionObj !== "object") return "";
  const candidates = [
    sessionObj.cwd,
    sessionObj.workspace_root,
    sessionObj.workspaceRoot,
  ];
  for (const c of candidates) {
    if (typeof c === "string" && c.trim()) return c.trim();
  }
  return "";
}

function sessionDisplayTitle(sessionObj) {
  if (!sessionObj) return "未命名会话";
  const title = typeof sessionObj.title === "string" ? sessionObj.title.trim() : "";
  if (title) return title;
  const id = typeof sessionObj.id === "string" ? sessionObj.id.trim() : "";
  return id ? `会话 ${id.slice(0, 8)}` : "未命名会话";
}

function sortSessionsForScan(sessions, activeSessionId) {
  return [...sessions].sort((a, b) => {
    const aActive = a.id === activeSessionId ? 1 : 0;
    const bActive = b.id === activeSessionId ? 1 : 0;
    if (aActive !== bActive) return bActive - aActive;

    const aBusy = (a.busy || a.main_turn_active || a.pending_interaction) ? 1 : 0;
    const bBusy = (b.busy || b.main_turn_active || b.pending_interaction) ? 1 : 0;
    if (aBusy !== bBusy) return bBusy - aBusy;

    const aTime = Date.parse(a.updated_at || "") || 0;
    const bTime = Date.parse(b.updated_at || "") || 0;
    if (aTime !== bTime) return bTime - aTime;

    return String(a.id || "").localeCompare(String(b.id || ""));
  });
}

async function runWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const count = Math.max(1, Math.min(limit, items.length));
  const runners = [];
  for (let i = 0; i < count; i += 1) {
    runners.push((async () => {
      while (cursor < items.length) {
        const idx = cursor;
        cursor += 1;
        results[idx] = await worker(items[idx], idx);
      }
    })());
  }
  await Promise.all(runners);
  return results;
}

function formatWorktreeBranch(wt) {
  if (wt.branch && wt.branch !== "HEAD") return wt.branch;
  if (wt.detached || wt.branch === "HEAD") return "detached HEAD";
  if (wt.bare) return "bare";
  return "HEAD";
}

function aggregateWorkspaceData({
  allSessions,
  scannedSessions,
  sessionById,
  activeSessionId,
  conflictsResp,
  worktreeResults,
  watchedPaths,
  truncatedSessionScan,
  skippedInvalidSessions = 0,
}) {
  const conflictWorktrees = Array.isArray(conflictsResp?.worktrees) ? conflictsResp.worktrees : [];
  const rawShared = Array.isArray(conflictsResp?.sharedWorktrees) ? conflictsResp.sharedWorktrees : [];
  const rawFileConflicts = Array.isArray(conflictsResp?.fileConflicts) ? conflictsResp.fileConflicts : [];
  const conflictsTruncated = conflictsResp?.truncated === true;
  let worktreesRespTruncated = false;

  const wtSessionsByKey = new Map();
  const wtConflictSummaryByKey = new Map();
  const wtKeyToCommonDir = new Map();

  for (const item of conflictWorktrees) {
    if (!item || typeof item !== "object") continue;
    const wtKey = normalizePathKey(item.worktree);
    if (!wtKey) continue;
    const commonKey = normalizePathKey(item.repoCommonDir) || wtKey;
    wtKeyToCommonDir.set(wtKey, commonKey);
    wtConflictSummaryByKey.set(wtKey, item);
    const refs = Array.isArray(item.sessions) ? item.sessions : [];
    const enrichedRefs = refs.map(ref => {
      const full = sessionById.get(ref.id);
      return {
        id: String(ref.id || ""),
        title: String(ref.title || full?.title || "").trim(),
        cwd: String(ref.cwd || full?.cwd || ""),
        worktree: String(ref.worktree || item.worktree || ""),
        branch: String(ref.branch || item.branch || ""),
        busy: Boolean(full?.busy || full?.main_turn_active),
        pendingInteraction: Boolean(full?.pending_interaction),
        isCurrent: Boolean(activeSessionId && ref.id === activeSessionId),
      };
    });
    wtSessionsByKey.set(wtKey, enrichedRefs);
  }

  const sharedSet = new Set();
  for (const item of rawShared) {
    const wtKey = normalizePathKey(item?.worktree);
    if (wtKey) sharedSet.add(wtKey);
  }

  const repoMap = new Map();
  const wtPathToRepoKey = new Map();
  const watchedStatusMap = new Map();
  const pathErrors = [];

  function ensureRepoGroup(repoKey, init) {
    let group = repoMap.get(repoKey);
    if (!group) {
      group = {
        repoKey,
        repoCommonDir: init.repoCommonDir || "",
        mainPath: init.mainPath || "",
        repoName: deriveRepoName(init.repoCommonDir, init.mainPath),
        fromSessions: Boolean(init.fromSessions),
        fromWatched: Boolean(init.fromWatched),
        matchedWatchedPaths: [],
        worktreeMap: new Map(),
        fileConflicts: [],
        sharedWorktrees: [],
      };
      repoMap.set(repoKey, group);
    } else {
      if (init.repoCommonDir && !group.repoCommonDir) group.repoCommonDir = init.repoCommonDir;
      if (init.mainPath && !group.mainPath) group.mainPath = init.mainPath;
      if (init.fromSessions) group.fromSessions = true;
      if (init.fromWatched) group.fromWatched = true;
      group.repoName = deriveRepoName(group.repoCommonDir, group.mainPath);
    }
    return group;
  }

  function mergeWorktreeIntoRepo(group, wtRaw, isMain) {
    const wtPath = String(wtRaw.path || wtRaw.worktree || "").trim();
    const wtKey = normalizePathKey(wtPath);
    if (!wtKey) return;
    wtPathToRepoKey.set(wtKey, group.repoKey);

    const existing = group.worktreeMap.get(wtKey);
    const sessions = wtSessionsByKey.get(wtKey) || [];
    const modifiedFiles = Array.isArray(wtRaw.modifiedFiles) ? wtRaw.modifiedFiles : [];
    const merged = {
      path: wtPath,
      pathKey: wtKey,
      head: String(wtRaw.head || existing?.head || ""),
      branch: String(wtRaw.branch || existing?.branch || ""),
      detached: Boolean(wtRaw.detached || wtRaw.branch === "HEAD" || existing?.detached),
      bare: Boolean(wtRaw.bare || existing?.bare),
      locked: Boolean(wtRaw.locked || existing?.locked),
      prunable: Boolean(wtRaw.prunable || existing?.prunable),
      missing: Boolean(wtRaw.missing || existing?.missing),
      dirtyCount: Number.isFinite(Number(wtRaw.dirtyCount)) ? Number(wtRaw.dirtyCount) : (existing?.dirtyCount || 0),
      stagedCount: Number.isFinite(Number(wtRaw.stagedCount)) ? Number(wtRaw.stagedCount) : (existing?.stagedCount || 0),
      unstagedCount: Number.isFinite(Number(wtRaw.unstagedCount)) ? Number(wtRaw.unstagedCount) : (existing?.unstagedCount || 0),
      untrackedCount: Number.isFinite(Number(wtRaw.untrackedCount)) ? Number(wtRaw.untrackedCount) : (existing?.untrackedCount || 0),
      modifiedFiles: modifiedFiles.length > 0 || !existing ? modifiedFiles : existing.modifiedFiles,
      truncated: Boolean(wtRaw.truncated || existing?.truncated),
      isMain: Boolean(isMain || existing?.isMain),
      sessions,
      isShared: sharedSet.has(wtKey) || sessions.length >= 2,
      conflictMap: new Map(),
    };
    if (merged.branch === "HEAD" && !merged.bare) {
      merged.detached = true;
      merged.branch = "";
    }
    group.worktreeMap.set(wtKey, merged);
  }

  for (const res of worktreeResults) {
    if (!res) continue;
    const watchedKey = res.watchedPath ? normalizePathKey(res.watchedPath) : "";
    if (!res.ok) {
      pathErrors.push({
        path: res.queryPath,
        source: res.source,
        watchedPath: res.watchedPath || "",
        code: res.errorCode || "",
        message: res.errorMessage || "查询工作树失败",
      });
      if (watchedKey) {
        watchedStatusMap.set(watchedKey, {
          path: res.watchedPath,
          status: "error",
          detail: res.errorMessage || "查询失败",
        });
      }
      continue;
    }

    const data = res.data || {};
    if (data.truncated === true) {
      worktreesRespTruncated = true;
    }
    if (!data.isGitRepo) {
      if (watchedKey) {
        watchedStatusMap.set(watchedKey, data.truncated === true
          ? {
              path: res.watchedPath,
              status: "error",
              detail: "Git 探测受限或超时，无法确认仓库状态",
            }
          : {
              path: res.watchedPath,
              status: "non-git",
              detail: "该目录不是 Git 仓库",
            });
      }
      continue;
    }

    const wts = Array.isArray(data.worktrees) ? data.worktrees : [];
    const mainWtPath = String(wts[0]?.path || data.repoRoot || res.queryPath || "").trim();
    const mainWtKey = normalizePathKey(mainWtPath);

    let resolvedCommonDir = normalizePathKey(res.repoCommonDir || "");
    let matchedRepoKey = "";

    for (const wt of wts) {
      const k = normalizePathKey(wt?.path);
      if (!k) continue;
      if (!resolvedCommonDir && wtKeyToCommonDir.has(k)) {
        resolvedCommonDir = wtKeyToCommonDir.get(k);
      }
      if (!matchedRepoKey && wtPathToRepoKey.has(k)) {
        matchedRepoKey = wtPathToRepoKey.get(k);
      }
    }
    if (!matchedRepoKey && resolvedCommonDir && repoMap.has(resolvedCommonDir)) {
      matchedRepoKey = resolvedCommonDir;
    }
    if (!matchedRepoKey && mainWtKey && repoMap.has(mainWtKey)) {
      matchedRepoKey = mainWtKey;
    }

    const repoKey = matchedRepoKey || resolvedCommonDir || mainWtKey || normalizePathKey(res.queryPath);
    const group = ensureRepoGroup(repoKey, {
      repoCommonDir: resolvedCommonDir || res.repoCommonDir || "",
      mainPath: mainWtPath,
      fromSessions: res.source === "sessions",
      fromWatched: res.source === "watched",
    });

    if (res.watchedPath && !group.matchedWatchedPaths.includes(res.watchedPath)) {
      group.matchedWatchedPaths.push(res.watchedPath);
    }

    wts.forEach((wt, idx) => {
      mergeWorktreeIntoRepo(group, wt, idx === 0);
    });

    if (watchedKey) {
      watchedStatusMap.set(watchedKey, {
        path: res.watchedPath,
        status: "ok",
        repoName: group.repoName,
        detail: `已关联仓库「${group.repoName}」（${wts.length} 个 worktree）`,
      });
    }
  }

  // Fallback: ensure any worktree from workspace.conflicts is preserved even if workspace.worktrees failed for its repo.
  for (const item of conflictWorktrees) {
    if (!item || typeof item !== "object") continue;
    const wtKey = normalizePathKey(item.worktree);
    if (!wtKey) continue;
    const commonKey = normalizePathKey(item.repoCommonDir) || wtKey;
    const existingRepoKey = wtPathToRepoKey.get(wtKey) || (repoMap.has(commonKey) ? commonKey : commonKey);
    const group = ensureRepoGroup(existingRepoKey, {
      repoCommonDir: item.repoCommonDir || commonKey,
      mainPath: item.worktree,
      fromSessions: true,
    });
    if (!group.worktreeMap.has(wtKey)) {
      mergeWorktreeIntoRepo(group, {
        path: item.worktree,
        branch: item.branch === "HEAD" ? "" : item.branch,
        detached: item.branch === "HEAD",
        dirtyCount: item.dirtyCount || 0,
        stagedCount: 0,
        unstagedCount: 0,
        untrackedCount: 0,
        modifiedFiles: Array.isArray(item.modifiedFiles) ? item.modifiedFiles : [],
        truncated: item.truncated === true,
      }, false);
    }
  }

  // Mark watched paths that already matched an active-session repo without needing a duplicate query.
  for (const wp of watchedPaths) {
    const wpKey = normalizePathKey(wp);
    if (!wpKey || watchedStatusMap.has(wpKey)) continue;
    const matchedRepoKey = wtPathToRepoKey.get(wpKey);
    if (matchedRepoKey && repoMap.has(matchedRepoKey)) {
      const grp = repoMap.get(matchedRepoKey);
      grp.fromWatched = true;
      if (!grp.matchedWatchedPaths.includes(wp)) {
        grp.matchedWatchedPaths.push(wp);
      }
      watchedStatusMap.set(wpKey, {
        path: wp,
        status: "ok",
        repoName: grp.repoName,
        detail: `已关联仓库「${grp.repoName}」`,
      });
    }
  }

  // Build quick lookup from worktree pathKey -> worktree object + repo group.
  const wtDetailByKey = new Map();
  const repoByCommonDir = new Map();
  for (const group of repoMap.values()) {
    if (group.repoCommonDir) {
      repoByCommonDir.set(normalizePathKey(group.repoCommonDir), group);
    }
    repoByCommonDir.set(group.repoKey, group);
    for (const wt of group.worktreeMap.values()) {
      wtDetailByKey.set(wt.pathKey, { wt, group });
    }
  }

  // Enrich high-risk file conflicts and annotate affected worktrees.
  const enrichedFileConflicts = rawFileConflicts.map(fc => {
    const commonKey = normalizePathKey(fc.repoCommonDir);
    const group = repoByCommonDir.get(commonKey) || null;
    const repoName = group ? group.repoName : deriveRepoName(fc.repoCommonDir, "");
    const wtPaths = Array.isArray(fc.worktrees) ? fc.worktrees : [];

    const worktreeItems = wtPaths.map(p => {
      const k = normalizePathKey(p);
      const hit = wtDetailByKey.get(k);
      const summary = wtConflictSummaryByKey.get(k);
      const branch = hit
        ? formatWorktreeBranch(hit.wt)
        : (summary?.branch && summary.branch !== "HEAD" ? summary.branch : "HEAD");
      return {
        path: p,
        pathKey: k,
        branch,
        head: hit?.wt?.head || "",
        sessions: wtSessionsByKey.get(k) || [],
      };
    });

    const dedupSessions = [];
    const seenIds = new Set();
    const rawRefs = Array.isArray(fc.sessions) ? fc.sessions : [];
    for (const ref of rawRefs) {
      const sid = String(ref?.id || "");
      if (!sid || seenIds.has(sid)) continue;
      seenIds.add(sid);
      const full = sessionById.get(sid);
      dedupSessions.push({
        id: sid,
        title: String(ref.title || full?.title || "").trim(),
        cwd: String(ref.cwd || full?.cwd || ""),
        worktree: String(ref.worktree || ""),
        branch: String(ref.branch || ""),
        busy: Boolean(full?.busy || full?.main_turn_active),
        pendingInteraction: Boolean(full?.pending_interaction),
        isCurrent: Boolean(activeSessionId && sid === activeSessionId),
      });
    }

    const enriched = {
      repoCommonDir: String(fc.repoCommonDir || ""),
      repoKey: group?.repoKey || commonKey,
      repoName,
      file: String(fc.file || ""),
      worktrees: worktreeItems,
      sessions: dedupSessions,
    };

    if (group) {
      group.fileConflicts.push(enriched);
    }
    for (const wItem of worktreeItems) {
      const hit = wtDetailByKey.get(wItem.pathKey);
      if (hit && enriched.file) {
        hit.wt.conflictMap.set(enriched.file, enriched);
      }
    }
    return enriched;
  });

  // Enrich shared worktrees with dirty counts & branch details.
  const enrichedSharedWorktrees = rawShared.map(sw => {
    const wtKey = normalizePathKey(sw.worktree);
    const commonKey = normalizePathKey(sw.repoCommonDir);
    const hit = wtDetailByKey.get(wtKey);
    const summary = wtConflictSummaryByKey.get(wtKey);
    const group = hit?.group || repoByCommonDir.get(commonKey) || null;
    const repoName = group ? group.repoName : deriveRepoName(sw.repoCommonDir, sw.worktree);
    const rawRefs = Array.isArray(sw.sessions) ? sw.sessions : [];
    const sessions = rawRefs.map(ref => {
      const sid = String(ref?.id || "");
      const full = sessionById.get(sid);
      return {
        id: sid,
        title: String(ref.title || full?.title || "").trim(),
        cwd: String(ref.cwd || full?.cwd || ""),
        worktree: String(ref.worktree || sw.worktree || ""),
        branch: String(ref.branch || sw.branch || ""),
        busy: Boolean(full?.busy || full?.main_turn_active),
        pendingInteraction: Boolean(full?.pending_interaction),
        isCurrent: Boolean(activeSessionId && sid === activeSessionId),
      };
    });

    const dirtyCount = hit
      ? hit.wt.dirtyCount
      : (Number.isFinite(Number(summary?.dirtyCount)) ? Number(summary.dirtyCount) : 0);
    const branch = hit
      ? formatWorktreeBranch(hit.wt)
      : (sw.branch && sw.branch !== "HEAD" ? sw.branch : "detached HEAD");

    const enriched = {
      repoCommonDir: String(sw.repoCommonDir || ""),
      repoKey: group?.repoKey || commonKey,
      repoName,
      worktree: String(sw.worktree || ""),
      worktreeKey: wtKey,
      branch,
      dirtyCount,
      stagedCount: hit?.wt?.stagedCount || 0,
      unstagedCount: hit?.wt?.unstagedCount || 0,
      untrackedCount: hit?.wt?.untrackedCount || 0,
      sessions,
    };

    if (group) {
      group.sharedWorktrees.push(enriched);
    }
    return enriched;
  });

  // Finalize repo groups sorted by urgency.
  const repos = [];
  for (const group of repoMap.values()) {
    const worktrees = Array.from(group.worktreeMap.values()).sort((a, b) => {
      const aConf = a.conflictMap.size > 0 ? 1 : 0;
      const bConf = b.conflictMap.size > 0 ? 1 : 0;
      if (aConf !== bConf) return bConf - aConf;
      const aShared = a.isShared ? 1 : 0;
      const bShared = b.isShared ? 1 : 0;
      if (aShared !== bShared) return bShared - aShared;
      if (a.sessions.length !== b.sessions.length) return b.sessions.length - a.sessions.length;
      if (a.isMain !== b.isMain) return a.isMain ? -1 : 1;
      if (a.dirtyCount !== b.dirtyCount) return b.dirtyCount - a.dirtyCount;
      return a.path.localeCompare(b.path);
    });

    const totalDirtyFiles = worktrees.reduce((sum, wt) => sum + wt.dirtyCount, 0);
    const dirtyWorktreeCount = worktrees.filter(wt => wt.dirtyCount > 0).length;
    const sessionIds = new Set();
    for (const wt of worktrees) {
      for (const s of wt.sessions) {
        if (s.id) sessionIds.add(s.id);
      }
    }

    repos.push({
      repoKey: group.repoKey,
      repoCommonDir: group.repoCommonDir,
      mainPath: group.mainPath || worktrees[0]?.path || "",
      repoName: group.repoName,
      source: group.fromSessions && group.fromWatched
        ? "both"
        : (group.fromSessions ? "sessions" : "watched"),
      matchedWatchedPaths: group.matchedWatchedPaths,
      worktrees,
      fileConflicts: group.fileConflicts,
      sharedWorktrees: group.sharedWorktrees,
      totalDirtyFiles,
      dirtyWorktreeCount,
      activeSessionCount: sessionIds.size,
    });
  }

  repos.sort((a, b) => {
    if (a.fileConflicts.length !== b.fileConflicts.length) {
      return b.fileConflicts.length - a.fileConflicts.length;
    }
    if (a.sharedWorktrees.length !== b.sharedWorktrees.length) {
      return b.sharedWorktrees.length - a.sharedWorktrees.length;
    }
    if (a.activeSessionCount !== b.activeSessionCount) {
      return b.activeSessionCount - a.activeSessionCount;
    }
    if (a.totalDirtyFiles !== b.totalDirtyFiles) {
      return b.totalDirtyFiles - a.totalDirtyFiles;
    }
    return a.repoName.localeCompare(b.repoName);
  });

  const gitSessionIds = new Set();
  for (const refs of wtSessionsByKey.values()) {
    for (const s of refs) {
      if (s.id) gitSessionIds.add(s.id);
    }
  }

  const totalWorktrees = repos.reduce((sum, r) => sum + r.worktrees.length, 0);
  const dirtyWorktreeCount = repos.reduce((sum, r) => sum + r.dirtyWorktreeCount, 0);
  const nonGitSessionCount = Math.max(0, scannedSessions.length - gitSessionIds.size);

  return {
    repos,
    fileConflicts: enrichedFileConflicts,
    sharedWorktrees: enrichedSharedWorktrees,
    watchedStatuses: watchedPaths.map(wp => watchedStatusMap.get(normalizePathKey(wp)) || {
      path: wp,
      status: "pending",
      detail: "等待巡检",
    }),
    pathErrors,
    stats: {
      repoCount: repos.length,
      worktreeCount: totalWorktrees,
      totalSessionCount: allSessions.length,
      scannedSessionCount: scannedSessions.length,
      gitSessionCount: gitSessionIds.size,
      nonGitSessionCount,
      skippedInvalidSessions,
      dirtyWorktreeCount,
      fileConflictCount: enrichedFileConflicts.length,
      sharedWorktreeCount: enrichedSharedWorktrees.length,
      truncatedSessionScan: Boolean(truncatedSessionScan) || skippedInvalidSessions > 0,
      truncatedConflictScan: Boolean(conflictsTruncated),
      truncatedWorktreeScan: Boolean(worktreesRespTruncated),
    },
  };
}

function hasAnyWorktreeTruncation(snapshot) {
  for (const repo of Array.isArray(snapshot?.repos) ? snapshot.repos : []) {
    for (const wt of Array.isArray(repo?.worktrees) ? repo.worktrees : []) {
      if (wt?.truncated === true) return true;
      const dirty = Number(wt?.dirtyCount) || 0;
      const files = Array.isArray(wt?.modifiedFiles) ? wt.modifiedFiles.length : 0;
      if (dirty > 0 && dirty > files) return true;
      if (wt?.dirtyTruncated === true) return true;
    }
  }
  return false;
}

export function isCoverageLimited(snapshot) {
  const stats = snapshot?.stats || {};
  if (snapshot?.conflictsError) return true;
  if (snapshot?.coreError) return true;
  if (Array.isArray(snapshot?.pathErrors) && snapshot.pathErrors.length > 0) return true;
  if (stats.truncatedSessionScan === true) return true;
  if (stats.truncatedConflictScan === true) return true;
  if (stats.truncatedWorktreeScan === true) return true;
  if (Number(stats.skippedInvalidSessions) > 0) return true;
  // Sessions exist but none could be scanned for conflicts: absence of
  // findings is not evidence of safety.
  if (
    Number(stats.totalSessionCount) > 0
    && Number(stats.scannedSessionCount) === 0
    && Number(stats.nonGitSessionCount) === 0
  ) return true;
  if (stats.scannedSessionCount > 0 && stats.scannedSessionCount < stats.totalSessionCount) return true;
  if (hasAnyWorktreeTruncation(snapshot)) return true;
  return false;
}

export function buildMarkdownReport(snapshot) {
  const lines = [];
  const stats = snapshot.stats || {};
  const fileConflicts = snapshot.fileConflicts || [];
  const sharedWorktrees = snapshot.sharedWorktrees || [];
  const repos = snapshot.repos || [];
  const pathErrors = snapshot.pathErrors || [];
  const coverageLimited = isCoverageLimited(snapshot);

  const statusText = fileConflicts.length > 0
    ? `高危：发现 ${fileConflicts.length} 处跨会话同文件冲突`
    : (sharedWorktrees.length > 0
      ? `提醒：发现 ${sharedWorktrees.length} 个多会话共用 Worktree`
      : (coverageLimited
        ? "受限：部分巡检失败或改动数超限，无法确认无冲突"
        : "安全：当前跨会话工作树无文件重叠冲突"));

  lines.push("# Git Worktree 管家与跨会话冲突只读检查报告");
  lines.push("");
  if (coverageLimited) {
    lines.push("> **检查受限（部分失败或改动数超限，无法确认无冲突）**：本次巡检存在失败、跳过或截断的检查项，");
    lines.push("> 文件冲突雷达覆盖不完整，即便下方显示「安全」字样也不能视为完整结论，请人工复核后参考。");
    lines.push("");
  }
  lines.push(`- 巡检时间：${formatIsoLocal(snapshot.lastRefreshedAt || Date.now())}`);
  lines.push(`- 总体状态：${statusText}`);
  lines.push(`- 巡检模式：严格只读（零 Git 写操作）`);
  lines.push("");

  lines.push("## 1. 概览统计");
  lines.push("");
  lines.push("| 指标 | 数值 |");
  lines.push("| --- | ---: |");
  lines.push(`| 已纳管 Git 仓库 | ${stats.repoCount || 0} |`);
  lines.push(`| Worktree 总数 | ${stats.worktreeCount || 0} |`);
  lines.push(`| 含未提交改动 Worktree | ${stats.dirtyWorktreeCount || 0} |`);
  lines.push(`| 关联 Git 活跃会话 | ${stats.gitSessionCount || 0} |`);
  if (Number(stats.skippedInvalidSessions) > 0) {
    lines.push(`| 无效工作目录会话（已跳过） | ${stats.skippedInvalidSessions} |`);
  }
  lines.push(`| 跨会话同文件冲突（高危） | ${stats.fileConflictCount || 0} |`);
  lines.push(`| 多会话共用 Worktree（提醒） | ${stats.sharedWorktreeCount || 0} |`);
  lines.push("");

  lines.push("## 2. 跨会话冲突预警雷达");
  lines.push("");
  if (coverageLimited) {
    lines.push("**检查受限（部分失败或改动数超限，无法确认无冲突）**：以下雷达结论基于不完整的巡检结果；");
    if (Number(stats.skippedInvalidSessions) > 0) {
      lines.push(`本次有 ${stats.skippedInvalidSessions} 个会话因工作目录无效被跳过，未参与冲突比对；`);
    }
    lines.push("失败 / 跳过 / 截断的明细见「单路径巡检异常」与各 Worktree 条目，请人工复核。");
    lines.push("");
  }
  if (fileConflicts.length === 0 && sharedWorktrees.length === 0) {
    if (coverageLimited) {
      lines.push("基于已完成的巡检未发现文件重叠冲突，但存在未覆盖项，不能确认全部工作树无冲突。");
    } else {
      lines.push("当前跨会话工作树无文件重叠冲突，亦无多会话共用同一 Worktree 的情况。");
    }
    lines.push("");
  } else {
    if (fileConflicts.length > 0) {
      lines.push(`### 高危 · 跨会话同文件改动冲突（${fileConflicts.length} 处）`);
      lines.push("");
      fileConflicts.forEach((fc, idx) => {
        const safeFile = fc.file.replace(/`/g, "'");
        lines.push(`${idx + 1}. \`${safeFile}\`（仓库：${fc.repoName}）`);
        for (const wt of fc.worktrees) {
          const wtSess = wt.sessions.map(s => sessionDisplayTitle(s)).join("、") || "无关联会话";
          lines.push(`   - Worktree：\`${wt.path}\`（分支：${wt.branch} · 会话：${wtSess}）`);
        }
      });
      lines.push("");
    }
    if (sharedWorktrees.length > 0) {
      lines.push(`### 提醒 · 多会话共用同一 Worktree（${sharedWorktrees.length} 处）`);
      lines.push("");
      sharedWorktrees.forEach((sw, idx) => {
        const sessList = sw.sessions.map(s => `${sessionDisplayTitle(s)} (${s.id.slice(0, 8)})`).join("、");
        lines.push(`${idx + 1}. \`${sw.worktree}\`（仓库：${sw.repoName} · 分支：${sw.branch} · 脏文件：${sw.dirtyCount}）`);
        lines.push(`   - 共用会话：${sessList}`);
        lines.push("   - 建议：为并行任务创建独立 git worktree 隔离目录，避免互相覆盖工作区改动。");
      });
      lines.push("");
    }
  }

  lines.push("## 3. Git Worktree 全景清单");
  lines.push("");
  if (repos.length === 0) {
    lines.push("当前未发现可巡检的 Git 仓库。");
    lines.push("");
  } else {
    for (const repo of repos) {
      lines.push(`### 仓库：${repo.repoName}`);
      lines.push(`- 主路径：\`${repo.mainPath}\``);
      if (repo.repoCommonDir) {
        lines.push(`- Common Dir：\`${repo.repoCommonDir}\``);
      }
      lines.push(`- Worktree 数：${repo.worktrees.length} · 活跃会话数：${repo.activeSessionCount} · 脏文件合计：${repo.totalDirtyFiles}`);
      lines.push("");
      for (const wt of repo.worktrees) {
        const flags = [];
        if (wt.isMain) flags.push("主工作树");
        if (wt.detached) flags.push("detached HEAD");
        if (wt.bare) flags.push("bare");
        if (wt.locked) flags.push("locked");
        if (wt.prunable) flags.push("prunable");
        if (wt.missing) flags.push("missing");
        const flagStr = flags.length > 0 ? ` [${flags.join(", ")}]` : "";
        const headStr = wt.head ? ` @ ${shortHead(wt.head)}` : "";
        lines.push(`#### ${formatWorktreeBranch(wt)}${headStr}${flagStr}`);
        lines.push(`- 路径：\`${wt.path}\``);
        lines.push(`- 改动汇总：脏文件 ${wt.dirtyCount}（已暂存 ${wt.stagedCount} / 未暂存 ${wt.unstagedCount} / 未跟踪 ${wt.untrackedCount}）`);
        if (wt.sessions.length > 0) {
          lines.push(`- 活跃会话：${wt.sessions.map(s => `${sessionDisplayTitle(s)} (${s.id.slice(0, 8)})`).join("、")}`);
        }
        if (wt.modifiedFiles.length > 0) {
          lines.push(`- 改动文件（${wt.modifiedFiles.length}${wt.truncated ? `，已截断仅展示前 ${MAX_STATUS_FILES} 项` : ""}）：`);
          for (const f of wt.modifiedFiles) {
            const isConf = wt.conflictMap && wt.conflictMap.has(f);
            lines.push(`  - ${isConf ? "[跨会话冲突] " : ""}\`${f.replace(/`/g, "'")}\``);
          }
        }
        lines.push("");
      }
    }
  }

  if (pathErrors.length > 0) {
    lines.push("## 4. 单路径巡检异常");
    lines.push("");
    for (const item of pathErrors) {
      lines.push(`- \`${item.path}\`：${item.message}${item.code ? ` (${item.code})` : ""}`);
    }
    lines.push("");
  }

  return lines.join("\n");
}

export function mount(ctx, root) {
  const doc = root?.ownerDocument || document;
  let disposed = false;

  const styleEl = doc.createElement("style");
  styleEl.setAttribute("data-ekdp-worktree-style", "1");
  styleEl.textContent = STYLES;
  if (doc.head && typeof doc.head.appendChild === "function") {
    doc.head.appendChild(styleEl);
  } else {
    root.appendChild(styleEl);
  }

  const initialTheme = ctx?.ui?.theme ? ctx.ui.theme() : { scheme: "dark", tokens: {} };
  applySandboxTheme(doc, initialTheme);

  const state = {
    loading: true,
    refreshing: false,
    coreOffline: false,
    coreError: "",
    conflictsError: "",
    lastRefreshedAt: 0,
    activeSessionId: "",
    autoRefresh: true,
    includeArchived: false,
    archivedCount: 0,
    watchedPaths: [],
    watchDrawerOpen: false,
    watchInput: "",
    watchInputError: "",
    filterMode: "all",
    searchQuery: "",
    repos: [],
    fileConflicts: [],
    sharedWorktrees: [],
    watchedStatuses: [],
    pathErrors: [],
    stats: {
      repoCount: 0,
      worktreeCount: 0,
      totalSessionCount: 0,
      scannedSessionCount: 0,
      gitSessionCount: 0,
      nonGitSessionCount: 0,
      dirtyWorktreeCount: 0,
      fileConflictCount: 0,
      sharedWorktreeCount: 0,
      truncatedSessionScan: false,
      truncatedConflictScan: false,
      truncatedWorktreeScan: false,
    },
    collapsedRepos: new Set(),
    expandedWorktrees: new Set(),
    autoExpandedOnce: new Set(),
    openingSessionId: "",
    copiedPathKey: "",
    copyFallbackTitle: "",
    copyFallbackText: "",
    toast: null,
  };

  let scanSeq = 0;
  let autoRefreshTimer = null;
  let debounceTimer = null;
  let toastTimer = null;
  let copiedResetTimer = null;
  let themeSub = null;
  const sessionSubs = new Map();

  const appEl = el(doc, "div", { className: "wt-app" });
  root.textContent = "";
  root.appendChild(appEl);

  const headerSlot = el(doc, "header", { className: "wt-header" });
  const bodyEl = el(doc, "div", { className: "wt-body" });
  appEl.appendChild(headerSlot);
  appEl.appendChild(bodyEl);

  function showToast(message, tone = "info") {
    if (disposed) return;
    state.toast = { message, tone };
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastTimer = null;
      if (disposed) return;
      state.toast = null;
      renderToast();
    }, 3200);
    renderToast();
  }

  function renderToast() {
    const existing = appEl.querySelector(".wt-toast");
    if (existing) existing.remove();
    if (!state.toast) return;
    const toneCls = state.toast.tone === "danger"
      ? " is-danger"
      : (state.toast.tone === "success" ? " is-success" : "");
    appEl.appendChild(el(doc, "div", {
      className: `wt-toast${toneCls}`,
      role: "status",
      "aria-live": "polite",
    }, [
      el(doc, "span", { text: state.toast.message }),
      el(doc, "button", {
        type: "button",
        className: "wt-btn wt-btn--ghost wt-btn--sm",
        text: "关闭",
        onClick: () => {
          state.toast = null;
          renderToast();
        },
      }),
    ]));
  }

  async function loadPreferences() {
    if (!ctx?.storage?.get) return;
    try {
      const saved = await ctx.storage.get(STORAGE_PREFS_KEY);
      if (disposed || !saved || typeof saved !== "object") return;
      if (Array.isArray(saved.watchedPaths)) {
        const dedup = [];
        const seen = new Set();
        for (const raw of saved.watchedPaths) {
          if (typeof raw !== "string") continue;
          const clean = raw.trim();
          if (!isAbsolutePath(clean)) continue;
          const key = normalizePathKey(clean);
          if (seen.has(key)) continue;
          seen.add(key);
          dedup.push(clean);
          if (dedup.length >= MAX_WATCHED_PATHS) break;
        }
        state.watchedPaths = dedup;
      }
      if (typeof saved.autoRefresh === "boolean") {
        state.autoRefresh = saved.autoRefresh;
      }
      if (typeof saved.includeArchived === "boolean") {
        state.includeArchived = saved.includeArchived;
      }
    } catch {
      // Ignore storage read errors and fall back to defaults.
    }
  }

  async function persistPreferences() {
    if (!ctx?.storage?.set || disposed) return;
    try {
      await ctx.storage.set(STORAGE_PREFS_KEY, {
        version: 1,
        watchedPaths: state.watchedPaths.slice(0, MAX_WATCHED_PATHS),
        autoRefresh: state.autoRefresh,
        includeArchived: state.includeArchived,
        updatedAt: Date.now(),
      });
    } catch {
      // Non-fatal; keep runtime state responsive.
    }
  }

  function scheduleDebouncedRefresh() {
    if (disposed || !state.autoRefresh) return;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      if (disposed || !state.autoRefresh) return;
      if (state.loading || state.refreshing) return;
      void runScan({ silent: true });
    }, EVENT_DEBOUNCE_MS);
  }

  function syncAutoRefreshTimer() {
    if (autoRefreshTimer) {
      clearInterval(autoRefreshTimer);
      autoRefreshTimer = null;
    }
    if (disposed || !state.autoRefresh) return;
    autoRefreshTimer = setInterval(() => {
      if (disposed || !state.autoRefresh) return;
      if (state.loading || state.refreshing) return;
      void runScan({ silent: true });
    }, AUTO_REFRESH_MS);
  }

  function syncSessionSubscriptions(orderedSessions) {
    if (disposed || !ctx?.events?.on) return;
    const desired = new Set();
    for (const s of orderedSessions) {
      if (s?.id && desired.size < MAX_SESSION_SUBS) {
        desired.add(s.id);
      }
    }
    for (const [sid, handle] of Array.from(sessionSubs.entries())) {
      if (!desired.has(sid)) {
        sessionSubs.delete(sid);
        try { handle?.dispose?.(); } catch {}
      }
    }
    for (const sid of desired) {
      if (sessionSubs.has(sid)) continue;
      try {
        const sub = ctx.events.on(`session:${sid}`, () => {
          scheduleDebouncedRefresh();
        });
        sessionSubs.set(sid, sub);
      } catch {
        // Ignore individual session subscription failures.
      }
    }
  }

  async function copyTextWithFallback(text, successMsg, fallbackTitle, copiedKey = "") {
    let copied = false;
    if (typeof ctx?.ui?.copyText === "function") {
      try {
        const res = await ctx.ui.copyText(text);
        copied = Boolean(res?.copied !== false);
      } catch {
        copied = false;
      }
    }

    if (!copied) {
      try {
        if (navigator?.clipboard && typeof navigator.clipboard.writeText === "function") {
          await navigator.clipboard.writeText(text);
          copied = true;
        }
      } catch {
        copied = false;
      }
    }

    if (!copied) {
      try {
        const ta = doc.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        ta.style.left = "-9999px";
        doc.body.appendChild(ta);
        ta.focus();
        ta.select();
        copied = typeof doc.execCommand === "function" && doc.execCommand("copy");
        ta.remove();
      } catch {
        copied = false;
      }
    }

    if (disposed) return;

    if (copied) {
      state.copyFallbackTitle = "";
      state.copyFallbackText = "";
      if (copiedKey) {
        state.copiedPathKey = copiedKey;
        if (copiedResetTimer) clearTimeout(copiedResetTimer);
        copiedResetTimer = setTimeout(() => {
          copiedResetTimer = null;
          if (disposed) return;
          state.copiedPathKey = "";
          renderBody();
        }, 1600);
      }
      showToast(successMsg, "success");
    } else {
      state.copyFallbackTitle = fallbackTitle;
      state.copyFallbackText = text;
      showToast("沙箱剪贴板受限，已在上方展开可复制内容", "info");
    }
    renderBody();
  }

  async function downloadMarkdownReport() {
    const md = buildMarkdownReport(state);
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const filename = `worktree-conflict-report-${stamp}.md`;
    if (typeof ctx?.ui?.exportTextFile !== "function") {
      state.copyFallbackTitle = "只读检查报告 Markdown";
      state.copyFallbackText = md;
      showToast("当前宿主未提供受控文件导出，已展开 Markdown 供手动复制", "info");
      renderBody();
      return;
    }
    try {
      const res = await ctx.ui.exportTextFile({
        filename,
        content: md,
        mimeType: "text/markdown",
      });
      if (disposed) return;
      if (res && res.exported === false) {
        throw Object.assign(new Error("宿主未确认文件导出成功"), { code: res.cancelled ? "EXPORT_CANCELLED" : "" });
      }
      state.copyFallbackTitle = "";
      state.copyFallbackText = "";
      showToast(res?.saved === true
        ? `报告已提交宿主保存：${res?.filename || filename}`
        : `已请求下载报告：${res?.filename || filename}`, "success");
    } catch (err) {
      if (disposed) return;
      if (err?.name === "AbortError" || err?.code === "EXPORT_CANCELLED" || err?.code === "USER_CANCELLED") {
        showToast("已取消导出报告文件。", "info");
        return;
      }
      state.copyFallbackTitle = "只读检查报告 Markdown";
      state.copyFallbackText = md;
      showToast(`导出文件受限，已展开 Markdown 供手动复制：${errorMessage(err)}`, "danger");
      renderBody();
    }
  }

  async function openSessionById(sessionId) {
    const sid = String(sessionId || "").trim();
    if (!sid || state.openingSessionId) return;
    state.openingSessionId = sid;
    renderBody();
    try {
      if (typeof ctx?.sessions?.open === "function") {
        await ctx.sessions.open(sid);
      } else {
        throw new Error("当前宿主未暴露会话跳转能力");
      }
      showToast("已跳转到目标会话", "success");
    } catch (err) {
      showToast(`打开会话失败：${errorMessage(err)}`, "danger");
    } finally {
      if (!disposed) {
        state.openingSessionId = "";
        renderBody();
      }
    }
  }

  async function addWatchedPath(rawInput) {
    const cleaned = String(rawInput || "").trim();
    if (!cleaned) {
      state.watchInputError = "请输入本地 Git 仓库的绝对路径";
      renderHeader();
      renderBody();
      return;
    }
    if (!isAbsolutePath(cleaned)) {
      state.watchInputError = "请输入完整绝对路径（例如 /Users/.../repo 或 C:\\repo，不支持相对路径或 ~）";
      renderHeader();
      renderBody();
      return;
    }
    const key = normalizePathKey(cleaned);
    if (state.watchedPaths.some(p => normalizePathKey(p) === key)) {
      state.watchInputError = "该路径已在额外关注列表中";
      renderHeader();
      renderBody();
      return;
    }
    if (state.watchedPaths.length >= MAX_WATCHED_PATHS) {
      state.watchInputError = `最多支持添加 ${MAX_WATCHED_PATHS} 个额外关注路径`;
      renderHeader();
      renderBody();
      return;
    }

    state.watchInput = "";
    state.watchInputError = "";
    state.watchedPaths = [...state.watchedPaths, cleaned];
    await persistPreferences();
    showToast("已添加关注路径，正在巡检工作树…", "info");
    void runScan({ silent: false });
  }

  async function removeWatchedPath(targetPath) {
    const targetKey = normalizePathKey(targetPath);
    state.watchedPaths = state.watchedPaths.filter(p => normalizePathKey(p) !== targetKey);
    await persistPreferences();
    showToast("已移除关注路径", "info");
    void runScan({ silent: false });
  }

  async function runScan(opts = {}) {
    const seq = ++scanSeq;
    const isFirstLoad = !opts.silent && state.lastRefreshedAt === 0;
    if (isFirstLoad) {
      state.loading = true;
    } else if (!opts.silent) {
      state.refreshing = true;
    }
    state.coreOffline = false;
    state.coreError = "";
    state.conflictsError = "";
    renderHeader();
    if (isFirstLoad) renderBody();

    try {
      const [activeRes, sessionsRes] = await Promise.allSettled([
        typeof ctx.getActiveSessionId === "function"
          ? ctx.getActiveSessionId()
          : Promise.resolve(typeof ctx.activeSessionId === "function" ? ctx.activeSessionId() : ""),
        ctx.core.request("sessions.list", {}),
      ]);

      if (disposed || seq !== scanSeq) return;

      const activeId = activeRes.status === "fulfilled" && typeof activeRes.value === "string"
        ? activeRes.value.trim()
        : (typeof ctx.activeSessionId === "function" ? String(ctx.activeSessionId() || "").trim() : "");
      state.activeSessionId = activeId;

      let allSessions = [];
      let sessionsFetchFailed = false;
      if (sessionsRes.status === "rejected") {
        sessionsFetchFailed = true;
        const err = sessionsRes.reason;
        if (isCoreDisconnectedError(err) && state.watchedPaths.length === 0) {
          state.coreOffline = true;
          state.coreError = errorMessage(err);
          state.loading = false;
          state.refreshing = false;
          renderHeader();
          renderBody();
          return;
        }
        state.coreError = `获取会话列表失败：${errorMessage(err)}`;
      } else {
        const payload = sessionsRes.value;
        const rawList = Array.isArray(payload?.items)
          ? payload.items
          : (Array.isArray(payload) ? payload : []);
        allSessions = rawList.filter(s => s && typeof s === "object" && typeof s.id === "string" && s.id.trim());
      }

      const sessionById = new Map();
      const withCwd = [];
      let archivedCount = 0;
      // Sessions whose cwd is non-empty but not absolute cannot be probed by
      // the Go side; dropping them silently would turn a zero-scan into a
      // fake "安全". Keep them so workspace.conflicts can flag truncated and
      // the stats record the skipped sessions.
      let skippedInvalidSessions = 0;

      for (const s of allSessions) {
        sessionById.set(s.id, s);
        const cwd = extractSessionCwd(s);
        if (!cwd || !isAbsolutePath(cwd)) {
          if (cwd) skippedInvalidSessions += 1;
          continue;
        }
        if (s.archived === true) {
          archivedCount += 1;
          if (!state.includeArchived) continue;
        }
        withCwd.push({ ...s, cwd });
      }
      state.archivedCount = archivedCount;

      const orderedSessions = sortSessionsForScan(withCwd, activeId);
      const truncatedSessionScan = orderedSessions.length > MAX_CONFLICT_SESSIONS;
      const scannedSessions = orderedSessions.slice(0, MAX_CONFLICT_SESSIONS);

      syncSessionSubscriptions(scannedSessions);

      let conflictsResp = { worktrees: [], sharedWorktrees: [], fileConflicts: [] };
      let conflictsFailed = false;

      if (scannedSessions.length > 0 || skippedInvalidSessions > 0) {
        try {
          const resp = await ctx.core.request("workspace.conflicts", {
            sessions: [
              ...scannedSessions.map(s => ({
                id: s.id,
                title: s.title || "",
                cwd: s.cwd,
              })),
              ...allSessions
                .filter(s => {
                  const cwd = extractSessionCwd(s);
                  return cwd && !isAbsolutePath(cwd);
                })
                .map(s => ({
                  id: s.id,
                  title: s.title || "",
                  cwd: extractSessionCwd(s),
                })),
            ],
          });
          if (disposed || seq !== scanSeq) return;
          if (resp && typeof resp === "object") {
            conflictsResp = resp;
          }
        } catch (err) {
          if (disposed || seq !== scanSeq) return;
          conflictsFailed = true;
          if (isCoreDisconnectedError(err) && state.watchedPaths.length === 0) {
            state.coreOffline = true;
            state.coreError = errorMessage(err);
            state.loading = false;
            state.refreshing = false;
            renderHeader();
            renderBody();
            return;
          }
          state.conflictsError = errorMessage(err);
        }
      }

      // Build unique repository queries: deduplicate session worktrees by repoCommonDir first.
      const queryTasks = [];
      const seenCommonDirs = new Set();
      const seenQueryPaths = new Set();
      const knownSessionWtPaths = new Set();

      const conflictWts = Array.isArray(conflictsResp?.worktrees) ? conflictsResp.worktrees : [];
      for (const item of conflictWts) {
        const wtPath = String(item?.worktree || "").trim();
        const wtKey = normalizePathKey(wtPath);
        if (wtKey) knownSessionWtPaths.add(wtKey);
        const commonKey = normalizePathKey(item?.repoCommonDir) || wtKey;
        if (!wtPath || !commonKey || seenCommonDirs.has(commonKey)) continue;
        seenCommonDirs.add(commonKey);
        seenQueryPaths.add(wtKey);
        queryTasks.push({
          queryPath: wtPath,
          repoCommonDir: String(item.repoCommonDir || ""),
          source: "sessions",
          watchedPath: "",
        });
      }

      // Fallback when workspace.conflicts failed: inspect unique session CWDs directly so worktree overview still works.
      if (conflictsFailed && !sessionsFetchFailed) {
        for (const s of scannedSessions) {
          const k = normalizePathKey(s.cwd);
          if (!k || seenQueryPaths.has(k)) continue;
          seenQueryPaths.add(k);
          queryTasks.push({
            queryPath: s.cwd,
            repoCommonDir: "",
            source: "sessions",
            watchedPath: "",
          });
        }
      }

      // Merge user-configured extra watched paths (skip exact match to already-queued session worktree path).
      for (const wp of state.watchedPaths) {
        const k = normalizePathKey(wp);
        if (!k || seenQueryPaths.has(k) || knownSessionWtPaths.has(k)) continue;
        seenQueryPaths.add(k);
        queryTasks.push({
          queryPath: wp,
          repoCommonDir: "",
          source: "watched",
          watchedPath: wp,
        });
      }

      const worktreeResults = await runWithConcurrency(
        queryTasks,
        WORKTREE_QUERY_CONCURRENCY,
        async task => {
          if (disposed || seq !== scanSeq) return null;
          try {
            const data = await ctx.core.request("workspace.worktrees", {
              path: task.queryPath,
              includeStatus: true,
            });
            return { ...task, ok: true, data };
          } catch (err) {
            return {
              ...task,
              ok: false,
              errorCode: String(err?.code || ""),
              errorMessage: errorMessage(err),
            };
          }
        },
      );

      if (disposed || seq !== scanSeq) return;

      const aggregated = aggregateWorkspaceData({
        allSessions,
        scannedSessions,
        sessionById,
        activeSessionId: activeId,
        conflictsResp,
        worktreeResults,
        watchedPaths: state.watchedPaths,
        truncatedSessionScan,
        skippedInvalidSessions,
      });

      state.repos = aggregated.repos;
      state.fileConflicts = aggregated.fileConflicts;
      state.sharedWorktrees = aggregated.sharedWorktrees;
      state.watchedStatuses = aggregated.watchedStatuses;
      state.pathErrors = aggregated.pathErrors;
      state.stats = aggregated.stats;
      state.lastRefreshedAt = Date.now();
      state.loading = false;
      state.refreshing = false;

      // Auto-expand worktrees with active file conflicts once so collisions are immediately visible.
      for (const repo of state.repos) {
        for (const wt of repo.worktrees) {
          if (wt.conflictMap.size > 0 && !state.autoExpandedOnce.has(wt.pathKey)) {
            state.autoExpandedOnce.add(wt.pathKey);
            state.expandedWorktrees.add(wt.pathKey);
          }
        }
      }

      renderHeader();
      renderBody();
    } catch (err) {
      if (disposed || seq !== scanSeq) return;
      state.loading = false;
      state.refreshing = false;
      state.coreOffline = isCoreDisconnectedError(err);
      state.coreError = errorMessage(err);
      renderHeader();
      renderBody();
    }
  }

  function renderSessionPill(sessionRef, extraLabel = "") {
    const sid = sessionRef.id;
    const isOpening = state.openingSessionId === sid;
    const dotCls = sessionRef.pendingInteraction
      ? "wt-session-dot is-pending"
      : (sessionRef.busy ? "wt-session-dot is-busy" : "wt-session-dot");
    const display = sessionDisplayTitle(sessionRef);
    const labelText = extraLabel ? `${display} · ${extraLabel}` : display;

    return el(doc, "button", {
      type: "button",
      className: `wt-session-pill${sessionRef.isCurrent ? " is-current" : ""}`,
      disabled: isOpening,
      title: `点击跳转到会话「${display}」(${sid})${sessionRef.worktree ? `\n工作树：${sessionRef.worktree}` : ""}`,
      onClick: () => { void openSessionById(sid); },
    }, [
      el(doc, "span", { className: dotCls }),
      el(doc, "span", { className: "wt-session-pill-label", text: isOpening ? "正在跳转…" : labelText }),
      sessionRef.isCurrent ? el(doc, "span", { className: "wt-badge wt-badge--accent", text: "当前" }) : null,
      createIcon(doc, "externalLink", 11),
    ]);
  }

  function renderHeader() {
    if (disposed) return;
    const prevFocusWatch = doc.activeElement && doc.activeElement.classList?.contains("wt-watch-input");
    const selStart = prevFocusWatch ? doc.activeElement.selectionStart : null;
    const selEnd = prevFocusWatch ? doc.activeElement.selectionEnd : null;

    headerSlot.textContent = "";

    const titleRow = el(doc, "div", { className: "wt-title-row" }, [
      el(doc, "div", { className: "wt-title-group" }, [
        el(doc, "span", { className: "wt-title-icon" }, [createIcon(doc, "gitFork", 14)]),
        el(doc, "h2", { className: "wt-title", text: "Worktree 管家与冲突预警" }),
        el(doc, "span", { className: "wt-readonly-tag", text: "只读" }),
      ]),
      el(doc, "button", {
        type: "button",
        className: `wt-btn wt-btn--sm${state.watchDrawerOpen ? " wt-btn--primary" : ""}`,
        title: "添加或管理额外关注的 Git 仓库绝对路径",
        onClick: () => {
          state.watchDrawerOpen = !state.watchDrawerOpen;
          state.watchInputError = "";
          renderHeader();
        },
      }, [
        createIcon(doc, "folderPlus", 13),
        el(doc, "span", {
          className: "wt-num",
          text: state.watchedPaths.length > 0 ? `关注路径 (${state.watchedPaths.length})` : "关注路径",
        }),
      ]),
    ]);

    const toolbar = el(doc, "div", { className: "wt-toolbar" }, [
      el(doc, "div", { className: "wt-toolbar-group" }, [
        el(doc, "button", {
          type: "button",
          className: "wt-btn wt-btn--sm",
          disabled: state.loading || state.refreshing,
          title: "立即执行只读 Git 工作树与跨会话冲突巡检",
          onClick: () => { void runScan({ silent: false }); },
        }, [
          createIcon(doc, "refresh", 13, state.refreshing || state.loading ? "wt-spin" : ""),
          el(doc, "span", { text: state.refreshing ? "巡检中…" : "立即刷新" }),
        ]),
        el(doc, "button", {
          type: "button",
          role: "switch",
          "aria-checked": state.autoRefresh ? "true" : "false",
          className: `wt-switch${state.autoRefresh ? " is-on" : ""}`,
          title: "开启后每 20 秒低频巡检，并在会话活动事件后防抖刷新",
          onClick: () => {
            state.autoRefresh = !state.autoRefresh;
            syncAutoRefreshTimer();
            void persistPreferences();
            showToast(state.autoRefresh ? "已开启自动刷新（20 秒低频 + 活动防抖）" : "已暂停自动刷新", "info");
            renderHeader();
          },
        }, [
          el(doc, "span", { className: "wt-switch-track" }, [
            el(doc, "span", { className: "wt-switch-thumb" }),
          ]),
          el(doc, "span", { text: "自动刷新 20s" }),
        ]),
      ]),
      el(doc, "div", { className: "wt-toolbar-group" }, [
        el(doc, "button", {
          type: "button",
          className: "wt-btn wt-btn--sm",
          disabled: state.loading && state.lastRefreshedAt === 0,
          title: "复制只读检查报告 Markdown 到剪贴板",
          onClick: () => {
            const md = buildMarkdownReport(state);
            void copyTextWithFallback(md, "已复制只读检查报告 Markdown", "只读检查报告 Markdown");
          },
        }, [
          createIcon(doc, "copy", 12),
          el(doc, "span", { text: "复制报告" }),
        ]),
        el(doc, "button", {
          type: "button",
          className: "wt-btn wt-btn--sm",
          disabled: state.loading && state.lastRefreshedAt === 0,
          title: "导出只读检查报告 .md 文件",
          onClick: () => { downloadMarkdownReport(); },
        }, [
          createIcon(doc, "download", 12),
          el(doc, "span", { text: "导出 .md" }),
        ]),
      ]),
    ]);

    const metaLeftParts = [
      `上次巡检 ${formatClockTime(state.lastRefreshedAt)}`,
    ];
    if (state.stats.nonGitSessionCount > 0) {
      metaLeftParts.push(`${state.stats.nonGitSessionCount} 个会话位于非 Git 目录`);
    }
    if (state.stats.truncatedSessionScan) {
      metaLeftParts.push(`冲突雷达已扫描前 ${MAX_CONFLICT_SESSIONS} 个活跃会话`);
    }
    if (Number(state.stats.skippedInvalidSessions) > 0) {
      metaLeftParts.push(`${state.stats.skippedInvalidSessions} 个会话工作目录无效已跳过`);
    }

    const metaRow = el(doc, "div", { className: "wt-meta-strip" }, [
      el(doc, "span", { className: "wt-num", text: metaLeftParts.join(" · ") }),
      state.archivedCount > 0
        ? el(doc, "button", {
          type: "button",
          className: "wt-btn wt-btn--ghost wt-btn--sm",
          text: state.includeArchived
            ? `已含归档会话 (${state.archivedCount})`
            : `包含已归档会话 (${state.archivedCount})`,
          onClick: () => {
            state.includeArchived = !state.includeArchived;
            void persistPreferences();
            void runScan({ silent: false });
          },
        })
        : null,
    ]);

    headerSlot.appendChild(titleRow);
    headerSlot.appendChild(toolbar);
    headerSlot.appendChild(metaRow);

    if (state.watchDrawerOpen) {
      const watchInputEl = el(doc, "input", {
        type: "text",
        className: "wt-input wt-mono wt-watch-input",
        placeholder: "输入额外关注的 Git 仓库绝对路径，如 /Users/you/repo",
        value: state.watchInput,
        onInput: evt => {
          state.watchInput = evt.target.value;
          if (state.watchInputError) {
            state.watchInputError = "";
            const hintNode = headerSlot.querySelector(".wt-watch-hint");
            if (hintNode) {
              hintNode.className = "wt-watch-hint";
              hintNode.textContent = "路径将保存在本地插件存储中，仅作只读 git status / worktree list 检查。";
            }
          }
        },
        onKeydown: evt => {
          if (evt.key === "Enter") {
            evt.preventDefault();
            void addWatchedPath(state.watchInput);
          }
        },
      });

      const drawer = el(doc, "div", { className: "wt-watch-drawer" }, [
        el(doc, "div", { className: "wt-watch-form" }, [
          watchInputEl,
          el(doc, "button", {
            type: "button",
            className: "wt-btn wt-btn--primary wt-btn--sm",
            text: "添加",
            onClick: () => { void addWatchedPath(state.watchInput); },
          }),
        ]),
        el(doc, "p", {
          className: `wt-watch-hint${state.watchInputError ? " is-error" : ""}`,
          text: state.watchInputError || "路径将保存在本地插件存储中，仅作只读 git status / worktree list 检查。",
        }),
        state.watchedStatuses.length > 0
          ? el(doc, "div", { className: "wt-watch-list" }, state.watchedStatuses.map(ws => {
            const subCls = ws.status === "error"
              ? "wt-watch-item-sub is-danger"
              : (ws.status === "non-git" ? "wt-watch-item-sub is-warning" : "wt-watch-item-sub");
            return el(doc, "div", { className: "wt-watch-item" }, [
              el(doc, "div", { className: "wt-watch-item-info" }, [
                el(doc, "span", { className: "wt-watch-item-path", text: ws.path, title: ws.path }),
                el(doc, "span", { className: subCls, text: ws.detail }),
              ]),
              el(doc, "button", {
                type: "button",
                className: "wt-btn wt-btn--ghost wt-btn--icon",
                title: "移除此关注路径",
                "aria-label": `移除关注路径 ${ws.path}`,
                onClick: () => { void removeWatchedPath(ws.path); },
              }, [createIcon(doc, "trash", 13)]),
            ]);
          }))
          : null,
      ]);

      headerSlot.appendChild(drawer);

      if (prevFocusWatch) {
        watchInputEl.focus();
        if (selStart !== null && selEnd !== null) {
          try { watchInputEl.setSelectionRange(selStart, selEnd); } catch {}
        }
      }
    }
  }

  function renderRadarSection() {
    const section = el(doc, "section", { className: "wt-radar-section", "aria-label": "跨会话冲突预警雷达" });
    const hasFileConflicts = state.fileConflicts.length > 0;
    const hasShared = state.sharedWorktrees.length > 0;
    const coverageLimited = isCoverageLimited(state);

    if (!hasFileConflicts && !hasShared) {
      section.appendChild(el(doc, "div", { className: coverageLimited ? "wt-radar-box wt-radar-box--warning" : "wt-radar-safe" }, [
        el(doc, "div", { className: "wt-radar-safe-head" }, [
          coverageLimited
            ? el(doc, "span", { className: "wt-status-pill wt-status-pill--warning" }, [
              createIcon(doc, "alertTriangle", 13),
              el(doc, "span", { text: "受限" }),
            ])
            : el(doc, "span", { className: "wt-status-pill wt-status-pill--success" }, [
              createIcon(doc, "shieldCheck", 13),
              el(doc, "span", { text: "安全" }),
            ]),
          el(doc, "span", {
            className: "wt-radar-safe-text",
            text: coverageLimited
              ? "检查受限（部分失败或改动数超限，无法确认无冲突）"
              : "当前跨会话工作树无文件重叠冲突",
          }),
        ]),
        coverageLimited
          ? el(doc, "p", {
            className: "wt-radar-box-desc",
            text: "本次巡检存在失败、跳过或截断的检查项，文件冲突雷达覆盖不完整；请结合下方异常明细与各 Worktree 条目人工复核。",
          })
          : null,
      ]));
    } else {
      if (hasFileConflicts) {
        const cards = state.fileConflicts.map(fc => {
          const wtRows = fc.worktrees.map(wt => {
            const wtSessLabel = wt.sessions.length > 0
              ? wt.sessions.map(s => sessionDisplayTitle(s)).join("、")
              : "未关联会话";
            return el(doc, "div", { className: "wt-conflict-wt-row" }, [
              el(doc, "span", { className: "wt-badge wt-badge--danger", text: wt.branch }),
              el(doc, "span", { className: "wt-mono", text: wt.path, title: wt.path }),
              el(doc, "span", { text: `(${wtSessLabel})` }),
            ]);
          });

          const sessionPills = fc.sessions.map(s => renderSessionPill(s, s.branch && s.branch !== "HEAD" ? s.branch : ""));

          return el(doc, "div", { className: "wt-conflict-card" }, [
            el(doc, "div", { className: "wt-conflict-head" }, [
              el(doc, "span", { className: "wt-conflict-file", title: fc.file }, [
                createIcon(doc, "fileCode", 13),
                el(doc, "span", { text: fc.file }),
              ]),
              el(doc, "span", { className: "wt-badge", text: `仓库 · ${fc.repoName}` }),
            ]),
            el(doc, "div", { className: "wt-conflict-wts" }, wtRows),
            sessionPills.length > 0
              ? el(doc, "div", { className: "wt-sessions-row" }, sessionPills)
              : null,
          ]);
        });

        section.appendChild(el(doc, "div", { className: "wt-radar-box wt-radar-box--danger" }, [
          el(doc, "div", { className: "wt-radar-box-head" }, [
            el(doc, "span", { className: "wt-radar-box-title" }, [
              createIcon(doc, "alertOctagon", 15),
              el(doc, "span", { text: "高危 · 跨会话同文件改动冲突" }),
            ]),
            el(doc, "span", {
              className: "wt-status-pill wt-status-pill--danger wt-num",
              text: `${state.fileConflicts.length} 处冲突`,
            }),
          ]),
          el(doc, "p", {
            className: "wt-radar-box-desc",
            text: "以下文件在同一仓库的多个活跃工作树中均有未提交改动，合并时极易覆盖冲突；点击会话标签直接跳转排查。",
          }),
          el(doc, "div", { className: "wt-radar-list" }, cards),
        ]));
      }

      if (hasShared) {
        const cards = state.sharedWorktrees.map(sw => {
          const isCopied = state.copiedPathKey === `shared:${sw.worktreeKey}`;
          return el(doc, "div", { className: "wt-conflict-card" }, [
            el(doc, "div", { className: "wt-conflict-head" }, [
              el(doc, "div", { className: "wt-shared-title" }, [
                el(doc, "span", { className: "wt-badge wt-badge--warning", text: sw.branch }),
                el(doc, "span", { className: "wt-badge", text: `仓库 · ${sw.repoName}` }),
                el(doc, "span", {
                  className: `wt-badge wt-num${sw.dirtyCount > 0 ? " wt-badge--warning" : ""}`,
                  text: `脏文件 ${sw.dirtyCount}`,
                }),
              ]),
              el(doc, "span", {
                className: "wt-badge wt-badge--warning wt-num",
                text: `${sw.sessions.length} 个会话共用`,
              }),
            ]),
            el(doc, "div", { className: "wt-path-row" }, [
              el(doc, "span", { className: "wt-path-text", text: sw.worktree, title: sw.worktree }),
              el(doc, "button", {
                type: "button",
                className: `wt-copy-btn${isCopied ? " is-copied" : ""}`,
                title: "复制工作树路径",
                onClick: () => {
                  void copyTextWithFallback(sw.worktree, "已复制工作树路径", "工作树路径", `shared:${sw.worktreeKey}`);
                },
              }, [
                createIcon(doc, isCopied ? "check" : "copy", 12),
                el(doc, "span", { text: isCopied ? "已复制" : "复制" }),
              ]),
            ]),
            el(doc, "div", { className: "wt-sessions-row" }, sw.sessions.map(s => renderSessionPill(s))),
          ]);
        });

        section.appendChild(el(doc, "div", { className: "wt-radar-box wt-radar-box--warning" }, [
          el(doc, "div", { className: "wt-radar-box-head" }, [
            el(doc, "span", { className: "wt-radar-box-title" }, [
              createIcon(doc, "alertTriangle", 15),
              el(doc, "span", { text: "提醒 · 多会话共用同一 Worktree" }),
            ]),
            el(doc, "span", {
              className: "wt-status-pill wt-status-pill--warning wt-num",
              text: `${state.sharedWorktrees.length} 处共用`,
            }),
          ]),
          el(doc, "p", {
            className: "wt-radar-box-desc",
            text: "多个活跃会话正运行在同一工作目录中，建议改用独立 git worktree 隔离并行任务，防止互相踩踏改动。",
          }),
          el(doc, "div", { className: "wt-radar-list" }, cards),
        ]));
      }
    }

    // Compact numeric KPI summary strip.
    section.appendChild(el(doc, "div", { className: "wt-kpi-grid" }, [
      el(doc, "div", { className: "wt-kpi-card" }, [
        el(doc, "span", { className: "wt-kpi-label", text: "Git 仓库" }),
        el(doc, "span", { className: "wt-kpi-val", text: String(state.stats.repoCount) }),
      ]),
      el(doc, "div", { className: "wt-kpi-card" }, [
        el(doc, "span", { className: "wt-kpi-label", text: "Worktree" }),
        el(doc, "span", { className: "wt-kpi-val", text: String(state.stats.worktreeCount) }),
      ]),
      el(doc, "div", { className: "wt-kpi-card" }, [
        el(doc, "span", { className: "wt-kpi-label", text: "关联会话" }),
        el(doc, "span", { className: "wt-kpi-val", text: String(state.stats.gitSessionCount) }),
      ]),
      el(doc, "div", { className: "wt-kpi-card" }, [
        el(doc, "span", { className: "wt-kpi-label", text: "含改动树" }),
        el(doc, "span", {
          className: `wt-kpi-val${state.stats.dirtyWorktreeCount > 0 ? " is-warning" : ""}`,
          text: String(state.stats.dirtyWorktreeCount),
        }),
      ]),
    ]));

    return section;
  }

  function matchesFilter(wt, repo) {
    if (state.filterMode === "alerts") {
      if (wt.conflictMap.size === 0 && !wt.isShared) return false;
    } else if (state.filterMode === "dirty") {
      if (wt.dirtyCount === 0) return false;
    } else if (state.filterMode === "sessions") {
      if (wt.sessions.length === 0) return false;
    }

    const q = state.searchQuery.trim().toLowerCase();
    if (!q) return true;

    if (repo.repoName.toLowerCase().includes(q)) return true;
    if (wt.path.toLowerCase().includes(q)) return true;
    if (formatWorktreeBranch(wt).toLowerCase().includes(q)) return true;
    if (wt.head && wt.head.toLowerCase().includes(q)) return true;
    if (wt.sessions.some(s => sessionDisplayTitle(s).toLowerCase().includes(q) || s.id.toLowerCase().includes(q))) {
      return true;
    }
    if (wt.modifiedFiles.some(f => f.toLowerCase().includes(q))) return true;
    return false;
  }

  function renderWorktreeCard(wt) {
    const hasConflicts = wt.conflictMap.size > 0;
    const isCopied = state.copiedPathKey === wt.pathKey;
    const isExpanded = state.expandedWorktrees.has(wt.pathKey);

    const cardClasses = ["wt-card"];
    if (hasConflicts) cardClasses.push("is-conflict");
    if (wt.isShared) cardClasses.push("is-shared");
    if (wt.missing) cardClasses.push("is-missing");

    const statusBadges = [];
    if (wt.isMain) {
      statusBadges.push(el(doc, "span", { className: "wt-badge", text: "主工作树" }));
    }
    if (wt.detached) {
      statusBadges.push(el(doc, "span", { className: "wt-badge wt-badge--warning", text: "detached HEAD" }));
    }
    if (wt.bare) {
      statusBadges.push(el(doc, "span", { className: "wt-badge", text: "bare" }));
    }
    if (wt.locked) {
      statusBadges.push(el(doc, "span", { className: "wt-badge wt-badge--warning", text: "locked" }));
    }
    if (wt.prunable) {
      statusBadges.push(el(doc, "span", { className: "wt-badge wt-badge--warning", text: "prunable" }));
    }
    if (wt.missing) {
      statusBadges.push(el(doc, "span", { className: "wt-badge wt-badge--danger", text: "missing" }));
    }
    if (hasConflicts) {
      statusBadges.push(el(doc, "span", {
        className: "wt-badge wt-badge--danger wt-num",
        text: `${wt.conflictMap.size} 文件冲突`,
      }));
    }
    if (wt.isShared) {
      statusBadges.push(el(doc, "span", {
        className: "wt-badge wt-badge--warning wt-num",
        text: `${wt.sessions.length} 会话共用`,
      }));
    }

    const headChip = wt.head
      ? el(doc, "span", {
        className: "wt-head-chip",
        text: shortHead(wt.head),
        title: `HEAD: ${wt.head}`,
      })
      : null;

    const statsRow = el(doc, "div", { className: "wt-stats-row" }, [
      el(doc, "span", { className: `wt-stat-pill${wt.dirtyCount > 0 ? " is-dirty" : ""}` }, [
        el(doc, "span", { text: "脏文件" }),
        el(doc, "strong", { text: String(wt.dirtyCount) }),
      ]),
      el(doc, "span", { className: `wt-stat-pill${wt.stagedCount > 0 ? " is-staged" : ""}` }, [
        el(doc, "span", { text: "已暂存" }),
        el(doc, "strong", { text: String(wt.stagedCount) }),
      ]),
      el(doc, "span", { className: `wt-stat-pill${wt.unstagedCount > 0 ? " is-unstaged" : ""}` }, [
        el(doc, "span", { text: "未暂存" }),
        el(doc, "strong", { text: String(wt.unstagedCount) }),
      ]),
      el(doc, "span", { className: `wt-stat-pill${wt.untrackedCount > 0 ? " is-untracked" : ""}` }, [
        el(doc, "span", { text: "未跟踪" }),
        el(doc, "strong", { text: String(wt.untrackedCount) }),
      ]),
    ]);

    const sessionsBlock = wt.sessions.length > 0
      ? el(doc, "div", { className: "wt-card-sessions" }, [
        el(doc, "span", { className: "wt-sub-label", text: `挂载的活跃会话 (${wt.sessions.length})` }),
        el(doc, "div", { className: "wt-sessions-row" }, wt.sessions.map(s => renderSessionPill(s))),
      ])
      : null;

    let filesBlock = null;
    if (wt.modifiedFiles.length > 0) {
      const sortedFiles = [...wt.modifiedFiles].sort((a, b) => {
        const aHit = wt.conflictMap.has(a) ? 1 : 0;
        const bHit = wt.conflictMap.has(b) ? 1 : 0;
        if (aHit !== bHit) return bHit - aHit;
        return a.localeCompare(b);
      });

      const fileListEl = isExpanded
        ? el(doc, "div", { className: "wt-file-list" }, [
          wt.truncated
            ? el(doc, "div", { className: "wt-truncated-note" }, [
              createIcon(doc, "alertTriangle", 13),
              el(doc, "span", {
                className: "wt-num",
                text: `改动文件过多，仅展示前 ${MAX_STATUS_FILES} 项（共 ${wt.dirtyCount} 项脏文件）`,
              }),
            ])
            : null,
          ...sortedFiles.map(file => {
            const conflictInfo = wt.conflictMap.get(file);
            const peerHints = [];
            if (conflictInfo) {
              for (const peerWt of conflictInfo.worktrees) {
                if (peerWt.pathKey === wt.pathKey) continue;
                const peerSess = peerWt.sessions.map(s => sessionDisplayTitle(s)).join("、");
                peerHints.push(peerSess ? `${peerWt.branch}（${peerSess}）` : peerWt.branch);
              }
            }
            return el(doc, "div", { className: `wt-file-row${conflictInfo ? " is-conflict" : ""}` }, [
              el(doc, "div", { className: "wt-file-main" }, [
                el(doc, "span", { text: file }),
                peerHints.length > 0
                  ? el(doc, "span", {
                    className: "wt-file-peer",
                    text: `同时被改动于：${peerHints.join("、")}`,
                  })
                  : null,
              ]),
              conflictInfo
                ? el(doc, "span", { className: "wt-badge wt-badge--danger", text: "跨会话冲突" })
                : null,
            ]);
          }),
        ])
        : null;

      filesBlock = el(doc, "div", { className: "wt-files-box" }, [
        el(doc, "button", {
          type: "button",
          className: "wt-expand-btn",
          "aria-expanded": isExpanded ? "true" : "false",
          onClick: () => {
            if (state.expandedWorktrees.has(wt.pathKey)) {
              state.expandedWorktrees.delete(wt.pathKey);
            } else {
              state.expandedWorktrees.add(wt.pathKey);
            }
            renderReposSection();
          },
        }, [
          el(doc, "span", { className: "wt-expand-left wt-num" }, [
            createIcon(doc, isExpanded ? "chevronDown" : "chevronRight", 13),
            el(doc, "span", {
              text: `${isExpanded ? "收起" : "展开"}改动文件 (${wt.modifiedFiles.length}${wt.truncated ? "+" : ""})`,
            }),
          ]),
          hasConflicts
            ? el(doc, "span", { className: "wt-badge wt-badge--danger wt-num", text: `含 ${wt.conflictMap.size} 冲突` })
            : (wt.truncated ? el(doc, "span", { className: "wt-badge wt-badge--warning", text: `前 ${MAX_STATUS_FILES} 项` }) : null),
        ]),
        fileListEl,
      ]);
    } else if (!wt.bare && !wt.missing && wt.dirtyCount === 0) {
      filesBlock = el(doc, "div", { className: "wt-sub-label", text: "工作区干净，无未提交改动" });
    }

    return el(doc, "article", { className: cardClasses.join(" ") }, [
      el(doc, "div", { className: "wt-card-top" }, [
        el(doc, "div", { className: "wt-branch-wrap" }, [
          el(doc, "span", { className: "wt-branch-name" }, [
            createIcon(doc, "gitBranch", 13),
            el(doc, "span", { text: formatWorktreeBranch(wt) }),
          ]),
          ...statusBadges,
        ]),
        headChip,
      ]),
      el(doc, "div", { className: "wt-path-row" }, [
        el(doc, "span", { className: "wt-path-text", text: wt.path, title: wt.path }),
        el(doc, "button", {
          type: "button",
          className: `wt-copy-btn${isCopied ? " is-copied" : ""}`,
          title: "复制工作树绝对路径",
          onClick: () => {
            void copyTextWithFallback(wt.path, "已复制工作树路径", "工作树路径", wt.pathKey);
          },
        }, [
          createIcon(doc, isCopied ? "check" : "copy", 12),
          el(doc, "span", { text: isCopied ? "已复制" : "复制" }),
        ]),
      ]),
      statsRow,
      sessionsBlock,
      filesBlock,
    ]);
  }

  function renderReposContainerInto(container) {
    container.textContent = "";

    const filteredRepos = [];
    for (const repo of state.repos) {
      const matchedWts = repo.worktrees.filter(wt => matchesFilter(wt, repo));
      if (matchedWts.length > 0) {
        filteredRepos.push({ repo, worktrees: matchedWts });
      }
    }

    if (filteredRepos.length === 0) {
      container.appendChild(el(doc, "div", { className: "wt-state-box" }, [
        el(doc, "span", { className: "wt-state-icon" }, [createIcon(doc, "search", 16)]),
        el(doc, "p", { className: "wt-state-title", text: "无匹配的 Worktree" }),
        el(doc, "p", { className: "wt-state-desc", text: "当前筛选条件或搜索词未命中任何工作树，可清空过滤条件查看全景列表。" }),
        el(doc, "button", {
          type: "button",
          className: "wt-btn wt-btn--sm",
          text: "重置筛选",
          onClick: () => {
            state.filterMode = "all";
            state.searchQuery = "";
            renderBody();
          },
        }),
      ]));
      return;
    }

    for (const { repo, worktrees } of filteredRepos) {
      const isCollapsed = state.collapsedRepos.has(repo.repoKey);
      const sourceLabel = repo.source === "both"
        ? "活跃会话 + 手动关注"
        : (repo.source === "sessions" ? "活跃会话发现" : "手动关注");

      const repoEl = el(doc, "section", { className: "wt-repo-group" }, [
        el(doc, "div", { className: "wt-repo-header" }, [
          el(doc, "button", {
            type: "button",
            className: "wt-repo-toggle",
            "aria-expanded": isCollapsed ? "false" : "true",
            onClick: () => {
              if (state.collapsedRepos.has(repo.repoKey)) {
                state.collapsedRepos.delete(repo.repoKey);
              } else {
                state.collapsedRepos.add(repo.repoKey);
              }
              renderReposSection();
            },
          }, [
            createIcon(doc, isCollapsed ? "chevronRight" : "chevronDown", 14),
            createIcon(doc, "folder", 14),
            el(doc, "span", { className: "wt-repo-name", text: repo.repoName }),
          ]),
          el(doc, "div", { className: "wt-repo-meta" }, [
            el(doc, "span", { className: "wt-badge", text: sourceLabel }),
            el(doc, "span", { className: "wt-badge wt-num", text: `${worktrees.length} 树` }),
            repo.activeSessionCount > 0
              ? el(doc, "span", { className: "wt-badge wt-badge--accent wt-num", text: `${repo.activeSessionCount} 会话` })
              : null,
            repo.fileConflicts.length > 0
              ? el(doc, "span", { className: "wt-badge wt-badge--danger wt-num", text: `${repo.fileConflicts.length} 冲突` })
              : null,
            repo.sharedWorktrees.length > 0
              ? el(doc, "span", { className: "wt-badge wt-badge--warning wt-num", text: `${repo.sharedWorktrees.length} 共用` })
              : null,
          ]),
        ]),
        !isCollapsed && repo.mainPath
          ? el(doc, "div", { className: "wt-repo-subpath" }, [
            el(doc, "span", {
              className: "wt-path-text",
              text: repo.repoCommonDir ? `Common Dir: ${repo.repoCommonDir}` : repo.mainPath,
              title: repo.repoCommonDir || repo.mainPath,
            }),
          ])
          : null,
        !isCollapsed
          ? el(doc, "div", { className: "wt-wt-grid" }, worktrees.map(wt => renderWorktreeCard(wt)))
          : null,
      ]);

      container.appendChild(repoEl);
    }
  }

  function renderReposSection() {
    const existing = bodyEl.querySelector(".wt-repos-list");
    if (existing) {
      renderReposContainerInto(existing);
    }
  }

  function renderFilterBar() {
    const alertCount = state.repos.reduce(
      (sum, r) => sum + r.worktrees.filter(w => w.conflictMap.size > 0 || w.isShared).length,
      0,
    );
    const dirtyCount = state.stats.dirtyWorktreeCount;
    const sessionWtCount = state.repos.reduce(
      (sum, r) => sum + r.worktrees.filter(w => w.sessions.length > 0).length,
      0,
    );

    const pills = [
      { id: "all", label: `全部 (${state.stats.worktreeCount})` },
      { id: "alerts", label: `冲突/共用 (${alertCount})` },
      { id: "dirty", label: `含改动 (${dirtyCount})` },
      { id: "sessions", label: `有会话 (${sessionWtCount})` },
    ];

    const searchInput = el(doc, "input", {
      type: "text",
      className: "wt-input wt-search-input",
      placeholder: "搜索分支、路径、会话或改动文件…",
      value: state.searchQuery,
      "aria-label": "搜索 Worktree",
      onInput: evt => {
        state.searchQuery = evt.target.value;
        const clearBtn = searchWrap.querySelector(".wt-search-clear");
        if (clearBtn) clearBtn.style.display = state.searchQuery ? "inline-flex" : "none";
        renderReposSection();
      },
    });

    const clearBtn = el(doc, "button", {
      type: "button",
      className: "wt-search-clear",
      title: "清空搜索",
      "aria-label": "清空搜索",
      onClick: () => {
        state.searchQuery = "";
        searchInput.value = "";
        clearBtn.style.display = "none";
        renderReposSection();
        searchInput.focus();
      },
    }, [createIcon(doc, "x", 12)]);
    clearBtn.style.display = state.searchQuery ? "inline-flex" : "none";

    const searchWrap = el(doc, "div", { className: "wt-search-wrap" }, [
      el(doc, "span", { className: "wt-search-icon" }, [createIcon(doc, "search", 13)]),
      searchInput,
      clearBtn,
    ]);

    return el(doc, "div", { className: "wt-filter-bar" }, [
      el(doc, "div", { className: "wt-filter-pills", role: "tablist", "aria-label": "工作树筛选" }, pills.map(p => el(doc, "button", {
        type: "button",
        role: "tab",
        "aria-selected": state.filterMode === p.id ? "true" : "false",
        className: `wt-filter-pill wt-num${state.filterMode === p.id ? " is-active" : ""}`,
        text: p.label,
        onClick: () => {
          state.filterMode = p.id;
          renderBody();
        },
      }))),
      searchWrap,
    ]);
  }

  function renderCopyFallbackBox() {
    if (!state.copyFallbackText) return null;
    const ta = el(doc, "textarea", {
      className: "wt-fallback-textarea",
      readOnly: true,
      value: state.copyFallbackText,
      "aria-label": state.copyFallbackTitle || "可复制内容",
    });
    return el(doc, "div", { className: "wt-fallback-box" }, [
      el(doc, "div", { className: "wt-fallback-head" }, [
        el(doc, "span", { text: `${state.copyFallbackTitle || "待复制内容"}（请按 ⌘C / Ctrl+C 手动复制）` }),
        el(doc, "button", {
          type: "button",
          className: "wt-btn wt-btn--ghost wt-btn--sm",
          text: "关闭",
          onClick: () => {
            state.copyFallbackTitle = "";
            state.copyFallbackText = "";
            renderBody();
          },
        }),
      ]),
      ta,
    ]);
  }

  function renderErrorBanners() {
    const nodes = [];
    if (state.coreError) {
      nodes.push(el(doc, "div", { className: "wt-banner is-danger" }, [
        el(doc, "div", { className: "wt-banner-body" }, [
          el(doc, "span", { text: state.coreError }),
        ]),
        el(doc, "button", {
          type: "button",
          className: "wt-btn wt-btn--sm",
          text: "重试",
          onClick: () => { void runScan({ silent: false }); },
        }),
      ]));
    }
    if (state.conflictsError) {
      nodes.push(el(doc, "div", { className: "wt-banner is-warning" }, [
        el(doc, "div", { className: "wt-banner-body" }, [
          el(doc, "span", { text: `跨会话冲突分析部分受限（已降级展示各仓库工作树）：${state.conflictsError}` }),
        ]),
        el(doc, "button", {
          type: "button",
          className: "wt-btn wt-btn--sm",
          text: "重试",
          onClick: () => { void runScan({ silent: false }); },
        }),
      ]));
    }
    if (state.pathErrors.length > 0) {
      nodes.push(el(doc, "div", { className: "wt-banner is-warning" }, [
        el(doc, "div", { className: "wt-banner-body" }, [
          el(doc, "strong", { text: `部分路径只读查询失败（${state.pathErrors.length} 项，不影响其余仓库展示）` }),
          ...state.pathErrors.map(pe => el(doc, "div", {
            className: "wt-conflict-wt-row",
          }, [
            el(doc, "span", {
              className: "wt-mono",
              text: `${pe.path} — ${pe.message}${pe.code ? ` [${pe.code}]` : ""}`,
            }),
            pe.watchedPath
              ? el(doc, "button", {
                type: "button",
                className: "wt-btn wt-btn--ghost wt-btn--sm",
                text: "移除关注",
                onClick: () => { void removeWatchedPath(pe.watchedPath); },
              })
              : null,
          ])),
        ]),
        el(doc, "button", {
          type: "button",
          className: "wt-btn wt-btn--sm",
          text: "重试",
          onClick: () => { void runScan({ silent: false }); },
        }),
      ]));
    }
    return nodes;
  }

  function renderBody() {
    if (disposed) return;
    const prevScroll = bodyEl.scrollTop;
    const prevSearchFocused = doc.activeElement && doc.activeElement.classList?.contains("wt-search-input");
    const selStart = prevSearchFocused ? doc.activeElement.selectionStart : null;
    const selEnd = prevSearchFocused ? doc.activeElement.selectionEnd : null;

    bodyEl.textContent = "";
    const wrap = el(doc, "div", { className: "wt-content-wrap" });

    if (state.loading && state.lastRefreshedAt === 0) {
      wrap.appendChild(el(doc, "div", { className: "wt-state-box" }, [
        el(doc, "span", { className: "wt-state-icon" }, [createIcon(doc, "refresh", 18, "wt-spin")]),
        el(doc, "p", { className: "wt-state-title", text: "正在巡检活跃会话与 Git Worktree…" }),
        el(doc, "p", { className: "wt-state-desc", text: "仅执行只读 git worktree list 与 status 检查，不会对仓库产生任何写操作。" }),
      ]));
      bodyEl.appendChild(wrap);
      return;
    }

    if (state.coreOffline) {
      wrap.appendChild(el(doc, "div", { className: "wt-state-box" }, [
        el(doc, "span", { className: "wt-state-icon is-danger" }, [createIcon(doc, "alertOctagon", 18)]),
        el(doc, "p", { className: "wt-state-title", text: "核心服务暂不可用" }),
        el(doc, "p", { className: "wt-state-desc", text: state.coreError || "无法连接到本地 KimiCode+ 核心，请确认核心服务运行后重试。" }),
        el(doc, "button", {
          type: "button",
          className: "wt-btn wt-btn--primary wt-btn--sm",
          text: "重新连接并巡检",
          onClick: () => { void runScan({ silent: false }); },
        }),
      ]));
      bodyEl.appendChild(wrap);
      return;
    }

    const fallbackBox = renderCopyFallbackBox();
    if (fallbackBox) wrap.appendChild(fallbackBox);

    for (const banner of renderErrorBanners()) {
      wrap.appendChild(banner);
    }

    if (state.repos.length === 0) {
      if (isCoverageLimited(state)) {
        wrap.appendChild(renderRadarSection());
      }
      const emptyInput = el(doc, "input", {
        type: "text",
        className: "wt-input wt-mono",
        placeholder: "输入本地 Git 仓库绝对路径，如 /Users/you/project",
        value: state.watchInput,
        onInput: evt => {
          state.watchInput = evt.target.value;
          state.watchInputError = "";
        },
        onKeydown: evt => {
          if (evt.key === "Enter") {
            evt.preventDefault();
            void addWatchedPath(state.watchInput);
          }
        },
      });

      const emptyDesc = state.stats.scannedSessionCount > 0
        ? `当前 ${state.stats.scannedSessionCount} 个活跃会话目录均未检测到 Git 仓库；你可以在下方添加额外关注的本地仓库路径。`
        : "当前活跃会话中未发现 Git 仓库工作目录；打开任意 Git 项目会话，或在下方添加额外关注的本地仓库路径即可开始巡检。";

      wrap.appendChild(el(doc, "div", { className: "wt-state-box" }, [
        el(doc, "span", { className: "wt-state-icon" }, [createIcon(doc, "gitFork", 18)]),
        el(doc, "p", { className: "wt-state-title", text: "暂未发现可巡检的 Git 仓库" }),
        el(doc, "p", { className: "wt-state-desc", text: emptyDesc }),
        el(doc, "div", { className: "wt-watch-form wt-empty-form" }, [
          emptyInput,
          el(doc, "button", {
            type: "button",
            className: "wt-btn wt-btn--primary wt-btn--sm",
            text: "添加关注",
            onClick: () => { void addWatchedPath(state.watchInput); },
          }),
        ]),
        state.watchInputError
          ? el(doc, "p", { className: "wt-watch-hint is-error", text: state.watchInputError })
          : null,
      ]));
      bodyEl.appendChild(wrap);
      return;
    }

    wrap.appendChild(renderRadarSection());
    wrap.appendChild(renderFilterBar());

    const reposListEl = el(doc, "div", { className: "wt-repos-list" });
    renderReposContainerInto(reposListEl);
    wrap.appendChild(reposListEl);

    bodyEl.appendChild(wrap);
    if (prevScroll > 0) {
      bodyEl.scrollTop = prevScroll;
    }
    if (prevSearchFocused) {
      const nextSearch = bodyEl.querySelector(".wt-search-input");
      if (nextSearch) {
        nextSearch.focus();
        if (selStart !== null && selEnd !== null) {
          try { nextSearch.setSelectionRange(selStart, selEnd); } catch {}
        }
      }
    }
  }

  if (ctx?.ui?.onThemeChange) {
    themeSub = ctx.ui.onThemeChange(nextTheme => {
      if (disposed) return;
      applySandboxTheme(doc, nextTheme);
    });
  }

  renderHeader();
  renderBody();

  void loadPreferences().then(() => {
    if (disposed) return;
    syncAutoRefreshTimer();
    renderHeader();
    return runScan({ silent: false });
  });

  function cleanup() {
    if (disposed) return;
    disposed = true;
    scanSeq += 1;
    if (autoRefreshTimer) {
      clearInterval(autoRefreshTimer);
      autoRefreshTimer = null;
    }
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    if (copiedResetTimer) {
      clearTimeout(copiedResetTimer);
      copiedResetTimer = null;
    }
    if (themeSub && typeof themeSub.dispose === "function") {
      try { themeSub.dispose(); } catch {}
    }
    themeSub = null;
    for (const handle of sessionSubs.values()) {
      try { handle?.dispose?.(); } catch {}
    }
    sessionSubs.clear();
    try { styleEl.remove(); } catch {}
    if (root) {
      root.textContent = "";
    }
  }

  if (ctx && typeof ctx.onDispose === "function") {
    ctx.onDispose(cleanup);
  }

  return cleanup;
}

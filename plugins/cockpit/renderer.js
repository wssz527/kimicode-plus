export const PLUGIN_ID = "kimicode-plus.cockpit";
export const COMMAND_OPEN = "kimicode-plus.cockpit.open";
export const COMMAND_TOGGLE_HUD = "kimicode-plus.cockpit.toggleHud";

const STYLE_ATTR = "data-ekdp-cockpit-style";
const STYLE_VALUE = "renderer";
const STORAGE_FLOATING_OPEN = "cockpit.floatingHudOpen";
const STORAGE_FLOATING_COLLAPSED = "cockpit.floatingHudCollapsed";

const ACTIVITY_ICON_PATH = "M22 12h-4l-3 9L9 3l-3 9H2";
const REFRESH_ICON_PATH = "M4 4v5h5M20 20v-5h-5M4 9a9 9 0 0 1 14.85-3.36L20 7M20 15a9 9 0 0 1-14.85 3.36L4 17";
const HUD_ICON_PATH = "M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6Zm8 6h6v5h-6v-5Z";
const CLOSE_ICON_PATH = "M18 6 6 18M6 6l12 12";
const EXPAND_ICON_PATH = "M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7";
const CHEVRON_UP_PATH = "m18 15-6-6-6 6";
const CHEVRON_DOWN_PATH = "m6 9 6 6 6-6";
const BACK_ICON_PATH = "M19 12H5m6-6-6 6 6 6";

const DEFAULT_SETTINGS = Object.freeze({
  stallMinutes: 8,
  pollSeconds: 6,
  hudAutoShow: false,
});

const MAX_CONCURRENT_VIEWS = 4;
const MAX_INSPECTED_SESSIONS = 18;
const IDLE_VIEW_CACHE_TTL_MS = 20000;
const CONFIRM_TIMEOUT_MS = 5000;
const SETTINGS_RELOAD_TTL_MS = 30000;

const ENDED_INTERACTION_STATUSES = new Set([
  "ended",
  "completed",
  "resolved",
  "approved",
  "rejected",
  "cancelled",
  "canceled",
  "dismissed",
  "closed",
]);

const ACTIVE_SESSION_STATES = new Set([
  "running",
  "streaming",
  "thinking",
  "working",
  "busy",
  "tool_busy",
  "tool_running",
  "executing",
  "compacting",
  "in_progress",
  "active",
]);

const ERROR_SESSION_STATES = new Set([
  "error",
  "failed",
  "failure",
  "recovering",
  "crashed",
  "disconnected",
  "rate_limited",
  "timeout",
  "timed_out",
  "stalled",
]);

const WAITING_APPROVAL_STATES = new Set([
  "waiting_approval",
  "awaiting_approval",
  "approval_pending",
  "pending_approval",
  "waiting_interaction",
  "needs_approval",
]);

const ACTIVE_TASK_STATES = new Set([
  "running",
  "pending",
  "queued",
  "started",
  "active",
  "in_progress",
  "streaming",
]);

const FAILED_TASK_STATES = new Set([
  "failed",
  "error",
  "timeout",
  "timed_out",
  "crashed",
]);

const STYLES = `
.ekdp-ck-root,
.ekdp-ck-float {
  --ck-bg: var(--ekdp-bg, var(--color-bg, #ffffff));
  --ck-bg-2: var(--ekdp-bg-secondary, var(--color-bg-secondary, #f5f5f5));
  --ck-surface: var(--ekdp-surface, var(--color-surface, #ffffff));
  --ck-elevated: var(--ekdp-surface-elevated, var(--color-surface-elevated, #ffffff));
  --ck-text: var(--ekdp-text, var(--color-text, rgba(0, 0, 0, 0.9)));
  --ck-text-2: var(--ekdp-text-secondary, var(--color-text-secondary, #626262));
  --ck-muted: var(--ekdp-text-muted, var(--color-text-muted, #686868));
  --ck-line: var(--ekdp-line, var(--color-line, rgba(0, 0, 0, 0.12)));
  --ck-border: var(--ekdp-border, var(--color-border, rgba(0, 0, 0, 0.16)));
  --ck-hover: var(--ekdp-hover, var(--color-hover, rgba(0, 0, 0, 0.05)));
  --ck-active: var(--ekdp-active, var(--color-active, rgba(0, 0, 0, 0.09)));
  --ck-accent: var(--ekdp-accent, var(--color-accent, var(--blue, #1783ff)));
  --ck-success: var(--ekdp-success, var(--color-success, #27865a));
  --ck-warning: var(--ekdp-warning, var(--color-warning, #b4761f));
  --ck-danger: var(--ekdp-danger, var(--color-danger, #c64b52));
  --ck-radius-sm: var(--ekdp-radius-sm, 6px);
  --ck-radius-md: var(--ekdp-radius-md, 8px);
  --ck-radius-lg: var(--ekdp-radius-lg, 12px);
  --ck-shadow-md: var(--ekdp-shadow-md, 0 8px 24px rgba(0, 0, 0, 0.14));
  --ck-font-ui: var(--ekdp-font-ui, var(--font-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, "PingFang SC", sans-serif));
  --ck-font-mono: var(--ekdp-font-mono, var(--font-mono, ui-monospace, "SF Mono", Menlo, Consolas, monospace));

  color: var(--ck-text);
  font-family: var(--ck-font-ui);
  font-size: 13px;
  line-height: 1.45;
  box-sizing: border-box;
}

.ekdp-ck-root *,
.ekdp-ck-float * {
  box-sizing: border-box;
}

.ekdp-ck-root[data-ekdp-scheme="dark"],
.ekdp-ck-float[data-ekdp-scheme="dark"],
html[data-color-scheme="dark"] .ekdp-ck-root,
html[data-color-scheme="dark"] .ekdp-ck-float,
.ekd-root[data-color-scheme="dark"] .ekdp-ck-root,
.ekd-root[data-color-scheme="dark"] .ekdp-ck-float {
  --ck-bg: var(--ekdp-bg, var(--color-bg, #121212));
  --ck-bg-2: var(--ekdp-bg-secondary, var(--color-bg-secondary, #1a1a1a));
  --ck-surface: var(--ekdp-surface, var(--color-surface, #1b1b1b));
  --ck-elevated: var(--ekdp-surface-elevated, var(--color-surface-elevated, #242424));
  --ck-text: var(--ekdp-text, var(--color-text, rgba(255, 255, 255, 0.88)));
  --ck-text-2: var(--ekdp-text-secondary, var(--color-text-secondary, #b4b4b4));
  --ck-muted: var(--ekdp-text-muted, var(--color-text-muted, #8f8f8f));
  --ck-line: var(--ekdp-line, var(--color-line, rgba(255, 255, 255, 0.12)));
  --ck-border: var(--ekdp-border, var(--color-border, rgba(255, 255, 255, 0.16)));
  --ck-hover: var(--ekdp-hover, var(--color-hover, rgba(255, 255, 255, 0.06)));
  --ck-active: var(--ekdp-active, var(--color-active, rgba(255, 255, 255, 0.11)));
  --ck-accent: var(--ekdp-accent, var(--color-accent, var(--blue, #1a88ff)));
  --ck-success: var(--ekdp-success, var(--color-success, #67ca8c));
  --ck-warning: var(--ekdp-warning, var(--color-warning, #e3b654));
  --ck-danger: var(--ekdp-danger, var(--color-danger, #ff8a8c));
  --ck-shadow-md: var(--ekdp-shadow-md, 0 12px 32px rgba(0, 0, 0, 0.45));
}

.ekdp-ck-root {
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  min-width: 0;
  width: 100%;
  background: var(--ck-bg);
  overflow: hidden;
}

.ekdp-ck-inner {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
  width: 100%;
  max-width: 1040px;
  margin: 0 auto;
}

.ekdp-ck-root.is-compact .ekdp-ck-inner {
  max-width: none;
}

.ekdp-ck-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--ck-line);
  background: var(--ck-bg);
  flex-shrink: 0;
  flex-wrap: wrap;
}

.ekdp-ck-root.is-compact .ekdp-ck-head {
  padding: 10px 12px;
}

.ekdp-ck-head-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.ekdp-ck-title-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: var(--ck-radius-sm);
  background: color-mix(in srgb, var(--ck-accent) 12%, transparent);
  color: var(--ck-accent);
  flex-shrink: 0;
}

.ekdp-ck-title-wrap {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.ekdp-ck-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.ekdp-ck-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--ck-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ekdp-ck-subtitle {
  margin: 0;
  font-size: 11.5px;
  color: var(--ck-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ekdp-ck-head-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.ekdp-ck-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 28px;
  padding: 0 10px;
  border-radius: var(--ck-radius-sm);
  border: 1px solid var(--ck-border);
  background: var(--ck-surface);
  color: var(--ck-text);
  font-family: var(--ck-font-ui);
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease, opacity 0.12s ease;
}

.ekdp-ck-btn:hover:not(:disabled) {
  background: var(--ck-hover);
}

.ekdp-ck-btn:active:not(:disabled) {
  background: var(--ck-active);
}

.ekdp-ck-btn:disabled {
  opacity: 0.52;
  cursor: not-allowed;
}

.ekdp-ck-btn:focus-visible,
.ekdp-ck-pill-btn:focus-visible,
.ekdp-ck-icon-btn:focus-visible,
.ekdp-ck-link-btn:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--ck-accent) 45%, transparent);
}

.ekdp-ck-btn.is-primary {
  border-color: transparent;
  background: var(--ck-accent);
  color: #ffffff;
}

.ekdp-ck-btn.is-primary:hover:not(:disabled) {
  background: color-mix(in srgb, var(--ck-accent) 88%, #000000);
}

.ekdp-ck-btn.is-approve {
  border-color: transparent;
  background: var(--ck-success);
  color: #ffffff;
}

.ekdp-ck-btn.is-approve:hover:not(:disabled) {
  background: color-mix(in srgb, var(--ck-success) 88%, #000000);
}

.ekdp-ck-btn.is-danger {
  border-color: color-mix(in srgb, var(--ck-danger) 42%, transparent);
  background: color-mix(in srgb, var(--ck-danger) 10%, transparent);
  color: var(--ck-danger);
}

.ekdp-ck-btn.is-danger:hover:not(:disabled) {
  background: color-mix(in srgb, var(--ck-danger) 18%, transparent);
}

.ekdp-ck-btn.is-danger-solid {
  border-color: transparent;
  background: var(--ck-danger);
  color: #ffffff;
}

.ekdp-ck-btn.is-danger-solid:hover:not(:disabled) {
  background: color-mix(in srgb, var(--ck-danger) 88%, #000000);
}

.ekdp-ck-btn.is-ghost {
  border-color: transparent;
  background: transparent;
  color: var(--ck-text-2);
}

.ekdp-ck-btn.is-ghost:hover:not(:disabled) {
  background: var(--ck-hover);
  color: var(--ck-text);
}

.ekdp-ck-btn.is-active {
  border-color: color-mix(in srgb, var(--ck-accent) 48%, transparent);
  background: color-mix(in srgb, var(--ck-accent) 12%, transparent);
  color: var(--ck-accent);
}

.ekdp-ck-btn.is-xs {
  height: 24px;
  padding: 0 8px;
  font-size: 11.5px;
}

.ekdp-ck-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border-radius: var(--ck-radius-sm);
  border: 1px solid transparent;
  background: transparent;
  color: var(--ck-text-2);
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 0.12s ease, color 0.12s ease;
}

.ekdp-ck-icon-btn:hover:not(:disabled) {
  background: var(--ck-hover);
  color: var(--ck-text);
}

.ekdp-ck-icon-btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

.ekdp-ck-link-btn {
  border: 0;
  padding: 0;
  background: transparent;
  color: var(--ck-accent);
  font-family: var(--ck-font-ui);
  font-size: 11.5px;
  cursor: pointer;
  text-decoration: none;
}

.ekdp-ck-link-btn:hover {
  text-decoration: underline;
}

.ekdp-ck-triage {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  padding: 12px 16px 8px;
  flex-shrink: 0;
}

.ekdp-ck-root.is-compact .ekdp-ck-triage {
  padding: 10px 12px 6px;
  gap: 6px;
}

.ekdp-ck-pill-btn {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 11px;
  border-radius: var(--ck-radius-md);
  border: 1px solid var(--ck-line);
  background: var(--ck-bg-2);
  color: var(--ck-text);
  font-family: var(--ck-font-ui);
  cursor: pointer;
  text-align: left;
  transition: border-color 0.12s ease, background-color 0.12s ease;
}

.ekdp-ck-pill-btn:hover {
  background: var(--ck-hover);
}

.ekdp-ck-pill-btn[aria-pressed="true"] {
  border-color: var(--ck-accent);
  background: color-mix(in srgb, var(--ck-accent) 9%, var(--ck-surface));
}

.ekdp-ck-pill-btn.tone-warning.has-items {
  border-color: color-mix(in srgb, var(--ck-warning) 52%, transparent);
  background: color-mix(in srgb, var(--ck-warning) 10%, var(--ck-surface));
}

.ekdp-ck-pill-btn.tone-danger.has-items {
  border-color: color-mix(in srgb, var(--ck-danger) 50%, transparent);
  background: color-mix(in srgb, var(--ck-danger) 9%, var(--ck-surface));
}

.ekdp-ck-pill-btn.tone-accent.has-items {
  border-color: color-mix(in srgb, var(--ck-accent) 44%, transparent);
  background: color-mix(in srgb, var(--ck-accent) 8%, var(--ck-surface));
}

.ekdp-ck-pill-label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 500;
  color: var(--ck-text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ekdp-ck-pill-count {
  font-size: 16px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  color: var(--ck-text);
}

.ekdp-ck-pill-btn.tone-warning.has-items .ekdp-ck-pill-count {
  color: var(--ck-warning);
}

.ekdp-ck-pill-btn.tone-danger.has-items .ekdp-ck-pill-count {
  color: var(--ck-danger);
}

.ekdp-ck-pill-btn.tone-accent.has-items .ekdp-ck-pill-count {
  color: var(--ck-accent);
}

.ekdp-ck-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--ck-muted);
  flex-shrink: 0;
}

.ekdp-ck-dot.is-warning {
  background: var(--ck-warning);
}

.ekdp-ck-dot.is-danger {
  background: var(--ck-danger);
}

.ekdp-ck-dot.is-accent {
  background: var(--ck-accent);
}

.ekdp-ck-dot.is-success {
  background: var(--ck-success);
}

.ekdp-ck-dot.is-live {
  animation: ekdp-ck-pulse 1.8s ease-in-out infinite;
}

@keyframes ekdp-ck-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.35; }
}

.ekdp-ck-banners {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 0 16px 8px;
  flex-shrink: 0;
}

.ekdp-ck-banners:empty {
  display: none;
}

.ekdp-ck-root.is-compact .ekdp-ck-banners {
  padding: 0 12px 6px;
}

.ekdp-ck-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 10px;
  border-radius: var(--ck-radius-sm);
  border: 1px solid var(--ck-line);
  background: var(--ck-bg-2);
  color: var(--ck-text-2);
  font-size: 12px;
}

.ekdp-ck-banner.is-warning {
  border-color: color-mix(in srgb, var(--ck-warning) 44%, transparent);
  background: color-mix(in srgb, var(--ck-warning) 10%, var(--ck-surface));
  color: var(--ck-warning);
}

.ekdp-ck-banner.is-danger {
  border-color: color-mix(in srgb, var(--ck-danger) 44%, transparent);
  background: color-mix(in srgb, var(--ck-danger) 10%, var(--ck-surface));
  color: var(--ck-danger);
}

.ekdp-ck-banner.is-success {
  border-color: color-mix(in srgb, var(--ck-success) 42%, transparent);
  background: color-mix(in srgb, var(--ck-success) 10%, var(--ck-surface));
  color: var(--ck-success);
}

.ekdp-ck-banner-text {
  min-width: 0;
  word-break: break-word;
}

.ekdp-ck-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 4px 16px 16px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.ekdp-ck-root.is-compact .ekdp-ck-body {
  padding: 4px 12px 12px;
  gap: 12px;
}

.ekdp-ck-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ekdp-ck-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.ekdp-ck-section-title {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--ck-text-2);
  letter-spacing: 0.01em;
}

.ekdp-ck-section-count {
  font-variant-numeric: tabular-nums;
  font-size: 11px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--ck-bg-2);
  border: 1px solid var(--ck-line);
  color: var(--ck-text-2);
}

.ekdp-ck-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ekdp-ck-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border-radius: var(--ck-radius-md);
  border: 1px solid var(--ck-line);
  border-left-width: 3px;
  background: var(--ck-surface);
  min-width: 0;
}

.ekdp-ck-card.is-approval {
  border-left-color: var(--ck-warning);
  background: color-mix(in srgb, var(--ck-warning) 3%, var(--ck-surface));
}

.ekdp-ck-card.is-stalled {
  border-left-color: var(--ck-danger);
  background: color-mix(in srgb, var(--ck-danger) 3%, var(--ck-surface));
}

.ekdp-ck-card.is-running {
  border-left-color: var(--ck-accent);
}

.ekdp-ck-card-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.ekdp-ck-card-ident {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  min-width: 0;
  flex: 1 1 auto;
}

.ekdp-ck-session-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--ck-text);
  background: transparent;
  border: 0;
  padding: 0;
  text-align: left;
  cursor: pointer;
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ekdp-ck-session-title:hover {
  color: var(--ck-accent);
  text-decoration: underline;
}

.ekdp-ck-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px;
  border-radius: 4px;
  border: 1px solid var(--ck-line);
  background: var(--ck-bg-2);
  color: var(--ck-text-2);
  font-size: 11px;
  font-weight: 500;
  line-height: 1.25;
  white-space: nowrap;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ekdp-ck-badge.is-mono {
  font-family: var(--ck-font-mono);
}

.ekdp-ck-badge.is-tabular {
  font-variant-numeric: tabular-nums;
}

.ekdp-ck-badge.is-warning {
  border-color: color-mix(in srgb, var(--ck-warning) 44%, transparent);
  background: color-mix(in srgb, var(--ck-warning) 12%, transparent);
  color: var(--ck-warning);
}

.ekdp-ck-badge.is-danger {
  border-color: color-mix(in srgb, var(--ck-danger) 44%, transparent);
  background: color-mix(in srgb, var(--ck-danger) 12%, transparent);
  color: var(--ck-danger);
}

.ekdp-ck-badge.is-accent {
  border-color: color-mix(in srgb, var(--ck-accent) 44%, transparent);
  background: color-mix(in srgb, var(--ck-accent) 12%, transparent);
  color: var(--ck-accent);
}

.ekdp-ck-badge.is-success {
  border-color: color-mix(in srgb, var(--ck-success) 44%, transparent);
  background: color-mix(in srgb, var(--ck-success) 12%, transparent);
  color: var(--ck-success);
}

.ekdp-ck-timer {
  font-size: 11.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--ck-text-2);
  white-space: nowrap;
  flex-shrink: 0;
}

.ekdp-ck-card.is-approval .ekdp-ck-timer {
  color: var(--ck-warning);
}

.ekdp-ck-card.is-stalled .ekdp-ck-timer {
  color: var(--ck-danger);
}

.ekdp-ck-detail-box {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 7px 9px;
  border-radius: var(--ck-radius-sm);
  border: 1px solid var(--ck-line);
  background: var(--ck-bg-2);
  min-width: 0;
}

.ekdp-ck-tool-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.ekdp-ck-summary {
  margin: 0;
  font-family: var(--ck-font-mono);
  font-size: 11.5px;
  line-height: 1.45;
  color: var(--ck-text);
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 76px;
  overflow: hidden;
}

.ekdp-ck-summary.is-expanded {
  max-height: 280px;
  overflow-y: auto;
}

.ekdp-ck-reason {
  margin: 0;
  font-size: 12px;
  color: var(--ck-text-2);
  word-break: break-word;
}

.ekdp-ck-meta-strip {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.ekdp-ck-context-wrap {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.ekdp-ck-context-bar {
  width: 52px;
  height: 4px;
  border-radius: 999px;
  background: var(--ck-line);
  overflow: hidden;
  flex-shrink: 0;
}

.ekdp-ck-context-fill {
  height: 100%;
  border-radius: 999px;
  background: var(--ck-accent);
}

.ekdp-ck-context-fill.is-warn {
  background: var(--ck-warning);
}

.ekdp-ck-context-fill.is-high {
  background: var(--ck-danger);
}

.ekdp-ck-subtasks {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding-top: 2px;
}

.ekdp-ck-subtask-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 8px;
  border-radius: var(--ck-radius-sm);
  border: 1px solid var(--ck-line);
  background: var(--ck-bg-2);
  min-width: 0;
}

.ekdp-ck-subtask-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1 1 auto;
}

.ekdp-ck-subtask-title {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--ck-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ekdp-ck-subtask-meta {
  font-size: 11px;
  color: var(--ck-muted);
  font-variant-numeric: tabular-nums;
}

.ekdp-ck-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.ekdp-ck-card-error {
  margin: 0;
  font-size: 11.5px;
  color: var(--ck-danger);
  word-break: break-word;
}

.ekdp-ck-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 28px 18px;
  border-radius: var(--ck-radius-md);
  border: 1px dashed var(--ck-border);
  background: var(--ck-bg-2);
  text-align: center;
}

.ekdp-ck-state-title {
  margin: 0;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ck-text);
}

.ekdp-ck-state-desc {
  margin: 0;
  font-size: 12px;
  color: var(--ck-muted);
  font-variant-numeric: tabular-nums;
  max-width: 420px;
}

.ekdp-ck-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 16px;
  border-top: 1px solid var(--ck-line);
  background: var(--ck-bg);
  color: var(--ck-muted);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
  flex-wrap: wrap;
}

.ekdp-ck-root.is-compact .ekdp-ck-foot {
  padding: 7px 12px;
}

/* --- Native Always-on-Top Mini HUD Surface ------------------------------- */

.ekdp-ck-root.is-hud {
  background: var(--ck-surface);
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

.ekdp-ck-hud-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: 36px;
  padding: 0 8px 0 10px;
  border-bottom: 1px solid var(--ck-line);
  background: var(--ck-bg-2);
  -webkit-app-region: drag;
  user-select: none;
  flex-shrink: 0;
}

.ekdp-ck-hud-drag {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex: 0 1 auto;
}

.ekdp-ck-hud-brand {
  font-size: 12px;
  font-weight: 600;
  color: var(--ck-text);
  white-space: nowrap;
}

.ekdp-ck-hud-nodrag {
  -webkit-app-region: no-drag;
}

.ekdp-ck-hud-pills {
  display: flex;
  align-items: center;
  gap: 5px;
  -webkit-app-region: no-drag;
}

.ekdp-ck-hud-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 7px;
  border-radius: 999px;
  border: 1px solid var(--ck-line);
  background: var(--ck-surface);
  color: var(--ck-text-2);
  font-size: 11.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.ekdp-ck-hud-pill.is-warning {
  border-color: color-mix(in srgb, var(--ck-warning) 52%, transparent);
  background: color-mix(in srgb, var(--ck-warning) 14%, var(--ck-surface));
  color: var(--ck-warning);
}

.ekdp-ck-hud-pill.is-danger {
  border-color: color-mix(in srgb, var(--ck-danger) 50%, transparent);
  background: color-mix(in srgb, var(--ck-danger) 14%, var(--ck-surface));
  color: var(--ck-danger);
}

.ekdp-ck-hud-pill.is-accent {
  border-color: color-mix(in srgb, var(--ck-accent) 46%, transparent);
  background: color-mix(in srgb, var(--ck-accent) 12%, var(--ck-surface));
  color: var(--ck-accent);
}

.ekdp-ck-hud-controls {
  display: flex;
  align-items: center;
  gap: 2px;
  -webkit-app-region: no-drag;
}

.ekdp-ck-hud-body {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 6px;
  padding: 8px 10px;
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  -webkit-app-region: no-drag;
}

.ekdp-ck-hud-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.ekdp-ck-hud-info {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  flex: 1 1 auto;
}

.ekdp-ck-hud-title-line {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.ekdp-ck-hud-session {
  font-size: 12px;
  font-weight: 600;
  color: var(--ck-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ekdp-ck-hud-snippet {
  font-family: var(--ck-font-mono);
  font-size: 11px;
  color: var(--ck-text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ekdp-ck-hud-btns {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
}

.ekdp-ck-hud-calm {
  font-size: 12px;
  color: var(--ck-muted);
  display: flex;
  align-items: center;
  gap: 6px;
}

/* --- In-App Bottom-Right Collapsible Floating Mini HUD ------------------- */

.ekdp-ck-float {
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: 9010;
  pointer-events: auto;
  max-width: min(440px, calc(100vw - 32px));
}

.ekdp-ck-float-card {
  display: flex;
  flex-direction: column;
  border-radius: var(--ck-radius-lg);
  border: 1px solid var(--ck-border);
  background: var(--ck-elevated);
  box-shadow: var(--ck-shadow-md);
  overflow: hidden;
}

.ekdp-ck-float-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px 6px 10px;
  background: var(--ck-bg-2);
}

.ekdp-ck-float-card.is-expanded .ekdp-ck-float-bar {
  border-bottom: 1px solid var(--ck-line);
}

.ekdp-ck-float-left {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.ekdp-ck-float-body {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 9px 10px;
  background: var(--ck-surface);
}

.ekdp-ck-float-mode-note {
  font-size: 11px;
  color: var(--ck-muted);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

@container (max-width: 440px) {
  .ekdp-ck-triage {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .ekdp-ck-pill-btn {
    padding: 7px 8px;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
  }
  .ekdp-ck-card-top {
    flex-direction: column;
    gap: 4px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ekdp-ck-dot.is-live {
    animation: none;
  }
  .ekdp-ck-btn,
  .ekdp-ck-pill-btn,
  .ekdp-ck-icon-btn {
    transition: none;
  }
}
`;

function clampNumber(value, min, max, fallback) {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function normalizeSettings(raw) {
  const input = raw && typeof raw === "object" ? raw : {};
  return {
    stallMinutes: clampNumber(input.stallMinutes, 2, 120, DEFAULT_SETTINGS.stallMinutes),
    pollSeconds: clampNumber(input.pollSeconds, 3, 60, DEFAULT_SETTINGS.pollSeconds),
    hudAutoShow: Boolean(input.hudAutoShow),
  };
}

function errorText(cause) {
  if (!cause) return "未知错误";
  if (typeof cause === "string") return cause;
  if (cause instanceof Error && cause.message) return cause.message;
  if (typeof cause === "object" && typeof cause.message === "string" && cause.message) {
    return cause.message;
  }
  return String(cause);
}

function isCoreDisconnectedError(cause) {
  const code = typeof cause?.code === "string" ? cause.code.toUpperCase() : "";
  const status = typeof cause?.status === "number" ? cause.status : 0;
  const msg = errorText(cause).toLowerCase();
  if (
    code === "PLUGIN_CORE_UNAVAILABLE"
    || code === "CORE_UNAVAILABLE"
    || code === "ECONNREFUSED"
    || code === "NETWORK_ERROR"
    || status === 503
    || status === 502
  ) {
    return true;
  }
  return (
    msg.includes("尚未就绪")
    || msg.includes("未连接")
    || msg.includes("failed to fetch")
    || msg.includes("networkerror")
    || msg.includes("econnrefused")
    || msg.includes("connection refused")
    || msg.includes("socket")
  );
}

function parseTimestampMs(raw) {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return raw < 1e12 ? raw * 1000 : raw;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return 0;
    const numeric = Number(trimmed);
    if (Number.isFinite(numeric) && numeric > 0) {
      return numeric < 1e12 ? numeric * 1000 : numeric;
    }
    const parsed = Date.parse(trimmed);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

export function shortWorkdir(cwd) {
  const raw = typeof cwd === "string" ? cwd.trim() : "";
  if (!raw) return "";
  const normalized = raw.replace(/\\/g, "/").replace(/\/+$/, "");
  if (!normalized) return raw;
  const parts = normalized.split("/").filter(Boolean);
  if (parts.length <= 2) return normalized;
  return `${parts[parts.length - 2]}/${parts[parts.length - 1]}`;
}

export function formatDuration(ms) {
  const safe = Number.isFinite(ms) ? Math.max(0, Math.floor(ms / 1000)) : 0;
  if (safe < 60) return `${safe}s`;
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hours > 0) {
    return `${hours}h ${String(mins).padStart(2, "0")}m`;
  }
  return `${mins}m ${String(secs).padStart(2, "0")}s`;
}

export function formatTokens(count) {
  const n = Number(count);
  if (!Number.isFinite(n) || n < 0) return "";
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return String(Math.round(n));
}

function formatClock(ms) {
  if (!ms) return "--:--:--";
  const d = new Date(ms);
  const pad = v => String(v).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function truncateText(text, maxLen = 280) {
  const raw = typeof text === "string" ? text.trim() : "";
  if (!raw) return "";
  if (raw.length <= maxLen) return raw;
  return `${raw.slice(0, maxLen - 1)}…`;
}

function stringifyDisplayValue(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    const parts = value.map(item => stringifyDisplayValue(item)).filter(Boolean);
    return parts.join(" · ");
  }
  if (typeof value === "object") {
    for (const key of ["command", "cmd", "path", "file_path", "filePath", "url", "query", "pattern", "summary", "text", "detail", "description"]) {
      if (typeof value[key] === "string" && value[key].trim()) {
        return value[key].trim();
      }
    }
    try {
      return JSON.stringify(value);
    } catch {
      return "";
    }
  }
  return "";
}

function firstNonEmptyString(...values) {
  for (const val of values) {
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return "";
}

function normalizeListResponse(raw) {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === "object") {
    if (Array.isArray(raw.items)) return raw.items;
    if (Array.isArray(raw.sessions)) return raw.sessions;
    if (Array.isArray(raw.data)) return raw.data;
  }
  return [];
}

function normalizeTaskListResponse(raw) {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === "object") {
    if (Array.isArray(raw.tasks)) return raw.tasks;
    if (Array.isArray(raw.items)) return raw.items;
    if (Array.isArray(raw.data)) return raw.data;
  }
  return [];
}

const NON_ID_INTERACTION_KINDS = new Set(["none", "approval", "question", "null", "undefined"]);

function cleanInteractionId(...values) {
  for (const raw of values) {
    const text = firstNonEmptyString(raw);
    if (text && !NON_ID_INTERACTION_KINDS.has(text.toLowerCase())) {
      return text;
    }
  }
  return "";
}

function parsePendingInteraction(...values) {
  for (const raw of values) {
    const text = firstNonEmptyString(raw);
    if (!text) continue;
    const lower = text.toLowerCase();
    if (lower === "none" || lower === "null" || lower === "undefined") {
      return { active: false, explicitNone: true, kind: "", id: "" };
    }
    if (lower === "approval" || lower === "question") {
      return { active: true, explicitNone: false, kind: lower, id: "" };
    }
    return { active: true, explicitNone: false, kind: "approval", id: text };
  }
  return { active: false, explicitNone: false, kind: "", id: "" };
}

const APPROVAL_ARRAY_KEYS = ["approvals", "pendingApprovals", "pending_approvals", "pendingInteractions", "pending_interactions", "interactions"];
const APPROVAL_SINGLE_KEYS = ["pendingApproval", "pending_approval", "approvalPending", "approval_pending", "pendingInteractionObj"];

function viewHasExplicitApprovalSchema(view) {
  if (!view || typeof view !== "object") return false;
  if (APPROVAL_ARRAY_KEYS.some(k => Array.isArray(view[k]) || Array.isArray(view.session?.[k]))) {
    return true;
  }
  if (
    view.approvalPending === false
    || view.approval_pending === false
    || view.session?.approvalPending === false
    || view.session?.approval_pending === false
  ) {
    return true;
  }
  const pending = parsePendingInteraction(view.session?.pending_interaction, view.session?.pendingInteraction);
  return pending.explicitNone;
}

function viewHasActiveApprovals(view) {
  if (!view || typeof view !== "object") return false;
  for (const src of [view, view.session].filter(Boolean)) {
    for (const key of APPROVAL_ARRAY_KEYS) {
      const list = src[key];
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (typeof item === "string" && item.trim()) return true;
        if (item && typeof item === "object" && !isInteractionEnded(item)) return true;
      }
    }
    for (const key of APPROVAL_SINGLE_KEYS) {
      const val = src[key];
      if (!val) continue;
      if (typeof val === "object" && !Array.isArray(val) && !isInteractionEnded(val)) return true;
      if (typeof val === "string" && val.trim()) return true;
    }
  }
  const pending = parsePendingInteraction(view.session?.pending_interaction, view.session?.pendingInteraction);
  if (pending.active) return true;
  if (
    pending.explicitNone
    || view.approvalPending === false
    || view.approval_pending === false
    || view.session?.approvalPending === false
    || view.session?.approval_pending === false
  ) {
    return false;
  }
  const st = firstNonEmptyString(view.session?.status, view.session?.activity).toLowerCase();
  return WAITING_APPROVAL_STATES.has(st);
}

function collectLiveViewInteractionIds(view) {
  const ids = new Set();
  if (!view || typeof view !== "object") return ids;
  for (const src of [view, view.session].filter(Boolean)) {
    for (const key of APPROVAL_ARRAY_KEYS) {
      const list = src[key];
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (typeof item === "string" && item.trim()) {
          ids.add(item.trim());
        } else if (item && typeof item === "object" && !isInteractionEnded(item)) {
          const id = cleanInteractionId(item.interactionId, item.interaction_id, item.id, item.approvalId, item.approval_id);
          if (id) ids.add(id);
        }
      }
    }
    for (const key of APPROVAL_SINGLE_KEYS) {
      const val = src[key];
      if (!val) continue;
      if (typeof val === "object" && !Array.isArray(val) && !isInteractionEnded(val)) {
        const id = cleanInteractionId(val.interactionId, val.interaction_id, val.id, val.approvalId, val.approval_id);
        if (id) ids.add(id);
      } else if (typeof val === "string" && val.trim()) {
        ids.add(val.trim());
      }
    }
  }
  const pending = parsePendingInteraction(view.session?.pending_interaction, view.session?.pendingInteraction);
  if (pending.active && pending.id) ids.add(pending.id);
  return ids;
}

function stripApprovalsFromView(view, targetInteractionId = null) {
  if (!view || typeof view !== "object") return view;
  const target = targetInteractionId ? String(targetInteractionId).trim() : "";
  const matchesTarget = item => {
    if (!target) return true;
    if (typeof item === "string") return item.trim() === target;
    if (item && typeof item === "object") {
      const id = cleanInteractionId(item.interactionId, item.interaction_id, item.id, item.approvalId, item.approval_id);
      return id === target;
    }
    return false;
  };
  const cleanSrc = src => {
    if (!src || typeof src !== "object") return src;
    const copy = { ...src };
    for (const key of APPROVAL_ARRAY_KEYS) {
      if (Array.isArray(copy[key])) {
        copy[key] = target ? copy[key].filter(item => !matchesTarget(item)) : [];
      }
    }
    for (const key of APPROVAL_SINGLE_KEYS) {
      if (copy[key] && matchesTarget(copy[key])) {
        copy[key] = null;
      }
    }
    return copy;
  };
  const next = cleanSrc(view);
  if (next.session && typeof next.session === "object") {
    next.session = cleanSrc(next.session);
  }
  const stillLive = collectLiveViewInteractionIds(next);
  if (!target || stillLive.size === 0) {
    next.approvalPending = false;
    next.approval_pending = false;
    if (next.session && typeof next.session === "object") {
      next.session.approvalPending = false;
      next.session.approval_pending = false;
      next.session.pending_interaction = "none";
      next.session.pendingInteraction = "none";
      if (WAITING_APPROVAL_STATES.has(firstNonEmptyString(next.session.status).toLowerCase())) {
        next.session.status = "idle";
      }
      if (WAITING_APPROVAL_STATES.has(firstNonEmptyString(next.session.activity).toLowerCase())) {
        next.session.activity = "idle";
      }
    }
  } else if (next.session && typeof next.session === "object") {
    const p = parsePendingInteraction(next.session.pending_interaction, next.session.pendingInteraction);
    if (p.id && p.id === target) {
      next.session.pending_interaction = "none";
      next.session.pendingInteraction = "none";
    }
  }
  return next;
}

function normalizeSessionItem(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = firstNonEmptyString(raw.id, raw.session_id, raw.sessionId);
  if (!id) return null;
  const status = firstNonEmptyString(raw.status, raw.state).toLowerCase();
  const activity = firstNonEmptyString(raw.activity, raw.phase).toLowerCase();
  const cwd = firstNonEmptyString(raw.cwd, raw.workspace, raw.workdir);
  const model = firstNonEmptyString(
    raw.model,
    raw.agent_config?.model,
    raw.agentConfig?.model,
    raw.agent?.model,
  );
  const updatedAtMs = parseTimestampMs(
    raw.updated_at ?? raw.updatedAt ?? raw.last_activity ?? raw.lastActivity ?? raw.lastTouched ?? raw.created_at ?? raw.createdAt,
  );
  const rawUsage = raw.usage && typeof raw.usage === "object" ? raw.usage : null;
  const contextTokens = Number(rawUsage?.context_tokens ?? rawUsage?.contextTokens);
  const contextLimit = Number(rawUsage?.context_limit ?? rawUsage?.contextLimit);
  const usage = Number.isFinite(contextTokens) && contextTokens >= 0
    ? {
        contextTokens,
        contextLimit: Number.isFinite(contextLimit) && contextLimit > 0 ? contextLimit : 0,
        percent: Number.isFinite(contextLimit) && contextLimit > 0
          ? Math.min(100, Math.round((contextTokens / contextLimit) * 100))
          : null,
      }
    : null;

  const pendingInfo = parsePendingInteraction(raw.pending_interaction, raw.pendingInteraction);

  return {
    id,
    title: firstNonEmptyString(raw.title, raw.name) || `会话 ${id.slice(0, 8)}`,
    cwd,
    cwdShort: shortWorkdir(cwd),
    model,
    status,
    activity,
    archived: Boolean(raw.archived),
    busy: Boolean(raw.busy),
    mainTurnActive: Boolean(raw.main_turn_active ?? raw.mainTurnActive),
    pendingInteraction: pendingInfo.active ? (pendingInfo.id || pendingInfo.kind) : "",
    pendingInteractionKind: pendingInfo.kind,
    pendingInteractionId: pendingInfo.id,
    hasPendingInteraction: pendingInfo.active,
    lastTurnReason: firstNonEmptyString(raw.last_turn_reason, raw.lastTurnReason),
    updatedAtMs,
    usage,
    raw,
  };
}

function isInteractionEnded(item) {
  if (!item || typeof item !== "object") return false;
  const status = firstNonEmptyString(item.status, item.state, item.resolution).toLowerCase();
  if (status && ENDED_INTERACTION_STATUSES.has(status)) return true;
  if (item.resolved === true || item.ended === true || item.completed === true) return true;
  return false;
}

function parseApprovalObject(item, session, activityHint, firstSeenMap, nowMs) {
  if (!item || typeof item !== "object" || isInteractionEnded(item)) return null;
  const req = item.request && typeof item.request === "object" ? item.request : {};
  const interactionId = cleanInteractionId(
    item.interactionId,
    item.interaction_id,
    item.id,
    item.approvalId,
    item.approval_id,
  );
  const isQuestion = item.kind === "question"
    || (Array.isArray(item.questions) && item.questions.length > 0)
    || (Array.isArray(req.questions) && req.questions.length > 0);

  const toolName = firstNonEmptyString(
    item.toolName,
    item.tool_name,
    item.tool,
    req.tool_name,
    req.toolName,
    req.action,
    item.action,
    activityHint?.toolName,
    isQuestion ? "交互提问" : "",
    item.title,
  ) || "待审批操作";

  const firstQuestion = Array.isArray(item.questions) && item.questions[0]
    ? item.questions[0].question || item.questions[0].header || ""
    : (Array.isArray(req.questions) && req.questions[0]
        ? req.questions[0].question || req.questions[0].header || ""
        : "");

  const summary = firstNonEmptyString(
    item.command,
    item.detail,
    item.description,
    item.summary,
    stringifyDisplayValue(req.tool_input_display),
    stringifyDisplayValue(item.tool_input_display),
    stringifyDisplayValue(item.input),
    stringifyDisplayValue(item.args),
    stringifyDisplayValue(item.params),
    firstQuestion,
    item.title !== toolName ? item.title : "",
  );

  const seenKey = `${session.id}:${interactionId || toolName}`;
  const explicitTs = parseTimestampMs(
    item.createdAt ?? item.created_at ?? item.requestedAt ?? item.requested_at ?? item.at ?? item.timestamp,
  );
  let waitingSinceMs = explicitTs || activityHint?.sinceMs || 0;
  if (!waitingSinceMs && firstSeenMap) {
    if (!firstSeenMap.has(seenKey)) {
      firstSeenMap.set(seenKey, session.updatedAtMs && session.updatedAtMs <= nowMs ? session.updatedAtMs : nowMs);
    }
    waitingSinceMs = firstSeenMap.get(seenKey);
  }
  if (!waitingSinceMs) waitingSinceMs = session.updatedAtMs || nowMs;

  return {
    key: seenKey,
    sessionId: session.id,
    sessionTitle: session.title,
    cwd: session.cwd,
    cwdShort: session.cwdShort,
    model: session.model,
    interactionId,
    kind: isQuestion ? "question" : "approval",
    toolName,
    summary: summary || "请在确认操作内容后批准或拒绝",
    waitingSinceMs,
    waitingMs: Math.max(0, nowMs - waitingSinceMs),
    canDirectApprove: Boolean(interactionId) && !isQuestion,
  };
}

export function extractPendingApprovals(session, view, activityHint, firstSeenMap, nowMs = Date.now(), viewFetchedAt = 0) {
  const results = [];
  const seenIds = new Set();
  const allEndedReceivedMs = Number(activityHint?.allEndedReceivedMs) || 0;
  const endedByAllSinceView = allEndedReceivedMs > 0 && (!viewFetchedAt || allEndedReceivedMs >= viewFetchedAt);
  const isEndedInHint = interactionId => {
    if (!interactionId || !activityHint?.endedIds) return false;
    const entry = activityHint.endedIds.get(interactionId);
    if (!entry) return false;
    const endedReceived = typeof entry === "number" ? entry : (Number(entry.receivedAtMs) || Number(entry.endedAtMs) || 0);
    return !viewFetchedAt || endedReceived >= viewFetchedAt;
  };
  const push = (candidate, { fromLiveHint = false } = {}) => {
    if (!candidate) return;
    if (!fromLiveHint) {
      if (endedByAllSinceView) return;
      if (candidate.interactionId && isEndedInHint(candidate.interactionId)) return;
    }
    const dedupeKey = candidate.interactionId ? `id:${candidate.interactionId}` : `key:${candidate.key}`;
    if (seenIds.has(dedupeKey)) return;
    seenIds.add(dedupeKey);
    results.push(candidate);
  };

  const viewAuthoritative = viewHasExplicitApprovalSchema(view);
  const viewPendingInfo = view?.session
    ? parsePendingInteraction(view.session.pending_interaction, view.session.pendingInteraction)
    : { active: false, explicitNone: false, kind: "", id: "" };
  const sessionPendingExplicitNone = Boolean(
    session?.raw
    && parsePendingInteraction(session.raw.pending_interaction, session.raw.pendingInteraction).explicitNone,
  );
  const viewExplicitlyCleared = Boolean(
    viewAuthoritative
    && !viewHasActiveApprovals(view)
    && (viewPendingInfo.explicitNone
      || view?.approvalPending === false
      || view?.approval_pending === false
      || view?.session?.approvalPending === false
      || view?.session?.approval_pending === false
      || APPROVAL_ARRAY_KEYS.some(k => Array.isArray(view?.[k]) || Array.isArray(view?.session?.[k]))),
  );

  // When sessions.view provides an authoritative approval schema, do not merge
  // stale approval fields left on sessions.list (session.raw).
  const sources = viewAuthoritative
    ? [view, view?.session].filter(Boolean)
    : [view, view?.session, session?.raw].filter(Boolean);

  for (const src of sources) {
    for (const key of APPROVAL_ARRAY_KEYS) {
      const list = src[key];
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (typeof item === "string" && item.trim()) {
          push(parseApprovalObject({ id: item.trim() }, session, activityHint, firstSeenMap, nowMs));
        } else {
          push(parseApprovalObject(item, session, activityHint, firstSeenMap, nowMs));
        }
      }
    }
    for (const key of APPROVAL_SINGLE_KEYS) {
      const val = src[key];
      if (!val) continue;
      if (typeof val === "object" && !Array.isArray(val)) {
        push(parseApprovalObject(val, session, activityHint, firstSeenMap, nowMs));
      } else if (typeof val === "string" && val.trim()) {
        push(parseApprovalObject({ id: val.trim() }, session, activityHint, firstSeenMap, nowMs));
      }
    }
  }

  if (activityHint?.pending && activityHint.pending.size > 0) {
    for (const [interactionId, info] of activityHint.pending.entries()) {
      const publishedMs = Number(info?.publishedMs) || 0;
      const receivedMs = Number(info?.receivedMs) || Number(info?.sinceMs) || 0;
      const endedEntry = activityHint.endedIds?.get(interactionId);
      if (endedEntry) {
        const endedAt = typeof endedEntry === "number" ? endedEntry : (Number(endedEntry.endedAtMs) || 0);
        const endedRecv = typeof endedEntry === "number" ? endedEntry : (Number(endedEntry.receivedAtMs) || 0);
        if (publishedMs > 0 ? publishedMs <= endedAt : receivedMs <= endedRecv) continue;
      }
      if (viewExplicitlyCleared) {
        // Require a publish-side timestamp strictly newer than the authoritative
        // view fetch so late-delivered SSE frames from before the clear cannot
        // resurrect an already-resolved approval.
        if (!(publishedMs > 0 && viewFetchedAt > 0 && publishedMs > viewFetchedAt)) continue;
      } else if (!view && sessionPendingExplicitNone && !WAITING_APPROVAL_STATES.has(session?.status) && !WAITING_APPROVAL_STATES.has(session?.activity)) {
        if (!(publishedMs > 0 && session?.updatedAtMs > 0 && publishedMs > session.updatedAtMs)) continue;
      }
      push(parseApprovalObject({
        id: interactionId,
        kind: info.kind,
        toolName: info.toolName,
        createdAt: info.sinceMs,
      }, session, info, firstSeenMap, nowMs), { fromLiveHint: true });
    }
  }

  if (results.length === 0) {
    const pendingInfo = view?.session && (view.session.pending_interaction !== undefined || view.session.pendingInteraction !== undefined)
      ? viewPendingInfo
      : parsePendingInteraction(session.pendingInteraction);
    const isPendingQuestion = pendingInfo.kind === "question";
    const pendingId = pendingInfo.id || (!viewAuthoritative ? (session.pendingInteractionId || "") : "");
    const viewStatus = firstNonEmptyString(view?.session?.status, view?.session?.activity).toLowerCase();
    const hasApprovalFlag = (viewExplicitlyCleared || endedByAllSinceView || (pendingId && isEndedInHint(pendingId)))
      ? false
      : Boolean(
          pendingInfo.active
          || (!viewAuthoritative && session.hasPendingInteraction)
          || (!viewAuthoritative && (session.raw?.approvalPending === true || session.raw?.approval_pending === true))
          || view?.approvalPending === true
          || WAITING_APPROVAL_STATES.has(view?.session ? viewStatus : session.status)
          || WAITING_APPROVAL_STATES.has(view?.session ? viewStatus : session.activity),
        );
    if (hasApprovalFlag) {
      push(parseApprovalObject({
        id: pendingId,
        kind: isPendingQuestion ? "question" : "approval",
        toolName: activityHint?.toolName || (isPendingQuestion ? "交互提问" : "待审批操作"),
        detail: isPendingQuestion
          ? "会话存在待回答的交互提问，请跳转会话处理"
          : "会话处于等待审批状态，请刷新同步交互详情或跳转会话处理",
      }, session, activityHint, firstSeenMap, nowMs));
    }
  }

  return results;
}

function normalizeTaskItem(raw, sessionId, nowMs) {
  if (!raw || typeof raw !== "object") return null;
  const taskId = firstNonEmptyString(raw.task_id, raw.taskId, raw.id);
  if (!taskId) return null;
  const status = firstNonEmptyString(raw.status, raw.state).toLowerCase();
  const outcome = firstNonEmptyString(raw.outcome).toLowerCase();
  const startedAtMs = parseTimestampMs(raw.started_at ?? raw.startedAt ?? raw.created_at ?? raw.createdAt);
  const endedAtMs = parseTimestampMs(raw.ended_at ?? raw.endedAt);
  const active = ACTIVE_TASK_STATES.has(status) && !endedAtMs;
  const failed = FAILED_TASK_STATES.has(status) || FAILED_TASK_STATES.has(outcome) || Boolean(firstNonEmptyString(raw.error));
  const elapsedMs = startedAtMs ? Math.max(0, (endedAtMs || nowMs) - startedAtMs) : 0;

  return {
    taskId,
    sessionId: firstNonEmptyString(raw.session_id, raw.sessionId, sessionId),
    agentId: firstNonEmptyString(raw.agent_id, raw.agentId, raw.child_agent_id, raw.childAgentId) || "main",
    kind: firstNonEmptyString(raw.kind) || "task",
    status: status || "unknown",
    outcome,
    phase: firstNonEmptyString(raw.phase),
    description: firstNonEmptyString(raw.description, raw.command, raw.result_summary, raw.resultSummary, raw.state_reason, raw.stateReason) || `任务 ${taskId.slice(0, 8)}`,
    command: firstNonEmptyString(raw.command),
    error: firstNonEmptyString(raw.error),
    startedAtMs,
    endedAtMs,
    elapsedMs,
    active,
    failed,
  };
}

function mergeSessionTasks(sessionId, view, extraTasks, activityHint, nowMs) {
  const byId = new Map();
  const ingest = list => {
    if (!Array.isArray(list)) return;
    for (const raw of list) {
      const task = normalizeTaskItem(raw, sessionId, nowMs);
      if (!task) continue;
      const prev = byId.get(task.taskId);
      if (!prev) {
        byId.set(task.taskId, task);
      } else {
        byId.set(task.taskId, {
          ...prev,
          ...task,
          description: task.description && !task.description.startsWith("任务 ") ? task.description : prev.description,
          startedAtMs: task.startedAtMs || prev.startedAtMs,
        });
      }
    }
  };
  ingest(view?.tasks);
  ingest(extraTasks);
  if (activityHint?.tasks && activityHint.tasks.size > 0) {
    ingest(Array.from(activityHint.tasks.values()));
  }
  return Array.from(byId.values());
}

function isReasonAnError(reason) {
  const lower = String(reason || "").toLowerCase();
  if (!lower) return false;
  return (
    lower.includes("error")
    || lower.includes("fail")
    || lower.includes("timeout")
    || lower.includes("429")
    || lower.includes("rate_limit")
    || lower.includes("crash")
    || lower.includes("exception")
  );
}

function detectSessionError(session, view, activityHint, isRunningNow) {
  const viewStatus = firstNonEmptyString(view?.session?.status, view?.agent?.status).toLowerCase();
  const viewActivity = firstNonEmptyString(view?.session?.activity).toLowerCase();
  if (session.status === "recovering" || session.activity === "recovering" || viewStatus === "recovering" || viewActivity === "recovering") {
    return { kind: "recovering", label: "恢复中", reason: "会话正在从异常中断恢复，如持续停滞可尝试中止回合" };
  }
  if (ERROR_SESSION_STATES.has(session.status) || ERROR_SESSION_STATES.has(session.activity) || ERROR_SESSION_STATES.has(viewStatus)) {
    const code = firstNonEmptyString(session.raw?.errorCode, session.raw?.error, view?.turnsError);
    return { kind: "error", label: "报错中断", reason: code || `会话状态异常（${session.status || viewStatus || session.activity}）` };
  }
  if (typeof view?.turnsError === "string" && view.turnsError.trim()) {
    return { kind: "error", label: "报错中断", reason: view.turnsError.trim() };
  }

  const turns = Array.isArray(view?.turns) ? view.turns : [];
  if (turns.length > 0 && !isRunningNow) {
    const latestTurn = turns[turns.length - 1];
    const turnErr = latestTurn?.error;
    const turnOutcome = firstNonEmptyString(latestTurn?.outcome, latestTurn?.status, latestTurn?.end_reason).toLowerCase();
    if (turnErr && (turnErr.message || turnErr.code)) {
      const parts = [turnErr.code, turnErr.message].filter(Boolean);
      return { kind: "error", label: "报错中断", reason: parts.join("：") };
    }
    if (turnOutcome === "failed" || turnOutcome === "error" || turnOutcome === "timeout" || turnOutcome === "rate_limited") {
      return { kind: "error", label: "报错中断", reason: `最近回合结束异常（${turnOutcome}）` };
    }
  }

  const messages = Array.isArray(view?.messages) ? view.messages : [];
  if (messages.length > 0 && !isRunningNow) {
    const lastMsg = messages[messages.length - 1];
    if (lastMsg?.role === "error" || lastMsg?.errorCode) {
      const msg = firstNonEmptyString(lastMsg.text, lastMsg.errorCode) || "最近消息包含错误";
      return { kind: "error", label: "报错中断", reason: truncateText(msg, 180) };
    }
  }

  if (!isRunningNow && isReasonAnError(session.lastTurnReason)) {
    return { kind: "error", label: "报错中断", reason: `最近回合异常：${session.lastTurnReason}` };
  }

  if (!isRunningNow && activityHint?.lastError) {
    return { kind: "error", label: "报错中断", reason: activityHint.lastError };
  }

  return null;
}

function resolveLastProgressMs(session, view, activityHint, runningSinceMap, nowMs) {
  const candidates = [
    session.updatedAtMs,
    parseTimestampMs(view?.session?.updated_at ?? view?.session?.updatedAt),
    activityHint?.lastActivityMs || 0,
  ];
  const turns = Array.isArray(view?.turns) ? view.turns : [];
  if (turns.length > 0) {
    const lastTurn = turns[turns.length - 1];
    candidates.push(parseTimestampMs(lastTurn?.ended_at ?? lastTurn?.started_at));
    const steps = Array.isArray(lastTurn?.steps) ? lastTurn.steps : [];
    if (steps.length > 0) {
      const lastStep = steps[steps.length - 1];
      candidates.push(parseTimestampMs(lastStep?.ended_at ?? lastStep?.started_at));
    }
  }
  const messages = Array.isArray(view?.messages) ? view.messages : [];
  if (messages.length > 0) {
    candidates.push(parseTimestampMs(messages[messages.length - 1]?.at));
  }
  const latest = Math.max(0, ...candidates.filter(v => Number.isFinite(v) && v > 0));
  if (latest > 0) return latest;
  if (runningSinceMap) {
    if (!runningSinceMap.has(session.id)) runningSinceMap.set(session.id, nowMs);
    return runningSinceMap.get(session.id);
  }
  return nowMs;
}

function resolveRunStartMs(session, view, activityHint, runningSinceMap, nowMs) {
  const turns = Array.isArray(view?.turns) ? view.turns : [];
  if (turns.length > 0) {
    const lastTurn = turns[turns.length - 1];
    const started = parseTimestampMs(lastTurn?.started_at ?? lastTurn?.startedAt);
    if (started > 0 && !lastTurn?.ended_at && !lastTurn?.endedAt) {
      return started;
    }
  }
  if (activityHint?.turnStartedMs > 0) return activityHint.turnStartedMs;
  if (runningSinceMap) {
    if (!runningSinceMap.has(session.id)) {
      runningSinceMap.set(session.id, session.updatedAtMs && session.updatedAtMs <= nowMs ? session.updatedAtMs : nowMs);
    }
    return runningSinceMap.get(session.id);
  }
  return session.updatedAtMs || nowMs;
}

export function classifyCockpitSessions({
  rawSessions,
  viewsById = new Map(),
  viewFetchedAtById = new Map(),
  tasksById = new Map(),
  activityById = new Map(),
  firstSeenApprovals = new Map(),
  runningSinceMap = new Map(),
  stallMinutes = DEFAULT_SETTINGS.stallMinutes,
  nowMs = Date.now(),
}) {
  const stallMs = Math.max(2, stallMinutes) * 60 * 1000;
  const approvals = [];
  const stalledOrError = [];
  const running = [];
  let scannedCount = 0;

  for (const raw of rawSessions || []) {
    const session = normalizeSessionItem(raw);
    if (!session) continue;
    scannedCount += 1;

    const view = viewsById.get(session.id) || null;
    const viewFetchedAt = Number(viewFetchedAtById?.get?.(session.id)) || 0;
    const extraTasks = tasksById.get(session.id) || [];
    const activityHint = activityById.get(session.id) || null;

    const viewPendingSpecified = Boolean(
      view?.session
      && (view.session.pending_interaction !== undefined || view.session.pendingInteraction !== undefined),
    );
    const viewPendingInfo = viewPendingSpecified
      ? parsePendingInteraction(view.session.pending_interaction, view.session.pendingInteraction)
      : null;

    const mergedSession = view?.session
      ? {
          ...session,
          title: firstNonEmptyString(view.session.title, session.title),
          cwd: firstNonEmptyString(view.session.cwd, session.cwd),
          cwdShort: shortWorkdir(firstNonEmptyString(view.session.cwd, session.cwd)),
          model: firstNonEmptyString(view.session.model, view.agent?.model, view.session.agent_config?.model, session.model),
          busy: Boolean(view.session.busy ?? session.busy),
          mainTurnActive: Boolean(view.session.main_turn_active ?? session.mainTurnActive),
          status: firstNonEmptyString(view.session.status, session.status).toLowerCase(),
          activity: firstNonEmptyString(view.session.activity, session.activity).toLowerCase(),
          usage: session.usage || (view.session.usage ? normalizeSessionItem(view.session)?.usage : null),
          ...(viewPendingInfo
            ? {
                pendingInteraction: viewPendingInfo.active ? (viewPendingInfo.id || viewPendingInfo.kind) : "",
                pendingInteractionKind: viewPendingInfo.kind,
                pendingInteractionId: viewPendingInfo.id,
                hasPendingInteraction: viewPendingInfo.active,
              }
            : {}),
        }
      : session;

    const tasks = mergeSessionTasks(mergedSession.id, view, extraTasks, activityHint, nowMs);
    const activeTasks = tasks.filter(t => t.active);
    const stalledTasks = activeTasks.filter(t => t.startedAtMs > 0 && nowMs - t.startedAtMs >= stallMs);

    const sessionApprovals = extractPendingApprovals(mergedSession, view, activityHint, firstSeenApprovals, nowMs, viewFetchedAt);
    const hasApproval = sessionApprovals.length > 0;
    for (const item of sessionApprovals) {
      approvals.push(item);
    }

    const isRunning = Boolean(
      mergedSession.busy
      || mergedSession.mainTurnActive
      || ACTIVE_SESSION_STATES.has(mergedSession.status)
      || ACTIVE_SESSION_STATES.has(mergedSession.activity)
      || ACTIVE_SESSION_STATES.has(firstNonEmptyString(view?.agent?.status).toLowerCase())
      || activeTasks.length > 0,
    );

    if (mergedSession.archived && !hasApproval && !isRunning) {
      continue;
    }

    if (!isRunning) {
      runningSinceMap.delete(mergedSession.id);
    }

    const errorInfo = detectSessionError(mergedSession, view, activityHint, isRunning);
    const lastProgressMs = resolveLastProgressMs(mergedSession, view, activityHint, runningSinceMap, nowMs);
    const silentMs = Math.max(0, nowMs - lastProgressMs);
    const isSessionStalled = isRunning && !hasApproval && silentMs >= stallMs;

    if (errorInfo || isSessionStalled || stalledTasks.length > 0) {
      let kind = "stalled";
      let badgeLabel = "超时卡住";
      let reason = "";
      let sinceMs = lastProgressMs;

      if (errorInfo) {
        kind = errorInfo.kind;
        badgeLabel = errorInfo.label;
        reason = errorInfo.reason;
      } else if (isSessionStalled) {
        kind = "stalled";
        badgeLabel = "超时卡住";
        reason = `运行中已超过 ${formatDuration(silentMs)} 无新进展（阈值 ${stallMinutes} 分钟）`;
      } else {
        kind = "task_stalled";
        badgeLabel = "后台任务卡住";
        const worst = stalledTasks[0];
        sinceMs = worst.startedAtMs || lastProgressMs;
        reason = `后台任务「${truncateText(worst.description, 80)}」已持续运行 ${formatDuration(worst.elapsedMs)}（阈值 ${stallMinutes} 分钟）`;
      }

      stalledOrError.push({
        key: `stalled:${mergedSession.id}`,
        sessionId: mergedSession.id,
        sessionTitle: mergedSession.title,
        cwd: mergedSession.cwd,
        cwdShort: mergedSession.cwdShort,
        model: mergedSession.model,
        kind,
        badgeLabel,
        reason,
        sinceMs,
        durationMs: Math.max(0, nowMs - sinceMs),
        canAbortSession: isRunning || kind === "recovering",
        stalledTasks,
        activeTasks,
      });
      continue;
    }

    if (isRunning && !hasApproval) {
      const startedAtMs = resolveRunStartMs(mergedSession, view, activityHint, runningSinceMap, nowMs);
      running.push({
        key: `running:${mergedSession.id}`,
        sessionId: mergedSession.id,
        sessionTitle: mergedSession.title,
        cwd: mergedSession.cwd,
        cwdShort: mergedSession.cwdShort,
        model: mergedSession.model,
        activeTool: activityHint?.activeTool || "",
        activeTaskCount: activeTasks.length,
        activeTasks,
        startedAtMs,
        elapsedMs: Math.max(0, nowMs - startedAtMs),
        usage: mergedSession.usage,
      });
    }
  }

  approvals.sort((a, b) => b.waitingMs - a.waitingMs);
  stalledOrError.sort((a, b) => {
    const rank = item => (item.kind === "error" ? 0 : item.kind === "recovering" ? 1 : 2);
    const diff = rank(a) - rank(b);
    return diff !== 0 ? diff : b.durationMs - a.durationMs;
  });
  running.sort((a, b) => b.elapsedMs - a.elapsedMs);

  return { approvals, stalledOrError, running, scannedCount };
}

export function isNativeHudSurface(ctx, rootEl) {
  if (ctx?.plugin?.surface === "hud") return true;
  if (rootEl?.dataset?.ekdpHud === "true") return true;
  if (rootEl?.closest?.('[data-ekdp-hud="true"]')) return true;
  const doc = rootEl?.ownerDocument || (typeof document !== "undefined" ? document : null);
  if (doc?.documentElement?.dataset?.ekdpHud === "true") return true;
  if (doc?.body?.dataset?.ekdpHud === "true") return true;
  if (
    ctx?.plugin?.surface === "popout"
    && typeof window !== "undefined"
    && Number.isFinite(window.innerWidth)
    && Number.isFinite(window.innerHeight)
    && window.innerWidth <= 580
    && window.innerHeight <= 380
  ) {
    return true;
  }
  return false;
}

function el(doc, tag, attrs, children) {
  const node = doc.createElement(tag);
  if (attrs && typeof attrs === "object") {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === "text") {
        node.textContent = String(value);
      } else if (key === "class") {
        node.className = String(value);
      } else if (key === "style" && typeof value === "string") {
        node.style.cssText = value;
      } else if (key === "disabled") {
        node.disabled = Boolean(value);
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
      if (typeof child === "string" || typeof child === "number") {
        node.append(doc.createTextNode(String(child)));
      } else {
        node.append(child);
      }
    }
  } else if (typeof children === "string" || typeof children === "number") {
    node.textContent = String(children);
  } else if (children) {
    node.append(children);
  }
  return node;
}

function svgIcon(doc, pathD, size = 14) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = doc.createElementNS(ns, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const path = doc.createElementNS(ns, "path");
  path.setAttribute("d", pathD);
  svg.append(path);
  return svg;
}

function resolveThemeInfo(ctx, doc) {
  let theme = null;
  try {
    if (typeof ctx?.ui?.theme === "function") theme = ctx.ui.theme();
    else if (typeof ctx?.theme?.current === "function") theme = ctx.theme.current();
    else if (ctx?.theme && typeof ctx.theme === "object" && "scheme" in ctx.theme) theme = ctx.theme;
  } catch {
    theme = null;
  }
  let scheme = theme?.scheme === "dark" || theme?.scheme === "light" ? theme.scheme : "";
  if (!scheme && doc?.documentElement) {
    const attr = doc.documentElement.getAttribute("data-color-scheme") || doc.documentElement.getAttribute("data-theme") || "";
    if (attr.toLowerCase().includes("dark")) scheme = "dark";
    else if (attr.toLowerCase().includes("light")) scheme = "light";
  }
  if (!scheme && typeof window !== "undefined" && typeof window.matchMedia === "function") {
    scheme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return {
    scheme: scheme || "light",
    tokens: theme?.tokens && typeof theme.tokens === "object" ? theme.tokens : null,
  };
}

function applyThemeToElement(element, themeInfo) {
  if (!element || !themeInfo) return;
  element.setAttribute("data-ekdp-scheme", themeInfo.scheme);
  if (themeInfo.tokens) {
    for (const [token, value] of Object.entries(themeInfo.tokens)) {
      if (typeof token === "string" && token.startsWith("--") && typeof value === "string" && value) {
        element.style.setProperty(token, value);
      }
    }
  }
}

function createStyleRegistry() {
  const entries = new Map();
  return {
    acquire(doc) {
      const targetDoc = doc || (typeof document !== "undefined" ? document : null);
      if (!targetDoc || !targetDoc.head) return () => {};
      let entry = entries.get(targetDoc);
      if (!entry || !entry.style.isConnected) {
        const existing = targetDoc.head.querySelector(`style[${STYLE_ATTR}="${STYLE_VALUE}"]`);
        if (existing) existing.remove();
        const style = targetDoc.createElement("style");
        style.setAttribute(STYLE_ATTR, STYLE_VALUE);
        style.textContent = STYLES;
        targetDoc.head.append(style);
        entry = { style, refs: 0 };
        entries.set(targetDoc, entry);
      }
      entry.refs += 1;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        const cur = entries.get(targetDoc);
        if (!cur || cur !== entry) return;
        cur.refs = Math.max(0, cur.refs - 1);
        if (cur.refs === 0) {
          cur.style.remove();
          entries.delete(targetDoc);
        }
      };
    },
    disposeAll() {
      for (const entry of entries.values()) {
        try {
          entry.style.remove();
        } catch {
          // ignore
        }
      }
      entries.clear();
    },
  };
}

function safeSubscribe(ctx, scopeName, listener) {
  const subscribeFn = typeof ctx?.events?.on === "function"
    ? ctx.events.on.bind(ctx.events)
    : (typeof ctx?.events?.subscribe === "function" ? ctx.events.subscribe.bind(ctx.events) : null);
  if (!subscribeFn) return { dispose() {} };
  try {
    const handle = subscribeFn(scopeName, listener);
    if (handle && typeof handle.dispose === "function") return handle;
    if (typeof handle === "function") return { dispose: handle };
  } catch (cause) {
    ctx.log?.("warn", `订阅 ${scopeName} 事件失败：${errorText(cause)}`);
  }
  return { dispose() {} };
}

async function runWithConcurrency(items, limit, worker) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const cap = Math.max(1, Math.min(limit, items.length));
  const results = new Array(items.length);
  let cursor = 0;

  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const runners = [];
  for (let i = 0; i < cap; i += 1) {
    runners.push(next());
  }
  await Promise.all(runners);
  return results;
}

export async function activate(ctx) {
  let disposed = false;
  const cleanupHandles = [];
  const activeTimeouts = new Set();
  const renderedRoots = new Set();
  const surfaceListeners = new Set();
  const styleRegistry = createStyleRegistry();

  let pollTimer = null;
  let tickTimer = null;
  let activityDebounceTimer = null;
  let mainHandle = null;
  let mainHostEl = null;
  let panelHandle = null;
  let floatingHandle = null;
  let refreshSeq = 0;
  let lastSettingsLoadMs = 0;

  const viewCache = new Map();
  const tasksCache = new Map();
  const activityById = new Map();
  const firstSeenApprovals = new Map();
  const runningSinceMap = new Map();
  const seenAutoHudApprovals = new Set();

  const state = {
    loading: true,
    refreshing: false,
    disconnected: false,
    error: "",
    partialErrorCount: 0,
    notice: "",
    noticeTone: "neutral",
    lastUpdatedMs: 0,
    filter: "all",
    settings: { ...DEFAULT_SETTINGS },
    approvals: [],
    stalledOrError: [],
    running: [],
    scannedCount: 0,
    busyActions: new Set(),
    cardErrors: new Map(),
    expandedSummaries: new Set(),
    confirmKey: "",
    confirmTimer: null,
    nativeHudOpen: false,
    floatingHudOpen: false,
    floatingHudCollapsed: false,
    hudApprovalIndex: 0,
  };

  function trackCleanup(item) {
    if (!item) return;
    cleanupHandles.push(item);
  }

  function scheduleTimeout(fn, delayMs) {
    if (disposed) return null;
    const id = setTimeout(() => {
      activeTimeouts.delete(id);
      if (!disposed) fn();
    }, delayMs);
    activeTimeouts.add(id);
    return id;
  }

  function clearTrackedTimeout(id) {
    if (id === null || id === undefined) return;
    clearTimeout(id);
    activeTimeouts.delete(id);
  }

  function clearConfirm() {
    if (state.confirmTimer !== null) {
      clearTrackedTimeout(state.confirmTimer);
      state.confirmTimer = null;
    }
    state.confirmKey = "";
  }

  function armConfirm(key) {
    clearConfirm();
    state.confirmKey = key;
    state.confirmTimer = scheduleTimeout(() => {
      state.confirmTimer = null;
      if (state.confirmKey === key) {
        state.confirmKey = "";
        notifyRender();
      }
    }, CONFIRM_TIMEOUT_MS);
    notifyRender();
  }

  function setNotice(text, tone = "neutral") {
    state.notice = text;
    state.noticeTone = tone;
    notifyRender();
  }

  function hasNativeHudApi() {
    return typeof ctx?.ui?.openHud === "function";
  }

  function isCurrentWindowHud() {
    if (ctx?.plugin?.surface === "hud") return true;
    for (const root of renderedRoots) {
      if (isNativeHudSurface(ctx, root)) return true;
    }
    return isNativeHudSurface(ctx, null);
  }

  function notifyRender() {
    if (disposed) return;
    for (const listener of surfaceListeners) {
      try {
        listener();
      } catch (cause) {
        ctx.log?.("warn", `刷新驾驶舱视图失败：${errorText(cause)}`);
      }
    }
  }

  function applyThemeAll() {
    if (disposed) return;
    for (const root of renderedRoots) {
      const info = resolveThemeInfo(ctx, root.ownerDocument);
      applyThemeToElement(root, info);
    }
  }

  function updateLiveClocks() {
    if (disposed) return;
    if (state.approvals.length === 0 && state.stalledOrError.length === 0 && state.running.length === 0) return;
    const now = Date.now();
    for (const root of renderedRoots) {
      if (!root.isConnected) continue;
      const nodes = root.querySelectorAll("[data-ekdp-live-since]");
      for (const node of nodes) {
        const since = Number(node.getAttribute("data-ekdp-live-since"));
        const prefix = node.getAttribute("data-ekdp-live-prefix") || "";
        if (Number.isFinite(since) && since > 0) {
          node.textContent = `${prefix}${formatDuration(Math.max(0, now - since))}`;
        }
      }
    }
  }

  async function loadSettings(force = false) {
    const now = Date.now();
    if (!force && lastSettingsLoadMs > 0 && now - lastSettingsLoadMs < SETTINGS_RELOAD_TTL_MS) {
      return;
    }
    lastSettingsLoadMs = now;
    if (!ctx?.storage?.get) return;
    const prevPoll = state.settings.pollSeconds;
    try {
      const [stallMinutes, pollSeconds, hudAutoShow] = await Promise.all([
        ctx.storage.get("stallMinutes").catch(() => undefined),
        ctx.storage.get("pollSeconds").catch(() => undefined),
        ctx.storage.get("hudAutoShow").catch(() => undefined),
      ]);
      if (disposed) return;
      state.settings = normalizeSettings({
        stallMinutes: stallMinutes !== undefined ? stallMinutes : DEFAULT_SETTINGS.stallMinutes,
        pollSeconds: pollSeconds !== undefined ? pollSeconds : DEFAULT_SETTINGS.pollSeconds,
        hudAutoShow: hudAutoShow !== undefined ? hudAutoShow : DEFAULT_SETTINGS.hudAutoShow,
      });
      if (state.settings.pollSeconds !== prevPoll) {
        resetPollTimer();
      }
    } catch {
      // keep existing settings
    }
  }

  async function restoreFloatingPrefs() {
    if (!ctx?.storage?.get || isCurrentWindowHud()) return;
    try {
      const [openSaved, collapsedSaved] = await Promise.all([
        ctx.storage.get(STORAGE_FLOATING_OPEN).catch(() => undefined),
        ctx.storage.get(STORAGE_FLOATING_COLLAPSED).catch(() => undefined),
      ]);
      if (disposed) return;
      state.floatingHudCollapsed = Boolean(collapsedSaved);
      if (openSaved === true && !hasNativeHudApi()) {
        openFloatingHud(false);
      }
    } catch {
      // ignore storage read error
    }
  }

  function persistFloatingPrefs() {
    if (!ctx?.storage?.set) return;
    void ctx.storage.set(STORAGE_FLOATING_OPEN, state.floatingHudOpen).catch(() => {});
    void ctx.storage.set(STORAGE_FLOATING_COLLAPSED, state.floatingHudCollapsed).catch(() => {});
  }

  function shouldInspectSession(session, nowMs) {
    const cachedView = viewCache.get(session.id)?.view;
    if (cachedView && viewHasActiveApprovals(cachedView)) return true;
    if (session.hasPendingInteraction) return true;
    if (session.busy || session.mainTurnActive) return true;
    if (WAITING_APPROVAL_STATES.has(session.status) || WAITING_APPROVAL_STATES.has(session.activity)) return true;
    if (ERROR_SESSION_STATES.has(session.status) || ERROR_SESSION_STATES.has(session.activity)) return true;
    if (ACTIVE_SESSION_STATES.has(session.status) || ACTIVE_SESSION_STATES.has(session.activity)) return true;
    if (isReasonAnError(session.lastTurnReason)) return true;
    if (session.raw?.approvalPending || session.raw?.pendingApproval || (Array.isArray(session.raw?.pendingApprovals) && session.raw.pendingApprovals.length > 0)) {
      return true;
    }
    if (activityById.has(session.id)) {
      const hint = activityById.get(session.id);
      if (hint && nowMs - hint.lastActivityMs < 15 * 60 * 1000) return true;
    }
    const activeId = typeof ctx?.activeSessionId === "function" ? ctx.activeSessionId() : "";
    if (activeId && session.id === activeId) return true;
    if (!session.archived && session.updatedAtMs > 0 && nowMs - session.updatedAtMs < 30 * 60 * 1000) {
      return true;
    }
    return false;
  }

  function sessionInspectPriority(session) {
    const cachedView = viewCache.get(session.id)?.view;
    if (cachedView && viewHasActiveApprovals(cachedView)) return 0;
    if (session.hasPendingInteraction || WAITING_APPROVAL_STATES.has(session.status) || WAITING_APPROVAL_STATES.has(session.activity)) return 0;
    if (ERROR_SESSION_STATES.has(session.status) || ERROR_SESSION_STATES.has(session.activity) || isReasonAnError(session.lastTurnReason)) return 1;
    if (session.busy || session.mainTurnActive || ACTIVE_SESSION_STATES.has(session.status)) return 2;
    return 3;
  }

  function maybeAutoShowHud() {
    if (disposed || !state.settings.hudAutoShow || isCurrentWindowHud()) return;
    const newIds = [];
    for (const item of state.approvals) {
      if (!seenAutoHudApprovals.has(item.key)) {
        seenAutoHudApprovals.add(item.key);
        newIds.push(item.key);
      }
    }
    if (newIds.length === 0) return;

    if (hasNativeHudApi()) {
      if (!state.nativeHudOpen) {
        void openNativeHud({ silentFallback: true });
      }
    } else if (!state.floatingHudOpen || state.floatingHudCollapsed) {
      state.floatingHudCollapsed = false;
      openFloatingHud(true);
    }
  }

  async function refreshAll({ manual = false, forceViews = false } = {}) {
    if (disposed) return;
    const seq = ++refreshSeq;
    if (manual) {
      state.refreshing = true;
      state.error = "";
      notifyRender();
    }

    await loadSettings(manual);
    if (disposed || seq !== refreshSeq) return;

    let rawSessions = [];
    try {
      const listResp = await ctx.core.request("sessions.list", {});
      if (disposed || seq !== refreshSeq) return;
      rawSessions = normalizeListResponse(listResp);
      state.disconnected = false;
    } catch (cause) {
      if (disposed || seq !== refreshSeq) return;
      state.loading = false;
      state.refreshing = false;
      state.disconnected = isCoreDisconnectedError(cause);
      state.error = errorText(cause);
      notifyRender();
      return;
    }

    const nowMs = Date.now();
    const normalized = rawSessions.map(normalizeSessionItem).filter(Boolean);
    const liveIds = new Set(normalized.map(s => s.id));
    for (const cachedId of viewCache.keys()) {
      if (!liveIds.has(cachedId)) {
        viewCache.delete(cachedId);
        tasksCache.delete(cachedId);
      }
    }

    const candidates = normalized
      .filter(s => shouldInspectSession(s, nowMs))
      .sort((a, b) => {
        const pDiff = sessionInspectPriority(a) - sessionInspectPriority(b);
        return pDiff !== 0 ? pDiff : (b.updatedAtMs - a.updatedAtMs);
      })
      .slice(0, MAX_INSPECTED_SESSIONS);
    const candidateIds = new Set(candidates.map(s => s.id));
    for (const s of normalized) {
      if (candidateIds.has(s.id)) continue;
      const cached = viewCache.get(s.id);
      if (cached?.view && viewHasActiveApprovals(cached.view) && !s.hasPendingInteraction && !WAITING_APPROVAL_STATES.has(s.status)) {
        viewCache.delete(s.id);
      }
    }

    let partialErrors = 0;

    await runWithConcurrency(candidates, MAX_CONCURRENT_VIEWS, async session => {
      if (disposed || seq !== refreshSeq) return;
      const cached = viewCache.get(session.id);
      const priority = sessionInspectPriority(session);
      const activityHint = activityById.get(session.id);
      const hasFreshActivity = Boolean(activityHint && cached && activityHint.lastActivityMs > cached.fetchedAt);
      const cachedHadApprovals = Boolean(cached?.view && viewHasActiveApprovals(cached.view));
      const canReuse = Boolean(
        !forceViews
        && !manual
        && cached
        && !cachedHadApprovals
        && priority === 3
        && !hasFreshActivity
        && cached.updatedAtMs === session.updatedAtMs
        && cached.pendingInteraction === session.pendingInteraction
        && cached.status === session.status
        && nowMs - cached.fetchedAt < IDLE_VIEW_CACHE_TTL_MS,
      );
      if (canReuse) return;

      let view = cached?.view || null;
      const viewFetchStartedAt = Date.now();
      try {
        view = await ctx.core.request("sessions.view", { id: session.id });
        if (disposed || seq !== refreshSeq) return;
        viewCache.set(session.id, {
          view,
          fetchedAt: Date.now(),
          fetchStartedAt: viewFetchStartedAt,
          updatedAtMs: session.updatedAtMs,
          pendingInteraction: session.pendingInteraction,
          status: session.status,
          error: "",
        });
        if (activityHint?.pending && activityHint.pending.size > 0 && viewHasExplicitApprovalSchema(view)) {
          const liveIdsInView = collectLiveViewInteractionIds(view);
          for (const [interactionId, info] of [...activityHint.pending.entries()]) {
            const compareMs = Number(info?.publishedMs) > 0
              ? Number(info.publishedMs)
              : (Number(info?.sinceMs) || 0);
            if (!liveIdsInView.has(interactionId) && compareMs <= viewFetchStartedAt) {
              activityHint.pending.delete(interactionId);
            }
          }
        }
      } catch (cause) {
        if (disposed || seq !== refreshSeq) return;
        partialErrors += 1;
        const latestCached = viewCache.get(session.id);
        let fallbackView = latestCached?.view || null;
        const cachedFetchStart = latestCached?.fetchStartedAt || 0;
        if (fallbackView && viewHasActiveApprovals(fallbackView)) {
          const listCleared = parsePendingInteraction(session.raw?.pending_interaction, session.raw?.pendingInteraction).explicitNone
            || (!session.hasPendingInteraction && !WAITING_APPROVAL_STATES.has(session.status) && !WAITING_APPROVAL_STATES.has(session.activity));
          const allEnded = Boolean(activityHint?.allEndedReceivedMs > 0 && activityHint.allEndedReceivedMs >= cachedFetchStart);
          if (listCleared || allEnded) {
            fallbackView = stripApprovalsFromView(fallbackView, null);
          } else if (activityHint?.endedIds && activityHint.endedIds.size > 0) {
            for (const [endedId, entry] of activityHint.endedIds.entries()) {
              const recvMs = typeof entry === "number" ? entry : (Number(entry?.receivedAtMs) || 0);
              if (recvMs >= cachedFetchStart) {
                fallbackView = stripApprovalsFromView(fallbackView, endedId);
              }
            }
          }
        }
        view = fallbackView;
        viewCache.set(session.id, {
          view: fallbackView,
          fetchedAt: Date.now(),
          fetchStartedAt: cachedFetchStart,
          updatedAtMs: session.updatedAtMs,
          pendingInteraction: session.pendingInteraction,
          status: session.status,
          error: errorText(cause),
        });
      }

      const needTaskProbe = Boolean(
        priority <= 2
        || (Array.isArray(view?.tasks) && view.tasks.length > 0)
        || (activityHint?.tasks && activityHint.tasks.size > 0),
      );
      if (needTaskProbe) {
        try {
          const taskResp = await ctx.core.request("tasks.list", { id: session.id });
          if (disposed || seq !== refreshSeq) return;
          tasksCache.set(session.id, {
            tasks: normalizeTaskListResponse(taskResp),
            fetchedAt: Date.now(),
          });
        } catch {
          // Graceful degradation: view.tasks and activity hints still work if tasks.list is unavailable.
        }
      }
    });

    if (disposed || seq !== refreshSeq) return;

    const viewsById = new Map();
    const viewFetchedAtById = new Map();
    for (const [sid, entry] of viewCache.entries()) {
      if (entry?.view) {
        viewsById.set(sid, entry.view);
        viewFetchedAtById.set(sid, entry.fetchStartedAt || entry.fetchedAt || 0);
      }
    }
    const tasksById = new Map();
    for (const [sid, entry] of tasksCache.entries()) {
      if (Array.isArray(entry?.tasks)) tasksById.set(sid, entry.tasks);
    }

    const classified = classifyCockpitSessions({
      rawSessions,
      viewsById,
      viewFetchedAtById,
      tasksById,
      activityById,
      firstSeenApprovals,
      runningSinceMap,
      stallMinutes: state.settings.stallMinutes,
      nowMs: Date.now(),
    });

    const activeApprovalKeys = new Set(classified.approvals.map(a => a.key));
    for (const key of firstSeenApprovals.keys()) {
      if (!activeApprovalKeys.has(key)) firstSeenApprovals.delete(key);
    }
    for (const key of seenAutoHudApprovals) {
      if (!activeApprovalKeys.has(key)) seenAutoHudApprovals.delete(key);
    }
    for (const sid of activityById.keys()) {
      if (!liveIds.has(sid)) activityById.delete(sid);
    }
    for (const key of state.expandedSummaries) {
      if (!activeApprovalKeys.has(key)) state.expandedSummaries.delete(key);
    }
    for (const key of state.cardErrors.keys()) {
      if (!activeApprovalKeys.has(key) && !liveIds.has(key)) state.cardErrors.delete(key);
    }

    state.approvals = classified.approvals;
    state.stalledOrError = classified.stalledOrError;
    state.running = classified.running;
    state.scannedCount = classified.scannedCount;
    if (state.hudApprovalIndex >= state.approvals.length) {
      state.hudApprovalIndex = 0;
    }

    state.partialErrorCount = partialErrors;
    state.error = "";
    state.loading = false;
    state.refreshing = false;
    state.lastUpdatedMs = Date.now();

    maybeAutoShowHud();
    notifyRender();
    if (manual && partialErrors === 0) {
      setNotice("态势已刷新", "success");
    }
  }

  function pruneCachedViewApprovals(sessionId, interactionId = null) {
    if (!sessionId) return;
    const cached = viewCache.get(sessionId);
    if (cached?.view && viewHasActiveApprovals(cached.view)) {
      viewCache.set(sessionId, {
        ...cached,
        view: stripApprovalsFromView(cached.view, interactionId),
      });
    }
    const targetId = interactionId ? String(interactionId).trim() : "";
    const beforeLen = state.approvals.length;
    if (beforeLen > 0) {
      state.approvals = state.approvals.filter(item => {
        if (item.sessionId !== sessionId) return true;
        if (!targetId) return false;
        return item.interactionId !== targetId;
      });
      if (state.approvals.length !== beforeLen) {
        if (state.hudApprovalIndex >= state.approvals.length) {
          state.hudApprovalIndex = 0;
        }
        notifyRender();
      }
    }
  }

  function ensureActivityHint(sessionId, now = Date.now()) {
    let hint = activityById.get(sessionId);
    if (!hint) {
      hint = {
        lastActivityMs: now,
        turnStartedMs: 0,
        activeTool: "",
        lastError: "",
        pending: new Map(),
        endedIds: new Map(),
        allEndedAtMs: 0,
        allEndedReceivedMs: 0,
        tasks: new Map(),
      };
      activityById.set(sessionId, hint);
    }
    return hint;
  }

  function handleActivityEvent(event) {
    if (disposed || !event || typeof event !== "object") return;
    const sessionId = firstNonEmptyString(event.session_id, event.sessionId);
    const type = firstNonEmptyString(event.type);
    const payload = event.payload && typeof event.payload === "object" ? event.payload : {};
    const now = Date.now();
    const publishedMs = parseTimestampMs(
      payload.at ?? payload.timestamp ?? payload.ts ?? event.at ?? event.timestamp ?? event.ts,
    );

    if (sessionId) {
      const hint = ensureActivityHint(sessionId, now);
      hint.lastActivityMs = now;

      if (type === "turn.started") {
        hint.turnStartedMs = now;
        hint.lastError = "";
      } else if (type === "turn.ended") {
        const endMs = publishedMs || now;
        hint.activeTool = "";
        hint.pending.clear();
        hint.allEndedAtMs = Math.max(hint.allEndedAtMs || 0, endMs);
        hint.allEndedReceivedMs = Math.max(hint.allEndedReceivedMs || 0, now);
        pruneCachedViewApprovals(sessionId, null);
        if (payload.state === "failed") {
          hint.lastError = payload.errorCode ? `回合执行失败（${payload.errorCode}）` : "回合执行失败";
        } else {
          hint.lastError = "";
        }
      } else if (type === "turns.failed") {
        const endMs = publishedMs || now;
        hint.activeTool = "";
        hint.pending.clear();
        hint.allEndedAtMs = Math.max(hint.allEndedAtMs || 0, endMs);
        hint.allEndedReceivedMs = Math.max(hint.allEndedReceivedMs || 0, now);
        pruneCachedViewApprovals(sessionId, null);
        hint.lastError = payload.code ? `回合异常（错误码 ${payload.code}）` : "回合异常中断";
      } else if (type === "tool.call.started") {
        if (payload.toolName) hint.activeTool = String(payload.toolName);
      } else if (type === "tool.result") {
        hint.activeTool = "";
      } else if (type === "interaction.pending" && payload.interactionId) {
        const iid = String(payload.interactionId);
        const endedEntry = hint.endedIds.get(iid);
        const alreadyEndedById = Boolean(endedEntry && (!publishedMs || publishedMs <= endedEntry.endedAtMs));
        const alreadyEndedByAll = Boolean(hint.allEndedAtMs > 0 && publishedMs > 0 && publishedMs <= hint.allEndedAtMs);
        if (!alreadyEndedById && !alreadyEndedByAll) {
          hint.pending.set(iid, {
            kind: payload.kind || "approval",
            toolName: payload.toolName || "",
            sinceMs: publishedMs || now,
            publishedMs,
            receivedMs: now,
          });
        }
      } else if (type === "interaction.ended") {
        const endMs = publishedMs || now;
        if (payload.interactionId) {
          const iid = String(payload.interactionId);
          hint.pending.delete(iid);
          const prevEnded = hint.endedIds.get(iid);
          hint.endedIds.set(iid, {
            endedAtMs: Math.max(prevEnded?.endedAtMs || 0, endMs),
            receivedAtMs: Math.max(prevEnded?.receivedAtMs || 0, now),
          });
          pruneCachedViewApprovals(sessionId, iid);
        } else {
          hint.pending.clear();
          hint.allEndedAtMs = Math.max(hint.allEndedAtMs || 0, endMs);
          hint.allEndedReceivedMs = Math.max(hint.allEndedReceivedMs || 0, now);
          pruneCachedViewApprovals(sessionId, null);
        }
      } else if (type === "task.list" && Array.isArray(payload.tasks)) {
        hint.tasks.clear();
        for (const t of payload.tasks) {
          const tid = firstNonEmptyString(t?.taskId, t?.task_id);
          if (tid) hint.tasks.set(tid, t);
        }
      } else if ((type === "task.updated" || type === "task.ended") && (payload.taskId || payload.task_id)) {
        const tid = firstNonEmptyString(payload.taskId, payload.task_id);
        if (tid) hint.tasks.set(tid, payload);
      }
    }

    const urgent = (
      type === "interaction.pending"
      || type === "interaction.ended"
      || type === "turn.ended"
      || type === "turns.failed"
      || type === "task.ended"
    );
    clearTrackedTimeout(activityDebounceTimer);
    activityDebounceTimer = scheduleTimeout(() => {
      activityDebounceTimer = null;
      void refreshAll({ forceViews: urgent });
    }, urgent ? 150 : 500);
  }

  function resetPollTimer() {
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (disposed) return;
    pollTimer = setInterval(() => {
      if (!disposed) void refreshAll();
    }, state.settings.pollSeconds * 1000);
  }

  async function jumpToSession(sessionId, { closeMain = false } = {}) {
    if (!sessionId || disposed) return;
    const actionKey = `open:${sessionId}`;
    if (state.busyActions.has(actionKey)) return;
    state.busyActions.add(actionKey);
    state.cardErrors.delete(sessionId);
    notifyRender();
    try {
      if (closeMain) closeMainArea();
      if (typeof ctx?.sessions?.open === "function") {
        try {
          await ctx.sessions.open(sessionId);
        } catch (cause) {
          if (cause?.code !== "PLUGIN_SESSION_UNAVAILABLE") throw cause;
          setNotice("已定位目标会话，请在主窗口查看。", "neutral");
        }
      } else {
        await ctx.core.request("sessions.open", { id: sessionId });
      }
    } catch (cause) {
      const msg = `跳转会话失败：${errorText(cause)}`;
      state.cardErrors.set(sessionId, msg);
      setNotice(msg, "danger");
    } finally {
      state.busyActions.delete(actionKey);
      notifyRender();
    }
  }

  async function submitApproval(approval, decision) {
    if (!approval?.sessionId || !approval?.interactionId || disposed) return;
    const hintBefore = activityById.get(approval.sessionId);
    const endedEntry = hintBefore?.endedIds?.get(approval.interactionId);
    const stillRendered = state.approvals.some(
      item => item.sessionId === approval.sessionId && item.interactionId === approval.interactionId,
    );
    const cachedFetchStart = viewCache.get(approval.sessionId)?.fetchStartedAt || 0;
    const endedAllSinceApproval = Boolean(
      hintBefore?.allEndedReceivedMs > 0
      && (!cachedFetchStart || hintBefore.allEndedReceivedMs >= cachedFetchStart),
    );
    if (!stillRendered || endedEntry || endedAllSinceApproval) {
      pruneCachedViewApprovals(approval.sessionId, approval.interactionId);
      setNotice("该审批已结束，无需重复提交。", "neutral");
      notifyRender();
      return;
    }
    const actionKey = `approve:${approval.key}`;
    if (state.busyActions.has(actionKey)) return;
    state.busyActions.add(actionKey);
    state.cardErrors.delete(approval.key);
    notifyRender();
    try {
      await ctx.core.request("sessions.approve", {
        id: approval.sessionId,
        interactionId: approval.interactionId,
        value: { decision },
      });
      if (disposed) return;
      const hint = activityById.get(approval.sessionId);
      hint?.pending?.delete(approval.interactionId);
      setNotice(decision === "approved" ? `已批准「${approval.toolName}」` : `已拒绝「${approval.toolName}」`, "success");
      await refreshAll({ forceViews: true });
    } catch (cause) {
      if (disposed) return;
      const errCode = String(cause?.code || "").toUpperCase();
      const errStatus = Number(cause?.status || 0);
      const errDetail = errorText(cause);
      if (
        errStatus === 409
        || errCode === "APPROVAL_EXPIRED"
        || /APPROVAL_EXPIRED|ended|already|not found|已结束|已失效|不存在/i.test(`${errCode} ${errDetail}`)
      ) {
        const endedNow = Date.now();
        const hint = ensureActivityHint(approval.sessionId);
        hint.pending.delete(approval.interactionId);
        hint.endedIds.set(approval.interactionId, { endedAtMs: endedNow, receivedAtMs: endedNow });
        pruneCachedViewApprovals(approval.sessionId, approval.interactionId);
      }
      const msg = `${decision === "approved" ? "批准" : "拒绝"}失败：${errDetail}`;
      state.cardErrors.set(approval.key, msg);
      setNotice(msg, "danger");
    } finally {
      state.busyActions.delete(actionKey);
      notifyRender();
    }
  }

  async function abortSession(sessionId, sessionTitle) {
    if (!sessionId || disposed) return;
    const actionKey = `abort:${sessionId}`;
    if (state.busyActions.has(actionKey)) return;
    clearConfirm();
    state.busyActions.add(actionKey);
    state.cardErrors.delete(sessionId);
    notifyRender();
    try {
      await ctx.core.request("sessions.abort", { id: sessionId });
      if (disposed) return;
      setNotice(`已发送中止指令：${sessionTitle || sessionId}`, "success");
      await refreshAll({ forceViews: true });
    } catch (cause) {
      if (disposed) return;
      const msg = `中止回合失败：${errorText(cause)}`;
      state.cardErrors.set(sessionId, msg);
      setNotice(msg, "danger");
    } finally {
      state.busyActions.delete(actionKey);
      notifyRender();
    }
  }

  async function stopBackgroundTask(sessionId, task) {
    if (!sessionId || !task?.taskId || disposed) return;
    const actionKey = `stop-task:${sessionId}:${task.taskId}`;
    if (state.busyActions.has(actionKey)) return;
    clearConfirm();
    state.busyActions.add(actionKey);
    state.cardErrors.delete(sessionId);
    notifyRender();
    try {
      await ctx.core.request("tasks.stop", {
        id: sessionId,
        taskId: task.taskId,
        agentId: task.agentId || "main",
      });
      if (disposed) return;
      setNotice(`已停止后台任务：${truncateText(task.description, 40)}`, "success");
      await refreshAll({ forceViews: true });
    } catch (cause) {
      if (disposed) return;
      const msg = `停止后台任务失败：${errorText(cause)}`;
      state.cardErrors.set(sessionId, msg);
      setNotice(msg, "danger");
    } finally {
      state.busyActions.delete(actionKey);
      notifyRender();
    }
  }

  function closeFloatingHud(persist = true) {
    if (floatingHandle) {
      try {
        floatingHandle.dispose();
      } catch {
        // ignore dispose errors
      }
      floatingHandle = null;
    }
    state.floatingHudOpen = false;
    if (persist) persistFloatingPrefs();
    notifyRender();
  }

  function openFloatingHud(persist = true) {
    if (disposed || isCurrentWindowHud()) return;
    if (!ctx?.ui?.mount) {
      setNotice("当前宿主不支持应用内悬浮层，无法展示迷你监视条。", "warning");
      return;
    }
    if (floatingHandle) {
      state.floatingHudOpen = true;
      if (persist) persistFloatingPrefs();
      notifyRender();
      return;
    }
    try {
      floatingHandle = ctx.ui.mount("floating", element => renderFloatingHud(element));
      state.floatingHudOpen = true;
      if (persist) persistFloatingPrefs();
      notifyRender();
    } catch (cause) {
      setNotice(`打开应用内迷你监视条失败：${errorText(cause)}`, "danger");
    }
  }

  async function openNativeHud({ silentFallback = false } = {}) {
    if (disposed) return false;
    if (!hasNativeHudApi()) {
      openFloatingHud(true);
      if (!silentFallback) {
        setNotice("当前宿主未提供窗口置顶 API，已切换为应用内右下角悬浮监视条。", "neutral");
      }
      return true;
    }
    try {
      await ctx.ui.openHud();
      if (disposed) return false;
      state.nativeHudOpen = true;
      closeFloatingHud(false);
      if (!silentFallback) {
        setNotice("已开启屏幕置顶迷你监视条。", "success");
      }
      notifyRender();
      return true;
    } catch (cause) {
      if (disposed) return false;
      state.nativeHudOpen = false;
      openFloatingHud(true);
      if (!silentFallback) {
        setNotice(`窗口置顶不可用（${errorText(cause)}），已回退为应用内悬浮监视条。`, "warning");
      }
      return false;
    }
  }

  async function closeNativeHud(opts = {}) {
    const ignoreDisposed = Boolean(opts && opts.ignoreDisposed);
    if (disposed && !ignoreDisposed) return;
    if (typeof ctx?.ui?.closeHud === "function") {
      try {
        await ctx.ui.closeHud();
      } catch (cause) {
        if (isCurrentWindowHud()) {
          ctx.window?.close?.().catch?.(() => {});
        } else if (!disposed) {
          setNotice(`关闭置顶监视条失败：${errorText(cause)}`, "danger");
        }
      }
    } else if (isCurrentWindowHud()) {
      if (typeof ctx?.window?.close === "function") {
        await ctx.window.close().catch(() => {});
      } else if (typeof panelHandle?.close === "function") {
        panelHandle.close();
      } else if (typeof window !== "undefined" && typeof window.close === "function") {
        window.close();
      }
    }
    state.nativeHudOpen = false;
    if (!disposed) notifyRender();
  }

  async function toggleHud() {
    if (disposed) return { open: false, mode: "none" };
    if (isCurrentWindowHud()) {
      await closeNativeHud();
      return { open: false, mode: "native" };
    }
    if (hasNativeHudApi()) {
      if (state.nativeHudOpen) {
        await closeNativeHud();
        setNotice("已关闭置顶迷你监视条。", "neutral");
        return { open: false, mode: "native" };
      }
      const ok = await openNativeHud();
      return { open: state.nativeHudOpen || state.floatingHudOpen, mode: ok ? "native" : "floating" };
    }
    if (state.floatingHudOpen) {
      closeFloatingHud(true);
      setNotice("已关闭应用内迷你监视条。", "neutral");
      return { open: false, mode: "floating" };
    }
    openFloatingHud(true);
    return { open: state.floatingHudOpen, mode: "floating" };
  }

  function closeMainArea() {
    const handle = mainHandle;
    mainHandle = null;
    mainHostEl = null;
    if (handle) {
      try {
        handle.dispose();
      } catch {
        // ignore dispose errors
      }
    }
  }

  function openMainArea() {
    if (disposed) return;
    if (ctx?.mainArea) {
      if (mainHandle && !mainHostEl?.isConnected) {
        mainHandle = null;
        mainHostEl = null;
      }
      if (!mainHandle) {
        mainHandle = ctx.mainArea.mount({
          mode: "page",
          render: element => {
            mainHostEl = element;
            const cleanup = renderCockpitSurface(element, { compact: false, isMainArea: true });
            return () => {
              if (mainHostEl === element) {
                mainHostEl = null;
                mainHandle = null;
              }
              cleanup();
            };
          },
        });
      } else {
        notifyRender();
      }
      void refreshAll({ forceViews: true });
      return;
    }
    if (panelHandle) {
      panelHandle.open();
      void refreshAll({ forceViews: true });
    }
  }

  function renderConfirmableButton(doc, { confirmKey, busyKey, label, confirmLabel, busyLabel, variantClass = "is-danger", extraClass = "", onConfirm }) {
    const isBusy = state.busyActions.has(busyKey);
    const isArmed = state.confirmKey === confirmKey;
    if (isArmed && !isBusy) {
      return el(doc, "span", { class: "ekdp-ck-actions" }, [
        el(doc, "button", {
          type: "button",
          class: `ekdp-ck-btn is-danger-solid ${extraClass}`.trim(),
          text: confirmLabel,
          onClick: () => void onConfirm(),
        }),
        el(doc, "button", {
          type: "button",
          class: `ekdp-ck-btn is-ghost ${extraClass}`.trim(),
          text: "取消",
          onClick: () => {
            clearConfirm();
            notifyRender();
          },
        }),
      ]);
    }
    return el(doc, "button", {
      type: "button",
      class: `ekdp-ck-btn ${variantClass} ${extraClass}`.trim(),
      disabled: isBusy,
      text: isBusy ? busyLabel : label,
      onClick: () => armConfirm(confirmKey),
    });
  }

  function renderApprovalCard(doc, item, { closeMain }) {
    const busyKey = `approve:${item.key}`;
    const isBusy = state.busyActions.has(busyKey);
    const isExpanded = state.expandedSummaries.has(item.key);
    const cardError = state.cardErrors.get(item.key) || state.cardErrors.get(item.sessionId) || "";
    const isLongSummary = item.summary.length > 140 || item.summary.includes("\n");

    const actionButtons = [];
    if (item.canDirectApprove) {
      actionButtons.push(
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-approve",
          disabled: isBusy,
          text: isBusy ? "处理中…" : "批准",
          onClick: () => void submitApproval(item, "approved"),
        }),
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-danger",
          disabled: isBusy,
          text: isBusy ? "处理中…" : "拒绝",
          onClick: () => void submitApproval(item, "rejected"),
        }),
      );
    } else if (item.kind === "question") {
      actionButtons.push(
        el(doc, "span", { class: "ekdp-ck-badge is-warning", text: "交互提问需在会话内回复" }),
      );
    } else {
      actionButtons.push(
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-approve",
          disabled: true,
          title: "缺少交互 ID，请跳转会话处理",
          text: "批准",
        }),
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-danger",
          disabled: true,
          title: "缺少交互 ID，请跳转会话处理",
          text: "拒绝",
        }),
      );
    }

    actionButtons.push(
      el(doc, "button", {
        type: "button",
        class: "ekdp-ck-btn",
        disabled: state.busyActions.has(`open:${item.sessionId}`),
        text: "跳转会话",
        onClick: () => void jumpToSession(item.sessionId, { closeMain }),
      }),
    );

    const detailNodes = [
      el(doc, "div", { class: "ekdp-ck-tool-row" }, [
        el(doc, "span", { class: "ekdp-ck-badge is-warning is-mono", text: item.toolName }),
        item.kind === "question" ? el(doc, "span", { class: "ekdp-ck-badge", text: "结构化提问" }) : null,
        item.model ? el(doc, "span", { class: "ekdp-ck-badge", text: item.model }) : null,
      ]),
      el(doc, "pre", {
        class: `ekdp-ck-summary${isExpanded ? " is-expanded" : ""}`,
        text: isExpanded ? item.summary : truncateText(item.summary, 280),
      }),
      isLongSummary
        ? el(doc, "button", {
            type: "button",
            class: "ekdp-ck-link-btn",
            style: "align-self:flex-start",
            text: isExpanded ? "收起详情" : "展开完整参数",
            onClick: () => {
              if (isExpanded) state.expandedSummaries.delete(item.key);
              else state.expandedSummaries.add(item.key);
              notifyRender();
            },
          })
        : null,
    ];

    return el(doc, "article", { class: "ekdp-ck-card is-approval", "data-ekdp-approval-id": item.interactionId || item.key }, [
      el(doc, "div", { class: "ekdp-ck-card-top" }, [
        el(doc, "div", { class: "ekdp-ck-card-ident" }, [
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-session-title",
            title: item.sessionTitle,
            text: item.sessionTitle,
            onClick: () => void jumpToSession(item.sessionId, { closeMain }),
          }),
          item.cwdShort
            ? el(doc, "span", { class: "ekdp-ck-badge is-mono", title: item.cwd, text: item.cwdShort })
            : null,
        ]),
        el(doc, "span", {
          class: "ekdp-ck-timer",
          "data-ekdp-live-since": String(item.waitingSinceMs),
          "data-ekdp-live-prefix": "已等 ",
          text: `已等 ${formatDuration(item.waitingMs)}`,
        }),
      ]),
      el(doc, "div", { class: "ekdp-ck-detail-box" }, detailNodes),
      cardError ? el(doc, "p", { class: "ekdp-ck-card-error", role: "alert", text: cardError }) : null,
      el(doc, "div", { class: "ekdp-ck-actions" }, actionButtons),
    ]);
  }

  function renderStalledCard(doc, item, { closeMain }) {
    const cardError = state.cardErrors.get(item.sessionId) || "";
    const tasksToShow = item.stalledTasks.length > 0 ? item.stalledTasks : item.activeTasks;

    const subtaskList = tasksToShow.length > 0
      ? el(doc, "div", { class: "ekdp-ck-subtasks" }, tasksToShow.map(task => {
          const confirmKey = `stop-task:${item.sessionId}:${task.taskId}`;
          const busyKey = confirmKey;
          return el(doc, "div", { class: "ekdp-ck-subtask-row" }, [
            el(doc, "div", { class: "ekdp-ck-subtask-main" }, [
              el(doc, "span", { class: "ekdp-ck-subtask-title", title: task.description, text: `${task.kind} · ${task.description}` }),
              el(doc, "span", {
                class: "ekdp-ck-subtask-meta",
                "data-ekdp-live-since": task.startedAtMs ? String(task.startedAtMs) : "",
                "data-ekdp-live-prefix": "后台任务已运行 ",
                text: task.startedAtMs ? `后台任务已运行 ${formatDuration(task.elapsedMs)}` : `状态：${task.status}`,
              }),
            ]),
            renderConfirmableButton(doc, {
              confirmKey,
              busyKey,
              label: "停止后台任务",
              confirmLabel: "确认停止？",
              busyLabel: "停止中…",
              extraClass: "is-xs",
              onConfirm: () => stopBackgroundTask(item.sessionId, task),
            }),
          ]);
        }))
      : null;

    const actions = [
      el(doc, "button", {
        type: "button",
        class: "ekdp-ck-btn is-primary",
        disabled: state.busyActions.has(`open:${item.sessionId}`),
        text: "跳转会话",
        onClick: () => void jumpToSession(item.sessionId, { closeMain }),
      }),
    ];

    if (item.canAbortSession) {
      actions.push(renderConfirmableButton(doc, {
        confirmKey: `abort:${item.sessionId}`,
        busyKey: `abort:${item.sessionId}`,
        label: "中止回合",
        confirmLabel: "确认中止？",
        busyLabel: "中止中…",
        onConfirm: () => abortSession(item.sessionId, item.sessionTitle),
      }));
    }

    return el(doc, "article", { class: "ekdp-ck-card is-stalled", "data-ekdp-session-id": item.sessionId }, [
      el(doc, "div", { class: "ekdp-ck-card-top" }, [
        el(doc, "div", { class: "ekdp-ck-card-ident" }, [
          el(doc, "span", { class: "ekdp-ck-badge is-danger", text: item.badgeLabel }),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-session-title",
            title: item.sessionTitle,
            text: item.sessionTitle,
            onClick: () => void jumpToSession(item.sessionId, { closeMain }),
          }),
          item.cwdShort
            ? el(doc, "span", { class: "ekdp-ck-badge is-mono", title: item.cwd, text: item.cwdShort })
            : null,
        ]),
        item.sinceMs
          ? el(doc, "span", {
              class: "ekdp-ck-timer",
              "data-ekdp-live-since": String(item.sinceMs),
              "data-ekdp-live-prefix": "持续 ",
              text: `持续 ${formatDuration(item.durationMs)}`,
            })
          : null,
      ]),
      el(doc, "p", { class: "ekdp-ck-reason", text: item.reason }),
      subtaskList,
      cardError ? el(doc, "p", { class: "ekdp-ck-card-error", role: "alert", text: cardError }) : null,
      el(doc, "div", { class: "ekdp-ck-actions" }, actions),
    ]);
  }

  function renderRunningCard(doc, item, { closeMain }) {
    const cardError = state.cardErrors.get(item.sessionId) || "";
    const metaBadges = [];
    if (item.model) {
      metaBadges.push(el(doc, "span", { class: "ekdp-ck-badge is-mono", text: item.model }));
    }
    if (item.activeTool) {
      metaBadges.push(el(doc, "span", { class: "ekdp-ck-badge is-accent is-mono", text: `工具 ${item.activeTool}` }));
    }
    if (item.activeTaskCount > 0) {
      metaBadges.push(el(doc, "span", { class: "ekdp-ck-badge is-tabular", text: `后台任务 ${item.activeTaskCount}` }));
    }
    if (item.usage) {
      const ctxLabel = item.usage.percent !== null
        ? `上下文 ${item.usage.percent}% (${formatTokens(item.usage.contextTokens)}/${formatTokens(item.usage.contextLimit)})`
        : `上下文 ${formatTokens(item.usage.contextTokens)}`;
      const fillClass = item.usage.percent !== null && item.usage.percent >= 85
        ? " is-high"
        : (item.usage.percent !== null && item.usage.percent >= 65 ? " is-warn" : "");
      metaBadges.push(
        el(doc, "span", { class: "ekdp-ck-badge is-tabular" }, [
          el(doc, "span", { class: "ekdp-ck-context-wrap" }, [
            ctxLabel,
            item.usage.percent !== null
              ? el(doc, "span", { class: "ekdp-ck-context-bar", "aria-hidden": "true" }, [
                  el(doc, "span", {
                    class: `ekdp-ck-context-fill${fillClass}`,
                    style: `width:${Math.max(2, Math.min(100, item.usage.percent))}%`,
                  }),
                ])
              : null,
          ]),
        ]),
      );
    }

    return el(doc, "article", { class: "ekdp-ck-card is-running", "data-ekdp-session-id": item.sessionId }, [
      el(doc, "div", { class: "ekdp-ck-card-top" }, [
        el(doc, "div", { class: "ekdp-ck-card-ident" }, [
          el(doc, "span", { class: "ekdp-ck-dot is-accent is-live", "aria-hidden": "true" }),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-session-title",
            title: item.sessionTitle,
            text: item.sessionTitle,
            onClick: () => void jumpToSession(item.sessionId, { closeMain }),
          }),
          item.cwdShort
            ? el(doc, "span", { class: "ekdp-ck-badge is-mono", title: item.cwd, text: item.cwdShort })
            : null,
        ]),
        el(doc, "span", {
          class: "ekdp-ck-timer",
          "data-ekdp-live-since": String(item.startedAtMs),
          "data-ekdp-live-prefix": "已运行 ",
          text: `已运行 ${formatDuration(item.elapsedMs)}`,
        }),
      ]),
      metaBadges.length > 0 ? el(doc, "div", { class: "ekdp-ck-meta-strip" }, metaBadges) : null,
      cardError ? el(doc, "p", { class: "ekdp-ck-card-error", role: "alert", text: cardError }) : null,
      el(doc, "div", { class: "ekdp-ck-actions" }, [
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-xs",
          disabled: state.busyActions.has(`open:${item.sessionId}`),
          text: "跳转会话",
          onClick: () => void jumpToSession(item.sessionId, { closeMain }),
        }),
        renderConfirmableButton(doc, {
          confirmKey: `abort:${item.sessionId}`,
          busyKey: `abort:${item.sessionId}`,
          label: "中止回合",
          confirmLabel: "确认中止？",
          busyLabel: "中止中…",
          extraClass: "is-xs",
          onConfirm: () => abortSession(item.sessionId, item.sessionTitle),
        }),
      ]),
    ]);
  }

  function renderHudPriorityContent(doc, { inNativeHud }) {
    const nodes = [];
    if (state.loading && !state.lastUpdatedMs) {
      nodes.push(el(doc, "div", { class: "ekdp-ck-hud-calm", text: "正在同步跨会话态势…" }));
      return nodes;
    }
    if (state.disconnected) {
      nodes.push(el(doc, "div", { class: "ekdp-ck-hud-row" }, [
        el(doc, "span", { class: "ekdp-ck-hud-calm", text: "核心暂未连接，等待重连…" }),
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-xs",
          text: "重试",
          onClick: () => void refreshAll({ manual: true, forceViews: true }),
        }),
      ]));
      return nodes;
    }

    if (state.approvals.length > 0) {
      const idx = Math.min(state.hudApprovalIndex, state.approvals.length - 1);
      const top = state.approvals[idx];
      const busyKey = `approve:${top.key}`;
      const isBusy = state.busyActions.has(busyKey);
      const cardError = state.cardErrors.get(top.key) || state.cardErrors.get(top.sessionId) || "";

      const btns = [];
      if (top.canDirectApprove) {
        btns.push(
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn is-approve is-xs",
            disabled: isBusy,
            text: isBusy ? "…" : "批准",
            onClick: () => void submitApproval(top, "approved"),
          }),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn is-danger is-xs",
            disabled: isBusy,
            text: isBusy ? "…" : "拒绝",
            onClick: () => void submitApproval(top, "rejected"),
          }),
        );
      }
      btns.push(
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-xs",
          text: "跳入",
          onClick: () => void jumpToSession(top.sessionId, { closeMain: false }),
        }),
      );
      if (state.approvals.length > 1) {
        btns.push(
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn is-ghost is-xs",
            title: "切换下一条待审批",
            text: `${idx + 1}/${state.approvals.length}`,
            onClick: () => {
              state.hudApprovalIndex = (idx + 1) % state.approvals.length;
              notifyRender();
            },
          }),
        );
      }

      nodes.push(el(doc, "div", { class: "ekdp-ck-hud-row" }, [
        el(doc, "div", { class: "ekdp-ck-hud-info" }, [
          el(doc, "div", { class: "ekdp-ck-hud-title-line" }, [
            el(doc, "span", { class: "ekdp-ck-badge is-warning is-mono", text: top.toolName }),
            el(doc, "span", { class: "ekdp-ck-hud-session", title: top.sessionTitle, text: top.sessionTitle }),
            el(doc, "span", {
              class: "ekdp-ck-timer",
              "data-ekdp-live-since": String(top.waitingSinceMs),
              text: formatDuration(top.waitingMs),
            }),
          ]),
          el(doc, "div", {
            class: "ekdp-ck-hud-snippet",
            title: top.summary,
            text: truncateText(top.summary.replace(/\s+/g, " "), 120),
          }),
        ]),
        el(doc, "div", { class: "ekdp-ck-hud-btns" }, btns),
      ]));
      if (cardError) {
        nodes.push(el(doc, "p", { class: "ekdp-ck-card-error", role: "alert", text: cardError }));
      }
      return nodes;
    }

    if (state.stalledOrError.length > 0) {
      const top = state.stalledOrError[0];
      nodes.push(el(doc, "div", { class: "ekdp-ck-hud-row" }, [
        el(doc, "div", { class: "ekdp-ck-hud-info" }, [
          el(doc, "div", { class: "ekdp-ck-hud-title-line" }, [
            el(doc, "span", { class: "ekdp-ck-badge is-danger", text: top.badgeLabel }),
            el(doc, "span", { class: "ekdp-ck-hud-session", title: top.sessionTitle, text: top.sessionTitle }),
          ]),
          el(doc, "div", { class: "ekdp-ck-hud-snippet", title: top.reason, text: truncateText(top.reason, 110) }),
        ]),
        el(doc, "div", { class: "ekdp-ck-hud-btns" }, [
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn is-xs",
            text: "跳入",
            onClick: () => void jumpToSession(top.sessionId, { closeMain: false }),
          }),
          top.canAbortSession
            ? renderConfirmableButton(doc, {
                confirmKey: `abort:${top.sessionId}`,
                busyKey: `abort:${top.sessionId}`,
                label: "中止",
                confirmLabel: "确认？",
                busyLabel: "…",
                extraClass: "is-xs",
                onConfirm: () => abortSession(top.sessionId, top.sessionTitle),
              })
            : null,
        ]),
      ]));
      return nodes;
    }

    if (state.running.length > 0) {
      const top = state.running[0];
      nodes.push(el(doc, "div", { class: "ekdp-ck-hud-row" }, [
        el(doc, "div", { class: "ekdp-ck-hud-info" }, [
          el(doc, "div", { class: "ekdp-ck-hud-title-line" }, [
            el(doc, "span", { class: "ekdp-ck-dot is-accent is-live", "aria-hidden": "true" }),
            el(doc, "span", { class: "ekdp-ck-hud-session", title: top.sessionTitle, text: top.sessionTitle }),
            el(doc, "span", {
              class: "ekdp-ck-timer",
              "data-ekdp-live-since": String(top.startedAtMs),
              text: formatDuration(top.elapsedMs),
            }),
          ]),
          el(doc, "div", {
            class: "ekdp-ck-hud-snippet",
            text: [
              top.model || "",
              top.activeTool ? `执行 ${top.activeTool}` : "",
              state.running.length > 1 ? `另有 ${state.running.length - 1} 个会话运行中` : "",
            ].filter(Boolean).join(" · ") || "会话运行中",
          }),
        ]),
        el(doc, "div", { class: "ekdp-ck-hud-btns" }, [
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn is-xs",
            text: "跳入",
            onClick: () => void jumpToSession(top.sessionId, { closeMain: false }),
          }),
        ]),
      ]));
      return nodes;
    }

    nodes.push(el(doc, "div", { class: "ekdp-ck-hud-calm" }, [
      el(doc, "span", { class: "ekdp-ck-dot is-success", "aria-hidden": "true" }),
      el(doc, "span", { text: inNativeHud ? "所有会话运行平稳，无待审批或异常任务" : "当前运行平稳，无待审批或异常任务" }),
    ]));
    return nodes;
  }

  function renderStatusCapsules(doc) {
    return el(doc, "div", { class: "ekdp-ck-hud-pills" }, [
      el(doc, "span", {
        class: `ekdp-ck-hud-pill${state.approvals.length > 0 ? " is-warning" : ""}`,
        text: `待审批 ${state.approvals.length}`,
      }),
      el(doc, "span", {
        class: `ekdp-ck-hud-pill${state.stalledOrError.length > 0 ? " is-danger" : ""}`,
        text: `异常 ${state.stalledOrError.length}`,
      }),
      el(doc, "span", {
        class: `ekdp-ck-hud-pill${state.running.length > 0 ? " is-accent" : ""}`,
        text: `运行 ${state.running.length}`,
      }),
    ]);
  }

  function renderNativeHudBody(doc, root) {
    root.className = "ekdp-ck-root is-hud";
    root.setAttribute("data-ekdp-hud", "true");

    const topBar = el(doc, "header", { class: "ekdp-ck-hud-bar" }, [
      el(doc, "div", { class: "ekdp-ck-hud-drag" }, [
        el(doc, "span", { class: "ekdp-ck-title-icon", style: "width:20px;height:20px" }, [svgIcon(doc, ACTIVITY_ICON_PATH, 12)]),
        el(doc, "span", { class: "ekdp-ck-hud-brand", text: "驾驶舱" }),
        el(doc, "span", { class: "ekdp-ck-badge is-accent", text: "窗口置顶" }),
      ]),
      renderStatusCapsules(doc),
      el(doc, "div", { class: "ekdp-ck-hud-controls" }, [
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-icon-btn ekdp-ck-hud-nodrag",
          title: "立即刷新",
          "aria-label": "立即刷新",
          disabled: state.refreshing,
          onClick: () => void refreshAll({ manual: true, forceViews: true }),
        }, [svgIcon(doc, REFRESH_ICON_PATH, 13)]),
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-icon-btn ekdp-ck-hud-nodrag",
          title: "关闭置顶监视条",
          "aria-label": "关闭置顶监视条",
          onClick: () => void closeNativeHud(),
        }, [svgIcon(doc, CLOSE_ICON_PATH, 13)]),
      ]),
    ]);

    const body = el(doc, "div", { class: "ekdp-ck-hud-body" }, renderHudPriorityContent(doc, { inNativeHud: true }));
    root.replaceChildren(topBar, body);
  }

  function renderFloatingHud(element) {
    const doc = element.ownerDocument || document;
    const removeStyle = styleRegistry.acquire(doc);

    const root = doc.createElement("aside");
    root.className = "ekdp-ck-float";
    root.setAttribute("role", "region");
    root.setAttribute("aria-label", "Agent 驾驶舱迷你监视条");
    applyThemeToElement(root, resolveThemeInfo(ctx, doc));
    element.replaceChildren(root);
    renderedRoots.add(root);

    const draw = () => {
      if (disposed || !root.isConnected) return;
      const expanded = !state.floatingHudCollapsed;
      const bar = el(doc, "div", { class: "ekdp-ck-float-bar" }, [
        el(doc, "div", { class: "ekdp-ck-float-left" }, [
          el(doc, "span", {
            class: `ekdp-ck-dot ${state.approvals.length > 0 ? "is-warning is-live" : state.stalledOrError.length > 0 ? "is-danger" : state.running.length > 0 ? "is-accent is-live" : "is-success"}`,
            "aria-hidden": "true",
          }),
          renderStatusCapsules(doc),
        ]),
        el(doc, "div", { class: "ekdp-ck-hud-controls" }, [
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-icon-btn",
            title: expanded ? "折叠监视条" : "展开监视条",
            "aria-label": expanded ? "折叠监视条" : "展开监视条",
            "aria-expanded": String(expanded),
            onClick: () => {
              state.floatingHudCollapsed = !state.floatingHudCollapsed;
              persistFloatingPrefs();
              notifyRender();
            },
          }, [svgIcon(doc, expanded ? CHEVRON_DOWN_PATH : CHEVRON_UP_PATH, 13)]),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-icon-btn",
            title: "打开 Agent 驾驶舱",
            "aria-label": "打开 Agent 驾驶舱",
            onClick: () => openMainArea(),
          }, [svgIcon(doc, EXPAND_ICON_PATH, 13)]),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-icon-btn",
            title: "关闭迷你监视条",
            "aria-label": "关闭迷你监视条",
            onClick: () => closeFloatingHud(true),
          }, [svgIcon(doc, CLOSE_ICON_PATH, 13)]),
        ]),
      ]);

      const cardChildren = [bar];
      if (expanded) {
        const modeText = hasNativeHudApi()
          ? "应用内悬浮模式（可随时切换为独立窗口置顶）"
          : "应用内悬浮模式（非窗口置顶）";
        cardChildren.push(
          el(doc, "div", { class: "ekdp-ck-float-body" }, [
            el(doc, "div", { class: "ekdp-ck-float-mode-note" }, [
              el(doc, "span", { text: modeText }),
              el(doc, "button", {
                type: "button",
                class: "ekdp-ck-link-btn",
                text: state.refreshing ? "刷新中…" : "刷新",
                onClick: () => void refreshAll({ manual: true, forceViews: true }),
              }),
            ]),
            ...renderHudPriorityContent(doc, { inNativeHud: false }),
          ]),
        );
      }

      root.replaceChildren(
        el(doc, "div", { class: `ekdp-ck-float-card${expanded ? " is-expanded" : ""}` }, cardChildren),
      );
    };

    surfaceListeners.add(draw);
    draw();

    return () => {
      surfaceListeners.delete(draw);
      renderedRoots.delete(root);
      root.remove();
      removeStyle();
    };
  }

  function renderCockpitSurface(element, { compact, isMainArea }) {
    const doc = element.ownerDocument || document;
    const removeStyle = styleRegistry.acquire(doc);

    const root = doc.createElement("div");
    root.className = `ekdp-ck-root${compact ? " is-compact" : ""}`;
    if (element.dataset?.ekdpHud === "true") {
      root.dataset.ekdpHud = "true";
    }
    applyThemeToElement(root, resolveThemeInfo(ctx, doc));
    element.replaceChildren(root);
    renderedRoots.add(root);

    const draw = () => {
      if (disposed || !root.isConnected) return;
      if (isNativeHudSurface(ctx, root) || isNativeHudSurface(ctx, element)) {
        renderNativeHudBody(doc, root);
        return;
      }

      root.className = `ekdp-ck-root${compact ? " is-compact" : ""}`;
      root.removeAttribute("data-ekdp-hud");

      const hudActive = state.nativeHudOpen || state.floatingHudOpen;
      const hudLabel = hudActive
        ? (state.nativeHudOpen ? "关闭置顶监视条" : "关闭悬浮监视条")
        : (hasNativeHudApi() ? "置顶监视条" : "迷你监视条");
      const hudTitle = hasNativeHudApi()
        ? "开启或关闭屏幕角落置顶迷你监视条窗口"
        : "当前宿主不支持独立置顶窗口，将切换应用内右下角迷你监视条";

      const headActions = [
        el(doc, "button", {
          type: "button",
          class: `ekdp-ck-btn${hudActive ? " is-active" : ""}`,
          "aria-pressed": String(hudActive),
          title: hudTitle,
          onClick: () => void toggleHud(),
        }, [svgIcon(doc, HUD_ICON_PATH, 13), hudLabel]),
      ];
      if (compact && ctx?.mainArea) {
        headActions.push(
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn",
            title: "在主视图打开完整 Agent 驾驶舱",
            onClick: () => openMainArea(),
          }, [svgIcon(doc, EXPAND_ICON_PATH, 13), "展开"]),
        );
      }
      headActions.push(
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn",
          disabled: state.refreshing,
          title: "刷新跨会话态势",
          onClick: () => void refreshAll({ manual: true, forceViews: true }),
        }, [svgIcon(doc, REFRESH_ICON_PATH, 13), state.refreshing ? "刷新中…" : "刷新"]),
      );
      if (isMainArea) {
        headActions.push(
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn is-ghost",
            title: "返回聊天会话",
            onClick: () => closeMainArea(),
          }, [svgIcon(doc, BACK_ICON_PATH, 13), "返回"]),
        );
      }

      const statusSummary = state.disconnected
        ? "核心暂未连接"
        : state.approvals.length > 0
          ? `${state.approvals.length} 项待审批`
          : state.stalledOrError.length > 0
            ? `${state.stalledOrError.length} 项异常需排查`
            : state.running.length > 0
              ? `${state.running.length} 个会话运行中`
              : "运行平稳";

      const header = el(doc, "header", { class: "ekdp-ck-head" }, [
        el(doc, "div", { class: "ekdp-ck-head-left" }, [
          el(doc, "span", { class: "ekdp-ck-title-icon" }, [svgIcon(doc, ACTIVITY_ICON_PATH, 14)]),
          el(doc, "div", { class: "ekdp-ck-title-wrap" }, [
            el(doc, "div", { class: "ekdp-ck-title-row" }, [
              el(doc, "h2", { class: "ekdp-ck-title", text: "Agent 驾驶舱" }),
              el(doc, "span", {
                class: `ekdp-ck-badge ${state.disconnected || state.stalledOrError.length > 0 ? "is-danger" : state.approvals.length > 0 ? "is-warning" : state.running.length > 0 ? "is-accent" : "is-success"}`,
                text: statusSummary,
              }),
            ]),
            el(doc, "p", {
              class: "ekdp-ck-subtitle",
              text: state.lastUpdatedMs
                ? `更新于 ${formatClock(state.lastUpdatedMs)} · 聚焦待审批、异常与运行中会话`
                : "聚焦待审批、卡住异常与运行中会话",
            }),
          ]),
        ]),
        el(doc, "div", { class: "ekdp-ck-head-actions" }, headActions),
      ]);

      const makeTriagePill = (bucketKey, label, count, toneClass) => {
        const active = state.filter === bucketKey;
        return el(doc, "button", {
          type: "button",
          class: `ekdp-ck-pill-btn ${toneClass}${count > 0 ? " has-items" : ""}`,
          "aria-pressed": String(active),
          title: active ? "点击恢复显示全部分组" : `只看「${label}」`,
          onClick: () => {
            state.filter = active ? "all" : bucketKey;
            notifyRender();
          },
        }, [
          el(doc, "span", { class: "ekdp-ck-pill-label" }, [
            el(doc, "span", {
              class: `ekdp-ck-dot ${count > 0 ? (toneClass === "tone-warning" ? "is-warning" : toneClass === "tone-danger" ? "is-danger" : "is-accent is-live") : ""}`,
              "aria-hidden": "true",
            }),
            label,
          ]),
          el(doc, "span", { class: "ekdp-ck-pill-count", text: String(count) }),
        ]);
      };

      const triage = el(doc, "div", { class: "ekdp-ck-triage", role: "group", "aria-label": "跨会话态势计数" }, [
        makeTriagePill("approvals", "待审批", state.approvals.length, "tone-warning"),
        makeTriagePill("stalled", "卡住异常", state.stalledOrError.length, "tone-danger"),
        makeTriagePill("running", "运行中", state.running.length, "tone-accent"),
      ]);

      const bannerNodes = [];
      if (state.notice) {
        bannerNodes.push(el(doc, "div", {
          class: `ekdp-ck-banner${state.noticeTone === "danger" ? " is-danger" : state.noticeTone === "warning" ? " is-warning" : state.noticeTone === "success" ? " is-success" : ""}`,
          role: state.noticeTone === "danger" ? "alert" : "status",
        }, [
          el(doc, "span", { class: "ekdp-ck-banner-text", text: state.notice }),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-icon-btn",
            "aria-label": "关闭提示",
            onClick: () => {
              state.notice = "";
              notifyRender();
            },
          }, [svgIcon(doc, CLOSE_ICON_PATH, 12)]),
        ]));
      }
      if (state.partialErrorCount > 0) {
        bannerNodes.push(el(doc, "div", { class: "ekdp-ck-banner is-warning", role: "status" }, [
          el(doc, "span", {
            class: "ekdp-ck-banner-text",
            text: `部分会话详情拉取失败（${state.partialErrorCount} 个），已降级显示基础列表状态。`,
          }),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn is-xs",
            text: "重试",
            onClick: () => void refreshAll({ manual: true, forceViews: true }),
          }),
        ]));
      }
      if (state.floatingHudOpen && !state.nativeHudOpen && !hasNativeHudApi()) {
        bannerNodes.push(el(doc, "div", { class: "ekdp-ck-banner" }, [
          el(doc, "span", {
            class: "ekdp-ck-banner-text",
            text: "迷你监视条当前以应用内右下角悬浮模式运行（非独立窗口置顶）。",
          }),
        ]));
      }

      const banners = el(doc, "div", { class: "ekdp-ck-banners" }, bannerNodes);

      const bodyChildren = [];
      if (state.loading && !state.lastUpdatedMs) {
        bodyChildren.push(el(doc, "div", { class: "ekdp-ck-state" }, [
          el(doc, "p", { class: "ekdp-ck-state-title", text: "正在聚合跨会话态势…" }),
          el(doc, "p", { class: "ekdp-ck-state-desc", text: "正在扫描待审批交互、报错或卡住任务与活跃执行中的会话。" }),
        ]));
      } else if (state.disconnected) {
        bodyChildren.push(el(doc, "div", { class: "ekdp-ck-state", role: "alert" }, [
          el(doc, "p", { class: "ekdp-ck-state-title", text: "核心服务暂未连接" }),
          el(doc, "p", { class: "ekdp-ck-state-desc", text: state.error || "无法从本地核心拉取会话状态，请确认 KimiCode+ 核心服务正在运行。" }),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn is-primary",
            disabled: state.refreshing,
            text: state.refreshing ? "重试中…" : "重新连接",
            onClick: () => void refreshAll({ manual: true, forceViews: true }),
          }),
        ]));
      } else if (state.error && state.scannedCount === 0) {
        bodyChildren.push(el(doc, "div", { class: "ekdp-ck-state", role: "alert" }, [
          el(doc, "p", { class: "ekdp-ck-state-title", text: "会话态势拉取失败" }),
          el(doc, "p", { class: "ekdp-ck-state-desc", text: state.error }),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn is-primary",
            text: "重试",
            onClick: () => void refreshAll({ manual: true, forceViews: true }),
          }),
        ]));
      } else {
        const showApprovals = (state.filter === "all" || state.filter === "approvals") && state.approvals.length > 0;
        const showStalled = (state.filter === "all" || state.filter === "stalled") && state.stalledOrError.length > 0;
        const showRunning = (state.filter === "all" || state.filter === "running") && state.running.length > 0;
        const totalActionable = state.approvals.length + state.stalledOrError.length + state.running.length;

        if (showApprovals) {
          bodyChildren.push(el(doc, "section", { class: "ekdp-ck-section", "aria-label": "待审批" }, [
            el(doc, "div", { class: "ekdp-ck-section-head" }, [
              el(doc, "h3", { class: "ekdp-ck-section-title" }, [
                el(doc, "span", { class: "ekdp-ck-dot is-warning", "aria-hidden": "true" }),
                "待审批（高优先级）",
                el(doc, "span", { class: "ekdp-ck-section-count", text: String(state.approvals.length) }),
              ]),
            ]),
            el(doc, "div", { class: "ekdp-ck-list" }, state.approvals.map(item => renderApprovalCard(doc, item, { closeMain: isMainArea }))),
          ]));
        }

        if (showStalled) {
          bodyChildren.push(el(doc, "section", { class: "ekdp-ck-section", "aria-label": "卡住异常" }, [
            el(doc, "div", { class: "ekdp-ck-section-head" }, [
              el(doc, "h3", { class: "ekdp-ck-section-title" }, [
                el(doc, "span", { class: "ekdp-ck-dot is-danger", "aria-hidden": "true" }),
                "卡住异常",
                el(doc, "span", { class: "ekdp-ck-section-count", text: String(state.stalledOrError.length) }),
              ]),
            ]),
            el(doc, "div", { class: "ekdp-ck-list" }, state.stalledOrError.map(item => renderStalledCard(doc, item, { closeMain: isMainArea }))),
          ]));
        }

        if (showRunning) {
          bodyChildren.push(el(doc, "section", { class: "ekdp-ck-section", "aria-label": "运行中" }, [
            el(doc, "div", { class: "ekdp-ck-section-head" }, [
              el(doc, "h3", { class: "ekdp-ck-section-title" }, [
                el(doc, "span", { class: "ekdp-ck-dot is-accent is-live", "aria-hidden": "true" }),
                "运行中",
                el(doc, "span", { class: "ekdp-ck-section-count", text: String(state.running.length) }),
              ]),
            ]),
            el(doc, "div", { class: "ekdp-ck-list" }, state.running.map(item => renderRunningCard(doc, item, { closeMain: isMainArea }))),
          ]));
        }

        if (totalActionable === 0) {
          bodyChildren.push(el(doc, "div", { class: "ekdp-ck-state" }, [
            el(doc, "span", { class: "ekdp-ck-dot is-success", style: "width:10px;height:10px", "aria-hidden": "true" }),
            el(doc, "p", { class: "ekdp-ck-state-title", text: "当前所有会话运行平稳，无待审批或异常任务" }),
            el(doc, "p", {
              class: "ekdp-ck-state-desc",
              text: `已巡检 ${state.scannedCount} 个会话（空闲历史会话自动隐藏）· 卡住阈值 ${state.settings.stallMinutes} 分钟 · 每 ${state.settings.pollSeconds} 秒自动刷新`,
            }),
          ]));
        } else if (!showApprovals && !showStalled && !showRunning) {
          bodyChildren.push(el(doc, "div", { class: "ekdp-ck-state" }, [
            el(doc, "p", { class: "ekdp-ck-state-title", text: "当前筛选分组下暂无条目" }),
            el(doc, "button", {
              type: "button",
              class: "ekdp-ck-btn",
              text: "查看全部态势",
              onClick: () => {
                state.filter = "all";
                notifyRender();
              },
            }),
          ]));
        }
      }

      const footer = el(doc, "footer", { class: "ekdp-ck-foot" }, [
        el(doc, "span", {
          text: `已扫描 ${state.scannedCount} 个会话 · 卡住阈值 ${state.settings.stallMinutes} 分钟 · 轮询 ${state.settings.pollSeconds} 秒`,
        }),
        typeof ctx?.ui?.openSettings === "function"
          ? el(doc, "button", {
              type: "button",
              class: "ekdp-ck-link-btn",
              text: "调整阈值与监视条设置",
              onClick: () => {
                void ctx.ui.openSettings("plugins").catch(() => {});
              },
            })
          : null,
      ]);

      const inner = el(doc, "div", { class: "ekdp-ck-inner" }, [
        header,
        triage,
        banners,
        el(doc, "div", { class: "ekdp-ck-body" }, bodyChildren),
        footer,
      ]);

      root.replaceChildren(inner);
    };

    surfaceListeners.add(draw);
    draw();

    return () => {
      surfaceListeners.delete(draw);
      renderedRoots.delete(root);
      root.remove();
      removeStyle();
    };
  }

  // Subscribe to theme changes across all host variants (ctx.theme.onChange, ctx.ui.onThemeChange, MutationObserver, media query).
  if (typeof ctx?.theme?.onChange === "function") {
    try {
      trackCleanup(ctx.theme.onChange(() => applyThemeAll()));
    } catch {
      // ignore
    }
  } else if (typeof ctx?.ui?.onThemeChange === "function") {
    try {
      trackCleanup(ctx.ui.onThemeChange(() => applyThemeAll()));
    } catch {
      // ignore
    }
  }

  if (typeof document !== "undefined" && document.documentElement && typeof MutationObserver === "function") {
    try {
      const observer = new MutationObserver(() => applyThemeAll());
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-color-scheme", "data-theme", "class"],
      });
      trackCleanup(() => observer.disconnect());
    } catch {
      // ignore
    }
  }

  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    try {
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      const onSchemeChange = () => applyThemeAll();
      if (typeof mq.addEventListener === "function") {
        mq.addEventListener("change", onSchemeChange);
        trackCleanup(() => mq.removeEventListener("change", onSchemeChange));
      }
    } catch {
      // ignore
    }
  }

  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    const onResize = () => {
      if (ctx?.plugin?.surface === "popout") notifyRender();
    };
    const onFocus = () => {
      if (!disposed) void loadSettings(true);
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("focus", onFocus);
    trackCleanup(() => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("focus", onFocus);
    });
  }

  // Subscribe to real-time sanitized activity events.
  trackCleanup(safeSubscribe(ctx, "activity", handleActivityEvent));

  // Mount UI surfaces.
  if (ctx?.sidebarNav?.add && ctx?.plugin?.surface !== "hud" && ctx?.plugin?.surface !== "popout") {
    trackCleanup(
      ctx.sidebarNav.add({
        id: "cockpit-nav",
        title: "驾驶舱",
        icon: ACTIVITY_ICON_PATH,
        open: () => openMainArea(),
      }),
    );
  }

  if (ctx?.rightPanel?.mount) {
    panelHandle = ctx.rightPanel.mount({
      title: "驾驶舱",
      render: element => renderCockpitSurface(element, { compact: true, isMainArea: false }),
    });
    trackCleanup(panelHandle);
    if (ctx?.plugin?.surface === "popout" || ctx?.plugin?.surface === "hud") {
      panelHandle.open?.();
    } else if (ctx?.entry?.add) {
      trackCleanup(
        ctx.entry.add({
          id: "cockpit-panel",
          title: "驾驶舱",
          icon: ACTIVITY_ICON_PATH,
          open: () => {
            panelHandle?.open?.();
            void refreshAll();
          },
        }),
      );
    }
  } else if (ctx?.plugin?.surface === "hud" && ctx?.mainArea?.mount) {
    mainHandle = ctx.mainArea.mount({
      mode: "page",
      render: element => renderCockpitSurface(element, { compact: true, isMainArea: true }),
    });
    trackCleanup(mainHandle);
  } else if (ctx?.plugin?.surface === "hud" && ctx?.ui?.mount) {
    trackCleanup(ctx.ui.mount("floating", element => renderCockpitSurface(element, { compact: true, isMainArea: false })));
  }

  // Register commands.
  if (ctx?.commands?.register) {
    try {
      await ctx.commands.register(COMMAND_OPEN, {
        title: "打开 Agent 驾驶舱",
        run: () => {
          openMainArea();
          return { opened: true };
        },
      });
      trackCleanup(() => {
        void ctx.commands?.unregister?.(COMMAND_OPEN)?.catch?.(() => {});
      });
    } catch (cause) {
      ctx.log?.("warn", `注册命令 ${COMMAND_OPEN} 失败：${errorText(cause)}`);
    }

    try {
      await ctx.commands.register(COMMAND_TOGGLE_HUD, {
        title: "切换置顶迷你监视条",
        run: () => toggleHud(),
      });
      trackCleanup(() => {
        void ctx.commands?.unregister?.(COMMAND_TOGGLE_HUD)?.catch?.(() => {});
      });
    } catch (cause) {
      ctx.log?.("warn", `注册命令 ${COMMAND_TOGGLE_HUD} 失败：${errorText(cause)}`);
    }
  }

  if (typeof globalThis.addEventListener === "function" && !isCurrentWindowHud()) {
    const onHudState = event => {
      if (disposed) return;
      const detail = event?.detail;
      if (!detail || typeof detail !== "object") return;
      if (detail.pluginId && detail.pluginId !== PLUGIN_ID) return;
      const nextOpen = Boolean(detail.open);
      if (state.nativeHudOpen !== nextOpen) {
        state.nativeHudOpen = nextOpen;
        notifyRender();
      }
    };
    globalThis.addEventListener("ekd:hud-state", onHudState);
    trackCleanup(() => {
      globalThis.removeEventListener?.("ekd:hud-state", onHudState);
    });
  }

  await loadSettings(true);
  if (!disposed) {
    await restoreFloatingPrefs();
  }
  if (!disposed) {
    resetPollTimer();
    tickTimer = setInterval(updateLiveClocks, 1000);
    void refreshAll({ forceViews: true });
  }

  function dispose() {
    if (disposed) return;
    const shouldCloseNativeHud = Boolean(state.nativeHudOpen || isCurrentWindowHud());
    disposed = true;
    clearConfirm();
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (tickTimer !== null) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
    for (const id of activeTimeouts) {
      clearTimeout(id);
    }
    activeTimeouts.clear();
    activityDebounceTimer = null;

    closeFloatingHud(false);
    if (shouldCloseNativeHud) {
      void closeNativeHud({ ignoreDisposed: true });
    }
    closeMainArea();
    panelHandle = null;

    for (const handle of cleanupHandles.splice(0, cleanupHandles.length)) {
      try {
        if (typeof handle === "function") handle();
        else handle?.dispose?.();
      } catch {
        // ignore cleanup failures
      }
    }

    styleRegistry.disposeAll();
    if (typeof document !== "undefined" && document.head) {
      for (const node of Array.from(document.head.querySelectorAll(`style[${STYLE_ATTR}="${STYLE_VALUE}"]`))) {
        node.remove();
      }
    }

    surfaceListeners.clear();
    renderedRoots.clear();
    viewCache.clear();
    tasksCache.clear();
    activityById.clear();
    firstSeenApprovals.clear();
    runningSinceMap.clear();
    seenAutoHudApprovals.clear();
    state.busyActions.clear();
    state.cardErrors.clear();
    state.expandedSummaries.clear();
  }

  ctx?.onDispose?.(dispose);

  return {
    status: "active",
    dispose,
  };
}

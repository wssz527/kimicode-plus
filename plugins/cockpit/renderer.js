export const PLUGIN_ID = "kimicode-plus.cockpit";
export const COMMAND_OPEN = "kimicode-plus.cockpit.open";
export const COMMAND_TOGGLE_HUD = "kimicode-plus.cockpit.toggleHud";
export const COMMAND_RECEIVE_GUARD_ALERTS = "kimicode-plus.cockpit.receiveGuardAlerts";
export const COMMAND_GUARD_OPEN = "kimicode-plus.guard.open";
export const COMMAND_GUARD_SNAPSHOT = "kimicode-plus.guard.alertSnapshot";

export function normalizeGuardAlerts(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  return raw.flatMap(alert => {
    if (!alert || typeof alert !== "object") return [];
    const id = typeof alert.id === "string" ? alert.id.trim().slice(0, 160) : "";
    const sessionId = typeof alert.sessionId === "string" ? alert.sessionId.trim().slice(0, 160) : "";
    const kind = alert.kind === "TOOL_LOOP" || alert.kind === "TASK_STALLED" || alert.kind === "CACHE_MISS_SPIKE" ? alert.kind : "";
    if (!id || !sessionId || !kind || seen.has(id)) return [];
    seen.add(id);
    return [{
      id,
      source: "guard",
      sessionId,
      sessionTitle: typeof alert.sessionTitle === "string" ? alert.sessionTitle.trim().slice(0, 160) || sessionId : sessionId,
      kind,
      badgeLabel: kind === "TOOL_LOOP" ? "反复报错" : kind === "TASK_STALLED" ? "后台卡住" : "缓存异常",
      reason: typeof alert.summary === "string" ? alert.summary.trim().slice(0, 500) : "防卡死提醒发现异常，请查看详情。",
      durationMs: Number.isFinite(alert.stalledMs) && alert.stalledMs >= 0 ? alert.stalledMs : 0,
      canAbortSession: false,
      taskId: typeof alert.taskId === "string" ? alert.taskId.slice(0, 160) : "",
      agentId: typeof alert.agentId === "string" ? alert.agentId.slice(0, 160) : "main",
      at: Number.isFinite(alert.at) && alert.at > 0 ? alert.at : Date.now(),
    }];
  }).slice(0, 20);
}

const STYLE_ATTR = "data-ekdp-cockpit-style";
const STYLE_VALUE = "renderer";
const STORAGE_FLOATING_OPEN = "cockpit.floatingHudOpen";
const STORAGE_FLOATING_COLLAPSED = "cockpit.floatingHudCollapsed";
const STORAGE_HUD_GUARD_ALERTS = "cockpit.hudGuardAlerts";
const GUARD_HUD_ALERT_TTL_MS = 120_000;
export const STORAGE_HUD_COLLAPSED = "cockpit:hudCollapsed:v1";

const HUD_COMPACT_HEIGHT = 40;
const HUD_LEGACY_MIN_HEIGHT = 84;
const HUD_COMPACT_EXPANDED_MIN_HEIGHT = 80;
const HUD_EXPANDED_MAX_HEIGHT = 380;
const HUD_MAX_VISIBLE_CARDS = 4;
const HUD_RESIZE_EPSILON_PX = 2;
const HUD_RESIZE_DEBOUNCE_MS = 60;
const HUD_CONTENT_PADDING_Y = 6;
const HUD_CONTENT_GAP = 6;

const ACTIVITY_ICON_PATH = "M22 12h-4l-3 9L9 3l-3 9H2";
const REFRESH_ICON_PATH = "M4 4v5h5M20 20v-5h-5M4 9a9 9 0 0 1 14.85-3.36L20 7M20 15a9 9 0 0 1-14.85 3.36L4 17";
const HUD_ICON_PATH = "M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6Zm8 6h6v5h-6v-5Z";
const CLOSE_ICON_PATH = "M18 6 6 18M6 6l12 12";
const EXPAND_ICON_PATH = "M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7";
const CHEVRON_UP_PATH = "m18 15-6-6-6 6";
const CHEVRON_DOWN_PATH = "m6 9 6 6 6-6";
const BACK_ICON_PATH = "M19 12H5m6-6-6 6 6 6";
const PIN_ICON_PATH = "M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z";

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
]);

const SESSION_PHASES = new Set(["running", "awaiting_approval", "background", "error", "idle"]);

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
.ekdp-ck-root, .ekdp-ck-float { color: var(--ekdp-text); font-family: var(--ekdp-font-ui); font-size: 13px; line-height: 1.45; box-sizing: border-box; color-scheme: light; }
.ekdp-ck-root *, .ekdp-ck-float * { box-sizing: border-box; }
.ekdp-ck-root[data-ekdp-scheme="light"], .ekdp-ck-root[data-color-scheme="light"],
.ekdp-ck-float[data-ekdp-scheme="light"], .ekdp-ck-float[data-color-scheme="light"] {
  color-scheme: light;
  --ekdp-bg: var(--color-bg, #ffffff);
  --ekdp-bg-secondary: var(--color-bg-secondary, var(--panel, #f5f5f5));
  --ekdp-surface: var(--color-surface, #ffffff);
  --ekdp-surface-elevated: var(--color-surface-elevated, #ffffff);
  --ekdp-text: var(--color-text, rgba(0, 0, 0, 0.9));
  --ekdp-text-secondary: var(--color-text-secondary, #626262);
  --ekdp-text-muted: var(--color-text-muted, #686868);
  --ekdp-line: var(--color-line, rgba(0, 0, 0, 0.12));
  --ekdp-border: var(--color-border, var(--color-line, rgba(0, 0, 0, 0.16)));
  --ekdp-hover: var(--color-hover, rgba(0, 0, 0, 0.05));
  --ekdp-active: var(--color-active, rgba(0, 0, 0, 0.09));
  --ekdp-accent: var(--color-accent, var(--blue, #1783ff));
  --ekdp-success: var(--color-success, #27865a);
  --ekdp-warning: var(--color-warning, #b4761f);
  --ekdp-danger: var(--color-danger, #c64b52);
  --ekdp-shadow-sm: var(--shadow-sm, 0 1px 2px rgba(0, 0, 0, 0.06));
  --ekdp-shadow-md: var(--shadow-md, 0 8px 24px rgba(0, 0, 0, 0.12));
}
.ekdp-ck-root[data-ekdp-scheme="dark"], .ekdp-ck-root[data-color-scheme="dark"],
.ekdp-ck-float[data-ekdp-scheme="dark"], .ekdp-ck-float[data-color-scheme="dark"] {
  color-scheme: dark;
  --ekdp-bg: var(--color-bg, #121212);
  --ekdp-bg-secondary: var(--color-bg-secondary, var(--panel2, #1a1a1a));
  --ekdp-surface: var(--color-surface, var(--panel, #1b1b1b));
  --ekdp-surface-elevated: var(--color-surface-elevated, #242424);
  --ekdp-text: var(--color-text, rgba(255, 255, 255, 0.88));
  --ekdp-text-secondary: var(--color-text-secondary, #b4b4b4);
  --ekdp-text-muted: var(--color-text-muted, #8f8f8f);
  --ekdp-line: var(--color-line, rgba(255, 255, 255, 0.12));
  --ekdp-border: var(--color-border, var(--color-line, rgba(255, 255, 255, 0.16)));
  --ekdp-hover: var(--color-hover, rgba(255, 255, 255, 0.06));
  --ekdp-active: var(--color-active, rgba(255, 255, 255, 0.11));
  --ekdp-accent: var(--color-accent, var(--blue, #1a88ff));
  --ekdp-success: var(--color-success, #67ca8c);
  --ekdp-warning: var(--color-warning, #e3b654);
  --ekdp-danger: var(--color-danger, #ff8a8c);
  --ekdp-shadow-sm: var(--shadow-sm, 0 1px 2px rgba(0, 0, 0, 0.28));
  --ekdp-shadow-md: var(--shadow-md, 0 12px 32px rgba(0, 0, 0, 0.45));
}
.ekdp-ck-root { container-type: inline-size; display: flex; flex-direction: column; height: 100%; min-height: 0; min-width: 0; width: 100%; background: var(--ekdp-bg); overflow: hidden; }
.ekdp-ck-inner { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; min-width: 0; width: 100%; max-width: 1040px; margin: 0 auto; }
.ekdp-ck-root.is-compact .ekdp-ck-inner { max-width: none; }
.ekdp-ck-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 16px; border-bottom: 1px solid var(--ekdp-line); background: var(--ekdp-bg); flex-shrink: 0; flex-wrap: wrap; }
.ekdp-ck-root.is-compact .ekdp-ck-head { padding: 10px 12px; }
.ekdp-ck-head-left { display: flex; align-items: center; gap: 8px; min-width: 0; }
.ekdp-ck-title-icon { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: var(--ekdp-radius-sm); background: color-mix(in srgb, var(--ekdp-accent) 12%, transparent); color: var(--ekdp-accent); flex-shrink: 0; }
.ekdp-ck-title-wrap { display: flex; flex-direction: column; min-width: 0; }
.ekdp-ck-title-row { display: flex; align-items: center; gap: 8px; min-width: 0; }
.ekdp-ck-title { color: var(--ekdp-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ekdp-ck-subtitle { margin: 0; font-size: 11.5px; color: var(--ekdp-text-muted); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ekdp-ck-head-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.ekdp-ck-btn { display: inline-flex; align-items: center; justify-content: center; gap: 5px; min-height: 28px; padding: 0 10px; border-radius: var(--ekdp-radius-sm, 6px); border: 1px solid var(--ekdp-border); background: var(--ekdp-surface); color: var(--ekdp-text); font-family: var(--ekdp-font-ui); font-size: 12px; font-weight: 500; line-height: 1; white-space: nowrap; flex-shrink: 0; cursor: pointer; transition: background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease, opacity 0.12s ease; }
.ekdp-ck-btn:hover:not(:disabled) { background: var(--ekdp-hover); border-color: color-mix(in srgb, var(--ekdp-text) 22%, transparent); }
.ekdp-ck-btn:active:not(:disabled) { background: var(--ekdp-active); }
.ekdp-ck-btn:disabled { opacity: 0.52; cursor: not-allowed; }
.ekdp-ck-btn.is-xs { min-height: 24px; height: 24px; padding: 0 8px; font-size: 11.5px; border-radius: var(--ekdp-radius-sm, 6px); }
.ekdp-ck-btn:focus-visible, .ekdp-ck-pill-btn:focus-visible, .ekdp-ck-icon-btn:focus-visible, .ekdp-ck-link-btn:focus-visible { outline: none; box-shadow: 0 0 0 2px color-mix(in srgb, var(--ekdp-accent) 45%, transparent); }
.ekdp-ck-btn.is-primary { border-color: transparent; background: var(--ekdp-accent); color: #ffffff; }
.ekdp-ck-btn.is-primary:hover:not(:disabled) { border-color: transparent; background: color-mix(in srgb, var(--ekdp-accent) 88%, #000000); color: #ffffff; }
.ekdp-ck-btn.is-approve { border-color: transparent; background: var(--ekdp-success); color: #ffffff; }
[data-ekdp-scheme="dark"] .ekdp-ck-btn.is-approve,
[data-color-scheme="dark"] .ekdp-ck-btn.is-approve { background: #218358; color: #ffffff; }
[data-ekdp-scheme="dark"] .ekdp-ck-btn.is-approve:hover:not(:disabled),
[data-color-scheme="dark"] .ekdp-ck-btn.is-approve:hover:not(:disabled) { background: #269464; }
.ekdp-ck-btn.is-danger { border-color: color-mix(in srgb, var(--ekdp-danger) 42%, transparent); background: color-mix(in srgb, var(--ekdp-danger) 10%, transparent); color: var(--ekdp-danger); }
.ekdp-ck-btn.is-danger:hover:not(:disabled) { border-color: color-mix(in srgb, var(--ekdp-danger) 56%, transparent); background: color-mix(in srgb, var(--ekdp-danger) 18%, transparent); }
.ekdp-ck-btn.is-danger-solid { border-color: transparent; background: var(--ekdp-danger); color: #ffffff; }
.ekdp-ck-btn.is-danger-solid:hover:not(:disabled) { border-color: transparent; background: color-mix(in srgb, var(--ekdp-danger) 88%, #000000); }
.ekdp-ck-btn.is-ghost { border-color: transparent; background: transparent; color: var(--ekdp-text-secondary); }
.ekdp-ck-btn.is-ghost:hover:not(:disabled) { border-color: transparent; background: var(--ekdp-hover); color: var(--ekdp-text); }
.ekdp-ck-btn.is-active { border-color: color-mix(in srgb, var(--ekdp-accent) 48%, transparent); background: color-mix(in srgb, var(--ekdp-accent) 12%, transparent); color: var(--ekdp-accent); }
.ekdp-ck-icon-btn { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; padding: 0; flex-shrink: 0; }
.ekdp-ck-link-btn { border: 0; padding: 0; background: transparent; color: var(--ekdp-accent); font-family: var(--ekdp-font-ui); font-size: 11.5px; cursor: pointer; text-decoration: none; white-space: nowrap; flex-shrink: 0; }
.ekdp-ck-link-btn:hover { text-decoration: underline; }
.ekdp-ck-triage { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; padding: 12px 16px 8px; flex-shrink: 0; }
.ekdp-ck-root.is-compact .ekdp-ck-triage { padding: 10px 12px 6px; gap: 6px; }
.ekdp-ck-pill-btn { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 11px; border-radius: var(--ekdp-radius-md); border: 1px solid var(--ekdp-line); background: var(--ekdp-bg-secondary); color: var(--ekdp-text); font-family: var(--ekdp-font-ui); cursor: pointer; text-align: left; transition: border-color 0.12s ease, background-color 0.12s ease; }
.ekdp-ck-pill-btn:hover { background: var(--ekdp-hover); }
.ekdp-ck-pill-btn[aria-pressed="true"] { border-color: var(--ekdp-accent); background: color-mix(in srgb, var(--ekdp-accent) 9%, var(--ekdp-surface)); }
.ekdp-ck-pill-btn.tone-warning.has-items { border-color: color-mix(in srgb, var(--ekdp-warning) 52%, transparent); background: color-mix(in srgb, var(--ekdp-warning) 10%, var(--ekdp-surface)); }
.ekdp-ck-pill-btn.tone-danger.has-items { border-color: color-mix(in srgb, var(--ekdp-danger) 50%, transparent); background: color-mix(in srgb, var(--ekdp-danger) 9%, var(--ekdp-surface)); }
.ekdp-ck-pill-btn.tone-accent.has-items { border-color: color-mix(in srgb, var(--ekdp-accent) 44%, transparent); background: color-mix(in srgb, var(--ekdp-accent) 8%, var(--ekdp-surface)); }
.ekdp-ck-pill-label { display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 500; color: var(--ekdp-text-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ekdp-ck-pill-count { font-size: 16px; font-weight: 600; font-variant-numeric: tabular-nums; line-height: 1; color: var(--ekdp-text); }
.ekdp-ck-pill-btn.tone-warning.has-items .ekdp-ck-pill-count { color: var(--ekdp-warning); }
.ekdp-ck-pill-btn.tone-danger.has-items .ekdp-ck-pill-count { color: var(--ekdp-danger); }
.ekdp-ck-pill-btn.tone-accent.has-items .ekdp-ck-pill-count { color: var(--ekdp-accent); }
.ekdp-ck-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--ekdp-text-muted); flex-shrink: 0; }
.ekdp-ck-dot.is-warning { background: var(--ekdp-warning); }
.ekdp-ck-dot.is-danger { background: var(--ekdp-danger); }
.ekdp-ck-dot.is-accent { background: var(--ekdp-accent); }
.ekdp-ck-dot.is-success { background: var(--ekdp-success); }
.ekdp-ck-dot.is-live { animation: ekdp-ck-pulse 1.8s ease-in-out infinite; }
@keyframes ekdp-ck-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.35; }
}
.ekdp-ck-banners { display: flex; flex-direction: column; gap: 6px; padding: 0 16px 8px; flex-shrink: 0; }
.ekdp-ck-banners:empty { display: none; }
.ekdp-ck-root.is-compact .ekdp-ck-banners { padding: 0 12px 6px; }
.ekdp-ck-banner { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 7px 10px; border-radius: var(--ekdp-radius-sm); border: 1px solid var(--ekdp-line); background: var(--ekdp-bg-secondary); color: var(--ekdp-text-secondary); font-size: 12px; }
.ekdp-ck-banner.is-warning { border-color: color-mix(in srgb, var(--ekdp-warning) 44%, transparent); background: color-mix(in srgb, var(--ekdp-warning) 10%, var(--ekdp-surface)); color: var(--ekdp-warning); }
.ekdp-ck-banner.is-danger { border-color: color-mix(in srgb, var(--ekdp-danger) 44%, transparent); background: color-mix(in srgb, var(--ekdp-danger) 10%, var(--ekdp-surface)); color: var(--ekdp-danger); }
.ekdp-ck-banner.is-success { border-color: color-mix(in srgb, var(--ekdp-success) 42%, transparent); background: color-mix(in srgb, var(--ekdp-success) 10%, var(--ekdp-surface)); color: var(--ekdp-success); }
.ekdp-ck-banner-text { min-width: 0; word-break: break-word; }
.ekdp-ck-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 4px 16px 16px; display: flex; flex-direction: column; gap: 16px; }
.ekdp-ck-root.is-compact .ekdp-ck-body { padding: 4px 12px 12px; gap: 12px; }
.ekdp-ck-section { display: flex; flex-direction: column; gap: 8px; }
.ekdp-ck-section-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.ekdp-ck-section-title { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 12px; font-weight: 600; color: var(--ekdp-text-secondary); letter-spacing: 0.01em; }
.ekdp-ck-section-count { font-variant-numeric: tabular-nums; font-size: 11px; font-weight: 600; padding: 1px 6px; border-radius: 999px; background: var(--ekdp-bg-secondary); border: 1px solid var(--ekdp-line); color: var(--ekdp-text-secondary); }
.ekdp-ck-list { display: flex; flex-direction: column; gap: 8px; }
.ekdp-ck-card { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; min-width: 0; }
.ekdp-ck-card.is-approval { border-left-width: 3px; border-left-color: var(--ekdp-warning); background: color-mix(in srgb, var(--ekdp-warning) 3%, var(--ekdp-surface)); }
.ekdp-ck-card.is-stalled { border-left-width: 3px; border-left-color: var(--ekdp-danger); background: color-mix(in srgb, var(--ekdp-danger) 3%, var(--ekdp-surface)); }
.ekdp-ck-card.is-running { border-left-width: 3px; border-left-color: var(--ekdp-accent); }
.ekdp-ck-card-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; min-width: 0; }
.ekdp-ck-card-ident { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; flex: 1 1 auto; }
.ekdp-ck-session-title { font-size: 13px; font-weight: 600; color: var(--ekdp-text); background: transparent; border: 0; padding: 0; text-align: left; cursor: pointer; min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ekdp-ck-session-title:hover { color: var(--ekdp-accent); text-decoration: underline; }
.ekdp-ck-badge { gap: 4px; border: 1px solid var(--ekdp-line); background: var(--ekdp-bg-secondary); color: var(--ekdp-text-secondary); max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.ekdp-ck-badge.is-mono { font-family: var(--ekdp-font-mono); }
.ekdp-ck-badge.is-tabular { font-variant-numeric: tabular-nums; }
.ekdp-ck-badge.is-warning { border-color: color-mix(in srgb, var(--ekdp-warning) 44%, transparent); background: color-mix(in srgb, var(--ekdp-warning) 12%, transparent); color: var(--ekdp-warning); }
.ekdp-ck-badge.is-danger { border-color: color-mix(in srgb, var(--ekdp-danger) 44%, transparent); background: color-mix(in srgb, var(--ekdp-danger) 12%, transparent); color: var(--ekdp-danger); }
.ekdp-ck-badge.is-accent { border-color: color-mix(in srgb, var(--ekdp-accent) 44%, transparent); background: color-mix(in srgb, var(--ekdp-accent) 12%, transparent); color: var(--ekdp-accent); }
.ekdp-ck-badge.is-success { border-color: color-mix(in srgb, var(--ekdp-success) 44%, transparent); background: color-mix(in srgb, var(--ekdp-success) 12%, transparent); color: var(--ekdp-success); }
.ekdp-ck-timer { font-size: 11.5px; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--ekdp-text-secondary); white-space: nowrap; flex-shrink: 0; }
.ekdp-ck-card.is-approval .ekdp-ck-timer { color: var(--ekdp-warning); }
.ekdp-ck-card.is-stalled .ekdp-ck-timer { color: var(--ekdp-danger); }
.ekdp-ck-detail-box { display: flex; flex-direction: column; gap: 4px; padding: 7px 9px; border-radius: var(--ekdp-radius-sm); border: 1px solid var(--ekdp-line); background: var(--ekdp-bg-secondary); min-width: 0; }
.ekdp-ck-tool-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.ekdp-ck-summary { margin: 0; font-family: var(--ekdp-font-mono); font-size: 11.5px; line-height: 1.45; color: var(--ekdp-text); white-space: pre-wrap; word-break: break-word; max-height: 76px; overflow: hidden; }
.ekdp-ck-summary.is-expanded { max-height: 280px; overflow-y: auto; }
.ekdp-ck-reason { margin: 0; font-size: 12px; color: var(--ekdp-text-secondary); word-break: break-word; }
.ekdp-ck-meta-strip { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.ekdp-ck-context-wrap { display: inline-flex; align-items: center; gap: 6px; }
.ekdp-ck-context-bar { width: 52px; height: 4px; border-radius: 999px; background: var(--ekdp-line); overflow: hidden; flex-shrink: 0; }
.ekdp-ck-context-fill { height: 100%; border-radius: 999px; background: var(--ekdp-accent); }
.ekdp-ck-context-fill.is-warn { background: var(--ekdp-warning); }
.ekdp-ck-context-fill.is-high { background: var(--ekdp-danger); }
.ekdp-ck-subtasks { display: flex; flex-direction: column; gap: 5px; padding-top: 2px; }
.ekdp-ck-subtask-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 5px 8px; border-radius: var(--ekdp-radius-sm); border: 1px solid var(--ekdp-line); background: var(--ekdp-bg-secondary); min-width: 0; }
.ekdp-ck-subtask-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 auto; }
.ekdp-ck-subtask-title { font-size: 11.5px; font-weight: 500; color: var(--ekdp-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ekdp-ck-subtask-meta { font-size: 11px; color: var(--ekdp-text-muted); font-variant-numeric: tabular-nums; }
.ekdp-ck-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.ekdp-ck-card-error { margin: 0; font-size: 11.5px; color: var(--ekdp-danger); word-break: break-word; }
.ekdp-ck-state { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 28px 18px; border-radius: var(--ekdp-radius-md); border: 1px dashed var(--ekdp-border); background: var(--ekdp-bg-secondary); text-align: center; }
.ekdp-ck-state-title { margin: 0; font-size: 13.5px; font-weight: 600; color: var(--ekdp-text); }
.ekdp-ck-state-desc { margin: 0; font-size: 12px; color: var(--ekdp-text-muted); font-variant-numeric: tabular-nums; max-width: 420px; }
.ekdp-ck-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 16px; border-top: 1px solid var(--ekdp-line); background: var(--ekdp-bg); color: var(--ekdp-text-muted); font-size: 11.5px; font-variant-numeric: tabular-nums; flex-shrink: 0; flex-wrap: wrap; }
.ekdp-ck-root.is-compact .ekdp-ck-foot { padding: 7px 12px; }
.ekdp-ck-root.is-hud { container-type: inline-size; display: flex; flex-direction: column; background: var(--ekdp-surface); height: 100%; min-height: 0; overflow: hidden; border: 1px solid var(--ekdp-border); }
.ekdp-ck-root.is-hud.is-collapsed { justify-content: center; align-items: stretch; -webkit-app-region: drag; }
.ekdp-ck-root.is-hud.is-collapsed.is-collapsed-compact { padding: 0; background: var(--ekdp-bg-secondary); border-radius: 10px; }
.ekdp-ck-root.is-hud.is-collapsed.is-collapsed-centered { padding: 8px; background: var(--ekdp-bg-secondary); }
.ekdp-ck-hud-bar { display: flex; align-items: center; justify-content: space-between; gap: 6px; height: 40px; min-height: 38px; padding: 0 8px; border-bottom: 1px solid var(--ekdp-line); background: var(--ekdp-bg-secondary); -webkit-app-region: drag; user-select: none; flex-shrink: 0; min-width: 0; flex-wrap: nowrap; }
.ekdp-ck-root.is-hud.is-collapsed.is-collapsed-compact .ekdp-ck-hud-bar { height: 100%; border-bottom: 0; background: transparent; }
.ekdp-ck-root.is-hud.is-collapsed.is-collapsed-centered .ekdp-ck-hud-bar { height: 40px; border: 1px solid var(--ekdp-border); border-radius: 10px; background: var(--ekdp-surface-elevated); box-shadow: var(--ekdp-shadow-sm); }
.ekdp-ck-hud-left { display: flex; align-items: center; gap: 6px; flex: 0 0 auto; min-width: 0; }
.ekdp-ck-hud-calm-tag { font-size: 11px; font-weight: 500; color: var(--ekdp-text-muted); white-space: nowrap; flex-shrink: 0; }
.ekdp-ck-hud-calm-tag.is-danger { color: var(--ekdp-danger); }
.ekdp-ck-hud-grip { flex: 1 1 6px; min-width: 4px; height: 100%; -webkit-app-region: drag; }
.ekdp-ck-hud-nodrag { -webkit-app-region: no-drag; }
.ekdp-ck-hud-pills { display: flex; align-items: center; gap: 4px; -webkit-app-region: no-drag; flex: 0 1 auto; min-width: 0; flex-wrap: nowrap; overflow: hidden; }
.ekdp-ck-hud-pill { display: inline-flex; align-items: center; justify-content: center; gap: 4px; height: 24px; padding: 0 7px; border-radius: 999px; border: 1px solid var(--ekdp-line); background: var(--ekdp-surface); color: var(--ekdp-text-secondary); font-family: var(--ekdp-font-ui); font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; flex-shrink: 0; cursor: pointer; -webkit-app-region: no-drag; transition: border-color 0.12s ease, background-color 0.12s ease, box-shadow 0.12s ease, color 0.12s ease; }
.ekdp-ck-hud-pill.is-calm { background: transparent; color: var(--ekdp-text-muted); border-color: color-mix(in srgb, var(--ekdp-line) 80%, transparent); font-weight: 500; }
.ekdp-ck-hud-pill:hover { background: var(--ekdp-hover); color: var(--ekdp-text); }
.ekdp-ck-hud-pill.is-warning { border-color: color-mix(in srgb, var(--ekdp-warning) 52%, transparent); background: color-mix(in srgb, var(--ekdp-warning) 14%, var(--ekdp-surface)); color: var(--ekdp-warning); }
.ekdp-ck-hud-pill.is-danger { border-color: color-mix(in srgb, var(--ekdp-danger) 50%, transparent); background: color-mix(in srgb, var(--ekdp-danger) 14%, var(--ekdp-surface)); color: var(--ekdp-danger); }
.ekdp-ck-hud-pill.is-accent { border-color: color-mix(in srgb, var(--ekdp-accent) 46%, transparent); background: color-mix(in srgb, var(--ekdp-accent) 12%, var(--ekdp-surface)); color: var(--ekdp-accent); }
.ekdp-ck-hud-pill.is-selected { border-color: var(--ekdp-accent); box-shadow: 0 0 0 1px var(--ekdp-accent); color: var(--ekdp-accent); }
.ekdp-ck-hud-pill.is-warning.is-selected { border-color: var(--ekdp-warning); box-shadow: 0 0 0 1px var(--ekdp-warning); color: var(--ekdp-warning); }
.ekdp-ck-hud-pill.is-danger.is-selected { border-color: var(--ekdp-danger); box-shadow: 0 0 0 1px var(--ekdp-danger); color: var(--ekdp-danger); }
.ekdp-ck-hud-pill.is-accent.is-selected { border-color: var(--ekdp-accent); box-shadow: 0 0 0 1px var(--ekdp-accent); color: var(--ekdp-accent); }
.ekdp-ck-hud-controls { display: flex; align-items: center; gap: 2px; -webkit-app-region: no-drag; flex: 0 0 auto; flex-shrink: 0; flex-wrap: nowrap; }
.ekdp-ck-hud-icon-btn { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border-radius: 6px; border: 1px solid transparent; background: transparent; color: var(--ekdp-text-secondary); cursor: pointer; flex-shrink: 0; -webkit-app-region: no-drag; transition: background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease; }
.ekdp-ck-hud-icon-btn:hover:not(:disabled) { background: var(--ekdp-hover); color: var(--ekdp-text); }
.ekdp-ck-hud-icon-btn:disabled { opacity: 0.45; cursor: default; }
.ekdp-ck-hud-pin.is-pinned { color: var(--ekdp-accent); background: color-mix(in srgb, var(--ekdp-accent) 14%, transparent); border-color: color-mix(in srgb, var(--ekdp-accent) 40%, transparent); }
.ekdp-ck-hud-icon-btn:focus-visible, .ekdp-ck-hud-pill:focus-visible, .ekdp-ck-hud-empty-filter:focus-visible { outline: none; box-shadow: 0 0 0 2px color-mix(in srgb, var(--ekdp-accent) 45%, transparent); }
.ekdp-ck-hud-body { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; overflow-y: auto; overflow-x: hidden; scroll-behavior: smooth; -webkit-app-region: no-drag; scrollbar-width: thin; scrollbar-color: var(--ekdp-border) transparent; }
.ekdp-ck-hud-body::-webkit-scrollbar { width: 5px; height: 5px; }
.ekdp-ck-hud-body::-webkit-scrollbar-track { background: transparent; }
.ekdp-ck-hud-body::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--ekdp-text-muted) 42%, transparent); border-radius: 999px; }
.ekdp-ck-hud-body::-webkit-scrollbar-thumb:hover { background: color-mix(in srgb, var(--ekdp-text-muted) 68%, transparent); }
.ekdp-ck-hud-content { display: flex; flex-direction: column; justify-content: flex-start; gap: 6px; padding: 6px 8px; flex-shrink: 0; min-width: 0; }
.ekdp-ck-hud-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; min-height: 48px; padding: 6px 9px; border-radius: 8px; border: 1px solid var(--ekdp-line); border-left-width: 3px; background: var(--ekdp-bg-secondary); cursor: pointer; transition: background-color 0.12s ease, border-color 0.12s ease; flex-shrink: 0; }
.ekdp-ck-hud-item:hover { background: var(--ekdp-hover); }
.ekdp-ck-hud-item.is-approval { border-left-color: var(--ekdp-warning); background: color-mix(in srgb, var(--ekdp-warning) 5%, var(--ekdp-surface)); }
.ekdp-ck-hud-item.is-approval:hover { background: color-mix(in srgb, var(--ekdp-warning) 10%, var(--ekdp-surface)); }
.ekdp-ck-hud-item.is-stalled { border-left-color: var(--ekdp-danger); background: color-mix(in srgb, var(--ekdp-danger) 5%, var(--ekdp-surface)); }
.ekdp-ck-hud-item.is-stalled:hover { background: color-mix(in srgb, var(--ekdp-danger) 10%, var(--ekdp-surface)); }
.ekdp-ck-hud-item.is-running { border-left-color: var(--ekdp-accent); }
.ekdp-ck-hud-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; }
.ekdp-ck-hud-info { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 auto; }
.ekdp-ck-hud-title-line { display: flex; align-items: center; gap: 5px; min-width: 0; flex-wrap: nowrap; }
.ekdp-ck-hud-title-line > .ekdp-ck-badge { flex-shrink: 0; white-space: nowrap; }
.ekdp-ck-hud-session { font-size: 12px; font-weight: 600; color: var(--ekdp-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; flex: 0 1 auto; }
.ekdp-ck-hud-snippet { font-family: var(--ekdp-font-mono); font-size: 11px; color: var(--ekdp-text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ekdp-ck-hud-snippet.is-error { font-family: var(--ekdp-font-ui); color: var(--ekdp-danger); }
.ekdp-ck-hud-btns { display: flex; align-items: center; gap: 4px; flex-shrink: 0; flex-wrap: nowrap; }
.ekdp-ck-hud-calm { font-size: 12px; color: var(--ekdp-text-muted); display: flex; align-items: center; gap: 6px; padding: 6px 4px; min-height: 28px; }
.ekdp-ck-hud-empty-filter { display: flex; align-items: center; justify-content: center; width: 100%; padding: 8px 10px; border-radius: 8px; border: 1px dashed var(--ekdp-line); background: transparent; color: var(--ekdp-text-muted); font-family: var(--ekdp-font-ui); font-size: 11.5px; cursor: pointer; transition: background-color 0.12s ease, color 0.12s ease; }
.ekdp-ck-hud-empty-filter:hover { background: var(--ekdp-hover); color: var(--ekdp-accent); }
.ekdp-ck-hud-notice { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 4px 8px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--ekdp-accent) 32%, transparent); background: color-mix(in srgb, var(--ekdp-accent) 8%, var(--ekdp-surface)); color: var(--ekdp-text-secondary); font-size: 11px; flex-shrink: 0; }
.ekdp-ck-float { position: fixed; right: 16px; bottom: 16px; z-index: 9300; pointer-events: auto; max-width: min(440px, calc(100vw - 32px)); }
.ekdp-ck-float-card { display: flex; flex-direction: column; border-radius: var(--ekdp-radius-lg); border: 1px solid var(--ekdp-border); background: var(--ekdp-surface-elevated); box-shadow: var(--ekdp-shadow-md); overflow: hidden; }
.ekdp-ck-float-bar { display: flex; align-items: center; justify-content: space-between; gap: 6px; min-height: 40px; padding: 6px 8px; background: var(--ekdp-bg-secondary); flex-wrap: nowrap; }
.ekdp-ck-float-card.is-expanded .ekdp-ck-float-bar { border-bottom: 1px solid var(--ekdp-line); }
.ekdp-ck-float-left { display: flex; align-items: center; gap: 6px; min-width: 0; flex: 1 1 auto; }
.ekdp-ck-float-body { display: flex; flex-direction: column; gap: 6px; padding: 8px; background: var(--ekdp-surface); max-height: 280px; overflow-y: auto; scroll-behavior: smooth; }
.ekdp-ck-float-mode-note { font-size: 11px; color: var(--ekdp-text-muted); display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.ekdp-ck-filter-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 10px; border-radius: var(--ekdp-radius-sm); border: 1px solid color-mix(in srgb, var(--ekdp-accent) 28%, var(--ekdp-line)); background: color-mix(in srgb, var(--ekdp-accent) 7%, var(--ekdp-surface)); font-size: 12px; color: var(--ekdp-text-secondary); }
.ekdp-ck-recent-list { display: flex; flex-direction: column; gap: 6px; }
.ekdp-ck-recent-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 11px; border-radius: var(--ekdp-radius-md); border: 1px solid var(--ekdp-line); background: var(--ekdp-surface); cursor: pointer; text-align: left; width: 100%; font-family: var(--ekdp-font-ui); transition: background-color 0.12s ease, border-color 0.12s ease; }
.ekdp-ck-recent-row:hover { background: var(--ekdp-hover); border-color: var(--ekdp-border); }
.ekdp-ck-recent-row:focus-visible { outline: none; box-shadow: 0 0 0 2px color-mix(in srgb, var(--ekdp-accent) 45%, transparent); }
.ekdp-ck-recent-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 auto; }
.ekdp-ck-recent-title { font-size: 12.5px; font-weight: 600; color: var(--ekdp-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ekdp-ck-recent-meta { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 11.5px; color: var(--ekdp-text-muted); font-variant-numeric: tabular-nums; }
.ekdp-ck-state-actions { display: flex; align-items: center; justify-content: center; gap: 8px; flex-wrap: wrap; margin-top: 4px; }
@container (max-width: 360px) {
  .ekdp-ck-hud-calm-tag { display: none; }
  .ekdp-ck-hud-pill { padding: 0 6px; font-size: 10.5px; }
}
@container (max-width: 332px) {
  .ekdp-ck-hud-bar { padding: 0 6px; gap: 4px; }
  .ekdp-ck-hud-pills { gap: 3px; }
  .ekdp-ck-hud-pill { padding: 0 5px; height: 22px; }
  .ekdp-ck-hud-controls { gap: 1px; }
  .ekdp-ck-hud-icon-btn { width: 22px; height: 22px; }
  .ekdp-ck-hud-open-secondary { display: none; }
}
@container (max-width: 440px) {
  .ekdp-ck-triage { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .ekdp-ck-pill-btn { padding: 7px 8px; flex-direction: column; align-items: flex-start; gap: 4px; }
  .ekdp-ck-card-top { flex-direction: column; gap: 4px; }
}
@media (prefers-reduced-motion: reduce) {
  .ekdp-ck-dot.is-live { animation: none; }
  .ekdp-ck-hud-body, .ekdp-ck-float-body { scroll-behavior: auto; }
  .ekdp-ck-btn, .ekdp-ck-pill-btn, .ekdp-ck-icon-btn, .ekdp-ck-hud-icon-btn, .ekdp-ck-hud-pill { transition: none; }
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

function viewHasExplicitApprovalSchema(view) {
  return Boolean(view && Object.hasOwn(view, "approvals"));
}

function currentApprovals(view) {
  return Array.isArray(view?.approvals) ? view.approvals.filter(item => typeof item?.id === "string" && item.id) : [];
}

function viewHasActiveApprovals(view) {
  return viewHasExplicitApprovalSchema(view) ? currentApprovals(view).length > 0
    : parsePendingInteraction(view?.session?.pending_interaction).active;
}

function collectLiveViewInteractionIds(view) {
  return new Set(currentApprovals(view).map(item => item.id));
}

function stripApprovalsFromView(view, targetInteractionId = null) {
  const approvals = targetInteractionId ? currentApprovals(view).filter(item => item.id !== targetInteractionId) : [];
  const session = view.session && { ...view.session };
  if (session && !approvals.length) {
    session.pending_interaction = "none";
    for (const key of ["status", "activity"]) {
      if (WAITING_APPROVAL_STATES.has(String(session[key]).toLowerCase())) session[key] = "idle";
    }
  }
  return { ...view, session, approvals };
}

function normalizeSessionItem(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = firstNonEmptyString(raw.id, raw.session_id, raw.sessionId);
  if (!id) return null;
  const status = firstNonEmptyString(raw.status, raw.state).toLowerCase();
  const activity = firstNonEmptyString(raw.activity).toLowerCase();
  const phase = firstNonEmptyString(raw.phase).toLowerCase();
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
    phase: SESSION_PHASES.has(phase) ? phase : "",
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

function parseApprovalObject(item, session, activityHint, firstSeenMap, nowMs) {
  const interactionId = typeof item.id === "string" ? item.id.trim() : "";
  const question = item.questions?.[0];
  const isQuestion = item.kind === "question" || Boolean(question);
  const toolName = firstNonEmptyString(item.toolName, activityHint?.toolName, isQuestion ? "交互提问" : "", item.title) || "待审批操作";
  const summary = firstNonEmptyString(item.detail, question?.question, question?.header, item.title !== toolName ? item.title : "");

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
  const viewApprovals = currentApprovals(view);
  const viewPendingInfo = parsePendingInteraction(view?.session?.pending_interaction);
  const sessionPendingExplicitNone = parsePendingInteraction(session.raw?.pending_interaction).explicitNone;
  const viewExplicitlyCleared = viewAuthoritative && !viewApprovals.length && !viewPendingInfo.active;
  for (const item of viewApprovals) {
    push(parseApprovalObject(item, session, activityHint, firstSeenMap, nowMs));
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
          || WAITING_APPROVAL_STATES.has(view?.session ? viewStatus : session.status)
          || WAITING_APPROVAL_STATES.has(view?.session ? viewStatus : session.activity),
        );
    if (hasApprovalFlag) {
      push(parseApprovalObject({
        id: pendingId,
        kind: isPendingQuestion ? "question" : "approval",
        toolName: activityHint?.toolName || (isPendingQuestion ? "等待回复" : "待审批操作"),
        detail: isPendingQuestion
          ? "对话正在等待回复，请打开对话直接回复"
          : "对话有待确认操作，请刷新或打开对话处理",
      }, session, activityHint, firstSeenMap, nowMs));
    }
  }

  return results;
}

function taskIdOf(task) {
  return firstNonEmptyString(task?.task_id, task?.taskId, task?.id);
}

function normalizeTaskItem(raw, taskId, sessionId, nowMs, previous) {
  const status = firstNonEmptyString(raw.status, raw.state).toLowerCase();
  const outcome = firstNonEmptyString(raw.outcome).toLowerCase();
  const startedAtMs = parseTimestampMs(raw.started_at ?? raw.startedAt ?? raw.created_at ?? raw.createdAt) || previous?.startedAtMs || 0;
  const endedAtMs = parseTimestampMs(raw.ended_at ?? raw.endedAt);
  const detached = raw.detached ?? previous?.detached;
  const active = detached !== false && ACTIVE_TASK_STATES.has(status) && !endedAtMs;
  const failed = FAILED_TASK_STATES.has(status) || FAILED_TASK_STATES.has(outcome) || Boolean(firstNonEmptyString(raw.error));
  const elapsedMs = startedAtMs ? Math.max(0, (endedAtMs || nowMs) - startedAtMs) : 0;

  return {
    taskId,
    sessionId: firstNonEmptyString(raw.session_id, raw.sessionId, sessionId),
    agentId: firstNonEmptyString(raw.agent_id, raw.agentId, raw.child_agent_id, raw.childAgentId) || "main",
    kind: firstNonEmptyString(raw.kind) || "task",
    status: status || "unknown",
    outcome,
    detached,
    phase: firstNonEmptyString(raw.phase),
    description: firstNonEmptyString(raw.description, raw.command, raw.result_summary, raw.resultSummary, raw.state_reason, raw.stateReason, previous?.description) || `任务 ${taskId.slice(0, 8)}`,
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
  const snapshotIds = extraTasks && new Set(extraTasks.map(taskIdOf));
  const ingest = (list, allowedIds) => {
    if (!Array.isArray(list)) return;
    for (const raw of list) {
      const taskId = taskIdOf(raw);
      if (!taskId || (allowedIds && !allowedIds.has(taskId))) continue;
      byId.set(taskId, normalizeTaskItem(raw, taskId, sessionId, nowMs, byId.get(taskId)));
    }
  };
  ingest(view?.tasks, snapshotIds);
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
  const viewStatus = firstNonEmptyString(view?.session?.status).toLowerCase();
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
  if (activityHint?.turnStartedMs > 0) return activityHint.turnStartedMs;
  const turns = Array.isArray(view?.turns) ? view.turns : [];
  if (turns.length > 0) {
    const lastTurn = turns[turns.length - 1];
    const started = parseTimestampMs(lastTurn?.started_at ?? lastTurn?.startedAt);
    if (started > 0 && !lastTurn?.ended_at && !lastTurn?.endedAt) {
      return started;
    }
  }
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
  const recentIdle = [];
  let scannedCount = 0;

  for (const raw of rawSessions || []) {
    const session = normalizeSessionItem(raw);
    if (!session) continue;
    scannedCount += 1;

    const view = viewsById.get(session.id) || null;
    const viewFetchedAt = Number(viewFetchedAtById?.get?.(session.id)) || 0;
    const extraTasks = tasksById.get(session.id);
    const activityHint = activityById.get(session.id) || null;
    const viewPhase = firstNonEmptyString(view?.session?.phase, view?.phase).toLowerCase();
    const reportedPhase = session.phase || (SESSION_PHASES.has(viewPhase) ? viewPhase : "");
    const turnEnded = activityHint?.turnEndedMs > 0 && session.updatedAtMs <= activityHint.turnEndedMs;
    const phase = turnEnded && (reportedPhase === "running" || reportedPhase === "awaiting_approval") ? "" : reportedPhase;
    const isBackground = phase === "background";
    const listIdle = !session.busy && !session.mainTurnActive && (session.status === "idle" || session.activity === "idle");
    const currentView = turnEnded || listIdle ? null : view;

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

    const tasks = phase === "idle" || phase === "awaiting_approval" || phase === "error" || (turnEnded && !isBackground) || (!phase && listIdle)
      ? [] : mergeSessionTasks(mergedSession.id, isBackground ? view : currentView, extraTasks, activityHint, nowMs);
    const activeTasks = tasks.filter(t => t.active);
    const stalledTasks = activeTasks
      .filter(t => t.startedAtMs > 0 && nowMs - t.startedAtMs >= stallMs)
      .sort((a, b) => b.elapsedMs - a.elapsedMs);

    const sessionApprovals = phase === "awaiting_approval" || (!phase && !turnEnded)
      ? extractPendingApprovals(mergedSession, view, activityHint, firstSeenApprovals, nowMs, viewFetchedAt) : [];
    if (phase === "awaiting_approval" && sessionApprovals.length === 0) {
      const source = session.hasPendingInteraction ? session : mergedSession;
      sessionApprovals.push(parseApprovalObject({ id: source.pendingInteractionId, kind: source.pendingInteractionKind },
        mergedSession, activityHint, firstSeenApprovals, nowMs));
    }
    const hasApproval = sessionApprovals.length > 0;
    approvals.push(...sessionApprovals);

    const viewStatus = firstNonEmptyString(currentView?.session?.status).toLowerCase();
    const viewActivity = firstNonEmptyString(currentView?.session?.activity).toLowerCase();
    const viewIdle = viewStatus === "idle" || viewActivity === "idle";
    const isRunning = phase ? (phase === "running" || isBackground) : !turnEnded && Boolean(
      session.busy || session.mainTurnActive || ACTIVE_SESSION_STATES.has(session.activity)
      || (!listIdle && ACTIVE_SESSION_STATES.has(session.status))
      || currentView?.session?.busy || currentView?.session?.main_turn_active
      || ACTIVE_SESSION_STATES.has(viewActivity) || (!viewIdle && ACTIVE_SESSION_STATES.has(viewStatus))
      || activeTasks.length > 0,
    );

    if (mergedSession.archived && !hasApproval && !isRunning) {
      continue;
    }

    if (!isRunning) {
      runningSinceMap.delete(mergedSession.id);
    }

    const errorInfo = phase === "error" ? {
      kind: "error", label: "报错中断",
      reason: firstNonEmptyString(activityHint?.lastError, view?.turnsError, session.lastTurnReason, "会话异常中断"),
    } : !phase ? detectSessionError(session, currentView, activityHint, isRunning) : null;
    const lastProgressMs = resolveLastProgressMs(mergedSession, currentView, activityHint, isRunning ? runningSinceMap : null, nowMs);
    const silentMs = Math.max(0, nowMs - lastProgressMs);
    const isSessionStalled = isRunning && !hasApproval && silentMs >= stallMs;

    if (errorInfo || (!isBackground && (isSessionStalled || stalledTasks.length > 0))) {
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
      const startedAtMs = isBackground
        ? Math.min(lastProgressMs, ...activeTasks.map(task => task.startedAtMs || lastProgressMs))
        : resolveRunStartMs(mergedSession, currentView, activityHint, runningSinceMap, nowMs);
      running.push({
        key: `running:${mergedSession.id}`,
        sessionId: mergedSession.id,
        sessionTitle: mergedSession.title,
        cwd: mergedSession.cwd,
        cwdShort: mergedSession.cwdShort,
        model: mergedSession.model,
        activeTool: isBackground ? "" : (activityHint?.activeTool || ""),
        isBackground,
        activeTaskCount: activeTasks.length,
        activeTasks,
        startedAtMs,
        elapsedMs: Math.max(0, nowMs - startedAtMs),
        usage: mergedSession.usage,
      });
    } else if (!hasApproval && !mergedSession.archived) {
      const updatedMs = Math.max(mergedSession.updatedAtMs || 0, activityHint?.lastActivityMs || 0);
      recentIdle.push({
        key: `recent:${mergedSession.id}`,
        sessionId: mergedSession.id,
        sessionTitle: mergedSession.title,
        cwd: mergedSession.cwd,
        cwdShort: mergedSession.cwdShort,
        model: mergedSession.model,
        updatedAtMs: updatedMs,
        idleMs: updatedMs > 0 ? Math.max(0, nowMs - updatedMs) : 0,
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
  recentIdle.sort((a, b) => b.updatedAtMs - a.updatedAtMs);

  return { approvals, stalledOrError, running, recentIdle: recentIdle.slice(0, 6), scannedCount };
}

export function hasHostFeature(ctx, feature) {
  return Array.isArray(ctx?.host?.features) && ctx.host.features.includes(feature);
}

export function resolveCollapsedLayoutMode({ supportsCompact = false, actualHeight = 0 } = {}) {
  if (!supportsCompact) return "centered";
  if (Number.isFinite(actualHeight) && actualHeight > HUD_COMPACT_HEIGHT + 4) {
    return "centered";
  }
  return "compact";
}

function safeGetComputedStyle(el) {
  if (!el || typeof globalThis.getComputedStyle !== "function") return null;
  try {
    return globalThis.getComputedStyle(el);
  } catch {
    return null;
  }
}

function parseCssPx(value, fallback) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number.parseFloat(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

export function measureHudTargetHeight(root, {
  collapsed = false,
  supportsCompact = false,
  observedHeights = null,
} = {}) {
  if (collapsed) {
    return supportsCompact ? HUD_COMPACT_HEIGHT : HUD_LEGACY_MIN_HEIGHT;
  }
  if (!root) return 0;

  const barEl = root.querySelector?.(".ekdp-ck-hud-bar") || null;
  const contentEl = root.querySelector?.(".ekdp-ck-hud-content") || root.querySelector?.(".ekdp-ck-hud-body") || null;
  if (!contentEl) return 0;

  const readHeight = node => {
    if (!node) return 0;
    const rect = typeof node.getBoundingClientRect === "function" ? node.getBoundingClientRect() : null;
    if (rect && Number.isFinite(rect.height) && rect.height > 0) return rect.height;
    if (Number.isFinite(node.offsetHeight) && node.offsetHeight > 0) return node.offsetHeight;
    const observed = observedHeights?.get?.(node);
    if (Number.isFinite(observed) && observed > 0) return observed;
    if (Number.isFinite(node.scrollHeight) && node.scrollHeight > 0) return node.scrollHeight;
    return 0;
  };

  const cs = safeGetComputedStyle(contentEl);
  const padTop = parseCssPx(cs?.paddingTop, HUD_CONTENT_PADDING_Y);
  const padBottom = parseCssPx(cs?.paddingBottom, HUD_CONTENT_PADDING_Y);
  const gap = parseCssPx(cs?.rowGap || cs?.gap, HUD_CONTENT_GAP);

  const rootCs = safeGetComputedStyle(root);
  const borderY = rootCs
    ? parseCssPx(rootCs.borderTopWidth, 1) + parseCssPx(rootCs.borderBottomWidth, 1)
    : 2;

  const barMeasured = readHeight(barEl);
  const barHeight = barMeasured > 0 ? barMeasured : HUD_COMPACT_HEIGHT;

  const items = typeof contentEl.querySelectorAll === "function"
    ? Array.from(contentEl.querySelectorAll(".ekdp-ck-hud-item"))
    : [];

  let bodyHeight = 0;
  if (items.length > HUD_MAX_VISIBLE_CARDS) {
    const fourth = items[HUD_MAX_VISIBLE_CARDS - 1];
    const contentRect = typeof contentEl.getBoundingClientRect === "function" ? contentEl.getBoundingClientRect() : null;
    const fourthRect = typeof fourth.getBoundingClientRect === "function" ? fourth.getBoundingClientRect() : null;
    if (
      contentRect && fourthRect
      && Number.isFinite(contentRect.top)
      && Number.isFinite(fourthRect.bottom)
      && fourthRect.height > 0
      && fourthRect.bottom > contentRect.top
    ) {
      bodyHeight = (fourthRect.bottom - contentRect.top) + padBottom;
    } else if (
      Number.isFinite(fourth.offsetTop)
      && fourth.offsetTop > 0
      && Number.isFinite(fourth.offsetHeight)
      && fourth.offsetHeight > 0
    ) {
      bodyHeight = fourth.offsetTop + fourth.offsetHeight + padBottom;
    } else {
      const noticeEl = contentEl.querySelector?.(".ekdp-ck-hud-notice") || null;
      const noticeHeight = readHeight(noticeEl);
      let cardsHeight = 0;
      let measuredCards = 0;
      for (let i = 0; i < HUD_MAX_VISIBLE_CARDS; i += 1) {
        const h = readHeight(items[i]);
        if (h > 0) {
          cardsHeight += h;
          measuredCards += 1;
        }
      }
      if (measuredCards === HUD_MAX_VISIBLE_CARDS) {
        const noticeBlock = noticeHeight > 0 ? noticeHeight + gap : 0;
        bodyHeight = padTop + noticeBlock + cardsHeight + gap * (HUD_MAX_VISIBLE_CARDS - 1) + padBottom;
      } else {
        const totalMeasured = readHeight(contentEl);
        if (totalMeasured > 0) {
          const noticeBlock = noticeHeight > 0 ? noticeHeight + gap : 0;
          const innerTotal = Math.max(0, totalMeasured - padTop - padBottom - noticeBlock);
          const perCard = innerTotal / items.length;
          bodyHeight = padTop + noticeBlock + perCard * HUD_MAX_VISIBLE_CARDS + padBottom;
        }
      }
    }
  } else {
    bodyHeight = readHeight(contentEl);
    if (bodyHeight <= 0) {
      const kids = Array.from(contentEl.children || []);
      let sum = 0;
      let count = 0;
      for (const kid of kids) {
        const h = readHeight(kid);
        if (h > 0) {
          sum += h;
          count += 1;
        }
      }
      if (count > 0) {
        bodyHeight = padTop + sum + gap * Math.max(0, count - 1) + padBottom;
      }
    }
  }

  if (bodyHeight <= 0) return 0;

  const rawTotal = Math.ceil(barHeight + bodyHeight + borderY);
  const minHeight = supportsCompact ? HUD_COMPACT_EXPANDED_MIN_HEIGHT : HUD_LEGACY_MIN_HEIGHT;
  return Math.max(minHeight, Math.min(HUD_EXPANDED_MAX_HEIGHT, rawTotal));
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

const SHARED_CLASSES = {
  "ekdp-ck-title": "ekdp-p-title",
  "ekdp-ck-btn": "ekdp-p-btn ekdp-p-btn-sm",
  "ekdp-ck-icon-btn": "ekdp-kit-icon-btn",
  "ekdp-ck-card": "ekdp-p-card",
  "ekdp-ck-badge": "ekdp-kit-badge",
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

function el(doc, tag, attrs, children) {
  const node = doc.createElement(tag);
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

function resolveThemeScheme(theme, doc) {
  const raw = typeof theme === "string"
    ? theme
    : (theme?.scheme ?? theme?.theme ?? theme?.colorScheme ?? "");
  const normalized = String(raw || "").trim().toLowerCase();
  if (normalized === "dark" || normalized === "light") return normalized;
  const docScheme = doc?.documentElement?.dataset?.colorScheme
    || doc?.documentElement?.getAttribute?.("data-color-scheme")
    || doc?.documentElement?.dataset?.ekdpScheme
    || "";
  if (docScheme === "dark" || docScheme === "light") return docScheme;
  return "light";
}

function applyThemeToElement(element, theme, ctx = null) {
  const doc = element?.ownerDocument || (typeof document !== "undefined" ? document : null);
  const scheme = resolveThemeScheme(theme, doc);
  element.dataset.ekdpScheme = scheme;
  element.dataset.colorScheme = scheme;
  if (element.style) {
    element.style.colorScheme = scheme;
  }
  if (isNativeHudSurface(ctx, element) && doc?.documentElement) {
    doc.documentElement.dataset.colorScheme = scheme;
    doc.documentElement.dataset.ekdpScheme = scheme;
    if (doc.documentElement.style) {
      doc.documentElement.style.colorScheme = scheme;
    }
  }
}

function createStyleRegistry() {
  const entries = new Map();
  return {
    acquire(doc, targetEl = null) {
      const targetDoc = doc || targetEl?.ownerDocument || (typeof document !== "undefined" ? document : null);
      const rootNode = typeof targetEl?.getRootNode === "function" ? targetEl.getRootNode() : null;
      const isShadow = typeof ShadowRoot !== "undefined" && rootNode instanceof ShadowRoot;
      const container = isShadow ? rootNode : targetDoc?.head;
      if (!targetDoc || !container) return () => {};
      let entry = entries.get(container);
      if (!entry || !entry.style.isConnected) {
        const existing = container.querySelector?.(`style[${STYLE_ATTR}="${STYLE_VALUE}"]`);
        if (existing) existing.remove();
        const style = targetDoc.createElement("style");
        style.setAttribute(STYLE_ATTR, STYLE_VALUE);
        style.textContent = STYLES;
        container.append(style);
        entry = { style, refs: 0 };
        entries.set(container, entry);
      }
      entry.refs += 1;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        const cur = entries.get(container);
        if (!cur || cur !== entry) return;
        cur.refs = Math.max(0, cur.refs - 1);
        if (cur.refs === 0) {
          cur.style.remove();
          entries.delete(container);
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
  let needsForcedViews = false;
  let pendingRefresh = false;
  let refreshInFlight;
  const activityTypes = new Set([
    "turn.started", "turn.ended", "turns.failed", "tool.call.started", "tool.result",
    "interaction.pending", "interaction.ended", "task.list", "task.updated", "task.ended",
  ]);
  const visibleRoots = new Set();
  let mainHandle = null;
  let mainHostEl = null;
  let panelHandle = null;
  let floatingHandle = null;
  let refreshSeq = 0;
  let latestSessions = [];
  let lastSettingsLoadMs = 0;
  let lastHudHeight = 0;
  let pendingHudHeight = 0;
  let hudResizeTimer = null;
  let hudHintTimer = null;
  let hudPrefsRestored = !ctx?.storage?.get;
  let hudPrefsResolved = false;
  let hudCollapsedTouched = false;
  let pendingImmediateHudResize = false;
  let currentTheme = ctx?.ui?.theme?.() || null;
  let guardAlertsSeq = 0;

  const hudControllers = new WeakMap();
  const observedHeights = new WeakMap();
  const viewCache = new Map();
  const tasksCache = new Map();
  const activityById = new Map();
  const firstSeenApprovals = new Map();
  const runningSinceMap = new Map();
  const seenAutoHudApprovals = new Set();

  const initialWindowHeight = (
    typeof window !== "undefined"
    && Number.isFinite(window.innerHeight)
    && window.innerHeight > 0
  ) ? Math.round(window.innerHeight) : 0;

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
    hudFilter: "all",
    hudCollapsed: false,
    hudActualHeight: initialWindowHeight,
    hudPinned: true,
    hudPinBusy: false,
    hudHint: "",
    settings: { ...DEFAULT_SETTINGS },
    approvals: [],
    stalledOrError: [],
    guardAlerts: [],
    running: [],
    recentIdle: [],
    showRecentInActive: false,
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

  function showHudHint(text) {
    state.hudHint = text;
    if (hudHintTimer !== null) {
      clearTrackedTimeout(hudHintTimer);
      hudHintTimer = null;
    }
    if (text) {
      hudHintTimer = scheduleTimeout(() => {
        hudHintTimer = null;
        if (state.hudHint === text) {
          state.hudHint = "";
          notifyRender();
        }
      }, 3200);
    }
    notifyRender();
  }

  function supportsCompactHud() {
    return hasHostFeature(ctx, "hud.compact");
  }

  function resolveActualHudHeight(returned) {
    if (returned && typeof returned === "object" && Number.isFinite(returned.height) && returned.height > 0) {
      return Math.round(returned.height);
    }
    if (typeof window !== "undefined" && Number.isFinite(window.innerHeight) && window.innerHeight > 0) {
      return Math.round(window.innerHeight);
    }
    return 0;
  }

  function applyCollapsedLayoutClass(root) {
    if (!root) return;
    if (!state.hudCollapsed) {
      root.classList.remove("is-collapsed");
      root.classList.remove("is-collapsed-compact");
      root.classList.remove("is-collapsed-centered");
      root.classList.add("is-expanded");
      root.setAttribute("data-ekdp-hud-collapsed", "false");
      root.removeAttribute("data-ekdp-hud-collapsed-mode");
      return;
    }
    const mode = resolveCollapsedLayoutMode({
      supportsCompact: supportsCompactHud(),
      actualHeight: state.hudActualHeight || resolveActualHudHeight(null),
    });
    root.classList.remove("is-expanded");
    root.classList.add("is-collapsed");
    root.classList.toggle("is-collapsed-compact", mode === "compact");
    root.classList.toggle("is-collapsed-centered", mode === "centered");
    root.setAttribute("data-ekdp-hud-collapsed", "true");
    root.setAttribute("data-ekdp-hud-collapsed-mode", mode);
  }

  function persistHudCollapsed() {
    if (!ctx?.storage?.set) return;
    void ctx.storage.set(STORAGE_HUD_COLLAPSED, state.hudCollapsed).catch(() => {});
  }

  function setHudCollapsed(nextCollapsed, { persist = true, immediateResize = true } = {}) {
    const target = Boolean(nextCollapsed);
    hudCollapsedTouched = true;
    const changed = state.hudCollapsed !== target;
    state.hudCollapsed = target;
    if (persist) persistHudCollapsed();
    if (immediateResize) pendingImmediateHudResize = true;
    if (changed || immediateResize) {
      notifyRender();
    }
  }

  function applyHudResize(targetHeight, root, { force = false } = {}) {
    if (disposed || typeof ctx?.ui?.resizeHud !== "function") return;
    if (!Number.isFinite(targetHeight) || targetHeight <= 0) return;
    const baseline = force && state.hudActualHeight > 0 ? state.hudActualHeight : lastHudHeight;
    if (baseline > 0 && Math.abs(targetHeight - baseline) < HUD_RESIZE_EPSILON_PX) return;
    lastHudHeight = targetHeight;
    const handleResult = returned => {
      if (disposed) return;
      const actual = resolveActualHudHeight(returned);
      if (actual > 0 && actual !== state.hudActualHeight) {
        state.hudActualHeight = actual;
        if (root && root.isConnected) {
          applyCollapsedLayoutClass(root);
        }
      }
    };
    try {
      const result = ctx.ui.resizeHud(targetHeight);
      if (result && typeof result.then === "function") {
        result.then(handleResult, () => {
          handleResult(null);
        });
      } else {
        handleResult(result);
      }
    } catch {
      handleResult(null);
    }
  }

  function scheduleHudResizeFromDom(root, { immediate = false } = {}) {
    if (disposed || typeof ctx?.ui?.resizeHud !== "function") return;
    if (!hudPrefsRestored && !hudCollapsedTouched) return;
    const targetHeight = measureHudTargetHeight(root, {
      collapsed: state.hudCollapsed,
      supportsCompact: supportsCompactHud(),
      observedHeights,
    });
    if (!Number.isFinite(targetHeight) || targetHeight <= 0) return;

    const baseline = immediate && state.hudActualHeight > 0 ? state.hudActualHeight : lastHudHeight;
    if (baseline > 0 && Math.abs(targetHeight - baseline) < HUD_RESIZE_EPSILON_PX && hudResizeTimer === null) {
      return;
    }
    if (!immediate && hudResizeTimer !== null && Math.abs(targetHeight - pendingHudHeight) < HUD_RESIZE_EPSILON_PX) {
      return;
    }

    pendingHudHeight = targetHeight;
    if (hudResizeTimer !== null) {
      clearTrackedTimeout(hudResizeTimer);
      hudResizeTimer = null;
    }

    if (immediate || lastHudHeight === 0) {
      applyHudResize(targetHeight, root, { force: immediate });
      return;
    }

    hudResizeTimer = scheduleTimeout(() => {
      hudResizeTimer = null;
      const latestHeight = measureHudTargetHeight(root, {
        collapsed: state.hudCollapsed,
        supportsCompact: supportsCompactHud(),
        observedHeights,
      }) || pendingHudHeight;
      if (lastHudHeight > 0 && Math.abs(latestHeight - lastHudHeight) < HUD_RESIZE_EPSILON_PX) {
        return;
      }
      applyHudResize(latestHeight, root);
    }, HUD_RESIZE_DEBOUNCE_MS);
  }

  async function toggleHudPin() {
    if (disposed || state.hudPinBusy) return;
    const nextPinned = !state.hudPinned;
    if (typeof ctx?.ui?.setAlwaysOnTop !== "function") {
      showHudHint("当前核心暂不支持切换置顶，默认保持置顶");
      return;
    }
    state.hudPinBusy = true;
    notifyRender();
    try {
      const result = await ctx.ui.setAlwaysOnTop(nextPinned);
      if (disposed) return;
      state.hudPinned = typeof result === "boolean"
        ? result
        : (typeof result?.alwaysOnTop === "boolean" ? result.alwaysOnTop : nextPinned);
    } catch (cause) {
      if (disposed) return;
      showHudHint(`切换置顶失败：${errorText(cause)}`);
    } finally {
      state.hudPinBusy = false;
      notifyRender();
    }
  }

  async function openCockpitFromHud() {
    if (disposed) return;
    if (!isCurrentWindowHud()) {
      openMainArea();
      return;
    }
    if (typeof ctx?.commands?.invoke === "function") {
      try {
        await ctx.commands.invoke(COMMAND_OPEN);
        return;
      } catch (cause) {
        ctx.log?.("warn", `从悬浮小窗展开任务总览失败：${errorText(cause)}`);
      }
    }
    showHudHint("请在主窗口打开「任务总览」");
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
        ctx.log?.("warn", `刷新任务总览视图失败：${errorText(cause)}`);
      }
    }
  }

  function applyThemeAll(theme) {
    if (disposed) return;
    currentTheme = theme;
    for (const root of renderedRoots) {
      applyThemeToElement(root, theme, ctx);
    }
  }

  function updateLiveClocks() {
    if (disposed) return;
    if (state.approvals.length === 0 && state.stalledOrError.length === 0 && state.running.length === 0) return;
    const now = Date.now();
    for (const root of visibleRoots) {
      if (!root.isConnected || root.ownerDocument.visibilityState === "hidden") continue;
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

  function applyGuardAlerts(alerts) {
    state.guardAlerts = alerts;
    updateSessionClassification();
    notifyRender();
  }

  function saveHudGuardAlerts(alerts) {
    if (!state.nativeHudOpen || !ctx.storage?.set) return;
    const snapshot = { expiresAt: Date.now() + GUARD_HUD_ALERT_TTL_MS, alerts };
    void ctx.storage.set(STORAGE_HUD_GUARD_ALERTS, snapshot).catch(() => {});
  }

  function restoreGuardAlerts() {
    if (disposed || isCurrentWindowHud() || (!canRefreshSurfaces() && !state.nativeHudOpen) || typeof ctx?.commands?.invoke !== "function") return;
    const seq = ++guardAlertsSeq;
    void Promise.resolve().then(() => ctx.commands.invoke(COMMAND_GUARD_SNAPSHOT)).then(snapshot => {
      if (disposed || seq !== guardAlertsSeq) return;
      const alerts = snapshot?.source === "kimicode-plus.guard" && snapshot.version === 1
        ? normalizeGuardAlerts(snapshot.alerts) : [];
      applyGuardAlerts(alerts);
      saveHudGuardAlerts(alerts);
    }).catch(() => {});
  }

  function receiveGuardAlerts(input) {
    if (disposed || isCurrentWindowHud() || input?.source !== "kimicode-plus.guard" || input.version !== 1 || !Array.isArray(input.alerts)) return { received: [] };
    guardAlertsSeq += 1;
    const alerts = normalizeGuardAlerts(input.alerts);
    applyGuardAlerts(alerts);
    saveHudGuardAlerts(alerts);
    return { received: canRefreshSurfaces() && !state.loading && !state.disconnected && !(state.error && !state.scannedCount)
      ? alerts.map(alert => alert.id) : [] };
  }

  async function restoreHudPrefs() {
    try {
      if (!ctx?.storage?.get) return;
      const reads = [
        ctx.storage.get(STORAGE_HUD_COLLAPSED).catch(() => undefined),
      ];
      if (!isCurrentWindowHud()) {
        reads.push(
          ctx.storage.get(STORAGE_FLOATING_OPEN).catch(() => undefined),
          ctx.storage.get(STORAGE_FLOATING_COLLAPSED).catch(() => undefined),
        );
      }
      const results = await Promise.all(reads);
      if (disposed) return;
      const hudCollapsedSaved = results[0];
      if (!hudCollapsedTouched && hudCollapsedSaved !== undefined) {
        state.hudCollapsed = Boolean(hudCollapsedSaved);
      }
      if (!isCurrentWindowHud()) {
        const openSaved = results[1];
        const floatingCollapsedSaved = results[2];
        state.floatingHudCollapsed = floatingCollapsedSaved !== undefined
          ? Boolean(floatingCollapsedSaved)
          : Boolean(hudCollapsedSaved);
        if (openSaved === true) {
          if (hasNativeHudApi()) {
            void openNativeHud({ silentFallback: true, persist: false });
          } else {
            openFloatingHud(false);
          }
        }
      } else if (typeof ctx?.ui?.getAlwaysOnTop === "function") {
        try {
          const pinInfo = await ctx.ui.getAlwaysOnTop();
          if (!disposed) {
            if (typeof pinInfo === "boolean") state.hudPinned = pinInfo;
            else if (typeof pinInfo?.alwaysOnTop === "boolean") state.hudPinned = pinInfo.alwaysOnTop;
          }
        } catch {
          // keep default pinned state
        }
      }
    } catch {
      // ignore storage read error
    } finally {
      hudPrefsRestored = true;
      hudPrefsResolved = true;
      if (!disposed && isCurrentWindowHud()) {
        pendingImmediateHudResize = true;
        notifyRender();
      }
    }
  }

  function persistFloatingPrefs() {
    if (!ctx?.storage?.set) return;
    void ctx.storage.set(STORAGE_FLOATING_OPEN, state.nativeHudOpen || state.floatingHudOpen).catch(() => {});
    if (hasNativeHudApi() && !state.floatingHudOpen) return;
    void ctx.storage.set(STORAGE_FLOATING_COLLAPSED, state.floatingHudCollapsed).catch(() => {});
    void ctx.storage.set(STORAGE_HUD_COLLAPSED, state.floatingHudCollapsed).catch(() => {});
  }

  function shouldInspectSession(session, nowMs) {
    if (session.phase && session.phase !== "idle") return true;
    const cachedView = viewCache.get(session.id)?.view;
    if (cachedView && viewHasActiveApprovals(cachedView)) return true;
    if (session.hasPendingInteraction) return true;
    if (session.busy || session.mainTurnActive) return true;
    if (WAITING_APPROVAL_STATES.has(session.status) || WAITING_APPROVAL_STATES.has(session.activity)) return true;
    if (ERROR_SESSION_STATES.has(session.status) || ERROR_SESSION_STATES.has(session.activity)) return true;
    if (ACTIVE_SESSION_STATES.has(session.status) || ACTIVE_SESSION_STATES.has(session.activity)) return true;
    if (isReasonAnError(session.lastTurnReason)) return true;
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
    if (session.phase) return ["awaiting_approval", "error", "running", "idle"].indexOf(session.phase === "background" ? "running" : session.phase);
    const cachedView = viewCache.get(session.id)?.view;
    if (cachedView && viewHasActiveApprovals(cachedView)) return 0;
    if (session.hasPendingInteraction || WAITING_APPROVAL_STATES.has(session.status) || WAITING_APPROVAL_STATES.has(session.activity)) return 0;
    if (ERROR_SESSION_STATES.has(session.status) || ERROR_SESSION_STATES.has(session.activity) || isReasonAnError(session.lastTurnReason)) return 1;
    if (session.busy || session.mainTurnActive || ACTIVE_SESSION_STATES.has(session.status)) return 2;
    return 3;
  }

  function maybeAutoShowHud() {
    if (disposed || !state.settings.hudAutoShow) return;
    const newIds = [];
    for (const item of state.approvals) {
      if (!seenAutoHudApprovals.has(item.key)) {
        seenAutoHudApprovals.add(item.key);
        newIds.push(item.key);
      }
    }
    if (newIds.length === 0) return;

    if (isCurrentWindowHud()) {
      if (state.hudCollapsed) {
        setHudCollapsed(false, { persist: false, immediateResize: true });
      }
      return;
    }

    if (hasNativeHudApi()) {
      if (!state.nativeHudOpen && hudPrefsResolved) {
        void openNativeHud({ silentFallback: true });
      }
    } else if (!state.floatingHudOpen || state.floatingHudCollapsed) {
      state.floatingHudCollapsed = false;
      openFloatingHud(true);
    }
  }

  function refreshAll({ manual = false, forceViews = false } = {}) {
    if (refreshInFlight && !manual) {
      pendingRefresh = true;
      needsForcedViews ||= forceViews;
      return refreshInFlight;
    }
    const refresh = refreshSnapshot({ manual, forceViews }).finally(() => {
      if (refresh !== refreshInFlight) return;
      refreshInFlight = null;
      if (pendingRefresh && !disposed) scheduleRefresh();
      pendingRefresh = false;
    });
    refreshInFlight = refresh;
    return refresh;
  }

  async function refreshSnapshot({ manual, forceViews }) {
    if (disposed) return;
    const seq = ++refreshSeq;
    if (manual) {
      state.refreshing = true;
      state.error = "";
      notifyRender();
    }

    await loadSettings(manual);
    const hudSnapshot = isCurrentWindowHud() && ctx.storage?.get
      ? await ctx.storage.get(STORAGE_HUD_GUARD_ALERTS).catch(() => null) : null;
    if (disposed || seq !== refreshSeq) return;
    if (isCurrentWindowHud()) {
      state.guardAlerts = hudSnapshot?.expiresAt > Date.now() && Array.isArray(hudSnapshot.alerts)
        ? hudSnapshot.alerts : [];
    }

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

    latestSessions = rawSessions;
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

    const partialErrorIds = new Set();

    await runWithConcurrency(candidates, MAX_CONCURRENT_VIEWS, async session => {
      if (disposed || seq !== refreshSeq) return;
      const cached = viewCache.get(session.id);
      const priority = sessionInspectPriority(session);
      const activityHint = activityById.get(session.id);
      const viewRevision = activityHint?.viewRevision || 0;
      const isCurrent = () => !disposed && seq === refreshSeq && viewRevision === (activityById.get(session.id)?.viewRevision || 0);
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

      const priorTaskEvents = activityHint?.tasks;
      if (activityHint) activityHint.tasks = new Map();
      let view = null;
      let viewFailed = false;
      const viewFetchStartedAt = Date.now();
      try {
        view = await ctx.core.request("sessions.view", { id: session.id });
        if (!isCurrent()) return;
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
        if (!isCurrent()) return;
        viewFailed = true;
        partialErrorIds.add(session.id);
        const latestCached = viewCache.get(session.id);
        let fallbackView = latestCached?.view ? { ...latestCached.view, tasks: undefined } : null;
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

      const sessionListIdle = !session.busy && !session.mainTurnActive && (session.status === "idle" || session.activity === "idle");
      const sessionConfirmedIdle = session.phase === "idle" || (!session.phase && sessionListIdle);
      const latestHint = activityById.get(session.id);
      const eventsDuringView = latestHint?.tasks;
      if (latestHint) latestHint.tasks = new Map();
      if (sessionConfirmedIdle) {
        tasksCache.delete(session.id);
        return;
      }
      const cachedTasks = tasksCache.get(session.id);
      const hasCachedActiveTasks = cachedTasks?.some(t =>
        t && t.detached !== false && !(t.ended_at || t.endedAt) && ACTIVE_TASK_STATES.has(String(t.status || "").toLowerCase()),
      );
      const viewTasks = Array.isArray(view?.tasks) ? view.tasks : [];
      if (priority > 2 && !viewTasks.length && !priorTaskEvents?.size && !eventsDuringView?.size && !hasCachedActiveTasks) return;
      try {
        const taskResp = await ctx.core.request("tasks.list", { id: session.id });
        if (!isCurrent()) return;
        tasksCache.set(session.id, normalizeTaskListResponse(taskResp));
      } catch {
        if (!isCurrent()) return;
        partialErrorIds.add(session.id);
        tasksCache.set(session.id, [
          ...(viewFailed && priorTaskEvents ? priorTaskEvents.values() : viewTasks),
          ...(eventsDuringView?.values() || []),
        ]);
      }
    });

    if (disposed || seq !== refreshSeq) return;
    for (const sid of activityById.keys()) {
      if (!liveIds.has(sid)) activityById.delete(sid);
    }
    for (const sid of runningSinceMap.keys()) {
      if (!liveIds.has(sid)) runningSinceMap.delete(sid);
    }
    updateSessionClassification(liveIds);
    state.partialErrorCount = partialErrorIds.size;
    state.error = "";
    state.loading = false;
    state.refreshing = false;
    state.lastUpdatedMs = Date.now();

    maybeAutoShowHud();
    notifyRender();
    if (manual && partialErrorIds.size === 0) {
      setNotice("已刷新", "success");
    }
  }

  function updateSessionClassification(liveIds = new Set(latestSessions.map(raw => normalizeSessionItem(raw)?.id))) {
    const viewsById = new Map();
    const viewFetchedAtById = new Map();
    for (const [sid, entry] of viewCache.entries()) {
      if (entry?.view) {
        viewsById.set(sid, entry.view);
        viewFetchedAtById.set(sid, entry.fetchStartedAt || entry.fetchedAt || 0);
      }
    }
    const tasksById = new Map();
    for (const [sid, tasks] of tasksCache.entries()) {
      tasksById.set(sid, tasks);
    }

    const classified = classifyCockpitSessions({
      rawSessions: latestSessions,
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
    for (const key of state.expandedSummaries) {
      if (!activeApprovalKeys.has(key)) state.expandedSummaries.delete(key);
    }
    for (const key of state.cardErrors.keys()) {
      if (!activeApprovalKeys.has(key) && !liveIds.has(key)) state.cardErrors.delete(key);
    }

    state.approvals = classified.approvals;
    state.guardAlerts = state.guardAlerts.filter(alert => liveIds.has(alert.sessionId));
    state.stalledOrError = [...classified.stalledOrError, ...state.guardAlerts];
    state.running = classified.running;
    state.recentIdle = Array.isArray(classified.recentIdle) ? classified.recentIdle : [];
    state.scannedCount = classified.scannedCount;
    if (state.hudApprovalIndex >= state.approvals.length) {
      state.hudApprovalIndex = 0;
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
    if (!activityTypes.has(type)) return;
    const payload = event.payload && typeof event.payload === "object" ? event.payload : {};
    const now = Date.now();
    const publishedMs = parseTimestampMs(
      payload.at ?? payload.timestamp ?? payload.ts ?? event.at ?? event.timestamp ?? event.ts,
    );

    if (sessionId) {
      const hint = ensureActivityHint(sessionId, now);
      const turnId = firstNonEmptyString(event.turn_id, event.turnId);
      if (type === "turn.ended" && turnId && hint.turnId && turnId !== hint.turnId) return;
      hint.lastActivityMs = now;

      if (type === "turn.started") {
        hint.turnId = turnId;
        hint.turnStartedMs = now;
        hint.turnEndedMs = 0;
        hint.lastError = "";
      } else if (type === "turn.ended" || type === "turns.failed") {
        const endMs = publishedMs || now;
        hint.turnEndedMs = now;
        hint.turnStartedMs = 0;
        hint.activeTool = "";
        hint.pending.clear();
        hint.tasks.clear();
        hint.allEndedAtMs = Math.max(hint.allEndedAtMs || 0, endMs);
        hint.allEndedReceivedMs = Math.max(hint.allEndedReceivedMs || 0, now);
        if (type === "turns.failed") {
          hint.lastError = payload.code ? `回合异常（错误码 ${payload.code}）` : "回合异常中断";
        } else if (payload.state === "failed") {
          hint.lastError = payload.errorCode ? `回合执行失败（${payload.errorCode}）` : "回合执行失败";
        } else {
          hint.lastError = "";
        }
        hint.viewRevision = (hint.viewRevision || 0) + 1;
        viewCache.delete(sessionId);
        tasksCache.delete(sessionId);
        runningSinceMap.delete(sessionId);
        updateSessionClassification();
        notifyRender();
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

    if (canRefreshSurfaces() || (type === "interaction.pending" && state.settings.hudAutoShow)) {
      scheduleRefresh(type === "interaction.pending" || type === "interaction.ended");
    }
  }

  function canRefreshSurfaces() {
    return !disposed && [...visibleRoots].some(root =>
      root.isConnected && root.ownerDocument.visibilityState !== "hidden" && !root.closest?.("[hidden]"),
    );
  }

  function scheduleRefresh(forceViews = false) {
    needsForcedViews ||= forceViews;
    if (activityDebounceTimer !== null) return;
    activityDebounceTimer = scheduleTimeout(() => {
      activityDebounceTimer = null;
      const force = needsForcedViews;
      needsForcedViews = false;
      const pending = force && state.settings.hudAutoShow && [...activityById.values()].some(hint => hint.pending.size);
      if (canRefreshSurfaces() || pending) void refreshAll({ forceViews: force });
    }, 300);
  }

  function resetPollTimer() {
    clearInterval(pollTimer);
    pollTimer = null;
    if (!canRefreshSurfaces()) {
      clearInterval(tickTimer);
      tickTimer = null;
      return;
    }
    pollTimer = setInterval(() => {
      if (canRefreshSurfaces()) void refreshAll();
    }, state.settings.pollSeconds * 1000);
    tickTimer ??= setInterval(updateLiveClocks, 1000);
  }

  function watchSurface(root) {
    const doc = root.ownerDocument;
    const onVisibility = () => {
      resetPollTimer();
      if (canRefreshSurfaces()) {
        scheduleRefresh(true);
        restoreGuardAlerts();
      }
    };
    const observer = typeof IntersectionObserver === "function" ? new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) visibleRoots.add(root);
      else visibleRoots.delete(root);
      onVisibility();
    }) : null;
    if (observer) observer.observe(root);
    else {
      visibleRoots.add(root);
      onVisibility();
    }
    doc.addEventListener?.("visibilitychange", onVisibility);
    const onDocThemeChange = event => {
      if (disposed) return;
      const detail = event?.detail;
      applyThemeAll(detail !== undefined && detail !== null ? detail : ctx.ui?.theme?.());
    };
    const attachDocTheme = Boolean(doc && (typeof document === "undefined" || doc !== document) && typeof doc.addEventListener === "function");
    if (attachDocTheme) doc.addEventListener("ekd:theme-change", onDocThemeChange);
    return () => {
      observer?.disconnect();
      doc.removeEventListener?.("visibilitychange", onVisibility);
      if (attachDocTheme) doc.removeEventListener?.("ekd:theme-change", onDocThemeChange);
      visibleRoots.delete(root);
      resetPollTimer();
    };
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
      const msg = `打开对话失败：${errorText(cause)}`;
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
      setNotice("当前宿主不支持应用内悬浮层，无法展示悬浮小窗。", "warning");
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
      setNotice(`打开悬浮小窗失败：${errorText(cause)}`, "danger");
    }
  }

  async function openNativeHud({ silentFallback = false, persist = true } = {}) {
    if (disposed) return false;
    if (!hasNativeHudApi()) {
      openFloatingHud(persist);
      if (!silentFallback) {
        setNotice("当前版本暂不支持独立悬浮窗口，已切换为应用内右下角悬浮小窗。", "neutral");
      }
      return true;
    }
    try {
      await ctx.ui.openHud();
      if (disposed) return false;
      state.nativeHudOpen = true;
      saveHudGuardAlerts([]);
      restoreGuardAlerts();
      if (persist) persistFloatingPrefs();
      closeFloatingHud(false);
      if (!silentFallback) {
        setNotice("已开启悬浮小窗。", "success");
      }
      notifyRender();
      return true;
    } catch (cause) {
      if (disposed) return false;
      state.nativeHudOpen = false;
      openFloatingHud(persist);
      if (!silentFallback) {
        setNotice(`独立悬浮小窗暂不可用（${errorText(cause)}），已回退为应用内悬浮小窗。`, "warning");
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
          setNotice(`关闭悬浮小窗失败：${errorText(cause)}`, "danger");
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
    if (!opts || opts.persist !== false) persistFloatingPrefs();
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
        setNotice("已关闭悬浮小窗。", "neutral");
        return { open: false, mode: "native" };
      }
      const ok = await openNativeHud();
      return { open: state.nativeHudOpen || state.floatingHudOpen, mode: ok ? "native" : "floating" };
    }
    if (state.floatingHudOpen) {
      closeFloatingHud(true);
      setNotice("已关闭悬浮小窗。", "neutral");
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
    if (disposed || isCurrentWindowHud()) return;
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

  function renderConfirmableButton(doc, { confirmKey, busyKey, label, confirmLabel, busyLabel, variantClass = "is-danger", extraClass = "", stopPropagation = false, onConfirm }) {
    const isBusy = state.busyActions.has(busyKey);
    const isArmed = state.confirmKey === confirmKey;
    if (isArmed && !isBusy) {
      return el(doc, "span", { class: "ekdp-ck-actions" }, [
        el(doc, "button", {
          type: "button",
          class: `ekdp-ck-btn is-danger-solid ${extraClass}`.trim(),
          text: confirmLabel,
          onClick: event => {
            if (stopPropagation) event?.stopPropagation?.();
            void onConfirm();
          },
        }),
        el(doc, "button", {
          type: "button",
          class: `ekdp-ck-btn is-ghost ${extraClass}`.trim(),
          text: "取消",
          onClick: event => {
            if (stopPropagation) event?.stopPropagation?.();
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
      onClick: event => {
        if (stopPropagation) event?.stopPropagation?.();
        armConfirm(confirmKey);
      },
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
        el(doc, "span", { class: "ekdp-ck-badge is-warning", text: "请打开对话直接回复" }),
      );
    } else {
      actionButtons.push(
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-approve",
          disabled: true,
          title: "请打开对话直接回复",
          text: "批准",
        }),
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-danger",
          disabled: true,
          title: "请打开对话直接回复",
          text: "拒绝",
        }),
      );
    }

    actionButtons.push(
      el(doc, "button", {
        type: "button",
        class: "ekdp-ck-btn",
        disabled: state.busyActions.has(`open:${item.sessionId}`),
        text: "打开对话",
        onClick: () => void jumpToSession(item.sessionId, { closeMain }),
      }),
    );

    const detailNodes = [
      el(doc, "div", { class: "ekdp-ck-tool-row" }, [
        el(doc, "span", { class: "ekdp-ck-badge is-warning is-mono", text: item.toolName }),
        item.kind === "question" ? el(doc, "span", { class: "ekdp-ck-badge", text: "等待回复" }) : null,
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
    const tasksToShow = item.source === "guard" ? [] : (item.stalledTasks.length > 0 ? item.stalledTasks : item.activeTasks);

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
        text: "打开对话",
        onClick: () => void jumpToSession(item.sessionId, { closeMain }),
      }),
    ];

    if (item.source === "guard") {
      actions.push(el(doc, "button", {
        type: "button",
        class: "ekdp-ck-btn",
        title: "查看完整告警、延后提醒或停止对应任务",
        text: "防卡死详情",
        onClick: () => {
          void ctx.commands?.invoke?.(COMMAND_GUARD_OPEN).catch(() => {
            setNotice("防卡死提醒暂不可用", "warning");
          });
        },
      }));
    } else if (item.canAbortSession) {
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
    if (item.isBackground || item.activeTaskCount > 0) {
      const label = item.activeTaskCount > 0 ? `后台任务 ${item.activeTaskCount}` : "后台任务";
      metaBadges.push(el(doc, "span", { class: "ekdp-ck-badge is-tabular", text: label }));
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
          text: "打开对话",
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

  function renderHudApprovalRow(doc, item) {
    const busyKey = `approve:${item.key}`;
    const isBusy = state.busyActions.has(busyKey);
    const cardError = state.cardErrors.get(item.key) || state.cardErrors.get(item.sessionId) || "";
    const btns = [];
    if (item.canDirectApprove) {
      btns.push(
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-approve is-xs",
          disabled: isBusy,
          text: isBusy ? "…" : "批准",
          onClick: event => {
            event.stopPropagation();
            void submitApproval(item, "approved");
          },
        }),
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-danger is-xs",
          disabled: isBusy,
          text: isBusy ? "…" : "拒绝",
          onClick: event => {
            event.stopPropagation();
            void submitApproval(item, "rejected");
          },
        }),
      );
    }
    btns.push(
      el(doc, "button", {
        type: "button",
        class: `ekdp-ck-btn is-xs${item.canDirectApprove ? " ekdp-ck-hud-open-secondary" : ""}`,
        disabled: state.busyActions.has(`open:${item.sessionId}`),
        title: "打开对话",
        text: item.canDirectApprove ? "打开" : "打开对话",
        onClick: event => {
          event.stopPropagation();
          void jumpToSession(item.sessionId, { closeMain: false });
        },
      }),
    );

    const snippetText = cardError || truncateText(item.summary.replace(/\s+/g, " "), 120);
    return el(doc, "div", {
      class: "ekdp-ck-hud-item is-approval",
      title: "点击打开对话",
      "data-ekdp-approval-id": item.interactionId || item.key,
      "data-ekdp-session-id": item.sessionId,
      onClick: () => void jumpToSession(item.sessionId, { closeMain: false }),
    }, [
      el(doc, "div", { class: "ekdp-ck-hud-info" }, [
        el(doc, "div", { class: "ekdp-ck-hud-title-line" }, [
          el(doc, "span", { class: "ekdp-ck-badge is-warning is-mono", text: item.toolName }),
          item.kind === "question" ? el(doc, "span", { class: "ekdp-ck-badge", text: "等待回复" }) : null,
          el(doc, "span", { class: "ekdp-ck-hud-session", title: item.sessionTitle, text: item.sessionTitle }),
          el(doc, "span", {
            class: "ekdp-ck-timer",
            "data-ekdp-live-since": String(item.waitingSinceMs),
            text: formatDuration(item.waitingMs),
          }),
        ]),
        el(doc, "div", {
          class: `ekdp-ck-hud-snippet${cardError ? " is-error" : ""}`,
          title: cardError || item.summary,
          text: snippetText,
        }),
      ]),
      el(doc, "div", {
        class: "ekdp-ck-hud-btns",
        onClick: event => event.stopPropagation(),
      }, btns),
    ]);
  }

  function renderHudStalledRow(doc, item) {
    const cardError = state.cardErrors.get(item.sessionId) || "";
    const snippetText = cardError || truncateText(item.reason, 110);
    return el(doc, "div", {
      class: "ekdp-ck-hud-item is-stalled",
      title: "点击打开对话",
      "data-ekdp-session-id": item.sessionId,
      onClick: () => void jumpToSession(item.sessionId, { closeMain: false }),
    }, [
      el(doc, "div", { class: "ekdp-ck-hud-info" }, [
        el(doc, "div", { class: "ekdp-ck-hud-title-line" }, [
          el(doc, "span", { class: "ekdp-ck-badge is-danger", text: item.badgeLabel }),
          el(doc, "span", { class: "ekdp-ck-hud-session", title: item.sessionTitle, text: item.sessionTitle }),
          item.sinceMs
            ? el(doc, "span", {
                class: "ekdp-ck-timer",
                "data-ekdp-live-since": String(item.sinceMs),
                text: formatDuration(item.durationMs),
              })
            : null,
        ]),
        el(doc, "div", {
          class: `ekdp-ck-hud-snippet${cardError ? " is-error" : ""}`,
          title: cardError || item.reason,
          text: snippetText,
        }),
      ]),
      el(doc, "div", {
        class: "ekdp-ck-hud-btns",
        onClick: event => event.stopPropagation(),
      }, [
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-xs",
          disabled: state.busyActions.has(`open:${item.sessionId}`),
          title: "打开对话",
          text: "打开",
          onClick: event => {
            event.stopPropagation();
            void jumpToSession(item.sessionId, { closeMain: false });
          },
        }),
        item.canAbortSession
          ? renderConfirmableButton(doc, {
              confirmKey: `abort:${item.sessionId}`,
              busyKey: `abort:${item.sessionId}`,
              label: "中止",
              confirmLabel: "确认？",
              busyLabel: "…",
              extraClass: "is-xs",
              stopPropagation: true,
              onConfirm: () => abortSession(item.sessionId, item.sessionTitle),
            })
          : null,
      ]),
    ]);
  }

  function renderHudRunningRow(doc, item) {
    const cardError = state.cardErrors.get(item.sessionId) || "";
    const hasBg = Boolean(item.isBackground || item.activeTaskCount > 0);
    const bgLabel = item.activeTaskCount > 0 ? `后台任务 ${item.activeTaskCount}` : "后台任务";
    const meta = [
      item.model || "",
      item.activeTool ? `执行 ${item.activeTool}` : "",
      item.activeTaskCount > 0 ? `${item.activeTaskCount} 个后台任务` : "",
    ].filter(Boolean).join(" · ") || (item.isBackground ? "后台任务运行中" : "对话运行中");
    const snippetText = cardError || meta;
    return el(doc, "div", {
      class: `ekdp-ck-hud-item is-running${item.isBackground ? " is-background" : ""}`,
      title: "点击打开对话",
      "data-ekdp-session-id": item.sessionId,
      onClick: () => void jumpToSession(item.sessionId, { closeMain: false }),
    }, [
      el(doc, "div", { class: "ekdp-ck-hud-info" }, [
        el(doc, "div", { class: "ekdp-ck-hud-title-line" }, [
          el(doc, "span", { class: "ekdp-ck-dot is-accent is-live", "aria-hidden": "true" }),
          hasBg ? el(doc, "span", { class: "ekdp-ck-badge is-accent is-tabular", text: bgLabel }) : null,
          el(doc, "span", { class: "ekdp-ck-hud-session", title: item.sessionTitle, text: item.sessionTitle }),
          el(doc, "span", {
            class: "ekdp-ck-timer",
            "data-ekdp-live-since": String(item.startedAtMs),
            text: formatDuration(item.elapsedMs),
          }),
        ]),
        el(doc, "div", {
          class: `ekdp-ck-hud-snippet${cardError ? " is-error" : ""}`,
          title: snippetText,
          text: snippetText,
        }),
      ]),
      el(doc, "div", {
        class: "ekdp-ck-hud-btns",
        onClick: event => event.stopPropagation(),
      }, [
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-xs",
          disabled: state.busyActions.has(`open:${item.sessionId}`),
          title: "打开对话",
          text: "打开",
          onClick: event => {
            event.stopPropagation();
            void jumpToSession(item.sessionId, { closeMain: false });
          },
        }),
      ]),
    ]);
  }

  function renderHudListContent(doc, { inNativeHud }) {
    const nodes = [];
    if (inNativeHud && state.hudHint) {
      nodes.push(el(doc, "div", { class: "ekdp-ck-hud-notice", role: "status" }, [
        el(doc, "span", { text: state.hudHint }),
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-icon-btn ekdp-ck-hud-icon-btn",
          "aria-label": "关闭提示",
          onClick: () => showHudHint(""),
        }, [svgIcon(doc, CLOSE_ICON_PATH, 11)]),
      ]));
    }
    if (state.loading && !state.lastUpdatedMs) {
      nodes.push(el(doc, "div", { class: "ekdp-ck-hud-calm", text: "正在读取所有对话状态…" }));
      return { nodes, visibleCount: 0 };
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
      return { nodes, visibleCount: 0 };
    }

    const filter = state.hudFilter;
    const rows = [];
    if (filter === "all" || filter === "approvals") {
      for (const item of state.approvals) {
        rows.push(renderHudApprovalRow(doc, item));
      }
    }
    if (filter === "all" || filter === "stalled") {
      for (const item of state.stalledOrError) {
        rows.push(renderHudStalledRow(doc, item));
      }
    }
    if (filter === "all" || filter === "running") {
      for (const item of state.running) {
        rows.push(renderHudRunningRow(doc, item));
      }
    }

    if (rows.length > 0) {
      nodes.push(...rows);
      return { nodes, visibleCount: rows.length };
    }

    if (filter !== "all") {
      nodes.push(el(doc, "button", {
        type: "button",
        class: "ekdp-ck-hud-empty-filter",
        text: "当前无此类对话 · 点击查看全部",
        onClick: () => {
          state.hudFilter = "all";
          notifyRender();
        },
      }));
      return { nodes, visibleCount: 0 };
    }

    nodes.push(el(doc, "div", { class: "ekdp-ck-hud-calm" }, [
      el(doc, "span", { class: "ekdp-ck-dot is-success", "aria-hidden": "true" }),
      el(doc, "span", { text: "所有对话运行平稳，无待审批或异常任务" }),
    ]));
    return { nodes, visibleCount: 0 };
  }

  function renderStatusCapsules(doc, { collapsed = false, onSelect } = {}) {
    const allZero = state.approvals.length === 0 && state.stalledOrError.length === 0 && state.running.length === 0;
    const makeCapsule = (key, label, count, toneClass) => {
      const selected = !collapsed && state.hudFilter === key;
      const cls = [
        "ekdp-ck-hud-pill",
        "ekdp-ck-hud-nodrag",
        count > 0 ? toneClass : (allZero ? "is-calm" : ""),
        selected ? "is-selected" : "",
      ].filter(Boolean).join(" ");
      return el(doc, "button", {
        type: "button",
        role: "tab",
        class: cls,
        "data-ekdp-hud-filter": key,
        "aria-selected": String(selected),
        title: collapsed
          ? `展开并只看「${label}」对话`
          : (selected ? "点击恢复查看全部" : `只看「${label}」对话`),
        text: `${label} ${count}`,
        onClick: () => {
          if (collapsed) {
            state.hudFilter = key;
            if (typeof onSelect === "function") onSelect(key);
            else notifyRender();
            return;
          }
          state.hudFilter = selected ? "all" : key;
          if (typeof onSelect === "function") onSelect(key);
          else notifyRender();
        },
      });
    };

    return el(doc, "div", {
      class: "ekdp-ck-hud-pills",
      role: "tablist",
      "aria-label": "按状态筛选对话",
    }, [
      makeCapsule("approvals", "审批", state.approvals.length, "is-warning"),
      makeCapsule("stalled", "异常", state.stalledOrError.length, "is-danger"),
      makeCapsule("running", "运行", state.running.length, "is-accent"),
    ]);
  }

  function ensureHudController(root, doc) {
    let ctrl = hudControllers.get(root);
    if (ctrl) return ctrl;

    const barHost = doc.createElement("header");
    barHost.className = "ekdp-ck-hud-bar";

    const bodyEl = doc.createElement("div");
    bodyEl.className = "ekdp-ck-hud-body";

    const contentEl = doc.createElement("div");
    contentEl.className = "ekdp-ck-hud-content";
    bodyEl.append(contentEl);

    let ro = null;
    if (typeof globalThis.ResizeObserver === "function") {
      ro = new globalThis.ResizeObserver(entries => {
        if (disposed || !root.isConnected) return;
        for (const entry of entries || []) {
          const h = entry?.contentRect?.height;
          if (entry?.target && Number.isFinite(h) && h > 0) {
            observedHeights.set(entry.target, h);
          }
        }
        if (!state.hudCollapsed) {
          scheduleHudResizeFromDom(root);
        }
      });
      ro.observe(contentEl);
      ro.observe(barHost);
    }

    ctrl = {
      barHost,
      bodyEl,
      contentEl,
      dispose() {
        try {
          ro?.disconnect?.();
        } catch {
          // ignore
        }
        hudControllers.delete(root);
      },
    };
    hudControllers.set(root, ctrl);
    return ctrl;
  }

  function renderNativeHudBody(doc, root) {
    root.className = "ekdp-ck-root ekdp-p-root is-hud";
    root.setAttribute("data-ekdp-hud", "true");
    const ctrl = ensureHudController(root, doc);

    const collapsed = state.hudCollapsed;
    const totalActionable = state.approvals.length + state.stalledOrError.length + state.running.length;
    const allCalm = !state.disconnected && totalActionable === 0;
    const pulseClass = state.disconnected
      ? "is-danger"
      : state.approvals.length > 0
        ? "is-warning is-live"
        : state.stalledOrError.length > 0
          ? "is-danger"
          : state.running.length > 0
            ? "is-accent is-live"
            : "is-success";
    const pinTitle = state.hudPinned ? "已置顶，点击取消置顶" : "未置顶，点击置顶窗口";
    const collapseTitle = collapsed ? "展开悬浮小窗" : "收起悬浮小窗";

    ctrl.barHost.setAttribute("data-ekdp-hud-calm", String(allCalm));
    const leftNodes = [
      el(doc, "span", {
        class: `ekdp-ck-dot ${pulseClass}`,
        title: state.disconnected ? "核心暂未连接" : (allCalm ? "所有对话运行平稳" : "任务状态指示"),
        "aria-hidden": "true",
      }),
    ];
    if (collapsed && state.disconnected) {
      leftNodes.push(el(doc, "span", { class: "ekdp-ck-hud-calm-tag is-danger", text: "未连接" }));
    } else if (collapsed && allCalm) {
      leftNodes.push(el(doc, "span", { class: "ekdp-ck-hud-calm-tag", text: "平稳" }));
    }

    ctrl.barHost.replaceChildren(
      el(doc, "div", { class: "ekdp-ck-hud-left" }, leftNodes),
      renderStatusCapsules(doc, {
        collapsed,
        onSelect: () => {
          if (state.hudCollapsed) {
            setHudCollapsed(false, { persist: true, immediateResize: true });
          } else {
            notifyRender();
          }
        },
      }),
      el(doc, "div", { class: "ekdp-ck-hud-grip", "aria-hidden": "true" }),
      el(doc, "div", { class: "ekdp-ck-hud-controls" }, [
        el(doc, "button", {
          type: "button",
          class: `ekdp-ck-hud-icon-btn ekdp-ck-hud-pin ekdp-ck-hud-nodrag${state.hudPinned ? " is-pinned" : ""}`,
          "data-ekdp-hud-action": "pin",
          title: pinTitle,
          "aria-label": pinTitle,
          "aria-pressed": String(state.hudPinned),
          disabled: state.hudPinBusy,
          onClick: () => void toggleHudPin(),
        }, [svgIcon(doc, PIN_ICON_PATH, 13)]),
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-hud-icon-btn ekdp-ck-hud-nodrag",
          "data-ekdp-hud-action": "toggle-collapse",
          title: collapseTitle,
          "aria-label": collapseTitle,
          "aria-expanded": String(!collapsed),
          onClick: () => setHudCollapsed(!state.hudCollapsed, { persist: true, immediateResize: true }),
        }, [svgIcon(doc, collapsed ? CHEVRON_DOWN_PATH : CHEVRON_UP_PATH, 13)]),
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-hud-icon-btn ekdp-ck-hud-nodrag",
          "data-ekdp-hud-action": "open-full",
          title: "打开完整任务总览",
          "aria-label": "打开完整任务总览",
          onClick: () => void openCockpitFromHud(),
        }, [svgIcon(doc, EXPAND_ICON_PATH, 13)]),
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-hud-icon-btn ekdp-ck-hud-nodrag",
          "data-ekdp-hud-action": "close",
          title: "关闭悬浮小窗",
          "aria-label": "关闭悬浮小窗",
          onClick: () => void closeNativeHud(),
        }, [svgIcon(doc, CLOSE_ICON_PATH, 13)]),
      ]),
    );

    if (collapsed) {
      ctrl.contentEl.replaceChildren();
      if (root.children.length !== 1 || root.children[0] !== ctrl.barHost) {
        root.replaceChildren(ctrl.barHost);
      }
      root.setAttribute("data-ekdp-hud-scrollable", "false");
      applyCollapsedLayoutClass(root);
    } else {
      const { nodes, visibleCount } = renderHudListContent(doc, { inNativeHud: true });
      ctrl.contentEl.replaceChildren(...nodes);
      if (root.children.length !== 2 || root.children[0] !== ctrl.barHost || root.children[1] !== ctrl.bodyEl) {
        root.replaceChildren(ctrl.barHost, ctrl.bodyEl);
      }
      const scrollable = visibleCount > HUD_MAX_VISIBLE_CARDS;
      root.setAttribute("data-ekdp-hud-scrollable", String(scrollable));
      ctrl.bodyEl.classList.toggle("is-scrollable", scrollable);
      applyCollapsedLayoutClass(root);
    }

    const immediate = pendingImmediateHudResize;
    pendingImmediateHudResize = false;
    scheduleHudResizeFromDom(root, { immediate });
  }

  function renderFloatingHud(element) {
    const doc = element.ownerDocument || document;
    const removeStyle = styleRegistry.acquire(doc, element);

    const root = doc.createElement("aside");
    root.className = "ekdp-ck-float";
    root.setAttribute("role", "region");
    root.setAttribute("aria-label", "任务总览悬浮小窗");
    applyThemeToElement(root, currentTheme || ctx.ui?.theme?.(), ctx);
    element.replaceChildren(root);
    renderedRoots.add(root);
    const stopWatching = watchSurface(root);

    const draw = () => {
      if (disposed || !root.isConnected) return;
      const collapsed = state.floatingHudCollapsed;
      const expanded = !collapsed;
      const bar = el(doc, "div", { class: "ekdp-ck-float-bar" }, [
        el(doc, "div", { class: "ekdp-ck-float-left" }, [
          el(doc, "span", {
            class: `ekdp-ck-dot ${state.approvals.length > 0 ? "is-warning is-live" : state.stalledOrError.length > 0 ? "is-danger" : state.running.length > 0 ? "is-accent is-live" : "is-success"}`,
            "aria-hidden": "true",
          }),
          renderStatusCapsules(doc, {
            collapsed,
            onSelect: () => {
              if (state.floatingHudCollapsed) {
                state.floatingHudCollapsed = false;
                persistFloatingPrefs();
              }
              notifyRender();
            },
          }),
        ]),
        el(doc, "div", { class: "ekdp-ck-hud-controls" }, [
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-hud-icon-btn",
            title: expanded ? "收起悬浮小窗" : "展开悬浮小窗",
            "aria-label": expanded ? "收起悬浮小窗" : "展开悬浮小窗",
            "aria-expanded": String(expanded),
            onClick: () => {
              state.floatingHudCollapsed = !state.floatingHudCollapsed;
              persistFloatingPrefs();
              notifyRender();
            },
          }, [svgIcon(doc, expanded ? CHEVRON_UP_PATH : CHEVRON_DOWN_PATH, 13)]),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-hud-icon-btn",
            title: "打开完整任务总览",
            "aria-label": "打开完整任务总览",
            onClick: () => openMainArea(),
          }, [svgIcon(doc, EXPAND_ICON_PATH, 13)]),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-hud-icon-btn",
            title: "关闭悬浮小窗",
            "aria-label": "关闭悬浮小窗",
            onClick: () => closeFloatingHud(true),
          }, [svgIcon(doc, CLOSE_ICON_PATH, 13)]),
        ]),
      ]);

      const cardChildren = [bar];
      if (expanded) {
        const modeText = hasNativeHudApi()
          ? "应用内悬浮模式（可随时切换为独立置顶小窗）"
          : "应用内悬浮模式";
        const { nodes } = renderHudListContent(doc, { inNativeHud: false });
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
            ...nodes,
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
      stopWatching();
      renderedRoots.delete(root);
      root.remove();
      removeStyle();
    };
  }

  function renderCockpitSurface(element, { compact, isMainArea }) {
    const doc = element.ownerDocument || document;
    const removeStyle = styleRegistry.acquire(doc, element);

    const root = doc.createElement("div");
    root.className = `ekdp-ck-root ekdp-p-root${compact ? " is-compact" : ""}`;
    if (element.dataset?.ekdpHud === "true") {
      root.dataset.ekdpHud = "true";
    }
    applyThemeToElement(root, currentTheme || ctx.ui?.theme?.(), ctx);
    element.replaceChildren(root);
    renderedRoots.add(root);
    const stopWatching = watchSurface(root);
    const draw = () => {
      if (disposed || !root.isConnected) return;
      if (isNativeHudSurface(ctx, root) || isNativeHudSurface(ctx, element)) {
        renderNativeHudBody(doc, root);
        return;
      }

      root.className = `ekdp-ck-root ekdp-p-root${compact ? " is-compact" : ""}`;
      root.removeAttribute("data-ekdp-hud");

      const hudActive = state.nativeHudOpen || state.floatingHudOpen;
      const hudLabel = hudActive ? "关闭悬浮小窗" : "悬浮小窗";
      const hudTitle = hasNativeHudApi()
        ? "开启或关闭置顶悬浮小窗"
        : "开启或关闭应用内右下角悬浮小窗";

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
            title: "在主视图打开完整任务总览",
            onClick: () => openMainArea(),
          }, [svgIcon(doc, EXPAND_ICON_PATH, 13), "展开"]),
        );
      }
      headActions.push(
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn",
          disabled: state.refreshing,
          title: "刷新对话状态",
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
              ? `${state.running.length} 个对话运行中`
              : "运行平稳";

      const header = el(doc, "header", { class: "ekdp-ck-head" }, [
        el(doc, "div", { class: "ekdp-ck-head-left" }, [
          el(doc, "span", { class: "ekdp-ck-title-icon" }, [svgIcon(doc, ACTIVITY_ICON_PATH, 14)]),
          el(doc, "div", { class: "ekdp-ck-title-wrap" }, [
            el(doc, "div", { class: "ekdp-ck-title-row" }, [
              el(doc, "h2", { class: "ekdp-ck-title", text: "任务总览" }),
              el(doc, "span", {
                class: `ekdp-ck-badge ${state.disconnected || state.stalledOrError.length > 0 ? "is-danger" : state.approvals.length > 0 ? "is-warning" : state.running.length > 0 ? "is-accent" : "is-success"}`,
                text: statusSummary,
              }),
            ]),
            el(doc, "p", {
              class: "ekdp-ck-subtitle",
              text: state.lastUpdatedMs
                ? `更新于 ${formatClock(state.lastUpdatedMs)} · 聚焦待审批、异常与运行中对话`
                : "聚焦待审批、卡住异常与运行中对话",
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

      const triage = el(doc, "div", { class: "ekdp-ck-triage", role: "group", "aria-label": "对话状态计数" }, [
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
            text: `${state.partialErrorCount} 个对话的详情或任务状态获取失败。`,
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
            text: "悬浮小窗当前在应用内右下角展示。",
          }),
        ]));
      }

      const banners = el(doc, "div", { class: "ekdp-ck-banners" }, bannerNodes);

      const bodyChildren = [];
      if (state.loading && !state.lastUpdatedMs) {
        bodyChildren.push(el(doc, "div", { class: "ekdp-ck-state" }, [
          el(doc, "p", { class: "ekdp-ck-state-title", text: "正在读取所有对话状态…" }),
          el(doc, "p", { class: "ekdp-ck-state-desc", text: "正在检查待审批操作、报错或卡住任务以及正在运行中的对话。" }),
        ]));
      } else if (state.disconnected) {
        bodyChildren.push(el(doc, "div", { class: "ekdp-ck-state", role: "alert" }, [
          el(doc, "p", { class: "ekdp-ck-state-title", text: "核心服务暂未连接" }),
          el(doc, "p", { class: "ekdp-ck-state-desc", text: state.error || "无法从本地核心读取对话状态，请确认 KimiCode+ 核心服务正在运行。" }),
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
          el(doc, "p", { class: "ekdp-ck-state-title", text: "读取对话状态失败" }),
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
        const filterNames = { approvals: "待审批", stalled: "卡住异常", running: "运行中" };

        const renderRecentList = items => el(doc, "div", { class: "ekdp-ck-recent-list" }, items.map(item => el(doc, "button", {
          type: "button",
          class: "ekdp-ck-recent-row",
          title: `打开对话：${item.sessionTitle}`,
          onClick: () => void jumpToSession(item.sessionId, { closeMain: isMainArea }),
        }, [
          el(doc, "div", { class: "ekdp-ck-recent-main" }, [
            el(doc, "span", { class: "ekdp-ck-recent-title", text: item.sessionTitle }),
            el(doc, "div", { class: "ekdp-ck-recent-meta" }, [
              item.cwdShort ? el(doc, "span", { class: "ekdp-ck-badge is-mono", text: item.cwdShort }) : null,
              item.model ? el(doc, "span", { text: item.model }) : null,
              item.updatedAtMs > 0
                ? el(doc, "span", { text: `最近活动：${item.idleMs < 60000 ? "刚刚" : `${formatDuration(item.idleMs)}前`}` })
                : null,
            ]),
          ]),
          el(doc, "span", { class: "ekdp-ck-link-btn", text: "打开对话" }),
        ])));

        if (state.filter !== "all" && totalActionable > 0 && (showApprovals || showStalled || showRunning)) {
          bodyChildren.push(el(doc, "div", { class: "ekdp-ck-filter-bar" }, [
            el(doc, "span", { text: `当前仅显示「${filterNames[state.filter] || state.filter}」分组（共 ${totalActionable} 个活跃项）` }),
            el(doc, "button", {
              type: "button",
              class: "ekdp-ck-link-btn",
              text: "显示全部",
              onClick: () => {
                state.filter = "all";
                notifyRender();
              },
            }),
          ]));
        }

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
          const hudNotOpen = !state.nativeHudOpen && !state.floatingHudOpen;
          bodyChildren.push(el(doc, "div", { class: "ekdp-ck-state" }, [
            el(doc, "span", { class: "ekdp-ck-dot is-success", style: "width:10px;height:10px", "aria-hidden": "true" }),
            el(doc, "p", { class: "ekdp-ck-state-title", text: "当前所有对话运行平稳，无待审批或异常任务" }),
            el(doc, "p", {
              class: "ekdp-ck-state-desc",
              text: "同时跑多个对话时，这里会自动集中展示进行中的任务和等你点允许的操作；开启「悬浮小窗」后切到其他窗口也能随时盯盘。",
            }),
            hudNotOpen
              ? el(doc, "div", { class: "ekdp-ck-state-actions" }, [
                  el(doc, "button", {
                    type: "button",
                    class: "ekdp-ck-btn is-primary",
                    onClick: () => void toggleHud(),
                  }, [svgIcon(doc, HUD_ICON_PATH, 13), "打开悬浮小窗试试"]),
                ])
              : null,
          ]));
          if (state.recentIdle.length > 0) {
            bodyChildren.push(el(doc, "section", { class: "ekdp-ck-section", "aria-label": "最近活跃对话" }, [
              el(doc, "div", { class: "ekdp-ck-section-head" }, [
                el(doc, "h3", { class: "ekdp-ck-section-title" }, [
                  "最近对话（点击快速打开）",
                  el(doc, "span", { class: "ekdp-ck-section-count", text: String(state.recentIdle.length) }),
                ]),
              ]),
              renderRecentList(state.recentIdle.slice(0, 5)),
            ]));
          }
        } else if (!showApprovals && !showStalled && !showRunning) {
          bodyChildren.push(el(doc, "div", { class: "ekdp-ck-state" }, [
            el(doc, "p", { class: "ekdp-ck-state-title", text: "当前筛选分组下暂无条目" }),
            el(doc, "button", {
              type: "button",
              class: "ekdp-ck-btn",
              text: "查看全部",
              onClick: () => {
                state.filter = "all";
                notifyRender();
              },
            }),
          ]));
        } else if (state.filter === "all" && state.recentIdle.length > 0) {
          bodyChildren.push(el(doc, "section", { class: "ekdp-ck-section", "aria-label": "最近空闲对话" }, [
            el(doc, "div", { class: "ekdp-ck-section-head" }, [
              el(doc, "h3", { class: "ekdp-ck-section-title" }, [
                "最近空闲对话",
                el(doc, "span", { class: "ekdp-ck-section-count", text: String(state.recentIdle.length) }),
              ]),
              el(doc, "button", {
                type: "button",
                class: "ekdp-ck-link-btn",
                text: state.showRecentInActive ? "收起" : "展开查看",
                onClick: () => {
                  state.showRecentInActive = !state.showRecentInActive;
                  notifyRender();
                },
              }),
            ]),
            state.showRecentInActive ? renderRecentList(state.recentIdle.slice(0, 5)) : null,
          ]));
        }
      }

      const footer = el(doc, "footer", { class: "ekdp-ck-foot" }, [
        el(doc, "span", {
          text: `已检查 ${state.scannedCount} 个对话 · 卡住判断 ${state.settings.stallMinutes} 分钟 · 每 ${state.settings.pollSeconds} 秒刷新`,
        }),
        typeof ctx?.ui?.openSettings === "function"
          ? el(doc, "button", {
              type: "button",
              class: "ekdp-ck-link-btn",
              text: "调整卡住时间与悬浮小窗设置",
              onClick: () => {
                void ctx.ui.openSettings("plugins-ekd").catch(() => {});
              },
            })
          : null,
      ]);

      const prevScrollTop = root.querySelector?.(".ekdp-ck-body")?.scrollTop || 0;
      const bodyEl = el(doc, "div", { class: "ekdp-ck-body" }, bodyChildren);
      const inner = el(doc, "div", { class: "ekdp-ck-inner" }, [
        header,
        triage,
        banners,
        bodyEl,
        footer,
      ]);

      root.replaceChildren(inner);
      if (prevScrollTop > 0) bodyEl.scrollTop = prevScrollTop;
    };

    surfaceListeners.add(draw);
    draw();

    return () => {
      surfaceListeners.delete(draw);
      stopWatching();
      hudControllers.get(root)?.dispose?.();
      renderedRoots.delete(root);
      root.remove();
      removeStyle();
    };
  }

  trackCleanup(ctx.ui?.onThemeChange?.(applyThemeAll));

  const onThemeChangeEvent = event => {
    if (disposed) return;
    const detail = event?.detail;
    const next = detail !== undefined && detail !== null ? detail : ctx.ui?.theme?.();
    applyThemeAll(next);
  };
  if (typeof globalThis.addEventListener === "function") {
    globalThis.addEventListener("ekd:theme-change", onThemeChangeEvent);
    trackCleanup(() => globalThis.removeEventListener?.("ekd:theme-change", onThemeChangeEvent));
  }
  if (typeof window !== "undefined" && window !== globalThis && typeof window.addEventListener === "function") {
    window.addEventListener("ekd:theme-change", onThemeChangeEvent);
    trackCleanup(() => window.removeEventListener?.("ekd:theme-change", onThemeChangeEvent));
  }
  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("ekd:theme-change", onThemeChangeEvent);
    trackCleanup(() => document.removeEventListener?.("ekd:theme-change", onThemeChangeEvent));
  }

  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    const onResize = () => {
      if (disposed) return;
      if (isCurrentWindowHud()) {
        const nextH = Number.isFinite(window.innerHeight) && window.innerHeight > 0
          ? Math.round(window.innerHeight)
          : 0;
        if (nextH > 0 && nextH !== state.hudActualHeight) {
          state.hudActualHeight = nextH;
          for (const root of renderedRoots) {
            if (root.dataset?.ekdpHud === "true") {
              applyCollapsedLayoutClass(root);
            }
          }
        }
      } else if (ctx?.plugin?.surface === "popout") {
        notifyRender();
      }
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
  const onActiveSession = () => { if (canRefreshSurfaces()) scheduleRefresh(); };
  globalThis.addEventListener?.("ekd:active-session", onActiveSession);
  trackCleanup(() => globalThis.removeEventListener?.("ekd:active-session", onActiveSession));

  // Mount UI surfaces.
  if (ctx?.sidebarNav?.add && ctx?.plugin?.surface !== "hud" && ctx?.plugin?.surface !== "popout") {
    trackCleanup(
      ctx.sidebarNav.add({
        id: "cockpit-nav",
        title: "任务总览",
        icon: ACTIVITY_ICON_PATH,
        open: () => openMainArea(),
      }),
    );
  }

  if (ctx?.rightPanel?.mount) {
    panelHandle = ctx.rightPanel.mount({
      title: "任务总览",
      render: element => renderCockpitSurface(element, { compact: true, isMainArea: false }),
    });
    trackCleanup(panelHandle);
    if (ctx?.plugin?.surface === "popout" || ctx?.plugin?.surface === "hud") {
      panelHandle.open?.();
    } else if (ctx?.entry?.add) {
      trackCleanup(
        ctx.entry.add({
          id: "cockpit-panel",
          title: "任务总览",
          icon: ACTIVITY_ICON_PATH,
          open: () => {
            panelHandle?.open?.();
            scheduleRefresh();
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

  // Register commands only in the main window so the HUD window never hijacks command routing.
  if (ctx?.commands?.register && !isCurrentWindowHud()) {
    try {
      await ctx.commands.register(COMMAND_OPEN, {
        title: "打开任务总览",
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
        title: "切换悬浮小窗",
        run: () => toggleHud(),
      });
      trackCleanup(() => {
        void ctx.commands?.unregister?.(COMMAND_TOGGLE_HUD)?.catch?.(() => {});
      });
    } catch (cause) {
      ctx.log?.("warn", `注册命令 ${COMMAND_TOGGLE_HUD} 失败：${errorText(cause)}`);
    }

    try {
      await ctx.commands.register(COMMAND_RECEIVE_GUARD_ALERTS, {
        title: "接收防卡死提醒摘要",
        run: receiveGuardAlerts,
      });
      trackCleanup(() => {
        void ctx.commands?.unregister?.(COMMAND_RECEIVE_GUARD_ALERTS)?.catch?.(() => {});
      });
    } catch (cause) {
      ctx.log?.("warn", `注册命令 ${COMMAND_RECEIVE_GUARD_ALERTS} 失败：${errorText(cause)}`);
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
        if (hudPrefsResolved) persistFloatingPrefs();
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
    await restoreHudPrefs();
  }
  if (!disposed) {
    resetPollTimer();
    if (canRefreshSurfaces()) scheduleRefresh(true);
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
    hudResizeTimer = null;
    hudHintTimer = null;
    lastHudHeight = 0;
    pendingHudHeight = 0;

    for (const root of renderedRoots) {
      hudControllers.get(root)?.dispose?.();
    }

    closeFloatingHud(false);
    if (shouldCloseNativeHud) {
      void closeNativeHud({ ignoreDisposed: true, persist: false });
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

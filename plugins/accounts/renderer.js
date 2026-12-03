export const PLUGIN_ID = "kimicode-plus.accounts";
export const COMMAND_OPEN_SWITCH = "kimicode-plus.accounts.openSwitch";

const STYLE_ATTR = "data-ekdp-acc-style";
const ADD_FLOW_POLL_MS = 2500;
const AUTO_QUOTA_STALE_MS = 60_000;
const MAX_LABEL_LENGTH = 80;

const STYLE_TEXT = `
.ekdp-acc-floating-host {
  position: fixed;
  inset: 0;
  z-index: 9200;
  pointer-events: auto;
}

.ekdp-acc-root {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--ekdp-space-3, 12px);
  color: var(--ekdp-text, var(--color-text, rgba(0, 0, 0, 0.9)));
  font-family: var(--ekdp-font-ui, var(--font-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, "PingFang SC", sans-serif));
  font-size: var(--ekdp-text-sm, 12.5px);
  line-height: 1.5;
  box-sizing: border-box;
}

.ekdp-acc-root[data-ekdp-scheme="dark"] {
  --ekdp-bg: var(--color-bg, #121212);
  --ekdp-bg-secondary: var(--color-bg-secondary, #1a1a1a);
  --ekdp-surface: var(--color-surface, #1b1b1b);
  --ekdp-surface-elevated: var(--color-surface-elevated, #242424);
  --ekdp-text: var(--color-text, rgba(255, 255, 255, 0.88));
  --ekdp-text-secondary: var(--color-text-secondary, #b4b4b4);
  --ekdp-text-muted: var(--color-text-muted, #8f8f8f);
  --ekdp-line: var(--color-line, rgba(255, 255, 255, 0.12));
  --ekdp-border: var(--color-border, rgba(255, 255, 255, 0.16));
  --ekdp-hover: var(--color-hover, rgba(255, 255, 255, 0.06));
  --ekdp-active: var(--color-active, rgba(255, 255, 255, 0.11));
  --ekdp-accent: var(--color-accent, #1a88ff);
  --ekdp-success: var(--color-success, #67ca8c);
  --ekdp-warning: var(--color-warning, #e3b654);
  --ekdp-danger: var(--color-danger, #ff8a8c);
}

.ekdp-acc-root *,
.ekdp-acc-root *::before,
.ekdp-acc-root *::after {
  box-sizing: border-box;
}

.ekdp-acc-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--ekdp-space-2, 8px);
}

.ekdp-acc-header-title {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--ekdp-space-2, 8px);
  min-width: 0;
}

.ekdp-acc-heading {
  margin: 0;
  font-size: var(--ekdp-text-md, 14px);
  font-weight: 600;
  color: var(--ekdp-text, var(--color-text));
}

.ekdp-acc-header-actions,
.ekdp-acc-toolbar,
.ekdp-acc-row-actions,
.ekdp-acc-banner-actions,
.ekdp-acc-inline-form,
.ekdp-acc-footer-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.ekdp-acc-footer-actions {
  justify-content: flex-end;
  padding-top: var(--ekdp-space-2, 8px);
  border-top: 1px solid var(--ekdp-line, var(--color-line));
}

.ekdp-acc-alert {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--ekdp-space-2, 8px);
  margin: 0;
  padding: 9px 12px;
  border-radius: var(--ekdp-radius-md, 8px);
  border: 1px solid var(--ekdp-line, var(--color-line));
  background: var(--ekdp-bg-secondary, var(--color-bg-secondary));
  color: var(--ekdp-text-secondary, var(--color-text-secondary));
  font-size: var(--ekdp-text-xs, 11.5px);
  line-height: 1.5;
}

.ekdp-acc-alert--info {
  border-color: color-mix(in srgb, var(--ekdp-accent, #1783ff) 32%, transparent);
  background: color-mix(in srgb, var(--ekdp-accent, #1783ff) 9%, var(--ekdp-surface, #fff));
  color: var(--ekdp-text, var(--color-text));
}

.ekdp-acc-alert--success {
  border-color: color-mix(in srgb, var(--ekdp-success, #27865a) 36%, transparent);
  background: color-mix(in srgb, var(--ekdp-success, #27865a) 10%, var(--ekdp-surface, #fff));
  color: var(--ekdp-success, #27865a);
}

.ekdp-acc-alert--warning {
  border-color: color-mix(in srgb, var(--ekdp-warning, #b4761f) 40%, transparent);
  background: color-mix(in srgb, var(--ekdp-warning, #b4761f) 10%, var(--ekdp-surface, #fff));
  color: var(--ekdp-warning, #b4761f);
}

.ekdp-acc-alert--danger {
  border-color: color-mix(in srgb, var(--ekdp-danger, #c64b52) 42%, transparent);
  background: color-mix(in srgb, var(--ekdp-danger, #c64b52) 10%, var(--ekdp-surface, #fff));
  color: var(--ekdp-danger, #c64b52);
}

.ekdp-acc-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  border-radius: var(--ekdp-radius-md, 8px);
  border: 1px solid color-mix(in srgb, var(--ekdp-accent, #1783ff) 34%, transparent);
  background: color-mix(in srgb, var(--ekdp-accent, #1783ff) 9%, var(--ekdp-surface, #fff));
}

.ekdp-acc-banner--pending {
  border-color: color-mix(in srgb, var(--ekdp-warning, #b4761f) 40%, transparent);
  background: color-mix(in srgb, var(--ekdp-warning, #b4761f) 9%, var(--ekdp-surface, #fff));
}

.ekdp-acc-banner-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1 1 220px;
}

.ekdp-acc-banner-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: var(--ekdp-text-sm, 12.5px);
  font-weight: 600;
  color: var(--ekdp-text, var(--color-text));
}

.ekdp-acc-banner-desc {
  font-size: var(--ekdp-text-xs, 11.5px);
  color: var(--ekdp-text-secondary, var(--color-text-secondary));
  line-height: 1.5;
}

.ekdp-acc-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 12px;
  min-width: 0;
}

.ekdp-acc-row.is-current {
  position: relative;
}

.ekdp-acc-main {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex: 1 1 220px;
}

.ekdp-acc-avatar {
  flex: none;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  object-fit: cover;
  border: 1px solid var(--ekdp-line, var(--color-line));
  background: var(--ekdp-bg-secondary, var(--color-bg-secondary));
}

.ekdp-acc-avatar--fallback {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: color-mix(in srgb, var(--ekdp-accent, #1783ff) 16%, var(--ekdp-bg, #fff));
  color: var(--ekdp-text, var(--color-text));
  font-size: 12px;
  font-weight: 600;
  user-select: none;
}

.ekdp-acc-info {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  flex: 1 1 auto;
}

.ekdp-acc-title-line {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.ekdp-acc-name {
  font-size: var(--ekdp-text-sm, 12.5px);
  font-weight: 600;
  color: var(--ekdp-text, var(--color-text));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 220px;
}

.ekdp-acc-sub {
  font-size: var(--ekdp-text-xs, 11px);
  color: var(--ekdp-text-secondary, var(--color-text-secondary));
  line-height: 1.45;
}

.ekdp-acc-sub--warn {
  color: var(--ekdp-warning, #b4761f);
}

.ekdp-acc-quota-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  margin-top: 2px;
}

.ekdp-acc-quota-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: var(--ekdp-text-xs, 11px);
  color: var(--ekdp-text-secondary, var(--color-text-secondary));
}

.ekdp-acc-quota-pct {
  font-weight: 600;
  color: var(--ekdp-text, var(--color-text));
  font-variant-numeric: tabular-nums;
}

.ekdp-acc-quota-used {
  color: var(--ekdp-text-muted, var(--color-text-muted));
  font-variant-numeric: tabular-nums;
}

.ekdp-acc-quota-track {
  display: inline-block;
  width: 44px;
  height: 4px;
  border-radius: 999px;
  background: var(--ekdp-line, var(--color-line));
  overflow: hidden;
  vertical-align: middle;
}

.ekdp-acc-quota-fill {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: var(--ekdp-success, #27865a);
  transition: width 0.2s ease;
}

.ekdp-acc-quota-fill--warn {
  background: var(--ekdp-warning, #b4761f);
}

.ekdp-acc-quota-fill--danger {
  background: var(--ekdp-danger, #c64b52);
}

.ekdp-acc-inline-form {
  width: 100%;
}

.ekdp-acc-inline-form .ekdp-kit-input {
  flex: 1 1 160px;
  min-width: 120px;
  height: 28px;
}

.ekdp-acc-preflight-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ekdp-acc-preflight-head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.ekdp-acc-preflight-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.ekdp-acc-preflight-meta strong {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ekdp-text, var(--color-text));
}

.ekdp-acc-preflight-meta small {
  font-size: var(--ekdp-text-xs, 11.5px);
  color: var(--ekdp-text-secondary, var(--color-text-secondary));
}

.ekdp-acc-busy-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px;
  border-radius: var(--ekdp-radius-md, 8px);
  border: 1px solid color-mix(in srgb, var(--ekdp-warning, #b4761f) 40%, transparent);
  background: color-mix(in srgb, var(--ekdp-warning, #b4761f) 9%, transparent);
}

.ekdp-acc-busy-head {
  font-size: var(--ekdp-text-sm, 12.5px);
  font-weight: 600;
  color: var(--ekdp-text, var(--color-text));
}

.ekdp-acc-busy-list {
  margin: 0;
  padding: 0;
  list-style: none;
  max-height: 150px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.ekdp-acc-busy-item {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  min-width: 0;
  font-size: var(--ekdp-text-xs, 11.5px);
}

.ekdp-acc-busy-title {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ekdp-text, var(--color-text));
  font-weight: 500;
}

.ekdp-acc-busy-reason {
  flex: none;
  white-space: nowrap;
  color: var(--ekdp-text-secondary, var(--color-text-secondary));
}

.ekdp-acc-warnings {
  margin: 0;
  padding: 8px 12px 8px 24px;
  border-radius: var(--ekdp-radius-md, 8px);
  background: var(--ekdp-bg-secondary, var(--color-bg-secondary));
  color: var(--ekdp-text-secondary, var(--color-text-secondary));
  font-size: var(--ekdp-text-xs, 11.5px);
  line-height: 1.55;
}

.ekdp-acc-note {
  margin: 0;
  font-size: var(--ekdp-text-xs, 11.5px);
  color: var(--ekdp-text-secondary, var(--color-text-secondary));
  line-height: 1.5;
}

.ekdp-acc-modal-content {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.ekdp-acc-delete-target {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 12px;
  border-radius: var(--ekdp-radius-md, 8px);
  border: 1px solid var(--ekdp-line, var(--color-line));
  background: var(--ekdp-bg-secondary, var(--color-bg-secondary));
}

.ekdp-acc-modal-list-wrap {
  max-height: 320px;
  overflow-y: auto;
}

.ekdp-acc-menu-group {
  display: block;
  width: 100%;
  box-sizing: border-box;
}

.ekdp-acc-menu-sep {
  height: 1px;
  margin: 4px 6px;
  background: var(--ekdp-line, var(--color-line, rgba(128, 128, 128, 0.22)));
}

.ekdp-acc-menu-title {
  padding: 4px 10px 3px;
  color: var(--ekdp-text-secondary, var(--color-text-secondary, #8e8e93));
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.02em;
  user-select: none;
}

.ekdp-acc-menu-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 30px;
  margin: 0;
  padding: 0 10px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--ekdp-text, var(--color-text, inherit));
  font: 13px/1.4 var(--ekdp-font-ui, var(--font-ui, system-ui));
  text-align: left;
  cursor: pointer;
  appearance: none;
  -webkit-appearance: none;
  box-sizing: border-box;
}

.ekdp-acc-menu-item:hover,
.ekdp-acc-menu-item:focus-visible {
  background: var(--ekdp-hover, var(--color-hover, rgba(128, 128, 128, 0.16)));
  outline: none;
}

.ekdp-acc-menu-avatar {
  flex: none;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  object-fit: cover;
  border: 1px solid var(--ekdp-line, var(--color-line, rgba(128, 128, 128, 0.2)));
}

.ekdp-acc-menu-avatar.is-fallback {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  font-weight: 600;
  background: color-mix(in srgb, var(--ekdp-accent, var(--color-accent, #5b8def)) 18%, transparent);
  color: var(--ekdp-text, var(--color-text, inherit));
}

.ekdp-acc-menu-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: left;
}

.ekdp-acc-menu-meta {
  flex: none;
  font-size: 11px;
  color: var(--ekdp-text-secondary, var(--color-text-secondary, #8e8e93));
}

.ekdp-acc-menu-check {
  flex: none;
  color: var(--ekdp-success, var(--color-success, #27865a));
  font-size: 12px;
  font-weight: 600;
}

@media (prefers-reduced-motion: reduce) {
  .ekdp-acc-quota-fill {
    transition: none;
  }
}
`;

function formatError(cause) {
  if (!cause) return "操作失败，请稍后重试。";
  if (typeof cause === "string") return cause.trim() || "操作失败，请稍后重试。";
  if (typeof cause === "object") {
    if (typeof cause.message === "string" && cause.message.trim()) return cause.message.trim();
    if (typeof cause.error === "string" && cause.error.trim()) return cause.error.trim();
  }
  return String(cause);
}

function clampPercent(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function normalizeQuotaWindow(usedValue, resetAt) {
  const used = clampPercent(usedValue);
  if (used === null) return null;
  const remaining = Math.max(0, 100 - used);
  const tone = remaining <= 15 ? "danger" : remaining <= 40 ? "warn" : "ok";
  return {
    used,
    remaining,
    tone,
    resetAt: typeof resetAt === "string" && resetAt.trim() ? resetAt.trim() : "",
  };
}

export function formatQuotaSummary(quota) {
  if (!quota || quota.status === "unknown") {
    return quota && quota.error
      ? `5小时：未知 · 每周：未知（${quota.error}）`
      : "5小时：未知 · 每周：未知";
  }
  if (quota.status === "auth_rejected") {
    return "令牌已失效，需要重新登录";
  }
  const w5h = normalizeQuotaWindow(quota.limit5hUsed, quota.limit5hReset);
  const w7d = normalizeQuotaWindow(quota.limit7dUsed, quota.limit7dReset);
  const parts = [];
  parts.push(w5h ? `5小时 剩余 ${w5h.remaining}%（已用 ${w5h.used}%）` : "5小时：未知");
  parts.push(w7d ? `每周 剩余 ${w7d.remaining}%（已用 ${w7d.used}%）` : "每周：未知");
  return parts.join(" · ");
}

function formatResetTooltip(label, resetAt) {
  if (!resetAt) return label;
  const parsed = Date.parse(resetAt);
  if (Number.isFinite(parsed)) {
    try {
      const formatted = new Date(parsed).toLocaleString("zh-CN", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
      return `${label} · 预计 ${formatted} 重置`;
    } catch {
      return `${label} · 重置时间 ${resetAt}`;
    }
  }
  return `${label} · 重置时间 ${resetAt}`;
}

function keychainLabel(backend) {
  if (backend === "MACOS_KEYCHAIN") return "macOS 钥匙串托管";
  if (backend === "WINDOWS_DPAPI") return "Windows DPAPI 托管";
  return "系统凭据库托管";
}

function readActiveOfficialModel() {
  try {
    if (typeof document === "undefined") return undefined;
    const app = document.querySelector("#app")?.__vue_app__;
    const pinia = app?.config?.globalProperties?.$pinia?._s;
    const sessions = pinia?.get("kimi.sessions");
    const activeId = typeof sessions?.activeSessionId === "string" ? sessions.activeSessionId : "";
    const sessionList = Array.isArray(sessions?.sessions) ? sessions.sessions : [];
    const current = sessionList.find((item) => item && item.id === activeId);
    const sessionModel = typeof current?.model === "string" ? current.model : "";
    if (sessionModel) return sessionModel;
    const configStore = pinia?.get("kimi.config");
    const cfg = configStore?.config;
    if (typeof cfg?.defaultModel === "string" && cfg.defaultModel) return cfg.defaultModel;
    if (typeof cfg?.default_model === "string" && cfg.default_model) return cfg.default_model;
  } catch {
    // ignore DOM lookup errors in tests or detached mounts
  }
  return undefined;
}

function dispatchAccountSwitched(detail) {
  try {
    if (typeof window !== "undefined" && typeof CustomEvent === "function") {
      window.dispatchEvent(new CustomEvent("ekd:account-switched", detail === undefined ? undefined : { detail }));
    }
  } catch {
    // ignore in non-browser environments
  }
}

function readThemeSafe(ctx) {
  try {
    const t = ctx.ui?.theme?.();
    if (t && (t.scheme === "light" || t.scheme === "dark")) return t;
  } catch {
    // ignore
  }
  return { scheme: "light", tokens: {} };
}

function applyThemeToElement(el, ctx) {
  if (!el) return;
  const theme = readThemeSafe(ctx);
  if (el.dataset) {
    el.dataset.ekdpScheme = theme.scheme;
  }
  const tokens = theme.tokens || {};
  if (el.style) {
    const map = [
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
    ];
    for (const [cssVar, tokenKey] of map) {
      if (typeof tokens[tokenKey] === "string" && tokens[tokenKey]) {
        if (typeof el.style.setProperty === "function") {
          el.style.setProperty(cssVar, tokens[tokenKey]);
        } else {
          el.style[cssVar] = tokens[tokenKey];
        }
      }
    }
  }
}

function createStyleRegistry() {
  const entries = new Map();

  function resolveContainer(targetEl) {
    const doc = targetEl?.ownerDocument || (typeof document !== "undefined" ? document : null);
    if (!doc) return null;
    const rootNode = typeof targetEl?.getRootNode === "function" ? targetEl.getRootNode() : doc;
    if (typeof ShadowRoot !== "undefined" && rootNode instanceof ShadowRoot) {
      return { doc, container: rootNode };
    }
    const container = doc.head || doc.documentElement;
    return container ? { doc, container } : null;
  }

  function acquire(targetEl) {
    const resolved = resolveContainer(targetEl);
    if (!resolved) return () => {};
    const { doc, container } = resolved;
    let entry = entries.get(container);
    if (!entry) {
      const styleEl = doc.createElement("style");
      styleEl.setAttribute(STYLE_ATTR, PLUGIN_ID);
      styleEl.textContent = STYLE_TEXT;
      container.append(styleEl);
      entry = { styleEl, refs: 0 };
      entries.set(container, entry);
    }
    entry.refs += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const current = entries.get(container);
      if (!current) return;
      current.refs -= 1;
      if (current.refs <= 0) {
        current.styleEl.remove?.();
        entries.delete(container);
      }
    };
  }

  function disposeAll() {
    for (const entry of entries.values()) {
      entry.styleEl.remove?.();
    }
    entries.clear();
  }

  return { acquire, disposeAll };
}

function flushDisposers(list) {
  while (list.length > 0) {
    const fn = list.pop();
    try {
      if (typeof fn === "function") fn();
      else if (fn && typeof fn.dispose === "function") fn.dispose();
    } catch {
      // ignore cleanup failures
    }
  }
}

function isSafeAvatarUrl(value) {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  return /^https?:\/\//i.test(trimmed) || /^data:image\/(?:png|jpeg|jpg|webp|gif);/i.test(trimmed);
}

function createAvatarEl(doc, name, avatarUrl) {
  const initial = ((name || "K").trim()[0] || "K").toUpperCase();
  const makeFallback = () => {
    const span = doc.createElement("span");
    span.className = "ekdp-acc-avatar ekdp-acc-avatar--fallback";
    span.setAttribute("aria-hidden", "true");
    span.textContent = initial;
    return span;
  };
  if (isSafeAvatarUrl(avatarUrl)) {
    const img = doc.createElement("img");
    img.className = "ekdp-acc-avatar";
    img.src = avatarUrl.trim();
    img.alt = "";
    img.referrerPolicy = "no-referrer";
    img.addEventListener("error", () => {
      if (img.parentNode) img.replaceWith(makeFallback());
    }, { once: true });
    return img;
  }
  return makeFallback();
}

function createQuotaNode(doc, account) {
  const needsRelogin = account.status === "relogin_required" || account.quota?.status === "auth_rejected";
  if (needsRelogin) {
    const sub = doc.createElement("div");
    sub.className = "ekdp-acc-sub ekdp-acc-sub--warn";
    sub.textContent = account.statusReason || "令牌已失效，请先重新登录后再切换";
    return sub;
  }

  const quota = account.quota;
  const w5h = quota ? normalizeQuotaWindow(quota.limit5hUsed, quota.limit5hReset) : null;
  const w7d = quota ? normalizeQuotaWindow(quota.limit7dUsed, quota.limit7dReset) : null;

  if (!w5h && !w7d) {
    const sub = doc.createElement("div");
    sub.className = "ekdp-acc-sub";
    if (account.current) {
      sub.textContent = "当前活跃账号（官方「套餐用量」区显示实时额度）";
    } else {
      sub.textContent = formatQuotaSummary(quota);
    }
    return sub;
  }

  const wrap = doc.createElement("div");
  wrap.className = "ekdp-acc-quota-group";

  const appendMeter = (prefix, win) => {
    const item = doc.createElement("span");
    item.className = "ekdp-acc-quota-item";
    const summaryText = `${prefix} 剩余 ${win.remaining}%（已用 ${win.used}%）`;
    item.title = formatResetTooltip(summaryText, win.resetAt);
    item.setAttribute("aria-label", summaryText);

    const lbl = doc.createElement("span");
    lbl.textContent = `${prefix} 剩余 `;
    const pct = doc.createElement("span");
    pct.className = "ekdp-acc-quota-pct";
    pct.textContent = `${win.remaining}%`;

    const track = doc.createElement("span");
    track.className = "ekdp-acc-quota-track";
    track.setAttribute("aria-hidden", "true");
    const fill = doc.createElement("span");
    fill.className = `ekdp-acc-quota-fill${win.tone !== "ok" ? ` ekdp-acc-quota-fill--${win.tone}` : ""}`;
    fill.style.width = `${win.remaining}%`;
    track.append(fill);

    const usedEl = doc.createElement("span");
    usedEl.className = "ekdp-acc-quota-used";
    usedEl.textContent = `已用 ${win.used}%`;

    item.append(lbl, pct, track, usedEl);
    wrap.append(item);
  };

  if (w5h) appendMeter("5小时", w5h);
  if (w7d) appendMeter("每周", w7d);

  if (account.current) {
    const hint = doc.createElement("span");
    hint.className = "ekdp-acc-sub";
    hint.textContent = "· 实时用量见官方套餐区";
    wrap.append(hint);
  }
  return wrap;
}

function resolveOpenSettings(ctx) {
  if (typeof ctx?.host?.openSettings === "function") {
    return (tab) => ctx.host.openSettings(tab);
  }
  if (typeof ctx?.ui?.openSettings === "function") {
    return (tab) => ctx.ui.openSettings(tab);
  }
  return null;
}

function createVaultLockedNotice(doc, kit, ctx, track, opts = {}) {
  const { compact = false, role = "status", onAfterNavigate = null } = opts;
  const openSettings = resolveOpenSettings(ctx);
  const banner = doc.createElement("div");
  banner.className = "ekdp-acc-banner ekdp-acc-banner--pending";
  banner.setAttribute("role", role);
  banner.dataset.ekdpAccVaultLocked = "true";

  const copy = doc.createElement("div");
  copy.className = "ekdp-acc-banner-copy";
  const titleLine = doc.createElement("div");
  titleLine.className = "ekdp-acc-banner-title";
  titleLine.textContent = compact ? "加密凭据库已锁定" : "本地加密凭据库当前已锁定";
  const desc = doc.createElement("div");
  desc.className = "ekdp-acc-banner-desc";
  const fallbackText = compact
    ? "请从左侧设置进入「KimiCode+」→「安全与凭据保险库」解锁或迁移后再切换账号。"
    : "请从左侧设置进入「KimiCode+」→「安全与凭据保险库」解锁或完成迁移后，再执行保存账号、刷新额度或安全切号。";
  desc.textContent = openSettings
    ? (compact
        ? "请先在 KimiCode+「安全与凭据保险库」中解锁后再切换账号。"
        : "请先在 KimiCode+「安全与凭据保险库」中解锁凭据库后，再执行保存账号、刷新额度或安全切号。")
    : fallbackText;
  copy.append(titleLine, desc);
  banner.append(copy);

  if (openSettings) {
    const actions = doc.createElement("div");
    actions.className = "ekdp-acc-banner-actions";
    actions.append(
      track(kit.createButton({
        label: "前往 KimiCode+ 解锁保险库",
        variant: "secondary",
        size: "sm",
        onClick: async () => {
          try {
            await openSettings("kimicode-plus");
            onAfterNavigate?.();
          } catch {
            desc.textContent = `无法自动跳转，${fallbackText}`;
          }
        },
      })),
    );
    banner.append(actions);
  }

  return banner;
}

function buildPreflightBody(doc, ctx, preflight, opts) {
  const {
    disposers,
    busyKind,
    error,
    showBack,
    onBack,
    onConfirm,
    onForceConfirm,
    onWaitUntilIdle,
    onRelogin,
    onCancel,
  } = opts;
  const kit = ctx.ui.kit;
  const track = (el) => {
    if (el && typeof el.dispose === "function") disposers.push(() => el.dispose());
    return el;
  };

  const target = preflight.target;
  const busySessions = Array.isArray(preflight.busySessions) ? preflight.busySessions : [];
  const warnings = Array.isArray(preflight.warnings) ? preflight.warnings : [];
  const hasBusy = busySessions.length > 0;
  const canForce = preflight.canForceSwitch ?? (preflight.vaultUnlocked && !preflight.requiresLogin && !target.current);
  const busy = Boolean(busyKind);

  const body = doc.createElement("div");
  body.className = "ekdp-acc-preflight-body";
  body.dataset.ekdpAccPreflight = "true";

  const head = doc.createElement("div");
  head.className = "ekdp-acc-preflight-head";
  head.append(createAvatarEl(doc, target.label || target.nickname, target.avatar));

  const meta = doc.createElement("div");
  meta.className = "ekdp-acc-preflight-meta";
  const strong = doc.createElement("strong");
  strong.textContent = `切换到「${target.label || target.nickname || target.userId}」`;
  const small = doc.createElement("small");
  small.textContent = target.plan ? `套餐：${target.plan}` : (target.nickname || target.userId || "");
  meta.append(strong, small);
  head.append(meta);
  body.append(head);

  if (preflight.requiresLogin) {
    const warn = doc.createElement("p");
    warn.className = "ekdp-acc-alert ekdp-acc-alert--warning";
    warn.setAttribute("role", "alert");
    warn.textContent = "该账号保存的令牌已失效，无法直接切换。请先重新登录后再切换。";
    body.append(warn);
  }

  if (!preflight.vaultUnlocked) {
    body.append(createVaultLockedNotice(doc, kit, ctx, track, {
      compact: true,
      role: "alert",
      onAfterNavigate: onCancel,
    }));
  }

  if (hasBusy) {
    const box = doc.createElement("div");
    box.className = "ekdp-acc-busy-box";
    const boxTitle = doc.createElement("div");
    boxTitle.className = "ekdp-acc-busy-head";
    boxTitle.textContent = `以下 ${busySessions.length} 个会话仍在运行中：`;
    box.append(boxTitle);

    const ul = doc.createElement("ul");
    ul.className = "ekdp-acc-busy-list";
    for (const session of busySessions) {
      const li = doc.createElement("li");
      li.className = "ekdp-acc-busy-item";
      const titleSpan = doc.createElement("span");
      titleSpan.className = "ekdp-acc-busy-title";
      titleSpan.title = session.title || session.id || "";
      titleSpan.textContent = session.title || session.id || "未命名会话";
      const reasonSpan = doc.createElement("span");
      reasonSpan.className = "ekdp-acc-busy-reason";
      reasonSpan.textContent = session.reason || "运行中";
      li.append(titleSpan, reasonSpan);
      ul.append(li);
    }
    box.append(ul);

    const tip = doc.createElement("p");
    tip.className = "ekdp-acc-note";
    tip.textContent = "建议选择「排队等待空闲后切号」，待当前回合与待审批操作完成后自动切换；也可选择立即切换，运行中的会话后续请求将改用新账号（首次不会命中缓存）。";
    box.append(tip);
    body.append(box);
  }

  if (warnings.length > 0 && !preflight.requiresLogin) {
    const list = doc.createElement("ul");
    list.className = "ekdp-acc-warnings";
    for (const item of warnings) {
      const li = doc.createElement("li");
      li.textContent = item;
      list.append(li);
    }
    body.append(list);
  }

  if (error) {
    const errEl = doc.createElement("p");
    errEl.className = "ekdp-acc-alert ekdp-acc-alert--danger";
    errEl.setAttribute("role", "alert");
    errEl.textContent = error;
    body.append(errEl);
  }

  const actions = doc.createElement("div");
  actions.className = "ekdp-acc-footer-actions";

  if (showBack && typeof onBack === "function") {
    actions.append(
      track(kit.createButton({
        label: "返回列表",
        variant: "ghost",
        size: "sm",
        disabled: busy,
        onClick: onBack,
      })),
    );
  }

  actions.append(
    track(kit.createButton({
      label: "取消",
      variant: "secondary",
      size: "sm",
      disabled: busy,
      onClick: onCancel,
    })),
  );

  if (preflight.requiresLogin) {
    actions.append(
      track(kit.createButton({
        label: busy ? "准备中…" : "重新登录",
        variant: "primary",
        size: "sm",
        disabled: busy || !preflight.vaultUnlocked,
        loading: busy,
        onClick: onRelogin,
      })),
    );
  } else if (hasBusy) {
    actions.append(
      track(kit.createButton({
        label: busyKind === "force" ? "正在切换…" : "仍然立即切换",
        variant: "secondary",
        size: "sm",
        disabled: busy || !canForce,
        loading: busyKind === "force",
        onClick: onForceConfirm,
      })),
      track(kit.createButton({
        label: busyKind === "wait" ? "正在排队…" : "排队等待空闲后切号",
        variant: "primary",
        size: "sm",
        disabled: busy || !canForce,
        loading: busyKind === "wait",
        onClick: onWaitUntilIdle,
      })),
    );
  } else {
    actions.append(
      track(kit.createButton({
        label: busyKind === "confirm" ? "正在切换…" : "确认切换",
        variant: "primary",
        size: "sm",
        disabled: busy || !preflight.canSwitch,
        loading: busyKind === "confirm",
        onClick: onConfirm,
      })),
    );
  }

  body.append(actions);
  return body;
}

function openDeleteConfirmModal(ctx, styles, fallbackContainer, account, callbacks) {
  const onConfirmed = typeof callbacks === "function" ? callbacks : callbacks?.onConfirmed;
  const onClosed = typeof callbacks === "object" ? callbacks?.onClosed : null;
  const doc = fallbackContainer?.ownerDocument || document;
  const kit = ctx.ui.kit;
  const modalDisposers = [];
  let modal = null;
  let releaseStyle = null;
  let submitting = false;
  let closed = false;

  const content = doc.createElement("div");
  content.className = "ekdp-acc-root ekdp-acc-modal-content";
  applyThemeToElement(content, ctx);

  const targetBox = doc.createElement("div");
  targetBox.className = "ekdp-acc-delete-target";
  targetBox.append(createAvatarEl(doc, account.label || account.nickname, account.avatar));
  const targetMeta = doc.createElement("div");
  targetMeta.className = "ekdp-acc-preflight-meta";
  const targetName = doc.createElement("strong");
  targetName.textContent = account.label || account.nickname || account.userId;
  const targetSub = doc.createElement("small");
  targetSub.textContent = account.plan
    ? `${account.nickname || account.userId} · ${account.plan}`
    : (account.nickname || account.userId || "");
  targetMeta.append(targetName, targetSub);
  targetBox.append(targetMeta);

  const desc = doc.createElement("p");
  desc.className = "ekdp-acc-note";
  desc.textContent = "确定要从已保存的多账号列表中删除该账号吗？这会移除本地加密保存的该账号令牌，但不会退出当前官方 Kimi Code 登录会话。";

  const errorEl = doc.createElement("p");
  errorEl.className = "ekdp-acc-alert ekdp-acc-alert--danger";
  errorEl.setAttribute("role", "alert");
  errorEl.style.display = "none";

  content.append(targetBox, desc, errorEl);

  const footer = doc.createElement("div");
  footer.className = "ekdp-acc-footer-actions";

  let cancelBtn = null;
  let confirmBtn = null;

  const teardown = (notifyClose = true) => {
    if (closed) return;
    closed = true;
    flushDisposers(modalDisposers);
    const currentModal = modal;
    modal = null;
    currentModal?.dispose?.();
    const currentRelease = releaseStyle;
    releaseStyle = null;
    currentRelease?.();
    if (notifyClose) onClosed?.();
  };

  const renderButtons = () => {
    flushDisposers(modalDisposers);
    footer.replaceChildren();
    cancelBtn = kit.createButton({
      label: "取消",
      variant: "secondary",
      size: "sm",
      disabled: submitting,
      onClick: () => teardown(true),
    });
    confirmBtn = kit.createButton({
      label: submitting ? "删除中…" : "确认删除",
      variant: "danger",
      size: "sm",
      disabled: submitting,
      loading: submitting,
      onClick: async () => {
        if (submitting || closed) return;
        submitting = true;
        errorEl.style.display = "none";
        errorEl.textContent = "";
        renderButtons();
        try {
          await ctx.core.request("accounts.delete", { id: account.id, confirm: true });
          if (closed) return;
          teardown(true);
          onConfirmed?.();
        } catch (cause) {
          if (closed) return;
          submitting = false;
          errorEl.textContent = formatError(cause);
          errorEl.style.display = "flex";
          renderButtons();
        }
      },
    });
    modalDisposers.push(() => cancelBtn.dispose(), () => confirmBtn.dispose());
    footer.append(cancelBtn, confirmBtn);
  };

  renderButtons();
  content.append(footer);

  const modalOptions = {
    title: "确认删除账号",
    content,
    onClose: () => teardown(true),
  };

  releaseStyle = styles?.acquire?.(doc.documentElement) || null;
  try {
    modal = kit.createModal(modalOptions);
  } catch {
    releaseStyle?.();
    releaseStyle = styles?.acquire?.(fallbackContainer) || null;
    try {
      modal = kit.createModal({ ...modalOptions, container: fallbackContainer });
    } catch (cause) {
      teardown(true);
      throw cause;
    }
  }

  return {
    dispose() {
      teardown(false);
    },
  };
}

function mountAccountManager(ctx, element, styles, options = {}) {
  const doc = element?.ownerDocument || document;
  const kit = ctx.ui.kit;
  const isFallback = element?.dataset?.ekdpSlotFallback === "true";

  const releaseStyle = styles.acquire(element);
  const root = doc.createElement("div");
  root.className = "ekdp-acc-root";
  root.dataset.ekdpAccountsView = options.surface || "slot";
  applyThemeToElement(root, ctx);
  element.replaceChildren(root);

  const renderDisposers = [];
  const activeModals = new Set();

  let disposed = false;
  let state = null;
  let loading = true;
  let busyAction = null;
  let error = null;
  let notice = null;
  let backupWarning = null;
  let renamingId = null;
  let renameText = "";
  let preflight = null;
  let switchError = null;
  let autoQuotaFetched = false;
  let addFlowTimer = null;
  let addFlowPolling = false;
  let loadSeq = 0;

  function clearAddFlowTimer() {
    if (addFlowTimer !== null) {
      clearInterval(addFlowTimer);
      addFlowTimer = null;
    }
    addFlowPolling = false;
  }

  function syncAddFlowPolling() {
    const active = Boolean(!disposed && state?.addFlow?.active);
    if (!active) {
      clearAddFlowTimer();
      return;
    }
    if (addFlowTimer !== null) return;
    addFlowTimer = setInterval(() => {
      if (disposed || addFlowPolling || busyAction) return;
      addFlowPolling = true;
      ctx.core.request("accounts.completeAdd", {})
        .then((res) => {
          if (disposed) return;
          if (res && res.completed && res.account) {
            error = null;
            notice = `已保存账号「${res.account.label || res.account.nickname}」。`;
            clearAddFlowTimer();
            void loadAccounts(false);
          }
        })
        .catch(() => {})
        .finally(() => {
          addFlowPolling = false;
        });
    }, ADD_FLOW_POLL_MS);
  }

  function maybeAutoRefreshQuotas(nextState) {
    if (disposed || autoQuotaFetched || !nextState?.vaultUnlocked) return;
    const accounts = Array.isArray(nextState.accounts) ? nextState.accounts : [];
    const needsRefresh = accounts.some((acc) => {
      if (acc.current || acc.status === "relogin_required") return false;
      if (!acc.quota?.checkedAt) return true;
      const checkedMs = Date.parse(acc.quota.checkedAt);
      return !Number.isFinite(checkedMs) || Date.now() - checkedMs > AUTO_QUOTA_STALE_MS;
    });
    if (!needsRefresh) return;
    autoQuotaFetched = true;
    ctx.core.request("accounts.refreshQuotas", {})
      .then(() => {
        if (!disposed) void loadAccounts(false);
      })
      .catch(() => {});
  }

  async function loadAccounts(refreshQuota = false) {
    const seq = ++loadSeq;
    try {
      const next = await ctx.core.request("accounts.list", refreshQuota ? { refreshQuota: true } : {});
      if (disposed || seq !== loadSeq) return;
      state = next && typeof next === "object" ? next : { vaultUnlocked: false, signedIn: false, accounts: [], cliRunning: false };
      error = null;
      if (renamingId && !(state.accounts || []).some((item) => item.id === renamingId)) {
        renamingId = null;
        renameText = "";
      }
      if (preflight && !(state.accounts || []).some((item) => item.id === preflight.target?.id)) {
        preflight = null;
        switchError = null;
      }
      syncAddFlowPolling();
      maybeAutoRefreshQuotas(state);
    } catch (cause) {
      if (disposed || seq !== loadSeq) return;
      error = formatError(cause);
    } finally {
      if (!disposed && seq === loadSeq) {
        loading = false;
        render();
      }
    }
  }

  async function handleRefreshQuotas() {
    if (busyAction || disposed) return;
    busyAction = "refresh-quotas";
    error = null;
    render();
    try {
      await ctx.core.request("accounts.refreshQuotas", {});
      if (!disposed) {
        notice = "已刷新账号周期额度。";
        await loadAccounts(false);
      }
    } catch (cause) {
      if (!disposed) error = formatError(cause);
    } finally {
      if (!disposed) {
        busyAction = null;
        render();
      }
    }
  }

  async function handleSaveCurrent() {
    if (busyAction || disposed) return;
    busyAction = "save-current";
    error = null;
    notice = null;
    render();
    try {
      const saved = await ctx.core.request("accounts.saveCurrent", {});
      if (!disposed) {
        notice = `已保存当前账号「${saved?.label || saved?.nickname || "Kimi 账号"}」。`;
        await loadAccounts(false);
      }
    } catch (cause) {
      if (!disposed) error = formatError(cause);
    } finally {
      if (!disposed) {
        busyAction = null;
        render();
      }
    }
  }

  async function handleBeginAdd(reloginAccountId) {
    if (busyAction || disposed) return;
    busyAction = reloginAccountId ? `relogin:${reloginAccountId}` : "begin-add";
    error = null;
    notice = null;
    preflight = null;
    switchError = null;
    render();
    try {
      await ctx.core.request("accounts.beginAdd", reloginAccountId ? { reloginAccountId } : {});
      if (!disposed) await loadAccounts(false);
    } catch (cause) {
      if (!disposed) error = formatError(cause);
    } finally {
      if (!disposed) {
        busyAction = null;
        render();
      }
    }
  }

  async function handleCompleteAdd(cancel = false) {
    if (busyAction || disposed) return;
    busyAction = "complete-add";
    error = null;
    render();
    try {
      const res = await ctx.core.request("accounts.completeAdd", cancel ? { cancel: true } : {});
      if (!disposed) {
        if (res?.cancelled) {
          notice = "已取消添加账号。";
        } else if (res?.completed && res?.account) {
          notice = `已保存账号「${res.account.label || res.account.nickname}」。`;
        } else if (res?.reason) {
          notice = res.reason;
        }
        await loadAccounts(false);
      }
    } catch (cause) {
      if (!disposed) error = formatError(cause);
    } finally {
      if (!disposed) {
        busyAction = null;
        render();
      }
    }
  }

  async function handleOpenSwitch(account) {
    if (busyAction || disposed) return;
    busyAction = `preflight:${account.id}`;
    error = null;
    switchError = null;
    notice = null;
    render();
    try {
      const activeModel = readActiveOfficialModel();
      const params = activeModel ? { id: account.id, activeModel } : { id: account.id };
      const res = await ctx.core.request("accounts.switchPreflight", params);
      if (!disposed) preflight = res;
    } catch (cause) {
      if (!disposed) error = formatError(cause);
    } finally {
      if (!disposed) {
        busyAction = null;
        render();
      }
    }
  }

  async function handleConfirmSwitch(waitUntilIdle, force = false) {
    if (!preflight || busyAction || disposed) return;
    busyAction = force ? "switch:force" : waitUntilIdle ? "switch:wait" : "switch:confirm";
    switchError = null;
    render();
    try {
      const payload = { id: preflight.target.id };
      if (force) payload.force = true;
      else if (waitUntilIdle) payload.waitUntilIdle = true;
      const res = await ctx.core.request("accounts.switch", payload);
      if (disposed) return;
      preflight = null;
      if (res?.queued && res?.pendingSwitch) {
        notice = `已排队等待空闲后切号：待运行中的会话空闲后将自动切换到「${res.pendingSwitch.targetLabel}」。`;
      } else if (res?.switched && res?.account) {
        dispatchAccountSwitched();
        notice = `已切换到账号「${res.account.label || res.account.nickname}」，现有 ${res.sessionsCount ?? 0} 个会话均保持完整。`;
        backupWarning = res.backupCleanupWarning || null;
      }
      await loadAccounts(false);
    } catch (cause) {
      if (!disposed) switchError = formatError(cause);
    } finally {
      if (!disposed) {
        busyAction = null;
        render();
      }
    }
  }

  async function handleForceSwitchPending(targetId) {
    if (busyAction || disposed) return;
    busyAction = "force-pending";
    error = null;
    notice = null;
    render();
    try {
      const res = await ctx.core.request("accounts.switch", { id: targetId, force: true });
      if (disposed) return;
      if (res?.switched && res?.account) {
        dispatchAccountSwitched();
        notice = `已立即切换到账号「${res.account.label || res.account.nickname}」，现有 ${res.sessionsCount ?? 0} 个会话均保持完整。`;
        backupWarning = res.backupCleanupWarning || null;
      }
      await loadAccounts(false);
    } catch (cause) {
      if (!disposed) error = formatError(cause);
    } finally {
      if (!disposed) {
        busyAction = null;
        render();
      }
    }
  }

  async function handleCancelPending() {
    if (busyAction || disposed) return;
    busyAction = "cancel-pending";
    error = null;
    render();
    try {
      await ctx.core.request("accounts.cancelPending", {});
      if (!disposed) {
        notice = "已取消排队切号。";
        await loadAccounts(false);
      }
    } catch (cause) {
      if (!disposed) error = formatError(cause);
    } finally {
      if (!disposed) {
        busyAction = null;
        render();
      }
    }
  }

  async function handleRenameSubmit(id) {
    const trimmed = renameText.trim();
    if (!trimmed || busyAction || disposed) return;
    if (trimmed.length > MAX_LABEL_LENGTH) {
      error = `账号名称不能超过 ${MAX_LABEL_LENGTH} 个字符。`;
      render();
      return;
    }
    busyAction = `rename:${id}`;
    error = null;
    render();
    try {
      await ctx.core.request("accounts.rename", { id, label: trimmed });
      if (!disposed) {
        renamingId = null;
        renameText = "";
        notice = "已更新账号名称。";
        await loadAccounts(false);
      }
    } catch (cause) {
      if (!disposed) error = formatError(cause);
    } finally {
      if (!disposed) {
        busyAction = null;
        render();
      }
    }
  }

  function handleOpenDelete(account) {
    if (busyAction || disposed) return;
    let handle = null;
    try {
      handle = openDeleteConfirmModal(ctx, styles, root, account, {
        onClosed: () => {
          if (handle) activeModals.delete(handle);
        },
        onConfirmed: () => {
          if (handle) activeModals.delete(handle);
          if (disposed) return;
          if (preflight?.target?.id === account.id) {
            preflight = null;
            switchError = null;
          }
          notice = `已从已保存列表中删除账号「${account.label || account.nickname}」。`;
          void loadAccounts(false);
        },
      });
      if (handle) activeModals.add(handle);
    } catch (cause) {
      error = formatError(cause);
      render();
    }
  }

  function track(el) {
    if (el && typeof el.dispose === "function") {
      renderDisposers.push(() => el.dispose());
    }
    return el;
  }

  function render() {
    if (disposed) return;
    flushDisposers(renderDisposers);
    applyThemeToElement(root, ctx);
    root.replaceChildren();

    const accounts = Array.isArray(state?.accounts) ? state.accounts : [];
    const vaultUnlocked = state?.vaultUnlocked === true;
    const currentAlreadySaved = Boolean(state?.currentAccountId);

    // Header
    const header = doc.createElement("div");
    header.className = "ekdp-acc-header";
    const titleGroup = doc.createElement("div");
    titleGroup.className = "ekdp-acc-header-title";
    const heading = doc.createElement("h3");
    heading.className = "ekdp-acc-heading";
    heading.textContent = "多账号管理";
    titleGroup.append(heading);

    if (!loading && state) {
      titleGroup.append(
        track(kit.createBadge({
          label: `${accounts.length} 个已保存`,
          tone: accounts.length > 0 ? "info" : "neutral",
        })),
      );
      if (vaultUnlocked) {
        titleGroup.append(
          track(kit.createBadge({
            label: state.vaultOsKeychain ? keychainLabel(state.vaultOsKeychainBackend) : "凭据库已解锁",
            tone: "success",
          })),
        );
      } else {
        titleGroup.append(
          track(kit.createBadge({
            label: "凭据库未解锁",
            tone: "warning",
          })),
        );
      }
    }

    const headerActions = doc.createElement("div");
    headerActions.className = "ekdp-acc-header-actions";
    if (vaultUnlocked && accounts.length > 0) {
      headerActions.append(
        track(kit.createButton({
          label: busyAction === "refresh-quotas" ? "刷新中…" : "刷新额度",
          variant: "secondary",
          size: "sm",
          disabled: busyAction !== null,
          loading: busyAction === "refresh-quotas",
          onClick: () => void handleRefreshQuotas(),
        })),
      );
    }
    if (typeof options.onOpenQuickSwitch === "function" && accounts.length > 1) {
      headerActions.append(
        track(kit.createButton({
          label: "快速切号",
          variant: "ghost",
          size: "sm",
          disabled: busyAction !== null,
          onClick: () => options.onOpenQuickSwitch(),
        })),
      );
    }

    header.append(titleGroup, headerActions);
    root.append(header);

    if (isFallback) {
      const fb = doc.createElement("p");
      fb.className = "ekdp-acc-alert ekdp-acc-alert--info";
      fb.setAttribute("role", "status");
      fb.textContent = "未命中官方「账户」分区原生挂载点，当前已在降级容器内展示多账号管理面板。";
      root.append(fb);
    }

    if (error) {
      const errBox = doc.createElement("div");
      errBox.className = "ekdp-acc-alert ekdp-acc-alert--danger";
      errBox.setAttribute("role", "alert");
      const errText = doc.createElement("span");
      errText.textContent = error;
      errBox.append(errText);
      if (!state) {
        errBox.append(
          track(kit.createButton({
            label: "重试",
            variant: "secondary",
            size: "sm",
            onClick: () => {
              loading = true;
              render();
              void loadAccounts(false);
            },
          })),
        );
      }
      root.append(errBox);
    }

    if (notice) {
      const okBox = doc.createElement("p");
      okBox.className = "ekdp-acc-alert ekdp-acc-alert--success";
      okBox.setAttribute("role", "status");
      okBox.textContent = notice;
      root.append(okBox);
    }

    if (backupWarning) {
      const warnBox = doc.createElement("p");
      warnBox.className = "ekdp-acc-alert ekdp-acc-alert--warning";
      warnBox.setAttribute("role", "status");
      warnBox.textContent = backupWarning;
      root.append(warnBox);
    }

    if (state && !vaultUnlocked) {
      root.append(createVaultLockedNotice(doc, kit, ctx, track));
    }

    // Pending Switch Banner
    if (state?.pendingSwitch) {
      const pending = state.pendingSwitch;
      const busyCount = Array.isArray(pending.busySessionIds) && pending.busySessionIds.length > 0
        ? pending.busySessionIds.length
        : 1;
      const banner = doc.createElement("div");
      banner.className = "ekdp-acc-banner ekdp-acc-banner--pending";
      banner.setAttribute("role", "status");
      banner.dataset.ekdpAccPending = "true";

      const copy = doc.createElement("div");
      copy.className = "ekdp-acc-banner-copy";
      const titleLine = doc.createElement("div");
      titleLine.className = "ekdp-acc-banner-title";
      titleLine.textContent = `排队切号中：目标「${pending.targetLabel || pending.targetId}」`;
      titleLine.append(track(kit.createBadge({ label: `等待 ${busyCount} 个会话`, tone: "warning" })));
      const desc = doc.createElement("div");
      desc.className = "ekdp-acc-banner-desc";
      desc.textContent = "待运行中的会话与审批全部空闲后，核心将自动执行原子切号。";
      copy.append(titleLine, desc);

      const bannerActions = doc.createElement("div");
      bannerActions.className = "ekdp-acc-banner-actions";
      bannerActions.append(
        track(kit.createButton({
          label: busyAction === "force-pending" ? "切换中…" : "立即切换",
          variant: "primary",
          size: "sm",
          disabled: busyAction !== null,
          loading: busyAction === "force-pending",
          onClick: () => void handleForceSwitchPending(pending.targetId),
        })),
        track(kit.createButton({
          label: busyAction === "cancel-pending" ? "取消中…" : "取消排队",
          variant: "secondary",
          size: "sm",
          disabled: busyAction !== null,
          loading: busyAction === "cancel-pending",
          onClick: () => void handleCancelPending(),
        })),
      );

      banner.append(copy, bannerActions);
      root.append(banner);
    }

    // Guided Add / Relogin Flow Banner
    if (state?.addFlow?.active) {
      const flow = state.addFlow;
      const banner = doc.createElement("div");
      banner.className = "ekdp-acc-banner";
      banner.setAttribute("role", "status");
      banner.dataset.ekdpAccAddflow = "true";

      const copy = doc.createElement("div");
      copy.className = "ekdp-acc-banner-copy";
      const titleLine = doc.createElement("div");
      titleLine.className = "ekdp-acc-banner-title";
      titleLine.textContent = flow.mode === "relogin" ? "正在重新登录账号" : "正在添加另一个账号";
      titleLine.append(track(kit.createBadge({ label: "自动检测中", tone: "info" })));
      const desc = doc.createElement("div");
      desc.className = "ekdp-acc-banner-desc";
      desc.textContent = "当前账号已先加密备份。请在官方账户区退出并登录目标账号，登录完成后会自动检测并保存。";
      copy.append(titleLine, desc);

      const bannerActions = doc.createElement("div");
      bannerActions.className = "ekdp-acc-banner-actions";
      bannerActions.append(
        track(kit.createButton({
          label: busyAction === "complete-add" ? "检测中…" : "检测并保存",
          variant: "primary",
          size: "sm",
          disabled: busyAction !== null,
          loading: busyAction === "complete-add",
          onClick: () => void handleCompleteAdd(false),
        })),
        track(kit.createButton({
          label: "取消",
          variant: "secondary",
          size: "sm",
          disabled: busyAction !== null,
          onClick: () => void handleCompleteAdd(true),
        })),
      );

      banner.append(copy, bannerActions);
      root.append(banner);
    }

    // Account List / Loading / Empty State
    if (loading) {
      root.append(track(kit.createLoadingState({ label: "正在读取已保存账号…" })));
    } else if (accounts.length === 0) {
      const emptyDesc = state?.signedIn
        ? `当前已登录「${state.currentProfile?.nickname || "Kimi Code 账号"}」，点击下方「保存当前账号」即可加入切换列表。`
        : "请先在官方账户区登录 Kimi Code 订阅账号，再点击「保存当前账号」。";
      root.append(
        track(kit.createEmptyState({
          title: "暂未保存账号",
          description: emptyDesc,
          action: state?.signedIn
            ? {
              label: busyAction === "save-current" ? "保存中…" : "保存当前账号",
              variant: "primary",
              size: "sm",
              disabled: !vaultUnlocked || busyAction !== null,
              loading: busyAction === "save-current",
              onClick: () => void handleSaveCurrent(),
            }
            : undefined,
        })),
      );
    } else {
      let focusRenameInput = null;
      const listEl = track(kit.createList({
        items: accounts,
        emptyText: "暂未保存账号",
        renderItem: (account) => {
          const needsRelogin = account.status === "relogin_required";
          const isRenaming = renamingId === account.id;
          const row = doc.createElement("div");
          row.className = `ekdp-acc-row${account.current ? " is-current" : ""}`;
          row.dataset.ekdpAccId = account.id;
          row.dataset.ekdpAccCurrent = account.current ? "true" : "false";

          const main = doc.createElement("div");
          main.className = "ekdp-acc-main";
          main.append(createAvatarEl(doc, account.label || account.nickname, account.avatar));

          const info = doc.createElement("div");
          info.className = "ekdp-acc-info";

          if (isRenaming) {
            const form = doc.createElement("form");
            form.className = "ekdp-acc-inline-form";
            const onFormSubmit = (event) => {
              event.preventDefault();
              void handleRenameSubmit(account.id);
            };
            form.addEventListener("submit", onFormSubmit);
            renderDisposers.push(() => form.removeEventListener("submit", onFormSubmit));
            const input = track(kit.createInput({
              value: renameText,
              placeholder: "输入账号名称（最多 80 字）",
              ariaLabel: "重命名账号",
              disabled: busyAction !== null,
              onInput: (val) => {
                renameText = val;
              },
            }));
            input.maxLength = MAX_LABEL_LENGTH;
            const onRenameKeyDown = (event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                renamingId = null;
                renameText = "";
                render();
              }
            };
            input.addEventListener("keydown", onRenameKeyDown);
            renderDisposers.push(() => input.removeEventListener("keydown", onRenameKeyDown));
            focusRenameInput = input;

            const saveBtn = track(kit.createButton({
              label: busyAction === `rename:${account.id}` ? "保存中…" : "保存",
              variant: "primary",
              size: "sm",
              type: "submit",
              disabled: busyAction !== null,
              loading: busyAction === `rename:${account.id}`,
            }));
            const cancelBtn = track(kit.createButton({
              label: "取消",
              variant: "secondary",
              size: "sm",
              disabled: busyAction !== null,
              onClick: () => {
                renamingId = null;
                renameText = "";
                render();
              },
            }));
            form.append(input, saveBtn, cancelBtn);
            info.append(form);
          } else {
            const titleLine = doc.createElement("div");
            titleLine.className = "ekdp-acc-title-line";
            const nameEl = doc.createElement("span");
            nameEl.className = "ekdp-acc-name";
            nameEl.title = account.label || account.nickname || account.userId;
            nameEl.textContent = account.label || account.nickname || account.userId;
            titleLine.append(nameEl);

            if (account.plan) {
              titleLine.append(track(kit.createBadge({ label: account.plan, tone: "neutral" })));
            }
            if (account.current) {
              titleLine.append(track(kit.createBadge({ label: "✓ 当前", tone: "success" })));
            }
            if (needsRelogin) {
              titleLine.append(track(kit.createBadge({ label: "需重新登录", tone: "warning" })));
            }
            info.append(titleLine, createQuotaNode(doc, account));
          }

          main.append(info);
          row.append(main);

          if (!isRenaming) {
            const actions = doc.createElement("div");
            actions.className = "ekdp-acc-row-actions";
            if (!account.current) {
              if (needsRelogin) {
                actions.append(
                  track(kit.createButton({
                    label: busyAction === `relogin:${account.id}` ? "准备中…" : "重新登录",
                    variant: "primary",
                    size: "sm",
                    disabled: !vaultUnlocked || busyAction !== null,
                    loading: busyAction === `relogin:${account.id}`,
                    onClick: () => void handleBeginAdd(account.id),
                  })),
                );
              } else {
                actions.append(
                  track(kit.createButton({
                    label: busyAction === `preflight:${account.id}` ? "检查中…" : "切换",
                    variant: "primary",
                    size: "sm",
                    disabled: !vaultUnlocked || busyAction !== null,
                    loading: busyAction === `preflight:${account.id}`,
                    onClick: () => void handleOpenSwitch(account),
                  })),
                );
              }
            }
            actions.append(
              track(kit.createButton({
                label: "重命名",
                variant: "ghost",
                size: "sm",
                disabled: busyAction !== null,
                onClick: () => {
                  renamingId = account.id;
                  renameText = account.label || account.nickname || "";
                  render();
                },
              })),
              track(kit.createButton({
                label: "删除",
                variant: "ghost",
                size: "sm",
                disabled: !vaultUnlocked || busyAction !== null,
                onClick: () => handleOpenDelete(account),
              })),
            );
            row.append(actions);
          }

          return row;
        },
      }));
      root.append(listEl);

      if (focusRenameInput) {
        try {
          focusRenameInput.focus();
          const len = focusRenameInput.value.length;
          focusRenameInput.setSelectionRange?.(len, len);
        } catch {
          // ignore focus errors
        }
      }
    }

    // Inline Switch Preflight Confirmation Card
    if (preflight) {
      const switchBusyKind = busyAction === "switch:force"
        ? "force"
        : busyAction === "switch:wait"
          ? "wait"
          : busyAction === "switch:confirm"
            ? "confirm"
            : null;
      const bodyEl = buildPreflightBody(doc, ctx, preflight, {
        disposers: renderDisposers,
        busyKind: switchBusyKind,
        error: switchError,
        showBack: false,
        onConfirm: () => void handleConfirmSwitch(false, false),
        onForceConfirm: () => void handleConfirmSwitch(false, true),
        onWaitUntilIdle: () => void handleConfirmSwitch(true, false),
        onRelogin: () => void handleBeginAdd(preflight.target.id),
        onCancel: () => {
          preflight = null;
          switchError = null;
          render();
        },
      });
      root.append(
        track(kit.createCard({
          title: "安全切号预检",
          description: "切号前已完成跨会话忙碌状态与凭据有效性检查。",
          body: bodyEl,
        })),
      );
    }

    // Bottom Toolbar
    const toolbar = doc.createElement("div");
    toolbar.className = "ekdp-acc-toolbar";
    if (state?.signedIn) {
      toolbar.append(
        track(kit.createButton({
          label: busyAction === "save-current"
            ? "保存中…"
            : currentAlreadySaved
              ? "更新当前账号"
              : "保存当前账号",
          variant: "secondary",
          size: "sm",
          disabled: !vaultUnlocked || busyAction !== null,
          loading: busyAction === "save-current",
          onClick: () => void handleSaveCurrent(),
        })),
      );
    }
    toolbar.append(
      track(kit.createButton({
        label: busyAction === "begin-add" ? "准备中…" : "添加账号",
        variant: "secondary",
        size: "sm",
        disabled: !vaultUnlocked || busyAction !== null,
        loading: busyAction === "begin-add",
        onClick: () => void handleBeginAdd(),
      })),
    );
    if (state?.cliRunning) {
      const cliNote = doc.createElement("span");
      cliNote.className = "ekdp-acc-note";
      cliNote.textContent = "检测到本机正在运行 kimi 命令行，切换账号会同步生效。";
      toolbar.append(cliNote);
    }
    root.append(toolbar);
  }

  let eventHandle = null;
  try {
    eventHandle = ctx.events.on("accounts", (payload) => {
      if (disposed) return;
      const evt = payload && typeof payload === "object" ? payload : null;
      if (evt?.type === "account.switched" && evt.refreshAuth) {
        dispatchAccountSwitched(evt);
        error = null;
        notice = "已完成账号切换。";
        backupWarning = evt.backupCleanupWarning || null;
      } else if (evt?.type === "account.switch_failed" && evt.error) {
        error = String(evt.error);
      } else if (evt?.type === "account.switch_cancelled") {
        notice = "已取消排队切号。";
      }
      void loadAccounts(false);
    });
  } catch {
    // ignore if accounts event subscription unavailable
  }

  render();
  void loadAccounts(false);

  return function disposeManager() {
    if (disposed) return;
    disposed = true;
    clearAddFlowTimer();
    eventHandle?.dispose?.();
    eventHandle = null;
    for (const handle of [...activeModals]) {
      try {
        handle.dispose();
      } catch {
        // ignore
      }
    }
    activeModals.clear();
    flushDisposers(renderDisposers);
    root.remove?.();
    releaseStyle();
  };
}

function createQuickSwitchController(ctx, styles) {
  let activeClose = null;

  function closeCurrent() {
    const close = activeClose;
    activeClose = null;
    if (typeof close === "function") close();
  }

  function open(args) {
    closeCurrent();
    const targetId = typeof args === "string"
      ? args.trim()
      : args && typeof args === "object"
        ? (typeof args.targetId === "string" ? args.targetId.trim() : typeof args.id === "string" ? args.id.trim() : "")
        : "";

    let disposed = false;
    let floatingHandle = null;
    let modal = null;
    let releaseStyle = null;
    let eventHandle = null;
    const bodyDisposers = [];

    let viewMode = targetId ? "preflight" : "picker";
    let loading = true;
    let state = null;
    let preflight = null;
    let busyKind = null;
    let error = null;
    let notice = null;
    let backupWarning = null;
    let openedDirectly = Boolean(targetId);

    const finishClose = () => {
      if (disposed) return;
      disposed = true;
      if (activeClose === finishClose) activeClose = null;
      eventHandle?.dispose?.();
      eventHandle = null;
      flushDisposers(bodyDisposers);
      const currentModal = modal;
      modal = null;
      currentModal?.dispose?.();
      const currentFloating = floatingHandle;
      floatingHandle = null;
      currentFloating?.dispose?.();
      const currentRelease = releaseStyle;
      releaseStyle = null;
      currentRelease?.();
    };
    activeClose = finishClose;

    const mountContent = (containerEl) => {
      const doc = containerEl?.ownerDocument || document;
      const kit = ctx.ui.kit;
      if (containerEl) {
        containerEl.classList?.add("ekdp-acc-floating-host");
        releaseStyle = styles.acquire(containerEl);
      } else {
        releaseStyle = styles.acquire(doc.documentElement);
      }

      const contentRoot = doc.createElement("div");
      contentRoot.className = "ekdp-acc-root ekdp-acc-modal-content";
      contentRoot.dataset.ekdpAccQuickSwitch = "true";
      applyThemeToElement(contentRoot, ctx);

      const track = (el) => {
        if (el && typeof el.dispose === "function") bodyDisposers.push(() => el.dispose());
        return el;
      };

      async function loadPicker() {
        loading = true;
        error = null;
        renderBody();
        try {
          const next = await ctx.core.request("accounts.list", {});
          if (disposed) return;
          state = next && typeof next === "object" ? next : { vaultUnlocked: false, signedIn: false, accounts: [], cliRunning: false };
        } catch (cause) {
          if (!disposed) error = formatError(cause);
        } finally {
          if (!disposed) {
            loading = false;
            renderBody();
          }
        }
      }

      async function loadPreflight(id) {
        viewMode = "preflight";
        loading = true;
        preflight = null;
        error = null;
        renderBody();
        try {
          const activeModel = readActiveOfficialModel();
          const params = activeModel ? { id, activeModel } : { id };
          const res = await ctx.core.request("accounts.switchPreflight", params);
          if (disposed) return;
          preflight = res;
        } catch (cause) {
          if (!disposed) error = formatError(cause);
        } finally {
          if (!disposed) {
            loading = false;
            renderBody();
          }
        }
      }

      async function runSwitch(targetAccountId, waitUntilIdle, force = false) {
        if (busyKind || disposed) return;
        busyKind = force ? "force" : waitUntilIdle ? "wait" : "confirm";
        error = null;
        renderBody();
        try {
          const payload = { id: targetAccountId };
          if (force) payload.force = true;
          else if (waitUntilIdle) payload.waitUntilIdle = true;
          const res = await ctx.core.request("accounts.switch", payload);
          if (disposed) return;
          if (res?.switched) {
            dispatchAccountSwitched();
            if (res.backupCleanupWarning) {
              backupWarning = res.backupCleanupWarning;
              viewMode = "result";
              busyKind = null;
              renderBody();
              return;
            }
            finishClose();
            return;
          }
          if (res?.queued && res?.pendingSwitch) {
            notice = `已加入切号队列：待空闲后自动切换到「${res.pendingSwitch.targetLabel}」。`;
            if (openedDirectly) {
              finishClose();
              return;
            }
            viewMode = "picker";
            preflight = null;
            busyKind = null;
            await loadPicker();
            return;
          }
          finishClose();
        } catch (cause) {
          if (!disposed) {
            error = formatError(cause);
            busyKind = null;
            renderBody();
          }
        }
      }

      async function runCancelPending() {
        if (busyKind || disposed) return;
        busyKind = "cancel-pending";
        error = null;
        renderBody();
        try {
          await ctx.core.request("accounts.cancelPending", {});
          if (!disposed) {
            notice = "已取消排队切号。";
            busyKind = null;
            await loadPicker();
          }
        } catch (cause) {
          if (!disposed) {
            error = formatError(cause);
            busyKind = null;
            renderBody();
          }
        }
      }

      async function runRefreshQuotas() {
        if (busyKind || disposed) return;
        busyKind = "refresh";
        error = null;
        renderBody();
        try {
          await ctx.core.request("accounts.refreshQuotas", {});
          if (!disposed) {
            notice = "已刷新账号周期额度。";
            busyKind = null;
            await loadPicker();
          }
        } catch (cause) {
          if (!disposed) {
            error = formatError(cause);
            busyKind = null;
            renderBody();
          }
        }
      }

      async function runSaveCurrent() {
        if (busyKind || disposed) return;
        busyKind = "save";
        error = null;
        renderBody();
        try {
          const saved = await ctx.core.request("accounts.saveCurrent", {});
          if (!disposed) {
            notice = `已保存当前账号「${saved?.label || saved?.nickname || "Kimi 账号"}」。`;
            busyKind = null;
            await loadPicker();
          }
        } catch (cause) {
          if (!disposed) {
            error = formatError(cause);
            busyKind = null;
            renderBody();
          }
        }
      }

      async function runRelogin(accountId) {
        if (busyKind || disposed) return;
        busyKind = "relogin";
        error = null;
        renderBody();
        try {
          await ctx.core.request("accounts.beginAdd", { reloginAccountId: accountId });
          if (typeof ctx.ui.openSettings === "function") {
            await ctx.ui.openSettings("account").catch(() => {});
          }
          finishClose();
        } catch (cause) {
          if (!disposed) {
            error = formatError(cause);
            busyKind = null;
            renderBody();
          }
        }
      }

      function renderBody() {
        if (disposed) return;
        flushDisposers(bodyDisposers);
        applyThemeToElement(contentRoot, ctx);
        contentRoot.replaceChildren();

        if (viewMode === "result" && backupWarning) {
          const ok = doc.createElement("p");
          ok.className = "ekdp-acc-alert ekdp-acc-alert--success";
          ok.setAttribute("role", "status");
          ok.textContent = "账号切换已完成。";
          const warn = doc.createElement("p");
          warn.className = "ekdp-acc-alert ekdp-acc-alert--warning";
          warn.setAttribute("role", "status");
          warn.textContent = backupWarning;
          const foot = doc.createElement("div");
          foot.className = "ekdp-acc-footer-actions";
          foot.append(
            track(kit.createButton({
              label: "关闭",
              variant: "primary",
              size: "sm",
              onClick: () => finishClose(),
            })),
          );
          contentRoot.append(ok, warn, foot);
          return;
        }

        if (loading) {
          contentRoot.append(
            track(kit.createLoadingState({
              label: viewMode === "preflight" ? "正在检查会话忙碌状态与目标账号…" : "正在读取已保存账号…",
            })),
          );
          return;
        }

        if (viewMode === "preflight") {
          if (preflight) {
            contentRoot.append(
              buildPreflightBody(doc, ctx, preflight, {
                disposers: bodyDisposers,
                busyKind,
                error,
                showBack: !openedDirectly,
                onBack: () => {
                  viewMode = "picker";
                  preflight = null;
                  error = null;
                  void loadPicker();
                },
                onConfirm: () => void runSwitch(preflight.target.id, false, false),
                onForceConfirm: () => void runSwitch(preflight.target.id, false, true),
                onWaitUntilIdle: () => void runSwitch(preflight.target.id, true, false),
                onRelogin: () => void runRelogin(preflight.target.id),
                onCancel: () => finishClose(),
              }),
            );
            return;
          }

          const errEl = doc.createElement("p");
          errEl.className = "ekdp-acc-alert ekdp-acc-alert--danger";
          errEl.setAttribute("role", "alert");
          errEl.textContent = error || "无法读取目标账号预检信息。";
          const foot = doc.createElement("div");
          foot.className = "ekdp-acc-footer-actions";
          if (!openedDirectly) {
            foot.append(
              track(kit.createButton({
                label: "返回列表",
                variant: "secondary",
                size: "sm",
                onClick: () => {
                  viewMode = "picker";
                  void loadPicker();
                },
              })),
            );
          }
          foot.append(
            track(kit.createButton({
              label: "关闭",
              variant: "primary",
              size: "sm",
              onClick: () => finishClose(),
            })),
          );
          contentRoot.append(errEl, foot);
          return;
        }

        // Picker view
        if (error) {
          const errEl = doc.createElement("p");
          errEl.className = "ekdp-acc-alert ekdp-acc-alert--danger";
          errEl.setAttribute("role", "alert");
          errEl.textContent = error;
          contentRoot.append(errEl);
        }
        if (notice) {
          const okEl = doc.createElement("p");
          okEl.className = "ekdp-acc-alert ekdp-acc-alert--success";
          okEl.setAttribute("role", "status");
          okEl.textContent = notice;
          contentRoot.append(okEl);
        }

        const vaultUnlocked = state?.vaultUnlocked === true;
        const accounts = Array.isArray(state?.accounts) ? state.accounts : [];

        if (state && !vaultUnlocked) {
          contentRoot.append(createVaultLockedNotice(doc, kit, ctx, track, {
            compact: true,
            onAfterNavigate: () => finishClose(),
          }));
        }

        if (state?.pendingSwitch) {
          const pending = state.pendingSwitch;
          const busyCount = Array.isArray(pending.busySessionIds) && pending.busySessionIds.length > 0
            ? pending.busySessionIds.length
            : 1;
          const banner = doc.createElement("div");
          banner.className = "ekdp-acc-banner ekdp-acc-banner--pending";
          banner.setAttribute("role", "status");
          const copy = doc.createElement("div");
          copy.className = "ekdp-acc-banner-copy";
          const title = doc.createElement("div");
          title.className = "ekdp-acc-banner-title";
          title.textContent = `排队切号：「${pending.targetLabel || pending.targetId}」`;
          const desc = doc.createElement("div");
          desc.className = "ekdp-acc-banner-desc";
          desc.textContent = `等待 ${busyCount} 个忙碌会话空闲后自动切换。`;
          copy.append(title, desc);
          const acts = doc.createElement("div");
          acts.className = "ekdp-acc-banner-actions";
          acts.append(
            track(kit.createButton({
              label: busyKind === "force" ? "切换中…" : "立即切换",
              variant: "primary",
              size: "sm",
              disabled: Boolean(busyKind),
              loading: busyKind === "force",
              onClick: () => void runSwitch(pending.targetId, false, true),
            })),
            track(kit.createButton({
              label: busyKind === "cancel-pending" ? "取消中…" : "取消排队",
              variant: "secondary",
              size: "sm",
              disabled: Boolean(busyKind),
              loading: busyKind === "cancel-pending",
              onClick: () => void runCancelPending(),
            })),
          );
          banner.append(copy, acts);
          contentRoot.append(banner);
        }

        if (accounts.length === 0) {
          contentRoot.append(
            track(kit.createEmptyState({
              title: "暂未保存可切换账号",
              description: state?.signedIn
                ? `当前已登录「${state.currentProfile?.nickname || "Kimi 账号"}」，先保存当前账号即可开始管理多个账号。`
                : "请先在官方「账户」设置页登录并保存账号。",
              action: state?.signedIn && vaultUnlocked
                ? {
                  label: busyKind === "save" ? "保存中…" : "保存当前账号",
                  variant: "primary",
                  size: "sm",
                  disabled: Boolean(busyKind),
                  loading: busyKind === "save",
                  onClick: () => void runSaveCurrent(),
                }
                : undefined,
            })),
          );
        } else {
          const listWrap = doc.createElement("div");
          listWrap.className = "ekdp-acc-modal-list-wrap";
          listWrap.append(
            track(kit.createList({
              items: accounts,
              emptyText: "暂未保存账号",
              renderItem: (account) => {
                const needsRelogin = account.status === "relogin_required";
                const row = doc.createElement("div");
                row.className = `ekdp-acc-row${account.current ? " is-current" : ""}`;
                const main = doc.createElement("div");
                main.className = "ekdp-acc-main";
                main.append(createAvatarEl(doc, account.label || account.nickname, account.avatar));
                const info = doc.createElement("div");
                info.className = "ekdp-acc-info";
                const titleLine = doc.createElement("div");
                titleLine.className = "ekdp-acc-title-line";
                const nameEl = doc.createElement("span");
                nameEl.className = "ekdp-acc-name";
                nameEl.textContent = account.label || account.nickname || account.userId;
                titleLine.append(nameEl);
                if (account.plan) {
                  titleLine.append(track(kit.createBadge({ label: account.plan, tone: "neutral" })));
                }
                if (account.current) {
                  titleLine.append(track(kit.createBadge({ label: "✓ 当前", tone: "success" })));
                }
                if (needsRelogin) {
                  titleLine.append(track(kit.createBadge({ label: "需重登", tone: "warning" })));
                }
                info.append(titleLine, createQuotaNode(doc, account));
                main.append(info);
                row.append(main);

                const actions = doc.createElement("div");
                actions.className = "ekdp-acc-row-actions";
                if (account.current) {
                  actions.append(
                    track(kit.createButton({
                      label: "当前账号",
                      variant: "ghost",
                      size: "sm",
                      disabled: true,
                    })),
                  );
                } else if (needsRelogin) {
                  actions.append(
                    track(kit.createButton({
                      label: "重新登录",
                      variant: "secondary",
                      size: "sm",
                      disabled: !vaultUnlocked || Boolean(busyKind),
                      onClick: () => void runRelogin(account.id),
                    })),
                  );
                } else {
                  actions.append(
                    track(kit.createButton({
                      label: "切换",
                      variant: "primary",
                      size: "sm",
                      disabled: !vaultUnlocked || Boolean(busyKind),
                      onClick: () => void loadPreflight(account.id),
                    })),
                  );
                }
                row.append(actions);
                return row;
              },
            })),
          );
          contentRoot.append(listWrap);
        }

        const foot = doc.createElement("div");
        foot.className = "ekdp-acc-footer-actions";
        if (vaultUnlocked && accounts.length > 0) {
          foot.append(
            track(kit.createButton({
              label: busyKind === "refresh" ? "刷新中…" : "刷新额度",
              variant: "ghost",
              size: "sm",
              disabled: Boolean(busyKind),
              loading: busyKind === "refresh",
              onClick: () => void runRefreshQuotas(),
            })),
          );
        }
        if (typeof ctx.ui.openSettings === "function") {
          foot.append(
            track(kit.createButton({
              label: "管理全部账号",
              variant: "secondary",
              size: "sm",
              disabled: Boolean(busyKind),
              onClick: async () => {
                await ctx.ui.openSettings("account").catch(() => {});
                finishClose();
              },
            })),
          );
        }
        foot.append(
          track(kit.createButton({
            label: "关闭",
            variant: "secondary",
            size: "sm",
            disabled: Boolean(busyKind),
            onClick: () => finishClose(),
          })),
        );
        contentRoot.append(foot);
      }

      try {
        eventHandle = ctx.events.on("accounts", (payload) => {
          if (disposed) return;
          const evt = payload && typeof payload === "object" ? payload : null;
          if (evt?.type === "account.switched" && evt.refreshAuth) {
            dispatchAccountSwitched(evt);
            if (evt.backupCleanupWarning) {
              backupWarning = evt.backupCleanupWarning;
              viewMode = "result";
              busyKind = null;
              renderBody();
              return;
            }
          } else if (evt?.type === "account.switch_failed" && evt.error) {
            error = String(evt.error);
          }
          if (viewMode === "picker") {
            void loadPicker();
          }
        });
      } catch {
        // ignore if event subscription fails
      }

      modal = kit.createModal({
        title: "快速切换账号",
        content: contentRoot,
        ...(containerEl ? { container: containerEl } : {}),
        onClose: () => finishClose(),
      });

      if (targetId) {
        void loadPreflight(targetId);
      } else {
        void loadPicker();
      }
    };

    let renderedInFloating = false;
    try {
      floatingHandle = ctx.ui.mount("floating", (floatingEl) => {
        renderedInFloating = true;
        mountContent(floatingEl);
        return () => {
          if (!disposed) {
            disposed = true;
            if (activeClose === finishClose) activeClose = null;
            eventHandle?.dispose?.();
            eventHandle = null;
            flushDisposers(bodyDisposers);
            const currentModal = modal;
            modal = null;
            currentModal?.dispose?.();
            const currentRelease = releaseStyle;
            releaseStyle = null;
            currentRelease?.();
          }
        };
      });
      if (disposed && floatingHandle) {
        const currentFloating = floatingHandle;
        floatingHandle = null;
        currentFloating.dispose?.();
      }
    } catch {
      renderedInFloating = false;
    }

    if (!renderedInFloating && !disposed) {
      try {
        mountContent(null);
      } catch (cause) {
        finishClose();
        ctx.log?.("error", `打开快速切号弹窗失败：${formatError(cause)}`);
      }
    }
  }

  return {
    open,
    dispose: closeCurrent,
  };
}

function mountAccountMenu(ctx, container, styles, quickSwitch, cache) {
  const doc = container?.ownerDocument || document;
  const releaseStyle = styles.acquire(container);
  let disposed = false;
  let inFlight = false;
  let pendingRefresh = false;
  let eventHandle = null;
  let renderedDigest = "";

  function clearMenu() {
    renderedDigest = "";
    if (typeof container.replaceChildren === "function") {
      container.replaceChildren();
    } else if (Array.isArray(container.children)) {
      for (const child of [...container.children]) {
        child.remove?.();
      }
    }
  }

  function renderAccounts(list) {
    if (disposed) return;
    const accounts = Array.isArray(list) ? list : [];
    if (accounts.length === 0) {
      clearMenu();
      return;
    }
    const digest = JSON.stringify(
      accounts.map((acc) => [
        acc?.id || "",
        acc?.label || "",
        acc?.nickname || "",
        acc?.userId || "",
        Boolean(acc?.current),
        acc?.status || "",
        acc?.avatar || "",
        acc?.plan || "",
      ]),
    );
    if (digest === renderedDigest && container.querySelector?.("[data-ekdp-account-menu]")) {
      return;
    }
    clearMenu();
    renderedDigest = digest;

    const group = doc.createElement("div");
    group.className = "ekdp-acc-menu-group";
    group.dataset.ekdpAccountMenu = "true";
    applyThemeToElement(group, ctx);

    const sep = doc.createElement("div");
    sep.className = "ui-menu-sep ekdp-acc-menu-sep";
    sep.setAttribute("role", "separator");
    group.append(sep);

    const title = doc.createElement("div");
    title.className = "ekdp-acc-menu-title";
    title.textContent = "切换账号";
    group.append(title);

    for (const acc of accounts) {
      if (!acc || typeof acc !== "object") continue;
      const displayName = acc.label || acc.nickname || acc.userId || "";
      const initial = ((displayName || "K").trim()[0] || "K").toUpperCase();
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "ui-menu-item ekdp-acc-menu-item";
      if (acc.id) btn.dataset.ekdpAccountQuickId = String(acc.id);

      const makeFallback = () => {
        const span = doc.createElement("span");
        span.className = "ekdp-acc-menu-avatar is-fallback";
        span.setAttribute("aria-hidden", "true");
        span.textContent = initial;
        return span;
      };

      if (isSafeAvatarUrl(acc.avatar)) {
        const img = doc.createElement("img");
        img.className = "ekdp-acc-menu-avatar";
        img.src = acc.avatar.trim();
        img.alt = "";
        img.referrerPolicy = "no-referrer";
        img.addEventListener("error", () => {
          const fallback = makeFallback();
          if (typeof img.replaceWith === "function") img.replaceWith(fallback);
          else if (img.parentNode && typeof img.parentNode.replaceChild === "function") {
            img.parentNode.replaceChild(fallback, img);
          }
        }, { once: true });
        btn.append(img);
      } else {
        btn.append(makeFallback());
      }

      const name = doc.createElement("span");
      name.className = "ekdp-acc-menu-name";
      name.textContent = displayName;
      btn.append(name);

      if (acc.current) {
        const check = doc.createElement("span");
        check.className = "ekdp-acc-menu-check";
        check.textContent = "✓";
        btn.append(check);
      } else if (acc.status === "relogin_required") {
        const meta = doc.createElement("span");
        meta.className = "ekdp-acc-menu-meta";
        meta.textContent = "需重登";
        btn.append(meta);
      } else if (acc.plan) {
        const meta = doc.createElement("span");
        meta.className = "ekdp-acc-menu-meta";
        meta.textContent = String(acc.plan);
        btn.append(meta);
      }

      btn.addEventListener("click", (event) => {
        event?.preventDefault?.();
        event?.stopPropagation?.();
        try {
          if (typeof KeyboardEvent === "function") {
            doc.dispatchEvent?.(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
          }
        } catch {
          // ignore in non-browser environments
        }
        if (!acc.current && acc.id) {
          quickSwitch.open(acc.id);
        }
      });
      group.append(btn);
    }

    container.append(group);
  }

  async function refresh() {
    if (disposed) return;
    if (inFlight) {
      pendingRefresh = true;
      return;
    }
    inFlight = true;
    try {
      const next = await ctx.core.request("accounts.list", {});
      if (disposed) return;
      const list = Array.isArray(next?.accounts) ? next.accounts : [];
      cache.accounts = list;
      renderAccounts(list);
    } catch {
      // ignore menu refresh failures to keep native menu intact
    } finally {
      inFlight = false;
      if (pendingRefresh && !disposed) {
        pendingRefresh = false;
        void refresh();
      }
    }
  }

  try {
    eventHandle = ctx.events?.on?.("accounts", (payload) => {
      if (disposed) return;
      const evt = payload && typeof payload === "object" ? payload : null;
      if (evt?.type === "account.switched" && evt.refreshAuth) {
        dispatchAccountSwitched(evt);
      }
      void refresh();
    }) || null;
  } catch {
    // ignore if event subscription is unavailable
  }

  if (Array.isArray(cache.accounts) && cache.accounts.length > 0) {
    renderAccounts(cache.accounts);
  }
  void refresh();

  return function disposeAccountMenu() {
    if (disposed) return;
    disposed = true;
    eventHandle?.dispose?.();
    eventHandle = null;
    clearMenu();
    releaseStyle();
  };
}

export async function activate(ctx) {
  let disposed = false;
  const styles = createStyleRegistry();
  const quickSwitch = createQuickSwitchController(ctx, styles);
  const menuCache = { accounts: [] };
  const disposables = [];
  let commandRegistered = false;

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    menuCache.accounts = [];
    quickSwitch.dispose();
    while (disposables.length > 0) {
      const handle = disposables.pop();
      try {
        if (typeof handle === "function") handle();
        else if (handle && typeof handle.dispose === "function") handle.dispose();
      } catch {
        // ignore teardown errors
      }
    }
    if (commandRegistered && ctx.commands?.unregister) {
      commandRegistered = false;
      void Promise.resolve(ctx.commands.unregister(COMMAND_OPEN_SWITCH)).catch(() => {});
    }
    styles.disposeAll();
  };

  ctx.onDispose?.(cleanup);

  if (typeof ctx.ui?.mountSettingsSlot === "function") {
    const slotHandle = ctx.ui.mountSettingsSlot("account", (el) => {
      if (disposed) return undefined;
      return mountAccountManager(ctx, el, styles, {
        surface: "settings-slot",
        onOpenQuickSwitch: () => quickSwitch.open(),
      });
    });
    if (slotHandle) disposables.push(slotHandle);
  }

  if (typeof ctx.ui?.mount === "function") {
    try {
      const menuHandle = ctx.ui.mount("account-menu", (el) => {
        if (disposed) return undefined;
        return mountAccountMenu(ctx, el, styles, quickSwitch, menuCache);
      });
      if (menuHandle) disposables.push(menuHandle);
    } catch (cause) {
      if (cause?.code !== "PLUGIN_CAPABILITY_DENIED") {
        throw cause;
      }
    }
  }

  if (typeof ctx.commands?.register === "function") {
    try {
      await ctx.commands.register(COMMAND_OPEN_SWITCH, {
        title: "快速切换账号",
        run: (args) => {
          if (disposed) return undefined;
          quickSwitch.open(args);
          return { opened: true };
        },
      });
      if (disposed) {
        void Promise.resolve(ctx.commands.unregister?.(COMMAND_OPEN_SWITCH)).catch(() => {});
      } else {
        commandRegistered = true;
      }
    } catch (cause) {
      ctx.log?.("warn", `注册命令 ${COMMAND_OPEN_SWITCH} 失败：${formatError(cause)}`);
    }
  }

  return cleanup;
}

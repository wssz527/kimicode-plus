/* 由 plugins/accounts-src/build/bundle.mjs 生成 */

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

// plugins/accounts-src/src/styles/accounts.css
var accounts_default = '.ekdp-acc-floating-host { position: fixed; inset: 0; z-index: 9200; pointer-events: auto; }\n.ekdp-acc-root {\n  position: relative; display: flex; flex-direction: column; gap: var(--ekdp-space-3); color: var(--ekdp-text);\n  font-family: var(--ekdp-font-ui); font-size: var(--ekdp-text-sm); line-height: 1.5; box-sizing: border-box;\n  container-type: inline-size;\n}\n.ekdp-acc-root[data-ekdp-accounts-view="settings-slot"] {\n  padding: 6px 2px 4px;\n}\n.ekdp-acc-root *, .ekdp-acc-root *::before, .ekdp-acc-root *::after { box-sizing: border-box; }\n.ekdp-acc-root [hidden] { display: none !important; }\n.ekdp-acc-header {\n  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--ekdp-space-2);\n}\n.ekdp-acc-header-title { display: inline-flex; flex-wrap: wrap; align-items: center; gap: var(--ekdp-space-2); min-width: 0; }\n.ekdp-acc-heading { margin: 0; font-size: var(--ekdp-text-md); font-weight: 600; color: var(--ekdp-text); }\n.ekdp-acc-intro { margin: 0; font-size: var(--ekdp-text-xs); color: var(--ekdp-text-secondary); line-height: 1.5; }\n.ekdp-acc-header-actions, .ekdp-acc-toolbar, .ekdp-acc-row-actions, .ekdp-acc-banner-actions, .ekdp-acc-inline-form, .ekdp-acc-footer-actions {\n  display: flex; flex-wrap: wrap; align-items: center; gap: 6px;\n}\n.ekdp-acc-footer-actions { justify-content: flex-end; padding-top: var(--ekdp-space-2); border-top: 1px solid var(--ekdp-line); }\n.ekdp-acc-alert {\n  display: flex; align-items: flex-start; justify-content: space-between; gap: var(--ekdp-space-2); margin: 0;\n  padding: 9px 12px; border-radius: var(--ekdp-radius-md); border: 1px solid var(--ekdp-line);\n  background: var(--ekdp-bg-secondary); color: var(--ekdp-text-secondary); font-size: var(--ekdp-text-xs);\n  line-height: 1.5;\n}\n.ekdp-acc-alert--info {\n  border-color: color-mix(in srgb, var(--ekdp-accent) 32%, transparent);\n  background: color-mix(in srgb, var(--ekdp-accent) 9%, var(--ekdp-surface)); color: var(--ekdp-text);\n}\n.ekdp-acc-alert--success {\n  border-color: color-mix(in srgb, var(--ekdp-success) 36%, transparent);\n  background: color-mix(in srgb, var(--ekdp-success) 10%, var(--ekdp-surface)); color: var(--ekdp-success);\n}\n.ekdp-acc-alert--warning {\n  border-color: color-mix(in srgb, var(--ekdp-warning) 40%, transparent);\n  background: color-mix(in srgb, var(--ekdp-warning) 10%, var(--ekdp-surface)); color: var(--ekdp-warning);\n}\n.ekdp-acc-alert--danger {\n  border-color: color-mix(in srgb, var(--ekdp-danger) 42%, transparent);\n  background: color-mix(in srgb, var(--ekdp-danger) 10%, var(--ekdp-surface)); color: var(--ekdp-danger);\n}\n.ekdp-acc-banner {\n  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;\n  gap: 10px; padding: 10px 14px; border-radius: var(--ekdp-radius-md);\n  border: 1px solid color-mix(in srgb, var(--ekdp-accent) 34%, transparent);\n  background: color-mix(in srgb, var(--ekdp-accent) 9%, var(--ekdp-surface));\n}\n.ekdp-acc-banner--pending {\n  border-color: color-mix(in srgb, var(--ekdp-warning) 40%, transparent);\n  background: color-mix(in srgb, var(--ekdp-warning) 9%, var(--ekdp-surface));\n}\n.ekdp-acc-banner-copy { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 220px; }\n.ekdp-acc-banner-title {\n  display: inline-flex; align-items: center; gap: 6px; font-size: var(--ekdp-text-sm); font-weight: 600;\n  color: var(--ekdp-text);\n}\n.ekdp-acc-banner-desc { font-size: var(--ekdp-text-xs); color: var(--ekdp-text-secondary); line-height: 1.5; }\n.ekdp-acc-row {\n  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 12px;\n  min-width: 0;\n}\n.ekdp-acc-row.is-current { position: relative; }\n.ekdp-acc-main { display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1 1 220px; }\n.ekdp-acc-avatar {\n  flex: none; width: 30px; height: 30px; border-radius: 50%; object-fit: cover;\n  border: 1px solid var(--ekdp-line); background: var(--ekdp-bg-secondary);\n}\n.ekdp-acc-avatar--fallback {\n  display: inline-flex; align-items: center; justify-content: center;\n  background: color-mix(in srgb, var(--ekdp-accent) 16%, var(--ekdp-bg)); color: var(--ekdp-text);\n  font-size: 12px; font-weight: 600; user-select: none;\n}\n.ekdp-acc-info { display: flex; flex-direction: column; gap: 3px; min-width: 0; flex: 1 1 auto; }\n.ekdp-acc-title-line { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; }\n.ekdp-acc-name {\n  font-size: var(--ekdp-text-sm); font-weight: 600; color: var(--ekdp-text); overflow: hidden;\n  text-overflow: ellipsis; white-space: nowrap; max-width: 220px;\n}\n.ekdp-acc-sub { font-size: var(--ekdp-text-xs); color: var(--ekdp-text-secondary); line-height: 1.45; }\n.ekdp-acc-sub--warn { color: var(--ekdp-warning); }\n.ekdp-acc-quota-group { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; margin-top: 2px; }\n.ekdp-acc-quota-item {\n  display: inline-flex; align-items: center; gap: 6px; font-size: var(--ekdp-text-xs);\n  color: var(--ekdp-text-secondary);\n}\n.ekdp-acc-quota-pct { font-weight: 600; color: var(--ekdp-text); font-variant-numeric: tabular-nums; }\n.ekdp-acc-quota-used { color: var(--ekdp-text-muted); font-variant-numeric: tabular-nums; }\n.ekdp-acc-quota-track {\n  display: inline-block; width: 44px; height: 4px; border-radius: 999px; background: var(--ekdp-line);\n  overflow: hidden; vertical-align: middle;\n}\n.ekdp-acc-quota-fill {\n  display: block; height: 100%; border-radius: 999px; background: var(--ekdp-success);\n}\n.ekdp-acc-quota-fill--warn { background: var(--ekdp-warning); }\n.ekdp-acc-quota-fill--danger { background: var(--ekdp-danger); }\n.ekdp-acc-inline-form { width: 100%; }\n.ekdp-acc-inline-form .ekdp-kit-input { flex: 1 1 160px; min-width: 120px; height: 28px; }\n.ekdp-acc-preflight-body { display: flex; flex-direction: column; gap: 10px; }\n.ekdp-acc-preflight-head { display: flex; align-items: center; gap: 10px; }\n.ekdp-acc-preflight-meta { display: flex; flex-direction: column; gap: 2px; min-width: 0; }\n.ekdp-acc-preflight-meta strong { font-size: 13.5px; font-weight: 600; color: var(--ekdp-text); }\n.ekdp-acc-preflight-meta small { font-size: var(--ekdp-text-xs); color: var(--ekdp-text-secondary); }\n.ekdp-acc-busy-box {\n  display: flex; flex-direction: column;\n  gap: 6px; padding: 10px 12px; border-radius: var(--ekdp-radius-md);\n  border: 1px solid color-mix(in srgb, var(--ekdp-warning) 40%, transparent);\n  background: color-mix(in srgb, var(--ekdp-warning) 9%, transparent);\n}\n.ekdp-acc-busy-head { font-size: var(--ekdp-text-sm); font-weight: 600; color: var(--ekdp-text); }\n.ekdp-acc-busy-list { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; max-height: 150px; overflow-y: auto; gap: 5px; }\n.ekdp-acc-busy-item { display: flex; align-items: baseline; gap: 10px; min-width: 0; font-size: var(--ekdp-text-xs); }\n.ekdp-acc-busy-title {\n  flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;\n  color: var(--ekdp-text); font-weight: 500;\n}\n.ekdp-acc-busy-reason { flex: none; white-space: nowrap; color: var(--ekdp-text-secondary); }\n.ekdp-acc-warnings {\n  margin: 0; padding: 8px 12px 8px 24px; border-radius: var(--ekdp-radius-md);\n  background: var(--ekdp-bg-secondary); color: var(--ekdp-text-secondary); font-size: var(--ekdp-text-xs);\n  line-height: 1.55;\n}\n.ekdp-acc-note { margin: 0; font-size: var(--ekdp-text-xs); color: var(--ekdp-text-secondary); line-height: 1.5; }\n.ekdp-acc-relay-settings { padding-block: 10px; border-block: 1px solid var(--ekdp-line); }\n.ekdp-acc-relay-settings .ekdp-kit-switch-row { flex: none; width: auto; white-space: nowrap; }\n.ekdp-acc-relay-card {\n  position: fixed; inset: auto 16px 16px auto; z-index: 9320; width: min(380px, calc(100vw - 32px));\n  max-height: calc(100vh - 32px); overflow: auto; overflow-wrap: anywhere; border-radius: var(--ekdp-radius-md);\n  border: 1px solid var(--ekdp-border); background: var(--ekdp-surface-elevated); padding: 14px;\n  pointer-events: auto; -webkit-app-region: no-drag;\n}\n.ekdp-acc-relay-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }\n.ekdp-acc-relay-close {\n  flex: none; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px;\n  margin: -3px -4px 0 0; padding: 0; border: 0; border-radius: 6px; background: transparent;\n  color: var(--ekdp-text-secondary); font-size: 16px; line-height: 1; cursor: pointer;\n}\n.ekdp-acc-relay-close:hover { background: var(--ekdp-hover); color: var(--ekdp-text); }\n.ekdp-acc-relay-close:focus-visible { outline: none; box-shadow: 0 0 0 2px color-mix(in srgb, var(--ekdp-accent) 45%, transparent); }\n.ekdp-acc-relay-card select { width: 100%; min-width: 0; }\n.ekdp-acc-relay-check { display: flex; align-items: center; gap: 6px; }\n.ekdp-acc-relay-check input { accent-color: var(--ekdp-accent); }\n.ekdp-acc-modal-content { display: flex; flex-direction: column; gap: 12px; }\n.ekdp-acc-delete-target {\n  display: flex; align-items: center;\n  gap: 10px; padding: 9px 12px; border-radius: var(--ekdp-radius-md); border: 1px solid var(--ekdp-line);\n  background: var(--ekdp-bg-secondary);\n}\n.ekdp-acc-modal-list-wrap { max-height: 320px; overflow-y: auto; }\n.ekdp-acc-menu-group { display: block; width: 100%; box-sizing: border-box; }\n.ekdp-acc-menu-sep { height: 1px; margin: 4px 6px; background: var(--ekdp-line); }\n.ekdp-acc-menu-title {\n  padding: 4px 10px 3px; color: var(--ekdp-text-secondary); font-size: 11px; font-weight: 500;\n  letter-spacing: 0.02em; user-select: none;\n}\n.ekdp-acc-menu-item {\n  display: flex; align-items: center; gap: 8px; width: 100%; height: 30px; margin: 0; padding: 0 10px; border: 0;\n  border-radius: 6px; background: transparent; color: var(--ekdp-text); font: 13px/1.4 var(--ekdp-font-ui);\n  text-align: left; cursor: pointer; appearance: none; -webkit-appearance: none; box-sizing: border-box;\n}\n.ekdp-acc-menu-item:hover, .ekdp-acc-menu-item:focus-visible { background: var(--ekdp-hover); outline: none; }\n.ekdp-acc-menu-avatar {\n  flex: none; width: 18px; height: 18px; border-radius: 50%; object-fit: cover;\n  border: 1px solid var(--ekdp-line);\n}\n.ekdp-acc-menu-avatar.is-fallback {\n  display: inline-flex; align-items: center; justify-content: center; font-size: 10px; font-weight: 600;\n  background: color-mix(in srgb, var(--ekdp-accent) 18%, transparent); color: var(--ekdp-text);\n}\n.ekdp-acc-menu-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; }\n.ekdp-acc-menu-meta { flex: none; font-size: 11px; color: var(--ekdp-text-secondary); }\n.ekdp-acc-menu-check { flex: none; color: var(--ekdp-success); font-size: 12px; font-weight: 600; }\n\n.ekdp-acc-root > .ekdp-acc-region { display: contents; }\n.ekdp-acc-root > .ekdp-kit-list-wrap[hidden] { display: none; }\n.ekdp-acc-relay-card .ekdp-acc-session-link {\n  display: inline-block; padding: 2px 0; border: 0; background: transparent;\n  color: var(--ekdp-accent); font: inherit; text-align: start; cursor: pointer;\n  text-decoration: underline; text-underline-offset: 0.16em; overflow-wrap: anywhere;\n}\n.ekdp-acc-relay-card .ekdp-acc-session-link:focus-visible { outline: 2px solid var(--ekdp-accent); outline-offset: 2px; }\n\n/* Visual onboarding flowchart guide */\n.ekdp-acc-guide-card {\n  display: flex; flex-direction: column;\n  border: 1px solid var(--ekdp-line); border-radius: var(--ekdp-radius-lg);\n  background: var(--ekdp-surface); overflow: hidden;\n}\n.ekdp-acc-guide-head {\n  display: flex; align-items: center; justify-content: space-between; gap: 10px;\n  padding: 10px 14px;\n  background: color-mix(in srgb, var(--ekdp-bg-secondary) 72%, var(--ekdp-surface));\n}\n.ekdp-acc-guide-card.is-open .ekdp-acc-guide-head { border-bottom: 1px solid var(--ekdp-line); }\n.ekdp-acc-guide-title-wrap { display: flex; flex-direction: column; gap: 2px; min-width: 0; }\n.ekdp-acc-guide-title { font-size: 12.5px; font-weight: 600; color: var(--ekdp-text); }\n.ekdp-acc-guide-lead { font-size: 11.5px; color: var(--ekdp-text-secondary); line-height: 1.4; }\n.ekdp-acc-guide-toggle { flex: none; }\n.ekdp-acc-guide-body { display: flex; flex-direction: column; gap: 12px; padding: 12px 14px 14px; }\n.ekdp-acc-guide-tabs {\n  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px; padding: 3px;\n  border: 1px solid var(--ekdp-line); border-radius: var(--ekdp-radius-md); background: var(--ekdp-bg-secondary);\n}\n.ekdp-acc-guide-tab {\n  display: inline-flex; align-items: center; justify-content: center; height: 28px; padding: 0 8px;\n  border: 1px solid transparent; border-radius: var(--ekdp-radius-sm); background: transparent;\n  color: var(--ekdp-text-secondary); font: 500 12px/1 var(--ekdp-font-ui); cursor: pointer; white-space: nowrap;\n  transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;\n}\n.ekdp-acc-guide-tab:hover { background: var(--ekdp-hover); color: var(--ekdp-text); }\n.ekdp-acc-guide-tab.is-active {\n  background: color-mix(in srgb, var(--ekdp-accent) 14%, var(--ekdp-surface));\n  border-color: color-mix(in srgb, var(--ekdp-accent) 32%, transparent);\n  color: var(--ekdp-accent); font-weight: 600;\n}\n.ekdp-acc-guide-tab:focus-visible { outline: 2px solid var(--ekdp-accent); outline-offset: 1px; }\n.ekdp-acc-flow { display: flex; flex-direction: column; gap: 6px; }\n.ekdp-acc-flow-node {\n  display: flex; flex-direction: column; gap: 4px; padding: 9px 11px;\n  border: 1px solid var(--ekdp-line); border-radius: var(--ekdp-radius-md); background: var(--ekdp-bg-secondary);\n}\n.ekdp-acc-flow-node.is-info {\n  border-color: color-mix(in srgb, var(--ekdp-accent) 30%, var(--ekdp-line));\n  background: color-mix(in srgb, var(--ekdp-accent) 7%, var(--ekdp-surface));\n}\n.ekdp-acc-flow-node.is-success {\n  border-color: color-mix(in srgb, var(--ekdp-success) 34%, var(--ekdp-line));\n  background: color-mix(in srgb, var(--ekdp-success) 8%, var(--ekdp-surface));\n}\n.ekdp-acc-flow-node.is-warning {\n  border-color: color-mix(in srgb, var(--ekdp-warning) 36%, var(--ekdp-line));\n  background: color-mix(in srgb, var(--ekdp-warning) 8%, var(--ekdp-surface));\n}\n.ekdp-acc-flow-node-head { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }\n.ekdp-acc-flow-tag {\n  display: inline-flex; align-items: center; height: 18px; padding: 0 6px; border-radius: 999px;\n  font-size: 10.5px; font-weight: 600; color: var(--ekdp-text-secondary); background: var(--ekdp-hover);\n  white-space: nowrap;\n}\n.ekdp-acc-flow-tag.is-info { color: var(--ekdp-accent); background: color-mix(in srgb, var(--ekdp-accent) 14%, transparent); }\n.ekdp-acc-flow-tag.is-success { color: var(--ekdp-success); background: color-mix(in srgb, var(--ekdp-success) 14%, transparent); }\n.ekdp-acc-flow-tag.is-warning { color: var(--ekdp-warning); background: color-mix(in srgb, var(--ekdp-warning) 16%, transparent); }\n.ekdp-acc-flow-node-title { font-size: 12px; font-weight: 600; color: var(--ekdp-text); line-height: 1.35; }\n.ekdp-acc-flow-node-desc { margin: 0; font-size: 11.5px; line-height: 1.5; color: var(--ekdp-text-secondary); }\n.ekdp-acc-flow-connector {\n  display: flex; align-items: center; justify-content: center; gap: 6px; padding: 1px 0;\n  color: var(--ekdp-text-muted);\n}\n.ekdp-acc-flow-arrow-svg { flex: none; color: var(--ekdp-text-muted); }\n.ekdp-acc-flow-edge { font-size: 11px; color: var(--ekdp-text-muted); line-height: 1.35; }\n.ekdp-acc-flow-branches { display: grid; gap: 8px; margin-top: 2px; }\n.ekdp-acc-flow-branches.is-three { grid-template-columns: repeat(3, minmax(0, 1fr)); }\n.ekdp-acc-flow-branches.is-three .ekdp-acc-flow-node-head { flex-direction: column; align-items: flex-start; gap: 4px; }\n\n@container (max-width: 520px) {\n  .ekdp-acc-flow-branches.is-three {\n    grid-template-columns: 1fr;\n    padding-left: 10px;\n    border-left: 2px dashed var(--ekdp-border);\n  }\n  .ekdp-acc-flow-branches.is-three .ekdp-acc-flow-node-head { flex-direction: row; align-items: center; gap: 6px; }\n}\n';

// plugins/accounts-src/src/model/quota.js
var AUTO_QUOTA_STALE_MS = 6e4;
var WINDOW_LABELS = {
  limit_5h: "5小时",
  limit_7d: "每周",
  limit_month_total: "月总",
  limit_month_code: "月Code"
};
function clampPercent(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(100, Math.round(value)));
}
function relayQuotaPercent(used) {
  return typeof used === "number" && Number.isFinite(used) && used >= 0 && used <= 100 ? 100 - used : null;
}
function windowRemainingPercent(win) {
  if (!win || typeof win !== "object" || win.status !== "known") return null;
  let rem = null;
  if (typeof win.remainingPercent === "number" && Number.isFinite(win.remainingPercent)) {
    rem = win.remainingPercent;
  } else if (typeof win.usedPercent === "number" && Number.isFinite(win.usedPercent)) {
    rem = 100 - win.usedPercent;
  } else if (typeof win.usedRatio === "number" && Number.isFinite(win.usedRatio)) {
    rem = (1 - win.usedRatio) * 100;
  }
  if (rem === null || !Number.isFinite(rem)) return null;
  return Math.max(0, Math.min(100, rem));
}
function normalizeQuotaWindow(usedValue, resetAt) {
  const used = clampPercent(usedValue);
  if (used === null) return null;
  const remaining = Math.max(0, 100 - used);
  const tone = remaining <= 15 ? "danger" : remaining <= 40 ? "warn" : "ok";
  return {
    used,
    remaining,
    tone,
    resetAt: typeof resetAt === "string" && resetAt.trim() ? resetAt.trim() : ""
  };
}
function normalizeWindowEntry(win, fallbackUsed, fallbackReset) {
  if (win && typeof win === "object") {
    if (win.status === "not_applicable") {
      return { status: "not_applicable", resetAt: "" };
    }
    if (win.status !== "known") {
      return { status: "unknown", resetAt: "" };
    }
    const exactRemaining = windowRemainingPercent(win);
    if (exactRemaining === null) {
      return { status: "unknown", resetAt: "" };
    }
    const used = Math.max(0, Math.min(100, Math.round(100 - exactRemaining)));
    const remaining = Math.max(0, 100 - used);
    const tone = remaining <= 15 ? "danger" : remaining <= 40 ? "warn" : "ok";
    const resetAt = typeof win.resetAt === "string" && win.resetAt.trim() ? win.resetAt.trim() : "";
    return {
      status: "known",
      used,
      remaining,
      exactRemaining,
      tone,
      resetAt,
      label: typeof win.label === "string" ? win.label.trim() : ""
    };
  }
  if (fallbackUsed !== void 0 && fallbackUsed !== null) {
    const norm = normalizeQuotaWindow(fallbackUsed, fallbackReset);
    if (norm) {
      return {
        status: "known",
        ...norm,
        exactRemaining: relayQuotaPercent(fallbackUsed),
        label: ""
      };
    }
  }
  return null;
}
function formatWalletStatusLabel(wallet) {
  if (!wallet || typeof wallet !== "object") return "";
  if (wallet.status === "enabled") {
    if (typeof wallet.balanceCents === "number" && Number.isFinite(wallet.balanceCents)) {
      const currency = wallet.currency || "¥";
      return `按量钱包：已开启（余额 ${currency}${(wallet.balanceCents / 100).toFixed(2)}）`;
    }
    return "按量钱包：已开启";
  }
  if (wallet.status === "unknown") return "按量钱包：状态未知";
  if (wallet.status === "disabled" && wallet.present) return "按量钱包：未开启";
  return "";
}
function formatQuotaSummary(quota) {
  if (!quota || quota.status === "unknown") {
    return quota && quota.error ? `5小时：未知 · 每周：未知（${quota.error}）` : "5小时：未知 · 每周：未知";
  }
  if (quota.status === "auth_rejected") {
    return "令牌已失效，需要重新登录";
  }
  const w5h = normalizeWindowEntry(quota.windows?.limit_5h, quota.limit5hUsed, quota.limit5hReset);
  const w7d = quota.sevenDayApplicability === "not_applicable" || quota.windows?.limit_7d?.status === "not_applicable" ? { status: "not_applicable" } : normalizeWindowEntry(quota.windows?.limit_7d, quota.limit7dUsed, quota.limit7dReset);
  const wMonthTotal = normalizeWindowEntry(quota.limitMonthTotal || quota.windows?.limit_month_total);
  const wMonthCode = normalizeWindowEntry(quota.limitMonthCode || quota.windows?.limit_month_code);
  const parts = [];
  parts.push(w5h?.status === "known" ? `5小时 剩余 ${w5h.remaining}%（已用 ${w5h.used}%）` : "5小时：未知");
  if (w7d?.status === "not_applicable") {
    parts.push("每周：不适用");
  } else if (w7d?.status === "known") {
    parts.push(`每周 剩余 ${w7d.remaining}%（已用 ${w7d.used}%）`);
  } else {
    parts.push("每周：未知");
  }
  if (wMonthTotal?.status === "known") {
    parts.push(`月总 剩余 ${wMonthTotal.remaining}%（已用 ${wMonthTotal.used}%）`);
  } else if (wMonthTotal?.status === "unknown") {
    parts.push("月总：未知");
  }
  if (wMonthCode?.status === "known") {
    parts.push(`月Code 剩余 ${wMonthCode.remaining}%（已用 ${wMonthCode.used}%）`);
  } else if (wMonthCode?.status === "unknown") {
    parts.push("月Code：未知");
  }
  const walletLabel = formatWalletStatusLabel(quota.wallet);
  if (walletLabel) parts.push(walletLabel);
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
        minute: "2-digit"
      });
      return `${label} · 预计 ${formatted} 重置`;
    } catch {
      return `${label} · 重置时间 ${resetAt}`;
    }
  }
  return `${label} · 重置时间 ${resetAt}`;
}
function formatShortResetTime(resetAt) {
  if (!resetAt) return "";
  const parsed = Date.parse(resetAt);
  if (!Number.isFinite(parsed)) return String(resetAt);
  try {
    return new Date(parsed).toLocaleString("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    });
  } catch {
    return String(resetAt);
  }
}
function isFreshTimestamp(value, now) {
  if (typeof value !== "string" || !value.trim()) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && parsed >= now - AUTO_QUOTA_STALE_MS;
}
function isResetValidForNow(resetAt, now) {
  if (resetAt === void 0 || resetAt === null) return true;
  if (typeof resetAt !== "string") return false;
  const trimmed = resetAt.trim();
  if (!trimmed) return true;
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) && now < parsed;
}
function walletAuthorized(wallet, now, allowWallet) {
  if (wallet === void 0 || wallet === null) return true;
  if (typeof wallet !== "object") return false;
  const status = wallet.status;
  if (!status || status === "unknown") return false;
  if (wallet.observedAt && !isFreshTimestamp(wallet.observedAt, now)) return false;
  if (status === "enabled") return Boolean(allowWallet);
  return status === "disabled" || status === "not_applicable";
}
function collectAccountWindows(quota) {
  if (!quota || typeof quota !== "object") return [];
  const entries = /* @__PURE__ */ new Map();
  if (quota.windows && typeof quota.windows === "object") {
    for (const [key, win] of Object.entries(quota.windows)) {
      entries.set(key, win);
    }
  }
  if (!entries.has("limit_5h") && quota.limit5hUsed !== void 0) {
    entries.set("limit_5h", {
      key: "limit_5h",
      label: "5小时",
      status: "known",
      usedPercent: quota.limit5hUsed,
      resetAt: quota.limit5hReset
    });
  }
  if (!entries.has("limit_7d")) {
    if (quota.sevenDayApplicability === "not_applicable") {
      entries.set("limit_7d", { key: "limit_7d", label: "每周", status: "not_applicable" });
    } else if (quota.sevenDayApplicability === "unknown") {
      entries.set("limit_7d", { key: "limit_7d", label: "每周", status: "unknown" });
    } else if (quota.limit7dUsed !== void 0) {
      entries.set("limit_7d", {
        key: "limit_7d",
        label: "每周",
        status: "known",
        usedPercent: quota.limit7dUsed,
        resetAt: quota.limit7dReset
      });
    } else {
      entries.set("limit_7d", { key: "limit_7d", label: "每周", status: "unknown" });
    }
  }
  if (quota.limitMonthTotal && !entries.has("limit_month_total")) {
    entries.set("limit_month_total", quota.limitMonthTotal);
  }
  if (quota.limitMonthCode && !entries.has("limit_month_code")) {
    entries.set("limit_month_code", quota.limitMonthCode);
  }
  return Array.from(entries.entries()).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
}
function relayQuotaFresh(quota, now = Date.now(), options = {}) {
  if (!quota || typeof quota !== "object" || quota.status !== "ok") return false;
  if (!isFreshTimestamp(quota.checkedAt, now)) return false;
  if (options.account?.userId && quota.principal?.userId && quota.principal.userId.trim() && quota.principal.userId.trim() !== options.account.userId) {
    return false;
  }
  if (quota.sevenDayApplicability === "unknown") return false;
  if (quota.sevenDayApplicability !== void 0 && quota.sevenDayApplicability !== "known" && quota.sevenDayApplicability !== "not_applicable") {
    return false;
  }
  if (!walletAuthorized(quota.wallet, now, options.allowWallet)) return false;
  const checkExplicitWindow = (win) => {
    if (win === void 0 || win === null) return true;
    if (typeof win !== "object") return false;
    if (win.status === "not_applicable") return true;
    if (win.status !== "known") return false;
    if (win.observedAt && !isFreshTimestamp(win.observedAt, now)) return false;
    if (!isResetValidForNow(win.resetAt, now)) return false;
    return windowRemainingPercent(win) !== null;
  };
  if (!checkExplicitWindow(quota.limitMonthTotal) || !checkExplicitWindow(quota.limitMonthCode)) return false;
  const windows = collectAccountWindows(quota);
  if (windows.length === 0) return false;
  let knownCount = 0;
  let has5h = false;
  for (const [key, win] of windows) {
    if (!win || typeof win !== "object") return false;
    if (win.status === "not_applicable") continue;
    if (win.status !== "known") return false;
    if (win.observedAt && !isFreshTimestamp(win.observedAt, now)) return false;
    if (!isResetValidForNow(win.resetAt, now)) return false;
    if (windowRemainingPercent(win) === null) return false;
    if (key === "limit_5h") has5h = true;
    knownCount += 1;
  }
  if (knownCount === 0) return false;
  if (!has5h && quota.windows?.limit_5h?.status !== "not_applicable") return false;
  return true;
}
function relayAlternateAccounts(state) {
  return (state?.accounts || []).filter((account) => account.id && !account.current && account.id !== state.currentAccountId && account.status === "ready" && account.credentialSaved !== false && account.quota?.status !== "auth_rejected");
}
function longTermPressureBucket(quota) {
  if (!quota || typeof quota !== "object") return 0;
  let maxUsed = 0;
  const check = (win, fallbackUsed) => {
    const entry = normalizeWindowEntry(win, fallbackUsed);
    if (entry?.status === "known" && typeof entry.exactRemaining === "number") {
      const used = 100 - entry.exactRemaining;
      if (used > maxUsed) maxUsed = used;
    }
  };
  check(quota.windows?.limit_7d, quota.sevenDayApplicability === "not_applicable" ? void 0 : quota.limit7dUsed);
  check(quota.limitMonthTotal || quota.windows?.limit_month_total);
  check(quota.limitMonthCode || quota.windows?.limit_month_code);
  if (maxUsed >= 90) return 3;
  if (maxUsed >= 75) return 2;
  if (maxUsed >= 50) return 1;
  return 0;
}
function relayCandidates(state, now = Date.now(), options = {}) {
  const excluded = new Set(Array.isArray(state?.relay?.excludedByEvent) ? state.relay.excludedByEvent : []);
  const coreCandidates = new Map(
    (Array.isArray(state?.relay?.candidates) ? state.relay.candidates : []).filter((item) => item && item.accountId).map((item) => [item.accountId, item])
  );
  return relayAlternateAccounts(state).flatMap((account) => {
    if (excluded.has(account.id)) return [];
    const coreCand = coreCandidates.get(account.id);
    if (!coreCand && !relayQuotaFresh(account.quota, now, { ...options, account })) return [];
    const windows = collectAccountWindows(account.quota);
    let bottleneckRemaining = Infinity;
    let bottleneckWindow = "";
    let remaining5h = null;
    let remaining7d = null;
    let remainingMonthTotal = null;
    let remainingMonthCode = null;
    let exhausted = false;
    for (const [key, win] of windows) {
      if (!win || win.status === "not_applicable") continue;
      const rem = windowRemainingPercent(win);
      if (rem === null || rem <= 0) {
        exhausted = true;
        break;
      }
      if (key === "limit_5h") remaining5h = rem;
      else if (key === "limit_7d") remaining7d = rem;
      else if (key === "limit_month_total") remainingMonthTotal = rem;
      else if (key === "limit_month_code") remainingMonthCode = rem;
      if (rem < bottleneckRemaining) {
        bottleneckRemaining = rem;
        bottleneckWindow = win.label || WINDOW_LABELS[key] || key;
      }
    }
    if (exhausted || !Number.isFinite(bottleneckRemaining)) return [];
    const newActivePenalty = account.current ? 0 : 1;
    const userPriority = typeof coreCand?.userPriority === "number" ? coreCand.userPriority : typeof account.priority === "number" ? account.priority : 0;
    const pressureBucket = typeof coreCand?.longTermPressureBucket === "number" ? coreCand.longTermPressureBucket : longTermPressureBucket(account.quota);
    const netExecutableWork = typeof coreCand?.netExecutableWork === "number" ? coreCand.netExecutableWork : bottleneckRemaining - (account.current ? 0 : 0.5);
    return [{
      account,
      remaining5h,
      remaining7d,
      remainingMonthTotal,
      remainingMonthCode,
      sevenDayApplicability: account.quota.sevenDayApplicability || account.quota.windows?.limit_7d?.status || (remaining7d !== null ? "known" : "unknown"),
      walletStatus: account.quota.wallet?.status || "",
      bottleneckRemaining,
      bottleneckWindow: coreCand?.bottleneckWindow || bottleneckWindow,
      newActivePenalty,
      userPriority,
      longTermPressureBucket: pressureBucket,
      netExecutableWork
    }];
  }).sort((a, b) => {
    if (a.newActivePenalty !== b.newActivePenalty) return a.newActivePenalty - b.newActivePenalty;
    if (a.userPriority !== b.userPriority) return a.userPriority - b.userPriority;
    if (a.longTermPressureBucket !== b.longTermPressureBucket) return a.longTermPressureBucket - b.longTermPressureBucket;
    if (Math.abs(a.netExecutableWork - b.netExecutableWork) > 1e-6) return b.netExecutableWork - a.netExecutableWork;
    return a.account.id < b.account.id ? -1 : a.account.id > b.account.id ? 1 : 0;
  });
}
function computeRelayWaitTarget(state, now = Date.now(), options = {}) {
  const coreWait = state?.waitTarget || state?.relay?.waitTarget;
  if (coreWait && typeof coreWait === "object" && coreWait.known && coreWait.waitUntil) {
    const ms = Date.parse(coreWait.waitUntil);
    if (Number.isFinite(ms) && ms > now) return coreWait;
  }
  let best = null;
  for (const account of state?.accounts || []) {
    if (!account || !account.id || account.status === "relogin_required" || account.credentialSaved === false) continue;
    const quota = account.quota;
    if (!quota || quota.status !== "ok") continue;
    if (quota.wallet && (quota.wallet.status === "unknown" || quota.wallet.status === "enabled" && !options.allowWallet)) {
      continue;
    }
    const windows = collectAccountWindows(quota);
    let maxResetMs = 0;
    let maxWindow = "";
    let definite = true;
    let hasBlocking = false;
    for (const [key, win] of windows) {
      if (!win || win.status === "not_applicable") continue;
      if (win.status !== "known") {
        definite = false;
        break;
      }
      const rem = windowRemainingPercent(win);
      if (rem === null) {
        definite = false;
        break;
      }
      let resetMs = 0;
      let hasFutureReset = false;
      if (typeof win.resetAt === "string" && win.resetAt.trim()) {
        const parsed = Date.parse(win.resetAt);
        if (Number.isFinite(parsed) && parsed > now) {
          resetMs = parsed;
          hasFutureReset = true;
        } else {
          definite = false;
          break;
        }
      }
      if (rem <= 0) {
        hasBlocking = true;
        if (!hasFutureReset) {
          definite = false;
          break;
        }
        if (resetMs > maxResetMs) {
          maxResetMs = resetMs;
          maxWindow = win.label || WINDOW_LABELS[key] || key;
        }
      }
    }
    if (!definite || !hasBlocking || maxResetMs <= 0) continue;
    if (!best || maxResetMs < best.maxResetMs || maxResetMs === best.maxResetMs && account.id < best.account.id) {
      best = { account, maxResetMs, maxWindow };
    }
  }
  if (!best) {
    return {
      available: false,
      known: false,
      reason: "所有账号均不可用且缺少明确的重置时间（或需要重新登录）"
    };
  }
  return {
    available: true,
    known: true,
    accountId: best.account.id,
    userId: best.account.userId || "",
    label: best.account.label || best.account.nickname || best.account.id,
    waitUntil: new Date(best.maxResetMs).toISOString(),
    blockingWindow: best.maxWindow,
    needsRefresh: true
  };
}
function relayQuotaLabel(candidate) {
  const percent = (value) => value < 0.1 ? "<0.1%" : `${Number(value.toFixed(1))}%`;
  const parts = [];
  if (typeof candidate.remaining5h === "number") {
    parts.push(`5 小时剩余 ${percent(candidate.remaining5h)}`);
  }
  if (typeof candidate.remaining7d === "number") {
    parts.push(`每周剩余 ${percent(candidate.remaining7d)}`);
  } else if (candidate.sevenDayApplicability === "not_applicable") {
    parts.push("每周不适用");
  }
  if (typeof candidate.remainingMonthTotal === "number") {
    parts.push(`月总剩余 ${percent(candidate.remainingMonthTotal)}`);
  }
  if (typeof candidate.remainingMonthCode === "number") {
    parts.push(`月Code剩余 ${percent(candidate.remainingMonthCode)}`);
  }
  if (candidate.walletStatus === "enabled") {
    parts.push("按量钱包已开启");
  }
  return parts.join(" · ");
}

// plugins/build/shared/request.js
function requestWithTimeout(core, action, params = {}, { timeoutMs = 15e3, signal } = {}) {
  const timeout = AbortSignal.timeout(timeoutMs);
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.aborted ? signal.reason : timeout.reason);
  if (signal?.aborted) abort();
  signal?.addEventListener("abort", abort, { once: true });
  timeout.addEventListener("abort", abort, { once: true });
  let onAbort;
  const cancelled = new Promise((_, reject) => {
    onAbort = () => reject(controller.signal.reason);
    if (controller.signal.aborted) onAbort();
    else controller.signal.addEventListener("abort", onAbort, { once: true });
  });
  const request = Promise.resolve().then(() => {
    controller.signal.throwIfAborted();
    return core.request(action, params, { signal: controller.signal });
  });
  return Promise.race([request, cancelled]).finally(() => {
    controller.signal.removeEventListener("abort", onAbort);
    signal?.removeEventListener("abort", abort);
    timeout.removeEventListener("abort", abort);
  });
}

// plugins/accounts-src/src/services/accounts.js
function isConfirmationStaleError(cause) {
  return Boolean(cause && typeof cause === "object" && (cause.code === "CONFIRMATION_STALE" || cause.status === 409));
}
function buildSwitchBindingParams(preflight, state, { includeWhenMissing = false } = {}) {
  const out = {};
  const sourcePrincipal = preflight?.sourcePrincipal || state?.sourcePrincipal;
  const bindingEpoch = preflight?.bindingEpoch || state?.bindingEpoch || sourcePrincipal?.bindingEpoch || 0;
  const target = preflight?.target;
  if (!includeWhenMissing && !sourcePrincipal && !bindingEpoch) return out;
  out.expectedSourceUserId = sourcePrincipal?.userId || state?.currentProfile?.userId || "";
  out.expectedSourceWorkspaceId = sourcePrincipal?.workspaceId || state?.currentProfile?.workspaceId || "";
  if (target?.id) out.expectedTargetId = target.id;
  out.expectedTargetUserId = target?.userId || "";
  out.expectedTargetWorkspaceId = target?.workspaceId || "";
  if (bindingEpoch > 0) out.expectedBindingEpoch = bindingEpoch;
  return out;
}
function formatError(cause) {
  if (!cause) return "操作失败，请稍后重试。";
  if (typeof cause === "string") return cause.trim() || "操作失败，请稍后重试。";
  if (typeof cause === "object") {
    if (typeof cause.message === "string" && cause.message.trim()) return cause.message.trim();
    if (typeof cause.error === "string" && cause.error.trim()) return cause.error.trim();
  }
  return String(cause);
}
function dispatchAccountSwitched(detail) {
  try {
    if (typeof window !== "undefined" && typeof CustomEvent === "function") {
      window.dispatchEvent(new CustomEvent("ekd:account-switched", detail === void 0 ? void 0 : { detail }));
    }
  } catch {
  }
}
var AVATAR_HOSTS = ["kimi.com", "moonshot.cn", "moonshot.ai", "kimiusercontent.com", "moonshotusercontent.com"];
var MAX_AVATAR_DATA_LENGTH = 128 * 1024;
function isSafeAvatarUrl(value) {
  if (typeof value !== "string" || value.length > MAX_AVATAR_DATA_LENGTH) return false;
  const trimmed = value.trim();
  if (/^data:/i.test(trimmed)) {
    return /^data:image\/(?:png|jpe?g|webp|gif);base64,(?:[A-Z\d+/]{4})*(?:[A-Z\d+/]{2}==|[A-Z\d+/]{3}=)?$/i.test(trimmed) && !trimmed.endsWith(",");
  }
  if (!/^https:\/\//i.test(trimmed) || trimmed.length > 2048 || /[\s\\\x00-\x1f\x7f]/.test(trimmed)) return false;
  try {
    const url = new URL(trimmed);
    return !url.username && !url.password && !url.port && AVATAR_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
  } catch {
    return false;
  }
}
function closeAccountMenu(ctx, doc) {
  try {
    if (typeof ctx.ui?.closeAccountMenu === "function") ctx.ui.closeAccountMenu();
    else if (typeof KeyboardEvent === "function") {
      doc.dispatchEvent?.(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    }
  } catch {
  }
}
function readAction(core, action, params = {}, signal) {
  return requestWithTimeout(core, action, params, { signal });
}
async function readAccounts(core, signal, params) {
  const state = await readAction(core, "accounts.list", params, signal);
  return state && typeof state === "object" ? state : { vaultUnlocked: false, signedIn: false, accounts: [], cliRunning: false };
}
async function preflightAccount(core, id, { model, signal } = {}) {
  const result = await readAction(core, "accounts.switchPreflight", model ? { id, activeModel: model } : { id }, signal);
  if (!result?.target || result.target.id !== id) throw new Error("目标账号已变化，请重新核对后再切换。");
  return result;
}
function mountFloating(ctx, isCurrent, mount, fallback) {
  let handle;
  let release;
  let pending = true;
  const disposeContent = () => {
    const cleanup = release;
    release = void 0;
    cleanup?.();
  };
  const attach = (element) => {
    if (!pending || !isCurrent() || release) return;
    const cleanup = mount(element);
    if (!cleanup) return;
    if (!pending || !isCurrent()) {
      cleanup();
      return;
    }
    release = cleanup;
    return () => {
      if (release === cleanup) disposeContent();
    };
  };
  try {
    handle = ctx.ui?.mount?.("floating", attach);
  } catch (cause) {
    disposeContent();
    ctx.log?.("warn", `打开账号浮层失败：${formatError(cause)}`);
  }
  const mounted = typeof handle?.dispose === "function";
  if (!mounted) {
    disposeContent();
    pending = false;
    if (fallback && isCurrent()) release = mount(null);
  }
  return {
    mounted,
    dispose() {
      pending = false;
      disposeContent();
      handle?.dispose?.();
      handle = void 0;
    }
  };
}

// plugins/accounts-src/src/ui/common.js
var PLUGIN_ID = "kimicode-plus.accounts";
var STYLE_ATTR = "data-ekdp-acc-style";
function keychainLabel(backend) {
  if (backend === "MACOS_KEYCHAIN") return "macOS 钥匙串托管";
  if (backend === "WINDOWS_DPAPI") return "Windows DPAPI 托管";
  return "系统凭据库托管";
}
var accountStyles = globalThis[/* @__PURE__ */ Symbol.for(`${PLUGIN_ID}.styles`)] ??= /* @__PURE__ */ new WeakMap();
function createStyleRegistry() {
  const releases = /* @__PURE__ */ new Set();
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
    if (!resolved) return () => {
    };
    const { doc, container } = resolved;
    let entry = accountStyles.get(container);
    if (!entry) {
      const styleEl = doc.createElement("style");
      styleEl.setAttribute(STYLE_ATTR, PLUGIN_ID);
      styleEl.textContent = accounts_default;
      container.append(styleEl);
      entry = { styleEl, refs: 0 };
      accountStyles.set(container, entry);
    }
    entry.refs += 1;
    const release = () => {
      if (!releases.delete(release)) return;
      entry.refs -= 1;
      if (entry.refs === 0) {
        entry.styleEl.remove?.();
        accountStyles.delete(container);
      }
    };
    releases.add(release);
    return release;
  }
  function disposeAll() {
    for (const release of releases) release();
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
    }
  }
}
function createAvatarEl(doc, name, avatarUrl) {
  const initial = ((name || "K").trim()[0] || "K").toUpperCase();
  const makeFallback = () => {
    const span = createNode(doc, "span", "ekdp-acc-avatar ekdp-acc-avatar--fallback");
    span.setAttribute("aria-hidden", "true");
    span.textContent = initial;
    return span;
  };
  if (isSafeAvatarUrl(avatarUrl)) {
    const img = createNode(doc, "img", "ekdp-acc-avatar");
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
    const sub = createNode(doc, "div", "ekdp-acc-sub ekdp-acc-sub--warn", account.statusReason || "令牌已失效，请先重新登录后再切换");
    return sub;
  }
  const quota = account.quota;
  const resolveMeter = (win, legacyUsed, legacyReset) => {
    if (win && typeof win === "object") {
      if (win.status !== "known") return null;
      const remExact = windowRemainingPercent(win);
      if (remExact === null) return null;
      const used = Math.max(0, Math.min(100, Math.round(100 - remExact)));
      const remaining = Math.max(0, 100 - used);
      const tone = remaining <= 15 ? "danger" : remaining <= 40 ? "warn" : "ok";
      const resetAt = typeof win.resetAt === "string" && win.resetAt.trim() ? win.resetAt.trim() : "";
      return { used, remaining, tone, resetAt };
    }
    return normalizeQuotaWindow(legacyUsed, legacyReset);
  };
  const w5h = quota ? resolveMeter(quota.windows?.limit_5h, quota.limit5hUsed, quota.limit5hReset) : null;
  const sevenDayNotApplicable = quota?.sevenDayApplicability === "not_applicable" || quota?.windows?.limit_7d?.status === "not_applicable";
  const w7d = quota && !sevenDayNotApplicable ? resolveMeter(quota.windows?.limit_7d, quota.limit7dUsed, quota.limit7dReset) : null;
  const wMonthTotal = quota ? resolveMeter(quota.limitMonthTotal || quota.windows?.limit_month_total) : null;
  const wMonthCode = quota ? resolveMeter(quota.limitMonthCode || quota.windows?.limit_month_code) : null;
  const walletLabel = formatWalletStatusLabel(quota?.wallet);
  if (!w5h && !w7d && !wMonthTotal && !wMonthCode) {
    const sub = createNode(doc, "div", "ekdp-acc-sub");
    if (account.current) {
      sub.textContent = "当前活跃账号（官方「套餐用量」区显示实时额度）";
    } else {
      sub.textContent = formatQuotaSummary(quota);
    }
    return sub;
  }
  const wrap = createNode(doc, "div", "ekdp-acc-quota-group ekdp-p-row ekdp-p-wrap");
  const appendMeter = (prefix, win) => {
    const item = createNode(doc, "span", "ekdp-acc-quota-item");
    const summaryText = `${prefix} 剩余 ${win.remaining}%（已用 ${win.used}%）`;
    item.title = formatResetTooltip(summaryText, win.resetAt);
    item.setAttribute("aria-label", summaryText);
    const lbl = doc.createElement("span");
    lbl.textContent = `${prefix} 剩余 `;
    const pct = createNode(doc, "span", "ekdp-acc-quota-pct", `${win.remaining}%`);
    const track = createNode(doc, "span", "ekdp-acc-quota-track");
    track.setAttribute("aria-hidden", "true");
    const fill = doc.createElement("span");
    fill.className = `ekdp-acc-quota-fill${win.tone !== "ok" ? ` ekdp-acc-quota-fill--${win.tone}` : ""}`;
    fill.style.width = `${win.remaining}%`;
    track.append(fill);
    const usedEl = createNode(doc, "span", "ekdp-acc-quota-used", `已用 ${win.used}%`);
    item.append(lbl, pct, track, usedEl);
    wrap.append(item);
  };
  if (w5h) appendMeter("5小时", w5h);
  if (w7d) appendMeter("每周", w7d);
  else if (sevenDayNotApplicable) {
    wrap.append(createNode(doc, "span", "ekdp-acc-quota-item", "每周：不适用"));
  }
  if (wMonthTotal) appendMeter("月总", wMonthTotal);
  if (wMonthCode) appendMeter("月Code", wMonthCode);
  if (walletLabel) {
    const wTone = quota?.wallet?.status === "enabled" || quota?.wallet?.status === "unknown" ? " ekdp-acc-sub--warn" : "";
    wrap.append(createNode(doc, "span", `ekdp-acc-quota-item${wTone}`, walletLabel));
  }
  if (account.current) {
    const hint = createNode(doc, "span", "ekdp-acc-sub", "实时用量见官方套餐区");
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
  const banner = createNode(doc, "div", "ekdp-acc-banner ekdp-acc-banner--pending");
  banner.setAttribute("role", role);
  banner.dataset.ekdpAccVaultLocked = "true";
  const copy = createNode(doc, "div", "ekdp-acc-banner-copy ekdp-p-col");
  const titleLine = createNode(doc, "div", "ekdp-acc-banner-title", compact ? "加密凭据库已锁定" : "本地加密凭据库当前已锁定");
  const desc = createNode(doc, "div", "ekdp-acc-banner-desc");
  const fallbackText = compact ? "请从左侧设置进入「KimiCode+」→「安全与凭据保险库」解锁或迁移后再切换账号。" : "请从左侧设置进入「KimiCode+」→「安全与凭据保险库」解锁或完成迁移后，再执行保存账号、刷新额度或安全切号。";
  desc.textContent = openSettings ? compact ? "请先在 KimiCode+「安全与凭据保险库」中解锁后再切换账号。" : "请先在 KimiCode+「安全与凭据保险库」中解锁凭据库后，再执行保存账号、刷新额度或安全切号。" : fallbackText;
  copy.append(titleLine, desc);
  banner.append(copy);
  if (openSettings) {
    const actions = createNode(doc, "div", "ekdp-acc-banner-actions");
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
        }
      }))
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
    onCancel
  } = opts;
  const kit = ctx.ui.kit;
  const track = (el) => {
    if (el && typeof el.dispose === "function") disposers.push(() => el.dispose());
    return el;
  };
  const target = preflight.target;
  const busySessions = Array.isArray(preflight.busySessions) ? preflight.busySessions : [];
  const impactItems = Array.isArray(preflight.impactItems) ? preflight.impactItems : [];
  const busyKeys = new Set(busySessions.map((item) => `${item?.id || ""}:${item?.reason || ""}`));
  const extraImpactItems = impactItems.filter((item) => item && !busyKeys.has(`${item.id || ""}:${item.reason || ""}`));
  const warnings = Array.isArray(preflight.warnings) ? preflight.warnings : [];
  const hasBusy = busySessions.length > 0;
  const canForce = preflight.canForceSwitch ?? (preflight.vaultUnlocked && !preflight.requiresLogin && !target.current);
  const busy = Boolean(busyKind);
  const body = createNode(doc, "div", "ekdp-acc-preflight-body ekdp-p-col");
  body.dataset.ekdpAccPreflight = "true";
  const head = createNode(doc, "div", "ekdp-acc-preflight-head ekdp-p-row");
  head.append(createAvatarEl(doc, target.label || target.nickname, target.avatar));
  const meta = createNode(doc, "div", "ekdp-acc-preflight-meta ekdp-p-col");
  const strong = doc.createElement("strong");
  strong.textContent = `切换到「${target.label || target.nickname || target.userId}」`;
  const small = doc.createElement("small");
  small.textContent = target.plan ? `套餐：${target.plan}` : target.nickname || target.userId || "";
  meta.append(strong, small);
  head.append(meta);
  body.append(head);
  if (preflight.requiresLogin) {
    const warn = createNode(doc, "p", "ekdp-acc-alert ekdp-acc-alert--warning");
    warn.setAttribute("role", "alert");
    warn.textContent = "该账号保存的令牌已失效，无法直接切换。请先重新登录后再切换。";
    body.append(warn);
  }
  if (!preflight.vaultUnlocked) {
    body.append(createVaultLockedNotice(doc, kit, ctx, track, {
      compact: true,
      role: "alert",
      onAfterNavigate: onCancel
    }));
  }
  if (hasBusy) {
    const box = createNode(doc, "div", "ekdp-acc-busy-box ekdp-p-col");
    const boxTitle = createNode(doc, "div", "ekdp-acc-busy-head", `以下 ${busySessions.length} 个会话仍在运行中：`);
    box.append(boxTitle);
    const ul = createNode(doc, "ul", "ekdp-acc-busy-list ekdp-p-col");
    for (const session of busySessions) {
      const li = createNode(doc, "li", "ekdp-acc-busy-item ekdp-p-between");
      const titleSpan = createNode(doc, "span", "ekdp-acc-busy-title");
      titleSpan.title = session.title || session.id || "";
      titleSpan.textContent = session.title || session.id || "未命名会话";
      const reasonSpan = createNode(doc, "span", "ekdp-acc-busy-reason", session.reason || "运行中");
      li.append(titleSpan, reasonSpan);
      ul.append(li);
    }
    box.append(ul);
    const tip = createNode(doc, "p", "ekdp-acc-note", "建议选择「排队等待空闲后切号」，待当前回合与待审批操作完成后自动切换；也可选择立即切换，受影响运行中会话后续步骤将改用新账号（首次不命中缓存），进行中的流式请求不保证不受影响，待处理官方审批不会被预先批准。");
    box.append(tip);
    body.append(box);
  }
  if (extraImpactItems.length > 0) {
    const impactBox = createNode(doc, "div", "ekdp-acc-busy-box ekdp-p-col");
    impactBox.append(createNode(doc, "div", "ekdp-acc-busy-head", `以下 ${extraImpactItems.length} 个会话可能受切号影响：`));
    const ul = createNode(doc, "ul", "ekdp-acc-busy-list ekdp-p-col");
    for (const item of extraImpactItems) {
      const li = createNode(doc, "li", "ekdp-acc-busy-item ekdp-p-between");
      const titleSpan = createNode(doc, "span", "ekdp-acc-busy-title");
      titleSpan.title = item.title || item.id || "";
      titleSpan.textContent = item.title || item.id || "未命名会话";
      const reasonSpan = createNode(doc, "span", "ekdp-acc-busy-reason", `${item.reason || "受影响"}${item.impactOnly ? "（仅影响提示）" : ""}`);
      li.append(titleSpan, reasonSpan);
      ul.append(li);
    }
    impactBox.append(ul);
    body.append(impactBox);
  }
  if (warnings.length > 0 && !preflight.requiresLogin) {
    const list = createNode(doc, "ul", "ekdp-acc-warnings");
    for (const item of warnings) {
      const li = doc.createElement("li");
      li.textContent = item;
      list.append(li);
    }
    body.append(list);
  }
  if (error) {
    const errEl = createNode(doc, "p", "ekdp-acc-alert ekdp-acc-alert--danger");
    errEl.setAttribute("role", "alert");
    errEl.textContent = error;
    body.append(errEl);
  }
  const actions = createNode(doc, "div", "ekdp-acc-footer-actions");
  if (showBack && typeof onBack === "function") {
    actions.append(
      track(kit.createButton({
        label: "返回列表",
        variant: "ghost",
        size: "sm",
        disabled: busy,
        onClick: onBack
      }))
    );
  }
  actions.append(
    track(kit.createButton({
      label: "取消",
      variant: "secondary",
      size: "sm",
      disabled: busy,
      onClick: onCancel
    }))
  );
  if (preflight.requiresLogin) {
    actions.append(
      track(kit.createButton({
        label: busy ? "准备中…" : "重新登录",
        variant: "primary",
        size: "sm",
        disabled: busy || !preflight.vaultUnlocked,
        loading: busy,
        onClick: onRelogin
      }))
    );
  } else if (hasBusy) {
    actions.append(
      track(kit.createButton({
        label: busyKind === "force" ? "正在切换…" : "仍然立即切换",
        variant: "secondary",
        size: "sm",
        disabled: busy || !canForce,
        loading: busyKind === "force",
        onClick: onForceConfirm
      })),
      track(kit.createButton({
        label: busyKind === "wait" ? "正在排队…" : "排队等待空闲后切号",
        variant: "primary",
        size: "sm",
        disabled: busy || !canForce,
        loading: busyKind === "wait",
        onClick: onWaitUntilIdle
      }))
    );
  } else {
    actions.append(
      track(kit.createButton({
        label: busyKind === "confirm" ? "正在切换…" : "确认切换",
        variant: "primary",
        size: "sm",
        disabled: busy || !preflight.canSwitch,
        loading: busyKind === "confirm",
        onClick: onConfirm
      }))
    );
  }
  body.append(actions);
  return body;
}

// plugins/accounts-src/src/ui/relay-settings.js
function createRelaySettings(doc, kit, relay) {
  const element = createNode(doc, "section", "ekdp-acc-row ekdp-acc-relay-settings");
  const copy = createNode(doc, "div", "ekdp-acc-banner-copy ekdp-p-col");
  const heading = createNode(doc, "h4", "ekdp-acc-heading", "撞限接力");
  const status = createNode(doc, "div", "ekdp-acc-sub", "正在读取接力设置…");
  status.setAttribute("role", "status");
  const controls = createNode(doc, "div", "ekdp-acc-banner-actions");
  copy.append(heading, status);
  element.append(copy, controls);
  const disposers = [];
  let disposed = false;
  let prefs;
  let busy = false;
  function render() {
    if (disposed || !prefs) return;
    flushDisposers(disposers);
    controls.replaceChildren();
    for (const [key, label] of [["enabled", "撞限时提示接力"], ["autoContinueAfterSwitch", "默认勾选续跑"]]) {
      const toggle = kit.createSwitch({
        label,
        ariaLabel: label,
        checked: prefs[key],
        disabled: busy,
        onChange: (checked) => void run(async () => {
          await relay.savePref(key, checked);
          return "撞限接力设置已保存。";
        })
      });
      disposers.push(toggle);
      controls.append(toggle);
    }
    const checkButton = kit.createButton({
      label: "立即检查撞限接力",
      size: "sm",
      disabled: busy,
      onClick: () => void run(async () => (await relay.check(true)).message || "检查已结束。")
    });
    disposers.push(checkButton);
    controls.append(checkButton);
  }
  async function run(action) {
    if (disposed || busy) return;
    busy = true;
    status.textContent = "正在处理…";
    render();
    try {
      const message = await action();
      if (!disposed) status.textContent = message;
    } catch (cause) {
      if (!disposed) status.textContent = `接力设置未保存：${formatError(cause)}。可重新操作。`;
    } finally {
      busy = false;
      render();
    }
  }
  const stopPrefs = relay.subscribePrefs((saved) => {
    prefs = saved;
    render();
  });
  async function loadPrefs() {
    flushDisposers(disposers);
    controls.replaceChildren();
    status.textContent = "正在读取接力设置…";
    try {
      const saved = await relay.getPrefs();
      if (disposed) return;
      prefs ??= saved;
      status.textContent = "遇到用量限制时，可换用还有额度的账号。";
      render();
    } catch (cause) {
      if (disposed) return;
      status.textContent = `暂时无法读取接力设置：${formatError(cause)}。`;
      const retry = kit.createButton({ label: "重试", size: "sm", onClick: () => void loadPrefs() });
      disposers.push(retry);
      controls.append(retry);
    }
  }
  void loadPrefs();
  return {
    element,
    dispose() {
      disposed = true;
      stopPrefs();
      flushDisposers(disposers);
      element.remove();
    }
  };
}

// plugins/accounts-src/src/ui/guide.js
var SVG_NS = "http://www.w3.org/2000/svg";
function createArrowSvg(doc) {
  const svg = doc.createElementNS(SVG_NS, "svg");
  for (const [k, v] of Object.entries({
    class: "ekdp-acc-flow-arrow-svg",
    width: 14,
    height: 16,
    viewBox: "0 0 14 16",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": 1.6,
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true"
  })) {
    svg.setAttribute(k, String(v));
  }
  const stem = doc.createElementNS(SVG_NS, "path");
  stem.setAttribute("d", "M7 1v12M3.5 9.5 7 13l3.5-3.5");
  svg.append(stem);
  return svg;
}
function createFlowConnector(doc, label) {
  const row = createNode(doc, "div", "ekdp-acc-flow-connector");
  row.append(createArrowSvg(doc));
  if (label) row.append(createNode(doc, "span", "ekdp-acc-flow-edge", label));
  return row;
}
function createFlowNode(doc, { tag, title, desc, tone = "neutral" }) {
  const box = createNode(doc, "div", `ekdp-acc-flow-node is-${tone}`);
  const head = createNode(doc, "div", "ekdp-acc-flow-node-head");
  if (tag) head.append(createNode(doc, "span", `ekdp-acc-flow-tag is-${tone}`, tag));
  head.append(createNode(doc, "strong", "ekdp-acc-flow-node-title", title));
  box.append(head);
  if (desc) box.append(createNode(doc, "p", "ekdp-acc-flow-node-desc", desc));
  return box;
}
function buildSwitchFlow(doc) {
  const wrap = createNode(doc, "div", "ekdp-acc-flow");
  wrap.dataset.ekdpAccFlow = "accounts";
  wrap.append(
    createFlowNode(doc, {
      tag: "步骤 1",
      title: "系统钥匙串托管多个账号 + 多窗口额度核对",
      desc: "通过 macOS Keychain / Windows DPAPI 加密保存多个订阅凭据；统一对比 5 小时、每周（新套餐自动标「不适用」）、月度与按量钱包状态。",
      tone: "info"
    }),
    createFlowConnector(doc, "手动点击直切，或业务回合遇 429 撞限"),
    createFlowNode(doc, {
      tag: "步骤 2",
      title: "服务端候选排序 + 跨会话忙碌预检",
      desc: "核心按失败关闭原则筛除不可用账号并推荐最佳候补，同时扫描所有会话运行状态与待处理审批。",
      tone: "neutral"
    })
  );
  const branches = createNode(doc, "div", "ekdp-acc-flow-branches is-three");
  branches.append(
    createFlowNode(doc, {
      tag: "全部空闲",
      title: "零中断原子直切",
      desc: "先备份原凭据再原子写入新号，不退出客户端，现有全部对话完整保留。",
      tone: "success"
    }),
    createFlowNode(doc, {
      tag: "有会话运行中",
      title: "默认排队 / 二次确认直切",
      desc: "主操作为「排队等空闲后自动切」；急需切号可经绑定会话周期的二次确认立即切号，状态变化由 409 自动拦截重检。",
      tone: "info"
    }),
    createFlowNode(doc, {
      tag: "全部暂不可用",
      title: "提示最早恢复等待目标",
      desc: "给出最早窗口重置的账号与预计恢复时刻，不盲切也不空耗额度。",
      tone: "warning"
    })
  );
  wrap.append(
    branches,
    createFlowConnector(doc, "切号原子提交成功"),
    createFlowNode(doc, {
      tag: "步骤 3",
      title: "保留全部对话 + 单回合授权续跑",
      desc: "新账号立即接管后续请求；若由 429 撞限触发，可按用户授权只续跑当前单个失败业务回合。",
      tone: "success"
    })
  );
  return wrap;
}
function buildKeepAliveLinkFlow(doc) {
  const wrap = createNode(doc, "div", "ekdp-acc-flow");
  wrap.dataset.ekdpAccFlow = "keepalive";
  wrap.append(
    createFlowNode(doc, {
      tag: "协同 1",
      title: "切号瞬间自动清理原账号保活，保留常驻标记",
      desc: "切换完成后自动清空原账号的保活任务与临时免确认通行证，防止跨账号串状态；你给重要会话打的「常驻标记」会保留，方便新号继续接管。",
      tone: "info"
    }),
    createFlowConnector(doc, "主任务遇到 429 限流暂停时"),
    createFlowNode(doc, {
      tag: "协同 2",
      title: "额度刷新优先续跑原任务，或直接切备用号",
      desc: "单账号等待额度刷新时，核心会自动暂停保活让路并优先续跑原任务；配置了多个账号时可直接一键切备用号接着跑当前失败回合。",
      tone: "neutral"
    }),
    createFlowConnector(doc, "在新账号上需要短离 1–8 小时"),
    createFlowNode(doc, {
      tag: "协同 3",
      title: "右侧面板「缓存保活」滚轮一键保活或标记常驻",
      desc: "切到新号后可在右侧「缓存保活」面板用 1–8 小时滚轮开启单次或常驻保活（L5 自动折叠），并可按需开启「临期趁热自动压缩」在保活尾声自动瘦身。",
      tone: "success"
    })
  );
  return wrap;
}
function readPref(storageKey) {
  if (!storageKey) return null;
  try {
    return globalThis.localStorage?.getItem?.(storageKey) ?? null;
  } catch {
    return null;
  }
}
function writePref(storageKey, value) {
  if (!storageKey) return;
  try {
    globalThis.localStorage?.setItem?.(storageKey, value);
  } catch {
  }
}
function createAccountsOnboardingGuide(doc, { storageKey = "ekdp:acc:guide-dismissed" } = {}) {
  const disposers = [];
  const stored = readPref(storageKey);
  let userTouched = stored === "1" || stored === "0";
  let open = stored === "0";
  let activeFlow = "accounts";
  const root = createNode(doc, "section", "ekdp-acc-guide-card");
  root.dataset.ekdpAccGuide = "true";
  const head = createNode(doc, "div", "ekdp-acc-guide-head");
  const titleWrap = createNode(doc, "div", "ekdp-acc-guide-title-wrap");
  titleWrap.append(
    createNode(doc, "strong", "ekdp-acc-guide-title", "新手引导 · 多账号直切与联动图解"),
    createNode(doc, "span", "ekdp-acc-guide-lead", "一图看懂零中断直切、429 撞限接力及与缓存保活的协同")
  );
  const toggleBtn = createNode(doc, "button", "ekdp-kit-btn ekdp-kit-btn--ghost ekdp-kit-btn--sm ekdp-acc-guide-toggle");
  toggleBtn.type = "button";
  head.append(titleWrap, toggleBtn);
  const body = createNode(doc, "div", "ekdp-acc-guide-body");
  const switcher = createNode(doc, "div", "ekdp-acc-guide-tabs");
  switcher.setAttribute("role", "tablist");
  switcher.setAttribute("aria-label", "多账号流程图切换");
  const switchTab = createNode(doc, "button", "ekdp-acc-guide-tab", "多账号直切流程");
  switchTab.type = "button";
  switchTab.setAttribute("role", "tab");
  const linkTab = createNode(doc, "button", "ekdp-acc-guide-tab", "缓存保活联动");
  linkTab.type = "button";
  linkTab.setAttribute("role", "tab");
  switcher.append(switchTab, linkTab);
  const switchPane = buildSwitchFlow(doc);
  const linkPane = buildKeepAliveLinkFlow(doc);
  body.append(switcher, switchPane, linkPane);
  root.append(head, body);
  function render() {
    root.classList.toggle("is-open", open);
    body.hidden = !open;
    toggleBtn.textContent = open ? "收起引导" : "展开图解";
    toggleBtn.setAttribute("aria-expanded", String(open));
    const isSwitch = activeFlow === "accounts";
    switchTab.classList.toggle("is-active", isSwitch);
    switchTab.setAttribute("aria-selected", String(isSwitch));
    linkTab.classList.toggle("is-active", !isSwitch);
    linkTab.setAttribute("aria-selected", String(!isSwitch));
    switchPane.hidden = !isSwitch;
    linkPane.hidden = isSwitch;
  }
  function setOpen(next, persist = true) {
    open = Boolean(next);
    if (persist) {
      userTouched = true;
      writePref(storageKey, open ? "0" : "1");
    }
    render();
  }
  const onToggle = () => setOpen(!open, true);
  const onSwitchTab = () => {
    activeFlow = "accounts";
    if (!open) setOpen(true, true);
    else render();
  };
  const onLinkTab = () => {
    activeFlow = "keepalive";
    if (!open) setOpen(true, true);
    else render();
  };
  toggleBtn.addEventListener("click", onToggle);
  switchTab.addEventListener("click", onSwitchTab);
  linkTab.addEventListener("click", onLinkTab);
  disposers.push(
    () => toggleBtn.removeEventListener("click", onToggle),
    () => switchTab.removeEventListener("click", onSwitchTab),
    () => linkTab.removeEventListener("click", onLinkTab)
  );
  render();
  return {
    element: root,
    syncAccountCount(count) {
      if (userTouched) return;
      const shouldOpen = Number(count) <= 1;
      if (open !== shouldOpen) {
        open = shouldOpen;
        render();
      }
    },
    setOpen(next) {
      setOpen(next, true);
    },
    dispose() {
      flushDisposers(disposers);
      root.remove();
    }
  };
}

// plugins/accounts-src/src/ui/manager.js
var MAX_LABEL_LENGTH = 80;
function openDeleteConfirmModal(ctx, styles, fallbackContainer, account, { onConfirmed, onSettled }) {
  const doc = fallbackContainer?.ownerDocument || document;
  const kit = ctx.ui.kit;
  const modalDisposers = [];
  let modal = null;
  let releaseStyle = null;
  let submitting = false;
  let closed = false;
  const content = createNode(doc, "div", "ekdp-acc-root ekdp-acc-modal-content");
  const stopTheme = observeTheme(ctx, content);
  const targetBox = createNode(doc, "div", "ekdp-acc-delete-target ekdp-p-row");
  targetBox.append(createAvatarEl(doc, account.label || account.nickname, account.avatar));
  const targetMeta = createNode(doc, "div", "ekdp-acc-preflight-meta ekdp-p-col");
  const targetName = doc.createElement("strong");
  targetName.textContent = account.label || account.nickname || account.userId;
  const targetSub = doc.createElement("small");
  targetSub.textContent = account.plan ? `${account.nickname || account.userId} · ${account.plan}` : account.nickname || account.userId || "";
  targetMeta.append(targetName, targetSub);
  targetBox.append(targetMeta);
  const desc = createNode(doc, "p", "ekdp-acc-note", "确定要从已保存的多账号列表中删除该账号吗？这会移除本地加密保存的该账号令牌，但不会退出当前官方 Kimi Code 登录会话。");
  const errorEl = createNode(doc, "p", "ekdp-acc-alert ekdp-acc-alert--danger");
  errorEl.setAttribute("role", "alert");
  errorEl.style.display = "none";
  content.append(targetBox, desc, errorEl);
  const footer = createNode(doc, "div", "ekdp-acc-footer-actions");
  let cancelBtn = null;
  let confirmBtn = null;
  const teardown = () => {
    if (closed) return;
    closed = true;
    flushDisposers(modalDisposers);
    const currentModal = modal;
    modal = null;
    currentModal?.dispose?.();
    stopTheme();
    const currentRelease = releaseStyle;
    releaseStyle = null;
    currentRelease?.();
    if (!submitting) onSettled();
  };
  const renderButtons = () => {
    flushDisposers(modalDisposers);
    footer.replaceChildren();
    cancelBtn = kit.createButton({
      label: "取消",
      variant: "secondary",
      size: "sm",
      disabled: submitting,
      onClick: () => teardown()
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
        } catch (cause) {
          submitting = false;
          if (closed) onSettled();
          else {
            errorEl.textContent = formatError(cause);
            errorEl.style.display = "flex";
            renderButtons();
          }
          return;
        }
        try {
          teardown();
          await onConfirmed();
        } finally {
          submitting = false;
          onSettled();
        }
      }
    });
    modalDisposers.push(() => cancelBtn.dispose(), () => confirmBtn.dispose());
    footer.append(cancelBtn, confirmBtn);
  };
  renderButtons();
  content.append(footer);
  const modalOptions = {
    title: "确认删除账号",
    content,
    onClose: () => teardown()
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
      teardown();
      throw cause;
    }
  }
  return {
    dispose() {
      teardown();
    }
  };
}
function mountAccountManager(ctx, element, shared, surface) {
  const { styles, accounts: sharedAccounts, transactions, relay, quickSwitch, refreshQuotas } = shared;
  const doc = element.ownerDocument || document;
  const kit = ctx.ui.kit;
  const isFallback = element.dataset?.ekdpSlotFallback === "true";
  const releaseStyle = styles.acquire(element);
  const root = createNode(doc, surface === "settings" ? "section" : "div", "ekdp-acc-root ekdp-p-root");
  root.dataset.ekdpAccountsView = surface;
  const stopTheme = observeTheme(ctx, root);
  element.replaceChildren(root);
  const beforeRows = createNode(doc, "div", "ekdp-acc-region");
  const statusRegion = createNode(doc, "div", "ekdp-acc-region");
  const afterRows = createNode(doc, "div", "ekdp-acc-region");
  const listWrap = createNode(doc, "div", "ekdp-kit-list-wrap");
  const listEl = createNode(doc, "ul", "ekdp-kit-list");
  const rows = /* @__PURE__ */ new Map();
  listWrap.append(listEl);
  const renderDisposers = [];
  const guide = createAccountsOnboardingGuide(doc);
  const relaySettings = createRelaySettings(doc, kit, relay);
  const lifecycle = new AbortController();
  root.append(beforeRows, guide.element, relaySettings.element, statusRegion, listWrap, afterRows);
  let disposed = false;
  let state;
  let loading = true;
  let busyAction;
  let error;
  let loadError;
  let notice;
  let backupWarning;
  let renamingId;
  let renameText = "";
  let preflight;
  let preflightId;
  let switchError;
  let deleteModal;
  let editComposing = false;
  const blocked = () => Boolean(transactions.active);
  async function runAction(name, work, showError = (cause) => {
    error = formatError(cause);
  }) {
    if (disposed || blocked()) return;
    busyAction = name;
    const release = transactions.acquire(name);
    error = null;
    notice = null;
    render();
    try {
      await work();
    } catch (cause) {
      if (!disposed) await showError(cause);
    } finally {
      busyAction = null;
      release();
    }
  }
  const handleRefreshQuotas = () => runAction("refresh-quotas", async () => {
    await refreshQuotas();
    if (disposed) return;
    notice = "已刷新账号周期额度。";
    await sharedAccounts.load();
  });
  const handleSaveCurrent = () => runAction("save-current", async () => {
    const saved = await ctx.core.request("accounts.saveCurrent", {});
    if (disposed) return;
    notice = `已保存当前账号「${saved?.label || saved?.nickname || "Kimi 账号"}」。`;
    await sharedAccounts.load();
  });
  function cancelPreflight() {
    preflight = null;
    preflightId = null;
    switchError = null;
  }
  const handleBeginAdd = (reloginAccountId) => runAction(reloginAccountId ? `relogin:${reloginAccountId}` : "begin-add", async () => {
    cancelPreflight();
    await ctx.core.request("accounts.beginAdd", reloginAccountId ? { reloginAccountId } : {});
    if (!disposed) await sharedAccounts.load();
  });
  const handleCompleteAdd = (cancel = false) => runAction("complete-add", async () => {
    const result = await (cancel ? sharedAccounts.cancelAdd() : sharedAccounts.detectCompletedAdd());
    if (disposed) return;
    if (result?.cancelled) notice = "已取消添加账号。";
    else if (result?.completed && result.account) notice = `已保存账号「${result.account.label || result.account.nickname}」。`;
    else if (result?.reason) notice = result.reason;
    await sharedAccounts.load();
  });
  const handleOpenSwitch = (account) => runAction(`preflight:${account.id}`, async () => {
    cancelPreflight();
    const id = account.id;
    preflightId = id;
    const result = await preflightAccount(ctx.core, id, { signal: lifecycle.signal });
    if (!disposed && preflightId === id) preflight = result;
  });
  const handleConfirmSwitch = (id, waitUntilIdle, force = false, pending = false) => {
    if (pending ? state?.pendingSwitch?.targetId !== id : preflightId !== id || preflight?.target?.id !== id) return;
    return runAction(pending ? "force-pending" : force ? "switch:force" : waitUntilIdle ? "switch:wait" : "switch:confirm", async () => {
      switchError = null;
      const payload = { id };
      if (force) payload.force = true;
      else if (waitUntilIdle) payload.waitUntilIdle = true;
      if (force) payload.confirmForce = true;
      if (!pending && preflight) {
        Object.assign(payload, buildSwitchBindingParams(preflight, state, { includeWhenMissing: force }));
      }
      const result = await ctx.core.request("accounts.switch", payload);
      if (disposed) return;
      if (result?.queued && result.pendingSwitch?.targetId === id) {
        notice = `已排队等待空闲后切换到「${result.pendingSwitch.targetLabel || id}」。`;
      } else if (result?.switched && result.account?.id === id) {
        dispatchAccountSwitched();
        notice = `当前账号「${result.account.label || result.account.nickname || id}」。现有 ${result.sessionsCount ?? 0} 个会话均保持完整。`;
        backupWarning = result.backupCleanupWarning || null;
      } else {
        throw new Error("切号结果未确认，请核对当前账号。");
      }
      cancelPreflight();
      await sharedAccounts.load();
    }, async (cause) => {
      if (pending) {
        error = formatError(cause);
        return;
      }
      switchError = formatError(cause);
      if (isConfirmationStaleError(cause) && preflightId === id) {
        try {
          const fresh = await preflightAccount(ctx.core, id, { signal: lifecycle.signal });
          if (!disposed && preflightId === id) preflight = fresh;
        } catch {
        }
        if (!disposed) render();
      }
    });
  };
  const handleCancelPending = () => runAction("cancel-pending", async () => {
    await ctx.core.request("accounts.cancelPending", {});
    if (disposed) return;
    notice = "已取消排队切号。";
    await sharedAccounts.load();
  });
  function cancelRename() {
    renamingId = null;
    renameText = "";
    editComposing = false;
  }
  function handleRenameSubmit(id) {
    const label = renameText.trim();
    if (!label || editComposing || renamingId !== id || blocked() || disposed) return;
    if (label.length > MAX_LABEL_LENGTH) {
      error = `账号名称不能超过 ${MAX_LABEL_LENGTH} 个字符。`;
      render();
      return;
    }
    return runAction(`rename:${id}`, async () => {
      await ctx.core.request("accounts.rename", { id, label });
      if (disposed) return;
      cancelRename();
      notice = "已更新账号名称。";
      await sharedAccounts.load();
    });
  }
  function handleOpenDelete(account) {
    if (disposed || deleteModal || blocked()) return;
    const release = transactions.acquire("delete");
    let settled = false;
    const onSettled = () => {
      if (settled) return;
      settled = true;
      deleteModal = void 0;
      release();
    };
    try {
      const modal = openDeleteConfirmModal(ctx, styles, root, account, {
        onSettled,
        async onConfirmed() {
          if (!disposed) {
            if (preflightId === account.id) cancelPreflight();
            notice = `已从已保存列表中删除账号「${account.label || account.nickname}」。`;
          }
          await sharedAccounts.load();
        }
      });
      if (!settled) deleteModal = modal;
    } catch (cause) {
      error = formatError(cause);
      onSettled();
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
    beforeRows.replaceChildren();
    statusRegion.replaceChildren();
    afterRows.replaceChildren();
    const accounts = Array.isArray(state?.accounts) ? state.accounts : [];
    const vaultUnlocked = state?.vaultUnlocked === true;
    const currentAlreadySaved = Boolean(state?.currentAccountId);
    if (!loading && state) guide.syncAccountCount(accounts.length);
    const header = createNode(doc, "div", "ekdp-acc-header ekdp-p-row ekdp-p-wrap ekdp-p-between");
    const titleGroup = createNode(doc, "div", "ekdp-acc-header-title ekdp-p-wrap");
    const heading = createNode(doc, "h3", "ekdp-acc-heading", "多账号管理");
    titleGroup.append(heading);
    if (!loading && state) {
      titleGroup.append(
        track(kit.createBadge({
          label: `${accounts.length} 个已保存`,
          tone: accounts.length > 0 ? "info" : "neutral"
        }))
      );
      if (vaultUnlocked) {
        titleGroup.append(
          track(kit.createBadge({
            label: state.vaultOsKeychain ? keychainLabel(state.vaultOsKeychainBackend) : "凭据库已解锁",
            tone: "success"
          }))
        );
      } else {
        titleGroup.append(
          track(kit.createBadge({
            label: "凭据库未解锁",
            tone: "warning"
          }))
        );
      }
    }
    const headerActions = createNode(doc, "div", "ekdp-acc-header-actions");
    if (vaultUnlocked && accounts.length > 0) {
      headerActions.append(
        track(kit.createButton({
          label: busyAction === "refresh-quotas" ? "刷新中…" : "刷新额度",
          variant: "secondary",
          size: "sm",
          disabled: blocked(),
          loading: busyAction === "refresh-quotas",
          onClick: () => void handleRefreshQuotas()
        }))
      );
    }
    if (accounts.length > 1) {
      headerActions.append(
        track(kit.createButton({
          label: "快速切号",
          variant: "ghost",
          size: "sm",
          disabled: blocked(),
          onClick: () => quickSwitch.open()
        }))
      );
    }
    header.append(titleGroup, headerActions);
    beforeRows.append(header, createNode(doc, "p", "ekdp-acc-intro", "一眼看剩余额度，换个账号继续当前任务。"));
    const current = accounts.find((account) => account.current || account.id === state?.currentAccountId);
    const target = accounts.find((account) => account.id !== current?.id && !account.current && account.status !== "relogin_required" && account.quota?.status !== "auth_rejected" && account.credentialSaved !== false);
    if (current && target) {
      const name = (account) => account.label || account.nickname || account.userId || account.id;
      beforeRows.append(createNode(doc, "p", "ekdp-acc-note", `当前「${name(current)}」 → 可切换到「${name(target)}」`));
    } else if (state?.waitTarget?.known && state.waitTarget.waitUntil) {
      const wt = state.waitTarget;
      const timeStr = formatShortResetTime(wt.waitUntil);
      const winText = wt.blockingWindow ? `${wt.blockingWindow} ` : "";
      beforeRows.append(createNode(doc, "p", "ekdp-acc-note", `当前暂无立即可用账号，预计最早可切换「${wt.label || wt.accountId}」（${winText}约 ${timeStr} 重置，届时需先刷新额度确认）。`));
    }
    if (isFallback) {
      const fb = createNode(doc, "p", "ekdp-acc-alert ekdp-acc-alert--info");
      fb.setAttribute("role", "status");
      fb.textContent = "未命中官方「账户」分区原生挂载点，当前已在降级容器内展示多账号管理面板。";
      beforeRows.append(fb);
    }
    if (error || loadError) {
      const errBox = createNode(doc, "div", "ekdp-acc-alert ekdp-acc-alert--danger");
      errBox.setAttribute("role", "alert");
      const errText = doc.createElement("span");
      errText.textContent = error || loadError;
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
              void sharedAccounts.load();
            }
          }))
        );
      }
      beforeRows.append(errBox);
    }
    if (notice) {
      const okBox = createNode(doc, "p", "ekdp-acc-alert ekdp-acc-alert--success");
      okBox.setAttribute("role", "status");
      okBox.textContent = notice;
      beforeRows.append(okBox);
    }
    if (backupWarning) {
      const warnBox = createNode(doc, "p", "ekdp-acc-alert ekdp-acc-alert--warning");
      warnBox.setAttribute("role", "status");
      warnBox.textContent = backupWarning;
      beforeRows.append(warnBox);
    }
    if (state && !vaultUnlocked) {
      beforeRows.append(createVaultLockedNotice(doc, kit, ctx, track));
    }
    if (state?.pendingSwitch) {
      const pending = state.pendingSwitch;
      const busyCount = Array.isArray(pending.busySessionIds) && pending.busySessionIds.length > 0 ? pending.busySessionIds.length : 1;
      const banner = createNode(doc, "div", "ekdp-acc-banner ekdp-acc-banner--pending");
      banner.setAttribute("role", "status");
      banner.dataset.ekdpAccPending = "true";
      const copy = createNode(doc, "div", "ekdp-acc-banner-copy ekdp-p-col");
      const titleLine = createNode(doc, "div", "ekdp-acc-banner-title", `排队切号中：目标「${pending.targetLabel || pending.targetId}」`);
      titleLine.append(track(kit.createBadge({ label: `等待 ${busyCount} 个会话`, tone: "warning" })));
      const desc = createNode(doc, "div", "ekdp-acc-banner-desc", "待运行中的会话与审批全部空闲后，核心将自动执行原子切号。");
      copy.append(titleLine, desc);
      const bannerActions = createNode(doc, "div", "ekdp-acc-banner-actions");
      bannerActions.append(
        track(kit.createButton({
          label: busyAction === "force-pending" ? "切换中…" : "立即切换",
          variant: "primary",
          size: "sm",
          disabled: blocked(),
          loading: busyAction === "force-pending",
          onClick: () => void handleConfirmSwitch(pending.targetId, false, true, true)
        })),
        track(kit.createButton({
          label: busyAction === "cancel-pending" ? "取消中…" : "取消排队",
          variant: "secondary",
          size: "sm",
          disabled: blocked(),
          loading: busyAction === "cancel-pending",
          onClick: () => void handleCancelPending()
        }))
      );
      banner.append(copy, bannerActions);
      beforeRows.append(banner);
    }
    if (state?.addFlow?.active) {
      const flow = state.addFlow;
      const banner = createNode(doc, "div", "ekdp-acc-banner ekdp-p-row ekdp-p-wrap ekdp-p-between");
      banner.setAttribute("role", "status");
      banner.dataset.ekdpAccAddflow = "true";
      const copy = createNode(doc, "div", "ekdp-acc-banner-copy ekdp-p-col");
      const titleLine = createNode(doc, "div", "ekdp-acc-banner-title", flow.mode === "relogin" ? "正在重新登录账号" : "正在添加另一个账号");
      titleLine.append(track(kit.createBadge({ label: "自动检测中", tone: "info" })));
      const settingsSurface = surface === "settings";
      const desc = createNode(doc, "div", "ekdp-acc-banner-desc", settingsSurface ? "当前账号已先加密备份。请前往官方「账户」设置页退出并登录目标账号，登录完成后会自动检测并保存。" : "当前账号已先加密备份。请在官方账户区退出并登录目标账号，登录完成后会自动检测并保存。");
      copy.append(titleLine, desc);
      const bannerActions = createNode(doc, "div", "ekdp-acc-banner-actions");
      if (settingsSurface && typeof ctx.ui.openSettings === "function") {
        bannerActions.append(track(kit.createButton({
          label: "前往官方账户页",
          variant: "ghost",
          size: "sm",
          disabled: blocked(),
          onClick: () => void ctx.ui.openSettings("account").catch(() => {
          })
        })));
      }
      bannerActions.append(
        track(kit.createButton({
          label: busyAction === "complete-add" ? "检测中…" : "检测并保存",
          variant: "primary",
          size: "sm",
          disabled: blocked(),
          loading: busyAction === "complete-add",
          onClick: () => void handleCompleteAdd(false)
        })),
        track(kit.createButton({
          label: "取消",
          variant: "secondary",
          size: "sm",
          disabled: blocked(),
          onClick: () => void handleCompleteAdd(true)
        }))
      );
      banner.append(copy, bannerActions);
      beforeRows.append(banner);
    }
    if (loading) {
      statusRegion.append(track(kit.createLoadingState({ label: "正在读取已保存账号…" })));
    } else if (accounts.length === 0) {
      const emptyDesc = state?.signedIn ? `当前已登录「${state.currentProfile?.nickname || "Kimi Code 账号"}」，点击下方「保存当前账号」即可加入切换列表。` : "请先在官方账户区登录 Kimi Code 订阅账号，再点击「保存当前账号」。";
      statusRegion.append(
        track(kit.createEmptyState({
          title: "暂未保存账号",
          description: emptyDesc,
          action: state?.signedIn ? {
            label: busyAction === "save-current" ? "保存中…" : "保存当前账号",
            variant: "primary",
            size: "sm",
            disabled: !vaultUnlocked || blocked(),
            loading: busyAction === "save-current",
            onClick: () => void handleSaveCurrent()
          } : void 0
        }))
      );
    }
    reconcileRows(accounts, vaultUnlocked);
    if (preflight) {
      const selectedId = preflight.target.id;
      const switchBusyKind = busyAction === "switch:force" ? "force" : busyAction === "switch:wait" ? "wait" : busyAction === "switch:confirm" ? "confirm" : null;
      const bodyEl = buildPreflightBody(doc, ctx, preflight, {
        disposers: renderDisposers,
        busyKind: switchBusyKind,
        error: switchError,
        showBack: false,
        onConfirm: () => void handleConfirmSwitch(selectedId, false),
        onForceConfirm: () => void handleConfirmSwitch(selectedId, false, true),
        onWaitUntilIdle: () => void handleConfirmSwitch(selectedId, true),
        onRelogin: () => void handleBeginAdd(selectedId),
        onCancel: () => {
          if (blocked()) return;
          cancelPreflight();
          render();
        }
      });
      afterRows.append(
        track(kit.createCard({
          title: "安全切号预检",
          description: "切号前已完成跨会话忙碌状态与凭据有效性检查。",
          body: bodyEl
        }))
      );
    }
    const toolbar = createNode(doc, "div", "ekdp-acc-toolbar");
    if (state?.signedIn) {
      toolbar.append(
        track(kit.createButton({
          label: busyAction === "save-current" ? "保存中…" : currentAlreadySaved ? "更新当前账号" : "保存当前账号",
          variant: "secondary",
          size: "sm",
          disabled: !vaultUnlocked || blocked(),
          loading: busyAction === "save-current",
          onClick: () => void handleSaveCurrent()
        }))
      );
    }
    toolbar.append(
      track(kit.createButton({
        label: busyAction === "begin-add" ? "准备中…" : "添加账号",
        variant: "secondary",
        size: "sm",
        disabled: !vaultUnlocked || blocked(),
        loading: busyAction === "begin-add",
        onClick: () => void handleBeginAdd()
      }))
    );
    if (state?.cliRunning) {
      const cliNote = createNode(doc, "span", "ekdp-acc-note", "检测到本机正在运行 kimi 命令行，切换账号会同步生效。");
      toolbar.append(cliNote);
    }
    afterRows.append(toolbar);
  }
  function renderRow(row, account, vaultUnlocked, disposers) {
    let focusRenameInput;
    const track2 = (el) => {
      if (typeof el.dispose === "function") disposers.push(el);
      return el;
    };
    const needsRelogin = account.status === "relogin_required";
    const isRenaming = renamingId === account.id;
    row.replaceChildren();
    row.className = `ekdp-acc-row${account.current ? " is-current" : ""}`;
    row.dataset.ekdpAccId = account.id;
    row.dataset.ekdpAccCurrent = account.current ? "true" : "false";
    const main = createNode(doc, "div", "ekdp-acc-main ekdp-p-row");
    main.append(createAvatarEl(doc, account.label || account.nickname, account.avatar));
    const info = createNode(doc, "div", "ekdp-acc-info ekdp-p-col");
    if (isRenaming) {
      const form = createNode(doc, "form", "ekdp-acc-inline-form");
      const onFormSubmit = (event) => {
        event.preventDefault();
        void handleRenameSubmit(account.id);
      };
      form.addEventListener("submit", onFormSubmit);
      disposers.push(() => form.removeEventListener("submit", onFormSubmit));
      const input = track2(kit.createInput({
        value: renameText,
        placeholder: "输入账号名称（最多 80 字）",
        ariaLabel: "重命名账号",
        onInput: (val) => {
          renameText = val;
        }
      }));
      input.maxLength = MAX_LABEL_LENGTH;
      const onRenameKeyDown = (event) => {
        if (event.key === "Escape" && !event.isComposing && !editComposing && !blocked()) {
          event.preventDefault();
          event.stopPropagation();
          cancelRename();
          render();
        }
      };
      input.addEventListener("keydown", onRenameKeyDown);
      disposers.push(() => input.removeEventListener("keydown", onRenameKeyDown));
      focusRenameInput = input;
      const saveBtn = track2(kit.createButton({
        label: busyAction === `rename:${account.id}` ? "保存中…" : "保存",
        variant: "primary",
        size: "sm",
        type: "submit",
        disabled: blocked(),
        loading: busyAction === `rename:${account.id}`
      }));
      const cancelBtn = track2(kit.createButton({
        label: "取消",
        variant: "secondary",
        size: "sm",
        disabled: blocked(),
        onClick: () => {
          cancelRename();
          render();
        }
      }));
      const startComposition = () => {
        editComposing = true;
      };
      const endComposition = () => {
        editComposing = false;
      };
      input.addEventListener("compositionstart", startComposition);
      input.addEventListener("compositionend", endComposition);
      disposers.push(() => {
        input.removeEventListener("compositionstart", startComposition);
        input.removeEventListener("compositionend", endComposition);
      });
      form.append(input, saveBtn, cancelBtn);
      info.append(form);
    } else {
      const titleLine = createNode(doc, "div", "ekdp-acc-title-line ekdp-p-wrap");
      const nameEl = createNode(doc, "span", "ekdp-acc-name");
      nameEl.title = account.label || account.nickname || account.userId;
      nameEl.textContent = account.label || account.nickname || account.userId;
      titleLine.append(nameEl);
      if (account.plan) {
        titleLine.append(track2(kit.createBadge({ label: account.plan, tone: "neutral" })));
      }
      if (account.current) {
        titleLine.append(track2(kit.createBadge({ label: "✓ 当前", tone: "success" })));
      }
      if (needsRelogin) {
        titleLine.append(track2(kit.createBadge({ label: "需重新登录", tone: "warning" })));
      }
      info.append(titleLine, createQuotaNode(doc, account));
    }
    main.append(info);
    row.append(main);
    if (!isRenaming) {
      const actions = createNode(doc, "div", "ekdp-acc-row-actions");
      if (!account.current) {
        if (needsRelogin) {
          actions.append(
            track2(kit.createButton({
              label: busyAction === `relogin:${account.id}` ? "准备中…" : "重新登录",
              variant: "primary",
              size: "sm",
              disabled: !vaultUnlocked || blocked(),
              loading: busyAction === `relogin:${account.id}`,
              onClick: () => void handleBeginAdd(account.id)
            }))
          );
        } else {
          actions.append(
            track2(kit.createButton({
              label: busyAction === `preflight:${account.id}` ? "检查中…" : "切换",
              variant: "primary",
              size: "sm",
              disabled: !vaultUnlocked || blocked(),
              loading: busyAction === `preflight:${account.id}`,
              onClick: () => void handleOpenSwitch(account)
            }))
          );
        }
      }
      actions.append(
        track2(kit.createButton({
          label: "重命名",
          variant: "ghost",
          size: "sm",
          disabled: blocked(),
          onClick: () => {
            editComposing = false;
            renamingId = account.id;
            renameText = account.label || account.nickname || "";
            render();
          }
        })),
        track2(kit.createButton({
          label: "删除",
          variant: "ghost",
          size: "sm",
          disabled: !vaultUnlocked || blocked(),
          onClick: () => handleOpenDelete(account)
        }))
      );
      row.append(actions);
    }
    return focusRenameInput;
  }
  function reconcileRows(accounts, vaultUnlocked) {
    const visible = !loading && accounts.length > 0;
    listWrap.hidden = !visible;
    const ids = new Set(accounts.map((account) => account.id));
    for (const [id, item] of rows) {
      if (ids.has(id)) continue;
      flushDisposers(item.disposers);
      item.wrapper.remove();
      rows.delete(id);
    }
    if (!visible) return;
    let focus;
    for (const account of accounts) {
      let item = rows.get(account.id);
      if (!item) {
        const wrapper = createNode(doc, "li", "ekdp-kit-list-item");
        const row = createNode(doc, "div", "ekdp-acc-row");
        wrapper.append(row);
        listEl.append(wrapper);
        item = { wrapper, row, disposers: [] };
        rows.set(account.id, item);
      }
      const editing = account.id === renamingId;
      if (item.editing && editing) {
        for (const button of item.row.querySelectorAll("button")) button.disabled = blocked();
        continue;
      }
      const digest = JSON.stringify([account, busyAction, blocked(), vaultUnlocked]);
      if (!editing && !item.editing && item.digest === digest) continue;
      item.editing = editing;
      item.digest = digest;
      flushDisposers(item.disposers);
      focus = renderRow(item.row, account, vaultUnlocked, item.disposers) || focus;
    }
    if (!renamingId) {
      let anchor = listEl.firstElementChild;
      for (const account of accounts) {
        const wrapper = rows.get(account.id).wrapper;
        if (wrapper === anchor) anchor = anchor.nextElementSibling;
        else if (anchor) listEl.insertBefore(wrapper, anchor);
        else listEl.append(wrapper);
      }
    }
    if (focus) {
      focus.focus();
      focus.setSelectionRange?.(focus.value.length, focus.value.length);
    }
  }
  const stopTransactions = transactions.subscribe(render);
  const stopAccounts = sharedAccounts.watch(doc, (snapshot, event) => {
    state = snapshot.state;
    loadError = snapshot.error;
    loading = snapshot.loading;
    if (renamingId && !state?.accounts?.some((item) => item.id === renamingId)) cancelRename();
    if (preflightId && !state?.accounts?.some((item) => item.id === preflightId)) cancelPreflight();
    if (event?.type === "account.switched" && event.refreshAuth) {
      error = null;
      notice = "已完成账号切换。";
      backupWarning = event.backupCleanupWarning || null;
    } else if (event?.type === "account.switch_failed" && event.error) {
      error = String(event.error);
    } else if (event?.type === "account.switch_cancelled") {
      notice = "已取消排队切号。";
    } else if (event?.type === "add.completed") {
      notice = `已保存账号「${event.account.label || event.account.nickname}」。`;
    }
    render();
  });
  return function disposeManager() {
    if (disposed) return;
    disposed = true;
    lifecycle.abort();
    stopAccounts();
    stopTransactions();
    guide.dispose();
    relaySettings.dispose();
    deleteModal?.dispose();
    for (const item of rows.values()) flushDisposers(item.disposers);
    rows.clear();
    flushDisposers(renderDisposers);
    stopTheme();
    root.remove();
    releaseStyle();
  };
}

// plugins/accounts-src/src/ui/account-menu.js
function mountAccountMenu(ctx, container, styles, quickSwitch, cache) {
  const doc = container?.ownerDocument || document;
  const releaseStyle = styles.acquire(container);
  const lifecycle = new AbortController();
  let disposed = false;
  let inFlight = false;
  let pendingRefresh = false;
  let eventHandle = null;
  let renderedDigest = "";
  let stopTheme;
  function clearMenu() {
    stopTheme?.();
    stopTheme = void 0;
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
        acc?.plan || ""
      ])
    );
    if (digest === renderedDigest && container.querySelector?.("[data-ekdp-account-menu]")) {
      return;
    }
    clearMenu();
    renderedDigest = digest;
    const group = createNode(doc, "div", "ekdp-acc-menu-group");
    group.dataset.ekdpAccountMenu = "true";
    stopTheme = observeTheme(ctx, group);
    const sep = createNode(doc, "div", "ui-menu-sep ekdp-acc-menu-sep");
    sep.setAttribute("role", "separator");
    group.append(sep);
    const title = createNode(doc, "div", "ekdp-acc-menu-title", "切换账号");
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
        const span = createNode(doc, "span", "ekdp-acc-menu-avatar is-fallback");
        span.setAttribute("aria-hidden", "true");
        span.textContent = initial;
        return span;
      };
      if (isSafeAvatarUrl(acc.avatar)) {
        const img = createNode(doc, "img", "ekdp-acc-menu-avatar");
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
      const name = createNode(doc, "span", "ekdp-acc-menu-name", displayName);
      btn.append(name);
      if (acc.current) {
        const check = createNode(doc, "span", "ekdp-acc-menu-check", "✓");
        btn.append(check);
      } else if (acc.status === "relogin_required") {
        const meta = createNode(doc, "span", "ekdp-acc-menu-meta", "需重登");
        btn.append(meta);
      } else if (acc.plan) {
        const meta = createNode(doc, "span", "ekdp-acc-menu-meta", String(acc.plan));
        btn.append(meta);
      }
      btn.addEventListener("click", (event) => {
        event?.preventDefault?.();
        event?.stopPropagation?.();
        closeAccountMenu(ctx, doc);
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
    pendingRefresh = true;
    if (inFlight) return;
    inFlight = true;
    try {
      while (pendingRefresh && !disposed) {
        pendingRefresh = false;
        try {
          const next = await readAccounts(ctx.core, lifecycle.signal);
          if (disposed || pendingRefresh) continue;
          const list = Array.isArray(next.accounts) ? next.accounts : [];
          cache.accounts = list;
          renderAccounts(list);
        } catch {
        }
      }
    } finally {
      inFlight = false;
    }
  }
  try {
    eventHandle = ctx.events?.on?.("accounts", () => void refresh()) || null;
  } catch {
  }
  if (Array.isArray(cache.accounts) && cache.accounts.length > 0) {
    renderAccounts(cache.accounts);
  }
  void refresh();
  return function disposeAccountMenu() {
    if (disposed) return;
    disposed = true;
    lifecycle.abort();
    eventHandle?.dispose?.();
    eventHandle = null;
    clearMenu();
    releaseStyle();
  };
}

// plugins/accounts-src/src/state/quick-switch.js
function createQuickSwitchController(ctx, styles, transactions, refreshQuotas) {
  let activeClose = null;
  function closeCurrent() {
    const close = activeClose;
    activeClose = null;
    if (typeof close === "function") close();
  }
  function open(args) {
    closeCurrent();
    const targetId = typeof args === "string" ? args.trim() : args && typeof args === "object" ? typeof args.targetId === "string" ? args.targetId.trim() : typeof args.id === "string" ? args.id.trim() : "" : "";
    let disposed = false;
    let floatingHandle = null;
    let modal = null;
    let releaseStyle = null;
    let stopTheme;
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
    const openedDirectly = Boolean(targetId);
    let selectedId = targetId;
    let generation = 0;
    let readAbort;
    const isCurrent = (token) => !disposed && activeClose === finishClose && generation === token;
    function advance() {
      readAbort?.abort();
      readAbort = new AbortController();
      return ++generation;
    }
    const finishClose = () => {
      if (disposed) return;
      disposed = true;
      ++generation;
      readAbort?.abort();
      if (activeClose === finishClose) activeClose = null;
      const currentFloating = floatingHandle;
      floatingHandle = null;
      currentFloating?.dispose?.();
    };
    activeClose = finishClose;
    const mountContent = (containerEl) => {
      const doc = containerEl?.ownerDocument || globalThis.document;
      if (!doc) return;
      const kit = ctx.ui.kit;
      if (containerEl) {
        containerEl.classList?.add("ekdp-acc-floating-host");
        releaseStyle = styles.acquire(containerEl);
      } else {
        releaseStyle = styles.acquire(doc.documentElement);
      }
      const contentRoot = createNode(doc, "div", "ekdp-acc-root ekdp-acc-modal-content");
      contentRoot.dataset.ekdpAccQuickSwitch = "true";
      stopTheme = observeTheme(ctx, contentRoot);
      const track = (el) => {
        if (el && typeof el.dispose === "function") bodyDisposers.push(() => el.dispose());
        return el;
      };
      async function loadPicker({ preserveError = false } = {}) {
        if (disposed || busyKind) return;
        const token = advance();
        viewMode = "picker";
        selectedId = "";
        preflight = null;
        loading = true;
        if (!preserveError) error = null;
        renderBody();
        try {
          const next = await readAccounts(ctx.core, readAbort.signal);
          if (isCurrent(token)) state = next;
        } catch (cause) {
          if (isCurrent(token)) error = formatError(cause);
        } finally {
          if (isCurrent(token)) {
            loading = false;
            renderBody();
          }
        }
      }
      async function loadPreflight(id, { preserveError = false } = {}) {
        if (disposed || busyKind || !id) return;
        const token = advance();
        selectedId = id;
        viewMode = "preflight";
        loading = true;
        preflight = null;
        if (!preserveError) error = null;
        renderBody();
        try {
          const result = await preflightAccount(ctx.core, id, { signal: readAbort.signal });
          if (isCurrent(token) && selectedId === id) preflight = result;
        } catch (cause) {
          if (isCurrent(token)) error = formatError(cause);
        } finally {
          if (isCurrent(token)) {
            loading = false;
            renderBody();
          }
        }
      }
      async function perform(kind, work) {
        if (busyKind || disposed) return;
        const release = transactions.acquire(`quick:${kind}`);
        if (!release) {
          error = "另一项账号操作正在进行，请稍后重试。";
          renderBody();
          return;
        }
        const token = advance();
        busyKind = kind;
        loading = false;
        error = null;
        renderBody();
        let next;
        try {
          next = await work(() => isCurrent(token));
        } catch (cause) {
          if (isCurrent(token)) {
            error = formatError(cause);
            if (isConfirmationStaleError(cause) && viewMode === "preflight" && selectedId) {
              next = "refresh-preflight";
            }
          }
        } finally {
          release();
          if (isCurrent(token)) {
            busyKind = null;
            if (next === "picker") void loadPicker();
            else if (next === "refresh-preflight") void loadPreflight(selectedId, { preserveError: true });
            else if (next === "close") finishClose();
            else renderBody();
          }
        }
      }
      function runSwitch(id, waitUntilIdle, force = false, pending = false) {
        if (pending ? viewMode !== "picker" || state?.pendingSwitch?.targetId !== id : viewMode !== "preflight" || loading || selectedId !== id || preflight?.target?.id !== id) return;
        return perform(force ? "force" : waitUntilIdle ? "wait" : "confirm", async (current) => {
          const payload = { id };
          if (force) payload.force = true;
          else if (waitUntilIdle) payload.waitUntilIdle = true;
          if (force) payload.confirmForce = true;
          if (!pending && preflight) {
            Object.assign(payload, buildSwitchBindingParams(preflight, state, { includeWhenMissing: force }));
          }
          const result = await ctx.core.request("accounts.switch", payload);
          if (!current()) return;
          if (result?.switched && (!result.account || result.account.id === id)) {
            dispatchAccountSwitched();
            backupWarning = result.backupCleanupWarning;
            const account = result.account || preflight?.target;
            notice = `当前账号「${account?.label || account?.nickname || state?.pendingSwitch?.targetLabel || id}」。可回到原会话继续任务。`;
            viewMode = "result";
          } else if (result?.queued && result.pendingSwitch?.targetId === id) {
            notice = `已加入切号队列：待空闲后自动切换到「${result.pendingSwitch.targetLabel || id}」。`;
            return "picker";
          } else {
            throw new Error("切号结果未确认，请在账号管理中核对当前账号。");
          }
        });
      }
      const runCancelPending = () => perform("cancel-pending", async (current) => {
        await ctx.core.request("accounts.cancelPending", {});
        if (!current()) return;
        notice = "已取消排队切号。";
        return "picker";
      });
      const runRefreshQuotas = () => perform("refresh", async (current) => {
        await refreshQuotas();
        if (!current()) return;
        notice = "已刷新账号周期额度。";
        return "picker";
      });
      const runSaveCurrent = () => perform("save", async (current) => {
        const saved = await ctx.core.request("accounts.saveCurrent", {});
        if (!current()) return;
        notice = `已保存当前账号「${saved?.label || saved?.nickname || "Kimi 账号"}」。`;
        return "picker";
      });
      const runRelogin = (id) => perform("relogin", async (current) => {
        await ctx.core.request("accounts.beginAdd", { reloginAccountId: id });
        if (!current()) return;
        await ctx.ui.openSettings?.("account").catch(() => {
        });
        return "close";
      });
      function renderBody() {
        if (disposed) return;
        flushDisposers(bodyDisposers);
        contentRoot.replaceChildren();
        if (viewMode === "result") {
          const ok = createNode(doc, "p", "ekdp-acc-alert ekdp-acc-alert--success");
          ok.setAttribute("role", "status");
          ok.textContent = notice;
          const warn = createNode(doc, "p", "ekdp-acc-alert ekdp-acc-alert--warning");
          warn.setAttribute("role", "status");
          warn.textContent = backupWarning;
          const foot2 = createNode(doc, "div", "ekdp-acc-footer-actions");
          foot2.append(
            track(kit.createButton({
              label: "关闭",
              variant: "primary",
              size: "sm",
              onClick: () => finishClose()
            }))
          );
          contentRoot.append(ok);
          if (backupWarning) contentRoot.append(warn);
          contentRoot.append(foot2);
          return;
        }
        if (loading) {
          contentRoot.append(
            track(kit.createLoadingState({
              label: viewMode === "preflight" ? "正在核对目标账号与运行中的会话…" : "正在读取已保存账号…"
            }))
          );
          if (viewMode === "preflight" && !openedDirectly) {
            contentRoot.append(track(kit.createButton({ label: "返回列表", size: "sm", onClick: () => void loadPicker() })));
          }
          return;
        }
        if (viewMode === "preflight") {
          if (preflight) {
            const confirmedId = preflight.target.id;
            contentRoot.append(
              buildPreflightBody(doc, ctx, preflight, {
                disposers: bodyDisposers,
                busyKind,
                error,
                showBack: !openedDirectly,
                onBack: () => void loadPicker(),
                onConfirm: () => void runSwitch(confirmedId, false),
                onForceConfirm: () => void runSwitch(confirmedId, false, true),
                onWaitUntilIdle: () => void runSwitch(confirmedId, true),
                onRelogin: () => {
                  if (selectedId === confirmedId) void runRelogin(confirmedId);
                },
                onCancel: () => finishClose()
              })
            );
            return;
          }
          const errEl = createNode(doc, "p", "ekdp-acc-alert ekdp-acc-alert--danger");
          errEl.setAttribute("role", "alert");
          errEl.textContent = error || "无法读取目标账号预检信息。";
          const foot2 = createNode(doc, "div", "ekdp-acc-footer-actions");
          if (!openedDirectly) {
            foot2.append(
              track(kit.createButton({
                label: "返回列表",
                variant: "secondary",
                size: "sm",
                onClick: () => void loadPicker()
              }))
            );
          }
          foot2.append(
            track(kit.createButton({
              label: "关闭",
              variant: "primary",
              size: "sm",
              onClick: () => finishClose()
            }))
          );
          contentRoot.append(errEl, foot2);
          return;
        }
        if (error) {
          const errEl = createNode(doc, "p", "ekdp-acc-alert ekdp-acc-alert--danger");
          errEl.setAttribute("role", "alert");
          errEl.textContent = error;
          contentRoot.append(errEl);
        }
        if (notice) {
          const okEl = createNode(doc, "p", "ekdp-acc-alert ekdp-acc-alert--success");
          okEl.setAttribute("role", "status");
          okEl.textContent = notice;
          contentRoot.append(okEl);
        }
        const vaultUnlocked = state?.vaultUnlocked === true;
        const accounts = Array.isArray(state?.accounts) ? state.accounts : [];
        if (state && !vaultUnlocked) {
          contentRoot.append(createVaultLockedNotice(doc, kit, ctx, track, {
            compact: true,
            onAfterNavigate: () => finishClose()
          }));
        }
        if (state?.pendingSwitch) {
          const pending = state.pendingSwitch;
          const busyCount = Array.isArray(pending.busySessionIds) && pending.busySessionIds.length > 0 ? pending.busySessionIds.length : 1;
          const banner = createNode(doc, "div", "ekdp-acc-banner ekdp-acc-banner--pending");
          banner.setAttribute("role", "status");
          const copy = createNode(doc, "div", "ekdp-acc-banner-copy ekdp-p-col");
          const title = createNode(doc, "div", "ekdp-acc-banner-title", `排队切号：「${pending.targetLabel || pending.targetId}」`);
          const desc = createNode(doc, "div", "ekdp-acc-banner-desc", `等待 ${busyCount} 个忙碌会话空闲后自动切换。`);
          copy.append(title, desc);
          const acts = createNode(doc, "div", "ekdp-acc-banner-actions");
          acts.append(
            track(kit.createButton({
              label: busyKind === "force" ? "切换中…" : "立即切换",
              variant: "primary",
              size: "sm",
              disabled: Boolean(busyKind),
              loading: busyKind === "force",
              onClick: () => void runSwitch(pending.targetId, false, true, true)
            })),
            track(kit.createButton({
              label: busyKind === "cancel-pending" ? "取消中…" : "取消排队",
              variant: "secondary",
              size: "sm",
              disabled: Boolean(busyKind),
              loading: busyKind === "cancel-pending",
              onClick: () => void runCancelPending()
            }))
          );
          banner.append(copy, acts);
          contentRoot.append(banner);
        }
        if (accounts.length === 0) {
          contentRoot.append(
            track(kit.createEmptyState({
              title: "暂未保存可切换账号",
              description: state?.signedIn ? `当前已登录「${state.currentProfile?.nickname || "Kimi 账号"}」，先保存当前账号即可开始管理多个账号。` : "请先在官方「账户」设置页登录并保存账号。",
              action: state?.signedIn && vaultUnlocked ? {
                label: busyKind === "save" ? "保存中…" : "保存当前账号",
                variant: "primary",
                size: "sm",
                disabled: Boolean(busyKind),
                loading: busyKind === "save",
                onClick: () => void runSaveCurrent()
              } : void 0
            }))
          );
        } else {
          const listWrap = createNode(doc, "div", "ekdp-acc-modal-list-wrap");
          listWrap.append(
            track(kit.createList({
              items: accounts,
              emptyText: "暂未保存账号",
              renderItem: (account) => {
                const needsRelogin = account.status === "relogin_required";
                const row = doc.createElement("div");
                row.className = `ekdp-acc-row${account.current ? " is-current" : ""}`;
                const main = createNode(doc, "div", "ekdp-acc-main ekdp-p-row");
                main.append(createAvatarEl(doc, account.label || account.nickname, account.avatar));
                const info = createNode(doc, "div", "ekdp-acc-info ekdp-p-col");
                const titleLine = createNode(doc, "div", "ekdp-acc-title-line ekdp-p-wrap");
                const nameEl = createNode(doc, "span", "ekdp-acc-name", account.label || account.nickname || account.userId);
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
                const actions = createNode(doc, "div", "ekdp-acc-row-actions");
                if (account.current) {
                  actions.append(
                    track(kit.createButton({
                      label: "当前账号",
                      variant: "ghost",
                      size: "sm",
                      disabled: true
                    }))
                  );
                } else if (needsRelogin) {
                  actions.append(
                    track(kit.createButton({
                      label: "重新登录",
                      variant: "secondary",
                      size: "sm",
                      disabled: !vaultUnlocked || Boolean(busyKind),
                      onClick: () => void runRelogin(account.id)
                    }))
                  );
                } else {
                  actions.append(
                    track(kit.createButton({
                      label: "切换",
                      variant: "primary",
                      size: "sm",
                      disabled: !vaultUnlocked || Boolean(busyKind),
                      onClick: () => void loadPreflight(account.id)
                    }))
                  );
                }
                row.append(actions);
                return row;
              }
            }))
          );
          contentRoot.append(listWrap);
        }
        const foot = createNode(doc, "div", "ekdp-acc-footer-actions");
        if (vaultUnlocked && accounts.length > 0) {
          foot.append(
            track(kit.createButton({
              label: busyKind === "refresh" ? "刷新中…" : "刷新额度",
              variant: "ghost",
              size: "sm",
              disabled: Boolean(busyKind),
              loading: busyKind === "refresh",
              onClick: () => void runRefreshQuotas()
            }))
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
                await ctx.ui.openSettings("account").catch(() => {
                });
                finishClose();
              }
            }))
          );
        }
        foot.append(
          track(kit.createButton({
            label: "关闭",
            variant: "secondary",
            size: "sm",
            disabled: Boolean(busyKind),
            onClick: () => finishClose()
          }))
        );
        contentRoot.append(foot);
      }
      try {
        eventHandle = ctx.events.on("accounts", (payload) => {
          if (disposed) return;
          const evt = payload && typeof payload === "object" ? payload : null;
          const hasSwitchError = Boolean(evt?.type === "account.switch_failed" && evt.error);
          if (hasSwitchError) {
            error = String(evt.error);
          }
          if (viewMode === "picker" && !busyKind) {
            void loadPicker({ preserveError: hasSwitchError });
          }
        });
      } catch {
      }
      modal = kit.createModal({
        title: "快速切换账号",
        content: contentRoot,
        ...containerEl ? { container: containerEl } : {},
        onClose: () => finishClose()
      });
      if (targetId) {
        void loadPreflight(targetId);
      } else {
        void loadPicker();
      }
      return () => {
        eventHandle?.dispose?.();
        eventHandle = null;
        flushDisposers(bodyDisposers);
        const dialog = modal;
        modal = null;
        dialog?.dispose?.();
        stopTheme?.();
        stopTheme = void 0;
        releaseStyle?.();
        releaseStyle = null;
      };
    };
    try {
      const view = mountFloating(ctx, () => !disposed && activeClose === finishClose, mountContent, true);
      if (disposed) view.dispose();
      else floatingHandle = view;
    } catch (cause) {
      finishClose();
      ctx.log?.("error", `打开快速切号弹窗失败：${formatError(cause)}`);
    }
  }
  return {
    open,
    dispose: closeCurrent
  };
}

// plugins/accounts-src/src/model/handled.js
var HANDLED_MAX = 128;
var HANDLED_TTL_MS = 30 * 6e4;
function createHandledEntries(now = Date.now) {
  const handled = /* @__PURE__ */ new Map();
  return {
    add(key) {
      handled.delete(key);
      handled.set(key, now() + HANDLED_TTL_MS);
      if (handled.size > HANDLED_MAX) handled.delete(handled.keys().next().value);
    },
    has(key) {
      const expires = handled.get(key);
      if (expires > now()) return true;
      handled.delete(key);
      return false;
    },
    prune(previous, currentKeys) {
      for (const entry of previous) {
        if (!entry.hasEventId && !currentKeys.has(entry.key)) handled.delete(entry.key);
      }
      for (const [key, expires] of handled) {
        if (expires <= now()) handled.delete(key);
      }
    },
    clear: () => handled.clear()
  };
}

// plugins/accounts-src/src/model/recovery.js
function relayEntries(snapshot) {
  const bySession = /* @__PURE__ */ new Map();
  const upsert = (item) => {
    if (!item || !item.sessionId) return;
    const prev = bySession.get(item.sessionId);
    if (!prev) {
      bySession.set(item.sessionId, item);
      return;
    }
    const mergedTurnId = item.turnId || prev.turnId || "";
    const mergedRev = item.contextRevision || prev.contextRevision || "";
    const mergedDetectedAt = item.detectedAt || prev.detectedAt || "";
    const eventId = mergedTurnId || mergedRev || mergedDetectedAt;
    bySession.set(item.sessionId, {
      sessionId: item.sessionId,
      title: item.title || prev.title || "",
      turnId: mergedTurnId,
      contextRevision: mergedRev,
      detectedAt: mergedDetectedAt,
      key: JSON.stringify([item.sessionId, eventId || prev.rawId || item.rawId || item.sessionId]),
      rawId: item.rawId || prev.rawId || "",
      waiting: Boolean(prev.waiting || item.waiting),
      hasEventId: Boolean(eventId)
    });
  };
  for (const entry of Array.isArray(snapshot?.entries) ? snapshot.entries : []) {
    const id = String(entry?.id || "");
    if (!entry || entry.kind === "planner" || id.startsWith("planner:")) continue;
    const attr = entry.attribution;
    if (attr && (attr.failureClass === "keepalive_probe" || attr.providerType && attr.providerType !== "subscription")) continue;
    const sessionId = String(entry.sessionId || (id.startsWith("session:") ? id.slice(8) : id)).trim();
    if (!sessionId) continue;
    const status = String(entry.status || "").toUpperCase();
    const note = String(entry.note || "");
    const limitNote = /^(已监听|尚未触发|未触发)/.test(note) ? "" : note;
    const reason = [entry.kind, entry.reason, limitNote, entry.code, entry.statusCode].join(" ");
    const isLimit = /\b429\b|rate[ _-]?limit|quota|限流|额度/i.test(reason);
    const turnId = String(entry.turnId || attr?.failedTurnId || "").trim();
    const contextRevision = String(entry.contextRevision || "").trim();
    const detectedAt = String(entry.detectedAt || entry.entryKey || "").trim();
    const eventId = turnId || contextRevision || detectedAt;
    upsert({
      sessionId,
      title: entry.title || "",
      turnId,
      contextRevision,
      detectedAt,
      rawId: id,
      key: JSON.stringify([sessionId, eventId || id]),
      waiting: status === "WAITING" && (isLimit || entry.kind === "session" || entry.sessionId || id.startsWith("session:")) || status === "WATCHING" && isLimit,
      hasEventId: Boolean(eventId)
    });
  }
  for (const hit of Array.isArray(snapshot?.rateLimitedSessions) ? snapshot.rateLimitedSessions : []) {
    const attr = hit?.attribution;
    if (attr && (attr.failureClass === "keepalive_probe" || attr.providerType && attr.providerType !== "subscription")) continue;
    const sessionId = String(hit?.sessionId || "").trim();
    if (!sessionId) continue;
    const turnId = String(hit.turnId || attr?.failedTurnId || "").trim();
    const contextRevision = String(hit.contextRevision || "").trim();
    const detectedAt = String(hit.detectedAt || "").trim();
    const eventId = turnId || contextRevision || detectedAt;
    upsert({
      sessionId,
      title: hit.title || "",
      turnId,
      contextRevision,
      detectedAt,
      rawId: `session:${sessionId}`,
      key: JSON.stringify([sessionId, eventId || `session:${sessionId}`]),
      waiting: true,
      hasEventId: Boolean(eventId)
    });
  }
  return Array.from(bySession.values());
}
function relayStillWaiting(snapshot, key) {
  return relayEntries(snapshot).some((entry) => entry.key === key && entry.waiting);
}
function relayAccountName(account) {
  return account?.label || account?.nickname || account?.userId || account?.id || "当前登录账号";
}
function relayCurrentAccount(state) {
  const current = state?.accounts?.find((account) => account.current || account.id === state.currentAccountId);
  const userId = state?.currentProfile?.userId || current?.userId || "";
  const workspaceId = state?.currentProfile?.workspaceId || current?.workspaceId || "";
  const identity = userId || current?.id || state?.currentAccountId;
  return identity ? { identity, userId, workspaceId, name: relayAccountName(current || state.currentProfile) } : null;
}

// plugins/accounts-src/src/ui/relay-card.js
function mountRelayCard(ctx, styles, element, flow, actionsApi) {
  element ??= globalThis.document?.body;
  if (!element) return;
  const doc = element.ownerDocument;
  const kit = ctx.ui.kit;
  const releaseStyle = styles.acquire(element);
  const controls = [];
  const root = createNode(doc, "section", "ekdp-acc-root ekdp-acc-relay-card");
  root.dataset.ekdpAccRelay = "true";
  root.setAttribute("aria-label", "多账号撞限接力确认卡");
  element.append(root);
  const stopTheme = observeTheme(ctx, root);
  const track = (control) => {
    controls.push(control);
    return control;
  };
  const text = (tag, content, className = "") => {
    const node = doc.createElement(tag);
    node.className = className;
    node.textContent = content;
    return node;
  };
  const render = () => {
    flushDisposers(controls);
    const selecting = flow.phase === "confirm" && !flow.canQueue;
    const actions = createNode(doc, "div", "ekdp-acc-footer-actions");
    const button = (label, variant, onClick) => track(kit.createButton({ label, variant, size: "sm", onClick }));
    const head = createNode(doc, "div", "ekdp-acc-relay-head");
    const heading = text("h3", "多账号撞限接力确认卡", "ekdp-acc-heading");
    const closeBtn = createNode(doc, "button", "ekdp-acc-relay-close");
    closeBtn.type = "button";
    closeBtn.textContent = "×";
    closeBtn.title = "收起接力";
    closeBtn.setAttribute("aria-label", "收起接力");
    const onClose = () => actionsApi.collapse();
    closeBtn.addEventListener("click", onClose);
    controls.push(() => closeBtn.removeEventListener("click", onClose));
    head.append(heading, closeBtn);
    const session = text("div", `撞限会话 · ${flow.entry.title || "当前对话"}`);
    if (flow.entry.sessionId) session.title = flow.entry.sessionId;
    const current = text("div", `撞限账号 · ${flow.source.name}`, "ekdp-acc-sub");
    const status = text("p", flow.message, `ekdp-acc-alert ekdp-acc-alert--${flow.tone || "info"}`);
    status.setAttribute("role", flow.tone === "danger" ? "alert" : "status");
    if (typeof ctx.sessions?.open === "function" && flow.entry.sessionId) {
      const sourceLink = text("button", `打开会话 · ${flow.entry.title || "当前对话"}`, "ekdp-acc-session-link");
      sourceLink.type = "button";
      sourceLink.setAttribute("aria-label", sourceLink.textContent);
      sourceLink.title = flow.entry.sessionId;
      const open = () => void Promise.resolve().then(() => ctx.sessions.open(flow.entry.sessionId)).catch((cause) => {
        status.setAttribute("role", "alert");
        status.textContent = `无法打开原会话。${formatError(cause)}`;
      });
      sourceLink.addEventListener("click", open);
      controls.push(() => sourceLink.removeEventListener("click", open));
      session.replaceChildren(sourceLink);
    }
    const progress = text("div", "核对账号 → 切换 → 可选续跑", "ekdp-acc-sub");
    root.replaceChildren(head, session, current, progress);
    const quota = text("div", relayQuotaLabel(flow.candidate), "ekdp-acc-sub");
    if (selecting && flow.candidates.length > 1) {
      root.append(track(kit.createSelect({
        ariaLabel: "选择接力账号",
        value: flow.candidate.account.id,
        options: flow.candidates.map((item, i) => ({ value: item.account.id, label: `${i === 0 ? "推荐 · " : ""}${relayAccountName(item.account)}` })),
        onChange: (id) => {
          if (!actionsApi.canEdit()) return;
          flow.candidate = flow.candidates.find((item) => item.account.id === id) || flow.candidates[0];
          quota.textContent = relayQuotaLabel(flow.candidate);
        }
      })));
    } else {
      const label = flow.phase === "confirm" && !flow.canQueue ? "推荐接力账号" : "接力账号";
      root.append(text("div", `${label} · ${relayAccountName(flow.candidate.account)}`));
    }
    root.append(quota);
    if (selecting) {
      const confirmLabel = () => flow.autoContinue ? "确认切号并续跑" : "确认切号";
      const confirmButton = button(confirmLabel(), "primary", () => void actionsApi.confirm());
      const label = text("label", "", "ekdp-acc-relay-check");
      const checkbox = doc.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = flow.autoContinue;
      const change = () => {
        if (!actionsApi.canEdit()) return;
        flow.autoContinue = checkbox.checked;
        const labelNode = confirmButton.querySelector(".ekdp-kit-btn-label") || confirmButton;
        labelNode.textContent = confirmLabel();
      };
      checkbox.addEventListener("change", change);
      controls.push(() => checkbox.removeEventListener("change", change));
      label.append(checkbox, text("span", "切号后自动无痕续跑原会话"));
      root.append(label);
      actions.append(button("忽略本次", "secondary", () => actionsApi.ignore()), confirmButton);
    } else if (flow.phase === "confirm" && flow.forceConfirmPending) {
      actions.append(
        button("返回", "secondary", () => actionsApi.cancelForceConfirm?.()),
        button("确认仍然立即切换", "secondary", () => void actionsApi.confirmForce?.()),
        button("排队等待空闲后切号", "primary", () => void actionsApi.confirm(true))
      );
    } else if (flow.phase === "confirm") {
      actions.append(button("取消", "secondary", () => actionsApi.ignore()));
      if (flow.preflight?.canForceSwitch === true) {
        actions.append(button("仍然立即切换", "secondary", () => actionsApi.requestForceConfirm?.()));
      }
      actions.append(button("排队等待空闲后切号", "primary", () => void actionsApi.confirm(true)));
    } else if (flow.phase === "result") {
      actions.append(button("关闭", "secondary", () => actionsApi.collapse()));
      if (flow.retry || flow.keep) actions.append(button("放弃本次", "secondary", () => actionsApi.dismiss()));
      if (flow.retry) actions.append(button("重试续跑", "primary", () => void actionsApi.retry()));
    }
    root.append(status);
    if (flow.phase === "confirm") {
      const busyItems = Array.isArray(flow.preflight?.busySessions) ? flow.preflight.busySessions : [];
      const impactItems = Array.isArray(flow.preflight?.impactItems) ? flow.preflight.impactItems : [];
      const seenIds = /* @__PURE__ */ new Set();
      const combinedItems = [];
      for (const item of [...busyItems, ...impactItems]) {
        if (!item) continue;
        const key = `${item.id || ""}:${item.reason || ""}`;
        if (seenIds.has(key)) continue;
        seenIds.add(key);
        combinedItems.push(item);
      }
      if (combinedItems.length > 0) {
        const list = createNode(doc, "ul", "ekdp-acc-warnings");
        for (const item of combinedItems) {
          const suffix = item.impactOnly ? "（仅影响提示）" : "";
          list.append(text("li", `${item.title || item.id} · ${item.reason || "运行中"}${suffix}`));
        }
        root.append(list);
      }
      if (flow.canQueue) {
        if (flow.forceConfirmPending) {
          const confirmBox = createNode(doc, "div", "ekdp-acc-busy-box ekdp-p-col");
          confirmBox.dataset.ekdpAccForceConfirm = "true";
          confirmBox.append(
            text("div", "二次确认：仍然立即切换", "ekdp-acc-busy-head"),
            text("p", `将从「${flow.source.name}」立即切换至「${relayAccountName(flow.candidate.account)}」，受影响的运行中会话后续步骤将改用新账号，进行中的流式请求不保证不受影响；待处理的官方交互或审批不会被预先批准或绕过。`, "ekdp-acc-note")
          );
          root.append(confirmBox);
        } else {
          root.append(text("p", "建议选择「排队等待空闲后切号」；若选择立即切换，受影响会话后续步骤将改用新账号（首次不命中缓存），进行中的流式请求不保证不受影响，官方审批不会被预先批准。", "ekdp-acc-note"));
        }
      }
    }
    if (flow.backupWarning) root.append(text("p", flow.backupWarning, "ekdp-acc-note"));
    if (actions.children.length) root.append(actions);
  };
  render();
  return { render, dispose() {
    flushDisposers(controls);
    stopTheme();
    root.remove();
    releaseStyle();
  } };
}

// plugins/accounts-src/src/state/preferences.js
var RELAY_PREFS_KEY = "relayPrefs";
function createRelayPreferences(storage, onSaved) {
  const listeners = /* @__PURE__ */ new Set();
  let prefs;
  let reading;
  let writing = Promise.resolve();
  let disposed = false;
  function getPrefs() {
    if (prefs) return Promise.resolve(prefs);
    reading ??= Promise.resolve().then(() => storage.get(RELAY_PREFS_KEY)).then((saved) => {
      prefs = Object.freeze({
        enabled: saved?.enabled !== false,
        autoContinueAfterSwitch: saved?.autoContinueAfterSwitch !== false
      });
      return prefs;
    }).finally(() => {
      reading = void 0;
    });
    return reading;
  }
  return {
    getPrefs,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    savePref(key, value) {
      if (key !== "enabled" && key !== "autoContinueAfterSwitch" || typeof value !== "boolean") {
        return Promise.reject(new TypeError("撞限接力设置无效。"));
      }
      const operation = writing.then(async () => {
        const previous = await getPrefs();
        if (disposed) return previous;
        const next = Object.freeze({ ...previous, [key]: value });
        try {
          await storage.set(RELAY_PREFS_KEY, next);
        } catch (cause) {
          prefs = void 0;
          throw cause;
        }
        if (disposed) return next;
        prefs = next;
        for (const listener of listeners) listener(next);
        onSaved(key, value);
        return next;
      });
      writing = operation.catch(() => {
      });
      return operation;
    },
    dispose() {
      disposed = true;
      listeners.clear();
    }
  };
}

// plugins/accounts-src/src/state/relay.js
var freshReadSequence = 0;
var freshParams = () => ({ accountsRead: ++freshReadSequence });
function currentMatches(state, target) {
  const savedId = state?.currentAccountId || state?.accounts?.find((account) => account.current)?.id;
  const userId = state?.currentProfile?.userId || state?.accounts?.find((account) => account.id === savedId)?.userId;
  if (target.id && savedId && target.id !== savedId) return false;
  if (target.userId && userId) return target.userId === userId;
  return Boolean(target.id && target.id === savedId);
}
function createRelayController(ctx, styles, transactions, refreshQuotas) {
  const subscriptions = [];
  const handled = createHandledEntries();
  const abort = new AbortController();
  let checked = /* @__PURE__ */ new Set();
  let entries = [];
  let latestSnapshot;
  let snapshotGeneration = 0;
  let accountGeneration = 0;
  let autoJob;
  let manualJob;
  let draining = false;
  let disposed = false;
  let card;
  let floating;
  let viewGeneration = 0;
  let renderCard;
  const prefs = createRelayPreferences(ctx.storage, (key, value) => {
    if (key !== "enabled") return;
    if (value) void check(true);
    else if (card?.phase === "confirm" || card?.phase === "checking" || card?.phase === "result") dismiss();
    else collapse();
  });
  function updateEntries(snapshot) {
    const next = relayEntries(snapshot);
    const currentKeys = new Set(next.filter((entry) => entry.waiting).map((entry) => entry.key));
    handled.prune(entries, currentKeys);
    checked = new Set([...checked].filter((key) => currentKeys.has(key)));
    entries = next;
  }
  function requestSnapshot(params) {
    const generation = ++snapshotGeneration;
    const request = readAction(ctx.core, "recovery.get", params, abort.signal).then((snapshot) => {
      if (!disposed && generation === snapshotGeneration) updateEntries(snapshot);
      return snapshot;
    });
    latestSnapshot = request;
    return request;
  }
  async function readLatestSnapshot(params) {
    let request = requestSnapshot(params);
    while (!disposed) {
      try {
        const snapshot = await request;
        if (request === latestSnapshot) return snapshot;
      } catch (cause) {
        if (request === latestSnapshot) throw cause;
      }
      request = latestSnapshot;
    }
  }
  async function freshAccountState() {
    while (!disposed) {
      const generation = accountGeneration;
      const state = await readAccounts(ctx.core, abort.signal, freshParams());
      if (generation === accountGeneration) return state;
    }
  }
  const readSessions = () => readAction(ctx.core, "sessions.list", freshParams(), abort.signal);
  const active = (flow) => !disposed && card === flow;
  function collapse() {
    ++viewGeneration;
    const view = floating;
    floating = void 0;
    renderCard = void 0;
    view?.dispose();
    if (card?.phase === "result" && !card.retry && !card.keep) card = void 0;
  }
  function dismiss(remember = false) {
    if (remember && card) handled.add(card.entry.key);
    collapse();
    card = void 0;
    if (remember && !disposed) void check();
  }
  function showCard(flow) {
    if (floating) return true;
    const generation = ++viewGeneration;
    const isCurrent = () => active(flow) && generation === viewGeneration;
    const handle = mountFloating(ctx, isCurrent, (element) => {
      const view = mountRelayCard(ctx, styles, element, flow, {
        canEdit: () => isCurrent() && flow.phase === "confirm",
        collapse: () => {
          if (isCurrent()) collapse();
        },
        dismiss: () => {
          if (isCurrent() && flow.phase === "result") dismiss(true);
        },
        ignore: () => {
          if (isCurrent() && flow.phase === "confirm") dismiss(true);
        },
        confirm: (wait) => {
          if (isCurrent()) return confirmSwitch(flow, wait);
        },
        requestForceConfirm: () => {
          if (!isCurrent() || flow.phase !== "confirm" || !flow.canQueue || flow.preflight?.canForceSwitch !== true) return;
          flow.forceConfirmPending = true;
          setPhase(flow, "confirm", "请二次确认是否仍然立即切换：受影响会话后续步骤将改用新账号，进行中的流式请求不保证不受影响。", "warning");
        },
        cancelForceConfirm: () => {
          if (!isCurrent() || flow.phase !== "confirm" || !flow.forceConfirmPending) return;
          flow.forceConfirmPending = false;
          setPhase(flow, "confirm", "有会话仍在运行，建议排队等待空闲后切号。", "warning");
        },
        confirmForce: () => {
          if (isCurrent() && flow.phase === "confirm" && flow.canQueue && flow.forceConfirmPending && flow.preflight?.canForceSwitch === true) {
            return confirmSwitch(flow, false, true);
          }
        },
        retry: () => {
          if (isCurrent() && flow.retry) return continueSession(flow);
        }
      });
      if (!view) return;
      renderCard = view.render;
      return () => {
        if (renderCard === view.render) renderCard = void 0;
        view.dispose();
      };
    }, true);
    if (!isCurrent() || !handle.mounted && !renderCard) {
      handle.dispose();
      return false;
    }
    floating = handle;
    return true;
  }
  async function inspect(manual) {
    if ((card?.phase === "confirm" || card?.keep || card?.retry) && !entries.some((entry2) => entry2.key === card.entry.key && entry2.waiting)) {
      finish(card, "原会话已离开本次撞限等待。", "info", { handledResult: true });
    }
    if (card) {
      if (manual && !floating) {
        const opened2 = showCard(card);
        return { opened: opened2, message: opened2 ? "已重新打开本次撞限接力。" : "当前无法显示撞限接力确认卡。" };
      }
      return { opened: Boolean(floating), message: floating ? card.message : "接力已收起，可通过「立即检查撞限接力」打开。" };
    }
    const pending = entries.filter((entry2) => entry2.waiting && !handled.has(entry2.key) && (manual || !checked.has(entry2.key)));
    if (!pending.length) return { message: "没有新的会话等待撞限接力。" };
    let state = await readAccounts(ctx.core, abort.signal);
    if (disposed) return {};
    if (state.vaultUnlocked !== true) return { message: "解锁凭据库后可检查接力账号。" };
    if (state.pendingSwitch || state.addFlow?.active) return { message: "请先完成当前的切号或登录流程。" };
    const source = relayCurrentAccount(state);
    if (!source) return { message: "请先登录 Kimi Code 账号。" };
    if (relayAlternateAccounts(state).some((account) => !relayQuotaFresh(account.quota, Date.now()))) {
      try {
        await refreshQuotas();
      } catch (cause) {
        if (!disposed) ctx.log?.("warn", `刷新接力账号额度失败：${formatError(cause)}`);
      }
      if (disposed) return {};
      state = await readAccounts(ctx.core, abort.signal);
    }
    const settings = await prefs.getPrefs();
    if (disposed || !settings.enabled || state.vaultUnlocked !== true || state.pendingSwitch || state.addFlow?.active || relayCurrentAccount(state)?.identity !== source.identity) return { message: "账号状态已变化，请重新检查。" };
    const candidates = relayCandidates(state, Date.now());
    const wanted = new Set(pending.map((entry2) => entry2.key));
    const focused = ctx.activeSessionId?.();
    const available = entries.filter((entry2) => entry2.waiting && wanted.has(entry2.key) && !handled.has(entry2.key));
    const entry = available.find((item) => item.sessionId === focused) || available[0];
    if (!entry) return { message: "会话已离开本次撞限等待。" };
    if (!candidates.length) {
      const waitTarget = computeRelayWaitTarget(state, Date.now());
      for (const item of available) checked.add(item.key);
      if (waitTarget?.known && waitTarget.waitUntil) {
        const timeStr = formatShortResetTime(waitTarget.waitUntil);
        const winLabel = waitTarget.blockingWindow ? `${waitTarget.blockingWindow}预计 ${timeStr} 重置` : `预计 ${timeStr} 重置`;
        return {
          waitTarget,
          message: `暂无立即可切换的账号。最早可等待「${waitTarget.label || waitTarget.accountId}」（${winLabel}，届时将先刷新额度确认）。`
        };
      }
      return {
        waitTarget,
        message: "暂无符合安全接力条件的可用账号（需具备可用额度、非未知窗口且允许切换）。请等待额度恢复或添加账号后重试。"
      };
    }
    card = {
      entry,
      source,
      candidates,
      candidate: candidates[0],
      autoContinue: settings.autoContinueAfterSwitch,
      phase: "confirm",
      message: "确认前会核对目标账号和原会话。你可以选择切号后续跑。"
    };
    const opened = showCard(card);
    if (!opened) dismiss();
    return { opened, message: opened ? "已找到可接力账号。" : "当前无法显示撞限接力确认卡。" };
  }
  async function drain() {
    while (!disposed && (manualJob || autoJob)) {
      const manual = Boolean(manualJob);
      const job = manualJob || autoJob;
      if (manual) manualJob = void 0;
      else autoJob = void 0;
      try {
        const settings = await prefs.getPrefs();
        if (!settings.enabled || disposed) {
          job.resolve({ message: "撞限接力提示已关闭。" });
          continue;
        }
        await readLatestSnapshot(manual ? { force: true } : {});
        job.resolve(disposed ? {} : await inspect(manual));
      } catch (cause) {
        const message = `检查撞限接力失败：${formatError(cause)}`;
        if (!disposed) ctx.log?.("warn", message);
        job.resolve({ message });
      }
    }
    draining = false;
  }
  function check(manual = false) {
    if (disposed) return Promise.resolve({});
    let job = manual ? manualJob : autoJob;
    if (!job) {
      let resolve;
      const promise = new Promise((done) => {
        resolve = done;
      });
      job = { promise, resolve };
      if (manual) manualJob = job;
      else autoJob = job;
    }
    if (!draining) {
      draining = true;
      void Promise.resolve().then(drain);
    }
    return job.promise;
  }
  function setPhase(flow, phase, message, tone = "info") {
    flow.phase = phase;
    flow.message = message;
    flow.tone = tone;
    renderCard?.();
  }
  function finish(flow, message, tone, { retry = false, handledResult = false, keep = false } = {}) {
    flow.retry = retry;
    flow.keep = keep;
    if (handledResult) handled.add(flow.entry.key);
    setPhase(flow, "result", message, tone);
    if (!floating && !retry && !keep) card = void 0;
  }
  async function continueSession(flow, existingRelease) {
    if (!active(flow)) {
      existingRelease?.();
      return;
    }
    const release = existingRelease || transactions.acquire("relay-continue");
    if (!release) {
      finish(flow, "另一项账号操作正在进行。你仍可回到原会话或稍后重试。", "warning", { retry: true });
      return;
    }
    const target = flow.candidate.account;
    const currentName = `当前账号「${relayAccountName(target)}」`;
    flow.retry = false;
    setPhase(flow, "continuing", `${currentName}，正在核对原会话并准备续跑…`);
    let submitted = false;
    try {
      const [snapshot, sessions] = await Promise.all([readLatestSnapshot(freshParams()), readSessions()]);
      const accountState = await freshAccountState();
      if (!active(flow)) return;
      const session = sessions?.items?.find((item) => item.id === flow.entry.sessionId);
      if (!session || session.archived || !relayStillWaiting(snapshot, flow.entry.key)) {
        finish(flow, `${currentName}。原会话已离开本次撞限等待，请查看会话进度。`, "info", { handledResult: true });
        return;
      }
      if (!currentMatches(accountState, target) || accountState.pendingSwitch || accountState.addFlow?.active) {
        finish(flow, `当前账号「${relayCurrentAccount(accountState)?.name || "未登录"}」与接力目标不同。请核对账号后回到原会话或重试续跑。`, "warning", { retry: true });
        return;
      }
      flow.accountChanged = false;
      if (session.busy || session.main_turn_active || session.pending_interaction && session.pending_interaction !== "none") {
        throw new Error("原会话正在运行或等待处理");
      }
      const params = {
        id: flow.entry.sessionId,
        expectedAccountId: target.id || "",
        expectedAccountUserId: target.userId || ""
      };
      if (flow.entry.contextRevision) params.expectedContextRevision = flow.entry.contextRevision;
      if (flow.entry.turnId) params.expectedTurnId = flow.entry.turnId;
      if (flow.bindingEpoch > 0) params.expectedBindingEpoch = flow.bindingEpoch;
      const result = await ctx.core.request("sessions.continue", params);
      if (!active(flow)) return;
      submitted = !result?.alreadyAdvanced;
      const endingState = await freshAccountState();
      if (!active(flow)) return;
      const accountChanged = flow.accountChanged || !currentMatches(endingState, target);
      const receipt = submitted ? "续跑请求已送达原会话。" : "原会话已推进或离开本次撞限等待。";
      const endingName = relayCurrentAccount(endingState)?.name || "未登录";
      finish(
        flow,
        `当前账号「${endingName}」。${receipt}${accountChanged ? "账号已再次变化，请查看原会话。" : ""}`,
        accountChanged ? "warning" : "success",
        { handledResult: true }
      );
    } catch (cause) {
      if (!active(flow)) return;
      if (submitted) {
        finish(flow, "续跑已送达原会话。当前账号未核实，请查看原会话和账号列表。", "warning", { handledResult: true });
      } else {
        finish(flow, `续跑未确认：${formatError(cause)}。原会话仍可打开，请先查看进度，再决定是否重试。`, "warning", { retry: true });
      }
    } finally {
      release();
    }
  }
  async function completeSwitch(flow, details, fromEvent = false, existingRelease) {
    if (!fromEvent) dispatchAccountSwitched();
    flow.backupWarning = details.backupCleanupWarning;
    flow.forceConfirmPending = false;
    if (details.bindingEpoch) flow.bindingEpoch = details.bindingEpoch;
    if (flow.autoContinue) {
      if (details.continueError) {
        try {
          const endingState = await freshAccountState();
          if (!active(flow)) return;
          const endingName = relayCurrentAccount(endingState)?.name || "未登录";
          finish(
            flow,
            `当前账号「${endingName}」，切号已生效，但续跑未确认：${details.continueError}。原会话仍可打开，请先查看进度，再决定是否重试。`,
            "warning",
            { retry: true }
          );
        } catch {
          if (active(flow)) finish(flow, `切号已生效，但续跑未确认：${details.continueError}。原会话仍可打开，请先查看进度。`, "warning", { retry: true });
        } finally {
          existingRelease?.();
        }
        return;
      }
      if (details.continued === true || details.continueResult?.alreadyAdvanced) {
        try {
          const endingState = await freshAccountState();
          if (!active(flow)) return;
          const target = flow.candidate.account;
          const accountChanged = flow.accountChanged || !currentMatches(endingState, target);
          const endingName = relayCurrentAccount(endingState)?.name || "未登录";
          const receipt = details.continued ? "续跑请求已送达原会话。" : "原会话已推进或离开本次撞限等待。";
          finish(
            flow,
            `当前账号「${endingName}」。${receipt}${accountChanged ? "账号已再次变化，请查看原会话。" : ""}`,
            accountChanged ? "warning" : "success",
            { handledResult: true }
          );
        } catch (cause) {
          if (active(flow)) finish(flow, "续跑已送达原会话。当前账号未核实，请查看原会话和账号列表。", "warning", { handledResult: true });
        } finally {
          existingRelease?.();
        }
        return;
      }
      return continueSession(flow, existingRelease);
    }
    try {
      setPhase(flow, "continuing", "切号已提交，正在复核当前登录账号…");
      const state = await freshAccountState();
      if (!active(flow)) return;
      const name = relayCurrentAccount(state)?.name || "未登录";
      const matches = currentMatches(state, flow.candidate.account) && !flow.accountChanged;
      finish(
        flow,
        `当前账号「${name}」。${matches ? "已切换账号，可打开原会话手动继续。" : "当前账号已变化，请核对后再继续。"}`,
        matches ? "success" : "warning",
        { keep: true }
      );
    } catch (cause) {
      if (active(flow)) finish(flow, `切号已提交，当前账号未核实。${formatError(cause)}。请回到原会话查看。`, "warning", { keep: true });
    } finally {
      existingRelease?.();
    }
  }
  function queuedEvent(flow, event) {
    const targetId = flow.candidate.account.id;
    if (event.type === "account.switched" && event.accountId === targetId) {
      void completeSwitch(flow, event, true);
    } else if (event.type === "account.switch_failed" && event.accountId === targetId) {
      setPhase(flow, "confirm", `排队切号失败：${formatError(event.error)}。可重新确认。`, "danger");
    } else if (event.type === "account.switch_cancelled" || event.type === "account.switched" || event.type === "account.switch_queued" && (event.pendingSwitch?.targetId !== targetId || event.pendingSwitch?.queuedAt > flow.queuedAt)) {
      flow.canQueue = false;
      setPhase(flow, "confirm", "排队切号已取消或被替换。可重新核对后继续。", "warning");
    }
  }
  async function confirmSwitch(flow, waitUntilIdle = false, forceConfirm = false) {
    if (!active(flow) || flow.phase !== "confirm" || waitUntilIdle && !flow.canQueue || forceConfirm && (!flow.canQueue || !flow.forceConfirmPending)) return;
    const release = transactions.acquire("relay-switch");
    if (!release) {
      setPhase(flow, "confirm", "另一项账号操作正在进行，请稍后确认。", "warning");
      return;
    }
    let releaseHere = true;
    const target = flow.candidate.account;
    const confirmedPreflight = forceConfirm ? flow.preflight : null;
    flow.accountChanged = false;
    setPhase(flow, "checking", `正在核对目标账号「${relayAccountName(target)}」和原会话…`);
    const retry = (message, tone = "warning") => setPhase(flow, "confirm", message, tone);
    try {
      const sessions = await readSessions();
      if (!active(flow)) return;
      const session = sessions?.items?.find((item) => item.id === flow.entry.sessionId);
      const preflight = await preflightAccount(ctx.core, target.id, { model: session?.model, signal: abort.signal });
      const [snapshot, state] = await Promise.all([readLatestSnapshot(freshParams()), freshAccountState()]);
      const settings = await prefs.getPrefs();
      if (!active(flow) || !settings.enabled) return;
      const latestTarget = state.accounts?.find((account) => account.id === target.id);
      if (!session || session.archived || !relayStillWaiting(snapshot, flow.entry.key)) {
        flow.forceConfirmPending = false;
        finish(flow, "原会话已离开本次撞限等待，请查看会话进度。", "info");
        return;
      }
      if (flow.accountChanged || relayCurrentAccount(state)?.identity !== flow.source.identity || preflight.target.current) {
        flow.forceConfirmPending = false;
        retry("当前账号已变化。请核对账号，原会话仍可打开。");
        return;
      }
      if (state.pendingSwitch || state.addFlow?.active) {
        flow.forceConfirmPending = false;
        retry("请先完成当前的切号或登录流程，再确认接力。");
        return;
      }
      if (forceConfirm && confirmedPreflight && (confirmedPreflight.bindingEpoch && preflight.bindingEpoch && confirmedPreflight.bindingEpoch !== preflight.bindingEpoch || confirmedPreflight.target?.id !== preflight.target?.id)) {
        flow.preflight = preflight;
        flow.forceConfirmPending = false;
        retry("确认信息已过期（账号绑定周期已变化），已刷新预检，请重新确认后再切换。");
        return;
      }
      flow.preflight = preflight;
      if (preflight.bindingEpoch) flow.bindingEpoch = preflight.bindingEpoch;
      else if (state.bindingEpoch) flow.bindingEpoch = state.bindingEpoch;
      const busy = Boolean(preflight.busySessions?.length) || preflight.canSwitch === false && Boolean(preflight.impactItems?.length);
      const locked = !state.vaultUnlocked || !preflight.vaultUnlocked;
      const expired = !latestTarget || latestTarget.status === "relogin_required" || latestTarget.quota?.status === "auth_rejected" || latestTarget.credentialSaved === false || preflight.requiresLogin || Boolean(target.userId && latestTarget.userId !== target.userId);
      flow.canQueue = busy && !locked && !expired && preflight.canForceSwitch === true;
      if (locked || expired || !(preflight.canSwitch && !busy) && !((waitUntilIdle || forceConfirm) && flow.canQueue)) {
        flow.forceConfirmPending = false;
        retry(locked ? "加密凭据库已锁定，请解锁后重试。" : expired ? "接力账号已失效，请在账号管理中重新登录。" : flow.canQueue ? "有会话仍在运行，建议「排队等待空闲后切号」；若确需立即切换可点「仍然立即切换」。" : "目标账号暂无法切换，请重新检查。");
        return;
      }
      flow.events = [];
      setPhase(flow, waitUntilIdle ? "queueing" : "switching", waitUntilIdle ? "正在提交排队切号…" : `正在切换到「${relayAccountName(target)}」…`);
      const bindingSource = confirmedPreflight || preflight;
      const bindingParams = buildSwitchBindingParams(bindingSource, state, { includeWhenMissing: forceConfirm });
      const switchPayload = {
        id: target.id,
        ...bindingParams,
        ...session?.model ? { activeModel: session.model } : {}
      };
      if (forceConfirm) {
        switchPayload.force = true;
        switchPayload.confirmForce = true;
        switchPayload.expectedSessionId = flow.entry.sessionId;
        switchPayload.expectedContextRevision = flow.entry.contextRevision || "";
        switchPayload.expectedTurnId = flow.entry.turnId || "";
        if (flow.autoContinue && flow.entry.turnId) switchPayload.continueTurnId = flow.entry.turnId;
      } else if (waitUntilIdle) {
        switchPayload.waitUntilIdle = true;
        if (flow.entry.sessionId) switchPayload.expectedSessionId = flow.entry.sessionId;
        if (flow.entry.contextRevision) switchPayload.expectedContextRevision = flow.entry.contextRevision;
        if (flow.entry.turnId) switchPayload.expectedTurnId = flow.entry.turnId;
      } else if (Object.keys(bindingParams).length > 0 && flow.entry.sessionId) {
        switchPayload.expectedSessionId = flow.entry.sessionId;
        if (flow.entry.contextRevision) switchPayload.expectedContextRevision = flow.entry.contextRevision;
        if (flow.entry.turnId) switchPayload.expectedTurnId = flow.entry.turnId;
        if (flow.autoContinue && flow.entry.turnId) switchPayload.continueTurnId = flow.entry.turnId;
      }
      const result = await ctx.core.request("accounts.switch", switchPayload);
      if (!active(flow)) return;
      if (result?.switched && result.account?.id === target.id) {
        releaseHere = false;
        await completeSwitch(flow, result, false, release);
      } else if (waitUntilIdle && result?.queued && result.pendingSwitch?.targetId === target.id) {
        flow.forceConfirmPending = false;
        flow.queuedAt = result.pendingSwitch.queuedAt;
        setPhase(flow, "queued", `已排队切换到「${relayAccountName(target)}」，会话空闲后执行切号。`);
        releaseHere = false;
        release();
        for (const event of flow.events.splice(0)) {
          if (flow.phase !== "queued") break;
          queuedEvent(flow, event);
        }
      } else {
        flow.forceConfirmPending = false;
        retry("切号结果未确认。请先在账号管理中核对当前账号。");
      }
    } catch (cause) {
      if (!active(flow)) return;
      if (isConfirmationStaleError(cause)) {
        flow.forceConfirmPending = false;
        flow.preflight = null;
        flow.canQueue = false;
        try {
          const sessions = await readSessions();
          if (!active(flow)) return;
          const session = sessions?.items?.find((item) => item.id === flow.entry.sessionId);
          const [freshPreflight, snapshot, state] = await Promise.all([
            preflightAccount(ctx.core, target.id, { model: session?.model, signal: abort.signal }),
            readLatestSnapshot(freshParams()),
            freshAccountState()
          ]);
          if (!active(flow)) return;
          const refreshedEntries = relayEntries(snapshot);
          const refreshedEntry = refreshedEntries.find((item) => item.sessionId === flow.entry.sessionId && item.waiting) || refreshedEntries.find((item) => item.key === flow.entry.key && item.waiting);
          if (!session || session.archived || !refreshedEntry) {
            finish(flow, "原会话已离开本次撞限等待，请查看会话进度。", "info", { handledResult: true });
            return;
          }
          flow.entry = refreshedEntry;
          flow.source = relayCurrentAccount(state) || flow.source;
          flow.preflight = freshPreflight;
          if (freshPreflight.bindingEpoch) flow.bindingEpoch = freshPreflight.bindingEpoch;
          else if (state.bindingEpoch) flow.bindingEpoch = state.bindingEpoch;
          const busyNow = Boolean(freshPreflight.busySessions?.length) || freshPreflight.canSwitch === false && Boolean(freshPreflight.impactItems?.length);
          flow.canQueue = busyNow && Boolean(state.vaultUnlocked && freshPreflight.vaultUnlocked) && freshPreflight.canForceSwitch === true;
          retry(`确认信息已过期，已刷新最新预检：${formatError(cause)}。请重新核对并确认。`, "warning");
        } catch {
          if (active(flow)) retry(`确认信息已过期：${formatError(cause)}。请重新核对后再切换。`, "warning");
        }
      } else if (cause?.code === "ACCOUNT_SWITCH_BUSY") {
        flow.preflight = null;
        flow.forceConfirmPending = false;
        flow.canQueue = true;
        retry(`核对后有新任务开始运行。${formatError(cause)}`);
      } else {
        flow.forceConfirmPending = false;
        retry(`切号失败：${formatError(cause)}。原会话仍可打开。`, "danger");
      }
    } finally {
      if (releaseHere) release();
    }
  }
  const onRecovery = (snapshot) => {
    if (disposed || !snapshot || typeof snapshot !== "object") return;
    if (snapshot.type === "recovery.rate_limited" || snapshot.type === "recovery.resumed" || entries.some((entry) => entry.waiting) || relayEntries(snapshot).some((entry) => entry.waiting)) void check();
  };
  const onAccounts = (event) => {
    if (disposed || !event) return;
    if (event.type === "account.switched") ++accountGeneration;
    if (!card) return;
    if (card.phase === "queueing") {
      if (typeof event.type === "string" && event.type.startsWith("account.switch")) card.events.push(event);
    } else if (card.phase === "queued") queuedEvent(card, event);
    else if (event.type === "account.switched") {
      const expectedId = ["confirm", "checking"].includes(card.phase) ? null : card.candidate.account.id;
      if (event.accountId !== expectedId) card.accountChanged = true;
    }
  };
  const subscribe = ctx.events?.subscribe || ctx.events?.on;
  for (const [scope, listener] of [["recovery", onRecovery], ["accounts", onAccounts]]) {
    try {
      subscriptions.push(subscribe?.call(ctx.events, scope, listener));
    } catch (cause) {
      ctx.log?.("warn", `订阅 ${scope} 事件失败：${formatError(cause)}`);
    }
  }
  const onActiveSession = () => void check();
  globalThis.addEventListener?.("ekd:active-session", onActiveSession);
  subscriptions.push(() => globalThis.removeEventListener?.("ekd:active-session", onActiveSession));
  void check();
  return {
    check,
    getPrefs: prefs.getPrefs,
    savePref: prefs.savePref,
    subscribePrefs: prefs.subscribe,
    dispose() {
      disposed = true;
      abort.abort();
      autoJob?.resolve({});
      manualJob?.resolve({});
      autoJob = void 0;
      manualJob = void 0;
      flushDisposers(subscriptions);
      prefs.dispose();
      dismiss();
      entries = [];
      handled.clear();
      checked.clear();
    }
  };
}

// plugins/accounts-src/src/state/shared.js
var sharedKey = /* @__PURE__ */ Symbol.for("kimicode-plus.accounts.shared.v1");
var sharedByCore = globalThis[sharedKey] ??= /* @__PURE__ */ new WeakMap();
var ADD_FLOW_POLL_MS = 2500;
function createTransactions() {
  const listeners = /* @__PURE__ */ new Set();
  let transaction;
  function publish() {
    for (const listener of listeners) listener();
  }
  return {
    get active() {
      return transaction?.name;
    },
    acquire(name) {
      if (transaction) return void 0;
      const token = { name };
      transaction = token;
      publish();
      return () => {
        if (transaction !== token) return;
        transaction = void 0;
        publish();
      };
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
}
function createAccountState(ctx, transactions, refreshQuotas) {
  const listeners = /* @__PURE__ */ new Map();
  const lifecycle = new AbortController();
  let state;
  let error;
  let loading = true;
  let sequence = 0;
  let currentRead;
  let autoQuotaFetched = false;
  let addFlowTimer;
  let addFlowPolling = false;
  let addFlowRequest;
  let disposed = false;
  function publish(event) {
    for (const { listener } of listeners.values()) listener({ state, error, loading }, event);
  }
  function clearTimer() {
    clearTimeout(addFlowTimer);
    addFlowTimer = void 0;
  }
  function syncPolling() {
    if (disposed || ![...listeners.values()].some(({ doc }) => doc?.visibilityState !== "hidden") || !state?.addFlow?.active) {
      clearTimer();
      return;
    }
    if (addFlowTimer !== void 0 || addFlowPolling) return;
    addFlowTimer = setTimeout(async () => {
      addFlowTimer = void 0;
      if (disposed || !listeners.size || !state?.addFlow?.active) return;
      addFlowPolling = true;
      try {
        if (!transactions.active) {
          const result = await detectCompletedAdd();
          if (!disposed && result?.completed && result.account) {
            state = { ...state, addFlow: null };
            publish({ type: "add.completed", account: result.account });
            if (listeners.size) await load();
          }
        }
      } catch {
      } finally {
        addFlowPolling = false;
        syncPolling();
      }
    }, ADD_FLOW_POLL_MS);
  }
  function detectCompletedAdd() {
    addFlowRequest ??= Promise.resolve().then(() => ctx.core.request("accounts.completeAdd", {})).finally(() => {
      addFlowRequest = void 0;
    });
    return addFlowRequest;
  }
  function maybeRefreshQuotas() {
    if (autoQuotaFetched || !state?.vaultUnlocked) return;
    const needsRefresh = state.accounts?.some((account) => {
      if (account.status === "relogin_required") return false;
      const checked = Date.parse(account.quota?.checkedAt);
      return !Number.isFinite(checked) || Date.now() - checked > AUTO_QUOTA_STALE_MS;
    });
    if (!needsRefresh) return;
    autoQuotaFetched = true;
    void refreshQuotas().then(() => {
      if (!disposed && listeners.size) return load();
    }).catch(() => {
    });
  }
  function load() {
    if (disposed) return Promise.resolve();
    const requestId = ++sequence;
    const read = readAccounts(ctx.core, lifecycle.signal).then((next) => {
      if (disposed || requestId !== sequence) return;
      state = next;
      error = void 0;
      if (listeners.size) maybeRefreshQuotas();
    }).catch((cause) => {
      if (!disposed && requestId === sequence) error = formatError(cause);
    }).finally(() => {
      if (disposed || requestId !== sequence) return;
      currentRead = void 0;
      loading = false;
      syncPolling();
      publish();
    });
    currentRead = read;
    return read;
  }
  const onAccounts = (event) => {
    if (event?.type === "account.switched" && event.refreshAuth) dispatchAccountSwitched(event);
    if (!listeners.size) return;
    publish(event);
    void load();
  };
  let events;
  try {
    events = ctx.events?.on?.("accounts", onAccounts);
  } catch {
  }
  return {
    load,
    detectCompletedAdd,
    async cancelAdd() {
      await addFlowRequest?.catch(() => {
      });
      return ctx.core.request("accounts.completeAdd", { cancel: true });
    },
    watch(doc, listener) {
      const onVisibility = () => {
        syncPolling();
        if (doc.visibilityState !== "hidden" && !currentRead) void load();
      };
      const first = listeners.size === 0;
      listeners.set(listener, { doc, listener });
      doc?.addEventListener?.("visibilitychange", onVisibility);
      listener({ state, error, loading });
      if (first && !currentRead) void load();
      syncPolling();
      return () => {
        doc?.removeEventListener?.("visibilitychange", onVisibility);
        listeners.delete(listener);
        syncPolling();
      };
    },
    dispose() {
      disposed = true;
      lifecycle.abort();
      clearTimer();
      events?.dispose?.();
      listeners.clear();
    }
  };
}
function acquireAccounts(ctx) {
  let scope = sharedByCore.get(ctx.core);
  if (!scope) {
    const styles = createStyleRegistry();
    const transactions = createTransactions();
    let refreshing;
    const refreshQuotas = () => {
      refreshing ??= Promise.resolve().then(() => ctx.core.request("accounts.refreshQuotas", {})).finally(() => {
        refreshing = void 0;
      });
      return refreshing;
    };
    const accounts = createAccountState(ctx, transactions, refreshQuotas);
    const quickSwitch = createQuickSwitchController(ctx, styles, transactions, refreshQuotas);
    const relay = createRelayController(ctx, styles, transactions, refreshQuotas);
    scope = { refs: 0, accounts, styles, transactions, refreshQuotas, quickSwitch, relay, menuCache: { accounts: [] } };
    sharedByCore.set(ctx.core, scope);
  }
  scope.refs += 1;
  let released = false;
  return {
    ...scope,
    release() {
      if (released) return;
      released = true;
      if (--scope.refs !== 0) return;
      sharedByCore.delete(ctx.core);
      scope.quickSwitch.dispose();
      scope.relay.dispose();
      scope.accounts.dispose();
      scope.styles.disposeAll();
    }
  };
}

// plugins/accounts-src/src/entry/renderer.js
var PLUGIN_ID2 = "kimicode-plus.accounts";
var COMMAND_OPEN_SWITCH = "kimicode-plus.accounts.openSwitch";
var COMMAND_CHECK_RELAY = "kimicode-plus.accounts.checkRelay";
async function activate(ctx) {
  const shared = acquireAccounts(ctx);
  const { styles, quickSwitch, relay, menuCache } = shared;
  const disposables = [];
  const commands = [];
  let disposed = false;
  const unregister = (id) => void Promise.resolve(ctx.commands?.unregister?.(id)).catch(() => {
  });
  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    flushDisposers(disposables);
    for (const id of commands.splice(0)) unregister(id);
    shared.release();
  };
  ctx.onDispose?.(cleanup);
  try {
    const slot = ctx.ui?.mountSettingsSlot?.("account", (el) => {
      if (!disposed) return mountAccountManager(ctx, el, shared, "settings-slot");
    });
    if (slot) disposables.push(slot);
    try {
      const menu = ctx.ui?.mount?.("account-menu", (el) => {
        if (!disposed) return mountAccountMenu(ctx, el, styles, quickSwitch, menuCache);
      });
      if (menu) disposables.push(menu);
    } catch (cause) {
      if (cause?.code !== "PLUGIN_CAPABILITY_DENIED") throw cause;
    }
    for (const [id, title, run] of [
      [COMMAND_OPEN_SWITCH, "快速切换账号", (args) => {
        if (disposed) return;
        quickSwitch.open(args);
        return { opened: true };
      }],
      [COMMAND_CHECK_RELAY, "检查 429 撞限接力建议", () => relay.check(true)]
    ]) {
      if (disposed || typeof ctx.commands?.register !== "function") break;
      try {
        await ctx.commands.register(id, { title, run });
        if (disposed) unregister(id);
        else commands.push(id);
      } catch (cause) {
        ctx.log?.("warn", `注册命令 ${id} 失败：${formatError(cause)}`);
      }
    }
  } catch (cause) {
    cleanup();
    throw cause;
  }
  return cleanup;
}
function renderSettings(ctx, element) {
  const shared = acquireAccounts(ctx);
  let unmount;
  try {
    unmount = mountAccountManager(ctx, element, shared, "settings");
  } catch (cause) {
    shared.release();
    throw cause;
  }
  const cleanup = () => {
    unmount();
    shared.release();
  };
  ctx.onDispose?.(cleanup);
  return cleanup;
}
export {
  COMMAND_OPEN_SWITCH,
  PLUGIN_ID2 as PLUGIN_ID,
  activate,
  formatQuotaSummary,
  normalizeQuotaWindow,
  renderSettings
};

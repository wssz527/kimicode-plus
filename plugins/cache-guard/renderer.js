const PLUGIN_ID = "kimicode-plus.cache-guard";
const COMMAND_SESSION_MENU = "kimicode-plus.cache-guard.sessionMenu";
const STYLE_ATTR = "data-ekdp-cg-style";
const STYLE_VALUE = "renderer";
const CACHE_NOT_REPORTED = "NOT_REPORTED";

const DEFAULT_POLICY = Object.freeze({
  keepAlive: { enabled: false, minutes: 25 },
  idleKeepAlive: { enabled: false, defaultCount: 2, minQuotaPercent: 10 },
  compaction: { enabled: false, idleMinutes: 25, contextThreshold: 60 },
  recovery: { enabled: false, intervalSeconds: 60, entries: [] },
});

const RECOVERY_STATUS = {
  WATCHING: { label: "已监听", tone: "info" },
  WAITING: { label: "等待额度恢复", tone: "warning" },
  PAUSED: { label: "等待会话可操作", tone: "neutral" },
  BLOCKED: { label: "已被预算或权限阻止", tone: "danger" },
  ERROR: { label: "检查失败", tone: "danger" },
  UNKNOWN: { label: "结果未知", tone: "neutral" },
};

const RECEIPT_STATE = {
  sent: { label: "已发送", tone: "warning" },
  hit: { label: "命中", tone: "success" },
  miss: { label: "未命中", tone: "danger" },
  verified: { label: "历史命中", tone: "success" },
  completed: { label: "官方已完成", tone: "success" },
  acknowledged: { label: "官方已接收", tone: "warning" },
  invalid: { label: "保活无效", tone: "danger" },
  failed: { label: "发送失败", tone: "danger" },
  cancelled: { label: "已取消", tone: "neutral" },
  skipped: { label: "未发送", tone: "neutral" },
  unknown: { label: "结果未知", tone: "neutral" },
};

const KIND_LABEL = {
  keepalive: "后台保活",
  idle_keepalive: "缓存保活",
  compaction: "压缩",
  recovery: "额度恢复",
};

const HISTORY_RANGES = ["24h", "7d", "30d"];

const STYLES = `
.ekdp-cg-root {
  container-type: inline-size; display: flex; flex-direction: column; gap: 16px; min-width: 0;
  color: var(--ekdp-text); font-family: var(--ekdp-font-ui); font-size: 13px; line-height: 1.5;
  box-sizing: border-box;
}
.ekdp-cg-root *, .ekdp-cg-root *::before, .ekdp-cg-root *::after, .ekdp-cg-popover *, .ekdp-cg-popover *::before, .ekdp-cg-popover *::after {
  box-sizing: border-box;
}
.ekdp-cg-header { display: flex; align-items: flex-start; gap: 12px; }
.ekdp-cg-header-copy { gap: 2px; min-width: 0; }
.ekdp-cg-title { margin: 0; font-size: 15px; font-weight: 600; color: var(--ekdp-text); letter-spacing: -0.01em; }
.ekdp-cg-subtitle { margin: 0; font-size: 12px; color: var(--ekdp-text-muted); }
.ekdp-cg-header-actions { display: inline-flex; align-items: center; gap: 8px; flex: none; }
.ekdp-cg-banner {
  display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; padding: 10px 12px;
  border-radius: var(--ekdp-radius-md); border: 1px solid var(--ekdp-line); background: var(--ekdp-bg-secondary);
  font-size: 12px; line-height: 1.5;
}
.ekdp-cg-banner--error {
  border-color: color-mix(in srgb, var(--ekdp-danger) 40%, transparent);
  background: color-mix(in srgb, var(--ekdp-danger) 10%, transparent); color: var(--ekdp-danger);
}
.ekdp-cg-banner--warning {
  border-color: color-mix(in srgb, var(--ekdp-warning) 40%, transparent);
  background: color-mix(in srgb, var(--ekdp-warning) 10%, transparent); color: var(--ekdp-text);
}
.ekdp-cg-banner--info {
  border-color: color-mix(in srgb, var(--ekdp-accent) 32%, transparent);
  background: color-mix(in srgb, var(--ekdp-accent) 8%, transparent); color: var(--ekdp-text);
}
.ekdp-cg-banner-stack { display: flex; flex-direction: column; gap: 8px; }
.ekdp-cg-banner-copy { gap: 2px; min-width: 0; }
.ekdp-cg-banner-copy strong { font-weight: 600; }
.ekdp-cg-section { gap: 8px; min-width: 0; }
.ekdp-cg-section-head { gap: 10px; padding: 0 2px; }
.ekdp-cg-section-meta { gap: 2px; min-width: 0; }
.ekdp-cg-section-title { margin: 0; font-size: 12.5px; font-weight: 600; color: var(--ekdp-text-secondary); }
.ekdp-cg-section-hint { margin: 0; font-size: 11.5px; color: var(--ekdp-text-muted); }
.ekdp-cg-card.ekdp-p-card { overflow: hidden; padding: 0; }
.ekdp-cg-kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); border-bottom: 1px solid var(--ekdp-line); }
.ekdp-cg-kpis:last-child { border-bottom: 0; }
.ekdp-cg-kpi { gap: 4px; min-width: 0; padding: 13px 14px; border-left: 1px solid var(--ekdp-line); }
.ekdp-cg-kpi:first-child { border-left: 0; }
.ekdp-cg-kpi-label { font-size: 11.5px; color: var(--ekdp-text-muted); }
.ekdp-cg-kpi-value {
  font-size: 20px; font-weight: 600; line-height: 1.2; letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums; color: var(--ekdp-text); gap: 6px;
}
.ekdp-cg-kpi-note {
  font-size: 11.5px; color: var(--ekdp-text-muted); font-variant-numeric: tabular-nums; overflow-wrap: anywhere;
}
.ekdp-cg-row { gap: 12px; min-height: 50px; padding: 11px 14px; border-top: 1px solid var(--ekdp-line); }
.ekdp-cg-row:first-child { border-top: 0; }
.ekdp-cg-row.is-stacked { flex-direction: column; align-items: stretch; gap: 10px; }
.ekdp-cg-row.is-sub { background: color-mix(in srgb, var(--ekdp-bg-secondary) 52%, transparent); }
.ekdp-cg-row-label { gap: 2px; min-width: 0; flex: 1 1 auto; }
.ekdp-cg-row-label strong { font-size: 13px; font-weight: 500; color: var(--ekdp-text); }
.ekdp-cg-row-label small { font-size: 11.5px; color: var(--ekdp-text-muted); line-height: 1.45; overflow-wrap: anywhere; }
.ekdp-cg-row-control { display: inline-flex; align-items: center; gap: 8px; flex: none; }
.ekdp-cg-num-wrap { align-items: flex-end; gap: 4px; flex: none; }
.ekdp-cg-num-group { display: inline-flex; align-items: center; gap: 6px; }
.ekdp-cg-num-group .ekdp-kit-input { width: 78px; height: 30px; text-align: right; font-variant-numeric: tabular-nums; }
.ekdp-cg-num-group .ekdp-kit-input.is-invalid { border-color: var(--ekdp-danger); }
.ekdp-cg-unit { font-size: 12px; color: var(--ekdp-text-muted); }
.ekdp-cg-field-issue { font-size: 11px; color: var(--ekdp-danger); max-width: 240px; text-align: right; }
.ekdp-cg-note {
  margin: 0; padding: 10px 14px; border-top: 1px solid var(--ekdp-line); font-size: 11.5px;
  color: var(--ekdp-text-muted); line-height: 1.5;
}
.ekdp-cg-note:first-child { border-top: 0; }
.ekdp-cg-models { padding: 6px 14px 10px; border-top: 1px solid var(--ekdp-line); gap: 6px; }
.ekdp-cg-model-row {
  display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(60px, 0.8fr) auto auto; align-items: center;
  gap: 10px; font-size: 12px; font-variant-numeric: tabular-nums;
}
.ekdp-cg-model-name {
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ekdp-text-secondary);
  font-family: var(--ekdp-font-mono); font-size: 11.5px;
}
.ekdp-cg-meter { height: 6px; border-radius: 999px; background: var(--ekdp-hover); overflow: hidden; }
.ekdp-cg-meter-fill { display: block; height: 100%; border-radius: 999px; background: var(--ekdp-accent); }
.ekdp-cg-model-rate { color: var(--ekdp-text); font-weight: 500; min-width: 52px; text-align: right; }
.ekdp-cg-model-speed { color: var(--ekdp-text-muted); min-width: 72px; text-align: right; }
.ekdp-cg-segmented {
  display: inline-flex; align-items: center; padding: 2px; border: 1px solid var(--ekdp-line); border-radius: 8px;
  background: var(--ekdp-bg-secondary); gap: 2px;
}
.ekdp-cg-seg-btn { min-width: 44px; min-height: 24px; padding: 0 9px; border-radius: 6px; font-size: 11.5px; }
.ekdp-cg-spark-wrap { padding: 4px 14px 12px; gap: 10px; }
.ekdp-cg-spark {
  display: flex; align-items: flex-end; gap: 3px; height: 80px; padding: 6px 0 4px;
  border-bottom: 1px solid var(--ekdp-line);
}
.ekdp-cg-spark-col { flex: 1 1 0; min-width: 3px; max-width: 22px; height: 100%; display: flex; align-items: flex-end; }
.ekdp-cg-spark-bar {
  width: 100%; min-height: 2px; border-radius: 3px 3px 0 0;
  background: color-mix(in srgb, var(--ekdp-accent) 26%, var(--ekdp-line)); display: flex; flex-direction: column;
  justify-content: flex-end; overflow: hidden; transition: opacity 120ms ease;
}
.ekdp-cg-spark-bar.is-empty { background: var(--ekdp-line); opacity: 0.4; }
.ekdp-cg-spark-hit { width: 100%; background: var(--ekdp-accent); border-radius: 2px 2px 0 0; }
.ekdp-cg-spark-bar:hover { opacity: 0.92; }
.ekdp-cg-spark-legend { gap: 8px 16px; font-size: 11.5px; color: var(--ekdp-text-muted); }
.ekdp-cg-legend-items { display: inline-flex; align-items: center; gap: 12px; }
.ekdp-cg-legend-dot {
  display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-right: 4px; vertical-align: middle;
}
.ekdp-cg-legend-dot.is-hit { background: var(--ekdp-accent); }
.ekdp-cg-legend-dot.is-other { background: color-mix(in srgb, var(--ekdp-accent) 26%, var(--ekdp-line)); }
.ekdp-cg-totals {
  display: flex; gap: 6px 16px; font-size: 12px; color: var(--ekdp-text-muted);
  font-variant-numeric: tabular-nums;
}
.ekdp-cg-totals strong { color: var(--ekdp-text); font-weight: 600; }
.ekdp-cg-retention-head { gap: 10px; }
.ekdp-cg-retention-select { min-width: 170px; max-width: 260px; }
.ekdp-cg-retention-select .ekdp-kit-select { height: 28px; font-size: 12px; }
.ekdp-cg-retention-list { gap: 7px; }
.ekdp-cg-retention-row {
  display: grid; grid-template-columns: 88px minmax(0, 1fr) 116px; align-items: center; gap: 10px;
  font-size: 12px; font-variant-numeric: tabular-nums;
}
.ekdp-cg-retention-label { color: var(--ekdp-text-secondary); }
.ekdp-cg-retention-val { color: var(--ekdp-text-muted); font-size: 11.5px; text-align: right; }
.ekdp-cg-table-head, .ekdp-cg-table-row {
  display: grid; grid-template-columns: minmax(0, 1.8fr) 74px 86px auto auto; align-items: center; gap: 10px;
  padding: 9px 14px;
}
.ekdp-cg-table-head {
  font-size: 11.5px; color: var(--ekdp-text-muted);
  background: color-mix(in srgb, var(--ekdp-bg-secondary) 65%, transparent);
  border-bottom: 1px solid var(--ekdp-line);
}
.ekdp-cg-table-row { border-top: 1px solid var(--ekdp-line); font-size: 12px; }
.ekdp-cg-table-head + .ekdp-cg-table-row { border-top: 0; }
.ekdp-cg-cell-main { gap: 2px; min-width: 0; }
.ekdp-cg-cell-main strong {
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12.5px; font-weight: 500;
  color: var(--ekdp-text);
}
.ekdp-cg-cell-main small {
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; color: var(--ekdp-text-muted);
  font-family: var(--ekdp-font-mono);
}
.ekdp-cg-cell-num { font-variant-numeric: tabular-nums; color: var(--ekdp-text); }
.ekdp-cg-cell-idle { font-variant-numeric: tabular-nums; color: var(--ekdp-text-muted); }
.ekdp-cg-recovery-entry { gap: 12px; padding: 10px 14px; border-top: 1px solid var(--ekdp-line); }
.ekdp-cg-recovery-entry:first-child { border-top: 0; }
.ekdp-cg-recovery-main { gap: 3px; min-width: 0; flex: 1 1 auto; }
.ekdp-cg-recovery-title-line { gap: 6px; }
.ekdp-cg-recovery-title-line strong { font-size: 12.5px; font-weight: 500; color: var(--ekdp-text); }
.ekdp-cg-recovery-meta { font-size: 11.5px; color: var(--ekdp-text-muted); overflow-wrap: anywhere; }
.ekdp-cg-recovery-actions { display: inline-flex; align-items: center; gap: 8px; flex: none; }
.ekdp-cg-receipt {
  display: grid; grid-template-columns: auto 62px minmax(88px, 148px) minmax(0, 1fr) auto; align-items: center;
  gap: 10px; padding: 9px 14px; border-top: 1px solid var(--ekdp-line); font-size: 12px;
}
.ekdp-cg-receipt:first-child { border-top: 0; }
.ekdp-cg-receipt-kind { color: var(--ekdp-text-muted); font-size: 11.5px; }
.ekdp-cg-receipt-session { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ekdp-text-secondary); }
.ekdp-cg-receipt-note { color: var(--ekdp-text-muted); line-height: 1.45; overflow-wrap: anywhere; }
.ekdp-cg-receipt-time { color: var(--ekdp-text-muted); font-size: 11px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.ekdp-cg-status-toast {
  margin: 0; padding: 8px 12px; border-radius: var(--ekdp-radius-md); background: var(--ekdp-hover);
  color: var(--ekdp-text-secondary); font-size: 12px;
}
.ekdp-cg-empty-box { padding: 10px 14px; }
/* Composer toolbar pill */
.ekdp-cg-pill {
  display: inline-flex; align-items: center; gap: 5px; height: 26px; max-width: 196px; padding: 0 9px;
  border: 1px solid var(--ekdp-line); border-radius: 999px; background: var(--ekdp-surface);
  color: var(--ekdp-text-secondary); font-family: var(--ekdp-font-ui); font-size: 11.5px; font-weight: 500;
  line-height: 1; cursor: pointer; white-space: nowrap;
  transition: background 120ms ease, border-color 120ms ease, color 120ms ease;
}
.ekdp-cg-pill:hover { background: var(--ekdp-hover); color: var(--ekdp-text); }
.ekdp-cg-pill:focus-visible { outline: 2px solid var(--ekdp-accent); outline-offset: 1px; }
.ekdp-cg-pill.is-ok, .ekdp-cg-pill.is-active {
  border-color: color-mix(in srgb, var(--ekdp-success) 40%, var(--ekdp-line)); color: var(--ekdp-text);
}
.ekdp-cg-pill.is-warn { border-color: color-mix(in srgb, var(--ekdp-warning) 45%, var(--ekdp-line)); color: var(--ekdp-text); }
.ekdp-cg-pill.is-error { border-color: color-mix(in srgb, var(--ekdp-danger) 45%, var(--ekdp-line)); color: var(--ekdp-danger); }
.ekdp-cg-pill-dot { width: 6px; height: 6px; border-radius: 999px; background: currentColor; opacity: 0.45; flex: none; }
.ekdp-cg-pill.is-ok .ekdp-cg-pill-dot, .ekdp-cg-pill.is-active .ekdp-cg-pill-dot { background: var(--ekdp-success); opacity: 1; }
.ekdp-cg-pill.is-warn .ekdp-cg-pill-dot { background: var(--ekdp-warning); opacity: 1; }
.ekdp-cg-pill.is-error .ekdp-cg-pill-dot { background: var(--ekdp-danger); opacity: 1; }
.ekdp-cg-pill-text { overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
/* Floating session keepalive popover */
.ekdp-cg-popover {
  position: fixed; z-index: 9310; width: 296px; max-width: calc(100vw - 24px); max-height: calc(100vh - 24px); overflow-y: auto;
  padding: 8px; border-radius: 12px; border: 1px solid var(--ekdp-line);
  background: var(--color-menu-bg, var(--ekdp-surface-elevated)); -webkit-backdrop-filter: blur(14px);
  backdrop-filter: blur(14px); box-shadow: var(--ekdp-shadow-md); color: var(--ekdp-text);
  font-family: var(--ekdp-font-ui); font-size: 12.5px; line-height: 1.45; gap: 6px; outline: none;
  -webkit-app-region: no-drag;
}
.ekdp-cg-pop-head { gap: 8px; padding: 2px 6px 8px; border-bottom: 1px solid var(--ekdp-line); }
.ekdp-cg-pop-head-left { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
.ekdp-cg-pop-title { font-size: 12.5px; font-weight: 600; color: var(--ekdp-text); }
.ekdp-cg-pop-close {
  width: 24px; height: 24px; border: 0; border-radius: 6px; background: transparent;
  color: var(--ekdp-text-muted); cursor: pointer; display: inline-flex; align-items: center;
  justify-content: center; font-size: 15px; line-height: 1;
}
.ekdp-cg-pop-close:hover { background: var(--ekdp-hover); color: var(--ekdp-text); }
.ekdp-cg-pop-options { gap: 2px; }
.ekdp-cg-pop-item {
  gap: 8px; width: 100%; padding: 7px 8px; border: 0; border-radius: 7px; background: transparent;
  color: var(--ekdp-text); font: inherit; text-align: left; cursor: pointer; transition: background 120ms ease;
}
.ekdp-cg-pop-item:hover:not(:disabled) { background: var(--ekdp-hover); }
.ekdp-cg-pop-item[aria-pressed="true"] { background: color-mix(in srgb, var(--ekdp-accent) 13%, transparent); font-weight: 500; }
.ekdp-cg-pop-item:disabled { opacity: 0.55; cursor: not-allowed; }
.ekdp-cg-pop-item small { color: var(--ekdp-text-muted); font-size: 11.5px; font-weight: 400; }
.ekdp-cg-pop-item:focus-visible, .ekdp-cg-pop-close:focus-visible { outline: 2px solid var(--ekdp-accent); outline-offset: -1px; }
.ekdp-cg-pop-form { gap: 6px; padding: 6px 8px 4px; }
.ekdp-cg-pop-form label { font-size: 11.5px; color: var(--ekdp-text-muted); white-space: nowrap; }
.ekdp-cg-pop-form .ekdp-kit-input { height: 28px; flex: 1 1 auto; min-width: 0; font-variant-numeric: tabular-nums; }
.ekdp-cg-pop-footer {
  gap: 5px; padding: 8px 6px 2px; border-top: 1px solid var(--ekdp-line); font-size: 11.5px;
  color: var(--ekdp-text-muted);
}
.ekdp-cg-pop-metrics { display: grid; gap: 4px; margin: 0; }
.ekdp-cg-pop-meta-row { display: flex; align-items: baseline; gap: 8px; }
.ekdp-cg-pop-meta-row dt { margin: 0; color: var(--ekdp-text-muted); }
.ekdp-cg-pop-meta-row dd {
  margin: 0; color: var(--ekdp-text); font-weight: 500; font-variant-numeric: tabular-nums; text-align: right;
}
.ekdp-cg-pop-note { margin: 0; font-size: 11px; color: var(--ekdp-text-muted); line-height: 1.45; }
.ekdp-cg-pop-note strong { color: var(--ekdp-text); font-weight: 500; }
.ekdp-cg-pop-error { margin: 2px 6px 0; color: var(--ekdp-danger); font-size: 11.5px; }
@container (max-width: 560px) {
  .ekdp-cg-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ekdp-cg-kpi:nth-child(3) { border-left: 0; }
  .ekdp-cg-kpi:nth-child(n + 3) { border-top: 1px solid var(--ekdp-line); }
  .ekdp-cg-table-head { display: none; }
  .ekdp-cg-table-row { grid-template-columns: minmax(0, 1fr) auto; row-gap: 4px; }
  .ekdp-cg-receipt { grid-template-columns: auto minmax(0, 1fr); }
  .ekdp-cg-receipt-note, .ekdp-cg-receipt-time { grid-column: 1 / -1; }
  .ekdp-cg-model-row { grid-template-columns: minmax(0, 1fr) auto; }
  .ekdp-cg-model-row .ekdp-cg-meter { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .ekdp-cg-pill, .ekdp-cg-pop-item, .ekdp-cg-spark-bar { transition: none; }
}
`;

function createNode(doc, tag, className, text) {
  const node = doc.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function errorText(cause) {
  if (!cause) return "操作失败，请稍后重试。";
  if (typeof cause === "string") return cause;
  if (typeof cause.message === "string" && cause.message.trim()) return cause.message.trim();
  return String(cause);
}

function hitRateLabel(totals) {
  if (!totals) return "--";
  if (totals.reported === CACHE_NOT_REPORTED) return "未上报";
  if (totals.hitRate === null || totals.hitRate === undefined || !Number.isFinite(Number(totals.hitRate))) {
    return "--";
  }
  return `${(Number(totals.hitRate) * 100).toFixed(1)}%`;
}

function tokenLabel(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value)) || Number(value) < 0) {
    return "--";
  }
  const n = Number(value);
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.round(n));
}

function idleLabel(minutes) {
  if (minutes === null || minutes === undefined || !Number.isFinite(Number(minutes))) return "尚无请求";
  const m = Number(minutes);
  if (m < 1) return "不到 1 分钟";
  if (m < 60) return `${Math.round(m)} 分钟`;
  const hours = m / 60;
  return hours < 48 ? `${hours.toFixed(1)} 小时` : `${Math.round(hours / 24)} 天`;
}

function speedLabel(speed) {
  if (!speed || speed.tokensPerSecond === undefined || speed.tokensPerSecond === null || !Number.isFinite(Number(speed.tokensPerSecond))) {
    return "--";
  }
  return `${Number(speed.tokensPerSecond).toFixed(1)} tok/s`;
}

function formatShortTime(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  try {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  } catch {
    return "";
  }
}

function parseIntInRange(text, min, max) {
  const trimmed = String(text ?? "").trim();
  if (!/^-?\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) return null;
  return parsed;
}

function normalizePolicy(raw, base = DEFAULT_POLICY) {
  const src = raw && typeof raw === "object" ? raw : {};
  const keepAlive = src.keepAlive && typeof src.keepAlive === "object" ? src.keepAlive : {};
  const idleKeepAlive = src.idleKeepAlive && typeof src.idleKeepAlive === "object" ? src.idleKeepAlive : {};
  const compaction = src.compaction && typeof src.compaction === "object" ? src.compaction : {};
  const recovery = src.recovery && typeof src.recovery === "object" ? src.recovery : {};
  return {
    keepAlive: {
      enabled: keepAlive.enabled ?? base.keepAlive.enabled,
      minutes: Number.isFinite(Number(keepAlive.minutes)) ? Number(keepAlive.minutes) : base.keepAlive.minutes,
    },
    idleKeepAlive: {
      enabled: idleKeepAlive.enabled ?? base.idleKeepAlive.enabled,
      defaultCount: Number.isFinite(Number(idleKeepAlive.defaultCount))
        ? Number(idleKeepAlive.defaultCount)
        : base.idleKeepAlive.defaultCount,
      minQuotaPercent: Number.isFinite(Number(idleKeepAlive.minQuotaPercent))
        ? Number(idleKeepAlive.minQuotaPercent)
        : base.idleKeepAlive.minQuotaPercent,
    },
    compaction: {
      enabled: compaction.enabled ?? base.compaction.enabled,
      idleMinutes: Number.isFinite(Number(compaction.idleMinutes))
        ? Number(compaction.idleMinutes)
        : base.compaction.idleMinutes,
      contextThreshold: Number.isFinite(Number(compaction.contextThreshold))
        ? Number(compaction.contextThreshold)
        : base.compaction.contextThreshold,
    },
    recovery: {
      enabled: recovery.enabled ?? base.recovery.enabled,
      intervalSeconds: Number.isFinite(Number(recovery.intervalSeconds))
        ? Number(recovery.intervalSeconds)
        : base.recovery.intervalSeconds,
      entries: Array.isArray(recovery.entries) ? recovery.entries.slice() : base.recovery.entries.slice(),
    },
  };
}

function parseRecoveryEntryTarget(entry) {
  const rawId = String(entry?.id ?? "");
  const kind = entry?.kind === "planner" ? "planner" : "session";
  const prefix = `${kind}:`;
  const id = rawId.startsWith(prefix) ? rawId.slice(prefix.length) : rawId;
  return { id, kind };
}

function bindTheme(ctx, root) {
  const applyTheme = (theme) => {
    const scheme = theme?.scheme === "dark" ? "dark" : "light";
    root.dataset.ekdpScheme = scheme;
    root.dataset.colorScheme = scheme;
  };
  applyTheme(ctx.ui?.theme?.());
  const themeSub = ctx.ui?.onThemeChange?.(applyTheme);
  return () => themeSub?.dispose?.();
}

const styleRefs = globalThis[Symbol.for(`${PLUGIN_ID}.styles`)] ??= new WeakMap();

function acquireStyles(target) {
  const doc = target.ownerDocument || document;
  const rootNode = target.getRootNode();
  const ShadowRootType = doc.defaultView?.ShadowRoot ?? globalThis.ShadowRoot;
  const root = ShadowRootType && rootNode instanceof ShadowRootType ? rootNode : doc.head;
  if (!root) return () => {};
  let entry = styleRefs.get(root);
  if (!entry) {
    const style = doc.createElement("style");
    style.setAttribute(STYLE_ATTR, STYLE_VALUE);
    style.textContent = STYLES;
    root.append(style);
    entry = { style, refs: 0 };
    styleRefs.set(root, entry);
  }
  entry.refs += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--entry.refs === 0) {
      entry.style.remove();
      styleRefs.delete(root);
    }
  };
}

function safeSubscribe(ctx, scopeName, listener) {
  if (!ctx?.events?.on) return { dispose() {} };
  try {
    const handle = ctx.events.on(scopeName, listener);
    if (handle && typeof handle.dispose === "function") return handle;
    if (typeof handle === "function") return { dispose: handle };
  } catch (cause) {
    ctx.log?.("warn", `订阅 ${scopeName} 事件失败：${errorText(cause)}`);
  }
  return { dispose() {} };
}

function disposeKitList(list) {
  for (const item of list.splice(0, list.length)) {
    try {
      if (typeof item === "function") item();
      else item?.dispose?.();
    } catch {
      // ignore cleanup failures
    }
  }
}

function mapKeepAliveToneToBadgeTone(statusTone) {
  if (statusTone === "ok" || statusTone === "active") return "success";
  if (statusTone === "warn") return "warning";
  if (statusTone === "error") return "danger";
  return "neutral";
}

function createDashboard(ctx, element) {
  const doc = element.ownerDocument || document;
  const kit = ctx.ui?.kit;
  let disposed = false;
  let loadSeq = 0;
  let historySeq = 0;
  let readingsSeq = 0;
  let cacheDebounceTimer = null;
  const isVisible = () => doc.visibilityState !== "hidden";

  const state = {
    loading: true,
    refreshing: false,
    error: "",
    notice: "",
    keepAliveAlert: "",
    summary: null,
    showAllModels: false,
    sessions: [],
    retention: null,
    retentionModel: "",
    receipts: [],
    history: null,
    range: "24h",
    rawPolicy: {},
    policy: normalizePolicy(DEFAULT_POLICY),
    policyReady: false,
    writing: false,
    editingCount: 0,
    checkingRecovery: false,
    recoveryBusyKey: "",
  };

  let policyTail = Promise.resolve();
  let policyPending = 0;

  const root = createNode(doc, "div", "ekdp-cg-root ekdp-p-root");
  const stopTheme = bindTheme(ctx, root);
  element.replaceChildren(root);

  const sectionDisposers = {
    header: [],
    banners: [],
    overview: [],
    history: [],
    retention: [],
    sessions: [],
    policy: [],
    recovery: [],
    receipts: [],
  };

  const permanentDisposers = [acquireStyles(element), stopTheme];

  const headerSlot = doc.createElement("div");
  const bannersSlot = doc.createElement("div");
  const overviewSlot = doc.createElement("div");
  const historySlot = doc.createElement("div");
  const retentionSlot = doc.createElement("div");
  const sessionsSlot = doc.createElement("div");
  const policySlot = doc.createElement("div");
  const recoverySlot = doc.createElement("div");
  const receiptsSlot = doc.createElement("div");
  const toastEl = createNode(doc, "p", "ekdp-cg-status-toast");
  toastEl.setAttribute("role", "status");
  toastEl.hidden = true;

  root.append(
    headerSlot,
    bannersSlot,
    overviewSlot,
    historySlot,
    policySlot,
    recoverySlot,
    retentionSlot,
    sessionsSlot,
    receiptsSlot,
    toastEl,
  );

  function setNotice(text) {
    state.notice = text || "";
    toastEl.textContent = state.notice;
    toastEl.hidden = !state.notice;
  }

  function makeBadge(label, tone = "neutral") {
    if (kit?.createBadge) {
      return kit.createBadge({ label, tone });
    }
    const span = doc.createElement("span");
    span.className = `ekdp-kit-badge ekdp-kit-badge--${tone}`;
    span.textContent = label;
    return span;
  }

  function makeButton(options) {
    if (kit?.createButton) {
      return kit.createButton(options);
    }
    const btn = doc.createElement("button");
    btn.type = options.type || "button";
    btn.className = `ekdp-kit-btn ekdp-kit-btn--${options.variant || "secondary"} ekdp-kit-btn--${options.size || "md"}`;
    btn.textContent = options.label;
    btn.disabled = Boolean(options.disabled || options.loading);
    if (options.ariaLabel) btn.setAttribute("aria-label", options.ariaLabel);
    if (options.onClick) btn.addEventListener("click", options.onClick);
    return btn;
  }

  function makeEmpty(title, description) {
    if (kit?.createEmptyState) {
      return kit.createEmptyState({ title, description });
    }
    const box = createNode(doc, "div", "ekdp-cg-empty-box", description ? `${title}：${description}` : title);
    return box;
  }

  function buildPolicyPayload(patch) {
    const current = normalizePolicy(state.policy);
    const payload = {};
    if (patch && typeof patch === "object") {
      if (patch.idleKeepAlive && typeof patch.idleKeepAlive === "object") {
        const nextIdle = { ...current.idleKeepAlive, ...patch.idleKeepAlive };
        payload.idleKeepAlive = {
          enabled: Boolean(nextIdle.enabled),
          defaultCount: nextIdle.defaultCount,
          minQuotaPercent: nextIdle.minQuotaPercent,
        };
      }
      if (patch.recovery && typeof patch.recovery === "object") {
        const nextRecovery = { ...current.recovery, ...patch.recovery };
        payload.recovery = {
          enabled: Boolean(nextRecovery.enabled),
          intervalSeconds: nextRecovery.intervalSeconds,
        };
      }
    }
    return payload;
  }

  function enqueuePolicyPatch(patch, successMessage) {
    if (disposed || !state.policyReady) return Promise.resolve();
    state.error = "";
    setNotice("");
    renderBanners();

    policyPending += 1;
    state.writing = true;
    renderPolicySection();
    renderRecoverySection();

    const run = async () => {
      try {
        const payload = buildPolicyPayload(patch);
        if (Object.keys(payload).length === 0) return;
        const saved = await ctx.core.request("automation.set", payload);
        if (disposed) return;
        if (saved && typeof saved === "object") {
          state.rawPolicy = { ...saved };
          state.policy = normalizePolicy(saved, state.policy);
        }
        if (successMessage) setNotice(successMessage);
      } catch (cause) {
        if (disposed) return;
        state.error = `保存策略失败：${errorText(cause)}`;
        try {
          const authoritative = await ctx.core.request("automation.get");
          if (!disposed && authoritative && typeof authoritative === "object") {
            state.rawPolicy = { ...authoritative };
            state.policy = normalizePolicy(authoritative);
          }
        } catch {
          // keep current error banner
        }
      } finally {
        policyPending = Math.max(0, policyPending - 1);
        state.writing = policyPending > 0;
        if (!disposed) {
          renderBanners();
          renderPolicySection();
          renderRecoverySection();
          renderSessionsSection();
        }
      }
    };

    const next = policyTail.then(run, run);
    policyTail = next.catch(() => {});
    return next;
  }

  function createNumberControl(options) {
    const {
      label,
      value,
      min,
      max,
      unit,
      disabled,
      onCommit,
      disposers,
    } = options;

    const wrap = createNode(doc, "div", "ekdp-cg-num-wrap ekdp-p-col");

    const group = createNode(doc, "div", "ekdp-cg-num-group");

    const issueEl = createNode(doc, "span", "ekdp-cg-field-issue");
    issueEl.setAttribute("role", "status");
    issueEl.hidden = true;

    let focused = false;
    let draft = String(value);

    function validateDraft(text) {
      const parsed = parseIntInRange(text, min, max);
      if (parsed === null) {
        const msg = text.trim() === ""
          ? `不能为空，须为 ${min}–${max} 的整数`
          : `须为 ${min}–${max} 之间的整数`;
        issueEl.textContent = msg;
        issueEl.hidden = false;
        inputEl.classList.add("is-invalid");
        inputEl.setAttribute("aria-invalid", "true");
        return null;
      }
      issueEl.textContent = "";
      issueEl.hidden = true;
      inputEl.classList.remove("is-invalid");
      inputEl.removeAttribute("aria-invalid");
      return parsed;
    }

    const inputEl = kit?.createInput
      ? kit.createInput({
          type: "number",
          value: draft,
          min,
          max,
          step: 1,
          disabled,
          ariaLabel: label,
          onInput: nextText => {
            draft = nextText;
            validateDraft(draft);
          },
        })
      : (() => {
          const el = doc.createElement("input");
          el.type = "number";
          el.className = "ekdp-kit-input";
          el.value = draft;
          el.min = String(min);
          el.max = String(max);
          el.step = "1";
          el.disabled = Boolean(disabled);
          el.setAttribute("aria-label", label);
          el.addEventListener("input", () => {
            draft = el.value;
            validateDraft(draft);
          });
          return el;
        })();

    inputEl.setAttribute("inputmode", "numeric");
    if (kit?.createInput) disposers.push(inputEl);

    const onFocus = () => {
      if (focused) return;
      focused = true;
      state.editingCount += 1;
    };

    const commitOrRevert = () => {
      const parsed = validateDraft(draft);
      if (parsed !== null) {
        if (parsed !== value) {
          onCommit(parsed);
        } else {
          draft = String(value);
          inputEl.value = draft;
        }
      } else {
        draft = String(value);
        inputEl.value = draft;
        issueEl.textContent = "";
        issueEl.hidden = true;
        inputEl.classList.remove("is-invalid");
        inputEl.removeAttribute("aria-invalid");
      }
    };

    const onBlur = () => {
      if (focused) {
        focused = false;
        state.editingCount = Math.max(0, state.editingCount - 1);
      }
      commitOrRevert();
    };

    const onKeyDown = event => {
      if (event.key === "Enter") {
        event.preventDefault();
        inputEl.blur();
      } else if (event.key === "Escape") {
        draft = String(value);
        inputEl.value = draft;
        validateDraft(draft);
        inputEl.blur();
      }
    };

    inputEl.addEventListener("focus", onFocus);
    inputEl.addEventListener("blur", onBlur);
    inputEl.addEventListener("keydown", onKeyDown);
    disposers.push(() => {
      if (focused) {
        focused = false;
        state.editingCount = Math.max(0, state.editingCount - 1);
      }
      inputEl.removeEventListener("focus", onFocus);
      inputEl.removeEventListener("blur", onBlur);
      inputEl.removeEventListener("keydown", onKeyDown);
    });

    const unitEl = createNode(doc, "span", "ekdp-cg-unit", unit);

    group.append(inputEl, unitEl);
    wrap.append(group, issueEl);
    return wrap;
  }

  function renderHeader() {
    disposeKitList(sectionDisposers.header);
    headerSlot.replaceChildren();

    const head = createNode(doc, "div", "ekdp-cg-header ekdp-p-wrap ekdp-p-between");

    const copy = createNode(doc, "div", "ekdp-cg-header-copy ekdp-p-col");
    const title = createNode(doc, "h2", "ekdp-cg-title", "缓存保活与续跑");
    const sub = createNode(doc, "p", "ekdp-cg-subtitle", "查看缓存命中和省额度情况，设置空闲自动保活和限流后自动续跑；想手动压缩上下文直接输入 /compact 即可。");
    copy.append(title, sub);

    const actions = createNode(doc, "div", "ekdp-cg-header-actions");
    const refreshBtn = makeButton({
      label: state.refreshing ? "刷新中…" : "刷新数据",
      variant: "secondary",
      size: "sm",
      loading: state.refreshing,
      disabled: state.refreshing,
      onClick: () => void refreshAll(true),
    });
    if (refreshBtn.dispose) sectionDisposers.header.push(refreshBtn);
    actions.append(refreshBtn);

    head.append(copy, actions);
    headerSlot.append(head);
  }

  function renderBanners() {
    disposeKitList(sectionDisposers.banners);
    bannersSlot.replaceChildren();

    const stack = createNode(doc, "div", "ekdp-cg-banner-stack ekdp-p-col");

    if (state.error) {
      const box = createNode(doc, "div", "ekdp-cg-banner ekdp-cg-banner--error");
      box.setAttribute("role", "alert");
      const copy = createNode(doc, "div", "ekdp-cg-banner-copy ekdp-p-col");
      const strong = doc.createElement("strong");
      strong.textContent = "部分数据或策略操作暂不可用";
      const text = doc.createElement("span");
      text.textContent = state.error;
      copy.append(strong, text);
      const retryBtn = makeButton({
        label: "重试",
        variant: "ghost",
        size: "sm",
        onClick: () => void refreshAll(true),
      });
      if (retryBtn.dispose) sectionDisposers.banners.push(retryBtn);
      box.append(copy, retryBtn);
      stack.append(box);
    }

    if (state.keepAliveAlert) {
      const alertBox = createNode(doc, "div", "ekdp-cg-banner ekdp-cg-banner--warning");
      alertBox.setAttribute("role", "status");
      const copy = createNode(doc, "div", "ekdp-cg-banner-copy ekdp-p-col");
      const strong = doc.createElement("strong");
      strong.textContent = "缓存保活状态提醒";
      const text = doc.createElement("span");
      text.textContent = state.keepAliveAlert;
      copy.append(strong, text);
      const dismissBtn = makeButton({
        label: "知道了",
        variant: "ghost",
        size: "sm",
        onClick: () => {
          state.keepAliveAlert = "";
          renderBanners();
        },
      });
      if (dismissBtn.dispose) sectionDisposers.banners.push(dismissBtn);
      alertBox.append(copy, dismissBtn);
      stack.append(alertBox);
    }

    if (stack.childElementCount > 0) {
      bannersSlot.append(stack);
    }
  }

  function dashboardSection(title, description) {
    const section = createNode(doc, "section", "ekdp-cg-section ekdp-p-col");
    const head = createNode(doc, "div", "ekdp-cg-section-head ekdp-p-row ekdp-p-wrap ekdp-p-between");
    const meta = createNode(doc, "div", "ekdp-cg-section-meta ekdp-p-col");
    const titleNode = createNode(doc, "h3", "ekdp-cg-section-title", title);
    const hint = createNode(doc, "p", "ekdp-cg-section-hint", description);
    meta.append(titleNode, hint);
    const card = createNode(doc, "div", "ekdp-cg-card ekdp-p-col ekdp-p-card");
    head.append(meta);
    section.append(head, card);
    return { section, head, card };
  }

  function policyRow(label, description, control, secondary = false) {
    const row = doc.createElement("div");
    row.className = `ekdp-cg-row ekdp-p-row ekdp-p-between${secondary ? " is-sub" : ""}`;
    const copy = createNode(doc, "div", "ekdp-cg-row-label ekdp-p-col");
    const title = doc.createElement("strong");
    title.textContent = label;
    const hint = doc.createElement("small");
    hint.textContent = description;
    copy.append(title, hint);
    row.append(copy, control);
    return row;
  }

  function policyToggle({ key, label, message, disposers }) {
    const checked = Boolean(state.policy[key].enabled);
    const disabled = !state.policyReady || state.writing;
    const onChange = (enabled) => void enqueuePolicyPatch({ [key]: { enabled } }, `${message}已${enabled ? "开启" : "关闭"}。`);
    if (kit?.createSwitch) {
      const control = kit.createSwitch({ checked, disabled, ariaLabel: label, onChange });
      disposers.push(control);
      return control;
    }
    const button = makeButton({ label: checked ? "已开启" : "已关闭", disabled, ariaLabel: label, onClick: () => onChange(!checked) });
    button.setAttribute("role", "switch");
    button.setAttribute("aria-checked", String(checked));
    return button;
  }

  function renderOverviewSection() {
    disposeKitList(sectionDisposers.overview);
    overviewSlot.replaceChildren();

    const { section, card } = dashboardSection(
      "缓存效率总览",
      "数据来自本机会话记录，只读展示，不改动官方会话文件。",
    );


    if (state.loading && !state.summary) {
      const loadingNode = kit?.createLoadingState
        ? kit.createLoadingState({ label: "正在读取缓存效率与策略数据…" })
        : (() => {
            const p = createNode(doc, "p", "ekdp-cg-note", "正在读取缓存效率与策略数据…");
            return p;
          })();
      if (loadingNode.dispose) sectionDisposers.overview.push(loadingNode);
      card.append(loadingNode);
      overviewSlot.append(section);
      return;
    }

    const summary = state.summary;
    const kpis = createNode(doc, "div", "ekdp-cg-kpis");

    const todayTotals = summary?.today;
    const hourTotals = summary?.hour;

    function addKpi(label, valueNodeOrText, noteText) {
      const kpi = createNode(doc, "div", "ekdp-cg-kpi ekdp-p-col");
      const lbl = createNode(doc, "span", "ekdp-cg-kpi-label", label);
      const val = createNode(doc, "strong", "ekdp-cg-kpi-value ekdp-p-row");
      if (typeof valueNodeOrText === "string") {
        val.textContent = valueNodeOrText;
      } else {
        val.append(valueNodeOrText);
      }
      const note = createNode(doc, "small", "ekdp-cg-kpi-note", noteText);
      kpi.append(lbl, val, note);
      kpis.append(kpi);
    }

    const todayNote = todayTotals?.reported === CACHE_NOT_REPORTED
      ? "供应商未上报缓存字段"
      : `复用缓存 ${tokenLabel(todayTotals?.inputCacheRead ?? 0)} · 新存 ${tokenLabel(todayTotals?.inputCacheCreation ?? 0)} · 重算 ${tokenLabel(todayTotals?.inputOther ?? 0)}`;
    addKpi("今日缓存命中率", hitRateLabel(todayTotals), todayNote);

    const hourNote = hourTotals?.reported === CACHE_NOT_REPORTED
      ? "供应商未上报缓存字段"
      : `复用 ${tokenLabel(hourTotals?.inputCacheRead ?? 0)} · ${hourTotals?.steps ?? 0} 步`;
    addKpi("近 1 小时命中率", hitRateLabel(hourTotals), hourNote);

    addKpi("平均生成速度", speedLabel(summary?.speed), "按服务端解码时长计算");

    const quotaState = summary?.quota?.state;
    const quotaTone = quotaState === "AVAILABLE" ? "success" : quotaState === "EXHAUSTED" ? "danger" : "neutral";
    const quotaLabel = quotaState === "AVAILABLE" ? "可用" : quotaState === "EXHAUSTED" ? "已用尽" : "未知";
    const quotaBadge = makeBadge(quotaLabel, quotaTone);
    if (quotaBadge.dispose) sectionDisposers.overview.push(quotaBadge);
    addKpi("当前额度", quotaBadge, summary?.quota?.note || summary?.quota?.source || "官方未返回额度");

    card.append(kpis);

    if (summary?.reportingNote) {
      const note = createNode(doc, "p", "ekdp-cg-note", summary.reportingNote);
      card.append(note);
    }

    const allModels = Array.isArray(summary?.models) ? summary.models : [];
    const models = state.showAllModels ? allModels : allModels.slice(0, 6);
    if (models.length > 0) {
      const list = createNode(doc, "div", "ekdp-cg-models ekdp-p-col");
      for (const model of models) {
        const row = createNode(doc, "div", "ekdp-cg-model-row");

        const name = createNode(doc, "span", "ekdp-cg-model-name");
        name.title = model.model || "";
        name.textContent = !model.model || model.model === "UNKNOWN" ? "未关联模型" : model.model;

        const meter = createNode(doc, "span", "ekdp-cg-meter");
        meter.setAttribute("aria-hidden", "true");
        const fill = createNode(doc, "span", "ekdp-cg-meter-fill");
        const pct = model.reported === CACHE_NOT_REPORTED || model.hitRate === null || model.hitRate === undefined
          ? 0
          : Math.max(2, Math.min(100, Number(model.hitRate) * 100));
        fill.style.width = `${pct}%`;
        meter.append(fill);

        const rate = createNode(doc, "span", "ekdp-cg-model-rate", hitRateLabel(model));

        const spd = createNode(doc, "span", "ekdp-cg-model-speed", speedLabel(model.speed));

        row.append(name, meter, rate, spd);
        list.append(row);
      }
      if (allModels.length > 6) {
        const toggleBtn = makeButton({
          label: state.showAllModels ? "收起模型列表" : `展开其余 ${allModels.length - 6} 个模型`,
          variant: "ghost",
          size: "sm",
          onClick: () => {
            state.showAllModels = !state.showAllModels;
            renderOverviewSection();
          },
        });
        if (toggleBtn.dispose) sectionDisposers.overview.push(toggleBtn);
        list.append(toggleBtn);
      }
      card.append(list);
    }

    overviewSlot.append(section);
  }

  function renderHistorySection() {
    disposeKitList(sectionDisposers.history);
    historySlot.replaceChildren();

    const { section, head, card } = dashboardSection(
      "缓存节省与用量趋势",
      "按小时或天聚合输入 Token 构成，深色段为缓存命中读取。",
    );

    const segmented = createNode(doc, "div", "ekdp-cg-segmented ekdp-p-tabs");
    segmented.setAttribute("role", "group");
    segmented.setAttribute("aria-label", "统计时间区间");

    for (const item of HISTORY_RANGES) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = `ekdp-cg-seg-btn ekdp-p-tab${state.range === item ? " is-on is-active" : ""}`;
      btn.setAttribute("aria-pressed", String(state.range === item));
      btn.textContent = item;
      const onClick = () => {
        if (state.range === item) return;
        state.range = item;
        renderHistorySection();
        void loadHistory();
      };
      btn.addEventListener("click", onClick);
      sectionDisposers.history.push(() => btn.removeEventListener("click", onClick));
      segmented.append(btn);
    }

    head.append(segmented);

    const points = Array.isArray(state.history?.points) ? state.history.points : [];
    if (points.length === 0) {
      const empty = makeEmpty("这段时间还没有用量记录", "正常开始对话后，缓存帮你省下的用量趋势会显示在这里。");
      if (empty.dispose) sectionDisposers.history.push(empty);
      card.append(empty);
    } else {
      const peak = points.reduce((max, pt) => {
        const t = pt?.totals || {};
        const total = Number(t.inputOther || 0) + Number(t.inputCacheRead || 0) + Number(t.inputCacheCreation || 0);
        return Math.max(max, total);
      }, 0);

      const wrap = createNode(doc, "div", "ekdp-cg-spark-wrap ekdp-p-col");

      const spark = createNode(doc, "div", "ekdp-cg-spark");
      spark.setAttribute("aria-label", `${state.history?.range || state.range} 缓存读取与输入分布`);

      for (const pt of points) {
        const t = pt?.totals || {};
        const read = Number(t.inputCacheRead || 0);
        const creation = Number(t.inputCacheCreation || 0);
        const other = Number(t.inputOther || 0);
        const total = read + creation + other;
        const empty = total <= 0;

        const col = createNode(doc, "div", "ekdp-cg-spark-col");

        const bar = doc.createElement("div");
        bar.className = `ekdp-cg-spark-bar${empty ? " is-empty" : ""}`;
        const heightPct = empty || peak <= 0 ? 2 : Math.max(4, Math.round((total / peak) * 100));
        bar.style.height = empty ? "2px" : `${heightPct}%`;
        bar.title = empty
          ? `${pt.bucket}：无记录`
          : `${pt.bucket}：命中率 ${hitRateLabel(t)} · 复用缓存 ${tokenLabel(read)} · 新存 ${tokenLabel(creation)} · 重算 ${tokenLabel(other)}`;

        if (!empty && read > 0) {
          const hit = createNode(doc, "span", "ekdp-cg-spark-hit");
          hit.style.height = `${Math.max(6, Math.round((read / total) * 100))}%`;
          bar.append(hit);
        }

        col.append(bar);
        spark.append(col);
      }

      const legendRow = createNode(doc, "div", "ekdp-cg-spark-legend ekdp-p-row ekdp-p-wrap ekdp-p-between");
      const legendItems = createNode(doc, "span", "ekdp-cg-legend-items");

      const hitLegend = doc.createElement("span");
      const hitDot = createNode(doc, "span", "ekdp-cg-legend-dot is-hit");
      hitLegend.append(hitDot, "缓存命中读取");

      const otherLegend = doc.createElement("span");
      const otherDot = createNode(doc, "span", "ekdp-cg-legend-dot is-other");
      otherLegend.append(otherDot, "新建 / 未命中");

      legendItems.append(hitLegend, otherLegend);
      legendRow.append(legendItems);

      wrap.append(spark, legendRow);

      if (state.history?.totals) {
        const totals = state.history.totals;
        const totalsBar = createNode(doc, "div", "ekdp-cg-totals ekdp-p-wrap");
        const pairs = [
          ["区间命中率", hitRateLabel(totals)],
          ["缓存读取", tokenLabel(totals.inputCacheRead)],
          ["缓存新建", tokenLabel(totals.inputCacheCreation)],
          ["未命中", tokenLabel(totals.inputOther)],
          ["输出", tokenLabel(totals.output)],
        ];
        for (const [k, v] of pairs) {
          const item = doc.createElement("span");
          item.append(`${k} `);
          const strong = doc.createElement("strong");
          strong.textContent = v;
          item.append(strong);
          totalsBar.append(item);
        }
        wrap.append(totalsBar);
      }

      card.append(wrap);
    }

    historySlot.append(section);
  }

  function renderPolicySection() {
    disposeKitList(sectionDisposers.policy);
    policySlot.replaceChildren();

    const { section, card } = dashboardSection(
      "全局空闲缓存保活策略",
      "仅在空闲会话执行，运行中或等待后台子代理时自动暂停；单会话可在输入框工具栏单独覆写。",
    );


    const idle = state.policy.idleKeepAlive;
    const controlsDisabled = !state.policyReady || state.writing;

    const label = "启用全局空闲缓存保活";
    const toggle = policyToggle({ key: "idleKeepAlive", label, message: "全局空闲缓存保活", disposers: sectionDisposers.policy });
    card.append(policyRow(label, "会自动按各模型的缓存有效期调整保活间隔，数据较少时使用默认间隔。", toggle));

    if (idle.enabled) {
      const countCtrl = createNumberControl({
        label: "默认保活次数",
        value: idle.defaultCount,
        min: 1,
        max: 20,
        unit: "次",
        disabled: controlsDisabled,
        disposers: sectionDisposers.policy,
        onCommit: nextValue => {
          void enqueuePolicyPatch(
            { idleKeepAlive: { defaultCount: nextValue } },
            "默认保活次数已保存。",
          );
        },
      });
      card.append(policyRow("默认保活次数", "每次真实对话请求后重置计数（1–20 次）。", countCtrl, true));

      const quotaCtrl = createNumberControl({
        label: "最低剩余额度门槛",
        value: idle.minQuotaPercent,
        min: 0,
        max: 100,
        unit: "%",
        disabled: controlsDisabled,
        disposers: sectionDisposers.policy,
        onCommit: nextValue => {
          void enqueuePolicyPatch(
            { idleKeepAlive: { minQuotaPercent: nextValue } },
            "最低剩余额度门槛已保存。",
          );
        },
      });
      card.append(policyRow("最低剩余额度门槛", "剩余订阅额度低于该百分比时自动停止保活；设为 0 表示不限制（0–100%）。", quotaCtrl, true));

      const safetyNote = createNode(doc, "p", "ekdp-cg-note", "所有供应商均按剩余 Token 预算控制保活发送，连续两次未命中自动停止；保活回合仅在安全校验通过后撤回。");
      card.append(safetyNote);
    }

    policySlot.append(section);
  }

  function renderRecoverySection() {
    disposeKitList(sectionDisposers.recovery);
    recoverySlot.replaceChildren();

    const { section, head, card } = dashboardSection(
      "限流后自动续跑",
      "对话遇到限流或额度不足停住时，等额度恢复后自动接着跑。",
    );

    const checkBtn = makeButton({
      label: state.checkingRecovery ? "检查中…" : "立即检查",
      variant: "secondary",
      size: "sm",
      loading: state.checkingRecovery,
      disabled: state.checkingRecovery || state.writing,
      onClick: () => void runRecoveryCheck(),
    });
    if (checkBtn.dispose) sectionDisposers.recovery.push(checkBtn);

    head.append(checkBtn);

    const recovery = state.policy.recovery;
    const controlsDisabled = !state.policyReady || state.writing;

    const label = "启用限流后自动续跑";
    const toggle = policyToggle({ key: "recovery", label, message: "限流后自动续跑", disposers: sectionDisposers.recovery });
    card.append(policyRow(label, "官方对话在额度恢复后自动继续，自定义服务会按设定间隔重试。", toggle));

    if (recovery.enabled) {
      const intervalCtrl = createNumberControl({
        label: "额度检测间隔",
        value: recovery.intervalSeconds,
        min: 15,
        max: 3600,
        unit: "秒",
        disabled: controlsDisabled,
        disposers: sectionDisposers.recovery,
        onCommit: nextValue => {
          void enqueuePolicyPatch(
            { recovery: { intervalSeconds: nextValue } },
            "额度检测间隔已保存。",
          );
        },
      });
      card.append(policyRow("额度检测间隔", "等待恢复的会话按该间隔检测额度状态（15–3600 秒）。", intervalCtrl, true));
    }

    const activeId = (ctx.activeSessionId?.() || "").trim();
    const entries = Array.isArray(recovery.entries) ? recovery.entries : [];
    const activeWatched = activeId
      ? entries.find(entry => {
          const target = parseRecoveryEntryTarget(entry);
          return target.kind === "session" && target.id === activeId;
        })
      : null;

    if (activeId) {
      const description = activeWatched
        ? `已在续跑监听队列中（${RECOVERY_STATUS[activeWatched.status]?.label || activeWatched.status}）`
        : `会话 ${activeId.slice(0, 16)} 尚未加入 429 自动续跑监听。`;

      const busyKey = `session:${activeId}`;
      const isBusy = state.recoveryBusyKey === busyKey;
      const actionBtn = makeButton({
        label: activeWatched ? "停止监听" : "监听当前会话",
        variant: activeWatched ? "ghost" : "secondary",
        size: "sm",
        loading: isBusy,
        disabled: isBusy || state.checkingRecovery,
        onClick: () => void toggleWatchSession(activeId, "session", !activeWatched),
      });
      if (actionBtn.dispose) sectionDisposers.recovery.push(actionBtn);
      card.append(policyRow("当前活跃会话", description, actionBtn, true));
    }

    if (entries.length === 0) {
      const empty = makeEmpty("还没有开启自动续跑的对话", "可以点上方添加当前对话，或在下方列表给指定对话开启限流续跑，遇到限流暂停后就会自动接着跑。");
      if (empty.dispose) sectionDisposers.recovery.push(empty);
      card.append(empty);
    } else {
      for (const entry of entries) {
        const target = parseRecoveryEntryTarget(entry);
        const statusMeta = RECOVERY_STATUS[entry.status] || { label: entry.status || "未知状态", tone: "neutral" };
        const row = createNode(doc, "div", "ekdp-cg-recovery-entry ekdp-p-row ekdp-p-between");

        const main = createNode(doc, "div", "ekdp-cg-recovery-main ekdp-p-col");

        const titleLine = createNode(doc, "div", "ekdp-cg-recovery-title-line ekdp-p-row ekdp-p-wrap");
        const strong = doc.createElement("strong");
        strong.textContent = entry.title || target.id.slice(0, 14) || "未命名会话";
        const kindBadge = makeBadge(target.kind === "planner" ? "规划线程" : "原生会话", "neutral");
        const statusBadge = makeBadge(statusMeta.label, statusMeta.tone);
        if (kindBadge.dispose) sectionDisposers.recovery.push(kindBadge);
        if (statusBadge.dispose) sectionDisposers.recovery.push(statusBadge);
        titleLine.append(strong, kindBadge, statusBadge);

        const detailParts = [];
        if (entry.note) detailParts.push(entry.note);
        if (entry.nextAt) {
          const nextTime = formatShortTime(entry.nextAt);
          if (nextTime) detailParts.push(`下次检测 ${nextTime}`);
        }
        const metaEl = createNode(doc, "span", "ekdp-cg-recovery-meta", detailParts.join(" · ") || "等待下一次额度状态检测");
        main.append(titleLine, metaEl);

        const actions = createNode(doc, "div", "ekdp-cg-recovery-actions");
        const entryKey = `${target.kind}:${target.id}`;
        const unwatchBtn = makeButton({
          label: "停止监听",
          variant: "ghost",
          size: "sm",
          loading: state.recoveryBusyKey === entryKey,
          disabled: state.recoveryBusyKey === entryKey || state.checkingRecovery,
          onClick: () => void toggleWatchSession(target.id, target.kind, false),
        });
        if (unwatchBtn.dispose) sectionDisposers.recovery.push(unwatchBtn);
        actions.append(unwatchBtn);

        row.append(main, actions);
        card.append(row);
      }
    }

    recoverySlot.append(section);
  }

  function renderRetentionSection() {
    disposeKitList(sectionDisposers.retention);
    retentionSlot.replaceChildren();

    const { section, card } = dashboardSection(
      "缓存有效期参考",
      state.retention?.note || "记录隔多久再发消息时缓存还在，用来参考设置自动保活间隔。",
    );


    const byModel = Array.isArray(state.retention?.byModel) ? state.retention.byModel : [];
    if (state.retentionModel && !byModel.some(item => item.model === state.retentionModel)) {
      state.retentionModel = "";
    }
    const activeModel = byModel.find(item => item.model === state.retentionModel);
    const buckets = activeModel?.idleBuckets || state.retention?.idleBuckets || [];

    const row = createNode(doc, "div", "ekdp-cg-row ekdp-p-col is-stacked");

    if (byModel.length > 0) {
      const topBar = createNode(doc, "div", "ekdp-cg-retention-head ekdp-p-row ekdp-p-wrap ekdp-p-between");
      const lbl = createNode(doc, "span", "ekdp-cg-kpi-label", "按模型筛选记录");
      const selectWrap = createNode(doc, "div", "ekdp-cg-retention-select");
      const selectOptions = [
        { value: "", label: "全部模型" },
        ...byModel.map(item => ({
          value: item.model,
          label: `${item.model}${typeof item.samples === "number" && item.samples > 0 ? `（${item.samples} 次）` : ""}`,
        })),
      ];
      const selectEl = kit?.createSelect
        ? kit.createSelect({
            value: state.retentionModel,
            options: selectOptions,
            ariaLabel: "按模型筛选记录",
            onChange: value => {
              state.retentionModel = value;
              renderRetentionSection();
            },
          })
        : (() => {
            const el = createNode(doc, "select", "ekdp-kit-select");
            for (const opt of selectOptions) {
              const o = doc.createElement("option");
              o.value = opt.value;
              o.textContent = opt.label;
              el.append(o);
            }
            el.value = state.retentionModel;
            el.addEventListener("change", () => {
              state.retentionModel = el.value;
              renderRetentionSection();
            });
            return el;
          })();
      if (selectEl.dispose) sectionDisposers.retention.push(selectEl);
      selectWrap.append(selectEl);
      topBar.append(lbl, selectWrap);
      row.append(topBar);
    }

    if (buckets.length === 0) {
      const empty = makeEmpty("还没有足够的数据", "正常多聊几轮、中间隔几分钟再发消息，这里会自动统计缓存大约能保留多久。");
      if (empty.dispose) sectionDisposers.retention.push(empty);
      row.append(empty);
    } else {
      const list = createNode(doc, "div", "ekdp-cg-retention-list ekdp-p-col");
      for (const bucket of buckets) {
        const bRow = createNode(doc, "div", "ekdp-cg-retention-row");

        const bLabel = createNode(doc, "span", "ekdp-cg-retention-label", bucket.label || "--");

        const meter = createNode(doc, "span", "ekdp-cg-meter");
        meter.setAttribute("aria-hidden", "true");
        const fill = createNode(doc, "span", "ekdp-cg-meter-fill");
        const widthPct = bucket.hitRate === null || bucket.hitRate === undefined
          ? 0
          : Math.max(2, Math.min(100, Number(bucket.hitRate) * 100));
        fill.style.width = `${widthPct}%`;
        meter.append(fill);

        const bVal = createNode(doc, "span", "ekdp-cg-retention-val", bucket.reported === CACHE_NOT_REPORTED
          ? "未上报"
          : bucket.hitRate === null || bucket.hitRate === undefined
            ? "无样本"
            : `${(Number(bucket.hitRate) * 100).toFixed(0)}%（${bucket.samples || 0} 次）`);

        bRow.append(bLabel, meter, bVal);
        list.append(bRow);
      }
      row.append(list);
    }

    card.append(row);
    retentionSlot.append(section);
  }

  function renderSessionsSection() {
    disposeKitList(sectionDisposers.sessions);
    sessionsSlot.replaceChildren();

    const { section, card } = dashboardSection(
      "活跃会话缓存状态",
      "“距上次请求”仅统计主代理模型请求，子代理活动不会重置空闲时长。",
    );


    if (state.sessions.length === 0) {
      const empty = makeEmpty("还没有对话缓存记录", "正常开始一段对话后，每个对话的缓存命中和空闲时长就会显示在这里。");
      if (empty.dispose) sectionDisposers.sessions.push(empty);
      card.append(empty);
      sessionsSlot.append(section);
      return;
    }

    const watchedIds = new Set(
      (state.policy.recovery.entries || [])
        .map(parseRecoveryEntryTarget)
        .filter(item => item.kind === "session")
        .map(item => item.id),
    );

    const table = createNode(doc, "div", "ekdp-cg-table ekdp-p-col");
    table.setAttribute("role", "table");
    table.setAttribute("aria-label", "活跃会话缓存状态");

    const headRow = createNode(doc, "div", "ekdp-cg-table-head");
    headRow.setAttribute("role", "row");
    for (const colTitle of ["会话", "命中率", "距上次请求", "状态", "429 监听"]) {
      const cell = doc.createElement("span");
      cell.setAttribute("role", "columnheader");
      cell.textContent = colTitle;
      headRow.append(cell);
    }
    table.append(headRow);

    for (const row of state.sessions) {
      const tr = createNode(doc, "div", "ekdp-cg-table-row");
      tr.setAttribute("role", "row");

      const main = createNode(doc, "span", "ekdp-cg-cell-main ekdp-p-col");
      main.setAttribute("role", "cell");
      const name = doc.createElement("strong");
      name.textContent = row.title || "未命名会话";
      const model = doc.createElement("small");
      model.title = row.model || "";
      model.textContent = !row.model || row.model === "UNKNOWN" ? "模型未关联" : row.model;
      main.append(name, model);

      const rate = createNode(doc, "span", "ekdp-cg-cell-num");
      rate.setAttribute("role", "cell");
      rate.textContent = hitRateLabel(row.recent);

      const idle = createNode(doc, "span", "ekdp-cg-cell-idle");
      idle.setAttribute("role", "cell");
      idle.textContent = idleLabel(row.idleMinutes);

      const stateCell = doc.createElement("span");
      stateCell.setAttribute("role", "cell");
      const badge = row.blocked
        ? makeBadge("阻塞等待中", "warning")
        : row.openBackground > 0
          ? makeBadge(`${row.openBackground} 个后台子代理`, "info")
          : makeBadge("空闲", "neutral");
      if (badge.dispose) sectionDisposers.sessions.push(badge);
      stateCell.append(badge);

      const actionCell = doc.createElement("span");
      actionCell.setAttribute("role", "cell");
      const isWatched = watchedIds.has(row.sessionId);
      const key = `session:${row.sessionId}`;
      const busy = state.recoveryBusyKey === key;
      const watchBtn = makeButton({
        label: isWatched ? "取消监听" : "监听 429",
        variant: isWatched ? "ghost" : "secondary",
        size: "sm",
        loading: busy,
        disabled: busy || state.checkingRecovery,
        onClick: () => void toggleWatchSession(row.sessionId, "session", !isWatched),
      });
      if (watchBtn.dispose) sectionDisposers.sessions.push(watchBtn);
      actionCell.append(watchBtn);

      tr.append(main, rate, idle, stateCell, actionCell);
      table.append(tr);
    }

    card.append(table);
    sessionsSlot.append(section);
  }

  function renderReceiptsSection() {
    disposeKitList(sectionDisposers.receipts);
    receiptsSlot.replaceChildren();

    const { section, card } = dashboardSection(
      "保活与续跑记录",
      "记录每次自动保活是否保住缓存，以及限流恢复后自动续跑的执行结果。",
    );


    if (state.receipts.length === 0) {
      const empty = makeEmpty("还没有保活或续跑记录", "开启上面的缓存保活或限流后自动续跑，每次自动执行的结果会实时显示在这里。");
      if (empty.dispose) sectionDisposers.receipts.push(empty);
      card.append(empty);
    } else {
      const list = createNode(doc, "div", "ekdp-cg-receipts ekdp-p-col");
      for (const receipt of state.receipts) {
        const row = createNode(doc, "div", "ekdp-cg-receipt");

        const metaState = RECEIPT_STATE[receipt.state] || { label: receipt.state || "未知", tone: "neutral" };
        const badge = makeBadge(metaState.label, metaState.tone);
        if (badge.dispose) sectionDisposers.receipts.push(badge);

        const kindEl = createNode(doc, "span", "ekdp-cg-receipt-kind", KIND_LABEL[receipt.kind] || receipt.kind || "未知");

        const sessionEl = createNode(doc, "span", "ekdp-cg-receipt-session");
        const label = receipt.sessionTitle || String(receipt.sessionId || "").slice(0, 12) || "--";
        sessionEl.title = label;
        sessionEl.textContent = label;

        const noteEl = createNode(doc, "span", "ekdp-cg-receipt-note", receipt.note || "");

        const timeEl = createNode(doc, "span", "ekdp-cg-receipt-time", formatShortTime(receipt.at));

        row.append(badge, kindEl, sessionEl, noteEl, timeEl);
        list.append(row);
      }
      card.append(list);
    }

    receiptsSlot.append(section);
  }

  function renderAll() {
    if (disposed) return;
    renderHeader();
    renderBanners();
    renderOverviewSection();
    renderHistorySection();
    renderPolicySection();
    renderRecoverySection();
    renderRetentionSection();
    renderSessionsSection();
    renderReceiptsSection();
  }

  async function loadHistory() {
    const seq = ++historySeq;
    try {
      const next = await ctx.core.request("cache.history", { range: state.range });
      if (disposed || seq !== historySeq) return;
      state.history = next && typeof next === "object" ? next : null;
    } catch {
      if (disposed || seq !== historySeq) return;
      state.history = null;
    }
    if (!disposed) renderHistorySection();
  }

  async function loadReceiptsOnly() {
    if (disposed || !isVisible()) return;
    try {
      const next = await ctx.core.request("cache.receipts", { limit: 20 });
      if (disposed) return;
      if (Array.isArray(next)) {
        state.receipts = next;
        renderReceiptsSection();
      }
    } catch {
      // ignore transient receipt refresh error
    }
  }

  async function loadCacheReadings() {
    const seq = ++readingsSeq;
    const [summaryRes, sessionsRes, retentionRes, receiptsRes] = await Promise.allSettled([
      ctx.core.request("cache.summary"),
      ctx.core.request("cache.sessions", { limit: 20 }),
      ctx.core.request("cache.retention"),
      ctx.core.request("cache.receipts", { limit: 20 }),
    ]);
    if (disposed || seq !== readingsSeq) return [];
    const errors = [];
    if (summaryRes.status === "fulfilled") state.summary = summaryRes.value || null;
    else errors.push(`缓存概览：${errorText(summaryRes.reason)}`);

    if (sessionsRes.status === "fulfilled") state.sessions = Array.isArray(sessionsRes.value) ? sessionsRes.value : [];
    else errors.push(`会话缓存：${errorText(sessionsRes.reason)}`);

    if (retentionRes.status === "fulfilled") state.retention = retentionRes.value || null;
    else errors.push(`保留观测：${errorText(retentionRes.reason)}`);

    if (receiptsRes.status === "fulfilled") state.receipts = Array.isArray(receiptsRes.value) ? receiptsRes.value : [];
    else errors.push(`执行收据：${errorText(receiptsRes.reason)}`);

    return errors;
  }

  async function refreshAll(manual = false) {
    if (disposed) return;
    const seq = ++loadSeq;
    state.refreshing = manual;
    if (manual) {
      state.error = "";
      renderHeader();
      renderBanners();
    }

    const [cacheErrors, policyRes, recoveryRes] = await Promise.all([
      loadCacheReadings(),
      ctx.core.request("automation.get").then(
        value => ({ ok: true, value }),
        reason => ({ ok: false, reason }),
      ),
      ctx.core.request("recovery.get").then(
        value => ({ ok: true, value }),
        reason => ({ ok: false, reason }),
      ),
      loadHistory(),
    ]);
    if (disposed || seq !== loadSeq) return;

    const allErrors = [...cacheErrors];
    if (policyRes.ok && policyRes.value && typeof policyRes.value === "object") {
      if (!state.writing && state.editingCount === 0) {
        state.rawPolicy = { ...policyRes.value };
        state.policy = normalizePolicy(policyRes.value);
      }
      state.policyReady = true;
    } else if (!policyRes.ok) {
      allErrors.push(`自动化策略：${errorText(policyRes.reason)}`);
    }

    if (recoveryRes.ok && recoveryRes.value && typeof recoveryRes.value === "object") {
      if (!state.writing && state.editingCount === 0) {
        state.policy = normalizePolicy({ ...state.policy, recovery: recoveryRes.value }, state.policy);
        state.rawPolicy = { ...state.rawPolicy, recovery: state.policy.recovery };
      }
    } else if (!recoveryRes.ok && !policyRes.ok) {
      allErrors.push(`续跑状态：${errorText(recoveryRes.reason)}`);
    }

    state.loading = false;
    state.refreshing = false;
    state.error = allErrors.length > 0 ? allErrors.join("；") : "";
    renderAll();
    if (manual && !state.error) {
      setNotice("数据已刷新。");
    }
  }

  async function runRecoveryCheck() {
    if (disposed || state.checkingRecovery) return;
    state.checkingRecovery = true;
    state.error = "";
    setNotice("");
    renderRecoverySection();
    renderBanners();
    try {
      const next = await ctx.core.request("recovery.check");
      if (disposed) return;
      if (next && typeof next === "object") {
        state.policy = normalizePolicy({ ...state.policy, recovery: next }, state.policy);
        state.rawPolicy = { ...state.rawPolicy, recovery: state.policy.recovery };
      }
      setNotice("已执行额度恢复检查。");
      void loadReceiptsOnly();
    } catch (cause) {
      if (disposed) return;
      state.error = `执行额度检查失败：${errorText(cause)}`;
    } finally {
      state.checkingRecovery = false;
      if (!disposed) {
        renderBanners();
        renderRecoverySection();
        renderSessionsSection();
      }
    }
  }

  async function toggleWatchSession(sessionId, kind, watch) {
    if (disposed || !sessionId) return;
    const key = `${kind}:${sessionId}`;
    if (state.recoveryBusyKey) return;
    state.recoveryBusyKey = key;
    state.error = "";
    setNotice("");
    renderRecoverySection();
    renderSessionsSection();
    renderBanners();
    try {
      const action = watch ? "recovery.watch" : "recovery.unwatch";
      const next = await ctx.core.request(action, { id: sessionId, kind });
      if (disposed) return;
      if (next && typeof next === "object") {
        state.policy = normalizePolicy({ ...state.policy, recovery: next }, state.policy);
        state.rawPolicy = { ...state.rawPolicy, recovery: state.policy.recovery };
      }
      setNotice(watch ? "已加入 429 自动续跑监听。" : "已停止监听该会话的 429 状态。");
    } catch (cause) {
      if (disposed) return;
      state.error = `${watch ? "添加" : "停止"}监听失败：${errorText(cause)}`;
    } finally {
      state.recoveryBusyKey = "";
      if (!disposed) {
        renderBanners();
        renderRecoverySection();
        renderSessionsSection();
      }
    }
  }

  function scheduleCacheRefresh() {
    if (disposed || !isVisible()) return;
    if (cacheDebounceTimer) clearTimeout(cacheDebounceTimer);
    cacheDebounceTimer = setTimeout(() => {
      cacheDebounceTimer = null;
      if (disposed || !isVisible()) return;
      void Promise.all([loadCacheReadings(), loadHistory()]).then(() => {
        if (!disposed) {
          renderOverviewSection();
          renderRetentionSection();
          renderSessionsSection();
          renderReceiptsSection();
        }
      });
    }, 500);
  }

  permanentDisposers.push(
    safeSubscribe(ctx, "cache", () => {
      scheduleCacheRefresh();
    }),
  );

  permanentDisposers.push(
    safeSubscribe(ctx, "automation", event => {
      if (disposed || !event || typeof event !== "object") return;
      if ("idleKeepAlive" in event || "keepAlive" in event) {
        if (!state.writing && state.editingCount === 0) {
          state.rawPolicy = { ...state.rawPolicy, ...event };
          state.policy = normalizePolicy(event, state.policy);
          state.policyReady = true;
          renderPolicySection();
          renderRecoverySection();
          renderSessionsSection();
        }
      }
      if (event.kind === "idle_keepalive" || event.kind === "recovery") {
        void loadReceiptsOnly();
      }
    }),
  );

  permanentDisposers.push(
    safeSubscribe(ctx, "keepalive", event => {
      if (disposed || !event || typeof event !== "object") return;
      if (event.type === "keepalive.alert" && event.message) {
        state.keepAliveAlert = String(event.message);
        renderBanners();
      }
      if (event.type === "keepalive.session") {
        void loadReceiptsOnly();
      }
    }),
  );

  permanentDisposers.push(
    safeSubscribe(ctx, "recovery", event => {
      if (disposed || !event || typeof event !== "object") return;
      if (!state.writing && state.editingCount === 0 && ("entries" in event || "enabled" in event)) {
        state.policy = normalizePolicy({ ...state.policy, recovery: event }, state.policy);
        state.rawPolicy = { ...state.rawPolicy, recovery: state.policy.recovery };
        renderRecoverySection();
        renderSessionsSection();
      }
    }),
  );

  const onActiveSessionChange = () => {
    if (!disposed) renderRecoverySection();
  };
  globalThis.addEventListener?.("ekd:active-session", onActiveSessionChange);
  permanentDisposers.push(() => {
    globalThis.removeEventListener?.("ekd:active-session", onActiveSessionChange);
  });

  const onVisibilityChange = () => {
    if (!disposed && isVisible()) void refreshAll(false);
  };
  doc.addEventListener?.("visibilitychange", onVisibilityChange);
  permanentDisposers.push(() => doc.removeEventListener?.("visibilitychange", onVisibilityChange));

  renderAll();
  onVisibilityChange();

  return function cleanup() {
    if (disposed) return;
    disposed = true;
    if (cacheDebounceTimer) {
      clearTimeout(cacheDebounceTimer);
      cacheDebounceTimer = null;
    }
    for (const key of Object.keys(sectionDisposers)) {
      disposeKitList(sectionDisposers[key]);
    }
    disposeKitList(permanentDisposers);
    root.remove();
  };
}

function summarizePill(sessionId, view, loading) {
  if (!sessionId) {
    return { text: "缓存保活", tone: "muted", title: "缓存保活：当前未打开会话" };
  }
  if (loading && !view) {
    return { text: "保活…", tone: "muted", title: "正在读取当前会话缓存保活状态" };
  }
  if (!view) {
    return { text: "缓存保活", tone: "muted", title: "点击管理当前会话缓存保活策略" };
  }
  const modeLabel = view.mode === "off"
    ? "已关闭"
    : view.mode === "count"
      ? `指定 ${view.targetCount} 次`
      : `跟随全局（${view.globalEnabled ? `${view.globalCount} 次` : "全局关闭"}）`;
  let text = "保活";
  if (view.mode === "off") {
    text = "保活 · 关";
  } else if (view.inFlight) {
    text = "保活中…";
  } else if (view.effectiveEnabled) {
    const used = Number.isFinite(Number(view.usedCount)) ? Number(view.usedCount) : 0;
    const limit = Number.isFinite(Number(view.effectiveLimit)) ? Number(view.effectiveLimit) : 0;
    text = view.state === "stopped"
      ? `保活 · 已停 (${used}/${limit})`
      : `保活 ${used}/${limit}`;
  } else if (view.mode === "count" && !view.globalEnabled) {
    text = "保活（未开总开关）";
  } else {
    text = `保活 · ${view.statusLabel || "未启用"}`;
  }

  const tipParts = [`当前会话缓存保活：${view.statusLabel || "未启用"}`, `模式：${modeLabel}`];
  if (view.effectiveEnabled) {
    tipParts.push(`已用 ${view.usedCount}/${view.effectiveLimit} 次`);
    if (view.policy?.intervalMinutes > 0) {
      tipParts.push(`间隔 ${view.policy.intervalMinutes} 分钟`);
    }
    if (view.estimatedTokens > 0) {
      tipParts.push(`估算 ${tokenLabel(view.estimatedTokens)} Token/次`);
    }
  }
  if (view.stoppedDetail) tipParts.push(view.stoppedDetail);
  else if (view.lastNote) tipParts.push(view.lastNote);

  return {
    text,
    tone: view.statusTone || "muted",
    title: tipParts.join(" · "),
  };
}

function positionPopover(menuEl, anchorEl) {
  const winW = globalThis.innerWidth || 1024;
  const winH = globalThis.innerHeight || 768;
  const menuW = Math.min(296, Math.max(220, winW - 24));
  const measuredH = menuEl.getBoundingClientRect().height || menuEl.offsetHeight || 0;
  const menuH = measuredH > 0 ? measuredH : 310;

  if (anchorEl && anchorEl.isConnected) {
    const rect = anchorEl.getBoundingClientRect();
    if (rect.width > 0 || rect.height > 0) {
      let left = rect.right - menuW;
      if (left < 12) left = Math.min(rect.left, Math.max(12, winW - menuW - 12));
      if (left + menuW > winW - 12) left = Math.max(12, winW - menuW - 12);

      let top = rect.top - menuH - 8;
      if (top < 12 && rect.bottom + 8 + menuH <= winH - 12) {
        top = rect.bottom + 8;
      }
      if (top < 12) top = 12;
      if (top + menuH > winH - 12) top = Math.max(12, winH - menuH - 12);

      menuEl.style.left = `${Math.round(left)}px`;
      menuEl.style.top = `${Math.round(top)}px`;
      return;
    }
  }

  const left = Math.max(12, Math.round((winW - menuW) / 2));
  const top = Math.max(12, Math.round((winH - menuH) / 2));
  menuEl.style.left = `${left}px`;
  menuEl.style.top = `${top}px`;
}

export async function activate(ctx) {
  let disposed = false;
  const pluginDisposers = [];

  const viewCache = new Map();
  const inFlightGets = new Map();
  let currentSessionId = (ctx.activeSessionId?.() || "").trim();
  let pillButton = null;
  let pillLoading = false;
  let popoverState = null;

  function getActiveSessionId() {
    return (ctx.activeSessionId?.() || "").trim();
  }

  function updatePillDOM() {
    if (!pillButton || !pillButton.isConnected) return;
    const cached = currentSessionId ? viewCache.get(currentSessionId)?.view || null : null;
    const summary = summarizePill(currentSessionId, cached, pillLoading);
    pillButton.className = `ekdp-cg-pill is-${summary.tone}`;
    pillButton.title = summary.title;
    pillButton.setAttribute("aria-expanded", String(Boolean(popoverState)));
    const textEl = pillButton.querySelector(".ekdp-cg-pill-text");
    if (textEl) textEl.textContent = summary.text;
  }

  async function fetchSessionKeepAlive(sessionId, force = false) {
    if (disposed || !sessionId) return null;
    const cached = viewCache.get(sessionId);
    if (!force && cached && Date.now() - cached.fetchedAt < 10_000) {
      return cached.view;
    }
    if (inFlightGets.has(sessionId)) {
      return inFlightGets.get(sessionId);
    }
    pillLoading = sessionId === currentSessionId && !cached;
    updatePillDOM();

    const req = ctx.core
      .request("keepalive.session.get", { id: sessionId })
      .then(view => {
        if (!disposed && view && typeof view === "object") {
          viewCache.set(sessionId, { view, fetchedAt: Date.now() });
        }
        return view || null;
      })
      .catch(cause => {
        ctx.log?.("warn", `读取会话保活状态失败：${errorText(cause)}`);
        return cached?.view || null;
      })
      .finally(() => {
        inFlightGets.delete(sessionId);
        if (sessionId === currentSessionId) {
          pillLoading = false;
          updatePillDOM();
        }
      });

    inFlightGets.set(sessionId, req);
    return req;
  }

  function closePopover(restoreFocus = false) {
    if (!popoverState) return;
    const closing = popoverState;
    popoverState = null;
    closing.dispose();
    updatePillDOM();
    if (restoreFocus && pillButton && pillButton.isConnected) {
      try {
        pillButton.focus();
      } catch {
        // ignore focus errors
      }
    }
  }

  function openPopover(targetSessionId, anchorEl) {
    if (disposed) return;
    const resolvedSessionId = (targetSessionId || getActiveSessionId() || "").trim();

    if (popoverState && popoverState.sessionId === resolvedSessionId) {
      closePopover(true);
      return;
    }
    closePopover(false);

    const localDisposers = [];
    const kit = ctx.ui?.kit;
    let menuDisposed = false;
    let menuEl = null;
    let sessionId = resolvedSessionId;
    let view = sessionId ? viewCache.get(sessionId)?.view || null : null;
    let loading = Boolean(sessionId && !view);
    let saving = false;
    let error = "";
    let customizing = false;
    let focusCountInput = false;
    let countDraft = "2";
    let receivedLiveEvent = false;
    let requestToken = 0;

    const bodyDisposers = [];

    const floatingHandle = ctx.ui.mount("floating", container => {
      const doc = container.ownerDocument || document;
      menuEl = doc.createElement("div");
      menuEl.className = "ekdp-cg-popover ekdp-p-col";
      menuEl.setAttribute("role", "dialog");
      menuEl.setAttribute("aria-label", "当前会话缓存保活设置");
      menuEl.tabIndex = -1;
      localDisposers.push(acquireStyles(container), bindTheme(ctx, menuEl));
      container.append(menuEl);

      function reposition() {
        if (!menuEl || !menuEl.isConnected) return;
        positionPopover(menuEl, anchorEl || pillButton);
      }

      function renderMenu() {
        if (menuDisposed || !menuEl) return;
        disposeKitList(bodyDisposers);
        menuEl.replaceChildren();

        const head = createNode(doc, "div", "ekdp-cg-pop-head ekdp-p-row ekdp-p-between");
        const headLeft = createNode(doc, "div", "ekdp-cg-pop-head-left");
        const titleEl = createNode(doc, "span", "ekdp-cg-pop-title", "缓存保活");
        headLeft.append(titleEl);

        if (view) {
          const badge = kit?.createBadge
            ? kit.createBadge({
                label: view.statusLabel || "未启用",
                tone: mapKeepAliveToneToBadgeTone(view.statusTone),
              })
            : (() => {
                const s = createNode(doc, "span", "ekdp-kit-badge", view.statusLabel || "未启用");
                return s;
              })();
          badge.setAttribute("role", "status");
          if (badge.dispose) bodyDisposers.push(badge);
          headLeft.append(badge);
        }

        const closeBtn = doc.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "ekdp-cg-pop-close";
        closeBtn.setAttribute("aria-label", "关闭弹窗");
        closeBtn.textContent = "×";
        const onCloseClick = () => closePopover(true);
        closeBtn.addEventListener("click", onCloseClick);
        bodyDisposers.push(() => closeBtn.removeEventListener("click", onCloseClick));

        head.append(headLeft, closeBtn);
        menuEl.append(head);

        if (!sessionId) {
          const empty = kit?.createEmptyState
            ? kit.createEmptyState({
                title: "当前没有活跃会话",
                description: "请先打开一个会话，再为其单独调整缓存保活策略。",
              })
            : (() => {
                const p = createNode(doc, "p", "ekdp-cg-pop-note", "请先打开一个会话，再为其单独调整缓存保活策略。");
                return p;
              })();
          if (empty.dispose) bodyDisposers.push(empty);
          menuEl.append(empty);
          reposition();
          return;
        }

        if (loading && !view) {
          const loadingNode = kit?.createLoadingState
            ? kit.createLoadingState({ label: "正在读取会话保活状态…" })
            : (() => {
                const p = createNode(doc, "p", "ekdp-cg-pop-note", "正在读取会话保活状态…");
                return p;
              })();
          if (loadingNode.dispose) bodyDisposers.push(loadingNode);
          menuEl.append(loadingNode);
        }

        if (view) {
          const optionsGroup = createNode(doc, "div", "ekdp-cg-pop-options ekdp-p-col");
          optionsGroup.setAttribute("role", "group");
          optionsGroup.setAttribute("aria-label", "会话保活策略");

          const addOption = (labelText, subText, pressed, expanded, onClick) => {
            const btn = doc.createElement("button");
            btn.type = "button";
            btn.className = "ekdp-cg-pop-item ekdp-p-row ekdp-p-between";
            btn.setAttribute("aria-pressed", String(Boolean(pressed)));
            if (expanded !== null) btn.setAttribute("aria-expanded", String(Boolean(expanded)));
            btn.disabled = saving;
            const span = doc.createElement("span");
            span.textContent = labelText;
            btn.append(span);
            if (subText) {
              const small = doc.createElement("small");
              small.textContent = subText;
              btn.append(small);
            }
            btn.addEventListener("click", onClick);
            bodyDisposers.push(() => btn.removeEventListener("click", onClick));
            optionsGroup.append(btn);
          };

          addOption(
            "跟随全局",
            view.globalEnabled ? `${view.globalCount} 次` : "全局已关闭",
            view.mode === "default",
            null,
            () => void applyMode("default"),
          );

          addOption(
            "关闭此会话",
            "",
            view.mode === "off",
            null,
            () => void applyMode("off"),
          );

          addOption(
            "指定次数",
            view.mode === "count" ? `${view.targetCount} 次` : "",
            view.mode === "count",
            customizing,
            () => {
              countDraft = String(view.mode === "count" ? view.targetCount : view.globalCount || 2);
              customizing = !customizing;
              focusCountInput = customizing;
              error = "";
              renderMenu();
            },
          );

          if (customizing) {
            const form = createNode(doc, "form", "ekdp-cg-pop-form ekdp-p-row");
            const inputId = `ekdp-cg-count-${Date.now()}`;
            const lbl = doc.createElement("label");
            lbl.setAttribute("for", inputId);
            lbl.textContent = "保活次数";

            const inputEl = kit?.createInput
              ? kit.createInput({
                  type: "number",
                  value: countDraft,
                  min: 1,
                  max: 20,
                  step: 1,
                  disabled: saving,
                  ariaLabel: "保活次数",
                  onInput: val => {
                    countDraft = val;
                  },
                })
              : (() => {
                  const el = doc.createElement("input");
                  el.type = "number";
                  el.className = "ekdp-kit-input";
                  el.value = countDraft;
                  el.min = "1";
                  el.max = "20";
                  el.disabled = saving;
                  el.addEventListener("input", () => {
                    countDraft = el.value;
                  });
                  return el;
                })();
            inputEl.id = inputId;
            inputEl.setAttribute("inputmode", "numeric");
            if (inputEl.dispose) bodyDisposers.push(inputEl);

            const submitBtn = kit?.createButton
              ? kit.createButton({
                  label: saving ? "保存中…" : "保存",
                  type: "submit",
                  variant: "primary",
                  size: "sm",
                  loading: saving,
                  disabled: saving,
                })
              : (() => {
                  const b = doc.createElement("button");
                  b.type = "submit";
                  b.className = "ekdp-kit-btn ekdp-kit-btn--primary ekdp-kit-btn--sm";
                  b.textContent = saving ? "保存中…" : "保存";
                  b.disabled = saving;
                  return b;
                })();
            if (submitBtn.dispose) bodyDisposers.push(submitBtn);

            const onSubmit = event => {
              event.preventDefault();
              const parsed = parseIntInRange(countDraft, 1, 20);
              if (parsed === null) {
                error = "保活次数须为 1–20 次";
                focusCountInput = true;
                renderMenu();
                return;
              }
              void applyMode("count", parsed);
            };
            form.addEventListener("submit", onSubmit);
            bodyDisposers.push(() => form.removeEventListener("submit", onSubmit));
            form.append(lbl, inputEl, submitBtn);
            optionsGroup.append(form);
            if (focusCountInput) {
              focusCountInput = false;
              queueMicrotask(() => {
                if (!menuDisposed && inputEl.isConnected) {
                  try {
                    inputEl.focus();
                    inputEl.select?.();
                  } catch {
                    // ignore focus errors
                  }
                }
              });
            }
          }

          menuEl.append(optionsGroup);

          const footer = createNode(doc, "div", "ekdp-cg-pop-footer ekdp-p-col");

          if (view.stoppedDetail) {
            const p = createNode(doc, "p", "ekdp-cg-pop-note", view.stoppedDetail);
            footer.append(p);
          }

          if (!view.globalEnabled && view.mode === "count") {
            const p = createNode(doc, "p", "ekdp-cg-pop-note", "开启全局保活后，此会话的指定次数才会生效。");
            footer.append(p);
          }

          if (view.effectiveEnabled) {
            const dl = createNode(doc, "dl", "ekdp-cg-pop-metrics");

            const addMetaRow = (dtText, ddText) => {
              const row = createNode(doc, "div", "ekdp-cg-pop-meta-row ekdp-p-between");
              const dt = doc.createElement("dt");
              dt.textContent = dtText;
              const dd = doc.createElement("dd");
              dd.textContent = ddText;
              row.append(dt, dd);
              dl.append(row);
            };

            addMetaRow("次数", `${view.usedCount ?? 0} / ${view.effectiveLimit ?? 0}`);
            if (view.policy && view.policy.intervalMinutes > 0) {
              const sourceLabel = view.policy.source === "observed" ? "模型实测" : "样本不足，默认值";
              addMetaRow("间隔", `${view.policy.intervalMinutes} 分钟 · ${sourceLabel}`);
            }
            addMetaRow(
              "每次估算",
              view.estimatedTokens > 0 ? `${tokenLabel(view.estimatedTokens)} Token` : "暂无用量记录",
            );
            addMetaRow(
              "本轮记账 / 预算",
              `${tokenLabel(view.spentTokens)} / ${tokenLabel(view.budgetTokens)}`,
            );
            footer.append(dl);
          }

          if (view.lastResult) {
            const last = createNode(doc, "p", "ekdp-cg-pop-note");
            const strong = doc.createElement("strong");
            strong.textContent = `上次${view.lastResultLabel || view.lastResult}`;
            last.append(strong);
            if (view.lastNote) last.append(` · ${view.lastNote}`);
            footer.append(last);
          }

          if (footer.childElementCount > 0) {
            menuEl.append(footer);
          }
        }

        if (error) {
          const errEl = createNode(doc, "p", "ekdp-cg-pop-error");
          errEl.setAttribute("role", "alert");
          errEl.textContent = error;
          menuEl.append(errEl);
        }

        reposition();
      }

      async function loadForSession(nextId) {
        sessionId = nextId;
        if (popoverState) popoverState.sessionId = nextId;
        receivedLiveEvent = false;
        customizing = false;
        error = "";
        view = sessionId ? viewCache.get(sessionId)?.view || null : null;
        loading = Boolean(sessionId && !view);
        renderMenu();

        if (!sessionId) return;
        const token = ++requestToken;
        try {
          const fetched = await ctx.core.request("keepalive.session.get", { id: sessionId });
          if (menuDisposed || token !== requestToken || receivedLiveEvent) return;
          if (fetched && typeof fetched === "object") {
            view = fetched;
            viewCache.set(sessionId, { view: fetched, fetchedAt: Date.now() });
            updatePillDOM();
          }
        } catch (cause) {
          if (menuDisposed || token !== requestToken || receivedLiveEvent) return;
          error = errorText(cause);
        } finally {
          if (!menuDisposed && token === requestToken) {
            loading = false;
            renderMenu();
          }
        }
      }

      async function applyMode(mode, targetCount) {
        if (menuDisposed || saving || !sessionId) return;
        saving = true;
        error = "";
        renderMenu();
        try {
          const payload = targetCount === undefined
            ? { id: sessionId, mode }
            : { id: sessionId, mode, targetCount };
          const nextView = await ctx.core.request("keepalive.session.set", payload);
          if (menuDisposed) return;
          if (nextView && typeof nextView === "object") {
            viewCache.set(sessionId, { view: nextView, fetchedAt: Date.now() });
          }
          updatePillDOM();
          closePopover(true);
        } catch (cause) {
          if (menuDisposed) return;
          error = errorText(cause);
          saving = false;
          renderMenu();
        }
      }

      const onKeyDown = event => {
        if (event.key === "Escape") {
          event.preventDefault();
          closePopover(true);
        }
      };

      const onOutsidePointerDown = event => {
        const path = typeof event.composedPath === "function" ? event.composedPath() : [];
        const target = event?.target;
        const activeAnchor = anchorEl || pillButton;
        if (menuEl && (path.includes(menuEl) || (target && typeof menuEl.contains === "function" && menuEl.contains(target)))) return;
        if (activeAnchor && (path.includes(activeAnchor) || (target && typeof activeAnchor.contains === "function" && activeAnchor.contains(target)))) return;
        closePopover(false);
      };

      const onResize = () => reposition();

      let resizeObserver = null;
      if (typeof ResizeObserver === "function") {
        resizeObserver = new ResizeObserver(() => reposition());
        resizeObserver.observe(menuEl);
      }

      doc.addEventListener("pointerdown", onOutsidePointerDown, true);
      globalThis.addEventListener?.("keydown", onKeyDown);
      globalThis.addEventListener?.("resize", onResize);

      const keepAliveSub = safeSubscribe(ctx, "keepalive", event => {
        if (menuDisposed || event?.type !== "keepalive.session" || event.sessionId !== sessionId) return;
        receivedLiveEvent = true;
        view = event.view;
        loading = false;
        renderMenu();
      });

      const automationSub = safeSubscribe(ctx, "automation", event => {
        if (menuDisposed || !sessionId || !event || typeof event !== "object") return;
        if ("idleKeepAlive" in event || "keepAlive" in event) {
          void loadForSession(sessionId);
        }
      });

      localDisposers.push(() => {
        menuDisposed = true;
        disposeKitList(bodyDisposers);
        keepAliveSub.dispose();
        automationSub.dispose();
        resizeObserver?.disconnect();
        doc.removeEventListener("pointerdown", onOutsidePointerDown, true);
        globalThis.removeEventListener?.("keydown", onKeyDown);
        globalThis.removeEventListener?.("resize", onResize);
        menuEl?.remove();
      });

      popoverState = {
        sessionId,
        switchSession: nextId => {
          void loadForSession(nextId);
        },
        dispose: () => {
          disposeKitList(localDisposers);
          floatingHandle.dispose();
        },
      };

      updatePillDOM();
      void loadForSession(sessionId);
      try {
        menuEl.focus();
      } catch {
        // ignore focus errors
      }

      return () => {
        disposeKitList(localDisposers);
      };
    });

    if (!popoverState) {
      floatingHandle.dispose();
    }
  }

  function syncActiveSession(force = false) {
    if (disposed) return;
    const nextId = getActiveSessionId();
    const changed = nextId !== currentSessionId;
    if (changed) {
      currentSessionId = nextId;
      if (popoverState) {
        popoverState.switchSession(nextId);
      }
    }
    if (nextId && pillButton && pillButton.ownerDocument?.visibilityState !== "hidden" && (changed || force || !viewCache.has(nextId))) {
      void fetchSessionKeepAlive(nextId, force);
    } else {
      updatePillDOM();
    }
  }

  // 1. Mount settings dashboard into the "cache" settings slot.
  if (typeof ctx.ui?.mountSettingsSlot === "function") {
    const settingsHandle = ctx.ui.mountSettingsSlot("cache", element => createDashboard(ctx, element));
    pluginDisposers.push(settingsHandle);
  }

  // 2. Mount current-session keepalive pill into the composer toolbar.
  if (typeof ctx.ui?.mount === "function") {
    const toolbarHandle = ctx.ui.mount("composer-toolbar", element => {
      const doc = element.ownerDocument || document;
      const releaseStyles = acquireStyles(element);
      const btn = doc.createElement("button");
      const stopTheme = bindTheme(ctx, btn);
      btn.type = "button";
      btn.className = "ekdp-cg-pill is-muted";
      btn.setAttribute("aria-haspopup", "dialog");
      btn.setAttribute("aria-expanded", "false");
      const svgNamespace = "http://www.w3.org/2000/svg";
      const icon = doc.createElementNS(svgNamespace, "svg");
      for (const [name, value] of Object.entries({
        width: 13, height: 13, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
        "stroke-width": 1.8, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true",
      })) icon.setAttribute(name, String(value));
      const clock = doc.createElementNS(svgNamespace, "path");
      clock.setAttribute("d", "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9-5v5l3 2");
      icon.append(clock);
      const dot = createNode(doc, "span", "ekdp-cg-pill-dot");
      dot.setAttribute("aria-hidden", "true");
      const label = createNode(doc, "span", "ekdp-cg-pill-text", "缓存保活");
      btn.append(icon, dot, label);

      const onClick = event => {
        event.preventDefault();
        event.stopPropagation();
        openPopover(getActiveSessionId(), btn);
      };
      btn.addEventListener("click", onClick);
      element.append(btn);
      pillButton = btn;
      const onVisibilityChange = () => {
        if (doc.visibilityState !== "hidden") syncActiveSession(true);
      };
      doc.addEventListener?.("visibilitychange", onVisibilityChange);
      syncActiveSession(false);

      return () => {
        btn.removeEventListener("click", onClick);
        doc.removeEventListener?.("visibilitychange", onVisibilityChange);
        stopTheme();
        releaseStyles();
        if (pillButton === btn) pillButton = null;
        btn.remove();
      };
    });
    pluginDisposers.push(toolbarHandle);
  }

  // 3. Register command for opening the current-session keepalive floating menu.
  if (ctx.commands?.register) {
    try {
      await ctx.commands.register(COMMAND_SESSION_MENU, {
        title: "当前会话缓存保活设置",
        run: args => {
          const explicit = typeof args === "string"
            ? args.trim()
            : (args && typeof args === "object" && typeof args.sessionId === "string" ? args.sessionId.trim() : "");
          openPopover(explicit || getActiveSessionId(), pillButton);
          return { opened: Boolean(popoverState), sessionId: popoverState?.sessionId || "" };
        },
      });
    } catch (cause) {
      ctx.log?.("warn", `注册命令 ${COMMAND_SESSION_MENU} 失败：${errorText(cause)}`);
    }
  }

  // 4. Keep pill & cache synced with live events and active-session changes.
  pluginDisposers.push(
    safeSubscribe(ctx, "keepalive", event => {
      if (disposed || event?.type !== "keepalive.session" || !event.sessionId || !event.view) return;
      viewCache.set(event.sessionId, { view: event.view, fetchedAt: Date.now() });
      if (event.sessionId === currentSessionId) {
        updatePillDOM();
      }
    }),
  );

  pluginDisposers.push(
    safeSubscribe(ctx, "automation", event => {
      if (disposed || !event || typeof event !== "object") return;
      if ("idleKeepAlive" in event || "keepAlive" in event) {
        const sid = getActiveSessionId();
        if (sid && pillButton && pillButton.ownerDocument?.visibilityState !== "hidden") void fetchSessionKeepAlive(sid, true);
      }
    }),
  );

  const onActiveSession = () => syncActiveSession(false);
  globalThis.addEventListener?.("ekd:active-session", onActiveSession);
  pluginDisposers.push(() => {
    globalThis.removeEventListener?.("ekd:active-session", onActiveSession);
  });

  ctx.onDispose?.(() => {
    if (disposed) return;
    disposed = true;
    closePopover(false);
    disposeKitList(pluginDisposers);
    viewCache.clear();
    inFlightGets.clear();
  });

  return { status: "active" };
}

export function renderSettings(ctx, element) {
  const cleanup = createDashboard(ctx, element);
  ctx.onDispose?.(cleanup);
  return cleanup;
}

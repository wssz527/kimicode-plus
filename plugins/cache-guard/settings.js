const STYLE_ATTR = "data-ekdp-cg-style";
const STYLE_VALUE = "settings";
const CACHE_NOT_REPORTED = "NOT_REPORTED";
const HISTORY_RANGES = ["24h", "7d", "30d"];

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

const STYLES = `
.ekdp-cg-root {
  --cg-bg: var(--ekdp-bg, var(--color-bg, #ffffff));
  --cg-bg-2: var(--ekdp-bg-secondary, var(--color-bg-secondary, #f5f5f5));
  --cg-surface: var(--ekdp-surface, var(--color-surface, #ffffff));
  --cg-elevated: var(--ekdp-surface-elevated, var(--color-surface-elevated, #ffffff));
  --cg-text: var(--ekdp-text, var(--color-text, rgba(0, 0, 0, 0.9)));
  --cg-text-2: var(--ekdp-text-secondary, var(--color-text-secondary, #5f5f5f));
  --cg-muted: var(--ekdp-text-muted, var(--color-text-muted, #767676));
  --cg-line: var(--ekdp-line, var(--color-line, rgba(0, 0, 0, 0.1)));
  --cg-border: var(--ekdp-border, var(--color-border, rgba(0, 0, 0, 0.14)));
  --cg-hover: var(--ekdp-hover, var(--color-hover, rgba(0, 0, 0, 0.05)));
  --cg-active: var(--ekdp-active, var(--color-active, rgba(0, 0, 0, 0.09)));
  --cg-accent: var(--ekdp-accent, var(--color-accent, #1783ff));
  --cg-success: var(--ekdp-success, var(--color-success, #27865a));
  --cg-warning: var(--ekdp-warning, var(--color-warning, #b4761f));
  --cg-danger: var(--ekdp-danger, var(--color-danger, #c64b52));
  --cg-radius-sm: var(--ekdp-radius-sm, 6px);
  --cg-radius-md: var(--ekdp-radius-md, 10px);
  --cg-radius-lg: var(--ekdp-radius-lg, 14px);
  --cg-font-ui: var(--ekdp-font-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, "PingFang SC", sans-serif);
  --cg-font-mono: var(--ekdp-font-mono, ui-monospace, "SF Mono", Menlo, Consolas, monospace);

  container-type: inline-size;
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
  color: var(--cg-text);
  font-family: var(--cg-font-ui);
  font-size: 13px;
  line-height: 1.5;
  box-sizing: border-box;
}

.ekdp-cg-root[data-ekdp-scheme="dark"],
html[data-color-scheme="dark"] .ekdp-cg-root,
.ekd-root[data-color-scheme="dark"] .ekdp-cg-root {
  --cg-bg: var(--ekdp-bg, var(--color-bg, #121212));
  --cg-bg-2: var(--ekdp-bg-secondary, var(--color-bg-secondary, #1a1a1a));
  --cg-surface: var(--ekdp-surface, var(--color-surface, #1b1b1b));
  --cg-elevated: var(--ekdp-surface-elevated, var(--color-surface-elevated, #242424));
  --cg-text: var(--ekdp-text, var(--color-text, rgba(255, 255, 255, 0.88)));
  --cg-text-2: var(--ekdp-text-secondary, var(--color-text-secondary, #b4b4b4));
  --cg-muted: var(--ekdp-text-muted, var(--color-text-muted, #8f8f8f));
  --cg-line: var(--ekdp-line, var(--color-line, rgba(255, 255, 255, 0.12)));
  --cg-border: var(--ekdp-border, var(--color-border, rgba(255, 255, 255, 0.16)));
  --cg-hover: var(--ekdp-hover, var(--color-hover, rgba(255, 255, 255, 0.06)));
  --cg-active: var(--ekdp-active, var(--color-active, rgba(255, 255, 255, 0.11)));
  --cg-accent: var(--ekdp-accent, var(--color-accent, #1a88ff));
  --cg-success: var(--ekdp-success, var(--color-success, #67ca8c));
  --cg-warning: var(--ekdp-warning, var(--color-warning, #e3b654));
  --cg-danger: var(--ekdp-danger, var(--color-danger, #ff8a8c));
}

.ekdp-cg-root *,
.ekdp-cg-root *::before,
.ekdp-cg-root *::after {
  box-sizing: border-box;
}

.ekdp-cg-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.ekdp-cg-header-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.ekdp-cg-title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--cg-text);
  letter-spacing: -0.01em;
}

.ekdp-cg-subtitle {
  margin: 0;
  font-size: 12px;
  color: var(--cg-muted);
}

.ekdp-cg-header-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex: none;
}

.ekdp-cg-banner-stack {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ekdp-cg-banner {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border-radius: var(--cg-radius-md);
  border: 1px solid var(--cg-line);
  background: var(--cg-bg-2);
  font-size: 12px;
  line-height: 1.5;
}

.ekdp-cg-banner--error {
  border-color: color-mix(in srgb, var(--cg-danger) 40%, transparent);
  background: color-mix(in srgb, var(--cg-danger) 10%, transparent);
  color: var(--cg-danger);
}

.ekdp-cg-banner--warning {
  border-color: color-mix(in srgb, var(--cg-warning) 40%, transparent);
  background: color-mix(in srgb, var(--cg-warning) 10%, transparent);
  color: var(--cg-text);
}

.ekdp-cg-banner-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.ekdp-cg-banner-copy strong {
  font-weight: 600;
}

.ekdp-cg-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.ekdp-cg-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 0 2px;
}

.ekdp-cg-section-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.ekdp-cg-section-title {
  margin: 0;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--cg-text-2);
}

.ekdp-cg-section-hint {
  margin: 0;
  font-size: 11.5px;
  color: var(--cg-muted);
}

.ekdp-cg-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
  border-radius: var(--cg-radius-lg);
  border: 1px solid var(--cg-line);
  background: var(--cg-surface);
}

.ekdp-cg-kpis {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  border-bottom: 1px solid var(--cg-line);
}

.ekdp-cg-kpis:last-child {
  border-bottom: 0;
}

.ekdp-cg-kpi {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  padding: 13px 14px;
  border-left: 1px solid var(--cg-line);
}

.ekdp-cg-kpi:first-child {
  border-left: 0;
}

.ekdp-cg-kpi-label {
  font-size: 11.5px;
  color: var(--cg-muted);
}

.ekdp-cg-kpi-value {
  font-size: 20px;
  font-weight: 600;
  line-height: 1.2;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
  color: var(--cg-text);
  display: flex;
  align-items: center;
  gap: 6px;
}

.ekdp-cg-kpi-note {
  font-size: 11.5px;
  color: var(--cg-muted);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}

.ekdp-cg-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 50px;
  padding: 11px 14px;
  border-top: 1px solid var(--cg-line);
}

.ekdp-cg-row:first-child {
  border-top: 0;
}

.ekdp-cg-row.is-stacked {
  flex-direction: column;
  align-items: stretch;
  gap: 10px;
}

.ekdp-cg-row.is-sub {
  background: color-mix(in srgb, var(--cg-bg-2) 52%, transparent);
}

.ekdp-cg-row-label {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1 1 auto;
}

.ekdp-cg-row-label strong {
  font-size: 13px;
  font-weight: 500;
  color: var(--cg-text);
}

.ekdp-cg-row-label small {
  font-size: 11.5px;
  color: var(--cg-muted);
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.ekdp-cg-num-wrap {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
  flex: none;
}

.ekdp-cg-num-group {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.ekdp-cg-num-group .ekdp-kit-input {
  width: 78px;
  height: 30px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.ekdp-cg-num-group .ekdp-kit-input.is-invalid {
  border-color: var(--cg-danger);
}

.ekdp-cg-unit {
  font-size: 12px;
  color: var(--cg-muted);
}

.ekdp-cg-field-issue {
  font-size: 11px;
  color: var(--cg-danger);
  max-width: 240px;
  text-align: right;
}

.ekdp-cg-note {
  margin: 0;
  padding: 10px 14px;
  border-top: 1px solid var(--cg-line);
  font-size: 11.5px;
  color: var(--cg-muted);
  line-height: 1.5;
}

.ekdp-cg-note:first-child {
  border-top: 0;
}

.ekdp-cg-models {
  display: flex;
  flex-direction: column;
  padding: 6px 14px 10px;
  border-top: 1px solid var(--cg-line);
  gap: 6px;
}

.ekdp-cg-model-row {
  display: grid;
  grid-template-columns: minmax(0, 1.3fr) minmax(60px, 0.8fr) auto auto;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.ekdp-cg-model-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--cg-text-2);
  font-family: var(--cg-font-mono);
  font-size: 11.5px;
}

.ekdp-cg-meter {
  height: 6px;
  border-radius: 999px;
  background: var(--cg-hover);
  overflow: hidden;
}

.ekdp-cg-meter-fill {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: var(--cg-accent);
}

.ekdp-cg-model-rate {
  color: var(--cg-text);
  font-weight: 500;
  min-width: 52px;
  text-align: right;
}

.ekdp-cg-model-speed {
  color: var(--cg-muted);
  min-width: 72px;
  text-align: right;
}

.ekdp-cg-segmented {
  display: inline-flex;
  align-items: center;
  padding: 2px;
  border: 1px solid var(--cg-line);
  border-radius: 8px;
  background: var(--cg-bg-2);
  gap: 2px;
}

.ekdp-cg-seg-btn {
  min-width: 44px;
  height: 24px;
  padding: 0 9px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--cg-muted);
  font-family: var(--cg-font-ui);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
}

.ekdp-cg-seg-btn:hover {
  color: var(--cg-text);
}

.ekdp-cg-seg-btn.is-on {
  background: var(--cg-surface);
  color: var(--cg-text);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
}

.ekdp-cg-seg-btn:focus-visible {
  outline: 2px solid var(--cg-accent);
  outline-offset: 1px;
}

.ekdp-cg-spark-wrap {
  padding: 4px 14px 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ekdp-cg-spark {
  display: flex;
  align-items: flex-end;
  gap: 3px;
  height: 80px;
  padding: 6px 0 4px;
  border-bottom: 1px solid var(--cg-line);
}

.ekdp-cg-spark-col {
  flex: 1 1 0;
  min-width: 3px;
  max-width: 22px;
  height: 100%;
  display: flex;
  align-items: flex-end;
}

.ekdp-cg-spark-bar {
  width: 100%;
  min-height: 2px;
  border-radius: 3px 3px 0 0;
  background: color-mix(in srgb, var(--cg-accent) 26%, var(--cg-line));
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  overflow: hidden;
  transition: opacity 120ms ease;
}

.ekdp-cg-spark-bar.is-empty {
  background: var(--cg-line);
  opacity: 0.4;
}

.ekdp-cg-spark-hit {
  width: 100%;
  background: var(--cg-accent);
  border-radius: 2px 2px 0 0;
}

.ekdp-cg-spark-bar:hover {
  opacity: 0.92;
}

.ekdp-cg-spark-legend {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 16px;
  font-size: 11.5px;
  color: var(--cg-muted);
}

.ekdp-cg-legend-items {
  display: inline-flex;
  align-items: center;
  gap: 12px;
}

.ekdp-cg-legend-dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 2px;
  margin-right: 4px;
  vertical-align: middle;
}

.ekdp-cg-legend-dot.is-hit {
  background: var(--cg-accent);
}

.ekdp-cg-legend-dot.is-other {
  background: color-mix(in srgb, var(--cg-accent) 26%, var(--cg-line));
}

.ekdp-cg-totals {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 16px;
  font-size: 12px;
  color: var(--cg-muted);
  font-variant-numeric: tabular-nums;
}

.ekdp-cg-totals strong {
  color: var(--cg-text);
  font-weight: 600;
}

.ekdp-cg-retention-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.ekdp-cg-retention-select {
  min-width: 170px;
  max-width: 260px;
}

.ekdp-cg-retention-select .ekdp-kit-select {
  height: 28px;
  font-size: 12px;
}

.ekdp-cg-retention-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.ekdp-cg-retention-row {
  display: grid;
  grid-template-columns: 88px minmax(0, 1fr) 116px;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.ekdp-cg-retention-label {
  color: var(--cg-text-2);
}

.ekdp-cg-retention-val {
  color: var(--cg-muted);
  font-size: 11.5px;
  text-align: right;
}

.ekdp-cg-table {
  display: flex;
  flex-direction: column;
}

.ekdp-cg-table-head,
.ekdp-cg-table-row {
  display: grid;
  grid-template-columns: minmax(0, 1.8fr) 74px 86px auto auto;
  align-items: center;
  gap: 10px;
  padding: 9px 14px;
}

.ekdp-cg-table-head {
  font-size: 11.5px;
  color: var(--cg-muted);
  background: color-mix(in srgb, var(--cg-bg-2) 65%, transparent);
  border-bottom: 1px solid var(--cg-line);
}

.ekdp-cg-table-row {
  border-top: 1px solid var(--cg-line);
  font-size: 12px;
}

.ekdp-cg-table-head + .ekdp-cg-table-row {
  border-top: 0;
}

.ekdp-cg-cell-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.ekdp-cg-cell-main strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--cg-text);
}

.ekdp-cg-cell-main small {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  color: var(--cg-muted);
  font-family: var(--cg-font-mono);
}

.ekdp-cg-cell-num {
  font-variant-numeric: tabular-nums;
  color: var(--cg-text);
}

.ekdp-cg-cell-idle {
  font-variant-numeric: tabular-nums;
  color: var(--cg-muted);
}

.ekdp-cg-recovery-entry {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 14px;
  border-top: 1px solid var(--cg-line);
}

.ekdp-cg-recovery-entry:first-child {
  border-top: 0;
}

.ekdp-cg-recovery-main {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  flex: 1 1 auto;
}

.ekdp-cg-recovery-title-line {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.ekdp-cg-recovery-title-line strong {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--cg-text);
}

.ekdp-cg-recovery-meta {
  font-size: 11.5px;
  color: var(--cg-muted);
  overflow-wrap: anywhere;
}

.ekdp-cg-recovery-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex: none;
}

.ekdp-cg-receipts {
  display: flex;
  flex-direction: column;
}

.ekdp-cg-receipt {
  display: grid;
  grid-template-columns: auto 62px minmax(88px, 148px) minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  padding: 9px 14px;
  border-top: 1px solid var(--cg-line);
  font-size: 12px;
}

.ekdp-cg-receipt:first-child {
  border-top: 0;
}

.ekdp-cg-receipt-kind {
  color: var(--cg-muted);
  font-size: 11.5px;
}

.ekdp-cg-receipt-session {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--cg-text-2);
}

.ekdp-cg-receipt-note {
  color: var(--cg-muted);
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.ekdp-cg-receipt-time {
  color: var(--cg-muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.ekdp-cg-status-toast {
  margin: 0;
  padding: 8px 12px;
  border-radius: var(--cg-radius-md);
  background: var(--cg-hover);
  color: var(--cg-text-2);
  font-size: 12px;
}

.ekdp-cg-empty-box {
  padding: 12px 14px;
  font-size: 12px;
  color: var(--cg-muted);
}

@container (max-width: 560px) {
  .ekdp-cg-kpis {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .ekdp-cg-kpi:nth-child(3) {
    border-left: 0;
  }

  .ekdp-cg-kpi:nth-child(n + 3) {
    border-top: 1px solid var(--cg-line);
  }

  .ekdp-cg-table-head {
    display: none;
  }

  .ekdp-cg-table-row {
    grid-template-columns: minmax(0, 1fr) auto;
    row-gap: 4px;
  }

  .ekdp-cg-receipt {
    grid-template-columns: auto minmax(0, 1fr);
  }

  .ekdp-cg-receipt-note,
  .ekdp-cg-receipt-time {
    grid-column: 1 / -1;
  }

  .ekdp-cg-model-row {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .ekdp-cg-model-row .ekdp-cg-meter {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ekdp-cg-spark-bar {
    transition: none;
  }
}
`;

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

function applyThemeToElement(element, ctx) {
  if (!element) return;
  try {
    const theme = ctx.ui?.theme?.();
    if (!theme) return;
    if (theme.scheme === "light" || theme.scheme === "dark") {
      element.setAttribute("data-ekdp-scheme", theme.scheme);
    }
    if (theme.tokens && typeof theme.tokens === "object") {
      for (const [token, value] of Object.entries(theme.tokens)) {
        if (typeof token === "string" && token.startsWith("--") && typeof value === "string" && value) {
          element.style.setProperty(token, value);
        }
      }
    }
  } catch {
    // ignore theme read errors
  }
}

function injectStyles(doc) {
  const targetDoc = doc || (typeof document !== "undefined" ? document : null);
  if (!targetDoc || !targetDoc.head) return () => {};
  const existing = targetDoc.head.querySelector(`style[${STYLE_ATTR}="${STYLE_VALUE}"]`);
  if (existing) existing.remove();
  const style = targetDoc.createElement("style");
  style.setAttribute(STYLE_ATTR, STYLE_VALUE);
  style.textContent = STYLES;
  targetDoc.head.append(style);
  return () => {
    style.remove();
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

function disposeList(list) {
  for (const item of list.splice(0, list.length)) {
    try {
      if (typeof item === "function") item();
      else item?.dispose?.();
    } catch {
      // ignore cleanup failures
    }
  }
}

export function renderSettings(ctx, element) {
  const doc = element.ownerDocument || document;
  const kit = ctx.ui?.kit;
  let disposed = false;
  let loadSeq = 0;
  let historySeq = 0;
  let cacheDebounceTimer = null;

  const state = {
    loading: true,
    refreshing: false,
    error: "",
    notice: "",
    keepAliveAlert: "",
    summary: null,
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

  const permanentDisposers = [injectStyles(doc)];
  const sectionDisposers = {
    header: [],
    banners: [],
    overview: [],
    history: [],
    policy: [],
    recovery: [],
    retention: [],
    sessions: [],
    receipts: [],
  };

  const root = doc.createElement("div");
  root.className = "ekdp-cg-root";
  applyThemeToElement(root, ctx);
  element.replaceChildren(root);

  const headerSlot = doc.createElement("div");
  const bannersSlot = doc.createElement("div");
  const overviewSlot = doc.createElement("div");
  const historySlot = doc.createElement("div");
  const policySlot = doc.createElement("div");
  const recoverySlot = doc.createElement("div");
  const retentionSlot = doc.createElement("div");
  const sessionsSlot = doc.createElement("div");
  const receiptsSlot = doc.createElement("div");
  const toastEl = doc.createElement("p");
  toastEl.className = "ekdp-cg-status-toast";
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
    if (kit?.createBadge) return kit.createBadge({ label, tone });
    const span = doc.createElement("span");
    span.className = `ekdp-kit-badge ekdp-kit-badge--${tone}`;
    span.textContent = label;
    return span;
  }

  function makeButton(options) {
    if (kit?.createButton) return kit.createButton(options);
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
    if (kit?.createEmptyState) return kit.createEmptyState({ title, description });
    const box = doc.createElement("div");
    box.className = "ekdp-cg-empty-box";
    box.textContent = description ? `${title}：${description}` : title;
    return box;
  }

  function makeSwitch(checked, disabled, ariaLabel, onChange, disposers) {
    if (kit?.createSwitch) {
      const sw = kit.createSwitch({ checked, disabled, ariaLabel, onChange });
      if (sw.dispose) disposers.push(sw);
      return sw;
    }
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.setAttribute("role", "switch");
    btn.setAttribute("aria-label", ariaLabel);
    btn.setAttribute("aria-checked", String(Boolean(checked)));
    btn.textContent = checked ? "已开启" : "已关闭";
    btn.disabled = Boolean(disabled);
    const onClick = () => onChange(!checked);
    btn.addEventListener("click", onClick);
    disposers.push(() => btn.removeEventListener("click", onClick));
    return btn;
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

  function createNumberControl({ label, value, min, max, unit, disabled, onCommit, disposers }) {
    const wrap = doc.createElement("div");
    wrap.className = "ekdp-cg-num-wrap";

    const group = doc.createElement("div");
    group.className = "ekdp-cg-num-group";

    const issueEl = doc.createElement("span");
    issueEl.className = "ekdp-cg-field-issue";
    issueEl.setAttribute("role", "status");
    issueEl.hidden = true;

    let focused = false;
    let draft = String(value);

    function validateDraft(text) {
      const parsed = parseIntInRange(text, min, max);
      if (parsed === null) {
        issueEl.textContent = text.trim() === ""
          ? `不能为空，须为 ${min}–${max} 的整数`
          : `须为 ${min}–${max} 之间的整数`;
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
          const onInput = () => {
            draft = el.value;
            validateDraft(draft);
          };
          el.addEventListener("input", onInput);
          disposers.push(() => el.removeEventListener("input", onInput));
          return el;
        })();

    inputEl.setAttribute("inputmode", "numeric");
    if (inputEl.dispose) disposers.push(inputEl);

    const onFocus = () => {
      if (focused) return;
      focused = true;
      state.editingCount += 1;
    };

    const onBlur = () => {
      if (focused) {
        focused = false;
        state.editingCount = Math.max(0, state.editingCount - 1);
      }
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

    const unitEl = doc.createElement("span");
    unitEl.className = "ekdp-cg-unit";
    unitEl.textContent = unit;

    group.append(inputEl, unitEl);
    wrap.append(group, issueEl);
    return wrap;
  }

  function renderHeader() {
    disposeList(sectionDisposers.header);
    headerSlot.replaceChildren();

    const head = doc.createElement("div");
    head.className = "ekdp-cg-header";

    const copy = doc.createElement("div");
    copy.className = "ekdp-cg-header-copy";
    const title = doc.createElement("h2");
    title.className = "ekdp-cg-title";
    title.textContent = "缓存保活与续跑";
    const sub = doc.createElement("p");
    sub.className = "ekdp-cg-subtitle";
    sub.textContent = "监控本机缓存命中与节省趋势，管理全局空闲缓存保活及 429 自动续跑；手动压缩请使用原生 /compact。";
    copy.append(title, sub);

    const actions = doc.createElement("div");
    actions.className = "ekdp-cg-header-actions";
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
    disposeList(sectionDisposers.banners);
    bannersSlot.replaceChildren();

    const stack = doc.createElement("div");
    stack.className = "ekdp-cg-banner-stack";

    if (state.error) {
      const box = doc.createElement("div");
      box.className = "ekdp-cg-banner ekdp-cg-banner--error";
      box.setAttribute("role", "alert");
      const copy = doc.createElement("div");
      copy.className = "ekdp-cg-banner-copy";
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
      const alertBox = doc.createElement("div");
      alertBox.className = "ekdp-cg-banner ekdp-cg-banner--warning";
      alertBox.setAttribute("role", "status");
      const copy = doc.createElement("div");
      copy.className = "ekdp-cg-banner-copy";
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

  function renderOverviewSection() {
    disposeList(sectionDisposers.overview);
    overviewSlot.replaceChildren();

    const section = doc.createElement("section");
    section.className = "ekdp-cg-section";

    const head = doc.createElement("div");
    head.className = "ekdp-cg-section-head";
    const meta = doc.createElement("div");
    meta.className = "ekdp-cg-section-meta";
    const title = doc.createElement("h3");
    title.className = "ekdp-cg-section-title";
    title.textContent = "缓存效率总览";
    const hint = doc.createElement("p");
    hint.className = "ekdp-cg-section-hint";
    hint.textContent = "数据来自本机会话记录，只读展示，不改动官方会话文件。";
    meta.append(title, hint);
    head.append(meta);
    section.append(head);

    const card = doc.createElement("div");
    card.className = "ekdp-cg-card";

    if (state.loading && !state.summary) {
      const loadingNode = kit?.createLoadingState
        ? kit.createLoadingState({ label: "正在读取缓存效率与策略数据…" })
        : (() => {
            const p = doc.createElement("p");
            p.className = "ekdp-cg-note";
            p.textContent = "正在读取缓存效率与策略数据…";
            return p;
          })();
      if (loadingNode.dispose) sectionDisposers.overview.push(loadingNode);
      card.append(loadingNode);
      section.append(card);
      overviewSlot.append(section);
      return;
    }

    const summary = state.summary;
    const kpis = doc.createElement("div");
    kpis.className = "ekdp-cg-kpis";

    const addKpi = (label, valueNodeOrText, noteText) => {
      const kpi = doc.createElement("div");
      kpi.className = "ekdp-cg-kpi";
      const lbl = doc.createElement("span");
      lbl.className = "ekdp-cg-kpi-label";
      lbl.textContent = label;
      const val = doc.createElement("strong");
      val.className = "ekdp-cg-kpi-value";
      if (typeof valueNodeOrText === "string") val.textContent = valueNodeOrText;
      else val.append(valueNodeOrText);
      const note = doc.createElement("small");
      note.className = "ekdp-cg-kpi-note";
      note.textContent = noteText;
      kpi.append(lbl, val, note);
      kpis.append(kpi);
    };

    const todayTotals = summary?.today;
    const hourTotals = summary?.hour;

    const todayNote = todayTotals?.reported === CACHE_NOT_REPORTED
      ? "供应商未上报缓存字段"
      : `读取 ${tokenLabel(todayTotals?.inputCacheRead ?? 0)} · 新建 ${tokenLabel(todayTotals?.inputCacheCreation ?? 0)} · 未命中 ${tokenLabel(todayTotals?.inputOther ?? 0)}`;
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
      const note = doc.createElement("p");
      note.className = "ekdp-cg-note";
      note.textContent = summary.reportingNote;
      card.append(note);
    }

    const models = Array.isArray(summary?.models) ? summary.models.slice(0, 6) : [];
    if (models.length > 0) {
      const list = doc.createElement("div");
      list.className = "ekdp-cg-models";
      for (const model of models) {
        const row = doc.createElement("div");
        row.className = "ekdp-cg-model-row";

        const name = doc.createElement("span");
        name.className = "ekdp-cg-model-name";
        name.title = model.model || "";
        name.textContent = !model.model || model.model === "UNKNOWN" ? "未关联模型" : model.model;

        const meter = doc.createElement("span");
        meter.className = "ekdp-cg-meter";
        meter.setAttribute("aria-hidden", "true");
        const fill = doc.createElement("span");
        fill.className = "ekdp-cg-meter-fill";
        const pct = model.reported === CACHE_NOT_REPORTED || model.hitRate === null || model.hitRate === undefined
          ? 0
          : Math.max(2, Math.min(100, Number(model.hitRate) * 100));
        fill.style.width = `${pct}%`;
        meter.append(fill);

        const rate = doc.createElement("span");
        rate.className = "ekdp-cg-model-rate";
        rate.textContent = hitRateLabel(model);

        const spd = doc.createElement("span");
        spd.className = "ekdp-cg-model-speed";
        spd.textContent = speedLabel(model.speed);

        row.append(name, meter, rate, spd);
        list.append(row);
      }
      card.append(list);
    }

    section.append(card);
    overviewSlot.append(section);
  }

  function renderHistorySection() {
    disposeList(sectionDisposers.history);
    historySlot.replaceChildren();

    const section = doc.createElement("section");
    section.className = "ekdp-cg-section";

    const head = doc.createElement("div");
    head.className = "ekdp-cg-section-head";
    const meta = doc.createElement("div");
    meta.className = "ekdp-cg-section-meta";
    const title = doc.createElement("h3");
    title.className = "ekdp-cg-section-title";
    title.textContent = "缓存节省与用量趋势";
    const hint = doc.createElement("p");
    hint.className = "ekdp-cg-section-hint";
    hint.textContent = "按小时或天聚合输入 Token 构成，高亮段表示缓存命中读取。";
    meta.append(title, hint);

    const segmented = doc.createElement("div");
    segmented.className = "ekdp-cg-segmented";
    segmented.setAttribute("role", "group");
    segmented.setAttribute("aria-label", "统计时间区间");

    for (const item of HISTORY_RANGES) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = `ekdp-cg-seg-btn${state.range === item ? " is-on" : ""}`;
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

    head.append(meta, segmented);
    section.append(head);

    const card = doc.createElement("div");
    card.className = "ekdp-cg-card";

    const points = Array.isArray(state.history?.points) ? state.history.points : [];
    if (points.length === 0) {
      const empty = makeEmpty("该区间暂无记录", "使用客户端发起对话后，缓存命中与输入节省趋势将展示在这里。");
      if (empty.dispose) sectionDisposers.history.push(empty);
      card.append(empty);
    } else {
      const peak = points.reduce((max, pt) => {
        const t = pt?.totals || {};
        const total = Number(t.inputOther || 0) + Number(t.inputCacheRead || 0) + Number(t.inputCacheCreation || 0);
        return Math.max(max, total);
      }, 0);

      const wrap = doc.createElement("div");
      wrap.className = "ekdp-cg-spark-wrap";

      const spark = doc.createElement("div");
      spark.className = "ekdp-cg-spark";
      spark.setAttribute("aria-label", `${state.history?.range || state.range} 缓存读取与输入分布`);

      for (const pt of points) {
        const t = pt?.totals || {};
        const read = Number(t.inputCacheRead || 0);
        const creation = Number(t.inputCacheCreation || 0);
        const other = Number(t.inputOther || 0);
        const total = read + creation + other;
        const empty = total <= 0;

        const col = doc.createElement("div");
        col.className = "ekdp-cg-spark-col";

        const bar = doc.createElement("div");
        bar.className = `ekdp-cg-spark-bar${empty ? " is-empty" : ""}`;
        const heightPct = empty || peak <= 0 ? 2 : Math.max(4, Math.round((total / peak) * 100));
        bar.style.height = empty ? "2px" : `${heightPct}%`;
        bar.title = empty
          ? `${pt.bucket}：无记录`
          : `${pt.bucket}：命中率 ${hitRateLabel(t)} · 读取 ${tokenLabel(read)} · 新建 ${tokenLabel(creation)} · 未命中 ${tokenLabel(other)}`;

        if (!empty && read > 0) {
          const hit = doc.createElement("span");
          hit.className = "ekdp-cg-spark-hit";
          hit.style.height = `${Math.max(6, Math.round((read / total) * 100))}%`;
          bar.append(hit);
        }

        col.append(bar);
        spark.append(col);
      }

      const legendRow = doc.createElement("div");
      legendRow.className = "ekdp-cg-spark-legend";
      const legendItems = doc.createElement("span");
      legendItems.className = "ekdp-cg-legend-items";

      const hitLegend = doc.createElement("span");
      const hitDot = doc.createElement("span");
      hitDot.className = "ekdp-cg-legend-dot is-hit";
      hitLegend.append(hitDot, "缓存命中读取");

      const otherLegend = doc.createElement("span");
      const otherDot = doc.createElement("span");
      otherDot.className = "ekdp-cg-legend-dot is-other";
      otherLegend.append(otherDot, "新建 / 未命中");

      legendItems.append(hitLegend, otherLegend);
      legendRow.append(legendItems);
      wrap.append(spark, legendRow);

      if (state.history?.totals) {
        const totals = state.history.totals;
        const totalsBar = doc.createElement("div");
        totalsBar.className = "ekdp-cg-totals";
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

    section.append(card);
    historySlot.append(section);
  }

  function renderPolicySection() {
    disposeList(sectionDisposers.policy);
    policySlot.replaceChildren();

    const section = doc.createElement("section");
    section.className = "ekdp-cg-section";

    const head = doc.createElement("div");
    head.className = "ekdp-cg-section-head";
    const meta = doc.createElement("div");
    meta.className = "ekdp-cg-section-meta";
    const title = doc.createElement("h3");
    title.className = "ekdp-cg-section-title";
    title.textContent = "全局空闲缓存保活策略";
    const hint = doc.createElement("p");
    hint.className = "ekdp-cg-section-hint";
    hint.textContent = "仅在空闲会话执行，运行中或等待后台子代理时自动暂停；单会话可在输入框工具栏单独覆写。";
    meta.append(title, hint);
    head.append(meta);
    section.append(head);

    const card = doc.createElement("div");
    card.className = "ekdp-cg-card";

    const idle = state.policy.idleKeepAlive;
    const controlsDisabled = !state.policyReady || state.writing;

    const enableRow = doc.createElement("div");
    enableRow.className = "ekdp-cg-row";
    const enableLabel = doc.createElement("div");
    enableLabel.className = "ekdp-cg-row-label";
    const enableStrong = doc.createElement("strong");
    enableStrong.textContent = "启用全局空闲缓存保活";
    const enableSmall = doc.createElement("small");
    enableSmall.textContent = "保活间隔自动依据该模型的缓存窗口观测计算，样本不足时使用默认间隔。";
    enableLabel.append(enableStrong, enableSmall);

    const switchEl = makeSwitch(
      Boolean(idle.enabled),
      controlsDisabled,
      "启用全局空闲缓存保活",
      checked => {
        void enqueuePolicyPatch(
          { idleKeepAlive: { enabled: checked } },
          checked ? "全局空闲缓存保活已开启。" : "全局空闲缓存保活已关闭。",
        );
      },
      sectionDisposers.policy,
    );
    enableRow.append(enableLabel, switchEl);
    card.append(enableRow);

    if (idle.enabled) {
      const countRow = doc.createElement("div");
      countRow.className = "ekdp-cg-row is-sub";
      const countLabel = doc.createElement("div");
      countLabel.className = "ekdp-cg-row-label";
      const countStrong = doc.createElement("strong");
      countStrong.textContent = "默认保活次数";
      const countSmall = doc.createElement("small");
      countSmall.textContent = "每次真实对话请求后重置计数（1–20 次）。";
      countLabel.append(countStrong, countSmall);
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
      countRow.append(countLabel, countCtrl);
      card.append(countRow);

      const quotaRow = doc.createElement("div");
      quotaRow.className = "ekdp-cg-row is-sub";
      const quotaLabel = doc.createElement("div");
      quotaLabel.className = "ekdp-cg-row-label";
      const quotaStrong = doc.createElement("strong");
      quotaStrong.textContent = "最低剩余额度门槛";
      const quotaSmall = doc.createElement("small");
      quotaSmall.textContent = "剩余订阅额度低于该百分比时自动停止保活；设为 0 表示不限制（0–100%）。";
      quotaLabel.append(quotaStrong, quotaSmall);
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
      quotaRow.append(quotaLabel, quotaCtrl);
      card.append(quotaRow);

      const safetyNote = doc.createElement("p");
      safetyNote.className = "ekdp-cg-note";
      safetyNote.textContent = "所有供应商均按剩余 Token 预算控制保活发送，连续两次未命中自动停止；保活回合仅在安全校验通过后撤回。";
      card.append(safetyNote);
    }

    section.append(card);
    policySlot.append(section);
  }

  function renderRecoverySection() {
    disposeList(sectionDisposers.recovery);
    recoverySlot.replaceChildren();

    const section = doc.createElement("section");
    section.className = "ekdp-cg-section";

    const head = doc.createElement("div");
    head.className = "ekdp-cg-section-head";
    const meta = doc.createElement("div");
    meta.className = "ekdp-cg-section-meta";
    const title = doc.createElement("h3");
    title.className = "ekdp-cg-section-title";
    title.textContent = "429 额度恢复自动续跑";
    const hint = doc.createElement("p");
    hint.className = "ekdp-cg-section-hint";
    hint.textContent = "监听触发 429 限流或额度不足的会话，额度恢复后自动续跑；遵守目标预算与当前权限。";
    meta.append(title, hint);

    const checkBtn = makeButton({
      label: state.checkingRecovery ? "检查中…" : "立即检查",
      variant: "secondary",
      size: "sm",
      loading: state.checkingRecovery,
      disabled: state.checkingRecovery || state.writing,
      onClick: () => void runRecoveryCheck(),
    });
    if (checkBtn.dispose) sectionDisposers.recovery.push(checkBtn);
    head.append(meta, checkBtn);
    section.append(head);

    const card = doc.createElement("div");
    card.className = "ekdp-cg-card";

    const recovery = state.policy.recovery;
    const controlsDisabled = !state.policyReady || state.writing;

    const enableRow = doc.createElement("div");
    enableRow.className = "ekdp-cg-row";
    const enableLabel = doc.createElement("div");
    enableLabel.className = "ekdp-cg-row-label";
    const enableStrong = doc.createElement("strong");
    enableStrong.textContent = "启用 429 额度恢复自动续跑";
    const enableSmall = doc.createElement("small");
    enableSmall.textContent = "官方会话按额度窗口恢复自动继续，自定义服务使用受控间隔重试。";
    enableLabel.append(enableStrong, enableSmall);

    const switchEl = makeSwitch(
      Boolean(recovery.enabled),
      controlsDisabled,
      "启用 429 额度恢复自动续跑",
      checked => {
        void enqueuePolicyPatch(
          { recovery: { enabled: checked } },
          checked ? "429 自动续跑已开启。" : "429 自动续跑已关闭。",
        );
      },
      sectionDisposers.recovery,
    );
    enableRow.append(enableLabel, switchEl);
    card.append(enableRow);

    if (recovery.enabled) {
      const intervalRow = doc.createElement("div");
      intervalRow.className = "ekdp-cg-row is-sub";
      const intervalLabel = doc.createElement("div");
      intervalLabel.className = "ekdp-cg-row-label";
      const intervalStrong = doc.createElement("strong");
      intervalStrong.textContent = "额度检测间隔";
      const intervalSmall = doc.createElement("small");
      intervalSmall.textContent = "等待恢复的会话按该间隔检测额度状态（15–3600 秒）。";
      intervalLabel.append(intervalStrong, intervalSmall);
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
      intervalRow.append(intervalLabel, intervalCtrl);
      card.append(intervalRow);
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
      const activeRow = doc.createElement("div");
      activeRow.className = "ekdp-cg-row is-sub";
      const activeLabel = doc.createElement("div");
      activeLabel.className = "ekdp-cg-row-label";
      const activeStrong = doc.createElement("strong");
      activeStrong.textContent = "当前活跃会话";
      const activeSmall = doc.createElement("small");
      activeSmall.textContent = activeWatched
        ? `已在续跑监听队列中（${RECOVERY_STATUS[activeWatched.status]?.label || activeWatched.status}）`
        : `会话 ${activeId.slice(0, 16)} 尚未加入 429 自动续跑监听。`;
      activeLabel.append(activeStrong, activeSmall);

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
      activeRow.append(activeLabel, actionBtn);
      card.append(activeRow);
    }

    if (entries.length === 0) {
      const empty = makeEmpty("暂无监听中的会话", "可在上方添加当前会话，或在下方活跃会话列表中开启 429 监听。");
      if (empty.dispose) sectionDisposers.recovery.push(empty);
      card.append(empty);
    } else {
      for (const entry of entries) {
        const target = parseRecoveryEntryTarget(entry);
        const statusMeta = RECOVERY_STATUS[entry.status] || { label: entry.status || "未知状态", tone: "neutral" };
        const row = doc.createElement("div");
        row.className = "ekdp-cg-recovery-entry";

        const main = doc.createElement("div");
        main.className = "ekdp-cg-recovery-main";

        const titleLine = doc.createElement("div");
        titleLine.className = "ekdp-cg-recovery-title-line";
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
        const metaEl = doc.createElement("span");
        metaEl.className = "ekdp-cg-recovery-meta";
        metaEl.textContent = detailParts.join(" · ") || "等待下一次额度状态检测";
        main.append(titleLine, metaEl);

        const actions = doc.createElement("div");
        actions.className = "ekdp-cg-recovery-actions";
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

    section.append(card);
    recoverySlot.append(section);
  }

  function renderRetentionSection() {
    disposeList(sectionDisposers.retention);
    retentionSlot.replaceChildren();

    const section = doc.createElement("section");
    section.className = "ekdp-cg-section";

    const head = doc.createElement("div");
    head.className = "ekdp-cg-section-head";
    const meta = doc.createElement("div");
    meta.className = "ekdp-cg-section-meta";
    const title = doc.createElement("h3");
    title.className = "ekdp-cg-section-title";
    title.textContent = "实测缓存保留观测";
    const hint = doc.createElement("p");
    hint.className = "ekdp-cg-section-hint";
    hint.textContent = state.retention?.note || "统计各空闲时长后首次请求的缓存命中率，作为自动保活间隔的观测依据。";
    meta.append(title, hint);
    head.append(meta);
    section.append(head);

    const card = doc.createElement("div");
    card.className = "ekdp-cg-card";

    const byModel = Array.isArray(state.retention?.byModel) ? state.retention.byModel : [];
    if (state.retentionModel && !byModel.some(item => item.model === state.retentionModel)) {
      state.retentionModel = "";
    }
    const activeModel = byModel.find(item => item.model === state.retentionModel);
    const buckets = activeModel?.idleBuckets || state.retention?.idleBuckets || [];

    const row = doc.createElement("div");
    row.className = "ekdp-cg-row is-stacked";

    if (byModel.length > 0) {
      const topBar = doc.createElement("div");
      topBar.className = "ekdp-cg-retention-head";
      const lbl = doc.createElement("span");
      lbl.className = "ekdp-cg-kpi-label";
      lbl.textContent = "按模型筛选观测样本";
      const selectWrap = doc.createElement("div");
      selectWrap.className = "ekdp-cg-retention-select";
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
            ariaLabel: "按模型筛选观测样本",
            onChange: value => {
              state.retentionModel = value;
              renderRetentionSection();
            },
          })
        : (() => {
            const el = doc.createElement("select");
            el.className = "ekdp-kit-select";
            for (const opt of selectOptions) {
              const o = doc.createElement("option");
              o.value = opt.value;
              o.textContent = opt.label;
              el.append(o);
            }
            el.value = state.retentionModel;
            const onChange = () => {
              state.retentionModel = el.value;
              renderRetentionSection();
            };
            el.addEventListener("change", onChange);
            sectionDisposers.retention.push(() => el.removeEventListener("change", onChange));
            return el;
          })();
      if (selectEl.dispose) sectionDisposers.retention.push(selectEl);
      selectWrap.append(selectEl);
      topBar.append(lbl, selectWrap);
      row.append(topBar);
    }

    if (buckets.length === 0) {
      const empty = makeEmpty("暂无保留时长观测样本", "完成多轮带空闲间隔的对话后，这里会自动统计命中衰减分布。");
      if (empty.dispose) sectionDisposers.retention.push(empty);
      row.append(empty);
    } else {
      const list = doc.createElement("div");
      list.className = "ekdp-cg-retention-list";
      for (const bucket of buckets) {
        const bRow = doc.createElement("div");
        bRow.className = "ekdp-cg-retention-row";

        const bLabel = doc.createElement("span");
        bLabel.className = "ekdp-cg-retention-label";
        bLabel.textContent = bucket.label || "--";

        const meter = doc.createElement("span");
        meter.className = "ekdp-cg-meter";
        meter.setAttribute("aria-hidden", "true");
        const fill = doc.createElement("span");
        fill.className = "ekdp-cg-meter-fill";
        const widthPct = bucket.hitRate === null || bucket.hitRate === undefined
          ? 0
          : Math.max(2, Math.min(100, Number(bucket.hitRate) * 100));
        fill.style.width = `${widthPct}%`;
        meter.append(fill);

        const bVal = doc.createElement("span");
        bVal.className = "ekdp-cg-retention-val";
        bVal.textContent = bucket.reported === CACHE_NOT_REPORTED
          ? "未上报"
          : bucket.hitRate === null || bucket.hitRate === undefined
            ? "无样本"
            : `${(Number(bucket.hitRate) * 100).toFixed(0)}%（${bucket.samples || 0} 次）`;

        bRow.append(bLabel, meter, bVal);
        list.append(bRow);
      }
      row.append(list);
    }

    card.append(row);
    section.append(card);
    retentionSlot.append(section);
  }

  function renderSessionsSection() {
    disposeList(sectionDisposers.sessions);
    sessionsSlot.replaceChildren();

    const section = doc.createElement("section");
    section.className = "ekdp-cg-section";

    const head = doc.createElement("div");
    head.className = "ekdp-cg-section-head";
    const meta = doc.createElement("div");
    meta.className = "ekdp-cg-section-meta";
    const title = doc.createElement("h3");
    title.className = "ekdp-cg-section-title";
    title.textContent = "活跃会话缓存状态";
    const hint = doc.createElement("p");
    hint.className = "ekdp-cg-section-hint";
    hint.textContent = "“距上次请求”仅统计主代理模型请求，子代理活动不会重置计时；可直接加入或取消 429 续跑监听。";
    meta.append(title, hint);
    head.append(meta);
    section.append(head);

    const card = doc.createElement("div");
    card.className = "ekdp-cg-card";

    if (state.sessions.length === 0) {
      const empty = makeEmpty("暂无活跃会话缓存记录", "发起一次对话后，各会话的缓存命中率与空闲时长会显示在这里。");
      if (empty.dispose) sectionDisposers.sessions.push(empty);
      card.append(empty);
      section.append(card);
      sessionsSlot.append(section);
      return;
    }

    const watchedIds = new Set(
      (state.policy.recovery.entries || [])
        .map(parseRecoveryEntryTarget)
        .filter(item => item.kind === "session")
        .map(item => item.id),
    );

    const table = doc.createElement("div");
    table.className = "ekdp-cg-table";
    table.setAttribute("role", "table");
    table.setAttribute("aria-label", "活跃会话缓存状态");

    const thead = doc.createElement("div");
    thead.className = "ekdp-cg-table-head";
    thead.setAttribute("role", "row");
    for (const colLabel of ["会话", "命中率", "距上次请求", "状态", "续跑监听"]) {
      const th = doc.createElement("span");
      th.setAttribute("role", "columnheader");
      th.textContent = colLabel;
      thead.append(th);
    }
    table.append(thead);

    for (const row of state.sessions) {
      const tr = doc.createElement("div");
      tr.className = "ekdp-cg-table-row";
      tr.setAttribute("role", "row");

      const main = doc.createElement("span");
      main.className = "ekdp-cg-cell-main";
      main.setAttribute("role", "cell");
      const titleEl = doc.createElement("strong");
      titleEl.textContent = row.title || "未命名会话";
      const modelEl = doc.createElement("small");
      modelEl.title = row.model || "";
      modelEl.textContent = !row.model || row.model === "UNKNOWN" ? "模型未关联" : row.model;
      main.append(titleEl, modelEl);

      const rate = doc.createElement("span");
      rate.className = "ekdp-cg-cell-num";
      rate.setAttribute("role", "cell");
      rate.textContent = hitRateLabel(row.recent);

      const idle = doc.createElement("span");
      idle.className = "ekdp-cg-cell-idle";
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
    section.append(card);
    sessionsSlot.append(section);
  }

  function renderReceiptsSection() {
    disposeList(sectionDisposers.receipts);
    receiptsSlot.replaceChildren();

    const section = doc.createElement("section");
    section.className = "ekdp-cg-section";

    const head = doc.createElement("div");
    head.className = "ekdp-cg-section-head";
    const meta = doc.createElement("div");
    meta.className = "ekdp-cg-section-meta";
    const title = doc.createElement("h3");
    title.className = "ekdp-cg-section-title";
    title.textContent = "近期保活与续跑收据";
    const hint = doc.createElement("p");
    hint.className = "ekdp-cg-section-hint";
    hint.textContent = "按探测回合的真实缓存用量记录发送、命中、未命中及额度恢复续跑回执。";
    meta.append(title, hint);
    head.append(meta);
    section.append(head);

    const card = doc.createElement("div");
    card.className = "ekdp-cg-card";

    if (state.receipts.length === 0) {
      const empty = makeEmpty("暂无执行收据", "开启全局保活或 429 自动续跑后，每次执行回执会实时展示在这里。");
      if (empty.dispose) sectionDisposers.receipts.push(empty);
      card.append(empty);
    } else {
      const list = doc.createElement("div");
      list.className = "ekdp-cg-receipts";
      for (const receipt of state.receipts) {
        const row = doc.createElement("div");
        row.className = "ekdp-cg-receipt";

        const metaState = RECEIPT_STATE[receipt.state] || { label: receipt.state || "未知", tone: "neutral" };
        const badge = makeBadge(metaState.label, metaState.tone);
        if (badge.dispose) sectionDisposers.receipts.push(badge);

        const kindEl = doc.createElement("span");
        kindEl.className = "ekdp-cg-receipt-kind";
        kindEl.textContent = KIND_LABEL[receipt.kind] || receipt.kind || "未知";

        const sessionEl = doc.createElement("span");
        sessionEl.className = "ekdp-cg-receipt-session";
        const label = receipt.sessionTitle || String(receipt.sessionId || "").slice(0, 12) || "--";
        sessionEl.title = label;
        sessionEl.textContent = label;

        const noteEl = doc.createElement("span");
        noteEl.className = "ekdp-cg-receipt-note";
        noteEl.textContent = receipt.note || "";

        const timeEl = doc.createElement("span");
        timeEl.className = "ekdp-cg-receipt-time";
        timeEl.textContent = formatShortTime(receipt.at);

        row.append(badge, kindEl, sessionEl, noteEl, timeEl);
        list.append(row);
      }
      card.append(list);
    }

    section.append(card);
    receiptsSlot.append(section);
  }

  function renderAll() {
    if (disposed) return;
    applyThemeToElement(root, ctx);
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
    const [summaryRes, sessionsRes, retentionRes, receiptsRes] = await Promise.allSettled([
      ctx.core.request("cache.summary"),
      ctx.core.request("cache.sessions", { limit: 20 }),
      ctx.core.request("cache.retention"),
      ctx.core.request("cache.receipts", { limit: 20 }),
    ]);
    if (disposed) return [];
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
    if (disposed || !sessionId || state.recoveryBusyKey) return;
    state.recoveryBusyKey = `${kind}:${sessionId}`;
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
    if (disposed) return;
    if (cacheDebounceTimer) clearTimeout(cacheDebounceTimer);
    cacheDebounceTimer = setTimeout(() => {
      cacheDebounceTimer = null;
      if (disposed) return;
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

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    if (cacheDebounceTimer) {
      clearTimeout(cacheDebounceTimer);
      cacheDebounceTimer = null;
    }
    for (const key of Object.keys(sectionDisposers)) {
      disposeList(sectionDisposers[key]);
    }
    disposeList(permanentDisposers);
    root.remove();
  };

  ctx.onDispose?.(cleanup);
  renderAll();
  void refreshAll(false);
  return cleanup;
}

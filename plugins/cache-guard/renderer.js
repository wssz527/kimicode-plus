/* 由 plugins/cache-guard-src/build/bundle.mjs 生成 */

// plugins/cache-guard-src/src/model/formatters.js
var CACHE_NOT_REPORTED = "NOT_REPORTED";
var RECOVERY_STATUS = {
  WATCHING: { label: "已监听", tone: "info" },
  WAITING: { label: "等待额度恢复", tone: "warning" },
  PAUSED: { label: "等待会话可操作", tone: "neutral" },
  BLOCKED: { label: "已被预算或权限阻止", tone: "danger" },
  ERROR: { label: "检查失败", tone: "danger" },
  UNKNOWN: { label: "结果未知", tone: "neutral" }
};
var RECEIPT_STATE = {
  pending: { label: "准备中", tone: "neutral" },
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
  unconfirmed: { label: "未确认", tone: "warning" }
};
var STOP_REASON_LABEL = {
  coverage_low: "缓存覆盖率低于 50%，已永久停止保活",
  tool_call: "探针触发工具调用，已永久停止保活",
  output_exceeded: "探针输出超出保活预算，已永久停止保活",
  unconfirmed: "探针用量或回执未确认，已停止后续发送",
  probe_429: "探针遇到 429 限流，已停止保活",
  quota_low: "订阅额度不足或暂无法核实额度，已拒绝保活",
  wallet_unauthorized: "额外钱包额度未授权或状态未知，已拒绝保活",
  user_message: "检测到新用户消息，本轮保活租约已结束",
  account_switched: "账号已切换，原保活租约已失效",
  binding_changed: "账号或配置绑定已变化，原保活租约已失效",
  expired: "已超过缓存窗口或发生时钟跳变，租约已静默结束",
  until_expired: "已到达本次保活租约截止时间",
  count_exhausted: "本轮保活次数已用完",
  context_limit: "上下文接近模型上限，安全余量不足",
  compacted: "已执行上下文压缩，原保活租约已结束",
  archived: "会话已归档或完成",
  consecutive_misses: "连续未命中缓存，已停止保活",
  low_retention: "策略未返回有效保活间隔"
};
var ANCHOR_SOURCE_LABEL = {
  client_submit: "客户端提交时刻",
  official_request_start: "官方请求开始时刻",
  derived_step_end: "步骤完成反推（估算）"
};
var LEASE_SOURCE_LABEL = {
  manual: "手动单会话租约",
  auto_bounded: "受限自动保活"
};
var WALLET_STATUS_LABEL = {
  disabled: "未开启（仅用订阅额度）",
  enabled: "已开启（默认不自动动用）",
  not_applicable: "不适用",
  unknown: "未知（按风控拦截）"
};
var KIND_LABEL = {
  keepalive: "后台保活",
  idle_keepalive: "缓存保活",
  compaction: "压缩",
  recovery: "额度恢复"
};
function stopReasonLabel(reason) {
  if (!reason) return "";
  return STOP_REASON_LABEL[reason] || String(reason);
}
function anchorSourceLabel(source) {
  if (!source) return "";
  return ANCHOR_SOURCE_LABEL[source] || String(source);
}
function leaseSourceLabel(source) {
  if (!source) return "";
  return LEASE_SOURCE_LABEL[source] || String(source);
}
function walletStatusLabel(status, allowWallet = false) {
  if (!status) return "";
  if (status === "enabled" && allowWallet) return "已开启（本租约已授权）";
  return WALLET_STATUS_LABEL[status] || String(status);
}
var HISTORY_RANGES = ["24h", "7d", "30d"];
function errorText(cause) {
  if (!cause) return "操作失败，请稍后重试。";
  if (typeof cause === "string") return cause;
  if (typeof cause.message === "string" && cause.message.trim()) return cause.message.trim();
  return String(cause);
}
function hitRateLabel(totals) {
  if (!totals) return "--";
  if (totals.reported === CACHE_NOT_REPORTED) return "未上报";
  if (totals.hitRate === null || totals.hitRate === void 0 || !Number.isFinite(Number(totals.hitRate))) {
    return "--";
  }
  return `${(Number(totals.hitRate) * 100).toFixed(1)}%`;
}
function tokenLabel(value) {
  if (value === null || value === void 0 || !Number.isFinite(Number(value)) || Number(value) < 0) {
    return "--";
  }
  const n = Number(value);
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return String(Math.round(n));
}
function idleLabel(minutes) {
  if (minutes === null || minutes === void 0 || !Number.isFinite(Number(minutes))) return "尚无请求";
  const m = Number(minutes);
  if (m < 1) return "不到 1 分钟";
  if (m < 60) return `${Math.round(m)} 分钟`;
  const hours = m / 60;
  return hours < 48 ? `${hours.toFixed(1)} 小时` : `${Math.round(hours / 24)} 天`;
}
function speedLabel(speed) {
  if (!speed || speed.tokensPerSecond === void 0 || speed.tokensPerSecond === null || !Number.isFinite(Number(speed.tokensPerSecond))) {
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
function mapKeepAliveToneToBadgeTone(statusTone) {
  if (statusTone === "ok" || statusTone === "active") return "success";
  if (statusTone === "warn") return "warning";
  if (statusTone === "error") return "danger";
  return "neutral";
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
  const modeLabel = view.mode === "off" ? "已关闭" : view.mode === "count" ? `手动指定 ${view.targetCount} 次` : `跟随全局（${view.globalEnabled ? `${view.globalCount} 次` : "全局关闭"}）`;
  let text = "保活";
  if (view.mode === "off") {
    text = "保活 · 关";
  } else if (view.inFlight) {
    text = "保活中…";
  } else if (view.effectiveEnabled) {
    const used = Number.isFinite(Number(view.usedCount)) ? Number(view.usedCount) : 0;
    const limit = Number.isFinite(Number(view.effectiveLimit)) ? Number(view.effectiveLimit) : 0;
    text = view.state === "stopped" ? `保活 · 已停 (${used}/${limit})` : `保活 ${used}/${limit}`;
  } else {
    text = `保活 · ${view.statusLabel || "未启用"}`;
  }
  const tipParts = [`当前会话缓存保活：${view.statusLabel || "未启用"}`, `模式：${modeLabel}`];
  if (view.leaseSource) tipParts.push(`租约来源：${leaseSourceLabel(view.leaseSource)}`);
  if (view.leaseId) tipParts.push(`租约 ${view.leaseId}`);
  if (view.untilAt) tipParts.push(`截止 ${formatShortTime(view.untilAt) || view.untilAt}`);
  if (view.effectiveEnabled) {
    tipParts.push(`已用 ${view.usedCount}/${view.effectiveLimit} 次`);
    if (view.policy?.intervalMinutes > 0) {
      tipParts.push(`间隔 ${view.policy.intervalMinutes} 分钟`);
    }
    if (view.estimatedTokens > 0) {
      tipParts.push(`估算 ${tokenLabel(view.estimatedTokens)} Token/次`);
    }
  }
  if (view.anchorSource) tipParts.push(`锚点：${anchorSourceLabel(view.anchorSource)}`);
  if (view.lastCoverage !== null && view.lastCoverage !== void 0 && Number.isFinite(Number(view.lastCoverage))) {
    tipParts.push(`最近覆盖率 ${(Number(view.lastCoverage) * 100).toFixed(1)}%`);
  }
  if (view.stoppedReason) tipParts.push(stopReasonLabel(view.stoppedReason));
  if (view.stoppedDetail) tipParts.push(view.stoppedDetail);
  else if (view.lastNote) tipParts.push(view.lastNote);
  return {
    text,
    tone: view.statusTone || "muted",
    title: tipParts.join(" · ")
  };
}
function visiblePercent(ratio, minimum = 2) {
  const value = Number(ratio);
  return Number.isFinite(value) && value > 0 ? Math.min(100, Math.max(minimum, value * 100)) : 0;
}
function receiptUsage(receipt) {
  const usage = [];
  if (Number.isFinite(receipt.spentTokens)) usage.push(`消耗 ${tokenLabel(receipt.spentTokens)} Token`);
  if (Number.isFinite(receipt.savedTokens)) usage.push(`节省 ${tokenLabel(receipt.savedTokens)} Token`);
  const coverage = receipt.usage?.coverage ?? receipt.coverage;
  if (coverage !== null && coverage !== void 0 && Number.isFinite(Number(coverage))) {
    usage.push(`覆盖率 ${(Number(coverage) * 100).toFixed(1)}%`);
  }
  const outputTokens = receipt.usage?.output ?? receipt.outputTokens ?? receipt.output;
  if (outputTokens !== null && outputTokens !== void 0 && Number.isFinite(Number(outputTokens))) {
    usage.push(`输出 ${tokenLabel(outputTokens)} Token`);
  }
  const anchorSource = receipt.anchorSource || receipt.usage?.anchorSource;
  if (anchorSource) usage.push(`锚点 ${anchorSourceLabel(anchorSource)}`);
  if (receipt.leaseId) usage.push(`租约 ${String(receipt.leaseId).slice(0, 14)}`);
  if (receipt.origin === "keepalive_probe") usage.push("来源 保活探针");
  else if (receipt.origin === "compaction") usage.push("来源 压缩");
  if (receipt.usage?.lateReconciled) usage.push("延迟对账");
  if (receipt.anomaly || receipt.anomalyReason) {
    const reason = stopReasonLabel(receipt.anomalyReason);
    usage.push(reason ? `异常：${reason}` : "异常已拦截");
  }
  if (usage.length === 0 && receipt.kind === "idle_keepalive") {
    if (receipt.state === "hit" || receipt.state === "verified") usage.push("已复用缓存，节省量未上报");
    else if (receipt.state === "miss" || receipt.state === "invalid") usage.push("未复用缓存，用量未单独上报");
  }
  return usage.join(" · ");
}

// plugins/cache-guard-src/src/model/policy.js
var COMPACTION_HINT_THRESHOLD = 3e5;
var DEFAULT_LEASE_DURATION_MINUTES = 120;
var LEASE_DURATION_OPTIONS = Object.freeze([30, 60, 120, 240, 480]);
var DEFAULT_POLICY = Object.freeze({
  keepAlive: { enabled: false, minutes: 25 },
  idleKeepAlive: {
    enabled: false,
    defaultCount: 2,
    minQuotaPercent: 10,
    autoMinContextTokens: 8e4,
    autoMaxCount: 2,
    autoMaxDurationMinutes: 60,
    autoMaxSessions: 1,
    autoAllowWallet: false
  },
  compaction: { enabled: false, idleMinutes: 25, contextThreshold: 60 },
  recovery: { enabled: false, intervalSeconds: 60, entries: [] }
});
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
  const nextIdleKeepAlive = {
    enabled: idleKeepAlive.enabled ?? base.idleKeepAlive.enabled,
    defaultCount: Number.isFinite(Number(idleKeepAlive.defaultCount)) ? Number(idleKeepAlive.defaultCount) : base.idleKeepAlive.defaultCount,
    minQuotaPercent: Number.isFinite(Number(idleKeepAlive.minQuotaPercent)) ? Number(idleKeepAlive.minQuotaPercent) : base.idleKeepAlive.minQuotaPercent
  };
  if ("autoMinContextTokens" in idleKeepAlive || "autoMinContextTokens" in base.idleKeepAlive) {
    nextIdleKeepAlive.autoMinContextTokens = Number.isFinite(Number(idleKeepAlive.autoMinContextTokens)) ? Math.max(8e4, Math.min(2e6, Number(idleKeepAlive.autoMinContextTokens))) : base.idleKeepAlive.autoMinContextTokens;
  }
  if ("autoMaxCount" in idleKeepAlive || "autoMaxCount" in base.idleKeepAlive) {
    nextIdleKeepAlive.autoMaxCount = Number.isFinite(Number(idleKeepAlive.autoMaxCount)) ? Math.max(1, Math.min(2, Number(idleKeepAlive.autoMaxCount))) : base.idleKeepAlive.autoMaxCount;
  }
  if ("autoMaxDurationMinutes" in idleKeepAlive || "autoMaxDurationMinutes" in base.idleKeepAlive) {
    nextIdleKeepAlive.autoMaxDurationMinutes = Number.isFinite(Number(idleKeepAlive.autoMaxDurationMinutes)) ? Math.max(1, Math.min(60, Number(idleKeepAlive.autoMaxDurationMinutes))) : base.idleKeepAlive.autoMaxDurationMinutes;
  }
  if ("autoMaxSessions" in idleKeepAlive || "autoMaxSessions" in base.idleKeepAlive) {
    nextIdleKeepAlive.autoMaxSessions = Number.isFinite(Number(idleKeepAlive.autoMaxSessions)) ? Math.max(1, Math.min(2, Number(idleKeepAlive.autoMaxSessions))) : base.idleKeepAlive.autoMaxSessions;
  }
  if ("autoAllowWallet" in idleKeepAlive || "autoAllowWallet" in base.idleKeepAlive) {
    nextIdleKeepAlive.autoAllowWallet = false;
  }
  return {
    keepAlive: {
      enabled: keepAlive.enabled ?? base.keepAlive.enabled,
      minutes: Number.isFinite(Number(keepAlive.minutes)) ? Number(keepAlive.minutes) : base.keepAlive.minutes
    },
    idleKeepAlive: nextIdleKeepAlive,
    compaction: {
      enabled: compaction.enabled ?? base.compaction.enabled,
      idleMinutes: Number.isFinite(Number(compaction.idleMinutes)) ? Number(compaction.idleMinutes) : base.compaction.idleMinutes,
      contextThreshold: Number.isFinite(Number(compaction.contextThreshold)) ? Number(compaction.contextThreshold) : base.compaction.contextThreshold
    },
    recovery: {
      enabled: recovery.enabled ?? base.recovery.enabled,
      intervalSeconds: Number.isFinite(Number(recovery.intervalSeconds)) ? Number(recovery.intervalSeconds) : base.recovery.intervalSeconds,
      entries: Array.isArray(recovery.entries) ? recovery.entries.slice() : base.recovery.entries.slice()
    }
  };
}
function parseRecoveryEntryTarget(entry) {
  const rawId = String(entry?.id ?? "");
  const kind = entry?.kind === "planner" ? "planner" : "session";
  const prefix = `${kind}:`;
  const id = rawId.startsWith(prefix) ? rawId.slice(prefix.length) : rawId;
  return { id, kind };
}
function isPolicyEvent(event) {
  return event && typeof event === "object" && ("idleKeepAlive" in event || "keepAlive" in event);
}
function matchesKeepAliveLeaseView(liveView, rpcView, payload = {}) {
  if (!liveView || !rpcView || typeof liveView !== "object" || typeof rpcView !== "object") return false;
  if (liveView.mode !== payload.mode || liveView.mode !== rpcView.mode) return false;
  if (payload.mode === "count") {
    if (liveView.targetCount !== rpcView.targetCount) return false;
    if ((liveView.leaseId ?? "") !== (rpcView.leaseId ?? "")) return false;
    if ((liveView.untilAt ?? "") !== (rpcView.untilAt ?? "")) return false;
    if (Boolean(liveView.allowWallet) !== Boolean(rpcView.allowWallet ?? payload.allowWallet)) return false;
    return true;
  }
  return (liveView.leaseId ?? "") === (rpcView.leaseId ?? "") && (liveView.untilAt ?? "") === (rpcView.untilAt ?? "");
}
function matchesPendingKeepAliveConfirm(request, view) {
  if (!request || !view || typeof view !== "object") return false;
  if (view.mode !== request.mode) return false;
  if (request.mode !== "count") {
    return !view.leaseId;
  }
  if (view.targetCount !== request.targetCount) return false;
  if (request.untilAt && view.untilAt !== request.untilAt) return false;
  if (request.allowWallet !== void 0 && view.allowWallet !== void 0 && Boolean(view.allowWallet) !== Boolean(request.allowWallet)) {
    return false;
  }
  if (request.previousLeaseId && view.leaseId === request.previousLeaseId) return false;
  if (!request.untilAt && request.durationMinutes && request.previousUntilAt && view.untilAt === request.previousUntilAt) {
    return false;
  }
  if (!request.previousLeaseId && !view.leaseId && view.state === "stopped" && view.stoppedReason !== "quota_low" && view.stoppedReason !== "wallet_unauthorized") {
    return false;
  }
  return true;
}

// plugins/cache-guard-src/src/services/metrics.js
function coreRequest(ctx, action, params, signal) {
  return Promise.resolve().then(() => {
    if (signal?.aborted) throw signal.reason;
    return ctx.core.request(action, params, signal ? { signal } : void 0);
  });
}
async function timedRead(ctx, action, params, signal) {
  const timeout = setTimeout(() => signal.abort(new Error("读取超时，请重试。")), 12e3);
  let onAbort;
  try {
    return await Promise.race([
      coreRequest(ctx, action, params, signal.signal),
      new Promise((_, reject) => {
        onAbort = () => reject(signal.signal.reason);
        if (signal.signal.aborted) onAbort();
        else signal.signal.addEventListener("abort", onAbort, { once: true });
      })
    ]);
  } finally {
    clearTimeout(timeout);
    signal.signal.removeEventListener("abort", onAbort);
  }
}
var readings = {
  summary: { action: "cache.summary", delay: 350, label: "缓存概览" },
  sessions: { action: "cache.sessions", params: { limit: 20 }, delay: 750, label: "会话缓存" },
  history: { action: "cache.history", delay: 1200, label: "用量趋势" },
  retention: { action: "cache.retention", delay: 3e3, label: "缓存有效期" },
  receipts: { action: "cache.receipts", params: { limit: 20 }, delay: 350, label: "保活与续跑记录" },
  policy: { action: "automation.get", label: "自动化策略" },
  recovery: { action: "recovery.get", label: "续跑状态" }
};
function cacheChanges(event) {
  if (event?.changed === false || event?.type === "heartbeat" || event?.type === "cache.heartbeat") return [];
  const changed = Array.isArray(event?.changed) ? event.changed : [event?.type];
  const keys = /* @__PURE__ */ new Set();
  for (const item of changed) {
    switch (String(item ?? "").replace(/^cache[.:]/, "")) {
      case "summary":
      case "quota":
        keys.add("summary");
        break;
      case "sessions":
      case "session":
        keys.add("sessions");
        break;
      case "history":
        keys.add("history");
        break;
      case "retention":
        keys.add("retention");
        break;
      case "receipt":
      case "receipts":
        keys.add("receipts");
        break;
      default:
        keys.add("summary");
        keys.add("sessions");
        keys.add("history");
        keys.add("retention");
    }
  }
  return keys;
}
function subscribe(ctx, scope, listener) {
  try {
    return ctx.events?.on?.(scope, listener);
  } catch (cause) {
    ctx.log?.("warn", `订阅 ${scope} 事件失败：${String(cause)}`);
  }
}

// plugins/cache-guard-src/src/styles/cache-guard.css
var cache_guard_default = '.ekdp-cg-root {\n  container-type: inline-size; display: flex; flex-direction: column; gap: 16px; min-width: 0;\n  color: var(--ekdp-text); font-family: var(--ekdp-font-ui); font-size: 13px; line-height: 1.5;\n  box-sizing: border-box;\n}\n.ekdp-cg-root *, .ekdp-cg-root *::before, .ekdp-cg-root *::after, .ekdp-cg-popover *, .ekdp-cg-popover *::before, .ekdp-cg-popover *::after {\n  box-sizing: border-box;\n}\n.ekdp-cg-header { display: flex; align-items: flex-start; gap: 12px; }\n.ekdp-cg-header-copy { gap: 2px; min-width: 0; }\n.ekdp-cg-title { margin: 0; font-size: 15px; font-weight: 600; color: var(--ekdp-text); letter-spacing: -0.01em; }\n.ekdp-cg-subtitle { margin: 0; font-size: 12px; color: var(--ekdp-text-muted); }\n.ekdp-cg-header-actions { display: inline-flex; align-items: center; gap: 8px; flex: none; }\n.ekdp-cg-banner {\n  display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; padding: 10px 12px;\n  border-radius: var(--ekdp-radius-md); border: 1px solid var(--ekdp-line); background: var(--ekdp-bg-secondary);\n  font-size: 12px; line-height: 1.5;\n}\n.ekdp-cg-banner--error {\n  border-color: color-mix(in srgb, var(--ekdp-danger) 40%, transparent);\n  background: color-mix(in srgb, var(--ekdp-danger) 10%, transparent); color: var(--ekdp-danger);\n}\n.ekdp-cg-banner--warning {\n  border-color: color-mix(in srgb, var(--ekdp-warning) 40%, transparent);\n  background: color-mix(in srgb, var(--ekdp-warning) 10%, transparent); color: var(--ekdp-text);\n}\n.ekdp-cg-banner--info {\n  border-color: color-mix(in srgb, var(--ekdp-accent) 32%, transparent);\n  background: color-mix(in srgb, var(--ekdp-accent) 8%, transparent); color: var(--ekdp-text);\n}\n.ekdp-cg-banner-stack { display: flex; flex-direction: column; gap: 8px; }\n.ekdp-cg-banner-copy { gap: 2px; min-width: 0; }\n.ekdp-cg-banner-copy strong { font-weight: 600; }\n.ekdp-cg-section { gap: 8px; min-width: 0; }\n.ekdp-cg-section-head { gap: 10px; padding: 0 2px; }\n.ekdp-cg-section-meta { gap: 2px; min-width: 0; }\n.ekdp-cg-section-title { margin: 0; font-size: 12.5px; font-weight: 600; color: var(--ekdp-text-secondary); }\n.ekdp-cg-section-hint { margin: 0; font-size: 11.5px; color: var(--ekdp-text-muted); }\n.ekdp-cg-card.ekdp-p-card { overflow: hidden; padding: 0; }\n.ekdp-cg-kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); border-bottom: 1px solid var(--ekdp-line); }\n.ekdp-cg-kpis:last-child { border-bottom: 0; }\n.ekdp-cg-kpi { gap: 4px; min-width: 0; padding: 13px 14px; border-left: 1px solid var(--ekdp-line); }\n.ekdp-cg-kpi:first-child { border-left: 0; }\n.ekdp-cg-kpi-label { font-size: 11.5px; color: var(--ekdp-text-muted); }\n.ekdp-cg-kpi-value {\n  font-size: 20px; font-weight: 600; line-height: 1.2; letter-spacing: -0.02em;\n  font-variant-numeric: tabular-nums; color: var(--ekdp-text); gap: 6px;\n}\n.ekdp-cg-kpi-note {\n  font-size: 11.5px; color: var(--ekdp-text-muted); font-variant-numeric: tabular-nums; overflow-wrap: anywhere;\n}\n.ekdp-cg-row { gap: 12px; min-height: 50px; padding: 11px 14px; border-top: 1px solid var(--ekdp-line); }\n.ekdp-cg-row:first-child { border-top: 0; }\n.ekdp-cg-row.is-stacked { flex-direction: column; align-items: stretch; gap: 10px; }\n.ekdp-cg-row.is-sub { background: color-mix(in srgb, var(--ekdp-bg-secondary) 52%, transparent); }\n.ekdp-cg-row-label { gap: 2px; min-width: 0; flex: 1 1 auto; }\n.ekdp-cg-row-label strong { font-size: 13px; font-weight: 500; color: var(--ekdp-text); }\n.ekdp-cg-row-label small { font-size: 11.5px; color: var(--ekdp-text-muted); line-height: 1.45; overflow-wrap: anywhere; }\n.ekdp-cg-row-control { display: inline-flex; align-items: center; gap: 8px; flex: none; }\n.ekdp-cg-num-wrap { align-items: flex-end; gap: 4px; flex: none; }\n.ekdp-cg-num-group { display: inline-flex; align-items: center; gap: 6px; }\n.ekdp-cg-num-group .ekdp-kit-input { width: 78px; height: 30px; text-align: right; font-variant-numeric: tabular-nums; }\n.ekdp-cg-num-group .ekdp-kit-input.is-invalid { border-color: var(--ekdp-danger); }\n.ekdp-cg-unit { font-size: 12px; color: var(--ekdp-text-muted); }\n.ekdp-cg-field-issue { font-size: 11px; color: var(--ekdp-danger); max-width: 240px; text-align: right; }\n.ekdp-cg-note {\n  margin: 0; padding: 10px 14px; border-top: 1px solid var(--ekdp-line); font-size: 11.5px;\n  color: var(--ekdp-text-muted); line-height: 1.5;\n}\n.ekdp-cg-note:first-child { border-top: 0; }\n.ekdp-cg-models { padding: 6px 14px 10px; border-top: 1px solid var(--ekdp-line); gap: 6px; }\n.ekdp-cg-model-row {\n  display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(60px, 0.8fr) auto auto; align-items: center;\n  gap: 10px; font-size: 12px; font-variant-numeric: tabular-nums;\n}\n.ekdp-cg-model-name {\n  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ekdp-text-secondary);\n  font-family: var(--ekdp-font-mono); font-size: 11.5px;\n}\n.ekdp-cg-meter { height: 6px; border-radius: 999px; background: var(--ekdp-hover); overflow: hidden; }\n.ekdp-cg-meter-fill { display: block; height: 100%; border-radius: 999px; background: var(--ekdp-accent); }\n.ekdp-cg-model-rate { color: var(--ekdp-text); font-weight: 500; min-width: 52px; text-align: right; }\n.ekdp-cg-model-speed { color: var(--ekdp-text-muted); min-width: 72px; text-align: right; }\n.ekdp-cg-segmented {\n  display: inline-flex; align-items: center; padding: 2px; border: 1px solid var(--ekdp-line); border-radius: 8px;\n  background: var(--ekdp-bg-secondary); gap: 2px;\n}\n.ekdp-cg-seg-btn { min-width: 44px; min-height: 24px; padding: 0 9px; border-radius: 6px; font-size: 11.5px; }\n.ekdp-cg-spark-wrap { padding: 4px 14px 12px; gap: 10px; }\n.ekdp-cg-spark {\n  display: flex; align-items: flex-end; gap: 3px; height: 80px; padding: 6px 0 4px;\n  border-bottom: 1px solid var(--ekdp-line);\n}\n.ekdp-cg-spark-col { flex: 1 1 0; min-width: 3px; max-width: 22px; height: 100%; display: flex; align-items: flex-end; }\n.ekdp-cg-spark-bar {\n  width: 100%; border-radius: 3px 3px 0 0;\n  background: color-mix(in srgb, var(--ekdp-accent) 26%, var(--ekdp-line)); display: flex; flex-direction: column;\n  justify-content: flex-end; overflow: hidden; transition: opacity 120ms ease;\n}\n.ekdp-cg-spark-hit { width: 100%; background: var(--ekdp-accent); border-radius: 2px 2px 0 0; }\n.ekdp-cg-spark-bar:hover { opacity: 0.92; }\n.ekdp-cg-spark-legend { gap: 8px 16px; font-size: 11.5px; color: var(--ekdp-text-muted); }\n.ekdp-cg-legend-items { display: inline-flex; align-items: center; gap: 12px; }\n.ekdp-cg-legend-dot {\n  display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-right: 4px; vertical-align: middle;\n}\n.ekdp-cg-legend-dot.is-hit { background: var(--ekdp-accent); }\n.ekdp-cg-legend-dot.is-other { background: color-mix(in srgb, var(--ekdp-accent) 26%, var(--ekdp-line)); }\n.ekdp-cg-totals {\n  display: flex; gap: 6px 16px; font-size: 12px; color: var(--ekdp-text-muted);\n  font-variant-numeric: tabular-nums;\n}\n.ekdp-cg-totals strong { color: var(--ekdp-text); font-weight: 600; }\n.ekdp-cg-retention-head { gap: 10px; }\n.ekdp-cg-retention-select { min-width: 170px; max-width: 260px; }\n.ekdp-cg-retention-select .ekdp-kit-select { height: 28px; font-size: 12px; }\n.ekdp-cg-retention-list { gap: 7px; }\n.ekdp-cg-retention-row {\n  display: grid; grid-template-columns: 88px minmax(0, 1fr) 116px; align-items: center; gap: 10px;\n  font-size: 12px; font-variant-numeric: tabular-nums;\n}\n.ekdp-cg-retention-label { color: var(--ekdp-text-secondary); }\n.ekdp-cg-retention-val { color: var(--ekdp-text-muted); font-size: 11.5px; text-align: right; }\n.ekdp-cg-table-head, .ekdp-cg-table-row {\n  display: grid; grid-template-columns: minmax(0, 1.8fr) 74px 86px auto auto; align-items: center; gap: 10px;\n  padding: 9px 14px;\n}\n.ekdp-cg-table-head {\n  font-size: 11.5px; color: var(--ekdp-text-muted);\n  background: color-mix(in srgb, var(--ekdp-bg-secondary) 65%, transparent);\n  border-bottom: 1px solid var(--ekdp-line);\n}\n.ekdp-cg-table-row { border-top: 1px solid var(--ekdp-line); font-size: 12px; }\n.ekdp-cg-table-head + .ekdp-cg-table-row { border-top: 0; }\n.ekdp-cg-cell-main { gap: 2px; min-width: 0; }\n.ekdp-cg-cell-main strong {\n  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12.5px; font-weight: 500;\n  color: var(--ekdp-text);\n}\n.ekdp-cg-cell-main small {\n  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; color: var(--ekdp-text-muted);\n  font-family: var(--ekdp-font-mono);\n}\n.ekdp-cg-cell-num { font-variant-numeric: tabular-nums; color: var(--ekdp-text); }\n.ekdp-cg-cell-idle { font-variant-numeric: tabular-nums; color: var(--ekdp-text-muted); }\n.ekdp-cg-recovery-entry { gap: 12px; padding: 10px 14px; border-top: 1px solid var(--ekdp-line); }\n.ekdp-cg-recovery-entry:first-child { border-top: 0; }\n.ekdp-cg-recovery-main { gap: 3px; min-width: 0; flex: 1 1 auto; }\n.ekdp-cg-recovery-title-line { gap: 6px; }\n.ekdp-cg-recovery-title-line strong { font-size: 12.5px; font-weight: 500; color: var(--ekdp-text); }\n.ekdp-cg-recovery-meta { font-size: 11.5px; color: var(--ekdp-text-muted); overflow-wrap: anywhere; }\n.ekdp-cg-recovery-actions { display: inline-flex; align-items: center; gap: 8px; flex: none; }\n.ekdp-cg-receipt {\n  display: grid; grid-template-columns: auto 62px minmax(88px, 148px) minmax(0, 1fr) auto; align-items: center;\n  gap: 10px; padding: 9px 14px; border-top: 1px solid var(--ekdp-line); font-size: 12px;\n}\n.ekdp-cg-receipt:first-child { border-top: 0; }\n.ekdp-cg-receipt-kind { color: var(--ekdp-text-muted); font-size: 11.5px; }\n.ekdp-cg-receipt-session { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ekdp-text-secondary); }\n.ekdp-cg-receipt-note { color: var(--ekdp-text-muted); line-height: 1.45; overflow-wrap: anywhere; }\n.ekdp-cg-receipt-time { color: var(--ekdp-text-muted); font-size: 11px; font-variant-numeric: tabular-nums; white-space: nowrap; }\n.ekdp-cg-status-toast {\n  margin: 0; padding: 8px 12px; border-radius: var(--ekdp-radius-md); background: var(--ekdp-hover);\n  color: var(--ekdp-text-secondary); font-size: 12px;\n}\n.ekdp-cg-empty-box { padding: 10px 14px; }\n/* Composer toolbar pill */\n.ekdp-cg-pill {\n  display: inline-flex; align-items: center; gap: 5px; height: 26px; max-width: 196px; padding: 0 9px;\n  border: 1px solid var(--ekdp-line); border-radius: 999px; background: var(--ekdp-surface);\n  color: var(--ekdp-text-secondary); font-family: var(--ekdp-font-ui); font-size: 11.5px; font-weight: 500;\n  line-height: 1; cursor: pointer; white-space: nowrap;\n  transition: background 120ms ease, border-color 120ms ease, color 120ms ease;\n}\n.ekdp-cg-pill:hover { background: var(--ekdp-hover); color: var(--ekdp-text); }\n.ekdp-cg-pill:focus-visible { outline: 2px solid var(--ekdp-accent); outline-offset: 1px; }\n.ekdp-cg-pill.is-ok, .ekdp-cg-pill.is-active {\n  border-color: color-mix(in srgb, var(--ekdp-success) 40%, var(--ekdp-line)); color: var(--ekdp-text);\n}\n.ekdp-cg-pill.is-warn { border-color: color-mix(in srgb, var(--ekdp-warning) 45%, var(--ekdp-line)); color: var(--ekdp-text); }\n.ekdp-cg-pill.is-error { border-color: color-mix(in srgb, var(--ekdp-danger) 45%, var(--ekdp-line)); color: var(--ekdp-danger); }\n.ekdp-cg-pill-dot { width: 6px; height: 6px; border-radius: 999px; background: currentColor; opacity: 0.45; flex: none; }\n.ekdp-cg-pill.is-ok .ekdp-cg-pill-dot, .ekdp-cg-pill.is-active .ekdp-cg-pill-dot { background: var(--ekdp-success); opacity: 1; }\n.ekdp-cg-pill.is-warn .ekdp-cg-pill-dot { background: var(--ekdp-warning); opacity: 1; }\n.ekdp-cg-pill.is-error .ekdp-cg-pill-dot { background: var(--ekdp-danger); opacity: 1; }\n.ekdp-cg-pill-text { overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }\n/* Floating session keepalive popover */\n.ekdp-cg-popover {\n  position: fixed; z-index: 9310; width: 296px; max-width: calc(100vw - 24px); max-height: calc(100vh - 24px); overflow-y: auto;\n  padding: 8px; border-radius: 12px; border: 1px solid var(--ekdp-line);\n  background: var(--color-menu-bg, var(--ekdp-surface-elevated)); -webkit-backdrop-filter: blur(14px);\n  backdrop-filter: blur(14px); box-shadow: var(--ekdp-shadow-md); color: var(--ekdp-text);\n  font-family: var(--ekdp-font-ui); font-size: 12.5px; line-height: 1.45; gap: 6px; outline: none;\n  -webkit-app-region: no-drag;\n}\n.ekdp-cg-pop-head { gap: 8px; padding: 2px 6px 8px; border-bottom: 1px solid var(--ekdp-line); }\n.ekdp-cg-pop-head-left { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }\n.ekdp-cg-pop-title { font-size: 12.5px; font-weight: 600; color: var(--ekdp-text); }\n.ekdp-cg-pop-close {\n  width: 24px; height: 24px; border: 0; border-radius: 6px; background: transparent;\n  color: var(--ekdp-text-muted); cursor: pointer; display: inline-flex; align-items: center;\n  justify-content: center; font-size: 15px; line-height: 1;\n}\n.ekdp-cg-pop-close:hover { background: var(--ekdp-hover); color: var(--ekdp-text); }\n.ekdp-cg-pop-options { gap: 2px; }\n.ekdp-cg-pop-item {\n  gap: 8px; width: 100%; padding: 7px 8px; border: 0; border-radius: 7px; background: transparent;\n  color: var(--ekdp-text); font: inherit; text-align: left; cursor: pointer; transition: background 120ms ease;\n}\n.ekdp-cg-pop-item:hover:not(:disabled) { background: var(--ekdp-hover); }\n.ekdp-cg-pop-item[aria-pressed="true"] { background: color-mix(in srgb, var(--ekdp-accent) 13%, transparent); font-weight: 500; }\n.ekdp-cg-pop-item:disabled { opacity: 0.55; cursor: not-allowed; }\n.ekdp-cg-pop-item small { color: var(--ekdp-text-muted); font-size: 11.5px; font-weight: 400; }\n.ekdp-cg-pop-item:focus-visible, .ekdp-cg-pop-close:focus-visible { outline: 2px solid var(--ekdp-accent); outline-offset: -1px; }\n.ekdp-cg-pop-form { gap: 6px; padding: 6px 8px 4px; }\n.ekdp-cg-pop-form-row { display: flex; align-items: center; gap: 6px; width: 100%; }\n.ekdp-cg-pop-form label { font-size: 11.5px; color: var(--ekdp-text-muted); white-space: nowrap; flex: 1 1 auto; }\n.ekdp-cg-pop-form .ekdp-kit-input, .ekdp-cg-pop-form .ekdp-kit-select { height: 28px; flex: 1 1 auto; min-width: 0; font-variant-numeric: tabular-nums; }\n.ekdp-cg-pop-wallet-label { font-size: 11.5px; color: var(--ekdp-text-muted); }\n.ekdp-cg-pop-compaction {\n  gap: 6px; margin: 2px 4px; padding: 8px; border-radius: 8px; border: 1px solid var(--ekdp-line);\n  background: color-mix(in srgb, var(--ekdp-bg-secondary) 60%, transparent);\n}\n.ekdp-cg-pop-note.is-anomaly, .ekdp-cg-receipt-note.is-anomaly { color: var(--ekdp-danger); }\n.ekdp-cg-pop-footer {\n  gap: 5px; padding: 8px 6px 2px; border-top: 1px solid var(--ekdp-line); font-size: 11.5px;\n  color: var(--ekdp-text-muted);\n}\n.ekdp-cg-pop-metrics { display: grid; gap: 4px; margin: 0; }\n.ekdp-cg-pop-meta-row { display: flex; align-items: baseline; gap: 8px; }\n.ekdp-cg-pop-meta-row dt { margin: 0; color: var(--ekdp-text-muted); }\n.ekdp-cg-pop-meta-row dd {\n  margin: 0; color: var(--ekdp-text); font-weight: 500; font-variant-numeric: tabular-nums; text-align: right;\n}\n.ekdp-cg-pop-note { margin: 0; font-size: 11px; color: var(--ekdp-text-muted); line-height: 1.45; }\n.ekdp-cg-pop-note strong { color: var(--ekdp-text); font-weight: 500; }\n.ekdp-cg-pop-error { margin: 2px 6px 0; color: var(--ekdp-danger); font-size: 11.5px; }\n@container (max-width: 560px) {\n  .ekdp-cg-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }\n  .ekdp-cg-kpi:nth-child(3) { border-left: 0; }\n  .ekdp-cg-kpi:nth-child(n + 3) { border-top: 1px solid var(--ekdp-line); }\n  .ekdp-cg-table-head { display: none; }\n  .ekdp-cg-table-row { grid-template-columns: minmax(0, 1fr) auto; row-gap: 4px; }\n  .ekdp-cg-receipt { grid-template-columns: auto minmax(0, 1fr); }\n  .ekdp-cg-receipt-note, .ekdp-cg-receipt-time { grid-column: 1 / -1; }\n  .ekdp-cg-model-row { grid-template-columns: minmax(0, 1fr) auto; }\n  .ekdp-cg-model-row .ekdp-cg-meter { display: none; }\n}\n@media (prefers-reduced-motion: reduce) {\n  .ekdp-cg-pill, .ekdp-cg-pop-item, .ekdp-cg-spark-bar { transition: none; }\n}\n\n.ekdp-cg-root [hidden], .ekdp-cg-popover [hidden] { display: none; }\n.ekdp-cg-reading-status { gap: 8px; padding: 9px 14px; font-size: 12px; color: var(--ekdp-text-muted); }\n.ekdp-cg-reading-status [role="alert"], .ekdp-cg-pop-error [role="alert"] { color: var(--ekdp-danger); }\n.ekdp-cg-num-group .ekdp-kit-input[aria-busy="true"] { background: var(--ekdp-bg-secondary); }\n.ekdp-cg-pop-intro { margin-inline: 6px; }\n.ekdp-cg-pop-form label { display: flex; align-items: center; gap: 6px; min-width: 0; }\n.ekdp-cg-pop-form label input, .ekdp-cg-pop-form label select { flex: 1 1 auto; min-width: 78px; }\n';

// plugins/cache-guard-src/src/ui/dom.js
var PLUGIN_ID = "kimicode-plus.cache-guard";
var STYLE_ATTR = "data-ekdp-cg-style";
var STYLE_VALUE = "renderer";
function createNode(doc, tag, className, text) {
  const node = doc.createElement(tag);
  node.className = className;
  if (text !== void 0) node.textContent = text;
  return node;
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
var styleRefs = globalThis[/* @__PURE__ */ Symbol.for(`${PLUGIN_ID}.styles`)] ??= /* @__PURE__ */ new WeakMap();
function acquireStyles(target) {
  const doc = target.ownerDocument || document;
  const rootNode = target.getRootNode();
  const ShadowRootType = doc.defaultView?.ShadowRoot ?? globalThis.ShadowRoot;
  const root = ShadowRootType && rootNode instanceof ShadowRootType ? rootNode : doc.head;
  if (!root) return () => {
  };
  let entry = styleRefs.get(root);
  if (!entry) {
    const style = doc.createElement("style");
    style.setAttribute(STYLE_ATTR, STYLE_VALUE);
    style.textContent = cache_guard_default;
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
function disposeKitList(list) {
  for (const item of list.splice(0, list.length)) {
    try {
      if (typeof item === "function") item();
      else item?.dispose?.();
    } catch {
    }
  }
}
function createCleanup() {
  const items = /* @__PURE__ */ new Set();
  let closed = false;
  return {
    get closed() {
      return closed;
    },
    add(item) {
      if (!item) return;
      if (closed) {
        disposeKitList([item]);
        return;
      }
      items.add(item);
      return () => {
        if (items.delete(item)) disposeKitList([item]);
      };
    },
    dispose() {
      if (closed) return;
      closed = true;
      const pending = [...items];
      items.clear();
      disposeKitList(pending);
    }
  };
}
function listen(target, type, listener, options) {
  target?.addEventListener?.(type, listener, options);
  return () => target?.removeEventListener?.(type, listener, options);
}

// plugins/cache-guard-src/src/ui/dashboard.js
function createDashboardView(ctx, element, state, actions) {
  const doc = element.ownerDocument || document;
  const kit = ctx.ui?.kit;
  const root = createNode(doc, "div", "ekdp-cg-root ekdp-p-root");
  const stopTheme = bindTheme(ctx, root);
  element.replaceChildren(root);
  const sectionDisposers = {
    header: [],
    banners: [],
    overview: [],
    history: [],
    historyStatus: [],
    retention: [],
    sessions: [],
    recovery: [],
    receipts: [],
    receiptsStatus: []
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
    toastEl
  );
  function renderNotice() {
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
    if (options.onClick) btn.dispose = listen(btn, "click", (event) => {
      if (!btn.disabled) options.onClick(event);
    });
    return btn;
  }
  function makeEmpty(title, description) {
    if (kit?.createEmptyState) {
      return kit.createEmptyState({ title, description });
    }
    const box = createNode(doc, "div", "ekdp-cg-empty-box", description ? `${title}：${description}` : title);
    return box;
  }
  function createNumberControl({ label, range: [min, max], unit, disposers, onCommit }) {
    const wrap = createNode(doc, "div", "ekdp-cg-num-wrap ekdp-p-col");
    const group = createNode(doc, "div", "ekdp-cg-num-group");
    const issue = createNode(doc, "span", "ekdp-cg-field-issue");
    issue.setAttribute("role", "status");
    issue.hidden = true;
    const input = kit?.createInput?.({ type: "number", min, max, step: 1, ariaLabel: label }) ?? createNode(doc, "input", "ekdp-kit-input");
    input.type = "number";
    input.min = String(min);
    input.max = String(max);
    input.step = "1";
    input.setAttribute("aria-label", label);
    input.setAttribute("inputmode", "numeric");
    let focused = false;
    let pending = false;
    let value;
    function validate() {
      const parsed = parseIntInRange(input.value, min, max);
      const invalid = parsed === null;
      issue.textContent = invalid ? `须为 ${min}–${max} 之间的整数` : "";
      issue.hidden = !invalid;
      input.classList.toggle("is-invalid", invalid);
      if (invalid) input.setAttribute("aria-invalid", "true");
      else input.removeAttribute("aria-invalid");
      return parsed;
    }
    function update(next, pendingValue, ready) {
      const finished = pending && pendingValue === void 0;
      value = next;
      pending = pendingValue !== void 0;
      input.disabled = !ready;
      input.readOnly = pending;
      if (pending) input.setAttribute("aria-busy", "true");
      else input.removeAttribute("aria-busy");
      if (!focused || finished) {
        input.value = String(pendingValue ?? value);
        validate();
        issue.textContent = pending ? "保存中…" : "";
        issue.hidden = !pending;
      }
    }
    disposers.push(input, listen(input, "input", validate), listen(input, "focus", () => {
      if (focused) return;
      focused = true;
      actions.beginEdit();
    }), listen(input, "blur", () => {
      if (!focused) return;
      focused = false;
      if (!pending) {
        const parsed = validate();
        if (parsed !== null && parsed !== value) {
          update(value, parsed, true);
          void onCommit(parsed);
        } else {
          update(value, void 0, true);
        }
      }
      actions.endEdit();
    }), listen(input, "keydown", (event) => {
      if (event.isComposing || event.key !== "Enter" && event.key !== "Escape") return;
      event.preventDefault();
      if (event.key === "Escape" && !pending) input.value = String(value);
      input.blur();
    }));
    group.append(input, createNode(doc, "span", "ekdp-cg-unit", unit));
    wrap.append(group, issue);
    return { node: wrap, update };
  }
  function renderHeader() {
    disposeKitList(sectionDisposers.header);
    headerSlot.replaceChildren();
    const head = createNode(doc, "div", "ekdp-cg-header ekdp-p-wrap ekdp-p-between");
    const copy = createNode(doc, "div", "ekdp-cg-header-copy ekdp-p-col");
    const title = createNode(doc, "h2", "ekdp-cg-title", "缓存保活与续跑");
    const sub = createNode(doc, "p", "ekdp-cg-subtitle", "空闲时保留可复用的对话内容，下次接着问。打开输入框旁的「缓存保活」，可以查看或设置当前会话的保活次数和预计用量。");
    copy.append(title, sub);
    const headerActions = createNode(doc, "div", "ekdp-cg-header-actions");
    const refreshBtn = makeButton({
      label: state.refreshing ? "刷新中…" : "刷新数据",
      variant: "secondary",
      size: "sm",
      loading: state.refreshing,
      disabled: state.refreshing,
      onClick: () => actions.refresh()
    });
    if (refreshBtn.dispose) sectionDisposers.header.push(refreshBtn);
    headerActions.append(refreshBtn);
    head.append(copy, headerActions);
    headerSlot.append(head);
  }
  function renderBanners() {
    disposeKitList(sectionDisposers.banners);
    bannersSlot.replaceChildren();
    const stack = createNode(doc, "div", "ekdp-cg-banner-stack ekdp-p-col");
    const issues = Object.entries(state.readings).filter(([key, reading]) => reading.status === "error" && key !== "history" && key !== "receipts").map(([, reading]) => reading.error);
    if (state.error || issues.length) {
      const box = createNode(doc, "div", "ekdp-cg-banner ekdp-cg-banner--error");
      box.setAttribute("role", "alert");
      const copy = createNode(doc, "div", "ekdp-cg-banner-copy ekdp-p-col");
      const strong = doc.createElement("strong");
      strong.textContent = "部分数据或策略操作暂不可用";
      const text = doc.createElement("span");
      text.textContent = [state.error, ...issues].filter(Boolean).join(" · ");
      copy.append(strong, text);
      const retryBtn = makeButton({
        label: "重试",
        variant: "ghost",
        size: "sm",
        onClick: () => actions.refresh()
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
        }
      });
      if (dismissBtn.dispose) sectionDisposers.banners.push(dismissBtn);
      alertBox.append(copy, dismissBtn);
      stack.append(alertBox);
    }
    if (stack.childNodes.length > 0) {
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
    const onChange = (enabled) => void actions.enqueuePolicyPatch({ [key]: { enabled } }, `${message}已${enabled ? "开启" : "关闭"}。`, key, enabled);
    const kitSwitch = kit?.createSwitch?.({ ariaLabel: label, onChange });
    if (kitSwitch?.setChecked && kitSwitch.button) {
      disposers.push(kitSwitch);
      return { node: kitSwitch, update(checked, disabled) {
        kitSwitch.setChecked(checked);
        kitSwitch.button.disabled = disabled;
      } };
    }
    if (kitSwitch?.dispose) disposers.push(kitSwitch);
    const node = makeButton({ label: "", ariaLabel: label, onClick: () => onChange(node.getAttribute("aria-checked") !== "true") });
    const text = node.querySelector(".ekdp-kit-btn-label") ?? node;
    node.setAttribute("role", "switch");
    disposers.push(node);
    return { node, update(checked, disabled) {
      node.setAttribute("aria-checked", String(checked));
      text.textContent = checked ? "已开启" : "已关闭";
      node.disabled = disabled;
    } };
  }
  function renderOverviewSection() {
    disposeKitList(sectionDisposers.overview);
    overviewSlot.replaceChildren();
    const { section, card } = dashboardSection(
      "缓存效率总览",
      "数据来自本机会话记录，只读展示，不改动官方会话文件。"
    );
    if ((!state.readings.summary || state.readings.summary.status === "loading") && !state.summary) {
      const loadingNode = kit?.createLoadingState ? kit.createLoadingState({ label: "正在读取缓存效率与策略数据…" }) : (() => {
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
    const todayNote = todayTotals?.reported === CACHE_NOT_REPORTED ? "供应商未上报缓存字段" : `复用缓存 ${tokenLabel(todayTotals?.inputCacheRead ?? 0)} · 新存 ${tokenLabel(todayTotals?.inputCacheCreation ?? 0)} · 重算 ${tokenLabel(todayTotals?.inputOther ?? 0)}`;
    addKpi("今日缓存命中率", hitRateLabel(todayTotals), todayNote);
    const hourNote = hourTotals?.reported === CACHE_NOT_REPORTED ? "供应商未上报缓存字段" : `复用 ${tokenLabel(hourTotals?.inputCacheRead ?? 0)} · ${hourTotals?.steps ?? 0} 步`;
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
        const pct = model.reported === CACHE_NOT_REPORTED ? 0 : visiblePercent(model.hitRate);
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
          }
        });
        if (toggleBtn.dispose) sectionDisposers.overview.push(toggleBtn);
        list.append(toggleBtn);
      }
      card.append(list);
    }
    overviewSlot.append(section);
  }
  let historyFrame;
  let drawnHistory;
  function renderHistorySection() {
    if (!historyFrame) {
      const { section, head, card: card2 } = dashboardSection(
        "缓存节省与用量趋势",
        "深色表示已复用的 Token。浅色表示新建缓存或重新计算的 Token。"
      );
      const segmented = createNode(doc, "div", "ekdp-cg-segmented ekdp-p-tabs");
      segmented.setAttribute("role", "group");
      segmented.setAttribute("aria-label", "统计时间区间");
      const tabs2 = /* @__PURE__ */ new Map();
      for (const range of HISTORY_RANGES) {
        const tab = createNode(doc, "button", "ekdp-cg-seg-btn ekdp-p-tab", range);
        tab.type = "button";
        permanentDisposers.push(listen(tab, "click", () => actions.chooseRange(range)));
        tabs2.set(range, tab);
        segmented.append(tab);
      }
      const status2 = doc.createElement("div");
      const content = doc.createElement("div");
      head.append(segmented);
      card2.append(status2, content);
      historySlot.append(section);
      historyFrame = { tabs: tabs2, status: status2, content, card: card2 };
    }
    const { tabs, status, content: card } = historyFrame;
    disposeKitList(sectionDisposers.historyStatus);
    for (const [range, tab] of tabs) {
      const selected = range === state.range;
      tab.setAttribute("aria-pressed", String(selected));
      tab.classList.toggle("is-on", selected);
      tab.classList.toggle("is-active", selected);
    }
    renderReadingStatus(status, historyFrame.card, "history", "用量趋势", state.history ? `保留上次读取的 ${state.history.range} 数据。` : "");
    if (drawnHistory === state.history) return;
    drawnHistory = state.history;
    disposeKitList(sectionDisposers.history);
    card.replaceChildren();
    if (!state.history) return;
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
        bar.style.height = `${visiblePercent(total / peak, 4)}%`;
        bar.title = empty ? `${pt.bucket}：无记录` : `${pt.bucket}：命中率 ${hitRateLabel(t)} · 复用缓存 ${tokenLabel(read)} · 新存 ${tokenLabel(creation)} · 重算 ${tokenLabel(other)}`;
        if (!empty && read > 0) {
          const hit = createNode(doc, "span", "ekdp-cg-spark-hit");
          hit.style.height = `${visiblePercent(read / total, 6)}%`;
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
          ["输出", tokenLabel(totals.output)]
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
  }
  const policyForms = /* @__PURE__ */ new Map();
  const formDisposers = [];
  const policyFields = {
    idleKeepAlive: [
      { field: "defaultCount", label: "默认保活次数", description: "单会话手动保活默认次数（1–20 次）；开启受限自动保活时受下方单轮次数上限（≤ 2 次）约束。", range: [1, 20], unit: "次" },
      { field: "minQuotaPercent", label: "最低剩余额度门槛", description: "任一适用订阅窗口剩余额度低于该比例时拒绝自动保活（默认 10%，且不自动动用额外钱包额度）。", range: [0, 100], unit: "%" },
      { field: "autoMinContextTokens", label: "自动保活上下文门槛", description: "仅当会话上下文达到该 Token 数时才允许自动创建受限保活租约（≥ 80000，默认 80000）。", range: [8e4, 2e6], unit: "Token" },
      { field: "autoMaxCount", label: "自动保活单轮次数上限", description: "单轮自动保活租约最多发送的探针次数（严格限制 1–2 次，默认 2 次）。", range: [1, 2], unit: "次" },
      { field: "autoMaxDurationMinutes", label: "自动保活最长时长", description: "单轮自动保活租约的最长有效期（严格限制 1–60 分钟，默认 60 分钟）。", range: [1, 60], unit: "分钟" },
      { field: "autoMaxSessions", label: "同时自动保活会话数上限", description: "仅保护最活跃重上下文的 Top-1 或 Top-2 会话（严格限制 1–2 个，默认 1 个）。", range: [1, 2], unit: "个" }
    ],
    recovery: [
      { field: "intervalSeconds", label: "额度检测间隔", description: "等待恢复的会话按该间隔检测额度（15–3600 秒）。", range: [15, 3600], unit: "秒" }
    ]
  };
  function policyForm(key, { title, hint, label, description }) {
    const { section, head, card } = dashboardSection(title, hint);
    const toggle = policyToggle({ key, label, message: title, disposers: formDisposers });
    const fields = createNode(doc, "div", "ekdp-cg-policy-fields");
    card.append(policyRow(label, description, toggle.node), fields);
    const controls = /* @__PURE__ */ new Map();
    for (const config of policyFields[key]) {
      const fieldKey = `${key}.${config.field}`;
      const control = createNumberControl({ ...config, disposers: formDisposers, onCommit: (next) => actions.enqueuePolicyPatch(
        { [key]: { [config.field]: next } },
        `${config.label}已保存。`,
        fieldKey,
        next
      ) });
      controls.set(config.field, control);
      fields.append(policyRow(config.label, config.description, control.node, true));
    }
    const form = { section, head, card, toggle, fields, controls };
    policyForms.set(key, form);
    return form;
  }
  function updatePolicyForm(key, form) {
    const model = state.policy[key];
    const pending = state.pendingFields.get(key);
    form.toggle.update(Boolean(pending ?? model.enabled), !state.policyReady || pending !== void 0);
    form.fields.hidden = !model.enabled;
    for (const [field, control] of form.controls) {
      control.update(model[field], state.pendingFields.get(`${key}.${field}`), state.policyReady);
    }
  }
  function renderPolicySection() {
    let form = policyForms.get("idleKeepAlive");
    if (!form) {
      form = policyForm("idleKeepAlive", {
        title: "可选受限自动保活策略（默认关闭）",
        hint: "单会话保活可在输入框工具栏独立开启手动租约，不依赖此开关。会话在运行或等待后台子代理时不会发送探针。",
        label: "启用全局空闲缓存保活",
        description: "默认关闭。开启后仅为满足上下文门槛的重会话自动创建单次受限租约（≤2 次、≤60 分钟、Top-1/2、按固定 25 分钟间隔），探针或异常停止均不自动续租。"
      });
      const walletLockBadge = makeBadge("已禁止自动动用", "neutral");
      if (walletLockBadge.dispose) formDisposers.push(walletLockBadge);
      form.fields.append(
        policyRow(
          "额外钱包额度边界",
          "受限自动保活恒不自动动用额外钱包额度（autoAllowWallet 始终关闭）；仅手动单会话租约可按次显式授权。",
          walletLockBadge,
          true
        ),
        createNode(doc, "p", "ekdp-cg-note", "保活探针为只追加短请求（不撤回、不回滚），不再以 400K 累计用量拦截长上下文。首次确认缓存覆盖率低于 50%、输出超 512 Token、触发工具调用或遇到 429 时立即永久停止本轮保活。")
      );
      policySlot.append(form.section);
    }
    updatePolicyForm("idleKeepAlive", form);
  }
  function renderRecoverySection() {
    let form = policyForms.get("recovery");
    if (!form) {
      form = policyForm("recovery", {
        title: "限流后自动续跑",
        hint: "对话遇到限流或额度不足停住时，等额度恢复后自动接着跑。",
        label: "启用限流后自动续跑",
        description: "官方对话在额度恢复后自动继续，自定义服务会按设定间隔重试。"
      });
      form.check = makeButton({ label: "立即检查", variant: "secondary", size: "sm", onClick: actions.runRecoveryCheck });
      form.checkLabel = form.check.querySelector(".ekdp-kit-btn-label") ?? form.check;
      formDisposers.push(form.check);
      form.head.append(form.check);
      form.details = doc.createElement("div");
      form.card.append(form.details);
      recoverySlot.append(form.section);
    }
    updatePolicyForm("recovery", form);
    form.checkLabel.textContent = state.checkingRecovery ? "检查中…" : "立即检查";
    form.check.disabled = state.checkingRecovery || Boolean(state.recoveryBusyKey);
    const signature = JSON.stringify([ctx.activeSessionId?.(), state.policy.recovery.entries, state.checkingRecovery, state.recoveryBusyKey]);
    if (form.signature === signature) return;
    form.signature = signature;
    disposeKitList(sectionDisposers.recovery);
    const card = form.details;
    card.replaceChildren();
    const recovery = state.policy.recovery;
    const activeId = (ctx.activeSessionId?.() || "").trim();
    const entries = Array.isArray(recovery.entries) ? recovery.entries : [];
    const activeWatched = activeId ? entries.find((entry) => {
      const target = parseRecoveryEntryTarget(entry);
      return target.kind === "session" && target.id === activeId;
    }) : null;
    if (activeId) {
      const description = activeWatched ? `已在续跑监听队列中（${RECOVERY_STATUS[activeWatched.status]?.label || activeWatched.status}）` : `会话 ${activeId.slice(0, 16)} 尚未加入 429 自动续跑监听。`;
      const busyKey = `session:${activeId}`;
      const isBusy = state.recoveryBusyKey === busyKey;
      const actionBtn = makeButton({
        label: activeWatched ? "停止监听" : "监听当前会话",
        variant: activeWatched ? "ghost" : "secondary",
        size: "sm",
        loading: isBusy,
        disabled: isBusy || state.checkingRecovery,
        onClick: () => actions.toggleWatchSession(activeId, "session", !activeWatched)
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
        const entryActions = createNode(doc, "div", "ekdp-cg-recovery-actions");
        const entryKey = `${target.kind}:${target.id}`;
        const unwatchBtn = makeButton({
          label: "停止监听",
          variant: "ghost",
          size: "sm",
          loading: state.recoveryBusyKey === entryKey,
          disabled: state.recoveryBusyKey === entryKey || state.checkingRecovery,
          onClick: () => actions.toggleWatchSession(target.id, target.kind, false)
        });
        if (unwatchBtn.dispose) sectionDisposers.recovery.push(unwatchBtn);
        entryActions.append(unwatchBtn);
        row.append(main, entryActions);
        card.append(row);
      }
    }
  }
  function renderRetentionSection() {
    disposeKitList(sectionDisposers.retention);
    retentionSlot.replaceChildren();
    const { section, card } = dashboardSection(
      "缓存有效期参考",
      state.retention?.note || "记录隔多久再发消息时缓存还在，用来参考设置自动保活间隔。"
    );
    const byModel = Array.isArray(state.retention?.byModel) ? state.retention.byModel : [];
    if (state.retentionModel && !byModel.some((item) => item.model === state.retentionModel)) {
      state.retentionModel = "";
    }
    const activeModel = byModel.find((item) => item.model === state.retentionModel);
    const buckets = activeModel?.idleBuckets || state.retention?.idleBuckets || [];
    const row = createNode(doc, "div", "ekdp-cg-row ekdp-p-col is-stacked");
    if (byModel.length > 0) {
      const topBar = createNode(doc, "div", "ekdp-cg-retention-head ekdp-p-row ekdp-p-wrap ekdp-p-between");
      const lbl = createNode(doc, "span", "ekdp-cg-kpi-label", "按模型筛选记录");
      const selectWrap = createNode(doc, "div", "ekdp-cg-retention-select");
      const selectOptions = [
        { value: "", label: "全部模型" },
        ...byModel.map((item) => ({
          value: item.model,
          label: `${item.model}${typeof item.samples === "number" && item.samples > 0 ? `（${item.samples} 次）` : ""}`
        }))
      ];
      const selectEl = kit?.createSelect ? kit.createSelect({
        value: state.retentionModel,
        options: selectOptions,
        ariaLabel: "按模型筛选记录",
        onChange: (value) => {
          state.retentionModel = value;
          renderRetentionSection();
        }
      }) : (() => {
        const el = createNode(doc, "select", "ekdp-kit-select");
        for (const opt of selectOptions) {
          const o = doc.createElement("option");
          o.value = opt.value;
          o.textContent = opt.label;
          el.append(o);
        }
        el.value = state.retentionModel;
        el.dispose = listen(el, "change", () => {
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
        const widthPct = bucket.reported === CACHE_NOT_REPORTED ? 0 : visiblePercent(bucket.hitRate);
        fill.style.width = `${widthPct}%`;
        meter.append(fill);
        const bVal = createNode(doc, "span", "ekdp-cg-retention-val", bucket.reported === CACHE_NOT_REPORTED ? "未上报" : bucket.hitRate === null || bucket.hitRate === void 0 ? "无样本" : `${(Number(bucket.hitRate) * 100).toFixed(0)}%（${bucket.samples || 0} 次）`);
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
      "“距上次请求”仅统计主代理模型请求，子代理活动不会重置空闲时长。"
    );
    if (state.sessions.length === 0) {
      const empty = makeEmpty("还没有对话缓存记录", "正常开始一段对话后，每个对话的缓存命中和空闲时长就会显示在这里。");
      if (empty.dispose) sectionDisposers.sessions.push(empty);
      card.append(empty);
      sessionsSlot.append(section);
      return;
    }
    const watchedIds = new Set(
      (state.policy.recovery.entries || []).map(parseRecoveryEntryTarget).filter((item) => item.kind === "session").map((item) => item.id)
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
      const badge = row.blocked ? makeBadge("阻塞等待中", "warning") : row.openBackground > 0 ? makeBadge(`${row.openBackground} 个后台子代理`, "info") : makeBadge("空闲", "neutral");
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
        onClick: () => actions.toggleWatchSession(row.sessionId, "session", !isWatched)
      });
      if (watchBtn.dispose) sectionDisposers.sessions.push(watchBtn);
      actionCell.append(watchBtn);
      tr.append(main, rate, idle, stateCell, actionCell);
      table.append(tr);
    }
    card.append(table);
    sessionsSlot.append(section);
  }
  function renderReadingStatus(slot, card, key, label, retainedNote) {
    const stateOfReading = state.readings[key] ?? { status: "loading" };
    slot.replaceChildren();
    card.setAttribute("aria-busy", String(stateOfReading.status === "loading"));
    if (stateOfReading.status === "ready") return;
    const status = createNode(doc, "div", "ekdp-cg-reading-status ekdp-p-row ekdp-p-wrap ekdp-p-between");
    const copy = createNode(doc, "span", "", stateOfReading.status === "loading" ? `正在读取${label}…` : [`${label}读取失败`, stateOfReading.error, retainedNote].filter(Boolean).join(" · "));
    copy.setAttribute("role", stateOfReading.status === "error" ? "alert" : "status");
    status.append(copy);
    if (stateOfReading.status === "error") {
      const retry = makeButton({ label: "重试", ariaLabel: `重试读取${label}`, variant: "ghost", size: "sm", onClick: () => actions.retry(key) });
      sectionDisposers[`${key}Status`].push(retry);
      status.append(retry);
    }
    slot.append(status);
  }
  function renderReceiptsSection() {
    disposeKitList(sectionDisposers.receipts);
    disposeKitList(sectionDisposers.receiptsStatus);
    receiptsSlot.replaceChildren();
    const { section, card } = dashboardSection(
      "保活与续跑记录",
      "记录每次自动保活是否保住缓存，以及限流恢复后自动续跑的执行结果。"
    );
    const status = doc.createElement("div");
    card.append(status);
    const readingStatus = state.readings.receipts?.status;
    renderReadingStatus(status, card, "receipts", "保活与续跑记录", state.receipts.length ? "保留上次读取的记录。" : "");
    if (state.receipts.length === 0 && readingStatus === "ready") {
      const empty = makeEmpty("还没有保活或续跑记录", "开启上面的缓存保活或限流后自动续跑，每次自动执行的结果会实时显示在这里。");
      if (empty.dispose) sectionDisposers.receipts.push(empty);
      card.append(empty);
    } else if (state.receipts.length > 0) {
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
        const detailText = [
          receipt.note,
          receiptUsage(receipt),
          receipt.anomaly && !receipt.anomalyReason ? "异常标记" : "",
          receipt.turnId ? `Turn ${String(receipt.turnId).slice(0, 12)}` : ""
        ].filter(Boolean).join(" · ");
        const noteEl = createNode(doc, "span", `ekdp-cg-receipt-note${receipt.anomaly ? " is-anomaly" : ""}`, detailText);
        const timeEl = createNode(doc, "span", "ekdp-cg-receipt-time", formatShortTime(receipt.at));
        row.append(badge, kindEl, sessionEl, noteEl, timeEl);
        if (receipt.anomaly) {
          const anomalyLabel = stopReasonLabel(receipt.anomalyReason);
          if (anomalyLabel && !detailText.includes(anomalyLabel)) {
            noteEl.textContent = [detailText, `异常：${anomalyLabel}`].filter(Boolean).join(" · ");
          }
        }
        list.append(row);
      }
      card.append(list);
    }
    receiptsSlot.append(section);
  }
  const sections = {
    header: renderHeader,
    banners: renderBanners,
    summary: renderOverviewSection,
    history: renderHistorySection,
    policy: renderPolicySection,
    recovery: renderRecoverySection,
    retention: renderRetentionSection,
    sessions: renderSessionsSection,
    receipts: renderReceiptsSection,
    notice: renderNotice
  };
  return {
    root,
    render(keys) {
      for (const key of keys) sections[key]();
    },
    dispose() {
      for (const disposers of Object.values(sectionDisposers)) disposeKitList(disposers);
      disposeKitList(formDisposers);
      disposeKitList(permanentDisposers);
      root.remove();
    }
  };
}

// plugins/cache-guard-src/src/state/dashboard.js
var allReadings = Object.keys(readings);
var policySections = ["policy", "recovery", "sessions"];
function createDashboard(ctx, element) {
  const doc = element.ownerDocument || document;
  const lifecycle = createCleanup();
  const pendingReads = /* @__PURE__ */ new Map();
  const scheduledReads = /* @__PURE__ */ new Map();
  const lastReadAt = /* @__PURE__ */ new Map();
  const pendingDraws = /* @__PURE__ */ new Set();
  const signatures = /* @__PURE__ */ new Map();
  let drawTimer;
  let refreshTimer;
  let manualRefresh = false;
  let requestedRefresh = false;
  let intersecting = null;
  let wasVisible = false;
  let policyVersion = 0;
  let recoveryVersion = 0;
  let policyTail = Promise.resolve();
  let policyPending = 0;
  const writes = new AbortController();
  const isVisible = () => doc.visibilityState !== "hidden" && (intersecting ?? !element.closest?.("[hidden]"));
  const state = {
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
    readings: {},
    policy: normalizePolicy(),
    policyReady: false,
    pendingFields: /* @__PURE__ */ new Map(),
    editingCount: 0,
    checkingRecovery: false,
    recoveryBusyKey: ""
  };
  function queueDraw(...sections) {
    for (const section of sections) pendingDraws.add(section);
    if (lifecycle.closed || state.editingCount || !isVisible() || drawTimer !== void 0 || !pendingDraws.size) return;
    drawTimer = setTimeout(() => {
      drawTimer = void 0;
      if (lifecycle.closed || state.editingCount || !isVisible()) return;
      const sections2 = [...pendingDraws];
      pendingDraws.clear();
      view.render(sections2);
    }, 0);
  }
  function beginEdit() {
    state.editingCount += 1;
  }
  function endEdit() {
    state.editingCount = Math.max(0, state.editingCount - 1);
    queueDraw();
    scheduleRefresh();
  }
  const view = createDashboardView(ctx, element, state, {
    refresh: () => requestRefresh(true),
    beginEdit,
    endEdit,
    enqueuePolicyPatch,
    runRecoveryCheck,
    toggleWatchSession,
    chooseRange(range) {
      if (range === state.range) return;
      state.range = range;
      retry("history");
    },
    retry
  });
  lifecycle.add(view.dispose);
  lifecycle.add(() => {
    clearTimeout(drawTimer);
    clearTimeout(refreshTimer);
    for (const [key, read] of pendingReads) {
      pendingReads.delete(key);
      read.controller.abort();
    }
    writes.abort();
  });
  function updateRecovery(raw) {
    if (!raw || typeof raw !== "object") return;
    const next = normalizePolicy({ recovery: raw }, state.policy).recovery;
    if (JSON.stringify(state.policy.recovery) === JSON.stringify(next)) return;
    state.policy = { ...state.policy, recovery: next };
    queueDraw("recovery", "sessions");
  }
  function updatePolicy(raw, preserveRecovery = false) {
    if (!raw || typeof raw !== "object") return;
    const previous = state.policy;
    state.policy = normalizePolicy(raw, previous);
    if (preserveRecovery) state.policy.recovery = previous.recovery;
    if (!state.policyReady || JSON.stringify(previous) !== JSON.stringify(state.policy)) queueDraw(...policySections);
    state.policyReady = true;
  }
  function invalidate(key) {
    const read = pendingReads.get(key);
    if (!read) return;
    pendingReads.delete(key);
    read.controller.abort();
  }
  function queueRead(key, fresh = false) {
    if (lifecycle.closed) return;
    if (fresh) invalidate(key);
    const due = fresh ? 0 : Math.max(Date.now() + 120, (lastReadAt.get(key) ?? 0) + (readings[key].delay ?? 0));
    scheduledReads.set(key, Math.min(scheduledReads.get(key) ?? Infinity, due));
    scheduleRefresh();
  }
  function requestRefresh(manual = false) {
    requestedRefresh = true;
    manualRefresh ||= manual;
    scheduleRefresh();
  }
  function scheduleRefresh() {
    clearTimeout(refreshTimer);
    refreshTimer = void 0;
    if (lifecycle.closed || state.editingCount || !isVisible() || !requestedRefresh && scheduledReads.size === 0) return;
    const delay = requestedRefresh ? 0 : Math.max(0, Math.min(...scheduledReads.values()) - Date.now());
    refreshTimer = setTimeout(flushRefresh, delay);
  }
  function flushRefresh() {
    refreshTimer = void 0;
    if (lifecycle.closed || state.editingCount || !isVisible()) return;
    if (requestedRefresh) {
      const manual = manualRefresh;
      requestedRefresh = false;
      manualRefresh = false;
      scheduledReads.clear();
      void refreshAll(manual);
    } else {
      const now = Date.now();
      for (const [key, due] of scheduledReads) {
        if (due > now) continue;
        scheduledReads.delete(key);
        void load(key);
      }
    }
    scheduleRefresh();
  }
  function retry(key) {
    queueRead(key, true);
    state.readings[key] = { status: "loading" };
    queueDraw(key);
  }
  function load(key) {
    const existing = pendingReads.get(key);
    if (existing) return existing.promise;
    const config = readings[key];
    const params = key === "history" ? { range: state.range } : config.params;
    const read = { controller: new AbortController() };
    const policyAtStart = policyVersion;
    const recoveryAtStart = recoveryVersion;
    lastReadAt.set(key, Date.now());
    if (state.readings[key]?.status !== "ready" || key === "history" && state.history?.range !== state.range) {
      state.readings[key] = { status: "loading" };
      queueDraw(key, "banners");
    }
    const isCurrent = () => pendingReads.get(key) === read && !lifecycle.closed;
    read.promise = timedRead(ctx, config.action, params, read.controller).then((value) => {
      if (!isCurrent()) return;
      if (key === "policy") {
        if (!policyPending && policyAtStart === policyVersion) updatePolicy(value, recoveryAtStart !== recoveryVersion);
      } else if (key === "recovery") {
        if (recoveryAtStart === recoveryVersion && !state.checkingRecovery && !state.recoveryBusyKey) {
          recoveryVersion += 1;
          updateRecovery(value);
        }
      } else {
        const next = key === "history" && value && typeof value === "object" ? { ...value, range: params.range } : Array.isArray(state[key]) ? Array.isArray(value) ? value : [] : value ?? null;
        const signature = JSON.stringify(next);
        if (signature !== signatures.get(key)) {
          signatures.set(key, signature);
          state[key] = next;
          queueDraw(key);
        }
      }
      if (state.readings[key]?.status !== "ready") {
        state.readings[key] = { status: "ready" };
        queueDraw(key, "banners");
      }
    }).catch((cause) => {
      if (!isCurrent()) return;
      state.readings[key] = { status: "error", error: errorText(cause) };
      queueDraw(key, "banners");
    }).finally(() => {
      if (isCurrent()) pendingReads.delete(key);
    });
    pendingReads.set(key, read);
    return read.promise;
  }
  let refreshVersion = 0;
  async function refreshAll(manual) {
    const generation = ++refreshVersion;
    state.refreshing ||= manual;
    if (manual) state.error = "";
    queueDraw("header", "banners");
    await Promise.all(allReadings.map(load));
    if (lifecycle.closed || generation !== refreshVersion) return;
    if (state.refreshing && allReadings.every((key) => state.readings[key]?.status === "ready")) state.notice = "数据已刷新。";
    state.refreshing = false;
    queueDraw("header", "banners", "notice");
  }
  function enqueuePolicyPatch(patch, successMessage, field, proposedValue) {
    if (lifecycle.closed || !state.policyReady) return Promise.resolve();
    state.error = "";
    state.notice = "";
    policyPending += 1;
    policyVersion += 1;
    if (patch.recovery) recoveryVersion += 1;
    if (field) state.pendingFields.set(field, proposedValue);
    queueDraw(...policySections, "banners", "notice");
    const run = async () => {
      try {
        const recoveryAtStart = recoveryVersion;
        const saved = await coreRequest(ctx, "automation.set", patch, writes.signal);
        if (lifecycle.closed) return;
        const key = Object.keys(patch)[0];
        if (!saved?.[key] || typeof saved[key] !== "object") throw new Error("核心没有返回已保存的策略。");
        const accepted = key === "recovery" && recoveryAtStart !== recoveryVersion ? { ...saved.recovery, entries: state.policy.recovery.entries } : saved[key];
        updatePolicy({ [key]: accepted });
        state.notice = successMessage;
      } catch (cause) {
        if (lifecycle.closed) return;
        state.error = `保存策略失败：${errorText(cause)}`;
        queueRead("policy", true);
        if (patch.recovery) queueRead("recovery", true);
      } finally {
        policyPending -= 1;
        if (field) state.pendingFields.delete(field);
        queueDraw(...policySections, "banners", "notice");
      }
    };
    policyTail = policyTail.then(run);
    return policyTail;
  }
  async function recoveryAction(action, params, message) {
    state.error = "";
    state.notice = "";
    recoveryVersion += 1;
    queueDraw("banners", "notice", "recovery", "sessions");
    try {
      const next = await coreRequest(ctx, action, params, writes.signal);
      if (lifecycle.closed) return;
      recoveryVersion += 1;
      updateRecovery(next);
      state.notice = message;
      if (action === "recovery.check") receiptChanged();
    } catch (cause) {
      if (!lifecycle.closed) state.error = `续跑操作失败：${errorText(cause)}`;
    } finally {
      state.checkingRecovery = false;
      state.recoveryBusyKey = "";
      queueDraw("banners", "notice", "recovery", "sessions");
    }
  }
  function runRecoveryCheck() {
    if (lifecycle.closed || state.checkingRecovery || state.recoveryBusyKey) return;
    state.checkingRecovery = true;
    void recoveryAction("recovery.check", void 0, "已执行额度恢复检查。");
  }
  function toggleWatchSession(id, kind, watch) {
    if (lifecycle.closed || !id || state.checkingRecovery || state.recoveryBusyKey) return;
    state.recoveryBusyKey = `${kind}:${id}`;
    void recoveryAction(watch ? "recovery.watch" : "recovery.unwatch", { id, kind }, watch ? "已加入限流自动续跑监听。" : "已停止监听该会话。");
  }
  function receiptChanged() {
    invalidate("receipts");
    queueRead("receipts");
  }
  lifecycle.add(subscribe(ctx, "cache", (event) => {
    for (const key of cacheChanges(event)) {
      if (key === "receipts") receiptChanged();
      else queueRead(key);
    }
  }));
  lifecycle.add(subscribe(ctx, "automation", (event) => {
    if (lifecycle.closed) return;
    if (isPolicyEvent(event) && !policyPending) {
      policyVersion += 1;
      if (event.recovery) recoveryVersion += 1;
      updatePolicy(event);
    }
    if (event?.kind) receiptChanged();
  }));
  lifecycle.add(subscribe(ctx, "keepalive", (event) => {
    if (lifecycle.closed) return;
    if (event?.type === "keepalive.alert" && event.message) {
      state.keepAliveAlert = String(event.message);
      queueDraw("banners");
    } else if (event?.type === "keepalive.reset") {
      invalidate("summary", "sessions", "receipts");
      requestRefresh();
    }
  }));
  lifecycle.add(subscribe(ctx, "recovery", (event) => {
    if (lifecycle.closed || !event || typeof event !== "object") return;
    if (("entries" in event || "enabled" in event) && !policyPending && !state.checkingRecovery && !state.recoveryBusyKey) {
      recoveryVersion += 1;
      updateRecovery(event);
    }
  }));
  lifecycle.add(listen(globalThis, "ekd:active-session", () => queueDraw("recovery")));
  lifecycle.add(listen(globalThis, "ekd:account-switched", () => {
    if (lifecycle.closed) return;
    invalidate("summary", "sessions", "receipts", "recovery");
    requestRefresh();
  }));
  function checkVisibility() {
    if (!isVisible()) {
      wasVisible = false;
      clearTimeout(refreshTimer);
      refreshTimer = void 0;
      return;
    }
    if (!wasVisible) {
      wasVisible = true;
      requestRefresh();
    }
    queueDraw();
  }
  lifecycle.add(listen(doc, "visibilitychange", checkVisibility));
  const Observer = doc.defaultView?.IntersectionObserver ?? globalThis.IntersectionObserver;
  if (Observer) {
    const observer = new Observer((entries) => {
      intersecting = entries.some((entry) => entry.isIntersecting);
      checkVisibility();
    });
    observer.observe(view.root);
    lifecycle.add(() => observer.disconnect());
  }
  view.render(["header", "banners", "summary", "history", "policy", "recovery", "retention", "sessions", "receipts", "notice"]);
  checkVisibility();
  return lifecycle.dispose;
}

// plugins/cache-guard-src/src/services/keepalive.js
var VIEW_TTL_MS = 1e4;
var VIEW_CAPACITY = 64;
function createKeepAliveService(ctx) {
  const views = /* @__PURE__ */ new Map();
  const reads = /* @__PURE__ */ new Map();
  const writes = /* @__PURE__ */ new Set();
  const writeGenerations = /* @__PURE__ */ new Map();
  let writeSeq = 0;
  let disposed = false;
  function prune(now) {
    for (const [id, entry] of views) {
      if (now - entry.fetchedAt >= VIEW_TTL_MS) views.delete(id);
    }
  }
  function publish(id, view) {
    if (disposed || !id || !view || typeof view !== "object" || view.sessionId && view.sessionId !== id) return;
    const now = Date.now();
    prune(now);
    views.delete(id);
    views.set(id, { view, fetchedAt: now });
    if (views.size > VIEW_CAPACITY) views.delete(views.keys().next().value);
    return view;
  }
  function peek(id) {
    prune(Date.now());
    return views.get(id)?.view;
  }
  function acceptLive(id, view) {
    const accepted = publish(id, view);
    if (accepted) {
      const pending = reads.get(id);
      if (pending) {
        reads.delete(id);
        pending.controller.abort();
      }
    }
    return accepted;
  }
  function read(id, force = false) {
    if (disposed || !id) return Promise.resolve();
    const cached = peek(id);
    if (!force && cached) return Promise.resolve(cached);
    if (reads.has(id)) return reads.get(id).promise;
    const request = { controller: new AbortController() };
    request.promise = timedRead(ctx, "keepalive.session.get", { id }, request.controller).then((view) => {
      if (reads.get(id) !== request) return peek(id);
      const accepted = publish(id, view);
      if (!accepted) throw new Error("核心没有返回当前会话的保活状态。");
      return accepted;
    }, (cause) => {
      if (reads.get(id) !== request) return peek(id);
      throw cause;
    }).finally(() => {
      if (reads.get(id) === request) reads.delete(id);
    });
    reads.set(id, request);
    return request.promise;
  }
  async function setMode(id, mode, options) {
    const controller = new AbortController();
    const gen = ++writeSeq;
    writeGenerations.delete(id);
    writeGenerations.set(id, gen);
    if (writeGenerations.size > VIEW_CAPACITY * 4) writeGenerations.delete(writeGenerations.keys().next().value);
    writes.add(controller);
    try {
      const opts = typeof options === "number" ? { targetCount: options } : options && typeof options === "object" ? options : {};
      const payload = { id, mode };
      if (opts.targetCount !== void 0) payload.targetCount = opts.targetCount;
      if (opts.durationMinutes !== void 0) payload.durationMinutes = opts.durationMinutes;
      if (opts.untilAt !== void 0 && opts.untilAt !== "") payload.untilAt = opts.untilAt;
      if (opts.allowWallet !== void 0) payload.allowWallet = Boolean(opts.allowWallet);
      const previous = views.get(id);
      const view = await coreRequest(ctx, "keepalive.session.set", payload, controller.signal);
      if (disposed || writeGenerations.get(id) !== gen) return peek(id);
      const latest = views.get(id);
      if (latest && latest !== previous && matchesKeepAliveLeaseView(latest.view, view, payload)) {
        return latest.view;
      }
      return acceptLive(id, view);
    } finally {
      writes.delete(controller);
    }
  }
  async function compact(id) {
    if (disposed || !id) throw new Error("缺少会话 ID");
    const controller = new AbortController();
    writes.add(controller);
    try {
      return await coreRequest(ctx, "sessions.compact", { id }, controller.signal);
    } finally {
      writes.delete(controller);
    }
  }
  function invalidateAll() {
    for (const { controller } of reads.values()) controller.abort();
    reads.clear();
    views.clear();
  }
  return { peek, read, acceptLive, invalidateAll, setMode, compact, isLoading: (id) => reads.has(id), dispose() {
    if (disposed) return;
    disposed = true;
    for (const { controller } of reads.values()) controller.abort();
    for (const controller of writes) controller.abort();
    reads.clear();
    writes.clear();
    writeGenerations.clear();
    views.clear();
  } };
}

// plugins/cache-guard-src/src/ui/session-popover.js
function positionPopover(menuEl, anchorEl, win) {
  const winW = win.innerWidth || 1024;
  const winH = win.innerHeight || 768;
  const menuW = Math.min(296, Math.max(220, winW - 24));
  const measuredH = menuEl.getBoundingClientRect().height || menuEl.offsetHeight || 0;
  const menuH = measuredH > 0 ? measuredH : 310;
  if (anchorEl && anchorEl.isConnected) {
    const rect = anchorEl.getBoundingClientRect();
    if (rect.width > 0 || rect.height > 0) {
      let left2 = rect.right - menuW;
      if (left2 < 12) left2 = Math.min(rect.left, Math.max(12, winW - menuW - 12));
      if (left2 + menuW > winW - 12) left2 = Math.max(12, winW - menuW - 12);
      let top2 = rect.top - menuH - 8;
      if (top2 < 12 && rect.bottom + 8 + menuH <= winH - 12) {
        top2 = rect.bottom + 8;
      }
      if (top2 < 12) top2 = 12;
      if (top2 + menuH > winH - 12) top2 = Math.max(12, winH - menuH - 12);
      menuEl.style.left = `${Math.round(left2)}px`;
      menuEl.style.top = `${Math.round(top2)}px`;
      return;
    }
  }
  const left = Math.max(12, Math.round((winW - menuW) / 2));
  const top = Math.max(12, Math.round((winH - menuH) / 2));
  menuEl.style.left = `${left}px`;
  menuEl.style.top = `${top}px`;
}
function mountSessionPopover(ctx, container, state, actions) {
  const doc = container.ownerDocument || document;
  const win = doc.defaultView ?? globalThis;
  const kit = ctx.ui?.kit;
  const disposers = [];
  const detailDisposers = [];
  const menu = createNode(doc, "div", "ekdp-cg-popover ekdp-p-col");
  menu.setAttribute("role", "dialog");
  menu.setAttribute("aria-label", "当前会话缓存保活设置");
  menu.tabIndex = -1;
  disposers.push(acquireStyles(container), bindTheme(ctx, menu));
  function button(label2, className, onClick) {
    const node = createNode(doc, "button", className, label2);
    node.type = "button";
    if (onClick) disposers.push(listen(node, "click", onClick));
    return node;
  }
  const header = createNode(doc, "div", "ekdp-cg-pop-head ekdp-p-row ekdp-p-between");
  const title = createNode(doc, "div", "ekdp-cg-pop-head-left");
  const badgeSlot = doc.createElement("span");
  title.append(createNode(doc, "strong", "ekdp-cg-pop-title", "缓存保活"), badgeSlot);
  const close = button("×", "ekdp-cg-pop-close", () => actions.close(true));
  close.setAttribute("aria-label", "关闭弹窗");
  header.append(title, close);
  const intro = createNode(doc, "p", "ekdp-cg-pop-note ekdp-cg-pop-intro");
  const status = createNode(doc, "p", "ekdp-cg-pop-note ekdp-cg-pop-intro");
  status.setAttribute("role", "status");
  const options = createNode(doc, "div", "ekdp-cg-pop-options ekdp-p-col");
  options.setAttribute("role", "group");
  options.setAttribute("aria-label", "会话保活策略");
  const choices = {};
  for (const [mode, label2] of [["default", "跟随全局"], ["off", "关闭此会话"], ["count", "指定次数"]]) {
    const node = button(void 0, "ekdp-cg-pop-item ekdp-p-row ekdp-p-between", () => {
      if (state.saving) return;
      if (mode !== "count") {
        actions.applyMode(mode);
        return;
      }
      if (!state.customizing) {
        state.countDraft = String(state.view.mode === "count" ? state.view.targetCount : state.view.globalCount || 2);
        state.durationDraft = String(DEFAULT_LEASE_DURATION_MINUTES);
        state.allowWalletDraft = false;
      }
      state.customizing = !state.customizing;
      state.error = "";
      state.message = "";
      render();
      if (state.customizing) count.focus?.();
    });
    const detail = doc.createElement("small");
    node.append(createNode(doc, "span", "", label2), detail);
    options.append(node);
    choices[mode] = { node, detail };
  }
  const form = createNode(doc, "form", "ekdp-cg-pop-form ekdp-p-col");
  form.noValidate = true;
  const countRow = createNode(doc, "div", "ekdp-cg-pop-form-row ekdp-p-row");
  const label = createNode(doc, "label", "", "保活次数");
  const count = kit?.createInput?.({ type: "number", min: 1, max: 20, step: 1, ariaLabel: "保活次数" }) ?? createNode(doc, "input", "ekdp-kit-input");
  count.type = "number";
  count.min = "1";
  count.max = "20";
  count.step = "1";
  count.setAttribute("inputmode", "numeric");
  count.setAttribute("aria-label", "保活次数");
  const save = button("保存", "ekdp-kit-btn ekdp-kit-btn--primary ekdp-kit-btn--sm");
  save.type = "submit";
  label.append(count);
  countRow.append(label, save);
  const durationRow = createNode(doc, "div", "ekdp-cg-pop-form-row ekdp-p-row");
  const durationLabel = createNode(doc, "label", "", "租约时长");
  const durationOptions = LEASE_DURATION_OPTIONS.map((mins) => ({
    value: String(mins),
    label: mins >= 60 && mins % 60 === 0 ? `${mins / 60} 小时（${mins} 分钟）` : `${mins} 分钟`
  }));
  const duration = createNode(doc, "select", "ekdp-kit-select");
  duration.setAttribute("aria-label", "保活时长");
  for (const opt of durationOptions) {
    const o = doc.createElement("option");
    o.value = opt.value;
    o.textContent = opt.label;
    duration.append(o);
  }
  durationLabel.append(duration);
  durationRow.append(durationLabel);
  const walletRow = createNode(doc, "div", "ekdp-cg-pop-form-row ekdp-p-row ekdp-p-between");
  const walletLabel = createNode(doc, "span", "ekdp-cg-pop-wallet-label", "允许动用额外钱包额度");
  const walletSwitch = button("未授权", "ekdp-kit-btn ekdp-kit-btn--ghost ekdp-kit-btn--sm", () => {
    if (state.saving) return;
    state.allowWalletDraft = !state.allowWalletDraft;
    render();
  });
  walletSwitch.setAttribute("role", "switch");
  walletSwitch.setAttribute("aria-label", "允许动用额外钱包额度");
  walletSwitch.setAttribute("aria-checked", "false");
  walletRow.append(walletLabel, walletSwitch);
  form.append(countRow, durationRow, walletRow);
  options.append(form);
  disposers.push(
    count,
    duration,
    listen(count, "input", () => {
      state.countDraft = count.value;
    }),
    listen(duration, "change", () => {
      state.durationDraft = duration.value;
    }),
    listen(form, "submit", (event) => {
      event.preventDefault();
      if (state.saving || !state.customizing) return;
      const parsed = parseIntInRange(state.countDraft, 1, 20);
      if (parsed === null) {
        state.error = "保活次数须为 1–20 次";
        render();
        count.focus?.();
        return;
      }
      const parsedDuration = parseIntInRange(state.durationDraft, 1, 1440) ?? DEFAULT_LEASE_DURATION_MINUTES;
      actions.applyMode("count", {
        targetCount: parsed,
        durationMinutes: parsedDuration,
        allowWallet: Boolean(state.allowWalletDraft)
      });
    })
  );
  const compactionBox = createNode(doc, "div", "ekdp-cg-pop-compaction ekdp-p-col");
  const compactionHint = createNode(
    doc,
    "p",
    "ekdp-cg-pop-note",
    "重上下文长离或切号前，可先手动压缩以降低冷启动与后续读缓存消耗"
  );
  const compactionMeta = createNode(doc, "p", "ekdp-cg-pop-note");
  const compactBtn = button("手动压缩上下文", "ekdp-kit-btn ekdp-kit-btn--secondary ekdp-kit-btn--sm", () => {
    if (state.compacting || state.saving || state.view?.inFlight) return;
    actions.compact?.();
  });
  compactionBox.append(compactionHint, compactionMeta, compactBtn);
  compactionBox.hidden = true;
  const footer = createNode(doc, "div", "ekdp-cg-pop-footer ekdp-p-col");
  const alert = createNode(doc, "div", "ekdp-cg-pop-error");
  const error = createNode(doc, "p", "ekdp-cg-pop-note");
  error.setAttribute("role", "alert");
  const retry = button("重试读取", "ekdp-kit-btn ekdp-kit-btn--ghost ekdp-kit-btn--sm", actions.retry);
  alert.append(error, retry);
  menu.append(header, intro, status, options, compactionBox, footer, alert);
  container.append(menu);
  function reposition() {
    if (menu.isConnected) positionPopover(menu, state.anchor, win);
  }
  function renderDetails(view) {
    disposeKitList(detailDisposers);
    badgeSlot.replaceChildren();
    footer.replaceChildren();
    footer.hidden = !view;
    if (!view) return;
    const badge = kit?.createBadge?.({ label: view.statusLabel || "未启用", tone: mapKeepAliveToneToBadgeTone(view.statusTone) }) ?? createNode(doc, "span", "ekdp-kit-badge", view.statusLabel || "未启用");
    detailDisposers.push(badge);
    badgeSlot.append(badge);
    const stopText = stopReasonLabel(view.stoppedReason);
    if (view.stoppedReason === "quota_low") {
      footer.append(createNode(doc, "p", "ekdp-cg-pop-note", `暂无可用于保活的额度。${view.stoppedDetail || stopText || "额度恢复后会重新检查。"}`));
    } else if (view.stoppedReason || view.stoppedDetail) {
      const text = view.stoppedDetail && stopText && !view.stoppedDetail.includes(stopText) ? `${stopText} · ${view.stoppedDetail}` : view.stoppedDetail || stopText;
      footer.append(createNode(doc, "p", `ekdp-cg-pop-note${view.anomaly ? " is-anomaly" : ""}`, text));
    }
    if (!view.globalEnabled && view.mode === "default" && !view.stoppedReason) {
      footer.append(createNode(doc, "p", "ekdp-cg-pop-note", "当前跟随全局（全局自动保活已关闭）；可直接选择「指定次数」独立开启本会话保活租约，不依赖全局开关。"));
    }
    const hasMetrics = Boolean(
      view.effectiveEnabled || view.leaseId || view.untilAt || view.anchorSource || view.walletStatus || view.stoppedReason || view.lastCoverage !== null && view.lastCoverage !== void 0 || view.lastOutputTokens !== null && view.lastOutputTokens !== void 0
    );
    if (hasMetrics) {
      const metrics = createNode(doc, "dl", "ekdp-cg-pop-metrics");
      const addMetric = (labelText, value) => {
        const row = createNode(doc, "div", "ekdp-cg-pop-meta-row ekdp-p-between");
        row.append(createNode(doc, "dt", "", labelText), createNode(doc, "dd", "", value));
        metrics.append(row);
      };
      if (view.leaseId) addMetric("租约 ID", view.leaseId);
      if (view.leaseSource) addMetric("租约来源", leaseSourceLabel(view.leaseSource));
      if (view.untilAt) addMetric("租约截止", formatShortTime(view.untilAt) || view.untilAt);
      if (view.effectiveEnabled) {
        const remaining = view.remainingCount ?? Math.max(0, (view.effectiveLimit ?? 0) - (view.usedCount ?? 0));
        addMetric("剩余次数", `${remaining} / ${view.effectiveLimit ?? 0} 次`);
        const interval = view.policy?.intervalMinutes;
        const nextCheck = formatShortTime(view.nextAt);
        if (view.inFlight) addMetric("下次检查", "正在核对本次请求");
        else if (nextCheck) addMetric("下次检查", nextCheck);
        else if (view.state !== "stopped" && interval > 0) addMetric("下次检查", `空闲后检查 · 保活间隔 ${interval} 分钟`);
        else if (view.stoppedReason === "quota_low") addMetric("下次检查", "等待额度恢复");
      }
      if (view.anchorSource) addMetric("时间锚点", anchorSourceLabel(view.anchorSource));
      if (view.walletStatus) addMetric("钱包状态", walletStatusLabel(view.walletStatus, view.allowWallet));
      if (view.lastCoverage !== null && view.lastCoverage !== void 0 && Number.isFinite(Number(view.lastCoverage))) {
        addMetric("最近探针覆盖率", `${(Number(view.lastCoverage) * 100).toFixed(1)}%`);
      }
      if (view.lastOutputTokens !== null && view.lastOutputTokens !== void 0 && Number.isFinite(Number(view.lastOutputTokens))) {
        addMetric("最近探针输出", `${tokenLabel(view.lastOutputTokens)} Token`);
      }
      addMetric("每次估算", view.estimatedTokens > 0 ? `${tokenLabel(view.estimatedTokens)} Token` : "暂无用量记录");
      if (Number(view.contextTokens) > 0 || Number(view.contextLimit) > 0) {
        addMetric("上下文 / 模型上限", `${tokenLabel(view.contextTokens)} / ${tokenLabel(view.contextLimit ?? view.budgetTokens)} Token`);
      } else {
        addMetric("本轮观测 / 上限", `${tokenLabel(view.spentTokens)} / ${tokenLabel(view.budgetTokens)} Token`);
      }
      footer.append(metrics);
    }
    const latest = view.lastResultLabel || view.lastResult;
    const details = [latest, formatShortTime(view.lastKeepAliveAt), view.lastNote].filter(Boolean);
    if (details.length) footer.append(createNode(doc, "p", "ekdp-cg-pop-note", `最新回执 · ${details.join(" · ")}`));
    footer.hidden = footer.childNodes.length === 0;
  }
  let renderedView;
  function render() {
    const view = state.view;
    intro.textContent = state.id ? "可为当前会话单独开启有时限、有限次的只追加保活租约，无需先开启全局自动保活。短请求会消耗额度。" : "请先打开会话，再为它设置缓存保活。";
    status.textContent = state.loading ? "正在读取会话保活状态…" : state.message;
    status.hidden = !status.textContent;
    options.hidden = !view;
    for (const [mode, { node, detail }] of Object.entries(choices)) {
      node.setAttribute("aria-pressed", String(view?.mode === mode));
      node.disabled = state.saving;
      if (mode === "default") detail.textContent = view?.globalEnabled ? `${view.globalCount} 次` : "全局已关闭";
      if (mode === "count") detail.textContent = view?.mode === "count" ? `${view.targetCount} 次 · 独立` : "独立租约";
    }
    choices.count.node.setAttribute("aria-expanded", String(state.customizing));
    form.hidden = !state.customizing;
    if (count.value !== state.countDraft) count.value = state.countDraft;
    count.readOnly = state.saving;
    if (duration.value !== state.durationDraft) duration.value = state.durationDraft;
    duration.disabled = state.saving;
    walletRow.hidden = view?.walletStatus === "not_applicable";
    walletSwitch.setAttribute("aria-checked", String(Boolean(state.allowWalletDraft)));
    walletSwitch.textContent = state.allowWalletDraft ? "已授权本租约" : "未授权";
    walletSwitch.disabled = state.saving;
    save.disabled = state.saving;
    save.textContent = state.saving ? "保存中…" : "保存";
    const threshold = Number(view?.compactionHintThreshold) > 0 ? Number(view.compactionHintThreshold) : COMPACTION_HINT_THRESHOLD;
    const showCompaction = Boolean(view && (view.suggestManualCompaction || Number.isFinite(Number(view.contextTokens)) && Number(view.contextTokens) >= threshold));
    compactionBox.hidden = !showCompaction;
    if (showCompaction) {
      const ctxText = Number(view.contextTokens) > 0 ? `当前上下文约 ${tokenLabel(view.contextTokens)} Token` : "当前上下文已达重上下文提示线";
      compactionMeta.textContent = view.contextLimit ? `${ctxText}（模型上限 ${tokenLabel(view.contextLimit)}）` : ctxText;
      compactBtn.disabled = Boolean(state.compacting || state.saving || view?.inFlight);
      compactBtn.textContent = state.compacting ? "压缩中…" : "手动压缩上下文";
    }
    error.textContent = state.error;
    retry.hidden = !state.readFailed;
    alert.hidden = !state.error;
    if (renderedView !== view) {
      renderedView = view;
      renderDetails(view);
    }
    reposition();
  }
  disposers.push(listen(win, "keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    actions.close(true);
  }), listen(win, "resize", reposition), listen(doc, "pointerdown", (event) => {
    const path = event.composedPath?.() ?? [];
    if ([menu, state.anchor].some((node) => node && (path.includes(node) || node.contains(event.target)))) return;
    actions.close(false);
  }, true));
  const Observer = win.ResizeObserver ?? globalThis.ResizeObserver;
  if (Observer) {
    const observer = new Observer(reposition);
    observer.observe(menu);
    disposers.push(() => observer.disconnect());
  }
  footer.hidden = true;
  return { render, focus: () => menu.focus?.(), dispose() {
    disposeKitList(detailDisposers);
    disposeKitList(disposers);
    menu.remove();
  } };
}

// plugins/cache-guard-src/src/state/session-menu.js
function createSessionMenu(ctx, lifecycle) {
  const service = createKeepAliveService(ctx);
  const pills = /* @__PURE__ */ new Set();
  const pendingSaves = /* @__PURE__ */ new Map();
  const getActiveId = () => (ctx.activeSessionId?.() || "").trim();
  let activeId = getActiveId();
  let current = null;
  function updatePills() {
    const summary = summarizePill(activeId, service.peek(activeId), service.isLoading(activeId));
    for (const button of pills) {
      button.className = `ekdp-cg-pill is-${summary.tone}`;
      button.title = summary.title;
      button.setAttribute("aria-expanded", String(current?.anchor === button));
      button.querySelector(".ekdp-cg-pill-text").textContent = summary.text;
    }
  }
  function closeMenu(menu, restoreFocus, byHost = false) {
    if (menu.closed) return;
    menu.closed = true;
    menu.closedByHost = byHost;
    if (current?.token === menu.token) current = null;
    menu.resources.dispose();
    const floating = menu.handle;
    menu.handle = null;
    if (!byHost) floating?.dispose?.();
    updatePills();
    if (restoreFocus && menu.focusTarget?.isConnected) menu.focusTarget.focus?.();
  }
  function setTarget(menu, id) {
    Object.assign(menu, {
      id,
      target: Symbol(id),
      view: service.peek(id),
      loading: false,
      saving: pendingSaves.has(id),
      compacting: false,
      error: "",
      readFailed: false,
      message: "",
      customizing: false,
      countDraft: "2",
      durationDraft: String(DEFAULT_LEASE_DURATION_MINUTES),
      allowWalletDraft: false
    });
  }
  async function loadMenu(menu, force = false) {
    if (menu.closed || !menu.id) return;
    const { id, target } = menu;
    const generation = ++menu.readGeneration;
    const isCurrent = () => !menu.closed && menu.target === target && menu.readGeneration === generation;
    const request = service.read(id, force);
    menu.loading = !menu.view;
    menu.readFailed = false;
    menu.render?.();
    updatePills();
    try {
      const view = await request;
      if (!isCurrent()) return;
      menu.view = view;
      menu.loading = false;
      menu.render?.();
    } catch (cause) {
      if (!isCurrent()) return;
      menu.loading = false;
      menu.readFailed = true;
      menu.error = `读取会话保活状态失败：${errorText(cause)}`;
      menu.render?.();
    } finally {
      if (!lifecycle.closed) updatePills();
    }
  }
  async function applyMode(menu, mode, options) {
    const targetSessionId = menu.id;
    const target = menu.target;
    if (menu.closed || !targetSessionId || pendingSaves.has(targetSessionId)) return;
    const opts = typeof options === "number" ? { targetCount: options } : options && typeof options === "object" ? options : {};
    const request = {
      mode,
      targetCount: opts.targetCount,
      durationMinutes: opts.durationMinutes,
      untilAt: opts.untilAt,
      allowWallet: opts.allowWallet,
      previousLeaseId: menu.view?.leaseId || "",
      previousUntilAt: menu.view?.untilAt || "",
      confirmed: false
    };
    const stillOpen = () => current?.token === menu.token && menu.target === target && menu.id === targetSessionId;
    pendingSaves.set(targetSessionId, request);
    menu.saving = true;
    menu.message = "";
    menu.error = "";
    menu.readFailed = false;
    menu.render?.();
    try {
      const view = await service.setMode(targetSessionId, mode, opts);
      if (lifecycle.closed) return;
      if (view) updatePills();
      if (request.confirmed) return;
      if (!view) throw new Error("核心没有返回已保存的会话状态。");
      if (mode === "count" && !view.leaseId && view.stoppedReason) {
        if (stillOpen()) {
          menu.view = view;
          menu.saving = false;
          menu.error = view.stoppedDetail || stopReasonLabel(view.stoppedReason) || "保活租约开启失败";
          menu.render?.();
        }
        return;
      }
      if (stillOpen()) closeMenu(menu, true);
    } catch (cause) {
      if (!stillOpen() || request.confirmed) return;
      menu.error = `策略保存结果待确认：${errorText(cause)}`;
      void loadMenu(menu, true);
    } finally {
      if (pendingSaves.get(targetSessionId) === request) pendingSaves.delete(targetSessionId);
      const opened = current;
      if (opened?.id === targetSessionId && opened.saving && !pendingSaves.has(targetSessionId)) {
        opened.saving = false;
        opened.view = service.peek(targetSessionId) ?? opened.view;
        opened.render?.();
      }
    }
  }
  async function compactSession(menu) {
    const targetSessionId = menu.id;
    const target = menu.target;
    if (menu.closed || !targetSessionId || menu.compacting) return;
    const stillOpen = () => current?.token === menu.token && menu.target === target && menu.id === targetSessionId;
    menu.compacting = true;
    menu.error = "";
    menu.message = "";
    menu.render?.();
    try {
      await service.compact(targetSessionId);
      if (lifecycle.closed) return;
      if (stillOpen()) {
        menu.compacting = false;
        menu.message = "已提交手动压缩请求，正在后台更新会话状态";
        menu.render?.();
        void loadMenu(menu, true);
      } else {
        void service.read(targetSessionId, true).then(updatePills, updatePills);
      }
    } catch (cause) {
      if (!stillOpen()) return;
      menu.compacting = false;
      menu.error = `手动压缩失败：${errorText(cause)}`;
      menu.render?.();
    }
  }
  function open(id, anchor, followActive, focusTarget = anchor) {
    if (lifecycle.closed || !ctx.ui?.mount) return { opened: false, sessionId: "" };
    if (current?.id === id && current.anchor === anchor) {
      closeMenu(current, true);
      return { opened: false, sessionId: "" };
    }
    if (current) closeMenu(current, false);
    const menu = {
      token: /* @__PURE__ */ Symbol("floating"),
      anchor,
      focusTarget,
      followActive,
      handle: null,
      closed: false,
      resources: createCleanup(),
      readGeneration: 0,
      render: null
    };
    setTarget(menu, id);
    current = menu;
    updatePills();
    try {
      const handle = ctx.ui.mount("floating", (container) => {
        if (menu.closed || current?.token !== menu.token) return;
        const view = mountSessionPopover(ctx, container, menu, {
          close: (restoreFocus) => closeMenu(menu, restoreFocus),
          applyMode: (mode, options) => void applyMode(menu, mode, options),
          compact: () => void compactSession(menu),
          retry: () => void loadMenu(menu, true)
        });
        menu.resources.add(view.dispose);
        if (!menu.closed) {
          menu.render = view.render;
          menu.render();
          void loadMenu(menu);
          if (!menu.closed) view.focus();
        }
        return () => closeMenu(menu, true, true);
      });
      if (!menu.closed) menu.handle = handle;
      else if (!menu.closedByHost) handle?.dispose?.();
    } catch (cause) {
      closeMenu(menu, true);
      ctx.log?.("warn", `打开保活设置失败：${errorText(cause)}`);
    }
    return { opened: !menu.closed, sessionId: menu.closed ? "" : menu.id };
  }
  function syncActive(force = false) {
    if (lifecycle.closed) return;
    const id = getActiveId();
    const changed = activeId !== id;
    activeId = id;
    if (changed && current?.followActive) {
      setTarget(current, id);
      current.render?.();
      if (current.render) void loadMenu(current);
    }
    if (id && [...pills].some((button) => button.ownerDocument?.visibilityState !== "hidden")) {
      const request = service.read(id, force);
      void request.then(updatePills, updatePills);
    }
    updatePills();
  }
  lifecycle.add(() => {
    if (current) closeMenu(current, false);
    service.dispose();
    pendingSaves.clear();
  });
  function handleKeepAliveReset() {
    if (lifecycle.closed) return;
    service.invalidateAll?.();
    pendingSaves.clear();
    if (current?.render) void loadMenu(current, true);
    syncActive(true);
    updatePills();
  }
  lifecycle.add(subscribe(ctx, "keepalive", (event) => {
    if (lifecycle.closed) return;
    if (event?.type === "keepalive.reset") {
      handleKeepAliveReset();
      return;
    }
    if (event?.type !== "keepalive.session") return;
    const id = event.sessionId;
    const view = service.acceptLive(id, event.view);
    if (!view) return;
    const request = pendingSaves.get(id);
    if (request && matchesPendingKeepAliveConfirm(request, view)) {
      request.confirmed = true;
      pendingSaves.delete(id);
    }
    if (current?.id === id) {
      current.readGeneration += 1;
      current.view = view;
      current.loading = false;
      if (current.readFailed) current.error = "";
      current.readFailed = false;
      if (request?.confirmed) {
        current.saving = false;
        current.message = "已保存";
      }
      current.render?.();
    }
    updatePills();
  }));
  lifecycle.add(subscribe(ctx, "automation", (event) => {
    if (lifecycle.closed) return;
    if (event?.type === "keepalive.reset") {
      handleKeepAliveReset();
      return;
    }
    if (!isPolicyEvent(event)) return;
    if (current?.render) void loadMenu(current, true);
    syncActive(true);
  }));
  lifecycle.add(listen(globalThis, "ekd:active-session", () => syncActive()));
  lifecycle.add(listen(globalThis, "ekd:account-switched", () => handleKeepAliveReset()));
  function mountToolbar(element) {
    if (lifecycle.closed) return;
    const resources = createCleanup();
    const doc = element.ownerDocument || document;
    const button = createNode(doc, "button", "ekdp-cg-pill is-muted");
    button.type = "button";
    button.setAttribute("aria-haspopup", "dialog");
    const svgNamespace = "http://www.w3.org/2000/svg";
    const icon = doc.createElementNS(svgNamespace, "svg");
    for (const [name, value] of Object.entries({
      width: 13,
      height: 13,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": 1.8,
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true"
    })) icon.setAttribute(name, String(value));
    const clock = doc.createElementNS(svgNamespace, "path");
    clock.setAttribute("d", "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9-5v5l3 2");
    icon.append(clock);
    const dot = createNode(doc, "span", "ekdp-cg-pill-dot");
    dot.setAttribute("aria-hidden", "true");
    button.append(icon, dot, createNode(doc, "span", "ekdp-cg-pill-text", "缓存保活"));
    element.append(button);
    pills.add(button);
    const dispose = () => resources.dispose();
    resources.add(() => {
      pills.delete(button);
      if (current?.anchor === button) closeMenu(current, false);
      button.remove();
    });
    resources.add(acquireStyles(element));
    resources.add(bindTheme(ctx, button));
    resources.add(listen(button, "click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      open(getActiveId(), button, true);
    }));
    resources.add(listen(doc, "visibilitychange", () => {
      if (doc.visibilityState !== "hidden") syncActive(true);
    }));
    syncActive();
    return dispose;
  }
  return {
    mountToolbar,
    runCommand(args) {
      const explicit = typeof args === "string" ? args.trim() : typeof args?.sessionId === "string" ? args.sessionId.trim() : "";
      const trigger = [...pills].find((button) => {
        const root = button.getRootNode?.();
        return button.isConnected && (root?.activeElement === button || button.ownerDocument?.activeElement === button);
      });
      const anchor = trigger ?? [...pills].find((button) => button.isConnected);
      const doc = anchor?.ownerDocument ?? globalThis.document;
      const focusTarget = trigger ?? doc?.activeElement;
      return open(explicit || getActiveId(), anchor, !explicit, focusTarget === doc?.body ? anchor : focusTarget);
    }
  };
}

// plugins/cache-guard-src/src/entry/renderer.js
var COMMAND_SESSION_MENU = "kimicode-plus.cache-guard.sessionMenu";
async function activate(ctx) {
  const lifecycle = createCleanup();
  ctx.onDispose?.(lifecycle.dispose);
  if (lifecycle.closed) return;
  const session = createSessionMenu(ctx, lifecycle);
  function mount(render) {
    return (element) => {
      if (lifecycle.closed) return;
      return lifecycle.add(render(element));
    };
  }
  try {
    lifecycle.add(ctx.ui?.mountSettingsSlot?.("cache", mount((element) => createDashboard(ctx, element))));
    if (lifecycle.closed) return;
    lifecycle.add(ctx.ui?.mount?.("composer-toolbar", mount(session.mountToolbar)));
    if (lifecycle.closed) return;
    if (ctx.commands?.register) {
      const unregister = () => {
        void Promise.resolve().then(() => ctx.commands.unregister?.(COMMAND_SESSION_MENU)).catch((cause) => {
          ctx.log?.("warn", `注销会话保活命令失败：${errorText(cause)}`);
        });
      };
      try {
        await ctx.commands.register(COMMAND_SESSION_MENU, {
          title: "当前会话缓存保活设置",
          run: session.runCommand
        });
        lifecycle.add(unregister);
      } catch (cause) {
        ctx.log?.("warn", `注册会话保活命令失败：${errorText(cause)}`);
      }
    }
  } catch (cause) {
    lifecycle.dispose();
    throw cause;
  }
  if (!lifecycle.closed) return { status: "active" };
}
function renderSettings(ctx, element) {
  const lifecycle = createCleanup();
  ctx.onDispose?.(lifecycle.dispose);
  if (!lifecycle.closed) lifecycle.add(createDashboard(ctx, element));
  return lifecycle.dispose;
}
export {
  activate,
  renderSettings
};

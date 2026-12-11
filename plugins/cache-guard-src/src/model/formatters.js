export const CACHE_NOT_REPORTED = "NOT_REPORTED";

export const RECOVERY_STATUS = {
  WATCHING: { label: "已监听", tone: "info" },
  WAITING: { label: "等待额度恢复", tone: "warning" },
  PAUSED: { label: "等待会话可操作", tone: "neutral" },
  BLOCKED: { label: "已被预算或权限阻止", tone: "danger" },
  ERROR: { label: "检查失败", tone: "danger" },
  UNKNOWN: { label: "结果未知", tone: "neutral" },
};

export const RECEIPT_STATE = {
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
  unconfirmed: { label: "未确认", tone: "warning" },
};

export const STOP_REASON_LABEL = {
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
  low_retention: "策略未返回有效保活间隔",
};

export const ANCHOR_SOURCE_LABEL = {
  client_submit: "客户端提交时刻",
  official_request_start: "官方请求开始时刻",
  derived_step_end: "步骤完成反推（估算）",
};

export const LEASE_SOURCE_LABEL = {
  manual: "单次保活",
  auto_bounded: "自动保活",
  pinned_auto: "常驻自动续保",
};

export const WALLET_STATUS_LABEL = {
  disabled: "未开启（仅用订阅额度）",
  enabled: "已开启（默认不自动动用）",
  not_applicable: "不适用",
  unknown: "未知（按风控拦截）",
};

export const KIND_LABEL = {
  keepalive: "后台保活",
  idle_keepalive: "缓存保活",
  compaction: "趁热压缩",
  recovery: "限流续跑",
};

const GUARDRAIL_STOP_REASONS = new Set([
  "quota_low",
  "wallet_unauthorized",
  "coverage_low",
  "tool_call",
  "output_exceeded",
  "probe_429",
  "unconfirmed",
  "context_limit",
  "consecutive_misses",
]);

export function friendlyStopAlert(reason, detail) {
  if (!reason || !GUARDRAIL_STOP_REASONS.has(reason)) return "";
  if (reason === "quota_low") {
    return detail ? `当前额度偏低，已自动暂停保活让路：${detail}` : "当前额度偏低，已自动暂停保活，把额度留给主任务。";
  }
  if (reason === "wallet_unauthorized") {
    return "按量钱包未授权，本次保活已自动停止，不会额外扣费。";
  }
  if (reason === "probe_429") {
    return "保活时遇到 429 限流，已自动停止保活。";
  }
  const base = STOP_REASON_LABEL[reason] || "";
  if (detail && base && !detail.includes(base)) return `${base}（${detail}）`;
  return detail || base;
}

export function formatHoursLabel(minutes) {
  const m = Number(minutes);
  if (!Number.isFinite(m) || m <= 0) return "2 小时";
  const hours = Math.max(1, Math.min(8, Math.round(m / 60)));
  return `${hours} 小时`;
}

export function formatEndClock(minutes, nowMs = Date.now()) {
  const m = Number(minutes);
  if (!Number.isFinite(m) || m <= 0) return "--:--";
  const end = new Date(nowMs + m * 60_000);
  return `${String(end.getHours()).padStart(2, "0")}:${String(end.getMinutes()).padStart(2, "0")}`;
}

export function stopReasonLabel(reason) {
  if (!reason) return "";
  return STOP_REASON_LABEL[reason] || String(reason);
}

export function anchorSourceLabel(source) {
  if (!source) return "";
  return ANCHOR_SOURCE_LABEL[source] || String(source);
}

export function leaseSourceLabel(source) {
  if (!source) return "";
  return LEASE_SOURCE_LABEL[source] || String(source);
}

export function walletStatusLabel(status, allowWallet = false) {
  if (!status) return "";
  if (status === "enabled" && allowWallet) return "已开启（本租约已授权）";
  return WALLET_STATUS_LABEL[status] || String(status);
}

export const HISTORY_RANGES = ["24h", "7d", "30d"];

export function errorText(cause) {
  if (!cause) return "操作失败，请稍后重试。";
  if (typeof cause === "string") return cause;
  if (typeof cause.message === "string" && cause.message.trim()) return cause.message.trim();
  return String(cause);
}

export function hitRateLabel(totals) {
  if (!totals) return "--";
  if (totals.reported === CACHE_NOT_REPORTED) return "未上报";
  if (totals.hitRate === null || totals.hitRate === undefined || !Number.isFinite(Number(totals.hitRate))) {
    return "--";
  }
  return `${(Number(totals.hitRate) * 100).toFixed(1)}%`;
}

export function tokenLabel(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value)) || Number(value) < 0) {
    return "--";
  }
  const n = Number(value);
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.round(n));
}

export function idleLabel(minutes) {
  if (minutes === null || minutes === undefined || !Number.isFinite(Number(minutes))) return "尚无请求";
  const m = Number(minutes);
  if (m < 1) return "不到 1 分钟";
  if (m < 60) return `${Math.round(m)} 分钟`;
  const hours = m / 60;
  return hours < 48 ? `${hours.toFixed(1)} 小时` : `${Math.round(hours / 24)} 天`;
}

export function speedLabel(speed) {
  if (!speed || speed.tokensPerSecond === undefined || speed.tokensPerSecond === null || !Number.isFinite(Number(speed.tokensPerSecond))) {
    return "--";
  }
  return `${Number(speed.tokensPerSecond).toFixed(1)} tok/s`;
}

export function formatShortTime(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  try {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  } catch {
    return "";
  }
}

export function mapKeepAliveToneToBadgeTone(statusTone) {
  if (statusTone === "ok" || statusTone === "active") return "success";
  if (statusTone === "warn") return "warning";
  if (statusTone === "error") return "danger";
  return "neutral";
}

export function summarizePill(sessionId, view, loading) {
  if (!sessionId) {
    return { text: "未打开会话", tone: "muted", title: "缓存保活：当前未打开会话" };
  }
  if (loading && !view) {
    return { text: "读取中…", tone: "muted", title: "正在读取当前会话缓存保活状态" };
  }
  if (!view) {
    return { text: "未开启", tone: "muted", title: "点击管理当前会话缓存保活" };
  }
  const isRunning = Boolean(view.effectiveEnabled && view.state !== "stopped");
  const isPinned = Boolean(view.pinned);
  let text = "未开启";
  let tone = view.statusTone || "muted";
  if (view.inFlight) {
    text = "正在保活…";
    tone = "ok";
  } else if (isRunning) {
    text = isPinned ? "常驻保活中" : "单次保活中";
    tone = "ok";
  } else if (isPinned) {
    text = view.globalEnabled ? "离开后自动续保" : "已标记（全局已停）";
    tone = view.globalEnabled ? "ok" : "muted";
  } else if (view.stoppedReason && GUARDRAIL_STOP_REASONS.has(view.stoppedReason)) {
    text = "保活已暂停";
    tone = "warn";
  }
  const tipParts = [`当前会话：${text}`];
  if (view.untilAt && isRunning) tipParts.push(`最多保活至 ${formatShortTime(view.untilAt) || view.untilAt}`);
  if (view.stoppedReason) tipParts.push(stopReasonLabel(view.stoppedReason));
  if (view.stoppedDetail) tipParts.push(view.stoppedDetail);
  return { text, tone, title: tipParts.join(" · ") };
}

export function visiblePercent(ratio, minimum = 2) {
  const value = Number(ratio);
  return Number.isFinite(value) && value > 0 ? Math.min(100, Math.max(minimum, value * 100)) : 0;
}

export function receiptUsage(receipt) {
  const usage = [];
  if (Number.isFinite(receipt.spentTokens)) usage.push(`消耗 ${tokenLabel(receipt.spentTokens)} Token`);
  if (Number.isFinite(receipt.savedTokens)) usage.push(`节省 ${tokenLabel(receipt.savedTokens)} Token`);
  const coverage = receipt.usage?.coverage ?? receipt.coverage;
  if (coverage !== null && coverage !== undefined && Number.isFinite(Number(coverage))) {
    usage.push(`覆盖率 ${(Number(coverage) * 100).toFixed(1)}%`);
  }
  const outputTokens = receipt.usage?.output ?? receipt.outputTokens ?? receipt.output;
  if (outputTokens !== null && outputTokens !== undefined && Number.isFinite(Number(outputTokens))) {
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

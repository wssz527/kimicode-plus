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

export const KIND_LABEL = {
  keepalive: "后台保活",
  idle_keepalive: "缓存保活",
  compaction: "压缩",
  recovery: "额度恢复",
};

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

export function visiblePercent(ratio, minimum = 2) {
  const value = Number(ratio);
  return Number.isFinite(value) && value > 0 ? Math.min(100, Math.max(minimum, value * 100)) : 0;
}

export function receiptUsage(receipt) {
  const usage = [];
  if (Number.isFinite(receipt.spentTokens)) usage.push(`消耗 ${tokenLabel(receipt.spentTokens)} Token`);
  if (Number.isFinite(receipt.savedTokens)) usage.push(`节省 ${tokenLabel(receipt.savedTokens)} Token`);
  if (usage.length === 0 && receipt.kind === "idle_keepalive") {
    if (receipt.state === "hit" || receipt.state === "verified") usage.push("已复用缓存，节省量未上报");
    else if (receipt.state === "miss" || receipt.state === "invalid") usage.push("未复用缓存，用量未单独上报");
  }
  return usage.join(" · ");
}

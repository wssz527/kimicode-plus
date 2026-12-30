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
var KIND_LABEL = {
  keepalive: "后台保活",
  idle_keepalive: "缓存保活",
  compaction: "趁热压缩",
  recovery: "限流续跑"
};
var GUARDRAIL_STOP_REASONS = /* @__PURE__ */ new Set([
  "quota_low",
  "wallet_unauthorized",
  "coverage_low",
  "tool_call",
  "output_exceeded",
  "probe_429",
  "unconfirmed",
  "context_limit",
  "consecutive_misses"
]);
function friendlyStopAlert(reason, detail) {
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
function formatHoursLabel(minutes) {
  const m = Number(minutes);
  if (!Number.isFinite(m) || m <= 0) return "2 小时";
  const hours = Math.max(1, Math.min(8, Math.round(m / 60)));
  return `${hours} 小时`;
}
function formatEndClock(minutes, nowMs = Date.now()) {
  const m = Number(minutes);
  if (!Number.isFinite(m) || m <= 0) return "--:--";
  const end = new Date(nowMs + m * 6e4);
  return `${String(end.getHours()).padStart(2, "0")}:${String(end.getMinutes()).padStart(2, "0")}`;
}
function stopReasonLabel(reason) {
  if (!reason) return "";
  return STOP_REASON_LABEL[reason] || String(reason);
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
function summarizePill(sessionId, view, loading) {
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
function visiblePercent(ratio, minimum = 2) {
  const value = Number(ratio);
  return Number.isFinite(value) && value > 0 ? Math.min(100, Math.max(minimum, value * 100)) : 0;
}

// plugins/cache-guard-src/src/model/policy.js
var HOUR_OPTIONS = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8]);
var PRESET_HOURS = Object.freeze([1, 2, 4, 8]);
var DEFAULT_LEASE_HOURS = 2;
var DEFAULT_LEASE_DURATION_MINUTES = DEFAULT_LEASE_HOURS * 60;
var MAX_LEASE_HOURS = 8;
function clampLeaseHours(hours) {
  const n = Math.round(Number(hours));
  if (!Number.isFinite(n)) return DEFAULT_LEASE_HOURS;
  return Math.max(1, Math.min(MAX_LEASE_HOURS, n));
}
function hoursToCount(hours) {
  const mins = clampLeaseHours(hours) * 60;
  return Math.min(20, Math.max(1, Math.ceil(mins / 25)));
}
var DEFAULT_POLICY = Object.freeze({
  keepAlive: { enabled: false, minutes: 25 },
  idleKeepAlive: {
    enabled: false,
    pinnedOnly: false,
    defaultCount: 2,
    minQuotaPercent: 10,
    autoMinContextTokens: 8e4,
    autoMaxCount: 2,
    autoMaxDurationMinutes: 60,
    autoMaxSessions: 1,
    autoAllowWallet: false
  },
  compaction: {
    enabled: false,
    idleMinutes: 25,
    contextThreshold: 60,
    warmOnly: true,
    pinnedOnly: true
  },
  recovery: { enabled: false, intervalSeconds: 60, entries: [], rateLimitedSessions: [] }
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
  if ("pinnedOnly" in idleKeepAlive || "pinnedOnly" in base.idleKeepAlive) {
    nextIdleKeepAlive.pinnedOnly = Boolean(idleKeepAlive.pinnedOnly ?? base.idleKeepAlive.pinnedOnly);
  }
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
  const nextCompaction = {
    enabled: compaction.enabled ?? base.compaction.enabled,
    idleMinutes: Number.isFinite(Number(compaction.idleMinutes)) ? Number(compaction.idleMinutes) : base.compaction.idleMinutes,
    contextThreshold: Number.isFinite(Number(compaction.contextThreshold)) ? Number(compaction.contextThreshold) : base.compaction.contextThreshold
  };
  if ("warmOnly" in compaction || "warmOnly" in base.compaction) {
    nextCompaction.warmOnly = Boolean(compaction.warmOnly ?? base.compaction.warmOnly);
  }
  if ("pinnedOnly" in compaction || "pinnedOnly" in base.compaction) {
    nextCompaction.pinnedOnly = Boolean(compaction.pinnedOnly ?? base.compaction.pinnedOnly);
  }
  const nextRecovery = {
    enabled: recovery.enabled ?? base.recovery.enabled,
    intervalSeconds: Number.isFinite(Number(recovery.intervalSeconds)) ? Number(recovery.intervalSeconds) : base.recovery.intervalSeconds,
    entries: Array.isArray(recovery.entries) ? recovery.entries.slice() : base.recovery.entries.slice()
  };
  if ("rateLimitedSessions" in recovery || "rateLimitedSessions" in base.recovery) {
    nextRecovery.rateLimitedSessions = Array.isArray(recovery.rateLimitedSessions) ? recovery.rateLimitedSessions.slice() : Array.isArray(base.recovery.rateLimitedSessions) ? base.recovery.rateLimitedSessions.slice() : [];
  }
  return {
    keepAlive: {
      enabled: keepAlive.enabled ?? base.keepAlive.enabled,
      minutes: Number.isFinite(Number(keepAlive.minutes)) ? Number(keepAlive.minutes) : base.keepAlive.minutes
    },
    idleKeepAlive: nextIdleKeepAlive,
    compaction: nextCompaction,
    recovery: nextRecovery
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
  return event && typeof event === "object" && ("idleKeepAlive" in event || "keepAlive" in event || "compaction" in event);
}
function matchesKeepAliveLeaseView(liveView, rpcView, payload = {}) {
  if (!liveView || !rpcView || typeof liveView !== "object" || typeof rpcView !== "object") return false;
  if (payload.mode !== "pin" && liveView.mode !== payload.mode) return false;
  if (liveView.mode !== rpcView.mode) return false;
  if (payload.pinned !== void 0 && Boolean(liveView.pinned) !== Boolean(payload.pinned)) return false;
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
  if (request.pinned !== void 0 && Boolean(view.pinned) !== Boolean(request.pinned)) return false;
  if (request.mode === "pin") return true;
  if (view.mode !== request.mode) return false;
  if (request.mode !== "count") {
    return !view.leaseId;
  }
  if (request.targetCount !== void 0 && view.targetCount !== request.targetCount) return false;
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

// plugins/cache-guard-src/src/styles/cache-guard.css
var cache_guard_default = ".ekdp-cg-root {\n  container-type: inline-size;\n  display: flex;\n  flex-direction: column;\n  min-width: 0;\n  color: var(--ekdp-text);\n  font-family: var(--ekdp-font-ui);\n  font-size: 13px;\n  line-height: 1.5;\n  box-sizing: border-box;\n  -webkit-app-region: no-drag;\n}\n.ekdp-cg-root *,\n.ekdp-cg-root *::before,\n.ekdp-cg-root *::after {\n  box-sizing: border-box;\n}\n.ekdp-cg-root [hidden] {\n  display: none !important;\n}\n\n.ekdp-cg-root--panel {\n  flex: 1 1 auto;\n  height: 100%;\n  min-height: 0;\n  background: var(--ekdp-bg);\n}\n.ekdp-cg-root--settings {\n  gap: 14px;\n  padding: 4px 0 12px;\n}\n\n/* Buttons, badges & switches (kit-compatible fallbacks) */\n.ekdp-cg-btn {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  gap: 5px;\n  height: 28px;\n  padding: 0 10px;\n  border: 1px solid var(--ekdp-border);\n  border-radius: var(--ekdp-radius-sm, 6px);\n  background: var(--ekdp-surface);\n  color: var(--ekdp-text);\n  font: 500 12px/1 var(--ekdp-font-ui);\n  white-space: nowrap;\n  cursor: pointer;\n  transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;\n}\n.ekdp-cg-btn:hover:not(:disabled) {\n  background: var(--ekdp-hover);\n}\n.ekdp-cg-btn:disabled {\n  opacity: 0.52;\n  cursor: not-allowed;\n}\n.ekdp-cg-btn:focus-visible {\n  outline: 2px solid var(--ekdp-accent);\n  outline-offset: 1px;\n}\n.ekdp-cg-btn--lg {\n  height: 34px;\n  padding: 0 14px;\n  font-size: 12.5px;\n  font-weight: 600;\n  border-radius: var(--ekdp-radius-md, 8px);\n}\n.ekdp-cg-btn--grow {\n  flex: 1 1 auto;\n}\n.ekdp-cg-btn--primary {\n  border-color: transparent;\n  background: var(--ekdp-accent);\n  color: #ffffff;\n}\n.ekdp-cg-btn--primary:hover:not(:disabled) {\n  background: color-mix(in srgb, var(--ekdp-accent) 88%, #000000);\n}\n.ekdp-cg-btn--secondary {\n  border-color: var(--ekdp-border);\n  background: var(--ekdp-surface);\n  color: var(--ekdp-text);\n}\n.ekdp-cg-btn--ghost {\n  border-color: transparent;\n  background: transparent;\n  color: var(--ekdp-text-secondary);\n}\n.ekdp-cg-btn--ghost:hover:not(:disabled) {\n  background: var(--ekdp-hover);\n  color: var(--ekdp-text);\n}\n.ekdp-cg-btn--danger-ghost {\n  border-color: color-mix(in srgb, var(--ekdp-danger) 36%, transparent);\n  background: color-mix(in srgb, var(--ekdp-danger) 10%, transparent);\n  color: var(--ekdp-danger);\n}\n.ekdp-cg-btn--danger-ghost:hover:not(:disabled) {\n  background: color-mix(in srgb, var(--ekdp-danger) 18%, transparent);\n}\n\n.ekdp-cg-badge-slot {\n  display: inline-flex;\n  align-items: center;\n}\n.ekdp-cg-badge {\n  display: inline-flex;\n  align-items: center;\n  height: 20px;\n  padding: 0 7px;\n  border-radius: 999px;\n  font-size: 11px;\n  font-weight: 600;\n  white-space: nowrap;\n  border: 1px solid transparent;\n  font-variant-numeric: tabular-nums;\n}\n.ekdp-cg-badge--success {\n  color: var(--ekdp-success);\n  background: color-mix(in srgb, var(--ekdp-success) 14%, transparent);\n  border-color: color-mix(in srgb, var(--ekdp-success) 32%, transparent);\n}\n.ekdp-cg-badge--warning {\n  color: var(--ekdp-warning);\n  background: color-mix(in srgb, var(--ekdp-warning) 15%, transparent);\n  border-color: color-mix(in srgb, var(--ekdp-warning) 35%, transparent);\n}\n.ekdp-cg-badge--danger {\n  color: var(--ekdp-danger);\n  background: color-mix(in srgb, var(--ekdp-danger) 14%, transparent);\n  border-color: color-mix(in srgb, var(--ekdp-danger) 32%, transparent);\n}\n.ekdp-cg-badge--info {\n  color: var(--ekdp-accent);\n  background: color-mix(in srgb, var(--ekdp-accent) 14%, transparent);\n  border-color: color-mix(in srgb, var(--ekdp-accent) 30%, transparent);\n}\n.ekdp-cg-badge--neutral {\n  color: var(--ekdp-text-secondary);\n  background: var(--ekdp-hover);\n  border-color: var(--ekdp-line);\n}\n\n.ekdp-cg-switch {\n  position: relative;\n  flex: none;\n  width: 36px;\n  height: 20px;\n  padding: 0;\n  border: 1px solid var(--ekdp-border);\n  border-radius: 999px;\n  background: var(--ekdp-bg-secondary);\n  cursor: pointer;\n  transition: background-color 140ms ease, border-color 140ms ease;\n}\n.ekdp-cg-switch:disabled {\n  opacity: 0.5;\n  cursor: not-allowed;\n}\n.ekdp-cg-switch:focus-visible {\n  outline: 2px solid var(--ekdp-accent);\n  outline-offset: 2px;\n}\n.ekdp-cg-switch-thumb {\n  position: absolute;\n  top: 2px;\n  left: 2px;\n  width: 14px;\n  height: 14px;\n  border-radius: 50%;\n  background: var(--ekdp-text-secondary);\n  transition: transform 140ms ease, background-color 140ms ease;\n}\n.ekdp-cg-switch.is-checked {\n  border-color: transparent;\n  background: var(--ekdp-accent);\n}\n.ekdp-cg-switch.is-checked .ekdp-cg-switch-thumb {\n  transform: translateX(16px);\n  background: #ffffff;\n}\n\n/* Sticky panel header & 2 clean tabs */\n.ekdp-cg-panel-head {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  padding: 12px 16px 10px;\n  border-bottom: 1px solid var(--ekdp-line);\n  background: var(--ekdp-bg);\n  flex: none;\n}\n.ekdp-cg-panel-title-row {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  min-width: 0;\n}\n.ekdp-cg-panel-dot {\n  width: 7px;\n  height: 7px;\n  border-radius: 999px;\n  flex: none;\n  background: var(--ekdp-text-muted);\n  opacity: 0.55;\n}\n.ekdp-cg-panel-dot.is-ok,\n.ekdp-cg-panel-dot.is-active {\n  background: var(--ekdp-success);\n  opacity: 1;\n}\n.ekdp-cg-panel-dot.is-warn {\n  background: var(--ekdp-warning);\n  opacity: 1;\n}\n.ekdp-cg-panel-dot.is-error {\n  background: var(--ekdp-danger);\n  opacity: 1;\n}\n.ekdp-cg-panel-title {\n  margin: 0;\n  font-size: 14px;\n  font-weight: 600;\n  color: var(--ekdp-text);\n}\n.ekdp-cg-header-actions {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  flex: none;\n}\n\n.ekdp-cg-panel-tabs {\n  display: grid;\n  grid-template-columns: repeat(2, minmax(0, 1fr));\n  gap: 4px;\n  padding: 8px 16px;\n  border-bottom: 1px solid var(--ekdp-line);\n  background: var(--ekdp-bg);\n  flex: none;\n}\n.ekdp-cg-panel-tab {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  height: 30px;\n  padding: 0 8px;\n  border: 1px solid transparent;\n  border-radius: var(--ekdp-radius-sm, 6px);\n  background: transparent;\n  color: var(--ekdp-text-secondary);\n  font: 500 12.5px/1 var(--ekdp-font-ui);\n  white-space: nowrap;\n  cursor: pointer;\n  transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;\n}\n.ekdp-cg-panel-tab:hover {\n  background: var(--ekdp-hover);\n  color: var(--ekdp-text);\n}\n.ekdp-cg-panel-tab.is-active {\n  background: color-mix(in srgb, var(--ekdp-accent) 13%, transparent);\n  border-color: color-mix(in srgb, var(--ekdp-accent) 30%, transparent);\n  color: var(--ekdp-accent);\n  font-weight: 600;\n}\n.ekdp-cg-panel-tab:focus-visible {\n  outline: 2px solid var(--ekdp-accent);\n  outline-offset: 1px;\n}\n\n.ekdp-cg-panel-body {\n  display: flex;\n  flex-direction: column;\n  gap: 14px;\n  flex: 1 1 auto;\n  min-height: 0;\n  overflow-y: auto;\n  padding: 14px 16px 20px;\n  overscroll-behavior: contain;\n}\n.ekdp-cg-tab-pane {\n  display: flex;\n  flex-direction: column;\n  gap: 14px;\n  min-width: 0;\n}\n\n/* Settings modal header */\n.ekdp-cg-header {\n  display: flex;\n  align-items: flex-start;\n  justify-content: space-between;\n  flex-wrap: wrap;\n  gap: 10px 12px;\n}\n.ekdp-cg-header-copy {\n  display: flex;\n  flex-direction: column;\n  gap: 3px;\n  min-width: 0;\n  flex: 1 1 240px;\n}\n.ekdp-cg-title {\n  margin: 0;\n  font-size: 15px;\n  font-weight: 600;\n  color: var(--ekdp-text);\n}\n.ekdp-cg-subtitle {\n  margin: 0;\n  font-size: 12px;\n  color: var(--ekdp-text-muted);\n  line-height: 1.5;\n}\n\n/* Banners */\n.ekdp-cg-banner-stack {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n}\n.ekdp-cg-banner {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 10px;\n  padding: 10px 12px;\n  border-radius: var(--ekdp-radius-md, 8px);\n  border: 1px solid var(--ekdp-line);\n  background: var(--ekdp-surface);\n  font-size: 12px;\n}\n.ekdp-cg-banner--error {\n  border-color: color-mix(in srgb, var(--ekdp-danger) 38%, var(--ekdp-line));\n  background: color-mix(in srgb, var(--ekdp-danger) 9%, var(--ekdp-surface));\n}\n.ekdp-cg-banner--warning {\n  border-color: color-mix(in srgb, var(--ekdp-warning) 40%, var(--ekdp-line));\n  background: color-mix(in srgb, var(--ekdp-warning) 9%, var(--ekdp-surface));\n}\n.ekdp-cg-banner-copy {\n  display: flex;\n  flex-direction: column;\n  gap: 2px;\n  min-width: 0;\n}\n.ekdp-cg-banner-copy strong {\n  font-size: 12.5px;\n  font-weight: 600;\n  color: var(--ekdp-text);\n}\n.ekdp-cg-banner-copy span {\n  color: var(--ekdp-text-secondary);\n  line-height: 1.45;\n}\n\n/* Core cards */\n.ekdp-cg-card {\n  border: 1px solid var(--ekdp-line);\n  border-radius: var(--ekdp-radius-lg, 12px);\n  background: var(--ekdp-surface);\n  overflow: hidden;\n  min-width: 0;\n}\n.ekdp-cg-card--alert {\n  border-color: color-mix(in srgb, var(--ekdp-warning) 42%, var(--ekdp-line));\n  background: color-mix(in srgb, var(--ekdp-warning) 6%, var(--ekdp-surface));\n}\n.ekdp-cg-card-row {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 12px;\n  padding: 12px 14px;\n}\n.ekdp-cg-card-copy {\n  display: flex;\n  flex-direction: column;\n  gap: 3px;\n  min-width: 0;\n  flex: 1 1 auto;\n}\n.ekdp-cg-card-title-line {\n  display: flex;\n  align-items: center;\n  flex-wrap: wrap;\n  gap: 6px;\n}\n.ekdp-cg-card-title {\n  margin: 0;\n  font-size: 13px;\n  font-weight: 600;\n  color: var(--ekdp-text);\n}\n.ekdp-cg-card-desc {\n  margin: 0;\n  font-size: 12px;\n  color: var(--ekdp-text-muted);\n  line-height: 1.45;\n  overflow-wrap: anywhere;\n}\n\n/* 429 waiting tasks queue inside top recovery card */\n.ekdp-cg-recovery-queue {\n  display: flex;\n  flex-direction: column;\n  border-top: 1px solid color-mix(in srgb, var(--ekdp-warning) 26%, var(--ekdp-line));\n  background: color-mix(in srgb, var(--ekdp-warning) 9%, var(--ekdp-surface));\n}\n.ekdp-cg-recovery-task {\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n  padding: 10px 14px 12px;\n  border-top: 1px solid color-mix(in srgb, var(--ekdp-warning) 20%, var(--ekdp-line));\n}\n.ekdp-cg-recovery-task:first-child {\n  border-top: 0;\n}\n.ekdp-cg-recovery-task-title {\n  font-size: 12.5px;\n  font-weight: 600;\n  color: var(--ekdp-text);\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n.ekdp-cg-recovery-task-meta {\n  font-size: 12px;\n  color: var(--ekdp-text-secondary);\n  line-height: 1.45;\n}\n.ekdp-cg-recovery-task-actions {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 6px;\n  margin-top: 2px;\n}\n\n/* Pin / Star button */\n.ekdp-cg-pin-btn {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  height: 28px;\n  padding: 0 10px;\n  border: 1px solid var(--ekdp-border);\n  border-radius: 999px;\n  background: var(--ekdp-bg-secondary);\n  color: var(--ekdp-text-secondary);\n  font: 500 12px/1 var(--ekdp-font-ui);\n  cursor: pointer;\n  white-space: nowrap;\n  flex: none;\n  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;\n}\n.ekdp-cg-pin-btn:hover:not(:disabled) {\n  border-color: color-mix(in srgb, var(--ekdp-accent) 45%, transparent);\n  color: var(--ekdp-text);\n}\n.ekdp-cg-pin-btn.is-pinned {\n  border-color: color-mix(in srgb, var(--ekdp-accent) 48%, transparent);\n  background: color-mix(in srgb, var(--ekdp-accent) 14%, transparent);\n  color: var(--ekdp-accent);\n  font-weight: 600;\n}\n.ekdp-cg-pin-btn:disabled {\n  opacity: 0.52;\n  cursor: not-allowed;\n}\n.ekdp-cg-pin-btn:focus-visible {\n  outline: 2px solid var(--ekdp-accent);\n  outline-offset: 1px;\n}\n\n/* Single-column phone-style scroll-snap hour wheel (1-8h) */\n.ekdp-cg-wheel-section {\n  display: flex;\n  flex-direction: column;\n  gap: 10px;\n  padding: 12px 14px 14px;\n  border-top: 1px solid var(--ekdp-line);\n  background: color-mix(in srgb, var(--ekdp-bg-secondary) 55%, var(--ekdp-surface));\n}\n.ekdp-cg-wheel-header {\n  display: flex;\n  align-items: baseline;\n  justify-content: space-between;\n  gap: 8px;\n}\n.ekdp-cg-wheel-label {\n  font-size: 12px;\n  font-weight: 500;\n  color: var(--ekdp-text-secondary);\n}\n.ekdp-cg-wheel-readout {\n  font-size: 13px;\n  font-weight: 600;\n  color: var(--ekdp-accent);\n  font-variant-numeric: tabular-nums;\n}\n.ekdp-cg-wheel-frame {\n  position: relative;\n  display: block;\n  height: 108px;\n  border: 1px solid var(--ekdp-line);\n  border-radius: 10px;\n  background: var(--ekdp-bg);\n  overflow: hidden;\n  user-select: none;\n}\n.ekdp-cg-wheel-highlight {\n  position: absolute;\n  left: 8px;\n  right: 8px;\n  top: 36px;\n  height: 36px;\n  border-radius: 7px;\n  background: color-mix(in srgb, var(--ekdp-accent) 11%, var(--ekdp-hover));\n  border: 1px solid color-mix(in srgb, var(--ekdp-accent) 26%, transparent);\n  pointer-events: none;\n}\n.ekdp-cg-wheel-col {\n  position: relative;\n  z-index: 1;\n  width: 100%;\n  height: 108px;\n  overflow-y: auto;\n  scroll-snap-type: y mandatory;\n  scrollbar-width: none;\n  padding: 36px 0;\n  outline: none;\n  -webkit-mask-image: linear-gradient(to bottom, transparent 0%, #000 30%, #000 70%, transparent 100%);\n  mask-image: linear-gradient(to bottom, transparent 0%, #000 30%, #000 70%, transparent 100%);\n}\n.ekdp-cg-wheel-col::-webkit-scrollbar {\n  display: none;\n}\n.ekdp-cg-wheel-col:focus-visible {\n  box-shadow: inset 0 0 0 2px var(--ekdp-accent);\n}\n.ekdp-cg-wheel-item {\n  width: 100%;\n  height: 36px;\n  padding: 0;\n  border: 0;\n  background: transparent;\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  scroll-snap-align: center;\n  font: 500 14px/1 var(--ekdp-font-ui);\n  color: var(--ekdp-text-muted);\n  font-variant-numeric: tabular-nums;\n  cursor: pointer;\n  transition: color 120ms ease;\n}\n.ekdp-cg-wheel-item:hover:not(:disabled) {\n  color: var(--ekdp-text);\n}\n.ekdp-cg-wheel-item.is-selected {\n  color: var(--ekdp-text);\n  font-weight: 600;\n  font-size: 15px;\n}\n\n.ekdp-cg-preset-row {\n  display: grid;\n  grid-template-columns: repeat(4, minmax(0, 1fr));\n  gap: 6px;\n}\n.ekdp-cg-preset-btn {\n  height: 28px;\n  padding: 0 4px;\n  border: 1px solid var(--ekdp-line);\n  border-radius: var(--ekdp-radius-sm, 6px);\n  background: var(--ekdp-surface);\n  color: var(--ekdp-text-secondary);\n  font: 500 12px/1 var(--ekdp-font-ui);\n  white-space: nowrap;\n  cursor: pointer;\n  transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;\n}\n.ekdp-cg-preset-btn:hover:not(:disabled) {\n  background: var(--ekdp-hover);\n  color: var(--ekdp-text);\n}\n.ekdp-cg-preset-btn.is-active {\n  border-color: color-mix(in srgb, var(--ekdp-accent) 45%, transparent);\n  background: color-mix(in srgb, var(--ekdp-accent) 13%, transparent);\n  color: var(--ekdp-accent);\n  font-weight: 600;\n}\n.ekdp-cg-preset-btn:disabled {\n  opacity: 0.5;\n  cursor: not-allowed;\n}\n\n.ekdp-cg-wheel-hint {\n  margin: 0;\n  font-size: 12px;\n  color: var(--ekdp-text-muted);\n  text-align: center;\n  font-variant-numeric: tabular-nums;\n}\n.ekdp-cg-action-row {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n}\n.ekdp-cg-session-status {\n  margin: 0;\n  font-size: 12px;\n  color: var(--ekdp-text-secondary);\n  text-align: center;\n}\n.ekdp-cg-session-alert {\n  padding: 8px 10px;\n  border-radius: var(--ekdp-radius-md, 8px);\n  border: 1px solid color-mix(in srgb, var(--ekdp-warning) 36%, var(--ekdp-line));\n  background: color-mix(in srgb, var(--ekdp-warning) 10%, var(--ekdp-surface));\n  color: var(--ekdp-text);\n  font-size: 12px;\n  line-height: 1.45;\n}\n.ekdp-cg-session-error {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  padding: 8px 10px;\n  border-radius: var(--ekdp-radius-md, 8px);\n  border: 1px solid color-mix(in srgb, var(--ekdp-danger) 38%, var(--ekdp-line));\n  background: color-mix(in srgb, var(--ekdp-danger) 10%, var(--ekdp-surface));\n}\n.ekdp-cg-session-error-text {\n  margin: 0;\n  font-size: 12px;\n  color: var(--ekdp-danger);\n  line-height: 1.45;\n}\n\n/* Pinned sessions list */\n.ekdp-cg-pinned-list {\n  display: flex;\n  flex-direction: column;\n  border-top: 1px solid var(--ekdp-line);\n}\n.ekdp-cg-pinned-item {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 10px;\n  padding: 10px 14px;\n  border-top: 1px solid var(--ekdp-line);\n}\n.ekdp-cg-pinned-item:first-child {\n  border-top: 0;\n}\n.ekdp-cg-pinned-meta {\n  display: flex;\n  flex-direction: column;\n  gap: 2px;\n  min-width: 0;\n  flex: 1 1 auto;\n}\n.ekdp-cg-pinned-name {\n  font-size: 12.5px;\n  font-weight: 500;\n  color: var(--ekdp-text);\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n.ekdp-cg-pinned-sub {\n  font-size: 11.5px;\n  color: var(--ekdp-text-muted);\n  font-variant-numeric: tabular-nums;\n}\n.ekdp-cg-pinned-empty {\n  padding: 11px 14px;\n  font-size: 12px;\n  color: var(--ekdp-text-muted);\n  line-height: 1.45;\n}\n\n/* Collapsible fold cards (Advanced & Guide) */\n.ekdp-cg-fold-card {\n  border: 1px solid var(--ekdp-line);\n  border-radius: var(--ekdp-radius-lg, 12px);\n  background: var(--ekdp-surface);\n  overflow: hidden;\n}\n.ekdp-cg-fold-head {\n  width: 100%;\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 10px;\n  padding: 11px 14px;\n  border: 0;\n  background: color-mix(in srgb, var(--ekdp-bg-secondary) 65%, var(--ekdp-surface));\n  color: var(--ekdp-text);\n  font: 500 12.5px/1.4 var(--ekdp-font-ui);\n  text-align: left;\n  cursor: pointer;\n}\n.ekdp-cg-fold-head:hover {\n  background: var(--ekdp-hover);\n}\n.ekdp-cg-fold-head:focus-visible {\n  outline: 2px solid var(--ekdp-accent);\n  outline-offset: -2px;\n}\n.ekdp-cg-fold-head-copy {\n  display: flex;\n  flex-direction: column;\n  gap: 1px;\n  min-width: 0;\n}\n.ekdp-cg-fold-title {\n  font-size: 12.5px;\n  font-weight: 600;\n  color: var(--ekdp-text);\n}\n.ekdp-cg-fold-sub {\n  font-size: 11.5px;\n  font-weight: 400;\n  color: var(--ekdp-text-muted);\n}\n.ekdp-cg-fold-chevron {\n  flex: none;\n  font-size: 11.5px;\n  color: var(--ekdp-text-secondary);\n  white-space: nowrap;\n}\n.ekdp-cg-fold-body {\n  border-top: 1px solid var(--ekdp-line);\n}\n\n/* Advanced settings rows */\n.ekdp-cg-adv-row {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 10px;\n  padding: 10px 14px;\n  border-top: 1px solid var(--ekdp-line);\n}\n.ekdp-cg-adv-row:first-child {\n  border-top: 0;\n}\n.ekdp-cg-adv-label {\n  font-size: 12.5px;\n  font-weight: 500;\n  color: var(--ekdp-text);\n}\n.ekdp-cg-num-wrap {\n  display: flex;\n  flex-direction: column;\n  align-items: flex-end;\n  gap: 3px;\n  flex: none;\n}\n.ekdp-cg-adv-unit-wrap {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n}\n.ekdp-cg-input-sm,\n.ekdp-cg-adv-unit-wrap .ekdp-kit-input {\n  width: 72px;\n  height: 28px;\n  padding: 0 8px;\n  border: 1px solid var(--ekdp-border);\n  border-radius: var(--ekdp-radius-sm, 6px);\n  background: var(--ekdp-bg);\n  color: var(--ekdp-text);\n  font: 500 12px/1 var(--ekdp-font-ui);\n  text-align: right;\n  font-variant-numeric: tabular-nums;\n  outline: none;\n}\n.ekdp-cg-input-sm:focus,\n.ekdp-cg-adv-unit-wrap .ekdp-kit-input:focus {\n  border-color: var(--ekdp-accent);\n}\n.ekdp-cg-input-sm.is-invalid,\n.ekdp-cg-adv-unit-wrap .ekdp-kit-input.is-invalid {\n  border-color: var(--ekdp-danger);\n}\n.ekdp-cg-adv-unit {\n  font-size: 12px;\n  color: var(--ekdp-text-muted);\n  min-width: 22px;\n}\n.ekdp-cg-field-issue {\n  font-size: 11px;\n  color: var(--ekdp-danger);\n  text-align: right;\n}\n\n/* Flowchart guide inside fold card */\n.ekdp-cg-guide-inner {\n  display: flex;\n  flex-direction: column;\n  gap: 10px;\n  padding: 12px 14px 14px;\n}\n.ekdp-cg-guide-tabs {\n  display: grid;\n  grid-template-columns: repeat(2, minmax(0, 1fr));\n  gap: 4px;\n  padding: 3px;\n  border: 1px solid var(--ekdp-line);\n  border-radius: var(--ekdp-radius-md, 8px);\n  background: var(--ekdp-bg-secondary);\n}\n.ekdp-cg-guide-tab {\n  height: 28px;\n  padding: 0 6px;\n  border: 1px solid transparent;\n  border-radius: var(--ekdp-radius-sm, 6px);\n  background: transparent;\n  color: var(--ekdp-text-secondary);\n  font: 500 12px/1 var(--ekdp-font-ui);\n  white-space: nowrap;\n  cursor: pointer;\n}\n.ekdp-cg-guide-tab.is-active {\n  background: color-mix(in srgb, var(--ekdp-accent) 14%, var(--ekdp-surface));\n  border-color: color-mix(in srgb, var(--ekdp-accent) 32%, transparent);\n  color: var(--ekdp-accent);\n  font-weight: 600;\n}\n.ekdp-cg-flow {\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n}\n.ekdp-cg-flow-node {\n  display: flex;\n  flex-direction: column;\n  gap: 4px;\n  padding: 9px 11px;\n  border: 1px solid var(--ekdp-line);\n  border-radius: var(--ekdp-radius-md, 8px);\n  background: var(--ekdp-bg-secondary);\n}\n.ekdp-cg-flow-node.is-info {\n  border-color: color-mix(in srgb, var(--ekdp-accent) 30%, var(--ekdp-line));\n  background: color-mix(in srgb, var(--ekdp-accent) 7%, var(--ekdp-surface));\n}\n.ekdp-cg-flow-node.is-success {\n  border-color: color-mix(in srgb, var(--ekdp-success) 34%, var(--ekdp-line));\n  background: color-mix(in srgb, var(--ekdp-success) 8%, var(--ekdp-surface));\n}\n.ekdp-cg-flow-node.is-warning {\n  border-color: color-mix(in srgb, var(--ekdp-warning) 36%, var(--ekdp-line));\n  background: color-mix(in srgb, var(--ekdp-warning) 8%, var(--ekdp-surface));\n}\n.ekdp-cg-flow-node-head {\n  display: flex;\n  align-items: center;\n  flex-wrap: wrap;\n  gap: 6px;\n}\n.ekdp-cg-flow-tag {\n  display: inline-flex;\n  align-items: center;\n  height: 18px;\n  padding: 0 6px;\n  border-radius: 999px;\n  font-size: 11px;\n  font-weight: 600;\n  color: var(--ekdp-text-secondary);\n  background: var(--ekdp-hover);\n}\n.ekdp-cg-flow-tag.is-info {\n  color: var(--ekdp-accent);\n  background: color-mix(in srgb, var(--ekdp-accent) 14%, transparent);\n}\n.ekdp-cg-flow-tag.is-success {\n  color: var(--ekdp-success);\n  background: color-mix(in srgb, var(--ekdp-success) 14%, transparent);\n}\n.ekdp-cg-flow-tag.is-warning {\n  color: var(--ekdp-warning);\n  background: color-mix(in srgb, var(--ekdp-warning) 16%, transparent);\n}\n.ekdp-cg-flow-node-title {\n  font-size: 12px;\n  font-weight: 600;\n  color: var(--ekdp-text);\n}\n.ekdp-cg-flow-node-desc {\n  margin: 0;\n  font-size: 11.5px;\n  line-height: 1.5;\n  color: var(--ekdp-text-secondary);\n}\n.ekdp-cg-flow-connector {\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  gap: 5px;\n  color: var(--ekdp-text-muted);\n  font-size: 11.5px;\n  padding: 1px 0;\n}\n.ekdp-cg-flow-arrow-svg {\n  flex: none;\n}\n.ekdp-cg-flow-branches {\n  display: flex;\n  flex-direction: column;\n  gap: 7px;\n  padding-left: 10px;\n  border-left: 2px dashed var(--ekdp-border);\n}\n\n/* Tab 2: Analytics & receipts */\n.ekdp-cg-stats-sec {\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n  min-width: 0;\n}\n.ekdp-cg-stats-top {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n}\n.ekdp-cg-stats-label {\n  margin: 0;\n  font-size: 12.5px;\n  font-weight: 600;\n  color: var(--ekdp-text);\n}\n.ekdp-cg-kpis {\n  display: grid;\n  grid-template-columns: repeat(2, minmax(0, 1fr));\n}\n.ekdp-cg-kpi {\n  display: flex;\n  flex-direction: column;\n  gap: 3px;\n  padding: 12px 14px;\n  border-left: 1px solid var(--ekdp-line);\n  min-width: 0;\n}\n.ekdp-cg-kpi:nth-child(odd) {\n  border-left: 0;\n}\n.ekdp-cg-kpi:nth-child(n + 3) {\n  border-top: 1px solid var(--ekdp-line);\n}\n.ekdp-cg-kpi-label {\n  font-size: 11.5px;\n  color: var(--ekdp-text-muted);\n}\n.ekdp-cg-kpi-value {\n  display: flex;\n  align-items: center;\n  min-height: 26px;\n  font-size: 18px;\n  font-weight: 600;\n  font-variant-numeric: tabular-nums;\n  color: var(--ekdp-text);\n}\n.ekdp-cg-kpi-note {\n  font-size: 11.5px;\n  color: var(--ekdp-text-muted);\n  font-variant-numeric: tabular-nums;\n  line-height: 1.4;\n}\n.ekdp-cg-note {\n  margin: 0;\n  padding: 10px 14px;\n  border-top: 1px solid var(--ekdp-line);\n  font-size: 12px;\n  color: var(--ekdp-text-muted);\n}\n\n.ekdp-cg-models {\n  display: flex;\n  flex-direction: column;\n  gap: 7px;\n  padding: 10px 14px 12px;\n  border-top: 1px solid var(--ekdp-line);\n}\n.ekdp-cg-model-row {\n  display: grid;\n  grid-template-columns: minmax(70px, 1.2fr) minmax(44px, 1fr) 48px 66px;\n  align-items: center;\n  gap: 8px;\n  font-size: 12px;\n  font-variant-numeric: tabular-nums;\n}\n.ekdp-cg-model-name {\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n  color: var(--ekdp-text);\n}\n.ekdp-cg-model-rate,\n.ekdp-cg-model-speed {\n  text-align: right;\n  font-size: 11.5px;\n  color: var(--ekdp-text-muted);\n  white-space: nowrap;\n}\n\n.ekdp-cg-segmented {\n  display: inline-flex;\n  padding: 2px;\n  border: 1px solid var(--ekdp-line);\n  border-radius: 7px;\n  background: var(--ekdp-bg-secondary);\n  gap: 2px;\n}\n.ekdp-cg-seg-btn {\n  height: 22px;\n  padding: 0 8px;\n  border: 0;\n  border-radius: 5px;\n  background: transparent;\n  color: var(--ekdp-text-secondary);\n  font: 500 11.5px/1 var(--ekdp-font-ui);\n  cursor: pointer;\n}\n.ekdp-cg-seg-btn.is-active {\n  background: color-mix(in srgb, var(--ekdp-accent) 14%, var(--ekdp-surface));\n  color: var(--ekdp-accent);\n  font-weight: 600;\n}\n\n.ekdp-cg-spark-wrap {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n  padding: 12px 14px;\n}\n.ekdp-cg-spark {\n  display: flex;\n  align-items: flex-end;\n  gap: 6px;\n  height: 74px;\n  padding-bottom: 4px;\n  border-bottom: 1px solid var(--ekdp-line);\n}\n.ekdp-cg-spark-col {\n  flex: 1 1 0;\n  max-width: 44px;\n  height: 100%;\n  display: flex;\n  align-items: flex-end;\n}\n.ekdp-cg-spark-bar {\n  width: 100%;\n  border-radius: 3px 3px 0 0;\n  background: color-mix(in srgb, var(--ekdp-text) 24%, var(--ekdp-bg-secondary));\n  display: flex;\n  flex-direction: column;\n  justify-content: flex-end;\n  overflow: hidden;\n}\n.ekdp-cg-spark-bar.is-empty {\n  height: 2px !important;\n  opacity: 0.35;\n}\n.ekdp-cg-spark-hit {\n  width: 100%;\n  background: var(--ekdp-accent);\n  border-radius: 2px 2px 0 0;\n}\n.ekdp-cg-spark-legend {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  flex-wrap: wrap;\n  gap: 6px 10px;\n  font-size: 11.5px;\n  color: var(--ekdp-text-muted);\n}\n.ekdp-cg-legend-items {\n  display: inline-flex;\n  align-items: center;\n  gap: 10px;\n}\n.ekdp-cg-legend-dot {\n  display: inline-block;\n  width: 8px;\n  height: 8px;\n  border-radius: 2px;\n  margin-right: 4px;\n  vertical-align: middle;\n}\n.ekdp-cg-legend-dot.is-hit {\n  background: var(--ekdp-accent);\n}\n.ekdp-cg-legend-dot.is-other {\n  background: color-mix(in srgb, var(--ekdp-text) 24%, var(--ekdp-bg-secondary));\n}\n.ekdp-cg-legend-total {\n  font-variant-numeric: tabular-nums;\n}\n\n.ekdp-cg-ret-body {\n  display: flex;\n  flex-direction: column;\n  gap: 10px;\n  padding: 12px 14px;\n}\n.ekdp-cg-retention-head {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n}\n.ekdp-cg-retention-head .ekdp-cg-kpi-label {\n  white-space: nowrap;\n  flex-shrink: 0;\n}\n.ekdp-cg-retention-head .ekdp-kit-select {\n  width: auto;\n  flex: 1 1 auto;\n  min-width: 0;\n  max-width: 220px;\n}\n.ekdp-cg-ret-list {\n  display: flex;\n  flex-direction: column;\n  gap: 7px;\n}\n.ekdp-cg-ret-row {\n  display: grid;\n  grid-template-columns: 60px minmax(0, 1fr) 84px;\n  align-items: center;\n  gap: 8px;\n  font-size: 12px;\n  font-variant-numeric: tabular-nums;\n}\n.ekdp-cg-ret-label {\n  color: var(--ekdp-text-secondary);\n  white-space: nowrap;\n}\n.ekdp-cg-ret-val {\n  text-align: right;\n  font-size: 11.5px;\n  color: var(--ekdp-text-muted);\n  white-space: nowrap;\n}\n.ekdp-cg-meter {\n  display: block;\n  height: 6px;\n  border-radius: 999px;\n  background: var(--ekdp-hover);\n  overflow: hidden;\n}\n.ekdp-cg-meter-fill {\n  display: block;\n  height: 100%;\n  border-radius: 999px;\n  background: var(--ekdp-accent);\n}\n\n.ekdp-cg-receipts {\n  display: flex;\n  flex-direction: column;\n}\n.ekdp-cg-receipt {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  gap: 4px 8px;\n  padding: 10px 14px;\n  border-top: 1px solid var(--ekdp-line);\n  font-size: 12px;\n}\n.ekdp-cg-receipt:first-child {\n  border-top: 0;\n}\n.ekdp-cg-receipt > .ekdp-kit-badge,\n.ekdp-cg-receipt > .ekdp-cg-badge {\n  flex-shrink: 0;\n}\n.ekdp-cg-receipt-session {\n  flex: 1 1 0;\n  min-width: 0;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n  color: var(--ekdp-text);\n  font-weight: 500;\n}\n.ekdp-cg-receipt-time {\n  margin-left: auto;\n  flex-shrink: 0;\n  white-space: nowrap;\n  font-size: 11px;\n  color: var(--ekdp-text-muted);\n  font-variant-numeric: tabular-nums;\n}\n.ekdp-cg-receipt-note {\n  flex: 1 0 100%;\n  font-size: 11.5px;\n  color: var(--ekdp-text-muted);\n  line-height: 1.45;\n}\n.ekdp-cg-receipt-note.is-anomaly {\n  color: var(--ekdp-warning);\n}\n\n.ekdp-cg-reading-status {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  padding: 10px 14px;\n  font-size: 12px;\n  color: var(--ekdp-text-muted);\n  border-bottom: 1px solid var(--ekdp-line);\n}\n.ekdp-cg-empty-box {\n  padding: 14px;\n  font-size: 12px;\n  color: var(--ekdp-text-muted);\n  line-height: 1.5;\n}\n.ekdp-cg-status-toast {\n  margin: 0;\n  padding: 8px 12px;\n  border-radius: var(--ekdp-radius-md, 8px);\n  background: var(--ekdp-hover);\n  color: var(--ekdp-text-secondary);\n  font-size: 12px;\n  text-align: center;\n}\n\n@container (min-width: 560px) {\n  .ekdp-cg-kpis {\n    grid-template-columns: repeat(4, minmax(0, 1fr));\n  }\n  .ekdp-cg-kpi:nth-child(n + 3) {\n    border-top: 0;\n  }\n  .ekdp-cg-kpi:nth-child(odd) {\n    border-left: 1px solid var(--ekdp-line);\n  }\n  .ekdp-cg-kpi:first-child {\n    border-left: 0;\n  }\n}\n";

// plugins/cache-guard-src/src/ui/dom.js
var PLUGIN_ID = "kimicode-plus.cache-guard";
var STYLE_ATTR = "data-ekdp-cg-style";
var STYLE_VALUE = "renderer";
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

// plugins/cache-guard-src/src/ui/guide.js
var SVG_NS = "http://www.w3.org/2000/svg";
function createArrowSvg(doc) {
  const svg = doc.createElementNS(SVG_NS, "svg");
  for (const [k, v] of Object.entries({
    class: "ekdp-cg-flow-arrow-svg",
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
  const row = createNode(doc, "div", "ekdp-cg-flow-connector");
  row.append(createArrowSvg(doc));
  if (label) row.append(createNode(doc, "span", "ekdp-cg-flow-edge", label));
  return row;
}
function createFlowNode(doc, { tag, title, desc, tone = "neutral" }) {
  const box = createNode(doc, "div", `ekdp-cg-flow-node is-${tone}`);
  const head = createNode(doc, "div", "ekdp-cg-flow-node-head");
  if (tag) head.append(createNode(doc, "span", `ekdp-cg-flow-tag is-${tone}`, tag));
  head.append(createNode(doc, "strong", "ekdp-cg-flow-node-title", title));
  box.append(head);
  if (desc) box.append(createNode(doc, "p", "ekdp-cg-flow-node-desc", desc));
  return box;
}
function buildKeepAliveFlow(doc) {
  const wrap = createNode(doc, "div", "ekdp-cg-flow");
  wrap.dataset.ekdpFlow = "keepalive";
  wrap.append(
    createFlowNode(doc, {
      tag: "步骤 1",
      title: "单次选 1–8 小时，或标记为常驻会话",
      desc: "滑动滚轮选定保多久，不用填次数；标记常驻后聊完离开自动续保，未标记的临时任务绝不误保。",
      tone: "info"
    }),
    createFlowConnector(doc, "空闲达到保活间隔后"),
    createFlowNode(doc, {
      tag: "步骤 2",
      title: "核对额度后，发送一次短请求",
      desc: "官方 K3.2 Flash 使用临时副本，核实成功后自动清理。副本命中只代表这次保活读取了缓存，原会话以你下次提问时的结果为准。其他模型仍在原会话保活。每次请求都会消耗额度。",
      tone: "success"
    }),
    createFlowConnector(doc, "遇到收尾或低额度情况时")
  );
  const branches = createNode(doc, "div", "ekdp-cg-flow-branches");
  branches.append(
    createFlowNode(doc, {
      tag: "保活临期结束",
      title: "可选：趁缓存还热自动压缩一次",
      desc: "仅对已标记且很重的会话生效，在最后几分钟缓存未凉时自动瘦身；缓存已凉绝不冷压。",
      tone: "neutral"
    }),
    createFlowNode(doc, {
      tag: "额度快见底",
      title: "立刻停保活，把额度留给主任务",
      desc: "低于低额度保护线或触发异常时立即停止保活，绝不把最后额度耗在保活上。",
      tone: "warning"
    })
  );
  wrap.append(
    branches,
    createFlowConnector(doc, "若主任务仍遇 429 限流暂停"),
    createFlowNode(doc, {
      tag: "步骤 3",
      title: "额度一刷新优先续跑原任务（或一键切备用号）",
      desc: "续跑优先级永远高于保活，绝不让保活抢跑；配置了多账号时也可直接切备用号接着跑当前回合。",
      tone: "info"
    })
  );
  return wrap;
}
function buildAccountsFlow(doc) {
  const wrap = createNode(doc, "div", "ekdp-cg-flow");
  wrap.dataset.ekdpFlow = "accounts";
  wrap.append(
    createFlowNode(doc, {
      tag: "步骤 1",
      title: "系统钥匙串托管多账号 + 多窗口对比",
      desc: "在「设置 → 账户」加密保存多个订阅账号，统一对比 5 小时、每周、月度与钱包余量，自动推荐最健康候补。",
      tone: "info"
    }),
    createFlowConnector(doc, "手动直切或主任务撞 429 限流")
  );
  const branches = createNode(doc, "div", "ekdp-cg-flow-branches");
  branches.append(
    createFlowNode(doc, {
      tag: "全部空闲",
      title: "零中断原子直切",
      desc: "先备份原凭据再写入新号，不退出客户端，现有全部对话完整保留。",
      tone: "success"
    }),
    createFlowNode(doc, {
      tag: "有会话运行中",
      title: "默认排队 / 二次确认直切",
      desc: "主操作为等空闲自动切；急需切号也可经二次确认立即直切。",
      tone: "info"
    })
  );
  wrap.append(
    branches,
    createFlowConnector(doc, "切号提交完成"),
    createFlowNode(doc, {
      tag: "步骤 2",
      title: "自动清理旧号保活状态 + 无痕续跑",
      desc: "切号瞬间自动清空旧账号的保活任务防止串号，保留常驻标记偏好，并按授权继续当前失败回合。",
      tone: "success"
    })
  );
  return wrap;
}
function readStoredOpen(storageKey, fallback) {
  if (!storageKey) return fallback;
  try {
    const val = globalThis.localStorage?.getItem?.(storageKey);
    if (val === "open") return true;
    if (val === "closed" || val === "1") return false;
    return fallback;
  } catch {
    return fallback;
  }
}
function writeStoredOpen(storageKey, open) {
  if (!storageKey) return;
  try {
    globalThis.localStorage?.setItem?.(storageKey, open ? "open" : "closed");
  } catch {
  }
}
function createOnboardingGuide(doc, { defaultFlow = "keepalive", initialOpen = false, storageKey = "ekdp:cg:guide-open" } = {}) {
  const disposers = [];
  let open = readStoredOpen(storageKey, Boolean(initialOpen));
  let activeFlow = defaultFlow === "accounts" ? "accounts" : "keepalive";
  const root = createNode(doc, "section", "ekdp-cg-fold-card ekdp-cg-guide-card");
  root.dataset.ekdpCgGuide = "true";
  const headBtn = createNode(doc, "button", "ekdp-cg-fold-head");
  headBtn.type = "button";
  const headCopy = createNode(doc, "span", "ekdp-cg-fold-head-copy");
  headCopy.append(
    createNode(doc, "span", "ekdp-cg-fold-title", "新手引导 · 工作原理图解"),
    createNode(doc, "small", "ekdp-cg-fold-sub", "一图看懂缓存保活、临期趁热压缩与多账号直切接力")
  );
  const chevron = createNode(doc, "span", "ekdp-cg-fold-chevron", "展开图解 ▾");
  headBtn.append(headCopy, chevron);
  const body = createNode(doc, "div", "ekdp-cg-fold-body ekdp-cg-guide-body");
  const inner = createNode(doc, "div", "ekdp-cg-guide-inner");
  const switcher = createNode(doc, "div", "ekdp-cg-guide-tabs");
  switcher.setAttribute("role", "tablist");
  switcher.setAttribute("aria-label", "原理流程图切换");
  const keepAliveTab = createNode(doc, "button", "ekdp-cg-guide-tab", "保活 · 压缩 · 续跑");
  keepAliveTab.type = "button";
  keepAliveTab.setAttribute("role", "tab");
  const accountsTab = createNode(doc, "button", "ekdp-cg-guide-tab", "多账号直切接力");
  accountsTab.type = "button";
  accountsTab.setAttribute("role", "tab");
  switcher.append(keepAliveTab, accountsTab);
  const keepAlivePane = buildKeepAliveFlow(doc);
  const accountsPane = buildAccountsFlow(doc);
  inner.append(switcher, keepAlivePane, accountsPane);
  body.append(inner);
  root.append(headBtn, body);
  function render() {
    root.classList.toggle("is-open", open);
    body.hidden = !open;
    chevron.textContent = open ? "收起 ▴" : "展开图解 ▾";
    headBtn.setAttribute("aria-expanded", String(open));
    const isKeepAlive = activeFlow === "keepalive";
    keepAliveTab.classList.toggle("is-active", isKeepAlive);
    keepAliveTab.setAttribute("aria-selected", String(isKeepAlive));
    accountsTab.classList.toggle("is-active", !isKeepAlive);
    accountsTab.setAttribute("aria-selected", String(!isKeepAlive));
    keepAlivePane.hidden = !isKeepAlive;
    accountsPane.hidden = isKeepAlive;
  }
  function setOpen(next, persist = true) {
    open = Boolean(next);
    if (persist) writeStoredOpen(storageKey, open);
    render();
  }
  disposers.push(
    listen(headBtn, "click", () => setOpen(!open, true)),
    listen(keepAliveTab, "click", () => {
      activeFlow = "keepalive";
      if (!open) setOpen(true, true);
      else render();
    }),
    listen(accountsTab, "click", () => {
      activeFlow = "accounts";
      if (!open) setOpen(true, true);
      else render();
    })
  );
  render();
  return {
    node: root,
    isOpen: () => open,
    setOpen,
    toggle() {
      setOpen(!open, true);
    },
    setFlow(flow) {
      activeFlow = flow === "accounts" ? "accounts" : "keepalive";
      setOpen(true, false);
    },
    dispose() {
      disposeKitList(disposers);
      root.remove();
    }
  };
}

// plugins/cache-guard-src/src/ui/session-card.js
var WHEEL_ITEM_HEIGHT = 36;
function getViewHours(view) {
  if (!view || typeof view !== "object") return null;
  if (view.pinned && Number(view.pinnedDurationMinutes) > 0) {
    return clampLeaseHours(Math.round(Number(view.pinnedDurationMinutes) / 60));
  }
  if (view.untilAt) {
    const ms = new Date(view.untilAt).getTime() - Date.now();
    if (Number.isFinite(ms) && ms > 0) {
      return clampLeaseHours(Math.round(ms / 36e5));
    }
  }
  if (Number(view.durationMinutes) > 0) {
    return clampLeaseHours(Math.round(Number(view.durationMinutes) / 60));
  }
  return null;
}
function createSessionLeaseCard(ctx, doc, controller, options = {}) {
  const { state } = controller;
  const kit = ctx.ui?.kit;
  const disposers = [];
  const badgeDisposers = [];
  const card = createNode(doc, "section", "ekdp-cg-card ekdp-cg-session-card");
  card.dataset.ekdpCgSessionCard = "true";
  const headRow = createNode(doc, "div", "ekdp-cg-card-row");
  const headCopy = createNode(doc, "div", "ekdp-cg-card-copy");
  const titleLine = createNode(doc, "div", "ekdp-cg-card-title-line");
  const titleEl = createNode(doc, "h3", "ekdp-cg-card-title", "当前会话");
  const badgeSlot = createNode(doc, "span", "ekdp-cg-badge-slot");
  titleLine.append(titleEl, badgeSlot);
  const subtitleEl = createNode(doc, "p", "ekdp-cg-card-desc", "");
  headCopy.append(titleLine, subtitleEl);
  const pinBtn = createNode(doc, "button", "ekdp-cg-pin-btn", "☆ 标记常驻");
  pinBtn.type = "button";
  pinBtn.dataset.ekdpCgPin = "true";
  pinBtn.setAttribute("aria-pressed", "false");
  disposers.push(listen(pinBtn, "click", () => {
    if (state.saving || !state.id) return;
    void controller.togglePin();
  }));
  headRow.append(headCopy, pinBtn);
  const wheelSection = createNode(doc, "div", "ekdp-cg-wheel-section");
  const wheelHeader = createNode(doc, "div", "ekdp-cg-wheel-header");
  wheelHeader.append(createNode(doc, "span", "ekdp-cg-wheel-label", "保活时长（最长 8 小时）"));
  const wheelReadout = createNode(doc, "span", "ekdp-cg-wheel-readout", "2 小时");
  wheelHeader.append(wheelReadout);
  const wheelFrame = createNode(doc, "div", "ekdp-cg-wheel-frame");
  wheelFrame.setAttribute("aria-label", "保活时长轮盘选择器");
  const wheelHighlight = createNode(doc, "div", "ekdp-cg-wheel-highlight");
  wheelHighlight.setAttribute("aria-hidden", "true");
  const wheelCol = createNode(doc, "div", "ekdp-cg-wheel-col");
  wheelCol.setAttribute("role", "listbox");
  wheelCol.setAttribute("aria-label", "保活小时数");
  wheelCol.tabIndex = 0;
  let snapTimer;
  let ignoreScrollUntil = 0;
  function scrollWheelToIndex(index, smooth = true) {
    const top = Math.max(0, Math.min(HOUR_OPTIONS.length - 1, index)) * WHEEL_ITEM_HEIGHT;
    ignoreScrollUntil = Date.now() + (smooth ? 260 : 80);
    if (typeof wheelCol.scrollTo === "function") {
      try {
        wheelCol.scrollTo({ top, behavior: smooth ? "smooth" : "auto" });
        return;
      } catch {
      }
    }
    wheelCol.scrollTop = top;
  }
  const wheelItems = /* @__PURE__ */ new Map();
  HOUR_OPTIONS.forEach((hours, idx) => {
    const item = createNode(doc, "button", "ekdp-cg-wheel-item", `${hours} 小时`);
    item.type = "button";
    item.setAttribute("role", "option");
    item.dataset.hours = String(hours);
    disposers.push(listen(item, "click", () => {
      if (state.saving) return;
      controller.setHours(hours);
      scrollWheelToIndex(idx, true);
    }));
    wheelItems.set(hours, item);
    wheelCol.append(item);
  });
  disposers.push(
    listen(wheelCol, "scroll", () => {
      if (Date.now() < ignoreScrollUntil) return;
      clearTimeout(snapTimer);
      snapTimer = setTimeout(() => {
        if (state.saving) return;
        const idx = Math.max(0, Math.min(HOUR_OPTIONS.length - 1, Math.round((wheelCol.scrollTop || 0) / WHEEL_ITEM_HEIGHT)));
        const h = HOUR_OPTIONS[idx];
        if (h !== state.hoursDraft) controller.setHours(h);
      }, 65);
    }),
    listen(wheelCol, "keydown", (event) => {
      if (state.saving) return;
      if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
        event.preventDefault();
        const next = clampLeaseHours(state.hoursDraft - 1);
        controller.setHours(next);
        scrollWheelToIndex(HOUR_OPTIONS.indexOf(next), true);
      } else if (event.key === "ArrowDown" || event.key === "ArrowRight") {
        event.preventDefault();
        const next = clampLeaseHours(state.hoursDraft + 1);
        controller.setHours(next);
        scrollWheelToIndex(HOUR_OPTIONS.indexOf(next), true);
      }
    }),
    () => clearTimeout(snapTimer)
  );
  wheelFrame.append(wheelHighlight, wheelCol);
  const presetRow = createNode(doc, "div", "ekdp-cg-preset-row");
  presetRow.setAttribute("role", "group");
  presetRow.setAttribute("aria-label", "快捷时长");
  const presetBtns = /* @__PURE__ */ new Map();
  for (const hours of PRESET_HOURS) {
    const btn = createNode(doc, "button", "ekdp-cg-preset-btn", `${hours} 小时`);
    btn.type = "button";
    btn.dataset.presetHours = String(hours);
    disposers.push(listen(btn, "click", () => {
      if (state.saving) return;
      controller.setHours(hours);
      scrollWheelToIndex(HOUR_OPTIONS.indexOf(hours), true);
    }));
    presetBtns.set(hours, btn);
    presetRow.append(btn);
  }
  const wheelHint = createNode(doc, "p", "ekdp-cg-wheel-hint", "");
  const actionStopped = createNode(doc, "div", "ekdp-cg-action-row");
  const startBtn = createNode(doc, "button", "ekdp-cg-btn ekdp-cg-btn--lg ekdp-cg-btn--primary ekdp-cg-btn--grow", "单次保活 2 小时");
  startBtn.type = "button";
  startBtn.dataset.ekdpCgStart = "true";
  disposers.push(listen(startBtn, "click", () => {
    if (state.saving || !state.id) return;
    void controller.start();
  }));
  actionStopped.append(startBtn);
  const actionRunning = createNode(doc, "div", "ekdp-cg-action-row");
  actionRunning.hidden = true;
  const extendBtn = createNode(doc, "button", "ekdp-cg-btn ekdp-cg-btn--lg ekdp-cg-btn--grow", "延长 1 小时");
  extendBtn.type = "button";
  extendBtn.dataset.ekdpCgExtend = "true";
  disposers.push(listen(extendBtn, "click", () => {
    if (state.saving || !state.id) return;
    void controller.extendOneHour();
  }));
  const stopBtn = createNode(doc, "button", "ekdp-cg-btn ekdp-cg-btn--lg ekdp-cg-btn--danger-ghost", "停止保活");
  stopBtn.type = "button";
  stopBtn.dataset.ekdpCgStop = "true";
  disposers.push(listen(stopBtn, "click", () => {
    if (state.saving || !state.id) return;
    void controller.stop();
  }));
  actionRunning.append(extendBtn, stopBtn);
  const statusLine = createNode(doc, "p", "ekdp-cg-session-status");
  statusLine.setAttribute("role", "status");
  statusLine.hidden = true;
  const alertBox = createNode(doc, "div", "ekdp-cg-session-alert");
  alertBox.setAttribute("role", "status");
  alertBox.hidden = true;
  const errorBox = createNode(doc, "div", "ekdp-cg-session-error");
  const errorTextEl = createNode(doc, "p", "ekdp-cg-session-error-text");
  errorTextEl.setAttribute("role", "alert");
  const retryBtn = createNode(doc, "button", "ekdp-cg-btn ekdp-cg-btn--ghost", "重试读取");
  retryBtn.type = "button";
  disposers.push(listen(retryBtn, "click", () => {
    if (state.saving || state.loading || !state.id) return;
    void controller.load(true);
  }));
  errorBox.append(errorTextEl, retryBtn);
  errorBox.hidden = true;
  wheelSection.append(wheelHeader, wheelFrame, presetRow, wheelHint, actionStopped, actionRunning, statusLine, alertBox, errorBox);
  card.append(headRow, wheelSection);
  function renderBadge(label, tone) {
    disposeKitList(badgeDisposers);
    badgeSlot.replaceChildren();
    if (kit?.createBadge) {
      const badge = kit.createBadge({ label, tone });
      badgeDisposers.push(badge);
      badgeSlot.append(badge);
      return;
    }
    badgeSlot.append(createNode(doc, "span", `ekdp-cg-badge ekdp-cg-badge--${tone}`, label));
  }
  let lastWheelHours = null;
  let wheelSynced = false;
  function render() {
    const view = state.view;
    const hours = clampLeaseHours(state.hoursDraft);
    const hasSession = Boolean(state.id);
    const hasView = Boolean(
      hasSession && view && typeof view === "object" && view.sessionId === state.id && typeof view.effectiveEnabled === "boolean"
    );
    const isUnconfirmed = Boolean(state.saveUnconfirmed);
    const isReadFailed = Boolean(state.readFailed);
    const hasReliableView = hasSession && hasView && !isReadFailed && !isUnconfirmed;
    const canMutate = hasReliableView && !state.saving && !state.loading;
    const isRunning = hasReliableView && Boolean(view.inFlight || view.leaseId && view.effectiveEnabled && view.state !== "stopped");
    const isPinned = hasReliableView && Boolean(view.pinned);
    const stopAlert = hasReliableView ? friendlyStopAlert(view.stoppedReason, view.stoppedDetail) : "";
    const activeHours = isRunning ? getViewHours(view) : null;
    const atMaxHours = (activeHours !== null ? activeHours : hours) >= MAX_LEASE_HOURS;
    const sessionTitle = options.getSessionTitle?.(state.id) || state.pinnedItems?.find?.((item) => item.sessionId === state.id)?.title || "";
    subtitleEl.textContent = !hasSession ? "请先打开一个对话，再在这里开启保活或标记常驻。" : sessionTitle || "单次保活到期自动结束；标记常驻后聊完离开自动续保。";
    if (!hasSession) {
      renderBadge("未打开会话", "neutral");
    } else if (state.saving) {
      renderBadge("保存中…", "neutral");
    } else if (state.loading && !hasView) {
      renderBadge("读取中…", "neutral");
    } else if (state.loading) {
      renderBadge("刷新中…", "neutral");
    } else if (isUnconfirmed) {
      renderBadge("状态待确认", "warning");
    } else if (isReadFailed) {
      renderBadge("读取失败", "warning");
    } else if (!hasView) {
      renderBadge("状态未知", "warning");
    } else if (isRunning) {
      const modeLabel = isPinned ? "常驻保活中" : "单次保活中";
      renderBadge(activeHours !== null ? `${modeLabel} · ${activeHours} 小时` : modeLabel, "success");
    } else if (isPinned) {
      renderBadge(view.globalEnabled ? "离开后自动续保" : "已标记（全局已停）", view.globalEnabled ? "info" : "neutral");
    } else if (stopAlert) {
      renderBadge("保活已暂停", "warning");
    } else {
      renderBadge("未开启", "neutral");
    }
    pinBtn.hidden = !hasSession;
    pinBtn.classList.toggle("is-pinned", isPinned);
    pinBtn.setAttribute("aria-pressed", hasReliableView ? String(isPinned) : "mixed");
    pinBtn.textContent = !hasReliableView ? state.loading ? "常驻状态读取中" : "常驻状态未知" : isPinned ? "★ 已标记常驻" : "☆ 标记常驻";
    pinBtn.disabled = !canMutate;
    wheelSection.hidden = !hasSession;
    wheelReadout.textContent = `${hours} 小时`;
    for (const [h, item] of wheelItems) {
      const selected = h === hours;
      item.classList.toggle("is-selected", selected);
      item.setAttribute("aria-selected", String(selected));
      item.disabled = state.saving;
    }
    if (lastWheelHours !== hours || !wheelSynced) {
      lastWheelHours = hours;
      if (wheelCol.isConnected) {
        wheelSynced = true;
        scrollWheelToIndex(HOUR_OPTIONS.indexOf(hours), false);
      } else {
        const raf = doc.defaultView?.requestAnimationFrame ?? globalThis.requestAnimationFrame;
        if (typeof raf === "function") {
          raf(() => {
            if (wheelCol.isConnected) {
              wheelSynced = true;
              scrollWheelToIndex(HOUR_OPTIONS.indexOf(clampLeaseHours(state.hoursDraft)), false);
            }
          });
        }
      }
    }
    for (const [h, btn] of presetBtns) {
      const active = h === hours;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
      btn.disabled = state.saving;
    }
    const untilShort = isRunning && view.untilAt ? formatShortTime(view.untilAt) : "";
    if (state.loading && !hasView) {
      wheelHint.textContent = "正在读取状态，确认后可操作";
    } else if (state.loading) {
      wheelHint.textContent = "正在刷新状态";
    } else if (isUnconfirmed) {
      wheelHint.textContent = "上次结果未确认，不会自动重试，请刷新核对";
    } else if (isReadFailed) {
      wheelHint.textContent = "读取失败，请重试后再操作";
    } else if (!hasView) {
      wheelHint.textContent = "状态未知，请刷新核对";
    } else {
      wheelHint.textContent = untilShort ? `约每 25 分钟静默续一次 · 本轮最多保活至 ${untilShort}` : `约每 25 分钟静默续一次 · 最多保活至 ${formatEndClock(hours * 60)}`;
    }
    actionStopped.hidden = isRunning;
    actionRunning.hidden = !isRunning;
    startBtn.disabled = !canMutate;
    startBtn.textContent = state.saving ? "保存中…" : state.loading ? "读取中…" : !hasReliableView ? "等待状态确认" : isPinned ? `开始常驻保活（每次 ${hours} 小时）` : `单次保活 ${hours} 小时`;
    extendBtn.disabled = !canMutate || atMaxHours;
    extendBtn.textContent = atMaxHours ? "已达最长 8 小时" : "延长 1 小时";
    stopBtn.disabled = !canMutate;
    statusLine.textContent = state.loading && !hasView ? "正在读取状态" : state.loading ? "正在刷新状态" : hasReliableView ? state.message : "";
    statusLine.hidden = !statusLine.textContent;
    alertBox.textContent = stopAlert;
    alertBox.hidden = !stopAlert;
    const needsRefresh = hasSession && (isReadFailed || isUnconfirmed || !state.loading && !hasView);
    const fallbackUnknownText = needsRefresh && !state.error ? isUnconfirmed ? "上次提交未确认，请刷新核对" : "状态暂不可用，请刷新核对" : "";
    const showRefresh = needsRefresh || hasSession && Boolean(state.error);
    errorTextEl.textContent = state.error || fallbackUnknownText;
    retryBtn.textContent = isReadFailed && !isUnconfirmed ? "重试读取" : "刷新状态";
    retryBtn.hidden = !showRefresh;
    retryBtn.disabled = state.saving || state.loading || !hasSession;
    errorBox.hidden = !errorTextEl.textContent && !showRefresh;
  }
  const unsubscribe = controller.subscribe(render);
  disposers.push(unsubscribe);
  render();
  return {
    node: card,
    render,
    focusPrimary() {
      if (!actionStopped.hidden) startBtn.focus?.();
      else if (!actionRunning.hidden) extendBtn.focus?.();
      else pinBtn.focus?.();
    },
    dispose() {
      disposeKitList(badgeDisposers);
      disposeKitList(disposers);
      card.remove();
    }
  };
}

// plugins/cache-guard-src/src/ui/dashboard.js
var PANEL_TABS = [
  { id: "main", label: "保活与续跑" },
  { id: "stats", label: "效果与记录" }
];
function plainReceiptNote(receipt) {
  if (!receipt || typeof receipt !== "object") return "";
  if (receipt.anomaly || receipt.anomalyReason) {
    const reason = stopReasonLabel(receipt.anomalyReason);
    return [receipt.note, reason || "已触发保护自动停止"].filter(Boolean).join(" · ");
  }
  const parts = [];
  if (receipt.note) parts.push(receipt.note);
  if (Number.isFinite(Number(receipt.savedTokens)) && Number(receipt.savedTokens) > 0) {
    parts.push(`本次省了约 ${tokenLabel(receipt.savedTokens)} Token`);
  } else if (Number.isFinite(Number(receipt.spentTokens)) && Number(receipt.spentTokens) > 0 && parts.length === 0) {
    parts.push(`消耗约 ${tokenLabel(receipt.spentTokens)} Token`);
  }
  if (parts.length === 0) {
    if (receipt.kind === "idle_keepalive") {
      if (receipt.state === "hit" || receipt.state === "verified") return "本次保活读取了前缀缓存";
      if (receipt.state === "miss" || receipt.state === "invalid") return "未命中前缀缓存";
    }
    if (receipt.kind === "compaction") return "临期趁热完成上下文压缩";
    if (receipt.kind === "recovery") return "额度刷新后已继续原任务";
  }
  return parts.join(" · ");
}
function createDashboardView(ctx, element, state, actions, options = {}) {
  const doc = element.ownerDocument || document;
  const kit = ctx.ui?.kit;
  const surface = options.surface === "right-panel" ? "right-panel" : "settings";
  const isPanel = surface === "right-panel";
  const sessionController = options.sessionController || null;
  const root = createNode(doc, "div", `ekdp-cg-root ${isPanel ? "ekdp-cg-root--panel" : "ekdp-cg-root--settings"} ekdp-p-root`);
  const stopTheme = observeTheme(ctx, root);
  element.replaceChildren(root);
  const sectionDisposers = {
    header: [],
    banners: [],
    recovery: [],
    pinned: [],
    overview: [],
    history: [],
    historyStatus: [],
    retention: [],
    receipts: [],
    receiptsStatus: []
  };
  const permanentDisposers = [acquireStyles(element), stopTheme];
  const formDisposers = [];
  const guide = createOnboardingGuide(doc, {
    defaultFlow: "keepalive",
    initialOpen: false,
    storageKey: "ekdp:cg:guide-open"
  });
  permanentDisposers.push(guide);
  const sessionCard = isPanel && sessionController ? createSessionLeaseCard(ctx, doc, sessionController, {
    getSessionTitle(id) {
      if (!id) return "";
      return state.sessions.find((item) => item.sessionId === id)?.title || "";
    }
  }) : null;
  if (sessionCard) permanentDisposers.push(sessionCard);
  const headerSlot = doc.createElement("div");
  const tabsSlot = isPanel ? createNode(doc, "nav", "ekdp-cg-panel-tabs") : null;
  const tabButtons = /* @__PURE__ */ new Map();
  if (tabsSlot) {
    tabsSlot.setAttribute("role", "tablist");
    tabsSlot.setAttribute("aria-label", "缓存保活功能分区");
    for (const tab of PANEL_TABS) {
      const btn = createNode(doc, "button", "ekdp-cg-panel-tab", tab.label);
      btn.type = "button";
      btn.setAttribute("role", "tab");
      btn.dataset.tab = tab.id;
      permanentDisposers.push(listen(btn, "click", () => actions.chooseTab?.(tab.id)));
      tabButtons.set(tab.id, btn);
      tabsSlot.append(btn);
    }
  }
  const bannersSlot = doc.createElement("div");
  const recoverySlot = doc.createElement("div");
  const policySlot = doc.createElement("div");
  const compactionSlot = doc.createElement("div");
  const advancedSlot = doc.createElement("div");
  const overviewSlot = doc.createElement("div");
  const historySlot = doc.createElement("div");
  const retentionSlot = doc.createElement("div");
  const receiptsSlot = doc.createElement("div");
  const toastEl = createNode(doc, "p", "ekdp-cg-status-toast");
  toastEl.setAttribute("role", "status");
  toastEl.hidden = true;
  let mainPane = null;
  let statsPane = null;
  if (isPanel) {
    const body = createNode(doc, "div", "ekdp-cg-panel-body");
    mainPane = createNode(doc, "div", "ekdp-cg-tab-pane");
    mainPane.dataset.pane = "main";
    mainPane.append(recoverySlot);
    if (sessionCard) mainPane.append(sessionCard.node);
    mainPane.append(policySlot, compactionSlot, advancedSlot, guide.node);
    statsPane = createNode(doc, "div", "ekdp-cg-tab-pane");
    statsPane.dataset.pane = "stats";
    statsPane.append(overviewSlot, historySlot, retentionSlot, receiptsSlot);
    body.append(bannersSlot, mainPane, statsPane, toastEl);
    root.append(headerSlot, tabsSlot, body);
  } else {
    root.append(
      headerSlot,
      bannersSlot,
      recoverySlot,
      policySlot,
      compactionSlot,
      advancedSlot,
      guide.node,
      overviewSlot,
      historySlot,
      retentionSlot,
      receiptsSlot,
      toastEl
    );
  }
  function renderNotice() {
    toastEl.textContent = state.notice;
    toastEl.hidden = !state.notice;
  }
  function makeBadge(label, tone = "neutral") {
    if (kit?.createBadge) return kit.createBadge({ label, tone });
    return createNode(doc, "span", `ekdp-cg-badge ekdp-cg-badge--${tone}`, label);
  }
  function makeButton(opts) {
    if (kit?.createButton) return kit.createButton(opts);
    const variant = opts.variant || "secondary";
    const size = opts.size || "sm";
    const btn = createNode(
      doc,
      "button",
      `ekdp-cg-btn ekdp-cg-btn--${variant}${size === "lg" ? " ekdp-cg-btn--lg" : ""}`,
      opts.label
    );
    btn.type = opts.type || "button";
    btn.disabled = Boolean(opts.disabled || opts.loading);
    if (opts.ariaLabel) btn.setAttribute("aria-label", opts.ariaLabel);
    if (opts.onClick) {
      btn.dispose = listen(btn, "click", (event) => {
        if (!btn.disabled) opts.onClick(event);
      });
    }
    return btn;
  }
  function makeEmpty(title, description) {
    if (kit?.createEmptyState) return kit.createEmptyState({ title, description });
    return createNode(doc, "div", "ekdp-cg-empty-box", description ? `${title}：${description}` : title);
  }
  function makeSwitch({ ariaLabel, onChange, disposers }) {
    const kitSwitch = kit?.createSwitch?.({ ariaLabel, onChange });
    if (kitSwitch?.setChecked && kitSwitch.button) {
      disposers.push(kitSwitch);
      return {
        node: kitSwitch,
        update(checked, disabled) {
          kitSwitch.setChecked(Boolean(checked));
          kitSwitch.button.disabled = Boolean(disabled);
        }
      };
    }
    if (kitSwitch?.dispose) disposers.push(kitSwitch);
    const btn = createNode(doc, "button", "ekdp-cg-switch");
    btn.type = "button";
    btn.setAttribute("role", "switch");
    btn.setAttribute("aria-label", ariaLabel);
    btn.setAttribute("aria-checked", "false");
    const thumb = createNode(doc, "span", "ekdp-cg-switch-thumb");
    btn.append(thumb);
    disposers.push(listen(btn, "click", () => {
      if (btn.disabled) return;
      onChange(btn.getAttribute("aria-checked") !== "true");
    }));
    return {
      node: btn,
      update(checked, disabled) {
        const on = Boolean(checked);
        btn.setAttribute("aria-checked", String(on));
        btn.classList.toggle("is-checked", on);
        btn.disabled = Boolean(disabled);
      }
    };
  }
  function createNumberControl({ label, range: [min, max], unit, disposers, onCommit }) {
    const wrap = createNode(doc, "div", "ekdp-cg-num-wrap");
    const group = createNode(doc, "div", "ekdp-cg-adv-unit-wrap");
    const issue = createNode(doc, "span", "ekdp-cg-field-issue");
    issue.setAttribute("role", "status");
    issue.hidden = true;
    const input = kit?.createInput?.({ type: "number", min, max, step: 1, ariaLabel: label }) ?? createNode(doc, "input", "ekdp-cg-input-sm");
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
    disposers.push(
      input,
      listen(input, "input", validate),
      listen(input, "focus", () => {
        if (focused) return;
        focused = true;
        actions.beginEdit();
      }),
      listen(input, "blur", () => {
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
      }),
      listen(input, "keydown", (event) => {
        if (event.isComposing || event.key !== "Enter" && event.key !== "Escape") return;
        event.preventDefault();
        if (event.key === "Escape" && !pending) input.value = String(value);
        input.blur();
      })
    );
    group.append(input, createNode(doc, "span", "ekdp-cg-adv-unit", unit));
    wrap.append(group, issue);
    return { node: wrap, update };
  }
  function renderTabs() {
    if (!isPanel) return;
    const active = state.activeTab === "stats" ? "stats" : "main";
    for (const [id, btn] of tabButtons) {
      const selected = id === active;
      btn.classList.toggle("is-active", selected);
      btn.setAttribute("aria-selected", String(selected));
    }
    if (mainPane) mainPane.hidden = active !== "main";
    if (statsPane) statsPane.hidden = active !== "stats";
  }
  function renderHeader() {
    disposeKitList(sectionDisposers.header);
    headerSlot.replaceChildren();
    if (isPanel) {
      const head2 = createNode(doc, "header", "ekdp-cg-panel-head");
      const left = createNode(doc, "div", "ekdp-cg-panel-title-row");
      const summary = sessionController?.getSummary?.() ?? { text: "缓存保活", tone: "muted", title: "" };
      const dot = createNode(doc, "span", `ekdp-cg-panel-dot is-${summary.tone || "muted"}`);
      dot.setAttribute("aria-hidden", "true");
      const title = createNode(doc, "h2", "ekdp-cg-panel-title", "缓存保活");
      if (summary.title) title.title = summary.title;
      left.append(dot, title);
      const headerActions2 = createNode(doc, "div", "ekdp-cg-header-actions");
      const guideBtn = makeButton({
        label: "原理图解",
        variant: "ghost",
        size: "sm",
        onClick: () => {
          if (state.activeTab !== "main") {
            actions.chooseTab?.("main");
            guide.setOpen(true, true);
          } else {
            guide.toggle();
          }
          if (guide.isOpen()) guide.node.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
        }
      });
      if (guideBtn.dispose) sectionDisposers.header.push(guideBtn);
      const refreshBtn2 = makeButton({
        label: state.refreshing ? "刷新中…" : "刷新",
        variant: "ghost",
        size: "sm",
        loading: state.refreshing,
        disabled: state.refreshing,
        onClick: () => actions.refresh()
      });
      if (refreshBtn2.dispose) sectionDisposers.header.push(refreshBtn2);
      headerActions2.append(guideBtn, refreshBtn2);
      head2.append(left, headerActions2);
      headerSlot.append(head2);
      return;
    }
    const head = createNode(doc, "div", "ekdp-cg-header");
    const copy = createNode(doc, "div", "ekdp-cg-header-copy");
    copy.append(
      createNode(doc, "h2", "ekdp-cg-title", "缓存保活与续跑"),
      createNode(doc, "p", "ekdp-cg-subtitle", "可在右侧面板「缓存保活」用 1–8 小时滚轮开启单次或常驻保活；这里提供全局开关与缓存统计。")
    );
    const headerActions = createNode(doc, "div", "ekdp-cg-header-actions");
    const refreshBtn = makeButton({
      label: state.refreshing ? "刷新中…" : "刷新",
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
    const stack = createNode(doc, "div", "ekdp-cg-banner-stack");
    const issues = Object.entries(state.readings).filter(([key, reading]) => reading.status === "error" && key !== "history" && key !== "receipts").map(([, reading]) => reading.error);
    if (state.error || issues.length) {
      const box = createNode(doc, "div", "ekdp-cg-banner ekdp-cg-banner--error");
      box.setAttribute("role", "alert");
      const copy = createNode(doc, "div", "ekdp-cg-banner-copy");
      copy.append(
        createNode(doc, "strong", "", "部分数据或策略操作暂不可用"),
        createNode(doc, "span", "", [state.error, ...issues].filter(Boolean).join(" · "))
      );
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
      const copy = createNode(doc, "div", "ekdp-cg-banner-copy");
      copy.append(
        createNode(doc, "strong", "", "缓存保活提醒"),
        createNode(doc, "span", "", state.keepAliveAlert)
      );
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
    if (stack.childNodes.length > 0) bannersSlot.append(stack);
  }
  let recoveryCardRefs = null;
  function ensureRecoveryCard() {
    if (recoveryCardRefs) return recoveryCardRefs;
    const card = createNode(doc, "section", "ekdp-cg-card");
    card.dataset.ekdpCgRecovery = "true";
    const row = createNode(doc, "div", "ekdp-cg-card-row");
    const copy = createNode(doc, "div", "ekdp-cg-card-copy");
    const titleLine = createNode(doc, "div", "ekdp-cg-card-title-line");
    const title = createNode(doc, "h3", "ekdp-cg-card-title", "撞限自动续跑");
    const badgeSlot = createNode(doc, "span", "ekdp-cg-badge-slot");
    titleLine.append(title, badgeSlot);
    const desc = createNode(doc, "p", "ekdp-cg-card-desc", "遇 429 限流暂停时，额度一刷新优先接着跑原任务，绝不让保活抢跑。");
    copy.append(titleLine, desc);
    const sw = makeSwitch({
      ariaLabel: "启用撞限自动续跑",
      onChange: (enabled) => void actions.enqueuePolicyPatch(
        { recovery: { enabled } },
        enabled ? "已开启撞限自动续跑。" : "已关闭撞限自动续跑。",
        "recovery",
        enabled
      ),
      disposers: formDisposers
    });
    row.append(copy, sw.node);
    const queue = createNode(doc, "div", "ekdp-cg-recovery-queue");
    queue.hidden = true;
    card.append(row, queue);
    recoverySlot.append(card);
    recoveryCardRefs = { card, badgeSlot, sw, queue, signature: "" };
    return recoveryCardRefs;
  }
  function renderRecoverySection() {
    const refs = ensureRecoveryCard();
    const rec = state.policy.recovery;
    const pending = state.pendingFields.get("recovery");
    const enabled = Boolean(pending ?? rec.enabled);
    refs.sw.update(enabled, !state.policyReady || pending !== void 0);
    const entries = Array.isArray(rec.entries) ? rec.entries : [];
    const rateLimited = Array.isArray(rec.rateLimitedSessions) ? rec.rateLimitedSessions : [];
    const entrySessionIds = new Set(
      entries.map(parseRecoveryEntryTarget).filter((t) => t.kind === "session").map((t) => t.id)
    );
    const extraLimited = rateLimited.filter((item) => item?.sessionId && !entrySessionIds.has(item.sessionId));
    const totalTasks = entries.length + extraLimited.length;
    const hasAlert = enabled && totalTasks > 0;
    refs.card.classList.toggle("ekdp-cg-card--alert", hasAlert);
    const sig = JSON.stringify([enabled, entries, extraLimited, state.checkingRecovery, state.recoveryBusyKey]);
    if (refs.signature === sig) return;
    refs.signature = sig;
    disposeKitList(sectionDisposers.recovery);
    refs.badgeSlot.replaceChildren();
    let badge;
    if (!enabled) {
      badge = makeBadge("已关闭", "neutral");
    } else if (totalTasks > 0) {
      badge = makeBadge(`${totalTasks} 个任务等待恢复`, "warning");
    } else {
      badge = makeBadge("待命中", "success");
    }
    if (badge.dispose) sectionDisposers.recovery.push(badge);
    refs.badgeSlot.append(badge);
    refs.queue.replaceChildren();
    refs.queue.hidden = totalTasks === 0;
    if (totalTasks === 0) return;
    for (const entry of entries) {
      const target = parseRecoveryEntryTarget(entry);
      const statusMeta = RECOVERY_STATUS[entry.status] || { label: "等待额度恢复", tone: "warning" };
      const itemBox = createNode(doc, "div", "ekdp-cg-recovery-task");
      itemBox.append(createNode(doc, "div", "ekdp-cg-recovery-task-title", entry.title || target.id.slice(0, 14) || "未命名会话"));
      const metaParts = [entry.note || statusMeta.label];
      if (entry.nextAt) {
        const t = formatShortTime(entry.nextAt);
        if (t) metaParts.push(`下次检查 ${t}`);
      }
      metaParts.push("期间已自动暂停保活让路");
      itemBox.append(createNode(doc, "div", "ekdp-cg-recovery-task-meta", metaParts.join(" · ")));
      const actRow = createNode(doc, "div", "ekdp-cg-recovery-task-actions");
      const relayBtn = makeButton({
        label: "切备用号直接续跑",
        variant: "primary",
        size: "sm",
        onClick: () => actions.openAccountSwitch()
      });
      const checkBtn = makeButton({
        label: state.checkingRecovery ? "检查中…" : "立即检查",
        variant: "secondary",
        size: "sm",
        disabled: state.checkingRecovery || Boolean(state.recoveryBusyKey),
        onClick: () => actions.runRecoveryCheck()
      });
      const entryKey = `${target.kind}:${target.id}`;
      const unwatchBtn = makeButton({
        label: "停止监听",
        variant: "ghost",
        size: "sm",
        disabled: state.recoveryBusyKey === entryKey || state.checkingRecovery,
        onClick: () => actions.toggleWatchSession(target.id, target.kind, false)
      });
      for (const b of [relayBtn, checkBtn, unwatchBtn]) {
        if (b.dispose) sectionDisposers.recovery.push(b);
      }
      actRow.append(relayBtn, checkBtn, unwatchBtn);
      itemBox.append(actRow);
      refs.queue.append(itemBox);
    }
    for (const rl of extraLimited) {
      const itemBox = createNode(doc, "div", "ekdp-cg-recovery-task");
      itemBox.append(createNode(doc, "div", "ekdp-cg-recovery-task-title", rl.title || rl.sessionId.slice(0, 14) || "未命名会话"));
      itemBox.append(createNode(doc, "div", "ekdp-cg-recovery-task-meta", rl.note || "遇到 429 限流暂停，等待额度刷新后优先续跑原任务"));
      const actRow = createNode(doc, "div", "ekdp-cg-recovery-task-actions");
      const relayBtn = makeButton({
        label: "切备用号直接续跑",
        variant: "primary",
        size: "sm",
        onClick: () => actions.openAccountSwitch()
      });
      const checkBtn = makeButton({
        label: state.checkingRecovery ? "检查中…" : "立即检查",
        variant: "secondary",
        size: "sm",
        disabled: state.checkingRecovery || Boolean(state.recoveryBusyKey),
        onClick: () => actions.runRecoveryCheck()
      });
      for (const b of [relayBtn, checkBtn]) {
        if (b.dispose) sectionDisposers.recovery.push(b);
      }
      actRow.append(relayBtn, checkBtn);
      itemBox.append(actRow);
      refs.queue.append(itemBox);
    }
  }
  let policyCardRefs = null;
  function ensurePolicyCard() {
    if (policyCardRefs) return policyCardRefs;
    const card = createNode(doc, "section", "ekdp-cg-card");
    card.dataset.ekdpCgGlobal = "true";
    const row = createNode(doc, "div", "ekdp-cg-card-row");
    const copy = createNode(doc, "div", "ekdp-cg-card-copy");
    const titleLine = createNode(doc, "div", "ekdp-cg-card-title-line");
    const title = createNode(doc, "h3", "ekdp-cg-card-title", "全局自动保活");
    const badgeSlot = createNode(doc, "span", "ekdp-cg-badge-slot");
    titleLine.append(title, badgeSlot);
    const desc = createNode(doc, "p", "ekdp-cg-card-desc", "只守护已标记的常驻会话：聊完离开自动续保，未标记的临时任务绝不误保。");
    copy.append(titleLine, desc);
    const sw = makeSwitch({
      ariaLabel: "启用全局自动保活",
      onChange: (enabled) => void actions.enqueuePolicyPatch(
        { idleKeepAlive: { enabled, pinnedOnly: true } },
        enabled ? "已开启全局自动保活（仅守护已标记会话）。" : "已暂停全部常驻会话自动保活。",
        "idleKeepAlive",
        enabled
      ),
      disposers: formDisposers
    });
    row.append(copy, sw.node);
    const pinnedList = createNode(doc, "div", "ekdp-cg-pinned-list");
    card.append(row, pinnedList);
    policySlot.append(card);
    policyCardRefs = { card, badgeSlot, sw, pinnedList };
    return policyCardRefs;
  }
  function collectPinnedItems() {
    const raw = sessionController ? sessionController.state.pinnedItems || [] : state.settingsPinnedItems || [];
    const byId = /* @__PURE__ */ new Map();
    for (const item of raw) {
      if (item && item.sessionId && item.pinned) byId.set(item.sessionId, item);
    }
    const curId = sessionController?.state?.id || "";
    const curView = sessionController?.state?.view;
    if (curId && curView?.pinned) {
      const existing = byId.get(curId) || {};
      const titleFromSessions = state.sessions.find((s) => s.sessionId === curId)?.title || existing.title || "";
      byId.set(curId, {
        ...existing,
        sessionId: curId,
        title: titleFromSessions,
        pinned: true,
        active: Boolean(curView.inFlight || curView.leaseId && curView.effectiveEnabled && curView.state !== "stopped"),
        pinnedDurationMinutes: curView.pinnedDurationMinutes || sessionController.state.hoursDraft * 60,
        untilAt: curView.untilAt || existing.untilAt
      });
    } else if (curId && curView && !curView.pinned) {
      byId.delete(curId);
    }
    return [...byId.values()];
  }
  function renderPolicySection() {
    const refs = ensurePolicyCard();
    const model = state.policy.idleKeepAlive;
    const pending = state.pendingFields.get("idleKeepAlive");
    const globalEnabled = Boolean(pending ?? model.enabled);
    refs.sw.update(globalEnabled, !state.policyReady || pending !== void 0);
    const items = collectPinnedItems();
    disposeKitList(sectionDisposers.pinned);
    refs.badgeSlot.replaceChildren();
    const countBadge = makeBadge(`${items.length} 个已标记`, items.length > 0 ? "info" : "neutral");
    if (countBadge.dispose) sectionDisposers.pinned.push(countBadge);
    refs.badgeSlot.append(countBadge);
    refs.pinnedList.replaceChildren();
    if (items.length === 0) {
      refs.pinnedList.append(
        createNode(doc, "div", "ekdp-cg-pinned-empty", "暂无已标记常驻会话。需要长期守护的对话可点击上方「标记常驻」。")
      );
      return;
    }
    const activeId = sessionController?.state?.id || (ctx.activeSessionId?.() || "").trim();
    const unpinningId = sessionController?.state?.unpinningId || state.unpinningId || "";
    for (const item of items) {
      const row = createNode(doc, "div", "ekdp-cg-pinned-item");
      const meta = createNode(doc, "div", "ekdp-cg-pinned-meta");
      const baseTitle = item.title || state.sessions.find((s) => s.sessionId === item.sessionId)?.title || `会话 ${item.sessionId.slice(0, 10)}`;
      const nameText = item.sessionId === activeId ? `${baseTitle}（当前）` : baseTitle;
      const nameEl = createNode(doc, "span", "ekdp-cg-pinned-name", nameText);
      nameEl.title = nameText;
      const durLabel = formatHoursLabel(item.pinnedDurationMinutes || 120);
      let subText;
      if (item.active && item.untilAt) {
        subText = `保活中 · 最多至 ${formatShortTime(item.untilAt) || durLabel}`;
      } else if (item.active) {
        subText = `保活中 · ${durLabel}`;
      } else if (globalEnabled) {
        subText = `聊完离开自动续保 · 默认 ${durLabel}`;
      } else {
        subText = "已暂停（全局开关已关闭）";
      }
      meta.append(nameEl, createNode(doc, "span", "ekdp-cg-pinned-sub", subText));
      const rmBtn = makeButton({
        label: unpinningId === item.sessionId ? "处理中…" : "取消标记",
        variant: "ghost",
        size: "sm",
        disabled: Boolean(unpinningId),
        onClick: () => void actions.unpinSession(item.sessionId)
      });
      if (rmBtn.dispose) sectionDisposers.pinned.push(rmBtn);
      row.append(meta, rmBtn);
      refs.pinnedList.append(row);
    }
  }
  let compactionRefs = null;
  function ensureCompactionCard() {
    if (compactionRefs) return compactionRefs;
    const card = createNode(doc, "section", "ekdp-cg-card");
    card.dataset.ekdpCgCompaction = "true";
    const row = createNode(doc, "div", "ekdp-cg-card-row");
    const copy = createNode(doc, "div", "ekdp-cg-card-copy");
    const titleLine = createNode(doc, "div", "ekdp-cg-card-title-line");
    const title = createNode(doc, "h3", "ekdp-cg-card-title", "临期趁热自动压缩");
    const badgeSlot = createNode(doc, "span", "ekdp-cg-badge-slot");
    titleLine.append(title, badgeSlot);
    const desc = createNode(
      doc,
      "p",
      "ekdp-cg-card-desc",
      "仅对已标记会话生效：保活到最后一次、缓存还热的最后几分钟，若对话已很重则趁热压缩一次；缓存已凉绝不冷压。"
    );
    copy.append(titleLine, desc);
    const sw = makeSwitch({
      ariaLabel: "启用临期趁热自动压缩",
      onChange: (enabled) => void actions.enqueuePolicyPatch(
        { compaction: { enabled, warmOnly: true, pinnedOnly: true, idleMinutes: 25, contextThreshold: 60 } },
        enabled ? "已开启临期趁热自动压缩。" : "已关闭临期趁热自动压缩。",
        "compaction",
        enabled
      ),
      disposers: formDisposers
    });
    row.append(copy, sw.node);
    card.append(row);
    compactionSlot.append(card);
    compactionRefs = { badgeSlot, sw, lastBadge: null };
    return compactionRefs;
  }
  function renderCompactionSection() {
    const refs = ensureCompactionCard();
    const model = state.policy.compaction;
    const pending = state.pendingFields.get("compaction");
    const enabled = Boolean(pending ?? model.enabled);
    refs.sw.update(enabled, !state.policyReady || pending !== void 0);
    const key = enabled ? "on" : "off";
    if (refs.lastBadge !== key) {
      refs.lastBadge = key;
      refs.badgeSlot.replaceChildren();
      const b = makeBadge(enabled ? "已开启" : "默认关", enabled ? "success" : "neutral");
      if (b.dispose) formDisposers.push(b);
      refs.badgeSlot.append(b);
    }
  }
  let advancedRefs = null;
  function ensureAdvancedCard() {
    if (advancedRefs) return advancedRefs;
    const card = createNode(doc, "section", "ekdp-cg-fold-card");
    card.dataset.ekdpCgAdvanced = "true";
    const headBtn = createNode(doc, "button", "ekdp-cg-fold-head");
    headBtn.type = "button";
    const headCopy = createNode(doc, "span", "ekdp-cg-fold-head-copy");
    headCopy.append(
      createNode(doc, "span", "ekdp-cg-fold-title", "更多保护设置"),
      createNode(doc, "small", "ekdp-cg-fold-sub", "默认已开启低额度保护与钱包锁，一般无需调整")
    );
    const chevron = createNode(doc, "span", "ekdp-cg-fold-chevron", "展开 ▾");
    headBtn.append(headCopy, chevron);
    formDisposers.push(listen(headBtn, "click", () => actions.toggleAdvanced()));
    const body = createNode(doc, "div", "ekdp-cg-fold-body");
    const minQuotaCtrl = createNumberControl({
      label: "低额度自动暂停线",
      range: [0, 100],
      unit: "%",
      disposers: formDisposers,
      onCommit: (next) => actions.enqueuePolicyPatch(
        { idleKeepAlive: { minQuotaPercent: next } },
        "低额度自动暂停线已保存。",
        "idleKeepAlive.minQuotaPercent",
        next
      )
    });
    const minQuotaRow = createNode(doc, "div", "ekdp-cg-adv-row");
    const minQuotaCopy = createNode(doc, "div", "ekdp-cg-card-copy");
    minQuotaCopy.append(
      createNode(doc, "span", "ekdp-cg-adv-label", "低额度自动暂停线"),
      createNode(doc, "span", "ekdp-cg-card-desc", "5 小时剩余额度低于此值时暂停保活，把额度留给主任务")
    );
    minQuotaRow.append(minQuotaCopy, minQuotaCtrl.node);
    let walletRow = null;
    let walletSw = null;
    if (sessionController) {
      walletSw = makeSwitch({
        ariaLabel: "允许本次保活使用按量钱包",
        onChange: (next) => sessionController.setAllowWallet(next),
        disposers: formDisposers
      });
      walletRow = createNode(doc, "div", "ekdp-cg-adv-row");
      const walletCopy = createNode(doc, "div", "ekdp-cg-card-copy");
      walletCopy.append(
        createNode(doc, "span", "ekdp-cg-adv-label", "允许本次保活使用按量钱包"),
        createNode(doc, "span", "ekdp-cg-card-desc", "默认关闭，只用订阅额度，绝不偷偷扣额外钱包")
      );
      walletRow.append(walletCopy, walletSw.node);
    }
    const intervalCtrl = createNumberControl({
      label: "撞限恢复检查频率",
      range: [15, 3600],
      unit: "秒",
      disposers: formDisposers,
      onCommit: (next) => actions.enqueuePolicyPatch(
        { recovery: { intervalSeconds: next } },
        "撞限恢复检查频率已保存。",
        "recovery.intervalSeconds",
        next
      )
    });
    const intervalRow = createNode(doc, "div", "ekdp-cg-adv-row");
    const intervalCopy = createNode(doc, "div", "ekdp-cg-card-copy");
    intervalCopy.append(
      createNode(doc, "span", "ekdp-cg-adv-label", "撞限恢复检查频率"),
      createNode(doc, "span", "ekdp-cg-card-desc", "等待额度刷新时的轮询间隔（15–3600 秒）")
    );
    intervalRow.append(intervalCopy, intervalCtrl.node);
    body.append(minQuotaRow);
    if (walletRow) body.append(walletRow);
    body.append(intervalRow);
    card.append(headBtn, body);
    advancedSlot.append(card);
    advancedRefs = { card, headBtn, chevron, body, minQuotaCtrl, walletRow, walletSw, intervalCtrl };
    return advancedRefs;
  }
  function renderAdvancedSection() {
    const refs = ensureAdvancedCard();
    const open = Boolean(state.advancedOpen);
    refs.card.classList.toggle("is-open", open);
    refs.body.hidden = !open;
    refs.headBtn.setAttribute("aria-expanded", String(open));
    refs.chevron.textContent = open ? "收起 ▴" : "展开 ▾";
    refs.minQuotaCtrl.update(
      state.policy.idleKeepAlive.minQuotaPercent,
      state.pendingFields.get("idleKeepAlive.minQuotaPercent"),
      state.policyReady
    );
    refs.intervalCtrl.update(
      state.policy.recovery.intervalSeconds,
      state.pendingFields.get("recovery.intervalSeconds"),
      state.policyReady
    );
    if (refs.walletRow && refs.walletSw && sessionController) {
      const view = sessionController.state.view;
      refs.walletRow.hidden = view?.walletStatus === "not_applicable";
      refs.walletSw.update(Boolean(sessionController.state.allowWalletDraft), Boolean(sessionController.state.saving));
    }
  }
  function statsSection(title) {
    const section = createNode(doc, "section", "ekdp-cg-stats-sec");
    const top = createNode(doc, "div", "ekdp-cg-stats-top");
    top.append(createNode(doc, "h3", "ekdp-cg-stats-label", title));
    const card = createNode(doc, "div", "ekdp-cg-card");
    section.append(top, card);
    return { section, top, card };
  }
  function renderOverviewSection() {
    disposeKitList(sectionDisposers.overview);
    overviewSlot.replaceChildren();
    const { section, card } = statsSection("缓存效率");
    if ((!state.readings.summary || state.readings.summary.status === "loading") && !state.summary) {
      const loadingNode = kit?.createLoadingState ? kit.createLoadingState({ label: "正在读取缓存效率数据…" }) : createNode(doc, "p", "ekdp-cg-note", "正在读取缓存效率数据…");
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
      const kpi = createNode(doc, "div", "ekdp-cg-kpi");
      kpi.append(createNode(doc, "span", "ekdp-cg-kpi-label", label));
      const val = createNode(doc, "strong", "ekdp-cg-kpi-value");
      if (typeof valueNodeOrText === "string") val.textContent = valueNodeOrText;
      else val.append(valueNodeOrText);
      kpi.append(val, createNode(doc, "small", "ekdp-cg-kpi-note", noteText));
      kpis.append(kpi);
    }
    const todayNote = todayTotals?.reported === CACHE_NOT_REPORTED ? "供应商未上报缓存字段" : `复用 ${tokenLabel(todayTotals?.inputCacheRead ?? 0)} · 重算 ${tokenLabel(todayTotals?.inputOther ?? 0)}`;
    addKpi("今日命中率", hitRateLabel(todayTotals), todayNote);
    const hourNote = hourTotals?.reported === CACHE_NOT_REPORTED ? "供应商未上报缓存字段" : `复用 ${tokenLabel(hourTotals?.inputCacheRead ?? 0)} · ${hourTotals?.steps ?? 0} 步`;
    addKpi("近 1 小时命中率", hitRateLabel(hourTotals), hourNote);
    addKpi("平均生成速度", speedLabel(summary?.speed), "按服务端解码时长计算");
    const quotaState = summary?.quota?.state;
    const quotaTone = quotaState === "AVAILABLE" ? "success" : quotaState === "EXHAUSTED" ? "danger" : "neutral";
    const quotaLabel = quotaState === "AVAILABLE" ? "充足" : quotaState === "EXHAUSTED" ? "已用尽" : "未知";
    const quotaBadge = makeBadge(quotaLabel, quotaTone);
    if (quotaBadge.dispose) sectionDisposers.overview.push(quotaBadge);
    addKpi("当前额度", quotaBadge, summary?.quota?.note || summary?.quota?.source || "官方未返回额度");
    card.append(kpis);
    if (summary?.reportingNote) {
      card.append(createNode(doc, "p", "ekdp-cg-note", summary.reportingNote));
    }
    const allModels = Array.isArray(summary?.models) ? summary.models : [];
    const models = state.showAllModels ? allModels : allModels.slice(0, 6);
    if (models.length > 0) {
      const list = createNode(doc, "div", "ekdp-cg-models");
      for (const model of models) {
        const row = createNode(doc, "div", "ekdp-cg-model-row");
        const name = createNode(doc, "span", "ekdp-cg-model-name", !model.model || model.model === "UNKNOWN" ? "未关联模型" : model.model);
        name.title = model.model || "";
        const meter = createNode(doc, "span", "ekdp-cg-meter");
        meter.setAttribute("aria-hidden", "true");
        const fill = createNode(doc, "span", "ekdp-cg-meter-fill");
        fill.style.width = `${model.reported === CACHE_NOT_REPORTED ? 0 : visiblePercent(model.hitRate)}%`;
        meter.append(fill);
        row.append(
          name,
          meter,
          createNode(doc, "span", "ekdp-cg-model-rate", hitRateLabel(model)),
          createNode(doc, "span", "ekdp-cg-model-speed", speedLabel(model.speed))
        );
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
      const { section, top, card: card2 } = statsSection("缓存节省趋势");
      const segmented = createNode(doc, "div", "ekdp-cg-segmented");
      segmented.setAttribute("role", "group");
      segmented.setAttribute("aria-label", "统计时间区间");
      const tabs2 = /* @__PURE__ */ new Map();
      for (const range of HISTORY_RANGES) {
        const tab = createNode(doc, "button", "ekdp-cg-seg-btn", range);
        tab.type = "button";
        permanentDisposers.push(listen(tab, "click", () => actions.chooseRange(range)));
        tabs2.set(range, tab);
        segmented.append(tab);
      }
      top.append(segmented);
      const status2 = doc.createElement("div");
      const content = doc.createElement("div");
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
      return;
    }
    const peak = points.reduce((max, pt) => {
      const t = pt?.totals || {};
      const total = Number(t.inputOther || 0) + Number(t.inputCacheRead || 0) + Number(t.inputCacheCreation || 0);
      return Math.max(max, total);
    }, 0);
    const wrap = createNode(doc, "div", "ekdp-cg-spark-wrap");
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
      bar.title = empty ? `${pt.bucket}：无记录` : `${pt.bucket}：命中率 ${hitRateLabel(t)} · 复用 ${tokenLabel(read)} · 新算 ${tokenLabel(creation + other)}`;
      if (!empty && read > 0) {
        const hit = createNode(doc, "span", "ekdp-cg-spark-hit");
        hit.style.height = `${visiblePercent(read / total, 6)}%`;
        bar.append(hit);
      }
      col.append(bar);
      spark.append(col);
    }
    const legendRow = createNode(doc, "div", "ekdp-cg-spark-legend");
    const legendItems = createNode(doc, "span", "ekdp-cg-legend-items");
    const hitLegend = doc.createElement("span");
    hitLegend.append(createNode(doc, "span", "ekdp-cg-legend-dot is-hit"), "命中复用");
    const otherLegend = doc.createElement("span");
    otherLegend.append(createNode(doc, "span", "ekdp-cg-legend-dot is-other"), "新算");
    legendItems.append(hitLegend, otherLegend);
    legendRow.append(legendItems);
    if (state.history?.totals) {
      legendRow.append(createNode(doc, "span", "ekdp-cg-legend-total", `总复用 ${tokenLabel(state.history.totals.inputCacheRead)}`));
    }
    wrap.append(spark, legendRow);
    card.append(wrap);
  }
  function renderRetentionSection() {
    disposeKitList(sectionDisposers.retention);
    retentionSlot.replaceChildren();
    const { section, card } = statsSection("缓存一般能留多久");
    const byModel = Array.isArray(state.retention?.byModel) ? state.retention.byModel : [];
    if (state.retentionModel && !byModel.some((item) => item.model === state.retentionModel)) {
      state.retentionModel = "";
    }
    const activeModel = byModel.find((item) => item.model === state.retentionModel);
    const buckets = activeModel?.idleBuckets || state.retention?.idleBuckets || [];
    const body = createNode(doc, "div", "ekdp-cg-ret-body");
    if (byModel.length > 0) {
      const topBar = createNode(doc, "div", "ekdp-cg-retention-head");
      topBar.append(createNode(doc, "span", "ekdp-cg-kpi-label", "按模型筛选"));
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
      topBar.append(selectEl);
      body.append(topBar);
    }
    if (buckets.length === 0) {
      const empty = makeEmpty("还没有足够的数据", "正常多聊几轮、中间隔几分钟再发消息，这里会自动统计缓存大约能留多久。");
      if (empty.dispose) sectionDisposers.retention.push(empty);
      body.append(empty);
    } else {
      const list = createNode(doc, "div", "ekdp-cg-ret-list");
      for (const bucket of buckets) {
        const bRow = createNode(doc, "div", "ekdp-cg-ret-row");
        const meter = createNode(doc, "span", "ekdp-cg-meter");
        meter.setAttribute("aria-hidden", "true");
        const fill = createNode(doc, "span", "ekdp-cg-meter-fill");
        fill.style.width = `${bucket.reported === CACHE_NOT_REPORTED ? 0 : visiblePercent(bucket.hitRate)}%`;
        meter.append(fill);
        const valText = bucket.reported === CACHE_NOT_REPORTED ? "未上报" : bucket.hitRate === null || bucket.hitRate === void 0 ? "无样本" : `${(Number(bucket.hitRate) * 100).toFixed(0)}% · ${bucket.samples || 0} 次`;
        bRow.append(
          createNode(doc, "span", "ekdp-cg-ret-label", bucket.label || "--"),
          meter,
          createNode(doc, "span", "ekdp-cg-ret-val", valText)
        );
        list.append(bRow);
      }
      body.append(list);
    }
    card.append(body);
    retentionSlot.append(section);
  }
  function renderReadingStatus(slot, card, key, label, retainedNote) {
    const stateOfReading = state.readings[key] ?? { status: "loading" };
    slot.replaceChildren();
    card.setAttribute("aria-busy", String(stateOfReading.status === "loading"));
    if (stateOfReading.status === "ready") return;
    const status = createNode(doc, "div", "ekdp-cg-reading-status");
    const copy = createNode(
      doc,
      "span",
      "",
      stateOfReading.status === "loading" ? `正在读取${label}…` : [`${label}读取失败`, stateOfReading.error, retainedNote].filter(Boolean).join(" · ")
    );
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
    const { section, card } = statsSection("最近动态");
    const status = doc.createElement("div");
    card.append(status);
    const readingStatus = state.readings.receipts?.status;
    renderReadingStatus(status, card, "receipts", "最近动态", state.receipts.length ? "保留上次读取的记录。" : "");
    if (state.receipts.length === 0 && readingStatus === "ready") {
      const empty = makeEmpty("还没有保活或续跑记录", "开启缓存保活或撞限自动续跑后，每次执行动态会实时显示在这里。");
      if (empty.dispose) sectionDisposers.receipts.push(empty);
      card.append(empty);
    } else if (state.receipts.length > 0) {
      const list = createNode(doc, "div", "ekdp-cg-receipts");
      for (const receipt of state.receipts) {
        const row = createNode(doc, "div", "ekdp-cg-receipt");
        const metaState = RECEIPT_STATE[receipt.state] || { label: receipt.state || "未知", tone: "neutral" };
        const kindLabel = KIND_LABEL[receipt.kind] || "";
        const badgeLabel = receipt.kind === "idle_keepalive" && (receipt.state === "hit" || receipt.state === "verified") ? receipt.forkProbe ? "副本命中" : "保活命中" : kindLabel ? `${kindLabel}·${metaState.label}` : metaState.label;
        const badge = makeBadge(badgeLabel, metaState.tone);
        if (badge.dispose) sectionDisposers.receipts.push(badge);
        const sessionLabel = receipt.sessionTitle || String(receipt.sessionId || "").slice(0, 12) || "--";
        const sessionEl = createNode(doc, "span", "ekdp-cg-receipt-session", sessionLabel);
        sessionEl.title = sessionLabel;
        const timeEl = createNode(doc, "span", "ekdp-cg-receipt-time", formatShortTime(receipt.at));
        const noteEl = createNode(doc, "span", `ekdp-cg-receipt-note${receipt.anomaly ? " is-anomaly" : ""}`, plainReceiptNote(receipt));
        row.append(badge, sessionEl, timeEl, noteEl);
        list.append(row);
      }
      card.append(list);
    }
    receiptsSlot.append(section);
  }
  function renderSessionsSync() {
    sessionCard?.render?.();
    renderPolicySection();
  }
  const sections = {
    header: renderHeader,
    tabs: renderTabs,
    banners: renderBanners,
    recovery: renderRecoverySection,
    policy: renderPolicySection,
    compaction: renderCompactionSection,
    advanced: renderAdvancedSection,
    summary: renderOverviewSection,
    history: renderHistorySection,
    retention: renderRetentionSection,
    sessions: renderSessionsSync,
    receipts: renderReceiptsSection,
    notice: renderNotice
  };
  return {
    root,
    focusSession: () => sessionCard?.focusPrimary?.(),
    render(keys) {
      for (const key of keys) sections[key]?.();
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
var policySections = ["policy", "compaction", "recovery", "advanced", "sessions"];
function createDashboard(ctx, element, options = {}) {
  const doc = element.ownerDocument || document;
  const surface = options.surface === "right-panel" ? "right-panel" : "settings";
  const sessionController = options.sessionController || null;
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
    recoveryBusyKey: "",
    activeTab: "main",
    advancedOpen: false,
    settingsPinnedItems: [],
    unpinningId: ""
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
  async function refreshSettingsPinnedList() {
    if (lifecycle.closed || sessionController) return;
    try {
      const res = await coreRequest(ctx, "keepalive.list", {}, writes.signal);
      if (lifecycle.closed) return;
      const items = Array.isArray(res?.items) ? res.items.filter((item) => item && item.pinned) : [];
      if (JSON.stringify(state.settingsPinnedItems) !== JSON.stringify(items)) {
        state.settingsPinnedItems = items;
        queueDraw("policy");
      }
    } catch {
    }
  }
  async function unpinSession(sessionId) {
    const id = String(sessionId || "").trim();
    if (!id || lifecycle.closed) return;
    if (sessionController) {
      await sessionController.unpinSession(id);
      queueDraw("policy");
      return;
    }
    if (state.unpinningId) return;
    state.unpinningId = id;
    queueDraw("policy");
    try {
      await coreRequest(ctx, "keepalive.session.set", { id, mode: "pin", pinned: false }, writes.signal);
      if (lifecycle.closed) return;
      state.settingsPinnedItems = state.settingsPinnedItems.filter((item) => item.sessionId !== id);
      state.notice = "已取消常驻标记。";
    } catch (cause) {
      if (!lifecycle.closed) state.error = `取消常驻标记失败：${errorText(cause)}`;
    } finally {
      state.unpinningId = "";
      queueDraw("policy", "banners", "notice");
    }
  }
  const view = createDashboardView(ctx, element, state, {
    refresh: () => {
      if (sessionController) sessionController.syncActive(true);
      else void refreshSettingsPinnedList();
      requestRefresh(true);
    },
    beginEdit,
    endEdit,
    enqueuePolicyPatch,
    runRecoveryCheck,
    toggleWatchSession,
    unpinSession,
    toggleAdvanced() {
      state.advancedOpen = !state.advancedOpen;
      view.render(["advanced"]);
    },
    openAccountSwitch() {
      void Promise.resolve(ctx.commands?.invoke?.("kimicode-plus.accounts.openSwitch")).catch(() => {
        state.notice = "请先安装并启用「多账号切换」插件。";
        queueDraw("notice");
      });
    },
    chooseRange(range) {
      if (range === state.range) return;
      state.range = range;
      retry("history");
    },
    chooseTab(tab) {
      const normalized = tab === "stats" ? "stats" : "main";
      if (state.activeTab === normalized) return;
      state.activeTab = normalized;
      view.render(["header", "tabs"]);
    },
    retry
  }, { surface, sessionController });
  lifecycle.add(view.dispose);
  if (sessionController) {
    lifecycle.add(sessionController.subscribe(() => {
      if (!lifecycle.closed) view.render(["header", "policy", "advanced"]);
    }));
  }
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
    queueDraw("recovery", "advanced", "sessions");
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
    if (state.refreshing && allReadings.every((key) => state.readings[key]?.status === "ready")) state.notice = "状态已刷新。";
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
    void recoveryAction("recovery.check", void 0, "已核对额度恢复状态。");
  }
  function toggleWatchSession(id, kind, watch) {
    if (lifecycle.closed || !id || state.checkingRecovery || state.recoveryBusyKey) return;
    state.recoveryBusyKey = `${kind}:${id}`;
    void recoveryAction(watch ? "recovery.watch" : "recovery.unwatch", { id, kind }, watch ? "已加入限流自动续跑。" : "已停止监听该任务。");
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
      void refreshSettingsPinnedList();
    } else if (event?.type === "keepalive.session" || event?.type === "keepalive.changed") {
      void refreshSettingsPinnedList();
    }
  }));
  lifecycle.add(subscribe(ctx, "recovery", (event) => {
    if (lifecycle.closed || !event || typeof event !== "object") return;
    if (("entries" in event || "enabled" in event) && !policyPending && !state.checkingRecovery && !state.recoveryBusyKey) {
      recoveryVersion += 1;
      updateRecovery(event);
    }
  }));
  lifecycle.add(listen(globalThis, "ekd:active-session", () => queueDraw("recovery", "policy")));
  lifecycle.add(listen(globalThis, "ekd:account-switched", () => {
    if (lifecycle.closed) return;
    invalidate("summary", "sessions", "receipts", "recovery");
    requestRefresh();
    void refreshSettingsPinnedList();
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
      void refreshSettingsPinnedList();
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
  const initialSections = ["header", "banners", "recovery", "policy", "compaction", "advanced", "summary", "history", "retention", "sessions", "receipts", "notice"];
  if (surface === "right-panel") initialSections.splice(1, 0, "tabs");
  view.render(initialSections);
  checkVisibility();
  if (sessionController && isVisible()) sessionController.syncActive();
  const handle = () => lifecycle.dispose();
  handle.dispose = handle;
  handle.selectTab = (tab) => {
    if (lifecycle.closed || surface !== "right-panel") return;
    state.activeTab = tab === "stats" ? "stats" : "main";
    view.render(["header", "tabs"]);
  };
  handle.focusSession = () => {
    if (lifecycle.closed || surface !== "right-panel") return;
    state.activeTab = "main";
    view.render(["header", "tabs"]);
    sessionController?.syncActive(true);
    view.focusSession?.();
  };
  return handle;
}

// plugins/cache-guard-src/src/services/keepalive.js
var VIEW_TTL_MS = 1e4;
var VIEW_CAPACITY = 64;
function createKeepAliveService(ctx) {
  const views = /* @__PURE__ */ new Map();
  const reads = /* @__PURE__ */ new Map();
  const writes = /* @__PURE__ */ new Set();
  const writeGenerations = /* @__PURE__ */ new Map();
  let listRead = null;
  let writeSeq = 0;
  let disposed = false;
  function prune(now) {
    for (const [id, entry] of views) {
      if (now - entry.fetchedAt >= VIEW_TTL_MS) views.delete(id);
    }
  }
  function publish(id, view) {
    if (disposed || !id || !view || typeof view !== "object" || view.sessionId !== id || typeof view.effectiveEnabled !== "boolean") return;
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
  function list() {
    if (disposed) return Promise.resolve([]);
    if (listRead) return listRead.promise;
    const request = { controller: new AbortController() };
    request.promise = timedRead(ctx, "keepalive.list", {}, request.controller).then((res) => {
      if (disposed) return [];
      return Array.isArray(res?.items) ? res.items : [];
    }).finally(() => {
      if (listRead === request) listRead = null;
    });
    listRead = request;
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
      if (opts.pinned !== void 0) payload.pinned = Boolean(opts.pinned);
      if (opts.pinnedDurationMinutes !== void 0) payload.pinnedDurationMinutes = opts.pinnedDurationMinutes;
      const previous = views.get(id);
      const view = await coreRequest(ctx, "keepalive.session.set", payload, controller.signal);
      if (disposed || writeGenerations.get(id) !== gen) return;
      const latest = views.get(id);
      if (latest && latest !== previous && matchesKeepAliveLeaseView(latest.view, view, payload)) {
        return latest.view;
      }
      return acceptLive(id, view);
    } finally {
      writes.delete(controller);
    }
  }
  function invalidateAll() {
    writeGenerations.clear();
    for (const controller of writes) controller.abort();
    for (const { controller } of reads.values()) controller.abort();
    reads.clear();
    if (listRead) {
      listRead.controller.abort();
      listRead = null;
    }
    views.clear();
  }
  return {
    peek,
    read,
    list,
    acceptLive,
    invalidateAll,
    setMode,
    isLoading: (id) => reads.has(id),
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const { controller } of reads.values()) controller.abort();
      if (listRead) listRead.controller.abort();
      for (const controller of writes) controller.abort();
      reads.clear();
      listRead = null;
      writes.clear();
      writeGenerations.clear();
      views.clear();
    }
  };
}

// plugins/cache-guard-src/src/state/session-lease.js
function isValidViewFor(id, view) {
  return Boolean(id && view && typeof view === "object" && view.sessionId === id && typeof view.effectiveEnabled === "boolean");
}
function isTransientReadError(cause) {
  if (!cause || cause.name === "AbortError" || cause.retryable === false) return false;
  return [408, 429, 502, 503, 504].includes(cause.status) || cause.name === "TimeoutError" || ["NATIVE_TIMEOUT", "RATE_LIMIT", "ETIMEDOUT", "ECONNRESET"].includes(cause.code);
}
function compactError(cause) {
  if (cause?.status === 403) return "当前无权访问此会话";
  if (cause?.status === 404) return "会话已不存在";
  return "";
}
function getExplicitHoursFromView(view) {
  if (!view || typeof view !== "object") return null;
  if (view.pinned && Number(view.pinnedDurationMinutes) > 0) {
    return clampLeaseHours(Math.round(Number(view.pinnedDurationMinutes) / 60));
  }
  if (view.untilAt) {
    const ms = new Date(view.untilAt).getTime() - Date.now();
    if (Number.isFinite(ms) && ms > 0) {
      return clampLeaseHours(Math.round(ms / 36e5));
    }
  }
  if (Number(view.durationMinutes) > 0) {
    return clampLeaseHours(Math.round(Number(view.durationMinutes) / 60));
  }
  return null;
}
function deriveHoursFromView(view) {
  return getExplicitHoursFromView(view) ?? DEFAULT_LEASE_HOURS;
}
function isViewRunning(view) {
  return Boolean(view?.inFlight || view?.leaseId && view.effectiveEnabled && view.state !== "stopped");
}
function evaluateSaveResult(mode, opts, view, successMessage) {
  if (mode === "count") {
    if (view.mode !== mode || !view.effectiveEnabled || !view.leaseId || !isViewRunning(view)) {
      if (view.stoppedReason) {
        return {
          ok: false,
          error: friendlyStopAlert(view.stoppedReason, view.stoppedDetail) || view.stoppedDetail || stopReasonLabel(view.stoppedReason) || "保活开启失败"
        };
      }
      return {
        ok: false,
        error: "未确认开启保活，请刷新核对"
      };
    }
    return { ok: true, message: successMessage };
  }
  if (mode === "off") {
    if (view.mode !== mode || view.effectiveEnabled || view.leaseId || view.inFlight) {
      return {
        ok: false,
        error: "未确认停止保活，请刷新核对"
      };
    }
    return { ok: true, message: successMessage };
  }
  if (mode === "pin" && typeof opts?.pinned === "boolean" && (view.pinned ?? false) !== opts.pinned) {
    return {
      ok: false,
      error: opts.pinned ? "未确认设为常驻，请刷新核对" : "未确认取消常驻，请刷新核对"
    };
  }
  return { ok: true, message: successMessage };
}
function createSessionLeaseController(ctx, lifecycle) {
  const service = createKeepAliveService(ctx);
  const pendingSaves = /* @__PURE__ */ new Map();
  const unconfirmedSessions = /* @__PURE__ */ new Set();
  const listeners = /* @__PURE__ */ new Set();
  const getActiveId = () => (ctx.activeSessionId?.() || "").trim();
  let autoRetriedTarget = null;
  const state = {
    id: getActiveId(),
    target: /* @__PURE__ */ Symbol("session"),
    view: null,
    loading: false,
    saving: false,
    error: "",
    readFailed: false,
    saveUnconfirmed: false,
    message: "",
    hoursDraft: DEFAULT_LEASE_HOURS,
    hoursDirty: false,
    allowWalletDraft: false,
    pinnedItems: [],
    unpinningId: "",
    readGeneration: 0,
    resetGeneration: 0,
    listGeneration: 0
  };
  function isSameEpoch(resetGen) {
    return !lifecycle.closed && state.resetGeneration === resetGen;
  }
  function hasReliableView() {
    return Boolean(
      state.id && isValidViewFor(state.id, state.view) && !state.loading && !state.readFailed && !state.saveUnconfirmed
    );
  }
  function emit() {
    if (lifecycle.closed) return;
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
      }
    }
  }
  function getSummary() {
    const reliable = !state.saveUnconfirmed && !state.readFailed;
    const cached = reliable ? service.peek(state.id) : void 0;
    const view = reliable ? isValidViewFor(state.id, cached) ? cached : isValidViewFor(state.id, state.view) ? state.view : void 0 : void 0;
    return summarizePill(state.id, view, state.loading || service.isLoading(state.id));
  }
  function setTarget(id) {
    state.id = id;
    state.target = Symbol(id || "empty");
    state.readGeneration += 1;
    const peeked = id ? service.peek(id) : null;
    state.view = isValidViewFor(id, peeked) ? peeked : null;
    state.loading = false;
    state.saving = Boolean(id && pendingSaves.has(id));
    state.readFailed = false;
    state.saveUnconfirmed = Boolean(id && unconfirmedSessions.has(id));
    state.error = state.saveUnconfirmed ? "上次提交未确认，不会自动重试，请刷新核对" : "";
    state.message = "";
    state.hoursDirty = false;
    state.hoursDraft = deriveHoursFromView(state.view);
    state.allowWalletDraft = Boolean(state.view?.allowWallet);
  }
  async function loadPinnedList() {
    if (lifecycle.closed) return;
    const resetEpoch = state.resetGeneration;
    const generation = ++state.listGeneration;
    try {
      const items = await service.list();
      if (!isSameEpoch(resetEpoch) || state.listGeneration !== generation) return;
      const pinned = items.filter((item) => item && item.pinned);
      if (JSON.stringify(state.pinnedItems) !== JSON.stringify(pinned)) {
        state.pinnedItems = pinned;
        emit();
      }
    } catch {
    }
  }
  async function load(force = false) {
    if (lifecycle.closed || !state.id) return;
    if (!force && unconfirmedSessions.has(state.id)) return;
    const { id, target } = state;
    const resetEpoch = state.resetGeneration;
    const generation = ++state.readGeneration;
    const isCurrent = () => isSameEpoch(resetEpoch) && state.target === target && state.id === id && state.readGeneration === generation;
    const hadUnconfirmed = state.saveUnconfirmed || unconfirmedSessions.has(id);
    const hadReadError = state.readFailed;
    const canAutoRetry = !force && !state.view && !hadReadError && !hadUnconfirmed && !pendingSaves.has(id) && autoRetriedTarget !== target;
    let request = service.read(id, force);
    state.loading = !state.view || force;
    state.readFailed = false;
    if (force) state.message = "";
    emit();
    let retried = false;
    while (true) {
      try {
        const view = await request;
        if (!isCurrent()) return;
        if (!isValidViewFor(id, view)) {
          throw new Error("未返回当前会话保活状态");
        }
        unconfirmedSessions.delete(id);
        state.view = view;
        state.saveUnconfirmed = false;
        state.readFailed = false;
        if (hadUnconfirmed || hadReadError) state.error = "";
        if (!state.hoursDirty) state.hoursDraft = deriveHoursFromView(view);
        if (!state.saving) state.allowWalletDraft = Boolean(view.allowWallet);
        state.loading = false;
        emit();
        return;
      } catch (cause) {
        if (!isCurrent()) return;
        if (canAutoRetry && !retried && !unconfirmedSessions.has(id) && !pendingSaves.has(id) && isTransientReadError(cause)) {
          retried = true;
          autoRetriedTarget = target;
          request = service.read(id, force);
          continue;
        }
        const detail = compactError(cause);
        state.loading = false;
        state.readFailed = true;
        state.saveUnconfirmed = hadUnconfirmed;
        state.error = hadUnconfirmed ? detail ? `上次提交未确认，刷新失败，${detail}` : "上次提交未确认，刷新失败，请重试" : detail ? `读取状态失败，${detail}` : "读取状态失败，请重试";
        emit();
        return;
      }
    }
  }
  async function applyMode(mode, options, successMessage = "已保存") {
    const targetSessionId = state.id;
    const resetEpoch = state.resetGeneration;
    if (lifecycle.closed || !targetSessionId || pendingSaves.has(targetSessionId)) return;
    const opts = typeof options === "number" ? { targetCount: options } : options && typeof options === "object" ? options : {};
    const request = {
      mode,
      targetCount: opts.targetCount,
      durationMinutes: opts.durationMinutes,
      untilAt: opts.untilAt,
      allowWallet: opts.allowWallet,
      pinned: opts.pinned,
      previousLeaseId: state.view?.leaseId || "",
      previousUntilAt: state.view?.untilAt || "",
      successMessage,
      resetGen: resetEpoch,
      confirmed: false
    };
    pendingSaves.set(targetSessionId, request);
    state.saving = true;
    state.message = "";
    state.error = "";
    state.readFailed = false;
    state.saveUnconfirmed = false;
    emit();
    try {
      const view = await service.setMode(targetSessionId, mode, opts);
      if (!isSameEpoch(resetEpoch)) return;
      if (request.confirmed) {
        void loadPinnedList();
        emit();
        return;
      }
      if (!isValidViewFor(targetSessionId, view)) {
        throw new Error("未返回保存后的保活状态");
      }
      unconfirmedSessions.delete(targetSessionId);
      const outcome = evaluateSaveResult(mode, opts, view, successMessage);
      if (state.id === targetSessionId) {
        state.readGeneration += 1;
        state.loading = false;
        state.readFailed = false;
        state.saveUnconfirmed = false;
        state.view = view;
        state.allowWalletDraft = Boolean(view.allowWallet);
        if (outcome.ok) {
          state.error = "";
          state.message = outcome.message;
          if (mode === "count") {
            state.hoursDirty = false;
            const explicitHours = getExplicitHoursFromView(view);
            if (explicitHours !== null) state.hoursDraft = explicitHours;
          }
        } else {
          state.message = "";
          state.error = outcome.error;
        }
      }
      void loadPinnedList();
    } catch (cause) {
      if (!isSameEpoch(resetEpoch) || request.confirmed) return;
      unconfirmedSessions.add(targetSessionId);
      if (state.id === targetSessionId) {
        state.readGeneration += 1;
        state.loading = false;
        state.message = "";
        state.readFailed = false;
        state.saveUnconfirmed = true;
        const detail = compactError(cause);
        state.error = detail ? `保存结果未确认，不会自动重试，请刷新核对，${detail}` : "保存结果未确认，不会自动重试，请刷新核对";
      }
    } finally {
      if (!isSameEpoch(resetEpoch)) return;
      if (pendingSaves.get(targetSessionId) === request) pendingSaves.delete(targetSessionId);
      if (state.id === targetSessionId && state.saving && !pendingSaves.has(targetSessionId)) {
        state.saving = false;
      }
      emit();
    }
  }
  function guardReliableAction() {
    if (lifecycle.closed || !state.id || state.id !== getActiveId() || state.saving || pendingSaves.has(state.id)) return false;
    if (hasReliableView()) return true;
    if (!state.loading) {
      state.message = "";
      if (!state.error) {
        state.error = state.saveUnconfirmed ? "上次提交未确认，请先刷新核对" : "状态未知，请先刷新核对";
      }
      emit();
    }
    return false;
  }
  function setHours(hours) {
    const next = clampLeaseHours(hours);
    if (state.hoursDraft === next && state.hoursDirty) return;
    state.hoursDraft = next;
    state.hoursDirty = true;
    if (!state.readFailed && !state.saveUnconfirmed) state.error = "";
    emit();
  }
  function setAllowWallet(allow) {
    const next = Boolean(allow);
    if (state.allowWalletDraft === next) return;
    state.allowWalletDraft = next;
    emit();
  }
  function start() {
    if (!guardReliableAction()) return;
    const hours = clampLeaseHours(state.hoursDraft);
    const mins = hours * 60;
    const pinned = Boolean(state.view.pinned);
    return applyMode("count", {
      targetCount: hoursToCount(hours),
      durationMinutes: mins,
      allowWallet: Boolean(state.allowWalletDraft),
      pinnedDurationMinutes: pinned ? mins : void 0
    }, pinned ? `已开启常驻保活（本轮 ${hours} 小时）` : `已开启单次保活 ${hours} 小时`);
  }
  function extendOneHour() {
    if (!guardReliableAction()) return;
    const base = getExplicitHoursFromView(state.view) ?? clampLeaseHours(state.hoursDraft);
    const nextHours = Math.min(MAX_LEASE_HOURS, base + 1);
    const mins = nextHours * 60;
    const pinned = Boolean(state.view.pinned);
    return applyMode("count", {
      targetCount: hoursToCount(nextHours),
      durationMinutes: mins,
      allowWallet: Boolean(state.allowWalletDraft),
      pinnedDurationMinutes: pinned ? mins : void 0
    }, nextHours >= MAX_LEASE_HOURS ? "已延长至最长上限 8 小时" : `已延长至 ${nextHours} 小时`);
  }
  function stop() {
    if (!guardReliableAction()) return;
    return applyMode("off", void 0, "已停止当前保活");
  }
  function togglePin() {
    if (!guardReliableAction()) return;
    const nextPinned = !Boolean(state.view.pinned);
    const hours = clampLeaseHours(state.hoursDraft);
    const mins = hours * 60;
    return applyMode("pin", {
      pinned: nextPinned,
      pinnedDurationMinutes: nextPinned ? mins : void 0
    }, nextPinned ? "已标记为常驻会话，离开后将自动续保" : "已取消常驻标记");
  }
  async function unpinSession(sessionId) {
    const id = String(sessionId || "").trim();
    if (lifecycle.closed || !id || state.unpinningId) return;
    if (id === state.id) {
      if (hasReliableView() && state.view.pinned) await togglePin();
      return;
    }
    const resetEpoch = state.resetGeneration;
    state.unpinningId = id;
    emit();
    try {
      const view = await service.setMode(id, "pin", { pinned: false });
      if (!isSameEpoch(resetEpoch)) return;
      if (!isValidViewFor(id, view) || (view.pinned ?? false) !== false) {
        throw new Error("未确认取消常驻，请刷新核对");
      }
      state.pinnedItems = state.pinnedItems.filter((item) => item.sessionId !== id);
      void loadPinnedList();
    } catch (cause) {
      if (!isSameEpoch(resetEpoch)) return;
      const detail = compactError(cause);
      state.error = detail ? `取消常驻失败，${detail}` : "取消常驻失败，请重试";
    } finally {
      if (!isSameEpoch(resetEpoch)) return;
      state.unpinningId = "";
      emit();
    }
  }
  function syncActive(force = false) {
    if (lifecycle.closed) return;
    const id = getActiveId();
    const changed = state.id !== id;
    if (changed) {
      setTarget(id);
    }
    const shouldLoad = Boolean(
      id && (force || changed && !unconfirmedSessions.has(id) || !state.view && !state.readFailed && !state.saveUnconfirmed && listeners.size > 0)
    );
    if (changed && !shouldLoad) {
      emit();
    }
    if (shouldLoad) {
      void load(force);
    }
    if (force || changed || listeners.size > 0) {
      void loadPinnedList();
    }
  }
  function handleReset() {
    if (lifecycle.closed) return;
    service.invalidateAll?.();
    pendingSaves.clear();
    unconfirmedSessions.clear();
    state.resetGeneration += 1;
    state.readGeneration += 1;
    state.listGeneration += 1;
    state.target = Symbol(state.id || "empty");
    state.view = null;
    state.loading = false;
    state.saving = false;
    state.error = "";
    state.readFailed = false;
    state.saveUnconfirmed = false;
    state.message = "";
    state.hoursDirty = false;
    state.hoursDraft = DEFAULT_LEASE_HOURS;
    state.allowWalletDraft = false;
    state.pinnedItems = [];
    state.unpinningId = "";
    const nextId = getActiveId();
    if (!nextId) emit();
    syncActive(true);
  }
  lifecycle.add(() => {
    listeners.clear();
    service.dispose();
    pendingSaves.clear();
    unconfirmedSessions.clear();
  });
  lifecycle.add(subscribe(ctx, "keepalive", (event) => {
    if (lifecycle.closed) return;
    if (event?.type === "keepalive.reset") {
      handleReset();
      return;
    }
    if (event?.type === "keepalive.changed") {
      void loadPinnedList();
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
    unconfirmedSessions.delete(id);
    if (state.id === id) {
      state.readGeneration += 1;
      state.view = view;
      state.loading = false;
      state.readFailed = false;
      state.saveUnconfirmed = false;
      if (!state.saving || request?.confirmed) {
        state.allowWalletDraft = Boolean(view.allowWallet);
      }
      if (request?.confirmed) {
        state.saving = false;
        const outcome = evaluateSaveResult(request.mode, request, view, request.successMessage || "已保存");
        if (outcome.ok) {
          state.error = "";
          state.message = `已保存，${outcome.message}`;
          if (request.mode === "count") {
            state.hoursDirty = false;
            const explicitHours = getExplicitHoursFromView(view);
            if (explicitHours !== null) state.hoursDraft = explicitHours;
          }
        } else {
          state.message = "";
          state.error = outcome.error;
        }
      } else {
        if (!state.hoursDirty) state.hoursDraft = deriveHoursFromView(view);
        if (!state.saving) {
          state.error = "";
          state.message = "";
        }
      }
    }
    void loadPinnedList();
    emit();
  }));
  lifecycle.add(subscribe(ctx, "automation", (event) => {
    if (lifecycle.closed) return;
    if (event?.type === "keepalive.reset") {
      handleReset();
      return;
    }
    if (!isPolicyEvent(event)) return;
    if (state.id) void load(true);
    void loadPinnedList();
  }));
  lifecycle.add(listen(globalThis, "ekd:active-session", () => syncActive()));
  lifecycle.add(listen(globalThis, "ekd:account-switched", () => handleReset()));
  return {
    state,
    getSummary,
    syncActive,
    load,
    loadPinnedList,
    applyMode,
    setHours,
    setAllowWallet,
    start,
    extendOneHour,
    stop,
    togglePin,
    unpinSession,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
}

// plugins/cache-guard-src/src/entry/renderer.js
var COMMAND_SESSION_MENU = "kimicode-plus.cache-guard.sessionMenu";
var ENTRY_ID = "cache-guard-panel";
var CLOCK_ICON_PATH = "M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2Zm0 5v5l3 2";
async function activate(ctx) {
  const lifecycle = createCleanup();
  ctx.onDispose?.(lifecycle.dispose);
  if (lifecycle.closed) return;
  const sessionLease = createSessionLeaseController(ctx, lifecycle);
  const mountedPanels = /* @__PURE__ */ new Set();
  let panelHandle = null;
  function openPanel(focusSession = true) {
    if (lifecycle.closed) return { opened: false, sessionId: "" };
    panelHandle?.open?.();
    if (focusSession) {
      for (const panel of mountedPanels) panel.focusSession?.();
      sessionLease.syncActive(true);
    }
    return { opened: Boolean(panelHandle), sessionId: (ctx.activeSessionId?.() || "").trim() };
  }
  try {
    if (ctx.rightPanel?.mount) {
      panelHandle = ctx.rightPanel.mount({
        title: "缓存保活",
        render(element) {
          if (lifecycle.closed) return;
          const panel = createDashboard(ctx, element, {
            surface: "right-panel",
            sessionController: sessionLease
          });
          mountedPanels.add(panel);
          const release = lifecycle.add(() => {
            mountedPanels.delete(panel);
            panel.dispose();
          });
          return () => release?.();
        }
      });
      lifecycle.add(panelHandle);
      if (ctx.plugin?.surface === "popout") {
        panelHandle?.open?.();
      } else if (ctx.entry?.add) {
        lifecycle.add(ctx.entry.add({
          id: ENTRY_ID,
          title: "缓存保活",
          icon: CLOCK_ICON_PATH,
          open: () => openPanel(true)
        }));
      }
    }
    if (lifecycle.closed) return;
    if (ctx.commands?.register) {
      const unregister = () => {
        void Promise.resolve().then(() => ctx.commands.unregister?.(COMMAND_SESSION_MENU)).catch((cause) => {
          ctx.log?.("warn", `注销缓存保活面板命令失败：${errorText(cause)}`);
        });
      };
      try {
        await ctx.commands.register(COMMAND_SESSION_MENU, {
          title: "打开缓存保活面板",
          run: () => openPanel(true)
        });
        lifecycle.add(unregister);
      } catch (cause) {
        ctx.log?.("warn", `注册缓存保活面板命令失败：${errorText(cause)}`);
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
  if (!lifecycle.closed) {
    lifecycle.add(createDashboard(ctx, element, { surface: "settings" }));
  }
  return lifecycle.dispose;
}
export {
  activate,
  renderSettings
};

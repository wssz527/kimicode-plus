export const HOUR_OPTIONS = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8]);
export const PRESET_HOURS = Object.freeze([1, 2, 4, 8]);
export const DEFAULT_LEASE_HOURS = 2;
export const DEFAULT_LEASE_DURATION_MINUTES = DEFAULT_LEASE_HOURS * 60;
export const MAX_LEASE_HOURS = 8;

export function clampLeaseHours(hours) {
  const n = Math.round(Number(hours));
  if (!Number.isFinite(n)) return DEFAULT_LEASE_HOURS;
  return Math.max(1, Math.min(MAX_LEASE_HOURS, n));
}

export function hoursToCount(hours) {
  const mins = clampLeaseHours(hours) * 60;
  return Math.min(20, Math.max(1, Math.ceil(mins / 25)));
}

export const DEFAULT_POLICY = Object.freeze({
  keepAlive: { enabled: false, minutes: 25 },
  idleKeepAlive: {
    enabled: false,
    pinnedOnly: false,
    defaultCount: 2,
    minQuotaPercent: 10,
    autoMinContextTokens: 80_000,
    autoMaxCount: 2,
    autoMaxDurationMinutes: 60,
    autoMaxSessions: 1,
    autoAllowWallet: false,
  },
  compaction: {
    enabled: false,
    idleMinutes: 25,
    contextThreshold: 60,
    warmOnly: true,
    pinnedOnly: true,
  },
  recovery: { enabled: false, intervalSeconds: 60, entries: [], rateLimitedSessions: [] },
});

export function parseIntInRange(text, min, max) {
  const trimmed = String(text ?? "").trim();
  if (!/^-?\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) return null;
  return parsed;
}

export function normalizePolicy(raw, base = DEFAULT_POLICY) {
  const src = raw && typeof raw === "object" ? raw : {};
  const keepAlive = src.keepAlive && typeof src.keepAlive === "object" ? src.keepAlive : {};
  const idleKeepAlive = src.idleKeepAlive && typeof src.idleKeepAlive === "object" ? src.idleKeepAlive : {};
  const compaction = src.compaction && typeof src.compaction === "object" ? src.compaction : {};
  const recovery = src.recovery && typeof src.recovery === "object" ? src.recovery : {};
  const nextIdleKeepAlive = {
    enabled: idleKeepAlive.enabled ?? base.idleKeepAlive.enabled,
    defaultCount: Number.isFinite(Number(idleKeepAlive.defaultCount))
      ? Number(idleKeepAlive.defaultCount)
      : base.idleKeepAlive.defaultCount,
    minQuotaPercent: Number.isFinite(Number(idleKeepAlive.minQuotaPercent))
      ? Number(idleKeepAlive.minQuotaPercent)
      : base.idleKeepAlive.minQuotaPercent,
  };
  if ("pinnedOnly" in idleKeepAlive || "pinnedOnly" in base.idleKeepAlive) {
    nextIdleKeepAlive.pinnedOnly = Boolean(idleKeepAlive.pinnedOnly ?? base.idleKeepAlive.pinnedOnly);
  }
  if ("autoMinContextTokens" in idleKeepAlive || "autoMinContextTokens" in base.idleKeepAlive) {
    nextIdleKeepAlive.autoMinContextTokens = Number.isFinite(Number(idleKeepAlive.autoMinContextTokens))
      ? Math.max(80_000, Math.min(2_000_000, Number(idleKeepAlive.autoMinContextTokens)))
      : base.idleKeepAlive.autoMinContextTokens;
  }
  if ("autoMaxCount" in idleKeepAlive || "autoMaxCount" in base.idleKeepAlive) {
    nextIdleKeepAlive.autoMaxCount = Number.isFinite(Number(idleKeepAlive.autoMaxCount))
      ? Math.max(1, Math.min(2, Number(idleKeepAlive.autoMaxCount)))
      : base.idleKeepAlive.autoMaxCount;
  }
  if ("autoMaxDurationMinutes" in idleKeepAlive || "autoMaxDurationMinutes" in base.idleKeepAlive) {
    nextIdleKeepAlive.autoMaxDurationMinutes = Number.isFinite(Number(idleKeepAlive.autoMaxDurationMinutes))
      ? Math.max(1, Math.min(60, Number(idleKeepAlive.autoMaxDurationMinutes)))
      : base.idleKeepAlive.autoMaxDurationMinutes;
  }
  if ("autoMaxSessions" in idleKeepAlive || "autoMaxSessions" in base.idleKeepAlive) {
    nextIdleKeepAlive.autoMaxSessions = Number.isFinite(Number(idleKeepAlive.autoMaxSessions))
      ? Math.max(1, Math.min(2, Number(idleKeepAlive.autoMaxSessions)))
      : base.idleKeepAlive.autoMaxSessions;
  }
  if ("autoAllowWallet" in idleKeepAlive || "autoAllowWallet" in base.idleKeepAlive) {
    nextIdleKeepAlive.autoAllowWallet = false;
  }
  const nextCompaction = {
    enabled: compaction.enabled ?? base.compaction.enabled,
    idleMinutes: Number.isFinite(Number(compaction.idleMinutes))
      ? Number(compaction.idleMinutes)
      : base.compaction.idleMinutes,
    contextThreshold: Number.isFinite(Number(compaction.contextThreshold))
      ? Number(compaction.contextThreshold)
      : base.compaction.contextThreshold,
  };
  if ("warmOnly" in compaction || "warmOnly" in base.compaction) {
    nextCompaction.warmOnly = Boolean(compaction.warmOnly ?? base.compaction.warmOnly);
  }
  if ("pinnedOnly" in compaction || "pinnedOnly" in base.compaction) {
    nextCompaction.pinnedOnly = Boolean(compaction.pinnedOnly ?? base.compaction.pinnedOnly);
  }
  const nextRecovery = {
    enabled: recovery.enabled ?? base.recovery.enabled,
    intervalSeconds: Number.isFinite(Number(recovery.intervalSeconds))
      ? Number(recovery.intervalSeconds)
      : base.recovery.intervalSeconds,
    entries: Array.isArray(recovery.entries) ? recovery.entries.slice() : base.recovery.entries.slice(),
  };
  if ("rateLimitedSessions" in recovery || "rateLimitedSessions" in base.recovery) {
    nextRecovery.rateLimitedSessions = Array.isArray(recovery.rateLimitedSessions)
      ? recovery.rateLimitedSessions.slice()
      : (Array.isArray(base.recovery.rateLimitedSessions) ? base.recovery.rateLimitedSessions.slice() : []);
  }
  return {
    keepAlive: {
      enabled: keepAlive.enabled ?? base.keepAlive.enabled,
      minutes: Number.isFinite(Number(keepAlive.minutes)) ? Number(keepAlive.minutes) : base.keepAlive.minutes,
    },
    idleKeepAlive: nextIdleKeepAlive,
    compaction: nextCompaction,
    recovery: nextRecovery,
  };
}

export function parseRecoveryEntryTarget(entry) {
  const rawId = String(entry?.id ?? "");
  const kind = entry?.kind === "planner" ? "planner" : "session";
  const prefix = `${kind}:`;
  const id = rawId.startsWith(prefix) ? rawId.slice(prefix.length) : rawId;
  return { id, kind };
}

export function isPolicyEvent(event) {
  return event && typeof event === "object" && ("idleKeepAlive" in event || "keepAlive" in event || "compaction" in event);
}

export function matchesKeepAliveLeaseView(liveView, rpcView, payload = {}) {
  if (!liveView || !rpcView || typeof liveView !== "object" || typeof rpcView !== "object") return false;
  if (payload.mode !== "pin" && liveView.mode !== payload.mode) return false;
  if (liveView.mode !== rpcView.mode) return false;
  if (payload.pinned !== undefined && Boolean(liveView.pinned) !== Boolean(payload.pinned)) return false;
  if (payload.mode === "count") {
    if (liveView.targetCount !== rpcView.targetCount) return false;
    if ((liveView.leaseId ?? "") !== (rpcView.leaseId ?? "")) return false;
    if ((liveView.untilAt ?? "") !== (rpcView.untilAt ?? "")) return false;
    if (Boolean(liveView.allowWallet) !== Boolean(rpcView.allowWallet ?? payload.allowWallet)) return false;
    return true;
  }
  return (liveView.leaseId ?? "") === (rpcView.leaseId ?? "")
    && (liveView.untilAt ?? "") === (rpcView.untilAt ?? "");
}

export function matchesPendingKeepAliveConfirm(request, view) {
  if (!request || !view || typeof view !== "object") return false;
  if (request.pinned !== undefined && Boolean(view.pinned) !== Boolean(request.pinned)) return false;
  if (request.mode === "pin") return true;
  if (view.mode !== request.mode) return false;
  if (request.mode !== "count") {
    return !view.leaseId;
  }
  if (request.targetCount !== undefined && view.targetCount !== request.targetCount) return false;
  if (request.untilAt && view.untilAt !== request.untilAt) return false;
  if (request.allowWallet !== undefined && view.allowWallet !== undefined
    && Boolean(view.allowWallet) !== Boolean(request.allowWallet)) {
    return false;
  }
  if (request.previousLeaseId && view.leaseId === request.previousLeaseId) return false;
  if (!request.untilAt && request.durationMinutes && request.previousUntilAt && view.untilAt === request.previousUntilAt) {
    return false;
  }
  if (!request.previousLeaseId && !view.leaseId && view.state === "stopped"
    && view.stoppedReason !== "quota_low" && view.stoppedReason !== "wallet_unauthorized") {
    return false;
  }
  return true;
}

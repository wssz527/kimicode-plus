export const DEFAULT_POLICY = Object.freeze({
  keepAlive: { enabled: false, minutes: 25 },
  idleKeepAlive: { enabled: false, defaultCount: 2, minQuotaPercent: 10 },
  compaction: { enabled: false, idleMinutes: 25, contextThreshold: 60 },
  recovery: { enabled: false, intervalSeconds: 60, entries: [] },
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

export function parseRecoveryEntryTarget(entry) {
  const rawId = String(entry?.id ?? "");
  const kind = entry?.kind === "planner" ? "planner" : "session";
  const prefix = `${kind}:`;
  const id = rawId.startsWith(prefix) ? rawId.slice(prefix.length) : rawId;
  return { id, kind };
}

export function isPolicyEvent(event) {
  return event && typeof event === "object" && ("idleKeepAlive" in event || "keepAlive" in event);
}

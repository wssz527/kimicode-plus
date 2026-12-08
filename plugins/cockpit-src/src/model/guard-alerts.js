export const PLUGIN_ID = "kimicode-plus.cockpit";
export const COMMAND_OPEN = "kimicode-plus.cockpit.open";
export const COMMAND_TOGGLE_HUD = "kimicode-plus.cockpit.toggleHud";
export const COMMAND_RECEIVE_GUARD_ALERTS = "kimicode-plus.cockpit.receiveGuardAlerts";
export const COMMAND_GUARD_OPEN = "kimicode-plus.guard.open";
export const COMMAND_GUARD_SNAPSHOT = "kimicode-plus.guard.alertSnapshot";
export const HUD_GUARD_BUDGET_BYTES = 24 * 1024;

const kinds = new Set(["TOOL_LOOP", "TASK_STALLED", "CACHE_MISS_SPIKE"]);
const encoder = new TextEncoder();
const warningKinds = { TASK_STALL_SUSPECTED: "TASK_STALLED", CACHE_DROP_NOTICE: "CACHE_MISS_SPIKE" };

function canonicalKind(kind) {
  return Object.hasOwn(warningKinds, kind) ? warningKinds[kind] : kind;
}

function trim(value, limit) {
  return typeof value === "string" ? Array.from(value.trim()).slice(0, limit).join("") : "";
}

export function guardAlertKey(alert) {
  return JSON.stringify([alert.sessionId, alert.taskId ? `task:${alert.taskId}` : canonicalKind(alert.kind)]);
}

export function normalizeGuardAlerts(raw, nowMs = Date.now()) {
  if (!Array.isArray(raw)) return [];
  const grouped = new Map();
  for (const alert of raw.slice(0, 100)) {
    const id = trim(alert?.id, 160);
    const sessionId = trim(alert?.sessionId, 160);
    const kind = canonicalKind(alert?.kind);
    if (!id || !sessionId || !kinds.has(kind)) continue;
    const at = Number.isFinite(alert.at) && alert.at > 0 ? alert.at : nowMs;
    const rawDuration = Number(alert.stalledMs ?? alert.durationMs);
    const durationMs = Number.isFinite(rawDuration) ? Math.max(0, rawDuration) : 0;
    const level = Object.hasOwn(warningKinds, alert.kind) || alert.level === "suspected_stall" || alert.severity === "warning" || kind === "CACHE_MISS_SPIKE"
      ? "suspected_stall" : "confirmed_anomaly";
    const reasonCode = trim(alert.reasonCode, 60);
    const entry = {
      id, key: `guard:${id}`, source: "guard", sessionId, sessionTitle: trim(alert.sessionTitle, 160) || sessionId,
      kind, level, reasonCode,
      badgeLabel: trim(alert.badgeLabel, 50) || (kind === "TOOL_LOOP" ? "反复报错" : kind === "CACHE_MISS_SPIKE" ? "缓存命中下降" : level === "suspected_stall" ? "疑似无进展" : "后台任务异常"),
      reason: trim(alert.summary ?? alert.reason, 500) || "防卡死提醒发现异常，请查看详情。",
      durationMs, sinceMs: Number(alert.sinceMs) || Math.max(0, at - durationMs), canAbortSession: false,
      taskId: trim(alert.taskId, 160), agentId: trim(alert.agentId, 160) || "main", at,
      lastProgressMs: Math.max(0, Number(alert.lastProgressMs) || 0), evidenceSource: trim(alert.evidenceSource, 80),
      interactionId: trim(alert.interactionId, 160),
    };
    const key = guardAlertKey(entry);
    const previous = grouped.get(key);
    if (!previous || (previous.level === entry.level ? at >= previous.at : entry.level === "confirmed_anomaly")) grouped.set(key, entry);
  }
  return [...grouped.values()].sort((a, b) => Number(b.level === "confirmed_anomaly") - Number(a.level === "confirmed_anomaly") || b.at - a.at).slice(0, 20);
}

export function mergeGuardAlerts(classified, guardAlerts, liveIds) {
  const byIssue = new Map([...classified.stalledOrError, ...classified.suspected].map(item => [guardAlertKey(item), item]));
  for (const guard of guardAlerts) {
    if (!liveIds.has(guard.sessionId)) continue;
    if (guard.interactionId && classified.approvals.some(item => item.sessionId === guard.sessionId && item.interactionId === guard.interactionId)) continue;
    const key = guardAlertKey(guard);
    const local = byIssue.get(key);
    if (!local) byIssue.set(key, guard);
    else {
      const stronger = local.level === "confirmed_anomaly" ? local : guard;
      byIssue.set(key, { ...local, ...stronger, key: local.key, guardDetails: true });
    }
  }
  const issues = [...byIssue.values()];
  return {
    stalledOrError: issues.filter(item => item.level === "confirmed_anomaly"),
    suspected: issues.filter(item => item.level === "suspected_stall"),
  };
}

export function budgetHudGuardSnapshot(alerts, updatedAt, budget = HUD_GUARD_BUDGET_BYTES) {
  const size = snapshot => encoder.encode(JSON.stringify(snapshot)).byteLength;
  const snapshot = { version: 2, updatedAt, dropped: 0, alerts: normalizeGuardAlerts(alerts, updatedAt).map(alert => ({
    id: alert.id, sessionId: alert.sessionId, taskId: alert.taskId || undefined, kind: alert.kind, level: alert.level,
    reasonCode: alert.reasonCode || undefined, reason: alert.reason, sessionTitle: alert.sessionTitle,
    at: alert.at, sinceMs: alert.sinceMs, durationMs: alert.durationMs || undefined,
    evidenceSource: alert.evidenceSource || undefined, lastProgressMs: alert.lastProgressMs || undefined,
    interactionId: alert.interactionId || undefined, agentId: alert.agentId === "main" ? undefined : alert.agentId,
  })) };
  if (size(snapshot) <= budget) return snapshot;
  for (const limit of [180, 70, 32]) {
    snapshot.alerts = snapshot.alerts.map(({ reason, sessionTitle, evidenceSource, ...alert }) => ({
      ...alert, reason: trim(reason, limit), sessionTitle: trim(sessionTitle, Math.min(80, limit)), evidenceSource: trim(evidenceSource, 40),
    }));
    if (size(snapshot) <= budget) return snapshot;
  }
  while (snapshot.alerts.length && size(snapshot) > budget) {
    snapshot.alerts.pop();
    snapshot.dropped += 1;
  }
  if (size(snapshot) > budget) throw new RangeError("HUD 快照预算小于必要元数据");
  return snapshot;
}

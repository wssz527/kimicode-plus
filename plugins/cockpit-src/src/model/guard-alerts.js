import { hasConflictingTerminalState, taskSlot, taskStartedAtOf, taskEndedAtOf, taskRunIdOf, isDefinitelyTerminalError } from "./task-failure.js";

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
  const agent = trim(alert?.agentId, 160) || "main";
  return JSON.stringify([alert.sessionId, alert.taskId ? [agent, alert.taskId] : canonicalKind(alert.kind)]);
}

function isCompatibleReason(local, guard) {
  if (!local?.reasonCode || !guard?.reasonCode) return true;
  return String(local.reasonCode).toLowerCase() === String(guard.reasonCode).toLowerCase();
}

function guardScope(alert) {
  return JSON.stringify([guardAlertKey(alert), alert.reasonCode, alert.runId || "", alert.startedAtMs || 0,
    alert.endedAtMs || 0, alert.turnId || "", alert.interactionId || ""]);
}

export function guardReceipt(alert) {
  return JSON.stringify([guardScope(alert), alert.id, alert.level, alert.guardGeneration || 0]);
}

export function stampGuardAlerts(previous, alerts, generation) {
  const prior = new Map(previous.map(a => [guardScope(a), a]));
  return alerts.map(alert => {
    const old = prior.get(guardScope(alert));
    const guardGeneration = alert.guardGeneration || old?.guardGeneration || generation;
    const stamped = { ...alert, guardGeneration };
    return { ...stamped, key: "guard:" + guardReceipt(stamped) };
  });
}

// Missing v1 fields are compatible only in the absence of contrary evidence.
export function sameTaskExecution(local, guard) {
  if (taskSlot(local) !== taskSlot(guard)) return false;
  const s = taskStartedAtOf(local), g = taskStartedAtOf(guard);
  const end = taskEndedAtOf(local), otherEnd = taskEndedAtOf(guard);
  if (s && g && s !== g || end && otherEnd && end !== otherEnd) return false;
  if (end && g && end < g || otherEnd && s && otherEnd < s) return false;
  if (taskRunIdOf(local) && taskRunIdOf(guard) && taskRunIdOf(local) !== taskRunIdOf(guard)) return false;
  if (local.turnId && guard.turnId && local.turnId !== guard.turnId) return false;
  if (taskRunIdOf(guard) && !taskRunIdOf(local) && !(s && s === g) && !(end && end === otherEnd)) return false;
  if (hasConflictingTerminalState(guard) && (end || local.terminalError || isDefinitelyTerminalError(local))) return false;
  if (local.active && (otherEnd || guard.terminal === true || isDefinitelyTerminalError(guard))) return false;
  return true;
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
    const startedAtMs = Number.isFinite(Number(alert.startedAtMs)) && Number(alert.startedAtMs) > 0 ? Number(alert.startedAtMs) : 0;
    const endedAtMs = Number.isFinite(Number(alert.endedAtMs)) && Number(alert.endedAtMs) > 0 ? Number(alert.endedAtMs) : 0;
    const updatedAtMs = Number.isFinite(Number(alert.updatedAtMs)) && Number(alert.updatedAtMs) > 0 ? Number(alert.updatedAtMs) : 0;
    const runId = trim(alert.runId, 120);
    const turnId = trim(alert.turnId, 120);
    const status = trim(alert.status, 40);
    const phase = trim(alert.phase, 40);
    const stateReason = trim(alert.stateReason ?? alert.state_reason, 80);
    const outcome = trim(alert.outcome, 40);
    const entry = {
      id, source: "guard", sessionId, sessionTitle: trim(alert.sessionTitle, 160) || sessionId,
      kind, level, reasonCode,
      badgeLabel: trim(alert.badgeLabel, 50) || (kind === "TOOL_LOOP" ? "反复报错" : kind === "CACHE_MISS_SPIKE" ? "缓存命中下降" : level === "suspected_stall" ? "疑似无进展" : "后台任务异常"),
      reason: trim(alert.summary ?? alert.reason, 500) || "防卡死提醒发现异常，请查看详情。",
      durationMs, sinceMs: Number(alert.sinceMs) || Math.max(0, at - durationMs), canAbortSession: false,
      taskId: trim(alert.taskId, 160), agentId: trim(alert.agentId, 160) || "main", at,
      lastProgressMs: Math.max(0, Number(alert.lastProgressMs) || 0), evidenceSource: trim(alert.evidenceSource, 80),
      interactionId: trim(alert.interactionId, 160),
      ...(startedAtMs ? { startedAtMs } : {}),
      ...(endedAtMs ? { endedAtMs } : {}),
      ...(updatedAtMs ? { updatedAtMs } : {}),
      ...(runId ? { runId } : {}),
      ...(turnId ? { turnId } : {}),
      ...(status ? { status } : {}),
      ...(phase ? { phase } : {}),
      ...(stateReason ? { stateReason } : {}),
      ...(alert.retrying === true ? { retrying: true } : {}),
      ...(outcome ? { outcome } : {}),
      ...(typeof alert.active === "boolean" ? { active: alert.active } : {}),
      ...(typeof alert.terminal === "boolean" ? { terminal: alert.terminal } : {}),
      ...(Number.isFinite(Number(alert.guardGeneration)) ? { guardGeneration: Number(alert.guardGeneration) } : {}),
    };
    const key = guardScope(entry);
    entry.key = "guard:" + guardReceipt(entry);
    const previous = grouped.get(key);
    if (!previous || (previous.level === entry.level ? at >= previous.at : entry.level === "confirmed_anomaly")) grouped.set(key, entry);
  }
  return [...grouped.values()].sort((a, b) => Number(b.level === "confirmed_anomaly") - Number(a.level === "confirmed_anomaly") || b.at - a.at).slice(0, 20);
}

export function mergeGuardAlerts(classified, guardAlerts, liveIds, archivedLocalIndex = null, bindings = new Map()) {
  const issues = [...classified.stalledOrError, ...classified.suspected];
  const byIssue = new Map(issues.map((item, index) => [guardAlertKey(item), index]));
  const present = new Set(guardAlerts.map(guardReceipt));
  for (const id of bindings.keys()) if (!present.has(id)) bindings.delete(id);

  for (const guard of guardAlerts) {
    if (!liveIds.has(guard.sessionId)) continue;
    if (guard.interactionId && classified.approvals.some(item => item.sessionId === guard.sessionId && item.interactionId === guard.interactionId)) continue;
    const key = guardAlertKey(guard);
    const receipt = guardReceipt(guard);
    const localIndex = byIssue.get(key);
    const local = issues[localIndex];
    const matches = item => item && isCompatibleReason(item, guard) && sameTaskExecution(item, guard);
    const archived = archivedLocalIndex?.get(key);
    let prior = bindings.get(receipt);
    // A clean snapshot can preserve a pairing. A newer, even completely
    // healthy, task in this slot disproves the old terminal attribution.
    const current = classified.sessionMetaById?.get(guard.sessionId)?.tasks?.find(task => taskSlot(task) === taskSlot(guard));
    const identified = Boolean(guard.runId || guard.startedAtMs || guard.endedAtMs);
    if (prior && !identified && current && (!sameTaskExecution(current, prior)
        || hasConflictingTerminalState(current)
        || (prior.endedAtMs && current.active && Math.max(current.updatedAtMs, current.lastProgressMs) > prior.endedAtMs))) {
      bindings.delete(receipt);
      prior = null;
    }
    if (matches(archived)) {
      bindings.set(receipt, archived);
      continue;
    }
    // Carry a positive pairing through a clean snapshot only while that exact
    // alert remains continuously present. Activity or an execution change wins.
    if (prior && (!local || (identified && !matches(local))) && matches(prior)) {
      if (prior.archived) continue;
      issues.push({ ...prior, guardReceipt: receipt });
      continue;
    }
    if (!local || local.guardDetails || !matches(local)) {
      issues.push({ ...guard, guardReceipt: receipt });
      continue;
    }
    const stronger = local.level === "confirmed_anomaly" ? local : guard;
    const merged = {
      ...local, ...stronger, key: local.key, guardDetails: true, guardId: guard.id,
      guardReceipt: receipt, guardGeneration: guard.guardGeneration,
      startedAtMs: local.startedAtMs || guard.startedAtMs || 0,
      endedAtMs: local.endedAtMs || guard.endedAtMs || 0,
      rawEndedAt: local.rawEndedAt || guard.endedAtMs || 0,
      runId: local.runId || guard.runId || "",
      turnId: local.turnId || guard.turnId || "",
    };
    if (isDefinitelyTerminalError(local)) {
      // Do not retain the session's full task lists in a legacy pairing.
      bindings.set(receipt, { ...merged, activeTasks: [], stalledTasks: [] });
    }
    issues[localIndex] = merged;
  }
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
    ...(alert.guardGeneration ? { guardGeneration: alert.guardGeneration } : {}),
    ...(alert.startedAtMs ? { startedAtMs: alert.startedAtMs } : {}),
    ...(alert.endedAtMs ? { endedAtMs: alert.endedAtMs } : {}),
    ...(alert.updatedAtMs ? { updatedAtMs: alert.updatedAtMs } : {}),
    ...(alert.runId ? { runId: alert.runId } : {}),
    ...(alert.turnId ? { turnId: alert.turnId } : {}),
    ...(alert.status ? { status: alert.status } : {}),
    ...(alert.phase ? { phase: alert.phase } : {}),
    ...(alert.stateReason ? { stateReason: alert.stateReason } : {}),
    ...(alert.retrying ? { retrying: true } : {}),
    ...(alert.outcome ? { outcome: alert.outcome } : {}),
    ...(typeof alert.active === "boolean" ? { active: alert.active } : {}),
    ...(typeof alert.terminal === "boolean" ? { terminal: alert.terminal } : {}),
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

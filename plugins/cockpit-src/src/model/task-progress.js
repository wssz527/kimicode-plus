import { firstNonEmptyString } from "./format.js";
import { evaluateTaskProgress, mergeTaskRecords } from "./stall-policy.js";
import { taskSlot, mergeTaskInstanceRecord, taskEndedAtOf, taskRunIdOf, taskStartedAtOf, taskUpdatedAtOf } from "./task-failure.js";

export const ACTIVE_TASK_STATES = new Set([
  "running", "pending", "queued", "started", "active", "in_progress", "streaming",
  "blocked", "paused", "awaiting_approval", "waiting_approval", "waiting_interaction",
  "approval_pending", "approval_required", "pending_approval", "needs_approval", "waiting_for_approval",
]);

export function mergeSessionTasks(sessionId, view, snapshot, hint, options) {
  const nowMs = options?.nowMs ?? Date.now();
  const records = new Map();
  const snapshotIds = Array.isArray(snapshot) && new Set(snapshot.map(taskSlot));
  for (const list of [view?.tasks, snapshot, hint?.tasks?.values()]) {
    if (!list) continue;
    for (const raw of list) {
      const id = taskSlot(raw);
      if (!id || (list === view?.tasks && snapshotIds && !snapshotIds.has(id))) continue;
      records.set(id, mergeTaskInstanceRecord(records.get(id), raw, mergeTaskRecords, nowMs, list === snapshot));
    }
  }
  return [...records.values()].flatMap(record => {
    if (record.detached === false) return [];
    const runId = taskRunIdOf(record);
    const rawStartedAtMs = taskStartedAtOf(record, nowMs);
    const rawEndedAtMs = taskEndedAtOf(record, nowMs, rawStartedAtMs);
    const obsKey = JSON.stringify([sessionId, record.agentId || "main", record.taskId, runId, rawStartedAtMs]);
    const evaluation = evaluateTaskProgress(record, {
      ...options,
      view,
      observation: options.taskObservations?.get(obsKey),
      coverage: record.observationCoverage || options.coverage,
    });
    if (options.taskObservations) {
      options.taskObservations.delete(obsKey);
      options.taskObservations.set(obsKey, evaluation.observation);
      if (options.taskObservations.size > 800) options.taskObservations.delete(options.taskObservations.keys().next().value);
    }
    const rawStatus = firstNonEmptyString(record.status, record.state);
    const rawOutcome = firstNonEmptyString(record.outcome);
    const rawPhase = firstNonEmptyString(record.phase);
    const updatedAtMs = taskUpdatedAtOf(record, nowMs, rawStartedAtMs);
    return [{
      ...evaluation,
      taskId: record.taskId,
      sessionId,
      agentId: record.agentId || "main",
      childAgentId: record.childAgentId,
      detached: record.detached,
      rawStatus,
      rawOutcome,
      rawPhase,
      invalidDuration: Boolean(rawStartedAtMs && !rawEndedAtMs && taskEndedAtOf(record, nowMs)),
      rawEndedAt: rawEndedAtMs > 0 ? rawEndedAtMs : 0,
      outcome: rawOutcome,
      phase: rawPhase,
      stateReason: firstNonEmptyString(record.stateReason, record.state_reason),
      turnId: firstNonEmptyString(record.turn_id, record.turnId),
      runId,
      retrying: Boolean(evaluation.observation?.retrying),
      startedAtMs: rawStartedAtMs,
      endedAtMs: rawEndedAtMs,
      updatedAtMs,
      command: record.command || "",
      description: firstNonEmptyString(record.description, record.title, record.command, record.resultSummary) || `任务 ${record.taskId.slice(0, 8)}`,
    }];
  });
}

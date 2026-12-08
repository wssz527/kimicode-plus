import { firstNonEmptyString } from "./format.js";
import { evaluateTaskProgress, mergeTaskRecords, taskIdentity } from "./stall-policy.js";

export const ACTIVE_TASK_STATES = new Set(["running", "pending", "queued", "started", "active", "in_progress", "streaming", "blocked", "awaiting_approval", "waiting_approval"]);

export function mergeSessionTasks(sessionId, view, snapshot, hint, options) {
  const records = new Map();
  const snapshotIds = Array.isArray(snapshot) && new Set(snapshot.map(taskIdentity));
  for (const list of [view?.tasks, snapshot, hint?.tasks?.values()]) {
    if (!list) continue;
    for (const raw of list) {
      const id = taskIdentity(raw);
      if (!id || (list === view?.tasks && snapshotIds && !snapshotIds.has(id))) continue;
      records.set(id, mergeTaskRecords(records.get(id), raw));
    }
  }
  return [...records.values()].flatMap(record => {
    if (record.detached === false) return [];
    const key = JSON.stringify([sessionId, record.taskId]);
    const evaluation = evaluateTaskProgress(record, {
      ...options,
      view,
      observation: options.taskObservations?.get(key),
      coverage: record.observationCoverage || options.coverage,
    });
    if (options.taskObservations) {
      options.taskObservations.delete(key);
      options.taskObservations.set(key, evaluation.observation);
      if (options.taskObservations.size > 800) options.taskObservations.delete(options.taskObservations.keys().next().value);
    }
    return [{
      ...evaluation,
      taskId: record.taskId,
      sessionId,
      agentId: record.agentId || "main",
      childAgentId: record.childAgentId,
      detached: record.detached,
      command: record.command || "",
      description: firstNonEmptyString(record.description, record.title, record.command, record.resultSummary) || `任务 ${record.taskId.slice(0, 8)}`,
    }];
  });
}

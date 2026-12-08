import { DEFAULT_SETTINGS } from "../services/settings.js";
import { parseTimestampMs, truncateText } from "./format.js";
import { evaluateTaskProgress, mergeTaskRecords, taskIdentity } from "./stall-policy.js";
import { storeTaskObservation } from "../state/observations.js";

export function extractTaskRecords(response, view = null) {
  const records = new Map();
  for (const list of [Array.isArray(response) ? response : response?.items, response?.tasks, view?.tasks]) {
    if (!Array.isArray(list)) continue;
    for (const task of list) {
      const id = taskIdentity(task);
      if (id) records.set(id, mergeTaskRecords(records.get(id), task));
    }
  }
  return [...records.values()];
}

export function extractRunningTasks(response, view = null) {
  return extractTaskRecords(response, view).filter(task => evaluateTaskProgress(task).active);
}

export function extractSessionLatestTurnMs(view) {
  if (!view || typeof view !== "object") return 0;
  let latest = parseTimestampMs(view.session?.updated_at || view.session?.updatedAt);

  const turns = Array.isArray(view.turns) ? view.turns.slice(-20) : [];
  for (const turn of turns) {
    if (!turn || typeof turn !== "object") continue;
    latest = Math.max(
      latest,
      parseTimestampMs(turn.ended_at || turn.endedAt),
      parseTimestampMs(turn.started_at || turn.startedAt),
    );
    const steps = Array.isArray(turn.steps) ? turn.steps.slice(-40) : [];
    for (const step of steps) {
      if (!step || typeof step !== "object") continue;
      latest = Math.max(
        latest,
        parseTimestampMs(step.ended_at || step.endedAt),
        parseTimestampMs(step.started_at || step.startedAt),
      );
    }
  }

  const messages = Array.isArray(view.messages) ? view.messages : [];
  for (let i = messages.length - 1; i >= Math.max(0, messages.length - 12); i -= 1) {
    const msg = messages[i];
    if (!msg || typeof msg !== "object") continue;
    latest = Math.max(latest, parseTimestampMs(msg.at || msg.created_at || msg.createdAt));
    const calls = Array.isArray(msg.toolCalls) ? msg.toolCalls : [];
    for (const tc of calls) {
      latest = Math.max(
        latest,
        parseTimestampMs(tc?.endedAt || tc?.ended_at),
        parseTimestampMs(tc?.startedAt || tc?.started_at),
      );
    }
  }

  return latest;
}

export function detectStalledTaskAlerts({
  sessionId, sessionTitle = "", tasks = [], view = null,
  stallMinutes = DEFAULT_SETTINGS.taskStallMinutes, subagentStallMinutes = DEFAULT_SETTINGS.subagentStallMinutes,
  nowMs = Date.now(), taskObservations = null, coverage = "complete",
}) {
  const alerts = [];
  const inspectedTasks = [];
  const countedApprovals = new Set();
  if (!sessionId || !Array.isArray(tasks)) return { alerts, inspectedTasks };
  for (const record of tasks) {
    const task = mergeTaskRecords(null, record);
    if (!task.taskId || task.detached === false) continue;
    const evaluation = evaluateTaskProgress(task, {
      nowMs, view, shellStallMinutes: stallMinutes, subagentStallMinutes, coverage: task.observationCoverage || coverage,
      observation: taskObservations?.get(JSON.stringify([sessionId, task.taskId])),
    });
    if (taskObservations) storeTaskObservation(taskObservations, sessionId, task, evaluation);
    const { observation, ...progress } = evaluation;
    const title = truncateText(task.title || task.description || task.command || task.kind || task.taskId, 120);
    const item = {
      ...progress, sessionId, sessionTitle: sessionTitle || view?.session?.title || sessionId,
      taskId: task.taskId, agentId: task.agentId || "main", title, command: truncateText(task.command, 140),
      phase: task.phase || "", stalled: progress.level !== "long_running",
    };
    inspectedTasks.push(item);
    if (!item.stalled || (item.interactionId && countedApprovals.has(item.interactionId))) continue;
    if (item.interactionId) countedApprovals.add(item.interactionId);
    const id = `task_stalled:${sessionId}:${task.taskId}`;
    alerts.push({
      ...item, id, kind: "TASK_STALLED", taskKind: progress.kind,
      severity: progress.level === "confirmed_anomaly" ? "high" : "warning",
      summary: `${title} · ${progress.reason}`, at: nowMs,
      sinceMs: progress.lastProgressMs || (progress.stalledMs ? nowMs - progress.stalledMs : nowMs),
      snoozeKey: `${sessionId}:${task.taskId}`, fingerprint: `${id}:${progress.level}:${progress.reasonCode}`,
    });
  }
  return { alerts, inspectedTasks };
}

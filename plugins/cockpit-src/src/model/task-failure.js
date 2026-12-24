import { firstNonEmptyString, parseTimestampMs } from "./format.js";

export const TERMINAL_ERROR_MAX_VISIBLE_MS = 20 * 60_000;
export const TASK_CLOCK_SKEW_MS = 60_000;

const TRUSTED_TERMINAL_STATUSES = new Set([
  "ended", "failed", "failure", "error", "errored", "crashed", "timeout", "timed_out",
]);
const TRUSTED_FAILURE_OUTCOMES = new Set([
  "failed", "failure", "error", "errored", "crashed", "timeout", "timed_out",
]);
export const BLOCKED_OR_WAITING_TASK_STATUSES = new Set([
  "blocked", "paused", "waiting", "waiting_interaction", "waiting_approval", "awaiting_approval",
  "approval_pending", "approval_required", "pending_approval", "needs_approval", "waiting_for_approval",
]);
const ACTIVE_TASK_STATUSES = new Set([
  "running", "pending", "queued", "started", "active", "in_progress", "streaming",
  "retrying", "backoff", "retry", ...BLOCKED_OR_WAITING_TASK_STATUSES,
]);
const SUCCEEDED_OUTCOMES = new Set(["completed", "complete", "done", "success", "succeeded"]);
const EMPTY_SENSITIVE_ALIASES = [
  "started_at", "startedAt", "created_at", "createdAt",
  "ended_at", "endedAt", "updated_at", "updatedAt",
  "run_id", "runId", "execution_id", "executionId", "attempt_id", "attemptId",
];

export function idToken(...values) {
  return firstNonEmptyString(...values.map(value => typeof value === "string" ? value : ""));
}

export function normToken(...values) {
  const raw = firstNonEmptyString(...values);
  return raw ? raw.toLowerCase().replace(/[\s-]+/g, "_") : "";
}

function stripEmptyAliases(raw) {
  if (!raw || typeof raw !== "object") return raw;
  const copy = { ...raw };
  for (const key of EMPTY_SENSITIVE_ALIASES) {
    if (key in copy && typeof copy[key] === "string" && !copy[key].trim()) {
      delete copy[key];
    }
  }
  return copy;
}

export function parseReliableTaskTime(raw, nowMs = Date.now(), { minMs = 0 } = {}) {
  const ms = parseTimestampMs(raw);
  if (!(ms > 0)) return 0;
  if (ms > nowMs + TASK_CLOCK_SKEW_MS) return 0;
  if (minMs > 0 && ms < minMs) return 0;
  return Math.round(ms);
}

export function taskRunIdOf(task) {
  return firstNonEmptyString(
    task?.run_id,
    task?.runId,
    task?.execution_id,
    task?.executionId,
    task?.attempt_id,
    task?.attemptId,
  );
}

function firstReliableTime(values, nowMs, minMs = 0) {
  for (const raw of values) {
    if (raw === undefined || raw === null || raw === "" || raw === 0) continue;
    const ms = parseReliableTaskTime(raw, nowMs, { minMs });
    if (ms > 0) return ms;
  }
  return 0;
}

export function taskStartedAtOf(task, nowMs = Date.now()) {
  return firstReliableTime(
    [task?.startedAtMs, task?.started_at, task?.startedAt, task?.created_at, task?.createdAt],
    nowMs,
  );
}

export function taskEndedAtOf(task, nowMs = Date.now(), startedAtMs = 0) {
  return firstReliableTime(
    [task?.rawEndedAt, task?.endedAtMs, task?.ended_at, task?.endedAt],
    nowMs,
    startedAtMs,
  );
}

export function taskUpdatedAtOf(task, nowMs = Date.now(), startedAtMs = 0) {
  return firstReliableTime(
    [task?.updatedAtMs, task?.updated_at, task?.updatedAt],
    nowMs,
    startedAtMs,
  );
}

export function taskTurnOf(item) {
  return firstNonEmptyString(item?.turn_id, item?.turnId);
}

export function differentTaskTurn(a, b) {
  return Boolean(taskTurnOf(a) && taskTurnOf(b) && taskTurnOf(a) !== taskTurnOf(b));
}

export function normalizeTaskInstance(item, nowMs = Date.now()) {
  const source = item && typeof item === "object" ? item : {};
  const runId = taskRunIdOf(source);
  const startedAtMs = taskStartedAtOf(source, nowMs);
  const endedAtMs = taskEndedAtOf(source, nowMs, startedAtMs);
  const taskId = idToken(source.taskId, source.task_id);
  const turnId = taskTurnOf(source);
  const turnMarker = taskId ? "" : turnId
    || (Number(source.turnStartedMs) > 0 ? `ts:${Number(source.turnStartedMs)}` : "")
    || (Number(source.sessionUpdatedAtMs) > 0 ? `su:${Number(source.sessionUpdatedAtMs)}` : "");
  const extra = !runId && !startedAtMs && !endedAtMs
    ? [source.kind || "", source.description || "", source.command || "", normToken(source.rawStatus, source.status)].join("|")
    : "";
  return {
    sessionId: idToken(source.sessionId, source.session_id),
    agentId: idToken(source.agentId, source.agent_id) || "main",
    taskId,
    reasonCode: idToken(source.reasonCode) || "error",
    level: idToken(source.level) || "confirmed_anomaly",
    runId,
    startedAtMs,
    endedAtMs,
    turnId,
    turnMarker,
    extra,
    guardGen: source.source === "guard" && !runId && !endedAtMs ? Number(source.guardGeneration) || 0 : 0,
  };
}

export function taskInstanceKey(item, nowMs = Date.now()) {
  const n = item && typeof item.guardGen === "number" && item.startedAtMs !== undefined && item.extra !== undefined
    ? item
    : normalizeTaskInstance(item, nowMs);
  return JSON.stringify([
    n.sessionId, n.agentId, n.taskId, n.reasonCode, n.level,
    n.runId, n.startedAtMs, n.endedAtMs, n.turnId, n.turnMarker, n.extra, n.guardGen,
  ]);
}

export function taskInstanceOfKey(key) {
  let parts = [];
  try { parts = typeof key === "string" ? JSON.parse(key) : []; } catch { parts = []; }
  const [sessionId = "", agentId = "main", taskId = "", reasonCode = "error", level = "confirmed_anomaly",
    runId = "", startedAtMs = 0, endedAtMs = 0, turnId = "", turnMarker = "", extra = "", guardGen = 0] = Array.isArray(parts) ? parts : [];
  return { sessionId, agentId, taskId, reasonCode, level, runId, startedAtMs, endedAtMs, turnId, turnMarker, extra, guardGen };
}

// Membership is scoped to the owning agent, not the agent executing a child task.
export function taskSlot(task) {
  const id = idToken(task?.task_id, task?.taskId, task?.id);
  if (!id) return "";
  return JSON.stringify([normalizeTaskInstance({ ...task, taskId: id }).agentId, id]);
}

export function classifyTaskInstanceRelation(previous, next, nowMs = Date.now(), authoritative = false) {
  if (!previous) return "replace";
  const prevStart = taskStartedAtOf(previous, nowMs);
  const nextStart = taskStartedAtOf(next, nowMs);
  const prevEnd = taskEndedAtOf(previous, nowMs);
  const nextEnd = taskEndedAtOf(next, nowMs);
  const prevRun = taskRunIdOf(previous);
  const nextRun = taskRunIdOf(next);
  const differentRun = prevRun && nextRun && prevRun !== nextRun;
  const prevStatus = normToken(previous.rawStatus, previous.status, previous.state);
  const nextStatus = normToken(next?.rawStatus, next?.status, next?.state);
  const startsRunning = ACTIVE_TASK_STATUSES.has(nextStatus) && !nextEnd;
  const wasTerminal = prevEnd || TRUSTED_TERMINAL_STATUSES.has(prevStatus);

  if (nextEnd && prevStart && nextEnd < prevStart && (!nextStart || nextStart <= prevStart)) return "stale";
  if (nextStart && prevStart && nextStart > prevStart) return "new_instance";
  if (!prevStart && prevEnd && nextStart > prevEnd) return "new_instance";
  if (differentRun) {
    const smallRollback = nextStart && prevStart && prevStart - nextStart <= TASK_CLOCK_SKEW_MS;
    if (nextStart && prevStart && nextStart < prevStart && !(smallRollback && (authoritative || startsRunning))) return "stale";
    if (!authoritative && !startsRunning && !wasTerminal) return "stale";
    if (!authoritative && prevEnd && nextEnd && nextEnd <= prevEnd) return "stale";
    return "new_instance";
  }
  if (prevStart && nextStart && nextStart < prevStart) return "stale";
  if (prevEnd && nextEnd && nextEnd < prevEnd) return "stale";
  if (differentTaskTurn(previous, next)) return "new_instance";
  if (wasTerminal && startsRunning) {
    const update = taskUpdatedAtOf(next, nowMs);
    if (prevEnd && update && update < prevEnd) return "stale";
    if (prevEnd && (nextStart >= prevEnd || update > prevEnd)) return "new_instance";
    if (!prevStart && !nextStart && !prevEnd && !prevRun) return "new_instance";
  }
  return "merge";
}

export function mergeTaskInstanceRecord(previous, next, mergeFn, nowMs = Date.now(), authoritative = false) {
  const cleanNext = stripEmptyAliases(next);
  const relation = classifyTaskInstanceRelation(previous, cleanNext, nowMs, authoritative);
  if (relation === "stale") return previous;
  return mergeFn(relation === "merge" ? previous : {}, cleanNext);
}

export function taskHasBlockingState(task) {
  return [task.rawStatus, task.status, task.rawPhase, task.phase, task.rawOutcome, task.outcome, task.stateReason, task.state_reason]
    .some(value => BLOCKED_OR_WAITING_TASK_STATUSES.has(normToken(value)));
}

export function hasConflictingTerminalState(item) {
  const signals = [item.rawStatus ?? item.status, item.state, item.rawPhase ?? item.phase,
    item.rawOutcome ?? item.outcome, item.stateReason, item.state_reason].map(value => normToken(value));
  return item.retrying === true
    || (item.source === "guard" && (item.active === true || item.terminal === false))
    || signals.some(value => ACTIVE_TASK_STATUSES.has(value) || SUCCEEDED_OUTCOMES.has(value)
      || /(?:^|_)(?:retry|retrying|backoff)(?:_|$)/.test(value));
}

export function isDefinitelyTerminalError(item, nowMs = Date.now()) {
  if (!item || typeof item !== "object") return false;
  if (item.source === "relay") return false;
  if (item.level !== "confirmed_anomaly") return false;
  const reasonCode = normToken(item.reasonCode);
  if (reasonCode !== "error") return false;
  if (!item.taskId) return false;
  if (item.detached === false) return false;
  if (item.interactionId) return false;

  const status = normToken(item.rawStatus !== undefined ? item.rawStatus : item.status, item.state);
  const outcome = normToken(item.rawOutcome ?? item.outcome);
  if (hasConflictingTerminalState(item) || item.invalidDuration) return false;

  const startedAtMs = taskStartedAtOf(item, nowMs);
  const endedAtMs = taskEndedAtOf(item, nowMs, startedAtMs);
  if (startedAtMs && !endedAtMs && taskEndedAtOf(item, nowMs)) return false;
  return endedAtMs > 0 || TRUSTED_TERMINAL_STATUSES.has(status) || TRUSTED_FAILURE_OUTCOMES.has(outcome);
}

export function observeTaskRestart(task, hiddenStore, nowMs = Date.now()) {
  if (!task?.active || task.level === "confirmed_anomaly" || !ACTIVE_TASK_STATUSES.has(normToken(task.rawStatus, task.status))) return;
  hiddenStore?.resetAnonymous?.(task, nowMs);
}

/**
 * Evaluates terminal error visibility from one unified hidden store and a
 * simple 20-minute TTL. Explicitly running/blocked/conflicting/non-terminal
 * items are never auto-expired by isDefinitelyTerminalError above.
 */
export function evaluateTerminalErrorVisibility(item, { hiddenStore = null, nowMs = Date.now() } = {}) {
  if (!isDefinitelyTerminalError(item, nowMs)) {
    return {
      eligible: false,
      visible: true,
      archived: false,
      failureAtMs: 0,
      expiresAtMs: 0,
      nextCheckAtMs: 0,
      timeSource: "",
      instanceKey: "",
    };
  }

  const startedAtMs = taskStartedAtOf(item, nowMs);
  const endedAtMs = taskEndedAtOf(item, nowMs, startedAtMs);
  const instanceKey = taskInstanceKey(item, nowMs);
  const failureAtMs = endedAtMs > 0 ? endedAtMs : (hiddenStore ? hiddenStore.firstSeenAt(item, nowMs) : nowMs);
  const timeSource = endedAtMs > 0 ? "endedAt" : "firstSeen";
  const expiresAtMs = failureAtMs + TERMINAL_ERROR_MAX_VISIBLE_MS;

  const manuallyHidden = Boolean(hiddenStore?.isIgnored?.(item, nowMs));
  const expired = nowMs >= expiresAtMs;
  if (expired) hiddenStore?.markAutoHidden?.(item, nowMs);
  const visible = !(manuallyHidden || expired);

  return {
    eligible: true,
    visible,
    archived: !visible,
    failureAtMs,
    expiresAtMs,
    nextCheckAtMs: visible ? expiresAtMs : 0,
    timeSource,
    instanceKey,
  };
}

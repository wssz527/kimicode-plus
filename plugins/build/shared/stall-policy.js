export const DEFAULT_SHELL_STALL_MINUTES = 15;
export const DEFAULT_SUBAGENT_STALL_MINUTES = 25;
export const MINUTE_MS = 60_000;
const CLOCK_SKEW_TOLERANCE_MS = 60_000;
const STRONG_PROGRESS_SOURCES = new Set(["任务心跳", "任务输出", "任务活动事件", "子代理活动"]);
const BENIGN_ERROR_CODES = new Set(["", "0", "ok", "none", "null", "false", "success", "succeeded"]);

function normalizeStatusErrorCode(value) {
  if (value === null || value === undefined || value === "") return "";
  const num = Number(value);
  return Number.isFinite(num) && num >= 400 ? String(Math.trunc(num)) : "";
}

function normalizeErrorCode(value) {
  const raw = String(value ?? "").trim();
  if (!raw || BENIGN_ERROR_CODES.has(raw.toLowerCase())) return "";
  return raw;
}

function hasSubstantiveErrorObject(error) {
  if (!error || typeof error !== "object") return false;
  const entries = Object.entries(error);
  if (!entries.length) return false;
  for (const [key, val] of entries) {
    if (val === null || val === undefined || val === "" || val === false) continue;
    const lower = key.toLowerCase();
    if (lower === "status_code" || lower === "statuscode") {
      if (normalizeStatusErrorCode(val)) return true;
      continue;
    }
    if (lower === "code" || lower === "error_code" || lower === "errorcode") {
      if (normalizeErrorCode(val)) return true;
      continue;
    }
    if (typeof val === "object") {
      if (hasSubstantiveErrorObject(val)) return true;
      continue;
    }
    if (typeof val === "string" && !val.trim()) continue;
    return true;
  }
  return false;
}

const failureStates = new Set(["failed", "failure", "error", "errored", "crashed", "timeout", "timed_out"]);
const finishedStates = new Set(["completed", "complete", "done", "success", "succeeded", "stopped", "cancelled", "canceled", "ended", "aborted", "exited", "interrupted"]);
const approvalStates = new Set(["waiting_approval", "awaiting_approval", "approval_pending", "approval_required", "pending_approval", "needs_approval", "waiting_interaction", "waiting_for_approval"]);

export function taskTimestamp(value) {
  const number = typeof value === "number" || /^\d+(?:\.\d+)?$/.test(String(value ?? "").trim()) ? Number(value) : NaN;
  if (Number.isFinite(number)) return number > 0 ? (number < 1e12 ? number * 1000 : number) : 0;
  const parsed = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function text(...values) {
  return values.find(value => typeof value === "string" && value.trim())?.trim() || "";
}

function token(...values) {
  return text(...values).toLowerCase().replace(/[\s-]+/g, "_");
}

function nonnegativeInteger(value) {
  if (value == null || value === "") return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

export function classifyTaskKind(task) {
  const kind = token(task?.kind, task?.type);
  if (kind === "agent" || kind === "subagent" || text(task?.child_agent_id, task?.childAgentId)) return "subagent";
  if (["shell", "command", "terminal", "bash", "process"].includes(kind) || text(task?.command)) return "shell";
  return "unknown";
}

export function taskIdentity(task) {
  return text(task?.task_id, task?.taskId, task?.id);
}

export function mergeTaskRecords(previous, next) {
  const merged = { ...previous, ...next };
  for (const [canonical, aliases] of Object.entries({
    taskId: ["task_id", "taskId", "id"],
    sessionId: ["session_id", "sessionId"],
    agentId: ["agent_id", "agentId"],
    childAgentId: ["child_agent_id", "childAgentId"],
    startedAt: ["started_at", "startedAt", "created_at", "createdAt"],
    endedAt: ["ended_at", "endedAt"],
    lastActivityAt: ["last_activity_at", "lastActivityAt"],
    lastOutputAt: ["last_output_at", "lastOutputAt"],
    updatedAt: ["updated_at", "updatedAt"],
    stepCount: ["step_count", "stepCount"],
    stateReason: ["state_reason", "stateReason"],
    resultSummary: ["result_summary", "resultSummary"],
    interactionId: ["interaction_id", "interactionId", "approval_id", "approvalId"],
    status: ["status", "state"],
  })) {
    const value = aliases.map(key => next?.[key]).find(value => value !== undefined)
      ?? aliases.map(key => previous?.[key]).find(value => value !== undefined);
    for (const alias of aliases) delete merged[alias];
    if (value !== undefined) merged[canonical] = value;
  }
  return merged;
}

const reasonLabels = {
  error: "任务报错", quota_exhausted: "可用额度已用完", rate_limited: "持续限流，任务无法继续",
  tool_loop: "同一工具反复失败", approval: "任务正在等待你的确认",
  silent: "可靠的任务进展记录持续静默", retrying: "持续限流重试，暂时没有新进展",
};

export function evaluateTaskProgress(task, options = {}) {
  const { view, observation, nowMs = Date.now(), shellStallMinutes = DEFAULT_SHELL_STALL_MINUTES,
    subagentStallMinutes = DEFAULT_SUBAGENT_STALL_MINUTES, coverage = "complete" } = options;
  const kind = classifyTaskKind(task);
  const thresholdMinutes = Math.max(1, kind === "subagent" ? subagentStallMinutes : shellStallMinutes);
  const thresholdMs = thresholdMinutes * MINUTE_MS;
  const startedAtMs = taskTimestamp(task?.started_at ?? task?.startedAt ?? task?.created_at ?? task?.createdAt) || task?.startedAtMs || 0;
  const endedAtMs = taskTimestamp(task?.ended_at ?? task?.endedAt) || task?.endedAtMs || 0;
  const status = token(task?.status, task?.state);
  const phase = token(task?.phase);
  const reason = token(task?.state_reason, task?.stateReason);
  const outcome = token(task?.outcome);
  const taskId = taskIdentity(task);
  const reportedInteraction = text(task?.interaction_id, task?.interactionId, task?.approval_id, task?.approvalId, task?.pending_interaction, task?.pendingInteraction);
  const approval = [status, phase, reason].some(value => approvalStates.has(value)) && Array.isArray(view?.approvals)
    ? view.approvals.find(item => {
      if (!item?.id) return false;
      const owningTask = text(item.task_id, item.taskId);
      return reportedInteraction ? item.id === reportedInteraction && (!owningTask || owningTask === taskId) : owningTask && owningTask === taskId;
    }) : null;
  const error = task?.error;
  const errorCode = normalizeErrorCode(task?.error_code ?? task?.errorCode ?? error?.code ?? error?.error_code ?? error?.errorCode)
    || normalizeStatusErrorCode(task?.status_code ?? task?.statusCode ?? error?.status_code ?? error?.statusCode);
  const errorText = text(error?.message, typeof error === "string" ? error : "", errorCode);
  const hasError = Boolean(errorText || error === true || hasSubstantiveErrorObject(error) || errorCode);
  const signals = [status, phase, reason, outcome, token(errorCode), token(errorText)];
  const retrying = signals.some(value => /(?:^|_)(?:backoff|retrying|retry)(?:_|$)/.test(value));
  const rateLimited = signals.some(value => /(?:^|_)(?:429|rate_limit(?:ed)?|too_many_requests)(?:_|$)/.test(value));
  const failed = signals.some(value => failureStates.has(value));
  const terminal = Boolean(endedAtMs || failed || finishedStates.has(status) || finishedStates.has(outcome));
  const succeeded = !failed && (finishedStates.has(outcome) && outcome !== "ended" || finishedStates.has(status) && status !== "ended");
  const elapsedMs = startedAtMs ? Math.max(0, (endedAtMs || nowMs) - startedAtMs) : 0;
  const active = task?.detached !== false && !terminal;

  const updatedAtMs = taskTimestamp(task?.updated_at ?? task?.updatedAt);
  const timestamps = [
    [taskTimestamp(task?.last_activity_at ?? task?.lastActivityAt), "任务心跳"],
    [taskTimestamp(task?.last_output_at ?? task?.lastOutputAt), "任务输出"],
    [updatedAtMs > 0 && (!startedAtMs || updatedAtMs > startedAtMs) ? updatedAtMs : 0, "任务更新时间"],
  ];
  const child = text(task?.child_agent_id, task?.childAgentId);
  const taskTurnId = text(task?.turn_id, task?.turnId);
  const turns = Array.isArray(view?.turns) ? view.turns.slice(-20) : [];
  const belongsToTask = event => Boolean((taskId && text(event?.task_id, event?.taskId) === taskId)
    || (child && text(event?.agent_id, event?.agentId, event?.child_agent_id, event?.childAgentId) === child)
    || (taskTurnId && text(event?.turn_id, event?.turnId, event?.id) === taskTurnId));
  let stepCount = nonnegativeInteger(task?.step_count ?? task?.stepCount);
  let childSteps = null;
  for (const turn of turns) {
    const linked = belongsToTask(turn);
    if (linked) timestamps.push([taskTimestamp(turn.ended_at ?? turn.endedAt ?? turn.updated_at ?? turn.updatedAt ?? turn.started_at ?? turn.startedAt), "任务所属回合"]);
    if (!Array.isArray(turn?.steps)) continue;
    for (const step of turn.steps.slice(-40)) {
      if (!linked && !belongsToTask(step)) continue;
      childSteps = (childSteps ?? 0) + 1;
      timestamps.push([taskTimestamp(step.ended_at ?? step.endedAt ?? step.updated_at ?? step.updatedAt ?? step.started_at ?? step.startedAt), "任务所属回合步骤"]);
    }
  }
  stepCount ??= childSteps;
  if (task?.progressAtMs) timestamps.push([task.progressAtMs, task.progressSource || "任务活动事件"]);
  const [directMs = 0, directSource = ""] = timestamps
    .filter(([at]) => at > 0 && at >= startedAtMs && at <= nowMs + CLOCK_SKEW_TOLERANCE_MS)
    .map(([at, source]) => [Math.min(at, nowMs), source])
    .sort(([a], [b]) => b - a)[0] || [];
  const sameRun = observation && (!startedAtMs || !observation.startedAtMs || startedAtMs === observation.startedAtMs);
  const previous = sameRun ? observation : null;
  const effectiveCount = stepCount ?? previous?.stepCount ?? null;
  const countChanged = stepCount !== null && previous?.stepCount != null && stepCount !== previous.stepCount;
  const firstCounterMs = stepCount !== null && !previous?.lastProgressMs ? nowMs : 0;
  const counterMs = countChanged ? nowMs : (previous?.counterMs || (!directMs ? firstCounterMs : 0));
  const lastProgressMs = Math.max(directMs, counterMs, previous?.lastProgressMs || 0);
  const evidenceSource = counterMs && counterMs === lastProgressMs ? "任务步骤计数"
    : directMs && directMs === lastProgressMs ? directSource : previous?.evidenceSource || "";
  const observable = lastProgressMs > 0;
  const stalledMs = observable ? Math.max(0, nowMs - lastProgressMs) : 0;
  const consecutive = observable && Boolean(directMs || stepCount !== null);
  const observedFromMs = previous?.observedFromMs || nowMs;
  const retrySinceMs = taskTimestamp(task?.retry_started_at ?? task?.retryStartedAt ?? task?.rate_limited_since ?? task?.rateLimitedSince)
    || (previous?.retrying ? previous.retrySinceMs : nowMs);
  const retrySilenceMs = Math.max(0, nowMs - Math.max(retrySinceMs, lastProgressMs));
  const strongProgress = STRONG_PROGRESS_SOURCES.has(evidenceSource);
  let level = "long_running";
  let reasonCode = "";
  if (task?.detached !== false && !succeeded) {
    if (approval) reasonCode = "approval";
    else if (signals.some(value => /(?:^|_)quota_exhausted(?:_|$)/.test(value))) reasonCode = "quota_exhausted";
    else if (task?.toolLoop === true || signals.some(value => ["tool_loop", "tool_loop_detected", "repeated_tool_failure"].includes(value))) reasonCode = "tool_loop";
    else if (signals.some(value => ["rate_limit_exhausted", "rate_limit_blocked", "persistent_429"].includes(value))
      || (rateLimited && (failed || status === "blocked" || (hasError && !retrying) || (errorCode === "429" && !retrying) || task?.rateLimitBlocked === true || task?.rate_limit_blocked === true || retrySilenceMs >= thresholdMs * 2))) reasonCode = "rate_limited";
    else if (failed || (hasError && !retrying && !rateLimited)) reasonCode = "error";
    if (reasonCode) level = "confirmed_anomaly";
    else if (active && coverage === "complete" && consecutive && stalledMs >= thresholdMs * 2
      && (strongProgress || nowMs - observedFromMs >= thresholdMs)) {
      level = "confirmed_anomaly";
      reasonCode = "silent";
    } else if (active && ((coverage === "complete" && consecutive && stalledMs >= thresholdMs) || (rateLimited && retrySilenceMs >= thresholdMs))) {
      level = "suspected_stall";
      reasonCode = rateLimited && retrySilenceMs >= thresholdMs ? "retrying" : "silent";
    }
  }
  const label = level === "confirmed_anomaly" ? reasonLabels[reasonCode]
    : level === "suspected_stall" ? "疑似无进展"
      : rateLimited ? "限流重试中" : elapsedMs >= thresholdMs ? (observable ? "长耗时运行中" : "运行较久（无法探测输出活跃度）") : "运行中";
  let nextCheckMs = 0;
  if (active && level !== "confirmed_anomaly") {
    const candidates = [];
    if (rateLimited) {
      candidates.push((level === "suspected_stall" ? thresholdMs * 2 : thresholdMs) - retrySilenceMs);
    }
    if (coverage === "complete" && consecutive) {
      if (level === "suspected_stall") {
        const silentRemaining = thresholdMs * 2 - stalledMs;
        const observationRemaining = strongProgress ? 0 : thresholdMs - (nowMs - observedFromMs);
        candidates.push(Math.max(silentRemaining, observationRemaining));
      } else {
        candidates.push(thresholdMs - stalledMs);
      }
    }
    if (candidates.length > 0) nextCheckMs = Math.max(1000, Math.min(...candidates));
  }
  return {
    kind, level, reasonCode, label, active, terminal, status: status || "unknown", startedAtMs, endedAtMs, elapsedMs,
    interactionId: approval?.id || "", lastProgressMs, stalledMs: reasonCode === "retrying" || reasonCode === "rate_limited" ? Math.max(stalledMs, retrySilenceMs) : stalledMs,
    evidenceSource: evidenceSource || (reasonCode ? "任务状态" : ""), coverage,
    confidence: observable ? "observable" : "unobservable", thresholdMinutes, thresholdMs,
    reason: errorText && reasonCode === "error" ? errorText : reasonLabels[reasonCode] || label,
    nextCheckMs,
    observation: { startedAtMs, stepCount: effectiveCount, counterMs, lastProgressMs, evidenceSource, observedFromMs, retrying: Boolean(rateLimited), retrySinceMs },
  };
}

export function taskActivityObservation(event, tasks) {
  const payload = event?.payload || {};
  const explicitTask = text(payload.task_id, payload.taskId, event?.task_id, event?.taskId);
  const child = text(payload.subagentId, payload.child_agent_id, payload.childAgentId, event?.agent_id, event?.agentId);
  if (!explicitTask && (!child || child === "main")) return null;
  const matching = tasks.filter(task => explicitTask ? taskIdentity(task) === explicitTask : text(task.childAgentId, task.child_agent_id) === child);
  if (matching.length !== 1) return null;
  const task = matching[0];
  const type = event.type;
  if (!["subagent.started", "subagent.completed", "subagent.failed", "turn.updated", "turn.step.completed", "tool.result", "task.output"].includes(type)) return null;
  const progressAtMs = taskTimestamp(payload.at ?? event.at) || 0;
  const patch = { taskId: taskIdentity(task), progressSource: explicitTask ? "任务活动事件" : "子代理活动" };
  if (progressAtMs) patch.progressAtMs = progressAtMs;
  if (type === "subagent.failed") {
    patch.status = "failed";
    patch.errorCode = payload.errorCode ?? payload.error_code;
  } else if (type === "subagent.completed") patch.status = "completed";
  else if (type === "subagent.started") patch.status = "running";
  if (payload.stepIndex != null) patch.stepCount = payload.stepIndex;
  return patch;
}

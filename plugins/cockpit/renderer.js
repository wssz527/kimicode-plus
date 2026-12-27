/* 由 plugins/cockpit-src/build/bundle.mjs 生成 */

// plugins/build/shared/settings-events.js
function watchPluginSettings(pluginId, onSaved) {
  const observers = /* @__PURE__ */ new Set();
  const active = /* @__PURE__ */ new WeakSet();
  const channel = typeof window !== "undefined" && typeof window.BroadcastChannel === "function" ? new window.BroadcastChannel(`ekdp-settings:${pluginId}`) : null;
  const receive = (event) => {
    if (!event?.detail?.pluginId || event.detail.pluginId === pluginId) onSaved();
  };
  const watchSave = (event) => {
    if (typeof MutationObserver !== "function") return;
    const path = event.composedPath?.() || [];
    const container = path.find((node) => node?.dataset?.ekdpPlugin === pluginId);
    const form = path.find((node) => node?.hasAttribute?.("data-ekdp-schema-form"));
    if (!container || !form || active.has(form)) return;
    if (event.type === "click" && !path.some((node) => node?.matches?.('button[type="submit"]'))) return;
    const status = form.querySelector(".ekdp-kit-schema-status");
    if (!status) return;
    active.add(form);
    const stop = () => {
      clearTimeout(timeout);
      observer.disconnect();
      active.delete(form);
      observers.delete(stop);
    };
    const observer = new MutationObserver(() => {
      if (status.classList.contains("is-error")) stop();
      if (!status.classList.contains("is-success")) return;
      stop();
      onSaved();
      channel?.postMessage("saved");
    });
    const timeout = setTimeout(stop, 15e3);
    observers.add(stop);
    observer.observe(status, { attributes: true, subtree: true, childList: true, characterData: true });
  };
  channel?.addEventListener("message", onSaved);
  for (const name of ["storage", "ekd:plugin-settings-changed"]) globalThis.addEventListener?.(name, receive);
  for (const name of ["click", "submit"]) globalThis.addEventListener?.(name, watchSave, true);
  return () => {
    for (const stop of observers) stop();
    channel?.close();
    for (const name of ["storage", "ekd:plugin-settings-changed"]) globalThis.removeEventListener?.(name, receive);
    for (const name of ["click", "submit"]) globalThis.removeEventListener?.(name, watchSave, true);
  };
}

// plugins/build/shared/stall-policy.js
var DEFAULT_SHELL_STALL_MINUTES = 15;
var DEFAULT_SUBAGENT_STALL_MINUTES = 25;
var MINUTE_MS = 6e4;
var CLOCK_SKEW_TOLERANCE_MS = 6e4;
var STRONG_PROGRESS_SOURCES = /* @__PURE__ */ new Set(["任务心跳", "任务输出", "任务活动事件", "子代理活动"]);
var BENIGN_ERROR_CODES = /* @__PURE__ */ new Set(["", "0", "ok", "none", "null", "false", "success", "succeeded"]);
function normalizeStatusErrorCode(value) {
  if (value === null || value === void 0 || value === "") return "";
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
  for (const [key2, val] of entries) {
    if (val === null || val === void 0 || val === "" || val === false) continue;
    const lower = key2.toLowerCase();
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
var failureStates = /* @__PURE__ */ new Set(["failed", "failure", "error", "errored", "crashed", "timeout", "timed_out"]);
var finishedStates = /* @__PURE__ */ new Set(["completed", "complete", "done", "success", "succeeded", "stopped", "cancelled", "canceled", "ended", "aborted", "exited", "interrupted"]);
var approvalStates = /* @__PURE__ */ new Set(["waiting_approval", "awaiting_approval", "approval_pending", "approval_required", "pending_approval", "needs_approval", "waiting_interaction", "waiting_for_approval"]);
function taskTimestamp(value) {
  const number = typeof value === "number" || /^\d+(?:\.\d+)?$/.test(String(value ?? "").trim()) ? Number(value) : NaN;
  if (Number.isFinite(number)) return number > 0 ? number < 1e12 ? number * 1e3 : number : 0;
  const parsed = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}
function text(...values) {
  return values.find((value) => typeof value === "string" && value.trim())?.trim() || "";
}
function token(...values) {
  return text(...values).toLowerCase().replace(/[\s-]+/g, "_");
}
function nonnegativeInteger(value) {
  if (value == null || value === "") return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}
function classifyTaskKind(task) {
  const kind = token(task?.kind, task?.type);
  if (kind === "agent" || kind === "subagent" || text(task?.child_agent_id, task?.childAgentId)) return "subagent";
  if (["shell", "command", "terminal", "bash", "process"].includes(kind) || text(task?.command)) return "shell";
  return "unknown";
}
function taskIdentity(task) {
  return text(task?.task_id, task?.taskId, task?.id);
}
function mergeTaskRecords(previous, next) {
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
    status: ["status", "state"]
  })) {
    const value = aliases.map((key2) => next?.[key2]).find((value2) => value2 !== void 0) ?? aliases.map((key2) => previous?.[key2]).find((value2) => value2 !== void 0);
    for (const alias of aliases) delete merged[alias];
    if (value !== void 0) merged[canonical] = value;
  }
  return merged;
}
var reasonLabels = {
  error: "任务报错",
  quota_exhausted: "可用额度已用完",
  rate_limited: "持续限流，任务无法继续",
  tool_loop: "同一工具反复失败",
  approval: "任务正在等待你的确认",
  silent: "可靠的任务进展记录持续静默",
  retrying: "持续限流重试，暂时没有新进展"
};
function evaluateTaskProgress(task, options = {}) {
  const {
    view,
    observation,
    nowMs = Date.now(),
    shellStallMinutes = DEFAULT_SHELL_STALL_MINUTES,
    subagentStallMinutes = DEFAULT_SUBAGENT_STALL_MINUTES,
    coverage = "complete"
  } = options;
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
  const approval = [status, phase, reason].some((value) => approvalStates.has(value)) && Array.isArray(view?.approvals) ? view.approvals.find((item) => {
    if (!item?.id) return false;
    const owningTask = text(item.task_id, item.taskId);
    return reportedInteraction ? item.id === reportedInteraction && (!owningTask || owningTask === taskId) : owningTask && owningTask === taskId;
  }) : null;
  const error = task?.error;
  const errorCode = normalizeErrorCode(task?.error_code ?? task?.errorCode ?? error?.code ?? error?.error_code ?? error?.errorCode) || normalizeStatusErrorCode(task?.status_code ?? task?.statusCode ?? error?.status_code ?? error?.statusCode);
  const errorText2 = text(error?.message, typeof error === "string" ? error : "", errorCode);
  const hasError = Boolean(errorText2 || error === true || hasSubstantiveErrorObject(error) || errorCode);
  const signals = [status, phase, reason, outcome, token(errorCode), token(errorText2)];
  const retrying = signals.some((value) => /(?:^|_)(?:backoff|retrying|retry)(?:_|$)/.test(value));
  const rateLimited = signals.some((value) => /(?:^|_)(?:429|rate_limit(?:ed)?|too_many_requests)(?:_|$)/.test(value));
  const failed = signals.some((value) => failureStates.has(value));
  const terminal = Boolean(endedAtMs || failed || finishedStates.has(status) || finishedStates.has(outcome));
  const succeeded = !failed && (finishedStates.has(outcome) && outcome !== "ended" || finishedStates.has(status) && status !== "ended");
  const elapsedMs = startedAtMs ? Math.max(0, (endedAtMs || nowMs) - startedAtMs) : 0;
  const active = task?.detached !== false && !terminal;
  const updatedAtMs = taskTimestamp(task?.updated_at ?? task?.updatedAt);
  const timestamps = [
    [taskTimestamp(task?.last_activity_at ?? task?.lastActivityAt), "任务心跳"],
    [taskTimestamp(task?.last_output_at ?? task?.lastOutputAt), "任务输出"],
    [updatedAtMs > 0 && (!startedAtMs || updatedAtMs > startedAtMs) ? updatedAtMs : 0, "任务更新时间"]
  ];
  const child = text(task?.child_agent_id, task?.childAgentId);
  const taskTurnId = text(task?.turn_id, task?.turnId);
  const turns = Array.isArray(view?.turns) ? view.turns.slice(-20) : [];
  const belongsToTask = (event) => Boolean(taskId && text(event?.task_id, event?.taskId) === taskId || child && text(event?.agent_id, event?.agentId, event?.child_agent_id, event?.childAgentId) === child || taskTurnId && text(event?.turn_id, event?.turnId, event?.id) === taskTurnId);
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
  const [directMs = 0, directSource = ""] = timestamps.filter(([at]) => at > 0 && at >= startedAtMs && at <= nowMs + CLOCK_SKEW_TOLERANCE_MS).map(([at, source]) => [Math.min(at, nowMs), source]).sort(([a], [b]) => b - a)[0] || [];
  const sameRun = observation && (!startedAtMs || !observation.startedAtMs || startedAtMs === observation.startedAtMs);
  const previous = sameRun ? observation : null;
  const effectiveCount = stepCount ?? previous?.stepCount ?? null;
  const countChanged = stepCount !== null && previous?.stepCount != null && stepCount !== previous.stepCount;
  const firstCounterMs = stepCount !== null && !previous?.lastProgressMs ? nowMs : 0;
  const counterMs = countChanged ? nowMs : previous?.counterMs || (!directMs ? firstCounterMs : 0);
  const lastProgressMs = Math.max(directMs, counterMs, previous?.lastProgressMs || 0);
  const evidenceSource = counterMs && counterMs === lastProgressMs ? "任务步骤计数" : directMs && directMs === lastProgressMs ? directSource : previous?.evidenceSource || "";
  const observable = lastProgressMs > 0;
  const stalledMs = observable ? Math.max(0, nowMs - lastProgressMs) : 0;
  const consecutive = observable && Boolean(directMs || stepCount !== null);
  const observedFromMs = previous?.observedFromMs || nowMs;
  const retrySinceMs = taskTimestamp(task?.retry_started_at ?? task?.retryStartedAt ?? task?.rate_limited_since ?? task?.rateLimitedSince) || (previous?.retrying ? previous.retrySinceMs : nowMs);
  const retrySilenceMs = Math.max(0, nowMs - Math.max(retrySinceMs, lastProgressMs));
  const strongProgress = STRONG_PROGRESS_SOURCES.has(evidenceSource);
  let level = "long_running";
  let reasonCode = "";
  if (task?.detached !== false && !succeeded) {
    if (approval) reasonCode = "approval";
    else if (signals.some((value) => /(?:^|_)quota_exhausted(?:_|$)/.test(value))) reasonCode = "quota_exhausted";
    else if (task?.toolLoop === true || signals.some((value) => ["tool_loop", "tool_loop_detected", "repeated_tool_failure"].includes(value))) reasonCode = "tool_loop";
    else if (signals.some((value) => ["rate_limit_exhausted", "rate_limit_blocked", "persistent_429"].includes(value)) || rateLimited && (failed || status === "blocked" || hasError && !retrying || errorCode === "429" && !retrying || task?.rateLimitBlocked === true || task?.rate_limit_blocked === true || retrySilenceMs >= thresholdMs * 2)) reasonCode = "rate_limited";
    else if (failed || hasError && !retrying && !rateLimited) reasonCode = "error";
    if (reasonCode) level = "confirmed_anomaly";
    else if (active && coverage === "complete" && consecutive && stalledMs >= thresholdMs * 2 && (strongProgress || nowMs - observedFromMs >= thresholdMs)) {
      level = "confirmed_anomaly";
      reasonCode = "silent";
    } else if (active && (coverage === "complete" && consecutive && stalledMs >= thresholdMs || rateLimited && retrySilenceMs >= thresholdMs)) {
      level = "suspected_stall";
      reasonCode = rateLimited && retrySilenceMs >= thresholdMs ? "retrying" : "silent";
    }
  }
  const label = level === "confirmed_anomaly" ? reasonLabels[reasonCode] : level === "suspected_stall" ? "疑似无进展" : rateLimited ? "限流重试中" : elapsedMs >= thresholdMs ? observable ? "长耗时运行中" : "运行较久（无法探测输出活跃度）" : "运行中";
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
    if (candidates.length > 0) nextCheckMs = Math.max(1e3, Math.min(...candidates));
  }
  return {
    kind,
    level,
    reasonCode,
    label,
    active,
    terminal,
    status: status || "unknown",
    startedAtMs,
    endedAtMs,
    elapsedMs,
    interactionId: approval?.id || "",
    lastProgressMs,
    stalledMs: reasonCode === "retrying" || reasonCode === "rate_limited" ? Math.max(stalledMs, retrySilenceMs) : stalledMs,
    evidenceSource: evidenceSource || (reasonCode ? "任务状态" : ""),
    coverage,
    confidence: observable ? "observable" : "unobservable",
    thresholdMinutes,
    thresholdMs,
    reason: errorText2 && reasonCode === "error" ? errorText2 : reasonLabels[reasonCode] || label,
    nextCheckMs,
    observation: { startedAtMs, stepCount: effectiveCount, counterMs, lastProgressMs, evidenceSource, observedFromMs, retrying: Boolean(rateLimited), retrySinceMs }
  };
}
function taskActivityObservation(event, tasks) {
  const payload = event?.payload || {};
  const explicitTask = text(payload.task_id, payload.taskId, event?.task_id, event?.taskId);
  const child = text(payload.subagentId, payload.child_agent_id, payload.childAgentId, event?.agent_id, event?.agentId);
  if (!explicitTask && (!child || child === "main")) return null;
  const matching = tasks.filter((task2) => explicitTask ? taskIdentity(task2) === explicitTask : text(task2.childAgentId, task2.child_agent_id) === child);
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

// plugins/build/shared/session.js
function errorText(cause) {
  if (!cause) return "未知错误";
  if (typeof cause === "string") return cause;
  if (cause instanceof Error && cause.message) return cause.message;
  if (typeof cause === "object" && typeof cause.message === "string" && cause.message) {
    return cause.message;
  }
  return String(cause);
}
function shortWorkdir(cwd) {
  const raw = typeof cwd === "string" ? cwd.trim() : "";
  if (!raw) return "";
  const normalized = raw.replace(/\\/g, "/").replace(/\/+$/, "");
  if (!normalized) return raw;
  const parts = normalized.split("/").filter(Boolean);
  if (parts.length <= 2) return normalized;
  return `${parts[parts.length - 2]}/${parts[parts.length - 1]}`;
}
function isReasonAnError(reason) {
  const lower = String(reason || "").toLowerCase();
  if (!lower) return false;
  return lower.includes("error") || lower.includes("fail") || lower.includes("timeout") || lower.includes("429") || lower.includes("rate_limit") || lower.includes("crash") || lower.includes("exception");
}
function normalizeListResponse(raw) {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === "object") {
    if (Array.isArray(raw.items)) return raw.items;
    if (Array.isArray(raw.sessions)) return raw.sessions;
    if (Array.isArray(raw.data)) return raw.data;
  }
  return [];
}
var ACTIVE_SESSION_STATES = /* @__PURE__ */ new Set([
  "running",
  "streaming",
  "thinking",
  "working",
  "busy",
  "tool_busy",
  "tool_running",
  "executing",
  "compacting",
  "in_progress"
]);
var SESSION_PHASES = /* @__PURE__ */ new Set(["running", "awaiting_approval", "background", "error", "idle"]);
var ERROR_SESSION_STATES = /* @__PURE__ */ new Set([
  "error",
  "failed",
  "failure",
  "recovering",
  "crashed",
  "disconnected",
  "rate_limited",
  "timeout",
  "timed_out",
  "stalled"
]);
var WAITING_APPROVAL_STATES = /* @__PURE__ */ new Set([
  "waiting_approval",
  "awaiting_approval",
  "approval_pending",
  "pending_approval",
  "waiting_interaction",
  "needs_approval"
]);

// plugins/cockpit-src/src/model/format.js
function isCoreDisconnectedError(cause) {
  const code = typeof cause?.code === "string" ? cause.code.toUpperCase() : "";
  const status = typeof cause?.status === "number" ? cause.status : 0;
  const msg = errorText(cause).toLowerCase();
  if (code === "PLUGIN_CORE_UNAVAILABLE" || code === "CORE_UNAVAILABLE" || code === "ECONNREFUSED" || code === "NETWORK_ERROR" || status === 503 || status === 502) {
    return true;
  }
  return msg.includes("尚未就绪") || msg.includes("未连接") || msg.includes("failed to fetch") || msg.includes("networkerror") || msg.includes("econnrefused") || msg.includes("connection refused") || msg.includes("socket");
}
function parseTimestampMs(raw) {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return raw < 1e12 ? raw * 1e3 : raw;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return 0;
    const numeric = Number(trimmed);
    if (Number.isFinite(numeric) && numeric > 0) {
      return numeric < 1e12 ? numeric * 1e3 : numeric;
    }
    const parsed = Date.parse(trimmed);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}
function formatDuration(ms) {
  const safe = Number.isFinite(ms) ? Math.max(0, Math.floor(ms / 1e3)) : 0;
  if (safe < 60) return `${safe}s`;
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor(safe % 3600 / 60);
  const secs = safe % 60;
  if (hours > 0) {
    return `${hours}h ${String(mins).padStart(2, "0")}m`;
  }
  return `${mins}m ${String(secs).padStart(2, "0")}s`;
}
function formatTokens(count) {
  const n = Number(count);
  if (!Number.isFinite(n) || n < 0) return "";
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}k`;
  return String(Math.round(n));
}
function formatClock(ms) {
  if (!ms) return "--:--:--";
  const d = new Date(ms);
  const pad = (v) => String(v).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
function truncateText(text2, maxLen = 280) {
  const raw = typeof text2 === "string" ? text2.trim() : "";
  if (!raw) return "";
  if (raw.length <= maxLen) return raw;
  return `${raw.slice(0, maxLen - 1)}…`;
}
function firstNonEmptyString(...values) {
  for (const val of values) {
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return "";
}

// plugins/cockpit-src/src/model/task-failure.js
var TERMINAL_ERROR_MAX_VISIBLE_MS = 20 * 6e4;
var TASK_CLOCK_SKEW_MS = 6e4;
var TRUSTED_TERMINAL_STATUSES = /* @__PURE__ */ new Set([
  "ended",
  "failed",
  "failure",
  "error",
  "errored",
  "crashed",
  "timeout",
  "timed_out"
]);
var TRUSTED_FAILURE_OUTCOMES = /* @__PURE__ */ new Set([
  "failed",
  "failure",
  "error",
  "errored",
  "crashed",
  "timeout",
  "timed_out"
]);
var BLOCKED_OR_WAITING_TASK_STATUSES = /* @__PURE__ */ new Set([
  "blocked",
  "paused",
  "waiting",
  "waiting_interaction",
  "waiting_approval",
  "awaiting_approval",
  "approval_pending",
  "approval_required",
  "pending_approval",
  "needs_approval",
  "waiting_for_approval"
]);
var ACTIVE_TASK_STATUSES = /* @__PURE__ */ new Set([
  "running",
  "pending",
  "queued",
  "started",
  "active",
  "in_progress",
  "streaming",
  "retrying",
  "backoff",
  "retry",
  ...BLOCKED_OR_WAITING_TASK_STATUSES
]);
var SUCCEEDED_OUTCOMES = /* @__PURE__ */ new Set(["completed", "complete", "done", "success", "succeeded"]);
var EMPTY_SENSITIVE_ALIASES = [
  "started_at",
  "startedAt",
  "created_at",
  "createdAt",
  "ended_at",
  "endedAt",
  "updated_at",
  "updatedAt",
  "run_id",
  "runId",
  "execution_id",
  "executionId",
  "attempt_id",
  "attemptId"
];
function idToken(...values) {
  return firstNonEmptyString(...values.map((value) => typeof value === "string" ? value : ""));
}
function normToken(...values) {
  const raw = firstNonEmptyString(...values);
  return raw ? raw.toLowerCase().replace(/[\s-]+/g, "_") : "";
}
function stripEmptyAliases(raw) {
  if (!raw || typeof raw !== "object") return raw;
  const copy = { ...raw };
  for (const key2 of EMPTY_SENSITIVE_ALIASES) {
    if (key2 in copy && typeof copy[key2] === "string" && !copy[key2].trim()) {
      delete copy[key2];
    }
  }
  return copy;
}
function parseReliableTaskTime(raw, nowMs = Date.now(), { minMs = 0 } = {}) {
  const ms = parseTimestampMs(raw);
  if (!(ms > 0)) return 0;
  if (ms > nowMs + TASK_CLOCK_SKEW_MS) return 0;
  if (minMs > 0 && ms < minMs) return 0;
  return Math.round(ms);
}
function taskRunIdOf(task) {
  return firstNonEmptyString(
    task?.run_id,
    task?.runId,
    task?.execution_id,
    task?.executionId,
    task?.attempt_id,
    task?.attemptId
  );
}
function firstReliableTime(values, nowMs, minMs = 0) {
  for (const raw of values) {
    if (raw === void 0 || raw === null || raw === "" || raw === 0) continue;
    const ms = parseReliableTaskTime(raw, nowMs, { minMs });
    if (ms > 0) return ms;
  }
  return 0;
}
function taskStartedAtOf(task, nowMs = Date.now()) {
  return firstReliableTime(
    [task?.startedAtMs, task?.started_at, task?.startedAt, task?.created_at, task?.createdAt],
    nowMs
  );
}
function taskEndedAtOf(task, nowMs = Date.now(), startedAtMs = 0) {
  return firstReliableTime(
    [task?.rawEndedAt, task?.endedAtMs, task?.ended_at, task?.endedAt],
    nowMs,
    startedAtMs
  );
}
function taskUpdatedAtOf(task, nowMs = Date.now(), startedAtMs = 0) {
  return firstReliableTime(
    [task?.updatedAtMs, task?.updated_at, task?.updatedAt],
    nowMs,
    startedAtMs
  );
}
function taskTurnOf(item) {
  return firstNonEmptyString(item?.turn_id, item?.turnId);
}
function differentTaskTurn(a, b) {
  return Boolean(taskTurnOf(a) && taskTurnOf(b) && taskTurnOf(a) !== taskTurnOf(b));
}
function normalizeTaskInstance(item, nowMs = Date.now()) {
  const source = item && typeof item === "object" ? item : {};
  const runId = taskRunIdOf(source);
  const startedAtMs = taskStartedAtOf(source, nowMs);
  const endedAtMs = taskEndedAtOf(source, nowMs, startedAtMs);
  const taskId = idToken(source.taskId, source.task_id);
  const turnId = taskTurnOf(source);
  const turnMarker = taskId ? "" : turnId || (Number(source.turnStartedMs) > 0 ? `ts:${Number(source.turnStartedMs)}` : "") || (Number(source.sessionUpdatedAtMs) > 0 ? `su:${Number(source.sessionUpdatedAtMs)}` : "");
  const extra = !runId && !startedAtMs && !endedAtMs ? [source.kind || "", source.description || "", source.command || "", normToken(source.rawStatus, source.status)].join("|") : "";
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
    guardGen: source.source === "guard" && !runId && !endedAtMs ? Number(source.guardGeneration) || 0 : 0
  };
}
function taskInstanceKey(item, nowMs = Date.now()) {
  const n = item && typeof item.guardGen === "number" && item.startedAtMs !== void 0 && item.extra !== void 0 ? item : normalizeTaskInstance(item, nowMs);
  return JSON.stringify([
    n.sessionId,
    n.agentId,
    n.taskId,
    n.reasonCode,
    n.level,
    n.runId,
    n.startedAtMs,
    n.endedAtMs,
    n.turnId,
    n.turnMarker,
    n.extra,
    n.guardGen
  ]);
}
function taskInstanceOfKey(key2) {
  let parts = [];
  try {
    parts = typeof key2 === "string" ? JSON.parse(key2) : [];
  } catch {
    parts = [];
  }
  const [
    sessionId = "",
    agentId = "main",
    taskId = "",
    reasonCode = "error",
    level = "confirmed_anomaly",
    runId = "",
    startedAtMs = 0,
    endedAtMs = 0,
    turnId = "",
    turnMarker = "",
    extra = "",
    guardGen = 0
  ] = Array.isArray(parts) ? parts : [];
  return { sessionId, agentId, taskId, reasonCode, level, runId, startedAtMs, endedAtMs, turnId, turnMarker, extra, guardGen };
}
function taskSlot(task) {
  const id = idToken(task?.task_id, task?.taskId, task?.id);
  if (!id) return "";
  return JSON.stringify([normalizeTaskInstance({ ...task, taskId: id }).agentId, id]);
}
function classifyTaskInstanceRelation(previous, next, nowMs = Date.now(), authoritative = false) {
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
function mergeTaskInstanceRecord(previous, next, mergeFn, nowMs = Date.now(), authoritative = false) {
  const cleanNext = stripEmptyAliases(next);
  const relation = classifyTaskInstanceRelation(previous, cleanNext, nowMs, authoritative);
  if (relation === "stale") return previous;
  return mergeFn(relation === "merge" ? previous : {}, cleanNext);
}
function taskHasBlockingState(task) {
  return [task.rawStatus, task.status, task.rawPhase, task.phase, task.rawOutcome, task.outcome, task.stateReason, task.state_reason].some((value) => BLOCKED_OR_WAITING_TASK_STATUSES.has(normToken(value)));
}
function hasConflictingTerminalState(item) {
  const signals = [
    item.rawStatus ?? item.status,
    item.state,
    item.rawPhase ?? item.phase,
    item.rawOutcome ?? item.outcome,
    item.stateReason,
    item.state_reason
  ].map((value) => normToken(value));
  return item.retrying === true || item.source === "guard" && (item.active === true || item.terminal === false) || signals.some((value) => ACTIVE_TASK_STATUSES.has(value) || SUCCEEDED_OUTCOMES.has(value) || /(?:^|_)(?:retry|retrying|backoff)(?:_|$)/.test(value));
}
function isDefinitelyTerminalError(item, nowMs = Date.now()) {
  if (!item || typeof item !== "object") return false;
  if (item.source === "relay") return false;
  if (item.level !== "confirmed_anomaly") return false;
  const reasonCode = normToken(item.reasonCode);
  if (reasonCode !== "error") return false;
  if (!item.taskId) return false;
  if (item.detached === false) return false;
  if (item.interactionId) return false;
  const status = normToken(item.rawStatus !== void 0 ? item.rawStatus : item.status, item.state);
  const outcome = normToken(item.rawOutcome ?? item.outcome);
  if (hasConflictingTerminalState(item) || item.invalidDuration) return false;
  const startedAtMs = taskStartedAtOf(item, nowMs);
  const endedAtMs = taskEndedAtOf(item, nowMs, startedAtMs);
  if (startedAtMs && !endedAtMs && taskEndedAtOf(item, nowMs)) return false;
  return endedAtMs > 0 || TRUSTED_TERMINAL_STATUSES.has(status) || TRUSTED_FAILURE_OUTCOMES.has(outcome);
}
function observeTaskRestart(task, hiddenStore, nowMs = Date.now()) {
  if (!task?.active || task.level === "confirmed_anomaly" || !ACTIVE_TASK_STATUSES.has(normToken(task.rawStatus, task.status))) return;
  hiddenStore?.resetAnonymous?.(task, nowMs);
}
function evaluateTerminalErrorVisibility(item, { hiddenStore = null, nowMs = Date.now() } = {}) {
  if (!isDefinitelyTerminalError(item, nowMs)) {
    return {
      eligible: false,
      visible: true,
      archived: false,
      failureAtMs: 0,
      expiresAtMs: 0,
      nextCheckAtMs: 0,
      timeSource: "",
      instanceKey: ""
    };
  }
  const startedAtMs = taskStartedAtOf(item, nowMs);
  const endedAtMs = taskEndedAtOf(item, nowMs, startedAtMs);
  const instanceKey = taskInstanceKey(item, nowMs);
  const failureAtMs = endedAtMs > 0 ? endedAtMs : hiddenStore ? hiddenStore.firstSeenAt(item, nowMs) : nowMs;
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
    instanceKey
  };
}

// plugins/cockpit-src/src/state/view-cache.js
function createTaskEventQueue(onAccepted) {
  let sequence = 0;
  const lists = /* @__PURE__ */ new Map();
  const entries = /* @__PURE__ */ new Map();
  const retired = /* @__PURE__ */ new Map();
  function isRetired(id, incoming, current) {
    const run = taskRunIdOf(incoming);
    if (!run) return false;
    const retiredAt = retired.get(JSON.stringify([id, run]));
    const currentStart = taskRunIdOf(current) === run ? 0 : taskStartedAtOf(current);
    return retiredAt !== void 0 && taskStartedAtOf(incoming) <= Math.max(retiredAt, currentStart);
  }
  function merge(id, previous, incoming, authoritative = false) {
    const run = taskRunIdOf(incoming);
    const prior = taskRunIdOf(previous);
    const key2 = JSON.stringify([id, run]);
    if (isRetired(id, incoming, previous)) return previous;
    const record = mergeTaskInstanceRecord(previous, incoming, mergeTaskRecords, Date.now(), authoritative);
    if (prior && run && run !== prior && record !== previous) {
      retired.set(JSON.stringify([id, prior]), taskStartedAtOf(previous));
      if (retired.size > 320) retired.delete(retired.keys().next().value);
    }
    if (run && taskRunIdOf(record) === run) retired.delete(key2);
    return record;
  }
  return {
    map: entries,
    snapshot: () => sequence,
    put(raw, { replace = false, agent = "" } = {}) {
      if (replace) {
        for (const [id, { record }] of entries) {
          if (!agent || (record.agentId || "main") === agent) entries.delete(id);
        }
        lists.set(agent, ++sequence);
        if (lists.size > 100) lists.delete(lists.keys().next().value);
      }
      for (const item of raw) {
        const incoming = agent ? { agentId: agent, ...item } : item;
        const id = taskSlot(incoming);
        if (!id) continue;
        const previous = entries.get(id)?.record;
        const record = merge(id, previous, incoming, replace);
        if (!record || record === previous) continue;
        entries.delete(id);
        entries.set(id, { sequence: ++sequence, record });
        onAccepted?.(record);
        if (entries.size > 160) entries.delete(entries.keys().next().value);
      }
    },
    visible: () => new Map([...entries].map(([id, { record }]) => [id, record])),
    reconcileMembership(records, since) {
      return records.filter((task) => !(lists.get("") > since) && !(lists.get(task.agent_id || task.agentId || "main") > since));
    },
    mergeSnapshot(records, captured, requestStartedAt, viewTasks = []) {
      const byId = /* @__PURE__ */ new Map();
      const view = new Map(viewTasks.map((task) => [taskSlot(task), task]));
      for (const raw of this.reconcileMembership(records, requestStartedAt)) {
        const id = taskSlot(raw);
        if (!id) continue;
        const supported = entries.get(id)?.record || view.get(id);
        if (isRetired(id, raw, supported)) {
          if (supported && !isRetired(id, supported)) byId.set(id, supported);
        } else {
          byId.set(id, raw);
        }
      }
      for (const [id, event] of entries) {
        if (event.sequence > captured) continue;
        if (event.sequence > requestStartedAt) {
          const record = merge(id, byId.get(id), event.record);
          if (record) byId.set(id, record);
        } else if (byId.has(id)) byId.set(id, merge(id, event.record, byId.get(id), true));
        entries.delete(id);
      }
      for (const [agent, seq] of lists) if (seq <= captured) lists.delete(agent);
      return [...byId.values()];
    }
  };
}

// plugins/cockpit-src/src/state/polling.js
function createRefreshQueue(refresh, isPaused) {
  let inFlight;
  let queued;
  function request({ manual = false, forceViews = false, afterCurrent = false } = {}) {
    if (isPaused()) return Promise.resolve();
    if (!inFlight) {
      inFlight = Promise.resolve().then(() => !isPaused() && refresh({ manual, forceViews })).finally(() => {
        inFlight = null;
        if (!queued) return;
        const next = queued;
        queued = null;
        try {
          request(next).then(next.resolve, next.reject);
        } catch (cause) {
          next.reject(cause);
        }
      });
      return inFlight;
    }
    if (!manual && !forceViews && !afterCurrent) return inFlight;
    if (!queued) {
      queued = {};
      queued.promise = new Promise((resolve, reject) => Object.assign(queued, { resolve, reject }));
    }
    queued.manual ||= manual;
    queued.forceViews ||= forceViews;
    return queued.promise;
  }
  return request;
}

// plugins/build/shared/view.js
var handlers = /* @__PURE__ */ new WeakMap();
function bindViewEvent(node, type, listener) {
  let byType = handlers.get(node);
  if (!byType) handlers.set(node, byType = /* @__PURE__ */ new Map());
  if (!byType.has(type)) node.addEventListener(type, (event) => byType.get(type)?.(event));
  byType.set(type, listener);
}
function attributeNames(node) {
  return node.getAttributeNames?.() ?? [...node.attributes?.keys?.() || []];
}
function key(node) {
  if (!node?.getAttribute) return "";
  for (const name of ["data-view-key", "data-ekdp-hud-action", "data-ekdp-hud-filter", "data-ekdp-approval-id", "data-ekdp-session-id", "aria-label"]) {
    const value = node.getAttribute(name);
    if (value) return `${name}:${value}`;
  }
  return "";
}
function compatible(current, next) {
  return current && current.nodeType === next.nodeType && current.nodeName === next.nodeName && current.tagName === next.tagName && key(current) === key(next);
}
function patchNode(current, next) {
  if (current === next) return;
  if (current.nodeType === 3) {
    if (current.nodeValue !== next.nodeValue) current.nodeValue = next.nodeValue;
    return;
  }
  if (current.className !== next.className && typeof next.className === "string") current.className = next.className;
  const names = new Set(attributeNames(next));
  for (const name of attributeNames(current)) if (!names.has(name)) current.removeAttribute(name);
  for (const name of names) {
    const value = next.getAttribute(name);
    if (current.getAttribute(name) !== value) current.setAttribute(name, value);
  }
  if (next.style?.cssText !== void 0 && current.style.cssText !== next.style.cssText) current.style.cssText = next.style.cssText;
  for (const property of ["disabled", "checked", "hidden"]) {
    if (property in current && current[property] !== Boolean(next[property])) current[property] = Boolean(next[property]);
  }
  for (const [type, listener] of handlers.get(next) || []) bindViewEvent(current, type, listener);
  const oldHandlers = handlers.get(current);
  const newHandlers = handlers.get(next);
  for (const type of oldHandlers?.keys() || []) {
    if (!newHandlers?.has(type)) oldHandlers.set(type, null);
  }
  if (next.childNodes.length === 0 && current.childNodes.length === 0) {
    if (current.textContent !== next.textContent) current.textContent = next.textContent;
  } else {
    if (!current.childNodes.length && current.textContent && !next.textContent) current.textContent = "";
    const children = [...next.childNodes];
    reconcileViewChildren(current, children);
    if (!children.length && current.textContent !== next.textContent) current.textContent = next.textContent;
  }
}
function reconcileViewChildren(parent, nextNodes) {
  const currentNodes = [...parent.childNodes];
  const document2 = parent.ownerDocument;
  const focus = document2?.activeElement;
  const selection = document2?.getSelection?.();
  const anchorNode = selection?.anchorNode;
  const focusNode = selection?.focusNode;
  const anchorOffset = selection?.anchorOffset;
  const focusOffset = selection?.focusOffset;
  const keyed = new Map(currentNodes.flatMap((node) => key(node) ? [[key(node), node]] : []));
  const kept = /* @__PURE__ */ new Set();
  const desired = nextNodes.map((next, index) => {
    const identity = key(next);
    const candidate = identity ? keyed.get(identity) : currentNodes[index];
    if (kept.has(candidate) || !compatible(candidate, next)) return next;
    kept.add(candidate);
    patchNode(candidate, next);
    return candidate;
  });
  for (const node of currentNodes) if (!kept.has(node)) node.remove();
  for (const [index, node] of desired.entries()) {
    const anchor = parent.childNodes[index];
    if (anchor === node) continue;
    const wasFocused = focus && node.contains?.(focus);
    const hadSelection = anchorNode && focusNode && (node.contains?.(anchorNode) || node.contains?.(focusNode));
    if (node.parentNode === parent && typeof parent.moveBefore === "function") parent.moveBefore(node, anchor || null);
    else if (anchor) parent.insertBefore(node, anchor);
    else parent.append(node);
    if (wasFocused && document2.activeElement !== focus) focus.focus?.({ preventScroll: true });
    if (hadSelection && anchorNode.isConnected && focusNode.isConnected && (selection.anchorNode !== anchorNode || selection.focusNode !== focusNode)) {
      selection.setBaseAndExtent?.(anchorNode, Math.min(anchorOffset, selectionLimit(anchorNode)), focusNode, Math.min(focusOffset, selectionLimit(focusNode)));
    }
  }
}
function selectionLimit(node) {
  return node.nodeType === 3 ? node.length : node.childNodes.length;
}
function createSurfaceRegistry() {
  const disposers = /* @__PURE__ */ new Set();
  return {
    track(dispose) {
      const cleanup = () => {
        if (disposers.delete(cleanup)) dispose();
      };
      disposers.add(cleanup);
      return cleanup;
    },
    dispose() {
      for (const cleanup of disposers) cleanup();
    }
  };
}

// plugins/cockpit-src/src/services/storage.js
var STORAGE_FLOATING_OPEN = "cockpit.floatingHudOpen";
var STORAGE_FLOATING_COLLAPSED = "cockpit.floatingHudCollapsed";
var STORAGE_HUD_GUARD_ALERTS = "cockpit.hudGuardAlerts";
var STORAGE_HUD_RELAY_SNAPSHOT = "cockpit.hudRelaySnapshot";
var STORAGE_HUD_COLLAPSED = "cockpit:hudCollapsed:v1";
var STORAGE_IGNORED_ISSUES = "cockpit:ignoredIssues:v1";
var DEFAULT_SETTINGS = Object.freeze({
  stallMinutes: DEFAULT_SHELL_STALL_MINUTES,
  subagentStallMinutes: DEFAULT_SUBAGENT_STALL_MINUTES,
  pollSeconds: 6,
  hudAutoShow: false
});
function clampNumber(value, min, max, fallback) {
  const n = value === null || value === "" ? NaN : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}
function normalizeSettings(raw) {
  const input = raw && typeof raw === "object" ? raw : {};
  return {
    stallMinutes: clampNumber(input.stallMinutes, 2, 120, DEFAULT_SETTINGS.stallMinutes),
    subagentStallMinutes: clampNumber(input.subagentStallMinutes ?? DEFAULT_SUBAGENT_STALL_MINUTES, 5, 240, DEFAULT_SUBAGENT_STALL_MINUTES),
    pollSeconds: clampNumber(input.pollSeconds, 3, 60, DEFAULT_SETTINGS.pollSeconds),
    hudAutoShow: Boolean(input.hudAutoShow)
  };
}

// plugins/cockpit-src/src/state/ignored-issues.js
var IGNORED_RETENTION_MS = 24 * 60 * 6e4;
var SNOOZE_DURATION_MS = 15 * 6e4;
var IGNORED_MAX_ENTRIES = 128;
var IGNORED_MAX_BYTES = 24 * 1024;
var MAX_CAS_RETRIES = 3;
var encoder = new TextEncoder();
function utf8Bytes(value) {
  return encoder.encode(JSON.stringify(value)).byteLength;
}
function canDismissIssue(item, nowMs = Date.now()) {
  if (!item || typeof item !== "object") return false;
  if (item.source === "relay") return false;
  const n = normalizeTaskInstance(item, nowMs);
  const hasAnchor = Boolean(n.runId || n.startedAtMs || n.endedAtMs);
  return hasAnchor && isDefinitelyTerminalError(item, nowMs);
}
function canSnoozeIssue(item, nowMs = Date.now()) {
  if (!item || typeof item !== "object") return false;
  if (item.source === "relay") return false;
  if (canDismissIssue(item, nowMs)) return false;
  if (item.reasonCode === "approval") return false;
  return true;
}
function instanceFromStoredRow(row, nowMs) {
  const keyField = typeof row.instanceKey === "string" ? row.instanceKey : typeof row.key === "string" ? row.key : "";
  try {
    const parts = JSON.parse(keyField);
    if (Array.isArray(parts) && parts.length === 12 && typeof parts[0] === "string") {
      return taskInstanceOfKey(keyField);
    }
  } catch {
  }
  if (row.taskId !== void 0 || row.sessionId !== void 0) return normalizeTaskInstance(row, nowMs);
  return null;
}
function incomingEntries(raw, nowMs) {
  if (raw === void 0 || raw === null) return { valid: true, entries: [] };
  if (typeof raw !== "object" || Array.isArray(raw)) return { valid: false, entries: [] };
  if (raw.version !== void 0 && raw.version !== 1) return { valid: false, entries: [] };
  const entries = [];
  for (const [group, isIgnore] of [[raw.ignored, true], [raw.snoozed, false]]) {
    if (group === void 0) continue;
    if (!Array.isArray(group)) return { valid: false, entries: [] };
    for (const row of group) {
      if (!row || typeof row !== "object") continue;
      const inst = instanceFromStoredRow(row, nowMs);
      if (!inst) continue;
      const hiddenUntilMs = isIgnore ? 0 : Number(row.expiresAt ?? row.hiddenUntilMs) || 0;
      if (!isIgnore && hiddenUntilMs <= 0) continue;
      entries.push({
        key: taskInstanceKey(inst, nowMs),
        hiddenUntilMs,
        at: isIgnore ? Number(row.ignoredAt) || nowMs : Number(row.snoozedAt) || nowMs,
        boundFrom: isIgnore && typeof row.boundFrom === "string" ? row.boundFrom : "",
        inst
      });
    }
  }
  return { valid: true, entries };
}
function projectRow(inst, instanceKey, hiddenUntilMs, at) {
  const base = {
    key: instanceKey,
    instanceKey,
    hiddenUntilMs,
    sessionId: inst.sessionId,
    agentId: inst.agentId,
    taskId: inst.taskId,
    reasonCode: inst.reasonCode,
    level: inst.level
  };
  if (hiddenUntilMs === 0) {
    return {
      ...base,
      ...inst.runId ? { runId: inst.runId } : {},
      ...inst.turnId ? { turnId: inst.turnId } : {},
      ...inst.startedAtMs ? { startedAtMs: inst.startedAtMs } : {},
      ...inst.endedAtMs ? { endedAtMs: inst.endedAtMs } : {},
      ignoredAt: at
    };
  }
  return {
    ...base,
    expiresAt: hiddenUntilMs,
    snoozedAt: at,
    ...inst.guardGen ? { source: "guard", guardGeneration: inst.guardGen } : {}
  };
}
function mergeInstances(rec, incoming) {
  const merged = { ...rec };
  for (const key2 of Object.keys(incoming)) {
    const value = incoming[key2];
    if ((merged[key2] === "" || merged[key2] === 0 || merged[key2] === void 0) && value !== "" && value !== 0 && value !== void 0) {
      merged[key2] = value;
    }
  }
  return merged;
}
function createIssueHiddenStore({ ctx, onNotice, onReconcile }) {
  const records = /* @__PURE__ */ new Map();
  const firstSeenMap = /* @__PURE__ */ new Map();
  const removedKeys = /* @__PURE__ */ new Set();
  let loaded = false;
  let disposed = false;
  let writeChain = Promise.resolve();
  let noCasWarned = false;
  function stateSignature() {
    return [...records.entries()].map(([k, v]) => `${k}@${v.hiddenUntilMs}`).sort().join("|");
  }
  function mergeEntries(entries, nowMs) {
    let reconciled = false;
    for (const entry of entries) {
      if (removedKeys.has(entry.key)) continue;
      if (entry.hiddenUntilMs > 0 && entry.hiddenUntilMs <= nowMs) continue;
      if (nowMs - entry.at > IGNORED_RETENTION_MS) continue;
      const existing = records.get(entry.key);
      if (!existing) {
        records.set(entry.key, {
          hiddenUntilMs: entry.hiddenUntilMs,
          at: entry.at,
          inst: { ...entry.inst },
          boundFrom: entry.boundFrom || ""
        });
      } else {
        const hiddenUntilMs = existing.hiddenUntilMs === 0 || entry.hiddenUntilMs === 0 ? 0 : Math.max(existing.hiddenUntilMs, entry.hiddenUntilMs);
        records.set(entry.key, {
          hiddenUntilMs,
          at: Math.min(existing.at, entry.at),
          inst: mergeInstances(existing.inst, entry.inst),
          boundFrom: existing.boundFrom || entry.boundFrom || ""
        });
      }
    }
    const winners = /* @__PURE__ */ new Map();
    for (const [key2, entry] of records) {
      if (entry.hiddenUntilMs !== 0 || !entry.boundFrom) continue;
      const prev = winners.get(entry.boundFrom);
      if (!prev || (entry.inst.endedAtMs || Number.MAX_SAFE_INTEGER) < (prev.entry.inst.endedAtMs || Number.MAX_SAFE_INTEGER)) {
        winners.set(entry.boundFrom, { key: key2, entry });
      }
    }
    for (const [key2, entry] of records) {
      if (entry.hiddenUntilMs !== 0 || !entry.boundFrom) continue;
      const win = winners.get(entry.boundFrom);
      if (win && win.key !== key2) {
        records.delete(key2);
        reconciled = true;
        continue;
      }
    }
    for (const [key2, entry] of records) {
      if (entry.hiddenUntilMs !== 0 || entry.inst.endedAtMs || entry.boundFrom) continue;
      for (const [otherKey, other] of records) {
        if (otherKey === key2 || other.hiddenUntilMs !== 0 || !other.inst.endedAtMs) continue;
        if (other.boundFrom === key2 || sameScope(entry.inst, other.inst) && !fieldConflict(entry.inst, other.inst, false)) {
          records.delete(key2);
          removedKeys.add(key2);
          reconciled = true;
          break;
        }
      }
    }
    return reconciled;
  }
  function pruneExpired(nowMs) {
    for (const [key2, entry] of records) {
      const expiredSnooze = entry.hiddenUntilMs > 0 && entry.hiddenUntilMs <= nowMs;
      const expiredRetention = nowMs - entry.at > IGNORED_RETENTION_MS;
      if (expiredSnooze || expiredRetention) records.delete(key2);
    }
  }
  function serializeTable(nowMs) {
    pruneExpired(nowMs);
    const sorted = [...records.entries()].sort((a, b) => b[1].at - a[1].at);
    let keptEntries = sorted.slice(0, IGNORED_MAX_ENTRIES);
    const build = (list) => ({
      version: 1,
      updatedAt: nowMs,
      ignored: list.filter(([, e]) => e.hiddenUntilMs === 0).map(([k, e]) => ({
        ...projectRow(e.inst, k, 0, e.at),
        ...e.boundFrom ? { boundFrom: e.boundFrom } : {}
      })),
      snoozed: list.filter(([, e]) => e.hiddenUntilMs > 0).map(([k, e]) => projectRow(e.inst, k, e.hiddenUntilMs, e.at))
    });
    let payload = build(keptEntries);
    while (keptEntries.length && utf8Bytes(payload) > IGNORED_MAX_BYTES) {
      keptEntries = keptEntries.slice(0, -1);
      payload = build(keptEntries);
    }
    const kept = new Set(keptEntries.map(([key2]) => key2));
    for (const key2 of records.keys()) {
      if (!kept.has(key2)) {
        records.delete(key2);
        removedKeys.add(key2);
      }
    }
    return payload;
  }
  let mergeNeedsNotify = false;
  function buildMergedPayload(raw, nowMs) {
    const parsed = incomingEntries(raw, nowMs);
    if (!parsed.valid) onNotice?.("忽略记录格式异常，已安全重置。", "warning");
    if (mergeEntries(parsed.valid ? parsed.entries : [], nowMs)) mergeNeedsNotify = true;
    return serializeTable(nowMs);
  }
  function persist(nowMs = Date.now()) {
    const run = async () => {
      if (disposed) return { saved: false, error: new Error("插件已销毁") };
      if (typeof ctx?.storage?.compareAndSet !== "function") {
        if (!noCasWarned) {
          noCasWarned = true;
          onNotice?.("当前核心不支持并发合并写入，隐藏记录仅在当前窗口生效。", "warning");
        }
        return { saved: false, error: new Error("不支持 compareAndSet") };
      }
      try {
        let currentRaw = await ctx.storage.get(STORAGE_IGNORED_ISSUES);
        for (let attempt = 0; attempt < MAX_CAS_RETRIES; attempt += 1) {
          if (disposed) return { saved: false, error: new Error("插件已销毁") };
          const nextPayload = buildMergedPayload(currentRaw, nowMs);
          try {
            const res = await ctx.storage.compareAndSet(STORAGE_IGNORED_ISSUES, currentRaw, nextPayload);
            if (disposed) return { saved: false, error: new Error("插件已销毁") };
            if (res?.swapped) {
              removedKeys.clear();
              return { saved: true, error: null };
            }
            currentRaw = res?.found ? res.current : void 0;
          } catch (err) {
            if (disposed) return { saved: false, error: err };
            return { saved: false, error: err };
          }
        }
        return { saved: false, error: new Error("忽略记录写入冲突，请重试") };
      } catch (err) {
        return { saved: false, error: err };
      }
    };
    const resultPromise = writeChain.then(run, run);
    writeChain = resultPromise.catch(() => {
    });
    return resultPromise.then((result) => {
      if (!result.saved && !disposed) {
        onNotice?.(`忽略已在当前窗口生效，但未能保存：${result.error?.message || String(result.error || "未知错误")}`, "warning");
      }
      if (mergeNeedsNotify && !disposed) {
        mergeNeedsNotify = false;
        onReconcile?.();
      }
      return result;
    }, (err) => {
      mergeNeedsNotify = false;
      throw err;
    });
  }
  function sameScope(a, b) {
    return a.sessionId === b.sessionId && a.agentId === b.agentId && a.taskId === b.taskId && a.reasonCode === b.reasonCode && a.level === b.level;
  }
  function fieldConflict(rec, item, strictRun = true) {
    if (rec.runId && item.runId && rec.runId !== item.runId) return true;
    if (strictRun && !rec.runId && item.runId) return true;
    if (rec.startedAtMs && item.startedAtMs && rec.startedAtMs !== item.startedAtMs) return true;
    if (rec.endedAtMs && item.endedAtMs && rec.endedAtMs !== item.endedAtMs) return true;
    if (rec.turnId && item.turnId && rec.turnId !== item.turnId) return true;
    return false;
  }
  function isIgnored(item, nowMs = Date.now()) {
    if (!isDefinitelyTerminalError(item, nowMs)) return false;
    const itemInst = normalizeTaskInstance(item, nowMs);
    let matchedKey = "";
    let matched = null;
    for (const [key2, entry] of records) {
      if (entry.hiddenUntilMs !== 0 || nowMs - entry.at > IGNORED_RETENTION_MS) continue;
      const rec = entry.inst;
      if (!sameScope(rec, itemInst)) continue;
      const anonymousRecord = !rec.runId && !rec.startedAtMs;
      if (anonymousRecord && (itemInst.runId || itemInst.startedAtMs)) continue;
      if (fieldConflict(rec, itemInst, true)) continue;
      matchedKey = key2;
      matched = entry;
      break;
    }
    if (!matched) return false;
    const mergedInst = mergeInstances(matched.inst, itemInst);
    const nextKey = taskInstanceKey(mergedInst, nowMs);
    if (nextKey !== matchedKey) {
      records.delete(matchedKey);
      records.set(nextKey, { ...matched, inst: mergedInst, boundFrom: matched.boundFrom || matchedKey });
      removedKeys.add(matchedKey);
      void persist(nowMs);
    }
    return true;
  }
  function isSnoozed(item, nowMs = Date.now()) {
    const key2 = taskInstanceKey(item, nowMs);
    const entry = records.get(key2);
    if (!entry) return false;
    if (entry.hiddenUntilMs > nowMs) return true;
    if (entry.hiddenUntilMs > 0) records.delete(key2);
    return false;
  }
  function firstSeenAt(item, nowMs = Date.now()) {
    const key2 = taskInstanceKey(item, nowMs);
    const existing = firstSeenMap.get(key2);
    if (existing && nowMs - existing <= IGNORED_RETENTION_MS) return existing;
    if (firstSeenMap.size >= 1024) firstSeenMap.delete(firstSeenMap.keys().next().value);
    firstSeenMap.set(key2, nowMs);
    return nowMs;
  }
  function markAutoHidden(item, nowMs = Date.now()) {
    if (disposed) return;
    const key2 = taskInstanceKey(item, nowMs);
    const existing = records.get(key2);
    if (existing && existing.hiddenUntilMs === 0) return;
    const inst = normalizeTaskInstance(item, nowMs);
    records.set(key2, { hiddenUntilMs: 0, at: nowMs, inst });
    void persist(nowMs);
  }
  function resetAnonymous(item, nowMs = Date.now()) {
    if (disposed) return;
    const target = normalizeTaskInstance(item, nowMs);
    if (target.runId || target.startedAtMs) return;
    let changed = false;
    for (const [key2, instKey] of [...firstSeenMap].map(([k]) => [k, taskInstanceOfKey(k)])) {
      if (instKey.sessionId === target.sessionId && instKey.agentId === target.agentId && instKey.taskId === target.taskId && !instKey.runId && !instKey.startedAtMs) {
        firstSeenMap.delete(key2);
        changed = true;
      }
    }
    for (const [key2, entry] of [...records]) {
      const rec = entry.inst;
      if (entry.hiddenUntilMs === 0 && !rec.runId && !rec.startedAtMs && rec.sessionId === target.sessionId && rec.agentId === target.agentId && rec.taskId === target.taskId) {
        records.delete(key2);
        removedKeys.add(key2);
        changed = true;
      }
    }
    if (changed) void persist(nowMs);
  }
  async function reload(nowMs = Date.now()) {
    if (disposed || typeof ctx?.storage?.get !== "function") return false;
    let raw;
    try {
      raw = await ctx.storage.get(STORAGE_IGNORED_ISSUES);
    } catch {
      loaded = true;
      return false;
    }
    if (disposed) return false;
    const before = stateSignature();
    const parsed = incomingEntries(raw, nowMs);
    if (!parsed.valid) onNotice?.("忽略记录格式异常，已安全重置。", "warning");
    mergeEntries(parsed.valid ? parsed.entries : [], nowMs);
    pruneExpired(nowMs);
    loaded = true;
    return before !== stateSignature();
  }
  async function dismissItems(items, nowMs = Date.now()) {
    if (disposed) return { count: 0, saved: false };
    let count = 0;
    for (const item of items || []) {
      if (!canDismissIssue(item, nowMs)) continue;
      const inst = normalizeTaskInstance(item, nowMs);
      const key2 = taskInstanceKey(inst, nowMs);
      records.set(key2, { hiddenUntilMs: 0, at: nowMs, inst });
      count += 1;
    }
    if (!count) return { count: 0, saved: true };
    const result = await persist(nowMs);
    return { count, saved: result.saved };
  }
  async function snoozeItem(item, nowMs = Date.now()) {
    if (disposed || !canSnoozeIssue(item, nowMs)) return { snoozed: false, saved: true };
    const inst = normalizeTaskInstance(item, nowMs);
    records.set(taskInstanceKey(inst, nowMs), { hiddenUntilMs: nowMs + SNOOZE_DURATION_MS, at: nowMs, inst });
    const result = await persist(nowMs);
    return { snoozed: true, saved: result.saved };
  }
  function nextExpiryMs(nowMs = Date.now()) {
    let min = 0;
    for (const entry of records.values()) {
      if (entry.hiddenUntilMs > nowMs && (!min || entry.hiddenUntilMs < min)) min = entry.hiddenUntilMs;
    }
    return min;
  }
  return {
    get loaded() {
      return loaded;
    },
    reload,
    isIgnored,
    isSnoozed,
    isHidden(item, nowMs = Date.now()) {
      return isIgnored(item, nowMs) || isSnoozed(item, nowMs);
    },
    nextExpiryMs,
    nextSnoozeExpiryMs: nextExpiryMs,
    firstSeenAt,
    markAutoHidden,
    resetAnonymous,
    dismissItems,
    snoozeItem,
    dispose() {
      disposed = true;
    }
  };
}

// plugins/build/shared/dom.js
function surfaceClasses(mapping, value) {
  const classes = String(value);
  const names = classes.split(/\s+/);
  const shared = names.map((name) => Object.hasOwn(mapping, name) ? mapping[name] : "").filter(Boolean);
  if (shared.some((name) => name.startsWith("ekdp-p-btn "))) {
    if (names.some((name) => /(?:^|--|is-)primary$/.test(name))) shared.push("ekdp-p-btn-primary");
    else if (names.some((name) => /(?:^|--|is-)danger$/.test(name))) shared.push("ekdp-p-btn-danger");
    else if (names.some((name) => /(?:^|--|is-)(?:ghost|quiet)$/.test(name))) shared.push("ekdp-p-btn-ghost");
  }
  return shared.length ? classes + " " + shared.join(" ") : classes;
}
function drawIcon(doc, paths, size, stroke = "1.9") {
  const create = (tag) => typeof doc.createElementNS === "function" ? doc.createElementNS("http://www.w3.org/2000/svg", tag) : doc.createElement(tag);
  const svg = create("svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", stroke);
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  for (const d of paths) {
    const path = create("path");
    path.setAttribute("d", d);
    if (typeof svg.append === "function") svg.append(path);
    else svg.appendChild(path);
  }
  return svg;
}
function styleRegistry(attribute, value, css) {
  const entries = /* @__PURE__ */ new Map();
  return {
    acquire(doc, targetEl = null) {
      const targetDoc = doc || targetEl?.ownerDocument || (typeof document !== "undefined" ? document : null);
      const rootNode = typeof targetEl?.getRootNode === "function" ? targetEl.getRootNode() : null;
      const isShadow = typeof ShadowRoot !== "undefined" && rootNode instanceof ShadowRoot;
      const container = isShadow ? rootNode : targetDoc?.head;
      if (!targetDoc || !container) return () => {
      };
      let entry = entries.get(container);
      if (!entry || !entry.style.isConnected) {
        const existing = container.querySelector?.(`style[${attribute}="${value}"]`);
        if (existing) existing.remove();
        const style = targetDoc.createElement("style");
        style.setAttribute(attribute, value);
        style.textContent = css;
        container.append(style);
        entry = { style, refs: 0 };
        entries.set(container, entry);
      }
      entry.refs += 1;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        const cur = entries.get(container);
        if (!cur || cur !== entry) return;
        cur.refs = Math.max(0, cur.refs - 1);
        if (cur.refs === 0) {
          cur.style.remove();
          entries.delete(container);
        }
      };
    },
    disposeAll() {
      for (const entry of entries.values()) {
        try {
          entry.style.remove();
        } catch {
        }
      }
      entries.clear();
    }
  };
}

// plugins/cockpit-src/src/styles/cockpit.css
var cockpit_default = '.ekdp-ck-root, .ekdp-ck-float { color: var(--ekdp-text); font-family: var(--ekdp-font-ui); font-size: 13px; line-height: 1.45; box-sizing: border-box; color-scheme: light; }\n.ekdp-ck-root *, .ekdp-ck-float * { box-sizing: border-box; }\n.ekdp-ck-root[data-ekdp-scheme="light"], .ekdp-ck-root[data-color-scheme="light"],\n.ekdp-ck-float[data-ekdp-scheme="light"], .ekdp-ck-float[data-color-scheme="light"] {\n  color-scheme: light;\n  --ekdp-bg: var(--color-bg, #ffffff);\n  --ekdp-bg-secondary: var(--color-bg-secondary, var(--panel, #f5f5f5));\n  --ekdp-surface: var(--color-surface, #ffffff);\n  --ekdp-surface-elevated: var(--color-surface-elevated, #ffffff);\n  --ekdp-text: var(--color-text, rgba(0, 0, 0, 0.9));\n  --ekdp-text-secondary: var(--color-text-secondary, #626262);\n  --ekdp-text-muted: var(--color-text-muted, #686868);\n  --ekdp-line: var(--color-line, rgba(0, 0, 0, 0.12));\n  --ekdp-border: var(--color-border, var(--color-line, rgba(0, 0, 0, 0.16)));\n  --ekdp-hover: var(--color-hover, rgba(0, 0, 0, 0.05));\n  --ekdp-active: var(--color-active, rgba(0, 0, 0, 0.09));\n  --ekdp-accent: var(--color-accent, var(--blue, #1783ff));\n  --ekdp-success: var(--color-success, #27865a);\n  --ekdp-warning: var(--color-warning, #b4761f);\n  --ekdp-danger: var(--color-danger, #c64b52);\n  --ekdp-shadow-sm: var(--shadow-sm, 0 1px 2px rgba(0, 0, 0, 0.06));\n  --ekdp-shadow-md: var(--shadow-md, 0 8px 24px rgba(0, 0, 0, 0.12));\n}\n.ekdp-ck-root[data-ekdp-scheme="dark"], .ekdp-ck-root[data-color-scheme="dark"],\n.ekdp-ck-float[data-ekdp-scheme="dark"], .ekdp-ck-float[data-color-scheme="dark"] {\n  color-scheme: dark;\n  --ekdp-bg: var(--color-bg, #121212);\n  --ekdp-bg-secondary: var(--color-bg-secondary, var(--panel2, #1a1a1a));\n  --ekdp-surface: var(--color-surface, var(--panel, #1b1b1b));\n  --ekdp-surface-elevated: var(--color-surface-elevated, #242424);\n  --ekdp-text: var(--color-text, rgba(255, 255, 255, 0.88));\n  --ekdp-text-secondary: var(--color-text-secondary, #b4b4b4);\n  --ekdp-text-muted: var(--color-text-muted, #8f8f8f);\n  --ekdp-line: var(--color-line, rgba(255, 255, 255, 0.12));\n  --ekdp-border: var(--color-border, var(--color-line, rgba(255, 255, 255, 0.16)));\n  --ekdp-hover: var(--color-hover, rgba(255, 255, 255, 0.06));\n  --ekdp-active: var(--color-active, rgba(255, 255, 255, 0.11));\n  --ekdp-accent: var(--color-accent, var(--blue, #1a88ff));\n  --ekdp-success: var(--color-success, #67ca8c);\n  --ekdp-warning: var(--color-warning, #e3b654);\n  --ekdp-danger: var(--color-danger, #ff8a8c);\n  --ekdp-shadow-sm: var(--shadow-sm, 0 1px 2px rgba(0, 0, 0, 0.28));\n  --ekdp-shadow-md: var(--shadow-md, 0 12px 32px rgba(0, 0, 0, 0.45));\n}\n.ekdp-ck-root { container-type: inline-size; display: flex; flex-direction: column; height: 100%; min-height: 0; min-width: 0; width: 100%; background: var(--ekdp-bg); overflow: hidden; }\n.ekdp-ck-inner { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; min-width: 0; width: 100%; max-width: 1040px; margin: 0 auto; }\n.ekdp-ck-root.is-compact .ekdp-ck-inner { max-width: none; }\n.ekdp-ck-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 16px; border-bottom: 1px solid var(--ekdp-line); background: var(--ekdp-bg); flex-shrink: 0; flex-wrap: wrap; }\n.ekdp-ck-root.is-compact .ekdp-ck-head { padding: 10px 12px; }\n.ekdp-ck-head-left { display: flex; align-items: center; gap: 8px; min-width: 0; }\n.ekdp-ck-title-icon { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: var(--ekdp-radius-sm); background: color-mix(in srgb, var(--ekdp-accent) 12%, transparent); color: var(--ekdp-accent); flex-shrink: 0; }\n.ekdp-ck-title-wrap { display: flex; flex-direction: column; min-width: 0; }\n.ekdp-ck-title-row { display: flex; align-items: center; gap: 8px; min-width: 0; }\n.ekdp-ck-title { color: var(--ekdp-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n.ekdp-ck-subtitle { margin: 0; font-size: 11.5px; color: var(--ekdp-text-muted); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n.ekdp-ck-head-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }\n.ekdp-ck-btn { display: inline-flex; align-items: center; justify-content: center; gap: 5px; min-height: 28px; padding: 0 10px; border-radius: var(--ekdp-radius-sm, 6px); border: 1px solid var(--ekdp-border); background: var(--ekdp-surface); color: var(--ekdp-text); font-family: var(--ekdp-font-ui); font-size: 12px; font-weight: 500; line-height: 1; white-space: nowrap; flex-shrink: 0; cursor: pointer; transition: background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease, opacity 0.12s ease; }\n.ekdp-ck-btn:hover:not(:disabled) { background: var(--ekdp-hover); border-color: color-mix(in srgb, var(--ekdp-text) 22%, transparent); }\n.ekdp-ck-btn:active:not(:disabled) { background: var(--ekdp-active); }\n.ekdp-ck-btn:disabled { opacity: 0.52; cursor: not-allowed; }\n.ekdp-ck-btn.is-xs { min-height: 24px; height: 24px; padding: 0 8px; font-size: 11.5px; border-radius: var(--ekdp-radius-sm, 6px); }\n.ekdp-ck-btn:focus-visible, .ekdp-ck-pill-btn:focus-visible, .ekdp-ck-icon-btn:focus-visible, .ekdp-ck-link-btn:focus-visible { outline: none; box-shadow: 0 0 0 2px color-mix(in srgb, var(--ekdp-accent) 45%, transparent); }\n.ekdp-ck-btn.is-primary { border-color: transparent; background: var(--ekdp-accent); color: #ffffff; }\n.ekdp-ck-btn.is-primary:hover:not(:disabled) { border-color: transparent; background: color-mix(in srgb, var(--ekdp-accent) 88%, #000000); color: #ffffff; }\n.ekdp-ck-btn.is-approve { border-color: transparent; background: var(--ekdp-success); color: #ffffff; }\n[data-ekdp-scheme="dark"] .ekdp-ck-btn.is-approve,\n[data-color-scheme="dark"] .ekdp-ck-btn.is-approve { background: #218358; color: #ffffff; }\n[data-ekdp-scheme="dark"] .ekdp-ck-btn.is-approve:hover:not(:disabled),\n[data-color-scheme="dark"] .ekdp-ck-btn.is-approve:hover:not(:disabled) { background: #269464; }\n.ekdp-ck-btn.is-danger { border-color: color-mix(in srgb, var(--ekdp-danger) 42%, transparent); background: color-mix(in srgb, var(--ekdp-danger) 10%, transparent); color: var(--ekdp-danger); }\n.ekdp-ck-btn.is-danger:hover:not(:disabled) { border-color: color-mix(in srgb, var(--ekdp-danger) 56%, transparent); background: color-mix(in srgb, var(--ekdp-danger) 18%, transparent); }\n.ekdp-ck-btn.is-danger-solid { border-color: transparent; background: var(--ekdp-danger); color: #ffffff; }\n.ekdp-ck-btn.is-danger-solid:hover:not(:disabled) { border-color: transparent; background: color-mix(in srgb, var(--ekdp-danger) 88%, #000000); }\n.ekdp-ck-btn.is-ghost { border-color: transparent; background: transparent; color: var(--ekdp-text-secondary); }\n.ekdp-ck-btn.is-ghost:hover:not(:disabled) { border-color: transparent; background: var(--ekdp-hover); color: var(--ekdp-text); }\n.ekdp-ck-btn.is-active { border-color: color-mix(in srgb, var(--ekdp-accent) 48%, transparent); background: color-mix(in srgb, var(--ekdp-accent) 12%, transparent); color: var(--ekdp-accent); }\n.ekdp-ck-icon-btn { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; padding: 0; flex-shrink: 0; }\n.ekdp-ck-link-btn { border: 0; padding: 0; background: transparent; color: var(--ekdp-accent); font-family: var(--ekdp-font-ui); font-size: 11.5px; cursor: pointer; text-decoration: none; white-space: nowrap; flex-shrink: 0; }\n.ekdp-ck-link-btn:hover { text-decoration: underline; }\n.ekdp-ck-triage { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; padding: 12px 16px 8px; flex-shrink: 0; }\n.ekdp-ck-root.is-compact .ekdp-ck-triage { padding: 10px 12px 6px; gap: 6px; }\n.ekdp-ck-pill-btn { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 11px; border-radius: var(--ekdp-radius-md); border: 1px solid var(--ekdp-line); background: var(--ekdp-bg-secondary); color: var(--ekdp-text); font-family: var(--ekdp-font-ui); cursor: pointer; text-align: left; transition: border-color 0.12s ease, background-color 0.12s ease; }\n.ekdp-ck-pill-btn:hover { background: var(--ekdp-hover); }\n.ekdp-ck-pill-btn[aria-pressed="true"] { border-color: var(--ekdp-accent); background: color-mix(in srgb, var(--ekdp-accent) 9%, var(--ekdp-surface)); }\n.ekdp-ck-pill-btn.tone-warning.has-items { border-color: color-mix(in srgb, var(--ekdp-warning) 52%, transparent); background: color-mix(in srgb, var(--ekdp-warning) 10%, var(--ekdp-surface)); }\n.ekdp-ck-pill-btn.tone-danger.has-items { border-color: color-mix(in srgb, var(--ekdp-danger) 50%, transparent); background: color-mix(in srgb, var(--ekdp-danger) 9%, var(--ekdp-surface)); }\n.ekdp-ck-pill-btn.tone-accent.has-items { border-color: color-mix(in srgb, var(--ekdp-accent) 44%, transparent); background: color-mix(in srgb, var(--ekdp-accent) 8%, var(--ekdp-surface)); }\n.ekdp-ck-pill-label { display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 500; color: var(--ekdp-text-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n.ekdp-ck-pill-count { font-size: 16px; font-weight: 600; font-variant-numeric: tabular-nums; line-height: 1; color: var(--ekdp-text); }\n.ekdp-ck-pill-btn.tone-warning.has-items .ekdp-ck-pill-count { color: var(--ekdp-warning); }\n.ekdp-ck-pill-btn.tone-danger.has-items .ekdp-ck-pill-count { color: var(--ekdp-danger); }\n.ekdp-ck-pill-btn.tone-accent.has-items .ekdp-ck-pill-count { color: var(--ekdp-accent); }\n.ekdp-ck-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--ekdp-text-muted); flex-shrink: 0; }\n.ekdp-ck-dot.is-warning { background: var(--ekdp-warning); }\n.ekdp-ck-dot.is-danger { background: var(--ekdp-danger); }\n.ekdp-ck-dot.is-accent { background: var(--ekdp-accent); }\n.ekdp-ck-dot.is-success { background: var(--ekdp-success); }\n.ekdp-ck-dot.is-live { animation: ekdp-ck-pulse 1.8s ease-in-out infinite; }\n@keyframes ekdp-ck-pulse {\n  0%, 100% { opacity: 1; }\n  50% { opacity: 0.35; }\n}\n.ekdp-ck-banners { display: flex; flex-direction: column; gap: 6px; padding: 0 16px 8px; flex-shrink: 0; }\n.ekdp-ck-banners:empty { display: none; }\n.ekdp-ck-root.is-compact .ekdp-ck-banners { padding: 0 12px 6px; }\n.ekdp-ck-banner { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 7px 10px; border-radius: var(--ekdp-radius-sm); border: 1px solid var(--ekdp-line); background: var(--ekdp-bg-secondary); color: var(--ekdp-text-secondary); font-size: 12px; }\n.ekdp-ck-banner.is-warning { border-color: color-mix(in srgb, var(--ekdp-warning) 44%, transparent); background: color-mix(in srgb, var(--ekdp-warning) 10%, var(--ekdp-surface)); color: var(--ekdp-warning); }\n.ekdp-ck-banner.is-danger { border-color: color-mix(in srgb, var(--ekdp-danger) 44%, transparent); background: color-mix(in srgb, var(--ekdp-danger) 10%, var(--ekdp-surface)); color: var(--ekdp-danger); }\n.ekdp-ck-banner.is-success { border-color: color-mix(in srgb, var(--ekdp-success) 42%, transparent); background: color-mix(in srgb, var(--ekdp-success) 10%, var(--ekdp-surface)); color: var(--ekdp-success); }\n.ekdp-ck-banner-text { min-width: 0; word-break: break-word; }\n.ekdp-ck-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 4px 16px 16px; display: flex; flex-direction: column; gap: 16px; }\n.ekdp-ck-root.is-compact .ekdp-ck-body { padding: 4px 12px 12px; gap: 12px; }\n.ekdp-ck-section { display: flex; flex-direction: column; gap: 8px; }\n.ekdp-ck-section-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }\n.ekdp-ck-section-title { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 12px; font-weight: 600; color: var(--ekdp-text-secondary); letter-spacing: 0.01em; }\n.ekdp-ck-section-count { font-variant-numeric: tabular-nums; font-size: 11px; font-weight: 600; padding: 1px 6px; border-radius: 999px; background: var(--ekdp-bg-secondary); border: 1px solid var(--ekdp-line); color: var(--ekdp-text-secondary); }\n.ekdp-ck-list { display: flex; flex-direction: column; gap: 8px; }\n.ekdp-ck-card { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; min-width: 0; }\n.ekdp-ck-card.is-approval { border-left-width: 3px; border-left-color: var(--ekdp-warning); background: color-mix(in srgb, var(--ekdp-warning) 3%, var(--ekdp-surface)); }\n.ekdp-ck-card.is-stalled { border-left-width: 3px; border-left-color: var(--ekdp-danger); background: color-mix(in srgb, var(--ekdp-danger) 3%, var(--ekdp-surface)); }\n.ekdp-ck-card.is-running { border-left-width: 3px; border-left-color: var(--ekdp-accent); }\n.ekdp-ck-card-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; min-width: 0; }\n.ekdp-ck-card-ident { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; flex: 1 1 auto; }\n.ekdp-ck-session-title { font-size: 13px; font-weight: 600; color: var(--ekdp-text); background: transparent; border: 0; padding: 0; text-align: left; cursor: pointer; min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.ekdp-ck-session-title:hover { color: var(--ekdp-accent); text-decoration: underline; }\n.ekdp-ck-badge { gap: 4px; border: 1px solid var(--ekdp-line); background: var(--ekdp-bg-secondary); color: var(--ekdp-text-secondary); max-width: 100%; overflow: hidden; text-overflow: ellipsis; }\n.ekdp-ck-badge.is-mono { font-family: var(--ekdp-font-mono); }\n.ekdp-ck-badge.is-tabular { font-variant-numeric: tabular-nums; }\n.ekdp-ck-badge.is-warning { border-color: color-mix(in srgb, var(--ekdp-warning) 44%, transparent); background: color-mix(in srgb, var(--ekdp-warning) 12%, transparent); color: var(--ekdp-warning); }\n.ekdp-ck-badge.is-danger { border-color: color-mix(in srgb, var(--ekdp-danger) 44%, transparent); background: color-mix(in srgb, var(--ekdp-danger) 12%, transparent); color: var(--ekdp-danger); }\n.ekdp-ck-badge.is-accent { border-color: color-mix(in srgb, var(--ekdp-accent) 44%, transparent); background: color-mix(in srgb, var(--ekdp-accent) 12%, transparent); color: var(--ekdp-accent); }\n.ekdp-ck-badge.is-success { border-color: color-mix(in srgb, var(--ekdp-success) 44%, transparent); background: color-mix(in srgb, var(--ekdp-success) 12%, transparent); color: var(--ekdp-success); }\n.ekdp-ck-timer { font-size: 11.5px; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--ekdp-text-secondary); white-space: nowrap; flex-shrink: 0; }\n.ekdp-ck-card.is-approval .ekdp-ck-timer { color: var(--ekdp-warning); }\n.ekdp-ck-card.is-stalled .ekdp-ck-timer { color: var(--ekdp-danger); }\n.ekdp-ck-detail-box { display: flex; flex-direction: column; gap: 4px; padding: 7px 9px; border-radius: var(--ekdp-radius-sm); border: 1px solid var(--ekdp-line); background: var(--ekdp-bg-secondary); min-width: 0; }\n.ekdp-ck-tool-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }\n.ekdp-ck-summary { margin: 0; font-family: var(--ekdp-font-mono); font-size: 11.5px; line-height: 1.45; color: var(--ekdp-text); white-space: pre-wrap; word-break: break-word; max-height: 76px; overflow: hidden; }\n.ekdp-ck-summary.is-expanded { max-height: 280px; overflow-y: auto; }\n.ekdp-ck-reason { margin: 0; font-size: 12px; color: var(--ekdp-text-secondary); word-break: break-word; }\n.ekdp-ck-meta-strip { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }\n.ekdp-ck-context-wrap { display: inline-flex; align-items: center; gap: 6px; }\n.ekdp-ck-context-bar { width: 52px; height: 4px; border-radius: 999px; background: var(--ekdp-line); overflow: hidden; flex-shrink: 0; }\n.ekdp-ck-context-fill { height: 100%; border-radius: 999px; background: var(--ekdp-accent); }\n.ekdp-ck-context-fill.is-warn { background: var(--ekdp-warning); }\n.ekdp-ck-context-fill.is-high { background: var(--ekdp-danger); }\n.ekdp-ck-subtasks { display: flex; flex-direction: column; gap: 5px; padding-top: 2px; }\n.ekdp-ck-subtask-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 5px 8px; border-radius: var(--ekdp-radius-sm); border: 1px solid var(--ekdp-line); background: var(--ekdp-bg-secondary); min-width: 0; }\n.ekdp-ck-subtask-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 auto; }\n.ekdp-ck-subtask-title { font-size: 11.5px; font-weight: 500; color: var(--ekdp-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.ekdp-ck-subtask-meta { font-size: 11px; color: var(--ekdp-text-muted); font-variant-numeric: tabular-nums; }\n.ekdp-ck-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }\n.ekdp-ck-card-error { margin: 0; font-size: 11.5px; color: var(--ekdp-danger); word-break: break-word; }\n.ekdp-ck-state { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 28px 18px; border-radius: var(--ekdp-radius-md); border: 1px dashed var(--ekdp-border); background: var(--ekdp-bg-secondary); text-align: center; }\n.ekdp-ck-state-title { margin: 0; font-size: 13.5px; font-weight: 600; color: var(--ekdp-text); }\n.ekdp-ck-state-desc { margin: 0; font-size: 12px; color: var(--ekdp-text-muted); font-variant-numeric: tabular-nums; max-width: 420px; }\n.ekdp-ck-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 16px; border-top: 1px solid var(--ekdp-line); background: var(--ekdp-bg); color: var(--ekdp-text-muted); font-size: 11.5px; font-variant-numeric: tabular-nums; flex-shrink: 0; flex-wrap: wrap; }\n.ekdp-ck-root.is-compact .ekdp-ck-foot { padding: 7px 12px; }\n.ekdp-ck-root.is-hud { container-type: inline-size; display: flex; flex-direction: column; background: var(--ekdp-surface); height: 100%; min-height: 0; overflow: hidden; border: 1px solid var(--ekdp-border); }\n.ekdp-ck-root.is-hud.is-collapsed { justify-content: center; align-items: stretch; -webkit-app-region: drag; }\n.ekdp-ck-root.is-hud.is-collapsed.is-collapsed-compact { padding: 0; background: var(--ekdp-bg-secondary); border-radius: 10px; }\n.ekdp-ck-root.is-hud.is-collapsed.is-collapsed-centered { padding: 8px; background: var(--ekdp-bg-secondary); }\n.ekdp-ck-hud-bar { display: flex; align-items: center; justify-content: space-between; gap: 6px; height: 40px; min-height: 38px; padding: 0 8px; border-bottom: 1px solid var(--ekdp-line); background: var(--ekdp-bg-secondary); -webkit-app-region: drag; user-select: none; flex-shrink: 0; min-width: 0; flex-wrap: nowrap; }\n.ekdp-ck-root.is-hud.is-collapsed.is-collapsed-compact .ekdp-ck-hud-bar { height: 100%; border-bottom: 0; background: transparent; }\n.ekdp-ck-root.is-hud.is-collapsed.is-collapsed-centered .ekdp-ck-hud-bar { height: 40px; border: 1px solid var(--ekdp-border); border-radius: 10px; background: var(--ekdp-surface-elevated); box-shadow: var(--ekdp-shadow-sm); }\n.ekdp-ck-hud-left { display: flex; align-items: center; gap: 6px; flex: 0 0 auto; min-width: 0; }\n.ekdp-ck-hud-calm-tag { font-size: 11px; font-weight: 500; color: var(--ekdp-text-muted); white-space: nowrap; flex-shrink: 0; }\n.ekdp-ck-hud-calm-tag.is-danger { color: var(--ekdp-danger); }\n.ekdp-ck-hud-grip { flex: 1 1 16px; min-width: 16px; height: 100%; -webkit-app-region: drag; }\n.ekdp-ck-hud-nodrag { -webkit-app-region: no-drag; }\n.ekdp-ck-hud-pills { display: flex; align-items: center; gap: 4px; -webkit-app-region: no-drag; flex: 0 1 auto; min-width: 0; flex-wrap: nowrap; overflow: hidden; }\n.ekdp-ck-hud-pill { display: inline-flex; align-items: center; justify-content: center; gap: 4px; height: 24px; padding: 0 7px; border-radius: 999px; border: 1px solid var(--ekdp-line); background: var(--ekdp-surface); color: var(--ekdp-text-secondary); font-family: var(--ekdp-font-ui); font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; flex-shrink: 0; cursor: pointer; -webkit-app-region: no-drag; transition: border-color 0.12s ease, background-color 0.12s ease, box-shadow 0.12s ease, color 0.12s ease; }\n.ekdp-ck-hud-pill.is-calm { background: transparent; color: var(--ekdp-text-muted); border-color: color-mix(in srgb, var(--ekdp-line) 80%, transparent); font-weight: 500; }\n.ekdp-ck-hud-pill:hover { background: var(--ekdp-hover); color: var(--ekdp-text); }\n.ekdp-ck-hud-pill.is-warning { border-color: color-mix(in srgb, var(--ekdp-warning) 52%, transparent); background: color-mix(in srgb, var(--ekdp-warning) 14%, var(--ekdp-surface)); color: var(--ekdp-warning); }\n.ekdp-ck-hud-pill.is-danger { border-color: color-mix(in srgb, var(--ekdp-danger) 50%, transparent); background: color-mix(in srgb, var(--ekdp-danger) 14%, var(--ekdp-surface)); color: var(--ekdp-danger); }\n.ekdp-ck-hud-pill.is-accent { border-color: color-mix(in srgb, var(--ekdp-accent) 46%, transparent); background: color-mix(in srgb, var(--ekdp-accent) 12%, var(--ekdp-surface)); color: var(--ekdp-accent); }\n.ekdp-ck-hud-pill.is-selected { border-color: var(--ekdp-accent); box-shadow: 0 0 0 1px var(--ekdp-accent); color: var(--ekdp-accent); }\n.ekdp-ck-hud-pill.is-warning.is-selected { border-color: var(--ekdp-warning); box-shadow: 0 0 0 1px var(--ekdp-warning); color: var(--ekdp-warning); }\n.ekdp-ck-hud-pill.is-danger.is-selected { border-color: var(--ekdp-danger); box-shadow: 0 0 0 1px var(--ekdp-danger); color: var(--ekdp-danger); }\n.ekdp-ck-hud-pill.is-accent.is-selected { border-color: var(--ekdp-accent); box-shadow: 0 0 0 1px var(--ekdp-accent); color: var(--ekdp-accent); }\n.ekdp-ck-hud-controls { display: flex; align-items: center; gap: 2px; -webkit-app-region: no-drag; flex: 0 0 auto; flex-shrink: 0; flex-wrap: nowrap; }\n.ekdp-ck-hud-icon-btn { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border-radius: 6px; border: 1px solid transparent; background: transparent; color: var(--ekdp-text-secondary); cursor: pointer; flex-shrink: 0; -webkit-app-region: no-drag; transition: background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease; }\n.ekdp-ck-hud-icon-btn:hover:not(:disabled) { background: var(--ekdp-hover); color: var(--ekdp-text); }\n.ekdp-ck-hud-icon-btn:disabled { opacity: 0.45; cursor: default; }\n.ekdp-ck-hud-pin.is-pinned { color: var(--ekdp-accent); background: color-mix(in srgb, var(--ekdp-accent) 14%, transparent); border-color: color-mix(in srgb, var(--ekdp-accent) 40%, transparent); }\n.ekdp-ck-hud-icon-btn:focus-visible, .ekdp-ck-hud-pill:focus-visible, .ekdp-ck-hud-empty-filter:focus-visible { outline: none; box-shadow: 0 0 0 2px color-mix(in srgb, var(--ekdp-accent) 45%, transparent); }\n.ekdp-ck-hud-body { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; overflow-y: auto; overflow-x: hidden; scroll-behavior: smooth; -webkit-app-region: no-drag; scrollbar-width: thin; scrollbar-color: var(--ekdp-border) transparent; transition: opacity 120ms ease, transform 120ms ease; }\n.ekdp-ck-hud-body.is-entering { opacity: 0.92; transform: translateY(-2px); }\n.ekdp-ck-hud-batch-bar { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 3px 6px; border-radius: 6px; border: 1px solid var(--ekdp-line); background: var(--ekdp-bg-secondary); font-size: 11px; color: var(--ekdp-text-secondary); flex-shrink: 0; }\n.ekdp-ck-hud-btn-nodrag { -webkit-app-region: no-drag; }\n.ekdp-ck-hud-body::-webkit-scrollbar { width: 5px; height: 5px; }\n.ekdp-ck-hud-body::-webkit-scrollbar-track { background: transparent; }\n.ekdp-ck-hud-body::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--ekdp-text-muted) 42%, transparent); border-radius: 999px; }\n.ekdp-ck-hud-body::-webkit-scrollbar-thumb:hover { background: color-mix(in srgb, var(--ekdp-text-muted) 68%, transparent); }\n.ekdp-ck-hud-content { display: flex; flex-direction: column; justify-content: flex-start; gap: 6px; padding: 6px 8px; flex-shrink: 0; min-width: 0; }\n.ekdp-ck-hud-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; min-height: 48px; padding: 6px 9px; border-radius: 8px; border: 1px solid var(--ekdp-line); border-left-width: 3px; background: var(--ekdp-bg-secondary); cursor: pointer; transition: background-color 0.12s ease, border-color 0.12s ease; flex-shrink: 0; }\n.ekdp-ck-hud-item:hover { background: var(--ekdp-hover); }\n.ekdp-ck-hud-item.is-approval { border-left-color: var(--ekdp-warning); background: color-mix(in srgb, var(--ekdp-warning) 5%, var(--ekdp-surface)); }\n.ekdp-ck-hud-item.is-approval:hover { background: color-mix(in srgb, var(--ekdp-warning) 10%, var(--ekdp-surface)); }\n.ekdp-ck-hud-item.is-stalled { border-left-color: var(--ekdp-danger); background: color-mix(in srgb, var(--ekdp-danger) 5%, var(--ekdp-surface)); }\n.ekdp-ck-hud-item.is-stalled:hover { background: color-mix(in srgb, var(--ekdp-danger) 10%, var(--ekdp-surface)); }\n.ekdp-ck-hud-item.is-running { border-left-color: var(--ekdp-accent); }\n.ekdp-ck-hud-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; }\n.ekdp-ck-hud-info { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 auto; }\n.ekdp-ck-hud-title-line { display: flex; align-items: center; gap: 5px; min-width: 0; flex-wrap: nowrap; }\n.ekdp-ck-hud-item.is-running .ekdp-ck-hud-title-line:has(.ekdp-ck-badge + .ekdp-ck-badge) { flex-wrap: wrap; row-gap: 2px; }\n.ekdp-ck-hud-item.is-running .ekdp-ck-badge + .ekdp-ck-badge + .ekdp-ck-hud-session { flex: 1 1 6em; }\n.ekdp-ck-hud-title-line > .ekdp-ck-badge { flex-shrink: 0; white-space: nowrap; }\n.ekdp-ck-hud-session { font-size: 12px; font-weight: 600; color: var(--ekdp-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; flex: 0 1 auto; }\n.ekdp-ck-hud-snippet { font-family: var(--ekdp-font-mono); font-size: 11px; color: var(--ekdp-text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.ekdp-ck-hud-snippet.is-error { font-family: var(--ekdp-font-ui); color: var(--ekdp-danger); }\n.ekdp-ck-hud-btns { display: flex; align-items: center; gap: 4px; flex-shrink: 0; flex-wrap: nowrap; }\n.ekdp-ck-hud-calm { font-size: 12px; color: var(--ekdp-text-muted); display: flex; align-items: center; gap: 6px; padding: 6px 4px; min-height: 28px; }\n.ekdp-ck-hud-empty-filter { display: flex; align-items: center; justify-content: center; width: 100%; padding: 8px 10px; border-radius: 8px; border: 1px dashed var(--ekdp-line); background: transparent; color: var(--ekdp-text-muted); font-family: var(--ekdp-font-ui); font-size: 11.5px; cursor: pointer; transition: background-color 0.12s ease, color 0.12s ease; }\n.ekdp-ck-hud-empty-filter:hover { background: var(--ekdp-hover); color: var(--ekdp-accent); }\n.ekdp-ck-hud-notice { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 4px 8px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--ekdp-accent) 32%, transparent); background: color-mix(in srgb, var(--ekdp-accent) 8%, var(--ekdp-surface)); color: var(--ekdp-text-secondary); font-size: 11px; flex-shrink: 0; }\n.ekdp-ck-hud-notice > span { min-width: 0; overflow-wrap: anywhere; }\n.ekdp-ck-float { position: fixed; right: 16px; bottom: 16px; z-index: 9300; pointer-events: auto; max-width: min(440px, calc(100vw - 32px)); }\n.ekdp-ck-float-card { display: flex; flex-direction: column; border-radius: var(--ekdp-radius-lg); border: 1px solid var(--ekdp-border); background: var(--ekdp-surface-elevated); box-shadow: var(--ekdp-shadow-md); overflow: hidden; }\n.ekdp-ck-float-bar { display: flex; align-items: center; justify-content: space-between; gap: 6px; min-height: 40px; padding: 6px 8px; background: var(--ekdp-bg-secondary); flex-wrap: nowrap; }\n.ekdp-ck-float-card.is-expanded .ekdp-ck-float-bar { border-bottom: 1px solid var(--ekdp-line); }\n.ekdp-ck-float-left { display: flex; align-items: center; gap: 6px; min-width: 0; flex: 1 1 auto; }\n.ekdp-ck-float-body { display: flex; flex-direction: column; gap: 6px; padding: 8px; background: var(--ekdp-surface); max-height: 280px; overflow-y: auto; scroll-behavior: smooth; }\n.ekdp-ck-float-mode-note { font-size: 11px; color: var(--ekdp-text-muted); display: flex; align-items: center; justify-content: space-between; gap: 8px; }\n.ekdp-ck-filter-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 10px; border-radius: var(--ekdp-radius-sm); border: 1px solid color-mix(in srgb, var(--ekdp-accent) 28%, var(--ekdp-line)); background: color-mix(in srgb, var(--ekdp-accent) 7%, var(--ekdp-surface)); font-size: 12px; color: var(--ekdp-text-secondary); }\n.ekdp-ck-recent-list { display: flex; flex-direction: column; gap: 6px; }\n.ekdp-ck-recent-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 11px; border-radius: var(--ekdp-radius-md); border: 1px solid var(--ekdp-line); background: var(--ekdp-surface); cursor: pointer; text-align: left; width: 100%; font-family: var(--ekdp-font-ui); transition: background-color 0.12s ease, border-color 0.12s ease; }\n.ekdp-ck-recent-row:hover { background: var(--ekdp-hover); border-color: var(--ekdp-border); }\n.ekdp-ck-recent-row:focus-visible { outline: none; box-shadow: 0 0 0 2px color-mix(in srgb, var(--ekdp-accent) 45%, transparent); }\n.ekdp-ck-recent-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 auto; }\n.ekdp-ck-recent-title { font-size: 12.5px; font-weight: 600; color: var(--ekdp-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.ekdp-ck-recent-meta { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 11.5px; color: var(--ekdp-text-muted); font-variant-numeric: tabular-nums; }\n.ekdp-ck-state-actions { display: flex; align-items: center; justify-content: center; gap: 8px; flex-wrap: wrap; margin-top: 4px; }\n/* Keep the close target fixed as counters grow. An expanded four-counter\n   row shares its width with two additional toolbar buttons. */\n.ekdp-ck-root.is-expanded .ekdp-ck-hud-bar:has([data-ekdp-hud-filter="suspected"]) { gap: 4px; }\n.ekdp-ck-root.is-expanded .ekdp-ck-hud-pills:has([data-ekdp-hud-filter="suspected"]) { gap: 2px; }\n.ekdp-ck-root.is-expanded .ekdp-ck-hud-pills:has([data-ekdp-hud-filter="suspected"]) .ekdp-ck-hud-pill { padding-inline: 3px; font-size: 10.5px; }\n@container (max-width: 360px) {\n  .ekdp-ck-hud-pill { padding: 0 6px; font-size: 10.5px; }\n}\n@container (max-width: 332px) {\n  .ekdp-ck-hud-bar { padding: 0 8px; gap: 4px; }\n  .ekdp-ck-hud-pills { gap: 3px; }\n  .ekdp-ck-hud-pill { padding: 0 5px; height: 22px; }\n  .ekdp-ck-hud-pills:has([data-ekdp-hud-filter="suspected"]) .ekdp-ck-hud-pill { padding-inline: 4px; }\n  .ekdp-ck-hud-controls { gap: 1px; }\n  .ekdp-ck-hud-open-secondary { display: none; }\n}\n@container (max-width: 440px) {\n  .ekdp-ck-triage { grid-template-columns: repeat(3, minmax(0, 1fr)); }\n  .ekdp-ck-pill-btn { padding: 7px 8px; flex-direction: column; align-items: flex-start; gap: 4px; }\n  .ekdp-ck-card-top { flex-direction: column; gap: 4px; }\n}\n@media (prefers-reduced-motion: reduce) {\n  .ekdp-ck-dot.is-live { animation: none; }\n  .ekdp-ck-hud-body, .ekdp-ck-float-body { scroll-behavior: auto; transition: none; }\n  .ekdp-ck-hud-body.is-entering { opacity: 1; transform: none; }\n  .ekdp-ck-btn, .ekdp-ck-pill-btn, .ekdp-ck-icon-btn, .ekdp-ck-hud-icon-btn, .ekdp-ck-hud-pill { transition: none; }\n}\n\n.ekdp-ck-subtitle { white-space: normal; max-width: 62ch; }\n.ekdp-ck-triage.has-concerns { grid-template-columns: repeat(4, minmax(0, 1fr)); }\n.ekdp-ck-card.is-suspected, .ekdp-ck-hud-item.is-suspected {\n  border-color: color-mix(in srgb, var(--ekdp-warning) 52%, var(--ekdp-line));\n  background: color-mix(in srgb, var(--ekdp-warning) 7%, var(--ekdp-surface));\n}\n.ekdp-ck-hud-item.is-suspected .ekdp-ck-timer { color: var(--ekdp-warning); }\n@container (max-width: 440px) {\n  .ekdp-ck-triage.has-concerns { grid-template-columns: repeat(2, minmax(0, 1fr)); }\n}\n.ekdp-ck-away { display: flex; flex-direction: column; gap: 4px; padding: 6px 8px; border-radius: var(--ekdp-radius-sm, 6px); border: 1px solid var(--ekdp-line); border-left: 3px solid var(--ekdp-warning); background: color-mix(in srgb, var(--ekdp-warning) 5%, var(--ekdp-bg-secondary)); min-width: 0; }\n.ekdp-ck-away-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; min-width: 0; }\n.ekdp-ck-away-title { font-size: 11.5px; font-weight: 600; color: var(--ekdp-text); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.ekdp-ck-away-list { display: flex; flex-direction: column; gap: 2px; max-height: 112px; overflow-y: auto; min-width: 0; }\n.ekdp-ck-away-row { display: flex; align-items: center; gap: 6px; width: 100%; padding: 3px 4px; border: 0; border-radius: 4px; background: transparent; color: var(--ekdp-text); font-family: var(--ekdp-font-ui); font-size: 11.5px; text-align: left; cursor: pointer; min-width: 0; transition: background-color 0.12s ease; }\n.ekdp-ck-away-row:hover:not(:disabled) { background: var(--ekdp-hover); }\n.ekdp-ck-away-row:disabled { opacity: 0.56; cursor: default; }\n.ekdp-ck-away-row:focus-visible, .ekdp-ck-hold-session:focus-visible { outline: none; box-shadow: 0 0 0 2px color-mix(in srgb, var(--ekdp-accent) 45%, transparent); }\n.ekdp-ck-away-row-title { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.ekdp-ck-away-row-title.is-mono, .ekdp-ck-hold-session.is-mono { font-family: var(--ekdp-font-mono); }\n.ekdp-ck-away-note { margin: 0; font-size: 11px; color: var(--ekdp-text-muted); }\n.ekdp-ck-verify { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 6px; padding: 4px 7px; border-radius: var(--ekdp-radius-sm, 6px); border: 1px solid var(--ekdp-line); background: var(--ekdp-bg-secondary); font-size: 11px; color: var(--ekdp-text-secondary); min-width: 0; }\n.ekdp-ck-verify.is-success { border-color: color-mix(in srgb, var(--ekdp-success) 38%, var(--ekdp-line)); }\n.ekdp-ck-verify.is-danger { border-color: color-mix(in srgb, var(--ekdp-danger) 40%, var(--ekdp-line)); }\n.ekdp-ck-verify-label { font-family: var(--ekdp-font-mono); color: var(--ekdp-text); min-width: 0; overflow-wrap: anywhere; }\n.ekdp-ck-verify-note { font-size: 10.5px; color: var(--ekdp-text-muted); }\n.ekdp-ck-hold-confirm { display: flex; flex-direction: column; gap: 5px; padding: 6px 8px; border-radius: var(--ekdp-radius-sm, 6px); border: 1px solid color-mix(in srgb, var(--ekdp-warning) 44%, var(--ekdp-line)); background: color-mix(in srgb, var(--ekdp-warning) 6%, var(--ekdp-bg-secondary)); min-width: 0; }\n.ekdp-ck-hold-confirm-text { margin: 0; font-size: 11px; line-height: 1.4; color: var(--ekdp-text-secondary); overflow-wrap: anywhere; }\n.ekdp-ck-holds { border-top: 1px solid var(--ekdp-line); padding-top: 10px; }\n.ekdp-ck-hold-list { display: flex; flex-direction: column; border: 1px solid var(--ekdp-line); border-radius: var(--ekdp-radius-sm, 6px); background: var(--ekdp-surface); overflow: hidden; }\n.ekdp-ck-hold-item { display: flex; flex-direction: column; gap: 5px; padding: 6px 8px; min-width: 0; }\n.ekdp-ck-hold-item + .ekdp-ck-hold-item { border-top: 1px solid var(--ekdp-line); }\n.ekdp-ck-hold-row { display: flex; align-items: center; justify-content: space-between; gap: 6px; min-width: 0; }\n.ekdp-ck-hold-ident { display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1 1 auto; }\n.ekdp-ck-hold-session { border: 0; padding: 0; background: transparent; color: var(--ekdp-text); font-family: var(--ekdp-font-ui); font-size: 12px; font-weight: 500; text-align: left; cursor: pointer; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.ekdp-ck-hold-session:hover:not(:disabled) { color: var(--ekdp-accent); text-decoration: underline; }\n.ekdp-ck-hold-session:disabled { opacity: 0.56; cursor: default; }\n.ekdp-ck-hold-meta { font-size: 11px; color: var(--ekdp-text-muted); font-variant-numeric: tabular-nums; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n@media (prefers-reduced-motion: reduce) {\n  .ekdp-ck-away-row { transition: none; }\n}\n.ekdp-ck-schedule-banner { align-items: flex-start; line-height: 1.4; }\n.ekdp-ck-schedule-counts { font-weight: 600; font-variant-numeric: tabular-nums; }\n\n/* 任务主区和右栏使用设置分组。保留悬浮窗及 HUD 的独立尺寸。 */\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-title-row { flex-wrap: wrap; }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-btn { min-height: 32px; padding: 0 10px; border-radius: var(--radius-button, 10px); border-color: transparent; font-size: var(--ekdp-text-md); font-weight: 500; }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-btn.is-xs { min-height: 26px; height: 26px; padding: 0 10px; border-radius: 8px; font-size: 12px; }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-btn:not(:is(.is-primary,.is-approve,.is-danger,.is-danger-solid,.is-ghost,.is-active)) { background: var(--ekdp-hover); border-color: transparent; color: var(--ekdp-text); }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-btn:not(:is(.is-primary,.is-approve,.is-danger,.is-danger-solid,.is-ghost,.is-active)):hover:not(:disabled) { background: var(--ekdp-active); border-color: transparent; }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-btn:not(:is(.is-primary,.is-approve,.is-danger,.is-danger-solid,.is-ghost,.is-active)):active:not(:disabled) { background: color-mix(in srgb, var(--ekdp-text) 14%, transparent); }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-btn.is-danger { border-color: transparent; background: color-mix(in srgb, var(--ekdp-danger) 12%, transparent); }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-btn.is-danger:hover:not(:disabled) { border-color: transparent; background: color-mix(in srgb, var(--ekdp-danger) 18%, transparent); }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-btn.is-active { border-color: transparent; background: color-mix(in srgb, var(--ekdp-accent) 14%, transparent); }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-icon-btn { border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--ekdp-text-secondary); cursor: pointer; }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-icon-btn:hover:not(:disabled) { background: var(--ekdp-hover); color: var(--ekdp-text); }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-icon-btn:disabled { opacity: 0.52; cursor: not-allowed; }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-triage { margin: 10px 16px 6px; padding: 2px; gap: 2px; border: 1px solid var(--ekdp-line); border-radius: 8px; background: var(--ekdp-bg); }\n.ekdp-ck-root.is-compact:not(.is-hud) .ekdp-ck-triage { margin: 8px 12px 6px; padding: 2px; gap: 2px; }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-pill-btn { min-height: 28px; padding: 4px 12px; border: 1px solid transparent; border-radius: 6px; background: transparent; color: var(--ekdp-text-secondary); font-size: 13px; font-weight: 500; gap: 6px; min-width: 0; }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-pill-btn:hover:not(:disabled) { background: var(--ekdp-hover); color: var(--ekdp-text); }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-pill-btn:disabled { opacity: 0.52; cursor: not-allowed; }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-pill-btn.tone-warning.has-items:not([aria-pressed="true"]):not(:hover),\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-pill-btn.tone-danger.has-items:not([aria-pressed="true"]):not(:hover),\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-pill-btn.tone-accent.has-items:not([aria-pressed="true"]):not(:hover) { border-color: transparent; background: transparent; }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-pill-btn[aria-pressed="true"] { border-color: transparent; background: var(--color-surface-raised, var(--ekdp-active)); box-shadow: var(--ekdp-shadow-sm); color: var(--ekdp-text); font-size: 13px; font-weight: 500; }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-pill-btn[aria-pressed="true"]:hover:not(:disabled) { background: var(--color-surface-raised, var(--ekdp-active)); }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-pill-btn[aria-pressed="true"]:focus-visible { box-shadow: 0 0 0 2px color-mix(in srgb, var(--ekdp-accent) 45%, transparent); }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-pill-label { font-size: 13px; font-weight: 500; color: inherit; min-width: 0; max-width: 100%; }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-pill-count { font-size: 13px; font-weight: 600; line-height: 1.2; }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-banner { border: 0; border-radius: 10px; }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-filter-bar { border: 0; border-radius: 10px; background: color-mix(in srgb, var(--ekdp-accent) 8%, var(--ekdp-surface)); flex-wrap: wrap; }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-section-count { border: 0; background: var(--ekdp-hover); }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-list,\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-recent-list,\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-hold-list { gap: 0; flex-shrink: 0; border: 0; border-radius: var(--radius-xl, 16px); background: var(--ekdp-surface); overflow: clip; }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-card { padding: 12px 14px; border: 0; border-radius: 0; background: transparent; box-shadow: none; }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-card + .ekdp-ck-card { border-top: 1px solid var(--ekdp-line); }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-card.is-approval { background: color-mix(in srgb, var(--ekdp-warning) 4%, transparent); box-shadow: inset 2px 0 0 var(--ekdp-warning); }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-card.is-stalled { background: color-mix(in srgb, var(--ekdp-danger) 4%, transparent); box-shadow: inset 2px 0 0 var(--ekdp-danger); }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-card.is-suspected { background: color-mix(in srgb, var(--ekdp-warning) 5%, transparent); box-shadow: inset 2px 0 0 var(--ekdp-warning); }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-card.is-running { box-shadow: inset 2px 0 0 var(--ekdp-accent); }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-badge { border-color: transparent; background: var(--ekdp-hover); }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-badge.is-warning { border-color: transparent; background: color-mix(in srgb, var(--ekdp-warning) 12%, transparent); }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-badge.is-danger { border-color: transparent; background: color-mix(in srgb, var(--ekdp-danger) 12%, transparent); }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-badge.is-accent { border-color: transparent; background: color-mix(in srgb, var(--ekdp-accent) 12%, transparent); }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-badge.is-success { border-color: transparent; background: color-mix(in srgb, var(--ekdp-success) 12%, transparent); }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-detail-box { border: 0; border-radius: 10px; padding: 8px 10px; }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-subtasks { gap: 0; padding-top: 0; border-radius: 10px; background: var(--ekdp-bg-secondary); overflow: hidden; }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-subtask-row { border: 0; border-radius: 0; background: transparent; padding: 7px 10px; flex-wrap: wrap; }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-subtask-row + .ekdp-ck-subtask-row { border-top: 1px solid var(--ekdp-line); }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-verify { border: 0; border-radius: 8px; padding: 5px 8px; }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-verify.is-success { background: color-mix(in srgb, var(--ekdp-success) 8%, var(--ekdp-bg-secondary)); }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-verify.is-danger { background: color-mix(in srgb, var(--ekdp-danger) 8%, var(--ekdp-bg-secondary)); }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-hold-confirm { border: 0; border-radius: 10px; padding: 8px 10px; background: color-mix(in srgb, var(--ekdp-warning) 8%, var(--ekdp-bg-secondary)); }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-away { border: 0; border-radius: var(--radius-xl, 16px); padding: 10px 14px; background: var(--ekdp-surface); box-shadow: inset 2px 0 0 var(--ekdp-warning); }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-state { border: 0; border-radius: var(--radius-xl, 16px); background: var(--ekdp-surface); }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-recent-row { border: 0; border-radius: 0; padding: 10px 14px; background: transparent; }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-recent-row + .ekdp-ck-recent-row { border-top: 1px solid var(--ekdp-line); }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-recent-row:hover { background: var(--ekdp-hover); }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-holds { border-top: 0; padding-top: 4px; }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-hold-item { padding: 10px 14px; gap: 6px; }\n.ekdp-ck-root:not(.is-hud) .ekdp-ck-hold-row { flex-wrap: wrap; }\n@container (max-width: 440px) {\n  .ekdp-ck-root:not(.is-hud) .ekdp-ck-triage { grid-template-columns: repeat(3, minmax(0, 1fr)); }\n  .ekdp-ck-root:not(.is-hud) .ekdp-ck-triage.has-concerns { grid-template-columns: repeat(2, minmax(0, 1fr)); }\n  .ekdp-ck-root:not(.is-hud) .ekdp-ck-pill-btn { padding: 5px 8px; flex-direction: column; align-items: flex-start; gap: 2px; }\n  .ekdp-ck-root:not(.is-hud) .ekdp-ck-pill-label { font-size: 12px; gap: 4px; }\n  .ekdp-ck-root:not(.is-hud) .ekdp-ck-pill-count { font-size: 13px; }\n  .ekdp-ck-root:not(.is-hud) .ekdp-ck-card { padding: 10px 12px; }\n  .ekdp-ck-root:not(.is-hud) .ekdp-ck-recent-row { padding: 9px 12px; }\n  .ekdp-ck-root:not(.is-hud) .ekdp-ck-hold-item { padding: 9px 12px; }\n}\n@media (prefers-reduced-motion: reduce) {\n  .ekdp-ck-root:not(.is-hud) .ekdp-ck-recent-row { transition: none; }\n}\n';

// plugins/cockpit-src/src/services/hud-bridge.js
var HUD_EXPANDED_WIDTH = 376;
var HUD_COLLAPSED_WIDTH = 272;
var HUD_COLLAPSED_SUSPECTED_WIDTH = 324;
var HUD_COLLAPSED_DISCONNECTED_WIDTH = 208;
var HUD_COMPACT_HEIGHT = 40;
var HUD_LEGACY_MIN_HEIGHT = 84;
var HUD_COMPACT_EXPANDED_MIN_HEIGHT = 80;
var HUD_EXPANDED_MAX_HEIGHT = 380;
var HUD_MAX_VISIBLE_CARDS = 4;
var HUD_RESIZE_EPSILON_PX = 2;
var HUD_RESIZE_DEBOUNCE_MS = 60;
var HUD_CONTENT_PADDING_Y = 6;
var HUD_CONTENT_GAP = 6;
function hasHostFeature(ctx, feature) {
  return Array.isArray(ctx?.host?.features) && ctx.host.features.includes(feature);
}
function resolveCollapsedLayoutMode({ supportsCompact = false, actualHeight = 0 } = {}) {
  if (!supportsCompact) return "centered";
  if (Number.isFinite(actualHeight) && actualHeight > HUD_COMPACT_HEIGHT + 4) {
    return "centered";
  }
  return "compact";
}
function safeGetComputedStyle(el2) {
  if (!el2 || typeof globalThis.getComputedStyle !== "function") return null;
  try {
    return globalThis.getComputedStyle(el2);
  } catch {
    return null;
  }
}
function parseCssPx(value, fallback) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number.parseFloat(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}
function measureHudTargetHeight(root, {
  collapsed = false,
  supportsCompact = false,
  observedHeights = null
} = {}) {
  if (collapsed) {
    return supportsCompact ? HUD_COMPACT_HEIGHT : HUD_LEGACY_MIN_HEIGHT;
  }
  if (!root) return 0;
  const barEl = root.querySelector?.(".ekdp-ck-hud-bar") || null;
  const contentEl = root.querySelector?.(".ekdp-ck-hud-content") || root.querySelector?.(".ekdp-ck-hud-body") || null;
  if (!contentEl) return 0;
  const readHeight = (node) => {
    if (!node) return 0;
    const rect = typeof node.getBoundingClientRect === "function" ? node.getBoundingClientRect() : null;
    if (rect && Number.isFinite(rect.height) && rect.height > 0) return rect.height;
    if (Number.isFinite(node.offsetHeight) && node.offsetHeight > 0) return node.offsetHeight;
    const observed = observedHeights?.get?.(node);
    if (Number.isFinite(observed) && observed > 0) return observed;
    if (Number.isFinite(node.scrollHeight) && node.scrollHeight > 0) return node.scrollHeight;
    return 0;
  };
  const cs = safeGetComputedStyle(contentEl);
  const padTop = parseCssPx(cs?.paddingTop, HUD_CONTENT_PADDING_Y);
  const padBottom = parseCssPx(cs?.paddingBottom, HUD_CONTENT_PADDING_Y);
  const gap = parseCssPx(cs?.rowGap || cs?.gap, HUD_CONTENT_GAP);
  const rootCs = safeGetComputedStyle(root);
  const borderY = rootCs ? parseCssPx(rootCs.borderTopWidth, 1) + parseCssPx(rootCs.borderBottomWidth, 1) : 2;
  const barMeasured = readHeight(barEl);
  const barHeight = barMeasured > 0 ? barMeasured : HUD_COMPACT_HEIGHT;
  const items = typeof contentEl.querySelectorAll === "function" ? Array.from(contentEl.querySelectorAll(".ekdp-ck-hud-item")) : [];
  let bodyHeight = 0;
  if (items.length > HUD_MAX_VISIBLE_CARDS) {
    const fourth = items[HUD_MAX_VISIBLE_CARDS - 1];
    const contentRect = typeof contentEl.getBoundingClientRect === "function" ? contentEl.getBoundingClientRect() : null;
    const fourthRect = typeof fourth.getBoundingClientRect === "function" ? fourth.getBoundingClientRect() : null;
    if (contentRect && fourthRect && Number.isFinite(contentRect.top) && Number.isFinite(fourthRect.bottom) && fourthRect.height > 0 && fourthRect.bottom > contentRect.top) {
      bodyHeight = fourthRect.bottom - contentRect.top + padBottom;
    } else if (Number.isFinite(fourth.offsetTop) && fourth.offsetTop > 0 && Number.isFinite(fourth.offsetHeight) && fourth.offsetHeight > 0) {
      bodyHeight = fourth.offsetTop + fourth.offsetHeight + padBottom;
    } else {
      const noticeEl = contentEl.querySelector?.(".ekdp-ck-hud-notice") || null;
      const noticeHeight = readHeight(noticeEl);
      let cardsHeight = 0;
      let measuredCards = 0;
      for (let i = 0; i < HUD_MAX_VISIBLE_CARDS; i += 1) {
        const h = readHeight(items[i]);
        if (h > 0) {
          cardsHeight += h;
          measuredCards += 1;
        }
      }
      if (measuredCards === HUD_MAX_VISIBLE_CARDS) {
        const noticeBlock = noticeHeight > 0 ? noticeHeight + gap : 0;
        bodyHeight = padTop + noticeBlock + cardsHeight + gap * (HUD_MAX_VISIBLE_CARDS - 1) + padBottom;
      } else {
        const totalMeasured = readHeight(contentEl);
        if (totalMeasured > 0) {
          const noticeBlock = noticeHeight > 0 ? noticeHeight + gap : 0;
          const innerTotal = Math.max(0, totalMeasured - padTop - padBottom - noticeBlock);
          const perCard = innerTotal / items.length;
          bodyHeight = padTop + noticeBlock + perCard * HUD_MAX_VISIBLE_CARDS + padBottom;
        }
      }
    }
  } else {
    bodyHeight = readHeight(contentEl);
    if (bodyHeight <= 0) {
      const kids = Array.from(contentEl.children || []);
      let sum = 0;
      let count = 0;
      for (const kid of kids) {
        const h = readHeight(kid);
        if (h > 0) {
          sum += h;
          count += 1;
        }
      }
      if (count > 0) {
        bodyHeight = padTop + sum + gap * Math.max(0, count - 1) + padBottom;
      }
    }
  }
  if (bodyHeight <= 0) return 0;
  const rawTotal = Math.ceil(barHeight + bodyHeight + borderY);
  const minHeight = supportsCompact ? HUD_COMPACT_EXPANDED_MIN_HEIGHT : HUD_LEGACY_MIN_HEIGHT;
  return Math.max(minHeight, Math.min(HUD_EXPANDED_MAX_HEIGHT, rawTotal));
}
function isNativeHudSurface(ctx, rootEl) {
  if (ctx?.plugin?.surface === "hud") return true;
  if (rootEl?.dataset?.ekdpHud === "true") return true;
  if (rootEl?.closest?.('[data-ekdp-hud="true"]')) return true;
  const doc = rootEl?.ownerDocument || (typeof document !== "undefined" ? document : null);
  if (doc?.documentElement?.dataset?.ekdpHud === "true") return true;
  if (doc?.body?.dataset?.ekdpHud === "true") return true;
  if (ctx?.plugin?.surface === "popout" && typeof window !== "undefined" && Number.isFinite(window.innerWidth) && Number.isFinite(window.innerHeight) && window.innerWidth <= 580 && window.innerHeight <= 380) {
    return true;
  }
  return false;
}

// plugins/cockpit-src/src/ui/dom.js
var STYLE_ATTR = "data-ekdp-cockpit-style";
var STYLE_VALUE = "renderer";
var ACTIVITY_ICON_PATH = "M22 12h-4l-3 9L9 3l-3 9H2";
var REFRESH_ICON_PATH = "M4 4v5h5M20 20v-5h-5M4 9a9 9 0 0 1 14.85-3.36L20 7M20 15a9 9 0 0 1-14.85 3.36L4 17";
var HUD_ICON_PATH = "M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6Zm8 6h6v5h-6v-5Z";
var CLOSE_ICON_PATH = "M18 6 6 18M6 6l12 12";
var EXPAND_ICON_PATH = "M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7";
var CHEVRON_UP_PATH = "m18 15-6-6-6 6";
var CHEVRON_DOWN_PATH = "m6 9 6 6 6-6";
var BACK_ICON_PATH = "M19 12H5m6-6-6 6 6 6";
var PIN_ICON_PATH = "M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z";
var SHARED_CLASSES = {
  "ekdp-ck-title": "ekdp-p-title",
  "ekdp-ck-btn": "ekdp-p-btn ekdp-p-btn-sm",
  "ekdp-ck-icon-btn": "ekdp-kit-icon-btn",
  "ekdp-ck-card": "ekdp-p-card",
  "ekdp-ck-badge": "ekdp-kit-badge"
};
var surfaceClasses2 = (value) => surfaceClasses(SHARED_CLASSES, value);
function el(doc, tag, attrs, children) {
  const node = doc.createElement(tag);
  if (attrs && typeof attrs === "object") {
    for (const [key2, value] of Object.entries(attrs)) {
      if (value === void 0 || value === null || value === false) continue;
      if (key2 === "text") {
        node.textContent = String(value);
      } else if (key2 === "class") {
        node.className = surfaceClasses2(value);
      } else if (key2 === "style" && typeof value === "string") {
        node.style.cssText = value;
      } else if (key2 === "disabled") {
        node.disabled = Boolean(value);
      } else if (key2.startsWith("on") && typeof value === "function") {
        bindViewEvent(node, key2.slice(2).toLowerCase(), value);
      } else {
        node.setAttribute(key2, String(value));
      }
    }
  }
  if (Array.isArray(children)) {
    for (const child of children) {
      if (child === null || child === void 0 || child === false) continue;
      if (typeof child === "string" || typeof child === "number") {
        node.append(doc.createTextNode(String(child)));
      } else {
        node.append(child);
      }
    }
  } else if (typeof children === "string" || typeof children === "number") {
    node.textContent = String(children);
  } else if (children) {
    node.append(children);
  }
  return node;
}
function svgIcon(doc, pathD, size = 14) {
  return drawIcon(doc, [pathD], size, "1.8");
}
function resolveThemeScheme(theme, doc) {
  const raw = typeof theme === "string" ? theme : theme?.scheme ?? theme?.theme ?? theme?.colorScheme ?? "";
  const normalized = String(raw || "").trim().toLowerCase();
  if (normalized === "dark" || normalized === "light") return normalized;
  const docScheme = doc?.documentElement?.dataset?.colorScheme || doc?.documentElement?.getAttribute?.("data-color-scheme") || doc?.documentElement?.dataset?.ekdpScheme || "";
  if (docScheme === "dark" || docScheme === "light") return docScheme;
  return "light";
}
function applyThemeToElement(element, theme, ctx = null) {
  const doc = element?.ownerDocument || (typeof document !== "undefined" ? document : null);
  const scheme = resolveThemeScheme(theme, doc);
  element.dataset.ekdpScheme = scheme;
  element.dataset.colorScheme = scheme;
  if (element.style) {
    element.style.colorScheme = scheme;
  }
  if (isNativeHudSurface(ctx, element) && doc?.documentElement) {
    doc.documentElement.dataset.colorScheme = scheme;
    doc.documentElement.dataset.ekdpScheme = scheme;
    if (doc.documentElement.style) {
      doc.documentElement.style.colorScheme = scheme;
    }
  }
}
function createStyleRegistry() {
  return styleRegistry(STYLE_ATTR, STYLE_VALUE, cockpit_default);
}

// plugins/cockpit-src/src/model/guard-alerts.js
var PLUGIN_ID = "kimicode-plus.cockpit";
var COMMAND_OPEN = "kimicode-plus.cockpit.open";
var COMMAND_TOGGLE_HUD = "kimicode-plus.cockpit.toggleHud";
var COMMAND_RECEIVE_GUARD_ALERTS = "kimicode-plus.cockpit.receiveGuardAlerts";
var COMMAND_GUARD_OPEN = "kimicode-plus.guard.open";
var COMMAND_GUARD_SNAPSHOT = "kimicode-plus.guard.alertSnapshot";
var HUD_GUARD_BUDGET_BYTES = 24 * 1024;
var kinds = /* @__PURE__ */ new Set(["TOOL_LOOP", "TASK_STALLED", "CACHE_MISS_SPIKE"]);
var encoder2 = new TextEncoder();
var warningKinds = { TASK_STALL_SUSPECTED: "TASK_STALLED", CACHE_DROP_NOTICE: "CACHE_MISS_SPIKE" };
function canonicalKind(kind) {
  return Object.hasOwn(warningKinds, kind) ? warningKinds[kind] : kind;
}
function trim(value, limit) {
  return typeof value === "string" ? Array.from(value.trim()).slice(0, limit).join("") : "";
}
function guardAlertKey(alert) {
  const agent = trim(alert?.agentId, 160) || "main";
  return JSON.stringify([alert.sessionId, alert.taskId ? [agent, alert.taskId] : canonicalKind(alert.kind)]);
}
function isCompatibleReason(local, guard) {
  if (!local?.reasonCode || !guard?.reasonCode) return true;
  return String(local.reasonCode).toLowerCase() === String(guard.reasonCode).toLowerCase();
}
function guardScope(alert) {
  return JSON.stringify([
    guardAlertKey(alert),
    alert.reasonCode,
    alert.runId || "",
    alert.startedAtMs || 0,
    alert.endedAtMs || 0,
    alert.turnId || "",
    alert.interactionId || ""
  ]);
}
function guardReceipt(alert) {
  return JSON.stringify([guardScope(alert), alert.id, alert.level, alert.guardGeneration || 0]);
}
function stampGuardAlerts(previous, alerts, generation) {
  const prior = new Map(previous.map((a) => [guardScope(a), a]));
  return alerts.map((alert) => {
    const old = prior.get(guardScope(alert));
    const guardGeneration = alert.guardGeneration || old?.guardGeneration || generation;
    const stamped = { ...alert, guardGeneration };
    return { ...stamped, key: "guard:" + guardReceipt(stamped) };
  });
}
function sameTaskExecution(local, guard) {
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
function normalizeGuardAlerts(raw, nowMs = Date.now()) {
  if (!Array.isArray(raw)) return [];
  const grouped = /* @__PURE__ */ new Map();
  for (const alert of raw.slice(0, 100)) {
    const id = trim(alert?.id, 160);
    const sessionId = trim(alert?.sessionId, 160);
    const kind = canonicalKind(alert?.kind);
    if (!id || !sessionId || !kinds.has(kind)) continue;
    const at = Number.isFinite(alert.at) && alert.at > 0 ? alert.at : nowMs;
    const rawDuration = Number(alert.stalledMs ?? alert.durationMs);
    const durationMs = Number.isFinite(rawDuration) ? Math.max(0, rawDuration) : 0;
    const level = Object.hasOwn(warningKinds, alert.kind) || alert.level === "suspected_stall" || alert.severity === "warning" || kind === "CACHE_MISS_SPIKE" ? "suspected_stall" : "confirmed_anomaly";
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
      id,
      source: "guard",
      sessionId,
      sessionTitle: trim(alert.sessionTitle, 160) || sessionId,
      kind,
      level,
      reasonCode,
      badgeLabel: trim(alert.badgeLabel, 50) || (kind === "TOOL_LOOP" ? "反复报错" : kind === "CACHE_MISS_SPIKE" ? "缓存命中下降" : level === "suspected_stall" ? "疑似无进展" : "后台任务异常"),
      reason: trim(alert.summary ?? alert.reason, 500) || "防卡死提醒发现异常，请查看详情。",
      durationMs,
      sinceMs: Number(alert.sinceMs) || Math.max(0, at - durationMs),
      canAbortSession: false,
      taskId: trim(alert.taskId, 160),
      agentId: trim(alert.agentId, 160) || "main",
      at,
      lastProgressMs: Math.max(0, Number(alert.lastProgressMs) || 0),
      evidenceSource: trim(alert.evidenceSource, 80),
      interactionId: trim(alert.interactionId, 160),
      ...startedAtMs ? { startedAtMs } : {},
      ...endedAtMs ? { endedAtMs } : {},
      ...updatedAtMs ? { updatedAtMs } : {},
      ...runId ? { runId } : {},
      ...turnId ? { turnId } : {},
      ...status ? { status } : {},
      ...phase ? { phase } : {},
      ...stateReason ? { stateReason } : {},
      ...alert.retrying === true ? { retrying: true } : {},
      ...outcome ? { outcome } : {},
      ...typeof alert.active === "boolean" ? { active: alert.active } : {},
      ...typeof alert.terminal === "boolean" ? { terminal: alert.terminal } : {},
      ...Number.isFinite(Number(alert.guardGeneration)) ? { guardGeneration: Number(alert.guardGeneration) } : {}
    };
    const key2 = guardScope(entry);
    entry.key = "guard:" + guardReceipt(entry);
    const previous = grouped.get(key2);
    if (!previous || (previous.level === entry.level ? at >= previous.at : entry.level === "confirmed_anomaly")) grouped.set(key2, entry);
  }
  return [...grouped.values()].sort((a, b) => Number(b.level === "confirmed_anomaly") - Number(a.level === "confirmed_anomaly") || b.at - a.at).slice(0, 20);
}
function mergeGuardAlerts(classified, guardAlerts, liveIds, archivedLocalIndex = null, bindings = /* @__PURE__ */ new Map()) {
  const issues = [...classified.stalledOrError, ...classified.suspected];
  const byIssue = new Map(issues.map((item, index) => [guardAlertKey(item), index]));
  const present = new Set(guardAlerts.map(guardReceipt));
  for (const id of bindings.keys()) if (!present.has(id)) bindings.delete(id);
  for (const guard of guardAlerts) {
    if (!liveIds.has(guard.sessionId)) continue;
    if (guard.interactionId && classified.approvals.some((item) => item.sessionId === guard.sessionId && item.interactionId === guard.interactionId)) continue;
    const key2 = guardAlertKey(guard);
    const receipt = guardReceipt(guard);
    const localIndex = byIssue.get(key2);
    const local = issues[localIndex];
    const matches = (item) => item && isCompatibleReason(item, guard) && sameTaskExecution(item, guard);
    const archived = archivedLocalIndex?.get(key2);
    let prior = bindings.get(receipt);
    const current = classified.sessionMetaById?.get(guard.sessionId)?.tasks?.find((task) => taskSlot(task) === taskSlot(guard));
    const identified = Boolean(guard.runId || guard.startedAtMs || guard.endedAtMs);
    if (prior && !identified && current && (!sameTaskExecution(current, prior) || hasConflictingTerminalState(current) || prior.endedAtMs && current.active && Math.max(current.updatedAtMs, current.lastProgressMs) > prior.endedAtMs)) {
      bindings.delete(receipt);
      prior = null;
    }
    if (matches(archived)) {
      bindings.set(receipt, archived);
      continue;
    }
    if (prior && (!local || identified && !matches(local)) && matches(prior)) {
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
      ...local,
      ...stronger,
      key: local.key,
      guardDetails: true,
      guardId: guard.id,
      guardReceipt: receipt,
      guardGeneration: guard.guardGeneration,
      startedAtMs: local.startedAtMs || guard.startedAtMs || 0,
      endedAtMs: local.endedAtMs || guard.endedAtMs || 0,
      rawEndedAt: local.rawEndedAt || guard.endedAtMs || 0,
      runId: local.runId || guard.runId || "",
      turnId: local.turnId || guard.turnId || ""
    };
    if (isDefinitelyTerminalError(local)) {
      bindings.set(receipt, { ...merged, activeTasks: [], stalledTasks: [] });
    }
    issues[localIndex] = merged;
  }
  return {
    stalledOrError: issues.filter((item) => item.level === "confirmed_anomaly"),
    suspected: issues.filter((item) => item.level === "suspected_stall")
  };
}
function budgetHudGuardSnapshot(alerts, updatedAt, budget = HUD_GUARD_BUDGET_BYTES) {
  const size = (snapshot2) => encoder2.encode(JSON.stringify(snapshot2)).byteLength;
  const snapshot = { version: 2, updatedAt, dropped: 0, alerts: normalizeGuardAlerts(alerts, updatedAt).map((alert) => ({
    id: alert.id,
    sessionId: alert.sessionId,
    taskId: alert.taskId || void 0,
    kind: alert.kind,
    level: alert.level,
    reasonCode: alert.reasonCode || void 0,
    reason: alert.reason,
    sessionTitle: alert.sessionTitle,
    at: alert.at,
    sinceMs: alert.sinceMs,
    durationMs: alert.durationMs || void 0,
    evidenceSource: alert.evidenceSource || void 0,
    lastProgressMs: alert.lastProgressMs || void 0,
    interactionId: alert.interactionId || void 0,
    agentId: alert.agentId === "main" ? void 0 : alert.agentId,
    ...alert.guardGeneration ? { guardGeneration: alert.guardGeneration } : {},
    ...alert.startedAtMs ? { startedAtMs: alert.startedAtMs } : {},
    ...alert.endedAtMs ? { endedAtMs: alert.endedAtMs } : {},
    ...alert.updatedAtMs ? { updatedAtMs: alert.updatedAtMs } : {},
    ...alert.runId ? { runId: alert.runId } : {},
    ...alert.turnId ? { turnId: alert.turnId } : {},
    ...alert.status ? { status: alert.status } : {},
    ...alert.phase ? { phase: alert.phase } : {},
    ...alert.stateReason ? { stateReason: alert.stateReason } : {},
    ...alert.retrying ? { retrying: true } : {},
    ...alert.outcome ? { outcome: alert.outcome } : {},
    ...typeof alert.active === "boolean" ? { active: alert.active } : {},
    ...typeof alert.terminal === "boolean" ? { terminal: alert.terminal } : {}
  })) };
  if (size(snapshot) <= budget) return snapshot;
  for (const limit of [180, 70, 32]) {
    snapshot.alerts = snapshot.alerts.map(({ reason, sessionTitle, evidenceSource, ...alert }) => ({
      ...alert,
      reason: trim(reason, limit),
      sessionTitle: trim(sessionTitle, Math.min(80, limit)),
      evidenceSource: trim(evidenceSource, 40)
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

// plugins/cockpit-src/src/ui/cards.js
function taskKindLabel(kind) {
  return kind === "subagent" ? "子代理" : kind === "shell" ? "命令" : "后台任务";
}
function progressActionLabel(item) {
  if (item.level === "suspected_stall") return "打开对话排查";
  if (item.reasonCode === "approval") return "去确认";
  if (["quota_exhausted", "rate_limited"].includes(item.reasonCode)) return "查看限制";
  return "查看进展";
}
function issueEvidence(item) {
  return [item.lastProgressMs ? `最后进展 ${formatClock(item.lastProgressMs)}` : "", item.evidenceSource ? `依据：${item.evidenceSource}` : ""].filter(Boolean).join(" · ");
}
function hudRunningSnippet(item) {
  const meta = [
    item.model || "",
    item.activeTool ? `执行 ${item.activeTool}` : "",
    item.coverageLimited ? "详情覆盖不足" : "",
    item.activeTaskCount > 0 ? `${item.activeTaskCount} 个后台任务` : ""
  ].filter(Boolean).join(" · ") || (item.isBackground ? "后台任务运行中" : "对话运行中");
  const task = item.activeTasks.find((task2) => task2.elapsedMs >= (task2.thresholdMs || 15 * 6e4)) || item.activeTasks[0];
  return item.source === "relay" ? item.relaySummary || meta : task ? `${taskKindLabel(task.kind)} · ${task.label}` : meta;
}
function liveClock(sinceMs, prefix = "", fallback = "0s") {
  if (!(sinceMs > 0)) return { text: fallback };
  return {
    "data-ekdp-live-since": String(sinceMs),
    "data-ekdp-live-prefix": prefix || void 0,
    text: `${prefix}${formatDuration(Math.max(0, Date.now() - sinceMs))}`
  };
}
function stoppableTasks(item) {
  return item.level === "suspected_stall" ? [] : (item.stalledTasks || []).filter((task) => task.active && task.detached !== false && task.reasonCode !== "approval");
}
function stopTaskKey(sessionId, task) {
  return "stop-task:" + taskInstanceKey({ ...task, sessionId, reasonCode: task.reasonCode || "error" });
}
var HOLD_SCOPE_ON = "仅暂停本会话的自动保活、自动压缩、限流后自动继续和绑定定时投递，1 小时后自动恢复。不停止已有任务，不拦手动输入或续跑，不影响官方自身、其他插件或新会话。";
var HOLD_SCOPE_OFF = "仅恢复本会话的自动保活、自动压缩、限流后自动继续和绑定定时投递。";
function canHoldSession(item) {
  return Boolean(item && item.sessionId && item.source !== "relay");
}
function readActiveSessionId(ctx) {
  try {
    const id = typeof ctx?.sessions?.activeId === "function" ? ctx.sessions.activeId() : ctx?.activeSessionId?.();
    return typeof id === "string" ? id.trim() : "";
  } catch {
    return "";
  }
}
function canOpenBeside(ctx, item) {
  if (typeof ctx?.sessions?.openBeside !== "function") return false;
  if (!item || item.source === "relay") return false;
  const targetId = typeof item.sessionId === "string" ? item.sessionId.trim() : "";
  if (!targetId) return false;
  const activeId = readActiveSessionId(ctx);
  return Boolean(activeId && activeId !== targetId);
}
function holdBusyKey(sessionId) {
  return `hold:${sessionId}`;
}
function holdConfirmKey(sessionId, held, revision) {
  return `hold:${encodeURIComponent(String(revision))}:${held ? "1" : "0"}:${encodeURIComponent(String(sessionId))}`;
}
function shortSessionId(sessionId) {
  const s = typeof sessionId === "string" ? sessionId.trim() : "";
  if (!s) return "";
  return s.length <= 14 ? s : `${s.slice(0, 8)}…${s.slice(-4)}`;
}
function formatHoldUntil(raw) {
  const ms = parseTimestampMs(raw);
  if (!(ms > 0)) return "";
  const now = /* @__PURE__ */ new Date();
  const target = new Date(ms);
  const sameDay = now.getFullYear() === target.getFullYear() && now.getMonth() === target.getMonth() && now.getDate() === target.getDate();
  const pad = (v) => String(v).padStart(2, "0");
  const hhmm = `${pad(target.getHours())}:${pad(target.getMinutes())}`;
  return sameDay ? hhmm : `${pad(target.getMonth() + 1)}-${pad(target.getDate())} ${hhmm}`;
}
function getSessionHoldState(state, sessionId) {
  const snapshot = state?.sessionHolds;
  const available = Boolean(
    snapshot && typeof snapshot === "object" && typeof snapshot.revision === "string" && Array.isArray(snapshot.items)
  );
  const busyKey = holdBusyKey(sessionId);
  if (!available) {
    return { available: false, revision: null, held: false, until: "", busyKey };
  }
  const entry = snapshot.items.find((item) => item && typeof item.id === "string" && item.id === sessionId) || null;
  return {
    available: true,
    revision: snapshot.revision,
    held: Boolean(entry),
    until: entry && typeof entry.until === "string" ? entry.until : "",
    busyKey
  };
}
function renderHoldConfirmBox(doc, { targetHeld, onConfirm, onCancel, stopPropagation = false }) {
  return el(doc, "div", {
    class: "ekdp-ck-hold-confirm",
    role: "group",
    "aria-label": targetHeld ? "确认暂停 1 小时" : "确认恢复自动",
    onKeyDown: (event) => {
      if (event?.key === "Escape") {
        event.stopPropagation?.();
        onCancel();
      }
    }
  }, [
    el(doc, "p", {
      class: "ekdp-ck-hold-confirm-text",
      text: targetHeld ? HOLD_SCOPE_ON : HOLD_SCOPE_OFF
    }),
    el(doc, "div", { class: "ekdp-ck-actions" }, [
      el(doc, "button", {
        type: "button",
        class: "ekdp-ck-btn is-primary is-xs",
        text: targetHeld ? "确认暂停" : "确认恢复",
        onClick: (event) => {
          if (stopPropagation) event?.stopPropagation?.();
          onConfirm();
        }
      }),
      el(doc, "button", {
        type: "button",
        class: "ekdp-ck-btn is-ghost is-xs",
        text: "取消",
        onClick: (event) => {
          if (stopPropagation) event?.stopPropagation?.();
          onCancel();
        }
      })
    ])
  ]);
}
function renderVerificationReceipt(doc, item) {
  const v = item?.verification;
  if (!v || typeof v !== "object") return null;
  const label = typeof v.label === "string" ? v.label.trim() : "";
  if (!label) return null;
  const tone = v.tone === "ok" || v.tone === "error" || v.tone === "unknown" ? v.tone : "unknown";
  const toneClass = tone === "ok" ? "is-success" : tone === "error" ? "is-danger" : "";
  const badgeText = tone === "ok" ? "验证通过" : tone === "error" ? "验证失败" : "验证待核";
  const note = tone === "ok" ? "仅最近一次检查" : tone === "error" ? "仅最近一次检查" : "结果未确认";
  const title = tone === "ok" ? "仅表示最近一次检查通过，不代表整个任务完成。" : tone === "error" ? "最近一次检查失败，请看输出。" : "最近一次检查结果未知，请再核对。";
  return el(doc, "div", { class: `ekdp-ck-verify ${toneClass}`.trim(), title }, [
    el(doc, "span", { class: `ekdp-ck-badge ${toneClass}`.trim(), text: badgeText }),
    el(doc, "span", { class: "ekdp-ck-verify-label", text: label }),
    el(doc, "span", { class: "ekdp-ck-verify-note", text: note })
  ]);
}
var rowVersions = /* @__PURE__ */ new WeakMap();
function rowSignature(item, state, ctx = null) {
  const { evidence, activeTasks, stalledTasks, elapsedMs, durationMs, waitingMs, ...fields } = item;
  const action = (key2) => [state.confirmKey === key2, state.busyActions.has(key2), state.readback.has(key2)];
  const active = activeTasks && !stalledTasks ? activeTasks.map((task) => [
    task.agentId,
    task.taskId,
    task.kind,
    task.description,
    task.label,
    task.lastProgressMs,
    task.startedAtMs,
    task.elapsedMs >= (task.thresholdMs || 15 * 6e4)
  ]) : null;
  const stops = stoppableTasks(item).map((task) => {
    const key2 = stopTaskKey(item.sessionId, task);
    return [key2, task.description, task.kind, task.status, action(key2)];
  });
  const holdState = canHoldSession(item) ? getSessionHoldState(state, item.sessionId) : null;
  const holdUntilMs = holdState?.held ? parseTimestampMs(holdState.until) : 0;
  const holdExpired = holdUntilMs > 0 && holdUntilMs <= Date.now();
  const holdSig = holdState ? [
    holdState.available,
    holdState.revision,
    holdState.held,
    holdState.until,
    holdExpired,
    holdState.held && holdState.available && state.confirmKey === holdConfirmKey(item.sessionId, false, holdState.revision),
    state.busyActions.has(holdState.busyKey),
    state.readback.has(holdState.busyKey)
  ] : null;
  const besideEligible = ctx ? canOpenBeside(ctx, item) : false;
  return JSON.stringify([
    fields,
    active,
    stops,
    canDismissIssue(item),
    canSnoozeIssue(item),
    state.cardErrors.get(item.key),
    state.cardErrors.get(item.sessionId),
    state.expandedSummaries.has(item.key),
    action("open:" + item.sessionId),
    action("beside:" + item.sessionId),
    action("approve:" + item.key),
    action("abort:" + item.sessionId),
    holdSig,
    besideEligible
  ]);
}
function reconcileCardRows(parent, prefix, rows, state, closeMain = false, ctx = null) {
  const existing = new Map([...parent.children].map((node) => [node.getAttribute("data-view-key"), node]));
  const versions = [];
  const nodes = rows.map(([item, render]) => {
    const previous = existing.get(item.key);
    const version = rowVersions.get(previous);
    const signature = rowSignature(item, state, ctx);
    versions.push({ signature, evidence: item.evidence, render });
    if (version?.signature === signature && version.render === render && version.evidence === item.evidence) {
      return previous;
    }
    const node = render(parent.ownerDocument, item, { closeMain });
    node.setAttribute("data-view-key", item.key);
    return node;
  });
  reconcileViewChildren(parent, [...prefix, ...nodes]);
  versions.forEach((version, i) => rowVersions.set(parent.children[prefix.length + i], version));
}
function createCockpitCards({ ctx, state, clearConfirm, armConfirm, notifyRender, submitApproval, jumpToSession, stopBackgroundTask, setNotice, abortSession, showHudHint, openRelayRunner, dismissIssue, snoozeIssue, setSessionHold }) {
  async function openSessionBeside(sessionId) {
    const busyKey = `beside:${sessionId}`;
    if (state.busyActions.has(busyKey)) return;
    if (typeof ctx?.sessions?.openBeside !== "function") {
      setNotice?.("当前环境不支持与当前会话并排打开", "warning");
      return;
    }
    state.busyActions.add(busyKey);
    notifyRender();
    try {
      const result = await ctx.sessions.openBeside(sessionId);
      if (result === false || result && typeof result === "object" && result.ok === false) {
        const reason = typeof result?.error === "string" ? result.error.trim() : typeof result?.message === "string" ? result.message.trim() : typeof result?.reason === "string" ? result.reason.trim() : "";
        setNotice?.(reason ? `并排打开失败：${reason}` : "无法与当前会话并排打开", "warning");
      }
    } catch (error) {
      const message = typeof error?.message === "string" ? error.message.trim() : typeof error === "string" ? error.trim() : "";
      setNotice?.(message ? `并排打开失败：${message}` : "无法与当前会话并排打开", "danger");
    } finally {
      state.busyActions.delete(busyKey);
      notifyRender();
    }
  }
  function buildOpenBesideButton(doc, item, { extraClass = "" } = {}) {
    if (!canOpenBeside(ctx, item)) return null;
    const busyKey = `beside:${item.sessionId}`;
    return el(doc, "button", {
      type: "button",
      class: `ekdp-ck-btn ${extraClass}`.trim(),
      disabled: state.busyActions.has(busyKey),
      title: "与当前会话并排打开",
      text: "并排",
      onClick: (event) => {
        event?.stopPropagation?.();
        void openSessionBeside(item.sessionId);
      },
      onDblClick: (event) => {
        event?.stopPropagation?.();
      }
    });
  }
  function renderHoldBadge(doc, item) {
    if (!canHoldSession(item)) return null;
    const holdState = getSessionHoldState(state, item.sessionId);
    if (!holdState.held) return null;
    const untilText = formatHoldUntil(holdState.until);
    const ms = parseTimestampMs(holdState.until);
    const expired = ms > 0 && ms <= Date.now();
    const label = untilText ? expired ? `暂停已到 ${untilText}` : `已暂停至 ${untilText}` : "已暂停";
    const note = expired ? `暂停已到 ${untilText}，可点恢复自动。` : untilText ? `已暂停至 ${untilText}，到期自动恢复，也可提前恢复。` : "已暂停，可随时恢复自动。";
    return el(doc, "span", {
      class: "ekdp-ck-badge is-warning",
      title: `${note}${HOLD_SCOPE_ON}`,
      text: label
    });
  }
  function buildHoldControls(doc, item, { extraClass = "is-xs" } = {}) {
    if (!canHoldSession(item)) return { button: null, confirm: null };
    const id = item.sessionId;
    const holdState = getSessionHoldState(state, id);
    const busyKey = holdState.busyKey;
    const isBusy = state.busyActions.has(busyKey);
    const isReadback = state.readback.has(busyKey);
    if (!holdState.available) {
      return {
        button: el(doc, "button", {
          type: "button",
          class: `ekdp-ck-btn is-ghost ${extraClass}`.trim(),
          disabled: true,
          title: "暂停状态未就绪，暂不可操作",
          text: isReadback ? "更新中…" : isBusy ? "处理中…" : "暂停 1h"
        }),
        confirm: null
      };
    }
    const armedRevision = holdState.revision;
    if (!holdState.held) {
      const label2 = isReadback ? "更新中…" : isBusy ? "暂停中…" : "暂停 1h";
      const button2 = el(doc, "button", {
        type: "button",
        class: `ekdp-ck-btn is-ghost ${extraClass}`.trim(),
        disabled: isBusy,
        title: `点击立即暂停 1 小时。${HOLD_SCOPE_ON}`,
        text: label2,
        onClick: () => {
          const latest = getSessionHoldState(state, id);
          if (!latest.available || state.busyActions.has(busyKey) || state.readback.has(busyKey)) return;
          if (latest.revision !== armedRevision || latest.held) {
            clearConfirm();
            notifyRender();
            return;
          }
          if (state.confirmKey) clearConfirm();
          void setSessionHold?.(id, true);
        }
      });
      return { button: button2, confirm: null };
    }
    const untilText = formatHoldUntil(holdState.until);
    const untilMs = parseTimestampMs(holdState.until);
    const expired = untilMs > 0 && untilMs <= Date.now();
    const confirmKey = holdConfirmKey(id, false, armedRevision);
    const isArmed = state.confirmKey === confirmKey && !isBusy && !isReadback;
    const idleLabel = untilText && !expired ? "提前恢复" : "恢复自动";
    const label = isReadback ? "更新中…" : isBusy ? "恢复中…" : idleLabel;
    const heldTitle = expired ? `暂停已到 ${untilText}，点击确认后恢复。${HOLD_SCOPE_OFF}` : untilText ? `已暂停至 ${untilText}，点击确认后提前恢复。${HOLD_SCOPE_OFF}` : `点击确认后恢复自动。${HOLD_SCOPE_OFF}`;
    const button = el(doc, "button", {
      type: "button",
      class: `ekdp-ck-btn is-ghost ${extraClass}${isArmed ? " is-active" : ""}`.trim(),
      disabled: isBusy,
      "aria-expanded": isArmed ? "true" : "false",
      title: heldTitle,
      text: label,
      onClick: () => {
        const latest = getSessionHoldState(state, id);
        if (!latest.available || state.busyActions.has(busyKey) || state.readback.has(busyKey)) return;
        if (!latest.held) {
          clearConfirm();
          notifyRender();
          return;
        }
        const nextKey = holdConfirmKey(id, false, latest.revision);
        if (state.confirmKey === nextKey) {
          clearConfirm();
          notifyRender();
          return;
        }
        armConfirm(nextKey);
      }
    });
    const confirm = isArmed ? renderHoldConfirmBox(doc, {
      targetHeld: false,
      onConfirm: () => {
        const latest = getSessionHoldState(state, id);
        if (!latest.available || latest.revision !== armedRevision || !latest.held) {
          clearConfirm();
          notifyRender();
          return;
        }
        if (state.confirmKey !== confirmKey || state.busyActions.has(busyKey) || state.readback.has(busyKey)) return;
        void setSessionHold?.(id, false);
      },
      onCancel: () => {
        clearConfirm();
        notifyRender();
      }
    }) : null;
    return { button, confirm };
  }
  function renderConfirmableButton(doc, { confirmKey, busyKey, label, confirmLabel, busyLabel, variantClass = "is-danger", extraClass = "", stopPropagation = false, onConfirm }) {
    const isBusy = state.busyActions.has(busyKey);
    const isArmed = state.confirmKey === confirmKey;
    if (isArmed && !isBusy) {
      return el(doc, "span", { class: "ekdp-ck-actions" }, [
        el(doc, "button", {
          type: "button",
          class: `ekdp-ck-btn is-danger-solid ${extraClass}`.trim(),
          text: confirmLabel,
          onClick: (event) => {
            if (stopPropagation) event?.stopPropagation?.();
            void onConfirm();
          }
        }),
        el(doc, "button", {
          type: "button",
          class: `ekdp-ck-btn is-ghost ${extraClass}`.trim(),
          text: "取消",
          onClick: (event) => {
            if (stopPropagation) event?.stopPropagation?.();
            clearConfirm();
            notifyRender();
          }
        })
      ]);
    }
    return el(doc, "button", {
      type: "button",
      class: `ekdp-ck-btn ${variantClass} ${extraClass}`.trim(),
      disabled: isBusy,
      text: state.readback.has(busyKey) ? "更新中…" : isBusy ? busyLabel : label,
      onClick: (event) => {
        if (stopPropagation) event?.stopPropagation?.();
        armConfirm(confirmKey);
      }
    });
  }
  function renderApprovalCard(doc, item, { closeMain }) {
    const busyKey = `approve:${item.key}`;
    const isBusy = state.busyActions.has(busyKey);
    const isExpanded = state.expandedSummaries.has(item.key);
    const cardError = state.cardErrors.get(item.key) || state.cardErrors.get(item.sessionId) || "";
    const isLongSummary = item.summary.length > 140 || item.summary.includes("\n");
    const isRelayGate = item.source === "relay";
    const actionButtons = [];
    if (isRelayGate) {
      actionButtons.push(
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-primary",
          text: "去任务接力确认",
          onClick: () => void openRelayRunner({ closeMain })
        })
      );
      if (item.sessionId) {
        actionButtons.push(
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn",
            disabled: state.busyActions.has(`open:${item.sessionId}`),
            text: "打开对话",
            onClick: () => void jumpToSession(item.sessionId, { closeMain })
          })
        );
      }
    } else if (item.canDirectApprove) {
      actionButtons.push(
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-approve",
          disabled: isBusy,
          text: isBusy ? "处理中…" : "批准",
          onClick: () => void submitApproval(item, "approved")
        }),
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-danger",
          disabled: isBusy,
          text: isBusy ? "处理中…" : "拒绝",
          onClick: () => void submitApproval(item, "rejected")
        })
      );
    } else if (item.kind === "question") {
      actionButtons.push(
        el(doc, "span", { class: "ekdp-ck-badge is-warning", text: "请打开对话直接回复" })
      );
    } else {
      actionButtons.push(
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-approve",
          disabled: true,
          title: "请打开对话直接回复",
          text: "批准"
        }),
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-danger",
          disabled: true,
          title: "请打开对话直接回复",
          text: "拒绝"
        })
      );
    }
    if (!isRelayGate) {
      actionButtons.push(
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn",
          disabled: state.busyActions.has(`open:${item.sessionId}`),
          text: "打开对话",
          onClick: () => void jumpToSession(item.sessionId, { closeMain })
        })
      );
      const besideBtn = buildOpenBesideButton(doc, item);
      if (besideBtn) actionButtons.push(besideBtn);
      if (item.relayTag) {
        actionButtons.push(
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn",
            text: "看接力",
            onClick: () => void openRelayRunner({ closeMain })
          })
        );
      }
    }
    const holdParts = isRelayGate ? { button: null, confirm: null } : buildHoldControls(doc, item);
    if (holdParts.button) actionButtons.push(holdParts.button);
    const detailNodes = [
      el(doc, "div", { class: "ekdp-ck-tool-row" }, [
        el(doc, "span", { class: "ekdp-ck-badge is-warning is-mono", text: item.toolName }),
        isRelayGate ? el(doc, "span", { class: "ekdp-ck-badge is-warning", text: "等待交棒确认" }) : null,
        !isRelayGate && item.relayTag ? el(doc, "span", { class: "ekdp-ck-badge is-accent", text: item.relayTag }) : null,
        item.keepaliveTag ? el(doc, "span", { class: "ekdp-ck-badge is-accent", text: item.keepaliveTag }) : null,
        item.recoveryTag ? el(doc, "span", { class: "ekdp-ck-badge is-warning", text: item.recoveryTag }) : null,
        renderHoldBadge(doc, item),
        item.kind === "question" ? el(doc, "span", { class: "ekdp-ck-badge", text: "等待回复" }) : null,
        item.model ? el(doc, "span", { class: "ekdp-ck-badge", text: item.model }) : null
      ]),
      el(doc, "pre", {
        class: `ekdp-ck-summary${isExpanded ? " is-expanded" : ""}`,
        text: isExpanded ? item.summary : truncateText(item.summary, 280)
      }),
      isLongSummary ? el(doc, "button", {
        type: "button",
        class: "ekdp-ck-link-btn",
        style: "align-self:flex-start",
        text: isExpanded ? "收起详情" : "展开完整参数",
        onClick: () => {
          if (isExpanded) state.expandedSummaries.delete(item.key);
          else state.expandedSummaries.add(item.key);
          notifyRender();
        }
      }) : null
    ];
    return el(doc, "article", { class: "ekdp-ck-card is-approval", "data-ekdp-approval-id": item.interactionId || item.key }, [
      el(doc, "div", { class: "ekdp-ck-card-top" }, [
        el(doc, "div", { class: "ekdp-ck-card-ident" }, [
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-session-title",
            title: item.sessionTitle,
            text: item.sessionTitle,
            onClick: () => {
              if (isRelayGate) void openRelayRunner({ closeMain });
              else void jumpToSession(item.sessionId, { closeMain });
            }
          }),
          item.cwdShort ? el(doc, "span", { class: "ekdp-ck-badge is-mono", title: item.cwd, text: item.cwdShort }) : null
        ]),
        el(doc, "span", { class: "ekdp-ck-timer", ...liveClock(item.waitingSinceMs, "已等 ") })
      ]),
      el(doc, "div", { class: "ekdp-ck-detail-box" }, detailNodes),
      item.overlap ? el(doc, "div", { class: "ekdp-ck-meta", text: `另有会话编辑过其中 ${item.overlap} 个文件`, title: "根据各会话最近回合的编辑记录核对，未判断 Git 冲突。" }) : null,
      renderVerificationReceipt(doc, item),
      cardError ? el(doc, "p", { class: "ekdp-ck-card-error", role: "alert", text: cardError }) : null,
      el(doc, "div", { class: "ekdp-ck-actions" }, actionButtons),
      holdParts.confirm
    ]);
  }
  function renderStalledCard(doc, item, { closeMain }) {
    const cardError = state.cardErrors.get(item.sessionId) || "";
    const suspected = item.level === "suspected_stall";
    const tasksToShow = stoppableTasks(item);
    const subtaskList = tasksToShow.length > 0 ? el(doc, "div", { class: "ekdp-ck-subtasks" }, tasksToShow.map((task) => {
      const confirmKey = stopTaskKey(item.sessionId, task);
      const busyKey = confirmKey;
      return el(doc, "div", { class: "ekdp-ck-subtask-row" }, [
        el(doc, "div", { class: "ekdp-ck-subtask-main" }, [
          el(doc, "span", { class: "ekdp-ck-subtask-title", title: task.description, text: `${taskKindLabel(task.kind)} · ${task.description}` }),
          el(doc, "span", {
            class: "ekdp-ck-subtask-meta",
            ...liveClock(task.startedAtMs, "后台任务已运行 ", `状态：${task.status}`)
          })
        ]),
        renderConfirmableButton(doc, {
          confirmKey,
          busyKey,
          label: "停止后台任务",
          confirmLabel: "确认停止？",
          busyLabel: "停止中…",
          extraClass: "is-xs",
          onConfirm: () => stopBackgroundTask(item.sessionId, task)
        })
      ]);
    })) : null;
    const isRelayFailed = item.source === "relay";
    const besideBtn = isRelayFailed ? null : buildOpenBesideButton(doc, item);
    const actions = isRelayFailed ? [
      el(doc, "button", {
        type: "button",
        class: "ekdp-ck-btn is-primary",
        text: "去任务接力处理",
        onClick: () => void openRelayRunner({ closeMain })
      }),
      ...item.sessionId ? [el(doc, "button", {
        type: "button",
        class: "ekdp-ck-btn",
        disabled: state.busyActions.has(`open:${item.sessionId}`),
        text: "打开对话",
        onClick: () => void jumpToSession(item.sessionId, { closeMain })
      })] : []
    ] : [
      el(doc, "button", {
        type: "button",
        class: "ekdp-ck-btn is-primary",
        disabled: state.busyActions.has(`open:${item.sessionId}`),
        text: progressActionLabel(item),
        onClick: () => void jumpToSession(item.sessionId, { closeMain })
      }),
      ...besideBtn ? [besideBtn] : []
    ];
    if (!isRelayFailed && item.relayTag) {
      actions.push(el(doc, "button", {
        type: "button",
        class: "ekdp-ck-btn",
        text: "看接力",
        onClick: () => void openRelayRunner({ closeMain })
      }));
    }
    if (item.source === "guard" || item.guardDetails) {
      actions.push(el(doc, "button", {
        type: "button",
        class: "ekdp-ck-btn",
        title: "查看完整告警、延后提醒或停止对应任务",
        text: "防卡死详情",
        onClick: () => {
          void ctx.commands?.invoke?.(COMMAND_GUARD_OPEN).catch(() => {
            setNotice("防卡死提醒暂不可用", "warning");
          });
        }
      }));
    } else if (item.canAbortSession) {
      actions.push(renderConfirmableButton(doc, {
        confirmKey: `abort:${item.sessionId}`,
        busyKey: `abort:${item.sessionId}`,
        label: "中止回合",
        confirmLabel: "确认中止？",
        busyLabel: "中止中…",
        onConfirm: () => abortSession(item.sessionId, item.sessionTitle)
      }));
    }
    if (!isRelayFailed && canDismissIssue(item)) {
      actions.push(el(doc, "button", {
        type: "button",
        class: "ekdp-ck-btn is-ghost is-xs ekdp-ck-hud-nodrag",
        "data-ekdp-hud-action": "dismiss-issue",
        title: "忽略此报错（同一次故障不再提示）",
        "aria-label": `忽略此报错：${item.taskId || item.sessionTitle}`,
        text: "忽略",
        onClick: (event) => {
          event?.stopPropagation?.();
          void dismissIssue?.(item);
        }
      }));
    } else if (!isRelayFailed && canSnoozeIssue(item)) {
      actions.push(el(doc, "button", {
        type: "button",
        class: "ekdp-ck-btn is-ghost is-xs ekdp-ck-hud-nodrag",
        "data-ekdp-hud-action": "snooze-issue",
        title: "暂缓提醒 15 分钟，到期后自动恢复",
        "aria-label": "暂缓 15 分钟",
        text: "暂缓 15 分钟",
        onClick: (event) => {
          event?.stopPropagation?.();
          void snoozeIssue?.(item);
        }
      }));
    }
    const holdParts = isRelayFailed ? { button: null, confirm: null } : buildHoldControls(doc, item);
    if (holdParts.button) actions.push(holdParts.button);
    return el(doc, "article", { class: `ekdp-ck-card ${suspected ? "is-suspected" : "is-stalled"}`, "data-view-key": item.key, "data-ekdp-session-id": item.sessionId }, [
      el(doc, "div", { class: "ekdp-ck-card-top" }, [
        el(doc, "div", { class: "ekdp-ck-card-ident" }, [
          el(doc, "span", { class: `ekdp-ck-badge ${item.level === "suspected_stall" ? "is-warning" : "is-danger"}`, text: item.badgeLabel }),
          !isRelayFailed && item.relayTag ? el(doc, "span", { class: "ekdp-ck-badge is-accent", text: item.relayTag }) : null,
          item.keepaliveTag ? el(doc, "span", { class: "ekdp-ck-badge is-accent", text: item.keepaliveTag }) : null,
          item.recoveryTag ? el(doc, "span", { class: "ekdp-ck-badge is-warning", text: item.recoveryTag }) : null,
          renderHoldBadge(doc, item),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-session-title",
            title: item.sessionTitle,
            text: item.sessionTitle,
            onClick: () => {
              if (isRelayFailed) void openRelayRunner({ closeMain });
              else void jumpToSession(item.sessionId, { closeMain });
            }
          }),
          item.cwdShort ? el(doc, "span", { class: "ekdp-ck-badge is-mono", title: item.cwd, text: item.cwdShort }) : null
        ]),
        item.sinceMs ? (() => {
          const isSilentLike = item.reasonCode === "silent" || item.reasonCode === "retrying" || !item.reasonCode && item.kind === "TASK_STALLED";
          const prefix = isSilentLike ? "静默 " : "已持续 ";
          return el(doc, "span", { class: "ekdp-ck-timer", ...liveClock(item.sinceMs, prefix) });
        })() : null
      ]),
      el(doc, "p", { class: "ekdp-ck-reason", text: item.reason }),
      issueEvidence(item) ? el(doc, "p", { class: "ekdp-ck-reason", text: issueEvidence(item) }) : null,
      item.overlap ? el(doc, "div", { class: "ekdp-ck-meta", text: `另有会话编辑过其中 ${item.overlap} 个文件`, title: "根据各会话最近回合的编辑记录核对，未判断 Git 冲突。" }) : null,
      renderVerificationReceipt(doc, item),
      subtaskList,
      cardError ? el(doc, "p", { class: "ekdp-ck-card-error", role: "alert", text: cardError }) : null,
      el(doc, "div", { class: "ekdp-ck-actions" }, actions),
      holdParts.confirm
    ]);
  }
  function renderRunningCard(doc, item, { closeMain }) {
    const isRelayOnly = item.source === "relay";
    const cardError = state.cardErrors.get(item.sessionId) || "";
    const metaBadges = [];
    if (item.relayTag) {
      metaBadges.push(el(doc, "span", { class: "ekdp-ck-badge is-accent", text: item.relayTag }));
    }
    if (item.keepaliveTag) {
      metaBadges.push(el(doc, "span", { class: "ekdp-ck-badge is-accent", text: item.keepaliveTag }));
    }
    if (item.recoveryTag) {
      metaBadges.push(el(doc, "span", { class: "ekdp-ck-badge is-warning", text: item.recoveryTag }));
    }
    const runningHoldBadge = renderHoldBadge(doc, item);
    if (runningHoldBadge) {
      metaBadges.push(runningHoldBadge);
    }
    if (item.model) {
      metaBadges.push(el(doc, "span", { class: "ekdp-ck-badge is-mono", text: item.model }));
    }
    if (item.activeTool) {
      metaBadges.push(el(doc, "span", { class: "ekdp-ck-badge is-accent is-mono", text: `工具 ${item.activeTool}` }));
    }
    if (item.isBackground || item.activeTaskCount > 0) {
      const label = item.activeTaskCount > 0 ? `后台任务 ${item.activeTaskCount}` : "后台任务";
      metaBadges.push(el(doc, "span", { class: "ekdp-ck-badge is-tabular", text: label }));
    }
    if (item.coverageLimited) {
      metaBadges.push(el(doc, "span", { class: "ekdp-ck-badge is-warning", text: "详情覆盖不足" }));
    }
    if (item.subtaskErrorCount > 0) {
      metaBadges.push(el(doc, "span", { class: "ekdp-ck-badge is-danger is-tabular", text: `子任务异常 ${item.subtaskErrorCount}` }));
    }
    if (item.subtaskConcernCount > 0) {
      metaBadges.push(el(doc, "span", { class: "ekdp-ck-badge is-warning is-tabular", text: `关注 ${item.subtaskConcernCount}` }));
    }
    if (item.usage) {
      const ctxLabel = item.usage.percent !== null ? `上下文 ${item.usage.percent}% (${formatTokens(item.usage.contextTokens)}/${formatTokens(item.usage.contextLimit)})` : `上下文 ${formatTokens(item.usage.contextTokens)}`;
      const fillClass = item.usage.percent !== null && item.usage.percent >= 85 ? " is-high" : item.usage.percent !== null && item.usage.percent >= 65 ? " is-warn" : "";
      metaBadges.push(
        el(doc, "span", { class: "ekdp-ck-badge is-tabular" }, [
          el(doc, "span", { class: "ekdp-ck-context-wrap" }, [
            ctxLabel,
            item.usage.percent !== null ? el(doc, "span", { class: "ekdp-ck-context-bar", "aria-hidden": "true" }, [
              el(doc, "span", {
                class: `ekdp-ck-context-fill${fillClass}`,
                style: `width:${Math.max(2, Math.min(100, item.usage.percent))}%`
              })
            ]) : null
          ])
        ])
      );
    }
    const taskRows = item.activeTasks.map((task) => el(doc, "div", { class: "ekdp-ck-subtask-row", "data-view-key": task.taskId }, [
      el(doc, "div", { class: "ekdp-ck-subtask-main" }, [
        el(doc, "span", { class: "ekdp-ck-subtask-title", text: `${taskKindLabel(task.kind)} · ${task.description}`, title: task.description }),
        el(doc, "span", { class: "ekdp-ck-subtask-meta", text: task.lastProgressMs ? `${task.label} · 最近进展 ${formatClock(task.lastProgressMs)}` : task.label })
      ]),
      el(doc, "span", { class: "ekdp-ck-timer", ...liveClock(task.startedAtMs) })
    ]));
    const holdParts = isRelayOnly ? { button: null, confirm: null } : buildHoldControls(doc, item);
    const besideBtn = isRelayOnly ? null : buildOpenBesideButton(doc, item, { extraClass: "is-xs" });
    return el(doc, "article", { class: "ekdp-ck-card is-running", "data-ekdp-session-id": item.sessionId }, [
      el(doc, "div", { class: "ekdp-ck-card-top" }, [
        el(doc, "div", { class: "ekdp-ck-card-ident" }, [
          el(doc, "span", { class: "ekdp-ck-dot is-accent is-live", "aria-hidden": "true" }),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-session-title",
            title: item.sessionTitle,
            text: item.sessionTitle,
            onClick: () => {
              if (isRelayOnly) void openRelayRunner({ closeMain });
              else void jumpToSession(item.sessionId, { closeMain });
            }
          }),
          item.cwdShort ? el(doc, "span", { class: "ekdp-ck-badge is-mono", title: item.cwd, text: item.cwdShort }) : null
        ]),
        el(doc, "span", { class: "ekdp-ck-timer", ...liveClock(item.startedAtMs, "已运行 ") })
      ]),
      metaBadges.length > 0 ? el(doc, "div", { class: "ekdp-ck-meta-strip" }, metaBadges) : null,
      item.overlap ? el(doc, "div", { class: "ekdp-ck-meta", text: `另有会话编辑过其中 ${item.overlap} 个文件`, title: "根据各会话最近回合的编辑记录核对，未判断 Git 冲突。" }) : null,
      renderVerificationReceipt(doc, item),
      isRelayOnly && item.relaySummary ? el(doc, "p", { class: "ekdp-ck-reason", text: item.relaySummary }) : null,
      taskRows.length > 0 ? el(doc, "div", { class: "ekdp-ck-subtasks" }, taskRows) : null,
      cardError ? el(doc, "p", { class: "ekdp-ck-card-error", role: "alert", text: cardError }) : null,
      el(doc, "div", { class: "ekdp-ck-actions" }, isRelayOnly ? [
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-xs is-primary",
          text: "看接力",
          onClick: () => void openRelayRunner({ closeMain })
        }),
        ...item.sessionId ? [el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-xs",
          disabled: state.busyActions.has(`open:${item.sessionId}`),
          text: "打开对话",
          onClick: () => void jumpToSession(item.sessionId, { closeMain })
        })] : []
      ] : [
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-xs",
          disabled: state.busyActions.has(`open:${item.sessionId}`),
          text: item.activeTaskCount ? "查看实时进展" : "打开对话",
          onClick: () => void jumpToSession(item.sessionId, { closeMain })
        }),
        besideBtn,
        item.relayTag ? el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-xs",
          text: "看接力",
          onClick: () => void openRelayRunner({ closeMain })
        }) : null,
        !item.isBackground ? renderConfirmableButton(doc, {
          confirmKey: `abort:${item.sessionId}`,
          busyKey: `abort:${item.sessionId}`,
          label: "中止回合",
          confirmLabel: "确认中止？",
          busyLabel: "中止中…",
          extraClass: "is-xs",
          onConfirm: () => abortSession(item.sessionId, item.sessionTitle)
        }) : null,
        holdParts.button
      ]),
      holdParts.confirm
    ]);
  }
  function renderHudApprovalRow(doc, item) {
    const isRelayGate = item.source === "relay";
    const busyKey = `approve:${item.key}`;
    const isBusy = state.busyActions.has(busyKey);
    const cardError = state.cardErrors.get(item.key) || state.cardErrors.get(item.sessionId) || "";
    const btns = [];
    if (isRelayGate) {
      btns.push(
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-primary is-xs",
          title: "打开任务接力确认交棒",
          text: "去确认",
          onClick: (event) => {
            event.stopPropagation();
            void openRelayRunner({ closeMain: false });
          }
        })
      );
    } else {
      if (item.canDirectApprove) {
        btns.push(
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn is-approve is-xs",
            disabled: isBusy,
            text: isBusy ? "…" : "批准",
            onClick: (event) => {
              event.stopPropagation();
              void submitApproval(item, "approved");
            }
          }),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn is-danger is-xs",
            disabled: isBusy,
            text: isBusy ? "…" : "拒绝",
            onClick: (event) => {
              event.stopPropagation();
              void submitApproval(item, "rejected");
            }
          })
        );
      }
      btns.push(
        el(doc, "button", {
          type: "button",
          class: `ekdp-ck-btn is-xs${item.canDirectApprove ? " ekdp-ck-hud-open-secondary" : ""}`,
          disabled: state.busyActions.has(`open:${item.sessionId}`),
          title: "打开对话",
          text: item.canDirectApprove ? "打开" : "打开对话",
          onClick: (event) => {
            event.stopPropagation();
            void jumpToSession(item.sessionId, { closeMain: false });
          }
        })
      );
      if (item.relayTag) {
        btns.push(
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn is-xs",
            title: "打开任务接力",
            text: "接力",
            onClick: (event) => {
              event.stopPropagation();
              void openRelayRunner({ closeMain: false });
            }
          })
        );
      }
    }
    const snippetText = cardError || truncateText(item.summary.replace(/\s+/g, " "), 120);
    return el(doc, "div", {
      class: "ekdp-ck-hud-item is-approval",
      title: isRelayGate ? "点击打开任务接力确认交棒" : "点击打开对话",
      "data-ekdp-approval-id": item.interactionId || item.key,
      "data-ekdp-session-id": item.sessionId,
      "data-ekdp-relay-item": isRelayGate ? "gate" : void 0,
      onClick: () => {
        if (isRelayGate) void openRelayRunner({ closeMain: false });
        else void jumpToSession(item.sessionId, { closeMain: false });
      }
    }, [
      el(doc, "div", { class: "ekdp-ck-hud-info" }, [
        el(doc, "div", { class: "ekdp-ck-hud-title-line" }, [
          el(doc, "span", { class: "ekdp-ck-badge is-warning is-mono", text: item.toolName }),
          !isRelayGate && item.relayTag ? el(doc, "span", { class: "ekdp-ck-badge is-accent", text: item.relayTag }) : null,
          item.keepaliveTag ? el(doc, "span", { class: "ekdp-ck-badge is-accent", text: item.keepaliveTag }) : null,
          item.recoveryTag ? el(doc, "span", { class: "ekdp-ck-badge is-warning", text: item.recoveryTag }) : null,
          item.kind === "question" ? el(doc, "span", { class: "ekdp-ck-badge", text: "等待回复" }) : null,
          el(doc, "span", { class: "ekdp-ck-hud-session", title: item.sessionTitle, text: item.sessionTitle }),
          el(doc, "span", { class: "ekdp-ck-timer", ...liveClock(item.waitingSinceMs) })
        ]),
        el(doc, "div", {
          class: `ekdp-ck-hud-snippet${cardError ? " is-error" : ""}`,
          title: cardError || item.summary,
          text: snippetText
        })
      ]),
      el(doc, "div", {
        class: "ekdp-ck-hud-btns",
        onClick: (event) => event.stopPropagation()
      }, btns)
    ]);
  }
  function renderHudStalledRow(doc, item) {
    const isRelayFailed = item.source === "relay";
    const cardError = state.cardErrors.get(item.sessionId) || "";
    const snippetText = cardError || truncateText([item.reason, issueEvidence(item)].filter(Boolean).join(" · "), 160);
    return el(doc, "div", {
      class: `ekdp-ck-hud-item ${item.level === "suspected_stall" ? "is-suspected" : "is-stalled"}`,
      "data-view-key": item.key,
      title: isRelayFailed ? "点击打开任务接力处理" : "点击打开对话",
      "data-ekdp-session-id": item.sessionId,
      "data-ekdp-relay-item": isRelayFailed ? "failed" : void 0,
      onClick: () => {
        if (isRelayFailed) void openRelayRunner({ closeMain: false });
        else void jumpToSession(item.sessionId, { closeMain: false });
      }
    }, [
      el(doc, "div", { class: "ekdp-ck-hud-info" }, [
        el(doc, "div", { class: "ekdp-ck-hud-title-line" }, [
          el(doc, "span", { class: `ekdp-ck-badge ${item.level === "suspected_stall" ? "is-warning" : "is-danger"}`, text: item.badgeLabel }),
          !isRelayFailed && item.relayTag ? el(doc, "span", { class: "ekdp-ck-badge is-accent", text: item.relayTag }) : null,
          item.keepaliveTag ? el(doc, "span", { class: "ekdp-ck-badge is-accent", text: item.keepaliveTag }) : null,
          item.recoveryTag ? el(doc, "span", { class: "ekdp-ck-badge is-warning", text: item.recoveryTag }) : null,
          el(doc, "span", { class: "ekdp-ck-hud-session", title: item.sessionTitle, text: item.sessionTitle }),
          item.sinceMs ? el(doc, "span", { class: "ekdp-ck-timer", ...liveClock(item.sinceMs) }) : null
        ]),
        el(doc, "div", {
          class: `ekdp-ck-hud-snippet${cardError ? " is-error" : ""}`,
          title: cardError || [item.reason, issueEvidence(item)].filter(Boolean).join(" · "),
          text: snippetText
        })
      ]),
      el(doc, "div", {
        class: "ekdp-ck-hud-btns",
        onClick: (event) => event.stopPropagation()
      }, isRelayFailed ? [
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-primary is-xs",
          title: "打开任务接力处理异常",
          text: "去处理",
          onClick: (event) => {
            event.stopPropagation();
            void openRelayRunner({ closeMain: false });
          }
        })
      ] : [
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-xs",
          disabled: state.busyActions.has(`open:${item.sessionId}`),
          title: progressActionLabel(item),
          text: item.reasonCode === "approval" ? "去确认" : "打开",
          onClick: (event) => {
            event.stopPropagation();
            void jumpToSession(item.sessionId, { closeMain: false });
          }
        }),
        item.relayTag ? el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-xs",
          title: "打开任务接力",
          text: "接力",
          onClick: (event) => {
            event.stopPropagation();
            void openRelayRunner({ closeMain: false });
          }
        }) : null,
        item.source === "guard" || item.guardDetails ? el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-xs",
          text: "详情",
          title: "打开防卡死提醒详情",
          onClick: (event) => {
            event.stopPropagation();
            void ctx.commands?.invoke?.(COMMAND_GUARD_OPEN)?.catch(() => showHudHint("防卡死提醒暂不可用"));
          }
        }) : item.evidenceSource ? el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-xs",
          text: "证据",
          title: "查看异常证据",
          onClick: (event) => {
            event.stopPropagation();
            showHudHint([item.reason, issueEvidence(item)].filter(Boolean).join(" · "));
          }
        }) : item.canAbortSession ? renderConfirmableButton(doc, {
          confirmKey: `abort:${item.sessionId}`,
          busyKey: `abort:${item.sessionId}`,
          label: "中止",
          confirmLabel: "确认？",
          busyLabel: "…",
          extraClass: "is-xs",
          stopPropagation: true,
          onConfirm: () => abortSession(item.sessionId, item.sessionTitle)
        }) : null,
        canDismissIssue(item) ? el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-ghost is-xs ekdp-ck-hud-nodrag",
          "data-ekdp-hud-action": "dismiss-issue",
          title: "忽略此报错（同一次故障不再提示）",
          "aria-label": `忽略此报错：${item.taskId || item.sessionTitle}`,
          text: "忽略",
          onClick: (event) => {
            event.stopPropagation();
            void dismissIssue?.(item);
          }
        }) : canSnoozeIssue(item) ? el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-ghost is-xs ekdp-ck-hud-nodrag",
          "data-ekdp-hud-action": "snooze-issue",
          title: "暂缓提醒 15 分钟，到期后自动恢复",
          "aria-label": "暂缓 15 分钟",
          text: "暂缓 15 分钟",
          onClick: (event) => {
            event.stopPropagation();
            void snoozeIssue?.(item);
          }
        }) : null
      ])
    ]);
  }
  function renderHudRunningRow(doc, item) {
    const isRelayOnly = item.source === "relay";
    const cardError = state.cardErrors.get(item.sessionId) || "";
    const hasBg = Boolean(item.isBackground || item.activeTaskCount > 0);
    const bgLabel = item.activeTaskCount > 0 ? `后台任务 ${item.activeTaskCount}` : "后台任务";
    const snippetText = cardError || hudRunningSnippet(item);
    return el(doc, "div", {
      class: `ekdp-ck-hud-item is-running${item.isBackground ? " is-background" : ""}`,
      title: isRelayOnly ? "点击打开任务接力" : "点击打开对话",
      "data-ekdp-session-id": item.sessionId,
      "data-ekdp-relay-item": isRelayOnly ? "running" : void 0,
      onClick: () => {
        if (isRelayOnly) void openRelayRunner({ closeMain: false });
        else void jumpToSession(item.sessionId, { closeMain: false });
      }
    }, [
      el(doc, "div", { class: "ekdp-ck-hud-info" }, [
        el(doc, "div", { class: "ekdp-ck-hud-title-line" }, [
          el(doc, "span", { class: "ekdp-ck-dot is-accent is-live", "aria-hidden": "true" }),
          item.relayTag ? el(doc, "span", { class: "ekdp-ck-badge is-accent", text: item.relayTag }) : null,
          item.keepaliveTag ? el(doc, "span", { class: "ekdp-ck-badge is-accent", text: item.keepaliveTag }) : null,
          item.recoveryTag ? el(doc, "span", { class: "ekdp-ck-badge is-warning", text: item.recoveryTag }) : null,
          hasBg ? el(doc, "span", { class: "ekdp-ck-badge is-accent is-tabular", text: bgLabel }) : null,
          item.subtaskErrorCount > 0 ? el(doc, "span", { class: "ekdp-ck-badge is-danger is-tabular", text: `子任务异常 ${item.subtaskErrorCount}` }) : null,
          item.subtaskConcernCount > 0 ? el(doc, "span", { class: "ekdp-ck-badge is-warning is-tabular", text: `关注 ${item.subtaskConcernCount}` }) : null,
          el(doc, "span", { class: "ekdp-ck-hud-session", title: item.sessionTitle, text: item.sessionTitle }),
          el(doc, "span", { class: "ekdp-ck-timer", ...liveClock(item.startedAtMs) })
        ]),
        el(doc, "div", {
          class: `ekdp-ck-hud-snippet${cardError ? " is-error" : ""}`,
          title: snippetText,
          text: snippetText
        })
      ]),
      el(doc, "div", {
        class: "ekdp-ck-hud-btns",
        onClick: (event) => event.stopPropagation()
      }, isRelayOnly ? [
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-xs",
          title: "打开任务接力",
          text: "看接力",
          onClick: (event) => {
            event.stopPropagation();
            void openRelayRunner({ closeMain: false });
          }
        })
      ] : [
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-xs",
          disabled: state.busyActions.has(`open:${item.sessionId}`),
          title: item.activeTaskCount ? "查看实时进展" : "打开对话",
          text: item.activeTaskCount ? "进展" : "打开",
          onClick: (event) => {
            event.stopPropagation();
            void jumpToSession(item.sessionId, { closeMain: false });
          }
        }),
        item.relayTag ? el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-xs",
          title: "打开任务接力",
          text: "接力",
          onClick: (event) => {
            event.stopPropagation();
            void openRelayRunner({ closeMain: false });
          }
        }) : null
      ])
    ]);
  }
  return { renderApprovalCard, renderStalledCard, renderRunningCard, renderHudApprovalRow, renderHudStalledRow, renderHudRunningRow };
}

// plugins/cockpit-src/src/ui/onboarding.js
var COCKPIT_INTRO = "所有正在跑和等你确认的对话一处看，正常长任务不误报，真正卡住或报错优先提醒。";
function cockpitEmptyTitle(state) {
  if (state.error || state.disconnected) return "刷新暂不可用";
  if (state.hasBlockedSessions) return "仍有对话等待处理或恢复";
  return state.scannedCount ? "当前对话都空闲" : "暂无对话";
}

// plugins/cockpit-src/src/ui/panel.js
function createCockpitPanel({
  ctx,
  state,
  isDisposed,
  getTheme,
  styleRegistry: styleRegistry2,
  surfaceListeners,
  renderedRoots,
  watchSurface,
  hudControllers,
  surfaceRegistry,
  renderNativeHudBody,
  hasNativeHudApi,
  toggleHud,
  dismissHudHints,
  dismissAllIssues,
  openMainArea,
  refreshAll,
  closeMainArea,
  notifyRender,
  jumpToSession,
  renderApprovalCard,
  renderStalledCard,
  renderRunningCard,
  setSessionHold,
  dismissAwaySummary
}) {
  function renderCockpitSurface(element, { compact, isMainArea }) {
    const doc = element.ownerDocument || document;
    const removeStyle = styleRegistry2.acquire(doc, element);
    const root = doc.createElement("div");
    root.className = `ekdp-ck-root ekdp-p-root${compact ? " is-compact" : ""}`;
    if (element.dataset?.ekdpHud === "true") {
      root.dataset.ekdpHud = "true";
    }
    applyThemeToElement(root, getTheme() || ctx.ui?.theme?.(), ctx);
    element.replaceChildren(root);
    renderedRoots.add(root);
    const stopWatching = watchSurface(root);
    const inner = el(doc, "div", { class: "ekdp-ck-inner" });
    const bodyEl = el(doc, "div", { class: "ekdp-ck-body" });
    const sections = /* @__PURE__ */ new Map();
    const holdRowVersions = /* @__PURE__ */ new WeakMap();
    const awayRowVersions = /* @__PURE__ */ new WeakMap();
    let awayParts = null;
    let holdsParts = null;
    function cardSection(group, label, heading, items, render) {
      let parts = sections.get(group);
      if (!parts) {
        const section = el(doc, "section", { class: "ekdp-ck-section", "data-view-key": "section:" + group });
        const list = el(doc, "div", { class: "ekdp-ck-list" });
        sections.set(group, parts = { section, list });
      }
      parts.section.setAttribute("aria-label", label);
      reconcileCardRows(parts.list, [], items.map((item) => [item, render]), state, isMainArea, ctx);
      reconcileViewChildren(parts.section, [heading, parts.list]);
      return parts.section;
    }
    const draw = () => {
      if (isDisposed() || !root.isConnected) return;
      if (isNativeHudSurface(ctx, root) || isNativeHudSurface(ctx, element)) {
        renderNativeHudBody(doc, root);
        return;
      }
      root.className = `ekdp-ck-root ekdp-p-root${compact ? " is-compact" : ""}`;
      root.removeAttribute("data-ekdp-hud");
      const hudActive = state.nativeHudOpen || state.nativeHudOpening || state.floatingHudOpen;
      const hudLabel = hudActive ? "关闭悬浮小窗" : "悬浮小窗";
      const hudTitle = hasNativeHudApi() ? "开启或关闭置顶悬浮小窗" : "开启或关闭应用内右下角悬浮小窗";
      const headActions = [
        el(doc, "button", {
          type: "button",
          class: `ekdp-ck-btn${hudActive ? " is-active" : ""}`,
          "aria-pressed": String(hudActive),
          title: hudTitle,
          onClick: () => void toggleHud()
        }, [svgIcon(doc, HUD_ICON_PATH, 13), hudLabel])
      ];
      if (compact && ctx?.mainArea) {
        headActions.push(
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn",
            title: "在主视图打开完整任务总览",
            onClick: () => openMainArea()
          }, [svgIcon(doc, EXPAND_ICON_PATH, 13), "展开"])
        );
      }
      headActions.push(
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn",
          disabled: state.refreshing,
          title: "刷新对话状态",
          onClick: () => void refreshAll({ manual: true, forceViews: true })
        }, [svgIcon(doc, REFRESH_ICON_PATH, 13), state.refreshing ? "刷新中…" : "刷新"])
      );
      if (isMainArea) {
        headActions.push(
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn is-ghost",
            title: "返回聊天会话",
            onClick: () => closeMainArea()
          }, [svgIcon(doc, BACK_ICON_PATH, 13), "返回"])
        );
      }
      const statusSummary = state.disconnected ? "核心暂未连接" : state.approvals.length > 0 ? `${state.approvals.length} 项待审批` : state.stalledOrError.length > 0 ? `${state.stalledOrError.length} 项异常需排查` : state.suspected.length > 0 ? `${state.suspected.length} 项需关注` : state.running.length > 0 ? `${state.running.length} 个对话运行中` : state.hasBlockedSessions ? "等待处理或恢复" : "运行平稳";
      const header = el(doc, "header", { class: "ekdp-ck-head" }, [
        el(doc, "div", { class: "ekdp-ck-head-left" }, [
          el(doc, "span", { class: "ekdp-ck-title-icon" }, [svgIcon(doc, ACTIVITY_ICON_PATH, 14)]),
          el(doc, "div", { class: "ekdp-ck-title-wrap" }, [
            el(doc, "div", { class: "ekdp-ck-title-row" }, [
              el(doc, "h2", { class: "ekdp-ck-title", text: "任务总览" }),
              el(doc, "span", {
                class: `ekdp-ck-badge ${state.disconnected || state.stalledOrError.length > 0 ? "is-danger" : state.approvals.length > 0 || state.suspected.length > 0 ? "is-warning" : state.running.length > 0 ? "is-accent" : "is-success"}`,
                text: statusSummary
              })
            ]),
            el(doc, "p", {
              class: "ekdp-ck-subtitle",
              text: COCKPIT_INTRO
            })
          ])
        ]),
        el(doc, "div", { class: "ekdp-ck-head-actions" }, headActions)
      ]);
      const makeTriagePill = (bucketKey, label, count, toneClass) => {
        const active = state.filter === bucketKey;
        return el(doc, "button", {
          type: "button",
          class: `ekdp-ck-pill-btn ${toneClass}${count > 0 ? " has-items" : ""}`,
          "aria-pressed": String(active),
          "data-view-key": bucketKey,
          title: active ? "点击恢复显示全部分组" : `只看「${label}」`,
          onClick: () => {
            state.filter = active ? "all" : bucketKey;
            notifyRender();
          }
        }, [
          el(doc, "span", { class: "ekdp-ck-pill-label" }, [
            el(doc, "span", {
              class: `ekdp-ck-dot ${count > 0 ? toneClass === "tone-warning" ? "is-warning" : toneClass === "tone-danger" ? "is-danger" : "is-accent is-live" : ""}`,
              "aria-hidden": "true"
            }),
            label
          ]),
          el(doc, "span", { class: "ekdp-ck-pill-count", text: String(count) })
        ]);
      };
      const triage = el(doc, "div", { class: `ekdp-ck-triage${state.suspected.length ? " has-concerns" : ""}`, role: "group", "aria-label": "对话状态计数" }, [
        makeTriagePill("approvals", "等你确认", state.approvals.length, "tone-warning"),
        makeTriagePill("stalled", "已确认异常", state.stalledOrError.length, "tone-danger"),
        ...state.suspected.length ? [makeTriagePill("suspected", "疑似无进展", state.suspected.length, "tone-warning")] : [],
        makeTriagePill("running", "运行中", state.running.length, "tone-accent")
      ]);
      const bannerNodes = [];
      if (state.notice) {
        bannerNodes.push(el(doc, "div", {
          class: `ekdp-ck-banner${state.noticeTone === "danger" ? " is-danger" : state.noticeTone === "warning" ? " is-warning" : state.noticeTone === "success" ? " is-success" : ""}`,
          role: state.noticeTone === "danger" ? "alert" : "status"
        }, [
          el(doc, "span", { class: "ekdp-ck-banner-text", text: state.notice }),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-icon-btn",
            "aria-label": "关闭提示",
            onClick: () => {
              state.notice = "";
              notifyRender();
            }
          }, [svgIcon(doc, CLOSE_ICON_PATH, 12)])
        ]));
      }
      if (state.guardSyncError) {
        bannerNodes.push(el(doc, "div", { class: "ekdp-ck-banner is-warning", role: "status" }, [
          el(doc, "span", { class: "ekdp-ck-banner-text", text: state.guardSyncError }),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-icon-btn",
            "aria-label": "关闭同步提示",
            onClick: dismissHudHints
          }, [svgIcon(doc, CLOSE_ICON_PATH, 12)])
        ]));
      }
      if (state.error && state.lastUpdatedMs) {
        bannerNodes.push(el(doc, "div", { class: "ekdp-ck-banner is-warning", role: "status", text: `刷新暂不可用 · 显示 ${formatClock(state.lastUpdatedMs)} 的快照` }));
      }
      if (state.partialErrorCount > 0) {
        bannerNodes.push(el(doc, "div", { class: "ekdp-ck-banner is-warning", role: "status" }, [
          el(doc, "span", {
            class: "ekdp-ck-banner-text",
            text: `${state.partialErrorCount} 个对话的详情或任务状态获取失败。`
          }),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn is-xs",
            text: "重试",
            onClick: () => void refreshAll({ manual: true, forceViews: true })
          })
        ]));
      }
      if (state.floatingHudOpen && !state.nativeHudOpen && !hasNativeHudApi()) {
        bannerNodes.push(el(doc, "div", { class: "ekdp-ck-banner" }, [
          el(doc, "span", {
            class: "ekdp-ck-banner-text",
            text: "悬浮小窗当前在应用内右下角展示。"
          })
        ]));
      }
      const scheduleFailures = state.error || state.disconnected ? null : state.scheduleFailures;
      const scheduleFailed = typeof scheduleFailures?.failed === "number" && Number.isInteger(scheduleFailures.failed) && scheduleFailures.failed > 0 ? scheduleFailures.failed : 0;
      const scheduleSkipped = typeof scheduleFailures?.skipped === "number" && Number.isInteger(scheduleFailures.skipped) && scheduleFailures.skipped > 0 ? scheduleFailures.skipped : 0;
      if (scheduleFailed > 0 || scheduleSkipped > 0) {
        const parts = [];
        if (scheduleFailed > 0) parts.push(`失败 ${scheduleFailed} 条`);
        if (scheduleSkipped > 0) parts.push(`跳过 ${scheduleSkipped} 条`);
        bannerNodes.push(el(doc, "div", {
          class: `ekdp-ck-banner ekdp-ck-schedule-banner ${scheduleFailed > 0 ? "is-danger" : "is-warning"}`,
          role: "status",
          "data-view-key": "banner:schedule-failures"
        }, [
          el(doc, "span", { class: "ekdp-ck-banner-text" }, [
            el(doc, "span", { class: "ekdp-ck-schedule-counts", text: `定时任务未读：${parts.join("，")}` }),
            "（无关联会话），请前往定时任务的运行记录查看。"
          ])
        ]));
      }
      const banners = el(doc, "div", { class: "ekdp-ck-banners" }, bannerNodes);
      const bodyChildren = [];
      const away = state.awaySummary;
      const awayItems = Array.isArray(away?.items) ? away.items : [];
      const awayTotal = Number.isFinite(away?.total) ? away.total : awayItems.length;
      if (away && (awayTotal > 0 || awayItems.length > 0)) {
        if (!awayParts) {
          awayParts = {
            section: el(doc, "section", { class: "ekdp-ck-away", "aria-label": "离开期间摘要", "data-view-key": "section:away" }),
            list: el(doc, "div", { class: "ekdp-ck-away-list" })
          };
        }
        const kindMeta = {
          approval: { label: "待确认", tone: "is-warning" },
          error: { label: "异常", tone: "is-danger" },
          suspected: { label: "疑似无进展", tone: "is-warning" }
        };
        const existingAway = new Map([...awayParts.list.children].map((node) => [node.getAttribute("data-view-key"), node]));
        const nextAwayVersions = [];
        const awayNodes = awayItems.map((item, idx) => {
          const rowKey = "away:" + (item?.key || `${item?.kind || "item"}:${item?.sessionId || idx}`);
          const sessionId = typeof item?.sessionId === "string" ? item.sessionId : "";
          const rawTitle = typeof item?.title === "string" ? item.title.trim() : "";
          const displayTitle = rawTitle || shortSessionId(sessionId);
          const meta = kindMeta[item?.kind] || { label: "变动", tone: "" };
          const disabled = !sessionId || state.busyActions.has(`open:${sessionId}`);
          const sig = JSON.stringify([rowKey, sessionId, displayTitle, meta.label, meta.tone, disabled]);
          nextAwayVersions.push(sig);
          const prev = existingAway.get(rowKey);
          if (prev && awayRowVersions.get(prev) === sig) return prev;
          return el(doc, "button", {
            type: "button",
            class: "ekdp-ck-away-row",
            disabled,
            title: sessionId ? `打开会话：${rawTitle || sessionId}` : displayTitle,
            "data-view-key": rowKey,
            onClick: () => {
              if (sessionId) void jumpToSession(sessionId, { closeMain: isMainArea });
            }
          }, [
            el(doc, "span", { class: `ekdp-ck-badge ${meta.tone}`.trim(), text: meta.label }),
            el(doc, "span", { class: `ekdp-ck-away-row-title${rawTitle ? "" : " is-mono"}`, text: displayTitle })
          ]);
        });
        reconcileViewChildren(awayParts.list, awayNodes);
        nextAwayVersions.forEach((sig, i) => awayRowVersions.set(awayParts.list.children[i], sig));
        const awayHead = el(doc, "div", { class: "ekdp-ck-away-head" }, [
          el(doc, "span", { class: "ekdp-ck-away-title", text: `离开期间有 ${awayTotal} 项变动` }),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-icon-btn",
            "aria-label": "关闭离开期间摘要",
            title: "关闭摘要",
            onClick: () => dismissAwaySummary?.()
          }, [svgIcon(doc, CLOSE_ICON_PATH, 12)])
        ]);
        const extraCount = Math.max(0, awayTotal - awayItems.length);
        reconcileViewChildren(awayParts.section, [
          awayHead,
          awayItems.length > 0 ? awayParts.list : null,
          extraCount > 0 ? el(doc, "p", { class: "ekdp-ck-away-note", text: `其余 ${extraCount} 项请在下方分组查看` }) : null
        ].filter(Boolean));
        bodyChildren.push(awayParts.section);
      }
      if (state.loading && !state.lastUpdatedMs && !state.guardAlerts.length && !state.relayRun) {
        bodyChildren.push(el(doc, "div", { class: "ekdp-ck-state" }, [
          el(doc, "p", { class: "ekdp-ck-state-title", text: "正在读取所有对话状态…" }),
          el(doc, "p", { class: "ekdp-ck-state-desc", text: "正在读取等你确认和需要排查的对话。" })
        ]));
      } else if (state.disconnected && !state.lastUpdatedMs) {
        bodyChildren.push(el(doc, "div", { class: "ekdp-ck-state", role: "alert" }, [
          el(doc, "p", { class: "ekdp-ck-state-title", text: "核心服务暂未连接" }),
          el(doc, "p", { class: "ekdp-ck-state-desc", text: state.error || "无法从本地核心读取对话状态，请确认 KimiCode+ 核心服务正在运行。" }),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn is-primary",
            disabled: state.refreshing,
            text: state.refreshing ? "重试中…" : "重新连接",
            onClick: () => void refreshAll({ manual: true, forceViews: true })
          })
        ]));
      } else if (state.error && state.scannedCount === 0) {
        bodyChildren.push(el(doc, "div", { class: "ekdp-ck-state", role: "alert" }, [
          el(doc, "p", { class: "ekdp-ck-state-title", text: "刷新暂不可用" }),
          el(doc, "p", { class: "ekdp-ck-state-desc", text: state.error }),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn is-primary",
            text: "重试",
            onClick: () => void refreshAll({ manual: true, forceViews: true })
          })
        ]));
      } else {
        const showApprovals = (state.filter === "all" || state.filter === "approvals") && state.approvals.length > 0;
        const showStalled = (state.filter === "all" || state.filter === "stalled") && state.stalledOrError.length > 0;
        const showSuspected = (state.filter === "all" || state.filter === "suspected") && state.suspected.length > 0;
        const showRunning = (state.filter === "all" || state.filter === "running") && state.running.length > 0;
        const totalActionable = state.approvals.length + state.stalledOrError.length + state.suspected.length + state.running.length;
        const filterNames = { approvals: "等你确认", stalled: "已确认异常", suspected: "疑似无进展", running: "运行中" };
        const renderRecentList = (items) => el(doc, "div", { class: "ekdp-ck-recent-list" }, items.map((item) => el(doc, "button", {
          type: "button",
          class: "ekdp-ck-recent-row",
          title: `打开对话：${item.sessionTitle}`,
          "data-view-key": item.key,
          onClick: () => void jumpToSession(item.sessionId, { closeMain: isMainArea })
        }, [
          el(doc, "div", { class: "ekdp-ck-recent-main" }, [
            el(doc, "span", { class: "ekdp-ck-recent-title", text: item.sessionTitle }),
            el(doc, "div", { class: "ekdp-ck-recent-meta" }, [
              item.keepaliveTag ? el(doc, "span", { class: "ekdp-ck-badge is-accent", text: item.keepaliveTag }) : null,
              item.recoveryTag ? el(doc, "span", { class: "ekdp-ck-badge is-warning", text: item.recoveryTag }) : null,
              item.cwdShort ? el(doc, "span", { class: "ekdp-ck-badge is-mono", text: item.cwdShort }) : null,
              item.model ? el(doc, "span", { text: item.model }) : null,
              item.updatedAtMs > 0 ? el(doc, "span", { text: `最近活动：${item.idleMs < 6e4 ? "刚刚" : `${formatDuration(item.idleMs)}前`}` }) : null
            ])
          ]),
          el(doc, "span", { class: "ekdp-ck-link-btn", text: "打开对话" })
        ])));
        if (state.filter !== "all" && totalActionable > 0 && (showApprovals || showStalled || showSuspected || showRunning)) {
          bodyChildren.push(el(doc, "div", { class: "ekdp-ck-filter-bar" }, [
            el(doc, "span", { text: `当前仅显示「${filterNames[state.filter] || state.filter}」分组（共 ${totalActionable} 个活跃项）` }),
            el(doc, "button", {
              type: "button",
              class: "ekdp-ck-link-btn",
              text: "显示全部",
              onClick: () => {
                state.filter = "all";
                notifyRender();
              }
            })
          ]));
        }
        if (showApprovals) {
          bodyChildren.push(cardSection(
            "approvals",
            "等你确认",
            el(doc, "div", { class: "ekdp-ck-section-head" }, [
              el(doc, "h3", { class: "ekdp-ck-section-title" }, [
                el(doc, "span", { class: "ekdp-ck-dot is-warning", "aria-hidden": "true" }),
                "等你确认",
                el(doc, "span", { class: "ekdp-ck-section-count", text: String(state.approvals.length) })
              ])
            ]),
            state.approvals,
            renderApprovalCard
          ));
        }
        if (showStalled) {
          const dismissable = state.stalledOrError.filter((item) => canDismissIssue(item));
          const stalledSessions = new Set(state.stalledOrError.map((item) => item?.sessionId).filter(Boolean)).size;
          const stalledLabel = `${stalledSessions} 个会话，${state.stalledOrError.length} 条异常`;
          bodyChildren.push(cardSection(
            "stalled",
            `已确认异常（${stalledLabel}）`,
            el(doc, "div", { class: "ekdp-ck-section-head" }, [
              el(doc, "h3", { class: "ekdp-ck-section-title", title: stalledLabel }, [
                el(doc, "span", { class: "ekdp-ck-dot is-danger", "aria-hidden": "true" }),
                "已确认异常",
                el(doc, "span", { class: "ekdp-ck-section-count", title: stalledLabel, text: String(state.stalledOrError.length) })
              ]),
              dismissable.length > 0 ? el(doc, "button", {
                type: "button",
                class: "ekdp-ck-btn is-ghost is-xs",
                "data-ekdp-hud-action": "dismiss-all-issues",
                title: "忽略当前列出的全部已结束报错",
                text: `全部忽略（${dismissable.length}）`,
                onClick: () => {
                  const snapshot = dismissable.slice();
                  void dismissAllIssues?.(snapshot);
                }
              }) : null
            ]),
            state.stalledOrError,
            renderStalledCard
          ));
        }
        if (showSuspected) {
          bodyChildren.push(cardSection(
            "suspected",
            "疑似无进展",
            el(doc, "h3", { class: "ekdp-ck-section-title" }, [
              el(doc, "span", { class: "ekdp-ck-dot is-warning", "aria-hidden": "true" }),
              "疑似无进展",
              el(doc, "span", { class: "ekdp-ck-section-count", text: String(state.suspected.length) })
            ]),
            state.suspected,
            renderStalledCard
          ));
        }
        if (showRunning) {
          bodyChildren.push(cardSection(
            "running",
            "运行中",
            el(doc, "div", { class: "ekdp-ck-section-head" }, [
              el(doc, "h3", { class: "ekdp-ck-section-title" }, [
                el(doc, "span", { class: "ekdp-ck-dot is-accent is-live", "aria-hidden": "true" }),
                "运行中",
                el(doc, "span", { class: "ekdp-ck-section-count", text: String(state.running.length) })
              ])
            ]),
            state.running,
            renderRunningCard
          ));
        }
        if (totalActionable === 0) {
          const hudNotOpen = !hudActive;
          bodyChildren.push(el(doc, "div", { class: "ekdp-ck-state" }, [
            el(doc, "span", { class: "ekdp-ck-dot is-success", style: "width:10px;height:10px", "aria-hidden": "true" }),
            el(doc, "p", { class: "ekdp-ck-state-title", text: cockpitEmptyTitle(state) }),
            el(doc, "p", {
              class: "ekdp-ck-state-desc",
              text: "同时跑多个对话时，这里会自动集中展示进行中的任务和等你点允许的操作；开启「悬浮小窗」后切到其他窗口也能随时盯盘。"
            }),
            hudNotOpen ? el(doc, "div", { class: "ekdp-ck-state-actions" }, [
              el(doc, "button", {
                type: "button",
                class: "ekdp-ck-btn is-primary",
                onClick: () => void toggleHud()
              }, [svgIcon(doc, HUD_ICON_PATH, 13), "打开悬浮小窗试试"])
            ]) : null
          ]));
          if (state.recentIdle.length > 0) {
            bodyChildren.push(el(doc, "section", { class: "ekdp-ck-section", "aria-label": "最近活跃对话" }, [
              el(doc, "div", { class: "ekdp-ck-section-head" }, [
                el(doc, "h3", { class: "ekdp-ck-section-title" }, [
                  "最近对话（点击快速打开）",
                  el(doc, "span", { class: "ekdp-ck-section-count", text: String(state.recentIdle.length) })
                ])
              ]),
              renderRecentList(state.recentIdle.slice(0, 5))
            ]));
          }
        } else if (!showApprovals && !showStalled && !showSuspected && !showRunning) {
          bodyChildren.push(el(doc, "div", { class: "ekdp-ck-state" }, [
            el(doc, "p", { class: "ekdp-ck-state-title", text: "当前筛选分组下暂无条目" }),
            el(doc, "button", {
              type: "button",
              class: "ekdp-ck-btn",
              text: "查看全部",
              onClick: () => {
                state.filter = "all";
                notifyRender();
              }
            })
          ]));
        } else if (state.filter === "all" && state.recentIdle.length > 0) {
          bodyChildren.push(el(doc, "section", { class: "ekdp-ck-section", "aria-label": "最近空闲对话" }, [
            el(doc, "div", { class: "ekdp-ck-section-head" }, [
              el(doc, "h3", { class: "ekdp-ck-section-title" }, [
                "最近空闲对话",
                el(doc, "span", { class: "ekdp-ck-section-count", text: String(state.recentIdle.length) })
              ]),
              el(doc, "button", {
                type: "button",
                class: "ekdp-ck-link-btn",
                text: state.showRecentInActive ? "收起" : "展开查看",
                onClick: () => {
                  state.showRecentInActive = !state.showRecentInActive;
                  notifyRender();
                }
              })
            ]),
            state.showRecentInActive ? renderRecentList(state.recentIdle.slice(0, 5)) : null
          ]));
        }
      }
      const holdsSnapshot = state.sessionHolds;
      const validHolds = Boolean(
        holdsSnapshot && typeof holdsSnapshot === "object" && typeof holdsSnapshot.revision === "string" && Array.isArray(holdsSnapshot.items)
      );
      const heldItems = [];
      if (validHolds) {
        const seenIds = /* @__PURE__ */ new Set();
        for (const entry of holdsSnapshot.items) {
          if (!entry || typeof entry.id !== "string" || !entry.id || seenIds.has(entry.id)) continue;
          seenIds.add(entry.id);
          heldItems.push({ id: entry.id, until: typeof entry.until === "string" ? entry.until : "" });
        }
      }
      if (heldItems.length > 0) {
        const titleById = /* @__PURE__ */ new Map();
        const collectTitle = (id, title) => {
          if (!id || titleById.has(id)) return;
          const trimmed = typeof title === "string" ? title.trim() : "";
          if (trimmed) titleById.set(id, trimmed);
        };
        for (const list of [state.approvals, state.stalledOrError, state.suspected, state.running, state.recentIdle]) {
          if (!Array.isArray(list)) continue;
          for (const item of list) {
            if (!item || item.source === "relay") continue;
            collectTitle(item.sessionId, item.sessionTitle);
          }
        }
        if (Array.isArray(away?.items)) {
          for (const item of away.items) collectTitle(item?.sessionId, item?.title);
        }
        if (!holdsParts) {
          holdsParts = {
            section: el(doc, "section", { class: "ekdp-ck-section ekdp-ck-holds", "aria-label": "已接管会话", "data-view-key": "section:holds" }),
            list: el(doc, "div", { class: "ekdp-ck-hold-list" })
          };
        }
        const existingHolds = new Map([...holdsParts.list.children].map((node) => [node.getAttribute("data-view-key"), node]));
        const nextHoldVersions = [];
        const holdNodes = heldItems.map((entry) => {
          const rowKey = "hold-row:" + entry.id;
          const realTitle = titleById.get(entry.id) || "";
          const displayLabel = realTitle || shortSessionId(entry.id);
          const holdState = getSessionHoldState(state, entry.id);
          const busyKey = holdState.busyKey;
          const isBusy = state.busyActions.has(busyKey);
          const isReadback = state.readback.has(busyKey);
          const armedRevision = holdState.revision;
          const confirmKey = holdState.available ? holdConfirmKey(entry.id, false, armedRevision) : "";
          const isArmed = Boolean(confirmKey && state.confirmKey === confirmKey && !isBusy);
          const openDisabled = state.busyActions.has(`open:${entry.id}`);
          const untilText = formatHoldUntil(entry.until);
          const untilMs = parseTimestampMs(entry.until);
          const expired = untilMs > 0 && untilMs <= Date.now();
          const sig = JSON.stringify([entry.id, entry.until, realTitle, holdState.available, armedRevision, isArmed, isBusy, isReadback, openDisabled]);
          nextHoldVersions.push(sig);
          const prev = existingHolds.get(rowKey);
          if (prev && holdRowVersions.get(prev) === sig) return prev;
          return el(doc, "div", { class: "ekdp-ck-hold-item", "data-view-key": rowKey }, [
            el(doc, "div", { class: "ekdp-ck-hold-row" }, [
              el(doc, "div", { class: "ekdp-ck-hold-ident" }, [
                el(doc, "button", {
                  type: "button",
                  class: `ekdp-ck-hold-session${realTitle ? "" : " is-mono"}`,
                  disabled: openDisabled,
                  title: realTitle ? `${realTitle}（${entry.id}）` : entry.id,
                  text: displayLabel,
                  onClick: () => void jumpToSession(entry.id, { closeMain: isMainArea })
                }),
                el(doc, "span", {
                  class: "ekdp-ck-hold-meta",
                  title: entry.until || "",
                  text: untilText ? expired ? `已到 ${untilText}` : `暂停至 ${untilText}` : "已暂停自动化"
                })
              ]),
              el(doc, "button", {
                type: "button",
                class: `ekdp-ck-btn is-xs${isArmed ? " is-active" : ""}`,
                disabled: !holdState.available || isBusy,
                "aria-expanded": isArmed ? "true" : "false",
                title: HOLD_SCOPE_OFF,
                text: isReadback ? "更新中…" : isBusy ? "恢复中…" : untilText && !expired ? "提前恢复" : "恢复自动",
                onClick: () => {
                  const latest = getSessionHoldState(state, entry.id);
                  if (!latest.available || !latest.held || state.busyActions.has(busyKey) || state.readback.has(busyKey)) return;
                  const nextKey = holdConfirmKey(entry.id, false, latest.revision);
                  state.confirmKey = state.confirmKey === nextKey ? "" : nextKey;
                  notifyRender();
                }
              })
            ]),
            isArmed ? renderHoldConfirmBox(doc, {
              targetHeld: false,
              onConfirm: () => {
                const latest = getSessionHoldState(state, entry.id);
                if (!latest.available || latest.revision !== armedRevision || !latest.held) {
                  state.confirmKey = "";
                  notifyRender();
                  return;
                }
                if (state.confirmKey !== confirmKey || state.busyActions.has(busyKey) || state.readback.has(busyKey)) return;
                void setSessionHold?.(entry.id, false);
              },
              onCancel: () => {
                state.confirmKey = "";
                notifyRender();
              }
            }) : null
          ]);
        });
        reconcileViewChildren(holdsParts.list, holdNodes);
        nextHoldVersions.forEach((sig, i) => holdRowVersions.set(holdsParts.list.children[i], sig));
        reconcileViewChildren(holdsParts.section, [
          el(doc, "div", { class: "ekdp-ck-section-head" }, [
            el(doc, "h3", { class: "ekdp-ck-section-title", title: HOLD_SCOPE_ON }, [
              el(doc, "span", { class: "ekdp-ck-dot is-warning", "aria-hidden": "true" }),
              "已接管会话",
              el(doc, "span", { class: "ekdp-ck-section-count", text: String(heldItems.length) })
            ])
          ]),
          holdsParts.list
        ]);
        bodyChildren.push(holdsParts.section);
      }
      const footer = el(doc, "footer", { class: "ekdp-ck-foot" }, [
        el(doc, "span", {
          text: `已检查 ${state.scannedCount} 个对话${state.lastUpdatedMs ? ` · ${formatClock(state.lastUpdatedMs)} 更新` : ""} · 静默阈值 ${state.settings.stallMinutes}/${state.settings.subagentStallMinutes} 分钟`
        }),
        typeof ctx?.ui?.openSettings === "function" ? el(doc, "button", {
          type: "button",
          class: "ekdp-ck-link-btn",
          text: "调整卡住时间与悬浮小窗设置",
          onClick: () => {
            void ctx.ui.openSettings("plugins-ekd").catch(() => {
            });
          }
        }) : null
      ]);
      reconcileViewChildren(bodyEl, bodyChildren);
      for (const [key2, parts] of sections) {
        if (parts.section.parentNode !== bodyEl) sections.delete(key2);
      }
      reconcileViewChildren(inner, [header, triage, banners, bodyEl, footer]);
      if (inner.parentNode !== root) root.replaceChildren(inner);
    };
    surfaceListeners.add(draw);
    draw();
    return surfaceRegistry.track(() => {
      surfaceListeners.delete(draw);
      stopWatching();
      hudControllers.get(root)?.dispose?.();
      renderedRoots.delete(root);
      root.remove();
      removeStyle();
    });
  }
  return renderCockpitSurface;
}

// plugins/cockpit-src/src/ui/hud.js
function createFrameScheduler(run) {
  let frame = null;
  let latest;
  return {
    schedule(input) {
      latest = input;
      if (typeof globalThis.requestAnimationFrame !== "function") {
        run(input);
        return;
      }
      if (frame !== null) return;
      frame = globalThis.requestAnimationFrame(() => {
        frame = null;
        const target = latest;
        latest = null;
        run(target);
      });
    },
    dispose() {
      if (frame !== null) globalThis.cancelAnimationFrame?.(frame);
      frame = null;
      latest = null;
    }
  };
}
function createCockpitHud({
  ctx,
  state,
  isDisposed,
  getTheme,
  styleRegistry: styleRegistry2,
  renderedRoots,
  visibleRoots,
  surfaceListeners,
  surfaceRegistry,
  watchSurface,
  hudControllers,
  observedHeights,
  scheduleHudResizeFromDom,
  consumeImmediateResize,
  applyCollapsedLayoutClass,
  persistFloatingPrefs,
  dismissHudHints,
  dismissAllIssues,
  notifyRender,
  refreshAll,
  setHudCollapsed,
  toggleHudPin,
  openCockpitFromHud,
  closeNativeHud,
  openMainArea,
  closeFloatingHud,
  hasNativeHudApi,
  updateLiveClocks,
  renderHudApprovalRow,
  renderHudStalledRow,
  renderHudRunningRow
}) {
  function countDistinctSessions(items) {
    return new Set((items || []).map((item) => item?.sessionId).filter(Boolean)).size;
  }
  function buildListSignature(filter) {
    const common = (row) => [row.key, row.sessionId, row.sessionTitle, row.source, row.relayTag, row.keepaliveTag, row.recoveryTag];
    const issue = (row) => [
      common(row),
      row.badgeLabel,
      row.level,
      row.reasonCode,
      row.reason,
      issueEvidence(row),
      row.sinceMs,
      row.terminalError,
      row.guardDetails,
      row.guardGeneration,
      row.runId,
      row.startedAtMs,
      row.endedAtMs,
      row.turnId,
      row.turnStartedMs,
      row.sessionUpdatedAtMs,
      row.canAbortSession,
      canDismissIssue(row)
    ];
    const theme = getTheme();
    return JSON.stringify([
      filter,
      state.loading,
      state.disconnected,
      state.error,
      state.hudHint,
      state.guardSyncError,
      state.confirmKey,
      theme?.scheme ?? theme?.theme ?? theme,
      [...state.busyActions],
      [...state.readback],
      [...state.cardErrors],
      cockpitEmptyTitle(state),
      (filter === "all" || filter === "approvals") && state.approvals.map((row) => [
        common(row),
        row.interactionId,
        row.kind,
        row.canDirectApprove,
        row.toolName,
        row.summary,
        row.waitingSinceMs
      ]),
      (filter === "all" || filter === "stalled") && state.stalledOrError.map(issue),
      (filter === "all" || filter === "suspected") && state.suspected.map(issue),
      (filter === "all" || filter === "running") && state.running.map((row) => [
        common(row),
        row.isBackground,
        row.coverageLimited,
        row.activeTaskCount,
        row.subtaskErrorCount,
        row.subtaskConcernCount,
        row.startedAtMs,
        hudRunningSnippet(row)
      ])
    ]);
  }
  function renderHudListContent(doc) {
    const nodes = [];
    const notice = [state.hudHint, state.guardSyncError].filter(Boolean).join(" · ");
    if (notice) {
      nodes.push(el(doc, "div", { class: "ekdp-ck-hud-notice", role: "status" }, [
        el(doc, "span", { text: notice }),
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-hud-icon-btn ekdp-ck-hud-nodrag",
          "aria-label": "关闭提示",
          onClick: dismissHudHints
        }, [svgIcon(doc, CLOSE_ICON_PATH, 11)])
      ]));
    }
    if (state.loading && !state.lastUpdatedMs && !state.guardAlerts.length && !state.relayRun) {
      nodes.push(el(doc, "div", { class: "ekdp-ck-hud-calm", text: "正在读取所有对话状态…" }));
      return { nodes, visibleCount: 0 };
    }
    if (state.disconnected || state.error && state.scannedCount === 0) {
      nodes.push(el(doc, "div", { class: "ekdp-ck-hud-row" }, [
        el(doc, "span", { class: "ekdp-ck-hud-calm", text: state.disconnected ? "核心暂未连接，等待重连…" : state.error || "刷新暂不可用" }),
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-xs",
          text: "重试",
          onClick: () => void refreshAll({ manual: true, forceViews: true })
        })
      ]));
      return { nodes, visibleCount: 0 };
    }
    if (state.error) {
      nodes.push(el(doc, "div", { class: "ekdp-ck-hud-notice", role: "status" }, [
        el(doc, "span", { text: `刷新失败（保留上次状态）：${state.error}` }),
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-xs ekdp-ck-hud-nodrag",
          text: "重试",
          onClick: () => void refreshAll({ manual: true, forceViews: true })
        })
      ]));
    }
    const filter = state.hudFilter;
    if (filter === "stalled" && state.stalledOrError.length > 0) {
      const dismissable = state.stalledOrError.filter((item) => canDismissIssue(item));
      if (dismissable.length > 0) {
        const snapshot = dismissable.slice();
        const sessionCount = countDistinctSessions(state.stalledOrError);
        nodes.push(el(doc, "div", { class: "ekdp-ck-hud-batch-bar ekdp-ck-hud-nodrag" }, [
          el(doc, "span", { text: `${sessionCount} 个会话，${state.stalledOrError.length} 条异常` }),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn is-ghost is-xs ekdp-ck-hud-nodrag",
            "data-ekdp-hud-action": "dismiss-all-issues",
            title: "忽略当前列出的全部已结束报错",
            text: `全部忽略（${snapshot.length}）`,
            onClick: (event) => {
              event?.stopPropagation?.();
              void dismissAllIssues?.(snapshot);
            }
          })
        ]));
      }
    }
    const rows = [];
    if (filter === "all" || filter === "approvals") {
      for (const item of state.approvals) {
        rows.push([item, renderHudApprovalRow]);
      }
    }
    if (filter === "all" || filter === "stalled") {
      for (const item of state.stalledOrError) {
        rows.push([item, renderHudStalledRow]);
      }
    }
    if (filter === "all" || filter === "suspected") {
      for (const item of state.suspected) rows.push([item, renderHudStalledRow]);
    }
    if (filter === "all" || filter === "running") {
      for (const item of state.running) {
        rows.push([item, renderHudRunningRow]);
      }
    }
    if (rows.length > 0) {
      return { nodes, rows, visibleCount: rows.length };
    }
    if (filter !== "all") {
      nodes.push(el(doc, "button", {
        type: "button",
        class: "ekdp-ck-hud-empty-filter",
        text: "当前无此类对话 · 点击查看全部",
        onClick: () => {
          state.hudFilter = "all";
          notifyRender();
        }
      }));
      return { nodes, visibleCount: 0 };
    }
    nodes.push(el(doc, "div", { class: "ekdp-ck-hud-calm" }, [
      el(doc, "span", { class: "ekdp-ck-dot is-success", "aria-hidden": "true" }),
      el(doc, "span", { text: cockpitEmptyTitle(state) })
    ]));
    return { nodes, visibleCount: 0 };
  }
  function renderStatusCapsules(doc, { collapsed = false, onSelect } = {}) {
    if (collapsed && state.disconnected) {
      return el(doc, "span", { class: "ekdp-ck-hud-calm-tag is-danger", text: "未连接" });
    }
    const allZero = state.approvals.length === 0 && state.stalledOrError.length === 0 && state.suspected.length === 0 && state.running.length === 0;
    const makeCapsule = (key2, label, count, toneClass, extraTitle = "") => {
      const selected = !collapsed && state.hudFilter === key2;
      const cls = [
        "ekdp-ck-hud-pill",
        "ekdp-ck-hud-nodrag",
        count > 0 ? toneClass : allZero ? "is-calm" : "",
        selected ? "is-selected" : ""
      ].filter(Boolean).join(" ");
      const baseTitle = collapsed ? count ? `展开并只看「${label}」对话` : "展开查看全部对话" : selected ? "点击恢复查看全部" : `只看「${label}」对话`;
      const fullTitle = extraTitle ? `${extraTitle} · ${baseTitle}` : baseTitle;
      return el(doc, "button", {
        type: "button",
        role: "tab",
        class: cls,
        "data-ekdp-hud-filter": key2,
        "aria-selected": String(selected),
        "aria-label": extraTitle ? `${label} ${count}（${extraTitle}）` : `${label} ${count}`,
        title: fullTitle,
        text: `${label} ${count}`,
        onClick: () => {
          if (collapsed) {
            state.hudFilter = count ? key2 : "all";
            if (typeof onSelect === "function") onSelect(state.hudFilter);
            else notifyRender();
            return;
          }
          state.hudFilter = selected ? "all" : key2;
          if (typeof onSelect === "function") onSelect(key2);
          else notifyRender();
        }
      });
    };
    const errorSessions = countDistinctSessions(state.stalledOrError);
    const errorTitle = state.stalledOrError.length > 0 ? `${errorSessions} 个会话，${state.stalledOrError.length} 条异常` : "";
    return el(doc, "div", {
      class: "ekdp-ck-hud-pills",
      role: "tablist",
      "aria-label": "按状态筛选对话"
    }, [
      makeCapsule("approvals", "审批", state.approvals.length, "is-warning"),
      makeCapsule("stalled", "异常", state.stalledOrError.length, "is-danger", errorTitle),
      ...state.suspected.length ? [makeCapsule("suspected", "关注", state.suspected.length, "is-warning")] : [],
      makeCapsule("running", "运行", state.running.length, "is-accent")
    ]);
  }
  function ensureHudController(root, doc) {
    let ctrl = hudControllers.get(root);
    if (ctrl) return ctrl;
    const barHost = doc.createElement("header");
    barHost.className = "ekdp-ck-hud-bar";
    const bodyEl = doc.createElement("div");
    bodyEl.className = "ekdp-ck-hud-body";
    const contentEl = doc.createElement("div");
    contentEl.className = "ekdp-ck-hud-content";
    bodyEl.append(contentEl);
    let ro = null;
    if (typeof globalThis.ResizeObserver === "function") {
      ro = new globalThis.ResizeObserver((entries) => {
        if (isDisposed() || !root.isConnected) return;
        for (const entry of entries || []) {
          const h = entry?.contentRect?.height;
          if (entry?.target && Number.isFinite(h) && h > 0) {
            observedHeights.set(entry.target, h);
          }
        }
        if (!state.hudCollapsed) {
          scheduleHudResizeFromDom(root);
        }
      });
      ro.observe(contentEl);
      ro.observe(barHost);
    }
    ctrl = {
      barHost,
      bodyEl,
      contentEl,
      cachedSig: "",
      cachedVisibleCount: 0,
      enterFrame: null,
      wasCollapsed: state.hudCollapsed,
      dispose() {
        if (ctrl.enterFrame !== null) {
          globalThis.cancelAnimationFrame?.(ctrl.enterFrame);
          ctrl.enterFrame = null;
        }
        try {
          ro?.disconnect?.();
        } catch {
        }
        ctrl.cachedSig = "";
        hudControllers.delete(root);
      }
    };
    hudControllers.set(root, ctrl);
    return ctrl;
  }
  function renderNativeHudBody(doc, root) {
    root.className = "ekdp-ck-root ekdp-p-root is-hud";
    root.setAttribute("data-ekdp-hud", "true");
    const ctrl = ensureHudController(root, doc);
    const collapsed = state.hudCollapsed;
    const totalActionable = state.approvals.length + state.stalledOrError.length + state.suspected.length + state.running.length;
    const allCalm = !state.disconnected && totalActionable === 0;
    const pulseClass = state.disconnected ? "is-danger" : state.approvals.length > 0 ? "is-warning is-live" : state.stalledOrError.length > 0 ? "is-danger" : state.suspected.length > 0 ? "is-warning" : state.running.length > 0 ? "is-accent is-live" : "is-success";
    const pinTitle = state.hudPinned ? "已置顶，点击取消置顶" : "未置顶，点击置顶窗口";
    const collapseTitle = collapsed ? "展开悬浮小窗" : "收起悬浮小窗";
    ctrl.barHost.setAttribute("data-ekdp-hud-calm", String(allCalm));
    const leftNodes = [
      el(doc, "span", {
        class: `ekdp-ck-dot ${pulseClass}`,
        title: state.disconnected ? "核心暂未连接" : allCalm ? "所有对话运行平稳" : "任务状态指示",
        "aria-hidden": "true"
      })
    ];
    const expandCollapseBtn = el(doc, "button", {
      type: "button",
      class: "ekdp-ck-hud-icon-btn ekdp-ck-hud-nodrag",
      "data-ekdp-hud-action": "toggle-collapse",
      title: collapseTitle,
      "aria-label": collapseTitle,
      "aria-expanded": String(!collapsed),
      onClick: () => setHudCollapsed(!state.hudCollapsed, { persist: true, immediateResize: true })
    }, [svgIcon(doc, collapsed ? CHEVRON_DOWN_PATH : CHEVRON_UP_PATH, 13)]);
    const controlButtons = collapsed ? [expandCollapseBtn] : [
      el(doc, "button", {
        type: "button",
        class: `ekdp-ck-hud-icon-btn ekdp-ck-hud-pin ekdp-ck-hud-nodrag${state.hudPinned ? " is-pinned" : ""}`,
        "data-ekdp-hud-action": "pin",
        title: pinTitle,
        "aria-label": pinTitle,
        "aria-pressed": String(state.hudPinned),
        disabled: state.hudPinBusy,
        onClick: () => void toggleHudPin()
      }, [svgIcon(doc, PIN_ICON_PATH, 13)]),
      expandCollapseBtn,
      el(doc, "button", {
        type: "button",
        class: "ekdp-ck-hud-icon-btn ekdp-ck-hud-nodrag",
        "data-ekdp-hud-action": "open-full",
        title: "打开完整任务总览",
        "aria-label": "打开完整任务总览",
        onClick: () => void openCockpitFromHud()
      }, [svgIcon(doc, EXPAND_ICON_PATH, 13)])
    ];
    controlButtons.push(el(doc, "button", {
      type: "button",
      class: "ekdp-ck-hud-icon-btn ekdp-ck-hud-nodrag",
      "data-ekdp-hud-action": "close",
      title: "关闭悬浮小窗",
      "aria-label": "关闭悬浮小窗",
      onClick: () => void closeNativeHud()
    }, [svgIcon(doc, CLOSE_ICON_PATH, 13)]));
    reconcileViewChildren(ctrl.barHost, [
      el(doc, "div", { class: "ekdp-ck-hud-left" }, leftNodes),
      renderStatusCapsules(doc, {
        collapsed,
        onSelect: () => {
          if (state.hudCollapsed) {
            setHudCollapsed(false, { persist: true, immediateResize: true });
          } else {
            notifyRender();
          }
        }
      }),
      el(doc, "div", { class: "ekdp-ck-hud-grip", "aria-hidden": "true" }),
      el(doc, "div", { class: "ekdp-ck-hud-controls ekdp-ck-hud-nodrag" }, controlButtons)
    ]);
    if (collapsed) {
      if (ctrl.enterFrame !== null) {
        globalThis.cancelAnimationFrame?.(ctrl.enterFrame);
        ctrl.enterFrame = null;
      }
      ctrl.bodyEl.classList.remove("is-entering");
      if (root.children.length !== 1 || root.children[0] !== ctrl.barHost) {
        ctrl.bodyEl.remove();
        if (ctrl.barHost.parentNode !== root) root.append(ctrl.barHost);
      }
      ctrl.wasCollapsed = true;
      root.setAttribute("data-ekdp-hud-scrollable", "false");
      applyCollapsedLayoutClass(root);
    } else {
      const nextSig = buildListSignature(state.hudFilter);
      const hasApprovals = state.approvals.length > 0 && (state.hudFilter === "all" || state.hudFilter === "approvals");
      const canReuseList = !hasApprovals && ctrl.cachedSig === nextSig;
      let visibleCount = ctrl.cachedVisibleCount;
      if (!canReuseList) {
        const rendered = renderHudListContent(doc);
        visibleCount = rendered.visibleCount;
        reconcileCardRows(ctrl.contentEl, rendered.nodes, rendered.rows || [], state);
        ctrl.cachedSig = nextSig;
        ctrl.cachedVisibleCount = visibleCount;
      }
      if (root.children.length !== 2 || root.children[0] !== ctrl.barHost || root.children[1] !== ctrl.bodyEl) {
        if (ctrl.barHost.parentNode !== root) root.append(ctrl.barHost);
        if (ctrl.bodyEl.parentNode !== root) root.append(ctrl.bodyEl);
      }
      if (canReuseList && ctrl.wasCollapsed) {
        updateLiveClocks?.();
      }
      if (ctrl.wasCollapsed) {
        ctrl.wasCollapsed = false;
        ctrl.bodyEl.classList.add("is-entering");
        if (typeof globalThis.requestAnimationFrame === "function") {
          if (ctrl.enterFrame !== null) globalThis.cancelAnimationFrame?.(ctrl.enterFrame);
          ctrl.enterFrame = globalThis.requestAnimationFrame(() => {
            ctrl.enterFrame = null;
            ctrl.bodyEl.classList.remove("is-entering");
          });
        } else {
          ctrl.bodyEl.classList.remove("is-entering");
        }
      }
      const scrollable = visibleCount > HUD_MAX_VISIBLE_CARDS;
      root.setAttribute("data-ekdp-hud-scrollable", String(scrollable));
      ctrl.bodyEl.classList.toggle("is-scrollable", scrollable);
      applyCollapsedLayoutClass(root);
    }
    const immediate = consumeImmediateResize();
    scheduleHudResizeFromDom(root, { immediate });
  }
  function renderFloatingHud(element) {
    const doc = element.ownerDocument || document;
    const removeStyle = styleRegistry2.acquire(doc, element);
    const root = doc.createElement("aside");
    root.className = "ekdp-ck-float";
    root.setAttribute("role", "region");
    root.setAttribute("aria-label", "任务总览悬浮小窗");
    applyThemeToElement(root, getTheme() || ctx.ui?.theme?.(), ctx);
    element.replaceChildren(root);
    renderedRoots.add(root);
    const stopWatching = watchSurface(root);
    const card = el(doc, "div", { class: "ekdp-ck-float-card" });
    const body = el(doc, "div", { class: "ekdp-ck-float-body ekdp-ck-hud-nodrag" });
    root.append(card);
    const draw = () => {
      if (isDisposed() || !root.isConnected) return;
      const collapsed = state.floatingHudCollapsed;
      const expanded = !collapsed;
      const bar = el(doc, "div", { class: "ekdp-ck-float-bar" }, [
        el(doc, "div", { class: "ekdp-ck-float-left" }, [
          el(doc, "span", {
            class: `ekdp-ck-dot ${state.disconnected ? "is-danger" : state.approvals.length > 0 ? "is-warning is-live" : state.stalledOrError.length > 0 ? "is-danger" : state.suspected.length > 0 ? "is-warning" : state.running.length > 0 ? "is-accent is-live" : "is-success"}`,
            "aria-hidden": "true"
          }),
          renderStatusCapsules(doc, {
            collapsed,
            onSelect: () => {
              if (state.floatingHudCollapsed) {
                state.floatingHudCollapsed = false;
                persistFloatingPrefs();
              }
              notifyRender();
            }
          })
        ]),
        el(doc, "div", { class: "ekdp-ck-hud-controls ekdp-ck-hud-nodrag" }, [
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-hud-icon-btn ekdp-ck-hud-nodrag",
            title: expanded ? "收起悬浮小窗" : "展开悬浮小窗",
            "aria-label": expanded ? "收起悬浮小窗" : "展开悬浮小窗",
            "aria-expanded": String(expanded),
            onClick: () => {
              state.floatingHudCollapsed = !state.floatingHudCollapsed;
              persistFloatingPrefs();
              notifyRender();
            }
          }, [svgIcon(doc, expanded ? CHEVRON_UP_PATH : CHEVRON_DOWN_PATH, 13)]),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-hud-icon-btn ekdp-ck-hud-nodrag",
            title: "打开完整任务总览",
            "aria-label": "打开完整任务总览",
            onClick: () => openMainArea()
          }, [svgIcon(doc, EXPAND_ICON_PATH, 13)]),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-hud-icon-btn ekdp-ck-hud-nodrag",
            title: "关闭悬浮小窗",
            "aria-label": "关闭悬浮小窗",
            onClick: () => closeFloatingHud(true)
          }, [svgIcon(doc, CLOSE_ICON_PATH, 13)])
        ])
      ]);
      const cardChildren = [bar];
      if (expanded) {
        const modeText = hasNativeHudApi() ? "应用内悬浮模式（可随时切换为独立置顶小窗）" : "应用内悬浮模式";
        const { nodes, rows } = renderHudListContent(doc);
        const mode = el(doc, "div", { class: "ekdp-ck-float-mode-note" }, [
          el(doc, "span", { text: modeText }),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-link-btn",
            text: state.refreshing ? "刷新中…" : "刷新",
            onClick: () => void refreshAll({ manual: true, forceViews: true })
          })
        ]);
        reconcileCardRows(body, [mode, ...nodes], rows || [], state);
        cardChildren.push(body);
      }
      card.classList.toggle("is-expanded", expanded);
      reconcileViewChildren(card, cardChildren);
    };
    surfaceListeners.add(draw);
    draw();
    return surfaceRegistry.track(() => {
      surfaceListeners.delete(draw);
      stopWatching();
      renderedRoots.delete(root);
      root.remove();
      removeStyle();
    });
  }
  return { renderNativeHudBody, renderFloatingHud };
}

// plugins/cockpit-src/src/model/relay-status.js
var COMMAND_RECEIVE_RELAY_SNAPSHOT = "kimicode-plus.cockpit.receiveRelaySnapshot";
var COMMAND_RELAY_SNAPSHOT = "kimicode-plus.relay.statusSnapshot";
var COMMAND_RELAY_OPEN = "kimicode-plus.relay.open";
var ACTIVE_STATUSES = /* @__PURE__ */ new Set(["running", "waiting_gate", "awaiting_interaction", "failed"]);
function trim2(value, limit) {
  return typeof value === "string" ? Array.from(value.trim()).slice(0, limit).join("") : "";
}
function formatRelayBadge(run) {
  if (!run) return "";
  const idx = Math.max(0, Number(run.stageIndex) || 0) + 1;
  const total = Math.max(idx, Number(run.stageCount) || 1);
  const name = trim2(run.stageName, 28);
  return name ? `接力 ${idx}/${total} · ${name}` : `接力 ${idx}/${total}`;
}
function normalizeRelaySnapshot(raw, nowMs = Date.now()) {
  if (!raw || typeof raw !== "object") return null;
  if (raw.source !== "kimicode-plus.relay" || raw.version !== 1) return null;
  const updatedAt = Number.isFinite(Number(raw.updatedAt)) && Number(raw.updatedAt) > 0 ? Math.round(Number(raw.updatedAt)) : Math.round(nowMs);
  if (raw.run === null || raw.run === void 0) {
    return { updatedAt, run: null };
  }
  const run = raw.run;
  if (typeof run !== "object") return null;
  const status = trim2(run.status, 32);
  if (!ACTIVE_STATUSES.has(status)) {
    return { updatedAt, run: null };
  }
  const stageCount = Math.max(1, Math.min(20, Math.round(Number(run.stageCount) || 1)));
  const stageIndex = Math.max(0, Math.min(stageCount - 1, Math.round(Number(run.stageIndex) || 0)));
  const startedAtMs = Number.isFinite(Number(run.startedAtMs)) && Number(run.startedAtMs) > 0 ? Math.round(Number(run.startedAtMs)) : updatedAt;
  return {
    updatedAt,
    run: {
      id: trim2(run.id, 120) || "active-relay",
      goal: trim2(run.goal, 120),
      templateName: trim2(run.templateName, 60),
      status,
      stageIndex,
      stageCount,
      stageName: trim2(run.stageName, 60) || `阶段 ${stageIndex + 1}`,
      sessionId: trim2(run.sessionId, 160),
      model: trim2(run.model, 80),
      startedAtMs,
      summary: trim2(run.summary, 240) || "任务接力正在推进中"
    }
  };
}
function mergeRelayStatus(buckets, relayRun, nowMs = Date.now(), { blockedSessionIds = null } = {}) {
  const approvals = Array.isArray(buckets?.approvals) ? buckets.approvals : [];
  const stalledOrError = Array.isArray(buckets?.stalledOrError) ? buckets.stalledOrError : [];
  const suspected = Array.isArray(buckets?.suspected) ? buckets.suspected : [];
  const running = Array.isArray(buckets?.running) ? buckets.running : [];
  if (!relayRun || !ACTIVE_STATUSES.has(relayRun.status)) {
    return { approvals, stalledOrError, suspected, running };
  }
  const relayTag = formatRelayBadge(relayRun);
  const tagIfMatch = (list) => list.map((item) => relayRun.sessionId && item?.sessionId === relayRun.sessionId ? { ...item, relayTag } : item);
  const nextApprovals = tagIfMatch(approvals);
  const nextStalled = tagIfMatch(stalledOrError);
  const nextSuspected = tagIfMatch(suspected);
  const nextRunning = tagIfMatch(running);
  const title = relayRun.goal || relayRun.templateName || "任务接力";
  const sinceMs = relayRun.startedAtMs || nowMs;
  const elapsedMs = Math.max(0, nowMs - sinceMs);
  if (relayRun.status === "waiting_gate") {
    nextApprovals.unshift({
      key: `relay:gate:${relayRun.id}:${relayRun.stageIndex}`,
      source: "relay",
      kind: "relay_gate",
      canDirectApprove: false,
      interactionId: "",
      sessionId: relayRun.sessionId,
      sessionTitle: title,
      cwd: "",
      cwdShort: "",
      model: relayRun.model,
      toolName: relayTag,
      summary: relayRun.summary,
      waitingSinceMs: sinceMs,
      waitingMs: elapsedMs,
      relayTag,
      relayRun
    });
  } else if (relayRun.status === "failed") {
    const alreadyInStalled = Boolean(relayRun.sessionId) && nextStalled.some((item) => item.sessionId === relayRun.sessionId);
    if (!alreadyInStalled) {
      nextStalled.unshift({
        key: `relay:failed:${relayRun.id}:${relayRun.stageIndex}`,
        source: "relay",
        level: "confirmed_anomaly",
        kind: "RELAY_FAILED",
        badgeLabel: `接力异常 ${relayRun.stageIndex + 1}/${relayRun.stageCount}`,
        sessionId: relayRun.sessionId,
        sessionTitle: title,
        cwd: "",
        cwdShort: "",
        reason: relayRun.summary,
        sinceMs,
        durationMs: elapsedMs,
        canAbortSession: false,
        stalledTasks: [],
        relayTag,
        relayRun
      });
    }
  } else {
    const coveredByExisting = Boolean(relayRun.sessionId) && (blockedSessionIds?.has(relayRun.sessionId) || nextApprovals.some((item) => item.sessionId === relayRun.sessionId) || nextStalled.some((item) => item.sessionId === relayRun.sessionId) || nextSuspected.some((item) => item.sessionId === relayRun.sessionId) || nextRunning.some((item) => item.sessionId === relayRun.sessionId));
    if (!coveredByExisting) {
      nextRunning.unshift({
        key: `relay:run:${relayRun.id}:${relayRun.stageIndex}`,
        source: "relay",
        sessionId: relayRun.sessionId,
        sessionTitle: title,
        cwd: "",
        cwdShort: "",
        model: relayRun.model,
        activeTool: "",
        isBackground: false,
        activeTaskCount: 0,
        activeTasks: [],
        startedAtMs: sinceMs,
        elapsedMs,
        usage: null,
        relayTag,
        relaySummary: relayRun.summary,
        relayRun
      });
    }
  }
  return {
    approvals: nextApprovals,
    stalledOrError: nextStalled,
    suspected: nextSuspected,
    running: nextRunning
  };
}

// plugins/cockpit-src/src/services/activity.js
var IDLESS_END_WINDOW_MS = 3e4;
var MAX_ENDED_INTERACTIONS = 128;
function turnIdOf(item) {
  return firstNonEmptyString(item?.turn_id, item?.turnId, item?.current_turn_id, item?.currentTurnId);
}
function activityTime(event) {
  const payload = event?.payload;
  return parseTimestampMs(payload?.at ?? payload?.timestamp ?? payload?.ts ?? event?.at ?? event?.timestamp ?? event?.ts);
}
function applyTurnBoundary(hint, event, nowMs, snapshot = {}) {
  const type = event.type;
  const turnId = turnIdOf(event) || turnIdOf(event.payload);
  const publishedMs = activityTime(event);
  if (type === "turn.started") {
    if (publishedMs && hint.turnPublishedMs && publishedMs < hint.turnPublishedMs) return false;
    hint.viewRevision = (hint.viewRevision || 0) + 1;
    hint.pending.clear();
    hint.turnId = turnId;
    hint.turnStartedMs = publishedMs || nowMs;
    hint.turnPublishedMs = publishedMs;
    hint.turnEnd = null;
    hint.lastError = "";
    return true;
  }
  const currentTurn = hint.turnId || snapshot.turnId;
  if (turnId && currentTurn && turnId !== currentTurn || publishedMs && hint.turnPublishedMs && publishedMs < hint.turnPublishedMs || publishedMs && snapshot.updatedAtMs && publishedMs < snapshot.updatedAtMs && !turnId) return false;
  hint.turnEnd = { turnId: turnId || currentTurn, publishedMs, receivedMs: nowMs, listUpdatedMs: snapshot.updatedAtMs || 0 };
  hint.turnPublishedMs = Math.max(Number(hint.turnPublishedMs) || 0, publishedMs);
  hint.turnStartedMs = 0;
  hint.activeTool = "";
  const payload = event.payload || {};
  hint.lastError = type === "turns.failed" ? payload.code ? `回合异常（错误码 ${payload.code}）` : "回合异常中断" : payload.state === "failed" ? payload.errorCode ? `回合执行失败（${payload.errorCode}）` : "回合执行失败" : "";
  return true;
}
function isEndedTurn(hint, snapshot, nowMs) {
  const end = hint?.turnEnd;
  if (!end) return false;
  if (end.turnId && snapshot.turnId) return end.turnId === snapshot.turnId;
  if (end.publishedMs && snapshot.updatedAtMs) return snapshot.updatedAtMs <= end.publishedMs;
  return nowMs - end.receivedMs <= IDLESS_END_WINDOW_MS && (!snapshot.updatedAtMs || snapshot.updatedAtMs <= end.listUpdatedMs);
}
function rememberEndedInteraction(hint, id, publishedMs, receivedAtMs) {
  hint.pending.delete(id);
  const previous = hint.endedIds.get(id);
  hint.endedIds.delete(id);
  hint.endedIds.set(id, { endedAtMs: Math.max(previous?.endedAtMs || 0, publishedMs), receivedAtMs });
  if (hint.endedIds.size > MAX_ENDED_INTERACTIONS) hint.endedIds.delete(hint.endedIds.keys().next().value);
}
function safeSubscribe(ctx, scopeName, listener) {
  const subscribe = ctx?.events?.on ?? ctx?.events?.subscribe;
  if (typeof subscribe !== "function") return { dispose() {
  } };
  try {
    const handle = subscribe.call(ctx.events, scopeName, listener);
    if (handle && typeof handle.dispose === "function") return handle;
    if (typeof handle === "function") return { dispose: handle };
  } catch (cause) {
    ctx.log?.("warn", `订阅 ${scopeName} 事件失败：${errorText(cause)}`);
  }
  return { dispose() {
  } };
}

// plugins/cockpit-src/src/model/task-progress.js
var ACTIVE_TASK_STATES = /* @__PURE__ */ new Set([
  "running",
  "pending",
  "queued",
  "started",
  "active",
  "in_progress",
  "streaming",
  "blocked",
  "paused",
  "awaiting_approval",
  "waiting_approval",
  "waiting_interaction",
  "approval_pending",
  "approval_required",
  "pending_approval",
  "needs_approval",
  "waiting_for_approval"
]);
function mergeSessionTasks(sessionId, view, snapshot, hint, options) {
  const nowMs = options?.nowMs ?? Date.now();
  const records = /* @__PURE__ */ new Map();
  const snapshotIds = Array.isArray(snapshot) && new Set(snapshot.map(taskSlot));
  for (const list of [view?.tasks, snapshot, hint?.tasks?.values()]) {
    if (!list) continue;
    for (const raw of list) {
      const id = taskSlot(raw);
      if (!id || list === view?.tasks && snapshotIds && !snapshotIds.has(id)) continue;
      records.set(id, mergeTaskInstanceRecord(records.get(id), raw, mergeTaskRecords, nowMs, list === snapshot));
    }
  }
  return [...records.values()].flatMap((record) => {
    if (record.detached === false) return [];
    const runId = taskRunIdOf(record);
    const rawStartedAtMs = taskStartedAtOf(record, nowMs);
    const rawEndedAtMs = taskEndedAtOf(record, nowMs, rawStartedAtMs);
    const obsKey = JSON.stringify([sessionId, record.agentId || "main", record.taskId, runId, rawStartedAtMs]);
    const evaluation = evaluateTaskProgress(record, {
      ...options,
      view,
      observation: options.taskObservations?.get(obsKey),
      coverage: record.observationCoverage || options.coverage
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
      description: firstNonEmptyString(record.description, record.title, record.command, record.resultSummary) || `任务 ${record.taskId.slice(0, 8)}`
    }];
  });
}

// plugins/cockpit-src/src/model/session-classifier.js
function parsePendingInteraction(...values) {
  for (const raw of values) {
    const text2 = firstNonEmptyString(raw);
    if (!text2) continue;
    const lower = text2.toLowerCase();
    if (lower === "none" || lower === "null" || lower === "undefined") {
      return { active: false, explicitNone: true, kind: "", id: "" };
    }
    if (lower === "approval" || lower === "question") {
      return { active: true, explicitNone: false, kind: lower, id: "" };
    }
    return { active: true, explicitNone: false, kind: "approval", id: text2 };
  }
  return { active: false, explicitNone: false, kind: "", id: "" };
}
function viewHasExplicitApprovalSchema(view) {
  return Boolean(view && Object.hasOwn(view, "approvals"));
}
function currentApprovals(view) {
  return Array.isArray(view?.approvals) ? view.approvals.filter((item) => typeof item?.id === "string" && item.id) : [];
}
function viewHasActiveApprovals(view) {
  return viewHasExplicitApprovalSchema(view) ? currentApprovals(view).length > 0 : parsePendingInteraction(view?.session?.pending_interaction).active;
}
function collectLiveViewInteractionIds(view) {
  return new Set(currentApprovals(view).map((item) => item.id));
}
function stripApprovalsFromView(view, targetInteractionId = null) {
  const approvals = targetInteractionId ? currentApprovals(view).filter((item) => item.id !== targetInteractionId) : [];
  const session = view.session && { ...view.session };
  if (session && !approvals.length) {
    session.pending_interaction = "none";
    for (const key2 of ["status", "activity"]) {
      if (WAITING_APPROVAL_STATES.has(String(session[key2]).toLowerCase())) session[key2] = "idle";
    }
  }
  return { ...view, session, approvals };
}
function normalizeSessionItem(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = firstNonEmptyString(raw.id, raw.session_id, raw.sessionId);
  if (!id) return null;
  const status = firstNonEmptyString(raw.status, raw.state).toLowerCase();
  const activity = firstNonEmptyString(raw.activity).toLowerCase();
  const phase = firstNonEmptyString(raw.phase).toLowerCase();
  const cwd = firstNonEmptyString(raw.cwd, raw.workspace, raw.workdir);
  const model = firstNonEmptyString(
    raw.model,
    raw.agent_config?.model,
    raw.agentConfig?.model,
    raw.agent?.model
  );
  const updatedAtMs = parseTimestampMs(
    raw.updated_at ?? raw.updatedAt ?? raw.last_activity ?? raw.lastActivity ?? raw.lastTouched ?? raw.created_at ?? raw.createdAt
  );
  const rawUsage = raw.usage && typeof raw.usage === "object" ? raw.usage : null;
  const contextTokens = Number(rawUsage?.context_tokens ?? rawUsage?.contextTokens);
  const contextLimit = Number(rawUsage?.context_limit ?? rawUsage?.contextLimit);
  const usage = Number.isFinite(contextTokens) && contextTokens >= 0 ? {
    contextTokens,
    contextLimit: Number.isFinite(contextLimit) && contextLimit > 0 ? contextLimit : 0,
    percent: Number.isFinite(contextLimit) && contextLimit > 0 ? Math.min(100, Math.round(contextTokens / contextLimit * 100)) : null
  } : null;
  const pendingInfo = parsePendingInteraction(raw.pending_interaction, raw.pendingInteraction);
  return {
    id,
    title: firstNonEmptyString(raw.title, raw.name) || `会话 ${id.slice(0, 8)}`,
    cwd,
    cwdShort: shortWorkdir(cwd),
    model,
    status,
    activity,
    phase: SESSION_PHASES.has(phase) ? phase : "",
    archived: Boolean(raw.archived),
    busy: Boolean(raw.busy),
    mainTurnActive: Boolean(raw.main_turn_active ?? raw.mainTurnActive),
    pendingInteraction: pendingInfo.active ? pendingInfo.id || pendingInfo.kind : "",
    pendingInteractionKind: pendingInfo.kind,
    pendingInteractionId: pendingInfo.id,
    hasPendingInteraction: pendingInfo.active,
    lastTurnReason: firstNonEmptyString(raw.last_turn_reason, raw.lastTurnReason),
    updatedAtMs,
    usage,
    raw
  };
}
function parseApprovalObject(item, session, activityHint, firstSeenMap, nowMs) {
  const interactionId = typeof item.id === "string" ? item.id.trim() : "";
  const question = item.questions?.[0];
  const isQuestion = item.kind === "question" || Boolean(question);
  const toolName = firstNonEmptyString(item.toolName, activityHint?.toolName, isQuestion ? "交互提问" : "", item.title) || "待审批操作";
  const summary = firstNonEmptyString(item.detail, question?.question, question?.header, item.title !== toolName ? item.title : "");
  const seenKey = `${session.id}:${interactionId || toolName}`;
  const explicitTs = parseTimestampMs(
    item.createdAt ?? item.created_at ?? item.requestedAt ?? item.requested_at ?? item.at ?? item.timestamp
  );
  let waitingSinceMs = explicitTs || activityHint?.sinceMs || 0;
  if (!waitingSinceMs && firstSeenMap) {
    if (!firstSeenMap.has(seenKey)) {
      firstSeenMap.set(seenKey, session.updatedAtMs && session.updatedAtMs <= nowMs ? session.updatedAtMs : nowMs);
    }
    waitingSinceMs = firstSeenMap.get(seenKey);
  }
  if (!waitingSinceMs) waitingSinceMs = session.updatedAtMs || nowMs;
  return {
    key: seenKey,
    sessionId: session.id,
    sessionTitle: session.title,
    cwd: session.cwd,
    cwdShort: session.cwdShort,
    model: session.model,
    interactionId,
    kind: isQuestion ? "question" : "approval",
    toolName,
    summary: summary || "请在确认操作内容后批准或拒绝",
    waitingSinceMs,
    waitingMs: Math.max(0, nowMs - waitingSinceMs),
    canDirectApprove: Boolean(interactionId) && !isQuestion
  };
}
function allEndedSinceView(activityHint, viewFetchedAt) {
  const received = Number(activityHint?.allEndedReceivedMs) || 0;
  return received > 0 && (!viewFetchedAt || received >= viewFetchedAt);
}
function extractPendingApprovals(session, view, activityHint, firstSeenMap, nowMs = Date.now(), viewFetchedAt = 0) {
  const results = [];
  const seenIds = /* @__PURE__ */ new Set();
  const endedByAllSinceView = allEndedSinceView(activityHint, viewFetchedAt);
  const isEndedInHint = (interactionId) => {
    if (activityHint?.optimisticApprovals?.has(interactionId)) return true;
    if (!interactionId || !activityHint?.endedIds) return false;
    const entry = activityHint.endedIds.get(interactionId);
    if (!entry) return false;
    const endedReceived = typeof entry === "number" ? entry : Number(entry.receivedAtMs) || Number(entry.endedAtMs) || 0;
    return !viewFetchedAt || endedReceived >= viewFetchedAt;
  };
  const push = (candidate, { fromLiveHint = false } = {}) => {
    if (!candidate) return;
    if (!fromLiveHint) {
      if (endedByAllSinceView) return;
      if (candidate.interactionId && isEndedInHint(candidate.interactionId)) return;
    }
    const dedupeKey = candidate.interactionId ? `id:${candidate.interactionId}` : `key:${candidate.key}`;
    if (seenIds.has(dedupeKey)) return;
    seenIds.add(dedupeKey);
    results.push(candidate);
  };
  const viewAuthoritative = viewHasExplicitApprovalSchema(view);
  const viewApprovals = currentApprovals(view);
  const viewPendingInfo = parsePendingInteraction(view?.session?.pending_interaction, view?.session?.pendingInteraction);
  const sessionPendingExplicitNone = parsePendingInteraction(session.raw?.pending_interaction).explicitNone;
  const viewExplicitlyCleared = viewAuthoritative && !viewApprovals.length && !viewPendingInfo.active;
  for (const item of viewApprovals) {
    push(parseApprovalObject(item, session, activityHint, firstSeenMap, nowMs));
  }
  if (activityHint?.pending && activityHint.pending.size > 0) {
    for (const [interactionId, info] of activityHint.pending.entries()) {
      if (activityHint.optimisticApprovals?.has(interactionId)) continue;
      const publishedMs = Number(info?.publishedMs) || 0;
      const receivedMs = Number(info?.receivedMs) || Number(info?.sinceMs) || 0;
      const endedEntry = activityHint.endedIds?.get(interactionId);
      if (endedEntry) {
        const endedAt = typeof endedEntry === "number" ? endedEntry : Number(endedEntry.endedAtMs) || 0;
        const endedRecv = typeof endedEntry === "number" ? endedEntry : Number(endedEntry.receivedAtMs) || 0;
        if (publishedMs > 0 ? publishedMs <= endedAt : receivedMs <= endedRecv) continue;
      }
      if (viewExplicitlyCleared) {
        const viewUpdatedMs = parseTimestampMs(view.session?.updated_at ?? view.session?.updatedAt);
        if (!(publishedMs && viewUpdatedMs ? publishedMs > viewUpdatedMs : receivedMs > viewFetchedAt)) continue;
      } else if (!view && sessionPendingExplicitNone && !WAITING_APPROVAL_STATES.has(session?.status) && !WAITING_APPROVAL_STATES.has(session?.activity)) {
        if (!(publishedMs > 0 && session?.updatedAtMs > 0 && publishedMs > session.updatedAtMs)) continue;
      }
      push(parseApprovalObject({
        id: interactionId,
        kind: info.kind,
        toolName: info.toolName,
        createdAt: info.sinceMs
      }, session, info, firstSeenMap, nowMs), { fromLiveHint: true });
    }
  }
  if (results.length === 0) {
    const pendingInfo = view?.session && (view.session.pending_interaction !== void 0 || view.session.pendingInteraction !== void 0) ? viewPendingInfo : parsePendingInteraction(session.pendingInteraction);
    const isPendingQuestion = pendingInfo.kind === "question";
    const pendingId = pendingInfo.id || (!viewAuthoritative ? session.pendingInteractionId || "" : "");
    const viewStatus = firstNonEmptyString(view?.session?.status, view?.session?.activity).toLowerCase();
    const hasApprovalFlag = viewExplicitlyCleared || endedByAllSinceView || pendingId && isEndedInHint(pendingId) ? false : Boolean(
      pendingInfo.active || !viewAuthoritative && session.hasPendingInteraction || WAITING_APPROVAL_STATES.has(view?.session ? viewStatus : session.status) || WAITING_APPROVAL_STATES.has(view?.session ? viewStatus : session.activity)
    );
    if (hasApprovalFlag) {
      push(parseApprovalObject({
        id: pendingId,
        kind: isPendingQuestion ? "question" : "approval",
        toolName: activityHint?.toolName || (isPendingQuestion ? "等待回复" : "待审批操作"),
        detail: isPendingQuestion ? "对话正在等待回复，请打开对话直接回复" : "对话有待确认操作，请刷新或打开对话处理"
      }, session, activityHint, firstSeenMap, nowMs));
    }
  }
  return results;
}
function lastNonProbe(entries) {
  if (!Array.isArray(entries)) return null;
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if (entries[i] && entries[i].origin?.kind !== "keepalive_probe") return entries[i];
  }
  return null;
}
function approvalListIdentity(session) {
  return JSON.stringify([
    session.phase,
    session.status,
    session.activity,
    session.updatedAtMs,
    session.raw.pending_interaction ?? session.raw.pendingInteraction,
    turnIdOf(session.raw)
  ]);
}
function approvalTurnMatches(session, view, hint) {
  const listTurn = turnIdOf(session.raw);
  const last = lastNonProbe(view?.turns);
  const turns = [turnIdOf(view?.session), turnIdOf(view), turnIdOf(last) || last?.id].filter(Boolean);
  const expected = hint?.turnStartedMs && hint.turnId || listTurn;
  if (listTurn && listTurn !== expected) return false;
  return !expected || turns.length > 0 && turns.every((turn) => turn === expected);
}
function detectSessionError(session, view, activityHint, isRunningNow) {
  const viewStatus = firstNonEmptyString(view?.session?.status).toLowerCase();
  const viewActivity = firstNonEmptyString(view?.session?.activity).toLowerCase();
  if (session.status === "recovering" || session.activity === "recovering" || viewStatus === "recovering" || viewActivity === "recovering") {
    return { kind: "recovering", label: "恢复中", reason: "会话正在从异常中断恢复，如持续停滞可尝试中止回合" };
  }
  if (ERROR_SESSION_STATES.has(session.status) || ERROR_SESSION_STATES.has(session.activity) || ERROR_SESSION_STATES.has(viewStatus)) {
    const code = firstNonEmptyString(session.raw?.errorCode, session.raw?.error, view?.turnsError);
    return { kind: "error", label: "报错中断", reason: code || `会话状态异常（${session.status || viewStatus || session.activity}）` };
  }
  if (typeof view?.turnsError === "string" && view.turnsError.trim()) {
    return { kind: "error", label: "报错中断", reason: view.turnsError.trim() };
  }
  if (!isRunningNow) {
    const latestTurn = lastNonProbe(view?.turns);
    if (latestTurn) {
      const turnErr = latestTurn?.error;
      const turnOutcome = firstNonEmptyString(latestTurn?.outcome, latestTurn?.status, latestTurn?.end_reason).toLowerCase();
      if (turnErr && (turnErr.message || turnErr.code)) {
        const parts = [turnErr.code, turnErr.message].filter(Boolean);
        return { kind: "error", label: "报错中断", reason: parts.join("：") };
      }
      if (turnOutcome === "failed" || turnOutcome === "error" || turnOutcome === "timeout" || turnOutcome === "rate_limited") {
        return { kind: "error", label: "报错中断", reason: `最近回合结束异常（${turnOutcome}）` };
      }
    }
    const lastMsg = lastNonProbe(view?.messages);
    if (lastMsg && (lastMsg?.role === "error" || lastMsg?.errorCode)) {
      const msg = firstNonEmptyString(lastMsg.text, lastMsg.errorCode) || "最近消息包含错误";
      return { kind: "error", label: "报错中断", reason: truncateText(msg, 180) };
    }
  }
  if (!isRunningNow && isReasonAnError(session.lastTurnReason)) {
    return { kind: "error", label: "报错中断", reason: `最近回合异常：${session.lastTurnReason}` };
  }
  if (!isRunningNow && activityHint?.lastError) {
    return { kind: "error", label: "报错中断", reason: activityHint.lastError };
  }
  return null;
}
function resolveLastProgressMs(session, view, activityHint, runningSinceMap, nowMs) {
  const candidates = [
    session.updatedAtMs,
    parseTimestampMs(view?.session?.updated_at ?? view?.session?.updatedAt),
    activityHint?.lastActivityMs || 0
  ];
  const lastTurn = lastNonProbe(view?.turns);
  const lastStep = lastNonProbe(lastTurn?.steps);
  candidates.push(parseTimestampMs(lastTurn?.ended_at ?? lastTurn?.started_at));
  candidates.push(parseTimestampMs(lastStep?.ended_at ?? lastStep?.started_at));
  candidates.push(parseTimestampMs(lastNonProbe(view?.messages)?.at));
  const latest = Math.max(0, ...candidates.filter((v) => Number.isFinite(v) && v > 0));
  if (latest > 0) return latest;
  if (runningSinceMap) {
    if (!runningSinceMap.has(session.id)) runningSinceMap.set(session.id, nowMs);
    return runningSinceMap.get(session.id);
  }
  return nowMs;
}
function resolveRunStartMs(session, view, activityHint, runningSinceMap, nowMs) {
  if (activityHint?.turnStartedMs > 0) return activityHint.turnStartedMs;
  const lastTurn = lastNonProbe(view?.turns);
  if (lastTurn) {
    const started = parseTimestampMs(lastTurn?.started_at ?? lastTurn?.startedAt);
    if (started > 0 && !lastTurn?.ended_at && !lastTurn?.endedAt) {
      return started;
    }
  }
  if (runningSinceMap) {
    if (!runningSinceMap.has(session.id)) {
      runningSinceMap.set(session.id, session.updatedAtMs && session.updatedAtMs <= nowMs ? session.updatedAtMs : nowMs);
    }
    return runningSinceMap.get(session.id);
  }
  return session.updatedAtMs || nowMs;
}
function resolveSessionRunningEligibility({
  hasApproval = false,
  phase = "",
  errorInfo = null,
  turnEnded = false,
  mainTurnActive = false,
  hasHealthyBackground = false,
  hasUnexplainedBackground = false,
  hasSessionBlockingIssue = false
} = {}) {
  if (hasApproval || phase === "awaiting_approval") return { canRun: false, isBackground: false };
  if (phase === "error" || phase === "idle" || errorInfo || hasSessionBlockingIssue) {
    return { canRun: false, isBackground: false };
  }
  if (!turnEnded && mainTurnActive) {
    return { canRun: true, isBackground: false };
  }
  if (hasHealthyBackground || hasUnexplainedBackground) {
    return { canRun: true, isBackground: true };
  }
  return { canRun: false, isBackground: false };
}
function classifyCockpitSessions({
  rawSessions,
  viewsById = /* @__PURE__ */ new Map(),
  viewFetchedAtById = /* @__PURE__ */ new Map(),
  staleApprovalViews = /* @__PURE__ */ new Set(),
  staleDisplayViews = /* @__PURE__ */ new Set(),
  tasksById = /* @__PURE__ */ new Map(),
  activityById = /* @__PURE__ */ new Map(),
  firstSeenApprovals = /* @__PURE__ */ new Map(),
  runningSinceMap = /* @__PURE__ */ new Map(),
  stallMinutes = DEFAULT_SETTINGS.stallMinutes,
  subagentStallMinutes = DEFAULT_SETTINGS.subagentStallMinutes,
  taskObservations = /* @__PURE__ */ new Map(),
  hiddenStore = null,
  observeTerminal = null,
  nowMs = Date.now()
}) {
  const approvals = [];
  const stalledOrError = [];
  const suspected = [];
  const running = [];
  const recentIdle = [];
  const idleCandidates = [];
  const archivedLocalIndex = /* @__PURE__ */ new Map();
  const sessionMetaById = /* @__PURE__ */ new Map();
  let scannedCount = 0;
  let nextExpiryMs = 0;
  const trackExpiry = (ms) => {
    if (ms > nowMs && (!nextExpiryMs || ms < nextExpiryMs)) nextExpiryMs = ms;
  };
  for (const raw of rawSessions || []) {
    const session = normalizeSessionItem(raw);
    if (!session) continue;
    scannedCount += 1;
    const view = viewsById.get(session.id) || null;
    const viewFetchedAt = Number(viewFetchedAtById?.get?.(session.id)) || 0;
    const extraTasks = tasksById.get(session.id);
    const activityHint = activityById.get(session.id) || null;
    const turnId = turnIdOf(raw);
    const turnEnded = isEndedTurn(activityHint, { turnId, updatedAtMs: session.updatedAtMs }, nowMs);
    const listIdle = session.phase ? session.phase === "idle" : !session.busy && !session.mainTurnActive && (session.status === "idle" || session.activity === "idle");
    const currentView = turnEnded || listIdle ? null : view;
    const viewSession = currentView?.session;
    const viewPhase = firstNonEmptyString(viewSession?.phase, currentView?.phase).toLowerCase();
    const viewUpdatedMs = parseTimestampMs(viewSession?.updated_at ?? viewSession?.updatedAt);
    const viewTurnId = turnIdOf(viewSession);
    const viewIsFreshForList = (!viewUpdatedMs || !session.updatedAtMs || viewUpdatedMs >= session.updatedAtMs) && (!viewFetchedAt || !session.updatedAtMs || viewFetchedAt >= session.updatedAtMs || viewUpdatedMs > session.updatedAtMs) && (!viewTurnId || !turnId || viewTurnId === turnId);
    const currentPhaseEvidence = viewIsFreshForList && (viewUpdatedMs || viewFetchedAt || !session.updatedAtMs);
    const reportedPhase = session.phase || (currentPhaseEvidence && SESSION_PHASES.has(viewPhase) ? viewPhase : "");
    const phase = turnEnded && (reportedPhase === "running" || reportedPhase === "awaiting_approval") ? "" : reportedPhase;
    let isBackground = phase === "background";
    const viewPendingInfo = viewSession?.pending_interaction !== void 0 || viewSession?.pendingInteraction !== void 0 ? parsePendingInteraction(viewSession.pending_interaction, viewSession.pendingInteraction) : null;
    const viewConfirmed = Boolean(currentView && currentPhaseEvidence && !staleApprovalViews.has(session.id) && approvalTurnMatches(session, currentView, activityHint) && !(!session.phase && session.status === "error" && !session.hasPendingInteraction) && (!viewSession?.id || viewSession.id === session.id));
    const viewNewerApproval = viewConfirmed && viewPhase === "awaiting_approval" && viewUpdatedMs > session.updatedAtMs && !turnEnded && session.phase !== "error" && session.phase !== "idle";
    const listPending = parsePendingInteraction(raw.pending_interaction, raw.pendingInteraction);
    const viewCanSupplyApproval = viewConfirmed && !listPending.explicitNone && viewPhase !== "idle" && viewPhase !== "error";
    const effectivePhase = viewNewerApproval ? "awaiting_approval" : phase;
    const preferDetail = currentPhaseEvidence && !staleDisplayViews.has(session.id) && (!session.updatedAtMs || viewFetchedAt > session.updatedAtMs);
    const display = (listValue, ...details) => preferDetail ? firstNonEmptyString(...details, listValue) : firstNonEmptyString(listValue, ...details);
    const cwd = display(session.cwd, viewSession?.cwd);
    const mergedSession = viewSession ? {
      ...session,
      title: display(firstNonEmptyString(raw.title, raw.name), viewSession.title, viewSession.name) || session.title,
      cwd,
      cwdShort: shortWorkdir(cwd),
      model: display(session.model, viewSession.model, currentView.agent?.model, viewSession.agent_config?.model),
      busy: viewIsFreshForList ? Boolean(viewSession.busy ?? session.busy) : session.busy,
      mainTurnActive: viewIsFreshForList ? Boolean(viewSession.main_turn_active ?? session.mainTurnActive) : session.mainTurnActive,
      status: firstNonEmptyString(viewIsFreshForList ? viewSession.status : session.status, session.status).toLowerCase(),
      activity: firstNonEmptyString(viewIsFreshForList ? viewSession.activity : session.activity, session.activity).toLowerCase(),
      usage: session.usage || (viewSession.usage ? normalizeSessionItem(viewSession)?.usage : null),
      ...viewPendingInfo && viewCanSupplyApproval ? {
        pendingInteraction: viewPendingInfo.active ? viewPendingInfo.id || viewPendingInfo.kind : "",
        pendingInteractionKind: viewPendingInfo.kind,
        pendingInteractionId: viewPendingInfo.id,
        hasPendingInteraction: viewPendingInfo.active
      } : {}
    } : session;
    const tasks = effectivePhase === "idle" || !effectivePhase && listIdle ? [] : mergeSessionTasks(mergedSession.id, isBackground ? view : currentView, extraTasks, activityHint, {
      nowMs,
      shellStallMinutes: stallMinutes,
      subagentStallMinutes,
      taskObservations
    });
    const activeTasks = tasks.filter((task) => task.active);
    if (!effectivePhase && activeTasks.length && !session.busy && !session.mainTurnActive && !ACTIVE_SESSION_STATES.has(session.activity) && !ACTIVE_SESSION_STATES.has(session.status)) isBackground = true;
    const effectiveViewForApprovals = viewCanSupplyApproval ? currentView : null;
    const sessionApprovals = effectivePhase === "awaiting_approval" || !effectivePhase && !turnEnded ? extractPendingApprovals(mergedSession, effectiveViewForApprovals, activityHint, firstSeenApprovals, nowMs, viewFetchedAt) : [];
    if (effectivePhase === "awaiting_approval" && sessionApprovals.length === 0 && !allEndedSinceView(activityHint, viewFetchedAt) && !activityHint?.endedIds?.has(session.pendingInteractionId) && !(session.pendingInteractionId ? activityHint?.optimisticApprovals?.has(session.pendingInteractionId) : activityHint?.optimisticApprovals?.size)) {
      const source = session.hasPendingInteraction ? session : mergedSession;
      sessionApprovals.push(parseApprovalObject(
        { id: source.pendingInteractionId, kind: source.pendingInteractionKind },
        mergedSession,
        activityHint,
        firstSeenApprovals,
        nowMs
      ));
    }
    const confirmations = currentApprovals(effectiveViewForApprovals);
    const listIdConfirmed = !listPending.id || confirmations.some((item) => item.id === listPending.id);
    for (const approval of sessionApprovals) {
      const detail = confirmations.find((item) => item.id === approval.interactionId);
      const hint = activityHint?.pending?.get(approval.interactionId);
      const asksQuestion = listPending.kind === "question" || viewPendingInfo?.kind === "question" || hint?.kind === "question";
      const matchesPending = !viewPendingInfo?.id || viewPendingInfo.id === approval.interactionId || confirmations.some((item) => item.id === viewPendingInfo.id);
      const legacyDetail = Boolean(approval.interactionId) && !viewHasExplicitApprovalSchema(effectiveViewForApprovals) && viewPendingInfo?.id === approval.interactionId && (!listPending.id || listPending.id === approval.interactionId);
      const expectedTurn = activityHint?.turnStartedMs && activityHint.turnId || turnId;
      const wrongTurn = expectedTurn && turnIdOf(detail) && turnIdOf(detail) !== expectedTurn;
      approval.confirmed = Boolean(viewCanSupplyApproval && !wrongTurn && (detail || legacyDetail) && (listIdConfirmed || legacyDetail) && matchesPending && !viewPendingInfo?.explicitNone);
      approval.canDirectApprove = Boolean(approval.canDirectApprove && approval.confirmed && !asksQuestion);
      approval.viewRevision = activityHint?.viewRevision || 0;
      approval.listIdentity = approvalListIdentity(session);
      approval.evidence = approval.confirmed ? effectiveViewForApprovals : null;
    }
    const hasApproval = sessionApprovals.length > 0;
    approvals.push(...sessionApprovals);
    const viewStatus = viewIsFreshForList ? firstNonEmptyString(currentView?.session?.status).toLowerCase() : "";
    const viewActivity = viewIsFreshForList ? firstNonEmptyString(currentView?.session?.activity).toLowerCase() : "";
    const viewIdle = viewStatus === "idle" || viewActivity === "idle";
    const explicitMainTurn = effectivePhase === "running" || !effectivePhase && !turnEnded && Boolean(
      session.mainTurnActive || viewIsFreshForList && currentView?.session?.main_turn_active || ACTIVE_SESSION_STATES.has(session.activity) || ACTIVE_SESSION_STATES.has(viewActivity) || !listIdle && !isBackground && ACTIVE_SESSION_STATES.has(session.status) || !viewIdle && !isBackground && ACTIVE_SESSION_STATES.has(viewStatus)
    );
    const mainTurnActive = explicitMainTurn || !effectivePhase && !turnEnded && Boolean(session.busy || viewIsFreshForList && currentView?.session?.busy) && !isBackground && !tasks.some((t) => t.level === "confirmed_anomaly" || taskHasBlockingState(t));
    const isRunning = effectivePhase ? effectivePhase === "running" || isBackground : activeTasks.length > 0 || !turnEnded && mainTurnActive;
    const visibleIssueTasks = [];
    for (const task of tasks) {
      observeTaskRestart(task, hiddenStore, nowMs);
      if (task.level === "long_running") continue;
      if (task.interactionId && sessionApprovals.some((approval) => approval.interactionId === task.interactionId)) continue;
      const taskItem = {
        ...task,
        sessionId: mergedSession.id,
        turnId: firstNonEmptyString(task.turnId, task.turn_id)
      };
      if (task.endedAtMs) observeTerminal?.(taskItem, nowMs);
      const visibility = evaluateTerminalErrorVisibility(taskItem, { hiddenStore, nowMs });
      if (visibility.eligible && visibility.visible) {
        const wakeAt = visibility.nextCheckAtMs || visibility.expiresAtMs;
        if (wakeAt > nowMs) trackExpiry(wakeAt);
      }
      if (!visibility.visible) {
        if (visibility.archived) {
          archivedLocalIndex.set(guardAlertKey(taskItem), { ...taskItem, archived: true });
        }
        continue;
      }
      visibleIssueTasks.push({
        ...task,
        failureAtMs: visibility.failureAtMs,
        expiresAtMs: visibility.expiresAtMs
      });
    }
    const confirmed = visibleIssueTasks.filter((task) => task.level === "confirmed_anomaly").sort((a, b) => b.stalledMs - a.stalledMs);
    const concerns = visibleIssueTasks.filter((task) => task.level === "suspected_stall").sort((a, b) => b.stalledMs - a.stalledMs);
    const healthyBackgroundTasks = activeTasks.filter((t) => t.level !== "confirmed_anomaly" && !taskHasBlockingState(t));
    const hasOutstandingTasks = tasks.some((t) => t.active || taskHasBlockingState(t) || t.retrying || /^(running|started|retrying|pending|queued|active|in_progress|streaming)$/.test(t.rawStatus));
    const hasHealthyBackground = healthyBackgroundTasks.length > 0;
    const hasUnexplainedBackground = isBackground && tasks.length === 0 && !confirmed.length && !concerns.length;
    if (mergedSession.archived && !hasApproval && !isRunning && !confirmed.length) {
      continue;
    }
    const end = activityHint?.turnEnd;
    const newerTurn = end && !turnEnded && session.updatedAtMs > (end.publishedMs || end.receivedMs) && (end.turnId && turnId && end.turnId !== turnId || listIdle && /^(completed|succeeded|success)$/i.test(session.lastTurnReason));
    const errorHint = newerTurn ? null : activityHint;
    const errorInfo = effectivePhase === "error" ? {
      kind: "error",
      label: "报错中断",
      reason: firstNonEmptyString(errorHint?.lastError, currentView?.turnsError, session.lastTurnReason, "会话异常中断")
    } : !effectivePhase ? detectSessionError(session, viewIsFreshForList ? currentView : null, errorHint, mainTurnActive || hasHealthyBackground) : null;
    const eligibility = resolveSessionRunningEligibility({
      hasApproval,
      phase: effectivePhase,
      errorInfo,
      turnEnded,
      mainTurnActive,
      hasHealthyBackground,
      hasUnexplainedBackground,
      hasSessionBlockingIssue: false
    });
    if (!eligibility.canRun) {
      runningSinceMap.delete(mergedSession.id);
    }
    const lastProgressMs = resolveLastProgressMs(mergedSession, currentView, activityHint, eligibility.canRun ? runningSinceMap : null, nowMs);
    const sessionFields = {
      sessionId: mergedSession.id,
      sessionTitle: mergedSession.title,
      cwd: mergedSession.cwd,
      cwdShort: mergedSession.cwdShort,
      model: mergedSession.model,
      isBackground: eligibility.isBackground
    };
    sessionMetaById.set(mergedSession.id, {
      tasks,
      phase: effectivePhase,
      errorInfo,
      hasApproval,
      turnEnded,
      mainTurnActive,
      hasHealthyBackground,
      hasUnexplainedBackground,
      healthyBackgroundTasks,
      hasOutstandingTasks,
      explicitMainTurn
    });
    if (errorInfo) {
      stalledOrError.push({
        ...sessionFields,
        key: `stalled:${session.id}`,
        kind: errorInfo.kind,
        level: "confirmed_anomaly",
        badgeLabel: errorInfo.label,
        reason: errorInfo.reason,
        sinceMs: lastProgressMs,
        durationMs: Math.max(0, nowMs - lastProgressMs),
        canAbortSession: isRunning && !isBackground || errorInfo.kind === "recovering",
        turnId: firstNonEmptyString(turnEnded && end?.turnId, errorHint?.turnId, turnId),
        turnStartedMs: activityHint?.turnStartedMs || 0,
        sessionUpdatedAtMs: session.updatedAtMs || 0,
        stalledTasks: [],
        activeTasks
      });
    }
    for (const task of [...confirmed, ...concerns]) {
      const collection = task.level === "confirmed_anomaly" ? stalledOrError : suspected;
      const issue = {
        ...sessionFields,
        key: `task:${taskInstanceKey({ ...task, sessionId: mergedSession.id }, nowMs)}`,
        taskId: task.taskId,
        agentId: task.agentId || "main",
        kind: "task_stalled",
        level: task.level,
        reasonCode: task.reasonCode,
        badgeLabel: task.label,
        reason: `${task.description} · ${task.reason}`,
        sinceMs: task.lastProgressMs || (task.stalledMs ? nowMs - task.stalledMs : 0),
        durationMs: task.stalledMs,
        evidenceSource: task.evidenceSource,
        lastProgressMs: task.lastProgressMs,
        canAbortSession: false,
        status: task.status,
        rawStatus: task.rawStatus,
        outcome: task.outcome,
        rawOutcome: task.rawOutcome,
        phase: task.phase,
        rawPhase: task.rawPhase,
        stateReason: task.stateReason,
        active: task.active,
        terminal: task.terminal,
        detached: task.detached,
        retrying: task.retrying,
        interactionId: task.interactionId,
        startedAtMs: task.startedAtMs || 0,
        endedAtMs: task.endedAtMs || 0,
        invalidDuration: task.invalidDuration,
        rawEndedAt: task.rawEndedAt || 0,
        updatedAtMs: task.updatedAtMs || 0,
        failureAtMs: task.failureAtMs || 0,
        expiresAtMs: task.expiresAtMs || 0,
        runId: task.runId || "",
        turnId: firstNonEmptyString(task.turnId, task.turn_id),
        stalledTasks: [task],
        activeTasks
      };
      issue.terminalError = isDefinitelyTerminalError(issue, nowMs);
      collection.push(issue);
    }
    if (eligibility.canRun) {
      const startedAtMs = eligibility.isBackground ? Math.min(lastProgressMs, ...activeTasks.map((task) => task.startedAtMs || lastProgressMs)) : resolveRunStartMs(mergedSession, currentView, activityHint, runningSinceMap, nowMs);
      running.push({
        key: `running:${mergedSession.id}`,
        sessionId: mergedSession.id,
        sessionTitle: mergedSession.title,
        cwd: mergedSession.cwd,
        cwdShort: mergedSession.cwdShort,
        model: mergedSession.model,
        activeTool: eligibility.isBackground ? "" : activityHint?.activeTool || "",
        isBackground: eligibility.isBackground,
        coverageLimited: hasUnexplainedBackground,
        activeTaskCount: activeTasks.length,
        activeTasks,
        subtaskErrorCount: confirmed.length,
        subtaskConcernCount: concerns.length,
        startedAtMs,
        elapsedMs: Math.max(0, nowMs - startedAtMs),
        usage: mergedSession.usage
      });
    } else if (!hasApproval && !mergedSession.archived) {
      const updatedMs = Math.max(mergedSession.updatedAtMs || 0, activityHint?.lastActivityMs || 0);
      const idleRow = {
        key: `recent:${mergedSession.id}`,
        sessionId: mergedSession.id,
        sessionTitle: mergedSession.title,
        cwd: mergedSession.cwd,
        cwdShort: mergedSession.cwdShort,
        model: mergedSession.model,
        updatedAtMs: updatedMs,
        idleMs: updatedMs > 0 ? Math.max(0, nowMs - updatedMs) : 0
      };
      if (!errorInfo && !hasOutstandingTasks) idleCandidates.push(idleRow);
      if (!errorInfo && !hasOutstandingTasks && !confirmed.length && !concerns.length) {
        recentIdle.push(idleRow);
      }
    }
  }
  approvals.sort((a, b) => b.waitingMs - a.waitingMs);
  stalledOrError.sort((a, b) => {
    const rank = (item) => item.kind === "error" ? 0 : item.kind === "recovering" ? 1 : 2;
    const diff = rank(a) - rank(b);
    return diff !== 0 ? diff : b.durationMs - a.durationMs;
  });
  running.sort((a, b) => b.elapsedMs - a.elapsedMs);
  recentIdle.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  idleCandidates.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  suspected.sort((a, b) => b.durationMs - a.durationMs);
  return {
    approvals,
    stalledOrError,
    suspected,
    running,
    recentIdle: recentIdle.slice(0, 6),
    idleCandidates,
    archivedLocalIndex,
    scannedCount,
    nextExpiryMs,
    sessionMetaById
  };
}
function assembleCockpitClassification({
  classified,
  guardAlerts = [],
  liveIds = /* @__PURE__ */ new Set(),
  guardBindings = /* @__PURE__ */ new Map(),
  hiddenStore = null,
  relayRun = null,
  nowMs = Date.now()
} = {}) {
  const mergedGuard = mergeGuardAlerts(
    classified,
    guardAlerts,
    liveIds,
    classified.archivedLocalIndex,
    guardBindings
  );
  const blockedSessionIds = /* @__PURE__ */ new Set();
  const sessionBlockingIds = /* @__PURE__ */ new Set();
  const guardTasks = /* @__PURE__ */ new Map();
  for (const item of mergedGuard.stalledOrError) {
    if (item.kind === "CACHE_MISS_SPIKE") continue;
    if (!item.taskId) {
      sessionBlockingIds.add(item.sessionId);
      blockedSessionIds.add(item.sessionId);
    } else if (item.guardReceipt) {
      if (!guardTasks.has(item.sessionId)) guardTasks.set(item.sessionId, []);
      guardTasks.get(item.sessionId).push(item);
    }
  }
  const qualified = /* @__PURE__ */ new Set();
  for (const [sid, meta] of classified.sessionMetaById) {
    const guards = guardTasks.get(sid) || [];
    const healthy = meta.healthyBackgroundTasks.some((task) => !guards.some((guard) => sameTaskExecution(task, guard)));
    const guardBlocked = guards.some((guard) => !isDefinitelyTerminalError(guard, nowMs));
    const unobserved = meta.hasUnexplainedBackground && !guardBlocked;
    const weakMainBlocked = !meta.explicitMainTurn && meta.mainTurnActive && guards.length > 0;
    const eligibility = resolveSessionRunningEligibility({
      ...meta,
      mainTurnActive: meta.mainTurnActive && !weakMainBlocked,
      hasHealthyBackground: healthy,
      hasUnexplainedBackground: unobserved,
      hasSessionBlockingIssue: sessionBlockingIds.has(sid)
    });
    if (eligibility.canRun) qualified.add(sid);
    else if (weakMainBlocked || meta.errorInfo || meta.phase === "error" || meta.hasApproval || meta.hasOutstandingTasks || guardBlocked) blockedSessionIds.add(sid);
  }
  let nextExpiryMs = classified.nextExpiryMs || 0;
  const trackExpiry = (ms) => {
    if (ms > nowMs && (!nextExpiryMs || ms < nextExpiryMs)) nextExpiryMs = ms;
  };
  const filterVisibleIssues = (list) => {
    const out = [];
    for (const item of list) {
      const hidden = hiddenStore ? hiddenStore.isHidden(item, nowMs) : false;
      const vis = evaluateTerminalErrorVisibility(item, { hiddenStore, nowMs });
      if (vis.eligible && vis.visible) {
        const wakeAt = vis.nextCheckAtMs || vis.expiresAtMs;
        if (wakeAt > nowMs) trackExpiry(wakeAt);
      }
      if (!vis.visible) continue;
      if (hidden) continue;
      out.push({
        ...item,
        ...vis.failureAtMs ? { failureAtMs: vis.failureAtMs } : {},
        ...vis.expiresAtMs ? { expiresAtMs: vis.expiresAtMs } : {},
        terminalError: isDefinitelyTerminalError(item, nowMs)
      });
    }
    return out;
  };
  const visibleStalled = filterVisibleIssues(mergedGuard.stalledOrError);
  const visibleSuspected = filterVisibleIssues(mergedGuard.suspected);
  const snoozeExpiry = hiddenStore?.nextSnoozeExpiryMs?.(nowMs) || 0;
  if (snoozeExpiry > nowMs) trackExpiry(snoozeExpiry);
  const subtaskErrorsBySession = /* @__PURE__ */ new Map();
  const subtaskConcernsBySession = /* @__PURE__ */ new Map();
  for (const item of visibleStalled) {
    if (item.kind === "CACHE_MISS_SPIKE" || !item.taskId) continue;
    let set = subtaskErrorsBySession.get(item.sessionId);
    if (!set) subtaskErrorsBySession.set(item.sessionId, set = /* @__PURE__ */ new Set());
    set.add(taskSlot(item));
  }
  for (const item of visibleSuspected) {
    if (item.kind === "CACHE_MISS_SPIKE" || !item.taskId) continue;
    let set = subtaskConcernsBySession.get(item.sessionId);
    if (!set) subtaskConcernsBySession.set(item.sessionId, set = /* @__PURE__ */ new Set());
    set.add(taskSlot(item));
  }
  const filteredRunning = classified.running.filter((item) => qualified.has(item.sessionId)).map((item) => ({
    ...item,
    subtaskErrorCount: subtaskErrorsBySession.get(item.sessionId)?.size || 0,
    subtaskConcernCount: subtaskConcernsBySession.get(item.sessionId)?.size || 0
  }));
  const relayBlocked = new Set(blockedSessionIds);
  for (const [sid, meta] of classified.sessionMetaById) {
    if (!qualified.has(sid) && ["background", "idle", "awaiting_approval"].includes(meta.phase)) relayBlocked.add(sid);
  }
  const mergedRelay = mergeRelayStatus({
    approvals: classified.approvals,
    stalledOrError: visibleStalled,
    suspected: visibleSuspected,
    running: filteredRunning
  }, relayRun, nowMs, { blockedSessionIds: relayBlocked });
  const occupiedSessionIds = /* @__PURE__ */ new Set([
    ...mergedRelay.approvals.map((i) => i.sessionId),
    ...mergedRelay.stalledOrError.map((i) => i.sessionId),
    ...mergedRelay.suspected.map((i) => i.sessionId),
    ...mergedRelay.running.map((i) => i.sessionId),
    ...blockedSessionIds
  ]);
  const idlePool = Array.isArray(classified.idleCandidates) ? classified.idleCandidates : classified.recentIdle;
  const recentIdle = idlePool.filter((item) => !occupiedSessionIds.has(item.sessionId)).slice(0, 6);
  return {
    approvals: mergedRelay.approvals,
    stalledOrError: mergedRelay.stalledOrError,
    suspected: mergedRelay.suspected,
    running: mergedRelay.running,
    recentIdle,
    hasBlockedSessions: blockedSessionIds.size > 0,
    nextExpiryMs
  };
}

// plugins/cockpit-src/src/services/sessions.js
var MAX_CONCURRENT_VIEWS = 4;
var MAX_INSPECTED_SESSIONS = 18;
var IDLE_VIEW_CACHE_TTL_MS = 2e4;
function normalizeTaskListResponse(raw) {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === "object") {
    if (Array.isArray(raw.tasks)) return raw.tasks;
    if (Array.isArray(raw.items)) return raw.items;
    if (Array.isArray(raw.data)) return raw.data;
  }
  return [];
}
async function runWithConcurrency(items, limit, worker) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const cap = Math.max(1, Math.min(limit, items.length));
  const results = new Array(items.length);
  let cursor = 0;
  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }
  const runners = [];
  for (let i = 0; i < cap; i += 1) {
    runners.push(next());
  }
  await Promise.all(runners);
  return results;
}
function createSessionRefresh({
  ctx,
  state,
  isPaused,
  loadSettings,
  readHudSnapshot,
  setSessions,
  refreshAuxiliaryStatus,
  viewCache,
  tasksCache,
  activityById,
  runningSinceMap,
  updateSessionClassification,
  maybeAutoShowHud,
  notifyRender,
  setNotice,
  onSnapshotReady
}) {
  function shouldInspectSession(session, nowMs) {
    if (session.phase && session.phase !== "idle") return true;
    const cachedView = viewCache.get(session.id)?.view;
    if (cachedView && viewHasActiveApprovals(cachedView)) return true;
    if (session.hasPendingInteraction) return true;
    if (session.busy || session.mainTurnActive) return true;
    if (WAITING_APPROVAL_STATES.has(session.status) || WAITING_APPROVAL_STATES.has(session.activity)) return true;
    if (ERROR_SESSION_STATES.has(session.status) || ERROR_SESSION_STATES.has(session.activity)) return true;
    if (ACTIVE_SESSION_STATES.has(session.status) || ACTIVE_SESSION_STATES.has(session.activity)) return true;
    if (isReasonAnError(session.lastTurnReason)) return true;
    if (activityById.has(session.id)) {
      const hint = activityById.get(session.id);
      if (hint && nowMs - hint.lastActivityMs < 15 * 60 * 1e3) return true;
    }
    const activeId = typeof ctx?.activeSessionId === "function" ? ctx.activeSessionId() : "";
    if (activeId && session.id === activeId) return true;
    if (!session.archived && session.updatedAtMs > 0 && nowMs - session.updatedAtMs < 30 * 60 * 1e3) {
      return true;
    }
    return false;
  }
  function sessionInspectPriority(session) {
    if (session.phase) return ["awaiting_approval", "error", "running", "idle"].indexOf(session.phase === "background" ? "running" : session.phase);
    const cachedView = viewCache.get(session.id)?.view;
    if (cachedView && viewHasActiveApprovals(cachedView)) return 0;
    if (session.hasPendingInteraction || WAITING_APPROVAL_STATES.has(session.status) || WAITING_APPROVAL_STATES.has(session.activity)) return 0;
    if (ERROR_SESSION_STATES.has(session.status) || ERROR_SESSION_STATES.has(session.activity) || isReasonAnError(session.lastTurnReason)) return 1;
    if (session.busy || session.mainTurnActive || ACTIVE_SESSION_STATES.has(session.status)) return 2;
    return 3;
  }
  let publication = null;
  function cancelPublication() {
    if (publication?.frame != null) globalThis.cancelAnimationFrame?.(publication.frame);
    publication = null;
  }
  function publishReady(urgent = false) {
    if (isPaused() || publication && !urgent) return;
    if (urgent) cancelPublication();
    const pending = {};
    publication = pending;
    const commit = () => {
      if (publication !== pending) return;
      publication = null;
      if (isPaused()) return;
      updateSessionClassification();
      maybeAutoShowHud();
      notifyRender();
    };
    if (urgent) commit();
    else if (typeof globalThis.requestAnimationFrame === "function") pending.frame = globalThis.requestAnimationFrame(commit);
    else queueMicrotask(commit);
  }
  async function refreshSnapshot({ manual, forceViews }) {
    if (isPaused()) return;
    if (manual) {
      state.refreshing = true;
      state.error = "";
      notifyRender();
    }
    try {
      try {
        Promise.resolve(loadSettings?.(manual)).catch(() => {
        });
      } catch {
      }
      void Promise.resolve().then(() => readHudSnapshot?.()).then((changed) => {
        if (changed && !isPaused() && !state.disconnected) publishReady();
      }).catch(() => {
      });
      const revisions = new Map([...activityById].map(([id, hint]) => [id, hint.viewRevision || 0]));
      const wasDisconnected = Boolean(state.disconnected);
      const listStartedAt = Date.now();
      let listResp;
      try {
        listResp = await ctx.core.request("sessions.list", {});
        if (isPaused()) return;
        state.disconnected = false;
        state.error = "";
      } catch (cause) {
        if (isPaused()) return;
        cancelPublication();
        state.loading = false;
        state.refreshing = false;
        state.disconnected = isCoreDisconnectedError(cause);
        state.error = errorText(cause);
        notifyRender();
        return;
      }
      const rawSessions = normalizeListResponse(listResp);
      setSessions(rawSessions);
      refreshAuxiliaryStatus?.();
      const nowMs = Date.now();
      const mustForceViews = Boolean(forceViews || wasDisconnected);
      const normalized = rawSessions.map(normalizeSessionItem).filter(Boolean);
      const liveIds = new Set(normalized.map((s) => s.id));
      for (const session of normalized) {
        const cached = viewCache.get(session.id);
        if (!cached) continue;
        const hint = activityById.get(session.id);
        const currentRev = hint?.viewRevision || 0;
        const revMatches = (cached.viewRevision || 0) === currentRev;
        const sameTurn = revMatches || Boolean(cached.view) && !(hint?.turnStartedMs > 0 && cached.fetchStartedAt > 0 && hint.turnStartedMs > cached.fetchStartedAt) && approvalTurnMatches(session, cached.view, hint);
        cached.displayCurrent = Boolean(cached.displayCurrent && !wasDisconnected && sameTurn && !cached.error && nowMs - cached.fetchedAt < IDLE_VIEW_CACHE_TTL_MS && cached.listTitle === session.title && cached.listModel === session.model && cached.listCwd === session.cwd && cached.updatedAtMs === session.updatedAtMs);
        cached.approvalCurrent = Boolean(cached.approvalCurrent && !wasDisconnected && sameTurn && session.pendingInteractionId && cached.listIdentity === approvalListIdentity(session) && !cached.error);
      }
      for (const cachedId of viewCache.keys()) {
        if (!liveIds.has(cachedId)) {
          viewCache.delete(cachedId);
          tasksCache.delete(cachedId);
        }
      }
      updateSessionClassification(liveIds);
      state.loading = false;
      state.lastUpdatedMs = nowMs;
      notifyRender();
      const candidates = normalized.filter((s) => shouldInspectSession(s, nowMs)).sort((a, b) => {
        const pDiff = sessionInspectPriority(a) - sessionInspectPriority(b);
        return pDiff !== 0 ? pDiff : b.updatedAtMs - a.updatedAtMs;
      }).slice(0, MAX_INSPECTED_SESSIONS);
      const candidateIds = new Set(candidates.map((s) => s.id));
      for (const s of normalized) {
        if (candidateIds.has(s.id)) continue;
        const cached = viewCache.get(s.id);
        if (cached?.view && viewHasActiveApprovals(cached.view) && !s.hasPendingInteraction && !WAITING_APPROVAL_STATES.has(s.status) && !WAITING_APPROVAL_STATES.has(s.activity)) {
          viewCache.delete(s.id);
        }
      }
      const partialErrorIds = /* @__PURE__ */ new Set();
      let sawDisconnect = false;
      let sawStaleRevision = false;
      let disconnectError = "";
      await runWithConcurrency(candidates, MAX_CONCURRENT_VIEWS, async (session) => {
        if (isPaused() || sawDisconnect) return;
        const cached = viewCache.get(session.id);
        const priority = sessionInspectPriority(session);
        const activityHint = activityById.get(session.id);
        const viewRevision = revisions.get(session.id) || 0;
        const isCurrent = () => {
          if (isPaused()) return false;
          const liveRev = activityById.get(session.id)?.viewRevision || 0;
          if (viewRevision !== liveRev) {
            sawStaleRevision = true;
            return false;
          }
          return true;
        };
        if (!isCurrent()) return;
        const hasFreshActivity = Boolean(activityHint && cached && activityHint.lastActivityMs > cached.fetchedAt);
        const cachedHadApprovals = Boolean(cached?.view && viewHasActiveApprovals(cached.view));
        const canReuse = Boolean(
          !mustForceViews && !manual && cached && !cachedHadApprovals && priority === 3 && !hasFreshActivity && cached.displayCurrent && (cached.viewRevision || 0) === viewRevision && cached.updatedAtMs === session.updatedAtMs && cached.pendingInteraction === session.pendingInteraction && cached.status === session.status && nowMs - cached.fetchedAt < IDLE_VIEW_CACHE_TTL_MS
        );
        if (canReuse) return;
        let view = null;
        let viewFailed = false;
        const viewFetchStartedAt = Date.now();
        try {
          view = await ctx.core.request("sessions.view", { id: session.id });
          if (!isCurrent()) return;
          const returnedId = view?.session?.id ?? view?.session?.session_id ?? view?.session?.sessionId;
          if (view && typeof view === "object" && returnedId && returnedId !== session.id) {
            throw new Error("会话详情响应与当前会话不匹配");
          }
          if (activityHint?.optimisticApprovals?.size && viewHasExplicitApprovalSchema(view)) {
            const pendingIds = collectLiveViewInteractionIds(view);
            for (const [id, resolvedAt] of activityHint.optimisticApprovals) {
              if (viewFetchStartedAt >= resolvedAt && !pendingIds.has(id)) activityHint.optimisticApprovals.delete(id);
              else view = stripApprovalsFromView(view, id);
            }
          }
          viewCache.set(session.id, {
            view,
            displayCurrent: true,
            listTitle: session.title,
            listCwd: session.cwd,
            listModel: session.model,
            approvalCurrent: true,
            viewRevision,
            listIdentity: approvalListIdentity(session),
            fetchedAt: viewFetchStartedAt,
            fetchStartedAt: viewFetchStartedAt,
            updatedAtMs: session.updatedAtMs,
            pendingInteraction: session.pendingInteraction,
            status: session.status,
            error: ""
          });
          if (activityHint?.pending && activityHint.pending.size > 0 && viewHasExplicitApprovalSchema(view)) {
            const liveIdsInView = collectLiveViewInteractionIds(view);
            for (const [interactionId, info] of [...activityHint.pending.entries()]) {
              const viewServerAt = parseTimestampMs(view?.session?.updated_at ?? view?.session?.updatedAt);
              const wasBeforeView = info.publishedMs && viewServerAt ? info.publishedMs <= viewServerAt : info.receivedMs <= viewFetchStartedAt;
              if (!liveIdsInView.has(interactionId) && wasBeforeView) activityHint.pending.delete(interactionId);
            }
          }
        } catch (cause) {
          if (!isCurrent()) return;
          viewFailed = true;
          partialErrorIds.add(session.id);
          if (isCoreDisconnectedError(cause)) {
            sawDisconnect = true;
            disconnectError ||= errorText(cause);
          }
          const latestCached = viewCache.get(session.id);
          const sameTurnCache = !(latestCached?.viewRevision !== void 0 && latestCached.viewRevision !== viewRevision);
          let fallbackView = sameTurnCache && latestCached?.view ? { ...latestCached.view, tasks: void 0 } : null;
          const cachedFetchStart = sameTurnCache ? latestCached?.fetchStartedAt || 0 : 0;
          if (fallbackView && viewHasActiveApprovals(fallbackView)) {
            const listCleared = parsePendingInteraction(session.raw?.pending_interaction, session.raw?.pendingInteraction).explicitNone || !session.hasPendingInteraction && !WAITING_APPROVAL_STATES.has(session.status) && !WAITING_APPROVAL_STATES.has(session.activity);
            const allEnded = Boolean(activityHint?.allEndedReceivedMs > 0 && activityHint.allEndedReceivedMs >= cachedFetchStart);
            if (listCleared || allEnded) {
              fallbackView = stripApprovalsFromView(fallbackView, null);
            } else {
              if (activityHint?.endedIds && activityHint.endedIds.size > 0) {
                for (const [endedId, entry] of activityHint.endedIds.entries()) {
                  const recvMs = typeof entry === "number" ? entry : Number(entry?.receivedAtMs) || 0;
                  if (recvMs >= cachedFetchStart) {
                    fallbackView = stripApprovalsFromView(fallbackView, endedId);
                  }
                }
              }
              if (activityHint?.optimisticApprovals?.size && viewHasExplicitApprovalSchema(fallbackView) && viewHasActiveApprovals(fallbackView)) {
                for (const id of activityHint.optimisticApprovals.keys()) {
                  fallbackView = stripApprovalsFromView(fallbackView, id);
                }
              }
            }
          }
          view = fallbackView;
          viewCache.set(session.id, {
            view: fallbackView,
            displayCurrent: false,
            approvalCurrent: false,
            viewRevision: fallbackView ? latestCached?.viewRevision ?? viewRevision : viewRevision,
            fetchedAt: fallbackView ? latestCached?.fetchedAt || 0 : 0,
            fetchStartedAt: fallbackView ? cachedFetchStart : 0,
            updatedAtMs: fallbackView ? latestCached?.updatedAtMs || 0 : session.updatedAtMs,
            pendingInteraction: fallbackView ? latestCached?.pendingInteraction || "" : session.pendingInteraction,
            status: fallbackView ? latestCached?.status || "" : session.status,
            error: errorText(cause)
          });
        }
        if (!sawDisconnect) {
          publishReady(cachedHadApprovals || viewHasActiveApprovals(view) || session.phase === "awaiting_approval" || session.hasPendingInteraction || state.approvals.some((item) => item.sessionId === session.id));
        }
        if (sawDisconnect) return;
        const sessionListIdle = !session.busy && !session.mainTurnActive && (session.status === "idle" || session.activity === "idle");
        const sessionConfirmedIdle = session.phase === "idle" || !session.phase && sessionListIdle;
        const latestHint = activityById.get(session.id);
        const queue = latestHint?.taskEvents;
        if (sessionConfirmedIdle) {
          tasksCache.delete(session.id);
          return;
        }
        const cachedTasks = tasksCache.get(session.id);
        const hasCachedActiveTasks = cachedTasks?.some(
          (t) => t && t.detached !== false && !(t.ended_at || t.endedAt) && ACTIVE_TASK_STATES.has(String(t.status || "").toLowerCase())
        );
        const viewTasks = Array.isArray(view?.tasks) ? view.tasks : [];
        if (priority > 2 && !viewTasks.length && !queue?.map.size && !hasCachedActiveTasks) return;
        const queueAtTasksStart = activityById.get(session.id)?.taskEvents?.snapshot() || 0;
        try {
          const taskResp = await ctx.core.request("tasks.list", { id: session.id });
          if (!isCurrent()) return;
          const records = normalizeTaskListResponse(taskResp);
          const liveQueue = activityById.get(session.id)?.taskEvents;
          tasksCache.set(session.id, liveQueue ? liveQueue.mergeSnapshot(records, liveQueue.snapshot(), queueAtTasksStart, viewTasks) : records);
        } catch (cause) {
          if (!isCurrent()) return;
          partialErrorIds.add(session.id);
          if (isCoreDisconnectedError(cause)) {
            sawDisconnect = true;
            disconnectError ||= errorText(cause);
          }
          const fallback = viewFailed ? [] : queue?.reconcileMembership(viewTasks, 0) ?? viewTasks;
          tasksCache.set(session.id, fallback.map((task) => ({ ...task, observationCoverage: "limited" })));
        }
        if (!sawDisconnect) publishReady();
      });
      if (isPaused()) return;
      cancelPublication();
      for (const sid of activityById.keys()) {
        const hint = activityById.get(sid);
        if (!liveIds.has(sid) && !(hint?.lastActivityMs > listStartedAt)) activityById.delete(sid);
      }
      for (const sid of runningSinceMap.keys()) {
        if (!liveIds.has(sid)) runningSinceMap.delete(sid);
      }
      updateSessionClassification(liveIds);
      state.partialErrorCount = partialErrorIds.size;
      if (sawDisconnect) {
        state.disconnected = true;
        state.error = disconnectError;
      } else {
        state.error = "";
        state.lastUpdatedMs = Date.now();
      }
      state.loading = false;
      state.refreshing = false;
      if (!sawDisconnect) maybeAutoShowHud();
      notifyRender();
      if (!sawDisconnect && !state.disconnected && partialErrorIds.size === 0) {
        if (!sawStaleRevision) onSnapshotReady?.();
        if (manual) {
          setNotice("已刷新", "success");
        }
      }
    } finally {
      if (manual) state.refreshing = false;
    }
  }
  refreshSnapshot.cancelPublication = cancelPublication;
  return refreshSnapshot;
}

// plugins/cockpit-src/src/model/away-summary.js
var MAX_DISPLAY_ITEMS = 5;
var MAX_BASELINE_KEYS = 2e3;
var MAX_TRACKED_ITEMS = 500;
var MAX_TITLE_LEN = 80;
var MAX_KEY_LEN = 160;
var BUCKETS = [
  ["approval", "approvals"],
  ["error", "stalledOrError"],
  ["suspected", "suspected"]
];
function textOf(value) {
  return typeof value === "string" ? value.trim() : "";
}
function hashToken(text2) {
  let h1 = 2166136261;
  let h2 = 16777619;
  for (let i = 0; i < text2.length; i += 1) {
    const code = text2.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 16777619);
    h2 ^= code;
    h2 = Math.imul(h2, 2246822507);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}
function isSnapshotTrusted(snapshot) {
  if (!snapshot || typeof snapshot !== "object") return false;
  if (snapshot.disconnected) return false;
  if (snapshot.complete === false) return false;
  if (snapshot.loading) return false;
  if (snapshot.refreshing) return false;
  if (snapshot.error) return false;
  if (Number(snapshot.partialErrorCount) > 0) return false;
  return true;
}
function isValidCard(item, bucket) {
  if (!item || typeof item !== "object") return false;
  if (item.archived || item.hidden || item.ignored || item.dismissed || item.expired) return false;
  if (bucket === "approval") {
    if (item.resolved || item.answered || item.active === false) return false;
    return true;
  }
  if (item.kind === "CACHE_MISS_SPIKE" || item.level === "long_running" || item.resolved) return false;
  return true;
}
function containsSensitiveField(rawKey, item) {
  const fields = [item.command, item.reason, item.summary, item.description];
  for (const field of fields) {
    if (typeof field === "string" && field.length >= 4 && rawKey.includes(field)) {
      return true;
    }
  }
  return false;
}
function safeDisplayKey(rawKey, item, fallback) {
  if (!rawKey) return fallback;
  if (rawKey.startsWith("task:")) {
    try {
      const parsed = JSON.parse(rawKey.slice(5));
      if (Array.isArray(parsed) && parsed.length >= 11 && typeof parsed[10] === "string" && parsed[10]) {
        const redacted = parsed.slice();
        redacted[10] = `h:${hashToken(parsed[10])}`;
        const next = `task:${JSON.stringify(redacted)}`;
        return next.length > MAX_KEY_LEN ? `task:h:${hashToken(rawKey)}` : next;
      }
    } catch {
      return `task:h:${hashToken(rawKey)}`;
    }
  }
  if (rawKey.length > MAX_KEY_LEN || /\s/.test(rawKey) || containsSensitiveField(rawKey, item)) {
    return `k:${hashToken(rawKey)}`;
  }
  return rawKey;
}
function sanitizeTitle(item, sessionId) {
  const raw = textOf(item?.sessionTitle) || textOf(item?.title) || (sessionId ? `会话 ${sessionId.slice(0, 8)}` : "未命名会话");
  const collapsed = raw.replace(/\s+/g, " ").trim();
  return collapsed.length > MAX_TITLE_LEN ? `${collapsed.slice(0, MAX_TITLE_LEN - 1)}…` : collapsed;
}
function projectCard(item, bucket, orderIndex) {
  if (!isValidCard(item, bucket)) return null;
  const sessionId = textOf(item.sessionId) || textOf(item.session_id);
  const rawKey = textOf(item.key);
  const interactionId = textOf(item.interactionId) || textOf(item.interaction_id);
  const taskId = textOf(item.taskId) || textOf(item.task_id);
  const agentId = textOf(item.agentId) || textOf(item.agent_id) || "main";
  const runId = textOf(item.runId) || textOf(item.run_id);
  const turnId = textOf(item.turnId) || textOf(item.turn_id);
  const toolName = textOf(item.toolName);
  const fallbackId = bucket === "approval" ? interactionId ? `${sessionId}:${interactionId}` : toolName ? `${sessionId}:${toolName}` : "" : taskId ? `task:${sessionId}:${agentId}:${taskId}:${runId || Number(item.startedAtMs) || turnId || bucket}` : sessionId ? `${bucket === "error" ? "stalled" : "suspected"}:${sessionId}` : "";
  if (!rawKey && !fallbackId) return null;
  const identitySource = bucket === "approval" && interactionId ? `approval-id:${sessionId}:${interactionId}` : rawKey || fallbackId;
  const identityHash = hashToken(identitySource);
  const dedupeHash = rawKey ? hashToken(rawKey) : identityHash;
  const baselineKey = `${bucket}:${identityHash}`;
  const safeFallback = fallbackId ? safeDisplayKey(fallbackId, item, `k:${identityHash}`) : `k:${identityHash}`;
  const key2 = safeDisplayKey(rawKey, item, safeFallback);
  const title = sanitizeTitle(item, sessionId);
  const turnHash = bucket === "error" && !taskId && turnId ? hashToken(turnId) : "";
  const rank = bucket === "approval" ? 0 : bucket === "error" ? 1 : 2;
  const subRank = bucket === "error" ? item.kind === "error" ? 0 : item.kind === "recovering" ? 1 : 2 : 0;
  return { identityHash, dedupeHash, baselineKey, turnHash, key: key2, sessionId, title, kind: bucket, rank, subRank, orderIndex };
}
function compareEntries(a, b) {
  return a.rank - b.rank || a.subRank - b.subRank || a.orderIndex - b.orderIndex;
}
function formatSummary(summary) {
  if (!summary || summary.tracked.length === 0) return null;
  const items = summary.tracked.slice(0, MAX_DISPLAY_ITEMS).map((entry) => ({
    key: entry.key,
    sessionId: entry.sessionId,
    title: entry.title,
    kind: entry.kind
  }));
  return { items, total: summary.total };
}
function createAwaySummary() {
  let baseline = null;
  let baselineTruncated = false;
  let summary = null;
  function read() {
    return formatSummary(summary);
  }
  function leave(snapshot) {
    if (baseline !== null) return read();
    if (!isSnapshotTrusted(snapshot)) return read();
    const nextBaseline = /* @__PURE__ */ new Map();
    let truncated = false;
    outer: for (const [bucket, listKey] of BUCKETS) {
      const list = Array.isArray(snapshot[listKey]) ? snapshot[listKey] : [];
      for (let i = 0; i < list.length; i += 1) {
        const entry = projectCard(list[i], bucket, i);
        if (!entry) continue;
        if (!nextBaseline.has(entry.baselineKey)) {
          if (nextBaseline.size >= MAX_BASELINE_KEYS) {
            truncated = true;
            break outer;
          }
          nextBaseline.set(entry.baselineKey, entry.turnHash);
        } else if (!nextBaseline.get(entry.baselineKey) && entry.turnHash) {
          nextBaseline.set(entry.baselineKey, entry.turnHash);
        }
      }
    }
    baseline = truncated ? /* @__PURE__ */ new Map() : nextBaseline;
    baselineTruncated = truncated;
    summary = null;
    return read();
  }
  function returnTo(snapshot) {
    if (baseline === null) return read();
    if (!isSnapshotTrusted(snapshot)) return read();
    const currentBaseline = baseline;
    const wasTruncated = baselineTruncated;
    baseline = null;
    baselineTruncated = false;
    if (wasTruncated) {
      summary = null;
      return null;
    }
    const candidates = [];
    const seen = /* @__PURE__ */ new Set();
    let total = 0;
    for (const [bucket, listKey] of BUCKETS) {
      const list = Array.isArray(snapshot[listKey]) ? snapshot[listKey] : [];
      for (let i = 0; i < list.length; i += 1) {
        const entry = projectCard(list[i], bucket, i);
        if (!entry) continue;
        if (seen.has(entry.dedupeHash) || seen.has(entry.identityHash)) continue;
        seen.add(entry.dedupeHash);
        seen.add(entry.identityHash);
        if (currentBaseline.has(entry.baselineKey)) {
          const baseTurn = currentBaseline.get(entry.baselineKey);
          if (!baseTurn || !entry.turnHash || baseTurn === entry.turnHash) {
            continue;
          }
        }
        total += 1;
        candidates.push({
          baselineKey: entry.baselineKey,
          turnHash: entry.turnHash,
          key: entry.key,
          sessionId: entry.sessionId,
          title: entry.title,
          kind: entry.kind,
          rank: entry.rank,
          subRank: entry.subRank,
          orderIndex: entry.orderIndex
        });
        if (candidates.length >= MAX_TRACKED_ITEMS * 2) {
          candidates.sort(compareEntries);
          candidates.length = MAX_TRACKED_ITEMS;
        }
      }
    }
    if (candidates.length === 0) {
      summary = null;
      return null;
    }
    candidates.sort(compareEntries);
    if (candidates.length > MAX_TRACKED_ITEMS) {
      candidates.length = MAX_TRACKED_ITEMS;
    }
    summary = { tracked: candidates, total };
    return read();
  }
  function update(snapshot) {
    if (!summary) return null;
    if (!isSnapshotTrusted(snapshot)) return read();
    const byBaselineKey = /* @__PURE__ */ new Map();
    for (const entry of summary.tracked) {
      byBaselineKey.set(entry.baselineKey, entry);
    }
    const stillPresent = /* @__PURE__ */ new Set();
    for (const [bucket, listKey] of BUCKETS) {
      const list = Array.isArray(snapshot[listKey]) ? snapshot[listKey] : [];
      for (let i = 0; i < list.length; i += 1) {
        const entry = projectCard(list[i], bucket, i);
        if (!entry) continue;
        const tracked = byBaselineKey.get(entry.baselineKey);
        if (!tracked) continue;
        if (tracked.turnHash && entry.turnHash && tracked.turnHash !== entry.turnHash) continue;
        stillPresent.add(entry.baselineKey);
      }
    }
    summary.tracked = summary.tracked.filter((entry) => stillPresent.has(entry.baselineKey));
    summary.total = summary.tracked.length;
    if (summary.tracked.length === 0) {
      summary = null;
    }
    return read();
  }
  function dismiss() {
    summary = null;
    return null;
  }
  function reset() {
    baseline = null;
    baselineTruncated = false;
    summary = null;
    return null;
  }
  return { leave, returnTo, update, dismiss, reset, read };
}

// plugins/cockpit-src/src/model/parallel-edits.js
var MAX_SESSIONS = 128;
var MAX_MESSAGES = 128;
var MAX_CALLS = 32;
var EDIT_TOOLS = /* @__PURE__ */ new Set([
  "edit",
  "editfile",
  "edit_file",
  "multiedit",
  "multi_edit",
  "write",
  "writefile",
  "write_file",
  "createfile",
  "create_file",
  "strreplace",
  "str_replace",
  "strreplacefile",
  "str_replace_file",
  "replaceinfile",
  "replace_in_file",
  "replacefilecontent",
  "replace_file_content"
]);
var SUCCESS_STATUSES = /* @__PURE__ */ new Set(["completed", "complete", "succeeded", "success", "done", "ok"]);
var isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
var nonEmpty = (v) => typeof v === "string" && v.trim().length > 0;
var outputFailed = (o) => isObj(o) && (o.isError === true || o.is_error === true || o.ok === false || o.success === false || o.error != null && o.error !== false && o.error !== "");
function cleanParts(str) {
  const parts = [];
  for (const seg of str.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") return null;
    parts.push(seg);
  }
  return parts;
}
function normAbs(raw) {
  if (!nonEmpty(raw) || raw !== raw.trim() || raw.includes("\0")) return null;
  const s = raw.replace(/\\/g, "/");
  let root, rest;
  if (/^[A-Za-z]:(\/|$)/.test(s)) {
    root = s[0].toLowerCase() + ":/";
    rest = s.slice(2);
  } else if (s.startsWith("/") && !s.startsWith("//")) {
    root = "/";
    rest = s.slice(1);
  } else return null;
  const parts = cleanParts(rest);
  return parts ? { root, parts, key: root + parts.join("/") } : null;
}
function normFile(cwdAbs, raw) {
  if (!nonEmpty(raw) || raw !== raw.trim() || raw.includes("\0")) return null;
  if (cwdAbs.root === "/" && raw.includes("\\")) return null;
  const s = raw.replace(/\\/g, "/");
  if (!s.startsWith("/") && !/^[A-Za-z]:/.test(s)) {
    const parts = cleanParts(s);
    return parts && parts.length ? parts.join("/") : null;
  }
  const abs = normAbs(s);
  if (!abs || abs.root !== cwdAbs.root || abs.parts.length <= cwdAbs.parts.length) return null;
  return cwdAbs.parts.every((p, i) => abs.parts[i] === p) ? abs.parts.slice(cwdAbs.parts.length).join("/") : null;
}
function nonMain(obj) {
  const agent = isObj(obj.agent) ? obj.agent.id ?? obj.agent.name : obj.agent;
  return [obj.agentId, obj.agent_id, agent].some((v) => v != null && v !== "" && v !== "main");
}
function currentTurnId(turns) {
  if (!Array.isArray(turns) || !turns.length || turns.length > 4096) return null;
  const ids = /* @__PURE__ */ new Set(), ordinals = /* @__PURE__ */ new Set();
  let bestId = null, bestOrd = -Infinity;
  for (const t of turns) {
    if (!isObj(t) || nonMain(t) || !Number.isSafeInteger(t.ordinal) || t.ordinal < 0) return null;
    const rawIds = [t.turn_id, t.id, t.turnId].filter((v) => v !== void 0 && v !== null);
    if (!rawIds.length || !nonEmpty(rawIds[0]) || !rawIds.every((v) => v === rawIds[0])) return null;
    if (ids.has(rawIds[0]) || ordinals.has(t.ordinal)) return null;
    ids.add(rawIds[0]);
    ordinals.add(t.ordinal);
    if (t.ordinal > bestOrd) {
      bestOrd = t.ordinal;
      bestId = rawIds[0];
    }
  }
  return bestId;
}
function collectFiles(view, cwdAbs) {
  const files = /* @__PURE__ */ new Set();
  const turnId = currentTurnId(view.turns);
  if (!turnId || !Array.isArray(view.messages)) return files;
  const calls = /* @__PURE__ */ new Map();
  for (const msg of view.messages.slice(-MAX_MESSAGES)) {
    if (!isObj(msg) || msg.turnId !== turnId || msg.role !== "assistant") continue;
    if (nonMain(msg) || msg.turn_id && msg.turn_id !== turnId) continue;
    if (!Array.isArray(msg.toolCalls)) continue;
    for (const call of msg.toolCalls.slice(-MAX_CALLS)) {
      if (!isObj(call) || !nonEmpty(call.id)) continue;
      calls.set(call.id, calls.has(call.id) ? null : call);
    }
  }
  for (const call of calls.values()) {
    if (!call || typeof call.name !== "string" || typeof call.status !== "string") continue;
    if (!EDIT_TOOLS.has(call.name.toLowerCase()) || !SUCCESS_STATUSES.has(call.status.toLowerCase())) continue;
    if (nonMain(call) || call.taskId || call.task_id || [call.exitCode, call.output?.exitCode, call.output?.exit_code].some((n) => n != null && n !== 0) || outputFailed(call) || outputFailed(call.output) || !isObj(call.input)) continue;
    if ([call.state, call.output?.status].some((v) => v && !SUCCESS_STATUSES.has(String(v).toLowerCase()))) continue;
    const paths = [call.input.path, call.input.file_path].filter((v) => v !== void 0 && v !== null);
    if (!paths.length || !nonEmpty(paths[0]) || paths[0].length > 4096 || !paths.every((v) => v === paths[0])) continue;
    const rel = normFile(cwdAbs, paths[0]);
    if (rel) files.add(rel);
  }
  return files;
}
function parallelEdits(rows) {
  const result = /* @__PURE__ */ new Map();
  if (!Array.isArray(rows) || !rows.length) return result;
  const bySession = /* @__PURE__ */ new Map();
  for (const row of rows.slice(-MAX_SESSIONS)) {
    if (!isObj(row) || !nonEmpty(row.sessionId)) continue;
    bySession.delete(row.sessionId);
    const cwdAbs = normAbs(row.cwd), view = row.view;
    if (!cwdAbs || !isObj(view) || !isObj(view.session) || view.session.id !== row.sessionId) continue;
    const files = collectFiles(view, cwdAbs);
    if (view.session.cwd && view.session.cwd !== row.cwd) continue;
    if (files.size) bySession.set(row.sessionId, { cwdKey: cwdAbs.key, files });
  }
  const byCwd = /* @__PURE__ */ new Map();
  for (const [sessionId, entry] of bySession) {
    let group = byCwd.get(entry.cwdKey);
    if (!group) byCwd.set(entry.cwdKey, group = { sessions: [], counts: /* @__PURE__ */ new Map() });
    group.sessions.push([sessionId, entry.files]);
    for (const f of entry.files) group.counts.set(f, (group.counts.get(f) ?? 0) + 1);
  }
  for (const group of byCwd.values()) {
    for (const [sessionId, files] of group.sessions) {
      let overlap = 0;
      for (const f of files) if (group.counts.get(f) > 1) overlap++;
      if (overlap > 0) result.set(sessionId, overlap);
    }
  }
  return result;
}

// plugins/build/shared/metrics.js
function parseTimestampMs2(value) {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return value < 1e12 ? value * 1e3 : value;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return 0;
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      const n = Number(trimmed);
      if (Number.isFinite(n) && n > 0) return n < 1e12 ? n * 1e3 : n;
    }
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) && ms > 0 ? ms : 0;
  }
  return 0;
}
function normalizedStatus(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

// plugins/ledger-src/src/model/format.js
function finiteInt(...candidates) {
  for (const raw of candidates) {
    if (typeof raw === "number" && Number.isFinite(raw) && Math.trunc(raw) === raw) {
      return raw;
    }
    if (typeof raw === "string") {
      const trimmed = raw.trim();
      if (/^-?\d+$/.test(trimmed)) {
        const parsed = Number.parseInt(trimmed, 10);
        if (Number.isFinite(parsed)) return parsed;
      }
    }
  }
  return null;
}
function finiteNumber(...candidates) {
  for (const raw of candidates) {
    if (typeof raw === "number" && Number.isFinite(raw)) return raw;
    if (typeof raw === "string" && raw.trim() !== "") {
      const parsed = Number(raw.trim());
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}
function truncateOutput(text2, limit = 4e3) {
  const raw = String(text2 ?? "");
  if (raw.length <= limit) return { text: raw, truncated: false, totalChars: raw.length };
  const headSize = Math.floor(limit * 0.45);
  const tailSize = limit - headSize;
  const omitted = raw.length - headSize - tailSize;
  return {
    text: `${raw.slice(0, headSize)}

…（中间省略 ${omitted} 字符）…

${raw.slice(raw.length - tailSize)}`,
    truncated: true,
    totalChars: raw.length
  };
}
function parseJsonObjectSafe(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed[0] !== "{" && trimmed[0] !== "[") return null;
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

// plugins/ledger-src/src/model/verdict.js
var FAILED_STATUSES = /* @__PURE__ */ new Set([
  "failed",
  "error",
  "errored",
  "timeout",
  "timed_out",
  "denied",
  "rejected",
  "crashed",
  "exception",
  "cancelled",
  "canceled",
  "aborted"
]);
var SUCCESS_STATUSES2 = /* @__PURE__ */ new Set([
  "completed",
  "succeeded",
  "success",
  "ok",
  "done",
  "passed"
]);
var INFLIGHT_STATUSES = /* @__PURE__ */ new Set([
  "running",
  "pending",
  "in_progress",
  "waiting",
  "awaiting_approval",
  "started",
  "queued",
  "streaming"
]);
var STRONG_OUTPUT_FAILURE_RE = /(?:(?:^|\n)\s*(?:---\s*FAIL:|FAIL\t|FAIL\s+\S|npm ERR!|ERR_PNPM_|Command failed|Build failed|Tests? failed|panic:|Traceback \(most recent call last\):|AssertionError:|SyntaxError:|ReferenceError:|TypeError:|fatal:|ERROR:\s|error\[E\d+\]:)|\berror\s+TS\d+:)/m;
var EXIT_CODE_PATTERNS = [
  /(?:process|command)?\s*exited\s+with\s+(?:exit\s+)?(?:code|status)\s*[:=]?\s*(-?\d+)/gi,
  /(?:exit|return)\s*[_ -]?\s*(?:code|status)\s*[:=]\s*(-?\d+)/gi,
  /\b(?:exit|return)[_\s-]+(?:code|status)\s+(-?\d+)\b/gi,
  /(?:退出码|返回码)\s*[:：=]\s*(-?\d+)/gi,
  /\brc\s*=\s*(-?\d+)\b/gi
];
var HOST_FAILURE_TAIL_RE = /command failed with exit code:\s*(-?\d+)\.?\s*$/i;
function extractHostFailureExitCode(text2) {
  if (typeof text2 !== "string" || !text2.trim()) return null;
  const lines = text2.split(/\r?\n/);
  const tailLines = lines.slice(Math.max(0, lines.length - 3));
  for (const line of tailLines) {
    const match = HOST_FAILURE_TAIL_RE.exec(line.trim());
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed !== 0 && parsed >= -255 && parsed <= 65535) {
        return parsed;
      }
    }
  }
  return null;
}
function extractExitCodeFromText(text2) {
  if (typeof text2 !== "string" || !text2.trim()) return null;
  const lines = text2.split(/\r?\n/);
  const tailWindow = lines.slice(Math.max(0, lines.length - 30)).join("\n");
  const headWindow = lines.slice(0, Math.min(lines.length, 10)).join("\n");
  for (const scope of [tailWindow, headWindow, text2]) {
    let found = null;
    for (const pattern of EXIT_CODE_PATTERNS) {
      pattern.lastIndex = 0;
      let match;
      while ((match = pattern.exec(scope)) !== null) {
        const parsed = Number.parseInt(match[1], 10);
        if (Number.isFinite(parsed) && parsed >= -255 && parsed <= 65535) {
          found = parsed;
        }
      }
      if (found !== null) return found;
    }
  }
  return null;
}
function extractExplicitExitCode(obj) {
  if (!obj || typeof obj !== "object") return null;
  const direct = finiteInt(
    obj.exitCode,
    obj.exit_code,
    obj.returnCode,
    obj.return_code,
    obj.returncode,
    obj.statusCode,
    obj.exitStatus,
    obj.exit_status
  );
  if (direct !== null) return direct;
  const nestedKeys = ["output", "result", "metadata", "meta", "details", "error"];
  for (const key2 of nestedKeys) {
    const child = obj[key2];
    if (child && typeof child === "object" && !Array.isArray(child)) {
      const nested = finiteInt(
        child.exitCode,
        child.exit_code,
        child.returnCode,
        child.return_code,
        child.returncode,
        child.exitStatus,
        child.exit_status
      );
      if (nested !== null) return nested;
    }
  }
  return null;
}
var BACKGROUND_START_RE = /(?:^|\n)task_id:\s*\S+[\s\S]{0,600}?(?:^|\n)status:\s*(?:running|pending|queued|starting)\b/i;
var BACKGROUND_HINT_RE = /(?:automatic_notification:\s*true|human_shell_hint:|runs in the background|moved this task to the background|started in background|running in background|completion arrives automatically)/i;
function isBackgroundLaunchReceipt(callRecord, outputText) {
  const rawInput = callRecord?.input && typeof callRecord.input === "object" ? callRecord.input : callRecord?.arguments && typeof callRecord.arguments === "object" ? callRecord.arguments : null;
  const inputBg = Boolean(
    callRecord?.run_in_background === true || callRecord?.runInBackground === true || callRecord?.background === true || rawInput?.run_in_background === true || rawInput?.runInBackground === true || rawInput?.background === true
  );
  const text2 = String(outputText ?? "");
  const explicitObjCode = extractExplicitExitCode(callRecord);
  if (explicitObjCode !== null) return false;
  if (BACKGROUND_START_RE.test(text2)) return true;
  if (inputBg && (BACKGROUND_HINT_RE.test(text2) || /^task_id:\s*\S+/im.test(text2) || !text2.trim())) {
    return true;
  }
  if (/^task_id:\s*\S+/im.test(text2) && BACKGROUND_HINT_RE.test(text2) && !/^exit_code:\s*-?\d+/im.test(text2)) {
    return true;
  }
  return false;
}
function noExecutedTests(output) {
  if (/^\s*(?:no tests (?:to run|ran|collected|found)|0 tests? (?:run|executed))(?:[.!… ]|$)/im.test(output)) return true;
  const goPackages = output.match(/^ok[ \t]+[^\r\n]+/gm) || [];
  return goPackages.length > 0 && goPackages.every((line) => line.includes("[no tests to run]"));
}
function evaluateCommandVerdict(callRecord, outputText) {
  const status = normalizedStatus(callRecord.status || callRecord.outcome || callRecord.state);
  const explicitObjCode = extractExplicitExitCode(callRecord);
  const hasErrorFlag = callRecord.isError === true || callRecord.is_error === true || callRecord.failed === true || callRecord.ok === false || callRecord.success === false || callRecord.output && typeof callRecord.output === "object" && (callRecord.output.isError === true || callRecord.output.is_error === true || callRecord.output.failed === true || callRecord.output.ok === false || callRecord.output.success === false);
  const hasErrorField = callRecord.error !== void 0 && callRecord.error !== null && callRecord.error !== false && callRecord.error !== "" || typeof callRecord.errorCode === "string" && callRecord.errorCode.trim() !== "" || typeof callRecord.error_code === "string" && callRecord.error_code.trim() !== "" || /^错误[:：]/.test(String(outputText ?? "").trim());
  const output = String(outputText ?? "");
  const outputLooksFailed = STRONG_OUTPUT_FAILURE_RE.test(output);
  const hostTailCode = extractHostFailureExitCode(output);
  const inflight = INFLIGHT_STATUSES.has(status) || isBackgroundLaunchReceipt(callRecord, output);
  if (inflight) {
    return { verdict: "running", exitCode: null, exitSource: INFLIGHT_STATUSES.has(status) ? "status" : "background", inferred: false };
  }
  if (explicitObjCode !== null) {
    return {
      verdict: explicitObjCode === 0 ? "passed" : "failed",
      exitCode: explicitObjCode,
      exitSource: "field",
      inferred: false,
      outputWarning: explicitObjCode === 0 && /\b(?:errors?|fail(?:ed|ure|ures)?)\b|错误|失败/i.test(output),
      noTestsRan: explicitObjCode === 0 && noExecutedTests(output)
    };
  }
  if (hasErrorFlag || hasErrorField || FAILED_STATUSES.has(status)) {
    return { verdict: "failed", exitCode: hostTailCode, exitSource: hostTailCode !== null || /^错误[:：]/.test(output.trim()) ? "output" : "status", inferred: hostTailCode !== null || /^错误[:：]/.test(output.trim()) };
  }
  if (hostTailCode !== null) {
    return {
      verdict: "failed",
      exitCode: hostTailCode,
      exitSource: "output",
      inferred: true
    };
  }
  const inferredTextCode = extractExitCodeFromText(outputText);
  if (inferredTextCode !== null && inferredTextCode !== 0) {
    return {
      verdict: "failed",
      exitCode: inferredTextCode,
      exitSource: "output",
      inferred: true
    };
  }
  if (outputLooksFailed) {
    return {
      verdict: "failed",
      exitCode: null,
      exitSource: "output",
      inferred: true
    };
  }
  const hasExplicitOk = (callRecord.isError === false || callRecord.is_error === false || callRecord.ok === true || callRecord.success === true || SUCCESS_STATUSES2.has(status)) && !outputLooksFailed;
  const inflightPlaceholderOnly = /^\s*[（(]\s*(?:running|pending|input|started|waiting|awaiting_approval)\s*[）)]\s*$/i.test(String(outputText ?? ""));
  if (hasExplicitOk && !inflightPlaceholderOnly) {
    return {
      verdict: "passed",
      exitCode: null,
      exitSource: "status",
      inferred: true
    };
  }
  return {
    verdict: "unknown",
    exitCode: null,
    exitSource: "unknown",
    inferred: false
  };
}

// plugins/ledger-src/src/services/history.js
var COMMAND_TOOL_NAMES = /* @__PURE__ */ new Set([
  "bash",
  "shell",
  "sh",
  "zsh",
  "cmd",
  "powershell",
  "pwsh",
  "terminal",
  "exec",
  "execute",
  "command",
  "runcommand",
  "run_command",
  "exec_command",
  "execute_command",
  "run_shell",
  "run_shell_command",
  "shell_command",
  "run_in_terminal",
  "local_shell",
  "container_exec",
  "container.exec",
  "bash_tool",
  "shell_tool"
]);
var NON_COMMAND_TOOL_HINT = /(read_?file|write_?file|edit_?file|multi_?edit|grep|glob|find_?by|search_?web|fetch_?url|list_?dir|todo|notify|ask_?question|browser|screenshot|image)/i;
function extractCommandStringFromRawText(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const keyMatch = /"(?:command|commandLine|CommandLine|command_line|cmd|script|shell_command)"\s*:\s*"((?:\\.|[^"\\])*)"/.exec(trimmed);
  if (keyMatch) {
    try {
      return JSON.parse(`"${keyMatch[1]}"`).trim();
    } catch {
      return keyMatch[1].replace(/\\n/g, "\n").replace(/\\"/g, '"').trim();
    }
  }
  if (trimmed[0] !== "{" && trimmed[0] !== "[") {
    return trimmed;
  }
  return "";
}
function extractCommandAndCwd(rawInput) {
  if (rawInput == null) return { command: "", cwd: "" };
  if (typeof rawInput === "string") {
    const parsed = parseJsonObjectSafe(rawInput);
    if (parsed && !Array.isArray(parsed)) {
      return extractCommandAndCwd(parsed);
    }
    return { command: extractCommandStringFromRawText(rawInput), cwd: "" };
  }
  if (typeof rawInput !== "object") return { command: "", cwd: "" };
  const obj = rawInput;
  const cwd = String(
    obj.cwd || obj.workdir || obj.workingDirectory || obj.working_directory || obj.dir || ""
  ).trim();
  const directKeys = ["command", "commandLine", "CommandLine", "command_line", "cmd", "script", "shell_command", "shellCommand", "code"];
  for (const key2 of directKeys) {
    const candidate = obj[key2];
    if (typeof candidate === "string" && candidate.trim()) {
      return { command: candidate.trim(), cwd };
    }
    if (Array.isArray(candidate) && candidate.length > 0 && candidate.every((v) => typeof v === "string")) {
      return { command: candidate.join(" ").trim(), cwd };
    }
  }
  if (Array.isArray(obj.argv) && obj.argv.length > 0) {
    return { command: obj.argv.map((v) => String(v ?? "")).join(" ").trim(), cwd };
  }
  const nestedKeys = ["input", "arguments", "args", "params", "payload"];
  for (const key2 of nestedKeys) {
    if (obj[key2] !== void 0 && obj[key2] !== obj) {
      const nested = extractCommandAndCwd(obj[key2]);
      if (nested.command) {
        return { command: nested.command, cwd: nested.cwd || cwd };
      }
    }
  }
  return { command: "", cwd };
}
function normalizeToolName(raw) {
  return String(raw ?? "").trim();
}
function isCommandTool(toolName, rawInput) {
  const clean = normalizeToolName(toolName);
  const lower = clean.toLowerCase();
  if (lower) {
    if (COMMAND_TOOL_NAMES.has(lower)) return true;
    const tail = lower.split(/[.:/]/).pop() || lower;
    if (COMMAND_TOOL_NAMES.has(tail)) return true;
    const stripped = tail.replace(/^mcp_[a-z0-9_-]+_/, "");
    if (COMMAND_TOOL_NAMES.has(stripped)) return true;
    if (NON_COMMAND_TOOL_HINT.test(lower)) return false;
  }
  const { command } = extractCommandAndCwd(rawInput);
  if (command && (!lower || /(?:bash|shell|exec|cmd|term|run|script)/i.test(lower))) {
    return true;
  }
  return Boolean(
    command && rawInput && typeof rawInput === "object" && (typeof rawInput.command === "string" || typeof rawInput.CommandLine === "string" || typeof rawInput.cmd === "string")
  );
}
function stringifyOutputValue(value) {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    const parts = [];
    for (const item of value) {
      if (typeof item === "string") {
        parts.push(item);
      } else if (item && typeof item === "object") {
        if (typeof item.text === "string") parts.push(item.text);
        else if (typeof item.content === "string") parts.push(item.content);
        else {
          try {
            parts.push(JSON.stringify(item));
          } catch {
          }
        }
      }
    }
    return parts.join("\n");
  }
  if (typeof value === "object") {
    const segments = [];
    if (typeof value.stdout === "string" && value.stdout) segments.push(value.stdout);
    if (typeof value.stderr === "string" && value.stderr) segments.push(value.stderr);
    if (typeof value.output === "string" && value.output) segments.push(value.output);
    if (typeof value.text === "string" && value.text) segments.push(value.text);
    if (typeof value.content === "string" && value.content) segments.push(value.content);
    if (typeof value.message === "string" && value.message && segments.length === 0) segments.push(value.message);
    if (typeof value.error === "string" && value.error) segments.push(value.error);
    if (segments.length > 0) return segments.join("\n");
    try {
      return JSON.stringify(value, null, 2);
    } catch {
      return String(value);
    }
  }
  return String(value);
}
function collectOrderedMessages(view, historyPages) {
  const turnOrdinalMap = /* @__PURE__ */ new Map();
  const turnTimeMap = /* @__PURE__ */ new Map();
  const registerTurnMeta = (turn) => {
    if (!turn || typeof turn !== "object") return;
    const tid = String(turn.turn_id || turn.turnId || "").trim();
    if (!tid) return;
    const ord = finiteInt(turn.ordinal);
    if (ord !== null) turnOrdinalMap.set(tid, ord);
    const ts = parseTimestampMs2(turn.started_at || turn.startedAt || turn.created_at || turn.ended_at);
    if (ts > 0 && !turnTimeMap.has(tid)) turnTimeMap.set(tid, ts);
  };
  if (Array.isArray(view?.turns)) {
    for (const turn of view.turns) registerTurnMeta(turn);
  }
  for (const page of historyPages) {
    if (Array.isArray(page?.turns)) {
      for (const turn of page.turns) registerTurnMeta(turn);
    }
  }
  function reorderPageTurnBlocks(messages) {
    if (messages.length <= 1) return messages;
    const blocks = [];
    const blockByTurn = /* @__PURE__ */ new Map();
    for (let idx = 0; idx < messages.length; idx += 1) {
      const msg = messages[idx];
      const tid = String(msg.turnId || "").trim();
      const key2 = tid || `__noturn_${blocks.length}`;
      if (tid && blockByTurn.has(tid)) {
        blockByTurn.get(tid).items.push(msg);
      } else {
        const block = {
          key: key2,
          turnId: tid,
          ordinal: tid && turnOrdinalMap.has(tid) ? turnOrdinalMap.get(tid) : null,
          firstTs: parseTimestampMs2(msg.at || msg.created_at) || (tid ? turnTimeMap.get(tid) || 0 : 0),
          pagePos: blocks.length,
          items: [msg]
        };
        blocks.push(block);
        if (tid) blockByTurn.set(tid, block);
      }
    }
    const withOrdinal = blocks.filter((b) => b.ordinal !== null);
    if (withOrdinal.length >= 2) {
      const firstOrd = withOrdinal[0].ordinal;
      const lastOrd = withOrdinal[withOrdinal.length - 1].ordinal;
      if (firstOrd > lastOrd) {
        blocks.reverse();
      }
    } else {
      const withTs = blocks.filter((b) => b.firstTs > 0);
      if (withTs.length >= 2 && withTs[0].firstTs > withTs[withTs.length - 1].firstTs) {
        blocks.reverse();
      }
    }
    const flattened = [];
    for (const block of blocks) {
      for (const item of block.items) flattened.push(item);
    }
    return flattened;
  }
  const merged = [];
  const seen = /* @__PURE__ */ new Map();
  for (const source of [...historyPages].reverse().concat(view)) {
    if (!Array.isArray(source?.messages)) continue;
    for (const msg of reorderPageTurnBlocks(source.messages.filter(Boolean))) {
      const key2 = msg.id && JSON.stringify([msg.id, msg.role, msg.tool]);
      const previous = key2 ? seen.get(key2) : void 0;
      if (previous === void 0) {
        if (key2) seen.set(key2, merged.length);
        merged.push(msg);
      } else {
        const old = merged[previous];
        const richness = (item) => (item.text || "").length + (item.toolCalls?.length || 0) * 50;
        if (richness(msg) >= richness(old)) merged[previous] = msg;
      }
    }
  }
  return { messages: merged, turnOrdinalMap, turnTimeMap };
}
function extractHistoryRecords({ messages, turnOrdinalMap, turnTimeMap }) {
  const commands = [];
  const assistantMessages = [];
  const editSeqs = [];
  const seenCmdKey = /* @__PURE__ */ new Set();
  let seq = 0;
  const EDIT_TOOL_NAMES2 = /* @__PURE__ */ new Set([
    "edit",
    "write",
    "edit_file",
    "write_file",
    "multiedit",
    "multi_edit",
    "notebookedit",
    "notebook_edit",
    "apply_patch",
    "str_replace_editor",
    "patch"
  ]);
  function recordCommandCall(rawCall, parentMsg) {
    if (!rawCall || typeof rawCall !== "object") return;
    const callId = String(rawCall.id || parentMsg.id || "").trim();
    const toolName = normalizeToolName(rawCall.name || parentMsg.tool);
    if (EDIT_TOOL_NAMES2.has(toolName.toLowerCase())) {
      seq += 1;
      editSeqs.push(seq);
      return;
    }
    const rawInput = rawCall.input ?? rawCall.arguments ?? parentMsg.input;
    if (!isCommandTool(toolName, rawInput)) return;
    const { command, cwd } = extractCommandAndCwd(rawInput);
    if (!command) return;
    const fallbackToolText = normalizedStatus(parentMsg?.role) === "tool" && typeof parentMsg?.text === "string" ? /^\s*[（(]\s*(?:ended|completed|output|)\s*[）)]\s*$/i.test(parentMsg.text) ? "" : parentMsg.text : "";
    const outputText = stringifyOutputValue(
      rawCall.output !== void 0 && rawCall.output !== null && rawCall.output !== "" ? rawCall.output : rawCall.error !== void 0 && rawCall.error !== null ? rawCall.error : fallbackToolText
    );
    const dedupeKey = callId ? `call:${callId}:${command}` : "";
    if (dedupeKey && seenCmdKey.has(dedupeKey)) return;
    if (dedupeKey) seenCmdKey.add(dedupeKey);
    const turnId = String(rawCall.turnId || rawCall.turn_id || parentMsg?.turnId || parentMsg?.turn_id || "").trim();
    const verdictInfo = evaluateCommandVerdict(rawCall, outputText);
    const startedAt = rawCall.startedAt || rawCall.started_at || parentMsg?.at || "";
    const endedAt = rawCall.endedAt || rawCall.ended_at || "";
    const at = endedAt || startedAt || (turnId ? turnTimeMap.get(turnId) || "" : "");
    let durationMs = finiteNumber(rawCall.duration, rawCall.duration_ms, rawCall.durationMs);
    if (durationMs === null && startedAt && endedAt) {
      const sMs = parseTimestampMs2(startedAt);
      const eMs = parseTimestampMs2(endedAt);
      if (sMs > 0 && eMs >= sMs) durationMs = eMs - sMs;
    }
    const preview = truncateOutput(outputText);
    seq += 1;
    commands.push({
      id: callId || `cmd-${seq}`,
      seq,
      turnId,
      turnOrdinal: turnId && turnOrdinalMap.has(turnId) ? turnOrdinalMap.get(turnId) : null,
      toolName: toolName || "Shell",
      command,
      cwd,
      verdict: verdictInfo.verdict,
      exitCode: verdictInfo.exitCode,
      exitSource: verdictInfo.exitSource,
      inferred: verdictInfo.inferred,
      outputWarning: verdictInfo.outputWarning ?? false,
      noTestsRan: verdictInfo.noTestsRan ?? false,
      durationMs,
      at,
      outputPreview: preview.text,
      outputTruncated: preview.truncated,
      outputTotalChars: preview.totalChars
    });
  }
  for (let i = 0; i < messages.length; i += 1) {
    const msg = messages[i];
    if (!msg || typeof msg !== "object") continue;
    const role = normalizedStatus(msg.role);
    const turnId = String(msg.turnId || "").trim();
    for (const toolCall of msg.toolCalls || []) recordCommandCall(toolCall, msg);
    if (role === "assistant") {
      const text2 = typeof msg.text === "string" ? msg.text : "";
      if (text2.trim()) {
        seq += 1;
        assistantMessages.push({
          id: String(msg.id || `asst-${seq}`),
          seq,
          turnId,
          at: msg.at || msg.created_at || (turnId ? turnTimeMap.get(turnId) || "" : ""),
          text: text2
        });
      }
    }
  }
  return { commands, assistantMessages, editSeqs };
}

// plugins/ledger-src/src/model/shell-parser.js
var CONTROL_WORDS = /* @__PURE__ */ new Set(["if", "then", "else", "elif", "fi", "for", "while", "until", "do", "done", "case", "esac", "select", "function", "time", "coproc", "trap", "source", ".", "alias", "enable"]);
var CONTROL_PREFIXES = /* @__PURE__ */ new Set(["if", "elif", "then", "else", "while", "until", "do", "time", "coproc"]);
var SHELLS = /* @__PURE__ */ new Set(["sh", "bash", "dash", "zsh", "ksh", "fish", "powershell", "pwsh", "cmd"]);
var WINDOWS_HOST_TOOLS = /* @__PURE__ */ new Set(["cmd", "powershell", "pwsh"]);
var ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
function commandName(word) {
  return String(word ?? "").split(/[\\/]/).at(-1).toLowerCase().replace(/\.(?:exe|cmd|bat|com|ps1)$/, "");
}
function isWindowsAbsolutePath(value) {
  const text2 = String(value ?? "").trim();
  return /^[A-Za-z]:[\\/]/.test(text2) || /^\\\\[^\\/\s]+[\\/]/.test(text2);
}
function isWindowsPathSyntax(value) {
  const text2 = String(value ?? "").trim();
  return isWindowsAbsolutePath(text2) || /^\.{1,2}\\/.test(text2);
}
function looksLikeWindowsShell(source) {
  const text2 = String(source ?? "");
  return /(?:^|[;&|]\s*)(?:cmd|powershell|pwsh)(?:\.exe)?(?=$|[\s;&|()])/i.test(text2) || /(?:^|[;&|]\s*)(?:cd|pushd)(?:\.exe|\.cmd|\.bat)?\s+\/d(?:\s|$)/i.test(text2);
}
function tokenTailAfterSlash(source, slashIndex) {
  return source.slice(slashIndex + 1).split(/[\s;&|()<>"'`]+/, 1)[0] || "";
}
function startsWindowsBackslashToken(source, slashIndex, word, quote) {
  if (quote === "'") return false;
  if (/^[A-Za-z]:\\/.test(word) || /^\\\\/.test(word)) return true;
  if (/^[A-Za-z]:$/.test(word)) return true;
  const tail = tokenTailAfterSlash(source, slashIndex);
  if (!tail) return false;
  const remaining = source.slice(slashIndex + 1);
  if ((!word || /=$/.test(word)) && /^\\[^\\/\s"'`;&|()<>]+\\/.test(remaining)) return true;
  if ((word === "." || word === "..") && tail) return true;
  if ((word || tail.includes("\\")) && /\.(?:exe|cmd|bat|com|ps1)$/i.test(tail)) return true;
  return false;
}
function lexShell(source, { windows = false } = {}) {
  const tokens = [];
  let word = "";
  let start = -1;
  let quote = "";
  let quoted = false;
  let dynamic = false;
  let unsupported = false;
  let windowsPath = false;
  const flush = () => {
    if (start < 0) return;
    tokens.push({ kind: "word", value: word, quoted, dynamic });
    word = "";
    start = -1;
    quoted = false;
    dynamic = false;
    windowsPath = false;
  };
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === "\\" && quote !== "'") {
      if (!windows && !windowsPath && startsWindowsBackslashToken(source, i, word, quote)) windowsPath = true;
      if (windows || windowsPath) {
        if (start < 0) start = i;
        word += ch;
        continue;
      }
      if (next === "\n" || next === "\r" && source[i + 2] === "\n") {
        i += next === "\r" ? 2 : 1;
        continue;
      }
      if (next && (!quote || /[$`"\\]/.test(next))) {
        if (start < 0) start = i;
        word += next;
        quoted = true;
        i += 1;
        continue;
      }
      if (!next) unsupported = true;
    }
    if (quote) {
      if (ch === quote) quote = "";
      else {
        if (quote === '"' && (ch === "$" || ch === "`")) dynamic = true;
        word += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      if (start < 0) start = i;
      quote = ch;
      quoted = true;
      continue;
    }
    if (ch === "#" && start < 0) {
      while (i + 1 < source.length && source[i + 1] !== "\n") i += 1;
      continue;
    }
    if (ch === "`" || ch === "$" && /[(\[{]/.test(next || "") || (ch === "<" || ch === ">") && next === "(") {
      unsupported = true;
      dynamic = true;
    }
    const redirect = /[&<>0-9]/.test(ch) ? /^(?:\d+)?(?:<<<|<<-|<<|>>|<>|>&|<&|>\||>|<)|^&>>?/.exec(source.slice(i))?.[0] : void 0;
    const brace = (ch === "{" || ch === "}") && start < 0 && (!next || /[\s;&|()<>]/.test(next));
    const op = redirect || (/[;&|()\r\n]/.test(ch) || brace ? /^(?:&&|\|\||\|&|\r\n)/.exec(source.slice(i))?.[0] || ch : void 0);
    if (op) {
      const withDescriptor = redirect && /^\d/.test(op);
      if (withDescriptor && start >= 0) {
        word += ch;
        continue;
      }
      flush();
      const value = /^[\r\n]/.test(op) ? "\n" : op;
      tokens.push({ kind: redirect ? "redirect" : "operator", value });
      i += op.length - 1;
      if (/^\d*<<-?$/.test(op)) return { tokens, unsupported: true };
      continue;
    }
    if (/\s/.test(ch)) {
      flush();
      continue;
    }
    if (start < 0) start = i;
    word += ch;
    if (ch === "$" || ch === "~" && word.length === 1) dynamic = true;
  }
  flush();
  return { tokens, unsupported: unsupported || Boolean(quote) };
}
function parseShell(source, { windows = false } = {}) {
  const { tokens, unsupported } = lexShell(String(source ?? ""), { windows });
  let invalid = unsupported;
  let cursor = 0;
  const peek = () => tokens[cursor]?.kind === "operator" ? tokens[cursor].value : "";
  function skipLines() {
    while (peek() === "\n") cursor += 1;
  }
  function parseCommand(depth) {
    const next = peek();
    if (depth >= 32) {
      invalid = true;
      cursor = tokens.length;
      return { kind: "simple", words: [] };
    }
    if (next === "(" || next === "{") {
      cursor += 1;
      const close = next === "(" ? ")" : "}";
      const body = parseList(close, depth + 1);
      if (peek() === close) cursor += 1;
      else invalid = true;
      while (tokens[cursor]?.kind === "redirect") consumeRedirect();
      return { kind: next === "(" ? "subshell" : "group", body };
    }
    const words = [];
    while (cursor < tokens.length && !peek()) {
      if (tokens[cursor].kind === "redirect") consumeRedirect();
      else words.push(tokens[cursor++]);
    }
    const first = words.find((token2) => !ASSIGNMENT.test(token2.value));
    if (first && !first.quoted && (CONTROL_WORDS.has(first.value) || first.value === "export" && words.some((token2) => /^(?:GOFLAGS|MAKEFLAGS|MFLAGS|BASH_ENV|ENV|SHELLOPTS|CDPATH|PATH)=/.test(token2.value)))) invalid = true;
    if (first && !first.quoted && CONTROL_PREFIXES.has(first.value)) return { kind: "simple", words: words.slice(words.indexOf(first) + 1) };
    return { kind: "simple", words };
  }
  function consumeRedirect() {
    cursor += 1;
    if (tokens[cursor]?.kind === "word") cursor += 1;
    else invalid = true;
  }
  function parseList(close, depth) {
    const clauses2 = [];
    skipLines();
    while (cursor < tokens.length && (!close || peek() !== close)) {
      const pipelines = [];
      let logic = "";
      do {
        const commands = [];
        let negated = false;
        if (tokens[cursor]?.value === "!" && !tokens[cursor].quoted) {
          negated = true;
          cursor += 1;
        }
        do {
          const before = cursor;
          commands.push(parseCommand(depth));
          if (cursor === before) invalid = true;
          const pipe = peek();
          if (pipe !== "|" && pipe !== "|&") break;
          cursor += 1;
          skipLines();
        } while (true);
        pipelines.push({ commands, negated, logic });
        logic = peek();
        if (logic !== "&&" && logic !== "||") break;
        cursor += 1;
        skipLines();
      } while (true);
      const separator = peek();
      clauses2.push({ pipelines, background: separator === "&" });
      if (close && separator === close || cursor >= tokens.length) break;
      if ([";", "\n", "&"].includes(separator)) cursor += 1;
      else {
        invalid = true;
        if (separator) cursor += 1;
      }
      skipLines();
    }
    return clauses2;
  }
  const clauses = parseList("", 0);
  return { clauses, unsupported: invalid };
}
function resolveInvocation(words) {
  const argv = words.map((word) => word.value);
  let index = 0;
  let uncertain = false;
  while (index < argv.length) {
    const token2 = argv[index];
    const name = commandName(token2);
    if (ASSIGNMENT.test(token2)) {
      if (/^(?:GOFLAGS|MAKEFLAGS|MFLAGS|BASH_ENV|ENV|SHELLOPTS|CDPATH|PATH)=/.test(token2)) uncertain = true;
      index += 1;
    } else if (["which", "type", "whereis", "hash"].includes(name)) {
      return { argv: [], uncertain: true };
    } else if (name === "command" || name === "exec") {
      index += 1;
      if (name === "exec") uncertain = true;
      while (/^-[p]+$/.test(argv[index] || "") && name === "command") index += 1;
      if (argv[index] === "--") index += 1;
      if (argv[index]?.startsWith("-")) return { argv: [], uncertain: true };
    } else if (name === "env" || name === "nohup" || name === "sudo" || name === "nice" || name === "timeout") {
      index += 1;
      const optionsWithValue = {
        env: /* @__PURE__ */ new Set(["-u", "--unset", "-C", "--chdir", "-S", "--split-string"]),
        sudo: /* @__PURE__ */ new Set(["-u", "-g", "-C", "-D", "-h", "-p", "-R", "-T", "-r", "-t", "--user", "--group", "--chdir"]),
        nice: /* @__PURE__ */ new Set(["-n", "--adjustment"]),
        timeout: /* @__PURE__ */ new Set(["-s", "-k", "--signal", "--kill-after"])
      }[name];
      if (name !== "env") uncertain = true;
      while (argv[index]?.startsWith("-")) {
        const option = argv[index++];
        if (option === "--") break;
        if (name === "env" && !/^(?:-i|--ignore-environment)$/.test(option)) uncertain = true;
        if (optionsWithValue?.has(option)) index += 1;
      }
      if (name === "timeout") index += 1;
    } else {
      break;
    }
  }
  return { argv: argv.slice(index), words: words.slice(index), uncertain };
}
function normalizeCwd(raw) {
  let path = String(raw ?? "").trim().replace(/^file:\/\//, "");
  if (/^[a-z][\w+.-]*:\/\//i.test(path)) return "";
  const windows = /^[a-z]:[\\/]|^\\\\/i.test(path);
  if (windows) path = path.replace(/\\/g, "/").toLowerCase();
  const root = /^[a-z]:\/|^\/\/(?=[^/])|^\//i.exec(path)?.[0] || "";
  const parts = [];
  for (const part of path.slice(root.length).split("/")) {
    if (!part || part === ".") continue;
    if (part === ".." && parts.length > 0 && parts.at(-1) !== "..") parts.pop();
    else if (part !== ".." || !root) parts.push(part);
  }
  return root + parts.join("/");
}
function resolveCwd(base, target) {
  const dir = String(target ?? "");
  if (!dir || dir === "-" || /[$`*?\[\]]|^~/.test(dir)) return "";
  if (/^(?:[a-z]:[\\/]|\/|\\\\)/i.test(dir)) return normalizeCwd(dir);
  return base ? normalizeCwd(`${base.replace(/\/$/, "")}/${dir}`) : "";
}
function downgrade(leaves, attribution, reason) {
  return leaves.map((leaf) => leaf.exitAttribution === "direct" ? { ...leaf, exitAttribution: attribution, exitReason: reason, failureAttributable: false } : leaf);
}
function analyzeShellExitAttribution(command, { cwd = "", parsed = null } = {}) {
  const source = String(command ?? "");
  const windowsContext = isWindowsPathSyntax(cwd) || looksLikeWindowsShell(source);
  const tree = parsed || parseShell(source, { windows: windowsContext });
  function inspectList(tree2, base, initialPipefail, depth) {
    let current = base;
    let pipefail = initialPipefail;
    const leaves = [];
    for (const [clauseIndex, clause] of tree2.clauses.entries()) {
      const hasFallback = clause.pipelines.some((pipeline) => pipeline.logic === "||");
      const joins = clause.pipelines.length > 1;
      let clauseLeaves = [];
      let nextDir = current;
      let nextPipefail = pipefail;
      for (const pipeline of clause.pipelines) {
        const hasPipe = pipeline.commands.length > 1;
        for (const [index, node] of pipeline.commands.entries()) {
          const result = inspectCommand(node, nextDir, nextPipefail, depth);
          const last = index === pipeline.commands.length - 1;
          let segmentLeaves = result.leaves;
          if (pipeline.negated) segmentLeaves = downgrade(segmentLeaves, "masked", "命令前的 ! 反转了退出结果");
          else if (hasPipe && !last && !nextPipefail) segmentLeaves = downgrade(segmentLeaves, "masked", "管道只返回末尾命令的退出码");
          if (joins || hasPipe && nextPipefail) {
            segmentLeaves = segmentLeaves.map((leaf) => ({ ...leaf, failureAttributable: false }));
          }
          clauseLeaves.push(...segmentLeaves);
          if (!hasPipe && !pipeline.negated) {
            nextDir = result.cwd;
            nextPipefail = result.pipefail;
          }
        }
      }
      if (clause.background) clauseLeaves = downgrade(clauseLeaves, "uncertain", "命令通过 & 在后台运行，外层退出码只表示已启动");
      else if (hasFallback) clauseLeaves = downgrade(clauseLeaves, "masked", "|| 后的备用命令可能盖掉实际结果");
      else if (clauseIndex < tree2.clauses.length - 1) clauseLeaves = downgrade(clauseLeaves, "masked", "退出码由后续命令决定");
      if (!clause.background) {
        const ambiguous = hasFallback || joins && clauseIndex < tree2.clauses.length - 1;
        current = (ambiguous || clauseIndex < tree2.clauses.length - 1) && current !== nextDir ? "" : nextDir;
        pipefail = ambiguous ? pipefail && nextPipefail : nextPipefail;
      }
      leaves.push(...clauseLeaves);
    }
    return {
      leaves: tree2.unsupported ? downgrade(leaves, "uncertain", "命令包含无法静态核对的 shell 语法") : leaves,
      cwd: current,
      pipefail
    };
  }
  function inspectCommand(node, base, pipefail, depth) {
    if (node.kind !== "simple") {
      const nested = inspectList({ clauses: node.body }, base, pipefail, depth);
      return node.kind === "group" ? nested : { leaves: nested.leaves, cwd: base, pipefail };
    }
    const { argv, words, uncertain: uncertain2 } = resolveInvocation(node.words);
    const name = commandName(argv[0]);
    if (!name) return { leaves: [], cwd: base, pipefail };
    if (name === "set") {
      let nextPipefail = pipefail;
      let touched = false;
      for (let i = 1; i < argv.length; i += 1) {
        const arg = argv[i];
        if (arg === "--" || arg === "-" || !/^[-+][a-zA-Z]+$/.test(arg)) break;
        if (/^[-+][a-zA-Z]*o$/.test(arg) && i + 1 < argv.length) {
          const opt = argv[++i];
          if (opt === "pipefail") {
            nextPipefail = arg[0] === "-";
            touched = true;
          }
        }
      }
      if (touched) return { leaves: [], cwd: base, pipefail: nextPipefail };
    }
    if (name === "cd" || name === "pushd" || name === "popd") {
      let start = 1;
      if (start < argv.length && /^\/d$/i.test(argv[start]) && start + 1 < argv.length) start += 1;
      const target = argv.slice(start).find((arg) => arg === "-" || !arg.startsWith("-"));
      return { leaves: [], cwd: name === "popd" ? "" : resolveCwd(base, target), pipefail };
    }
    let leaves = [{ argv, cwd: base, exitAttribution: "direct", exitReason: "", failureAttributable: true }];
    if (SHELLS.has(name) || name === "eval") {
      let cIndex = -1;
      const isCmd = name === "cmd";
      if (name !== "eval") {
        for (let i = 1; i < argv.length; i += 1) {
          const arg = argv[i];
          if (arg === "--" || arg === "-") break;
          if (isCmd ? /^\/[ck]$/i.test(arg) : /^-[a-z]*c[a-z]*$/i.test(arg) || arg === "-Command") {
            cIndex = i;
            break;
          }
          if (!isCmd && /^[-+][a-zA-Z]*o$/.test(arg)) {
            i += 1;
            continue;
          }
          if (isCmd ? !arg.startsWith("/") : !arg.startsWith("-") && !arg.startsWith("+")) break;
        }
      }
      const body = name === "eval" ? argv.slice(1).join(" ") : cIndex > 0 ? WINDOWS_HOST_TOOLS.has(name) ? argv.slice(cIndex + 1).join(" ") : argv[cIndex + 1] || "" : "";
      if (body && depth < 8) {
        const nestedWindows = WINDOWS_HOST_TOOLS.has(name) || looksLikeWindowsShell(body);
        const nested = inspectList(parseShell(body, { windows: nestedWindows }), base, false, depth + 1);
        leaves = nested.leaves.length ? nested.leaves : leaves;
      }
      const reason = name === "eval" || cIndex > 0 ? "嵌套 shell 或 eval 的外层退出码无法直接核对" : "执行外部脚本文件，内部具体命令的退出码无法静态核对";
      leaves = downgrade(leaves, "uncertain", reason);
    } else if (uncertain2 || words.some((word) => word.dynamic)) {
      leaves = downgrade(leaves, "uncertain", "包装器或动态参数可能改变执行结果");
    }
    return { leaves, cwd: base, pipefail };
  }
  const segments = inspectList(tree, normalizeCwd(cwd), false, 0).leaves;
  const uncertain = segments.find((segment) => segment.exitAttribution !== "direct");
  return {
    exitAttribution: uncertain?.exitAttribution || (segments.length ? "direct" : "uncertain"),
    reason: uncertain?.exitReason || (segments.length ? "" : "未找到可归属退出码的命令"),
    segments
  };
}

// plugins/ledger-src/src/model/command-classify.js
var COMMAND_CATEGORIES = Object.freeze([
  { id: "build", label: "构建" },
  { id: "test", label: "测试" },
  { id: "lint", label: "类型/检查" },
  { id: "verify", label: "打包/验收" },
  { id: "other", label: "其他命令" }
]);
var CATEGORY_LABEL_MAP = Object.freeze({
  build: "构建",
  test: "测试",
  lint: "类型/检查",
  verify: "打包/验收",
  other: "其他命令"
});
var VERIFICATION_CATEGORIES = /* @__PURE__ */ new Set(["build", "test", "lint", "verify"]);
var CATEGORY_RULES = [
  {
    id: "verify",
    patterns: [
      /^(?:.*\/)?(?:acceptance|acceptance_m5)\.py\b/i,
      /^(?:.*\/)?scripts\/(?:package|verify|release|sync_cnb_release|notices)[\w.-]*\b/i,
      /^\bplugin-release\s+(?:package|verify)\b/i,
      /^\b(?:npm|pnpm|yarn)\s+pack\b/i,
      /^\b(?:cargo|helm|mvn|gradle)\s+package\b/i,
      /^python\d*(?:\.\d+)?\s+-m\s+build\b/i,
      /^\btwine\s+check\b/i,
      /^\bdocker\s+build\b/i,
      /^(?:.*\/)?verify[-_][\w.-]+\.(?:m?js|cjs|py|sh)\b/i,
      /^\b(?:playwright|cypress)\s+(?:test|run)\b/i,
      /^(?:\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?)?(?:e2e|smoke[-_]?test)\b/i,
      /^\bgh\s+release\b/i
    ]
  },
  {
    id: "test",
    patterns: [
      /^\bgo\s+test\b/i,
      /^\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:test|test:[\w:-]+|vitest|jest)\b/i,
      /^\b(?:vitest|jest|mocha|ava|tap|pytest|py\.test|rspec|phpunit|ctest)\b/i,
      /^python\d*(?:\.\d+)?\s+-m\s+(?:pytest|unittest)\b/i,
      /^\bnode\s+--test\b/i,
      /^\b(?:cargo|dotnet|flutter|swift|mix|zig)\s+test\b/i,
      /^\b(?:mvn|mvnw|gradle|gradlew)\s+(?:[\w:-]+\s+)*test\b/i,
      /^(?:.*\/)?test_[\w.-]+\.(?:py|m?js|ts|sh|cmd|bat|ps1)\b/i,
      /^(?:.*\/)?(?:test|tests|pytest|run[-_]?tests?)(?:[-_.][\w.-]+)?\.(?:cmd|bat|ps1)\b/i
    ]
  },
  {
    id: "lint",
    patterns: [
      /^\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:typecheck|type-check|check|lint|lint:[\w:-]+|fmt:check|format:check)\b/i,
      /^\btsc\b(?:\s|$)/i,
      /^\bgo\s+vet\b/i,
      /^\b(?:golangci-lint|staticcheck|revive|eslint|tslint|stylelint|biome|oxlint|ruff|flake8|mypy|pyright|pylint|shellcheck|yamllint|hadolint)\b/i,
      /^\bprettier\s+[^\n;|&]*--check\b/i,
      /^\bcargo\s+(?:clippy|check)\b/i,
      /^\bnode\s+--check\b/i,
      /^python\d*(?:\.\d+)?\s+-m\s+(?:json\.tool|py_compile|compileall)\b/i,
      /^\b(?:gofmt|rustfmt)\s+[^\n;|&]*(?:-l|--check)\b/i,
      /^(?:.*\/)?(?:lint|check|typecheck|type-check)(?:[-_][\w.-]+)?\.(?:cmd|bat|ps1)\b/i
    ]
  },
  {
    id: "build",
    patterns: [
      /^\bgo\s+build\b/i,
      /^\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:build|build:[\w:-]+|compile|bundle)\b/i,
      /^\b(?:vite|webpack|esbuild|rollup|parcel|tsup|next|nuxt|astro)\s+build\b/i,
      /^\b(?:cargo|dotnet|swift|flutter|zig|bazel)\s+build\b/i,
      /^\b(?:mvn|mvnw|gradle|gradlew)\s+(?:[\w:-]+\s+)*(?:compile|build|assemble)\b/i,
      /^\b(?:cmake\s+--build|xcodebuild|msbuild|ninja)\b/i,
      /^(?:.*\/)?scripts\/(?:build|crossbuild|embed_webassets)[\w.-]*\b/i,
      /^(?:.*\/)?(?:build|compile|bundle)(?:[-_][\w.-]+)?\.(?:cmd|bat|ps1)\b/i
    ]
  }
];
var MAKE_TARGETS = [
  ["test", /^(?:tests?|e2e|(?:unit|integration|e2e|check)[-_:]?tests?|tests?[-_:](?:unit|integration|e2e|all|fast|full|smoke|ci))$/i],
  ["lint", /^(?:lint|vet|check|fmt[-_:]?check|format[-_:]?check|type[-_:]?check)$/i],
  ["build", /^(?:build|compile|dist|all|binary|bundle)$/i]
];
var MAKE_VALUE_OPTIONS = /* @__PURE__ */ new Set(["directory", "file", "makefile", "include-dir", "old-file", "assume-old", "what-if", "new-file", "assume-new", "eval"]);
var MAKE_OPTIONAL_NUMBERS = /* @__PURE__ */ new Set(["jobs", "load-average", "max-load"]);
var MAKE_PREVIEW_OPTIONS = /^(?:just-print|dry-run|recon|question|touch|ignore-errors|help|version|eval)$/;
function parseMakeArguments(args) {
  const targets = [];
  const directories = [];
  let customFile = "";
  let uncertain = false;
  let positional = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (!positional && arg === "--") {
      positional = true;
    } else if (!positional && arg.startsWith("--")) {
      const [name, attached] = arg.slice(2).split(/=(.*)/s);
      if (MAKE_PREVIEW_OPTIONS.test(name)) uncertain = true;
      if (MAKE_VALUE_OPTIONS.has(name)) {
        const value = attached ?? args[++i];
        if (name === "directory" && value) directories.push(value);
        if (name === "file" || name === "makefile") customFile = value || "";
      } else if (MAKE_OPTIONAL_NUMBERS.has(name) && attached === void 0 && /^\d+(?:\.\d+)?$/.test(args[i + 1] || "")) {
        i += 1;
      }
    } else if (!positional && /^-[^-]/.test(arg)) {
      for (let j = 1; j < arg.length; j += 1) {
        const option = arg[j];
        if (/[niqthvE]/.test(option)) uncertain = true;
        if (/[CfIoWE]/.test(option)) {
          const value = arg.slice(j + 1) || args[++i];
          if (option === "C" && value) directories.push(value);
          if (option === "f") customFile = value || "";
          break;
        }
        if (/[jl]/.test(option)) {
          if (/^\d+(?:\.\d+)?$/.test(arg.slice(j + 1))) break;
          if (j === arg.length - 1 && /^\d+(?:\.\d+)?$/.test(args[i + 1] || "")) i += 1;
        }
      }
    } else if (!/^[^=\s]+(?:[:+?!])?=/.test(arg)) {
      targets.push(arg);
    } else if (/^(?:MAKEFLAGS|MFLAGS|SHELL|\.SHELLFLAGS)\s*[+:?]?=/.test(arg)) {
      uncertain = true;
    }
  }
  return { targets, directories, customFile, uncertain };
}
var TOOL_PATTERNS = [
  ["go-test", /^go test(?: |$)/i],
  ["go-vet", /^go vet(?: |$)/i],
  ["typecheck", /^(?:(?:npm|pnpm|yarn|bun) (?:run )?)?(?:typecheck|type-check|tsc)(?: |$)/i],
  ["eslint", /^eslint(?: |$)/i],
  ["pytest", /^(?:py\.test|(?:python\d*(?:\.\d+)? -m )?pytest)(?: |$)/i],
  ["vitest", /^vitest(?: |$)/i],
  ["jest", /^jest(?: |$)/i],
  ["cargo-test", /^cargo test(?: |$)/i],
  ["acceptance", /^(?:python\d*(?:\.\d+)? )?(?:\S*\/)?acceptance(?:_m5)?\.py(?: |$)/i],
  ["npm-build", /^npm run build(?: |$)/i],
  ["npm-test", /^npm (?:run )?test(?: |$)/i]
];
var SCRIPT_LAUNCHERS = /* @__PURE__ */ new Set(["python", "python2", "python3", "node", "sh", "bash", "zsh"]);
var PACKAGE_MANAGERS = /* @__PURE__ */ new Set(["npm", "pnpm", "yarn", "bun"]);
var TOOL_LAUNCHERS = /* @__PURE__ */ new Set(["npx", "bunx"]);
var NON_EXECUTION_FLAGS = /^(?:--help|--version|--dry-run|--listTests|--list-tests|--collect-only|--list-only|--no-run|--passWithNoTests|--showConfig|--help-config)(?:=|$)/;
var FILTER_FLAGS = /^(?:--?(?:run|skip|short|k|grep|t|test-name-pattern|testNamePattern|filter|testPathPattern|testPathPatterns|tests|test|package|manifest-path|rootdir|workspace|directory|cwd|workdir|prefix|markexpr|ignore|ignore-glob|deselect|exclude|testPathIgnorePatterns|test-path-ignore-patterns)|-[wF])(?:=|$)/;
var EXCLUDE_FILTER_FLAGS = /^(?:--?(?:skip|ignore|ignore-glob|deselect|exclude|testPathIgnorePatterns|test-path-ignore-patterns))$/;
var NO_FILTER_VALUE = /^(?:-short|--short|--all-targets|--lib|--doc|--bins|--benches|--examples|--tests|--passWithNoTests)$/;
var POSITIONAL_OPTIONS_WITH_VALUE = /^(?:-c|-o|-p|-n|-j|-r|-C|--config|--project|--target|--features|--profile|--maxWorkers|--reporter|--pool|--color|--timeout|--jobs|--log-cli-level|--cov-report|-count|--count|-timeout|-tags|--tags|-parallel|--parallel|-cpu|--cpu|-coverprofile|--coverprofile|-covermode|--covermode|-coverpkg|--coverpkg|-vet|--vet|-gcflags|--gcflags|-ldflags|--ldflags|-asmflags|--asmflags|-exec|--exec|-benchtime|--benchtime|-fuzztime|--fuzztime|-blockprofile|--blockprofile|-cpuprofile|--cpuprofile|-memprofile|--memprofile|-mutexprofile|--mutexprofile|-trace|--trace|-outputdir|--outputdir)$/;
function executableArgv(argv) {
  if (TOOL_LAUNCHERS.has(commandName(argv[0]))) {
    const start = argv.findIndex((arg, i) => i > 0 && !arg.startsWith("-"));
    return start < 0 ? [] : argv.slice(start);
  }
  if (commandName(argv[0]) === "pnpm" && argv[1] === "exec") return argv.slice(2);
  return argv;
}
function scopeWords(text2) {
  const words = String(text2 ?? "").toLowerCase().match(/[a-z0-9_./:@-]+/g) || [];
  return [...new Set(words.map((word) => word.replace(/^\.\//, "").replace(/[.:]+$/, "")).filter(Boolean))];
}
function stripPackageManagerOptions(args) {
  const valueFlags = /* @__PURE__ */ new Set(["-w", "--workspace", "--prefix", "-C", "--cwd", "--dir", "--filter", "-F"]);
  let i = 0;
  while (i < args.length) {
    const arg = args[i];
    if (arg === "--" || !arg.startsWith("-")) break;
    const [flag, attached] = arg.split(/=(.*)/s);
    if (valueFlags.has(flag) && attached === void 0) i += 2;
    else i += 1;
  }
  return args.slice(i);
}
function normalizeMatchPath(value) {
  return String(value ?? "").replace(/\\/g, "/");
}
function detectScope(name, args, categories, make, effectiveCwd, repoRoot) {
  const targets = [];
  const excluded = /* @__PURE__ */ new Set();
  const argsAfter = (names) => args.slice(args.findIndex((arg) => names.includes(arg)) + 1);
  const isTest = categories.includes("test") || categories.includes("verify") && ["playwright", "cypress"].includes(name);
  if (make) {
    targets.push(...make.directories);
    if (make.customFile) targets.push(make.customFile);
    if (make.targets.some((target) => /(?:unit|integration|e2e|fast|smoke)/i.test(target))) targets.push(...make.targets);
  } else if (isTest) {
    let operands = args;
    const effectiveTool = /^python\d*(?:\.\d+)?$/.test(name) && args[0] === "-m" ? String(args[1] || "").toLowerCase() : PACKAGE_MANAGERS.has(name) && args.includes("vitest") ? "vitest" : name;
    if (name === "go" || name === "cargo" || ["dotnet", "flutter", "swift", "playwright", "cypress"].includes(name)) operands = argsAfter(["test", "run"]);
    else if (name === "vitest") operands = args[0] === "run" || args[0] === "watch" ? args.slice(1) : args;
    else if (name === "node") operands = args.filter((arg) => arg !== "--test");
    else if (/^python\d*(?:\.\d+)?$/.test(name)) operands = args[0] === "-m" ? args.slice(2) : args;
    else if (PACKAGE_MANAGERS.has(name)) {
      const pmRest = stripPackageManagerOptions(args);
      const subIdx = pmRest.findIndex((arg) => arg === "test" || arg === "vitest" || arg === "jest" || /^test:/.test(arg));
      operands = subIdx >= 0 ? pmRest.slice(subIdx + 1) : [];
    } else if (["mvn", "mvnw", "gradle", "gradlew", "mix", "zig"].includes(name)) operands = argsAfter(["test"]);
    let broadGo = false;
    for (let i = 0; i < operands.length; i += 1) {
      const arg = operands[i];
      if (arg === "--") continue;
      const [flag, value] = arg.split(/=(.*)/s);
      const isVitestFullRun = effectiveTool === "vitest" && flag === "--run" && value === void 0;
      const isCargoFullWorkspace = name === "cargo" && flag === "--workspace" && value === void 0;
      const isNpmAllWorkspaces = PACKAGE_MANAGERS.has(name) && flag === "--workspaces" && value === void 0;
      const isPytestMarker = (effectiveTool === "pytest" || effectiveTool === "py.test") && flag === "-m";
      const isCargoPackage = name === "cargo" && flag === "-p";
      if (isVitestFullRun || isCargoFullWorkspace || isNpmAllWorkspaces) {
        continue;
      }
      if ((FILTER_FLAGS.test(flag) || isPytestMarker || isCargoPackage) && (flag !== "--test" || name === "cargo")) {
        const target = value ?? (!NO_FILTER_VALUE.test(flag) && operands[i + 1] && !operands[i + 1].startsWith("-") ? operands[++i] : flag);
        targets.push(target);
        if (EXCLUDE_FILTER_FLAGS.test(flag) || /\bnot\b/i.test(target)) excluded.add(target);
      } else if (NO_FILTER_VALUE.test(flag) || flag === "-Dtest") {
        targets.push(value ?? flag);
      } else if (POSITIONAL_OPTIONS_WITH_VALUE.test(flag) || flag === "-m" || flag === "--test-threads" && name === "cargo") {
        if (value === void 0) i += 1;
      } else if (arg === "./..." || arg === "...") {
        broadGo = true;
      } else if (!arg.startsWith("-") && arg !== "." && arg !== "./") {
        targets.push(arg);
      }
    }
    if (name === "go" && !broadGo && !targets.length) targets.push("当前 Go 包");
    if (PACKAGE_MANAGERS.has(name)) {
      for (let i = 0; i < args.length; i += 1) {
        const arg = args[i];
        if (arg === "--") break;
        if (/^test:/.test(arg)) targets.push(arg);
        if (/^(?:--workspace|-w|--filter|-F|--prefix|-C|--cwd|--dir)(?:=|$)/.test(arg)) {
          const target = arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : args[++i];
          if (target && target !== "." && target !== "./") targets.push(target);
        }
      }
    }
  } else if (name === "go" && ["build", "vet"].includes(args[0])) {
    const packages = args.slice(1).filter((arg) => !arg.startsWith("-"));
    if (!packages.includes("./...") && !packages.includes("...")) targets.push(...packages.length ? packages : ["当前 Go 包"]);
  }
  if (repoRoot && effectiveCwd && effectiveCwd !== repoRoot) targets.push(effectiveCwd);
  const scopeTargets = [...new Set(targets.filter(Boolean))];
  return { scope: scopeTargets.length ? "targeted" : "full", scopeTargets, scopeKeys: scopeTargets.filter((target) => !excluded.has(target)).flatMap((target) => {
    const words = scopeWords(target);
    const basename = target.split(/[\\/]/).at(-1);
    return [.../* @__PURE__ */ new Set([...words, ...scopeWords(basename)])];
  }) };
}
function classifySegment(segment, repoRoot) {
  const argv = executableArgv(segment.argv);
  const name = commandName(argv[0]);
  const args = argv.slice(1);
  const make = name === "make" || name === "gmake" ? parseMakeArguments(args) : null;
  let categories = [];
  if (make) {
    categories = make.targets.length ? MAKE_TARGETS.filter(([, pattern]) => make.targets.some((target) => pattern.test(target))).map(([id]) => id) : ["build"];
  } else if (name) {
    const invocation = [name, ...PACKAGE_MANAGERS.has(name) ? stripPackageManagerOptions(args) : args].map(normalizeMatchPath).join(" ");
    const leading = PACKAGE_MANAGERS.has(name) || SCRIPT_LAUNCHERS.has(name) || /^python\d*(?:\.\d+)?$/.test(name) || ["go", "cargo", "mvn", "mvnw", "gradle", "gradlew", "docker", "gh", "helm", "cmake", "bazel", "dotnet", "flutter", "swift", "mix", "zig", "twine", "plugin-release", "playwright", "cypress"].includes(name);
    const direct = normalizeMatchPath(argv[0]).replace(/^\.\//, "");
    categories = CATEGORY_RULES.filter((rule) => rule.patterns.some((pattern) => pattern.test(leading ? invocation : direct))).map((rule) => rule.id);
    if (/^(?:python\d*(?:\.\d+)?|sh|bash|zsh|node)$/.test(name) && args[0] && !args[0].startsWith("-")) {
      const scriptPath = normalizeMatchPath(args[0]);
      for (const rule of CATEGORY_RULES) {
        if (!categories.includes(rule.id) && rule.patterns.some((pattern) => pattern.test(scriptPath))) categories.push(rule.id);
      }
      if (["sh", "bash", "zsh"].includes(name) && /(?:^|\/)build[\w.-]*\.sh$/i.test(scriptPath) && !categories.includes("build")) categories.push("build");
    }
  }
  const normalized = [name, ...args].map(normalizeMatchPath).join(" ");
  const toolIds = TOOL_PATTERNS.filter(([, re]) => re.test(normalized) || re.test(argv.map(normalizeMatchPath).join(" "))).map(([id]) => id);
  const scope = detectScope(name, args, categories, make, segment.cwd, repoRoot);
  const makeCwd = make?.directories.reduce(resolveCwd, segment.cwd) ?? segment.cwd;
  const outsideRepo = Boolean(repoRoot && (!makeCwd || makeCwd !== repoRoot && !makeCwd.startsWith(repoRoot.endsWith("/") ? repoRoot : `${repoRoot}/`)));
  const skipsExecution = argv.some((arg, i) => i > 0 && (NON_EXECUTION_FLAGS.test(arg) || name === "go" && args[0] === "test" && /^(?:-c|-list|-test\.list)(?:=|$)/.test(arg) || /^-run=\^\$$/.test(arg) || arg === "-run" && argv[i + 1] === "^$" || toolIds.includes("pytest") && /^(?:--setup-plan|--setup-only|--fixtures|--markers)(?:=|$)/.test(arg)));
  const uncertain = make?.uncertain || skipsExecution;
  const attribution = uncertain && segment.exitAttribution === "direct" ? { exitAttribution: "uncertain", exitReason: "命令选项可能只预览、列出或跳过实际验证", failureAttributable: false } : {};
  const independentTargets = make?.targets.filter((target) => MAKE_TARGETS.some(([, pattern]) => pattern.test(target))) || [];
  return {
    ...segment,
    ...attribution,
    ...scope,
    cwd: makeCwd,
    outsideRepo,
    categories,
    toolIds,
    failureAttributable: Object.hasOwn(attribution, "failureAttributable") ? false : segment.failureAttributable && independentTargets.length <= 1,
    targets: make?.targets || []
  };
}
function classifyCommand(command, { cwd = "", repoRoot = "" } = {}) {
  repoRoot = normalizeCwd(repoRoot);
  const attribution = analyzeShellExitAttribution(command, { cwd: cwd || repoRoot });
  const segments = attribution.segments.map((segment) => classifySegment(segment, repoRoot));
  const verification = segments.filter((segment) => segment.categories.length);
  const categories = ["verify", "test", "build", "lint"].filter((category) => verification.some((segment) => segment.categories.includes(category)));
  const targets = [...new Set(verification.flatMap((segment) => segment.targets))];
  const scopeTargets = [...new Set(verification.flatMap((segment) => segment.scopeTargets))];
  const uncertain = (verification.length ? verification : segments).find((segment) => segment.exitAttribution !== "direct");
  return {
    primary: categories[0] || "other",
    categories: categories.length ? categories : ["other"],
    targets,
    scope: scopeTargets.length ? "targeted" : "full",
    scopeTargets,
    segments: verification,
    exitAttribution: uncertain?.exitAttribution || (verification.some((segment) => segment.exitAttribution === "direct") ? "direct" : attribution.exitAttribution),
    exitReason: uncertain?.exitReason || ""
  };
}
function prepareCommand(command, repoRoot = "", analysis = classifyCommand(command.command, { cwd: command.cwd, repoRoot })) {
  const verification = analysis.categories.some((category) => VERIFICATION_CATEGORIES.has(category));
  const verdict = command.receiptVerdict ?? command.verdict ?? (Number.isInteger(command.exitCode) ? command.exitCode === 0 ? "passed" : "failed" : "unknown");
  const hasAttributedResult = analysis.segments.some((segment) => segment.exitAttribution === "direct" && (verdict !== "failed" || segment.failureAttributable || command.exitCode == null));
  const verificationPassed = verdict === "passed" && command.exitCode === 0 && command.exitSource === "field";
  const noTestsRan = verification && Boolean(command.noTestsRan);
  const displayVerdict = verification && verdict !== "running" && (!hasAttributedResult || verdict === "passed" && (!verificationPassed || noTestsRan || analysis.exitAttribution !== "direct")) ? "unknown" : verdict;
  return {
    ...command,
    category: analysis.primary,
    categories: analysis.categories,
    isVerification: verification,
    verdict: displayVerdict,
    receiptVerdict: verdict,
    targets: analysis.targets,
    scope: analysis.scope,
    scopeTargets: analysis.scopeTargets,
    exitAttribution: analysis.exitAttribution,
    noTestsRan,
    exitReason: (noTestsRan ? "输出显示没有执行任何测试" : analysis.exitReason) || (verification && displayVerdict === "unknown" && verdict === "failed" ? "外层退出失败，无法判断哪条命令先失败" : ""),
    segments: analysis.segments
  };
}

// plugins/cockpit-src/src/model/verification.js
var MAX_TURNS = 256;
var MAX_MESSAGES2 = 256;
var MAX_TOOL_CALLS_PER_MESSAGE = 64;
var MAX_COMMANDS_TO_INSPECT = 64;
var MAX_COMMAND_CHARS = 4096;
var MAX_OUTPUT_CHARS = 16384;
var MAX_OUTPUT_BLOCKS = 32;
var LABELS = Object.freeze({
  test: Object.freeze({
    ok: "最近测试 · 退出码 0",
    error: "最近测试 · 失败",
    timeout: "最近测试 · 超时",
    unknown: "测试结果待核对",
    stale: "测试后待复测"
  }),
  build: Object.freeze({
    ok: "最近构建 · 退出码 0",
    error: "最近构建 · 失败",
    timeout: "最近构建 · 超时",
    unknown: "构建结果待核对",
    stale: "构建后待复测"
  }),
  lint: Object.freeze({
    ok: "最近校验 · 退出码 0",
    error: "最近校验 · 失败",
    timeout: "最近校验 · 超时",
    unknown: "校验结果待核对",
    stale: "校验后待复测"
  }),
  verify: Object.freeze({
    ok: "最近验收 · 退出码 0",
    error: "最近验收 · 失败",
    timeout: "最近验收 · 超时",
    unknown: "验收结果待核对",
    stale: "验收后待复测"
  })
});
var MAIN_AGENT_ID = "main";
var FOREIGN_ROLE_RE = /(?:subagent|sidechain|delegate|worker|peer|other[_-]?agent|foreign)/i;
var SUBAGENT_TOOL_RE = /^(?:subagent|agent|task|delegate|spawn_?agent|invoke_?subagent|dispatch_?agent|worker|swarm|send_?message|run_?subagent|call_?agent)$/i;
var FOREIGN_ID_KEYS = [
  "subagentId",
  "subagent_id",
  "subagentName",
  "subagent_name",
  "parentToolUseId",
  "parent_tool_use_id",
  "parentCallId",
  "parent_call_id",
  "parentSessionId",
  "parent_session_id",
  "childSessionId",
  "child_session_id",
  "delegatedFrom",
  "delegated_from",
  "delegatedTo",
  "delegated_to",
  "workerId",
  "worker_id",
  "peerId",
  "peer_id"
];
var EDIT_TOOL_NAMES = /* @__PURE__ */ new Set([
  "edit",
  "write",
  "edit_file",
  "write_file",
  "multiedit",
  "multi_edit",
  "notebookedit",
  "notebook_edit",
  "apply_patch",
  "str_replace_editor",
  "patch",
  "apply_edits",
  "write_to_file",
  "replace_file_content",
  "multi_replace_file_content",
  "create_file",
  "update_file",
  "modify_file",
  "delete_file",
  "remove_file",
  "save_file",
  "file_edit",
  "file_write",
  "fs_write",
  "editfile",
  "writefile",
  "createfile",
  "replacefile",
  "applypatch",
  "applyedits"
]);
var TIMEOUT_STATUSES = /* @__PURE__ */ new Set(["timeout", "timed_out"]);
var FAILED_STATUS_SET = /* @__PURE__ */ new Set([
  "failed",
  "error",
  "errored",
  "timeout",
  "timed_out",
  "denied",
  "rejected",
  "crashed",
  "exception",
  "cancelled",
  "canceled",
  "aborted",
  "killed"
]);
var INFLIGHT_STATUS_SET = /* @__PURE__ */ new Set([
  "running",
  "pending",
  "in_progress",
  "waiting",
  "awaiting_approval",
  "started",
  "queued",
  "streaming",
  "executing",
  "active"
]);
var OUTPUT_TIMEOUT_RE = /(?:^|\n)\s*(?:(?:command|process|execution|operation|task)\s+timed\s+out\b|timed\s+out\s+after\b|error:\s*ETIMEDOUT\b|(?:命令|执行|进程)超时)/i;
var ERROR_TIMEOUT_RE = /\b(?:timed?\s*out|ETIMEDOUT|timeout)\b|超时/i;
var BACKGROUND_START_RE2 = /(?:^|\n)task_id:\s*\S+[\s\S]{0,600}?(?:^|\n)status:\s*(?:running|pending|queued|starting)\b/i;
var BACKGROUND_HINT_RE2 = /(?:automatic_notification:\s*true|human_shell_hint:|runs in the background|moved this task to the background|started in background|running in background|completion arrives automatically)/i;
function nonEmptyString(value) {
  return typeof value === "string" ? value.trim() : "";
}
function objectOf(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}
function hasStatus(obj, statuses) {
  return !!obj && [obj.status, obj.outcome, obj.state].some((value) => statuses.has(normalizedStatus(value)));
}
var EXIT_FIELDS = ["exitCode", "exit_code", "returnCode", "return_code", "returncode", "exitStatus", "exit_status"];
function hasConflictingExit(call) {
  return [call, call.output, call.result, call.metadata, call.meta, call.details, call.error].some((obj) => objectOf(obj) && EXIT_FIELDS.some((key2) => obj[key2] != null && finiteInt(obj[key2]) !== 0));
}
function turnIdOf2(item) {
  return nonEmptyString(item?.turnId || item?.turn_id);
}
function sessionIdOf(item) {
  return nonEmptyString(item?.sessionId || item?.session_id);
}
function hasForeignAgent(item, expected) {
  const nested = objectOf(item.agent);
  const ids = [item.agentId, item.agent_id, nested ? nested.id || nested.name : item.agent];
  if (!ids.some(nonEmptyString)) ids.push(item.agentName, item.agent_name);
  return ids.some((id) => nonEmptyString(id) && id.trim().toLowerCase() !== expected);
}
var MCP_EDIT_SUFFIX_RE = /(?:^|_)(?:edit_?file|write_?file|multi_?edit|notebook_?edit|apply_?patch|apply_?edits|str_replace_editor|write_to_file|replace_file_content|multi_replace_file_content|create_file|update_file|modify_file|delete_file|remove_file|save_file|file_edit|file_write|fs_write)$/;
function normalizeToolTail(rawName) {
  const lower = nonEmptyString(rawName).toLowerCase();
  if (!lower) return "";
  return lower.split(/[.:/]/).pop() || lower;
}
function stripMcpSinglePrefix(tail) {
  return tail.startsWith("mcp_") ? tail.replace(/^mcp_[^_]+_/, "") : tail;
}
function isSubagentToolName(rawName) {
  const lower = nonEmptyString(rawName).toLowerCase();
  if (!lower) return false;
  const tail = normalizeToolTail(lower);
  const stripped = stripMcpSinglePrefix(tail);
  return SUBAGENT_TOOL_RE.test(tail) || SUBAGENT_TOOL_RE.test(stripped) || /(?:subagent|spawn_?agent|invoke_?subagent|dispatch_?agent)/i.test(lower);
}
function isEditToolName(rawName) {
  const tail = normalizeToolTail(rawName);
  if (!tail) return false;
  if (EDIT_TOOL_NAMES.has(tail)) return true;
  if (tail.startsWith("mcp_")) {
    return EDIT_TOOL_NAMES.has(stripMcpSinglePrefix(tail)) || MCP_EDIT_SUFFIX_RE.test(tail);
  }
  return false;
}
function isDeniedCall(call) {
  const st = normalizedStatus(call?.status || call?.outcome || call?.state);
  return st === "denied" || st === "rejected";
}
function isForeignRecord(item, ctx) {
  if (!item || typeof item !== "object") return false;
  if (item.isSubagent === true || item.is_subagent === true || item.subagent === true || item.fromSubagent === true || item.from_subagent === true || item.isSidechain === true || item.is_sidechain === true || item.sidechain === true || item.delegated === true || item.isDelegated === true || item.is_delegated === true || item.external === true || item.foreign === true) {
    return true;
  }
  if (typeof item.subagent === "string" && item.subagent.trim()) return true;
  for (const key2 of FOREIGN_ID_KEYS) {
    if (nonEmptyString(item[key2])) return true;
  }
  for (const key2 of ["role", "source", "origin", "actor", "sender"]) {
    const val = nonEmptyString(item[key2]);
    if (val && FOREIGN_ROLE_RE.test(val)) return true;
  }
  const sid = sessionIdOf(item);
  if (ctx.sessionId && sid && sid !== ctx.sessionId) return true;
  return hasForeignAgent(item, ctx.agentId);
}
function boundText(text2, limit = MAX_OUTPUT_CHARS) {
  if (typeof text2 !== "string" || text2.length <= limit) return { text: text2, truncated: false };
  const head = Math.floor(limit / 2);
  const tail = limit - head;
  return { text: `${text2.slice(0, head)}
...
${text2.slice(text2.length - tail)}`, truncated: true };
}
function boundOutputValue(value) {
  if (typeof value === "string") {
    const res = boundText(value, MAX_OUTPUT_CHARS);
    return { value: res.text, truncated: res.truncated };
  }
  if (Array.isArray(value)) {
    let truncated = value.length > MAX_OUTPUT_BLOCKS;
    const half = Math.floor(MAX_OUTPUT_BLOCKS / 2);
    const slice = truncated ? value.slice(0, half).concat(value.slice(-(MAX_OUTPUT_BLOCKS - half))) : value;
    const itemLimit = Math.floor(MAX_OUTPUT_CHARS / 4);
    const bounded = slice.map((item) => {
      if (typeof item === "string") {
        const res = boundText(item, itemLimit);
        if (res.truncated) truncated = true;
        return res.text;
      }
      if (!item || typeof item !== "object") return item;
      const next = { ...item };
      if (typeof next.text === "string") {
        const res = boundText(next.text, itemLimit);
        if (res.truncated) truncated = true;
        next.text = res.text;
      }
      if (typeof next.content === "string") {
        const res = boundText(next.content, itemLimit);
        if (res.truncated) truncated = true;
        next.content = res.text;
      }
      return next;
    });
    return { value: bounded, truncated };
  }
  const obj = objectOf(value);
  if (obj) {
    let truncated = false;
    const next = { ...obj };
    for (const key2 of ["stdout", "stderr", "output", "text", "content", "message", "error"]) {
      if (typeof next[key2] === "string") {
        const res = boundText(next[key2], MAX_OUTPUT_CHARS);
        if (res.truncated) truncated = true;
        next[key2] = res.text;
      }
    }
    return { value: next, truncated };
  }
  return { value, truncated: false };
}
function turnTimestamp(turn) {
  return parseTimestampMs2(
    turn?.ended_at || turn?.endedAt || turn?.started_at || turn?.startedAt || turn?.created_at || turn?.createdAt
  );
}
function peekEdgeObjects(list) {
  let first = null;
  const headEnd = Math.min(list.length, 16);
  for (let i = 0; i < headEnd; i += 1) {
    if (list[i] && typeof list[i] === "object") {
      first = list[i];
      break;
    }
  }
  let last = null;
  const tailStart = Math.max(0, list.length - 16);
  for (let i = list.length - 1; i >= tailStart; i -= 1) {
    if (list[i] && typeof list[i] === "object") {
      last = list[i];
      break;
    }
  }
  return { first, last };
}
function turnOrderDirection(turns) {
  if (turns.length < 2) return 0;
  const { first, last } = peekEdgeObjects(turns);
  if (!first || !last || first === last) return 0;
  const firstOrd = finiteInt(first.ordinal);
  const lastOrd = finiteInt(last.ordinal);
  if (firstOrd !== null && lastOrd !== null && firstOrd !== lastOrd) return firstOrd > lastOrd ? -1 : 1;
  const firstTs = turnTimestamp(first);
  const lastTs = turnTimestamp(last);
  if (firstTs > 0 && lastTs > 0 && firstTs !== lastTs) return firstTs > lastTs ? -1 : 1;
  return 0;
}
function sliceBoundedTurns(rawTurns) {
  if (!Array.isArray(rawTurns) || rawTurns.length === 0) return [];
  if (rawTurns.length <= MAX_TURNS) return rawTurns;
  const dir = turnOrderDirection(rawTurns);
  if (dir === 0) return null;
  return dir < 0 ? rawTurns.slice(0, MAX_TURNS) : rawTurns.slice(-MAX_TURNS);
}
function sliceBoundedMessages(rawMessages, turnOrdMap, turnTsMap) {
  if (!Array.isArray(rawMessages) || rawMessages.length === 0) return [];
  if (rawMessages.length <= MAX_MESSAGES2) return rawMessages;
  const { first, last } = peekEdgeObjects(rawMessages);
  if (first && last && first !== last) {
    const fTid = turnIdOf2(first);
    const lTid = turnIdOf2(last);
    const fOrd = fTid && turnOrdMap.has(fTid) ? turnOrdMap.get(fTid) : null;
    const lOrd = lTid && turnOrdMap.has(lTid) ? turnOrdMap.get(lTid) : null;
    if (fOrd !== null && lOrd !== null && fOrd !== lOrd) {
      return fOrd > lOrd ? rawMessages.slice(0, MAX_MESSAGES2) : rawMessages.slice(-MAX_MESSAGES2);
    }
    const fTs = parseTimestampMs2(first.at || first.created_at) || (fTid ? turnTsMap.get(fTid) || 0 : 0);
    const lTs = parseTimestampMs2(last.at || last.created_at) || (lTid ? turnTsMap.get(lTid) || 0 : 0);
    if (fTs > 0 && lTs > 0 && fTs !== lTs) {
      return fTs > lTs ? rawMessages.slice(0, MAX_MESSAGES2) : rawMessages.slice(-MAX_MESSAGES2);
    }
  }
  return null;
}
function hasTruncatedFlag(obj) {
  if (!obj || typeof obj !== "object") return false;
  return Boolean(
    obj.truncated === true || obj.isTruncated === true || obj.is_truncated === true || obj.outputTruncated === true || obj.output_truncated === true || obj.commandTruncated === true || obj.command_truncated === true || obj.inputTruncated === true || obj.input_truncated === true || obj.toolCallsTruncated === true || obj.tool_calls_truncated === true || obj.partial === true || obj.incomplete === true
  );
}
function sanitizeMessages(rawMessages, ctx, foreignTurnIds) {
  const sanitized = [];
  for (const msg of rawMessages) {
    if (!msg || typeof msg !== "object") continue;
    if (isForeignRecord(msg, ctx)) continue;
    const tid = turnIdOf2(msg);
    if (tid && foreignTurnIds.has(tid)) continue;
    const role = normalizedStatus(msg.role);
    const isTool = role === "tool";
    const isAssistant = role === "assistant";
    if (!isTool && !isAssistant) {
      if (role === "user") {
        sanitized.push({
          id: msg.id,
          role: msg.role,
          turnId: tid,
          at: msg.at,
          created_at: msg.created_at,
          text: ""
        });
      }
      continue;
    }
    const msgTruncated = hasTruncatedFlag(msg);
    let toolCalls;
    if (Array.isArray(msg.toolCalls) && msg.toolCalls.length > 0) {
      const boundedCalls = msg.toolCalls.length > MAX_TOOL_CALLS_PER_MESSAGE ? msg.toolCalls.slice(-MAX_TOOL_CALLS_PER_MESSAGE) : msg.toolCalls;
      toolCalls = [];
      for (const call of boundedCalls) {
        if (!call || typeof call !== "object") continue;
        if (isForeignRecord(call, ctx)) continue;
        const callTid = turnIdOf2(call);
        if (callTid && foreignTurnIds.has(callTid)) continue;
        const callName = nonEmptyString(isTool ? call.name || msg.tool : call.name);
        if (isSubagentToolName(callName)) continue;
        if (isEditToolName(callName)) {
          if (!isDeniedCall(call)) {
            toolCalls.push({
              id: call.id,
              name: "edit_file",
              turnId: callTid || tid
            });
          }
          continue;
        }
        const nextCall = { ...call };
        if (callTid && !nextCall.turnId) nextCall.turnId = callTid;
        let outputTruncated = false;
        if (nextCall.output !== void 0) {
          const bounded = boundOutputValue(nextCall.output);
          nextCall.output = bounded.value;
          if (bounded.truncated) outputTruncated = true;
        }
        if (typeof nextCall.error === "string") {
          const bounded = boundText(nextCall.error, MAX_OUTPUT_CHARS);
          nextCall.error = bounded.text;
          if (bounded.truncated) outputTruncated = true;
        }
        if (outputTruncated) nextCall._outputBounded = true;
        toolCalls.push(nextCall);
      }
    } else if (isTool && isEditToolName(msg.tool) && !isDeniedCall(msg)) {
      toolCalls = [{ id: msg.id, name: "edit_file", turnId: tid }];
    }
    const nextMsg = {
      id: msg.id,
      role: msg.role,
      turnId: tid,
      at: msg.at,
      created_at: msg.created_at,
      text: ""
    };
    if (isTool) {
      if (msg.tool !== void 0) nextMsg.tool = msg.tool;
      if (msg.input !== void 0) nextMsg.input = msg.input;
      if (typeof msg.text === "string") {
        const bounded = boundText(msg.text, MAX_OUTPUT_CHARS);
        nextMsg.text = bounded.text;
        if (bounded.truncated) nextMsg._textBounded = true;
      }
    }
    if (msgTruncated) nextMsg._msgTruncated = true;
    if (toolCalls !== void 0) nextMsg.toolCalls = toolCalls;
    sanitized.push(nextMsg);
  }
  return sanitized;
}
function uniqueMaxBy(ids, scoreOf) {
  let bestScore = -Infinity;
  let winners = [];
  for (const id of ids) {
    const score = scoreOf(id);
    if (score > bestScore) {
      bestScore = score;
      winners = [id];
    } else if (score === bestScore) {
      winners.push(id);
    }
  }
  return winners;
}
function selectCurrentTurn(sanitizedTurns, orderedMessages, turnOrdinalMap, turnTimeMap) {
  const effectiveTimeMap = new Map(turnTimeMap);
  const turnIds = [];
  const turnIdSet = /* @__PURE__ */ new Set();
  const addTurnId = (tid) => {
    if (!tid || turnIdSet.has(tid)) return;
    turnIdSet.add(tid);
    turnIds.push(tid);
  };
  for (const turn of sanitizedTurns) addTurnId(turnIdOf2(turn));
  for (const msg of orderedMessages) {
    const tid = turnIdOf2(msg);
    addTurnId(tid);
    if (tid) {
      const msgTs = parseTimestampMs2(msg.at || msg.created_at);
      if (msgTs > (effectiveTimeMap.get(tid) || 0)) effectiveTimeMap.set(tid, msgTs);
    }
  }
  if (turnIds.length === 0) {
    let lastUserIdx = -1;
    for (let i = orderedMessages.length - 1; i >= 0; i -= 1) {
      if (normalizedStatus(orderedMessages[i]?.role) === "user") {
        lastUserIdx = i;
        break;
      }
    }
    if (lastUserIdx < 0) return { turnId: "", messages: [] };
    return { turnId: "", messages: orderedMessages.slice(lastUserIdx) };
  }
  let latestTurnId = "";
  if (turnIds.length === 1) {
    latestTurnId = turnIds[0];
  } else {
    const allHaveOrd = turnIds.every((tid) => turnOrdinalMap.has(tid));
    const allHaveTs = turnIds.every((tid) => (effectiveTimeMap.get(tid) || 0) > 0);
    if (allHaveOrd) {
      const ordWinners = uniqueMaxBy(turnIds, (tid) => turnOrdinalMap.get(tid));
      if (ordWinners.length === 1) {
        latestTurnId = ordWinners[0];
      } else if (ordWinners.every((tid) => (effectiveTimeMap.get(tid) || 0) > 0)) {
        const tsWinners = uniqueMaxBy(ordWinners, (tid) => effectiveTimeMap.get(tid));
        if (tsWinners.length === 1) latestTurnId = tsWinners[0];
      }
    } else if (allHaveTs) {
      const tsWinners = uniqueMaxBy(turnIds, (tid) => effectiveTimeMap.get(tid));
      if (tsWinners.length === 1) {
        const candidate = tsWinners[0];
        let maxKnownOrd = -Infinity;
        for (const tid of turnIds) {
          if (turnOrdinalMap.has(tid)) maxKnownOrd = Math.max(maxKnownOrd, turnOrdinalMap.get(tid));
        }
        if (!turnOrdinalMap.has(candidate) || turnOrdinalMap.get(candidate) >= maxKnownOrd) {
          latestTurnId = candidate;
        }
      }
    }
    if (!latestTurnId) return { turnId: "", messages: [] };
  }
  let lastIdxOfLatest = -1;
  for (let i = orderedMessages.length - 1; i >= 0; i -= 1) {
    if (turnIdOf2(orderedMessages[i]) === latestTurnId) {
      lastIdxOfLatest = i;
      break;
    }
  }
  const latestTs = effectiveTimeMap.get(latestTurnId) || 0;
  for (let i = 0; i < orderedMessages.length; i += 1) {
    const msg = orderedMessages[i];
    if (turnIdOf2(msg) || normalizedStatus(msg?.role) !== "user") continue;
    const msgTs = parseTimestampMs2(msg.at || msg.created_at);
    if (lastIdxOfLatest >= 0 && i > lastIdxOfLatest || latestTs > 0 && msgTs >= latestTs) {
      return { turnId: latestTurnId, messages: [] };
    }
  }
  const currentMessages = [];
  for (const msg of orderedMessages) {
    if (turnIdOf2(msg) !== latestTurnId) continue;
    if (Array.isArray(msg.toolCalls)) {
      const filteredCalls = msg.toolCalls.filter((call) => {
        const callTid = turnIdOf2(call);
        return !callTid || callTid === latestTurnId;
      });
      currentMessages.push({ ...msg, toolCalls: filteredCalls });
    } else {
      currentMessages.push(msg);
    }
  }
  return { turnId: latestTurnId, messages: currentMessages };
}
function attachRawCallIndex(messages) {
  const byId = /* @__PURE__ */ new Map();
  const ambiguousIds = /* @__PURE__ */ new Set();
  let synthSeq = 0;
  const indexedMessages = messages.map((msg) => {
    if (!Array.isArray(msg?.toolCalls) || msg.toolCalls.length === 0) return msg;
    const nextCalls = msg.toolCalls.map((call) => {
      if (!call || typeof call !== "object") return call;
      if (isEditToolName(call.name || (normalizedStatus(msg.role) === "tool" ? msg.tool : ""))) return call;
      const explicitId = nonEmptyString(call.id);
      const id = explicitId || `__vcall_${++synthSeq}`;
      const nextCall = explicitId ? call : { ...call, id };
      if (byId.has(id)) {
        ambiguousIds.add(id);
      } else {
        byId.set(id, { call: nextCall, msg });
      }
      return nextCall;
    });
    return { ...msg, toolCalls: nextCalls };
  });
  return { messages: indexedMessages, byId, ambiguousIds };
}
function resolveRawEntry(cmd, rawIndex) {
  if (!cmd?.id || rawIndex.ambiguousIds.has(cmd.id)) return null;
  return rawIndex.byId.get(cmd.id) || null;
}
function extractRawOutputText(rawEntry, fallbackPreview) {
  const call = rawEntry?.call;
  if (!call) return String(fallbackPreview ?? "");
  const hasOutput = call.output !== void 0 && call.output !== null && call.output !== "";
  if (typeof call.output === "string" && call.output) return call.output;
  const outObj = objectOf(call.output);
  if (outObj) {
    const parts = [];
    for (const key2 of ["stdout", "stderr", "output", "text", "content", "message", "error"]) {
      if (typeof outObj[key2] === "string" && outObj[key2]) parts.push(outObj[key2]);
    }
    if (parts.length > 0) return parts.join("\n");
  }
  if (!hasOutput && typeof call.error === "string" && call.error) return call.error;
  if (!hasOutput && (call.error === void 0 || call.error === null) && normalizedStatus(rawEntry.msg?.role) === "tool" && typeof rawEntry.msg?.text === "string" && rawEntry.msg.text) {
    return rawEntry.msg.text;
  }
  return String(fallbackPreview ?? "");
}
function isTimedOutCall(rawCall, outputText) {
  const outObj = objectOf(rawCall?.output);
  if (hasStatus(rawCall, TIMEOUT_STATUSES) || hasStatus(outObj, TIMEOUT_STATUSES)) return true;
  if (rawCall?.timedOut === true || rawCall?.timed_out === true || rawCall?.isTimeout === true || rawCall?.is_timeout === true || outObj?.timedOut === true || outObj?.timed_out === true || outObj?.isTimeout === true || outObj?.is_timeout === true) {
    return true;
  }
  for (const field of [rawCall?.error, rawCall?.errorCode, rawCall?.error_code, outObj?.error, outObj?.errorCode, outObj?.error_code]) {
    if (typeof field === "string" && ERROR_TIMEOUT_RE.test(field)) return true;
  }
  return typeof outputText === "string" && OUTPUT_TIMEOUT_RE.test(outputText);
}
function hasContradictoryFailure(rawCall) {
  if (!rawCall || typeof rawCall !== "object") return false;
  const outObj = objectOf(rawCall.output);
  if (hasStatus(rawCall, FAILED_STATUS_SET) || hasStatus(outObj, FAILED_STATUS_SET)) return true;
  const checkFlags = (obj) => Boolean(
    obj && (obj.isError === true || obj.is_error === true || obj.failed === true || obj.ok === false || obj.success === false || obj.aborted === true || obj.cancelled === true || obj.canceled === true || obj.killed === true || nonEmptyString(obj.signal) !== "" || obj.error !== void 0 && obj.error !== null && obj.error !== false && obj.error !== "" || nonEmptyString(obj.errorCode) !== "" || nonEmptyString(obj.error_code) !== "")
  );
  return checkFlags(rawCall) || checkFlags(outObj);
}
function isInflightCall(rawCall, verdict, outputText) {
  if (verdict === "running") return true;
  if (!rawCall || typeof rawCall !== "object") return false;
  const outObj = objectOf(rawCall.output);
  if (hasStatus(rawCall, INFLIGHT_STATUS_SET) || hasStatus(outObj, INFLIGHT_STATUS_SET)) return true;
  const checkRunning = (obj) => Boolean(
    obj && (obj.running === true || obj.inProgress === true || obj.in_progress === true || obj.pending === true || obj.queued === true || obj.streaming === true || obj.completed === false || obj.done === false || obj.finished === false)
  );
  if (checkRunning(rawCall) || checkRunning(outObj)) return true;
  const rawInput = objectOf(rawCall.input ?? rawCall.arguments);
  const isBg = Boolean(
    rawCall.run_in_background === true || rawCall.runInBackground === true || rawCall.background === true || rawInput?.run_in_background === true || rawInput?.runInBackground === true || rawInput?.background === true || outObj?.background === true
  );
  const text2 = String(outputText ?? "");
  if (BACKGROUND_START_RE2.test(text2)) return true;
  if (isBg && (!nonEmptyString(rawCall.endedAt || rawCall.ended_at) || BACKGROUND_HINT_RE2.test(text2) || !text2.trim())) {
    return true;
  }
  return false;
}
function isTruncatedEvidence(rawEntry) {
  if (!rawEntry?.call) return true;
  const { call, msg } = rawEntry;
  const outObj = objectOf(call.output);
  const inObj = objectOf(call.input ?? call.arguments);
  const usedToolFallbackText = (call.output === void 0 || call.output === null || call.output === "") && (call.error === void 0 || call.error === null) && normalizedStatus(msg?.role) === "tool";
  return Boolean(
    call._outputBounded || msg?._msgTruncated || usedToolFallbackText && msg?._textBounded || hasTruncatedFlag(call) || hasTruncatedFlag(outObj) || hasTruncatedFlag(inObj)
  );
}
function hasNoExecutedTests(category, outputPreview) {
  if (category !== "test" && category !== "verify") return false;
  const out = String(outputPreview ?? "");
  if (!out) return false;
  if (/^(?:ℹ|#)\s*tests\s+0\b/m.test(out) && !/^(?:ℹ|#)\s*tests\s+[1-9]\d*\b/m.test(out)) return true;
  if (/\bcollected\s+0\s+items?\b/i.test(out)) return true;
  if (/^\s*no\s+test\s+files?\s+found\b/im.test(out)) return true;
  if (/\btests:\s*0\s+total\b/i.test(out)) return true;
  if (/^\s*running\s+0\s+tests?\b/im.test(out) && !/^\s*running\s+[1-9]\d*\s+tests?\b/im.test(out)) return true;
  if (/^\?\s+\S+.*\[no test files\]/m.test(out) && !/^ok\s+\S+(?!.*\[no tests to run\])/m.test(out)) return true;
  if (/^\s*0\s+passing\b/m.test(out) && !/^\s*[1-9]\d*\s+(?:passing|failing)\b/m.test(out)) return true;
  return false;
}
function verificationForView(view) {
  if (!view || typeof view !== "object") return null;
  const ctx = {
    sessionId: nonEmptyString(
      view.sessionId || view.session_id || view.session?.sessionId || view.session?.session_id || view.session?.id || view.id
    ),
    agentId: MAIN_AGENT_ID,
    repoRoot: nonEmptyString(
      view.repoRoot || view.repo_root || view.cwd || view.workspace || view.session?.repoRoot || view.session?.cwd
    )
  };
  if (isForeignRecord(view, ctx) || isForeignRecord(view.session, ctx)) return null;
  const boundedRawTurns = sliceBoundedTurns(view.turns);
  if (boundedRawTurns === null) return null;
  const sanitizedTurns = [];
  const foreignTurnIds = /* @__PURE__ */ new Set();
  const preOrdMap = /* @__PURE__ */ new Map();
  const preTsMap = /* @__PURE__ */ new Map();
  for (const turn of boundedRawTurns) {
    if (!turn || typeof turn !== "object") continue;
    const tid = turnIdOf2(turn);
    if (isForeignRecord(turn, ctx)) {
      if (tid) foreignTurnIds.add(tid);
      continue;
    }
    sanitizedTurns.push(turn);
    if (tid) {
      const ord = finiteInt(turn.ordinal);
      if (ord !== null) preOrdMap.set(tid, ord);
      const ts = turnTimestamp(turn);
      if (ts > 0 && !preTsMap.has(tid)) preTsMap.set(tid, ts);
    }
  }
  if (view.turns?.length > MAX_TURNS && view.messages?.length > MAX_MESSAGES2) {
    const { first, last } = peekEdgeObjects(view.turns);
    for (const edge of [first, last]) {
      const id = turnIdOf2(edge);
      if (!id || isForeignRecord(edge, ctx)) continue;
      const ordinal = finiteInt(edge.ordinal);
      if (ordinal !== null) preOrdMap.set(id, ordinal);
      const ts = turnTimestamp(edge);
      if (ts > 0) preTsMap.set(id, ts);
    }
  }
  const boundedRawMessages = sliceBoundedMessages(view.messages, preOrdMap, preTsMap);
  if (!boundedRawMessages || boundedRawMessages.length === 0) return null;
  const sanitizedMessages = sanitizeMessages(boundedRawMessages, ctx, foreignTurnIds);
  if (sanitizedMessages.length === 0) return null;
  const ordered = collectOrderedMessages({ turns: sanitizedTurns, messages: sanitizedMessages }, []);
  const current = selectCurrentTurn(sanitizedTurns, ordered.messages, ordered.turnOrdinalMap, ordered.turnTimeMap);
  if (current.messages.length === 0) return null;
  const rawIndex = attachRawCallIndex(current.messages);
  const { commands, editSeqs } = extractHistoryRecords({
    messages: rawIndex.messages,
    turnOrdinalMap: ordered.turnOrdinalMap,
    turnTimeMap: ordered.turnTimeMap
  });
  if (commands.length === 0) return null;
  let lastVerification = null;
  let overlongVerification = false;
  let hasLaterOverlongCommand = false;
  let inspected = 0;
  for (let i = commands.length - 1; i >= 0 && inspected < MAX_COMMANDS_TO_INSPECT; i -= 1) {
    const cmd = commands[i];
    if (!cmd || typeof cmd.command !== "string") continue;
    if (current.turnId && cmd.turnId !== current.turnId) continue;
    inspected += 1;
    if (cmd.command.length > MAX_COMMAND_CHARS) {
      const probe = prepareCommand({ ...cmd, command: cmd.command.slice(0, 512) }, ctx.repoRoot);
      if (probe.isVerification) {
        lastVerification = probe;
        overlongVerification = true;
        break;
      }
      hasLaterOverlongCommand = true;
      continue;
    }
    const prepared = prepareCommand(cmd, ctx.repoRoot);
    if (prepared.isVerification) {
      lastVerification = prepared;
      break;
    }
  }
  if (!lastVerification) return null;
  const category = Object.hasOwn(LABELS, lastVerification.category) ? lastVerification.category : "test";
  const categoryLabels = LABELS[category];
  const latestEditSeq = editSeqs.length > 0 ? editSeqs[editSeqs.length - 1] : 0;
  if (latestEditSeq > lastVerification.seq) {
    return { label: categoryLabels.stale, tone: "unknown" };
  }
  const rawEntry = resolveRawEntry(lastVerification, rawIndex);
  const rawCall = rawEntry?.call || null;
  const fullOutput = extractRawOutputText(rawEntry, lastVerification.outputPreview);
  if (isTimedOutCall(rawCall, fullOutput)) {
    return { label: categoryLabels.timeout, tone: "error" };
  }
  if (hasContradictoryFailure(rawCall)) {
    return { label: categoryLabels.error, tone: "error" };
  }
  if (overlongVerification || isInflightCall(rawCall, lastVerification.verdict, fullOutput)) {
    return { label: categoryLabels.unknown, tone: "unknown" };
  }
  if (lastVerification.verdict === "failed") {
    return { label: categoryLabels.error, tone: "error" };
  }
  if (lastVerification.verdict === "passed") {
    if (!rawEntry || hasConflictingExit(rawCall) || hasLaterOverlongCommand || isTruncatedEvidence(rawEntry) || lastVerification.noTestsRan || hasNoExecutedTests(category, fullOutput)) {
      return { label: categoryLabels.unknown, tone: "unknown" };
    }
    return { label: categoryLabels.ok, tone: "ok" };
  }
  return { label: categoryLabels.unknown, tone: "unknown" };
}

// plugins/cockpit-src/src/entry/renderer.js
var CONFIRM_TIMEOUT_MS = 5e3;
var SETTINGS_RELOAD_TTL_MS = 3e4;
var HUD_SETTINGS_RELOAD_TTL_MS = 4e3;
var HUD_SNAPSHOT_INTERVAL_MS = 3e3;
var PROVIDER_CHECK_MS = 15e3;
async function activate(ctx) {
  let disposed = false;
  const cleanupHandles = [];
  const activeTimeouts = /* @__PURE__ */ new Set();
  const renderedRoots = /* @__PURE__ */ new Set();
  const surfaceListeners = /* @__PURE__ */ new Set();
  const styleRegistry2 = createStyleRegistry();
  let pollTimer = null;
  let tickTimer = null;
  let activityDebounceTimer = null;
  let needsForcedViews = false;
  const surfaceRegistry = createSurfaceRegistry();
  let lastFocusRefresh = 0;
  let hasSessionSnapshot = false;
  let guardSnapshotGreatestTime = 0;
  let guardStorageWrites = Promise.resolve();
  let relaySnapshotGreatestTime = 0;
  let relayStorageWrites = Promise.resolve();
  let openingNativeHudPromise = null;
  let closingNativeHudPromise = null;
  let userClosedHud = false;
  let lastRequestedHudOpen = false;
  let observedHudOpen = false;
  let finishHudRetry = null;
  let hudSnapshotsReady = false;
  let lastHudSnapshotReadMs = 0;
  let readingHudSnapshot = null;
  let lastGuardContent = "";
  let lastGuardDropped = 0;
  let lastGuardSyncError = "";
  let lastRelayContent = "";
  const activityTypes = /* @__PURE__ */ new Set([
    "turn.started",
    "turn.ended",
    "turns.failed",
    "tool.call.started",
    "tool.result",
    "interaction.pending",
    "interaction.ended",
    "task.list",
    "task.updated",
    "task.ended",
    "task.output",
    "subagent.started",
    "subagent.completed",
    "subagent.failed",
    "turn.updated",
    "turn.step.completed"
  ]);
  const visibleRoots = /* @__PURE__ */ new Set();
  const focusTarget = typeof window !== "undefined" && typeof window.addEventListener === "function" ? window : typeof globalThis.addEventListener === "function" ? globalThis : null;
  let mainHandle = null;
  let mainHostEl = null;
  let panelHandle = null;
  let floatingHandle = null;
  let latestSessions = [];
  let lastSettingsLoadMs = 0;
  let settingsLoadSeq = 0;
  let legacyGuardExpiry = null;
  let providerCheck = null;
  let guardProvider = { missing: false };
  let relayProvider = { missing: false };
  let resizeSeq = 0;
  let confirmedHudSize = null;
  let constrainedTarget = null;
  let resizingHud = null;
  let pendingHudSize = null;
  let hudResizeTimer = null;
  let hudHintTimer = null;
  let hudPrefsRestored = !ctx?.storage?.get;
  let hudPrefsResolved = false;
  let hudCollapsedTouched = false;
  let hudPinTouched = false;
  let pendingImmediateHudResize = false;
  let initialRefreshState = "idle";
  let wasVisible = false;
  let pageHidden = false;
  let lastIgnoredReadMs = 0;
  let readingIgnored = null;
  let expiryTimer = null;
  let nextScheduledExpiryMs = 0;
  let activeJumpCtrl = null;
  let activeJumpKey = "";
  let activeJumpSeq = 0;
  const jumpOwnerSeq = /* @__PURE__ */ new Map();
  let currentTheme = ctx?.ui?.theme?.() || null;
  let guardAlertsSeq = 0;
  let relaySnapshotSeq = 0;
  const hudControllers = /* @__PURE__ */ new WeakMap();
  const observedHeights = /* @__PURE__ */ new WeakMap();
  const verificationCache = /* @__PURE__ */ new WeakMap();
  let editOverlaps = /* @__PURE__ */ new Map();
  const awaySummary = createAwaySummary();
  let hasTrustedSnapshot = false;
  let awayActive = false;
  let pendingAwayReturn = false;
  let refreshSeq = 0;
  let activeRefreshSeq = 0;
  let activeRefreshForced = false;
  let awayReturnMinSeq = 0;
  let holdsSeq = 0;
  let holdsAppliedSeq = 0;
  let holdsRefreshInFlight = null;
  let holdsRefreshQueued = null;
  const confirmedHeightCache = /* @__PURE__ */ new Map();
  const guardBindings = /* @__PURE__ */ new Map();
  let guardGlobalGen = 0;
  const viewCache = /* @__PURE__ */ new Map();
  const tasksCache = /* @__PURE__ */ new Map();
  const activityById = /* @__PURE__ */ new Map();
  const firstSeenApprovals = /* @__PURE__ */ new Map();
  const runningSinceMap = /* @__PURE__ */ new Map();
  const taskObservations = /* @__PURE__ */ new Map();
  const seenAutoHudApprovals = /* @__PURE__ */ new Set();
  const state = {
    loading: true,
    refreshing: false,
    disconnected: false,
    error: "",
    partialErrorCount: 0,
    notice: "",
    noticeTone: "neutral",
    lastUpdatedMs: 0,
    filter: "all",
    hudFilter: "all",
    hudCollapsed: false,
    hudActualHeight: 0,
    hudPinned: true,
    hudPinBusy: false,
    hudHint: "",
    settings: { ...DEFAULT_SETTINGS },
    approvals: [],
    stalledOrError: [],
    guardAlerts: [],
    running: [],
    recentIdle: [],
    showRecentInActive: false,
    scannedCount: 0,
    busyActions: /* @__PURE__ */ new Set(),
    cardErrors: /* @__PURE__ */ new Map(),
    expandedSummaries: /* @__PURE__ */ new Set(),
    confirmKey: "",
    confirmTimer: null,
    nativeHudOpen: false,
    get nativeHudOpening() {
      return Boolean(openingNativeHudPromise) && !userClosedHud;
    },
    floatingHudOpen: false,
    floatingHudCollapsed: false,
    suspected: [],
    guardSyncError: "",
    relayRun: null,
    relaySnapshotUpdatedAt: 0,
    readback: /* @__PURE__ */ new Set(),
    awaySummary: null,
    sessionHolds: null,
    scheduleFailures: null
  };
  function trackCleanup(item) {
    if (!item) return;
    cleanupHandles.push(item);
  }
  function scheduleTimeout(fn, delayMs) {
    if (disposed) return null;
    const id = setTimeout(() => {
      activeTimeouts.delete(id);
      if (!disposed) fn();
    }, delayMs);
    activeTimeouts.add(id);
    return id;
  }
  function clearTrackedTimeout(id) {
    if (id === null || id === void 0) return;
    clearTimeout(id);
    activeTimeouts.delete(id);
  }
  function clearConfirm() {
    if (state.confirmTimer !== null) {
      clearTrackedTimeout(state.confirmTimer);
      state.confirmTimer = null;
    }
    state.confirmKey = "";
  }
  function armConfirm(key2) {
    clearConfirm();
    state.confirmKey = key2;
    state.confirmTimer = scheduleTimeout(() => {
      state.confirmTimer = null;
      if (state.confirmKey === key2) {
        state.confirmKey = "";
        notifyRender();
      }
    }, CONFIRM_TIMEOUT_MS);
    notifyRender();
  }
  function setNotice(text2, tone = "neutral") {
    if (isCurrentWindowHud()) return showHudHint(text2);
    state.notice = text2;
    state.noticeTone = tone;
    notifyRender();
  }
  function showHudHint(text2) {
    state.hudHint = text2;
    if (hudHintTimer !== null) {
      clearTrackedTimeout(hudHintTimer);
      hudHintTimer = null;
    }
    if (text2) {
      hudHintTimer = scheduleTimeout(() => {
        hudHintTimer = null;
        if (state.hudHint === text2) {
          state.hudHint = "";
          notifyRender();
        }
      }, 3200);
    }
    notifyRender();
  }
  function updateGuardSyncError(message) {
    if (message === lastGuardSyncError) return false;
    lastGuardSyncError = message;
    state.guardSyncError = message;
    return true;
  }
  function dismissHudHints() {
    state.guardSyncError = "";
    showHudHint("");
  }
  function supportsCompactHud() {
    return hasHostFeature(ctx, "hud.compact");
  }
  function hudDimension(...values) {
    const value = values.find((value2) => Number.isFinite(value2) && value2 > 0);
    return value ? Math.round(value) : 0;
  }
  function confirmHudSize(size, root) {
    confirmedHudSize = size;
    if (state.hudActualHeight === size.height) return;
    state.hudActualHeight = size.height;
    if (size.collapsed && root.isConnected) applyCollapsedLayoutClass(root);
  }
  function applyCollapsedLayoutClass(root) {
    if (!root) return;
    if (!state.hudCollapsed) {
      root.classList.remove("is-collapsed");
      root.classList.remove("is-collapsed-compact");
      root.classList.remove("is-collapsed-centered");
      root.classList.add("is-expanded");
      root.setAttribute("data-ekdp-hud-collapsed", "false");
      root.removeAttribute("data-ekdp-hud-collapsed-mode");
      return;
    }
    const mode = resolveCollapsedLayoutMode({
      supportsCompact: supportsCompactHud(),
      actualHeight: state.hudActualHeight
    });
    root.classList.remove("is-expanded");
    root.classList.add("is-collapsed");
    root.classList.toggle("is-collapsed-compact", mode === "compact");
    root.classList.toggle("is-collapsed-centered", mode === "centered");
    root.setAttribute("data-ekdp-hud-collapsed", "true");
    root.setAttribute("data-ekdp-hud-collapsed-mode", mode);
  }
  function persistHudCollapsed() {
    if (!ctx?.storage?.set) return;
    void ctx.storage.set(STORAGE_HUD_COLLAPSED, state.hudCollapsed).catch(() => {
    });
  }
  function setHudCollapsed(nextCollapsed, { persist = true, immediateResize = true } = {}) {
    const target = Boolean(nextCollapsed);
    hudCollapsedTouched = true;
    const changed = state.hudCollapsed !== target;
    state.hudCollapsed = target;
    if (changed) state.hudActualHeight = 0;
    if (persist) persistHudCollapsed();
    if (immediateResize) pendingImmediateHudResize = true;
    if (changed || immediateResize) {
      notifyRender();
    }
  }
  function computeTargetHudWidth() {
    if (!state.hudCollapsed) return HUD_EXPANDED_WIDTH;
    if (state.disconnected) return HUD_COLLAPSED_DISCONNECTED_WIDTH;
    const base = state.suspected.length ? HUD_COLLAPSED_SUSPECTED_WIDTH : HUD_COLLAPSED_WIDTH;
    const extraDigits = [state.approvals, state.stalledOrError, state.suspected, state.running].reduce((sum, items) => sum + Math.max(0, String(items.length).length - 1), 0);
    return Math.min(HUD_EXPANDED_WIDTH, base + extraDigits * 7);
  }
  function sameHudSize(size, target) {
    return size && size.width === target.width && size.collapsed === target.collapsed && Math.abs(size.height - target.height) < HUD_RESIZE_EPSILON_PX;
  }
  function buildExpandedHeightCacheKey(root, width, collapsed) {
    if (collapsed) return `collapsed:${width}:${supportsCompactHud() ? 1 : 0}`;
    const content = hudControllers.get(root)?.cachedSig || "";
    const dpr = typeof window !== "undefined" && Number.isFinite(window.devicePixelRatio) ? window.devicePixelRatio : 1;
    const fontScale = typeof document !== "undefined" && document?.documentElement?.style?.fontSize || "";
    const computedFont = typeof globalThis.getComputedStyle === "function" && typeof document !== "undefined" && document?.documentElement ? globalThis.getComputedStyle(document.documentElement)?.fontSize || "" : "";
    const fontsStatus = typeof document !== "undefined" && document?.fonts?.status || "";
    return JSON.stringify([width, content, dpr, fontScale, computedFont, fontsStatus]);
  }
  function rememberConfirmedHeight(key2, height) {
    if (!key2 || !(height > 0)) return;
    confirmedHeightCache.delete(key2);
    confirmedHeightCache.set(key2, height);
    if (confirmedHeightCache.size > 32) {
      confirmedHeightCache.delete(confirmedHeightCache.keys().next().value);
    }
  }
  async function applyHudResize(target, root, retry = false) {
    if (disposed || sameHudSize(resizingHud || confirmedHudSize, target)) return;
    const seq = ++resizeSeq;
    const { height, width, collapsed } = target;
    const widthChanged = confirmedHudSize?.width !== width || resizingHud !== null && resizingHud.width !== width;
    resizingHud = { ...target };
    let result;
    try {
      result = await ctx.ui.resizeHud(height, { width, collapsed });
    } catch {
      if (disposed || seq !== resizeSeq) return;
      resizingHud = null;
      confirmedHudSize = null;
      if (!retry && !pendingHudSize && root.isConnected) queueHudResize(target, root, true);
      return;
    }
    if (disposed || seq !== resizeSeq) return;
    const observed = resizingHud.viewport;
    const prevCollapsed = confirmedHudSize?.collapsed;
    resizingHud = null;
    const echoedHeight = hudDimension(result?.bounds?.height, result?.height);
    const liveInnerHeight = hudDimension(globalThis.window?.innerHeight);
    const viewportWidth = hudDimension(globalThis.window?.innerWidth);
    const widthSettled = !viewportWidth || viewportWidth === width;
    const canTrustLiveHeight = (!widthChanged && prevCollapsed === collapsed || !collapsed && liveInnerHeight >= HUD_COMPACT_EXPANDED_MIN_HEIGHT) && liveInnerHeight > 0 && echoedHeight > 0 && liveInnerHeight < echoedHeight;
    const resolvedHeight = observed?.height || (canTrustLiveHeight ? liveInnerHeight : echoedHeight || liveInnerHeight || height);
    const actual = {
      collapsed,
      width: hudDimension(observed?.width, result?.bounds?.width, result?.width, width),
      height: resolvedHeight
    };
    confirmHudSize(actual, root);
    constrainedTarget = retry && !sameHudSize(actual, target) ? target : null;
    const viewportClipped = !observed && liveInnerHeight && liveInnerHeight < height;
    if (sameHudSize(actual, target) && !collapsed && !viewportClipped && (widthSettled || observed)) {
      rememberConfirmedHeight(target.cacheKey, actual.height);
    }
    if (!root.isConnected || pendingHudSize) return;
    if (!sameHudSize(actual, target)) {
      if (!retry) queueHudResize(target, root, true);
    }
    if (!collapsed && widthChanged) frameResize.schedule(root);
  }
  function queueHudResize(target, root, retry = false) {
    pendingHudSize = target;
    hudResizeTimer = scheduleTimeout(() => {
      hudResizeTimer = null;
      pendingHudSize = null;
      if (root.isConnected) void applyHudResize(target, root, retry);
    }, HUD_RESIZE_DEBOUNCE_MS);
  }
  const frameResize = createFrameScheduler((root) => measureAndResize(root));
  function scheduleHudResizeFromDom(root, { immediate = false } = {}) {
    if (immediate) {
      frameResize.dispose();
      measureAndResize(root, true);
    } else frameResize.schedule(root);
  }
  function measureAndResize(root, immediate = false) {
    if (disposed || typeof ctx?.ui?.resizeHud !== "function") return;
    if (!hudPrefsRestored && !hudCollapsedTouched) return;
    const width = computeTargetHudWidth();
    const collapsed = state.hudCollapsed;
    const cacheKey = buildExpandedHeightCacheKey(root, width, collapsed);
    const cachedHeight = !collapsed ? confirmedHeightCache.get(cacheKey) : void 0;
    const widthAlreadyMatches = typeof window !== "undefined" && Number.isFinite(window.innerWidth) && window.innerWidth === width;
    let height;
    if (cachedHeight && immediate && !widthAlreadyMatches) {
      height = cachedHeight;
    } else {
      const measureWide = !collapsed && typeof window !== "undefined" && window.innerWidth < width;
      const previousWidth = root.style.width;
      try {
        if (measureWide) root.style.width = `${width}px`;
        height = measureHudTargetHeight(root, { collapsed, supportsCompact: supportsCompactHud(), observedHeights });
      } finally {
        if (measureWide) root.style.width = previousWidth;
      }
    }
    if (!Number.isFinite(height) || height <= 0) return;
    const target = { height, width, collapsed, cacheKey };
    if (sameHudSize(constrainedTarget, target) && constrainedTarget.cacheKey === cacheKey) return;
    constrainedTarget = null;
    if (!immediate && sameHudSize(pendingHudSize, target)) return;
    clearTrackedTimeout(hudResizeTimer);
    hudResizeTimer = null;
    pendingHudSize = null;
    if (sameHudSize(resizingHud || confirmedHudSize, target)) return;
    if (immediate || !confirmedHudSize) {
      void applyHudResize(target, root);
      return;
    }
    queueHudResize(target, root);
  }
  async function toggleHudPin() {
    if (disposed || state.hudPinBusy) return;
    hudPinTouched = true;
    const nextPinned = !state.hudPinned;
    if (typeof ctx?.ui?.setAlwaysOnTop !== "function") {
      showHudHint("当前核心暂不支持切换置顶，默认保持置顶");
      return;
    }
    state.hudPinBusy = true;
    notifyRender();
    try {
      const result = await ctx.ui.setAlwaysOnTop(nextPinned);
      if (disposed) return;
      state.hudPinned = typeof result === "boolean" ? result : typeof result?.alwaysOnTop === "boolean" ? result.alwaysOnTop : nextPinned;
    } catch (cause) {
      if (disposed) return;
      showHudHint(`切换置顶失败：${errorText(cause)}`);
    } finally {
      state.hudPinBusy = false;
      notifyRender();
    }
  }
  async function openCockpitFromHud() {
    if (disposed) return;
    if (!isCurrentWindowHud()) {
      openMainArea();
      return;
    }
    if (typeof ctx?.commands?.invoke === "function") {
      try {
        await ctx.commands.invoke(COMMAND_OPEN);
        return;
      } catch (cause) {
        ctx.log?.("warn", `从悬浮小窗展开任务总览失败：${errorText(cause)}`);
      }
    }
    showHudHint("请在主窗口打开「任务总览」");
  }
  function hasNativeHudApi() {
    return typeof ctx?.ui?.openHud === "function";
  }
  function isCurrentWindowHud() {
    if (ctx?.plugin?.surface === "hud") return true;
    for (const root of renderedRoots) {
      if (isNativeHudSurface(ctx, root)) return true;
    }
    return isNativeHudSurface(ctx, null);
  }
  function notifyRender() {
    if (disposed) return;
    for (const listener of surfaceListeners) {
      try {
        listener();
      } catch (cause) {
        ctx.log?.("warn", `刷新任务总览视图失败：${errorText(cause)}`);
      }
    }
  }
  function applyThemeAll(theme) {
    if (disposed) return;
    currentTheme = theme;
    for (const root of renderedRoots) {
      applyThemeToElement(root, theme, ctx);
    }
  }
  function updateLiveClocks() {
    if (disposed) return;
    if (state.approvals.length === 0 && state.stalledOrError.length === 0 && state.suspected.length === 0 && state.running.length === 0) return;
    const now = Date.now();
    for (const root of visibleRoots) {
      if (!root.isConnected || root.ownerDocument.visibilityState === "hidden") continue;
      const nodes = root.querySelectorAll("[data-ekdp-live-since]");
      for (const node of nodes) {
        const since = Number(node.getAttribute("data-ekdp-live-since"));
        const prefix = node.getAttribute("data-ekdp-live-prefix") || "";
        if (Number.isFinite(since) && since > 0) {
          node.textContent = `${prefix}${formatDuration(Math.max(0, now - since))}`;
        }
      }
    }
  }
  async function loadSettings(force = false) {
    const now = Date.now();
    const ttl = isCurrentWindowHud() ? HUD_SETTINGS_RELOAD_TTL_MS : SETTINGS_RELOAD_TTL_MS;
    if (!force && lastSettingsLoadMs > 0 && now - lastSettingsLoadMs < ttl) {
      return;
    }
    lastSettingsLoadMs = now;
    if (!ctx?.storage?.get) return;
    const seq = ++settingsLoadSeq;
    const previous = state.settings;
    try {
      const [stallMinutes, subagentStallMinutes, pollSeconds, hudAutoShow] = await Promise.all([
        ctx.storage.get("stallMinutes").catch(() => previous.stallMinutes),
        ctx.storage.get("subagentStallMinutes").catch(() => previous.subagentStallMinutes),
        ctx.storage.get("pollSeconds").catch(() => previous.pollSeconds),
        ctx.storage.get("hudAutoShow").catch(() => previous.hudAutoShow)
      ]);
      if (disposed || seq !== settingsLoadSeq) return;
      state.settings = normalizeSettings({ stallMinutes, subagentStallMinutes, pollSeconds, hudAutoShow });
      if (state.settings.pollSeconds !== previous.pollSeconds) resetPollTimer();
      if (Object.keys(previous).some((key2) => previous[key2] !== state.settings[key2])) {
        updateSessionClassification();
        maybeAutoShowHud();
        notifyRender();
      }
    } catch {
    }
  }
  function needsProviderCheck() {
    return !disposed && !pageHidden && !isCurrentWindowHud() && typeof ctx.commands?.list === "function" && (canRefreshSurfaces() || state.nativeHudOpen) && (state.guardAlerts.length || state.relayRun);
  }
  function scheduleProviderCheck() {
    if (providerCheck !== null || !needsProviderCheck()) return;
    providerCheck = scheduleTimeout(async () => {
      const guard = guardProvider, relay = relayProvider;
      try {
        if (!needsProviderCheck()) return;
        const commands = await ctx.commands.list();
        if (!needsProviderCheck() || !Array.isArray(commands)) return;
        const present = new Set(commands.map((command) => command?.pluginId));
        if (guard === guardProvider && state.guardAlerts.length) {
          const missing = !present.has("kimicode-plus.guard");
          if (guard.missing && missing) {
            guardAlertsSeq++;
            applyGuardAlerts([], Math.max(Date.now(), guardSnapshotGreatestTime));
            saveHudGuardAlerts([]);
          }
          guard.missing = missing;
        }
        if (relay === relayProvider && state.relayRun) {
          const missing = !present.has("kimicode-plus.relay");
          if (relay.missing && missing) {
            relaySnapshotSeq++;
            applyRelayRun(null, Math.max(Date.now(), relaySnapshotGreatestTime));
            saveHudRelaySnapshot(null, relaySnapshotGreatestTime);
          }
          relay.missing = missing;
        }
      } catch {
        guard.missing = relay.missing = false;
      } finally {
        providerCheck = null;
        scheduleProviderCheck();
      }
    }, PROVIDER_CHECK_MS);
  }
  function applyGuardAlerts(alerts, updatedAt) {
    if (!Number.isSafeInteger(updatedAt) || updatedAt && updatedAt < guardSnapshotGreatestTime) return false;
    guardSnapshotGreatestTime = Math.max(guardSnapshotGreatestTime, updatedAt || Date.now());
    clearTrackedTimeout(legacyGuardExpiry);
    guardProvider = { missing: false };
    guardGlobalGen = Math.max(guardGlobalGen + 1, guardSnapshotGreatestTime);
    state.guardAlerts = stampGuardAlerts(state.guardAlerts, alerts, guardGlobalGen);
    updateSessionClassification();
    notifyRender();
    return true;
  }
  function saveHudGuardAlerts(alerts) {
    if (!hudSnapshotsReady || !ctx.storage?.set || !guardSnapshotGreatestTime) return;
    const snapshot = budgetHudGuardSnapshot(alerts, guardSnapshotGreatestTime);
    guardStorageWrites = guardStorageWrites.then(async () => {
      if (disposed) return;
      try {
        await ctx.storage.set(STORAGE_HUD_GUARD_ALERTS, snapshot);
        updateGuardSyncError(snapshot.dropped ? `悬浮小窗省略了 ${snapshot.dropped} 条较早提醒` : "");
      } catch (cause) {
        updateGuardSyncError(`悬浮小窗提醒同步失败：${errorText(cause)}`);
      }
      notifyRender();
    });
  }
  function restoreGuardAlerts() {
    if (disposed || isCurrentWindowHud() || !canRefreshSurfaces() && !state.nativeHudOpen || typeof ctx?.commands?.invoke !== "function") return;
    const seq = ++guardAlertsSeq;
    void Promise.resolve().then(() => ctx.commands.invoke(COMMAND_GUARD_SNAPSHOT)).then((snapshot) => {
      if (disposed || seq !== guardAlertsSeq || snapshot?.source !== "kimicode-plus.guard" || snapshot.version !== 1 || !Array.isArray(snapshot.alerts)) return;
      const alerts = normalizeGuardAlerts(snapshot.alerts);
      if (applyGuardAlerts(alerts, Number(snapshot.updatedAt) || 0)) saveHudGuardAlerts(state.guardAlerts);
    }).catch(() => {
    });
  }
  function receiveGuardAlerts(input) {
    if (disposed || isCurrentWindowHud() || input?.source !== "kimicode-plus.guard" || input.version !== 1 || !Array.isArray(input.alerts)) return { received: [] };
    guardAlertsSeq += 1;
    const alerts = normalizeGuardAlerts(input.alerts);
    if (!applyGuardAlerts(alerts, Number(input.updatedAt) || 0)) return { received: [] };
    saveHudGuardAlerts(state.guardAlerts);
    if (!canRefreshSurfaces() || state.loading || state.disconnected || state.error && !state.scannedCount) {
      return { received: [] };
    }
    const visible = new Set([...state.stalledOrError, ...state.suspected].map((item) => item.guardReceipt).filter(Boolean));
    const accepted = /* @__PURE__ */ new Set();
    const rejected = /* @__PURE__ */ new Set();
    for (const alert of state.guardAlerts) {
      const receipt = guardReceipt(alert);
      if (visible.has(receipt)) {
        accepted.add(alert.id);
      } else {
        rejected.add(alert.id);
      }
    }
    return { received: [...accepted].filter((id) => !rejected.has(id)) };
  }
  function applyRelayRun(run, updatedAt) {
    if (updatedAt && updatedAt < relaySnapshotGreatestTime) return false;
    relaySnapshotGreatestTime = Math.max(relaySnapshotGreatestTime, updatedAt || 0);
    relayProvider = { missing: false };
    state.relayRun = run || null;
    state.relaySnapshotUpdatedAt = updatedAt || state.relaySnapshotUpdatedAt;
    updateSessionClassification();
    maybeAutoShowHud();
    notifyRender();
    return true;
  }
  function saveHudRelaySnapshot(run, updatedAt) {
    if (!hudSnapshotsReady || !ctx.storage?.set || !updatedAt) return;
    const payload = {
      source: "kimicode-plus.relay",
      version: 1,
      updatedAt,
      run: run || null
    };
    relayStorageWrites = relayStorageWrites.then(async () => {
      if (disposed) return;
      try {
        await ctx.storage.set(STORAGE_HUD_RELAY_SNAPSHOT, payload);
      } catch {
      }
    });
  }
  function restoreRelaySnapshot() {
    if (disposed || isCurrentWindowHud() || !canRefreshSurfaces() && !state.nativeHudOpen || typeof ctx?.commands?.invoke !== "function") return;
    const seq = ++relaySnapshotSeq;
    void Promise.resolve().then(() => ctx.commands.invoke(COMMAND_RELAY_SNAPSHOT)).then((raw) => {
      if (disposed || seq !== relaySnapshotSeq) return;
      const normalized = normalizeRelaySnapshot(raw);
      if (!normalized) return;
      if (applyRelayRun(normalized.run, normalized.updatedAt)) {
        saveHudRelaySnapshot(normalized.run, normalized.updatedAt);
      }
    }).catch(() => {
    });
  }
  function receiveRelaySnapshot(input) {
    if (disposed || isCurrentWindowHud()) return { received: false };
    const normalized = normalizeRelaySnapshot(input);
    if (!normalized) return { received: false };
    relaySnapshotSeq += 1;
    if (!applyRelayRun(normalized.run, normalized.updatedAt)) return { received: false };
    saveHudRelaySnapshot(normalized.run, normalized.updatedAt);
    return { received: true, active: Boolean(normalized.run) };
  }
  async function openRelayRunner({ closeMain = false } = {}) {
    if (disposed) return;
    if (typeof ctx?.commands?.invoke !== "function") {
      if (isCurrentWindowHud()) showHudHint("请在主窗口打开「任务接力」");
      else setNotice("任务接力插件暂不可用。", "warning");
      return;
    }
    try {
      if (closeMain && !isCurrentWindowHud()) closeMainArea();
      await ctx.commands.invoke(COMMAND_RELAY_OPEN, { tab: "runner" });
    } catch {
      if (isCurrentWindowHud()) showHudHint("任务接力插件暂不可用");
      else setNotice("任务接力插件暂不可用。", "warning");
    }
  }
  async function restoreHudPrefs() {
    const pinPromise = isCurrentWindowHud() && typeof ctx?.ui?.getAlwaysOnTop === "function" ? Promise.resolve().then(() => ctx.ui.getAlwaysOnTop()).then((pinInfo) => {
      if (disposed || hudPinTouched) return;
      if (typeof pinInfo === "boolean") state.hudPinned = pinInfo;
      else if (typeof pinInfo?.alwaysOnTop === "boolean") state.hudPinned = pinInfo.alwaysOnTop;
      notifyRender();
    }).catch(() => {
    }) : Promise.resolve();
    try {
      if (!ctx?.storage?.get) return;
      const reads = [
        ctx.storage.get(STORAGE_HUD_COLLAPSED).catch(() => void 0)
      ];
      if (!isCurrentWindowHud()) {
        reads.push(
          ctx.storage.get(STORAGE_FLOATING_OPEN).catch(() => void 0),
          ctx.storage.get(STORAGE_FLOATING_COLLAPSED).catch(() => void 0)
        );
      }
      const results = await Promise.all(reads);
      if (disposed) return;
      const hudCollapsedSaved = results[0];
      if (!hudCollapsedTouched && hudCollapsedSaved !== void 0) {
        state.hudCollapsed = Boolean(hudCollapsedSaved);
      }
      if (!isCurrentWindowHud()) {
        const openSaved = results[1];
        const floatingCollapsedSaved = results[2];
        state.floatingHudCollapsed = floatingCollapsedSaved !== void 0 ? Boolean(floatingCollapsedSaved) : Boolean(hudCollapsedSaved);
        if (openSaved === true && !userClosedHud) {
          if (hasNativeHudApi()) {
            void openNativeHud({ silentFallback: true, persist: false });
          } else {
            openFloatingHud(false);
          }
        }
      }
    } catch {
    } finally {
      hudPrefsRestored = true;
      hudPrefsResolved = true;
      maybeAutoShowHud();
      if (!disposed && isCurrentWindowHud()) {
        pendingImmediateHudResize = true;
        notifyRender();
      }
    }
    void pinPromise;
  }
  async function saveHudPreference(key2, value) {
    try {
      await ctx.storage.set(key2, value);
      if (!disposed && key2 === STORAGE_FLOATING_OPEN && value !== lastRequestedHudOpen) {
        void saveHudPreference(key2, lastRequestedHudOpen);
      }
    } catch {
    }
  }
  function persistFloatingPrefs() {
    if (!ctx?.storage?.set) return;
    lastRequestedHudOpen = !userClosedHud && (state.nativeHudOpen || state.floatingHudOpen);
    void saveHudPreference(STORAGE_FLOATING_OPEN, lastRequestedHudOpen);
    if (isCurrentWindowHud() || hasNativeHudApi() && !state.floatingHudOpen) return;
    void saveHudPreference(STORAGE_FLOATING_COLLAPSED, state.floatingHudCollapsed);
  }
  function maybeAutoShowHud() {
    if (disposed || pageHidden || userClosedHud || !hudPrefsResolved || !state.settings.hudAutoShow) return;
    const newIds = [];
    for (const item of state.approvals) {
      if (item.source !== "relay" && !item.confirmed) continue;
      if (!seenAutoHudApprovals.has(item.key)) {
        seenAutoHudApprovals.add(item.key);
        newIds.push(item.key);
      }
    }
    if (newIds.length === 0) return;
    if (isCurrentWindowHud()) {
      if (state.hudCollapsed) {
        setHudCollapsed(false, { persist: false, immediateResize: true });
      }
      return;
    }
    if (hasNativeHudApi()) {
      if (!state.nativeHudOpen) {
        void openNativeHud({ silentFallback: true });
      }
    } else if (!state.floatingHudOpen || state.floatingHudCollapsed) {
      state.floatingHudCollapsed = false;
      openFloatingHud(true);
    }
  }
  async function mergeHudSnapshots(opening) {
    const keys = [STORAGE_HUD_GUARD_ALERTS, STORAGE_HUD_RELAY_SNAPSHOT];
    if (!opening) keys.push(STORAGE_FLOATING_OPEN);
    const [guard, relay, openPref] = await Promise.allSettled(keys.map(async (key2) => ctx.storage?.get?.(key2)));
    if (disposed || opening && (userClosedHud || !state.nativeHudOpen && !openingNativeHudPromise)) return false;
    if (openPref?.value === true) observedHudOpen = true;
    if (openPref?.value === false && observedHudOpen && !userClosedHud) {
      observedHudOpen = false;
      void closeNativeHud();
      return false;
    }
    const snapshot = guard.value;
    const guardTime = Number(snapshot?.updatedAt) || 0;
    const legacy = !guardTime && !guardSnapshotGreatestTime && Number.isFinite(snapshot?.expiresAt) && snapshot.expiresAt > Date.now();
    const validGuard = Array.isArray(snapshot?.alerts) && (snapshot.source === void 0 || snapshot.source === "kimicode-plus.guard") && (snapshot.version === void 0 || snapshot.version === 1 || snapshot.version === 2) && (Number.isSafeInteger(guardTime) && guardTime > 0 || legacy);
    const normalized = normalizeRelaySnapshot(relay.value, 0);
    let changed = false;
    if (validGuard && guardTime >= guardSnapshotGreatestTime) {
      lastGuardDropped = Number.isSafeInteger(snapshot.dropped) && snapshot.dropped > 0 ? snapshot.dropped : 0;
      const content = JSON.stringify([snapshot.alerts, legacy ? snapshot.expiresAt : null]);
      if (guardTime > guardSnapshotGreatestTime || (!opening || legacy) && content !== lastGuardContent) {
        guardSnapshotGreatestTime = guardTime;
        guardProvider = { missing: false };
        guardGlobalGen = Math.max(guardGlobalGen + 1, guardTime || Date.now());
        state.guardAlerts = stampGuardAlerts(state.guardAlerts, normalizeGuardAlerts(snapshot.alerts), guardGlobalGen);
        clearTrackedTimeout(legacyGuardExpiry);
        if (legacy) {
          legacyGuardExpiry = scheduleTimeout(() => {
            state.guardAlerts = [];
            lastGuardContent = "";
            lastGuardDropped = 0;
            if (!opening) updateGuardSyncError("");
            updateSessionClassification();
            notifyRender();
          }, snapshot.expiresAt - Date.now());
        }
        lastGuardContent = content;
        changed = true;
      }
    }
    if (!opening) {
      const error = guard.status === "rejected" ? `提醒同步暂不可用：${errorText(guard.reason)}` : lastGuardDropped ? `省略了 ${lastGuardDropped} 条较早提醒` : "";
      if (updateGuardSyncError(error)) changed = true;
    }
    if (normalized && normalized.updatedAt >= relaySnapshotGreatestTime) {
      const content = JSON.stringify(normalized.run);
      if (normalized.updatedAt > relaySnapshotGreatestTime || !opening && content !== lastRelayContent) {
        relaySnapshotGreatestTime = normalized.updatedAt;
        state.relaySnapshotUpdatedAt = normalized.updatedAt;
        relayProvider = { missing: false };
        state.relayRun = normalized.run;
        lastRelayContent = content;
        changed = true;
      }
    }
    if (opening) {
      hudSnapshotsReady = true;
      if (guard.status === "fulfilled" && guardSnapshotGreatestTime > (validGuard ? guardTime : 0)) {
        saveHudGuardAlerts(state.guardAlerts);
      }
      if (relay.status === "fulfilled" && relaySnapshotGreatestTime > (normalized?.updatedAt || 0)) {
        saveHudRelaySnapshot(state.relayRun, relaySnapshotGreatestTime);
      }
      await Promise.all([guardStorageWrites, relayStorageWrites]);
    }
    return changed;
  }
  async function prepareHudSnapshots() {
    if (await mergeHudSnapshots(true) && !disposed) {
      updateSessionClassification();
      notifyRender();
    }
  }
  function readHudSnapshot() {
    if (disposed || !isCurrentWindowHud() || !ctx.storage?.get) return;
    if (!readingHudSnapshot) {
      lastHudSnapshotReadMs = Date.now();
      readingHudSnapshot = mergeHudSnapshots(false).finally(() => {
        readingHudSnapshot = null;
      });
    }
    return readingHudSnapshot;
  }
  async function tickVisibleHud() {
    if (!canRefreshSurfaces()) return;
    updateLiveClocks();
    if (!readingIgnored && Date.now() - lastIgnoredReadMs >= HUD_SNAPSHOT_INTERVAL_MS) {
      lastIgnoredReadMs = Date.now();
      readingIgnored = ignoredIssues.reload().then((changed) => {
        if (changed && canRefreshSurfaces()) {
          updateSessionClassification();
          notifyRender();
        }
      }).finally(() => {
        readingIgnored = null;
      });
    }
    if (!isCurrentWindowHud()) return;
    void loadSettings();
    if (readingHudSnapshot || Date.now() - lastHudSnapshotReadMs < HUD_SNAPSHOT_INTERVAL_MS) return;
    if (await readHudSnapshot() && canRefreshSurfaces()) {
      updateSessionClassification();
      maybeAutoShowHud();
      notifyRender();
    }
  }
  function scheduleExpiryTimer(targetMs) {
    if (disposed || !canRefreshSurfaces()) {
      clearTrackedTimeout(expiryTimer);
      expiryTimer = null;
      nextScheduledExpiryMs = 0;
      return;
    }
    if (!targetMs) {
      clearTrackedTimeout(expiryTimer);
      expiryTimer = null;
      nextScheduledExpiryMs = 0;
      return;
    }
    if (expiryTimer !== null && nextScheduledExpiryMs === targetMs) return;
    clearTrackedTimeout(expiryTimer);
    nextScheduledExpiryMs = targetMs;
    const delay = Math.max(50, Math.min(24 * 60 * 6e4, targetMs - Date.now()));
    expiryTimer = scheduleTimeout(() => {
      expiryTimer = null;
      nextScheduledExpiryMs = 0;
      if (disposed || !canRefreshSurfaces()) return;
      updateSessionClassification();
      notifyRender();
    }, delay);
  }
  const ignoredIssues = createIssueHiddenStore({
    isHud: isCurrentWindowHud,
    ctx,
    onNotice: (text2, tone) => setNotice(text2, tone),
    onReconcile() {
      if (disposed) return;
      updateSessionClassification();
      notifyRender();
    }
  });
  function liveIssue(item, nowMs) {
    const identity = taskInstanceKey(item, nowMs);
    return [...state.stalledOrError, ...state.suspected].find((row) => row.key === item.key && taskInstanceKey(row, nowMs) === identity);
  }
  async function dismissIssue(item) {
    if (!item || disposed) return;
    const nowMs = Date.now();
    const live = liveIssue(item, nowMs);
    if (!canDismissIssue(live, nowMs)) return;
    const result = await ignoredIssues.dismissItems([live], nowMs);
    if (disposed) return;
    if (result.count > 0) {
      updateSessionClassification();
      notifyRender();
    }
  }
  async function dismissAllIssues(itemsSnapshot) {
    if (!Array.isArray(itemsSnapshot) || !itemsSnapshot.length || disposed) return;
    const nowMs = Date.now();
    const liveByKey = new Map([...state.stalledOrError, ...state.suspected].map((x) => [x.key, x]));
    const valid = [];
    for (const snap of itemsSnapshot) {
      const live = liveByKey.get(snap?.key);
      if (live && canDismissIssue(live, nowMs) && taskInstanceKey(live, nowMs) === taskInstanceKey(snap, nowMs)) valid.push(live);
    }
    if (!valid.length) return;
    const result = await ignoredIssues.dismissItems(valid, nowMs);
    if (disposed) return;
    if (result.count > 0) {
      updateSessionClassification();
      notifyRender();
    }
  }
  async function snoozeIssue(item) {
    if (!item || disposed) return;
    const live = liveIssue(item, Date.now());
    if (!live) return;
    const result = await ignoredIssues.snoozeItem(live, Date.now());
    if (disposed) return;
    if (result.snoozed) {
      updateSessionClassification();
      notifyRender();
    }
  }
  function updateSessionClassification(liveIds = new Set(latestSessions.map((raw) => normalizeSessionItem(raw)?.id))) {
    const viewsById = /* @__PURE__ */ new Map();
    const viewFetchedAtById = /* @__PURE__ */ new Map();
    const staleApprovalViews = /* @__PURE__ */ new Set();
    const staleDisplayViews = /* @__PURE__ */ new Set();
    for (const [sid, entry] of viewCache.entries()) {
      if (entry?.view) {
        viewsById.set(sid, entry.view);
        if (!entry.approvalCurrent) staleApprovalViews.add(sid);
        if (!entry.displayCurrent) staleDisplayViews.add(sid);
        viewFetchedAtById.set(sid, entry.fetchStartedAt || entry.fetchedAt || 0);
      }
    }
    const tasksById = /* @__PURE__ */ new Map();
    for (const [sid, tasks] of tasksCache.entries()) {
      tasksById.set(sid, tasks);
    }
    const nowMs = Date.now();
    const classified = classifyCockpitSessions({
      rawSessions: latestSessions,
      viewsById,
      viewFetchedAtById,
      staleApprovalViews,
      staleDisplayViews,
      tasksById,
      activityById,
      firstSeenApprovals,
      runningSinceMap,
      stallMinutes: state.settings.stallMinutes,
      subagentStallMinutes: state.settings.subagentStallMinutes,
      taskObservations,
      hiddenStore: ignoredIssues,
      observeTerminal: ignoredIssues.isIgnored,
      nowMs
    });
    if (hasSessionSnapshot) state.guardAlerts = state.guardAlerts.filter((alert) => liveIds.has(alert.sessionId));
    scheduleProviderCheck();
    const assembled = assembleCockpitClassification({
      classified,
      guardAlerts: state.guardAlerts,
      liveIds: hasSessionSnapshot ? liveIds : new Set(state.guardAlerts.map((alert) => alert.sessionId)),
      guardBindings,
      hiddenStore: ignoredIssues,
      relayRun: state.relayRun,
      nowMs
    });
    const activeApprovalKeys = new Set(assembled.approvals.map((a) => a.key));
    for (const key2 of firstSeenApprovals.keys()) {
      if (!activeApprovalKeys.has(key2)) firstSeenApprovals.delete(key2);
    }
    for (const key2 of seenAutoHudApprovals.keys()) {
      if (!activeApprovalKeys.has(key2)) seenAutoHudApprovals.delete(key2);
    }
    for (const key2 of state.expandedSummaries) {
      if (!activeApprovalKeys.has(key2)) state.expandedSummaries.delete(key2);
    }
    for (const key2 of state.cardErrors.keys()) {
      if (!activeApprovalKeys.has(key2) && !liveIds.has(key2)) state.cardErrors.delete(key2);
    }
    const edits = [];
    if (!state.disconnected && !state.error && !isCurrentWindowHud()) {
      for (const [sessionId, view] of viewsById) {
        const cached = viewCache.get(sessionId);
        if (!liveIds.has(sessionId) || !cached?.displayCurrent || cached.error) continue;
        const cwd = view.session?.cwd;
        if (cwd && (!cached.listCwd || cached.listCwd === cwd)) edits.push({ sessionId, cwd, view });
      }
    }
    editOverlaps = parallelEdits(edits);
    state.approvals = assembled.approvals.map(decorateSessionBadges);
    state.stalledOrError = assembled.stalledOrError.map(decorateSessionBadges);
    state.suspected = assembled.suspected.map(decorateSessionBadges);
    if (state.confirmKey.startsWith("stop-task:") && !findStoppableTask(state.confirmKey)) clearConfirm();
    if (!state.suspected.length) {
      if (state.hudFilter === "suspected") state.hudFilter = "all";
      if (state.filter === "suspected") state.filter = "all";
    }
    state.running = assembled.running.map(decorateSessionBadges);
    state.recentIdle = assembled.recentIdle.map(decorateSessionBadges);
    state.hasBlockedSessions = assembled.hasBlockedSessions;
    state.scannedCount = classified.scannedCount;
    scheduleExpiryTimer(assembled.nextExpiryMs);
  }
  const keepaliveById = /* @__PURE__ */ new Map();
  const recoveryById = /* @__PURE__ */ new Map();
  function applyKeepAliveSnapshot(raw) {
    if (!raw || typeof raw !== "object" || !Array.isArray(raw.items)) return false;
    keepaliveById.clear();
    for (const item of raw.items) {
      const sid = firstNonEmptyString(item?.sessionId, item?.session_id);
      if (!sid || !item.active) continue;
      const rem = Number(item.remainingCount);
      const label = Number.isFinite(rem) && rem > 0 ? `保活中（剩 ${rem} 次）` : "缓存保活中";
      keepaliveById.set(sid, label);
    }
    return true;
  }
  function applyRecoverySnapshot(raw) {
    if (!raw || typeof raw !== "object") return false;
    if (!Array.isArray(raw.entries) && !Array.isArray(raw.rateLimitedSessions)) return false;
    recoveryById.clear();
    const entries = Array.isArray(raw.entries) ? raw.entries : [];
    for (const entry of entries) {
      if (!entry || entry.kind === "planner") continue;
      const rawId = firstNonEmptyString(entry.id);
      const sid = rawId.startsWith("session:") ? rawId.slice("session:".length) : rawId;
      if (!sid) continue;
      const st = String(entry.status || "").toUpperCase();
      if (st === "WAITING" || st === "RESUMING") {
        recoveryById.set(sid, st === "RESUMING" ? "429 自动续跑中" : "429 等待恢复");
      }
    }
    const rateLimited = Array.isArray(raw.rateLimitedSessions) ? raw.rateLimitedSessions : [];
    for (const item of rateLimited) {
      const sid = firstNonEmptyString(item?.sessionId, item?.session_id, item?.id);
      if (!sid || recoveryById.has(sid)) continue;
      recoveryById.set(sid, raw.enabled ? "429 等待恢复" : "429 待切号/恢复");
    }
    return true;
  }
  function verificationForSession(sessionId) {
    const entry = viewCache.get(sessionId);
    if (!entry?.view || typeof entry.view !== "object" || !entry.displayCurrent || entry.error) return null;
    if (verificationCache.has(entry.view)) return verificationCache.get(entry.view);
    const badge = verificationForView(entry.view) || null;
    verificationCache.set(entry.view, badge);
    return badge;
  }
  function decorateSessionBadges(item) {
    if (!item || !item.sessionId) return item;
    const keepaliveTag = keepaliveById.get(item.sessionId) || "";
    const recoveryTag = recoveryById.get(item.sessionId) || "";
    const verification = verificationForSession(item.sessionId);
    const overlap = item.source === "relay" ? 0 : editOverlaps.get(item.sessionId);
    if (!keepaliveTag && !recoveryTag && !verification && !overlap) return item;
    return { ...item, keepaliveTag, recoveryTag, verification, overlap };
  }
  function normalizeHoldsSnapshot(raw) {
    if (!raw || typeof raw !== "object" || typeof raw.revision !== "string" || !raw.revision.trim() || !Array.isArray(raw.items) || raw.items.length > 64) {
      return null;
    }
    const items = [];
    for (const item of raw.items) {
      if (!item || typeof item !== "object") return null;
      const id = firstNonEmptyString(item.id);
      const until = firstNonEmptyString(item.until);
      if (!id || !Number.isFinite(Date.parse(until)) || items.some((entry) => entry.id === id)) return null;
      if (Date.parse(until) <= Date.now()) continue;
      items.push({ id, until });
    }
    return { revision: raw.revision, items };
  }
  function sameHoldsSnapshot(a, b) {
    if (a === b) return true;
    if (!a || !b || a.revision !== b.revision || a.items.length !== b.items.length) return false;
    for (let i = 0; i < a.items.length; i += 1) {
      if (a.items[i].id !== b.items[i].id || a.items[i].until !== b.items[i].until) return false;
    }
    return true;
  }
  function applySessionHoldsSnapshot(snap) {
    if (!snap || sameHoldsSnapshot(state.sessionHolds, snap)) return false;
    state.sessionHolds = snap;
    notifyRender();
    return true;
  }
  function refreshSessionHolds({ afterCurrent = false } = {}) {
    if (disposed || typeof ctx?.core?.request !== "function") return Promise.resolve(false);
    if (!holdsRefreshInFlight) {
      const seq = ++holdsSeq;
      holdsRefreshInFlight = Promise.resolve().then(() => ctx.core.request("automation.holds", {})).then((raw) => {
        if (disposed || seq < holdsAppliedSeq) return false;
        const snap = normalizeHoldsSnapshot(raw);
        if (!snap) return false;
        holdsAppliedSeq = seq;
        applySessionHoldsSnapshot(snap);
        return true;
      }).catch(() => false).finally(() => {
        holdsRefreshInFlight = null;
        if (!holdsRefreshQueued) return;
        const next = holdsRefreshQueued;
        holdsRefreshQueued = null;
        if (disposed) {
          next.resolve(false);
          return;
        }
        refreshSessionHolds().then(next.resolve, () => next.resolve(false));
      });
      return holdsRefreshInFlight;
    }
    if (!afterCurrent) return holdsRefreshInFlight;
    if (!holdsRefreshQueued) {
      holdsRefreshQueued = {};
      holdsRefreshQueued.promise = new Promise((resolve) => {
        holdsRefreshQueued.resolve = resolve;
      });
    }
    return holdsRefreshQueued.promise;
  }
  function isHoldConflictError(cause) {
    const status = Number(cause?.status ?? cause?.statusCode ?? cause?.httpStatus ?? 0);
    if (status === 409) return true;
    const code = String(cause?.code || "").toUpperCase();
    if (code === "409" || code.includes("CONFLICT") || code.includes("REVISION_MISMATCH") || code.includes("STALE_REVISION")) {
      return true;
    }
    return /\b409\b/.test(errorText(cause));
  }
  async function setSessionHold(id, held) {
    const sessionId = firstNonEmptyString(id);
    if (!sessionId || disposed || typeof ctx?.core?.request !== "function") return false;
    const actionKey = `hold:${sessionId}`;
    if (state.busyActions.has(actionKey)) return false;
    const nextHeld = Boolean(held);
    state.busyActions.add(actionKey);
    state.cardErrors.delete(sessionId);
    notifyRender();
    try {
      if (!state.sessionHolds) {
        await refreshSessionHolds();
        if (disposed) return false;
      }
      if (!state.sessionHolds) {
        const msg = `${nextHeld ? "暂停自动化" : "恢复自动化"}失败：当前核心暂不支持`;
        state.cardErrors.set(sessionId, msg);
        setNotice(msg, "warning");
        return false;
      }
      const expectedRevision = state.sessionHolds.revision;
      const writeSeq = ++holdsSeq;
      const raw = await ctx.core.request("automation.hold.set", {
        id: sessionId,
        held: nextHeld,
        expectedRevision
      });
      if (disposed) return false;
      const snap = normalizeHoldsSnapshot(raw);
      if (snap && writeSeq >= holdsAppliedSeq) {
        holdsAppliedSeq = writeSeq;
        applySessionHoldsSnapshot(snap);
      }
      state.readback.add(actionKey);
      notifyRender();
      const readbackOk = await refreshSessionHolds({ afterCurrent: true });
      if (disposed) return false;
      if (!readbackOk && !snap) {
        const msg = `${nextHeld ? "暂停自动化" : "恢复自动化"}的结果暂时无法确认，请刷新查看`;
        state.cardErrors.set(sessionId, msg);
        setNotice(msg, "warning");
        return false;
      }
      const actualHeld = Boolean(state.sessionHolds?.items?.some((item) => item.id === sessionId));
      if (!readbackOk) {
        setNotice("暂时无法确认是否生效，请刷新查看。", "warning");
      } else if (actualHeld === nextHeld) {
        setNotice(nextHeld ? "本会话的自动化已暂停，1 小时后自动恢复。" : "本会话的自动化已恢复。", "success");
      } else {
        setNotice("接管状态已更新，请以最新状态为准。", "neutral");
      }
      return true;
    } catch (cause) {
      if (disposed) return false;
      if (isHoldConflictError(cause)) {
        const refreshed = await refreshSessionHolds({ afterCurrent: true });
        if (disposed) return false;
        const msg2 = cause?.code === "SESSION_AUTOMATION_IN_FLIGHT" || cause?.code === "HOLD_LIMIT_REACHED" ? errorText(cause) : refreshed ? "接管状态已变更，已刷新最新状态，请确认后重试。" : "接管状态未能核实，请刷新后重试。";
        state.cardErrors.set(sessionId, msg2);
        setNotice(msg2, "warning");
        return false;
      }
      const msg = `${nextHeld ? "暂停自动化" : "恢复自动化"}失败：${errorText(cause)}`;
      state.cardErrors.set(sessionId, msg);
      setNotice(msg, "danger");
      return false;
    } finally {
      state.readback.delete(actionKey);
      state.busyActions.delete(actionKey);
      if (!disposed) notifyRender();
    }
  }
  function syncAwaySummary() {
    const next = awaySummary.read() || null;
    if (next === state.awaySummary) return false;
    state.awaySummary = next;
    notifyRender();
    return true;
  }
  function recordAwayLeave() {
    if (disposed || isCurrentWindowHud() || awayActive || !hasTrustedSnapshot) return;
    if (!pendingAwayReturn && (state.loading || state.disconnected || state.refreshing || state.error || state.partialErrorCount)) return;
    awayActive = true;
    if (pendingAwayReturn) {
      pendingAwayReturn = false;
      return;
    }
    awaySummary.leave(state);
    syncAwaySummary();
  }
  function handleAwayReturn() {
    if (disposed || isCurrentWindowHud() || !awayActive || !canRefreshSurfaces()) return false;
    awayActive = false;
    pendingAwayReturn = true;
    awayReturnMinSeq = refreshSeq + 1;
    void refreshAll({ forceViews: true, afterCurrent: true });
    return true;
  }
  function handleSnapshotReady() {
    if (disposed || isCurrentWindowHud()) return;
    hasTrustedSnapshot = true;
    if (awayActive) return;
    if (pendingAwayReturn) {
      if (activeRefreshSeq < awayReturnMinSeq || activeRefreshSeq === awayReturnMinSeq && !activeRefreshForced) return;
      pendingAwayReturn = false;
      awaySummary.returnTo(state);
      syncAwaySummary();
      return;
    }
    awaySummary.update(state);
    syncAwaySummary();
  }
  function dismissAwaySummary() {
    if (disposed) return;
    awaySummary.dismiss();
    syncAwaySummary();
  }
  function refreshKeepAliveListOnly() {
    if (disposed || typeof ctx?.core?.request !== "function") return;
    void Promise.resolve().then(() => ctx.core.request("keepalive.list", {})).then((raw) => {
      if (disposed || !applyKeepAliveSnapshot(raw)) return;
      updateSessionClassification();
      notifyRender();
    }).catch(() => {
    });
  }
  let readingSummary = false;
  async function refreshScheduleSummary() {
    if (readingSummary || disposed || isCurrentWindowHud()) return;
    readingSummary = true;
    let next = null;
    try {
      const raw = await ctx.core.request("schedule.summary", {});
      if ([raw?.failed, raw?.skipped].every((n) => Number.isSafeInteger(n) && n >= 0)) {
        next = { failed: raw.failed, skipped: raw.skipped };
      }
    } catch {
    } finally {
      readingSummary = false;
    }
    if (disposed || state.scheduleFailures?.failed === next?.failed && state.scheduleFailures?.skipped === next?.skipped) return;
    state.scheduleFailures = next;
    notifyRender();
  }
  function refreshAuxiliaryStatus() {
    if (disposed || typeof ctx?.core?.request !== "function") return;
    refreshKeepAliveListOnly();
    void refreshScheduleSummary();
    void refreshSessionHolds();
    void Promise.resolve().then(() => ctx.core.request("recovery.get", {})).then((raw) => {
      if (disposed || !applyRecoverySnapshot(raw)) return;
      updateSessionClassification();
      notifyRender();
    }).catch(() => {
    });
  }
  function pruneCachedViewApprovals(sessionId, interactionId = null) {
    if (!sessionId) return;
    const cached = viewCache.get(sessionId);
    if (cached?.view && viewHasActiveApprovals(cached.view)) {
      viewCache.set(sessionId, {
        ...cached,
        view: stripApprovalsFromView(cached.view, interactionId)
      });
    }
    const targetId = idToken(interactionId);
    const beforeLen = state.approvals.length;
    if (beforeLen > 0) {
      state.approvals = state.approvals.filter((item) => {
        if (item.sessionId !== sessionId) return true;
        if (!targetId) return item.source === "relay";
        return item.interactionId !== targetId;
      });
      if (state.approvals.length !== beforeLen) {
        notifyRender();
      }
    }
  }
  function ensureActivityHint(sessionId, now = Date.now()) {
    let hint = activityById.get(sessionId);
    if (!hint) {
      hint = {
        lastActivityMs: now,
        turnStartedMs: 0,
        activeTool: "",
        lastError: "",
        pending: /* @__PURE__ */ new Map(),
        endedIds: /* @__PURE__ */ new Map(),
        allEndedAtMs: 0,
        allEndedReceivedMs: 0,
        taskEvents: createTaskEventQueue((record) => {
          if (record.detached === false || taskEndedAtOf(record)) return;
          observeTaskRestart(
            { ...record, sessionId, active: true, rawStatus: record.status },
            ignoredIssues,
            Date.now()
          );
        }),
        optimisticApprovals: /* @__PURE__ */ new Map(),
        get tasks() {
          return this.taskEvents.visible();
        }
      };
      activityById.set(sessionId, hint);
    }
    return hint;
  }
  function handleActivityEvent(event) {
    if (disposed || !event || typeof event !== "object") return;
    const payload = event.payload && typeof event.payload === "object" ? event.payload : {};
    if (event.origin?.kind === "keepalive_probe" || payload.origin?.kind === "keepalive_probe") return;
    const sessionId = firstNonEmptyString(event.session_id, event.sessionId);
    const type = firstNonEmptyString(event.type);
    if (!activityTypes.has(type)) return;
    const now = Date.now();
    const publishedMs = activityTime(event);
    if (sessionId) {
      const hint = ensureActivityHint(sessionId, now);
      const agentId = firstNonEmptyString(event.agent_id, event.agentId);
      const childEvent = Boolean(agentId && agentId !== "main");
      const turnBoundary = type === "turn.started" || type === "turn.ended" || type === "turns.failed";
      const latest = latestSessions.find((raw) => normalizeSessionItem(raw)?.id === sessionId);
      if (turnBoundary && !childEvent && !applyTurnBoundary(hint, event, now, {
        turnId: turnIdOf(latest),
        updatedAtMs: normalizeSessionItem(latest)?.updatedAtMs
      })) return;
      hint.lastActivityMs = now;
      if (turnBoundary && !childEvent) {
        if (type !== "turn.started") {
          hint.pending.clear();
          hint.allEndedAtMs = Math.max(hint.allEndedAtMs || 0, publishedMs);
          hint.allEndedReceivedMs = Math.max(hint.allEndedReceivedMs || 0, now);
          hint.viewRevision = (hint.viewRevision || 0) + 1;
        }
        viewCache.delete(sessionId);
        runningSinceMap.delete(sessionId);
        updateSessionClassification();
        notifyRender();
      } else if (type === "tool.call.started" && !childEvent) {
        if (payload.toolName) hint.activeTool = String(payload.toolName);
      } else if (type === "tool.result" && !childEvent && !taskIdentity(payload)) {
        hint.activeTool = "";
      } else if (type === "interaction.pending" && payload.interactionId) {
        const iid = String(payload.interactionId);
        const endedEntry = hint.endedIds.get(iid);
        const alreadyEndedById = Boolean(endedEntry && (!publishedMs || publishedMs <= endedEntry.endedAtMs));
        const alreadyEndedByAll = Boolean(hint.allEndedAtMs > 0 && publishedMs > 0 && publishedMs <= hint.allEndedAtMs);
        if (!alreadyEndedById && !alreadyEndedByAll) {
          hint.pending.set(iid, {
            kind: payload.kind || "approval",
            toolName: payload.toolName || "",
            sinceMs: publishedMs || now,
            publishedMs,
            receivedMs: now
          });
        }
      } else if (type === "interaction.ended") {
        const endMs = publishedMs;
        if (payload.interactionId) {
          const iid = String(payload.interactionId);
          rememberEndedInteraction(hint, iid, endMs, now);
          pruneCachedViewApprovals(sessionId, iid);
        } else {
          hint.pending.clear();
          hint.allEndedAtMs = Math.max(hint.allEndedAtMs || 0, endMs);
          hint.allEndedReceivedMs = Math.max(hint.allEndedReceivedMs || 0, now);
          pruneCachedViewApprovals(sessionId, null);
        }
      } else if (type === "task.list" && Array.isArray(payload.tasks)) {
        hint.taskEvents.put(payload.tasks, { replace: true, agent: agentId });
        if (tasksCache.has(sessionId)) tasksCache.set(sessionId, hint.taskEvents.reconcileMembership(tasksCache.get(sessionId), 0));
      } else if ((type === "task.updated" || type === "task.ended") && taskIdentity(payload)) {
        const task = { ...payload };
        if (type === "task.ended" && !task.status) task.status = "ended";
        if (!turnIdOf(task) && turnIdOf(event)) task.turnId = turnIdOf(event);
        hint.taskEvents.put([task], { agent: agentId });
      } else {
        const tasks = new Map((tasksCache.get(sessionId) || []).map((task) => [taskSlot(task), task]));
        for (const [id, task] of hint.tasks) tasks.set(id, task);
        const explicit = taskIdentity(payload) || event.task_id || event.taskId;
        const candidates = [...tasks.values()].filter((task) => !explicit || !agentId || (task.agentId || task.agent_id || "main") === agentId);
        const patch = taskActivityObservation(event, candidates);
        if (patch) {
          const owner = candidates.find((task) => taskIdentity(task) === patch.taskId && (explicit || (task.childAgentId || task.child_agent_id) === (payload.subagentId || payload.child_agent_id || payload.childAgentId || agentId)));
          if (owner) hint.taskEvents.put([patch], { agent: owner.agentId || owner.agent_id || "main" });
        }
      }
      if (type.startsWith("task.") && state.confirmKey.startsWith("stop-task:")) {
        updateSessionClassification();
        notifyRender();
      }
    }
    if (!pageHidden && (canRefreshSurfaces() || type === "interaction.pending" && state.settings.hudAutoShow)) {
      scheduleRefresh(type === "interaction.pending" || type === "interaction.ended");
    }
  }
  function canRefreshSurfaces() {
    return !disposed && !pageHidden && [...visibleRoots].some(
      (root) => root.isConnected && root.ownerDocument.visibilityState !== "hidden" && !root.closest?.("[hidden]")
    );
  }
  function scheduleRefresh(forceViews = false) {
    needsForcedViews ||= forceViews;
    if (activityDebounceTimer !== null) return;
    activityDebounceTimer = scheduleTimeout(() => {
      activityDebounceTimer = null;
      const force = needsForcedViews;
      needsForcedViews = false;
      const pending = force && state.settings.hudAutoShow && [...activityById.values()].some((hint) => hint.pending.size);
      if (canRefreshSurfaces() || pending) void refreshAll({ forceViews: force, afterCurrent: true });
    }, 300);
  }
  function resetPollTimer() {
    clearInterval(pollTimer);
    pollTimer = null;
    if (!canRefreshSurfaces()) {
      clearInterval(tickTimer);
      tickTimer = null;
      return;
    }
    pollTimer = setInterval(() => {
      if (canRefreshSurfaces()) {
        void refreshAll();
        if (state.relayRun && !isCurrentWindowHud()) restoreRelaySnapshot();
      }
    }, state.settings.pollSeconds * 1e3);
    tickTimer ??= setInterval(tickVisibleHud, 1e3);
  }
  function watchSurface(root) {
    const doc = root.ownerDocument;
    const onVisibility = () => {
      resetPollTimer();
      scheduleProviderCheck();
      const nowVisible = canRefreshSurfaces();
      const returnedFromHidden = nowVisible && !wasVisible;
      const leftVisible = !nowVisible && wasVisible;
      wasVisible = nowVisible;
      if (nowVisible) {
        updateSessionClassification();
        notifyRender();
        void ignoredIssues.reload(Date.now()).then((changed) => {
          if (changed && !disposed) {
            updateSessionClassification();
            notifyRender();
          }
        });
        if (initialRefreshState === "idle") {
          initialRefreshState = "in_flight";
          void refreshAll({ forceViews: true }).finally(() => {
            if (initialRefreshState === "in_flight") initialRefreshState = "done";
          });
        } else if (returnedFromHidden) {
          if (!handleAwayReturn()) {
            scheduleRefresh(true);
          }
        }
        restoreGuardAlerts();
        restoreRelaySnapshot();
      } else {
        if (leftVisible) recordAwayLeave();
        clearTrackedTimeout(activityDebounceTimer);
        activityDebounceTimer = null;
        clearTrackedTimeout(expiryTimer);
        expiryTimer = null;
        nextScheduledExpiryMs = 0;
      }
    };
    const observer = typeof IntersectionObserver === "function" ? new IntersectionObserver((entries) => {
      const entry = entries?.[entries.length - 1];
      if (!entry || disposed) return;
      if (entry.isIntersecting) visibleRoots.add(root);
      else visibleRoots.delete(root);
      onVisibility();
    }) : null;
    if (observer) observer.observe(root);
    else {
      visibleRoots.add(root);
      onVisibility();
    }
    const onPageHide = () => {
      pageHidden = true;
      refreshSnapshot.cancelPublication();
      clearTrackedTimeout(providerCheck);
      providerCheck = null;
      onVisibility();
    };
    const onPageShow = () => {
      pageHidden = false;
      onVisibility();
    };
    globalThis.addEventListener?.("pagehide", onPageHide);
    globalThis.addEventListener?.("pageshow", onPageShow);
    doc.addEventListener?.("visibilitychange", onVisibility);
    const onDocThemeChange = (event) => {
      if (disposed) return;
      const detail = event?.detail;
      applyThemeAll(detail !== void 0 && detail !== null ? detail : ctx.ui?.theme?.());
    };
    const attachDocTheme = Boolean(doc && (typeof document === "undefined" || doc !== document) && typeof doc.addEventListener === "function");
    if (attachDocTheme) doc.addEventListener("ekd:theme-change", onDocThemeChange);
    const docWindow = doc?.defaultView;
    const attachDocWindowFocus = Boolean(
      docWindow && docWindow !== focusTarget && typeof docWindow.addEventListener === "function"
    );
    const onDocWindowBlur = () => recordAwayLeave();
    const onDocWindowFocus = () => {
      handleAwayReturn();
    };
    if (attachDocWindowFocus) {
      docWindow.addEventListener("blur", onDocWindowBlur);
      docWindow.addEventListener("focus", onDocWindowFocus);
    }
    return () => {
      observer?.disconnect();
      globalThis.removeEventListener?.("pagehide", onPageHide);
      globalThis.removeEventListener?.("pageshow", onPageShow);
      doc.removeEventListener?.("visibilitychange", onVisibility);
      if (attachDocTheme) doc.removeEventListener?.("ekd:theme-change", onDocThemeChange);
      if (attachDocWindowFocus) {
        docWindow.removeEventListener?.("blur", onDocWindowBlur);
        docWindow.removeEventListener?.("focus", onDocWindowFocus);
      }
      visibleRoots.delete(root);
      if (wasVisible && !canRefreshSurfaces()) {
        wasVisible = false;
        recordAwayLeave();
      }
      resetPollTimer();
    };
  }
  async function jumpToSession(sessionId, { closeMain = false } = {}) {
    if (!sessionId || disposed) return;
    const actionKey = `open:${sessionId}`;
    if (activeJumpKey === actionKey) return;
    if (activeJumpKey) {
      const prevKey = activeJumpKey;
      try {
        activeJumpCtrl?.abort();
      } catch {
      }
      activeJumpCtrl = null;
      if (prevKey && prevKey !== actionKey) {
        state.busyActions.delete(prevKey);
        state.readback.delete(prevKey);
      }
    }
    const jumpSeq = ++activeJumpSeq;
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    activeJumpCtrl = controller;
    activeJumpKey = actionKey;
    jumpOwnerSeq.set(actionKey, jumpSeq);
    state.busyActions.add(actionKey);
    state.cardErrors.delete(sessionId);
    notifyRender();
    try {
      if (closeMain) closeMainArea();
      if (typeof ctx?.sessions?.open === "function") {
        try {
          if (controller) await ctx.sessions.open(sessionId, { signal: controller.signal });
          else await ctx.sessions.open(sessionId);
        } catch (cause) {
          const code = String(cause?.code || "").toUpperCase();
          if (code === "PLUGIN_ABORTED" || cause?.name === "AbortError" || controller?.signal?.aborted) {
            return;
          }
          if (code !== "PLUGIN_SESSION_UNAVAILABLE") throw cause;
          setNotice("当前环境无法自动跳转，请在主窗口手动选择该会话。", "neutral");
        }
      } else {
        await ctx.core.request("sessions.open", { id: sessionId });
      }
    } catch (cause) {
      const code = String(cause?.code || "").toUpperCase();
      if (code === "PLUGIN_ABORTED" || cause?.name === "AbortError" || controller?.signal?.aborted || jumpSeq !== activeJumpSeq) {
        return;
      }
      const msg = `打开对话失败：${errorText(cause)}`;
      state.cardErrors.set(sessionId, msg);
      setNotice(msg, "danger");
    } finally {
      if (activeJumpSeq === jumpSeq) {
        activeJumpCtrl = null;
        activeJumpKey = "";
      }
      if (jumpOwnerSeq.get(actionKey) === jumpSeq) {
        jumpOwnerSeq.delete(actionKey);
        state.readback.delete(actionKey);
        state.busyActions.delete(actionKey);
      }
      if (!disposed) notifyRender();
    }
  }
  async function submitApproval(approval, decision) {
    if (!approval?.sessionId || !approval?.interactionId || disposed) return;
    const hintBefore = activityById.get(approval.sessionId);
    const endedEntry = hintBefore?.endedIds?.get(approval.interactionId);
    const liveApproval = state.approvals.find(
      (item) => idToken(item.sessionId) === idToken(approval.sessionId) && idToken(item.interactionId) === idToken(approval.interactionId) && idToken(item.agentId || "main") === idToken(approval.agentId || "main")
    );
    const cached = viewCache.get(approval.sessionId);
    const session = normalizeSessionItem(latestSessions.find((raw) => normalizeSessionItem(raw)?.id === approval.sessionId));
    const revision = hintBefore?.viewRevision || 0;
    const stillRendered = Boolean(session && cached?.viewRevision === revision && approval.viewRevision === revision && liveApproval?.viewRevision === revision && approval.listIdentity === cached.listIdentity && cached.listIdentity === approvalListIdentity(session) && approvalTurnMatches(session, cached.view, hintBefore) && liveApproval?.canDirectApprove && liveApproval.kind === "approval" && approval.kind === liveApproval.kind && cached?.approvalCurrent && liveApproval.evidence === cached.view && approval.evidence === liveApproval.evidence && hintBefore?.pending?.get(approval.interactionId)?.kind !== "question" && !state.disconnected && !state.error);
    const cachedFetchStart = viewCache.get(approval.sessionId)?.fetchStartedAt || 0;
    const endedAllSinceApproval = Boolean(
      hintBefore?.allEndedReceivedMs > 0 && (!cachedFetchStart || hintBefore.allEndedReceivedMs >= cachedFetchStart)
    );
    if (!stillRendered || endedEntry || endedAllSinceApproval) {
      if (endedEntry || endedAllSinceApproval) pruneCachedViewApprovals(approval.sessionId, approval.interactionId);
      setNotice(liveApproval && liveApproval.kind === "question" ? "该交互已改为提问，请打开对话回复。" : "该审批已结束，无需重复提交。", "neutral");
      notifyRender();
      return;
    }
    const actionKey = `approve:${approval.key}`;
    if (state.busyActions.has(actionKey)) return;
    state.busyActions.add(actionKey);
    state.cardErrors.delete(approval.key);
    notifyRender();
    try {
      await ctx.core.request("sessions.approve", {
        id: approval.sessionId,
        interactionId: approval.interactionId,
        value: { decision }
      });
      if (disposed || (activityById.get(approval.sessionId)?.viewRevision || 0) !== revision) return;
      const hint = ensureActivityHint(approval.sessionId);
      rememberEndedInteraction(hint, approval.interactionId, 0, Date.now());
      hint.optimisticApprovals.set(approval.interactionId, Date.now());
      if (hint.optimisticApprovals.size > 128) hint.optimisticApprovals.delete(hint.optimisticApprovals.keys().next().value);
      hint.viewRevision = (hint.viewRevision || 0) + 1;
      pruneCachedViewApprovals(approval.sessionId, approval.interactionId);
      setNotice(decision === "approved" ? `已批准「${approval.toolName}」` : `已拒绝「${approval.toolName}」`, "success");
      await refreshAll({ forceViews: true, afterCurrent: true });
    } catch (cause) {
      if (disposed || (activityById.get(approval.sessionId)?.viewRevision || 0) !== revision) return;
      const errCode = String(cause?.code || "").toUpperCase();
      const errStatus = Number(cause?.status || 0);
      const errDetail = errorText(cause);
      if (errStatus === 409 || errCode === "APPROVAL_EXPIRED" || /APPROVAL_EXPIRED|ended|already|not found|已结束|已失效|不存在/i.test(`${errCode} ${errDetail}`)) {
        const endedNow = Date.now();
        const hint = ensureActivityHint(approval.sessionId);
        hint.pending.delete(approval.interactionId);
        rememberEndedInteraction(hint, approval.interactionId, 0, endedNow);
        pruneCachedViewApprovals(approval.sessionId, approval.interactionId);
      }
      const msg = `${decision === "approved" ? "批准" : "拒绝"}失败：${errDetail}`;
      state.cardErrors.set(approval.key, msg);
      setNotice(msg, "danger");
    } finally {
      state.readback.delete(actionKey);
      state.busyActions.delete(actionKey);
      notifyRender();
    }
  }
  function finishReadback() {
    const unavailable = state.error || state.partialErrorCount;
    setNotice(unavailable ? "已发送指令，暂未读到最新状态，可刷新重试。" : "已回读最新状态。", unavailable ? "warning" : "success");
  }
  async function abortSession(sessionId, sessionTitle) {
    if (!sessionId || disposed) return;
    const actionKey = `abort:${sessionId}`;
    if (state.busyActions.has(actionKey)) return;
    clearConfirm();
    state.busyActions.add(actionKey);
    state.cardErrors.delete(sessionId);
    notifyRender();
    try {
      await ctx.core.request("sessions.abort", { id: sessionId });
      if (disposed) return;
      state.readback.add(actionKey);
      setNotice(`已发送中止指令，正在回读「${sessionTitle || sessionId}」的状态`, "neutral");
      await refreshAll({ forceViews: true, afterCurrent: true });
      if (!disposed) finishReadback();
    } catch (cause) {
      if (disposed) return;
      const msg = `中止回合失败：${errorText(cause)}`;
      state.cardErrors.set(sessionId, msg);
      setNotice(msg, "danger");
    } finally {
      state.readback.delete(actionKey);
      state.busyActions.delete(actionKey);
      notifyRender();
    }
  }
  function findStoppableTask(actionKey) {
    for (const item of state.stalledOrError) {
      const live = stoppableTasks(item).find((task) => stopTaskKey(item.sessionId, task) === actionKey);
      if (live) return live;
    }
    return null;
  }
  async function stopBackgroundTask(sessionId, candidate) {
    if (!sessionId || !candidate?.taskId || disposed) return;
    const actionKey = stopTaskKey(sessionId, candidate);
    if (state.confirmKey !== actionKey || state.busyActions.has(actionKey)) return;
    updateSessionClassification();
    const task = findStoppableTask(actionKey);
    clearConfirm();
    if (!task) {
      notifyRender();
      return;
    }
    state.busyActions.add(actionKey);
    state.cardErrors.delete(sessionId);
    notifyRender();
    try {
      await ctx.core.request("tasks.stop", {
        id: sessionId,
        taskId: task.taskId,
        agentId: task.agentId || "main"
      });
      if (disposed) return;
      state.readback.add(actionKey);
      setNotice(`已发送停止指令，正在回读「${truncateText(task.description, 40)}」的状态`, "neutral");
      await refreshAll({ forceViews: true, afterCurrent: true });
      if (!disposed) finishReadback();
    } catch (cause) {
      if (disposed) return;
      const msg = `停止后台任务失败：${errorText(cause)}`;
      state.cardErrors.set(sessionId, msg);
      setNotice(msg, "danger");
    } finally {
      state.readback.delete(actionKey);
      state.busyActions.delete(actionKey);
      notifyRender();
    }
  }
  function rememberHudDismissal() {
    userClosedHud = true;
    hudSnapshotsReady = false;
    finishHudRetry?.();
    persistFloatingPrefs();
  }
  function closeFloatingHud(persist = true) {
    if (floatingHandle) {
      try {
        floatingHandle.dispose();
      } catch {
      }
      floatingHandle = null;
    }
    state.floatingHudOpen = false;
    if (persist) rememberHudDismissal();
    notifyRender();
  }
  function openFloatingHud(persist = true) {
    if (disposed || userClosedHud || isCurrentWindowHud()) return;
    if (!ctx?.ui?.mount) {
      setNotice("当前宿主不支持应用内悬浮层，无法展示悬浮小窗。", "warning");
      return;
    }
    if (floatingHandle) {
      state.floatingHudOpen = true;
      if (persist) persistFloatingPrefs();
      notifyRender();
      return;
    }
    try {
      floatingHandle = ctx.ui.mount("floating", (element) => renderFloatingHud(element));
      state.floatingHudOpen = true;
      if (persist) persistFloatingPrefs();
      notifyRender();
    } catch (cause) {
      setNotice(`打开悬浮小窗失败：${errorText(cause)}`, "danger");
    }
  }
  function openNativeHud(options) {
    if (openingNativeHudPromise) return openingNativeHudPromise;
    if (state.nativeHudOpen) return Promise.resolve(true);
    openingNativeHudPromise = performNativeHudOpen(options).finally(() => {
      openingNativeHudPromise = null;
      if (!state.nativeHudOpen) hudSnapshotsReady = false;
      notifyRender();
    });
    notifyRender();
    return openingNativeHudPromise;
  }
  async function performNativeHudOpen({ silentFallback = false, persist = true } = {}) {
    if (disposed || userClosedHud) return false;
    if (!hasNativeHudApi()) {
      openFloatingHud(persist);
      if (!silentFallback) {
        setNotice("当前版本暂不支持独立悬浮窗口，已切换为应用内右下角悬浮小窗。", "neutral");
      }
      return false;
    }
    await prepareHudSnapshots();
    if (disposed || userClosedHud) return false;
    try {
      try {
        await ctx.ui.openHud();
      } catch (cause) {
        if (disposed || userClosedHud || !silentFallback || persist) throw cause;
        await new Promise((resolve) => {
          const timer = scheduleTimeout(resolve, 400);
          finishHudRetry = () => {
            clearTrackedTimeout(timer);
            resolve();
          };
        });
        finishHudRetry = null;
        if (disposed || userClosedHud) return false;
        await ctx.ui.openHud();
      }
    } catch (cause) {
      if (disposed || userClosedHud) return false;
      state.nativeHudOpen = false;
      openFloatingHud(persist);
      if (!silentFallback) {
        setNotice(`独立悬浮小窗暂不可用（${errorText(cause)}），已回退为应用内悬浮小窗。`, "warning");
      }
      return false;
    }
    if (disposed || userClosedHud) {
      if (closingNativeHudPromise) await closingNativeHudPromise;
      await closeNativeHud({ ignoreDisposed: true, persist: false });
      return false;
    }
    state.nativeHudOpen = true;
    scheduleProviderCheck();
    restoreGuardAlerts();
    restoreRelaySnapshot();
    if (persist) persistFloatingPrefs();
    closeFloatingHud(false);
    if (!silentFallback) setNotice("已开启悬浮小窗。", "success");
    return true;
  }
  function closeNativeHud({ ignoreDisposed = false, persist = true } = {}) {
    if (disposed && !ignoreDisposed) return Promise.resolve(false);
    if (closingNativeHudPromise) return closingNativeHudPromise;
    if (persist) rememberHudDismissal();
    closingNativeHudPromise = performNativeHudClose().finally(() => {
      closingNativeHudPromise = null;
    });
    return closingNativeHudPromise;
  }
  async function performNativeHudClose() {
    const self = isCurrentWindowHud();
    const attempts = [
      self && ctx.window?.close && (() => ctx.window.close()),
      ctx.ui?.closeHud && (() => ctx.ui.closeHud()),
      !self && ctx.window?.closeHud && (() => ctx.window.closeHud()),
      self && panelHandle?.close && (() => panelHandle.close()),
      self && globalThis.window?.close && (() => window.close())
    ];
    let failure;
    for (const attempt of attempts) {
      if (!attempt) continue;
      try {
        await attempt();
        state.nativeHudOpen = false;
        hudSnapshotsReady = false;
        notifyRender();
        return true;
      } catch (cause) {
        failure = cause;
      }
    }
    if (!disposed) setNotice("关闭悬浮小窗失败：" + (failure ? errorText(failure) : "当前核心不支持关闭悬浮小窗"), "danger");
    return false;
  }
  async function toggleHud() {
    if (disposed) return { open: false, mode: "none" };
    if (isCurrentWindowHud() || state.nativeHudOpen || state.nativeHudOpening) {
      const closed = await closeNativeHud();
      if (closed && !isCurrentWindowHud()) setNotice("已关闭悬浮小窗。", "neutral");
      return { open: !closed && state.nativeHudOpen, mode: "native" };
    }
    if (state.floatingHudOpen) {
      closeFloatingHud(true);
      setNotice("已关闭悬浮小窗。", "neutral");
      return { open: false, mode: "floating" };
    }
    if (openingNativeHudPromise) await openingNativeHudPromise;
    if (closingNativeHudPromise) await closingNativeHudPromise;
    userClosedHud = false;
    if (hasNativeHudApi()) {
      const ok = await openNativeHud();
      return { open: state.nativeHudOpen || state.floatingHudOpen, mode: ok ? "native" : "floating" };
    }
    openFloatingHud(true);
    return { open: state.floatingHudOpen, mode: "floating" };
  }
  function closeMainArea() {
    const handle = mainHandle;
    mainHandle = null;
    mainHostEl = null;
    if (handle) {
      try {
        handle.dispose();
      } catch {
      }
    }
  }
  function openMainArea() {
    if (disposed || isCurrentWindowHud()) return;
    if (ctx?.mainArea) {
      if (mainHandle && !mainHostEl?.isConnected) {
        mainHandle = null;
        mainHostEl = null;
      }
      if (!mainHandle) {
        mainHandle = ctx.mainArea.mount({
          mode: "page",
          render: (element) => {
            mainHostEl = element;
            const cleanup = renderCockpitSurface(element, { compact: false, isMainArea: true });
            return () => {
              if (mainHostEl === element) {
                mainHostEl = null;
                mainHandle = null;
              }
              cleanup();
            };
          }
        });
      } else {
        notifyRender();
      }
      void refreshAll({ forceViews: true });
      return;
    }
    if (panelHandle) {
      panelHandle.open();
      void refreshAll({ forceViews: true });
    }
  }
  const refreshPaused = () => disposed || pageHidden || renderedRoots.size > 0 && [...renderedRoots].every((root) => root.ownerDocument.visibilityState === "hidden");
  const refreshSnapshot = createSessionRefresh({
    ctx,
    state,
    isPaused: refreshPaused,
    loadSettings,
    readHudSnapshot,
    setSessions(sessions) {
      latestSessions = sessions;
      hasSessionSnapshot = true;
    },
    refreshAuxiliaryStatus,
    viewCache,
    tasksCache,
    activityById,
    runningSinceMap,
    updateSessionClassification,
    maybeAutoShowHud,
    notifyRender,
    setNotice,
    onSnapshotReady: handleSnapshotReady
  });
  const refreshAll = createRefreshQueue((options) => {
    activeRefreshSeq = ++refreshSeq;
    activeRefreshForced = Boolean(options?.forceViews);
    return refreshSnapshot(options);
  }, refreshPaused);
  const cards = createCockpitCards({ ctx, state, clearConfirm, armConfirm, notifyRender, submitApproval, jumpToSession, stopBackgroundTask, setNotice, abortSession, showHudHint, openRelayRunner, dismissIssue, snoozeIssue, setSessionHold });
  const { renderNativeHudBody, renderFloatingHud } = createCockpitHud({
    ctx,
    state,
    isDisposed: () => disposed,
    getTheme: () => currentTheme,
    styleRegistry: styleRegistry2,
    renderedRoots,
    visibleRoots,
    surfaceListeners,
    surfaceRegistry,
    watchSurface,
    hudControllers,
    observedHeights,
    scheduleHudResizeFromDom,
    applyCollapsedLayoutClass,
    consumeImmediateResize() {
      const pending = pendingImmediateHudResize;
      pendingImmediateHudResize = false;
      return pending;
    },
    persistFloatingPrefs,
    dismissHudHints,
    dismissAllIssues,
    notifyRender,
    refreshAll,
    setHudCollapsed,
    toggleHudPin,
    openCockpitFromHud,
    closeNativeHud,
    openMainArea,
    closeFloatingHud,
    hasNativeHudApi,
    updateLiveClocks,
    ...cards
  });
  const renderCockpitSurface = createCockpitPanel({
    ctx,
    state,
    isDisposed: () => disposed,
    getTheme: () => currentTheme,
    styleRegistry: styleRegistry2,
    renderedRoots,
    surfaceListeners,
    surfaceRegistry,
    watchSurface,
    hudControllers,
    renderNativeHudBody,
    hasNativeHudApi,
    toggleHud,
    dismissHudHints,
    dismissAllIssues,
    openMainArea,
    refreshAll,
    closeMainArea,
    notifyRender,
    jumpToSession,
    setSessionHold,
    dismissAwaySummary,
    ...cards
  });
  ctx?.onDispose?.(dispose);
  if (disposed) return { status: "disposed", dispose };
  trackCleanup(ctx.ui?.onThemeChange?.(applyThemeAll));
  const onThemeChangeEvent = (event) => {
    if (disposed) return;
    const detail = event?.detail;
    const next = detail !== void 0 && detail !== null ? detail : ctx.ui?.theme?.();
    applyThemeAll(next);
  };
  if (typeof globalThis.addEventListener === "function") {
    globalThis.addEventListener("ekd:theme-change", onThemeChangeEvent);
    trackCleanup(() => globalThis.removeEventListener?.("ekd:theme-change", onThemeChangeEvent));
  }
  if (typeof window !== "undefined" && window !== globalThis && typeof window.addEventListener === "function") {
    window.addEventListener("ekd:theme-change", onThemeChangeEvent);
    trackCleanup(() => window.removeEventListener?.("ekd:theme-change", onThemeChangeEvent));
  }
  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("ekd:theme-change", onThemeChangeEvent);
    trackCleanup(() => document.removeEventListener?.("ekd:theme-change", onThemeChangeEvent));
  }
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    const onResize = () => {
      if (disposed) return;
      if (isCurrentWindowHud()) {
        constrainedTarget = null;
        const viewport = { width: hudDimension(window.innerWidth), height: hudDimension(window.innerHeight) };
        if (resizingHud) {
          resizingHud.viewport = viewport;
          return;
        }
        if (!confirmedHudSize || !viewport.width || !viewport.height) return;
        const actual = { ...viewport, collapsed: state.hudCollapsed };
        if (sameHudSize(confirmedHudSize, actual)) return;
        for (const root of renderedRoots) {
          if (root.dataset?.ekdpHud !== "true") continue;
          confirmHudSize(actual, root);
          scheduleHudResizeFromDom(root);
        }
      } else if (ctx?.plugin?.surface === "popout") {
        notifyRender();
      }
    };
    window.addEventListener("resize", onResize);
    trackCleanup(() => {
      window.removeEventListener("resize", onResize);
    });
  }
  if (focusTarget) {
    const onBlur = () => recordAwayLeave();
    const onFocus = () => {
      if (disposed) return;
      const returnedFromAway = handleAwayReturn();
      const now = Date.now();
      if (now - lastFocusRefresh < 1e3) return;
      lastFocusRefresh = now;
      void loadSettings(true);
      void ignoredIssues.reload(now).then((changed) => {
        if (changed && !disposed) {
          updateSessionClassification();
          notifyRender();
        }
      });
      if (!returnedFromAway && canRefreshSurfaces()) scheduleRefresh();
    };
    focusTarget.addEventListener("blur", onBlur);
    focusTarget.addEventListener("focus", onFocus);
    trackCleanup(() => {
      focusTarget.removeEventListener("blur", onBlur);
      focusTarget.removeEventListener("focus", onFocus);
    });
  }
  trackCleanup(safeSubscribe(ctx, "activity", handleActivityEvent));
  trackCleanup(safeSubscribe(ctx, "recovery", (event) => {
    if (disposed || !event || typeof event !== "object") return;
    if ("entries" in event || "rateLimitedSessions" in event) {
      applyRecoverySnapshot(event);
      updateSessionClassification();
      notifyRender();
    } else if (event.type === "recovery.resumed" || event.type === "recovery.rate_limited") {
      if (canRefreshSurfaces()) scheduleRefresh();
    }
  }));
  trackCleanup(safeSubscribe(ctx, "automation", (event) => {
    if (disposed || !event || typeof event !== "object") return;
    if (event.type === "keepalive.changed" || event.type === "keepalive.reset") {
      void refreshKeepAliveListOnly();
    } else if (event.type === "holds.changed") {
      void refreshSessionHolds({ afterCurrent: true });
    }
  }));
  trackCleanup(watchPluginSettings(PLUGIN_ID, () => {
    if (!disposed) void loadSettings(true);
  }));
  const onActiveSession = () => {
    if (canRefreshSurfaces()) scheduleRefresh();
  };
  globalThis.addEventListener?.("ekd:active-session", onActiveSession);
  trackCleanup(() => globalThis.removeEventListener?.("ekd:active-session", onActiveSession));
  if (ctx?.sidebarNav?.add && ctx?.plugin?.surface !== "hud" && ctx?.plugin?.surface !== "popout") {
    trackCleanup(
      ctx.sidebarNav.add({
        id: "cockpit-nav",
        title: "任务总览",
        icon: ACTIVITY_ICON_PATH,
        open: () => openMainArea()
      })
    );
  }
  if (ctx?.rightPanel?.mount) {
    panelHandle = ctx.rightPanel.mount({
      title: "任务总览",
      render: (element) => renderCockpitSurface(element, { compact: true, isMainArea: false })
    });
    trackCleanup(panelHandle);
    if (ctx?.plugin?.surface === "popout" || ctx?.plugin?.surface === "hud") {
      panelHandle.open?.();
    } else if (ctx?.entry?.add) {
      trackCleanup(
        ctx.entry.add({
          id: "cockpit-panel",
          title: "任务总览",
          icon: ACTIVITY_ICON_PATH,
          open: () => {
            panelHandle?.open?.();
            scheduleRefresh();
          }
        })
      );
    }
  } else if (ctx?.plugin?.surface === "hud" && ctx?.mainArea?.mount) {
    mainHandle = ctx.mainArea.mount({
      mode: "page",
      render: (element) => renderCockpitSurface(element, { compact: true, isMainArea: true })
    });
    trackCleanup(mainHandle);
  } else if (ctx?.plugin?.surface === "hud" && ctx?.ui?.mount) {
    trackCleanup(ctx.ui.mount("floating", (element) => renderCockpitSurface(element, { compact: true, isMainArea: false })));
  }
  if (ctx?.commands?.register && !isCurrentWindowHud()) {
    const register = async (name, title, run) => {
      try {
        await ctx.commands.register(name, { title, run });
        const unregister = () => {
          void ctx.commands?.unregister?.(name)?.catch?.(() => {
          });
        };
        if (disposed) unregister();
        else trackCleanup(unregister);
      } catch (cause) {
        if (!disposed) ctx.log?.("warn", `注册命令 ${name} 失败：${errorText(cause)}`);
      }
    };
    await Promise.all([
      register(COMMAND_OPEN, "打开任务总览", () => {
        openMainArea();
        return { opened: true };
      }),
      register(COMMAND_TOGGLE_HUD, "切换悬浮小窗", toggleHud),
      register(COMMAND_RECEIVE_GUARD_ALERTS, "接收防卡死提醒摘要", receiveGuardAlerts),
      register(COMMAND_RECEIVE_RELAY_SNAPSHOT, "接收任务接力状态摘要", receiveRelaySnapshot)
    ]);
    if (disposed) return { status: "disposed", dispose };
  }
  if (typeof globalThis.addEventListener === "function" && !isCurrentWindowHud()) {
    let pageUnloading = false;
    const onUnload = () => {
      pageUnloading = true;
    };
    const onResume = () => {
      pageUnloading = false;
    };
    const onHudState = (event) => {
      if (disposed) return;
      const detail = event?.detail;
      if (!detail || typeof detail !== "object") return;
      if (detail.pluginId && detail.pluginId !== PLUGIN_ID) return;
      const nextOpen = Boolean(detail.open);
      const isTeardown = detail.reason === "teardown" || detail.reason === "system";
      if (!nextOpen && detail.reason === "failed") return;
      if (nextOpen && userClosedHud) {
        if (!openingNativeHudPromise) void closeNativeHud({ persist: false });
        return;
      }
      if (!nextOpen && !isTeardown && !pageUnloading && !userClosedHud) rememberHudDismissal();
      if (state.nativeHudOpen !== nextOpen) {
        state.nativeHudOpen = nextOpen;
        scheduleProviderCheck();
        if (!nextOpen) hudSnapshotsReady = false;
        else if (!openingNativeHudPromise) {
          void prepareHudSnapshots().then(() => {
            if (disposed || !state.nativeHudOpen) return;
            restoreGuardAlerts();
            restoreRelaySnapshot();
          });
        }
        if (nextOpen && hudPrefsResolved && !pageUnloading) persistFloatingPrefs();
        notifyRender();
      }
    };
    globalThis.addEventListener("pageshow", onResume);
    globalThis.addEventListener("beforeunload", onUnload);
    globalThis.addEventListener("pagehide", onUnload);
    globalThis.addEventListener("ekd:hud-state", onHudState);
    trackCleanup(() => {
      globalThis.removeEventListener?.("pageshow", onResume);
      globalThis.removeEventListener?.("beforeunload", onUnload);
      globalThis.removeEventListener?.("pagehide", onUnload);
      globalThis.removeEventListener?.("ekd:hud-state", onHudState);
    });
  }
  await Promise.all([
    loadSettings(true),
    ignoredIssues.reload(),
    restoreHudPrefs()
  ]);
  if (!disposed) {
    updateSessionClassification();
    maybeAutoShowHud();
    notifyRender();
    resetPollTimer();
    if (canRefreshSurfaces() && initialRefreshState === "idle") {
      initialRefreshState = "in_flight";
      void refreshAll({ forceViews: true }).finally(() => {
        if (initialRefreshState === "in_flight") initialRefreshState = "done";
      });
    }
  }
  function dispose() {
    if (disposed) return;
    const shouldCloseNativeHud = Boolean(state.nativeHudOpen || !userClosedHud && isCurrentWindowHud());
    disposed = true;
    refreshSnapshot.cancelPublication();
    hudSnapshotsReady = false;
    finishHudRetry?.();
    clearConfirm();
    awaySummary.reset();
    state.awaySummary = null;
    state.sessionHolds = null;
    awayActive = false;
    pendingAwayReturn = false;
    ignoredIssues.dispose();
    if (activeJumpCtrl) {
      try {
        activeJumpCtrl.abort();
      } catch {
      }
      activeJumpCtrl = null;
    }
    expiryTimer = null;
    nextScheduledExpiryMs = 0;
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (tickTimer !== null) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
    for (const id of activeTimeouts) {
      clearTimeout(id);
    }
    activeTimeouts.clear();
    activityDebounceTimer = null;
    hudResizeTimer = null;
    hudHintTimer = null;
    confirmedHudSize = null;
    resizingHud = null;
    pendingHudSize = null;
    for (const root of renderedRoots) {
      hudControllers.get(root)?.dispose?.();
    }
    closeFloatingHud(false);
    if (shouldCloseNativeHud) {
      void closeNativeHud({ ignoreDisposed: true, persist: false });
    }
    closeMainArea();
    panelHandle = null;
    for (const handle of cleanupHandles.splice(0, cleanupHandles.length)) {
      try {
        if (typeof handle === "function") handle();
        else handle?.dispose?.();
      } catch {
      }
    }
    styleRegistry2.disposeAll();
    frameResize.dispose();
    surfaceRegistry.dispose();
    visibleRoots.clear();
    surfaceListeners.clear();
    renderedRoots.clear();
    confirmedHeightCache.clear();
    viewCache.clear();
    tasksCache.clear();
    activityById.clear();
    firstSeenApprovals.clear();
    runningSinceMap.clear();
    taskObservations.clear();
    state.readback.clear();
    seenAutoHudApprovals.clear();
    state.busyActions.clear();
    state.cardErrors.clear();
    state.expandedSummaries.clear();
  }
  return {
    status: "active",
    dispose
  };
}
export {
  COMMAND_GUARD_OPEN,
  COMMAND_GUARD_SNAPSHOT,
  COMMAND_OPEN,
  COMMAND_RECEIVE_GUARD_ALERTS,
  COMMAND_RECEIVE_RELAY_SNAPSHOT,
  COMMAND_RELAY_OPEN,
  COMMAND_RELAY_SNAPSHOT,
  COMMAND_TOGGLE_HUD,
  HUD_GUARD_BUDGET_BYTES,
  PLUGIN_ID,
  STORAGE_HUD_COLLAPSED,
  activate,
  budgetHudGuardSnapshot,
  classifyCockpitSessions,
  classifyTaskKind,
  evaluateTaskProgress,
  extractPendingApprovals,
  formatDuration,
  formatRelayBadge,
  formatTokens,
  guardAlertKey,
  guardReceipt,
  hasHostFeature,
  isNativeHudSurface,
  measureHudTargetHeight,
  mergeGuardAlerts,
  mergeRelayStatus,
  normalizeGuardAlerts,
  normalizeRelaySnapshot,
  normalizeSettings,
  resolveCollapsedLayoutMode,
  sameTaskExecution,
  shortWorkdir,
  stampGuardAlerts
};

/* 由 plugins/guard-src/build/bundle.mjs 生成 */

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

// plugins/build/shared/metrics.js
function parseTimestampMs(value) {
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
function formatDateTime(ts) {
  const ms = parseTimestampMs(ts);
  if (!ms) return "--";
  const d = new Date(ms);
  const pad = (v) => String(v).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
var FAILED_TOOL_STATUSES = /* @__PURE__ */ new Set([
  "failed",
  "error",
  "errored",
  "timeout",
  "timed_out",
  "denied",
  "rejected",
  "crashed",
  "exception"
]);

// plugins/guard-src/src/model/format.js
function formatDuration(ms) {
  const safe = Math.max(0, Number(ms) || 0);
  const totalSec = Math.floor(safe / 1e3);
  if (totalSec < 60) return `${totalSec} 秒`;
  const totalMin = Math.floor(totalSec / 60);
  if (totalMin < 60) return `${totalMin} 分钟`;
  const hours = Math.floor(totalMin / 60);
  const remMin = totalMin % 60;
  return remMin > 0 ? `${hours} 小时 ${remMin} 分钟` : `${hours} 小时`;
}
function formatTokens(n) {
  const num = Number(n);
  if (!Number.isFinite(num) || num < 0) return "--";
  if (num >= 1e6) return `${(num / 1e6).toFixed(2)}M`;
  if (num >= 1e3) return `${(num / 1e3).toFixed(1)}k`;
  return String(Math.round(num));
}
function formatClock(ts) {
  const ms = parseTimestampMs(ts);
  if (!ms) return "--";
  const d = new Date(ms);
  const pad = (v) => String(v).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
function truncateText(value, maxLen = 160) {
  const text2 = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!text2) return "";
  return text2.length > maxLen ? `${text2.slice(0, maxLen - 1)}…` : text2;
}
function errorText(err) {
  if (!err) return "未知错误";
  if (typeof err === "string") return err;
  if (typeof err.message === "string" && err.message.trim()) return err.message.trim();
  return String(err);
}
function finiteNumber(...candidates) {
  for (const c of candidates) {
    if (typeof c === "number" && Number.isFinite(c)) return c;
    if (typeof c === "string" && c.trim() !== "") {
      const parsed = Number(c.trim());
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}
function stringFromField(value) {
  if (typeof value === "string") return value.trim();
  if (value && typeof value === "object") {
    if (typeof value.message === "string" && value.message.trim()) return value.message.trim();
    if (typeof value.error === "string" && value.error.trim()) return value.error.trim();
    if (typeof value.stderr === "string" && value.stderr.trim()) return value.stderr.trim();
    if (typeof value.detail === "string" && value.detail.trim()) return value.detail.trim();
    try {
      return JSON.stringify(value);
    } catch {
      return "";
    }
  }
  return "";
}
function formatHitRateLabel(totals) {
  if (!totals || typeof totals !== "object") return "--";
  const reported = String(totals.reported || "").toUpperCase();
  if (reported === "NOT_REPORTED") return "未上报";
  if (reported === "NO_SAMPLES") return "暂无样本";
  const hr = finiteNumber(totals.hitRate);
  if (hr === null) return "--";
  const pct = hr > 1 && hr <= 100 ? hr : hr * 100;
  return `${Math.round(pct * 10) / 10}%`;
}

// plugins/guard-src/src/state/alerts.js
function retainUncoveredAlerts(previous, observed, covered) {
  const next = new Map(observed.map((alert) => [alert.id, alert]));
  for (const alert of previous) {
    if (!covered.get(alert.kind)?.has(alert.sessionId) && !next.has(alert.id)) next.set(alert.id, alert);
  }
  return [...next.values()];
}
function boundedAdd(set, value, limit = 200) {
  set.delete(value);
  set.add(value);
  if (set.size > limit) set.delete(set.values().next().value);
}

// plugins/guard-src/src/services/actions.js
function safeSubscribe(ctx, scope, handler) {
  if (!ctx?.events?.on) return { dispose() {
  } };
  try {
    const sub = ctx.events.on(scope, handler);
    if (sub && typeof sub.dispose === "function") return sub;
    if (typeof sub === "function") return { dispose: sub };
  } catch {
  }
  return { dispose() {
  } };
}
function getActiveSessionId(ctx) {
  try {
    const id = typeof ctx?.activeSessionId === "function" ? ctx.activeSessionId() : typeof ctx?.sessions?.activeId === "function" ? ctx.sessions.activeId() : "";
    return typeof id === "string" ? id.trim() : "";
  } catch {
    return "";
  }
}
function taskActionLabel(item) {
  if (item.reasonCode === "approval") return "去确认";
  if (["quota_exhausted", "rate_limited"].includes(item.reasonCode)) return "查看限制";
  if (item.level === "suspected_stall") return "打开对话排查";
  return "查看会话";
}
function createGuardActions({ ctx, state, isDisposed, notifyUI, appendAudit, setNotice, runScan, invalidateSettings, linkedCockpitAlerts }) {
  const snoozeDurationMs = 15 * 60 * 1e3;
  async function openSession(sessionId) {
    if (!sessionId || isDisposed()) return;
    try {
      if (typeof ctx?.sessions?.open === "function") {
        await ctx.sessions.open(sessionId);
      } else {
        await ctx.core.request("sessions.open", { id: sessionId });
      }
    } catch (err) {
      setNotice("error", `打开会话失败：${errorText(err)}`);
    }
  }
  async function abortSessionTurn(alert) {
    if (!alert?.sessionId || isDisposed() || state.busyKeys.has(alert.id)) return;
    state.busyKeys.add(alert.id);
    notifyUI();
    try {
      await ctx.core.request("sessions.abort", { id: alert.sessionId });
      appendAudit(
        "已中止回合",
        `已向「${alert.sessionTitle}」发送中止请求（工具 ${alert.toolName} 连续失败 ${alert.failCount} 次）`,
        alert.sessionTitle
      );
      boundedAdd(state.dismissedKeys, alert.dismissKey);
      setNotice("ok", `已中止会话「${alert.sessionTitle}」当前回合。`);
      void runScan("action");
    } catch (err) {
      const msg = errorText(err);
      appendAudit("操作失败", `中止会话「${alert.sessionTitle}」失败：${msg}`, alert.sessionTitle);
      setNotice("error", `中止回合失败：${msg}`);
    } finally {
      state.busyKeys.delete(alert.id);
      notifyUI();
    }
  }
  async function stopTaskAction(target) {
    const sessionId = target?.sessionId;
    const taskId = target?.taskId;
    const agentId = target?.agentId || "main";
    const busyKey = target?.id || `task:${sessionId}:${taskId}`;
    if (!sessionId || !taskId || isDisposed() || state.busyKeys.has(busyKey)) return;
    state.busyKeys.add(busyKey);
    notifyUI();
    try {
      await ctx.core.request("tasks.stop", { id: sessionId, taskId, agentId });
      if (target?.fingerprint) {
        boundedAdd(state.dismissedBannerFingerprints, target.fingerprint);
      }
      appendAudit(
        "已停止任务",
        `已停止任务 ${taskId}（${target.title || target.command || agentId}）`,
        target.sessionTitle || sessionId
      );
      setNotice("ok", `已停止后台任务 ${taskId}。`);
      void runScan("action");
    } catch (err) {
      const msg = errorText(err);
      appendAudit("操作失败", `停止任务 ${taskId} 失败：${msg}`, target.sessionTitle || sessionId);
      setNotice("error", `停止任务失败：${msg}`);
    } finally {
      state.busyKeys.delete(busyKey);
      notifyUI();
    }
  }
  function dismissAlert(alert) {
    if (!alert?.dismissKey || isDisposed()) return;
    boundedAdd(state.dismissedKeys, alert.dismissKey);
    appendAudit(
      "本轮忽略",
      alert.kind === "TOOL_LOOP" ? `已忽略本轮工具 ${alert.toolName} 连续失败告警` : `已忽略「${alert.sessionTitle}」缓存失效率预警`,
      alert.sessionTitle
    );
    notifyUI();
  }
  function snoozeTaskAlert(alert) {
    if (!alert?.snoozeKey || isDisposed()) return;
    state.snoozedTasks.set(alert.snoozeKey, Date.now() + snoozeDurationMs);
    appendAudit(
      "延后 15 分钟",
      `已延后任务 ${alert.taskId} 卡死告警 15 分钟`,
      alert.sessionTitle
    );
    notifyUI();
  }
  function restoreMutedAlerts() {
    state.dismissedKeys.clear();
    state.snoozedTasks.clear();
    state.dismissedBannerFingerprints.clear();
    setNotice("ok", "已恢复显示所有已忽略或延后的告警。");
    notifyUI();
  }
  async function toggleBanner(checked) {
    try {
      await ctx.storage.set("showFloatingBanner", checked);
      if (isDisposed()) return;
      invalidateSettings();
      state.settings.showFloatingBanner = checked;
      notifyUI();
    } catch (err) {
      setNotice("error", `保存失败：${errorText(err)}`);
    }
  }
  async function toggleCockpitLink(checked) {
    try {
      await ctx.storage.set("linkCockpit", checked);
      if (isDisposed()) return;
      invalidateSettings();
      state.settings.linkCockpit = checked;
      if (!checked) linkedCockpitAlerts.clear();
      notifyUI();
    } catch (err) {
      setNotice("error", `保存失败：${errorText(err)}`);
    }
  }
  return { openSession, abortSessionTurn, stopTaskAction, dismissAlert, snoozeTaskAlert, restoreMutedAlerts, toggleBanner, toggleCockpitLink };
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

// plugins/guard-src/src/services/settings.js
var SETTING_BOUNDS = Object.freeze({
  toolFailThreshold: { min: 2, max: 20, fallback: 3 },
  taskStallMinutes: { min: 1, max: 180, fallback: DEFAULT_SHELL_STALL_MINUTES },
  subagentStallMinutes: { min: 5, max: 240, fallback: DEFAULT_SUBAGENT_STALL_MINUTES },
  cacheMissThresholdPct: { min: 20, max: 95, fallback: 60 },
  cacheMinInputTokens: { min: 1e3, max: 2e5, fallback: 8e3 },
  scanIntervalSeconds: { min: 5, max: 120, fallback: 12 }
});
var DEFAULT_SETTINGS = Object.freeze({
  toolFailThreshold: 3,
  taskStallMinutes: DEFAULT_SHELL_STALL_MINUTES,
  subagentStallMinutes: DEFAULT_SUBAGENT_STALL_MINUTES,
  cacheMissThresholdPct: 60,
  cacheMinInputTokens: 8e3,
  scanIntervalSeconds: 12,
  showFloatingBanner: true,
  linkCockpit: true
});
var SETTING_KEYS = Object.freeze([
  "toolFailThreshold",
  "taskStallMinutes",
  "subagentStallMinutes",
  "cacheMissThresholdPct",
  "cacheMinInputTokens",
  "scanIntervalSeconds",
  "showFloatingBanner",
  "linkCockpit"
]);
function clampInt(raw, min, max, fallback) {
  const num = typeof raw === "number" ? raw : Number.parseFloat(String(raw ?? "").trim());
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}
function normalizeSettings(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  return {
    toolFailThreshold: clampInt(
      src.toolFailThreshold,
      SETTING_BOUNDS.toolFailThreshold.min,
      SETTING_BOUNDS.toolFailThreshold.max,
      SETTING_BOUNDS.toolFailThreshold.fallback
    ),
    taskStallMinutes: clampInt(
      src.taskStallMinutes,
      SETTING_BOUNDS.taskStallMinutes.min,
      SETTING_BOUNDS.taskStallMinutes.max,
      SETTING_BOUNDS.taskStallMinutes.fallback
    ),
    subagentStallMinutes: clampInt(src.subagentStallMinutes, 5, 240, DEFAULT_SUBAGENT_STALL_MINUTES),
    cacheMissThresholdPct: clampInt(
      src.cacheMissThresholdPct,
      SETTING_BOUNDS.cacheMissThresholdPct.min,
      SETTING_BOUNDS.cacheMissThresholdPct.max,
      SETTING_BOUNDS.cacheMissThresholdPct.fallback
    ),
    cacheMinInputTokens: clampInt(
      src.cacheMinInputTokens,
      SETTING_BOUNDS.cacheMinInputTokens.min,
      SETTING_BOUNDS.cacheMinInputTokens.max,
      SETTING_BOUNDS.cacheMinInputTokens.fallback
    ),
    scanIntervalSeconds: clampInt(
      src.scanIntervalSeconds,
      SETTING_BOUNDS.scanIntervalSeconds.min,
      SETTING_BOUNDS.scanIntervalSeconds.max,
      SETTING_BOUNDS.scanIntervalSeconds.fallback
    ),
    showFloatingBanner: typeof src.showFloatingBanner === "boolean" ? src.showFloatingBanner : DEFAULT_SETTINGS.showFloatingBanner,
    linkCockpit: typeof src.linkCockpit === "boolean" ? src.linkCockpit : DEFAULT_SETTINGS.linkCockpit
  };
}

// plugins/guard-src/src/model/tool-loop.js
var INFLIGHT_TOOL_STATUSES = /* @__PURE__ */ new Set([
  "running",
  "pending",
  "in_progress",
  "waiting",
  "started",
  "queued",
  "streaming"
]);
function isToolCallFailed(tc, msg = null) {
  const call = tc && typeof tc === "object" ? tc : {};
  if (call.isError === true || call.is_error === true || call.failed === true || call.ok === false || call.success === false) {
    return true;
  }
  const status = normalizedStatus(call.status || call.outcome || call.state);
  if ([call.status, call.outcome, call.state].some((value) => FAILED_TOOL_STATUSES.has(normalizedStatus(value)))) return true;
  if (status === "cancelled" || status === "canceled" || status === "aborted") return false;
  if (call.error !== void 0 && call.error !== null && call.error !== false && call.error !== "") {
    return true;
  }
  if (typeof call.errorCode === "string" && call.errorCode.trim()) return true;
  if (typeof call.error_code === "string" && call.error_code.trim()) return true;
  const directExitCode = finiteNumber(call.exitCode, call.exit_code);
  if (directExitCode !== null && directExitCode !== 0) return true;
  if (call.output && typeof call.output === "object") {
    if (call.output.isError === true || call.output.is_error === true || call.output.failed === true) {
      return true;
    }
    if (call.output.error !== void 0 && call.output.error !== null && call.output.error !== false && call.output.error !== "") {
      return true;
    }
    const exitCode = finiteNumber(call.output.exitCode, call.output.exit_code);
    if (exitCode !== null && exitCode !== 0) return true;
  }
  if (msg && typeof msg === "object" && normalizedStatus(msg.role) === "tool") {
    if (msg.isError === true || msg.is_error === true) return true;
    if (typeof msg.errorCode === "string" && msg.errorCode.trim()) return true;
    if (msg.error !== void 0 && msg.error !== null && msg.error !== false && msg.error !== "") return true;
    if (typeof msg.text === "string" && /^错误[:：]/.test(msg.text.trim())) return true;
  }
  return false;
}
function isToolCallInFlight(tc) {
  const status = normalizedStatus(tc?.status || tc?.outcome || tc?.state);
  return INFLIGHT_TOOL_STATUSES.has(status);
}
function extractToolName(tc, msg = null) {
  const raw = tc?.name || tc?.toolName || tc?.tool_name || tc?.tool || tc?.function?.name || msg?.tool || "";
  return String(raw).trim();
}
function extractToolFailureSummary(tc, msg = null) {
  const candidates = [
    stringFromField(tc?.error),
    tc?.output && typeof tc.output === "object" ? stringFromField(tc.output.error || tc.output.stderr || tc.output.message || tc.output.detail) : "",
    typeof tc?.output === "string" ? tc.output : "",
    stringFromField(msg?.error),
    typeof msg?.text === "string" ? msg.text : "",
    tc?.errorCode || tc?.error_code || msg?.errorCode || "",
    tc?.status || tc?.outcome || ""
  ];
  for (const item of candidates) {
    const clean = truncateText(item, 160);
    if (clean) return clean;
  }
  return "工具调用返回失败";
}
function extractToolEvents(view, history = null) {
  const events = [];
  const callsById = /* @__PURE__ */ new Map();
  function pushToolEvent(tc, msg, fallbackTurnId, indexHint) {
    const name = extractToolName(tc, msg);
    if (!name) return;
    const rawId = String(tc?.call_id || tc?.callId || tc?.toolCallId || tc?.item_id || tc?.id || msg?.id || "").trim();
    const turnId = String(tc?.turnId || tc?.turn_id || msg?.turnId || msg?.turn_id || fallbackTurnId || "").trim();
    const dedupeKey = rawId ? `${turnId}:${rawId}:${name}` : "";
    const failed = isToolCallFailed(tc, msg);
    const inFlight = !failed && isToolCallInFlight(tc);
    const at = tc?.endedAt || tc?.ended_at || tc?.startedAt || tc?.started_at || msg?.at || msg?.created_at || "";
    const sample = {
      kind: "tool",
      id: rawId || `tool-${indexHint}`,
      turnId,
      hasCallId: Boolean(rawId),
      name,
      failed,
      inFlight,
      status: normalizedStatus(tc?.status || tc?.outcome || tc?.state) || (failed ? "failed" : "completed"),
      summary: failed ? extractToolFailureSummary(tc, msg) : "",
      at
    };
    const existing = callsById.get(dedupeKey);
    if (existing !== void 0) {
      const previous = events[existing];
      if (!inFlight && (previous.inFlight || failed && !previous.failed)) events[existing] = sample;
      return;
    }
    if (dedupeKey) callsById.set(dedupeKey, events.length);
    events.push(sample);
  }
  const messages = Array.isArray(view?.messages) && view.messages.length > 0 ? view.messages : Array.isArray(history?.messages) ? history.messages : [];
  for (let i = Math.max(0, messages.length - 100); i < messages.length; i += 1) {
    const msg = messages[i];
    if (!msg || typeof msg !== "object") continue;
    const role = normalizedStatus(msg.role);
    if (role === "user") {
      events.push({ kind: "boundary", turnId: String(msg.turnId || msg.turn_id || "").trim() });
      continue;
    }
    const calls = Array.isArray(msg.toolCalls) ? msg.toolCalls : Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
    if (calls.length > 0) {
      for (let j = 0; j < calls.length; j += 1) {
        pushToolEvent(calls[j], msg, msg.turnId || msg.turn_id, `${i}-${j}`);
      }
    } else if (role === "tool" || msg.tool) {
      pushToolEvent(msg, msg, msg.turnId || msg.turn_id, `${i}`);
    }
  }
  const hasToolFromMessages = events.some((item) => item.kind === "tool");
  const turns = Array.isArray(view?.turns) ? view.turns : [];
  if (!hasToolFromMessages && turns.length > 0) {
    for (let tIdx = Math.max(0, turns.length - 12); tIdx < turns.length; tIdx += 1) {
      const turn = turns[tIdx];
      if (!turn || typeof turn !== "object") continue;
      const turnId = String(turn.turn_id || turn.turnId || `turn-${tIdx}`).trim();
      events.push({ kind: "boundary", turnId });
      const items = Array.isArray(turn.items) ? turn.items : [];
      for (let iIdx = Math.max(0, items.length - 100); iIdx < items.length; iIdx += 1) {
        const item = items[iIdx];
        if (!item || typeof item !== "object") continue;
        if (item.type === "user_message") {
          events.push({ kind: "boundary", turnId });
          continue;
        }
        const nested = Array.isArray(item.toolCalls) ? item.toolCalls : Array.isArray(item.tool_calls) ? item.tool_calls : [];
        if (nested.length > 0) {
          for (let cIdx = 0; cIdx < nested.length; cIdx += 1) {
            pushToolEvent(nested[cIdx], item, turnId, `t${tIdx}-i${iIdx}-c${cIdx}`);
          }
        } else if (item.type === "tool_call") {
          pushToolEvent(item, item, turnId, `t${tIdx}-i${iIdx}`);
        }
      }
      const turnCalls = Array.isArray(turn.toolCalls) ? turn.toolCalls : Array.isArray(turn.tool_calls) ? turn.tool_calls : [];
      for (let cIdx = 0; cIdx < turnCalls.length; cIdx += 1) {
        pushToolEvent(turnCalls[cIdx], null, turnId, `t${tIdx}-tc${cIdx}`);
      }
      const steps = Array.isArray(turn.steps) ? turn.steps : [];
      for (let sIdx = Math.max(0, steps.length - 40); sIdx < steps.length; sIdx += 1) {
        const step = steps[sIdx];
        if (!step || typeof step !== "object") continue;
        const stepCalls = Array.isArray(step.toolCalls) ? step.toolCalls : Array.isArray(step.tool_calls) ? step.tool_calls : [];
        for (let cIdx = 0; cIdx < stepCalls.length; cIdx += 1) {
          pushToolEvent(stepCalls[cIdx], null, turnId, `t${tIdx}-s${sIdx}-c${cIdx}`);
        }
      }
    }
  }
  return events;
}
function detectToolLoopAlert({
  sessionId,
  sessionTitle = "",
  view = null,
  history = null,
  events = extractToolEvents(view, history),
  threshold = DEFAULT_SETTINGS.toolFailThreshold,
  nowMs = Date.now()
}) {
  if (!sessionId) return null;
  if (events.length === 0) return null;
  let targetTool = "";
  let streak = [];
  let inFlightSameTool = false;
  let turnId = "";
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const ev = events[i];
    if (ev.kind === "boundary") break;
    if (ev.kind !== "tool") continue;
    if (ev.turnId && turnId && ev.turnId !== turnId) break;
    turnId ||= ev.turnId;
    if (!targetTool) {
      if (ev.inFlight) {
        inFlightSameTool = ev.name;
        continue;
      }
      if (!ev.failed) {
        break;
      }
      if (inFlightSameTool && inFlightSameTool !== ev.name) {
        break;
      }
      targetTool = ev.name;
      streak.push(ev);
      continue;
    }
    if (ev.name !== targetTool) break;
    if (ev.inFlight) continue;
    if (!ev.failed) break;
    streak.push(ev);
  }
  if (!targetTool || streak.length < threshold) return null;
  const latest = streak[0];
  const oldest = streak[streak.length - 1];
  const turns = Array.isArray(view?.turns) ? view.turns : [];
  const latestTurn = turns.length > 0 ? turns[turns.length - 1] : null;
  const turnAnchor = latest.turnId || String(latestTurn?.turn_id || latestTurn?.turnId || "") || oldest.id;
  const sessionLabel = sessionTitle || view?.session?.title || sessionId;
  return {
    id: `tool_loop:${sessionId}:${targetTool}`,
    kind: "TOOL_LOOP",
    severity: "high",
    level: "confirmed_anomaly",
    reasonCode: "tool_loop",
    turnId: turnAnchor,
    evidenceSource: "同一回合的工具结果",
    sessionId,
    sessionTitle: sessionLabel,
    toolName: targetTool,
    failCount: streak.length,
    threshold,
    summary: latest.summary || "工具连续调用失败",
    at: parseTimestampMs(latest.at) || nowMs,
    dismissKey: `tool_loop:${sessionId}:${targetTool}:${turnAnchor}`,
    fingerprint: `tool_loop:${sessionId}:${targetTool}:${turnAnchor}:${streak.length}`
  };
}
function streamToolEvent(event, turnId, nowMs) {
  const payload = event.payload || {};
  const name = extractToolName(payload);
  if (!name) return null;
  const callId = String(payload.call_id || payload.callId || payload.toolCallId || payload.item_id || payload.id || "");
  const id = callId || String(payload.eventId || event._seq || event.seq || "");
  const failed = event.type === "tool.result" && isToolCallFailed(payload);
  return {
    kind: "tool",
    id,
    hasCallId: Boolean(callId),
    turnId,
    name,
    failed,
    inFlight: event.type === "tool.call.started",
    summary: failed ? extractToolFailureSummary(payload) : "",
    at: parseTimestampMs(payload.at ?? event.at) || nowMs
  };
}
function mergeToolEvents(polled, live, liveTurn) {
  if (!live.length) return polled;
  const recent = polled.slice(-100);
  if (liveTurn && recent.at(-1)?.turnId && recent.at(-1).turnId !== liveTurn) return live;
  if (live.at(-1)?.kind === "boundary") return live;
  if (!live.every((event) => event.kind === "boundary" || event.hasCallId && event.turnId)) {
    const pollTime = parseTimestampMs(recent.at(-1)?.at);
    const liveTime = parseTimestampMs(live.at(-1)?.at);
    return pollTime > liveTime ? recent : live;
  }
  const keyOf = (event) => JSON.stringify([event.turnId, event.id]);
  const liveCalls = new Map(live.filter((event) => event.kind === "tool").map((event) => [keyOf(event), event]));
  const merged = recent.map((event) => {
    const key2 = keyOf(event);
    if (event.kind !== "tool" || !event.hasCallId || !liveCalls.has(key2)) return event;
    const current = liveCalls.get(key2);
    liveCalls.delete(key2);
    return current.inFlight && !event.inFlight ? event : current;
  });
  return merged.concat([...liveCalls.values()]);
}

// plugins/guard-src/src/model/cache-drop.js
function parseCacheTurnStep(step) {
  if (!step || typeof step !== "object") return null;
  const reported = String(step.reported ?? step.Reported ?? "").trim().toUpperCase();
  if (reported === "NOT_REPORTED" || reported === "NO_SAMPLES") return null;
  const cacheRead = finiteNumber(
    step.inputCacheRead,
    step.cache_read_input_tokens,
    step.cacheReadInputTokens,
    step.cacheRead,
    step.cache_read
  );
  const cacheCreation = finiteNumber(
    step.inputCacheCreation,
    step.cache_creation_input_tokens,
    step.cacheCreationInputTokens,
    step.cacheCreation,
    step.cache_creation
  );
  const inputOther = finiteNumber(step.inputOther, step.input_other);
  const rawInputTokens = finiteNumber(
    step.input_tokens,
    step.inputTokens,
    step.totalInput,
    step.total_input
  );
  let totalInput = 0;
  if (inputOther !== null) {
    totalInput = Math.max(0, inputOther) + Math.max(0, cacheRead ?? 0) + Math.max(0, cacheCreation ?? 0);
  } else if (rawInputTokens !== null) {
    const cacheSum = Math.max(0, cacheRead ?? 0) + Math.max(0, cacheCreation ?? 0);
    totalInput = rawInputTokens >= cacheSum ? rawInputTokens : rawInputTokens + cacheSum;
  } else if (cacheRead !== null || cacheCreation !== null) {
    totalInput = Math.max(0, cacheRead ?? 0) + Math.max(0, cacheCreation ?? 0);
  }
  const rawHitRate = finiteNumber(step.hitRate, step.cacheHitRate, step.cache_hit_rate);
  let hitRate = null;
  if (cacheRead !== null && totalInput > 0) {
    hitRate = Math.max(0, Math.min(1, cacheRead / totalInput));
  } else if (rawHitRate !== null) {
    const normalized = rawHitRate > 1 && rawHitRate <= 100 ? rawHitRate / 100 : rawHitRate;
    hitRate = Math.max(0, Math.min(1, normalized));
  }
  if (hitRate === null || totalInput <= 0) return null;
  const effectiveCacheRead = cacheRead !== null ? Math.max(0, cacheRead) : Math.round(totalInput * hitRate);
  const missRatePct = Math.round((1 - hitRate) * 1e3) / 10;
  return {
    stepId: String(step.stepId || step.step_id || step.turnId || step.turn_id || step.at || ""),
    turnId: String(step.turnId || step.turn_id || ""),
    model: String(step.model || "").trim() || "未知模型",
    at: step.at || step.time || step.timestamp || "",
    totalInput,
    cacheRead: effectiveCacheRead,
    hitRate,
    missRatePct
  };
}
function detectCacheMissSpikeAlert({
  sessionId,
  sessionTitle = "",
  turns = [],
  sessionRow = null,
  missThresholdPct = DEFAULT_SETTINGS.cacheMissThresholdPct,
  minInputTokens = DEFAULT_SETTINGS.cacheMinInputTokens,
  nowMs = Date.now()
}) {
  if (!sessionId) return null;
  const rawList = Array.isArray(turns) ? turns.slice(-60) : [];
  const groupedByTurn = /* @__PURE__ */ new Map();
  const groupedOrder = [];
  let idx = 0;
  for (const raw of rawList) {
    const stepIndex = idx++;
    const parsed = parseCacheTurnStep(raw);
    if (!parsed) continue;
    const key2 = parsed.turnId ? `turn:${parsed.turnId}` : `step:${groupedOrder.length}:${parsed.stepId}`;
    const stepMs = parseTimestampMs(parsed.at);
    let bucket = groupedByTurn.get(key2);
    if (!bucket) {
      bucket = {
        stepId: parsed.stepId,
        turnId: parsed.turnId,
        model: parsed.model,
        models: [],
        at: parsed.at,
        lastAtMs: stepMs,
        lastSeq: stepIndex,
        totalInput: 0,
        cacheRead: 0,
        stepCount: 0
      };
      groupedByTurn.set(key2, bucket);
      groupedOrder.push(bucket);
    }
    bucket.totalInput += parsed.totalInput;
    bucket.cacheRead += parsed.cacheRead;
    bucket.stepCount += 1;
    bucket.lastSeq = stepIndex;
    if (parsed.stepId) bucket.stepId = parsed.stepId;
    if (stepMs > 0) {
      if (stepMs >= bucket.lastAtMs) {
        bucket.lastAtMs = stepMs;
        bucket.at = parsed.at;
      }
    } else if (parsed.at && bucket.lastAtMs === 0) {
      bucket.at = parsed.at;
    }
    if (parsed.model && parsed.model !== "未知模型") {
      bucket.model = parsed.model;
      if (!bucket.models.includes(parsed.model)) {
        bucket.models.push(parsed.model);
      }
    }
  }
  const eligible = [];
  for (const bucket of groupedOrder) {
    if (bucket.totalInput < minInputTokens) continue;
    const hitRate = Math.max(0, Math.min(1, bucket.cacheRead / bucket.totalInput));
    const missRatePct = Math.round((1 - hitRate) * 1e3) / 10;
    eligible.push({
      stepId: bucket.stepId,
      turnId: bucket.turnId,
      model: bucket.model,
      models: bucket.models,
      at: bucket.at,
      lastAtMs: bucket.lastAtMs,
      lastSeq: bucket.lastSeq,
      totalInput: bucket.totalInput,
      cacheRead: bucket.cacheRead,
      stepCount: bucket.stepCount,
      hitRate,
      missRatePct
    });
  }
  const hasTimestamps = eligible.every((item) => item.lastAtMs > 0);
  eligible.sort((a, b) => (hasTimestamps ? a.lastAtMs - b.lastAtMs : 0) || a.lastSeq - b.lastSeq);
  const window2 = eligible.slice(-8);
  let latest;
  let comparable = [];
  let baseline = [];
  for (let i = window2.length - 1; i > 0; i -= 1) {
    const candidate = window2[i];
    const previous = window2.slice(0, i).filter((item) => item.totalInput >= candidate.totalInput * 0.5 && item.totalInput <= candidate.totalInput * 2);
    baseline = previous.filter((item) => item.cacheRead > 0 && item.missRatePct < missThresholdPct);
    if (!baseline.length) continue;
    latest = candidate;
    comparable = [...previous, candidate];
    break;
  }
  if (!latest || latest.missRatePct < missThresholdPct) return null;
  const baselineHitRate = baseline.reduce((sum, item) => sum + item.cacheRead, 0) / baseline.reduce((sum, item) => sum + item.totalInput, 0);
  const relativeDropPct = Math.round(100 * (baselineHitRate - latest.hitRate) / baselineHitRate);
  if (relativeDropPct < missThresholdPct) return null;
  const highMissTurns = [];
  for (let index = comparable.length - 1; index >= 0 && comparable[index].missRatePct >= missThresholdPct; index -= 1) {
    highMissTurns.unshift(comparable[index]);
  }
  const consecutiveHighMiss = highMissTurns.length;
  const aggregateMissPct = latest.missRatePct;
  const distinctModels = [];
  for (const item of comparable) {
    const models = Array.isArray(item.models) && item.models.length > 0 ? item.models : [item.model];
    for (const model of models) {
      if (model && model !== "未知模型" && !distinctModels.includes(model)) {
        distinctModels.push(model);
      }
    }
  }
  const tips = [];
  if (distinctModels.length > 1) {
    tips.push(`检测到近期跨模型切换（${distinctModels.join(" → ")}），前缀缓存会直接失效。`);
  }
  tips.push("建议检查是否改动系统提示词、频繁增删工具/MCP，或会话空闲超时导致上游缓存过期。");
  const newestHigh = latest;
  const anchor = newestHigh.stepId || newestHigh.turnId || String(newestHigh.at || highMissTurns.length);
  const sessionLabel = sessionTitle || sessionRow?.title || sessionId;
  return {
    id: `cache_miss:${sessionId}`,
    kind: "CACHE_MISS_SPIKE",
    severity: "warning",
    sessionId,
    sessionTitle: sessionLabel,
    aggregateMissPct,
    eligibleCount: comparable.length,
    baselineHitRate,
    relativeDropPct,
    highMissCount: highMissTurns.length,
    consecutiveHighMiss,
    thresholdPct: missThresholdPct,
    minInputTokens,
    distinctModels,
    highMissTurns: highMissTurns.slice(-5).reverse(),
    advice: tips.join(" "),
    at: parseTimestampMs(newestHigh.at) || nowMs,
    dismissKey: `cache_miss:${sessionId}:${anchor}`,
    fingerprint: `cache_miss:${sessionId}:${anchor}:${highMissTurns.length}`
  };
}

// plugins/guard-src/src/state/observations.js
var OBSERVATION_LIMIT = 800;
function storeTaskObservation(observations, sessionId, task, evaluation) {
  const key2 = JSON.stringify([sessionId, task.taskId]);
  observations.delete(key2);
  observations.set(key2, evaluation.observation);
  if (observations.size > OBSERVATION_LIMIT) observations.delete(observations.keys().next().value);
}
function createTaskJournal() {
  const sessions = /* @__PURE__ */ new Map();
  let revision = 0;
  function get(id) {
    if (sessions.has(id)) return sessions.get(id);
    const entry = { tasks: /* @__PURE__ */ new Map(), changes: /* @__PURE__ */ new Map(), coverage: "limited", listRevisions: /* @__PURE__ */ new Map() };
    sessions.set(id, entry);
    if (sessions.size > 100) sessions.delete(sessions.keys().next().value);
    return entry;
  }
  const agentOf = (task) => task?.agentId || task?.agent_id || "main";
  function replaceFromPoll(entry, tasks, since) {
    const next = /* @__PURE__ */ new Map();
    const hasNewerList = (agent) => (entry.listRevisions.get("") || 0) > since || (entry.listRevisions.get(agent) || 0) > since;
    for (const task of tasks) {
      if (hasNewerList(agentOf(task))) continue;
      const id = taskIdentity(task);
      if (id) next.set(id, mergeTaskRecords(entry.tasks.get(id), task));
    }
    for (const [id, previous] of entry.tasks) {
      if (hasNewerList(agentOf(previous)) || (entry.changes.get(id) || 0) > since) next.set(id, previous);
      else entry.changes.delete(id);
    }
    for (const [agent, seq] of entry.listRevisions) if (seq <= since) entry.listRevisions.delete(agent);
    entry.tasks = next;
    trim(entry);
  }
  function trim(entry) {
    while (entry.tasks.size > 120) {
      const oldest = entry.tasks.keys().next().value;
      entry.tasks.delete(oldest);
      entry.changes.delete(oldest);
    }
  }
  return {
    sessions,
    revision: () => revision,
    commit(id, records, since, coverage) {
      const entry = get(id);
      if (coverage === "complete") {
        replaceFromPoll(entry, records.map((task) => ({ ...task, observationCoverage: "complete" })), since);
      } else {
        for (const record of records) {
          const taskId = taskIdentity(record);
          if (!entry.changes.has(taskId)) entry.tasks.set(taskId, mergeTaskRecords(entry.tasks.get(taskId), { ...record, observationCoverage: "limited" }));
        }
        trim(entry);
      }
      entry.coverage = coverage;
      return entry;
    },
    apply(id, event) {
      const type = event.type;
      const payload = event.payload || {};
      if (type === "task.list" && Array.isArray(payload.tasks)) {
        const entry2 = get(id);
        const agent = event.agent_id || event.agentId || "";
        const scoped = [...entry2.tasks].filter(([, task]) => !agent || agentOf(task) === agent);
        const previous2 = new Map(scoped);
        for (const [taskId2] of scoped) {
          entry2.tasks.delete(taskId2);
          entry2.changes.delete(taskId2);
        }
        for (const task of payload.tasks) {
          const taskId2 = taskIdentity(task);
          if (taskId2) entry2.tasks.set(taskId2, mergeTaskRecords(previous2.get(taskId2), { ...agent ? { agentId: agent } : {}, ...task, observationCoverage: "complete" }));
        }
        if (!agent) entry2.coverage = "complete";
        entry2.listRevisions.set(agent, ++revision);
        if (entry2.listRevisions.size > 100) entry2.listRevisions.delete(entry2.listRevisions.keys().next().value);
        trim(entry2);
        return true;
      }
      const previous = sessions.get(id);
      const patch = type === "task.updated" || type === "task.ended" ? payload : previous && taskActivityObservation(event, [...previous.tasks.values()]);
      const taskId = taskIdentity(patch);
      if (!taskId) return false;
      const entry = get(id);
      const before = entry.tasks.get(taskId);
      const owner = event.agent_id || event.agentId;
      const taskEvent = type === "task.updated" || type === "task.ended";
      const next = mergeTaskRecords(before, owner && taskEvent ? { agentId: owner, ...patch } : patch);
      const eventRecord = mergeTaskRecords(null, patch);
      if (["lastActivityAt", "lastOutputAt", "updatedAt", "stepCount", "progressAtMs"].some((key2) => eventRecord[key2] != null)) next.observationCoverage = "complete";
      if (type === "task.ended" && !patch.status && !patch.state) next.status = "ended";
      entry.tasks.delete(taskId);
      entry.tasks.set(taskId, next);
      entry.changes.set(taskId, ++revision);
      trim(entry);
      return true;
    }
  };
}

// plugins/guard-src/src/model/task-progress.js
function extractTaskRecords(response, view = null) {
  const records = /* @__PURE__ */ new Map();
  for (const list of [Array.isArray(response) ? response : response?.items, response?.tasks, view?.tasks]) {
    if (!Array.isArray(list)) continue;
    for (const task of list) {
      const id = taskIdentity(task);
      if (id) records.set(id, mergeTaskRecords(records.get(id), task));
    }
  }
  return [...records.values()];
}
function extractRunningTasks(response, view = null) {
  return extractTaskRecords(response, view).filter((task) => evaluateTaskProgress(task).active);
}
function extractSessionLatestTurnMs(view) {
  if (!view || typeof view !== "object") return 0;
  let latest = parseTimestampMs(view.session?.updated_at || view.session?.updatedAt);
  const turns = Array.isArray(view.turns) ? view.turns.slice(-20) : [];
  for (const turn of turns) {
    if (!turn || typeof turn !== "object") continue;
    latest = Math.max(
      latest,
      parseTimestampMs(turn.ended_at || turn.endedAt),
      parseTimestampMs(turn.started_at || turn.startedAt)
    );
    const steps = Array.isArray(turn.steps) ? turn.steps.slice(-40) : [];
    for (const step of steps) {
      if (!step || typeof step !== "object") continue;
      latest = Math.max(
        latest,
        parseTimestampMs(step.ended_at || step.endedAt),
        parseTimestampMs(step.started_at || step.startedAt)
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
        parseTimestampMs(tc?.startedAt || tc?.started_at)
      );
    }
  }
  return latest;
}
function detectStalledTaskAlerts({
  sessionId,
  sessionTitle = "",
  tasks = [],
  view = null,
  stallMinutes = DEFAULT_SETTINGS.taskStallMinutes,
  subagentStallMinutes = DEFAULT_SETTINGS.subagentStallMinutes,
  nowMs = Date.now(),
  taskObservations = null,
  coverage = "complete"
}) {
  const alerts = [];
  const inspectedTasks = [];
  const countedApprovals = /* @__PURE__ */ new Set();
  if (!sessionId || !Array.isArray(tasks)) return { alerts, inspectedTasks };
  for (const record of tasks) {
    const task = mergeTaskRecords(null, record);
    if (!task.taskId || task.detached === false) continue;
    const evaluation = evaluateTaskProgress(task, {
      nowMs,
      view,
      shellStallMinutes: stallMinutes,
      subagentStallMinutes,
      coverage: task.observationCoverage || coverage,
      observation: taskObservations?.get(JSON.stringify([sessionId, task.taskId]))
    });
    if (taskObservations) storeTaskObservation(taskObservations, sessionId, task, evaluation);
    const { observation, ...progress } = evaluation;
    const title = truncateText(task.title || task.description || task.command || task.kind || task.taskId, 120);
    const item = {
      ...progress,
      sessionId,
      sessionTitle: sessionTitle || view?.session?.title || sessionId,
      taskId: task.taskId,
      agentId: task.agentId || "main",
      title,
      command: truncateText(task.command, 140),
      phase: task.phase || "",
      stalled: progress.level !== "long_running"
    };
    inspectedTasks.push(item);
    if (!item.stalled || item.interactionId && countedApprovals.has(item.interactionId)) continue;
    if (item.interactionId) countedApprovals.add(item.interactionId);
    const id = `task_stalled:${sessionId}:${task.taskId}`;
    alerts.push({
      ...item,
      id,
      kind: "TASK_STALLED",
      taskKind: progress.kind,
      severity: progress.level === "confirmed_anomaly" ? "high" : "warning",
      summary: `${title} · ${progress.reason}`,
      at: nowMs,
      sinceMs: progress.lastProgressMs || (progress.stalledMs ? nowMs - progress.stalledMs : nowMs),
      snoozeKey: `${sessionId}:${task.taskId}`,
      fingerprint: `${id}:${progress.level}:${progress.reasonCode}`
    });
  }
  return { alerts, inspectedTasks };
}

// plugins/guard-src/src/services/scanner.js
var MAX_SCAN_SESSIONS = 6;
var MAX_CACHE_TURN_SESSIONS = 3;
var READ_ONLY_ACTIONS = /* @__PURE__ */ new Set([
  "sessions.list",
  "sessions.view",
  "sessions.history",
  "tasks.list",
  "cache.summary",
  "cache.sessions",
  "cache.turns"
]);
var INITIAL_RETRY_DELAY_MS = 150;
var GUARD_RPC_TIMEOUT_MS = 1200;
var GUARD_SCAN_TIMEOUT_MS = 5e3;
function isTemporaryTimeoutError(err, rpcTimedOut) {
  if (rpcTimedOut) return true;
  if (!err) return false;
  if (err.name === "AbortError") return false;
  if (err.name === "TimeoutError") return true;
  if (err.status === 408 || err.status === 504) return true;
  const code = typeof err.code === "string" ? err.code : "";
  if (code === "PLUGIN_CAPABILITY_DENIED") return false;
  if (/timeout|timed_out|etimedout/i.test(code)) return true;
  return /超时|timed?\s*out|etimedout/i.test(errorText(err));
}
function waitWithSignal(ms, signal) {
  if (signal.aborted) return Promise.reject(signal.reason);
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}
function createScanDeadline(core, {
  rpcTimeoutMs = GUARD_RPC_TIMEOUT_MS,
  totalTimeoutMs = GUARD_SCAN_TIMEOUT_MS,
  retryReadOnlyTimeout = false,
  retryDelayMs = INITIAL_RETRY_DELAY_MS
} = {}) {
  const scan = new AbortController();
  const deadlineAt = Date.now() + totalTimeoutMs;
  const timer = setTimeout(() => scan.abort(new Error("体检达到总时限")), totalTimeoutMs);
  return {
    signal: scan.signal,
    async request(action, params) {
      const maxRetries = retryReadOnlyTimeout && READ_ONLY_ACTIONS.has(action) ? 1 : 0;
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        if (scan.signal.aborted) throw scan.signal.reason;
        const rpc = new AbortController();
        const cancel = () => rpc.abort(scan.signal.reason);
        scan.signal.addEventListener("abort", cancel, { once: true });
        let rpcTimedOut = false;
        const timeout = setTimeout(() => {
          rpcTimedOut = true;
          rpc.abort(new Error(`${action} 读取超时`));
        }, rpcTimeoutMs);
        let rejectOnAbort;
        const abort = new Promise((_, reject) => {
          rejectOnAbort = () => reject(rpc.signal.reason);
          rpc.signal.addEventListener("abort", rejectOnAbort, { once: true });
        });
        try {
          return await Promise.race([
            Promise.resolve().then(() => core.request(action, params, { signal: rpc.signal, timeoutMs: rpcTimeoutMs })),
            abort
          ]);
        } catch (err) {
          if (attempt >= maxRetries || scan.signal.aborted || !isTemporaryTimeoutError(err, rpcTimedOut)) {
            throw err;
          }
          if (deadlineAt - Date.now() <= retryDelayMs) throw err;
        } finally {
          clearTimeout(timeout);
          scan.signal.removeEventListener("abort", cancel);
          rpc.signal.removeEventListener("abort", rejectOnAbort);
        }
        await waitWithSignal(retryDelayMs, scan.signal);
      }
    },
    dispose() {
      clearTimeout(timer);
      scan.abort(new Error("体检已结束"));
    }
  };
}
function createGuardScanner({
  ctx,
  state,
  isDisposed,
  getPanelRoot,
  notifyUI,
  setNotice,
  journal,
  taskViews,
  toolStreaks,
  inspectTasks,
  recordAlerts,
  scheduleTaskDeadline,
  onComplete,
  getVisibleAlerts
}) {
  let scanInFlight = false;
  let scanQueued = false;
  let historyUnavailable = false;
  let scanScope;
  let scanGeneration = 0;
  async function runScan(reason = "manual") {
    if (isDisposed()) return { scannedAt: state.lastScanAt, alertCount: 0, highCount: 0, warningCount: 0 };
    if (scanInFlight) {
      scanQueued = scanQueued === "manual" ? scanQueued : reason;
      return {
        scannedAt: state.lastScanAt,
        alertCount: getVisibleAlerts().length,
        highCount: getVisibleAlerts().filter((a) => a.severity === "high").length,
        warningCount: getVisibleAlerts().filter((a) => a.severity === "warning").length
      };
    }
    scanInFlight = true;
    const generation = ++scanGeneration;
    const scope = createScanDeadline(ctx.core, { retryReadOnlyTimeout: !state.lastScanAt });
    scanScope = scope;
    const isCurrent = () => !isDisposed() && generation === scanGeneration;
    const request = scope.request;
    state.scanning = true;
    state.activeSessionId = getActiveSessionId(ctx);
    notifyUI();
    const errors = [];
    const nowMs = Date.now();
    try {
      if (!isCurrent()) return { scannedAt: nowMs, alertCount: 0, highCount: 0, warningCount: 0 };
      const [sessionsRes, cacheSummaryRes, cacheSessionsRes] = await Promise.allSettled([
        request("sessions.list"),
        request("cache.summary"),
        request("cache.sessions", { limit: 10 })
      ]);
      if (!isCurrent()) return { scannedAt: nowMs, alertCount: 0, highCount: 0, warningCount: 0 };
      let sessionList = [];
      if (sessionsRes.status === "fulfilled") {
        const val = sessionsRes.value;
        sessionList = Array.isArray(val?.items) ? val.items : Array.isArray(val) ? val : [];
      } else {
        errors.push(`会话列表：${errorText(sessionsRes.reason)}`);
      }
      if (cacheSummaryRes.status === "fulfilled" && cacheSummaryRes.value && typeof cacheSummaryRes.value === "object") {
        state.cacheSummary = cacheSummaryRes.value;
      } else if (cacheSummaryRes.status === "rejected") {
        errors.push(`缓存概览：${errorText(cacheSummaryRes.reason)}`);
      }
      const cacheRows = cacheSessionsRes.status === "fulfilled" && Array.isArray(cacheSessionsRes.value) ? cacheSessionsRes.value : [];
      if (cacheSessionsRes.status === "rejected") {
        errors.push(`会话缓存：${errorText(cacheSessionsRes.reason)}`);
      }
      const cacheRowById = /* @__PURE__ */ new Map();
      for (const row of cacheRows) {
        if (row && typeof row.sessionId === "string" && row.sessionId.trim()) {
          cacheRowById.set(row.sessionId.trim(), row);
        }
      }
      const sessionById = /* @__PURE__ */ new Map();
      for (const s of sessionList) {
        if (s && typeof s.id === "string" && s.id.trim()) {
          sessionById.set(s.id.trim(), s);
        }
      }
      const activeId = getActiveSessionId(ctx);
      state.activeSessionId = activeId;
      const candidateIds = [];
      const addCandidate = (id) => {
        const clean = typeof id === "string" ? id.trim() : "";
        if (!clean || candidateIds.includes(clean)) return;
        candidateIds.push(clean);
      };
      if (activeId) addCandidate(activeId);
      const nonArchived = sessionList.filter((s) => s && typeof s.id === "string" && !s.archived).sort((a, b) => {
        const busyA = a.busy || a.main_turn_active || ["running", "background", "awaiting_approval"].includes(normalizedStatus(a.phase || a.status)) ? 1 : 0;
        const busyB = b.busy || b.main_turn_active || ["running", "background", "awaiting_approval"].includes(normalizedStatus(b.phase || b.status)) ? 1 : 0;
        if (busyA !== busyB) return busyB - busyA;
        return parseTimestampMs(b.updated_at || b.updatedAt) - parseTimestampMs(a.updated_at || a.updatedAt);
      });
      for (const s of nonArchived) {
        if (candidateIds.length >= MAX_SCAN_SESSIONS) break;
        addCandidate(s.id);
      }
      for (const row of cacheRows) {
        if (candidateIds.length >= MAX_SCAN_SESSIONS) break;
        if (row.openBackground > 0) addCandidate(row.sessionId);
      }
      const nextAlerts = [];
      const nextInspected = [];
      const nextRunningTasks = [];
      const covered = new Map(["TOOL_LOOP", "TASK_STALLED", "CACHE_MISS_SPIKE"].map((kind) => [kind, /* @__PURE__ */ new Set()]));
      const sessionResults = await Promise.all(
        candidateIds.map(async (sid) => {
          const meta = sessionById.get(sid) || null;
          const cacheRow = cacheRowById.get(sid) || null;
          const revision = journal.revision();
          const [viewRes, tasksRes] = await Promise.allSettled([
            request("sessions.view", { id: sid }),
            request("tasks.list", { id: sid })
          ]);
          const view = viewRes.status === "fulfilled" && viewRes.value && typeof viewRes.value === "object" ? viewRes.value : null;
          let history = null;
          const hasViewMessages = Boolean(
            Array.isArray(view?.messages) && view.messages.length > 0 || Array.isArray(view?.turns) && view.turns.length > 0
          );
          if (reason === "manual" && getPanelRoot()?.getClientRects?.().length && state.detailsOpen.inspected && !hasViewMessages && !historyUnavailable) {
            try {
              history = await request("sessions.history", { id: sid, pageSize: 30 });
            } catch (histErr) {
              errors.push(`${sid} 历史：${errorText(histErr)}`);
              if (histErr?.code === "PLUGIN_CAPABILITY_DENIED" || histErr?.status === 403) {
                historyUnavailable = true;
              }
            }
          }
          const tasksPayload = tasksRes.status === "fulfilled" ? tasksRes.value : null;
          const taskCoverage = tasksRes.status === "fulfilled" && (Array.isArray(tasksPayload) || Array.isArray(tasksPayload?.tasks) || Array.isArray(tasksPayload?.items));
          if (viewRes.status === "rejected") errors.push(`${meta?.title || sid} 对话：${errorText(viewRes.reason)}`);
          if (!taskCoverage) errors.push(`${meta?.title || sid} 任务：${tasksRes.status === "rejected" ? errorText(tasksRes.reason) : "格式不可用"}`);
          return { sid, meta, cacheRow, view, history, tasksPayload, revision, taskCoverage };
        })
      );
      if (!isCurrent()) return { scannedAt: nowMs, alertCount: 0, highCount: 0, warningCount: 0 };
      const cacheTargetIds = [];
      const addCacheTarget = (id) => {
        const clean = typeof id === "string" ? id.trim() : "";
        if (!clean || cacheTargetIds.includes(clean)) return;
        cacheTargetIds.push(clean);
      };
      if (activeId) addCacheTarget(activeId);
      for (const alert of state.alerts) if (alert.kind === "CACHE_MISS_SPIKE" && cacheTargetIds.length < MAX_CACHE_TURN_SESSIONS) addCacheTarget(alert.sessionId);
      const sortedCacheRows = [...cacheRows].sort((a, b) => {
        const aHit = finiteNumber(a?.recent?.hitRate);
        const bHit = finiteNumber(b?.recent?.hitRate);
        if (aHit === null && bHit === null) return 0;
        if (aHit === null) return 1;
        if (bHit === null) return -1;
        return aHit - bHit;
      });
      for (const row of sortedCacheRows) {
        if (cacheTargetIds.length >= MAX_CACHE_TURN_SESSIONS) break;
        if (row?.reported === "NOT_REPORTED" || row?.reported === "NO_SAMPLES") continue;
        addCacheTarget(row.sessionId);
      }
      const cacheTurnResults = await Promise.all(
        cacheTargetIds.map(async (sid) => {
          try {
            const turns = await request("cache.turns", { id: sid, sessionId: sid, limit: 12 });
            return { sid, turns: Array.isArray(turns) ? turns : [] };
          } catch (error) {
            errors.push(`${sessionById.get(sid)?.title || sid} 缓存回合：${errorText(error)}`);
            return { sid, turns: null };
          }
        })
      );
      if (!isCurrent()) return { scannedAt: nowMs, alertCount: 0, highCount: 0, warningCount: 0 };
      for (const item of sessionResults) {
        const title = item.view?.session?.title || item.meta?.title || item.cacheRow?.title || item.sid;
        if (item.view || item.history) covered.get("TOOL_LOOP").add(item.sid);
        const live = toolStreaks.get(item.sid);
        const toolAlert = detectToolLoopAlert({
          sessionId: item.sid,
          sessionTitle: title,
          view: item.view,
          history: item.history,
          events: mergeToolEvents(extractToolEvents(item.view, item.history), live?.events || [], live?.turnId),
          threshold: state.settings.toolFailThreshold,
          nowMs
        });
        if (toolAlert) nextAlerts.push(toolAlert);
        const taskRecords = extractTaskRecords(item.tasksPayload, item.view);
        const authoritativeIds = item.taskCoverage ? new Set(extractTaskRecords(item.tasksPayload).map((task) => task.taskId)) : null;
        const coverage = item.taskCoverage ? "complete" : "limited";
        const entry = journal.commit(item.sid, taskRecords.filter((task) => !authoritativeIds || authoritativeIds.has(task.taskId)), item.revision, coverage);
        if (item.view) {
          taskViews.set(item.sid, item.view);
          if (taskViews.size > 100) taskViews.delete(taskViews.keys().next().value);
        }
        const canConfirmApprovalAbsence = Boolean(item.view || taskViews.has(item.sid));
        const hasExistingApprovalAlert = state.alerts.some((alert) => alert.kind === "TASK_STALLED" && alert.sessionId === item.sid && alert.reasonCode === "approval");
        if (item.taskCoverage && (canConfirmApprovalAbsence || !hasExistingApprovalAlert)) {
          covered.get("TASK_STALLED").add(item.sid);
        }
        const { alerts: taskAlerts, inspectedTasks } = inspectTasks(item.sid, title, entry, nowMs);
        nextAlerts.push(...taskAlerts);
        nextRunningTasks.push(...inspectedTasks);
        const rowHit = item.cacheRow?.recent?.hitRate;
        const cacheMissLabel = item.cacheRow?.recent ? item.cacheRow.recent.reported === "NOT_REPORTED" ? "未上报" : item.cacheRow.recent.reported === "NO_SAMPLES" ? "暂无样本" : typeof rowHit === "number" && Number.isFinite(rowHit) ? `${Math.round((1 - (rowHit > 1 ? rowHit / 100 : rowHit)) * 1e3) / 10}%` : "--" : "--";
        nextInspected.push({
          sessionId: item.sid,
          title,
          isActive: item.sid === activeId,
          busy: Boolean(item.view?.session?.busy || item.view?.session?.main_turn_active || item.meta?.busy),
          runningTaskCount: inspectedTasks.filter((task) => task.active).length,
          coverage: item.view && item.taskCoverage ? "complete" : "limited",
          toolLoopCount: toolAlert ? toolAlert.failCount : 0,
          toolLoopName: toolAlert ? toolAlert.toolName : "",
          cacheMissLabel,
          updatedAt: item.view?.session?.updated_at || item.meta?.updated_at || ""
        });
      }
      for (const entry of cacheTurnResults) {
        if (!entry.turns) continue;
        covered.get("CACHE_MISS_SPIKE").add(entry.sid);
        const row = cacheRowById.get(entry.sid) || null;
        const meta = sessionById.get(entry.sid) || null;
        const title = meta?.title || row?.title || entry.sid;
        const cacheAlert = detectCacheMissSpikeAlert({
          sessionId: entry.sid,
          sessionTitle: title,
          turns: entry.turns,
          sessionRow: row,
          missThresholdPct: state.settings.cacheMissThresholdPct,
          minInputTokens: state.settings.cacheMinInputTokens,
          nowMs
        });
        if (cacheAlert) {
          nextAlerts.push(cacheAlert);
          const inspectedRow = nextInspected.find((item) => item.sessionId === entry.sid);
          if (inspectedRow) {
            inspectedRow.cacheMissLabel = `${cacheAlert.aggregateMissPct}%`;
          }
        }
      }
      const scanSessionIds = new Set(sessionResults.map((item) => item.sid));
      const streamedSessionIds = new Set(journal.sessions.keys());
      const currentSessions = sessionsRes.status === "fulfilled" ? /* @__PURE__ */ new Set([...sessionById.keys(), activeId]) : null;
      if (currentSessions) {
        for (const id of streamedSessionIds) if (!currentSessions.has(id)) {
          journal.sessions.delete(id);
          taskViews.delete(id);
        }
      }
      recordAlerts(nextAlerts);
      state.alerts = retainUncoveredAlerts(state.alerts, nextAlerts, covered).filter((alert) => !currentSessions || currentSessions.has(alert.sessionId));
      state.inspectedSessions = nextInspected;
      state.runningTasks = state.runningTasks.filter((task) => !scanSessionIds.has(task.sessionId) && (!currentSessions || currentSessions.has(task.sessionId))).concat(nextRunningTasks);
      scheduleTaskDeadline();
      onComplete();
      state.lastScanAt = nowMs;
      state.scanError = errors.length > 0 ? errors.join("；") : "";
      if (reason === "manual" && !state.scanError) {
        const visibleCount = getVisibleAlerts(nowMs).length;
        if (visibleCount > 0) setNotice("ok", `发现 ${visibleCount} 项提醒`);
        else if (state.notice?.tone === "ok") state.notice = null;
      } else if (state.scanError && state.notice?.tone === "ok") {
        state.notice = null;
      }
    } catch (err) {
      if (isCurrent()) {
        state.scanError = `巡检失败：${errorText(err)}`;
        if (state.notice?.tone === "ok") state.notice = null;
      }
    } finally {
      scope.dispose();
      if (scanScope === scope) scanScope = null;
      scanInFlight = false;
      state.scanning = false;
      if (isCurrent()) notifyUI();
      if (isCurrent() && scanQueued) {
        const queuedReason = scanQueued;
        scanQueued = false;
        void runScan(queuedReason);
      }
    }
    const visible = getVisibleAlerts();
    return {
      scannedAt: state.lastScanAt,
      alertCount: visible.length,
      highCount: visible.filter((a) => a.severity === "high").length,
      warningCount: visible.filter((a) => a.severity === "warning").length
    };
  }
  return {
    runScan,
    dispose() {
      scanGeneration += 1;
      scanQueued = false;
      scanScope?.dispose();
    }
  };
}

// plugins/guard-src/src/styles/guard.css
var guard_default = '.ekdp-guard-panel { display: flex; flex-direction: column; flex: 1 1 auto; min-width: 0; min-height: 0; height: 100%; color-scheme: light; color: var(--ekdp-text); font: 13px/1.5 var(--ekdp-font-ui); }\n.ekdp-guard-panel:is([data-ekdp-scheme="dark"], [data-color-scheme="dark"]) { color-scheme: dark; }\n:where(.ekdp-guard-panel) * { box-sizing: border-box; }\n:where(.ekdp-guard-panel) .guard-shell { display: flex; flex-direction: column; flex: 1 1 auto; min-width: 0; min-height: 0; background: var(--ekdp-bg); -webkit-app-region: no-drag; }\n:where(.ekdp-guard-panel) button, :where(.ekdp-guard-panel) input, :where(.ekdp-guard-panel) summary { -webkit-app-region: no-drag; font-family: inherit; }\n:where(.ekdp-guard-panel) button:focus-visible, :where(.ekdp-guard-panel) input:focus-visible, :where(.ekdp-guard-panel) summary:focus-visible { outline: 2px solid var(--ekdp-accent); outline-offset: 1px; }\n:where(.ekdp-guard-panel) input:disabled { opacity: 0.5; cursor: not-allowed; }\n:where(.ekdp-guard-panel) .guard-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 12px 14px 10px; border-bottom: 1px solid var(--ekdp-line); background: var(--ekdp-bg); }\n:where(.ekdp-guard-panel) .guard-head-left { display: flex; align-items: center; gap: 8px; min-width: 0; }\n:where(.ekdp-guard-panel) .guard-head-icon { display: inline-flex; align-items: center; justify-content: center; color: var(--ekdp-accent); flex-shrink: 0; }\n:where(.ekdp-guard-panel) .guard-title-wrap { display: flex; flex-direction: column; min-width: 0; }\n:where(.ekdp-guard-panel) .guard-title-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }\n:where(.ekdp-guard-panel) .guard-title { line-height: 1.3; white-space: nowrap; }\n:where(.ekdp-guard-panel) .guard-meta { font-size: 11.5px; color: var(--ekdp-text-muted); font-variant-numeric: tabular-nums; }\n:where(.ekdp-guard-panel) .guard-dot { width: 8px; height: 8px; border-radius: 999px; flex-shrink: 0; background: var(--ekdp-success); }\n:where(.ekdp-guard-panel) .guard-dot.is-warn { background: var(--ekdp-warning); }\n:where(.ekdp-guard-panel) .guard-dot.is-danger { background: var(--ekdp-danger); }\n:where(.ekdp-guard-panel) .guard-status-pill { display: inline-flex; align-items: center; gap: 5px; padding: 2px 7px; border-radius: 999px; font-size: 11px; font-weight: 500; background: color-mix(in srgb, var(--ekdp-success) 14%, transparent); color: var(--ekdp-success); }\n:where(.ekdp-guard-panel) .guard-status-pill.is-warn { background: color-mix(in srgb, var(--ekdp-warning) 15%, transparent); color: var(--ekdp-warning); }\n:where(.ekdp-guard-panel) .guard-status-pill.is-danger { background: color-mix(in srgb, var(--ekdp-danger) 15%, transparent); color: var(--ekdp-danger); }\n:where(.ekdp-guard-panel) .guard-btn { display: inline-flex; align-items: center; justify-content: center; gap: 5px; height: 32px; padding: 0 12px; border: 1px solid transparent; border-radius: var(--radius-button, 10px); font-size: 13px; font-weight: 500; line-height: 1.2; cursor: pointer; white-space: nowrap; transition: background 120ms ease, color 120ms ease, opacity 120ms ease; }\n:where(.ekdp-guard-panel) .guard-btn:where(:not(.is-primary,.is-danger,.is-ghost)):hover:not(:disabled) { background: color-mix(in srgb, var(--ekdp-text) 10%, var(--ekdp-hover)); }\n:where(.ekdp-guard-panel) .guard-btn:disabled { opacity: 0.5; cursor: not-allowed; }\n:where(.ekdp-guard-panel) .guard-btn.is-xs { height: 26px; padding: 0 10px; border-radius: 8px; font-size: 12px; }\n:where(.ekdp-guard-panel) .guard-btn.is-primary { border-color: var(--ekdp-accent); }\n:where(.ekdp-guard-panel) .guard-btn.is-primary:hover:not(:disabled) { filter: brightness(0.95); }\n:where(.ekdp-guard-panel) .guard-btn.is-danger { border-color: var(--ekdp-danger); }\n:where(.ekdp-guard-panel) .guard-btn.is-danger:hover:not(:disabled) { filter: brightness(0.94); }\n:where(.ekdp-guard-panel) .guard-btn.is-ghost { border-color: transparent; background: transparent; color: var(--ekdp-text-secondary); }\n:where(.ekdp-guard-panel) .guard-btn.is-ghost:hover:not(:disabled) { background: var(--ekdp-hover); color: var(--ekdp-text); }\n:where(.ekdp-guard-panel) .guard-spin svg { animation: guardSpin 0.9s linear infinite; }\n@keyframes guardSpin {\n  to { transform: rotate(360deg); }\n}\n@media (prefers-reduced-motion: reduce) {\n  :where(.ekdp-guard-panel) .guard-spin svg { animation: none; }\n}\n:where(.ekdp-guard-panel) .guard-strip { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 2px; margin: 0 14px 10px; padding: 2px; border: 1px solid var(--ekdp-line); border-radius: 8px; background: var(--ekdp-bg); }\n:where(.ekdp-guard-panel) .guard-stat { display: flex; align-items: center; justify-content: center; gap: 5px; padding: 5px 12px; border-radius: 6px; border: 1px solid transparent; background: transparent; color: var(--ekdp-text-secondary); font-size: 13px; font-weight: 500; line-height: 1.3; min-width: 0; cursor: pointer; appearance: none; transition: background 120ms ease, color 120ms ease; }\n:where(.ekdp-guard-panel) .guard-stat:hover { background: var(--ekdp-hover); color: var(--ekdp-text); }\n:where(.ekdp-guard-panel) .guard-stat.is-selected, :where(.ekdp-guard-panel) .guard-stat.is-danger.is-selected, :where(.ekdp-guard-panel) .guard-stat.is-warn.is-selected { border-color: transparent; box-shadow: none; background: var(--color-surface-raised, var(--ekdp-active)); color: var(--ekdp-text); }\n:where(.ekdp-guard-panel) .guard-stat-label { font-size: 13px; font-weight: 500; color: inherit; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n:where(.ekdp-guard-panel) .guard-stat-value { font-size: 12px; font-weight: 600; line-height: 1.25; font-variant-numeric: tabular-nums; flex-shrink: 0; }\n:where(.ekdp-guard-panel) .guard-stat.is-danger .guard-stat-value { color: var(--ekdp-danger); }\n:where(.ekdp-guard-panel) .guard-stat.is-warn .guard-stat-value { color: var(--ekdp-warning); }\n@media (max-width: 360px) {\n  :where(.ekdp-guard-panel) .guard-stat { flex-direction: column; gap: 1px; padding: 5px 12px; }\n}\n:where(.ekdp-guard-panel) .guard-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 12px 14px 18px; display: flex; flex-direction: column; gap: 14px; }\n:where(.ekdp-guard-panel) .guard-notice { padding: 8px 10px; border-radius: 8px; border: 1px solid var(--ekdp-line); background: var(--ekdp-bg-secondary); font-size: 12px; color: var(--ekdp-text); display: flex; align-items: center; justify-content: space-between; gap: 8px; }\n:where(.ekdp-guard-panel) .guard-notice.is-error { border-color: color-mix(in srgb, var(--ekdp-danger) 40%, transparent); background: color-mix(in srgb, var(--ekdp-danger) 10%, transparent); color: var(--ekdp-danger); }\n:where(.ekdp-guard-panel) .guard-notice.is-ok { border-color: color-mix(in srgb, var(--ekdp-success) 38%, transparent); background: color-mix(in srgb, var(--ekdp-success) 10%, transparent); color: var(--ekdp-success); }\n:where(.ekdp-guard-panel) .guard-section { display: flex; flex-direction: column; gap: 8px; }\n:where(.ekdp-guard-panel) .guard-sec-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }\n:where(.ekdp-guard-panel) .guard-sec-title { margin: 0; font-size: 12.5px; font-weight: 600; color: var(--ekdp-text); }\n:where(.ekdp-guard-panel) .guard-sec-sub { font-size: 11.5px; color: var(--ekdp-text-muted); font-variant-numeric: tabular-nums; }\n:where(.ekdp-guard-panel) .guard-empty { padding: 14px 12px; display: flex; flex-direction: column; gap: 4px; border-radius: var(--radius-xl, 16px); background: var(--ekdp-surface); }\n:where(.ekdp-guard-panel) .guard-empty-head { display: flex; align-items: center; gap: 6px; font-weight: 600; font-size: 12.5px; color: var(--ekdp-success); }\n:where(.ekdp-guard-panel) .guard-empty-desc { margin: 0; font-size: 12px; color: var(--ekdp-text-muted); }\n:where(.ekdp-guard-panel) .guard-card { display: flex; flex-direction: column; gap: 8px; padding: 12px 14px; border: 1px solid transparent; border-radius: var(--radius-xl, 16px); background: var(--ekdp-surface); }\n:where(.ekdp-guard-panel) .guard-card.is-high { border-color: color-mix(in srgb, var(--ekdp-danger) 42%, var(--ekdp-line)); }\n:where(.ekdp-guard-panel) .guard-card.is-warning { border-color: color-mix(in srgb, var(--ekdp-warning) 42%, var(--ekdp-line)); }\n:where(.ekdp-guard-panel) .guard-card-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }\n:where(.ekdp-guard-panel) .guard-card-badges { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; }\n:where(.ekdp-guard-panel) .guard-badge.is-high { background: color-mix(in srgb, var(--ekdp-danger) 15%, transparent); color: var(--ekdp-danger); }\n:where(.ekdp-guard-panel) .guard-badge.is-warning { background: color-mix(in srgb, var(--ekdp-warning) 16%, transparent); color: var(--ekdp-warning); }\n:where(.ekdp-guard-panel) .guard-badge.is-neutral { background: var(--ekdp-bg-secondary); color: var(--ekdp-text-muted); }\n:where(.ekdp-guard-panel) .guard-badge.is-accent { background: color-mix(in srgb, var(--ekdp-accent) 14%, transparent); color: var(--ekdp-accent); }\n:where(.ekdp-guard-panel) .guard-card-title { font-size: 13px; font-weight: 600; color: var(--ekdp-text); word-break: break-word; }\n:where(.ekdp-guard-panel) .guard-card-time { font-size: 11px; color: var(--ekdp-text-muted); white-space: nowrap; font-variant-numeric: tabular-nums; }\n:where(.ekdp-guard-panel) .guard-kv { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 3px 10px; margin: 0; font-size: 12px; }\n:where(.ekdp-guard-panel) .guard-kv dt { color: var(--ekdp-text-muted); white-space: nowrap; }\n:where(.ekdp-guard-panel) .guard-kv dd { margin: 0; color: var(--ekdp-text); word-break: break-word; font-variant-numeric: tabular-nums; }\n:where(.ekdp-guard-panel) .guard-code { font-family: var(--ekdp-font-mono); font-size: 11.5px; padding: 1px 5px; border-radius: var(--ekdp-radius-sm); background: var(--ekdp-bg-secondary); word-break: break-all; }\n:where(.ekdp-guard-panel) .guard-summary-box { padding: 6px 8px; border-radius: 6px; background: var(--ekdp-bg-secondary); font-family: var(--ekdp-font-mono); font-size: 11.5px; color: var(--ekdp-text); word-break: break-word; line-height: 1.45; }\n:where(.ekdp-guard-panel) .guard-tip { margin: 0; font-size: 11.5px; color: var(--ekdp-text-muted); line-height: 1.45; }\n:where(.ekdp-guard-panel) .guard-turn-table { width: 100%; border-collapse: collapse; font-size: 11.5px; font-variant-numeric: tabular-nums; }\n:where(.ekdp-guard-panel) .guard-turn-wrap { overflow-x: auto; border: 1px solid var(--ekdp-line); border-radius: 6px; }\n:where(.ekdp-guard-panel) .guard-turn-table th, :where(.ekdp-guard-panel) .guard-turn-table td { padding: 5px 7px; text-align: left; border-bottom: 1px solid var(--ekdp-line); white-space: nowrap; }\n:where(.ekdp-guard-panel) .guard-turn-table tr:last-child td { border-bottom: 0; }\n:where(.ekdp-guard-panel) .guard-turn-table th { color: var(--ekdp-text-muted); font-weight: 500; background: var(--ekdp-bg-secondary); }\n:where(.ekdp-guard-panel) .guard-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding-top: 2px; }\n:where(.ekdp-guard-panel) .guard-details { border: 0; border-radius: var(--radius-xl, 16px); background: var(--ekdp-surface); overflow: hidden; }\n:where(.ekdp-guard-panel) .guard-details > summary { list-style: none; cursor: pointer; padding: 11px 14px; display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 13px; font-weight: 600; color: var(--ekdp-text); background: transparent; user-select: none; transition: background 120ms ease; }\n:where(.ekdp-guard-panel) .guard-details > summary:hover { background: var(--ekdp-hover); }\n:where(.ekdp-guard-panel) .guard-details > summary::-webkit-details-marker { display: none; }\n:where(.ekdp-guard-panel) .guard-details > summary:focus-visible { outline-offset: -2px; }\n:where(.ekdp-guard-panel) .guard-details-body { padding: 0 14px 12px; display: flex; flex-direction: column; gap: 0; border-top: 1px solid var(--ekdp-line); }\n:where(.ekdp-guard-panel) .guard-details-body > .guard-tip { padding: 10px 0; }\n:where(.ekdp-guard-panel) .guard-details-body > .guard-btn { align-self: flex-start; margin-top: 8px; }\n:where(.ekdp-guard-panel) .guard-details-body > .guard-sec-head { padding: 10px 0 4px; border-top: 1px solid var(--ekdp-line); }\n:where(.ekdp-guard-panel) .guard-details-body > .guard-actions { padding-top: 8px; border-top: 1px solid var(--ekdp-line); }\n:where(.ekdp-guard-panel) .guard-details-body .guard-list { gap: 0; }\n:where(.ekdp-guard-panel) .guard-list { display: flex; flex-direction: column; gap: 6px; }\n:where(.ekdp-guard-panel) .guard-row { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px 10px; padding: 9px 0; border-radius: 0; background: transparent; min-width: 0; }\n:where(.ekdp-guard-panel) .guard-row + .guard-row { border-top: 1px solid var(--ekdp-line); }\n:where(.ekdp-guard-panel) .guard-row > button { flex-shrink: 0; }\n:where(.ekdp-guard-panel) .guard-row-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 150px; }\n:where(.ekdp-guard-panel) .guard-row-title { font-size: 12px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n:where(.ekdp-guard-panel) .guard-row-sub { font-size: 11px; color: var(--ekdp-text-muted); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n:where(.ekdp-guard-panel) .guard-cache-bar { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; padding: 10px 0 8px; }\n:where(.ekdp-guard-panel) .guard-cache-bar + .guard-list { border-top: 1px solid var(--ekdp-line); }\n:where(.ekdp-guard-panel) .guard-cache-cell { padding: 7px 9px; border-radius: 8px; background: var(--ekdp-bg-secondary); display: flex; flex-direction: column; gap: 1px; }\n:where(.ekdp-guard-panel) .guard-cache-cell span { font-size: 11px; color: var(--ekdp-text-muted); }\n:where(.ekdp-guard-panel) .guard-cache-cell strong { font-size: 13px; font-variant-numeric: tabular-nums; }\n:where(.ekdp-guard-panel) .guard-check-row { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px 12px; padding: 10px 0; font-size: 13px; color: var(--ekdp-text); cursor: pointer; border-top: 1px solid var(--ekdp-line); }\n:where(.ekdp-guard-panel) .guard-check-row > span { flex: 1 1 160px; min-width: 0; line-height: 1.4; word-break: break-word; }\n:where(.ekdp-guard-panel) .guard-check-row > input { flex-shrink: 0; margin: 0; }\n:where(.ekdp-guard-panel) .guard-audit-row { display: flex; flex-direction: column; gap: 2px; padding: 9px 0; border-radius: 0; background: transparent; font-size: 11.5px; }\n:where(.ekdp-guard-panel) .guard-audit-row + .guard-audit-row { border-top: 1px solid var(--ekdp-line); }\n:where(.ekdp-guard-panel) .guard-audit-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }\n:where(.ekdp-guard-panel) .guard-audit-msg { color: var(--ekdp-text); word-break: break-word; }\n:where(.ekdp-guard-panel) .guard-muted-bar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; padding: 7px 10px; border-radius: 10px; background: var(--ekdp-surface); font-size: 11.5px; color: var(--ekdp-text-muted); }\n.ekdp-guard-banner { all: initial; position: fixed; top: 52px; right: 16px; z-index: 9100; max-width: min(440px, calc(100vw - 32px)); pointer-events: auto; color-scheme: light; font: 12.5px/1.45 var(--ekdp-font-ui); color: var(--ekdp-text); }\n.ekdp-guard-banner:is([data-ekdp-scheme="dark"], [data-color-scheme="dark"]) { color-scheme: dark; }\n:where(.ekdp-guard-banner) * { box-sizing: border-box; }\n:where(.ekdp-guard-banner) .guard-banner { display: flex; flex-direction: column; gap: 7px; padding: 9px 11px; border-radius: 8px; border: 1px solid color-mix(in srgb, var(--ekdp-danger) 48%, var(--ekdp-border)); border-color: color-mix(in srgb, var(--ekdp-danger) 42%, var(--ekdp-line)); background: var(--ekdp-bg); color: var(--ekdp-text); box-shadow: 0 6px 20px rgba(0, 0, 0, 0.16); -webkit-app-region: no-drag; }\n:where(.ekdp-guard-banner) .guard-banner-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }\n:where(.ekdp-guard-banner) .guard-banner-head { display: flex; align-items: center; gap: 6px; min-width: 0; font-weight: 600; font-size: 12.5px; }\n:where(.ekdp-guard-banner) .guard-banner-dot { width: 8px; height: 8px; border-radius: 999px; background: var(--ekdp-danger); flex-shrink: 0; }\n:where(.ekdp-guard-banner) .guard-banner-title { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n:where(.ekdp-guard-banner) .guard-banner-pager { display: inline-flex; align-items: center; gap: 2px; padding: 0 3px; border-radius: 999px; background: color-mix(in srgb, var(--ekdp-danger) 12%, transparent); color: var(--ekdp-danger); flex-shrink: 0; }\n:where(.ekdp-guard-banner) .guard-banner-page-btn { display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; border: 0; border-radius: 999px; background: transparent; color: inherit; font-size: 12px; line-height: 1; padding: 0; }\n:where(.ekdp-guard-banner) .guard-banner-page-btn:hover { background: color-mix(in srgb, var(--ekdp-danger) 18%, transparent); }\n:where(.ekdp-guard-banner) .guard-banner-count { padding: 0 3px; font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums; flex-shrink: 0; }\n:where(.ekdp-guard-banner) .guard-banner-sub { margin: 0; font-size: 11.5px; color: var(--ekdp-text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n:where(.ekdp-guard-banner) .guard-banner-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }\n:where(.ekdp-guard-banner) button { -webkit-app-region: no-drag; font-family: inherit; cursor: pointer; }\n:where(.ekdp-guard-banner) button:focus-visible { outline: 2px solid var(--ekdp-accent); outline-offset: 1px; }\n:where(.ekdp-guard-banner) .guard-b-btn { display: inline-flex; align-items: center; justify-content: center; height: 26px; padding: 0 10px; border: 1px solid transparent; border-radius: 8px; font-size: 12px; font-weight: 500; white-space: nowrap; transition: background 120ms ease, opacity 120ms ease; }\n:where(.ekdp-guard-banner) .guard-b-btn:where(:not(.is-primary,.is-danger,.is-ghost)):hover:not(:disabled) { background: color-mix(in srgb, var(--ekdp-text) 10%, var(--ekdp-hover)); }\n:where(.ekdp-guard-banner) .guard-b-btn:disabled { opacity: 0.5; cursor: not-allowed; }\n:where(.ekdp-guard-banner) .guard-b-btn.is-danger { border-color: var(--ekdp-danger); }\n:where(.ekdp-guard-banner) .guard-b-btn.is-danger:hover:not(:disabled) { filter: brightness(0.94); }\n:where(.ekdp-guard-banner) .guard-b-close { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; border: 0; border-radius: var(--ekdp-radius-sm); background: transparent; color: var(--ekdp-text-muted); flex-shrink: 0; }\n:where(.ekdp-guard-banner) .guard-b-close:hover { background: var(--ekdp-hover); color: var(--ekdp-text); }\n\n:where(.ekdp-guard-panel) .guard-head-left { flex: 1 1 auto; }\n:where(.ekdp-guard-panel) .guard-intro { margin: 0; padding: 8px 14px; color: var(--ekdp-text-secondary); font-size: 12px; }\n:where(.ekdp-guard-panel) .guard-card[hidden] { display: none; }\n:where(.ekdp-guard-panel) .guard-status-pill { flex-shrink: 0; }\n:where(.ekdp-guard-panel) .guard-head { flex-wrap: wrap; }\n:where(.ekdp-guard-panel) .guard-body > * { flex: 0 0 auto; }\n';

// plugins/build/shared/dom.js
function observeTheme(ctx, root, applyScheme = () => {
}) {
  const applyTheme = (theme) => {
    const scheme = theme?.scheme === "dark" ? "dark" : "light";
    root.dataset.ekdpScheme = scheme;
    root.dataset.colorScheme = scheme;
    applyScheme(scheme);
  };
  applyTheme(ctx.ui?.theme?.());
  const themeSub = ctx.ui?.onThemeChange?.(applyTheme);
  return () => themeSub?.dispose?.();
}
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

// plugins/guard-src/src/ui/dom.js
var ICONS = Object.freeze({
  shield: ["M12 3l7 3v5c0 4.5-2.9 8.4-7 10-4.1-1.6-7-5.5-7-10V6l7-3Z"],
  refresh: [
    "M20 11a8 8 0 0 0-14.5-4.6L4 8",
    "M4 4v4h4",
    "M4 13a8 8 0 0 0 14.5 4.6L20 16",
    "M20 20v-4h-4"
  ],
  alert: [
    "M10.3 3.9 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z",
    "M12 9v4",
    "M12 17h.01"
  ],
  stop: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z", "M9 9h6v6H9z"],
  open: ["M14 5h5v5", "M10 14 19 5", "M19 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"],
  close: ["M18 6 6 18", "M6 6l12 12"],
  check: ["M20 6 9 17l-5-5"],
  clock: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z", "M12 6v6l4 2"],
  sliders: ["M4 6h16", "M4 12h16", "M4 18h16", "M8 4v4", "M16 10v4", "M10 16v4"]
});
var SHARED_CLASSES = {
  "guard-title": "ekdp-p-title",
  "guard-btn": "ekdp-p-btn ekdp-p-btn-sm",
  "guard-empty": "ekdp-p-empty",
  "guard-card": "ekdp-p-card",
  "guard-badge": "ekdp-kit-badge",
  "guard-b-btn": "ekdp-p-btn ekdp-p-btn-sm"
};
var surfaceClasses2 = (value) => surfaceClasses(SHARED_CLASSES, value);
function el(doc, tag, attrs = {}, children = []) {
  const node = doc.createElement(tag);
  for (const [key2, val] of Object.entries(attrs || {})) {
    if (val === void 0 || val === null || val === false) continue;
    if (key2 === "class") {
      node.className = surfaceClasses2(val);
    } else if (key2 === "text") {
      node.textContent = String(val);
    } else if (key2 === "value" && "value" in node) {
      node.value = String(val);
    } else if (key2 === "checked" && "checked" in node) {
      node.checked = Boolean(val);
    } else if (key2 === "disabled") {
      node.disabled = Boolean(val);
    } else if (key2 === "open" && tag === "details") {
      node.open = Boolean(val);
    } else if (key2.startsWith("on") && typeof val === "function") {
      bindViewEvent(node, key2.slice(2).toLowerCase(), val);
    } else {
      node.setAttribute(key2, val === true ? "" : String(val));
    }
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === void 0 || child === null || child === false) continue;
    if (typeof child === "string" || typeof child === "number") {
      node.append(doc.createTextNode(String(child)));
    } else {
      node.append(child);
    }
  }
  return node;
}
function createSvg(doc, paths, size = 15) {
  return drawIcon(doc, paths, size);
}

// plugins/guard-src/src/ui/onboarding.js
var GUARD_INTRO = "后台帮你在聊天里盯防：反复报错打转、确认卡住不动、或缓存突然掉太多时再提醒你。";
function guardEmptyTitle(state) {
  if (state.scanError) return "部分会话暂未读到";
  if (state.scanning) return "正在体检当前任务";
  if (!state.lastScanAt) return "等待首次体检";
  if (!state.runningTasks.some((task) => task.active) && !state.inspectedSessions.some((session) => session.busy)) return "暂无运行任务";
  return "体检正常";
}

// plugins/guard-src/src/ui/panel.js
function summarizeScanError(scanError) {
  const raw = typeof scanError === "string" ? scanError : "";
  if (/^巡检失败/.test(raw)) return "本次检查未完成，请稍后重试。";
  const labels = [];
  if (/会话列表|sessions\.list/i.test(raw)) labels.push("会话列表");
  if (/对话|历史|sessions\.(?:view|history)/i.test(raw)) labels.push("对话内容");
  if (/任务|tasks\.list/i.test(raw)) labels.push("后台任务");
  if (/缓存|cache\./i.test(raw)) labels.push("缓存数据");
  if (labels.length === 0) return "部分数据暂时未获取，请稍后重试。";
  const unique = [...new Set(labels)];
  return `${unique.slice(0, 2).join("、")}${unique.length > 2 ? "等" : ""}暂时未获取，请稍后重试。`;
}
function createGuardPanel({
  ctx,
  state,
  panelRenderers,
  setPanelRoot,
  getVisibleAlerts,
  getMutedCount,
  runScan,
  auditLimit,
  abortSessionTurn,
  stopTaskAction,
  openSession,
  dismissAlert,
  snoozeTaskAlert,
  toggleBanner,
  toggleCockpitLink,
  restoreMutedAlerts,
  persistAuditLog,
  notifyUI
}) {
  function renderAlertCard(doc, alert) {
    const busy = state.busyKeys.has(alert.id);
    const isHigh = alert.severity === "high";
    const kindLabel = alert.kind === "TOOL_LOOP" ? "工具连续失败" : alert.kind === "TASK_STALLED" ? alert.label : "缓存命中下降";
    const top = el(doc, "div", { class: "guard-card-top" }, [
      el(doc, "div", { class: "guard-card-badges" }, [
        el(doc, "span", {
          class: `guard-badge ${isHigh ? "is-high" : "is-warning"}`,
          text: isHigh ? "已确认异常" : "关注"
        }),
        el(doc, "span", { class: "guard-badge is-neutral", text: kindLabel })
      ]),
      el(doc, "span", { class: "guard-card-time", text: formatClock(alert.at) })
    ]);
    const bodyNodes = [];
    const actionNodes = [];
    if (alert.kind === "TOOL_LOOP") {
      bodyNodes.push(
        el(doc, "div", { class: "guard-card-title", text: `${alert.toolName} 连续失败 ${alert.failCount} 次` }),
        el(doc, "dl", { class: "guard-kv" }, [
          el(doc, "dt", { text: "所属会话" }),
          el(doc, "dd", { text: alert.sessionTitle }),
          el(doc, "dt", { text: "失败次数" }),
          el(doc, "dd", { text: `${alert.failCount} 次（阈值 ${alert.threshold} 次）` })
        ]),
        el(doc, "div", { class: "guard-summary-box", text: alert.summary })
      );
      actionNodes.push(
        el(doc, "button", {
          type: "button",
          class: "guard-btn is-ghost",
          disabled: busy,
          onClick: () => {
            void abortSessionTurn(alert);
          }
        }, [createSvg(doc, ICONS.stop, 13), busy ? "中止中…" : "中止当前回合"]),
        el(doc, "button", {
          type: "button",
          class: "guard-btn",
          onClick: () => {
            void openSession(alert.sessionId);
          }
        }, [createSvg(doc, ICONS.open, 13), taskActionLabel(alert)]),
        el(doc, "button", {
          type: "button",
          class: "guard-btn is-ghost",
          text: "本轮忽略",
          onClick: () => dismissAlert(alert)
        })
      );
    } else if (alert.kind === "TASK_STALLED") {
      bodyNodes.push(
        el(doc, "div", { class: "guard-card-title", text: alert.title }),
        el(doc, "dl", { class: "guard-kv" }, [
          el(doc, "dt", { text: "任务 ID" }),
          el(doc, "dd", {}, [el(doc, "span", { class: "guard-code", text: alert.taskId })]),
          el(doc, "dt", { text: "所属 Agent" }),
          el(doc, "dd", { text: `${alert.agentId} · ${alert.sessionTitle}` }),
          el(doc, "dt", { text: "持续 / 无进展" }),
          el(doc, "dd", { text: `已运行 ${formatDuration(alert.elapsedMs)}${alert.lastProgressMs ? ` · 静默 ${formatDuration(alert.stalledMs)}` : ""}` }),
          el(doc, "dt", { text: "最后活动" }),
          el(doc, "dd", { text: alert.lastProgressMs ? formatDateTime(alert.lastProgressMs) : "暂未观测到" }),
          el(doc, "dt", { text: "原因和依据" }),
          el(doc, "dd", { text: `${alert.reason} · ${alert.evidenceSource}` }),
          alert.command ? el(doc, "dt", { text: "命令" }) : null,
          alert.command ? el(doc, "dd", {}, [el(doc, "span", { class: "guard-code", text: alert.command })]) : null
        ])
      );
      actionNodes.push(
        ...alert.active && isHigh && alert.reasonCode !== "approval" ? [el(doc, "button", {
          type: "button",
          class: "guard-btn is-ghost",
          disabled: busy,
          onClick: () => {
            void stopTaskAction(alert);
          }
        }, [createSvg(doc, ICONS.stop, 13), busy ? "停止中…" : "停止任务"])] : [],
        el(doc, "button", {
          type: "button",
          class: "guard-btn",
          onClick: () => {
            void openSession(alert.sessionId);
          }
        }, [createSvg(doc, ICONS.open, 13), taskActionLabel(alert)]),
        el(doc, "button", {
          type: "button",
          class: "guard-btn is-ghost",
          text: "延后 15 分钟",
          onClick: () => snoozeTaskAlert(alert)
        })
      );
    } else if (alert.kind === "CACHE_MISS_SPIKE") {
      const tableRows = alert.highMissTurns.map((step) => el(doc, "tr", {}, [
        el(doc, "td", { text: formatClock(step.at) }),
        el(doc, "td", { text: truncateText(step.model, 22) }),
        el(doc, "td", { text: formatTokens(step.totalInput) }),
        el(doc, "td", { text: `${step.missRatePct}%` })
      ]));
      bodyNodes.push(
        el(doc, "div", { class: "guard-card-title", text: `${alert.sessionTitle} · 失效率 ${alert.aggregateMissPct}%` }),
        el(doc, "dl", { class: "guard-kv" }, [
          el(doc, "dt", { text: "异常轮次" }),
          el(doc, "dd", {
            text: `高未命中 ${alert.highMissCount}/${alert.eligibleCount} 轮（连续 ${alert.consecutiveHighMiss} 轮 ≥ ${alert.thresholdPct}%）`
          }),
          el(doc, "dt", { text: "统计基线" }),
          el(doc, "dd", { text: `历史可比回合命中 ${Math.round(alert.baselineHitRate * 100)}% · 当前相对下降 ${alert.relativeDropPct}%` })
        ]),
        tableRows.length > 0 ? el(doc, "div", { class: "guard-turn-wrap" }, [
          el(doc, "table", { class: "guard-turn-table" }, [
            el(doc, "thead", {}, [
              el(doc, "tr", {}, [
                el(doc, "th", { text: "时间" }),
                el(doc, "th", { text: "模型" }),
                el(doc, "th", { text: "输入" }),
                el(doc, "th", { text: "失效率" })
              ])
            ]),
            el(doc, "tbody", {}, tableRows)
          ])
        ]) : null,
        el(doc, "p", { class: "guard-tip", text: alert.advice })
      );
      actionNodes.push(
        el(doc, "button", {
          type: "button",
          class: "guard-btn",
          onClick: () => {
            void openSession(alert.sessionId);
          }
        }, [createSvg(doc, ICONS.open, 13), taskActionLabel(alert)]),
        el(doc, "button", {
          type: "button",
          class: "guard-btn is-ghost",
          text: "本轮忽略",
          onClick: () => dismissAlert(alert)
        })
      );
    }
    return el(doc, "article", { class: `guard-card ${isHigh ? "is-high" : "is-warning"}`, "data-view-key": alert.id, "data-guard-kind": alert.kind }, [
      top,
      ...bodyNodes,
      el(doc, "div", { class: "guard-actions" }, [
        ...actionNodes.filter((button) => !button.classList.contains("is-ghost")),
        ...actionNodes.filter((button) => button.classList.contains("is-ghost"))
      ])
    ]);
  }
  function renderRightPanel(element) {
    setPanelRoot(element);
    const doc = element.ownerDocument || document;
    const host = doc.createElement("div");
    host.style.cssText = "display:flex;flex-direction:column;flex:1 1 auto;min-width:0;min-height:0;height:100%";
    host.classList.add("ekdp-guard-panel");
    const style = doc.createElement("style");
    style.textContent = guard_default;
    const shell = doc.createElement("div");
    shell.className = "guard-shell ekdp-p-root";
    const headEl = doc.createElement("header");
    headEl.className = "guard-head";
    const stripEl = doc.createElement("div");
    stripEl.className = "guard-strip";
    stripEl.setAttribute("role", "tablist");
    stripEl.setAttribute("aria-label", "按提醒类别筛选");
    const bodyEl = doc.createElement("div");
    bodyEl.className = "guard-body";
    const noticeSlot = doc.createElement("div");
    const alertsSection = doc.createElement("section");
    alertsSection.className = "guard-section";
    const alertHeader = doc.createElement("div");
    const alertList = doc.createElement("div");
    alertList.className = "guard-list";
    const alertFooter = doc.createElement("div");
    alertsSection.append(alertHeader, alertList, alertFooter);
    let alertSignatures = /* @__PURE__ */ new Map();
    const intro = el(doc, "p", { class: "guard-intro", text: GUARD_INTRO });
    const inspectedDetails = el(doc, "details", {
      class: "guard-details",
      open: state.detailsOpen.inspected,
      onToggle: (e) => {
        state.detailsOpen.inspected = Boolean(e.currentTarget.open);
      }
    });
    const inspectedSummary = doc.createElement("summary");
    const inspectedBody = doc.createElement("div");
    inspectedBody.className = "guard-details-body";
    inspectedDetails.append(inspectedSummary, inspectedBody);
    const thresholdDetails = el(doc, "details", {
      class: "guard-details",
      open: state.detailsOpen.thresholds,
      onToggle: (e) => {
        state.detailsOpen.thresholds = Boolean(e.currentTarget.open);
      }
    });
    const thresholdSummary = doc.createElement("summary");
    const thresholdBody = doc.createElement("div");
    thresholdBody.className = "guard-details-body";
    thresholdDetails.append(thresholdSummary, thresholdBody);
    const auditDetails = el(doc, "details", {
      class: "guard-details",
      open: state.detailsOpen.audit,
      onToggle: (e) => {
        state.detailsOpen.audit = Boolean(e.currentTarget.open);
      }
    });
    const auditSummary = doc.createElement("summary");
    const auditBody = doc.createElement("div");
    auditBody.className = "guard-details-body";
    auditDetails.append(auditSummary, auditBody);
    bodyEl.append(noticeSlot, alertsSection, inspectedDetails, thresholdDetails, auditDetails);
    shell.append(headEl, intro, stripEl, bodyEl);
    host.append(style, shell);
    element.append(host);
    const stopTheme = observeTheme(ctx, host);
    thresholdSummary.textContent = "提醒设置";
    function renderThresholdsSection() {
      thresholdBody.replaceChildren(
        el(doc, "p", { class: "guard-tip", text: `连续失败 ${state.settings.toolFailThreshold} 次 · 任务静默 ${state.settings.taskStallMinutes} 分钟 · 子代理静默 ${state.settings.subagentStallMinutes} 分钟 · 缓存失效 ${state.settings.cacheMissThresholdPct}%` }),
        el(doc, "label", { class: "guard-check-row" }, [
          el(doc, "span", { text: "卡死或报错打转时在顶部弹出提醒条" }),
          el(doc, "input", {
            type: "checkbox",
            role: "switch",
            class: "ekdp-p-switch",
            checked: state.settings.showFloatingBanner,
            onChange: (e) => {
              void toggleBanner(Boolean(e.target.checked));
            }
          })
        ]),
        el(doc, "label", { class: "guard-check-row" }, [
          el(doc, "span", { text: "任务总览显示时，将紧急提醒同步到「异常」分类" }),
          el(doc, "input", {
            type: "checkbox",
            role: "switch",
            class: "ekdp-p-switch",
            checked: state.settings.linkCockpit,
            onChange: (e) => {
              void toggleCockpitLink(Boolean(e.target.checked));
            }
          })
        ]),
        ...ctx.ui?.openSettings ? [el(doc, "button", {
          type: "button",
          class: "guard-btn is-xs",
          text: "打开插件设置",
          onClick: () => {
            void ctx.ui.openSettings("plugins-ekd");
          }
        })] : []
      );
    }
    function draw({ filterOnly = false } = {}) {
      const visibleAlerts = getVisibleAlerts();
      const mutedCount = getMutedCount();
      const toolCount = visibleAlerts.filter((a) => a.kind === "TOOL_LOOP").length;
      const taskCount = visibleAlerts.filter((a) => a.kind === "TASK_STALLED").length;
      const cacheCount = visibleAlerts.filter((a) => a.kind === "CACHE_MISS_SPIKE").length;
      const highCount = visibleAlerts.filter((alert) => alert.severity === "high").length;
      const concerns = visibleAlerts.length - highCount;
      const filteredAlerts = state.alertFilter ? visibleAlerts.filter((a) => a.kind === state.alertFilter) : visibleAlerts;
      const healthClass = highCount > 0 ? "is-danger" : concerns || state.scanError ? "is-warn" : "";
      const healthLabel = highCount > 0 ? `紧急 ${highCount}` : concerns ? `关注 ${concerns}` : state.scanError ? "检查未完成" : guardEmptyTitle(state);
      if (!filterOnly) reconcileViewChildren(headEl, [
        el(doc, "div", { class: "guard-head-left" }, [
          el(doc, "span", { class: "guard-head-icon" }, [createSvg(doc, ICONS.shield, 17)]),
          el(doc, "div", { class: "guard-title-wrap" }, [
            el(doc, "div", { class: "guard-title-row" }, [
              el(doc, "h2", { class: "guard-title", text: "防卡死提醒" }),
              el(doc, "span", { class: `guard-status-pill ${healthClass}`, role: "status" }, [
                el(doc, "span", { class: `guard-dot ${healthClass}`, "aria-hidden": "true" }),
                healthLabel
              ])
            ]),
            el(doc, "span", {
              class: "guard-meta",
              text: state.lastScanAt ? `上次检查 ${formatClock(state.lastScanAt)}` : "等待首次检查…"
            })
          ])
        ]),
        el(doc, "button", {
          type: "button",
          class: `guard-btn ${state.scanning ? "guard-spin" : ""}`,
          disabled: state.scanning,
          onClick: () => {
            void runScan("manual");
          }
        }, [createSvg(doc, ICONS.refresh, 13), state.scanning ? "体检中…" : "立即体检当前任务"])
      ]);
      const statTabs = [
        { kind: "TOOL_LOOP", label: "反复报错", count: toolCount, tone: toolCount > 0 ? "is-danger" : "" },
        { kind: "TASK_STALLED", label: "任务进展", count: taskCount, tone: taskCount ? "is-warn" : "" },
        { kind: "CACHE_MISS_SPIKE", label: "缓存异常", count: cacheCount, tone: cacheCount > 0 ? "is-warn" : "" }
      ];
      reconcileViewChildren(stripEl, statTabs.map((tab) => {
        const selected = state.alertFilter === tab.kind;
        return el(doc, "button", {
          type: "button",
          role: "tab",
          "data-view-key": tab.kind,
          "aria-selected": selected ? "true" : "false",
          "aria-pressed": selected ? "true" : "false",
          class: `guard-stat ${tab.tone} ${selected ? "is-selected" : ""}`.trim(),
          title: selected ? "再次点击显示全部提醒" : `仅查看「${tab.label}」提醒`,
          onClick: () => {
            state.alertFilter = selected ? "" : tab.kind;
            draw({ filterOnly: true });
          }
        }, [
          el(doc, "span", { class: "guard-stat-label", text: tab.label }),
          el(doc, "span", { class: "guard-stat-value", text: String(tab.count) })
        ]);
      }));
      const noticeNodes = [];
      if (state.notice && !(state.scanError && state.notice.tone === "ok")) {
        noticeNodes.push(
          el(doc, "div", {
            class: `guard-notice ${state.notice.tone === "error" ? "is-error" : "is-ok"}`,
            role: state.notice.tone === "error" ? "alert" : "status",
            text: state.notice.text
          })
        );
      }
      if (state.scanError) {
        noticeNodes.push(
          el(doc, "div", {
            class: "guard-notice is-error",
            role: "alert",
            text: summarizeScanError(state.scanError)
          })
        );
      }
      if (!filterOnly) reconcileViewChildren(noticeSlot, noticeNodes);
      noticeSlot.hidden = noticeNodes.length === 0;
      const filterLabel = statTabs.find((t) => t.kind === state.alertFilter)?.label || "";
      const alertNodes = [
        el(doc, "div", { class: "guard-sec-head" }, [
          el(doc, "h3", { class: "guard-sec-title", text: filterLabel ? `当前提醒 · ${filterLabel}` : "当前提醒" }),
          el(doc, "div", { style: "display:flex;align-items:center;gap:6px" }, [
            filterLabel ? el(doc, "button", {
              type: "button",
              class: "guard-btn is-ghost is-xs",
              text: "显示全部",
              onClick: () => {
                state.alertFilter = "";
                draw({ filterOnly: true });
              }
            }) : null,
            el(doc, "span", {
              class: "guard-sec-sub",
              text: filterLabel ? `${filteredAlerts.length}/${visibleAlerts.length} 项` : `${visibleAlerts.length} 项`
            })
          ])
        ])
      ];
      if (visibleAlerts.length === 0) {
        const hasScanError = Boolean(state.scanError);
        alertNodes.push(
          el(doc, "div", { class: "guard-empty" }, [
            el(doc, "div", { class: "guard-empty-head" }, [
              ...hasScanError ? [] : [createSvg(doc, ICONS.check, 14)],
              hasScanError ? "本次检查未完成" : guardEmptyTitle(state)
            ]),
            el(doc, "p", {
              class: "guard-empty-desc",
              text: hasScanError ? "暂未拿到完整结果，可点击「立即体检当前任务」重试。" : state.lastScanAt ? `已检查 ${state.inspectedSessions.length} 个对话、${state.runningTasks.filter((task) => task.active).length} 个运行中的后台任务。` : "点击「立即体检当前任务」读取最新状态。"
            })
          ])
        );
      } else if (filteredAlerts.length === 0) {
        alertNodes.push(
          el(doc, "div", { class: "guard-empty" }, [
            el(doc, "div", { class: "guard-empty-head" }, [
              createSvg(doc, ICONS.check, 14),
              `没有「${filterLabel}」类提醒`
            ]),
            el(doc, "p", {
              class: "guard-empty-desc",
              text: `其他分类共有 ${visibleAlerts.length} 条提醒，点击上方选中卡片或「显示全部」即可查看。`
            })
          ])
        );
      }
      if (mutedCount > 0) {
        alertNodes.push(
          el(doc, "div", { class: "guard-muted-bar" }, [
            el(doc, "span", { text: `已忽略或延后 ${mutedCount} 条告警` }),
            el(doc, "button", {
              type: "button",
              class: "guard-btn is-ghost is-xs",
              text: "恢复显示",
              onClick: restoreMutedAlerts
            })
          ])
        );
      }
      const [header, ...footer] = alertNodes;
      reconcileViewChildren(alertHeader, [header]);
      reconcileViewChildren(alertFooter, footer);
      if (!filterOnly) {
        const existing = new Map([...alertList.children].map((node) => [node.getAttribute("data-view-key"), node]));
        const signatures = /* @__PURE__ */ new Map();
        const cards = visibleAlerts.map((alert) => {
          const signature = JSON.stringify([alert, state.busyKeys.has(alert.id)]);
          signatures.set(alert.id, signature);
          return signature === alertSignatures.get(alert.id) && existing.has(alert.id) ? existing.get(alert.id) : renderAlertCard(doc, alert);
        });
        reconcileViewChildren(alertList, cards);
        alertSignatures = signatures;
      }
      for (const card of alertList.children) card.hidden = Boolean(state.alertFilter && card.getAttribute("data-guard-kind") !== state.alertFilter);
      if (filterOnly) return;
      inspectedSummary.replaceChildren(
        el(doc, "span", { text: "巡检会话与后台任务" }),
        el(doc, "span", {
          class: "guard-sec-sub",
          text: `${state.inspectedSessions.length} 会话 · ${state.runningTasks.length} 任务`
        })
      );
      const inspectedNodes = [];
      if (state.cacheSummary) {
        inspectedNodes.push(
          el(doc, "div", { class: "guard-cache-bar" }, [
            el(doc, "div", { class: "guard-cache-cell" }, [
              el(doc, "span", { text: "今日缓存命中率" }),
              el(doc, "strong", { text: formatHitRateLabel(state.cacheSummary.today) })
            ]),
            el(doc, "div", { class: "guard-cache-cell" }, [
              el(doc, "span", { text: "近 1 小时命中率" }),
              el(doc, "strong", { text: formatHitRateLabel(state.cacheSummary.hour) })
            ])
          ])
        );
      }
      if (state.inspectedSessions.length === 0) {
        inspectedNodes.push(el(doc, "p", {
          class: "guard-tip",
          text: state.scanError ? "暂未获取到会话列表。" : "暂无可巡检的活跃会话。"
        }));
      } else {
        inspectedNodes.push(
          el(doc, "div", { class: "guard-list" }, state.inspectedSessions.map((s) => {
            const parts = [];
            if (s.busy) parts.push("执行中");
            if (s.coverage === "limited") parts.push("覆盖受限");
            if (s.runningTaskCount > 0) parts.push(`${s.runningTaskCount} 个后台任务`);
            if (s.toolLoopCount > 0) parts.push(`${s.toolLoopName} 连续失败 ${s.toolLoopCount} 次`);
            parts.push(`缓存失效 ${s.cacheMissLabel}`);
            return el(doc, "div", { class: "guard-row" }, [
              el(doc, "div", { class: "guard-row-main" }, [
                el(doc, "div", { class: "guard-row-title", title: s.title }, [
                  s.isActive ? el(doc, "span", { class: "guard-badge is-accent", text: "当前" }) : null,
                  s.isActive ? " " : "",
                  s.title
                ]),
                el(doc, "div", { class: "guard-row-sub", text: parts.join(" · ") })
              ]),
              el(doc, "button", {
                type: "button",
                class: "guard-btn is-xs",
                text: "查看",
                onClick: () => {
                  void openSession(s.sessionId);
                }
              })
            ]);
          }))
        );
      }
      if (state.runningTasks.length > 0) {
        inspectedNodes.push(
          el(doc, "div", { class: "guard-sec-head" }, [
            el(doc, "span", { class: "guard-sec-title", text: "后台任务状态" }),
            el(doc, "span", { class: "guard-sec-sub", text: `${state.runningTasks.length} 个` })
          ]),
          el(doc, "div", { class: "guard-list" }, state.runningTasks.map((task) => {
            return el(doc, "div", { class: "guard-row" }, [
              el(doc, "div", { class: "guard-row-main" }, [
                el(doc, "div", { class: "guard-row-title", text: task.title, title: task.title }),
                el(doc, "div", {
                  class: "guard-row-sub",
                  text: task.terminal && !task.stalled ? `已结束 · ${task.status}` : `${task.label} · 已运行 ${formatDuration(task.elapsedMs)}${task.coverage === "limited" ? " · 覆盖受限" : ""}`
                })
              ]),
              el(doc, "button", {
                type: "button",
                class: "guard-btn is-xs",
                text: task.active ? "查看实时进展" : "打开对话",
                onClick: () => {
                  void openSession(task.sessionId);
                }
              })
            ]);
          }))
        );
      }
      inspectedBody.replaceChildren(...inspectedNodes);
      renderThresholdsSection();
      auditSummary.replaceChildren(
        el(doc, "span", { text: "告警审计记录" }),
        el(doc, "span", { class: "guard-sec-sub", text: `近 ${state.auditLog.length}/${auditLimit} 条` })
      );
      if (state.auditLog.length === 0) {
        auditBody.replaceChildren(el(doc, "p", { class: "guard-tip", text: "暂无告警与处置记录。" }));
      } else {
        auditBody.replaceChildren(
          el(doc, "div", { class: "guard-list" }, state.auditLog.map((item) => el(doc, "div", { class: "guard-audit-row" }, [
            el(doc, "div", { class: "guard-audit-top" }, [
              el(doc, "span", { class: "guard-badge is-neutral", text: item.type || "记录" }),
              el(doc, "span", { class: "guard-card-time", text: formatDateTime(item.at) })
            ]),
            el(doc, "div", { class: "guard-audit-msg", text: item.message }),
            item.sessionTitle ? el(doc, "div", { class: "guard-row-sub", text: item.sessionTitle }) : null
          ]))),
          el(doc, "div", { class: "guard-actions" }, [
            el(doc, "button", {
              type: "button",
              class: "guard-btn is-ghost is-xs",
              text: "清空记录",
              onClick: () => {
                state.auditLog = [];
                void persistAuditLog();
                notifyUI();
              }
            })
          ])
        );
      }
    }
    panelRenderers.add(draw);
    draw();
    return () => {
      panelRenderers.delete(draw);
      setPanelRoot(null, element);
      stopTheme();
      host.remove();
    };
  }
  return renderRightPanel;
}

// plugins/guard-src/src/ui/floating.js
function createGuardFloating({ ctx, state, isDisposed, getPanel, getUnackedHighAlerts, guardAlertSnapshot, cockpitLink, linkedCockpitAlerts, openSession, runScan }) {
  let floatingHandle = null;
  let floatingRender = null;
  function disposeFloatingBanner() {
    if (floatingHandle) {
      const h = floatingHandle;
      floatingHandle = null;
      floatingRender = null;
      try {
        h.dispose();
      } catch {
      }
    }
  }
  function syncFloatingBanner({ link = true } = {}) {
    if (isDisposed()) {
      disposeFloatingBanner();
      return;
    }
    if (link) cockpitLink?.sync(guardAlertSnapshot());
    const highAlerts = getUnackedHighAlerts().filter((alert) => !linkedCockpitAlerts.has(alert.id));
    if (!state.settings.showFloatingBanner || highAlerts.length === 0) {
      disposeFloatingBanner();
      return;
    }
    if (floatingHandle && floatingRender) {
      floatingRender(highAlerts);
      return;
    }
    if (typeof ctx?.ui?.mount !== "function") return;
    floatingHandle = ctx.ui.mount("floating", (container) => {
      const doc = container.ownerDocument || document;
      container.style.pointerEvents = "none";
      const host = doc.createElement("div");
      host.setAttribute("data-ekdp-guard-banner", "true");
      host.classList.add("ekdp-guard-banner");
      const style = doc.createElement("style");
      style.textContent = guard_default;
      const box = doc.createElement("div");
      box.className = "guard-banner";
      box.setAttribute("role", "alert");
      box.setAttribute("aria-live", "assertive");
      host.append(style, box);
      container.append(host);
      const stopTheme = observeTheme(ctx, host);
      const render = (alerts) => {
        if (isDisposed() || !alerts.length) return;
        let activeIdx = alerts.findIndex((item) => item.id === state.bannerSelectedId);
        if (activeIdx < 0) {
          activeIdx = Math.max(0, Math.min(state.bannerIndex || 0, alerts.length - 1));
        }
        const primary = alerts[activeIdx];
        state.bannerIndex = activeIdx;
        state.bannerSelectedId = primary.id;
        const busy = state.busyKeys.has(primary.id);
        const headline = primary.kind === "TOOL_LOOP" ? `反复报错 · ${primary.toolName} (${primary.failCount} 次)` : `后台任务异常 · ${primary.label}`;
        const subtitle = primary.kind === "TOOL_LOOP" ? `${primary.sessionTitle} · ${primary.summary}` : `${primary.sessionTitle} · ${primary.summary}`;
        const pagerNode = alerts.length > 1 ? el(doc, "div", { class: "guard-banner-pager", role: "group", "aria-label": "切换提醒" }, [
          el(doc, "button", {
            type: "button",
            class: "guard-banner-page-btn",
            "aria-label": "上一条提醒",
            title: "上一条提醒",
            text: "‹",
            onClick: () => {
              const nextIdx = (activeIdx - 1 + alerts.length) % alerts.length;
              state.bannerIndex = nextIdx;
              state.bannerSelectedId = alerts[nextIdx].id;
              render(alerts);
            }
          }),
          el(doc, "span", { class: "guard-banner-count", text: `${activeIdx + 1}/${alerts.length}` }),
          el(doc, "button", {
            type: "button",
            class: "guard-banner-page-btn",
            "aria-label": "下一条提醒",
            title: "下一条提醒",
            text: "›",
            onClick: () => {
              const nextIdx = (activeIdx + 1) % alerts.length;
              state.bannerIndex = nextIdx;
              state.bannerSelectedId = alerts[nextIdx].id;
              render(alerts);
            }
          })
        ]) : null;
        const topRow = el(doc, "div", { class: "guard-banner-top" }, [
          el(doc, "div", { class: "guard-banner-head" }, [
            el(doc, "span", { class: "guard-banner-dot", "aria-hidden": "true" }),
            el(doc, "span", { class: "guard-banner-title", text: headline }),
            pagerNode
          ]),
          el(doc, "button", {
            type: "button",
            class: "guard-b-close",
            "aria-label": "忽略当前提醒条",
            title: "忽略这一条提醒（可在右侧「防卡死提醒」面板查看）",
            onClick: () => {
              state.dismissedBannerFingerprints.add(primary.fingerprint);
              state.bannerSelectedId = "";
              syncFloatingBanner();
            }
          }, [createSvg(doc, ICONS.close, 13)])
        ]);
        const subLine = el(doc, "p", { class: "guard-banner-sub", text: subtitle, title: subtitle });
        const actionsRow = el(doc, "div", { class: "guard-banner-actions" }, [
          el(doc, "button", {
            type: "button",
            class: "guard-b-btn is-primary",
            disabled: busy,
            text: taskActionLabel(primary),
            onClick: () => {
              void openSession(primary.sessionId);
            }
          }),
          el(doc, "button", {
            type: "button",
            class: "guard-b-btn",
            text: "查看详情",
            onClick: () => {
              getPanel()?.open?.();
              void runScan("open");
            }
          })
        ]);
        reconcileViewChildren(box, [topRow, subLine, actionsRow]);
      };
      floatingRender = render;
      render(highAlerts);
      return () => {
        stopTheme();
        if (floatingRender === render) floatingRender = null;
        host.remove();
      };
    });
  }
  return { disposeFloatingBanner, syncFloatingBanner };
}

// plugins/guard-src/src/services/cockpit-link.js
var PLUGIN_ID = "kimicode-plus.guard";
var COMMAND_OPEN = "kimicode-plus.guard.open";
var COMMAND_SCAN_NOW = "kimicode-plus.guard.scanNow";
var COMMAND_COCKPIT_ALERTS = "kimicode-plus.cockpit.receiveGuardAlerts";
var COMMAND_GUARD_SNAPSHOT = "kimicode-plus.guard.alertSnapshot";
function reconcileGuardAcknowledgements(linkedIds, alerts, response) {
  const pendingIds = new Set(alerts.map((alert) => alert.id));
  const received = Array.isArray(response?.received) ? new Set(response.received.filter((id) => typeof id === "string" && pendingIds.has(id))) : /* @__PURE__ */ new Set();
  for (const id of [...linkedIds]) {
    if (!pendingIds.has(id) || !received.has(id)) linkedIds.delete(id);
  }
  for (const id of received) linkedIds.add(id);
  return [...received];
}
var COCKPIT_LINK_RETRY_DELAYS = [1e3, 2e3, 4e3];
function createCockpitLink(commands, linkedIds, onChanged) {
  let generation = 0;
  let key2 = "";
  let retryTimer;
  let lastAttempt = 0;
  let stopped = false;
  const deadlines = /* @__PURE__ */ new Set();
  function invoke(snapshot) {
    let started;
    try {
      started = commands.invoke(COMMAND_COCKPIT_ALERTS, snapshot);
    } catch (error) {
      return Promise.reject(error);
    }
    return Promise.resolve(started);
  }
  function attempt(snapshot, current, index) {
    lastAttempt = Date.now();
    let timer;
    const end = new Promise((resolve) => {
      timer = setTimeout(() => resolve(null), 800);
      deadlines.add(timer);
    });
    const probe = typeof commands.list === "function" && snapshot.alerts.length ? (() => {
      return Promise.resolve().then(() => commands.list()).then((list) => Array.isArray(list) && list.some((command) => command?.name === COMMAND_COCKPIT_ALERTS));
    })() : null;
    const request = probe ? probe.then((available) => !stopped && current === generation && available ? invoke(snapshot) : null) : invoke(snapshot);
    void Promise.race([request.catch(() => null), end]).then((result) => {
      clearTimeout(timer);
      deadlines.delete(timer);
      if (stopped || current !== generation) return;
      const accepted = reconcileGuardAcknowledgements(linkedIds, snapshot.alerts, result);
      onChanged();
      if (accepted.length < snapshot.alerts.length && index < COCKPIT_LINK_RETRY_DELAYS.length) {
        retryTimer = setTimeout(() => attempt(snapshot, current, index + 1), COCKPIT_LINK_RETRY_DELAYS[index]);
      }
    });
  }
  return {
    sync(snapshot, { reprobe = false, verify = false } = {}) {
      if (stopped || typeof commands?.invoke !== "function") return;
      const signature = JSON.stringify(snapshot.alerts.map(({ at, stalledMs, sinceMs, lastProgressMs, ...alert }) => alert));
      const shouldRecheck = snapshot.alerts.length && Date.now() - lastAttempt >= 1e4 && (reprobe || verify && linkedIds.size);
      if (signature === key2 && !shouldRecheck) return;
      if (!key2 && !snapshot.alerts.length) return;
      key2 = signature;
      const liveIds = new Set(snapshot.alerts.map((alert) => alert.id));
      for (const id of linkedIds) if (!liveIds.has(id)) linkedIds.delete(id);
      clearTimeout(retryTimer);
      attempt(snapshot, ++generation, 0);
    },
    dispose(snapshot) {
      stopped = true;
      generation += 1;
      clearTimeout(retryTimer);
      for (const deadline of deadlines) clearTimeout(deadline);
      deadlines.clear();
      linkedIds.clear();
      if (key2 && key2 !== "[]") void invoke({ ...snapshot, alerts: [] }).catch(() => {
      });
    }
  };
}

// plugins/guard-src/src/entry/renderer.js
var AUDIT_STORAGE_KEY = "guard.auditLog";
var AUDIT_LIMIT = 20;
async function activate(ctx) {
  let disposed = false;
  const activatedAt = Date.now();
  let taskDeadline = null;
  const toolStreaks = /* @__PURE__ */ new Map();
  const lastActivity = /* @__PURE__ */ new Map();
  let panelRoot;
  const journal = createTaskJournal();
  const taskViews = /* @__PURE__ */ new Map();
  const pendingCacheScopes = /* @__PURE__ */ new Set();
  let pollTimer;
  let settingsLoad;
  let settingsRevision = 0;
  let lastFocus = 0;
  const cacheSessions = /* @__PURE__ */ new Set();
  let eventDebounceTimer = null;
  let noticeTimer = null;
  let panelHandle = null;
  const panelRenderers = /* @__PURE__ */ new Set();
  const registeredCommands = [];
  const subscriptions = [];
  const linkedCockpitAlerts = /* @__PURE__ */ new Set();
  const canLinkCockpit = ctx?.plugin?.surface !== "popout" && ctx?.plugin?.surface !== "hud";
  const cockpitLink = canLinkCockpit ? createCockpitLink(ctx.commands, linkedCockpitAlerts, () => syncFloatingBanner({ link: false })) : null;
  const state = {
    settings: { ...DEFAULT_SETTINGS },
    scanning: false,
    lastScanAt: 0,
    scanError: "",
    notice: null,
    activeSessionId: getActiveSessionId(ctx),
    alerts: [],
    inspectedSessions: [],
    runningTasks: [],
    cacheSummary: null,
    auditLog: [],
    busyKeys: /* @__PURE__ */ new Set(),
    dismissedKeys: /* @__PURE__ */ new Set(),
    snoozedTasks: /* @__PURE__ */ new Map(),
    dismissedBannerFingerprints: /* @__PURE__ */ new Set(),
    bannerSelectedId: "",
    bannerIndex: 0,
    alertFilter: "",
    seenAuditFingerprints: /* @__PURE__ */ new Set(),
    taskObservations: /* @__PURE__ */ new Map(),
    detailsOpen: {
      inspected: true,
      thresholds: false,
      audit: false
    }
  };
  function isAlertMuted(alert, nowMs = Date.now()) {
    if (alert.dismissKey && state.dismissedKeys.has(alert.dismissKey)) return true;
    if (alert.snoozeKey) {
      const until = state.snoozedTasks.get(alert.snoozeKey) || 0;
      if (until > nowMs) return true;
      if (until > 0) state.snoozedTasks.delete(alert.snoozeKey);
    }
    return false;
  }
  function getVisibleAlerts(nowMs = Date.now()) {
    return state.alerts.filter((alert) => !isAlertMuted(alert, nowMs)).sort((a, b) => {
      const sevRank = (s) => s === "high" ? 0 : 1;
      const diff = sevRank(a.severity) - sevRank(b.severity);
      if (diff !== 0) return diff;
      return (b.at || 0) - (a.at || 0);
    });
  }
  function getMutedCount(nowMs = Date.now()) {
    return state.alerts.filter((alert) => isAlertMuted(alert, nowMs)).length;
  }
  function getUnackedHighAlerts(nowMs = Date.now()) {
    return getVisibleAlerts(nowMs).filter(
      (alert) => alert.severity === "high" && !state.dismissedBannerFingerprints.has(alert.fingerprint)
    );
  }
  function setNotice(tone, text2, ttlMs = 4500) {
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    state.notice = text2 ? { tone, text: text2 } : null;
    notifyUI();
    if (text2 && ttlMs > 0) {
      noticeTimer = setTimeout(() => {
        noticeTimer = null;
        if (disposed) return;
        state.notice = null;
        notifyUI();
      }, ttlMs);
    }
  }
  async function persistAuditLog() {
    if (disposed || !ctx?.storage?.set) return;
    try {
      await ctx.storage.set(AUDIT_STORAGE_KEY, state.auditLog.slice(0, AUDIT_LIMIT));
    } catch {
    }
  }
  function appendAudit(eventType, message, sessionTitle2 = "") {
    const entry = {
      at: Date.now(),
      type: eventType,
      message: truncateText(message, 180),
      sessionTitle: truncateText(sessionTitle2, 80)
    };
    state.auditLog = [entry, ...state.auditLog].slice(0, AUDIT_LIMIT);
    void persistAuditLog();
  }
  function loadSettingsFromStorage() {
    if (disposed || !ctx?.storage?.get) return Promise.resolve(state.settings);
    if (settingsLoad) return settingsLoad;
    const revision = settingsRevision;
    settingsLoad = Promise.all(SETTING_KEYS.map(async (key2) => {
      try {
        return [key2, await ctx.storage.get(key2)];
      } catch {
        return [key2, state.settings[key2]];
      }
    })).then((entries) => {
      if (!disposed && revision === settingsRevision) state.settings = normalizeSettings(Object.fromEntries(entries));
      return state.settings;
    }).finally(() => {
      settingsLoad = null;
    });
    return settingsLoad;
  }
  async function loadAuditFromStorage() {
    if (!ctx.storage?.get) return;
    try {
      const saved = await ctx.storage.get(AUDIT_STORAGE_KEY);
      if (!disposed && Array.isArray(saved)) {
        state.auditLog = saved.filter((item) => typeof item?.message === "string").slice(0, AUDIT_LIMIT);
      }
    } catch {
    }
  }
  function guardAlertSnapshot() {
    return {
      version: 1,
      source: PLUGIN_ID,
      updatedAt: Date.now(),
      alerts: (state.settings.linkCockpit ? getVisibleAlerts().filter((alert) => !state.dismissedBannerFingerprints.has(alert.fingerprint)).slice(0, 20) : []).map((alert) => ({
        id: alert.id.slice(0, 160),
        sessionId: alert.sessionId.slice(0, 160),
        sessionTitle: truncateText(alert.sessionTitle, 160),
        kind: alert.severity === "warning" ? alert.kind === "TASK_STALLED" ? "TASK_STALL_SUSPECTED" : "CACHE_DROP_NOTICE" : alert.kind,
        level: alert.level,
        severity: alert.severity,
        reasonCode: alert.reasonCode,
        summary: alert.kind === "CACHE_MISS_SPIKE" ? `最新可比较回合的缓存命中相对下降 ${alert.relativeDropPct}%` : truncateText(alert.summary, 200),
        taskId: alert.taskId,
        agentId: alert.agentId,
        interactionId: alert.interactionId,
        stalledMs: alert.stalledMs,
        at: alert.at,
        sinceMs: alert.sinceMs,
        evidenceSource: alert.evidenceSource,
        lastProgressMs: alert.lastProgressMs
      }))
    };
  }
  function notifyUI() {
    if (disposed) return;
    for (const render of panelRenderers) {
      try {
        render();
      } catch {
      }
    }
    syncFloatingBanner();
  }
  function recordAlerts(alerts) {
    for (const alert of alerts) {
      if (state.seenAuditFingerprints.has(alert.fingerprint)) continue;
      state.seenAuditFingerprints.add(alert.fingerprint);
      if (state.seenAuditFingerprints.size > 120) {
        state.seenAuditFingerprints.delete(state.seenAuditFingerprints.values().next().value);
      }
      const [label, message] = {
        TOOL_LOOP: ["工具熔断告警", `工具 ${alert.toolName} 连续失败 ${alert.failCount} 次：${alert.summary}`],
        TASK_STALLED: [alert.level === "suspected_stall" ? "任务进展关注" : "后台任务异常", alert.summary],
        CACHE_MISS_SPIKE: ["缓存异常预警", `近期有效轮次缓存失效率达 ${alert.aggregateMissPct}%（${alert.highMissCount}/${alert.eligibleCount} 轮超阈值）`]
      }[alert.kind];
      appendAudit(label, message, alert.sessionTitle);
    }
  }
  function updateAlerts(kind, sessionId, alerts) {
    state.alerts = state.alerts.filter((alert) => alert.kind !== kind || alert.sessionId !== sessionId).concat(alerts);
    recordAlerts(alerts);
    notifyUI();
  }
  function sessionTitle(id) {
    return state.inspectedSessions.find((session) => session.sessionId === id)?.title || id;
  }
  function inspectTasks(sessionId, title, entry, nowMs) {
    return detectStalledTaskAlerts({
      sessionId,
      sessionTitle: title,
      tasks: [...entry.tasks.values()],
      view: taskViews.get(sessionId),
      stallMinutes: state.settings.taskStallMinutes,
      subagentStallMinutes: state.settings.subagentStallMinutes,
      nowMs,
      taskObservations: state.taskObservations,
      coverage: entry.coverage
    });
  }
  function scheduleTaskDeadline() {
    clearTimeout(taskDeadline);
    taskDeadline = null;
    let nextDelay = Infinity;
    for (const task of state.runningTasks) if (task.nextCheckMs > 0) nextDelay = Math.min(nextDelay, task.nextCheckMs);
    if (!disposed && Number.isFinite(nextDelay)) {
      taskDeadline = setTimeout(() => updateStreamedTasks(), nextDelay);
      taskDeadline?.unref?.();
    }
  }
  function updateStreamedTasks(onlyId) {
    const nowMs = Date.now();
    for (const [sessionId, entry] of journal.sessions) {
      if (onlyId && sessionId !== onlyId) continue;
      const { alerts, inspectedTasks } = inspectTasks(sessionId, sessionTitle(sessionId), entry, nowMs);
      state.runningTasks = state.runningTasks.filter((task) => task.sessionId !== sessionId).concat(inspectedTasks);
      if (entry.coverage === "complete") {
        state.alerts = state.alerts.filter((alert) => alert.kind !== "TASK_STALLED" || alert.sessionId !== sessionId).concat(alerts);
      } else {
        const coveredTaskIds = new Set(inspectedTasks.filter((task) => task.terminal || task.coverage === "complete").map((task) => task.taskId));
        const alertByTaskId = new Map(alerts.map((alert) => [alert.taskId, alert]));
        state.alerts = state.alerts.filter((alert) => {
          if (alert.kind !== "TASK_STALLED" || alert.sessionId !== sessionId) return true;
          if (alertByTaskId.has(alert.taskId)) return false;
          if (coveredTaskIds.has(alert.taskId)) return false;
          if (!entry.tasks.has(alert.taskId) && (entry.listRevisions.has("") || entry.listRevisions.has(alert.agentId || "main"))) return false;
          return true;
        }).concat(alerts);
      }
      recordAlerts(alerts);
    }
    scheduleTaskDeadline();
    notifyUI();
  }
  function scheduleCacheRefresh(sessionId) {
    if (!sessionId || !ctx.core?.request) return;
    boundedAdd(cacheSessions, sessionId, 6);
    if (eventDebounceTimer !== null) return;
    eventDebounceTimer = setTimeout(async () => {
      eventDebounceTimer = null;
      const pending = [...cacheSessions];
      cacheSessions.clear();
      const scope = createScanDeadline(ctx.core);
      pendingCacheScopes.add(scope);
      try {
        await Promise.all(pending.map(async (id) => {
          try {
            const turns = await scope.request("cache.turns", { id, sessionId: id, limit: 12 });
            if (disposed) return;
            const alert = detectCacheMissSpikeAlert({
              sessionId: id,
              sessionTitle: sessionTitle(id),
              turns,
              missThresholdPct: state.settings.cacheMissThresholdPct,
              minInputTokens: state.settings.cacheMinInputTokens
            });
            updateAlerts("CACHE_MISS_SPIKE", id, alert ? [alert] : []);
          } catch {
          }
        }));
      } finally {
        scope.dispose();
        pendingCacheScopes.delete(scope);
      }
    }, state.settings.scanIntervalSeconds * 1e3);
    eventDebounceTimer?.unref?.();
  }
  function handleActivity(event) {
    const id = String(event?.session_id || event?.sessionId || "");
    if (disposed || !id) return;
    const payload = event.payload || {};
    const type = event.type;
    const seq = Number(event._seq ?? event.seq);
    const stream = event._bootId || "";
    const last = lastActivity.get(id);
    if (Number.isFinite(seq)) {
      if (last?.stream === stream && seq <= last.seq) return;
      if (lastActivity.size >= 500 && !last) lastActivity.delete(lastActivity.keys().next().value);
      lastActivity.set(id, { stream, seq });
    }
    const publishedAt = parseTimestampMs(payload.at ?? event.at);
    const taskEvent = ["task.list", "task.updated", "task.ended"].includes(type);
    if (publishedAt > 0 && publishedAt < activatedAt && !taskEvent) return;
    if (journal.apply(id, event)) updateStreamedTasks(id);
    if (taskEvent) return;
    const agentId = String(event.agent_id || event.agentId || "main");
    const boundary = type === "turn.started" || type === "turn.ended" || type === "turns.failed";
    if (!boundary && type !== "tool.call.started" && type !== "tool.result") return;
    const record = toolStreaks.get(id) || { turnId: "", events: [] };
    const turnId = String(event.turn_id || event.turnId || payload.turn_id || payload.turnId || record.turnId);
    if (type !== "turn.started" && turnId && record.turnId && turnId !== record.turnId && agentId === "main") return;
    if (boundary && agentId !== "main") return;
    if (boundary) {
      record.turnId = turnId;
      record.events = [{ kind: "boundary", turnId, at: publishedAt || Date.now() }];
      if (type !== "turn.started") scheduleCacheRefresh(id);
    } else {
      const sample = streamToolEvent(event, turnId, Date.now());
      if (!sample) return;
      const duplicate = sample.id && record.events.findIndex((item) => item.id === sample.id && item.turnId === sample.turnId);
      if (sample.id && duplicate >= 0) {
        if (!record.events[duplicate].inFlight) return;
        record.events.splice(duplicate, 1, sample);
      } else record.events.push(sample);
      record.turnId ||= turnId;
      record.events = record.events.slice(-60);
    }
    toolStreaks.set(id, record);
    if (toolStreaks.size > 100) toolStreaks.delete(toolStreaks.keys().next().value);
    const alert = detectToolLoopAlert({ sessionId: id, sessionTitle: sessionTitle(id), events: record.events, threshold: state.settings.toolFailThreshold });
    updateAlerts("TOOL_LOOP", id, alert ? [alert] : []);
  }
  const { runScan, dispose: disposeScan } = createGuardScanner({
    ctx,
    state,
    isDisposed: () => disposed,
    getPanelRoot: () => panelRoot,
    notifyUI,
    setNotice,
    journal,
    taskViews,
    toolStreaks,
    inspectTasks,
    recordAlerts,
    scheduleTaskDeadline,
    getVisibleAlerts,
    onComplete: () => cockpitLink?.sync(guardAlertSnapshot(), { verify: true })
  });
  const actions = createGuardActions({
    ctx,
    state,
    isDisposed: () => disposed,
    notifyUI,
    appendAudit,
    setNotice,
    runScan,
    linkedCockpitAlerts,
    invalidateSettings: () => {
      settingsRevision += 1;
    }
  });
  const { disposeFloatingBanner, syncFloatingBanner } = createGuardFloating({
    ctx,
    state,
    isDisposed: () => disposed,
    getPanel: () => panelHandle,
    getUnackedHighAlerts,
    guardAlertSnapshot,
    cockpitLink,
    linkedCockpitAlerts,
    openSession: actions.openSession,
    runScan
  });
  const renderRightPanel = createGuardPanel({
    ctx,
    state,
    panelRenderers,
    getVisibleAlerts,
    getMutedCount,
    runScan,
    auditLimit: AUDIT_LIMIT,
    persistAuditLog,
    notifyUI,
    ...actions,
    setPanelRoot(next, previous) {
      if (!previous || panelRoot === previous) panelRoot = next;
    }
  });
  await Promise.all([loadSettingsFromStorage(), loadAuditFromStorage()]);
  if (disposed) return { status: "disposed", dispose() {
  } };
  if (ctx?.rightPanel?.mount) {
    panelHandle = ctx.rightPanel.mount({
      title: "防卡死提醒",
      render: renderRightPanel
    });
    if (ctx?.plugin?.surface === "popout") {
      panelHandle.open?.();
      void runScan("open");
    } else if (ctx?.entry?.add) {
      subscriptions.push(
        ctx.entry.add({
          id: "guard-panel",
          title: "防卡死提醒",
          open: () => {
            panelHandle?.open?.();
            void runScan("entry");
          }
        })
      );
    }
  }
  if (ctx?.commands?.register) {
    try {
      await ctx.commands.register(COMMAND_OPEN, {
        title: "打开防卡死提醒面板",
        run: () => {
          panelHandle?.open?.();
          void runScan("command");
          return { opened: Boolean(panelHandle) };
        }
      });
      registeredCommands.push(COMMAND_OPEN);
    } catch (err) {
      ctx.log?.("warn", `注册命令 ${COMMAND_OPEN} 失败：${errorText(err)}`);
    }
    try {
      await ctx.commands.register(COMMAND_SCAN_NOW, {
        title: "立即检查卡死与报错",
        run: () => runScan("command")
      });
      registeredCommands.push(COMMAND_SCAN_NOW);
    } catch (err) {
      ctx.log?.("warn", `注册命令 ${COMMAND_SCAN_NOW} 失败：${errorText(err)}`);
    }
    if (canLinkCockpit) {
      try {
        await ctx.commands.register(COMMAND_GUARD_SNAPSHOT, {
          title: "获取防卡死提醒摘要",
          run: () => guardAlertSnapshot()
        });
        registeredCommands.push(COMMAND_GUARD_SNAPSHOT);
      } catch (err) {
        ctx.log?.("warn", `注册命令 ${COMMAND_GUARD_SNAPSHOT} 失败：${errorText(err)}`);
      }
    }
  }
  subscriptions.push(safeSubscribe(ctx, "activity", handleActivity));
  const onSettingsChange = () => {
    if (!disposed) void loadSettingsFromStorage().then(() => {
      if (!disposed) updateStreamedTasks();
    });
  };
  const stopSettingsWatch = watchPluginSettings(PLUGIN_ID, onSettingsChange);
  const onFocus = () => {
    if (Date.now() - lastFocus < 1e3) return;
    lastFocus = Date.now();
    onSettingsChange();
    cockpitLink?.sync(guardAlertSnapshot(), { reprobe: true });
  };
  globalThis.addEventListener?.("focus", onFocus);
  if (typeof ctx.core?.request === "function") {
    pollTimer = setInterval(() => {
      void runScan("poll");
    }, 3e4);
    pollTimer?.unref?.();
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    disposeScan();
    for (const scope of pendingCacheScopes) scope.dispose();
    pendingCacheScopes.clear();
    clearInterval(pollTimer);
    cockpitLink?.dispose(guardAlertSnapshot());
    clearTimeout(taskDeadline);
    if (eventDebounceTimer) {
      clearTimeout(eventDebounceTimer);
      eventDebounceTimer = null;
    }
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    globalThis.removeEventListener?.("focus", onFocus);
    stopSettingsWatch();
    journal.sessions.clear();
    taskViews.clear();
    toolStreaks.clear();
    lastActivity.clear();
    cacheSessions.clear();
    for (const sub of subscriptions.splice(0, subscriptions.length)) {
      try {
        sub?.dispose?.();
      } catch {
      }
    }
    disposeFloatingBanner();
    if (panelHandle) {
      const h = panelHandle;
      panelHandle = null;
      try {
        h.dispose();
      } catch {
      }
    }
    for (const cmd of registeredCommands.splice(0, registeredCommands.length)) {
      try {
        void ctx?.commands?.unregister?.(cmd)?.catch?.(() => {
        });
      } catch {
      }
    }
    panelRenderers.clear();
    state.taskObservations.clear();
    state.busyKeys.clear();
  }
  ctx?.onDispose?.(dispose);
  return { status: "active", dispose };
}
export {
  COCKPIT_LINK_RETRY_DELAYS,
  COMMAND_COCKPIT_ALERTS,
  COMMAND_GUARD_SNAPSHOT,
  COMMAND_OPEN,
  COMMAND_SCAN_NOW,
  DEFAULT_SETTINGS,
  PLUGIN_ID,
  SETTING_BOUNDS,
  activate,
  classifyTaskKind,
  createScanDeadline,
  detectCacheMissSpikeAlert,
  detectStalledTaskAlerts,
  detectToolLoopAlert,
  evaluateTaskProgress,
  extractRunningTasks,
  extractSessionLatestTurnMs,
  extractTaskRecords,
  extractToolEvents,
  formatDuration,
  formatTokens,
  isToolCallFailed,
  normalizeSettings,
  parseCacheTurnStep,
  parseTimestampMs,
  reconcileGuardAcknowledgements
};

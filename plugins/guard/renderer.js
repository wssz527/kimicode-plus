export const PLUGIN_ID = "kimicode-plus.guard";
export const COMMAND_OPEN = "kimicode-plus.guard.open";
export const COMMAND_SCAN_NOW = "kimicode-plus.guard.scanNow";
export const COMMAND_COCKPIT_ALERTS = "kimicode-plus.cockpit.receiveGuardAlerts";
export const COMMAND_GUARD_SNAPSHOT = "kimicode-plus.guard.alertSnapshot";

const AUDIT_STORAGE_KEY = "guard.auditLog";
const AUDIT_LIMIT = 20;
const MAX_SCAN_SESSIONS = 6;
const MAX_CACHE_TURN_SESSIONS = 3;
const SNOOZE_DURATION_MS = 15 * 60 * 1000;
const EVENT_DEBOUNCE_MS = 1200;

export const SETTING_BOUNDS = Object.freeze({
  toolFailThreshold: { min: 2, max: 20, fallback: 3 },
  taskStallMinutes: { min: 1, max: 180, fallback: 10 },
  cacheMissThresholdPct: { min: 20, max: 95, fallback: 60 },
  cacheMinInputTokens: { min: 1000, max: 200000, fallback: 8000 },
  scanIntervalSeconds: { min: 5, max: 120, fallback: 12 },
});

export const DEFAULT_SETTINGS = Object.freeze({
  toolFailThreshold: 3,
  taskStallMinutes: 10,
  cacheMissThresholdPct: 60,
  cacheMinInputTokens: 8000,
  scanIntervalSeconds: 12,
  showFloatingBanner: true,
  linkCockpit: true,
});

const SETTING_KEYS = Object.freeze([
  "toolFailThreshold",
  "taskStallMinutes",
  "cacheMissThresholdPct",
  "cacheMinInputTokens",
  "scanIntervalSeconds",
  "showFloatingBanner",
  "linkCockpit",
]);

const FAILED_TOOL_STATUSES = new Set([
  "failed",
  "error",
  "errored",
  "timeout",
  "timed_out",
  "denied",
  "rejected",
  "crashed",
  "exception",
]);

const INFLIGHT_TOOL_STATUSES = new Set([
  "running",
  "pending",
  "in_progress",
  "waiting",
  "started",
  "queued",
  "streaming",
]);

const RUNNING_TASK_STATUSES = new Set([
  "running",
  "in_progress",
  "started",
  "queued",
  "pending",
]);

const TERMINAL_TASK_STATUSES = new Set([
  "completed",
  "done",
  "succeeded",
  "failed",
  "error",
  "stopped",
  "cancelled",
  "canceled",
  "ended",
  "aborted",
  "exited",
]);

const ICONS = Object.freeze({
  shield: ["M12 3l7 3v5c0 4.5-2.9 8.4-7 10-4.1-1.6-7-5.5-7-10V6l7-3Z"],
  refresh: [
    "M20 11a8 8 0 0 0-14.5-4.6L4 8",
    "M4 4v4h4",
    "M4 13a8 8 0 0 0 14.5 4.6L20 16",
    "M20 20v-4h-4",
  ],
  alert: [
    "M10.3 3.9 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z",
    "M12 9v4",
    "M12 17h.01",
  ],
  stop: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z", "M9 9h6v6H9z"],
  open: ["M14 5h5v5", "M10 14 19 5", "M19 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"],
  close: ["M18 6 6 18", "M6 6l12 12"],
  check: ["M20 6 9 17l-5-5"],
  clock: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z", "M12 6v6l4 2"],
  sliders: ["M4 6h16", "M4 12h16", "M4 18h16", "M8 4v4", "M16 10v4", "M10 16v4"],
});

function clampInt(raw, min, max, fallback) {
  const num = typeof raw === "number" ? raw : Number.parseFloat(String(raw ?? "").trim());
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function reconcileGuardAcknowledgements(linkedIds, alerts, response) {
  const pendingIds = new Set(alerts.map(alert => alert.id));
  const received = Array.isArray(response?.received)
    ? new Set(response.received.filter(id => typeof id === "string" && pendingIds.has(id)))
    : new Set();
  for (const id of [...linkedIds]) {
    if (!pendingIds.has(id) || !received.has(id)) linkedIds.delete(id);
  }
  for (const id of received) linkedIds.add(id);
  return [...received];
}

export function normalizeSettings(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  return {
    toolFailThreshold: clampInt(
      src.toolFailThreshold,
      SETTING_BOUNDS.toolFailThreshold.min,
      SETTING_BOUNDS.toolFailThreshold.max,
      SETTING_BOUNDS.toolFailThreshold.fallback,
    ),
    taskStallMinutes: clampInt(
      src.taskStallMinutes,
      SETTING_BOUNDS.taskStallMinutes.min,
      SETTING_BOUNDS.taskStallMinutes.max,
      SETTING_BOUNDS.taskStallMinutes.fallback,
    ),
    cacheMissThresholdPct: clampInt(
      src.cacheMissThresholdPct,
      SETTING_BOUNDS.cacheMissThresholdPct.min,
      SETTING_BOUNDS.cacheMissThresholdPct.max,
      SETTING_BOUNDS.cacheMissThresholdPct.fallback,
    ),
    cacheMinInputTokens: clampInt(
      src.cacheMinInputTokens,
      SETTING_BOUNDS.cacheMinInputTokens.min,
      SETTING_BOUNDS.cacheMinInputTokens.max,
      SETTING_BOUNDS.cacheMinInputTokens.fallback,
    ),
    scanIntervalSeconds: clampInt(
      src.scanIntervalSeconds,
      SETTING_BOUNDS.scanIntervalSeconds.min,
      SETTING_BOUNDS.scanIntervalSeconds.max,
      SETTING_BOUNDS.scanIntervalSeconds.fallback,
    ),
    showFloatingBanner: typeof src.showFloatingBanner === "boolean"
      ? src.showFloatingBanner
      : DEFAULT_SETTINGS.showFloatingBanner,
    linkCockpit: typeof src.linkCockpit === "boolean" ? src.linkCockpit : DEFAULT_SETTINGS.linkCockpit,
  };
}

export function parseTimestampMs(value) {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return value < 1e12 ? value * 1000 : value;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return 0;
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      const n = Number(trimmed);
      if (Number.isFinite(n) && n > 0) return n < 1e12 ? n * 1000 : n;
    }
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) && ms > 0 ? ms : 0;
  }
  return 0;
}

export function formatDuration(ms) {
  const safe = Math.max(0, Number(ms) || 0);
  const totalSec = Math.floor(safe / 1000);
  if (totalSec < 60) return `${totalSec} 秒`;
  const totalMin = Math.floor(totalSec / 60);
  if (totalMin < 60) return `${totalMin} 分钟`;
  const hours = Math.floor(totalMin / 60);
  const remMin = totalMin % 60;
  return remMin > 0 ? `${hours} 小时 ${remMin} 分钟` : `${hours} 小时`;
}

export function formatTokens(n) {
  const num = Number(n);
  if (!Number.isFinite(num) || num < 0) return "--";
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}k`;
  return String(Math.round(num));
}

function formatClock(ts) {
  const ms = parseTimestampMs(ts);
  if (!ms) return "--";
  const d = new Date(ms);
  const pad = v => String(v).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function formatDateTime(ts) {
  const ms = parseTimestampMs(ts);
  if (!ms) return "--";
  const d = new Date(ms);
  const pad = v => String(v).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function truncateText(value, maxLen = 160) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  return text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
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

function normalizedStatus(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function isToolCallFailed(tc, msg = null) {
  const call = tc && typeof tc === "object" ? tc : {};
  if (
    call.isError === true
    || call.is_error === true
    || call.failed === true
    || call.ok === false
    || call.success === false
  ) {
    return true;
  }
  const status = normalizedStatus(call.status || call.outcome || call.state);
  if (FAILED_TOOL_STATUSES.has(status)) return true;
  if (status === "cancelled" || status === "canceled" || status === "aborted") return false;

  if (call.error !== undefined && call.error !== null && call.error !== false && call.error !== "") {
    return true;
  }
  if (typeof call.errorCode === "string" && call.errorCode.trim()) return true;
  if (typeof call.error_code === "string" && call.error_code.trim()) return true;

  if (call.output && typeof call.output === "object") {
    if (call.output.isError === true || call.output.is_error === true || call.output.failed === true) {
      return true;
    }
    if (call.output.error !== undefined && call.output.error !== null && call.output.error !== false && call.output.error !== "") {
      return true;
    }
    const exitCode = finiteNumber(call.output.exitCode, call.output.exit_code);
    if (exitCode !== null && exitCode !== 0) return true;
  }

  if (msg && typeof msg === "object" && normalizedStatus(msg.role) === "tool") {
    if (msg.isError === true || msg.is_error === true) return true;
    if (typeof msg.errorCode === "string" && msg.errorCode.trim()) return true;
    if (msg.error !== undefined && msg.error !== null && msg.error !== false && msg.error !== "") return true;
    if (typeof msg.text === "string" && /^错误[:：]/.test(msg.text.trim())) return true;
  }

  return false;
}

function isToolCallInFlight(tc) {
  const status = normalizedStatus(tc?.status || tc?.outcome || tc?.state);
  return INFLIGHT_TOOL_STATUSES.has(status);
}

function extractToolName(tc, msg = null) {
  const raw =
    tc?.name
    || tc?.toolName
    || tc?.tool_name
    || tc?.tool
    || tc?.function?.name
    || msg?.tool
    || "";
  return String(raw).trim();
}

function extractToolFailureSummary(tc, msg = null) {
  const candidates = [
    stringFromField(tc?.error),
    tc?.output && typeof tc.output === "object"
      ? stringFromField(tc.output.error || tc.output.stderr || tc.output.message || tc.output.detail)
      : "",
    typeof tc?.output === "string" ? tc.output : "",
    stringFromField(msg?.error),
    typeof msg?.text === "string" ? msg.text : "",
    tc?.errorCode || tc?.error_code || msg?.errorCode || "",
    tc?.status || tc?.outcome || "",
  ];
  for (const item of candidates) {
    const clean = truncateText(item, 160);
    if (clean) return clean;
  }
  return "工具调用返回失败";
}

export function extractToolEvents(view, history = null) {
  const events = [];
  const seenIds = new Set();

  function pushToolEvent(tc, msg, fallbackTurnId, indexHint) {
    const name = extractToolName(tc, msg);
    if (!name) return;
    const rawId = String(tc?.id || tc?.call_id || tc?.item_id || msg?.id || "").trim();
    const dedupeKey = rawId ? `${rawId}:${name}` : "";
    if (dedupeKey && seenIds.has(dedupeKey)) return;
    if (dedupeKey) seenIds.add(dedupeKey);

    const failed = isToolCallFailed(tc, msg);
    const inFlight = !failed && isToolCallInFlight(tc);
    const at = tc?.endedAt || tc?.ended_at || tc?.startedAt || tc?.started_at || msg?.at || msg?.created_at || "";
    events.push({
      kind: "tool",
      id: rawId || `tool-${indexHint}`,
      turnId: String(msg?.turnId || msg?.turn_id || fallbackTurnId || "").trim(),
      name,
      failed,
      inFlight,
      status: normalizedStatus(tc?.status || tc?.outcome || tc?.state) || (failed ? "failed" : "completed"),
      summary: failed ? extractToolFailureSummary(tc, msg) : "",
      at,
    });
  }

  const messages = Array.isArray(view?.messages) && view.messages.length > 0
    ? view.messages
    : (Array.isArray(history?.messages) ? history.messages : []);

  for (let i = 0; i < messages.length; i += 1) {
    const msg = messages[i];
    if (!msg || typeof msg !== "object") continue;
    const role = normalizedStatus(msg.role);
    if (role === "user") {
      events.push({ kind: "boundary", turnId: String(msg.turnId || msg.turn_id || "").trim() });
      continue;
    }
    const calls = Array.isArray(msg.toolCalls)
      ? msg.toolCalls
      : (Array.isArray(msg.tool_calls) ? msg.tool_calls : []);
    if (calls.length > 0) {
      for (let j = 0; j < calls.length; j += 1) {
        pushToolEvent(calls[j], msg, msg.turnId || msg.turn_id, `${i}-${j}`);
      }
    } else if (role === "tool" || msg.tool) {
      pushToolEvent(msg, msg, msg.turnId || msg.turn_id, `${i}`);
    }
  }

  const hasToolFromMessages = events.some(item => item.kind === "tool");
  const turns = Array.isArray(view?.turns) ? view.turns : [];
  if (!hasToolFromMessages && turns.length > 0) {
    for (let tIdx = 0; tIdx < turns.length; tIdx += 1) {
      const turn = turns[tIdx];
      if (!turn || typeof turn !== "object") continue;
      const turnId = String(turn.turn_id || turn.turnId || `turn-${tIdx}`).trim();
      events.push({ kind: "boundary", turnId });

      const items = Array.isArray(turn.items) ? turn.items : [];
      for (let iIdx = 0; iIdx < items.length; iIdx += 1) {
        const item = items[iIdx];
        if (!item || typeof item !== "object") continue;
        if (item.type === "user_message") {
          events.push({ kind: "boundary", turnId });
          continue;
        }
        const nested = Array.isArray(item.toolCalls)
          ? item.toolCalls
          : (Array.isArray(item.tool_calls) ? item.tool_calls : []);
        if (nested.length > 0) {
          for (let cIdx = 0; cIdx < nested.length; cIdx += 1) {
            pushToolEvent(nested[cIdx], item, turnId, `t${tIdx}-i${iIdx}-c${cIdx}`);
          }
        } else if (item.type === "tool_call") {
          pushToolEvent(item, item, turnId, `t${tIdx}-i${iIdx}`);
        }
      }

      const turnCalls = Array.isArray(turn.toolCalls)
        ? turn.toolCalls
        : (Array.isArray(turn.tool_calls) ? turn.tool_calls : []);
      for (let cIdx = 0; cIdx < turnCalls.length; cIdx += 1) {
        pushToolEvent(turnCalls[cIdx], null, turnId, `t${tIdx}-tc${cIdx}`);
      }

      const steps = Array.isArray(turn.steps) ? turn.steps : [];
      for (let sIdx = 0; sIdx < steps.length; sIdx += 1) {
        const step = steps[sIdx];
        if (!step || typeof step !== "object") continue;
        const stepCalls = Array.isArray(step.toolCalls)
          ? step.toolCalls
          : (Array.isArray(step.tool_calls) ? step.tool_calls : []);
        for (let cIdx = 0; cIdx < stepCalls.length; cIdx += 1) {
          pushToolEvent(stepCalls[cIdx], null, turnId, `t${tIdx}-s${sIdx}-c${cIdx}`);
        }
      }
    }
  }

  return events;
}

export function detectToolLoopAlert({
  sessionId,
  sessionTitle = "",
  view = null,
  history = null,
  threshold = DEFAULT_SETTINGS.toolFailThreshold,
  nowMs = Date.now(),
}) {
  if (!sessionId) return null;
  const events = extractToolEvents(view, history);
  if (events.length === 0) return null;

  let targetTool = "";
  let streak = [];
  let inFlightSameTool = false;

  for (let i = events.length - 1; i >= 0; i -= 1) {
    const ev = events[i];
    if (ev.kind === "boundary") break;
    if (ev.kind !== "tool") continue;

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
    sessionId,
    sessionTitle: sessionLabel,
    toolName: targetTool,
    failCount: streak.length,
    threshold,
    summary: latest.summary || "工具连续调用失败",
    at: parseTimestampMs(latest.at) || nowMs,
    dismissKey: `tool_loop:${sessionId}:${targetTool}:${turnAnchor}`,
    fingerprint: `tool_loop:${sessionId}:${targetTool}:${turnAnchor}:${streak.length}`,
  };
}

export function extractRunningTasks(tasksResponse, view = null) {
  const merged = new Map();
  const detachedById = new Map();

  function addRaw(rawList) {
    if (!Array.isArray(rawList)) return;
    for (const raw of rawList) {
      if (!raw || typeof raw !== "object") continue;
      const taskId = String(raw.task_id || raw.taskId || raw.id || "").trim();
      if (!taskId) continue;
      if (typeof raw.detached === "boolean") detachedById.set(taskId, raw.detached);
      const status = normalizedStatus(raw.status);
      const ended = Boolean(raw.ended_at || raw.endedAt);
      if (ended || (status && TERMINAL_TASK_STATUSES.has(status))) continue;
      if (status && !RUNNING_TASK_STATUSES.has(status)) continue;

      const existing = merged.get(taskId);
      const next = {
        taskId,
        agentId: String(raw.agent_id || raw.agentId || existing?.agentId || "main").trim() || "main",
        status: status || existing?.status || "running",
        phase: String(raw.phase || existing?.phase || "").trim(),
        kind: String(raw.kind || existing?.kind || "").trim(),
        command: String(raw.command || existing?.command || "").trim(),
        title: String(raw.title || raw.description || existing?.title || "").trim(),
        resultSummary: String(raw.result_summary || raw.resultSummary || existing?.resultSummary || "").trim(),
        error: String(raw.error || existing?.error || "").trim(),
        startedAt: raw.started_at || raw.startedAt || raw.created_at || raw.createdAt || existing?.startedAt || "",
        updatedAt:
          raw.updated_at
          || raw.updatedAt
          || raw.last_output_at
          || raw.lastOutputAt
          || raw.last_activity_at
          || raw.lastActivityAt
          || existing?.updatedAt
          || "",
      };
      merged.set(taskId, next);
    }
  }

  if (Array.isArray(tasksResponse)) {
    addRaw(tasksResponse);
  } else if (tasksResponse && typeof tasksResponse === "object") {
    addRaw(tasksResponse.items);
    addRaw(tasksResponse.tasks);
  }
  addRaw(view?.tasks);

  return [...merged.values()].filter(task => detachedById.get(task.taskId) !== false);
}

export function extractSessionLatestTurnMs(view) {
  if (!view || typeof view !== "object") return 0;
  let latest = parseTimestampMs(view.session?.updated_at || view.session?.updatedAt);

  const turns = Array.isArray(view.turns) ? view.turns : [];
  for (const turn of turns) {
    if (!turn || typeof turn !== "object") continue;
    latest = Math.max(
      latest,
      parseTimestampMs(turn.ended_at || turn.endedAt),
      parseTimestampMs(turn.started_at || turn.startedAt),
    );
    const steps = Array.isArray(turn.steps) ? turn.steps : [];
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
  sessionId,
  sessionTitle = "",
  tasks = [],
  view = null,
  stallMinutes = DEFAULT_SETTINGS.taskStallMinutes,
  nowMs = Date.now(),
  taskObservations = null,
}) {
  if (!sessionId || !Array.isArray(tasks) || tasks.length === 0) return { alerts: [], inspectedTasks: [] };

  const thresholdMs = Math.max(1, stallMinutes) * 60 * 1000;
  const sessionLatestTurnMs = extractSessionLatestTurnMs(view);
  const sessionLabel = sessionTitle || view?.session?.title || sessionId;
  const alerts = [];
  const inspectedTasks = [];

  for (const task of tasks) {
    const obsKey = `${sessionId}:${task.taskId}`;
    const sig = `${task.status}|${task.phase}|${task.resultSummary}|${task.error}`;
    let observedChangedMs = 0;
    let firstSeenMs = nowMs;

    if (taskObservations instanceof Map) {
      const prev = taskObservations.get(obsKey);
      if (!prev) {
        taskObservations.set(obsKey, { sig, firstSeenMs: nowMs, changedAtMs: 0 });
      } else {
        firstSeenMs = prev.firstSeenMs;
        if (prev.sig !== sig) {
          prev.sig = sig;
          prev.changedAtMs = nowMs;
        }
        observedChangedMs = prev.changedAtMs;
      }
    }

    const startedMs = parseTimestampMs(task.startedAt);
    const updatedMs = parseTimestampMs(task.updatedAt);

    let lastProgressMs = 0;
    if (updatedMs > 0) {
      lastProgressMs = Math.max(startedMs, updatedMs, observedChangedMs);
    } else if (observedChangedMs > 0) {
      lastProgressMs = Math.max(startedMs, observedChangedMs);
    } else if (startedMs > 0) {
      lastProgressMs = sessionLatestTurnMs >= startedMs && sessionLatestTurnMs <= nowMs
        ? sessionLatestTurnMs
        : startedMs;
    } else if (sessionLatestTurnMs > 0) {
      lastProgressMs = sessionLatestTurnMs;
    } else {
      lastProgressMs = firstSeenMs;
    }

    const stalledMs = Math.max(0, nowMs - lastProgressMs);
    const elapsedMs = startedMs > 0 ? Math.max(0, nowMs - startedMs) : stalledMs;
    const displayTitle = truncateText(task.title || task.command || task.kind || task.taskId, 120);
    const stalled = stalledMs >= thresholdMs;

    inspectedTasks.push({
      sessionId,
      sessionTitle: sessionLabel,
      taskId: task.taskId,
      agentId: task.agentId || "main",
      title: displayTitle,
      command: truncateText(task.command, 140),
      status: task.status || "running",
      phase: task.phase || "",
      elapsedMs,
      stalledMs,
      stalled,
    });

    if (stalled) {
      alerts.push({
        id: `task_stalled:${sessionId}:${task.taskId}`,
        kind: "TASK_STALLED",
        severity: "high",
        sessionId,
        sessionTitle: sessionLabel,
        taskId: task.taskId,
        agentId: task.agentId || "main",
        title: displayTitle,
        command: truncateText(task.command, 140),
        elapsedMs,
        stalledMs,
        thresholdMinutes: stallMinutes,
        at: nowMs,
        snoozeKey: `${sessionId}:${task.taskId}`,
        fingerprint: `task_stalled:${sessionId}:${task.taskId}`,
      });
    }
  }

  return { alerts, inspectedTasks };
}

export function parseCacheTurnStep(step) {
  if (!step || typeof step !== "object") return null;
  const reported = String(step.reported ?? step.Reported ?? "").trim().toUpperCase();
  if (reported === "NOT_REPORTED" || reported === "NO_SAMPLES") return null;

  const cacheRead = finiteNumber(
    step.inputCacheRead,
    step.cache_read_input_tokens,
    step.cacheReadInputTokens,
    step.cacheRead,
    step.cache_read,
  );
  const cacheCreation = finiteNumber(
    step.inputCacheCreation,
    step.cache_creation_input_tokens,
    step.cacheCreationInputTokens,
    step.cacheCreation,
    step.cache_creation,
  );
  const inputOther = finiteNumber(step.inputOther, step.input_other);
  const rawInputTokens = finiteNumber(
    step.input_tokens,
    step.inputTokens,
    step.totalInput,
    step.total_input,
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
  const missRatePct = Math.round((1 - hitRate) * 1000) / 10;

  return {
    stepId: String(step.stepId || step.step_id || step.turnId || step.turn_id || step.at || ""),
    turnId: String(step.turnId || step.turn_id || ""),
    model: String(step.model || "").trim() || "未知模型",
    at: step.at || step.time || step.timestamp || "",
    totalInput,
    cacheRead: effectiveCacheRead,
    hitRate,
    missRatePct,
  };
}

export function detectCacheMissSpikeAlert({
  sessionId,
  sessionTitle = "",
  turns = [],
  sessionRow = null,
  missThresholdPct = DEFAULT_SETTINGS.cacheMissThresholdPct,
  minInputTokens = DEFAULT_SETTINGS.cacheMinInputTokens,
  nowMs = Date.now(),
}) {
  if (!sessionId) return null;
  const rawList = Array.isArray(turns) ? turns : [];
  const groupedByTurn = new Map();
  const groupedOrder = [];

  let idx = 0;
  for (const raw of rawList) {
    const stepIndex = idx++;
    const parsed = parseCacheTurnStep(raw);
    if (!parsed) continue;
    const key = parsed.turnId ? `turn:${parsed.turnId}` : `step:${groupedOrder.length}:${parsed.stepId}`;
    const stepMs = parseTimestampMs(parsed.at);
    let bucket = groupedByTurn.get(key);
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
        stepCount: 0,
      };
      groupedByTurn.set(key, bucket);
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
    const missRatePct = Math.round((1 - hitRate) * 1000) / 10;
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
      missRatePct,
    });
  }

  eligible.sort((a, b) => {
    if (a.lastAtMs > 0 && b.lastAtMs > 0 && a.lastAtMs !== b.lastAtMs) {
      return a.lastAtMs - b.lastAtMs;
    }
    return a.lastSeq - b.lastSeq;
  });

  if (eligible.length === 0) return null;

  const highMissTurns = eligible.filter(item => item.missRatePct >= missThresholdPct);
  if (highMissTurns.length === 0) return null;

  let consecutiveHighMiss = 0;
  for (let i = eligible.length - 1; i >= 0; i -= 1) {
    if (eligible[i].missRatePct >= missThresholdPct) {
      consecutiveHighMiss += 1;
    } else {
      break;
    }
  }

  let totalInputSum = 0;
  let totalCacheReadSum = 0;
  for (const item of eligible) {
    totalInputSum += item.totalInput;
    totalCacheReadSum += item.cacheRead;
  }
  const aggregateMissPct = totalInputSum > 0
    ? Math.round((1 - totalCacheReadSum / totalInputSum) * 1000) / 10
    : highMissTurns[highMissTurns.length - 1].missRatePct;

  let rowRecentMissPct = null;
  if (sessionRow?.recent && sessionRow.recent.reported !== "NOT_REPORTED" && sessionRow.recent.reported !== "NO_SAMPLES") {
    const rowHit = finiteNumber(sessionRow.recent.hitRate);
    if (rowHit !== null) {
      const norm = rowHit > 1 && rowHit <= 100 ? rowHit / 100 : rowHit;
      rowRecentMissPct = Math.round((1 - Math.max(0, Math.min(1, norm))) * 1000) / 10;
    }
  }

  const triggered =
    consecutiveHighMiss >= 2
    || highMissTurns.length >= 3
    || (eligible.length >= 2 && aggregateMissPct >= missThresholdPct)
    || (eligible.length === 1 && rowRecentMissPct !== null && rowRecentMissPct >= missThresholdPct);

  if (!triggered) return null;

  const distinctModels = [];
  for (const item of eligible) {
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

  const newestHigh = highMissTurns[highMissTurns.length - 1];
  const anchor = newestHigh.stepId || newestHigh.turnId || String(newestHigh.at || highMissTurns.length);
  const sessionLabel = sessionTitle || sessionRow?.title || sessionId;

  return {
    id: `cache_miss:${sessionId}`,
    kind: "CACHE_MISS_SPIKE",
    severity: "warning",
    sessionId,
    sessionTitle: sessionLabel,
    aggregateMissPct,
    eligibleCount: eligible.length,
    highMissCount: highMissTurns.length,
    consecutiveHighMiss,
    thresholdPct: missThresholdPct,
    minInputTokens,
    distinctModels,
    highMissTurns: highMissTurns.slice(-5).reverse(),
    advice: tips.join(" "),
    at: parseTimestampMs(newestHigh.at) || nowMs,
    dismissKey: `cache_miss:${sessionId}:${anchor}`,
    fingerprint: `cache_miss:${sessionId}:${anchor}:${highMissTurns.length}`,
  };
}

const SHARED_CLASSES = {
  "guard-title": "ekdp-p-title",
  "guard-btn": "ekdp-p-btn ekdp-p-btn-sm",
  "guard-empty": "ekdp-p-empty",
  "guard-card": "ekdp-p-card",
  "guard-badge": "ekdp-kit-badge",
  "guard-b-btn": "ekdp-p-btn ekdp-p-btn-sm",
};

function surfaceClasses(value) {
  const classes = String(value);
  const names = classes.split(/\s+/);
  const shared = names.map(name => Object.hasOwn(SHARED_CLASSES, name) ? SHARED_CLASSES[name] : "").filter(Boolean);
  if (shared.some(name => name.startsWith("ekdp-p-btn "))) {
    if (names.some(name => /(?:^|--|is-)primary$/.test(name))) shared.push("ekdp-p-btn-primary");
    else if (names.some(name => /(?:^|--|is-)danger$/.test(name))) shared.push("ekdp-p-btn-danger");
    else if (names.some(name => /(?:^|--|is-)(?:ghost|quiet)$/.test(name))) shared.push("ekdp-p-btn-ghost");
  }
  return shared.length ? classes + " " + shared.join(" ") : classes;
}

function el(doc, tag, attrs = {}, children = []) {
  const node = doc.createElement(tag);
  for (const [key, val] of Object.entries(attrs || {})) {
    if (val === undefined || val === null || val === false) continue;
    if (key === "class") {
      node.className = surfaceClasses(val);
    } else if (key === "text") {
      node.textContent = String(val);
    } else if (key === "value" && ("value" in node)) {
      node.value = String(val);
    } else if (key === "checked" && ("checked" in node)) {
      node.checked = Boolean(val);
    } else if (key === "disabled") {
      node.disabled = Boolean(val);
    } else if (key === "open" && tag === "details") {
      node.open = Boolean(val);
    } else if (key.startsWith("on") && typeof val === "function") {
      node.addEventListener(key.slice(2).toLowerCase(), val);
    } else {
      node.setAttribute(key, val === true ? "" : String(val));
    }
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === undefined || child === null || child === false) continue;
    if (typeof child === "string" || typeof child === "number") {
      node.append(doc.createTextNode(String(child)));
    } else {
      node.append(child);
    }
  }
  return node;
}

function createSvg(doc, paths, size = 15) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = doc.createElementNS(ns, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.9");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  for (const d of paths) {
    const p = doc.createElementNS(ns, "path");
    p.setAttribute("d", d);
    svg.append(p);
  }
  return svg;
}

function observeHostTheme(ctx, root) {
  const applyTheme = theme => {
    const scheme = theme?.scheme === "dark" ? "dark" : "light";
    root.dataset.ekdpScheme = scheme;
    root.dataset.colorScheme = scheme;
  };
  applyTheme(ctx.ui?.theme?.());
  const themeSub = ctx.ui?.onThemeChange?.(applyTheme);
  return () => themeSub?.dispose?.();
}

const RIGHT_PANEL_CSS = `
.ekdp-guard-panel { display: flex; flex-direction: column; flex: 1 1 auto; min-width: 0; min-height: 0; height: 100%; color-scheme: light; color: var(--ekdp-text); font: 13px/1.5 var(--ekdp-font-ui); }
.ekdp-guard-panel:is([data-ekdp-scheme="dark"], [data-color-scheme="dark"]) { color-scheme: dark; }
:where(.ekdp-guard-panel) * { box-sizing: border-box; }
:where(.ekdp-guard-panel) .guard-shell { display: flex; flex-direction: column; flex: 1 1 auto; min-width: 0; min-height: 0; background: var(--ekdp-bg); -webkit-app-region: no-drag; }
:where(.ekdp-guard-panel) button, :where(.ekdp-guard-panel) input, :where(.ekdp-guard-panel) summary { -webkit-app-region: no-drag; font-family: inherit; }
:where(.ekdp-guard-panel) button:focus-visible, :where(.ekdp-guard-panel) input:focus-visible, :where(.ekdp-guard-panel) summary:focus-visible { outline: 2px solid var(--ekdp-accent); outline-offset: 1px; }
:where(.ekdp-guard-panel) .guard-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 12px 14px 10px; border-bottom: 1px solid var(--ekdp-line); background: var(--ekdp-bg); }
:where(.ekdp-guard-panel) .guard-head-left { display: flex; align-items: center; gap: 8px; min-width: 0; }
:where(.ekdp-guard-panel) .guard-head-icon { display: inline-flex; align-items: center; justify-content: center; color: var(--ekdp-accent); flex-shrink: 0; }
:where(.ekdp-guard-panel) .guard-title-wrap { display: flex; flex-direction: column; min-width: 0; }
:where(.ekdp-guard-panel) .guard-title-row { display: flex; align-items: center; gap: 6px; }
:where(.ekdp-guard-panel) .guard-title { line-height: 1.3; white-space: nowrap; }
:where(.ekdp-guard-panel) .guard-meta { font-size: 11.5px; color: var(--ekdp-text-muted); font-variant-numeric: tabular-nums; }
:where(.ekdp-guard-panel) .guard-dot { width: 8px; height: 8px; border-radius: 999px; flex-shrink: 0; background: var(--ekdp-success); }
:where(.ekdp-guard-panel) .guard-dot.is-warn { background: var(--ekdp-warning); }
:where(.ekdp-guard-panel) .guard-dot.is-danger { background: var(--ekdp-danger); }
:where(.ekdp-guard-panel) .guard-status-pill { display: inline-flex; align-items: center; gap: 5px; padding: 2px 7px; border-radius: 999px; font-size: 11px; font-weight: 500; background: color-mix(in srgb, var(--ekdp-success) 14%, transparent); color: var(--ekdp-success); }
:where(.ekdp-guard-panel) .guard-status-pill.is-warn { background: color-mix(in srgb, var(--ekdp-warning) 15%, transparent); color: var(--ekdp-warning); }
:where(.ekdp-guard-panel) .guard-status-pill.is-danger { background: color-mix(in srgb, var(--ekdp-danger) 15%, transparent); color: var(--ekdp-danger); }
:where(.ekdp-guard-panel) .guard-btn.is-primary { border-color: var(--ekdp-accent); }
:where(.ekdp-guard-panel) .guard-btn.is-primary:hover:not(:disabled) { filter: brightness(0.95); }
:where(.ekdp-guard-panel) .guard-btn.is-danger { border-color: var(--ekdp-danger); }
:where(.ekdp-guard-panel) .guard-btn.is-danger:hover:not(:disabled) { filter: brightness(0.94); }
:where(.ekdp-guard-panel) .guard-btn.is-ghost { border-color: transparent; }
:where(.ekdp-guard-panel) .guard-spin svg { animation: guardSpin 0.9s linear infinite; }
@keyframes guardSpin {
  to { transform: rotate(360deg); }
}
@media (prefers-reduced-motion: reduce) {
  :where(.ekdp-guard-panel) .guard-spin svg { animation: none; }
}
:where(.ekdp-guard-panel) .guard-strip { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; padding: 10px 14px; border-bottom: 1px solid var(--ekdp-line); background: var(--ekdp-bg); }
:where(.ekdp-guard-panel) .guard-stat { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding: 7px 9px; border-radius: 8px; border: 1px solid var(--ekdp-line); background: var(--ekdp-bg-secondary); color: var(--ekdp-text); min-width: 0; text-align: left; cursor: pointer; appearance: none; transition: border-color 120ms ease, background 120ms ease, box-shadow 120ms ease; }
:where(.ekdp-guard-panel) .guard-stat:hover { border-color: color-mix(in srgb, var(--ekdp-accent) 50%, var(--ekdp-line)); background: var(--ekdp-hover); }
:where(.ekdp-guard-panel) .guard-stat.is-danger { border-color: color-mix(in srgb, var(--ekdp-danger) 42%, transparent); background: color-mix(in srgb, var(--ekdp-danger) 9%, transparent); }
:where(.ekdp-guard-panel) .guard-stat.is-warn { border-color: color-mix(in srgb, var(--ekdp-warning) 42%, transparent); background: color-mix(in srgb, var(--ekdp-warning) 9%, transparent); }
:where(.ekdp-guard-panel) .guard-stat.is-selected { border-color: var(--ekdp-accent); box-shadow: inset 0 0 0 1px var(--ekdp-accent); background: color-mix(in srgb, var(--ekdp-accent) 10%, var(--ekdp-bg-secondary)); }
:where(.ekdp-guard-panel) .guard-stat.is-danger.is-selected { border-color: var(--ekdp-danger); box-shadow: inset 0 0 0 1px var(--ekdp-danger); background: color-mix(in srgb, var(--ekdp-danger) 14%, transparent); }
:where(.ekdp-guard-panel) .guard-stat.is-warn.is-selected { border-color: var(--ekdp-warning); box-shadow: inset 0 0 0 1px var(--ekdp-warning); background: color-mix(in srgb, var(--ekdp-warning) 14%, transparent); }
:where(.ekdp-guard-panel) .guard-stat-label { font-size: 11px; color: var(--ekdp-text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
:where(.ekdp-guard-panel) .guard-stat-value { font-size: 16px; font-weight: 600; line-height: 1.25; font-variant-numeric: tabular-nums; }
:where(.ekdp-guard-panel) .guard-stat.is-danger .guard-stat-value { color: var(--ekdp-danger); }
:where(.ekdp-guard-panel) .guard-stat.is-warn .guard-stat-value { color: var(--ekdp-warning); }
:where(.ekdp-guard-panel) .guard-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 12px 14px 18px; display: flex; flex-direction: column; gap: 14px; }
:where(.ekdp-guard-panel) .guard-notice { padding: 8px 10px; border-radius: 8px; border: 1px solid var(--ekdp-line); background: var(--ekdp-bg-secondary); font-size: 12px; color: var(--ekdp-text); display: flex; align-items: center; justify-content: space-between; gap: 8px; }
:where(.ekdp-guard-panel) .guard-notice.is-error { border-color: color-mix(in srgb, var(--ekdp-danger) 40%, transparent); background: color-mix(in srgb, var(--ekdp-danger) 10%, transparent); color: var(--ekdp-danger); }
:where(.ekdp-guard-panel) .guard-notice.is-ok { border-color: color-mix(in srgb, var(--ekdp-success) 38%, transparent); background: color-mix(in srgb, var(--ekdp-success) 10%, transparent); color: var(--ekdp-success); }
:where(.ekdp-guard-panel) .guard-section { display: flex; flex-direction: column; gap: 8px; }
:where(.ekdp-guard-panel) .guard-sec-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
:where(.ekdp-guard-panel) .guard-sec-title { margin: 0; font-size: 12.5px; font-weight: 600; color: var(--ekdp-text); }
:where(.ekdp-guard-panel) .guard-sec-sub { font-size: 11.5px; color: var(--ekdp-text-muted); font-variant-numeric: tabular-nums; }
:where(.ekdp-guard-panel) .guard-empty { padding: 14px 12px; display: flex; flex-direction: column; gap: 4px; }
:where(.ekdp-guard-panel) .guard-empty-head { display: flex; align-items: center; gap: 6px; font-weight: 600; font-size: 12.5px; color: var(--ekdp-success); }
:where(.ekdp-guard-panel) .guard-empty-desc { margin: 0; font-size: 12px; color: var(--ekdp-text-muted); }
:where(.ekdp-guard-panel) .guard-card { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; }
:where(.ekdp-guard-panel) .guard-card.is-high { border-color: color-mix(in srgb, var(--ekdp-danger) 42%, var(--ekdp-line)); }
:where(.ekdp-guard-panel) .guard-card.is-warning { border-color: color-mix(in srgb, var(--ekdp-warning) 42%, var(--ekdp-line)); }
:where(.ekdp-guard-panel) .guard-card-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
:where(.ekdp-guard-panel) .guard-card-badges { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; }
:where(.ekdp-guard-panel) .guard-badge.is-high { background: color-mix(in srgb, var(--ekdp-danger) 15%, transparent); color: var(--ekdp-danger); }
:where(.ekdp-guard-panel) .guard-badge.is-warning { background: color-mix(in srgb, var(--ekdp-warning) 16%, transparent); color: var(--ekdp-warning); }
:where(.ekdp-guard-panel) .guard-badge.is-neutral { background: var(--ekdp-bg-secondary); color: var(--ekdp-text-muted); }
:where(.ekdp-guard-panel) .guard-badge.is-accent { background: color-mix(in srgb, var(--ekdp-accent) 14%, transparent); color: var(--ekdp-accent); }
:where(.ekdp-guard-panel) .guard-card-title { font-size: 13px; font-weight: 600; color: var(--ekdp-text); word-break: break-word; }
:where(.ekdp-guard-panel) .guard-card-time { font-size: 11px; color: var(--ekdp-text-muted); white-space: nowrap; font-variant-numeric: tabular-nums; }
:where(.ekdp-guard-panel) .guard-kv { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 3px 10px; margin: 0; font-size: 12px; }
:where(.ekdp-guard-panel) .guard-kv dt { color: var(--ekdp-text-muted); white-space: nowrap; }
:where(.ekdp-guard-panel) .guard-kv dd { margin: 0; color: var(--ekdp-text); word-break: break-word; font-variant-numeric: tabular-nums; }
:where(.ekdp-guard-panel) .guard-code { font-family: var(--ekdp-font-mono); font-size: 11.5px; padding: 1px 5px; border-radius: var(--ekdp-radius-sm); background: var(--ekdp-bg-secondary); word-break: break-all; }
:where(.ekdp-guard-panel) .guard-summary-box { padding: 6px 8px; border-radius: 6px; background: var(--ekdp-bg-secondary); font-family: var(--ekdp-font-mono); font-size: 11.5px; color: var(--ekdp-text); word-break: break-word; line-height: 1.45; }
:where(.ekdp-guard-panel) .guard-tip { margin: 0; font-size: 11.5px; color: var(--ekdp-text-muted); line-height: 1.45; }
:where(.ekdp-guard-panel) .guard-turn-table { width: 100%; border-collapse: collapse; font-size: 11.5px; font-variant-numeric: tabular-nums; }
:where(.ekdp-guard-panel) .guard-turn-wrap { overflow-x: auto; border: 1px solid var(--ekdp-line); border-radius: 6px; }
:where(.ekdp-guard-panel) .guard-turn-table th, :where(.ekdp-guard-panel) .guard-turn-table td { padding: 5px 7px; text-align: left; border-bottom: 1px solid var(--ekdp-line); white-space: nowrap; }
:where(.ekdp-guard-panel) .guard-turn-table tr:last-child td { border-bottom: 0; }
:where(.ekdp-guard-panel) .guard-turn-table th { color: var(--ekdp-text-muted); font-weight: 500; background: var(--ekdp-bg-secondary); }
:where(.ekdp-guard-panel) .guard-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding-top: 2px; }
:where(.ekdp-guard-panel) .guard-details { border: 1px solid var(--ekdp-line); border-radius: 8px; background: var(--ekdp-surface); overflow: hidden; }
:where(.ekdp-guard-panel) .guard-details > summary { list-style: none; cursor: pointer; padding: 9px 11px; display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12.5px; font-weight: 600; background: var(--ekdp-bg-secondary); user-select: none; }
:where(.ekdp-guard-panel) .guard-details > summary::-webkit-details-marker { display: none; }
:where(.ekdp-guard-panel) .guard-details-body { padding: 10px 11px; display: flex; flex-direction: column; gap: 8px; border-top: 1px solid var(--ekdp-line); }
:where(.ekdp-guard-panel) .guard-list { display: flex; flex-direction: column; gap: 6px; }
:where(.ekdp-guard-panel) .guard-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 7px 9px; border-radius: 6px; background: var(--ekdp-bg-secondary); min-width: 0; }
:where(.ekdp-guard-panel) .guard-row-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 auto; }
:where(.ekdp-guard-panel) .guard-row-title { font-size: 12px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
:where(.ekdp-guard-panel) .guard-row-sub { font-size: 11px; color: var(--ekdp-text-muted); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
:where(.ekdp-guard-panel) .guard-cache-bar { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
:where(.ekdp-guard-panel) .guard-cache-cell { padding: 6px 8px; border-radius: 6px; background: var(--ekdp-bg-secondary); display: flex; flex-direction: column; gap: 1px; }
:where(.ekdp-guard-panel) .guard-cache-cell span { font-size: 11px; color: var(--ekdp-text-muted); }
:where(.ekdp-guard-panel) .guard-cache-cell strong { font-size: 13px; font-variant-numeric: tabular-nums; }
:where(.ekdp-guard-panel) .guard-check-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 4px 0; font-size: 12px; }
:where(.ekdp-guard-panel) .guard-audit-row { display: flex; flex-direction: column; gap: 2px; padding: 6px 8px; border-radius: 6px; background: var(--ekdp-bg-secondary); font-size: 11.5px; }
:where(.ekdp-guard-panel) .guard-audit-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
:where(.ekdp-guard-panel) .guard-audit-msg { color: var(--ekdp-text); word-break: break-word; }
:where(.ekdp-guard-panel) .guard-muted-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 9px; border-radius: 6px; background: var(--ekdp-bg-secondary); font-size: 11.5px; color: var(--ekdp-text-muted); }
`;

const FLOATING_BANNER_CSS = `
.ekdp-guard-banner { all: initial; position: fixed; top: 52px; right: 16px; z-index: 9100; max-width: min(440px, calc(100vw - 32px)); pointer-events: auto; color-scheme: light; font: 12.5px/1.45 var(--ekdp-font-ui); color: var(--ekdp-text); }
.ekdp-guard-banner:is([data-ekdp-scheme="dark"], [data-color-scheme="dark"]) { color-scheme: dark; }
:where(.ekdp-guard-banner) * { box-sizing: border-box; }
:where(.ekdp-guard-banner) .guard-banner { display: flex; flex-direction: column; gap: 7px; padding: 9px 11px; border-radius: 8px; border: 1px solid color-mix(in srgb, var(--ekdp-danger) 48%, var(--ekdp-border)); border-color: color-mix(in srgb, var(--ekdp-danger) 42%, var(--ekdp-line)); background: var(--ekdp-bg); color: var(--ekdp-text); box-shadow: 0 6px 20px rgba(0, 0, 0, 0.16); -webkit-app-region: no-drag; }
:where(.ekdp-guard-banner) .guard-banner-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
:where(.ekdp-guard-banner) .guard-banner-head { display: flex; align-items: center; gap: 6px; min-width: 0; font-weight: 600; font-size: 12.5px; }
:where(.ekdp-guard-banner) .guard-banner-dot { width: 8px; height: 8px; border-radius: 999px; background: var(--ekdp-danger); flex-shrink: 0; }
:where(.ekdp-guard-banner) .guard-banner-title { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
:where(.ekdp-guard-banner) .guard-banner-pager { display: inline-flex; align-items: center; gap: 2px; padding: 0 3px; border-radius: 999px; background: color-mix(in srgb, var(--ekdp-danger) 12%, transparent); color: var(--ekdp-danger); flex-shrink: 0; }
:where(.ekdp-guard-banner) .guard-banner-page-btn { display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; border: 0; border-radius: 999px; background: transparent; color: inherit; font-size: 12px; line-height: 1; padding: 0; }
:where(.ekdp-guard-banner) .guard-banner-page-btn:hover { background: color-mix(in srgb, var(--ekdp-danger) 18%, transparent); }
:where(.ekdp-guard-banner) .guard-banner-count { padding: 0 3px; font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums; flex-shrink: 0; }
:where(.ekdp-guard-banner) .guard-banner-sub { margin: 0; font-size: 11.5px; color: var(--ekdp-text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
:where(.ekdp-guard-banner) .guard-banner-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
:where(.ekdp-guard-banner) button { -webkit-app-region: no-drag; font-family: inherit; cursor: pointer; }
:where(.ekdp-guard-banner) button:focus-visible { outline: 2px solid var(--ekdp-accent); outline-offset: 1px; }
:where(.ekdp-guard-banner) .guard-b-btn { display: inline-flex; align-items: center; justify-content: center; height: 24px; padding: 0 9px; white-space: nowrap; }
:where(.ekdp-guard-banner) .guard-b-btn.is-danger { border-color: var(--ekdp-danger); }
:where(.ekdp-guard-banner) .guard-b-btn.is-danger:hover:not(:disabled) { filter: brightness(0.94); }
:where(.ekdp-guard-banner) .guard-b-close { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; border: 0; border-radius: var(--ekdp-radius-sm); background: transparent; color: var(--ekdp-text-muted); flex-shrink: 0; }
:where(.ekdp-guard-banner) .guard-b-close:hover { background: var(--ekdp-hover); color: var(--ekdp-text); }
`;

function safeSubscribe(ctx, scope, handler) {
  if (!ctx?.events?.on) return { dispose() {} };
  try {
    const sub = ctx.events.on(scope, handler);
    if (sub && typeof sub.dispose === "function") return sub;
    if (typeof sub === "function") return { dispose: sub };
  } catch {
    // capability or event channel unavailable
  }
  return { dispose() {} };
}

function getActiveSessionId(ctx) {
  try {
    const id = typeof ctx?.activeSessionId === "function"
      ? ctx.activeSessionId()
      : (typeof ctx?.sessions?.activeId === "function" ? ctx.sessions.activeId() : "");
    return typeof id === "string" ? id.trim() : "";
  } catch {
    return "";
  }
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

export async function activate(ctx) {
  let disposed = false;
  const activatedAt = Date.now();
  let taskDeadline = null;
  const toolStreaks = new Map();
  const lastActivity = new Map();
  let panelRoot;
  const streamedTasks = new Map();
  const cacheSessions = new Set();
  let eventDebounceTimer = null;
  let noticeTimer = null;
  let scanInFlight = false;
  let scanQueued = false;
  let historyUnavailable = false;
  let panelHandle = null;
  let floatingHandle = null;
  let floatingRender = null;
  const panelRenderers = new Set();
  const registeredCommands = [];
  const subscriptions = [];
  const linkedCockpitAlerts = new Set();
  const cockpitLinkTimeouts = new Set();
  const canLinkCockpit = ctx?.plugin?.surface !== "popout" && ctx?.plugin?.surface !== "hud";
  let cockpitLinkSeq = 0;
  let cockpitLinkKey = "";
  let cockpitRetryTimer = null;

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
    busyKeys: new Set(),
    dismissedKeys: new Set(),
    snoozedTasks: new Map(),
    dismissedBannerFingerprints: new Set(),
    bannerSelectedId: "",
    bannerIndex: 0,
    alertFilter: "",
    seenAuditFingerprints: new Set(),
    taskObservations: new Map(),
    detailsOpen: {
      inspected: true,
      thresholds: false,
      audit: false,
    },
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
    return state.alerts
      .filter(alert => !isAlertMuted(alert, nowMs))
      .sort((a, b) => {
        const sevRank = s => (s === "high" ? 0 : 1);
        const diff = sevRank(a.severity) - sevRank(b.severity);
        if (diff !== 0) return diff;
        return (b.at || 0) - (a.at || 0);
      });
  }

  function getMutedCount(nowMs = Date.now()) {
    return state.alerts.filter(alert => isAlertMuted(alert, nowMs)).length;
  }

  function getUnackedHighAlerts(nowMs = Date.now()) {
    return getVisibleAlerts(nowMs).filter(
      alert => alert.severity === "high" && !state.dismissedBannerFingerprints.has(alert.fingerprint),
    );
  }

  function setNotice(tone, text, ttlMs = 4500) {
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    state.notice = text ? { tone, text } : null;
    notifyUI();
    if (text && ttlMs > 0) {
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
      // ignore storage write failure
    }
  }

  function appendAudit(eventType, message, sessionTitle = "") {
    const entry = {
      at: Date.now(),
      type: eventType,
      message: truncateText(message, 180),
      sessionTitle: truncateText(sessionTitle, 80),
    };
    state.auditLog = [entry, ...state.auditLog].slice(0, AUDIT_LIMIT);
    void persistAuditLog();
  }

  async function loadSettingsFromStorage() {
    if (disposed || !ctx?.storage?.get) return state.settings;
    const raw = {};
    await Promise.all(
      SETTING_KEYS.map(async key => {
        try {
          const val = await ctx.storage.get(key);
          if (val !== undefined) raw[key] = val;
        } catch {
          // keep fallback
        }
      }),
    );
    if (disposed) return state.settings;
    state.settings = normalizeSettings(raw);
    return state.settings;
  }

  async function loadAuditFromStorage() {
    if (!ctx.storage?.get) return;
    try {
      const saved = await ctx.storage.get(AUDIT_STORAGE_KEY);
      if (!disposed && Array.isArray(saved)) {
        state.auditLog = saved.filter(item => typeof item?.message === "string").slice(0, AUDIT_LIMIT);
      }
    } catch {}
  }

  function guardAlertSnapshot() {
    return {
      version: 1,
      source: PLUGIN_ID,
      alerts: (state.settings.linkCockpit ? getUnackedHighAlerts().slice(0, 20) : []).map(alert => ({
        id: alert.id.slice(0, 160),
        sessionId: alert.sessionId.slice(0, 160),
        sessionTitle: truncateText(alert.sessionTitle, 160),
        kind: alert.kind,
        summary: alert.kind === "TASK_STALLED" ? "后台任务超过设定时限仍无进展" : "工具反复调用失败",
        stalledMs: alert.stalledMs,
        at: alert.at,
      })),
    };
  }

  function syncCockpitAlerts() {
    if (disposed || !canLinkCockpit || typeof ctx?.commands?.invoke !== "function") return;
    const snapshot = guardAlertSnapshot();
    const key = JSON.stringify(snapshot.alerts.map(({ stalledMs, at, ...alert }) => alert));
    if (key === cockpitLinkKey || (!cockpitLinkKey && snapshot.alerts.length === 0)) return;
    cockpitLinkKey = key;
    clearTimeout(cockpitRetryTimer);
    cockpitRetryTimer = snapshot.alerts.length ? setTimeout(() => {
      cockpitLinkKey = "";
      syncCockpitAlerts();
    }, 12_000) : null;
    if (!snapshot.alerts.length) linkedCockpitAlerts.clear();
    const seq = ++cockpitLinkSeq;
    let timeout;
    let settled = false;
    const finish = response => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      cockpitLinkTimeouts.delete(timeout);
      if (disposed || seq !== cockpitLinkSeq) return;
      reconcileGuardAcknowledgements(linkedCockpitAlerts, snapshot.alerts, response);
      syncFloatingBanner({ link: false });
    };
    const expire = new Promise(resolve => {
      timeout = setTimeout(() => resolve(null), 800);
      cockpitLinkTimeouts.add(timeout);
    });
    let invocation;
    try {
      invocation = ctx.commands.invoke(COMMAND_COCKPIT_ALERTS, snapshot);
    } catch {
      invocation = null;
    }
    void Promise.race([Promise.resolve(invocation).catch(() => null), expire]).then(finish);
  }

  function disposeFloatingBanner() {
    if (floatingHandle) {
      const h = floatingHandle;
      floatingHandle = null;
      floatingRender = null;
      try { h.dispose(); } catch {}
    }
  }

  function syncFloatingBanner({ link = true } = {}) {
    if (disposed) {
      disposeFloatingBanner();
      return;
    }
    if (link) syncCockpitAlerts();
    const highAlerts = getUnackedHighAlerts().filter(alert => !linkedCockpitAlerts.has(alert.id));
    if (!state.settings.showFloatingBanner || highAlerts.length === 0) {
      disposeFloatingBanner();
      return;
    }
    if (floatingHandle && floatingRender) {
      floatingRender(highAlerts);
      return;
    }
    if (typeof ctx?.ui?.mount !== "function") return;

    floatingHandle = ctx.ui.mount("floating", container => {
      const doc = container.ownerDocument || document;
      container.style.pointerEvents = "none";

      const host = doc.createElement("div");
      host.setAttribute("data-ekdp-guard-banner", "true");
      host.classList.add("ekdp-guard-banner");
      const style = doc.createElement("style");
      style.textContent = FLOATING_BANNER_CSS;
      const box = doc.createElement("div");
      box.className = "guard-banner";
      box.setAttribute("role", "alert");
      box.setAttribute("aria-live", "assertive");
      host.append(style, box);
      container.append(host);

      const stopTheme = observeHostTheme(ctx, host);

      const render = alerts => {
        if (disposed || !alerts.length) return;
        let activeIdx = alerts.findIndex(item => item.id === state.bannerSelectedId);
        if (activeIdx < 0) {
          activeIdx = Math.max(0, Math.min(state.bannerIndex || 0, alerts.length - 1));
        }
        const primary = alerts[activeIdx];
        state.bannerIndex = activeIdx;
        state.bannerSelectedId = primary.id;

        const busy = state.busyKeys.has(primary.id);
        const headline = primary.kind === "TOOL_LOOP"
          ? `反复报错 · ${primary.toolName} (${primary.failCount} 次)`
          : `后台任务卡住 · 无进展 ${formatDuration(primary.stalledMs)}`;
        const subtitle = primary.kind === "TOOL_LOOP"
          ? `${primary.sessionTitle} · ${primary.summary}`
          : `${primary.sessionTitle} · ${primary.title}`;

        const primaryActionLabel = primary.kind === "TOOL_LOOP"
          ? (busy ? "中止中…" : "中止回合")
          : (busy ? "停止中…" : "停止任务");

        const pagerNode = alerts.length > 1
          ? el(doc, "div", { class: "guard-banner-pager", role: "group", "aria-label": "切换提醒" }, [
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
                },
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
                },
              }),
            ])
          : null;

        const topRow = el(doc, "div", { class: "guard-banner-top" }, [
          el(doc, "div", { class: "guard-banner-head" }, [
            el(doc, "span", { class: "guard-banner-dot", "aria-hidden": "true" }),
            el(doc, "span", { class: "guard-banner-title", text: headline }),
            pagerNode,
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
            },
          }, [createSvg(doc, ICONS.close, 13)]),
        ]);

        const subLine = el(doc, "p", { class: "guard-banner-sub", text: subtitle, title: subtitle });

        const actionsRow = el(doc, "div", { class: "guard-banner-actions" }, [
          el(doc, "button", {
            type: "button",
            class: "guard-b-btn is-danger",
            disabled: busy,
            text: primaryActionLabel,
            onClick: () => {
              if (primary.kind === "TOOL_LOOP") {
                void abortSessionTurn(primary);
              } else {
                void stopTaskAction(primary);
              }
            },
          }),
          primary.sessionId
            ? el(doc, "button", {
                type: "button",
                class: "guard-b-btn",
                text: "跳转会话",
                onClick: () => {
                  void openSession(primary.sessionId);
                },
              })
            : null,
          el(doc, "button", {
            type: "button",
            class: "guard-b-btn",
            text: "查看详情",
            onClick: () => {
              panelHandle?.open?.();
              void runScan("open");
            },
          }),
        ]);

        box.replaceChildren(topRow, subLine, actionsRow);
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

  function notifyUI() {
    if (disposed) return;
    for (const render of panelRenderers) {
      try { render(); } catch {}
    }
    syncFloatingBanner();
  }

  async function openSession(sessionId) {
    if (!sessionId || disposed) return;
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
    if (!alert?.sessionId || disposed || state.busyKeys.has(alert.id)) return;
    state.busyKeys.add(alert.id);
    notifyUI();
    try {
      await ctx.core.request("sessions.abort", { id: alert.sessionId });
      appendAudit(
        "已中止回合",
        `已向「${alert.sessionTitle}」发送中止请求（工具 ${alert.toolName} 连续失败 ${alert.failCount} 次）`,
        alert.sessionTitle,
      );
      state.dismissedKeys.add(alert.dismissKey);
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
    if (!sessionId || !taskId || disposed || state.busyKeys.has(busyKey)) return;

    state.busyKeys.add(busyKey);
    notifyUI();
    try {
      await ctx.core.request("tasks.stop", { id: sessionId, taskId, agentId });
      if (target?.fingerprint) {
        state.dismissedBannerFingerprints.add(target.fingerprint);
      }
      appendAudit(
        "已停止任务",
        `已停止任务 ${taskId}（${target.title || target.command || agentId}）`,
        target.sessionTitle || sessionId,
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
    if (!alert?.dismissKey || disposed) return;
    state.dismissedKeys.add(alert.dismissKey);
    appendAudit(
      "本轮忽略",
      alert.kind === "TOOL_LOOP"
        ? `已忽略本轮工具 ${alert.toolName} 连续失败告警`
        : `已忽略「${alert.sessionTitle}」缓存失效率预警`,
      alert.sessionTitle,
    );
    notifyUI();
  }

  function snoozeTaskAlert(alert) {
    if (!alert?.snoozeKey || disposed) return;
    state.snoozedTasks.set(alert.snoozeKey, Date.now() + SNOOZE_DURATION_MS);
    appendAudit(
      "延后 15 分钟",
      `已延后任务 ${alert.taskId} 卡死告警 15 分钟`,
      alert.sessionTitle,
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
      if (disposed) return;
      state.settings.showFloatingBanner = checked;
      notifyUI();
    } catch (err) {
      setNotice("error", `保存失败：${errorText(err)}`);
    }
  }

  async function toggleCockpitLink(checked) {
    try {
      await ctx.storage.set("linkCockpit", checked);
      if (disposed) return;
      state.settings.linkCockpit = checked;
      if (!checked) linkedCockpitAlerts.clear();
      notifyUI();
    } catch (err) {
      setNotice("error", `保存失败：${errorText(err)}`);
    }
  }

  async function runScan(reason = "manual") {
    if (disposed) return { scannedAt: state.lastScanAt, alertCount: 0, highCount: 0, warningCount: 0 };
    if (scanInFlight) {
      scanQueued = scanQueued === "manual" ? scanQueued : reason;
      return {
        scannedAt: state.lastScanAt,
        alertCount: getVisibleAlerts().length,
        highCount: getVisibleAlerts().filter(a => a.severity === "high").length,
        warningCount: getVisibleAlerts().filter(a => a.severity === "warning").length,
      };
    }

    scanInFlight = true;
    state.scanning = true;
    state.activeSessionId = getActiveSessionId(ctx);
    notifyUI();

    const errors = [];
    const nowMs = Date.now();

    try {
      await loadSettingsFromStorage();
      if (disposed) return { scannedAt: nowMs, alertCount: 0, highCount: 0, warningCount: 0 };

      const [sessionsRes, cacheSummaryRes, cacheSessionsRes] = await Promise.allSettled([
        ctx.core.request("sessions.list"),
        ctx.core.request("cache.summary"),
        ctx.core.request("cache.sessions", { limit: 10 }),
      ]);
      if (disposed) return { scannedAt: nowMs, alertCount: 0, highCount: 0, warningCount: 0 };

      let sessionList = [];
      if (sessionsRes.status === "fulfilled") {
        const val = sessionsRes.value;
        sessionList = Array.isArray(val?.items) ? val.items : (Array.isArray(val) ? val : []);
      } else {
        errors.push(`会话列表：${errorText(sessionsRes.reason)}`);
      }

      if (cacheSummaryRes.status === "fulfilled" && cacheSummaryRes.value && typeof cacheSummaryRes.value === "object") {
        state.cacheSummary = cacheSummaryRes.value;
      } else if (cacheSummaryRes.status === "rejected") {
        errors.push(`缓存概览：${errorText(cacheSummaryRes.reason)}`);
      }

      const cacheRows = cacheSessionsRes.status === "fulfilled" && Array.isArray(cacheSessionsRes.value)
        ? cacheSessionsRes.value
        : [];
      if (cacheSessionsRes.status === "rejected") {
        errors.push(`会话缓存：${errorText(cacheSessionsRes.reason)}`);
      }

      const cacheRowById = new Map();
      for (const row of cacheRows) {
        if (row && typeof row.sessionId === "string" && row.sessionId.trim()) {
          cacheRowById.set(row.sessionId.trim(), row);
        }
      }

      const sessionById = new Map();
      for (const s of sessionList) {
        if (s && typeof s.id === "string" && s.id.trim()) {
          sessionById.set(s.id.trim(), s);
        }
      }

      const activeId = getActiveSessionId(ctx);
      state.activeSessionId = activeId;

      const candidateIds = [];
      const addCandidate = id => {
        const clean = typeof id === "string" ? id.trim() : "";
        if (!clean || candidateIds.includes(clean)) return;
        candidateIds.push(clean);
      };

      if (activeId) addCandidate(activeId);

      const nonArchived = sessionList
        .filter(s => s && typeof s.id === "string" && !s.archived)
        .sort((a, b) => {
          const busyA = (a.busy || a.main_turn_active || normalizedStatus(a.status) === "running") ? 1 : 0;
          const busyB = (b.busy || b.main_turn_active || normalizedStatus(b.status) === "running") ? 1 : 0;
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
      const activeTaskObsKeys = new Set();

      const sessionResults = await Promise.all(
        candidateIds.map(async sid => {
          const meta = sessionById.get(sid) || null;
          const cacheRow = cacheRowById.get(sid) || null;
          const [viewRes, tasksRes] = await Promise.allSettled([
            ctx.core.request("sessions.view", { id: sid }),
            ctx.core.request("tasks.list", { id: sid, status: "running" }),
          ]);

          const view = viewRes.status === "fulfilled" && viewRes.value && typeof viewRes.value === "object"
            ? viewRes.value
            : null;
          let history = null;
          const hasViewMessages = Boolean(
            (Array.isArray(view?.messages) && view.messages.length > 0)
            || (Array.isArray(view?.turns) && view.turns.length > 0),
          );
          if (reason === "manual" && panelRoot?.getClientRects?.().length && state.detailsOpen.inspected && !hasViewMessages && !historyUnavailable) {
            try {
              history = await ctx.core.request("sessions.history", { id: sid, pageSize: 30 });
            } catch (histErr) {
              if (histErr?.code === "PLUGIN_CAPABILITY_DENIED" || histErr?.status === 403) {
                historyUnavailable = true;
              }
            }
          }

          const tasksPayload = tasksRes.status === "fulfilled" ? tasksRes.value : null;
          return { sid, meta, cacheRow, view, history, tasksPayload };
        }),
      );
      if (disposed) return { scannedAt: nowMs, alertCount: 0, highCount: 0, warningCount: 0 };

      for (const item of sessionResults) {
        const title = item.view?.session?.title || item.meta?.title || item.cacheRow?.title || item.sid;
        const toolAlert = detectToolLoopAlert({
          sessionId: item.sid,
          sessionTitle: title,
          view: item.view,
          history: item.history,
          threshold: state.settings.toolFailThreshold,
          nowMs,
        });
        if (toolAlert) nextAlerts.push(toolAlert);

        const runningTasks = extractRunningTasks(item.tasksPayload, item.view);
        for (const t of runningTasks) {
          activeTaskObsKeys.add(`${item.sid}:${t.taskId}`);
        }
        const { alerts: taskAlerts, inspectedTasks } = detectStalledTaskAlerts({
          sessionId: item.sid,
          sessionTitle: title,
          tasks: runningTasks,
          view: item.view,
          stallMinutes: state.settings.taskStallMinutes,
          nowMs,
          taskObservations: state.taskObservations,
        });
        nextAlerts.push(...taskAlerts);
        nextRunningTasks.push(...inspectedTasks);

        const rowHit = item.cacheRow?.recent?.hitRate;
        const cacheMissLabel = item.cacheRow?.recent
          ? (item.cacheRow.recent.reported === "NOT_REPORTED"
            ? "未上报"
            : item.cacheRow.recent.reported === "NO_SAMPLES"
              ? "暂无样本"
              : (typeof rowHit === "number" && Number.isFinite(rowHit)
                ? `${Math.round((1 - (rowHit > 1 ? rowHit / 100 : rowHit)) * 1000) / 10}%`
                : "--"))
          : "--";

        nextInspected.push({
          sessionId: item.sid,
          title,
          isActive: item.sid === activeId,
          busy: Boolean(item.view?.session?.busy || item.view?.session?.main_turn_active || item.meta?.busy),
          runningTaskCount: runningTasks.length,
          toolLoopCount: toolAlert ? toolAlert.failCount : 0,
          toolLoopName: toolAlert ? toolAlert.toolName : "",
          cacheMissLabel,
          updatedAt: item.view?.session?.updated_at || item.meta?.updated_at || "",
        });
      }

      for (const key of [...state.taskObservations.keys()]) {
        if (!activeTaskObsKeys.has(key)) {
          state.taskObservations.delete(key);
        }
      }

      const cacheTargetIds = [];
      const addCacheTarget = id => {
        const clean = typeof id === "string" ? id.trim() : "";
        if (!clean || cacheTargetIds.includes(clean)) return;
        cacheTargetIds.push(clean);
      };
      if (activeId) addCacheTarget(activeId);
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
        cacheTargetIds.map(async sid => {
          try {
            const turns = await ctx.core.request("cache.turns", { id: sid, sessionId: sid, limit: 12 });
            return { sid, turns: Array.isArray(turns) ? turns : [] };
          } catch {
            return { sid, turns: [] };
          }
        }),
      );
      if (disposed) return { scannedAt: nowMs, alertCount: 0, highCount: 0, warningCount: 0 };

      for (const entry of cacheTurnResults) {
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
          nowMs,
        });
        if (cacheAlert) {
          nextAlerts.push(cacheAlert);
          const inspectedRow = nextInspected.find(item => item.sessionId === entry.sid);
          if (inspectedRow) {
            inspectedRow.cacheMissLabel = `${cacheAlert.aggregateMissPct}%`;
          }
        }
      }

      recordAlerts(nextAlerts);
      const liveAlerts = state.alerts.filter(alert =>
        (alert.kind === "TOOL_LOOP" && toolStreaks.has(alert.sessionId))
        || (alert.kind === "TASK_STALLED" && streamedTasks.get(alert.sessionId)?.has(alert.taskId)),
      );
      const liveIds = new Set(liveAlerts.map(alert => alert.id));
      state.alerts = [...liveAlerts, ...nextAlerts.filter(alert => !liveIds.has(alert.id))];
      state.inspectedSessions = nextInspected;
      state.runningTasks = nextRunningTasks;
      state.lastScanAt = nowMs;
      state.scanError = errors.length > 0 ? errors.join("；") : "";

      if (reason === "manual" && !state.scanError) {
        const visibleCount = getVisibleAlerts(nowMs).length;
        setNotice("ok", visibleCount > 0 ? `巡检完成，发现 ${visibleCount} 项活跃告警。` : "巡检完成，三项护栏均正常。");
      }
    } catch (err) {
      if (!disposed) {
        state.scanError = `巡检失败：${errorText(err)}`;
      }
    } finally {
      scanInFlight = false;
      state.scanning = false;
      notifyUI();
      if (!disposed && scanQueued) {
        const queuedReason = scanQueued;
        scanQueued = false;
        void runScan(queuedReason);
      }
    }

    const visible = getVisibleAlerts();
    return {
      scannedAt: state.lastScanAt,
      alertCount: visible.length,
      highCount: visible.filter(a => a.severity === "high").length,
      warningCount: visible.filter(a => a.severity === "warning").length,
    };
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
        TASK_STALLED: ["任务卡死告警", `任务 ${alert.taskId} 无进展已达 ${formatDuration(alert.stalledMs)}`],
        CACHE_MISS_SPIKE: ["缓存异常预警", `近期有效轮次缓存失效率达 ${alert.aggregateMissPct}%（${alert.highMissCount}/${alert.eligibleCount} 轮超阈值）`],
      }[alert.kind];
      appendAudit(label, message, alert.sessionTitle);
    }
  }

  function updateAlerts(kind, sessionId, alerts) {
    state.alerts = state.alerts.filter(alert => alert.kind !== kind || alert.sessionId !== sessionId).concat(alerts);
    recordAlerts(alerts);
    notifyUI();
  }

  function sessionTitle(id) {
    return state.inspectedSessions.find(session => session.sessionId === id)?.title || id;
  }

  function updateStreamedTasks() {
    clearTimeout(taskDeadline);
    taskDeadline = null;
    const nowMs = Date.now();
    const limitMs = state.settings.taskStallMinutes * 60_000;
    let nextDelay = Infinity;
    for (const [sessionId, tasks] of streamedTasks) {
      const { alerts, inspectedTasks } = detectStalledTaskAlerts({
        sessionId, sessionTitle: sessionTitle(sessionId), tasks: [...tasks.values()],
        stallMinutes: state.settings.taskStallMinutes, nowMs,
      });
      state.runningTasks = state.runningTasks.filter(task => task.sessionId !== sessionId).concat(inspectedTasks);
      updateAlerts("TASK_STALLED", sessionId, alerts);
      for (const task of inspectedTasks) {
        if (!task.stalled) nextDelay = Math.min(nextDelay, limitMs - task.stalledMs);
      }
      if (!tasks.size) streamedTasks.delete(sessionId);
    }
    if (!disposed && Number.isFinite(nextDelay)) taskDeadline = setTimeout(updateStreamedTasks, nextDelay);
  }

  function scheduleCacheRefresh(sessionId) {
    if (!sessionId || !ctx.core?.request) return;
    cacheSessions.add(sessionId);
    if (eventDebounceTimer !== null) return;
    eventDebounceTimer = setTimeout(async () => {
      eventDebounceTimer = null;
      const pending = [...cacheSessions];
      cacheSessions.clear();
      await Promise.all(pending.map(async id => {
        try {
          const turns = await ctx.core.request("cache.turns", { id, sessionId: id, limit: 12 });
          if (disposed) return;
          const alert = detectCacheMissSpikeAlert({
            sessionId: id, sessionTitle: sessionTitle(id), turns,
            missThresholdPct: state.settings.cacheMissThresholdPct, minInputTokens: state.settings.cacheMinInputTokens,
          });
          updateAlerts("CACHE_MISS_SPIKE", id, alert ? [alert] : []);
        } catch {}
      }));
    }, state.settings.scanIntervalSeconds * 1000);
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
    const publishedAt = parseTimestampMs(payload.at);
    if (publishedAt > 0 && publishedAt < activatedAt && type !== "task.list" && type !== "task.updated" && type !== "task.ended") return;
    if (type === "task.list" || type === "task.updated" || type === "task.ended") {
      const tasks = streamedTasks.get(id) || new Map();
      const previous = new Map(tasks);
      if (type === "task.list") tasks.clear();
      if (payload.taskId) tasks.delete(payload.taskId);
      for (const task of extractRunningTasks(payload.tasks || [payload])) {
        const old = previous.get(task.taskId);
        const progressed = !old || old.status !== task.status || old.phase !== task.phase;
        tasks.set(task.taskId, { ...task, updatedAt: task.updatedAt || (progressed ? Date.now() : old.updatedAt) });
      }
      streamedTasks.set(id, tasks);
      updateStreamedTasks();
      return;
    }
    if (type === "turn.ended" || type === "turns.failed") scheduleCacheRefresh(id);
    const boundary = type === "turn.started" || type === "turn.ended" || type === "turns.failed";
    if (!boundary && type !== "tool.call.started" && type !== "tool.result") return;
    const tool = payload.toolName;
    const previous = toolStreaks.get(id);
    const turn = event.turn_id || event.turnId || previous?.turn || "";
    if (!boundary && tool && type === "tool.result" && payload.ok === false) {
      const count = previous?.tool === tool && previous.turn === turn ? previous.count + 1 : 1;
      const record = { tool, turn, count, anchor: previous?.tool === tool && previous.turn === turn ? previous.anchor : turn || Date.now() };
      toolStreaks.set(id, record);
      if (count >= state.settings.toolFailThreshold) {
        const alertId = `tool_loop:${id}:${tool}`;
        updateAlerts("TOOL_LOOP", id, [{
          id: alertId, kind: "TOOL_LOOP", severity: "high", sessionId: id, sessionTitle: sessionTitle(id),
          toolName: tool, failCount: count, threshold: state.settings.toolFailThreshold,
          summary: "工具连续调用失败", at: Date.now(), dismissKey: `${alertId}:${record.anchor}`,
          fingerprint: `${alertId}:${record.anchor}:${count}`,
        }]);
      }
    } else if (boundary || (tool && (type === "tool.result" || (previous && previous.tool !== tool)))) {
      toolStreaks.delete(id);
      if (previous || state.alerts.some(alert => alert.kind === "TOOL_LOOP" && alert.sessionId === id)) {
        updateAlerts("TOOL_LOOP", id, []);
      }
    }
  }

  function renderAlertCard(doc, alert) {
    const busy = state.busyKeys.has(alert.id);
    const isHigh = alert.severity === "high";
    const kindLabel = alert.kind === "TOOL_LOOP"
      ? "工具连续失败"
      : (alert.kind === "TASK_STALLED" ? "后台任务卡死" : "缓存失效率异常");

    const top = el(doc, "div", { class: "guard-card-top" }, [
      el(doc, "div", { class: "guard-card-badges" }, [
        el(doc, "span", {
          class: `guard-badge ${isHigh ? "is-high" : "is-warning"}`,
          text: isHigh ? "高危" : "预警",
        }),
        el(doc, "span", { class: "guard-badge is-neutral", text: kindLabel }),
      ]),
      el(doc, "span", { class: "guard-card-time", text: formatClock(alert.at) }),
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
          el(doc, "dd", { text: `${alert.failCount} 次（阈值 ${alert.threshold} 次）` }),
        ]),
        el(doc, "div", { class: "guard-summary-box", text: alert.summary }),
      );
      actionNodes.push(
        el(doc, "button", {
          type: "button",
          class: "guard-btn is-danger",
          disabled: busy,
          onClick: () => { void abortSessionTurn(alert); },
        }, [createSvg(doc, ICONS.stop, 13), busy ? "中止中…" : "中止当前回合"]),
        el(doc, "button", {
          type: "button",
          class: "guard-btn",
          onClick: () => { void openSession(alert.sessionId); },
        }, [createSvg(doc, ICONS.open, 13), "查看会话"]),
        el(doc, "button", {
          type: "button",
          class: "guard-btn is-ghost",
          text: "本轮忽略",
          onClick: () => dismissAlert(alert),
        }),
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
          el(doc, "dd", { text: `已运行 ${formatDuration(alert.elapsedMs)} · 无进展 ${formatDuration(alert.stalledMs)}` }),
          alert.command
            ? el(doc, "dt", { text: "命令" })
            : null,
          alert.command
            ? el(doc, "dd", {}, [el(doc, "span", { class: "guard-code", text: alert.command })])
            : null,
        ]),
      );
      actionNodes.push(
        el(doc, "button", {
          type: "button",
          class: "guard-btn is-danger",
          disabled: busy,
          onClick: () => { void stopTaskAction(alert); },
        }, [createSvg(doc, ICONS.stop, 13), busy ? "停止中…" : "停止任务"]),
        el(doc, "button", {
          type: "button",
          class: "guard-btn",
          onClick: () => { void openSession(alert.sessionId); },
        }, [createSvg(doc, ICONS.open, 13), "查看会话"]),
        el(doc, "button", {
          type: "button",
          class: "guard-btn is-ghost",
          text: "延后 15 分钟",
          onClick: () => snoozeTaskAlert(alert),
        }),
      );
    } else if (alert.kind === "CACHE_MISS_SPIKE") {
      const tableRows = alert.highMissTurns.map(step => el(doc, "tr", {}, [
        el(doc, "td", { text: formatClock(step.at) }),
        el(doc, "td", { text: truncateText(step.model, 22) }),
        el(doc, "td", { text: formatTokens(step.totalInput) }),
        el(doc, "td", { text: `${step.missRatePct}%` }),
      ]));

      bodyNodes.push(
        el(doc, "div", { class: "guard-card-title", text: `${alert.sessionTitle} · 失效率 ${alert.aggregateMissPct}%` }),
        el(doc, "dl", { class: "guard-kv" }, [
          el(doc, "dt", { text: "异常轮次" }),
          el(doc, "dd", {
            text: `高未命中 ${alert.highMissCount}/${alert.eligibleCount} 轮（连续 ${alert.consecutiveHighMiss} 轮 ≥ ${alert.thresholdPct}%）`,
          }),
          el(doc, "dt", { text: "统计基线" }),
          el(doc, "dd", { text: `单轮输入 ≥ ${formatTokens(alert.minInputTokens)} tokens` }),
        ]),
        tableRows.length > 0
          ? el(doc, "div", { class: "guard-turn-wrap" }, [
              el(doc, "table", { class: "guard-turn-table" }, [
                el(doc, "thead", {}, [
                  el(doc, "tr", {}, [
                    el(doc, "th", { text: "时间" }),
                    el(doc, "th", { text: "模型" }),
                    el(doc, "th", { text: "输入" }),
                    el(doc, "th", { text: "失效率" }),
                  ]),
                ]),
                el(doc, "tbody", {}, tableRows),
              ]),
            ])
          : null,
        el(doc, "p", { class: "guard-tip", text: alert.advice }),
      );
      actionNodes.push(
        el(doc, "button", {
          type: "button",
          class: "guard-btn",
          onClick: () => { void openSession(alert.sessionId); },
        }, [createSvg(doc, ICONS.open, 13), "查看会话"]),
        el(doc, "button", {
          type: "button",
          class: "guard-btn is-ghost",
          text: "本轮忽略",
          onClick: () => dismissAlert(alert),
        }),
      );
    }

    return el(doc, "article", { class: `guard-card ${isHigh ? "is-high" : "is-warning"}` }, [
      top,
      ...bodyNodes,
      el(doc, "div", { class: "guard-actions" }, actionNodes),
    ]);
  }

  function renderRightPanel(element) {
    panelRoot = element;
    const doc = element.ownerDocument || document;
    const host = doc.createElement("div");
    host.style.cssText = "display:flex;flex-direction:column;flex:1 1 auto;min-width:0;min-height:0;height:100%";
    host.classList.add("ekdp-guard-panel");
    const style = doc.createElement("style");
    style.textContent = RIGHT_PANEL_CSS;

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

    const inspectedDetails = el(doc, "details", {
      class: "guard-details",
      open: state.detailsOpen.inspected,
      onToggle: e => { state.detailsOpen.inspected = Boolean(e.currentTarget.open); },
    });
    const inspectedSummary = doc.createElement("summary");
    const inspectedBody = doc.createElement("div");
    inspectedBody.className = "guard-details-body";
    inspectedDetails.append(inspectedSummary, inspectedBody);

    const thresholdDetails = el(doc, "details", {
      class: "guard-details",
      open: state.detailsOpen.thresholds,
      onToggle: e => { state.detailsOpen.thresholds = Boolean(e.currentTarget.open); },
    });
    const thresholdSummary = doc.createElement("summary");
    const thresholdBody = doc.createElement("div");
    thresholdBody.className = "guard-details-body";
    thresholdDetails.append(thresholdSummary, thresholdBody);

    const auditDetails = el(doc, "details", {
      class: "guard-details",
      open: state.detailsOpen.audit,
      onToggle: e => { state.detailsOpen.audit = Boolean(e.currentTarget.open); },
    });
    const auditSummary = doc.createElement("summary");
    const auditBody = doc.createElement("div");
    auditBody.className = "guard-details-body";
    auditDetails.append(auditSummary, auditBody);

    bodyEl.append(noticeSlot, alertsSection, inspectedDetails, thresholdDetails, auditDetails);
    shell.append(headEl, stripEl, bodyEl);
    host.append(style, shell);
    element.append(host);

    const stopTheme = observeHostTheme(ctx, host);

    thresholdSummary.textContent = "提醒设置";
    function renderThresholdsSection() {
      thresholdBody.replaceChildren(
        el(doc, "p", { class: "guard-tip", text: `连续失败 ${state.settings.toolFailThreshold} 次 · 后台任务无进展 ${state.settings.taskStallMinutes} 分钟 · 缓存失效 ${state.settings.cacheMissThresholdPct}%` }),
        el(doc, "label", { class: "guard-check-row" }, [
          el(doc, "span", { text: "卡死或报错打转时在顶部弹出提醒条" }),
          el(doc, "input", { type: "checkbox", checked: state.settings.showFloatingBanner,
            onChange: e => { void toggleBanner(Boolean(e.target.checked)); } }),
        ]),
        el(doc, "label", { class: "guard-check-row" }, [
          el(doc, "span", { text: "任务总览显示时，将紧急提醒同步到「异常」分类" }),
          el(doc, "input", { type: "checkbox", checked: state.settings.linkCockpit,
            onChange: e => { void toggleCockpitLink(Boolean(e.target.checked)); } }),
        ]),
        ...(ctx.ui?.openSettings ? [el(doc, "button", { type: "button", class: "guard-btn is-xs", text: "打开插件设置",
          onClick: () => { void ctx.ui.openSettings("plugins-ekd"); } })] : []),
      );
    }

    function draw() {
      const visibleAlerts = getVisibleAlerts();
      const mutedCount = getMutedCount();
      const toolCount = visibleAlerts.filter(a => a.kind === "TOOL_LOOP").length;
      const taskCount = visibleAlerts.filter(a => a.kind === "TASK_STALLED").length;
      const cacheCount = visibleAlerts.filter(a => a.kind === "CACHE_MISS_SPIKE").length;
      const highCount = toolCount + taskCount;
      const filteredAlerts = state.alertFilter
        ? visibleAlerts.filter(a => a.kind === state.alertFilter)
        : visibleAlerts;

      const healthClass = highCount > 0 ? "is-danger" : (cacheCount > 0 ? "is-warn" : "");
      const healthLabel = highCount > 0
        ? `紧急 ${highCount}`
        : (cacheCount > 0 ? `注意 ${cacheCount}` : "正常");

      headEl.replaceChildren(
        el(doc, "div", { class: "guard-head-left" }, [
          el(doc, "span", { class: "guard-head-icon" }, [createSvg(doc, ICONS.shield, 17)]),
          el(doc, "div", { class: "guard-title-wrap" }, [
            el(doc, "div", { class: "guard-title-row" }, [
              el(doc, "h2", { class: "guard-title", text: "防卡死提醒" }),
              el(doc, "span", { class: `guard-status-pill ${healthClass}`, role: "status" }, [
                el(doc, "span", { class: `guard-dot ${healthClass}`, "aria-hidden": "true" }),
                healthLabel,
              ]),
            ]),
            el(doc, "span", {
              class: "guard-meta",
              text: state.lastScanAt ? `上次检查 ${formatClock(state.lastScanAt)}` : "等待首次检查…",
            }),
          ]),
        ]),
        el(doc, "button", {
          type: "button",
          class: `guard-btn ${state.scanning ? "guard-spin" : ""}`,
          disabled: state.scanning,
          onClick: () => { void runScan("manual"); },
        }, [createSvg(doc, ICONS.refresh, 13), state.scanning ? "检查中" : "立即检查"]),
      );

      const statTabs = [
        { kind: "TOOL_LOOP", label: "反复报错", count: toolCount, tone: toolCount > 0 ? "is-danger" : "" },
        { kind: "TASK_STALLED", label: "任务卡死", count: taskCount, tone: taskCount > 0 ? "is-danger" : "" },
        { kind: "CACHE_MISS_SPIKE", label: "缓存异常", count: cacheCount, tone: cacheCount > 0 ? "is-warn" : "" },
      ];
      stripEl.replaceChildren(
        ...statTabs.map(tab => {
          const selected = state.alertFilter === tab.kind;
          return el(doc, "button", {
            type: "button",
            role: "tab",
            "aria-selected": selected ? "true" : "false",
            "aria-pressed": selected ? "true" : "false",
            class: `guard-stat ${tab.tone} ${selected ? "is-selected" : ""}`.trim(),
            title: selected ? "再次点击显示全部提醒" : `仅查看「${tab.label}」提醒`,
            onClick: () => {
              state.alertFilter = selected ? "" : tab.kind;
              draw();
            },
          }, [
            el(doc, "span", { class: "guard-stat-label", text: tab.label }),
            el(doc, "span", { class: "guard-stat-value", text: String(tab.count) }),
          ]);
        }),
      );

      const noticeNodes = [];
      if (state.notice) {
        noticeNodes.push(
          el(doc, "div", {
            class: `guard-notice ${state.notice.tone === "error" ? "is-error" : "is-ok"}`,
            role: state.notice.tone === "error" ? "alert" : "status",
            text: state.notice.text,
          }),
        );
      }
      if (state.scanError) {
        noticeNodes.push(
          el(doc, "div", {
            class: "guard-notice is-error",
            role: "alert",
            text: `部分检查受限：${state.scanError}`,
          }),
        );
      }
      noticeSlot.replaceChildren(...noticeNodes);
      noticeSlot.hidden = noticeNodes.length === 0;

      const filterLabel = statTabs.find(t => t.kind === state.alertFilter)?.label || "";
      const alertNodes = [
        el(doc, "div", { class: "guard-sec-head" }, [
          el(doc, "h3", { class: "guard-sec-title", text: filterLabel ? `当前提醒 · ${filterLabel}` : "当前提醒" }),
          el(doc, "div", { style: "display:flex;align-items:center;gap:6px" }, [
            filterLabel
              ? el(doc, "button", {
                  type: "button",
                  class: "guard-btn is-ghost is-xs",
                  text: "显示全部",
                  onClick: () => {
                    state.alertFilter = "";
                    draw();
                  },
                })
              : null,
            el(doc, "span", {
              class: "guard-sec-sub",
              text: filterLabel ? `${filteredAlerts.length}/${visibleAlerts.length} 项` : `${visibleAlerts.length} 项`,
            }),
          ]),
        ]),
      ];

      if (visibleAlerts.length === 0) {
        alertNodes.push(
          el(doc, "div", { class: "guard-empty" }, [
            el(doc, "div", { class: "guard-empty-head" }, [
              createSvg(doc, ICONS.check, 14),
              "一切正常",
            ]),
            el(doc, "p", {
              class: "guard-empty-desc",
              text: `当 AI 反复报错打转、任务卡住或缓存异常掉线时会第一时间提醒。已检查 ${state.inspectedSessions.length} 个对话、${state.runningTasks.length} 个运行中后台任务。`,
            }),
          ]),
        );
      } else if (filteredAlerts.length === 0) {
        alertNodes.push(
          el(doc, "div", { class: "guard-empty" }, [
            el(doc, "div", { class: "guard-empty-head" }, [
              createSvg(doc, ICONS.check, 14),
              `没有「${filterLabel}」类提醒`,
            ]),
            el(doc, "p", {
              class: "guard-empty-desc",
              text: `其他分类共有 ${visibleAlerts.length} 条提醒，点击上方选中卡片或「显示全部」即可查看。`,
            }),
          ]),
        );
      } else {
        for (const alert of filteredAlerts) {
          alertNodes.push(renderAlertCard(doc, alert));
        }
      }

      if (mutedCount > 0) {
        alertNodes.push(
          el(doc, "div", { class: "guard-muted-bar" }, [
            el(doc, "span", { text: `已忽略或延后 ${mutedCount} 条告警` }),
            el(doc, "button", {
              type: "button",
              class: "guard-btn is-ghost is-xs",
              text: "恢复显示",
              onClick: restoreMutedAlerts,
            }),
          ]),
        );
      }
      alertsSection.replaceChildren(...alertNodes);

      inspectedSummary.replaceChildren(
        el(doc, "span", { text: "巡检会话与后台任务" }),
        el(doc, "span", {
          class: "guard-sec-sub",
          text: `${state.inspectedSessions.length} 会话 · ${state.runningTasks.length} 任务`,
        }),
      );

      const inspectedNodes = [];
      if (state.cacheSummary) {
        inspectedNodes.push(
          el(doc, "div", { class: "guard-cache-bar" }, [
            el(doc, "div", { class: "guard-cache-cell" }, [
              el(doc, "span", { text: "今日缓存命中率" }),
              el(doc, "strong", { text: formatHitRateLabel(state.cacheSummary.today) }),
            ]),
            el(doc, "div", { class: "guard-cache-cell" }, [
              el(doc, "span", { text: "近 1 小时命中率" }),
              el(doc, "strong", { text: formatHitRateLabel(state.cacheSummary.hour) }),
            ]),
          ]),
        );
      }

      if (state.inspectedSessions.length === 0) {
        inspectedNodes.push(el(doc, "p", { class: "guard-tip", text: "暂无可巡检的活跃会话。" }));
      } else {
        inspectedNodes.push(
          el(doc, "div", { class: "guard-list" }, state.inspectedSessions.map(s => {
            const parts = [];
            if (s.busy) parts.push("执行中");
            if (s.runningTaskCount > 0) parts.push(`${s.runningTaskCount} 个后台任务`);
            if (s.toolLoopCount > 0) parts.push(`${s.toolLoopName} 连续失败 ${s.toolLoopCount} 次`);
            parts.push(`缓存失效 ${s.cacheMissLabel}`);
            return el(doc, "div", { class: "guard-row" }, [
              el(doc, "div", { class: "guard-row-main" }, [
                el(doc, "div", { class: "guard-row-title", title: s.title }, [
                  s.isActive ? el(doc, "span", { class: "guard-badge is-accent", text: "当前" }) : null,
                  s.isActive ? " " : "",
                  s.title,
                ]),
                el(doc, "div", { class: "guard-row-sub", text: parts.join(" · ") }),
              ]),
              el(doc, "button", {
                type: "button",
                class: "guard-btn is-xs",
                text: "查看",
                onClick: () => { void openSession(s.sessionId); },
              }),
            ]);
          })),
        );
      }

      if (state.runningTasks.length > 0) {
        inspectedNodes.push(
          el(doc, "div", { class: "guard-sec-head" }, [
            el(doc, "span", { class: "guard-sec-title", text: "运行中后台任务" }),
            el(doc, "span", { class: "guard-sec-sub", text: `${state.runningTasks.length} 个` }),
          ]),
          el(doc, "div", { class: "guard-list" }, state.runningTasks.map(task => {
            const busyKey = `task:${task.sessionId}:${task.taskId}`;
            const stopping = state.busyKeys.has(busyKey);
            return el(doc, "div", { class: "guard-row" }, [
              el(doc, "div", { class: "guard-row-main" }, [
                el(doc, "div", { class: "guard-row-title", text: task.title, title: task.title }),
                el(doc, "div", {
                  class: "guard-row-sub",
                  text: `${task.taskId} · ${task.agentId} · 无进展 ${formatDuration(task.stalledMs)}`,
                }),
              ]),
              el(doc, "button", {
                type: "button",
                class: `guard-btn is-xs ${task.stalled ? "is-danger" : ""}`,
                disabled: stopping,
                text: stopping ? "停止中" : "停止",
                onClick: () => { void stopTaskAction(task); },
              }),
            ]);
          })),
        );
      }

      inspectedBody.replaceChildren(...inspectedNodes);
      renderThresholdsSection();

      auditSummary.replaceChildren(
        el(doc, "span", { text: "告警审计记录" }),
        el(doc, "span", { class: "guard-sec-sub", text: `近 ${state.auditLog.length}/${AUDIT_LIMIT} 条` }),
      );

      if (state.auditLog.length === 0) {
        auditBody.replaceChildren(el(doc, "p", { class: "guard-tip", text: "暂无告警与处置记录。" }));
      } else {
        auditBody.replaceChildren(
          el(doc, "div", { class: "guard-list" }, state.auditLog.map(item => el(doc, "div", { class: "guard-audit-row" }, [
            el(doc, "div", { class: "guard-audit-top" }, [
              el(doc, "span", { class: "guard-badge is-neutral", text: item.type || "记录" }),
              el(doc, "span", { class: "guard-card-time", text: formatDateTime(item.at) }),
            ]),
            el(doc, "div", { class: "guard-audit-msg", text: item.message }),
            item.sessionTitle
              ? el(doc, "div", { class: "guard-row-sub", text: item.sessionTitle })
              : null,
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
              },
            }),
          ]),
        );
      }
    }

    panelRenderers.add(draw);
    draw();

    return () => {
      panelRenderers.delete(draw);
      if (panelRoot === element) panelRoot = null;
      stopTheme();
      host.remove();
    };
  }

  await Promise.all([loadSettingsFromStorage(), loadAuditFromStorage()]);
  if (disposed) return { status: "disposed", dispose() {} };

  if (ctx?.rightPanel?.mount) {
    panelHandle = ctx.rightPanel.mount({
      title: "防卡死提醒",
      render: renderRightPanel,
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
          },
        }),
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
        },
      });
      registeredCommands.push(COMMAND_OPEN);
    } catch (err) {
      ctx.log?.("warn", `注册命令 ${COMMAND_OPEN} 失败：${errorText(err)}`);
    }

    try {
      await ctx.commands.register(COMMAND_SCAN_NOW, {
        title: "立即检查卡死与报错",
        run: () => runScan("command"),
      });
      registeredCommands.push(COMMAND_SCAN_NOW);
    } catch (err) {
      ctx.log?.("warn", `注册命令 ${COMMAND_SCAN_NOW} 失败：${errorText(err)}`);
    }
    if (canLinkCockpit) {
      try {
        await ctx.commands.register(COMMAND_GUARD_SNAPSHOT, {
          title: "获取防卡死提醒摘要",
          run: () => guardAlertSnapshot(),
        });
        registeredCommands.push(COMMAND_GUARD_SNAPSHOT);
      } catch (err) {
        ctx.log?.("warn", `注册命令 ${COMMAND_GUARD_SNAPSHOT} 失败：${errorText(err)}`);
      }
    }
  }

  subscriptions.push(safeSubscribe(ctx, "activity", handleActivity));
  const onFocus = () => { void loadSettingsFromStorage().then(() => {
    if (!disposed) { updateStreamedTasks(); notifyUI(); }
  }); };
  globalThis.addEventListener?.("focus", onFocus);

  function dispose() {
    if (disposed) return;
    disposed = true;
    cockpitLinkSeq += 1;
    clearTimeout(cockpitRetryTimer);
    for (const timeout of cockpitLinkTimeouts) clearTimeout(timeout);
    cockpitLinkTimeouts.clear();
    linkedCockpitAlerts.clear();
    try {
      if (canLinkCockpit && cockpitLinkKey) {
        void ctx.commands?.invoke?.(COMMAND_COCKPIT_ALERTS, {
          version: 1, source: PLUGIN_ID, alerts: [],
        })?.catch?.(() => {});
      }
    } catch {}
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
    streamedTasks.clear();
    toolStreaks.clear();
    lastActivity.clear();
    cacheSessions.clear();
    for (const sub of subscriptions.splice(0, subscriptions.length)) {
      try { sub?.dispose?.(); } catch {}
    }
    disposeFloatingBanner();
    if (panelHandle) {
      const h = panelHandle;
      panelHandle = null;
      try { h.dispose(); } catch {}
    }
    for (const cmd of registeredCommands.splice(0, registeredCommands.length)) {
      try {
        void ctx?.commands?.unregister?.(cmd)?.catch?.(() => {});
      } catch {}
    }
    panelRenderers.clear();
    state.taskObservations.clear();
    state.busyKeys.clear();
  }

  ctx?.onDispose?.(dispose);

  return { status: "active", dispose };
}

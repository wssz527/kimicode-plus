import { DEFAULT_SETTINGS } from "../services/settings.js";
import { normalizedStatus, finiteNumber, stringFromField, truncateText, parseTimestampMs } from "./format.js";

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
  if ([call.status, call.outcome, call.state].some(value => FAILED_TOOL_STATUSES.has(normalizedStatus(value)))) return true;
  if (status === "cancelled" || status === "canceled" || status === "aborted") return false;

  if (call.error !== undefined && call.error !== null && call.error !== false && call.error !== "") {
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

export function isToolCallInFlight(tc) {
  const status = normalizedStatus(tc?.status || tc?.outcome || tc?.state);
  return INFLIGHT_TOOL_STATUSES.has(status);
}

export function extractToolName(tc, msg = null) {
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

export function extractToolFailureSummary(tc, msg = null) {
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
  const callsById = new Map();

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
      at,
    };
    const existing = callsById.get(dedupeKey);
    if (existing !== undefined) {
      const previous = events[existing];
      if (!inFlight && (previous.inFlight || failed && !previous.failed)) events[existing] = sample;
      return;
    }
    if (dedupeKey) callsById.set(dedupeKey, events.length);
    events.push(sample);
  }

  const messages = Array.isArray(view?.messages) && view.messages.length > 0
    ? view.messages
    : (Array.isArray(history?.messages) ? history.messages : []);

  for (let i = Math.max(0, messages.length - 100); i < messages.length; i += 1) {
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
      for (let sIdx = Math.max(0, steps.length - 40); sIdx < steps.length; sIdx += 1) {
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
  events = extractToolEvents(view, history),
  threshold = DEFAULT_SETTINGS.toolFailThreshold,
  nowMs = Date.now(),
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
    fingerprint: `tool_loop:${sessionId}:${targetTool}:${turnAnchor}:${streak.length}`,
  };
}

export function streamToolEvent(event, turnId, nowMs) {
  const payload = event.payload || {};
  const name = extractToolName(payload);
  if (!name) return null;
  const callId = String(payload.call_id || payload.callId || payload.toolCallId || payload.item_id || payload.id || "");
  const id = callId || String(payload.eventId || event._seq || event.seq || "");
  const failed = event.type === "tool.result" && isToolCallFailed(payload);
  return {
    kind: "tool", id, hasCallId: Boolean(callId), turnId, name, failed,
    inFlight: event.type === "tool.call.started", summary: failed ? extractToolFailureSummary(payload) : "",
    at: parseTimestampMs(payload.at ?? event.at) || nowMs,
  };
}

export function mergeToolEvents(polled, live, liveTurn) {
  if (!live.length) return polled;
  const recent = polled.slice(-100);
  if (liveTurn && recent.at(-1)?.turnId && recent.at(-1).turnId !== liveTurn) return live;
  if (live.at(-1)?.kind === "boundary") return live;
  if (!live.every(event => event.kind === "boundary" || (event.hasCallId && event.turnId))) {
    const pollTime = parseTimestampMs(recent.at(-1)?.at);
    const liveTime = parseTimestampMs(live.at(-1)?.at);
    return pollTime > liveTime ? recent : live;
  }
  const keyOf = event => JSON.stringify([event.turnId, event.id]);
  const liveCalls = new Map(live.filter(event => event.kind === "tool").map(event => [keyOf(event), event]));
  const merged = recent.map(event => {
    const key = keyOf(event);
    if (event.kind !== "tool" || !event.hasCallId || !liveCalls.has(key)) return event;
    const current = liveCalls.get(key);
    liveCalls.delete(key);
    return current.inFlight && !event.inFlight ? event : current;
  });
  return merged.concat([...liveCalls.values()]);
}

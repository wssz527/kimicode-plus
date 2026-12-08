import { classifyFailure, CANCELLED_STATUSES, displayableErrorCode, extractExitCode, extractToolErrorDetail, extractToolName, isToolCallFailure, safeDisplayableHttpStatus } from "./errors.js";
import { finiteNumber, firstNonEmptyLine, normalizeStatusToken, serverMatcher, stripAnsi } from "./normalize.js";
import { errorFingerprint, eventTargetSignature, fingerprintHash, normalizeErrorCore, shellCwdFromInput } from "./clusters.js";

function buildTimeline(view, historyPages, matchServer, redactor, { tools, projections, turnDetails }) {
  const timeline = [];
  const turnMetaById = new Map();
  const turnOrder = new Map();
  let orderCounter = 0;

  const turns = Array.isArray(view?.turns) ? view.turns : [];
  for (let i = 0; i < turns.length; i += 1) {
    const t = turns[i];
    if (!t || typeof t !== "object") continue;
    const tid = String(t.turn_id || t.turnId || `turn-${i + 1}`).trim();
    const ordinal = finiteNumber(t.ordinal);
    turnMetaById.set(tid, {
      turnId: tid,
      ordinal,
      index: i + 1,
      startedAt: t.started_at || t.startedAt || "",
      endedAt: t.ended_at || t.endedAt || "",
      error: t.error || null,
    });
    if (!turnOrder.has(tid)) {
      turnOrder.set(tid, ordinal !== null ? ordinal : ++orderCounter);
    }
  }

  const allMessages = [];
  const seenMessageIds = new Set();

  // Merge history pages (older first) with live view messages
  const orderedPages = [...historyPages].reverse();
  for (const page of orderedPages) {
    const msgs = Array.isArray(page?.messages) ? page.messages : [];
    for (const msg of msgs) {
      if (!msg || typeof msg !== "object") continue;
      const mid = String(msg.id || msg.ordinal || "").trim();
      if (mid && seenMessageIds.has(mid)) continue;
      if (mid) seenMessageIds.add(mid);
      allMessages.push(msg);
    }
  }

  const viewMessages = Array.isArray(view?.messages) ? view.messages : [];
  for (const msg of viewMessages) {
    if (!msg || typeof msg !== "object") continue;
    const mid = String(msg.id || msg.ordinal || "").trim();
    if (mid && seenMessageIds.has(mid)) continue;
    if (mid) seenMessageIds.add(mid);
    allMessages.push(msg);
  }

  const seenEventKeys = new Set();
  let eventScope = "";
  const scopedTurns = new Map();
  function pushTurnError(event) {
    const fingerprint = normalizeErrorCore(firstNonEmptyLine(event.detail, Infinity));
    const key = JSON.stringify([event.turnId || event.id, event.codeFingerprint || event.errorCode, fingerprint]);
    if (seenEventKeys.has(key)) return;
    seenEventKeys.add(key);
    event.id = `${event.id}:${fingerprintHash(key)}`;
    event.classification = classifyFailure(event);
    timeline.push({ ...event, scope: scopedTurns.get(event.turnId) ?? eventScope });
  }
  let inferredRound = 0;

  function resolveRoundLabel(turnId) {
    if (turnId && turnMetaById.has(turnId)) {
      const meta = turnMetaById.get(turnId);
      if (meta.ordinal !== null) return `第 ${meta.ordinal} 轮`;
      return `第 ${meta.index} 轮`;
    }
    if (turnId) {
      if (!turnOrder.has(turnId)) {
        turnOrder.set(turnId, ++orderCounter);
      }
      return `第 ${turnOrder.get(turnId)} 轮`;
    }
    return inferredRound > 0 ? `第 ${inferredRound} 轮` : "当前会话";
  }

  function normalizeTurnDetail(raw, rawCode, fallback) {
    const previous = turnDetails.get(raw);
    if (previous?.rawCode === rawCode && previous.fallback === fallback) return previous.value;
    const code = redactor.text(String(rawCode || "").trim());
    const value = {
      errorCode: displayableErrorCode(code),
      codeFingerprint: code ? fingerprintHash(normalizeErrorCore(code)) : "",
      detail: redactor.value(stripAnsi(fallback).trim()),
    };
    value.firstLine = firstNonEmptyLine(value.detail, 180) || "回合返回异常";
    turnDetails.set(raw, { rawCode, fallback, value });
    return value;
  }

  function pushToolRecord(tc, msg, fallbackTurnId, seqIdx) {
    if (!tc || typeof tc !== "object") return;
    const turnId = String(tc.turnId || tc.turn_id || msg?.turnId || msg?.turn_id || fallbackTurnId || "").trim();
    const rawId = String(tc.id || tc.call_id || tc.item_id || "").trim();
    const position = String(msg?.id || msg?.ordinal || msg?.at || msg?.created_at || "");
    const id = rawId || (position ? `${position}:${String(seqIdx).split("-").at(-1)}` : `tool:${seqIdx}`);
    let normalized = tools.get(tc);
    if (!normalized) {
      const name = redactor.text(extractToolName(tc, msg));
      if (!name) return;
      const mcpServer = redactor.text(matchServer(name));
      const status = normalizeStatusToken(tc.status || tc.outcome || tc.state);
      const failed = isToolCallFailure(tc, msg, status);
      const terminalSuccess = !CANCELLED_STATUSES.has(status) && !["running", "in_progress", "pending", "started", "queued"].includes(status)
        && (Boolean(status) && status !== "unknown" || tc.ok === true || tc.success === true
          || tc.output != null || tc.result != null || tc.type === "tool_result" || msg?.role === "tool");
      if (!failed && !terminalSuccess) return;
      const rawInput = tc.input ?? tc.arguments ?? tc.input_text ?? tc.function?.arguments;
      const input = redactor.value(typeof rawInput === "string" ? stripAnsi(rawInput) : rawInput);
      normalized = { kind: failed ? "tool_error" : "success", toolName: name, mcpServer, input, cwd: shellCwdFromInput(input) };
      if (failed) {
        const detail = redactor.value(extractToolErrorDetail(tc, msg));
        const rawErrorCode = String(tc.errorCode || tc.error_code || tc.error?.code || msg?.errorCode || "").trim();
        Object.assign(normalized, {
          status: status || "failed",
          errorCode: displayableErrorCode(redactor.text(rawErrorCode)),
          exitCode: extractExitCode(tc, msg, detail),
          firstLine: firstNonEmptyLine(detail, 180) || "工具调用失败",
          detail,
          at: tc.endedAt || tc.ended_at || tc.startedAt || tc.started_at || msg?.at || msg?.created_at || "",
          retryOf: String(tc.retryOf ?? tc.retry_of ?? "").trim(),
          parentCallId: String(tc.parentCallId ?? tc.parent_call_id ?? "").trim(),
          attempt: finiteNumber(tc.attempt, tc.attemptNumber, tc.attempt_number),
        });
        normalized.classification = classifyFailure(normalized);
      }
      normalized.target = eventTargetSignature(normalized);
      if (failed) normalized.fingerprint = errorFingerprint(normalized);
      tools.set(tc, normalized);
    }
    const key = JSON.stringify([turnId, id, normalized.kind, normalized.toolName, normalized.fingerprint || ""]);
    if (seenEventKeys.has(key)) return;
    seenEventKeys.add(key);
    const scope = scopedTurns.get(turnId) ?? eventScope;
    const roundLabel = resolveRoundLabel(turnId);
    const cached = projections.get(normalized);
    if (cached?.id === id && cached.turnId === turnId && cached.scope === scope && cached.roundLabel === roundLabel) {
      timeline.push(cached);
    } else {
      const event = { ...normalized, id, turnId, scope, roundLabel };
      projections.set(normalized, event);
      timeline.push(event);
    }
  }

  for (let i = 0; i < allMessages.length; i += 1) {
    const msg = allMessages[i];
    const role = normalizeStatusToken(msg.role);
    const turnId = String(msg.turnId || msg.turn_id || "").trim();

    if (role === "user") {
      inferredRound += 1;
      if (turnId && !turnOrder.has(turnId)) {
        turnOrder.set(turnId, inferredRound);
      }
      eventScope = String(msg.id || msg.ordinal || msg.at || turnId || i);
      if (turnId) scopedTurns.set(turnId, eventScope);
      continue;
    }

    if (role === "error" || ((msg.errorCode || msg.error_code) && !msg.tool && !msg.toolCalls?.length && !msg.tool_calls?.length)) {
      const turnMeta = turnId ? turnMetaById.get(turnId) : null;
      const details = normalizeTurnDetail(msg, msg.errorCode || msg.error_code || turnMeta?.error?.code,
        msg.text || turnMeta?.error?.message || "回合执行失败");
      const statusCode = safeDisplayableHttpStatus(finiteNumber(msg.statusCode, msg.status_code, turnMeta?.error?.status_code));

      const event = {
        kind: "turn_error",
        id: String(msg.id || `${turnId || `msg-${i}`}-error`),
        turnId,
        roundLabel: resolveRoundLabel(turnId),
        toolName: "回合执行（Turn）",
        mcpServer: "",
        status: "error",
        ...details,
        errorCode: details.errorCode || (statusCode ? `HTTP ${statusCode}` : ""),
        exitCode: null,
        statusCode,
        input: null,
        at: msg.at || turnMeta?.endedAt || turnMeta?.startedAt || "",
      };
      pushTurnError(event);
      continue;
    }

    const calls = Array.isArray(msg.toolCalls)
      ? msg.toolCalls
      : (Array.isArray(msg.tool_calls) ? msg.tool_calls : []);
    if (calls.length > 0) {
      for (let j = 0; j < calls.length; j += 1) {
        pushToolRecord(calls[j], msg, turnId, `${i}-${j}`);
      }
    } else if (role === "tool" || msg.tool || msg.type === "tool_result") {
      pushToolRecord(msg, msg, turnId, `${i}`);
    }
  }

  // Also sweep view.turns for any turn.error or nested turn.items not reflected in messages
  for (let i = 0; i < turns.length; i += 1) {
    const turn = turns[i];
    if (!turn || typeof turn !== "object") continue;
    const tid = String(turn.turn_id || turn.turnId || `turn-${i + 1}`).trim();

    if (!scopedTurns.has(tid)) scopedTurns.set(tid, "");
    if (Array.isArray(turn.items)) {
      for (let j = 0; j < turn.items.length; j += 1) {
        const item = turn.items[j];
        if (!item || typeof item !== "object") continue;
        if (item.type === "tool_call" || item.type === "tool_result") {
          pushToolRecord(item, item, tid, `t${i}-i${j}`);
        }
      }
    }

    if (turn.error && typeof turn.error === "object") {
      const details = normalizeTurnDetail(turn.error, turn.error.code, turn.error.message || turn.error.code || "回合执行失败");
      const statusCode = safeDisplayableHttpStatus(finiteNumber(turn.error.status_code, turn.error.statusCode));
      const event = {
        kind: "turn_error",
        id: `${tid}-error`,
        turnId: tid,
        roundLabel: resolveRoundLabel(tid),
        toolName: "回合执行（Turn）",
        mcpServer: "",
        status: "error",
        ...details,
        errorCode: details.errorCode || (statusCode ? `HTTP ${statusCode}` : ""),
        exitCode: null,
        statusCode,
        input: null,
        at: turn.ended_at || turn.started_at || "",
      };
      pushTurnError(event);
    }
  }

  if (typeof view?.turnsError === "string" && view.turnsError.trim()) {
    const detail = redactor.value(stripAnsi(view.turnsError).trim());
    const event = {
      kind: "turn_error",
      id: "turns-failed-stream",
      turnId: "",
      roundLabel: "会话状态",
      toolName: "回合流（Turns）",
      mcpServer: "",
      status: "error",
      errorCode: "turns.failed",
      exitCode: null,
      firstLine: firstNonEmptyLine(detail, 180),
      detail,
      input: null,
      at: view?.session?.updated_at || "",
    };
    pushTurnError(event);
  }

  return timeline;
}

export function createTimelineCache(redactor) {
  let matcher;
  let memo;
  return (view, pages, knownServers) => {
    if (matcher !== knownServers) {
      matcher = knownServers;
      memo = { tools: new WeakMap(), projections: new WeakMap(), turnDetails: new WeakMap() };
    }
    return buildTimeline(view, pages, serverMatcher(knownServers), redactor, memo);
  };
}

export function extractFailureTimeline(view, historyPages = [], knownServers = [], redactor) {
  return createTimelineCache(redactor)(view, historyPages, knownServers);
}

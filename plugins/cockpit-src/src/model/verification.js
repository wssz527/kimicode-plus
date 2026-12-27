import { collectOrderedMessages, extractHistoryRecords } from "../../../ledger-src/src/services/history.js";
import { prepareCommand } from "../../../ledger-src/src/model/command-classify.js";
import { finiteInt, normalizedStatus, parseTimestampMs } from "../../../ledger-src/src/model/format.js";

const MAX_TURNS = 256;
const MAX_MESSAGES = 256;
const MAX_TOOL_CALLS_PER_MESSAGE = 64;
const MAX_COMMANDS_TO_INSPECT = 64;
const MAX_COMMAND_CHARS = 4096;
const MAX_OUTPUT_CHARS = 16384;
const MAX_OUTPUT_BLOCKS = 32;

const LABELS = Object.freeze({
  test: Object.freeze({
    ok: "最近测试 · 退出码 0",
    error: "最近测试 · 失败",
    timeout: "最近测试 · 超时",
    unknown: "测试结果待核对",
    stale: "测试后待复测",
  }),
  build: Object.freeze({
    ok: "最近构建 · 退出码 0",
    error: "最近构建 · 失败",
    timeout: "最近构建 · 超时",
    unknown: "构建结果待核对",
    stale: "构建后待复测",
  }),
  lint: Object.freeze({
    ok: "最近校验 · 退出码 0",
    error: "最近校验 · 失败",
    timeout: "最近校验 · 超时",
    unknown: "校验结果待核对",
    stale: "校验后待复测",
  }),
  verify: Object.freeze({
    ok: "最近验收 · 退出码 0",
    error: "最近验收 · 失败",
    timeout: "最近验收 · 超时",
    unknown: "验收结果待核对",
    stale: "验收后待复测",
  }),
});

const MAIN_AGENT_ID = "main";
const FOREIGN_ROLE_RE = /(?:subagent|sidechain|delegate|worker|peer|other[_-]?agent|foreign)/i;
const SUBAGENT_TOOL_RE = /^(?:subagent|agent|task|delegate|spawn_?agent|invoke_?subagent|dispatch_?agent|worker|swarm|send_?message|run_?subagent|call_?agent)$/i;

const FOREIGN_ID_KEYS = [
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
  "peer_id",
];

const EDIT_TOOL_NAMES = new Set([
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
  "applyedits",
]);

const TIMEOUT_STATUSES = new Set(["timeout", "timed_out"]);
const FAILED_STATUS_SET = new Set([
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
  "killed",
]);

const INFLIGHT_STATUS_SET = new Set([
  "running",
  "pending",
  "in_progress",
  "waiting",
  "awaiting_approval",
  "started",
  "queued",
  "streaming",
  "executing",
  "active",
]);

const OUTPUT_TIMEOUT_RE = /(?:^|\n)\s*(?:(?:command|process|execution|operation|task)\s+timed\s+out\b|timed\s+out\s+after\b|error:\s*ETIMEDOUT\b|(?:命令|执行|进程)超时)/i;
const ERROR_TIMEOUT_RE = /\b(?:timed?\s*out|ETIMEDOUT|timeout)\b|超时/i;
const BACKGROUND_START_RE = /(?:^|\n)task_id:\s*\S+[\s\S]{0,600}?(?:^|\n)status:\s*(?:running|pending|queued|starting)\b/i;
const BACKGROUND_HINT_RE = /(?:automatic_notification:\s*true|human_shell_hint:|runs in the background|moved this task to the background|started in background|running in background|completion arrives automatically)/i;

function nonEmptyString(value) {
  return typeof value === "string" ? value.trim() : "";
}

function objectOf(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

function hasStatus(obj, statuses) {
  return !!obj && [obj.status, obj.outcome, obj.state].some(value => statuses.has(normalizedStatus(value)));
}

// The ledger selects the first available code. A positive receipt also needs
// every other explicit exit field to agree with it.
const EXIT_FIELDS = ["exitCode", "exit_code", "returnCode", "return_code", "returncode", "exitStatus", "exit_status"];
function hasConflictingExit(call) {
  return [call, call.output, call.result, call.metadata, call.meta, call.details, call.error].some(obj =>
    objectOf(obj) && EXIT_FIELDS.some(key => obj[key] != null && finiteInt(obj[key]) !== 0));
}

function turnIdOf(item) {
  return nonEmptyString(item?.turnId || item?.turn_id);
}

function sessionIdOf(item) {
  return nonEmptyString(item?.sessionId || item?.session_id);
}

function hasForeignAgent(item, expected) {
  const nested = objectOf(item.agent);
  const ids = [item.agentId, item.agent_id, nested ? nested.id || nested.name : item.agent];
  if (!ids.some(nonEmptyString)) ids.push(item.agentName, item.agent_name);
  return ids.some(id => nonEmptyString(id) && id.trim().toLowerCase() !== expected);
}

const MCP_EDIT_SUFFIX_RE = /(?:^|_)(?:edit_?file|write_?file|multi_?edit|notebook_?edit|apply_?patch|apply_?edits|str_replace_editor|write_to_file|replace_file_content|multi_replace_file_content|create_file|update_file|modify_file|delete_file|remove_file|save_file|file_edit|file_write|fs_write)$/;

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
  return (
    SUBAGENT_TOOL_RE.test(tail)
    || SUBAGENT_TOOL_RE.test(stripped)
    || /(?:subagent|spawn_?agent|invoke_?subagent|dispatch_?agent)/i.test(lower)
  );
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
  if (
    item.isSubagent === true
    || item.is_subagent === true
    || item.subagent === true
    || item.fromSubagent === true
    || item.from_subagent === true
    || item.isSidechain === true
    || item.is_sidechain === true
    || item.sidechain === true
    || item.delegated === true
    || item.isDelegated === true
    || item.is_delegated === true
    || item.external === true
    || item.foreign === true
  ) {
    return true;
  }
  if (typeof item.subagent === "string" && item.subagent.trim()) return true;
  for (const key of FOREIGN_ID_KEYS) {
    if (nonEmptyString(item[key])) return true;
  }
  for (const key of ["role", "source", "origin", "actor", "sender"]) {
    const val = nonEmptyString(item[key]);
    if (val && FOREIGN_ROLE_RE.test(val)) return true;
  }
  const sid = sessionIdOf(item);
  if (ctx.sessionId && sid && sid !== ctx.sessionId) return true;
  return hasForeignAgent(item, ctx.agentId);
}

function boundText(text, limit = MAX_OUTPUT_CHARS) {
  if (typeof text !== "string" || text.length <= limit) return { text, truncated: false };
  const head = Math.floor(limit / 2);
  const tail = limit - head;
  return { text: `${text.slice(0, head)}\n...\n${text.slice(text.length - tail)}`, truncated: true };
}

function boundOutputValue(value) {
  if (typeof value === "string") {
    const res = boundText(value, MAX_OUTPUT_CHARS);
    return { value: res.text, truncated: res.truncated };
  }
  if (Array.isArray(value)) {
    let truncated = value.length > MAX_OUTPUT_BLOCKS;
    const half = Math.floor(MAX_OUTPUT_BLOCKS / 2);
    const slice = truncated
      ? value.slice(0, half).concat(value.slice(-(MAX_OUTPUT_BLOCKS - half)))
      : value;
    const itemLimit = Math.floor(MAX_OUTPUT_CHARS / 4);
    const bounded = slice.map(item => {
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
    for (const key of ["stdout", "stderr", "output", "text", "content", "message", "error"]) {
      if (typeof next[key] === "string") {
        const res = boundText(next[key], MAX_OUTPUT_CHARS);
        if (res.truncated) truncated = true;
        next[key] = res.text;
      }
    }
    return { value: next, truncated };
  }
  return { value, truncated: false };
}

function turnTimestamp(turn) {
  return parseTimestampMs(
    turn?.ended_at
    || turn?.endedAt
    || turn?.started_at
    || turn?.startedAt
    || turn?.created_at
    || turn?.createdAt,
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
  if (rawMessages.length <= MAX_MESSAGES) return rawMessages;
  const { first, last } = peekEdgeObjects(rawMessages);
  if (first && last && first !== last) {
    const fTid = turnIdOf(first);
    const lTid = turnIdOf(last);
    const fOrd = fTid && turnOrdMap.has(fTid) ? turnOrdMap.get(fTid) : null;
    const lOrd = lTid && turnOrdMap.has(lTid) ? turnOrdMap.get(lTid) : null;
    if (fOrd !== null && lOrd !== null && fOrd !== lOrd) {
      return fOrd > lOrd ? rawMessages.slice(0, MAX_MESSAGES) : rawMessages.slice(-MAX_MESSAGES);
    }
    const fTs = parseTimestampMs(first.at || first.created_at) || (fTid ? (turnTsMap.get(fTid) || 0) : 0);
    const lTs = parseTimestampMs(last.at || last.created_at) || (lTid ? (turnTsMap.get(lTid) || 0) : 0);
    if (fTs > 0 && lTs > 0 && fTs !== lTs) {
      return fTs > lTs ? rawMessages.slice(0, MAX_MESSAGES) : rawMessages.slice(-MAX_MESSAGES);
    }
  }
  return null;
}

function hasTruncatedFlag(obj) {
  if (!obj || typeof obj !== "object") return false;
  return Boolean(
    obj.truncated === true
    || obj.isTruncated === true
    || obj.is_truncated === true
    || obj.outputTruncated === true
    || obj.output_truncated === true
    || obj.commandTruncated === true
    || obj.command_truncated === true
    || obj.inputTruncated === true
    || obj.input_truncated === true
    || obj.toolCallsTruncated === true
    || obj.tool_calls_truncated === true
    || obj.partial === true
    || obj.incomplete === true,
  );
}

function sanitizeMessages(rawMessages, ctx, foreignTurnIds) {
  const sanitized = [];
  for (const msg of rawMessages) {
    if (!msg || typeof msg !== "object") continue;
    if (isForeignRecord(msg, ctx)) continue;
    const tid = turnIdOf(msg);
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
          text: "",
        });
      }
      continue;
    }

    const msgTruncated = hasTruncatedFlag(msg);
    let toolCalls;
    if (Array.isArray(msg.toolCalls) && msg.toolCalls.length > 0) {
      const boundedCalls = msg.toolCalls.length > MAX_TOOL_CALLS_PER_MESSAGE
        ? msg.toolCalls.slice(-MAX_TOOL_CALLS_PER_MESSAGE)
        : msg.toolCalls;
      toolCalls = [];
      for (const call of boundedCalls) {
        if (!call || typeof call !== "object") continue;
        if (isForeignRecord(call, ctx)) continue;
        const callTid = turnIdOf(call);
        if (callTid && foreignTurnIds.has(callTid)) continue;
        const callName = nonEmptyString(isTool ? (call.name || msg.tool) : call.name);
        if (isSubagentToolName(callName)) continue;
        if (isEditToolName(callName)) {
          if (!isDeniedCall(call)) {
            toolCalls.push({
              id: call.id,
              name: "edit_file",
              turnId: callTid || tid,
            });
          }
          continue;
        }
        const nextCall = { ...call };
        if (callTid && !nextCall.turnId) nextCall.turnId = callTid;
        let outputTruncated = false;
        if (nextCall.output !== undefined) {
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
      text: "",
    };
    if (isTool) {
      if (msg.tool !== undefined) nextMsg.tool = msg.tool;
      if (msg.input !== undefined) nextMsg.input = msg.input;
      if (typeof msg.text === "string") {
        const bounded = boundText(msg.text, MAX_OUTPUT_CHARS);
        nextMsg.text = bounded.text;
        if (bounded.truncated) nextMsg._textBounded = true;
      }
    }
    if (msgTruncated) nextMsg._msgTruncated = true;
    if (toolCalls !== undefined) nextMsg.toolCalls = toolCalls;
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
  const turnIdSet = new Set();
  const addTurnId = tid => {
    if (!tid || turnIdSet.has(tid)) return;
    turnIdSet.add(tid);
    turnIds.push(tid);
  };

  for (const turn of sanitizedTurns) addTurnId(turnIdOf(turn));
  for (const msg of orderedMessages) {
    const tid = turnIdOf(msg);
    addTurnId(tid);
    if (tid) {
      const msgTs = parseTimestampMs(msg.at || msg.created_at);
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
    const allHaveOrd = turnIds.every(tid => turnOrdinalMap.has(tid));
    const allHaveTs = turnIds.every(tid => (effectiveTimeMap.get(tid) || 0) > 0);
    if (allHaveOrd) {
      const ordWinners = uniqueMaxBy(turnIds, tid => turnOrdinalMap.get(tid));
      if (ordWinners.length === 1) {
        latestTurnId = ordWinners[0];
      } else if (ordWinners.every(tid => (effectiveTimeMap.get(tid) || 0) > 0)) {
        const tsWinners = uniqueMaxBy(ordWinners, tid => effectiveTimeMap.get(tid));
        if (tsWinners.length === 1) latestTurnId = tsWinners[0];
      }
    } else if (allHaveTs) {
      const tsWinners = uniqueMaxBy(turnIds, tid => effectiveTimeMap.get(tid));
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
    if (turnIdOf(orderedMessages[i]) === latestTurnId) {
      lastIdxOfLatest = i;
      break;
    }
  }

  const latestTs = effectiveTimeMap.get(latestTurnId) || 0;
  for (let i = 0; i < orderedMessages.length; i += 1) {
    const msg = orderedMessages[i];
    if (turnIdOf(msg) || normalizedStatus(msg?.role) !== "user") continue;
    const msgTs = parseTimestampMs(msg.at || msg.created_at);
    if ((lastIdxOfLatest >= 0 && i > lastIdxOfLatest) || (latestTs > 0 && msgTs >= latestTs)) {
      return { turnId: latestTurnId, messages: [] };
    }
  }

  const currentMessages = [];
  for (const msg of orderedMessages) {
    if (turnIdOf(msg) !== latestTurnId) continue;
    if (Array.isArray(msg.toolCalls)) {
      const filteredCalls = msg.toolCalls.filter(call => {
        const callTid = turnIdOf(call);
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
  const byId = new Map();
  const ambiguousIds = new Set();
  let synthSeq = 0;

  const indexedMessages = messages.map(msg => {
    if (!Array.isArray(msg?.toolCalls) || msg.toolCalls.length === 0) return msg;
    const nextCalls = msg.toolCalls.map(call => {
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
  const hasOutput = call.output !== undefined && call.output !== null && call.output !== "";
  if (typeof call.output === "string" && call.output) return call.output;
  const outObj = objectOf(call.output);
  if (outObj) {
    const parts = [];
    for (const key of ["stdout", "stderr", "output", "text", "content", "message", "error"]) {
      if (typeof outObj[key] === "string" && outObj[key]) parts.push(outObj[key]);
    }
    if (parts.length > 0) return parts.join("\n");
  }
  if (!hasOutput && typeof call.error === "string" && call.error) return call.error;
  if (!hasOutput && (call.error === undefined || call.error === null)
    && normalizedStatus(rawEntry.msg?.role) === "tool" && typeof rawEntry.msg?.text === "string" && rawEntry.msg.text) {
    return rawEntry.msg.text;
  }
  return String(fallbackPreview ?? "");
}

function isTimedOutCall(rawCall, outputText) {
  const outObj = objectOf(rawCall?.output);
  if (hasStatus(rawCall, TIMEOUT_STATUSES) || hasStatus(outObj, TIMEOUT_STATUSES)) return true;
  if (
    rawCall?.timedOut === true
    || rawCall?.timed_out === true
    || rawCall?.isTimeout === true
    || rawCall?.is_timeout === true
    || outObj?.timedOut === true
    || outObj?.timed_out === true
    || outObj?.isTimeout === true
    || outObj?.is_timeout === true
  ) {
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
  const checkFlags = obj => Boolean(
    obj
    && (
      obj.isError === true
      || obj.is_error === true
      || obj.failed === true
      || obj.ok === false
      || obj.success === false
      || obj.aborted === true
      || obj.cancelled === true
      || obj.canceled === true
      || obj.killed === true
      || nonEmptyString(obj.signal) !== ""
      || (obj.error !== undefined && obj.error !== null && obj.error !== false && obj.error !== "")
      || nonEmptyString(obj.errorCode) !== ""
      || nonEmptyString(obj.error_code) !== ""
    ),
  );
  return checkFlags(rawCall) || checkFlags(outObj);
}

function isInflightCall(rawCall, verdict, outputText) {
  if (verdict === "running") return true;
  if (!rawCall || typeof rawCall !== "object") return false;
  const outObj = objectOf(rawCall.output);
  if (hasStatus(rawCall, INFLIGHT_STATUS_SET) || hasStatus(outObj, INFLIGHT_STATUS_SET)) return true;
  const checkRunning = obj => Boolean(
    obj
    && (
      obj.running === true
      || obj.inProgress === true
      || obj.in_progress === true
      || obj.pending === true
      || obj.queued === true
      || obj.streaming === true
      || obj.completed === false
      || obj.done === false
      || obj.finished === false
    ),
  );
  if (checkRunning(rawCall) || checkRunning(outObj)) return true;
  const rawInput = objectOf(rawCall.input ?? rawCall.arguments);
  const isBg = Boolean(
    rawCall.run_in_background === true
    || rawCall.runInBackground === true
    || rawCall.background === true
    || rawInput?.run_in_background === true
    || rawInput?.runInBackground === true
    || rawInput?.background === true
    || outObj?.background === true,
  );
  const text = String(outputText ?? "");
  if (BACKGROUND_START_RE.test(text)) return true;
  if (isBg && (!nonEmptyString(rawCall.endedAt || rawCall.ended_at) || BACKGROUND_HINT_RE.test(text) || !text.trim())) {
    return true;
  }
  return false;
}

function isTruncatedEvidence(rawEntry) {
  if (!rawEntry?.call) return true;
  const { call, msg } = rawEntry;
  const outObj = objectOf(call.output);
  const inObj = objectOf(call.input ?? call.arguments);
  const usedToolFallbackText = (call.output === undefined || call.output === null || call.output === "")
    && (call.error === undefined || call.error === null)
    && normalizedStatus(msg?.role) === "tool";
  return Boolean(
    call._outputBounded
    || msg?._msgTruncated
    || (usedToolFallbackText && msg?._textBounded)
    || hasTruncatedFlag(call)
    || hasTruncatedFlag(outObj)
    || hasTruncatedFlag(inObj),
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

export function verificationForView(view) {
  if (!view || typeof view !== "object") return null;

  const ctx = {
    sessionId: nonEmptyString(
      view.sessionId || view.session_id || view.session?.sessionId || view.session?.session_id || view.session?.id || view.id,
    ),
    agentId: MAIN_AGENT_ID,
    repoRoot: nonEmptyString(
      view.repoRoot || view.repo_root || view.cwd || view.workspace || view.session?.repoRoot || view.session?.cwd,
    ),
  };

  if (isForeignRecord(view, ctx) || isForeignRecord(view.session, ctx)) return null;

  const boundedRawTurns = sliceBoundedTurns(view.turns);
  if (boundedRawTurns === null) return null;
  const sanitizedTurns = [];
  const foreignTurnIds = new Set();
  const preOrdMap = new Map();
  const preTsMap = new Map();

  for (const turn of boundedRawTurns) {
    if (!turn || typeof turn !== "object") continue;
    const tid = turnIdOf(turn);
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

  // Slicing turns can remove the older edge needed to order a long message list.
  // Keep just the two endpoint scores for this decision, never their messages.
  if (view.turns?.length > MAX_TURNS && view.messages?.length > MAX_MESSAGES) {
    const { first, last } = peekEdgeObjects(view.turns);
    for (const edge of [first, last]) {
      const id = turnIdOf(edge);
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
    turnTimeMap: ordered.turnTimeMap,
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
    if (
      !rawEntry
      || hasConflictingExit(rawCall)
      || hasLaterOverlongCommand
      || isTruncatedEvidence(rawEntry)
      || lastVerification.noTestsRan
      || hasNoExecutedTests(category, fullOutput)
    ) {
      return { label: categoryLabels.unknown, tone: "unknown" };
    }
    return { label: categoryLabels.ok, tone: "ok" };
  }

  return { label: categoryLabels.unknown, tone: "unknown" };
}

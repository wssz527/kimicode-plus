import { finiteInt, finiteNumber, normalizedStatus, parseJsonObjectSafe, parseTimestampMs, truncateOutput } from "../model/format.js";
import { evaluateCommandVerdict } from "../model/verdict.js";

const COMMAND_TOOL_NAMES = new Set([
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
  "shell_tool",
]);

const NON_COMMAND_TOOL_HINT = /(read_?file|write_?file|edit_?file|multi_?edit|grep|glob|find_?by|search_?web|fetch_?url|list_?dir|todo|notify|ask_?question|browser|screenshot|image)/i;

function extractCommandStringFromRawText(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const keyMatch = /"(?:command|commandLine|CommandLine|command_line|cmd|script|shell_command)"\s*:\s*"((?:\\.|[^"\\])*)"/.exec(trimmed);
  if (keyMatch) {
    try {
      return JSON.parse(`"${keyMatch[1]}"`).trim();
    } catch {
      return keyMatch[1].replace(/\\n/g, "\n").replace(/\\"/g, "\"").trim();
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
    obj.cwd
    || obj.workdir
    || obj.workingDirectory
    || obj.working_directory
    || obj.dir
    || "",
  ).trim();

  const directKeys = ["command", "commandLine", "CommandLine", "command_line", "cmd", "script", "shell_command", "shellCommand", "code"];
  for (const key of directKeys) {
    const candidate = obj[key];
    if (typeof candidate === "string" && candidate.trim()) {
      return { command: candidate.trim(), cwd };
    }
    if (Array.isArray(candidate) && candidate.length > 0 && candidate.every(v => typeof v === "string")) {
      return { command: candidate.join(" ").trim(), cwd };
    }
  }

  if (Array.isArray(obj.argv) && obj.argv.length > 0) {
    return { command: obj.argv.map(v => String(v ?? "")).join(" ").trim(), cwd };
  }

  const nestedKeys = ["input", "arguments", "args", "params", "payload"];
  for (const key of nestedKeys) {
    if (obj[key] !== undefined && obj[key] !== obj) {
      const nested = extractCommandAndCwd(obj[key]);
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
    command
    && rawInput
    && typeof rawInput === "object"
    && (typeof rawInput.command === "string" || typeof rawInput.CommandLine === "string" || typeof rawInput.cmd === "string"),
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
          try { parts.push(JSON.stringify(item)); } catch {}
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
export function collectOrderedMessages(view, historyPages) {
  const turnOrdinalMap = new Map();
  const turnTimeMap = new Map();

  const registerTurnMeta = turn => {
    if (!turn || typeof turn !== "object") return;
    const tid = String(turn.turn_id || turn.turnId || "").trim();
    if (!tid) return;
    const ord = finiteInt(turn.ordinal);
    if (ord !== null) turnOrdinalMap.set(tid, ord);
    const ts = parseTimestampMs(turn.started_at || turn.startedAt || turn.created_at || turn.ended_at);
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

  // Group each page into turn-blocks so that if a page came in descending turn order
  // (e.g. ordinal 21 before ordinal 19), turns are ordered oldest -> newest while keeping
  // intra-turn item order intact.
  function reorderPageTurnBlocks(messages) {
    if (messages.length <= 1) return messages;
    const blocks = [];
    const blockByTurn = new Map();

    for (let idx = 0; idx < messages.length; idx += 1) {
      const msg = messages[idx];
      const tid = String(msg.turnId || "").trim();
      const key = tid || `__noturn_${blocks.length}`;
      if (tid && blockByTurn.has(tid)) {
        blockByTurn.get(tid).items.push(msg);
      } else {
        const block = {
          key,
          turnId: tid,
          ordinal: tid && turnOrdinalMap.has(tid) ? turnOrdinalMap.get(tid) : null,
          firstTs: parseTimestampMs(msg.at || msg.created_at) || (tid ? (turnTimeMap.get(tid) || 0) : 0),
          pagePos: blocks.length,
          items: [msg],
        };
        blocks.push(block);
        if (tid) blockByTurn.set(tid, block);
      }
    }

    const withOrdinal = blocks.filter(b => b.ordinal !== null);
    if (withOrdinal.length >= 2) {
      const firstOrd = withOrdinal[0].ordinal;
      const lastOrd = withOrdinal[withOrdinal.length - 1].ordinal;
      if (firstOrd > lastOrd) {
        blocks.reverse();
      }
    } else {
      const withTs = blocks.filter(b => b.firstTs > 0);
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
  const seen = new Map();
  for (const source of [...historyPages].reverse().concat(view)) {
    if (!Array.isArray(source?.messages)) continue;
    for (const msg of reorderPageTurnBlocks(source.messages.filter(Boolean))) {
      const key = msg.id && JSON.stringify([msg.id, msg.role, msg.tool]);
      const previous = key ? seen.get(key) : undefined;
      if (previous === undefined) {
        if (key) seen.set(key, merged.length);
        merged.push(msg);
      } else {
        const old = merged[previous];
        const richness = item => (item.text || "").length + (item.toolCalls?.length || 0) * 50;
        if (richness(msg) >= richness(old)) merged[previous] = msg;
      }
    }
  }

  return { messages: merged, turnOrdinalMap, turnTimeMap };
}

export function extractHistoryRecords({ messages, turnOrdinalMap, turnTimeMap }) {

  const commands = [];
  const assistantMessages = [];
  const editSeqs = [];
  const seenCmdKey = new Set();
  let seq = 0;

  const EDIT_TOOL_NAMES = new Set([
    "edit", "write", "edit_file", "write_file", "multiedit", "multi_edit",
    "notebookedit", "notebook_edit", "apply_patch", "str_replace_editor", "patch",
  ]);

  function recordCommandCall(rawCall, parentMsg) {
    if (!rawCall || typeof rawCall !== "object") return;
    const callId = String(rawCall.id || parentMsg.id || "").trim();
    const toolName = normalizeToolName(rawCall.name || parentMsg.tool);

    if (EDIT_TOOL_NAMES.has(toolName.toLowerCase())) {
      seq += 1;
      editSeqs.push(seq);
      return;
    }

    const rawInput = rawCall.input ?? rawCall.arguments ?? parentMsg.input;
    if (!isCommandTool(toolName, rawInput)) return;

    const { command, cwd } = extractCommandAndCwd(rawInput);
    if (!command) return;

    const fallbackToolText =
      normalizedStatus(parentMsg?.role) === "tool" && typeof parentMsg?.text === "string"
        ? (/^\s*[（(]\s*(?:ended|completed|output|)\s*[）)]\s*$/i.test(parentMsg.text) ? "" : parentMsg.text)
        : "";
    const outputText = stringifyOutputValue(
      rawCall.output !== undefined && rawCall.output !== null && rawCall.output !== ""
        ? rawCall.output
        : (rawCall.error !== undefined && rawCall.error !== null
          ? rawCall.error
          : fallbackToolText),
    );

    const dedupeKey = callId ? `call:${callId}:${command}` : "";
    if (dedupeKey && seenCmdKey.has(dedupeKey)) return;
    if (dedupeKey) seenCmdKey.add(dedupeKey);

    const turnId = String(rawCall.turnId || rawCall.turn_id || parentMsg?.turnId || parentMsg?.turn_id || "").trim();
    const verdictInfo = evaluateCommandVerdict(rawCall, outputText);
    const startedAt = rawCall.startedAt || rawCall.started_at || parentMsg?.at || "";
    const endedAt = rawCall.endedAt || rawCall.ended_at || "";
    const at = endedAt || startedAt || (turnId ? (turnTimeMap.get(turnId) || "") : "");
    let durationMs = finiteNumber(rawCall.duration, rawCall.duration_ms, rawCall.durationMs);
    if (durationMs === null && startedAt && endedAt) {
      const sMs = parseTimestampMs(startedAt);
      const eMs = parseTimestampMs(endedAt);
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
      outputTotalChars: preview.totalChars,
    });
  }

  for (let i = 0; i < messages.length; i += 1) {
    const msg = messages[i];
    if (!msg || typeof msg !== "object") continue;
    const role = normalizedStatus(msg.role);
    const turnId = String(msg.turnId || "").trim();

    for (const toolCall of msg.toolCalls || []) recordCommandCall(toolCall, msg);

    if (role === "assistant") {
      const text = typeof msg.text === "string" ? msg.text : "";
      if (text.trim()) {
        seq += 1;
        assistantMessages.push({
          id: String(msg.id || `asst-${seq}`),
          seq,
          turnId,
          at: msg.at || msg.created_at || (turnId ? (turnTimeMap.get(turnId) || "") : ""),
          text,
        });
      }
    }
  }

  return { commands, assistantMessages, editSeqs };
}


export function createHistoryService(ctx) {
  const pageSize = 50;
  return {
    activeId: () => ctx.getActiveSessionId(),
    list: () => ctx.core.request("sessions.list", {}),
    view: id => ctx.core.request("sessions.view", { id }),
    page: (id, beforeOrdinal) => ctx.core.request("sessions.history", beforeOrdinal === undefined
      ? { id, pageSize } : { id, pageSize, beforeOrdinal }),
  };
}

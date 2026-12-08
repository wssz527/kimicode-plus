import { evaluateCommand } from './policy.js';
import { tokenizeCommand } from './shell-lexer.js';
import { isAbsolutePath, isPathWithinCwd, isWindowsPath, hasWindowsPathSyntax } from './path.js';
import { firstNonEmptyString, firstNonEmptyRawString, utf8ByteLength } from './text.js';
const ENDED_INTERACTION_STATUSES = new Set([
  "ended",
  "completed",
  "resolved",
  "approved",
  "rejected",
  "cancelled",
  "canceled",
  "dismissed",
  "closed",
]);

const ALLOWED_SHELL_TOOLS = new Set([
  "shell",
  "bash",
  "sh",
  "zsh",
  "cmd",
  "command",
  "runcommand",
  "executecommand",
  "execcommand",
  "terminal",
  "runshell",
  "shellcommand",
  "powershell",
]);

const WRITE_TOOL_NAMES = new Set([
  "writefile",
  "editfile",
  "deletefile",
  "strreplacefile",
  "replacefile",
  "multiedit",
  "patchfile",
  "applypatch",
  "notebookedit",
  "createfile",
  "removefile",
  "movefile",
  "renamefile",
  "updatefile",
  "savefile",
  "appendfile",
  "write",
  "edit",
  "delete",
  "patch",
  "replace",
  "unlinkfile",
]);

const WRITE_TOOL_KEYWORDS = [
  "write",
  "edit",
  "delete",
  "replace",
  "patch",
  "remove",
  "create",
  "rename",
  "move",
  "save",
  "append",
  "mkdir",
  "touch",
  "unlink",
];


function normalizeToolKey(toolName) {
  return String(toolName || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function classifyTool(toolName) {
  const raw = typeof toolName === "string" ? toolName.trim() : "";
  if (!raw) {
    return { allowed: false, code: "DISALLOWED_TOOL", reason: "无法识别待审批工具类型，交回人工确认" };
  }
  const key = normalizeToolKey(raw);
  if (WRITE_TOOL_NAMES.has(key) || WRITE_TOOL_KEYWORDS.some(word => key.includes(word))) {
    return { allowed: false, code: "WRITE_TOOL_BLOCKED", reason: `写文件或变更类工具（${raw}）禁止自动放行` };
  }
  if (!ALLOWED_SHELL_TOOLS.has(key)) {
    return { allowed: false, code: "DISALLOWED_TOOL", reason: `非命令行工具（${raw}）不在通行证放行范围内` };
  }
  return { allowed: true, code: "OK", reason: "" };
}


function evaluateApproval(approval, pass, nowMs = Date.now()) {
  const toolName = firstNonEmptyString(approval?.toolName, approval?.tool_name, approval?.tool);
  const command = firstNonEmptyRawString(approval?.command, approval?.cmd);
  const wdInfo = extractWorkingDirFromObject(approval, { includeTargetCwd: true });
  const hasConflictingCwd = Boolean(approval?.conflictingCwd || wdInfo.conflict);
  const targetCwd = hasConflictingCwd ? "" : wdInfo.value;
  const base = {
    toolName,
    command,
    targetCwd,
    matchedRule: "",
  };

  if (!pass || typeof pass !== "object") {
    return { ...base, allowed: false, code: "NO_PASS", reason: "当前会话未签发通行证" };
  }

  if (pass.revoked === true || pass.status === "revoked") {
    return { ...base, allowed: false, code: "REVOKED", reason: "通行证已撤销" };
  }

  if (!Number.isFinite(pass.expiresAt) || nowMs >= pass.expiresAt) {
    return { ...base, allowed: false, code: "EXPIRED", reason: "通行证已过期，自动作废" };
  }

  const approvalSessionId = firstNonEmptyString(approval?.sessionId, approval?.session_id);
  if (!pass.sessionId || !approvalSessionId || approvalSessionId !== pass.sessionId) {
    return { ...base, allowed: false, code: "SESSION_MISMATCH", reason: "跨会话审批禁止使用其他会话的通行证" };
  }

  const approvalSessionCwd = firstNonEmptyRawString(approval?.sessionCwd, approval?.session_cwd);
  if (approvalSessionCwd && !isPathWithinCwd(approvalSessionCwd, pass.cwd)) {
    return { ...base, allowed: false, code: "SESSION_CWD_MISMATCH", reason: `会话目录与通行证绑定目录不一致（${approvalSessionCwd}）` };
  }

  if (
    approval?.isQuestion
    || approval?.isPlanReview
    || approval?.kind === "question"
    || approval?.kind === "plan_review"
    || (Array.isArray(approval?.questions) && approval.questions.length > 0)
  ) {
    return { ...base, allowed: false, code: "NON_COMMAND_APPROVAL", reason: "交互提问或计划评审不在通行证自动放行范围" };
  }

  const toolCheck = classifyTool(toolName);
  if (!toolCheck.allowed) {
    return { ...base, allowed: false, code: toolCheck.code, reason: toolCheck.reason };
  }

  // 审批对象必须自带精确命令与工作目录：缺一或冲突即交回人工，绝不用模糊匹配或顺序猜测。
  if (!command) {
    return { ...base, allowed: false, code: "MISSING_COMMAND", reason: "审批对象未携带结构化命令参数，交回人工审批" };
  }
  if (hasConflictingCwd) {
    return { ...base, allowed: false, code: "CONFLICTING_CWD", reason: "审批对象携带多个不一致的工作目录参数，交回人工审批" };
  }
  if (!targetCwd) {
    return { ...base, allowed: false, code: "MISSING_CWD", reason: "审批对象未携带结构化工作目录，交回人工审批" };
  }

  const cmdResult = evaluateCommand(command, { pass, targetCwd });
  return {
    ...cmdResult,
    toolName,
  };
}

function tryParseJsonObject(raw) {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return null;
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

const CANDIDATE_PATH_KEYS = new Set([
  "path", "file", "file_path", "filepath", "target", "target_path", "targetpath",
  "dir", "directory", "cwd", "workdir", "working_dir", "workingdir", "workingdirectory", "working_directory",
  "paths", "files", "root", "src", "dst", "dest", "source", "destination",
  "output", "output_path", "outputpath", "notebook_path", "notebookpath",
]);

const WORKING_DIR_PRIORITY = [
  "targetcwd",
  "cwd",
  "workdir",
  "working_dir",
  "workingdir",
  "working_directory",
  "workingdirectory",
  "dir",
  "directory",
];

function extractWorkingDirFromObject(obj, { includeTargetCwd = false, includeDirAliases = false } = {}) {
  if (!obj || typeof obj !== "object") return { value: "", allValues: [], conflict: false };
  let bestRank = Infinity;
  let bestVal = "";
  const allValues = [];
  for (const [rawKey, val] of Object.entries(obj)) {
    if (typeof val !== "string" || !val.trim()) continue;
    const lowerKey = String(rawKey || "").toLowerCase();
    const rank = WORKING_DIR_PRIORITY.indexOf(lowerKey);
    if (rank === -1) continue;
    if (lowerKey === "targetcwd" && !includeTargetCwd) continue;
    if ((lowerKey === "dir" || lowerKey === "directory") && !includeDirAliases) continue;
    if (!allValues.includes(val)) allValues.push(val);
    if (rank < bestRank) {
      bestRank = rank;
      bestVal = val;
    }
  }
  if (allValues.length > 1) {
    return { value: "", allValues, conflict: true };
  }
  return { value: bestVal, allValues, conflict: false };
}

const MAX_CANDIDATE_PATHS = 32;
const MAX_CANDIDATE_PATH_LENGTH = 512;

function extractCandidatePaths(candidate, sessionCwd = "") {
  const found = [];
  let truncated = false;
  let objWorkingDir = "";
  let objWorkingDirConflict = false;
  // 路径值全程保留原始字节：命令 token 与显式路径字段保留纯空白文件名（如 `" "`），
  // 仅元数据工作目录字段跳过空串，确保与核心 `resolvePassGuardComponents` 的非 trim 语义一致。
  const push = (value, { allowWhitespaceOnly = false } = {}) => {
    if (typeof value !== "string") return;
    if (allowWhitespaceOnly ? value.length === 0 : !value.trim()) return;
    if (utf8ByteLength(value) > MAX_CANDIDATE_PATH_LENGTH) {
      truncated = true;
      return;
    }
    if (!found.includes(value)) {
      if (found.length >= MAX_CANDIDATE_PATHS) {
        truncated = true;
        return;
      }
      found.push(value);
    }
  };
  const objSources = [
    candidate?.toolInput,
    candidate?.tool_input,
    candidate?.structuredInputs,
    candidate?.input,
    candidate?.args,
    candidate?.params,
    candidate?.arguments,
    candidate?.parameters,
  ];
  for (const src of objSources) {
    const objs = Array.isArray(src) ? src : [src];
    for (const srcItem of objs) {
      const obj = tryParseJsonObject(srcItem);
      if (!obj) continue;
      const wd = extractWorkingDirFromObject(obj, { includeDirAliases: true });
      for (const extra of wd.allValues) push(extra);
      if (wd.conflict) {
        objWorkingDirConflict = true;
        objWorkingDir = "";
      } else if (!objWorkingDirConflict && wd.value) {
        if (objWorkingDir && objWorkingDir !== wd.value) {
          objWorkingDirConflict = true;
          objWorkingDir = "";
        } else {
          objWorkingDir = wd.value;
        }
      }
      for (const [rawKey, value] of Object.entries(obj)) {
        const lowerKey = String(rawKey || "").toLowerCase();
        if (!CANDIDATE_PATH_KEYS.has(lowerKey)) continue;
        if (typeof value === "string") {
          push(value, { allowWhitespaceOnly: true });
        } else if (Array.isArray(value)) {
          for (const v of value) {
            if (typeof v === "string") push(v, { allowWhitespaceOnly: true });
          }
        }
      }
    }
  }
  const candWd = extractWorkingDirFromObject(candidate, { includeTargetCwd: true });
  for (const extra of candWd.allValues) push(extra);
  if (Array.isArray(candidate?.extraWorkingDirs)) {
    for (const extra of candidate.extraWorkingDirs) push(extra);
  }
  const command = firstNonEmptyRawString(candidate?.command, candidate?.cmd);
  if (command) {
    const cwdHints = [
      sessionCwd,
      candidate?.sessionCwd,
      candidate?.session_cwd,
      candWd.value,
      objWorkingDir,
      ...candWd.allValues,
      ...(Array.isArray(candidate?.extraWorkingDirs) ? candidate.extraWorkingDirs : []),
    ];
    const hasPosixCwd = cwdHints.some(wd => typeof wd === "string" && wd.startsWith("/"));
    const windows = cwdHints.some(wd => isWindowsPath(wd)) || (!hasPosixCwd && hasWindowsPathSyntax(command));
    const parsed = tokenizeCommand(command, { windows });
    if (!parsed.ok) {
      truncated = true;
    } else {
      const toks = parsed.tokens;
      for (let i = 0; i < toks.length; i += 1) {
        const rawVal = String(toks[i].value ?? "");
        if (rawVal.length === 0) continue;
        if (i === 0) {
          if (isAbsolutePath(rawVal) || rawVal.includes("/") || rawVal.includes("\\")) {
            push(rawVal, { allowWhitespaceOnly: true });
          }
          continue;
        }
        // 双轨透传：无论是否为选项形态、`--` 还是纯空白文件名，一律将原样 token 送入核心解析真实软链，
        // 并在以 `-` 开头时同步拆分 `=` 右值与粘连短选项，杜绝选项终止符伪造与 `-f`/`-samefile` 等逃逸。
        push(rawVal, { allowWhitespaceOnly: true });
        if (rawVal.startsWith("-")) {
          const eq = rawVal.indexOf("=");
          if (eq > 0 && eq < rawVal.length - 1) {
            const rhs = rawVal.slice(eq + 1);
            if (rhs.length > 0) push(rhs, { allowWhitespaceOnly: true });
          }
          const gluedPath = /^-[A-Za-z]+(\/.*|[A-Za-z]:[\\/].*|\\\\.*|\\.*|\.\.(?:[\\/].*)?|~.*)$/.exec(rawVal);
          if (gluedPath && gluedPath[1].length > 0) {
            push(gluedPath[1], { allowWhitespaceOnly: true });
          }
          const gluedFlagVal = /^-[A-Za-z]*?[fCo](.+)$/.exec(rawVal);
          if (gluedFlagVal && gluedFlagVal[1].length > 0) {
            push(gluedFlagVal[1], { allowWhitespaceOnly: true });
          }
        }
      }
    }
  }
  const hasConflict = Boolean(
    candidate?.conflictingCwd
    || candWd.conflict
    || objWorkingDirConflict
    || (candWd.value && objWorkingDir && candWd.value !== objWorkingDir),
  );
  const targetCwd = hasConflict ? "" : firstNonEmptyRawString(candWd.value, objWorkingDir);
  if (targetCwd) {
    if (utf8ByteLength(targetCwd) > MAX_CANDIDATE_PATH_LENGTH) {
      truncated = true;
    } else {
      push(targetCwd);
    }
  }
  return {
    paths: found,
    workingDir: utf8ByteLength(targetCwd) <= MAX_CANDIDATE_PATH_LENGTH ? targetCwd : "",
    truncated,
  };
}

function extractCommandFieldsFromObject(obj) {
  if (!obj || typeof obj !== "object") {
    return { command: "", targetCwd: "", conflictingCwd: false, extraWorkingDirs: [], isPlanReview: false };
  }
  const isPlanReview = obj.kind === "plan_review";
  const command = firstNonEmptyRawString(
    obj.command,
    obj.cmd,
    obj.CommandLine,
    obj.command_line,
    obj.shell_command,
    obj.shellCommand,
  );
  const wdInfo = extractWorkingDirFromObject(obj, { includeDirAliases: true });
  return {
    command,
    targetCwd: wdInfo.value,
    conflictingCwd: wdInfo.conflict,
    extraWorkingDirs: wdInfo.allValues,
    isPlanReview,
  };
}

function findMatchingToolCallInput(view, toolName, commandHint, toolCallId = "") {
  const messages = Array.isArray(view?.messages) ? view.messages : [];
  const wantedTool = normalizeToolKey(toolName);
  const wantedId = firstNonEmptyString(toolCallId);
  if (!wantedId) return null;

  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const calls = Array.isArray(messages[i]?.toolCalls) ? messages[i].toolCalls : [];
    for (let j = calls.length - 1; j >= 0; j -= 1) {
      const tc = calls[j];
      if (!tc || typeof tc !== "object") continue;
      const callId = firstNonEmptyString(tc.id, tc.toolCallId, tc.tool_call_id, tc.toolUseId);
      if (!callId || callId !== wantedId) continue;
      if (wantedTool && normalizeToolKey(tc.name) !== wantedTool) return null;
      const inputObj = tryParseJsonObject(tc.input);
      if (!inputObj) return null;
      const fields = extractCommandFieldsFromObject(inputObj);
      if (!fields.command) return null;
      if (commandHint && fields.command !== commandHint) return null;
      return fields;
    }
  }
  return null;
}

function isInteractionEnded(item) {
  if (!item || typeof item !== "object") return false;
  const status = firstNonEmptyString(item.status, item.state, item.resolution).toLowerCase();
  if (status && ENDED_INTERACTION_STATUSES.has(status)) return true;
  if (item.resolved === true || item.ended === true || item.completed === true) return true;
  return false;
}

function extractApprovalCandidate(item, session, view) {
  if (!item || typeof item !== "object" || isInteractionEnded(item)) return null;
  const req = item.request && typeof item.request === "object" ? item.request : {};
  const interactionId = firstNonEmptyString(
    item.interactionId,
    item.interaction_id,
    item.id,
    item.approvalId,
    item.approval_id,
  );
  if (!interactionId) return null;

  const isQuestion = item.kind === "question"
    || req.kind === "question"
    || item.title === "需要你的回答"
    || (Array.isArray(item.questions) && item.questions.length > 0)
    || (Array.isArray(req.questions) && req.questions.length > 0);

  const toolName = firstNonEmptyString(
    item.toolName,
    item.tool_name,
    item.tool,
    req.tool_name,
    req.toolName,
  );

  const toolCallId = firstNonEmptyString(
    item.toolCallId,
    item.tool_call_id,
    item.toolUseId,
    item.tool_use_id,
    req.toolCallId,
    req.tool_call_id,
    req.toolUseId,
  );

  // 只有审批对象自身携带的结构化命令参数可用于自动放行：
  // 自由文本 detail/action 无法证明对应命令，直接留空并交回人工。
  // 命中的全部结构化对象原样保留在候选上（structuredInputs 数组，兼容字段
  // toolInput 指向首个对象），供 extractCandidatePaths 扫描所有结构化参数中
  // 的路径（越界、超长 >512、超量 >32）并透传给 Go——toolInput 提供命令而
  // args/raw 提供路径时，后者不再丢失。
  let command = firstNonEmptyRawString(item.command, item.cmd);
  const topLevelWd = extractWorkingDirFromObject(item, { includeTargetCwd: true });
  let targetCwd = topLevelWd.value;
  let conflictingCwd = topLevelWd.conflict;
  const extraWorkingDirs = [...topLevelWd.allValues];
  const recordWorkingDir = (wdValue, isConflict, values = []) => {
    for (const v of values) {
      if (v && !extraWorkingDirs.includes(v)) extraWorkingDirs.push(v);
    }
    if (isConflict) {
      conflictingCwd = true;
      targetCwd = "";
      return;
    }
    if (!wdValue || conflictingCwd) return;
    if (targetCwd && targetCwd !== wdValue) {
      conflictingCwd = true;
      targetCwd = "";
      return;
    }
    if (!targetCwd) targetCwd = wdValue;
  };
  let isPlanReview = item.kind === "plan_review" || req.kind === "plan_review";
  const structuredInputs = [];

  const objectSources = [
    item.toolInput,
    item.tool_input,
    item.input,
    item.args,
    item.params,
    item.arguments,
    item.parameters,
    item.raw,
    req.tool_input_display,
    item.tool_input_display,
    req.input,
  ];
  for (const src of objectSources) {
    const obj = tryParseJsonObject(src);
    if (!obj || Object.keys(obj).length === 0) continue;
    const fields = extractCommandFieldsFromObject(obj);
    if (fields.isPlanReview) isPlanReview = true;
    if (!command && fields.command) command = fields.command;
    recordWorkingDir(fields.targetCwd, fields.conflictingCwd, fields.extraWorkingDirs);
    if (!structuredInputs.some(prev => prev === obj)) structuredInputs.push(obj);
  }

  // 仅在精确 toolCallId 一对一关联且命令文本与展示内容完全一致时，才允许从视图工具调用补全。
  if ((!command || (!targetCwd && !conflictingCwd)) && view && toolCallId) {
    const displayHint = command || "";
    const tcFields = findMatchingToolCallInput(view, toolName, displayHint, toolCallId);
    if (tcFields) {
      if (!command && tcFields.command) command = tcFields.command;
      recordWorkingDir(tcFields.targetCwd, tcFields.conflictingCwd, tcFields.extraWorkingDirs);
    }
  }

  if (command && !targetCwd && !conflictingCwd) {
    const sessionId = firstNonEmptyString(item.sessionId, item.session_id, session?.id, view?.session?.id);
    const sessionCwd = firstNonEmptyRawString(session?.cwd, view?.session?.cwd);
    if (sessionCwd) targetCwd = sessionCwd;
    else if (sessionId) targetCwd = "";
  }

  const sessionIdOut = firstNonEmptyString(item.sessionId, item.session_id, session?.id, view?.session?.id);
  const sessionCwdOut = firstNonEmptyRawString(session?.cwd, view?.session?.cwd);

  return {
    sessionId: sessionIdOut,
    sessionCwd: sessionCwdOut,
    interactionId,
    kind: isQuestion ? "question" : (isPlanReview ? "plan_review" : "approval"),
    isQuestion,
    isPlanReview,
    toolName,
    toolCallId,
    command,
    targetCwd,
    conflictingCwd,
    extraWorkingDirs,
    toolInput: structuredInputs.length > 0 ? structuredInputs[0] : null,
    structuredInputs,
  };
}

function extractPendingApprovals(view, session = null) {
  const results = [];
  const seen = new Set();
  const push = candidate => {
    if (!candidate || !candidate.interactionId || seen.has(candidate.interactionId)) return;
    seen.add(candidate.interactionId);
    results.push(candidate);
  };

  const sources = [view, view?.session].filter(Boolean);
  const arrayKeys = [
    "approvals",
    "pendingApprovals",
    "pending_approvals",
    "pendingInteractions",
    "pending_interactions",
    "interactions",
  ];
  const singleKeys = ["pendingApproval", "pending_approval", "approvalPending", "approval_pending"];

  for (const src of sources) {
    for (const key of arrayKeys) {
      const list = src[key];
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (item && typeof item === "object") {
          push(extractApprovalCandidate(item, session, view));
        }
      }
    }
    for (const key of singleKeys) {
      const val = src[key];
      if (val && typeof val === "object" && !Array.isArray(val)) {
        push(extractApprovalCandidate(val, session, view));
      }
    }
  }

  return results;
}

export { evaluateApproval, extractCandidatePaths, extractApprovalCandidate, extractPendingApprovals };

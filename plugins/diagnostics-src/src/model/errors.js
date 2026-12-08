import { finiteNumber, normalizeStatusToken, stripAnsi, stringFromField, serverMatcher } from "./normalize.js";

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

export const CANCELLED_STATUSES = new Set([
  "cancelled",
  "canceled",
  "aborted",
  "interrupted",
]);

export const SHELL_TOOL_NAMES = new Set([
  "bash",
  "shell",
  "sh",
  "zsh",
  "cmd",
  "powershell",
  "terminal",
  "run_command",
  "runcommand",
  "exec",
  "execute_command",
  "command",
]);

// Strict controlled vocabulary for displayable error codes. The host may echo
// raw input (including credentials) into codes it does not own, so only codes
// from the explicit machine-code families below are shown verbatim — never a
// bare number like "123", an arbitrary lowercase word, or an uncontrolled
// dotted string that could carry echoed user input.
const CONTROLLED_ERROR_CODE_FAMILIES = [
  // POSIX / libuv errno codes
  /^E[A-Z0-9_]{1,31}$/,
  // Node-style ERR_* / HTTP_* codes
  /^ERR_[A-Z0-9_]{1,48}$/,
  /^HTTP_[A-Z0-9_]{1,32}$/,
  // Plugin-system / KAP namespaces
  /^KAP_[A-Z0-9_]{1,48}$/,
  /^PLUGIN_[A-Z0-9_]{1,48}$/,
  /^EKD_[A-Z0-9_]{1,48}$/,
  // Controlled SCREAMING_SNAKE status words (no bare numbers)
  /^(?:TIMEOUT|TIMED_OUT|RATE_LIMITED|RATE_LIMIT|UNAUTHORIZED|FORBIDDEN|NOT_FOUND|INTERNAL_ERROR|INVALID_ARGUMENT|APPROVAL_DENIED|APPROVAL_OUTCOME_UNKNOWN|CANCELLED|CANCELED|ABORTED|NETWORK_ERROR|UNKNOWN_ERROR|VALIDATION_ERROR|CONFLICT|TOO_MANY_REQUESTS|SERVICE_UNAVAILABLE|BAD_GATEWAY|PAYLOAD_TOO_LARGE|UNSUPPORTED_MEDIA_TYPE)$/i,
];
// Dotted lowercase codes are a closed enumeration, not an open pattern: the
// host can echo raw user input into codes it does not own (e.g.
// "opaque.fixture_value"), so every namespace.segment shown verbatim must be
// on this list; anything else degrades to unknown_error.
const CONTROLLED_DOTTED_ERROR_CODES = new Set([
  "turns.failed",
  "turns.timeout",
  "turns.interrupted",
  "turns.cancelled",
  "turns.canceled",
  "session.not_found",
  "session.busy",
  "tool.failed",
  "tool.timeout",
  "tool.denied",
  "mcp.failed",
  "mcp.timeout",
  "auth.failed",
  "rate_limit.exceeded",
  "network.error",
  "storage.error",
]);
export const DEMOTED_ERROR_CODE = "unknown_error";

function isDisplayableErrorCode(code) {
  const c = String(code ?? "").trim();
  if (!c || c.length > 64) return false;
  if (/^HTTP [1-5]\d\d$/.test(c)) return true;
  if (c.includes(" ") || /["'`<>(){}[\];,=\\]/.test(c)) return false;
  if (CONTROLLED_ERROR_CODE_FAMILIES.some(re => re.test(c))) return true;
  return CONTROLLED_DOTTED_ERROR_CODES.has(c.toLowerCase()) && c === c.toLowerCase();
}

export function displayableErrorCode(rawCode) {
  const code = String(rawCode ?? "");
  return !code || isDisplayableErrorCode(code) ? code : DEMOTED_ERROR_CODE;
}

export function safeDisplayableHttpStatus(rawStatus) {
  return Number.isInteger(rawStatus) && rawStatus >= 100 && rawStatus <= 599 ? rawStatus : null;
}
export const CATEGORY_META = Object.freeze({
  mcp: {
    id: "mcp",
    label: "MCP 服务异常",
    tone: "danger",
    advice: "切换到「MCP 与工具」页签对该服务执行连通测试，核对服务进程、环境变量、凭据与配置文件路径。",
  },
  permission: {
    id: "permission",
    label: "权限/审批拒绝",
    tone: "warning",
    advice: "检查当前会话权限模式或审批规则；若是文件系统权限报错，确认目标目录的读写执行权限。",
  },
  path: {
    id: "path",
    label: "路径或文件缺失",
    tone: "warning",
    advice: "核对会话工作目录（cwd）与目标路径拼写，确认文件未被移动、删除或位于其他分支/worktree。",
  },
  command: {
    id: "command",
    label: "命令执行非零",
    tone: "danger",
    advice: "查看首条报错的退出码与 stderr 根因，优先验证依赖工具链是否已安装、环境变量及脚本参数是否正确。",
  },
  network: {
    id: "network",
    label: "网络/超时",
    tone: "warning",
    advice: "检查本地网络、代理配置、目标服务可用性与防火墙设置；若为慢接口或重任务，建议拆小单步操作后重试。",
  },
  params: {
    id: "params",
    label: "参数格式错误",
    tone: "warning",
    advice: "核对工具入参的字段名、数据类型及必填项；若是文件编辑类工具，先重新读取最新文件内容再匹配片段。",
  },
  model: {
    id: "model",
    label: "模型/API 报错",
    tone: "danger",
    advice: "检查当前模型供应商配置、API Key、账户余额/额度与上下文长度；遇到限流或上游波动可稍后重试或切换模型。",
  },
});
export function extractExitCode(tc, msg = null, outputText = "") {
  const direct = finiteNumber(
    tc?.exitCode,
    tc?.exit_code,
    tc?.output && typeof tc.output === "object" ? tc.output.exitCode : null,
    tc?.output && typeof tc.output === "object" ? tc.output.exit_code : null,
    tc?.result && typeof tc.result === "object" ? tc.result.exitCode : null,
    tc?.result && typeof tc.result === "object" ? tc.result.exit_code : null,
    tc?.metadata && typeof tc.metadata === "object" ? tc.metadata.exitCode : null,
    msg?.exitCode,
    msg?.exit_code,
  );
  if (direct !== null) return direct;
  const match = /(?:exit\s*(?:status|code)|exited\s+with(?:\s+code)?|退出码)\s*[:=：]?\s*(-?\d+)/i.exec(outputText);
  return match ? finiteNumber(match[1]) : null;
}

export function isToolCallFailure(tc, msg = null, status = normalizeStatusToken(tc?.status || tc?.outcome || tc?.state)) {
  const call = tc && typeof tc === "object" ? tc : {};
  if (CANCELLED_STATUSES.has(status) && status !== "aborted") return false;

  // Structured failure markers take precedence and are checked first.
  if (
    call.isError === true
    || call.is_error === true
    || call.failed === true
    || call.ok === false
    || call.success === false
  ) {
    return true;
  }
  if (FAILED_TOOL_STATUSES.has(status)) return true;
  if (call.error !== undefined && call.error !== null && call.error !== false && call.error !== "") {
    return true;
  }
  if (typeof call.errorCode === "string" && call.errorCode.trim()) return true;
  if (typeof call.error_code === "string" && call.error_code.trim()) return true;

  const exitDirect = finiteNumber(call.exitCode, call.exit_code);
  if (exitDirect !== null && exitDirect !== 0) return true;

  for (const container of [call.output, call.result]) {
    if (container && typeof container === "object") {
      if (container.isError === true || container.is_error === true || container.failed === true) return true;
      if (container.error !== undefined && container.error !== null && container.error !== false && container.error !== "") {
        return true;
      }
      const nestedExit = finiteNumber(container.exitCode, container.exit_code);
      if (nestedExit !== null && nestedExit !== 0) return true;
    }
  }

  // Structured status missing or ambiguous: fall back to exit code / error text evidence.
  const ambiguous = !status || status === "unknown" || status === "in_progress" || status === "running" || status === "pending";
  if (ambiguous) {
    const detail = stripAnsi(extractToolErrorDetail(call, msg) || "");
    if (detail && detail !== "工具调用返回失败") {
      if (
        /\b(command not found|no such file|permission denied|operation not permitted|timed?\s*out|timeout|connection refused|connection reset|segmentation fault|stack trace|exception)\b/i.test(detail)
        || /^(错误|失败|异常|error|fatal)\b/i.test(detail)
      ) {
        return true;
      }
    }
    if (msg && typeof msg === "object" && normalizeStatusToken(msg.role) === "tool") {
      if (msg.isError === true || msg.is_error === true) return true;
      if (typeof msg.errorCode === "string" && msg.errorCode.trim()) return true;
      if (msg.error !== undefined && msg.error !== null && msg.error !== false && msg.error !== "") return true;
    }
  }

  return false;
}

export function extractToolErrorDetail(tc, msg = null) {
  const candidates = [
    stringFromField(tc?.error),
    tc?.output && typeof tc.output === "object"
      ? stringFromField(tc.output.error || tc.output.stderr || tc.output.message || tc.output.detail)
      : "",
    tc?.result && typeof tc.result === "object"
      ? stringFromField(tc.result.error || tc.result.stderr || tc.result.message || tc.result.detail)
      : "",
    typeof tc?.output === "string" ? tc.output : "",
    typeof tc?.result === "string" ? tc.result : "",
    stringFromField(msg?.error),
    typeof msg?.text === "string" ? msg.text : "",
    String(tc?.errorCode || tc?.error_code || msg?.errorCode || ""),
  ];
  for (const item of candidates) {
    const clean = stripAnsi(item).trim();
    if (clean) return clean;
  }
  return "工具调用返回失败";
}

export function extractToolName(tc, msg = null) {
  return String(
    tc?.name
    || tc?.toolName
    || tc?.tool_name
    || tc?.tool
    || tc?.function?.name
    || msg?.tool
    || "",
  ).trim();
}
export function classifyFailure(event, knownServers = []) {
  const toolName = String(event?.toolName || "").trim();
  const toolLower = toolName.toLowerCase();
  const code = String(event?.errorCode || "").trim();
  const codeLower = code.toLowerCase();
  const status = normalizeStatusToken(event?.status);
  const fullText = `${code} ${event?.firstLine || ""} ${event?.detail || ""}`.toLowerCase();
  const exitCode = finiteNumber(event?.exitCode);
  const mcpServer = event?.mcpServer ?? serverMatcher(knownServers)(toolName);

  const statusCode = finiteNumber(event?.statusCode);

  // 1. Permission / Approval denied
  if (
    status === "denied"
    || status === "rejected"
    || (event?.kind !== "turn_error" && /(?:^|[\W_])(eacces|eperm|permission_denied|approval_rejected|approval_denied|plugin_capability_denied|forbidden|unauthorized)(?:$|[\W_])/i.test(codeLower))
    || /(permission denied|operation not permitted|approval rejected|approval denied|user rejected|user denied|declined by user|not allowed|审批拒绝|拒绝审批|拒绝执行|权限不足|没有.*能力|无权限)/i.test(fullText)
    || (event?.kind !== "turn_error" && /\bforbidden\b/i.test(fullText))
  ) {
    return { ...CATEGORY_META.permission, mcpServer };
  }

  // 2. Provider / Model API errors
  if (
    /^(provider\.|model\.|api\.|quota\.|auth\.|rate_limit|overloaded|context_length|insufficient_quota)/i.test(codeLower)
    || (event?.kind === "turn_error" && statusCode !== null && statusCode >= 400 && statusCode !== 408 && statusCode !== 504)
    || /(rate[_ -]?limit|too many requests|quota exceeded|insufficient[_ -]?(balance|quota)|context[_ -]?(length|window)|invalid[_ -]?api[_ -]?key|overloaded|bad gateway|service unavailable|上游|模型配置|额度不足|限流|\b429\b|\b529\b)/i.test(fullText)
  ) {
    return { ...CATEGORY_META.model, mcpServer };
  }

  // 3. Explicit MCP server / transport failures
  if (
    /(mcp[_ -]?(server|error|transport|client|timeout|disconnected)|model context protocol|json-?rpc|server closed|not initialized|stdio transport|mcp 服务|连接已关闭)/i.test(fullText)
    || (mcpServer && /(eof|broken pipe|connection closed|spawn|econnrefused|not connected|server.*down|tool not found|-320\d\d|-32601)/i.test(fullText))
  ) {
    return {
      ...CATEGORY_META.mcp,
      mcpServer,
      advice: mcpServer
        ? `切换到「MCP 与工具」对服务 ${mcpServer} 执行连通测试，核对其运行进程、命令路径、凭据及最近报错。`
        : CATEGORY_META.mcp.advice,
    };
  }

  // 4. Network / Timeout
  if (
    status === "timeout"
    || status === "timed_out"
    || /(etimedout|econnrefused|econnreset|enotfound|eai_again|ehostunreach|deadline_exceeded|network_error|timeout|408|504)/i.test(codeLower)
    || /(timed?\s*out|timeout|deadline exceeded|econnrefused|econnreset|enotfound|eai_again|socket hang up|fetch failed|network error|dns|tls|ssl|unreachable|connection reset|connection refused|超时|连接被拒绝|网络异常)/i.test(fullText)
  ) {
    return { ...CATEGORY_META.network, mcpServer };
  }

  // 5. Missing Path / File
  if (
    /(enoent|enotdir|eisdir|file_not_found|path_not_found)/i.test(codeLower)
    || /(no such file or directory|cannot find (the )?(file|path)|does not exist|file not found|path not found|not a directory|is a directory|enoent|找不到文件|文件不存在|路径不存在|目录不存在)/i.test(fullText)
  ) {
    return { ...CATEGORY_META.path, mcpServer };
  }

  // 6. Invalid Arguments / Format (do not shadow shell command non-zero exit unless clearly tool-param validation)
  const isShellNonZero = exitCode !== null && exitCode !== 0 && SHELL_TOOL_NAMES.has(toolLower);
  if (
    !isShellNonZero
    && (
      /(-32602|invalid_argument|invalid_params|validation_error|schema_error|bad_request)/i.test(codeLower)
      || /(invalid argument|invalid param|validation error|schema|json parse|unexpected token|syntaxerror|missing required|required property|expected (string|number|object|array|boolean)|must be a|old_string not found|old_str.*not found|target.*not found|参数错误|参数格式|缺少必填|格式无效)/i.test(fullText)
    )
  ) {
    return { ...CATEGORY_META.params, mcpServer };
  }

  // 7. Non-zero Command Exit
  if (
    (exitCode !== null && exitCode !== 0)
    || SHELL_TOOL_NAMES.has(toolLower)
    || /(exit status|exit code|exited with|command failed|command not found|non-zero|退出码)/i.test(fullText)
  ) {
    return { ...CATEGORY_META.command, mcpServer };
  }

  // 8. Fallback for MCP-sourced tools vs generic parameter/command failure
  if (mcpServer) {
    return {
      ...CATEGORY_META.mcp,
      mcpServer,
      advice: `工具属于 MCP 服务 ${mcpServer}，建议先在「MCP 与工具」页签执行连通测试并确认服务端日志。`,
    };
  }

  if (event?.kind === "turn_error") {
    return { ...CATEGORY_META.model, mcpServer };
  }

  return { ...CATEGORY_META.params, mcpServer };
}

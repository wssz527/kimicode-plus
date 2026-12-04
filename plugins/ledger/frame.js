const PLUGIN_ID = "kimicode-plus.ledger";
const SNAPSHOT_INDEX_KEY = "ledger.snapshots.v1.index";
const SNAPSHOT_ITEM_PREFIX = "ledger.snapshots.v1.item.";
const MAX_SNAPSHOTS = 20;
const HISTORY_PAGE_SIZE = 50;
const OUTPUT_PREVIEW_LIMIT = 4000;
const EVENT_REFRESH_DEBOUNCE_MS = 1400;
const SNAPSHOT_ITEM_BYTE_BUDGET = 26000;

export const COMMAND_CATEGORIES = Object.freeze([
  { id: "build", label: "构建" },
  { id: "test", label: "测试" },
  { id: "lint", label: "类型/检查" },
  { id: "verify", label: "打包/验收" },
  { id: "other", label: "其他命令" },
]);

const CATEGORY_LABEL_MAP = Object.freeze({
  build: "构建",
  test: "测试",
  lint: "类型/检查",
  verify: "打包/验收",
  other: "其他命令",
});

const VERIFICATION_CATEGORIES = new Set(["build", "test", "lint", "verify"]);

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

const FAILED_STATUSES = new Set([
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
]);

const SUCCESS_STATUSES = new Set([
  "completed",
  "succeeded",
  "success",
  "ok",
  "done",
  "passed",
]);

const INFLIGHT_STATUSES = new Set([
  "running",
  "pending",
  "in_progress",
  "waiting",
  "awaiting_approval",
  "started",
  "queued",
  "streaming",
]);

const STRONG_OUTPUT_FAILURE_RE = /(?:(?:^|\n)\s*(?:---\s*FAIL:|FAIL\t|FAIL\s+\S|npm ERR!|ERR_PNPM_|Command failed|Build failed|Tests? failed|panic:|Traceback \(most recent call last\):|AssertionError:|SyntaxError:|ReferenceError:|TypeError:|fatal:|ERROR:\s|error\[E\d+\]:)|\berror\s+TS\d+:)/m;

const EXIT_CODE_PATTERNS = [
  /(?:process|command)?\s*exited\s+with\s+(?:exit\s+)?(?:code|status)\s*[:=]?\s*(-?\d+)/gi,
  /(?:exit|return)\s*[_ -]?\s*(?:code|status)\s*[:=]\s*(-?\d+)/gi,
  /\b(?:exit|return)[_\s-]+(?:code|status)\s+(-?\d+)\b/gi,
  /(?:退出码|返回码)\s*[:：=]\s*(-?\d+)/gi,
  /\brc\s*=\s*(-?\d+)\b/gi,
];

// Host Bash appends "Command failed with exit code: N." as an authoritative
// terminal receipt (only on real non-zero exits); plain stdout text such as
// "exit code: 0" printed by a program is NOT authoritative evidence.
const HOST_FAILURE_TAIL_RE = /command failed with exit code:\s*(-?\d+)\.?\s*$/i;

function extractHostFailureExitCode(text) {
  if (typeof text !== "string" || !text.trim()) return null;
  const lines = text.split(/\r?\n/);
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

const CATEGORY_RULES = [
  {
    id: "verify",
    patterns: [
      /\b(?:acceptance|acceptance_m5)\.py\b/i,
      /\bscripts\/(?:package|verify|release|sync_cnb_release|notices)[\w.-]*\b/i,
      /\bplugin-release\s+(?:package|verify)\b/i,
      /\b(?:npm|pnpm|yarn)\s+pack\b/i,
      /\b(?:cargo|helm|mvn|gradle)\s+package\b/i,
      /\bpython3?\s+-m\s+build\b/i,
      /\btwine\s+check\b/i,
      /\bdocker\s+build\b/i,
      /\bverify[-_][\w.-]+\.(?:m?js|cjs|py|sh)\b/i,
      /\b(?:playwright|cypress)\s+(?:test|run)\b/i,
      /\b(?:e2e|smoke[-_]?test)\b/i,
      /\bgh\s+release\b/i,
    ],
  },
  {
    id: "test",
    patterns: [
      /\bgo\s+test\b/i,
      /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:test|test:[\w:-]+|vitest|jest)\b/i,
      /\b(?:vitest|jest|mocha|ava|tap|pytest|py\.test|rspec|phpunit|ctest)\b/i,
      /\bpython3?\s+-m\s+(?:pytest|unittest)\b/i,
      /\bnode\s+--test\b/i,
      /\b(?:cargo|dotnet|flutter|swift|mix|zig)\s+test\b/i,
      /\b(?:mvn|gradle|\.\/gradlew)\s+(?:[\w:-]+\s+)*test\b/i,
      /\bpython3?\s+[^\n;|&]*test_[\w.-]+\.py\b/i,
      /\btest_[\w.-]+\.(?:py|m?js|ts|sh)\b/i,
    ],
  },
  {
    id: "lint",
    patterns: [
      /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:typecheck|type-check|check|lint|lint:[\w:-]+|fmt:check|format:check)\b/i,
      /\btsc\b(?:\s|$)/i,
      /\bgo\s+vet\b/i,
      /\b(?:golangci-lint|staticcheck|revive|eslint|tslint|stylelint|biome|oxlint|ruff|flake8|mypy|pyright|pylint|shellcheck|yamllint|hadolint)\b/i,
      /\bprettier\s+[^\n;|&]*--check\b/i,
      /\bcargo\s+(?:clippy|check)\b/i,
      /\bnode\s+--check\b/i,
      /\bpython3?\s+-m\s+(?:json\.tool|py_compile|compileall)\b/i,
      /\b(?:gofmt|rustfmt)\s+[^\n;|&]*(?:-l|--check)\b/i,
    ],
  },
  {
    id: "build",
    patterns: [
      /\bgo\s+build\b/i,
      /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:build|build:[\w:-]+|compile|bundle)\b/i,
      /\b(?:vite|webpack|esbuild|rollup|parcel|tsup|next|nuxt|astro)\s+build\b/i,
      /\b(?:cargo|dotnet|swift|flutter|zig|bazel)\s+build\b/i,
      /\b(?:mvn|gradle|\.\/gradlew)\s+(?:[\w:-]+\s+)*(?:compile|build|assemble)\b/i,
      /\b(?:cmake\s+--build|xcodebuild|msbuild|ninja)\b/i,
      /\bscripts\/(?:build|crossbuild|embed_webassets)[\w.-]*\b/i,
      /\b(?:sh|bash)\s+[^\n;|&]*build[\w.-]*\.sh\b/i,
      /\bmake(?:\s+(?:all|build|dist|binary))?(?:\s*$|\s*&&|\s*;)/i,
    ],
  },
];

const CLAIM_POSITIVE_PATTERNS = [
  /(?:全部|所有|均|都|已经?|顺利|完整)?(?:测试|单测|单元测试|集成测试|回归测试|用例|检验|检查|校验|构建|编译|打包|验收|验证|类型检查|静态检查|语法检查)\s*(?:均|都)?(?:已|已经|全部)?(?:通过|成功|无误|绿灯|通过无误)/,
  /(?:已|已经|均已|全部|顺利)(?:通过|完成)(?:全部|所有)?(?:测试|单测|构建|编译|检查|校验|验证|验收)/,
  /(?:已|已经|均已|全部|顺利)?(?:验证|核验|校验)(?:通过|无误|成功|正常|完成)/,
  /(?:测试|单测|构建|编译|类型检查|静态检查|验证|验收)\s*(?:结果)?(?:全部)?(?:正常|无报错|无错误|零错误|没有错误|0\s*失败)/,
  /(?:所有|全部)(?:用例|测试|检查|验证)\s*(?:均|都)?(?:通过|绿灯|成功)/,
  /\b(?:all\s+)?(?:unit\s+|integration\s+)?tests?\s+(?:are\s+)?pass(?:ed|ing)?\b/i,
  /\b(?:build|compilation)\s+(?:has\s+)?(?:succeeded|passed)\b/i,
  /\bcompiled?\s+successfully\b/i,
  /\b(?:typecheck|type-check|lint|go\s+vet|checks?|verification)\s+(?:all\s+)?pass(?:ed|ing)?\b/i,
  /\bno\s+(?:type|lint|build|compile|syntax|test)\s+errors?\b/i,
  /\b(?:build|tests?|changes?|fix|typecheck|lint|package)\s+(?:are\s+|is\s+|has\s+been\s+|have\s+been\s+)?verified\b/i,
  /\bverified\s+(?:successfully|cleanly|with\s+no\s+errors|working|ok|all\s+(?:tests?|checks?|builds?))\b/i,
  /\b(?:everything|all\s+checks)\s+pass(?:ed|es)?\b/i,
];

const POSITIVE_ZERO_DEFECT_RE = /(?:无|零|没有(?:发现|出现)?|未见|未发现|0\s*个?)\s*(?:任何)?\s*(?:报错|错误|失败|异常|警告|问题)/g;

const CLAIM_NEGATION_OR_FUTURE_PATTERNS = [
  /(?:尚未|还未|未能|未曾|暂未|无法|不能|不会|没有|没|不|未)\s*(?:能|完全|全部|真正)?\s*(?:运行|执行|完成|通过|验证|测试|构建|编译|检查|打包|验收)/,
  /(?:未通过|没通过|没有通过|不通过|未验证|未测试|未运行|未执行|待核实|待验证|跳过(?:了)?(?:全部|所有)?(?:测试|构建|检查|验证)|已跳过)/,
  /(?:失败|报错|出错|异常|挂了)/,
  /(?:准备|即将|计划|打算|应该|需要|请(?:先|重新|帮我|自行)?|待)\s*(?:去|再|先|重新)?\s*(?:运行|执行|验证|测试|构建|编译|检查|打包|验收)/,
  /(?:如果|若|只要|直到|除非)\s*[^，。；,!?;]{0,18}(?:测试|构建|编译|检查|验证|验收|用例)?\s*(?:通过|成功|无误)/,
  /\b(?:not\s+yet|haven't|hasn't|didn't|did\s+not|failed\s+to|cannot|can't|unable\s+to|could\s+not|won't|will\s+not)\s+(?:run|ran|execute|executed|verify|verified|test|tested|build|built|compile|compiled|pass|passed|check|checked|complete|completed)\b/i,
  /\b(?:tests?|build|compilation|checks?|lint|typecheck|verification)\s+(?:have\s+|has\s+|are\s+|is\s+)?(?:not\s+passed|failed|failing|broken|did\s+not\s+pass|didn't\s+pass)\b/i,
  /\b(?:will|going\s+to|need\s+to|needs\s+to|should|must|please)\s+(?:run|execute|verify|test|build|check|pass)\b/i,
  /\b(?:if|once|until|unless|before)\s+(?:all\s+)?(?:the\s+)?(?:tests?|build|checks?|verification)\s+(?:pass|succeed|complete)/i,
  /\b(?:skip(?:ped|ping)?\s+(?:all\s+|the\s+)?(?:tests?|build|checks?|verification)|unverified)\b/i,
  /[？?]$/,
];

const CLAIM_DOMAIN_PATTERNS = [
  { id: "test", re: /(?:测试|单测|单元测试|集成测试|回归测试|用例|\btests?\b|\bpytest\b|\bvitest\b|\bjest\b|\bgo\s+test\b|\bunittest\b)/i },
  { id: "build", re: /(?:构建|编译|\bbuild\b|\bcompil(?:e|ed|ation)\b|\bbundle\b)/i },
  { id: "lint", re: /(?:类型检查|静态检查|语法检查|代码检查|格式检查|\btypecheck\b|\btype-check\b|\blint\b|\btsc\b|\bgo\s+vet\b|\beslint\b|\bnode\s+--check\b)/i },
  { id: "verify", re: /(?:打包|验收|发布校验|\bpackage\b|\bacceptance\b|\bpackaging\b)/i },
];

const ICONS = Object.freeze({
  ledger: [
    "M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2",
    "M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v0a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2Z",
    "m9 14 2 2 4-4",
  ],
  refresh: [
    "M20 11a8 8 0 0 0-14.5-4.6L4 8",
    "M4 4v4h4",
    "M4 13a8 8 0 0 0 14.5 4.6L20 16",
    "M20 20v-4h-4",
  ],
  target: [
    "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z",
    "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z",
    "M12 2v2",
    "M12 20v2",
    "M2 12h2",
    "M20 12h2",
  ],
  open: [
    "M14 5h5v5",
    "M10 14 19 5",
    "M19 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5",
  ],
  copy: [
    "M9 9h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Z",
    "M5 15H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v1",
  ],
  download: [
    "M12 3v12",
    "m7 10 5 5 5-5",
    "M5 20h14",
  ],
  save: [
    "M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z",
    "M17 21v-8H7v8",
    "M7 3v5h8",
  ],
  trash: [
    "M3 6h18",
    "M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2",
    "M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6",
  ],
  chevronDown: ["m6 9 6 6 6-6"],
  chevronRight: ["m9 6 6 6-6 6"],
  check: ["M20 6 9 17l-5-5"],
  alert: [
    "M10.3 3.9 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z",
    "M12 9v4",
    "M12 17h.01",
  ],
  history: [
    "M3 12a9 9 0 1 0 3-6.7L3 8",
    "M3 3v5h5",
    "M12 7v5l3 2",
  ],
});

function createIcon(name, size = 14) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.9");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const paths = ICONS[name] || [];
  for (const d of paths) {
    const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p.setAttribute("d", d);
    svg.appendChild(p);
  }
  return svg;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function normalizedStatus(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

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

function formatDateTime(ts) {
  const ms = parseTimestampMs(ts);
  if (!ms) return "--";
  const d = new Date(ms);
  const pad = v => String(v).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function formatFullDateTime(ts) {
  const ms = parseTimestampMs(ts);
  if (!ms) return "--";
  const d = new Date(ms);
  const pad = v => String(v).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function formatDuration(durationMs) {
  const n = finiteNumber(durationMs);
  if (n === null || n < 0) return "";
  if (n < 1000) return `${Math.round(n)} ms`;
  if (n < 60_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)} s`;
  const minutes = Math.floor(n / 60_000);
  const seconds = Math.round((n % 60_000) / 1000);
  return `${minutes}m ${seconds}s`;
}

function truncateLine(text, maxLen = 140) {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

function truncateOutput(text, limit = OUTPUT_PREVIEW_LIMIT) {
  const raw = String(text ?? "");
  if (raw.length <= limit) return { text: raw, truncated: false, totalChars: raw.length };
  const headSize = Math.floor(limit * 0.45);
  const tailSize = limit - headSize;
  const omitted = raw.length - headSize - tailSize;
  return {
    text: `${raw.slice(0, headSize)}\n\n…（中间省略 ${omitted} 字符）…\n\n${raw.slice(raw.length - tailSize)}`,
    truncated: true,
    totalChars: raw.length,
  };
}

function errorText(err) {
  if (!err) return "未知错误";
  if (typeof err === "string") return err;
  if (typeof err.message === "string" && err.message.trim()) return err.message.trim();
  return String(err);
}

function utf8ByteLength(str) {
  if (typeof TextEncoder === "function") {
    return new TextEncoder().encode(str).length;
  }
  return str.length * 2;
}

function parseJsonObjectSafe(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || (trimmed[0] !== "{" && trimmed[0] !== "[")) return null;
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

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

export function extractExitCodeFromText(text) {
  if (typeof text !== "string" || !text.trim()) return null;
  const lines = text.split(/\r?\n/);
  const tailWindow = lines.slice(Math.max(0, lines.length - 30)).join("\n");
  const headWindow = lines.slice(0, Math.min(lines.length, 10)).join("\n");
  for (const scope of [tailWindow, headWindow, text]) {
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
    obj.exit_status,
  );
  if (direct !== null) return direct;
  const nestedKeys = ["output", "result", "metadata", "meta", "details", "error"];
  for (const key of nestedKeys) {
    const child = obj[key];
    if (child && typeof child === "object" && !Array.isArray(child)) {
      const nested = finiteInt(
        child.exitCode,
        child.exit_code,
        child.returnCode,
        child.return_code,
        child.returncode,
        child.exitStatus,
        child.exit_status,
      );
      if (nested !== null) return nested;
    }
  }
  return null;
}

function splitCompoundCommand(command) {
  return String(command ?? "")
    .split(/\s*(?:&&|\|\||;|\r?\n)\s*/)
    .map(part => part.replace(/^\s*\(+|\)+\s*$/g, "").trim())
    .filter(Boolean);
}

export function classifyCommand(command) {
  const text = String(command ?? "").trim();
  if (!text) return { primary: "other", categories: ["other"] };

  const segments = splitCompoundCommand(text);
  const targets = segments.length > 0 ? segments : [text];
  const matched = new Set();

  for (const seg of targets) {
    for (const rule of CATEGORY_RULES) {
      if (rule.patterns.some(re => re.test(seg))) {
        matched.add(rule.id);
      }
    }
  }

  if (matched.size === 0) {
    for (const rule of CATEGORY_RULES) {
      if (rule.patterns.some(re => re.test(text))) {
        matched.add(rule.id);
      }
    }
  }

  if (matched.size === 0) {
    return { primary: "other", categories: ["other"] };
  }

  const ordered = ["verify", "test", "build", "lint"].filter(id => matched.has(id));
  return { primary: ordered[0], categories: ordered };
}

const BACKGROUND_START_RE = /(?:^|\n)task_id:\s*\S+[\s\S]{0,600}?(?:^|\n)status:\s*(?:running|pending|queued|starting)\b/i;
const BACKGROUND_HINT_RE = /(?:automatic_notification:\s*true|human_shell_hint:|runs in the background|moved this task to the background|started in background|running in background|completion arrives automatically)/i;

function isBackgroundLaunchReceipt(callRecord, outputText) {
  const rawInput = callRecord?.input && typeof callRecord.input === "object"
    ? callRecord.input
    : (callRecord?.arguments && typeof callRecord.arguments === "object" ? callRecord.arguments : null);
  const inputBg = Boolean(
    callRecord?.run_in_background === true
    || callRecord?.runInBackground === true
    || callRecord?.background === true
    || rawInput?.run_in_background === true
    || rawInput?.runInBackground === true
    || rawInput?.background === true,
  );
  const text = String(outputText ?? "");
  const explicitObjCode = extractExplicitExitCode(callRecord);
  if (explicitObjCode !== null) return false;
  if (BACKGROUND_START_RE.test(text)) return true;
  if (inputBg && (BACKGROUND_HINT_RE.test(text) || /^task_id:\s*\S+/im.test(text) || !text.trim())) {
    return true;
  }
  if (/^task_id:\s*\S+/im.test(text) && BACKGROUND_HINT_RE.test(text) && !/^exit_code:\s*-?\d+/im.test(text)) {
    return true;
  }
  return false;
}

export function evaluateCommandVerdict(callRecord, outputText) {
  const status = normalizedStatus(callRecord.status || callRecord.outcome || callRecord.state);
  const explicitObjCode = extractExplicitExitCode(callRecord);
  const hasErrorFlag =
    callRecord.isError === true
    || callRecord.is_error === true
    || callRecord.failed === true
    || callRecord.ok === false
    || callRecord.success === false
    || (callRecord.output && typeof callRecord.output === "object" && (
      callRecord.output.isError === true
      || callRecord.output.is_error === true
      || callRecord.output.failed === true
      || callRecord.output.ok === false
      || callRecord.output.success === false
    ));

  const hasErrorField =
    (callRecord.error !== undefined && callRecord.error !== null && callRecord.error !== false && callRecord.error !== "")
    || (typeof callRecord.errorCode === "string" && callRecord.errorCode.trim() !== "")
    || (typeof callRecord.error_code === "string" && callRecord.error_code.trim() !== "")
    || /^错误[:：]/.test(String(outputText ?? "").trim());

  // 1. Authoritative structured failure always wins over any text regex in stdout/stderr.
  const hostTailCode = extractHostFailureExitCode(outputText);
  if (explicitObjCode !== null && explicitObjCode !== 0) {
    return {
      verdict: "failed",
      exitCode: explicitObjCode,
      exitSource: "field",
      inferred: false,
    };
  }
  if (hasErrorFlag || hasErrorField || FAILED_STATUSES.has(status)) {
    return {
      verdict: "failed",
      exitCode: hostTailCode !== null ? hostTailCode : explicitObjCode,
      exitSource: hostTailCode !== null ? "output" : "status",
      inferred: hostTailCode !== null,
    };
  }

  // 2. Background Bash launch receipts & in-flight states remain running until terminal completion.
  if (INFLIGHT_STATUSES.has(status) || isBackgroundLaunchReceipt(callRecord, outputText)) {
    return {
      verdict: "running",
      exitCode: null,
      exitSource: INFLIGHT_STATUSES.has(status) ? "status" : "background",
      inferred: false,
    };
  }

  // 3. Authoritative structured exit code 0.
  const outputLooksFailed = STRONG_OUTPUT_FAILURE_RE.test(String(outputText ?? ""));
  if (explicitObjCode === 0) {
    return {
      verdict: "passed",
      exitCode: 0,
      exitSource: "field",
      inferred: false,
    };
  }

  // 4. Text-inferred exit codes: only a non-zero code from the host's authoritative
  // failure tail is trusted. A plain "exit code: 0" printed by a program is not a
  // terminal receipt, so it must never confirm a pass without an authoritative verdict.
  if (hostTailCode !== null) {
    return {
      verdict: "failed",
      exitCode: hostTailCode,
      exitSource: "output",
      inferred: true,
    };
  }
  const inferredTextCode = extractExitCodeFromText(outputText);
  if (inferredTextCode !== null && inferredTextCode !== 0) {
    return {
      verdict: "failed",
      exitCode: inferredTextCode,
      exitSource: "output",
      inferred: true,
    };
  }

  if (outputLooksFailed) {
    return {
      verdict: "failed",
      exitCode: null,
      exitSource: "output",
      inferred: true,
    };
  }

  const hasExplicitOk =
    (callRecord.isError === false
      || callRecord.is_error === false
      || callRecord.ok === true
      || callRecord.success === true
      || SUCCESS_STATUSES.has(status))
    && !outputLooksFailed;

  const inflightPlaceholderOnly = /^\s*[（(]\s*(?:running|pending|input|started|waiting|awaiting_approval)\s*[）)]\s*$/i.test(String(outputText ?? ""));

  if (hasExplicitOk && !inflightPlaceholderOnly) {
    return {
      verdict: "passed",
      exitCode: null,
      exitSource: "status",
      inferred: true,
    };
  }

  return {
    verdict: "unknown",
    exitCode: null,
    exitSource: "unknown",
    inferred: false,
  };
}

function extractTextFromMessageContent(msg) {
  if (!msg || typeof msg !== "object") return "";
  if (typeof msg.text === "string" && msg.text.trim()) return msg.text;
  if (typeof msg.content === "string" && msg.content.trim()) return msg.content;
  if (Array.isArray(msg.content)) {
    const texts = [];
    for (const block of msg.content) {
      if (typeof block === "string") {
        texts.push(block);
      } else if (block && typeof block === "object") {
        const type = normalizedStatus(block.type);
        if ((type === "" || type === "text" || type === "output_text") && typeof block.text === "string") {
          texts.push(block.text);
        }
      }
    }
    return texts.join("\n");
  }
  return "";
}

function collectOrderedMessages(view, historyPages) {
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

  function normalizeChunkMessages(sourceMessages, sourceTurns) {
    const out = [];
    if (Array.isArray(sourceMessages) && sourceMessages.length > 0) {
      for (let i = 0; i < sourceMessages.length; i += 1) {
        const msg = sourceMessages[i];
        if (msg && typeof msg === "object") out.push(msg);
      }
      return out;
    }
    if (!Array.isArray(sourceTurns) || sourceTurns.length === 0) return out;
    for (let tIdx = 0; tIdx < sourceTurns.length; tIdx += 1) {
      const turn = sourceTurns[tIdx];
      if (!turn || typeof turn !== "object") continue;
      registerTurnMeta(turn);
      const turnId = String(turn.turn_id || turn.turnId || `turn-${tIdx}`).trim();
      const items = Array.isArray(turn.items) ? turn.items : [];
      for (let iIdx = 0; iIdx < items.length; iIdx += 1) {
        const item = items[iIdx];
        if (!item || typeof item !== "object") continue;
        const type = normalizedStatus(item.type);
        if (type === "assistant_message" || type === "user_message") {
          out.push({
            id: item.item_id || item.id || `${turnId}-item-${iIdx}`,
            turnId,
            role: type === "assistant_message" ? "assistant" : "user",
            text: item.text || "",
            content: item.content,
            toolCalls: item.toolCalls || item.tool_calls,
            at: item.created_at || item.at || turn.started_at || "",
          });
        } else if (type === "tool_call" || type === "tool_use") {
          out.push({
            id: item.item_id || item.id || `${turnId}-tool-${iIdx}`,
            turnId,
            role: "tool",
            tool: item.name || item.tool_name || "",
            text: stringifyOutputValue(item.output),
            at: item.ended_at || item.started_at || item.created_at || turn.started_at || "",
            toolCalls: [item],
          });
        } else if (type === "tool_result") {
          out.push({
            id: item.item_id || item.id || `${turnId}-res-${iIdx}`,
            turnId,
            role: "tool",
            tool_call_id: item.tool_call_id || item.call_id || item.tool_use_id || "",
            text: stringifyOutputValue(item.output ?? item.content ?? item.text),
            isError: item.isError ?? item.is_error,
            exitCode: item.exitCode ?? item.exit_code,
            error: item.error,
            status: item.status || item.outcome,
            at: item.created_at || item.at || turn.ended_at || "",
          });
        }
      }
      const turnMessages = Array.isArray(turn.messages) ? turn.messages : [];
      for (const m of turnMessages) {
        if (m && typeof m === "object") out.push({ ...m, turnId: m.turnId || m.turn_id || turnId });
      }
      const turnSteps = Array.isArray(turn.steps) ? turn.steps : [];
      for (let sIdx = 0; sIdx < turnSteps.length; sIdx += 1) {
        const step = turnSteps[sIdx];
        if (!step || typeof step !== "object") continue;
        const stepCalls = Array.isArray(step.toolCalls) ? step.toolCalls : (Array.isArray(step.tool_calls) ? step.tool_calls : []);
        if (stepCalls.length > 0) {
          out.push({
            id: step.id || `${turnId}-step-${sIdx}`,
            turnId,
            role: "tool",
            toolCalls: stepCalls,
            at: step.ended_at || step.started_at || turn.started_at || "",
          });
        }
      }
    }
    return out;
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
      const tid = String(msg.turnId || msg.turn_id || "").trim();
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

  // Older history pages come first, newest view comes last.
  const orderedChunks = [];
  for (let p = historyPages.length - 1; p >= 0; p -= 1) {
    const page = historyPages[p];
    if (!page) continue;
    const msgs = normalizeChunkMessages(page.messages, page.turns);
    if (msgs.length > 0) orderedChunks.push(reorderPageTurnBlocks(msgs));
  }
  if (view) {
    const viewMsgs = normalizeChunkMessages(view.messages, view.turns);
    if (viewMsgs.length > 0) orderedChunks.push(reorderPageTurnBlocks(viewMsgs));
  }

  const merged = [];
  const seenKeys = new Set();

  for (let c = 0; c < orderedChunks.length; c += 1) {
    const chunk = orderedChunks[c];
    for (let i = 0; i < chunk.length; i += 1) {
      const msg = chunk[i];
      const rawId = String(msg.id || msg.item_id || "").trim();
      const role = normalizedStatus(msg.role || msg.type);
      const turnId = String(msg.turnId || msg.turn_id || "").trim();
      const toolKey = String(msg.tool || msg.tool_call_id || "").trim();
      const dedupeKey = rawId ? `id:${rawId}:${role}:${toolKey}` : "";
      if (dedupeKey && seenKeys.has(dedupeKey)) {
        // Prefer richer newer version (e.g. sessions.view over older partial snapshot)
        const existingIdx = merged.findIndex(item => item.__dedupeKey === dedupeKey);
        if (existingIdx >= 0) {
          const prev = merged[existingIdx];
          const prevLen = (prev.text || "").length + (Array.isArray(prev.toolCalls) ? prev.toolCalls.length * 50 : 0);
          const nextLen = (msg.text || "").length + (Array.isArray(msg.toolCalls) ? msg.toolCalls.length * 50 : 0);
          if (nextLen >= prevLen) {
            merged[existingIdx] = { ...msg, turnId, __dedupeKey: dedupeKey };
          }
        }
        continue;
      }
      if (dedupeKey) seenKeys.add(dedupeKey);
      merged.push({ ...msg, turnId, __dedupeKey: dedupeKey });
    }
  }

  return { messages: merged, turnOrdinalMap, turnTimeMap };
}

export function extractLedgerData({ view = null, historyPages = [] } = {}) {
  const { messages, turnOrdinalMap, turnTimeMap } = collectOrderedMessages(view, historyPages);

  // Pre-collect standalone tool_result records keyed by tool_call_id / call_id / tool_use_id.
  const toolResultByCallId = new Map();
  for (const msg of messages) {
    const role = normalizedStatus(msg.role || msg.type);
    const directCallId = String(msg.tool_call_id || msg.toolCallId || msg.call_id || msg.tool_use_id || "").trim();
    if (directCallId && (role === "tool" || role === "tool_result")) {
      toolResultByCallId.set(directCallId, msg);
    }
    if (Array.isArray(msg.content)) {
      for (const block of msg.content) {
        if (!block || typeof block !== "object") continue;
        if (normalizedStatus(block.type) === "tool_result") {
          const cid = String(block.tool_use_id || block.tool_call_id || block.call_id || "").trim();
          if (cid) toolResultByCallId.set(cid, block);
        }
      }
    }
  }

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
    const callId = String(
      rawCall.id
      || rawCall.call_id
      || rawCall.tool_call_id
      || rawCall.tool_use_id
      || rawCall.item_id
      || parentMsg?.id
      || "",
    ).trim();

    const toolName = normalizeToolName(
      rawCall.name
      || rawCall.toolName
      || rawCall.tool_name
      || rawCall.tool
      || rawCall.function?.name
      || parentMsg?.tool
      || "",
    );

    if (EDIT_TOOL_NAMES.has(toolName.toLowerCase())) {
      seq += 1;
      editSeqs.push(seq);
      return;
    }

    const rawInput =
      rawCall.input !== undefined
        ? rawCall.input
        : (rawCall.arguments !== undefined
          ? rawCall.arguments
          : (rawCall.function?.arguments !== undefined
            ? rawCall.function.arguments
            : (rawCall.args !== undefined ? rawCall.args : rawCall.input_text)));

    if (!isCommandTool(toolName, rawInput)) return;

    const { command, cwd } = extractCommandAndCwd(rawInput);
    if (!command) return;

    const matchedResult = callId ? toolResultByCallId.get(callId) : null;
    const mergedRecord = {
      ...rawCall,
      ...(matchedResult ? {
        output: rawCall.output !== undefined && rawCall.output !== "" ? rawCall.output : (matchedResult.output ?? matchedResult.content ?? matchedResult.text),
        error: rawCall.error !== undefined ? rawCall.error : matchedResult.error,
        isError: rawCall.isError ?? rawCall.is_error ?? matchedResult.isError ?? matchedResult.is_error,
        exitCode: rawCall.exitCode ?? rawCall.exit_code ?? matchedResult.exitCode ?? matchedResult.exit_code,
        status: rawCall.status || rawCall.outcome || matchedResult.status || matchedResult.outcome,
      } : {}),
    };

    const fallbackToolText =
      normalizedStatus(parentMsg?.role) === "tool" && typeof parentMsg?.text === "string"
        ? (/^\s*[（(]\s*(?:ended|completed|output|)\s*[）)]\s*$/i.test(parentMsg.text) ? "" : parentMsg.text)
        : "";
    const outputText = stringifyOutputValue(
      mergedRecord.output !== undefined && mergedRecord.output !== null && mergedRecord.output !== ""
        ? mergedRecord.output
        : (mergedRecord.error !== undefined && mergedRecord.error !== null
          ? mergedRecord.error
          : fallbackToolText),
    );

    const dedupeKey = callId ? `call:${callId}:${command}` : "";
    if (dedupeKey && seenCmdKey.has(dedupeKey)) return;
    if (dedupeKey) seenCmdKey.add(dedupeKey);

    const turnId = String(rawCall.turnId || rawCall.turn_id || parentMsg?.turnId || parentMsg?.turn_id || "").trim();
    const verdictInfo = evaluateCommandVerdict(mergedRecord, outputText);
    const classInfo = classifyCommand(command);
    const startedAt = rawCall.startedAt || rawCall.started_at || parentMsg?.at || "";
    const endedAt = rawCall.endedAt || rawCall.ended_at || "";
    const at = endedAt || startedAt || (turnId ? (turnTimeMap.get(turnId) || "") : "");
    let durationMs = finiteNumber(rawCall.duration, rawCall.duration_ms, rawCall.durationMs);
    if (durationMs === null && startedAt && endedAt) {
      const sMs = parseTimestampMs(startedAt);
      const eMs = parseTimestampMs(endedAt);
      if (sMs > 0 && eMs >= sMs) durationMs = eMs - sMs;
    }

    const preview = truncateOutput(outputText, OUTPUT_PREVIEW_LIMIT);
    seq += 1;
    commands.push({
      id: callId || `cmd-${seq}`,
      seq,
      turnId,
      turnOrdinal: turnId && turnOrdinalMap.has(turnId) ? turnOrdinalMap.get(turnId) : null,
      toolName: toolName || "Shell",
      command,
      cwd,
      category: classInfo.primary,
      categories: classInfo.categories,
      isVerification: classInfo.categories.some(c => VERIFICATION_CATEGORIES.has(c)),
      verdict: verdictInfo.verdict,
      exitCode: verdictInfo.exitCode,
      exitSource: verdictInfo.exitSource,
      inferred: verdictInfo.inferred,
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
    const role = normalizedStatus(msg.role || msg.type);
    const turnId = String(msg.turnId || msg.turn_id || "").trim();

    const calls = Array.isArray(msg.toolCalls)
      ? msg.toolCalls
      : (Array.isArray(msg.tool_calls) ? msg.tool_calls : []);
    for (const tc of calls) {
      recordCommandCall(tc, msg);
    }

    if (Array.isArray(msg.content)) {
      for (const block of msg.content) {
        if (!block || typeof block !== "object") continue;
        const bType = normalizedStatus(block.type);
        if (bType === "tool_use" || bType === "tool_call") {
          recordCommandCall(block, msg);
        }
      }
    }

    if (calls.length === 0 && (role === "tool" || role === "tool_call") && (msg.tool || msg.name || msg.input || msg.arguments)) {
      recordCommandCall(msg, msg);
    }

    if (role === "assistant" || role === "assistant_message") {
      const text = extractTextFromMessageContent(msg);
      if (text && text.trim()) {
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

  const claims = extractAndVerifyClaims(
    assistantMessages,
    commands,
    editSeqs,
    String(view?.session?.cwd || view?.session?.workspace_root || view?.session?.workspaceRoot || "").trim(),
  );
  const stats = computeLedgerStats(commands, claims);

  const session = view?.session || {};
  return {
    session: {
      id: String(session.id || ""),
      title: String(session.title || "").trim() || String(session.id || "未命名会话"),
      cwd: String(session.cwd || "").trim(),
      model: String(session.model || session.agent_config?.model || "").trim(),
      status: String(session.status || "").trim(),
      updatedAt: session.updated_at || session.updatedAt || "",
    },
    messageCount: messages.length,
    commands,
    claims,
    stats,
  };
}

function stripFencedCodeBlocks(markdown) {
  return String(markdown ?? "").replace(/```[\s\S]*?```/g, "\n");
}

function cleanSentenceForClaim(raw) {
  return String(raw ?? "")
    .replace(/^\s*(?:[-*+•]|\d+[.)、])\s+/, "")
    .replace(/^\s*#{1,6}\s+/, "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/__(.*?)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function splitCandidateSentences(text) {
  const withoutCode = stripFencedCodeBlocks(text);
  const lines = withoutCode.split(/\r?\n/);
  const sentences = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    // Skip markdown table divider rows or unchecked TODO task items
    if (/^\|?[-:\s|]+\|?$/.test(trimmed)) continue;
    if (/^(?:[-*+•]|\d+[.)、])?\s*\[\s\]\s*/.test(trimmed)) continue;
    const parts = trimmed.split(/(?<=[。！？；!?;])|(?<=\.)\s+(?=[A-Z\u4e00-\u9fa5])/);
    for (const part of parts) {
      const cleaned = cleanSentenceForClaim(part);
      if (cleaned.length >= 4 && cleaned.length <= 360) {
        sentences.push(cleaned);
      }
    }
  }
  return sentences;
}

function detectClaimDomains(sentence) {
  const domains = [];
  for (const rule of CLAIM_DOMAIN_PATTERNS) {
    if (rule.re.test(sentence)) domains.push(rule.id);
  }
  return domains;
}

function isPositiveVerificationClaim(sentence) {
  if (!CLAIM_POSITIVE_PATTERNS.some(re => re.test(sentence))) return false;
  const normalizedForNeg = sentence
    .replace(POSITIVE_ZERO_DEFECT_RE, "正常")
    .replace(/\b(?:0|zero|no)\s+(?:failed|failing|errors?|failures?)\b/gi, "clean");
  if (CLAIM_NEGATION_OR_FUTURE_PATTERNS.some(re => re.test(normalizedForNeg))) return false;
  return true;
}

const BROAD_SCOPE_CLAIM_RE = /(?:所有|全部|全量|全套|完整|整体)\s*(?:单元|集成|回归|验收)?\s*(?:测试|单测|用例|检查|构建|验证|套件)|(?:all|entire|whole|full)\s+(?:unit\s+|integration\s+)?(?:tests?|test\s+suite|suite|checks?|builds?)|everything\s+(?:passed|passes|green)/i;

const SPECIFIC_TOOL_CLAIM_RULES = [
  { id: "go-test", label: "go test", claimRe: /\bgo\s+test\b/i, cmdRe: /\bgo\s+test\b/i },
  { id: "go-vet", label: "go vet", claimRe: /\bgo\s+vet\b/i, cmdRe: /\bgo\s+vet\b/i },
  { id: "typecheck", label: "typecheck/tsc", claimRe: /\b(?:typecheck|tsc|类型检查)\b/i, cmdRe: /\b(?:typecheck|tsc)\b/i },
  { id: "eslint", label: "eslint", claimRe: /\beslint\b/i, cmdRe: /\beslint\b/i },
  { id: "pytest", label: "pytest", claimRe: /\bpytest\b/i, cmdRe: /\bpytest\b/i },
  { id: "vitest", label: "vitest", claimRe: /\bvitest\b/i, cmdRe: /\bvitest\b/i },
  { id: "jest", label: "jest", claimRe: /\bjest\b/i, cmdRe: /\bjest\b/i },
  { id: "cargo-test", label: "cargo test", claimRe: /\bcargo\s+test\b/i, cmdRe: /\bcargo\s+test\b/i },
  { id: "acceptance", label: "acceptance", claimRe: /\bacceptance(?:\.py)?\b|验收脚本/i, cmdRe: /\bacceptance(?:\.py)?\b/i },
  { id: "npm-build", label: "npm run build", claimRe: /\bnpm\s+run\s+build\b/i, cmdRe: /\bnpm\s+run\s+build\b/i },
  { id: "npm-test", label: "npm test", claimRe: /\bnpm\s+(?:run\s+)?test\b/i, cmdRe: /\bnpm\s+(?:run\s+)?test\b/i },
];

function isBroadScopeClaim(sentence) {
  return BROAD_SCOPE_CLAIM_RE.test(String(sentence ?? ""));
}

function normalizeRepoCwd(rawCwd) {
  let p = String(rawCwd ?? "").trim();
  if (!p) return "";
  p = p.replace(/^file:\/\//, "");
  if (/^[a-z][\w+.-]*:\/\//i.test(p) && !/^[a-z]:[\\/]/i.test(p)) return "";
  p = p.replace(/\/+$/, "");
  const isWindowsPath = /^[A-Za-z]:[\\/]/.test(p) || /^\\\\/.test(p);
  if (isWindowsPath) {
    // Windows paths are case-insensitive: fold the drive letter and the rest.
    if (/^[A-Z]:[\\/]/.test(p)) p = p[0].toLowerCase() + p.slice(1);
    return p.replace(/[\\/]+/g, "/").toLowerCase();
  }
  // POSIX paths are case-sensitive: preserve case so /Repo and /repo stay
  // distinct workspaces and one cannot vouch for the other.
  return p.replace(/\\+/g, "/").replace(/\/{2,}/g, "/");
}

// Collapse `.`/`..` segments after normalizing separators so a statically
// resolved cwd can be compared against the repo root (`/repo/.` is the root,
// `/repo/./pkg` is inside it, `/repo/pkg/..` is the root again).
function resolveDotSegments(p) {
  const norm = normalizeRepoCwd(p);
  if (!norm) return "";
  const winDrive = /^[a-z]:\//i.test(norm) ? norm.slice(0, 3) : "";
  const lead = norm.startsWith("/") ? "/" : winDrive;
  const body = norm.slice(lead.length);
  const out = [];
  for (const part of body.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      out.pop();
      continue;
    }
    out.push(part);
  }
  return `${lead}${out.join("/")}`;
}

function isSubPathOf(child, parent) {
  const c = normalizeRepoCwd(child);
  const p = normalizeRepoCwd(parent);
  if (!c || !p) return false;
  if (c === p) return false;
  if (p === "/") return c.startsWith("/");
  return c.startsWith(`${p}/`);
}

const DIR_FLAG_SUBDIR_RE = /(?:^|\s)(?:-C|--directory|--cwd|--workdir|--prefix|-w|--manifest-path|--rootdir)\s+("[^"]+"|'[^']+'|[^\s;&|]+)/gi;

// Test-selection / filter flags that restrict which tests run, regardless of
// whether the command text claims to cover the whole project.
const TEST_FILTER_FLAG_RE = /(?:^|\s)(?:-{1,2})(?:run|skip|short|k|grep|t|test-name-pattern|testNamePattern|filter|testPathPattern|test\b|tests\b)(?:[=\s]|$)/i;
const PYTEST_MARKER_FILTER_RE = /\bpytest\b[^;&|]*\s(?:-m|--markers)\s+\S/i;
const CARGO_FILTER_RE = /(?:^|\s)(?:--package|--lib|--bin|--test|--bench|--example|--doc|--all-targets)(?=[=\s]|$)|-p\s+\S/i;
const JVM_FILTER_RE = /(?:^|\s)(?:-Dtest=|--tests(?:=|\s))/i;
const PYTEST_TARGET_RE = /\bpytest\b[^;&|]*\s(\.{0,2}\/[\w@*.[\]{}-]+|[\w@*.[\]{}-]+\.(?:py|toml|cfg|ini)|tests?\b(?:\/[\w@*.[\]{}-]+)*)/i;
const NODE_TARGET_RE = /(?:^|\s)(?:node\s+(?:--test\s+)?|vitest(?:\s+run)?\s+|jest\s+|mocha\s+)(\.{0,2}\/?[\w@*.[\]{}-]+(?:\.(?:test|spec)\.[jt]sx?)?|[\w@*.[\]{}-]+\.(?:test|spec)\.[jt]sx?|__tests__)/i;
const BROAD_VITEST_RE = /\b(?:vitest|jest|mocha)\b(?:\s+run)?(?:\s|$)/i;

function isNarrowDirTarget(rawTarget) {
  const target = String(rawTarget ?? "").trim().replace(/^["']|["']$/g, "");
  if (!target || target === "." || target === "./") return false;
  if (target.startsWith("/") || /^[A-Za-z]:[\\/]/.test(target)) {
    if (!sessionRepoRootCwd) return false;
    return normalizeRepoCwd(target) !== sessionRepoRootCwd;
  }
  return true;
}

function commandTargetsSubdir(command) {
  const text = stripUnquotedShellComments(String(command ?? "")).trim();
  if (!text) return false;
  for (const seg of splitTopLevelSegments(text)) {
    const wrapped = unwrapSubshellOrGroup(seg.text);
    if (wrapped) {
      if (commandTargetsSubdir(wrapped.inner)) return true;
      continue;
    }
    const cdInfo = parseCdInvocation(seg.text);
    if (cdInfo) {
      if (cdInfo.bare) return true;
      if (!cdInfo.target || isNarrowDirTarget(cdInfo.target)) return true;
    }
  }
  DIR_FLAG_SUBDIR_RE.lastIndex = 0;
  let m;
  while ((m = DIR_FLAG_SUBDIR_RE.exec(text)) !== null) {
    if (isNarrowDirTarget(m[1])) return true;
  }
  return false;
}

const JS_WORKSPACE_FILTER_RE = /\b(?:npm|yarn|pnpm)\b[^;&|]*(?:\s(?:--workspace|-w|--filter|-F)(?:=|\s)\S|\s--workspaces=false\b|\sworkspace\s+\S)/i;

// Commands whose own exit status says nothing about the verification command
// they are chained to. When the final exit status of a composed command would
// come from one of these, the verification command's own result cannot be
// attributed and the evidence must stay unconfirmed.
const NEUTRAL_EXIT_CMD_RE = /^(?:sudo\s+|nohup\s+|env\s+\S+(?:\s+\S+)*\s+|nice\s+\S+\s+)*(?:true|:|echo\b|printf\b|cat\b|tee\b|head\b|tail\b|less\b|more\b|wc\b|grep\b|egrep\b|fgrep\b|sed\b|awk\b|cut\b|sort\b|uniq\b|tr\b|xargs\b|touch\b|mkdir\b|cp\b|mv\b|rm\b|ls\b|pwd\b|cd\b|sleep\b|date\b|which\b|export\b|source\b|set\b|unset\b|alias\b|yum\b|apt(?:-get)?\b|brew\b|git\s+(?:add|commit|push|pull|fetch|status|log|diff|checkout|branch|tag)\b|node\b(?!.*(?:--test))|curl\b|wget\b|open\b|code\b)/i;

// Commands that can legitimately own the final exit status of an evidence
// command: the verification tools themselves.
const VERIFICATION_EXIT_CMD_RE = /^(?:sudo\s+|nohup\s+|env\s+\S+(?:\s+\S+)*\s+|nice\s+\S+\s+)*(?:go\s+(?:test|vet)|pytest(?:\.exe)?|py\.test|python\d?(?:\.\d+)?\s+-m\s+(?:pytest|unittest)|npm\s+(?:run\s+)?test|yarn\s+(?:run\s+)?test|pnpm\s+(?:run\s+)?test|npx\s+\S+|vitest|jest|mocha|cargo\s+(?:test|nextest)|mvn\b|gradle\b|make\b|acceptance(?:\.py)?|tsc\b|typecheck\b|eslint\b|golangci-lint\b|node\s+--test|python\b)/i;

const SET_PIPEFAIL_ON_RE = /^set\s+(?:[-+][a-zA-Z]+\s+)*-[a-zA-Z]*o\s+pipefail(?:\s+[-+][a-zA-Z]+)*$/;
const SET_PIPEFAIL_OFF_RE = /\bset\s+(?:[-+][a-zA-Z]+\s+)*\+[a-zA-Z]*o\s+pipefail\b/;
const SINGLE_WRAPPER_PREFIX_RE = /^(?:sudo(?:\s+-[a-zA-Z]+)*\s+|nohup\s+|nice(?:\s+-n\s+\S+|\s+-\d+)?\s+|env(?:\s+(?:-[a-zA-Z]+|[A-Za-z_][A-Za-z0-9_]*=\S*))*\s+|builtin(?:\s+--)?\s+|command(?:\s+-p+)*(?:\s+--)?\s+)/i;
const DIRECT_SHELL_QUERY_RE = /^(?:which|type|whereis|hash)\b/i;

function stripUnquotedShellComments(command) {
  const text = String(command ?? "");
  let out = "";
  let quote = "";
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\" && quote === '"') {
        if (text[i + 1] === "\r" && text[i + 2] === "\n") {
          i += 2;
          continue;
        }
        if (text[i + 1] === "\n") {
          i += 1;
          continue;
        }
        if (i + 1 < text.length) {
          out += ch + text[i + 1];
          i += 1;
          continue;
        }
      }
      if (ch === quote) quote = "";
      out += ch;
      continue;
    }
    if (ch === "\\") {
      if (text[i + 1] === "\r" && text[i + 2] === "\n") {
        i += 2;
        continue;
      }
      if (text[i + 1] === "\n") {
        i += 1;
        continue;
      }
      if (i + 1 < text.length) {
        out += ch + text[i + 1];
        i += 1;
      } else {
        out += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      continue;
    }
    if (ch === "#") {
      const prev = i > 0 ? text[i - 1] : "";
      const isWordStart = i === 0
        || /[\s;&|()]/.test(prev)
        || (prev === "{" && (i < 2 || text[i - 2] !== "$"));
      if (isWordStart) {
        while (i < text.length && text[i] !== "\n" && text[i] !== "\r") {
          i += 1;
        }
        if (i < text.length) out += text[i];
        continue;
      }
    }
    out += ch;
  }
  return out;
}

function extractCommandTokensAfterWrappers(segment) {
  const tokens = tokenizeCdArgs(stripUnquotedShellComments(segment));
  let idx = 0;
  for (let step = 0; step < 16 && idx < tokens.length; step += 1) {
    const cmd = tokens[idx].toLowerCase();
    if (cmd === "which" || cmd === "type" || cmd === "whereis" || cmd === "hash") {
      return { tokens: tokens.slice(idx), isQuery: true };
    }
    if (cmd === "command") {
      let j = idx + 1;
      let sawOnlyP = true;
      while (j < tokens.length) {
        const tok = tokens[j];
        if (tok === "--") {
          j += 1;
          break;
        }
        if (!tok.startsWith("-") || tok === "-") break;
        if (/^-[pvV]+$/.test(tok)) {
          if (tok.includes("v") || tok.includes("V")) {
            return { tokens: tokens.slice(idx), isQuery: true };
          }
          j += 1;
          continue;
        }
        sawOnlyP = false;
        break;
      }
      if (!sawOnlyP || j >= tokens.length) {
        return { tokens: tokens.slice(idx), isQuery: false };
      }
      idx = j;
      continue;
    }
    if (cmd === "builtin") {
      idx += 1;
      if (idx < tokens.length && tokens[idx] === "--") idx += 1;
      continue;
    }
    if (cmd === "nohup") {
      idx += 1;
      continue;
    }
    if (cmd === "sudo") {
      idx += 1;
      while (idx < tokens.length && /^-[a-zA-Z]+$/.test(tokens[idx])) idx += 1;
      continue;
    }
    if (cmd === "nice") {
      idx += 1;
      if (idx < tokens.length && tokens[idx] === "-n" && idx + 1 < tokens.length) idx += 2;
      else if (idx < tokens.length && /^-\d+$/.test(tokens[idx])) idx += 1;
      continue;
    }
    if (cmd === "env") {
      idx += 1;
      while (idx < tokens.length && (/^-[a-zA-Z]+$/.test(tokens[idx]) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[idx]))) {
        idx += 1;
      }
      continue;
    }
    break;
  }
  return { tokens: tokens.slice(idx), isQuery: false };
}

function parseCdInvocation(segment) {
  const { tokens, isQuery } = extractCommandTokensAfterWrappers(segment);
  if (isQuery || tokens.length === 0) return null;
  const verb = tokens[0].toLowerCase();
  if (verb !== "cd" && verb !== "pushd" && verb !== "popd") return null;
  if (verb === "popd" || tokens.length === 1) {
    return { verb, bare: true, target: "" };
  }
  return { verb, bare: false, target: extractCdTargetOperandFromTokens(tokens.slice(1)) };
}

function isCommandQueryInvocation(segment) {
  const tokens = tokenizeCdArgs(stripUnquotedShellComments(segment));
  if (tokens.length < 2 || tokens[0].toLowerCase() !== "command") return false;
  for (let i = 1; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (tok === "--") return false;
    if (!tok.startsWith("-") || tok === "-") return false;
    if (/^-[pvV]+$/.test(tok)) {
      if (tok.includes("v") || tok.includes("V")) return true;
      continue;
    }
    return false;
  }
  return false;
}

function isShellQueryCommand(segment) {
  return extractCommandTokensAfterWrappers(segment).isQuery;
}

function isPureShellRedirections(tail) {
  const s = stripUnquotedShellComments(tail).trim();
  if (!s) return true;
  let i = 0;
  while (i < s.length) {
    while (i < s.length && /\s/.test(s[i])) i += 1;
    if (i >= s.length) break;
    // Optional numeric fd prefix (e.g. `2>&1`, `1>/dev/null`) or `{var}` fd
    if (s[i] === "{") {
      const closeBrace = s.indexOf("}", i + 1);
      if (closeBrace === -1 || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(s.slice(i + 1, closeBrace))) return false;
      i = closeBrace + 1;
    } else {
      while (i < s.length && s[i] >= "0" && s[i] <= "9") i += 1;
    }
    const rest = s.slice(i);
    const opMatch = /^(?:<<-|<<<|&>>|&>|<<|>>|<>|>&|<&|>\||>|<)/.exec(rest);
    if (!opMatch) return false;
    i += opMatch[0].length;
    while (i < s.length && (s[i] === " " || s[i] === "\t")) i += 1;
    if (i >= s.length) return false;
    const wordStart = i;
    while (i < s.length) {
      const ch = s[i];
      if (/[\s;&|<>()]/.test(ch)) break;
      if (ch === "\\") {
        i += (i + 1 < s.length) ? 2 : 1;
        continue;
      }
      if (ch === "'" || ch === '"') {
        const q = ch;
        i += 1;
        while (i < s.length) {
          if (q === '"' && s[i] === "\\" && i + 1 < s.length) { i += 2; continue; }
          if (s[i] === q) { i += 1; break; }
          i += 1;
        }
        continue;
      }
      i += 1;
    }
    if (i === wordStart) return false;
  }
  return true;
}

function unwrapSubshellOrGroup(segText) {
  const t = stripUnquotedShellComments(segText).trim();
  if (t.length < 2) return null;
  const open = t[0];
  const close = open === "(" ? ")" : (open === "{" ? "}" : "");
  if (!close) return null;
  let depth = 0;
  let quote = "";
  let closeIdx = -1;
  for (let i = 0; i < t.length; i += 1) {
    const ch = t[i];
    if (quote) {
      if (ch === "\\" && quote === '"' && i + 1 < t.length) {
        i += 1;
        continue;
      }
      if (ch === quote) quote = "";
      continue;
    }
    if (ch === "\\") {
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === open) {
      depth += 1;
    } else if (ch === close) {
      depth -= 1;
      if (depth === 0) {
        closeIdx = i;
        break;
      }
    }
  }
  if (depth !== 0 || closeIdx === -1) return null;
  const tail = t.slice(closeIdx + 1).trim();
  if (tail && !isPureShellRedirections(tail)) return null;
  const inner = t.slice(1, closeIdx).trim();
  return inner ? { kind: open === "(" ? "subshell" : "group", inner } : null;
}

function isTopLevelPipefailOn(segText) {
  const trimmed = String(segText ?? "").trim();
  if (!trimmed || trimmed.startsWith("(") || trimmed.startsWith("{")) return false;
  const unwrapped = trimmed.replace(/^builtin\s+/, "");
  return SET_PIPEFAIL_ON_RE.test(unwrapped);
}

function isTopLevelPipefailOff(segText) {
  const trimmed = String(segText ?? "").trim();
  if (!trimmed || trimmed.startsWith("(") || trimmed.startsWith("{")) return false;
  return SET_PIPEFAIL_OFF_RE.test(trimmed);
}

function resolveGroupPipefail(inner, currentPipefail) {
  const segs = splitTopLevelSegments(inner);
  let state = Boolean(currentPipefail);
  let prevSep = "";
  for (const seg of segs) {
    const inConditionalChain = prevSep === "&&" || prevSep === "||";
    if (isTopLevelPipefailOff(seg.text)) {
      state = false;
    } else if (isTopLevelPipefailOn(seg.text)) {
      if (!inConditionalChain) state = true;
    } else {
      const nested = unwrapSubshellOrGroup(seg.text);
      if (nested && nested.kind === "group") {
        const nextState = resolveGroupPipefail(nested.inner, state);
        if (!nextState) state = false;
        else if (!inConditionalChain) state = true;
      }
    }
    prevSep = seg.sep;
  }
  return state;
}

function isVerificationExitOwner(segment) {
  const trimmed = String(segment ?? "").trim();
  if (!trimmed || isShellQueryCommand(trimmed)) return false;
  const wrapped = unwrapSubshellOrGroup(trimmed);
  if (wrapped) {
    const innerSegs = splitTopLevelSegments(wrapped.inner);
    if (innerSegs.length === 0) return false;
    return isVerificationExitOwner(innerSegs[innerSegs.length - 1].text);
  }
  return VERIFICATION_EXIT_CMD_RE.test(stripWrapperPrefix(trimmed));
}

function segmentContainsVerification(segText) {
  const trimmed = String(segText ?? "").trim();
  if (!trimmed || isShellQueryCommand(trimmed)) return false;
  const wrapped = unwrapSubshellOrGroup(trimmed);
  if (wrapped) {
    return splitTopLevelSegments(wrapped.inner).some(s => segmentContainsVerification(s.text));
  }
  const stripped = stripWrapperPrefix(trimmed);
  return isVerificationExitOwner(stripped) || SPECIFIC_TOOL_CLAIM_RULES.some(r => r.cmdRe.test(stripped));
}

function hasMaskedExitCode(command, initialPipefail = false) {
  const text = String(command ?? "").trim();
  if (!text) return false;

  // `if go test …; then …; fi` and friends: the compound's exit status comes
  // from whichever branch body ran last, not from the test command itself.
  if (/(?:^|[;&|({])\s*if(?:\s|$)/.test(text) || /\bfi\s*$/.test(text)) {
    return true;
  }

  const segments = splitTopLevelSegments(text);
  if (segments.length === 0) return false;

  let pipefailActive = Boolean(initialPipefail);
  let lastSeqIdx = -1;
  for (let i = 0; i < segments.length - 1; i += 1) {
    if (segments[i].sep === ";" || segments[i].sep === ";\n") {
      lastSeqIdx = i;
    }
  }

  let prevSep = "";
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    const inConditionalChain = prevSep === "&&" || prevSep === "||";
    if (seg.sep === "||") {
      return true;
    }
    if (seg.sep === "|" && !pipefailActive) {
      return true;
    }
    if (i <= lastSeqIdx && segmentContainsVerification(seg.text)) {
      return true;
    }
    if (i < segments.length - 1) {
      const wrappedSeg = unwrapSubshellOrGroup(seg.text);
      if (wrappedSeg && segmentContainsVerification(wrappedSeg.inner) && hasMaskedExitCode(wrappedSeg.inner, pipefailActive)) {
        return true;
      }
    }
    if (isTopLevelPipefailOff(seg.text)) {
      pipefailActive = false;
    } else if (isTopLevelPipefailOn(seg.text)) {
      if (!inConditionalChain) pipefailActive = true;
    } else {
      const wrappedPipe = unwrapSubshellOrGroup(seg.text);
      if (wrappedPipe && wrappedPipe.kind === "group") {
        const nextState = resolveGroupPipefail(wrappedPipe.inner, pipefailActive);
        if (!nextState) pipefailActive = false;
        else if (!inConditionalChain) pipefailActive = true;
      }
    }
    prevSep = seg.sep;
  }

  const exitOwner = segments[segments.length - 1].text;
  if (!exitOwner) return false;
  const wrappedExit = unwrapSubshellOrGroup(exitOwner);
  if (wrappedExit) {
    return hasMaskedExitCode(wrappedExit.inner, pipefailActive);
  }
  if (isShellQueryCommand(exitOwner)) {
    return true;
  }
  // Semicolon / newline sequence: the final command owns the exit status, so
  // `go test ./... ; echo finished` proves nothing about the test command.
  if (lastSeqIdx >= 0 && !isVerificationExitOwner(exitOwner)) {
    return true;
  }
  // Single command whose exit owner is a known-neutral wrapper (e.g. just
  // `echo done` cannot be evidence, though such commands rarely reach here).
  if (NEUTRAL_EXIT_CMD_RE.test(exitOwner) && !isVerificationExitOwner(exitOwner)) {
    return true;
  }
  return false;
}

function hasTestFilterOrTarget(command) {
  const text = String(command ?? "").trim();
  if (!text) return false;
  if (TEST_FILTER_FLAG_RE.test(text)) return true;
  if (PYTEST_MARKER_FILTER_RE.test(text)) return true;
  if (JS_WORKSPACE_FILTER_RE.test(text)) return true;
  if (/\bcargo\s+test\b/i.test(text) && CARGO_FILTER_RE.test(text)) return true;
  if (JVM_FILTER_RE.test(text)) return true;
  if (/\bpytest\b/i.test(text) && PYTEST_TARGET_RE.test(text)) return true;
  if (/\b(?:vitest|jest|mocha)\b/i.test(text) && NODE_TARGET_RE.test(text)) return true;
  return false;
}

function isNarrowTargetedCommand(command, cwd = "") {
  const text = String(command ?? "").trim();
  if (!text) return false;

  if (commandTargetsSubdir(text)) return true;
  if (hasTestFilterOrTarget(text)) return true;

  if (/\bgo\s+test\b/i.test(text)) {
    if (/(?:^|\s)-short(?:\s|=|$)/i.test(text)) return true;
    const body = text.replace(/\bgo\s+test\b/i, "");
    const hasBroadPkg = /(?:^|\s)(?:\.\/)?\.\.\.(?:\s|$)/.test(body);
    if (!hasBroadPkg) return true;
  }
  if (/\bnode\s+--test\s+\S+/i.test(text)) return true;
  if (/\b(?:vitest|jest|mocha)\b/i.test(text) && /(?:\.(?:test|spec)\.[jt]sx?|\s-t\s|--testNamePattern)/i.test(text)) return true;
  if (/\bpytest\b/i.test(text) && (/(?:::|\s-k\s|\.py\b)/i.test(text))) return true;
  if (/\bnpm\s+(?:run\s+)?test\s+--\s+\S+/i.test(text)) return true;
  if (/\bvitest\s+run\s+\S+\.(?:test|spec)\.[jt]sx?\b/i.test(text)) return true;
  if (/\bjest\s+\S+\.(?:test|spec)\.(?:[jt]sx?|mjs)\b/i.test(text)) return true;
  if (/\bcargo\s+test\s+[a-zA-Z0-9_:]+\b/i.test(text) && !/\bcargo\s+test\s+--workspace\b/i.test(text)) return true;
  if (cwd && sessionRepoRootCwd) {
    const normCwd = normalizeRepoCwd(cwd);
    if (normCwd && normCwd !== sessionRepoRootCwd) return true;
  }
  return false;
}

function extractMentionedToolRules(sentence) {
  return SPECIFIC_TOOL_CLAIM_RULES.filter(rule => rule.claimRe.test(String(sentence ?? "")));
}

function evidenceOutsideRepo(cmd) {
  const cwd = normalizeRepoCwd(cmd?.cwd);
  if (!cwd || !sessionRepoRootCwd) return false;
  return cwd !== sessionRepoCwdHelper() && !cwd.startsWith(`${sessionRepoCwdHelper()}/`);
}

function sessionRepoCwdHelper() {
  return sessionRepoRootCwd;
}

// Split a command into top-level shell command segments separated by `;`,
// newline, `&&`, `||`, or `|`. Quotes are respected so quoted text containing
// separators does not split the segment.
function splitTopLevelSegments(command) {
  const text = stripUnquotedShellComments(command);
  const segments = [];
  let current = "";
  let quote = "";
  let parenDepth = 0;
  let braceDepth = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\" && quote === '"' && i + 1 < text.length) {
        current += ch + text[i + 1];
        i += 1;
        continue;
      }
      if (ch === quote) quote = "";
      current += ch;
      continue;
    }
    if (ch === "\\" && i + 1 < text.length) {
      current += ch + text[i + 1];
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === "(") {
      parenDepth += 1;
      current += ch;
      continue;
    }
    if (ch === ")" && parenDepth > 0) {
      parenDepth -= 1;
      current += ch;
      continue;
    }
    if (ch === "{" && parenDepth === 0 && (i === 0 || /[\s;&|({]/.test(text[i - 1])) && text[i - 1] !== "$") {
      braceDepth += 1;
      current += ch;
      continue;
    }
    if (ch === "}" && braceDepth > 0 && parenDepth === 0) {
      braceDepth -= 1;
      current += ch;
      continue;
    }
    if (parenDepth === 0 && braceDepth === 0) {
      if (ch === ";") {
        segments.push({ text: current.trim(), sep: ";" });
        current = "";
        continue;
      }
      if (ch === "\n" || ch === "\r") {
        segments.push({ text: current.trim(), sep: ";\n" });
        current = "";
        continue;
      }
      if (ch === "&" && text[i + 1] === "&") {
        segments.push({ text: current.trim(), sep: "&&" });
        i += 1;
        current = "";
        continue;
      }
      if (ch === "|" && text[i + 1] === "|") {
        segments.push({ text: current.trim(), sep: "||" });
        i += 1;
        current = "";
        continue;
      }
      if (ch === "|") {
        segments.push({ text: current.trim(), sep: "|" });
        current = "";
        continue;
      }
    }
    current += ch;
  }
  const tail = current.trim();
  if (tail) segments.push({ text: tail, sep: "" });
  return segments.filter(s => s.text.length > 0);
}

function stripSudoLikePrefix(segment) {
  let cur = String(segment ?? "").trim();
  for (let step = 0; step < 16; step += 1) {
    if (DIRECT_SHELL_QUERY_RE.test(cur)) break;
    const next = cur.replace(SINGLE_WRAPPER_PREFIX_RE, "").trim();
    if (!next || next === cur) break;
    cur = next;
  }
  return cur;
}

function stripWrapperPrefix(segment) {
  // Remove sudo/nohup/env/nice/command -p/builtin wrappers (stopping before
  // command -v/-V query forms) plus `cd x &&` navigation so the underlying
  // verification command can be recognized per segment.
  const stripped = stripSudoLikePrefix(segment);
  if (DIRECT_SHELL_QUERY_RE.test(stripped)) return stripped;
  return stripped.replace(/^(?:cd|pushd)\s+\S+\s*&&\s*/i, "").trim();
}

const CD_NAV_SEGMENT_RE = /^(?:cd|pushd)\s+(.*)$/i;
const CD_BARE_RE = /^(?:cd|pushd|popd)\s*$/i;

function hasCdNavigation(command) {
  const segments = splitTopLevelSegments(String(command ?? ""));
  return segments.some(seg => {
    const wrapped = unwrapSubshellOrGroup(seg.text);
    if (wrapped) return hasCdNavigation(wrapped.inner);
    return Boolean(parseCdInvocation(seg.text));
  });
}

// Statically follow `cd`/`pushd` navigation across the top-level segments of a
// command and return the effective working directory of the LAST (exit-owning)
// segment. Relative targets build on the previous resolved directory, absolute
// targets re-anchor it, and targets that cannot be resolved statically
// (variables, `cd -`, `~`, bare `cd`/`pushd`/`popd`) make the whole result
// unresolvable. Returns "" when unresolvable — an unresolvable effective cwd
// must never be treated as repo evidence.
function tokenizeCdArgs(rawArgs) {
  const s = String(rawArgs ?? "");
  const out = [];
  let cur = "";
  let quote = "";
  let inTok = false;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (quote) {
      if (ch === "\\" && quote === '"' && i + 1 < s.length) {
        cur += s[i + 1];
        i += 1;
        continue;
      }
      if (ch === quote) {
        quote = "";
        continue;
      }
      cur += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      inTok = true;
      continue;
    }
    if (ch === "\\" && i + 1 < s.length) {
      cur += s[i + 1];
      i += 1;
      inTok = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (inTok) {
        out.push(cur);
        cur = "";
        inTok = false;
      }
      continue;
    }
    cur += ch;
    inTok = true;
  }
  if (inTok) out.push(cur);
  return out;
}

function extractCdTargetOperandFromTokens(tokens) {
  let i = 0;
  while (i < tokens.length) {
    const tok = tokens[i];
    if (tok === "--") {
      i += 1;
      break;
    }
    if (/^-[LPe@qs]+$/.test(tok)) {
      i += 1;
      continue;
    }
    if (tok.startsWith("-") && tok.length > 1) {
      return "";
    }
    break;
  }
  return i < tokens.length ? tokens[i].trim() : "";
}

function extractCdTargetOperand(rawArgs) {
  return extractCdTargetOperandFromTokens(tokenizeCdArgs(rawArgs));
}

function effectiveCwdForLastSegment(command, baseCwd) {
  const start = normalizeRepoCwd(baseCwd);
  const segments = splitTopLevelSegments(String(command ?? ""));
  if (segments.length === 0) return start;
  let dir = start;
  let resolved = Boolean(start);
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    const wrapped = unwrapSubshellOrGroup(seg.text);
    if (wrapped) {
      if (i === segments.length - 1) {
        return effectiveCwdForLastSegment(wrapped.inner, resolved ? dir : "");
      }
      if (wrapped.kind === "group") {
        dir = effectiveCwdForLastSegment(wrapped.inner, resolved ? dir : "");
        resolved = Boolean(dir);
      }
      continue;
    }
    const cdInfo = parseCdInvocation(seg.text);
    if (!cdInfo) continue;
    if (cdInfo.bare) {
      resolved = false;
      dir = "";
      continue;
    }
    const target = cdInfo.target;
    if (!target || target === "-" || target.startsWith("~") || /[$`]/.test(target)) {
      resolved = false;
      dir = "";
      continue;
    }
    if (target.startsWith("/") || /^[A-Za-z]:[\\/]/.test(target)) {
      dir = normalizeRepoCwd(target);
      resolved = Boolean(dir);
    } else if (resolved) {
      dir = normalizeRepoCwd(`${dir}/${target}`);
      resolved = Boolean(dir);
    } else {
      dir = "";
    }
  }
  if (!resolved) return "";
  return resolveDotSegments(dir);
}

function effectiveCwdOutsideRepo(cmd) {
  if (!sessionRepoRootCwd) return false;
  const command = String(cmd?.command ?? "");
  if (!hasCdNavigation(command)) return false;
  const eff = effectiveCwdForLastSegment(command, cmd?.cwd);
  if (!eff) return true;
  return eff !== sessionRepoRootCwd && !eff.startsWith(`${sessionRepoRootCwd}/`);
}

function findCausalSegmentForTool(command, toolRule, initialPipefail = false) {
  const text = String(command ?? "").trim();
  if (!text) return false;
  if (/(?:^|[;&|({])\s*if(?:\s|$)/.test(text) || /\bfi\s*$/.test(text)) return false;
  const segments = splitTopLevelSegments(text);
  if (segments.length === 0) return false;
  const separators = segments.slice(0, -1).map(s => s.sep);
  const hasSeq = separators.some(s => s === ";" || s === ";\n");
  const hasOr = separators.some(s => s === "||");
  if (hasSeq || hasOr) return false;
  let pipefailActive = Boolean(initialPipefail);
  let prevSep = "";
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    const inConditionalChain = prevSep === "&&" || prevSep === "||";
    if (seg.sep === "|" && !pipefailActive) return false;
    if (isTopLevelPipefailOff(seg.text)) {
      pipefailActive = false;
    } else if (isTopLevelPipefailOn(seg.text)) {
      if (!inConditionalChain) pipefailActive = true;
    } else {
      const wrappedPipe = unwrapSubshellOrGroup(seg.text);
      if (wrappedPipe && wrappedPipe.kind === "group") {
        const nextState = resolveGroupPipefail(wrappedPipe.inner, pipefailActive);
        if (!nextState) pipefailActive = false;
        else if (!inConditionalChain) pipefailActive = true;
      }
    }
    prevSep = seg.sep;
  }
  const last = segments[segments.length - 1];
  const wrappedLast = unwrapSubshellOrGroup(last.text);
  if (wrappedLast) {
    return findCausalSegmentForTool(wrappedLast.inner, toolRule, pipefailActive);
  }
  if (isShellQueryCommand(last.text)) return false;
  const lastStripped = stripWrapperPrefix(last.text);
  return toolRule.cmdRe.test(lastStripped);
}

let sessionRepoRootCwd = "";

export function extractAndVerifyClaims(assistantMessages, commands, editSeqs = [], repoRootCwd = "") {
  sessionRepoRootCwd = normalizeRepoCwd(repoRootCwd);
  const claims = [];
  let claimSeq = 0;
  const sortedEdits = Array.isArray(editSeqs) ? editSeqs.filter(Number.isFinite).sort((a, b) => a - b) : [];

  for (const msg of assistantMessages) {
    const sentences = splitCandidateSentences(msg.text);
    const seenInMsg = new Set();

    let latestEditBeforeMsg = -1;
    for (const eSeq of sortedEdits) {
      if (eSeq < msg.seq) latestEditBeforeMsg = eSeq;
      else break;
    }

    for (const sentence of sentences) {
      if (!isPositiveVerificationClaim(sentence)) continue;
      const normKey = sentence.toLowerCase();
      if (seenInMsg.has(normKey)) continue;
      seenInMsg.add(normKey);

      const domains = detectClaimDomains(sentence);
      const targetDomains = domains.length > 0 ? domains : ["any"];
      const broadClaim = isBroadScopeClaim(sentence);
      const mentionedTools = extractMentionedToolRules(sentence);

      // Eligible commands must have executed BEFORE this assistant claim.
      const eligible = commands.filter(cmd => cmd.seq < msg.seq);

      const contradictedCmds = [];
      const confirmedCmds = [];
      const missingDomains = [];
      const unknownCmds = [];
      const narrowScopeCmds = [];
      const staleCmds = [];
      const missingTools = [];

      for (const toolRule of mentionedTools) {
        // Named-tool evidence must come from a command segment that necessarily
        // caused the whole command's exit status (`go test ./...; pytest` does
        // not prove `go test passed.` — pytest owns the exit). Scan every
        // segment that runs the claimed tool under that causal rule.
        const toolCausalMatches = eligible.filter(cmd =>
          splitTopLevelSegments(cmd.command).some(seg => toolRule.cmdRe.test(stripWrapperPrefix(seg.text)))
          && findCausalSegmentForTool(cmd.command, toolRule));
        const toolMatches = eligible.filter(cmd => toolRule.cmdRe.test(cmd.command));
        const usableToolMatches = toolCausalMatches.filter(cmd =>
          !evidenceOutsideRepo(cmd)
          && !effectiveCwdOutsideRepo(cmd)
          && !hasTestFilterOrTarget(cmd.command));
        if (toolMatches.length === 0) {
          missingTools.push(toolRule.label);
        } else if (usableToolMatches.length === 0) {
          // The tool ran, but never as the causal exit owner of any command
          // (or only outside the repo / with filters): no usable evidence.
          missingTools.push(toolRule.label);
        } else {
          const latestTool = usableToolMatches[usableToolMatches.length - 1];
          if (latestTool.verdict === "failed") {
            contradictedCmds.push({ domain: toolRule.id, cmd: latestTool });
          } else if (latestEditBeforeMsg > latestTool.seq) {
            staleCmds.push(latestTool);
          } else if (latestTool.verdict !== "passed" || hasMaskedExitCode(latestTool.command)) {
            unknownCmds.push({ domain: toolRule.id, cmd: latestTool });
          }
        }
      }

      for (const domain of targetDomains) {
        const matching = eligible.filter(cmd =>
          domain === "any" ? cmd.isVerification : cmd.categories.includes(domain),
        );
        if (matching.length === 0) {
          missingDomains.push(domain);
          continue;
        }
        // When the claim names a specific tool, generic-domain evidence must
        // come from that tool as the CAUSAL exit owner of its command (see the
        // named-tool branch): a passing `go test` in a `;`/`||` composition,
        // or one whose command's exit belongs to another tool, can never
        // confirm the claim.
        const usable = (mentionedTools.length > 0
          ? matching.filter(cmd =>
            findCausalSegmentForTool(cmd.command, mentionedTools.find(rule => rule.cmdRe.test(cmd.command)) || mentionedTools[0])
            && mentionedTools.some(rule => rule.cmdRe.test(cmd.command)))
          : matching).filter(cmd => !evidenceOutsideRepo(cmd) && !effectiveCwdOutsideRepo(cmd));
        if (usable.length === 0) {
          missingDomains.push(domain);
          continue;
        }
        const latest = usable[usable.length - 1];
        if (latest.verdict === "failed") {
          contradictedCmds.push({ domain, cmd: latest });
          continue;
        }
        if (latest.verdict !== "passed" || hasMaskedExitCode(latest.command)) {
          unknownCmds.push({ domain, cmd: latest });
          continue;
        }
        if (latestEditBeforeMsg > latest.seq) {
          staleCmds.push(latest);
          continue;
        }
        const resolvedScopeCwd = cmd => (
          hasCdNavigation(cmd.command)
            ? effectiveCwdForLastSegment(cmd.command, cmd.cwd)
            : cmd.cwd
        );
        if (broadClaim && isNarrowTargetedCommand(latest.command, resolvedScopeCwd(latest))) {
          const hasBroadPassAfterEdit = usable.some(
            c => c.verdict === "passed" && c.seq > latestEditBeforeMsg
              && !hasMaskedExitCode(c.command)
              && !isNarrowTargetedCommand(c.command, resolvedScopeCwd(c)),
          );
          if (!hasBroadPassAfterEdit) {
            narrowScopeCmds.push(latest);
            continue;
          }
        }
        confirmedCmds.push({ domain, cmd: latest });
      }

      let status = "claim_only";
      let reason = "";
      let evidenceCommands = [];

      if (contradictedCmds.length > 0) {
        status = "contradicted";
        evidenceCommands = contradictedCmds.map(x => x.cmd);
        const first = contradictedCmds[0].cmd;
        const exitDesc = first.exitCode !== null ? `exit ${first.exitCode}` : "执行失败";
        reason = `模型宣称通过，但最近同类命令「${truncateLine(first.command, 72)}」实际结果为 ${exitDesc}。`;
      } else if (
        missingDomains.length === 0
        && missingTools.length === 0
        && unknownCmds.length === 0
        && narrowScopeCmds.length === 0
        && staleCmds.length === 0
        && confirmedCmds.length > 0
      ) {
        status = "confirmed";
        evidenceCommands = confirmedCmds.map(x => x.cmd);
        const first = confirmedCmds[0].cmd;
        const exitDesc = first.exitCode === 0
          ? (first.inferred ? "输出推断 exit 0" : "exit 0")
          : "工具返回完成";
        reason = confirmedCmds.length > 1
          ? `前序共 ${confirmedCmds.length} 类真实命令均已通过（如「${truncateLine(first.command, 56)}」${exitDesc}）。`
          : `由前序真实命令「${truncateLine(first.command, 68)}」（${exitDesc}）证实。`;
      } else {
        status = "claim_only";
        if (narrowScopeCmds.length > 0) {
          evidenceCommands = narrowScopeCmds;
          reason = `模型宣称全量范围通过，但仅找到局部定向命令「${truncateLine(narrowScopeCmds[0].command, 64)}」，覆盖范围不足。`;
        } else if (staleCmds.length > 0) {
          evidenceCommands = staleCmds;
          reason = `最近通过命令「${truncateLine(staleCmds[0].command, 64)}」之后又发生了文件修改，最新改动未经重新验证。`;
        } else if (missingTools.length > 0) {
          evidenceCommands = confirmedCmds.map(x => x.cmd);
          reason = `自述点名了「${missingTools.join("、")}」，但截至此回复未见对应命令执行记录。`;
        } else if (unknownCmds.length > 0 && missingDomains.length === 0) {
          evidenceCommands = unknownCmds.map(x => x.cmd);
          const first = unknownCmds[0].cmd;
          reason = `找到同类命令「${truncateLine(first.command, 64)}」，但其退出码未知或仍在运行，尚不能确认为通过。`;
        } else if (confirmedCmds.length > 0 && missingDomains.length > 0) {
          evidenceCommands = confirmedCmds.map(x => x.cmd);
          const missLabels = missingDomains
            .map(d => (d === "any" ? "构建/测试/检查" : (CATEGORY_LABEL_MAP[d] || d)))
            .join("、");
          reason = `仅有部分证据：缺少「${missLabels}」类真实命令执行记录。`;
        } else {
          const missLabels = missingDomains
            .map(d => (d === "any" ? "构建/测试/检查/验收" : (CATEGORY_LABEL_MAP[d] || d)))
            .join("、");
          reason = `会话历史（截至此回复）未见「${missLabels}」类真实命令执行记录，仅为模型口头自述。`;
        }
      }

      claimSeq += 1;
      claims.push({
        id: `claim-${claimSeq}`,
        seq: msg.seq,
        messageId: msg.id,
        turnId: msg.turnId,
        at: msg.at,
        text: sentence,
        domains: targetDomains,
        status,
        reason,
        evidenceCommandIds: evidenceCommands.map(c => c.id),
        evidenceCommands: evidenceCommands.map(c => ({
          id: c.id,
          command: c.command,
          verdict: c.verdict,
          exitCode: c.exitCode,
          category: c.category,
        })),
      });
    }
  }

  return claims;
}

export function computeLedgerStats(commands, claims) {
  let passed = 0;
  let failed = 0;
  let unknown = 0;
  let running = 0;
  let verificationCommands = 0;

  for (const cmd of commands) {
    if (cmd.isVerification) verificationCommands += 1;
    if (cmd.verdict === "passed") passed += 1;
    else if (cmd.verdict === "failed") failed += 1;
    else if (cmd.verdict === "running") running += 1;
    else unknown += 1;
  }

  let confirmedClaims = 0;
  let contradictedClaims = 0;
  let claimOnlyClaims = 0;

  for (const cl of claims) {
    if (cl.status === "confirmed") confirmedClaims += 1;
    else if (cl.status === "contradicted") contradictedClaims += 1;
    else claimOnlyClaims += 1;
  }

  return {
    totalCommands: commands.length,
    verificationCommands,
    passed,
    failed,
    unknown,
    running,
    totalClaims: claims.length,
    confirmedClaims,
    contradictedClaims,
    claimOnlyClaims,
    unverifiedOrContradictedClaims: contradictedClaims + claimOnlyClaims,
  };
}

function escapeMdCell(value) {
  return String(value ?? "")
    .replace(/\r?\n/g, " ")
    .replace(/\|/g, "\\|")
    .trim();
}

function wrapInlineCode(text) {
  const clean = String(text ?? "").replace(/\r?\n/g, " ; ").trim();
  if (!clean) return "`-`";
  if (!clean.includes("`")) return `\`${clean}\``;
  return `\`\` ${clean} \`\``;
}

function formatExitLabel(cmd) {
  if (cmd.exitCode !== null) return `exit ${cmd.exitCode}`;
  if (cmd.verdict === "passed") return "通过（状态完成）";
  if (cmd.verdict === "failed") return "失败（状态）";
  if (cmd.verdict === "running") return "运行中";
  return "退出码未知";
}

function formatVerdictBadgeText(cmd) {
  if (cmd.verdict === "passed") {
    return cmd.exitCode === 0 ? "通过 · exit 0" : "通过 · 状态完成";
  }
  if (cmd.verdict === "failed") {
    return cmd.exitCode !== null ? `失败 · exit ${cmd.exitCode}` : "失败";
  }
  if (cmd.verdict === "running") return "运行中";
  return "退出码未知";
}

function formatCategoryBadges(categories) {
  if (!Array.isArray(categories) || categories.length === 0) return "其他命令";
  return categories.map(c => CATEGORY_LABEL_MAP[c] || c).join(" / ");
}

export function buildVerificationMarkdown({
  ledger,
  selectedCommandIds,
  selectedClaimIds,
  includeClaimAudit = true,
  includeFailureOutput = true,
  hasMoreHistory = false,
  exportedAt = Date.now(),
}) {
  if (!ledger) return "";
  const cmdIdSet = selectedCommandIds instanceof Set
    ? selectedCommandIds
    : new Set(ledger.commands.map(c => c.id));
  const claimIdSet = selectedClaimIds instanceof Set
    ? selectedClaimIds
    : new Set(ledger.claims.filter(c => c.status !== "confirmed").map(c => c.id));
  const selectedCmds = ledger.commands.filter(c => cmdIdSet.has(c.id));
  const selectedClaims = ledger.claims.filter(c => claimIdSet.has(c.id));
  const contradicted = selectedClaims.filter(c => c.status === "contradicted");
  const claimOnly = selectedClaims.filter(c => c.status === "claim_only");
  const failedSelected = selectedCmds.filter(c => c.verdict === "failed");
  const unknownSelected = selectedCmds.filter(c => c.verdict === "unknown" || c.verdict === "running");
  const passedSelected = selectedCmds.filter(c => c.verdict === "passed");

  const lines = [];
  lines.push(`## 验收账本：${ledger.session.title || ledger.session.id || "当前会话"}`);
  lines.push("");
  lines.push(`- **会话 ID**：\`${ledger.session.id || "--"}\``);
  if (ledger.session.cwd) {
    lines.push(`- **工作目录**：\`${ledger.session.cwd}\``);
  }
  lines.push(`- **导出时间**：${formatFullDateTime(exportedAt)}`);
  lines.push(
    `- **统计概览**：真实命令已选 ${selectedCmds.length} 条（通过 ${passedSelected.length} / 失败 ${failedSelected.length} / 未知 ${unknownSelected.length}）；模型自述核验（已证实 ${ledger.stats.confirmedClaims} / 冲突 ${ledger.stats.contradictedClaims} / 仅自述 ${ledger.stats.claimOnlyClaims}）`,
  );
  if (hasMoreHistory) {
    lines.push("- **范围说明**：当前仅覆盖已加载的近期会话记录，尚有更早历史未载入。");
  }
  lines.push("");

  lines.push("### 真实执行命令与退出码");
  lines.push("");
  if (selectedCmds.length === 0) {
    lines.push("> 未勾选任何真实命令记录。");
  } else {
    lines.push("| 状态 | 类型 | 退出码 | 命令 | 耗时 / 时间 |");
    lines.push("| --- | --- | --- | --- | --- |");
    for (const cmd of selectedCmds) {
      const statusText =
        cmd.verdict === "passed"
          ? "PASS"
          : (cmd.verdict === "failed" ? "FAIL" : (cmd.verdict === "running" ? "RUNNING" : "UNKNOWN"));
      const catText = escapeMdCell(formatCategoryBadges(cmd.categories));
      const exitText = escapeMdCell(formatExitLabel(cmd));
      const cmdCell = escapeMdCell(wrapInlineCode(truncateLine(cmd.command, 220)));
      const timeParts = [];
      const dur = formatDuration(cmd.durationMs);
      if (dur) timeParts.push(dur);
      const ts = formatDateTime(cmd.at);
      if (ts !== "--") timeParts.push(ts);
      const timeCell = escapeMdCell(timeParts.join(" · ") || "--");
      lines.push(`| ${statusText} | ${catText} | ${exitText} | ${cmdCell} | ${timeCell} |`);
    }
  }

  if (includeFailureOutput && failedSelected.length > 0) {
    lines.push("");
    lines.push("### 失败命令输出摘录");
    lines.push("");
    for (const cmd of failedSelected) {
      const snippet = truncateOutput(cmd.outputPreview || "(无输出)", 800).text.trim();
      lines.push(`- ${wrapInlineCode(truncateLine(cmd.command, 140))}（${formatExitLabel(cmd)}）`);
      if (snippet) {
        lines.push("```text");
        lines.push(snippet.replace(/```/g, "'''"));
        lines.push("```");
      }
    }
  }

  const hasRisks = contradicted.length > 0 || claimOnly.length > 0 || failedSelected.length > 0 || unknownSelected.length > 0;
  if (includeClaimAudit && (hasRisks || selectedClaims.length > 0)) {
    lines.push("");
    lines.push("### 模型自述对照与风险提醒");
    lines.push("");
    if (contradicted.length > 0) {
      lines.push("#### 冲突警示（自述与真实命令结果矛盾）");
      for (const cl of contradicted) {
        lines.push(`- **[冲突]** 「${escapeMdCell(cl.text)}」—— ${cl.reason}`);
      }
      lines.push("");
    }
    if (claimOnly.length > 0) {
      lines.push("#### 未实证自述（未见对应真实命令记录，不计为已通过）");
      for (const cl of claimOnly) {
        lines.push(`- **[仅自述]** 「${escapeMdCell(cl.text)}」—— ${cl.reason}`);
      }
      lines.push("");
    }
    if (unknownSelected.length > 0) {
      lines.push("#### 退出码未知项");
      for (const cmd of unknownSelected) {
        lines.push(`- **[未知]** ${wrapInlineCode(truncateLine(cmd.command, 140))}（${formatExitLabel(cmd)}，建议复核完整终端输出）`);
      }
      lines.push("");
    }
    const confirmedSelected = selectedClaims.filter(c => c.status === "confirmed");
    if (confirmedSelected.length > 0) {
      lines.push("#### 已证实模型自述");
      for (const cl of confirmedSelected) {
        lines.push(`- **[已证实]** 「${escapeMdCell(cl.text)}」—— ${cl.reason}`);
      }
      lines.push("");
    }
  }

  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

function fitSnapshotToBudget(snapshot) {
  const clone = {
    id: snapshot.id,
    sessionId: snapshot.sessionId,
    sessionTitle: snapshot.sessionTitle,
    cwd: snapshot.cwd,
    savedAt: snapshot.savedAt,
    hasMoreHistory: Boolean(snapshot.hasMoreHistory),
    selectedCount: snapshot.selectedCount,
    totalCommands: snapshot.totalCommands,
    stats: snapshot.stats,
    markdown: String(snapshot.markdown || ""),
    commands: Array.isArray(snapshot.commands)
      ? snapshot.commands.map(c => ({
        id: c.id,
        command: truncateLine(c.command, 260),
        category: c.category,
        categories: c.categories,
        verdict: c.verdict,
        exitCode: c.exitCode,
        durationMs: c.durationMs,
        at: c.at,
      }))
      : [],
    claims: Array.isArray(snapshot.claims)
      ? snapshot.claims.map(cl => ({
        id: cl.id,
        status: cl.status,
        text: truncateLine(cl.text, 220),
        reason: truncateLine(cl.reason, 220),
        domains: cl.domains,
      }))
      : [],
  };

  let serialized = JSON.stringify(clone);
  if (utf8ByteLength(serialized) <= SNAPSHOT_ITEM_BYTE_BUDGET) return clone;

  clone.commands = clone.commands.slice(-40);
  clone.claims = clone.claims.slice(-20);
  serialized = JSON.stringify(clone);
  if (utf8ByteLength(serialized) <= SNAPSHOT_ITEM_BYTE_BUDGET) return clone;

  // Preserve markdown as primary artifact if payload is still large.
  clone.commands = [];
  clone.claims = [];
  let mdLimit = 18000;
  while (utf8ByteLength(JSON.stringify(clone)) > SNAPSHOT_ITEM_BYTE_BUDGET && mdLimit >= 4000) {
    clone.markdown = `${clone.markdown.slice(0, mdLimit)}\n\n> （快照存储超出单条上限，已截断尾部预览）\n`;
    mdLimit = Math.floor(mdLimit * 0.7);
  }
  return clone;
}

async function copyTextWithFallback(text, ctx) {
  if (typeof ctx?.ui?.copyText === "function") {
    try {
      const res = await ctx.ui.copyText(text);
      if (res && res.copied !== false) {
        return { ok: true, method: "host" };
      }
    } catch {
      // Fall through to sandbox clipboard/execCommand fallback.
    }
  }
  if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text);
      return { ok: true, method: "clipboard" };
    } catch {
      // Fall through to execCommand in opaque sandbox iframe.
    }
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "readonly");
    textarea.style.position = "fixed";
    textarea.style.top = "-9999px";
    textarea.style.left = "-9999px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const copied = typeof document.execCommand === "function" && document.execCommand("copy");
    document.body.removeChild(textarea);
    if (copied) return { ok: true, method: "execCommand" };
  } catch {
    // Ignore and return failure so UI can guide manual copy / download.
  }
  return { ok: false, method: "none" };
}

async function downloadMarkdownFile(filename, content, ctx) {
  if (typeof ctx?.ui?.exportTextFile !== "function") {
    return { ok: false, error: "当前宿主未提供受控文件导出能力" };
  }
  try {
    const res = await ctx.ui.exportTextFile({
      filename,
      content,
      mimeType: "text/markdown",
    });
    if (res && res.exported === false) {
      return { ok: false, error: "宿主未确认文件导出成功" };
    }
    // The sandbox channel only reports that a download was initiated; without
    // an explicit saved-path / verified confirmation we cannot claim the file
    // landed on disk.
    const confirmedPath = typeof res?.confirmedPath === "string" && res.confirmedPath.trim()
      ? res.confirmedPath.trim()
      : (typeof res?.savedPath === "string" && res.savedPath.trim()
        ? res.savedPath.trim()
        : (typeof res?.path === "string" && res.path.trim() ? res.path.trim() : ""));
    const verifiedSaved = confirmedPath
      || res?.verified === true
      || res?.saved === true;
    return {
      ok: true,
      filename: res?.filename || filename,
      confirmedPath: verifiedSaved ? confirmedPath : "",
      downloadInitiated: !confirmedPath,
    };
  } catch (err) {
    return { ok: false, error: err?.message || String(err || "导出失败") };
  }
}

function makeExportFilename(sessionTitle) {
  const d = new Date();
  const pad = v => String(v).padStart(2, "0");
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
  const slug = String(sessionTitle || "session")
    .replace(/[\\/:*?"<>|\s]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32) || "session";
  return `verification-ledger-${slug}-${stamp}.md`;
}

const STYLES = `
:root,
.ekl-root[data-scheme="light"] {
  --ekl-bg: var(--color-bg, #ffffff);
  --ekl-bg-sunken: var(--color-bg-secondary, #f5f5f5);
  --ekl-surface: var(--color-surface, #ffffff);
  --ekl-surface-elevated: var(--color-surface-elevated, #ffffff);
  --ekl-text: var(--color-text, rgba(0, 0, 0, 0.9));
  --ekl-text-sec: var(--color-text-secondary, #626262);
  --ekl-text-muted: var(--color-text-muted, #686868);
  --ekl-line: var(--color-line, rgba(0, 0, 0, 0.12));
  --ekl-border: var(--color-border, rgba(0, 0, 0, 0.16));
  --ekl-hover: var(--color-hover, rgba(0, 0, 0, 0.05));
  --ekl-active: var(--color-active, rgba(0, 0, 0, 0.09));
  --ekl-accent: var(--color-accent, var(--blue, #1783ff));
  --ekl-success: var(--color-success, #27865a);
  --ekl-warning: var(--color-warning, #b4761f);
  --ekl-danger: var(--color-danger, #c64b52);
  --ekl-font-ui: var(--font-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, "PingFang SC", sans-serif);
  --ekl-font-mono: var(--font-mono, ui-monospace, "SF Mono", Menlo, Consolas, monospace);
  --ekl-radius-sm: var(--radius-sm, 6px);
  --ekl-radius-md: var(--radius-md, 8px);
}

.ekl-root[data-scheme="dark"] {
  --ekl-bg: var(--color-bg, #121212);
  --ekl-bg-sunken: var(--color-bg-secondary, #1a1a1a);
  --ekl-surface: var(--color-surface, #1f1f1f);
  --ekl-surface-elevated: var(--color-surface-elevated, #242424);
  --ekl-text: var(--color-text, rgba(255, 255, 255, 0.88));
  --ekl-text-sec: var(--color-text-secondary, #b4b4b4);
  --ekl-text-muted: var(--color-text-muted, #8f8f8f);
  --ekl-line: var(--color-line, rgba(255, 255, 255, 0.12));
  --ekl-border: var(--color-border, rgba(255, 255, 255, 0.16));
  --ekl-hover: var(--color-hover, rgba(255, 255, 255, 0.06));
  --ekl-active: var(--color-active, rgba(255, 255, 255, 0.11));
  --ekl-accent: var(--color-accent, var(--blue, #1a88ff));
  --ekl-success: var(--color-success, #67ca8c);
  --ekl-warning: var(--color-warning, #e3b654);
  --ekl-danger: var(--color-danger, #ff8a8c);
}

.ekl-root {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  background: var(--ekl-bg);
  color: var(--ekl-text);
  font-family: var(--ekl-font-ui);
  font-size: 13px;
  line-height: 1.45;
  overflow: hidden;
  -webkit-font-smoothing: antialiased;
}

.ekl-num {
  font-variant-numeric: tabular-nums;
}

.ekl-mono {
  font-family: var(--ekl-font-mono);
}

.ekl-header {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px 10px;
  border-bottom: 1px solid var(--ekl-line);
  background: var(--ekl-bg);
}

.ekl-header-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.ekl-title-group {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.ekl-title-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: var(--ekl-radius-sm);
  background: color-mix(in srgb, var(--ekl-accent) 12%, transparent);
  color: var(--ekl-accent);
  flex: 0 0 auto;
}

.ekl-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--ekl-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ekl-live-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 11px;
  color: var(--ekl-text-muted);
  background: var(--ekl-bg-sunken);
  border: 1px solid var(--ekl-line);
  white-space: nowrap;
}

.ekl-live-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: var(--ekl-success);
}

.ekl-live-dot.is-loading {
  background: var(--ekl-accent);
  animation: ekl-pulse 1.1s ease-in-out infinite;
}

@keyframes ekl-pulse {
  0%, 100% { opacity: 0.35; }
  50% { opacity: 1; }
}

.ekl-header-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: 0 0 auto;
}

.ekl-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 28px;
  padding: 0 9px;
  border: 1px solid var(--ekl-border);
  border-radius: var(--ekl-radius-sm);
  background: var(--ekl-surface);
  color: var(--ekl-text);
  font-family: var(--ekl-font-ui);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
}

.ekl-btn:hover:not(:disabled) {
  background: var(--ekl-hover);
}

.ekl-btn:active:not(:disabled) {
  background: var(--ekl-active);
}

.ekl-btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

.ekl-btn:focus-visible,
.ekl-select:focus-visible,
.ekl-tab:focus-visible,
.ekl-chip:focus-visible,
.ekl-checkbox:focus-visible,
.ekl-textarea:focus-visible {
  outline: 2px solid var(--ekl-accent);
  outline-offset: 1px;
}

.ekl-btn--icon {
  width: 28px;
  padding: 0;
}

.ekl-btn--primary {
  border-color: transparent;
  background: var(--ekl-accent);
  color: #ffffff;
}

.ekl-btn--primary:hover:not(:disabled) {
  background: color-mix(in srgb, var(--ekl-accent) 88%, #000000);
}

.ekl-btn--ghost {
  border-color: transparent;
  background: transparent;
  color: var(--ekl-text-sec);
}

.ekl-btn--ghost:hover:not(:disabled) {
  background: var(--ekl-hover);
  color: var(--ekl-text);
}

.ekl-btn--danger {
  border-color: color-mix(in srgb, var(--ekl-danger) 40%, transparent);
  background: color-mix(in srgb, var(--ekl-danger) 10%, transparent);
  color: var(--ekl-danger);
}

.ekl-btn--danger:hover:not(:disabled) {
  background: color-mix(in srgb, var(--ekl-danger) 18%, transparent);
}

.ekl-btn--xs {
  height: 24px;
  padding: 0 7px;
  font-size: 11px;
}

.ekl-session-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.ekl-select {
  flex: 1 1 auto;
  min-width: 0;
  height: 30px;
  padding: 0 8px;
  border: 1px solid var(--ekl-border);
  border-radius: var(--ekl-radius-sm);
  background: var(--ekl-surface);
  color: var(--ekl-text);
  font-family: var(--ekl-font-ui);
  font-size: 12.5px;
}

.ekl-meta-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 11.5px;
  color: var(--ekl-text-muted);
}

.ekl-cwd {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 100%;
}

.ekl-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 14px 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.ekl-toast {
  padding: 7px 10px;
  border-radius: var(--ekl-radius-sm);
  font-size: 12px;
  border: 1px solid var(--ekl-line);
  background: var(--ekl-bg-sunken);
  color: var(--ekl-text);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.ekl-toast--success {
  border-color: color-mix(in srgb, var(--ekl-success) 38%, transparent);
  background: color-mix(in srgb, var(--ekl-success) 10%, transparent);
  color: var(--ekl-success);
}

.ekl-toast--warning {
  border-color: color-mix(in srgb, var(--ekl-warning) 42%, transparent);
  background: color-mix(in srgb, var(--ekl-warning) 10%, transparent);
  color: var(--ekl-warning);
}

.ekl-toast--danger {
  border-color: color-mix(in srgb, var(--ekl-danger) 42%, transparent);
  background: color-mix(in srgb, var(--ekl-danger) 10%, transparent);
  color: var(--ekl-danger);
}

.ekl-summary-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

@media (min-width: 680px) {
  .ekl-summary-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

.ekl-stat-card {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 9px 10px;
  border-radius: var(--ekl-radius-md);
  border: 1px solid var(--ekl-line);
  background: var(--ekl-bg-sunken);
  min-width: 0;
}

.ekl-stat-card.is-pass {
  border-color: color-mix(in srgb, var(--ekl-success) 32%, var(--ekl-line));
}

.ekl-stat-card.is-fail {
  border-color: color-mix(in srgb, var(--ekl-danger) 48%, var(--ekl-line));
  background: color-mix(in srgb, var(--ekl-danger) 8%, var(--ekl-bg-sunken));
}

.ekl-stat-card.is-warn {
  border-color: color-mix(in srgb, var(--ekl-warning) 46%, var(--ekl-line));
  background: color-mix(in srgb, var(--ekl-warning) 8%, var(--ekl-bg-sunken));
}

.ekl-stat-label {
  font-size: 11px;
  color: var(--ekl-text-sec);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ekl-stat-value {
  font-size: 20px;
  font-weight: 600;
  line-height: 1.15;
  color: var(--ekl-text);
  font-variant-numeric: tabular-nums;
}

.ekl-stat-value.is-pass { color: var(--ekl-success); }
.ekl-stat-value.is-fail { color: var(--ekl-danger); }
.ekl-stat-value.is-warn { color: var(--ekl-warning); }

.ekl-stat-sub {
  font-size: 11px;
  color: var(--ekl-text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ekl-unknown-strip {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 10px;
  border-radius: var(--ekl-radius-sm);
  border: 1px solid color-mix(in srgb, var(--ekl-warning) 42%, transparent);
  background: color-mix(in srgb, var(--ekl-warning) 10%, transparent);
  color: var(--ekl-warning);
  font-size: 12px;
}

.ekl-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 3px;
  border-radius: var(--ekl-radius-md);
  background: var(--ekl-bg-sunken);
  border: 1px solid var(--ekl-line);
  overflow-x: auto;
}

.ekl-tab {
  flex: 1 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 28px;
  padding: 0 9px;
  border: 1px solid transparent;
  border-radius: var(--ekl-radius-sm);
  background: transparent;
  color: var(--ekl-text-sec);
  font-family: var(--ekl-font-ui);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
}

.ekl-tab:hover {
  color: var(--ekl-text);
  background: var(--ekl-hover);
}

.ekl-tab.is-active {
  background: var(--ekl-surface-elevated);
  border-color: var(--ekl-line);
  color: var(--ekl-text);
}

.ekl-tab-count {
  font-size: 11px;
  padding: 0 5px;
  height: 16px;
  line-height: 16px;
  border-radius: 999px;
  background: var(--ekl-hover);
  color: var(--ekl-text-muted);
  font-variant-numeric: tabular-nums;
}

.ekl-tab-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: var(--ekl-danger);
}

.ekl-tab-dot.is-warn {
  background: var(--ekl-warning);
}

.ekl-toolbar {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.ekl-chip-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
}

.ekl-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 8px;
  border-radius: 999px;
  border: 1px solid var(--ekl-line);
  background: var(--ekl-surface);
  color: var(--ekl-text-sec);
  font-family: var(--ekl-font-ui);
  font-size: 11.5px;
  cursor: pointer;
  white-space: nowrap;
}

.ekl-chip:hover {
  background: var(--ekl-hover);
  color: var(--ekl-text);
}

.ekl-chip.is-active {
  border-color: color-mix(in srgb, var(--ekl-accent) 45%, transparent);
  background: color-mix(in srgb, var(--ekl-accent) 13%, transparent);
  color: var(--ekl-accent);
  font-weight: 500;
}

.ekl-selection-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 11.5px;
  color: var(--ekl-text-muted);
}

.ekl-selection-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

.ekl-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ekl-card {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 10px 11px;
  border-radius: var(--ekl-radius-md);
  border: 1px solid var(--ekl-line);
  background: var(--ekl-surface);
}

.ekl-card.is-contradicted {
  border-left: 3px solid var(--ekl-danger);
  border-color: color-mix(in srgb, var(--ekl-danger) 36%, var(--ekl-line));
}

.ekl-card.is-claim-only {
  border-left: 3px solid var(--ekl-warning);
  border-color: color-mix(in srgb, var(--ekl-warning) 36%, var(--ekl-line));
}

.ekl-card.is-confirmed {
  border-left: 3px solid var(--ekl-success);
}

.ekl-card.is-failed {
  border-color: color-mix(in srgb, var(--ekl-danger) 38%, var(--ekl-line));
}

.ekl-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.ekl-card-head-left {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  min-width: 0;
}

.ekl-checkbox {
  width: 14px;
  height: 14px;
  margin: 0;
  accent-color: var(--ekl-accent);
  cursor: pointer;
  flex: 0 0 auto;
}

.ekl-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 20px;
  padding: 0 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.ekl-badge--pass {
  background: color-mix(in srgb, var(--ekl-success) 14%, transparent);
  color: var(--ekl-success);
}

.ekl-badge--fail {
  background: color-mix(in srgb, var(--ekl-danger) 14%, transparent);
  color: var(--ekl-danger);
}

.ekl-badge--warn {
  background: color-mix(in srgb, var(--ekl-warning) 15%, transparent);
  color: var(--ekl-warning);
}

.ekl-badge--neutral {
  background: var(--ekl-bg-sunken);
  color: var(--ekl-text-sec);
  border: 1px solid var(--ekl-line);
}

.ekl-badge--accent {
  background: color-mix(in srgb, var(--ekl-accent) 13%, transparent);
  color: var(--ekl-accent);
}

.ekl-time {
  font-size: 11px;
  color: var(--ekl-text-muted);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.ekl-cmd-box {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 6px;
  padding: 7px 9px;
  border-radius: var(--ekl-radius-sm);
  background: var(--ekl-bg-sunken);
  border: 1px solid var(--ekl-line);
}

.ekl-cmd-code {
  flex: 1 1 auto;
  min-width: 0;
  font-family: var(--ekl-font-mono);
  font-size: 12px;
  line-height: 1.45;
  color: var(--ekl-text);
  white-space: pre-wrap;
  word-break: break-word;
  overflow-wrap: anywhere;
}

.ekl-card-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.ekl-output-pre {
  margin: 0;
  padding: 8px 9px;
  border-radius: var(--ekl-radius-sm);
  border: 1px solid var(--ekl-line);
  background: var(--ekl-bg-sunken);
  color: var(--ekl-text-sec);
  font-family: var(--ekl-font-mono);
  font-size: 11.5px;
  line-height: 1.45;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 240px;
  overflow: auto;
}

.ekl-notice-banner {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  padding: 8px 10px;
  border-radius: var(--ekl-radius-md);
  border: 1px solid var(--ekl-line);
  background: var(--ekl-bg-sunken);
  color: var(--ekl-text-sec);
  font-size: 12px;
}

.ekl-claim-quote {
  padding: 7px 9px;
  border-radius: var(--ekl-radius-sm);
  background: var(--ekl-bg-sunken);
  color: var(--ekl-text);
  font-size: 12.5px;
  line-height: 1.5;
  word-break: break-word;
}

.ekl-claim-reason {
  font-size: 12px;
  color: var(--ekl-text-sec);
  line-height: 1.45;
}

.ekl-claim-reason.is-contradicted {
  color: var(--ekl-danger);
}

.ekl-claim-reason.is-claim-only {
  color: var(--ekl-warning);
}

.ekl-export-controls {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 11px;
  border-radius: var(--ekl-radius-md);
  border: 1px solid var(--ekl-line);
  background: var(--ekl-bg-sunken);
}

.ekl-toggle-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  font-size: 12px;
  color: var(--ekl-text-sec);
}

.ekl-toggle-label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
}

.ekl-export-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.ekl-textarea {
  width: 100%;
  min-height: 280px;
  resize: vertical;
  padding: 10px 11px;
  border-radius: var(--ekl-radius-md);
  border: 1px solid var(--ekl-border);
  background: var(--ekl-surface);
  color: var(--ekl-text);
  font-family: var(--ekl-font-mono);
  font-size: 11.5px;
  line-height: 1.5;
}

.ekl-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 6px;
  padding: 28px 16px;
  border-radius: var(--ekl-radius-md);
  border: 1px dashed var(--ekl-line);
  color: var(--ekl-text-muted);
}

.ekl-empty-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--ekl-text-sec);
}

.ekl-empty-desc {
  font-size: 12px;
  max-width: 320px;
}

.ekl-load-more-row {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 4px 0 6px;
}

.ekl-snap-item {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 11px;
  border-radius: var(--ekl-radius-md);
  border: 1px solid var(--ekl-line);
  background: var(--ekl-surface);
}

.ekl-snap-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--ekl-text);
  word-break: break-word;
}

.ekl-snap-stats {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 11.5px;
  color: var(--ekl-text-sec);
  font-variant-numeric: tabular-nums;
}

.ekl-snap-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

@media (prefers-reduced-motion: reduce) {
  .ekl-live-dot.is-loading {
    animation: none;
  }
  .ekl-btn {
    transition: none;
  }
}
`;

export function mount(ctx, root) {
  let disposed = false;
  let loadSeq = 0;
  let toastTimer = null;
  let eventRefreshTimer = null;
  let sessionEventSub = null;
  let watchedSessionId = "";

  const state = {
    theme: "dark",
    sessions: [],
    activeSessionId: "",
    selectedSessionId: "",
    view: null,
    historyPages: [],
    hasMoreHistory: false,
    nextBeforeOrdinal: null,
    loadingSessions: false,
    loadingSessionData: false,
    loadingMoreHistory: false,
    error: "",
    historyWarning: "",
    ledger: null,
    activeTab: "commands",
    categoryFilter: "all",
    verdictFilter: "all",
    claimFilter: "all",
    selectedCommandIds: new Set(),
    selectedClaimIds: new Set(),
    userTouchedSelection: false,
    expandedCommandIds: new Set(),
    includeClaimAudit: true,
    includeFailureOutput: true,
    snapshots: [],
    snapshotsLoaded: false,
    viewingSnapshot: null,
    pendingDeleteSnapshotId: "",
    toast: null,
  };

  // Inject styles inside the sandbox iframe head.
  const styleEl = document.createElement("style");
  styleEl.setAttribute("data-ekl-style", PLUGIN_ID);
  styleEl.textContent = STYLES;
  document.head.appendChild(styleEl);

  const container = el("div", "ekl-root");
  root.textContent = "";
  root.appendChild(container);

  function applyTheme(themeObj) {
    if (disposed) return;
    const scheme = themeObj && themeObj.scheme === "light" ? "light" : "dark";
    state.theme = scheme;
    container.dataset.scheme = scheme;
    if (themeObj && themeObj.tokens && typeof themeObj.tokens === "object") {
      for (const [key, value] of Object.entries(themeObj.tokens)) {
        if (key.startsWith("--") && value != null) {
          container.style.setProperty(key, String(value));
        }
      }
    }
  }

  try {
    applyTheme(ctx.ui.theme());
  } catch {
    applyTheme({ scheme: "dark", tokens: {} });
  }
  const themeSub = ctx.ui.onThemeChange(next => applyTheme(next));

  function showToast(text, tone = "info") {
    if (disposed) return;
    if (toastTimer) clearTimeout(toastTimer);
    state.toast = { text, tone };
    render();
    toastTimer = setTimeout(() => {
      toastTimer = null;
      if (disposed) return;
      state.toast = null;
      render();
    }, 3200);
  }

  function clearSessionSubscription() {
    if (sessionEventSub) {
      try { sessionEventSub.dispose(); } catch {}
      sessionEventSub = null;
    }
    watchedSessionId = "";
    if (eventRefreshTimer) {
      clearTimeout(eventRefreshTimer);
      eventRefreshTimer = null;
    }
  }

  function subscribeSelectedSession(sessionId) {
    if (!sessionId || sessionId === watchedSessionId) return;
    clearSessionSubscription();
    watchedSessionId = sessionId;
    try {
      sessionEventSub = ctx.events.on(`session:${sessionId}`, () => {
        if (disposed || state.selectedSessionId !== sessionId) return;
        if (eventRefreshTimer) clearTimeout(eventRefreshTimer);
        eventRefreshTimer = setTimeout(() => {
          eventRefreshTimer = null;
          if (!disposed && state.selectedSessionId === sessionId && !state.loadingSessionData) {
            void refreshCurrentSession({ preserveHistory: true, silent: true });
          }
        }, EVENT_REFRESH_DEBOUNCE_MS);
      });
    } catch {
      sessionEventSub = null;
    }
  }

  function rebuildLedgerAndSelection({ resetSelection = false } = {}) {
    if (!state.view && state.historyPages.length === 0) {
      state.ledger = null;
      return;
    }
    const prevCmdIds = new Set(state.selectedCommandIds);
    const prevClaimIds = new Set(state.selectedClaimIds);
    const knownCmdIds = new Set((state.ledger?.commands || []).map(c => c.id));
    const ledger = extractLedgerData({
      view: state.view,
      historyPages: state.historyPages,
    });
    state.ledger = ledger;

    if (resetSelection || !state.userTouchedSelection) {
      state.selectedCommandIds = new Set();
      const hasVerif = ledger.commands.some(c => c.isVerification);
      for (const cmd of ledger.commands) {
        if (!hasVerif || cmd.isVerification || cmd.verdict === "failed") {
          state.selectedCommandIds.add(cmd.id);
        }
      }
      state.selectedClaimIds = new Set(
        ledger.claims.filter(c => c.status !== "confirmed").map(c => c.id),
      );
      state.userTouchedSelection = false;
    } else {
      const validCmdIds = new Set(ledger.commands.map(c => c.id));
      const nextCmdSel = new Set();
      for (const id of prevCmdIds) {
        if (validCmdIds.has(id)) nextCmdSel.add(id);
      }
      // Auto-select newly arrived verification commands while keeping user's manual choices.
      for (const cmd of ledger.commands) {
        if (!knownCmdIds.has(cmd.id) && (cmd.isVerification || cmd.verdict === "failed")) {
          nextCmdSel.add(cmd.id);
        }
      }
      state.selectedCommandIds = nextCmdSel;

      const validClaimIds = new Set(ledger.claims.map(c => c.id));
      const nextClaimSel = new Set();
      for (const id of prevClaimIds) {
        if (validClaimIds.has(id)) nextClaimSel.add(id);
      }
      state.selectedClaimIds = nextClaimSel;
    }
  }

  async function loadSnapshots() {
    try {
      const index = await ctx.storage.get(SNAPSHOT_INDEX_KEY);
      if (disposed) return;
      state.snapshots = Array.isArray(index) ? index.slice(0, MAX_SNAPSHOTS) : [];
      state.snapshotsLoaded = true;
    } catch {
      if (disposed) return;
      state.snapshots = [];
      state.snapshotsLoaded = true;
    }
    render();
  }

  async function saveCurrentSnapshot() {
    if (!state.ledger) {
      showToast("当前没有可存档的验收记录", "warning");
      return;
    }
    const now = Date.now();
    const id = `snap-${now}-${Math.random().toString(36).slice(2, 7)}`;
    const md = buildVerificationMarkdown({
      ledger: state.ledger,
      selectedCommandIds: state.selectedCommandIds,
      selectedClaimIds: state.selectedClaimIds,
      includeClaimAudit: state.includeClaimAudit,
      includeFailureOutput: state.includeFailureOutput,
      hasMoreHistory: state.hasMoreHistory,
      exportedAt: now,
    });

    const meta = {
      id,
      sessionId: state.ledger.session.id,
      sessionTitle: state.ledger.session.title,
      cwd: state.ledger.session.cwd,
      savedAt: now,
      hasMoreHistory: state.hasMoreHistory,
      selectedCount: state.selectedCommandIds.size,
      totalCommands: state.ledger.commands.length,
      stats: { ...state.ledger.stats },
    };

    const fullPayload = fitSnapshotToBudget({
      ...meta,
      markdown: md,
      commands: state.ledger.commands.filter(c => state.selectedCommandIds.has(c.id)),
      claims: state.ledger.claims,
    });

    try {
      await ctx.storage.set(SNAPSHOT_ITEM_PREFIX + id, fullPayload);
      const currentIndex = Array.isArray(state.snapshots) ? state.snapshots.slice() : [];
      const nextIndex = [meta, ...currentIndex.filter(item => item && item.id !== id)];
      const evicted = nextIndex.splice(MAX_SNAPSHOTS);
      await ctx.storage.set(SNAPSHOT_INDEX_KEY, nextIndex);
      for (const old of evicted) {
        if (old && old.id) {
          ctx.storage.delete(SNAPSHOT_ITEM_PREFIX + old.id).catch(() => {});
        }
      }
      if (disposed) return;
      state.snapshots = nextIndex;
      state.snapshotsLoaded = true;
      showToast(`已存档验收快照（共 ${nextIndex.length}/${MAX_SNAPSHOTS} 条）`, "success");
    } catch (err) {
      showToast(`保存快照失败：${errorText(err)}`, "danger");
    }
  }

  async function openSnapshotDetail(snapshotId) {
    try {
      const detail = await ctx.storage.get(SNAPSHOT_ITEM_PREFIX + snapshotId);
      if (disposed) return;
      if (!detail || typeof detail !== "object") {
        showToast("未找到该快照详情，可能已被清理", "warning");
        return;
      }
      state.viewingSnapshot = detail;
      state.pendingDeleteSnapshotId = "";
      render();
    } catch (err) {
      showToast(`读取快照失败：${errorText(err)}`, "danger");
    }
  }

  async function deleteSnapshot(snapshotId) {
    try {
      const nextIndex = state.snapshots.filter(item => item && item.id !== snapshotId);
      await ctx.storage.set(SNAPSHOT_INDEX_KEY, nextIndex);
      await ctx.storage.delete(SNAPSHOT_ITEM_PREFIX + snapshotId).catch(() => {});
      if (disposed) return;
      state.snapshots = nextIndex;
      if (state.viewingSnapshot && state.viewingSnapshot.id === snapshotId) {
        state.viewingSnapshot = null;
      }
      state.pendingDeleteSnapshotId = "";
      showToast("已删除该历史快照", "success");
    } catch (err) {
      showToast(`删除快照失败：${errorText(err)}`, "danger");
    }
  }

  async function fetchSessionList() {
    state.loadingSessions = true;
    render();
    try {
      const [activeId, listRes] = await Promise.all([
        ctx.getActiveSessionId().catch(() => ctx.activeSessionId() || ""),
        ctx.core.request("sessions.list", {}),
      ]);
      if (disposed) return;
      const rawItems = Array.isArray(listRes)
        ? listRes
        : (Array.isArray(listRes?.items) ? listRes.items : (Array.isArray(listRes?.sessions) ? listRes.sessions : []));
      state.sessions = rawItems
        .filter(item => item && typeof item === "object" && item.id)
        .sort((a, b) => parseTimestampMs(b.updated_at || b.updatedAt) - parseTimestampMs(a.updated_at || a.updatedAt));
      state.activeSessionId = typeof activeId === "string" ? activeId : "";

      if (!state.selectedSessionId) {
        if (state.activeSessionId && state.sessions.some(s => s.id === state.activeSessionId)) {
          state.selectedSessionId = state.activeSessionId;
        } else if (state.activeSessionId) {
          state.selectedSessionId = state.activeSessionId;
        } else if (state.sessions.length > 0) {
          state.selectedSessionId = state.sessions[0].id;
        }
      }
      state.loadingSessions = false;
      render();
    } catch (err) {
      if (disposed) return;
      state.loadingSessions = false;
      state.error = `读取会话列表失败：${errorText(err)}`;
      render();
    }
  }

  async function refreshCurrentSession({ preserveHistory = false, silent = false } = {}) {
    const sessionId = state.selectedSessionId;
    if (!sessionId) {
      state.view = null;
      state.historyPages = [];
      state.hasMoreHistory = false;
      state.nextBeforeOrdinal = null;
      state.ledger = null;
      render();
      return;
    }

    const seq = ++loadSeq;
    if (!silent) {
      state.loadingSessionData = true;
      state.error = "";
      state.historyWarning = "";
      render();
    }

    try {
      const [viewResult, historyResult] = await Promise.allSettled([
        ctx.core.request("sessions.view", { id: sessionId }),
        ctx.core.request("sessions.history", { id: sessionId, pageSize: HISTORY_PAGE_SIZE }),
      ]);
      if (disposed || seq !== loadSeq) return;

      if (viewResult.status === "rejected" && historyResult.status === "rejected") {
        throw viewResult.reason || historyResult.reason;
      }

      if (viewResult.status === "fulfilled") {
        state.view = viewResult.value;
      } else {
        state.view = {
          session: state.sessions.find(s => s.id === sessionId) || { id: sessionId, title: sessionId },
          messages: [],
        };
      }

      if (historyResult.status === "fulfilled" && historyResult.value) {
        const firstPage = historyResult.value;
        if (preserveHistory && state.historyPages.length > 1) {
          state.historyPages = [firstPage, ...state.historyPages.slice(1)];
        } else {
          state.historyPages = [firstPage];
          state.hasMoreHistory = Boolean(firstPage.hasMore);
          state.nextBeforeOrdinal = finiteInt(firstPage.nextBefore);
        }
        state.historyWarning = "";
      } else if (historyResult.status === "rejected") {
        if (!preserveHistory) {
          state.historyPages = [];
          state.hasMoreHistory = false;
          state.nextBeforeOrdinal = null;
        }
        state.historyWarning = `分页历史不可用（已仅展示当前视图）：${errorText(historyResult.reason)}`;
      }

      state.loadingSessionData = false;
      state.error = "";
      rebuildLedgerAndSelection({ resetSelection: !preserveHistory });
      subscribeSelectedSession(sessionId);
      render();
    } catch (err) {
      if (disposed || seq !== loadSeq) return;
      state.loadingSessionData = false;
      state.error = `读取会话记录失败：${errorText(err)}`;
      render();
    }
  }

  async function loadOlderHistory() {
    if (state.loadingMoreHistory || !state.selectedSessionId || !state.hasMoreHistory) return;
    const beforeOrdinal = state.nextBeforeOrdinal;
    if (beforeOrdinal === null || beforeOrdinal <= 0) {
      state.hasMoreHistory = false;
      render();
      return;
    }
    const targetSessionId = state.selectedSessionId;
    const seq = loadSeq;
    state.loadingMoreHistory = true;
    render();
    try {
      const page = await ctx.core.request("sessions.history", {
        id: targetSessionId,
        pageSize: HISTORY_PAGE_SIZE,
        beforeOrdinal,
      });
      if (disposed || seq !== loadSeq || state.selectedSessionId !== targetSessionId) return;

      const nextOrd = finiteInt(page?.nextBefore);
      const advanced = nextOrd !== null && nextOrd < beforeOrdinal;
      if (page && ((Array.isArray(page.messages) && page.messages.length > 0) || (Array.isArray(page.turns) && page.turns.length > 0))) {
        state.historyPages = [...state.historyPages, page];
      }
      state.hasMoreHistory = Boolean(page?.hasMore && advanced);
      state.nextBeforeOrdinal = advanced ? nextOrd : null;
      state.loadingMoreHistory = false;
      rebuildLedgerAndSelection({ resetSelection: false });
      showToast(`已载入更早历史（累计 ${state.ledger?.messageCount || 0} 条消息）`, "success");
    } catch (err) {
      if (disposed || seq !== loadSeq) return;
      state.loadingMoreHistory = false;
      showToast(`加载更早历史失败：${errorText(err)}`, "danger");
    }
  }

  async function switchToSession(sessionId) {
    if (!sessionId || sessionId === state.selectedSessionId) return;
    state.selectedSessionId = sessionId;
    state.view = null;
    state.historyPages = [];
    state.hasMoreHistory = false;
    state.nextBeforeOrdinal = null;
    state.ledger = null;
    state.expandedCommandIds.clear();
    state.userTouchedSelection = false;
    state.viewingSnapshot = null;
    clearSessionSubscription();
    await refreshCurrentSession({ preserveHistory: false });
  }

  async function followActiveSession() {
    try {
      const latest = await ctx.getActiveSessionId();
      if (disposed) return;
      state.activeSessionId = typeof latest === "string" ? latest : "";
      if (!state.activeSessionId) {
        showToast("当前宿主没有活跃会话", "warning");
        return;
      }
      if (state.activeSessionId !== state.selectedSessionId) {
        await switchToSession(state.activeSessionId);
      } else {
        await refreshCurrentSession({ preserveHistory: false });
      }
    } catch (err) {
      showToast(`获取当前会话失败：${errorText(err)}`, "danger");
    }
  }

  async function openSelectedSessionInHost() {
    if (!state.selectedSessionId) return;
    try {
      if (typeof ctx?.sessions?.open === "function") {
        await ctx.sessions.open(state.selectedSessionId);
      } else {
        throw new Error("当前宿主未暴露会话跳转能力");
      }
      showToast("已跳转到对应会话", "success");
    } catch (err) {
      showToast(`打开会话失败：${errorText(err)}`, "warning");
    }
  }

  function renderHeader() {
    const header = el("header", "ekl-header");

    const topRow = el("div", "ekl-header-top");
    const titleGroup = el("div", "ekl-title-group");
    const iconBox = el("span", "ekl-title-icon");
    iconBox.appendChild(createIcon("ledger", 14));
    titleGroup.appendChild(iconBox);
    titleGroup.appendChild(el("span", "ekl-title", "验收账本"));

    const livePill = el("span", "ekl-live-pill");
    const dot = el("span", `ekl-live-dot${state.loadingSessionData || state.loadingSessions ? " is-loading" : ""}`);
    livePill.appendChild(dot);
    livePill.appendChild(el("span", "", state.loadingSessionData || state.loadingSessions ? "同步中" : "沙箱隔离"));
    titleGroup.appendChild(livePill);
    topRow.appendChild(titleGroup);

    const actions = el("div", "ekl-header-actions");

    const followBtn = el("button", "ekl-btn ekl-btn--icon");
    followBtn.type = "button";
    followBtn.title = "跟随当前活跃会话";
    followBtn.setAttribute("aria-label", "跟随当前活跃会话");
    followBtn.appendChild(createIcon("target", 14));
    followBtn.addEventListener("click", () => { void followActiveSession(); });
    actions.appendChild(followBtn);

    const openBtn = el("button", "ekl-btn ekl-btn--icon");
    openBtn.type = "button";
    openBtn.title = "在宿主中定位该会话";
    openBtn.setAttribute("aria-label", "在宿主中定位该会话");
    openBtn.disabled = !state.selectedSessionId;
    openBtn.appendChild(createIcon("open", 14));
    openBtn.addEventListener("click", () => { void openSelectedSessionInHost(); });
    actions.appendChild(openBtn);

    const refreshBtn = el("button", "ekl-btn ekl-btn--icon");
    refreshBtn.type = "button";
    refreshBtn.title = "刷新会话列表与当前记录";
    refreshBtn.setAttribute("aria-label", "刷新");
    refreshBtn.disabled = state.loadingSessionData || state.loadingSessions;
    refreshBtn.appendChild(createIcon("refresh", 14));
    refreshBtn.addEventListener("click", () => {
      void fetchSessionList().then(() => refreshCurrentSession({ preserveHistory: false }));
    });
    actions.appendChild(refreshBtn);

    topRow.appendChild(actions);
    header.appendChild(topRow);

    const sessionRow = el("div", "ekl-session-row");
    const select = el("select", "ekl-select");
    select.setAttribute("aria-label", "选择要核验的会话");

    const optionsList = state.sessions.slice();
    if (state.selectedSessionId && !optionsList.some(s => s.id === state.selectedSessionId)) {
      optionsList.unshift({
        id: state.selectedSessionId,
        title: state.ledger?.session?.title || state.selectedSessionId,
      });
    }

    if (optionsList.length === 0) {
      const opt = el("option", "", state.loadingSessions ? "正在读取会话列表…" : "暂无可用会话");
      opt.value = "";
      select.appendChild(opt);
      select.disabled = true;
    } else {
      for (const s of optionsList) {
        const opt = document.createElement("option");
        opt.value = s.id;
        const isCurrent = s.id === state.activeSessionId;
        const title = String(s.title || s.id).trim();
        opt.textContent = `${isCurrent ? "[当前] " : ""}${truncateLine(title, 48)}`;
        if (s.id === state.selectedSessionId) opt.selected = true;
        select.appendChild(opt);
      }
      select.addEventListener("change", () => {
        void switchToSession(select.value);
      });
    }
    sessionRow.appendChild(select);
    header.appendChild(sessionRow);

    if (state.ledger) {
      const metaBar = el("div", "ekl-meta-bar");
      const cwdEl = el("span", "ekl-cwd ekl-mono", state.ledger.session.cwd || `会话 ${state.ledger.session.id}`);
      cwdEl.title = state.ledger.session.cwd || state.ledger.session.id;
      metaBar.appendChild(cwdEl);

      const rightMeta = el("span", "ekl-num", `已扫描 ${state.ledger.messageCount} 条记录 · ${state.historyPages.length || 1} 页`);
      metaBar.appendChild(rightMeta);
      header.appendChild(metaBar);
    }

    return header;
  }

  function renderSummaryCards(stats) {
    const wrap = el("section", "");
    const grid = el("div", "ekl-summary-grid");

    const c1 = el("div", `ekl-stat-card${stats.passed > 0 ? " is-pass" : ""}`);
    c1.appendChild(el("div", "ekl-stat-label", "真实通过命令"));
    c1.appendChild(el("div", `ekl-stat-value${stats.passed > 0 ? " is-pass" : ""}`, String(stats.passed)));
    c1.appendChild(el("div", "ekl-stat-sub ekl-num", `共 ${stats.totalCommands} 条命令记录`));
    grid.appendChild(c1);

    const c2 = el("div", `ekl-stat-card${stats.failed > 0 ? " is-fail" : ""}`);
    c2.appendChild(el("div", "ekl-stat-label", "真实失败命令"));
    c2.appendChild(el("div", `ekl-stat-value${stats.failed > 0 ? " is-fail" : ""}`, String(stats.failed)));
    c2.appendChild(el("div", "ekl-stat-sub", stats.failed > 0 ? "存在非 0 退出或报错" : "无失败命令"));
    grid.appendChild(c2);

    const c3 = el("div", `ekl-stat-card${stats.confirmedClaims > 0 ? " is-pass" : ""}`);
    c3.appendChild(el("div", "ekl-stat-label", "已证实自述"));
    c3.appendChild(el("div", `ekl-stat-value${stats.confirmedClaims > 0 ? " is-pass" : ""}`, String(stats.confirmedClaims)));
    c3.appendChild(el("div", "ekl-stat-sub", "有真实通过命令支撑"));
    grid.appendChild(c3);

    const riskClass = stats.contradictedClaims > 0 ? " is-fail" : (stats.claimOnlyClaims > 0 ? " is-warn" : "");
    const c4 = el("div", `ekl-stat-card${riskClass}`);
    c4.appendChild(el("div", "ekl-stat-label", "待核实 / 冲突自述"));
    c4.appendChild(el("div", `ekl-stat-value${riskClass}`, String(stats.unverifiedOrContradictedClaims)));
    c4.appendChild(el("div", "ekl-stat-sub ekl-num", `冲突 ${stats.contradictedClaims} · 仅自述 ${stats.claimOnlyClaims}`));
    grid.appendChild(c4);

    wrap.appendChild(grid);

    if (stats.unknown > 0 || stats.running > 0) {
      const strip = el("div", "ekl-unknown-strip");
      strip.style.marginTop = "8px";
      strip.appendChild(createIcon("alert", 14));
      const parts = [];
      if (stats.unknown > 0) parts.push(`${stats.unknown} 条命令退出码未知`);
      if (stats.running > 0) parts.push(`${stats.running} 条命令仍在运行`);
      strip.appendChild(el("span", "", `${parts.join("，")}；未计入“真实通过命令”，请展开原始输出人工复核。`));
      wrap.appendChild(strip);
    }

    return wrap;
  }

  function renderTabs(stats) {
    const nav = el("nav", "ekl-tabs");
    nav.setAttribute("role", "tablist");

    const tabs = [
      { id: "commands", label: "真实命令", count: stats ? stats.totalCommands : 0, alert: stats && stats.failed > 0 ? "fail" : "" },
      {
        id: "claims",
        label: "自述对照",
        count: stats ? stats.totalClaims : 0,
        alert: stats && stats.contradictedClaims > 0 ? "fail" : (stats && stats.claimOnlyClaims > 0 ? "warn" : ""),
      },
      { id: "export", label: "导出预览", count: state.selectedCommandIds.size, alert: "" },
      { id: "snapshots", label: "历史快照", count: state.snapshots.length, alert: "" },
    ];

    for (const item of tabs) {
      const btn = el("button", `ekl-tab${state.activeTab === item.id ? " is-active" : ""}`);
      btn.type = "button";
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", String(state.activeTab === item.id));
      btn.appendChild(el("span", "", item.label));
      btn.appendChild(el("span", "ekl-tab-count", String(item.count)));
      if (item.alert) {
        btn.appendChild(el("span", `ekl-tab-dot${item.alert === "warn" ? " is-warn" : ""}`));
      }
      btn.addEventListener("click", () => {
        state.activeTab = item.id;
        if (item.id !== "snapshots") state.viewingSnapshot = null;
        render();
      });
      nav.appendChild(btn);
    }

    return nav;
  }

  function renderCommandsTab(ledger) {
    const frag = document.createDocumentFragment();

    const toolbar = el("div", "ekl-toolbar");

    const catRow = el("div", "ekl-chip-row");
    const catDefs = [{ id: "all", label: "全部类型" }, ...COMMAND_CATEGORIES];
    for (const cat of catDefs) {
      const count = cat.id === "all"
        ? ledger.commands.length
        : ledger.commands.filter(c => c.categories.includes(cat.id)).length;
      const chip = el("button", `ekl-chip${state.categoryFilter === cat.id ? " is-active" : ""}`);
      chip.type = "button";
      chip.appendChild(el("span", "", cat.label));
      chip.appendChild(el("span", "ekl-num", String(count)));
      chip.addEventListener("click", () => {
        state.categoryFilter = cat.id;
        render();
      });
      catRow.appendChild(chip);
    }
    toolbar.appendChild(catRow);

    const verdictRow = el("div", "ekl-chip-row");
    const verdictDefs = [
      { id: "all", label: "全部状态" },
      { id: "passed", label: "通过" },
      { id: "failed", label: "失败" },
      { id: "unknown", label: "未知/运行中" },
    ];
    for (const v of verdictDefs) {
      const chip = el("button", `ekl-chip${state.verdictFilter === v.id ? " is-active" : ""}`);
      chip.type = "button";
      chip.textContent = v.label;
      chip.addEventListener("click", () => {
        state.verdictFilter = v.id;
        render();
      });
      verdictRow.appendChild(chip);
    }
    toolbar.appendChild(verdictRow);

    const selBar = el("div", "ekl-selection-bar");
    selBar.appendChild(el("span", "ekl-num", `已勾选 ${state.selectedCommandIds.size} / ${ledger.commands.length} 条用于导出`));

    const selActions = el("div", "ekl-selection-actions");

    const selectAllBtn = el("button", "ekl-btn ekl-btn--ghost ekl-btn--xs", "全选");
    selectAllBtn.type = "button";
    selectAllBtn.addEventListener("click", () => {
      state.userTouchedSelection = true;
      state.selectedCommandIds = new Set(ledger.commands.map(c => c.id));
      render();
    });
    selActions.appendChild(selectAllBtn);

    const selectRealOnlyBtn = el("button", "ekl-btn ekl-btn--ghost ekl-btn--xs", "仅选真实命令");
    selectRealOnlyBtn.type = "button";
    selectRealOnlyBtn.title = "选中全部真实命令并取消自述勾选";
    selectRealOnlyBtn.addEventListener("click", () => {
      state.userTouchedSelection = true;
      state.selectedCommandIds = new Set(ledger.commands.map(c => c.id));
      state.selectedClaimIds.clear();
      showToast("已切换为仅选真实命令（已清空自述勾选）", "info");
    });
    selActions.appendChild(selectRealOnlyBtn);

    const selectVerifBtn = el("button", "ekl-btn ekl-btn--ghost ekl-btn--xs", "仅选构建/测试");
    selectVerifBtn.type = "button";
    selectVerifBtn.addEventListener("click", () => {
      state.userTouchedSelection = true;
      state.selectedCommandIds = new Set(ledger.commands.filter(c => c.isVerification).map(c => c.id));
      render();
    });
    selActions.appendChild(selectVerifBtn);

    const clearSelBtn = el("button", "ekl-btn ekl-btn--ghost ekl-btn--xs", "清空");
    clearSelBtn.type = "button";
    clearSelBtn.addEventListener("click", () => {
      state.userTouchedSelection = true;
      state.selectedCommandIds.clear();
      render();
    });
    selActions.appendChild(clearSelBtn);

    selBar.appendChild(selActions);
    toolbar.appendChild(selBar);
    frag.appendChild(toolbar);

    const filtered = ledger.commands.filter(cmd => {
      if (state.categoryFilter !== "all" && !cmd.categories.includes(state.categoryFilter)) return false;
      if (state.verdictFilter === "passed" && cmd.verdict !== "passed") return false;
      if (state.verdictFilter === "failed" && cmd.verdict !== "failed") return false;
      if (state.verdictFilter === "unknown" && cmd.verdict !== "unknown" && cmd.verdict !== "running") return false;
      return true;
    });

    if (filtered.length === 0) {
      const empty = el("div", "ekl-empty");
      empty.appendChild(el("div", "ekl-empty-title", ledger.commands.length === 0 ? "未检测到真实命令执行记录" : "当前筛选条件下无匹配命令"));
      empty.appendChild(
        el(
          "div",
          "ekl-empty-desc",
          ledger.commands.length === 0
            ? (state.hasMoreHistory
              ? "当前已加载的近期记录中没有命令行工具调用，可尝试点击下方「加载更早历史」继续向前检索。"
              : "该会话记录中未出现 Bash / Shell / RunCommand 等命令执行工具调用。")
            : "尝试切换分类或状态筛选查看全部记录。",
        ),
      );
      frag.appendChild(empty);
    } else {
      const list = el("div", "ekl-list");
      // Show newest executions first for quick verification inspection.
      const ordered = filtered.slice().reverse();
      for (const cmd of ordered) {
        const card = el("article", `ekl-card${cmd.verdict === "failed" ? " is-failed" : ""}`);

        const head = el("div", "ekl-card-head");
        const headLeft = el("div", "ekl-card-head-left");

        const cb = el("input", "ekl-checkbox");
        cb.type = "checkbox";
        cb.checked = state.selectedCommandIds.has(cmd.id);
        cb.setAttribute("aria-label", `勾选命令 ${truncateLine(cmd.command, 40)}`);
        cb.addEventListener("change", () => {
          state.userTouchedSelection = true;
          if (cb.checked) state.selectedCommandIds.add(cmd.id);
          else state.selectedCommandIds.delete(cmd.id);
          render();
        });
        headLeft.appendChild(cb);

        const badgeClass =
          cmd.verdict === "passed"
            ? "ekl-badge--pass"
            : (cmd.verdict === "failed" ? "ekl-badge--fail" : "ekl-badge--warn");
        const verdictBadge = el("span", `ekl-badge ${badgeClass}`, formatVerdictBadgeText(cmd));
        if (cmd.inferred && cmd.verdict === "passed") {
          verdictBadge.title = "原始输出未附数字退出码，依据工具无错完成状态判定";
        }
        headLeft.appendChild(verdictBadge);

        for (const catId of cmd.categories) {
          const catBadge = el(
            "span",
            `ekl-badge ${VERIFICATION_CATEGORIES.has(catId) ? "ekl-badge--accent" : "ekl-badge--neutral"}`,
            CATEGORY_LABEL_MAP[catId] || catId,
          );
          headLeft.appendChild(catBadge);
        }

        head.appendChild(headLeft);

        const timeBits = [];
        const dur = formatDuration(cmd.durationMs);
        if (dur) timeBits.push(dur);
        const ts = formatDateTime(cmd.at);
        if (ts !== "--") timeBits.push(ts);
        if (timeBits.length > 0) {
          head.appendChild(el("span", "ekl-time", timeBits.join(" · ")));
        }
        card.appendChild(head);

        const cmdBox = el("div", "ekl-cmd-box");
        cmdBox.appendChild(el("div", "ekl-cmd-code", cmd.command));

        const copyCmdBtn = el("button", "ekl-btn ekl-btn--ghost ekl-btn--icon");
        copyCmdBtn.type = "button";
        copyCmdBtn.title = "复制原始命令";
        copyCmdBtn.setAttribute("aria-label", "复制原始命令");
        copyCmdBtn.appendChild(createIcon("copy", 13));
        copyCmdBtn.addEventListener("click", async () => {
          const res = await copyTextWithFallback(cmd.command, ctx);
          showToast(res.ok ? "已复制命令" : "无法直接写入剪贴板，请手动选中复制", res.ok ? "success" : "warning");
        });
        cmdBox.appendChild(copyCmdBtn);
        card.appendChild(cmdBox);

        const foot = el("div", "ekl-card-foot");
        const metaInfo = [cmd.toolName];
        if (cmd.cwd) metaInfo.push(truncateLine(cmd.cwd, 36));
        foot.appendChild(el("span", "ekl-time ekl-mono", metaInfo.join(" · ")));

        const hasOutput = Boolean(cmd.outputPreview && cmd.outputPreview.trim());
        const expanded = state.expandedCommandIds.has(cmd.id);
        const toggleBtn = el("button", "ekl-btn ekl-btn--ghost ekl-btn--xs");
        toggleBtn.type = "button";
        toggleBtn.disabled = !hasOutput;
        toggleBtn.appendChild(createIcon(expanded ? "chevronDown" : "chevronRight", 12));
        toggleBtn.appendChild(
          el(
            "span",
            "",
            !hasOutput
              ? "无输出内容"
              : (expanded ? "收起输出摘要" : `展开输出摘要${cmd.outputTruncated ? "（已截断）" : ""}`),
          ),
        );
        toggleBtn.addEventListener("click", () => {
          if (state.expandedCommandIds.has(cmd.id)) state.expandedCommandIds.delete(cmd.id);
          else state.expandedCommandIds.add(cmd.id);
          render();
        });
        foot.appendChild(toggleBtn);
        card.appendChild(foot);

        if (expanded && hasOutput) {
          const pre = el("pre", "ekl-output-pre", cmd.outputPreview);
          card.appendChild(pre);
        }

        list.appendChild(card);
      }
      frag.appendChild(list);
    }

    if (state.hasMoreHistory) {
      const moreRow = el("div", "ekl-load-more-row");
      const moreBtn = el("button", "ekl-btn");
      moreBtn.type = "button";
      moreBtn.disabled = state.loadingMoreHistory;
      moreBtn.appendChild(createIcon("history", 13));
      moreBtn.appendChild(el("span", "", state.loadingMoreHistory ? "正在加载更早历史…" : "加载更早历史"));
      moreBtn.addEventListener("click", () => { void loadOlderHistory(); });
      moreRow.appendChild(moreBtn);
      frag.appendChild(moreRow);
    }

    return frag;
  }

  function renderClaimsTab(ledger) {
    const frag = document.createDocumentFragment();

    const banner = el("div", "ekl-notice-banner");
    banner.appendChild(createIcon("alert", 15));
    banner.appendChild(
      el(
        "span",
        "",
        "模型口头宣称「测试通过 / 构建成功」不等于真实通过。下方每条结论均与同回合及前序真实命令退出码交叉核对。",
      ),
    );
    frag.appendChild(banner);

    const filterRow = el("div", "ekl-chip-row");
    const filters = [
      { id: "all", label: "全部自述", count: ledger.claims.length },
      { id: "contradicted", label: "冲突警示", count: ledger.stats.contradictedClaims },
      { id: "claim_only", label: "仅模型自述", count: ledger.stats.claimOnlyClaims },
      { id: "confirmed", label: "已有真实支撑", count: ledger.stats.confirmedClaims },
    ];
    for (const f of filters) {
      const chip = el("button", `ekl-chip${state.claimFilter === f.id ? " is-active" : ""}`);
      chip.type = "button";
      chip.appendChild(el("span", "", f.label));
      chip.appendChild(el("span", "ekl-num", String(f.count)));
      chip.addEventListener("click", () => {
        state.claimFilter = f.id;
        render();
      });
      filterRow.appendChild(chip);
    }
    frag.appendChild(filterRow);

    if (ledger.claims.length > 0) {
      const claimSelBar = el("div", "ekl-selection-bar");
      claimSelBar.appendChild(el("span", "ekl-num", `已勾选 ${state.selectedClaimIds.size} / ${ledger.claims.length} 条自述用于导出`));
      const claimSelActions = el("div", "ekl-selection-actions");

      const allClaimsBtn = el("button", "ekl-btn ekl-btn--ghost ekl-btn--xs", "全选");
      allClaimsBtn.type = "button";
      allClaimsBtn.addEventListener("click", () => {
        state.userTouchedSelection = true;
        state.selectedClaimIds = new Set(ledger.claims.map(c => c.id));
        render();
      });
      claimSelActions.appendChild(allClaimsBtn);

      const riskClaimsBtn = el("button", "ekl-btn ekl-btn--ghost ekl-btn--xs", "仅选风险项");
      riskClaimsBtn.type = "button";
      riskClaimsBtn.addEventListener("click", () => {
        state.userTouchedSelection = true;
        state.selectedClaimIds = new Set(ledger.claims.filter(c => c.status !== "confirmed").map(c => c.id));
        render();
      });
      claimSelActions.appendChild(riskClaimsBtn);

      const clearClaimsBtn = el("button", "ekl-btn ekl-btn--ghost ekl-btn--xs", "清空");
      clearClaimsBtn.type = "button";
      clearClaimsBtn.addEventListener("click", () => {
        state.userTouchedSelection = true;
        state.selectedClaimIds.clear();
        render();
      });
      claimSelActions.appendChild(clearClaimsBtn);

      claimSelBar.appendChild(claimSelActions);
      frag.appendChild(claimSelBar);
    }

    const filtered = ledger.claims.filter(c => state.claimFilter === "all" || c.status === state.claimFilter);

    if (filtered.length === 0) {
      const empty = el("div", "ekl-empty");
      empty.appendChild(el("div", "ekl-empty-title", ledger.claims.length === 0 ? "未检测到模型自述通过宣称" : "当前筛选下无匹配条目"));
      empty.appendChild(
        el(
          "div",
          "ekl-empty-desc",
          ledger.claims.length === 0
            ? "助手回复中尚未出现「测试通过」「构建成功」「verified」等结论性声明。"
            : "切换上方筛选查看其他核验状态。",
        ),
      );
      frag.appendChild(empty);
      return frag;
    }

    // Sort contradicted -> claim_only -> confirmed, newest first within each tier.
    const tierOrder = { contradicted: 0, claim_only: 1, confirmed: 2 };
    const sorted = filtered.slice().sort((a, b) => {
      const diff = (tierOrder[a.status] ?? 9) - (tierOrder[b.status] ?? 9);
      return diff !== 0 ? diff : b.seq - a.seq;
    });

    const list = el("div", "ekl-list");
    for (const cl of sorted) {
      const cardTone =
        cl.status === "contradicted"
          ? " is-contradicted"
          : (cl.status === "claim_only" ? " is-claim-only" : " is-confirmed");
      const card = el("article", `ekl-card${cardTone}`);

      const head = el("div", "ekl-card-head");
      const headLeft = el("div", "ekl-card-head-left");

      const cb = el("input", "ekl-checkbox");
      cb.type = "checkbox";
      cb.checked = state.selectedClaimIds.has(cl.id);
      cb.setAttribute("aria-label", "导出时包含此自述记录");
      cb.addEventListener("change", () => {
        state.userTouchedSelection = true;
        if (cb.checked) state.selectedClaimIds.add(cl.id);
        else state.selectedClaimIds.delete(cl.id);
        render();
      });
      headLeft.appendChild(cb);

      if (cl.status === "contradicted") {
        headLeft.appendChild(el("span", "ekl-badge ekl-badge--fail", "冲突警示 · 命令非 0"));
      } else if (cl.status === "claim_only") {
        headLeft.appendChild(el("span", "ekl-badge ekl-badge--warn", "仅模型自述 · 未实证"));
      } else {
        headLeft.appendChild(el("span", "ekl-badge ekl-badge--pass", "已有真实证据支撑"));
      }

      for (const dom of cl.domains) {
        const label = dom === "any" ? "综合验收" : (CATEGORY_LABEL_MAP[dom] || dom);
        headLeft.appendChild(el("span", "ekl-badge ekl-badge--neutral", label));
      }
      head.appendChild(headLeft);

      const ts = formatDateTime(cl.at);
      if (ts !== "--") head.appendChild(el("span", "ekl-time", ts));
      card.appendChild(head);

      card.appendChild(el("div", "ekl-claim-quote", `「${cl.text}」`));

      const reasonTone =
        cl.status === "contradicted"
          ? " is-contradicted"
          : (cl.status === "claim_only" ? " is-claim-only" : "");
      card.appendChild(el("div", `ekl-claim-reason${reasonTone}`, cl.reason));

      if (Array.isArray(cl.evidenceCommands) && cl.evidenceCommands.length > 0) {
        for (const ev of cl.evidenceCommands) {
          const evBox = el("div", "ekl-cmd-box");
          evBox.appendChild(el("div", "ekl-cmd-code", ev.command));
          const evBadgeTone = ev.verdict === "passed" ? "ekl-badge--pass" : (ev.verdict === "failed" ? "ekl-badge--fail" : "ekl-badge--warn");
          evBox.appendChild(el("span", `ekl-badge ${evBadgeTone}`, formatExitLabel(ev)));
          card.appendChild(evBox);
        }
      }

      list.appendChild(card);
    }

    frag.appendChild(list);
    return frag;
  }

  function renderExportTab(ledger) {
    const frag = document.createDocumentFragment();

    const markdown = buildVerificationMarkdown({
      ledger,
      selectedCommandIds: state.selectedCommandIds,
      selectedClaimIds: state.selectedClaimIds,
      includeClaimAudit: state.includeClaimAudit,
      includeFailureOutput: state.includeFailureOutput,
      hasMoreHistory: state.hasMoreHistory,
    });

    const controls = el("div", "ekl-export-controls");

    const info = el(
      "div",
      "ekl-selection-bar",
      `当前导出包含 ${state.selectedCommandIds.size} 条真实命令证据；若存在冲突或未实证自述将自动附带风险提醒。`,
    );
    controls.appendChild(info);

    const toggleRow = el("div", "ekl-toggle-row");

    const auditLabel = el("label", "ekl-toggle-label");
    const auditCb = el("input", "ekl-checkbox");
    auditCb.type = "checkbox";
    auditCb.checked = state.includeClaimAudit;
    auditCb.addEventListener("change", () => {
      state.includeClaimAudit = auditCb.checked;
      render();
    });
    auditLabel.appendChild(auditCb);
    auditLabel.appendChild(el("span", "", "包含自述核验与风险提醒"));
    toggleRow.appendChild(auditLabel);

    const failOutLabel = el("label", "ekl-toggle-label");
    const failOutCb = el("input", "ekl-checkbox");
    failOutCb.type = "checkbox";
    failOutCb.checked = state.includeFailureOutput;
    failOutCb.addEventListener("change", () => {
      state.includeFailureOutput = failOutCb.checked;
      render();
    });
    failOutLabel.appendChild(failOutCb);
    failOutLabel.appendChild(el("span", "", "附失败命令输出摘录"));
    toggleRow.appendChild(failOutLabel);

    controls.appendChild(toggleRow);

    const btnRow = el("div", "ekl-export-actions");

    const copyBtn = el("button", "ekl-btn ekl-btn--primary");
    copyBtn.type = "button";
    copyBtn.appendChild(createIcon("copy", 13));
    copyBtn.appendChild(el("span", "", "复制 Markdown"));
    copyBtn.addEventListener("click", async () => {
      const res = await copyTextWithFallback(markdown, ctx);
      if (res.ok) {
        showToast("已复制 Markdown 验收块到剪贴板", "success");
      } else {
        previewArea.focus();
        previewArea.select();
        showToast("沙箱剪贴板受限，已为您全选预览内容（按 Cmd/Ctrl+C 复制或点击下载 .md）", "warning");
      }
    });
    btnRow.appendChild(copyBtn);

    const dlBtn = el("button", "ekl-btn");
    dlBtn.type = "button";
    dlBtn.appendChild(createIcon("download", 13));
    dlBtn.appendChild(el("span", "", "下载 .md 文件"));
    dlBtn.addEventListener("click", async () => {
      const filename = makeExportFilename(ledger.session.title);
      const res = await downloadMarkdownFile(filename, markdown, ctx);
      if (res.ok && res.confirmedPath) {
        showToast(`已保存到：${res.confirmedPath}`, "success");
      } else if (res.ok) {
        showToast(`已请求下载「${res.filename}」，是否保存成功取决于浏览器下载设置`, "success");
      } else {
        previewArea.focus();
        previewArea.select();
        showToast(`导出不可用（${res.error}），已选中预览内容供手动复制`, "warning");
      }
    });
    btnRow.appendChild(dlBtn);

    const saveBtn = el("button", "ekl-btn");
    saveBtn.type = "button";
    saveBtn.appendChild(createIcon("save", 13));
    saveBtn.appendChild(el("span", "", "保存快照"));
    saveBtn.addEventListener("click", () => { void saveCurrentSnapshot(); });
    btnRow.appendChild(saveBtn);

    controls.appendChild(btnRow);
    frag.appendChild(controls);

    const previewArea = el("textarea", "ekl-textarea");
    previewArea.readOnly = true;
    previewArea.value = markdown;
    previewArea.setAttribute("aria-label", "Markdown 验收块实时预览");
    frag.appendChild(previewArea);

    return frag;
  }

  function renderSnapshotsTab() {
    const frag = document.createDocumentFragment();

    if (state.viewingSnapshot) {
      const snap = state.viewingSnapshot;
      const topBar = el("div", "ekl-card-head");
      const backBtn = el("button", "ekl-btn ekl-btn--xs", "← 返回快照列表");
      backBtn.type = "button";
      backBtn.addEventListener("click", () => {
        state.viewingSnapshot = null;
        render();
      });
      topBar.appendChild(backBtn);
      topBar.appendChild(el("span", "ekl-time", `保存于 ${formatFullDateTime(snap.savedAt)}`));
      frag.appendChild(topBar);

      const headerCard = el("div", "ekl-snap-item");
      headerCard.appendChild(el("div", "ekl-snap-title", snap.sessionTitle || snap.sessionId));
      if (snap.cwd) headerCard.appendChild(el("div", "ekl-time ekl-mono", snap.cwd));
      const st = snap.stats || {};
      const statsLine = el(
        "div",
        "ekl-snap-stats",
        `真实通过 ${st.passed ?? 0} · 真实失败 ${st.failed ?? 0} · 已证实自述 ${st.confirmedClaims ?? 0} · 冲突 ${st.contradictedClaims ?? 0} · 仅自述 ${st.claimOnlyClaims ?? 0}`,
      );
      headerCard.appendChild(statsLine);

      const actRow = el("div", "ekl-export-actions");
      const copyBtn = el("button", "ekl-btn ekl-btn--primary ekl-btn--xs");
      copyBtn.type = "button";
      copyBtn.appendChild(createIcon("copy", 12));
      copyBtn.appendChild(el("span", "", "复制 Markdown"));
      copyBtn.addEventListener("click", async () => {
        const res = await copyTextWithFallback(snap.markdown || "", ctx);
        showToast(res.ok ? "已复制快照 Markdown" : "请手动选中下方文本框复制", res.ok ? "success" : "warning");
      });
      actRow.appendChild(copyBtn);

      const dlBtn = el("button", "ekl-btn ekl-btn--xs");
      dlBtn.type = "button";
      dlBtn.appendChild(createIcon("download", 12));
      dlBtn.appendChild(el("span", "", "下载 .md"));
      dlBtn.addEventListener("click", async () => {
        const filename = makeExportFilename(snap.sessionTitle || "snapshot");
        const res = await downloadMarkdownFile(filename, snap.markdown || "", ctx);
        if (res.ok && res.confirmedPath) {
          showToast(`已保存到：${res.confirmedPath}`, "success");
        } else if (res.ok) {
          showToast(`已请求下载「${res.filename}」，是否保存成功取决于浏览器下载设置`, "success");
        } else {
          area.focus();
          area.select();
          showToast(`导出不可用（${res.error}），已选中预览文本供手动复制`, "warning");
        }
      });
      actRow.appendChild(dlBtn);

      headerCard.appendChild(actRow);
      frag.appendChild(headerCard);

      const area = el("textarea", "ekl-textarea");
      area.readOnly = true;
      area.value = snap.markdown || "";
      area.setAttribute("aria-label", "历史快照 Markdown 内容");
      frag.appendChild(area);
      return frag;
    }

    const headRow = el("div", "ekl-selection-bar");
    headRow.appendChild(el("span", "ekl-num", `本地快照存档（最多保留最近 ${MAX_SNAPSHOTS} 条）`));
    const saveNowBtn = el("button", "ekl-btn ekl-btn--primary ekl-btn--xs");
    saveNowBtn.type = "button";
    saveNowBtn.disabled = !state.ledger;
    saveNowBtn.appendChild(createIcon("save", 12));
    saveNowBtn.appendChild(el("span", "", "保存当前账本"));
    saveNowBtn.addEventListener("click", () => { void saveCurrentSnapshot(); });
    headRow.appendChild(saveNowBtn);
    frag.appendChild(headRow);

    if (!state.snapshotsLoaded) {
      const loading = el("div", "ekl-empty");
      loading.appendChild(el("div", "ekl-empty-title", "正在读取历史快照…"));
      frag.appendChild(loading);
      return frag;
    }

    if (state.snapshots.length === 0) {
      const empty = el("div", "ekl-empty");
      empty.appendChild(el("div", "ekl-empty-title", "暂无历史验收快照"));
      empty.appendChild(el("div", "ekl-empty-desc", "整理并勾选当前会话的真实命令后，点击「保存快照」即可在此长期留档、回看与重新导出。"));
      frag.appendChild(empty);
      return frag;
    }

    const list = el("div", "ekl-list");
    for (const snap of state.snapshots) {
      const card = el("article", "ekl-snap-item");
      const top = el("div", "ekl-card-head");
      top.appendChild(el("div", "ekl-snap-title", snap.sessionTitle || snap.sessionId));
      top.appendChild(el("span", "ekl-time", formatDateTime(snap.savedAt)));
      card.appendChild(top);

      if (snap.cwd) {
        card.appendChild(el("div", "ekl-time ekl-mono ekl-cwd", snap.cwd));
      }

      const st = snap.stats || {};
      const statsRow = el("div", "ekl-snap-stats");
      statsRow.appendChild(el("span", "ekl-badge ekl-badge--pass", `通过 ${st.passed ?? 0}`));
      if ((st.failed ?? 0) > 0) {
        statsRow.appendChild(el("span", "ekl-badge ekl-badge--fail", `失败 ${st.failed}`));
      }
      if ((st.contradictedClaims ?? 0) > 0) {
        statsRow.appendChild(el("span", "ekl-badge ekl-badge--fail", `冲突自述 ${st.contradictedClaims}`));
      }
      if ((st.claimOnlyClaims ?? 0) > 0) {
        statsRow.appendChild(el("span", "ekl-badge ekl-badge--warn", `仅自述 ${st.claimOnlyClaims}`));
      }
      statsRow.appendChild(el("span", "ekl-time", `已选 ${snap.selectedCount ?? 0} 条命令`));
      card.appendChild(statsRow);

      const actRow = el("div", "ekl-snap-actions");
      const viewBtn = el("button", "ekl-btn ekl-btn--xs", "回看 / 导出");
      viewBtn.type = "button";
      viewBtn.addEventListener("click", () => { void openSnapshotDetail(snap.id); });
      actRow.appendChild(viewBtn);

      if (state.pendingDeleteSnapshotId === snap.id) {
        const confirmBtn = el("button", "ekl-btn ekl-btn--danger ekl-btn--xs", "确认删除");
        confirmBtn.type = "button";
        confirmBtn.addEventListener("click", () => { void deleteSnapshot(snap.id); });
        actRow.appendChild(confirmBtn);

        const cancelBtn = el("button", "ekl-btn ekl-btn--ghost ekl-btn--xs", "取消");
        cancelBtn.type = "button";
        cancelBtn.addEventListener("click", () => {
          state.pendingDeleteSnapshotId = "";
          render();
        });
        actRow.appendChild(cancelBtn);
      } else {
        const delBtn = el("button", "ekl-btn ekl-btn--ghost ekl-btn--xs");
        delBtn.type = "button";
        delBtn.appendChild(createIcon("trash", 12));
        delBtn.appendChild(el("span", "", "删除"));
        delBtn.addEventListener("click", () => {
          state.pendingDeleteSnapshotId = snap.id;
          render();
        });
        actRow.appendChild(delBtn);
      }

      card.appendChild(actRow);
      list.appendChild(card);
    }

    frag.appendChild(list);
    return frag;
  }

  function render() {
    if (disposed) return;
    const prevScrollEl = container.querySelector(".ekl-scroll");
    const prevScrollTop = prevScrollEl ? prevScrollEl.scrollTop : 0;

    container.textContent = "";
    container.appendChild(renderHeader());

    const scroll = el("main", "ekl-scroll");

    if (state.toast) {
      const toneClass =
        state.toast.tone === "success"
          ? " ekl-toast--success"
          : (state.toast.tone === "danger"
            ? " ekl-toast--danger"
            : (state.toast.tone === "warning" ? " ekl-toast--warning" : ""));
      scroll.appendChild(el("div", `ekl-toast${toneClass}`, state.toast.text));
    }

    if (state.error) {
      const errBox = el("div", "ekl-toast ekl-toast--danger");
      errBox.appendChild(el("span", "", state.error));
      const retryBtn = el("button", "ekl-btn ekl-btn--xs", "重试");
      retryBtn.type = "button";
      retryBtn.addEventListener("click", () => {
        void fetchSessionList().then(() => refreshCurrentSession({ preserveHistory: false }));
      });
      errBox.appendChild(retryBtn);
      scroll.appendChild(errBox);
    }

    if (state.historyWarning) {
      scroll.appendChild(el("div", "ekl-toast ekl-toast--warning", state.historyWarning));
    }

    if (state.ledger) {
      scroll.appendChild(renderSummaryCards(state.ledger.stats));
    }

    scroll.appendChild(renderTabs(state.ledger ? state.ledger.stats : null));

    if (state.activeTab === "snapshots") {
      scroll.appendChild(renderSnapshotsTab());
    } else if (state.loadingSessionData && !state.ledger) {
      const loading = el("div", "ekl-empty");
      loading.appendChild(el("div", "ekl-empty-title", "正在聚合会话命令与自述证据…"));
      loading.appendChild(el("div", "ekl-empty-desc", "正在从核心只读通道拉取会话视图与历史轮次。"));
      scroll.appendChild(loading);
    } else if (!state.ledger) {
      const empty = el("div", "ekl-empty");
      empty.appendChild(el("div", "ekl-empty-title", "请选择一个会话开始验收"));
      empty.appendChild(el("div", "ekl-empty-desc", "验收账本会自动提取会话中真实执行的构建、测试、检查命令及退出码，并与模型自述交叉核对。"));
      scroll.appendChild(empty);
    } else if (state.activeTab === "commands") {
      scroll.appendChild(renderCommandsTab(state.ledger));
    } else if (state.activeTab === "claims") {
      scroll.appendChild(renderClaimsTab(state.ledger));
    } else if (state.activeTab === "export") {
      scroll.appendChild(renderExportTab(state.ledger));
    }

    container.appendChild(scroll);
    scroll.scrollTop = prevScrollTop;
  }

  function cleanup() {
    if (disposed) return;
    disposed = true;
    clearSessionSubscription();
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    if (themeSub && typeof themeSub.dispose === "function") {
      try { themeSub.dispose(); } catch {}
    }
    try { styleEl.remove(); } catch {}
    try { root.textContent = ""; } catch {}
  }

  ctx.onDispose(cleanup);

  render();
  void loadSnapshots();
  void fetchSessionList().then(() => {
    if (!disposed && state.selectedSessionId) {
      return refreshCurrentSession({ preserveHistory: false });
    }
  });

  return cleanup;
}

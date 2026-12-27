/* 由 plugins/pass-src/build/bundle.mjs 生成 */

// plugins/pass-src/src/model/shell-lexer.js
var MAX_COMMAND_LENGTH = 4096;
var UNSAFE_UNQUOTED = new Set(";|<>&()`$*?[]{}~!#%^");
var WINDOWS_UNSAFE_CHAR = /["'`%$^!&|<>;()*?[\]{}~\n\r]/;
var CONTROL_CHARACTER = /[\x00-\x08\x0a-\x1f\x7f]/;
function tokenizeCommand(command, { windows = false } = {}) {
  const reject = (error, code = "PARSE_ERROR") => ({ ok: false, tokens: [], error, code });
  if (typeof command !== "string") return reject("命令内容不是字符串");
  if (command.length > MAX_COMMAND_LENGTH) return reject(`命令长度超过 ${MAX_COMMAND_LENGTH} 字符安全上限`, "COMMAND_TOO_LONG");
  if (CONTROL_CHARACTER.test(command)) return reject("命令包含换行或控制字符", "SHELL_METACHAR_BLOCKED");
  if (windows) {
    if (WINDOWS_UNSAFE_CHAR.test(command)) {
      return reject("无法确认这条命令在 Windows Shell 中的字面参数语义，需手动确认", "SHELL_METACHAR_BLOCKED");
    }
    const tokens2 = [];
    let value2 = "";
    let inToken2 = false;
    const push2 = () => {
      if (inToken2) tokens2.push({ value: value2, quoted: false });
      value2 = "";
      inToken2 = false;
    };
    for (let i = 0; i < command.length; i += 1) {
      const ch = command[i];
      if (ch === " " || ch === "	") {
        push2();
      } else if (UNSAFE_UNQUOTED.has(ch)) {
        return reject(`存在 Shell 展开、运算符或歧义（${ch}）`, "SHELL_METACHAR_BLOCKED");
      } else {
        value2 += ch;
        inToken2 = true;
      }
    }
    push2();
    return { ok: true, tokens: tokens2 };
  }
  const tokens = [];
  let value = "";
  let inToken = false;
  let quoted = false;
  let quote = "";
  const push = () => {
    if (inToken) tokens.push({ value, quoted });
    value = "";
    inToken = false;
    quoted = false;
  };
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i];
    if (quote === "'") {
      if (ch === quote) quote = "";
      else value += ch;
      continue;
    }
    if (ch === "\\") {
      const following = command[i + 1];
      if (following === void 0) return reject("命令存在未闭合转义字符");
      if (quote && !'\\"$`'.includes(following)) value += ch;
      else {
        value += following;
        i += 1;
      }
      inToken = true;
      continue;
    }
    if (quote === '"') {
      if (ch === quote) quote = "";
      else if (ch === "$" || ch === "`" || ch === "!" || ch === "%") {
        return reject(`双引号内存在 Shell 展开或歧义（${ch}）`, "SHELL_METACHAR_BLOCKED");
      } else value += ch;
      continue;
    }
    if (ch === " " || ch === "	") push();
    else if (ch === "'" || ch === '"') {
      quote = ch;
      quoted = true;
      inToken = true;
    } else if (UNSAFE_UNQUOTED.has(ch)) {
      return reject(`存在 Shell 展开、运算符或歧义（${ch}）`, "SHELL_METACHAR_BLOCKED");
    } else {
      value += ch;
      inToken = true;
    }
  }
  if (quote) return reject("命令存在未闭合引号");
  push();
  return { ok: true, tokens };
}

// plugins/pass-src/src/model/path.js
var WINDOWS_ABS_RE = /^[A-Za-z]:[\\/]/;
var WINDOWS_DRIVE_REL_RE = /^[A-Za-z]:(?![\\/])/;
function isWindowsPath(raw) {
  return typeof raw === "string" && (WINDOWS_ABS_RE.test(raw) || raw.startsWith("\\\\"));
}
function hasWindowsPathSyntax(command) {
  return typeof command === "string" && /(?:^|[\s=])(?:[A-Za-z]:\\|\\\\)/.test(command);
}
function normalizePath(rawPath) {
  if (typeof rawPath !== "string" || !rawPath.trim()) return "";
  const isWinAbs = WINDOWS_ABS_RE.test(rawPath);
  const isUnc = rawPath.startsWith("\\\\");
  if (isUnc) return "";
  const unified = isWinAbs ? rawPath.replace(/\\/g, "/") : rawPath;
  let prefix = "";
  let rest = unified;
  if (isWinAbs) {
    prefix = `${unified[0].toLowerCase()}:/`;
    rest = unified.slice(3);
  } else if (unified.startsWith("/")) {
    prefix = "/";
    rest = unified.slice(1);
  }
  const segments = rest.split("/");
  const stack = [];
  for (const seg of segments) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (stack.length > 0 && stack[stack.length - 1] !== "..") {
        stack.pop();
      } else if (!prefix) {
        stack.push("..");
      }
      continue;
    }
    stack.push(seg);
  }
  if (prefix) {
    return stack.length > 0 ? `${prefix}${stack.join("/")}` : prefix;
  }
  return stack.length > 0 ? stack.join("/") : ".";
}
function isAbsolutePath(rawPath) {
  if (typeof rawPath !== "string" || !rawPath.trim()) return false;
  return rawPath.startsWith("/") || WINDOWS_ABS_RE.test(rawPath);
}
function isRootPath(normalized) {
  return normalized === "/" || /^[a-z]:\/$/.test(normalized);
}
function hasDotDotSegment(rawPath, { windows = false } = {}) {
  if (typeof rawPath !== "string" || !rawPath.trim()) return false;
  const unified = windows || isWindowsPath(rawPath) ? rawPath.replace(/\\/g, "/") : rawPath;
  return unified.split("/").some((seg) => seg === "..");
}
function isHomeReference(rawPath) {
  if (typeof rawPath !== "string") return false;
  const trimmed = rawPath.trim();
  return trimmed === "~" || trimmed.startsWith("~/") || trimmed.startsWith("~\\") || /^~[A-Za-z0-9._-]+(?:[\\/]|$)/.test(trimmed);
}
function isPathWithinCwd(targetPath, sessionCwd) {
  if (typeof targetPath !== "string" || typeof sessionCwd !== "string") return false;
  if (!targetPath.trim() || !sessionCwd.trim()) return false;
  const targetRaw = targetPath;
  const baseRaw = sessionCwd;
  if (isHomeReference(targetRaw) || targetRaw.startsWith("\\\\")) return false;
  if (!isAbsolutePath(baseRaw)) return false;
  const baseNorm = normalizePath(baseRaw);
  if (!baseNorm || isRootPath(baseNorm)) return false;
  if (hasDotDotSegment(targetRaw, { windows: isWindowsPath(baseRaw) || isWindowsPath(targetRaw) })) return false;
  if (isWindowsPath(baseRaw) && (targetRaw.startsWith("\\") || WINDOWS_DRIVE_REL_RE.test(targetRaw))) return false;
  if (isWindowsPath(baseRaw) !== isWindowsPath(targetRaw) && isAbsolutePath(targetRaw)) return false;
  let resolved;
  const isWinBase = /^[a-z]:\//.test(baseNorm);
  if (isAbsolutePath(targetRaw)) {
    resolved = normalizePath(targetRaw);
  } else {
    const relPart = isWinBase ? targetRaw.replace(/\\/g, "/") : targetRaw;
    const joined = `${baseNorm.replace(/\/+$/, "")}/${relPart}`;
    resolved = normalizePath(joined);
  }
  if (!resolved) return false;
  const cmpBase = isWinBase ? baseNorm.toLowerCase() : baseNorm;
  const cmpResolved = isWinBase ? resolved.toLowerCase() : resolved;
  return cmpResolved === cmpBase || cmpResolved.startsWith(`${cmpBase}/`);
}
function checkCommandPaths(tokens, sessionCwd, effectiveCwd) {
  const baseCwd = effectiveCwd || sessionCwd;
  const isWinSession = isWindowsPath(sessionCwd) || isWindowsPath(baseCwd);
  const values = tokens.map((t) => t.value);
  const pathAcceptingFlags = /* @__PURE__ */ new Set([
    "-C",
    "--prefix",
    "--cwd",
    "--dir",
    "--directory",
    "-f",
    "--file",
    "--ignore-file",
    "--ignore-file-case-insensitive",
    "-files0-from",
    "--files0-from",
    "--exclude-from",
    "--include-from",
    "-o",
    "--output"
  ]);
  const validateCandidate = (rawVal, requireInside = false) => {
    if (!rawVal) return "";
    if (rawVal.startsWith("\\\\")) {
      return `路径包含网络共享路径（${rawVal}），拒绝越界访问`;
    }
    if (isWinSession && (rawVal.startsWith("\\") || WINDOWS_DRIVE_REL_RE.test(rawVal))) {
      return `检测到 Windows 跨盘符或盘根路径（${rawVal}），拒绝越界访问`;
    }
    if (isHomeReference(rawVal)) {
      return `路径包含家目录引用（${rawVal}），无法确认位于绑定目录内`;
    }
    if (hasDotDotSegment(rawVal, { windows: isWinSession })) {
      return `检测到上级目录逃逸路径（${rawVal}），已拦截`;
    }
    if (!WINDOWS_ABS_RE.test(rawVal) && rawVal.includes(":") && !rawVal.includes("://")) {
      const afterColon = rawVal.slice(rawVal.indexOf(":") + 1);
      if (afterColon && (hasDotDotSegment(afterColon, { windows: isWinSession }) || isHomeReference(afterColon))) {
        return `检测到越界路径引用（${rawVal}），已拦截`;
      }
    }
    if (isAbsolutePath(rawVal)) {
      if (!isPathWithinCwd(rawVal, sessionCwd)) {
        return `绝对路径越界（${rawVal} 不在绑定目录 ${sessionCwd} 内）`;
      }
      return "";
    }
    if (requireInside) {
      const relPart = isWinSession ? rawVal.replace(/\\/g, "/") : rawVal;
      const joined = `${normalizePath(baseCwd).replace(/\/+$/, "")}/${relPart}`;
      if (!isPathWithinCwd(joined, sessionCwd)) {
        return `参数目录越界（${rawVal} 不在绑定目录 ${sessionCwd} 内）`;
      }
    }
    return "";
  };
  const normBase = normalizePath(baseCwd || sessionCwd);
  if (!normBase || !isAbsolutePath(baseCwd || sessionCwd) || isRootPath(normBase)) {
    return "绑定工作目录无效，拒绝放行命令";
  }
  for (let i = 1; i < values.length; i += 1) {
    const arg = values[i];
    if (!arg) continue;
    if (arg === "--") continue;
    if (arg.startsWith("-") && arg.includes("=")) {
      const eqIdx = arg.indexOf("=");
      const val = arg.slice(eqIdx + 1);
      const err2 = validateCandidate(val, true);
      if (err2) return err2;
    }
    const gluedShortMatch = /^-[A-Za-z]+(\/.*|[A-Za-z]:[\\/].*|\\\\.*|\\.*|\.\.(?:[\\/].*)?|~.*)$/.exec(arg);
    if (gluedShortMatch) {
      const err2 = validateCandidate(gluedShortMatch[1], true);
      if (err2) return err2;
    }
    const gluedFlagPathMatch = /^-[A-Za-z]*?[fCo](.+)$/.exec(arg);
    if (gluedFlagPathMatch) {
      const err2 = validateCandidate(gluedFlagPathMatch[1], true);
      if (err2) return err2;
    }
    if (pathAcceptingFlags.has(arg) && i + 1 < values.length) {
      const nextVal = values[i + 1];
      const err2 = validateCandidate(nextVal, true);
      if (err2) return err2;
    }
    const err = validateCandidate(arg, false);
    if (err) return err;
  }
  return "";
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

// plugins/pass-src/src/model/text.js
function firstNonEmptyString(...values) {
  for (const val of values) {
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return "";
}
function firstNonEmptyRawString(...values) {
  for (const val of values) {
    if (typeof val === "string" && val.trim().length > 0) return val;
  }
  return "";
}
var sharedTextEncoder = typeof TextEncoder === "function" ? new TextEncoder() : null;
function utf8ByteLength(str) {
  const text = String(str ?? "");
  if (sharedTextEncoder) return sharedTextEncoder.encode(text).length;
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 128) bytes += 1;
    else if (code < 2048) bytes += 2;
    else if (code >= 55296 && code <= 56319 && i + 1 < text.length && text.charCodeAt(i + 1) >= 56320 && text.charCodeAt(i + 1) <= 57343) {
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

// plugins/pass-src/src/model/policy.js
var DURATION_OPTIONS = Object.freeze([10, 15, 30, 60]);
var DEFAULT_DURATION_MINUTES = 30;
var MAX_CUSTOM_RULES = 24;
var MAX_CUSTOM_RULE_BYTES = 256;
var MAX_CUSTOM_INPUT_BYTES = 8192;
var GIT_METADATA = [
  "git --version",
  "git --no-pager branch --list",
  "git --no-pager rev-parse",
  "git --no-pager remote",
  "git --no-pager log",
  "git --no-pager show",
  "git --no-pager diff"
];
var READONLY = /* @__PURE__ */ new Set(["ls", "pwd", "cat", "head", "tail", "wc", "rg", "grep", "find", "which"]);
var PROJECT_TOOLS = /* @__PURE__ */ new Set([
  "npm",
  "pnpm",
  "yarn",
  "bun",
  "npx",
  "make",
  "pytest",
  "vitest",
  "jest",
  "go",
  "cargo",
  "mvn",
  "gradle",
  "gradlew",
  "tsc",
  "eslint",
  "ruff",
  "python",
  "python3",
  "node",
  "deno",
  "uv"
]);
var PRESETS = Object.freeze({
  tests: Object.freeze({
    id: "tests",
    label: "测试命令 · 逐次确认",
    requiresConfirmation: true,
    summary: "Go、npm、pytest、Cargo 等测试会运行目录内的项目代码或脚本，执行前需在聊天中确认。",
    prefixes: Object.freeze([
      "go test",
      "npm test",
      "npm run test",
      "pnpm test",
      "yarn test",
      "vitest",
      "jest",
      "pytest",
      "python -m pytest",
      "python3 -m pytest",
      "cargo test",
      "mvn test",
      "gradle test"
    ])
  }),
  readonly: Object.freeze({
    id: "readonly",
    label: "只读检查",
    summary: "查看文件、搜索目录或读取 Git 元数据。目录外的路径和外部程序调用仍需确认。",
    prefixes: Object.freeze([...GIT_METADATA, ...READONLY])
  }),
  build_lint: Object.freeze({
    id: "build_lint",
    label: "构建与检查 · 逐次确认",
    requiresConfirmation: true,
    summary: "构建和代码检查可能读取项目配置并执行脚本，执行前需在聊天中确认。",
    prefixes: Object.freeze([
      "go vet",
      "go build",
      "tsc",
      "npm run typecheck",
      "npm run build",
      "npm run lint",
      "eslint",
      "cargo check",
      "cargo clippy",
      "make"
    ])
  })
});
var PRESET_ORDER = Object.freeze(Object.keys(PRESETS));
var REF = /^(?:HEAD|[A-Za-z0-9][A-Za-z0-9._/-]*)(?:[~^][0-9]*)?$/;
var REMOTE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
var LOG_COUNT = /^(?:-[1-9]\d{0,2}|--max-count=[1-9]\d{0,2})$/;
function isReadonlyGit(args) {
  if (args.length === 1 && args[0] === "--version") return true;
  if (args[0] !== "--no-pager") return false;
  const [, subcommand, ...flags] = args;
  switch (subcommand) {
    case "rev-parse":
      return flags.length === 1 && ["--show-toplevel", "--show-prefix", "--git-dir", "--is-inside-work-tree", "HEAD"].includes(flags[0]) || flags.length === 2 && flags[0] === "--verify" && REF.test(flags[1]);
    case "remote":
      return flags.length === 0 || flags.length === 1 && ["-v", "--verbose"].includes(flags[0]) || flags.length === 2 && flags[0] === "get-url" && REMOTE.test(flags[1]);
    case "branch":
      return flags[0] === "--list" && flags.slice(1).every((flag) => ["--all", "--remotes", "--no-color"].includes(flag));
    case "log":
      return flags.includes("--no-show-signature") && flags.every((flag) => ["--no-show-signature", "--oneline", "--no-color", "--no-decorate"].includes(flag) || LOG_COUNT.test(flag));
    case "show":
      return flags[0] === "--no-patch" && flags.includes("--no-show-signature") && flags.slice(1).every((flag) => ["--no-show-signature", "--oneline", "--no-color"].includes(flag) || REF.test(flag));
    case "diff":
      return ["--cached", "--no-ext-diff", "--no-textconv", "--ignore-submodules=all"].every((flag) => flags.includes(flag)) && flags.every((flag) => ["--cached", "--no-ext-diff", "--no-textconv", "--ignore-submodules=all", "--stat", "--name-only", "--no-color"].includes(flag));
    default:
      return false;
  }
}
var FIND_DANGER_FLAGS = /* @__PURE__ */ new Set([
  "-exec",
  "-execdir",
  "-ok",
  "-okdir",
  "-delete",
  "-fprint",
  "-fprint0",
  "-fprintf",
  "-fls",
  "-L",
  "-H",
  "-f",
  "-follow",
  "-files0-from",
  "--files0-from"
]);
var RG_DANGER_FLAGS = /* @__PURE__ */ new Set([
  "--pre",
  "--pre-glob",
  "--hostname-bin",
  "--hyperlink-format",
  "--follow",
  "-L",
  "--file",
  "-f",
  "--ignore-file",
  "--ignore-file-case-insensitive"
]);
var GREP_DANGER_FLAGS = /* @__PURE__ */ new Set([
  "--dereference-recursive",
  "--file",
  "-f",
  "--exclude-from",
  "--include-from"
]);
var SHARED_FILE_LIST_FLAGS = /* @__PURE__ */ new Set([
  "--files0-from",
  "-files0-from",
  "--exclude-from",
  "--include-from"
]);
function flagNameOf(arg) {
  const eq = arg.indexOf("=");
  return eq === -1 ? arg : arg.slice(0, eq);
}
function isSharedFileListFlag(arg) {
  const name = flagNameOf(arg);
  return SHARED_FILE_LIST_FLAGS.has(name) || name.startsWith("--files0") || name.startsWith("-files0") || name.startsWith("--exclude-f") || name.startsWith("--include-f");
}
function isGrepDangerFlag(arg) {
  const name = flagNameOf(arg);
  return GREP_DANGER_FLAGS.has(name) || /^-[^-]*[RSf]/.test(arg) || name.startsWith("--de") || name.startsWith("--exclude-f") || name.startsWith("--include-f");
}
function isLsDangerFlag(arg) {
  const name = flagNameOf(arg);
  return /^-[^-]*[LH]/.test(arg) || name.startsWith("--de");
}
function isWcDangerFlag(arg) {
  const name = flagNameOf(arg);
  return name.startsWith("--f");
}
function commandPolicy(tokens) {
  const [tool, ...args] = tokens.map((token) => token.value);
  if (PROJECT_TOOLS.has(tool)) return { code: "PROJECT_EXECUTION_REQUIRES_CONFIRMATION", reason: "这条命令会读取项目配置或运行项目代码、脚本，需在当前会话逐次确认。" };
  if (tool === "git") return isReadonlyGit(args) ? null : { code: "GIT_REQUIRES_CONFIRMATION", reason: "此 Git 形式不在只读参数表内，可能执行外部程序或变更仓库，需手动确认。" };
  if (!READONLY.has(tool)) return { code: "RULE_NOT_MATCHED", reason: "无法证明这个可执行程序只读，需手动确认。" };
  if (tool === "find" && args.some((arg) => {
    const name = flagNameOf(arg);
    return FIND_DANGER_FLAGS.has(name) || /^-[A-Za-z]*[LH]/.test(arg) || name.startsWith("-files0") || name.startsWith("--files0");
  }) || tool === "rg" && args.some((arg) => RG_DANGER_FLAGS.has(flagNameOf(arg)) || /^-[^-]*[Lf]/.test(arg)) || tool === "grep" && args.some(isGrepDangerFlag) || tool === "ls" && args.some(isLsDangerFlag) || tool === "wc" && args.some(isWcDangerFlag) || args.some(isSharedFileListFlag)) {
    return { code: "DANGEROUS_COMMAND_BLOCKED", reason: "选项可能调用外部程序、写入文件、跟随软链或读取外部路径，需手动确认。" };
  }
  return null;
}
function serializeToken(value, { windows = false } = {}) {
  if (windows) return value;
  return /^[A-Za-z0-9_:.,=@/+\-]+$/.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`;
}
function sanitizeCustomPrefixes(rawInput, options = {}) {
  const lines = Array.isArray(rawInput) ? rawInput : String(rawInput ?? "").split(/\r?\n/);
  const windows = typeof options?.windows === "boolean" ? options.windows : lines.some((rawLine) => {
    const line = String(rawLine ?? "");
    return line.includes("\\") || /(?:^|[\s=])[A-Za-z]:[\\/]/.test(line);
  });
  const valid = [];
  const rejected = [];
  const seen = /* @__PURE__ */ new Set();
  let count = 0;
  let bytes = 0;
  for (const rawLine of lines) {
    const line = String(rawLine ?? "");
    bytes += utf8ByteLength(line) + 1;
    if (bytes > MAX_CUSTOM_INPUT_BYTES) {
      rejected.push({ line: "其余规则", reason: `自定义规则合计最多 ${MAX_CUSTOM_INPUT_BYTES} 个 UTF-8 字节` });
      break;
    }
    if (!line.trim()) continue;
    if (++count > MAX_CUSTOM_RULES) {
      rejected.push({ line: "其余规则", reason: `最多填写 ${MAX_CUSTOM_RULES} 条自定义规则` });
      break;
    }
    const reject = (reason) => rejected.push({ line: line.trim().slice(0, 80), reason });
    const parsed = tokenizeCommand(line, { windows });
    if (!parsed.ok) {
      reject(parsed.error);
      continue;
    }
    if (!parsed.tokens.length) continue;
    const normalized = parsed.tokens.map((token) => serializeToken(token.value, { windows })).join(" ");
    if (utf8ByteLength(line) > MAX_CUSTOM_RULE_BYTES || utf8ByteLength(normalized) > MAX_CUSTOM_RULE_BYTES) {
      reject(`每条规则最多 ${MAX_CUSTOM_RULE_BYTES} 个 UTF-8 字节`);
      continue;
    }
    const roundTrip = tokenizeCommand(normalized, { windows });
    if (!roundTrip.ok || roundTrip.tokens.length !== parsed.tokens.length || roundTrip.tokens.some((token, index) => token.value !== parsed.tokens[index].value)) {
      reject(windows ? "该规则包含无法在 Windows 下精确保留的字符或转义，请删除引号、反斜杠转义或复合写法后重试" : "该规则包含无法精确保留的引用或转义写法，请改写为简单前缀后重试");
      continue;
    }
    const denial = commandPolicy(parsed.tokens);
    if (denial) reject(denial.reason);
    else if (!seen.has(normalized)) {
      seen.add(normalized);
      valid.push(normalized);
    }
  }
  return { valid, rejected };
}
function makeRules(prefixes, source, sourceLabel, { windows = false } = {}) {
  const rules = [];
  for (const prefix of prefixes) {
    const parsed = tokenizeCommand(prefix, { windows });
    if (!parsed.ok || parsed.tokens.length === 0) continue;
    rules.push({ source, sourceLabel, prefix, values: parsed.tokens.map((token) => token.value) });
  }
  return rules;
}
var readonlyRules = makeRules(PRESETS.readonly.prefixes, "readonly", PRESETS.readonly.label);
var compiled = /* @__PURE__ */ new WeakMap();
function compilePassRules(pass) {
  if (!pass || typeof pass !== "object") return [];
  if (!compiled.has(pass)) {
    const windows = isWindowsPath(pass.cwd);
    const rules = Array.isArray(pass.presets) && pass.presets.includes("readonly") ? [...readonlyRules] : [];
    rules.push(...makeRules(sanitizeCustomPrefixes(pass.customPrefixes, { windows }).valid, "custom", "自定义前缀", { windows }));
    compiled.set(pass, rules.sort((a, b) => b.values.length - a.values.length));
  }
  return compiled.get(pass);
}
function evaluateCommand(command, { pass, targetCwd = "" } = {}) {
  const raw = typeof command === "string" ? command : "";
  const base = { allowed: false, matchedRule: "", command: raw.slice(0, 4096).trim(), targetCwd };
  const reject = (code, reason) => ({ ...base, code, reason });
  const sessionCwd = pass?.cwd;
  if (!isAbsolutePath(sessionCwd) || isRootPath(normalizePath(sessionCwd))) {
    return reject("MISSING_CWD", "通行证缺少有效的绑定工作目录，已拒绝自动放行");
  }
  if (targetCwd && !isPathWithinCwd(targetCwd, sessionCwd)) {
    return reject("CWD_OUT_OF_BOUNDS", `工作目录越界（${targetCwd} 不在绑定目录 ${sessionCwd} 内）`);
  }
  const windows = isWindowsPath(sessionCwd) || isWindowsPath(targetCwd) || !sessionCwd.startsWith("/") && !String(targetCwd || "").startsWith("/") && hasWindowsPathSyntax(raw);
  const parsed = tokenizeCommand(raw, { windows });
  if (!parsed.ok) return reject(parsed.code, parsed.error);
  if (!parsed.tokens.length) return reject("EMPTY_COMMAND", "未解析到具体命令文本，交回人工审批");
  const pathError = checkCommandPaths(parsed.tokens, sessionCwd, targetCwd || sessionCwd);
  if (pathError) return reject("PATH_ESCAPE_BLOCKED", pathError);
  const denial = commandPolicy(parsed.tokens);
  if (denial) return reject(denial.code, denial.reason);
  const matched = compilePassRules(pass).find((rule) => rule.values.every((value, index) => value === parsed.tokens[index]?.value));
  if (!matched) return reject("RULE_NOT_MATCHED", "命令未命中通行证已授权的白名单前缀，交回人工审批");
  return {
    ...base,
    allowed: true,
    code: "APPROVED",
    reason: `命中白名单「${matched.sourceLabel}：${matched.prefix}」`,
    matchedRule: `${matched.source}:${matched.prefix}`,
    targetCwd: targetCwd || sessionCwd
  };
}

// plugins/pass-src/src/services/guard-store.js
var PASS_STORAGE_PREFIX = "pass.guardState:";
function passGuardStorageKey(sessionId) {
  return `${PASS_STORAGE_PREFIX}${encodeURIComponent(String(sessionId || "").trim())}`;
}
var STORAGE_AUDIT_LOG = "pass.auditLog";
var STORAGE_FORM_PREFS = "pass.formPrefs";
var MAX_AUDIT_ENTRIES = 50;
function isActiveGuard(record, nowMs = Date.now()) {
  return record?.status === "active" && record.revoked === false && Date.parse(record.expiresAt) > nowMs;
}
function normalizeStoredPass(raw, key) {
  if (!isActiveGuard(raw)) return null;
  const sessionId = firstNonEmptyString(raw.sessionId);
  const passId = firstNonEmptyString(raw.passId);
  const cwd = firstNonEmptyRawString(raw.allowedRoot);
  const issuedAt = Number(raw.issuedAt);
  if (!sessionId || !passId || passGuardStorageKey(sessionId) !== key || !Number.isFinite(issuedAt) || !isAbsolutePath(cwd) || isRootPath(normalizePath(cwd))) return null;
  const presets = Array.isArray(raw.presets) ? raw.presets.filter((id) => Boolean(PRESETS[id])) : [];
  const customPrefixes = sanitizeCustomPrefixes(raw.customPatterns || [], { windows: isWindowsPath(cwd) }).valid;
  if (!presets.length && !customPrefixes.length) return null;
  return {
    passId,
    sessionId,
    cwd,
    issuedAt,
    presets,
    customPrefixes,
    expiresAt: Date.parse(raw.expiresAt),
    sessionTitle: firstNonEmptyString(raw.sessionTitle) || `会话 ${sessionId.slice(0, 8)}`,
    durationMinutes: Number(raw.durationMinutes) || DEFAULT_DURATION_MINUTES,
    approvedCount: Math.max(0, Number(raw.approvedCount) || 0),
    blockedCount: Math.max(0, Number(raw.blockedCount) || 0)
  };
}
function serializePass(pass) {
  const { cwd, expiresAt, customPrefixes, ...details } = pass;
  return {
    ...details,
    status: "active",
    revoked: false,
    allowedRoot: cwd,
    expiresAt: new Date(expiresAt).toISOString(),
    customPatterns: customPrefixes
  };
}
function normalizeAuditList(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item) => item && typeof item === "object").slice(0, MAX_AUDIT_ENTRIES).map((item) => ({
    id: firstNonEmptyString(item.id) || `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    at: Number.isFinite(Number(item.at)) ? Number(item.at) : Date.now(),
    sessionId: firstNonEmptyString(item.sessionId),
    sessionTitle: firstNonEmptyString(item.sessionTitle),
    interactionId: firstNonEmptyString(item.interactionId),
    outcome: firstNonEmptyString(item.outcome) || "blocked",
    toolName: firstNonEmptyString(item.toolName),
    command: typeof item.command === "string" ? item.command : "",
    targetCwd: firstNonEmptyString(item.targetCwd),
    rule: firstNonEmptyString(item.rule),
    code: firstNonEmptyString(item.code),
    reason: firstNonEmptyString(item.reason)
  }));
}
async function updateGuard(storage, pass, update, { revoke = false } = {}) {
  const key = passGuardStorageKey(pass.sessionId);
  const canUpdate = (record) => record?.passId === pass.passId && !record.revoked && record.status === "active";
  let current = await storage.get(key);
  for (let attempt = 0; attempt < 6; attempt += 1) {
    if (!canUpdate(current)) return;
    const next = update(current);
    if (!next) return;
    const result = await storage.compareAndSet(key, current, next);
    if (result.swapped) return;
    current = result.current;
  }
  if (revoke && !canUpdate(await storage.get(key))) return;
  throw new Error("共享守卫原子写入冲突，请稍后重试");
}
function revokeGuard(storage, pass) {
  const revokedAt = pass.revokedAt || (/* @__PURE__ */ new Date()).toISOString();
  return updateGuard(storage, pass, (current) => ({
    ...current,
    status: "revoked",
    revoked: true,
    revokedAt
  }), { revoke: true });
}

// plugins/pass-src/src/services/approvals.js
async function requestApprove(ctx, sessionId, interactionId, pass = null, extractedInfo = null) {
  const payload = {
    id: sessionId,
    interactionId,
    value: { decision: "approved" }
  };
  const passExpiresAt = Number(pass?.expiresAt);
  if (Number.isFinite(passExpiresAt) && passExpiresAt > 0) {
    payload.expiresAt = passExpiresAt;
  }
  if (pass) {
    const info = Array.isArray(extractedInfo) ? { paths: extractedInfo, workingDir: "", truncated: false } : extractedInfo && typeof extractedInfo === "object" ? extractedInfo : { paths: [], workingDir: "", truncated: false };
    payload.passGuard = {
      passId: pass.passId || "",
      storageKey: passGuardStorageKey(sessionId),
      allowedRoot: pass.cwd || "",
      workingDir: typeof info.workingDir === "string" && info.workingDir.trim() ? info.workingDir : "",
      truncated: Boolean(info.truncated),
      paths: (Array.isArray(info.paths) ? info.paths : []).filter((p) => typeof p === "string" && p.length > 0)
    };
  }
  if (typeof ctx?.core?.request === "function") {
    return ctx.core.request("sessions.approve", payload);
  }
  if (typeof ctx?.sessions?.approve === "function") {
    return ctx.sessions.approve(payload);
  }
  throw new Error("当前宿主未提供 sessions.approve 能力");
}

// plugins/pass-src/src/services/revocations.js
async function revocationKey(passId) {
  const key = `pass.revoked:${encodeURIComponent(passId)}`;
  if (utf8ByteLength(key) <= 200) return key;
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(passId));
  return `pass.revoked:sha256:${Array.from(new Uint8Array(bytes), (value) => value.toString(16).padStart(2, "0")).join("")}`;
}
async function readSharedRevocation(storage, pass) {
  const raw = await storage.get(await revocationKey(pass.passId));
  if (raw === void 0) return null;
  if (raw?.passId !== pass.passId || raw?.sessionId !== pass.sessionId || !Number.isFinite(Date.parse(raw.revokedAt))) {
    throw new Error("共享撤销记录无法识别");
  }
  return raw;
}
async function persistSharedRevocation(storage, tombstone) {
  await storage.set(await revocationKey(tombstone.passId), { ...tombstone, status: "revoked", revoked: true });
}
async function removeSharedRevocation(storage, pass) {
  if (typeof storage.delete === "function") await storage.delete(await revocationKey(pass.passId));
}
async function probeGuardCAS(storage) {
  if (typeof storage?.compareAndSet !== "function" || typeof storage.get !== "function") return "unsupported";
  try {
    const result = await storage.compareAndSet("pass.casProbe", { probe: "never stored" }, null);
    return result?.swapped === false && typeof result.found === "boolean" ? "ready" : "unknown";
  } catch (error) {
    const code = error?.code || error?.data?.code;
    return code === "PLUGIN_ACTION_UNKNOWN" || Number(error?.status) === 404 ? "unsupported" : "unknown";
  }
}

// plugins/pass-src/src/model/approval.js
var ENDED_INTERACTION_STATUSES = /* @__PURE__ */ new Set([
  "ended",
  "completed",
  "resolved",
  "approved",
  "rejected",
  "cancelled",
  "canceled",
  "dismissed",
  "closed"
]);
var ALLOWED_SHELL_TOOLS = /* @__PURE__ */ new Set([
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
  "powershell"
]);
var WRITE_TOOL_NAMES = /* @__PURE__ */ new Set([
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
  "unlinkfile"
]);
var WRITE_TOOL_KEYWORDS = [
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
  "unlink"
];
function normalizeToolKey(toolName) {
  return String(toolName || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}
function classifyTool(toolName) {
  const raw = typeof toolName === "string" ? toolName.trim() : "";
  if (!raw) {
    return { allowed: false, code: "DISALLOWED_TOOL", reason: "无法识别待审批工具类型，交回人工确认" };
  }
  const key = normalizeToolKey(raw);
  if (WRITE_TOOL_NAMES.has(key) || WRITE_TOOL_KEYWORDS.some((word) => key.includes(word))) {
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
    matchedRule: ""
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
  if (approval?.isQuestion || approval?.isPlanReview || approval?.kind === "question" || approval?.kind === "plan_review" || Array.isArray(approval?.questions) && approval.questions.length > 0) {
    return { ...base, allowed: false, code: "NON_COMMAND_APPROVAL", reason: "交互提问或计划评审不在通行证自动放行范围" };
  }
  const toolCheck = classifyTool(toolName);
  if (!toolCheck.allowed) {
    return { ...base, allowed: false, code: toolCheck.code, reason: toolCheck.reason };
  }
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
    toolName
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
var CANDIDATE_PATH_KEYS = /* @__PURE__ */ new Set([
  "path",
  "file",
  "file_path",
  "filepath",
  "target",
  "target_path",
  "targetpath",
  "dir",
  "directory",
  "cwd",
  "workdir",
  "working_dir",
  "workingdir",
  "workingdirectory",
  "working_directory",
  "paths",
  "files",
  "root",
  "src",
  "dst",
  "dest",
  "source",
  "destination",
  "output",
  "output_path",
  "outputpath",
  "notebook_path",
  "notebookpath"
]);
var WORKING_DIR_PRIORITY = [
  "targetcwd",
  "cwd",
  "workdir",
  "working_dir",
  "workingdir",
  "working_directory",
  "workingdirectory",
  "dir",
  "directory"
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
var MAX_CANDIDATE_PATHS = 32;
var MAX_CANDIDATE_PATH_LENGTH = 512;
function extractCandidatePaths(candidate, sessionCwd = "") {
  const found = [];
  let truncated = false;
  let objWorkingDir = "";
  let objWorkingDirConflict = false;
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
    candidate?.parameters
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
      ...Array.isArray(candidate?.extraWorkingDirs) ? candidate.extraWorkingDirs : []
    ];
    const hasPosixCwd = cwdHints.some((wd) => typeof wd === "string" && wd.startsWith("/"));
    const windows = cwdHints.some((wd) => isWindowsPath(wd)) || !hasPosixCwd && hasWindowsPathSyntax(command);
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
    candidate?.conflictingCwd || candWd.conflict || objWorkingDirConflict || candWd.value && objWorkingDir && candWd.value !== objWorkingDir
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
    truncated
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
    obj.shellCommand
  );
  const wdInfo = extractWorkingDirFromObject(obj, { includeDirAliases: true });
  return {
    command,
    targetCwd: wdInfo.value,
    conflictingCwd: wdInfo.conflict,
    extraWorkingDirs: wdInfo.allValues,
    isPlanReview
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
    item.approval_id
  );
  if (!interactionId) return null;
  const isQuestion = item.kind === "question" || req.kind === "question" || item.title === "需要你的回答" || Array.isArray(item.questions) && item.questions.length > 0 || Array.isArray(req.questions) && req.questions.length > 0;
  const toolName = firstNonEmptyString(
    item.toolName,
    item.tool_name,
    item.tool,
    req.tool_name,
    req.toolName
  );
  const toolCallId = firstNonEmptyString(
    item.toolCallId,
    item.tool_call_id,
    item.toolUseId,
    item.tool_use_id,
    req.toolCallId,
    req.tool_call_id,
    req.toolUseId
  );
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
    req.input
  ];
  for (const src of objectSources) {
    const obj = tryParseJsonObject(src);
    if (!obj || Object.keys(obj).length === 0) continue;
    const fields = extractCommandFieldsFromObject(obj);
    if (fields.isPlanReview) isPlanReview = true;
    if (!command && fields.command) command = fields.command;
    recordWorkingDir(fields.targetCwd, fields.conflictingCwd, fields.extraWorkingDirs);
    if (!structuredInputs.some((prev) => prev === obj)) structuredInputs.push(obj);
  }
  if ((!command || !targetCwd && !conflictingCwd) && view && toolCallId) {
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
    kind: isQuestion ? "question" : isPlanReview ? "plan_review" : "approval",
    isQuestion,
    isPlanReview,
    toolName,
    toolCallId,
    command,
    targetCwd,
    conflictingCwd,
    extraWorkingDirs,
    toolInput: structuredInputs.length > 0 ? structuredInputs[0] : null,
    structuredInputs
  };
}
function extractPendingApprovals(view, session = null) {
  const results = [];
  const seen = /* @__PURE__ */ new Set();
  const push = (candidate) => {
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
    "interactions"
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

// plugins/pass-src/src/state/expiry.js
var EXPIRING_SOON_MS = 5 * 60 * 1e3;
var SAFETY_POLL_MS = 3e3;
function formatRemaining(ms) {
  const totalSec = Number.isFinite(ms) ? Math.max(0, Math.ceil(ms / 1e3)) : 0;
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor(totalSec % 3600 / 60);
  const secs = totalSec % 60;
  const pad = (n) => String(n).padStart(2, "0");
  if (hours > 0) {
    return `${hours}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}
function formatClock(ms) {
  if (!ms || !Number.isFinite(ms)) return "--:--:--";
  const d = new Date(ms);
  const pad = (v) => String(v).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

// plugins/pass-src/src/state/revocation.js
var LOCAL_KEY = "ekdp:pass:revokedTombstones:v1";
var lastLocalValue;
var localRecords = /* @__PURE__ */ new Map();
function readRevocationTombstones() {
  try {
    const raw = globalThis.localStorage?.getItem(LOCAL_KEY) || "{}";
    if (raw === lastLocalValue) return localRecords;
    const records = /* @__PURE__ */ new Map();
    for (const [passId, record] of Object.entries(JSON.parse(raw) || {})) {
      if (record?.passId === passId && record.sessionId && Number.isFinite(Date.parse(record.revokedAt))) {
        records.set(passId, record);
      }
    }
    lastLocalValue = raw;
    localRecords = records;
  } catch {
  }
  return localRecords;
}
function persistRevocationTombstone(tombstone, remove = false) {
  const records = readRevocationTombstones();
  if (remove) records.delete(tombstone.passId);
  else records.set(tombstone.passId, tombstone);
  try {
    if (!globalThis.localStorage) {
      lastLocalValue = void 0;
      return;
    }
    if (records.size) {
      const serialized = JSON.stringify(Object.fromEntries(records));
      globalThis.localStorage.setItem(LOCAL_KEY, serialized);
      lastLocalValue = serialized;
    } else {
      globalThis.localStorage.removeItem(LOCAL_KEY);
      lastLocalValue = "{}";
    }
  } catch {
    lastLocalValue = void 0;
  }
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

// plugins/pass-src/src/styles/pass.css
var pass_default = '.ekdp-ps-root, .ekdp-ps-toolbar { color: var(--ekdp-text); font-family: var(--ekdp-font-ui); font-size: 13px; line-height: 1.45; box-sizing: border-box; }\n.ekdp-ps-root *, .ekdp-ps-toolbar * { box-sizing: border-box; }\n.ekdp-ps-toolbar { display: inline-flex; align-items: center; }\n.ekdp-ps-pill { display: inline-flex; align-items: center; gap: 5px; height: 26px; padding: 0 9px; border: 1px solid var(--ekdp-line); border-radius: 999px; background: var(--ekdp-surface); color: var(--ekdp-text-secondary); font-family: var(--ekdp-font-ui); font-size: 11.5px; font-weight: 500; line-height: 1; cursor: pointer; white-space: nowrap; transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease; }\n.ekdp-ps-pill:hover { background: var(--ekdp-hover); color: var(--ekdp-text); border-color: var(--ekdp-border); }\n.ekdp-ps-pill:focus-visible, .ekdp-ps-pill-main:focus-visible, .ekdp-ps-pill-revoke:focus-visible, .ekdp-ps-btn:focus-visible, .ekdp-ps-icon-btn:focus-visible, .ekdp-ps-dur-btn:focus-visible, .ekdp-ps-filter-btn:focus-visible, .ekdp-ps-textarea:focus-visible, .ekdp-ps-preset-item input:focus-visible { outline: none; box-shadow: 0 0 0 2px color-mix(in srgb, var(--ekdp-accent) 45%, transparent); }\n.ekdp-ps-pill-group { display: inline-flex; align-items: center; height: 26px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--ekdp-success) 48%, transparent); background: color-mix(in srgb, var(--ekdp-success) 13%, var(--ekdp-surface)); color: var(--ekdp-success); overflow: hidden; transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease; }\n.ekdp-ps-pill-group.is-expiring { border-color: color-mix(in srgb, var(--ekdp-warning) 54%, transparent); background: color-mix(in srgb, var(--ekdp-warning) 14%, var(--ekdp-surface)); color: var(--ekdp-warning); }\n.ekdp-ps-pill-main { display: inline-flex; align-items: center; gap: 5px; height: 100%; padding: 0 8px 0 9px; border: 0; background: transparent; color: inherit; font-family: var(--ekdp-font-ui); font-size: 11.5px; font-weight: 600; font-variant-numeric: tabular-nums; line-height: 1; cursor: pointer; white-space: nowrap; }\n.ekdp-ps-pill-main:hover { background: color-mix(in srgb, currentColor 10%, transparent); }\n.ekdp-ps-pill-dot { width: 6px; height: 6px; border-radius: 999px; background: currentColor; flex-shrink: 0; animation: ekdp-ps-pulse 2s ease-in-out infinite; }\n.ekdp-ps-pill-sep { width: 1px; height: 14px; background: color-mix(in srgb, currentColor 28%, transparent); flex-shrink: 0; }\n.ekdp-ps-pill-revoke { display: inline-flex; align-items: center; gap: 2px; height: 100%; padding: 0 8px 0 7px; border: 0; background: transparent; color: inherit; font-family: var(--ekdp-font-ui); font-size: 11px; font-weight: 600; line-height: 1; cursor: pointer; white-space: nowrap; }\n.ekdp-ps-pill-revoke:hover { background: color-mix(in srgb, var(--ekdp-danger) 16%, transparent); color: var(--ekdp-danger); }\n@keyframes ekdp-ps-pulse {\n  0%, 100% { opacity: 1; }\n  50% { opacity: 0.38; }\n}\n.ekdp-ps-root { display: flex; flex-direction: column; height: 100%; min-height: 0; min-width: 0; width: 100%; background: var(--ekdp-bg); overflow: hidden; }\n.ekdp-ps-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 11px 14px; border-bottom: 1px solid var(--ekdp-line); background: var(--ekdp-bg); flex-shrink: 0; }\n.ekdp-ps-head-left { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1 1 auto; }\n.ekdp-ps-head-icon { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; border-radius: var(--ekdp-radius-sm); background: color-mix(in srgb, var(--ekdp-accent) 12%, transparent); color: var(--ekdp-accent); flex-shrink: 0; }\n.ekdp-ps-head-icon.is-active { background: color-mix(in srgb, var(--ekdp-success) 14%, transparent); color: var(--ekdp-success); }\n.ekdp-ps-head-icon.is-expiring { background: color-mix(in srgb, var(--ekdp-warning) 16%, transparent); color: var(--ekdp-warning); }\n.ekdp-ps-head-text { display: flex; flex-direction: column; min-width: 0; }\n.ekdp-ps-title { color: var(--ekdp-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n.ekdp-ps-subtitle { margin: 0; font-size: 11.5px; color: var(--ekdp-text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n.ekdp-ps-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 12px 14px 16px; display: flex; flex-direction: column; gap: 12px; }\n.ekdp-ps-notice { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; padding: 8px 10px; border-radius: var(--ekdp-radius-sm); border: 1px solid var(--ekdp-line); background: var(--ekdp-bg-secondary); color: var(--ekdp-text-secondary); font-size: 12px; word-break: break-word; }\n.ekdp-ps-notice.is-success { border-color: color-mix(in srgb, var(--ekdp-success) 42%, transparent); background: color-mix(in srgb, var(--ekdp-success) 10%, var(--ekdp-surface)); color: var(--ekdp-success); }\n.ekdp-ps-notice.is-warning { border-color: color-mix(in srgb, var(--ekdp-warning) 44%, transparent); background: color-mix(in srgb, var(--ekdp-warning) 10%, var(--ekdp-surface)); color: var(--ekdp-warning); }\n.ekdp-ps-notice.is-danger { border-color: color-mix(in srgb, var(--ekdp-danger) 44%, transparent); background: color-mix(in srgb, var(--ekdp-danger) 10%, var(--ekdp-surface)); color: var(--ekdp-danger); }\n.ekdp-ps-session-card { display: flex; flex-direction: column; gap: 0; padding: 10px 12px; border-radius: var(--radius-xl, 16px); border: 0; background: var(--ekdp-surface); }\n.ekdp-ps-meta-row { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; flex-wrap: wrap; min-width: 0; font-size: 12px; padding: 6px 0; }\n.ekdp-ps-meta-row:first-child { padding-top: 0; }\n.ekdp-ps-meta-row:last-child { padding-bottom: 0; }\n.ekdp-ps-meta-row + .ekdp-ps-meta-row { border-top: 1px solid var(--ekdp-line); }\n.ekdp-ps-meta-label { color: var(--ekdp-text-muted); flex-shrink: 0; font-size: 11.5px; }\n.ekdp-ps-meta-val { color: var(--ekdp-text); font-weight: 500; min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.ekdp-ps-meta-val.is-mono { font-family: var(--ekdp-font-mono); font-size: 11.5px; font-weight: 400; }\n.ekdp-ps-hero { display: flex; flex-direction: column; gap: 10px; padding: 14px; border-radius: var(--radius-xl, 16px); border: 0; background: color-mix(in srgb, var(--ekdp-success) 7%, var(--ekdp-surface)); }\n.ekdp-ps-hero.is-expiring { background: color-mix(in srgb, var(--ekdp-warning) 8%, var(--ekdp-surface)); }\n.ekdp-ps-hero-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; flex-wrap: wrap; }\n.ekdp-ps-hero-clock-wrap { display: flex; flex-direction: column; gap: 3px; min-width: 0; }\n.ekdp-ps-hero-badge-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }\n.ekdp-ps-hero-timer { font-size: 28px; font-weight: 700; line-height: 1.1; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; color: var(--ekdp-success); }\n.ekdp-ps-hero.is-expiring .ekdp-ps-hero-timer { color: var(--ekdp-warning); }\n.ekdp-ps-progress-track { width: 100%; height: 5px; border-radius: 999px; background: color-mix(in srgb, var(--ekdp-text) 10%, transparent); overflow: hidden; }\n.ekdp-ps-progress-fill { height: 100%; border-radius: 999px; background: var(--ekdp-success); }\n.ekdp-ps-hero.is-expiring .ekdp-ps-progress-fill { background: var(--ekdp-warning); }\n.ekdp-ps-hero-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }\n.ekdp-ps-stat-box { display: flex; flex-direction: column; gap: 2px; min-width: 0; padding: 7px 9px; border-radius: var(--ekdp-radius-sm); border: 0; background: var(--ekdp-surface); }\n.ekdp-ps-stat-label { font-size: 11px; color: var(--ekdp-text-muted); }\n.ekdp-ps-stat-value { font-size: 13.5px; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--ekdp-text); }\n.ekdp-ps-stat-value.is-success { color: var(--ekdp-success); }\n.ekdp-ps-stat-value.is-warning { color: var(--ekdp-warning); }\n.ekdp-ps-tags { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }\n.ekdp-ps-tag { display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border-radius: var(--ekdp-radius-sm); border: 1px solid var(--ekdp-line); background: var(--ekdp-surface); color: var(--ekdp-text-secondary); font-size: 11px; font-weight: 500; line-height: 1.3; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.ekdp-ps-tag.is-mono { font-family: var(--ekdp-font-mono); }\n.ekdp-ps-tag.is-success { border-color: color-mix(in srgb, var(--ekdp-success) 42%, transparent); background: color-mix(in srgb, var(--ekdp-success) 12%, transparent); color: var(--ekdp-success); }\n.ekdp-ps-tag.is-warning { border-color: color-mix(in srgb, var(--ekdp-warning) 44%, transparent); background: color-mix(in srgb, var(--ekdp-warning) 12%, transparent); color: var(--ekdp-warning); }\n.ekdp-ps-tag.is-danger { border-color: color-mix(in srgb, var(--ekdp-danger) 44%, transparent); background: color-mix(in srgb, var(--ekdp-danger) 12%, transparent); color: var(--ekdp-danger); }\n.ekdp-ps-tag.is-accent { border-color: color-mix(in srgb, var(--ekdp-accent) 44%, transparent); background: color-mix(in srgb, var(--ekdp-accent) 12%, transparent); color: var(--ekdp-accent); }\n.ekdp-ps-section { display: flex; flex-direction: column; gap: 8px; }\n.ekdp-ps-section-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }\n.ekdp-ps-section-title { margin: 0; font-size: 12px; font-weight: 600; color: var(--ekdp-text-secondary); display: flex; align-items: center; gap: 6px; }\n.ekdp-ps-card { display: flex; flex-direction: column; gap: 12px; padding: 14px; border: 0; border-radius: var(--radius-xl, 16px); background: var(--ekdp-surface); }\n.ekdp-ps-field-label { font-size: 12px; font-weight: 600; color: var(--ekdp-text); margin: 0 0 6px; }\n.ekdp-ps-preset-list { display: flex; flex-direction: column; gap: 0; }\n.ekdp-ps-preset-item { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 0; border-radius: var(--ekdp-radius-sm); border: 0; background: transparent; cursor: pointer; transition: background-color 120ms ease; }\n.ekdp-ps-preset-item:hover { background: color-mix(in srgb, var(--ekdp-hover) 55%, transparent); }\n.ekdp-ps-preset-item.is-checked { border-color: transparent; background: transparent; }\n.ekdp-ps-preset-item.is-switch-row { align-items: flex-start; }\n.ekdp-ps-preset-item.is-switch-row .ekdp-p-switch { flex-shrink: 0; margin-top: 2px; }\n.ekdp-ps-preset-item:has(input:disabled) { opacity: 0.55; cursor: not-allowed; }\n.ekdp-ps-preset-list .ekdp-ps-preset-item + .ekdp-ps-preset-item { border-top: 1px solid var(--ekdp-line); border-radius: 0; }\n.ekdp-ps-preset-item.is-manual-only { border-style: dashed; background: color-mix(in srgb, var(--ekdp-warning) 4%, var(--ekdp-bg-secondary)); }\n.ekdp-ps-preset-item.is-manual-only.is-checked { border-color: color-mix(in srgb, var(--ekdp-warning) 48%, transparent); background: color-mix(in srgb, var(--ekdp-warning) 9%, var(--ekdp-surface)); }\n.ekdp-ps-preset-item input[type="checkbox"]:not(.ekdp-p-switch) { margin: 2px 0 0; accent-color: var(--ekdp-accent); cursor: pointer; flex-shrink: 0; }\n.ekdp-ps-preset-item.is-manual-only input[type="checkbox"] { accent-color: var(--ekdp-warning); }\n.ekdp-ps-preset-body { display: flex; flex-direction: column; gap: 3px; min-width: 0; flex: 1 1 auto; }\n.ekdp-ps-preset-top { display: flex; align-items: center; justify-content: flex-start; gap: 6px; flex-wrap: wrap; }\n.ekdp-ps-preset-name { font-size: 13px; font-weight: 500; color: var(--ekdp-text); }\n.ekdp-ps-preset-count { font-size: 11px; color: var(--ekdp-text-muted); font-variant-numeric: tabular-nums; }\n.ekdp-ps-preset-desc { font-size: 12px; line-height: 1.45; color: var(--ekdp-text-muted); word-break: break-word; }\n.ekdp-ps-textarea { width: 100%; min-height: 62px; padding: 7px 9px; resize: vertical; }\n.ekdp-ps-textarea::placeholder { color: var(--ekdp-text-muted); }\n.ekdp-ps-hint { margin: 4px 0 0; font-size: 11.5px; color: var(--ekdp-text-muted); }\n.ekdp-ps-hint.is-danger { color: var(--ekdp-danger); }\n.ekdp-ps-dur-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 60px), 1fr)); gap: 2px; padding: 2px; border: 1px solid var(--ekdp-line); border-radius: 8px; background: var(--ekdp-bg); }\n.ekdp-ps-dur-btn { min-width: 0; min-height: 23px; padding: 5px 4px; border-radius: 6px; border: 0; background: transparent; color: var(--ekdp-text-secondary); font-family: var(--ekdp-font-ui); font-size: 13px; font-weight: 500; font-variant-numeric: tabular-nums; line-height: 1; cursor: pointer; white-space: nowrap; transition: background-color 120ms ease, color 120ms ease; }\n.ekdp-ps-dur-btn:not(.is-selected):hover:not(:disabled) { background: color-mix(in srgb, var(--ekdp-hover) 70%, transparent); color: var(--ekdp-text); }\n.ekdp-ps-dur-btn:disabled { opacity: 0.5; cursor: not-allowed; }\n.ekdp-ps-dur-btn.is-selected { border-color: transparent; background: var(--color-surface-raised, var(--ekdp-active)); color: var(--ekdp-text); font-weight: 500; }\n.ekdp-ps-scope-box { display: flex; align-items: flex-start; gap: 8px; padding: 8px 0 0; border-radius: 0; border: 0; border-top: 1px solid var(--ekdp-line); background: transparent; color: var(--ekdp-text-secondary); font-size: 11.5px; line-height: 1.45; }\n.ekdp-ps-scope-icon { color: var(--ekdp-text-muted); margin-top: 2px; flex-shrink: 0; }\n.ekdp-ps-scope-title { color: var(--ekdp-text); font-weight: 600; margin-bottom: 2px; }\n.ekdp-ps-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 32px; padding: 5px 12px; border: 1px solid transparent; border-radius: var(--radius-button, 10px); font-family: var(--ekdp-font-ui); font-size: 13px; font-weight: 500; line-height: 1.2; cursor: pointer; white-space: nowrap; transition: background-color 120ms ease, color 120ms ease, opacity 120ms ease; }\n.ekdp-ps-btn:where(:not(.is-primary,.is-danger,.is-ghost)):hover:not(:disabled) { background: color-mix(in srgb, var(--ekdp-text) 8%, var(--ekdp-hover)); }\n.ekdp-ps-btn:disabled { opacity: 0.5; cursor: not-allowed; }\n.ekdp-ps-btn.is-xs { min-height: 26px; height: 26px; padding: 0 10px; border-radius: 8px; font-size: 12px; }\n.ekdp-ps-btn.is-primary { width: 100%; border-color: transparent; }\n.ekdp-ps-btn.is-danger { border-color: color-mix(in srgb, var(--ekdp-danger) 46%, transparent); }\n.ekdp-ps-icon-btn { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--ekdp-text-secondary); cursor: pointer; flex-shrink: 0; transition: background-color 120ms ease, color 120ms ease; }\n.ekdp-ps-icon-btn:hover:not(:disabled) { background: var(--ekdp-hover); color: var(--ekdp-text); }\n.ekdp-ps-icon-btn:disabled { opacity: 0.45; cursor: not-allowed; }\n.ekdp-ps-audit-controls { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; }\n.ekdp-ps-filter-group { display: inline-flex; align-items: center; gap: 2px; flex-wrap: wrap; padding: 2px; border: 1px solid var(--ekdp-line); border-radius: 8px; background: var(--ekdp-bg); }\n.ekdp-ps-filter-btn { height: 24px; padding: 0 10px; border-radius: 6px; border: 1px solid transparent; background: transparent; color: var(--ekdp-text-secondary); font-family: var(--ekdp-font-ui); font-size: 11.5px; font-weight: 500; cursor: pointer; white-space: nowrap; }\n.ekdp-ps-filter-btn:hover:not(:disabled) { color: var(--ekdp-text); }\n.ekdp-ps-filter-btn:disabled { opacity: 0.5; cursor: not-allowed; }\n.ekdp-ps-filter-btn.is-active { border-color: transparent; background: var(--color-surface-raised, var(--ekdp-active)); color: var(--ekdp-text); }\n.ekdp-ps-audit-list { display: flex; flex-direction: column; gap: 6px; }\n.ekdp-ps-audit-item { display: flex; flex-direction: column; gap: 4px; padding: 9px 10px; border-radius: var(--ekdp-radius-sm); border: 0; border-left: 3px solid transparent; background: var(--ekdp-surface); min-width: 0; }\n.ekdp-ps-audit-item.is-approved { border-left-color: var(--ekdp-success); }\n.ekdp-ps-audit-item.is-blocked { border-left-color: var(--ekdp-danger); }\n.ekdp-ps-audit-item.is-issued { border-left-color: var(--ekdp-accent); }\n.ekdp-ps-audit-item.is-revoked, .ekdp-ps-audit-item.is-expired { border-left-color: var(--ekdp-text-muted); }\n.ekdp-ps-audit-item.is-error { border-left-color: var(--ekdp-warning); }\n.ekdp-ps-audit-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; }\n.ekdp-ps-audit-top-left { display: flex; align-items: center; gap: 5px; min-width: 0; flex-wrap: wrap; }\n.ekdp-ps-audit-time { font-size: 11px; color: var(--ekdp-text-muted); font-variant-numeric: tabular-nums; flex-shrink: 0; }\n.ekdp-ps-audit-cmd { margin: 0; padding: 4px 7px; border-radius: var(--ekdp-radius-sm); background: var(--ekdp-bg-secondary); font-family: var(--ekdp-font-mono); font-size: 11.5px; color: var(--ekdp-text); white-space: pre-wrap; word-break: break-all; }\n.ekdp-ps-audit-reason { margin: 0; font-size: 11.5px; color: var(--ekdp-text-secondary); word-break: break-word; }\n.ekdp-ps-empty { padding: 18px 12px; text-align: center; font-size: 12px; color: var(--ekdp-text-muted); }\n.ekdp-ps-other-strip { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; padding: 8px 12px; border-radius: var(--radius-xl, 16px); border: 0; background: var(--ekdp-surface); font-size: 11.5px; color: var(--ekdp-text-secondary); }\n@media (prefers-reduced-motion: reduce) {\n  .ekdp-ps-pill-dot { animation: none; }\n  .ekdp-ps-progress-fill, .ekdp-ps-pill, .ekdp-ps-pill-group, .ekdp-ps-btn, .ekdp-ps-icon-btn, .ekdp-ps-dur-btn, .ekdp-ps-preset-item { transition: none; }\n}\n';

// plugins/pass-src/src/ui/dom.js
var STYLE_ATTR = "data-ekdp-pass-style";
var STYLE_VALUE = "renderer";
var SHARED_CLASSES = {
  "ekdp-ps-btn": "ekdp-p-btn ekdp-p-btn-sm",
  "ekdp-ps-icon-btn": "ekdp-kit-icon-btn",
  "ekdp-ps-textarea": "ekdp-p-textarea",
  "ekdp-ps-title": "ekdp-p-title",
  "ekdp-ps-card": "ekdp-p-card",
  "ekdp-ps-empty": "ekdp-p-empty"
};
var surfaceClasses2 = (value) => surfaceClasses(SHARED_CLASSES, value);
function el(doc, tag, attrs, children) {
  const node = doc.createElement(tag);
  if (attrs && typeof attrs === "object") {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === void 0 || value === null || value === false) continue;
      if (key === "text") {
        node.textContent = String(value);
      } else if (key === "class") {
        node.className = surfaceClasses2(value);
      } else if (key === "style" && typeof value === "string") {
        node.style.cssText = value;
      } else if (key === "disabled") {
        node.disabled = Boolean(value);
      } else if (key === "checked") {
        node.checked = Boolean(value);
      } else if (key === "value") {
        node.value = String(value);
      } else if (key.startsWith("on") && typeof value === "function") {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else {
        node.setAttribute(key, String(value));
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
function applyThemeToElement(element, theme) {
  const scheme = theme?.scheme === "dark" ? "dark" : "light";
  element.dataset.ekdpScheme = scheme;
  element.dataset.colorScheme = scheme;
}
function createStyleRegistry() {
  return styleRegistry(STYLE_ATTR, STYLE_VALUE, pass_default);
}

// plugins/pass-src/src/ui/icons.js
var KEY_ICON_PATH = "M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4";
var SHIELD_ICON_PATH = "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z";
var REFRESH_ICON_PATH = "M4 4v5h5M20 20v-5h-5M4 9a9 9 0 0 1 14.85-3.36L20 7M20 15a9 9 0 0 1-14.85 3.36L4 17";
var CLOSE_ICON_PATH = "M18 6 6 18M6 6l12 12";
var TRASH_ICON_PATH = "M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6";
var CHECK_ICON_PATH = "M20 6 9 17l-5-5";
var ALERT_ICON_PATH = "M12 9v4M12 17h.01M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z";

// plugins/pass-src/src/ui/toolbar.js
function createToolbar({
  ctx,
  state,
  styleRegistry: styleRegistry2,
  themedRoots,
  countdownViews,
  toolbarRenderers,
  isDisposed,
  getActivePass,
  openPanel,
  revokePass
}) {
  function renderToolbarWidget(element) {
    const doc = element.ownerDocument || document;
    const removeStyle = styleRegistry2.acquire(doc);
    const wrap = doc.createElement("div");
    wrap.className = "ekdp-ps-toolbar";
    applyThemeToElement(wrap, ctx.ui?.theme?.());
    element.replaceChildren(wrap);
    themedRoots.add(wrap);
    let renderedMode = "";
    let renderedSessionId = "";
    let pillGroup = null;
    let pillText = null;
    function updateCountdown(pass, now) {
      const remaining = Math.max(0, pass.expiresAt - now);
      pillGroup?.classList.toggle("is-expiring", remaining <= EXPIRING_SOON_MS);
      if (pillText) pillText.textContent = `免确认 ${formatRemaining(remaining)} · 已放行 ${pass.approvedCount}`;
    }
    const draw = () => {
      if (isDisposed() || !wrap.isConnected) return;
      const now = Date.now();
      const sid = state.currentSessionId;
      const pass = getActivePass(sid, now);
      if (!pass) {
        if (renderedMode === "idle" && renderedSessionId === sid) return;
        countdownViews.delete(wrap);
        renderedMode = "idle";
        renderedSessionId = sid;
        wrap.replaceChildren(
          el(doc, "button", {
            type: "button",
            class: "ekdp-ps-pill",
            title: "为当前对话开启限时免确认（只对当前对话生效，危险命令照拦）",
            "aria-label": "打开临时免确认",
            onClick: (event) => {
              event.preventDefault();
              event.stopPropagation();
              openPanel();
            }
          }, [svgIcon(doc, KEY_ICON_PATH, 12), el(doc, "span", { text: "免确认" })])
        );
        return;
      }
      const remainingMs = Math.max(0, pass.expiresAt - now);
      const isExpiring = remainingMs <= EXPIRING_SOON_MS;
      const pillLabel = `免确认 ${formatRemaining(remainingMs)} · 已放行 ${pass.approvedCount}`;
      if (renderedMode === "active" && renderedSessionId === sid) {
        updateCountdown(pass, now);
        return;
      }
      renderedMode = "active";
      renderedSessionId = sid;
      wrap.replaceChildren(
        el(doc, "div", {
          class: `ekdp-ps-pill-group${isExpiring ? " is-expiring" : ""}`,
          "data-ekdp-pass-pill-group": "true"
        }, [
          el(doc, "button", {
            type: "button",
            class: "ekdp-ps-pill-main",
            title: `查看当前对话的免确认状态与自动放行记录（目录：${pass.cwd}）`,
            onClick: (event) => {
              event.preventDefault();
              event.stopPropagation();
              openPanel();
            }
          }, [
            el(doc, "span", { class: "ekdp-ps-pill-dot", "aria-hidden": "true" }),
            svgIcon(doc, KEY_ICON_PATH, 12),
            el(doc, "span", { "data-ekdp-pass-pill-text": "true", text: pillLabel })
          ]),
          el(doc, "span", { class: "ekdp-ps-pill-sep", "aria-hidden": "true" }),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ps-pill-revoke",
            title: "立即关闭当前对话临时免确认",
            "aria-label": "立即关闭当前对话临时免确认",
            onClick: (event) => {
              event.preventDefault();
              event.stopPropagation();
              void revokePass(sid);
            }
          }, ["× 关闭"])
        ])
      );
      pillGroup = wrap.querySelector("[data-ekdp-pass-pill-group]");
      pillText = wrap.querySelector("[data-ekdp-pass-pill-text]");
      countdownViews.set(wrap, updateCountdown);
    };
    toolbarRenderers.add(draw);
    draw();
    return () => {
      toolbarRenderers.delete(draw);
      countdownViews.delete(wrap);
      themedRoots.delete(wrap);
      wrap.remove();
      removeStyle();
    };
  }
  return renderToolbarWidget;
}

// plugins/pass-src/src/ui/audit.js
function renderAuditSection(doc, { state, clearAuditLog, notifyPanels }) {
  const filters = [
    { id: "all", label: "全部" },
    { id: "current", label: "当前会话" },
    { id: "blocked", label: "仅拦截" }
  ];
  const filtered = state.auditLog.filter((item) => {
    if (state.auditFilter === "current") {
      return Boolean(state.currentSessionId && item.sessionId === state.currentSessionId);
    }
    if (state.auditFilter === "blocked") {
      return item.outcome === "blocked" || item.outcome === "error";
    }
    return true;
  });
  const outcomeMeta = {
    approved: { label: "已放行", cls: "is-success", icon: CHECK_ICON_PATH },
    blocked: { label: "已拦截", cls: "is-danger", icon: ALERT_ICON_PATH },
    issued: { label: "已开启", cls: "is-accent", icon: KEY_ICON_PATH },
    revoked: { label: "已关闭", cls: "", icon: CLOSE_ICON_PATH },
    expired: { label: "已到期", cls: "", icon: CLOSE_ICON_PATH },
    error: { label: "提交失败", cls: "is-warning", icon: ALERT_ICON_PATH }
  };
  const listBody = filtered.length === 0 ? el(doc, "div", {
    class: "ekdp-ps-empty",
    text: state.auditLog.length === 0 ? "还没有自动放行记录。开启临时免确认后，每次自动放行和拦截的命令都会实时记在这里（保留最近 50 条）。" : "当前筛选条件下没有记录。"
  }) : el(doc, "div", { class: "ekdp-ps-audit-list" }, filtered.map((entry) => {
    const meta = outcomeMeta[entry.outcome] || outcomeMeta.blocked;
    const badges = [
      el(doc, "span", { class: `ekdp-ps-tag ${meta.cls}`.trim(), text: meta.label })
    ];
    if (entry.toolName) {
      badges.push(el(doc, "span", { class: "ekdp-ps-tag is-mono", text: entry.toolName }));
    }
    if (state.auditFilter !== "current" && entry.sessionTitle) {
      badges.push(el(doc, "span", { class: "ekdp-ps-tag", text: entry.sessionTitle }));
    }
    const rows = [
      el(doc, "div", { class: "ekdp-ps-audit-top" }, [
        el(doc, "div", { class: "ekdp-ps-audit-top-left" }, badges),
        el(doc, "span", { class: "ekdp-ps-audit-time", text: formatClock(entry.at) })
      ])
    ];
    if (entry.command) {
      rows.push(el(doc, "pre", { class: "ekdp-ps-audit-cmd", text: entry.command }));
    }
    if (entry.reason) {
      rows.push(el(doc, "p", { class: "ekdp-ps-audit-reason", text: entry.reason }));
    }
    return el(doc, "article", { class: `ekdp-ps-audit-item is-${entry.outcome}` }, rows);
  }));
  return el(doc, "section", { class: "ekdp-ps-section" }, [
    el(doc, "div", { class: "ekdp-ps-section-head" }, [
      el(doc, "h3", { class: "ekdp-ps-section-title" }, [
        "自动放行记录",
        el(doc, "span", { class: "ekdp-ps-tag", text: `${state.auditLog.length}/${MAX_AUDIT_ENTRIES}` })
      ]),
      el(doc, "button", {
        type: "button",
        class: "ekdp-ps-btn is-xs",
        disabled: state.auditLog.length === 0,
        onClick: () => clearAuditLog()
      }, [svgIcon(doc, TRASH_ICON_PATH, 12), "清空"])
    ]),
    el(doc, "div", { class: "ekdp-ps-audit-controls" }, [
      el(doc, "div", { class: "ekdp-ps-filter-group" }, filters.map(
        (f) => el(doc, "button", {
          type: "button",
          class: `ekdp-ps-filter-btn${state.auditFilter === f.id ? " is-active" : ""}`,
          "aria-pressed": String(state.auditFilter === f.id),
          text: f.label,
          onClick: () => {
            state.auditFilter = f.id;
            notifyPanels();
          }
        })
      ))
    ]),
    listBody
  ]);
}

// plugins/pass-src/src/ui/panel.js
function createPanel({
  ctx,
  state,
  styleRegistry: styleRegistry2,
  themedRoots,
  countdownViews,
  panelRenderers,
  isDisposed,
  storageStatus,
  storeUncertain,
  issueInProgress,
  getActivePass,
  revokePass,
  sessionMetaCache,
  issuePassForCurrentSession,
  notifyPanels,
  persistFormPrefs,
  passes,
  fetchSessionMeta,
  checkSessionApprovals,
  pendingRevocations,
  syncRevocation,
  notifyAllUI,
  clearAuditLog
}) {
  function renderActiveHero(doc, pass, nowMs) {
    const remainingMs = Math.max(0, pass.expiresAt - nowMs);
    const totalMs = Math.max(1e3, pass.expiresAt - pass.issuedAt);
    const pct = Math.max(0, Math.min(100, remainingMs / totalMs * 100));
    const isExpiring = remainingMs <= EXPIRING_SOON_MS;
    const autoRuleTags = [];
    for (const pid of pass.presets) {
      const preset = PRESETS[pid];
      if (!preset || preset.requiresConfirmation) continue;
      autoRuleTags.push(el(doc, "span", {
        class: "ekdp-ps-tag is-success",
        "data-ekdp-pass-auto-rule": pid,
        text: preset.label
      }));
    }
    for (const prefix of pass.customPrefixes) {
      autoRuleTags.push(el(doc, "span", {
        class: "ekdp-ps-tag is-mono is-accent",
        "data-ekdp-pass-auto-rule": "custom",
        text: prefix
      }));
    }
    if (!autoRuleTags.length) {
      autoRuleTags.push(el(doc, "span", { class: "ekdp-ps-tag", text: "无自动放行规则" }));
    }
    return el(doc, "section", {
      class: `ekdp-ps-hero${isExpiring ? " is-expiring" : ""}`,
      "data-ekdp-pass-hero": "true"
    }, [
      el(doc, "div", { class: "ekdp-ps-hero-top" }, [
        el(doc, "div", { class: "ekdp-ps-hero-clock-wrap" }, [
          el(doc, "div", { class: "ekdp-ps-hero-badge-row" }, [
            el(doc, "span", {
              class: `ekdp-ps-tag ${isExpiring ? "is-warning" : "is-success"}`,
              "data-ekdp-pass-hero-badge": "true",
              text: isExpiring ? "即将到期" : "当前会话生效中"
            }),
            el(doc, "span", {
              class: "ekdp-ps-tag",
              text: `${pass.durationMinutes} 分钟`
            })
          ]),
          el(doc, "div", {
            class: "ekdp-ps-hero-timer",
            "data-ekdp-pass-hero-timer": "true",
            text: formatRemaining(remainingMs)
          })
        ]),
        el(doc, "button", {
          type: "button",
          class: "ekdp-ps-btn is-danger",
          onClick: () => void revokePass(pass.sessionId)
        }, [svgIcon(doc, CLOSE_ICON_PATH, 13), "立即关闭"])
      ]),
      el(doc, "div", { class: "ekdp-ps-progress-track", "data-ekdp-pass-progress-track": "true", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(Math.round(pct)) }, [
        el(doc, "div", {
          class: "ekdp-ps-progress-fill",
          "data-ekdp-pass-progress": "true",
          style: `width: ${pct.toFixed(1)}%`
        })
      ]),
      el(doc, "div", { class: "ekdp-ps-hero-stats" }, [
        el(doc, "div", { class: "ekdp-ps-stat-box" }, [
          el(doc, "span", { class: "ekdp-ps-stat-label", text: "已自动放行" }),
          el(doc, "span", { class: "ekdp-ps-stat-value is-success", "data-ekdp-pass-approved": "true", text: `${pass.approvedCount} 次` })
        ]),
        el(doc, "div", { class: "ekdp-ps-stat-box" }, [
          el(doc, "span", { class: "ekdp-ps-stat-label", text: "安全拦截" }),
          el(doc, "span", { class: `ekdp-ps-stat-value${pass.blockedCount > 0 ? " is-warning" : ""}`, "data-ekdp-pass-blocked": "true", text: `${pass.blockedCount} 次` })
        ]),
        el(doc, "div", { class: "ekdp-ps-stat-box" }, [
          el(doc, "span", { class: "ekdp-ps-stat-label", text: "到期作废" }),
          el(doc, "span", { class: "ekdp-ps-stat-value", text: formatClock(pass.expiresAt) })
        ])
      ]),
      el(doc, "div", { class: "ekdp-ps-session-card" }, [
        el(doc, "div", { class: "ekdp-ps-meta-row" }, [
          el(doc, "span", { class: "ekdp-ps-meta-label", text: "绑定会话" }),
          el(doc, "span", { class: "ekdp-ps-meta-val", title: `${pass.sessionTitle} (${pass.sessionId})`, text: pass.sessionTitle })
        ]),
        el(doc, "div", { class: "ekdp-ps-meta-row" }, [
          el(doc, "span", { class: "ekdp-ps-meta-label", text: "绑定目录" }),
          el(doc, "span", { class: "ekdp-ps-meta-val is-mono", title: pass.cwd, text: pass.cwd })
        ]),
        el(doc, "div", { class: "ekdp-ps-meta-row" }, [
          el(doc, "span", { class: "ekdp-ps-meta-label", text: "生效规则" }),
          el(doc, "div", { class: "ekdp-ps-tags", "data-ekdp-pass-active-rules": "true" }, autoRuleTags)
        ])
      ]),
      el(doc, "div", { class: "ekdp-ps-scope-box" }, [
        el(doc, "span", { class: "ekdp-ps-scope-icon" }, [svgIcon(doc, SHIELD_ICON_PATH, 14)]),
        el(doc, "div", {}, [
          "仅对当前对话有效，到期自动关闭，不改全局设置。组合命令、危险参数、写文件和目录外路径仍需你确认。"
        ])
      ])
    ]);
  }
  function renderIssueForm(doc, sessionId) {
    const sessionLabel = el(doc, "span", { class: "ekdp-ps-meta-val" });
    const cwdLabel = el(doc, "span", { class: "ekdp-ps-meta-val is-mono" });
    const feedback = el(doc, "p", { class: "ekdp-ps-hint", role: "status" });
    const scope = el(doc, "p", { class: "ekdp-ps-hint" });
    let debounceTimer = null;
    let editing = false;
    const customTextarea = el(doc, "textarea", {
      class: "ekdp-ps-textarea",
      rows: "3",
      value: state.form.customText,
      placeholder: "每行一条，例如 rg -n 或 git --no-pager remote -v",
      "aria-label": "自定义安全命令前缀",
      onInput: (event) => {
        state.form.customText = event.target.value;
        editing = true;
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          editing = false;
          const cwd = sessionMetaCache.get(sessionId)?.cwd || "";
          state.form.customCheck = sanitizeCustomPrefixes(state.form.customText, cwd ? { windows: isWindowsPath(cwd) } : {});
          void persistFormPrefs();
          notifyPanels();
        }, 240);
        update();
      }
    });
    const presets = PRESET_ORDER.filter((id) => PRESETS[id] && !PRESETS[id].requiresConfirmation).map((id) => {
      const preset = PRESETS[id];
      const isSwitch = id === "readonly";
      const input = el(doc, "input", {
        type: "checkbox",
        ...isSwitch ? { class: "ekdp-p-switch", role: "switch" } : {},
        onChange: (event) => {
          if (event.target.checked) state.form.presets.add(id);
          else state.form.presets.delete(id);
          void persistFormPrefs();
          notifyPanels();
        }
      });
      const body = el(doc, "div", { class: "ekdp-ps-preset-body" }, [
        el(doc, "div", { class: "ekdp-ps-preset-top" }, [
          el(doc, "span", { class: "ekdp-ps-preset-name", text: preset.label }),
          el(doc, "span", { class: "ekdp-ps-tag is-success", text: "自动放行" })
        ]),
        el(doc, "span", { class: "ekdp-ps-preset-desc", text: preset.summary })
      ]);
      const label = el(doc, "label", {
        class: `ekdp-ps-preset-item${isSwitch ? " is-switch-row" : ""}`,
        "data-ekdp-pass-preset": id
      }, isSwitch ? [body, input] : [input, body]);
      return { id, input, label };
    });
    const autoPresetNodes = presets.map((item) => item.label);
    const durations = DURATION_OPTIONS.map((mins) => ({ mins, button: el(doc, "button", {
      type: "button",
      class: "ekdp-ps-dur-btn",
      text: `${mins} 分钟`,
      onClick: () => {
        state.form.durationMinutes = mins;
        void persistFormPrefs();
        notifyPanels();
      }
    }) }));
    const issueLabel = el(doc, "span", {});
    const issue = el(doc, "button", {
      type: "button",
      class: "ekdp-ps-btn is-primary",
      "data-ekdp-pass-issue-btn": "true",
      onClick: () => void issuePassForCurrentSession()
    }, [svgIcon(doc, KEY_ICON_PATH, 14), issueLabel]);
    const row = (label, value) => el(doc, "div", { class: "ekdp-ps-meta-row" }, [el(doc, "span", { class: "ekdp-ps-meta-label", text: label }), value]);
    const node = el(doc, "section", { class: "ekdp-ps-section" }, [
      el(doc, "p", { class: "ekdp-ps-hint", text: "在这个会话和目录内，选几类操作临时免点允许。当前没有生效中的通行证。" }),
      el(doc, "div", { class: "ekdp-ps-session-card" }, [row("当前会话", sessionLabel), row("绑定目录", cwdLabel)]),
      el(doc, "div", { class: "ekdp-ps-card", "data-ekdp-pass-form": "true" }, [
        el(doc, "p", { class: "ekdp-ps-field-label", text: "可自动放行（只读范围）" }),
        el(doc, "div", { class: "ekdp-ps-preset-list", "data-ekdp-pass-auto-presets": "true" }, autoPresetNodes),
        el(doc, "p", { class: "ekdp-ps-field-label", text: "自定义只读前缀（可选）" }),
        customTextarea,
        feedback,
        el(doc, "p", { class: "ekdp-ps-field-label", text: "通行证有效期" }),
        el(doc, "div", { class: "ekdp-ps-dur-grid" }, durations.map((duration) => duration.button)),
        scope,
        issue
      ])
    ]);
    function update() {
      const meta = sessionMetaCache.get(sessionId);
      sessionLabel.textContent = meta?.title || (sessionId ? `会话 ${sessionId.slice(0, 8)}` : "未选中会话");
      cwdLabel.textContent = meta?.cwd || (state.loadingSession ? "读取中…" : "未检测到工作目录");
      cwdLabel.title = meta?.cwd || "";
      for (const { id, input, label } of presets) {
        input.checked = state.form.presets.has(id);
        label.classList.toggle("is-checked", input.checked);
      }
      for (const { mins, button } of durations) {
        const selected = mins === state.form.durationMinutes;
        button.classList.toggle("is-selected", selected);
        button.setAttribute("aria-pressed", String(selected));
      }
      const { valid, rejected } = state.form.customCheck;
      const readonly = state.form.presets.has("readonly");
      const hasScope = readonly || valid.length > 0;
      const busy = issueInProgress.has(sessionId);
      const error = rejected.map(({ line, reason }) => `「${line}」${reason}`).slice(0, 3).join("；");
      feedback.textContent = editing ? "检查自定义规则…" : error || (valid.length ? `已识别 ${valid.length} 条只读规则` : "");
      feedback.classList.toggle("is-danger", !editing && Boolean(error));
      issue.disabled = storageStatus() !== "ready" || editing || busy || !hasScope || !sessionId || !isAbsolutePath(meta?.cwd) || isRootPath(normalizePath(meta?.cwd));
      issueLabel.textContent = busy ? "签发中…" : `开启临时免确认（${state.form.durationMinutes} 分钟）`;
      scope.textContent = [
        readonly && "文件查看、代码搜索和 Git 只读查询",
        valid.length && `自定义 ${valid.length} 条只读前缀`,
        "其他命令仍需手动确认。"
      ].filter(Boolean).join(" · ");
    }
    return { node, update, dispose: () => clearTimeout(debounceTimer) };
  }
  function renderPanelSurface(element) {
    const doc = element.ownerDocument || document;
    const removeStyle = styleRegistry2.acquire(doc);
    const root = doc.createElement("div");
    root.className = "ekdp-ps-root ekdp-p-root";
    applyThemeToElement(root, ctx.ui?.theme?.());
    element.replaceChildren(root);
    themedRoots.add(root);
    const heading = el(doc, "div", {});
    const notices = el(doc, "div", {});
    const editor = el(doc, "div", {});
    const audit = el(doc, "div", {});
    root.append(heading, el(doc, "div", { class: "ekdp-ps-body" }, [notices, editor, audit]));
    let form;
    let auditLog;
    let auditFilter;
    let auditSession;
    let viewId;
    const draw = () => {
      if (isDisposed() || !root.isConnected) return;
      const now = Date.now();
      const sid = state.currentSessionId;
      const activePass = getActivePass(sid, now);
      const meta = sid ? sessionMetaCache.get(sid) : null;
      const isExpiring = activePass ? activePass.expiresAt - now <= EXPIRING_SOON_MS : false;
      const subtitle = activePass ? `${activePass.sessionTitle} · ${shortWorkdir(activePass.cwd)}` : meta ? `${meta.title}${meta.cwd ? ` · ${shortWorkdir(meta.cwd)}` : ""}` : sid ? `会话 ${sid.slice(0, 8)}` : "未选中会话";
      const head = el(doc, "header", { class: "ekdp-ps-head" }, [
        el(doc, "div", { class: "ekdp-ps-head-left" }, [
          el(doc, "span", {
            class: `ekdp-ps-head-icon${activePass ? isExpiring ? " is-expiring" : " is-active" : ""}`
          }, [svgIcon(doc, KEY_ICON_PATH, 14)]),
          el(doc, "div", { class: "ekdp-ps-head-text" }, [
            el(doc, "h2", { class: "ekdp-ps-title", text: "临时免确认" }),
            el(doc, "p", { class: "ekdp-ps-subtitle", title: meta?.cwd || activePass?.cwd || "", text: subtitle })
          ])
        ]),
        el(doc, "button", {
          type: "button",
          class: "ekdp-ps-icon-btn",
          title: "刷新当前对话信息并检查待确认命令",
          "aria-label": "刷新",
          disabled: !sid || state.loadingSession,
          onClick: () => {
            if (!sid) return;
            void fetchSessionMeta(sid, { silent: false }).then((res) => {
              if (!isDisposed() && passes.has(sid)) {
                void checkSessionApprovals(sid, res?.view || null);
              }
            });
          }
        }, [svgIcon(doc, REFRESH_ICON_PATH, 14)])
      ]);
      const bodyChildren = [];
      for (const pending of pendingRevocations.values()) {
        if (pending.tombstone.sessionId !== sid || !pending.failed) continue;
        bodyChildren.push(
          el(doc, "div", { class: "ekdp-ps-notice is-danger" }, [
            el(doc, "span", { text: "关闭未同步" }),
            el(doc, "button", {
              type: "button",
              class: "ekdp-ps-btn is-xs is-danger",
              text: "重试同步",
              disabled: pending.syncing,
              onClick: () => {
                void syncRevocation(pending);
                notifyAllUI();
              }
            })
          ])
        );
      }
      if (state.notice) {
        bodyChildren.push(
          el(doc, "div", { class: `ekdp-ps-notice is-${state.noticeTone}` }, [
            el(doc, "span", { text: state.notice }),
            el(doc, "button", {
              type: "button",
              class: "ekdp-ps-icon-btn",
              "aria-label": "关闭提示",
              onClick: () => {
                state.notice = "";
                notifyPanels();
              }
            }, [svgIcon(doc, CLOSE_ICON_PATH, 12)])
          ])
        );
      }
      if (state.sessionError) {
        bodyChildren.push(
          el(doc, "div", { class: "ekdp-ps-notice is-danger" }, [
            el(doc, "span", { text: state.sessionError })
          ])
        );
      }
      if (storageStatus() !== "ready" || storeUncertain()) {
        const text = storageStatus() === "unsupported" ? `${state.legacyPass ? "检测到旧版通行证。" : ""}当前版本暂不支持免确认，请更新应用，暂在聊天中手动确认。` : "无法确认当前状态，已暂停免确认。请刷新重试，或在聊天中手动确认。";
        bodyChildren.push(el(doc, "div", { class: "ekdp-ps-notice is-danger", role: "status", text }));
      }
      heading.replaceChildren(head);
      notices.replaceChildren(...bodyChildren);
      const nextView = activePass?.passId || `form:${sid}`;
      if (viewId !== nextView) {
        viewId = nextView;
        form?.dispose();
        form = null;
        countdownViews.delete(root);
        if (activePass) {
          const hero = renderActiveHero(doc, activePass, now);
          editor.replaceChildren(hero);
          const timer = hero.querySelector("[data-ekdp-pass-hero-timer]");
          const badge = hero.querySelector("[data-ekdp-pass-hero-badge]");
          const progress = hero.querySelector("[data-ekdp-pass-progress]");
          const track = hero.querySelector("[data-ekdp-pass-progress-track]");
          const approved = hero.querySelector("[data-ekdp-pass-approved]");
          const blocked = hero.querySelector("[data-ekdp-pass-blocked]");
          countdownViews.set(root, (pass, nowMs) => {
            const remaining = Math.max(0, pass.expiresAt - nowMs);
            const expiring = remaining <= EXPIRING_SOON_MS;
            const pct = Math.min(100, remaining / Math.max(1e3, pass.expiresAt - pass.issuedAt) * 100);
            if (timer) timer.textContent = formatRemaining(remaining);
            if (progress) progress.style.width = `${pct.toFixed(1)}%`;
            track?.setAttribute("aria-valuenow", String(Math.round(pct)));
            hero.classList.toggle("is-expiring", expiring);
            if (badge) {
              badge.textContent = expiring ? "即将到期" : "当前会话生效中";
              badge.classList.toggle("is-warning", expiring);
              badge.classList.toggle("is-success", !expiring);
            }
            if (approved) approved.textContent = `${pass.approvedCount} 次`;
            if (blocked) {
              blocked.textContent = `${pass.blockedCount} 次`;
              blocked.classList.toggle("is-warning", pass.blockedCount > 0);
            }
          });
        } else {
          form = renderIssueForm(doc, sid);
          editor.replaceChildren(form.node);
        }
      }
      form?.update();
      if (activePass) countdownViews.get(root)?.(activePass, now);
      if (auditLog !== state.auditLog || auditFilter !== state.auditFilter || auditSession !== sid) {
        auditLog = state.auditLog;
        auditFilter = state.auditFilter;
        auditSession = sid;
        audit.replaceChildren(renderAuditSection(doc, { state, clearAuditLog, notifyPanels }));
      }
    };
    panelRenderers.add(draw);
    draw();
    if (state.currentSessionId && !sessionMetaCache.has(state.currentSessionId)) {
      void fetchSessionMeta(state.currentSessionId, { silent: false });
    }
    return () => {
      panelRenderers.delete(draw);
      themedRoots.delete(root);
      countdownViews.delete(root);
      form?.dispose();
      root.remove();
      removeStyle();
    };
  }
  return renderPanelSurface;
}

// plugins/pass-src/src/state/controller.js
var PLUGIN_ID = "kimicode-plus.pass";
var COMMAND_OPEN = "kimicode-plus.pass.open";
var COMMAND_REVOKE = "kimicode-plus.pass.revoke";
var passIssueNonce = 0;
function makeUniquePassId(sessionId, issuedAt) {
  passIssueNonce += 1;
  const rand = (globalThis.crypto?.randomUUID?.() || `${Math.random().toString(36).slice(2, 10)}${passIssueNonce.toString(36)}`).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 12);
  return `${sessionId}:${issuedAt}:${rand}`;
}
async function activate(ctx) {
  let disposed = false;
  const cleanupHandles = [];
  const activeTimeouts = /* @__PURE__ */ new Set();
  const themedRoots = /* @__PURE__ */ new Set();
  const panelRenderers = /* @__PURE__ */ new Set();
  const toolbarRenderers = /* @__PURE__ */ new Set();
  const styleRegistry2 = createStyleRegistry();
  let panelHandle = null;
  let tickTimer = null;
  let safetyPollTimer = null;
  let sessionMetaSeq = 0;
  let storageCAS = "unknown";
  const uncertainStore = /* @__PURE__ */ new Set();
  const passes = /* @__PURE__ */ new Map();
  const countdownViews = /* @__PURE__ */ new Map();
  const issueInProgress = /* @__PURE__ */ new Set();
  const unverifiedGuards = /* @__PURE__ */ new Map();
  const pendingRevocations = /* @__PURE__ */ new Map();
  const sessionMetaCache = /* @__PURE__ */ new Map();
  const inFlightApprovals = /* @__PURE__ */ new Set();
  const approvedInteractions = /* @__PURE__ */ new Set();
  const uncertainApprovals = /* @__PURE__ */ new Set();
  const blockedInteractions = /* @__PURE__ */ new Set();
  const checkingSessions = /* @__PURE__ */ new Set();
  const pendingRecheckSessions = /* @__PURE__ */ new Set();
  let storageWriteChain = Promise.resolve();
  function enqueueStorageWrite(label, writeFn) {
    const run = storageWriteChain.then(writeFn).then(() => ({ ok: true, label })).catch((cause) => ({
      ok: false,
      label,
      error: cause
    }));
    storageWriteChain = run.then(() => {
    });
    return run;
  }
  const state = {
    currentSessionId: "",
    loadingSession: false,
    sessionError: "",
    notice: "",
    noticeTone: "neutral",
    auditLog: [],
    auditFilter: "all",
    form: {
      presets: /* @__PURE__ */ new Set(["tests", "readonly"]),
      customCheck: sanitizeCustomPrefixes(""),
      durationMinutes: DEFAULT_DURATION_MINUTES,
      customText: ""
    }
  };
  function refreshCustomCheck(cwd = sessionMetaCache.get(state.currentSessionId)?.cwd || "") {
    state.form.customCheck = sanitizeCustomPrefixes(state.form.customText, cwd ? { windows: isWindowsPath(cwd) } : {});
  }
  function trackCleanup(handle) {
    if (handle) cleanupHandles.push(handle);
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
  function getActiveSessionId(eventDetail) {
    const fromEvent = typeof eventDetail === "string" ? eventDetail.trim() : eventDetail && typeof eventDetail === "object" ? firstNonEmptyString(eventDetail.sessionId, eventDetail.id) : "";
    const fromCtx = firstNonEmptyString(
      typeof ctx?.activeSessionId === "function" ? ctx.activeSessionId() : "",
      typeof ctx?.sessions?.activeId === "function" ? ctx.sessions.activeId() : ""
    );
    return fromEvent || fromCtx;
  }
  function getActivePass(sessionId, nowMs = Date.now()) {
    const pass = passes.get(sessionId);
    return storageCAS === "ready" && pass && nowMs < pass.expiresAt && !pendingRevocations.has(pass.passId) ? pass : null;
  }
  function reconcileLocalRevocations() {
    let changed = false;
    for (const tombstone of readRevocationTombstones().values()) {
      if (pendingRevocations.has(tombstone.passId)) continue;
      queueRevocationRetry(trackRevocation(tombstone));
      changed = true;
    }
    if (changed) notifyAllUI();
  }
  async function verifySharedRevocation(pass) {
    const tombstone = await readSharedRevocation(ctx.storage, pass);
    if (disposed) return false;
    reconcileLocalRevocations();
    if (tombstone) {
      if (!pendingRevocations.has(tombstone.passId)) queueRevocationRetry(trackRevocation(tombstone));
      notifyAllUI();
    }
    return !tombstone && !pendingRevocations.has(pass.passId);
  }
  function markStoreUncertain(pass) {
    if (uncertainStore.has(pass.passId)) return;
    uncertainStore.add(pass.passId);
    notifyAllUI();
  }
  async function reconcileSharedGuard(pass) {
    try {
      const guard = await ctx.storage.get(passGuardStorageKey(pass.sessionId));
      if (disposed || !await verifySharedRevocation(pass)) return false;
      if (uncertainStore.delete(pass.passId)) notifyAllUI();
      if (guard?.passId === pass.passId && guard.allowedRoot === pass.cwd && isActiveGuard(guard)) return true;
      if (passes.get(pass.sessionId)?.passId === pass.passId) {
        passes.delete(pass.sessionId);
        syncActiveTimers();
        if (pass.sessionId === state.currentSessionId) {
          state.notice = "共享通行证已撤销、到期或被其他窗口替换，请在聊天中手动确认。";
          state.noticeTone = "warning";
        }
        notifyAllUI();
      }
      return false;
    } catch (cause) {
      if (!disposed) markStoreUncertain(pass);
      return false;
    }
  }
  function trackRevocation(tombstone, { failed = true } = {}) {
    const { passId, sessionId } = tombstone;
    uncertainStore.delete(passId);
    if (passes.get(sessionId)?.passId === passId) {
      passes.delete(sessionId);
      syncActiveTimers();
    }
    let pending = pendingRevocations.get(passId);
    if (!pending) {
      unverifiedGuards.delete(passGuardStorageKey(sessionId));
      pending = { tombstone, retryDelayMs: 1e3, timer: null, syncing: false, failed: Boolean(failed) };
      pendingRevocations.set(passId, pending);
    } else if (failed) {
      pending.failed = true;
    }
    return pending;
  }
  function queueRevocationRetry(pending) {
    if (storageCAS !== "ready" || pending.timer !== null || pending.syncing) return;
    pending.timer = scheduleTimeout(() => void syncRevocation(pending), pending.retryDelayMs);
    pending.retryDelayMs = Math.min(pending.retryDelayMs * 2, 3e4);
  }
  async function syncRevocation(pending) {
    if (disposed || pending.syncing) return null;
    if (pending.timer !== null) {
      clearTimeout(pending.timer);
      activeTimeouts.delete(pending.timer);
      pending.timer = null;
    }
    pending.syncing = true;
    try {
      await revokeGuard(ctx.storage, pending.tombstone);
      void removeSharedRevocation(ctx.storage, pending.tombstone).catch(() => {
      });
      persistRevocationTombstone(pending.tombstone, true);
      pendingRevocations.delete(pending.tombstone.passId);
      return { ok: true };
    } catch (error) {
      pending.failed = true;
      try {
        await persistSharedRevocation(ctx.storage, pending.tombstone);
      } catch (writeError) {
        ctx.log?.("warn", `写入共享撤销记录失败：${errorText(writeError)}`);
      }
      return { ok: false, error };
    } finally {
      pending.syncing = false;
      if (!disposed && pendingRevocations.has(pending.tombstone.passId)) queueRevocationRetry(pending);
      if (!disposed) notifyAllUI();
    }
  }
  async function incrementPassCount(pass, field) {
    pass[field] += 1;
    try {
      await updateGuard(ctx.storage, pass, (current) => isActiveGuard(current) ? {
        ...current,
        sessionTitle: pass.sessionTitle,
        [field]: (Number(current[field]) || 0) + 1
      } : null);
    } catch (cause) {
      ctx.log?.("warn", `更新通行证计数失败：${errorText(cause)}`);
    } finally {
      if (!disposed) reconcileLocalRevocations();
    }
  }
  async function persistAuditLog() {
    if (!ctx?.storage?.set || disposed) {
      return { ok: false, error: new Error("宿主存储不可用或插件已停用") };
    }
    const result = await enqueueStorageWrite("audit", () => ctx.storage.set(STORAGE_AUDIT_LOG, state.auditLog));
    return result.ok ? { ok: true } : { ok: false, error: result.error };
  }
  async function persistFormPrefs() {
    if (!ctx?.storage?.set || disposed) return { ok: false, error: new Error("宿主存储不可用") };
    if (utf8ByteLength(state.form.customText) > MAX_CUSTOM_INPUT_BYTES) return { ok: false, error: new Error("自定义规则超出字节上限") };
    const result = await enqueueStorageWrite("formPrefs", () => ctx.storage.set(STORAGE_FORM_PREFS, {
      presets: Array.from(state.form.presets),
      durationMinutes: state.form.durationMinutes,
      customText: state.form.customText
    }));
    return result.ok ? { ok: true } : { ok: false, error: result.error };
  }
  function appendAudit(entry) {
    const record = {
      id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      at: Date.now(),
      sessionId: entry.sessionId || "",
      sessionTitle: entry.sessionTitle || "",
      interactionId: entry.interactionId || "",
      outcome: entry.outcome || "blocked",
      toolName: entry.toolName || "",
      command: entry.command || "",
      targetCwd: entry.targetCwd || "",
      rule: entry.rule || "",
      code: entry.code || "",
      reason: entry.reason || ""
    };
    state.auditLog = [record, ...state.auditLog].slice(0, MAX_AUDIT_ENTRIES);
    while (utf8ByteLength(JSON.stringify(state.auditLog)) > 28 * 1024) state.auditLog.pop();
    persistAuditLog();
  }
  function setNotice(text, tone = "neutral") {
    state.notice = text;
    state.noticeTone = tone;
    notifyAllUI();
  }
  function notifyPanels() {
    if (disposed) return;
    for (const draw of panelRenderers) {
      try {
        draw();
      } catch (cause) {
        ctx.log?.("warn", `刷新通行证面板失败：${errorText(cause)}`);
      }
    }
  }
  function notifyToolbars() {
    if (disposed) return;
    for (const draw of toolbarRenderers) {
      try {
        draw();
      } catch (cause) {
        ctx.log?.("warn", `刷新工具栏徽章失败：${errorText(cause)}`);
      }
    }
  }
  function notifyAllUI() {
    notifyToolbars();
    notifyPanels();
  }
  function applyThemeAll(theme) {
    if (disposed) return;
    for (const root of themedRoots) {
      applyThemeToElement(root, theme);
    }
  }
  function stopActiveTimers() {
    if (tickTimer !== null) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
    if (safetyPollTimer !== null) {
      clearInterval(safetyPollTimer);
      safetyPollTimer = null;
    }
  }
  function syncActiveTimers() {
    if (disposed || passes.size === 0 && unverifiedGuards.size === 0) {
      stopActiveTimers();
      return;
    }
    if (tickTimer === null) {
      tickTimer = setInterval(onCountdownTick, 1e3);
    }
    if (safetyPollTimer === null) {
      safetyPollTimer = setInterval(() => {
        if (disposed) return;
        const now = Date.now();
        if (pruneExpiredPasses(now)) notifyAllUI();
        reconcileLocalRevocations();
        for (const [key, pass] of unverifiedGuards) {
          if (now >= pass.expiresAt) {
            unverifiedGuards.delete(key);
            uncertainStore.delete(pass.passId);
          } else void restoreGuard(key);
        }
        for (const sid of Array.from(passes.keys())) {
          void checkSessionApprovals(sid);
        }
        syncActiveTimers();
      }, SAFETY_POLL_MS);
    }
  }
  function expirePass(sessionId, pass) {
    if (!passes.has(sessionId)) return;
    passes.delete(sessionId);
    uncertainStore.delete(pass.passId);
    void revokeGuard(ctx.storage, pass).catch((cause) => {
      ctx.log?.("warn", `同步通行证到期状态失败：${errorText(cause)}`);
    });
    appendAudit({
      sessionId,
      sessionTitle: pass.sessionTitle,
      outcome: "expired",
      targetCwd: pass.cwd,
      code: "EXPIRED",
      reason: `通行证到期已自动作废（累计自动放行 ${pass.approvedCount} 次，拦截 ${pass.blockedCount} 次）`
    });
    if (sessionId === state.currentSessionId) {
      state.notice = "当前会话通行证已到期并自动作废。";
      state.noticeTone = "warning";
    }
  }
  function pruneExpiredPasses(nowMs = Date.now()) {
    let changed = false;
    for (const [sid, pass] of Array.from(passes.entries())) {
      if (nowMs >= pass.expiresAt) {
        expirePass(sid, pass);
        changed = true;
      }
    }
    if (changed) syncActiveTimers();
    return changed;
  }
  function updateLiveCountdowns(nowMs) {
    const pass = getActivePass(state.currentSessionId, nowMs);
    if (!pass) return;
    for (const [root, update] of countdownViews) {
      if (!root.isConnected || root.closest?.("[hidden]")) continue;
      const hidden = root.ownerDocument.visibilityState === "hidden";
      if (!hidden || Math.floor(nowMs / 1e3) % 15 === 0) update(pass, nowMs);
    }
  }
  function onCountdownTick() {
    if (disposed) return;
    const now = Date.now();
    if (pruneExpiredPasses(now)) notifyAllUI();
    else updateLiveCountdowns(now);
  }
  async function fetchSessionMeta(sessionId, { silent = false } = {}) {
    if (disposed || !sessionId) return null;
    const seq = ++sessionMetaSeq;
    if (!silent) {
      state.loadingSession = true;
      state.sessionError = "";
      notifyPanels();
    }
    try {
      const view = await ctx.core.request("sessions.view", { id: sessionId });
      if (disposed) return null;
      const sess = view?.session && typeof view.session === "object" ? view.session : {};
      const meta = {
        id: sessionId,
        title: firstNonEmptyString(sess.title, sess.name) || `会话 ${sessionId.slice(0, 8)}`,
        cwd: firstNonEmptyRawString(sess.cwd, sess.workspace, sess.workdir),
        updatedAt: Date.now()
      };
      sessionMetaCache.set(sessionId, meta);
      if (sessionId === state.currentSessionId) refreshCustomCheck(meta.cwd);
      if (seq === sessionMetaSeq && sessionId === state.currentSessionId) {
        state.loadingSession = false;
        state.sessionError = "";
      }
      notifyAllUI();
      return { meta, view };
    } catch (cause) {
      if (disposed) return null;
      if (seq === sessionMetaSeq && sessionId === state.currentSessionId) {
        state.loadingSession = false;
        state.sessionError = `读取当前会话信息失败：${errorText(cause)}`;
        notifyPanels();
      }
      return null;
    }
  }
  async function checkSessionApprovals(sessionId, preloadedView = null) {
    if (disposed || !sessionId) return;
    reconcileLocalRevocations();
    const pass = getActivePass(sessionId, Date.now());
    if (!pass) return;
    if (checkingSessions.has(sessionId)) {
      pendingRecheckSessions.add(sessionId);
      return;
    }
    checkingSessions.add(sessionId);
    try {
      if (!await reconcileSharedGuard(pass)) return;
      const view = preloadedView || await ctx.core.request("sessions.view", { id: sessionId });
      if (disposed) return;
      const freshPass = getActivePass(sessionId, Date.now());
      if (!freshPass) return;
      const sessObj = view?.session && typeof view.session === "object" ? view.session : {};
      const meta = {
        id: sessionId,
        title: firstNonEmptyString(sessObj.title, sessObj.name, freshPass.sessionTitle) || `会话 ${sessionId.slice(0, 8)}`,
        cwd: firstNonEmptyRawString(sessObj.cwd, freshPass.cwd),
        updatedAt: Date.now()
      };
      sessionMetaCache.set(sessionId, meta);
      if (sessionId === state.currentSessionId) refreshCustomCheck(meta.cwd);
      if (meta.title && freshPass.sessionTitle !== meta.title) {
        freshPass.sessionTitle = meta.title;
      }
      const pendingList = extractPendingApprovals(view, meta);
      const liveIds = new Set(pendingList.map((item) => `${sessionId}:${item.interactionId}`));
      for (const key of Array.from(approvedInteractions)) {
        if (key.startsWith(`${sessionId}:`) && !liveIds.has(key)) {
          approvedInteractions.delete(key);
        }
      }
      for (const key of Array.from(uncertainApprovals)) {
        if (key.startsWith(`${sessionId}:`) && !liveIds.has(key)) {
          uncertainApprovals.delete(key);
        }
      }
      for (const candidate of pendingList) {
        if (disposed) return;
        const stillValidPass = getActivePass(sessionId, Date.now());
        if (!stillValidPass) return;
        const approvalKey = `${sessionId}:${candidate.interactionId}`;
        if (inFlightApprovals.has(approvalKey) || approvedInteractions.has(approvalKey) || uncertainApprovals.has(approvalKey)) {
          continue;
        }
        const verdict = evaluateApproval(candidate, stillValidPass, Date.now());
        const extracted = verdict.allowed ? extractCandidatePaths(candidate, stillValidPass.cwd) : null;
        if (!verdict.allowed || extracted?.truncated) {
          const blockKey = `${approvalKey}:${stillValidPass.issuedAt}`;
          if (!blockedInteractions.has(blockKey)) {
            blockedInteractions.add(blockKey);
            void incrementPassCount(stillValidPass, "blockedCount");
            appendAudit({
              sessionId,
              sessionTitle: stillValidPass.sessionTitle,
              interactionId: candidate.interactionId,
              outcome: "blocked",
              toolName: verdict.toolName || candidate.toolName,
              command: verdict.command || candidate.command,
              targetCwd: verdict.targetCwd || candidate.targetCwd,
              code: !verdict.allowed ? verdict.code : "PASS_PATH_TRUNCATED",
              reason: !verdict.allowed ? `安全拦截（已交回人工审批）：${verdict.reason}` : "安全拦截（已交回人工审批）：候选路径超长或数量超过上限（32），无法完成完整路径安全校验。"
            });
            notifyAllUI();
          }
          continue;
        }
        inFlightApprovals.add(approvalKey);
        try {
          if (disposed) return;
          const recheckPass = getActivePass(sessionId, Date.now());
          if (!recheckPass || recheckPass.passId !== stillValidPass.passId || Date.now() >= recheckPass.expiresAt) return;
          if (!await reconcileSharedGuard(recheckPass)) return;
          if (disposed || getActivePass(sessionId)?.passId !== recheckPass.passId) return;
          await requestApprove(ctx, sessionId, candidate.interactionId, recheckPass, extracted);
          if (disposed) return;
          approvedInteractions.add(approvalKey);
          void incrementPassCount(recheckPass, "approvedCount");
          appendAudit({
            sessionId,
            sessionTitle: recheckPass.sessionTitle,
            interactionId: candidate.interactionId,
            outcome: "approved",
            toolName: verdict.toolName,
            command: verdict.command,
            targetCwd: verdict.targetCwd,
            rule: verdict.matchedRule,
            code: verdict.code,
            reason: passes.has(sessionId) ? `自动放行：${verdict.reason}` : `自动放行：${verdict.reason}（审批在撤销前已提交并生效）`
          });
          notifyAllUI();
        } catch (cause) {
          if (disposed) return;
          const errCode = firstNonEmptyString(cause?.code, cause?.data?.code);
          const errStatus = Number(cause?.status || cause?.statusCode || 0);
          if (errCode === "APPROVAL_OUTCOME_UNKNOWN" || errStatus === 504) {
            uncertainApprovals.add(approvalKey);
            appendAudit({
              sessionId,
              sessionTitle: stillValidPass.sessionTitle,
              interactionId: candidate.interactionId,
              outcome: "error",
              toolName: verdict.toolName,
              command: verdict.command,
              targetCwd: verdict.targetCwd,
              rule: verdict.matchedRule,
              code: "APPROVAL_OUTCOME_UNKNOWN",
              reason: `审批提交结果未知（504）：已锁定该交互不再重复自动放行，请先复核官方交互状态（${errorText(cause)}）。`
            });
          } else if (errCode === "PASS_REVOKED") {
            const currentLocal = passes.get(sessionId);
            if (currentLocal && currentLocal.passId === stillValidPass.passId) {
              passes.delete(sessionId);
              if (passes.size === 0) stopActiveTimers();
            }
            appendAudit({
              sessionId,
              sessionTitle: stillValidPass.sessionTitle,
              interactionId: candidate.interactionId,
              outcome: "blocked",
              toolName: verdict.toolName,
              command: verdict.command,
              targetCwd: verdict.targetCwd,
              rule: verdict.matchedRule,
              code: "PASS_REVOKED",
              reason: `宿主拒绝自动放行（通行证已撤销、过期或未激活）：${errorText(cause)}`
            });
          } else if (errCode === "CONFIRMATION_STALE") {
            appendAudit({
              sessionId,
              sessionTitle: stillValidPass.sessionTitle,
              interactionId: candidate.interactionId,
              outcome: "blocked",
              toolName: verdict.toolName,
              command: verdict.command,
              targetCwd: verdict.targetCwd,
              rule: verdict.matchedRule,
              code: errCode,
              reason: `账号切换或上下文刷新期间暂缓自动放行（${errorText(cause)}），稍后将重新核对。`
            });
          } else if (errCode === "APPROVAL_EXPIRED" || errStatus === 409) {
            uncertainApprovals.add(approvalKey);
            appendAudit({
              sessionId,
              sessionTitle: stillValidPass.sessionTitle,
              interactionId: candidate.interactionId,
              outcome: "blocked",
              toolName: verdict.toolName,
              command: verdict.command,
              targetCwd: verdict.targetCwd,
              rule: verdict.matchedRule,
              code: errCode || "APPROVAL_EXPIRED",
              reason: `审批已过期或已被处理（409）：已停止对该交互重复自动放行（${errorText(cause)}）。`
            });
          } else {
            if (errStatus === 401 || errStatus === 403) uncertainApprovals.add(approvalKey);
            appendAudit({
              sessionId,
              sessionTitle: stillValidPass.sessionTitle,
              interactionId: candidate.interactionId,
              outcome: "error",
              toolName: verdict.toolName,
              command: verdict.command,
              targetCwd: verdict.targetCwd,
              rule: verdict.matchedRule,
              code: errCode || "APPROVE_RPC_ERROR",
              reason: errCode === "PASS_PATH_ESCAPE" ? `宿主检测到越界路径，请手动确认（${errorText(cause)}）。` : errStatus === 401 || errStatus === 403 ? `审批权限不足，请在聊天中手动确认（${errorText(cause)}）。` : `自动放行提交失败（请手动审批）：${errorText(cause)}`
            });
          }
          notifyAllUI();
        } finally {
          inFlightApprovals.delete(approvalKey);
        }
      }
    } catch (cause) {
      ctx.log?.("warn", `检查会话 ${sessionId} 待审批交互失败：${errorText(cause)}`);
    } finally {
      checkingSessions.delete(sessionId);
      if (!disposed && pendingRecheckSessions.has(sessionId)) {
        pendingRecheckSessions.delete(sessionId);
        if (passes.has(sessionId)) {
          scheduleTimeout(() => void checkSessionApprovals(sessionId), 150);
        }
      }
    }
  }
  async function issuePassForCurrentSession() {
    if (disposed) return;
    const sessionId = state.currentSessionId || getActiveSessionId();
    if (!sessionId) {
      setNotice("请先打开或选中一个会话后再签发通行证。", "warning");
      return;
    }
    if (storageCAS !== "ready" || issueInProgress.has(sessionId)) return;
    issueInProgress.add(sessionId);
    try {
      await issueForSession(sessionId);
    } finally {
      issueInProgress.delete(sessionId);
      notifyPanels();
    }
  }
  async function issueForSession(sessionId) {
    let meta = sessionMetaCache.get(sessionId);
    let preloadedView = null;
    if (!meta || !meta.cwd) {
      const fetched = await fetchSessionMeta(sessionId, { silent: false });
      if (disposed) return;
      meta = fetched?.meta || sessionMetaCache.get(sessionId);
      preloadedView = fetched?.view || null;
    }
    const cwd = firstNonEmptyRawString(meta?.cwd);
    if (!cwd || !isAbsolutePath(cwd) || isRootPath(normalizePath(cwd))) {
      setNotice("当前会话未绑定有效工作目录（或为系统根目录），为保障路径安全无法签发通行证。", "danger");
      return;
    }
    if (sessionId !== state.currentSessionId) return;
    const selectedPresets = PRESET_ORDER.filter((id) => state.form.presets.has(id) && !PRESETS[id].requiresConfirmation);
    const customCheck = sanitizeCustomPrefixes(state.form.customText, { windows: isWindowsPath(cwd) });
    if (!selectedPresets.includes("readonly") && customCheck.valid.length === 0) {
      setNotice("请至少勾选一个安全预设规则，或填写至少一条合法的自定义安全前缀。", "warning");
      return;
    }
    const durationMinutes = DURATION_OPTIONS.includes(state.form.durationMinutes) ? state.form.durationMinutes : DEFAULT_DURATION_MINUTES;
    const now = Date.now();
    const pass = {
      passId: makeUniquePassId(sessionId, now),
      sessionId,
      sessionTitle: meta?.title || `会话 ${sessionId.slice(0, 8)}`,
      cwd,
      issuedAt: now,
      expiresAt: now + durationMinutes * 60 * 1e3,
      durationMinutes,
      presets: selectedPresets,
      customPrefixes: customCheck.valid,
      approvedCount: 0,
      blockedCount: 0
    };
    const key = passGuardStorageKey(sessionId);
    try {
      const current = await ctx.storage.get(key);
      if (disposed) return;
      if (isActiveGuard(current)) {
        throw new Error("该会话已存在有效通行证，请先撤销现有通行证后再签发");
      }
      let result;
      try {
        result = await ctx.storage.compareAndSet(key, current, serializePass(pass));
      } catch (cause) {
        const stored = await ctx.storage.get(key).catch(() => void 0);
        if (stored?.passId !== pass.passId || !isActiveGuard(stored)) throw cause;
        result = { swapped: true };
      }
      if (!result.swapped) throw new Error("其他窗口已更新该会话通行证，请刷新后重试");
      if (disposed) {
        await revokeGuard(ctx.storage, pass);
        return;
      }
    } catch (cause) {
      if (!disposed) setNotice(`签发通行证失败：${errorText(cause)}。`, "danger");
      return;
    }
    compilePassRules(pass);
    passes.set(sessionId, pass);
    void persistFormPrefs();
    const autoLabels = [
      ...selectedPresets.filter((id) => PRESETS[id] && !PRESETS[id].requiresConfirmation).map((id) => PRESETS[id].label),
      ...customCheck.valid.length > 0 ? [`自定义 ${customCheck.valid.length} 条`] : []
    ];
    const ruleSummary = `自动放行：${autoLabels.join("、")}`;
    appendAudit({
      sessionId,
      sessionTitle: pass.sessionTitle,
      outcome: "issued",
      targetCwd: cwd,
      code: "ISSUED",
      reason: `已签发 ${durationMinutes} 分钟临时通行证（规则：${ruleSummary}；到期：${formatClock(pass.expiresAt)}）`
    });
    const rejectedHint = customCheck.rejected.length > 0 ? `（已自动忽略 ${customCheck.rejected.length} 条不安全自定义前缀）` : "";
    state.notice = `已为当前会话签发 ${durationMinutes} 分钟限时通行证${rejectedHint}。`;
    state.noticeTone = "success";
    syncActiveTimers();
    notifyAllUI();
    void checkSessionApprovals(sessionId, preloadedView);
  }
  async function revokePass(targetSessionId, reasonText = "用户手动撤销当前会话通行证") {
    const sid = firstNonEmptyString(targetSessionId, state.currentSessionId, getActiveSessionId());
    if (!sid) {
      setNotice("当前没有选中的会话。", "neutral");
      return false;
    }
    const target = passes.get(sid);
    if (!target) {
      const pending2 = [...pendingRevocations.values()].find((entry) => entry.tombstone.sessionId === sid);
      if (pending2) return (await syncRevocation(pending2))?.ok === true;
      setNotice("当前会话没有生效中的通行证。", "neutral");
      return false;
    }
    const tombstone = readRevocationTombstones().get(target.passId) || {
      sessionId: sid,
      passId: target.passId,
      revokedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    persistRevocationTombstone(tombstone);
    const pending = trackRevocation(tombstone, { failed: false });
    const sync = syncRevocation(pending);
    notifyAllUI();
    const result = await sync;
    if (!result || disposed) return false;
    if (result.ok) {
      appendAudit({
        sessionId: sid,
        sessionTitle: target.sessionTitle,
        outcome: "revoked",
        targetCwd: target.cwd,
        code: "REVOKED",
        reason: `${reasonText}（本次共放行 ${target.approvedCount} 次，拦截 ${target.blockedCount} 次）`
      });
      setNotice("已立即撤销当前会话通行证，后续审批将恢复人工确认。", "neutral");
    } else {
      appendAudit({
        sessionId: sid,
        sessionTitle: target.sessionTitle,
        outcome: "error",
        code: "REVOKE_SYNC_FAILED",
        reason: `共享守卫撤销写回失败：${errorText(result.error)}`
      });
      notifyAllUI();
    }
    return result.ok;
  }
  function clearAuditLog() {
    state.auditLog = [];
    void persistAuditLog();
    setNotice("已清空审计日志。", "neutral");
  }
  function openPanel() {
    if (disposed) return;
    const sid = getActiveSessionId();
    if (sid && sid !== state.currentSessionId) {
      state.currentSessionId = sid;
      refreshCustomCheck();
    }
    panelHandle?.open?.();
    notifyAllUI();
    if (state.currentSessionId) {
      void fetchSessionMeta(state.currentSessionId, { silent: Boolean(sessionMetaCache.get(state.currentSessionId)) });
    }
  }
  function handleActiveSessionChange(event) {
    if (disposed) return;
    const nextId = getActiveSessionId(event?.detail);
    if (nextId === state.currentSessionId) return;
    state.currentSessionId = nextId;
    refreshCustomCheck();
    state.sessionError = "";
    state.notice = "";
    notifyAllUI();
    if (nextId && (panelRenderers.size > 0 || passes.has(nextId))) {
      void fetchSessionMeta(nextId, { silent: Boolean(sessionMetaCache.get(nextId)) });
    }
  }
  const renderToolbarWidget = createToolbar({
    ctx,
    state,
    styleRegistry: styleRegistry2,
    themedRoots,
    countdownViews,
    toolbarRenderers,
    isDisposed: () => disposed,
    getActivePass,
    openPanel,
    revokePass
  });
  const renderPanelSurface = createPanel({
    ctx,
    state,
    styleRegistry: styleRegistry2,
    themedRoots,
    countdownViews,
    panelRenderers,
    isDisposed: () => disposed,
    storageStatus: () => storageCAS,
    storeUncertain: () => uncertainStore.size > 0,
    issueInProgress,
    getActivePass,
    openPanel,
    revokePass,
    sessionMetaCache,
    issuePassForCurrentSession,
    notifyPanels,
    persistFormPrefs,
    passes,
    fetchSessionMeta,
    checkSessionApprovals,
    pendingRevocations,
    syncRevocation,
    notifyAllUI,
    clearAuditLog
  });
  async function restorePersistedState() {
    if (!ctx?.storage?.get) return;
    const [savedAudit, savedPrefs] = await Promise.all([
      ctx.storage.get(STORAGE_AUDIT_LOG).catch(() => void 0),
      ctx.storage.get(STORAGE_FORM_PREFS).catch(() => void 0)
    ]);
    if (disposed) return;
    state.auditLog = normalizeAuditList(savedAudit);
    if (Array.isArray(savedPrefs?.presets)) {
      state.form.presets = new Set(savedPrefs.presets.filter((id) => PRESETS[id] && !PRESETS[id].requiresConfirmation));
    }
    if (DURATION_OPTIONS.includes(Number(savedPrefs?.durationMinutes))) {
      state.form.durationMinutes = Number(savedPrefs.durationMinutes);
    }
    if (typeof savedPrefs?.customText === "string") state.form.customText = savedPrefs.customText;
    refreshCustomCheck();
    try {
      await restoreGuardPrefix(PASS_STORAGE_PREFIX);
    } catch (cause) {
      ctx.log?.("warn", `恢复通行证持久化状态失败：${errorText(cause)}`);
    }
  }
  async function restoreGuardPrefix(prefix) {
    const keys = await ctx.storage.list(prefix);
    if (keys.length === 500) {
      if (keys.includes(prefix)) await restoreGuard(prefix);
      for (const char of "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()%") {
        if (disposed) return;
        await restoreGuardPrefix(prefix + char);
      }
      return;
    }
    for (const key of keys) {
      if (disposed) return;
      await restoreGuard(key);
    }
  }
  async function restoreGuard(key) {
    try {
      const pass = normalizeStoredPass(await ctx.storage.get(key), key);
      if (disposed || !pass) {
        unverifiedGuards.delete(key);
        return;
      }
      if (storageCAS !== "ready") {
        state.legacyPass = true;
        return;
      }
      try {
        if (await verifySharedRevocation(pass)) {
          compilePassRules(pass);
          uncertainStore.delete(pass.passId);
          passes.set(pass.sessionId, pass);
        }
        unverifiedGuards.delete(key);
        syncActiveTimers();
        notifyAllUI();
      } catch (cause) {
        unverifiedGuards.set(key, pass);
        markStoreUncertain(pass);
      }
    } catch (cause) {
      ctx.log?.("warn", `读取会话通行证失败：${errorText(cause)}`);
    }
  }
  ctx?.onDispose?.(dispose);
  state.currentSessionId = getActiveSessionId();
  reconcileLocalRevocations();
  storageCAS = await probeGuardCAS(ctx.storage);
  if (!disposed) for (const pending of pendingRevocations.values()) queueRevocationRetry(pending);
  await restorePersistedState();
  if (disposed) {
    return { status: "disposed", dispose() {
    } };
  }
  trackCleanup(ctx.ui?.onThemeChange?.(applyThemeAll));
  globalThis.addEventListener?.("ekd:active-session", handleActiveSessionChange);
  trackCleanup(() => {
    globalThis.removeEventListener?.("ekd:active-session", handleActiveSessionChange);
  });
  if (ctx?.rightPanel?.mount) {
    panelHandle = ctx.rightPanel.mount({
      title: "临时免确认",
      render: (element) => renderPanelSurface(element)
    });
    trackCleanup(panelHandle);
    if (ctx?.entry?.add) {
      trackCleanup(
        ctx.entry.add({
          id: "pass-panel",
          title: "临时免确认",
          icon: KEY_ICON_PATH,
          open: () => openPanel()
        })
      );
    }
  }
  if (typeof ctx?.ui?.mount === "function") {
    trackCleanup(ctx.ui.mount("composer-toolbar", (element) => renderToolbarWidget(element)));
  }
  if (ctx?.commands?.register) {
    try {
      await ctx.commands.register(COMMAND_OPEN, {
        title: "打开临时免确认",
        run: () => {
          openPanel();
          return { opened: true, sessionId: state.currentSessionId };
        }
      });
      trackCleanup(() => {
        void ctx.commands?.unregister?.(COMMAND_OPEN)?.catch?.(() => {
        });
      });
    } catch (cause) {
      ctx.log?.("warn", `注册命令 ${COMMAND_OPEN} 失败：${errorText(cause)}`);
    }
    try {
      await ctx.commands.register(COMMAND_REVOKE, {
        title: "立即关闭当前对话临时免确认",
        run: async (args) => {
          const explicit = typeof args === "string" ? args.trim() : args && typeof args === "object" && typeof args.sessionId === "string" ? args.sessionId.trim() : "";
          const targetId = explicit || state.currentSessionId || getActiveSessionId();
          const revoked = await revokePass(targetId);
          return { revoked, sessionId: targetId };
        }
      });
      trackCleanup(() => {
        void ctx.commands?.unregister?.(COMMAND_REVOKE)?.catch?.(() => {
        });
      });
    } catch (cause) {
      ctx.log?.("warn", `注册命令 ${COMMAND_REVOKE} 失败：${errorText(cause)}`);
    }
  }
  if (typeof globalThis !== "undefined" && typeof globalThis.addEventListener === "function") {
    const onAccountSwitched = () => {
      if (disposed || passes.size === 0) return;
      const revokedSessions = Array.from(passes.values());
      passes.clear();
      stopActiveTimers();
      for (const pass of revokedSessions) {
        appendAudit({
          sessionId: pass.sessionId,
          sessionTitle: pass.sessionTitle,
          outcome: "revoked",
          code: "ACCOUNT_SWITCHED",
          reason: "检测到账号已切换，已自动撤销当前会话的临时免确认通行证。"
        });
      }
      notifyAllUI();
    };
    globalThis.addEventListener("ekd:account-switched", onAccountSwitched);
    trackCleanup(() => globalThis.removeEventListener("ekd:account-switched", onAccountSwitched));
  }
  syncActiveTimers();
  if (passes.size > 0) {
    for (const sid of Array.from(passes.keys())) {
      void checkSessionApprovals(sid);
    }
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    stopActiveTimers();
    for (const id of activeTimeouts) {
      clearTimeout(id);
    }
    activeTimeouts.clear();
    panelHandle = null;
    for (const handle of cleanupHandles.splice(0, cleanupHandles.length)) {
      try {
        if (typeof handle === "function") handle();
        else handle?.dispose?.();
      } catch {
      }
    }
    styleRegistry2.disposeAll();
    if (typeof document !== "undefined" && document.head) {
      for (const node of Array.from(document.head.querySelectorAll(`style[${STYLE_ATTR}="${STYLE_VALUE}"]`))) {
        node.remove();
      }
    }
    panelRenderers.clear();
    toolbarRenderers.clear();
    themedRoots.clear();
    countdownViews.clear();
    unverifiedGuards.clear();
    uncertainStore.clear();
    passes.clear();
    sessionMetaCache.clear();
    inFlightApprovals.clear();
    approvedInteractions.clear();
    blockedInteractions.clear();
    checkingSessions.clear();
    pendingRecheckSessions.clear();
  }
  return {
    status: "active",
    dispose
  };
}
export {
  COMMAND_OPEN,
  COMMAND_REVOKE,
  DEFAULT_DURATION_MINUTES,
  DURATION_OPTIONS,
  PLUGIN_ID,
  PRESETS,
  activate,
  evaluateApproval,
  evaluateCommand,
  extractApprovalCandidate,
  extractCandidatePaths,
  extractPendingApprovals,
  formatRemaining,
  isPathWithinCwd,
  normalizePath,
  passGuardStorageKey,
  sanitizeCustomPrefixes,
  tokenizeCommand,
  utf8ByteLength
};

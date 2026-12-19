import { tokenizeCommand } from './shell-lexer.js';
import { normalizePath, isAbsolutePath, isRootPath, isPathWithinCwd, checkCommandPaths, isWindowsPath, hasWindowsPathSyntax } from './path.js';
import { utf8ByteLength } from './text.js';

export const DURATION_OPTIONS = Object.freeze([10, 15, 30, 60]);
export const DEFAULT_DURATION_MINUTES = 30;
export const MAX_CUSTOM_RULES = 24;
export const MAX_CUSTOM_RULE_BYTES = 256;
export const MAX_CUSTOM_INPUT_BYTES = 8192;

const GIT_METADATA = ["git --version", "git --no-pager branch --list", "git --no-pager rev-parse",
  "git --no-pager remote", "git --no-pager log", "git --no-pager show", "git --no-pager diff"];
const READONLY = new Set(["ls", "pwd", "cat", "head", "tail", "wc", "rg", "grep", "find", "which"]);
const PROJECT_TOOLS = new Set(["npm", "pnpm", "yarn", "bun", "npx", "make", "pytest", "vitest", "jest", "go",
  "cargo", "mvn", "gradle", "gradlew", "tsc", "eslint", "ruff", "python", "python3", "node", "deno", "uv"]);

export const PRESETS = Object.freeze({
  tests: Object.freeze({ id: "tests", label: "测试命令 · 逐次确认", requiresConfirmation: true,
    summary: "Go、npm、pytest、Cargo 等测试会运行目录内的项目代码或脚本，执行前需在聊天中确认。",
    prefixes: Object.freeze(["go test", "npm test", "npm run test", "pnpm test", "yarn test", "vitest", "jest", "pytest",
      "python -m pytest", "python3 -m pytest", "cargo test", "mvn test", "gradle test"]) }),
  readonly: Object.freeze({ id: "readonly", label: "只读检查",
    summary: "查看文件、搜索目录或读取 Git 元数据。目录外的路径和外部程序调用仍需确认。",
    prefixes: Object.freeze([...GIT_METADATA, ...READONLY]) }),
  build_lint: Object.freeze({ id: "build_lint", label: "构建与检查 · 逐次确认", requiresConfirmation: true,
    summary: "构建和代码检查可能读取项目配置并执行脚本，执行前需在聊天中确认。",
    prefixes: Object.freeze(["go vet", "go build", "tsc", "npm run typecheck", "npm run build", "npm run lint", "eslint",
      "cargo check", "cargo clippy", "make"]) }),
});
export const PRESET_ORDER = Object.freeze(Object.keys(PRESETS));

const REF = /^(?:HEAD|[A-Za-z0-9][A-Za-z0-9._/-]*)(?:[~^][0-9]*)?$/;
const REMOTE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const LOG_COUNT = /^(?:-[1-9]\d{0,2}|--max-count=[1-9]\d{0,2})$/;

function isReadonlyGit(args) {
  if (args.length === 1 && args[0] === "--version") return true;
  if (args[0] !== "--no-pager") return false;
  const [, subcommand, ...flags] = args;
  switch (subcommand) {
    case "rev-parse":
      return flags.length === 1 && ["--show-toplevel", "--show-prefix", "--git-dir", "--is-inside-work-tree", "HEAD"].includes(flags[0])
        || flags.length === 2 && flags[0] === "--verify" && REF.test(flags[1]);
    case "remote":
      return flags.length === 0 || flags.length === 1 && ["-v", "--verbose"].includes(flags[0])
        || flags.length === 2 && flags[0] === "get-url" && REMOTE.test(flags[1]);
    case "branch":
      return flags[0] === "--list" && flags.slice(1).every(flag => ["--all", "--remotes", "--no-color"].includes(flag));
    case "log":
      return flags.includes("--no-show-signature")
        && flags.every(flag => ["--no-show-signature", "--oneline", "--no-color", "--no-decorate"].includes(flag) || LOG_COUNT.test(flag));
    case "show":
      return flags[0] === "--no-patch" && flags.includes("--no-show-signature")
        && flags.slice(1).every(flag => ["--no-show-signature", "--oneline", "--no-color"].includes(flag) || REF.test(flag));
    case "diff":
      return ["--cached", "--no-ext-diff", "--no-textconv", "--ignore-submodules=all"].every(flag => flags.includes(flag))
        && flags.every(flag => ["--cached", "--no-ext-diff", "--no-textconv", "--ignore-submodules=all", "--stat", "--name-only", "--no-color"].includes(flag));
    default:
      return false;
  }
}

const FIND_DANGER_FLAGS = new Set([
  "-exec", "-execdir", "-ok", "-okdir", "-delete",
  "-fprint", "-fprint0", "-fprintf", "-fls",
  "-L", "-H", "-f", "-follow", "-files0-from", "--files0-from",
]);
const RG_DANGER_FLAGS = new Set([
  "--pre", "--pre-glob", "--hostname-bin", "--hyperlink-format",
  "--follow", "-L", "--file", "-f", "--ignore-file", "--ignore-file-case-insensitive",
]);
const GREP_DANGER_FLAGS = new Set([
  "--dereference-recursive", "--file", "-f", "--exclude-from", "--include-from",
]);
const SHARED_FILE_LIST_FLAGS = new Set([
  "--files0-from", "-files0-from", "--exclude-from", "--include-from",
]);

function flagNameOf(arg) {
  const eq = arg.indexOf("=");
  return eq === -1 ? arg : arg.slice(0, eq);
}

function isSharedFileListFlag(arg) {
  const name = flagNameOf(arg);
  return SHARED_FILE_LIST_FLAGS.has(name)
    || name.startsWith("--files0")
    || name.startsWith("-files0")
    || name.startsWith("--exclude-f")
    || name.startsWith("--include-f");
}

function isGrepDangerFlag(arg) {
  const name = flagNameOf(arg);
  return GREP_DANGER_FLAGS.has(name)
    || /^-[^-]*[RSf]/.test(arg)
    || name.startsWith("--de")
    || name.startsWith("--exclude-f")
    || name.startsWith("--include-f");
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
  const [tool, ...args] = tokens.map(token => token.value);
  if (PROJECT_TOOLS.has(tool)) return { code: "PROJECT_EXECUTION_REQUIRES_CONFIRMATION", reason: "这条命令会读取项目配置或运行项目代码、脚本，需在当前会话逐次确认。" };
  if (tool === "git") return isReadonlyGit(args) ? null : { code: "GIT_REQUIRES_CONFIRMATION", reason: "此 Git 形式不在只读参数表内，可能执行外部程序或变更仓库，需手动确认。" };
  if (!READONLY.has(tool)) return { code: "RULE_NOT_MATCHED", reason: "无法证明这个可执行程序只读，需手动确认。" };
  // 不按首个 `--` 截断危险标志扫描，避免带参选项（如 `-e --`、`-D --`、`-I --`）消费 `--` 伪造终止符后偷渡后续危险选项。
  if (tool === "find" && args.some(arg => {
        const name = flagNameOf(arg);
        return FIND_DANGER_FLAGS.has(name) || /^-[A-Za-z]*[LH]/.test(arg) || name.startsWith("-files0") || name.startsWith("--files0");
      })
      || tool === "rg" && args.some(arg => RG_DANGER_FLAGS.has(flagNameOf(arg)) || /^-[^-]*[Lf]/.test(arg))
      || tool === "grep" && args.some(isGrepDangerFlag)
      || tool === "ls" && args.some(isLsDangerFlag)
      || tool === "wc" && args.some(isWcDangerFlag)
      || args.some(isSharedFileListFlag)) {
    return { code: "DANGEROUS_COMMAND_BLOCKED", reason: "选项可能调用外部程序、写入文件、跟随软链或读取外部路径，需手动确认。" };
  }
  return null;
}

function serializeToken(value, { windows = false } = {}) {
  // Windows 词法不接受引号，且 token 内不会出现空白或 Shell 元字符；按空白拼回即可无损往返。
  if (windows) return value;
  return /^[A-Za-z0-9_:.,=@/+\-]+$/.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`;
}

export function sanitizeCustomPrefixes(rawInput, options = {}) {
  const lines = Array.isArray(rawInput) ? rawInput : String(rawInput ?? "").split(/\r?\n/);
  const windows = typeof options?.windows === "boolean"
    ? options.windows
    : lines.some(rawLine => {
        const line = String(rawLine ?? "");
        return line.includes("\\") || /(?:^|[\s=])[A-Za-z]:[\\/]/.test(line);
      });
  const valid = [];
  const rejected = [];
  const seen = new Set();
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
    const reject = reason => rejected.push({ line: line.trim().slice(0, 80), reason });
    const parsed = tokenizeCommand(line, { windows });
    if (!parsed.ok) {
      reject(parsed.error);
      continue;
    }
    if (!parsed.tokens.length) continue;
    const normalized = parsed.tokens.map(token => serializeToken(token.value, { windows })).join(" ");
    if (utf8ByteLength(line) > MAX_CUSTOM_RULE_BYTES || utf8ByteLength(normalized) > MAX_CUSTOM_RULE_BYTES) {
      reject(`每条规则最多 ${MAX_CUSTOM_RULE_BYTES} 个 UTF-8 字节`);
      continue;
    }
    const roundTrip = tokenizeCommand(normalized, { windows });
    if (!roundTrip.ok || roundTrip.tokens.length !== parsed.tokens.length
        || roundTrip.tokens.some((token, index) => token.value !== parsed.tokens[index].value)) {
      reject(windows
        ? "该规则包含无法在 Windows 下精确保留的字符或转义，请删除引号、反斜杠转义或复合写法后重试"
        : "该规则包含无法精确保留的引用或转义写法，请改写为简单前缀后重试");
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
    rules.push({ source, sourceLabel, prefix, values: parsed.tokens.map(token => token.value) });
  }
  return rules;
}

const readonlyRules = makeRules(PRESETS.readonly.prefixes, "readonly", PRESETS.readonly.label);
const compiled = new WeakMap();

export function compilePassRules(pass) {
  if (!pass || typeof pass !== "object") return [];
  if (!compiled.has(pass)) {
    const windows = isWindowsPath(pass.cwd);
    const rules = Array.isArray(pass.presets) && pass.presets.includes("readonly") ? [...readonlyRules] : [];
    rules.push(...makeRules(sanitizeCustomPrefixes(pass.customPrefixes, { windows }).valid, "custom", "自定义前缀", { windows }));
    compiled.set(pass, rules.sort((a, b) => b.values.length - a.values.length));
  }
  return compiled.get(pass);
}

export function evaluateCommand(command, { pass, targetCwd = "" } = {}) {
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
  const windows = isWindowsPath(sessionCwd) || isWindowsPath(targetCwd)
    || (!sessionCwd.startsWith("/") && !String(targetCwd || "").startsWith("/") && hasWindowsPathSyntax(raw));
  const parsed = tokenizeCommand(raw, { windows });
  if (!parsed.ok) return reject(parsed.code, parsed.error);
  if (!parsed.tokens.length) return reject("EMPTY_COMMAND", "未解析到具体命令文本，交回人工审批");
  const pathError = checkCommandPaths(parsed.tokens, sessionCwd, targetCwd || sessionCwd);
  if (pathError) return reject("PATH_ESCAPE_BLOCKED", pathError);
  const denial = commandPolicy(parsed.tokens);
  if (denial) return reject(denial.code, denial.reason);
  const matched = compilePassRules(pass).find(rule => rule.values.every((value, index) => value === parsed.tokens[index]?.value));
  if (!matched) return reject("RULE_NOT_MATCHED", "命令未命中通行证已授权的白名单前缀，交回人工审批");
  return { ...base, allowed: true, code: "APPROVED", reason: `命中白名单「${matched.sourceLabel}：${matched.prefix}」`,
    matchedRule: `${matched.source}:${matched.prefix}`, targetCwd: targetCwd || sessionCwd };
}

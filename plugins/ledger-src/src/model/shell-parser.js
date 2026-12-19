const CONTROL_WORDS = new Set(["if", "then", "else", "elif", "fi", "for", "while", "until", "do", "done", "case", "esac", "select", "function", "time", "coproc", "trap", "source", ".", "alias", "enable"]);
const CONTROL_PREFIXES = new Set(["if", "elif", "then", "else", "while", "until", "do", "time", "coproc"]);
const SHELLS = new Set(["sh", "bash", "dash", "zsh", "ksh", "fish", "powershell", "pwsh", "cmd"]);
const WINDOWS_HOST_TOOLS = new Set(["cmd", "powershell", "pwsh"]);
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;

export function commandName(word) {
  return String(word ?? "").split(/[\\/]/).at(-1).toLowerCase().replace(/\.(?:exe|cmd|bat|com|ps1)$/, "");
}

export function isWindowsAbsolutePath(value) {
  const text = String(value ?? "").trim();
  return /^[A-Za-z]:[\\/]/.test(text) || /^\\\\[^\\/\s]+[\\/]/.test(text);
}

function isWindowsPathSyntax(value) {
  const text = String(value ?? "").trim();
  return isWindowsAbsolutePath(text) || /^\.{1,2}\\/.test(text);
}

function looksLikeWindowsShell(source) {
  const text = String(source ?? "");
  return /(?:^|[;&|]\s*)(?:cmd|powershell|pwsh)(?:\.exe)?(?=$|[\s;&|()])/i.test(text)
    || /(?:^|[;&|]\s*)(?:cd|pushd)(?:\.exe|\.cmd|\.bat)?\s+\/d(?:\s|$)/i.test(text);
}

function tokenTailAfterSlash(source, slashIndex) {
  return source.slice(slashIndex + 1).split(/[\s;&|()<>"'`]+/, 1)[0] || "";
}

function startsWindowsBackslashToken(source, slashIndex, word, quote) {
  if (quote === "'") return false;
  if (/^[A-Za-z]:\\/.test(word) || /^\\\\/.test(word)) return true;
  if (/^[A-Za-z]:$/.test(word)) return true;
  const tail = tokenTailAfterSlash(source, slashIndex);
  if (!tail) return false;
  const remaining = source.slice(slashIndex + 1);
  if ((!word || /=$/.test(word)) && /^\\[^\\/\s"'`;&|()<>]+\\/.test(remaining)) return true;
  if ((word === "." || word === "..") && tail) return true;
  if ((word || tail.includes("\\")) && /\.(?:exe|cmd|bat|com|ps1)$/i.test(tail)) return true;
  return false;
}

function lexShell(source, { windows = false } = {}) {
  const tokens = [];
  let word = "";
  let start = -1;
  let quote = "";
  let quoted = false;
  let dynamic = false;
  let unsupported = false;
  let windowsPath = false;
  const flush = () => {
    if (start < 0) return;
    tokens.push({ kind: "word", value: word, quoted, dynamic });
    word = "";
    start = -1;
    quoted = false;
    dynamic = false;
    windowsPath = false;
  };

  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === "\\" && quote !== "'") {
      if (!windows && !windowsPath && startsWindowsBackslashToken(source, i, word, quote)) windowsPath = true;
      if (windows || windowsPath) {
        if (start < 0) start = i;
        word += ch;
        continue;
      }
      if (next === "\n" || (next === "\r" && source[i + 2] === "\n")) {
        i += next === "\r" ? 2 : 1;
        continue;
      }
      if (next && (!quote || /[$`"\\]/.test(next))) {
        if (start < 0) start = i;
        word += next;
        quoted = true;
        i += 1;
        continue;
      }
      if (!next) unsupported = true;
    }
    if (quote) {
      if (ch === quote) quote = "";
      else {
        if (quote === '"' && (ch === "$" || ch === "`")) dynamic = true;
        word += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      if (start < 0) start = i;
      quote = ch;
      quoted = true;
      continue;
    }
    if (ch === "#" && start < 0) {
      while (i + 1 < source.length && source[i + 1] !== "\n") i += 1;
      continue;
    }
    if (ch === "`" || (ch === "$" && /[(\[{]/.test(next || "")) || ((ch === "<" || ch === ">") && next === "(")) {
      // A substitution can run arbitrary code or change argument boundaries.
      unsupported = true;
      dynamic = true;
    }
    const redirect = /[&<>0-9]/.test(ch)
      ? /^(?:\d+)?(?:<<<|<<-|<<|>>|<>|>&|<&|>\||>|<)|^&>>?/.exec(source.slice(i))?.[0]
      : undefined;
    const brace = (ch === "{" || ch === "}") && start < 0 && (!next || /[\s;&|()<>]/.test(next));
    const op = redirect || (/[;&|()\r\n]/.test(ch) || brace
      ? (/^(?:&&|\|\||\|&|\r\n)/.exec(source.slice(i))?.[0] || ch)
      : undefined);
    if (op) {
      const withDescriptor = redirect && /^\d/.test(op);
      if (withDescriptor && start >= 0) {
        word += ch;
        continue;
      }
      flush();
      const value = /^[\r\n]/.test(op) ? "\n" : op;
      tokens.push({ kind: redirect ? "redirect" : "operator", value });
      i += op.length - 1;
      // Heredoc bodies aren't commands. Retain the leading invocation for display only.
      if (/^\d*<<-?$/.test(op)) return { tokens, unsupported: true };
      continue;
    }
    if (/\s/.test(ch)) {
      flush();
      continue;
    }
    if (start < 0) start = i;
    word += ch;
    if (ch === "$" || ch === "~" && word.length === 1) dynamic = true;
  }
  flush();
  return { tokens, unsupported: unsupported || Boolean(quote) };
}

export function parseShell(source, { windows = false } = {}) {
  const { tokens, unsupported } = lexShell(String(source ?? ""), { windows });
  let invalid = unsupported;
  let cursor = 0;
  const peek = () => tokens[cursor]?.kind === "operator" ? tokens[cursor].value : "";
  function skipLines() {
    while (peek() === "\n") cursor += 1;
  }
  function parseCommand(depth) {
    const next = peek();
    if (depth >= 32) {
      invalid = true;
      cursor = tokens.length;
      return { kind: "simple", words: [] };
    }
    if (next === "(" || next === "{") {
      cursor += 1;
      const close = next === "(" ? ")" : "}";
      const body = parseList(close, depth + 1);
      if (peek() === close) cursor += 1;
      else invalid = true;
      while (tokens[cursor]?.kind === "redirect") consumeRedirect();
      return { kind: next === "(" ? "subshell" : "group", body };
    }
    const words = [];
    while (cursor < tokens.length && !peek()) {
      if (tokens[cursor].kind === "redirect") consumeRedirect();
      else words.push(tokens[cursor++]);
    }
    const first = words.find(token => !ASSIGNMENT.test(token.value));
    if (first && !first.quoted && (CONTROL_WORDS.has(first.value) || first.value === "export" && words.some(token => /^(?:GOFLAGS|MAKEFLAGS|MFLAGS|BASH_ENV|ENV|SHELLOPTS|CDPATH|PATH)=/.test(token.value)))) invalid = true;
    if (first && !first.quoted && CONTROL_PREFIXES.has(first.value)) return { kind: "simple", words: words.slice(words.indexOf(first) + 1) };
    return { kind: "simple", words };
  }
  function consumeRedirect() {
    cursor += 1;
    if (tokens[cursor]?.kind === "word") cursor += 1;
    else invalid = true;
  }
  function parseList(close, depth) {
    const clauses = [];
    skipLines();
    while (cursor < tokens.length && (!close || peek() !== close)) {
      const pipelines = [];
      let logic = "";
      do {
        const commands = [];
        let negated = false;
        if (tokens[cursor]?.value === "!" && !tokens[cursor].quoted) {
          negated = true;
          cursor += 1;
        }
        do {
          const before = cursor;
          commands.push(parseCommand(depth));
          if (cursor === before) invalid = true;
          const pipe = peek();
          if (pipe !== "|" && pipe !== "|&") break;
          cursor += 1;
          skipLines();
        } while (true);
        pipelines.push({ commands, negated, logic });
        logic = peek();
        if (logic !== "&&" && logic !== "||") break;
        cursor += 1;
        skipLines();
      } while (true);
      const separator = peek();
      clauses.push({ pipelines, background: separator === "&" });
      if ((close && separator === close) || cursor >= tokens.length) break;
      if ([";", "\n", "&"].includes(separator)) cursor += 1;
      else {
        invalid = true;
        if (separator) cursor += 1;
      }
      skipLines();
    }
    return clauses;
  }
  const clauses = parseList("", 0);
  return { clauses, unsupported: invalid };
}

export function resolveInvocation(words) {
  const argv = words.map(word => word.value);
  let index = 0;
  let uncertain = false;
  while (index < argv.length) {
    const token = argv[index];
    const name = commandName(token);
    if (ASSIGNMENT.test(token)) {
      if (/^(?:GOFLAGS|MAKEFLAGS|MFLAGS|BASH_ENV|ENV|SHELLOPTS|CDPATH|PATH)=/.test(token)) uncertain = true;
      index += 1;
    } else if (["which", "type", "whereis", "hash"].includes(name)) {
      return { argv: [], uncertain: true };
    } else if (name === "command" || name === "exec") {
      index += 1;
      if (name === "exec") uncertain = true;
      while (/^-[p]+$/.test(argv[index] || "") && name === "command") index += 1;
      if (argv[index] === "--") index += 1;
      if (argv[index]?.startsWith("-")) return { argv: [], uncertain: true };
    } else if (name === "env" || name === "nohup" || name === "sudo" || name === "nice" || name === "timeout") {
      index += 1;
      const optionsWithValue = {
        env: new Set(["-u", "--unset", "-C", "--chdir", "-S", "--split-string"]),
        sudo: new Set(["-u", "-g", "-C", "-D", "-h", "-p", "-R", "-T", "-r", "-t", "--user", "--group", "--chdir"]),
        nice: new Set(["-n", "--adjustment"]),
        timeout: new Set(["-s", "-k", "--signal", "--kill-after"]),
      }[name];
      if (name !== "env") uncertain = true;
      while (argv[index]?.startsWith("-")) {
        const option = argv[index++];
        if (option === "--") break;
        if (name === "env" && !/^(?:-i|--ignore-environment)$/.test(option)) uncertain = true;
        if (optionsWithValue?.has(option)) index += 1;
      }
      if (name === "timeout") index += 1;
    } else {
      break;
    }
  }
  return { argv: argv.slice(index), words: words.slice(index), uncertain };
}

export function normalizeCwd(raw) {
  let path = String(raw ?? "").trim().replace(/^file:\/\//, "");
  if (/^[a-z][\w+.-]*:\/\//i.test(path)) return "";
  const windows = /^[a-z]:[\\/]|^\\\\/i.test(path);
  if (windows) path = path.replace(/\\/g, "/").toLowerCase();
  const root = /^[a-z]:\/|^\/\/(?=[^/])|^\//i.exec(path)?.[0] || "";
  const parts = [];
  for (const part of path.slice(root.length).split("/")) {
    if (!part || part === ".") continue;
    if (part === ".." && parts.length > 0 && parts.at(-1) !== "..") parts.pop();
    else if (part !== ".." || !root) parts.push(part);
  }
  return root + parts.join("/");
}

export function resolveCwd(base, target) {
  const dir = String(target ?? "");
  if (!dir || dir === "-" || /[$`*?\[\]]|^~/.test(dir)) return "";
  if (/^(?:[a-z]:[\\/]|\/|\\\\)/i.test(dir)) return normalizeCwd(dir);
  return base ? normalizeCwd(`${base.replace(/\/$/, "")}/${dir}`) : "";
}

function downgrade(leaves, attribution, reason) {
  return leaves.map(leaf => leaf.exitAttribution === "direct"
    ? { ...leaf, exitAttribution: attribution, exitReason: reason, failureAttributable: false }
    : leaf);
}

export function analyzeShellExitAttribution(command, { cwd = "", parsed = null } = {}) {
  const source = String(command ?? "");
  const windowsContext = isWindowsPathSyntax(cwd) || looksLikeWindowsShell(source);
  const tree = parsed || parseShell(source, { windows: windowsContext });

  function inspectList(tree, base, initialPipefail, depth) {
    let current = base;
    let pipefail = initialPipefail;
    const leaves = [];
    for (const [clauseIndex, clause] of tree.clauses.entries()) {
      const hasFallback = clause.pipelines.some(pipeline => pipeline.logic === "||");
      const joins = clause.pipelines.length > 1;
      let clauseLeaves = [];
      let nextDir = current;
      let nextPipefail = pipefail;
      for (const pipeline of clause.pipelines) {
        const hasPipe = pipeline.commands.length > 1;
        for (const [index, node] of pipeline.commands.entries()) {
          const result = inspectCommand(node, nextDir, nextPipefail, depth);
          const last = index === pipeline.commands.length - 1;
          let segmentLeaves = result.leaves;
          if (pipeline.negated) segmentLeaves = downgrade(segmentLeaves, "masked", "命令前的 ! 反转了退出结果");
          else if (hasPipe && !last && !nextPipefail) segmentLeaves = downgrade(segmentLeaves, "masked", "管道只返回末尾命令的退出码");
          if (joins || hasPipe && nextPipefail) {
            segmentLeaves = segmentLeaves.map(leaf => ({ ...leaf, failureAttributable: false }));
          }
          clauseLeaves.push(...segmentLeaves);
          if (!hasPipe && !pipeline.negated) {
            nextDir = result.cwd;
            nextPipefail = result.pipefail;
          }
        }
      }
      if (clause.background) clauseLeaves = downgrade(clauseLeaves, "uncertain", "命令通过 & 在后台运行，外层退出码只表示已启动");
      else if (hasFallback) clauseLeaves = downgrade(clauseLeaves, "masked", "|| 后的备用命令可能盖掉实际结果");
      else if (clauseIndex < tree.clauses.length - 1) clauseLeaves = downgrade(clauseLeaves, "masked", "退出码由后续命令决定");
      if (!clause.background) {
        const ambiguous = hasFallback || joins && clauseIndex < tree.clauses.length - 1;
        current = (ambiguous || clauseIndex < tree.clauses.length - 1) && current !== nextDir ? "" : nextDir;
        pipefail = ambiguous ? pipefail && nextPipefail : nextPipefail;
      }
      leaves.push(...clauseLeaves);
    }
    return {
      leaves: tree.unsupported ? downgrade(leaves, "uncertain", "命令包含无法静态核对的 shell 语法") : leaves,
      cwd: current,
      pipefail,
    };
  }

  function inspectCommand(node, base, pipefail, depth) {
    if (node.kind !== "simple") {
      const nested = inspectList({ clauses: node.body }, base, pipefail, depth);
      return node.kind === "group" ? nested : { leaves: nested.leaves, cwd: base, pipefail };
    }
    const { argv, words, uncertain } = resolveInvocation(node.words);
    const name = commandName(argv[0]);
    if (!name) return { leaves: [], cwd: base, pipefail };
    if (name === "set") {
      let nextPipefail = pipefail;
      let touched = false;
      for (let i = 1; i < argv.length; i += 1) {
        const arg = argv[i];
        if (arg === "--" || arg === "-" || !/^[-+][a-zA-Z]+$/.test(arg)) break;
        if (/^[-+][a-zA-Z]*o$/.test(arg) && i + 1 < argv.length) {
          const opt = argv[++i];
          if (opt === "pipefail") {
            nextPipefail = arg[0] === "-";
            touched = true;
          }
        }
      }
      if (touched) return { leaves: [], cwd: base, pipefail: nextPipefail };
    }
    if (name === "cd" || name === "pushd" || name === "popd") {
      let start = 1;
      if (start < argv.length && /^\/d$/i.test(argv[start]) && start + 1 < argv.length) start += 1;
      const target = argv.slice(start).find(arg => arg === "-" || !arg.startsWith("-"));
      return { leaves: [], cwd: name === "popd" ? "" : resolveCwd(base, target), pipefail };
    }
    let leaves = [{ argv, cwd: base, exitAttribution: "direct", exitReason: "", failureAttributable: true }];
    if (SHELLS.has(name) || name === "eval") {
      let cIndex = -1;
      const isCmd = name === "cmd";
      if (name !== "eval") {
        for (let i = 1; i < argv.length; i += 1) {
          const arg = argv[i];
          if (arg === "--" || arg === "-") break;
          if (isCmd ? /^\/[ck]$/i.test(arg) : (/^-[a-z]*c[a-z]*$/i.test(arg) || arg === "-Command")) {
            cIndex = i;
            break;
          }
          if (!isCmd && /^[-+][a-zA-Z]*o$/.test(arg)) {
            i += 1;
            continue;
          }
          if (isCmd ? !arg.startsWith("/") : (!arg.startsWith("-") && !arg.startsWith("+"))) break;
        }
      }
      const body = name === "eval"
        ? argv.slice(1).join(" ")
        : (cIndex > 0
          ? (WINDOWS_HOST_TOOLS.has(name) ? argv.slice(cIndex + 1).join(" ") : argv[cIndex + 1] || "")
          : "");
      if (body && depth < 8) {
        const nestedWindows = WINDOWS_HOST_TOOLS.has(name) || looksLikeWindowsShell(body);
        const nested = inspectList(parseShell(body, { windows: nestedWindows }), base, false, depth + 1);
        leaves = nested.leaves.length ? nested.leaves : leaves;
      }
      const reason = (name === "eval" || cIndex > 0)
        ? "嵌套 shell 或 eval 的外层退出码无法直接核对"
        : "执行外部脚本文件，内部具体命令的退出码无法静态核对";
      leaves = downgrade(leaves, "uncertain", reason);
    } else if (uncertain || words.some(word => word.dynamic)) {
      leaves = downgrade(leaves, "uncertain", "包装器或动态参数可能改变执行结果");
    }
    return { leaves, cwd: base, pipefail };
  }

  const segments = inspectList(tree, normalizeCwd(cwd), false, 0).leaves;
  const uncertain = segments.find(segment => segment.exitAttribution !== "direct");
  return {
    exitAttribution: uncertain?.exitAttribution || (segments.length ? "direct" : "uncertain"),
    reason: uncertain?.exitReason || (segments.length ? "" : "未找到可归属退出码的命令"),
    segments,
  };
}

const WINDOWS_EXECUTABLE_EXT = /\.(?:exe|cmd|bat|com|ps1)$/i;

function shellInlineBody(name, argv) {
  if (name === "eval") return argv.slice(1).join(" ");
  if (!SHELLS.has(name)) return "";
  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--" || arg === "-") break;
    if (/^-[a-z]*c[a-z]*$/i.test(arg) || arg === "-Command") {
      return WINDOWS_HOST_TOOLS.has(name) ? argv.slice(i + 1).join(" ") : (argv[i + 1] || "");
    }
    if (/^[-+][a-zA-Z]*o$/.test(arg)) {
      i += 1;
      continue;
    }
    if (!arg.startsWith("-") && !arg.startsWith("+")) break;
  }
  return "";
}

function treeUsesWindowsNative(tree, depth) {
  for (const clause of tree.clauses || []) {
    for (const pipeline of clause.pipelines || []) {
      for (const node of pipeline.commands || []) {
        if (node.kind !== "simple") {
          if (Array.isArray(node.body) && treeUsesWindowsNative({ clauses: node.body }, depth + 1)) return true;
          continue;
        }
        const { argv } = resolveInvocation(node.words || []);
        if (!argv.length) continue;
        const name = commandName(argv[0]);
        if (WINDOWS_HOST_TOOLS.has(name)) return true;
        if (name === "cd" && argv.length >= 3 && /^\/d$/i.test(argv[1])) return true;
        for (const token of argv) {
          const value = String(token ?? "");
          if (isWindowsPathSyntax(value)) return true;
          const base = value.split(/[\\/]/).at(-1) || "";
          if (WINDOWS_EXECUTABLE_EXT.test(base)) return true;
        }
        if (depth < 8) {
          const body = shellInlineBody(name, argv);
          if (body && treeUsesWindowsNative(
            parseShell(body, { windows: WINDOWS_HOST_TOOLS.has(name) || looksLikeWindowsShell(body) }),
            depth + 1,
          )) return true;
        }
      }
    }
  }
  return false;
}

export function commandUsesWindowsNative(command, { cwd = "" } = {}) {
  if (isWindowsPathSyntax(cwd)) return true;
  const source = String(command ?? "");
  if (!source.trim()) return false;
  const parsed = parseShell(source, { windows: isWindowsPathSyntax(cwd) || looksLikeWindowsShell(source) });
  if (treeUsesWindowsNative(parsed, 0)) return true;
  const attribution = analyzeShellExitAttribution(source, { cwd, parsed });
  for (const segment of attribution.segments) {
    if (isWindowsPathSyntax(segment.cwd)) return true;
    for (const [index, token] of segment.argv.entries()) {
      const value = String(token ?? "");
      if (index === 0 && WINDOWS_HOST_TOOLS.has(commandName(value))) return true;
      if (isWindowsPathSyntax(value)) return true;
      const base = value.split(/[\\/]/).at(-1) || "";
      if (WINDOWS_EXECUTABLE_EXT.test(base)) return true;
    }
  }
  if (/(?:^|[\s"'(&|])(?:[A-Za-z]:[\\/]|\\\\[^\\\s]+\\)/.test(source)) return true;
  if (/(?:^|[\s"'(&|=])\.{1,2}\\[^\s"';&|()<>]+/.test(source)) return true;
  if (/(?:^|[;&|(]\s*)cd(?:\.exe|\.cmd|\.bat)?\s+\/d(?:\s|$)/i.test(source)) return true;
  if (/(?:^|[;&|]\s*)(?:cmd|powershell|pwsh)(?:\.exe)?(?=$|[\s;&|()])/i.test(source)) return true;
  return /(?:^|[\s"'(&|])[^\s"';&|()<>]*\.(?:exe|cmd|bat|com|ps1)(?=$|[\s"';&|()<>])/i.test(source);
}

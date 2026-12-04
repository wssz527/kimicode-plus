const PLUGIN_ID = "kimicode-plus.snippets";
const STYLE_ATTR = "data-ekdp-snippets-style";
const STORAGE_KEY_PROMPTS = "snippets_prompts_v1";
const STORAGE_KEY_BOOKMARKS = "snippets_bookmarks_v1";
const STORAGE_KEY_PREFS = "snippets_prefs_v1";
const STORAGE_KEY_PROMPT_INDEX = "snippets_prompt_index_v1";
const STORAGE_KEY_BOOKMARK_INDEX = "snippets_bookmark_index_v1";
const MAX_STORAGE_VALUE_BYTES = 32 * 1024;
const COMMAND_OPEN = "kimicode-plus.snippets.open";
const COMMAND_EXPORT = "kimicode-plus.snippets.export";
const MAX_PROMPTS = 120;
const MAX_BOOKMARKS = 200;
const MAX_BOOKMARK_EXCERPT = 1600;
const SVG_NS = "http://www.w3.org/2000/svg";

const BOOKMARK_ICON_PATH =
  "M6 3.75A1.75 1.75 0 0 1 7.75 2h8.5A1.75 1.75 0 0 1 18 3.75v17.2a.55.55 0 0 1-.88.44L12 17.48l-5.12 3.91a.55.55 0 0 1-.88-.44V3.75Z";

const ICON_PATHS = {
  bookmark: [
    "M6 4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v17l-6-4.5L6 21V4Z",
  ],
  spark: [
    "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z",
  ],
  plus: [
    "M12 5v14",
    "M5 12h14",
  ],
  search: [
    "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Z",
    "M20 20l-4.2-4.2",
  ],
  send: [
    "M22 2L11 13",
    "M22 2l-7 20-4-9-9-4 20-7Z",
  ],
  copy: [
    "M9 9h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Z",
    "M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1",
  ],
  download: [
    "M12 3v12",
    "M7 10l5 5 5-5",
    "M4 19h16",
  ],
  shield: [
    "M12 3l7 3v5c0 4.8-3 8.8-7 10-4-1.2-7-5.2-7-10V6l7-3Z",
    "M9.5 12.2l1.8 1.8 3.6-4",
  ],
  pin: [
    "M12 17v5",
    "M8 3h8l-1 6 3 3v2H6v-2l3-3-1-6Z",
  ],
  edit: [
    "M4 20h4l10.5-10.5a2 2 0 0 0-4-4L4 16v4Z",
  ],
  trash: [
    "M3 6h18",
    "M8 6V4h8v2",
    "M6 6l1 14h10l1-14",
  ],
  external: [
    "M14 4h6v6",
    "M10 14L20 4",
    "M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5",
  ],
  refresh: [
    "M20 12a8 8 0 1 1-2.3-5.6",
    "M20 4v6h-6",
  ],
  image: [
    "M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5Z",
    "M8.5 9.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z",
    "M20 16l-5-5-8 8",
  ],
  close: [
    "M6 6l12 12",
    "M18 6l-12 12",
  ],
};

const STARTER_PROMPTS = [
  {
    id: "starter-review",
    title: "严格代码审查清单",
    category: "审查",
    tags: ["review", "质量"],
    pinned: true,
    body: "请对 {{模块或变更范围}} 执行独立代码审查，按严重性（High / Medium）列出经确认的问题、文件行号、复现条件与最小修复方案；未发现实际问题时明确说明，不要为凑数编造结论。",
    updatedAt: 1700000005000,
    useCount: 0,
  },
  {
    id: "starter-rootcause",
    title: "根因排查与复现模板",
    category: "调试",
    tags: ["debug", "排错"],
    pinned: true,
    body: "当前在 {{模块名}} 观察到异常现象：{{异常现象}}。请先定位确切触发条件与根因，说明已证实事实与待验证假设，优先补一个可复现的最小测试后再修复。",
    updatedAt: 1700000004000,
    useCount: 0,
  },
  {
    id: "starter-pr-summary",
    title: "PR 变更与验证摘要",
    category: "交付",
    tags: ["pr", "总结"],
    pinned: false,
    body: "请基于当前工作区实际 diff 生成面向评审人的变更摘要：1) 核心改动与动机；2) 潜在回归面与风险点；3) 已实际执行的验证命令与结果（不要估算未运行的测试）。",
    updatedAt: 1700000003000,
    useCount: 0,
  },
  {
    id: "starter-refactor",
    title: "无行为变更重构评估",
    category: "架构",
    tags: ["refactor", "简化"],
    pinned: false,
    body: "请审视 {{目标文件或目录}} 的结构与职责边界，从复用、简化、性能与抽象层级四个维度找出真实可删减的重复与复杂度，给出不改变既定行为的最小收敛方案。",
    updatedAt: 1700000002000,
    useCount: 0,
  },
  {
    id: "starter-tests",
    title: "关键边界单测补全",
    category: "测试",
    tags: ["test", "边界"],
    pinned: false,
    body: "请针对 {{目标功能}} 梳理正常路径、并发竞态、错误恢复与权限边界，沿用项目现有测试框架补齐永久回归测试，并运行测试确认全绿。",
    updatedAt: 1700000001000,
    useCount: 0,
  },
];

// A shell word is one run of adjacent double-quoted segments, single-quoted
// segments, backslash escapes and plain non-space characters:
// `API_KEY="part1"part2` is a single word, so matching only its first quoted
// segment would leak the tail of the credential.
// Outer enclosing-quote awareness (e.g. JSON string literals such as
// `{"message":"API_KEY=...","sibling":"KEEP"}`) is enforced by
// `detectEnclosingQuote` + `scanShellSecretValue` rather than lookahead
// heuristics, so real shell values starting with `,` or `}` are never skipped.
const SHELL_DQ_SRC = String.raw`"(?:\\[\s\S]|[^"\\\r\n])*"`;
const SHELL_SQ_SRC = String.raw`'(?:''|\\'(?![ \t]*(?:[,}\];\r\n]|$))|[^'\r\n])*'`;
const SHELL_ESC_SRC = String.raw`\\[\s\S]`;
const SHELL_PLAIN_SRC = "[^\\s\"'`\\\\;|&<>\\r\\n]";
const SHELL_TAIL_PLAIN_SRC = "[^\\s\"'`,;&|<>\\\\]+";
const SHELL_WORD_SRC = `(?:${SHELL_DQ_SRC}|${SHELL_SQ_SRC}|${SHELL_ESC_SRC}|${SHELL_PLAIN_SRC}|"[^"\\r\\n]*$|'[^'\\r\\n]*$)+`;
const SHELL_WORD_STICKY_RE = new RegExp(SHELL_WORD_SRC, "y");
const SHELL_KV_LEAD_SRC = "\\b(?:[A-Z0-9_]*(?:API_KEY|APIKEY|ACCESS_TOKEN|REFRESH_TOKEN|AUTH_TOKEN|BOT_TOKEN|TOKEN|SECRET|PASSWORD|PASSWD|PRIVATE_KEY|COOKIE)|(?:api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|auth[_-]?token|bot[_-]?token|token|secret|password|passwd|private[_-]?key))[ \\t]*=[ \\t]*";
const SHELL_KV_LEAD_RE = new RegExp(SHELL_KV_LEAD_SRC, "gi");
const SHELL_CLI_FLAG_LEAD_RE = /(?:--?(?:token|api-key|apikey|secret|password|passwd|auth|bearer)\b)(?:[ \t]+|[ \t]*=[ \t]*)/gi;
const YAML_SENSITIVE_KEY_SRC = "(?:authorization|api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|auth[_-]?token|bot[_-]?token|client[_-]?secret|webhook[_-]?secret|signing[_-]?secret|private[_-]?key|password|passwd|secret|token)";

const SECRET_RULES = [
  {
    category: "private_key",
    re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    replace: "[REDACTED_PRIVATE_KEY]",
  },
  {
    category: "private_key",
    re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----(?:(?!-----END)[\s\S]){0,2000}/g,
    replace: "[REDACTED_PRIVATE_KEY]",
  },
  {
    category: "jwt",
    re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
    replace: "[REDACTED_JWT]",
  },
  {
    category: "auth_header",
    re: /(\bAuthorization\s*[:=]\s*)(["']?)(Basic|Bearer|Token)\s+([^\s"',;`<>]{6,})\2/gi,
    replace: "$1$2$3 [REDACTED_TOKEN]$2",
  },
  {
    // Any adjacent segments glued to the quoted token (`"tok"tail`) belong to
    // the same shell word and must not survive the quoted-segment redaction.
    category: "auth_header",
    re: /(\bAuthorization\s*[:=]\s*(?:Basic|Bearer|Token)\s+)(["'])(?:(?!\[REDACTED)(?!\2)[^\r\n])+\2(?:(?:(?!\2)[^\s"'`,;])+(?:\\[\s\S](?!\2)[^\s"'`,;]+)*)?/gi,
    replace: "$1$2[REDACTED_TOKEN]$2",
  },
  {
    category: "bearer",
    re: /(\bBearer\s+)(?!\[)([A-Za-z0-9._~+/=-]{12,})/g,
    replace: "$1[REDACTED_TOKEN]",
  },
  {
    category: "telegram_bot",
    re: /(\/bot)\d{6,15}:[A-Za-z0-9_-]{20,}(\/)/g,
    replace: "$1[REDACTED_BOT_TOKEN]$2",
  },
  {
    category: "provider_key",
    re: /\b(?:sk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{14,}|glpat-[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,})\b/g,
    replace: "[REDACTED_API_KEY]",
  },
  {
    category: "url_userinfo",
    re: /(\bhttps?:\/\/)([^/\s:@]{1,80}):([^/\s@]{1,120})(@)/gi,
    replace: "$1[REDACTED_USER]:[REDACTED_PASS]$4",
  },
  {
    category: "url_query_secret",
    re: /([?&](?:access_token|api_key|apikey|token|secret|password|passwd|auth|key|sig|sign|signature|bearer|session|cookie|webhook_secret)=)([^&#\s"'<>]+)/gi,
    replace: "$1[REDACTED]",
  },
  {
    // Double-quoted YAML scalars may fold across lines (raw newlines and
    // escaped \-newline continuations are both legal), so the value source
    // must not stop at \r\n. Glued adjacent segments after the closing quote
    // (`"p1"p2`) belong to the same word and must not leak. These
    // line-anchored YAML rules must run before the JSON rules, which would
    // otherwise consume only the first quoted segment of `- 'api_key':
    // 'p1''p2''p3'`.
    category: "yaml_secret",
    re: new RegExp(
      `(^[ \\t]*(?:-[ \\t]+)*(?:(["'])${YAML_SENSITIVE_KEY_SRC}\\2|${YAML_SENSITIVE_KEY_SRC})[ \\t]*:[ \\t]*)"(?:\\\\[\\s\\S]|[^"\\\\])*"(?:(?:"(?:\\\\[\\s\\S]|[^"\\\\])*")|(?:'(?:''|\\\\'(?![ \\t]*(?:[,}\\];\\r\\n]|$))|[^'\\r\\n])*')|${SHELL_ESC_SRC}|${SHELL_TAIL_PLAIN_SRC})*`,
      "gim",
    ),
    replace: (match, lead) => `${lead}"[REDACTED]"`,
  },
  {
    category: "yaml_secret",
    re: new RegExp(
      `(^[ \\t]*(?:-[ \\t]+)*(?:(["'])${YAML_SENSITIVE_KEY_SRC}\\2|${YAML_SENSITIVE_KEY_SRC})[ \\t]*:[ \\t]*)'(?:''|\\\\'(?![ \\t]*(?:[,}\\];\\r\\n]|$))|[^'])*'(?:(?:"(?:\\\\[\\s\\S]|[^"\\\\])*")|(?:'(?:''|\\\\'(?![ \\t]*(?:[,}\\];\\r\\n]|$))|[^'\\r\\n])*')|${SHELL_ESC_SRC}|${SHELL_TAIL_PLAIN_SRC})*`,
      "gim",
    ),
    replace: (match, lead) => `${lead}'[REDACTED]'`,
  },
  {
    category: "yaml_secret",
    // Unterminated quote or plain value: the scalar runs to the end of the
    // line. Matched after the terminated forms above, which already win.
    re: new RegExp(
      `(^[ \\t]*(?:-[ \\t]+)*(?:(["'])${YAML_SENSITIVE_KEY_SRC}\\2|${YAML_SENSITIVE_KEY_SRC})[ \\t]*:[ \\t]*)[^\\r\\n]*$`,
      "gim",
    ),
    replace: (_match, lead) => `${lead}[REDACTED]`,
  },
  {
    // JSON values are fully-escaped strings: a quote inside the value is a
    // `\"` escape, so only an unescaped closing quote ends the scan — a
    // `tail_secret"` fragment after an escaped quote must not leak. A
    // malformed tail glued to the closing quote (no comma/brace between)
    // belongs to the same word and must not leak either.
    category: "json_secret",
    re: /(["'](?:authorization|api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|auth[_-]?token|bot[_-]?token|client[_-]?secret|webhook[_-]?secret|signing[_-]?secret|private[_-]?key|password|passwd|secret|token)["']\s*:\s*)(?:"(?:\\[^\r\n]|[^"\\\r\n])*"|'(?:''|\\'(?![ \t]*(?:[,}\];\r\n]|$))|[^'\r\n])*')(?:[^\s"'`,;{}[\]]+)*/gi,
    replace: (match, lead) => {
      const q = match[lead.length];
      return `${lead}${q}[REDACTED]${q}`;
    },
  },
  {
    category: "json_secret",
    re: /(["'](?:authorization|api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|auth[_-]?token|bot[_-]?token|client[_-]?secret|webhook[_-]?secret|signing[_-]?secret|private[_-]?key|password|passwd|secret|token)["']\s*:\s*)(?:"(?:\\.|[^"\\\r\n])*"|'(?:''|\\'(?![ \t]*(?:[,}\];\r\n]|$))|[^'\r\n])*')/gi,
    replace: (match, lead) => {
      const q = match[lead.length];
      return `${lead}${q}[REDACTED]${q}`;
    },
  },
];

function stripPosixLineContinuationsForShell(str) {
  let norm = "";
  const map = [];
  let quote = "";
  let i = 0;
  while (i < str.length) {
    const ch = str[i];
    if (!quote && ch === "#") {
      const prev = i > 0 ? str[i - 1] : "";
      const isWordStart = i === 0
        || /[\s;&|()]/.test(prev)
        || (prev === "{" && (i < 2 || str[i - 2] !== "$"));
      if (isWordStart) {
        while (i < str.length && str[i] !== "\n" && str[i] !== "\r") {
          map.push(i);
          norm += str[i];
          i += 1;
        }
        continue;
      }
    }
    if (ch === "\\") {
      let bsEnd = i;
      while (bsEnd < str.length && str[bsEnd] === "\\") bsEnd += 1;
      const bsCount = bsEnd - i;
      const isCrLf = str[bsEnd] === "\r" && str[bsEnd + 1] === "\n";
      const isLf = str[bsEnd] === "\n";
      if ((bsCount % 2 === 1) && (isCrLf || isLf)) {
        for (let k = i; k < bsEnd - 1; k += 1) {
          map.push(k);
          norm += "\\";
        }
        i = bsEnd + (isCrLf ? 2 : 1);
        continue;
      }
      for (let k = i; k < bsEnd; k += 1) {
        map.push(k);
        norm += "\\";
      }
      i = bsEnd;
      if (bsCount % 2 === 1 && i < str.length && str[i] !== "\r" && str[i] !== "\n") {
        map.push(i);
        norm += str[i];
        i += 1;
      }
      continue;
    }
    if (ch === "\n" || ch === "\r") {
      quote = "";
    } else if (!quote && (ch === '"' || ch === "'")) {
      if (!(ch === "'" && i > 0 && /[A-Za-z0-9]/.test(str[i - 1]) && i + 1 < str.length && /[A-Za-z]/.test(str[i + 1]))) {
        quote = ch;
      }
    } else if (quote && ch === quote) {
      quote = "";
    }
    map.push(i);
    norm += ch;
    i += 1;
  }
  map.push(str.length);
  return { norm, map };
}

function scanShellSingleQuotedSpan(text, openQuoteIdx, outerQuote = "") {
  let j = openQuoteIdx + 1;
  let firstNewlineIdx = -1;
  while (j < text.length) {
    const ch = text[j];
    if (ch === "\r" || ch === "\n") {
      if (firstNewlineIdx === -1) firstNewlineIdx = j;
      j += 1;
      continue;
    }
    if (outerQuote === '"' && ch === "\\") {
      j += (j + 1 < text.length && text[j + 1] !== "\r" && text[j + 1] !== "\n") ? 2 : 1;
      continue;
    }
    if (ch === "'" && text[j + 1] === "'") {
      j += 2;
      continue;
    }
    if (ch === "'") return { end: j + 1, closed: true };
    j += 1;
  }
  return { end: firstNewlineIdx !== -1 ? firstNewlineIdx : j, closed: false };
}

function scanShellCmdSubSpan(text, dollarIdx, outerQuote = "") {
  let j = dollarIdx + 2;
  let parenDepth = 0;
  let firstNewlineIdx = -1;
  while (j < text.length) {
    const ch = text[j];
    if (ch === "\r" || ch === "\n") {
      if (firstNewlineIdx === -1) firstNewlineIdx = j;
      j += 1;
      continue;
    }
    if (ch === "\\") {
      if (text[j + 1] === "\r" && text[j + 2] === "\n") { j += 3; continue; }
      if (text[j + 1] === "\n") { j += 2; continue; }
      j += (j + 1 < text.length) ? 2 : 1;
      continue;
    }
    if (ch === "'") {
      const sq = scanShellSingleQuotedSpan(text, j, outerQuote);
      if (!sq.closed) return { end: firstNewlineIdx !== -1 ? firstNewlineIdx : sq.end, closed: false };
      j = sq.end;
      continue;
    }
    if (ch === '"') {
      const dq = scanShellDoubleQuotedSpan(text, j, outerQuote);
      if (!dq.closed) return { end: firstNewlineIdx !== -1 ? firstNewlineIdx : dq.end, closed: false };
      j = dq.end;
      continue;
    }
    if (ch === "$" && text[j + 1] === "(") {
      const nested = scanShellCmdSubSpan(text, j, outerQuote);
      if (!nested.closed) return { end: firstNewlineIdx !== -1 ? firstNewlineIdx : nested.end, closed: false };
      j = nested.end;
      continue;
    }
    if (ch === "(") {
      parenDepth += 1;
      j += 1;
      continue;
    }
    if (ch === ")") {
      if (parenDepth === 0) return { end: j + 1, closed: true };
      parenDepth -= 1;
      j += 1;
      continue;
    }
    j += 1;
  }
  return { end: firstNewlineIdx !== -1 ? firstNewlineIdx : j, closed: false };
}

function scanShellDoubleQuotedSpan(text, openQuoteIdx, outerQuote = "") {
  let j = openQuoteIdx + 1;
  let firstNewlineIdx = -1;
  while (j < text.length) {
    const ch = text[j];
    if (ch === "\r" || ch === "\n") {
      if (firstNewlineIdx === -1) firstNewlineIdx = j;
      j += 1;
      continue;
    }
    if (ch === "\\") {
      if (text[j + 1] === "\r" && text[j + 2] === "\n") { j += 3; continue; }
      if (text[j + 1] === "\n") { j += 2; continue; }
      j += (j + 1 < text.length) ? 2 : 1;
      continue;
    }
    if (ch === "$" && text[j + 1] === "(") {
      const nested = scanShellCmdSubSpan(text, j, outerQuote);
      j = nested.end;
      if (!nested.closed) return { end: firstNewlineIdx !== -1 ? firstNewlineIdx : j, closed: false };
      continue;
    }
    if (ch === '"') return { end: j + 1, closed: true };
    j += 1;
  }
  return { end: firstNewlineIdx !== -1 ? firstNewlineIdx : j, closed: false };
}

function detectEnclosingQuote(text, matchStart) {
  const lineStart = text.lastIndexOf("\n", matchStart - 1) + 1;
  const frames = [{ quote: "", kind: "root", parenDepth: 0 }];
  for (let i = lineStart; i < matchStart; i += 1) {
    const ch = text[i];
    const top = frames[frames.length - 1];
    if (!top.quote) {
      if (ch === "#") {
        const prev = i > lineStart ? text[i - 1] : "";
        const isWordStart = i === lineStart
          || /[\s;&|()]/.test(prev)
          || (prev === "{" && (i < lineStart + 2 || text[i - 2] !== "$"));
        if (isWordStart) break;
      }
      if (ch === "\\") {
        if (text[i + 1] === "\r" && text[i + 2] === "\n") { i += 2; continue; }
        i += 1;
        continue;
      }
      if (ch === "$" && text[i + 1] === "(") {
        frames.push({ quote: "", kind: "cmdsub", parenDepth: 0 });
        i += 1;
        continue;
      }
      if (ch === "(" && top.kind === "cmdsub") {
        top.parenDepth += 1;
        continue;
      }
      if (ch === ")" && top.kind === "cmdsub") {
        if (top.parenDepth > 0) {
          top.parenDepth -= 1;
        } else if (frames.length > 1) {
          frames.pop();
        }
        continue;
      }
      if (ch === '"' || ch === "'") {
        if (ch === "'" && i > lineStart && /[A-Za-z0-9]/.test(text[i - 1]) && i + 1 < matchStart && /[A-Za-z]/.test(text[i + 1])) {
          continue;
        }
        top.quote = ch;
      }
    } else if (top.quote === '"') {
      if (ch === "\\") {
        if (text[i + 1] === "\r" && text[i + 2] === "\n") { i += 2; continue; }
        i += 1;
        continue;
      }
      // Valid JSON spans are already isolated and structured-redacted by
      // redactJsonSpans(), so `$(` inside double quotes follows pure POSIX
      // shell quoting semantics here.
      if (ch === "$" && text[i + 1] === "(") {
        frames.push({ quote: "", kind: "cmdsub", parenDepth: 0 });
        i += 1;
        continue;
      }
      if (ch === '"') top.quote = "";
    } else if (top.quote === "'") {
      if (ch === "'" && text[i + 1] === "'") {
        i += 1;
        continue;
      }
      if (ch === "\\") {
        i += 1;
        continue;
      }
      if (ch === "'") top.quote = "";
    }
  }
  const top = frames[frames.length - 1];
  let outerQuote = "";
  for (let idx = frames.length - 2; idx >= 0; idx -= 1) {
    if (frames[idx].quote) {
      outerQuote = frames[idx].quote;
      break;
    }
  }
  return {
    quote: top.quote,
    inCmdSub: top.kind === "cmdsub",
    outerQuote,
  };
}

function scanShellSecretValue(text, start, ctx) {
  if (start >= text.length) return 0;
  const enclosingQuote = typeof ctx === "string" ? ctx : (ctx?.quote || "");
  const inCmdSub = typeof ctx === "object" && Boolean(ctx?.inCmdSub);
  const outerQuote = typeof ctx === "object" ? (ctx?.outerQuote || "") : "";
  if (!enclosingQuote) {
    // Top-level or `$(...)` shell word scanner: handles POSIX line
    // continuations, nested `$(...)` inside double-quoted values, single-quoted
    // segments, glued segments, and JSON-escaped `\"...\"` inside outer double quotes.
    let i = start;
    while (i < text.length) {
      const ch = text[i];
      if (ch === "\r" || ch === "\n") break;
      if (inCmdSub && ch === ")") break;
      if (ch === " " || ch === "\t" || ch === ";" || ch === "|" || ch === "&" || ch === "<" || ch === ">" || ch === "`") break;
      if (!inCmdSub && (ch === ")" || ch === "(")) break;
      if (ch === "$" && text[i + 1] === "(") {
        const sub = scanShellCmdSubSpan(text, i, outerQuote);
        i = sub.end;
        continue;
      }
      if (ch === "\\") {
        if (text[i + 1] === "\r" && text[i + 2] === "\n") { i += 3; continue; }
        if (text[i + 1] === "\n") { i += 2; continue; }
        if (outerQuote === '"' && text[i + 1] === '"') {
          let j = i + 2;
          let closed = false;
          while (j < text.length && text[j] !== "\r" && text[j] !== "\n" && text[j] !== '"') {
            if (text[j] === "\\") {
              if (text[j + 1] === '"') { j += 2; closed = true; break; }
              if (text[j + 1] === "\\" && text[j + 2] === "\\" && text[j + 3] === '"') { j += 4; continue; }
              j += Math.min(2, text.length - j);
              continue;
            }
            j += 1;
          }
          if (closed) { i = j; continue; }
        }
        i += (i + 1 < text.length) ? 2 : 1;
        continue;
      }
      if (ch === '"') {
        const dq = scanShellDoubleQuotedSpan(text, i, outerQuote);
        if (dq.closed) {
          i = dq.end;
          continue;
        }
        if (!inCmdSub && outerQuote === '"') break;
        i = dq.end;
        continue;
      }
      if (ch === "'") {
        const sq = scanShellSingleQuotedSpan(text, i, outerQuote);
        if (sq.closed) {
          i = sq.end;
          continue;
        }
        if (!inCmdSub && outerQuote === "'") break;
        i = sq.end;
        continue;
      }
      i += 1;
    }
    return i - start;
  }
  let i = start;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "\r" || ch === "\n") break;
    if (ch === " " || ch === "\t" || ch === ";" || ch === "|" || ch === "&" || ch === "<" || ch === ">" || ch === "`") break;
    if (enclosingQuote === '"') {
      if (ch === '"') break;
      if (ch === "\\") {
        if (text[i + 1] === "\r" && text[i + 2] === "\n") { i += 3; continue; }
        if (text[i + 1] === "\n") { i += 2; continue; }
        if (text[i + 1] === '"') {
          let j = i + 2;
          let closed = false;
          while (j < text.length && text[j] !== "\r" && text[j] !== "\n" && text[j] !== '"') {
            if (text[j] === "\\") {
              if (text[j + 1] === '"') {
                j += 2;
                closed = true;
                break;
              }
              if (text[j + 1] === "\\" && text[j + 2] === "\\" && text[j + 3] === '"') {
                j += 4;
                continue;
              }
              j += Math.min(2, text.length - j);
              continue;
            }
            j += 1;
          }
          if (closed) {
            i = j;
            continue;
          }
        }
        i += (i + 1 < text.length) ? 2 : 1;
        continue;
      }
      if (ch === "'") {
        let j = i + 1;
        while (j < text.length && text[j] !== "\r" && text[j] !== "\n" && text[j] !== '"') {
          if (text[j] === "\\") {
            j += (j + 1 < text.length && text[j + 1] !== "\r" && text[j + 1] !== "\n") ? 2 : 1;
            continue;
          }
          if (text[j] === "'") {
            if (text[j + 1] === "'") {
              j += 2;
              continue;
            }
            j += 1;
            break;
          }
          j += 1;
        }
        i = j;
        continue;
      }
      i += 1;
      continue;
    }
    if (ch === "'") {
      if (text[i + 1] === "'") {
        i += 2;
        continue;
      }
      break;
    }
    if (ch === "\\") {
      if (i + 1 < text.length && text[i + 1] !== "\r" && text[i + 1] !== "\n") {
        i += 2;
        continue;
      }
      i += 1;
      continue;
    }
    if (ch === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== "\r" && text[j] !== "\n") {
        if (text[j] === "\\") {
          j += (j + 1 < text.length && text[j + 1] !== "\r" && text[j + 1] !== "\n") ? 2 : 1;
          continue;
        }
        if (text[j] === "'") {
          if (text[j + 1] === "'") {
            j += 2;
            continue;
          }
          break;
        }
        if (text[j] === '"') {
          j += 1;
          break;
        }
        j += 1;
      }
      i = j;
      continue;
    }
    i += 1;
  }
  return i - start;
}

function redactShellSecretValues(text, leadRe, pureRedactedRe) {
  const { norm, map } = stripPosixLineContinuationsForShell(text);
  let out = "";
  let normCursor = 0;
  let origCursor = 0;
  let hits = 0;
  leadRe.lastIndex = 0;
  let m;
  while ((m = leadRe.exec(norm)) !== null) {
    const matchStart = m.index;
    if (matchStart < normCursor) {
      leadRe.lastIndex = normCursor;
      continue;
    }
    const lead = m[0];
    const valStart = matchStart + lead.length;
    const quoteCtx = detectEnclosingQuote(norm, matchStart);
    const valLen = scanShellSecretValue(norm, valStart, quoteCtx);
    if (valLen <= 0) continue;
    const valEnd = valStart + valLen;
    const origStart = map[matchStart];
    const origEnd = map[valEnd];
    const rawVal = norm.slice(valStart, valEnd);
    const trimmed = rawVal.trim();
    const unquoted = (
      trimmed.length >= 2
      && ((trimmed[0] === '"' && trimmed[trimmed.length - 1] === '"')
        || (trimmed[0] === "'" && trimmed[trimmed.length - 1] === "'"))
    ) ? trimmed.slice(1, -1).trim() : trimmed;
    if (pureRedactedRe.test(unquoted)) {
      out += text.slice(origCursor, origEnd);
      normCursor = valEnd;
      origCursor = origEnd;
      leadRe.lastIndex = normCursor;
      continue;
    }
    const first = rawVal[0];
    const keepQuote = (first === '"' || first === "'") && first !== quoteCtx.quote;
    const replacement = keepQuote ? `${lead}${first}[REDACTED]${first}` : `${lead}[REDACTED]`;
    const original = text.slice(origStart, origEnd);
    if (replacement === original) {
      out += text.slice(origCursor, origEnd);
      normCursor = valEnd;
      origCursor = origEnd;
      leadRe.lastIndex = normCursor;
      continue;
    }
    out += text.slice(origCursor, origStart) + replacement;
    normCursor = valEnd;
    origCursor = origEnd;
    leadRe.lastIndex = normCursor;
    if (!original.includes("[REDACTED")) {
      hits += 1;
    }
  }
  if (normCursor === 0) return { text, hits: 0 };
  out += text.slice(origCursor);
  return { text: out, hits };
}

// Redacts a YAML block scalar value (secret: | / >- / |2 …) together with its
// indented body lines. Returns null when no block scalar follows the key.
function redactYamlBlockScalar(text, sensitiveKeyRe) {
  const lineTerm = text.indexOf("\n");
  if (lineTerm === -1) return null;
  const cr = lineTerm > 0 && text[lineTerm - 1] === "\r";
  const line = text.slice(0, cr ? lineTerm - 1 : lineTerm);
  const keyMatch = line.match(/^([ \t]*(?:-[ \t]+)*)(["']?)((?:authorization|api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|auth[_-]?token|bot[_-]?token|client[_-]?secret|webhook[_-]?secret|signing[_-]?secret|private[_-]?key|password|passwd|secret|token))\2[ \t]*:[ \t]*([|>][+-]?\d*[+-]?\s*(?:#[^\r\n]*)?)\s*$/i);
  if (!keyMatch) return null;
  const prefix = keyMatch[1];
  const quote = keyMatch[2] || "";
  const key = keyMatch[3].toLowerCase();
  if (!sensitiveKeyRe.test(key)) {
    sensitiveKeyRe.lastIndex = 0;
    return null;
  }
  sensitiveKeyRe.lastIndex = 0;
  const baseIndent = prefix.match(/^[ \t]*/)[0].length;
  const keyIndent = prefix.length;
  const hasListPrefix = keyIndent > baseIndent;
  let minBlockIndent = hasListPrefix ? null : baseIndent + 1;
  let hasContent = false;
  let pos = lineTerm + 1;
  let endsWithNewline = true;
  while (pos < text.length) {
    const eol = text.indexOf("\n", pos);
    const hasNl = eol !== -1;
    const rawEnd = hasNl ? (eol > pos && text[eol - 1] === "\r" ? eol - 1 : eol) : text.length;
    const raw = text.slice(pos, rawEnd);
    const blank = raw.length === 0 || /^[ \t]+$/.test(raw);
    if (blank) {
      // keep blank lines inside the block scalar
    } else {
      const leading = raw.match(/^[ \t]*/)[0].length;
      if (minBlockIndent === null) {
        if (leading > keyIndent) {
          minBlockIndent = keyIndent + 1;
        } else if (
          leading > baseIndent
          && !/^[ \t]*-(?:[ \t]|$)/.test(raw)
          && !/^[ \t]*(?:["'][^"'\r\n]+["']|[^:\s#][^:\r\n]*)\s*:(?:[ \t]|$)/.test(raw)
        ) {
          minBlockIndent = leading;
        } else {
          break;
        }
      }
      if (leading >= minBlockIndent) {
        hasContent = true;
      } else {
        break;
      }
    }
    pos = hasNl ? eol + 1 : text.length;
    endsWithNewline = hasNl;
  }
  if (!hasContent) return null;
  return {
    consumed: pos,
    replaced: `${prefix}${quote}${keyMatch[3]}${quote}: [REDACTED]${endsWithNewline ? (cr ? "\r\n" : "\n") : ""}`,
  };
}

const YAML_BLOCK_KEY_RE = /^(?:authorization|api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|auth[_-]?token|bot[_-]?token|client[_-]?secret|webhook[_-]?secret|signing[_-]?secret|private[_-]?key|password|passwd|secret|token)$/i;

function redactYamlBlockScalars(input) {
  const text = String(input ?? "");
  let out = "";
  let pos = 0;
  let hits = 0;
  while (pos < text.length) {
    const probe = redactYamlBlockScalar(text.slice(pos), YAML_BLOCK_KEY_RE);
    if (!probe) {
      const lineTerm = text.indexOf("\n", pos);
      const end = lineTerm === -1 ? text.length : lineTerm + 1;
      out += text.slice(pos, end);
      pos = end;
      continue;
    }
    out += probe.replaced;
    pos += probe.consumed;
    hits += 1;
  }
  return { text: out, hits };
}

const REDACTED_PATH_TOKEN = "<PATH>";

const PATH_RULES = [
  {
    // Backtick-quoted UNC paths may contain spaces: `\\srv\share\dir name\a.txt`
    re: /`((?:\\\\|\/\/)[^`\r\n]+)`/g,
    replace: "`<PATH>`",
  },
  {
    // Windows inline-code paths may contain spaces: `C:\Users\alice\My Docs\a.txt`
    re: /`([A-Za-z]:[\\/](?:[^`\\\r\n]|\\[^`\r\n])+)`/g,
    replace: "`<PATH>`",
  },
  {
    // Quoted UNC / forward-slash UNC paths: "\\server\share\dir name\a.txt"
    re: /(["'])((?:\\\\|\/\/)[^\r\n"']+?)\1/g,
    replace: "$1<PATH>$1",
  },
  {
    re: /(["'])((?:\/(?:Users|Volumes|private|home|var|opt|etc|srv|mnt|media|tmp|workspace)\/|\/root\/|[A-Za-z]:[\\/])[^"'\r\n]+)\1/g,
    replace: "$1<PATH>$1",
  },
  {
    re: /(?<=^|[\s=:(["'`,;*]|file:\/\/)\/(?:Users|Volumes|private|mnt|media|opt|srv|etc|tmp|workspace)\/[^\s"'`<>\\]*/g,
    replace: REDACTED_PATH_TOKEN,
  },
  {
    re: /(?<=^|[\s=:(["'`,;*]|file:\/\/)(?:\/(?:home|var)\/[^\s"'`<>\\]*|\/root(?:\/[^\s"'`<>\\]*)?)/g,
    replace: REDACTED_PATH_TOKEN,
  },
  {
    // Bare UNC: \\server\share\a.txt (quoted variant already handled above)
    re: /(?<=^|[\s=:(["'`,;*])\\\\(?:[^\s"'`<>|\\]+\\{1,2})+[^\s"'`<>|\\]+/g,
    replace: REDACTED_PATH_TOKEN,
  },
  {
    // Forward-slash UNC, must not swallow https:// URLs
    re: /(?<=^|[\s=:(["'`,;*])(?<![A-Za-z][A-Za-z0-9+.-]{0,31}:)\/\/[^\s"'`<>|/]+\/[^\s"'`<>|/]+(?:\/[^\s"'`<>|/]+)*/g,
    replace: REDACTED_PATH_TOKEN,
  },
  {
    re: /(?<=^|[\s=:(["'`,;*])[A-Za-z]:[\\/](?:[^\s"'`<>:]*[\\/])*[^\s"'`<>:]+/g,
    replace: REDACTED_PATH_TOKEN,
  },
];

const JSON_SENSITIVE_KEY_RE = /^(?:authorization|proxy[_-]?authorization|x[_-]?api[_-]?key|x[_-]?auth[_-]?token|api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|auth[_-]?token|session[_-]?token|bot[_-]?token|client[_-]?secret|webhook[_-]?secret|signing[_-]?secret|private[_-]?key|credentials?|cookie|password|passwd|secret|token)$/i;

function findJsonSpanEnd(text, start) {
  const open = text[start];
  if (open !== "{" && open !== "[") return -1;
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (ch === "\\") {
        i += 1;
        continue;
      }
      if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "{" || ch === "[") {
      depth += 1;
    } else if (ch === "}" || ch === "]") {
      depth -= 1;
      if (depth === 0) return i + 1;
      if (depth < 0) return -1;
    }
  }
  return -1;
}

function redactJsonSpans(text, options, pureRedactedRe) {
  const jsonDepth = Number(options?._jsonDepth) || 0;
  if (jsonDepth >= 6 || (!text.includes("{") && !text.includes("["))) {
    return { text, secretHits: 0, pathHits: 0, categories: {}, placeholders: [] };
  }
  let marker = "\uE000EKDJSON";
  while (text.includes(marker)) marker += "_";
  const placeholders = [];
  let secretHits = 0;
  let pathHits = 0;
  const categories = {};
  let out = "";
  let i = 0;
  let copiedFrom = 0;

  const skipJsonWs = (raw, p) => {
    while (p < raw.length && (raw[p] === " " || raw[p] === "\t" || raw[p] === "\r" || raw[p] === "\n")) p += 1;
    return p;
  };
  const readJsonStrEnd = (raw, p) => {
    let j = p + 1;
    while (j < raw.length) {
      if (raw[j] === "\\") { j += 2; continue; }
      if (raw[j] === '"') return j + 1;
      j += 1;
    }
    return raw.length;
  };
  const redactValidJsonInPlace = raw => {
    const edits = [];
    const stack = [{ kind: "value", parentKey: "", inSensitive: false }];
    let p = 0;

    const redactKeyToken = (keyStart, keyEnd) => {
      const key = JSON.parse(raw.slice(keyStart, keyEnd));
      const subKey = redactSensitiveContent(key, { ...options, _jsonDepth: jsonDepth + 1 });
      if (subKey.secretHits > 0) {
        secretHits += subKey.secretHits;
        for (const [ck, count] of Object.entries(subKey.categories || {})) {
          categories[ck] = (categories[ck] || 0) + count;
        }
      }
      if (subKey.pathHits > 0) {
        pathHits += subKey.pathHits;
      }
      if (subKey.text !== key) {
        edits.push({ start: keyStart, end: keyEnd, replacement: JSON.stringify(subKey.text) });
      }
      return key;
    };

    while (stack.length > 0) {
      const frame = stack.pop();
      p = skipJsonWs(raw, p);
      if (p >= raw.length) break;
      if (frame.kind === "objNext") {
        if (raw[p] === ",") {
          p = skipJsonWs(raw, p + 1);
          const keyEnd = readJsonStrEnd(raw, p);
          const key = redactKeyToken(p, keyEnd);
          p = skipJsonWs(raw, keyEnd);
          if (raw[p] === ":") p += 1;
          stack.push({ kind: "objNext", inSensitive: frame.inSensitive });
          stack.push({ kind: "value", parentKey: key, inSensitive: frame.inSensitive });
        } else if (raw[p] === "}") {
          p += 1;
        }
        continue;
      }
      if (frame.kind === "arrNext") {
        if (raw[p] === ",") {
          p += 1;
          stack.push({ kind: "arrNext", inSensitive: frame.inSensitive });
          stack.push({ kind: "value", parentKey: "", inSensitive: frame.inSensitive });
        } else if (raw[p] === "]") {
          p += 1;
        }
        continue;
      }
      const isSensitive = Boolean(frame.inSensitive || (frame.parentKey && JSON_SENSITIVE_KEY_RE.test(frame.parentKey)));
      const c = raw[p];
      if (c === '"') {
        const end = readJsonStrEnd(raw, p);
        const val = JSON.parse(raw.slice(p, end));
        if (isSensitive) {
          if (!pureRedactedRe.test(val.trim())) {
            secretHits += 1;
            categories.json_secret = (categories.json_secret || 0) + 1;
            edits.push({ start: p, end, replacement: '"[REDACTED]"' });
          }
        } else {
          const sub = redactSensitiveContent(val, { ...options, _jsonDepth: jsonDepth + 1 });
          if (sub.secretHits > 0) {
            secretHits += sub.secretHits;
            for (const [k, count] of Object.entries(sub.categories || {})) {
              categories[k] = (categories[k] || 0) + count;
            }
          }
          if (sub.pathHits > 0) {
            pathHits += sub.pathHits;
          }
          if (sub.text !== val) {
            edits.push({ start: p, end, replacement: JSON.stringify(sub.text) });
          }
        }
        p = end;
        continue;
      }
      if (c === "{") {
        p = skipJsonWs(raw, p + 1);
        if (raw[p] === "}") {
          p += 1;
          continue;
        }
        const keyEnd = readJsonStrEnd(raw, p);
        const key = redactKeyToken(p, keyEnd);
        p = skipJsonWs(raw, keyEnd);
        if (raw[p] === ":") p += 1;
        stack.push({ kind: "objNext", inSensitive: isSensitive });
        stack.push({ kind: "value", parentKey: key, inSensitive: isSensitive });
        continue;
      }
      if (c === "[") {
        p = skipJsonWs(raw, p + 1);
        if (raw[p] === "]") {
          p += 1;
          continue;
        }
        stack.push({ kind: "arrNext", inSensitive: isSensitive });
        stack.push({ kind: "value", parentKey: "", inSensitive: isSensitive });
        continue;
      }
      const primStart = p;
      while (p < raw.length && !/[\s,}\]]/.test(raw[p])) p += 1;
      const primRaw = raw.slice(primStart, p);
      if (
        isSensitive
        && (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(primRaw) || /^(?:true|false|null)$/.test(primRaw))
      ) {
        secretHits += 1;
        categories.json_secret = (categories.json_secret || 0) + 1;
        edits.push({ start: primStart, end: p, replacement: '"[REDACTED]"' });
      }
    }
    if (edits.length === 0) return raw;
    let built = "";
    let cur = 0;
    for (const e of edits) {
      built += raw.slice(cur, e.start) + e.replacement;
      cur = e.end;
    }
    return built + raw.slice(cur);
  };

  while (i < text.length) {
    const ch = text[i];
    if (ch === "{" || ch === "[") {
      const end = findJsonSpanEnd(text, i);
      if (end > i + 1) {
        const raw = text.slice(i, end);
        let ok = false;
        try {
          const parsed = JSON.parse(raw);
          ok = Boolean(parsed && typeof parsed === "object");
        } catch {
          ok = false;
        }
        if (ok) {
          const serialized = redactValidJsonInPlace(raw);
          const token = `${marker}${placeholders.length}\uE001`;
          placeholders.push({ token, replacement: serialized });
          out += text.slice(copiedFrom, i) + token;
          copiedFrom = end;
          i = end;
          continue;
        }
      }
    }
    i += 1;
  }

  if (placeholders.length === 0) {
    return { text, secretHits: 0, pathHits: 0, categories: {}, placeholders: [] };
  }
  out += text.slice(copiedFrom);
  return { text: out, secretHits, pathHits, categories, placeholders };
}

export function redactSensitiveContent(input, options = {}) {
  const redactPaths = options?.redactPaths !== false;
  let text = String(input ?? "");
  let secretHits = 0;
  let pathHits = 0;
  const categories = {};

  const PURE_REDACTED_VALUE_RE = /^(?:(?:Bearer|Basic|Token|Digest)\s+)?["']?\[REDACTED(?:_[A-Z_]+)?\]["']?$/i;

  const blockResult = redactYamlBlockScalars(text);
  text = blockResult.text;
  if (blockResult.hits > 0) {
    secretHits += blockResult.hits;
    categories.yaml_block_secret = (categories.yaml_block_secret || 0) + blockResult.hits;
  }

  const jsonResult = redactJsonSpans(text, options, PURE_REDACTED_VALUE_RE);
  text = jsonResult.text;
  if (jsonResult.secretHits > 0) {
    secretHits += jsonResult.secretHits;
    for (const [k, count] of Object.entries(jsonResult.categories)) {
      categories[k] = (categories[k] || 0) + count;
    }
  }
  if (jsonResult.pathHits > 0) {
    pathHits += jsonResult.pathHits;
  }

  const LEAD_VALUE_CATEGORIES = new Set(["yaml_secret", "json_secret", "kv_secret", "cli_flag_secret", "url_query_secret"]);
  const QUOTED_REDACTED_DELIM_RE = /^(["'])(?:(?:Bearer|Basic|Token|Digest)\s+)?\[REDACTED(?:_[A-Z_]+)?\]\1(?=[ \t]*(?:[,}\];]|$)|[ \t]+#)/i;
  for (const rule of SECRET_RULES) {
    rule.re.lastIndex = 0;
    text = text.replace(rule.re, (...args) => {
      const match = args[0];
      if (LEAD_VALUE_CATEGORIES.has(rule.category)) {
        const lead = String(args[1] ?? "");
        const rawVal = match.slice(lead.length).trim();
        const unquoted = (
          rawVal.length >= 2
          && ((rawVal[0] === '"' && rawVal[rawVal.length - 1] === '"')
            || (rawVal[0] === "'" && rawVal[rawVal.length - 1] === "'"))
        ) ? rawVal.slice(1, -1).trim() : rawVal;
        if (
          PURE_REDACTED_VALUE_RE.test(unquoted)
          || (rule.category === "yaml_secret" && QUOTED_REDACTED_DELIM_RE.test(rawVal))
        ) {
          return match;
        }
      } else if (match.includes("[REDACTED")) {
        return match;
      }
      const replacement = typeof rule.replace === "function"
        ? rule.replace(...args)
        : rule.replace.replace(/\$(\d)/g, (_, idx) => {
            const group = args[Number(idx)];
            return group === undefined ? "" : String(group);
          });
      if (replacement === match) return match;
      if (!match.includes("[REDACTED")) {
        secretHits += 1;
        categories[rule.category] = (categories[rule.category] || 0) + 1;
      }
      return replacement;
    });
  }

  for (const [category, leadRe] of [
    ["kv_secret", SHELL_KV_LEAD_RE],
    ["cli_flag_secret", SHELL_CLI_FLAG_LEAD_RE],
  ]) {
    const shellRes = redactShellSecretValues(text, leadRe, PURE_REDACTED_VALUE_RE);
    text = shellRes.text;
    if (shellRes.hits > 0) {
      secretHits += shellRes.hits;
      categories[category] = (categories[category] || 0) + shellRes.hits;
    }
  }

  if (redactPaths) {
    for (const rule of PATH_RULES) {
      rule.re.lastIndex = 0;
      text = text.replace(rule.re, (...args) => {
        const match = args[0];
        if (match.includes(REDACTED_PATH_TOKEN)) return match;
        pathHits += 1;
        if (typeof rule.replace === "function") {
          return rule.replace(...args);
        }
        return rule.replace.replace(/\$(\d)/g, (_, idx) => {
          const group = args[Number(idx)];
          return group === undefined ? "" : String(group);
        });
      });
    }
  }

  for (const item of jsonResult.placeholders) {
    if (text.includes(item.token)) {
      text = text.split(item.token).join(item.replacement);
    }
  }

  return {
    text,
    totalHits: secretHits + pathHits,
    secretHits,
    pathHits,
    categories,
  };
}

// A truncated excerpt may keep a private-key header while losing its body and
// terminator, which would still leak the key type. Redact any dangling
// header after slicing rather than before.
export function stripTruncatedPrivateKeyHead(text) {
  const re = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*$/;
  const match = String(text ?? "").match(re);
  if (!match) return { text: String(text ?? ""), hits: 0 };
  return {
    text: String(text ?? "").replace(re, "[REDACTED_PRIVATE_KEY]"),
    hits: 1,
  };
}

export function redactAndTruncate(input, maxChars = MAX_BOOKMARK_EXCERPT, options = {}) {
  const limit = Math.max(0, Math.floor(Number(maxChars) || 0));
  const full = redactSensitiveContent(input, options);
  if (full.text.length <= limit) {
    return full;
  }
  let text = full.text.slice(0, limit);
  let extraHits = 0;
  const head = stripTruncatedPrivateKeyHead(text);
  if (head.hits > 0) {
    text = head.text;
    extraHits += head.hits;
  }
  const dangling = text.match(/\[REDACTED[A-Z_]*$/);
  if (dangling) {
    text = text.slice(0, text.length - dangling[0].length);
    extraHits += 1;
  }
  return {
    text,
    totalHits: full.totalHits + extraHits,
    secretHits: full.secretHits + extraHits,
    pathHits: full.pathHits,
    categories: full.categories,
  };
}

export function extractTemplateVariables(body) {
  const text = String(body ?? "");
  const out = [];
  const seen = new Set();
  const re = /\{\{\s*([^{}\r\n]{1,48}?)\s*\}\}/g;
  let match;
  while ((match = re.exec(text)) !== null) {
    const name = match[1].trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push(name);
  }
  return out;
}

export function renderTemplate(body, values = {}) {
  const map = values && typeof values === "object" ? values : {};
  return String(body ?? "").replace(/\{\{\s*([^{}\r\n]{1,48}?)\s*\}\}/g, (full, rawName) => {
    const name = String(rawName || "").trim();
    if (!name) return full;
    const val = map[name];
    if (val === undefined || val === null || String(val).trim() === "") {
      return full;
    }
    return String(val);
  });
}

function cleanString(value, maxLen = 200) {
  return String(value ?? "").trim().slice(0, maxLen);
}

function normalizeTags(raw) {
  const list = Array.isArray(raw)
    ? raw
    : String(raw ?? "").split(/[,，\s]+/);
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const tag = String(item ?? "").trim().replace(/^#+/, "").slice(0, 24);
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= 8) break;
  }
  return out;
}

export function normalizeSnippetStore(raw) {
  if (raw === null || raw === undefined) {
    return {
      seeded: true,
      items: STARTER_PROMPTS.map(item => ({ ...item, tags: [...item.tags] })),
    };
  }
  const source = Array.isArray(raw.items) ? raw.items : [];
  const items = [];
  const seen = new Set();
  for (const item of source) {
    if (!item || typeof item !== "object") continue;
    const id = cleanString(item.id, 64) || `pr-${items.length + 1}`;
    if (seen.has(id)) continue;
    const title = cleanString(item.title, 80);
    const body = String(item.body ?? "").trim().slice(0, 8000);
    if (!title || !body) continue;
    seen.add(id);
    items.push({
      id,
      title,
      category: cleanString(item.category, 24) || "通用",
      tags: normalizeTags(item.tags),
      pinned: Boolean(item.pinned),
      body,
      updatedAt: Number.isFinite(Number(item.updatedAt)) ? Number(item.updatedAt) : Date.now(),
      useCount: Math.max(0, Math.floor(Number(item.useCount) || 0)),
    });
    if (items.length >= MAX_PROMPTS) break;
  }
  return { seeded: true, items };
}

function normalizeBookmarks(raw) {
  const source = Array.isArray(raw) ? raw : (Array.isArray(raw?.items) ? raw.items : []);
  const out = [];
  const seen = new Set();
  for (const item of source) {
    if (!item || typeof item !== "object") continue;
    const id = cleanString(item.id, 80);
    if (!id || seen.has(id)) continue;
    const excerptRaw = String(item.excerpt ?? item.redactedExcerpt ?? "").trim();
    if (!excerptRaw) continue;
    seen.add(id);
    const redacted = redactSensitiveContent(excerptRaw.slice(0, MAX_BOOKMARK_EXCERPT), { redactPaths: false });
    out.push({
      id,
      sessionId: cleanString(item.sessionId, 128),
      sessionTitle: cleanString(item.sessionTitle, 100) || "未命名会话",
      messageId: cleanString(item.messageId, 128),
      role: item.role === "user" ? "user" : "assistant",
      excerpt: redacted.text,
      note: cleanString(redactSensitiveContent(item.note || "", { redactPaths: false }).text, 240),
      tags: normalizeTags(item.tags),
      createdAt: Number.isFinite(Number(item.createdAt)) ? Number(item.createdAt) : Date.now(),
    });
    if (out.length >= MAX_BOOKMARKS) break;
  }
  return out;
}

function utf8ByteLength(value) {
  try {
    return new TextEncoder().encode(String(value)).length;
  } catch {
    return String(value).length;
  }
}

function storageChunkKey(base, id) {
  return `${base}:${String(id).replace(/[\s:]+/g, "-")}`;
}

export function buildRedactedMarkdown({
  title = "KimiCode+ 会话摘录",
  sessionId = "",
  messages = [],
  redactPaths = true,
  includeMeta = true,
  exportedAt = new Date(),
} = {}) {
  const safeTitleRes = redactSensitiveContent(title || "KimiCode+ 会话摘录", { redactPaths });
  let secretHits = safeTitleRes.secretHits;
  let pathHits = safeTitleRes.pathHits;
  const blocks = [];

  blocks.push(`# ${safeTitleRes.text}`);
  if (includeMeta) {
    const dt = exportedAt instanceof Date ? exportedAt : new Date(exportedAt);
    const iso = Number.isNaN(dt.getTime()) ? "" : dt.toISOString().replace("T", " ").slice(0, 19);
    const metaParts = [];
    if (sessionId) metaParts.push(`会话 ID: \`${String(sessionId).slice(0, 24)}\``);
    if (iso) metaParts.push(`导出时间: ${iso}`);
    metaParts.push("来源: KimiCode+ 会话摘录（已自动脱敏）");
    blocks.push(`> ${metaParts.join(" · ")}`);
  }
  blocks.push("");

  const list = Array.isArray(messages) ? messages : [];
  list.forEach((msg, index) => {
    const roleLabel = msg?.role === "user" ? "用户" : "助手";
    const headingParts = [`## ${index + 1}. ${roleLabel}`];
    if (msg?.sessionTitle && !sessionId) {
      const st = redactSensitiveContent(msg.sessionTitle, { redactPaths });
      secretHits += st.secretHits;
      pathHits += st.pathHits;
      headingParts.push(`（${st.text}）`);
    }
    blocks.push(headingParts.join(""));
    if (msg?.note) {
      const noteRes = redactSensitiveContent(msg.note, { redactPaths });
      secretHits += noteRes.secretHits;
      pathHits += noteRes.pathHits;
      blocks.push(`> 备注：${noteRes.text}`);
      blocks.push("");
    }
    const bodyRes = redactSensitiveContent(msg?.text ?? msg?.excerpt ?? "", { redactPaths });
    secretHits += bodyRes.secretHits;
    pathHits += bodyRes.pathHits;
    blocks.push(bodyRes.text || "（空内容）");
    blocks.push("");
  });

  if (secretHits > 0 || pathHits > 0) {
    blocks.push("---");
    blocks.push(`_自动脱敏审计：已脱敏 ${secretHits} 处敏感凭据、${pathHits} 处本机路径。_`);
  }

  return {
    markdown: blocks.join("\n").trim() + "\n",
    stats: {
      messageCount: list.length,
      secretHits,
      pathHits,
      totalHits: secretHits + pathHits,
    },
  };
}

function extractMessageText(msg) {
  if (!msg || typeof msg !== "object") return "";
  if (typeof msg.text === "string" && msg.text.trim()) return msg.text.trim();
  if (typeof msg.content === "string" && msg.content.trim()) return msg.content.trim();
  if (Array.isArray(msg.content)) {
    const parts = [];
    for (const block of msg.content) {
      if (typeof block === "string" && block.trim()) {
        parts.push(block.trim());
      } else if (block && typeof block === "object") {
        const t = String(block.type || "").toLowerCase();
        if ((t === "" || t === "text" || t === "output_text" || t === "input_text") && typeof block.text === "string" && block.text.trim()) {
          parts.push(block.text.trim());
        }
      }
    }
    return parts.join("\n\n").trim();
  }
  return "";
}

function extractSessionMessages(view, historyPage) {
  const rawList = [];
  if (Array.isArray(historyPage?.messages) && historyPage.messages.length > 0) {
    rawList.push(...historyPage.messages);
  }
  if (Array.isArray(view?.messages) && view.messages.length > 0) {
    rawList.push(...view.messages);
  } else if (Array.isArray(view?.turns)) {
    for (const turn of view.turns) {
      if (Array.isArray(turn?.messages)) {
        rawList.push(...turn.messages);
      } else {
        if (turn?.userMessage || turn?.prompt) {
          rawList.push({
            id: `${turn.turnId || turn.turn_id || "t"}-u`,
            role: "user",
            text: typeof turn.userMessage === "string" ? turn.userMessage : (turn.prompt || ""),
            createdAt: turn.startedAt || turn.started_at,
          });
        }
        if (turn?.assistantMessage || turn?.response || turn?.text) {
          rawList.push({
            id: `${turn.turnId || turn.turn_id || "t"}-a`,
            role: "assistant",
            text: typeof turn.assistantMessage === "string" ? turn.assistantMessage : (turn.response || turn.text || ""),
            createdAt: turn.endedAt || turn.ended_at || turn.startedAt || turn.started_at,
          });
        }
      }
    }
  }

  const out = [];
  const seen = new Set();
  for (let i = 0; i < rawList.length; i += 1) {
    const item = rawList[i];
    if (!item || typeof item !== "object") continue;
    const roleRaw = String(item.role || item.type || "").toLowerCase();
    if (roleRaw !== "user" && roleRaw !== "user_message" && roleRaw !== "assistant" && roleRaw !== "assistant_message") {
      continue;
    }
    const role = roleRaw.startsWith("user") ? "user" : "assistant";
    const text = extractMessageText(item);
    if (!text) continue;
    const id = String(item.id || item.messageId || item.message_id || `${role}-${i}-${text.slice(0, 24)}`);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      role,
      text,
      at: item.at || item.createdAt || item.created_at || "",
    });
  }
  return out;
}

function generateId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function formatShortTime(ts) {
  const ms = typeof ts === "number" ? ts : Date.parse(String(ts || ""));
  if (!Number.isFinite(ms) || ms <= 0) return "";
  const d = new Date(ms);
  const pad = n => String(n).padStart(2, "0");
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function createIcon(doc, name, size = 14) {
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const paths = ICON_PATHS[name] || ICON_PATHS.bookmark;
  for (const d of paths) {
    const path = doc.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.appendChild(path);
  }
  return svg;
}

function el(doc, tag, className = "", text = "") {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== "" && text !== undefined && text !== null) {
    node.textContent = String(text);
  }
  return node;
}

const COMPOSER_EXCLUDE_SELECTOR = [
  ".ekdp-snip-root",
  ".ekdp-snip-popover",
  ".settings-dialog",
  "[role=\"dialog\"] .settings-tab-list",
  ".ekdp-slot-settings-slot",
  ".ekdp-schema-root",
].join(", ");

function isUsableComposerInput(node) {
  if (!node || typeof node.getBoundingClientRect !== "function") return false;
  if (node.closest?.(".ekdp-snip-root, .ekdp-snip-popover")) return false;
  const rect = node.getBoundingClientRect();
  if (rect.width < 80 || rect.height < 18) return false;
  const style = node.ownerDocument?.defaultView?.getComputedStyle?.(node);
  if (style && (style.display === "none" || style.visibility === "hidden")) return false;
  return true;
}

function isInjectedSlotElement(node) {
  if (!node) return false;
  const cls = typeof node.className === "string" ? node.className : "";
  if (/(?:^|\s)ekdp-slot(?:-[^\s]+)?(?:\s|$)/.test(cls)) return true;
  if (node.dataset?.ekdpPlugin || node.dataset?.ekdpSlot) return true;
  if (typeof node.getAttribute === "function") {
    if (node.getAttribute("data-ekdp-plugin") || node.getAttribute("data-ekdp-slot")) return true;
  }
  return false;
}

function isInsideInjectedSlot(node) {
  if (!node) return false;
  let cur = node;
  while (cur) {
    if (isInjectedSlotElement(cur)) return true;
    cur = cur.parentElement;
  }
  return Boolean(node.closest?.(".ekdp-slot, [class*=\"ekdp-slot\"], [data-ekdp-plugin], [data-ekdp-slot]"));
}

function isHostComposerContainer(node) {
  if (!node || isInjectedSlotElement(node)) return false;
  if (node.closest?.(COMPOSER_EXCLUDE_SELECTOR) || isInsideInjectedSlot(node)) return false;
  const cls = typeof node.className === "string" ? node.className : "";
  if (!cls) return false;
  for (const token of cls.split(/\s+/)) {
    if (!token || token.startsWith("ekdp-")) continue;
    if (token.toLowerCase().includes("composer")) return true;
  }
  return false;
}

function findComposerInputWithin(container) {
  if (!container) return null;
  const nodes = Array.from(
    container.querySelectorAll(
      'textarea:not([readonly]):not([disabled]), [contenteditable="true"]',
    ),
  ).filter(node => isUsableComposerInput(node) && !node.closest?.(COMPOSER_EXCLUDE_SELECTOR) && !isInsideInjectedSlot(node));
  if (nodes.length === 0) return null;
  nodes.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);
  return nodes[0];
}

function findFallbackComposerInput(doc) {
  const candidates = [];
  const hosts = Array.from(doc.querySelectorAll(".composer, .composer-wrap, .composer-box, .composer-shell, .wb-native-composer, [class*=\"composer\"]"));
  for (const host of hosts) {
    if (!isHostComposerContainer(host)) continue;
    const within = findComposerInputWithin(host);
    if (within) candidates.push(within);
  }
  const legacy = doc.querySelector('textarea#chat-message:not([readonly]):not([disabled])');
  if (legacy && isUsableComposerInput(legacy) && !legacy.closest?.(COMPOSER_EXCLUDE_SELECTOR) && !isInsideInjectedSlot(legacy)) {
    candidates.push(legacy);
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);
  return candidates[0];
}

export function findActiveComposerInput(doc, anchorEl = null) {
  if (anchorEl && anchorEl.isConnected) {
    let cur = anchorEl;
    while (cur && cur !== doc && cur !== doc.body) {
      if (isHostComposerContainer(cur)) {
        const within = findComposerInputWithin(cur);
        if (within) return within;
      }
      cur = cur.parentElement;
    }
    const viaClosest = anchorEl.closest?.(".composer, .composer-wrap, .composer-box, .composer-shell, .wb-native-composer");
    if (viaClosest && !isInjectedSlotElement(viaClosest) && !viaClosest.closest?.(COMPOSER_EXCLUDE_SELECTOR) && !isInsideInjectedSlot(viaClosest)) {
      const within = findComposerInputWithin(viaClosest);
      if (within) return within;
    }
  }

  return findFallbackComposerInput(doc);
}

function insertIntoComposerElement(doc, target, text) {
  if (!target) return false;
  const textToInsert = String(text ?? "");
  if (!textToInsert) return false;

  if (target.tagName === "TEXTAREA" || target.tagName === "INPUT") {
    const prev = String(target.value ?? "");
    const start = Number.isFinite(target.selectionStart) ? target.selectionStart : prev.length;
    const end = Number.isFinite(target.selectionEnd) ? target.selectionEnd : prev.length;
    const sep = start > 0 && !/\s$/.test(prev.slice(0, start)) ? "\n" : "";
    const next = prev.slice(0, start) + sep + textToInsert + prev.slice(end);
    const proto = target.tagName === "TEXTAREA"
      ? doc.defaultView?.HTMLTextAreaElement?.prototype
      : doc.defaultView?.HTMLInputElement?.prototype;
    const setter = proto ? Object.getOwnPropertyDescriptor(proto, "value")?.set : null;
    if (typeof setter === "function") {
      setter.call(target, next);
    } else {
      target.value = next;
    }
    const cursor = start + sep.length + textToInsert.length;
    try {
      target.focus();
      target.setSelectionRange(cursor, cursor);
    } catch {}
    target.dispatchEvent(new Event("input", { bubbles: true }));
    target.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  if (target.isContentEditable) {
    try {
      target.focus();
      const win = doc.defaultView;
      const sel = win?.getSelection?.();
      if (sel && sel.rangeCount === 0) {
        const range = doc.createRange();
        range.selectNodeContents(target);
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);
      }
      if (typeof doc.execCommand === "function" && doc.execCommand("insertText", false, textToInsert)) {
        return true;
      }
      const existing = target.textContent || "";
      target.textContent = existing ? `${existing}\n${textToInsert}` : textToInsert;
      target.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

async function copyText(doc, text) {
  const nav = doc.defaultView?.navigator;
  if (nav?.clipboard && typeof nav.clipboard.writeText === "function") {
    try {
      await nav.clipboard.writeText(text);
      return true;
    } catch {}
  }
  try {
    const ta = doc.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "readonly");
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    ta.style.opacity = "0";
    doc.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = typeof doc.execCommand === "function" && doc.execCommand("copy");
    ta.remove();
    return Boolean(ok);
  } catch {
    return false;
  }
}

function wrapCanvasText(ctx2d, text, maxWidth, maxLines = 14) {
  const paragraphs = String(text ?? "").split(/\r?\n/);
  const lines = [];
  for (const para of paragraphs) {
    if (!para) {
      if (lines.length < maxLines) lines.push("");
      continue;
    }
    let current = "";
    for (const ch of para) {
      const next = current + ch;
      if (ctx2d.measureText(next).width > maxWidth && current) {
        lines.push(current);
        current = ch;
        if (lines.length >= maxLines) {
          lines[lines.length - 1] = `${lines[lines.length - 1].slice(0, -1)}…`;
          return lines;
        }
      } else {
        current = next;
      }
    }
    if (current) {
      lines.push(current);
      if (lines.length >= maxLines) {
        lines[lines.length - 1] = `${lines[lines.length - 1].slice(0, -1)}…`;
        return lines;
      }
    }
  }
  return lines;
}

function drawRoundedRect(ctx2d, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx2d.beginPath();
  ctx2d.moveTo(x + radius, y);
  ctx2d.arcTo(x + w, y, x + w, y + h, radius);
  ctx2d.arcTo(x + w, y + h, x, y + h, radius);
  ctx2d.arcTo(x, y + h, x, y, radius);
  ctx2d.arcTo(x, y, x + w, y, radius);
  ctx2d.closePath();
}

function renderShareCardToCanvas(canvas, { title, messages, stats, scheme = "dark", redactPaths = true }) {
  if (!canvas || typeof canvas.getContext !== "function") return false;
  const dpr = Math.min(2, Math.max(1, Number(canvas.ownerDocument?.defaultView?.devicePixelRatio) || 2));
  const logicalW = 720;
  const padX = 36;
  const cardW = logicalW - padX * 2;
  const isLight = scheme === "light";

  const palette = isLight
    ? {
        bgStart: "#f7f9fc",
        bgEnd: "#edf2f8",
        surface: "#ffffff",
        border: "#dbe3ef",
        title: "#111827",
        muted: "#64748b",
        userBg: "#eff6ff",
        userBorder: "#bfdbfe",
        userBadge: "#1d4ed8",
        asstBg: "#f8fafc",
        asstBorder: "#e2e8f0",
        asstBadge: "#0f766e",
        body: "#1e293b",
        sealBg: "#ecfdf5",
        sealText: "#047857",
      }
    : {
        bgStart: "#0f141c",
        bgEnd: "#171f2c",
        surface: "#151c27",
        border: "#263244",
        title: "#f1f5f9",
        muted: "#94a3b8",
        userBg: "#17253d",
        userBorder: "#25406b",
        userBadge: "#60a5fa",
        asstBg: "#19222f",
        asstBorder: "#293548",
        asstBadge: "#34d399",
        body: "#e2e8f0",
        sealBg: "#102a24",
        sealText: "#34d399",
      };

  const measureCtx = canvas.getContext("2d");
  if (!measureCtx) return false;
  measureCtx.font = "14px -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Segoe UI', sans-serif";

  const previewItems = (Array.isArray(messages) ? messages : []).slice(0, 6).map(item => {
    const clean = redactSensitiveContent(item?.text ?? item?.excerpt ?? "", { redactPaths }).text;
    const lines = wrapCanvasText(measureCtx, clean, cardW - 56, 7);
    return {
      role: item?.role === "user" ? "user" : "assistant",
      lines: lines.length > 0 ? lines : ["（空内容）"],
    };
  });

  const safeTitle = redactSensitiveContent(title || "KimiCode+ 对话摘录", { redactPaths }).text.slice(0, 44);
  const headerH = 92;
  const footerH = 56;
  const lineH = 22;
  let bodyH = 0;
  for (const item of previewItems) {
    bodyH += 36 + item.lines.length * lineH + 18;
  }
  if (previewItems.length === 0) bodyH = 90;
  const logicalH = Math.max(260, Math.min(1800, headerH + bodyH + footerH + 36));

  canvas.width = Math.round(logicalW * dpr);
  canvas.height = Math.round(logicalH * dpr);
  canvas.style.width = "100%";
  canvas.style.height = "auto";

  const ctx2d = canvas.getContext("2d");
  if (!ctx2d) return false;
  ctx2d.scale(dpr, dpr);

  const grad = ctx2d.createLinearGradient(0, 0, logicalW, logicalH);
  grad.addColorStop(0, palette.bgStart);
  grad.addColorStop(1, palette.bgEnd);
  ctx2d.fillStyle = grad;
  ctx2d.fillRect(0, 0, logicalW, logicalH);

  drawRoundedRect(ctx2d, 18, 18, logicalW - 36, logicalH - 36, 18);
  ctx2d.fillStyle = palette.surface;
  ctx2d.fill();
  ctx2d.strokeStyle = palette.border;
  ctx2d.lineWidth = 1;
  ctx2d.stroke();

  ctx2d.fillStyle = palette.title;
  ctx2d.font = "600 20px -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Segoe UI', sans-serif";
  ctx2d.fillText(safeTitle, padX, 58);

  const dateStr = new Date().toISOString().slice(0, 10);
  ctx2d.fillStyle = palette.muted;
  ctx2d.font = "12px -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Segoe UI', sans-serif";
  const moreNote = messages.length > 6 ? ` · 展示前 6 / 共 ${messages.length} 条` : ` · 共 ${messages.length} 条摘录`;
  ctx2d.fillText(`KimiCode+ 脱敏分享卡 · ${dateStr}${moreNote}`, padX, 82);

  let y = headerH + 16;
  if (previewItems.length === 0) {
    ctx2d.fillStyle = palette.muted;
    ctx2d.font = "14px -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Segoe UI', sans-serif";
    ctx2d.fillText("请先勾选至少一条消息或书签生成分享卡。", padX, y + 32);
  } else {
    for (const item of previewItems) {
      const boxH = 34 + item.lines.length * lineH + 10;
      const isUser = item.role === "user";
      drawRoundedRect(ctx2d, padX, y, cardW, boxH, 12);
      ctx2d.fillStyle = isUser ? palette.userBg : palette.asstBg;
      ctx2d.fill();
      ctx2d.strokeStyle = isUser ? palette.userBorder : palette.asstBorder;
      ctx2d.lineWidth = 1;
      ctx2d.stroke();

      ctx2d.fillStyle = isUser ? palette.userBadge : palette.asstBadge;
      ctx2d.font = "600 12px -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Segoe UI', sans-serif";
      ctx2d.fillText(isUser ? "USER" : "ASSISTANT", padX + 16, y + 22);

      ctx2d.fillStyle = palette.body;
      ctx2d.font = "14px -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Segoe UI', sans-serif";
      let ly = y + 44;
      for (const line of item.lines) {
        ctx2d.fillText(line, padX + 16, ly);
        ly += lineH;
      }
      y += boxH + 12;
    }
  }

  const footerY = logicalH - footerH;
  const sealText = stats && stats.totalHits > 0
    ? `自动脱敏已启用 · 已隐藏 ${stats.secretHits} 处凭据 / ${stats.pathHits} 处路径`
    : "自动脱敏已启用 · 未检出明文凭据";
  drawRoundedRect(ctx2d, padX, footerY, cardW, 30, 8);
  ctx2d.fillStyle = palette.sealBg;
  ctx2d.fill();
  ctx2d.fillStyle = palette.sealText;
  ctx2d.font = "500 12px -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Segoe UI', sans-serif";
  ctx2d.fillText(sealText, padX + 12, footerY + 19);
  return true;
}

const STYLES = `
.ekdp-snip-root {
  --sn-bg: var(--color-bg, #ffffff);
  --sn-bg-soft: var(--color-bg-secondary, #f5f6f8);
  --sn-surface: var(--color-surface, #ffffff);
  --sn-text: var(--color-text, #14171f);
  --sn-text-sec: var(--color-text-secondary, #5a6270);
  --sn-text-muted: var(--color-text-muted, #7b8494);
  --sn-border: var(--color-border, rgba(15, 23, 42, 0.12));
  --sn-hover: var(--color-hover, rgba(15, 23, 42, 0.05));
  --sn-accent: var(--color-accent, #1783ff);
  --sn-accent-soft: rgba(23, 131, 255, 0.12);
  --sn-ok: #1b8a5a;
  --sn-ok-soft: rgba(27, 138, 90, 0.12);
  --sn-warn: #b86e00;
  --sn-warn-soft: rgba(184, 110, 0, 0.12);
  --sn-danger: #c93b42;
  --sn-danger-soft: rgba(201, 59, 66, 0.12);
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--sn-bg);
  color: var(--sn-text);
  font-size: 13px;
  line-height: 1.48;
  box-sizing: border-box;
}
.ekdp-snip-root[data-scheme="dark"],
.ekdp-snip-popover[data-scheme="dark"] {
  --sn-bg: var(--color-bg, #14171c);
  --sn-bg-soft: var(--color-bg-secondary, #1b2029);
  --sn-surface: var(--color-surface, #1a1f27);
  --sn-text: var(--color-text, #edf2f7);
  --sn-text-sec: var(--color-text-secondary, #a2aec0);
  --sn-text-muted: var(--color-text-muted, #7f8ca0);
  --sn-border: var(--color-border, rgba(255, 255, 255, 0.11));
  --sn-hover: var(--color-hover, rgba(255, 255, 255, 0.06));
  --sn-accent: var(--color-accent, #4da3ff);
  --sn-accent-soft: rgba(77, 163, 255, 0.16);
  --sn-ok: #38c188;
  --sn-ok-soft: rgba(56, 193, 136, 0.16);
  --sn-warn: #f0a83a;
  --sn-warn-soft: rgba(240, 168, 58, 0.16);
  --sn-danger: #f0656d;
  --sn-danger-soft: rgba(240, 101, 109, 0.16);
}
.ekdp-snip-root *, .ekdp-snip-popover * { box-sizing: border-box; }
.ekdp-snip-header {
  padding: 12px 14px 10px;
  border-bottom: 1px solid var(--sn-border);
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex-shrink: 0;
}
.ekdp-snip-title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.ekdp-snip-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
  font-size: 14px;
}
.ekdp-snip-tabs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
  padding: 3px;
  border-radius: 9px;
  background: var(--sn-bg-soft);
  border: 1px solid var(--sn-border);
}
.ekdp-snip-tab {
  border: 0;
  background: transparent;
  color: var(--sn-text-sec);
  padding: 6px 8px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  transition: background 120ms ease, color 120ms ease;
}
.ekdp-snip-tab:hover { color: var(--sn-text); background: var(--sn-hover); }
.ekdp-snip-tab.is-active {
  background: var(--sn-surface);
  color: var(--sn-text);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
}
.ekdp-snip-count {
  font-size: 11px;
  opacity: 0.72;
  font-variant-numeric: tabular-nums;
}
.ekdp-snip-notice {
  margin: 8px 14px 0;
  padding: 7px 10px;
  border-radius: 8px;
  font-size: 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  background: var(--sn-accent-soft);
  color: var(--sn-text);
  border: 1px solid var(--sn-border);
  flex-shrink: 0;
}
.ekdp-snip-notice.is-ok { background: var(--sn-ok-soft); color: var(--sn-ok); }
.ekdp-snip-notice.is-warn { background: var(--sn-warn-soft); color: var(--sn-warn); }
.ekdp-snip-notice.is-danger { background: var(--sn-danger-soft); color: var(--sn-danger); }
.ekdp-snip-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 14px 18px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.ekdp-snip-toolbar {
  display: flex;
  gap: 6px;
  align-items: center;
  flex-wrap: wrap;
}
.ekdp-snip-input, .ekdp-snip-textarea, .ekdp-snip-select {
  width: 100%;
  border: 1px solid var(--sn-border);
  background: var(--sn-surface);
  color: var(--sn-text);
  border-radius: 8px;
  padding: 7px 9px;
  font-size: 12.5px;
  font-family: inherit;
  outline: none;
}
.ekdp-snip-input:focus, .ekdp-snip-textarea:focus, .ekdp-snip-select:focus {
  border-color: var(--sn-accent);
  box-shadow: 0 0 0 2px var(--sn-accent-soft);
}
.ekdp-snip-textarea {
  min-height: 92px;
  resize: vertical;
  line-height: 1.5;
}
.ekdp-snip-search { flex: 1; min-width: 140px; }
.ekdp-snip-chips {
  display: flex;
  gap: 5px;
  flex-wrap: wrap;
}
.ekdp-snip-chip {
  border: 1px solid var(--sn-border);
  background: var(--sn-surface);
  color: var(--sn-text-sec);
  border-radius: 999px;
  padding: 3px 9px;
  font-size: 11.5px;
  cursor: pointer;
}
.ekdp-snip-chip.is-active {
  border-color: var(--sn-accent);
  background: var(--sn-accent-soft);
  color: var(--sn-accent);
  font-weight: 500;
}
.ekdp-snip-btn {
  border: 1px solid var(--sn-border);
  background: var(--sn-surface);
  color: var(--sn-text);
  border-radius: 7px;
  padding: 5px 10px;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}
.ekdp-snip-btn:hover { background: var(--sn-hover); }
.ekdp-snip-btn:disabled { opacity: 0.48; cursor: not-allowed; }
.ekdp-snip-btn--primary {
  background: var(--sn-accent);
  border-color: var(--sn-accent);
  color: #ffffff;
}
.ekdp-snip-btn--primary:hover { filter: brightness(1.06); background: var(--sn-accent); }
.ekdp-snip-btn--ghost { background: transparent; border-color: transparent; padding: 4px 6px; }
.ekdp-snip-btn--danger { color: var(--sn-danger); }
.ekdp-snip-btn--xs { padding: 3px 7px; font-size: 11.5px; }
.ekdp-snip-card {
  border: 1px solid var(--sn-border);
  background: var(--sn-surface);
  border-radius: 10px;
  padding: 10px 11px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.ekdp-snip-card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}
.ekdp-snip-card-title {
  font-weight: 600;
  font-size: 13px;
  color: var(--sn-text);
  word-break: break-word;
}
.ekdp-snip-card-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  align-items: center;
  font-size: 11px;
  color: var(--sn-text-muted);
}
.ekdp-snip-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 11px;
  background: var(--sn-bg-soft);
  color: var(--sn-text-sec);
  border: 1px solid var(--sn-border);
}
.ekdp-snip-badge--accent { background: var(--sn-accent-soft); color: var(--sn-accent); border-color: transparent; }
.ekdp-snip-badge--ok { background: var(--sn-ok-soft); color: var(--sn-ok); border-color: transparent; }
.ekdp-snip-preview {
  font-size: 12px;
  color: var(--sn-text-sec);
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 76px;
  overflow: hidden;
}
.ekdp-snip-actions {
  display: flex;
  gap: 5px;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
}
.ekdp-snip-form {
  border: 1px solid var(--sn-accent);
  background: var(--sn-bg-soft);
  border-radius: 10px;
  padding: 10px 11px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.ekdp-snip-form-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}
.ekdp-snip-label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 11.5px;
  color: var(--sn-text-sec);
}
.ekdp-snip-empty {
  padding: 22px 14px;
  text-align: center;
  color: var(--sn-text-muted);
  border: 1px dashed var(--sn-border);
  border-radius: 10px;
  font-size: 12.5px;
}
.ekdp-snip-check-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 7px 9px;
  border: 1px solid var(--sn-border);
  border-radius: 8px;
  background: var(--sn-surface);
  cursor: pointer;
}
.ekdp-snip-check-row input[type="checkbox"] { margin-top: 2px; flex-shrink: 0; }
.ekdp-snip-canvas-wrap {
  border: 1px solid var(--sn-border);
  border-radius: 10px;
  overflow: hidden;
  background: var(--sn-bg-soft);
  padding: 8px;
}
.ekdp-snip-toolbar-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 9px;
  border-radius: 7px;
  border: 1px solid var(--color-border, rgba(128, 128, 128, 0.25));
  background: transparent;
  color: var(--color-text-secondary, inherit);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}
.ekdp-snip-toolbar-pill:hover {
  background: var(--color-hover, rgba(128, 128, 128, 0.12));
  color: var(--color-text, inherit);
}
.ekdp-snip-popover {
  --sn-bg: var(--color-surface, #ffffff);
  --sn-bg-soft: var(--color-bg-secondary, #f5f6f8);
  --sn-surface: var(--color-surface, #ffffff);
  --sn-text: var(--color-text, #14171f);
  --sn-text-sec: var(--color-text-secondary, #5a6270);
  --sn-text-muted: var(--color-text-muted, #7b8494);
  --sn-border: var(--color-border, rgba(15, 23, 42, 0.14));
  --sn-hover: var(--color-hover, rgba(15, 23, 42, 0.06));
  --sn-accent: var(--color-accent, #1783ff);
  --sn-accent-soft: rgba(23, 131, 255, 0.14);
  position: fixed;
  z-index: 9999;
  width: 312px;
  max-height: 380px;
  background: var(--sn-surface);
  color: var(--sn-text);
  border: 1px solid var(--sn-border);
  border-radius: 12px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.22);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  font-size: 12.5px;
}
.ekdp-snip-pop-head {
  padding: 9px 10px;
  border-bottom: 1px solid var(--sn-border);
  display: flex;
  gap: 6px;
  align-items: center;
}
.ekdp-snip-pop-list {
  overflow-y: auto;
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 268px;
}
.ekdp-snip-pop-item {
  width: 100%;
  text-align: left;
  border: 1px solid transparent;
  background: transparent;
  color: var(--sn-text);
  border-radius: 8px;
  padding: 7px 9px;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.ekdp-snip-pop-item:hover {
  background: var(--sn-hover);
  border-color: var(--sn-border);
}
.ekdp-snip-pop-foot {
  padding: 7px 10px;
  border-top: 1px solid var(--sn-border);
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: var(--sn-bg-soft);
}
`;

export async function activate(ctx) {
  let disposed = false;
  const cleanups = [];
  const styleNodes = new Set();
  const themedRoots = new Set();
  const panelRenderers = new Set();
  const activeTimers = new Set();
  const activeObjectUrls = new Set();

  let panelHandle = null;
  let popoverState = null;
  let sessionLoadSeq = 0;
  let sessionLoadInFlight = "";
  let promptWriteQueue = Promise.resolve();
  let bookmarkWriteQueue = Promise.resolve();
  let promptWriteSeq = 0;
  let bookmarkWriteSeq = 0;
  let writeGenSeq = 0;
  let storageReady = false;
  // A failed initial read (index/chunks/prefs) must not be treated as "empty
  // library": writes, orphan-chunk cleanup and seeding are frozen until the
  // user reloads, so nothing overwrites data we could not see.
  let storageLoadFailed = false;
  let storageLoadError = "";
  let reloadInFlight = false;
  let loadPromise = Promise.resolve();

  const state = {
    scheme: ctx?.theme?.current?.()?.scheme === "light" ? "light" : "dark",
    activeTab: "prompts",
    notice: null,
    // Empty until loadPersistedState() resolves: rendering a writable default
    // list before the stored index is read would let early edits overwrite
    // the saved prompt library.
    prompts: [],
    promptSearch: "",
    promptCategory: "全部",
    editingPrompt: null,
    variableFill: null,
    bookmarks: [],
    bookmarkSearch: "",
    bookmarkTag: "全部",
    bookmarkDraftMessageId: "",
    bookmarkDraftNote: "",
    bookmarkDraftTags: "",
    currentSessionId: "",
    requestedSessionId: "",
    loadedSessionId: "",
    currentSessionTitle: "",
    currentMessages: [],
    loadingSession: false,
    sessionError: "",
    exportSource: "session",
    exportSelectedIds: new Set(),
    exportRedactPaths: true,
    exportCardScheme: "dark",
    exportPreviewMode: "markdown",
  };

  function trackCleanup(item) {
    if (!item) return;
    if (typeof item === "function") cleanups.push(item);
    else if (typeof item.dispose === "function") cleanups.push(() => item.dispose());
  }

  function setTrackedTimeout(fn, delayMs) {
    const id = setTimeout(() => {
      activeTimers.delete(id);
      if (!disposed) fn();
    }, delayMs);
    activeTimers.add(id);
    return id;
  }

  function ensureStyles(doc) {
    if (!doc?.head) return;
    if (doc.head.querySelector(`style[${STYLE_ATTR}="1"]`)) return;
    const style = doc.createElement("style");
    style.setAttribute(STYLE_ATTR, "1");
    style.textContent = STYLES;
    doc.head.appendChild(style);
    styleNodes.add(style);
  }

  const STORAGE_LOAD_ERROR_NOTICE = "提示词库数据读取失败，已暂停写入以防覆盖，请点击「重新加载」重试。";

  function setNotice(tone, text, ttlMs = 3600) {
    state.notice = text ? { tone, text } : null;
    notifyAll();
    if (text && ttlMs > 0) {
      const ref = state.notice;
      setTrackedTimeout(() => {
        if (state.notice === ref) {
          state.notice = null;
          notifyAll();
        }
      }, ttlMs);
    }
  }

  function invalidateLoadedSession() {
    state.currentSessionId = "";
    state.loadedSessionId = "";
    state.currentSessionTitle = "";
    state.currentMessages = [];
    state.sessionError = "";
    state.loadingSession = false;
    state.exportSelectedIds.clear();
  }

  function syncActiveSessionInvalidation() {
    const currentId = getActiveSessionId();
    if (currentId === state.currentSessionId) return;
    if (currentId && currentId === sessionLoadInFlight) return;
    if (currentId) {
      if (state.currentSessionId && state.loadedSessionId === state.currentSessionId) {
        invalidateLoadedSession();
      }
      state.requestedSessionId = currentId;
      void loadCurrentSession();
    } else {
      state.requestedSessionId = "";
      invalidateLoadedSession();
    }
  }

  function notifyAll() {
    if (disposed) return;
    syncActiveSessionInvalidation();
    for (const root of themedRoots) {
      root.setAttribute("data-scheme", state.scheme);
    }
    for (const render of panelRenderers) {
      try { render(); } catch {}
    }
    if (popoverState && !popoverState.closed) {
      try { popoverState.render(); } catch {}
    }
  }

  function getActiveSessionId() {
    try {
      if (typeof ctx?.sessions?.activeId === "function") {
        const id = ctx.sessions.activeId();
        if (id) return String(id).trim();
      }
    } catch {}
    try {
      if (typeof ctx?.activeSessionId === "function") {
        const id = ctx.activeSessionId();
        if (id) return String(id).trim();
      }
    } catch {}
    return "";
  }

  function makeWriteGen() {
    writeGenSeq += 1;
    return `${Date.now().toString(36)}_${writeGenSeq}`;
  }

  function isInitializedIndex(index) {
    return Boolean(index && typeof index === "object" && index.initialized === true);
  }

  function extractIndexKeys(index) {
    if (!index || typeof index !== "object") return [];
    if (Array.isArray(index.keys)) return index.keys.map(String);
    if (Array.isArray(index.ids)) return index.ids.map(String);
    return [];
  }

  function indexPayloadFor(items, gen) {
    return {
      v: 2,
      initialized: true,
      gen,
      count: items.length,
      keys: items.map(item => item.id),
    };
  }

  function assertChunksFit(items, kindLabel) {
    const indexPayload = indexPayloadFor(items, "x");
    if (utf8ByteLength(JSON.stringify(indexPayload)) > MAX_STORAGE_VALUE_BYTES) {
      throw new Error(`${kindLabel}索引超出存储限制，请减少${kindLabel}数量`);
    }
    for (const item of items) {
      if (utf8ByteLength(JSON.stringify(item)) > MAX_STORAGE_VALUE_BYTES) {
        throw new Error(`${kindLabel}内容超出存储单值上限（32 KiB），请缩短内容后重试`);
      }
    }
  }

  function chunkKeyFor(chunkPrefix, gen, idx) {
    return `${chunkPrefix}:${gen}:${idx}`;
  }

  async function copyOnWritePersist(baseKey, items, gen, storage) {
    const chunkPrefix = `${baseKey}:chunk`;
    const prevIndex = await storage.get(baseKey).catch(() => null);
    const written = [];
    try {
      for (let idx = 0; idx < items.length; idx += 1) {
        const key = chunkKeyFor(chunkPrefix, gen, idx);
        await storage.set(key, items[idx]);
        written.push(key);
      }
      await storage.set(baseKey, indexPayloadFor(items, gen));
    } catch (err) {
      for (const key of written) {
        try { await storage.delete?.(key); } catch {}
      }
      throw err;
    }
    if (typeof storage.delete !== "function") return;
    const staleKeys = new Set();
    if (prevIndex && typeof prevIndex === "object" && typeof prevIndex.gen === "string" && prevIndex.gen !== gen) {
      const prevCount = Math.max(0, Math.floor(Number(prevIndex.count) || 0));
      for (let i = 0; i < prevCount; i += 1) {
        staleKeys.add(chunkKeyFor(chunkPrefix, prevIndex.gen, i));
      }
    }
    for (const id of extractIndexKeys(prevIndex)) {
      staleKeys.add(storageChunkKey(baseKey, id));
    }
    try {
      const chunkScanPrefix = `${chunkPrefix}:`;
      let listed = null;
      if (typeof storage.list === "function") {
        const res = await storage.list(chunkScanPrefix);
        listed = Array.isArray(res) ? res : Array.isArray(res?.keys) ? res.keys : null;
      } else if (typeof storage.keys === "function") {
        listed = await storage.keys();
      }
      for (const key of Array.isArray(listed) ? listed : []) {
        if (typeof key === "string" && key.startsWith(chunkScanPrefix) && !key.includes(`:${gen}:`)) {
          staleKeys.add(key);
        }
      }
    } catch {}
    for (const key of staleKeys) {
      try { await storage.delete(key); } catch {}
    }
  }

  function enqueueWrite(queueSlot, job) {
    const run = queueSlot.queue.then(() => job());
    queueSlot.queue = run.then(() => undefined, () => undefined);
    return run;
  }

  // Serialize prompt/bookmark mutations behind the initial storage read: the
  // in-memory list only becomes authoritative once loadPersistedState() has
  // merged or seeded it, so writes queued before that must observe the loaded
  // list instead of a default/stale snapshot.
  async function waitForStorageReady() {
    while (!storageReady && !disposed) {
      await loadPromise.catch(() => {});
    }
  }

  const promptWriteSlot = { queue: Promise.resolve() };
  const bookmarkWriteSlot = { queue: Promise.resolve() };
  const prefsWriteSlot = { queue: Promise.resolve() };
  let committedPrefs = {
    exportRedactPaths: state.exportRedactPaths,
    exportCardScheme: state.exportCardScheme,
  };
  let prefsMutationSeq = 0;

  async function persistPrompts(explicitItems = null) {
    if (disposed || !ctx?.storage?.set) return;
    if (storageLoadFailed) return;
    if (explicitItems) assertChunksFit(explicitItems, "提示词");
    return enqueueWrite(promptWriteSlot, async () => {
      if (disposed || storageLoadFailed) return;
      await waitForStorageReady();
      if (disposed || storageLoadFailed) return;
      const target = explicitItems ?? state.prompts;
      assertChunksFit(target, "提示词");
      const gen = makeWriteGen();
      await copyOnWritePersist(STORAGE_KEY_PROMPT_INDEX, target, gen, ctx.storage);
    });
  }

  async function mutatePrompts(mutator) {
    if (disposed || !ctx?.storage?.set) return null;
    if (storageLoadFailed) return null;
    return enqueueWrite(promptWriteSlot, async () => {
      if (disposed || storageLoadFailed) return null;
      await waitForStorageReady();
      if (disposed || storageLoadFailed) return null;
      const prev = state.prompts;
      const next = mutator(prev);
      if (!Array.isArray(next)) return prev;
      assertChunksFit(next, "提示词");
      const gen = makeWriteGen();
      await copyOnWritePersist(STORAGE_KEY_PROMPT_INDEX, next, gen, ctx.storage);
      if (disposed) return next;
      state.prompts = next;
      notifyAll();
      return next;
    });
  }

  async function persistBookmarks(explicitItems = null) {
    if (disposed || !ctx?.storage?.set) return;
    if (storageLoadFailed) return;
    if (explicitItems) assertChunksFit(explicitItems, "书签");
    return enqueueWrite(bookmarkWriteSlot, async () => {
      if (disposed || storageLoadFailed) return;
      await waitForStorageReady();
      if (disposed || storageLoadFailed) return;
      const target = explicitItems ?? state.bookmarks;
      assertChunksFit(target, "书签");
      const gen = makeWriteGen();
      await copyOnWritePersist(STORAGE_KEY_BOOKMARK_INDEX, target, gen, ctx.storage);
    });
  }

  async function mutateBookmarks(mutator) {
    if (disposed || !ctx?.storage?.set) return null;
    if (storageLoadFailed) return null;
    return enqueueWrite(bookmarkWriteSlot, async () => {
      if (disposed || storageLoadFailed) return null;
      await waitForStorageReady();
      if (disposed || storageLoadFailed) return null;
      const prev = state.bookmarks;
      const next = mutator(prev);
      if (!Array.isArray(next)) return prev;
      assertChunksFit(next, "书签");
      const gen = makeWriteGen();
      await copyOnWritePersist(STORAGE_KEY_BOOKMARK_INDEX, next, gen, ctx.storage);
      if (disposed) return next;
      state.bookmarks = next;
      notifyAll();
      return next;
    });
  }

  async function mutatePrefs(mutator) {
    if (disposed || storageLoadFailed) return null;
    const seq = ++prefsMutationSeq;

    const applyMergedPrefs = (base, computed) => ({
      exportRedactPaths: typeof computed?.exportRedactPaths === "boolean" ? computed.exportRedactPaths : base.exportRedactPaths,
      exportCardScheme: computed?.exportCardScheme === "light" || computed?.exportCardScheme === "dark" ? computed.exportCardScheme : base.exportCardScheme,
    });

    if (storageReady && !storageLoadFailed) {
      const current = {
        exportRedactPaths: state.exportRedactPaths,
        exportCardScheme: state.exportCardScheme,
      };
      const next = mutator(current);
      if (!next || typeof next !== "object") return committedPrefs;
      const optimistic = applyMergedPrefs(current, next);
      state.exportRedactPaths = optimistic.exportRedactPaths;
      state.exportCardScheme = optimistic.exportCardScheme;
      if (!ctx?.storage?.set) {
        committedPrefs = { ...optimistic };
        notifyAll();
        return optimistic;
      }
      notifyAll();
    } else if (!ctx?.storage?.set) {
      return null;
    }

    return enqueueWrite(prefsWriteSlot, async () => {
      if (disposed || storageLoadFailed) return null;
      await waitForStorageReady();
      if (disposed || storageLoadFailed) return null;
      const base = { ...committedPrefs };
      const next = mutator(base);
      if (!next || typeof next !== "object") return base;
      const merged = applyMergedPrefs(base, next);
      try {
        await ctx.storage.set(STORAGE_KEY_PREFS, merged);
      } catch (err) {
        if (!disposed && seq === prefsMutationSeq) {
          state.exportRedactPaths = committedPrefs.exportRedactPaths;
          state.exportCardScheme = committedPrefs.exportCardScheme;
          setNotice("danger", `保存导出偏好失败：${err?.message || err}`);
        }
        throw err;
      }
      committedPrefs = { ...merged };
      if (disposed) return merged;
      if (seq === prefsMutationSeq) {
        state.exportRedactPaths = merged.exportRedactPaths;
        state.exportCardScheme = merged.exportCardScheme;
        notifyAll();
      }
      return merged;
    });
  }

  async function loadPersistedState() {
    if (!ctx?.storage?.get) {
      storageReady = true;
      return;
    }
    let savedPrompts = null;
    let savedBookmarks = null;
    let savedPrefs = null;
    let loadedOk = false;
    let needsSeedPrompts = false;
    try {
      const [promptIndex, bookmarkIndex, rawPrefs, legacyPrompts, legacyBookmarks] = await Promise.all([
        ctx.storage.get(STORAGE_KEY_PROMPT_INDEX),
        ctx.storage.get(STORAGE_KEY_BOOKMARK_INDEX),
        ctx.storage.get(STORAGE_KEY_PREFS),
        ctx.storage.get(STORAGE_KEY_PROMPTS),
        ctx.storage.get(STORAGE_KEY_BOOKMARKS),
      ]);
      savedPrompts = promptIndex;
      savedBookmarks = bookmarkIndex;
      savedPrefs = rawPrefs;
      const legacyPromptItems = legacyPrompts;
      const legacyBookmarkItems = legacyBookmarks;
      if (disposed) return;
      const loadedPrompts = [];
      const seenPromptIds = new Set();
      const promptGen = isInitializedIndex(promptIndex) && typeof promptIndex.gen === "string" ? promptIndex.gen : "";
      const indexKeys = extractIndexKeys(promptIndex);
      for (let i = 0; i < indexKeys.length; i += 1) {
        const chunk = promptGen
          ? await ctx.storage.get(`${STORAGE_KEY_PROMPT_INDEX}:chunk:${promptGen}:${i}`)
          : null;
        const legacyChunk = chunk ?? await ctx.storage.get(storageChunkKey(STORAGE_KEY_PROMPT_INDEX, indexKeys[i]));
        if (!legacyChunk || typeof legacyChunk !== "object") continue;
        const id = String(legacyChunk.id || indexKeys[i]);
        if (seenPromptIds.has(id)) continue;
        seenPromptIds.add(id);
        loadedPrompts.push(legacyChunk);
      }
      if (isInitializedIndex(promptIndex)) {
        state.prompts = loadedPrompts;
      } else if (loadedPrompts.length > 0) {
        state.prompts = normalizeSnippetStore({ seeded: true, items: loadedPrompts }).items;
      } else if (legacyPromptItems && Array.isArray(legacyPromptItems.items)) {
        state.prompts = normalizeSnippetStore(legacyPromptItems).items;
      } else if (promptIndex === undefined || promptIndex === null) {
        state.prompts = STARTER_PROMPTS.map(item => ({ ...item, tags: [...item.tags] }));
        // Seeding is deferred until every read in this load has succeeded:
        // writing the default index now could overwrite a library a later
        // failed read made invisible.
        needsSeedPrompts = true;
      } else {
        state.prompts = [];
      }

      const loadedBookmarks = [];
      const seenBookmarkIds = new Set();
      const bookmarkGen = isInitializedIndex(bookmarkIndex) && typeof bookmarkIndex.gen === "string" ? bookmarkIndex.gen : "";
      const bmKeys = extractIndexKeys(bookmarkIndex);
      for (let i = 0; i < bmKeys.length; i += 1) {
        const chunk = bookmarkGen
          ? await ctx.storage.get(`${STORAGE_KEY_BOOKMARK_INDEX}:chunk:${bookmarkGen}:${i}`)
          : null;
        const legacyChunk = chunk ?? await ctx.storage.get(storageChunkKey(STORAGE_KEY_BOOKMARK_INDEX, bmKeys[i]));
        if (!legacyChunk || typeof legacyChunk !== "object") continue;
        const id = String(legacyChunk.id || bmKeys[i]);
        if (seenBookmarkIds.has(id)) continue;
        seenBookmarkIds.add(id);
        loadedBookmarks.push(legacyChunk);
      }
      if (loadedBookmarks.length > 0) {
        state.bookmarks = normalizeBookmarks(loadedBookmarks);
      } else if (isInitializedIndex(bookmarkIndex)) {
        state.bookmarks = [];
      } else if (legacyBookmarkItems) {
        state.bookmarks = normalizeBookmarks(legacyBookmarkItems);
      }

      if (legacyPromptItems && isInitializedIndex(promptIndex)) {
        await ctx.storage.delete?.(STORAGE_KEY_PROMPTS)?.catch?.(() => {});
      }
      if (legacyBookmarkItems && isInitializedIndex(bookmarkIndex)) {
        await ctx.storage.delete?.(STORAGE_KEY_BOOKMARKS)?.catch?.(() => {});
      }

      if (savedPrefs && typeof savedPrefs === "object") {
        if (typeof savedPrefs.exportRedactPaths === "boolean") {
          state.exportRedactPaths = savedPrefs.exportRedactPaths;
        }
        if (savedPrefs.exportCardScheme === "light" || savedPrefs.exportCardScheme === "dark") {
          state.exportCardScheme = savedPrefs.exportCardScheme;
        }
      }
      committedPrefs = {
        exportRedactPaths: state.exportRedactPaths,
        exportCardScheme: state.exportCardScheme,
      };
      loadedOk = true;
    } catch (err) {
      storageLoadFailed = true;
      storageLoadError = String(err?.message || err || "未知错误");
      ctx.log?.("warn", `读取会话摘录数据失败：${storageLoadError}`);
      if (disposed) return;
      setNotice("danger", STORAGE_LOAD_ERROR_NOTICE, 0);
    } finally {
      storageReady = true;
      if (!loadedOk && storageLoadFailed) {
        state.prompts = [];
        state.bookmarks = [];
      }
      if (!disposed) notifyAll();
      if (loadedOk && !storageLoadFailed && !disposed && needsSeedPrompts) {
        void persistPrompts().catch(err => {
          ctx.log?.("warn", `初始化默认提示词失败：${err?.message || err}`);
        });
      }
    }
  }

  async function reloadPersistedState() {
    if (disposed || !ctx?.storage?.get || reloadInFlight) return;
    reloadInFlight = true;
    try {
      await loadPromise.catch(() => {});
      if (disposed) return;
      storageReady = false;
      storageLoadFailed = false;
      storageLoadError = "";
      state.notice = null;
      loadPromise = loadPersistedState();
      notifyAll();
      await loadPromise.catch(() => {});
      if (disposed) return;
      if (!storageLoadFailed) {
        setNotice("ok", `提示词库已重新加载（${state.prompts.length} 条提示词）。`);
      } else {
        setNotice("danger", STORAGE_LOAD_ERROR_NOTICE, 0);
      }
    } finally {
      reloadInFlight = false;
    }
  }

  async function loadCurrentSession({ silent = false } = {}) {
    const seq = ++sessionLoadSeq;
    const sid = getActiveSessionId();
    const switchingSession = state.currentSessionId !== sid;
    state.currentSessionId = "";
    state.loadedSessionId = "";
    state.currentSessionTitle = "";
    state.currentMessages = [];
    state.sessionError = "";
    state.loadingSession = true;
    sessionLoadInFlight = sid;
    if (switchingSession) {
      state.exportSelectedIds.clear();
    }
    if (!sid) {
      state.requestedSessionId = "";
      sessionLoadInFlight = "";
      state.loadingSession = false;
      notifyAll();
      return;
    }
    state.requestedSessionId = sid;
    notifyAll();
    try {
      const [view, historyPage] = await Promise.all([
        ctx?.core?.request ? ctx.core.request("sessions.view", { id: sid }).catch(() => null) : Promise.resolve(null),
        ctx?.sessions?.history ? ctx.sessions.history({ id: sid, pageSize: 60 }).catch(() => null) : Promise.resolve(null),
      ]);
      if (disposed || seq !== sessionLoadSeq) return;
      if (seq !== sessionLoadSeq) return;
      const title = cleanString(view?.session?.title || view?.title, 100) || `会话 ${sid.slice(0, 8)}`;
      const msgs = extractSessionMessages(view, historyPage);
      if (state.requestedSessionId !== sid) return;
      state.currentSessionId = sid;
      state.loadedSessionId = sid;
      state.currentSessionTitle = title;
      state.currentMessages = msgs;
      state.loadingSession = false;
      state.sessionError = msgs.length === 0 && !view && !historyPage ? "无法读取当前会话记录，请确认核心服务已连接" : "";
      if (state.exportSelectedIds.size === 0 && msgs.length > 0) {
        for (const m of msgs.slice(-8)) {
          state.exportSelectedIds.add(m.id);
        }
      }
      sessionLoadInFlight = "";
      notifyAll();
    } catch (err) {
      if (disposed || seq !== sessionLoadSeq) return;
      state.loadingSession = false;
      state.sessionError = err?.message || "读取当前会话失败";
      sessionLoadInFlight = "";
      notifyAll();
    }
  }

  function canUseLoadedSession() {
    const currentId = getActiveSessionId();
    return Boolean(
      currentId
      && state.loadedSessionId
      && state.loadedSessionId === state.requestedSessionId
      && !state.loadingSession
      && currentId === state.loadedSessionId,
    );
  }

  function ensureExportSessionReady(doc) {
    if (state.exportSource !== "session" || canUseLoadedSession()) return true;
    setNotice(
      "warn",
      state.loadingSession
        ? "当前会话内容尚未加载完成，请稍候或点击「刷新」后再导出。"
        : "会话内容已失效或非当前会话，请点击「刷新」加载当前会话后再导出。",
    );
    void loadCurrentSession();
    return false;
  }

  function triggerBlobDownload(doc, blob, filename) {
    if (disposed) return false;
    const win = doc.defaultView || window;
    if (!win?.URL?.createObjectURL) {
      return false;
    }
    try {
      const url = win.URL.createObjectURL(blob);
      activeObjectUrls.add(url);
      const a = doc.createElement("a");
      a.href = url;
      a.download = filename;
      a.rel = "noopener";
      a.style.display = "none";
      doc.body.appendChild(a);
      a.click();
      a.remove();
      setTrackedTimeout(() => {
        if (activeObjectUrls.has(url)) {
          activeObjectUrls.delete(url);
          try { win.URL.revokeObjectURL(url); } catch {}
        }
      }, 2500);
      return true;
    } catch {
      if (disposed) return false;
      return false;
    }
  }

  async function insertPromptText(doc, text, promptId = "", anchorEl = null) {
    const target = findActiveComposerInput(doc, anchorEl);
    if (promptId) {
      mutatePrompts(list => {
        const idx = list.findIndex(p => p.id === promptId);
        if (idx < 0) return null;
        const next = [...list];
        next[idx] = {
          ...next[idx],
          useCount: (next[idx].useCount || 0) + 1,
          updatedAt: Date.now(),
        };
        return next;
      }).catch(err => {
        ctx?.log?.("warn", `更新提示词使用统计失败：${err?.message || err}`);
      });
    }
    if (target && insertIntoComposerElement(doc, target, text)) {
      setNotice("ok", "已插入到输入框。");
      return true;
    }
    const copied = await copyText(doc, text);
    if (copied) {
      setNotice("warn", "未找到当前可见输入框，已复制到剪贴板，可直接粘贴。");
      return true;
    }
    setNotice("danger", "未检测到可见输入框，且剪贴板写入受限。");
    return false;
  }

  function handleUsePrompt(doc, prompt, { fromPopover = false, anchorEl = null } = {}) {
    const vars = extractTemplateVariables(prompt.body);
    if (vars.length > 0) {
      const values = {};
      for (const name of vars) values[name] = "";
      state.variableFill = {
        promptId: prompt.id,
        title: prompt.title,
        body: prompt.body,
        vars,
        values,
        anchorEl,
      };
      state.activeTab = "prompts";
      if (fromPopover) {
        closePopover();
        openPanel("prompts");
      }
      notifyAll();
      return;
    }
    if (fromPopover) closePopover();
    void insertPromptText(doc, prompt.body, prompt.id, anchorEl);
  }

  function openPanel(tab) {
    if (tab) state.activeTab = tab;
    if (tab === "bookmarks" || tab === "export") {
      void loadCurrentSession();
    }
    panelHandle?.open?.();
    notifyAll();
  }

  function closePopover() {
    if (!popoverState || popoverState.closed) return;
    popoverState.closed = true;
    for (const fn of popoverState.disposers) {
      try { fn(); } catch {}
    }
    popoverState.el?.remove?.();
    popoverState = null;
  }

  function openToolbarPopover(anchorEl) {
    if (disposed || !anchorEl) return;
    if (popoverState && !popoverState.closed) {
      closePopover();
      return;
    }
    const doc = anchorEl.ownerDocument || document;
    const win = doc.defaultView || window;
    ensureStyles(doc);

    const pop = el(doc, "div", "ekdp-snip-popover");
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", "快捷提示词库");
    pop.setAttribute("data-scheme", state.scheme);
    themedRoots.add(pop);

    let popQuery = "";
    const disposers = [() => themedRoots.delete(pop)];

    const head = el(doc, "div", "ekdp-snip-pop-head");
    const searchInput = el(doc, "input", "ekdp-snip-input");
    searchInput.type = "search";
    searchInput.placeholder = "搜索提示词或标签…";
    searchInput.addEventListener("input", () => {
      popQuery = searchInput.value.trim().toLowerCase();
      renderList();
    });
    head.appendChild(searchInput);

    const closeBtn = el(doc, "button", "ekdp-snip-btn ekl-btn-icon ekdp-snip-btn--ghost");
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", "关闭提示词弹窗");
    closeBtn.appendChild(createIcon(doc, "close", 14));
    closeBtn.addEventListener("click", () => closePopover());
    head.appendChild(closeBtn);
    pop.appendChild(head);

    const listEl = el(doc, "div", "ekdp-snip-pop-list");
    pop.appendChild(listEl);

    const foot = el(doc, "div", "ekdp-snip-pop-foot");
    foot.appendChild(el(doc, "span", "ekdp-snip-card-meta", storageReady ? `${state.prompts.length} 条提示词` : "正在读取提示词…"));    const manageBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--xs", "管理完整面板");
    manageBtn.type = "button";
    manageBtn.addEventListener("click", () => {
      closePopover();
      openPanel("prompts");
    });
    foot.appendChild(manageBtn);
    pop.appendChild(foot);

    function renderList() {
      listEl.textContent = "";
      const filtered = [...state.prompts]
        .filter(item => {
          if (!popQuery) return true;
          const hay = `${item.title} ${item.category} ${item.tags.join(" ")} ${item.body}`.toLowerCase();
          return hay.includes(popQuery);
        })
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || (b.useCount - a.useCount) || (b.updatedAt - a.updatedAt));

      if (filtered.length === 0) {
        if (!storageReady) {
          listEl.appendChild(el(doc, "div", "ekdp-snip-empty", "正在读取已保存的提示词库…"));
          return;
        }
        listEl.appendChild(el(doc, "div", "ekdp-snip-empty", "没有匹配的提示词"));
        return;
      }
      for (const item of filtered.slice(0, 14)) {
        const btn = el(doc, "button", "ekdp-snip-pop-item");
        btn.type = "button";
        const top = el(doc, "div", "ekdp-snip-card-head");
        top.appendChild(el(doc, "span", "ekdp-snip-card-title", `${item.pinned ? "★ " : ""}${item.title}`));
        const vars = extractTemplateVariables(item.body);
        top.appendChild(el(doc, "span", "ekdp-snip-badge", vars.length > 0 ? `${vars.length} 变量` : item.category));
        btn.appendChild(top);
        const sub = el(doc, "div", "ekdp-snip-card-meta", item.body.slice(0, 68) + (item.body.length > 68 ? "…" : ""));
        btn.appendChild(sub);
        btn.addEventListener("click", () => handleUsePrompt(doc, item, { fromPopover: true, anchorEl }));
        listEl.appendChild(btn);
      }
    }

    renderList();
    doc.body.appendChild(pop);

    const rect = anchorEl.getBoundingClientRect();
    const popRect = pop.getBoundingClientRect();
    const left = Math.max(12, Math.min(win.innerWidth - popRect.width - 12, rect.left));
    const top = rect.top - popRect.height - 8 > 12
      ? rect.top - popRect.height - 8
      : Math.min(win.innerHeight - popRect.height - 12, rect.bottom + 8);
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;

    const onOutside = ev => {
      if (pop.contains(ev.target) || anchorEl.contains(ev.target)) return;
      closePopover();
    };
    const onKey = ev => {
      if (ev.key === "Escape") closePopover();
    };
    doc.addEventListener("mousedown", onOutside, true);
    doc.addEventListener("keydown", onKey, true);
    disposers.push(() => doc.removeEventListener("mousedown", onOutside, true));
    disposers.push(() => doc.removeEventListener("keydown", onKey, true));

    popoverState = { closed: false, el: pop, disposers, render: renderList };
    setTrackedTimeout(() => { try { searchInput.focus(); } catch {} }, 10);
  }

  function renderPromptsTab(doc, container) {
    const toolbar = el(doc, "div", "ekdp-snip-toolbar");
    const search = el(doc, "input", "ekdp-snip-input ekdp-snip-search");
    search.type = "search";
    search.placeholder = "搜索标题、内容或标签…";
    search.value = state.promptSearch;
    search.addEventListener("input", () => {
      state.promptSearch = search.value;
      notifyAll();
    });
    toolbar.appendChild(search);

    const addBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--primary");
    addBtn.type = "button";
    addBtn.appendChild(createIcon(doc, "plus", 13));
    addBtn.appendChild(el(doc, "span", "", "新建"));
    addBtn.addEventListener("click", () => {
      state.editingPrompt = { id: "", title: "", category: "通用", tagsText: "", body: "", pinned: false };
      state.variableFill = null;
      notifyAll();
    });
    toolbar.appendChild(addBtn);
    container.appendChild(toolbar);

    if (!storageReady) {
      container.appendChild(el(doc, "div", "ekdp-snip-empty", "正在读取已保存的提示词库…"));
    } else {
      const categories = ["全部", ...Array.from(new Set(state.prompts.map(p => p.category || "通用")))];
      const chips = el(doc, "div", "ekdp-snip-chips");
      for (const cat of categories) {
        const chip = el(doc, "button", `ekdp-snip-chip${state.promptCategory === cat ? " is-active" : ""}`, cat);
        chip.type = "button";
        chip.addEventListener("click", () => {
          state.promptCategory = cat;
          notifyAll();
        });
        chips.appendChild(chip);
      }
      container.appendChild(chips);
    }

    if (storageLoadFailed) {
      const reloadWrap = el(doc, "div", "ekdp-snip-actions");
      const reloadBtn = el(doc, "button", "ekdp-snip-btn", "重新加载");
      reloadBtn.type = "button";
      reloadBtn.addEventListener("click", () => {
        void reloadPersistedState();
      });
      reloadWrap.appendChild(reloadBtn);
      container.appendChild(reloadWrap);
    }

    if (state.variableFill) {
      const vf = state.variableFill;
      const box = el(doc, "div", "ekdp-snip-form");
      box.appendChild(el(doc, "div", "ekdp-snip-card-title", `填写模板变量：${vf.title}`));
      for (const name of vf.vars) {
        const label = el(doc, "label", "ekdp-snip-label", name);
        const inp = el(doc, "input", "ekdp-snip-input");
        inp.placeholder = `输入 ${name}…`;
        inp.value = vf.values[name] || "";
        inp.addEventListener("input", () => {
          vf.values[name] = inp.value;
        });
        label.appendChild(inp);
        box.appendChild(label);
      }
      const row = el(doc, "div", "ekdp-snip-actions");
      const cancelBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--xs", "取消");
      cancelBtn.type = "button";
      cancelBtn.addEventListener("click", () => {
        state.variableFill = null;
        notifyAll();
      });
      const goBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--primary ekdp-snip-btn--xs", "填充并插入输入框");
      goBtn.type = "button";
      goBtn.addEventListener("click", () => {
        const rendered = renderTemplate(vf.body, vf.values);
        const pid = vf.promptId;
        const anchorEl = vf.anchorEl;
        state.variableFill = null;
        notifyAll();
        void insertPromptText(doc, rendered, pid, anchorEl);
      });
      row.append(cancelBtn, goBtn);
      box.appendChild(row);
      container.appendChild(box);
    }

    if (state.editingPrompt) {
      const draft = state.editingPrompt;
      const form = el(doc, "div", "ekdp-snip-form");
      form.appendChild(el(doc, "div", "ekdp-snip-card-title", draft.id ? "编辑提示词" : "新建提示词"));

      const titleLabel = el(doc, "label", "ekdp-snip-label", "标题");
      const titleInput = el(doc, "input", "ekdp-snip-input");
      titleInput.placeholder = "例如：并发竞态排查模板";
      titleInput.value = draft.title;
      titleInput.addEventListener("input", () => { draft.title = titleInput.value; });
      titleLabel.appendChild(titleInput);
      form.appendChild(titleLabel);

      const pair = el(doc, "div", "ekdp-snip-form-row");
      const catLabel = el(doc, "label", "ekdp-snip-label", "分类");
      const catInput = el(doc, "input", "ekdp-snip-input");
      catInput.placeholder = "审查 / 调试 / 交付";
      catInput.value = draft.category;
      catInput.addEventListener("input", () => { draft.category = catInput.value; });
      catLabel.appendChild(catInput);

      const tagsLabel = el(doc, "label", "ekdp-snip-label", "标签（逗号分隔）");
      const tagsInput = el(doc, "input", "ekdp-snip-input");
      tagsInput.placeholder = "review, go";
      tagsInput.value = draft.tagsText;
      tagsInput.addEventListener("input", () => { draft.tagsText = tagsInput.value; });
      tagsLabel.appendChild(tagsInput);
      pair.append(catLabel, tagsLabel);
      form.appendChild(pair);

      const bodyLabel = el(doc, "label", "ekdp-snip-label", "提示词正文（支持 {{变量名}} 占位符）");
      const bodyArea = el(doc, "textarea", "ekdp-snip-textarea");
      bodyArea.placeholder = "输入提示词内容，使用 {{模块名}} 可在插入前弹窗填空…";
      bodyArea.value = draft.body;
      bodyArea.addEventListener("input", () => { draft.body = bodyArea.value; });
      bodyLabel.appendChild(bodyArea);
      form.appendChild(bodyLabel);

      const actions = el(doc, "div", "ekdp-snip-actions");
      const cancelBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--xs", "取消");
      cancelBtn.type = "button";
      cancelBtn.addEventListener("click", () => {
        state.editingPrompt = null;
        notifyAll();
      });
      const saveBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--primary ekdp-snip-btn--xs", "保存");
      saveBtn.type = "button";
      saveBtn.addEventListener("click", async () => {
        const title = cleanString(draft.title, 80);
        const body = String(draft.body ?? "").trim().slice(0, 8000);
        if (!title || !body) {
          setNotice("warn", "请填写提示词标题和正文。");
          return;
        }
        if (storageLoadFailed) {
          setNotice("danger", STORAGE_LOAD_ERROR_NOTICE, 0);
          return;
        }
        try {
          const savedList = await mutatePrompts(list => {
            if (draft.id && !list.some(p => p.id === draft.id)) return null;
            const idx = list.findIndex(p => p.id === (draft.id || ""));
            // The draft was captured when the form opened; committed changes
            // that happened since (pin/unpin, uses) live only on the latest
            // list record. Overwrite only the fields the form actually edits.
            const existing = idx >= 0 ? list[idx] : null;
            const entry = {
              ...(existing ?? {}),
              id: existing?.id || draft.id || generateId("pr"),
              title,
              category: cleanString(draft.category, 24) || "通用",
              tags: normalizeTags(draft.tagsText),
              body,
              updatedAt: Date.now(),
              pinned: existing ? existing.pinned : Boolean(draft.pinned),
              useCount: existing ? (existing.useCount || 0) : (draft.useCount || 0),
            };
            const next = [...list];
            if (idx >= 0) {
              next[idx] = entry;
            } else {
              next.unshift(entry);
              if (next.length > MAX_PROMPTS) next.length = MAX_PROMPTS;
            }
            return next;
          });
          if (storageLoadFailed) {
            setNotice("danger", STORAGE_LOAD_ERROR_NOTICE, 0);
            return;
          }
          if (draft.id && (!Array.isArray(savedList) || !savedList.some(p => p.id === draft.id))) {
            setNotice("warn", "该提示词已被删除，无法保存修改。");
            return;
          }
        } catch (err) {
          setNotice("danger", `保存提示词失败：${err?.message || err}`);
          return;
        }
        state.editingPrompt = null;
        notifyAll();
        setNotice("ok", `已保存提示词「${title}」。`);
      });
      actions.append(cancelBtn, saveBtn);
      form.appendChild(actions);
      container.appendChild(form);
    }

    const q = state.promptSearch.trim().toLowerCase();
    const filtered = (storageReady ? [...state.prompts] : [])
      .filter(p => {
        if (state.promptCategory !== "全部" && p.category !== state.promptCategory) return false;
        if (!q) return true;
        return `${p.title} ${p.category} ${p.tags.join(" ")} ${p.body}`.toLowerCase().includes(q);
      })
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || (b.updatedAt - a.updatedAt));

    if (filtered.length === 0) {
      container.appendChild(el(doc, "div", "ekdp-snip-empty", storageReady ? "当前筛选条件下暂无提示词。" : "正在读取已保存的提示词库…"));
      return;
    }

    for (const item of filtered) {
      const card = el(doc, "article", "ekdp-snip-card");
      const head = el(doc, "div", "ekdp-snip-card-head");
      const left = el(doc, "div", "");
      left.appendChild(el(doc, "div", "ekdp-snip-card-title", item.title));
      const meta = el(doc, "div", "ekdp-snip-card-meta");
      meta.appendChild(el(doc, "span", "ekdp-snip-badge", item.category));
      const vars = extractTemplateVariables(item.body);
      if (vars.length > 0) {
        meta.appendChild(el(doc, "span", "ekdp-snip-badge ekdp-snip-badge--accent", `${vars.length} 个变量`));
      }
      for (const tag of item.tags.slice(0, 3)) {
        meta.appendChild(el(doc, "span", "ekdp-snip-badge", `#${tag}`));
      }
      left.appendChild(meta);
      head.appendChild(left);

      const pinBtn = el(doc, "button", `ekdp-snip-btn ekdp-snip-btn--ghost ekdp-snip-btn--xs${item.pinned ? " ekdp-snip-badge--accent" : ""}`);
      pinBtn.type = "button";
      pinBtn.title = item.pinned ? "取消置顶" : "置顶到输入框快捷菜单";
      pinBtn.appendChild(createIcon(doc, "pin", 13));
      pinBtn.addEventListener("click", async () => {
        if (storageLoadFailed) {
          setNotice("danger", STORAGE_LOAD_ERROR_NOTICE, 0);
          return;
        }
        try {
          await mutatePrompts(list => list.map(p => (p.id === item.id ? { ...p, pinned: !p.pinned } : p)));
          if (storageLoadFailed) {
            setNotice("danger", STORAGE_LOAD_ERROR_NOTICE, 0);
            notifyAll();
            return;
          }
        } catch (err) {
          setNotice("danger", `保存置顶状态失败：${err?.message || err}`);
          notifyAll();
        }
      });
      head.appendChild(pinBtn);
      card.appendChild(head);

      card.appendChild(el(doc, "div", "ekdp-snip-preview", item.body));

      const actions = el(doc, "div", "ekdp-snip-actions");
      const insertBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--primary ekdp-snip-btn--xs");
      insertBtn.type = "button";
      insertBtn.appendChild(createIcon(doc, "send", 12));
      insertBtn.appendChild(el(doc, "span", "", vars.length > 0 ? "填空插入" : "插入输入框"));
      insertBtn.addEventListener("click", () => handleUsePrompt(doc, item, { anchorEl: null }));

      const copyBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--xs");
      copyBtn.type = "button";
      copyBtn.appendChild(createIcon(doc, "copy", 12));
      copyBtn.appendChild(el(doc, "span", "", "复制"));
      copyBtn.addEventListener("click", async () => {
        const ok = await copyText(doc, item.body);
        setNotice(ok ? "ok" : "warn", ok ? "已复制提示词原文。" : "剪贴板写入受限。");
      });

      const editBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--ghost ekdp-snip-btn--xs");
      editBtn.type = "button";
      editBtn.title = "编辑";
      editBtn.appendChild(createIcon(doc, "edit", 13));
      editBtn.addEventListener("click", () => {
        state.editingPrompt = {
          id: item.id,
          title: item.title,
          category: item.category,
          tagsText: item.tags.join(", "),
          body: item.body,
          pinned: item.pinned,
          useCount: item.useCount,
        };
        state.variableFill = null;
        notifyAll();
      });

      const delBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--ghost ekdp-snip-btn--danger ekdp-snip-btn--xs");
      delBtn.type = "button";
      delBtn.title = "删除";
      delBtn.appendChild(createIcon(doc, "trash", 13));
      delBtn.addEventListener("click", async () => {
        if (storageLoadFailed) {
          setNotice("danger", STORAGE_LOAD_ERROR_NOTICE, 0);
          return;
        }
        if (state.editingPrompt?.id === item.id) {
          state.editingPrompt = null;
        }
        try {
          await mutatePrompts(list => list.filter(p => p.id !== item.id));
          if (storageLoadFailed) {
            setNotice("danger", STORAGE_LOAD_ERROR_NOTICE, 0);
            return;
          }
        } catch (err) {
          setNotice("danger", `删除提示词失败：${err?.message || err}`);
          return;
        }
        setNotice("ok", `已删除「${item.title}」。`);
      });

      actions.append(editBtn, delBtn, copyBtn, insertBtn);
      card.appendChild(actions);
      container.appendChild(card);
    }
  }

  function renderBookmarksTab(doc, container) {
    const picker = el(doc, "section", "ekdp-snip-card");
    const head = el(doc, "div", "ekdp-snip-card-head");
    head.appendChild(el(doc, "div", "ekdp-snip-card-title", "从当前会话收藏消息"));
    const refreshBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--xs");
    refreshBtn.type = "button";
    refreshBtn.appendChild(createIcon(doc, "refresh", 12));
    refreshBtn.appendChild(el(doc, "span", "", state.loadingSession ? "读取中…" : "同步会话"));
    refreshBtn.disabled = state.loadingSession;
    refreshBtn.addEventListener("click", () => void loadCurrentSession());
    head.appendChild(refreshBtn);
    picker.appendChild(head);

    if (!state.requestedSessionId) {
      picker.appendChild(el(doc, "div", "ekdp-snip-card-meta", "当前未选中活跃会话，打开任意会话后可一键收藏消息。"));
    } else if (state.loadingSession) {
      picker.appendChild(el(doc, "div", "ekdp-snip-card-meta", "正在读取当前会话内容…"));
    } else if (state.sessionError) {
      picker.appendChild(el(doc, "div", "ekdp-snip-card-meta", state.sessionError));
    } else if (state.currentMessages.length === 0) {
      picker.appendChild(el(doc, "div", "ekdp-snip-card-meta", `会话「${state.currentSessionTitle}」暂无可收藏文本消息。`));
    } else {
      const sel = el(doc, "select", "ekdp-snip-select");
      const recent = state.currentMessages.slice(-30).reverse();
      if (!recent.some(m => m.id === state.bookmarkDraftMessageId)) {
        state.bookmarkDraftMessageId = recent[0].id;
      }
      for (const msg of recent) {
        const opt = doc.createElement("option");
        opt.value = msg.id;
        const preview = redactSensitiveContent(msg.text.replace(/\s+/g, " "), { redactPaths: false }).text.slice(0, 56);
        opt.textContent = `[${msg.role === "user" ? "用户" : "助手"}] ${preview}`;
        if (msg.id === state.bookmarkDraftMessageId) opt.selected = true;
        sel.appendChild(opt);
      }
      sel.addEventListener("change", () => { state.bookmarkDraftMessageId = sel.value; });
      picker.appendChild(sel);

      const row = el(doc, "div", "ekdp-snip-form-row");
      const noteInp = el(doc, "input", "ekdp-snip-input");
      noteInp.placeholder = "备注（可选）";
      noteInp.value = state.bookmarkDraftNote;
      noteInp.addEventListener("input", () => { state.bookmarkDraftNote = noteInp.value; });

      const tagInp = el(doc, "input", "ekdp-snip-input");
      tagInp.placeholder = "标签，如 结论, 方案";
      tagInp.value = state.bookmarkDraftTags;
      tagInp.addEventListener("input", () => { state.bookmarkDraftTags = tagInp.value; });
      row.append(noteInp, tagInp);
      picker.appendChild(row);

      const addAct = el(doc, "div", "ekdp-snip-actions");
      const saveBmBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--primary ekdp-snip-btn--xs");
      saveBmBtn.type = "button";
      saveBmBtn.appendChild(createIcon(doc, "bookmark", 12));
      saveBmBtn.appendChild(el(doc, "span", "", "脱敏收藏该消息"));
      saveBmBtn.disabled = !canUseLoadedSession();
      saveBmBtn.title = canUseLoadedSession() ? "" : "会话内容加载完成后才能收藏";
      saveBmBtn.addEventListener("click", async () => {
        if (!canUseLoadedSession()) {
          setNotice("warn", "会话内容尚未加载完成，请稍后再收藏。");
          return;
        }
        const msg = state.currentMessages.find(m => m.id === state.bookmarkDraftMessageId);
        if (!msg) return;
        const clean = redactAndTruncate(msg.text, MAX_BOOKMARK_EXCERPT, { redactPaths: false });
        const cleanNote = redactSensitiveContent(state.bookmarkDraftNote, { redactPaths: false }).text;
        const bm = {
          id: generateId("bm"),
          sessionId: state.loadedSessionId,
          sessionTitle: state.currentSessionTitle || `会话 ${state.loadedSessionId.slice(0, 8)}`,
          messageId: msg.id,
          role: msg.role,
          excerpt: clean.text,
          note: cleanString(cleanNote, 240),
          tags: normalizeTags(state.bookmarkDraftTags),
          createdAt: Date.now(),
        };
        if (storageLoadFailed) {
          setNotice("danger", STORAGE_LOAD_ERROR_NOTICE, 0);
          return;
        }
        try {
          await mutateBookmarks(list => [bm, ...list].slice(0, MAX_BOOKMARKS));
          if (storageLoadFailed) {
            setNotice("danger", STORAGE_LOAD_ERROR_NOTICE, 0);
            return;
          }
        } catch (err) {
          setNotice("danger", `保存书签失败：${err?.message || err}。请缩短摘录或备注后重试。`);
          return;
        }
        state.bookmarkDraftNote = "";
        state.bookmarkDraftTags = "";
        setNotice(
          "ok",
          clean.secretHits > 0
            ? `已收藏书签（保存前自动脱敏 ${clean.secretHits} 处敏感凭据）。`
            : "已收藏到跨会话消息书签。",
        );
      });
      addAct.appendChild(saveBmBtn);
      picker.appendChild(addAct);
    }
    container.appendChild(picker);

    const filterRow = el(doc, "div", "ekdp-snip-toolbar");
    const search = el(doc, "input", "ekdp-snip-input ekdp-snip-search");
    search.type = "search";
    search.placeholder = "搜索书签内容、备注或会话名…";
    search.value = state.bookmarkSearch;
    search.addEventListener("input", () => {
      state.bookmarkSearch = search.value;
      notifyAll();
    });
    filterRow.appendChild(search);
    container.appendChild(filterRow);

    const allTags = ["全部", ...Array.from(new Set(state.bookmarks.flatMap(b => b.tags)))];
    if (allTags.length > 1) {
      const chips = el(doc, "div", "ekdp-snip-chips");
      for (const tag of allTags.slice(0, 12)) {
        const chip = el(doc, "button", `ekdp-snip-chip${state.bookmarkTag === tag ? " is-active" : ""}`, tag === "全部" ? "全部" : `#${tag}`);
        chip.type = "button";
        chip.addEventListener("click", () => {
          state.bookmarkTag = tag;
          notifyAll();
        });
        chips.appendChild(chip);
      }
      container.appendChild(chips);
    }

    const q = state.bookmarkSearch.trim().toLowerCase();
    const list = state.bookmarks.filter(b => {
      if (state.bookmarkTag !== "全部" && !b.tags.includes(state.bookmarkTag)) return false;
      if (!q) return true;
      return `${b.sessionTitle} ${b.note} ${b.tags.join(" ")} ${b.excerpt}`.toLowerCase().includes(q);
    });

    if (list.length === 0) {
      container.appendChild(el(doc, "div", "ekdp-snip-empty", "暂无消息书签。可在上方从当前会话收藏关键回答。"));
      return;
    }

    for (const bm of list) {
      const card = el(doc, "article", "ekdp-snip-card");
      const meta = el(doc, "div", "ekdp-snip-card-meta");
      meta.appendChild(el(doc, "span", `ekdp-snip-badge${bm.role === "user" ? " ekdp-snip-badge--accent" : " ekdp-snip-badge--ok"}`, bm.role === "user" ? "用户" : "助手"));
      meta.appendChild(el(doc, "span", "", bm.sessionTitle));
      const t = formatShortTime(bm.createdAt);
      if (t) meta.appendChild(el(doc, "span", "", `· ${t}`));
      for (const tag of bm.tags) {
        meta.appendChild(el(doc, "span", "ekdp-snip-badge", `#${tag}`));
      }
      card.appendChild(meta);
      if (bm.note) {
        card.appendChild(el(doc, "div", "ekdp-snip-card-title", bm.note));
      }
      card.appendChild(el(doc, "div", "ekdp-snip-preview", bm.excerpt));

      const acts = el(doc, "div", "ekdp-snip-actions");
      if (bm.sessionId && typeof ctx?.sessions?.open === "function") {
        const openBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--xs");
        openBtn.type = "button";
        openBtn.appendChild(createIcon(doc, "external", 12));
        openBtn.appendChild(el(doc, "span", "", "跳转会话"));
        openBtn.addEventListener("click", async () => {
          try {
            await ctx.sessions.open(bm.sessionId);
            setNotice("ok", `已切换到「${bm.sessionTitle}」。`);
          } catch (err) {
            setNotice("danger", `打开会话失败：${err?.message || err}`);
          }
        });
        acts.appendChild(openBtn);
      }

      const quoteBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--xs");
      quoteBtn.type = "button";
      quoteBtn.appendChild(createIcon(doc, "send", 12));
      quoteBtn.appendChild(el(doc, "span", "", "引用插入"));
      quoteBtn.addEventListener("click", () => {
        const quoted = `> [摘录自 ${bm.sessionTitle}]\n${bm.excerpt.split("\n").map(l => `> ${l}`).join("\n")}\n\n`;
        void insertPromptText(doc, quoted, "", null);
      });
      acts.appendChild(quoteBtn);

      const delBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--ghost ekdp-snip-btn--danger ekdp-snip-btn--xs");
      delBtn.type = "button";
      delBtn.title = "删除书签";
      delBtn.appendChild(createIcon(doc, "trash", 13));
      delBtn.addEventListener("click", async () => {
        if (storageLoadFailed) {
          setNotice("danger", STORAGE_LOAD_ERROR_NOTICE, 0);
          return;
        }
        try {
          await mutateBookmarks(list => list.filter(item => item.id !== bm.id));
          if (storageLoadFailed) {
            setNotice("danger", STORAGE_LOAD_ERROR_NOTICE, 0);
            return;
          }
        } catch (err) {
          setNotice("danger", `删除书签失败：${err?.message || err}`);
          return;
        }
        setNotice("ok", "已移除书签。");
      });
      acts.appendChild(delBtn);

      card.appendChild(acts);
      container.appendChild(card);
    }
  }

  function renderExportTab(doc, container) {
    const controls = el(doc, "section", "ekdp-snip-card");
    const topRow = el(doc, "div", "ekdp-snip-toolbar");

    const srcSessionBtn = el(doc, "button", `ekdp-snip-chip${state.exportSource === "session" ? " is-active" : ""}`, `当前会话 (${state.currentMessages.length})`);
    srcSessionBtn.type = "button";
    srcSessionBtn.addEventListener("click", () => {
      state.exportSource = "session";
      void loadCurrentSession({ silent: canUseLoadedSession() });
      notifyAll();
    });

    const srcBmBtn = el(doc, "button", `ekdp-snip-chip${state.exportSource === "bookmarks" ? " is-active" : ""}`, `已藏书签 (${state.bookmarks.length})`);
    srcBmBtn.type = "button";
    srcBmBtn.addEventListener("click", () => {
      state.exportSource = "bookmarks";
      notifyAll();
    });

    const syncBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--xs");
    syncBtn.type = "button";
    syncBtn.appendChild(createIcon(doc, "refresh", 12));
    syncBtn.appendChild(el(doc, "span", "", "刷新"));
    syncBtn.addEventListener("click", () => void loadCurrentSession());
    topRow.append(srcSessionBtn, srcBmBtn, syncBtn);
    controls.appendChild(topRow);

    const pathToggle = el(doc, "label", "ekdp-snip-check-row");
    const pathBox = doc.createElement("input");
    pathBox.type = "checkbox";
    pathBox.checked = state.exportRedactPaths;
    pathBox.disabled = !storageReady || storageLoadFailed;
    pathBox.addEventListener("change", () => {
      const nextChecked = Boolean(pathBox.checked);
      if (storageLoadFailed) {
        pathBox.checked = state.exportRedactPaths;
        setNotice("danger", STORAGE_LOAD_ERROR_NOTICE, 0);
        return;
      }
      if (!storageReady) {
        pathBox.checked = state.exportRedactPaths;
      }
      void mutatePrefs(prev => ({ ...prev, exportRedactPaths: nextChecked })).then(res => {
        if (res === null && storageLoadFailed) {
          pathBox.checked = state.exportRedactPaths;
          setNotice("danger", STORAGE_LOAD_ERROR_NOTICE, 0);
        }
      }).catch(err => {
        ctx.log?.("warn", `保存导出偏好失败：${err?.message || err}`);
      });
    });
    pathToggle.append(pathBox, el(doc, "span", "", "同时将本机用户路径脱敏为 ~/（敏感凭据始终强制脱敏）"));
    controls.appendChild(pathToggle);

    if (state.exportSource === "session" && !canUseLoadedSession()) {
      controls.appendChild(el(
        doc,
        "div",
        "ekdp-snip-card-meta",
        state.loadingSession ? "正在加载当前会话内容，加载完成后才能导出…" : "会话内容尚未加载完成，点击「刷新」重新读取后再导出。",
      ));
    }
    const sourceList = state.exportSource === "session" ? state.currentMessages : state.bookmarks;
    if (state.exportSource === "session" && sourceList.length > 0) {
      const selBar = el(doc, "div", "ekdp-snip-toolbar");
      const allBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--xs", "全选");
      allBtn.type = "button";
      allBtn.addEventListener("click", () => {
        for (const m of sourceList) state.exportSelectedIds.add(m.id);
        notifyAll();
      });
      const noneBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--xs", "清空");
      noneBtn.type = "button";
      noneBtn.addEventListener("click", () => {
        state.exportSelectedIds.clear();
        notifyAll();
      });
      selBar.append(allBtn, noneBtn, el(doc, "span", "ekdp-snip-card-meta", `已选 ${sourceList.filter(m => state.exportSelectedIds.has(m.id)).length} / ${sourceList.length} 条`));
      controls.appendChild(selBar);

      const listBox = el(doc, "div", "");
      listBox.style.maxHeight = "150px";
      listBox.style.overflowY = "auto";
      listBox.style.display = "flex";
      listBox.style.flexDirection = "column";
      listBox.style.gap = "4px";
      for (const msg of sourceList) {
        const row = el(doc, "label", "ekdp-snip-check-row");
        const cb = doc.createElement("input");
        cb.type = "checkbox";
        cb.checked = state.exportSelectedIds.has(msg.id);
        cb.addEventListener("change", () => {
          if (cb.checked) state.exportSelectedIds.add(msg.id);
          else state.exportSelectedIds.delete(msg.id);
          notifyAll();
        });
        const cleanLine = redactSensitiveContent(msg.text.replace(/\s+/g, " "), { redactPaths: state.exportRedactPaths }).text.slice(0, 64);
        row.append(cb, el(doc, "span", "", `[${msg.role === "user" ? "用户" : "助手"}] ${cleanLine}`));
        listBox.appendChild(row);
      }
      controls.appendChild(listBox);
    }

    container.appendChild(controls);

    const sessionReady = state.exportSource !== "session" || canUseLoadedSession();
    const chosen = state.exportSource === "session"
      ? (sessionReady ? state.currentMessages.filter(m => state.exportSelectedIds.has(m.id)) : [])
      : state.bookmarks;

    const exportTitle = state.exportSource === "session"
      ? (sessionReady ? (state.currentSessionTitle || "当前会话摘录") : "会话加载中…")
      : "KimiCode+ 精选消息书签";

    const built = buildRedactedMarkdown({
      title: exportTitle,
      sessionId: state.exportSource === "session" && sessionReady ? state.loadedSessionId : "",
      messages: chosen,
      redactPaths: state.exportRedactPaths,
    });

    const auditBar = el(doc, "div", "ekdp-snip-badge ekdp-snip-badge--ok");
    auditBar.style.padding = "6px 10px";
    auditBar.style.borderRadius = "8px";
    auditBar.appendChild(createIcon(doc, "shield", 14));
    auditBar.appendChild(
      el(
        doc,
        "span",
        "",
        built.stats.totalHits > 0
          ? `导出前审计：已自动脱敏 ${built.stats.secretHits} 处敏感凭据 · ${built.stats.pathHits} 处本机路径`
          : "导出前审计：已启用脱敏保护，当前选中内容未检出明文凭据",
      ),
    );
    container.appendChild(auditBar);

    const modeRow = el(doc, "div", "ekdp-snip-toolbar");
    const mdTab = el(doc, "button", `ekdp-snip-chip${state.exportPreviewMode === "markdown" ? " is-active" : ""}`, "脱敏 Markdown");
    mdTab.type = "button";
    mdTab.addEventListener("click", () => {
      state.exportPreviewMode = "markdown";
      notifyAll();
    });
    const cardTab = el(doc, "button", `ekdp-snip-chip${state.exportPreviewMode === "card" ? " is-active" : ""}`, "对话分享卡 PNG");
    cardTab.type = "button";
    cardTab.addEventListener("click", () => {
      state.exportPreviewMode = "card";
      notifyAll();
    });
    modeRow.append(mdTab, cardTab);
    container.appendChild(modeRow);

    if (chosen.length === 0) {
      container.appendChild(el(
        doc,
        "div",
        "ekdp-snip-empty",
        sessionReady
          ? "请先勾选至少一条消息，或切换到已有书签进行导出。"
          : "会话内容尚未加载完成，请等待加载或点击「刷新」后重试。",
      ));
      return;
    }

    if (state.exportPreviewMode === "markdown") {
      const btnRow = el(doc, "div", "ekdp-snip-toolbar");
      const copyBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--primary ekdp-snip-btn--xs");
      copyBtn.type = "button";
      copyBtn.appendChild(createIcon(doc, "copy", 12));
      copyBtn.appendChild(el(doc, "span", "", "复制脱敏 Markdown"));
      copyBtn.addEventListener("click", async () => {
        if (!ensureExportSessionReady(doc)) return;
        const ok = await copyText(doc, built.markdown);
        setNotice(ok ? "ok" : "warn", ok ? "已复制脱敏 Markdown 到剪贴板。" : "请手动全选下方文本框复制。");
      });

      const dlBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--xs");
      dlBtn.type = "button";
      dlBtn.appendChild(createIcon(doc, "download", 12));
      dlBtn.appendChild(el(doc, "span", "", "下载 .md"));
      dlBtn.addEventListener("click", () => {
        if (!ensureExportSessionReady(doc)) return;
        const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
        const filename = `kimi-snippet-${stamp}.md`;
        const ok = triggerBlobDownload(doc, new Blob([built.markdown], { type: "text/markdown;charset=utf-8" }), filename);
        setNotice(ok ? "ok" : "warn", ok ? `已导出 ${filename}` : "下载受限，请使用复制按钮。");
      });
      btnRow.append(copyBtn, dlBtn);
      container.appendChild(btnRow);

      const preview = el(doc, "textarea", "ekdp-snip-textarea");
      preview.readOnly = true;
      preview.rows = 12;
      preview.value = built.markdown;
      preview.setAttribute("aria-label", "脱敏 Markdown 导出预览");
      container.appendChild(preview);
    } else {
      const cardRow = el(doc, "div", "ekdp-snip-toolbar");
      const darkBtn = el(doc, "button", `ekdp-snip-chip${state.exportCardScheme === "dark" ? " is-active" : ""}`, "暗色卡片");
      darkBtn.type = "button";
      darkBtn.disabled = !storageReady || storageLoadFailed;
      darkBtn.addEventListener("click", () => {
        if (storageLoadFailed) {
          setNotice("danger", STORAGE_LOAD_ERROR_NOTICE, 0);
          return;
        }
        void mutatePrefs(prev => ({ ...prev, exportCardScheme: "dark" })).then(res => {
          if (res === null && storageLoadFailed) {
            setNotice("danger", STORAGE_LOAD_ERROR_NOTICE, 0);
          }
        }).catch(err => {
          ctx.log?.("warn", `保存导出偏好失败：${err?.message || err}`);
        });
      });
      const lightBtn = el(doc, "button", `ekdp-snip-chip${state.exportCardScheme === "light" ? " is-active" : ""}`, "亮色卡片");
      lightBtn.type = "button";
      lightBtn.disabled = !storageReady || storageLoadFailed;
      lightBtn.addEventListener("click", () => {
        if (storageLoadFailed) {
          setNotice("danger", STORAGE_LOAD_ERROR_NOTICE, 0);
          return;
        }
        void mutatePrefs(prev => ({ ...prev, exportCardScheme: "light" })).then(res => {
          if (res === null && storageLoadFailed) {
            setNotice("danger", STORAGE_LOAD_ERROR_NOTICE, 0);
          }
        }).catch(err => {
          ctx.log?.("warn", `保存导出偏好失败：${err?.message || err}`);
        });
      });

      const canvasWrap = el(doc, "div", "ekdp-snip-canvas-wrap");
      const canvas = doc.createElement("canvas");
      canvas.setAttribute("aria-label", "脱敏对话分享卡预览");
      renderShareCardToCanvas(canvas, {
        title: exportTitle,
        messages: chosen,
        stats: built.stats,
        scheme: state.exportCardScheme,
        redactPaths: state.exportRedactPaths,
      });
      canvasWrap.appendChild(canvas);

      const pngBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--primary ekdp-snip-btn--xs");
      pngBtn.type = "button";
      pngBtn.appendChild(createIcon(doc, "image", 12));
      pngBtn.appendChild(el(doc, "span", "", "下载分享卡 PNG"));
      pngBtn.addEventListener("click", () => {
        if (!ensureExportSessionReady(doc)) return;
        const capturedSource = state.exportSource;
        const capturedSessionId = state.loadedSessionId;
        const capturedLoadSeq = sessionLoadSeq;
        const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
        const filename = `kimi-share-card-${stamp}.png`;
        if (typeof canvas.toBlob === "function") {
          canvas.toBlob(blob => {
            if (disposed) return;
            if (
              capturedSource === "session"
              && (
                state.exportSource !== "session"
                || sessionLoadSeq !== capturedLoadSeq
                || !canUseLoadedSession()
                || state.loadedSessionId !== capturedSessionId
              )
            ) {
              setNotice("warn", "会话已切换或失效，已取消旧会话分享卡下载。");
              return;
            }
            if (!blob) {
              setNotice("danger", "生成分享卡图片失败。");
              return;
            }
            const ok = triggerBlobDownload(doc, blob, filename);
            setNotice(ok ? "ok" : "warn", ok ? `已下载 ${filename}` : "图片下载受限。");
          }, "image/png");
        } else {
          setNotice("warn", "当前环境不支持 PNG 导出。");
        }
      });

      cardRow.append(darkBtn, lightBtn, pngBtn);
      container.append(cardRow, canvasWrap);
    }
  }

  function renderPanelSurface(element) {
    const doc = element.ownerDocument || document;
    ensureStyles(doc);
    const root = el(doc, "div", "ekdp-snip-root");
    root.setAttribute("data-scheme", state.scheme);
    themedRoots.add(root);
    element.textContent = "";
    element.appendChild(root);

    function render() {
      if (disposed) return;
      root.setAttribute("data-scheme", state.scheme);
      root.textContent = "";

      const header = el(doc, "header", "ekdp-snip-header");
      const titleRow = el(doc, "div", "ekdp-snip-title-row");
      const title = el(doc, "div", "ekdp-snip-title");
      title.appendChild(createIcon(doc, "bookmark", 15));
      title.appendChild(el(doc, "span", "", "会话摘录与提示词库"));
      titleRow.appendChild(title);
      header.appendChild(titleRow);

      const tabs = el(doc, "nav", "ekdp-snip-tabs");
      tabs.setAttribute("role", "tablist");
      const defs = [
        { id: "prompts", label: "提示词库", count: state.prompts.length },
        { id: "bookmarks", label: "消息书签", count: state.bookmarks.length },
        { id: "export", label: "脱敏导出", count: state.exportSource === "session" ? state.exportSelectedIds.size : state.bookmarks.length },
      ];
      for (const tab of defs) {
        const btn = el(doc, "button", `ekdp-snip-tab${state.activeTab === tab.id ? " is-active" : ""}`);
        btn.type = "button";
        btn.setAttribute("role", "tab");
        btn.setAttribute("aria-selected", String(state.activeTab === tab.id));
        btn.append(el(doc, "span", "", tab.label), el(doc, "span", "ekdp-snip-count", String(tab.count)));
        btn.addEventListener("click", () => {
          state.activeTab = tab.id;
          if (tab.id === "bookmarks" || tab.id === "export") {
            void loadCurrentSession({ silent: canUseLoadedSession() && state.currentMessages.length > 0 });
          }
          notifyAll();
        });
        tabs.appendChild(btn);
      }
      header.appendChild(tabs);
      root.appendChild(header);

      if (state.notice) {
        const bar = el(doc, "div", `ekdp-snip-notice is-${state.notice.tone || "info"}`);
        bar.appendChild(el(doc, "span", "", state.notice.text));
        const dismiss = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--ghost ekdp-snip-btn--xs");
        dismiss.type = "button";
        dismiss.setAttribute("aria-label", "关闭提示");
        dismiss.appendChild(createIcon(doc, "close", 12));
        dismiss.addEventListener("click", () => {
          state.notice = null;
          notifyAll();
        });
        bar.appendChild(dismiss);
        root.appendChild(bar);
      }

      const body = el(doc, "main", "ekdp-snip-body");
      if (state.activeTab === "prompts") renderPromptsTab(doc, body);
      else if (state.activeTab === "bookmarks") renderBookmarksTab(doc, body);
      else renderExportTab(doc, body);
      root.appendChild(body);
    }

    panelRenderers.add(render);
    render();
    void loadCurrentSession({ silent: true });

    return () => {
      panelRenderers.delete(render);
      themedRoots.delete(root);
      root.remove();
    };
  }

  function renderToolbarWidget(element) {
    const doc = element.ownerDocument || document;
    ensureStyles(doc);
    const btn = el(doc, "button", "ekdp-snip-toolbar-pill");
    btn.type = "button";
    btn.setAttribute("aria-haspopup", "dialog");
    btn.title = "快捷插入常用提示词";
    btn.appendChild(createIcon(doc, "spark", 13));
    btn.appendChild(el(doc, "span", "", "提示词"));

    const onClick = ev => {
      ev.preventDefault();
      ev.stopPropagation();
      openToolbarPopover(btn);
    };
    btn.addEventListener("click", onClick);
    element.appendChild(btn);

    return () => {
      btn.removeEventListener("click", onClick);
      closePopover();
      btn.remove();
    };
  }

  if (ctx?.theme?.onChange) {
    trackCleanup(
      ctx.theme.onChange(theme => {
        state.scheme = theme?.scheme === "light" ? "light" : "dark";
        notifyAll();
      }),
    );
  } else if (ctx?.theme?.subscribe) {
    trackCleanup(
      ctx.theme.subscribe(theme => {
        state.scheme = theme?.scheme === "light" ? "light" : "dark";
        notifyAll();
      }),
    );
  }

  if (ctx?.rightPanel?.mount) {
    panelHandle = ctx.rightPanel.mount({
      title: "会话摘录",
      render: element => renderPanelSurface(element),
    });
    trackCleanup(panelHandle);
    if (ctx?.entry?.add) {
      trackCleanup(
        ctx.entry.add({
          id: "snippets-panel",
          title: "会话摘录",
          icon: BOOKMARK_ICON_PATH,
          open: () => openPanel(),
        }),
      );
    }
  }

  if (typeof ctx?.ui?.mount === "function") {
    trackCleanup(ctx.ui.mount("composer-toolbar", element => renderToolbarWidget(element)));
  }

  if (ctx?.commands?.register) {
    try {
      await ctx.commands.register(COMMAND_OPEN, {
        title: "打开会话摘录与提示词库",
        run: () => {
          openPanel("prompts");
          return { opened: true };
        },
      });
      trackCleanup(() => {
        void ctx.commands?.unregister?.(COMMAND_OPEN)?.catch?.(() => {});
      });
    } catch (err) {
      ctx.log?.("warn", `注册命令 ${COMMAND_OPEN} 失败：${err?.message || err}`);
    }

    try {
      await ctx.commands.register(COMMAND_EXPORT, {
        title: "导出当前会话脱敏摘录",
        run: () => {
          openPanel("export");
          return { opened: true, tab: "export", sessionId: state.loadedSessionId || getActiveSessionId() };
        },
      });
      trackCleanup(() => {
        void ctx.commands?.unregister?.(COMMAND_EXPORT)?.catch?.(() => {});
      });
    } catch (err) {
      ctx.log?.("warn", `注册命令 ${COMMAND_EXPORT} 失败：${err?.message || err}`);
    }
  }

  loadPromise = loadPersistedState();

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      closePopover();
      for (const timer of activeTimers) {
        clearTimeout(timer);
      }
      activeTimers.clear();
      const urlWin = typeof window !== "undefined" ? window : null;
      for (const url of activeObjectUrls) {
        try { urlWin?.URL?.revokeObjectURL?.(url); } catch {}
      }
      activeObjectUrls.clear();
      for (const url of activeObjectUrls) {
        try { URL.revokeObjectURL(url); } catch {}
      }
      activeObjectUrls.clear();
      panelRenderers.clear();
      themedRoots.clear();
      while (cleanups.length > 0) {
        const fn = cleanups.pop();
        try { fn?.(); } catch {}
      }
      for (const style of styleNodes) {
        try { style.remove(); } catch {}
      }
      styleNodes.clear();
      panelHandle = null;
    },
  };
}

export default { id: PLUGIN_ID, activate };

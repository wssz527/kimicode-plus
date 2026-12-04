export const PLUGIN_ID = "kimicode-plus.diagnostics";

const STORAGE_PROBE_KEY = "diagnostics.probeHistory.v1";
const PROBE_HISTORY_LIMIT = 60;
const ACTIVE_SESSION_POLL_MS = 6000;
const EVENT_DEBOUNCE_MS = 1200;
const HISTORY_PAGE_SIZE = 100;
const PROBE_ALL_CONCURRENCY = 2;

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

const CANCELLED_STATUSES = new Set([
  "cancelled",
  "canceled",
  "aborted",
  "interrupted",
]);

const SHELL_TOOL_NAMES = new Set([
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

const REDACTED = "[REDACTED]";

const SECRET_PARAM_NAMES = new Set([
  "token", "key", "apikey", "api_key", "apisecret", "api_secret", "secret",
  "password", "passwd", "pwd", "auth", "authorization", "access_token",
  "refresh_token", "id_token", "sig", "sign", "signature", "bearer",
  "session", "sessionid", "session_id", "cookie", "client_secret",
  "private_key", "accesskey", "access_key", "credential", "credentials",
]);

const SECRET_ENV_KEY_RE = /(?:^|[_-])(?:token|apikey|api_key|key|secret|password|passwd|pass|auth|credential|cookie|session|signature|sig|private|privatekey)(?:$|[_-])/i;

// Sensitive tool-parameter keys (case-, underscore-, dash- and camel-insensitive),
// plus statistical keys that contain "token" but are NOT sensitive.
const NON_SENSITIVE_PARAM_KEYS = new Set([
  "maxtokens", "max_tokens", "inputtokens", "input_tokens", "outputtokens",
  "output_tokens", "totaltokens", "total_tokens", "cachereadtokens",
  "cache_read_tokens", "cachewritetokens", "cache_write_tokens",
  "tokencount", "token_count", "tokenusage", "token_usage", "tokenlimit",
  "token_limit", "maxoutputtokens", "max_output_tokens", "budgettokens",
  "budget_tokens", "reasoningtokens", "reasoning_tokens",
]);

const SECRET_PARAM_KEY_RE = new RegExp(
  "^(?:"
  + [
    "api[-_]?keys?",
    "tokens?",
    "secrets?",
    "passw(?:or)?ds?",
    "passwd",
    "pwd",
    "auth(?:orization)?",
    "bearers?",
    "cookies?",
    "credentials?",
    "private[-_]?keys?",
    "access[-_]?keys?",
    "session[-_]?ids?",
    "client[-_]?secrets?",
    "dsn",
    "connection[-_]?strings?",
    "webhooks?(_?url)?",
    "signings?(?:key|secret)?",
    "signature",
    "access[-_]?token",
    "refresh[-_]?token",
    "id[-_]?token",
    "secret[-_]?key",
    "keys?_(?:access|secret)",
  ].join("|")
  + ")$",
  "i",
);

function isSensitiveParamKey(key) {
  const clean = String(key ?? "").trim();
  if (!clean) return false;
  if (NON_SENSITIVE_PARAM_KEYS.has(clean.toLowerCase())) return false;
  if (SECRET_PARAM_NAMES.has(clean.toLowerCase().replace(/[-_.]/g, ""))) return true;
  if (SECRET_ENV_KEY_RE.test(clean)) return true;
  return SECRET_PARAM_KEY_RE.test(clean);
}

const SENSITIVE_LITERAL_LIMIT = 64;
const MIN_SENSITIVE_LITERAL_LENGTH = 4;
let sensitiveLiteralBudget = SENSITIVE_LITERAL_LIMIT;
const collectedSensitiveLiterals = new Set();
// Values that a sensitive-key check already identified as credentials in the
// current call (even 1–3 chars) are masked EXACTLY wherever they could surface:
// error codes, message bodies, Markdown/UI output. The generic literal set
// keeps a length floor to avoid censoring prose, but this set has none.
const identifiedSensitiveValues = new Set();

// Statistical keys that merely count tokens and never hold credentials; the
// generic `key: value` scrubber must leave them intact inside free-form text.
const NON_SENSITIVE_KV_KEYS = new Set([
  "max_tokens", "maxtokens", "input_tokens", "inputtokens", "output_tokens",
  "outputtokens", "total_tokens", "totaltokens", "cache_read_tokens",
  "cachereadtokens", "cache_write_tokens", "cachewritetokens", "token_count",
  "tokencount", "token_usage", "tokenusage", "token_limit", "tokenlimit",
  "budget_tokens", "budgettokens", "reasoning_tokens", "reasoningtokens",
  "prompt_tokens", "prompttokens", "completion_tokens", "completiontokens",
  "context_tokens", "contexttokens", "thinking_tokens", "thinkingtokens",
]);

function isNonSensitiveKvKey(key) {
  return NON_SENSITIVE_KV_KEYS.has(String(key ?? "").toLowerCase().replace(/[-_.]/g, "_"));
}

// Generic `key: value` / `key="value"` credential pairs inside free-form
// strings such as argument dumps or error bodies echoing `apiKey: <value>`.
const STRING_SENSITIVE_KV_HEAD_RE = /(^|[\s{[,;|(="'])(["']?(?:[\w$-]+\.)*(?:proxy[_-]?authorization|x[_-]?api[_-]?key|x[_-]?auth[_-]?token|api[_-]?key|apikey|api[_-]?secret|access[_-]?key|secret[_-]?key|private[_-]?key|client[_-]?secret|access[_-]?token|refresh[_-]?token|id[_-]?token|auth[_-]?token|authorization|credential|credentials|session[_-]?id|sessionid|password|passwd|pwd|webhook[_-]?url|webhook|signing[_-]?key|signing[_-]?secret|signature|dsn|cookie|secret|token|bearer)["']?)\s*([:=])(\s*)/gi;
const KV_SCHEME_PREFIX_Y_RE = /(bearer|basic|token)[ \t]+/iy;
const KV_OPENING_LINE_PREFIX_RE = /(?:^|[\s{[,;|(])["']?(?:[\w$-]+\.)*[\w$-]+["']?\s*[:=]\s*(?:(?:bearer|basic|token)\s+)?$/i;
const KV_NEXT_KEY_LINE_Y_RE = /(?:"[\w$.-]+"|'[\w$.-]+'|[\w$.-]+)\s*[:=]/y;

function isJsonNextKeyAt(str, quotePos, lineEnd) {
  const q = str[quotePos];
  if (q !== '"' && q !== "'") return false;
  const closeQ = str.indexOf(q, quotePos + 1);
  if (closeQ === -1 || closeQ >= lineEnd) return false;
  let k = closeQ + 1;
  while (k < lineEnd && (str[k] === " " || str[k] === "\t")) k += 1;
  return k < lineEnd && str[k] === ":";
}

function isQuoteCloseFollow(str, quoteIdx) {
  const nextCh = str[quoteIdx + 1];
  return nextCh === undefined
    || /[\s,;}\])|&<>!?:。，；！？]/.test(nextCh)
    || (nextCh === "." && !/[A-Za-z0-9_$]/.test(str[quoteIdx + 2] || ""));
}

const UNICODE_WORD_CHAR_RE = /[\p{L}\p{N}_]/u;

function isInchQuote(str, from, quoteIdx) {
  if (quoteIdx <= from || !isQuoteCloseFollow(str, quoteIdx)) return false;
  let numStart = quoteIdx;
  let dotCount = 0;
  while (numStart > from) {
    const ch = str[numStart - 1];
    if (ch >= "0" && ch <= "9") {
      numStart -= 1;
    } else if (ch === "." && dotCount === 0 && numStart < quoteIdx) {
      dotCount += 1;
      numStart -= 1;
    } else {
      break;
    }
  }
  const numStr = str.slice(numStart, quoteIdx);
  if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(numStr)) return false;
  if (numStart === from) return true;
  return /[\s(\[×]/.test(str[numStart - 1]);
}

function createPrefixQuoteState() {
  return { idx: 0, quote: "", pos: -1, brace: 0, bracket: 0, paren: 0 };
}

function advancePrefixQuoteState(str, state, to) {
  let i = state.idx;
  let active = state.quote;
  let pos = state.pos;
  let brace = state.brace;
  let bracket = state.bracket;
  let paren = state.paren;
  while (i < to) {
    const ch = str[i];
    if (ch === "\\" && active !== "'") {
      if (i + 1 >= to) break;
      i += 2;
      continue;
    }
    if (active) {
      if (ch === active) {
        active = "";
        pos = -1;
      }
      i += 1;
      continue;
    }
    if (ch === '"') {
      if (!isInchQuote(str, 0, i)) {
        active = '"';
        pos = i;
      }
    } else if (ch === "'") {
      const prev = i > 0 ? str[i - 1] : "";
      if (!prev || !UNICODE_WORD_CHAR_RE.test(prev)) {
        active = "'";
        pos = i;
      }
    } else if (ch === "{") {
      brace += 1;
    } else if (ch === "}" && brace > 0) {
      brace -= 1;
    } else if (ch === "[") {
      bracket += 1;
    } else if (ch === "]" && bracket > 0) {
      bracket -= 1;
    } else if (ch === "(") {
      paren += 1;
    } else if (ch === ")" && paren > 0) {
      paren -= 1;
    }
    i += 1;
  }
  state.idx = i;
  state.quote = active;
  state.pos = pos;
  state.brace = brace;
  state.bracket = bracket;
  state.paren = paren;
  return state;
}

function advanceLineOuterQuoteState(str, state, lineStart, to) {
  if (state.lineStart !== lineStart || to < state.idx) {
    state.lineStart = lineStart;
    state.idx = lineStart;
    state.quote = "";
    state.pos = -1;
  }
  let i = state.idx;
  let active = state.quote;
  let pos = state.pos;
  while (i < to) {
    const ch = str[i];
    if (ch === "\\" && active !== "'") {
      if (i + 1 >= to) break;
      i += 2;
      continue;
    }
    if (active) {
      if (ch === active) {
        active = "";
        pos = -1;
      }
      i += 1;
      continue;
    }
    if (ch === '"') {
      if (!isInchQuote(str, lineStart, i)) {
        active = '"';
        pos = i;
      }
    } else if (ch === "'") {
      const prev = i > lineStart ? str[i - 1] : "";
      if (!prev || !UNICODE_WORD_CHAR_RE.test(prev)) {
        active = "'";
        pos = i;
      }
    }
    i += 1;
  }
  state.idx = i;
  state.quote = active;
  state.pos = pos;
  return { quote: active, pos };
}

function stepQuoteBalanceRange(str, from, to, initState, targetQuote, checkFromBoundary) {
  let active = initState === 1 ? '"' : (initState === 2 ? "'" : "");
  for (let i = from; i < to; i += 1) {
    const ch = str[i];
    if (ch === "\\" && active !== "'" && i + 1 < to) {
      i += 1;
      continue;
    }
    if (active) {
      if (ch === active) active = "";
      continue;
    }
    if (ch === '"' || ch === "'") {
      const prev = (!checkFromBoundary || i > from) && i > 0 ? str[i - 1] : "";
      const next = str[i + 1];
      if (ch === "'" && targetQuote !== "'" && prev && UNICODE_WORD_CHAR_RE.test(prev)) {
        if (next === undefined || /[,;}\])|&<>]/.test(next)) {
          return 3;
        }
        continue;
      }
      if (prev && !/[\s=:,;{(\[|&<>!?]/.test(prev)) {
        return 3;
      }
      if (next === undefined || /[,;}\])|&<>]/.test(next)) {
        return 3;
      }
      active = ch;
    }
  }
  return active === "" ? 0 : (active === '"' ? 1 : 2);
}

function buildSuffixQuoteBalanceIndex(str, targetQuote) {
  const splits = [0];
  let pos = 64;
  while (pos < str.length) {
    while (pos < str.length && str[pos - 1] === "\\") pos += 1;
    if (pos < str.length) {
      splits.push(pos);
      pos += 64;
    }
  }
  if (splits[splits.length - 1] !== str.length) {
    splits.push(str.length);
  }
  const segCount = splits.length - 1;
  const masks = new Uint8Array(splits.length);
  let nextTrans = [0, 1, 2, 3];
  masks[segCount] = 1;
  for (let idx = segCount - 1; idx >= 0; idx -= 1) {
    const segStart = splits[idx];
    const segEnd = splits[idx + 1];
    const t0 = stepQuoteBalanceRange(str, segStart, segEnd, 0, targetQuote, false);
    const t1 = stepQuoteBalanceRange(str, segStart, segEnd, 1, targetQuote, false);
    const t2 = stepQuoteBalanceRange(str, segStart, segEnd, 2, targetQuote, false);
    const cur = [nextTrans[t0], nextTrans[t1], nextTrans[t2], 3];
    masks[idx] = (cur[0] === 0 ? 1 : 0) | (cur[1] === 0 ? 2 : 0) | (cur[2] === 0 ? 4 : 0);
    nextTrans = cur;
  }
  return { splits, masks };
}

function isSuffixQuoteBalanced(str, fromPos, targetQuote, index) {
  if (fromPos >= str.length) return true;
  const { splits, masks } = index;
  let lo = 0;
  let hi = splits.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (splits[mid] <= fromPos) lo = mid + 1;
    else hi = mid;
  }
  const endState = stepQuoteBalanceRange(str, fromPos, splits[lo], 0, targetQuote, true);
  if (endState === 3) return false;
  return (masks[lo] & (1 << endState)) !== 0;
}

function lineStartOf(str, pos) {
  for (let i = pos - 1; i >= 0; i -= 1) {
    if (str[i] === "\n" || str[i] === "\r") return i + 1;
  }
  return 0;
}

function lineEndOf(str, pos) {
  for (let i = pos; i < str.length; i += 1) {
    if (str[i] === "\n" || str[i] === "\r") return i;
  }
  return str.length;
}

function getLineBoundsCached(str, pos, cache) {
  if (cache && pos >= cache.start && pos <= cache.end) {
    return cache;
  }
  let start = pos;
  while (start > 0 && str[start - 1] !== "\n" && str[start - 1] !== "\r") {
    start -= 1;
  }
  let end = pos;
  while (end < str.length && str[end] !== "\n" && str[end] !== "\r") {
    end += 1;
  }
  if (cache) {
    cache.start = start;
    cache.end = end;
    return cache;
  }
  return { start, end };
}

function scanQuotedKvValue(str, start) {
  const quote = str[start];
  let firstEol = -1;
  let lineStart = start;
  let i = start + 1;
  while (i < str.length) {
    const ch = str[i];
    if (ch === "\\" && i + 1 < str.length) {
      const next = str[i + 1];
      if (next === "\r" || next === "\n") {
        if (firstEol === -1) firstEol = i + 1;
        if (next === "\r" && str[i + 2] === "\n") {
          i += 3;
        } else {
          i += 2;
        }
        lineStart = i;
        continue;
      }
      i += 2;
      continue;
    }
    if (ch === "\r" || ch === "\n") {
      if (firstEol === -1) firstEol = i;
      lineStart = i + 1;
      i += 1;
      continue;
    }
    if (ch === quote) {
      if (firstEol === -1) return i + 1;
      const linePrefix = str.slice(lineStart, i);
      const validCloseFollow = isQuoteCloseFollow(str, i);
      const lineEnd = lineEndOf(str, i + 1);
      const hasUnmatchedOpenDelim = (from, to, openCh, closeCh) => {
        let depth = 0;
        for (let k = from; k < to; k += 1) {
          if (str[k] === openCh) depth += 1;
          else if (str[k] === closeCh && depth > 0) depth -= 1;
        }
        return depth > 0;
      };
      const hasStructuredCloseTail = (idx, strict = false) => {
        if (idx === -1 || !isQuoteCloseFollow(str, idx)) return false;
        const tail = str.slice(idx + 1, lineEnd);
        if (/^[ \t]*[A-Za-z_][\w.-]*=/.test(tail)) {
          return true;
        }
        if (/^[ \t]*(?:[|&<>]|--?[A-Za-z0-9])/.test(tail) && (!strict || !linePrefix.endsWith(":"))) {
          return true;
        }
        if (/^[ \t]*\}/.test(tail) && !hasUnmatchedOpenDelim(i + 1, idx, "{", "}")) {
          return true;
        }
        if (/^[ \t]*\]/.test(tail) && !hasUnmatchedOpenDelim(i + 1, idx, "[", "]")) {
          return true;
        }
        if (/^[ \t]*\)/.test(tail) && !hasUnmatchedOpenDelim(i + 1, idx, "(", ")")) {
          return true;
        }
        if (strict) {
          if (/^[ \t]*[,;][ \t]*(?:"[^"\r\n]*"|'[^'\r\n]*'|[A-Za-z_][\w$.-]*)[ \t]*[:=]/.test(tail)) {
            return true;
          }
          if (/^[ \t]*[,;][ \t]*--?[A-Za-z0-9]/.test(tail) && !linePrefix.endsWith(":")) {
            return true;
          }
          if (/^[ \t]*[,;][ \t]*\}/.test(tail) && !hasUnmatchedOpenDelim(i + 1, idx, "{", "}")) {
            return true;
          }
          if (/^[ \t]*[,;][ \t]*\]/.test(tail) && !hasUnmatchedOpenDelim(i + 1, idx, "[", "]")) {
            return true;
          }
          if (/^[ \t]*[,;][ \t]*\)/.test(tail) && !hasUnmatchedOpenDelim(i + 1, idx, "(", ")")) {
            return true;
          }
          return false;
        }
        if (/^[ \t]*[,;][ \t]*(?:["'{\[}\])]|--?[A-Za-z0-9]|["']?[A-Za-z_][\w$.-]*["']?[ \t]*[:=]|(?:-?\d+(?:\.\d+)?|true|false|null)(?=[ \t]*(?:$|[,;}\])])))/.test(tail)) {
          return true;
        }
        return false;
      };
      const hasEolCloseTail = idx => {
        if (idx === -1 || !isQuoteCloseFollow(str, idx)) return false;
        return /^[ \t]*[,;]?[ \t]*$/.test(str.slice(idx + 1, lineEnd));
      };
      const hasPeriodEolCloseTail = idx => {
        if (idx === -1 || !isQuoteCloseFollow(str, idx)) return false;
        return /^[ \t]*\.[ \t]*$/.test(str.slice(idx + 1, lineEnd));
      };
      const hasValidCloseTail = idx => hasStructuredCloseTail(idx) || hasEolCloseTail(idx) || hasPeriodEolCloseTail(idx);
      let laterQuotesOnLine = 0;
      let firstLaterQuoteIdx = -1;
      for (let j = i + 1; j < lineEnd; j += 1) {
        if (str[j] === "\\" && j + 1 < lineEnd) { j += 1; continue; }
        if (str[j] === quote) {
          if (quote === "'" && j > lineStart && UNICODE_WORD_CHAR_RE.test(str[j - 1])) {
            if (j + 1 < lineEnd && UNICODE_WORD_CHAR_RE.test(str[j + 1])) {
              continue;
            }
            if (
              j >= lineStart + 2
              && (str[j - 1] === "s" || str[j - 1] === "S")
              && UNICODE_WORD_CHAR_RE.test(str[j - 2])
              && !hasStructuredCloseTail(j, true)
              && (!(hasEolCloseTail(j) || hasPeriodEolCloseTail(j)) || (linePrefix.endsWith(":") && /[ \t]/.test(str.slice(i + 1, j))))
            ) {
              continue;
            }
          }
          if (quote === '"' && isInchQuote(str, lineStart, j)) {
            continue;
          }
          if (firstLaterQuoteIdx === -1) firstLaterQuoteIdx = j;
          laterQuotesOnLine += 1;
        }
      }
      if (KV_OPENING_LINE_PREFIX_RE.test(linePrefix)) {
        if (laterQuotesOnLine % 2 === 1 && hasValidCloseTail(firstLaterQuoteIdx)) {
          return firstEol;
        }
        const afterRaw = str.slice(i + 1, lineEnd);
        if (!validCloseFollow || /^[ \t]+[^ \t,;}\])]/.test(afterRaw)) {
          const sensRe = new RegExp(STRING_SENSITIVE_KV_HEAD_RE.source, STRING_SENSITIVE_KV_HEAD_RE.flags);
          const sm = sensRe.exec(linePrefix);
          if (sm && !isNonSensitiveKvKey(sm[2])) {
            return firstEol;
          }
        }
        if (laterQuotesOnLine % 2 === 1) {
          return i + 1;
        }
      }
      if (validCloseFollow) {
        return i + 1;
      }
      // Even number of remaining matching quotes on this line means this quote
      // closes the multiline segment and later quotes pair as concatenated parts.
      if (laterQuotesOnLine % 2 === 0) {
        return i + 1;
      }
      const prevCh = i > lineStart ? str[i - 1] : "";
      if (prevCh && !/[\s{[,;(|&<>:=]/.test(prevCh)) {
        return i + 1;
      }
      if (firstLaterQuoteIdx !== -1 && !isQuoteCloseFollow(str, firstLaterQuoteIdx)) {
        return i + 1;
      }
      return firstEol;
    }
    i += 1;
  }
  return firstEol !== -1 ? firstEol : str.length;
}

function consumeConcatenatedKvTail(str, start, isOuterClosingQuote) {
  let valEnd = start;
  while (valEnd < str.length) {
    const nextCh = str[valEnd];
    if (/[\s,;}\])|&<>。，；！？]/.test(nextCh)) break;
    if (nextCh === "." && !/[A-Za-z0-9_$"'\\]/.test(str[valEnd + 1] || "")) break;
    if (/[!?:]/.test(nextCh)) {
      const after = str[valEnd + 1];
      if (after === undefined || /[\s,;}\])|&<>。，；！？]/.test(after)) break;
    }
    if (nextCh === '"' || nextCh === "'") {
      if (isOuterClosingQuote(valEnd)) break;
      const nextEnd = scanQuotedKvValue(str, valEnd);
      if (nextEnd <= valEnd) break;
      valEnd = nextEnd;
      continue;
    }
    if (nextCh === "\\" && valEnd + 1 < str.length && !/[\r\n]/.test(str[valEnd + 1])) {
      valEnd += 2;
      continue;
    }
    valEnd += 1;
  }
  return valEnd;
}

function scanSensitiveKvMatches(str, opts = null) {
  const matches = [];
  const headRe = new RegExp(STRING_SENSITIVE_KV_HEAD_RE.source, STRING_SENSITIVE_KV_HEAD_RE.flags);
  const innerMode = Boolean(opts && opts.innerMode);
  const minKeyStart = innerMode ? opts.minKeyStart : 0;
  let maxKeyStart = innerMode ? opts.maxKeyStart : str.length;
  const sharedCtx = (opts && opts.sharedCtx) || {
    openerCursor: createPrefixQuoteState(),
    suffixBalancedMaps: new Map(),
    lineCache: { start: -1, end: -1 },
  };
  const lineCache = sharedCtx.lineCache || (sharedCtx.lineCache = { start: -1, end: -1 });
  const totalOuterState = innerMode && opts.outerState
    ? { ...opts.outerState }
    : createPrefixQuoteState();
  const lineOuterState = { lineStart: -1, idx: 0, quote: "", pos: -1 };
  const hasUnclosedOpenerFast = (pos, opener) => {
    if (pos <= 0) return false;
    let st = sharedCtx.openerCursor;
    if (pos < st.idx) {
      st = createPrefixQuoteState();
      sharedCtx.openerCursor = st;
    }
    advancePrefixQuoteState(str, st, pos);
    return opener === "{" ? st.brace > 0 : (opener === "[" ? st.bracket > 0 : st.paren > 0);
  };
  const suffixBalancedFast = (fromPos, q) => {
    if (fromPos >= str.length) return true;
    let index = sharedCtx.suffixBalancedMaps.get(q);
    if (!index) {
      index = buildSuffixQuoteBalanceIndex(str, q);
      sharedCtx.suffixBalancedMaps.set(q, index);
    }
    return isSuffixQuoteBalanced(str, fromPos, q, index);
  };
  if (innerMode) {
    headRe.lastIndex = Math.max(0, minKeyStart - 1);
  }
  let m;
  while ((m = headRe.exec(str)) !== null) {
    const lead = m[1];
    const keyStart = m.index + lead.length;
    if (innerMode) {
      if (keyStart < minKeyStart) {
        headRe.lastIndex = Math.max(m.index + 1, minKeyStart);
        continue;
      }
      if (keyStart >= maxKeyStart) break;
    }
    const key = m[2];
    const sep = m[3];
    const sepWs = m[4] || "";
    const sepTailStart = m.index + m[0].length;
    if (isNonSensitiveKvKey(key)) {
      if (innerMode) headRe.lastIndex = keyStart + 1;
      continue;
    }
    let valPos = sepTailStart;
    const hasSepNewline = sepWs.includes("\n") || sepWs.includes("\r");
    if (valPos >= str.length) continue;
    if (hasSepNewline) {
      KV_NEXT_KEY_LINE_Y_RE.lastIndex = valPos;
      if (KV_NEXT_KEY_LINE_Y_RE.test(str)) {
        const nlIdx = sepWs.indexOf("\n");
        const crIdx = sepWs.indexOf("\r");
        const cut = nlIdx >= 0 && crIdx >= 0 ? Math.min(nlIdx, crIdx) : Math.max(nlIdx, crIdx);
        const nextPos = sepTailStart - sepWs.length + Math.max(0, cut);
        headRe.lastIndex = innerMode ? Math.max(keyStart + 1, nextPos) : nextPos;
        continue;
      }
    }
    let schemeWord = "";
    KV_SCHEME_PREFIX_Y_RE.lastIndex = valPos;
    const sm = KV_SCHEME_PREFIX_Y_RE.exec(str);
    if (sm) {
      const afterScheme = valPos + sm[0].length;
      if (afterScheme < str.length && !/[\r\n,;}\])]/.test(str[afterScheme])) {
        schemeWord = sm[1];
        valPos = afterScheme;
      }
    }
    if (valPos >= str.length) continue;
    const keyLineStart = getLineBoundsCached(str, m.index, lineCache).start;
    const lineOuter = advanceLineOuterQuoteState(str, lineOuterState, keyLineStart, valPos);
    if (valPos < totalOuterState.idx) {
      totalOuterState.idx = 0;
      totalOuterState.quote = "";
      totalOuterState.pos = -1;
      totalOuterState.brace = 0;
      totalOuterState.bracket = 0;
      totalOuterState.paren = 0;
    }
    advancePrefixQuoteState(str, totalOuterState, valPos);
    const totalOuter = lineOuter.quote
      ? lineOuter
      : { quote: totalOuterState.quote, pos: totalOuterState.pos };
    const isOuterClosingQuote = quoteIdx => {
      const q = str[quoteIdx];
      const matchedOuter = lineOuter.quote === q ? lineOuter : (totalOuter.quote === q ? totalOuter : null);
      if (!matchedOuter) return false;
      if (!isQuoteCloseFollow(str, quoteIdx)) return false;
      const sameLineOuter = matchedOuter.pos >= keyLineStart;
      const betweenOuterAndKey = sameLineOuter && matchedOuter.pos >= 0
        ? str.slice(matchedOuter.pos + 1, m.index + lead.length)
        : "";
      if (sameLineOuter && /[;:,]/.test(betweenOuterAndKey)) return false;
      const outerTightToKey = sameLineOuter && /^-{0,2}$/.test(betweenOuterAndKey);
      let commandOuterCache = null;
      const getIsCommandOuter = () => {
        if (commandOuterCache !== null) return commandOuterCache;
        if (!sameLineOuter || matchedOuter.pos <= keyLineStart) {
          commandOuterCache = false;
          return false;
        }
        const firstColon = str.indexOf(":", keyLineStart);
        if (firstColon !== -1 && firstColon < matchedOuter.pos) {
          commandOuterCache = false;
          return false;
        }
        const beforeOuter = str.slice(keyLineStart, matchedOuter.pos);
        if (KV_OPENING_LINE_PREFIX_RE.test(beforeOuter)) {
          commandOuterCache = false;
          return false;
        }
        if (outerTightToKey) {
          const cliFlagsRe = betweenOuterAndKey.startsWith("-")
            ? /^[ \t]*(?:sudo[ \t]+)?(?:[\w./-]+[ \t]+)(?:--?[A-Za-z0-9][\w-]*(?:=[^\s"']*)?[ \t]+)*$/
            : /^[ \t]*(?:sudo[ \t]+)?(?:[\w./-]+[ \t]+)(?:--?[A-Za-z0-9][\w-]*(?:=[^\s"']*)?[ \t]+)+$/;
          commandOuterCache = cliFlagsRe.test(beforeOuter);
        } else {
          commandOuterCache = sep === "="
            && /^[ \t]*(?:sudo[ \t]+)?(?:[\w./-]*\/)?(?:sh|bash|zsh|dash|ksh|fish)[ \t]+-[A-Za-z]*c[ \t]+$/i.test(beforeOuter);
        }
        return commandOuterCache;
      };
      const lineEnd = getLineBoundsCached(str, quoteIdx + 1, lineCache).end;
      const afterStart = quoteIdx + 1;
      if (afterStart < lineEnd) {
        const afterFirst = str[afterStart];
        if (afterFirst === " " || afterFirst === "\t") {
          let p = afterStart;
          while (p < lineEnd && (str[p] === " " || str[p] === "\t")) p += 1;
          if (p < lineEnd) {
            const isCommandOuter = getIsCommandOuter();
            const isLineCont = isCommandOuter && p + 1 === lineEnd && str[p] === "\\";
            const afterWsHead = str.slice(p, Math.min(lineEnd, p + 16));
            const isShellOp = isCommandOuter && /^(?:\|\|?|&&)(?:$|[ \t])/.test(afterWsHead);
            const isCliArg = isCommandOuter && outerTightToKey && /^(?:--?[A-Za-z0-9]|https?:\/\/)/.test(afterWsHead);
            if (!isLineCont && !isShellOp && !isCliArg) return false;
          }
        } else if (afterFirst === "}" || afterFirst === "]" || afterFirst === ")") {
          const opener = afterFirst === "}" ? "{" : (afterFirst === "]" ? "[" : "(");
          if (!hasUnclosedOpenerFast(matchedOuter.pos, opener)) return false;
          let p = afterStart;
          while (p < lineEnd && (str[p] === "}" || str[p] === "]" || str[p] === ")")) p += 1;
          const wsStart = p;
          while (p < lineEnd && (str[p] === " " || str[p] === "\t")) p += 1;
          if (p < lineEnd) {
            const ch = str[p];
            if (ch === "," || ch === ";") {
              p += 1;
              while (p < lineEnd && (str[p] === " " || str[p] === "\t")) p += 1;
              if (p < lineEnd) {
                const afterSep = str[p];
                if (afterSep !== "}" && afterSep !== "]" && afterSep !== ")" && afterSep !== '"' && afterSep !== "'") {
                  return false;
                }
                if ((afterSep === '"' || afterSep === "'") && !isJsonNextKeyAt(str, p, lineEnd) && !hasUnclosedOpenerFast(matchedOuter.pos, "[")) {
                  return false;
                }
              }
            } else if (p > wsStart && (ch === "|" || ch === "&")) {
              const opHead = str.slice(p, Math.min(lineEnd, p + 3));
              if (!/^(?:\|\|?|&&)(?:$|[ \t])/.test(opHead) || !getIsCommandOuter()) return false;
            } else {
              return false;
            }
          }
        } else if (afterFirst === "," || afterFirst === ";") {
          let p = afterStart + 1;
          while (p < lineEnd && (str[p] === " " || str[p] === "\t")) p += 1;
          if (p < lineEnd) {
            const ch = str[p];
            if (ch !== "}" && ch !== "]" && ch !== ")" && ch !== '"' && ch !== "'") return false;
            if ((ch === '"' || ch === "'") && !isJsonNextKeyAt(str, p, lineEnd) && !hasUnclosedOpenerFast(matchedOuter.pos, "[")) {
              return false;
            }
          }
        } else if (afterFirst === "." && afterStart + 1 === lineEnd) {
          // terminal period at end of line
        } else {
          return false;
        }
      }
      if (!suffixBalancedFast(afterStart, q)) {
        return false;
      }
      return true;
    };
    const firstCh = str[valPos];
    let valEnd = valPos;
    if (innerMode && opts.outerCloseQuoteIdx === valPos) {
      headRe.lastIndex = keyStart + 1;
      continue;
    }
    if (firstCh === '"' || firstCh === "'") {
      valEnd = scanQuotedKvValue(str, valPos);
      valEnd = consumeConcatenatedKvTail(str, valEnd, isOuterClosingQuote);
    } else {
      if (str.startsWith(REDACTED, valPos)) {
        const afterRedacted = str[valPos + REDACTED.length];
        if (afterRedacted === undefined || /[\s,;}\])"'<>|&]/.test(afterRedacted)) {
          valEnd = valPos + REDACTED.length;
        } else {
          valEnd = valPos + REDACTED.length;
          while (valEnd < str.length && !/[\s,;}\])"'<>]/.test(str[valEnd])) {
            if (str[valEnd] === "\\" && valEnd + 1 < str.length && !/[\r\n]/.test(str[valEnd + 1])) {
              valEnd += 2;
              continue;
            }
            valEnd += 1;
          }
        }
      } else {
        while (valEnd < str.length && !/[\s,;}\])"'<>]/.test(str[valEnd])) {
          if (str[valEnd] === "\\" && valEnd + 1 < str.length && !/[\r\n]/.test(str[valEnd + 1])) {
            valEnd += 2;
            continue;
          }
          valEnd += 1;
        }
      }
      if (valEnd < str.length && (str[valEnd] === '"' || str[valEnd] === "'") && !isOuterClosingQuote(valEnd)) {
        valEnd = consumeConcatenatedKvTail(str, valEnd, isOuterClosingQuote);
      }
    }
    if (valEnd <= valPos) {
      if (innerMode) headRe.lastIndex = keyStart + 1;
      continue;
    }
    if (!innerMode) {
      valEnd = extendSpanForInnerKv(str, valPos, valEnd, totalOuterState, sharedCtx);
    } else if (valEnd > maxKeyStart) {
      maxKeyStart = valEnd;
    }
    const rawValue = str.slice(valPos, valEnd);
    matches.push({
      start: m.index,
      end: valEnd,
      lead,
      key,
      sep,
      schemeWord,
      rawValue,
      valueStart: valPos,
      headerLen: sepTailStart - m.index,
    });
    headRe.lastIndex = innerMode ? (keyStart + 1) : valEnd;
  }
  return matches;
}

function extendSpanForInnerKv(str, valStart, valEnd, outerState = null, sharedCtx = null) {
  const slice = str.slice(valStart, valEnd);
  if ((!slice.includes('"') && !slice.includes("'")) || (!slice.includes(":") && !slice.includes("="))) {
    return valEnd;
  }
  const hasClosedOuterQuote = valEnd - valStart >= 2
    && (str[valStart] === '"' || str[valStart] === "'")
    && str[valEnd - 1] === str[valStart];
  const outerCloseQuoteIdx = hasClosedOuterQuote && /[,;}\])]/.test(str[valEnd] || "")
    ? valEnd - 1
    : -1;
  let extendedEnd = valEnd;
  for (const hit of scanSensitiveKvMatches(str, {
    innerMode: true,
    minKeyStart: valStart,
    maxKeyStart: valEnd,
    outerCloseQuoteIdx,
    outerState,
    sharedCtx,
  })) {
    if (hit.end > extendedEnd) {
      extendedEnd = hit.end;
    }
  }
  return extendedEnd;
}

function addSensitiveLiteral(sink, rawValue) {
  const value = String(rawValue ?? "").trim().replace(/^["']+|["']+$/g, "").trim();
  if (!value || value === REDACTED || value.length < MIN_SENSITIVE_LITERAL_LENGTH) return;
  if (/^(?:\d+(?:\.\d+)?|true|false|null|undefined|none|nil|yes|no|on|off|ok)$/i.test(value)) return;
  if (sink.size >= sensitiveLiteralBudget) return;
  sink.add(value);
  const scheme = /^(?:bearer|basic|token)\s+(.+)$/i.exec(value);
  if (scheme && scheme[1].trim().length >= MIN_SENSITIVE_LITERAL_LENGTH && sink.size < sensitiveLiteralBudget) {
    sink.add(scheme[1].trim());
  }
}

// Exact masking for values identified by a sensitive param key in the current
// call. No length floor and no type restriction: a 1–3 character or numeric
// credential identified by `apiKey` / `token` / `secret` / `password` must
// still never echo into error codes, message bodies or rendered output.
// Whole-value matching only (the redaction pass splits on this exact string),
// so unrelated timestamps or port numbers sharing a digit substring are safe;
// prose masking keeps the length floor via the generic literal set.
function addIdentifiedSensitiveValue(rawValue) {
  const value = String(rawValue ?? "").trim().replace(/^["']+|["']+$/g, "").trim();
  if (!value || value === REDACTED) return;
  identifiedSensitiveValues.add(value);
  const scheme = /^(?:bearer|basic|token)\s+(.+)$/i.exec(value);
  if (scheme && scheme[1].trim()) {
    identifiedSensitiveValues.add(scheme[1].trim());
  }
}

function collectSensitiveFromKeyValues(containerKey, val) {
  if (!val || typeof val !== "object" || Array.isArray(val)) return;
  for (const [k, v] of Object.entries(val)) {
    if (v === null || v === undefined) continue;
    if (typeof v === "string" && v.trim() && isSensitiveParamKey(k)) {
      addSensitiveLiteral(collectedSensitiveLiterals, v);
      addIdentifiedSensitiveValue(v);
    } else if ((typeof v === "number" || typeof v === "boolean") && isSensitiveParamKey(k)) {
      // Numeric/boolean scalars under sensitive keys are credentials too
      // (e.g. password: 123) — record their exact string form for masking.
      addIdentifiedSensitiveValue(String(v));
    } else if (v && typeof v === "object" && !Array.isArray(v) && containerKey === "env") {
      collectSensitiveFromKeyValues(containerKey, v);
    }
  }
}

const SECRET_FLAG_NAMES = new Set([
  "--token", "--api-key", "--apikey", "--secret", "--password", "--passwd", "--auth",
  "--header", "-H", "-e", "--env", "--env-file", "--credential", "--key",
]);

const TOOL_ENV_KEYS = new Set(["env", "envFile", "env_file"]);
const TOOL_HEADER_KEYS = new Set(["headers", "header", "httpHeaders", "http_headers"]);

const SECRET_TOKEN_PATTERNS = [
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}\b/g,
  /\bsk-[A-Za-z0-9_-]{8,}\b/g,
  /\bghp_[A-Za-z0-9]{20,}\b/g,
  /\bgho_[A-Za-z0-9]{20,}\b/g,
  /\bghu_[A-Za-z0-9]{20,}\b/g,
  /\bghs_[A-Za-z0-9]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  /\bAKIA[A-Z0-9]{12,}\b/g,
  /\bAIza[A-Za-z0-9_-]{30,}\b/g,
  /\bbot\d{6,}:[A-Za-z0-9_-]{25,}\b/g,
];

function maskSecretTail(text) {
  const raw = String(text || "");
  if (!raw) return "";
  return raw.length <= 6
    ? `${REDACTED}`
    : `${raw.slice(0, 3)}…${REDACTED}`;
}

export function redactUrl(rawUrl) {
  const raw = String(rawUrl || "").trim();
  if (!raw) return "";
  let text = raw.replace(
    /^([a-z][a-z0-9+.-]*:\/\/)([^/@\s:]+):([^/@\s]+)@/i,
    (_m, scheme, user, pass) => `${scheme}${maskSecretTail(user)}:${maskSecretTail(pass)}@`,
  );
  text = text.replace(/\/bot(\d{6,}):([^/?#\s&]+)/gi, (_m, botId) => `/bot${botId}:${REDACTED}`);
  const qIdx = text.indexOf("?");
  if (qIdx === -1) return text;
  const head = text.slice(0, qIdx + 1);
  const query = text.slice(qIdx + 1);
  const hashIdx = query.indexOf("#");
  const hash = hashIdx === -1 ? "" : query.slice(hashIdx);
  const queryBody = hashIdx === -1 ? query : query.slice(0, hashIdx);
  if (!queryBody) return text;
  const parts = queryBody.split("&").map(pair => {
    if (!pair) return pair;
    const eq = pair.indexOf("=");
    const name = eq === -1 ? pair : pair.slice(0, eq);
    const value = eq === -1 ? "" : pair.slice(eq + 1);
    const bare = name.toLowerCase().replace(/[-_.]/g, "");
    if (SECRET_PARAM_NAMES.has(bare) || (SECRET_ENV_KEY_RE.test(name) && value !== "")) {
      return `${name}=${encodeURIComponent(REDACTED)}`;
    }
    return pair;
  });
  return `${head}${parts.join("&")}${hash}`;
}

export function redactArgs(rawArgs) {
  if (!Array.isArray(rawArgs)) return [];
  const out = [];
  let redactNext = false;
  for (const item of rawArgs) {
    const arg = String(item ?? "");
    const lower = arg.toLowerCase();
    if (redactNext) {
      out.push(REDACTED);
      redactNext = false;
      continue;
    }
    if (SECRET_FLAG_NAMES.has(arg) || /^(--token|--api-key|--apikey|--secret|--password|--passwd|--auth)=/i.test(arg)) {
      const eq = arg.indexOf("=");
      if (eq !== -1) {
        out.push(`${arg.slice(0, eq)}=${REDACTED}`);
      } else {
        out.push(arg);
        redactNext = true;
      }
      continue;
    }
    if (arg === "-H" || lower === "--header" || arg === "-e" || lower === "--env") {
      out.push(arg);
      redactNext = true;
      continue;
    }
    out.push(redactSensitiveText(arg));
  }
  return out;
}

function redactKeyValues(rawObj) {
  if (!rawObj || typeof rawObj !== "object" || Array.isArray(rawObj)) return undefined;
  const out = {};
  for (const [key, val] of Object.entries(rawObj)) {
    if (val === undefined) continue;
    out[key] = REDACTED;
  }
  return out;
}

const REDACT_DEPTH_LIMIT = 8;

function looksLikeJsonText(text) {
  const t = String(text ?? "").trim();
  if (!t || t.length > 65536) return null;
  const first = t[0];
  if (first !== "{" && first !== "[") return null;
  if (first === "{" ? !t.endsWith("}") : !t.endsWith("]")) return null;
  return t;
}

const MAX_JSON_PARSE_LAYERS = 3;

function redactJsonString(text, jsonDepth = 0) {
  if (jsonDepth >= MAX_JSON_PARSE_LAYERS) return null;
  const candidate = looksLikeJsonText(text);
  if (!candidate) return null;
  let parsed;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  return JSON.stringify(redactPayload(parsed, 0, null, jsonDepth + 1));
}

export function redactPayload(value, depth = 0, seen = null, jsonDepth = 0) {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    const redactedJson = redactJsonString(value, jsonDepth);
    if (redactedJson !== null) return redactedJson;
    return redactSensitiveText(value);
  }
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (depth >= REDACT_DEPTH_LIMIT) return REDACTED;
  if (typeof value !== "object") return value;

  const seenSet = seen || new Set();
  if (seenSet.has(value)) return REDACTED;
  seenSet.add(value);

  try {
    if (Array.isArray(value)) {
      return value.map(item => redactPayload(item, depth + 1, seenSet, jsonDepth));
    }
    const out = {};
    for (const [key, val] of Object.entries(value)) {
      if (TOOL_ENV_KEYS.has(key) || TOOL_HEADER_KEYS.has(key)) {
        out[key] = redactKeyValues(val) ?? REDACTED;
        collectSensitiveFromKeyValues(key, val);
      } else if (isSensitiveParamKey(key)) {
        if (typeof val === "string" && val.trim()) {
          addSensitiveLiteral(collectedSensitiveLiterals, val);
          addIdentifiedSensitiveValue(val);
        } else if (typeof val === "number" || typeof val === "boolean") {
          addIdentifiedSensitiveValue(String(val));
        }
        out[key] = val === null || val === undefined ? val : REDACTED;
      } else {
        out[key] = redactPayload(val, depth + 1, seenSet, jsonDepth);
      }
    }
    return out;
  } finally {
    seenSet.delete(value);
  }
}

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
const DEMOTED_ERROR_CODE = "unknown_error";

function isDisplayableErrorCode(code) {
  const c = String(code ?? "").trim();
  if (!c || c.length > 64) return false;
  if (/^HTTP [1-5]\d\d$/.test(c)) return true;
  if (c.includes(" ") || /["'`<>(){}[\];,=\\]/.test(c)) return false;
  if (CONTROLLED_ERROR_CODE_FAMILIES.some(re => re.test(c))) return true;
  return CONTROLLED_DOTTED_ERROR_CODES.has(c.toLowerCase()) && c === c.toLowerCase();
}

function displayableErrorCode(rawCode) {
  const redacted = redactSensitiveLiteralText(String(rawCode ?? ""));
  if (!redacted || redacted.includes(REDACTED)) {
    return redacted ? DEMOTED_ERROR_CODE : "";
  }
  if (isDisplayableErrorCode(redacted)) return redacted;
  return DEMOTED_ERROR_CODE;
}

function safeDisplayableHttpStatus(rawStatus) {
  if (rawStatus === null || rawStatus === undefined) return null;
  if (!Number.isInteger(rawStatus) || rawStatus < 100 || rawStatus > 599) return null;
  const asStr = String(rawStatus);
  if (identifiedSensitiveValues.has(asStr) || collectedSensitiveLiterals.has(asStr)) return null;
  return rawStatus;
}

function redactCollectedStrings(text) {
  const raw = String(text ?? "");
  if (!raw) return raw;
  let out = raw;
  if (identifiedSensitiveValues.size > 0) {
    for (const literal of identifiedSensitiveValues) {
      if (out.includes(literal)) out = out.split(literal).join(REDACTED);
    }
  }
  if (collectedSensitiveLiterals.size > 0) {
    for (const literal of collectedSensitiveLiterals) {
      if (out.includes(literal)) out = out.split(literal).join(REDACTED);
    }
  }
  return out;
}

export function redactSensitiveText(text) {
  const raw = String(text ?? "");
  if (!raw) return "";
  let out = raw;

  out = out.replace(
    /\b[a-z][a-z0-9+.-]*:\/\/[^\s"'`<>()]+/gi,
    match => redactUrl(match),
  );

  for (const pattern of SECRET_TOKEN_PATTERNS) {
    out = out.replace(pattern, match => maskSecretTail(match));
  }

  const evalShellWord = rawWord => {
    const s = String(rawWord ?? "").trim();
    if (!s) return "";
    let outVal = "";
    let q = "";
    for (let i = 0; i < s.length; i += 1) {
      const ch = s[i];
      if (!q) {
        if (ch === "'" || ch === '"') { q = ch; continue; }
        if (ch === "\\") {
          if (s[i + 1] === "\r" && s[i + 2] === "\n") { i += 2; continue; }
          if (s[i + 1] === "\n") { i += 1; continue; }
          if (i + 1 < s.length) { outVal += s[i + 1]; i += 1; continue; }
        }
        outVal += ch;
      } else if (q === "'") {
        if (ch === "'") { q = ""; continue; }
        outVal += ch;
      } else {
        if (ch === '"') { q = ""; continue; }
        if (ch === "\\") {
          if (s[i + 1] === "\r" && s[i + 2] === "\n") { i += 2; continue; }
          if (s[i + 1] === "\n") { i += 1; continue; }
          if (i + 1 < s.length) { outVal += s[i + 1]; i += 1; continue; }
        }
        outVal += ch;
      }
    }
    return outVal.trim();
  };

  const recordInlineSensitiveValue = rawVal => {
    const candidates = [
      String(rawVal ?? "").trim().replace(/^["']+|["']+$/g, "").trim(),
      evalShellWord(rawVal),
    ];
    for (const cleanVal of candidates) {
      if (!cleanVal || cleanVal === REDACTED) continue;
      if (/^(?:true|false|null|undefined|none|nil)$/i.test(cleanVal)) continue;
      addSensitiveLiteral(collectedSensitiveLiterals, cleanVal);
      addIdentifiedSensitiveValue(cleanVal);
    }
  };

  const detectLineEnclosingQuote = (str, pos) => {
    const lineStart = str.lastIndexOf("\n", pos - 1) + 1;
    const stack = [{ quote: "", cmdSub: false }];
    for (let i = lineStart; i < pos; i += 1) {
      const ch = str[i];
      const top = stack[stack.length - 1];
      if (!top.quote) {
        if (ch === "#") {
          const prev = i > lineStart ? str[i - 1] : "";
          const isWordStart = i === lineStart
            || /[\s;&|()]/.test(prev)
            || (prev === "{" && (i < lineStart + 2 || str[i - 2] !== "$"));
          if (isWordStart) break;
        }
        if (ch === "\\") {
          if (str[i + 1] === "\r" && str[i + 2] === "\n") { i += 2; continue; }
          i += 1;
          continue;
        }
        if (ch === "$" && str[i + 1] === "(") {
          stack.push({ quote: "", cmdSub: true });
          i += 1;
          continue;
        }
        if (ch === ")" && top.cmdSub && stack.length > 1) {
          stack.pop();
          continue;
        }
        if (ch === '"' || ch === "'") {
          if (ch === "'" && i > lineStart && /[A-Za-z0-9]/.test(str[i - 1]) && i + 1 < pos && /[A-Za-z]/.test(str[i + 1])) {
            continue;
          }
          top.quote = ch;
        }
      } else if (top.quote === '"') {
        if (ch === "\\") {
          if (str[i + 1] === "\r" && str[i + 2] === "\n") { i += 2; continue; }
          i += 1;
          continue;
        }
        if (ch === "$" && str[i + 1] === "(") {
          stack.push({ quote: "", cmdSub: true });
          i += 1;
          continue;
        }
        if (ch === '"') top.quote = "";
      } else if (ch === "'") {
        top.quote = "";
      }
    }
    return stack[stack.length - 1].quote;
  };

  const scanCmdSubExpr = (str, startDollar, enclosingQuote) => {
    let j = startDollar + 2;
    let parenDepth = 0;
    while (j < str.length) {
      const c = str[j];
      if (enclosingQuote && c === enclosingQuote && parenDepth === 0) break;
      if (c === "\\") {
        if (str[j + 1] === "\r" && str[j + 2] === "\n") { j += 3; continue; }
        j += (j + 1 < str.length) ? 2 : 1;
        continue;
      }
      if (c === "'") {
        j += 1;
        while (j < str.length && str[j] !== "'") j += 1;
        if (j < str.length && str[j] === "'") j += 1;
        continue;
      }
      if (c === '"') {
        j = scanDoubleQuotedExpr(str, j, enclosingQuote);
        continue;
      }
      if (c === "$" && str[j + 1] === "(") {
        j = scanCmdSubExpr(str, j, enclosingQuote);
        continue;
      }
      if (c === "(") { parenDepth += 1; j += 1; continue; }
      if (c === ")") {
        if (parenDepth === 0) return j + 1;
        parenDepth -= 1;
        j += 1;
        continue;
      }
      j += 1;
    }
    return j;
  };

  const scanDoubleQuotedExpr = (str, openIdx, enclosingQuote) => {
    let j = openIdx + 1;
    let firstNewline = -1;
    while (j < str.length) {
      const c = str[j];
      if (c === "\\") {
        if (str[j + 1] === "\r" && str[j + 2] === "\n") { j += 3; continue; }
        j += (j + 1 < str.length) ? 2 : 1;
        continue;
      }
      if (c === "$" && str[j + 1] === "(") {
        j = scanCmdSubExpr(str, j, enclosingQuote);
        continue;
      }
      if (c === '"') return j + 1;
      if (enclosingQuote && enclosingQuote !== '"' && c === enclosingQuote) break;
      if ((c === "\r" || c === "\n") && firstNewline === -1) firstNewline = j;
      j += 1;
    }
    return firstNewline !== -1 ? firstNewline : j;
  };

  const scanSingleQuotedExpr = (str, openIdx, enclosingQuote) => {
    let j = openIdx + 1;
    let firstNewline = -1;
    while (j < str.length) {
      const c = str[j];
      if (enclosingQuote && enclosingQuote !== "'" && c === enclosingQuote) break;
      if (c === "\\" && enclosingQuote === '"') {
        if (str[j + 1] === "\r" && str[j + 2] === "\n") { j += 3; continue; }
        j += (j + 1 < str.length) ? 2 : 1;
        continue;
      }
      if (c === "'") return j + 1;
      if ((c === "\r" || c === "\n") && firstNewline === -1) firstNewline = j;
      j += 1;
    }
    return firstNewline !== -1 ? firstNewline : j;
  };

  // POSIX shell word scanner: handles backslash-newline line continuations,
  // nested $(...) inside double quotes, stops at shell metacharacters, keeps `,`
  // inside words, and stops before an unescaped enclosing quote.
  const scanShellFlagValue = (str, start, enclosingQuote) => {
    let i = start;
    while (i < str.length) {
      const ch = str[i];
      if (ch === "\\") {
        if (str[i + 1] === "\r" && str[i + 2] === "\n") { i += 3; continue; }
        if (str[i + 1] === "\n") { i += 2; continue; }
        i += (i + 1 < str.length) ? 2 : 1;
        continue;
      }
      if (/[\s;&|<>()`]/.test(ch)) break;
      if (enclosingQuote && ch === enclosingQuote) break;
      if (ch === "$" && str[i + 1] === "(") {
        i = scanCmdSubExpr(str, i, enclosingQuote);
        continue;
      }
      if (ch === '"') {
        i = scanDoubleQuotedExpr(str, i, enclosingQuote);
        continue;
      }
      if (ch === "'") {
        i = scanSingleQuotedExpr(str, i, enclosingQuote);
        continue;
      }
      i += 1;
    }
    return i - start;
  };

  const extractHeaderOrEnvSecrets = (flagPart, valuePart) => {
    const inner = evalShellWord(valuePart);
    if (!inner) return;
    if (/^-{1,2}(?:header|H)$/i.test(flagPart)) {
      for (const hit of scanSensitiveKvMatches(inner)) {
        recordInlineSensitiveValue(hit.rawValue);
      }
      return;
    }
    if (/^-{1,2}(?:env|e)$/i.test(flagPart)) {
      const eqIdx = inner.indexOf("=");
      if (eqIdx > 0) {
        const k = inner.slice(0, eqIdx).trim();
        const v = inner.slice(eqIdx + 1).trim();
        if (v && !isNonSensitiveKvKey(k) && (SECRET_ENV_KEY_RE.test(k) || isSensitiveParamKey(k))) {
          recordInlineSensitiveValue(v);
        }
      }
    }
  };

  const stripPosixLineContinuations = str => {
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
          // POSIX comments run verbatim to the newline; a trailing backslash
          // inside a comment never continues onto the next line.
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
  };

  {
    const { norm, map } = stripPosixLineContinuations(out);
    const cliFlagLeadRe = /(^|[\s;&|<>(),"'])(-{1,2}(?:token|api-key|apikey|secret|password|passwd|auth|key|header|env|env-file|H|e)\b)([=:]\s*|[ \t]+)/gi;
    const cliOuterState = createPrefixQuoteState();
    const cliSharedCtx = { openerCursor: createPrefixQuoteState(), suffixBalancedMaps: new Map() };
    let built = "";
    let normCursor = 0;
    let origCursor = 0;
    let m;
    while ((m = cliFlagLeadRe.exec(norm)) !== null) {
      if (m.index < normCursor) { cliFlagLeadRe.lastIndex = normCursor; continue; }
      const lead = m[1];
      const flagPart = m[2];
      const sepPart = m[3];
      const valStart = m.index + m[0].length;
      const enclosing = detectLineEnclosingQuote(norm, m.index + lead.length);
      const valLen = scanShellFlagValue(norm, valStart, enclosing);
      if (valLen <= 0) continue;
      let valEnd = valStart + valLen;
      const origStart = map[m.index];
      let origEnd = map[valEnd];
      let origValuePart = out.slice(map[valStart], origEnd);
      let normValuePart = norm.slice(valStart, valEnd);
      if (normValuePart.includes('"') || normValuePart.includes("'")) {
        const flagLineStart = lineStartOf(norm, m.index + lead.length);
        const beforeFlag = norm.slice(flagLineStart, m.index + lead.length);
        const isCleanCliLinePrefix = !KV_OPENING_LINE_PREFIX_RE.test(beforeFlag)
          && !beforeFlag.includes(":")
          && /^[ \t]*(?:sudo[ \t]+)?(?:[\w./-]+[ \t]+)(?:--?[A-Za-z0-9][\w-]*(?:=[^\s"']*)?[ \t]+)*$/.test(beforeFlag);
        if (!isCleanCliLinePrefix) {
          advancePrefixQuoteState(norm, cliOuterState, valStart);
          const extendedEnd = extendSpanForInnerKv(norm, valStart, valEnd, cliOuterState, cliSharedCtx);
          if (extendedEnd > valEnd) {
            valEnd = extendedEnd;
            origEnd = map[valEnd];
            origValuePart = out.slice(map[valStart], origEnd);
            normValuePart = norm.slice(valStart, valEnd);
          }
        }
      }
      if (/^-{1,2}(?:header|env|env-file|H|e)$/i.test(flagPart)) {
        extractHeaderOrEnvSecrets(flagPart, origValuePart);
        if (normValuePart !== origValuePart) {
          extractHeaderOrEnvSecrets(flagPart, normValuePart);
        }
      } else {
        recordInlineSensitiveValue(origValuePart);
        if (normValuePart !== origValuePart) {
          recordInlineSensitiveValue(normValuePart);
        }
      }
      const sepOut = sepPart.startsWith("=") || sepPart.startsWith(":") ? sepPart[0] : " ";
      const maskedValue = (normValuePart.startsWith('"') && normValuePart.endsWith('"') && normValuePart.length >= 2)
        ? `"${REDACTED}"`
        : ((normValuePart.startsWith("'") && normValuePart.endsWith("'") && normValuePart.length >= 2)
          ? `'${REDACTED}'`
          : REDACTED);
      const repl = `${lead}${flagPart}${sepOut}${maskedValue}`;
      built += out.slice(origCursor, origStart) + repl;
      normCursor = valEnd;
      origCursor = origEnd;
      cliFlagLeadRe.lastIndex = normCursor;
    }
    if (normCursor > 0) {
      out = built + out.slice(origCursor);
    }
  }

  {
    const { norm, map } = stripPosixLineContinuations(out);
    const envLeadRe = /(^|[\s;&|<>()])([A-Za-z][A-Za-z0-9_]{1,40})=/g;
    const envOuterState = createPrefixQuoteState();
    const envSharedCtx = { openerCursor: createPrefixQuoteState(), suffixBalancedMaps: new Map() };
    let built = "";
    let normCursor = 0;
    let origCursor = 0;
    let m;
    while ((m = envLeadRe.exec(norm)) !== null) {
      if (m.index < normCursor) { envLeadRe.lastIndex = normCursor; continue; }
      const lead = m[1];
      const key = m[2];
      if (!SECRET_ENV_KEY_RE.test(key) || /^(https?|wss?)$/i.test(key)) continue;
      const valStart = m.index + m[0].length;
      const enclosing = detectLineEnclosingQuote(norm, m.index + lead.length);
      const valLen = scanShellFlagValue(norm, valStart, enclosing);
      if (valLen <= 0) continue;
      let valEnd = valStart + valLen;
      const origStart = map[m.index];
      let origEnd = map[valEnd];
      let origValuePart = out.slice(map[valStart], origEnd);
      let normValuePart = norm.slice(valStart, valEnd);
      if (normValuePart.includes('"') || normValuePart.includes("'")) {
        advancePrefixQuoteState(norm, envOuterState, valStart);
        const extendedEnd = extendSpanForInnerKv(norm, valStart, valEnd, envOuterState, envSharedCtx);
        if (extendedEnd > valEnd) {
          valEnd = extendedEnd;
          origEnd = map[valEnd];
          origValuePart = out.slice(map[valStart], origEnd);
          normValuePart = norm.slice(valStart, valEnd);
        }
      }
      recordInlineSensitiveValue(origValuePart);
      if (normValuePart !== origValuePart) {
        recordInlineSensitiveValue(normValuePart);
      }
      built += out.slice(origCursor, origStart) + `${lead}${key}=${REDACTED}`;
      normCursor = valEnd;
      origCursor = origEnd;
      envLeadRe.lastIndex = normCursor;
    }
    if (normCursor > 0) {
      out = built + out.slice(origCursor);
    }
  }

  {
    const kvHits = scanSensitiveKvMatches(out);
    if (kvHits.length > 0) {
      let built = "";
      let cursor = 0;
      for (const hit of kvHits) {
        if (hit.start < cursor) continue;
        const valSlice = out.slice(hit.valueStart, hit.end);
        const stripped = valSlice.trim().replace(/^["']+|["']+$/g, "").trim();
        const withoutScheme = stripped.replace(/^(?:bearer|basic|token)[ \t]+/i, "").trim();
        if (stripped === REDACTED || withoutScheme === REDACTED) {
          continue;
        }
        addSensitiveLiteral(collectedSensitiveLiterals, hit.rawValue);
        recordInlineSensitiveValue(hit.rawValue);
        const prefix = out.slice(hit.start, hit.start + hit.headerLen);
        built += out.slice(cursor, hit.start) + `${prefix}${hit.schemeWord ? `${hit.schemeWord} ` : ""}${REDACTED}`;
        cursor = hit.end;
      }
      if (cursor > 0) {
        out = built + out.slice(cursor);
      }
    }
  }

  out = out.replace(
    /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
    () => "[REDACTED_PRIVATE_KEY]",
  );

  out = out.replace(
    /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]{0,4000}$/g,
    () => "[REDACTED_PRIVATE_KEY]",
  );

  return out;
}

function redactDisplayText(text, maxLen = 0) {
  const redacted = redactSensitiveLiteralText(text);
  return maxLen > 0 ? truncate(redacted, maxLen) : redacted;
}

export function redactSensitiveLiteralText(text) {
  return redactSensitiveText(redactCollectedStrings(text));
}

export function beginSensitiveLiteralScope() {
  collectedSensitiveLiterals.clear();
  identifiedSensitiveValues.clear();
  sensitiveLiteralBudget = SENSITIVE_LITERAL_LIMIT;
}

// Keep the collected literals after the scope closes so later render/export
// passes can still replace them; the next beginSensitiveLiteralScope() (new
// session / rebuild) starts a fresh set.
export function endSensitiveLiteralScope() {
  sensitiveLiteralBudget = SENSITIVE_LITERAL_LIMIT;
}

function sanitizeProbeRecord(record) {
  if (!record || typeof record !== "object") return record;
  return {
    ...record,
    output: redactSensitiveText(String(record.output || "")),
    error: redactSensitiveText(String(record.error || "")),
  };
}

function sanitizeStoredProbeHistory(entries) {
  if (!entries || typeof entries !== "object") return entries;
  const out = {};
  for (const [key, val] of Object.entries(entries)) {
    out[key] = sanitizeProbeRecord(val);
  }
  return out;
}

function isMcpServerDisabled(raw) {
  const obj = raw && typeof raw === "object" ? raw : {};
  const cfg = obj.config && typeof obj.config === "object" ? obj.config : {};
  if (typeof cfg.enabled === "boolean") return !cfg.enabled;
  if (typeof obj.enabled === "boolean") return !obj.enabled;
  if (typeof cfg.disabled === "boolean") return cfg.disabled;
  if (typeof obj.disabled === "boolean") return obj.disabled;
  return false;
}

function mcpServerEnabled(raw) {
  return !isMcpServerDisabled(raw);
}

const CATEGORY_META = Object.freeze({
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

const SOURCE_LABELS = Object.freeze({
  project: "项目配置",
  workspace: "工作区配置",
  global: "全局配置",
  user: "用户配置",
  builtin: "内置",
  plugin: "插件提供",
  local: "本地配置",
});

const TOKEN_TO_EKDP = Object.freeze([
  ["--ekdp-bg", "--color-bg"],
  ["--ekdp-bg-secondary", "--color-bg-secondary"],
  ["--ekdp-surface", "--color-surface"],
  ["--ekdp-surface-elevated", "--color-surface-elevated"],
  ["--ekdp-text", "--color-text"],
  ["--ekdp-text-secondary", "--color-text-secondary"],
  ["--ekdp-text-muted", "--color-text-muted"],
  ["--ekdp-line", "--color-line"],
  ["--ekdp-border", "--color-border"],
  ["--ekdp-hover", "--color-hover"],
  ["--ekdp-active", "--color-active"],
  ["--ekdp-accent", "--color-accent"],
  ["--ekdp-success", "--color-success"],
  ["--ekdp-warning", "--color-warning"],
  ["--ekdp-danger", "--color-danger"],
  ["--ekdp-radius-sm", "--radius-sm"],
  ["--ekdp-radius-md", "--radius-md"],
  ["--ekdp-radius-lg", "--radius-lg"],
  ["--ekdp-font-ui", "--font-ui"],
  ["--ekdp-font-mono", "--font-mono"],
  ["--ekdp-text-xs", "--text-xs"],
  ["--ekdp-text-sm", "--text-sm"],
  ["--ekdp-text-md", "--text-md"],
  ["--ekdp-space-1", "--space-1"],
  ["--ekdp-space-2", "--space-2"],
  ["--ekdp-space-3", "--space-3"],
  ["--ekdp-space-4", "--space-4"],
]);

const ICONS = Object.freeze({
  stethoscope: [
    "M4 4v5a4 4 0 0 0 8 0V4",
    "M4 4h2",
    "M10 4h2",
    "M8 13v2a5 5 0 0 0 10 0v-2",
    "M18 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
  ],
  refresh: [
    "M20 11a8 8 0 0 0-14.5-4.6L4 8",
    "M4 4v4h4",
    "M4 13a8 8 0 0 0 14.5 4.6L20 16",
    "M20 20v-4h-4",
  ],
  copy: [
    "M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1Z",
    "M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1",
  ],
  download: [
    "M12 3v12",
    "m7 10 5 5 5-5",
    "M4 19h16",
  ],
  open: [
    "M14 5h5v5",
    "M10 14 19 5",
    "M19 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5",
  ],
  play: [
    "M6 4l14 8-14 8V4Z",
  ],
  check: [
    "M20 6 9 17l-5-5",
  ],
  alert: [
    "M10.3 3.9 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z",
    "M12 9v4",
    "M12 17h.01",
  ],
  chevronDown: [
    "m6 9 6 6 6-6",
  ],
  chevronRight: [
    "m9 6 6 6-6 6",
  ],
  search: [
    "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z",
    "m21 21-4.3-4.3",
  ],
  server: [
    "M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5Z",
    "M4 15a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-4Z",
    "M8 7h.01",
    "M8 17h.01",
  ],
  wrench: [
    "M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9l-3.8 3.8Z",
  ],
  plugOff: [
    "M12 22v-5",
    "M9 8V2",
    "M15 8V2",
    "M7 8h10v4a5 5 0 0 1-10 0V8Z",
    "M3 3l18 18",
  ],
  layers: [
    "m12 2 9 5-9 5-9-5 9-5Z",
    "m3 12 9 5 9-5",
    "m3 17 9 5 9-5",
  ],
});

const STYLES = `
:root,
:root[data-color-scheme="light"] {
  --ekdp-bg: var(--color-bg, #ffffff);
  --ekdp-bg-secondary: var(--color-bg-secondary, #f5f5f5);
  --ekdp-surface: var(--color-surface, #ffffff);
  --ekdp-surface-elevated: var(--color-surface-elevated, #ffffff);
  --ekdp-text: var(--color-text, rgba(0, 0, 0, 0.9));
  --ekdp-text-secondary: var(--color-text-secondary, #626262);
  --ekdp-text-muted: var(--color-text-muted, #686868);
  --ekdp-line: var(--color-line, rgba(0, 0, 0, 0.12));
  --ekdp-border: var(--color-border, rgba(0, 0, 0, 0.16));
  --ekdp-hover: var(--color-hover, rgba(0, 0, 0, 0.05));
  --ekdp-active: var(--color-active, rgba(0, 0, 0, 0.09));
  --ekdp-accent: var(--color-accent, var(--blue, #1783ff));
  --ekdp-success: var(--color-success, #27865a);
  --ekdp-warning: var(--color-warning, #b4761f);
  --ekdp-danger: var(--color-danger, #c64b52);
  --ekdp-radius-sm: var(--radius-sm, 6px);
  --ekdp-radius-md: var(--radius-md, 8px);
  --ekdp-radius-lg: var(--radius-lg, 10px);
  --ekdp-font-ui: var(--font-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, "PingFang SC", sans-serif);
  --ekdp-font-mono: var(--font-mono, ui-monospace, "SF Mono", Menlo, Consolas, monospace);
  --ekdp-text-xs: var(--text-xs, 11px);
  --ekdp-text-sm: var(--text-sm, 12.5px);
  --ekdp-text-md: var(--text-md, 14px);
}

:root[data-color-scheme="dark"] {
  --ekdp-bg: var(--color-bg, #121212);
  --ekdp-bg-secondary: var(--color-bg-secondary, #1a1a1a);
  --ekdp-surface: var(--color-surface, #1b1b1b);
  --ekdp-surface-elevated: var(--color-surface-elevated, #242424);
  --ekdp-text: var(--color-text, rgba(255, 255, 255, 0.88));
  --ekdp-text-secondary: var(--color-text-secondary, #b4b4b4);
  --ekdp-text-muted: var(--color-text-muted, #8f8f8f);
  --ekdp-line: var(--color-line, rgba(255, 255, 255, 0.12));
  --ekdp-border: var(--color-border, rgba(255, 255, 255, 0.16));
  --ekdp-hover: var(--color-hover, rgba(255, 255, 255, 0.06));
  --ekdp-active: var(--color-active, rgba(255, 255, 255, 0.11));
  --ekdp-accent: var(--color-accent, var(--blue, #1a88ff));
  --ekdp-success: var(--color-success, #67ca8c);
  --ekdp-warning: var(--color-warning, #e3b654);
  --ekdp-danger: var(--color-danger, #ff8a8c);
}

.diag-app {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  background: var(--ekdp-bg);
  color: var(--ekdp-text);
  font-family: var(--ekdp-font-ui);
  font-size: var(--ekdp-text-sm);
  line-height: 1.45;
  overflow: hidden;
  position: relative;
}

.diag-num {
  font-variant-numeric: tabular-nums;
}

.diag-mono {
  font-family: var(--ekdp-font-mono);
}

.diag-header {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px 0;
  background: var(--ekdp-bg);
  border-bottom: 1px solid var(--ekdp-line);
}

.diag-title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.diag-title-group {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.diag-title-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: var(--ekdp-radius-sm);
  background: color-mix(in srgb, var(--ekdp-accent) 13%, transparent);
  color: var(--ekdp-accent);
  flex-shrink: 0;
}

.diag-title {
  margin: 0;
  font-size: var(--ekdp-text-md);
  font-weight: 600;
  color: var(--ekdp-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.diag-actions {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
}

.diag-session-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.diag-select {
  flex: 1 1 auto;
  min-width: 0;
  height: 28px;
  padding: 0 8px;
  border: 1px solid var(--ekdp-border);
  border-radius: var(--ekdp-radius-sm);
  background: var(--ekdp-surface);
  color: var(--ekdp-text);
  font-family: var(--ekdp-font-ui);
  font-size: 12px;
  outline: none;
}

.diag-select:focus-visible,
.diag-input:focus-visible,
.diag-btn:focus-visible,
.diag-tab:focus-visible,
.diag-chip:focus-visible,
.diag-toggle-row:focus-visible,
.diag-link-btn:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--ekdp-accent) 45%, transparent);
}

.diag-cwd-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: var(--ekdp-text-xs);
  color: var(--ekdp-text-muted);
  min-width: 0;
}

.diag-cwd-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--ekdp-font-mono);
}

.diag-tabs {
  display: flex;
  align-items: stretch;
  gap: 2px;
  margin-top: 2px;
}

.diag-tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 10px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--ekdp-text-secondary);
  font-family: var(--ekdp-font-ui);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: color 0.12s ease, border-color 0.12s ease;
}

.diag-tab:hover {
  color: var(--ekdp-text);
}

.diag-tab.is-active {
  color: var(--ekdp-text);
  border-bottom-color: var(--ekdp-accent);
  font-weight: 600;
}

.diag-tab-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 17px;
  padding: 0 5px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  background: var(--ekdp-hover);
  color: var(--ekdp-text-secondary);
}

.diag-tab-count.is-danger {
  background: color-mix(in srgb, var(--ekdp-danger) 16%, transparent);
  color: var(--ekdp-danger);
}

.diag-tab-count.is-success {
  background: color-mix(in srgb, var(--ekdp-success) 16%, transparent);
  color: var(--ekdp-success);
}

.diag-tab-count.is-warning {
  background: color-mix(in srgb, var(--ekdp-warning) 16%, transparent);
  color: var(--ekdp-warning);
}

.diag-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 28px;
  padding: 0 9px;
  border: 1px solid var(--ekdp-border);
  border-radius: var(--ekdp-radius-sm);
  background: var(--ekdp-surface);
  color: var(--ekdp-text);
  font-family: var(--ekdp-font-ui);
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 0.12s ease, border-color 0.12s ease, opacity 0.12s ease;
}

.diag-btn:hover:not(:disabled) {
  background: var(--ekdp-hover);
}

.diag-btn:active:not(:disabled) {
  background: var(--ekdp-active);
}

.diag-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.diag-btn--sm {
  height: 24px;
  padding: 0 8px;
  font-size: 11.5px;
}

.diag-btn--icon {
  width: 28px;
  padding: 0;
}

.diag-btn--primary {
  border-color: transparent;
  background: var(--ekdp-accent);
  color: #ffffff;
}

.diag-btn--primary:hover:not(:disabled) {
  background: color-mix(in srgb, var(--ekdp-accent) 88%, #000000);
}

.diag-btn--ghost {
  border-color: transparent;
  background: transparent;
  color: var(--ekdp-text-secondary);
}

.diag-btn--ghost:hover:not(:disabled) {
  background: var(--ekdp-hover);
  color: var(--ekdp-text);
}

.diag-link-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px;
  border: 0;
  border-radius: var(--ekdp-radius-sm);
  background: transparent;
  color: var(--ekdp-accent);
  font-family: var(--ekdp-font-ui);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
}

.diag-link-btn:hover {
  background: color-mix(in srgb, var(--ekdp-accent) 10%, transparent);
}

.diag-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.diag-summary-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(76px, 1fr));
  gap: 6px;
}

.diag-stat {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  border: 1px solid var(--ekdp-line);
  border-radius: var(--ekdp-radius-md);
  background: var(--ekdp-bg-secondary);
}

.diag-stat-label {
  font-size: var(--ekdp-text-xs);
  color: var(--ekdp-text-muted);
}

.diag-stat-value {
  font-size: 16px;
  font-weight: 600;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
  color: var(--ekdp-text);
}

.diag-stat-value.is-success { color: var(--ekdp-success); }
.diag-stat-value.is-warning { color: var(--ekdp-warning); }
.diag-stat-value.is-danger { color: var(--ekdp-danger); }

.diag-section-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.diag-section-title {
  margin: 0;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ekdp-text);
  display: flex;
  align-items: center;
  gap: 6px;
}

.diag-chips {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.diag-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 8px;
  border: 1px solid var(--ekdp-line);
  border-radius: 999px;
  background: var(--ekdp-surface);
  color: var(--ekdp-text-secondary);
  font-family: var(--ekdp-font-ui);
  font-size: 11.5px;
  cursor: pointer;
  transition: background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}

.diag-chip:hover {
  background: var(--ekdp-hover);
  color: var(--ekdp-text);
}

.diag-chip.is-active {
  border-color: color-mix(in srgb, var(--ekdp-accent) 45%, transparent);
  background: color-mix(in srgb, var(--ekdp-accent) 13%, transparent);
  color: var(--ekdp-accent);
  font-weight: 500;
}

.diag-card-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.diag-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--ekdp-line);
  border-radius: var(--ekdp-radius-md);
  background: var(--ekdp-surface);
}

.diag-card.is-error {
  border-color: color-mix(in srgb, var(--ekdp-danger) 40%, var(--ekdp-line));
}

.diag-card.is-warning {
  border-color: color-mix(in srgb, var(--ekdp-warning) 40%, var(--ekdp-line));
}

.diag-card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.diag-card-title-wrap {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  flex: 1 1 auto;
}

.diag-card-title-line {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  min-width: 0;
}

.diag-server-name {
  font-family: var(--ekdp-font-mono);
  font-size: 13px;
  font-weight: 600;
  color: var(--ekdp-text);
  word-break: break-all;
}

.diag-badge {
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

.diag-badge--neutral {
  background: var(--ekdp-bg-secondary);
  border: 1px solid var(--ekdp-line);
  color: var(--ekdp-text-secondary);
}

.diag-badge--accent {
  background: color-mix(in srgb, var(--ekdp-accent) 14%, transparent);
  color: var(--ekdp-accent);
}

.diag-badge--success {
  background: color-mix(in srgb, var(--ekdp-success) 15%, transparent);
  color: var(--ekdp-success);
}

.diag-badge--warning {
  background: color-mix(in srgb, var(--ekdp-warning) 16%, transparent);
  color: var(--ekdp-warning);
}

.diag-badge--danger {
  background: color-mix(in srgb, var(--ekdp-danger) 15%, transparent);
  color: var(--ekdp-danger);
}

.diag-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: currentColor;
  flex-shrink: 0;
}

.diag-meta-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  font-size: var(--ekdp-text-xs);
  color: var(--ekdp-text-secondary);
  font-variant-numeric: tabular-nums;
}

.diag-endpoint {
  font-family: var(--ekdp-font-mono);
  font-size: 11px;
  color: var(--ekdp-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 100%;
}

.diag-probe-box {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 8px 10px;
  border-radius: var(--ekdp-radius-sm);
  background: var(--ekdp-bg-secondary);
  border: 1px solid var(--ekdp-line);
  font-size: 12px;
}

.diag-probe-box.is-ok {
  border-color: color-mix(in srgb, var(--ekdp-success) 32%, var(--ekdp-line));
}

.diag-probe-box.is-fail {
  border-color: color-mix(in srgb, var(--ekdp-danger) 35%, var(--ekdp-line));
}

.diag-probe-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.diag-code-block {
  margin: 0;
  padding: 7px 9px;
  border-radius: var(--ekdp-radius-sm);
  background: var(--ekdp-bg-secondary);
  border: 1px solid var(--ekdp-line);
  font-family: var(--ekdp-font-mono);
  font-size: 11.5px;
  line-height: 1.45;
  color: var(--ekdp-text);
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 180px;
  overflow-y: auto;
}

.diag-code-block.is-danger {
  border-color: color-mix(in srgb, var(--ekdp-danger) 32%, var(--ekdp-line));
  background: color-mix(in srgb, var(--ekdp-danger) 7%, var(--ekdp-bg-secondary));
}

.diag-advice {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 9px;
  border-radius: var(--ekdp-radius-sm);
  background: color-mix(in srgb, var(--ekdp-accent) 7%, var(--ekdp-bg-secondary));
  border: 1px solid color-mix(in srgb, var(--ekdp-accent) 20%, var(--ekdp-line));
  font-size: 12px;
  color: var(--ekdp-text-secondary);
}

.diag-advice-text {
  min-width: 0;
  flex: 1 1 auto;
}

.diag-advice-label {
  font-weight: 600;
  color: var(--ekdp-text);
  margin-right: 4px;
}

.diag-collapsible {
  border: 1px solid var(--ekdp-line);
  border-radius: var(--ekdp-radius-md);
  background: var(--ekdp-surface);
  overflow: hidden;
}

.diag-toggle-row {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 12px;
  border: 0;
  background: transparent;
  color: var(--ekdp-text);
  font-family: var(--ekdp-font-ui);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  text-align: left;
}

.diag-toggle-row:hover {
  background: var(--ekdp-hover);
}

.diag-collapsible-body {
  padding: 0 12px 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  border-top: 1px solid var(--ekdp-line);
}

.diag-search-wrap {
  position: relative;
  display: flex;
  align-items: center;
  margin-top: 10px;
}

.diag-search-icon {
  position: absolute;
  left: 9px;
  color: var(--ekdp-text-muted);
  pointer-events: none;
  display: inline-flex;
}

.diag-input {
  width: 100%;
  height: 30px;
  padding: 0 10px 0 30px;
  border: 1px solid var(--ekdp-border);
  border-radius: var(--ekdp-radius-sm);
  background: var(--ekdp-bg);
  color: var(--ekdp-text);
  font-family: var(--ekdp-font-ui);
  font-size: 12px;
  outline: none;
}

.diag-input::placeholder {
  color: var(--ekdp-text-muted);
}

.diag-tool-group {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.diag-tool-group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ekdp-text-secondary);
  padding: 2px 0;
}

.diag-tool-list {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--ekdp-line);
  border-radius: var(--ekdp-radius-sm);
  overflow: hidden;
}

.diag-tool-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 7px 10px;
  background: var(--ekdp-bg);
  border-top: 1px solid var(--ekdp-line);
}

.diag-tool-row:first-child {
  border-top: 0;
}

.diag-tool-name-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.diag-tool-name {
  font-family: var(--ekdp-font-mono);
  font-size: 12px;
  font-weight: 500;
  color: var(--ekdp-text);
  word-break: break-all;
}

.diag-tool-desc {
  font-size: 11.5px;
  color: var(--ekdp-text-secondary);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.diag-retry-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  padding: 6px 9px;
  border: 1px dashed var(--ekdp-border);
  border-radius: var(--ekdp-radius-sm);
  background: var(--ekdp-bg-secondary);
  color: var(--ekdp-text);
  font-family: var(--ekdp-font-ui);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}

.diag-retry-toggle:hover {
  background: var(--ekdp-hover);
}

.diag-retry-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-left: 10px;
  border-left: 2px solid var(--ekdp-line);
  margin-left: 4px;
}

.diag-retry-item {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 8px 10px;
  border: 1px solid var(--ekdp-line);
  border-radius: var(--ekdp-radius-sm);
  background: var(--ekdp-bg-secondary);
}

.diag-diff-list {
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-family: var(--ekdp-font-mono);
  font-size: 11px;
}

.diag-diff-line {
  padding: 2px 6px;
  border-radius: 4px;
  word-break: break-word;
}

.diag-diff-line.is-add {
  background: color-mix(in srgb, var(--ekdp-success) 13%, transparent);
  color: var(--ekdp-success);
}

.diag-diff-line.is-del {
  background: color-mix(in srgb, var(--ekdp-danger) 13%, transparent);
  color: var(--ekdp-danger);
}

.diag-diff-line.is-mod {
  background: color-mix(in srgb, var(--ekdp-warning) 14%, transparent);
  color: var(--ekdp-warning);
}

.diag-state-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 8px;
  padding: 26px 16px;
  border: 1px dashed var(--ekdp-line);
  border-radius: var(--ekdp-radius-md);
  background: var(--ekdp-bg-secondary);
}

.diag-state-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 999px;
  background: var(--ekdp-surface);
  border: 1px solid var(--ekdp-line);
  color: var(--ekdp-text-secondary);
}

.diag-state-icon.is-success {
  color: var(--ekdp-success);
  border-color: color-mix(in srgb, var(--ekdp-success) 35%, var(--ekdp-line));
}

.diag-state-icon.is-warning {
  color: var(--ekdp-warning);
  border-color: color-mix(in srgb, var(--ekdp-warning) 35%, var(--ekdp-line));
}

.diag-state-icon.is-danger {
  color: var(--ekdp-danger);
  border-color: color-mix(in srgb, var(--ekdp-danger) 35%, var(--ekdp-line));
}

.diag-state-title {
  margin: 0;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ekdp-text);
}

.diag-state-desc {
  margin: 0;
  font-size: 12px;
  color: var(--ekdp-text-secondary);
  max-width: 360px;
}

.diag-banner {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-radius: var(--ekdp-radius-sm);
  border: 1px solid var(--ekdp-line);
  background: var(--ekdp-bg-secondary);
  font-size: 12px;
}

.diag-banner.is-danger {
  border-color: color-mix(in srgb, var(--ekdp-danger) 40%, var(--ekdp-line));
  background: color-mix(in srgb, var(--ekdp-danger) 9%, var(--ekdp-bg-secondary));
  color: var(--ekdp-danger);
}

.diag-banner.is-warning {
  border-color: color-mix(in srgb, var(--ekdp-warning) 40%, var(--ekdp-line));
  background: color-mix(in srgb, var(--ekdp-warning) 9%, var(--ekdp-bg-secondary));
  color: var(--ekdp-warning);
}

.diag-fallback-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px;
  border: 1px solid var(--ekdp-border);
  border-radius: var(--ekdp-radius-md);
  background: var(--ekdp-bg-secondary);
}

.diag-fallback-textarea {
  width: 100%;
  min-height: 110px;
  padding: 8px;
  border: 1px solid var(--ekdp-border);
  border-radius: var(--ekdp-radius-sm);
  background: var(--ekdp-bg);
  color: var(--ekdp-text);
  font-family: var(--ekdp-font-mono);
  font-size: 11px;
  resize: vertical;
}

.diag-spinner {
  width: 14px;
  height: 14px;
  border-radius: 999px;
  border: 2px solid var(--ekdp-line);
  border-top-color: var(--ekdp-accent);
  animation: diag-spin 0.75s linear infinite;
  flex-shrink: 0;
}

@keyframes diag-spin {
  to { transform: rotate(360deg); }
}

.diag-toast {
  position: absolute;
  left: 12px;
  right: 12px;
  bottom: 12px;
  padding: 8px 12px;
  border-radius: var(--ekdp-radius-md);
  border: 1px solid var(--ekdp-border);
  background: var(--ekdp-surface-elevated);
  color: var(--ekdp-text);
  font-size: 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  z-index: 20;
}

.diag-toast.is-danger {
  border-color: color-mix(in srgb, var(--ekdp-danger) 45%, var(--ekdp-border));
  color: var(--ekdp-danger);
}

.diag-toast.is-success {
  border-color: color-mix(in srgb, var(--ekdp-success) 45%, var(--ekdp-border));
}

@media (prefers-reduced-motion: reduce) {
  .diag-spinner {
    animation: none;
    border-top-color: var(--ekdp-accent);
    border-right-color: var(--ekdp-accent);
  }
  .diag-btn,
  .diag-tab,
  .diag-chip {
    transition: none;
  }
}
`;

function appendNode(parent, child) {
  if (!parent || child === null || child === undefined) return;
  if (typeof parent.append === "function") {
    parent.append(child);
  } else if (typeof parent.appendChild === "function") {
    parent.appendChild(child);
  }
}

function clearNode(node) {
  if (!node) return;
  if (typeof node.replaceChildren === "function") {
    node.replaceChildren();
  }
  node.textContent = "";
}

function el(doc, tag, attrs = null, children = null) {
  const node = doc.createElement(tag);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === "className") {
        node.className = String(value);
      } else if (key === "text") {
        node.textContent = String(value);
      } else if (key === "title") {
        node.title = String(value);
      } else if (key === "disabled") {
        node.disabled = Boolean(value);
      } else if (key === "value") {
        node.value = String(value);
      } else if (key === "type") {
        node.type = String(value);
      } else if (key.startsWith("on") && typeof value === "function") {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else {
        node.setAttribute(key, value === true ? "" : String(value));
      }
    }
  }
  if (children !== null && children !== undefined) {
    const list = Array.isArray(children) ? children : [children];
    for (const child of list) {
      if (child === null || child === undefined || child === false) continue;
      if (typeof child === "string" || typeof child === "number") {
        if (typeof doc.createTextNode === "function") {
          appendNode(node, doc.createTextNode(String(child)));
        } else {
          const span = doc.createElement("span");
          span.textContent = String(child);
          appendNode(node, span);
        }
      } else {
        appendNode(node, child);
      }
    }
  }
  return node;
}

function createIcon(doc, name, size = 14) {
  const ns = "http://www.w3.org/2000/svg";
  const makeSvg = tag => (typeof doc.createElementNS === "function" ? doc.createElementNS(ns, tag) : doc.createElement(tag));
  const svg = makeSvg("svg");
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
    const path = makeSvg("path");
    path.setAttribute("d", d);
    appendNode(svg, path);
  }
  return svg;
}

function stripAnsi(text) {
  return String(text ?? "").replace(/\u001b\[[0-9;]*[A-Za-z]/g, "");
}

function truncate(text, maxLen = 180) {
  const clean = stripAnsi(text).replace(/\s+/g, " ").trim();
  if (!clean) return "";
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

function firstNonEmptyLine(text, maxLen = 180) {
  const raw = stripAnsi(text);
  const lines = raw.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed) {
      return trimmed.length > maxLen ? `${trimmed.slice(0, maxLen - 1)}…` : trimmed;
    }
  }
  return "";
}

function finiteNumber(...candidates) {
  for (const item of candidates) {
    if (typeof item === "number" && Number.isFinite(item)) return item;
    if (typeof item === "string" && item.trim() !== "") {
      const n = Number(item.trim());
      if (Number.isFinite(n)) return n;
    }
  }
  return null;
}

function stringFromField(value) {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value && typeof value === "object") {
    for (const key of ["message", "error", "stderr", "detail", "reason", "output", "text"]) {
      const candidate = value[key];
      if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
      if (candidate && typeof candidate === "object" && typeof candidate.message === "string" && candidate.message.trim()) {
        return candidate.message.trim();
      }
    }
    try {
      const serialized = JSON.stringify(value);
      return serialized === "{}" || serialized === "[]" ? "" : serialized;
    } catch {
      return "";
    }
  }
  return "";
}

function prettyValue(value, maxLen = 4000) {
  if (value === undefined || value === null) return "";
  let text = "";
  if (typeof value === "string") {
    text = stripAnsi(value);
  } else {
    try {
      text = JSON.stringify(value, null, 2);
    } catch {
      text = String(value);
    }
  }
  if (text.length > maxLen) {
    return `${text.slice(0, maxLen)}\n…（已截断，共 ${text.length} 字符）`;
  }
  return text;
}

function parseTimestampMs(value) {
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

function formatClock(ts) {
  const ms = parseTimestampMs(ts);
  if (!ms) return "--";
  const d = new Date(ms);
  const pad = n => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function formatDateTime(ts) {
  const ms = parseTimestampMs(ts);
  if (!ms) return "--";
  const d = new Date(ms);
  const pad = n => String(n).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function formatLatency(ms) {
  const n = finiteNumber(ms);
  if (n === null || n < 0) return "--";
  if (n >= 1000) return `${(n / 1000).toFixed(2)} s`;
  return `${Math.round(n)} ms`;
}

function errorMessage(err) {
  if (!err) return "未知错误";
  if (typeof err === "string") return err.trim() || "未知错误";
  if (typeof err.message === "string" && err.message.trim()) return err.message.trim();
  return String(err);
}

function isCoreDisconnectedError(err) {
  if (!err) return false;
  const code = String(err.code || "").toUpperCase();
  const status = Number(err.status || 0);
  const msg = errorMessage(err).toLowerCase();
  if (status === 502 || status === 503 || status === 504) return true;
  if (code.includes("UNAVAILABLE") || code.includes("OFFLINE") || code.includes("DISCONNECTED")) return true;
  return (
    msg.includes("econnrefused")
    || msg.includes("failed to fetch")
    || msg.includes("networkerror")
    || msg.includes("核心未连接")
    || msg.includes("未连接到")
    || msg.includes("尚未启动")
    || msg.includes("kap") && (msg.includes("未连接") || msg.includes("connect") || msg.includes("refused"))
  );
}

function normalizeStatusToken(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function probeStorageKey(cwd, name) {
  return `${String(cwd || "").trim() || "__global__"}::${String(name || "").trim()}`;
}

function formatSourceLabel(rawSource) {
  const text = String(rawSource || "").trim();
  if (!text) return "未知来源";
  const lower = text.toLowerCase();
  if (SOURCE_LABELS[lower]) return SOURCE_LABELS[lower];
  return text;
}

export function normalizeToolItem(raw, knownServers = []) {
  const obj = raw && typeof raw === "object" ? raw : { name: String(raw || "") };
  const name = String(obj.name || obj.toolName || obj.tool_name || obj.id || "").trim();
  if (!name) return null;

  const description = String(obj.description || obj.summary || obj.title || "").trim();
  const active = obj.active !== false && obj.enabled !== false && obj.disabled !== true;
  const rawSource = String(obj.source || obj.origin || obj.kind || obj.type || "").trim();
  const lowerSource = rawSource.toLowerCase();
  let serverName = String(
    obj.server
    || obj.serverName
    || obj.server_name
    || obj.mcpServer
    || obj.mcp_server
    || "",
  ).trim();

  let sourceKind = "builtin";
  if (serverName) {
    sourceKind = "mcp";
  } else if (lowerSource.startsWith("mcp:")) {
    sourceKind = "mcp";
    serverName = rawSource.slice(4).trim();
  } else if (lowerSource.startsWith("mcp/")) {
    sourceKind = "mcp";
    serverName = rawSource.slice(4).trim();
  } else if (lowerSource.includes("mcp")) {
    sourceKind = "mcp";
  }

  if (!serverName) {
    const doubleUnder = /^mcp__([^_][^]*?)__(.+)$/.exec(name);
    if (doubleUnder) {
      sourceKind = "mcp";
      serverName = doubleUnder[1].trim();
    } else {
      const serverNames = Array.isArray(knownServers)
        ? knownServers
          .map(item => (typeof item === "string" ? item : item?.name))
          .filter(Boolean)
          .sort((a, b) => b.length - a.length)
        : [];
      for (const candidate of serverNames) {
        if (
          name.startsWith(`${candidate}:`)
          || name.startsWith(`${candidate}/`)
          || name.startsWith(`${candidate}.`)
          || name.startsWith(`mcp_${candidate}_`)
          || name.startsWith(`${candidate}__`)
        ) {
          sourceKind = "mcp";
          serverName = candidate;
          break;
        }
      }
      if (!serverName && sourceKind === "mcp") {
        const colonIdx = name.indexOf(":");
        const slashIdx = name.indexOf("/");
        if (colonIdx > 0) serverName = name.slice(0, colonIdx).trim();
        else if (slashIdx > 0) serverName = name.slice(0, slashIdx).trim();
      }
    }
  }

  return {
    name,
    description,
    active,
    sourceKind,
    serverName: sourceKind === "mcp" ? (serverName || "未分组 MCP") : "",
    rawSource: rawSource || (sourceKind === "mcp" ? "mcp" : "builtin"),
  };
}

export function normalizeMcpServer(raw, toolsByServer = new Map()) {
  const obj = raw && typeof raw === "object" ? raw : {};
  const name = String(obj.name || obj.id || obj.serverName || obj.server_name || "").trim();
  if (!name) return null;

  const cfg = obj.config && typeof obj.config === "object" ? obj.config : obj;
  const rawTransport = normalizeStatusToken(
    obj.transport
    || cfg.transport
    || obj.protocol
    || cfg.protocol
    || obj.type
    || cfg.type
    || "",
  );

  let transport = "unknown";
  if (rawTransport === "stdio" || rawTransport === "command" || rawTransport === "process") {
    transport = "stdio";
  } else if (rawTransport === "sse") {
    transport = "sse";
  } else if (rawTransport === "http" || rawTransport === "streamable_http" || rawTransport === "streamable-http" || rawTransport === "https") {
    transport = rawTransport.includes("streamable") ? "streamable-http" : "http";
  } else if (rawTransport) {
    transport = rawTransport;
  } else if (cfg.command || obj.command) {
    transport = "stdio";
  } else if (cfg.url || obj.url || cfg.endpoint || obj.endpoint) {
    const urlText = String(cfg.url || obj.url || cfg.endpoint || obj.endpoint).toLowerCase();
    transport = urlText.includes("/sse") || urlText.endsWith("sse") ? "sse" : "http";
  }

  const rawStatus = normalizeStatusToken(obj.status || obj.state || obj.connectionState || obj.connection_state || "");
  const explicitErr = stringFromField(
    obj.error || obj.lastError || obj.last_error || obj.errorMessage || obj.error_message || "",
  );

  let status = "unknown";
  if (isMcpServerDisabled(obj)) {
    status = "disabled";
  } else if (
    rawStatus === "error"
    || rawStatus === "failed"
    || rawStatus === "unhealthy"
    || rawStatus === "crashed"
    || rawStatus === "timeout"
    || rawStatus === "timed_out"
    || rawStatus === "disconnected"
    || obj.connected === false && explicitErr
  ) {
    status = "error";
  } else if (
    obj.connected === true
    || rawStatus === "connected"
    || rawStatus === "ready"
    || rawStatus === "running"
    || rawStatus === "online"
    || rawStatus === "healthy"
    || rawStatus === "ok"
    || rawStatus === "active"
  ) {
    status = "connected";
  } else if (explicitErr) {
    status = "error";
  }

  let toolCount = finiteNumber(
    obj.toolCount,
    obj.tool_count,
    obj.toolsCount,
    obj.tools_count,
    Array.isArray(obj.tools) ? obj.tools.length : null,
  );
  if (toolCount === null && toolsByServer && typeof toolsByServer.get === "function") {
    const matched = toolsByServer.get(name);
    if (Array.isArray(matched) && matched.length > 0) {
      toolCount = matched.length;
    }
  }

  const source = String(
    obj.source
    || obj.scope
    || obj.origin
    || obj.configSource
    || obj.config_source
    || obj.configPath
    || obj.config_path
    || obj.file
    || "",
  ).trim();

  const command = String(cfg.command || obj.command || "").trim();
  const args = redactArgs(Array.isArray(cfg.args || obj.args) ? (cfg.args || obj.args).map(String) : []);
  const urlStr = redactUrl(String(cfg.url || obj.url || cfg.endpoint || obj.endpoint || "").trim());
  const endpoint = urlStr || (command ? [command, ...args].join(" ").trim() : "");
  const env = redactKeyValues(cfg.env || obj.env) ?? null;
  const headers = redactKeyValues(cfg.headers || obj.headers) ?? null;

  return {
    name,
    transport,
    status,
    rawStatus,
    enabled: !isMcpServerDisabled(obj),
    toolCount,
    source,
    sourceLabel: formatSourceLabel(source),
    lastError: redactSensitiveText(explicitErr),
    endpoint,
    args,
    env,
    headers,
  };
}

export function normalizeProbeResult(name, cwd, rawResult, elapsedMs, err = null) {
  const probedAt = Date.now();
  if (err) {
    return {
      name,
      cwd: String(cwd || ""),
      ok: false,
      latencyMs: Math.max(1, Math.round(elapsedMs || 0)),
      toolCount: null,
      output: "",
      error: redactSensitiveText(errorMessage(err)),
      probedAt,
    };
  }

  const obj = rawResult && typeof rawResult === "object" ? rawResult : { output: rawResult };
  const statusStr = normalizeStatusToken(obj.status || obj.state || "");
  const errStr = stringFromField(obj.error || obj.stderr || obj.errorMessage || obj.error_message || "");
  let ok = true;
  if (
    obj.success === false
    || obj.ok === false
    || obj.connected === false
    || statusStr === "error"
    || statusStr === "failed"
    || statusStr === "timeout"
    || statusStr === "timed_out"
    || (Boolean(errStr) && obj.success !== true && obj.ok !== true)
  ) {
    ok = false;
  }

  const latencyMs = finiteNumber(
    obj.latencyMs,
    obj.latency_ms,
    obj.durationMs,
    obj.duration_ms,
    obj.elapsedMs,
    obj.elapsed_ms,
  ) ?? Math.max(1, Math.round(elapsedMs || 0));

  const toolCount = finiteNumber(
    obj.toolCount,
    obj.tool_count,
    obj.toolsCount,
    obj.tools_count,
    Array.isArray(obj.tools) ? obj.tools.length : null,
  );

  const output = stringFromField(obj.output || obj.message || obj.detail || "");
  const finalError = ok ? "" : redactSensitiveText(errStr || output || "MCP 连通测试返回失败");

  return {
    name,
    cwd: String(cwd || ""),
    ok,
    latencyMs,
    toolCount,
    output: ok ? redactSensitiveText(output) : "",
    error: finalError,
    probedAt,
  };
}

function extractExitCode(tc, msg = null, outputText = "") {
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
  if (direct !== null) {
    if (identifiedSensitiveValues.has(String(direct)) || collectedSensitiveLiterals.has(String(direct))) return null;
    return direct;
  }
  // Extract from redacted output only: the raw body may embed secrets inside
  // the exit-code line (host echoing input back), and regex extraction must
  // never surface digits captured from a line carrying sensitive literals.
  if (outputText) {
    const redacted = redactSensitiveLiteralText(String(outputText));
    const match = /(?:exit\s*(?:status|code)|exited\s+with(?:\s+code)?|退出码)\s*[:=：]?\s*(-?\d+)/i.exec(redacted);
    if (match) {
      const parsed = Number(match[1]);
      if (
        Number.isFinite(parsed)
        && !identifiedSensitiveValues.has(String(parsed))
        && !collectedSensitiveLiterals.has(String(parsed))
      ) {
        return parsed;
      }
    }
  }
  return null;
}

function isToolCallFailure(tc, msg = null) {
  const call = tc && typeof tc === "object" ? tc : {};
  const status = normalizeStatusToken(call.status || call.outcome || call.state);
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

function extractToolErrorDetail(tc, msg = null) {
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

function extractToolName(tc, msg = null) {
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

function detectToolMcpServer(toolName, knownServers = []) {
  const name = String(toolName || "").trim();
  if (!name) return "";
  const doubleUnder = /^mcp__([^_][^]*?)__(.+)$/.exec(name);
  if (doubleUnder) return doubleUnder[1].trim();
  const sorted = [...knownServers].filter(Boolean).sort((a, b) => b.length - a.length);
  for (const srv of sorted) {
    if (
      name.startsWith(`${srv}:`)
      || name.startsWith(`${srv}/`)
      || name.startsWith(`${srv}.`)
      || name.startsWith(`${srv}__`)
      || name.startsWith(`mcp_${srv}_`)
    ) {
      return srv;
    }
  }
  return "";
}

export function classifyFailure(event, knownServers = []) {
  const toolName = String(event?.toolName || "").trim();
  const toolLower = toolName.toLowerCase();
  const code = String(event?.errorCode || "").trim();
  const codeLower = code.toLowerCase();
  const status = normalizeStatusToken(event?.status);
  const fullText = `${code} ${event?.firstLine || ""} ${event?.detail || ""}`.toLowerCase();
  const exitCode = finiteNumber(event?.exitCode);
  const mcpServer = event?.mcpServer || detectToolMcpServer(toolName, knownServers);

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

function parseObjectInput(raw) {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          return parsed;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

function stableShortValue(val, maxLen = 72) {
  if (val === undefined) return "undefined";
  if (val === null) return "null";
  if (typeof val === "string") {
    const compact = val.replace(/\s+/g, " ").trim();
    return compact.length > maxLen ? `"${compact.slice(0, maxLen - 1)}…"` : `"${compact}"`;
  }
  try {
    const json = JSON.stringify(val);
    return json.length > maxLen ? `${json.slice(0, maxLen - 1)}…` : json;
  } catch {
    return String(val);
  }
}

export function diffToolInputs(baseInput, retryInput) {
  const baseEmpty = baseInput === undefined || baseInput === null || baseInput === "";
  const retryEmpty = retryInput === undefined || retryInput === null || retryInput === "";
  if (baseEmpty && retryEmpty) {
    return { identical: true, empty: true, changes: [] };
  }

  const baseObj = parseObjectInput(baseInput);
  const retryObj = parseObjectInput(retryInput);
  if (baseObj && retryObj) {
    const keys = Array.from(new Set([...Object.keys(baseObj), ...Object.keys(retryObj)])).sort();
    const changes = [];
    for (const key of keys) {
      const hasBase = Object.prototype.hasOwnProperty.call(baseObj, key);
      const hasRetry = Object.prototype.hasOwnProperty.call(retryObj, key);
      if (!hasBase && hasRetry) {
        changes.push({ kind: "add", key, text: `+ ${key}: ${stableShortValue(retryObj[key])}` });
      } else if (hasBase && !hasRetry) {
        changes.push({ kind: "del", key, text: `- ${key}: ${stableShortValue(baseObj[key])}` });
      } else {
        const a = JSON.stringify(baseObj[key]);
        const b = JSON.stringify(retryObj[key]);
        if (a !== b) {
          changes.push({
            kind: "mod",
            key,
            text: `~ ${key}: ${stableShortValue(baseObj[key], 44)} → ${stableShortValue(retryObj[key], 44)}`,
          });
        }
      }
    }
    return { identical: changes.length === 0, empty: false, changes };
  }

  const aStr = prettyValue(baseInput, 1000).trim();
  const bStr = prettyValue(retryInput, 1000).trim();
  if (aStr === bStr) {
    return { identical: true, empty: false, changes: [] };
  }
  return {
    identical: false,
    empty: false,
    changes: [
      {
        kind: "mod",
        key: "input",
        text: `~ 参数变更: ${stableShortValue(aStr, 52)} → ${stableShortValue(bStr, 52)}`,
      },
    ],
  };
}

export function extractFailureTimeline(view, historyPages = [], knownServers = []) {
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
      const mid = String(msg.id || "").trim();
      if (mid && seenMessageIds.has(mid)) continue;
      if (mid) seenMessageIds.add(mid);
      allMessages.push(msg);
    }
  }

  const viewMessages = Array.isArray(view?.messages) ? view.messages : [];
  for (const msg of viewMessages) {
    if (!msg || typeof msg !== "object") continue;
    const mid = String(msg.id || "").trim();
    if (mid && seenMessageIds.has(mid)) continue;
    if (mid) seenMessageIds.add(mid);
    allMessages.push(msg);
  }

  const seenEventKeys = new Set();
  const seenTurnErrorIds = new Set();
  let inferredRound = 0;

  // Pre-pass: register sensitive input values from EVERY tool call in the
  // session (including SUCCEEDED tool calls) before formatting any failure
  // detail, exitCode, statusCode, retry badge, or Markdown export.
  function registerToolSensitiveInputs(tc) {
    if (!tc || typeof tc !== "object") return;
    const rawIn = tc.input !== undefined ? tc.input : (tc.arguments !== undefined ? tc.arguments : tc.input_text);
    if (rawIn !== undefined && rawIn !== null) {
      redactPayload(rawIn);
    }
  }
  for (const msg of allMessages) {
    const calls = Array.isArray(msg.toolCalls)
      ? msg.toolCalls
      : (Array.isArray(msg.tool_calls) ? msg.tool_calls : []);
    for (const tc of calls) registerToolSensitiveInputs(tc);
    if (calls.length === 0 && (normalizeStatusToken(msg.role) === "tool" || msg.tool || msg.type === "tool_result")) {
      registerToolSensitiveInputs(msg);
    }
  }
  for (const turn of turns) {
    if (!turn || typeof turn !== "object" || !Array.isArray(turn.items)) continue;
    for (const item of turn.items) {
      if (item && typeof item === "object" && (item.type === "tool_call" || item.type === "tool_result")) {
        registerToolSensitiveInputs(item);
      }
    }
  }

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

  function pushToolRecord(tc, msg, fallbackTurnId, seqIdx) {
    const name = extractToolName(tc, msg);
    if (!name) return;
    const turnId = String(msg?.turnId || msg?.turn_id || fallbackTurnId || "").trim();
    const rawId = String(tc?.id || tc?.call_id || tc?.item_id || msg?.id || "").trim();
    const dedupeKey = rawId ? `tool:${rawId}:${name}` : `tool:${turnId}:${seqIdx}:${name}`;
    if (seenEventKeys.has(dedupeKey)) return;
    seenEventKeys.add(dedupeKey);

    const failed = isToolCallFailure(tc, msg);
    if (!failed) {
      const st = normalizeStatusToken(tc?.status || tc?.outcome || tc?.state);
      if (!CANCELLED_STATUSES.has(st) || st === "aborted") {
        timeline.push({ kind: "success", toolName: name, mcpServer: detectToolMcpServer(name, knownServers), turnId });
      }
      return;
    }

    const rawInput =
      tc?.input !== undefined ? tc.input : (tc?.arguments !== undefined ? tc.arguments : tc?.input_text);
    const input = redactPayload(rawInput);
    const rawDetail = extractToolErrorDetail(tc, msg);
    const detail = redactSensitiveLiteralText(rawDetail);
    const firstLine = firstNonEmptyLine(detail, 180) || "工具调用失败";
    const exitCode = extractExitCode(tc, msg, rawDetail);
    const rawErrorCode = String(
      tc?.errorCode
      || tc?.error_code
      || (tc?.error && typeof tc.error === "object" ? tc.error.code : "")
      || msg?.errorCode
      || "",
    ).trim();
    const errorCode = displayableErrorCode(rawErrorCode);
    const status = normalizeStatusToken(tc?.status || tc?.outcome || tc?.state) || "failed";
    const at = tc?.endedAt || tc?.ended_at || tc?.startedAt || tc?.started_at || msg?.at || msg?.created_at || "";
    const mcpServer = detectToolMcpServer(name, knownServers);

    const event = {
      kind: "tool_error",
      id: rawId || `tool-err-${seqIdx}`,
      turnId,
      roundLabel: resolveRoundLabel(turnId),
      toolName: name,
      mcpServer,
      status,
      errorCode,
      exitCode,
      firstLine,
      detail,
      input,
      cwd: shellCwdFromInput(rawInput),
      at,
      retryOf: String(tc?.retryOf ?? tc?.retry_of ?? "").trim(),
      parentCallId: String(tc?.parentCallId ?? tc?.parent_call_id ?? "").trim(),
      attempt: finiteNumber(tc?.attempt, tc?.attemptNumber, tc?.attempt_number),
    };
    event.classification = classifyFailure(event, knownServers);
    timeline.push(event);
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
      timeline.push({ kind: "boundary", turnId });
      continue;
    }

    if (role === "error" || (msg.errorCode && !msg.tool && (!Array.isArray(msg.toolCalls) || msg.toolCalls.length === 0))) {
      const turnMeta = turnId ? turnMetaById.get(turnId) : null;
      const code = displayableErrorCode(String(msg.errorCode || turnMeta?.error?.code || "").trim());
      const statusCode = safeDisplayableHttpStatus(finiteNumber(turnMeta?.error?.status_code, msg.statusCode));
      const rawDetail = stripAnsi(msg.text || turnMeta?.error?.message || "回合执行失败").trim();
      const redactedDetail = redactSensitiveLiteralText(rawDetail);
      const dedupeId = turnId || String(msg.id || `msg-err-${i}`);
      if (seenTurnErrorIds.has(dedupeId)) continue;
      seenTurnErrorIds.add(dedupeId);

      const event = {
        kind: "turn_error",
        id: String(msg.id || `${dedupeId}-error`),
        turnId,
        roundLabel: resolveRoundLabel(turnId),
        toolName: "回合执行（Turn）",
        mcpServer: "",
        status: "error",
        errorCode: code || (statusCode ? `HTTP ${statusCode}` : ""),
        exitCode: null,
        statusCode,
        firstLine: firstNonEmptyLine(redactedDetail, 180) || "回合返回异常",
        detail: redactedDetail,
        input: null,
        at: msg.at || turnMeta?.endedAt || turnMeta?.startedAt || "",
      };
      event.classification = classifyFailure(event, knownServers);
      timeline.push(event);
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

    if (Array.isArray(turn.items)) {
      for (let j = 0; j < turn.items.length; j += 1) {
        const item = turn.items[j];
        if (!item || typeof item !== "object") continue;
        if (item.type === "tool_call" || item.type === "tool_result") {
          pushToolRecord(item, item, tid, `t${i}-i${j}`);
        }
      }
    }

    if (turn.error && typeof turn.error === "object" && !seenTurnErrorIds.has(tid)) {
      seenTurnErrorIds.add(tid);
      const code = displayableErrorCode(String(turn.error.code || "").trim());
      const statusCode = safeDisplayableHttpStatus(finiteNumber(turn.error.status_code, turn.error.statusCode));
      const detail = stripAnsi(turn.error.message || turn.error.code || "回合执行失败").trim();
      const event = {
        kind: "turn_error",
        id: `${tid}-error`,
        turnId: tid,
        roundLabel: resolveRoundLabel(tid),
        toolName: "回合执行（Turn）",
        mcpServer: "",
        status: "error",
        errorCode: code || (statusCode ? `HTTP ${statusCode}` : ""),
        exitCode: null,
        statusCode,
        firstLine: firstNonEmptyLine(redactSensitiveLiteralText(detail), 180) || "回合返回异常",
        detail: redactSensitiveLiteralText(detail),
        input: null,
        at: turn.ended_at || turn.started_at || "",
      };
      event.classification = classifyFailure(event, knownServers);
      timeline.push(event);
    }
  }

  if (typeof view?.turnsError === "string" && view.turnsError.trim()) {
    const detail = redactSensitiveLiteralText(view.turnsError.trim());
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
    event.classification = classifyFailure(event, knownServers);
    timeline.push(event);
  }

  return timeline;
}

function unwrapInputObject(input) {
  if (input && typeof input === "object" && !Array.isArray(input)) return input;
  if (typeof input === "string") {
    const candidate = looksLikeJsonText(input);
    if (candidate && candidate.startsWith("{")) {
      try {
        const parsed = JSON.parse(candidate);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
      } catch {}
    }
  }
  return null;
}

function shellCwdFromInput(input) {
  const obj = unwrapInputObject(input);
  if (!obj) return "";
  for (const key of ["cwd", "workdir", "workDir", "working_dir", "workingDirectory", "working_directory", "dir"]) {
    const val = obj[key];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return "";
}

// Non-target flags whose separate argument value is operational noise rather
// than a target selector (e.g. timeouts, build flags, output paths, headers).
// Target-defining flags (--directory, --cwd, --prefix, -p/--package, -run, -k…)
// and boolean flags (-v, -race, -x, --verbose…) keep the following token so
// distinct targets are never folded together.
const NON_TARGET_VALUE_FLAG_NAMES = new Set([
  "-o", "--output", "--output-file", "--outfile",
  "-ldflags", "-gcflags", "-asmflags", "-timeout", "--timeout",
  "--test-output", "-e", "--env", "--env-file", "-h", "--header",
]);

function isNonTargetValueFlag(tok) {
  if (!/^(?:-{1,2})[a-zA-Z][\w-]*$/.test(tok)) return false;
  return NON_TARGET_VALUE_FLAG_NAMES.has(tok) || NON_TARGET_VALUE_FLAG_NAMES.has(tok.toLowerCase());
}

function commandTargetSignature(command) {
  const text = String(command ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return "";
  const segments = text.split(/\s*(?:&&|\|\||;)\s*/).filter(Boolean);
  const parts = [];
  let leadCwd = "";
  for (const seg of segments) {
    const cdMatch = /^(?:(?:cd|pushd)\s+)([^\s]+)$/i.exec(seg);
    if (cdMatch) {
      leadCwd = cdMatch[1].replace(/["'`]/g, "");
      continue;
    }
    const stripped = seg.replace(/^(?:(?:cd|pushd)\s+[^\s]+\s*&&\s*)+/i, "");
    const tokens = stripped.split(/\s+/).filter(Boolean);
    const flagLike = /^-{1,2}[a-zA-Z][\w-]*(?:=.*)?$/;
    const flagValueRe = /^[a-z_][\w.:-]*=/i;
    const kept = [];
    for (let i = 0; i < tokens.length && kept.length < 16; i += 1) {
      const tok = tokens[i];
      if (flagLike.test(tok)) {
        const eq = tok.indexOf("=");
        if (eq > 0) {
          const flagName = tok.slice(0, eq);
          const flagVal = tok.slice(eq + 1).replace(/["'`]/g, "");
          if (isNonTargetValueFlag(flagName)) {
            kept.push(flagName.toLowerCase());
          } else {
            kept.push(`${flagName.toLowerCase()}=${flagVal}`);
          }
          continue;
        }
        kept.push(tok);
        const next = tokens[i + 1];
        if (isNonTargetValueFlag(tok)
          && next !== undefined
          && !flagLike.test(next)
          && !flagValueRe.test(next)) {
          i += 1;
        }
        continue;
      }
      if (/^-/i.test(tok)) continue;
      const cleaned = tok.replace(/["'`]/g, "");
      kept.push(i === 0 ? cleaned.toLowerCase() : cleaned);
    }
    if (kept.length > 0) parts.push(kept.join(" "));
  }
  if (leadCwd) parts.unshift(`@cwd:${leadCwd}`);
  return parts.join(" && ");
}

function shellCommandFromInput(input) {
  const obj = unwrapInputObject(input);
  if (obj) {
    for (const key of ["command", "commandLine", "command_line", "cmd", "script", "shell_command"]) {
      if (typeof obj[key] === "string" && obj[key].trim()) return obj[key];
    }
    return "";
  }
  if (typeof input === "string") return input;
  return "";
}

// Target identity for non-shell tools: only the protocol scheme and hostname
// are case-insensitive; file paths and URL path/query parts keep their case so
// /repo/A.txt and /repo/a.txt (and different JSON-string targets) stay apart.
function targetPathSignature(rawTarget) {
  const t = String(rawTarget ?? "").trim();
  if (!t) return "";
  const m = /^([a-z][a-z0-9+.-]*:\/\/)([^/?#\s]*)(.*)$/i.exec(t);
  if (!m) return t;
  return `${m[1].toLowerCase()}${m[2].toLowerCase()}${m[3]}`;
}

export function eventTargetSignature(event) {
  if (!event || typeof event !== "object") return "";
  if (event.kind === "turn_error") return "turn";
  const toolLower = String(event.toolName || "").toLowerCase();
  // Structured extraction accepts object inputs and JSON-string inputs alike;
  // only protocol/host parts of URLs are case-insensitive, file paths and URL
  // paths keep their case so /repo/A.txt and /repo/a.txt never merge.
  const input = unwrapInputObject(event.input) || (event.input && typeof event.input === "object" && !Array.isArray(event.input) ? event.input : null);
  const cwd = String(event.cwd || "").trim();
  if (SHELL_TOOL_NAMES.has(toolLower)) {
    const command = shellCommandFromInput(event.input);
    const sig = command ? commandTargetSignature(command) : "";
    if (!sig) {
      return cwd ? `tool:${toolLower}@cwd:${cwd}` : `tool:${toolLower}`;
    }
    // Failures in different working directories are independent even when the
    // command text is identical (`go test -v ./pkg` from pkgA vs pkgB).
    return cwd ? `shell:${sig}@cwd:${cwd}` : `shell:${sig}`;
  }
  const server = String(event.mcpServer || "").trim().toLowerCase();
  if (input && typeof input === "object" && !Array.isArray(input)) {
    for (const key of ["path", "file_path", "file", "filePath", "url", "target", "notebook_path"]) {
      const val = input[key];
      if (typeof val === "string" && val.trim()) {
        const suffix = cwd ? `@cwd:${cwd}` : "";
        return `${server || toolLower}:${targetPathSignature(val.trim())}${suffix}`;
      }
    }
  }
  return cwd
    ? `${server || toolLower}:${toolLower}@cwd:${cwd}`
    : `${server || toolLower}:${toolLower}`;
}

function normalizeErrorCore(text) {
  return String(text ?? "")
    .replace(/\u001b\[[0-9;]*[A-Za-z]/g, "")
    .replace(/\s+/g, " ")
    .toLowerCase()
    .trim();
}

function errorFingerprint(event) {
  if (!event || typeof event !== "object") return "";
  const bits = [];
  bits.push(event.exitCode !== null && event.exitCode !== undefined ? `exit=${event.exitCode}` : "exit=?");
  bits.push(normalizeStatusToken(event.status) || "status=?");
  if (event.errorCode) bits.push(`code=${normalizeErrorCore(event.errorCode)}`);
  const core = normalizeErrorCore(event.firstLine || "");
  if (core) bits.push(`msg=${core.slice(0, 160)}`);
  return bits.join("|");
}

export function clusterFailures(timeline) {
  const clusters = [];
  let activeChain = null;

  function closeChain() {
    activeChain = null;
  }

  for (const entry of timeline) {
    if (!entry) continue;
    if (entry.kind === "success") {
      // A later success on the same tool/server ends any unbroken retry chain.
      if (!activeChain) continue;
      const root = activeChain.rootCause;
      const sameTool = (root.toolName || "").toLowerCase() === (entry.toolName || "").toLowerCase();
      const sameServer = Boolean(
        root.mcpServer && entry.mcpServer
          ? root.mcpServer === entry.mcpServer
          : sameTool,
      );
      if (sameTool || sameServer) {
        closeChain();
      }
      continue;
    }
    if (entry.kind === "boundary") {
      // A new user turn / task boundary always starts a fresh chain.
      closeChain();
      continue;
    }

    const catId = entry.classification?.id || "params";

    if (activeChain) {
      const root = activeChain.rootCause;
      const rootCat = root.classification?.id || "params";
      const sameCategory = rootCat === catId;

      // 1. Explicit retry linkage wins: retryOf / parentCallId / attempt fields
      //    directly identify the retry relationship.
      const explicitLink =
        (entry.retryOf && (entry.retryOf === root.id || entry.retryOf === root.parentCallId))
        || (root.parentCallId && entry.parentCallId === root.parentCallId)
        || (entry.attempt !== null && entry.attempt > 1 && entry.toolName === root.toolName
          && (!root.attempt || entry.attempt > root.attempt));

      let sameTarget = false;
      let sameFingerprint = false;
      if (!explicitLink) {
        sameTarget = eventTargetSignature(root) === eventTargetSignature(entry)
          && eventTargetSignature(entry) !== "";
        sameFingerprint = errorFingerprint(root) === errorFingerprint(entry);
      }

      // 2. Without explicit linkage, merging requires the same category AND the
      //    same target signature AND the same error fingerprint. Independent
      //    failures (e.g. `go test ./pkg` assertion failure vs `npm test`
      //    missing package.json) never merge; when evidence is inconclusive,
      //    keep separate root causes instead of guessing.
      const canMerge = explicitLink || (sameCategory && sameTarget && sameFingerprint);
      if (canMerge) {
        const sameTool = (root.toolName || "").toLowerCase() === (entry.toolName || "").toLowerCase();
        const diff = diffToolInputs(activeChain.rootCause.input, entry.input);
        if (diff.identical) {
          activeChain.identicalRetryCount += 1;
        }
        activeChain.retries.push({
          event: entry,
          mergeReason: explicitLink ? "显式重试关联" : (sameTool ? "连续重试" : "级联重试"),
          diff,
          attemptNumber: activeChain.retries.length + 2,
        });
        if (entry.at) activeChain.lastAt = entry.at;
        continue;
      }
    }

    const cluster = {
      id: `cluster-${clusters.length + 1}`,
      rootCause: entry,
      classification: entry.classification || CATEGORY_META.params,
      retries: [],
      lastAt: entry.at || "",
      identicalRetryCount: 0,
    };
    clusters.push(cluster);
    activeChain = cluster;
  }

  return clusters;
}

export function buildDiagnosticsMarkdown(snapshot) {
  const lines = [];
  const nowStr = new Date().toLocaleString("zh-CN", { hour12: false });
  const sessionTitle = snapshot.session?.title || "未命名会话";
  const sessionId = snapshot.session?.id || "--";
  const cwd = snapshot.cwd || "（未指定工作目录 / 全局配置）";

  lines.push("# KimiCode+ MCP 诊断与失败归因报告");
  lines.push("");
  lines.push(`- 生成时间：${nowStr}`);
  lines.push(`- 诊断会话：${sessionTitle} (\`${sessionId}\`)`);
  lines.push(`- 工作目录：\`${cwd}\``);
  lines.push("");

  // Section 1: MCP Servers
  lines.push("## 1. MCP 服务状态与连通探测");
  lines.push("");
  if (!snapshot.mcpServers || snapshot.mcpServers.length === 0) {
    lines.push("当前工作目录未发现已配置的 MCP 服务。");
  } else {
    lines.push("| 服务名称 | 传输方式 | 状态 | 工具数 | 配置来源 | 最近探测 | 备注/错误 |");
    lines.push("| --- | --- | --- | ---: | --- | --- | --- |");
    for (const srv of snapshot.mcpServers) {
      const probe = snapshot.probes?.get(probeStorageKey(snapshot.cwd, srv.name)) || null;
      const toolStr = srv.toolCount !== null && srv.toolCount !== undefined
        ? String(srv.toolCount)
        : (probe?.toolCount !== null && probe?.toolCount !== undefined ? String(probe.toolCount) : "--");
      const probeStr = probe
        ? `${probe.ok ? "通过" : "失败"} (${formatLatency(probe.latencyMs)})`
        : "未探测";
      const errText = truncate(redactSensitiveText(probe && !probe.ok ? probe.error : srv.lastError), 90) || "-";
      lines.push(
        `| \`${srv.name}\` | ${srv.transport} | ${srv.status} | ${toolStr} | ${srv.sourceLabel} | ${probeStr} | ${errText.replace(/\|/g, "\\|")} |`,
      );
    }
  }
  lines.push("");

  // Section 2: Tool inventory summary
  const tools = snapshot.tools || [];
  const builtinCount = tools.filter(t => t.sourceKind === "builtin").length;
  const mcpToolCount = tools.length - builtinCount;
  lines.push("## 2. 当前会话工具清单摘要");
  lines.push("");
  lines.push(`- 工具总数：${tools.length}（内置：${builtinCount}，MCP：${mcpToolCount}）`);
  lines.push("");

  // Section 3: Root-Cause Clusters
  lines.push("## 3. 工具失败根因归并");
  lines.push("");
  const clusters = snapshot.clusters || [];
  if (clusters.length === 0) {
    lines.push("当前会话未发现工具失败或回合错误。");
  } else {
    const totalRaw = clusters.reduce((acc, c) => acc + 1 + c.retries.length, 0);
    lines.push(`共提取 ${totalRaw} 次失败记录，自动归并为 ${clusters.length} 个独立根因簇：`);
    lines.push("");
    clusters.forEach((cluster, idx) => {
      const rc = cluster.rootCause;
      const codeBits = [];
      if (rc.errorCode) codeBits.push(`code: ${displayableErrorCode(rc.errorCode) || DEMOTED_ERROR_CODE}`);
      if (rc.exitCode !== null && rc.exitCode !== undefined) codeBits.push(`exit: ${rc.exitCode}`);
      const codeStr = codeBits.length > 0 ? ` (${codeBits.join(", ")})` : "";
      lines.push(`### 根因 #${idx + 1}：[${cluster.classification.label}] ${rc.toolName}${codeStr}`);
      lines.push(`- 发生轮次：${rc.roundLabel}${rc.at ? ` · ${formatDateTime(rc.at)}` : ""}`);
      lines.push(`- 首个报错：\`${redactSensitiveLiteralText(rc.firstLine).replace(/`/g, "'")}\``);
      lines.push(`- 排查建议：${cluster.classification.advice}`);
      if (cluster.retries.length > 0) {
        lines.push(`- 折叠重试：+${cluster.retries.length} 次后续重试（其中原样重试 ${cluster.identicalRetryCount} 次）`);
        cluster.retries.slice(0, 8).forEach(item => {
          const diffSummary = item.diff.empty
            ? "无入参"
            : (item.diff.identical
              ? "参数与首次一致"
              : redactSensitiveLiteralText(item.diff.changes.map(c => c.text).slice(0, 3).join("; ")));
          lines.push(`  - 重试 #${item.attemptNumber}（${item.event.roundLabel} · ${item.mergeReason}）：${diffSummary} — \`${truncate(redactSensitiveLiteralText(item.event.firstLine), 100).replace(/`/g, "'")}\``);
        });
        if (cluster.retries.length > 8) {
          lines.push(`  - …其余 ${cluster.retries.length - 8} 次重试已省略`);
        }
      }
      lines.push("");
    });
  }

  return lines.join("\n");
}

function applySandboxTheme(doc, theme) {
  if (!theme || typeof theme !== "object") return;
  const scheme = theme.scheme === "light" ? "light" : "dark";
  const docEl = doc.documentElement;
  if (docEl) {
    if (docEl.dataset) docEl.dataset.colorScheme = scheme;
    if (docEl.style) {
      docEl.style.colorScheme = scheme;
      const tokens = theme.tokens && typeof theme.tokens === "object" ? theme.tokens : {};
      for (const [key, val] of Object.entries(tokens)) {
        if (key.startsWith("--") && val !== undefined && val !== null) {
          docEl.style.setProperty(key, String(val));
        }
      }
      for (const [ekdpVar, colorVar] of TOKEN_TO_EKDP) {
        if (tokens[ekdpVar]) {
          docEl.style.setProperty(ekdpVar, String(tokens[ekdpVar]));
        } else if (tokens[colorVar]) {
          docEl.style.setProperty(ekdpVar, String(tokens[colorVar]));
        }
      }
    }
  }
}

export function mount(ctx, root) {
  const doc = root?.ownerDocument || document;
  let disposed = false;

  const styleEl = doc.createElement("style");
  styleEl.setAttribute("data-ekdp-diagnostics-style", "1");
  styleEl.textContent = STYLES;
  const styleInHead = Boolean(
    doc.head && (typeof doc.head.append === "function" || typeof doc.head.appendChild === "function"),
  );
  if (styleInHead) {
    appendNode(doc.head, styleEl);
  }

  const initialTheme = ctx?.ui?.theme ? ctx.ui.theme() : { scheme: "dark", tokens: {} };
  applySandboxTheme(doc, initialTheme);

  const state = {
    activeTab: "mcp",
    loading: true,
    refreshing: false,
    coreOffline: false,
    coreError: "",
    sessions: [],
    activeSessionId: "",
    selectedSessionId: "",
    followActiveSession: true,
    sessionView: null,
    historyPages: [],
    historyHasMore: false,
    historyNextBefore: null,
    loadingMoreHistory: false,
    cwd: "",
    mcpServers: [],
    mcpError: "",
    mcpLoadedAt: 0,
    mcpFilter: "all",
    probingServers: new Set(),
    probingAll: false,
    probeAllDone: 0,
    probeAllTotal: 0,
    probeHistory: new Map(),
    expandedProbeOutputs: new Set(),
    tools: [],
    toolsError: "",
    toolsExpanded: false,
    toolSearch: "",
    toolSourceFilter: "all",
    sessionError: "",
    clusters: [],
    failureCategoryFilter: "all",
    failureSearch: "",
    expandedRetries: new Set(),
    expandedRootDetails: new Set(),
    expandedRetryOutputs: new Set(),
    copyFallbackMarkdown: "",
    openingSession: false,
    toast: null,
  };

  let loadSeq = 0;
  let themeSub = null;
  let sessionEventSub = null;
  let subscribedSessionId = "";
  let activePollTimer = null;
  let eventDebounceTimer = null;
  let toastTimer = null;

  const appEl = el(doc, "div", { className: "diag-app" });
  clearNode(root);
  if (!styleInHead) {
    appendNode(root, styleEl);
  }
  appendNode(root, appEl);

  function showToast(message, tone = "info") {
    if (disposed) return;
    state.toast = { message, tone };
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastTimer = null;
      if (disposed) return;
      state.toast = null;
      renderToast();
    }, 3200);
    renderToast();
  }

  function renderToast() {
    const existing = appEl.querySelector(".diag-toast");
    if (existing) existing.remove();
    if (!state.toast) return;
    const toneCls = state.toast.tone === "danger"
      ? " is-danger"
      : (state.toast.tone === "success" ? " is-success" : "");
    const toastNode = el(doc, "div", {
      className: `diag-toast${toneCls}`,
      role: "status",
      "aria-live": "polite",
    }, [
      el(doc, "span", { text: state.toast.message }),
      el(doc, "button", {
        type: "button",
        className: "diag-btn diag-btn--ghost diag-btn--sm",
        text: "关闭",
        onClick: () => {
          state.toast = null;
          renderToast();
        },
      }),
    ]);
    appEl.append(toastNode);
  }

  async function loadProbeHistory() {
    try {
      const raw = await ctx.storage.get(STORAGE_PROBE_KEY);
      const unwrapped = raw && typeof raw === "object" && "found" in raw && "value" in raw
        ? (raw.found ? raw.value : null)
        : raw;
      const entries = unwrapped && typeof unwrapped === "object" && unwrapped.records && typeof unwrapped.records === "object"
        ? unwrapped.records
        : (unwrapped && typeof unwrapped === "object" ? unwrapped : null);
      if (entries) {
        const next = new Map();
        let sanitizedAny = false;
        for (const [key, val] of Object.entries(entries)) {
          if (val && typeof val === "object" && typeof val.name === "string") {
            const clean = sanitizeProbeRecord(val);
            if (clean !== val) sanitizedAny = true;
            next.set(key, clean);
          }
        }
        state.probeHistory = next;
        // Legacy records may still carry plaintext secrets; rewrite them once.
        if (sanitizedAny) {
          void persistProbeHistory(next);
        }
      }
    } catch {
      // Storage unavailability should never block diagnostics.
    }
  }

  async function persistProbeHistory(sourceMap = null) {
    try {
      const sorted = Array.from((sourceMap || state.probeHistory).entries())
        .sort((a, b) => (b[1]?.probedAt || 0) - (a[1]?.probedAt || 0))
        .slice(0, PROBE_HISTORY_LIMIT)
        .map(([k, v]) => [
          k,
          {
            name: String(v.name || ""),
            cwd: String(v.cwd || ""),
            ok: Boolean(v.ok),
            latencyMs: Number(v.latencyMs || 0),
            toolCount: v.toolCount ?? null,
            output: truncate(redactSensitiveText(String(v.output || "")), 480),
            error: truncate(redactSensitiveText(String(v.error || "")), 480),
            probedAt: Number(v.probedAt || 0),
          },
        ]);
      const maxPayloadBytes = 28 * 1024;
      let kept = sorted;
      let payload = null;
      while (kept.length >= 0) {
        const records = {};
        for (const [k, v] of kept) {
          records[k] = v;
        }
        payload = { version: 1, updatedAt: Date.now(), records };
        const serialized = JSON.stringify(payload);
        const byteLen = typeof TextEncoder !== "undefined"
          ? new TextEncoder().encode(serialized).length
          : serialized.length * 2;
        if (byteLen <= maxPayloadBytes || kept.length === 0) {
          break;
        }
        kept = kept.slice(0, Math.max(0, kept.length - 5));
      }
      await ctx.storage.set(STORAGE_PROBE_KEY, payload);
    } catch {
      // Best-effort persistence.
    }
  }

  function updateSessionSubscription(sessionId) {
    const nextId = String(sessionId || "").trim();
    if (nextId === subscribedSessionId) return;
    if (sessionEventSub) {
      try { sessionEventSub.dispose(); } catch {}
      sessionEventSub = null;
    }
    subscribedSessionId = "";
    if (!nextId || disposed || !ctx?.events?.on) return;
    try {
      subscribedSessionId = nextId;
      sessionEventSub = ctx.events.on(`session:${nextId}`, () => {
        if (disposed) return;
        if (eventDebounceTimer) clearTimeout(eventDebounceTimer);
        eventDebounceTimer = setTimeout(() => {
          eventDebounceTimer = null;
          if (!disposed && state.selectedSessionId === nextId) {
            void refreshDiagnostics({ silent: true });
          }
        }, EVENT_DEBOUNCE_MS);
      });
    } catch {
      subscribedSessionId = "";
    }
  }

  function recomputeClusters() {
    const knownServerNames = state.mcpServers.map(s => s.name);
    beginSensitiveLiteralScope();
    try {
      const timeline = extractFailureTimeline(state.sessionView, state.historyPages, knownServerNames);
      state.clusters = clusterFailures(timeline);
    } finally {
      endSensitiveLiteralScope();
    }
  }

  function resolveSelectedSessionMeta() {
    return state.sessions.find(s => s.id === state.selectedSessionId) || state.sessionView?.session || null;
  }

  function extractSessionCwd(sessionObj, viewObj) {
    const candidates = [
      viewObj?.session?.cwd,
      viewObj?.session?.workspace_root,
      sessionObj?.cwd,
      sessionObj?.workspace_root,
      sessionObj?.workspaceRoot,
    ];
    for (const c of candidates) {
      if (typeof c === "string" && c.trim()) return c.trim();
    }
    return "";
  }

  async function refreshDiagnostics(opts = {}) {
    const seq = ++loadSeq;
    const isInitial = !opts.silent && !state.sessionView && state.mcpServers.length === 0 && state.sessions.length === 0;
    if (isInitial) {
      state.loading = true;
    } else if (!opts.silent) {
      state.refreshing = true;
    }
    state.coreOffline = false;
    state.coreError = "";
    render();

    try {
      const [activeRes, sessionsRes] = await Promise.allSettled([
        typeof ctx.getActiveSessionId === "function"
          ? ctx.getActiveSessionId()
          : Promise.resolve(typeof ctx.activeSessionId === "function" ? ctx.activeSessionId() : ""),
        ctx.core.request("sessions.list", {}),
      ]);

      if (disposed || seq !== loadSeq) return;

      const activeId = activeRes.status === "fulfilled" && typeof activeRes.value === "string"
        ? activeRes.value.trim()
        : (typeof ctx.activeSessionId === "function" ? String(ctx.activeSessionId() || "").trim() : "");
      state.activeSessionId = activeId;

      if (sessionsRes.status === "rejected") {
        const err = sessionsRes.reason;
        if (isCoreDisconnectedError(err)) {
          state.coreOffline = true;
          state.coreError = errorMessage(err);
          state.loading = false;
          state.refreshing = false;
          render();
          return;
        }
        state.sessionError = errorMessage(err);
      } else {
        const payload = sessionsRes.value;
        const list = Array.isArray(payload?.items)
          ? payload.items
          : (Array.isArray(payload) ? payload : []);
        state.sessions = list.filter(s => s && typeof s === "object" && s.id);
      }

      if (opts.forceSessionId) {
        state.selectedSessionId = opts.forceSessionId;
      } else if (state.followActiveSession && activeId) {
        state.selectedSessionId = activeId;
      } else if (!state.selectedSessionId) {
        state.selectedSessionId = activeId || (state.sessions[0]?.id || "");
      } else if (
        state.sessions.length > 0
        && !state.sessions.some(s => s.id === state.selectedSessionId)
        && state.selectedSessionId !== activeId
      ) {
        state.selectedSessionId = activeId || state.sessions[0].id;
      }

      const sid = state.selectedSessionId;
      updateSessionSubscription(sid);

      let viewData = null;
      let historyPage = null;
      state.sessionError = "";

      if (sid) {
        const [viewRes, histRes] = await Promise.allSettled([
          ctx.core.request("sessions.view", { id: sid }),
          ctx.core.request("sessions.history", { id: sid, pageSize: HISTORY_PAGE_SIZE, beforeOrdinal: 0, agentId: "main" }),
        ]);

        if (disposed || seq !== loadSeq) return;

        if (viewRes.status === "fulfilled") {
          viewData = viewRes.value;
        } else {
          if (isCoreDisconnectedError(viewRes.reason)) {
            state.coreOffline = true;
            state.coreError = errorMessage(viewRes.reason);
            state.loading = false;
            state.refreshing = false;
            render();
            return;
          }
          state.sessionError = `读取会话视图失败：${errorMessage(viewRes.reason)}`;
        }

        if (histRes.status === "fulfilled" && histRes.value) {
          historyPage = histRes.value;
        }
      }

      state.sessionView = viewData;
      if (historyPage) {
        state.historyPages = [historyPage];
        state.historyHasMore = Boolean(historyPage.hasMore && historyPage.nextBefore);
        state.historyNextBefore = historyPage.nextBefore ?? null;
      } else {
        state.historyPages = [];
        state.historyHasMore = false;
        state.historyNextBefore = null;
      }

      const selectedMeta = resolveSelectedSessionMeta();
      const cwd = extractSessionCwd(selectedMeta, viewData);
      state.cwd = cwd;

      const mcpParams = cwd ? { cwd } : {};
      const toolsParams = sid ? { sessionId: sid } : {};

      const [mcpRes, toolsRes] = await Promise.allSettled([
        ctx.core.request("mcp.servers", mcpParams),
        ctx.core.request("tools.list", toolsParams),
      ]);

      if (disposed || seq !== loadSeq) return;

      if (mcpRes.status === "rejected" && toolsRes.status === "rejected" && isCoreDisconnectedError(mcpRes.reason)) {
        state.coreOffline = true;
        state.coreError = errorMessage(mcpRes.reason);
        state.loading = false;
        state.refreshing = false;
        render();
        return;
      }

      const rawServers = mcpRes.status === "fulfilled"
        ? (Array.isArray(mcpRes.value?.servers)
          ? mcpRes.value.servers
          : (Array.isArray(mcpRes.value?.items)
            ? mcpRes.value.items
            : (Array.isArray(mcpRes.value) ? mcpRes.value : [])))
        : [];
      state.mcpError = mcpRes.status === "rejected" ? errorMessage(mcpRes.reason) : "";

      const rawServerNames = rawServers
        .map(item => (item && typeof item === "object" ? String(item.name || item.id || "").trim() : ""))
        .filter(Boolean);

      const rawTools = toolsRes.status === "fulfilled"
        ? (Array.isArray(toolsRes.value?.tools)
          ? toolsRes.value.tools
          : (Array.isArray(toolsRes.value?.items)
            ? toolsRes.value.items
            : (Array.isArray(toolsRes.value) ? toolsRes.value : [])))
        : [];
      state.toolsError = toolsRes.status === "rejected" ? errorMessage(toolsRes.reason) : "";

      const normalizedTools = rawTools
        .map(item => normalizeToolItem(item, rawServerNames))
        .filter(Boolean);
      state.tools = normalizedTools;

      const toolsByServer = new Map();
      for (const tool of normalizedTools) {
        if (tool.sourceKind === "mcp" && tool.serverName) {
          let arr = toolsByServer.get(tool.serverName);
          if (!arr) {
            arr = [];
            toolsByServer.set(tool.serverName, arr);
          }
          arr.push(tool);
        }
      }

      state.mcpServers = rawServers
        .map(item => normalizeMcpServer(item, toolsByServer))
        .filter(Boolean);
      state.mcpLoadedAt = Date.now();

      recomputeClusters();
    } catch (err) {
      if (disposed || seq !== loadSeq) return;
      if (isCoreDisconnectedError(err)) {
        state.coreOffline = true;
        state.coreError = errorMessage(err);
      } else {
        state.coreError = errorMessage(err);
      }
    } finally {
      if (!disposed && seq === loadSeq) {
        state.loading = false;
        state.refreshing = false;
        render();
      }
    }
  }

  async function loadOlderHistory() {
    if (state.loadingMoreHistory || !state.historyHasMore || !state.historyNextBefore || !state.selectedSessionId) {
      return;
    }
    const targetSid = state.selectedSessionId;
    state.loadingMoreHistory = true;
    render();
    try {
      const page = await ctx.core.request("sessions.history", {
        id: targetSid,
        beforeOrdinal: state.historyNextBefore,
        pageSize: HISTORY_PAGE_SIZE,
        agentId: "main",
      });
      if (disposed || state.selectedSessionId !== targetSid) return;
      if (page && typeof page === "object") {
        state.historyPages.push(page);
        state.historyHasMore = Boolean(page.hasMore && page.nextBefore && page.nextBefore !== state.historyNextBefore);
        state.historyNextBefore = page.nextBefore ?? null;
        recomputeClusters();
      }
    } catch (err) {
      showToast(`加载更早历史失败：${errorMessage(err)}`, "danger");
    } finally {
      if (!disposed) {
        state.loadingMoreHistory = false;
        render();
      }
    }
  }

  function findServerByName(name) {
    const clean = String(name || "").trim();
    return state.mcpServers.find(s => s.name === clean) || null;
  }

  async function probeSingleServer(serverName, opts = {}) {
    const name = String(serverName || "").trim();
    if (!name || state.probingServers.has(name) || disposed) return null;
    const server = findServerByName(name);
    if (server && !server.enabled) {
      if (!opts.quiet) {
        showToast(`${name} 已停用，跳过连通测试`, "info");
        render();
      }
      return null;
    }
    const cwd = state.cwd;
    state.probingServers.add(name);
    if (!opts.quiet) render();

    const t0 = typeof performance !== "undefined" && typeof performance.now === "function"
      ? performance.now()
      : Date.now();
    let record = null;
    try {
      const params = cwd ? { name, cwd } : { name };
      const res = await ctx.core.request("mcp.test", params);
      const elapsed = (typeof performance !== "undefined" && typeof performance.now === "function"
        ? performance.now()
        : Date.now()) - t0;
      record = normalizeProbeResult(name, cwd, res, elapsed, null);
    } catch (err) {
      const elapsed = (typeof performance !== "undefined" && typeof performance.now === "function"
        ? performance.now()
        : Date.now()) - t0;
      record = normalizeProbeResult(name, cwd, null, elapsed, err);
    }

    if (disposed) return record;
    state.probingServers.delete(name);
    state.probeHistory.set(probeStorageKey(cwd, name), record);
    await persistProbeHistory();

    if (!opts.quiet) {
      showToast(
        record.ok
          ? `${name} 连通测试通过（${formatLatency(record.latencyMs)}）`
          : `${name} 连通测试失败：${truncate(record.error, 80)}`,
        record.ok ? "success" : "danger",
      );
    }
    render();
    return record;
  }

  async function probeAllServers() {
    if (state.probingAll || state.mcpServers.length === 0 || disposed) return;
    const targets = state.mcpServers
      .filter(s => s.enabled !== false && s.status !== "disabled")
      .map(s => s.name);
    if (targets.length === 0) {
      showToast("所有 MCP 服务均处于已停用状态", "info");
      return;
    }

    state.probingAll = true;
    state.probeAllDone = 0;
    state.probeAllTotal = targets.length;
    render();

    let okCount = 0;
    let failCount = 0;
    let cursor = 0;

    async function worker() {
      while (!disposed && cursor < targets.length) {
        const idx = cursor++;
        const name = targets[idx];
        const rec = await probeSingleServer(name, { quiet: true });
        if (disposed) return;
        if (rec?.ok) okCount += 1;
        else failCount += 1;
        state.probeAllDone += 1;
        render();
      }
    }

    const workers = [];
    const count = Math.min(PROBE_ALL_CONCURRENCY, targets.length);
    for (let i = 0; i < count; i += 1) {
      workers.push(worker());
    }
    await Promise.all(workers);

    if (disposed) return;
    state.probingAll = false;
    render();
    showToast(
      failCount === 0
        ? `全部探测完成：${okCount} 个 MCP 服务均连通`
        : `探测完成：${okCount} 个通过，${failCount} 个异常`,
      failCount === 0 ? "success" : "danger",
    );
  }

  function buildCurrentMarkdown() {
    return buildDiagnosticsMarkdown({
      session: resolveSelectedSessionMeta(),
      cwd: state.cwd,
      mcpServers: state.mcpServers,
      probes: state.probeHistory,
      tools: state.tools,
      clusters: state.clusters,
    });
  }

  async function copyDiagnosticsReport() {
    const md = buildCurrentMarkdown();
    let copied = false;

    if (ctx?.ui && typeof ctx.ui.copyText === "function") {
      try {
        await ctx.ui.copyText(md);
        copied = true;
      } catch {
        copied = false;
      }
    }

    if (!copied) {
      try {
        if (navigator?.clipboard && typeof navigator.clipboard.writeText === "function") {
          await navigator.clipboard.writeText(md);
          copied = true;
        }
      } catch {
        copied = false;
      }
    }

    if (!copied) {
      try {
        const ta = doc.createElement("textarea");
        ta.value = md;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        ta.style.left = "-9999px";
        doc.body.append(ta);
        ta.focus();
        ta.select();
        copied = typeof doc.execCommand === "function" && doc.execCommand("copy");
        ta.remove();
      } catch {
        copied = false;
      }
    }

    if (copied) {
      state.copyFallbackMarkdown = "";
      showToast("已复制诊断报告 Markdown 到剪贴板", "success");
    } else {
      state.copyFallbackMarkdown = md;
      showToast("沙箱剪贴板受限，已在上方展示可复制报告，或点击「导出 .md」", "info");
    }
    render();
  }

  async function downloadDiagnosticsReport() {
    const md = buildCurrentMarkdown();
    const safeSession = String(state.selectedSessionId || "session").replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 24);
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const filename = `mcp-diagnostics-${safeSession}-${stamp}.md`;

    if (ctx?.ui && typeof ctx.ui.exportTextFile === "function") {
      let result = null;
      try {
        result = await ctx.ui.exportTextFile({ filename, content: md, mimeType: "text/markdown" });
      } catch (err) {
        state.copyFallbackMarkdown = md;
        showToast(`导出失败，已展开报告文本框供手动复制：${errorMessage(err)}`, "danger");
        render();
        return;
      }
      const confirmedPath = typeof result?.confirmedPath === "string" && result.confirmedPath.trim()
        ? result.confirmedPath.trim()
        : (typeof result?.savedPath === "string" && result.savedPath.trim()
          ? result.savedPath.trim()
          : (typeof result?.path === "string" && result.path.trim() ? result.path.trim() : ""));
      if (confirmedPath) {
        showToast(`已保存到：${confirmedPath}`, "success");
        return;
      }
      // The sandbox channel only initiates a browser download; without a
      // confirmed saved path the host cannot report whether the file actually
      // landed on disk.
      showToast(`已请求下载「${filename}」，是否保存成功取决于浏览器下载设置`, "success");
      return;
    }

    state.copyFallbackMarkdown = md;
    showToast("当前环境不支持文件导出，已展开报告文本框供手动复制", "info");
    render();
  }

  async function jumpToSelectedSession() {
    const sid = state.selectedSessionId;
    if (!sid || state.openingSession) return;
    state.openingSession = true;
    render();
    try {
      await ctx.sessions.open(sid);
      showToast("已切换到目标会话", "success");
    } catch (err) {
      showToast(`跳转会话失败：${errorMessage(err)}`, "danger");
    } finally {
      if (!disposed) {
        state.openingSession = false;
        render();
      }
    }
  }

  function isFreshProbe(probe) {
    return Boolean(probe && state.mcpLoadedAt > 0 && probe.probedAt >= state.mcpLoadedAt);
  }

  function effectiveServerStatus(srv) {
    const probe = state.probeHistory.get(probeStorageKey(state.cwd, srv.name));
    if (srv.status === "disabled") return "disabled";
    if (isFreshProbe(probe)) {
      return probe.ok ? "connected" : "error";
    }
    return srv.status;
  }

  function statusPresentation(status, isFresh = false) {
    switch (status) {
      case "connected":
        return { label: isFresh ? "已连接（实测）" : "已连接", badgeClass: "diag-badge--success", cardClass: "" };
      case "error":
        return { label: isFresh ? "异常（实测）" : "异常", badgeClass: "diag-badge--danger", cardClass: " is-error" };
      case "disabled":
        return { label: "已停用", badgeClass: "diag-badge--neutral", cardClass: "" };
      default:
        return { label: "未知（UNKNOWN）", badgeClass: "diag-badge--warning", cardClass: " is-warning" };
    }
  }

  function renderHeader() {
    const mcpErrorCount = state.mcpServers.filter(s => effectiveServerStatus(s) === "error").length;
    const clusterCount = state.clusters.length;

    const selectEl = el(doc, "select", {
      className: "diag-select",
      "aria-label": "选择诊断会话",
      onChange: evt => {
        const nextId = evt.target.value;
        state.followActiveSession = nextId === state.activeSessionId;
        state.selectedSessionId = nextId;
        state.expandedRetries.clear();
        state.expandedRootDetails.clear();
        state.expandedRetryOutputs.clear();
        state.failureCategoryFilter = "all";
        void refreshDiagnostics({ forceSessionId: nextId });
      },
    });

    if (state.sessions.length === 0) {
      const opt = el(doc, "option", {
        value: state.selectedSessionId || "",
        text: state.selectedSessionId ? `会话 ${state.selectedSessionId.slice(0, 12)}` : "暂无可选会话（使用全局配置）",
      });
      selectEl.append(opt);
    } else {
      const hasSelectedInList = state.sessions.some(s => s.id === state.selectedSessionId);
      if (state.selectedSessionId && !hasSelectedInList) {
        selectEl.append(el(doc, "option", {
          value: state.selectedSessionId,
          text: `[当前] 会话 ${state.selectedSessionId.slice(0, 12)}`,
        }));
      }
      for (const sess of state.sessions) {
        const isCurrent = sess.id === state.activeSessionId;
        const title = truncate(sess.title || sess.id, 38);
        const label = isCurrent ? `[当前] ${title}` : title;
        const opt = el(doc, "option", { value: sess.id, text: label });
        if (sess.id === state.selectedSessionId) opt.selected = true;
        selectEl.append(opt);
      }
    }

    const header = el(doc, "header", { className: "diag-header" }, [
      el(doc, "div", { className: "diag-title-row" }, [
        el(doc, "div", { className: "diag-title-group" }, [
          el(doc, "span", { className: "diag-title-icon" }, [createIcon(doc, "stethoscope", 14)]),
          el(doc, "h1", { className: "diag-title", text: "MCP 诊断与失败归因" }),
        ]),
        el(doc, "div", { className: "diag-actions" }, [
          el(doc, "button", {
            type: "button",
            className: "diag-btn diag-btn--sm",
            title: "复制诊断报告 Markdown",
            disabled: state.loading || state.coreOffline,
            onClick: () => { void copyDiagnosticsReport(); },
          }, [createIcon(doc, "copy", 12), el(doc, "span", { text: "复制报告" })]),
          el(doc, "button", {
            type: "button",
            className: "diag-btn diag-btn--sm diag-btn--icon",
            title: "导出诊断报告 (.md)",
            "aria-label": "导出诊断报告",
            disabled: state.loading || state.coreOffline,
            onClick: () => { void downloadDiagnosticsReport(); },
          }, [createIcon(doc, "download", 13)]),
          el(doc, "button", {
            type: "button",
            className: "diag-btn diag-btn--sm diag-btn--icon",
            title: "刷新诊断数据",
            "aria-label": "刷新诊断数据",
            disabled: state.refreshing,
            onClick: () => { void refreshDiagnostics(); },
          }, [
            state.refreshing
              ? el(doc, "span", { className: "diag-spinner", "aria-hidden": "true" })
              : createIcon(doc, "refresh", 13),
          ]),
        ]),
      ]),
      el(doc, "div", { className: "diag-session-bar" }, [
        selectEl,
        el(doc, "button", {
          type: "button",
          className: "diag-btn diag-btn--sm",
          title: "跳转到该会话",
          disabled: !state.selectedSessionId || state.openingSession || state.coreOffline,
          onClick: () => { void jumpToSelectedSession(); },
        }, [createIcon(doc, "open", 12), el(doc, "span", { text: "跳转" })]),
      ]),
      el(doc, "div", { className: "diag-cwd-row" }, [
        el(doc, "span", {
          className: "diag-cwd-text",
          title: state.cwd || "未指定工作目录，使用全局 MCP 配置",
          text: state.cwd ? `cwd: ${state.cwd}` : "cwd: 全局配置（当前会话无目录）",
        }),
      ]),
      el(doc, "nav", { className: "diag-tabs", role: "tablist", "aria-label": "诊断视图切换" }, [
        el(doc, "button", {
          type: "button",
          role: "tab",
          "aria-selected": String(state.activeTab === "mcp"),
          className: `diag-tab${state.activeTab === "mcp" ? " is-active" : ""}`,
          onClick: () => {
            state.activeTab = "mcp";
            render();
          },
        }, [
          createIcon(doc, "server", 13),
          el(doc, "span", { text: "MCP 与工具" }),
          el(doc, "span", {
            className: `diag-tab-count${mcpErrorCount > 0 ? " is-danger" : (state.mcpServers.length > 0 ? " is-success" : "")}`,
            text: String(state.mcpServers.length),
          }),
        ]),
        el(doc, "button", {
          type: "button",
          role: "tab",
          "aria-selected": String(state.activeTab === "failures"),
          className: `diag-tab${state.activeTab === "failures" ? " is-active" : ""}`,
          onClick: () => {
            state.activeTab = "failures";
            render();
          },
        }, [
          createIcon(doc, "layers", 13),
          el(doc, "span", { text: "失败根因归并" }),
          el(doc, "span", {
            className: `diag-tab-count${clusterCount > 0 ? " is-danger" : " is-success"}`,
            text: String(clusterCount),
          }),
        ]),
      ]),
    ]);

    return header;
  }

  function renderCopyFallbackBox() {
    if (!state.copyFallbackMarkdown) return null;
    const ta = el(doc, "textarea", {
      className: "diag-fallback-textarea",
      readonly: true,
      "aria-label": "诊断报告 Markdown 内容",
    });
    ta.value = state.copyFallbackMarkdown;
    return el(doc, "div", { className: "diag-fallback-box" }, [
      el(doc, "div", { className: "diag-section-bar" }, [
        el(doc, "span", { className: "diag-section-title", text: "手动复制诊断报告（Markdown）" }),
        el(doc, "div", { className: "diag-actions" }, [
          el(doc, "button", {
            type: "button",
            className: "diag-btn diag-btn--sm",
            text: "全选",
            onClick: () => {
              ta.focus();
              ta.select();
            },
          }),
          el(doc, "button", {
            type: "button",
            className: "diag-btn diag-btn--sm diag-btn--primary",
            text: "下载 .md",
            onClick: () => { downloadDiagnosticsReport(); },
          }),
          el(doc, "button", {
            type: "button",
            className: "diag-btn diag-btn--sm diag-btn--ghost",
            text: "收起",
            onClick: () => {
              state.copyFallbackMarkdown = "";
              render();
            },
          }),
        ]),
      ]),
      ta,
    ]);
  }

  function renderMcpView(container) {
    if (state.mcpError) {
      container.append(el(doc, "div", { className: "diag-banner is-danger" }, [
        el(doc, "span", { text: `读取 MCP 服务列表失败：${state.mcpError}` }),
        el(doc, "button", {
          type: "button",
          className: "diag-btn diag-btn--sm",
          text: "重试",
          onClick: () => { void refreshDiagnostics(); },
        }),
      ]));
    }

    const counts = { total: state.mcpServers.length, connected: 0, error: 0, disabled: 0, unknown: 0 };
    for (const srv of state.mcpServers) {
      const st = effectiveServerStatus(srv);
      if (st === "connected") counts.connected += 1;
      else if (st === "error") counts.error += 1;
      else if (st === "disabled") counts.disabled += 1;
      else counts.unknown += 1;
    }

    container.append(el(doc, "div", { className: "diag-summary-grid" }, [
      el(doc, "div", { className: "diag-stat" }, [
        el(doc, "span", { className: "diag-stat-label", text: "MCP 服务" }),
        el(doc, "span", { className: "diag-stat-value", text: String(counts.total) }),
      ]),
      el(doc, "div", { className: "diag-stat" }, [
        el(doc, "span", { className: "diag-stat-label", text: "已连接" }),
        el(doc, "span", { className: `diag-stat-value${counts.connected > 0 ? " is-success" : ""}`, text: String(counts.connected) }),
      ]),
      el(doc, "div", { className: "diag-stat" }, [
        el(doc, "span", { className: "diag-stat-label", text: "异常" }),
        el(doc, "span", { className: `diag-stat-value${counts.error > 0 ? " is-danger" : ""}`, text: String(counts.error) }),
      ]),
      el(doc, "div", { className: "diag-stat" }, [
        el(doc, "span", { className: "diag-stat-label", text: "未知/停用" }),
        el(doc, "span", {
          className: `diag-stat-value${counts.unknown > 0 ? " is-warning" : ""}`,
          text: `${counts.unknown}/${counts.disabled}`,
        }),
      ]),
    ]));

    const probeAllLabel = state.probingAll
      ? `探测中 ${state.probeAllDone}/${state.probeAllTotal}…`
      : "全部探测";

    container.append(el(doc, "div", { className: "diag-section-bar" }, [
      el(doc, "h2", { className: "diag-section-title" }, [
        createIcon(doc, "server", 13),
        el(doc, "span", { text: "MCP 服务状态" }),
      ]),
      el(doc, "button", {
        type: "button",
        className: "diag-btn diag-btn--sm diag-btn--primary",
        disabled: state.probingAll || state.mcpServers.length === 0,
        onClick: () => { void probeAllServers(); },
      }, [
        state.probingAll
          ? el(doc, "span", { className: "diag-spinner", "aria-hidden": "true" })
          : createIcon(doc, "play", 11),
        el(doc, "span", { className: "diag-num", text: probeAllLabel }),
      ]),
    ]));

    if (state.mcpServers.length > 1 || state.mcpFilter !== "all") {
      const filters = [
        { id: "all", label: `全部 (${counts.total})` },
        { id: "error", label: `异常 (${counts.error})` },
        { id: "connected", label: `已连接 (${counts.connected})` },
        { id: "unknown", label: `未知 (${counts.unknown})` },
      ];
      if (counts.disabled > 0 || state.mcpFilter === "disabled") {
        filters.push({ id: "disabled", label: `已停用 (${counts.disabled})` });
      }
      container.append(el(doc, "div", { className: "diag-chips" }, filters.map(f => el(doc, "button", {
        type: "button",
        className: `diag-chip diag-num${state.mcpFilter === f.id ? " is-active" : ""}`,
        text: f.label,
        onClick: () => {
          state.mcpFilter = f.id;
          render();
        },
      }))));
    }

    const visibleServers = state.mcpServers.filter(srv => {
      if (state.mcpFilter === "all") return true;
      return effectiveServerStatus(srv) === state.mcpFilter;
    });

    if (state.mcpServers.length === 0 && !state.mcpError) {
      const healthyDesc = state.clusters.length === 0
        ? "当前会话未发现工具失败或异常 MCP 服务；此工作目录下暂未配置 MCP 服务。"
        : "此工作目录下暂未配置 MCP 服务，可切换至「失败根因归并」排查会话工具失败。";
      container.append(el(doc, "div", { className: "diag-state-box" }, [
        el(doc, "span", { className: `diag-state-icon${state.clusters.length === 0 ? " is-success" : ""}` }, [
          createIcon(doc, state.clusters.length === 0 ? "check" : "server", 18),
        ]),
        el(doc, "p", { className: "diag-state-title", text: "未检测到已配置的 MCP 服务" }),
        el(doc, "p", { className: "diag-state-desc", text: healthyDesc }),
      ]));
    } else if (visibleServers.length === 0) {
      container.append(el(doc, "div", { className: "diag-state-box" }, [
        el(doc, "p", { className: "diag-state-title", text: "当前筛选条件下无匹配 MCP 服务" }),
        el(doc, "button", {
          type: "button",
          className: "diag-btn diag-btn--sm",
          text: "显示全部服务",
          onClick: () => {
            state.mcpFilter = "all";
            render();
          },
        }),
      ]));
    } else {
      const cardList = el(doc, "div", { className: "diag-card-list" });
      for (const srv of visibleServers) {
        const probe = state.probeHistory.get(probeStorageKey(state.cwd, srv.name)) || null;
        const freshProbe = isFreshProbe(probe);
        const effStatus = effectiveServerStatus(srv);
        const pres = statusPresentation(effStatus, freshProbe);
        const isProbing = state.probingServers.has(srv.name);
        const displayToolCount = srv.toolCount !== null && srv.toolCount !== undefined
          ? String(srv.toolCount)
          : (probe?.toolCount !== null && probe?.toolCount !== undefined ? String(probe.toolCount) : "--");

        const cardChildren = [
          el(doc, "div", { className: "diag-card-head" }, [
            el(doc, "div", { className: "diag-card-title-wrap" }, [
              el(doc, "div", { className: "diag-card-title-line" }, [
                el(doc, "span", { className: "diag-server-name", text: srv.name }),
                el(doc, "span", { className: `diag-badge ${pres.badgeClass}` }, [
                  el(doc, "span", { className: "diag-dot" }),
                  el(doc, "span", { text: pres.label }),
                ]),
                el(doc, "span", { className: "diag-badge diag-badge--neutral diag-mono", text: srv.transport }),
              ]),
              el(doc, "div", { className: "diag-meta-row" }, [
                el(doc, "span", { text: `挂载工具：${displayToolCount}` }),
                el(doc, "span", { text: `来源：${srv.sourceLabel}` }),
              ]),
              srv.endpoint
                ? el(doc, "div", { className: "diag-endpoint", title: srv.endpoint, text: srv.endpoint })
                : null,
              srv.env && Object.keys(srv.env).length > 0
                ? el(doc, "div", { className: "diag-endpoint", text: `env: ${Object.keys(srv.env).join(", ")} → [REDACTED]` })
                : null,
              srv.headers && Object.keys(srv.headers).length > 0
                ? el(doc, "div", { className: "diag-endpoint", text: `headers: ${Object.keys(srv.headers).join(", ")} → [REDACTED]` })
                : null,
            ]),
            el(doc, "button", {
              type: "button",
              className: "diag-btn diag-btn--sm",
              disabled: isProbing || srv.status === "disabled",
              title: srv.status === "disabled" ? "该服务已停用" : `探测 ${srv.name} 连通性`,
              onClick: () => { void probeSingleServer(srv.name); },
            }, [
              isProbing
                ? el(doc, "span", { className: "diag-spinner", "aria-hidden": "true" })
                : createIcon(doc, "play", 11),
              el(doc, "span", { text: isProbing ? "探测中…" : "连通测试" }),
            ]),
          ]),
        ];

        if (srv.lastError && !(freshProbe && probe.ok)) {
          cardChildren.push(el(doc, "pre", {
            className: "diag-code-block is-danger",
            text: `最近错误：${redactDisplayText(srv.lastError, 260)}`,
          }));
        }

        if (probe) {
          const probeKey = probeStorageKey(state.cwd, srv.name);
          const detailText = probe.ok ? probe.output : probe.error;
          const isLong = detailText && detailText.length > 140;
          const isExpanded = state.expandedProbeOutputs.has(probeKey);

          const probeNodes = [
            el(doc, "div", { className: "diag-probe-head" }, [
              el(doc, "div", { className: "diag-card-title-line" }, [
                el(doc, "span", {
                  className: `diag-badge ${probe.ok ? "diag-badge--success" : "diag-badge--danger"}`,
                  text: probe.ok ? (freshProbe ? "探测通过" : "上次探测通过") : (freshProbe ? "探测失败" : "上次探测失败"),
                }),
                el(doc, "span", {
                  className: "diag-badge diag-badge--neutral diag-num",
                  text: `耗时 ${formatLatency(probe.latencyMs)}`,
                }),
                probe.toolCount !== null && probe.toolCount !== undefined
                  ? el(doc, "span", {
                    className: "diag-badge diag-badge--accent diag-num",
                    text: `返回 ${probe.toolCount} 工具`,
                  })
                  : null,
              ]),
              el(doc, "span", {
                className: "diag-num",
                style: "font-size:11px;color:var(--ekdp-text-muted);",
                text: formatDateTime(probe.probedAt),
              }),
            ]),
          ];

          if (detailText) {
            probeNodes.push(el(doc, "pre", {
              className: `diag-code-block${probe.ok ? "" : " is-danger"}`,
              text: isExpanded ? prettyValue(detailText, 3000) : truncate(detailText, 160),
            }));
            if (isLong) {
              probeNodes.push(el(doc, "div", null, [
                el(doc, "button", {
                  type: "button",
                  className: "diag-link-btn",
                  text: isExpanded ? "收起探测详情" : "展开完整探测输出",
                  onClick: () => {
                    if (isExpanded) state.expandedProbeOutputs.delete(probeKey);
                    else state.expandedProbeOutputs.add(probeKey);
                    render();
                  },
                }),
              ]));
            }
          }

          cardChildren.push(el(doc, "div", {
            className: `diag-probe-box${probe.ok ? " is-ok" : " is-fail"}`,
          }, probeNodes));
        }

        cardList.append(el(doc, "article", { className: `diag-card${pres.cardClass}` }, cardChildren));
      }
      container.append(cardList);
    }

    container.append(renderToolCatalogSection());
  }

  function renderToolCatalogSection() {
    const builtinTools = state.tools.filter(t => t.sourceKind === "builtin");
    const mcpTools = state.tools.filter(t => t.sourceKind === "mcp");

    const toggleBtn = el(doc, "button", {
      type: "button",
      className: "diag-toggle-row",
      "aria-expanded": String(state.toolsExpanded),
      onClick: () => {
        state.toolsExpanded = !state.toolsExpanded;
        render();
      },
    }, [
      el(doc, "span", { className: "diag-section-title" }, [
        createIcon(doc, "wrench", 13),
        el(doc, "span", { text: "当前会话工具清单" }),
        el(doc, "span", {
          className: "diag-badge diag-badge--neutral diag-num",
          text: `${state.tools.length}（内置 ${builtinTools.length} · MCP ${mcpTools.length}）`,
        }),
      ]),
      createIcon(doc, state.toolsExpanded ? "chevronDown" : "chevronRight", 14),
    ]);

    const sectionChildren = [toggleBtn];

    if (state.toolsExpanded) {
      const bodyChildren = [];
      if (state.toolsError) {
        bodyChildren.push(el(doc, "div", { className: "diag-banner is-warning", style: "margin-top:10px;" }, [
          el(doc, "span", { text: `读取工具清单失败：${state.toolsError}` }),
          el(doc, "button", {
            type: "button",
            className: "diag-btn diag-btn--sm",
            text: "重试",
            onClick: () => { void refreshDiagnostics(); },
          }),
        ]));
      }

      const searchInput = el(doc, "input", {
        type: "search",
        className: "diag-input",
        placeholder: "搜索工具名称、MCP 来源或简介…",
        "aria-label": "搜索当前会话工具",
        value: state.toolSearch,
        onInput: evt => {
          state.toolSearch = evt.target.value;
          renderToolCatalogBodyOnly();
        },
      });

      bodyChildren.push(el(doc, "div", { className: "diag-search-wrap" }, [
        el(doc, "span", { className: "diag-search-icon" }, [createIcon(doc, "search", 13)]),
        searchInput,
      ]));

      bodyChildren.push(el(doc, "div", { className: "diag-chips" }, [
        { id: "all", label: `全部 (${state.tools.length})` },
        { id: "builtin", label: `内置工具 (${builtinTools.length})` },
        { id: "mcp", label: `MCP 工具 (${mcpTools.length})` },
      ].map(item => el(doc, "button", {
        type: "button",
        className: `diag-chip diag-num${state.toolSourceFilter === item.id ? " is-active" : ""}`,
        text: item.label,
        onClick: () => {
          state.toolSourceFilter = item.id;
          render();
        },
      }))));

      const groupsHost = el(doc, "div", { "data-diag-tool-groups": "1", style: "display:flex;flex-direction:column;gap:10px;" });
      populateToolGroups(groupsHost);
      bodyChildren.push(groupsHost);

      sectionChildren.push(el(doc, "div", { className: "diag-collapsible-body" }, bodyChildren));
    }

    return el(doc, "section", { className: "diag-collapsible" }, sectionChildren);
  }

  function populateToolGroups(groupsHost) {
    clearNode(groupsHost);
    const query = state.toolSearch.trim().toLowerCase();
    const filtered = state.tools.filter(tool => {
      if (state.toolSourceFilter !== "all" && tool.sourceKind !== state.toolSourceFilter) return false;
      if (!query) return true;
      return (
        tool.name.toLowerCase().includes(query)
        || tool.description.toLowerCase().includes(query)
        || tool.serverName.toLowerCase().includes(query)
      );
    });

    if (filtered.length === 0) {
      groupsHost.append(el(doc, "div", { className: "diag-state-box", style: "padding:16px 12px;" }, [
        el(doc, "p", {
          className: "diag-state-desc",
          text: state.tools.length === 0 ? "当前会话暂未上报可用工具列表。" : "未找到匹配的工具。",
        }),
      ]));
      return;
    }

    const builtin = filtered.filter(t => t.sourceKind === "builtin");
    const mcpByServer = new Map();
    for (const tool of filtered) {
      if (tool.sourceKind !== "mcp") continue;
      const key = tool.serverName || "未分组 MCP";
      let arr = mcpByServer.get(key);
      if (!arr) {
        arr = [];
        mcpByServer.set(key, arr);
      }
      arr.push(tool);
    }

    const groups = [];
    if (builtin.length > 0) {
      groups.push({ title: "内置工具（Built-in）", tools: builtin });
    }
    for (const srvName of Array.from(mcpByServer.keys()).sort()) {
      groups.push({ title: `MCP · ${srvName}`, tools: mcpByServer.get(srvName) });
    }

    for (const group of groups) {
      const listEl = el(doc, "div", { className: "diag-tool-list" }, group.tools.map(tool => el(doc, "div", {
        className: "diag-tool-row",
      }, [
        el(doc, "div", { className: "diag-tool-name-line" }, [
          el(doc, "span", { className: "diag-tool-name", text: tool.name }),
          !tool.active
            ? el(doc, "span", { className: "diag-badge diag-badge--neutral", text: "未启用" })
            : null,
        ]),
        tool.description
          ? el(doc, "span", { className: "diag-tool-desc", text: tool.description, title: tool.description })
          : null,
      ])));

      groupsHost.append(el(doc, "div", { className: "diag-tool-group" }, [
        el(doc, "div", { className: "diag-tool-group-head" }, [
          el(doc, "span", { text: group.title }),
          el(doc, "span", { className: "diag-num", text: `${group.tools.length} 项` }),
        ]),
        listEl,
      ]));
    }
  }

  function renderToolCatalogBodyOnly() {
    const host = appEl.querySelector("[data-diag-tool-groups='1']");
    if (host) {
      populateToolGroups(host);
    }
  }

  function renderFailuresView(container) {
    if (state.sessionError) {
      container.append(el(doc, "div", { className: "diag-banner is-danger" }, [
        el(doc, "span", { text: state.sessionError }),
        el(doc, "button", {
          type: "button",
          className: "diag-btn diag-btn--sm",
          text: "重试",
          onClick: () => { void refreshDiagnostics(); },
        }),
      ]));
    }

    const totalRawFailures = state.clusters.reduce((sum, c) => sum + 1 + c.retries.length, 0);
    const totalCollapsed = totalRawFailures - state.clusters.length;
    const mcpIssueCount = state.mcpServers.filter(s => effectiveServerStatus(s) === "error").length;

    if (state.clusters.length === 0 && !state.sessionError) {
      const allHealthy = mcpIssueCount === 0;
      const boxChildren = [
        el(doc, "span", { className: `diag-state-icon${allHealthy ? " is-success" : " is-warning"}` }, [
          createIcon(doc, allHealthy ? "check" : "alert", 18),
        ]),
        el(doc, "p", {
          className: "diag-state-title",
          text: allHealthy
            ? "当前会话未发现工具失败或异常 MCP 服务"
            : "当前会话未发现工具失败，但检测到异常 MCP 服务",
        }),
        el(doc, "p", {
          className: "diag-state-desc",
          text: allHealthy
            ? "已扫描当前会话回合与工具调用历史，一切运行正常。"
            : `检测到 ${mcpIssueCount} 个 MCP 服务处于异常状态，建议前往「MCP 与工具」页签排查。`,
        }),
      ];

      if (!allHealthy) {
        boxChildren.push(el(doc, "button", {
          type: "button",
          className: "diag-btn diag-btn--sm diag-btn--primary",
          text: "查看异常 MCP 服务",
          onClick: () => {
            state.activeTab = "mcp";
            state.mcpFilter = "error";
            render();
          },
        }));
      }

      if (state.historyHasMore) {
        boxChildren.push(el(doc, "button", {
          type: "button",
          className: "diag-btn diag-btn--sm",
          disabled: state.loadingMoreHistory,
          text: state.loadingMoreHistory ? "正在加载更早历史…" : "扫描更早历史回合",
          onClick: () => { void loadOlderHistory(); },
        }));
      }

      container.append(el(doc, "div", { className: "diag-state-box" }, boxChildren));
      return;
    }

    container.append(el(doc, "div", { className: "diag-summary-grid" }, [
      el(doc, "div", { className: "diag-stat" }, [
        el(doc, "span", { className: "diag-stat-label", text: "独立根因" }),
        el(doc, "span", { className: "diag-stat-value is-danger", text: String(state.clusters.length) }),
      ]),
      el(doc, "div", { className: "diag-stat" }, [
        el(doc, "span", { className: "diag-stat-label", text: "原始失败" }),
        el(doc, "span", { className: "diag-stat-value", text: String(totalRawFailures) }),
      ]),
      el(doc, "div", { className: "diag-stat" }, [
        el(doc, "span", { className: "diag-stat-label", text: "已折叠重试" }),
        el(doc, "span", { className: `diag-stat-value${totalCollapsed > 0 ? " is-warning" : ""}`, text: `+${totalCollapsed}` }),
      ]),
    ]));

    // Category filter pills (only categories present in current clusters)
    const catCounts = new Map();
    for (const c of state.clusters) {
      const id = c.classification.id;
      catCounts.set(id, (catCounts.get(id) || 0) + 1);
    }

    const chips = [
      el(doc, "button", {
        type: "button",
        className: `diag-chip diag-num${state.failureCategoryFilter === "all" ? " is-active" : ""}`,
        text: `全部 (${state.clusters.length})`,
        onClick: () => {
          state.failureCategoryFilter = "all";
          render();
        },
      }),
    ];
    for (const [catId, count] of catCounts.entries()) {
      const meta = CATEGORY_META[catId] || CATEGORY_META.params;
      chips.push(el(doc, "button", {
        type: "button",
        className: `diag-chip diag-num${state.failureCategoryFilter === catId ? " is-active" : ""}`,
        text: `${meta.label} (${count})`,
        onClick: () => {
          state.failureCategoryFilter = catId;
          render();
        },
      }));
    }
    container.append(el(doc, "div", { className: "diag-chips" }, chips));

    const searchWrap = el(doc, "div", { className: "diag-search-wrap", style: "margin-top:0;" }, [
      el(doc, "span", { className: "diag-search-icon" }, [createIcon(doc, "search", 13)]),
      el(doc, "input", {
        type: "search",
        className: "diag-input",
        placeholder: "按工具名、错误码或报错关键字筛选…",
        "aria-label": "筛选失败根因",
        value: state.failureSearch,
        onInput: evt => {
          state.failureSearch = evt.target.value;
          renderFailureClustersOnly();
        },
      }),
    ]);
    container.append(searchWrap);

    const listHost = el(doc, "div", { className: "diag-card-list", "data-diag-cluster-list": "1" });
    populateFailureClusters(listHost);
    container.append(listHost);

    if (state.historyHasMore) {
      container.append(el(doc, "div", { style: "display:flex;justify-content:center;padding:4px 0 8px;" }, [
        el(doc, "button", {
          type: "button",
          className: "diag-btn diag-btn--sm",
          disabled: state.loadingMoreHistory,
          text: state.loadingMoreHistory ? "正在加载更早历史…" : "加载更早历史回合以扩展归因",
          onClick: () => { void loadOlderHistory(); },
        }),
      ]));
    }
  }

  function populateFailureClusters(listHost) {
    clearNode(listHost);
    const query = state.failureSearch.trim().toLowerCase();
    const filtered = state.clusters.filter(cluster => {
      if (state.failureCategoryFilter !== "all" && cluster.classification.id !== state.failureCategoryFilter) {
        return false;
      }
      if (!query) return true;
      const rc = cluster.rootCause;
      return (
        rc.toolName.toLowerCase().includes(query)
        || rc.errorCode.toLowerCase().includes(query)
        || rc.firstLine.toLowerCase().includes(query)
        || cluster.classification.label.toLowerCase().includes(query)
      );
    });

    if (filtered.length === 0) {
      listHost.append(el(doc, "div", { className: "diag-state-box", style: "padding:18px 12px;" }, [
        el(doc, "p", { className: "diag-state-desc", text: "没有符合当前筛选条件的失败根因。" }),
      ]));
      return;
    }

    // Show newest root-cause clusters first while preserving 1st real failure as head inside each cluster.
    const ordered = [...filtered].reverse();

    for (const cluster of ordered) {
      const rc = cluster.rootCause;
      const cat = cluster.classification;
      const catBadgeTone = cat.tone === "danger" ? "diag-badge--danger" : "diag-badge--warning";
      const retriesExpanded = state.expandedRetries.has(cluster.id);
      const rootExpanded = state.expandedRootDetails.has(cluster.id);

      const codePills = [];
      if (rc.errorCode) {
        codePills.push(el(doc, "span", {
          className: "diag-badge diag-badge--neutral diag-mono",
          text: displayableErrorCode(rc.errorCode) || DEMOTED_ERROR_CODE,
        }));
      }
      if (rc.exitCode !== null && rc.exitCode !== undefined) {
        codePills.push(el(doc, "span", {
          className: "diag-badge diag-badge--danger diag-mono",
          text: `exit ${rc.exitCode}`,
        }));
      }

      const matchedServer = rc.mcpServer && state.mcpServers.some(s => s.name === rc.mcpServer)
        ? rc.mcpServer
        : "";

      const cardChildren = [
        el(doc, "div", { className: "diag-card-head" }, [
          el(doc, "div", { className: "diag-card-title-wrap" }, [
            el(doc, "div", { className: "diag-card-title-line" }, [
              el(doc, "span", { className: "diag-badge diag-badge--accent", text: "首个根因" }),
              el(doc, "span", { className: `diag-badge ${catBadgeTone}`, text: cat.label }),
              ...codePills,
            ]),
            el(doc, "div", { className: "diag-card-title-line" }, [
              el(doc, "span", { className: "diag-server-name", text: rc.toolName }),
              el(doc, "span", {
                className: "diag-meta-row",
                text: `${rc.roundLabel}${rc.at ? ` · ${formatClock(rc.at)}` : ""}`,
              }),
            ]),
          ]),
        ]),
        el(doc, "pre", {
          className: "diag-code-block is-danger",
          text: rootExpanded ? prettyValue(rc.detail, 4000) : rc.firstLine,
        }),
      ];

      const hasExtraRootDetail = (rc.detail && rc.detail.length > rc.firstLine.length + 8)
        || (rc.input !== null && rc.input !== undefined && rc.input !== "");

      if (rootExpanded && rc.input !== null && rc.input !== undefined && rc.input !== "") {
        cardChildren.push(el(doc, "div", { style: "display:flex;flex-direction:column;gap:3px;" }, [
          el(doc, "span", { style: "font-size:11px;color:var(--ekdp-text-muted);", text: "首次调用参数" }),
          el(doc, "pre", { className: "diag-code-block", text: prettyValue(rc.input, 1600) }),
        ]));
      }

      if (hasExtraRootDetail) {
        cardChildren.push(el(doc, "div", null, [
          el(doc, "button", {
            type: "button",
            className: "diag-link-btn",
            text: rootExpanded ? "收起完整输出与入参" : "查看完整输出与入参",
            onClick: () => {
              if (rootExpanded) state.expandedRootDetails.delete(cluster.id);
              else state.expandedRootDetails.add(cluster.id);
              render();
            },
          }),
        ]));
      }

      const adviceChildren = [
        el(doc, "div", { className: "diag-advice-text" }, [
          el(doc, "span", { className: "diag-advice-label", text: "排查建议：" }),
          el(doc, "span", { text: cat.advice }),
        ]),
      ];
      if (matchedServer) {
        adviceChildren.push(el(doc, "button", {
          type: "button",
          className: "diag-btn diag-btn--sm",
          text: `探测 ${matchedServer}`,
          onClick: () => {
            state.activeTab = "mcp";
            state.mcpFilter = "all";
            render();
            void probeSingleServer(matchedServer);
          },
        }));
      }
      cardChildren.push(el(doc, "div", { className: "diag-advice" }, adviceChildren));

      if (cluster.retries.length > 0) {
        const retrySummary = cluster.identicalRetryCount > 0
          ? `+${cluster.retries.length} 次后续重试（含 ${cluster.identicalRetryCount} 次原样重试）`
          : `+${cluster.retries.length} 次后续重试`;

        cardChildren.push(el(doc, "button", {
          type: "button",
          className: "diag-retry-toggle diag-num",
          "aria-expanded": String(retriesExpanded),
          onClick: () => {
            if (retriesExpanded) state.expandedRetries.delete(cluster.id);
            else state.expandedRetries.add(cluster.id);
            render();
          },
        }, [
          el(doc, "span", { text: retrySummary }),
          createIcon(doc, retriesExpanded ? "chevronDown" : "chevronRight", 13),
        ]));

        if (retriesExpanded) {
          const retryList = el(doc, "div", { className: "diag-retry-list" });
          for (const retry of cluster.retries) {
            const ev = retry.event;
            const retryKey = `${cluster.id}::${retry.attemptNumber}`;
            const outExpanded = state.expandedRetryOutputs.has(retryKey);

            const diffNode = retry.diff.empty
              ? el(doc, "span", { style: "font-size:11px;color:var(--ekdp-text-muted);", text: "无工具入参差异" })
              : (retry.diff.identical
                ? el(doc, "span", { className: "diag-badge diag-badge--warning", text: "参数与首次调用完全一致（原样重试）" })
                : el(doc, "div", { className: "diag-diff-list" }, retry.diff.changes.map(ch => el(doc, "div", {
                  className: `diag-diff-line is-${ch.kind}`,
                  text: ch.text,
                }))));

            const retryChildren = [
              el(doc, "div", { className: "diag-card-title-line" }, [
                el(doc, "span", { className: "diag-badge diag-badge--neutral diag-num", text: `重试 #${retry.attemptNumber}` }),
                el(doc, "span", { className: "diag-badge diag-badge--neutral", text: retry.mergeReason }),
                ev.toolName !== rc.toolName
                  ? el(doc, "span", { className: "diag-mono", style: "font-size:11.5px;font-weight:600;", text: ev.toolName })
                  : null,
                ev.errorCode
                  ? el(doc, "span", { className: "diag-badge diag-badge--neutral diag-mono", text: displayableErrorCode(ev.errorCode) || DEMOTED_ERROR_CODE })
                  : null,
                ev.exitCode !== null && ev.exitCode !== undefined
                  ? el(doc, "span", { className: "diag-badge diag-badge--danger diag-mono", text: `exit ${ev.exitCode}` })
                  : null,
                el(doc, "span", {
                  className: "diag-meta-row",
                  text: `${ev.roundLabel}${ev.at ? ` · ${formatClock(ev.at)}` : ""}`,
                }),
              ]),
              diffNode,
              el(doc, "pre", {
                className: "diag-code-block",
                text: outExpanded ? prettyValue(ev.detail, 2500) : ev.firstLine,
              }),
            ];

            if (ev.detail && ev.detail.length > ev.firstLine.length + 8) {
              retryChildren.push(el(doc, "div", null, [
                el(doc, "button", {
                  type: "button",
                  className: "diag-link-btn",
                  text: outExpanded ? "收起输出" : "展开完整输出",
                  onClick: () => {
                    if (outExpanded) state.expandedRetryOutputs.delete(retryKey);
                    else state.expandedRetryOutputs.add(retryKey);
                    render();
                  },
                }),
              ]));
            }

            retryList.append(el(doc, "div", { className: "diag-retry-item" }, retryChildren));
          }
          cardChildren.push(retryList);
        }
      }

      listHost.append(el(doc, "article", { className: `diag-card ${cat.tone === "danger" ? "is-error" : "is-warning"}` }, cardChildren));
    }
  }

  function renderFailureClustersOnly() {
    const host = appEl.querySelector("[data-diag-cluster-list='1']");
    if (host) {
      populateFailureClusters(host);
    }
  }

  function renderBody() {
    const body = el(doc, "main", { className: "diag-body" });

    if (state.loading) {
      body.append(el(doc, "div", { className: "diag-state-box" }, [
        el(doc, "span", { className: "diag-spinner", style: "width:20px;height:20px;" }),
        el(doc, "p", { className: "diag-state-title", text: "正在采集 MCP 与会话失败诊断数据…" }),
        el(doc, "p", { className: "diag-state-desc", text: "读取当前工作目录 MCP 配置、会话工具列表与最近回合记录。" }),
      ]));
      return body;
    }

    if (state.coreOffline) {
      body.append(el(doc, "div", { className: "diag-state-box" }, [
        el(doc, "span", { className: "diag-state-icon is-warning" }, [createIcon(doc, "plugOff", 18)]),
        el(doc, "p", { className: "diag-state-title", text: "核心服务暂未连接" }),
        el(doc, "p", {
          className: "diag-state-desc",
          text: state.coreError || "当前无法访问 KimiCode+ 核心或 Kimi Code Desktop 本地接口，请确认桌面端已启动后重试。",
        }),
        el(doc, "button", {
          type: "button",
          className: "diag-btn diag-btn--primary",
          text: "重新连接",
          onClick: () => { void refreshDiagnostics(); },
        }),
      ]));
      return body;
    }

    const fallbackBox = renderCopyFallbackBox();
    if (fallbackBox) body.append(fallbackBox);

    if (state.coreError) {
      body.append(el(doc, "div", { className: "diag-banner is-danger" }, [
        el(doc, "span", { text: `诊断加载异常：${state.coreError}` }),
        el(doc, "button", {
          type: "button",
          className: "diag-btn diag-btn--sm",
          text: "重试",
          onClick: () => { void refreshDiagnostics(); },
        }),
      ]));
    }

    if (state.activeTab === "mcp") {
      renderMcpView(body);
    } else {
      renderFailuresView(body);
    }

    return body;
  }

  function render() {
    if (disposed) return;
    const prevBody = appEl.querySelector(".diag-body");
    const scrollTop = prevBody ? prevBody.scrollTop : 0;

    clearNode(appEl);
    appEl.append(renderHeader());
    const nextBody = renderBody();
    appEl.append(nextBody);
    renderToast();

    if (scrollTop > 0) {
      nextBody.scrollTop = scrollTop;
    }
  }

  if (ctx?.ui?.onThemeChange) {
    themeSub = ctx.ui.onThemeChange(nextTheme => {
      if (disposed) return;
      applySandboxTheme(doc, nextTheme);
    });
  }

  // Periodically check whether the active session changed when following active session.
  activePollTimer = setInterval(() => {
    if (disposed || !state.followActiveSession || typeof ctx?.getActiveSessionId !== "function") return;
    ctx.getActiveSessionId()
      .then(nextId => {
        if (disposed || !state.followActiveSession) return;
        const clean = typeof nextId === "string" ? nextId.trim() : "";
        if (clean && clean !== state.activeSessionId && clean !== state.selectedSessionId) {
          state.activeSessionId = clean;
          state.selectedSessionId = clean;
          void refreshDiagnostics({ silent: true, forceSessionId: clean });
        }
      })
      .catch(() => {});
  }, ACTIVE_SESSION_POLL_MS);

  render();
  void loadProbeHistory().then(() => {
    if (!disposed) {
      return refreshDiagnostics();
    }
  });

  function cleanup() {
    if (disposed) return;
    disposed = true;
    loadSeq += 1;
    if (activePollTimer) {
      clearInterval(activePollTimer);
      activePollTimer = null;
    }
    if (eventDebounceTimer) {
      clearTimeout(eventDebounceTimer);
      eventDebounceTimer = null;
    }
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    if (themeSub && typeof themeSub.dispose === "function") {
      try { themeSub.dispose(); } catch {}
    }
    themeSub = null;
    if (sessionEventSub && typeof sessionEventSub.dispose === "function") {
      try { sessionEventSub.dispose(); } catch {}
    }
    sessionEventSub = null;
    subscribedSessionId = "";
    try { styleEl.remove(); } catch {}
    if (root) {
      clearNode(root);
    }
  }

  if (ctx && typeof ctx.onDispose === "function") {
    ctx.onDispose(cleanup);
  }

  return cleanup;
}

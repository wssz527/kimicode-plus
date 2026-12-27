/* 由 plugins/kct-src/build/bundle.mjs 生成 */

// plugins/kct-src/src/services/cache-store.js
var CACHE_INDEX_KEY = "cache.index.v1";
var CACHE_ENTRY_PREFIX = "cache.e.v1:";
var CACHE_LIMIT = 200;
var CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1e3;
var ENTRY_BYTE_LIMIT = 28 * 1024;
var FLUSH_DELAY_MS = 1e3;
var FLUSH_MAX_BACKOFF_MS = 3e4;
var FLUSH_MAX_RETRIES = 5;
var CACHE_EVENT = "ekdp-kct:cache";
function indexEntries(stored) {
  return Array.isArray(stored) ? stored : Array.isArray(stored?.entries) ? stored.entries : [];
}
async function emptyCacheStorage(storage) {
  await storage.set(CACHE_INDEX_KEY, { entries: [] });
  const keys = await storage.list(CACHE_ENTRY_PREFIX);
  await Promise.all([...keys, "cache.v1"].map((key) => storage.delete(key)));
}
async function clearTranslationCache(storage, source) {
  const detail = { source, clear: null };
  window.dispatchEvent(new CustomEvent(CACHE_EVENT, { detail }));
  if (detail.clear) return detail.clear;
  await emptyCacheStorage(storage);
}
function createCacheStore(ctx) {
  const { storage } = ctx;
  const index = /* @__PURE__ */ new Map();
  const texts = /* @__PURE__ */ new Map();
  const pending = /* @__PURE__ */ new Map();
  const retired = /* @__PURE__ */ new Set();
  let revision = 0;
  let committedRevision = 0;
  let generation = 0;
  let timer;
  let flight;
  let clearing;
  let disposed = false;
  let consecutiveFailures = 0;
  function retryDelayMs() {
    if (consecutiveFailures <= 0) return FLUSH_DELAY_MS;
    return Math.min(FLUSH_MAX_BACKOFF_MS, FLUSH_DELAY_MS * 2 ** consecutiveFailures);
  }
  function schedule() {
    if (timer || disposed || clearing || revision === committedRevision && !retired.size) return;
    if (consecutiveFailures > FLUSH_MAX_RETRIES) return;
    timer = setTimeout(() => {
      timer = void 0;
      void runFlush().catch(() => {
      });
    }, retryDelayMs());
  }
  function changed() {
    revision += 1;
    if (consecutiveFailures > 0) {
      consecutiveFailures = 0;
      clearTimeout(timer);
      timer = void 0;
    }
    schedule();
  }
  function drop(key) {
    const item = index.get(key);
    if (!item) return;
    retired.add(item.shard);
    index.delete(key);
    texts.delete(key);
    pending.delete(key);
    changed();
  }
  function prune(now = Date.now()) {
    for (const [key, item] of index) {
      if (now - item.usedAt >= CACHE_TTL_MS) drop(key);
    }
    if (index.size <= CACHE_LIMIT) return;
    const oldest = [...index].sort((a, b) => a[1].usedAt - b[1].usedAt);
    for (const [key] of oldest.slice(0, index.size - CACHE_LIMIT)) drop(key);
  }
  async function load() {
    const stored = await storage.get(CACHE_INDEX_KEY);
    for (const entry of indexEntries(stored)) {
      if (!Array.isArray(entry) || typeof entry[0] !== "string" || !Number.isFinite(entry[1])) continue;
      const [key, usedAt, suffix = key] = entry;
      if (typeof suffix !== "string") continue;
      index.set(key, { usedAt, shard: CACHE_ENTRY_PREFIX + suffix });
    }
    prune();
    const recent = [...index].sort((a, b) => b[1].usedAt - a[1].usedAt).slice(0, 20);
    await Promise.all(recent.map(([key, item]) => readShard(key, item).catch(() => {
    })));
  }
  async function readShard(key, item) {
    const text = await storage.get(item.shard);
    if (disposed || index.get(key) !== item) return void 0;
    if (typeof text !== "string" || !text.trim()) {
      drop(key);
      return void 0;
    }
    texts.set(key, text);
    return text;
  }
  function get(key) {
    const item = index.get(key);
    if (!item || disposed) return void 0;
    if (Date.now() - item.usedAt >= CACHE_TTL_MS) {
      drop(key);
      return void 0;
    }
    const touch = (text) => {
      if (text && index.get(key) === item) {
        item.usedAt = Date.now();
        changed();
        return text;
      }
      return void 0;
    };
    return texts.has(key) ? touch(texts.get(key)) : readShard(key, item).then(touch, () => void 0);
  }
  function remember(key, text) {
    if (disposed || texts.get(key) === text || new TextEncoder().encode(JSON.stringify(text)).length >= ENTRY_BYTE_LIMIT) return;
    const previous = index.get(key);
    const base = CACHE_ENTRY_PREFIX + key;
    const shard = previous || retired.has(base) ? `${base}:${Date.now().toString(36)}-${(++revision).toString(36)}` : base;
    if (previous) retired.add(previous.shard);
    index.set(key, { usedAt: Date.now(), shard });
    texts.set(key, text);
    pending.set(key, { shard, text });
    prune();
    changed();
  }
  async function commit() {
    if (revision !== committedRevision) {
      const snapshotRevision = revision;
      const snapshotGeneration = generation;
      const entries = [...index].sort((a, b) => b[1].usedAt - a[1].usedAt).map(([key, { usedAt, shard }]) => shard === CACHE_ENTRY_PREFIX + key ? [key, usedAt] : [key, usedAt, shard.slice(CACHE_ENTRY_PREFIX.length)]);
      const shards = [...pending];
      for (const [, { shard, text }] of shards) await storage.set(shard, text);
      if (generation !== snapshotGeneration) return;
      await storage.set(CACHE_INDEX_KEY, { entries });
      committedRevision = snapshotRevision;
      for (const [key, item] of shards) {
        if (pending.get(key) === item) pending.delete(key);
      }
    }
    if (revision !== committedRevision || clearing) return;
    const liveShards = new Set([...index.values()].map((item) => item.shard));
    for (const shard of retired) {
      if (!liveShards.has(shard)) await storage.delete(shard);
      retired.delete(shard);
    }
  }
  function runFlush() {
    if (clearing) return clearing;
    if (flight) return flight;
    clearTimeout(timer);
    timer = void 0;
    flight = commit().then(
      () => {
        consecutiveFailures = 0;
      },
      (error) => {
        consecutiveFailures += 1;
        throw error;
      }
    ).finally(() => {
      flight = void 0;
      schedule();
    });
    return flight;
  }
  function flush() {
    consecutiveFailures = 0;
    return runFlush();
  }
  function clearMemoryCache() {
    generation += 1;
    consecutiveFailures = 0;
    clearTimeout(timer);
    timer = void 0;
    index.clear();
    texts.clear();
    pending.clear();
    retired.clear();
    committedRevision = revision;
  }
  function clear() {
    if (clearing) return clearing;
    clearMemoryCache();
    clearing = Promise.resolve(flight).catch(() => {
    }).then(() => emptyCacheStorage(storage)).finally(() => {
      clearing = void 0;
      schedule();
    });
    return clearing;
  }
  function dispose() {
    disposed = true;
    clearTimeout(timer);
    timer = void 0;
    void runFlush().catch(() => {
    });
  }
  return { get, remember, load, clear, flush, dispose, clearMemoryCache, get generation() {
    return generation;
  }, get count() {
    return index.size;
  } };
}

// plugins/kct-src/src/model/links.js
var BARE_URL_RE = /https?:\/\/[^\s`<>。！？；，]+/g;
var UNCLOSED_URL_RE = /https?:\/\/[^\s`<>。！？；，)]*$/;
var EMAIL_LOCAL_CHAR_RE = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]$/;
function lineBreakLength(text, index) {
  if (text[index] === "\n") return 1;
  if (text[index] === "\r" && text[index + 1] === "\n") return 2;
  return 0;
}
function isBlankLineAt(text, index, lb = lineBreakLength(text, index)) {
  if (!lb) return false;
  let p = index + lb;
  while (p < text.length && (text[p] === " " || text[p] === "	")) p += 1;
  return lineBreakLength(text, p) > 0;
}
function isEscaped(text, index) {
  let backslashes = 0;
  for (let i = index - 1; i >= 0 && text[i] === "\\"; i -= 1) backslashes += 1;
  return backslashes % 2 === 1;
}
function skipLinkWhitespace(text, k) {
  const len = text.length;
  let lineBreaks = 0;
  let sawSpace = false;
  while (k < len) {
    const ch = text[k];
    if (ch === " " || ch === "	") {
      sawSpace = true;
      k += 1;
      continue;
    }
    const lb = lineBreakLength(text, k);
    if (lb > 0) {
      lineBreaks += 1;
      if (lineBreaks > 1) return { invalid: true, next: k, sawSpace };
      sawSpace = true;
      k += lb;
      continue;
    }
    break;
  }
  return { invalid: false, next: k, sawSpace };
}
function parseLinkParen(text, openParen) {
  const len = text.length;
  const lead = skipLinkWhitespace(text, openParen + 1);
  if (lead.invalid) return { status: "invalid" };
  let k = lead.next;
  if (k >= len) return { status: "unclosed" };
  if (text[k] === ")") return { status: "complete", end: k + 1 };
  if (text[k] === "<") {
    k += 1;
    let closedAngle = false;
    while (k < len) {
      const ch = text[k];
      if (ch === "\r" || ch === "\n" || ch === "<") return { status: "invalid" };
      if (ch === "\\") {
        if (k + 1 >= len) return { status: "unclosed" };
        if (text[k + 1] === "\r" || text[k + 1] === "\n") return { status: "invalid" };
        k += 2;
        continue;
      }
      if (ch === ">") {
        k += 1;
        closedAngle = true;
        break;
      }
      k += 1;
    }
    if (!closedAngle) return { status: "unclosed" };
  } else {
    let parenDepth = 0;
    const destStart = k;
    while (k < len) {
      const ch = text[k];
      if (ch === "\\") {
        if (k + 1 >= len) return { status: "unclosed" };
        const nextCode = text.charCodeAt(k + 1);
        if (nextCode <= 32 || nextCode === 127) {
          k += 1;
          continue;
        }
        k += 2;
        continue;
      }
      if (ch === "(") {
        parenDepth += 1;
        k += 1;
        continue;
      }
      if (ch === ")") {
        if (parenDepth === 0) return { status: "complete", end: k + 1 };
        parenDepth -= 1;
        k += 1;
        continue;
      }
      if (ch === " " || ch === "	" || ch === "\n" || ch === "\r") {
        if (parenDepth > 0) return { status: "invalid" };
        break;
      }
      const code = ch.charCodeAt(0);
      if (code < 32 || code === 127) return { status: "invalid" };
      k += 1;
    }
    if (k >= len) return { status: "unclosed" };
    if (k === destStart) return { status: "invalid" };
  }
  if (k >= len) return { status: "unclosed" };
  if (text[k] === ")") return { status: "complete", end: k + 1 };
  const afterDest = skipLinkWhitespace(text, k);
  if (afterDest.invalid || !afterDest.sawSpace) return { status: "invalid" };
  k = afterDest.next;
  if (k >= len) return { status: "unclosed" };
  if (text[k] === ")") return { status: "complete", end: k + 1 };
  const openQuote = text[k];
  if (openQuote !== '"' && openQuote !== "'" && openQuote !== "(") return { status: "invalid" };
  const closeQuote = openQuote === "(" ? ")" : openQuote;
  k += 1;
  let closedTitle = false;
  while (k < len) {
    const lb = lineBreakLength(text, k);
    if (lb > 0) {
      if (isBlankLineAt(text, k, lb)) return { status: "invalid" };
      k += lb;
      continue;
    }
    const ch = text[k];
    if (ch === "\\") {
      if (k + 1 >= len) return { status: "unclosed" };
      if (text[k + 1] === "\r" || text[k + 1] === "\n") {
        k += 1;
        continue;
      }
      k += 2;
      continue;
    }
    if (closeQuote === ")" && ch === "(") return { status: "invalid" };
    if (ch === closeQuote) {
      k += 1;
      closedTitle = true;
      break;
    }
    k += 1;
  }
  if (!closedTitle) return { status: "unclosed" };
  const afterTitle = skipLinkWhitespace(text, k);
  if (afterTitle.invalid) return { status: "invalid" };
  k = afterTitle.next;
  if (k >= len) return { status: "unclosed" };
  if (text[k] === ")") return { status: "complete", end: k + 1 };
  return { status: "invalid" };
}
function isAsciiLetter(code) {
  return code >= 65 && code <= 90 || code >= 97 && code <= 122;
}
function isAsciiDigit(code) {
  return code >= 48 && code <= 57;
}
function isAsciiAlnum(code) {
  return isAsciiLetter(code) || isAsciiDigit(code);
}
function isSchemeChar(code) {
  return isAsciiAlnum(code) || code === 43 || code === 45 || code === 46;
}
function isTagNameChar(code) {
  return isAsciiAlnum(code) || code === 45;
}
function isAttrNameStart(code) {
  return isAsciiLetter(code) || code === 95 || code === 58;
}
function isAttrNameChar(code) {
  return isAsciiAlnum(code) || code === 95 || code === 46 || code === 58 || code === 45;
}
function isUnquotedAttrChar(ch) {
  return ch !== " " && ch !== "	" && ch !== "\n" && ch !== "\r" && ch !== '"' && ch !== "'" && ch !== "=" && ch !== "<" && ch !== ">" && ch !== "`";
}
function scanUriAutolink(text, openAngle, canUnclose) {
  const len = text.length;
  let k = openAngle + 1;
  if (k >= len) return canUnclose ? { status: "unclosed" } : { status: "invalid" };
  if (!isAsciiLetter(text.charCodeAt(k))) return { status: "invalid" };
  const schemeStart = k;
  k += 1;
  while (k < len && k - schemeStart < 32 && isSchemeChar(text.charCodeAt(k))) k += 1;
  if (k >= len) return canUnclose ? { status: "unclosed" } : { status: "invalid" };
  if (text[k] !== ":" || k - schemeStart < 2) return { status: "invalid" };
  k += 1;
  while (k < len) {
    const ch = text[k];
    if (ch === ">") return { status: "closed", end: k + 1 };
    const code = ch.charCodeAt(0);
    if (code <= 32 || code === 127 || ch === "<") return { status: "invalid" };
    k += 1;
  }
  return canUnclose ? { status: "unclosed" } : { status: "invalid" };
}
function scanEmailAutolink(text, openAngle, canUnclose) {
  const len = text.length;
  let k = openAngle + 1;
  const localStart = k;
  while (k < len && EMAIL_LOCAL_CHAR_RE.test(text[k])) k += 1;
  if (k === localStart || k >= len || text[k] !== "@") return { status: "invalid" };
  k += 1;
  if (k >= len) return canUnclose ? { status: "unclosed" } : { status: "invalid" };
  while (k < len) {
    const labelStart = k;
    if (!isAsciiAlnum(text.charCodeAt(k))) return { status: "invalid" };
    k += 1;
    while (k < len && (isAsciiAlnum(text.charCodeAt(k)) || text[k] === "-")) {
      if (k - labelStart >= 63) return { status: "invalid" };
      k += 1;
    }
    const endsWithHyphen = text[k - 1] === "-";
    if (k >= len) {
      if (endsWithHyphen && k - labelStart >= 63) return { status: "invalid" };
      return canUnclose ? { status: "unclosed" } : { status: "invalid" };
    }
    if (endsWithHyphen) return { status: "invalid" };
    if (text[k] === ">") return { status: "closed", end: k + 1 };
    if (text[k] === ".") {
      k += 1;
      if (k >= len) return canUnclose ? { status: "unclosed" } : { status: "invalid" };
      continue;
    }
    return { status: "invalid" };
  }
  return { status: "invalid" };
}
function scanOpenHtmlTag(text, openAngle, canUnclose) {
  const len = text.length;
  let k = openAngle + 1;
  if (k >= len) return canUnclose ? { status: "unclosed" } : { status: "invalid" };
  if (!isAsciiLetter(text.charCodeAt(k))) return { status: "invalid" };
  k += 1;
  while (k < len && isTagNameChar(text.charCodeAt(k))) k += 1;
  while (true) {
    const ws = skipLinkWhitespace(text, k);
    if (ws.invalid) return { status: "invalid" };
    k = ws.next;
    if (k >= len) return canUnclose ? { status: "unclosed" } : { status: "invalid" };
    if (text[k] === ">") return { status: "closed", end: k + 1 };
    if (text[k] === "/") {
      k += 1;
      if (k >= len) return canUnclose ? { status: "unclosed" } : { status: "invalid" };
      if (text[k] === ">") return { status: "closed", end: k + 1 };
      return { status: "invalid" };
    }
    if (!ws.sawSpace || !isAttrNameStart(text.charCodeAt(k))) return { status: "invalid" };
    k += 1;
    while (k < len && isAttrNameChar(text.charCodeAt(k))) k += 1;
    const afterName = skipLinkWhitespace(text, k);
    if (afterName.invalid) return { status: "invalid" };
    if (afterName.next >= len) return canUnclose ? { status: "unclosed" } : { status: "invalid" };
    if (text[afterName.next] !== "=") continue;
    const afterEq = skipLinkWhitespace(text, afterName.next + 1);
    if (afterEq.invalid) return { status: "invalid" };
    k = afterEq.next;
    if (k >= len) return canUnclose ? { status: "unclosed" } : { status: "invalid" };
    const quote = text[k];
    if (quote === '"' || quote === "'") {
      k += 1;
      let closedQuote = false;
      while (k < len) {
        const lb = lineBreakLength(text, k);
        if (lb > 0) {
          if (isBlankLineAt(text, k, lb)) return { status: "invalid" };
          k += lb;
          continue;
        }
        if (text[k] === quote) {
          k += 1;
          closedQuote = true;
          break;
        }
        k += 1;
      }
      if (!closedQuote) return canUnclose ? { status: "unclosed" } : { status: "invalid" };
    } else {
      const valStart = k;
      while (k < len && isUnquotedAttrChar(text[k])) k += 1;
      if (k === valStart) return { status: "invalid" };
    }
  }
}
function scanHtmlInline(text, openAngle, canUnclose) {
  const len = text.length;
  if (openAngle + 1 >= len) return canUnclose ? { status: "unclosed" } : { status: "invalid" };
  const next = text[openAngle + 1];
  if (next === "!") {
    const k = openAngle + 2;
    if (k >= len) return canUnclose ? { status: "unclosed" } : { status: "invalid" };
    if (text[k] === "-") {
      if (k + 1 >= len) return canUnclose ? { status: "unclosed" } : { status: "invalid" };
      if (text[k + 1] !== "-") return { status: "invalid" };
      let p = openAngle + 4;
      if (p >= len) return canUnclose ? { status: "unclosed" } : { status: "invalid" };
      if (text[p] === ">") return { status: "closed", end: p + 1 };
      if (text[p] === "-" && p + 1 < len && text[p + 1] === ">") return { status: "closed", end: p + 2 };
      while (p < len) {
        const lb = lineBreakLength(text, p);
        if (lb > 0) {
          if (isBlankLineAt(text, p, lb)) return { status: "invalid" };
          p += lb;
          continue;
        }
        if (text[p] === "-" && text[p + 1] === "-" && text[p + 2] === ">") {
          return { status: "closed", end: p + 3 };
        }
        p += 1;
      }
      return canUnclose ? { status: "unclosed" } : { status: "invalid" };
    }
    if (text[k] === "[") {
      const prefix = "[CDATA[";
      let m = 0;
      while (m < prefix.length && k + m < len) {
        if (text[k + m] !== prefix[m]) return { status: "invalid" };
        m += 1;
      }
      if (m < prefix.length) return canUnclose ? { status: "unclosed" } : { status: "invalid" };
      let p = k + prefix.length;
      while (p < len) {
        const lb = lineBreakLength(text, p);
        if (lb > 0) {
          if (isBlankLineAt(text, p, lb)) return { status: "invalid" };
          p += lb;
          continue;
        }
        if (text[p] === "]" && text[p + 1] === "]" && text[p + 2] === ">") {
          return { status: "closed", end: p + 3 };
        }
        p += 1;
      }
      return canUnclose ? { status: "unclosed" } : { status: "invalid" };
    }
    if (isAsciiLetter(text.charCodeAt(k))) {
      let p = k + 1;
      while (p < len) {
        const lb = lineBreakLength(text, p);
        if (lb > 0) {
          if (isBlankLineAt(text, p, lb)) return { status: "invalid" };
          p += lb;
          continue;
        }
        if (text[p] === ">") return { status: "closed", end: p + 1 };
        p += 1;
      }
      return canUnclose ? { status: "unclosed" } : { status: "invalid" };
    }
    return { status: "invalid" };
  }
  if (next === "?") {
    let p = openAngle + 2;
    while (p < len) {
      const lb = lineBreakLength(text, p);
      if (lb > 0) {
        if (isBlankLineAt(text, p, lb)) return { status: "invalid" };
        p += lb;
        continue;
      }
      if (text[p] === "?" && text[p + 1] === ">") {
        return { status: "closed", end: p + 2 };
      }
      p += 1;
    }
    return canUnclose ? { status: "unclosed" } : { status: "invalid" };
  }
  if (next === "/") {
    let p = openAngle + 2;
    if (p >= len) return canUnclose ? { status: "unclosed" } : { status: "invalid" };
    if (!isAsciiLetter(text.charCodeAt(p))) return { status: "invalid" };
    p += 1;
    while (p < len && isTagNameChar(text.charCodeAt(p))) p += 1;
    const ws = skipLinkWhitespace(text, p);
    if (ws.invalid) return { status: "invalid" };
    p = ws.next;
    if (p >= len) return canUnclose ? { status: "unclosed" } : { status: "invalid" };
    if (text[p] === ">") return { status: "closed", end: p + 1 };
    return { status: "invalid" };
  }
  return scanOpenHtmlTag(text, openAngle, canUnclose);
}
function scanAngleInline(text, openAngle, canUnclose) {
  if (openAngle + 1 >= text.length) return canUnclose ? { status: "unclosed" } : { status: "invalid" };
  const uri = scanUriAutolink(text, openAngle, canUnclose);
  if (uri.status === "closed") return uri;
  const email = scanEmailAutolink(text, openAngle, canUnclose);
  if (email.status === "closed") return email;
  const html = scanHtmlInline(text, openAngle, canUnclose);
  if (html.status === "closed") return html;
  if (canUnclose && (uri.status === "unclosed" || email.status === "unclosed" || html.status === "unclosed")) {
    return { status: "unclosed" };
  }
  return { status: "invalid" };
}
function balancedBareUrl(candidate) {
  let url = candidate;
  for (; ; ) {
    const opens = [];
    let end = url.length;
    for (let i = 0; i < url.length; i++) {
      if (url[i] === "(") opens.push(i);
      else if (url[i] === ")") {
        if (!opens.length) {
          end = i;
          break;
        }
        opens.pop();
      }
    }
    if (opens.length) end = Math.min(end, opens[0]);
    const trimmed = url.slice(0, end).replace(/[.,!?;:，。！？；：、\]\}"'”’）]+$/u, "");
    if (trimmed === url) return url;
    url = trimmed;
  }
}
function pushPlainWithBareUrls(pieces, text, start, end) {
  if (start >= end) return;
  const slice = text.slice(start, end);
  let cursor = 0;
  for (const match of slice.matchAll(BARE_URL_RE)) {
    const url = balancedBareUrl(match[0]);
    if (url.length <= url.indexOf("://") + 3) continue;
    if (match.index > cursor) {
      const pStart = start + cursor;
      const pEnd = start + match.index;
      pieces.push({ text: text.slice(pStart, pEnd), start: pStart, end: pEnd, skip: false });
    }
    const uStart = start + match.index;
    const uEnd = uStart + url.length;
    pieces.push({ text: url, start: uStart, end: uEnd, skip: true, url: true });
    cursor = match.index + url.length;
  }
  if (cursor < slice.length) {
    const pStart = start + cursor;
    pieces.push({ text: text.slice(pStart, end), start: pStart, end, skip: false });
  }
}

// plugins/kct-src/src/model/segments.js
var MAX_CHARS = 1500;
var FENCE_OPEN_RE = /^ {0,3}(`{3,})[^`\n]*(?:\n|$)|^ {0,3}(~{3,})[^\n]*(?:\n|$)/gm;
function splitFencedSegments(text) {
  const segments = [];
  const re = new RegExp(FENCE_OPEN_RE.source, "gm");
  let last = 0;
  let match;
  while ((match = re.exec(text)) !== null) {
    if (match.index > last) {
      segments.push({ start: last, end: match.index, fenced: false, unclosed: false });
    }
    const fence = match[1] || match[2];
    const closing = new RegExp(`^ {0,3}${fence[0]}{${fence.length},}[ \\t]*\\r?$`, "gm");
    closing.lastIndex = re.lastIndex;
    const end = closing.exec(text);
    const fenceEnd = end ? closing.lastIndex : text.length;
    segments.push({ start: match.index, end: fenceEnd, fenced: true, unclosed: !end });
    re.lastIndex = fenceEnd;
    last = fenceEnd;
  }
  if (last < text.length) {
    segments.push({ start: last, end: text.length, fenced: false, unclosed: false });
  }
  return segments;
}
function fencedTexts(text) {
  return splitFencedSegments(text).filter((seg) => seg.fenced).map((seg) => text.slice(seg.start, seg.end));
}
function codeMatches(source, translated) {
  const code = (text) => analyzeMarkdownSegments(text).pieces.filter((piece) => piece.fenced || piece.inlineCode).map((piece) => piece.text);
  const original = code(source);
  const result = code(translated);
  return original.length === result.length && original.every((text, index) => text === result[index]);
}
function codeValidationError() {
  return Object.assign(new Error("译文的代码校验失败，相关原文已保留。"), { code: "CODE_VALIDATION" });
}
function preserveFencedCode(source, translated) {
  return codeMatches(source, translated) ? translated : source;
}
function findClosingBackticks(text, searchStart, tickLen) {
  const len = text.length;
  let p = searchStart;
  while (p < len) {
    const lb = lineBreakLength(text, p);
    if (lb > 0) {
      if (isBlankLineAt(text, p, lb)) return { status: "blank" };
      p += lb;
      continue;
    }
    if (text[p] === "`") {
      let q = p + 1;
      while (q < len && text[q] === "`") q += 1;
      if (q - p === tickLen) return { status: "closed", end: q };
      p = q;
      continue;
    }
    p += 1;
  }
  return { status: "unclosed" };
}
function analyzeMarkdownSegments(text) {
  const segments = splitFencedSegments(text);
  const pieces = [];
  let unclosedStart = null;
  const noteUnclosed = (pos) => {
    if (unclosedStart === null || pos < unclosedStart) unclosedStart = pos;
  };
  for (let segIdx = 0; segIdx < segments.length; segIdx += 1) {
    const seg = segments[segIdx];
    if (seg.fenced) {
      if (seg.unclosed) noteUnclosed(seg.start);
      pieces.push({
        text: text.slice(seg.start, seg.end),
        start: seg.start,
        end: seg.end,
        skip: true,
        fenced: true,
        unclosed: seg.unclosed
      });
      continue;
    }
    const nextSeg = segments[segIdx + 1];
    const pendingBacktickFence = Boolean(
      nextSeg && nextSeg.fenced && nextSeg.unclosed && !text.slice(nextSeg.start, nextSeg.end).includes("\n") && text.slice(nextSeg.start, nextSeg.end).trimStart().startsWith("`")
    );
    const canUnclose = seg.end === text.length || pendingBacktickFence;
    const raw = text.slice(seg.start, seg.end);
    const len = raw.length;
    const lastCloseParen = raw.lastIndexOf(")");
    const lastCloseAngle = raw.lastIndexOf(">");
    const ranges = [];
    const stack = [];
    let i = 0;
    while (i < len) {
      const lb = lineBreakLength(raw, i);
      if (lb > 0) {
        if (isBlankLineAt(raw, i, lb)) stack.length = 0;
        i += lb;
        continue;
      }
      const ch = raw[i];
      if (ch === "\\") {
        if (i + 1 >= len) {
          if (canUnclose) noteUnclosed(seg.start + i);
          break;
        }
        if (raw[i + 1] === "\r" || raw[i + 1] === "\n") i += 1;
        else i += 2;
        continue;
      }
      if (ch === "`") {
        let q = i + 1;
        while (q < len && raw[q] === "`") q += 1;
        const tickLen = q - i;
        const closed = findClosingBackticks(raw, q, tickLen);
        if (closed.status === "closed") {
          ranges.push({ start: seg.start + i, end: seg.start + closed.end, inlineCode: true });
          i = closed.end;
          continue;
        }
        if (closed.status === "unclosed" && canUnclose) {
          const firstActive = stack.find((entry) => entry.active);
          noteUnclosed(seg.start + (firstActive ? firstActive.start : i));
        }
        i = q;
        continue;
      }
      if (ch === "<") {
        const firstActive = canUnclose ? stack.find((entry) => entry.active) : null;
        const candidateUnclosed = seg.start + (firstActive ? firstActive.start : i);
        const canClose = i < lastCloseAngle;
        const needsUnclosedCheck = canUnclose && (unclosedStart === null || candidateUnclosed < unclosedStart);
        if (canClose || needsUnclosedCheck) {
          const angle = scanAngleInline(raw, i, canUnclose);
          if (angle.status === "closed") {
            ranges.push({ start: seg.start + i, end: seg.start + angle.end, angleInline: true });
            i = angle.end;
            continue;
          }
          if (angle.status === "unclosed" && canUnclose) {
            noteUnclosed(candidateUnclosed);
          }
        }
        i += 1;
        continue;
      }
      if (ch === "[") {
        const isImage = i > 0 && raw[i - 1] === "!" && !isEscaped(raw, i - 1);
        stack.push({ start: isImage ? i - 1 : i, isImage, active: true });
        i += 1;
        continue;
      }
      if (ch === "]") {
        const opener = stack.pop();
        if (!opener || !opener.active) {
          i += 1;
          continue;
        }
        if (i + 1 >= len) {
          if (canUnclose) noteUnclosed(seg.start + opener.start);
          i += 1;
          continue;
        }
        if (raw[i + 1] === "(") {
          const canComplete = i + 1 < lastCloseParen;
          const needsUnclosedCheck = canUnclose && (unclosedStart === null || seg.start + opener.start < unclosedStart);
          if (canComplete || needsUnclosedCheck) {
            const parsed = parseLinkParen(raw, i + 1);
            if (parsed.status === "complete") {
              const absStart = seg.start + opener.start;
              const absEnd = seg.start + parsed.end;
              while (ranges.length && ranges[ranges.length - 1].start >= absStart) {
                ranges.pop();
              }
              ranges.push({ start: absStart, end: absEnd, link: true });
              if (!opener.isImage) {
                for (const entry of stack) {
                  if (!entry.isImage) entry.active = false;
                }
              }
              i = parsed.end;
              continue;
            }
            if (parsed.status === "unclosed" && canUnclose) {
              noteUnclosed(seg.start + opener.start);
            }
          }
        }
        i += 1;
        continue;
      }
      i += 1;
    }
    if (canUnclose) {
      for (const entry of stack) {
        if (entry.active) {
          noteUnclosed(seg.start + entry.start);
          break;
        }
      }
    }
    let cursor = seg.start;
    for (const range of ranges) {
      pushPlainWithBareUrls(pieces, text, cursor, range.start);
      pieces.push({
        text: text.slice(range.start, range.end),
        start: range.start,
        end: range.end,
        skip: true,
        inlineCode: !!range.inlineCode,
        link: !!range.link,
        angleInline: !!range.angleInline
      });
      cursor = range.end;
    }
    pushPlainWithBareUrls(pieces, text, cursor, seg.end);
  }
  let limit = unclosedStart === null ? text.length : unclosedStart;
  if (limit > 0) {
    for (const piece of pieces) {
      if (piece.start >= limit) break;
      if (piece.end >= limit) {
        if (!piece.skip || piece.url) {
          const head = piece.text.slice(0, limit - piece.start);
          const unclosedUrl = UNCLOSED_URL_RE.exec(head);
          if (unclosedUrl) limit = Math.min(limit, piece.start + unclosedUrl.index);
        }
        break;
      }
    }
  }
  return { pieces, limit };
}
function createPieceSlicer(pieces) {
  let index = 0;
  let offset = 0;
  return (start, end) => {
    const result = [];
    while (index < pieces.length && offset + pieces[index].text.length <= start) {
      offset += pieces[index].text.length;
      index += 1;
    }
    let i = index;
    let pos = offset;
    while (i < pieces.length && pos < end) {
      const piece = pieces[i];
      const pieceEnd = pos + piece.text.length;
      const from = Math.max(start, pos) - pos;
      const to = Math.min(end, pieceEnd) - pos;
      if (to > from) result.push({ text: piece.text.slice(from, to), skip: piece.skip });
      if (pieceEnd <= end) {
        pos = pieceEnd;
        i += 1;
      } else {
        break;
      }
    }
    index = i;
    offset = pos;
    return result;
  };
}
function endsWithAbbreviation(text) {
  return /\b(?:Dr\.|Mr\.|Mrs\.|Ms\.|e\.g\.|i\.e\.|etc\.|vs\.|v?\d+(?:\.\d+)+\.?)$/i.test(text.trimEnd());
}
function sentenceUnits(text) {
  const units = [];
  let last = 0;
  for (const match of text.matchAll(/\n+|[。！？]|[.!?](?:[ \t]+|(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]))/gu)) {
    if (match[0][0] === "." && endsWithAbbreviation(text.slice(last, match.index + 1))) continue;
    const end = match.index + match[0].length;
    units.push(text.slice(last, end));
    last = end;
  }
  if (last < text.length) units.push(text.slice(last));
  return units;
}
function splitLong(text) {
  const parts = [];
  while (text.length > MAX_CHARS) {
    const prefix = text.slice(0, MAX_CHARS);
    const boundaries = [...prefix.matchAll(/(?:[。！？.!?]\s+|\n+|\s+)/g)].filter((match) => !endsWithAbbreviation(prefix.slice(0, match.index + match[0].length)));
    const boundary = boundaries.at(-1);
    let end = boundary && boundary.index > MAX_CHARS / 2 ? boundary.index + boundary[0].length : MAX_CHARS;
    if (/[\uD800-\uDBFF]/.test(text[end - 1])) end -= 1;
    parts.push(text.slice(0, end));
    text = text.slice(end);
  }
  if (text) parts.push(text);
  return parts;
}
function splitParagraphs(text) {
  const parts = [];
  const re = /(\r?\n[ \t]*\r?\n)/g;
  let last = 0;
  let match;
  while ((match = re.exec(text)) !== null) {
    parts.push({ body: text.slice(last, match.index), sep: match[1] });
    last = match.index + match[1].length;
  }
  parts.push({ body: text.slice(last), sep: "" });
  return parts;
}
function translationPieces(source, lang) {
  const { pieces: allPieces } = analyzeMarkdownSegments(source);
  const masked = allPieces.map((piece) => piece.skip ? " ".repeat(piece.text.length) : piece.text).join("");
  const sliceRange = createPieceSlicer(allPieces);
  let offset = 0;
  return splitParagraphs(masked).flatMap(({ body, sep }) => {
    const groups = [];
    for (const unit of sentenceUnits(body)) {
      const skip = unit.trim() ? isTargetLanguage(unit, lang, { proseOnly: true }) : groups.at(-1)?.skip ?? true;
      for (const piece of sliceRange(offset, offset + unit.length)) {
        const last = groups.at(-1);
        const preserve = skip || piece.skip;
        if (last && last.skip === preserve) last.text += piece.text;
        else groups.push({ text: piece.text, skip: preserve });
      }
      offset += unit.length;
    }
    const separator = source.slice(offset, offset + sep.length);
    offset += sep.length;
    const expanded = groups.flatMap(({ text, skip }) => {
      if (skip) return [{ text, skip }];
      return splitLong(text).flatMap((text2) => {
        const body2 = text2.trim();
        if (!body2) return [{ text: text2, skip: true }];
        const start = text2.indexOf(body2);
        return [
          { text: text2.slice(0, start), skip: true },
          { text: body2, skip: false },
          { text: text2.slice(start + body2.length), skip: true }
        ].filter((item) => item.text);
      });
    });
    return [...expanded, { text: separator, skip: true }];
  });
}

// plugins/kct-src/src/model/language.js
var TARGET_LANGUAGES = ["zh", "en", "ja", "ko", "es", "fr", "de", "ru"];
var AUTO = "__auto__";
var LANGUAGE_LABELS = {
  zh: "简体中文",
  en: "English",
  ja: "日本語",
  ko: "한국어",
  es: "Español",
  fr: "Français",
  de: "Deutsch",
  ru: "Русский"
};
function isTargetLanguage(text, lang, { proseOnly = false } = {}) {
  const prose = proseOnly ? text : analyzeMarkdownSegments(text).pieces.filter((piece) => !piece.skip).map((piece) => piece.text).join("");
  const letters = prose.match(new RegExp("\\p{L}", "gu")) || [];
  if (!letters.length) return true;
  const count = (pattern) => (prose.match(pattern) || []).length;
  const han = count(new RegExp("\\p{Script=Han}", "gu"));
  const kana = count(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu);
  const hangul = count(new RegExp("\\p{Script=Hangul}", "gu"));
  const cyrillic = count(new RegExp("\\p{Script=Cyrillic}", "gu"));
  const latinWords = count(new RegExp("\\p{Script=Latin}+(?:['’-]\\p{Script=Latin}+)*", "gu"));
  if (lang === "zh") {
    const foreign = letters.length - han - count(new RegExp("\\p{Script=Latin}", "gu"));
    return han > 0 && foreign === 0 && latinWords <= Math.max(1, Math.floor(han / 4));
  }
  if (lang === "ja") return kana > 0 && !hangul && !cyrillic && (han + kana) / letters.length >= 0.5;
  if (lang === "ko") return hangul > 0 && !kana && !cyrillic && (han + hangul) / letters.length >= 0.5;
  const commonWords = {
    en: "the this that these those is are was were be been being and or but with without for from into of to in on at by as it its we our you your i my can could will would should have has had not do does did let first then need check",
    es: "el la los las un una unos unas es son está están ser estar y o pero con sin para por del de al en como este esta estos estas que se su sus nosotros nuestro podemos puede debe hay primero luego verificar",
    fr: "le la les un une des est sont être et ou mais avec sans pour par du de au aux en dans sur ce cette ces qui que nous notre vous votre peut faut pas ne puis vérifier",
    de: "der die das ein eine eines ist sind war waren sein und oder aber mit ohne für von zu zum zur den dem des im in auf aus als diese dieser dieses wir unser können kann muss nicht dann prüfen",
    ru: "это этот эта эти для при или как что чтобы который которая которые мы вы они его её их не нет есть будет будут нужно можно сначала затем проверить"
  };
  if (!commonWords[lang] || han || kana || hangul || (lang === "ru" ? cyrillic / letters.length < 0.8 || /[іїєґў]/iu.test(prose) : cyrillic)) return false;
  const words = prose.toLowerCase().match(new RegExp("\\p{L}+", "gu")) || [];
  const scores = Object.entries(commonWords).map(([language, vocabulary]) => {
    const known = new Set(vocabulary.split(" "));
    return [language, words.filter((word) => known.has(word)).length];
  }).sort((a, b) => b[1] - a[1]);
  return scores[0][0] === lang && scores[0][1] >= 2 && scores[0][1] >= words.length * 0.15 && scores[0][1] - scores[1][1] >= 2;
}
function targetFor(provider, lang) {
  if (provider === "google") return lang === "zh" ? "zh-CN" : lang;
  return lang === "zh" ? "zh-Hans" : lang;
}
function resolveTarget(settings) {
  if (settings.targetLanguage !== AUTO && TARGET_LANGUAGES.includes(settings.targetLanguage)) {
    return settings.targetLanguage;
  }
  const locale = (typeof navigator !== "undefined" ? navigator.language : "") || document.documentElement.lang || "en";
  const base = String(locale).split("-")[0].toLowerCase();
  return TARGET_LANGUAGES.includes(base) ? base : "en";
}

// plugins/kct-src/src/state/settings.js
var SETTINGS_KEY = "settings.v1";
var PROVIDERS = ["bing", "google", "custom"];
var CREDENTIAL = "translator";
var PROVIDER_LABELS = { bing: "Bing 翻译", google: "Google 翻译", custom: "自定义服务" };
var DEFAULTS = {
  targetLanguage: AUTO,
  provider: "bing",
  autoTranslate: true,
  customEndpoint: "",
  customModel: "",
  useCredential: true
};
function translationSignature(settings) {
  const provider = settings.provider;
  const scope = provider === "custom" ? `${String(settings.customEndpoint || "").trim()}\0${String(settings.customModel || "").trim()}` : "";
  return `${provider}\0${resolveTarget(settings)}\0${scope}`;
}
function messageOf(error) {
  const text = String(error?.message || error || "");
  return text.length > 200 ? text.slice(0, 200) + "…" : text;
}

// plugins/kct-src/src/services/providers.js
var LOCAL_ENDPOINT_HOSTS = /* @__PURE__ */ new Set(["127.0.0.1", "[::1]", "localhost"]);
async function translateGoogle(ctx, text, lang) {
  const url = new URL("https://translate.googleapis.com/translate_a/single");
  url.searchParams.set("client", "gtx");
  url.searchParams.set("sl", "auto");
  url.searchParams.set("tl", targetFor("google", lang));
  url.searchParams.set("dt", "t");
  const response = await request(ctx, url.href, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ q: text }).toString()
  });
  const first = Array.isArray(response) ? response[0] : null;
  if (!Array.isArray(first) || first.length === 0) throw new Error("google bad shape");
  return [first.map((segment) => Array.isArray(segment) && typeof segment[0] === "string" ? segment[0] : "").join("")];
}
async function translateBing(ctx, texts, lang) {
  const url = new URL("https://edge.microsoft.com/translate/translatetext");
  url.searchParams.set("to", targetFor("bing", lang));
  url.searchParams.set("isEnterpriseClient", "false");
  const payload = await request(ctx, url.href, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(texts)
  });
  if (!Array.isArray(payload) || payload.length !== texts.length) throw new Error("bing bad shape");
  return payload.map((item) => {
    const translated = item?.translations?.[0]?.text;
    return typeof translated === "string" && translated.trim() ? translated : null;
  });
}
async function translateCustom(ctx, texts, lang, settings) {
  const numbered = texts.length > 1;
  const text = numbered ? texts.map((item, i) => `${i + 1}. ${item}`).join("\n") : texts[0];
  const endpoint = customEndpoint(settings);
  if (!endpoint) throw new Error("自定义端点未设置");
  const headers = { "content-type": "application/json" };
  const init = {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: settings.customModel || void 0,
      messages: [
        {
          role: "system",
          content: `You are a translation engine. Translate the user's text into ${lang}. Preserve line breaks, Markdown and code exactly. Output only the translation.` + (numbered ? " Keep each numbered item and its number, starting each item on a new line." : "")
        },
        { role: "user", content: text }
      ],
      temperature: 0
    })
  };
  if (settings.useCredential) {
    init.credential = "translator";
    init.credentialHeader = "Authorization";
    init.credentialPrefix = "Bearer ";
  }
  const payload = await request(ctx, endpoint, init);
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || content === "") throw new Error("custom bad shape");
  if (!numbered) return [content];
  const lines = [...content.matchAll(/^(\d+)\.[ \t]+/gm)];
  if (lines.length !== texts.length || content.slice(0, lines[0]?.index).trim() || lines.some((line, i) => Number(line[1]) !== i + 1)) return texts.map(() => null);
  const results = lines.map((line, i) => content.slice(line.index + line[0].length, lines[i + 1]?.index ?? content.length).trim());
  return results.every(Boolean) ? results : texts.map(() => null);
}
function customEndpoint(settings) {
  const raw = String(settings.customEndpoint || "").trim();
  if (!raw) return "";
  let url;
  try {
    url = new URL(raw);
  } catch {
    return "";
  }
  if (url.username || url.password || url.hash) return "";
  if (url.protocol === "https:") return url.href;
  if (url.protocol === "http:" && LOCAL_ENDPOINT_HOSTS.has(url.hostname)) return url.href;
  return "";
}
async function request(ctx, url, init) {
  let response;
  try {
    response = await ctx.net.fetch(url, init);
  } catch (error) {
    throw Object.assign(new Error(messageOf(error) || "网络请求失败"), {
      status: Number(error?.status) || 0,
      cause: error
    });
  }
  if (response.status < 200 || response.status >= 300) {
    const error = Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
    const retryAfter = response.headers?.["retry-after"] ?? response.headers?.["Retry-After"];
    if (retryAfter) {
      const seconds = Number(retryAfter);
      error.retryAfterMs = Number.isFinite(seconds) ? seconds * 1e3 : Math.max(0, Date.parse(retryAfter) - Date.now());
    }
    if (response.status === 429 && !Number.isFinite(error.retryAfterMs)) error.retryAfterMs = 6e4;
    throw error;
  }
  try {
    return JSON.parse(response.body);
  } catch {
    throw Object.assign(new Error("响应不是 JSON"), { status: 0 });
  }
}
function describeDestination(settings) {
  const endpoint = settings.provider === "custom" ? customEndpoint(settings) : settings.provider === "google" ? "https://translate.googleapis.com/translate_a/single" : "https://edge.microsoft.com/translate/translatetext";
  if (!endpoint) return "尚未配置自定义端点，翻译已暂停。";
  const address = new URL(endpoint);
  const local = LOCAL_ENDPOINT_HOSTS.has(address.hostname);
  const query = address.search ? "（含已配置的查询参数）" : "";
  return `${local ? "本机服务" : "外发至"} ${address.origin}${address.pathname}${query} · 仅发送需要翻译的思考文本，代码和链接保留在本机。`;
}
function errorBrief(error) {
  const status = Number(error?.status) || 0;
  const text = String(error?.message || error || "").trim();
  if (error?.code === "CODE_VALIDATION" || /代码校验失败/.test(text)) return "代码校验失败";
  if (status === 429) return "请求过多";
  if (status === 401 || status === 403 || status === 423 || /凭据|密钥/.test(text)) return "无权限或凭据被拒绝";
  if (status >= 500) return `服务返回 ${status}`;
  if (status >= 400) return `HTTP ${status}`;
  if (/无法解析|no such host|lookup|dns/i.test(text)) return "DNS 解析失败";
  if (/proxy|代理|tunnel|connect/i.test(text)) return "连接失败";
  if (/超时|timeout|deadline/i.test(text)) return "请求超时";
  if (!text) return "网络请求失败";
  return text.length > 24 ? `${text.slice(0, 24)}…` : text;
}

// plugins/kct-src/src/services/engine.js
var BATCH_CHARS = 4e3;
var CONCURRENCY = 3;
async function createEngine(ctx) {
  const settings = { ...DEFAULTS };
  async function loadSettings() {
    const stored = await ctx.storage.get(SETTINGS_KEY).catch(() => void 0);
    const merged = { ...DEFAULTS, ...stored && typeof stored === "object" ? stored : {} };
    if (merged.targetLanguage !== AUTO && !TARGET_LANGUAGES.includes(merged.targetLanguage)) {
      merged.targetLanguage = AUTO;
    }
    if (!PROVIDERS.includes(merged.provider)) merged.provider = "bing";
    settings.targetLanguage = merged.targetLanguage;
    settings.provider = merged.provider;
    settings.autoTranslate = merged.autoTranslate !== false;
    settings.customEndpoint = typeof merged.customEndpoint === "string" ? merged.customEndpoint : "";
    settings.customModel = typeof merged.customModel === "string" ? merged.customModel : "";
    settings.useCredential = merged.useCredential !== false;
    return settings;
  }
  const store = createCacheStore(ctx);
  await loadSettings();
  await store.load().catch(() => {
  });
  const queue = [];
  let active = 0;
  let cooldownUntil = 0;
  const inflight = /* @__PURE__ */ new Map();
  function slotLive(slot) {
    let live = false;
    for (const isValid of slot.lives) {
      if (isValid()) live = true;
      else slot.lives.delete(isValid);
    }
    return live;
  }
  function settleSlot(slot, text, error) {
    if (slot.done) return;
    slot.done = true;
    slot.text = text;
    slot.error = error;
    if (inflight.get(slot.key) === slot) inflight.delete(slot.key);
    const waiters = slot.waiters;
    slot.waiters = [];
    for (const waiter of waiters) waiter();
  }
  function snapshotSettings() {
    return {
      provider: settings.provider,
      customEndpoint: settings.customEndpoint,
      customModel: settings.customModel,
      useCredential: settings.useCredential
    };
  }
  function pump() {
    while (active < CONCURRENCY && queue.length) {
      const job = queue.shift();
      if (!job.slots.some(slotLive)) {
        job.cancel();
        continue;
      }
      if (Date.now() < cooldownUntil) {
        queue.unshift(job);
        setTimeout(pump, cooldownUntil - Date.now());
        return;
      }
      for (const slot of job.slots) slot.started = true;
      active += 1;
      void execute(job).catch((error) => job.reject(error)).finally(() => {
        active -= 1;
        pump();
      });
    }
  }
  async function execute(job) {
    let attempt = 0;
    for (; ; ) {
      try {
        const results = await callProvider(job);
        job.resolve(results);
        return;
      } catch (error) {
        const status = Number(error?.status) || 0;
        if (status === 429) {
          cooldownUntil = Date.now() + (Number(error.retryAfterMs) || 6e4);
        }
        const retryable = status === 429 || status >= 500 || status === 0;
        if (retryable && attempt < 2) {
          attempt += 1;
          await new Promise((resolve) => setTimeout(resolve, 1e3 * 2 ** (attempt - 1) * (0.8 + Math.random() * 0.4)));
          if (!job.slots.some(slotLive)) {
            job.cancel();
            return;
          }
          continue;
        }
        job.reject(error);
        return;
      }
    }
  }
  function callProvider(job) {
    const snapshot = job.snapshot;
    if (snapshot.provider === "google") return translateGoogle(ctx, job.texts[0], job.lang);
    if (snapshot.provider === "bing") return translateBing(ctx, job.texts, job.lang);
    return translateCustom(ctx, job.texts, job.lang, snapshot);
  }
  async function translate(source, lang, onProgress, valid) {
    const snapshot = snapshotSettings();
    const generation = store.generation;
    const provider = snapshot.provider;
    const scope = provider === "custom" ? `${snapshot.customEndpoint}\0${snapshot.customModel}` : "";
    const prefix = hashKey(`${provider}\0${lang}\0${scope ? scope + "\0" : ""}`);
    const sharePrefix = hashKey(
      `${provider}\0${lang}\0${provider === "custom" ? `${scope}\0${snapshot.useCredential}\0` : ""}`
    );
    const pieces = translationPieces(source, lang);
    const out = pieces.map((piece) => piece.text);
    const missing = [];
    let completed = 0;
    let firstError = null;
    const total = pieces.filter((piece) => !piece.skip).length;
    for (const [i, piece] of pieces.entries()) {
      if (piece.skip) continue;
      const key = `${prefix}:${hashKey(piece.text)}`;
      const value = store.get(key);
      const hit = typeof value === "string" ? value : await value;
      if (hit && codeMatches(piece.text, hit)) {
        out[i] = hit;
        completed += 1;
        continue;
      }
      missing.push({ index: i, text: piece.text, key });
    }
    if (completed) onProgress(preserveFencedCode(source, out.join("")), completed, total);
    for (const item of missing) {
      const shareKey = `${generation}\0${sharePrefix}:${hashKey(item.text)}`;
      const existing = inflight.get(shareKey);
      if (existing && (existing.started || slotLive(existing))) {
        existing.lives.add(valid);
        item.slot = existing;
      } else {
        const slot = { key: shareKey, lives: /* @__PURE__ */ new Set([valid]), waiters: [], started: false, done: false, text: "", error: null };
        inflight.set(shareKey, slot);
        item.slot = slot;
        item.fresh = true;
      }
    }
    let pending = missing.length;
    function applyItem(item, translated) {
      if (!codeMatches(item.text, translated)) {
        settle(item, codeValidationError());
        return false;
      }
      out[item.index] = translated;
      if (generation === store.generation) store.remember(item.key, translated);
      return true;
    }
    function settle(item, error) {
      if (item.settled) return;
      item.settled = true;
      pending = Math.max(0, pending - 1);
      if (error) {
        firstError ??= error;
        return;
      }
      if (!valid()) return;
      const done = total - pending;
      completed = done;
      onProgress(preserveFencedCode(source, out.join("")), done, total);
    }
    const awaited = missing.map((item) => new Promise((resolve) => {
      item.slot.waiters.push(() => {
        if (item.slot.error) settle(item, item.slot.error);
        else if (applyItem(item, item.slot.text)) {
          settle(item, null);
        }
        resolve();
      });
    }));
    const batches = [];
    if (provider === "google") {
      for (const item of missing) if (item.fresh) batches.push([item]);
    } else {
      let batch = [];
      let chars = 0;
      const numbering = provider === "custom" ? 4 : 0;
      for (const item of missing) {
        if (!item.fresh) continue;
        if (batch.length && (batch.length >= 8 || chars + item.text.length + numbering > BATCH_CHARS)) {
          batches.push(batch);
          batch = [];
          chars = 0;
        }
        batch.push(item);
        chars += item.text.length + numbering;
      }
      if (batch.length) batches.push(batch);
    }
    const retryAlone = (item) => {
      queue.push({
        snapshot,
        lang,
        texts: [item.text],
        slots: [item.slot],
        resolve: (results) => {
          const text = results?.[0];
          if (typeof text === "string" && text.trim()) settleSlot(item.slot, text, null);
          else settleSlot(item.slot, null, new Error("译文为空，请重试"));
        },
        reject: (error) => settleSlot(item.slot, null, error),
        cancel: () => settleSlot(item.slot, null, new Error("翻译已取消"))
      });
      pump();
    };
    for (const batch of batches) {
      const slots = batch.map((item) => item.slot);
      queue.push({
        snapshot,
        lang,
        texts: batch.map((item) => item.text),
        slots,
        resolve: (results) => {
          const failed = [];
          for (const [i, item] of batch.entries()) {
            const translated = results?.[i];
            if (typeof translated === "string" && translated.trim()) settleSlot(slots[i], translated, null);
            else failed.push(item);
          }
          for (const item of failed) retryAlone(item);
        },
        reject: (error) => {
          for (const slot of slots) settleSlot(slot, null, error);
        },
        cancel: () => {
          for (const slot of slots) settleSlot(slot, null, new Error("翻译已取消"));
        }
      });
    }
    pump();
    await Promise.all(awaited);
    if (firstError) throw firstError;
    const final = out.join("");
    if (!codeMatches(source, final)) throw codeValidationError();
    if (valid()) onProgress(final, total, total);
    return final;
  }
  function dispose() {
    for (const job of queue.splice(0)) job.cancel();
    for (const slot of [...inflight.values()]) settleSlot(slot, null, new Error("翻译已停止"));
    active = 0;
    cooldownUntil = 0;
    store.dispose();
  }
  return { settings, translate, loadSettings, clearCache: store.clear, clearMemoryCache: store.clearMemoryCache, dispose, cacheCount: () => store.count };
}
function hashKey(text) {
  let h1 = 2166136261;
  let h2 = 16777619;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ c, 2246822507) ^ h2 >>> 13;
  }
  return `${text.length.toString(36)}-${(h1 >>> 0).toString(36)}-${(h2 >>> 0).toString(36)}`;
}

// plugins/kct-src/src/styles/translation.css
var translation_default = '[data-ekdp-kct-view="translated"] [data-ekdp-kct-hidden]{display:none!important}\n[data-ekdp-kct-view="original"] .ekdp-kct-translated{display:none!important}\n.ekdp-kct-bar{display:flex;align-items:center;justify-content:flex-end;gap:4px;font:12px/20px var(--font-ui,sans-serif);color:var(--color-text-secondary,var(--color-text-muted,light-dark(#666,#aaa)))}\n.ekdp-kct-bar[hidden]{display:none}\n.ekdp-kct-btn{font:inherit;color:inherit;background:transparent;border:0;border-radius:4px;padding:0 5px;cursor:pointer;white-space:nowrap}\n.ekdp-kct-btn:hover{color:var(--color-text,light-dark(#222,#eee));background:var(--color-hover,rgba(128,128,128,.1))}\n.ekdp-kct-btn:focus-visible{outline:2px solid var(--blue,#4385ef);outline-offset:2px}\n.ekdp-kct-btn:disabled{cursor:default}\n.ekdp-kct-status{color:var(--color-text-secondary,var(--color-text-muted,light-dark(#666,#aaa)));font-size:11px}\n.ekdp-kct-status:empty{display:none}\n.ekdp-kct-status[data-state="error"]{color:var(--color-danger,var(--red,light-dark(#b42318,#f97066)))}\n:where(.ekdp-kct-translated){font:var(--text-base,13px)/var(--leading-normal,1.5) var(--font-ui,sans-serif);font-weight:var(--weight-regular,400);color:var(--color-text-muted,var(--color-text-secondary,light-dark(#666,#aaa)));margin:0;padding:6px 0 0}\n.ekdp-kct-translated{white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;user-select:text}\n.ekdp-kct-panel{position:fixed;z-index:2147483000;gap:10px;box-sizing:border-box;padding:12px 14px;\n  box-shadow:var(--ekdp-shadow-md);font-size:12px;text-align:left}\n.ekdp-kct-panel-head{display:flex;align-items:center;justify-content:space-between;gap:12px}\n.ekdp-kct-panel-head strong{font-size:13px;font-weight:600}\n.ekdp-kct-field{display:flex;flex-direction:column;gap:4px}\n.ekdp-kct-field>span{color:var(--color-text-secondary,var(--ink-muted,light-dark(#666,#aaa)));font-size:11px}\n.ekdp-kct-input{width:100%;box-sizing:border-box;font:inherit;color:inherit;background:var(--surface-sunken,light-dark(#f3f5f8,#26272b));border:1px solid var(--color-line,var(--line,light-dark(rgba(0,0,0,.14),rgba(255,255,255,.16))));border-radius:6px;padding:4px 6px}\n.ekdp-kct-input:focus-visible{outline:2px solid var(--blue,#4385ef);outline-offset:1px}\n.ekdp-kct-check{display:flex;align-items:center;gap:6px;font-size:12px;cursor:pointer}\n.ekdp-kct-check input{margin:0}\n.ekdp-kct-note{margin:0;color:var(--color-text-secondary,var(--ink-muted,light-dark(#666,#aaa)));font-size:11px;line-height:1.5;overflow-wrap:anywhere}\n.ekdp-kct-note:empty{display:none}\n.ekdp-kct-panel-actions{display:flex;align-items:center;gap:8px}\n.ekdp-kct-custom{display:flex;flex-direction:column;gap:10px}\n.ekdp-kct-stats{opacity:.85}\n\n.ekdp-kct-bar{flex-wrap:wrap}\n.ekdp-kct-destination{font-size:11px;min-width:0;overflow-wrap:anywhere}\n.ekdp-kct-destination[hidden]{display:none}\n.ekdp-kct-copy[hidden]{display:none}\n.ekdp-kct-copy[data-state="copied"]{color:var(--color-success,var(--green,light-dark(#067647,#6ce9a6)))}\n.ekdp-kct-copy[data-state="error"]{color:var(--color-danger,var(--red,light-dark(#b42318,#f97066)))}\n.ekdp-kct-copy-note{flex-basis:100%;text-align:right;font-size:11px;line-height:1.4;color:var(--color-danger,var(--red,light-dark(#b42318,#f97066)));min-width:0;max-width:100%;overflow-wrap:anywhere}\n.ekdp-kct-copy-note[hidden],.ekdp-kct-copy-note:empty{display:none}\n@media (max-width:480px){.ekdp-kct-bar{row-gap:2px}.ekdp-kct-copy-note{text-align:left}}\n@media (prefers-reduced-motion:reduce){.ekdp-kct-copy,.ekdp-kct-copy-note{transition:none;animation:none}}\n';

// plugins/kct-src/src/model/stream.js
var STREAM_DEBOUNCE_MS = 700;
var STREAM_MAX_WAIT_MS = 3e3;
function hasSafePrefixBoundary(baseSource, source) {
  const boundary = baseSource.length;
  if (!boundary || boundary >= source.length || !source.startsWith(baseSource)) return false;
  const { pieces } = analyzeMarkdownSegments(source);
  for (const piece of pieces) {
    if (piece.skip && piece.start < boundary && piece.end > boundary) return false;
  }
  const combinedFences = [...fencedTexts(baseSource), ...fencedTexts(source.slice(boundary))];
  const fullFences = pieces.filter((piece) => piece.fenced).map((piece) => piece.text);
  return combinedFences.length === fullFences.length && fullFences.every((text, i) => text === combinedFences[i]);
}
function closedStreamPrefix(text, analyzed = analyzeMarkdownSegments(text)) {
  return analyzed.limit;
}
function stableStreamSource(text, waited = false) {
  const analyzed = analyzeMarkdownSegments(text);
  const limit = closedStreamPrefix(text, analyzed);
  if (!limit) return "";
  const safe = text.slice(0, limit);
  const pieces = limit === text.length ? analyzed.pieces : analyzeMarkdownSegments(safe).pieces;
  const masked = pieces.map((piece) => piece.skip ? " ".repeat(piece.text.length) : piece.text).join("");
  const scan = limit < text.length ? `${masked}x` : masked;
  const paragraphs = splitParagraphs(scan);
  let end = paragraphs.slice(0, -1).reduce((length, part) => length + part.body.length + part.sep.length, 0);
  const tail = scan.slice(end);
  if (masked.length - end >= MAX_CHARS || waited) {
    end += sentenceUnits(tail).slice(0, -1).reduce((length, unit) => length + unit.length, 0);
  }
  return safe.slice(0, Math.min(end, limit));
}

// plugins/kct-src/src/state/blocks.js
function createBlockScheduler(engine, { translationBody: translationBody2, readSource: readSource2, render: render2, setView: setView2 }) {
  function monotonicNow() {
    return typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now();
  }
  function clearTimer(state) {
    if (state.timer) {
      clearTimeout(state.timer);
      state.timer = 0;
    }
    state.timerDue = 0;
    state.timerForce = false;
  }
  function armTimer(state, delayMs, force) {
    const due = monotonicNow() + delayMs;
    if (state.timer) {
      if (state.timerDue <= due) {
        if (force) state.timerForce = true;
        return;
      }
      clearTimer(state);
    }
    state.timerDue = due;
    state.timerForce = Boolean(force);
    state.timer = window.setTimeout(() => {
      const runForce = state.timerForce;
      state.timer = 0;
      state.timerDue = 0;
      state.timerForce = false;
      void maybeRun(state, runForce);
    }, delayMs);
  }
  function scheduleStreamWait(state, fullSource, currentSource, signature, force) {
    if (!state.info.streaming || !state.info.open || !state.block.isConnected) return;
    if (state.enhanced) return;
    const waitedSource = stableStreamSource(fullSource, true);
    if (waitedSource.length <= currentSource.length || !waitedSource.trim()) return;
    if (waitedSource === state.source && state.rendered) return;
    if (!force && state.failedSource && waitedSource === state.failedSource && signature === state.failedSignature) {
      return;
    }
    const elapsed = state.streamSince > 0 ? Date.now() - state.streamSince : 0;
    const remaining = Math.max(20, STREAM_MAX_WAIT_MS - elapsed);
    armTimer(state, remaining, false);
  }
  function schedule(state, force) {
    if (!state.info.open) {
      cancel(state);
      return;
    }
    if (state.info.streaming) {
      if (force) {
        clearTimer(state);
        void maybeRun(state, true);
        return;
      }
      if (!state.streamSince) state.streamSince = Date.now();
      armTimer(state, STREAM_DEBOUNCE_MS, false);
      return;
    }
    state.streamSince = 0;
    clearTimer(state);
    void maybeRun(state, force);
  }
  function cancel(state) {
    state.generation += 1;
    state.running = false;
    clearTimer(state);
    state.streamSince = 0;
  }
  function requestTranslation(state) {
    state.failedSource = "";
    state.failedSignature = "";
    state.cacheCleared = false;
    state.requested = true;
    schedule(state, true);
  }
  function resetTranslation(state) {
    cancel(state);
    state.source = "";
    state.cacheCleared = false;
    state.done = false;
    state.rendered = false;
    state.skipped = false;
    state.translatedSource = "";
    state.translatedPrefix = "";
    state.completedSource = "";
    state.completedPrefix = "";
    state.failedSource = "";
    state.failedSignature = "";
  }
  async function maybeRun(state, force) {
    if (!state.block.isConnected || !state.info.open) return;
    state.bar.hidden = false;
    const body = translationBody2(state.block, state.enhanced);
    if (!body) return;
    if (body !== state.body) {
      resetTranslation(state);
      state.body = body;
      setView2(state, "original");
    }
    if (!state.bar.isConnected) {
      const head = state.enhanced ? state.block.querySelector("summary") : state.block.querySelector("button.think-head");
      if (head) head.after(state.bar);
      else state.block.prepend(state.bar);
    }
    const source = readSource2(state);
    if (state.cacheCleared && source === state.source && !force) return;
    state.cacheCleared = false;
    if (state.skipped && source !== state.source) {
      state.skipped = false;
      state.done = false;
      setView2(state, "original");
    }
    if (state.rendered && source.startsWith(state.translatedSource)) {
      render2(state, state.translatedPrefix + source.slice(state.translatedSource.length));
    } else if (state.rendered) {
      state.rendered = false;
      state.translatedSource = "";
      state.translatedPrefix = "";
      state.completedSource = "";
      state.completedPrefix = "";
      setView2(state, "original");
    }
    if (source !== state.source && state.done) {
      state.done = false;
      state.rendered = false;
      setView2(state, "original");
      if (state.enhanced && state.requested) state.requested = false;
    } else if (state.done) {
      if (!state.skipped && !state.body.querySelector(".ekdp-kct-translated")) state.done = false;
      setView2(state, state.view);
    }
    const settings = engine.settings;
    if (!state.running && state.info.open && (!state.enhanced && settings.autoTranslate || state.requested || force)) {
      if (!source.trim()) {
        setStatus(state, "ok", "暂无可翻译的思考文本");
        return;
      }
      if (source === state.source && state.done) return;
      if (settings.provider === "custom" && !customEndpoint(settings)) {
        const raw = String(settings.customEndpoint || "").trim();
        setStatus(
          state,
          "error",
          raw ? "端点地址无效" : "请先设置自定义端点",
          raw ? "远程端点必须使用 HTTPS；本机地址可用 http://127.0.0.1、http://[::1] 或 http://localhost。" : "展开思考块工具栏的“设置”，填写自定义服务地址。"
        );
        return;
      }
      await run(state, force);
    }
  }
  async function run(state, force = false) {
    if (state.running) return;
    if (state.enhanced && state.info.streaming) {
      setStatus(state, "loading", "等待思考完成");
      state.running = false;
      state.generation += 1;
      return;
    }
    const fullSource = readSource2(state);
    const settings = engine.settings;
    const lang = resolveTarget(settings);
    const signature = translationSignature(settings);
    let source = fullSource;
    let waited = false;
    if (state.info.streaming) {
      if (!state.streamSince) state.streamSince = Date.now();
      waited = Date.now() - state.streamSince >= STREAM_MAX_WAIT_MS;
      source = stableStreamSource(fullSource, waited);
      if (!source.trim()) {
        if (!waited) scheduleStreamWait(state, fullSource, source, signature, force);
        return;
      }
    }
    if (force) {
      state.failedSource = "";
      state.failedSignature = "";
    } else if (state.failedSource) {
      if (source === state.failedSource && signature === state.failedSignature) {
        if (state.info.streaming && !waited) scheduleStreamWait(state, fullSource, source, signature, false);
        return;
      }
      state.failedSource = "";
      state.failedSignature = "";
    }
    if (translationPieces(fullSource, lang).every((piece) => piece.skip)) {
      render2(state, fullSource);
      if (state.info.streaming && fullSource !== state.source) {
        state.streamSince = Date.now();
      }
      state.source = fullSource;
      state.signature = signature;
      state.done = !state.info.streaming;
      state.failedSource = "";
      state.failedSignature = "";
      setStatus(state, "ok", "已是目标语言或只有需保留的内容");
      return;
    }
    if (source === state.source && state.rendered) {
      if (!state.info.streaming) {
        state.done = true;
        setStatus(state, "ok", "");
      } else if (!waited) {
        scheduleStreamWait(state, fullSource, source, signature, force);
      }
      return;
    }
    const baseSource = state.completedSource;
    const baseTranslated = state.completedPrefix;
    const incremental = Boolean(baseSource) && state.signature === signature && hasSafePrefixBoundary(baseSource, source);
    const delta = incremental ? source.slice(baseSource.length) : source;
    if (incremental && translationPieces(delta, lang).every((piece) => piece.skip)) {
      const combined = preserveFencedCode(source, baseTranslated + delta);
      state.translatedPrefix = combined;
      state.translatedSource = source;
      state.completedPrefix = combined;
      state.completedSource = source;
      render2(state, combined + fullSource.slice(source.length));
      state.done = fullSource === source && !state.info.streaming;
      if (state.info.streaming && source !== state.source) state.streamSince = Date.now();
      state.source = source;
      state.failedSource = "";
      state.failedSignature = "";
      state.signature = signature;
      setStatus(state, state.done ? "ok" : "loading", state.done ? "" : "后续内容待翻译");
      if (state.info.streaming) scheduleStreamWait(state, fullSource, source, signature, false);
      return;
    }
    const generation = ++state.generation;
    const body = state.body;
    const valid = () => state.generation === generation && state.block.isConnected && body.isConnected && state.info.open && readSource2(state).startsWith(source);
    state.running = true;
    const destination = describeDestination(settings);
    setStatus(state, "loading", "翻译中…", destination);
    try {
      const translated = await engine.translate(delta, lang, (text, done, total) => {
        if (!valid()) return;
        const text2 = readSource2(state);
        if (!text2.startsWith(source)) return;
        const combined = incremental ? preserveFencedCode(source, baseTranslated + text) : text;
        state.translatedPrefix = combined;
        state.translatedSource = source;
        render2(state, combined + text2.slice(source.length), { allowSkip: false });
        setStatus(state, "loading", `翻译中 ${done}/${total}`, destination);
      }, valid);
      if (!valid()) return;
      const nowSource = readSource2(state);
      if (!nowSource.startsWith(source)) return;
      const finalTranslated = incremental ? baseTranslated + translated : translated;
      if (!codeMatches(source, finalTranslated)) throw new Error("译文的代码校验失败，相关原文已保留。");
      state.translatedPrefix = finalTranslated;
      state.translatedSource = source;
      state.completedPrefix = finalTranslated;
      state.completedSource = source;
      render2(state, finalTranslated + nowSource.slice(source.length));
      state.done = nowSource === source && !state.info.streaming;
      if (state.info.streaming && source !== state.source) state.streamSince = Date.now();
      state.source = source;
      state.failedSource = "";
      state.failedSignature = "";
      state.signature = signature;
      setStatus(state, state.done ? "ok" : "loading", state.done ? "" : "后续内容待翻译");
    } catch (error) {
      if (!valid()) return;
      state.failedSource = source;
      state.failedSignature = signature;
      if (state.skipped) {
        state.skipped = false;
        setView2(state, state.rendered ? state.view : "original");
      }
      const brief = errorBrief(error);
      state.openCredentialSettings = /凭据|密钥/.test(brief);
      const guidance = state.openCredentialSettings ? "打开设置检查密钥或解锁凭据库。" : Number(error?.status) === 429 ? "请等待服务限流解除后重试。" : "点击重试，原文可随时查看。";
      setStatus(state, "error", `${state.openCredentialSettings ? "检查设置" : "重试"} · ${brief}`, `${messageOf(error)} ${guidance}`);
    } finally {
      if (state.generation === generation) {
        state.running = false;
        const currentFull = readSource2(state);
        if (!valid() || currentFull !== fullSource) {
          schedule(state, false);
        } else if (state.info.streaming && state.block.isConnected && state.info.open) {
          const unlocked = stableStreamSource(currentFull, true);
          if (unlocked.length > source.length && !(state.failedSource && state.failedSignature === signature && unlocked === state.failedSource)) {
            scheduleStreamWait(state, currentFull, source, signature, false);
          }
        }
      }
    }
  }
  function setStatus(state, kind, text, title) {
    state.status.dataset.state = kind;
    state.status.textContent = text;
    state.status.title = title ?? "";
    state.status.disabled = kind !== "error";
    if (state.destination) {
      state.destination.textContent = kind === "loading" && title ? title : "";
      state.destination.hidden = !state.destination.textContent;
    }
  }
  function invalidateCachedTranslation(state) {
    const source = readSource2(state);
    resetTranslation(state);
    state.source = source;
    state.cacheCleared = true;
    state.requested = false;
    state.preferOriginal = false;
    state.body.querySelector(".ekdp-kct-translated")?.remove();
    setView2(state, "original");
    setStatus(state, "ok", "");
  }
  return { schedule, cancel, requestTranslation, resetTranslation, setStatus, invalidateCachedTranslation };
}

// plugins/kct-src/src/ui/thinking-block.js
var KCT_DISPOSE_KEY = "__ekdpKctDispose";
var COPY_LABEL = "复制译文";
var COPY_RESET_MS = 2e3;
function decorateThinking(ctx, engine, blocks, popover, scheduler) {
  const { schedule, cancel, requestTranslation } = scheduler;
  return ctx.ui.decorate("thinking", (block, info) => {
    const prevDispose = block[KCT_DISPOSE_KEY];
    if (typeof prevDispose === "function") {
      try {
        prevDispose();
      } catch {
      }
    }
    const enhanced = block.matches("[data-ekdp-thinking]");
    const head = enhanced ? block.querySelector("summary") : block.querySelector("button.think-head");
    const body = translationBody(block, enhanced);
    if (!head || !body) return;
    const root = block.getRootNode();
    if (enhanced) injectStyles(root);
    const bar = document.createElement("div");
    bar.className = "ekdp-kct-bar";
    bar.dataset.ekdpOwned = "1";
    const status = toolbarButton("", "", "ekdp-kct-status");
    status.setAttribute("aria-live", "polite");
    status.disabled = true;
    const copy = toolbarButton(COPY_LABEL, COPY_LABEL, "ekdp-kct-copy");
    copy.hidden = true;
    const toggle = toolbarButton("翻译", "翻译这段思考");
    toggle.setAttribute("aria-pressed", "false");
    const settings = toolbarButton("设置", "翻译设置");
    settings.setAttribute("aria-haspopup", "dialog");
    settings.setAttribute("aria-expanded", "false");
    const destination = document.createElement("span");
    destination.className = "ekdp-kct-destination";
    destination.hidden = true;
    const copyNote = document.createElement("span");
    copyNote.className = "ekdp-kct-copy-note";
    copyNote.setAttribute("role", "status");
    copyNote.setAttribute("aria-live", "polite");
    copyNote.hidden = true;
    bar.append(status, destination, copy, toggle, settings, copyNote);
    head.after(bar);
    const state = {
      block,
      body,
      bar,
      enhanced,
      root,
      status,
      destination,
      copy,
      copyNote,
      toggle,
      info,
      rawTextWrappers: [],
      source: "",
      translatedSource: "",
      translatedPrefix: "",
      completedSource: "",
      completedPrefix: "",
      // 上次失败的原文与配置签名；相同前缀在同配置下不再自动重试，避免 429 时的重试风暴。
      failedSource: "",
      failedSignature: "",
      view: "original",
      rendered: false,
      running: false,
      done: false,
      requested: false,
      preferOriginal: false,
      skipped: false,
      generation: 0,
      timer: 0,
      timerDue: 0,
      timerForce: false,
      streamSince: 0,
      copyTimer: 0,
      copySeq: 0,
      copyFeedback: "",
      disposed: false,
      // 译文是用哪一组设置产生的；设置变化后与之比较以决定是否重译。
      signature: translationSignature(engine.settings)
    };
    blocks.add(state);
    bar.hidden = !info.open;
    copy.addEventListener("click", () => copyTranslation(state));
    toggle.addEventListener("click", () => {
      if (state.rendered) {
        state.preferOriginal = state.view === "translated";
        setView(state, state.view === "original" ? "translated" : "original");
        return;
      }
      if (state.running) return;
      requestTranslation(state);
    });
    status.addEventListener("click", () => {
      if (status.dataset.state !== "error") return;
      if (state.openCredentialSettings) {
        if (ctx.ui.openSettings) void ctx.ui.openSettings("plugins-ekd").catch(() => popover.toggle(settings, enhanced));
        else popover.toggle(settings, enhanced);
      } else requestTranslation(state);
    });
    settings.addEventListener("click", () => popover.toggle(settings, enhanced));
    let disposed = false;
    const dispose = () => {
      if (disposed) return;
      disposed = true;
      state.disposed = true;
      resetCopyFeedback(state, true);
      if (block[KCT_DISPOSE_KEY] === dispose) {
        delete block[KCT_DISPOSE_KEY];
      }
      cancel(state);
      blocks.delete(state);
      revealOriginal(state);
      popover.closeFor(settings);
      if (state.enhanced) removeStyles(state.root);
      bar.remove();
      const node = state.body.querySelector(".ekdp-kct-translated");
      node?.remove();
      state.block.removeAttribute("data-ekdp-kct-view");
    };
    Object.defineProperty(block, KCT_DISPOSE_KEY, {
      value: dispose,
      configurable: true,
      writable: true
    });
    schedule(state, false);
    return {
      update(next) {
        if (disposed) return;
        state.info = next;
        bar.hidden = !next.open;
        if (!next.open) {
          popover.closeFor(settings);
          resetCopyFeedback(state, true);
        }
        syncCopyButton(state);
        schedule(state, false);
      },
      dispose
    };
  }, { includeEnhanced: true });
}
function revealOriginal(state) {
  for (const node of state.body.querySelectorAll("[data-ekdp-kct-hidden]")) node.removeAttribute("data-ekdp-kct-hidden");
  for (const wrapper of state.rawTextWrappers.splice(0)) wrapper.replaceWith(...wrapper.childNodes);
}
function readTranslatedText(state) {
  return state.rendered && !state.skipped && state.copyText?.trim() ? state.copyText : "";
}
function copyErrorHint(state) {
  return state.view === "translated" ? "复制失败，请手动选择译文" : "复制失败，请切到译文后手动选择";
}
function resetCopyFeedback(state, cancelPending = false) {
  if (state.copyTimer) {
    clearTimeout(state.copyTimer);
    state.copyTimer = 0;
  }
  if (cancelPending) state.copySeq = (state.copySeq ?? 0) + 1;
  state.copyFeedback = "";
  if (state.copy) {
    state.copy.textContent = COPY_LABEL;
    state.copy.title = COPY_LABEL;
    state.copy.setAttribute("aria-label", COPY_LABEL);
    delete state.copy.dataset.state;
  }
  if (state.copyNote) {
    state.copyNote.textContent = "";
    state.copyNote.hidden = true;
  }
}
function showCopyResult(state, kind, message = "") {
  if (state.disposed || !state.copy) return;
  if (state.copyTimer) {
    clearTimeout(state.copyTimer);
    state.copyTimer = 0;
  }
  state.copyFeedback = kind;
  state.copy.dataset.state = kind;
  if (kind === "copied") {
    state.copy.textContent = "已复制";
    state.copy.title = "已复制译文";
    state.copy.setAttribute("aria-label", "已复制译文");
    if (state.copyNote) {
      state.copyNote.textContent = "";
      state.copyNote.hidden = true;
    }
    state.copyTimer = setTimeout(() => {
      state.copyTimer = 0;
      if (!state.disposed && state.copyFeedback === "copied") resetCopyFeedback(state);
    }, COPY_RESET_MS);
    return;
  }
  const hint = message || copyErrorHint(state);
  state.copy.textContent = "复制失败";
  state.copy.title = hint;
  state.copy.setAttribute("aria-label", hint);
  if (state.copyNote) {
    state.copyNote.textContent = hint;
    state.copyNote.hidden = false;
  }
}
function syncCopyButton(state) {
  if (!state.copy) return;
  const available = Boolean(readTranslatedText(state));
  state.copy.hidden = !available;
  if (!available) resetCopyFeedback(state, true);
}
async function copyTranslation(state) {
  const text = readTranslatedText(state);
  if (state.disposed || !text) return;
  resetCopyFeedback(state, true);
  const seq = state.copySeq;
  let result = "copied";
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    result = "error";
  }
  if (!state.disposed && seq === state.copySeq && text === readTranslatedText(state)) showCopyResult(state, result);
}
function setView(state, view) {
  const prevView = state.view;
  state.view = view;
  state.block.setAttribute("data-ekdp-kct-view", view);
  if (view === "original") revealOriginal(state);
  else {
    for (const text of [...state.body.childNodes ?? []]) {
      if (text.nodeType !== 3 || !text.textContent?.trim()) continue;
      const wrapper = document.createElement("span");
      text.replaceWith(wrapper);
      wrapper.append(text);
      state.rawTextWrappers.push(wrapper);
    }
    for (const child of state.body.children) {
      if ((child.nodeType == null || child.nodeType === 1) && !owned(child)) child.setAttribute("data-ekdp-kct-hidden", "1");
    }
  }
  state.toggle.textContent = view === "translated" ? "原文" : state.rendered ? "译文" : "翻译";
  state.toggle.title = view === "translated" ? "查看原文" : state.rendered ? "查看译文" : "翻译这段思考";
  state.toggle.setAttribute("aria-label", state.toggle.title);
  state.toggle.setAttribute("aria-pressed", String(view === "translated"));
  state.toggle.hidden = state.skipped;
  if (state.copy) {
    syncCopyButton(state);
    if (prevView !== view && state.copyFeedback === "error") {
      showCopyResult(state, "error", copyErrorHint(state));
    }
  }
}
function render(state, text, { allowSkip = true } = {}) {
  let node = state.body.querySelector(".ekdp-kct-translated");
  if (text === readSource(state)) {
    state.skipped = allowSkip;
    node?.remove();
    state.rendered = false;
    setView(state, "original");
    return;
  }
  state.skipped = false;
  if (!node) {
    const source = state.enhanced ? null : pickSource(state.body);
    node = source?.cloneNode(false) ?? document.createElement(state.enhanced ? "div" : "pre");
    node.removeAttribute("id");
    node.removeAttribute("data-ekdp-kct-hidden");
    node.classList.add("ekdp-kct-translated");
    node.setAttribute("data-ekdp-owned", "1");
    state.body.appendChild(node);
  }
  if (node.textContent !== text) node.textContent = text;
  if (state.copyText !== text) resetCopyFeedback(state, true);
  state.copyText = text;
  state.rendered = true;
  setView(state, state.preferOriginal ? "original" : "translated");
}
function readSource(state) {
  const raw = state.body.getAttribute("data-ekdp-thinking-source");
  if (raw !== null) return raw;
  const source = pickSource(state.body);
  return source ? source.getAttribute("data-ekdp-thinking-source") ?? source.textContent ?? "" : sourceFromBody(state.body);
}
function translationBody(block, enhanced) {
  return enhanced ? block.querySelector("[data-ekdp-thinking-body]") : block.querySelector(".think-body-inner") ?? block.querySelector(".think-body");
}
function toolbarButton(label, title, extra = "") {
  const button = document.createElement("button");
  button.type = "button";
  button.className = extra ? `ekdp-kct-btn ${extra}` : "ekdp-kct-btn";
  button.textContent = label;
  if (title) {
    button.title = title;
    button.setAttribute("aria-label", title);
  }
  return button;
}
function isContentNode(node) {
  if (!node) return false;
  const type = node.nodeType;
  return type == null || type === 1 || type === 3;
}
function pickSource(body) {
  const semantic = body.querySelector("[data-ekdp-thinking-source]");
  if (semantic && !semantic.closest("[data-ekdp-owned]")) return semantic;
  const children = [...body.childNodes ?? body.children].filter(
    (node) => isContentNode(node) && !owned(node) && node.textContent?.trim()
  );
  const sole = children.length === 1 ? children[0] : null;
  return sole?.tagName === "PRE" && !sole.children.length ? sole : null;
}
function sourceFromBody(body) {
  function extract(node) {
    if (!isContentNode(node) || owned(node)) return "";
    if (node.tagName === "BR") return "\n";
    const text = node.textContent || "";
    if (node.tagName === "PRE") {
      let ticks = 2;
      for (const match of text.matchAll(/`+/g)) {
        if (match[0].length > ticks) ticks = match[0].length;
      }
      const fence = "`".repeat(ticks + 1);
      return `

${fence}
${text}
${fence}

`;
    }
    if (node.tagName === "CODE") {
      let ticks = 0;
      for (const match of text.matchAll(/`+/g)) {
        if (match[0].length > ticks) ticks = match[0].length;
      }
      const fence = "`".repeat(ticks + 1);
      return `${fence}${text}${fence}`;
    }
    const children = node.childNodes ?? node.children;
    const content = children?.length ? [...children].map(extract).join("") : text;
    return /^(P|DIV|LI|BLOCKQUOTE)$/.test(node.tagName) && node !== body ? `
${content}
` : content;
  }
  return extract(body);
}
function owned(node) {
  return node.getAttribute?.("data-ekdp-owned") === "1" || node.classList?.contains("ekdp-kct-translated");
}
var injected = /* @__PURE__ */ new WeakMap();
function injectStyles(root) {
  let entry = injected.get(root);
  if (entry?.node.isConnected) {
    entry.count += 1;
    return entry.node;
  }
  const style = (root.ownerDocument ?? root).createElement("style");
  style.setAttribute("data-ekdp-owned", "1");
  entry = { node: style, count: 1 };
  injected.set(root, entry);
  style.textContent = translation_default;
  (root.head ?? root).appendChild(style);
  return style;
}
function removeStyles(root) {
  const entry = injected.get(root);
  if (!entry) return;
  entry.count -= 1;
  if (entry.count === 0) {
    entry.node.remove();
    injected.delete(root);
  }
}
function createThinkingScheduler(engine) {
  return createBlockScheduler(engine, { translationBody, readSource, render, setView });
}

// plugins/kct-src/src/ui/popover.js
function createSettingsPopover(ctx, engine, blocks) {
  let panel = null;
  let anchor = null;
  let singleBlock = false;
  let themeSub;
  function toggle(button, enhanced) {
    if (panel && anchor === button) {
      close();
      return;
    }
    open(button, enhanced);
  }
  function open(button, enhanced) {
    close();
    anchor = button;
    singleBlock = enhanced;
    panel = document.createElement("div");
    panel.className = "ekdp-kct-panel ekdp-p-root ekdp-p-card ekdp-p-col";
    panel.dataset.ekdpOwned = "1";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "思考内容翻译设置");
    anchor.setAttribute("aria-expanded", "true");
    const applyTheme = (theme) => {
      const scheme = theme?.scheme === "dark" ? "dark" : "light";
      panel.dataset.ekdpScheme = scheme;
      panel.dataset.colorScheme = scheme;
    };
    applyTheme(ctx.ui?.theme?.());
    themeSub = ctx.ui?.onThemeChange?.(applyTheme);
    (button.ownerDocument || document).body.appendChild(panel);
    render2();
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
  }
  function close(restoreFocus = false) {
    if (!panel) return;
    themeSub?.dispose?.();
    themeSub = void 0;
    panel.remove();
    panel = null;
    if (anchor?.isConnected) {
      anchor.setAttribute("aria-expanded", "false");
      if (restoreFocus) anchor.focus();
    }
    anchor = null;
    window.removeEventListener("pointerdown", onPointerDown, true);
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("resize", place);
    window.removeEventListener("scroll", place, true);
  }
  function closeFor(button) {
    if (anchor === button) close();
  }
  function refresh() {
    if (panel) render2();
  }
  function dispose() {
    close();
  }
  function onPointerDown(event) {
    if (!panel) return;
    const target = event.composedPath?.()[0] ?? event.target;
    if (panel.contains(target) || anchor?.contains(target)) return;
    close();
  }
  function onKeyDown(event) {
    if (!panel || event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    close(true);
  }
  function place() {
    if (!panel) return;
    if (!anchor?.isConnected) {
      close();
      return;
    }
    const rect = anchor.getBoundingClientRect();
    const width = Math.min(320, Math.max(240, window.innerWidth - 16));
    panel.style.width = `${width}px`;
    panel.style.visibility = "hidden";
    const height = panel.offsetHeight;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    let top = rect.bottom + 6;
    if (top + height > window.innerHeight - 8) {
      top = Math.max(8, rect.top - height - 6);
    }
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
    panel.style.visibility = "visible";
  }
  function render2() {
    if (!panel) return;
    panel.replaceChildren();
    const heading = document.createElement("div");
    heading.className = "ekdp-kct-panel-head";
    const title = document.createElement("strong");
    title.textContent = "翻译设置";
    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.className = "ekdp-kct-btn";
    closeButton.textContent = "关闭";
    closeButton.addEventListener("click", () => close(true));
    heading.append(title, closeButton);
    const note = document.createElement("p");
    note.className = "ekdp-kct-note";
    note.setAttribute("aria-live", "polite");
    async function apply(patch) {
      try {
        const latest = await ctx.storage.get(SETTINGS_KEY);
        const next = { ...engine.settings, ...latest, ...patch };
        delete next.endpointConfirmed;
        if (next.provider === "custom" && patch.customEndpoint) next.endpointConfirmed = true;
        await ctx.storage.set(SETTINGS_KEY, next);
        Object.assign(engine.settings, next);
        window.dispatchEvent(new CustomEvent("ekdp-kct:settings", { detail: { source: "inline" } }));
      } catch (error) {
        note.textContent = `保存失败：${messageOf(error)}`;
      }
    }
    const language = selectControl(
      [[AUTO, "跟随界面语言"], ...TARGET_LANGUAGES.map((code) => [code, LANGUAGE_LABELS[code] ?? code])],
      engine.settings.targetLanguage,
      (value) => void apply({ targetLanguage: value })
    );
    const provider = selectControl(
      PROVIDERS.map((value) => [value, PROVIDER_LABELS[value]]),
      engine.settings.provider,
      (value) => {
        void apply({ provider: value }).then(render2);
      }
    );
    const auto = document.createElement("label");
    auto.className = "ekdp-kct-check";
    const autoInput = document.createElement("input");
    autoInput.type = "checkbox";
    autoInput.className = "ekdp-p-switch";
    autoInput.setAttribute("role", "switch");
    autoInput.checked = engine.settings.autoTranslate !== false;
    autoInput.addEventListener("change", () => void apply({ autoTranslate: autoInput.checked }));
    auto.append(autoInput, document.createTextNode(" 展开后自动翻译"));
    panel.append(heading, field("目标语言", language), field("翻译服务", provider), auto);
    if (engine.settings.provider === "custom") panel.append(customFields(apply));
    const stats = document.createElement("p");
    stats.className = "ekdp-kct-note ekdp-kct-stats";
    const refreshStats = () => {
      stats.textContent = `${singleBlock ? 1 : blocks.size} 个思考块 · 缓存 ${engine.cacheCount()} 段 · ${PROVIDER_LABELS[engine.settings.provider] ?? engine.settings.provider}`;
    };
    refreshStats();
    const clear = document.createElement("button");
    clear.type = "button";
    clear.className = "ekdp-kct-btn";
    clear.textContent = "清除翻译缓存";
    clear.addEventListener("click", async () => {
      clear.disabled = true;
      try {
        await clearTranslationCache(ctx.storage, "inline");
        clear.textContent = "缓存已清除";
        refreshStats();
      } catch (error) {
        stats.textContent = `清除缓存失败：${messageOf(error)}`;
      } finally {
        clear.disabled = false;
      }
    });
    const tools = document.createElement("div");
    tools.className = "ekdp-kct-panel-actions";
    tools.append(clear);
    const hint = document.createElement("p");
    hint.className = "ekdp-kct-note";
    hint.textContent = describeDestination(engine.settings);
    panel.append(tools, stats, hint, note);
    place();
  }
  function customFields(apply) {
    const wrap = document.createElement("div");
    wrap.className = "ekdp-kct-custom";
    const endpointInput = document.createElement("input");
    endpointInput.type = "url";
    endpointInput.className = "ekdp-kct-input";
    endpointInput.placeholder = "https://…/v1/chat/completions";
    endpointInput.value = engine.settings.customEndpoint || "";
    const endpointNote = document.createElement("p");
    endpointNote.className = "ekdp-kct-note";
    endpointNote.textContent = engine.settings.customEndpoint ? "" : "尚未填写端点，翻译会暂停。";
    endpointInput.addEventListener("change", () => {
      const raw = endpointInput.value.trim();
      if (raw && !customEndpoint({ customEndpoint: raw })) {
        endpointNote.textContent = "远程端点必须使用 HTTPS；本机地址可用 http://127.0.0.1、http://[::1] 或 http://localhost。";
        return;
      }
      endpointNote.textContent = raw ? "" : "尚未填写端点，翻译会暂停。";
      void apply({ customEndpoint: customEndpoint({ customEndpoint: raw }) }).then(render2);
    });
    const modelInput = document.createElement("input");
    modelInput.type = "text";
    modelInput.className = "ekdp-kct-input";
    modelInput.placeholder = "模型名（可选）";
    modelInput.value = engine.settings.customModel || "";
    modelInput.addEventListener("change", () => void apply({ customModel: modelInput.value.trim() }));
    const credential = document.createElement("p");
    credential.className = "ekdp-kct-note";
    void refreshCredential(credential);
    const openSettings = document.createElement("button");
    openSettings.type = "button";
    openSettings.className = "ekdp-kct-btn";
    openSettings.textContent = "打开插件设置";
    openSettings.addEventListener("click", () => {
      if (!ctx.ui.openSettings) {
        credential.textContent = "当前宿主没有打开设置页的入口，请在插件列表里打开“思考内容翻译”。";
        return;
      }
      void ctx.ui.openSettings("plugins-ekd").catch((error) => {
        credential.textContent = `无法打开设置页：${messageOf(error)}`;
      });
    });
    const endpointField = field("自定义端点（OpenAI 兼容）", endpointInput);
    endpointField.append(endpointNote);
    wrap.append(endpointField, field("模型名", modelInput), credential, openSettings);
    return wrap;
  }
  async function refreshCredential(node) {
    try {
      const result = await ctx.core.request("credentials.list");
      const entry = Array.isArray(result?.items) ? result.items.find((item) => item?.name === CREDENTIAL) : null;
      node.textContent = entry?.stored ? entry.unlocked ? "密钥已保存，当前可用，插件不留存，按设置发给所选服务。" : "密钥已保存，当前已锁定，解锁后可用。" : "尚未保存密钥，多数自定义服务需要密钥。";
    } catch (error) {
      node.textContent = `无法读取密钥状态，${messageOf(error)}`;
    }
  }
  function field(labelText, control) {
    const wrap = document.createElement("label");
    wrap.className = "ekdp-kct-field";
    const caption = document.createElement("span");
    caption.textContent = labelText;
    wrap.append(caption, control);
    return wrap;
  }
  function selectControl(options, value, onChange) {
    const select = document.createElement("select");
    select.className = "ekdp-kct-input";
    for (const [optionValue, label] of options) {
      const option = document.createElement("option");
      option.value = optionValue;
      option.textContent = label;
      select.append(option);
    }
    select.value = value;
    select.addEventListener("change", () => onChange(select.value));
    return select;
  }
  return { toggle, closeFor, refresh, dispose };
}

// plugins/kct-src/src/entry/renderer.js
async function activate(ctx) {
  const engine = await createEngine(ctx);
  injectStyles(document);
  ctx.onDispose(() => removeStyles(document));
  const blocks = /* @__PURE__ */ new Set();
  const popover = createSettingsPopover(ctx, engine, blocks);
  async function reload(source) {
    await engine.loadSettings();
    const signature = translationSignature(engine.settings);
    for (const state of blocks) {
      if (state.signature !== signature) {
        resetTranslation(state);
        state.preferOriginal = false;
        state.body.querySelector(".ekdp-kct-translated")?.remove();
        setView(state, "original");
        setStatus(state, "ok", "");
      }
      schedule(state, false);
    }
    if (source !== "inline") popover.refresh();
  }
  function onSettingsChanged(event) {
    void reload(event?.detail?.source);
  }
  function onCacheCleared(event) {
    if (event?.detail && Object.hasOwn(event.detail, "clear")) {
      event.detail.clear ??= engine.clearCache();
      for (const state of blocks) scheduler.invalidateCachedTranslation(state);
    } else {
      engine.clearMemoryCache();
      for (const state of blocks) {
        if (!state.running) scheduler.invalidateCachedTranslation(state);
      }
    }
    if (event?.detail?.source !== "inline") popover.refresh();
  }
  window.addEventListener("ekdp-kct:settings", onSettingsChanged);
  window.addEventListener("ekdp-kct:cache", onCacheCleared);
  const scheduler = createThinkingScheduler(engine);
  const { resetTranslation, setStatus, schedule } = scheduler;
  const decoration = decorateThinking(ctx, engine, blocks, popover, scheduler);
  ctx.onDispose(() => {
    window.removeEventListener("ekdp-kct:settings", onSettingsChanged);
    window.removeEventListener("ekdp-kct:cache", onCacheCleared);
    popover.dispose();
    decoration.dispose();
    for (const state of blocks) state.block[KCT_DISPOSE_KEY]?.();
    engine.dispose();
  });
  ctx.log("info", "思考内容翻译已启用");
  return { status: "active" };
}
export {
  activate,
  removeStyles
};

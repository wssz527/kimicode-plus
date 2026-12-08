

const BARE_URL_RE = /https?:\/\/[^\s`<>。！？；，]+/g;
const UNCLOSED_URL_RE = /https?:\/\/[^\s`<>。！？；，)]*$/;
const EMAIL_LOCAL_CHAR_RE = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]$/;
function lineBreakLength(text, index) {
  if (text[index] === "\n") return 1;
  if (text[index] === "\r" && text[index + 1] === "\n") return 2;
  return 0;
}

function isBlankLineAt(text, index, lb = lineBreakLength(text, index)) {
  if (!lb) return false;
  let p = index + lb;
  while (p < text.length && (text[p] === " " || text[p] === "\t")) p += 1;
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
    if (ch === " " || ch === "\t") {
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
        if (nextCode <= 0x20 || nextCode === 0x7f) {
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
      if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
        if (parenDepth > 0) return { status: "invalid" };
        break;
      }
      const code = ch.charCodeAt(0);
      if (code < 0x20 || code === 0x7f) return { status: "invalid" };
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
  return (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a);
}

function isAsciiDigit(code) {
  return code >= 0x30 && code <= 0x39;
}

function isAsciiAlnum(code) {
  return isAsciiLetter(code) || isAsciiDigit(code);
}

function isSchemeChar(code) {
  return isAsciiAlnum(code) || code === 0x2b || code === 0x2d || code === 0x2e;
}

function isTagNameChar(code) {
  return isAsciiAlnum(code) || code === 0x2d;
}

function isAttrNameStart(code) {
  return isAsciiLetter(code) || code === 0x5f || code === 0x3a;
}

function isAttrNameChar(code) {
  return isAsciiAlnum(code) || code === 0x5f || code === 0x2e || code === 0x3a || code === 0x2d;
}

function isUnquotedAttrChar(ch) {
  return ch !== " " && ch !== "\t" && ch !== "\n" && ch !== "\r" &&
    ch !== '"' && ch !== "'" && ch !== "=" && ch !== "<" && ch !== ">" && ch !== "`";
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
    if (code <= 0x20 || code === 0x7f || ch === "<") return { status: "invalid" };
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
  for (;;) {
    const opens = [];
    let end = url.length;
    for (let i = 0; i < url.length; i++) {
      if (url[i] === "(") opens.push(i);
      else if (url[i] === ")") {
        if (!opens.length) { end = i; break; }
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

export { lineBreakLength, isBlankLineAt, isEscaped, parseLinkParen, scanAngleInline, pushPlainWithBareUrls, UNCLOSED_URL_RE };

const SECRET_MASK = "[REDACTED]";
const PATH_MASK = "[PATH]";
const roots = "Users|Volumes|private|home|var|opt|etc|srv|mnt|media|tmp|workspace|root|data|app|Library|Applications|proc|run";
const protocols = "https?|postgres(?:ql)?|mysql|rediss?|mongodb(?:\\+srv)?|amqps?|mssql|ftps?|sftp";
const starts = new RegExp(String.raw`(?<![\p{L}\p{N}_./\\~@-])(?:[a-z][a-z\d+.-]*://|/(?:${roots})(?=/|\s|$|[\x22'\x60),;:])|[a-z]:[\\/]|\\\\(?=[^\\\s])|//(?=[^/\s]+/)|~[\w.-]*/|\.\.?[\\/]|(?:[\w-]+\.)+(?:localhost|local|lan|internal|corp)\b(?![\w-]|\.[\w-])|localhost\b|(?:\d{1,3}\.){3}\d{1,3}\b|\[(?:[a-f\d]*:){2,}[a-f\d:.]+\]|(?:[a-f\d]{0,4}:){2,}[a-f\d:.]+)`, "giu");
const isUrlStart = /^[a-z][a-z\d+.-]*:\/\//i;
const isIp4 = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const isFileEnd = /(?:^|[/\\])(?:[^/\\]+\.[\w-]{1,20}|\.[\w-]+)$/u;
const hardPathEnd = /[\r\n\t"'`<>|,;!?，。；！？、）】》]/u;

function isInternalIpv4(host) {
  if (!isIp4.test(host)) return false;
  const [a, b, c, d] = host.split(".").map(Number);
  return [a, b, c, d].every(n => n <= 255) && (
    a === 0
    || a === 10
    || a === 127
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 192 && b === 168)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 169 && b === 254)
  );
}

function isInternalIpv6(bare) {
  if (/^(?:::1$|::$|f[cd][0-9a-f]{2}:|fe[89ab][0-9a-f]:)/.test(bare)) return true;
  const mappedDotted = bare.match(/^::ffff:((?:\d{1,3}\.){3}\d{1,3})$/);
  if (mappedDotted) return isInternalIpv4(mappedDotted[1]);
  const mappedHex = bare.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16);
    const lo = parseInt(mappedHex[2], 16);
    return isInternalIpv4(`${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`);
  }
  return false;
}

function isInternalHost(input) {
  const host = input.toLowerCase().replace(/\.$/, "");
  if (host === "localhost" || /\.(?:localhost|local|lan|internal|corp)$/.test(host)) return true;
  if (host.startsWith("[") && host.endsWith("]")) return isInternalIpv6(host.slice(1, -1));
  if (host.includes(":")) return isInternalIpv6(host);
  return isInternalIpv4(host);
}

const NATURAL_STOPWORDS = /^(?:and|or|to|for|in|on|with|from|then|is|are|was|were|be|been|as|at|by|of|the|a|an|that|this|these|those|not|but|if|when|while|after|before|into|onto|about|run|check|see|inspect|open|edit|read|write|now|here|there|please|should|must|can|will)$/i;
const CJK_CHAR = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

function shouldContinuePathAcrossSpace(source, start, end, limit) {
  if (end > start && source[end - 1] === "\\") return true;
  const rest = source.slice(end + 1, limit);
  if (!rest || /^[ \t]*$/.test(rest)) return false;
  if (/^\s*(?:--[\w-]|&&|\|\||[\x22'\x60]|\[|\{|[\w.-]+\s*[:=])/.test(rest)) return false;
  const lineRest = rest.split(/[\r\n\t"'`<>|,;!?，。；！？、）】》]/u, 1)[0];
  if (!lineRest || CJK_CHAR.test(lineRest[0])) return false;
  const beforeSpace = source.slice(start, end);
  if (isFileEnd.test(beforeSpace)) {
    return /^[^\s/\\]+(?:[ \t]+[^\s/\\]+){0,2}[/\\]/u.test(lineRest) && !NATURAL_STOPWORDS.test(lineRest.match(/^([^\s/\\]+)/u)?.[1] || "");
  }
  const nextWord = lineRest.match(/^([^\s/\\]+)/u)?.[1] || "";
  if (!nextWord || NATURAL_STOPWORDS.test(nextWord) || CJK_CHAR.test(nextWord)) return false;
  if (/^[^\s/\\]+[/\\]/u.test(lineRest)) return true;
  if (/^[^\s/\\]+\.[\w-]{1,12}(?=$|[\s.,:;)])/u.test(lineRest)) return true;
  if (/^[^\s/\\]+[ \t]+[^\s/\\]+[/\\]/u.test(lineRest)) {
    const secondWord = lineRest.slice(nextWord.length).trimStart().match(/^([^\s/\\]+)/u)?.[1] || "";
    if (secondWord && !NATURAL_STOPWORDS.test(secondWord) && !CJK_CHAR.test(secondWord)) return true;
  }
  return false;
}

function urlEnd(source, offset) {
  let value = /^[^\s"'`<>|，。；！？、）】》]*/u.exec(source.slice(offset))[0];
  value = value.replace(/[.,;，。；！？、）】》]+$/u, "");
  for (const [open, close] of [["(", ")"], ["[", "]"], ["{", "}"]]) {
    while (value.endsWith(close) && value.split(close).length > value.split(open).length) value = value.slice(0, -1);
  }
  return offset + value.length;
}

function localPathEnd(source, offset, start, nextCandidate) {
  const quote = source[start - 1];
  if (quote === '"' || quote === "'" || quote === "`") {
    let i = offset;
    while (i < source.length && source[i] !== "\r" && source[i] !== "\n") {
      if (source[i] === "\\" && quote !== "`" && i + 1 < source.length) {
        i += 2;
        continue;
      }
      if (source[i] === quote) return i;
      i += 1;
    }
  }
  let end = offset;
  let depth = 0;
  const limit = nextCandidate > start && /\s/.test(source[nextCandidate - 1]) ? nextCandidate : source.length;
  for (; end < limit; end++) {
    const char = source[end];
    if (hardPathEnd.test(char) || char === "[" || char === "]") break;
    if (char === "(" && end > offset && source[end - 1] === " ") {
      const suffix = source.slice(end);
      if (!/^\([^()\r\n]+\)(?:[/\\]|\.[\w-])/u.test(suffix)) break;
    }
    if (char === "(") depth++;
    if (char === ")" && depth-- === 0) break;
    if (char !== " ") continue;
    if (!shouldContinuePathAcrossSpace(source, start, end, limit)) break;
  }
  return start + source.slice(start, end).trimEnd().replace(/[.,:]+$/, "").length;
}

export function redactLocalPaths(input) {
  const source = String(input ?? "");
  const matches = [...source.matchAll(starts)];
  let cursor = 0;
  let pathHits = 0;
  const result = [];
  function replace(start, end) {
    if (end <= start) return;
    result.push(source.slice(cursor, start), PATH_MASK);
    cursor = end;
    pathHits++;
  }
  for (let i = 0; i < matches.length; i++) {
    const { 0: token, index: start } = matches[i];
    if (start < cursor) continue;
    const offset = start + token.length;
    if (isUrlStart.test(token)) {
      if (token.toLowerCase() === "file://") {
        replace(start, localPathEnd(source, offset, start, matches[i + 1]?.index));
        continue;
      }
      const end = urlEnd(source, offset);
      const authority = source.slice(offset, end).split(/[/?#]/, 1)[0];
      const address = authority.slice(authority.lastIndexOf("@") + 1);
      const host = address.match(/^\[[^\]]+\]|^[^:]+/)?.[0] || "";
      if (isInternalHost(host)) replace(start, end);
      else {
        result.push(source.slice(cursor, end));
        cursor = end;
      }
      continue;
    }
    if (isInternalHost(token)) {
      replace(start, urlEnd(source, offset));
      continue;
    }
    if (isIp4.test(token) || /^[\w.-]+$/.test(token) || token.includes(":") && !/^[a-z]:[\\/]$/i.test(token)) continue;
    replace(start, localPathEnd(source, offset, start, matches[i + 1]?.index));
  }
  return { text: result.join("") + source.slice(cursor), pathHits };
}

const userInfo = new RegExp(String.raw`\b(${protocols}):\/\/([^\s/:'"<>@?#]*):([^\s/@?#'"<>]+)@`, "gi");
const token = /(?<![\w-])(?:glpat-[\w-]{8,}|GOCSPX-[\w-]{8,}|pypi-[\w-]{8,}|dckr_pat_[\w-]{8,}|SG\.[\w-]{8,}\.[\w-]{8,}|(?:AKIA|ASIA)[0-9A-Z]{16}|xox[baprs]-[\w-]{10,}|gh[pousr]_[\w-]{12,}|github_pat_[\w-]{16,}|sk-[\w-]{8,}|npm_[\w-]{12,}|AIza[\w-]{30,}|hf_[\w-]{20,}|ya29\.[\w-]{20,})(?![\w-])/g;
const credentialName = /(?:^|[_.-])(?:tokens?|keys?|secrets?|passwords?|passwds?|pwd|pass|auth|authorization|cookies?|credentials?|api_?keys?|api_?secrets?|private_?keys?|access_?keys?|connection_?strings?|webhooks?|bearer|dsn|session_?ids?|sig|signature|sign|x-ekd-bridge)(?:$|[_.-])/i;
const tokenStatistics = /^(?:max(?:input|output)?|input|output|total|prompt|completion|cache(?:read|write|creation)|reasoning|context|thinking|budget)tokens$|^token(?:count|usage|limit)$/i;
const assignment = /(?<![?&#/\w$-])(?:(--[a-z][\w-]*)["']?(?:[ \t]*=[ \t]*|[ \t]+)|([a-z_$][\w$.-]*)["']?[ \t]*[:=][ \t]*)("(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|\[REDACTED\]|["'][^\r\n]*|[^\s,;"'`<>}\]]+(?:[ \t]+(?![\w.-]+\s*[:=]|--|&&|\|\|)[^\s,;"'`<>}\]]+)*)/gi;

export function redactExtraSecrets(input) {
  let secretHits = 0;
  const mask = () => {
    secretHits++;
    return SECRET_MASK;
  };
  const text = String(input ?? "")
    .replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----|$)/g, mask)
    .replace(userInfo, (_, scheme) => `${scheme}://${mask()}@`)
    .replace(/\beyJ[A-Za-z0-9_-]*\.eyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+/g, mask)
    .replace(/((?<![/\w.-])(?:set-cookie|cookie)["']?[ \t]*[:=][ \t]*)([^\r\n]+)/gi,
      (full, prefix, value) => value.trim() === SECRET_MASK ? full : prefix + mask())
    .replace(/((?:authorization|proxy-authorization)["']?[ \t]*[:=][ \t]*)(?:Bearer|Basic)[ \t]+(\[REDACTED\]|[A-Za-z0-9._~+/=-]+)/gi,
      (full, prefix, value) => value === SECRET_MASK ? prefix + SECRET_MASK : prefix + mask())
    .replace(assignment, (full, flag, key, value) => {
      const name = (flag || key).replace(/^--/, "").replace(/([a-z0-9])([A-Z])/g, "$1_$2");
      const quoted = value[0] === '"' || value[0] === "'";
      const closed = quoted && value.length > 1 && value.endsWith(value[0]);
      const bareValue = closed ? value.slice(1, -1) : value;
      if (!credentialName.test(name) || tokenStatistics.test(name.replace(/[_.-]/g, "")) || bareValue === SECRET_MASK) return full;
      if (!flag && !quoted && /^(?:pass|key)$/i.test(name) && /\s/.test(bareValue)) return full;
      const head = full.slice(0, -value.length);
      return head + (closed ? value[0] + mask() + value[0] : mask());
    })
    .replace(token, mask)
    .replace(/(\/bot)\d+:[A-Za-z0-9_-]+/gi, (_, prefix) => prefix + mask())
    .replace(/(\b(?:Bearer|Basic)[ \t]+)[A-Za-z0-9._~+/=-]+/gi, (_, prefix) => prefix + mask())
    .replace(/([?&#](?:access_token|api_key|apikey|token|secret|password|passwd|pwd|key|auth|sig|signature|sign|credential|pair)=)(\[REDACTED\]|[^&\s#"'<>]+)/gi,
      (full, prefix, value) => value === SECRET_MASK ? full : prefix + mask());
  return { text, secretHits };
}

function redactWithHost(redactor, input) {
  try {
    if (typeof redactor?.text !== "function") return { text: input, secretHits: 0, hostAvailable: false };
    const text = redactor.text(input);
    if (typeof text !== "string") return { text: input, secretHits: 0, hostAvailable: false };
    if (text === input) return { text, secretHits: 0, hostAvailable: true };
    // The host only returns a string. Match each output replacement to its source span.
    let sourceOffset = 0;
    let outputOffset = 0;
    let secretHits = 0;
    text.replace(/(?:\[REDACTED\])+/g, (placeholders, offset) => {
      const unchanged = text.slice(outputOffset, offset);
      const aligned = input.indexOf(unchanged, sourceOffset);
      const start = aligned < 0 ? sourceOffset : aligned + unchanged.length;
      outputOffset = offset + placeholders.length;
      const next = text.indexOf(SECRET_MASK, outputOffset);
      const anchor = text.slice(outputOffset, next < 0 ? text.length : next);
      const end = anchor ? input.indexOf(anchor, start) : input.length;
      const matched = end < 0 && input.startsWith(placeholders, start) ? placeholders : input.slice(start, end < 0 ? input.length : end);
      const existing = matched.match(/^(?:\[REDACTED\])+|(?:\[REDACTED\])+$/g)?.join("") || "";
      const retained = matched === placeholders ? placeholders.length : Math.min(existing.length, placeholders.length - SECRET_MASK.length);
      secretHits += (placeholders.length - retained) / SECRET_MASK.length;
      sourceOffset = end < 0 ? start : end;
      return placeholders;
    });
    return { text, secretHits, hostAvailable: true };
  } catch {
    return { text: input, secretHits: 0, hostAvailable: false };
  }
}

export function redactContent(redactor, input, redactPaths = true) {
  const raw = String(input ?? "");
  const host = redactWithHost(redactor, raw);
  const local = redactExtraSecrets(host.text);
  const paths = redactPaths ? redactLocalPaths(local.text) : { text: local.text, pathHits: 0 };
  return { ...paths, secretHits: host.secretHits + local.secretHits, hostAvailable: host.hostAvailable };
}

export function privacyStatus({ secretHits = 0, pathHits = 0, hostAvailable = true } = {}) {
  const hits = secretHits || pathHits
    ? `已按规则遮盖 ${secretHits} 处疑似凭据 / ${pathHits} 处路径，导出前仍请人工复核`
    : "未匹配到已知密钥/路径模式（导出前请人工复核）";
  return hostAvailable ? hits : `仅完成本地基础规则脱敏，建议人工复核。${hits}`;
}

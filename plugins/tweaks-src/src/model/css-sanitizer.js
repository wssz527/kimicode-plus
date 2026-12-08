import { sharedEncoder } from "../utils/encoding.js";

export const MAX_CUSTOM_CSS_BYTES = 16 * 1024;

const DANGEROUS_AT_RULE_RE = /@(?:import|charset|namespace)\b[^;{}]*(?:;|$)/gi;
const DANGEROUS_CALL_RE = /\b(?:expression|-moz-binding|behavior)\s*(?:\([^)]*\)|:[^;{}]*(?:;|$))/gi;
const DANGEROUS_PROTO_RE = /\b(?:javascript|vbscript)\s*:/gi;
const HTML_BREAKOUT_RE = /<\/?style\b[^>]*>|<\/?script\b[^>]*>|<!--|-->/gi;
const URL_FUNC_RE = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s"']+))\s*\)/gi;

const SANITIZE_CACHE = new Map();
const MAX_SANITIZE_CACHE = 64;
const EMPTY_RESULT = Object.freeze({ css: "", warnings: Object.freeze([]), blockedCount: 0, truncated: false });

function truncateUtf8(str, maxBytes) {
  if (typeof str !== "string") return { text: "", truncated: false };
  if (!sharedEncoder) {
    return str.length <= maxBytes ? { text: str, truncated: false } : { text: str.slice(0, maxBytes), truncated: true };
  }
  const encoded = sharedEncoder.encode(str);
  if (encoded.byteLength <= maxBytes) return { text: str, truncated: false };
  let end = Math.min(str.length, maxBytes);
  while (end > 0) {
    const len = sharedEncoder.encode(str.slice(0, end)).byteLength;
    if (len <= maxBytes) break;
    end -= Math.max(1, Math.ceil((len - maxBytes) / 3));
  }
  return { text: str.slice(0, Math.max(0, end)), truncated: true };
}

function normalizeAssetLookupKey(raw) {
  const cleaned = String(raw || "").trim().replace(/^\/+/, "");
  if (!cleaned) return "";
  try {
    return decodeURIComponent(cleaned).toLowerCase();
  } catch {
    return cleaned.toLowerCase();
  }
}

function lookupAssetUrl(assetUrls, rawKey) {
  if (!assetUrls) return "";
  const key = normalizeAssetLookupKey(rawKey);
  if (!key) return "";
  const slashIdx = key.lastIndexOf("/");
  const candidates = slashIdx >= 0 ? [key, key.slice(slashIdx + 1)] : [key];
  const isMap = typeof assetUrls.get === "function";

  for (const candidate of candidates) {
    const found = isMap
      ? assetUrls.get(candidate)
      : (Object.prototype.hasOwnProperty.call(assetUrls, candidate) ? assetUrls[candidate] : "");
    if (typeof found === "string" && found.startsWith("blob:")) return found;
  }
  return "";
}

function serializeAssetSignature(assetUrls) {
  if (!assetUrls) return "";
  if (typeof assetUrls.entries === "function") {
    if (assetUrls.size === 0) return "";
    const parts = [];
    for (const [k, v] of assetUrls.entries()) parts.push(`${k}=${v}`);
    return parts.join("|");
  }
  const keys = Object.keys(assetUrls);
  if (keys.length === 0) return "";
  return keys.map((k) => `${k}=${assetUrls[k]}`).join("|");
}

function balanceBraces(css) {
  let out = "";
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inComment = false;
  let extraClosings = 0;

  for (let i = 0; i < css.length; i += 1) {
    const ch = css[i];
    const next = css[i + 1];

    if (inComment) {
      out += ch;
      if (ch === "*" && next === "/") { out += "/"; i += 1; inComment = false; }
      continue;
    }
    if (!inSingle && !inDouble && ch === "/" && next === "*") {
      inComment = true;
      out += "/*";
      i += 1;
      continue;
    }
    if (inSingle || inDouble) {
      out += ch;
      if (ch === "\\" && next !== undefined) { out += next; i += 1; }
      else if (inSingle && ch === "'") inSingle = false;
      else if (inDouble && ch === '"') inDouble = false;
      continue;
    }
    if (ch === "'") { inSingle = true; out += ch; continue; }
    if (ch === '"') { inDouble = true; out += ch; continue; }
    if (ch === "{") { depth += 1; out += ch; continue; }
    if (ch === "}") {
      if (depth > 0) { depth -= 1; out += ch; }
      else extraClosings += 1;
      continue;
    }
    out += ch;
  }

  if (inComment) out += "*/";
  if (inSingle) out += "'";
  if (inDouble) out += '"';
  const unclosed = depth;
  if (depth > 0) out += "}".repeat(depth);
  return { css: out, unclosed, extraClosings };
}

export function sanitizeCustomCss(rawCss, { assetUrls = null, maxBytes = MAX_CUSTOM_CSS_BYTES } = {}) {
  const input = typeof rawCss === "string" ? rawCss.trim() : "";
  if (!input) return EMPTY_RESULT;

  const hasAssetRef = input.includes("asset://") || input.includes("ASSET://");
  const cacheKey = `${maxBytes}\u0000${hasAssetRef ? serializeAssetSignature(assetUrls) : ""}\u0000${input}`;
  const cached = SANITIZE_CACHE.get(cacheKey);
  if (cached) return cached;

  const warnings = [];
  let blockedCount = 0;

  const { text: bounded, truncated } = truncateUtf8(input, maxBytes);
  if (truncated) {
    warnings.push(`自定义样式超过 ${Math.round(maxBytes / 1024)} KiB 上限，超出部分已自动截断`);
  }

  let css = bounded;
  css = css.replace(HTML_BREAKOUT_RE, () => { blockedCount += 1; return ""; });
  css = css.replace(DANGEROUS_AT_RULE_RE, (match) => {
    blockedCount += 1;
    warnings.push(`已拦截不安全规则：${match.slice(0, 32).trim()}`);
    return "";
  });
  css = css.replace(DANGEROUS_CALL_RE, () => {
    blockedCount += 1;
    warnings.push("已拦截不安全的脚本表达式");
    return "";
  });
  css = css.replace(DANGEROUS_PROTO_RE, () => {
    blockedCount += 1;
    warnings.push("已拦截脚本协议（javascript: / vbscript:）");
    return "blocked:";
  });
  css = css.replace(URL_FUNC_RE, (_full, qDouble, qSingle, bare) => {
    const target = String(qDouble ?? qSingle ?? bare ?? "").trim();
    if (!target) return "none";
    if (/^asset:\/\//i.test(target)) {
      const resolved = lookupAssetUrl(assetUrls, target.slice("asset://".length));
      if (resolved) return `url("${resolved}")`;
      warnings.push(`未找到本地素材引用 ${target}，已回退为空`);
      return "none";
    }
    if (/^#/.test(target)) return `url("${target.replace(/"/g, "")}")`;
    blockedCount += 1;
    warnings.push(`已拦截外部资源链接（仅允许包内素材）：${target.slice(0, 48)}`);
    return "none";
  });

  const balanced = balanceBraces(css);
  if (balanced.unclosed > 0 || balanced.extraClosings > 0) {
    warnings.push("检测到未闭合的花括号，已自动补全");
  }

  const result = Object.freeze({
    css: balanced.css.trim(),
    warnings: Object.freeze([...new Set(warnings)]),
    blockedCount,
    truncated,
  });

  if (SANITIZE_CACHE.size >= MAX_SANITIZE_CACHE) {
    SANITIZE_CACHE.delete(SANITIZE_CACHE.keys().next().value);
  }
  SANITIZE_CACHE.set(cacheKey, result);
  return result;
}

export const ANTI_LOCKOUT_CSS = `
[data-ekdp-skin-quick-switcher="1"],
[data-ekdp-skin-safe-reset="1"],
[data-ekdp-skin-studio="1"],
.ekdp-tweaks-preview,
.ekd-settings-mount,
.settings-dialog {
  visibility: visible !important;
  pointer-events: auto !important;
}
[data-ekdp-skin-quick-switcher="1"],
[data-ekdp-skin-safe-reset="1"],
[data-ekdp-skin-studio="1"],
.ekdp-tweaks-preview {
  opacity: 1 !important;
}
[data-ekdp-skin-safe-reset="1"] {
  display: inline-flex !important;
}
`.trim();

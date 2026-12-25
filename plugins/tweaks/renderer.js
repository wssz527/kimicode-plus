/* 由 plugins/tweaks-src/build/bundle.mjs 生成 */

// plugins/tweaks-src/src/model/contrast.js
var HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
var WCAG_AA_NORMAL = 4.5;
var LIGHT_FOREGROUND = "#ffffff";
var DARK_FOREGROUND = "#111827";
var LIGHT_SURFACE_HEX = "#ffffff";
var DARK_SURFACE_HEX = "#18181b";
var MAX_CACHE = 512;
var lumCache = /* @__PURE__ */ new Map();
var accentCache = /* @__PURE__ */ new Map();
function cacheSet(map, key, val) {
  if (map.size >= MAX_CACHE) {
    map.delete(map.keys().next().value);
  }
  map.set(key, val);
  return val;
}
function sanitizeHex(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed.toLowerCase() : "";
}
function inspectHexInput(raw) {
  if (raw == null) return { status: "empty", valid: false, normalized: "", reason: "" };
  const trimmed = String(raw).trim();
  if (!trimmed) return { status: "empty", valid: false, normalized: "", reason: "" };
  if (HEX_COLOR_RE.test(trimmed)) {
    return { status: "valid", valid: true, normalized: trimmed.toLowerCase(), reason: "" };
  }
  let reason = "颜色代码包含无效字符，仅支持 0-9 与 a-f（如 #1783ff）";
  if (!trimmed.startsWith("#")) reason = "颜色代码需以 # 开头，例如 #1783ff";
  else if (trimmed.length < 7) reason = "颜色代码尚未输入完整，需要 # 加 6 位十六进制字符（如 #1783ff）";
  else if (trimmed.length > 7) reason = "颜色代码过长，请填写 # 加 6 位十六进制字符（如 #1783ff）";
  return { status: "invalid", valid: false, normalized: "", raw: trimmed, reason };
}
function parseHexRgb(hex) {
  const clean = sanitizeHex(hex);
  if (!clean) return null;
  const n = Number.parseInt(clean.slice(1), 16);
  return { r: n >> 16 & 255, g: n >> 8 & 255, b: n & 255 };
}
function rgbToHex(r, g, b) {
  const clamp = (v) => Math.min(255, Math.max(0, Math.round(v))).toString(16).padStart(2, "0");
  return `#${clamp(r)}${clamp(g)}${clamp(b)}`;
}
function rgbToHsl(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === rn ? (gn - bn) / d + (gn < bn ? 6 : 0) : max === gn ? (bn - rn) / d + 2 : (rn - gn) / d + 4;
  return { h: h * 60, s, l };
}
function hslToRgb(h, s, l) {
  const hn = (h % 360 + 360) % 360;
  const sn = Math.min(1, Math.max(0, s));
  const ln = Math.min(1, Math.max(0, l));
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(hn / 60 % 2 - 1));
  const m = ln - c / 2;
  let rn = 0, gn = 0, bn = 0;
  if (hn < 60) {
    rn = c;
    gn = x;
  } else if (hn < 120) {
    rn = x;
    gn = c;
  } else if (hn < 180) {
    gn = c;
    bn = x;
  } else if (hn < 240) {
    gn = x;
    bn = c;
  } else if (hn < 300) {
    rn = x;
    bn = c;
  } else {
    rn = c;
    bn = x;
  }
  return {
    r: Math.round((rn + m) * 255),
    g: Math.round((gn + m) * 255),
    b: Math.round((bn + m) * 255)
  };
}
var LINEAR_LUT = (() => {
  const lut = new Float64Array(256);
  for (let i = 0; i < 256; i += 1) {
    const s = i / 255;
    lut[i] = s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }
  return lut;
})();
function relativeLuminance(r, g, b) {
  const ri = Math.min(255, Math.max(0, Math.round(r)));
  const gi = Math.min(255, Math.max(0, Math.round(g)));
  const bi = Math.min(255, Math.max(0, Math.round(b)));
  return 0.2126 * LINEAR_LUT[ri] + 0.7152 * LINEAR_LUT[gi] + 0.0722 * LINEAR_LUT[bi];
}
function hexLuminance(hex) {
  const clean = sanitizeHex(hex);
  if (!clean) return -1;
  const hit = lumCache.get(clean);
  if (hit !== void 0) return hit;
  const n = Number.parseInt(clean.slice(1), 16);
  const lum = 0.2126 * LINEAR_LUT[n >> 16 & 255] + 0.7152 * LINEAR_LUT[n >> 8 & 255] + 0.0722 * LINEAR_LUT[n & 255];
  return cacheSet(lumCache, clean, lum);
}
function contrastRatio(hexA, hexB) {
  const lumA = hexLuminance(hexA);
  const lumB = hexLuminance(hexB);
  if (lumA < 0 || lumB < 0) return 1;
  const lighter = lumA >= lumB ? lumA : lumB;
  const darker = lumA >= lumB ? lumB : lumA;
  return (lighter + 0.05) / (darker + 0.05);
}
function pickAccessibleForeground(bgHex, candidates = [LIGHT_FOREGROUND, DARK_FOREGROUND], minRatio = WCAG_AA_NORMAL) {
  let bestColor = LIGHT_FOREGROUND;
  let bestRatio = 0;
  for (const candidate of candidates) {
    const clean = sanitizeHex(candidate);
    if (!clean) continue;
    const ratio = contrastRatio(bgHex, clean);
    if (ratio > bestRatio) {
      bestRatio = ratio;
      bestColor = clean;
    }
  }
  return {
    color: bestColor,
    ratio: Number(bestRatio.toFixed(2)),
    passesAA: bestRatio >= minRatio
  };
}
function ensureAccessibleAccent(hex, { minRatio = WCAG_AA_NORMAL, candidates = [LIGHT_FOREGROUND, DARK_FOREGROUND] } = {}) {
  const clean = sanitizeHex(hex);
  if (!clean) return null;
  const isDefaultCall = minRatio === WCAG_AA_NORMAL && candidates.length === 2 && candidates[0] === LIGHT_FOREGROUND && candidates[1] === DARK_FOREGROUND;
  if (isDefaultCall && accentCache.has(clean)) {
    return accentCache.get(clean);
  }
  const direct = pickAccessibleForeground(clean, candidates, minRatio);
  if (direct.passesAA) {
    const res = { accent: clean, onAccent: direct.color, ratio: direct.ratio, passesAA: true, adjusted: false };
    return isDefaultCall ? cacheSet(accentCache, clean, res) : res;
  }
  const rgb = parseHexRgb(clean);
  const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
  let best = { accent: clean, onAccent: direct.color, ratio: direct.ratio, passesAA: false, adjusted: false };
  for (let step = 1; step <= 45; step += 1) {
    const delta = step * 0.015;
    for (const nextL of [Math.max(0.05, hsl.l - delta), Math.min(0.95, hsl.l + delta)]) {
      const nextRgb = hslToRgb(hsl.h, hsl.s, nextL);
      const nextHex = rgbToHex(nextRgb.r, nextRgb.g, nextRgb.b);
      const pick = pickAccessibleForeground(nextHex, candidates, minRatio);
      if (pick.passesAA) {
        const res = { accent: nextHex, onAccent: pick.color, ratio: pick.ratio, passesAA: true, adjusted: nextHex !== clean };
        return isDefaultCall ? cacheSet(accentCache, clean, res) : res;
      }
      if (pick.ratio > best.ratio) {
        best = { accent: nextHex, onAccent: pick.color, ratio: pick.ratio, passesAA: false, adjusted: nextHex !== clean };
      }
    }
  }
  return isDefaultCall ? cacheSet(accentCache, clean, best) : best;
}
function searchLightnessForContrast(sourceHex, againstHex, minRatio, { steps, stepSize, minL, maxL }) {
  const clean = sanitizeHex(sourceHex);
  const cleanAgainst = sanitizeHex(againstHex);
  if (!clean || !cleanAgainst) return clean || sourceHex;
  if (contrastRatio(clean, cleanAgainst) >= minRatio) return clean;
  const rgb = parseHexRgb(clean);
  const againstLum = hexLuminance(cleanAgainst);
  const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
  const direction = againstLum > 0.5 ? -1 : 1;
  let bestHex = clean;
  let bestRatio = contrastRatio(clean, cleanAgainst);
  for (let step = 1; step <= steps; step += 1) {
    const nextL = Math.min(maxL, Math.max(minL, hsl.l + direction * step * stepSize));
    const nextRgb = hslToRgb(hsl.h, hsl.s, nextL);
    const nextHex = rgbToHex(nextRgb.r, nextRgb.g, nextRgb.b);
    const ratio = contrastRatio(nextHex, cleanAgainst);
    if (ratio >= minRatio) return nextHex;
    if (ratio > bestRatio) {
      bestRatio = ratio;
      bestHex = nextHex;
    }
  }
  return bestHex;
}
function ensureAccessibleForForeground(bgHex, fgHex, minRatio = WCAG_AA_NORMAL) {
  return searchLightnessForContrast(bgHex, fgHex, minRatio, { steps: 95, stepSize: 0.01, minL: 0.03, maxL: 0.97 });
}
function ensureAccessibleInk(hex, surfaceHex, minRatio = WCAG_AA_NORMAL) {
  const clean = sanitizeHex(hex);
  if (!clean) return clean;
  return searchLightnessForContrast(clean, surfaceHex, minRatio, { steps: 60, stepSize: 0.015, minL: 0.08, maxL: 0.94 });
}
function mixHex(hexA, hexB, weightA = 0.5) {
  const a = parseHexRgb(hexA);
  const b = parseHexRgb(hexB);
  if (!a && !b) return "#808080";
  if (!a) return sanitizeHex(hexB) || "#808080";
  if (!b) return sanitizeHex(hexA) || "#808080";
  const w = Math.min(1, Math.max(0, Number.isFinite(weightA) ? weightA : 0.5));
  return rgbToHex(a.r * w + b.r * (1 - w), a.g * w + b.g * (1 - w), a.b * w + b.b * (1 - w));
}
function hexToRgba(hex, alpha = 1) {
  const rgb = parseHexRgb(hex);
  const a = Math.min(1, Math.max(0, Number.isFinite(alpha) ? alpha : 1));
  if (!rgb) return `rgba(128, 128, 128, ${Number(a.toFixed(3))})`;
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${Number(a.toFixed(3))})`;
}
function isLightColor(hex) {
  return hexLuminance(hex) >= 0.42;
}
function shiftHexLightness(hex, deltaL = 0, saturationScale = 1) {
  const rgb = parseHexRgb(hex);
  if (!rgb) return sanitizeHex(hex) || "#808080";
  const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
  const nextL = Math.min(0.98, Math.max(0.03, hsl.l + deltaL));
  const nextS = Math.min(1, Math.max(0, hsl.s * saturationScale));
  const out = hslToRgb(hsl.h, nextS, nextL);
  return rgbToHex(out.r, out.g, out.b);
}

// plugins/tweaks-src/src/model/palette.js
var RAW_PRESETS = Object.freeze({
  glacier: { label: "冰川蓝", light: { accent: "#1783ff", hover: "#0870e8", ink: "#0767d5" }, dark: { accent: "#1a88ff", hover: "#459fff", ink: "#76b6ff" } },
  emerald: { label: "翡翠绿", light: { accent: "#0f9d76", hover: "#0c8564", ink: "#0a7356" }, dark: { accent: "#16a87f", hover: "#24be93", ink: "#5cd6b0" } },
  amber: { label: "琥珀橙", light: { accent: "#d97706", hover: "#b45309", ink: "#b45309" }, dark: { accent: "#e58a17", hover: "#f59e0b", ink: "#fbbf24" } },
  coral: { label: "珊瑚红", light: { accent: "#e11d48", hover: "#be123c", ink: "#be123c", softAlpha: 0.11 }, dark: { accent: "#f43f5e", hover: "#fb7185", ink: "#fda4af" } },
  teal: { label: "石墨青", light: { accent: "#0891b2", hover: "#0e7490", ink: "#0e7490" }, dark: { accent: "#0ea5c6", hover: "#22b8da", ink: "#67e8f9" } }
});
function finalizeThemeTokens(rawTokens, scheme) {
  const surface = scheme === "dark" ? DARK_SURFACE_HEX : LIGHT_SURFACE_HEX;
  const accessible = ensureAccessibleAccent(rawTokens.accent, { minRatio: WCAG_AA_NORMAL });
  const accentHex = accessible ? accessible.accent : rawTokens.accent;
  const onAccent = accessible ? accessible.onAccent : "#ffffff";
  const accentRgb = parseHexRgb(accentHex) || { r: 23, g: 131, b: 255 };
  const hoverHex = ensureAccessibleForForeground(rawTokens.hover, onAccent, WCAG_AA_NORMAL);
  const hoverRatio = Number(contrastRatio(hoverHex, onAccent).toFixed(2));
  const inkHex = ensureAccessibleInk(rawTokens.ink, surface, WCAG_AA_NORMAL);
  const inkRatio = Number(contrastRatio(inkHex, surface).toFixed(2));
  const softAlpha = rawTokens.softAlpha ?? (scheme === "dark" ? 0.16 : 0.12);
  const lineAlpha = rawTokens.lineAlpha ?? (scheme === "dark" ? 0.42 : 0.34);
  return Object.freeze({
    accent: accentHex,
    hover: hoverHex,
    ink: inkHex,
    soft: `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, ${softAlpha})`,
    line: `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, ${lineAlpha})`,
    onAccent,
    contrast: Object.freeze({
      ratio: accessible ? accessible.ratio : Number(contrastRatio(accentHex, onAccent).toFixed(2)),
      hoverRatio,
      inkRatio,
      passesAA: Boolean(accessible?.passesAA) && hoverRatio >= WCAG_AA_NORMAL && inkRatio >= WCAG_AA_NORMAL,
      adjusted: Boolean(accessible?.adjusted),
      hoverAdjusted: hoverHex !== rawTokens.hover
    })
  });
}
var ACCENT_PRESETS = Object.freeze(
  Object.fromEntries(
    Object.entries(RAW_PRESETS).map(([key, def]) => [
      key,
      Object.freeze({
        id: key,
        label: def.label,
        light: finalizeThemeTokens(def.light, "light"),
        dark: finalizeThemeTokens(def.dark, "dark")
      })
    ])
  )
);
var VALID_PRESETS = /* @__PURE__ */ new Set(["default", "custom", ...Object.keys(ACCENT_PRESETS)]);
var customPaletteCache = /* @__PURE__ */ new Map();
function buildCustomPalette(hex) {
  const clean = sanitizeHex(hex);
  const base = parseHexRgb(clean);
  if (!base) return null;
  const cached = customPaletteCache.get(clean);
  if (cached) return cached;
  const hsl = rgbToHsl(base.r, base.g, base.b);
  const lightHover = hslToRgb(hsl.h, hsl.s, Math.max(0.16, hsl.l - 0.08));
  const lightInk = hslToRgb(hsl.h, Math.min(1, hsl.s + 0.04), Math.min(hsl.l, 0.42));
  const darkAccentL = Math.min(0.62, Math.max(0.48, hsl.l + (hsl.l < 0.45 ? 0.14 : 0.04)));
  const darkAccent = hslToRgb(hsl.h, Math.min(1, hsl.s + 0.04), darkAccentL);
  const darkHover = hslToRgb(hsl.h, Math.min(1, hsl.s + 0.04), Math.min(0.72, darkAccentL + 0.08));
  const darkInk = hslToRgb(hsl.h, Math.min(1, hsl.s + 0.05), Math.max(0.7, darkAccentL + 0.16));
  const palette = Object.freeze({
    id: "custom",
    label: `自定义 (${clean})`,
    sourceHex: clean,
    light: finalizeThemeTokens({
      accent: clean,
      hover: rgbToHex(lightHover.r, lightHover.g, lightHover.b),
      ink: rgbToHex(lightInk.r, lightInk.g, lightInk.b)
    }, "light"),
    dark: finalizeThemeTokens({
      accent: rgbToHex(darkAccent.r, darkAccent.g, darkAccent.b),
      hover: rgbToHex(darkHover.r, darkHover.g, darkHover.b),
      ink: rgbToHex(darkInk.r, darkInk.g, darkInk.b)
    }, "dark")
  });
  if (customPaletteCache.size >= 64) {
    customPaletteCache.delete(customPaletteCache.keys().next().value);
  }
  customPaletteCache.set(clean, palette);
  return palette;
}
function resolveAccentPalette(config) {
  if (!config || config.accentPreset === "default") return null;
  if (config.accentPreset === "custom") return buildCustomPalette(config.customAccentHex);
  return Object.prototype.hasOwnProperty.call(ACCENT_PRESETS, config.accentPreset) ? ACCENT_PRESETS[config.accentPreset] : null;
}

// plugins/tweaks-src/src/styles/density.css
var density_default = "html:root :is(.chat-main, .chat) :is(.u-turn, .a-msg) {\n  padding-top: var(--ekdp-tweaks-turn-py);\n  padding-bottom: var(--ekdp-tweaks-turn-py);\n  line-height: var(--ekdp-tweaks-line-height);\n}\nhtml:root :is(.chat-main, .chat) :is(.a-msg, .u-turn) :is(p, ul, ol, blockquote, pre, table) {\n  margin-top: var(--ekdp-tweaks-block-my);\n  margin-bottom: var(--ekdp-tweaks-block-my);\n}\nhtml:root :is(.chat-main, .chat) :is(.a-msg, .u-turn) li + li {\n  margin-top: var(--ekdp-tweaks-list-gap);\n}\nhtml:root :is(.chat-main, .chat) .think {\n  margin-top: var(--ekdp-tweaks-think-my);\n  margin-bottom: var(--ekdp-tweaks-think-my);\n}\nhtml:root :is(.chat-main, .chat) :is(.composer, .composer-wrap) {\n  padding-top: var(--ekdp-tweaks-composer-pt);\n  padding-bottom: var(--ekdp-tweaks-composer-pb);\n}\n";

// plugins/tweaks-src/src/styles/typography.css
var typography_default = "html:root :is(.chat-main, .chat) :is(.a-msg, .u-turn) h1 {\n  font-size: calc(var(--ekdp-tweaks-body-size) * 1.55);\n}\nhtml:root :is(.chat-main, .chat) :is(.a-msg, .u-turn) h2 {\n  font-size: calc(var(--ekdp-tweaks-body-size) * 1.35);\n}\nhtml:root :is(.chat-main, .chat) :is(.a-msg, .u-turn) h3 {\n  font-size: calc(var(--ekdp-tweaks-body-size) * 1.18);\n}\nhtml:root :is(.chat-main, .chat) :is(.a-msg, .u-turn) :is(h4, h5, h6) {\n  font-size: calc(var(--ekdp-tweaks-body-size) * 1.06);\n}\nhtml:root :is(.chat-main, .chat) :is(.a-msg, .u-turn) :is(table, th, td) {\n  font-size: calc(var(--ekdp-tweaks-body-size) * 0.94);\n}\n";

// plugins/tweaks-src/src/utils/encoding.js
var sharedEncoder = typeof TextEncoder === "function" ? new TextEncoder() : null;
var sharedDecoder = typeof TextDecoder === "function" ? new TextDecoder() : null;
function encodeUtf8(text) {
  const str = String(text ?? "");
  return sharedEncoder ? sharedEncoder.encode(str) : new TextEncoder().encode(str);
}
function decodeUtf8(bytes) {
  return sharedDecoder ? sharedDecoder.decode(bytes) : new TextDecoder().decode(bytes);
}
function estimateUtf8Bytes(value) {
  const json = typeof value === "string" ? value : JSON.stringify(value);
  return sharedEncoder ? sharedEncoder.encode(json).byteLength : json.length * 2;
}
function bytesToBase64(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  const chunk = 32768;
  for (let i = 0; i < arr.length; i += chunk) {
    binary += String.fromCharCode(...arr.subarray(i, i + chunk));
  }
  return btoa(binary);
}
function base64ToBytes(b64) {
  const binary = atob(String(b64 || ""));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}
function utf8ToBase64Url(text) {
  return bytesToBase64(encodeUtf8(text)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function base64UrlToUtf8(b64url) {
  const standard = String(b64url || "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = standard + "=".repeat((4 - standard.length % 4) % 4);
  return decodeUtf8(base64ToBytes(padded));
}
function formatBytes(bytes) {
  const num = Number(bytes) || 0;
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KiB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MiB`;
}

// plugins/tweaks-src/src/model/css-sanitizer.js
var MAX_CUSTOM_CSS_BYTES = 16 * 1024;
var DANGEROUS_AT_RULE_RE = /@(?:import|charset|namespace)\b[^;{}]*(?:;|$)/gi;
var DANGEROUS_CALL_RE = /\b(?:expression|-moz-binding|behavior)\s*(?:\([^)]*\)|:[^;{}]*(?:;|$))/gi;
var DANGEROUS_PROTO_RE = /\b(?:javascript|vbscript)\s*:/gi;
var HTML_BREAKOUT_RE = /<\/?style\b[^>]*>|<\/?script\b[^>]*>|<!--|-->/gi;
var URL_FUNC_RE = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s"']+))\s*\)/gi;
var SANITIZE_CACHE = /* @__PURE__ */ new Map();
var MAX_SANITIZE_CACHE = 64;
var EMPTY_RESULT = Object.freeze({ css: "", warnings: Object.freeze([]), blockedCount: 0, truncated: false });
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
    const found = isMap ? assetUrls.get(candidate) : Object.prototype.hasOwnProperty.call(assetUrls, candidate) ? assetUrls[candidate] : "";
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
      if (ch === "*" && next === "/") {
        out += "/";
        i += 1;
        inComment = false;
      }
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
      if (ch === "\\" && next !== void 0) {
        out += next;
        i += 1;
      } else if (inSingle && ch === "'") inSingle = false;
      else if (inDouble && ch === '"') inDouble = false;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      out += ch;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      out += ch;
      continue;
    }
    if (ch === "{") {
      depth += 1;
      out += ch;
      continue;
    }
    if (ch === "}") {
      if (depth > 0) {
        depth -= 1;
        out += ch;
      } else extraClosings += 1;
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
function sanitizeCustomCss(rawCss, { assetUrls = null, maxBytes = MAX_CUSTOM_CSS_BYTES } = {}) {
  const input = typeof rawCss === "string" ? rawCss.trim() : "";
  if (!input) return EMPTY_RESULT;
  const hasAssetRef = input.includes("asset://") || input.includes("ASSET://");
  const cacheKey = `${maxBytes}\0${hasAssetRef ? serializeAssetSignature(assetUrls) : ""}\0${input}`;
  const cached = SANITIZE_CACHE.get(cacheKey);
  if (cached) return cached;
  const warnings = [];
  let blockedCount = 0;
  const { text: bounded, truncated } = truncateUtf8(input, maxBytes);
  if (truncated) {
    warnings.push(`自定义样式超过 ${Math.round(maxBytes / 1024)} KiB 上限，超出部分已自动截断`);
  }
  let css = bounded;
  css = css.replace(HTML_BREAKOUT_RE, () => {
    blockedCount += 1;
    return "";
  });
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
    truncated
  });
  if (SANITIZE_CACHE.size >= MAX_SANITIZE_CACHE) {
    SANITIZE_CACHE.delete(SANITIZE_CACHE.keys().next().value);
  }
  SANITIZE_CACHE.set(cacheKey, result);
  return result;
}
var ANTI_LOCKOUT_CSS = `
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

// plugins/tweaks-src/src/model/skin-schema.js
var SKIN_FORMAT = "kimicode-plus/skin";
var SKIN_SCHEMA_VERSION = 1;
var SKIN_SHARE_PREFIX = "kimi-skin-v1:";
var CODEX_THEME_PREFIX = "codex-theme-v1:";
var OFFICIAL_SKIN_ID = "official";
var S = (list) => new Set(list);
var VALID_APPEARANCES = S(["auto", "light", "dark"]);
var VALID_TIERS = S(["simple", "showcase", "custom"]);
var VALID_FONT_PRESETS = S(["default", "serif", "humanist", "mono", "custom"]);
var VALID_CODE_FONT_PRESETS = S(["default", "jetbrains", "fira", "mono", "custom"]);
var VALID_RADIUS_SCALES = S(["default", "sharp", "soft", "superellipse"]);
var VALID_COMPOSER_STYLES = S(["default", "floating", "pill", "retro", "terminal"]);
var VALID_BUBBLE_STYLES = S(["default", "pill", "outlined", "retro", "terminal"]);
var VALID_BORDER_WEIGHTS = S(["hairline", "crisp", "retro"]);
var VALID_SURFACE_STYLES = S(["solid", "glass", "paper", "retro", "neon"]);
var VALID_WALLPAPER_MODES = S(["none", "procedural", "blob"]);
var VALID_PROCEDURAL_WALLPAPERS = S(["none", "aurora-glass", "sakura-dusk", "cyber-grid", "warm-paper", "retro-blue"]);
var VALID_STICKER_POSITIONS = S(["bottom-right", "bottom-left", "welcome-top"]);
var VALID_AMBIENT_EFFECTS = S(["none", "sakura", "snow", "stardust", "scanlines", "aurora-glow"]);
var VALID_SOUND_PRESETS = S(["none", "retro-qq", "soft-chime", "custom"]);
var DEFAULT_PREFERENCES = Object.freeze({
  accentOverrideMode: "skin",
  quickSwitcherMode: "auto",
  quickSwitcherCollapsed: false,
  favoriteSkinIds: Object.freeze([]),
  soundMuted: false,
  dismissedOnboarding: false,
  composerEffect: "none"
});
var MOOD_PALETTE_PRESETS = Object.freeze([
  { id: "warm-paper", name: "暖纸书卷", light: { bg: "#faf6ef", text: "#1f1b16", accent: "#c45d3b" }, dark: { bg: "#1a1815", text: "#f2eee6", accent: "#e08460" } },
  { id: "deep-slate", name: "极夜深空", light: { bg: "#f8fafd", text: "#111827", accent: "#2563eb" }, dark: { bg: "#0f141d", text: "#e8eef8", accent: "#5a9cff" } },
  { id: "sakura-mist", name: "樱粉柔光", light: { bg: "#fdf5f8", text: "#2a1c25", accent: "#d14d72" }, dark: { bg: "#17111e", text: "#f6ecf5", accent: "#f27ca3" } },
  { id: "matcha-zen", name: "森系抹茶", light: { bg: "#f5f8f2", text: "#1b261d", accent: "#2e7d57" }, dark: { bg: "#121a15", text: "#e6f0e8", accent: "#52c48c" } },
  { id: "retro-sky", name: "复古蓝银", light: { bg: "#eef5fd", text: "#12263f", accent: "#1b6fd6" }, dark: { bg: "#101b2c", text: "#e4f0ff", accent: "#5ea4ff" } },
  { id: "cyber-teal", name: "赛博青霓", light: { bg: "#f2fbfa", text: "#102829", accent: "#0d9488" }, dark: { bg: "#091015", text: "#dcf6f2", accent: "#2dd4bf" } }
]);
var NORMALIZED_SKINS = /* @__PURE__ */ new WeakSet();
var clampNum = (v, min, max, fb) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fb;
};
var pickSet = (set, v, fb) => set.has(v) ? v : fb;
var cleanBlobId = (v) => typeof v === "string" ? v.trim().slice(0, 80) : "";
var asObj = (v) => v && typeof v === "object" ? v : {};
function sanitizeSkinId(raw, fallback = "custom-skin") {
  return String(raw || "").trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || fallback;
}
function sanitizeCssFontName(raw) {
  return String(raw || "").replace(/[;{}<>\\]/g, "").replace(/url\s*\(/gi, "").trim().slice(0, 120);
}
function sanitizeShortText(raw, maxLen = 80, fallback = "") {
  return String(raw ?? "").replace(/[\r\n\t]+/g, " ").trim().slice(0, maxLen) || fallback;
}
function normalizeColor(raw, fallback, blendBg = "") {
  const clean = sanitizeHex(raw);
  if (clean) return clean;
  if (typeof raw !== "string") return fallback;
  const t = raw.trim();
  if (/^[0-9a-fA-F]{6}$/.test(t)) return `#${t.toLowerCase()}`;
  const m3 = t.match(/^#?([0-9a-fA-F]{3})$/);
  if (m3) return `#${m3[1][0]}${m3[1][0]}${m3[1][1]}${m3[1][1]}${m3[1][2]}${m3[1][2]}`.toLowerCase();
  const m8 = t.match(/^#?([0-9a-fA-F]{6})([0-9a-fA-F]{2})$/);
  if (m8) {
    const baseHex = `#${m8[1].toLowerCase()}`;
    const alpha = Number.parseInt(m8[2], 16) / 255;
    return blendBg && alpha < 0.99 ? mixHex(baseHex, blendBg, alpha) : baseHex;
  }
  return fallback;
}
function derivePaletteFromSeeds(seeds = {}, scheme = "light") {
  const isDark = scheme === "dark";
  const defBg = isDark ? "#121212" : "#ffffff";
  const defAccent = isDark ? "#1a88ff" : "#1783ff";
  const defText = isDark ? "#eaecef" : "#16181d";
  const bg = normalizeColor(seeds.bg || seeds.surface, defBg);
  const bgLight = isLightColor(bg);
  const lineWeight = Math.min(0.28, Math.max(0.09, 0.08 + clampNum(seeds.contrast, 20, 100, 55) / 100 * 0.14));
  const sidebarBg = normalizeColor(seeds.sidebarBg, shiftHexLightness(bg, -0.028, bgLight ? 0.94 : 0.95), bg);
  const surface = normalizeColor(seeds.surfaceCard || seeds.panelBg || (seeds.bg ? seeds.surface : ""), shiftHexLightness(bg, bgLight ? -0.036 : 0.048, bgLight ? 0.95 : 0.98), bg);
  const surfaceRaised = normalizeColor(seeds.surfaceRaised, shiftHexLightness(bg, bgLight ? 0.018 : 0.085, bgLight ? 1 : 0.98), bg);
  const composerBg = normalizeColor(seeds.composerBg, bgLight ? mixHex("#ffffff", bg, 0.62) : shiftHexLightness(bg, 0.058, 0.98), bg);
  const rawAccent = normalizeColor(seeds.accent, defAccent, bg);
  const userBubbleBg = normalizeColor(seeds.userBubbleBg, bgLight ? mixHex(surface, rawAccent, 0.88) : mixHex(surfaceRaised, rawAccent, 0.85), bg);
  const text = ensureAccessibleInk(normalizeColor(seeds.text || seeds.ink, defText, bg), bg, WCAG_AA_NORMAL) || defText;
  const textMuted = normalizeColor(seeds.textMuted, ensureAccessibleInk(mixHex(text, bg, 0.66), bg, 3.8) || mixHex(text, bg, 0.66), bg);
  const acc = ensureAccessibleAccent(rawAccent, { minRatio: WCAG_AA_NORMAL });
  const accent = acc ? acc.accent : rawAccent;
  const onAccent = acc ? acc.onAccent : "#ffffff";
  const accentHover = ensureAccessibleForForeground(shiftHexLightness(accent, bgLight ? -0.07 : 0.07, 1.03), onAccent, WCAG_AA_NORMAL);
  const accentInk = ensureAccessibleInk(accent, bg, WCAG_AA_NORMAL) || accent;
  const line = normalizeColor(seeds.line, mixHex(text, bg, lineWeight), bg);
  const codeBg = normalizeColor(seeds.codeBg, shiftHexLightness(bg, bgLight ? -0.034 : 0.06, bgLight ? 0.9 : 0.95), bg);
  const link = ensureAccessibleInk(normalizeColor(seeds.link, accentInk, bg), bg, WCAG_AA_NORMAL) || accentInk;
  const success = normalizeColor(seeds.success || seeds.diffAdd, bgLight ? "#15803d" : "#4ade80", bg);
  const warning = normalizeColor(seeds.warning, bgLight ? "#b45309" : "#f59e0b", bg);
  const danger = normalizeColor(seeds.danger || seeds.diffDel, bgLight ? "#c63b3b" : "#f87171", bg);
  const syn = (seed, lightDef, darkDef, ratio = 4) => {
    const fb = bgLight ? lightDef : darkDef;
    return ensureAccessibleInk(normalizeColor(seed, fb, codeBg), codeBg, ratio) || fb;
  };
  return {
    bg,
    sidebarBg,
    surface,
    surfaceRaised,
    composerBg,
    userBubbleBg,
    text,
    textMuted,
    accent,
    accentHover,
    accentInk,
    onAccent,
    accentSoft: hexToRgba(accent, bgLight ? 0.13 : 0.18),
    accentLine: hexToRgba(accent, bgLight ? 0.34 : 0.42),
    line,
    link,
    codeBg,
    syntaxString: syn(seeds.syntaxString, "#1a7f37", "#98c379"),
    syntaxKeyword: syn(seeds.syntaxKeyword, "#9b2399", "#d896ff"),
    syntaxFunction: syn(seeds.syntaxFunction, accentInk, accentInk, 4.2),
    syntaxNumber: syn(seeds.syntaxNumber, "#9a5b00", "#e5b567"),
    syntaxComment: normalizeColor(seeds.syntaxComment, mixHex(text, codeBg, 0.56), codeBg),
    diffAdd: normalizeColor(seeds.diffAdd, success, bg),
    diffDel: normalizeColor(seeds.diffDel, danger, bg),
    success,
    warning,
    danger,
    contrastRatio: Number(contrastRatio(text, bg).toFixed(2)),
    accentContrastRatio: Number(contrastRatio(accent, onAccent).toFixed(2))
  };
}
function deriveOppositeSeedPalette(baseSeeds, targetScheme) {
  const accent = normalizeColor(baseSeeds.accent, targetScheme === "dark" ? "#1a88ff" : "#1783ff");
  const baseBg = normalizeColor(baseSeeds.bg || baseSeeds.surface, targetScheme === "dark" ? "#ffffff" : "#121212");
  const rgb = parseHexRgb(baseBg);
  const hsl = rgb ? rgbToHsl(rgb.r, rgb.g, rgb.b) : { h: 210, s: 0.08, l: 0.5 };
  const sat = Math.min(0.24, hsl.s);
  const oppBg = hslToRgb(hsl.h, sat, targetScheme === "dark" ? 0.1 : 0.975);
  const oppText = hslToRgb(hsl.h, Math.min(0.14, sat), targetScheme === "dark" ? 0.91 : 0.13);
  return derivePaletteFromSeeds({
    bg: rgbToHex(oppBg.r, oppBg.g, oppBg.b),
    accent,
    text: rgbToHex(oppText.r, oppText.g, oppText.b),
    diffAdd: baseSeeds.diffAdd,
    diffDel: baseSeeds.diffDel,
    contrast: baseSeeds.contrast
  }, targetScheme);
}
function isNormalizedSkin(skin) {
  return Boolean(skin && typeof skin === "object" && NORMALIZED_SKINS.has(skin));
}
function cloneSkin(skin) {
  const s = isNormalizedSkin(skin) ? skin : normalizeSkin(skin);
  return {
    ...s,
    tags: [...s.tags],
    palette: { light: { ...s.palette.light }, dark: { ...s.palette.dark } },
    typography: { ...s.typography },
    geometry: { ...s.geometry },
    material: { ...s.material },
    wallpaper: { ...s.wallpaper },
    sticker: { ...s.sticker },
    ambient: { ...s.ambient },
    sound: { ...s.sound }
  };
}
function normalizeSkin(raw = {}) {
  if (raw && typeof raw === "object" && NORMALIZED_SKINS.has(raw)) return raw;
  const src = asObj(raw);
  const id = sanitizeSkinId(src.id, "custom-skin");
  const pal = asObj(src.palette);
  const hasL = Boolean(pal.light && typeof pal.light === "object");
  const hasD = Boolean(pal.dark && typeof pal.dark === "object");
  const light = hasL ? derivePaletteFromSeeds(pal.light, "light") : hasD ? deriveOppositeSeedPalette(pal.dark, "light") : derivePaletteFromSeeds({}, "light");
  const dark = hasD ? derivePaletteFromSeeds(pal.dark, "dark") : hasL ? deriveOppositeSeedPalette(pal.light, "dark") : derivePaletteFromSeeds({}, "dark");
  const ty = asObj(src.typography), ge = asObj(src.geometry), ma = asObj(src.material);
  const wp = asObj(src.wallpaper), st = asObj(src.sticker), am = asObj(src.ambient), so = asObj(src.sound);
  const out = {
    format: SKIN_FORMAT,
    schemaVersion: SKIN_SCHEMA_VERSION,
    id,
    name: sanitizeShortText(src.name, 48, id === OFFICIAL_SKIN_ID ? "官方原版" : "自定义皮肤"),
    subtitle: sanitizeShortText(src.subtitle || src.description, 140, ""),
    author: sanitizeShortText(src.author, 40, "自定义"),
    version: sanitizeShortText(src.version, 24, "1.0.0"),
    tier: pickSet(VALID_TIERS, src.tier, src.builtin ? "simple" : "custom"),
    tags: Array.isArray(src.tags) ? src.tags.map((item) => sanitizeShortText(item, 18)).filter(Boolean).slice(0, 6) : [],
    builtin: src.builtin === true,
    appearance: pickSet(VALID_APPEARANCES, src.appearance, "auto"),
    palette: { light, dark },
    typography: {
      uiFont: pickSet(VALID_FONT_PRESETS, ty.uiFont, "default"),
      transcriptFont: pickSet(VALID_FONT_PRESETS, ty.transcriptFont, "default"),
      codeFont: pickSet(VALID_CODE_FONT_PRESETS, ty.codeFont, "default"),
      customUiFont: sanitizeCssFontName(ty.customUiFont),
      customTranscriptFont: sanitizeCssFontName(ty.customTranscriptFont),
      customCodeFont: sanitizeCssFontName(ty.customCodeFont)
    },
    geometry: {
      radiusScale: pickSet(VALID_RADIUS_SCALES, ge.radiusScale, "default"),
      composerStyle: pickSet(VALID_COMPOSER_STYLES, ge.composerStyle, "default"),
      bubbleStyle: pickSet(VALID_BUBBLE_STYLES, ge.bubbleStyle, "default"),
      borderWeight: pickSet(VALID_BORDER_WEIGHTS, ge.borderWeight, "hairline")
    },
    material: {
      surfaceStyle: pickSet(VALID_SURFACE_STYLES, ma.surfaceStyle, "solid"),
      sidebarOpacity: clampNum(ma.sidebarOpacity, 40, 100, 100),
      panelOpacity: clampNum(ma.panelOpacity, 50, 100, 100),
      composerOpacity: clampNum(ma.composerOpacity, 55, 100, 100),
      readingPlate: ma.readingPlate === true,
      readingPlateOpacity: clampNum(ma.readingPlateOpacity, 65, 98, 90),
      glassBlurPx: clampNum(ma.glassBlurPx, 0, 28, 14),
      homeExpressive: ma.homeExpressive !== false
    },
    wallpaper: {
      mode: pickSet(VALID_WALLPAPER_MODES, wp.mode, "none"),
      procedural: pickSet(VALID_PROCEDURAL_WALLPAPERS, wp.procedural, "none"),
      blobId: cleanBlobId(wp.blobId),
      assetName: sanitizeShortText(wp.assetName, 120, ""),
      fit: wp.fit === "contain" ? "contain" : "cover",
      focusX: clampNum(wp.focusX, 0, 100, 50),
      focusY: clampNum(wp.focusY, 0, 100, 35),
      opacity: clampNum(wp.opacity, 10, 100, 92),
      blurPx: clampNum(wp.blurPx, 0, 24, 0),
      dimOpacity: clampNum(wp.dimOpacity, 0, 80, 24),
      vignette: clampNum(wp.vignette, 0, 60, 18)
    },
    sticker: {
      enabled: st.enabled === true,
      blobId: cleanBlobId(st.blobId),
      assetName: sanitizeShortText(st.assetName, 120, ""),
      position: pickSet(VALID_STICKER_POSITIONS, st.position, "bottom-right"),
      sizePx: clampNum(st.sizePx, 72, 280, 148),
      opacity: clampNum(st.opacity, 15, 100, 88)
    },
    ambient: {
      effect: pickSet(VALID_AMBIENT_EFFECTS, am.effect, "none"),
      intensity: clampNum(am.intensity, 10, 100, 50)
    },
    sound: {
      preset: pickSet(VALID_SOUND_PRESETS, so.preset, "none"),
      enabled: so.enabled === true,
      volume: clampNum(so.volume, 0, 100, 50),
      onStart: so.onStart !== false,
      onComplete: so.onComplete !== false,
      onApproval: so.onApproval !== false,
      onError: so.onError !== false,
      startBlobId: cleanBlobId(so.startBlobId),
      completeBlobId: cleanBlobId(so.completeBlobId),
      approvalBlobId: cleanBlobId(so.approvalBlobId),
      errorBlobId: cleanBlobId(so.errorBlobId),
      startAssetName: sanitizeShortText(so.startAssetName, 120, ""),
      completeAssetName: sanitizeShortText(so.completeAssetName, 120, ""),
      approvalAssetName: sanitizeShortText(so.approvalAssetName, 120, ""),
      errorAssetName: sanitizeShortText(so.errorAssetName, 120, "")
    },
    customCss: typeof src.customCss === "string" ? src.customCss.slice(0, 20 * 1024) : "",
    updatedAt: typeof src.updatedAt === "string" ? src.updatedAt : ""
  };
  NORMALIZED_SKINS.add(out);
  return out;
}
function normalizePreferences(raw = {}) {
  const src = asObj(raw);
  const favs = Array.isArray(src.favoriteSkinIds) ? [...new Set(src.favoriteSkinIds.map((id) => sanitizeSkinId(id, "")).filter(Boolean))].slice(0, 64) : [];
  return {
    accentOverrideMode: src.accentOverrideMode === "tweaks" ? "tweaks" : "skin",
    quickSwitcherMode: ["auto", "always", "hidden"].includes(src.quickSwitcherMode) ? src.quickSwitcherMode : "auto",
    quickSwitcherCollapsed: src.quickSwitcherCollapsed === true,
    favoriteSkinIds: favs,
    soundMuted: src.soundMuted === true,
    dismissedOnboarding: src.dismissedOnboarding === true,
    composerEffect: src.composerEffect === "snow" ? "snow" : "none"
  };
}
function serializeSkinForExport(skin, { includeBlobIds = false } = {}) {
  const clone = cloneSkin(skin);
  clone.builtin = false;
  if (!includeBlobIds) {
    clone.wallpaper.blobId = "";
    clone.sticker.blobId = "";
    clone.sound.startBlobId = clone.sound.completeBlobId = clone.sound.approvalBlobId = clone.sound.errorBlobId = "";
  }
  return clone;
}
function encodeSkinShareCode(skin) {
  const payload = serializeSkinForExport(skin, { includeBlobIds: false });
  delete payload.updatedAt;
  return `${SKIN_SHARE_PREFIX}${utf8ToBase64Url(JSON.stringify(payload))}`;
}
function unwrapCodeFence(rawText) {
  const trimmed = String(rawText || "").trim();
  const fence = trimmed.match(/^```[a-zA-Z0-9_-]*\s*\n?([\s\S]*?)\n?```$/);
  return fence ? fence[1].trim() : trimmed;
}
function parseJsonLenient(text) {
  try {
    return JSON.parse(text);
  } catch {
  }
  let out = "", inStr = false, esc = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i], next = text[i + 1];
    if (inStr) {
      out += ch;
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      out += ch;
      continue;
    }
    if (ch === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") i += 1;
      out += "\n";
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i += 1;
      i += 1;
      continue;
    }
    out += ch;
  }
  return JSON.parse(out.replace(/,\s*([}\]])/g, "$1"));
}
function buildImportedSkin({ idPrefix, name, subtitle, author, variant, seeds, tags, extra = {} }) {
  const primary = derivePaletteFromSeeds(seeds, variant);
  const opposite = deriveOppositeSeedPalette(seeds, variant === "dark" ? "light" : "dark");
  const id = sanitizeSkinId(`${idPrefix}-${name}-${Date.now().toString(36).slice(-4)}`, `${idPrefix}-imported`);
  return normalizeSkin({
    id,
    name,
    subtitle,
    author,
    tier: "custom",
    tags,
    appearance: variant,
    palette: variant === "dark" ? { light: opposite, dark: primary } : { light: primary, dark: opposite },
    ...extra
  });
}
function parseCodexThemeString(rawText, { fallbackName = "Codex 导入主题" } = {}) {
  const trimmed = unwrapCodeFence(rawText);
  if (!trimmed) return { ok: false, error: "主题文本为空，请粘贴后再试" };
  let parsed;
  try {
    parsed = parseJsonLenient(trimmed.startsWith(CODEX_THEME_PREFIX) ? trimmed.slice(CODEX_THEME_PREFIX.length).trim() : trimmed);
  } catch {
    return { ok: false, error: "Codex 主题 JSON 格式无效，请检查是否复制完整" };
  }
  if (!parsed?.theme || typeof parsed.theme !== "object") return { ok: false, error: "缺少 Codex 主题核心字段（theme）" };
  const t = parsed.theme, sem = asObj(t.semanticColors), fonts = asObj(t.fonts);
  const bgHex = normalizeColor(t.surface || t.bg || t.background, "");
  const variant = parsed.variant === "light" || parsed.variant === "dark" ? parsed.variant : isLightColor(bgHex || "#1e1e2e") ? "light" : "dark";
  const label = sanitizeShortText(parsed.name || parsed.codeThemeId || fallbackName, 44, fallbackName);
  const uiFont = sanitizeCssFontName(fonts.ui), codeFont = sanitizeCssFontName(fonts.code);
  const glass = t.opaqueWindows === false;
  return {
    ok: true,
    source: "codex-theme-v1",
    skin: buildImportedSkin({
      idPrefix: "codex",
      name: `Codex · ${label}`,
      subtitle: `从 Codex 社区主题导入（${variant === "dark" ? "深色" : "浅色"}基准，已自动补齐双色）`,
      author: "Codex 社区",
      variant,
      tags: ["Codex 导入", variant === "dark" ? "深色" : "浅色"],
      seeds: {
        bg: bgHex || (variant === "dark" ? "#1e1e2e" : "#ffffff"),
        text: normalizeColor(t.ink || t.foreground || t.text, variant === "dark" ? "#eaecef" : "#181a1f"),
        accent: normalizeColor(t.accent || t.primary, variant === "dark" ? "#5899ff" : "#2563eb"),
        contrast: t.contrast,
        diffAdd: sem.diffAdded,
        diffDel: sem.diffRemoved,
        warning: sem.skill
      },
      extra: {
        typography: { uiFont: uiFont ? "custom" : "default", transcriptFont: uiFont ? "custom" : "default", codeFont: codeFont ? "custom" : "default", customUiFont: uiFont, customTranscriptFont: uiFont, customCodeFont: codeFont },
        geometry: { radiusScale: "soft", composerStyle: glass ? "floating" : "default" },
        material: { surfaceStyle: glass ? "glass" : "solid", sidebarOpacity: glass ? 86 : 100, composerOpacity: glass ? 90 : 100 }
      }
    })
  };
}
function findVsCodeTokenColor(tokenColors, targetScopes) {
  if (!Array.isArray(tokenColors)) return "";
  for (const rule of tokenColors) {
    const fg = rule?.settings?.foreground;
    if (!fg) continue;
    const scopes = Array.isArray(rule.scope) ? rule.scope : typeof rule.scope === "string" ? rule.scope.split(",").map((s) => s.trim()) : [];
    if (scopes.some((sc) => targetScopes.some((t) => sc === t || sc.startsWith(`${t}.`)))) return fg;
  }
  return "";
}
function parseVsCodeThemeJson(parsed, { fallbackName = "VS Code 导入主题" } = {}) {
  if (!parsed?.colors || typeof parsed.colors !== "object") return { ok: false, error: "缺少 VS Code 主题 colors 字段" };
  const c = parsed.colors;
  const pick = (keys, bg2 = "") => {
    for (const k of keys) {
      if (typeof c[k] === "string" && c[k].trim()) {
        const hex = normalizeColor(c[k], "", bg2);
        if (hex) return hex;
      }
    }
    return "";
  };
  const typeRaw = String(parsed.type || "").toLowerCase();
  const bg = pick(["editor.background", "sideBar.background", "panel.background"]) || (typeRaw.includes("light") ? "#ffffff" : "#1e1e2e");
  const variant = typeRaw.includes("light") ? "light" : typeRaw.includes("dark") ? "dark" : isLightColor(bg) ? "light" : "dark";
  const label = sanitizeShortText(parsed.name || parsed.label || fallbackName, 44, fallbackName);
  const tc = parsed.tokenColors;
  return {
    ok: true,
    source: "vscode-theme",
    skin: buildImportedSkin({
      idPrefix: "vscode",
      name: label.startsWith("VS Code") ? label : `VS Code · ${label}`,
      subtitle: `从 VS Code 颜色主题导入（${variant === "dark" ? "深色" : "浅色"}基准，已自动适配可读性）`,
      author: sanitizeShortText(parsed.author, 32, "VS Code 主题"),
      variant,
      tags: ["VS Code 导入", variant === "dark" ? "深色" : "浅色"],
      seeds: {
        bg,
        sidebarBg: pick(["sideBar.background", "activityBar.background"], bg),
        surfaceCard: pick(["editorWidget.background", "panel.background", "tab.activeBackground", "sideBarSectionHeader.background"], bg),
        surfaceRaised: pick(["dropdown.background", "menu.background", "editorHoverWidget.background"], bg),
        composerBg: pick(["input.background", "editorWidget.background"], bg),
        userBubbleBg: pick(["list.activeSelectionBackground", "editor.selectionBackground"], bg),
        text: pick(["editor.foreground", "foreground", "sideBar.foreground"], bg) || (variant === "dark" ? "#e6edf6" : "#181a1f"),
        textMuted: pick(["descriptionForeground", "editorLineNumber.foreground", "tab.inactiveForeground"], bg),
        accent: pick(["button.background", "activityBarBadge.background", "focusBorder", "textLink.foreground", "statusBar.background", "badge.background"], bg) || (variant === "dark" ? "#5899ff" : "#2563eb"),
        line: pick(["panel.border", "sideBar.border", "editorGroup.border", "input.border"], bg),
        codeBg: pick(["textCodeBlock.background", "terminal.background", "editorGutter.background"], bg),
        diffAdd: pick(["gitDecoration.addedResourceForeground", "editorGutter.addedBackground"], bg),
        diffDel: pick(["gitDecoration.deletedResourceForeground", "editorGutter.deletedBackground"], bg),
        syntaxString: findVsCodeTokenColor(tc, ["string"]),
        syntaxKeyword: findVsCodeTokenColor(tc, ["keyword", "storage.type"]),
        syntaxFunction: findVsCodeTokenColor(tc, ["entity.name.function", "support.function"]),
        syntaxNumber: findVsCodeTokenColor(tc, ["constant.numeric"]),
        syntaxComment: findVsCodeTokenColor(tc, ["comment"])
      },
      extra: { geometry: { radiusScale: "soft", composerStyle: "floating" } }
    })
  };
}
function parseYamlLikePalette(rawText) {
  const map = {};
  for (const line of unwrapCodeFence(rawText).split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const m = t.match(/^([a-zA-Z0-9_-]+)\s*:\s*(?:"([^"]*)"|'([^']*)'|(#?[0-9a-fA-F]{3,8}|[^#\n]+?))\s*(?:#.*)?$/);
    if (m) {
      const val = (m[2] ?? m[3] ?? m[4] ?? "").trim();
      if (val) map[m[1]] = val;
    }
  }
  return map.base00 || map.BASE00 ? map : null;
}
function parseBase16Theme(rawInput, { fallbackName = "Base16 配色" } = {}) {
  const obj = rawInput && typeof rawInput === "object" ? rawInput : typeof rawInput === "string" ? parseYamlLikePalette(rawInput) : null;
  if (!obj) return { ok: false, error: "未检测到 Base16 / Base24 色板字段（base00–base0F）" };
  const pal = obj.palette && (obj.palette.base00 || obj.palette.BASE00) ? obj.palette : obj;
  const b = (k) => normalizeColor(pal[k] ?? pal[k.toUpperCase()], "");
  const bg = b("base00"), text = b("base05") || b("base06"), accent = b("base0D") || b("base16") || b("base0E") || b("base0C") || b("base08");
  if (!bg || !text && !accent) return { ok: false, error: "Base16 / Base24 色板缺少 base00 / base05 / base0D 核心色值" };
  const isBase24 = Boolean(b("base10") || b("base11") || b("base12") || b("base16") || b("base17"));
  const variant = obj.variant === "light" || obj.variant === "dark" ? obj.variant : isLightColor(bg) ? "light" : "dark";
  const tagLabel = isBase24 ? "Base24" : "Base16";
  const label = sanitizeShortText(obj.scheme || obj.name || fallbackName, 44, fallbackName);
  return {
    ok: true,
    source: isBase24 ? "base24" : "base16",
    skin: buildImportedSkin({
      idPrefix: tagLabel.toLowerCase(),
      name: label,
      subtitle: `从 ${tagLabel} 色板导入（${variant === "dark" ? "深色" : "浅色"}基准，已自动补齐双色）`,
      author: sanitizeShortText(obj.author, 32, `${tagLabel} 色板`),
      variant,
      tags: [`${tagLabel} 导入`, variant === "dark" ? "深色" : "浅色"],
      seeds: {
        bg,
        sidebarBg: b("base10") || b("base01") || void 0,
        surfaceCard: b("base01") || void 0,
        surfaceRaised: b("base02") || void 0,
        composerBg: b("base01") || void 0,
        userBubbleBg: b("base02") || void 0,
        line: b("base02") || b("base03") || void 0,
        text: text || (variant === "dark" ? "#e6edf6" : "#181a1f"),
        textMuted: b("base04") || b("base03") || void 0,
        accent: accent || (variant === "dark" ? "#5899ff" : "#2563eb"),
        codeBg: b("base10") || b("base01") || void 0,
        danger: b("base12") || b("base08") || void 0,
        diffDel: b("base12") || b("base08") || void 0,
        syntaxNumber: b("base09") || void 0,
        warning: b("base13") || b("base0A") || void 0,
        success: b("base14") || b("base0B") || void 0,
        diffAdd: b("base14") || b("base0B") || void 0,
        syntaxString: b("base14") || b("base0B") || void 0,
        syntaxFunction: b("base16") || b("base0D") || b("base0C") || void 0,
        syntaxKeyword: b("base17") || b("base0E") || void 0,
        syntaxComment: b("base03") || void 0
      }
    })
  };
}
var parseBase24Theme = parseBase16Theme;
function parseSimplePaletteObject(parsed) {
  const bg = normalizeColor(parsed.bg || parsed.background || parsed.surface, "");
  const accent = normalizeColor(parsed.accent || parsed.primary || parsed.brand, "");
  const text = normalizeColor(parsed.text || parsed.foreground || parsed.ink, "");
  if (!bg && !accent) return null;
  const resolvedBg = bg || (isLightColor(text || "#ffffff") ? "#14161c" : "#ffffff");
  const variant = parsed.appearance === "light" || parsed.appearance === "dark" ? parsed.appearance : isLightColor(resolvedBg) ? "light" : "dark";
  return buildImportedSkin({
    idPrefix: "palette",
    name: sanitizeShortText(parsed.name || parsed.title || "导入配色皮肤", 44, "导入配色皮肤"),
    subtitle: sanitizeShortText(parsed.subtitle || parsed.description, 120, "由简易色板 JSON 自动生成双色皮肤"),
    author: sanitizeShortText(parsed.author, 32, "自定义导入"),
    variant,
    tags: ["配色导入", variant === "dark" ? "深色" : "浅色"],
    seeds: {
      bg: resolvedBg,
      sidebarBg: normalizeColor(parsed.sidebarBg || parsed.sidebar, ""),
      surfaceCard: normalizeColor(parsed.surfaceCard || parsed.card || parsed.panel, ""),
      text: text || (variant === "dark" ? "#eef2f8" : "#181a1f"),
      accent: accent || (variant === "dark" ? "#5899ff" : "#2563eb")
    }
  });
}
function decodeSkinShareCode(rawText) {
  const trimmed = unwrapCodeFence(rawText);
  if (!trimmed) return { ok: false, error: "内容为空：请粘贴分享码、Codex / VS Code / Base16 主题或 JSON" };
  if (trimmed.startsWith(CODEX_THEME_PREFIX)) return parseCodexThemeString(trimmed);
  if (trimmed.startsWith(SKIN_SHARE_PREFIX)) {
    try {
      const parsed = JSON.parse(base64UrlToUtf8(trimmed.slice(SKIN_SHARE_PREFIX.length).trim()));
      if (!parsed || typeof parsed !== "object") return { ok: false, error: "分享码内容不是有效的皮肤对象" };
      return { ok: true, source: "kimi-skin-v1", skin: normalizeSkin({ ...parsed, builtin: false, tier: "custom" }) };
    } catch {
      return { ok: false, error: "分享码解码失败，请确认已复制完整（以 kimi-skin-v1: 开头）" };
    }
  }
  if (trimmed.startsWith("{")) {
    let parsed;
    try {
      parsed = parseJsonLenient(trimmed);
    } catch {
      return { ok: false, error: "JSON 格式有误，请检查括号与引号是否完整" };
    }
    if (!parsed || typeof parsed !== "object") return { ok: false, error: "JSON 内容必须是一个对象" };
    if (parsed.theme && !parsed.palette) return parseCodexThemeString(trimmed);
    if (parsed.colors && typeof parsed.colors === "object" && !parsed.palette) return parseVsCodeThemeJson(parsed);
    if (parsed.base00 || parsed.BASE00 || parsed.palette?.base00 || parsed.palette?.BASE00) return parseBase16Theme(parsed);
    if (parsed.palette || parsed.customCss || parsed.format === SKIN_FORMAT) {
      return { ok: true, source: "json", skin: normalizeSkin({ ...parsed, builtin: false, tier: "custom" }) };
    }
    const simple = parseSimplePaletteObject(parsed);
    if (simple) return { ok: true, source: "palette-json", skin: simple };
    if (parsed.name) return { ok: true, source: "json", skin: normalizeSkin({ ...parsed, builtin: false, tier: "custom" }) };
    return { ok: false, error: "未识别到皮肤配色字段（支持 skin.json、VS Code colors、Codex theme 或 Base16 色板）" };
  }
  if (/(?:^|\n)\s*base00\s*:/i.test(trimmed)) return parseBase16Theme(trimmed);
  return { ok: false, error: "无法识别该格式：支持 kimi-skin-v1:...、codex-theme-v1:{...}、VS Code 主题 JSON、Base16/Base24 YAML/JSON 或 skin.json" };
}
function buildAiSkinPromptTemplate() {
  return [
    "请帮我为 KimiCode+「外观与皮肤」设计一套专属主题皮肤，并直接输出合法 JSON（用 ```json 包裹），我粘贴回「导入」页即可生效。",
    "",
    "我的风格需求：【替换为想要的风格，如：京都抹茶和纸 / 赛博雨夜 / 奶油拿铁 / 红白机复古】",
    "设计要求：同时提供 palette.light 与 palette.dark，保证文字清晰易读，界面层次分明；customCss 禁止 @import 或外链 URL。",
    "",
    JSON.stringify({
      format: SKIN_FORMAT,
      schemaVersion: SKIN_SCHEMA_VERSION,
      id: "my-custom-skin",
      name: "我的专属皮肤",
      subtitle: "一句话描述皮肤氛围",
      author: "我",
      appearance: "auto",
      palette: {
        light: { bg: "#fbf8f3", sidebarBg: "#f2ede4", surface: "#efe8dc", composerBg: "#fffdf9", userBubbleBg: "#ece2d4", text: "#1f1b16", accent: "#c65d3b" },
        dark: { bg: "#171614", sidebarBg: "#11100e", surface: "#211f1c", composerBg: "#201e1b", userBubbleBg: "#2c2823", text: "#f2eee6", accent: "#e28362" }
      },
      typography: { uiFont: "humanist", transcriptFont: "serif", codeFont: "jetbrains" },
      geometry: { radiusScale: "soft", composerStyle: "floating", bubbleStyle: "pill", borderWeight: "hairline" },
      material: { surfaceStyle: "glass", sidebarOpacity: 88, composerOpacity: 92, readingPlate: true, readingPlateOpacity: 90, homeExpressive: true },
      wallpaper: { mode: "procedural", procedural: "aurora-glass", opacity: 88, dimOpacity: 20, vignette: 16 },
      ambient: { effect: "stardust", intensity: 40 },
      customCss: ""
    }, null, 2)
  ].join("\n");
}

// plugins/tweaks-src/src/model/skin-css.js
var FONT_STACKS = {
  ui: {
    humanist: '"Inter","SF Pro Text","PingFang SC","Noto Sans SC","Microsoft YaHei UI",system-ui,sans-serif',
    serif: '"Newsreader","Source Serif 4","Songti SC","Noto Serif SC",Georgia,serif',
    mono: '"JetBrains Mono","SF Mono","Cascadia Mono",Menlo,Consolas,monospace'
  },
  code: {
    jetbrains: '"JetBrains Mono","SF Mono",Menlo,Consolas,monospace',
    fira: '"Fira Code","Cascadia Code","SF Mono",Menlo,monospace',
    mono: 'ui-monospace,"SF Mono",Menlo,Consolas,monospace'
  }
};
var RADIUS_TABLES = {
  sharp: ["2px", "3px", "4px", "6px", "8px", "8px"],
  soft: ["6px", "8px", "12px", "16px", "20px", "22px"],
  superellipse: ["6px", "10px", "14px", "18px", "24px", "30px"]
};
var SKIN_HOT_VAR_NAMES = Object.freeze([
  "--ekds-wp-opacity",
  "--ekds-wp-blur",
  "--ekds-wp-inset",
  "--ekds-wp-dim",
  "--ekds-wp-home-dim",
  "--ekds-wp-vignette",
  "--ekds-wp-home-vignette",
  "--ekds-wp-pos-x",
  "--ekds-wp-pos-y",
  "--ekds-sidebar-alpha",
  "--ekds-panel-alpha",
  "--ekds-composer-alpha",
  "--ekds-reading-alpha",
  "--ekds-reading-bubble-alpha"
]);
var SKIN_CSS_CACHE = /* @__PURE__ */ new Map();
var SKIN_REF_CACHE = /* @__PURE__ */ new WeakMap();
var MAX_SKIN_CSS_CACHE = 96;
var skinCacheHits = 0;
var skinCacheMisses = 0;
function clearSkinStylesheetCache() {
  SKIN_CSS_CACHE.clear();
  SKIN_REF_CACHE = /* @__PURE__ */ new WeakMap();
  skinCacheHits = 0;
  skinCacheMisses = 0;
}
function getSkinStylesheetCacheStats() {
  return { size: SKIN_CSS_CACHE.size, hits: skinCacheHits, misses: skinCacheMisses };
}
function resolveFontStack(kind, preset, customName) {
  if (preset === "custom" && customName) {
    const fb = kind === "code" ? FONT_STACKS.code.mono : FONT_STACKS.ui.humanist;
    return customName.includes(",") ? `${customName},${fb}` : `"${customName.replace(/"/g, "")}",${fb}`;
  }
  const table = kind === "code" ? FONT_STACKS.code : FONT_STACKS.ui;
  return table[preset] || "";
}
function computeSkinHotVars(skin) {
  if (!skin || skin.id === OFFICIAL_SKIN_ID) return null;
  const wp = skin.wallpaper || {};
  const mat = skin.material || {};
  const blurPx = Number(wp.blurPx) || 0;
  const dim = Number(wp.dimOpacity ?? 24);
  const vignette = Number(wp.vignette ?? 18) / 100;
  const readingAlpha = Number(mat.readingPlateOpacity ?? 90);
  return {
    "--ekds-wp-opacity": (Number(wp.opacity ?? 92) / 100).toFixed(2),
    "--ekds-wp-blur": `${blurPx}px`,
    "--ekds-wp-inset": blurPx > 0 ? `-${Math.min(28, blurPx * 2)}px` : "0px",
    "--ekds-wp-dim": `${Math.round(dim)}%`,
    "--ekds-wp-home-dim": `${Math.round(Math.max(0, dim - 12))}%`,
    "--ekds-wp-vignette": vignette.toFixed(2),
    "--ekds-wp-home-vignette": (vignette * 0.7).toFixed(2),
    "--ekds-wp-pos-x": `${Number(wp.focusX ?? 50)}%`,
    "--ekds-wp-pos-y": `${Number(wp.focusY ?? 35)}%`,
    "--ekds-sidebar-alpha": `${Number(mat.sidebarOpacity ?? 100)}%`,
    "--ekds-panel-alpha": `${Number(mat.panelOpacity ?? 100)}%`,
    "--ekds-composer-alpha": `${Number(mat.composerOpacity ?? 100)}%`,
    "--ekds-reading-alpha": `${readingAlpha}%`,
    "--ekds-reading-bubble-alpha": `${Math.min(98, readingAlpha + 4)}%`
  };
}
var VAR_GROUPS = [
  [["color-bg", "color-surface-sunken", "paper", "surface-sunken", "ekdp-bg", "ekds-bg"], (t) => t.bg],
  [["color-bg-secondary", "color-surface", "color-well", "panel", "surface", "ekdp-bg-secondary"], (t) => t.surface],
  [["color-bg-elevated", "color-surface-raised", "color-surface-elevated", "color-surface-overlay", "panel2", "surface-raised", "ekdp-surface", "ekdp-surface-elevated", "ekds-surface"], (t) => t.surfaceRaised],
  [["color-sidebar-bg"], (t) => t.sidebarBg],
  [["color-composer-bg", "ekd-composer-bg"], (t) => t.composerBg],
  [["color-composer-focus-line", "ekd-composer-focus", "markdown-quote-rule-color"], (t) => t.accentLine],
  [["color-user-bubble-bg"], (t) => t.userBubbleBg],
  [["color-text", "color-text-primary", "text-primary", "color-fg", "fg", "color-send-bg", "markdown-text-color", "ink", "ekdp-text", "ekds-text"], (t) => t.text],
  [["color-send-icon"], (t) => t.bg],
  [["color-text-strong", "ink-strong"], (t, d) => d ? "#ffffff" : t.text],
  [["color-text-secondary", "color-text-muted", "ink-muted", "ekdp-text-secondary", "ekds-muted"], (t) => t.textMuted],
  [["color-line", "color-border", "markdown-border-color", "line", "ekdp-line", "ekds-line"], (t) => t.line],
  [["color-link"], (t) => t.link],
  [["color-link-hover"], (t) => t.accentHover],
  [["color-send-bg-hover"], (t) => t.accent],
  [["color-success"], (t) => t.success],
  [["color-warning"], (t) => t.warning],
  [["color-danger"], (t) => t.danger],
  [["color-diff-add-fg"], (t) => t.diffAdd],
  [["color-diff-del-fg"], (t) => t.diffDel],
  [["markdown-code-background"], (t) => t.codeBg],
  [["markdown-syntax-string-color", "color-syntax-string"], (t) => t.syntaxString],
  [["markdown-syntax-keyword-color", "color-syntax-keyword"], (t) => t.syntaxKeyword],
  [["markdown-syntax-function-color", "markdown-syntax-heading-color", "markdown-syntax-property-color"], (t) => t.syntaxFunction],
  [["markdown-syntax-number-color", "color-syntax-number"], (t) => t.syntaxNumber],
  [["markdown-syntax-comment-color"], (t) => t.syntaxComment]
];
var ACCENT_GROUPS = [
  [["color-accent", "blue", "accent", "ekdp-accent", "ekds-accent"], (t) => t.accent],
  [["color-accent-hover", "accent-hover"], (t) => t.accentHover],
  [["color-accent-soft", "accent-soft"], (t) => t.accentSoft],
  [["color-accent-bd", "accent-line"], (t) => t.accentLine],
  [["color-text-on-accent", "ekdp-text-on-accent"], (t) => t.onAccent],
  [["accent-ink"], (t) => t.accentInk]
];
function emitVarGroups(groups, t, isDark, out) {
  for (const [names, fn] of groups) {
    const val = fn(t, isDark);
    for (const n of names) out.push(`--${n}:${val};`);
  }
}
function buildSchemeTokenLines(t, scheme, includeAccent) {
  const d = scheme === "dark";
  const lineStrong = mixHex(t.text, t.bg, d ? 0.3 : 0.28);
  const hoverBg = hexToRgba(t.text, d ? 0.06 : 0.045);
  const selectedBg = hexToRgba(t.accent, d ? 0.16 : 0.1);
  const selectedHover = hexToRgba(t.accent, d ? 0.22 : 0.15);
  const textFaint = mixHex(t.textMuted, t.bg, 0.74);
  const inlineCode = hexToRgba(t.text, d ? 0.1 : 0.06);
  const out = [];
  emitVarGroups(VAR_GROUPS, t, d, out);
  out.push(
    `--color-bg-translucent:${hexToRgba(t.bg, 0.74)};`,
    `--color-menu-bg:${hexToRgba(t.surfaceRaised, 0.96)};`,
    `--color-composer-line:${hexToRgba(t.text, d ? 0.16 : 0.14)};`,
    `--color-inline-code-bg:${inlineCode};--markdown-inline-code-background:${inlineCode};`,
    `--color-text-faint:${textFaint};--ink-faint:${textFaint};--ekdp-text-muted:${textFaint};--ekds-faint:${textFaint};`,
    `--color-line-strong:${lineStrong};--ekdp-border:${lineStrong};`,
    `--color-hover:${hoverBg};--ekdp-hover:${hoverBg};`,
    `--color-selected:${selectedBg};--color-selected-hover:${selectedHover};--color-active:${selectedHover};--ekdp-active:${selectedHover};`,
    `--color-diff-add-bg:${hexToRgba(t.diffAdd, d ? 0.16 : 0.12)};--color-diff-del-bg:${hexToRgba(t.diffDel, d ? 0.16 : 0.12)};`,
    `--markdown-code-header-background:${hexToRgba(t.codeBg, 0.94)};`,
    `--kbm-text:${t.text};--kbm-muted:${t.textMuted};--kbm-line:${t.line};--kbm-bg:${t.surfaceRaised};--kbm-hover:${hoverBg};--kbm-mark:${t.warning};--kbm-danger:${t.danger};`,
    d ? `--ekdp-snow-core:${mixHex("#ffffff", t.accent, 0.88)};--ekdp-snow-halo:${hexToRgba(mixHex("#ffffff", t.accent, 0.6), 0.36)};` : `--ekdp-snow-core:${mixHex(t.accent, t.textMuted, 0.38)};--ekdp-snow-halo:${hexToRgba(mixHex(t.bg, "#ffffff", 0.45), 0.88)};`
  );
  if (includeAccent) {
    emitVarGroups(ACCENT_GROUPS, t, d, out);
    out.push(
      `--p-selection:${hexToRgba(t.accent, d ? 0.28 : 0.2)};`,
      `--color-code-selection:${hexToRgba(t.accent, d ? 0.3 : 0.22)};`,
      `--kbm-accent:${t.accent};--kbm-accent-soft:${t.accentSoft};`
    );
  }
  return out.join("");
}
function buildMonitorTokenLines(t, scheme, includeAccent) {
  const d = scheme === "dark";
  const textTertiary = mixHex(t.textMuted, t.bg, 0.82);
  const textQuaternary = mixHex(t.textMuted, t.bg, 0.68);
  const out = [
    `color-scheme:${d ? "dark" : "light"};`,
    `--ksb-text:${t.text};`,
    `--ksb-text-secondary:${t.textMuted};`,
    `--ksb-text-tertiary:${textTertiary};`,
    `--ksb-text-quaternary:${textQuaternary};`,
    `--ksb-fill-1:${hexToRgba(t.surface, d ? 0.9 : 0.88)};`,
    `--ksb-fill-2:${hexToRgba(t.surfaceRaised, 0.94)};`,
    `--ksb-fill-2-hover:${hexToRgba(t.accent, d ? 0.18 : 0.12)};`,
    `--ksb-surface:${t.surfaceRaised};`,
    `--ksb-border:${t.line};`,
    `--ksb-green:${t.success};--ksb-orange:${t.warning};--ksb-danger:${t.danger};`
  ];
  if (includeAccent) {
    out.push(
      `--ksb-accent:${t.accent};--ksb-accent-hover:${t.accentHover};--ksb-accent-bg:${t.accentSoft};`
    );
  }
  return out.join("");
}
function buildPaletteLayer(skin, includeAccent) {
  const lightVars = `color-scheme:light;${buildSchemeTokenLines(skin.palette.light, "light", includeAccent)}`;
  const darkVars = `color-scheme:dark;${buildSchemeTokenLines(skin.palette.dark, "dark", includeAccent)}`;
  const lightMonitorVars = buildMonitorTokenLines(skin.palette.light, "light", includeAccent);
  const darkMonitorVars = buildMonitorTokenLines(skin.palette.dark, "dark", includeAccent);
  const S2 = 'html[data-ekdp-skin-active="1"][data-ekdp-skin-id]';
  const TARGETS = ':is(.ekd-root,[data-ekdp-scheme],.ekdp-slot,.ekd-settings-mount,.settings-dialog,[data-ekdp-skin-studio="1"],[data-ekdp-skin-quick-switcher="1"])';
  const MONITOR = ":is(#ksb-widget,#ksb-walk)";
  const DARK_HTML = `:is([data-color-scheme="dark"],[data-theme="dark"],.dark,.theme-dark)`;
  const LIGHT_HTML = `:is([data-color-scheme="light"],[data-theme="light"],.light,.theme-light)`;
  const SYSTEM_HTML = `:not([data-color-scheme="light"]):not([data-color-scheme="dark"]):not([data-theme="light"]):not([data-theme="dark"]):not(.light):not(.dark):not(.theme-light):not(.theme-dark)`;
  const readabilityCss = `${S2} body{background-color:var(--color-bg);color:var(--color-text);}
${S2} :where(.settings-dialog,.ekd-settings-mount,.pt-shell,aside.session-info,[data-ekds-region="right-panel"]){background-color:var(--color-bg);color:var(--color-text);}
${S2} #ksb-widget{background:var(--ksb-fill-1)!important;border:1px solid var(--ksb-border);color:var(--ksb-text-secondary);}
${S2} #ksb-widget .ksb-title{color:var(--ksb-text-secondary);}
${S2} :where(.composer,.composer-card,.composer-wrap,.composer-box,.composer-shell,[data-ekds-region="composer"]){color:var(--color-text);}
${S2} :where(.composer,.composer-card,.composer-wrap,.composer-box,.composer-shell,[data-ekds-region="composer"]) :where(textarea,input:not([type="checkbox"]):not([type="radio"]),[contenteditable="true"],.ProseMirror,.tiptap,.ProseMirror p,.tiptap p){color:var(--color-text)!important;caret-color:var(--color-accent);}
${S2} :where(.composer,.composer-card,.composer-wrap,.composer-box,.composer-shell,[data-ekds-region="composer"]) :where(textarea::placeholder,input::placeholder,.is-editor-empty::before,[data-placeholder]::before){color:var(--color-text-muted)!important;opacity:.82;}`;
  if (skin.appearance === "light") {
    return `${S2},${S2} ${TARGETS},${S2}${DARK_HTML},${S2}${DARK_HTML} ${TARGETS}{${lightVars}}
${S2} ${MONITOR},${S2}${DARK_HTML} ${MONITOR}{${lightMonitorVars}}
${readabilityCss}`;
  }
  if (skin.appearance === "dark") {
    return `${S2},${S2} ${TARGETS},${S2}${LIGHT_HTML},${S2}${LIGHT_HTML} ${TARGETS}{${darkVars}}
${S2} ${MONITOR},${S2}${LIGHT_HTML} ${MONITOR}{${darkMonitorVars}}
${readabilityCss}`;
  }
  return `${S2},${S2} ${TARGETS},${S2}${LIGHT_HTML},${S2}${LIGHT_HTML} ${TARGETS}{${lightVars}}
${S2} ${MONITOR},${S2}${LIGHT_HTML} ${MONITOR}{${lightMonitorVars}}
${S2}${DARK_HTML},${S2}${DARK_HTML} ${TARGETS},${S2} .ekd-root[data-color-scheme="dark"],${S2} .ekd-root[data-color-scheme="dark"] ${TARGETS}{${darkVars}}
${S2}${DARK_HTML} ${MONITOR},${S2} .ekd-root[data-color-scheme="dark"] ${MONITOR}{${darkMonitorVars}}
@media(prefers-color-scheme:dark){${S2}${SYSTEM_HTML},${S2}${SYSTEM_HTML} ${TARGETS}{${darkVars}}${S2}${SYSTEM_HTML} ${MONITOR}{${darkMonitorVars}}}
${readabilityCss}`;
}
function buildComposerEffectCss(effect) {
  if (effect !== "snow") return "";
  return `:where(html[data-ekdp-composer-effect="snow"]){--ekdp-snow-core:rgba(100,116,139,.66);--ekdp-snow-halo:rgba(255,255,255,.88);}
:where(html[data-ekdp-composer-effect="snow"]:is([data-color-scheme="dark"],[data-theme="dark"],.dark,.theme-dark),html[data-ekdp-composer-effect="snow"][data-ekdp-effective-scheme="dark"]){--ekdp-snow-core:rgba(241,245,249,.94);--ekdp-snow-halo:rgba(226,232,240,.36);}
html[data-ekdp-composer-effect="snow"] :where(.composer-card,.composer,[data-ekds-region="composer"]){position:relative!important;overflow:visible!important;}
[data-ekdp-composer-fx="snow"]{position:absolute;left:24px;right:24px;bottom:calc(100% + 2px);height:108px;pointer-events:none;overflow:hidden;z-index:2;contain:strict;isolation:isolate;background:transparent;}
.ekdp-cfx-flake{position:absolute;top:-6px;left:var(--cfx-x,50%);width:var(--cfx-s,2.2px);height:var(--cfx-s,2.2px);border-radius:999px;pointer-events:none;will-change:transform;opacity:var(--cfx-o,.46);background:var(--ekdp-snow-core,rgba(241,245,249,.92));animation:ekdp-cfx-drift-a var(--cfx-d,9s) linear var(--cfx-delay,0s) infinite;}
.ekdp-cfx-flake.is-far{opacity:var(--cfx-o,.26);animation-name:ekdp-cfx-drift-a;}
.ekdp-cfx-flake.is-mid{opacity:var(--cfx-o,.44);animation-name:ekdp-cfx-drift-b;}
.ekdp-cfx-flake.is-near{opacity:var(--cfx-o,.62);animation-name:ekdp-cfx-drift-c;}
[data-ekdp-composer-fx="snow"][data-paused="1"] .ekdp-cfx-flake{animation-play-state:paused;}
html[data-ekdp-motion-frozen="1"] .ekdp-cfx-flake{animation-play-state:paused!important;}
@keyframes ekdp-cfx-drift-a{0%{transform:translate3d(-6px,-6px,0)}33%{transform:translate3d(4px,36px,0)}67%{transform:translate3d(-12px,74px,0)}100%{transform:translate3d(0,112px,0)}}
@keyframes ekdp-cfx-drift-b{0%{transform:translate3d(6px,-6px,0)}33%{transform:translate3d(-5px,36px,0)}67%{transform:translate3d(16px,74px,0)}100%{transform:translate3d(0,112px,0)}}
@keyframes ekdp-cfx-drift-c{0%{transform:translate3d(-4px,-6px,0)}33%{transform:translate3d(6px,36px,0)}67%{transform:translate3d(26px,74px,0)}100%{transform:translate3d(0,112px,0)}}
@media(prefers-reduced-motion:reduce){.ekdp-cfx-flake{animation:none!important;display:none;}}`;
}
function buildTypographyAndGeometryLayer(skin) {
  const S2 = 'html[data-ekdp-skin-active="1"]';
  const parts = [];
  const ui = resolveFontStack("ui", skin.typography.uiFont, skin.typography.customUiFont);
  const tr = resolveFontStack("transcript", skin.typography.transcriptFont, skin.typography.customTranscriptFont);
  const cd = resolveFontStack("code", skin.typography.codeFont, skin.typography.customCodeFont);
  const root = [];
  if (ui) root.push(`--user-font-ui:${ui};--font-ui:${ui};--ekdp-font-ui:${ui};`);
  if (tr) root.push(`--user-font-transcript:${tr};--font-transcript:${tr};--markdown-font-family:${tr};`);
  if (cd) root.push(`--user-font-mono:${cd};--font-mono:${cd};--markdown-code-font-family:${cd};--ekdp-font-mono:${cd};`);
  const r = RADIUS_TABLES[skin.geometry.radiusScale];
  if (r) root.push(`--radius-xs:${r[0]};--radius-sm:${r[1]};--radius-md:${r[2]};--radius-lg:${r[3]};--radius-xl:${r[4]};--radius-composer:${r[5]};`);
  if (skin.geometry.borderWeight === "crisp") root.push("--p-hairline:1px;");
  else if (skin.geometry.borderWeight === "retro") root.push("--p-hairline:1.5px;");
  if (root.length) parts.push(`${S2}{${root.join("")}}`);
  if (tr) parts.push(`${S2} :is(.a-msg,.u-turn,[data-ekds-part="assistant-msg"]){font-family:${tr};}`);
  const comp = {
    floating: "border-radius:var(--radius-composer,24px);box-shadow:0 10px 28px -10px rgba(0,0,0,.22),0 0 0 1px var(--color-composer-line);",
    pill: "border-radius:26px;box-shadow:0 6px 20px -8px rgba(0,0,0,.16);",
    retro: "border-radius:6px;border-width:1.5px;",
    terminal: "border-radius:4px;border:1px solid var(--color-accent-bd,var(--color-line));"
  }[skin.geometry.composerStyle];
  if (comp) parts.push(`${S2} :is(.composer-card,[data-ekds-region="composer"]){${comp}}`);
  const bub = {
    pill: "border-radius:18px 18px 6px 18px;",
    outlined: "border:1px solid var(--color-line);border-radius:14px;",
    retro: "border:1px solid var(--color-line);border-radius:10px 2px 10px 10px;",
    terminal: "border-radius:3px;border:1px solid var(--color-line);"
  }[skin.geometry.bubbleStyle];
  if (bub) parts.push(`${S2} :is(.u-bub,.q-bub,[data-ekds-part="user-bubble"]){${bub}}`);
  return parts.join("\n");
}
function hasActiveWallpaper(skin, resolvedWallpaperUrl = "") {
  if (!skin || skin.id === OFFICIAL_SKIN_ID) return false;
  if (skin.wallpaper.mode === "procedural" && skin.wallpaper.procedural !== "none") return true;
  return skin.wallpaper.mode === "blob" && Boolean(resolvedWallpaperUrl);
}
function buildProceduralBackdropCss(preset) {
  switch (preset) {
    case "aurora-glass":
      return "background-image:radial-gradient(62% 54% at 14% 18%,color-mix(in srgb,var(--color-accent) 26%,transparent) 0%,transparent 72%),radial-gradient(54% 48% at 86% 22%,color-mix(in srgb,#a855f7 20%,transparent) 0%,transparent 70%),radial-gradient(60% 55% at 72% 86%,color-mix(in srgb,#38bdf8 20%,transparent) 0%,transparent 74%),radial-gradient(45% 42% at 24% 82%,color-mix(in srgb,#34d399 15%,transparent) 0%,transparent 72%);";
    case "sakura-dusk":
      return "background-image:radial-gradient(55% 48% at 82% 20%,color-mix(in srgb,#f472b6 28%,transparent) 0%,transparent 72%),radial-gradient(50% 44% at 18% 78%,color-mix(in srgb,#fb923c 20%,transparent) 0%,transparent 70%),radial-gradient(64% 52% at 50% 42%,color-mix(in srgb,#c084fc 16%,transparent) 0%,transparent 74%),linear-gradient(155deg,color-mix(in srgb,#f9a8d4 15%,var(--color-bg)) 0%,var(--color-bg) 54%,color-mix(in srgb,#c084fc 13%,var(--color-bg)) 100%);";
    case "cyber-grid":
      return "background-image:radial-gradient(58% 46% at 80% 16%,rgba(20,184,166,.2) 0%,transparent 70%),radial-gradient(48% 42% at 18% 84%,rgba(244,114,182,.14) 0%,transparent 70%),linear-gradient(rgba(45,212,191,.06) 1px,transparent 1px),linear-gradient(90deg,rgba(45,212,191,.06) 1px,transparent 1px);background-size:100% 100%,100% 100%,34px 34px,34px 34px;";
    case "warm-paper":
      return "background-image:radial-gradient(70% 60% at 88% 12%,color-mix(in srgb,var(--color-accent) 10%,transparent) 0%,transparent 72%),radial-gradient(60% 55% at 12% 88%,color-mix(in srgb,#d4a373 9%,transparent) 0%,transparent 74%),repeating-linear-gradient(0deg,color-mix(in srgb,var(--color-text) 2%,transparent) 0 1px,transparent 1px 28px);";
    case "retro-blue":
      return "background-image:linear-gradient(180deg,#d7eaff 0%,#eef6ff 42%,#e3f0fd 100%);";
    default:
      return "";
  }
}
function buildSurfaceAndWallpaperLayer(skin, resolvedWallpaperUrl, { useHotVarDefaults = false } = {}) {
  const parts = [];
  const W = 'html[data-ekdp-skin-wallpaper="1"]';
  if (hasActiveWallpaper(skin, resolvedWallpaperUrl)) {
    const hv = useHotVarDefaults ? null : computeSkinHotVars(skin);
    const v = (k, fb) => `var(${k},${hv ? hv[k] : fb})`;
    const edge = skin.material.surfaceStyle === "glass" ? "box-shadow:inset 0 1px 0 color-mix(in srgb,var(--color-text) 7%,transparent);" : "";
    const mediaBg = skin.wallpaper.mode === "blob" && resolvedWallpaperUrl ? `background-image:url("${resolvedWallpaperUrl}");background-size:${skin.wallpaper.fit};background-position:${v("--ekds-wp-pos-x", "50%")} ${v("--ekds-wp-pos-y", "35%")};background-repeat:no-repeat;` : buildProceduralBackdropCss(skin.wallpaper.procedural);
    parts.push(
      // Wallpaper visibility insurance: the backdrop is a z-index:-1 sibling, so
      // any opaque official background on body/#app would hide it. Position and
      // inset of #app stay untouched.
      `${W} body{background:transparent!important;}${W} #app{background:transparent;}${W} :is(.app,.con,.chat-main,.chat,[data-ekds-region="chat-main"]){background:transparent!important;}${W} .chat-dock::before{background:linear-gradient(180deg,transparent 0%,color-mix(in srgb,var(--color-bg) 52%,transparent) 100%)!important;}`,
      // Local stacking context instead of overriding official #app: negative
      // z-index paints behind all body content (including a static #app) while
      // staying above the root background canvas. Requires the transparent
      // body background emitted with the wallpaper attribute. Real-host layer
      // verification is mandatory before release.
      `[data-ekdp-skin-backdrop="1"]{position:fixed;inset:0;z-index:-1;pointer-events:none;overflow:hidden;background:var(--color-bg);contain:strict;}`,
      `[data-ekdp-skin-backdrop-media="1"]{position:absolute;inset:${v("--ekds-wp-inset", "0px")};opacity:${v("--ekds-wp-opacity", "0.92")};filter:blur(${v("--ekds-wp-blur", "0px")});${mediaBg}}`,
      `[data-ekdp-skin-backdrop-scrim="1"]{position:absolute;inset:0;background:radial-gradient(ellipse at center,transparent 42%,rgba(0,0,0,${v("--ekds-wp-vignette", "0.18")}) 100%),color-mix(in srgb,var(--color-bg) ${v("--ekds-wp-dim", "20%")},transparent);}`
    );
    if (skin.material.homeExpressive) {
      parts.push(`html[data-ekds-route="home"] [data-ekdp-skin-backdrop-scrim="1"]{background:radial-gradient(ellipse at center,transparent 48%,rgba(0,0,0,${v("--ekds-wp-home-vignette", "0.12")}) 100%),color-mix(in srgb,var(--color-bg) ${v("--ekds-wp-home-dim", "8%")},transparent);}`);
    }
    parts.push(
      `${W} :where(aside.side,.side,[data-ekds-region="sidebar"]){background:color-mix(in srgb,var(--color-sidebar-bg) ${v("--ekds-sidebar-alpha", "100%")},transparent)!important;${edge}}${W} :where(.sidebar-actions,.side-footer){background:transparent!important;}`,
      `${W} :where(.chat-header,[data-ekds-region="chat-header"],.pt-shell,aside.session-info,[data-ekds-region="right-panel"]){background:color-mix(in srgb,var(--color-bg) ${v("--ekds-panel-alpha", "100%")},transparent)!important;${edge}}`,
      `${W} :where(.composer-card,[data-ekds-region="composer"]){background:color-mix(in srgb,var(--color-composer-bg) ${v("--ekds-composer-alpha", "100%")},transparent)!important;${edge}}`
    );
    if (skin.material.readingPlate) {
      parts.push(
        `${W} :is(.a-msg,[data-ekds-part="assistant-msg"]){background:color-mix(in srgb,var(--color-bg) ${v("--ekds-reading-alpha", "90%")},transparent);border:1px solid color-mix(in srgb,var(--color-line) 55%,transparent);border-radius:var(--radius-lg,12px);padding:12px 16px;}`,
        `${W} :is(.u-bub,.q-bub,[data-ekds-part="user-bubble"]){background:color-mix(in srgb,var(--color-user-bubble-bg) ${v("--ekds-reading-bubble-alpha", "94%")},transparent);}`
      );
    }
  }
  parts.push('html[data-ekdp-skin-active="1"] :is(.topbar,.code-block-header,.mermaid-block-header,.dock-workbar :is(.ui-pill,.chip-trigger)){-webkit-backdrop-filter:none!important;backdrop-filter:none!important;}');
  if (skin.material.surfaceStyle === "paper") {
    parts.push('html[data-ekdp-skin-active="1"] :is(pre,.code-block){border:1px solid var(--color-line);}');
  }
  return parts.join("\n");
}
function serializeAssetKey(assetUrls) {
  if (!assetUrls) return "";
  const entries = typeof assetUrls.entries === "function" ? [...assetUrls.entries()] : Object.entries(assetUrls);
  return entries.length ? entries.map(([k, v]) => `${k}=${v}`).join("|") : "";
}
function buildStructureCacheKey(skin, includeSkinAccent, resolvedWallpaperUrl, assetUrls, useHotVarDefaults) {
  const { light: l, dark: d } = skin.palette;
  const { typography: t, geometry: g, material: m, wallpaper: w } = skin;
  const hot = useHotVarDefaults ? "hot" : `${m.sidebarOpacity},${m.panelOpacity},${m.composerOpacity},${m.readingPlateOpacity},${w.opacity},${w.blurPx},${w.dimOpacity},${w.vignette},${w.focusX},${w.focusY}`;
  return [
    skin.id,
    skin.appearance,
    includeSkinAccent ? 1 : 0,
    l.bg,
    l.sidebarBg,
    l.surface,
    l.surfaceRaised,
    l.composerBg,
    l.userBubbleBg,
    l.text,
    l.textMuted,
    l.accent,
    l.line,
    l.codeBg,
    l.syntaxString,
    l.syntaxKeyword,
    l.syntaxFunction,
    l.syntaxNumber,
    d.bg,
    d.sidebarBg,
    d.surface,
    d.surfaceRaised,
    d.composerBg,
    d.userBubbleBg,
    d.text,
    d.textMuted,
    d.accent,
    d.line,
    d.codeBg,
    d.syntaxString,
    d.syntaxKeyword,
    d.syntaxFunction,
    d.syntaxNumber,
    t.uiFont,
    t.transcriptFont,
    t.codeFont,
    t.customUiFont,
    t.customTranscriptFont,
    t.customCodeFont,
    g.radiusScale,
    g.composerStyle,
    g.bubbleStyle,
    g.borderWeight,
    m.surfaceStyle,
    m.readingPlate ? 1 : 0,
    m.homeExpressive ? 1 : 0,
    w.mode,
    w.procedural,
    w.fit,
    resolvedWallpaperUrl,
    hot,
    skin.customCss ? `${skin.customCss}${serializeAssetKey(assetUrls)}` : ""
  ].join("\0");
}
function buildSkinStylesheet({ skin, tweaksConfig = null, preferences = null, assetUrls = null, useHotVarDefaults = false } = {}) {
  const normalizedSkin = normalizeSkin(skin);
  if (normalizedSkin.id === OFFICIAL_SKIN_ID) {
    return { css: "", sanitizedCustomCss: { css: "", warnings: [], blockedCount: 0, truncated: false }, wallpaperActive: false, hotVars: null };
  }
  const accentOverrideMode = preferences?.accentOverrideMode === "tweaks" ? "tweaks" : "skin";
  const tweaksHasCustomAccent = Boolean(
    tweaksConfig?.accentPreset && tweaksConfig.accentPreset !== "default" && (tweaksConfig.accentPreset !== "custom" || Boolean(tweaksConfig.customAccentHex))
  );
  const includeSkinAccent = !(accentOverrideMode === "tweaks" && tweaksHasCustomAccent);
  const resolvedWallpaperUrl = normalizedSkin.wallpaper.mode === "blob" && assetUrls ? (typeof assetUrls.get === "function" ? assetUrls.get("wallpaper") || assetUrls.get(normalizedSkin.wallpaper.blobId) : assetUrls.wallpaper) || "" : "";
  const canUseRefFastPath = !assetUrls && !resolvedWallpaperUrl;
  const refFlag = (includeSkinAccent ? 1 : 0) | (useHotVarDefaults ? 2 : 0);
  if (canUseRefFastPath) {
    const refBucket = SKIN_REF_CACHE.get(normalizedSkin);
    const refHit = refBucket?.[refFlag];
    if (refHit) {
      skinCacheHits += 1;
      return refHit;
    }
  }
  const cacheKey = buildStructureCacheKey(normalizedSkin, includeSkinAccent, resolvedWallpaperUrl, assetUrls, useHotVarDefaults);
  const cached = SKIN_CSS_CACHE.get(cacheKey);
  if (cached) {
    skinCacheHits += 1;
    const out = useHotVarDefaults ? { ...cached, hotVars: computeSkinHotVars(normalizedSkin) } : cached;
    if (canUseRefFastPath) {
      let bucket = SKIN_REF_CACHE.get(normalizedSkin);
      if (!bucket) {
        bucket = [];
        SKIN_REF_CACHE.set(normalizedSkin, bucket);
      }
      bucket[refFlag] = out;
    }
    return out;
  }
  skinCacheMisses += 1;
  const parts = [
    buildPaletteLayer(normalizedSkin, includeSkinAccent),
    buildTypographyAndGeometryLayer(normalizedSkin),
    buildSurfaceAndWallpaperLayer(normalizedSkin, resolvedWallpaperUrl, { useHotVarDefaults })
  ];
  const sanitizedCustomCss = sanitizeCustomCss(normalizedSkin.customCss, { assetUrls });
  if (sanitizedCustomCss.css) parts.push(sanitizedCustomCss.css, ANTI_LOCKOUT_CSS);
  const result = Object.freeze({
    css: parts.filter(Boolean).join("\n").trim(),
    sanitizedCustomCss,
    wallpaperActive: hasActiveWallpaper(normalizedSkin, resolvedWallpaperUrl),
    hotVars: computeSkinHotVars(normalizedSkin)
  });
  if (SKIN_CSS_CACHE.size >= MAX_SKIN_CSS_CACHE) SKIN_CSS_CACHE.delete(SKIN_CSS_CACHE.keys().next().value);
  SKIN_CSS_CACHE.set(cacheKey, result);
  if (canUseRefFastPath) {
    let bucket = SKIN_REF_CACHE.get(normalizedSkin);
    if (!bucket) {
      bucket = [];
      SKIN_REF_CACHE.set(normalizedSkin, bucket);
    }
    bucket[refFlag] = result;
  }
  return result;
}

// plugins/tweaks-src/src/model/css-plan.js
var CONFIG_KEYS = Object.freeze([
  "widescreen",
  "chatMaxWidth",
  "sidebarTidy",
  "accentPreset",
  "customAccentHex",
  "compactDensity",
  "subtleCodeFontScale",
  "bodyFontScale",
  "density",
  "cornerStyle"
]);
var CONFIG_KEY_SET = new Set(CONFIG_KEYS);
var DEFAULT_CONFIG = Object.freeze({
  widescreen: false,
  chatMaxWidth: 1160,
  sidebarTidy: false,
  accentPreset: "default",
  customAccentHex: "",
  compactDensity: false,
  subtleCodeFontScale: 100,
  bodyFontScale: 100,
  density: "default",
  cornerStyle: "default"
});
var STYLESHEET_CACHE = /* @__PURE__ */ new Map();
var MAX_STYLESHEET_CACHE = 96;
function clearStylesheetCache() {
  STYLESHEET_CACHE.clear();
  clearSkinStylesheetCache();
}
function clampInt(value, min, max, fallback) {
  if (value === "" || value === null || value === void 0) return fallback;
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}
function normalizeConfig(raw, options = {}) {
  const source = raw && typeof raw === "object" ? raw : {};
  const presetRaw = typeof source.accentPreset === "string" ? source.accentPreset.trim() : "";
  const accentPreset = VALID_PRESETS.has(presetRaw) ? presetRaw : DEFAULT_CONFIG.accentPreset;
  const hexCheck = inspectHexInput(source.customAccentHex);
  const fallbackHex = sanitizeHex(options.fallbackCustomAccentHex);
  const customAccentHex = hexCheck.valid ? hexCheck.normalized : hexCheck.status === "invalid" && fallbackHex ? fallbackHex : "";
  return {
    widescreen: source.widescreen === true,
    chatMaxWidth: clampInt(source.chatMaxWidth, 840, 1800, DEFAULT_CONFIG.chatMaxWidth),
    sidebarTidy: source.sidebarTidy === true,
    accentPreset,
    customAccentHex,
    compactDensity: source.compactDensity === true,
    subtleCodeFontScale: clampInt(source.subtleCodeFontScale, 85, 120, DEFAULT_CONFIG.subtleCodeFontScale),
    bodyFontScale: clampInt(source.bodyFontScale, 90, 120, DEFAULT_CONFIG.bodyFontScale),
    density: ["default", "airy", "compact"].includes(source.density) ? source.density : DEFAULT_CONFIG.density,
    cornerStyle: ["default", "soft", "square"].includes(source.cornerStyle) ? source.cornerStyle : DEFAULT_CONFIG.cornerStyle
  };
}
function evaluateConfigInput(raw, { lastValidCustomHex = "" } = {}) {
  const source = raw && typeof raw === "object" ? raw : {};
  const hexInspection = inspectHexInput(source.customAccentHex);
  const fallbackHex = sanitizeHex(lastValidCustomHex);
  const config = normalizeConfig(source, { fallbackCustomAccentHex: fallbackHex });
  return {
    config,
    hexInspection,
    usedFallbackHex: hexInspection.status === "invalid" && Boolean(fallbackHex),
    densityPlan: resolveDensityPlan(config),
    palette: resolveAccentPalette(config)
  };
}
function configsEqual(a, b) {
  if (!a || !b) return false;
  for (const key of CONFIG_KEYS) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}
function isDefaultConfig(config) {
  return configsEqual(normalizeConfig(config), DEFAULT_CONFIG);
}
function resolveDensityPlan(config) {
  const normalized = normalizeConfig(config);
  if (normalized.density === "airy") {
    return {
      effective: "airy",
      source: "density",
      label: "舒展间距",
      overriddenLegacyCompact: normalized.compactDensity === true,
      redundantLegacyCompact: false,
      gap: "18px",
      turnPaddingY: "12px",
      lineHeight: "1.68",
      blockMarginY: "0.68em",
      listItemGap: "0.28em",
      thinkMarginY: "10px",
      composerPaddingTop: "10px",
      composerPaddingBottom: "12px",
      sidebarCompact: false
    };
  }
  if (normalized.density === "compact") {
    return {
      effective: "compact",
      source: "density",
      label: "紧凑间距",
      overriddenLegacyCompact: false,
      redundantLegacyCompact: normalized.compactDensity === true,
      gap: "8px",
      turnPaddingY: "6px",
      lineHeight: "1.5",
      blockMarginY: "0.42em",
      listItemGap: "0.15em",
      thinkMarginY: "4px",
      composerPaddingTop: "6px",
      composerPaddingBottom: "8px",
      sidebarCompact: true
    };
  }
  if (normalized.compactDensity === true) {
    return {
      effective: "compact",
      source: "compactDensity",
      label: "紧凑间距（兼容开关）",
      overriddenLegacyCompact: false,
      redundantLegacyCompact: false,
      gap: "10px",
      turnPaddingY: "6px",
      lineHeight: "1.5",
      blockMarginY: "0.42em",
      listItemGap: "0.15em",
      thinkMarginY: "4px",
      composerPaddingTop: "6px",
      composerPaddingBottom: "8px",
      sidebarCompact: true
    };
  }
  return {
    effective: "default",
    source: "default",
    label: "默认间距",
    overriddenLegacyCompact: false,
    redundantLegacyCompact: false,
    gap: null,
    turnPaddingY: null,
    lineHeight: null,
    blockMarginY: null,
    listItemGap: null,
    thinkMarginY: null,
    composerPaddingTop: null,
    composerPaddingBottom: null,
    sidebarCompact: false
  };
}
function buildAccentVars(tokens) {
  return [
    `  --ekdp-tweaks-accent: ${tokens.accent};`,
    `  --ekdp-tweaks-accent-hover: ${tokens.hover};`,
    `  --ekdp-tweaks-accent-ink: ${tokens.ink};`,
    `  --ekdp-tweaks-accent-soft: ${tokens.soft};`,
    `  --ekdp-tweaks-accent-line: ${tokens.line};`,
    `  --ekdp-tweaks-on-accent: ${tokens.onAccent};`,
    `  --color-accent: var(--ekdp-tweaks-accent);`,
    `  --color-brand: var(--ekdp-tweaks-accent);`,
    `  --color-primary: var(--ekdp-tweaks-accent);`,
    `  --accent: var(--ekdp-tweaks-accent);`,
    `  --accent-hover: var(--ekdp-tweaks-accent-hover);`,
    `  --accent-ink: var(--ekdp-tweaks-accent-ink);`,
    `  --accent-soft: var(--ekdp-tweaks-accent-soft);`,
    `  --accent-line: var(--ekdp-tweaks-accent-line);`,
    `  --ekdp-accent: var(--ekdp-tweaks-accent);`,
    `  --ekdp-text-on-accent: var(--ekdp-tweaks-on-accent);`,
    `  --color-text-on-accent: var(--ekdp-tweaks-on-accent);`
  ].join("\n");
}
function buildAccentCss(palette) {
  if (!palette) return "";
  const lightVars = buildAccentVars(palette.light);
  const darkVars = buildAccentVars(palette.dark);
  return `:is(.ekd-root, .chat-main, .chat, .ekdp-slot, .ekdp-tweaks-surface, [data-ekdp-scheme="light"]) {
${lightVars}
}
html[data-color-scheme="dark"] :is(.ekd-root, .chat-main, .chat, .ekdp-slot, .ekdp-tweaks-surface),
.ekd-root[data-color-scheme="dark"],
[data-ekdp-scheme="dark"] {
${darkVars}
}
@media (prefers-color-scheme: dark) {
  html:not([data-color-scheme="light"]):not([data-color-scheme="dark"]) :is(.ekd-root, .chat-main, .chat, .ekdp-slot, .ekdp-tweaks-surface),
  .ekd-root[data-color-scheme="system"] {
${darkVars}
  }
}
:is(.ekd-root, .ekdp-tweaks-surface, .ekdp-slot, .chat-main, .chat, .chat-main .a-msg, .chat .a-msg, [data-ekdp-scheme="light"], [data-ekdp-scheme="dark"]) :is(.ekdp-p-btn-primary, button[class*="primary"]),
.ekdp-p-btn-primary {
  --color-text-on-accent: var(--ekdp-tweaks-on-accent, #ffffff);
  --ekdp-text-on-accent: var(--ekdp-tweaks-on-accent, #ffffff);
  color: var(--ekdp-tweaks-on-accent, #ffffff);
}
:is(.ekd-root, .ekdp-tweaks-surface, .ekdp-slot, .chat-main, .chat, .chat-main .a-msg, .chat .a-msg, [data-ekdp-scheme="light"], [data-ekdp-scheme="dark"]) :is(.ekdp-p-btn-primary, button[class*="primary"]):is(:hover, :active, :focus-visible):not(:disabled),
.ekdp-p-btn-primary:is(:hover, :active, :focus-visible):not(:disabled) {
  background: var(--ekdp-tweaks-accent-hover, var(--ekdp-accent));
  color: var(--ekdp-tweaks-on-accent, #ffffff);
  filter: none;
}
:is(.ekdp-tweaks-surface, .ekdp-slot, .chat-main .a-msg, .chat .a-msg) [class*="accent"] {
  --color-text-on-accent: var(--ekdp-tweaks-on-accent);
  --ekdp-text-on-accent: var(--ekdp-tweaks-on-accent);
}`;
}
function buildWidescreenCss(widthPx) {
  return `:is(.ekd-root, .con, .chat-main, .chat, [data-ekd-chat-main]) {
  --ekdp-tweaks-chat-max-width: ${widthPx}px;
  --chat-max-width: min(var(--ekdp-tweaks-chat-max-width), 100%);
  --composer-max-width: min(var(--ekdp-tweaks-chat-max-width), 100%);
  --content-max-width: min(var(--ekdp-tweaks-chat-max-width), 100%);
  --p-content-max: min(var(--ekdp-tweaks-chat-max-width), 100%);
  --read-max: min(var(--ekdp-tweaks-chat-max-width), 100%);
}
html:root :is(.chat-main, .chat, [data-ekd-chat-main]) :is(
  .chat-inner,
  .chat-content,
  .chat-messages,
  .msg-list,
  .message-list,
  .turns,
  .turn-list,
  .u-turn,
  .a-msg,
  .composer,
  .composer-wrap,
  .composer-box,
  .composer-shell,
  .composer-card
),
html:root :is(.composer-card, .composer-wrap) {
  max-width: min(var(--ekdp-tweaks-chat-max-width, ${widthPx}px), 100%);
}`;
}
function buildDensityCss(plan) {
  if (!plan || plan.effective === "default") return "";
  const parts = [
    `html:root :is(.chat-main, .chat) {
  --ekdp-tweaks-gap: ${plan.gap};
  --ekdp-tweaks-turn-py: ${plan.turnPaddingY};
  --ekdp-tweaks-line-height: ${plan.lineHeight};
  --ekdp-tweaks-block-my: ${plan.blockMarginY};
  --ekdp-tweaks-list-gap: ${plan.listItemGap};
  --ekdp-tweaks-think-my: ${plan.thinkMarginY};
  --ekdp-tweaks-composer-pt: ${plan.composerPaddingTop};
  --ekdp-tweaks-composer-pb: ${plan.composerPaddingBottom};
}`,
    `html:root :is(.chat-main, .chat) :is(.chat-messages, .msg-list, .message-list, .turns, .turn-list) {
  gap: ${plan.gap};
}`,
    density_default.trim()
  ];
  if (plan.sidebarCompact) {
    parts.push(`html:root aside.side :is([data-session-id], .session-item, .conv-item, .sidebar-item) {
  padding-top: 4px;
  padding-bottom: 4px;
  min-height: 28px;
}`);
  }
  return parts.join("\n");
}
function buildTypographyCss(config) {
  const normalized = normalizeConfig(config);
  const bodyChanged = normalized.bodyFontScale !== 100;
  const codeChanged = normalized.subtleCodeFontScale !== 100;
  if (!bodyChanged && !codeChanged) return "";
  const bodyFactor = (normalized.bodyFontScale / 100).toFixed(2);
  const codeFactor = (normalized.subtleCodeFontScale / 100).toFixed(2);
  const effectiveCodeFactor = (normalized.bodyFontScale * normalized.subtleCodeFontScale / 1e4).toFixed(2);
  const parts = [];
  if (bodyChanged) {
    parts.push(`html:root :is(.chat-main, .chat) {
  --ekdp-tweaks-body-scale: ${bodyFactor};
  --ekdp-tweaks-body-size: calc(var(--text-base, 14px) * ${bodyFactor});
}`);
    parts.push(`html:root :is(.chat-main, .chat) :is(.a-msg, .u-turn) :is(p, li, blockquote, dd, dt) {
  font-size: calc(var(--text-base, 14px) * ${bodyFactor});
}`);
    parts.push(typography_default.trim());
  }
  parts.push(`html:root :is(.chat-main, .chat, .a-msg, .u-turn) :is(pre, .code-block, .wb-code-block pre) {
  --ekdp-tweaks-code-scale: ${effectiveCodeFactor};
  font-size: calc(var(--text-code, var(--text-sm, 13px)) * ${effectiveCodeFactor});
}
html:root :is(.chat-main, .chat, .a-msg, .u-turn) pre code {
  font-size: 1em;
}
html:root :is(.chat-main, .chat, .a-msg, .u-turn) :not(pre) > code {
  font-size: calc(0.88em * ${codeFactor});
}`);
  return parts.join("\n");
}
function buildCornerCss(cornerStyle) {
  if (cornerStyle !== "soft" && cornerStyle !== "square") return "";
  const radius = cornerStyle === "soft" ? "18px" : "4px";
  return `html:root :is(.chat-main, .chat) {
  --ekdp-tweaks-radius: ${radius};
}
html:root :is(.chat-main, .chat) :is(.composer, .composer-wrap, .composer-box, .composer-shell, pre, .code-block) {
  border-radius: ${radius};
}`;
}
function buildStylesheet(rawConfig, options = {}) {
  const config = normalizeConfig(rawConfig);
  const includeAccent = options.includeAccent !== false;
  const cacheKey = `${includeAccent ? 1 : 0}|${config.widescreen ? 1 : 0}|${config.chatMaxWidth}|${config.sidebarTidy ? 1 : 0}|${config.accentPreset}|${config.customAccentHex}|${config.compactDensity ? 1 : 0}|${config.subtleCodeFontScale}|${config.bodyFontScale}|${config.density}|${config.cornerStyle}`;
  const cached = STYLESHEET_CACHE.get(cacheKey);
  if (cached !== void 0) return cached;
  const parts = [];
  if (config.widescreen) parts.push(buildWidescreenCss(config.chatMaxWidth));
  if (includeAccent) {
    const accentPalette = resolveAccentPalette(config);
    if (accentPalette) parts.push(buildAccentCss(accentPalette));
  }
  const densityPlan = resolveDensityPlan(config);
  if (densityPlan.effective !== "default") parts.push(buildDensityCss(densityPlan));
  const typographyRule = buildTypographyCss(config);
  if (typographyRule) parts.push(typographyRule);
  const cornerRule = buildCornerCss(config.cornerStyle);
  if (cornerRule) parts.push(cornerRule);
  const out = parts.join("\n").trim();
  if (STYLESHEET_CACHE.size >= MAX_STYLESHEET_CACHE) {
    STYLESHEET_CACHE.delete(STYLESHEET_CACHE.keys().next().value);
  }
  STYLESHEET_CACHE.set(cacheKey, out);
  return out;
}
function buildCompositeStylesheet({
  tweaksConfig,
  skin = null,
  preferences = null,
  assetUrls = null,
  useHotVarDefaults = false
} = {}) {
  const normalizedTweaks = tweaksConfig === DEFAULT_CONFIG ? DEFAULT_CONFIG : normalizeConfig(tweaksConfig);
  const composerEffect = preferences?.composerEffect === "snow" ? "snow" : "none";
  const composerFxCss = buildComposerEffectCss(composerEffect);
  const hasNonOfficialSkin = Boolean(skin && skin.id && skin.id !== OFFICIAL_SKIN_ID);
  if (!hasNonOfficialSkin) {
    const baseCss = buildStylesheet(normalizedTweaks);
    const combined2 = baseCss && composerFxCss ? `${baseCss}
${composerFxCss}` : baseCss || composerFxCss;
    return {
      css: combined2,
      skinActive: false,
      wallpaperActive: false,
      composerEffect,
      sanitizedCustomCss: { css: "", warnings: [], blockedCount: 0, truncated: false },
      hotVars: null
    };
  }
  const accentOverrideMode = preferences?.accentOverrideMode === "tweaks" ? "tweaks" : "skin";
  const skinResult = buildSkinStylesheet({
    skin,
    tweaksConfig: normalizedTweaks,
    preferences,
    assetUrls,
    useHotVarDefaults
  });
  const tweaksCss = normalizedTweaks === DEFAULT_CONFIG ? "" : buildStylesheet(normalizedTweaks, { includeAccent: accentOverrideMode === "tweaks" });
  const combined = [composerFxCss, skinResult.css, tweaksCss].filter(Boolean).join("\n");
  return {
    css: combined,
    skinActive: true,
    wallpaperActive: skinResult.wallpaperActive,
    composerEffect,
    sanitizedCustomCss: skinResult.sanitizedCustomCss,
    hotVars: skinResult.hotVars
  };
}

// plugins/tweaks-src/src/model/skin-presets.js
var RETRO_QQ_CUSTOM_CSS = `
/* 复古蓝银 2009 · 经典蓝银渐变标题栏与立体聊天窗口 */
html[data-ekdp-skin-active="1"] [data-ekds-region="chat-header"] {
  background: linear-gradient(180deg, #2d82ef 0%, #1b62cb 54%, #154ea8 100%) !important;
  color: #ffffff !important;
  border-bottom: 2px solid #0e3b82 !important;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.38), 0 2px 6px rgba(14, 59, 130, 0.22);
}
html[data-ekdp-skin-active="1"] [data-ekds-region="chat-header"] :is(button, span, h1, h2, h3, strong, svg) {
  color: #ffffff;
}
html[data-ekdp-skin-active="1"] [data-ekds-region="chat-header"] button {
  background: rgba(255, 255, 255, 0.16);
  border-color: rgba(255, 255, 255, 0.36);
}
html[data-ekdp-skin-active="1"] [data-ekds-region="sidebar"] {
  background: linear-gradient(180deg, #e8f3ff 0%, #d4e8ff 52%, #c7e0fb 100%) !important;
  border-right: 2px solid #7fb0e5 !important;
  box-shadow: inset -1px 0 0 rgba(255, 255, 255, 0.72);
}
html[data-ekdp-skin-active="1"] [data-ekds-region="sidebar"] :is([data-session-id], .session-item, .conv-item, .sidebar-item):hover {
  background: linear-gradient(180deg, #f4faff 0%, #dceeff 100%) !important;
  border-radius: 4px;
}
html[data-ekdp-skin-active="1"] :is(.u-bub, .q-bub, [data-ekds-part="user-bubble"]) {
  background: linear-gradient(180deg, #dff1ff 0%, #bee2ff 100%) !important;
  border: 1px solid #72aee8 !important;
  border-radius: 10px 2px 10px 10px !important;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.84), 0 1px 3px rgba(24, 92, 168, 0.14);
}
html[data-ekdp-skin-active="1"] :is(.a-msg, [data-ekds-part="assistant-msg"]) {
  background: linear-gradient(180deg, #ffffff 0%, #f5f9ff 100%);
  border: 1px solid #9ec4ea;
  border-radius: 2px 10px 10px 10px;
  padding: 12px 16px;
  box-shadow: inset 0 1px 0 #ffffff, 0 1px 3px rgba(24, 92, 168, 0.1);
}
html[data-ekdp-skin-active="1"] :is(.composer-card, [data-ekds-region="composer"]) {
  background: linear-gradient(180deg, #ffffff 0%, #eef6ff 100%) !important;
  border: 1.5px solid #6ba4e0 !important;
  border-radius: 8px !important;
  box-shadow: inset 0 1px 2px rgba(26, 95, 196, 0.12), 0 2px 8px rgba(26, 95, 196, 0.12);
}
`.trim();
var CLAUDE_STUDIO_CUSTOM_CSS = `
/* Claude 桌面典藏 · 暖纸书卷质感与悬浮超椭圆输入框 */
html[data-ekdp-skin-active="1"] :is(.a-msg, [data-ekds-part="assistant-msg"]) {
  letter-spacing: 0.006em;
  line-height: 1.66;
}
html[data-ekdp-skin-active="1"] :is(.a-msg, [data-ekds-part="assistant-msg"]) :is(h1, h2, h3) {
  font-weight: 600;
  letter-spacing: -0.014em;
}
html[data-ekdp-skin-active="1"] :is(.composer-card, [data-ekds-region="composer"]) {
  box-shadow: 0 10px 28px -12px rgba(28, 22, 16, 0.16), 0 1px 3px rgba(28, 22, 16, 0.06);
}
html[data-ekdp-skin-active="1"] :is(.composer-card, [data-ekds-region="composer"]):focus-within {
  box-shadow: 0 12px 32px -12px rgba(196, 93, 59, 0.24), 0 0 0 1.5px var(--color-accent-bd);
}
html[data-color-scheme="dark"][data-ekdp-skin-active="1"] :is(.composer-card, [data-ekds-region="composer"]) {
  box-shadow: 0 12px 34px -12px rgba(0, 0, 0, 0.58), inset 0 1px 0 rgba(255, 248, 240, 0.07);
}
`.trim();
var CYBER_TERMINAL_CUSTOM_CSS = `
/* 霓虹终端工坊 · 等宽极客排版、锐利折角与青色辉光焦点 */
html[data-ekdp-skin-active="1"] :is(.composer-card, [data-ekds-region="composer"]) {
  box-shadow: 0 0 0 1px rgba(45, 212, 191, 0.34), 0 0 22px -6px rgba(45, 212, 191, 0.24);
}
html[data-ekdp-skin-active="1"] :is(.composer-card, [data-ekds-region="composer"]):focus-within {
  box-shadow: 0 0 0 1.5px rgba(45, 212, 191, 0.65), 0 0 28px -6px rgba(45, 212, 191, 0.38);
}
html[data-ekdp-skin-active="1"] :is(.u-bub, .q-bub, [data-ekds-part="user-bubble"]) {
  border-left: 2px solid var(--color-accent) !important;
  box-shadow: inset 0 0 0 1px rgba(45, 212, 191, 0.22);
}
html[data-ekdp-skin-active="1"] :is(pre, .code-block) {
  border-color: rgba(45, 212, 191, 0.28) !important;
  box-shadow: inset 0 1px 0 rgba(45, 212, 191, 0.14);
}
`.trim();
var RAW_BUILTIN_SKINS = [
  // ================= Tier 1: 轻量护眼 (5) =================
  {
    id: OFFICIAL_SKIN_ID,
    name: "官方原版",
    subtitle: "完全保持 Kimi Code 原生外观，不注入任何额外样式",
    author: "KimiCode+",
    tier: "simple",
    tags: ["默认", "原生"],
    builtin: true,
    appearance: "auto",
    palette: {
      light: {
        bg: "#ffffff",
        sidebarBg: "#f9fbfc",
        surfaceCard: "#f5f5f5",
        surfaceRaised: "#ffffff",
        composerBg: "#ffffff",
        userBubbleBg: "#f5f5f5",
        text: "#1a1a1a",
        accent: "#1783ff"
      },
      dark: {
        bg: "#121212",
        sidebarBg: "#0d0d0d",
        surfaceCard: "#1f1f1f",
        surfaceRaised: "#292929",
        composerBg: "#1f1f1f",
        userBubbleBg: "#292929",
        text: "#d6d6d6",
        accent: "#1a88ff"
      }
    }
  },
  {
    id: "claude-warm",
    name: "Claude 暖纸陶橙",
    subtitle: "柔和暖白纸感与深炭暖黑，陶橙点缀，长时间阅读不刺眼",
    author: "KimiCode+",
    tier: "simple",
    tags: ["护眼", "双色"],
    builtin: true,
    appearance: "auto",
    palette: {
      light: {
        bg: "#fbf8f3",
        sidebarBg: "#f2ede4",
        surfaceCard: "#efe9dd",
        surfaceRaised: "#fffdf9",
        composerBg: "#fffdf9",
        userBubbleBg: "#ebe2d4",
        text: "#1e1a16",
        textMuted: "#655c52",
        accent: "#c45b38",
        line: "#ddd4c5",
        codeBg: "#f3ede3",
        syntaxString: "#267346",
        syntaxKeyword: "#a03f27",
        syntaxFunction: "#1d5fa7",
        syntaxNumber: "#94580b"
      },
      dark: {
        bg: "#1a1917",
        sidebarBg: "#131210",
        surfaceCard: "#23211e",
        surfaceRaised: "#2c2925",
        composerBg: "#22201d",
        userBubbleBg: "#302b26",
        text: "#f1ede5",
        textMuted: "#aba296",
        accent: "#e0815e",
        line: "#3b3630",
        codeBg: "#201e1b",
        syntaxString: "#89c997",
        syntaxKeyword: "#f09778",
        syntaxFunction: "#8ab4f8",
        syntaxNumber: "#e7b96b"
      }
    }
  },
  {
    id: "codex-slate",
    name: "Codex 冷灰深空",
    subtitle: "干净利落的冷石板灰与清冽电蓝，代码差异与层次一目了然",
    author: "KimiCode+",
    tier: "simple",
    tags: ["极简", "双色"],
    builtin: true,
    appearance: "auto",
    palette: {
      light: {
        bg: "#f8fafd",
        sidebarBg: "#eff3f8",
        surfaceCard: "#eaf0f7",
        surfaceRaised: "#ffffff",
        composerBg: "#ffffff",
        userBubbleBg: "#e5eefb",
        text: "#111827",
        textMuted: "#4f5e73",
        accent: "#2563eb",
        line: "#d4dde9",
        codeBg: "#f0f4fa",
        syntaxKeyword: "#7c3aed",
        syntaxString: "#15803d",
        syntaxFunction: "#1d4ed8",
        syntaxNumber: "#b45309",
        diffAdd: "#15803d",
        diffDel: "#c83232"
      },
      dark: {
        bg: "#0e131b",
        sidebarBg: "#090d13",
        surfaceCard: "#161d28",
        surfaceRaised: "#1e2736",
        composerBg: "#141b25",
        userBubbleBg: "#202b3d",
        text: "#e8eff8",
        textMuted: "#95a5bb",
        accent: "#5294ff",
        line: "#283446",
        codeBg: "#131923",
        syntaxKeyword: "#c084fc",
        syntaxString: "#4ade80",
        syntaxFunction: "#60a5fa",
        syntaxNumber: "#fbbf24",
        diffAdd: "#3fb950",
        diffDel: "#f85149"
      }
    }
  },
  {
    id: "nord-mist",
    name: "北欧极光雾蓝",
    subtitle: "低饱和雪雾蓝灰与静谧极夜色，长时间写代码更放松",
    author: "KimiCode+",
    tier: "simple",
    tags: ["护眼", "低疲劳"],
    builtin: true,
    appearance: "auto",
    palette: {
      light: {
        bg: "#f3f6fb",
        sidebarBg: "#e7eef6",
        surfaceCard: "#e2ebf4",
        surfaceRaised: "#fbfdff",
        composerBg: "#fbfdff",
        userBubbleBg: "#dce6f2",
        text: "#222b38",
        textMuted: "#516177",
        accent: "#3570a3",
        line: "#cbd8e6",
        codeBg: "#e9eff6",
        syntaxKeyword: "#6d4c91",
        syntaxString: "#2b7556",
        syntaxFunction: "#2b6ca3",
        syntaxNumber: "#9a6020"
      },
      dark: {
        bg: "#232934",
        sidebarBg: "#1c212b",
        surfaceCard: "#2d3442",
        surfaceRaised: "#394253",
        composerBg: "#2a313e",
        userBubbleBg: "#384356",
        text: "#eef1f6",
        textMuted: "#b0bacb",
        accent: "#7bc0dc",
        line: "#434e62",
        codeBg: "#29303d",
        syntaxKeyword: "#b99ee6",
        syntaxString: "#a3be8c",
        syntaxFunction: "#88c0d0",
        syntaxNumber: "#ebcb8b"
      }
    }
  },
  {
    id: "rose-pine",
    name: "玫瑰松林",
    subtitle: "晨光象牙白与丝绒夜梅紫，柔和克制的文艺阅读氛围",
    author: "KimiCode+",
    tier: "simple",
    tags: ["文艺", "双色"],
    builtin: true,
    appearance: "auto",
    palette: {
      light: {
        bg: "#faf4ed",
        sidebarBg: "#f2e8dc",
        surfaceCard: "#eee3d5",
        surfaceRaised: "#fffaf3",
        composerBg: "#fffaf3",
        userBubbleBg: "#eeddd3",
        text: "#332c45",
        textMuted: "#6a607a",
        accent: "#b24c64",
        line: "#ded1c5",
        codeBg: "#f3ebe0",
        syntaxKeyword: "#7a4c8f",
        syntaxString: "#256780",
        syntaxFunction: "#9e4860",
        syntaxNumber: "#9e5c1e"
      },
      dark: {
        bg: "#181623",
        sidebarBg: "#12101b",
        surfaceCard: "#201d2f",
        surfaceRaised: "#28243c",
        composerBg: "#211e31",
        userBubbleBg: "#2f2946",
        text: "#e5e3f6",
        textMuted: "#a49ec0",
        accent: "#eb949b",
        line: "#3b3655",
        codeBg: "#1d1a2b",
        syntaxKeyword: "#c4a7e7",
        syntaxString: "#9ccfd8",
        syntaxFunction: "#f2b8bc",
        syntaxNumber: "#f6c177"
      }
    }
  },
  // ================= Tier 2: 氛围高定 (5) =================
  {
    id: "dream-glass",
    name: "幻梦弥散玻璃",
    subtitle: "流体极光背景搭配通透侧栏、护眼阅读底板与轻盈星尘",
    author: "KimiCode+",
    tier: "showcase",
    tags: ["通透", "极光", "轻星尘"],
    builtin: true,
    appearance: "auto",
    palette: {
      light: {
        bg: "#f3f7fd",
        sidebarBg: "#ebf1fb",
        surfaceCard: "#e5eefb",
        surfaceRaised: "#ffffff",
        composerBg: "#ffffff",
        userBubbleBg: "#e0ecff",
        text: "#142034",
        textMuted: "#4e5f78",
        accent: "#2d74ec",
        line: "#c9d7ef",
        codeBg: "#edf3fc",
        syntaxKeyword: "#7c3aed",
        syntaxString: "#15803d",
        syntaxFunction: "#1d5fd6",
        syntaxNumber: "#b45309"
      },
      dark: {
        bg: "#0a1120",
        sidebarBg: "#080e1b",
        surfaceCard: "#121c32",
        surfaceRaised: "#1b2845",
        composerBg: "#111b30",
        userBubbleBg: "#1d2f52",
        text: "#edf3ff",
        textMuted: "#98accb",
        accent: "#64a8ff",
        line: "#273a5c",
        codeBg: "#101a2e",
        syntaxKeyword: "#c084fc",
        syntaxString: "#4ade80",
        syntaxFunction: "#7dd3fc",
        syntaxNumber: "#fbbf24"
      }
    },
    typography: {
      uiFont: "humanist",
      transcriptFont: "humanist",
      codeFont: "jetbrains"
    },
    geometry: {
      radiusScale: "soft",
      composerStyle: "floating",
      bubbleStyle: "pill",
      borderWeight: "hairline"
    },
    material: {
      surfaceStyle: "glass",
      sidebarOpacity: 80,
      panelOpacity: 86,
      composerOpacity: 88,
      readingPlate: true,
      readingPlateOpacity: 88,
      glassBlurPx: 14,
      homeExpressive: true
    },
    wallpaper: {
      mode: "procedural",
      procedural: "aurora-glass",
      opacity: 92,
      blurPx: 0,
      dimOpacity: 16,
      vignette: 16
    },
    ambient: {
      effect: "stardust",
      intensity: 38
    }
  },
  {
    id: "claude-studio",
    name: "Claude 桌面典藏",
    subtitle: "暖纸书卷背景配优雅衬线正文与悬浮圆润输入框，沉浸阅读首选",
    author: "KimiCode+",
    tier: "showcase",
    tags: ["衬线阅读", "书卷质感"],
    builtin: true,
    appearance: "auto",
    palette: {
      light: {
        bg: "#f7f3eb",
        sidebarBg: "#eee8dc",
        surfaceCard: "#ebe3d5",
        surfaceRaised: "#fdfbf7",
        composerBg: "#fdfbf7",
        userBubbleBg: "#e9dfd0",
        text: "#1c1814",
        textMuted: "#655b4f",
        accent: "#c05836",
        line: "#d8cebe",
        codeBg: "#f1ebe0",
        syntaxString: "#256e44",
        syntaxKeyword: "#9d3e26",
        syntaxFunction: "#1f5897",
        syntaxNumber: "#8e540c"
      },
      dark: {
        bg: "#181715",
        sidebarBg: "#12110f",
        surfaceCard: "#22201d",
        surfaceRaised: "#2c2925",
        composerBg: "#22201d",
        userBubbleBg: "#2f2a24",
        text: "#f3efe7",
        textMuted: "#aea497",
        accent: "#e2825e",
        line: "#3c3730",
        codeBg: "#1e1c19",
        syntaxString: "#89c997",
        syntaxKeyword: "#f09677",
        syntaxFunction: "#8ab4f8",
        syntaxNumber: "#e7b96b"
      }
    },
    typography: {
      uiFont: "humanist",
      transcriptFont: "serif",
      codeFont: "jetbrains"
    },
    geometry: {
      radiusScale: "superellipse",
      composerStyle: "floating",
      bubbleStyle: "outlined",
      borderWeight: "hairline"
    },
    material: {
      surfaceStyle: "paper",
      sidebarOpacity: 96,
      panelOpacity: 96,
      composerOpacity: 98,
      readingPlate: false,
      readingPlateOpacity: 94,
      glassBlurPx: 0,
      homeExpressive: true
    },
    wallpaper: {
      mode: "procedural",
      procedural: "warm-paper",
      opacity: 90,
      blurPx: 0,
      dimOpacity: 6,
      vignette: 12
    },
    customCss: CLAUDE_STUDIO_CUSTOM_CSS
  },
  {
    id: "codex-anime-stage",
    name: "樱落绘境 · 壁纸舞台",
    subtitle: "樱色暮光画卷搭配柔雾飘樱与对话护眼底板，也可拖图换成自选壁纸",
    author: "KimiCode+",
    tier: "showcase",
    tags: ["壁纸舞台", "飘樱"],
    builtin: true,
    appearance: "auto",
    palette: {
      light: {
        bg: "#fdf5f8",
        sidebarBg: "#f8ecf0",
        surfaceCard: "#f4e5eb",
        surfaceRaised: "#fffafc",
        composerBg: "#fffafc",
        userBubbleBg: "#f5dde7",
        text: "#281b24",
        textMuted: "#6c5363",
        accent: "#cb466b",
        line: "#e6cbd6",
        codeBg: "#f9eef2",
        syntaxKeyword: "#8b3d88",
        syntaxString: "#257054",
        syntaxFunction: "#b84066",
        syntaxNumber: "#9e5a1d"
      },
      dark: {
        bg: "#16111d",
        sidebarBg: "#100c17",
        surfaceCard: "#21192c",
        surfaceRaised: "#2c213a",
        composerBg: "#1f1729",
        userBubbleBg: "#332444",
        text: "#f6ecf5",
        textMuted: "#b9a2bc",
        accent: "#f2789f",
        line: "#423156",
        codeBg: "#1b1425",
        syntaxKeyword: "#d8a0ff",
        syntaxString: "#8bd5a4",
        syntaxFunction: "#f694b4",
        syntaxNumber: "#f5c27b"
      }
    },
    typography: {
      uiFont: "humanist",
      transcriptFont: "default",
      codeFont: "jetbrains"
    },
    geometry: {
      radiusScale: "soft",
      composerStyle: "pill",
      bubbleStyle: "pill",
      borderWeight: "hairline"
    },
    material: {
      surfaceStyle: "glass",
      sidebarOpacity: 84,
      panelOpacity: 88,
      composerOpacity: 90,
      readingPlate: true,
      readingPlateOpacity: 90,
      glassBlurPx: 12,
      homeExpressive: true
    },
    wallpaper: {
      mode: "procedural",
      procedural: "sakura-dusk",
      opacity: 94,
      blurPx: 0,
      dimOpacity: 18,
      vignette: 20
    },
    ambient: {
      effect: "sakura",
      intensity: 44
    }
  },
  {
    id: "retro-qq-2009",
    name: "复古蓝银 2009",
    subtitle: "经典蓝银渐变标题栏、立体聊天气泡与清脆复古提示音",
    author: "KimiCode+",
    tier: "showcase",
    tags: ["复古经典", "提示音"],
    builtin: true,
    appearance: "light",
    palette: {
      light: {
        bg: "#edf5fd",
        sidebarBg: "#d8eaff",
        surfaceCard: "#e3effc",
        surfaceRaised: "#ffffff",
        composerBg: "#ffffff",
        userBubbleBg: "#cde7ff",
        text: "#11253e",
        textMuted: "#3c5a80",
        accent: "#196bd1",
        line: "#8cb7e4",
        codeBg: "#e8f2fe",
        syntaxKeyword: "#0d4fa8",
        syntaxString: "#156f42",
        syntaxFunction: "#195ec2",
        syntaxNumber: "#94520c"
      }
    },
    typography: {
      uiFont: "default",
      transcriptFont: "default",
      codeFont: "mono"
    },
    geometry: {
      radiusScale: "sharp",
      composerStyle: "retro",
      bubbleStyle: "retro",
      borderWeight: "retro"
    },
    material: {
      surfaceStyle: "retro",
      sidebarOpacity: 96,
      panelOpacity: 98,
      composerOpacity: 100,
      readingPlate: false,
      readingPlateOpacity: 94,
      glassBlurPx: 0,
      homeExpressive: true
    },
    wallpaper: {
      mode: "procedural",
      procedural: "retro-blue",
      opacity: 85,
      blurPx: 0,
      dimOpacity: 0,
      vignette: 0
    },
    sound: {
      preset: "retro-qq",
      enabled: true,
      volume: 42,
      onStart: true,
      onComplete: true,
      onApproval: true,
      onError: true
    },
    customCss: RETRO_QQ_CUSTOM_CSS
  },
  {
    id: "cyber-terminal",
    name: "霓虹终端工坊",
    subtitle: "等宽极客排版、锐利折角、荧光青描边与克制复古扫描线",
    author: "KimiCode+",
    tier: "showcase",
    tags: ["极客终端", "扫描线"],
    builtin: true,
    appearance: "dark",
    palette: {
      dark: {
        bg: "#090f14",
        sidebarBg: "#060b0f",
        surfaceCard: "#101921",
        surfaceRaised: "#16232e",
        composerBg: "#0e1720",
        userBubbleBg: "#132631",
        text: "#dcf5f1",
        textMuted: "#80b0ab",
        accent: "#14b8a6",
        line: "#203d43",
        codeBg: "#0c141b",
        syntaxKeyword: "#f472b6",
        syntaxString: "#34d399",
        syntaxFunction: "#38bdf8",
        syntaxNumber: "#fbbf24"
      }
    },
    typography: {
      uiFont: "mono",
      transcriptFont: "mono",
      codeFont: "jetbrains"
    },
    geometry: {
      radiusScale: "sharp",
      composerStyle: "terminal",
      bubbleStyle: "terminal",
      borderWeight: "crisp"
    },
    material: {
      surfaceStyle: "neon",
      sidebarOpacity: 90,
      panelOpacity: 92,
      composerOpacity: 94,
      readingPlate: true,
      readingPlateOpacity: 90,
      glassBlurPx: 0,
      homeExpressive: true
    },
    wallpaper: {
      mode: "procedural",
      procedural: "cyber-grid",
      opacity: 88,
      blurPx: 0,
      dimOpacity: 20,
      vignette: 28
    },
    ambient: {
      effect: "scanlines",
      intensity: 34
    },
    customCss: CYBER_TERMINAL_CUSTOM_CSS
  }
];
var BUILTIN_SKINS = Object.freeze(RAW_BUILTIN_SKINS.map((item) => Object.freeze(normalizeSkin(item))));
var BUILTIN_SKIN_MAP = new Map(BUILTIN_SKINS.map((skin) => [skin.id, skin]));
var SIMPLE_SKIN_PRESETS = Object.freeze(BUILTIN_SKINS.filter((skin) => skin.tier === "simple"));
var SHOWCASE_SKIN_PRESETS = Object.freeze(BUILTIN_SKINS.filter((skin) => skin.tier === "showcase"));
function findSkinById(skinId, customSkins = []) {
  const id = String(skinId || OFFICIAL_SKIN_ID);
  if (BUILTIN_SKIN_MAP.has(id)) return BUILTIN_SKIN_MAP.get(id);
  for (const skin of Array.isArray(customSkins) ? customSkins : []) {
    if (skin?.id === id) return skin;
  }
  return BUILTIN_SKIN_MAP.get(OFFICIAL_SKIN_ID);
}

// plugins/tweaks-src/src/model/zip-writer.js
var CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 3988292384 ^ c >>> 1 : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();
function crc32(bytes) {
  let crc = 4294967295;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 255] ^ crc >>> 8;
  }
  return (crc ^ 4294967295) >>> 0;
}
function toBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return encodeUtf8(value);
}
function writeU16(view, offset, value) {
  view.setUint16(offset, value & 65535, true);
}
function writeU32(view, offset, value) {
  view.setUint32(offset, value >>> 0, true);
}
function sanitizeZipEntryName(rawName) {
  const normalized = String(rawName || "").replace(/\\/g, "/").replace(/^\/+/, "").split("/").filter((seg) => seg && seg !== "." && seg !== "..").join("/");
  return normalized || "file.bin";
}
function buildZipArchive(entries) {
  const normalized = [];
  const seenNames = /* @__PURE__ */ new Set();
  for (const item of Array.isArray(entries) ? entries : []) {
    if (!item || !item.name) continue;
    const name = sanitizeZipEntryName(item.name);
    if (seenNames.has(name)) continue;
    seenNames.add(name);
    const nameBytes = encodeUtf8(name);
    const data = toBytes(item.data);
    const checksum = crc32(data);
    normalized.push({ nameBytes, data, checksum });
  }
  let localTotal = 0;
  let centralTotal = 0;
  for (const entry of normalized) {
    localTotal += 30 + entry.nameBytes.length + entry.data.length;
    centralTotal += 46 + entry.nameBytes.length;
  }
  const output = new Uint8Array(localTotal + centralTotal + 22);
  const view = new DataView(output.buffer);
  const offsets = [];
  let cursor = 0;
  for (const entry of normalized) {
    offsets.push(cursor);
    writeU32(view, cursor, 67324752);
    writeU16(view, cursor + 4, 20);
    writeU16(view, cursor + 6, 2048);
    writeU16(view, cursor + 8, 0);
    writeU16(view, cursor + 10, 0);
    writeU16(view, cursor + 12, 33);
    writeU32(view, cursor + 14, entry.checksum);
    writeU32(view, cursor + 18, entry.data.length);
    writeU32(view, cursor + 22, entry.data.length);
    writeU16(view, cursor + 26, entry.nameBytes.length);
    writeU16(view, cursor + 28, 0);
    cursor += 30;
    output.set(entry.nameBytes, cursor);
    cursor += entry.nameBytes.length;
    output.set(entry.data, cursor);
    cursor += entry.data.length;
  }
  const centralStart = cursor;
  for (let i = 0; i < normalized.length; i += 1) {
    const entry = normalized[i];
    writeU32(view, cursor, 33639248);
    writeU16(view, cursor + 4, 20);
    writeU16(view, cursor + 6, 20);
    writeU16(view, cursor + 8, 2048);
    writeU16(view, cursor + 10, 0);
    writeU16(view, cursor + 12, 0);
    writeU16(view, cursor + 14, 33);
    writeU32(view, cursor + 16, entry.checksum);
    writeU32(view, cursor + 20, entry.data.length);
    writeU32(view, cursor + 24, entry.data.length);
    writeU16(view, cursor + 28, entry.nameBytes.length);
    writeU16(view, cursor + 30, 0);
    writeU16(view, cursor + 32, 0);
    writeU16(view, cursor + 34, 0);
    writeU16(view, cursor + 36, 0);
    writeU32(view, cursor + 38, 0);
    writeU32(view, cursor + 42, offsets[i]);
    cursor += 46;
    output.set(entry.nameBytes, cursor);
    cursor += entry.nameBytes.length;
  }
  writeU32(view, cursor, 101010256);
  writeU16(view, cursor + 4, 0);
  writeU16(view, cursor + 6, 0);
  writeU16(view, cursor + 8, normalized.length);
  writeU16(view, cursor + 10, normalized.length);
  writeU32(view, cursor + 12, centralTotal);
  writeU32(view, cursor + 16, centralStart);
  writeU16(view, cursor + 20, 0);
  return output;
}

// plugins/tweaks-src/src/utils/dom.js
function safeQuery(root, selector) {
  if (!root || typeof root.querySelector !== "function") return null;
  try {
    return root.querySelector(selector);
  } catch {
    return null;
  }
}
function safeQueryAll(root, selector) {
  if (!root || typeof root.querySelectorAll !== "function") return [];
  try {
    return [...root.querySelectorAll(selector)];
  } catch {
    return [];
  }
}
function safeQueryFirst(root, selectors) {
  for (const selector of selectors) {
    const found = safeQuery(root, selector);
    if (found) return { selector, element: found };
  }
  return null;
}
function setCssVar(node, name, value) {
  if (!node?.style) return;
  if (typeof node.style.setProperty === "function") {
    node.style.setProperty(name, value);
  } else {
    node.style[name] = value;
  }
}
function removeCssVar(node, name) {
  if (!node?.style) return;
  if (typeof node.style.removeProperty === "function") {
    node.style.removeProperty(name);
  } else {
    delete node.style[name];
  }
}
function el(doc, tag, props = null, ...children) {
  const node = doc.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === void 0 || v === null || v === false) continue;
      if (k === "class" || k === "className") {
        node.className = String(v);
      } else if (k === "text") {
        node.textContent = String(v);
      } else if (k === "style" && typeof v === "object") {
        Object.assign(node.style, v);
      } else if (k === "attrs" && typeof v === "object") {
        for (const [ak, av] of Object.entries(v)) {
          if (av !== void 0 && av !== null) node.setAttribute(ak, String(av));
        }
      } else if (k.startsWith("on") && typeof v === "function") {
        node.addEventListener(k.slice(2).toLowerCase(), v);
      } else if (k === "hidden" || k === "disabled" || k === "checked" || k === "open") {
        node[k] = Boolean(v);
        if (k === "open" && v) node.setAttribute("open", "");
      } else if (k === "value" || k === "type" || k === "placeholder" || k === "title" || k === "accept" || k === "min" || k === "max" || k === "step" || k === "rows" || k === "alt" || k === "src") {
        node[k] = v;
        if (k !== "value") node.setAttribute(k, String(v));
      } else {
        node.setAttribute(k, String(v));
      }
    }
  }
  for (const child of children) {
    if (child === null || child === void 0 || child === false) continue;
    if (typeof child === "string" || typeof child === "number") {
      if (typeof doc.createTextNode === "function") {
        node.append(doc.createTextNode(String(child)));
      } else {
        node.textContent = (node.textContent || "") + String(child);
      }
    } else {
      node.append(child);
    }
  }
  return node;
}
function prefersReducedMotion() {
  try {
    if (globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return true;
    return Boolean(globalThis.navigator?.connection?.saveData);
  } catch {
    return false;
  }
}
function watchMotionPreference(listener) {
  let media = null;
  let connection = null;
  try {
    media = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
    media?.addEventListener?.("change", listener);
  } catch {
  }
  try {
    connection = globalThis.navigator?.connection;
    connection?.addEventListener?.("change", listener);
  } catch {
  }
  return () => {
    try {
      media?.removeEventListener?.("change", listener);
    } catch {
    }
    try {
      connection?.removeEventListener?.("change", listener);
    } catch {
    }
  };
}
var warnedKeys = /* @__PURE__ */ new Set();
function warnOnce(key, message) {
  if (warnedKeys.has(key)) return;
  warnedKeys.add(key);
  try {
    console.warn(`[KimiCode+][tweaks] ${message}`);
  } catch {
  }
}
function watchLowPowerBattery(listener) {
  let battery = null;
  let disposed = false;
  let lastLow = false;
  const evaluate = () => {
    if (disposed || !battery) return;
    const level = Number(battery.level);
    const low = Number.isFinite(level) && level <= 0.2 && battery.charging === false;
    if (low === lastLow) return;
    lastLow = low;
    listener(low);
  };
  try {
    const getBattery = globalThis.navigator?.getBattery;
    if (typeof getBattery !== "function") return () => {
    };
    Promise.resolve(getBattery.call(globalThis.navigator)).then((resolved) => {
      if (disposed || !resolved) return;
      battery = resolved;
      battery.addEventListener?.("levelchange", evaluate);
      battery.addEventListener?.("chargingchange", evaluate);
      evaluate();
    }).catch(() => {
    });
  } catch {
  }
  return () => {
    disposed = true;
    try {
      battery?.removeEventListener?.("levelchange", evaluate);
      battery?.removeEventListener?.("chargingchange", evaluate);
    } catch {
    }
    battery = null;
  };
}
async function copyTextToClipboard(text) {
  if (globalThis.navigator?.clipboard?.writeText) {
    try {
      await globalThis.navigator.clipboard.writeText(text);
      return true;
    } catch {
    }
  }
  const doc = globalThis.document;
  if (!doc?.body || typeof doc.execCommand !== "function") return false;
  const ta = doc.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  doc.body.append(ta);
  ta.select?.();
  let ok = false;
  try {
    ok = doc.execCommand("copy");
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}
function triggerFileDownload(bytes, filename, mime = "application/octet-stream") {
  const doc = globalThis.document;
  if (!doc?.body || typeof URL === "undefined" || typeof Blob === "undefined") return false;
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = doc.createElement("a");
  a.href = url;
  a.download = filename;
  doc.body.append(a);
  a.click?.();
  a.remove();
  setTimeout(() => {
    try {
      URL.revokeObjectURL(url);
    } catch {
    }
  }, 1500);
  return true;
}

// plugins/tweaks-src/src/services/host-observer.js
function getHostDomObserver() {
  try {
    return globalThis[/* @__PURE__ */ Symbol.for("ekdp.dom-observer.v1")] || null;
  } catch {
    return null;
  }
}
function observeHostDom(options, callback) {
  const bus = getHostDomObserver();
  if (typeof bus?.observe !== "function") {
    warnOnce(
      "host-dom-observer-bus",
      "宿主共享 DOM 观察总线 ekdp.dom-observer.v1 不可用（需 0.2.23+ 核心）：语义锚点与样式自愈降级为事件补偿，功能保持可重试"
    );
    return null;
  }
  try {
    const dispose = bus.observe(options, callback);
    return typeof dispose === "function" ? dispose : null;
  } catch (error) {
    warnOnce("host-dom-observer-bus-error", `宿主 DOM 观察总线订阅失败，将在下次同步时重试：${error?.message || error}`);
    return null;
  }
}
function isVisibleDocument(docProvider = () => globalThis.document) {
  const doc = docProvider();
  return Boolean(doc && doc.hidden !== true && doc.visibilityState !== "hidden");
}
function hasDocumentFocus(docProvider = () => globalThis.document) {
  const doc = docProvider();
  if (!doc || typeof doc.hasFocus !== "function") return true;
  return doc.hasFocus() !== false;
}
function shouldAnimate(docProvider = () => globalThis.document) {
  return isVisibleDocument(docProvider) && hasDocumentFocus(docProvider);
}
function setLayerPaused(layer, paused) {
  if (!layer) return;
  layer.dataset.paused = paused ? "1" : "0";
  if (layer.hasAttribute?.("data-ekdp-skin-particles") || layer.hasAttribute?.("data-ekdp-composer-fx")) layer.hidden = paused;
}

// plugins/tweaks-src/src/services/host-style.js
var STYLE_ATTR = "data-ekdp-tweaks";
var STYLE_ATTR_VALUE = "1";
var STYLE_OWNER_ATTR = "data-ekdp-tweaks-owner";
var ROOT_OWNER_ATTR = "data-ekdp-tweaks-root-owner";
var MONITOR_SIDEBAR_TIDY_CLASS = "ksb-sidebar-tidy";
var OWNER_SEQ_KEY = /* @__PURE__ */ Symbol.for("ekdp.tweaks-owner-seq.v1");
function nextTweaksOwnerId() {
  const next = (Number(globalThis[OWNER_SEQ_KEY]) || 0) + 1;
  globalThis[OWNER_SEQ_KEY] = next;
  return `tweaks-${next}`;
}
function isOwnedTweaksNode(node, ownerId) {
  if (!node) return false;
  if (!ownerId) return true;
  const current = node.getAttribute?.(STYLE_OWNER_ATTR);
  return !current || current === ownerId;
}
function claimRootOwner(doc = globalThis.document, ownerId = "") {
  const root = doc?.documentElement;
  if (!root || !ownerId) return;
  if (root.getAttribute?.(ROOT_OWNER_ATTR) !== ownerId) {
    root.setAttribute?.(ROOT_OWNER_ATTR, ownerId);
  }
}
function isRootOwner(doc = globalThis.document, ownerId = "") {
  const root = doc?.documentElement;
  if (!root || !ownerId) return true;
  const current = root.getAttribute?.(ROOT_OWNER_ATTR);
  return !current || current === ownerId;
}
function clearRootOwner(doc = globalThis.document, ownerId = "") {
  const root = doc?.documentElement;
  if (!root || !isRootOwner(doc, ownerId)) return;
  if (root.hasAttribute?.(ROOT_OWNER_ATTR)) {
    root.removeAttribute?.(ROOT_OWNER_ATTR);
  }
}
var SIDEBAR_TIDY_OWNERS_ATTR = "data-ekdp-sidebar-tidy-owners";
var TWEAKS_OWNER_ID = "tweaks";
var MONITOR_OWNER_ID = "monitor";
var SKIN_ACTIVE_ATTR = "data-ekdp-skin-active";
var SKIN_ID_ATTR = "data-ekdp-skin-id";
var SKIN_WALLPAPER_ATTR = "data-ekdp-skin-wallpaper";
var SKIN_EFFECTIVE_SCHEME_ATTR = "data-ekdp-effective-scheme";
var COMPOSER_EFFECT_ATTR = "data-ekdp-composer-effect";
var SKIN_ROUTE_ATTR = "data-ekds-route";
var SKIN_REGION_ATTR = "data-ekds-region";
var SKIN_PART_ATTR = "data-ekds-part";
function detectHostScheme(doc = globalThis.document) {
  const root = doc?.documentElement;
  if (root) {
    const cs = root.getAttribute?.("data-color-scheme") || root.getAttribute?.("data-theme") || "";
    if (cs === "dark" || cs === "light") return cs;
    if (root.classList?.contains?.("dark") || root.classList?.contains?.("theme-dark")) return "dark";
    if (root.classList?.contains?.("light") || root.classList?.contains?.("theme-light")) return "light";
  }
  try {
    return globalThis.matchMedia?.("(prefers-color-scheme: dark)")?.matches ? "dark" : "light";
  } catch {
    return "light";
  }
}
function notifyHostThemeSync(doc = globalThis.document) {
  const root = doc?.documentElement;
  if (!root || typeof root.setAttribute !== "function") return;
  for (const attr of ["data-color-scheme", "data-theme"]) {
    const cur = root.getAttribute?.(attr);
    if (cur !== null && cur !== void 0) {
      root.setAttribute(attr, cur);
      return;
    }
  }
}
var REGION_PROBES = Object.freeze([
  { key: "app-shell", label: "主窗口", selectors: [".app", "#app > div"] },
  { key: "sidebar", label: "左侧栏", selectors: ["aside.side", ".side"] },
  { key: "chat-main", label: "对话主区", selectors: [".con", ".chat-main", "[data-ekd-chat-main]", ".chat"] },
  { key: "chat-header", label: "顶部栏", selectors: ["header.chat-header", ".chat-header"] },
  { key: "messages", label: "消息区", selectors: [".chat-messages", ".msg-list", ".message-list", ".turns", ".turn-list"] },
  { key: "composer", label: "输入框", selectors: [".composer-card", ".composer", ".composer-wrap", ".composer-box", ".composer-shell"] },
  { key: "right-panel", label: "右侧面板", selectors: [".pt-shell", "aside.session-info"] }
]);
var WELCOME_SELECTORS = Object.freeze([".empty-composer", ".empty-drag"]);
var MESSAGE_SELECTORS = Object.freeze([".u-turn", ".a-msg", ".u-bub"]);
var anchorCacheByDoc = /* @__PURE__ */ new WeakMap();
var hotVarsByDoc = /* @__PURE__ */ new WeakMap();
var anchorQueryCount = 0;
function resetAnchorProbeStats() {
  anchorQueryCount = 0;
}
function getAnchorProbeStats() {
  return { queries: anchorQueryCount };
}
function getDocAnchorCache(doc) {
  let cache = anchorCacheByDoc.get(doc);
  if (!cache) {
    cache = { regions: /* @__PURE__ */ new Map(), welcomeEl: null, messageEl: null };
    anchorCacheByDoc.set(doc, cache);
  }
  return cache;
}
function readSidebarTidyOwners(doc = globalThis.document) {
  const raw = doc?.documentElement?.getAttribute?.(SIDEBAR_TIDY_OWNERS_ATTR) || "";
  return new Set(raw.split(",").map((part) => part.trim()).filter(Boolean));
}
function getSidebarTidyService() {
  try {
    return globalThis[/* @__PURE__ */ Symbol.for("ekdp.sidebar-tidy.v1")] || null;
  } catch {
    return null;
  }
}
function detectMonitorSidebarTidy(doc = globalThis.document) {
  const root = doc?.documentElement;
  return Boolean(root?.classList?.contains?.(MONITOR_SIDEBAR_TIDY_CLASS) || readSidebarTidyOwners(doc).has(MONITOR_OWNER_ID));
}
function detectHostSurfaceSupport(doc = globalThis.document) {
  const matchedSelectors = [];
  const chatMainHit = safeQueryFirst(doc, [".chat-main", "[data-ekd-chat-main]", ".chat", ".con"]);
  const chatMessagesHit = safeQueryFirst(doc, [".chat-messages", ".msg-list", ".message-list", ".turns", ".turn-list", ".a-msg", ".u-turn"]);
  const composerHit = safeQueryFirst(doc, [".composer-card", ".composer", ".composer-wrap", ".composer-box", ".composer-shell"]);
  const sidebarHit = safeQueryFirst(doc, ["aside.side", ".side"]);
  const sidebarHeaderHit = safeQueryFirst(doc, ["aside.side .ch"]);
  const chatHeaderHit = safeQueryFirst(doc, ["header.chat-header", ".chat-header"]);
  const rightPanelHit = safeQueryFirst(doc, [".pt-shell", "aside.session-info"]);
  const welcomeHit = safeQueryFirst(doc, WELCOME_SELECTORS);
  for (const hit of [chatMainHit, chatMessagesHit, composerHit, sidebarHit, sidebarHeaderHit, chatHeaderHit, rightPanelHit]) {
    if (hit) matchedSelectors.push(hit.selector);
  }
  const chatMain = Boolean(chatMainHit);
  const chatMessages = Boolean(chatMessagesHit);
  const composer = Boolean(composerHit);
  const sidebar = Boolean(sidebarHit);
  const sidebarHeader = Boolean(sidebarHeaderHit);
  const chatHeader = Boolean(chatHeaderHit);
  const rightPanel = Boolean(rightPanelHit);
  const welcome = Boolean(welcomeHit);
  const widescreenSupported = chatMain || chatMessages || composer;
  const typographySupported = chatMain || chatMessages;
  const densitySupported = chatMain || chatMessages || sidebar;
  const cornerSupported = composer || chatMain || chatMessages;
  const sidebarTidySupported = sidebar;
  const monitorSidebarTidyActive = detectMonitorSidebarTidy(doc);
  const hostDomObserverReady = typeof getHostDomObserver()?.observe === "function";
  const sidebarTidyServiceReady = typeof getSidebarTidyService()?.sync === "function";
  const missingReasons = {};
  if (!widescreenSupported) {
    missingReasons.widescreen = "当前视图未挂载对话主区或输入框，返回聊天页后将自动按设置生效";
  }
  if (!typographySupported) {
    missingReasons.typography = "当前视图未检测到对话消息容器，返回聊天页后字号将生效";
  }
  if (!sidebarTidySupported) {
    missingReasons.sidebarTidy = "当前视图未检测到左侧栏（aside.side），打开侧栏后才会生效";
  }
  if (!hostDomObserverReady) {
    missingReasons.hostDomObserver = "宿主共享 DOM 观察总线未就绪（需 0.2.23+ 核心），皮肤锚点与样式自愈暂以事件补偿";
  }
  if (!sidebarTidyServiceReady) {
    missingReasons.sidebarTidyService = "宿主侧栏整理共享服务未就绪（需 0.2.23+ 核心），服务可用后会自动生效";
  }
  return {
    chatMain,
    chatMessages,
    composer,
    sidebar,
    sidebarHeader,
    chatHeader,
    rightPanel,
    welcome,
    route: welcome && !chatMessages ? "home" : "chat",
    widescreenSupported,
    typographySupported,
    densitySupported,
    cornerSupported,
    sidebarTidySupported,
    monitorSidebarTidyActive,
    hostDomObserverReady,
    sidebarTidyServiceReady,
    matchedSelectors,
    missingReasons
  };
}
function syncSkinRootAttributes(doc = globalThis.document, { active = false, skinId = OFFICIAL_SKIN_ID, wallpaperActive = false, effectiveScheme = "", composerEffect = "none" } = {}) {
  const root = doc?.documentElement;
  if (!root) return;
  if (composerEffect && composerEffect !== "none") {
    if (root.getAttribute?.(COMPOSER_EFFECT_ATTR) !== composerEffect) root.setAttribute?.(COMPOSER_EFFECT_ATTR, composerEffect);
  } else if (root.hasAttribute?.(COMPOSER_EFFECT_ATTR)) {
    root.removeAttribute?.(COMPOSER_EFFECT_ATTR);
  }
  if (!active || !skinId || skinId === OFFICIAL_SKIN_ID) {
    if (root.hasAttribute?.(SKIN_ACTIVE_ATTR)) root.removeAttribute?.(SKIN_ACTIVE_ATTR);
    if (root.hasAttribute?.(SKIN_ID_ATTR)) root.removeAttribute?.(SKIN_ID_ATTR);
    if (root.hasAttribute?.(SKIN_WALLPAPER_ATTR)) root.removeAttribute?.(SKIN_WALLPAPER_ATTR);
    if (root.hasAttribute?.(SKIN_EFFECTIVE_SCHEME_ATTR)) root.removeAttribute?.(SKIN_EFFECTIVE_SCHEME_ATTR);
    if (root.hasAttribute?.(SKIN_ROUTE_ATTR)) root.removeAttribute?.(SKIN_ROUTE_ATTR);
    return;
  }
  if (root.getAttribute?.(SKIN_ACTIVE_ATTR) !== "1") root.setAttribute?.(SKIN_ACTIVE_ATTR, "1");
  if (root.getAttribute?.(SKIN_ID_ATTR) !== skinId) root.setAttribute?.(SKIN_ID_ATTR, skinId);
  if (effectiveScheme && root.getAttribute?.(SKIN_EFFECTIVE_SCHEME_ATTR) !== effectiveScheme) {
    root.setAttribute?.(SKIN_EFFECTIVE_SCHEME_ATTR, effectiveScheme);
  }
  if (wallpaperActive) {
    if (root.getAttribute?.(SKIN_WALLPAPER_ATTR) !== "1") root.setAttribute?.(SKIN_WALLPAPER_ATTR, "1");
  } else if (root.hasAttribute?.(SKIN_WALLPAPER_ATTR)) {
    root.removeAttribute?.(SKIN_WALLPAPER_ATTR);
  }
}
function applySkinHotVars(doc = globalThis.document, hotVars = null) {
  const root = doc?.documentElement;
  if (!root?.style) return false;
  if (!hotVars) {
    clearSkinHotVars(doc);
    return false;
  }
  let prev = hotVarsByDoc.get(doc);
  if (!prev) {
    prev = /* @__PURE__ */ new Map();
    hotVarsByDoc.set(doc, prev);
  }
  let mutated = false;
  for (const name of SKIN_HOT_VAR_NAMES) {
    const val = hotVars[name];
    if (val === void 0 || val === null) {
      if (prev.has(name)) {
        removeCssVar(root, name);
        prev.delete(name);
        mutated = true;
      }
      continue;
    }
    const strVal = String(val);
    if (prev.get(name) !== strVal) {
      setCssVar(root, name, strVal);
      prev.set(name, strVal);
      mutated = true;
    }
  }
  return mutated;
}
function clearSkinHotVars(doc = globalThis.document) {
  const root = doc?.documentElement;
  const prev = doc ? hotVarsByDoc.get(doc) : null;
  if (root?.style) {
    for (const name of SKIN_HOT_VAR_NAMES) {
      removeCssVar(root, name);
    }
  }
  if (prev) prev.clear();
}
function resolveRegionWithCache(doc, cache, probe, markAttribute) {
  const cached = cache.regions.get(probe.key);
  if (cached?.element?.isConnected) {
    if (!markAttribute || cached.element.getAttribute?.(SKIN_REGION_ATTR) === probe.key) {
      return cached;
    }
    cached.element.setAttribute?.(SKIN_REGION_ATTR, probe.key);
    return cached;
  }
  anchorQueryCount += 1;
  const hit = safeQueryFirst(doc, probe.selectors);
  if (hit?.element) {
    cache.regions.set(probe.key, hit);
    if (markAttribute && hit.element.getAttribute?.(SKIN_REGION_ATTR) !== probe.key) {
      hit.element.setAttribute?.(SKIN_REGION_ATTR, probe.key);
    }
    return hit;
  }
  cache.regions.delete(probe.key);
  return null;
}
function resolveRouteWithCache(doc, cache) {
  let hasMessages = Boolean(cache.messageEl?.isConnected);
  if (!hasMessages) {
    anchorQueryCount += 1;
    const hit = safeQueryFirst(doc, MESSAGE_SELECTORS);
    cache.messageEl = hit?.element || null;
    hasMessages = Boolean(cache.messageEl);
  }
  if (hasMessages) return "chat";
  let hasWelcome = Boolean(cache.welcomeEl?.isConnected);
  if (!hasWelcome) {
    anchorQueryCount += 1;
    const hit = safeQueryFirst(doc, WELCOME_SELECTORS);
    cache.welcomeEl = hit?.element || null;
    hasWelcome = Boolean(cache.welcomeEl);
  }
  return hasWelcome ? "home" : "chat";
}
function probeSemanticAnchors(doc = globalThis.document) {
  const report = { route: "chat", regions: [] };
  if (!doc?.documentElement) return report;
  const cache = getDocAnchorCache(doc);
  for (const probe of REGION_PROBES) {
    const hit = resolveRegionWithCache(doc, cache, probe, false);
    report.regions.push({
      key: probe.key,
      label: probe.label,
      matched: Boolean(hit),
      selector: hit?.selector || ""
    });
  }
  report.route = resolveRouteWithCache(doc, cache);
  return report;
}
function syncSemanticAnchors(doc = globalThis.document, { enabled = false } = {}) {
  const report = { route: "chat", regions: [] };
  if (!doc?.documentElement) return report;
  if (!enabled) {
    clearSemanticAnchors(doc);
    return report;
  }
  const cache = getDocAnchorCache(doc);
  for (const probe of REGION_PROBES) {
    const hit = resolveRegionWithCache(doc, cache, probe, true);
    report.regions.push({
      key: probe.key,
      label: probe.label,
      matched: Boolean(hit),
      selector: hit?.selector || ""
    });
  }
  const route = resolveRouteWithCache(doc, cache);
  report.route = route;
  if (doc.documentElement.getAttribute?.(SKIN_ROUTE_ATTR) !== route) {
    doc.documentElement.setAttribute?.(SKIN_ROUTE_ATTR, route);
  }
  return report;
}
function clearSemanticAnchors(doc = globalThis.document) {
  if (!doc) return;
  const cache = anchorCacheByDoc.get(doc);
  if (cache) {
    for (const entry of cache.regions.values()) {
      entry?.element?.removeAttribute?.(SKIN_REGION_ATTR);
    }
    cache.regions.clear();
    cache.welcomeEl = null;
    cache.messageEl = null;
  }
  doc.documentElement?.removeAttribute?.(SKIN_ROUTE_ATTR);
  for (const node of safeQueryAll(doc, `[${SKIN_REGION_ATTR}]`)) {
    node.removeAttribute?.(SKIN_REGION_ATTR);
  }
  for (const node of safeQueryAll(doc, `[${SKIN_PART_ATTR}]`)) {
    node.removeAttribute?.(SKIN_PART_ATTR);
  }
}
function createHostStyleManager(docProvider = () => globalThis.document, { ownerId = nextTweaksOwnerId() } = {}) {
  let styleEl = null;
  let headObserver = null;
  let mountedCss = "";
  let observerTarget = null;
  function isStyleMounted() {
    const doc = docProvider();
    return Boolean(doc?.head && styleEl && styleEl.isConnected && styleEl.parentNode === doc.head);
  }
  function hasExistingNonEmptyStylesheet() {
    const doc = docProvider();
    if (!doc?.head) return false;
    const node = isStyleMounted() ? styleEl : safeQuery(doc.head, `style[${STYLE_ATTR}="${STYLE_ATTR_VALUE}"]`);
    return Boolean(node && typeof node.textContent === "string" && node.textContent.trim().length > 0);
  }
  function claimExistingStylesheet() {
    const doc = docProvider();
    if (!doc?.head) return null;
    const existing = safeQuery(doc.head, `style[${STYLE_ATTR}="${STYLE_ATTR_VALUE}"]`);
    if (existing && existing.parentNode === doc.head) {
      styleEl = existing;
      styleEl.setAttribute?.(STYLE_OWNER_ATTR, ownerId);
      mountedCss = typeof existing.textContent === "string" ? existing.textContent : "";
      return styleEl;
    }
    return null;
  }
  function isStyleTrailing(doc) {
    if (!styleEl || styleEl.parentNode !== doc?.head) return false;
    const kitStyle = safeQuery(doc.head, "style[data-ekd-kit-styles]");
    if (!kitStyle || kitStyle === styleEl) return true;
    if (typeof styleEl.compareDocumentPosition === "function") {
      return Boolean(styleEl.compareDocumentPosition(kitStyle) & 2);
    }
    const children = [...doc.head.children || []];
    return children.indexOf(kitStyle) < children.indexOf(styleEl);
  }
  function ensureMounted() {
    const doc = docProvider();
    if (!doc?.head || !isRootOwner(doc, ownerId)) return null;
    const node = ensureStyleElement();
    if (node && node.textContent !== mountedCss) node.textContent = mountedCss;
    if (observerTarget !== doc.head) {
      headObserver?.();
      headObserver = null;
      observerTarget = null;
      const dispose = observeHostDom({ target: doc.head, childList: true }, () => {
        const currentDoc = docProvider();
        if (!isRootOwner(currentDoc, ownerId)) return;
        if (styleEl && !isOwnedTweaksNode(styleEl, ownerId)) return;
        if (!isStyleMounted() || !isStyleTrailing(currentDoc)) ensureMounted();
      });
      if (dispose) {
        headObserver = dispose;
        observerTarget = doc.head;
      }
    }
    return node;
  }
  function ensureStyleElement() {
    const doc = docProvider();
    if (!doc?.head) return null;
    if (!styleEl || !styleEl.isConnected || styleEl.parentNode !== doc.head) {
      const existing = safeQuery(doc.head, `style[${STYLE_ATTR}="${STYLE_ATTR_VALUE}"]`);
      if (existing && existing.parentNode === doc.head) {
        styleEl = existing;
      } else {
        styleEl = doc.createElement("style");
        styleEl.setAttribute(STYLE_ATTR, STYLE_ATTR_VALUE);
        doc.head.append(styleEl);
      }
    }
    styleEl.setAttribute?.(STYLE_OWNER_ATTR, ownerId);
    if (!isStyleTrailing(doc)) doc.head.append(styleEl);
    return styleEl;
  }
  function applyStylesheet(css) {
    mountedCss = typeof css === "string" ? css : "";
    return ensureMounted();
  }
  function detachObserver() {
    headObserver?.();
    headObserver = null;
    observerTarget = null;
  }
  function removeStylesheet() {
    const doc = docProvider();
    mountedCss = "";
    detachObserver();
    if (styleEl) {
      if (isOwnedTweaksNode(styleEl, ownerId)) {
        styleEl.remove?.();
      }
      styleEl = null;
    }
    if (doc?.head?.querySelectorAll) {
      try {
        for (const stale of doc.head.querySelectorAll(`style[${STYLE_ATTR}="${STYLE_ATTR_VALUE}"]`)) {
          if (isOwnedTweaksNode(stale, ownerId)) {
            stale.remove?.();
          }
        }
      } catch {
      }
    }
  }
  return {
    ownerId,
    isStyleMounted,
    hasExistingNonEmptyStylesheet,
    claimExistingStylesheet,
    ensureStyleElement,
    applyStylesheet,
    detachObserver,
    removeStylesheet
  };
}

// plugins/tweaks-src/src/services/settings-store.js
var SKIN_STATE_KEY = "skin.state";
var SKIN_PACK_KEY_PREFIX = "skin.pack.";
var MAX_CUSTOM_SKINS = 32;
var MAX_SKIN_STORAGE_BYTES = 28 * 1024;
var KNOWN_KEY_PREFIXES = Object.freeze([
  "kimicode-plus.tweaks:",
  "kimicode-plus.tweaks.",
  "ekdp:kimicode-plus.tweaks:",
  "ekdp-tweaks:",
  "ekdp.tweaks.",
  "skin."
]);
function isRelevantStorageEvent(event) {
  if (!event || event.key == null) return true;
  if (typeof event.key !== "string") return false;
  const key = event.key.trim();
  if (!key) return true;
  if (CONFIG_KEY_SET.has(key)) return true;
  for (const prefix of KNOWN_KEY_PREFIXES) {
    if (key.startsWith(prefix)) return true;
  }
  return false;
}
async function readConfigFromStorage(ctx, options = {}) {
  if (!ctx?.storage?.get) {
    return { config: { ...DEFAULT_CONFIG }, raw: {}, hadError: false, failedKeys: [] };
  }
  const raw = {};
  const failedKeys = [];
  await Promise.all(
    CONFIG_KEYS.map(async (key) => {
      try {
        const value = await ctx.storage.get(key);
        if (value !== void 0) raw[key] = value;
      } catch {
        failedKeys.push(key);
      }
    })
  );
  return { config: normalizeConfig(raw, options), raw, hadError: failedKeys.length > 0, failedKeys };
}
async function writeConfigPatchToStorage(ctx, patch = {}) {
  if (!ctx?.storage?.set) return false;
  const normalized = normalizeConfig(patch);
  const entries = [];
  for (const key of Object.keys(patch)) {
    if (!CONFIG_KEY_SET.has(key)) continue;
    const val = key === "bodyFontScale" ? String(normalized[key]) : normalized[key];
    entries.push([key, val]);
  }
  if (entries.length === 0) return true;
  await Promise.all(entries.map(([key, val]) => ctx.storage.set(key, val)));
  return true;
}
async function readSkinStateMetaOnly(ctx) {
  if (!ctx?.storage?.get) {
    return {
      activeSkinId: OFFICIAL_SKIN_ID,
      preferences: { ...DEFAULT_PREFERENCES, favoriteSkinIds: [] },
      customSkinIds: [],
      metaReadFailed: false,
      found: false
    };
  }
  let activeSkinId = OFFICIAL_SKIN_ID;
  let preferences = { ...DEFAULT_PREFERENCES, favoriteSkinIds: [] };
  let indexItems = [];
  let metaReadFailed = false;
  let found = false;
  try {
    const rawState = await ctx.storage.get(SKIN_STATE_KEY);
    if (rawState !== void 0 && rawState !== null) {
      found = true;
      if (typeof rawState === "object") {
        if (typeof rawState.activeSkinId === "string" && rawState.activeSkinId.trim()) {
          activeSkinId = sanitizeSkinId(rawState.activeSkinId, OFFICIAL_SKIN_ID);
        }
        if (rawState.preferences && typeof rawState.preferences === "object") {
          preferences = normalizePreferences(rawState.preferences);
        }
        if (Array.isArray(rawState.customSkinIds)) {
          indexItems = rawState.customSkinIds.map((id) => sanitizeSkinId(id, "")).filter(Boolean);
        }
      }
    }
  } catch {
    metaReadFailed = true;
  }
  return {
    activeSkinId,
    preferences,
    customSkinIds: [...new Set(indexItems)].slice(0, MAX_CUSTOM_SKINS),
    metaReadFailed,
    found
  };
}
async function readSkinStateFromStorage(ctx) {
  if (!ctx?.storage?.get) {
    return {
      activeSkinId: OFFICIAL_SKIN_ID,
      preferences: { ...DEFAULT_PREFERENCES, favoriteSkinIds: [] },
      customSkins: [],
      customSkinIds: [],
      hadError: false,
      metaReadFailed: false,
      failedPackIds: [],
      found: false
    };
  }
  let activeSkinId = OFFICIAL_SKIN_ID;
  let preferences = { ...DEFAULT_PREFERENCES, favoriteSkinIds: [] };
  let indexItems = [];
  let metaReadFailed = false;
  let found = false;
  try {
    const rawState = await ctx.storage.get(SKIN_STATE_KEY);
    if (rawState !== void 0 && rawState !== null) {
      found = true;
      if (typeof rawState === "object") {
        if (typeof rawState.activeSkinId === "string" && rawState.activeSkinId.trim()) {
          activeSkinId = sanitizeSkinId(rawState.activeSkinId, OFFICIAL_SKIN_ID);
        }
        if (rawState.preferences && typeof rawState.preferences === "object") {
          preferences = normalizePreferences(rawState.preferences);
        }
        if (Array.isArray(rawState.customSkinIds)) {
          indexItems = rawState.customSkinIds.map((id) => sanitizeSkinId(id, "")).filter(Boolean);
        }
      }
    }
  } catch {
    metaReadFailed = true;
  }
  const uniqueIds = [...new Set(indexItems)].slice(0, MAX_CUSTOM_SKINS);
  const customSkins = [];
  const failedPackIds = [];
  if (!metaReadFailed && uniqueIds.length > 0) {
    await Promise.all(
      uniqueIds.map(async (id) => {
        try {
          const rawPack = await ctx.storage.get(`${SKIN_PACK_KEY_PREFIX}${id}`);
          if (rawPack && typeof rawPack === "object") {
            customSkins.push(normalizeSkin({ ...rawPack, id, builtin: false, tier: "custom" }));
          }
        } catch {
          failedPackIds.push(id);
        }
      })
    );
    const orderMap = new Map(uniqueIds.map((id, idx) => [id, idx]));
    customSkins.sort((a, b) => (orderMap.get(a.id) ?? 999) - (orderMap.get(b.id) ?? 999));
  }
  return {
    activeSkinId,
    preferences,
    customSkins,
    customSkinIds: uniqueIds,
    hadError: metaReadFailed || failedPackIds.length > 0,
    metaReadFailed,
    failedPackIds,
    found
  };
}
async function writeSkinStateMeta(ctx, { activeSkinId, preferences, customSkinIds }) {
  if (!ctx?.storage?.set) return false;
  const payload = {
    activeSkinId: sanitizeSkinId(activeSkinId, OFFICIAL_SKIN_ID),
    preferences: normalizePreferences(preferences || {}),
    customSkinIds: [...new Set((Array.isArray(customSkinIds) ? customSkinIds : []).map((id) => sanitizeSkinId(id, "")).filter(Boolean))].slice(0, MAX_CUSTOM_SKINS)
  };
  await ctx.storage.set(SKIN_STATE_KEY, payload);
  return true;
}
async function saveCustomSkinToStorage(ctx, skin, metaState) {
  if (!ctx?.storage?.set) {
    throw new Error("当前运行环境缺少存储写入能力");
  }
  const normalized = normalizeSkin({
    ...skin,
    builtin: false,
    tier: "custom",
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  });
  if (normalized.id === OFFICIAL_SKIN_ID) {
    throw new Error("不能覆盖官方原版皮肤");
  }
  if (estimateUtf8Bytes(normalized) > MAX_SKIN_STORAGE_BYTES) {
    throw new Error("皮肤配置超出单条存储上限（28 KiB），请精简高级 CSS 后重试");
  }
  const existingIds = Array.isArray(metaState?.customSkinIds) ? metaState.customSkinIds : [];
  const nextIds = [normalized.id, ...existingIds.filter((id) => id && id !== normalized.id)];
  if (nextIds.length > MAX_CUSTOM_SKINS) {
    throw new Error(`自建皮肤数量已达上限（最多 ${MAX_CUSTOM_SKINS} 套），请先删除旧皮肤`);
  }
  await ctx.storage.set(`${SKIN_PACK_KEY_PREFIX}${normalized.id}`, normalized);
  await writeSkinStateMeta(ctx, {
    activeSkinId: metaState?.activate ? normalized.id : metaState?.activeSkinId || OFFICIAL_SKIN_ID,
    preferences: metaState?.preferences,
    customSkinIds: nextIds
  });
  return { skin: normalized, index: nextIds };
}
async function deleteCustomSkinFromStorage(ctx, skinId, metaState) {
  const clean = sanitizeSkinId(skinId, "");
  const existingIds = Array.isArray(metaState?.customSkinIds) ? metaState.customSkinIds : [];
  if (!clean) return existingIds;
  const nextIds = existingIds.filter((id) => id !== clean);
  if (ctx?.storage?.delete) {
    await ctx.storage.delete(`${SKIN_PACK_KEY_PREFIX}${clean}`).catch(() => {
    });
  }
  const nextActive = metaState?.activeSkinId === clean ? OFFICIAL_SKIN_ID : metaState?.activeSkinId || OFFICIAL_SKIN_ID;
  await writeSkinStateMeta(ctx, {
    activeSkinId: nextActive,
    preferences: metaState?.preferences,
    customSkinIds: nextIds
  });
  return nextIds;
}

// plugins/tweaks-src/src/services/image-palette.js
function extractPaletteFromPixels(rgbaData, width, height) {
  if (!rgbaData || !width || !height || rgbaData.length < 4) {
    return {
      scheme: "dark",
      avgLuminance: 0.2,
      dominantHex: "#1e293b",
      accentHex: "#3b82f6"
    };
  }
  const totalBuckets = /* @__PURE__ */ new Map();
  const accentBuckets = /* @__PURE__ */ new Map();
  let lumSum = 0;
  let visibleCount = 0;
  const stride = Math.max(1, Math.floor(width * height / 2500));
  for (let px = 0; px < width * height; px += stride) {
    const idx = px * 4;
    const a = rgbaData[idx + 3];
    if (a < 100) continue;
    const r = rgbaData[idx];
    const g = rgbaData[idx + 1];
    const b = rgbaData[idx + 2];
    lumSum += relativeLuminance(r, g, b);
    visibleCount += 1;
    const qr = r >> 4;
    const qg = g >> 4;
    const qb = b >> 4;
    const key = qr << 8 | qg << 4 | qb;
    const bucket = totalBuckets.get(key) || { count: 0, r: 0, g: 0, b: 0 };
    bucket.count += 1;
    bucket.r += r;
    bucket.g += g;
    bucket.b += b;
    totalBuckets.set(key, bucket);
    const hsl = rgbToHsl(r, g, b);
    if (hsl.s >= 0.24 && hsl.l >= 0.16 && hsl.l <= 0.84) {
      const score = 1 + hsl.s * 2.4;
      const ab = accentBuckets.get(key) || { weight: 0, count: 0, r: 0, g: 0, b: 0 };
      ab.weight += score;
      ab.count += 1;
      ab.r += r;
      ab.g += g;
      ab.b += b;
      accentBuckets.set(key, ab);
    }
  }
  if (visibleCount === 0) {
    return {
      scheme: "dark",
      avgLuminance: 0.2,
      dominantHex: "#1e293b",
      accentHex: "#3b82f6"
    };
  }
  const avgLuminance = lumSum / visibleCount;
  const scheme = avgLuminance >= 0.44 ? "light" : "dark";
  let topDom = null;
  for (const bucket of totalBuckets.values()) {
    if (!topDom || bucket.count > topDom.count) topDom = bucket;
  }
  const domR = topDom ? Math.round(topDom.r / topDom.count) : 30;
  const domG = topDom ? Math.round(topDom.g / topDom.count) : 41;
  const domB = topDom ? Math.round(topDom.b / topDom.count) : 59;
  const dominantHex = rgbToHex(domR, domG, domB);
  let topAccent = null;
  for (const bucket of accentBuckets.values()) {
    if (!topAccent || bucket.weight > topAccent.weight) topAccent = bucket;
  }
  let accentHex;
  if (topAccent) {
    const ar = Math.round(topAccent.r / topAccent.count);
    const ag = Math.round(topAccent.g / topAccent.count);
    const ab = Math.round(topAccent.b / topAccent.count);
    const hsl = rgbToHsl(ar, ag, ab);
    const tuned = hslToRgb(hsl.h, Math.min(0.86, Math.max(0.48, hsl.s)), scheme === "light" ? 0.44 : 0.62);
    accentHex = rgbToHex(tuned.r, tuned.g, tuned.b);
  } else {
    const domHsl = rgbToHsl(domR, domG, domB);
    const tuned = hslToRgb((domHsl.h + 25) % 360, 0.64, scheme === "light" ? 0.45 : 0.6);
    accentHex = rgbToHex(tuned.r, tuned.g, tuned.b);
  }
  return {
    scheme,
    avgLuminance: Number(avgLuminance.toFixed(3)),
    dominantHex,
    accentHex
  };
}
function buildSkinFromExtractedColors({
  name,
  blobId,
  assetName,
  extracted
} = {}) {
  const info = extracted || { scheme: "dark", dominantHex: "#1c2434", accentHex: "#4d8eff" };
  const domHsl = (() => {
    const r = Number.parseInt(info.dominantHex.slice(1, 3), 16) || 30;
    const g = Number.parseInt(info.dominantHex.slice(3, 5), 16) || 40;
    const b = Number.parseInt(info.dominantHex.slice(5, 7), 16) || 58;
    return rgbToHsl(r, g, b);
  })();
  const tintSat = Math.min(0.24, Math.max(0.05, domHsl.s * 0.45));
  const lightBgRgb = hslToRgb(domHsl.h, tintSat, 0.965);
  const darkBgRgb = hslToRgb(domHsl.h, Math.min(0.32, tintSat + 0.05), 0.11);
  const lightBg = rgbToHex(lightBgRgb.r, lightBgRgb.g, lightBgRgb.b);
  const darkBg = rgbToHex(darkBgRgb.r, darkBgRgb.g, darkBgRgb.b);
  const cleanName = String(name || assetName || "壁纸皮肤").replace(/\.[a-z0-9]+$/i, "").trim().slice(0, 32) || "壁纸皮肤";
  const id = sanitizeSkinId(`photo-${cleanName}-${Date.now().toString(36).slice(-4)}`, `photo-${Date.now().toString(36)}`);
  const lightPalette = derivePaletteFromSeeds({
    bg: lightBg,
    accent: info.accentHex,
    text: "#181c24"
  }, "light");
  const darkPalette = derivePaletteFromSeeds({
    bg: darkBg,
    accent: info.accentHex,
    text: "#eef2f8"
  }, "dark");
  return normalizeSkin({
    id,
    name: cleanName,
    subtitle: `由壁纸自动取色生成（${info.scheme === "light" ? "浅色" : "深色"}基调，含对话阅读底板）`,
    author: "一图生皮",
    tier: "custom",
    tags: ["一图生皮", info.scheme === "light" ? "浅色" : "深色", "壁纸"],
    appearance: info.scheme,
    palette: {
      light: lightPalette,
      dark: darkPalette
    },
    geometry: {
      radiusScale: "soft",
      composerStyle: "floating",
      bubbleStyle: "pill"
    },
    material: {
      surfaceStyle: "glass",
      sidebarOpacity: 80,
      panelOpacity: 84,
      composerOpacity: 86,
      readingPlate: true,
      readingPlateOpacity: 90,
      glassBlurPx: 14,
      homeExpressive: true
    },
    wallpaper: {
      mode: "blob",
      procedural: "none",
      blobId: blobId || "",
      assetName: assetName || "",
      fit: "cover",
      focusX: 50,
      focusY: 32,
      opacity: 94,
      blurPx: 0,
      dimOpacity: info.scheme === "light" ? 18 : 26,
      vignette: 20
    }
  });
}
async function extractPaletteFromImageFile(file) {
  if (!file || typeof document === "undefined" || typeof URL === "undefined" || typeof Image === "undefined") {
    return { scheme: "dark", avgLuminance: 0.2, dominantHex: "#1c2434", accentHex: "#4d8eff" };
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el2 = new Image();
      el2.onload = () => resolve(el2);
      el2.onerror = () => reject(new Error("图片解码失败"));
      el2.src = objectUrl;
    });
    const size = 48;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx2d = canvas.getContext?.("2d", { willReadFrequently: true });
    if (!ctx2d) {
      return { scheme: "dark", avgLuminance: 0.2, dominantHex: "#1c2434", accentHex: "#4d8eff" };
    }
    ctx2d.drawImage(img, 0, 0, size, size);
    const data = ctx2d.getImageData(0, 0, size, size).data;
    return extractPaletteFromPixels(data, size, size);
  } catch {
    return { scheme: "dark", avgLuminance: 0.2, dominantHex: "#1c2434", accentHex: "#4d8eff" };
  } finally {
    try {
      URL.revokeObjectURL(objectUrl);
    } catch {
    }
  }
}

// plugins/tweaks-src/src/services/blob-assets.js
var BLOB_MAX_FILE_BYTES = 8 * 1024 * 1024;
var BLOB_IMPORT_ZIP_MAX_BYTES = 16 * 1024 * 1024;
var BLOB_MAX_PLUGIN_BYTES = 32 * 1024 * 1024;
var BLOB_MAX_COUNT = 256;
var MAX_UNPINNED_URL_CACHE = 8;
var IMAGE_EXT_TO_MIME = Object.freeze({
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif"
});
var AUDIO_EXT_TO_MIME = Object.freeze({
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".webm": "audio/webm",
  ".m4a": "audio/mp4"
});
function fileExt(name) {
  const str = String(name || "").trim().toLowerCase();
  const idx = str.lastIndexOf(".");
  return idx >= 0 ? str.slice(idx) : "";
}
function baseName(pathStr) {
  const clean = String(pathStr || "").replace(/\\/g, "/");
  const idx = clean.lastIndexOf("/");
  return idx >= 0 ? clean.slice(idx + 1) : clean;
}
function sanitizeAssetFileName(rawName, fallbackExt = ".png") {
  const base = baseName(rawName || "").replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+/, "");
  if (!base) return `asset${fallbackExt}`;
  return base.slice(0, 96);
}
function collectSkinBlobIds(skin) {
  const ids = /* @__PURE__ */ new Set();
  if (!skin) return ids;
  const candidates = [
    skin.wallpaper?.blobId,
    skin.sticker?.blobId,
    skin.sound?.startBlobId,
    skin.sound?.completeBlobId,
    skin.sound?.approvalBlobId,
    skin.sound?.errorBlobId
  ];
  for (const id of candidates) {
    if (typeof id === "string" && id.trim()) ids.add(id.trim());
  }
  return ids;
}
function createBlobAssetManager(ctx) {
  const urlCache = /* @__PURE__ */ new Map();
  const inflight = /* @__PURE__ */ new Map();
  let pinnedIds = /* @__PURE__ */ new Set();
  let useTick = 0;
  let disposed = false;
  function hasBlobApi() {
    return Boolean(ctx?.storage?.blobs?.put && ctx?.storage?.blobs?.get && ctx?.storage?.blobs?.list);
  }
  function revokeUrlSafe(url) {
    if (!url || typeof URL === "undefined" || typeof URL.revokeObjectURL !== "function") return;
    try {
      URL.revokeObjectURL(url);
    } catch {
    }
  }
  function evictUnusedUrls() {
    const unpinned = [];
    for (const [id, entry] of urlCache.entries()) {
      if (!pinnedIds.has(id) && (entry.refs || 0) <= 0) {
        unpinned.push([id, entry.lastUsed]);
      }
    }
    if (unpinned.length <= MAX_UNPINNED_URL_CACHE) return;
    unpinned.sort((a, b) => a[1] - b[1]);
    const toRemove = unpinned.length - MAX_UNPINNED_URL_CACHE;
    for (let i = 0; i < toRemove; i += 1) {
      revokeBlob(unpinned[i][0]);
    }
  }
  function pinActiveBlobs(nextIds = []) {
    const nextSet = /* @__PURE__ */ new Set();
    for (const id of nextIds) {
      if (typeof id === "string" && id.trim()) nextSet.add(id.trim());
    }
    const prevPinned = pinnedIds;
    pinnedIds = nextSet;
    for (const oldId of prevPinned) {
      if (!nextSet.has(oldId)) {
        const entry = urlCache.get(oldId);
        if (entry && entry.refs > 0) entry.refs -= 1;
      }
    }
    for (const newId of nextSet) {
      if (!prevPinned.has(newId)) {
        const entry = urlCache.get(newId);
        if (entry) {
          entry.refs += 1;
          entry.lastUsed = ++useTick;
        }
      }
    }
    evictUnusedUrls();
  }
  function releaseUnpinnedBlobs() {
    for (const id of [...urlCache.keys()]) {
      if (!pinnedIds.has(id)) {
        revokeBlob(id);
      }
    }
  }
  async function listBlobs(prefix = "") {
    if (!ctx?.storage?.blobs?.list) {
      return { items: [], totalBytes: 0, quotaBytes: BLOB_MAX_PLUGIN_BYTES, maxCount: BLOB_MAX_COUNT };
    }
    const res = await ctx.storage.blobs.list(prefix);
    return {
      items: Array.isArray(res?.items) ? res.items : [],
      totalBytes: Number(res?.totalBytes) || 0,
      quotaBytes: Number(res?.quotaBytes) || BLOB_MAX_PLUGIN_BYTES,
      maxCount: Number(res?.maxCount) || BLOB_MAX_COUNT
    };
  }
  async function uploadAssetFile(file, kind = "image", prefix = "skins/assets") {
    if (!ctx?.storage?.blobs?.put) {
      throw new Error("当前版本暂不支持保存本地素材文件");
    }
    if (!file) throw new Error("未选择文件");
    const ext = fileExt(file.name);
    const table = kind === "audio" ? AUDIO_EXT_TO_MIME : IMAGE_EXT_TO_MIME;
    const rawType = String(file.type || "").toLowerCase().split(";")[0].trim();
    const contentType = table[ext] || (Object.values(table).includes(rawType) ? rawType : "");
    if (!contentType) {
      throw new Error(
        kind === "audio" ? "仅支持 MP3 / WAV / OGG / WebM / M4A 音频文件" : "仅支持 PNG / JPG / WebP / GIF 图片文件"
      );
    }
    const size = Number(file.size) || 0;
    if (size <= 0) throw new Error("文件内容为空");
    if (size > BLOB_MAX_FILE_BYTES) {
      throw new Error(`单个文件不能超过 ${formatBytes(BLOB_MAX_FILE_BYTES)}`);
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const cleanName = sanitizeAssetFileName(file.name, ext || (kind === "audio" ? ".mp3" : ".png"));
    const meta = await ctx.storage.blobs.put({
      name: `${prefix}/${Date.now().toString(36)}-${cleanName}`,
      contentType,
      dataBase64: bytesToBase64(bytes)
    });
    if (typeof URL !== "undefined" && typeof Blob !== "undefined" && !disposed) {
      const prev = urlCache.get(meta.id);
      if (prev?.url) revokeUrlSafe(prev.url);
      const url = URL.createObjectURL(new Blob([bytes], { type: contentType }));
      urlCache.set(meta.id, {
        url,
        name: meta.name,
        contentType,
        refs: pinnedIds.has(meta.id) ? 1 : 0,
        lastUsed: ++useTick
      });
      evictUnusedUrls();
    }
    return { meta, assetName: cleanName };
  }
  async function resolveBlobUrl(blobId) {
    if (!blobId || disposed || !ctx?.storage?.blobs?.get) return "";
    const cached = urlCache.get(blobId);
    if (cached?.url) {
      cached.lastUsed = ++useTick;
      return cached.url;
    }
    if (inflight.has(blobId)) return inflight.get(blobId);
    const task = (async () => {
      try {
        const data = await ctx.storage.blobs.get(blobId);
        if (disposed || !data?.dataBase64) return "";
        const bytes = base64ToBytes(data.dataBase64);
        const contentType = data.contentType || "application/octet-stream";
        if (disposed || typeof URL === "undefined" || typeof Blob === "undefined") return "";
        const existing = urlCache.get(blobId);
        if (existing?.url) return existing.url;
        const url = URL.createObjectURL(new Blob([bytes], { type: contentType }));
        urlCache.set(blobId, {
          url,
          name: data.name || "",
          contentType,
          refs: pinnedIds.has(blobId) ? 1 : 0,
          lastUsed: ++useTick
        });
        evictUnusedUrls();
        return url;
      } catch {
        return "";
      } finally {
        inflight.delete(blobId);
      }
    })();
    inflight.set(blobId, task);
    return task;
  }
  async function resolveSkinAssetUrls(skin) {
    const map = /* @__PURE__ */ new Map();
    if (!skin || disposed) return map;
    const pairs = [
      ["wallpaper", skin.wallpaper?.blobId, skin.wallpaper?.assetName],
      ["sticker", skin.sticker?.blobId, skin.sticker?.assetName],
      ["sound-start", skin.sound?.startBlobId, skin.sound?.startAssetName],
      ["sound-complete", skin.sound?.completeBlobId, skin.sound?.completeAssetName],
      ["sound-approval", skin.sound?.approvalBlobId, skin.sound?.approvalAssetName],
      ["sound-error", skin.sound?.errorBlobId, skin.sound?.errorAssetName]
    ];
    const activeIds = collectSkinBlobIds(skin);
    pinActiveBlobs(activeIds);
    await Promise.all(
      pairs.map(async ([alias, blobId, assetName]) => {
        if (!blobId) return;
        const url = await resolveBlobUrl(blobId);
        if (!url || disposed) return;
        map.set(alias, url);
        map.set(blobId, url);
        if (assetName) {
          map.set(assetName.toLowerCase(), url);
          map.set(baseName(assetName).toLowerCase(), url);
        }
      })
    );
    return map;
  }
  async function importSkinZipFile(file) {
    if (!ctx?.storage?.blobs?.importZip || !ctx?.storage?.blobs?.get) {
      throw new Error("当前版本暂不支持导入 ZIP 皮肤包");
    }
    if (!file) throw new Error("未选择 ZIP 文件");
    const size = Number(file.size) || 0;
    if (size <= 0) throw new Error("ZIP 文件为空");
    if (size > BLOB_IMPORT_ZIP_MAX_BYTES) {
      throw new Error(`皮肤 ZIP 超过上限（最大 ${formatBytes(BLOB_IMPORT_ZIP_MAX_BYTES)}）`);
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const batchId = `pack-${Date.now().toString(36)}`;
    const res = await ctx.storage.blobs.importZip({
      dataBase64: bytesToBase64(bytes),
      prefix: `skins/${batchId}`
    });
    const importedItems = Array.isArray(res?.items) ? res.items : [];
    const rollbackAll = async () => {
      await Promise.all(importedItems.map((it) => ctx.storage.blobs.delete?.(it.id).catch(() => {
      })));
    };
    const skinJsonItem = importedItems.find((item) => {
      const b = baseName(item.name).toLowerCase();
      return b === "skin.json" || b === "theme.json";
    });
    if (!skinJsonItem) {
      await rollbackAll();
      throw new Error("ZIP 皮肤包缺少 skin.json 清单文件");
    }
    let rawJson;
    try {
      const fetched = await ctx.storage.blobs.get(skinJsonItem.id);
      const decodedText = decodeUtf8(base64ToBytes(fetched.dataBase64));
      try {
        rawJson = JSON.parse(decodedText);
      } catch {
        const decoded = decodeSkinShareCode(decodedText);
        if (!decoded.ok) throw new Error(decoded.error);
        rawJson = decoded.skin;
      }
    } catch {
      await rollbackAll();
      throw new Error("ZIP 内的 skin.json 解析失败，请检查 JSON 语法");
    }
    await ctx.storage.blobs.delete?.(skinJsonItem.id).catch(() => {
    });
    const mediaItems = importedItems.filter((item) => item.id !== skinJsonItem.id);
    const findMedia = (wantedName, fallbackPredicate) => {
      if (wantedName) {
        const target = String(wantedName).replace(/\\/g, "/").toLowerCase();
        const targetBase = baseName(target);
        const exact = mediaItems.find((item) => {
          const itemPath = String(item.name || "").toLowerCase();
          return itemPath.endsWith(`/${target}`) || baseName(itemPath) === targetBase;
        });
        if (exact) return exact;
      }
      return fallbackPredicate ? mediaItems.find(fallbackPredicate) : null;
    };
    const wallpaperBlob = findMedia(
      rawJson?.wallpaper?.assetName || rawJson?.hero,
      rawJson?.wallpaper?.mode === "blob" || rawJson?.hero ? (it) => String(it.contentType || "").startsWith("image/") : null
    );
    const stickerBlob = findMedia(rawJson?.sticker?.assetName, null);
    const startAudio = findMedia(rawJson?.sound?.startAssetName, null);
    const completeAudio = findMedia(rawJson?.sound?.completeAssetName, null);
    const approvalAudio = findMedia(rawJson?.sound?.approvalAssetName, null);
    const errorAudio = findMedia(rawJson?.sound?.errorAssetName, null);
    const normalized = normalizeSkin({
      ...rawJson,
      id: sanitizeSkinId(rawJson?.id || batchId, batchId),
      builtin: false,
      tier: "custom",
      wallpaper: {
        ...rawJson?.wallpaper || {},
        mode: wallpaperBlob ? "blob" : rawJson?.wallpaper?.mode || "none",
        blobId: wallpaperBlob ? wallpaperBlob.id : "",
        assetName: wallpaperBlob ? baseName(wallpaperBlob.name) : rawJson?.wallpaper?.assetName || ""
      },
      sticker: {
        ...rawJson?.sticker || {},
        enabled: stickerBlob ? rawJson?.sticker?.enabled !== false : Boolean(rawJson?.sticker?.enabled && rawJson?.sticker?.blobId),
        blobId: stickerBlob ? stickerBlob.id : "",
        assetName: stickerBlob ? baseName(stickerBlob.name) : rawJson?.sticker?.assetName || ""
      },
      sound: {
        ...rawJson?.sound || {},
        startBlobId: startAudio ? startAudio.id : "",
        completeBlobId: completeAudio ? completeAudio.id : "",
        approvalBlobId: approvalAudio ? approvalAudio.id : "",
        errorBlobId: errorAudio ? errorAudio.id : ""
      }
    });
    return { skin: normalized, importedMediaCount: mediaItems.length };
  }
  async function exportSkinAsZip(skin) {
    const portable = serializeSkinForExport(skin, { includeBlobIds: false });
    const entries = [];
    const attachBlob = async (blobId, fallbackName, assignName) => {
      if (!blobId || !ctx?.storage?.blobs?.get) return;
      try {
        const fetched = await ctx.storage.blobs.get(blobId);
        if (!fetched?.dataBase64) return;
        const bytes = base64ToBytes(fetched.dataBase64);
        const filename = sanitizeAssetFileName(fetched.name || fallbackName, fileExt(fallbackName) || ".png");
        const entryPath = `assets/${filename}`;
        assignName(entryPath);
        entries.push({ name: entryPath, data: bytes });
      } catch {
      }
    };
    await attachBlob(skin.wallpaper?.blobId, skin.wallpaper?.assetName || "wallpaper.webp", (p) => {
      portable.wallpaper.assetName = p;
    });
    await attachBlob(skin.sticker?.blobId, skin.sticker?.assetName || "sticker.png", (p) => {
      portable.sticker.assetName = p;
    });
    await attachBlob(skin.sound?.startBlobId, skin.sound?.startAssetName || "start.mp3", (p) => {
      portable.sound.startAssetName = p;
    });
    await attachBlob(skin.sound?.completeBlobId, skin.sound?.completeAssetName || "complete.mp3", (p) => {
      portable.sound.completeAssetName = p;
    });
    await attachBlob(skin.sound?.approvalBlobId, skin.sound?.approvalAssetName || "approval.mp3", (p) => {
      portable.sound.approvalAssetName = p;
    });
    await attachBlob(skin.sound?.errorBlobId, skin.sound?.errorAssetName || "error.mp3", (p) => {
      portable.sound.errorAssetName = p;
    });
    entries.unshift({ name: "skin.json", data: JSON.stringify(portable, null, 2) });
    const zipBytes = buildZipArchive(entries);
    return {
      bytes: zipBytes,
      filename: `${sanitizeSkinId(portable.id, "kimi-skin")}.kimi-skin.zip`,
      fileCount: entries.length
    };
  }
  async function cleanupOrphanBlobs(customSkins = []) {
    if (!ctx?.storage?.blobs?.list || !ctx?.storage?.blobs?.delete) {
      return { deletedCount: 0, reclaimedBytes: 0 };
    }
    const referenced = /* @__PURE__ */ new Set();
    for (const skin of customSkins) {
      for (const id of collectSkinBlobIds(skin)) referenced.add(id);
    }
    const listed = await listBlobs("");
    let deletedCount = 0;
    let reclaimedBytes = 0;
    for (const item of listed.items) {
      if (!referenced.has(item.id)) {
        await ctx.storage.blobs.delete(item.id).catch(() => {
        });
        revokeBlob(item.id);
        deletedCount += 1;
        reclaimedBytes += Number(item.size) || 0;
      }
    }
    return { deletedCount, reclaimedBytes };
  }
  function revokeBlob(blobId) {
    const entry = urlCache.get(blobId);
    if (entry?.url) {
      revokeUrlSafe(entry.url);
      urlCache.delete(blobId);
    }
  }
  function getActiveBlobUrlCount() {
    return urlCache.size;
  }
  function detachActiveUrls() {
    if (disposed) return [];
    disposed = true;
    const urls = [];
    for (const entry of urlCache.values()) {
      if (entry?.url) urls.push(entry.url);
    }
    urlCache.clear();
    inflight.clear();
    pinnedIds.clear();
    return urls;
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const entry of urlCache.values()) {
      revokeUrlSafe(entry?.url);
    }
    urlCache.clear();
    inflight.clear();
    pinnedIds.clear();
  }
  return {
    hasBlobApi,
    listBlobs,
    uploadAssetFile,
    resolveBlobUrl,
    resolveSkinAssetUrls,
    pinActiveBlobs,
    releaseUnpinnedBlobs,
    importSkinZipFile,
    exportSkinAsZip,
    cleanupOrphanBlobs,
    revokeBlob,
    getActiveBlobUrlCount,
    detachActiveUrls,
    dispose
  };
}

// plugins/tweaks-src/src/services/sound-engine.js
function getAudioContextCtor() {
  return globalThis.AudioContext || globalThis.webkitAudioContext || null;
}
function createSoundEngine() {
  let audioCtx = null;
  let disposed = false;
  function ensureAudioContext() {
    if (disposed) return null;
    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;
    if (!audioCtx) {
      try {
        audioCtx = new Ctor();
      } catch {
        return null;
      }
    }
    if (audioCtx.state === "suspended" && typeof audioCtx.resume === "function") {
      audioCtx.resume().catch(() => {
      });
    }
    return audioCtx;
  }
  function playSynthNotes(notes, volume = 0.5) {
    const ctx = ensureAudioContext();
    if (!ctx) return false;
    const masterGain = Math.min(0.45, Math.max(0.02, volume * 0.32));
    const baseTime = ctx.currentTime + 0.01;
    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = note.type || "sine";
      osc.frequency.setValueAtTime(note.freq, baseTime + (note.offset || 0));
      if (note.freqEnd) {
        osc.frequency.exponentialRampToValueAtTime(
          Math.max(40, note.freqEnd),
          baseTime + (note.offset || 0) + (note.dur || 0.09)
        );
      }
      const start = baseTime + (note.offset || 0);
      const dur = note.dur || 0.09;
      gain.gain.setValueAtTime(1e-4, start);
      gain.gain.exponentialRampToValueAtTime(masterGain * (note.gain || 1), start + 0.012);
      gain.gain.exponentialRampToValueAtTime(1e-4, start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur + 0.02);
    }
    return true;
  }
  function playPresetCue(preset, eventKind, volumePct = 50) {
    const vol = Math.min(1, Math.max(0, Number(volumePct) / 100));
    if (vol <= 0 || preset === "none") return false;
    if (preset === "retro-qq") {
      switch (eventKind) {
        case "start":
          return playSynthNotes([
            { type: "triangle", freq: 340, freqEnd: 165, offset: 0, dur: 0.055, gain: 0.9 },
            { type: "triangle", freq: 370, freqEnd: 175, offset: 0.095, dur: 0.055, gain: 0.9 }
          ], vol);
        case "complete":
          return playSynthNotes([
            { type: "sine", freq: 660, freqEnd: 880, offset: 0, dur: 0.07, gain: 0.85 },
            { type: "sine", freq: 880, freqEnd: 1046, offset: 0.09, dur: 0.11, gain: 0.95 }
          ], vol);
        case "approval":
          return playSynthNotes([
            { type: "square", freq: 920, offset: 0, dur: 0.055, gain: 0.45 },
            { type: "square", freq: 1180, offset: 0.085, dur: 0.055, gain: 0.45 },
            { type: "square", freq: 920, offset: 0.17, dur: 0.065, gain: 0.45 }
          ], vol);
        case "error":
          return playSynthNotes([
            { type: "sawtooth", freq: 240, freqEnd: 150, offset: 0, dur: 0.15, gain: 0.45 }
          ], vol);
        default:
          return false;
      }
    }
    if (preset === "soft-chime") {
      switch (eventKind) {
        case "start":
          return playSynthNotes([
            { type: "sine", freq: 523.25, offset: 0, dur: 0.12, gain: 0.65 }
          ], vol);
        case "complete":
          return playSynthNotes([
            { type: "sine", freq: 587.33, offset: 0, dur: 0.14, gain: 0.7 },
            { type: "sine", freq: 880, offset: 0.11, dur: 0.22, gain: 0.75 }
          ], vol);
        case "approval":
          return playSynthNotes([
            { type: "sine", freq: 784, offset: 0, dur: 0.1, gain: 0.75 },
            { type: "sine", freq: 1046.5, offset: 0.12, dur: 0.16, gain: 0.8 }
          ], vol);
        case "error":
          return playSynthNotes([
            { type: "triangle", freq: 330, freqEnd: 247, offset: 0, dur: 0.18, gain: 0.65 }
          ], vol);
        default:
          return false;
      }
    }
    return false;
  }
  function playCustomBlobUrl(url, volumePct = 50) {
    if (!url || disposed || typeof Audio === "undefined") return false;
    try {
      const audio = new Audio(url);
      audio.volume = Math.min(1, Math.max(0, Number(volumePct) / 100));
      void audio.play?.()?.catch?.(() => {
      });
      return true;
    } catch {
      return false;
    }
  }
  function triggerCue(skin, eventKind, { muted = false, assetUrls = null, force = false } = {}) {
    if (disposed || !force && muted) return false;
    const sound = skin?.sound;
    if (!sound || !force && !sound.enabled) return false;
    if (!force) {
      if (eventKind === "start" && !sound.onStart) return false;
      if (eventKind === "complete" && !sound.onComplete) return false;
      if (eventKind === "approval" && !sound.onApproval) return false;
      if (eventKind === "error" && !sound.onError) return false;
    }
    if (sound.preset === "custom" && assetUrls) {
      const alias = `sound-${eventKind}`;
      const url = typeof assetUrls.get === "function" ? assetUrls.get(alias) : assetUrls[alias];
      if (url) return playCustomBlobUrl(url, sound.volume);
    }
    return playPresetCue(sound.preset === "custom" ? "soft-chime" : sound.preset, eventKind, sound.volume);
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    if (audioCtx && typeof audioCtx.close === "function") {
      audioCtx.close().catch(() => {
      });
    }
    audioCtx = null;
  }
  return {
    playPresetCue,
    triggerCue,
    dispose
  };
}

// plugins/tweaks-src/src/styles/floating.css
var floating_default = '.ekdp-skin-floating{position:fixed;inset:0;pointer-events:none;font-family:var(--ekdp-font-ui,system-ui,-apple-system,sans-serif)}\n.ekdp-skin-floating [hidden]{display:none!important}\n/* Single freeze semantics: data-ekdp-motion-frozen pauses every ambient\n   animation. Static layers (overlay/sticker) stay rendered with zero cost;\n   particle layers are additionally hidden by JS (setLayerPaused). */\nhtml[data-ekdp-motion-frozen="1"] :is(.ekdp-skin-particles,.ekdp-skin-ambient-overlay,.ekdp-skin-sticker){animation-play-state:paused!important}\n.ekdp-skin-particles,.ekdp-skin-ambient-overlay{position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:1;contain:strict;isolation:isolate}\n.ekdp-skin-particle{position:absolute;top:-18px;pointer-events:none;will-change:transform;opacity:var(--ekdp-p-opacity,.45);animation:var(--ekdp-p-dur,14s) linear var(--ekdp-p-delay,0s) infinite}\n.ekdp-skin-particles[data-paused="1"] .ekdp-skin-particle{animation-play-state:paused}\n.ekdp-skin-particle.is-sakura{width:var(--ekdp-p-size,8px);height:calc(var(--ekdp-p-size,8px)*.58);border-radius:70% 30% 65% 35%;background:#f9a8d4;animation-name:ekdp-particle-fall-a}\n.ekdp-skin-particle.is-sakura:nth-child(even){animation-name:ekdp-particle-fall-b}\n.ekdp-skin-particle.is-snow{width:var(--ekdp-p-size,4px);height:var(--ekdp-p-size,4px);border-radius:999px;background:#e2eeff;animation-name:ekdp-particle-fall-a}\n.ekdp-skin-particle.is-snow:nth-child(even){animation-name:ekdp-particle-fall-b}\n.ekdp-skin-particle.is-stardust{top:auto;bottom:-14px;width:var(--ekdp-p-size,3.5px);height:var(--ekdp-p-size,3.5px);border-radius:999px;background:#93c5fd;animation-name:ekdp-particle-rise-a}\n.ekdp-skin-particle.is-stardust:nth-child(even){animation-name:ekdp-particle-rise-b}\n@keyframes ekdp-particle-fall-a{0%{transform:translate3d(0,-16px,0) rotate(0deg)}100%{transform:translate3d(-56px,1120px,0) rotate(240deg)}}\n@keyframes ekdp-particle-fall-b{0%{transform:translate3d(0,-16px,0) rotate(0deg)}100%{transform:translate3d(-92px,1120px,0) rotate(210deg)}}\n@keyframes ekdp-particle-rise-a{0%{transform:translate3d(0,16px,0)}100%{transform:translate3d(28px,-1120px,0)}}\n@keyframes ekdp-particle-rise-b{0%{transform:translate3d(0,16px,0)}100%{transform:translate3d(-24px,-1120px,0)}}\n.ekdp-skin-ambient-overlay[data-effect="scanlines"]{background-image:repeating-linear-gradient(0deg,rgba(0,0,0,var(--ekdp-ambient-alpha,.12)) 0 1px,transparent 1px 3px)}\n.ekdp-skin-ambient-overlay[data-effect="aurora-glow"]{box-shadow:inset 0 0 64px color-mix(in srgb,var(--color-accent,#3b82f6) 24%,transparent),inset 0 0 120px color-mix(in srgb,var(--color-accent,#3b82f6) 10%,transparent);animation:ekdp-skin-breathe 8s ease-in-out infinite}\n@keyframes ekdp-skin-breathe{0%,100%{opacity:.45}50%{opacity:.9}}\n@media(prefers-reduced-motion:reduce){.ekdp-skin-particle{animation:none!important;display:none}.ekdp-skin-ambient-overlay[data-effect="aurora-glow"]{animation:none;opacity:.55}}\n.ekdp-skin-sticker{position:fixed;pointer-events:none;z-index:2;object-fit:contain;user-select:none;filter:drop-shadow(0 8px 18px rgba(0,0,0,.22))}\n.ekdp-skin-sticker[data-pos="bottom-right"]{right:18px;bottom:22px}\n.ekdp-skin-sticker[data-pos="bottom-left"]{left:18px;bottom:22px}\n.ekdp-skin-sticker[data-pos="welcome-top"]{left:50%;top:72px;transform:translateX(-50%)}\nhtml[data-ekds-route="chat"] .ekdp-skin-sticker[data-pos="welcome-top"]{display:none}\n.ekdp-skin-quick-wrap{position:fixed;right:16px;top:56px;z-index:5;pointer-events:auto;display:flex;flex-direction:column;align-items:flex-end;gap:6px}\n.ekdp-skin-quick-pill{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 11px 0 8px;border-radius:999px;border:1px solid var(--ekdp-line,var(--color-line,rgba(128,128,128,.24)));background:var(--ekdp-surface-elevated,var(--color-surface-raised,#1e222c));color:var(--ekdp-text,var(--color-text,inherit));font-size:11.5px;font-weight:500;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.16);transition:transform .14s,border-color .14s,opacity .14s}\n.ekdp-skin-quick-pill:hover{border-color:var(--ekdp-accent,#1783ff)}\n.ekdp-skin-quick-pill:focus-visible{outline:2px solid var(--ekdp-accent,#1783ff);outline-offset:2px}\n.ekdp-skin-quick-pill.is-dot{width:20px;height:20px;padding:0;justify-content:center;opacity:.78}\n.ekdp-skin-quick-pill.is-dot:hover{opacity:1;transform:scale(1.1)}\n.ekdp-skin-quick-swatch{width:9px;height:9px;border-radius:999px;flex-shrink:0;box-shadow:inset 0 0 0 1px rgba(255,255,255,.35)}\n.ekdp-skin-quick-menu{width:236px;max-height:min(380px,65vh);overflow-y:auto;padding:8px;border-radius:12px;border:1px solid var(--ekdp-line,var(--color-line,rgba(128,128,128,.24)));background:var(--ekdp-surface-elevated,var(--color-surface-raised,#1e222c));color:var(--ekdp-text,var(--color-text,inherit));box-shadow:0 14px 36px rgba(0,0,0,.26);display:flex;flex-direction:column;gap:6px}\n.ekdp-skin-quick-menu__head{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:2px 4px 6px;border-bottom:1px solid var(--ekdp-line,rgba(128,128,128,.16));font-size:12px;font-weight:600}\n.ekdp-skin-quick-close{border:0;background:transparent;color:var(--ekdp-text-secondary,#888);font-size:11px;padding:2px 6px;border-radius:6px;cursor:pointer}\n.ekdp-skin-quick-close:hover{background:var(--ekdp-hover,rgba(128,128,128,.12));color:var(--ekdp-text,inherit)}\n.ekdp-skin-quick-list{display:flex;flex-direction:column;gap:2px}\n.ekdp-skin-quick-item{display:flex;align-items:center;gap:8px;width:100%;padding:6px 8px;border:1px solid transparent;border-radius:8px;background:transparent;color:inherit;font-size:12px;text-align:left;cursor:pointer}\n.ekdp-skin-quick-item:hover{background:var(--ekdp-hover,rgba(128,128,128,.1))}\n.ekdp-skin-quick-item.is-active{background:color-mix(in srgb,var(--ekdp-accent,#1783ff) 14%,transparent);font-weight:600}\n.ekdp-skin-quick-item__name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.ekdp-skin-quick-item__tag{font-size:10px;color:var(--ekdp-text-muted,#888);flex-shrink:0}\n.ekdp-skin-quick-foot{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px;padding-top:6px;border-top:1px solid var(--ekdp-line,rgba(128,128,128,.16))}\n.ekdp-skin-quick-foot button{height:26px;padding:0 8px;border-radius:7px;border:0;background:var(--ekdp-hover,rgba(128,128,128,.1));color:inherit;font-size:11px;cursor:pointer}\n.ekdp-skin-quick-foot button:hover{background:color-mix(in srgb,var(--ekdp-accent,#1783ff) 16%,transparent)}\n';

// plugins/tweaks-src/src/ui/floating-layer.js
var COMPOSER_FX_SELECTORS = Object.freeze([".composer-card", ".composer", '[data-ekds-region="composer"]']);
var QUICK_PANEL_SELECTORS = '.pt-shell, aside.session-info, [data-ekdp-skin-studio="1"]';
function createComposerEffectManager(docProvider = () => globalThis.document, { ownerId = nextTweaksOwnerId() } = {}) {
  let fxEl = null;
  let activeEffect = "none";
  let disposed = false;
  const doc = docProvider();
  const stopMotion = doc ? watchMotionPreference(() => {
    if (disposed || !isRootOwner(docProvider(), ownerId)) return;
    if (activeEffect === "snow") sync(activeEffect);
  }) : () => {
  };
  function claimExisting() {
    const currentDoc = docProvider();
    if (!currentDoc) return null;
    const existing = currentDoc.querySelector?.("[data-ekdp-composer-fx]");
    if (existing?.isConnected) {
      fxEl = existing;
      fxEl.setAttribute?.(STYLE_OWNER_ATTR, ownerId);
      activeEffect = existing.getAttribute?.("data-ekdp-composer-fx") || "snow";
      return fxEl;
    }
    return null;
  }
  function removeLayer() {
    if (fxEl && isOwnedTweaksNode(fxEl, ownerId)) {
      fxEl.remove?.();
    }
    fxEl = null;
    activeEffect = "none";
    const currentDoc = docProvider() || doc;
    for (const stale of currentDoc?.querySelectorAll?.("[data-ekdp-composer-fx]") || []) {
      if (isOwnedTweaksNode(stale, ownerId)) stale.remove?.();
    }
  }
  function sync(effect, { lowPower = false } = {}) {
    const currentDoc = docProvider();
    if (disposed || !isRootOwner(currentDoc, ownerId)) return;
    if (!currentDoc?.body || effect !== "snow") {
      removeLayer();
      return;
    }
    const composer = safeQueryFirst(currentDoc, COMPOSER_FX_SELECTORS)?.element;
    if (!composer?.isConnected) {
      removeLayer();
      return;
    }
    const paused = lowPower || !shouldAnimate(docProvider) || prefersReducedMotion();
    if (fxEl?.isConnected && activeEffect === effect && fxEl.parentElement === composer) {
      fxEl.setAttribute?.(STYLE_OWNER_ATTR, ownerId);
      setLayerPaused(fxEl, paused);
      return;
    }
    const existing = composer.querySelector?.(`[data-ekdp-composer-fx="${effect}"]`);
    if (existing?.isConnected && existing.parentElement === composer) {
      fxEl = existing;
      fxEl.setAttribute?.(STYLE_OWNER_ATTR, ownerId);
      activeEffect = effect;
      setLayerPaused(fxEl, paused);
      return;
    }
    removeLayer();
    const layer = el(currentDoc, "div", {
      "data-ekdp-composer-fx": "snow",
      "data-ekdp-managed": "1",
      [STYLE_OWNER_ATTR]: ownerId,
      "aria-hidden": "true"
    });
    const flakes = [
      [-0.18, 0.92, 10.8],
      [0.12, 0.62, 9.4],
      [0.42, 0.78, 11.6],
      [-0.08, 0.42, 8.2],
      [0.28, 0.55, 7.4],
      [0.62, 0.7, 10.2],
      [0.05, 0.25, 6.8],
      [0.48, 0.34, 7.8]
    ];
    for (let index = 0; index < flakes.length; index += 1) {
      const [drift, size, duration] = flakes[index];
      const flake = el(currentDoc, "span", { class: `ekdp-cfx-flake is-${index < 3 ? "far" : index < 6 ? "mid" : "near"}` });
      setCssVar(flake, "--cfx-x", `${8 + index * 12}%`);
      setCssVar(flake, "--cfx-s", `${size}px`);
      setCssVar(flake, "--cfx-d", `${duration}s`);
      setCssVar(flake, "--cfx-delay", `${(-index * 1.37).toFixed(2)}s`);
      setCssVar(flake, "--cfx-drift", `${Math.round(drift * 80)}px`);
      setCssVar(flake, "--cfx-sway-a", `${index % 2 ? 7 : -7}px`);
      setCssVar(flake, "--cfx-sway-b", `${index % 2 ? -5 : 5}px`);
      setCssVar(flake, "--cfx-o", (0.28 + index % 3 * 0.16).toFixed(2));
      layer.append(flake);
    }
    composer.append(layer);
    fxEl = layer;
    activeEffect = effect;
    setLayerPaused(fxEl, paused);
  }
  return {
    claimExisting,
    sync,
    stopMotion() {
      disposed = true;
      stopMotion();
    },
    remove() {
      disposed = true;
      stopMotion();
      removeLayer();
    }
  };
}
function createBackdropManager(docProvider = () => globalThis.document, { ownerId = nextTweaksOwnerId() } = {}) {
  let backdropEl = null;
  function claimExisting() {
    const doc = docProvider();
    if (!doc?.body) return null;
    const existing = doc.querySelector?.('[data-ekdp-skin-backdrop="1"]');
    if (existing?.isConnected && existing.parentNode === doc.body) {
      backdropEl = existing;
      backdropEl.setAttribute?.(STYLE_OWNER_ATTR, ownerId);
      return backdropEl;
    }
    return null;
  }
  function remove() {
    if (backdropEl && isOwnedTweaksNode(backdropEl, ownerId)) {
      backdropEl.remove?.();
    }
    backdropEl = null;
    for (const stale of docProvider()?.querySelectorAll?.('[data-ekdp-skin-backdrop="1"]') || []) {
      if (isOwnedTweaksNode(stale, ownerId)) stale.remove?.();
    }
  }
  function sync(active) {
    const doc = docProvider();
    if (!doc?.body || !active) {
      remove();
      return;
    }
    if (backdropEl?.isConnected && backdropEl.parentNode === doc.body) {
      backdropEl.setAttribute?.(STYLE_OWNER_ATTR, ownerId);
      return;
    }
    const existing = doc.querySelector?.('[data-ekdp-skin-backdrop="1"]');
    if (existing?.isConnected && existing.parentNode === doc.body) {
      backdropEl = existing;
      backdropEl.setAttribute?.(STYLE_OWNER_ATTR, ownerId);
      return;
    }
    remove();
    backdropEl = el(
      doc,
      "div",
      {
        "data-ekdp-skin-backdrop": "1",
        "data-ekdp-managed": "1",
        [STYLE_OWNER_ATTR]: ownerId,
        "aria-hidden": "true"
      },
      el(doc, "div", { "data-ekdp-skin-backdrop-media": "1" }),
      el(doc, "div", { "data-ekdp-skin-backdrop-scrim": "1" })
    );
    doc.body.insertBefore(backdropEl, doc.body.firstChild || null);
  }
  return { claimExisting, sync, remove };
}
function seededUnit(seed) {
  const value = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return value - Math.floor(value);
}
function buildCssParticles(container, doc, effect, intensity) {
  container.replaceChildren();
  const count = Math.max(6, Math.min(12, Math.round((effect === "stardust" ? 18 : 14) * intensity / 120)));
  for (let index = 0; index < count; index += 1) {
    const u1 = seededUnit(index * 7 + 1);
    const u2 = seededUnit(index * 7 + 2);
    const u3 = seededUnit(index * 7 + 3);
    const u4 = seededUnit(index * 7 + 4);
    const u5 = seededUnit(index * 7 + 5);
    const duration = effect === "sakura" ? 11 + u2 * 10 : effect === "snow" ? 10 + u2 * 9 : 14 + u2 * 12;
    const particle = el(doc, "span", { class: `ekdp-skin-particle is-${effect}` });
    particle.style.left = `${(u1 * 96 + 2).toFixed(2)}%`;
    setCssVar(particle, "--ekdp-p-dur", `${duration.toFixed(2)}s`);
    setCssVar(particle, "--ekdp-p-delay", `${(-u3 * duration).toFixed(2)}s`);
    setCssVar(particle, "--ekdp-p-drift", `${Math.round(effect === "sakura" ? -45 - u4 * 90 : (u4 - 0.5) * 70)}px`);
    setCssVar(particle, "--ekdp-p-size", `${(effect === "sakura" ? 6 + u5 * 5 : effect === "snow" ? 3 + u5 * 3.5 : 2.4 + u5 * 3.2).toFixed(1)}px`);
    setCssVar(particle, "--ekdp-p-opacity", (0.28 + u5 * 0.44).toFixed(3));
    container.append(particle);
  }
}
function createFloatingSkinRenderer(runtime) {
  return function renderFloatingLayer(element) {
    const doc = element.ownerDocument || globalThis.document;
    if (!doc) return () => {
    };
    Object.assign(element.style, { pointerEvents: "none", position: "fixed", inset: "0" });
    element.dataset.ekdpLayer = "ambient";
    element.dataset.ekdpManaged = "1";
    const styleEl = el(doc, "style", { text: floating_default, "data-ekdp-managed": "1" });
    const particlesEl = el(doc, "div", { class: "ekdp-skin-particles", "data-ekdp-skin-particles": "1", "aria-hidden": "true", hidden: true });
    const overlayEl = el(doc, "div", { class: "ekdp-skin-ambient-overlay", "aria-hidden": "true", hidden: true });
    const stickerImg = el(doc, "img", { class: "ekdp-skin-sticker", alt: "", "aria-hidden": "true", hidden: true });
    const pillDot = el(doc, "span", { class: "ekdp-skin-quick-swatch" });
    const pillLabel = el(doc, "span");
    const pillBtn = el(doc, "button", { type: "button", class: "ekdp-skin-quick-pill" }, pillDot, pillLabel);
    const menuEl = el(doc, "div", { class: "ekdp-skin-quick-menu", hidden: true });
    const quickWrap = el(doc, "div", { class: "ekdp-skin-quick-wrap", "data-ekdp-skin-quick-switcher": "1", "data-ekdp-chat-only": "1", hidden: true }, pillBtn, menuEl);
    const host = el(doc, "div", { class: "ekdp-skin-floating", "data-ekdp-managed": "1" }, styleEl, particlesEl, overlayEl, stickerImg, quickWrap);
    element.replaceChildren(host);
    let menuOpen = false;
    let disposed = false;
    let lastParticleKey = "";
    let lastPillKey = "";
    let lastMenuKey = "";
    let lastRightOffsetPx = -1;
    let resizeRaf = null;
    let resizeObserver = null;
    const observedPanels = /* @__PURE__ */ new Set();
    function closeMenu() {
      if (!menuOpen) return;
      menuOpen = false;
      lastMenuKey = "";
      menuEl.hidden = true;
      element.dataset.ekdpLayer = "ambient";
    }
    function renderQuickMenu({ force = false } = {}) {
      const snap = runtime.getSnapshot();
      const active = snap.effectiveSkin;
      const prefs = snap.preferences;
      const scheme = snap.scheme === "dark" ? "dark" : "light";
      const favorites = new Set(prefs.favoriteSkinIds || []);
      const ordered = [
        ...runtime.getAllSkins().filter((skin) => skin.id === OFFICIAL_SKIN_ID),
        ...runtime.getAllSkins().filter((skin) => skin.id !== OFFICIAL_SKIN_ID && favorites.has(skin.id)),
        ...runtime.getAllSkins().filter((skin) => skin.id !== OFFICIAL_SKIN_ID && !favorites.has(skin.id))
      ].slice(0, 12);
      const menuKey = [
        active.id,
        scheme,
        prefs.quickSwitcherCollapsed ? 1 : 0,
        prefs.soundMuted ? 1 : 0,
        ordered.map((skin) => `${skin.id}:${skin.name}:${skin.palette?.[scheme]?.accent || ""}`).join(",")
      ].join("|");
      if (!force && menuKey === lastMenuKey && menuEl.childElementCount > 0) return;
      lastMenuKey = menuKey;
      const list = el(doc, "div", { class: "ekdp-skin-quick-list" });
      for (const skin of ordered) {
        const tag = skin.id === OFFICIAL_SKIN_ID ? "原版" : skin.tier === "showcase" ? "高定" : skin.tier === "custom" ? "自建" : "轻量";
        list.append(el(
          doc,
          "button",
          {
            type: "button",
            class: "ekdp-skin-quick-item" + (skin.id === active.id ? " is-active" : ""),
            onClick: (event) => {
              event.stopPropagation();
              void runtime.selectSkin(skin.id);
              closeMenu();
            }
          },
          el(doc, "span", { class: "ekdp-skin-quick-swatch", style: { background: skin.palette?.[scheme]?.accent || "#1783ff" } }),
          el(doc, "span", { class: "ekdp-skin-quick-item__name", text: skin.name }),
          el(doc, "span", { class: "ekdp-skin-quick-item__tag", text: tag })
        ));
      }
      menuEl.replaceChildren(
        el(
          doc,
          "div",
          { class: "ekdp-skin-quick-menu__head" },
          el(doc, "span", { text: "快捷换肤" }),
          el(doc, "button", { type: "button", class: "ekdp-skin-quick-close", text: "收起", onClick: (event) => {
            event.stopPropagation();
            closeMenu();
          } })
        ),
        list,
        el(
          doc,
          "div",
          { class: "ekdp-skin-quick-foot" },
          el(doc, "button", { type: "button", text: "打开皮肤中心", onClick: (event) => {
            event.stopPropagation();
            closeMenu();
            runtime.openStudio("gallery");
          } }),
          el(doc, "button", { type: "button", text: prefs.quickSwitcherCollapsed ? "展开胶囊" : "收成圆点", onClick: (event) => {
            event.stopPropagation();
            closeMenu();
            void runtime.updatePreferences({ quickSwitcherCollapsed: !prefs.quickSwitcherCollapsed });
          } }),
          el(doc, "button", { type: "button", text: prefs.soundMuted ? "开启提示音" : "静音", onClick: (event) => {
            event.stopPropagation();
            closeMenu();
            void runtime.updatePreferences({ soundMuted: !prefs.soundMuted });
          } }),
          el(doc, "button", { type: "button", title: "隐藏后可随时在外观与皮肤面板一键恢复", text: "暂时隐藏", onClick: (event) => {
            event.stopPropagation();
            closeMenu();
            void runtime.updatePreferences({ quickSwitcherMode: "hidden" });
          } })
        )
      );
    }
    function syncQuickOffset() {
      if (disposed || !shouldAnimate(() => doc)) return;
      let rightOffsetPx = 16;
      try {
        const width = Number((doc.defaultView || globalThis).innerWidth) || 0;
        if (width > 0) {
          for (const panel of doc.querySelectorAll(QUICK_PANEL_SELECTORS)) {
            const rect = panel.getBoundingClientRect?.();
            if (!rect || rect.width <= 0 || rect.height <= 0 || rect.right < width - 28 || rect.left <= 160) continue;
            const candidate = Math.round(width - rect.left + 14);
            if (candidate > rightOffsetPx && candidate < width - 160) rightOffsetPx = candidate;
          }
        }
      } catch {
      }
      if (lastRightOffsetPx !== rightOffsetPx) {
        quickWrap.style.right = `${rightOffsetPx}px`;
        lastRightOffsetPx = rightOffsetPx;
      }
    }
    function sync() {
      if (disposed) return;
      const snap = runtime.getSnapshot();
      const skin = snap.effectiveSkin;
      const prefs = snap.preferences;
      const official = !skin || skin.id === OFFICIAL_SKIN_ID;
      const effect = official ? "none" : skin.ambient?.effect || "none";
      const intensity = skin?.ambient?.intensity ?? 50;
      const paused = snap.lowPower === true || !shouldAnimate(() => doc) || prefersReducedMotion();
      const wantsParticles = effect === "sakura" || effect === "snow" || effect === "stardust";
      if (effect === "scanlines" || effect === "aurora-glow") {
        particlesEl.replaceChildren();
        particlesEl.hidden = true;
        lastParticleKey = "none";
        overlayEl.hidden = false;
        overlayEl.setAttribute("data-effect", effect);
        setCssVar(overlayEl, "--ekdp-ambient-alpha", (0.04 + intensity / 1400).toFixed(3));
        setLayerPaused(overlayEl, paused);
      } else if (wantsParticles && !prefersReducedMotion()) {
        overlayEl.hidden = true;
        const bucket = Math.max(10, Math.round(intensity / 10) * 10);
        const key2 = `${effect}:${bucket}`;
        if (lastParticleKey !== key2) {
          particlesEl.setAttribute("data-effect", effect);
          buildCssParticles(particlesEl, doc, effect, bucket);
          lastParticleKey = key2;
        }
        setLayerPaused(particlesEl, paused);
      } else {
        overlayEl.hidden = true;
        particlesEl.replaceChildren();
        particlesEl.hidden = true;
        lastParticleKey = "none";
      }
      const stickerUrl = !official && skin?.sticker?.enabled ? snap.assetUrls?.get?.("sticker") || snap.assetUrls?.get?.(skin.sticker.blobId) || "" : "";
      if (stickerUrl) {
        if (stickerImg.src !== stickerUrl) stickerImg.src = stickerUrl;
        stickerImg.setAttribute("data-pos", skin.sticker.position || "bottom-right");
        stickerImg.style.width = `${skin.sticker.sizePx || 148}px`;
        stickerImg.style.height = "auto";
        stickerImg.style.opacity = String((skin.sticker.opacity ?? 88) / 100);
        stickerImg.hidden = false;
      } else {
        stickerImg.hidden = true;
      }
      quickWrap.hidden = !(prefs.quickSwitcherMode === "always" || prefs.quickSwitcherMode === "auto" && !official);
      if (quickWrap.hidden) {
        closeMenu();
        return;
      }
      const scheme = snap.effectiveScheme || snap.scheme || "light";
      if (host.dataset.ekdpScheme !== scheme) host.dataset.ekdpScheme = scheme;
      if (shouldAnimate(() => doc)) {
        observeQuickPanels();
        syncQuickOffset();
      }
      const accent = skin?.palette?.[scheme]?.accent || "#1783ff";
      const skinName = skin?.name || "官方原版";
      const collapsed = Boolean(prefs.quickSwitcherCollapsed);
      const key = `${skin?.id || OFFICIAL_SKIN_ID}|${skinName}|${accent}|${collapsed ? 1 : 0}`;
      if (lastPillKey !== key) {
        lastPillKey = key;
        pillDot.style.background = accent;
        pillLabel.hidden = collapsed;
        pillLabel.textContent = collapsed ? "" : skinName;
        pillBtn.className = collapsed ? "ekdp-skin-quick-pill is-dot" : "ekdp-skin-quick-pill";
        pillBtn.title = collapsed ? `当前皮肤：${skinName}（点击切换）` : "点击快速切换皮肤或打开皮肤中心";
      }
      if (menuOpen) renderQuickMenu();
    }
    function observeQuickPanels() {
      if (!resizeObserver) return;
      for (const panel of [...observedPanels]) {
        if (!panel.isConnected || !panel.matches?.(QUICK_PANEL_SELECTORS)) {
          resizeObserver.unobserve(panel);
          observedPanels.delete(panel);
        }
      }
      for (const panel of doc.querySelectorAll(QUICK_PANEL_SELECTORS)) {
        if (!observedPanels.has(panel)) {
          resizeObserver.observe(panel);
          observedPanels.add(panel);
        }
      }
    }
    const onResize = () => {
      if (resizeRaf !== null || disposed || !shouldAnimate(() => doc)) return;
      if (typeof globalThis.requestAnimationFrame === "function") {
        resizeRaf = globalThis.requestAnimationFrame(() => {
          resizeRaf = null;
          observeQuickPanels();
          syncQuickOffset();
        });
      } else {
        resizeRaf = setTimeout(() => {
          resizeRaf = null;
          observeQuickPanels();
          syncQuickOffset();
        }, 0);
      }
    };
    const onActivity = () => sync();
    const onFocusShift = (event) => {
      if (quickWrap.contains?.(event?.target)) return;
      onResize();
    };
    const onDocPointerDown = (event) => {
      if (quickWrap.contains?.(event?.target)) return;
      if (menuOpen) closeMenu();
      onResize();
    };
    const onKeyDown = (event) => {
      if (menuOpen && event?.key === "Escape") closeMenu();
    };
    const onDismissPopovers = (event) => {
      if (menuOpen && event?.detail?.source !== "tweaks-quick-switcher") closeMenu();
      observeQuickPanels();
      onResize();
    };
    pillBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      menuOpen = !menuOpen;
      menuEl.hidden = !menuOpen;
      element.dataset.ekdpLayer = menuOpen ? "popover" : "ambient";
      if (menuOpen) {
        globalThis.dispatchEvent?.(new CustomEvent("ekd:dismiss-popovers", { detail: { source: "tweaks-quick-switcher" } }));
        renderQuickMenu({ force: true });
      } else {
        lastMenuKey = "";
      }
    });
    doc.addEventListener?.("pointerdown", onDocPointerDown, true);
    doc.addEventListener?.("click", onDocPointerDown);
    doc.addEventListener?.("keydown", onKeyDown);
    doc.addEventListener?.("visibilitychange", onActivity);
    doc.addEventListener?.("focusin", onFocusShift);
    doc.addEventListener?.("focusout", onFocusShift);
    doc.defaultView?.addEventListener?.("focus", onActivity);
    doc.defaultView?.addEventListener?.("blur", onActivity);
    globalThis.addEventListener?.("ekd:dismiss-popovers", onDismissPopovers);
    globalThis.addEventListener?.("resize", onResize);
    const stopMotion = watchMotionPreference(onActivity);
    const ResizeObserverClass = (doc.defaultView || globalThis).ResizeObserver;
    if (typeof ResizeObserverClass === "function") resizeObserver = new ResizeObserverClass(onResize);
    const unsubscribe = runtime.subscribe(sync);
    sync();
    return () => {
      disposed = true;
      if (resizeRaf !== null) {
        globalThis.cancelAnimationFrame?.(resizeRaf);
        clearTimeout(resizeRaf);
      }
      unsubscribe();
      stopMotion();
      resizeObserver?.disconnect();
      observedPanels.clear();
      doc.removeEventListener?.("pointerdown", onDocPointerDown, true);
      doc.removeEventListener?.("click", onDocPointerDown);
      doc.removeEventListener?.("keydown", onKeyDown);
      doc.removeEventListener?.("visibilitychange", onActivity);
      doc.removeEventListener?.("focusin", onFocusShift);
      doc.removeEventListener?.("focusout", onFocusShift);
      doc.defaultView?.removeEventListener?.("focus", onActivity);
      doc.defaultView?.removeEventListener?.("blur", onActivity);
      globalThis.removeEventListener?.("ekd:dismiss-popovers", onDismissPopovers);
      globalThis.removeEventListener?.("resize", onResize);
      host.remove();
    };
  };
}

// plugins/tweaks-src/src/styles/studio.css
var studio_default = ".ekds-root{position:relative;display:flex;flex-direction:column;height:100%;min-height:0;background:var(--ekds-bg,var(--ekdp-bg,var(--color-bg,transparent)));color:var(--ekds-text,var(--ekdp-text,var(--color-text,#1a1a1a)));font-family:var(--ekdp-font-ui,system-ui,-apple-system,sans-serif);font-size:12.5px;line-height:1.45;box-sizing:border-box}\n.ekds-root *,.ekds-root *::before,.ekds-root *::after{box-sizing:border-box}\n.ekds-root [hidden]{display:none!important}\n.ekds-header{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;border-bottom:1px solid var(--ekdp-line,rgba(128,128,128,.18));flex-shrink:0}\n.ekds-header__info{display:flex;align-items:center;gap:7px;min-width:0}\n.ekds-header__actions{display:flex;align-items:center;gap:4px;flex-shrink:0}\n.ekds-header__dot{width:10px;height:10px;border-radius:999px;flex-shrink:0;box-shadow:inset 0 0 0 1px rgba(255,255,255,.35)}\n.ekds-header__name{font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.ekds-main{flex:1 1 auto;min-height:0;overflow-y:auto;padding:10px 12px 16px}\n.ekds-view,.ekds-stack{display:flex;flex-direction:column;gap:9px}\n.ekds-toast{margin:8px 12px 0;padding:7px 10px;border-radius:8px;font-size:12px;background:color-mix(in srgb,var(--ekdp-accent,#1783ff) 14%,var(--ekdp-surface,#fff));border:1px solid color-mix(in srgb,var(--ekdp-accent,#1783ff) 32%,transparent)}\n.ekds-toast.is-error{background:color-mix(in srgb,#e11d48 12%,var(--ekdp-surface,#fff));border-color:color-mix(in srgb,#e11d48 38%,transparent)}\n.ekds-btn{display:inline-flex;align-items:center;justify-content:center;gap:5px;height:30px;padding:0 11px;border-radius:8px;border:1px solid var(--ekdp-line,rgba(128,128,128,.24));background:var(--ekdp-surface,transparent);color:inherit;font-size:12px;font-weight:500;cursor:pointer;white-space:nowrap;transition:border-color .14s,background-color .14s}\n.ekds-btn:hover:not(:disabled){border-color:var(--ekdp-accent,#1783ff)}\n.ekds-btn:disabled{opacity:.48;cursor:not-allowed}\n.ekds-btn-primary{background:var(--ekdp-accent,#1783ff);border-color:var(--ekdp-accent,#1783ff);color:var(--ekdp-text-on-accent,#fff)}\n.ekds-btn-ghost{background:transparent;border-color:transparent}\n.ekds-btn-ghost:hover:not(:disabled){background:var(--ekdp-hover,rgba(128,128,128,.1))}\n.ekds-btn-sm{height:26px;padding:0 9px;font-size:11.5px}\n.ekds-btn.is-dim{opacity:.58}\n.ekds-mini-btn{height:24px;padding:0 8px;border-radius:6px;border:1px solid var(--ekdp-line,rgba(128,128,128,.22));background:var(--ekdp-bg,transparent);color:inherit;font-size:11px;cursor:pointer}\n.ekds-mini-btn:hover{border-color:var(--ekdp-accent,#1783ff)}\n.ekds-mini-btn.is-danger:hover{border-color:#e11d48;color:#e11d48}\n.ekds-link-btn{border:0;background:transparent;color:var(--ekdp-accent,#1783ff);font-size:11.5px;font-weight:600;cursor:pointer;flex-shrink:0;padding:2px 4px}\n.ekds-pill{display:inline-flex;align-items:center;padding:2px 7px;border-radius:999px;font-size:10.5px;font-weight:600;background:color-mix(in srgb,var(--ekdp-accent,#1783ff) 14%,transparent);color:var(--ekdp-accent,#1783ff);flex-shrink:0}\n.ekds-onboarding{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;padding:9px 10px;border-radius:10px;background:color-mix(in srgb,var(--ekdp-accent,#1783ff) 9%,transparent);border:1px solid color-mix(in srgb,var(--ekdp-accent,#1783ff) 22%,transparent);font-size:11.5px;line-height:1.5}\n.ekds-filter-bar,.ekds-inline-btns,.ekds-mood-row,.ekds-health-tags{display:flex;flex-wrap:wrap;gap:5px}\n.ekds-chip{height:26px;padding:0 10px;border-radius:999px;border:1px solid var(--ekdp-line,rgba(128,128,128,.2));background:transparent;color:var(--ekdp-text-secondary,inherit);font-size:11.5px;cursor:pointer}\n.ekds-chip.is-active{background:color-mix(in srgb,var(--ekdp-accent,#1783ff) 14%,transparent);border-color:var(--ekdp-accent,#1783ff);color:var(--ekdp-text,inherit);font-weight:600}\n.ekds-toolbar{display:flex;flex-wrap:wrap;gap:6px;align-items:center}\n.ekds-toolbar__actions{display:flex;gap:5px;flex-shrink:0}\n.ekds-search,.ekds-input,.ekds-select,.ekds-textarea{width:100%;border-radius:8px;border:1px solid var(--ekdp-line,rgba(128,128,128,.24));background:var(--ekdp-bg,transparent);color:inherit;font:inherit;padding:5px 9px}\n.ekds-search{flex:1 1 130px;min-width:110px;height:30px}\n.ekds-select{width:auto;min-width:132px;max-width:100%;height:28px;padding:0 8px}\n.ekds-textarea{font-family:var(--ekdp-font-mono,ui-monospace,monospace);font-size:11.5px;resize:vertical}\n.ekds-feature-row{display:flex;gap:6px;align-items:stretch}\n.ekds-photo-strip{flex:1 1 auto;display:flex;flex-direction:column;align-items:flex-start;gap:2px;min-width:0;padding:8px 10px;border-radius:10px;border:1px dashed color-mix(in srgb,var(--ekds-accent,var(--ekdp-accent,#1783ff)) 44%,var(--ekds-line,var(--ekdp-line,#888)));background:color-mix(in srgb,var(--ekds-accent,var(--ekdp-accent,#1783ff)) 6%,transparent);color:inherit;text-align:left;cursor:pointer}\n.ekds-photo-strip:hover{background:color-mix(in srgb,var(--ekds-accent,var(--ekdp-accent,#1783ff)) 11%,transparent)}\n.ekds-snow-btn{height:auto;padding:0 11px;border-radius:10px;flex-shrink:0}\n.ekds-snow-btn.is-active{background:color-mix(in srgb,#38bdf8 18%,var(--ekds-surface,var(--ekdp-surface,transparent)));border-color:#38bdf8;color:var(--ekds-text,var(--ekdp-text,inherit));font-weight:600}\n.ekds-photo-strip__title{font-weight:600;font-size:12px}\n.ekds-photo-strip__hint,.ekds-muted{font-size:11.5px;color:var(--ekdp-text-secondary,#777);margin:0}\n.ekds-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(156px,1fr));gap:9px}\n.ekds-card{display:flex;flex-direction:column;border-radius:11px;border:1px solid var(--ekdp-line,rgba(128,128,128,.2));background:var(--ekdp-surface,transparent);overflow:hidden;cursor:pointer;transition:border-color .14s}\n.ekds-card:hover{border-color:color-mix(in srgb,var(--ekdp-accent,#1783ff) 55%,transparent)}\n.ekds-card.is-active{border-color:var(--ekdp-accent,#1783ff);box-shadow:0 0 0 1px var(--ekdp-accent,#1783ff)}\n.ekds-card__media{position:relative;padding:7px 7px 0}\n.ekds-card__tier,.ekds-card__active-pill{position:absolute;top:12px;left:12px;padding:1px 6px;border-radius:999px;font-size:10px;font-weight:600;background:rgba(15,20,30,.68);color:#fff}\n.ekds-card__active-pill{left:auto;right:34px;background:var(--ekdp-accent,#1783ff);color:var(--ekdp-text-on-accent,#fff)}\n.ekds-card__fav{position:absolute;top:10px;right:10px;width:22px;height:22px;border-radius:999px;border:0;background:rgba(15,20,30,.56);color:#fff;font-size:12px;line-height:22px;cursor:pointer;padding:0}\n.ekds-card__fav.is-fav{color:#fbbf24}\n.ekds-card__body{display:flex;flex-direction:column;gap:4px;padding:8px 9px 9px}\n.ekds-card__title{font-size:12.5px;font-weight:600}\n.ekds-card__desc{margin:0;font-size:11px;color:var(--ekdp-text-secondary,#777);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}\n.ekds-card__actions{display:flex;flex-wrap:wrap;gap:4px;padding-top:5px;margin-top:2px;border-top:1px solid var(--ekdp-line,rgba(128,128,128,.14))}\n.ekds-thumb{position:relative;display:flex;height:78px;border-radius:7px;border:1px solid rgba(128,128,128,.2);overflow:hidden}\n.ekds-thumb__glow{position:absolute;inset:0;pointer-events:none}\n.ekds-thumb__side{position:relative;width:26%;padding:7px 5px;border-right:1px solid rgba(128,128,128,.18);display:flex;flex-direction:column;gap:4px}\n.ekds-thumb__bar{height:4px;border-radius:99px;opacity:.55}\n.ekds-thumb__bar.is-accent{width:75%;opacity:1}\n.ekds-thumb__bar.is-short{width:55%}\n.ekds-thumb__stage{position:relative;flex:1;display:flex;flex-direction:column;gap:4px;padding:5px 6px}\n.ekds-thumb__head{display:flex;align-items:center;gap:4px;padding-bottom:3px;border-bottom:1px solid rgba(128,128,128,.15)}\n.ekds-thumb__dot{width:5px;height:5px;border-radius:99px}\n.ekds-thumb__head-line{width:32px;height:3px;border-radius:99px;background:currentColor;opacity:.2}\n.ekds-thumb__ubub{align-self:flex-end;width:52%;height:10px;border-radius:6px;border:1px solid transparent}\n.ekds-thumb__amsg{display:flex;flex-direction:column;gap:3px;padding:4px 5px;border-radius:5px;border:1px solid transparent}\n.ekds-thumb__line{height:3.5px;width:82%;border-radius:99px;opacity:.72}\n.ekds-thumb__line.is-code{height:8px;width:92%;border-radius:3px;border:1px solid transparent;opacity:.92}\n.ekds-thumb__composer{margin-top:auto;height:13px;border:1px solid transparent;display:flex;align-items:center;justify-content:flex-end;padding:0 3px}\n.ekds-thumb__send{width:7px;height:7px;border-radius:99px}\n.ekds-subhead{display:flex;align-items:center;gap:8px}\n.ekds-subhead__title{font-size:13.5px}\n.ekds-studio-name{flex:1;min-width:0;height:28px}\n.ekds-studio-body{display:flex;flex-direction:column;gap:9px;padding-bottom:54px}\n.ekds-step,.ekds-panel-card{border-radius:10px;border:1px solid var(--ekdp-line,rgba(128,128,128,.2));background:var(--ekdp-surface,transparent);padding:10px 11px;display:flex;flex-direction:column;gap:9px}\n.ekds-step__sum{font-weight:600;font-size:12.5px;cursor:pointer;list-style:none}\n.ekds-step__body{display:flex;flex-direction:column;gap:9px;padding-top:8px}\n.ekds-panel-card__head,.ekds-field-row{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}\n.ekds-check-row{display:flex;align-items:center;gap:7px;cursor:pointer;font-size:12px}\n.ekds-mood-chip{display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 8px;border-radius:999px;border:1px solid var(--ekdp-line,rgba(128,128,128,.22));background:var(--ekdp-bg,transparent);color:inherit;font-size:11px;cursor:pointer}\n.ekds-mood-chip:hover{border-color:var(--ekdp-accent,#1783ff)}\n.ekds-mood-dot{width:8px;height:8px;border-radius:999px}\n.ekds-scheme-switch{display:flex;align-items:center;gap:6px;flex-wrap:wrap}\n.ekds-readability{margin-left:auto;font-size:11px;color:#16a34a;font-weight:600}\n.ekds-readability.is-warn{color:#d97706}\n.ekds-color-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}\n.ekds-swatch-item{display:flex;align-items:center;gap:7px;padding:5px 7px;border-radius:8px;border:1px solid var(--ekdp-line,rgba(128,128,128,.18));background:var(--ekdp-bg,transparent);cursor:pointer}\n.ekds-swatch-picker{width:24px;height:24px;padding:0;border:0;background:transparent;cursor:pointer;flex-shrink:0}\n.ekds-swatch-meta{display:flex;flex-direction:column;min-width:0;font-size:11px}\n.ekds-swatch-hex{font-size:10px;color:var(--ekdp-text-secondary,#777)}\n.ekds-range{display:flex;flex-direction:column;gap:3px;font-size:12px}\n.ekds-range__head{display:flex;justify-content:space-between}\n.ekds-range__val{font-variant-numeric:tabular-nums;color:var(--ekdp-text-secondary,#777);font-size:11.5px}\n.ekds-range__input{width:100%;accent-color:var(--ekdp-accent,#1783ff)}\n.ekds-sticky-bar{position:sticky;bottom:0;display:flex;justify-content:flex-end;gap:6px;padding:9px 0 4px;background:var(--ekdp-bg,var(--color-bg,#fff));border-top:1px solid var(--ekdp-line,rgba(128,128,128,.18))}\n.ekds-warn-box,.ekds-parse-msg.is-error{padding:7px 9px;border-radius:8px;font-size:11.5px;background:color-mix(in srgb,#f59e0b 14%,transparent);border:1px solid color-mix(in srgb,#f59e0b 36%,transparent)}\n.ekds-parse-msg.is-error{background:color-mix(in srgb,#e11d48 12%,transparent);border-color:color-mix(in srgb,#e11d48 34%,transparent)}\n.ekds-import-preview{display:grid;grid-template-columns:112px minmax(0,1fr);gap:10px;align-items:center;padding:8px;border-radius:8px;background:var(--ekdp-bg,transparent);border:1px solid var(--ekdp-line,rgba(128,128,128,.18))}\n.ekds-import-preview__meta{display:flex;flex-direction:column;gap:3px;min-width:0}\n.ekds-steps-ol{margin:0;padding-left:18px;display:flex;flex-direction:column;gap:4px;font-size:11.5px;color:var(--ekdp-text-secondary,#777)}\n.ekds-health-tag{padding:2px 7px;border-radius:6px;font-size:11px;background:var(--ekdp-hover,rgba(128,128,128,.1))}\n.ekds-health-tag.is-ok{background:color-mix(in srgb,#16a34a 14%,transparent);color:#16a34a}\n.ekds-empty{text-align:center;padding:20px 10px;color:var(--ekdp-text-secondary,#777)}\n.ekds-drop-overlay{position:absolute;inset:0;z-index:20;display:flex;align-items:center;justify-content:center;padding:18px;background:color-mix(in srgb,var(--ekdp-bg,#121212) 86%,transparent)}\n.ekds-drop-overlay__box{display:flex;flex-direction:column;align-items:center;gap:6px;padding:22px 18px;border-radius:14px;border:2px dashed var(--ekdp-accent,#1783ff);background:var(--ekdp-surface,#fff);text-align:center}\n";

// plugins/tweaks-src/src/ui/skin-thumb.js
var PROCEDURAL_THUMB_BG = Object.freeze({
  "aurora-glass": "radial-gradient(circle at 20% 25%, rgba(59,130,246,.34), transparent 62%), radial-gradient(circle at 82% 72%, rgba(168,85,247,.28), transparent 60%)",
  "sakura-dusk": "radial-gradient(circle at 78% 22%, rgba(244,114,182,.36), transparent 60%), radial-gradient(circle at 20% 80%, rgba(251,146,60,.24), transparent 60%)",
  "cyber-grid": "radial-gradient(circle at 78% 22%, rgba(20,184,166,.32), transparent 60%), repeating-linear-gradient(90deg, rgba(45,212,191,.1) 0 1px, transparent 1px 10px)",
  "warm-paper": "radial-gradient(circle at 84% 16%, rgba(196,93,59,.14), transparent 64%)",
  "retro-blue": "linear-gradient(180deg, #b8dafc 0%, #eaf4ff 48%, #ddecfc 100%)"
});
function resolvePreviewScheme(skin, hostScheme) {
  if (skin?.appearance === "light") return "light";
  if (skin?.appearance === "dark") return "dark";
  return hostScheme === "dark" ? "dark" : "light";
}
function createSkinThumb(doc, skin, hostScheme) {
  const sideBar = el(
    doc,
    "div",
    { class: "ekds-thumb__side" },
    el(doc, "span", { class: "ekds-thumb__bar is-accent" }),
    el(doc, "span", { class: "ekds-thumb__bar" }),
    el(doc, "span", { class: "ekds-thumb__bar is-short" })
  );
  const sideAccentBar = sideBar.children[0];
  const sideLine1 = sideBar.children[1];
  const sideLine2 = sideBar.children[2];
  const headerDot = el(doc, "span", { class: "ekds-thumb__dot" });
  const headerBar = el(doc, "div", { class: "ekds-thumb__head" }, headerDot, el(doc, "span", { class: "ekds-thumb__head-line" }));
  const userBubble = el(doc, "div", { class: "ekds-thumb__ubub" });
  const aiLine1 = el(doc, "span", { class: "ekds-thumb__line" });
  const aiLine2 = el(doc, "span", { class: "ekds-thumb__line is-code" });
  const aiCard = el(doc, "div", { class: "ekds-thumb__amsg" }, aiLine1, aiLine2);
  const composerSend = el(doc, "span", { class: "ekds-thumb__send" });
  const composer = el(doc, "div", { class: "ekds-thumb__composer" }, composerSend);
  const stage = el(doc, "div", { class: "ekds-thumb__stage" }, headerBar, userBubble, aiCard, composer);
  const overlay = el(doc, "div", { class: "ekds-thumb__glow", "aria-hidden": "true" });
  const root = el(doc, "div", { class: "ekds-thumb", "aria-hidden": "true" }, overlay, sideBar, stage);
  let lastSig = "";
  function update(nextSkin, nextHostScheme) {
    if (!nextSkin) return;
    const scheme = resolvePreviewScheme(nextSkin, nextHostScheme);
    const p = nextSkin.palette?.[scheme] || nextSkin.palette?.light;
    if (!p) return;
    const wpKey = nextSkin.wallpaper?.mode === "procedural" ? nextSkin.wallpaper.procedural : nextSkin.wallpaper?.mode;
    const sig = `${nextSkin.id}|${scheme}|${p.bg}|${p.sidebarBg}|${p.accent}|${p.text}|${p.userBubbleBg}|${p.composerBg}|${p.codeBg}|${wpKey}|${nextSkin.geometry?.radiusScale}`;
    if (sig === lastSig) return;
    lastSig = sig;
    root.style.background = p.bg;
    root.style.borderColor = p.line;
    overlay.style.backgroundImage = nextSkin.wallpaper?.mode === "procedural" ? PROCEDURAL_THUMB_BG[nextSkin.wallpaper.procedural] || "none" : nextSkin.wallpaper?.mode === "blob" ? `radial-gradient(circle at 75% 24%, ${p.accentSoft}, transparent 68%)` : "none";
    sideBar.style.background = p.sidebarBg;
    sideBar.style.borderRightColor = p.line;
    sideAccentBar.style.background = p.accent;
    sideLine1.style.background = p.textMuted;
    sideLine2.style.background = p.line;
    headerBar.style.borderBottomColor = p.line;
    headerDot.style.background = p.accent;
    userBubble.style.background = p.userBubbleBg;
    userBubble.style.borderColor = p.line;
    aiCard.style.background = nextSkin.material?.readingPlate ? p.surfaceRaised : "transparent";
    aiCard.style.borderColor = nextSkin.material?.readingPlate ? p.line : "transparent";
    aiLine1.style.background = p.text;
    aiLine2.style.background = p.codeBg;
    aiLine2.style.borderColor = p.line;
    composer.style.background = p.composerBg;
    composer.style.borderColor = p.line;
    composer.style.borderRadius = nextSkin.geometry?.radiusScale === "sharp" ? "3px" : "8px";
    composerSend.style.background = p.accent;
  }
  update(skin, hostScheme);
  return { el: root, update };
}

// plugins/tweaks-src/src/ui/views/gallery-view.js
var FILTER_OPTIONS = Object.freeze([
  { id: "all", label: "全部" },
  { id: "showcase", label: "氛围高定" },
  { id: "simple", label: "轻量护眼" },
  { id: "custom", label: "我的皮肤" },
  { id: "favorites", label: "收藏" }
]);
function createGalleryView({ doc, runtime, onNavigate, onShareSkin, onExportSkin, onPickPhoto }) {
  let activeFilter = "all";
  let searchQuery = "";
  let lastOrderKey = "";
  const cardMap = /* @__PURE__ */ new Map();
  const onboardingDismissBtn = el(doc, "button", {
    type: "button",
    class: "ekds-link-btn",
    text: "知道了",
    onClick: () => void runtime.updatePreferences({ dismissedOnboarding: true })
  });
  const onboardingBanner = el(
    doc,
    "div",
    { class: "ekds-onboarding", "data-ekdp-onboarding": "1" },
    el(
      doc,
      "div",
      { class: "ekds-onboarding__text" },
      el(doc, "strong", { text: "3 秒上手换肤：" }),
      "点卡片秒换皮 · 拖一张图片进来自动配色 · 点「导入」直接用社区主题，随时可一键恢复官方。"
    ),
    onboardingDismissBtn
  );
  const filterBtns = /* @__PURE__ */ new Map();
  const filterBar = el(doc, "div", { class: "ekds-filter-bar", role: "tablist" });
  for (const item of FILTER_OPTIONS) {
    const btn = el(doc, "button", {
      type: "button",
      class: "ekds-chip" + (item.id === activeFilter ? " is-active" : ""),
      role: "tab",
      "aria-selected": item.id === activeFilter ? "true" : "false",
      "data-filter-id": item.id,
      text: item.label,
      onClick: () => {
        if (activeFilter === item.id) return;
        activeFilter = item.id;
        for (const [id, b] of filterBtns) {
          const on = id === activeFilter;
          b.classList.toggle("is-active", on);
          b.setAttribute("aria-selected", on ? "true" : "false");
        }
        applyVisibilityFilter(runtime.getSnapshot());
      }
    });
    filterBtns.set(item.id, btn);
    filterBar.append(btn);
  }
  const searchInput = el(doc, "input", {
    type: "search",
    class: "ekds-search",
    placeholder: "搜索皮肤名称或风格…",
    "aria-label": "搜索皮肤",
    onInput: (e) => {
      searchQuery = String(e.target?.value || "").trim().toLowerCase();
      applyVisibilityFilter(runtime.getSnapshot());
    }
  });
  const createBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-primary",
    "data-ekdp-open-view": "studio",
    text: "+ 制作",
    onClick: () => onNavigate("studio", { mode: "create" })
  });
  const importBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn",
    "data-ekdp-open-view": "import",
    text: "导入",
    onClick: () => onNavigate("import")
  });
  const layoutBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn",
    "data-ekdp-open-view": "layout",
    text: "排版",
    onClick: () => onNavigate("layout")
  });
  const toolbar = el(
    doc,
    "div",
    { class: "ekds-toolbar" },
    searchInput,
    el(doc, "div", { class: "ekds-toolbar__actions" }, createBtn, importBtn, layoutBtn)
  );
  const snowBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-sm ekds-snow-btn",
    "data-ekdp-composer-snow-toggle": "1",
    text: "❄ 输入框落雪",
    title: "可独立开关的反重力风输入框落雪特效（适配任意皮肤与亮/暗模式）",
    onClick: () => {
      const cur = runtime.getSnapshot().preferences?.composerEffect === "snow";
      void runtime.updatePreferences({ composerEffect: cur ? "none" : "snow" });
    }
  });
  const photoStrip = el(
    doc,
    "button",
    {
      type: "button",
      class: "ekds-photo-strip",
      onClick: () => onPickPhoto()
    },
    el(doc, "span", { class: "ekds-photo-strip__title", text: "一图生成专属皮肤" }),
    el(doc, "span", { class: "ekds-photo-strip__hint", text: "选图或直接拖入任意图片，自动取色并开启护眼底板" })
  );
  const quickFeatureRow = el(doc, "div", { class: "ekds-feature-row" }, photoStrip, snowBtn);
  const grid = el(doc, "div", { class: "ekds-grid" });
  const emptyState = el(
    doc,
    "div",
    { class: "ekds-empty", hidden: true },
    el(doc, "p", { text: "当前分类下还没有皮肤" }),
    el(doc, "button", {
      type: "button",
      class: "ekds-btn",
      text: "查看全部皮肤",
      onClick: () => {
        activeFilter = "all";
        searchQuery = "";
        searchInput.value = "";
        for (const [id, b] of filterBtns) {
          const on = id === "all";
          b.classList.toggle("is-active", on);
          b.setAttribute("aria-selected", on ? "true" : "false");
        }
        applyVisibilityFilter(runtime.getSnapshot());
      }
    })
  );
  const root = el(
    doc,
    "div",
    { class: "ekds-view ekds-gallery-view", "data-ekdp-view": "gallery" },
    onboardingBanner,
    filterBar,
    toolbar,
    quickFeatureRow,
    grid,
    emptyState
  );
  function createCardHandle(skin, scheme) {
    let currentSkin = skin;
    const thumb = createSkinThumb(doc, skin, scheme);
    const favBtn = el(doc, "button", {
      type: "button",
      class: "ekds-card__fav",
      title: "收藏皮肤",
      text: "☆",
      onClick: (e) => {
        e.stopPropagation();
        void runtime.toggleFavorite(currentSkin.id);
      }
    });
    const tierBadge = el(doc, "span", { class: "ekds-card__tier" });
    const activePill = el(doc, "span", { class: "ekds-card__active-pill", text: "使用中", hidden: true });
    const titleEl = el(doc, "strong", { class: "ekds-card__title" });
    const descEl = el(doc, "p", { class: "ekds-card__desc" });
    const editBtn = el(doc, "button", {
      type: "button",
      class: "ekds-mini-btn",
      text: "微调外观",
      onClick: (e) => {
        e.stopPropagation();
        onNavigate("studio", { mode: "edit", skin: currentSkin });
      }
    });
    const shareBtn = el(doc, "button", {
      type: "button",
      class: "ekds-mini-btn",
      text: "分享",
      onClick: (e) => {
        e.stopPropagation();
        onShareSkin(currentSkin);
      }
    });
    const exportBtn = el(doc, "button", {
      type: "button",
      class: "ekds-mini-btn",
      text: "导出",
      onClick: (e) => {
        e.stopPropagation();
        onExportSkin(currentSkin);
      }
    });
    const deleteBtn = el(doc, "button", {
      type: "button",
      class: "ekds-mini-btn is-danger",
      text: "删除",
      hidden: true,
      onClick: (e) => {
        e.stopPropagation();
        if (!currentSkin.builtin) void runtime.deleteCustomSkin(currentSkin.id);
      }
    });
    const quickActions = el(doc, "div", { class: "ekds-card__actions", hidden: true }, editBtn, shareBtn, exportBtn, deleteBtn);
    const card = el(
      doc,
      "article",
      {
        class: "ekds-card",
        "data-skin-card": skin.id,
        tabIndex: 0,
        onClick: () => void runtime.selectSkin(currentSkin.id),
        onKeydown: (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            void runtime.selectSkin(currentSkin.id);
          }
        }
      },
      el(doc, "div", { class: "ekds-card__media" }, thumb.el, tierBadge, activePill, favBtn),
      el(doc, "div", { class: "ekds-card__body" }, titleEl, descEl, quickActions)
    );
    function update(nextSkin, { isActive, isFav, scheme: nextScheme }) {
      currentSkin = nextSkin;
      thumb.update(nextSkin, nextScheme);
      card.classList.toggle("is-active", isActive);
      activePill.hidden = !isActive;
      const tierText = nextSkin.id === OFFICIAL_SKIN_ID ? "官方" : nextSkin.tier === "showcase" ? "高定" : nextSkin.tier === "custom" ? "自建" : "轻量";
      if (tierBadge.textContent !== tierText) tierBadge.textContent = tierText;
      if (titleEl.textContent !== nextSkin.name) titleEl.textContent = nextSkin.name;
      const descText = nextSkin.subtitle || "双击或点按立即应用这套配色";
      if (descEl.textContent !== descText) descEl.textContent = descText;
      favBtn.textContent = isFav ? "★" : "☆";
      favBtn.classList.toggle("is-fav", isFav);
      favBtn.hidden = nextSkin.id === OFFICIAL_SKIN_ID;
      const showActions = isActive && nextSkin.id !== OFFICIAL_SKIN_ID;
      quickActions.hidden = !showActions;
      deleteBtn.hidden = Boolean(nextSkin.builtin);
    }
    return {
      el: card,
      getSkin: () => currentSkin,
      update
    };
  }
  function matchesFilter(skin, favSet) {
    if (activeFilter === "showcase" && skin.tier !== "showcase") return false;
    if (activeFilter === "simple" && skin.tier !== "simple") return false;
    if (activeFilter === "custom" && skin.tier !== "custom") return false;
    if (activeFilter === "favorites" && !favSet.has(skin.id)) return false;
    if (searchQuery) {
      const hay = `${skin.name} ${skin.subtitle} ${(skin.tags || []).join(" ")}`.toLowerCase();
      if (!hay.includes(searchQuery)) return false;
    }
    return true;
  }
  function applyVisibilityFilter(snap) {
    const favSet = new Set(snap.preferences?.favoriteSkinIds || []);
    let visibleCount = 0;
    for (const handle of cardMap.values()) {
      const visible = matchesFilter(handle.getSkin(), favSet);
      handle.el.hidden = !visible;
      if (visible) visibleCount += 1;
    }
    emptyState.hidden = visibleCount > 0;
  }
  function sync(snap) {
    onboardingBanner.hidden = Boolean(snap.preferences?.dismissedOnboarding);
    const snowOn = snap.preferences?.composerEffect === "snow";
    snowBtn.classList.toggle("is-active", snowOn);
    snowBtn.setAttribute("aria-pressed", snowOn ? "true" : "false");
    snowBtn.textContent = snowOn ? "❄ 落雪已开" : "❄ 输入框落雪";
    const allSkins = runtime.getAllSkins();
    const activeId = snap.effectiveSkin?.id || OFFICIAL_SKIN_ID;
    const favSet = new Set(snap.preferences?.favoriteSkinIds || []);
    const scheme = snap.scheme === "dark" ? "dark" : "light";
    const nextIdSet = new Set(allSkins.map((s) => s.id));
    for (const [id, handle] of cardMap.entries()) {
      if (!nextIdSet.has(id)) {
        handle.el.remove();
        cardMap.delete(id);
      }
    }
    const orderKey = allSkins.map((s) => s.id).join("|");
    const orderChanged = orderKey !== lastOrderKey;
    for (const skin of allSkins) {
      let handle = cardMap.get(skin.id);
      if (!handle) {
        handle = createCardHandle(skin, scheme);
        cardMap.set(skin.id, handle);
        grid.append(handle.el);
      } else if (orderChanged) {
        grid.append(handle.el);
      }
      handle.update(skin, {
        isActive: skin.id === activeId,
        isFav: favSet.has(skin.id),
        scheme
      });
    }
    lastOrderKey = orderKey;
    applyVisibilityFilter(snap);
  }
  return { el: root, sync };
}

// plugins/tweaks-src/src/ui/views/import-view.js
var SOURCE_LABELS = Object.freeze({
  "kimi-skin-v1": "KimiCode+ 分享码",
  "codex-theme-v1": "Codex 桌面主题",
  "vscode-theme": "VS Code 颜色主题",
  base24: "Base24 社区色板",
  base16: "Base16 社区色板",
  json: "KimiCode+ 皮肤 JSON",
  "palette-json": "简易色板 JSON"
});
function createImportView({ doc, runtime, onBack, onToast, onShareSkin, onExportSkin, onDropFile }) {
  let parsedResult = null;
  let previewThumb = null;
  const backBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-ghost",
    text: "← 返回画廊",
    onClick: () => {
      runtime.setPreviewSkin(null);
      onBack();
    }
  });
  const head = el(
    doc,
    "div",
    { class: "ekds-subhead" },
    backBtn,
    el(doc, "strong", { class: "ekds-subhead__title", text: "导入与共创" })
  );
  const fileInput = el(doc, "input", {
    type: "file",
    accept: ".zip,.json,.yaml,.yml,.txt,image/png,image/jpeg,image/webp,image/gif",
    hidden: true,
    onChange: async () => {
      const file = fileInput.files?.[0];
      fileInput.value = "";
      if (file) await onDropFile(file);
    }
  });
  const pickFileBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-sm",
    text: "选择文件（ZIP / VS Code JSON / Base16 / 图片）",
    onClick: () => fileInput.click()
  });
  const pasteArea = el(doc, "textarea", {
    class: "ekds-textarea",
    rows: 5,
    "data-ekdp-import-input": "1",
    placeholder: "直接粘贴任意格式：\n• kimi-skin-v1:... 分享码\n• codex-theme-v1:{...} Codex 主题\n• VS Code 颜色主题 JSON（含 colors 字段）\n• Base16 / Base24 JSON 或 YAML 色板",
    onInput: () => parseInputText()
  });
  const formatBadge = el(doc, "span", { class: "ekds-pill", hidden: true });
  const parseMsg = el(doc, "div", { class: "ekds-parse-msg", hidden: true });
  const previewSlot = el(doc, "div", { class: "ekds-import-preview", hidden: true });
  const previewName = el(doc, "strong");
  const previewSub = el(doc, "small", { class: "ekds-muted" });
  const tryPreviewBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-sm",
    text: "试看效果",
    disabled: true,
    onClick: () => {
      if (!parsedResult?.ok) return;
      runtime.setPreviewSkin(parsedResult.skin);
      onToast(`正在预览「${parsedResult.skin.name}」，确认喜欢后点「导入并应用」`);
    }
  });
  const applyImportBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-primary ekds-btn-sm",
    "data-ekdp-import-apply": "1",
    text: "导入并应用",
    disabled: true,
    onClick: async () => {
      if (!parsedResult?.ok) return;
      try {
        const saved = await runtime.saveCustomSkin(parsedResult.skin, { activate: true });
        pasteArea.value = "";
        parsedResult = null;
        resetParseUi();
        onToast(`已导入并启用「${saved.name}」`);
        onBack();
      } catch (err) {
        onToast(err?.message || "导入失败", true);
      }
    }
  });
  const importCard = el(
    doc,
    "section",
    { class: "ekds-panel-card" },
    el(
      doc,
      "div",
      { class: "ekds-panel-card__head" },
      el(doc, "strong", { text: "全能主题导入" }),
      formatBadge
    ),
    el(doc, "p", { class: "ekds-muted", text: "粘贴分享码/主题文本，或直接把文件拖进整个面板，自动识别并补齐浅色/深色可读性。" }),
    pickFileBtn,
    fileInput,
    pasteArea,
    parseMsg,
    previewSlot,
    el(doc, "div", { class: "ekds-inline-btns" }, tryPreviewBtn, applyImportBtn)
  );
  const copyAiPromptBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-sm",
    text: "复制 AI 造皮指令",
    onClick: async () => {
      const ok = await copyTextToClipboard(buildAiSkinPromptTemplate());
      onToast(ok ? "已复制造皮指令！发给 AI 描述风格后，把结果粘贴到上方即可" : "复制失败，请检查剪贴板权限", !ok);
    }
  });
  const aiCard = el(
    doc,
    "section",
    { class: "ekds-panel-card" },
    el(doc, "strong", { text: "让 AI 帮我造皮（3 步）" }),
    el(
      doc,
      "ol",
      { class: "ekds-steps-ol" },
      el(doc, "li", { text: "点下方按钮复制造皮指令" }),
      el(doc, "li", { text: "发给 Kimi Code，描述你想要的氛围（如「京都雨夜书房」「红白机复古」）" }),
      el(doc, "li", { text: "把 AI 回复的 JSON 粘贴回上方输入框，一键预览并启用" })
    ),
    copyAiPromptBtn
  );
  const copyShareBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-sm",
    text: "复制当前皮肤分享码",
    onClick: () => {
      const skin = runtime.getSnapshot().effectiveSkin;
      if (skin.id === OFFICIAL_SKIN_ID) {
        onToast("当前是官方原版，切换任意皮肤后即可分享");
        return;
      }
      onShareSkin(skin);
    }
  });
  const exportZipBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-sm",
    text: "导出完整皮肤包 (.zip)",
    onClick: () => {
      const skin = runtime.getSnapshot().effectiveSkin;
      if (skin.id === OFFICIAL_SKIN_ID) {
        onToast("当前是官方原版，切换任意皮肤后即可导出");
        return;
      }
      onExportSkin(skin);
    }
  });
  const exportCard = el(
    doc,
    "section",
    { class: "ekds-panel-card" },
    el(doc, "strong", { text: "分享与导出当前皮肤" }),
    el(doc, "p", { class: "ekds-muted", text: "分享码适合聊天快速传配色；ZIP 整包会同时打包壁纸、立绘与提示音素材。" }),
    el(doc, "div", { class: "ekds-inline-btns" }, copyShareBtn, exportZipBtn)
  );
  const quotaText = el(doc, "small", { class: "ekds-muted", text: "已用素材空间：0 B" });
  const cleanupBtn = el(doc, "button", {
    type: "button",
    class: "ekds-mini-btn",
    text: "清理闲置素材",
    onClick: async () => {
      try {
        const out = await runtime.cleanupOrphans();
        if (out?.skipped) {
          onToast(out.reason || "皮肤配置暂未读取完整，已跳过清理，请稍后重试");
        } else {
          onToast(out.deletedCount > 0 ? `已清理 ${out.deletedCount} 个闲置素材，释放 ${formatBytes(out.reclaimedBytes)}` : "没有需要清理的闲置素材");
        }
      } catch (error) {
        onToast(`清理未完成：${error?.message || error}`);
      }
    }
  });
  const healthSummary = el(doc, "small", { class: "ekds-muted", text: "正在检测页面适配…" });
  const healthTags = el(doc, "div", { class: "ekds-health-tags" });
  const maintDetails = el(
    doc,
    "details",
    { class: "ekds-step" },
    el(doc, "summary", { class: "ekds-step__sum", text: "素材管理与界面适配体检" }),
    el(
      doc,
      "div",
      { class: "ekds-step__body" },
      el(doc, "div", { class: "ekds-field-row" }, quotaText, cleanupBtn),
      healthSummary,
      healthTags
    )
  );
  const root = el(
    doc,
    "div",
    { class: "ekds-view ekds-import-view", "data-ekdp-view": "import", hidden: true },
    head,
    importCard,
    aiCard,
    exportCard,
    maintDetails
  );
  function resetParseUi() {
    formatBadge.hidden = true;
    parseMsg.hidden = true;
    previewSlot.hidden = true;
    tryPreviewBtn.disabled = true;
    applyImportBtn.disabled = true;
  }
  function parseInputText() {
    const raw = pasteArea.value.trim();
    if (!raw) {
      parsedResult = null;
      resetParseUi();
      return;
    }
    const res = decodeSkinShareCode(raw);
    parsedResult = res;
    if (!res.ok) {
      formatBadge.hidden = true;
      previewSlot.hidden = true;
      tryPreviewBtn.disabled = true;
      applyImportBtn.disabled = true;
      parseMsg.className = "ekds-parse-msg is-error";
      parseMsg.textContent = res.error;
      parseMsg.hidden = false;
      return;
    }
    const scheme = runtime.getSnapshot().scheme;
    formatBadge.textContent = `已识别：${SOURCE_LABELS[res.source] || res.source}`;
    formatBadge.hidden = false;
    parseMsg.hidden = true;
    if (!previewThumb) {
      previewThumb = createSkinThumb(doc, res.skin, scheme);
      previewSlot.append(previewThumb.el, el(doc, "div", { class: "ekds-import-preview__meta" }, previewName, previewSub));
    } else {
      previewThumb.update(res.skin, scheme);
    }
    previewName.textContent = res.skin.name;
    previewSub.textContent = res.skin.subtitle || "已自动校验并补齐双色可读性";
    previewSlot.hidden = false;
    tryPreviewBtn.disabled = false;
    applyImportBtn.disabled = false;
  }
  function loadTextForImport(text) {
    pasteArea.value = String(text || "");
    parseInputText();
  }
  function sync(snap) {
    const q = snap.blobQuota || { totalBytes: 0, quotaBytes: 32 * 1024 * 1024, count: 0 };
    quotaText.textContent = `素材占用：${formatBytes(q.totalBytes)} / ${formatBytes(q.quotaBytes)}（${q.count} 个文件）`;
    const regions = snap.anchorReport?.regions || [];
    const matchedCount = regions.filter((r) => r.matched).length;
    healthSummary.textContent = regions.length > 0 ? `当前页面适配：${matchedCount} / ${regions.length} 个主要区域已正常识别` : "当前使用官方原版，切至任意皮肤后自动启用界面适配";
    if (healthTags.children.length !== regions.length) {
      healthTags.replaceChildren();
      for (const r of regions) {
        healthTags.append(el(doc, "span", {
          class: "ekds-health-tag" + (r.matched ? " is-ok" : ""),
          text: `${r.label}${r.matched ? " ✓" : " · 待进入"}`
        }));
      }
    } else {
      for (let i = 0; i < regions.length; i += 1) {
        const r = regions[i];
        const node = healthTags.children[i];
        node.className = "ekds-health-tag" + (r.matched ? " is-ok" : "");
        node.textContent = `${r.label}${r.matched ? " ✓" : " · 待进入"}`;
      }
    }
  }
  return { el: root, sync, loadTextForImport };
}

// plugins/tweaks-src/src/ui/controls.js
function makeSelect(doc, options, onChange) {
  const select = el(doc, "select", { class: "ekds-select", onChange: () => onChange(select.value) });
  for (const [value, label] of options) select.append(el(doc, "option", { value, text: label }));
  return select;
}
function makeRange(doc, { label, min, max, step = 1, unit = "%", onInput }) {
  const valEl = el(doc, "span", { class: "ekds-range__val", text: `${min}${unit}` });
  const input = el(doc, "input", {
    type: "range",
    class: "ekds-range__input",
    min: String(min),
    max: String(max),
    step: String(step),
    onInput: () => {
      const v = Number(input.value);
      valEl.textContent = `${v}${unit}`;
      onInput(v);
    }
  });
  return {
    el: el(
      doc,
      "label",
      { class: "ekds-range" },
      el(doc, "div", { class: "ekds-range__head" }, el(doc, "span", { text: label }), valEl),
      input
    ),
    set(v) {
      input.value = String(v);
      valEl.textContent = `${v}${unit}`;
    }
  };
}
function makeFieldRow(doc, label, ...controls) {
  return el(doc, "div", { class: "ekds-field-row" }, el(doc, "span", { text: label }), ...controls);
}
function makeCheckRow(doc, input, label) {
  return el(doc, "label", { class: "ekds-check-row" }, input, el(doc, "span", { text: label }));
}

// plugins/tweaks-src/src/ui/views/layout-view.js
function createLayoutView({ doc, runtime, onBack }) {
  const head = el(
    doc,
    "div",
    { class: "ekds-subhead" },
    el(doc, "button", { type: "button", class: "ekds-btn ekds-btn-ghost", text: "← 返回画廊", onClick: onBack }),
    el(doc, "strong", { class: "ekds-subhead__title", text: "阅读与排版" })
  );
  const wideCheck = el(doc, "input", { type: "checkbox", onChange: () => void runtime.updateTweaksConfig({ widescreen: wideCheck.checked }) });
  const widthRange = makeRange(doc, { label: "宽屏最大宽度", min: 840, max: 1800, step: 20, unit: "px", onInput: (v) => void runtime.updateTweaksConfig({ chatMaxWidth: v, widescreen: true }) });
  const tidyCheck = el(doc, "input", { type: "checkbox", onChange: () => void runtime.updateTweaksConfig({ sidebarTidy: tidyCheck.checked }) });
  const densitySel = makeSelect(doc, [["default", "默认间距"], ["airy", "舒展（留白更多）"], ["compact", "紧凑（一屏看更多）"]], (v) => void runtime.updateTweaksConfig({ density: v }));
  const bodyScaleSel = makeSelect(doc, [["90", "较小 · 90%"], ["100", "默认 · 100%"], ["110", "舒适 · 110%"], ["120", "大字 · 120%"]], (v) => void runtime.updateTweaksConfig({ bodyFontScale: Number(v) }));
  const codeScaleRange = makeRange(doc, { label: "代码块字号比例", min: 85, max: 120, step: 5, onInput: (v) => void runtime.updateTweaksConfig({ subtleCodeFontScale: v }) });
  const cornerSel = makeSelect(doc, [["default", "默认圆角"], ["soft", "柔和圆角 · 18px"], ["square", "利落直角 · 4px"]], (v) => void runtime.updateTweaksConfig({ cornerStyle: v }));
  const accentPresetSel = makeSelect(doc, [
    ["default", "默认（跟随官方）"],
    ["glacier", "冰川蓝 (#1783ff)"],
    ["emerald", "翡翠绿 (#0f9d76)"],
    ["amber", "琥珀橙 (#d97706)"],
    ["coral", "珊瑚红 (#e11d48)"],
    ["teal", "石墨青 (#0891b2)"],
    ["custom", "自定义颜色"]
  ], (v) => void runtime.updateTweaksConfig({ accentPreset: v }));
  accentPresetSel.setAttribute("data-ekdp-layout-accent-preset", "1");
  const customHexColor = el(doc, "input", {
    type: "color",
    class: "ekds-swatch-picker",
    value: "#1783ff",
    onInput: () => {
      customHexText.value = customHexColor.value;
      void runtime.updateTweaksConfig({ accentPreset: "custom", customAccentHex: customHexColor.value });
    }
  });
  const customHexText = el(doc, "input", {
    type: "text",
    class: "ekds-input",
    placeholder: "#1783ff",
    "data-ekdp-layout-custom-hex": "1",
    style: { width: "110px", height: "28px" },
    onChange: () => {
      const hex = sanitizeHex(customHexText.value);
      if (hex) {
        customHexColor.value = hex;
        void runtime.updateTweaksConfig({ accentPreset: "custom", customAccentHex: hex });
      }
    }
  });
  const customHexRow = makeFieldRow(doc, "自定义强调色", el(doc, "div", { class: "ekds-inline-btns" }, customHexColor, customHexText));
  customHexRow.hidden = true;
  const composerFxSel = makeSelect(doc, [["none", "关闭"], ["snow", "反重力风 · 输入框落雪"]], (v) => void runtime.updatePreferences({ composerEffect: v }));
  const accentModeSel = makeSelect(doc, [["skin", "跟随当前皮肤配色"], ["tweaks", "始终使用个人强调色"]], (v) => void runtime.updatePreferences({ accentOverrideMode: v }));
  const quickModeSel = makeSelect(doc, [["auto", "启用皮肤时自动显示"], ["always", "始终显示"], ["hidden", "隐藏悬浮换肤钮"]], (v) => void runtime.updatePreferences({ quickSwitcherMode: v }));
  const dotCheck = el(doc, "input", { type: "checkbox", onChange: () => void runtime.updatePreferences({ quickSwitcherCollapsed: dotCheck.checked }) });
  const muteCheck = el(doc, "input", { type: "checkbox", onChange: () => void runtime.updatePreferences({ soundMuted: muteCheck.checked }) });
  const root = el(
    doc,
    "div",
    { class: "ekds-view ekds-layout-view", "data-ekdp-view": "layout", hidden: true },
    head,
    el(
      doc,
      "section",
      { class: "ekds-panel-card" },
      el(doc, "strong", { text: "阅读宽度与字号" }),
      makeCheckRow(doc, wideCheck, "开启对话区宽屏模式"),
      widthRange.el,
      makeFieldRow(doc, "对话间距", densitySel),
      makeFieldRow(doc, "正文字号", bodyScaleSel),
      codeScaleRange.el,
      makeFieldRow(doc, "输入框与代码块圆角", cornerSel),
      makeCheckRow(doc, tidyCheck, "精简左侧栏顶部（自动避让其他控件）")
    ),
    el(
      doc,
      "section",
      { class: "ekds-panel-card" },
      el(doc, "strong", { text: "强调色与氛围特效" }),
      makeFieldRow(doc, "输入框氛围特效", composerFxSel),
      makeFieldRow(doc, "个人强调色预设", accentPresetSel),
      customHexRow,
      makeFieldRow(doc, "强调色优先级", accentModeSel),
      el(doc, "p", { class: "ekds-muted", text: "上述排版与强调色配置与 Kimi Code 插件设置页实时互通，在这里调整即可直接生效。" })
    ),
    el(
      doc,
      "section",
      { class: "ekds-panel-card" },
      el(doc, "strong", { text: "悬浮换肤钮与音效" }),
      makeFieldRow(doc, "右上角快捷换肤钮", quickModeSel),
      makeCheckRow(doc, dotCheck, "将快捷换肤钮收成极简小圆点"),
      makeCheckRow(doc, muteCheck, "全局静音（关闭所有皮肤提示音）"),
      el(doc, "p", { class: "ekds-muted", text: "隐藏悬浮换肤钮后，可随时在此处、皮肤中心顶部或插件设置页一键恢复显示。" })
    )
  );
  function sync(snap) {
    const c = snap.tweaksConfig, p = snap.preferences;
    if (c) {
      wideCheck.checked = Boolean(c.widescreen);
      widthRange.set(c.chatMaxWidth);
      tidyCheck.checked = Boolean(c.sidebarTidy);
      densitySel.value = c.density;
      bodyScaleSel.value = String(c.bodyFontScale);
      codeScaleRange.set(c.subtleCodeFontScale);
      cornerSel.value = c.cornerStyle;
      accentPresetSel.value = c.accentPreset || "default";
      customHexRow.hidden = c.accentPreset !== "custom";
      const validHex = sanitizeHex(c.customAccentHex);
      if (validHex) customHexColor.value = validHex;
      if (doc.activeElement !== customHexText) customHexText.value = c.customAccentHex || "";
    }
    if (p) {
      composerFxSel.value = p.composerEffect || "none";
      accentModeSel.value = p.accentOverrideMode;
      quickModeSel.value = p.quickSwitcherMode;
      dotCheck.checked = Boolean(p.quickSwitcherCollapsed);
      muteCheck.checked = Boolean(p.soundMuted);
    }
  }
  return { el: root, sync };
}

// plugins/tweaks-src/src/ui/views/studio-view.js
var COLOR_FIELDS = Object.freeze([
  { key: "bg", label: "主背景" },
  { key: "sidebarBg", label: "左侧栏" },
  { key: "surface", label: "卡片底" },
  { key: "composerBg", label: "输入框" },
  { key: "userBubbleBg", label: "用户气泡" },
  { key: "text", label: "正文文字" },
  { key: "accent", label: "主题强调" },
  { key: "line", label: "分割线" }
]);
var CSS_SNIPPETS = Object.freeze([
  { label: "顶部栏", code: 'html[data-ekdp-skin-active="1"] [data-ekds-region="chat-header"] {\n  border-bottom: 1px solid var(--color-line);\n}' },
  { label: "左侧栏", code: 'html[data-ekdp-skin-active="1"] [data-ekds-region="sidebar"] {\n  border-right: 1px solid var(--color-line);\n}' },
  { label: "用户气泡", code: 'html[data-ekdp-skin-active="1"] :is(.u-bub, .q-bub) {\n  border-radius: 16px 16px 4px 16px;\n}' },
  { label: "输入框", code: 'html[data-ekdp-skin-active="1"] .composer-card {\n  box-shadow: 0 8px 24px -10px rgba(0, 0, 0, 0.2);\n}' },
  { label: "代码块", code: 'html[data-ekdp-skin-active="1"] :is(pre, .code-block) {\n  border: 1px solid var(--color-line);\n}' }
]);
function createStudioView({ doc, runtime, onBack, onToast }) {
  let draft = null;
  let editScheme = "light";
  let sourceWasBuiltin = false;
  const backBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-ghost",
    text: "← 返回画廊",
    onClick: () => discardAndExit()
  });
  const nameInput = el(doc, "input", {
    type: "text",
    class: "ekds-input ekds-studio-name",
    placeholder: "给这套皮肤起个名字",
    onInput: () => {
      if (!draft) return;
      draft.name = nameInput.value;
    }
  });
  const previewPill = el(doc, "span", { class: "ekds-pill is-info", text: "实时预览" });
  const head = el(doc, "div", { class: "ekds-subhead" }, backBtn, nameInput, previewPill);
  const appearanceSel = makeSelect(doc, [
    ["auto", "跟随系统（浅色 + 深色）"],
    ["light", "始终浅色"],
    ["dark", "始终深色"]
  ], (v) => updateDraftStructural((d) => {
    d.appearance = v;
  }));
  const schemeLightBtn = el(doc, "button", {
    type: "button",
    class: "ekds-chip is-active",
    text: "浅色配色",
    onClick: () => {
      editScheme = "light";
      syncControls();
    }
  });
  const schemeDarkBtn = el(doc, "button", {
    type: "button",
    class: "ekds-chip",
    text: "深色配色",
    onClick: () => {
      editScheme = "dark";
      syncControls();
    }
  });
  const moodRow = el(doc, "div", { class: "ekds-mood-row" });
  for (const mood of MOOD_PALETTE_PRESETS) {
    moodRow.append(el(
      doc,
      "button",
      {
        type: "button",
        class: "ekds-mood-chip",
        onClick: () => {
          updateDraftStructural((d) => {
            d.palette.light = derivePaletteFromSeeds(mood.light, "light");
            d.palette.dark = derivePaletteFromSeeds(mood.dark, "dark");
          });
          syncControls();
          onToast(`已套用「${mood.name}」双色基调`);
        }
      },
      el(doc, "span", { class: "ekds-mood-dot", style: { background: mood.light.accent } }),
      el(doc, "span", { text: mood.name })
    ));
  }
  const colorInputs = /* @__PURE__ */ new Map();
  const colorGrid = el(doc, "div", { class: "ekds-color-grid" });
  for (const field of COLOR_FIELDS) {
    const picker = el(doc, "input", {
      type: "color",
      class: "ekds-swatch-picker",
      "aria-label": field.label,
      onInput: () => {
        if (!draft) return;
        const hex = picker.value;
        hexOut.textContent = hex;
        updateDraftStructural((d) => {
          const cur = d.palette[editScheme];
          d.palette[editScheme] = derivePaletteFromSeeds({ ...cur, [field.key]: hex }, editScheme);
        });
        syncReadability();
      }
    });
    const hexOut = el(doc, "code", { class: "ekds-swatch-hex", text: "#000000" });
    colorInputs.set(field.key, { picker, hexOut });
    colorGrid.append(el(
      doc,
      "label",
      { class: "ekds-swatch-item" },
      picker,
      el(doc, "span", { class: "ekds-swatch-meta" }, el(doc, "span", { text: field.label }), hexOut)
    ));
  }
  const autoHarmonizeBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-sm",
    text: "按背景与主题色一键自动配色",
    onClick: () => {
      if (!draft) return;
      updateDraftStructural((d) => {
        const cur = d.palette[editScheme];
        d.palette[editScheme] = derivePaletteFromSeeds({ bg: cur.bg, text: cur.text, accent: cur.accent }, editScheme);
      });
      syncControls();
      onToast("已自动平衡全套层次与对比度");
    }
  });
  const readabilityBadge = el(doc, "span", { class: "ekds-readability", text: "文字清晰度：清晰舒适" });
  const step1 = el(
    doc,
    "details",
    { class: "ekds-step", open: true },
    el(doc, "summary", { class: "ekds-step__sum", text: "第一步 · 配色与基调" }),
    el(
      doc,
      "div",
      { class: "ekds-step__body" },
      el(doc, "div", { class: "ekds-field-row" }, el(doc, "span", { text: "明暗策略" }), appearanceSel),
      el(
        doc,
        "div",
        { class: "ekds-field-row" },
        el(doc, "span", { text: "一键情绪配色" }),
        moodRow
      ),
      el(doc, "div", { class: "ekds-scheme-switch" }, schemeLightBtn, schemeDarkBtn, readabilityBadge),
      colorGrid,
      autoHarmonizeBtn
    )
  );
  const wpModeSel = makeSelect(doc, [
    ["none", "纯色背景（无壁纸）"],
    ["procedural", "内置艺术渐变"],
    ["blob", "自选本地图片"]
  ], (v) => {
    updateDraftStructural((d) => {
      d.wallpaper.mode = v;
      if (v === "procedural" && d.wallpaper.procedural === "none") d.wallpaper.procedural = "aurora-glass";
    });
    syncWallpaperVisibility();
  });
  const wpPresetSel = makeSelect(doc, [
    ["aurora-glass", "极光弥散流体"],
    ["sakura-dusk", "樱色暮光画卷"],
    ["warm-paper", "暖纸纹理"],
    ["retro-blue", "蓝银怀旧渐变"],
    ["cyber-grid", "赛博网格光影"]
  ], (v) => updateDraftStructural((d) => {
    d.wallpaper.mode = "procedural";
    d.wallpaper.procedural = v;
  }));
  const wpFileInput = el(doc, "input", {
    type: "file",
    accept: "image/png,image/jpeg,image/webp,image/gif",
    hidden: true,
    onChange: async () => {
      const file = wpFileInput.files?.[0];
      wpFileInput.value = "";
      if (!file || !draft) return;
      await handleUploadWallpaper(file);
    }
  });
  const wpUploadBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-sm",
    text: "选择图片并自动取色",
    onClick: () => wpFileInput.click()
  });
  const wpPresetRow = el(doc, "div", { class: "ekds-field-row" }, el(doc, "span", { text: "艺术背景" }), wpPresetSel);
  const wpUploadRow = el(doc, "div", { class: "ekds-field-row" }, el(doc, "span", { text: "本地图片" }), wpUploadBtn, wpFileInput);
  const dimSlider = makeRange(doc, { label: "壁纸护眼压暗", min: 0, max: 80, onInput: (v) => updateDraftHot((d) => {
    d.wallpaper.dimOpacity = v;
  }) });
  const wpOpacitySlider = makeRange(doc, { label: "壁纸可见度", min: 15, max: 100, onInput: (v) => updateDraftHot((d) => {
    d.wallpaper.opacity = v;
  }) });
  const wpBlurSlider = makeRange(doc, { label: "背景柔焦", min: 0, max: 20, unit: "px", onInput: (v) => updateDraftHot((d) => {
    d.wallpaper.blurPx = v;
  }) });
  const sideOpacitySlider = makeRange(doc, { label: "侧栏不透明度", min: 45, max: 100, onInput: (v) => updateDraftHot((d) => {
    d.material.sidebarOpacity = v;
  }) });
  const compOpacitySlider = makeRange(doc, { label: "输入框不透明度", min: 55, max: 100, onInput: (v) => updateDraftHot((d) => {
    d.material.composerOpacity = v;
  }) });
  const readingPlateToggle = el(doc, "input", {
    type: "checkbox",
    onChange: () => updateDraftStructural((d) => {
      d.material.readingPlate = readingPlateToggle.checked;
    })
  });
  const readingAlphaSlider = makeRange(doc, { label: "护眼底板浓度", min: 65, max: 98, onInput: (v) => updateDraftHot((d) => {
    d.material.readingPlateOpacity = v;
  }) });
  const uiFontSel = makeSelect(doc, [
    ["default", "系统默认"],
    ["humanist", "现代无衬线"],
    ["serif", "书卷衬线体"],
    ["mono", "极客等宽体"]
  ], (v) => updateDraftStructural((d) => {
    d.typography.uiFont = v;
    d.typography.transcriptFont = v;
  }));
  const radiusSel = makeSelect(doc, [
    ["default", "默认圆角"],
    ["soft", "柔和圆润"],
    ["superellipse", "超椭圆大圆角"],
    ["sharp", "利落折角"]
  ], (v) => updateDraftStructural((d) => {
    d.geometry.radiusScale = v;
  }));
  const ambientSel = makeSelect(doc, [
    ["none", "关闭动效"],
    ["stardust", "星尘微光"],
    ["sakura", "柔雾飘樱"],
    ["snow", "轻盈微雪"],
    ["scanlines", "复古扫描线"],
    ["aurora-glow", "边缘呼吸光晕"]
  ], (v) => updateDraftStructural((d) => {
    d.ambient.effect = v;
  }));
  const soundSel = makeSelect(doc, [
    ["none", "关闭提示音"],
    ["soft-chime", "柔和风铃"],
    ["retro-qq", "经典复古 2009"]
  ], (v) => updateDraftStructural((d) => {
    d.sound.preset = v;
    d.sound.enabled = v !== "none";
  }));
  const soundAuditionRow = el(
    doc,
    "div",
    { class: "ekds-inline-btns" },
    el(doc, "button", { type: "button", class: "ekds-mini-btn", text: "试听开始", onClick: () => draft && runtime.testSound(draft, "start") }),
    el(doc, "button", { type: "button", class: "ekds-mini-btn", text: "试听完成", onClick: () => draft && runtime.testSound(draft, "complete") }),
    el(doc, "button", { type: "button", class: "ekds-mini-btn", text: "试听提醒", onClick: () => draft && runtime.testSound(draft, "approval") })
  );
  const wpSlidersWrap = el(
    doc,
    "div",
    { class: "ekds-stack" },
    dimSlider.el,
    wpOpacitySlider.el,
    wpBlurSlider.el,
    sideOpacitySlider.el,
    compOpacitySlider.el,
    el(doc, "label", { class: "ekds-check-row" }, readingPlateToggle, el(doc, "span", { text: "开启对话阅读护眼底板（有壁纸时推荐）" })),
    readingAlphaSlider.el
  );
  const step2 = el(
    doc,
    "details",
    { class: "ekds-step" },
    el(doc, "summary", { class: "ekds-step__sum", text: "第二步 · 壁纸、通透与字体" }),
    el(
      doc,
      "div",
      { class: "ekds-step__body" },
      el(doc, "div", { class: "ekds-field-row" }, el(doc, "span", { text: "背景模式" }), wpModeSel),
      wpPresetRow,
      wpUploadRow,
      wpSlidersWrap,
      el(doc, "div", { class: "ekds-field-row" }, el(doc, "span", { text: "阅读字体" }), uiFontSel),
      el(doc, "div", { class: "ekds-field-row" }, el(doc, "span", { text: "圆角风格" }), radiusSel),
      el(doc, "div", { class: "ekds-field-row" }, el(doc, "span", { text: "氛围动效" }), ambientSel),
      el(doc, "div", { class: "ekds-field-row" }, el(doc, "span", { text: "操作提示音" }), soundSel),
      soundAuditionRow
    )
  );
  const cssWarnEl = el(doc, "div", { class: "ekds-warn-box", hidden: true });
  const cssArea = el(doc, "textarea", {
    class: "ekds-textarea",
    rows: 6,
    placeholder: "进阶玩家可在此输入自定义 CSS（自动拦截外链与脚本，不会锁死恢复按钮）",
    onInput: () => {
      if (!draft) return;
      updateDraftStructural((d) => {
        d.customCss = cssArea.value;
      });
      syncCssSafety();
    }
  });
  const snippetRow = el(doc, "div", { class: "ekds-inline-btns" });
  for (const snip of CSS_SNIPPETS) {
    snippetRow.append(el(doc, "button", {
      type: "button",
      class: "ekds-mini-btn",
      text: `+ ${snip.label}`,
      onClick: () => {
        if (!draft) return;
        const prefix = cssArea.value.trim() ? `${cssArea.value.trim()}

` : "";
        cssArea.value = `${prefix}${snip.code}`;
        updateDraftStructural((d) => {
          d.customCss = cssArea.value;
        });
        syncCssSafety();
      }
    }));
  }
  const step3 = el(
    doc,
    "details",
    { class: "ekds-step" },
    el(doc, "summary", { class: "ekds-step__sum", text: "第三步 · 高级样式 CSS（进阶玩家）" }),
    el(
      doc,
      "div",
      { class: "ekds-step__body" },
      el(doc, "small", { class: "ekds-muted", text: "快捷插入常用区域规则：" }),
      snippetRow,
      cssArea,
      cssWarnEl,
      el(doc, "small", { class: "ekds-muted", text: "安全护栏已启用：禁止外部网址与脚本，并自动保护顶部「恢复官方」按钮。" })
    )
  );
  const discardBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn",
    text: "放弃改动",
    onClick: () => discardAndExit()
  });
  const saveAsBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn",
    text: "另存新皮肤",
    onClick: () => void commitSave({ asNew: true })
  });
  const saveBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-primary",
    text: "保存生效",
    onClick: () => void commitSave({ asNew: false })
  });
  const stickyBar = el(doc, "div", { class: "ekds-sticky-bar" }, discardBtn, saveAsBtn, saveBtn);
  const body = el(doc, "div", { class: "ekds-studio-body" }, step1, step2, step3);
  const root = el(
    doc,
    "div",
    { class: "ekds-view ekds-studio-view", "data-ekdp-view": "studio", hidden: true },
    head,
    body,
    stickyBar
  );
  function updateDraftHot(mutator) {
    if (!draft) return;
    mutator(draft);
    runtime.setPreviewHotVars(draft);
  }
  function updateDraftStructural(mutator) {
    if (!draft) return;
    mutator(draft);
    draft = cloneSkin(normalizeSkin(draft));
    runtime.setPreviewSkin(draft);
  }
  function syncReadability() {
    if (!draft) return;
    const p = draft.palette[editScheme];
    const ratio = contrastRatio(p.text, p.bg);
    const ok = ratio >= 4.5;
    readabilityBadge.textContent = ok ? "文字清晰度：清晰舒适" : "文字清晰度：偏弱，建议微调";
    readabilityBadge.classList.toggle("is-warn", !ok);
  }
  function syncWallpaperVisibility() {
    if (!draft) return;
    const mode = draft.wallpaper.mode;
    wpPresetRow.hidden = mode !== "procedural";
    wpUploadRow.hidden = mode !== "blob";
    wpSlidersWrap.hidden = mode === "none";
  }
  function syncCssSafety() {
    if (!draft) return;
    const check = sanitizeCustomCss(draft.customCss || "", { assetUrls: runtime.getSnapshot().assetUrls });
    if (check.warnings.length > 0) {
      cssWarnEl.textContent = check.warnings.join("；");
      cssWarnEl.hidden = false;
    } else {
      cssWarnEl.hidden = true;
    }
  }
  function syncControls() {
    if (!draft) return;
    nameInput.value = draft.name || "";
    appearanceSel.value = draft.appearance || "auto";
    schemeLightBtn.classList.toggle("is-active", editScheme === "light");
    schemeDarkBtn.classList.toggle("is-active", editScheme === "dark");
    const p = draft.palette[editScheme];
    for (const [key, pair] of colorInputs) {
      const hex = p[key] || "#808080";
      pair.picker.value = hex;
      pair.hexOut.textContent = hex;
    }
    syncReadability();
    wpModeSel.value = draft.wallpaper.mode;
    wpPresetSel.value = draft.wallpaper.procedural === "none" ? "aurora-glass" : draft.wallpaper.procedural;
    dimSlider.set(draft.wallpaper.dimOpacity);
    wpOpacitySlider.set(draft.wallpaper.opacity);
    wpBlurSlider.set(draft.wallpaper.blurPx);
    sideOpacitySlider.set(draft.material.sidebarOpacity);
    compOpacitySlider.set(draft.material.composerOpacity);
    readingPlateToggle.checked = Boolean(draft.material.readingPlate);
    readingAlphaSlider.set(draft.material.readingPlateOpacity);
    uiFontSel.value = draft.typography.uiFont;
    radiusSel.value = draft.geometry.radiusScale;
    ambientSel.value = draft.ambient.effect;
    soundSel.value = draft.sound.enabled ? draft.sound.preset : "none";
    cssArea.value = draft.customCss || "";
    syncWallpaperVisibility();
    syncCssSafety();
  }
  async function handleUploadWallpaper(file) {
    try {
      const extracted = await extractPaletteFromImageFile(file);
      let blobId = "";
      let assetName = file.name;
      if (runtime.hasBlobApi()) {
        const up = await runtime.uploadAsset(file, "image", "skins/wallpapers");
        blobId = up.meta.id;
        assetName = up.assetName;
      }
      updateDraftStructural((d) => {
        d.palette.light = derivePaletteFromSeeds({ ...d.palette.light, accent: extracted.accentHex }, "light");
        d.palette.dark = derivePaletteFromSeeds({ ...d.palette.dark, accent: extracted.accentHex }, "dark");
        if (blobId) {
          d.wallpaper.mode = "blob";
          d.wallpaper.blobId = blobId;
          d.wallpaper.assetName = assetName;
          d.material.readingPlate = true;
          d.material.sidebarOpacity = 82;
          d.material.composerOpacity = 88;
        }
      });
      syncControls();
      onToast(blobId ? "壁纸已载入并自动提取配色" : "已自动提取配色（当前环境不支持保存大图）");
    } catch (err) {
      onToast(err?.message || "图片处理失败", true);
    }
  }
  function openForSkin(skin, { mode = "edit" } = {}) {
    const snap = runtime.getSnapshot();
    editScheme = snap.scheme === "dark" ? "dark" : "light";
    if (mode === "create" || !skin || skin.id === OFFICIAL_SKIN_ID) {
      sourceWasBuiltin = true;
      draft = cloneSkin(normalizeSkin({
        id: `custom-${Date.now().toString(36)}`,
        name: "我的新皮肤",
        subtitle: "在皮肤工作室中定制的专属主题",
        author: "我",
        tier: "custom",
        builtin: false,
        appearance: "auto"
      }));
    } else {
      sourceWasBuiltin = Boolean(skin.builtin);
      draft = cloneSkin(skin);
      if (sourceWasBuiltin) {
        draft.id = sanitizeSkinId(`${skin.id}-custom-${Date.now().toString(36).slice(-4)}`);
        draft.name = `${skin.name} · 定制版`;
        draft.builtin = false;
        draft.tier = "custom";
      }
    }
    syncControls();
    runtime.setPreviewSkin(draft);
  }
  async function commitSave({ asNew = false } = {}) {
    if (!draft) return;
    try {
      const toSave = cloneSkin(draft);
      toSave.name = String(nameInput.value || "").trim() || "我的自定义皮肤";
      if (asNew || sourceWasBuiltin || toSave.id === OFFICIAL_SKIN_ID) {
        toSave.id = sanitizeSkinId(`${toSave.name}-${Date.now().toString(36).slice(-4)}`, `custom-${Date.now().toString(36)}`);
      }
      await runtime.saveCustomSkin(toSave, { activate: true });
      draft = null;
      onToast(`已保存并启用「${toSave.name}」`);
      onBack();
    } catch (err) {
      onToast(err?.message || "保存皮肤失败", true);
    }
  }
  function discardAndExit() {
    draft = null;
    runtime.setPreviewSkin(null);
    onBack();
  }
  return {
    el: root,
    openForSkin,
    sync() {
    }
  };
}

// plugins/tweaks-src/src/ui/studio-panel.js
var IMAGE_RE = /\.(png|jpe?g|webp|gif)$/i;
function createStudioPanelRenderer(runtime) {
  return function renderStudioPanel(element) {
    const doc = element.ownerDocument || globalThis.document;
    if (!doc) return () => {
    };
    let currentView = "gallery";
    let toastTimer = null;
    let disposed = false;
    const styleEl = el(doc, "style", { text: studio_default });
    const activeDot = el(doc, "span", { class: "ekds-header__dot" });
    const activeName = el(doc, "strong", { class: "ekds-header__name", text: "官方原版" });
    const previewTag = el(doc, "span", { class: "ekds-pill is-info", text: "预览中", hidden: true });
    const restoreSwitcherBtn = el(doc, "button", {
      type: "button",
      class: "ekds-btn ekds-btn-ghost ekds-btn-sm",
      "data-ekdp-restore-switcher": "1",
      title: "重新显示右上角悬浮换肤钮",
      text: "显示悬浮钮",
      hidden: true,
      onClick: async () => {
        const isOfficial = runtime.getSnapshot().effectiveSkin?.id === OFFICIAL_SKIN_ID;
        await runtime.updatePreferences({ quickSwitcherMode: isOfficial ? "always" : "auto" });
        showToast("已重新显示右上角快捷换肤钮");
      }
    });
    const safeResetBtn = el(doc, "button", {
      type: "button",
      class: "ekds-btn ekds-btn-ghost ekds-btn-sm",
      "data-ekdp-skin-safe-reset": "1",
      text: "恢复官方",
      onClick: async () => {
        await runtime.resetToOfficial();
        showToast("已恢复官方原版外观");
      }
    });
    const header = el(
      doc,
      "header",
      { class: "ekds-header" },
      el(doc, "div", { class: "ekds-header__info" }, activeDot, activeName, previewTag),
      el(doc, "div", { class: "ekds-header__actions" }, restoreSwitcherBtn, safeResetBtn)
    );
    const toastEl = el(doc, "div", { class: "ekds-toast", role: "status", hidden: true });
    const dropOverlay = el(
      doc,
      "div",
      { class: "ekds-drop-overlay", hidden: true },
      el(
        doc,
        "div",
        { class: "ekds-drop-overlay__box" },
        el(doc, "strong", { text: "松手立即导入或一图生皮" }),
        el(doc, "small", { text: "支持图片（自动取色生成壁纸皮肤）、.kimi-skin.zip、VS Code / Base16 JSON" })
      )
    );
    const photoInput = el(doc, "input", {
      type: "file",
      accept: "image/png,image/jpeg,image/webp,image/gif",
      hidden: true,
      onChange: async () => {
        const file = photoInput.files?.[0];
        photoInput.value = "";
        if (file) await handleOnePhotoFile(file);
      }
    });
    function showToast(message, isError = false) {
      if (disposed) return;
      if (toastTimer) clearTimeout(toastTimer);
      toastEl.textContent = String(message || "");
      toastEl.className = "ekds-toast" + (isError ? " is-error" : "");
      toastEl.hidden = false;
      toastTimer = setTimeout(() => {
        toastTimer = null;
        if (!disposed) toastEl.hidden = true;
      }, 3200);
    }
    async function handleShareSkin(skin) {
      const code = encodeSkinShareCode(skin);
      const ok = await copyTextToClipboard(code);
      showToast(ok ? `已复制「${skin.name}」分享码，直接发给朋友粘贴导入即可` : "复制分享码失败", !ok);
    }
    async function handleExportSkin(skin) {
      try {
        const exported = await runtime.exportSkinZip(skin);
        const ok = triggerFileDownload(exported.bytes, exported.filename, "application/zip");
        showToast(ok ? `已导出 ${exported.filename}（含 ${exported.fileCount} 个文件）` : "当前环境不支持下载文件", !ok);
      } catch (err) {
        showToast(err?.message || "导出皮肤包失败", true);
      }
    }
    async function handleOnePhotoFile(file) {
      try {
        showToast("正在从图片提取主色并生成皮肤…");
        const extracted = await extractPaletteFromImageFile(file);
        let blobId = "";
        let assetName = file.name;
        if (runtime.hasBlobApi()) {
          const uploaded = await runtime.uploadAsset(file, "image", "skins/wallpapers");
          blobId = uploaded.meta.id;
          assetName = uploaded.assetName;
        }
        const generated = buildSkinFromExtractedColors({
          name: file.name,
          blobId,
          assetName,
          extracted
        });
        if (!blobId) {
          generated.wallpaper.mode = "none";
          generated.subtitle = `由图片自动提取配色生成（${extracted.scheme === "light" ? "浅色" : "深色"}基调）`;
        }
        const saved = await runtime.saveCustomSkin(generated, { activate: true });
        switchView("gallery");
        showToast(`已生成并启用「${saved.name}」`);
      } catch (err) {
        showToast(err?.message || "一图生皮失败", true);
      }
    }
    async function handleDroppedFile(file) {
      if (!file) return;
      const name = String(file.name || "");
      const type = String(file.type || "").toLowerCase();
      if (type.startsWith("image/") || IMAGE_RE.test(name)) {
        await handleOnePhotoFile(file);
        return;
      }
      if (/\.zip$/i.test(name) || type.includes("zip")) {
        try {
          const imported = await runtime.importSkinZip(file);
          switchView("gallery");
          showToast(`已导入皮肤包「${imported.skin.name}」（含 ${imported.importedMediaCount} 个素材）`);
        } catch (err) {
          showToast(err?.message || "导入 ZIP 皮肤包失败", true);
        }
        return;
      }
      try {
        const text = typeof file.text === "function" ? await file.text() : "";
        switchView("import");
        importView.loadTextForImport(text);
        showToast(`已读取「${name}」，确认预览后点「导入并应用」`);
      } catch (err) {
        showToast(err?.message || "读取主题文件失败", true);
      }
    }
    const galleryView = createGalleryView({
      doc,
      runtime,
      onNavigate: (view, payload) => switchView(view, payload),
      onShareSkin: (skin) => void handleShareSkin(skin),
      onExportSkin: (skin) => void handleExportSkin(skin),
      onPickPhoto: () => photoInput.click()
    });
    const studioView = createStudioView({
      doc,
      runtime,
      onBack: () => switchView("gallery"),
      onToast: showToast
    });
    const importView = createImportView({
      doc,
      runtime,
      onBack: () => switchView("gallery"),
      onToast: showToast,
      onShareSkin: (skin) => void handleShareSkin(skin),
      onExportSkin: (skin) => void handleExportSkin(skin),
      onDropFile: handleDroppedFile
    });
    const layoutView = createLayoutView({
      doc,
      runtime,
      onBack: () => switchView("gallery")
    });
    const views = {
      gallery: galleryView,
      studio: studioView,
      import: importView,
      layout: layoutView
    };
    function switchView(nextView, payload = {}) {
      const target = views[nextView] ? nextView : "gallery";
      if (currentView === "studio" && target !== "studio") {
        runtime.setPreviewSkin(null);
      }
      currentView = target;
      for (const [key, view] of Object.entries(views)) {
        view.el.hidden = key !== target;
      }
      if (target === "studio") {
        const snap = runtime.getSnapshot();
        studioView.openForSkin(payload.skin || snap.effectiveSkin, { mode: payload.mode || "edit" });
      } else if (target === "import") {
        void runtime.refreshDiagnostics();
      }
      sync();
    }
    function sync() {
      if (disposed) return;
      const requested = runtime.consumeRequestedTab?.();
      if (requested && views[requested] && requested !== currentView) {
        switchView(requested);
        return;
      }
      const snap = runtime.getSnapshot();
      const eff = snap.effectiveSkin;
      const scheme = snap.effectiveScheme || (snap.scheme === "dark" ? "dark" : "light");
      if (root.dataset.ekdpScheme !== scheme) root.dataset.ekdpScheme = scheme;
      const accent = eff?.palette?.[scheme]?.accent || "#1783ff";
      activeDot.style.background = accent;
      if (activeName.textContent !== (eff?.name || "官方原版")) {
        activeName.textContent = eff?.name || "官方原版";
      }
      previewTag.hidden = !snap.isPreview;
      restoreSwitcherBtn.hidden = snap.preferences?.quickSwitcherMode !== "hidden";
      safeResetBtn.classList.toggle("is-dim", eff?.id === OFFICIAL_SKIN_ID && !snap.isPreview);
      galleryView.sync(snap);
      if (currentView === "import") importView.sync(snap);
      if (currentView === "layout") layoutView.sync(snap);
    }
    const bodyWrap = el(
      doc,
      "div",
      { class: "ekds-main" },
      galleryView.el,
      studioView.el,
      importView.el,
      layoutView.el
    );
    const root = el(
      doc,
      "div",
      { class: "ekds-root", "data-ekdp-skin-studio": "1", "data-ekdp-managed": "1" },
      styleEl,
      header,
      toastEl,
      bodyWrap,
      dropOverlay,
      photoInput
    );
    let dragDepth = 0;
    const onDragEnter = (e) => {
      e.preventDefault?.();
      dragDepth += 1;
      dropOverlay.hidden = false;
    };
    const onDragOver = (e) => {
      e.preventDefault?.();
    };
    const onDragLeave = (e) => {
      e.preventDefault?.();
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) dropOverlay.hidden = true;
    };
    const onDrop = (e) => {
      e.preventDefault?.();
      dragDepth = 0;
      dropOverlay.hidden = true;
      const file = e.dataTransfer?.files?.[0];
      if (file) void handleDroppedFile(file);
    };
    root.addEventListener("dragenter", onDragEnter);
    root.addEventListener("dragover", onDragOver);
    root.addEventListener("dragleave", onDragLeave);
    root.addEventListener("drop", onDrop);
    element.replaceChildren(root);
    const unsubscribe = runtime.subscribe(sync);
    sync();
    return () => {
      disposed = true;
      if (toastTimer) {
        clearTimeout(toastTimer);
        toastTimer = null;
      }
      unsubscribe();
      root.removeEventListener("dragenter", onDragEnter);
      root.removeEventListener("dragover", onDragOver);
      root.removeEventListener("dragleave", onDragLeave);
      root.removeEventListener("drop", onDrop);
      runtime.setPreviewSkin(null);
      root.remove();
    };
  };
}

// plugins/tweaks-src/src/state/activation.js
var UPDATED_EVENT = "ekdp-tweaks:updated";
var SKIN_STATE_EVENT = "ekdp-tweaks:skin-state";
var COMMAND_OPEN = "kimicode-plus.tweaks.open";
var COMMAND_RESET = "kimicode-plus.tweaks.reset";
var COMMAND_CYCLE = "kimicode-plus.tweaks.cycle";
var COMMAND_TOGGLE_SWITCHER = "kimicode-plus.tweaks.toggle-switcher";
var PALETTE_ICON_PATH = "M12 2a10 10 0 0 0 0 20 1.8 1.8 0 0 0 1.8-1.8c0-.5-.2-.9-.5-1.2a1.8 1.8 0 0 1 1.3-3h2.1A5.3 5.3 0 0 0 22 10.7C22 5.9 17.5 2 12 2zm-5.5 9a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm3-4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm5 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm3 4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z";
var ANCHOR_OBSERVER_DELAY_MS = 180;
var REMOUNT_HANDOFF_KEY = /* @__PURE__ */ Symbol.for("ekdp.tweaks-remount-handoff.v1");
var PENDING_BLOB_CLEANUP_KEY = /* @__PURE__ */ Symbol.for("ekdp.tweaks-pending-blob-cleanup.v1");
var REMOUNT_HANDOFF_FALLBACK_MS = 6e3;
var REMOUNT_BLOB_FALLBACK_MS = 6e4;
var STORAGE_RETRY_DELAYS_MS = Object.freeze([1e3, 2e3, 4e3, 8e3]);
function revokeBlobUrlSafe(url) {
  if (!url || typeof url !== "string" || !url.startsWith("blob:")) return;
  try {
    globalThis.URL?.revokeObjectURL?.(url);
  } catch {
  }
}
function getPendingBlobCleanups() {
  let list = globalThis[PENDING_BLOB_CLEANUP_KEY];
  if (!Array.isArray(list)) {
    list = [];
    globalThis[PENDING_BLOB_CLEANUP_KEY] = list;
  }
  return list;
}
function collectReferencedCssText(doc) {
  const styleText = doc?.head?.querySelector?.('style[data-ekdp-tweaks="1"]')?.textContent || "";
  return typeof styleText === "string" ? styleText : "";
}
function flushDeferredBlobCleanup(doc, { force = false } = {}) {
  const list = globalThis[PENDING_BLOB_CLEANUP_KEY];
  if (!Array.isArray(list) || list.length === 0) return;
  const activeCss = force ? "" : collectReferencedCssText(doc);
  const remaining = [];
  for (const batch of list) {
    if (!batch || !Array.isArray(batch.urls)) continue;
    const stillUsed = [];
    for (const url of batch.urls) {
      if (!force && activeCss && activeCss.includes(url)) {
        stillUsed.push(url);
      } else {
        revokeBlobUrlSafe(url);
      }
    }
    if (stillUsed.length === 0) {
      if (batch.timer) clearTimeout(batch.timer);
      batch.timer = null;
    } else {
      batch.urls = stillUsed;
      remaining.push(batch);
    }
  }
  globalThis[PENDING_BLOB_CLEANUP_KEY] = remaining;
}
function deferBlobCleanup(urls, docProvider) {
  const valid = (Array.isArray(urls) ? urls : []).filter((u) => typeof u === "string" && u.startsWith("blob:"));
  if (valid.length === 0) return;
  const batch = { urls: [...new Set(valid)], timer: null };
  batch.timer = setTimeout(() => {
    batch.timer = null;
    flushDeferredBlobCleanup(docProvider(), { force: false });
    const css = collectReferencedCssText(docProvider());
    if (!css) {
      flushDeferredBlobCleanup(docProvider(), { force: true });
    }
  }, REMOUNT_BLOB_FALLBACK_MS);
  getPendingBlobCleanups().push(batch);
}
var STREAMING_CONTENT_SELECTOR = ".chat-messages, .msg-list, .message-list, .turns, .turn-list, .a-msg, .u-turn, .u-bub, .q-bub, pre, code";
function shouldIgnoreAnchorRecords(records, route = "chat") {
  if (!records?.length) return true;
  for (const record of records) {
    const target = record?.target;
    if (!target || target.nodeType !== 1) continue;
    if (typeof target.closest !== "function") return false;
    if (target.closest("[data-ekdp-managed]")) continue;
    if (route === "chat" && target.closest(STREAMING_CONTENT_SELECTOR)) continue;
    return false;
  }
  return true;
}
function getSkinBlobKey(skin) {
  if (!skin || skin.id === OFFICIAL_SKIN_ID) return "";
  const ids = [...collectSkinBlobIds(skin)].sort();
  return ids.join("|");
}
async function activateTweaks(ctx) {
  let disposed = false;
  let anchorObserver = null;
  let anchorTimer = null;
  let anchorTarget = null;
  let sidebarTidyDispose = null;
  let sidebarTidyEnabled = false;
  let lowPower = false;
  let vibrancyActive = false;
  let hotVarRafId = null;
  let pendingHotVars = null;
  let storageReloadQueued = false;
  let storageRetryTimer = null;
  let storageRetryAttempt = 0;
  let hasLoadedConfig = false;
  let hasLoadedSkinState = false;
  let explicitUserOverride = false;
  let skinStateMetaUnavailable = false;
  let preservedHandoffDom = false;
  const instanceId = nextTweaksOwnerId();
  let config = { ...DEFAULT_CONFIG };
  let activeSkinId = OFFICIAL_SKIN_ID;
  let customSkins = [];
  let persistedCustomSkinIds = [];
  let persistedSkinStateSnapshot = null;
  let preferences = { ...DEFAULT_PREFERENCES, favoriteSkinIds: [] };
  let previewSkin = null;
  let assetUrls = /* @__PURE__ */ new Map();
  let lastResolvedBlobKey = "";
  let anchorReport = { route: "chat", regions: [] };
  let blobQuota = { totalBytes: 0, quotaBytes: 32 * 1024 * 1024, count: 0, maxCount: 256 };
  let currentScheme = ctx?.ui?.theme?.()?.scheme || detectHostScheme(globalThis.document);
  let lastValidCustomHex = "";
  let lastAppliedCss = null;
  let lastAppliedSkinId = null;
  let lastAppliedActive = null;
  let lastAppliedWallpaper = null;
  let lastAppliedEffectiveScheme = null;
  let lastAppliedComposerEffect = null;
  let loadSeq = 0;
  let assetSeq = 0;
  let previewOwner;
  let panelHandle = null;
  let floatingHandle = null;
  let requestedView = "gallery";
  let pendingViewSwitch = null;
  let sessionWatchStop = null;
  const lastSessionStates = /* @__PURE__ */ new Map();
  const subscribers = /* @__PURE__ */ new Set();
  const getDoc = () => globalThis.document;
  const styleManager = createHostStyleManager(getDoc, { ownerId: instanceId });
  const backdropManager = createBackdropManager(getDoc, { ownerId: instanceId });
  const composerFxManager = createComposerEffectManager(getDoc, { ownerId: instanceId });
  const blobAssets = createBlobAssetManager(ctx);
  const soundEngine = createSoundEngine();
  const disposables = [];
  function cancelPendingHandoffCleanup() {
    const handoff = globalThis[REMOUNT_HANDOFF_KEY];
    if (handoff && typeof handoff === "object" && handoff.fallbackTimer) {
      clearTimeout(handoff.fallbackTimer);
      handoff.fallbackTimer = null;
    }
  }
  function clearStorageRetry() {
    if (storageRetryTimer) {
      clearTimeout(storageRetryTimer);
      storageRetryTimer = null;
    }
  }
  function scheduleStorageRetry() {
    if (disposed || storageRetryTimer) return;
    if (storageRetryAttempt >= STORAGE_RETRY_DELAYS_MS.length) return;
    const delay = STORAGE_RETRY_DELAYS_MS[storageRetryAttempt];
    storageRetryAttempt += 1;
    storageRetryTimer = setTimeout(() => {
      storageRetryTimer = null;
      if (disposed || previewOwner || !isRootOwner(getDoc(), instanceId)) return;
      void reloadFromStorage();
    }, delay);
  }
  function resolveCurrentHostScheme() {
    const doc = getDoc();
    const domScheme = doc?.documentElement ? doc.documentElement.getAttribute?.("data-color-scheme") || doc.documentElement.getAttribute?.("data-theme") || "" : "";
    if (domScheme === "dark" || domScheme === "light") return domScheme;
    if (doc?.documentElement?.classList?.contains?.("dark")) return "dark";
    if (doc?.documentElement?.classList?.contains?.("light")) return "light";
    return currentScheme === "dark" ? "dark" : "light";
  }
  function resolveEffectiveScheme(skin, hostScheme) {
    if (!skin || skin.id === OFFICIAL_SKIN_ID) return hostScheme;
    if (skin.appearance === "light") return "light";
    if (skin.appearance === "dark") return "dark";
    return hostScheme;
  }
  function broadcastSkinState() {
    const active = disposed ? { id: OFFICIAL_SKIN_ID, name: "官方原版" } : getEffectiveSkin();
    globalThis.dispatchEvent?.(new CustomEvent(SKIN_STATE_EVENT, {
      detail: {
        skinId: active.id,
        skinName: active.name,
        isPreview: disposed ? false : Boolean(previewSkin),
        quickSwitcherMode: disposed ? "auto" : preferences.quickSwitcherMode
      }
    }));
  }
  function notifySubscribers() {
    for (const listener of [...subscribers]) {
      try {
        listener();
      } catch {
      }
    }
    broadcastSkinState();
  }
  function getEffectiveSkin() {
    if (previewSkin) return previewSkin;
    return findSkinById(activeSkinId, customSkins);
  }
  function getAllSkins() {
    return [...BUILTIN_SKINS, ...customSkins];
  }
  function cancelHotVarRaf() {
    if (hotVarRafId !== null) {
      if (typeof globalThis.cancelAnimationFrame === "function") {
        globalThis.cancelAnimationFrame(hotVarRafId);
      } else {
        clearTimeout(hotVarRafId);
      }
      hotVarRafId = null;
    }
    pendingHotVars = null;
  }
  function scheduleHotVars(hotVars) {
    pendingHotVars = hotVars;
    if (hotVarRafId !== null) return;
    const flush = () => {
      hotVarRafId = null;
      const doc = getDoc();
      if (disposed || !isRootOwner(doc, instanceId)) return;
      const vars = pendingHotVars;
      pendingHotVars = null;
      applySkinHotVars(doc, vars);
    };
    if (typeof globalThis.requestAnimationFrame === "function") {
      hotVarRafId = globalThis.requestAnimationFrame(flush);
    } else {
      flush();
    }
  }
  function syncSidebarTidy() {
    const enabled = !disposed && config.sidebarTidy;
    if (!enabled) {
      if (sidebarTidyEnabled || sidebarTidyDispose) {
        sidebarTidyEnabled = false;
        sidebarTidyDispose?.();
        sidebarTidyDispose = null;
      }
      return;
    }
    if (sidebarTidyEnabled) return;
    const service = getSidebarTidyService();
    if (typeof service?.sync !== "function") {
      warnOnce(
        "sidebar-tidy-service",
        "宿主侧栏整理共享服务 ekdp.sidebar-tidy.v1 不可用（需 0.2.23+ 核心）：开关已保存，服务就绪后自动生效"
      );
      return;
    }
    try {
      const dispose2 = service.sync(TWEAKS_OWNER_ID, true);
      if (typeof dispose2 !== "function") return;
      sidebarTidyDispose = dispose2;
      sidebarTidyEnabled = true;
    } catch (error) {
      warnOnce("sidebar-tidy-service-error", `侧栏整理 owner 注册失败，将在下次同步时重试：${error?.message || error}`);
    }
  }
  function stopAnchorObserver() {
    if (anchorTimer) {
      clearTimeout(anchorTimer);
      anchorTimer = null;
    }
    anchorObserver?.();
    anchorObserver = null;
    anchorTarget = null;
  }
  function syncAnchorObserver(skinActive, composerEffect = "none") {
    const doc = getDoc();
    if (disposed || !doc?.documentElement) return;
    if (!skinActive && composerEffect === "none") {
      stopAnchorObserver();
      clearSemanticAnchors(doc);
      anchorReport = { route: "chat", regions: [] };
      return;
    }
    if (skinActive) anchorReport = syncSemanticAnchors(doc, { enabled: true });
    const target = safeQuery(doc, "#app") || safeQuery(doc, ".app") || doc.body;
    if (!target || anchorObserver && anchorTarget === target) return;
    stopAnchorObserver();
    anchorTarget = target;
    anchorObserver = observeHostDom({ target, childList: true, subtree: true }, (records) => {
      if (disposed || !isRootOwner(getDoc(), instanceId) || !isVisibleDocument(getDoc) || shouldIgnoreAnchorRecords(records, anchorReport.route) || anchorTimer) return;
      anchorTimer = setTimeout(() => {
        anchorTimer = null;
        const currentDoc = getDoc();
        if (disposed || !isRootOwner(currentDoc, instanceId)) return;
        if (getEffectiveSkin().id !== OFFICIAL_SKIN_ID) anchorReport = syncSemanticAnchors(currentDoc, { enabled: true });
        if (preferences.composerEffect !== "none") composerFxManager.sync(preferences.composerEffect, { lowPower: lowPower || vibrancyActive });
      }, ANCHOR_OBSERVER_DELAY_MS);
    });
  }
  function stopSessionSoundWatcher() {
    if (sessionWatchStop) {
      try {
        sessionWatchStop.dispose?.();
      } catch {
      }
      try {
        if (typeof sessionWatchStop === "function") sessionWatchStop();
      } catch {
      }
      sessionWatchStop = null;
    }
    lastSessionStates.clear();
  }
  function classifySessionSoundState(session) {
    if (!session || typeof session !== "object") return "idle";
    const status = String(session.status || session.state || "").toLowerCase();
    if (session.pending_interaction === "approval" || status.includes("approv") || status.includes("wait") || session.pendingApproval || session.needsApproval) return "approval";
    if (status.includes("error") || status.includes("fail")) return "error";
    if (session.main_turn_active || session.busy || status === "turn" || status.includes("run") || status.includes("stream") || status.includes("busy") || status === "active") return "running";
    return "idle";
  }
  function handleSessionSnapshot(list) {
    if (disposed) return;
    const skin = getEffectiveSkin();
    if (!skin?.sound?.enabled || preferences.soundMuted) return;
    const sessions = Array.isArray(list) ? list : Array.isArray(list?.sessions) ? list.sessions : [];
    for (const session of sessions) {
      const id = String(session?.id || session?.sessionId || "");
      if (!id) continue;
      const nextState = classifySessionSoundState(session);
      const prevState = lastSessionStates.get(id);
      lastSessionStates.set(id, nextState);
      if (!prevState || prevState === nextState) continue;
      if (nextState === "running" && prevState === "idle") {
        soundEngine.triggerCue(skin, "start", { muted: preferences.soundMuted, assetUrls });
      } else if (nextState === "idle" && prevState === "running") {
        soundEngine.triggerCue(skin, "complete", { muted: preferences.soundMuted, assetUrls });
      } else if (nextState === "approval") {
        soundEngine.triggerCue(skin, "approval", { muted: preferences.soundMuted, assetUrls });
      } else if (nextState === "error") {
        soundEngine.triggerCue(skin, "error", { muted: preferences.soundMuted, assetUrls });
      }
    }
  }
  function syncSessionSoundWatcher() {
    const skin = getEffectiveSkin();
    const shouldWatch = Boolean(
      !disposed && skin && skin.id !== OFFICIAL_SKIN_ID && skin.sound?.enabled && !preferences.soundMuted && ctx?.events?.on
    );
    if (!shouldWatch) {
      stopSessionSoundWatcher();
      return;
    }
    if (sessionWatchStop) return;
    let subscription;
    const follow = () => {
      subscription?.dispose();
      subscription = void 0;
      lastSessionStates.clear();
      const id = ctx.activeSessionId?.() || ctx.sessions?.activeId?.();
      if (!id) return;
      subscription = ctx.events.on(`session:${id}`, (event) => {
        if (event?.session?.id === id) handleSessionSnapshot([event.session]);
      });
    };
    globalThis.addEventListener?.("ekd:active-session", follow);
    sessionWatchStop = () => {
      globalThis.removeEventListener?.("ekd:active-session", follow);
      subscription?.dispose();
    };
    follow();
  }
  function applyCompositeVisuals({ notify = true } = {}) {
    if (disposed) return;
    const doc = getDoc();
    if (!isRootOwner(doc, instanceId)) return;
    if (!hasLoadedSkinState && preservedHandoffDom && !explicitUserOverride && !previewSkin && !previewOwner) return;
    claimRootOwner(doc, instanceId);
    const effective = getEffectiveSkin();
    const hostScheme = resolveCurrentHostScheme();
    const effectiveScheme = resolveEffectiveScheme(effective, hostScheme);
    const result = buildCompositeStylesheet({
      tweaksConfig: config,
      skin: effective,
      preferences,
      assetUrls,
      useHotVarDefaults: true
    });
    const styleMounted = styleManager.isStyleMounted();
    const cssChanged = !styleMounted || result.css !== lastAppliedCss;
    const skinPolarityChanged = lastAppliedActive !== result.skinActive || lastAppliedSkinId !== effective.id || lastAppliedEffectiveScheme !== effectiveScheme;
    const attrsChanged = skinPolarityChanged || lastAppliedWallpaper !== result.wallpaperActive || lastAppliedComposerEffect !== result.composerEffect;
    if (attrsChanged) {
      syncSkinRootAttributes(doc, {
        active: result.skinActive,
        skinId: effective.id,
        wallpaperActive: result.wallpaperActive,
        effectiveScheme,
        composerEffect: result.composerEffect
      });
      lastAppliedActive = result.skinActive;
      lastAppliedSkinId = effective.id;
      lastAppliedWallpaper = result.wallpaperActive;
      lastAppliedEffectiveScheme = effectiveScheme;
      lastAppliedComposerEffect = result.composerEffect;
    }
    if (cssChanged) {
      styleManager.applyStylesheet(result.css);
      lastAppliedCss = result.css;
    }
    applySkinHotVars(doc, result.skinActive ? result.hotVars : null);
    backdropManager.sync(result.wallpaperActive);
    composerFxManager.sync(result.composerEffect, { lowPower: lowPower || vibrancyActive });
    syncSidebarTidy();
    syncAnchorObserver(result.skinActive, result.composerEffect);
    syncSessionSoundWatcher();
    if (skinPolarityChanged || cssChanged && result.skinActive) {
      notifyHostThemeSync(doc);
    }
    if (hasLoadedSkinState || explicitUserOverride) {
      flushDeferredBlobCleanup(doc, { force: false });
    }
    if (notify) notifySubscribers();
  }
  async function refreshActiveAssetsAndApply() {
    const seq = ++assetSeq;
    const effective = getEffectiveSkin();
    if (!effective || effective.id === OFFICIAL_SKIN_ID) {
      assetUrls = /* @__PURE__ */ new Map();
      lastResolvedBlobKey = "";
      blobAssets.pinActiveBlobs([]);
      applyCompositeVisuals();
      return;
    }
    const nextBlobKey = getSkinBlobKey(effective);
    if (!nextBlobKey) {
      assetUrls = /* @__PURE__ */ new Map();
      lastResolvedBlobKey = "";
      blobAssets.pinActiveBlobs([]);
      applyCompositeVisuals();
      return;
    }
    if (nextBlobKey === lastResolvedBlobKey && assetUrls.size > 0) {
      applyCompositeVisuals();
      return;
    }
    const nextMap = await blobAssets.resolveSkinAssetUrls(effective);
    if (disposed || seq !== assetSeq) return;
    assetUrls = nextMap;
    lastResolvedBlobKey = nextBlobKey;
    applyCompositeVisuals();
  }
  function applyConfig(nextConfig) {
    if (disposed) return;
    const normalized = normalizeConfig(nextConfig, { fallbackCustomAccentHex: lastValidCustomHex });
    const cleanHex = sanitizeHex(normalized.customAccentHex);
    if (cleanHex) lastValidCustomHex = cleanHex;
    config = normalized;
    applyCompositeVisuals();
  }
  async function reloadFromStorage() {
    const seq = ++loadSeq;
    const [cfgResult, skinState] = await Promise.all([
      readConfigFromStorage(ctx, { fallbackCustomAccentHex: lastValidCustomHex }),
      readSkinStateFromStorage(ctx)
    ]);
    if (disposed || seq !== loadSeq) return;
    const failedConfigKeys = new Set(cfgResult.failedKeys || []);
    let nextCfg = cfgResult.config;
    if (cfgResult.hadError && hasLoadedConfig) {
      const merged = { ...cfgResult.config };
      for (const key of failedConfigKeys) {
        merged[key] = config[key];
      }
      nextCfg = normalizeConfig(merged, { fallbackCustomAccentHex: lastValidCustomHex });
    }
    const allConfigFailed = cfgResult.hadError && failedConfigKeys.size >= Object.keys(DEFAULT_CONFIG).length;
    const activeCustomPackFailed = !skinState.metaReadFailed && Array.isArray(skinState.failedPackIds) && skinState.failedPackIds.includes(skinState.activeSkinId);
    if (skinState.metaReadFailed) {
      if (!hasLoadedSkinState) {
        skinStateMetaUnavailable = true;
      }
      if (!allConfigFailed && (!preservedHandoffDom || hasLoadedSkinState)) {
        const cleanHex = sanitizeHex(nextCfg.customAccentHex);
        if (cleanHex) lastValidCustomHex = cleanHex;
        config = nextCfg;
        hasLoadedConfig = true;
      }
      scheduleStorageRetry();
      if (hasLoadedSkinState || preservedHandoffDom) {
        return;
      }
      await refreshActiveAssetsAndApply();
      return;
    }
    skinStateMetaUnavailable = false;
    const persistedIds = Array.isArray(skinState.customSkinIds) ? [...skinState.customSkinIds] : [];
    const failedPackSet = new Set(Array.isArray(skinState.failedPackIds) ? skinState.failedPackIds : []);
    persistedSkinStateSnapshot = {
      activeSkinId: skinState.activeSkinId,
      preferences: normalizePreferences(skinState.preferences),
      customSkinIds: [...persistedIds]
    };
    const mergedSkinsById = new Map(skinState.customSkins.map((s) => [s.id, s]));
    if (failedPackSet.size > 0) {
      for (const prev of customSkins) {
        if (failedPackSet.has(prev.id) && !mergedSkinsById.has(prev.id)) {
          mergedSkinsById.set(prev.id, prev);
        }
      }
    }
    const mergedCustomSkins = persistedIds.map((id) => mergedSkinsById.get(id)).filter(Boolean);
    if (activeCustomPackFailed && !mergedSkinsById.has(skinState.activeSkinId)) {
      persistedCustomSkinIds = persistedIds;
      customSkins = mergedCustomSkins;
      scheduleStorageRetry();
      if (hasLoadedSkinState || preservedHandoffDom) {
        return;
      }
    }
    if (!allConfigFailed) {
      const cleanHex = sanitizeHex(nextCfg.customAccentHex);
      if (cleanHex) lastValidCustomHex = cleanHex;
      config = nextCfg;
      hasLoadedConfig = true;
    }
    activeSkinId = skinState.activeSkinId;
    preferences = skinState.preferences;
    persistedCustomSkinIds = persistedIds;
    customSkins = mergedCustomSkins;
    hasLoadedSkinState = true;
    explicitUserOverride = false;
    preservedHandoffDom = false;
    if (cfgResult.hadError || skinState.hadError) {
      scheduleStorageRetry();
    } else {
      clearStorageRetry();
      storageRetryAttempt = 0;
    }
    await refreshActiveAssetsAndApply();
  }
  function onTweaksUpdated(event) {
    if (disposed) return;
    const { config: draft, owner } = event?.detail || {};
    if (draft) {
      previewOwner = owner;
      loadSeq += 1;
      applyConfig(draft);
    } else if (owner === previewOwner) {
      previewOwner = void 0;
      void reloadFromStorage();
    }
  }
  function onWindowStorage(event) {
    if (disposed || previewOwner) return;
    if (!isRelevantStorageEvent(event)) return;
    if (storageReloadQueued) return;
    storageReloadQueued = true;
    queueMicrotask(() => {
      storageReloadQueued = false;
      if (disposed || previewOwner) return;
      void reloadFromStorage();
    });
  }
  async function probeHostVibrancy() {
    try {
      const fn = getDoc()?.defaultView?.kimiDesktop?.getVibrancy ?? globalThis?.kimiDesktop?.getVibrancy;
      if (typeof fn !== "function") return;
      const next = Boolean(await fn());
      if (disposed || next === vibrancyActive) return;
      vibrancyActive = next;
      updateWindowActivity();
      notifySubscribers();
    } catch {
    }
  }
  function updateWindowActivity() {
    const doc = getDoc();
    if (disposed || !isRootOwner(doc, instanceId)) return;
    const active = shouldAnimate(getDoc);
    const motionConstrained = lowPower || vibrancyActive;
    const frozen = !active || prefersReducedMotion() || motionConstrained;
    const root = doc?.documentElement;
    if (active) root?.setAttribute?.("data-ekdp-window-active", "1");
    else root?.removeAttribute?.("data-ekdp-window-active");
    if (frozen) root?.setAttribute?.("data-ekdp-motion-frozen", "1");
    else root?.removeAttribute?.("data-ekdp-motion-frozen");
    if (!hasLoadedSkinState && preservedHandoffDom) return;
    if (preferences.composerEffect !== "none") composerFxManager.sync(preferences.composerEffect, { lowPower: motionConstrained });
    if (!active) {
      if (anchorTimer) {
        clearTimeout(anchorTimer);
        anchorTimer = null;
      }
      return;
    }
    if (getEffectiveSkin().id !== OFFICIAL_SKIN_ID) anchorReport = syncSemanticAnchors(doc, { enabled: true });
  }
  async function readTrustedMetaBase() {
    const latest = await readSkinStateMetaOnly(ctx);
    if (latest.metaReadFailed) {
      return { ok: false, error: new Error("皮肤元数据暂时不可读，已拒绝覆写以保护已有配置") };
    }
    skinStateMetaUnavailable = false;
    if (latest.found) {
      const base = {
        activeSkinId: latest.activeSkinId,
        preferences: normalizePreferences(latest.preferences),
        customSkinIds: [...latest.customSkinIds]
      };
      persistedSkinStateSnapshot = base;
      persistedCustomSkinIds = [...base.customSkinIds];
      return { ok: true, base };
    }
    if (persistedSkinStateSnapshot) {
      return {
        ok: true,
        base: {
          activeSkinId: persistedSkinStateSnapshot.activeSkinId,
          preferences: normalizePreferences(persistedSkinStateSnapshot.preferences),
          customSkinIds: [...persistedSkinStateSnapshot.customSkinIds]
        }
      };
    }
    return {
      ok: true,
      base: {
        activeSkinId,
        preferences: normalizePreferences(preferences),
        customSkinIds: [...persistedCustomSkinIds]
      }
    };
  }
  async function mutateSkinStateMeta(mutator) {
    const readRes = await readTrustedMetaBase();
    if (!readRes.ok) {
      return { ok: false, error: readRes.error };
    }
    const next = mutator(readRes.base);
    const normalizedNext = {
      activeSkinId: next.activeSkinId,
      preferences: normalizePreferences(next.preferences),
      customSkinIds: [...Array.isArray(next.customSkinIds) ? next.customSkinIds : readRes.base.customSkinIds]
    };
    try {
      await writeSkinStateMeta(ctx, normalizedNext);
      persistedSkinStateSnapshot = normalizedNext;
      persistedCustomSkinIds = [...normalizedNext.customSkinIds];
      return { ok: true, state: normalizedNext };
    } catch (error) {
      return { ok: false, error };
    }
  }
  function onWindowFocus() {
    if (disposed) return;
    updateWindowActivity();
    void probeHostVibrancy();
  }
  function onVisibilityChange() {
    if (disposed) return;
    updateWindowActivity();
    if (isVisibleDocument(getDoc)) void probeHostVibrancy();
    if (config.sidebarTidy) syncSidebarTidy();
  }
  const runtime = {
    getSnapshot() {
      const eff = getEffectiveSkin();
      const hostScheme = resolveCurrentHostScheme();
      return {
        tweaksConfig: config,
        activeSkinId,
        effectiveSkin: eff,
        customSkins,
        preferences,
        assetUrls,
        anchorReport,
        blobQuota,
        scheme: hostScheme,
        effectiveScheme: resolveEffectiveScheme(eff, hostScheme),
        isPreview: Boolean(previewSkin),
        lowPower: lowPower || vibrancyActive,
        vibrancyActive
      };
    },
    getAllSkins,
    hasBlobApi: () => blobAssets.hasBlobApi(),
    getActiveBlobUrlCount: () => blobAssets.getActiveBlobUrlCount(),
    subscribe(listener) {
      subscribers.add(listener);
      return () => subscribers.delete(listener);
    },
    getRequestedTab: () => requestedView,
    setRequestedTab(tab) {
      requestedView = tab;
    },
    consumeRequestedTab() {
      const next = pendingViewSwitch;
      pendingViewSwitch = null;
      return next;
    },
    openStudio(view = "gallery") {
      requestedView = view;
      pendingViewSwitch = view;
      panelHandle?.open?.();
      void runtime.refreshDiagnostics();
      notifySubscribers();
    },
    // Ultra-fast hot path: rAF-coalesced root CSS var updates for live sliders (0 stylesheet recompilation, 0 palette re-derivation)
    setPreviewHotVars(skin) {
      if (!skin) return;
      previewSkin = skin.palette?.light && skin.wallpaper && skin.material ? skin : normalizeSkin(skin);
      scheduleHotVars(computeSkinHotVars(previewSkin));
    },
    setPreviewSkin(skin, { hotOnly = false } = {}) {
      if (hotOnly && skin) {
        runtime.setPreviewHotVars(skin);
        return;
      }
      cancelHotVarRaf();
      previewSkin = skin ? normalizeSkin(skin) : null;
      const nextBlobKey = getSkinBlobKey(getEffectiveSkin());
      if (nextBlobKey === lastResolvedBlobKey) {
        applyCompositeVisuals();
      } else {
        void refreshActiveAssetsAndApply();
      }
    },
    async selectSkin(skinId) {
      cancelHotVarRaf();
      clearStorageRetry();
      storageRetryAttempt = 0;
      loadSeq += 1;
      explicitUserOverride = true;
      preservedHandoffDom = false;
      const target = findSkinById(skinId, customSkins);
      activeSkinId = target.id;
      previewSkin = null;
      await refreshActiveAssetsAndApply();
      const saved = await mutateSkinStateMeta((base) => ({
        ...base,
        activeSkinId: target.id
      }));
      return {
        ok: saved.ok,
        skinId: target.id,
        persisted: saved.ok,
        error: saved.error ? String(saved.error.message || saved.error) : ""
      };
    },
    async resetToOfficial() {
      cancelHotVarRaf();
      clearStorageRetry();
      storageRetryAttempt = 0;
      loadSeq += 1;
      explicitUserOverride = true;
      preservedHandoffDom = false;
      previewSkin = null;
      activeSkinId = OFFICIAL_SKIN_ID;
      await refreshActiveAssetsAndApply();
      const saved = await mutateSkinStateMeta((base) => ({
        ...base,
        activeSkinId: OFFICIAL_SKIN_ID
      }));
      return {
        ok: saved.ok,
        skinId: OFFICIAL_SKIN_ID,
        persisted: saved.ok,
        error: saved.error ? String(saved.error.message || saved.error) : ""
      };
    },
    async cycleSkin() {
      const all = getAllSkins();
      const idx = all.findIndex((s) => s.id === activeSkinId);
      const next = all[(idx + 1) % all.length] || all[0];
      await runtime.selectSkin(next.id);
      return next;
    },
    async updatePreferences(patch) {
      const saved = await mutateSkinStateMeta((base) => ({
        ...base,
        preferences: normalizePreferences({ ...base.preferences, ...patch })
      }));
      if (saved.ok && saved.state) {
        preferences = saved.state.preferences;
        if (!hasLoadedSkinState && !explicitUserOverride && saved.state.activeSkinId) {
          activeSkinId = saved.state.activeSkinId;
        }
      } else {
        preferences = normalizePreferences({ ...preferences, ...patch });
      }
      applyCompositeVisuals();
      return {
        ok: saved.ok,
        persisted: saved.ok,
        error: saved.error ? String(saved.error.message || saved.error) : ""
      };
    },
    async toggleFavorite(skinId) {
      const saved = await mutateSkinStateMeta((base) => {
        const set = new Set(base.preferences.favoriteSkinIds || []);
        if (set.has(skinId)) set.delete(skinId);
        else set.add(skinId);
        return {
          ...base,
          preferences: normalizePreferences({ ...base.preferences, favoriteSkinIds: [...set] })
        };
      });
      if (saved.ok && saved.state) {
        preferences = saved.state.preferences;
      } else {
        const set = new Set(preferences.favoriteSkinIds || []);
        if (set.has(skinId)) set.delete(skinId);
        else set.add(skinId);
        preferences = normalizePreferences({ ...preferences, favoriteSkinIds: [...set] });
      }
      applyCompositeVisuals();
      return {
        ok: saved.ok,
        persisted: saved.ok,
        error: saved.error ? String(saved.error.message || saved.error) : ""
      };
    },
    async updateTweaksConfig(patch) {
      config = normalizeConfig({ ...config, ...patch }, { fallbackCustomAccentHex: lastValidCustomHex });
      if (sanitizeHex(config.customAccentHex)) lastValidCustomHex = sanitizeHex(config.customAccentHex);
      await writeConfigPatchToStorage(ctx, patch).catch(() => {
      });
      applyCompositeVisuals();
    },
    async saveCustomSkin(skin, { activate = true } = {}) {
      cancelHotVarRaf();
      const readRes = await readTrustedMetaBase();
      if (!readRes.ok) {
        throw new Error("皮肤索引暂时不可读，已取消保存以防覆盖已有自定义皮肤列表");
      }
      const { skin: saved, index } = await saveCustomSkinToStorage(ctx, skin, {
        activeSkinId: readRes.base.activeSkinId,
        preferences: readRes.base.preferences,
        customSkinIds: readRes.base.customSkinIds,
        activate
      });
      persistedCustomSkinIds = index;
      persistedSkinStateSnapshot = {
        activeSkinId: activate ? saved.id : readRes.base.activeSkinId,
        preferences: readRes.base.preferences,
        customSkinIds: [...index]
      };
      const map = new Map(customSkins.map((s) => [s.id, s]));
      map.set(saved.id, saved);
      customSkins = index.map((id) => map.get(id)).filter(Boolean);
      if (activate) {
        explicitUserOverride = true;
        preservedHandoffDom = false;
        activeSkinId = saved.id;
        previewSkin = null;
      }
      await refreshActiveAssetsAndApply();
      void runtime.refreshDiagnostics();
      return saved;
    },
    async deleteCustomSkin(skinId) {
      const readRes = await readTrustedMetaBase();
      if (!readRes.ok) {
        throw new Error("皮肤索引暂时不可读，已取消删除以防破坏自定义皮肤列表");
      }
      const nextIds = await deleteCustomSkinFromStorage(ctx, skinId, {
        activeSkinId: readRes.base.activeSkinId,
        preferences: readRes.base.preferences,
        customSkinIds: readRes.base.customSkinIds
      });
      persistedCustomSkinIds = nextIds;
      persistedSkinStateSnapshot = {
        activeSkinId: readRes.base.activeSkinId === skinId ? OFFICIAL_SKIN_ID : readRes.base.activeSkinId,
        preferences: readRes.base.preferences,
        customSkinIds: [...nextIds]
      };
      const map = new Map(customSkins.map((s) => [s.id, s]));
      map.delete(skinId);
      customSkins = nextIds.map((id) => map.get(id)).filter(Boolean);
      if (activeSkinId === skinId) {
        activeSkinId = OFFICIAL_SKIN_ID;
        previewSkin = null;
      }
      await refreshActiveAssetsAndApply();
      void runtime.refreshDiagnostics();
    },
    async uploadAsset(file, kind, prefix) {
      const uploaded = await blobAssets.uploadAssetFile(file, kind, prefix);
      void runtime.refreshDiagnostics();
      return uploaded;
    },
    async importSkinZip(file) {
      const result = await blobAssets.importSkinZipFile(file);
      const saved = await runtime.saveCustomSkin(result.skin, { activate: true });
      return { skin: saved, importedMediaCount: result.importedMediaCount };
    },
    async exportSkinZip(skin) {
      return blobAssets.exportSkinAsZip(skin);
    },
    async cleanupOrphans() {
      const latest = await readSkinStateFromStorage(ctx);
      if (latest.metaReadFailed || latest.hadError || latest.customSkinIds.length !== latest.customSkins.length) {
        return { deletedCount: 0, reclaimedBytes: 0, skipped: true, reason: "皮肤配置暂未读取完整，已跳过清理以保护正在使用的素材，请稍后重试" };
      }
      const referencedSkins = [...customSkins];
      const knownIds = new Set(referencedSkins.map((s) => s.id));
      for (const skin of latest.customSkins) {
        if (!knownIds.has(skin.id)) referencedSkins.push(skin);
      }
      const out = await blobAssets.cleanupOrphanBlobs(referencedSkins);
      await runtime.refreshDiagnostics();
      return { ...out, skipped: false };
    },
    async refreshDiagnostics() {
      const doc = getDoc();
      const eff = getEffectiveSkin();
      anchorReport = eff.id === OFFICIAL_SKIN_ID ? probeSemanticAnchors(doc) : syncSemanticAnchors(doc, { enabled: true });
      if (blobAssets.hasBlobApi()) {
        try {
          const listed = await blobAssets.listBlobs("");
          blobQuota = {
            totalBytes: listed.totalBytes,
            quotaBytes: listed.quotaBytes,
            count: listed.items.length,
            maxCount: listed.maxCount
          };
        } catch {
        }
      }
      notifySubscribers();
    },
    testSound(skin, eventKind) {
      return soundEngine.triggerCue(skin, eventKind, { muted: false, assetUrls, force: true });
    }
  };
  function clearOwnedDomVisuals(doc) {
    if (isRootOwner(doc, instanceId)) {
      doc?.documentElement?.removeAttribute?.("data-ekdp-window-active");
      doc?.documentElement?.removeAttribute?.("data-ekdp-motion-frozen");
      clearSkinHotVars(doc);
      clearSemanticAnchors(doc);
      syncSkinRootAttributes(doc, { active: false, composerEffect: "none" });
      clearRootOwner(doc, instanceId);
      notifyHostThemeSync(doc);
    }
    composerFxManager.remove();
    backdropManager.remove();
    styleManager.removeStylesheet();
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    clearStorageRetry();
    cancelHotVarRaf();
    sidebarTidyDispose?.();
    sidebarTidyDispose = null;
    sidebarTidyEnabled = false;
    stopAnchorObserver();
    stopSessionSoundWatcher();
    for (const d of disposables) {
      try {
        if (typeof d === "function") d();
        else d?.dispose?.();
      } catch {
      }
    }
    disposables.length = 0;
    try {
      floatingHandle?.dispose?.();
    } catch {
    }
    try {
      panelHandle?.dispose?.();
    } catch {
    }
    floatingHandle = null;
    panelHandle = null;
    globalThis.removeEventListener?.(UPDATED_EVENT, onTweaksUpdated);
    globalThis.removeEventListener?.("storage", onWindowStorage);
    const doc = getDoc();
    doc?.removeEventListener?.("visibilitychange", onVisibilityChange);
    doc?.defaultView?.removeEventListener?.("focus", onWindowFocus);
    doc?.defaultView?.removeEventListener?.("blur", updateWindowActivity);
    const wasOwner = isRootOwner(doc, instanceId);
    const handoff = globalThis[REMOUNT_HANDOFF_KEY];
    const shouldHandoff = Boolean(
      handoff && typeof handoff === "object" && handoff.active === true && (!handoff.expiresAt || Date.now() <= handoff.expiresAt) && wasOwner && (lastAppliedActive || styleManager.hasExistingNonEmptyStylesheet() || Boolean(doc?.querySelector?.("[data-ekdp-composer-fx]")))
    );
    if (shouldHandoff) {
      styleManager.detachObserver();
      composerFxManager.stopMotion();
      deferBlobCleanup(blobAssets.detachActiveUrls(), getDoc);
      if (handoff.fallbackTimer) clearTimeout(handoff.fallbackTimer);
      handoff.fallbackTimer = setTimeout(() => {
        handoff.fallbackTimer = null;
        clearOwnedDomVisuals(getDoc());
        flushDeferredBlobCleanup(getDoc(), { force: true });
      }, REMOUNT_HANDOFF_FALLBACK_MS);
    } else {
      clearOwnedDomVisuals(doc);
      blobAssets.dispose();
      if (wasOwner) {
        flushDeferredBlobCleanup(doc, { force: true });
      }
    }
    soundEngine.dispose();
    subscribers.clear();
    if (!shouldHandoff && wasOwner) {
      broadcastSkinState();
    }
  }
  ctx?.onDispose?.(dispose);
  if (disposed) return { status: "disposed", dispose };
  cancelPendingHandoffCleanup();
  claimRootOwner(getDoc(), instanceId);
  styleManager.claimExistingStylesheet();
  backdropManager.claimExisting();
  const claimedComposerFx = composerFxManager.claimExisting();
  preservedHandoffDom = styleManager.hasExistingNonEmptyStylesheet() || Boolean(claimedComposerFx);
  const themeSub = ctx?.ui?.onThemeChange?.((theme) => {
    const nextScheme = theme?.scheme === "dark" ? "dark" : "light";
    if (nextScheme === currentScheme) return;
    currentScheme = nextScheme;
    if (!hasLoadedSkinState && preservedHandoffDom) return;
    applyCompositeVisuals();
  });
  if (themeSub) disposables.push(themeSub);
  globalThis.addEventListener?.(UPDATED_EVENT, onTweaksUpdated);
  globalThis.addEventListener?.("storage", onWindowStorage);
  getDoc()?.addEventListener?.("visibilitychange", onVisibilityChange);
  getDoc()?.defaultView?.addEventListener?.("focus", onWindowFocus);
  getDoc()?.defaultView?.addEventListener?.("blur", updateWindowActivity);
  disposables.push(watchLowPowerBattery((low) => {
    if (disposed) return;
    lowPower = low;
    updateWindowActivity();
    notifySubscribers();
  }));
  disposables.push(watchMotionPreference(() => {
    if (disposed) return;
    updateWindowActivity();
  }));
  updateWindowActivity();
  void probeHostVibrancy();
  await reloadFromStorage();
  if (disposed) return { status: "disposed", dispose };
  if (ctx?.rightPanel?.mount) {
    panelHandle = ctx.rightPanel.mount({
      title: "外观与皮肤",
      render: createStudioPanelRenderer(runtime)
    });
    if (ctx?.plugin?.surface === "popout") {
      panelHandle.open?.();
    } else if (ctx?.entry?.add) {
      const entrySub = ctx.entry.add({
        id: "skin-studio",
        title: "外观与皮肤",
        icon: PALETTE_ICON_PATH,
        open: () => runtime.openStudio("gallery")
      });
      if (entrySub) disposables.push(entrySub);
    }
  }
  if (ctx?.ui?.mount && ctx?.plugin?.surface !== "popout") {
    floatingHandle = ctx.ui.mount("floating", createFloatingSkinRenderer(runtime));
  }
  if (ctx?.commands?.register) {
    const registerCmd = async (id, title, run) => {
      if (disposed) return;
      try {
        const sub = await ctx.commands.register(id, { title, run });
        if (disposed) {
          void ctx.commands?.unregister?.(id)?.catch?.(() => {
          });
          return;
        }
        if (typeof sub?.dispose === "function") {
          disposables.push(sub);
        } else {
          disposables.push(() => {
            void ctx.commands?.unregister?.(id)?.catch?.(() => {
            });
          });
        }
      } catch {
      }
    };
    await Promise.all([
      registerCmd(COMMAND_OPEN, "打开外观与皮肤工坊", () => {
        runtime.openStudio("gallery");
        return { opened: true };
      }),
      registerCmd(COMMAND_RESET, "恢复官方默认皮肤（安全重置）", async () => {
        await runtime.resetToOfficial();
        return { skinId: OFFICIAL_SKIN_ID };
      }),
      registerCmd(COMMAND_CYCLE, "切换到下一套皮肤", async () => {
        const next = await runtime.cycleSkin();
        return { skinId: next.id, name: next.name };
      }),
      registerCmd(COMMAND_TOGGLE_SWITCHER, "显示或隐藏快捷换肤钮", async () => {
        const nextMode = preferences.quickSwitcherMode === "hidden" ? "always" : "hidden";
        await runtime.updatePreferences({ quickSwitcherMode: nextMode });
        return { quickSwitcherMode: nextMode };
      })
    ]);
  }
  return { status: "active", dispose, runtime };
}

// plugins/tweaks-src/src/styles/preview.css
var preview_default = ".ekdp-tweaks-preview {\n  display: flex;\n  flex-direction: column;\n  gap: 10px;\n  margin-top: 10px;\n}\n.ekdp-tweaks-preview__head {\n  display: flex;\n  align-items: flex-start;\n  justify-content: space-between;\n  gap: 10px;\n  flex-wrap: wrap;\n}\n.ekdp-tweaks-preview__lead {\n  display: flex;\n  flex-direction: column;\n  gap: 2px;\n  min-width: 0;\n}\n.ekdp-tweaks-preview__headline {\n  margin: 0;\n  font-size: 13px;\n  font-weight: 600;\n  color: var(--ekdp-text, inherit);\n}\n.ekdp-tweaks-preview__sub {\n  margin: 0;\n  font-size: 12px;\n  color: var(--ekdp-text-muted, inherit);\n}\n.ekdp-tweaks-preview__status-row {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  flex-wrap: wrap;\n}\n.ekdp-tweaks-preview__summary {\n  display: block;\n  padding: 6px 8px;\n  border-radius: 6px;\n  background: var(--ekdp-hover, rgba(128, 128, 128, 0.08));\n  line-height: 1.45;\n  word-break: break-word;\n}\n.ekdp-tweaks-preview__compare {\n  display: grid;\n  grid-template-columns: repeat(2, minmax(0, 1fr));\n  gap: 10px;\n}\n@media (max-width: 560px) {\n  .ekdp-tweaks-preview__compare {\n    grid-template-columns: minmax(0, 1fr);\n  }\n}\n.ekdp-tweaks-preview__pane {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n  padding: 10px;\n  border: 1px solid var(--ekdp-line, rgba(128, 128, 128, 0.24));\n  border-radius: 8px;\n  background: var(--ekdp-surface, transparent);\n  min-width: 0;\n}\n.ekdp-tweaks-preview__pane-label {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 6px;\n  font-size: 11px;\n  font-weight: 600;\n  color: var(--ekdp-text-muted, inherit);\n}\n.ekdp-tweaks-preview__sample {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n  min-width: 0;\n}\n.ekdp-tweaks-preview__sample-h {\n  margin: 0;\n  font-weight: 600;\n  line-height: 1.3;\n}\n.ekdp-tweaks-preview__sample-p {\n  margin: 0;\n  line-height: 1.5;\n}\n.ekdp-tweaks-preview__sample-table {\n  width: 100%;\n  border-collapse: collapse;\n  font-size: 12px;\n}\n.ekdp-tweaks-preview__sample-table th,\n.ekdp-tweaks-preview__sample-table td {\n  padding: 3px 6px;\n  text-align: left;\n  border: 1px solid var(--ekdp-line, rgba(128, 128, 128, 0.22));\n}\n.ekdp-tweaks-preview__sample-pre {\n  margin: 0;\n  padding: 6px 8px;\n  border: 1px solid var(--ekdp-line, rgba(128, 128, 128, 0.22));\n  border-radius: 8px;\n  background: var(--ekdp-hover, rgba(128, 128, 128, 0.08));\n  font-family: var(--ekdp-font-mono, monospace);\n  overflow-x: auto;\n}\n.ekdp-tweaks-preview__sample-actions {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  flex-wrap: wrap;\n}\n.ekdp-tweaks-preview__cta {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  padding: 4px 10px;\n  border-radius: 6px;\n  border: 1px solid transparent;\n  font-size: 12px;\n  font-weight: 600;\n  line-height: 1.3;\n}\n.ekdp-tweaks-preview__surface-list {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 6px;\n  align-items: center;\n}\n.ekdp-tweaks-preview__notices {\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n}\n.ekdp-tweaks-preview__notice {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  flex-wrap: wrap;\n  font-size: 12px;\n  line-height: 1.45;\n}\n.ekdp-tweaks-preview__footer {\n  font-size: 12px;\n  color: var(--ekdp-text-muted, inherit);\n}\n";

// plugins/tweaks-src/src/ui/settings-preview.js
var PREVIEW_STYLE_ATTR = "data-ekdp-tweaks-preview";
var SUBMIT_SYNC_DELAYS_MS = Object.freeze([60, 100, 160, 240, 360, 500, 700]);
function findSchemaForm(element) {
  const parent = element?.parentElement;
  if (!parent) return null;
  return safeQuery(parent, ".ekdp-schema-header form") || safeQuery(parent, "form[data-ekdp-schema-form]") || null;
}
function probeFormFields(form) {
  const bound = /* @__PURE__ */ new Map();
  const missing = [];
  if (!form) {
    return { support: "degraded", bound, missing: [...CONFIG_KEYS] };
  }
  for (const key of CONFIG_KEYS) {
    const field = safeQuery(form, `[data-ekdp-field-key="${key}"]`);
    const toggle = field ? safeQuery(field, '[role="switch"]') : null;
    const input = field ? safeQuery(field, "input, select") : null;
    if (field && (toggle || input)) {
      bound.set(key, { field, toggle, input });
    } else {
      missing.push(key);
    }
  }
  if (bound.size === 0) {
    return { support: "degraded", bound, missing };
  }
  return {
    support: missing.length === 0 ? "full" : "partial",
    bound,
    missing
  };
}
function readControlValue(binding, key) {
  if (!binding) return void 0;
  if (binding.toggle) {
    return binding.toggle.getAttribute?.("aria-checked") === "true";
  }
  const input = binding.input;
  if (!input) return void 0;
  if (key === "customAccentHex") {
    return input.value ?? "";
  }
  if (input.value !== void 0 && input.value !== "" && input.validity?.valid !== false) {
    return input.value;
  }
  return void 0;
}
function writeControlValue(binding, savedValue) {
  if (!binding) return;
  if (binding.toggle) {
    const next = Boolean(savedValue);
    const switchHost = binding.toggle.parentElement;
    if (typeof switchHost?.setChecked === "function") {
      switchHost.setChecked(next);
    } else {
      binding.toggle.setAttribute?.("aria-checked", next ? "true" : "false");
      binding.toggle.setAttribute?.("data-checked", next ? "true" : "false");
      binding.toggle.classList?.toggle?.("is-checked", next);
    }
    return;
  }
  const input = binding.input;
  if (!input) return;
  const nextStr = savedValue == null ? "" : String(savedValue);
  input.value = nextStr;
  if (input.tagName?.toUpperCase?.() === "INPUT") {
    input.setAttribute?.("value", nextStr);
  }
}
function createSamplePane(doc, titleText, badgeText, roleAttr) {
  const pane = doc.createElement("div");
  pane.className = "ekdp-tweaks-preview__pane";
  pane.setAttribute("data-ekdp-tweaks-pane", roleAttr);
  const labelRow = doc.createElement("div");
  labelRow.className = "ekdp-tweaks-preview__pane-label";
  const label = doc.createElement("span");
  label.textContent = titleText;
  const badge = doc.createElement("span");
  badge.className = "ekdp-p-badge";
  badge.textContent = badgeText;
  labelRow.append(label, badge);
  const sample = doc.createElement("div");
  sample.className = "ekdp-tweaks-preview__sample";
  const heading = doc.createElement("h4");
  heading.className = "ekdp-tweaks-preview__sample-h";
  heading.textContent = "标题示例 · 响应方案";
  const paragraph = doc.createElement("p");
  paragraph.className = "ekdp-tweaks-preview__sample-p";
  paragraph.textContent = "正文与行内代码 ";
  const inlineCode = doc.createElement("code");
  inlineCode.className = "ekdp-p-mono";
  inlineCode.textContent = "chatMaxWidth";
  paragraph.append(inlineCode);
  const table = doc.createElement("table");
  table.className = "ekdp-tweaks-preview__sample-table";
  const thead = doc.createElement("thead");
  const headRow = doc.createElement("tr");
  const th1 = doc.createElement("th");
  th1.textContent = "项";
  const th2 = doc.createElement("th");
  th2.textContent = "当前值";
  headRow.append(th1, th2);
  thead.append(headRow);
  const tbody = doc.createElement("tbody");
  const bodyRow = doc.createElement("tr");
  const td1 = doc.createElement("td");
  td1.textContent = "阅读宽度";
  const td2 = doc.createElement("td");
  td2.textContent = "官方默认";
  bodyRow.append(td1, td2);
  tbody.append(bodyRow);
  table.append(thead, tbody);
  const pre = doc.createElement("pre");
  pre.className = "ekdp-tweaks-preview__sample-pre";
  pre.textContent = "const layout = { width: 1160 };";
  const actions = doc.createElement("div");
  actions.className = "ekdp-tweaks-preview__sample-actions";
  const cta = doc.createElement("span");
  cta.className = "ekdp-tweaks-preview__cta";
  cta.setAttribute("data-ekdp-tweaks-cta", roleAttr);
  cta.textContent = "强调色按钮";
  const contrastNote = doc.createElement("small");
  contrastNote.className = "ekdp-p-muted";
  contrastNote.setAttribute("data-ekdp-tweaks-contrast", roleAttr);
  actions.append(cta, contrastNote);
  sample.append(heading, paragraph, table, pre, actions);
  pane.append(labelRow, sample);
  return { pane, badge, sample, heading, paragraph, inlineCode, table, td2, pre, cta, contrastNote };
}
function createSurfaceBadge(doc, label, ok) {
  const pill = doc.createElement("span");
  pill.className = "ekdp-p-badge";
  pill.setAttribute("data-tone", ok ? "success" : "warning");
  pill.textContent = `${label}：${ok ? "已命中" : "当前页未挂载"}`;
  return pill;
}
function renderTweaksSettings(ctx, element) {
  if (!element) return;
  const doc = element.ownerDocument || globalThis.document;
  if (!doc) return;
  const form = findSchemaForm(element);
  const probe = probeFormFields(form);
  const owner = /* @__PURE__ */ Symbol("tweaks-settings");
  const root = doc.createElement("section");
  root.className = "ekdp-p-card ekdp-p-col ekdp-tweaks-preview";
  root.setAttribute("data-ekdp-tweaks-preview-root", "1");
  root.setAttribute("data-ekdp-managed", "1");
  const styleEl = doc.createElement("style");
  styleEl.setAttribute(PREVIEW_STYLE_ATTR, "1");
  styleEl.textContent = preview_default;
  root.append(styleEl);
  const head = doc.createElement("div");
  head.className = "ekdp-tweaks-preview__head";
  const lead = doc.createElement("div");
  lead.className = "ekdp-tweaks-preview__lead";
  const headline = doc.createElement("strong");
  headline.className = "ekdp-tweaks-preview__headline";
  headline.textContent = "聊天更宽、字更大、间距更舒服";
  const sub = doc.createElement("small");
  sub.className = "ekdp-tweaks-preview__sub";
  sub.textContent = "左侧为官方默认，右侧实时展示当前调整效果；仅改外观，不碰对话数据。";
  lead.append(headline, sub);
  const statusRow = doc.createElement("div");
  statusRow.className = "ekdp-tweaks-preview__status-row";
  const statusBadge = doc.createElement("span");
  statusBadge.className = "ekdp-p-badge";
  statusBadge.setAttribute("data-ekdp-tweaks-status", "saved");
  statusBadge.textContent = "已保存生效";
  const discardBtn = doc.createElement("button");
  discardBtn.type = "button";
  discardBtn.className = "ekdp-p-btn ekdp-p-btn-sm ekdp-p-btn-ghost";
  discardBtn.setAttribute("data-ekdp-tweaks-discard-preview", "true");
  discardBtn.textContent = "放弃预览";
  discardBtn.hidden = true;
  statusRow.append(statusBadge, discardBtn);
  head.append(lead, statusRow);
  const summaryCode = doc.createElement("code");
  summaryCode.className = "ekdp-p-mono ekdp-tweaks-preview__summary";
  const noticesEl = doc.createElement("div");
  noticesEl.className = "ekdp-tweaks-preview__notices";
  const compare = doc.createElement("div");
  compare.className = "ekdp-tweaks-preview__compare";
  const baselinePane = createSamplePane(doc, "官方默认", "100% · 默认", "baseline");
  const activePane = createSamplePane(doc, "当前效果", "实时同步", "active");
  baselinePane.cta.style.background = "var(--ekdp-accent, #1783ff)";
  baselinePane.cta.style.color = "#ffffff";
  baselinePane.contrastNote.textContent = "官方默认强调色";
  compare.append(baselinePane.pane, activePane.pane);
  const surfaceBox = doc.createElement("div");
  surfaceBox.className = "ekdp-tweaks-preview__surface-list";
  surfaceBox.setAttribute("data-ekdp-tweaks-surface", "1");
  const footer = doc.createElement("small");
  footer.className = "ekdp-tweaks-preview__footer";
  footer.textContent = "修改后会立即预览，点击上方「保存设置」持久化；这些排版与强调色选项也可在右侧「外观与皮肤」→「排版」中直接调整并实时生效。";
  const studioBar = doc.createElement("div");
  studioBar.className = "ekdp-tweaks-preview__status-row";
  studioBar.setAttribute("data-ekdp-tweaks-studio-shortcut", "1");
  const activeSkinBadge = doc.createElement("span");
  activeSkinBadge.className = "ekdp-p-badge";
  activeSkinBadge.textContent = "当前皮肤：官方原版";
  const openStudioBtn = doc.createElement("button");
  openStudioBtn.type = "button";
  openStudioBtn.className = "ekdp-p-btn ekdp-p-btn-sm ekdp-p-btn-primary";
  openStudioBtn.textContent = "打开皮肤工坊";
  openStudioBtn.hidden = !ctx?.commands?.invoke;
  openStudioBtn.addEventListener("click", () => {
    void ctx?.commands?.invoke?.(COMMAND_OPEN, {});
  });
  const toggleSwitcherBtn = doc.createElement("button");
  toggleSwitcherBtn.type = "button";
  toggleSwitcherBtn.className = "ekdp-p-btn ekdp-p-btn-sm ekdp-p-btn-ghost";
  toggleSwitcherBtn.setAttribute("data-ekdp-tweaks-toggle-switcher", "1");
  toggleSwitcherBtn.textContent = "显示/隐藏悬浮换肤钮";
  toggleSwitcherBtn.hidden = !ctx?.commands?.invoke;
  toggleSwitcherBtn.addEventListener("click", () => {
    void ctx?.commands?.invoke?.(COMMAND_TOGGLE_SWITCHER, {});
  });
  studioBar.append(activeSkinBadge, openStudioBtn, toggleSwitcherBtn);
  root.append(head, studioBar, summaryCode, noticesEl, compare, surfaceBox, footer);
  element.append(root);
  let currentScheme = "light";
  const applyTheme = (theme) => {
    currentScheme = theme?.scheme === "dark" ? "dark" : "light";
    root.dataset.ekdpScheme = currentScheme;
    root.dataset.colorScheme = currentScheme;
  };
  applyTheme(ctx?.ui?.theme?.());
  let disposed = false;
  let changed = false;
  let savedConfig = { ...DEFAULT_CONFIG };
  let lastValidCustomHex = "";
  let submitCheckTimer = null;
  let submitSyncSeq = 0;
  let pendingSubmitExpected = null;
  const seenEvents = typeof WeakSet === "function" ? /* @__PURE__ */ new WeakSet() : null;
  function cancelSubmitSync() {
    submitSyncSeq += 1;
    pendingSubmitExpected = null;
    if (submitCheckTimer) {
      clearTimeout(submitCheckTimer);
      submitCheckTimer = null;
    }
  }
  function restoreFormControlsToSaved() {
    for (const [key, binding] of probe.bound) {
      if (Object.prototype.hasOwnProperty.call(savedConfig, key)) {
        writeControlValue(binding, savedConfig[key]);
      }
    }
  }
  function makeNotice(tone, attrName, attrVal, message, actionBtn) {
    const banner = doc.createElement("div");
    banner.className = "ekdp-p-banner ekdp-tweaks-preview__notice";
    banner.setAttribute("data-tone", tone);
    if (attrName) banner.setAttribute(attrName, attrVal);
    if (actionBtn) {
      const text = doc.createElement("span");
      text.textContent = message;
      banner.append(text, actionBtn);
    } else {
      banner.textContent = message;
    }
    return banner;
  }
  function resetAccentToDefault() {
    const presetBinding = probe.bound.get("accentPreset");
    const hexBinding = probe.bound.get("customAccentHex");
    if (presetBinding?.input) {
      presetBinding.input.value = "default";
    }
    if (hexBinding?.input) {
      hexBinding.input.value = "";
      hexBinding.input.setAttribute?.("value", "");
    }
    lastValidCustomHex = "";
    changed = true;
    renderCurrent(true);
  }
  function discardPreview() {
    cancelSubmitSync();
    changed = false;
    restoreFormControlsToSaved();
    globalThis.dispatchEvent?.(new CustomEvent(UPDATED_EVENT, { detail: { owner } }));
    renderFromConfig(savedConfig, {
      hexInspection: { status: "empty", valid: false, normalized: "", reason: "" },
      usedFallbackHex: false
    });
  }
  function collectDraftValues() {
    const values = { ...savedConfig };
    for (const [key, binding] of probe.bound) {
      const val = readControlValue(binding, key);
      if (val !== void 0) values[key] = val;
    }
    return values;
  }
  function renderNotices(evaluation, surface) {
    noticesEl.replaceChildren();
    if (probe.support === "degraded") {
      noticesEl.append(
        makeNotice(
          "warning",
          "data-ekdp-tweaks-form-degraded",
          "full",
          "未检测到宿主设置表单结构，已停止实时表单预览并保留当前已生效配置；如需恢复官方默认，可在表单恢复后点击「恢复默认」或停用本插件。"
        )
      );
    } else if (probe.support === "partial") {
      noticesEl.append(
        makeNotice(
          "warning",
          "data-ekdp-tweaks-form-degraded",
          "partial",
          `当前宿主表单缺少 ${probe.missing.length} 项字段入口，缺失字段已停止 DOM 预览并保留已保存生效值（不影响现有外观）。`
        )
      );
    }
    const { config, hexInspection, usedFallbackHex, densityPlan } = evaluation;
    if (hexInspection.status === "invalid") {
      const resetBtn = doc.createElement("button");
      resetBtn.type = "button";
      resetBtn.className = "ekdp-p-btn ekdp-p-btn-sm";
      resetBtn.setAttribute("data-ekdp-tweaks-reset-accent", "true");
      resetBtn.textContent = "一键重置为默认色";
      resetBtn.addEventListener("click", resetAccentToDefault);
      const fallbackNote = usedFallbackHex ? `已保留上次有效自定义色（${config.customAccentHex}），不会变白。` : "当前继续沿用官方默认强调色。";
      noticesEl.append(
        makeNotice(
          "danger",
          "data-ekdp-tweaks-hex-error",
          "true",
          `自定义颜色「${hexInspection.raw || ""}」无效：${hexInspection.reason}。${fallbackNote}`,
          resetBtn
        )
      );
    } else if (config.accentPreset === "custom" && hexInspection.status === "empty" && !config.customAccentHex) {
      noticesEl.append(
        makeNotice(
          "info",
          "data-ekdp-tweaks-hex-hint",
          "true",
          "已选择「自定义颜色」，请填入 6 位颜色代码（如 #1783ff）；未填写前沿用官方默认色。"
        )
      );
    }
    if (densityPlan.overriddenLegacyCompact) {
      noticesEl.append(
        makeNotice(
          "info",
          "data-ekdp-tweaks-density-notice",
          "true",
          "当前以「对话间距：舒展」为准（gap 18px），已自动忽略旧开关「紧凑排版」，不会互相覆盖。"
        )
      );
    }
    if (surface.monitorSidebarTidyActive) {
      noticesEl.append(
        makeNotice(
          "warning",
          "data-ekdp-tweaks-monitor-notice",
          "true",
          "Monitor 状态监控当前也开启了侧栏整理，关闭此处后仍会保持精简，如需完全恢复请同时关闭 Monitor 开关。"
        )
      );
    }
  }
  function renderSurfaceSupport(surface, config) {
    surfaceBox.replaceChildren();
    const label = doc.createElement("small");
    label.className = "ekdp-p-muted";
    label.textContent = "当前页面命中：";
    surfaceBox.append(
      label,
      createSurfaceBadge(doc, "对话区", surface.widescreenSupported),
      createSurfaceBadge(doc, "输入框", surface.composer),
      createSurfaceBadge(doc, "左侧栏", surface.sidebarTidySupported)
    );
    const missingNotes = [];
    if (!surface.hostDomObserverReady && surface.missingReasons.hostDomObserver) {
      missingNotes.push(surface.missingReasons.hostDomObserver);
    }
    if (config.widescreen && !surface.widescreenSupported && surface.missingReasons.widescreen) {
      missingNotes.push(surface.missingReasons.widescreen);
    }
    if (config.sidebarTidy && !surface.sidebarTidyServiceReady && surface.missingReasons.sidebarTidyService) {
      missingNotes.push(surface.missingReasons.sidebarTidyService);
    }
    if (config.sidebarTidy && !surface.sidebarTidySupported && surface.missingReasons.sidebarTidy) {
      missingNotes.push(surface.missingReasons.sidebarTidy);
    }
    if (missingNotes.length > 0) {
      const note = doc.createElement("small");
      note.className = "ekdp-p-muted";
      note.setAttribute("data-ekdp-tweaks-surface-note", "1");
      note.textContent = missingNotes.join("；");
      surfaceBox.append(note);
    }
  }
  function renderFromConfig(rawInput, overrideMeta = null) {
    const evaluation = overrideMeta ? {
      ...evaluateConfigInput(rawInput, { lastValidCustomHex }),
      hexInspection: overrideMeta.hexInspection,
      usedFallbackHex: overrideMeta.usedFallbackHex
    } : evaluateConfigInput(rawInput, { lastValidCustomHex });
    const { config, hexInspection, densityPlan, palette } = evaluation;
    if (hexInspection.valid) {
      lastValidCustomHex = hexInspection.normalized;
    } else if (sanitizeHex(config.customAccentHex)) {
      lastValidCustomHex = sanitizeHex(config.customAccentHex);
    }
    const activeTokens = palette ? currentScheme === "dark" ? palette.dark : palette.light : null;
    const widthDesc = config.widescreen ? `宽屏 ${config.chatMaxWidth}px` : "默认宽度";
    const cornerDesc = config.cornerStyle === "soft" ? "柔和圆角 18px" : config.cornerStyle === "square" ? "利落圆角 4px" : "默认圆角";
    summaryCode.textContent = `正文 ${config.bodyFontScale}% · 代码 ${config.subtleCodeFontScale}% · ${densityPlan.label} · ${widthDesc} · ${cornerDesc}`;
    summaryCode.style.fontSize = `${config.bodyFontScale}%`;
    summaryCode.style.color = activeTokens ? activeTokens.ink : "";
    const bodyFactor = config.bodyFontScale / 100;
    const codeFactor = config.bodyFontScale * config.subtleCodeFontScale / 1e4;
    const sampleGap = densityPlan.effective === "airy" ? "14px" : densityPlan.effective === "compact" ? "4px" : "8px";
    const sampleLineHeight = densityPlan.lineHeight || "1.55";
    const sampleRadius = config.cornerStyle === "soft" ? "18px" : config.cornerStyle === "square" ? "4px" : "8px";
    activePane.badge.textContent = `${config.bodyFontScale}% · ${densityPlan.label}`;
    activePane.sample.style.gap = sampleGap;
    activePane.heading.style.fontSize = `${Math.round(14 * bodyFactor * 1.18)}px`;
    activePane.paragraph.style.fontSize = `${Math.round(14 * bodyFactor)}px`;
    activePane.paragraph.style.lineHeight = sampleLineHeight;
    activePane.inlineCode.style.fontSize = `${(0.88 * (config.subtleCodeFontScale / 100)).toFixed(2)}em`;
    activePane.table.style.fontSize = `${Math.round(14 * bodyFactor * 0.94)}px`;
    activePane.td2.textContent = widthDesc;
    activePane.pre.style.fontSize = `${Math.round(13 * codeFactor)}px`;
    activePane.pre.style.borderRadius = sampleRadius;
    if (activeTokens) {
      activePane.cta.style.background = activeTokens.accent;
      activePane.cta.style.color = activeTokens.onAccent;
      const adjustedSuffix = activeTokens.contrast.adjusted ? "（已微调明度）" : "";
      activePane.contrastNote.textContent = `对比度 ${activeTokens.contrast.ratio}:1 · ${activeTokens.contrast.passesAA ? "WCAG AA 达标" : "需提高对比"}${adjustedSuffix}`;
    } else {
      activePane.cta.style.background = "var(--ekdp-accent, #1783ff)";
      activePane.cta.style.color = "#ffffff";
      activePane.contrastNote.textContent = "跟随官方默认色";
    }
    const isPreviewing = probe.support !== "degraded" && changed && !configsEqual(config, savedConfig);
    if (probe.support === "degraded") {
      statusBadge.setAttribute("data-ekdp-tweaks-status", "degraded");
      statusBadge.setAttribute("data-tone", "warning");
      statusBadge.textContent = "仅展示已生效配置";
      discardBtn.hidden = true;
    } else if (isPreviewing) {
      statusBadge.setAttribute("data-ekdp-tweaks-status", "preview");
      statusBadge.setAttribute("data-tone", "info");
      statusBadge.textContent = "正在预览（未保存）";
      discardBtn.hidden = false;
    } else {
      statusBadge.setAttribute("data-ekdp-tweaks-status", "saved");
      statusBadge.setAttribute("data-tone", "success");
      statusBadge.textContent = isDefaultConfig(config) ? "官方默认生效" : "已保存生效";
      discardBtn.hidden = true;
    }
    const surface = detectHostSurfaceSupport(doc);
    renderNotices(evaluation, surface);
    renderSurfaceSupport(surface, config);
    return evaluation;
  }
  function renderCurrent(dispatchDraft) {
    if (disposed) return;
    if (probe.support === "degraded") {
      renderFromConfig(savedConfig);
      return;
    }
    const rawValues = collectDraftValues();
    const evaluation = renderFromConfig(rawValues);
    if (dispatchDraft) {
      globalThis.dispatchEvent?.(new CustomEvent(UPDATED_EVENT, { detail: { owner, config: evaluation.config } }));
    }
  }
  function handleFormSubmitClick(event) {
    if (disposed) return;
    const target = event?.target;
    const submitBtn = target?.closest?.('button[type="submit"], input[type="submit"]') || (target?.matches?.('button[type="submit"], input[type="submit"]') ? target : null);
    if (!submitBtn) return;
    if (event && seenEvents) {
      if (seenEvents.has(event)) return;
      seenEvents.add(event);
    }
    if (event?.eventPhase === 1 && (submitBtn.disabled || submitBtn.getAttribute?.("aria-disabled") === "true")) {
      return;
    }
    handleFormSubmit();
  }
  function handleFormEvent(event) {
    if (disposed) return;
    if (event && seenEvents) {
      if (seenEvents.has(event)) return;
      seenEvents.add(event);
    }
    if (event && event.type === "click") {
      const target = event.target;
      if (target?.closest?.('button[type="submit"], input[type="submit"]')) {
        handleFormSubmit();
        return;
      }
      if (!target?.closest?.('[role="switch"], .ekdp-kit-schema-actions button[type="button"]')) {
        return;
      }
    }
    cancelSubmitSync();
    changed = true;
    renderCurrent(true);
  }
  async function refreshSavedFromStorage(expectedConfig = null) {
    const loaded = await readConfigFromStorage(ctx, { fallbackCustomAccentHex: lastValidCustomHex });
    if (disposed) return false;
    savedConfig = loaded.config;
    if (sanitizeHex(savedConfig.customAccentHex)) {
      lastValidCustomHex = sanitizeHex(savedConfig.customAccentHex);
    }
    const matched = expectedConfig ? configsEqual(savedConfig, expectedConfig) : false;
    if (matched) {
      const currentEval = evaluateConfigInput(collectDraftValues(), { lastValidCustomHex });
      if (configsEqual(currentEval.config, savedConfig)) {
        changed = false;
        globalThis.dispatchEvent?.(new CustomEvent(UPDATED_EVENT, { detail: { owner } }));
      }
    }
    renderCurrent(false);
    return matched;
  }
  function handleFormSubmit() {
    if (disposed) return;
    cancelSubmitSync();
    const seq = submitSyncSeq;
    const expectedConfig = evaluateConfigInput(collectDraftValues(), { lastValidCustomHex }).config;
    pendingSubmitExpected = expectedConfig;
    const runAttempt = (attemptIndex) => {
      if (disposed || seq !== submitSyncSeq) return;
      const delayMs = SUBMIT_SYNC_DELAYS_MS[attemptIndex];
      if (delayMs === void 0) {
        pendingSubmitExpected = null;
        return;
      }
      submitCheckTimer = setTimeout(async () => {
        submitCheckTimer = null;
        if (disposed || seq !== submitSyncSeq) return;
        const matched = await refreshSavedFromStorage(expectedConfig);
        if (disposed || seq !== submitSyncSeq) return;
        if (matched) {
          pendingSubmitExpected = null;
          return;
        }
        runAttempt(attemptIndex + 1);
      }, delayMs);
    };
    runAttempt(0);
  }
  function handleWindowStorage(event) {
    if (disposed || !isRelevantStorageEvent(event)) return;
    if (!pendingSubmitExpected && changed) return;
    const expected = pendingSubmitExpected;
    const seq = submitSyncSeq;
    void refreshSavedFromStorage(expected).then((matched) => {
      if (matched && seq === submitSyncSeq) {
        cancelSubmitSync();
      }
    });
  }
  const themeSub = ctx?.ui?.onThemeChange?.((theme) => {
    applyTheme(theme);
    renderCurrent(false);
  });
  function syncSwitcherBtn(mode) {
    toggleSwitcherBtn.textContent = mode === "hidden" ? "恢复悬浮换肤钮" : "隐藏悬浮换肤钮";
  }
  function onSkinStateChanged(event) {
    if (disposed) return;
    const name = event?.detail?.skinName;
    if (name) {
      activeSkinBadge.textContent = `当前皮肤：${name}`;
    }
    if (typeof event?.detail?.quickSwitcherMode === "string") {
      syncSwitcherBtn(event.detail.quickSwitcherMode);
    }
  }
  discardBtn.addEventListener("click", discardPreview);
  globalThis.addEventListener?.("storage", handleWindowStorage);
  globalThis.addEventListener?.(SKIN_STATE_EVENT, onSkinStateChanged);
  const formEvents = ["input", "change", "click"];
  const controlListeners = [];
  if (form && probe.support !== "degraded") {
    form.addEventListener("click", handleFormSubmitClick, true);
    for (const ev of formEvents) form.addEventListener(ev, handleFormEvent);
    form.addEventListener("submit", handleFormSubmit);
    const submitBtns = typeof form.querySelectorAll === "function" ? form.querySelectorAll('button[type="submit"], input[type="submit"]') : [];
    for (const btn of submitBtns) {
      if (!btn || typeof btn.addEventListener !== "function") continue;
      btn.addEventListener("click", handleFormSubmitClick);
      controlListeners.push({ target: btn, ev: "click", fn: handleFormSubmitClick });
    }
    for (const [, binding] of probe.bound) {
      const target = binding.input || binding.toggle;
      if (!target || typeof target.addEventListener !== "function") continue;
      for (const ev of ["input", "change"]) {
        target.addEventListener(ev, handleFormEvent);
        controlListeners.push({ target, ev, fn: handleFormEvent });
      }
    }
  }
  renderCurrent(false);
  if (ctx?.storage?.get) {
    void Promise.all([
      readConfigFromStorage(ctx),
      readSkinStateFromStorage(ctx)
    ]).then(([loaded, skinState]) => {
      if (disposed) return;
      savedConfig = loaded.config;
      if (sanitizeHex(savedConfig.customAccentHex)) {
        lastValidCustomHex = sanitizeHex(savedConfig.customAccentHex);
      }
      const activeSkin = findSkinById(skinState.activeSkinId, skinState.customSkins);
      activeSkinBadge.textContent = `当前皮肤：${activeSkin.name}`;
      syncSwitcherBtn(skinState.preferences?.quickSwitcherMode);
      renderCurrent(false);
    });
  }
  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    cancelSubmitSync();
    globalThis.removeEventListener?.("storage", handleWindowStorage);
    globalThis.removeEventListener?.(SKIN_STATE_EVENT, onSkinStateChanged);
    discardBtn.removeEventListener("click", discardPreview);
    if (form && probe.support !== "degraded") {
      form.removeEventListener("click", handleFormSubmitClick, true);
      for (const ev of formEvents) form.removeEventListener(ev, handleFormEvent);
      form.removeEventListener("submit", handleFormSubmit);
      for (const { target, ev, fn } of controlListeners) {
        target.removeEventListener?.(ev, fn);
      }
    }
    themeSub?.dispose?.();
    root.remove();
    if (changed) {
      globalThis.dispatchEvent?.(new CustomEvent(UPDATED_EVENT, { detail: { owner } }));
    }
  };
  ctx?.onDispose?.(cleanup);
  return cleanup;
}
export {
  ACCENT_PRESETS,
  ANTI_LOCKOUT_CSS,
  BUILTIN_SKINS,
  BUILTIN_SKIN_MAP,
  CODEX_THEME_PREFIX,
  COMMAND_CYCLE,
  COMMAND_OPEN,
  COMMAND_RESET,
  COMMAND_TOGGLE_SWITCHER,
  COMPOSER_EFFECT_ATTR,
  CONFIG_KEYS,
  DEFAULT_CONFIG,
  DEFAULT_PREFERENCES,
  HEX_COLOR_RE,
  MAX_CUSTOM_CSS_BYTES,
  MONITOR_SIDEBAR_TIDY_CLASS,
  MOOD_PALETTE_PRESETS,
  OFFICIAL_SKIN_ID,
  SHOWCASE_SKIN_PRESETS,
  SIDEBAR_TIDY_OWNERS_ATTR,
  SIMPLE_SKIN_PRESETS,
  SKIN_ACTIVE_ATTR,
  SKIN_EFFECTIVE_SCHEME_ATTR,
  SKIN_FORMAT,
  SKIN_HOT_VAR_NAMES,
  SKIN_ID_ATTR,
  SKIN_PACK_KEY_PREFIX,
  SKIN_PART_ATTR,
  SKIN_REGION_ATTR,
  SKIN_ROUTE_ATTR,
  SKIN_SCHEMA_VERSION,
  SKIN_SHARE_PREFIX,
  SKIN_STATE_EVENT,
  SKIN_STATE_KEY,
  SKIN_WALLPAPER_ATTR,
  STYLE_ATTR,
  STYLE_ATTR_VALUE,
  UPDATED_EVENT,
  WCAG_AA_NORMAL,
  activateTweaks as activate,
  applySkinHotVars,
  buildAccentCss,
  buildAiSkinPromptTemplate,
  buildComposerEffectCss,
  buildCompositeStylesheet,
  buildCornerCss,
  buildCustomPalette,
  buildDensityCss,
  buildProceduralBackdropCss,
  buildSkinFromExtractedColors,
  buildSkinStylesheet,
  buildStylesheet,
  buildTypographyCss,
  buildWidescreenCss,
  buildZipArchive,
  clearSemanticAnchors,
  clearSkinHotVars,
  clearSkinStylesheetCache,
  clearStylesheetCache,
  cloneSkin,
  computeSkinHotVars,
  configsEqual,
  contrastRatio,
  crc32,
  createHostStyleManager,
  decodeSkinShareCode,
  derivePaletteFromSeeds,
  detectHostScheme,
  detectHostSurfaceSupport,
  detectMonitorSidebarTidy,
  encodeSkinShareCode,
  ensureAccessibleAccent,
  ensureAccessibleForForeground,
  ensureAccessibleInk,
  evaluateConfigInput,
  extractPaletteFromPixels,
  findSkinById,
  getAnchorProbeStats,
  getSkinStylesheetCacheStats,
  hasActiveWallpaper,
  hexToRgba,
  inspectHexInput,
  isDefaultConfig,
  isLightColor,
  isNormalizedSkin,
  isRelevantStorageEvent,
  mixHex,
  normalizeConfig,
  normalizePreferences,
  normalizeSkin,
  notifyHostThemeSync,
  parseBase16Theme,
  parseBase24Theme,
  parseCodexThemeString,
  parseVsCodeThemeJson,
  pickAccessibleForeground,
  readConfigFromStorage,
  readSidebarTidyOwners,
  readSkinStateFromStorage,
  relativeLuminance,
  renderTweaksSettings as renderSettings,
  resetAnchorProbeStats,
  resolveAccentPalette,
  resolveDensityPlan,
  sanitizeCustomCss,
  sanitizeHex,
  sanitizeSkinId,
  serializeSkinForExport,
  shiftHexLightness,
  syncSemanticAnchors,
  syncSkinRootAttributes
};

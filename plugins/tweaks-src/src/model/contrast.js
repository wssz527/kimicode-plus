export const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
export const WCAG_AA_NORMAL = 4.5;
export const LIGHT_FOREGROUND = "#ffffff";
export const DARK_FOREGROUND = "#111827";
export const LIGHT_SURFACE_HEX = "#ffffff";
export const DARK_SURFACE_HEX = "#18181b";

const MAX_CACHE = 512;
const lumCache = new Map();
const accentCache = new Map();

function cacheSet(map, key, val) {
  if (map.size >= MAX_CACHE) {
    map.delete(map.keys().next().value);
  }
  map.set(key, val);
  return val;
}

export function sanitizeHex(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed.toLowerCase() : "";
}

export function inspectHexInput(raw) {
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

export function parseHexRgb(hex) {
  const clean = sanitizeHex(hex);
  if (!clean) return null;
  const n = Number.parseInt(clean.slice(1), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function rgbToHex(r, g, b) {
  const clamp = (v) => Math.min(255, Math.max(0, Math.round(v))).toString(16).padStart(2, "0");
  return `#${clamp(r)}${clamp(g)}${clamp(b)}`;
}

export function rgbToHsl(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === rn
    ? (gn - bn) / d + (gn < bn ? 6 : 0)
    : (max === gn ? (bn - rn) / d + 2 : (rn - gn) / d + 4);
  return { h: h * 60, s, l };
}

export function hslToRgb(h, s, l) {
  const hn = ((h % 360) + 360) % 360;
  const sn = Math.min(1, Math.max(0, s));
  const ln = Math.min(1, Math.max(0, l));
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = ln - c / 2;
  let rn = 0, gn = 0, bn = 0;
  if (hn < 60) { rn = c; gn = x; }
  else if (hn < 120) { rn = x; gn = c; }
  else if (hn < 180) { gn = c; bn = x; }
  else if (hn < 240) { gn = x; bn = c; }
  else if (hn < 300) { rn = x; bn = c; }
  else { rn = c; bn = x; }
  return {
    r: Math.round((rn + m) * 255),
    g: Math.round((gn + m) * 255),
    b: Math.round((bn + m) * 255),
  };
}

// Precomputed sRGB linearization lookup table for O(1) luminance calculation
const LINEAR_LUT = (() => {
  const lut = new Float64Array(256);
  for (let i = 0; i < 256; i += 1) {
    const s = i / 255;
    lut[i] = s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }
  return lut;
})();

export function relativeLuminance(r, g, b) {
  const ri = Math.min(255, Math.max(0, Math.round(r)));
  const gi = Math.min(255, Math.max(0, Math.round(g)));
  const bi = Math.min(255, Math.max(0, Math.round(b)));
  return 0.2126 * LINEAR_LUT[ri] + 0.7152 * LINEAR_LUT[gi] + 0.0722 * LINEAR_LUT[bi];
}

function hexLuminance(hex) {
  const clean = sanitizeHex(hex);
  if (!clean) return -1;
  const hit = lumCache.get(clean);
  if (hit !== undefined) return hit;
  const n = Number.parseInt(clean.slice(1), 16);
  const lum = 0.2126 * LINEAR_LUT[(n >> 16) & 255]
    + 0.7152 * LINEAR_LUT[(n >> 8) & 255]
    + 0.0722 * LINEAR_LUT[n & 255];
  return cacheSet(lumCache, clean, lum);
}

export function contrastRatio(hexA, hexB) {
  const lumA = hexLuminance(hexA);
  const lumB = hexLuminance(hexB);
  if (lumA < 0 || lumB < 0) return 1;
  const lighter = lumA >= lumB ? lumA : lumB;
  const darker = lumA >= lumB ? lumB : lumA;
  return (lighter + 0.05) / (darker + 0.05);
}

export function pickAccessibleForeground(bgHex, candidates = [LIGHT_FOREGROUND, DARK_FOREGROUND], minRatio = WCAG_AA_NORMAL) {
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
    passesAA: bestRatio >= minRatio,
  };
}

export function ensureAccessibleAccent(hex, { minRatio = WCAG_AA_NORMAL, candidates = [LIGHT_FOREGROUND, DARK_FOREGROUND] } = {}) {
  const clean = sanitizeHex(hex);
  if (!clean) return null;
  const isDefaultCall = minRatio === WCAG_AA_NORMAL
    && candidates.length === 2
    && candidates[0] === LIGHT_FOREGROUND
    && candidates[1] === DARK_FOREGROUND;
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
  const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
  const direction = contrastRatio("#000000", cleanAgainst) >= contrastRatio("#ffffff", cleanAgainst) ? -1 : 1;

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

export function ensureAccessibleForForeground(bgHex, fgHex, minRatio = WCAG_AA_NORMAL) {
  return searchLightnessForContrast(bgHex, fgHex, minRatio, { steps: 95, stepSize: 0.01, minL: 0.03, maxL: 0.97 });
}

export function ensureAccessibleInk(hex, surfaceHex, minRatio = WCAG_AA_NORMAL) {
  const clean = sanitizeHex(hex);
  if (!clean) return clean;
  return searchLightnessForContrast(clean, surfaceHex, minRatio, { steps: 68, stepSize: 0.015, minL: 0, maxL: 1 });
}

export function mixHex(hexA, hexB, weightA = 0.5) {
  const a = parseHexRgb(hexA);
  const b = parseHexRgb(hexB);
  if (!a && !b) return "#808080";
  if (!a) return sanitizeHex(hexB) || "#808080";
  if (!b) return sanitizeHex(hexA) || "#808080";
  const w = Math.min(1, Math.max(0, Number.isFinite(weightA) ? weightA : 0.5));
  return rgbToHex(a.r * w + b.r * (1 - w), a.g * w + b.g * (1 - w), a.b * w + b.b * (1 - w));
}

export function hexToRgba(hex, alpha = 1) {
  const rgb = parseHexRgb(hex);
  const a = Math.min(1, Math.max(0, Number.isFinite(alpha) ? alpha : 1));
  if (!rgb) return `rgba(128, 128, 128, ${Number(a.toFixed(3))})`;
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${Number(a.toFixed(3))})`;
}

export function isLightColor(hex) {
  return hexLuminance(hex) >= 0.42;
}

export function shiftHexLightness(hex, deltaL = 0, saturationScale = 1) {
  const rgb = parseHexRgb(hex);
  if (!rgb) return sanitizeHex(hex) || "#808080";
  const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
  const nextL = Math.min(0.98, Math.max(0.03, hsl.l + deltaL));
  const nextS = Math.min(1, Math.max(0, hsl.s * saturationScale));
  const out = hslToRgb(hsl.h, nextS, nextL);
  return rgbToHex(out.r, out.g, out.b);
}

export const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
export const WCAG_AA_NORMAL = 4.5;
export const LIGHT_FOREGROUND = "#ffffff";
export const DARK_FOREGROUND = "#111827";
export const LIGHT_SURFACE_HEX = "#ffffff";
export const DARK_SURFACE_HEX = "#18181b";

export function sanitizeHex(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed.toLowerCase() : "";
}

export function inspectHexInput(raw) {
  if (raw == null) {
    return { status: "empty", valid: false, normalized: "", reason: "" };
  }
  const trimmed = String(raw).trim();
  if (!trimmed) {
    return { status: "empty", valid: false, normalized: "", reason: "" };
  }
  if (HEX_COLOR_RE.test(trimmed)) {
    return { status: "valid", valid: true, normalized: trimmed.toLowerCase(), reason: "" };
  }
  let reason = "请输入 # 开头的 6 位十六进制颜色代码（如 #1783ff）";
  if (!trimmed.startsWith("#")) {
    reason = "颜色代码需以 # 开头，例如 #1783ff";
  } else if (trimmed.length < 7) {
    reason = "颜色代码尚未输入完整，需要 # 加 6 位十六进制字符（如 #1783ff）";
  } else if (trimmed.length > 7) {
    reason = "颜色代码过长，请填写 # 加 6 位十六进制字符（如 #1783ff）";
  } else {
    reason = "颜色代码包含无效字符，仅支持 0-9 与 a-f（如 #1783ff）";
  }
  return { status: "invalid", valid: false, normalized: "", raw: trimmed, reason };
}

export function parseHexRgb(hex) {
  const clean = sanitizeHex(hex);
  if (!clean) return null;
  const r = Number.parseInt(clean.slice(1, 3), 16);
  const g = Number.parseInt(clean.slice(3, 5), 16);
  const b = Number.parseInt(clean.slice(5, 7), 16);
  if (!Number.isInteger(r) || !Number.isInteger(g) || !Number.isInteger(b)) return null;
  return { r, g, b };
}

export function rgbToHex(r, g, b) {
  const toByte = (v) => Math.min(255, Math.max(0, Math.round(v))).toString(16).padStart(2, "0");
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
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
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: h * 60, s, l };
}

export function hslToRgb(h, s, l) {
  const hn = ((h % 360) + 360) % 360;
  const sn = Math.min(1, Math.max(0, s));
  const ln = Math.min(1, Math.max(0, l));
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = ln - c / 2;
  let rn = 0;
  let gn = 0;
  let bn = 0;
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
    b: Math.round((bn + m) * 255),
  };
}

export function relativeLuminance(r, g, b) {
  const linear = (channel) => {
    const s = Math.min(255, Math.max(0, channel)) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

export function contrastRatio(hexA, hexB) {
  const a = parseHexRgb(hexA);
  const b = parseHexRgb(hexB);
  if (!a || !b) return 1;
  const lumA = relativeLuminance(a.r, a.g, a.b);
  const lumB = relativeLuminance(b.r, b.g, b.b);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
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
  const direct = pickAccessibleForeground(clean, candidates, minRatio);
  if (direct.passesAA) {
    return {
      accent: clean,
      onAccent: direct.color,
      ratio: direct.ratio,
      passesAA: true,
      adjusted: false,
    };
  }

  const rgb = parseHexRgb(clean);
  const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
  let best = {
    accent: clean,
    onAccent: direct.color,
    ratio: direct.ratio,
    passesAA: false,
    adjusted: false,
  };

  for (let step = 1; step <= 45; step += 1) {
    const delta = step * 0.015;
    for (const nextL of [Math.max(0.05, hsl.l - delta), Math.min(0.95, hsl.l + delta)]) {
      const nextRgb = hslToRgb(hsl.h, hsl.s, nextL);
      const nextHex = rgbToHex(nextRgb.r, nextRgb.g, nextRgb.b);
      const pick = pickAccessibleForeground(nextHex, candidates, minRatio);
      if (pick.passesAA) {
        return {
          accent: nextHex,
          onAccent: pick.color,
          ratio: pick.ratio,
          passesAA: true,
          adjusted: nextHex !== clean,
        };
      }
      if (pick.ratio > best.ratio) {
        best = {
          accent: nextHex,
          onAccent: pick.color,
          ratio: pick.ratio,
          passesAA: false,
          adjusted: nextHex !== clean,
        };
      }
    }
  }
  return best;
}

export function ensureAccessibleForForeground(bgHex, fgHex, minRatio = WCAG_AA_NORMAL) {
  const cleanBg = sanitizeHex(bgHex);
  const cleanFg = sanitizeHex(fgHex);
  if (!cleanBg || !cleanFg) return cleanBg || bgHex;
  if (contrastRatio(cleanBg, cleanFg) >= minRatio) return cleanBg;
  const bgRgb = parseHexRgb(cleanBg);
  const fgRgb = parseHexRgb(cleanFg);
  if (!bgRgb || !fgRgb) return cleanBg;
  const hsl = rgbToHsl(bgRgb.r, bgRgb.g, bgRgb.b);
  const fgLum = relativeLuminance(fgRgb.r, fgRgb.g, fgRgb.b);
  const direction = fgLum > 0.5 ? -1 : 1;

  let bestHex = cleanBg;
  let bestRatio = contrastRatio(cleanBg, cleanFg);
  for (let step = 1; step <= 95; step += 1) {
    const nextL = Math.min(0.97, Math.max(0.03, hsl.l + direction * step * 0.01));
    const nextRgb = hslToRgb(hsl.h, hsl.s, nextL);
    const nextHex = rgbToHex(nextRgb.r, nextRgb.g, nextRgb.b);
    const ratio = contrastRatio(nextHex, cleanFg);
    if (ratio >= minRatio) return nextHex;
    if (ratio > bestRatio) {
      bestRatio = ratio;
      bestHex = nextHex;
    }
  }
  return bestHex;
}

export function ensureAccessibleInk(hex, surfaceHex, minRatio = WCAG_AA_NORMAL) {
  const clean = sanitizeHex(hex);
  if (!clean) return clean;
  if (contrastRatio(clean, surfaceHex) >= minRatio) return clean;
  const rgb = parseHexRgb(clean);
  const surfaceRgb = parseHexRgb(surfaceHex);
  if (!rgb || !surfaceRgb) return clean;
  const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
  const surfaceLum = relativeLuminance(surfaceRgb.r, surfaceRgb.g, surfaceRgb.b);
  const direction = surfaceLum > 0.5 ? -1 : 1;

  let bestHex = clean;
  let bestRatio = contrastRatio(clean, surfaceHex);
  for (let step = 1; step <= 60; step += 1) {
    const nextL = Math.min(0.94, Math.max(0.08, hsl.l + direction * step * 0.015));
    const nextRgb = hslToRgb(hsl.h, hsl.s, nextL);
    const nextHex = rgbToHex(nextRgb.r, nextRgb.g, nextRgb.b);
    const ratio = contrastRatio(nextHex, surfaceHex);
    if (ratio >= minRatio) return nextHex;
    if (ratio > bestRatio) {
      bestRatio = ratio;
      bestHex = nextHex;
    }
  }
  return bestHex;
}

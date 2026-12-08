/* 由 plugins/tweaks-src/build/bundle.mjs 生成 */

// plugins/tweaks-src/src/model/contrast.js
var HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
var WCAG_AA_NORMAL = 4.5;
var LIGHT_FOREGROUND = "#ffffff";
var DARK_FOREGROUND = "#111827";
var LIGHT_SURFACE_HEX = "#ffffff";
var DARK_SURFACE_HEX = "#18181b";
function sanitizeHex(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed.toLowerCase() : "";
}
function inspectHexInput(raw) {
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
function parseHexRgb(hex) {
  const clean = sanitizeHex(hex);
  if (!clean) return null;
  const r = Number.parseInt(clean.slice(1, 3), 16);
  const g = Number.parseInt(clean.slice(3, 5), 16);
  const b = Number.parseInt(clean.slice(5, 7), 16);
  if (!Number.isInteger(r) || !Number.isInteger(g) || !Number.isInteger(b)) return null;
  return { r, g, b };
}
function rgbToHex(r, g, b) {
  const toByte = (v) => Math.min(255, Math.max(0, Math.round(v))).toString(16).padStart(2, "0");
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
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
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: h * 60, s, l };
}
function hslToRgb(h, s, l) {
  const hn = (h % 360 + 360) % 360;
  const sn = Math.min(1, Math.max(0, s));
  const ln = Math.min(1, Math.max(0, l));
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(hn / 60 % 2 - 1));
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
    b: Math.round((bn + m) * 255)
  };
}
function relativeLuminance(r, g, b) {
  const linear = (channel) => {
    const s = Math.min(255, Math.max(0, channel)) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}
function contrastRatio(hexA, hexB) {
  const a = parseHexRgb(hexA);
  const b = parseHexRgb(hexB);
  if (!a || !b) return 1;
  const lumA = relativeLuminance(a.r, a.g, a.b);
  const lumB = relativeLuminance(b.r, b.g, b.b);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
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
  const direct = pickAccessibleForeground(clean, candidates, minRatio);
  if (direct.passesAA) {
    return {
      accent: clean,
      onAccent: direct.color,
      ratio: direct.ratio,
      passesAA: true,
      adjusted: false
    };
  }
  const rgb = parseHexRgb(clean);
  const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
  let best = {
    accent: clean,
    onAccent: direct.color,
    ratio: direct.ratio,
    passesAA: false,
    adjusted: false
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
          adjusted: nextHex !== clean
        };
      }
      if (pick.ratio > best.ratio) {
        best = {
          accent: nextHex,
          onAccent: pick.color,
          ratio: pick.ratio,
          passesAA: false,
          adjusted: nextHex !== clean
        };
      }
    }
  }
  return best;
}
function ensureAccessibleForForeground(bgHex, fgHex, minRatio = WCAG_AA_NORMAL) {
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
function ensureAccessibleInk(hex, surfaceHex, minRatio = WCAG_AA_NORMAL) {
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

// plugins/tweaks-src/src/model/palette.js
var RAW_PRESETS = Object.freeze({
  glacier: Object.freeze({
    label: "冰川蓝",
    light: Object.freeze({
      accent: "#1783ff",
      hover: "#0870e8",
      ink: "#0767d5",
      softAlpha: 0.12,
      lineAlpha: 0.34
    }),
    dark: Object.freeze({
      accent: "#1a88ff",
      hover: "#459fff",
      ink: "#76b6ff",
      softAlpha: 0.16,
      lineAlpha: 0.42
    })
  }),
  emerald: Object.freeze({
    label: "翡翠绿",
    light: Object.freeze({
      accent: "#0f9d76",
      hover: "#0c8564",
      ink: "#0a7356",
      softAlpha: 0.12,
      lineAlpha: 0.34
    }),
    dark: Object.freeze({
      accent: "#16a87f",
      hover: "#24be93",
      ink: "#5cd6b0",
      softAlpha: 0.16,
      lineAlpha: 0.42
    })
  }),
  amber: Object.freeze({
    label: "琥珀橙",
    light: Object.freeze({
      accent: "#d97706",
      hover: "#b45309",
      ink: "#b45309",
      softAlpha: 0.12,
      lineAlpha: 0.34
    }),
    dark: Object.freeze({
      accent: "#e58a17",
      hover: "#f59e0b",
      ink: "#fbbf24",
      softAlpha: 0.16,
      lineAlpha: 0.42
    })
  }),
  coral: Object.freeze({
    label: "珊瑚红",
    light: Object.freeze({
      accent: "#e11d48",
      hover: "#be123c",
      ink: "#be123c",
      softAlpha: 0.11,
      lineAlpha: 0.34
    }),
    dark: Object.freeze({
      accent: "#f43f5e",
      hover: "#fb7185",
      ink: "#fda4af",
      softAlpha: 0.16,
      lineAlpha: 0.42
    })
  }),
  teal: Object.freeze({
    label: "石墨青",
    light: Object.freeze({
      accent: "#0891b2",
      hover: "#0e7490",
      ink: "#0e7490",
      softAlpha: 0.12,
      lineAlpha: 0.34
    }),
    dark: Object.freeze({
      accent: "#0ea5c6",
      hover: "#22b8da",
      ink: "#67e8f9",
      softAlpha: 0.16,
      lineAlpha: 0.42
    })
  })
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
function buildCustomPalette(hex) {
  const clean = sanitizeHex(hex);
  const base = parseHexRgb(clean);
  if (!base) return null;
  const hsl = rgbToHsl(base.r, base.g, base.b);
  const lightHoverRgb = hslToRgb(hsl.h, hsl.s, Math.max(0.16, hsl.l - 0.08));
  const lightInkRgb = hslToRgb(hsl.h, Math.min(1, hsl.s + 0.04), Math.min(hsl.l, 0.42));
  const darkAccentL = Math.min(0.62, Math.max(0.48, hsl.l + (hsl.l < 0.45 ? 0.14 : 0.04)));
  const darkAccentRgb = hslToRgb(hsl.h, Math.min(1, hsl.s + 0.04), darkAccentL);
  const darkHoverRgb = hslToRgb(hsl.h, Math.min(1, hsl.s + 0.04), Math.min(0.72, darkAccentL + 0.08));
  const darkInkRgb = hslToRgb(hsl.h, Math.min(1, hsl.s + 0.05), Math.max(0.7, darkAccentL + 0.16));
  return {
    id: "custom",
    label: `自定义 (${clean})`,
    sourceHex: clean,
    light: finalizeThemeTokens(
      {
        accent: clean,
        hover: rgbToHex(lightHoverRgb.r, lightHoverRgb.g, lightHoverRgb.b),
        ink: rgbToHex(lightInkRgb.r, lightInkRgb.g, lightInkRgb.b),
        softAlpha: 0.12,
        lineAlpha: 0.34
      },
      "light"
    ),
    dark: finalizeThemeTokens(
      {
        accent: rgbToHex(darkAccentRgb.r, darkAccentRgb.g, darkAccentRgb.b),
        hover: rgbToHex(darkHoverRgb.r, darkHoverRgb.g, darkHoverRgb.b),
        ink: rgbToHex(darkInkRgb.r, darkInkRgb.g, darkInkRgb.b),
        softAlpha: 0.16,
        lineAlpha: 0.42
      },
      "dark"
    )
  };
}
function resolveAccentPalette(config) {
  if (!config || config.accentPreset === "default") return null;
  if (config.accentPreset === "custom") {
    return buildCustomPalette(config.customAccentHex);
  }
  if (Object.prototype.hasOwnProperty.call(ACCENT_PRESETS, config.accentPreset)) {
    return ACCENT_PRESETS[config.accentPreset];
  }
  return null;
}

// plugins/tweaks-src/src/styles/density.css
var density_default = "html:root :is(.chat-main, .chat) :is(.u-turn, .a-msg) {\n  padding-top: var(--ekdp-tweaks-turn-py);\n  padding-bottom: var(--ekdp-tweaks-turn-py);\n  line-height: var(--ekdp-tweaks-line-height);\n}\nhtml:root :is(.chat-main, .chat) :is(.a-msg, .u-turn) :is(p, ul, ol, blockquote, pre, table) {\n  margin-top: var(--ekdp-tweaks-block-my);\n  margin-bottom: var(--ekdp-tweaks-block-my);\n}\nhtml:root :is(.chat-main, .chat) :is(.a-msg, .u-turn) li + li {\n  margin-top: var(--ekdp-tweaks-list-gap);\n}\nhtml:root :is(.chat-main, .chat) .think {\n  margin-top: var(--ekdp-tweaks-think-my);\n  margin-bottom: var(--ekdp-tweaks-think-my);\n}\nhtml:root :is(.chat-main, .chat) :is(.composer, .composer-wrap) {\n  padding-top: var(--ekdp-tweaks-composer-pt);\n  padding-bottom: var(--ekdp-tweaks-composer-pb);\n}\n";

// plugins/tweaks-src/src/styles/sidebar.css
var sidebar_default = "html.ekdp-tweaks-sidebar-tidy:not(.ksb-sidebar-tidy) aside.side .ch {\n  position: relative;\n  height: 0;\n  min-height: 0;\n  padding: 0;\n  overflow: visible;\n}\nhtml.ekdp-tweaks-sidebar-tidy:not(.ksb-sidebar-tidy) aside.side .ch-brand {\n  display: none;\n}\nhtml.ekdp-tweaks-sidebar-tidy:not(.ksb-sidebar-tidy) aside.side .ch-collapse {\n  position: absolute;\n  top: 12px;\n  right: 12px;\n  z-index: 2;\n  pointer-events: auto;\n  -webkit-app-region: no-drag;\n}\nhtml.ekdp-tweaks-sidebar-tidy:not(.ksb-sidebar-tidy) aside.side .rc-dev {\n  height: 26px;\n  margin: 12px 46px 0 0;\n  padding: 0 0 0 8px;\n}\nhtml.ekdp-tweaks-sidebar-tidy:not(.ksb-sidebar-tidy) aside.side .rc-dev-trigger {\n  height: 26px;\n  padding: 4px 8px;\n}\nhtml.ekdp-tweaks-sidebar-tidy:not(.ksb-sidebar-tidy) aside.side .btn-wrap,\nhtml.ekdp-tweaks-sidebar-tidy:not(.ksb-sidebar-tidy) aside.side .sidebar-actions {\n  margin-top: 8px;\n}\nhtml.ekdp-tweaks-sidebar-tidy:not(.ksb-sidebar-tidy) aside.side:has(.ch .ch-collapse):not(:has(.rc-dev)) .btn-wrap,\nhtml.ekdp-tweaks-sidebar-tidy:not(.ksb-sidebar-tidy) aside.side:has(.ch .ch-collapse):not(:has(.rc-dev)) .sidebar-actions {\n  margin-top: 10px;\n  margin-right: 44px;\n}\nhtml.ekdp-tweaks-sidebar-tidy:not(.ksb-sidebar-tidy) aside.side .sidebar-actions .ui-kbd {\n  display: none;\n}\nhtml.ekdp-tweaks-sidebar-tidy:not(.ksb-sidebar-tidy) aside.side .ch:not(:has(.ch-collapse)) {\n  height: 42px;\n  min-height: 42px;\n  padding: 0;\n}\nhtml.ekdp-tweaks-sidebar-tidy:not(.ksb-sidebar-tidy) aside.side:has(.ch:not(:has(.ch-collapse))) .btn-wrap,\nhtml.ekdp-tweaks-sidebar-tidy:not(.ksb-sidebar-tidy) aside.side:has(.ch:not(:has(.ch-collapse))) .sidebar-actions {\n  margin-top: 2px;\n}\n";

// plugins/tweaks-src/src/styles/typography.css
var typography_default = "html:root :is(.chat-main, .chat) :is(.a-msg, .u-turn) h1 {\n  font-size: calc(var(--ekdp-tweaks-body-size) * 1.55);\n}\nhtml:root :is(.chat-main, .chat) :is(.a-msg, .u-turn) h2 {\n  font-size: calc(var(--ekdp-tweaks-body-size) * 1.35);\n}\nhtml:root :is(.chat-main, .chat) :is(.a-msg, .u-turn) h3 {\n  font-size: calc(var(--ekdp-tweaks-body-size) * 1.18);\n}\nhtml:root :is(.chat-main, .chat) :is(.a-msg, .u-turn) :is(h4, h5, h6) {\n  font-size: calc(var(--ekdp-tweaks-body-size) * 1.06);\n}\nhtml:root :is(.chat-main, .chat) :is(.a-msg, .u-turn) :is(table, th, td) {\n  font-size: calc(var(--ekdp-tweaks-body-size) * 0.94);\n}\n";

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
  const usedFallbackHex = hexInspection.status === "invalid" && Boolean(fallbackHex);
  const densityPlan = resolveDensityPlan(config);
  const palette = resolveAccentPalette(config);
  return {
    config,
    hexInspection,
    usedFallbackHex,
    densityPlan,
    palette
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
  return `
:is(.ekd-root, .chat-main, .chat, .ekdp-slot, .ekdp-tweaks-surface, [data-ekdp-scheme="light"]) {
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
}
`.trim();
}
function buildWidescreenCss(widthPx) {
  return `
:is(.ekd-root, .chat-main, .chat, [data-ekd-chat-main]) {
  --ekdp-tweaks-chat-max-width: ${widthPx}px;
  --chat-max-width: min(var(--ekdp-tweaks-chat-max-width), 100%);
  --composer-max-width: min(var(--ekdp-tweaks-chat-max-width), 100%);
  --content-max-width: min(var(--ekdp-tweaks-chat-max-width), 100%);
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
}
`.trim();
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
function buildStylesheet(rawConfig) {
  const config = normalizeConfig(rawConfig);
  const parts = [];
  if (config.widescreen) {
    parts.push(buildWidescreenCss(config.chatMaxWidth));
  }
  if (config.sidebarTidy) {
    parts.push(sidebar_default.trim());
  }
  const accentPalette = resolveAccentPalette(config);
  if (accentPalette) {
    parts.push(buildAccentCss(accentPalette));
  }
  const densityPlan = resolveDensityPlan(config);
  if (densityPlan.effective !== "default") {
    parts.push(buildDensityCss(densityPlan));
  }
  const typographyRule = buildTypographyCss(config);
  if (typographyRule) {
    parts.push(typographyRule);
  }
  const cornerRule = buildCornerCss(config.cornerStyle);
  if (cornerRule) {
    parts.push(cornerRule);
  }
  return parts.join("\n").trim();
}

// plugins/tweaks-src/src/services/host-style.js
var STYLE_ATTR = "data-ekdp-tweaks";
var STYLE_ATTR_VALUE = "1";
var SIDEBAR_TIDY_CLASS = "ekdp-tweaks-sidebar-tidy";
var MONITOR_SIDEBAR_TIDY_CLASS = "ksb-sidebar-tidy";
var SIDEBAR_TIDY_OWNERS_ATTR = "data-ekdp-sidebar-tidy-owners";
var TWEAKS_OWNER_ID = "tweaks";
var MONITOR_OWNER_ID = "monitor";
function safeQuery(root, selector) {
  if (!root || typeof root.querySelector !== "function") return null;
  try {
    return root.querySelector(selector);
  } catch {
    return null;
  }
}
function safeQueryFirst(root, selectors) {
  for (const selector of selectors) {
    const found = safeQuery(root, selector);
    if (found) return { selector, element: found };
  }
  return null;
}
function collectDescendants(root, out = []) {
  if (!root || !root.children) return out;
  for (const child of root.children) {
    out.push(child);
    collectDescendants(child, out);
  }
  return out;
}
function isDocumentHidden(doc = globalThis.document) {
  if (!doc) return false;
  return doc.hidden === true || doc.visibilityState === "hidden";
}
function readSidebarTidyOwners(doc = globalThis.document) {
  const raw = doc?.documentElement?.getAttribute?.(SIDEBAR_TIDY_OWNERS_ATTR) || "";
  const owners = /* @__PURE__ */ new Set();
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (trimmed) owners.add(trimmed);
  }
  return owners;
}
function writeSidebarTidyOwners(doc = globalThis.document, owners = /* @__PURE__ */ new Set()) {
  const root = doc?.documentElement;
  if (!root) return;
  const list = [...owners].filter(Boolean);
  if (list.length === 0) {
    root.removeAttribute?.(SIDEBAR_TIDY_OWNERS_ATTR);
  } else {
    root.setAttribute?.(SIDEBAR_TIDY_OWNERS_ATTR, list.join(","));
  }
}
function detectMonitorSidebarTidy(doc = globalThis.document) {
  const root = doc?.documentElement;
  if (!root) return false;
  if (root.classList?.contains?.(MONITOR_SIDEBAR_TIDY_CLASS)) return true;
  return readSidebarTidyOwners(doc).has(MONITOR_OWNER_ID);
}
function setTweaksSidebarTidyState(doc = globalThis.document, active = false) {
  const root = doc?.documentElement;
  if (!root) return;
  const owners = readSidebarTidyOwners(doc);
  if (active) {
    owners.add(TWEAKS_OWNER_ID);
    writeSidebarTidyOwners(doc, owners);
    root.classList?.toggle?.(SIDEBAR_TIDY_CLASS, true);
  } else {
    owners.delete(TWEAKS_OWNER_ID);
    writeSidebarTidyOwners(doc, owners);
    root.classList?.remove?.(SIDEBAR_TIDY_CLASS);
  }
}
function tidyHeaderSafe(doc = globalThis.document) {
  const header = safeQuery(doc, "aside.side .ch");
  if (!header) return true;
  const allowed = /* @__PURE__ */ new Set();
  for (const selector of [".ch-brand", ".ch-collapse"]) {
    const element = safeQuery(header, selector);
    if (!element) continue;
    for (let node = element; node && node !== header; node = node.parentElement) {
      allowed.add(node);
    }
    for (const descendant of collectDescendants(element)) {
      allowed.add(descendant);
    }
  }
  const allNodes = collectDescendants(header);
  return !allNodes.some((element) => {
    if (allowed.has(element)) return false;
    if (typeof element.getBoundingClientRect === "function") {
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    }
    return !element.hidden;
  });
}
function detectHostSurfaceSupport(doc = globalThis.document) {
  const matchedSelectors = [];
  const chatMainHit = safeQueryFirst(doc, [".chat-main", "[data-ekd-chat-main]", ".chat"]);
  const chatMessagesHit = safeQueryFirst(doc, [".chat-messages", ".msg-list", ".message-list", ".turns", ".turn-list", ".a-msg", ".u-turn"]);
  const composerHit = safeQueryFirst(doc, [".composer-card", ".composer", ".composer-wrap", ".composer-box", ".composer-shell"]);
  const sidebarHit = safeQueryFirst(doc, ["aside.side", ".side"]);
  const sidebarHeaderHit = safeQueryFirst(doc, ["aside.side .ch"]);
  for (const hit of [chatMainHit, chatMessagesHit, composerHit, sidebarHit, sidebarHeaderHit]) {
    if (hit) matchedSelectors.push(hit.selector);
  }
  const chatMain = Boolean(chatMainHit);
  const chatMessages = Boolean(chatMessagesHit);
  const composer = Boolean(composerHit);
  const sidebar = Boolean(sidebarHit);
  const sidebarHeader = Boolean(sidebarHeaderHit);
  const widescreenSupported = chatMain || chatMessages || composer;
  const typographySupported = chatMain || chatMessages;
  const densitySupported = chatMain || chatMessages || sidebar;
  const cornerSupported = composer || chatMain || chatMessages;
  const sidebarTidySupported = sidebar;
  const monitorSidebarTidyActive = detectMonitorSidebarTidy(doc);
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
  return {
    chatMain,
    chatMessages,
    composer,
    sidebar,
    sidebarHeader,
    widescreenSupported,
    typographySupported,
    densitySupported,
    cornerSupported,
    sidebarTidySupported,
    monitorSidebarTidyActive,
    matchedSelectors,
    missingReasons
  };
}
function createHostStyleManager(docProvider = () => globalThis.document) {
  let styleEl = null;
  function ensureStyleElement() {
    const doc = docProvider();
    if (!doc?.head) return null;
    if (styleEl && styleEl.isConnected && styleEl.parentNode === doc.head) {
      return styleEl;
    }
    const existing = safeQuery(doc.head, `style[${STYLE_ATTR}="${STYLE_ATTR_VALUE}"]`);
    if (existing && existing.parentNode === doc.head) {
      styleEl = existing;
      return styleEl;
    }
    styleEl = doc.createElement("style");
    styleEl.setAttribute(STYLE_ATTR, STYLE_ATTR_VALUE);
    doc.head.append(styleEl);
    return styleEl;
  }
  function applyStylesheet(css) {
    const el = ensureStyleElement();
    if (!el) return null;
    const expected = typeof css === "string" ? css : "";
    if ((el.textContent ?? "") !== expected) {
      el.textContent = expected;
    }
    return el;
  }
  function removeStylesheet() {
    const doc = docProvider();
    if (styleEl) {
      styleEl.remove?.();
      styleEl = null;
    }
    if (doc?.head?.querySelectorAll) {
      try {
        for (const stale of doc.head.querySelectorAll(`style[${STYLE_ATTR}="${STYLE_ATTR_VALUE}"]`)) {
          stale.remove?.();
        }
      } catch {
      }
    }
  }
  return {
    ensureStyleElement,
    applyStylesheet,
    removeStylesheet
  };
}

// plugins/tweaks-src/src/services/settings-store.js
var KNOWN_KEY_PREFIXES = Object.freeze([
  "kimicode-plus.tweaks:",
  "kimicode-plus.tweaks.",
  "ekdp:kimicode-plus.tweaks:",
  "ekdp-tweaks:",
  "ekdp.tweaks."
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
    return {
      config: { ...DEFAULT_CONFIG },
      raw: {},
      hadError: false
    };
  }
  const raw = {};
  let hadError = false;
  await Promise.all(
    CONFIG_KEYS.map(async (key) => {
      try {
        const value = await ctx.storage.get(key);
        if (value !== void 0) raw[key] = value;
      } catch {
        hadError = true;
      }
    })
  );
  return {
    config: normalizeConfig(raw, options),
    raw,
    hadError
  };
}

// plugins/tweaks-src/src/state/activation.js
var UPDATED_EVENT = "ekdp-tweaks:updated";
var TIDY_OBSERVER_DELAY_MS = 120;
function safeQuery2(root, selector) {
  if (!root || typeof root.querySelector !== "function") return null;
  try {
    return root.querySelector(selector);
  } catch {
    return null;
  }
}
function isHeaderRecord(records, observedParent, observedHeader) {
  if (!records || records.length === 0) return true;
  if (!observedParent) return true;
  const allParentOnly = records.every((record) => {
    if (record.target !== observedParent) return false;
    const touched = [...record.addedNodes || [], ...record.removedNodes || []];
    return !touched.some((node) => node === observedHeader || node?.matches?.(".ch"));
  });
  return !allParentOnly;
}
async function activateTweaks(ctx) {
  let disposed = false;
  let tidyObserver = null;
  let observedHeader = null;
  let observedParent = null;
  let observedMountRoot = null;
  let tidyTimer = null;
  let pendingVisibilityCheck = false;
  let storageReloadQueued = false;
  let config = { ...DEFAULT_CONFIG };
  let lastValidCustomHex = "";
  let loadSeq = 0;
  let previewOwner;
  const getDoc = () => globalThis.document;
  const styleManager = createHostStyleManager(getDoc);
  function stopTidyObserver() {
    if (tidyTimer) {
      clearTimeout(tidyTimer);
      tidyTimer = null;
    }
    if (tidyObserver) {
      tidyObserver.disconnect();
      tidyObserver = null;
    }
    observedHeader = null;
    observedParent = null;
    observedMountRoot = null;
    pendingVisibilityCheck = false;
  }
  function syncSidebarTidy() {
    const doc = getDoc();
    if (disposed || !doc?.documentElement) return;
    if (!config.sidebarTidy) {
      pendingVisibilityCheck = false;
      setTweaksSidebarTidyState(doc, false);
      return;
    }
    if (isDocumentHidden(doc)) {
      pendingVisibilityCheck = true;
      return;
    }
    pendingVisibilityCheck = false;
    const safe = tidyHeaderSafe(doc);
    setTweaksSidebarTidyState(doc, safe);
  }
  function createTidyObserver() {
    if (typeof MutationObserver !== "function") return null;
    return new MutationObserver((records) => {
      if (disposed || !config.sidebarTidy) {
        stopTidyObserver();
        return;
      }
      const doc = getDoc();
      if (isDocumentHidden(doc)) {
        pendingVisibilityCheck = true;
        return;
      }
      if (observedMountRoot) {
        if (!safeQuery2(doc, "aside.side .ch") && !safeQuery2(doc, "aside.side")) {
          return;
        }
        syncSidebarTidy();
        rebindTidyObserverTarget();
        return;
      }
      if (!observedHeader && observedParent && safeQuery2(doc, "aside.side .ch")) {
        syncSidebarTidy();
        rebindTidyObserverTarget();
        return;
      }
      if (!isHeaderRecord(records, observedParent, observedHeader)) return;
      scheduleTidyCheck();
    });
  }
  function rebindTidyObserverTarget() {
    const doc = getDoc();
    if (disposed || !config.sidebarTidy || !doc?.documentElement || typeof MutationObserver !== "function") return;
    const nextHeader = safeQuery2(doc, "aside.side .ch");
    const candidateParent = nextHeader?.parentElement || safeQuery2(doc, "aside.side");
    const nextParent = candidateParent && candidateParent !== doc.body && candidateParent !== doc.documentElement ? candidateParent : null;
    const nextMountRoot = !nextHeader && !nextParent ? doc.body || doc.documentElement : null;
    if (tidyObserver && observedHeader === nextHeader && observedParent === nextParent && observedMountRoot === nextMountRoot) {
      if ((!observedHeader || observedHeader.isConnected) && (!observedParent || observedParent.isConnected) && (!observedMountRoot || observedMountRoot.isConnected !== false)) {
        return;
      }
    }
    if (tidyObserver) {
      tidyObserver.disconnect();
      tidyObserver = null;
    }
    observedHeader = nextHeader;
    observedParent = nextParent;
    observedMountRoot = nextMountRoot;
    tidyObserver = createTidyObserver();
    if (!tidyObserver) return;
    if (observedMountRoot) {
      tidyObserver.observe(observedMountRoot, { childList: true, subtree: true });
      return;
    }
    if (observedParent) {
      tidyObserver.observe(
        observedParent,
        observedHeader ? { childList: true } : { childList: true, subtree: true }
      );
    }
    if (observedHeader) {
      tidyObserver.observe(observedHeader, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["class", "style", "hidden", "aria-hidden"]
      });
    }
  }
  function scheduleTidyCheck() {
    const doc = getDoc();
    if (disposed || !config.sidebarTidy) return;
    if (isDocumentHidden(doc)) {
      pendingVisibilityCheck = true;
      if (tidyTimer) {
        clearTimeout(tidyTimer);
        tidyTimer = null;
      }
      return;
    }
    if (tidyTimer) return;
    tidyTimer = setTimeout(() => {
      tidyTimer = null;
      if (disposed || !config.sidebarTidy) return;
      if (isDocumentHidden(getDoc())) {
        pendingVisibilityCheck = true;
        return;
      }
      syncSidebarTidy();
      rebindTidyObserverTarget();
    }, TIDY_OBSERVER_DELAY_MS);
  }
  function syncTidyObserver() {
    const doc = getDoc();
    if (disposed || !doc?.documentElement) return;
    if (!config.sidebarTidy) {
      stopTidyObserver();
      setTweaksSidebarTidyState(doc, false);
      return;
    }
    syncSidebarTidy();
    rebindTidyObserverTarget();
  }
  function applyConfig(nextConfig) {
    if (disposed) return;
    const normalized = normalizeConfig(nextConfig, { fallbackCustomAccentHex: lastValidCustomHex });
    const cleanHex = sanitizeHex(normalized.customAccentHex);
    if (cleanHex) lastValidCustomHex = cleanHex;
    config = normalized;
    const css = buildStylesheet(config);
    styleManager.applyStylesheet(css);
    syncTidyObserver();
  }
  async function reloadFromStorage() {
    const seq = ++loadSeq;
    const { config: next } = await readConfigFromStorage(ctx, { fallbackCustomAccentHex: lastValidCustomHex });
    if (disposed || seq !== loadSeq) return;
    applyConfig(next);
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
  function onVisibilityChange() {
    if (disposed) return;
    const doc = getDoc();
    if (isDocumentHidden(doc)) {
      if (tidyTimer) {
        clearTimeout(tidyTimer);
        tidyTimer = null;
      }
      if (config.sidebarTidy) pendingVisibilityCheck = true;
      return;
    }
    if (config.sidebarTidy && (pendingVisibilityCheck || !observedHeader?.isConnected)) {
      pendingVisibilityCheck = false;
      syncSidebarTidy();
      rebindTidyObserverTarget();
    }
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    stopTidyObserver();
    globalThis.removeEventListener?.(UPDATED_EVENT, onTweaksUpdated);
    globalThis.removeEventListener?.("storage", onWindowStorage);
    getDoc()?.removeEventListener?.("visibilitychange", onVisibilityChange);
    setTweaksSidebarTidyState(getDoc(), false);
    styleManager.removeStylesheet();
  }
  ctx?.onDispose?.(dispose);
  if (disposed) return { status: "disposed", dispose };
  globalThis.addEventListener?.(UPDATED_EVENT, onTweaksUpdated);
  globalThis.addEventListener?.("storage", onWindowStorage);
  getDoc()?.addEventListener?.("visibilitychange", onVisibilityChange);
  await reloadFromStorage();
  if (disposed) return { status: "disposed", dispose };
  return { status: "active", dispose };
}

// plugins/tweaks-src/src/styles/preview.css
var preview_default = ".ekdp-tweaks-preview {\n  display: flex;\n  flex-direction: column;\n  gap: 10px;\n  margin-top: 10px;\n}\n.ekdp-tweaks-preview__head {\n  display: flex;\n  align-items: flex-start;\n  justify-content: space-between;\n  gap: 10px;\n  flex-wrap: wrap;\n}\n.ekdp-tweaks-preview__lead {\n  display: flex;\n  flex-direction: column;\n  gap: 2px;\n  min-width: 0;\n}\n.ekdp-tweaks-preview__headline {\n  margin: 0;\n  font-size: 13px;\n  font-weight: 600;\n  color: var(--ekdp-text, inherit);\n}\n.ekdp-tweaks-preview__sub {\n  margin: 0;\n  font-size: 12px;\n  color: var(--ekdp-text-muted, inherit);\n}\n.ekdp-tweaks-preview__status-row {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  flex-wrap: wrap;\n}\n.ekdp-tweaks-preview__summary {\n  display: block;\n  padding: 6px 8px;\n  border-radius: 6px;\n  background: var(--ekdp-hover, rgba(128, 128, 128, 0.08));\n  line-height: 1.45;\n  word-break: break-word;\n}\n.ekdp-tweaks-preview__compare {\n  display: grid;\n  grid-template-columns: repeat(2, minmax(0, 1fr));\n  gap: 10px;\n}\n@media (max-width: 560px) {\n  .ekdp-tweaks-preview__compare {\n    grid-template-columns: minmax(0, 1fr);\n  }\n}\n.ekdp-tweaks-preview__pane {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n  padding: 10px;\n  border: 1px solid var(--ekdp-line, rgba(128, 128, 128, 0.24));\n  border-radius: 8px;\n  background: var(--ekdp-surface, transparent);\n  min-width: 0;\n}\n.ekdp-tweaks-preview__pane-label {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 6px;\n  font-size: 11px;\n  font-weight: 600;\n  color: var(--ekdp-text-muted, inherit);\n}\n.ekdp-tweaks-preview__sample {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n  min-width: 0;\n}\n.ekdp-tweaks-preview__sample-h {\n  margin: 0;\n  font-weight: 600;\n  line-height: 1.3;\n}\n.ekdp-tweaks-preview__sample-p {\n  margin: 0;\n  line-height: 1.5;\n}\n.ekdp-tweaks-preview__sample-table {\n  width: 100%;\n  border-collapse: collapse;\n  font-size: 12px;\n}\n.ekdp-tweaks-preview__sample-table th,\n.ekdp-tweaks-preview__sample-table td {\n  padding: 3px 6px;\n  text-align: left;\n  border: 1px solid var(--ekdp-line, rgba(128, 128, 128, 0.22));\n}\n.ekdp-tweaks-preview__sample-pre {\n  margin: 0;\n  padding: 6px 8px;\n  border: 1px solid var(--ekdp-line, rgba(128, 128, 128, 0.22));\n  border-radius: 8px;\n  background: var(--ekdp-hover, rgba(128, 128, 128, 0.08));\n  font-family: var(--ekdp-font-mono, monospace);\n  overflow-x: auto;\n}\n.ekdp-tweaks-preview__sample-actions {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  flex-wrap: wrap;\n}\n.ekdp-tweaks-preview__cta {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  padding: 4px 10px;\n  border-radius: 6px;\n  border: 1px solid transparent;\n  font-size: 12px;\n  font-weight: 600;\n  line-height: 1.3;\n}\n.ekdp-tweaks-preview__surface-list {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 6px;\n  align-items: center;\n}\n.ekdp-tweaks-preview__notices {\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n}\n.ekdp-tweaks-preview__notice {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  flex-wrap: wrap;\n  font-size: 12px;\n  line-height: 1.45;\n}\n.ekdp-tweaks-preview__footer {\n  font-size: 12px;\n  color: var(--ekdp-text-muted, inherit);\n}\n";

// plugins/tweaks-src/src/ui/settings-preview.js
var PREVIEW_STYLE_ATTR = "data-ekdp-tweaks-preview";
var SUBMIT_SYNC_DELAYS_MS = Object.freeze([60, 100, 160, 240, 360, 500, 700]);
function safeQuery3(root, selector) {
  if (!root || typeof root.querySelector !== "function") return null;
  try {
    return root.querySelector(selector);
  } catch {
    return null;
  }
}
function findSchemaForm(element) {
  const parent = element?.parentElement;
  if (!parent) return null;
  return safeQuery3(parent, ".ekdp-schema-header form") || safeQuery3(parent, "form[data-ekdp-schema-form]") || null;
}
function probeFormFields(form) {
  const bound = /* @__PURE__ */ new Map();
  const missing = [];
  if (!form) {
    return { support: "degraded", bound, missing: [...CONFIG_KEYS] };
  }
  for (const key of CONFIG_KEYS) {
    const field = safeQuery3(form, `[data-ekdp-field-key="${key}"]`);
    const toggle = field ? safeQuery3(field, '[role="switch"]') : null;
    const input = field ? safeQuery3(field, "input, select") : null;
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
  footer.textContent = "修改后会立即预览，点击上方「保存设置」持久化；点击「恢复默认」并保存，或停用本插件即可还原官方原样。";
  root.append(head, summaryCode, noticesEl, compare, surfaceBox, footer);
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
    if (config.widescreen && !surface.widescreenSupported && surface.missingReasons.widescreen) {
      missingNotes.push(surface.missingReasons.widescreen);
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
  discardBtn.addEventListener("click", discardPreview);
  globalThis.addEventListener?.("storage", handleWindowStorage);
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
    void readConfigFromStorage(ctx).then((loaded) => {
      if (disposed) return;
      savedConfig = loaded.config;
      if (sanitizeHex(savedConfig.customAccentHex)) {
        lastValidCustomHex = sanitizeHex(savedConfig.customAccentHex);
      }
      renderCurrent(false);
    });
  }
  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    cancelSubmitSync();
    globalThis.removeEventListener?.("storage", handleWindowStorage);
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
  CONFIG_KEYS,
  DEFAULT_CONFIG,
  HEX_COLOR_RE,
  MONITOR_SIDEBAR_TIDY_CLASS,
  SIDEBAR_TIDY_CLASS,
  SIDEBAR_TIDY_OWNERS_ATTR,
  STYLE_ATTR,
  STYLE_ATTR_VALUE,
  UPDATED_EVENT,
  WCAG_AA_NORMAL,
  activateTweaks as activate,
  buildAccentCss,
  buildCornerCss,
  buildCustomPalette,
  buildDensityCss,
  buildStylesheet,
  buildTypographyCss,
  buildWidescreenCss,
  configsEqual,
  contrastRatio,
  createHostStyleManager,
  detectHostSurfaceSupport,
  detectMonitorSidebarTidy,
  ensureAccessibleAccent,
  ensureAccessibleForForeground,
  ensureAccessibleInk,
  evaluateConfigInput,
  inspectHexInput,
  isDefaultConfig,
  isDocumentHidden,
  isRelevantStorageEvent,
  normalizeConfig,
  pickAccessibleForeground,
  readConfigFromStorage,
  readSidebarTidyOwners,
  relativeLuminance,
  renderTweaksSettings as renderSettings,
  resolveAccentPalette,
  resolveDensityPlan,
  sanitizeHex,
  setTweaksSidebarTidyState,
  tidyHeaderSafe
};

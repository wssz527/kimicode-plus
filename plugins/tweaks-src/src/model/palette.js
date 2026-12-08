import {
  DARK_SURFACE_HEX,
  LIGHT_SURFACE_HEX,
  WCAG_AA_NORMAL,
  contrastRatio,
  ensureAccessibleAccent,
  ensureAccessibleForForeground,
  ensureAccessibleInk,
  hslToRgb,
  parseHexRgb,
  rgbToHex,
  rgbToHsl,
  sanitizeHex,
} from "./contrast.js";

const RAW_PRESETS = Object.freeze({
  glacier: Object.freeze({
    label: "冰川蓝",
    light: Object.freeze({
      accent: "#1783ff",
      hover: "#0870e8",
      ink: "#0767d5",
      softAlpha: 0.12,
      lineAlpha: 0.34,
    }),
    dark: Object.freeze({
      accent: "#1a88ff",
      hover: "#459fff",
      ink: "#76b6ff",
      softAlpha: 0.16,
      lineAlpha: 0.42,
    }),
  }),
  emerald: Object.freeze({
    label: "翡翠绿",
    light: Object.freeze({
      accent: "#0f9d76",
      hover: "#0c8564",
      ink: "#0a7356",
      softAlpha: 0.12,
      lineAlpha: 0.34,
    }),
    dark: Object.freeze({
      accent: "#16a87f",
      hover: "#24be93",
      ink: "#5cd6b0",
      softAlpha: 0.16,
      lineAlpha: 0.42,
    }),
  }),
  amber: Object.freeze({
    label: "琥珀橙",
    light: Object.freeze({
      accent: "#d97706",
      hover: "#b45309",
      ink: "#b45309",
      softAlpha: 0.12,
      lineAlpha: 0.34,
    }),
    dark: Object.freeze({
      accent: "#e58a17",
      hover: "#f59e0b",
      ink: "#fbbf24",
      softAlpha: 0.16,
      lineAlpha: 0.42,
    }),
  }),
  coral: Object.freeze({
    label: "珊瑚红",
    light: Object.freeze({
      accent: "#e11d48",
      hover: "#be123c",
      ink: "#be123c",
      softAlpha: 0.11,
      lineAlpha: 0.34,
    }),
    dark: Object.freeze({
      accent: "#f43f5e",
      hover: "#fb7185",
      ink: "#fda4af",
      softAlpha: 0.16,
      lineAlpha: 0.42,
    }),
  }),
  teal: Object.freeze({
    label: "石墨青",
    light: Object.freeze({
      accent: "#0891b2",
      hover: "#0e7490",
      ink: "#0e7490",
      softAlpha: 0.12,
      lineAlpha: 0.34,
    }),
    dark: Object.freeze({
      accent: "#0ea5c6",
      hover: "#22b8da",
      ink: "#67e8f9",
      softAlpha: 0.16,
      lineAlpha: 0.42,
    }),
  }),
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
      hoverAdjusted: hoverHex !== rawTokens.hover,
    }),
  });
}

export const ACCENT_PRESETS = Object.freeze(
  Object.fromEntries(
    Object.entries(RAW_PRESETS).map(([key, def]) => [
      key,
      Object.freeze({
        id: key,
        label: def.label,
        light: finalizeThemeTokens(def.light, "light"),
        dark: finalizeThemeTokens(def.dark, "dark"),
      }),
    ]),
  ),
);

export const VALID_PRESETS = new Set(["default", "custom", ...Object.keys(ACCENT_PRESETS)]);

export function buildCustomPalette(hex) {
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
        lineAlpha: 0.34,
      },
      "light",
    ),
    dark: finalizeThemeTokens(
      {
        accent: rgbToHex(darkAccentRgb.r, darkAccentRgb.g, darkAccentRgb.b),
        hover: rgbToHex(darkHoverRgb.r, darkHoverRgb.g, darkHoverRgb.b),
        ink: rgbToHex(darkInkRgb.r, darkInkRgb.g, darkInkRgb.b),
        softAlpha: 0.16,
        lineAlpha: 0.42,
      },
      "dark",
    ),
  };
}

export function resolveAccentPalette(config) {
  if (!config || config.accentPreset === "default") return null;
  if (config.accentPreset === "custom") {
    return buildCustomPalette(config.customAccentHex);
  }
  if (Object.prototype.hasOwnProperty.call(ACCENT_PRESETS, config.accentPreset)) {
    return ACCENT_PRESETS[config.accentPreset];
  }
  return null;
}

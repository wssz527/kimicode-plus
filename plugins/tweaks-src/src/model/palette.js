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
  glacier: { label: "冰川蓝", light: { accent: "#1783ff", hover: "#0870e8", ink: "#0767d5" }, dark: { accent: "#1a88ff", hover: "#459fff", ink: "#76b6ff" } },
  emerald: { label: "翡翠绿", light: { accent: "#0f9d76", hover: "#0c8564", ink: "#0a7356" }, dark: { accent: "#16a87f", hover: "#24be93", ink: "#5cd6b0" } },
  amber: { label: "琥珀橙", light: { accent: "#d97706", hover: "#b45309", ink: "#b45309" }, dark: { accent: "#e58a17", hover: "#f59e0b", ink: "#fbbf24" } },
  coral: { label: "珊瑚红", light: { accent: "#e11d48", hover: "#be123c", ink: "#be123c", softAlpha: 0.11 }, dark: { accent: "#f43f5e", hover: "#fb7185", ink: "#fda4af" } },
  teal: { label: "石墨青", light: { accent: "#0891b2", hover: "#0e7490", ink: "#0e7490" }, dark: { accent: "#0ea5c6", hover: "#22b8da", ink: "#67e8f9" } },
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

const customPaletteCache = new Map();

export function buildCustomPalette(hex) {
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
      ink: rgbToHex(lightInk.r, lightInk.g, lightInk.b),
    }, "light"),
    dark: finalizeThemeTokens({
      accent: rgbToHex(darkAccent.r, darkAccent.g, darkAccent.b),
      hover: rgbToHex(darkHover.r, darkHover.g, darkHover.b),
      ink: rgbToHex(darkInk.r, darkInk.g, darkInk.b),
    }, "dark"),
  });

  if (customPaletteCache.size >= 64) {
    customPaletteCache.delete(customPaletteCache.keys().next().value);
  }
  customPaletteCache.set(clean, palette);
  return palette;
}

export function resolveAccentPalette(config) {
  if (!config || config.accentPreset === "default") return null;
  if (config.accentPreset === "custom") return buildCustomPalette(config.customAccentHex);
  return Object.prototype.hasOwnProperty.call(ACCENT_PRESETS, config.accentPreset)
    ? ACCENT_PRESETS[config.accentPreset]
    : null;
}

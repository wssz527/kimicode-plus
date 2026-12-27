import {
  WCAG_AA_NORMAL,
  contrastRatio,
  ensureAccessibleAccent,
  ensureAccessibleForForeground,
  ensureAccessibleInk,
  hexToRgba,
  hslToRgb,
  isLightColor,
  mixHex,
  parseHexRgb,
  rgbToHex,
  rgbToHsl,
  sanitizeHex,
  shiftHexLightness,
} from "./contrast.js";
import { base64ToBytes, base64UrlToUtf8, bytesToBase64, utf8ToBase64Url } from "../utils/encoding.js";

export { base64ToBytes, bytesToBase64 };

export const SKIN_FORMAT = "kimicode-plus/skin";
export const SKIN_SCHEMA_VERSION = 1;
export const SKIN_SHARE_PREFIX = "kimi-skin-v1:";
export const CODEX_THEME_PREFIX = "codex-theme-v1:";
export const OFFICIAL_SKIN_ID = "official";

const S = (list) => new Set(list);
export const VALID_APPEARANCES = S(["auto", "light", "dark"]);
export const VALID_TIERS = S(["simple", "showcase", "custom"]);
export const VALID_FONT_PRESETS = S(["default", "serif", "humanist", "mono", "custom"]);
export const VALID_CODE_FONT_PRESETS = S(["default", "jetbrains", "fira", "mono", "custom"]);
export const VALID_RADIUS_SCALES = S(["default", "sharp", "soft", "superellipse"]);
export const VALID_COMPOSER_STYLES = S(["default", "floating", "pill", "retro", "terminal"]);
export const VALID_BUBBLE_STYLES = S(["default", "pill", "outlined", "retro", "terminal"]);
export const VALID_BORDER_WEIGHTS = S(["hairline", "crisp", "retro"]);
export const VALID_SURFACE_STYLES = S(["solid", "glass", "paper", "retro", "neon"]);
export const VALID_WALLPAPER_MODES = S(["none", "procedural", "blob"]);
export const VALID_PROCEDURAL_WALLPAPERS = S(["none", "aurora-glass", "sakura-dusk", "cyber-grid", "warm-paper", "retro-blue"]);
export const VALID_STICKER_POSITIONS = S(["bottom-right", "bottom-left", "welcome-top"]);
export const VALID_AMBIENT_EFFECTS = S(["none", "sakura", "snow", "stardust", "scanlines", "aurora-glow"]);
export const VALID_SOUND_PRESETS = S(["none", "retro-qq", "soft-chime", "custom"]);

export const DEFAULT_PREFERENCES = Object.freeze({
  accentOverrideMode: "skin",
  quickSwitcherMode: "auto",
  quickSwitcherCollapsed: false,
  favoriteSkinIds: Object.freeze([]),
  recentSkinIds: Object.freeze([]),
  readingFont: "skin",
  soundMuted: false,
  dismissedOnboarding: false,
  composerEffect: "none",
});

export const MOOD_PALETTE_PRESETS = Object.freeze([
  { id: "warm-paper", name: "暖纸书卷", light: { bg: "#faf6ef", text: "#1f1b16", accent: "#c45d3b" }, dark: { bg: "#1a1815", text: "#f2eee6", accent: "#e08460" } },
  { id: "deep-slate", name: "极夜深空", light: { bg: "#f8fafd", text: "#111827", accent: "#2563eb" }, dark: { bg: "#0f141d", text: "#e8eef8", accent: "#5a9cff" } },
  { id: "sakura-mist", name: "樱粉柔光", light: { bg: "#fdf5f8", text: "#2a1c25", accent: "#d14d72" }, dark: { bg: "#17111e", text: "#f6ecf5", accent: "#f27ca3" } },
  { id: "matcha-zen", name: "森系抹茶", light: { bg: "#f5f8f2", text: "#1b261d", accent: "#2e7d57" }, dark: { bg: "#121a15", text: "#e6f0e8", accent: "#52c48c" } },
  { id: "retro-sky", name: "复古蓝银", light: { bg: "#eef5fd", text: "#12263f", accent: "#1b6fd6" }, dark: { bg: "#101b2c", text: "#e4f0ff", accent: "#5ea4ff" } },
  { id: "cyber-teal", name: "赛博青霓", light: { bg: "#f2fbfa", text: "#102829", accent: "#0d9488" }, dark: { bg: "#091015", text: "#dcf6f2", accent: "#2dd4bf" } },
]);

const NORMALIZED_SKINS = new WeakSet();
const clampNum = (v, min, max, fb) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fb; };
const pickSet = (set, v, fb) => (set.has(v) ? v : fb);
const cleanBlobId = (v) => (typeof v === "string" ? v.trim().slice(0, 80) : "");
const asObj = (v) => (v && typeof v === "object" ? v : {});

export function sanitizeSkinId(raw, fallback = "custom-skin") {
  return String(raw || "").trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || fallback;
}

export function sanitizeCssFontName(raw) {
  return String(raw || "").replace(/[;{}<>\\]/g, "").replace(/url\s*\(/gi, "").trim().slice(0, 120);
}

export function sanitizeShortText(raw, maxLen = 80, fallback = "") {
  return String(raw ?? "").replace(/[\r\n\t]+/g, " ").trim().slice(0, maxLen) || fallback;
}

export function normalizeColor(raw, fallback, blendBg = "") {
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

export function derivePaletteFromSeeds(seeds = {}, scheme = "light") {
  const isDark = scheme === "dark";
  const defBg = isDark ? "#121212" : "#ffffff";
  const defAccent = isDark ? "#1a88ff" : "#1783ff";
  const defText = isDark ? "#eaecef" : "#16181d";
  const bg = normalizeColor(seeds.bg || seeds.surface, defBg);
  const bgLight = isLightColor(bg);
  const lineWeight = Math.min(0.28, Math.max(0.09, 0.08 + (clampNum(seeds.contrast, 20, 100, 55) / 100) * 0.14));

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
  const syn = (seed, lightDef, darkDef, ratio = 4.0) => {
    const fb = bgLight ? lightDef : darkDef;
    return ensureAccessibleInk(normalizeColor(seed, fb, codeBg), codeBg, ratio) || fb;
  };

  return {
    bg, sidebarBg, surface, surfaceRaised, composerBg, userBubbleBg, text, textMuted,
    accent, accentHover, accentInk, onAccent,
    accentSoft: hexToRgba(accent, bgLight ? 0.13 : 0.18),
    accentLine: hexToRgba(accent, bgLight ? 0.34 : 0.42),
    line, link, codeBg,
    syntaxString: syn(seeds.syntaxString, "#1a7f37", "#98c379"),
    syntaxKeyword: syn(seeds.syntaxKeyword, "#9b2399", "#d896ff"),
    syntaxFunction: syn(seeds.syntaxFunction, accentInk, accentInk, 4.2),
    syntaxNumber: syn(seeds.syntaxNumber, "#9a5b00", "#e5b567"),
    syntaxComment: normalizeColor(seeds.syntaxComment, mixHex(text, codeBg, 0.56), codeBg),
    diffAdd: normalizeColor(seeds.diffAdd, success, bg),
    diffDel: normalizeColor(seeds.diffDel, danger, bg),
    success, warning, danger,
    contrastRatio: Number(contrastRatio(text, bg).toFixed(2)),
    accentContrastRatio: Number(contrastRatio(accent, onAccent).toFixed(2)),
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
    contrast: baseSeeds.contrast,
  }, targetScheme);
}

export function isNormalizedSkin(skin) {
  return Boolean(skin && typeof skin === "object" && NORMALIZED_SKINS.has(skin));
}

export function cloneSkin(skin) {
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
    sound: { ...s.sound },
  };
}

export function normalizeSkin(raw = {}) {
  if (raw && typeof raw === "object" && NORMALIZED_SKINS.has(raw)) return raw;
  const src = asObj(raw);
  const id = sanitizeSkinId(src.id, "custom-skin");
  const pal = asObj(src.palette);
  const hasL = Boolean(pal.light && typeof pal.light === "object");
  const hasD = Boolean(pal.dark && typeof pal.dark === "object");
  const light = hasL ? derivePaletteFromSeeds(pal.light, "light") : (hasD ? deriveOppositeSeedPalette(pal.dark, "light") : derivePaletteFromSeeds({}, "light"));
  const dark = hasD ? derivePaletteFromSeeds(pal.dark, "dark") : (hasL ? deriveOppositeSeedPalette(pal.light, "dark") : derivePaletteFromSeeds({}, "dark"));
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
      customCodeFont: sanitizeCssFontName(ty.customCodeFont),
    },
    geometry: {
      radiusScale: pickSet(VALID_RADIUS_SCALES, ge.radiusScale, "default"),
      composerStyle: pickSet(VALID_COMPOSER_STYLES, ge.composerStyle, "default"),
      bubbleStyle: pickSet(VALID_BUBBLE_STYLES, ge.bubbleStyle, "default"),
      borderWeight: pickSet(VALID_BORDER_WEIGHTS, ge.borderWeight, "hairline"),
    },
    material: {
      surfaceStyle: pickSet(VALID_SURFACE_STYLES, ma.surfaceStyle, "solid"),
      sidebarOpacity: clampNum(ma.sidebarOpacity, 40, 100, 100),
      panelOpacity: clampNum(ma.panelOpacity, 50, 100, 100),
      composerOpacity: clampNum(ma.composerOpacity, 55, 100, 100),
      readingPlate: ma.readingPlate === true,
      readingPlateOpacity: clampNum(ma.readingPlateOpacity, 65, 98, 90),
      glassBlurPx: clampNum(ma.glassBlurPx, 0, 28, 14),
      homeExpressive: ma.homeExpressive !== false,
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
      vignette: clampNum(wp.vignette, 0, 60, 18),
    },
    sticker: {
      enabled: st.enabled === true,
      blobId: cleanBlobId(st.blobId),
      assetName: sanitizeShortText(st.assetName, 120, ""),
      position: pickSet(VALID_STICKER_POSITIONS, st.position, "bottom-right"),
      sizePx: clampNum(st.sizePx, 72, 280, 148),
      opacity: clampNum(st.opacity, 15, 100, 88),
    },
    ambient: {
      effect: pickSet(VALID_AMBIENT_EFFECTS, am.effect, "none"),
      intensity: clampNum(am.intensity, 10, 100, 50),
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
      errorAssetName: sanitizeShortText(so.errorAssetName, 120, ""),
    },
    customCss: typeof src.customCss === "string" ? src.customCss.slice(0, 20 * 1024) : "",
    updatedAt: typeof src.updatedAt === "string" ? src.updatedAt : "",
  };
  NORMALIZED_SKINS.add(out);
  return out;
}

export function normalizePreferences(raw = {}) {
  const src = asObj(raw);
  const favs = Array.isArray(src.favoriteSkinIds)
    ? [...new Set(src.favoriteSkinIds.map((id) => sanitizeSkinId(id, "")).filter(Boolean))].slice(0, 64)
    : [];
  return {
    accentOverrideMode: src.accentOverrideMode === "tweaks" ? "tweaks" : "skin",
    quickSwitcherMode: ["auto", "always", "hidden"].includes(src.quickSwitcherMode) ? src.quickSwitcherMode : "auto",
    quickSwitcherCollapsed: src.quickSwitcherCollapsed === true,
    favoriteSkinIds: favs,
    recentSkinIds: Array.isArray(src.recentSkinIds)
      ? [...new Set(src.recentSkinIds.map((id) => sanitizeSkinId(id, "")).filter(Boolean))].slice(0, 3)
      : [],
    readingFont: ["default", "serif", "humanist", "mono"].includes(src.readingFont) ? src.readingFont : "skin",
    soundMuted: src.soundMuted === true,
    dismissedOnboarding: src.dismissedOnboarding === true,
    composerEffect: src.composerEffect === "snow" ? "snow" : "none",
  };
}

export function getActiveMediaFlags(skin) {
  const wp = skin?.wallpaper;
  const st = skin?.sticker;
  const so = skin?.sound;
  const soundCustom = so?.enabled === true && so?.preset === "custom";
  return {
    wallpaper: wp?.mode === "blob",
    sticker: st?.enabled === true,
    soundCustom,
    soundStart: soundCustom && so?.onStart !== false,
    soundComplete: soundCustom && so?.onComplete !== false,
    soundApproval: soundCustom && so?.onApproval !== false,
    soundError: soundCustom && so?.onError !== false,
  };
}

function stripMediaFields(raw = {}, { includeBlobIds = false, includeAssetNames = true, stripDisabledOnly = false, clearUnbundled = false } = {}) {
  const src = asObj(raw);
  const wp = { ...asObj(src.wallpaper) };
  const st = { ...asObj(src.sticker) };
  const so = { ...asObj(src.sound) };
  const flags = getActiveMediaFlags({ wallpaper: wp, sticker: st, sound: so });

  if (!flags.wallpaper || (!stripDisabledOnly && !includeBlobIds)) wp.blobId = "";
  if (!flags.wallpaper || (!stripDisabledOnly && !includeAssetNames)) wp.assetName = "";

  if (!flags.sticker || (!stripDisabledOnly && !includeBlobIds)) st.blobId = "";
  if (!flags.sticker || (!stripDisabledOnly && !includeAssetNames)) st.assetName = "";

  const soundSlots = [
    ["soundStart", "startBlobId", "startAssetName"],
    ["soundComplete", "completeBlobId", "completeAssetName"],
    ["soundApproval", "approvalBlobId", "approvalAssetName"],
    ["soundError", "errorBlobId", "errorAssetName"],
  ];
  for (const [flagKey, blobKey, nameKey] of soundSlots) {
    const active = flags[flagKey];
    if (!active || (!stripDisabledOnly && !includeBlobIds)) so[blobKey] = "";
    if (!active || (!stripDisabledOnly && !includeAssetNames)) so[nameKey] = "";
  }

  if (clearUnbundled) {
    if (wp.mode === "blob") wp.mode = "none";
    if (st.enabled === true) st.enabled = false;
    if (so.preset === "custom") {
      so.enabled = false;
      so.preset = "none";
    }
  }

  return { ...src, wallpaper: wp, sticker: st, sound: so };
}

export function summarizeSkinExportAssets(skin) {
  const flags = getActiveMediaFlags(skin);
  const hasStr = (v) => typeof v === "string" && v.trim().length > 0;
  const includedLabels = [];
  const missingLabels = [];
  const soundCueLabels = [
    [flags.soundStart, "开始提示音", skin?.sound?.startBlobId, skin?.sound?.startAssetName],
    [flags.soundComplete, "完成提示音", skin?.sound?.completeBlobId, skin?.sound?.completeAssetName],
    [flags.soundApproval, "审批提示音", skin?.sound?.approvalBlobId, skin?.sound?.approvalAssetName],
    [flags.soundError, "错误提示音", skin?.sound?.errorBlobId, skin?.sound?.errorAssetName],
  ];

  if (flags.wallpaper) {
    if (hasStr(skin?.wallpaper?.blobId)) includedLabels.push("壁纸");
    else missingLabels.push("壁纸");
  }
  if (flags.sticker) {
    if (hasStr(skin?.sticker?.blobId)) includedLabels.push("立绘");
    else missingLabels.push("立绘");
  }
  let soundIncludedCount = 0;
  for (const [active, label, blobId, assetName] of soundCueLabels) {
    if (!active) continue;
    if (hasStr(blobId)) soundIncludedCount += 1;
    else if (hasStr(assetName)) missingLabels.push(label);
  }
  if (soundIncludedCount > 0) {
    includedLabels.push(`提示音（${soundIncludedCount}）`);
  }

  let summaryText;
  if (skin?.id === OFFICIAL_SKIN_ID) {
    summaryText = "当前是官方原版，切换任意皮肤后即可分享或导出。";
  } else if (missingLabels.length > 0) {
    summaryText = `导出受阻：已开启的${missingLabels.join("、")}素材缺失，请重新上传或关闭后再导出。`;
  } else if (includedLabels.length > 0) {
    summaryText = `本次 ZIP 将包含：${includedLabels.join("、")}。已关闭或未启用的素材不会导出。`;
  } else {
    summaryText = "本次 ZIP 仅含配色与参数，不包含壁纸、立绘或自定义提示音。";
  }

  return {
    wallpaper: flags.wallpaper,
    sticker: flags.sticker,
    soundCustom: flags.soundCustom,
    includedLabels,
    missingLabels,
    summaryText,
  };
}

export function uniqueImportedSkin(skin, takenIds = []) {
  const cleaned = cloneSkin(stripMediaFields(skin, { stripDisabledOnly: true }));
  const taken = new Set([OFFICIAL_SKIN_ID, ...Array.from(takenIds, (id) => sanitizeSkinId(id, ""))]);
  const baseId = sanitizeSkinId(cleaned.id, "custom-skin");
  for (let n = 2; taken.has(cleaned.id); n += 1) {
    const suffix = `-${n}`;
    cleaned.id = `${baseId.slice(0, 48 - suffix.length).replace(/-+$/, "")}${suffix}`;
  }
  cleaned.builtin = false;
  cleaned.tier = "custom";
  return cleaned;
}

export function serializeSkinForExport(skin, { includeBlobIds = false, includeAssetNames = true, clearUnbundled = false } = {}) {
  const clone = stripMediaFields(cloneSkin(skin), { includeBlobIds, includeAssetNames, clearUnbundled });
  clone.builtin = false;
  return clone;
}

export function encodeSkinShareCode(skin) {
  const payload = serializeSkinForExport(skin, { includeBlobIds: false, includeAssetNames: false, clearUnbundled: true });
  delete payload.updatedAt;
  return `${SKIN_SHARE_PREFIX}${utf8ToBase64Url(JSON.stringify(payload))}`;
}

function unwrapCodeFence(rawText) {
  const trimmed = String(rawText || "").trim();
  const fence = trimmed.match(/^```[a-zA-Z0-9_-]*\s*\n?([\s\S]*?)\n?```$/);
  return fence ? fence[1].trim() : trimmed;
}

function parseJsonLenient(text) {
  try { return JSON.parse(text); } catch {}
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
    if (ch === '"') { inStr = true; out += ch; continue; }
    if (ch === "/" && next === "/") { while (i < text.length && text[i] !== "\n") i += 1; out += "\n"; continue; }
    if (ch === "/" && next === "*") { i += 2; while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i += 1; i += 1; continue; }
    out += ch;
  }
  return JSON.parse(out.replace(/,\s*([}\]])/g, "$1"));
}

function buildImportedSkin({ idPrefix, name, subtitle, author, variant, seeds, tags, extra = {} }) {
  const primary = derivePaletteFromSeeds(seeds, variant);
  const opposite = deriveOppositeSeedPalette(seeds, variant === "dark" ? "light" : "dark");
  const id = sanitizeSkinId(`${idPrefix}-${name}-${Date.now().toString(36).slice(-4)}`, `${idPrefix}-imported`);
  return normalizeSkin({
    id, name, subtitle, author, tier: "custom", tags, appearance: variant,
    palette: variant === "dark" ? { light: opposite, dark: primary } : { light: primary, dark: opposite },
    ...extra,
  });
}

export function parseCodexThemeString(rawText, { fallbackName = "Codex 导入主题" } = {}) {
  const trimmed = unwrapCodeFence(rawText);
  if (!trimmed) return { ok: false, error: "主题文本为空，请粘贴后再试" };
  let parsed;
  try { parsed = parseJsonLenient(trimmed.startsWith(CODEX_THEME_PREFIX) ? trimmed.slice(CODEX_THEME_PREFIX.length).trim() : trimmed); }
  catch { return { ok: false, error: "Codex 主题 JSON 格式无效，请检查是否复制完整" }; }
  if (!parsed?.theme || typeof parsed.theme !== "object") return { ok: false, error: "缺少 Codex 主题核心字段（theme）" };

  const t = parsed.theme, sem = asObj(t.semanticColors), fonts = asObj(t.fonts);
  const bgHex = normalizeColor(t.surface || t.bg || t.background, "");
  const variant = parsed.variant === "light" || parsed.variant === "dark" ? parsed.variant : (isLightColor(bgHex || "#1e1e2e") ? "light" : "dark");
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
        warning: sem.skill,
      },
      extra: {
        typography: { uiFont: uiFont ? "custom" : "default", transcriptFont: uiFont ? "custom" : "default", codeFont: codeFont ? "custom" : "default", customUiFont: uiFont, customTranscriptFont: uiFont, customCodeFont: codeFont },
        geometry: { radiusScale: "soft", composerStyle: glass ? "floating" : "default" },
        material: { surfaceStyle: glass ? "glass" : "solid", sidebarOpacity: glass ? 86 : 100, composerOpacity: glass ? 90 : 100 },
      },
    }),
  };
}

function findVsCodeTokenColor(tokenColors, targetScopes) {
  if (!Array.isArray(tokenColors)) return "";
  for (const rule of tokenColors) {
    const fg = rule?.settings?.foreground;
    if (!fg) continue;
    const scopes = Array.isArray(rule.scope) ? rule.scope : (typeof rule.scope === "string" ? rule.scope.split(",").map((s) => s.trim()) : []);
    if (scopes.some((sc) => targetScopes.some((t) => sc === t || sc.startsWith(`${t}.`)))) return fg;
  }
  return "";
}

export function parseVsCodeThemeJson(parsed, { fallbackName = "VS Code 导入主题" } = {}) {
  if (!parsed?.colors || typeof parsed.colors !== "object") return { ok: false, error: "缺少 VS Code 主题 colors 字段" };
  const c = parsed.colors;
  const pick = (keys, bg = "") => {
    for (const k of keys) {
      if (typeof c[k] === "string" && c[k].trim()) {
        const hex = normalizeColor(c[k], "", bg);
        if (hex) return hex;
      }
    }
    return "";
  };
  const typeRaw = String(parsed.type || "").toLowerCase();
  const bg = pick(["editor.background", "sideBar.background", "panel.background"]) || (typeRaw.includes("light") ? "#ffffff" : "#1e1e2e");
  const variant = typeRaw.includes("light") ? "light" : (typeRaw.includes("dark") ? "dark" : (isLightColor(bg) ? "light" : "dark"));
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
        syntaxComment: findVsCodeTokenColor(tc, ["comment"]),
      },
      extra: { geometry: { radiusScale: "soft", composerStyle: "floating" } },
    }),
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

export function parseBase16Theme(rawInput, { fallbackName = "Base16 配色" } = {}) {
  const obj = rawInput && typeof rawInput === "object" ? rawInput : (typeof rawInput === "string" ? parseYamlLikePalette(rawInput) : null);
  if (!obj) return { ok: false, error: "未检测到 Base16 / Base24 色板字段（base00–base0F）" };
  const pal = obj.palette && (obj.palette.base00 || obj.palette.BASE00) ? obj.palette : obj;
  const b = (k) => normalizeColor(pal[k] ?? pal[k.toUpperCase()], "");
  const bg = b("base00"), text = b("base05") || b("base06"), accent = b("base0D") || b("base16") || b("base0E") || b("base0C") || b("base08");
  if (!bg || (!text && !accent)) return { ok: false, error: "Base16 / Base24 色板缺少 base00 / base05 / base0D 核心色值" };

  const isBase24 = Boolean(b("base10") || b("base11") || b("base12") || b("base16") || b("base17"));
  const variant = obj.variant === "light" || obj.variant === "dark" ? obj.variant : (isLightColor(bg) ? "light" : "dark");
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
        sidebarBg: b("base10") || b("base01") || undefined,
        surfaceCard: b("base01") || undefined,
        surfaceRaised: b("base02") || undefined,
        composerBg: b("base01") || undefined,
        userBubbleBg: b("base02") || undefined,
        line: b("base02") || b("base03") || undefined,
        text: text || (variant === "dark" ? "#e6edf6" : "#181a1f"),
        textMuted: b("base04") || b("base03") || undefined,
        accent: accent || (variant === "dark" ? "#5899ff" : "#2563eb"),
        codeBg: b("base10") || b("base01") || undefined,
        danger: b("base12") || b("base08") || undefined,
        diffDel: b("base12") || b("base08") || undefined,
        syntaxNumber: b("base09") || undefined,
        warning: b("base13") || b("base0A") || undefined,
        success: b("base14") || b("base0B") || undefined,
        diffAdd: b("base14") || b("base0B") || undefined,
        syntaxString: b("base14") || b("base0B") || undefined,
        syntaxFunction: b("base16") || b("base0D") || b("base0C") || undefined,
        syntaxKeyword: b("base17") || b("base0E") || undefined,
        syntaxComment: b("base03") || undefined,
      },
    }),
  };
}

export const parseBase24Theme = parseBase16Theme;

function parseSimplePaletteObject(parsed) {
  const bg = normalizeColor(parsed.bg || parsed.background || parsed.surface, "");
  const accent = normalizeColor(parsed.accent || parsed.primary || parsed.brand, "");
  const text = normalizeColor(parsed.text || parsed.foreground || parsed.ink, "");
  if (!bg && !accent) return null;
  const resolvedBg = bg || (isLightColor(text || "#ffffff") ? "#14161c" : "#ffffff");
  const variant = parsed.appearance === "light" || parsed.appearance === "dark" ? parsed.appearance : (isLightColor(resolvedBg) ? "light" : "dark");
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
      accent: accent || (variant === "dark" ? "#5899ff" : "#2563eb"),
    },
  });
}

export function decodeSkinShareCode(rawText, { keepAssetNames = false } = {}) {
  const trimmed = unwrapCodeFence(rawText);
  if (!trimmed) return { ok: false, error: "内容为空：请粘贴分享码、Codex / VS Code / Base16 主题或 JSON" };
  if (trimmed.startsWith(CODEX_THEME_PREFIX)) return parseCodexThemeString(trimmed);
  if (trimmed.startsWith(SKIN_SHARE_PREFIX)) {
    try {
      const parsed = JSON.parse(base64UrlToUtf8(trimmed.slice(SKIN_SHARE_PREFIX.length).trim()));
      if (!parsed || typeof parsed !== "object") return { ok: false, error: "分享码内容不是有效的皮肤对象" };
      return {
        ok: true,
        source: "kimi-skin-v1",
        skin: normalizeSkin(stripMediaFields({ ...parsed, builtin: false, tier: "custom" }, { includeBlobIds: false, includeAssetNames: keepAssetNames, clearUnbundled: !keepAssetNames })),
      };
    } catch {
      return { ok: false, error: "分享码解码失败，请确认已复制完整（以 kimi-skin-v1: 开头）" };
    }
  }
  if (trimmed.startsWith("{")) {
    let parsed;
    try { parsed = parseJsonLenient(trimmed); }
    catch { return { ok: false, error: "JSON 格式有误，请检查括号与引号是否完整" }; }
    if (!parsed || typeof parsed !== "object") return { ok: false, error: "JSON 内容必须是一个对象" };
    if (parsed.theme && !parsed.palette) return parseCodexThemeString(trimmed);
    if (parsed.colors && typeof parsed.colors === "object" && !parsed.palette) return parseVsCodeThemeJson(parsed);
    if (parsed.base00 || parsed.BASE00 || parsed.palette?.base00 || parsed.palette?.BASE00) return parseBase16Theme(parsed);
    if (parsed.palette || parsed.customCss || parsed.format === SKIN_FORMAT) {
      return {
        ok: true,
        source: "json",
        skin: normalizeSkin(stripMediaFields({ ...parsed, builtin: false, tier: "custom" }, { includeBlobIds: false, includeAssetNames: keepAssetNames, clearUnbundled: !keepAssetNames })),
      };
    }
    const simple = parseSimplePaletteObject(parsed);
    if (simple) return { ok: true, source: "palette-json", skin: simple };
    if (parsed.name) {
      return {
        ok: true,
        source: "json",
        skin: normalizeSkin(stripMediaFields({ ...parsed, builtin: false, tier: "custom" }, { includeBlobIds: false, includeAssetNames: keepAssetNames, clearUnbundled: !keepAssetNames })),
      };
    }
    return { ok: false, error: "未识别到皮肤配色字段（支持 skin.json、VS Code colors、Codex theme 或 Base16 色板）" };
  }
  if (/(?:^|\n)\s*base00\s*:/i.test(trimmed)) return parseBase16Theme(trimmed);
  return { ok: false, error: "无法识别该格式：支持 kimi-skin-v1:...、codex-theme-v1:{...}、VS Code 主题 JSON、Base16/Base24 YAML/JSON 或 skin.json" };
}

export function buildAiSkinPromptTemplate() {
  return [
    "请帮我为 KimiCode+「外观与皮肤」设计一套专属主题皮肤，并直接输出合法 JSON（用 ```json 包裹），我粘贴回「导入」页即可生效。",
    "",
    "我的风格需求：【替换为想要的风格，如：京都抹茶和纸 / 赛博雨夜 / 奶油拿铁 / 红白机复古】",
    "设计要求：同时提供 palette.light 与 palette.dark，保证文字清晰易读，界面层次分明；customCss 禁止 @import 或外链 URL。",
    "",
    JSON.stringify({
      format: SKIN_FORMAT, schemaVersion: SKIN_SCHEMA_VERSION, id: "my-custom-skin", name: "我的专属皮肤",
      subtitle: "一句话描述皮肤氛围", author: "我", appearance: "auto",
      palette: {
        light: { bg: "#fbf8f3", sidebarBg: "#f2ede4", surface: "#efe8dc", composerBg: "#fffdf9", userBubbleBg: "#ece2d4", text: "#1f1b16", accent: "#c65d3b" },
        dark: { bg: "#171614", sidebarBg: "#11100e", surface: "#211f1c", composerBg: "#201e1b", userBubbleBg: "#2c2823", text: "#f2eee6", accent: "#e28362" },
      },
      typography: { uiFont: "humanist", transcriptFont: "serif", codeFont: "jetbrains" },
      geometry: { radiusScale: "soft", composerStyle: "floating", bubbleStyle: "pill", borderWeight: "hairline" },
      material: { surfaceStyle: "glass", sidebarOpacity: 88, composerOpacity: 92, readingPlate: true, readingPlateOpacity: 90, homeExpressive: true },
      wallpaper: { mode: "procedural", procedural: "aurora-glass", opacity: 88, dimOpacity: 20, vignette: 16 },
      ambient: { effect: "stardust", intensity: 40 }, customCss: "",
    }, null, 2),
  ].join("\n");
}

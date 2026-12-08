import densityCss from "../styles/density.css";
import sidebarCss from "../styles/sidebar.css";
import typographyCss from "../styles/typography.css";
import { inspectHexInput, sanitizeHex } from "./contrast.js";
import { VALID_PRESETS, resolveAccentPalette } from "./palette.js";
import { buildComposerEffectCss, buildSkinStylesheet, clearSkinStylesheetCache } from "./skin-css.js";
import { OFFICIAL_SKIN_ID, normalizePreferences } from "./skin-schema.js";

export const CONFIG_KEYS = Object.freeze([
  "widescreen",
  "chatMaxWidth",
  "sidebarTidy",
  "accentPreset",
  "customAccentHex",
  "compactDensity",
  "subtleCodeFontScale",
  "bodyFontScale",
  "density",
  "cornerStyle",
]);

export const CONFIG_KEY_SET = new Set(CONFIG_KEYS);

export const DEFAULT_CONFIG = Object.freeze({
  widescreen: false,
  chatMaxWidth: 1160,
  sidebarTidy: false,
  accentPreset: "default",
  customAccentHex: "",
  compactDensity: false,
  subtleCodeFontScale: 100,
  bodyFontScale: 100,
  density: "default",
  cornerStyle: "default",
});

const STYLESHEET_CACHE = new Map();
const MAX_STYLESHEET_CACHE = 96;

export function clearStylesheetCache() {
  STYLESHEET_CACHE.clear();
  clearSkinStylesheetCache();
}

function clampInt(value, min, max, fallback) {
  if (value === "" || value === null || value === undefined) return fallback;
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

export function normalizeConfig(raw, options = {}) {
  const source = raw && typeof raw === "object" ? raw : {};
  const presetRaw = typeof source.accentPreset === "string" ? source.accentPreset.trim() : "";
  const accentPreset = VALID_PRESETS.has(presetRaw) ? presetRaw : DEFAULT_CONFIG.accentPreset;
  const hexCheck = inspectHexInput(source.customAccentHex);
  const fallbackHex = sanitizeHex(options.fallbackCustomAccentHex);
  const customAccentHex = hexCheck.valid
    ? hexCheck.normalized
    : (hexCheck.status === "invalid" && fallbackHex ? fallbackHex : "");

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
    cornerStyle: ["default", "soft", "square"].includes(source.cornerStyle) ? source.cornerStyle : DEFAULT_CONFIG.cornerStyle,
  };
}

export function evaluateConfigInput(raw, { lastValidCustomHex = "" } = {}) {
  const source = raw && typeof raw === "object" ? raw : {};
  const hexInspection = inspectHexInput(source.customAccentHex);
  const fallbackHex = sanitizeHex(lastValidCustomHex);
  const config = normalizeConfig(source, { fallbackCustomAccentHex: fallbackHex });
  return {
    config,
    hexInspection,
    usedFallbackHex: hexInspection.status === "invalid" && Boolean(fallbackHex),
    densityPlan: resolveDensityPlan(config),
    palette: resolveAccentPalette(config),
  };
}

export function configsEqual(a, b) {
  if (!a || !b) return false;
  for (const key of CONFIG_KEYS) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}

export function isDefaultConfig(config) {
  return configsEqual(normalizeConfig(config), DEFAULT_CONFIG);
}

export function resolveDensityPlan(config) {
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
      sidebarCompact: false,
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
      sidebarCompact: true,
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
      sidebarCompact: true,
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
    sidebarCompact: false,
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
    `  --color-text-on-accent: var(--ekdp-tweaks-on-accent);`,
  ].join("\n");
}

export function buildAccentCss(palette) {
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

export function buildWidescreenCss(widthPx) {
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

export function buildDensityCss(plan) {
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
    densityCss.trim(),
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

export function buildTypographyCss(config) {
  const normalized = normalizeConfig(config);
  const bodyChanged = normalized.bodyFontScale !== 100;
  const codeChanged = normalized.subtleCodeFontScale !== 100;
  if (!bodyChanged && !codeChanged) return "";

  const bodyFactor = (normalized.bodyFontScale / 100).toFixed(2);
  const codeFactor = (normalized.subtleCodeFontScale / 100).toFixed(2);
  const effectiveCodeFactor = ((normalized.bodyFontScale * normalized.subtleCodeFontScale) / 10000).toFixed(2);
  const parts = [];

  if (bodyChanged) {
    parts.push(`html:root :is(.chat-main, .chat) {
  --ekdp-tweaks-body-scale: ${bodyFactor};
  --ekdp-tweaks-body-size: calc(var(--text-base, 14px) * ${bodyFactor});
}`);
    parts.push(`html:root :is(.chat-main, .chat) :is(.a-msg, .u-turn) :is(p, li, blockquote, dd, dt) {
  font-size: calc(var(--text-base, 14px) * ${bodyFactor});
}`);
    parts.push(typographyCss.trim());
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

export function buildCornerCss(cornerStyle) {
  if (cornerStyle !== "soft" && cornerStyle !== "square") return "";
  const radius = cornerStyle === "soft" ? "18px" : "4px";
  return `html:root :is(.chat-main, .chat) {
  --ekdp-tweaks-radius: ${radius};
}
html:root :is(.chat-main, .chat) :is(.composer, .composer-wrap, .composer-box, .composer-shell, pre, .code-block) {
  border-radius: ${radius};
}`;
}

export function buildStylesheet(rawConfig, options = {}) {
  const config = normalizeConfig(rawConfig);
  const includeAccent = options.includeAccent !== false;
  const cacheKey = `${includeAccent ? 1 : 0}|${config.widescreen ? 1 : 0}|${config.chatMaxWidth}|${config.sidebarTidy ? 1 : 0}|${config.accentPreset}|${config.customAccentHex}|${config.compactDensity ? 1 : 0}|${config.subtleCodeFontScale}|${config.bodyFontScale}|${config.density}|${config.cornerStyle}`;
  const cached = STYLESHEET_CACHE.get(cacheKey);
  if (cached !== undefined) return cached;

  const parts = [];
  if (config.widescreen) parts.push(buildWidescreenCss(config.chatMaxWidth));
  if (config.sidebarTidy) parts.push(sidebarCss.trim());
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

export function buildCompositeStylesheet({
  tweaksConfig,
  skin = null,
  preferences = null,
  assetUrls = null,
  useHotVarDefaults = false,
} = {}) {
  const normalizedTweaks = tweaksConfig === DEFAULT_CONFIG ? DEFAULT_CONFIG : normalizeConfig(tweaksConfig);
  const composerEffect = preferences?.composerEffect === "snow" ? "snow" : "none";
  const composerFxCss = buildComposerEffectCss(composerEffect);
  const hasNonOfficialSkin = Boolean(skin && skin.id && skin.id !== OFFICIAL_SKIN_ID);
  if (!hasNonOfficialSkin) {
    const baseCss = buildStylesheet(normalizedTweaks);
    const combined = baseCss && composerFxCss ? `${baseCss}\n${composerFxCss}` : (baseCss || composerFxCss);
    return {
      css: combined,
      skinActive: false,
      wallpaperActive: false,
      composerEffect,
      sanitizedCustomCss: { css: "", warnings: [], blockedCount: 0, truncated: false },
      hotVars: null,
    };
  }

  const accentOverrideMode = preferences?.accentOverrideMode === "tweaks" ? "tweaks" : "skin";
  const skinResult = buildSkinStylesheet({
    skin,
    tweaksConfig: normalizedTweaks,
    preferences,
    assetUrls,
    useHotVarDefaults,
  });
  const tweaksCss = normalizedTweaks === DEFAULT_CONFIG
    ? ""
    : buildStylesheet(normalizedTweaks, { includeAccent: accentOverrideMode === "tweaks" });

  const combined = [composerFxCss, skinResult.css, tweaksCss].filter(Boolean).join("\n");

  return {
    css: combined,
    skinActive: true,
    wallpaperActive: skinResult.wallpaperActive,
    composerEffect,
    sanitizedCustomCss: skinResult.sanitizedCustomCss,
    hotVars: skinResult.hotVars,
  };
}

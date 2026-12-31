import { ANTI_LOCKOUT_CSS, sanitizeCustomCss } from "./css-sanitizer.js";
import { hexToRgba, mixHex } from "./contrast.js";
import { resolveReadableTokens } from "./readability.js";
import { OFFICIAL_SKIN_ID, normalizePreferences, normalizeSkin } from "./skin-schema.js";

const FONT_STACKS = {
  ui: {
    humanist: '"Inter","SF Pro Text","PingFang SC","Noto Sans SC","Microsoft YaHei UI",system-ui,sans-serif',
    serif: '"Newsreader","Source Serif 4","Songti SC","Noto Serif SC",Georgia,serif',
    mono: '"JetBrains Mono","SF Mono","Cascadia Mono",Menlo,Consolas,monospace',
  },
  code: {
    jetbrains: '"JetBrains Mono","SF Mono",Menlo,Consolas,monospace',
    fira: '"Fira Code","Cascadia Code","SF Mono",Menlo,monospace',
    mono: 'ui-monospace,"SF Mono",Menlo,Consolas,monospace',
  },
};

const RADIUS_TABLES = {
  sharp: ["2px", "3px", "4px", "6px", "8px", "8px"],
  soft: ["6px", "8px", "12px", "16px", "20px", "22px"],
  superellipse: ["6px", "10px", "14px", "18px", "24px", "30px"],
};

export const SKIN_HOT_VAR_NAMES = Object.freeze([
  "--ekds-wp-opacity", "--ekds-wp-blur", "--ekds-wp-inset", "--ekds-wp-dim",
  "--ekds-wp-home-dim", "--ekds-wp-vignette", "--ekds-wp-home-vignette",
  "--ekds-wp-pos-x", "--ekds-wp-pos-y", "--ekds-sidebar-alpha",
  "--ekds-panel-alpha", "--ekds-composer-alpha", "--ekds-reading-alpha",
  "--ekds-reading-bubble-alpha",
]);

const SKIN_CSS_CACHE = new Map();
let SKIN_REF_CACHE = new WeakMap();
const MAX_SKIN_CSS_CACHE = 96;
let skinCacheHits = 0;
let skinCacheMisses = 0;

export function clearSkinStylesheetCache() {
  SKIN_CSS_CACHE.clear();
  SKIN_REF_CACHE = new WeakMap();
  skinCacheHits = 0;
  skinCacheMisses = 0;
}

export function getSkinStylesheetCacheStats() {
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

export function computeSkinHotVars(skin) {
  if (!skin || skin.id === OFFICIAL_SKIN_ID) return null;
  const wp = skin.wallpaper || {};
  const mat = skin.material || {};
  const blurPx = Number(wp.blurPx) || 0;
  const dim = Number(wp.dimOpacity ?? 24);
  const vignette = Number(wp.vignette ?? 18) / 100;
  const readingAlpha = Number(mat.readingPlateOpacity ?? 90);
  return {
    "--ekds-wp-opacity": ((Number(wp.opacity ?? 92)) / 100).toFixed(2),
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
    "--ekds-reading-bubble-alpha": `${Math.min(98, readingAlpha + 4)}%`,
  };
}

// Compact data-driven variable mapping: [propList, valueResolver]
const VAR_GROUPS = [
  [["color-bg", "color-surface-sunken", "paper", "surface-sunken", "ekdp-bg", "ekds-bg"], (t) => t.bg],
  [["color-bg-secondary", "color-surface", "color-well", "panel", "surface", "ekdp-bg-secondary"], (t) => t.surface],
  [["color-bg-elevated", "color-surface-raised", "color-surface-elevated", "color-surface-overlay", "panel2", "surface-raised", "ekdp-surface", "ekdp-surface-elevated", "ekds-surface"], (t) => t.surfaceRaised],
  [["color-sidebar-bg"], (t) => t.sidebarBg],
  [["color-composer-bg", "ekd-composer-bg"], (t) => t.composerBg],
  [["color-composer-focus-line", "ekd-composer-focus", "markdown-quote-rule-color"], (t) => t.accentLine],
  [["color-user-bubble-bg"], (t) => t.userBubbleBg],
  [["color-text", "color-text-primary", "text-primary", "color-fg", "fg", "color-send-bg", "markdown-text-color", "ink", "ekdp-text", "ekds-text"], (t) => t.text],
  [["color-send-icon"], (t) => t.sendIcon ?? t.bg],
  [["color-text-strong", "ink-strong"], (t, d) => t.textStrong ?? (d ? "#ffffff" : t.text)],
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
  [["markdown-syntax-comment-color"], (t) => t.syntaxComment],
];

const ACCENT_GROUPS = [
  [["color-accent", "blue", "accent", "ekdp-accent", "ekds-accent"], (t) => t.accent],
  [["color-accent-hover", "accent-hover"], (t) => t.accentHover],
  [["color-accent-soft", "accent-soft"], (t) => t.accentSoft],
  [["color-accent-bd", "accent-line"], (t) => t.accentLine],
  [["color-text-on-accent", "ekdp-text-on-accent"], (t) => t.onAccent],
  [["accent-ink"], (t) => t.accentInk],
];

function emitVarGroups(groups, t, isDark, out) {
  for (const [names, fn] of groups) {
    const val = fn(t, isDark);
    for (const n of names) out.push(`--${n}:${val};`);
  }
}

function buildSchemeTokenLines(t, scheme, includeAccent) {
  const d = scheme === "dark";
  const r = resolveReadableTokens(t, scheme);
  const resolved = {
    ...t,
    text: r.text,
    textMuted: r.textMuted,
    textStrong: r.textStrong,
    sendIcon: r.sendIcon,
    link: r.link,
    syntaxString: r.syntaxString,
    syntaxKeyword: r.syntaxKeyword,
    syntaxFunction: r.syntaxFunction,
    syntaxNumber: r.syntaxNumber,
    syntaxComment: r.syntaxComment,
    diffAdd: r.diffAdd,
    diffDel: r.diffDel,
  };
  const lineStrong = mixHex(r.text, t.bg, d ? 0.3 : 0.28);
  const hoverBg = hexToRgba(r.text, d ? 0.06 : 0.045);
  const selectedBg = hexToRgba(t.accent, d ? 0.16 : 0.1);
  const selectedHover = hexToRgba(t.accent, d ? 0.22 : 0.15);
  const textFaint = mixHex(r.textMuted, t.bg, 0.74);
  const inlineCode = hexToRgba(r.text, d ? 0.1 : 0.06);
  const out = [];
  emitVarGroups(VAR_GROUPS, resolved, d, out);
  out.push(
    `--color-bg-translucent:${hexToRgba(t.bg, 0.74)};`,
    `--color-menu-bg:${hexToRgba(t.surfaceRaised, 0.96)};`,
    `--color-composer-line:${hexToRgba(r.text, d ? 0.16 : 0.14)};`,
    `--color-inline-code-bg:${inlineCode};--markdown-inline-code-background:${inlineCode};`,
    `--color-text-faint:${textFaint};--ink-faint:${textFaint};--ekdp-text-muted:${textFaint};--ekds-faint:${textFaint};`,
    `--color-line-strong:${lineStrong};--ekdp-border:${lineStrong};`,
    `--color-hover:${hoverBg};--ekdp-hover:${hoverBg};`,
    `--color-selected:${selectedBg};--color-selected-hover:${selectedHover};--color-active:${selectedHover};--ekdp-active:${selectedHover};`,
    `--color-diff-add-bg:${hexToRgba(t.diffAdd, r.diffAlpha)};--color-diff-del-bg:${hexToRgba(t.diffDel, r.diffAlpha)};`,
    `--markdown-code-header-background:${hexToRgba(t.codeBg, 0.94)};`,
    `--kbm-text:${r.text};--kbm-muted:${r.textMuted};--kbm-line:${t.line};--kbm-bg:${t.surfaceRaised};--kbm-hover:${hoverBg};--kbm-mark:${t.warning};--kbm-danger:${t.danger};`,
    `--ekdp-sidebar-fg:${r.sidebarText};`,
    `--ekdp-composer-fg:${r.composerText};--ekdp-composer-placeholder:${r.composerPlaceholder};--ekdp-composer-caret:${includeAccent ? r.composerCaret : r.composerText};`,
    `--ekdp-user-bubble-fg:${r.userBubbleText};--ekdp-user-bubble-muted:${r.userBubbleMuted};--ekdp-user-bubble-link:${r.userBubbleLink};`,
    d
      ? `--ekdp-snow-core:${mixHex("#ffffff", t.accent, 0.88)};--ekdp-snow-halo:${hexToRgba(mixHex("#ffffff", t.accent, 0.6), 0.36)};`
      : `--ekdp-snow-core:${mixHex(t.accent, r.textMuted, 0.38)};--ekdp-snow-halo:${hexToRgba(mixHex(t.bg, "#ffffff", 0.45), 0.88)};`,
  );
  if (includeAccent) {
    emitVarGroups(ACCENT_GROUPS, t, d, out);
    out.push(
      `--p-selection:${hexToRgba(t.accent, d ? 0.28 : 0.2)};`,
      `--color-code-selection:${hexToRgba(t.accent, d ? 0.3 : 0.22)};`,
      `--kbm-accent:${t.accent};--kbm-accent-soft:${t.accentSoft};`,
    );
  }
  return out.join("");
}

function buildMonitorTokenLines(t, scheme, includeAccent) {
  const d = scheme === "dark";
  const r = resolveReadableTokens(t, scheme);
  const textTertiary = mixHex(r.surfaceMuted, t.surface, 0.82);
  const textQuaternary = mixHex(r.surfaceMuted, t.surface, 0.68);
  const out = [
    `color-scheme:${d ? "dark" : "light"};`,
    `--ksb-text:${r.surfaceText};`,
    `--ksb-text-secondary:${r.surfaceMuted};`,
    `--ksb-text-tertiary:${textTertiary};`,
    `--ksb-text-quaternary:${textQuaternary};`,
    `--ksb-fill-1:${hexToRgba(t.surface, d ? 0.9 : 0.88)};`,
    `--ksb-fill-2:${hexToRgba(t.surfaceRaised, 0.94)};`,
    `--ksb-fill-2-hover:${hexToRgba(t.accent, d ? 0.18 : 0.12)};`,
    `--ksb-surface:${t.surfaceRaised};`,
    `--ksb-border:${t.line};`,
    `--ksb-green:${t.success};--ksb-orange:${t.warning};--ksb-danger:${t.danger};`,
  ];
  if (includeAccent) {
    out.push(
      `--ksb-accent:${t.accent};--ksb-accent-hover:${t.accentHover};--ksb-accent-bg:${t.accentSoft};`,
    );
  }
  return out.join("");
}

function buildPaletteLayer(skin, includeAccent) {
  const lightVars = `color-scheme:light;${buildSchemeTokenLines(skin.palette.light, "light", includeAccent)}`;
  const darkVars = `color-scheme:dark;${buildSchemeTokenLines(skin.palette.dark, "dark", includeAccent)}`;
  const lightMonitorVars = buildMonitorTokenLines(skin.palette.light, "light", includeAccent);
  const darkMonitorVars = buildMonitorTokenLines(skin.palette.dark, "dark", includeAccent);
  const S = 'html[data-ekdp-skin-active="1"][data-ekdp-skin-id]';
  const TARGETS = ':is(.ekd-root,[data-ekdp-scheme],.ekdp-slot,.ekd-settings-mount,.settings-dialog,[data-ekdp-skin-studio="1"],[data-ekdp-skin-quick-switcher="1"])';
  const MONITOR = ':is(#ksb-widget,#ksb-walk)';
  const DARK_HTML = `:is([data-color-scheme="dark"],[data-theme="dark"],.dark,.theme-dark)`;
  const LIGHT_HTML = `:is([data-color-scheme="light"],[data-theme="light"],.light,.theme-light)`;
  const SYSTEM_HTML = `:not([data-color-scheme="light"]):not([data-color-scheme="dark"]):not([data-theme="light"]):not([data-theme="dark"]):not(.light):not(.dark):not(.theme-light):not(.theme-dark)`;

  // Universal readability guard: enforce explicit foreground, placeholder & caret contrast across
  // official host surfaces, settings dialogs, plugin slots, Monitor sidebar widget, user bubbles, and composer editors.
  const readabilityCss = `${S} body{background-color:var(--color-bg);color:var(--color-text);}
${S} :where(.settings-dialog,.ekd-settings-mount,.pt-shell,aside.session-info,[data-ekds-region="right-panel"]){background-color:var(--color-bg);color:var(--color-text);}
${S} :where(aside.side,.side,[data-ekds-region="sidebar"]){color:var(--ekdp-sidebar-fg,var(--color-text));}
${S} #ksb-widget{background:var(--ksb-fill-1)!important;border:1px solid var(--ksb-border);color:var(--ksb-text-secondary);}
${S} #ksb-widget .ksb-title{color:var(--ksb-text-secondary);}
${S} :where(.u-bub,.q-bub,[data-ekds-part="user-bubble"]){--color-text:var(--ekdp-user-bubble-fg);--color-text-primary:var(--ekdp-user-bubble-fg);--color-text-muted:var(--ekdp-user-bubble-muted);--color-text-secondary:var(--ekdp-user-bubble-muted);--color-link:var(--ekdp-user-bubble-link);color:var(--ekdp-user-bubble-fg);}
${S} :where(.u-bub,.q-bub,[data-ekds-part="user-bubble"]) :where(p,li){color:var(--ekdp-user-bubble-fg);}
${S} :where(.u-bub,.q-bub,[data-ekds-part="user-bubble"]) :where(a){color:var(--ekdp-user-bubble-link);}
${S} :where(.composer,.composer-card,.composer-wrap,.composer-box,.composer-shell,[data-ekds-region="composer"]){color:var(--ekdp-composer-fg,var(--color-text));caret-color:var(--ekdp-composer-caret,var(--color-accent));}
${S} :where(.composer,.composer-card,.composer-wrap,.composer-box,.composer-shell,[data-ekds-region="composer"]) :where(textarea,input:not([type="checkbox"]):not([type="radio"]),[contenteditable="true"],.ProseMirror,.tiptap,.ProseMirror p,.tiptap p,.ProseMirror li,.tiptap li){color:var(--ekdp-composer-fg,var(--color-text))!important;caret-color:var(--ekdp-composer-caret,var(--color-accent));}
${S} :where(.composer,.composer-card,.composer-wrap,.composer-box,.composer-shell,[data-ekds-region="composer"]) :where(textarea,input)::placeholder,${S} :where(.composer,.composer-card,.composer-wrap,.composer-box,.composer-shell,[data-ekds-region="composer"]) :where(.is-editor-empty,[data-placeholder])::before{color:var(--ekdp-composer-placeholder,var(--color-text-muted))!important;opacity:1;}`;

  if (skin.appearance === "light") {
    return `${S},${S} ${TARGETS},${S}${DARK_HTML},${S}${DARK_HTML} ${TARGETS}{${lightVars}}
${S} ${MONITOR},${S}${DARK_HTML} ${MONITOR}{${lightMonitorVars}}
${readabilityCss}`;
  }
  if (skin.appearance === "dark") {
    return `${S},${S} ${TARGETS},${S}${LIGHT_HTML},${S}${LIGHT_HTML} ${TARGETS}{${darkVars}}
${S} ${MONITOR},${S}${LIGHT_HTML} ${MONITOR}{${darkMonitorVars}}
${readabilityCss}`;
  }
  return `${S},${S} ${TARGETS},${S}${LIGHT_HTML},${S}${LIGHT_HTML} ${TARGETS}{${lightVars}}
${S} ${MONITOR},${S}${LIGHT_HTML} ${MONITOR}{${lightMonitorVars}}
${S}${DARK_HTML},${S}${DARK_HTML} ${TARGETS},${S} .ekd-root[data-color-scheme="dark"],${S} .ekd-root[data-color-scheme="dark"] ${TARGETS}{${darkVars}}
${S}${DARK_HTML} ${MONITOR},${S} .ekd-root[data-color-scheme="dark"] ${MONITOR}{${darkMonitorVars}}
@media(prefers-color-scheme:dark){${S}${SYSTEM_HTML},${S}${SYSTEM_HTML} ${TARGETS}{${darkVars}}${S}${SYSTEM_HTML} ${MONITOR}{${darkMonitorVars}}}
${readabilityCss}`;
}

export function buildComposerEffectCss(effect) {
  if (effect !== "snow") return "";
  // Scoped, snow-only geometry gate: keep the composer a positioning anchor so
  // the layer can hover over its top edge. Everything else stays official.
  return `:where(html[data-ekdp-composer-effect="snow"]){--ekdp-snow-core:rgba(100,116,139,.66);--ekdp-snow-halo:rgba(255,255,255,.88);}
:where(html[data-ekdp-composer-effect="snow"]:is([data-color-scheme="dark"],[data-theme="dark"],.dark,.theme-dark),html[data-ekdp-composer-effect="snow"][data-ekdp-effective-scheme="dark"]){--ekdp-snow-core:rgba(241,245,249,.94);--ekdp-snow-halo:rgba(226,232,240,.36);}
html[data-ekdp-composer-effect="snow"] :where(.composer-card,.composer,[data-ekds-region="composer"]){position:relative!important;overflow:visible!important;}
[data-ekdp-composer-fx="snow"]{position:absolute;left:24px;right:24px;bottom:calc(100% + 2px);height:108px;pointer-events:none;overflow:hidden;z-index:2;contain:strict;isolation:isolate;background:transparent;}
.ekdp-cfx-flake{position:absolute;top:-6px;left:clamp(12px,var(--cfx-x,50%),calc(100% - 32px));width:var(--cfx-s,3px);height:var(--cfx-s,3px);border-radius:999px;pointer-events:none;will-change:transform;opacity:var(--cfx-o,.46);background:var(--ekdp-snow-core,rgba(241,245,249,.92));animation:ekdp-cfx-drift-a var(--cfx-d,9s) linear var(--cfx-delay,0s) infinite;}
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
  const S = 'html[data-ekdp-skin-active="1"]';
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
  if (root.length) parts.push(`${S}{${root.join("")}}`);
  if (tr) parts.push(`${S} :is(.a-msg,.u-turn,[data-ekds-part="assistant-msg"]){font-family:${tr};}`);

  const comp = {
    floating: "border-radius:var(--radius-composer,24px);box-shadow:0 10px 28px -10px rgba(0,0,0,.22),0 0 0 1px var(--color-composer-line);",
    pill: "border-radius:26px;box-shadow:0 6px 20px -8px rgba(0,0,0,.16);",
    retro: "border-radius:6px;border-width:1.5px;",
    terminal: "border-radius:4px;border:1px solid var(--color-accent-bd,var(--color-line));",
  }[skin.geometry.composerStyle];
  if (comp) parts.push(`${S} :is(.composer-card,[data-ekds-region="composer"]){${comp}}`);

  const bub = {
    pill: "border-radius:18px 18px 6px 18px;",
    outlined: "border:1px solid var(--color-line);border-radius:14px;",
    retro: "border:1px solid var(--color-line);border-radius:10px 2px 10px 10px;",
    terminal: "border-radius:3px;border:1px solid var(--color-line);",
  }[skin.geometry.bubbleStyle];
  if (bub) parts.push(`${S} :is(.u-bub,.q-bub,[data-ekds-part="user-bubble"]){${bub}}`);
  return parts.join("\n");
}

export function hasActiveWallpaper(skin, resolvedWallpaperUrl = "") {
  if (!skin || skin.id === OFFICIAL_SKIN_ID) return false;
  if (skin.wallpaper.mode === "procedural" && skin.wallpaper.procedural !== "none") return true;
  return skin.wallpaper.mode === "blob" && Boolean(resolvedWallpaperUrl);
}

export function buildProceduralBackdropCss(preset) {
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
    const mediaBg = skin.wallpaper.mode === "blob" && resolvedWallpaperUrl
      ? `background-image:url("${resolvedWallpaperUrl}");background-size:${skin.wallpaper.fit};background-position:${v("--ekds-wp-pos-x", "50%")} ${v("--ekds-wp-pos-y", "35%")};background-repeat:no-repeat;`
      : buildProceduralBackdropCss(skin.wallpaper.procedural);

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
      `[data-ekdp-skin-backdrop-scrim="1"]{position:absolute;inset:0;background:radial-gradient(ellipse at center,transparent 42%,rgba(0,0,0,${v("--ekds-wp-vignette", "0.18")}) 100%),color-mix(in srgb,var(--color-bg) ${v("--ekds-wp-dim", "20%")},transparent);}`,
    );
    if (skin.material.homeExpressive) {
      parts.push(`html[data-ekds-route="home"] [data-ekdp-skin-backdrop-scrim="1"]{background:radial-gradient(ellipse at center,transparent 48%,rgba(0,0,0,${v("--ekds-wp-home-vignette", "0.12")}) 100%),color-mix(in srgb,var(--color-bg) ${v("--ekds-wp-home-dim", "8%")},transparent);}`);
    }
    // Strictly zero live backdrop-filter on scrolling regions to prevent macOS Metal CALayer flicker
    parts.push(
      `${W} :where(aside.side,.side,[data-ekds-region="sidebar"]){background:color-mix(in srgb,var(--color-sidebar-bg) ${v("--ekds-sidebar-alpha", "100%")},transparent)!important;${edge}}${W} :where(.sidebar-actions,.side-footer){background:transparent!important;}`,
      `${W} :where(.chat-header,[data-ekds-region="chat-header"],.pt-shell,aside.session-info,[data-ekds-region="right-panel"]){background:color-mix(in srgb,var(--color-bg) ${v("--ekds-panel-alpha", "100%")},transparent)!important;${edge}}`,
      `${W} :where(.composer-card,[data-ekds-region="composer"]){background:color-mix(in srgb,var(--color-composer-bg) ${v("--ekds-composer-alpha", "100%")},transparent)!important;${edge}}`,
    );
    if (skin.material.readingPlate) {
      parts.push(
        `${W} :is(.a-msg,[data-ekds-part="assistant-msg"]){background:color-mix(in srgb,var(--color-bg) ${v("--ekds-reading-alpha", "90%")},transparent);border:1px solid color-mix(in srgb,var(--color-line) 55%,transparent);border-radius:var(--radius-lg,12px);padding:12px 16px;}`,
        `${W} :is(.u-bub,.q-bub,[data-ekds-part="user-bubble"]){background:color-mix(in srgb,var(--color-user-bubble-bg) ${v("--ekds-reading-bubble-alpha", "94%")},transparent);}`,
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
  const hot = useHotVarDefaults
    ? "hot"
    : `${m.sidebarOpacity},${m.panelOpacity},${m.composerOpacity},${m.readingPlateOpacity},${w.opacity},${w.blurPx},${w.dimOpacity},${w.vignette},${w.focusX},${w.focusY}`;
  return [
    skin.id, skin.appearance, includeSkinAccent ? 1 : 0,
    l.bg, l.sidebarBg, l.surface, l.surfaceRaised, l.composerBg, l.userBubbleBg, l.text, l.textMuted, l.accent, l.accentHover, l.accentInk, l.onAccent, l.accentSoft, l.accentLine, l.line, l.link, l.codeBg, l.syntaxString, l.syntaxKeyword, l.syntaxFunction, l.syntaxNumber, l.syntaxComment, l.diffAdd, l.diffDel, l.success, l.warning, l.danger,
    d.bg, d.sidebarBg, d.surface, d.surfaceRaised, d.composerBg, d.userBubbleBg, d.text, d.textMuted, d.accent, d.accentHover, d.accentInk, d.onAccent, d.accentSoft, d.accentLine, d.line, d.link, d.codeBg, d.syntaxString, d.syntaxKeyword, d.syntaxFunction, d.syntaxNumber, d.syntaxComment, d.diffAdd, d.diffDel, d.success, d.warning, d.danger,
    t.uiFont, t.transcriptFont, t.codeFont, t.customUiFont, t.customTranscriptFont, t.customCodeFont,
    g.radiusScale, g.composerStyle, g.bubbleStyle, g.borderWeight,
    m.surfaceStyle, m.readingPlate ? 1 : 0, m.homeExpressive ? 1 : 0,
    w.mode, w.procedural, w.fit, resolvedWallpaperUrl, hot,
    skin.customCss ? `${skin.customCss}\u0001${serializeAssetKey(assetUrls)}` : "",
  ].join("\u0000");
}

export function buildSkinStylesheet({ skin, tweaksConfig = null, preferences = null, assetUrls = null, useHotVarDefaults = false } = {}) {
  let normalizedSkin = normalizeSkin(skin);
  if (normalizedSkin.id === OFFICIAL_SKIN_ID) {
    return { css: "", sanitizedCustomCss: { css: "", warnings: [], blockedCount: 0, truncated: false }, wallpaperActive: false, hotVars: null };
  }
  // Change the rendering copy only, keeping exported packs and editor drafts independent.
  if (["default", "serif", "humanist", "mono"].includes(preferences?.readingFont)) {
    normalizedSkin = { ...normalizedSkin, typography: { ...normalizedSkin.typography, transcriptFont: preferences.readingFont } };
  }
  const accentOverrideMode = preferences?.accentOverrideMode === "tweaks" ? "tweaks" : "skin";
  const tweaksHasCustomAccent = Boolean(
    tweaksConfig?.accentPreset && tweaksConfig.accentPreset !== "default"
    && (tweaksConfig.accentPreset !== "custom" || Boolean(tweaksConfig.customAccentHex)),
  );
  const includeSkinAccent = !(accentOverrideMode === "tweaks" && tweaksHasCustomAccent);
  const resolvedWallpaperUrl = normalizedSkin.wallpaper.mode === "blob" && assetUrls
    ? (typeof assetUrls.get === "function" ? assetUrls.get("wallpaper") || assetUrls.get(normalizedSkin.wallpaper.blobId) : assetUrls.wallpaper) || ""
    : "";

  // O(1) zero-allocation WeakMap fast path for normalized skin object references (when no custom asset map)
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
      if (!bucket) { bucket = []; SKIN_REF_CACHE.set(normalizedSkin, bucket); }
      bucket[refFlag] = out;
    }
    return out;
  }
  skinCacheMisses += 1;

  const parts = [
    buildPaletteLayer(normalizedSkin, includeSkinAccent),
    buildTypographyAndGeometryLayer(normalizedSkin),
    buildSurfaceAndWallpaperLayer(normalizedSkin, resolvedWallpaperUrl, { useHotVarDefaults }),
  ];
  const sanitizedCustomCss = sanitizeCustomCss(normalizedSkin.customCss, { assetUrls });
  if (sanitizedCustomCss.css) parts.push(sanitizedCustomCss.css, ANTI_LOCKOUT_CSS);

  const result = Object.freeze({
    css: parts.filter(Boolean).join("\n").trim(),
    sanitizedCustomCss,
    wallpaperActive: hasActiveWallpaper(normalizedSkin, resolvedWallpaperUrl),
    hotVars: computeSkinHotVars(normalizedSkin),
  });
  if (SKIN_CSS_CACHE.size >= MAX_SKIN_CSS_CACHE) SKIN_CSS_CACHE.delete(SKIN_CSS_CACHE.keys().next().value);
  SKIN_CSS_CACHE.set(cacheKey, result);
  if (canUseRefFastPath) {
    let bucket = SKIN_REF_CACHE.get(normalizedSkin);
    if (!bucket) { bucket = []; SKIN_REF_CACHE.set(normalizedSkin, bucket); }
    bucket[refFlag] = result;
  }
  return result;
}

const STYLE_ATTR = "data-ekdp-tweaks";
const STYLE_ATTR_VALUE = "1";
const SIDEBAR_TIDY_CLASS = "ekdp-tweaks-sidebar-tidy";
const UPDATED_EVENT = "ekdp-tweaks:updated";
const TIDY_OBSERVER_DELAY_MS = 220;

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const CONFIG_KEYS = Object.freeze([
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

const DEFAULT_CONFIG = Object.freeze({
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

const ACCENT_PRESETS = Object.freeze({
  glacier: Object.freeze({
    light: Object.freeze({
      accent: "#1783ff",
      hover: "#0870e8",
      ink: "#0767d5",
      soft: "rgba(23, 131, 255, 0.12)",
      line: "rgba(23, 131, 255, 0.34)",
      onAccent: "#ffffff",
    }),
    dark: Object.freeze({
      accent: "#1a88ff",
      hover: "#459fff",
      ink: "#76b6ff",
      soft: "rgba(26, 136, 255, 0.16)",
      line: "rgba(26, 136, 255, 0.42)",
      onAccent: "#ffffff",
    }),
  }),
  emerald: Object.freeze({
    light: Object.freeze({
      accent: "#0f9d76",
      hover: "#0c8564",
      ink: "#0a7356",
      soft: "rgba(15, 157, 118, 0.12)",
      line: "rgba(15, 157, 118, 0.34)",
      onAccent: "#ffffff",
    }),
    dark: Object.freeze({
      accent: "#16a87f",
      hover: "#24be93",
      ink: "#5cd6b0",
      soft: "rgba(22, 168, 127, 0.16)",
      line: "rgba(22, 168, 127, 0.42)",
      onAccent: "#ffffff",
    }),
  }),
  amber: Object.freeze({
    light: Object.freeze({
      accent: "#d97706",
      hover: "#b45309",
      ink: "#b45309",
      soft: "rgba(217, 119, 6, 0.12)",
      line: "rgba(217, 119, 6, 0.34)",
      onAccent: "#ffffff",
    }),
    dark: Object.freeze({
      accent: "#e58a17",
      hover: "#f59e0b",
      ink: "#fbbf24",
      soft: "rgba(229, 138, 23, 0.16)",
      line: "rgba(229, 138, 23, 0.42)",
      onAccent: "#ffffff",
    }),
  }),
  coral: Object.freeze({
    light: Object.freeze({
      accent: "#e11d48",
      hover: "#be123c",
      ink: "#be123c",
      soft: "rgba(225, 29, 72, 0.11)",
      line: "rgba(225, 29, 72, 0.34)",
      onAccent: "#ffffff",
    }),
    dark: Object.freeze({
      accent: "#f43f5e",
      hover: "#fb7185",
      ink: "#fda4af",
      soft: "rgba(244, 63, 94, 0.16)",
      line: "rgba(244, 63, 94, 0.42)",
      onAccent: "#ffffff",
    }),
  }),
  teal: Object.freeze({
    light: Object.freeze({
      accent: "#0891b2",
      hover: "#0e7490",
      ink: "#0e7490",
      soft: "rgba(8, 145, 178, 0.12)",
      line: "rgba(8, 145, 178, 0.34)",
      onAccent: "#ffffff",
    }),
    dark: Object.freeze({
      accent: "#0ea5c6",
      hover: "#22b8da",
      ink: "#67e8f9",
      soft: "rgba(14, 165, 198, 0.16)",
      line: "rgba(14, 165, 198, 0.42)",
      onAccent: "#ffffff",
    }),
  }),
});

const VALID_PRESETS = new Set(["default", "custom", ...Object.keys(ACCENT_PRESETS)]);

function clampInt(value, min, max, fallback) {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

function sanitizeHex(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed.toLowerCase() : "";
}

function normalizeConfig(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const presetRaw = typeof source.accentPreset === "string" ? source.accentPreset.trim() : "";
  const accentPreset = VALID_PRESETS.has(presetRaw) ? presetRaw : DEFAULT_CONFIG.accentPreset;
  return {
    widescreen: source.widescreen === true,
    chatMaxWidth: clampInt(source.chatMaxWidth, 840, 1800, DEFAULT_CONFIG.chatMaxWidth),
    sidebarTidy: source.sidebarTidy === true,
    accentPreset,
    customAccentHex: sanitizeHex(source.customAccentHex),
    compactDensity: source.compactDensity === true,
    subtleCodeFontScale: clampInt(source.subtleCodeFontScale, 85, 120, DEFAULT_CONFIG.subtleCodeFontScale),
    bodyFontScale: clampInt(source.bodyFontScale, 90, 120, DEFAULT_CONFIG.bodyFontScale),
    density: ["default", "airy", "compact"].includes(source.density) ? source.density : DEFAULT_CONFIG.density,
    cornerStyle: ["default", "soft", "square"].includes(source.cornerStyle) ? source.cornerStyle : DEFAULT_CONFIG.cornerStyle,
  };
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

function relativeLuminance(r, g, b) {
  const linear = (channel) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function buildCustomPalette(hex) {
  const base = parseHexRgb(hex);
  if (!base) return null;
  const hsl = rgbToHsl(base.r, base.g, base.b);

  const lightAccentHex = rgbToHex(base.r, base.g, base.b);
  const lightHoverRgb = hslToRgb(hsl.h, hsl.s, Math.max(0.16, hsl.l - 0.08));
  const lightInkRgb = hslToRgb(hsl.h, Math.min(1, hsl.s + 0.04), Math.min(hsl.l, 0.42));
  const lightLum = relativeLuminance(base.r, base.g, base.b);

  const darkAccentL = Math.min(0.62, Math.max(0.48, hsl.l + (hsl.l < 0.45 ? 0.14 : 0.04)));
  const darkAccentRgb = hslToRgb(hsl.h, Math.min(1, hsl.s + 0.04), darkAccentL);
  const darkHoverRgb = hslToRgb(hsl.h, Math.min(1, hsl.s + 0.04), Math.min(0.72, darkAccentL + 0.08));
  const darkInkRgb = hslToRgb(hsl.h, Math.min(1, hsl.s + 0.05), Math.max(0.7, darkAccentL + 0.16));
  const darkLum = relativeLuminance(darkAccentRgb.r, darkAccentRgb.g, darkAccentRgb.b);

  return {
    light: {
      accent: lightAccentHex,
      hover: rgbToHex(lightHoverRgb.r, lightHoverRgb.g, lightHoverRgb.b),
      ink: rgbToHex(lightInkRgb.r, lightInkRgb.g, lightInkRgb.b),
      soft: `rgba(${base.r}, ${base.g}, ${base.b}, 0.12)`,
      line: `rgba(${base.r}, ${base.g}, ${base.b}, 0.34)`,
      onAccent: lightLum > 0.56 ? "#111827" : "#ffffff",
    },
    dark: {
      accent: rgbToHex(darkAccentRgb.r, darkAccentRgb.g, darkAccentRgb.b),
      hover: rgbToHex(darkHoverRgb.r, darkHoverRgb.g, darkHoverRgb.b),
      ink: rgbToHex(darkInkRgb.r, darkInkRgb.g, darkInkRgb.b),
      soft: `rgba(${darkAccentRgb.r}, ${darkAccentRgb.g}, ${darkAccentRgb.b}, 0.16)`,
      line: `rgba(${darkAccentRgb.r}, ${darkAccentRgb.g}, ${darkAccentRgb.b}, 0.42)`,
      onAccent: darkLum > 0.58 ? "#111827" : "#ffffff",
    },
  };
}

function resolveAccentPalette(config) {
  if (config.accentPreset === "default") return null;
  if (config.accentPreset === "custom") {
    return buildCustomPalette(config.customAccentHex);
  }
  if (Object.prototype.hasOwnProperty.call(ACCENT_PRESETS, config.accentPreset)) {
    return ACCENT_PRESETS[config.accentPreset];
  }
  return null;
}

function buildAccentVars(tokens) {
  return [
    `  --blue: ${tokens.accent};`,
    `  --color-accent: ${tokens.accent};`,
    `  --color-brand: ${tokens.accent};`,
    `  --color-primary: ${tokens.accent};`,
    `  --accent: ${tokens.accent};`,
    `  --accent-hover: ${tokens.hover};`,
    `  --accent-ink: ${tokens.ink};`,
    `  --accent-soft: ${tokens.soft};`,
    `  --accent-line: ${tokens.line};`,
    `  --soft: ${tokens.soft};`,
    `  --ekdp-accent: ${tokens.accent};`,
    `  --ekdp-text-on-accent: ${tokens.onAccent};`,
    `  --ekds-accent: ${tokens.accent};`,
    `  --eks-accent: ${tokens.accent};`,
  ].join("\n");
}

function buildAccentCss(palette) {
  if (!palette) return "";
  const lightVars = buildAccentVars(palette.light);
  const darkVars = buildAccentVars(palette.dark);
  return `
:root,
.ekd-root,
[data-ekdp-scheme="light"] {
${lightVars}
}
html[data-color-scheme="dark"],
html[data-color-scheme="dark"] .ekd-root,
.ekd-root[data-color-scheme="dark"],
[data-ekdp-scheme="dark"] {
${darkVars}
}
@media (prefers-color-scheme: dark) {
  html:not([data-color-scheme="light"]):not([data-color-scheme="dark"]),
  html:not([data-color-scheme="light"]):not([data-color-scheme="dark"]) .ekd-root,
  .ekd-root[data-color-scheme="system"],
  .ekd-root[data-color-scheme="system"] .ekd-root {
${darkVars}
  }
}
.ekdp-tweaks-surface,
.ekdp-slot,
.ekdp-slot *,
.chat-main .a-msg,
.chat-main .a-msg .ekd-accent-text,
.chat-main .a-msg button[class*="primary"],
.chat-main .a-msg [class*="accent"] {
  --color-text-on-accent: var(--ekdp-text-on-accent);
}
`;
}

function buildWidescreenCss(widthPx) {
  return `
:root {
  --ekdp-tweaks-chat-max-width: ${widthPx}px;
  --chat-max-width: min(${widthPx}px, 100%);
  --composer-max-width: min(${widthPx}px, 100%);
  --content-max-width: min(${widthPx}px, 100%);
}
html:root .chat-main :is(
  .chat-inner,
  .chat-content,
  .chat-col,
  .chat-stream,
  .chat-thread,
  .chat-messages,
  .chat-list,
  .chat-body,
  .msg-list,
  .message-list,
  .messages,
  .messages-inner,
  .messages-wrap,
  .turns,
  .turn-list,
  .u-turn,
  .a-msg,
  .composer,
  .composer-wrap,
  .composer-box,
  .composer-shell,
  .composer-main,
  .composer-inner,
  .composer-container,
  .composer-card
),
html:root .chat :is(
  .chat-inner,
  .chat-content,
  .chat-col,
  .chat-messages,
  .msg-list,
  .message-list,
  .u-turn,
  .a-msg
),
html:root .composer-card,
html:root .composer-wrap {
  max-width: min(var(--ekdp-tweaks-chat-max-width), 100%);
}
`;
}

const SIDEBAR_TIDY_CSS = `
html.${SIDEBAR_TIDY_CLASS} aside.side .ch {
  position: relative;
  height: 0;
  min-height: 0;
  padding: 0;
  overflow: visible;
}
html.${SIDEBAR_TIDY_CLASS} aside.side .ch-brand {
  display: none;
}
html.${SIDEBAR_TIDY_CLASS} aside.side .ch-collapse {
  position: absolute;
  top: 12px;
  right: 12px;
  z-index: 2;
  pointer-events: auto;
  -webkit-app-region: no-drag;
}
html.${SIDEBAR_TIDY_CLASS} aside.side .rc-dev {
  height: 26px;
  margin: 12px 46px 0 0;
  padding: 0 0 0 8px;
}
html.${SIDEBAR_TIDY_CLASS} aside.side .rc-dev-trigger {
  height: 26px;
  padding: 4px 8px;
}
html.${SIDEBAR_TIDY_CLASS} aside.side .btn-wrap,
html.${SIDEBAR_TIDY_CLASS} aside.side .sidebar-actions {
  margin-top: 8px;
}
html.${SIDEBAR_TIDY_CLASS} aside.side:has(.ch .ch-collapse):not(:has(.rc-dev)) .btn-wrap,
html.${SIDEBAR_TIDY_CLASS} aside.side:has(.ch .ch-collapse):not(:has(.rc-dev)) .sidebar-actions {
  margin-top: 10px;
  margin-right: 44px;
}
html.${SIDEBAR_TIDY_CLASS} aside.side .sidebar-actions .ui-kbd {
  display: none;
}
html.${SIDEBAR_TIDY_CLASS} aside.side .ch:not(:has(.ch-collapse)) {
  height: 42px;
  min-height: 42px;
  padding: 0;
}
html.${SIDEBAR_TIDY_CLASS} aside.side:has(.ch:not(:has(.ch-collapse))) .btn-wrap,
html.${SIDEBAR_TIDY_CLASS} aside.side:has(.ch:not(:has(.ch-collapse))) .sidebar-actions {
  margin-top: 2px;
}
`;

const COMPACT_DENSITY_CSS = `
html:root :is(.chat-main, .chat) :is(.chat-messages, .msg-list, .message-list, .turns, .turn-list) {
  gap: 10px;
}
html:root :is(.chat-main, .chat) :is(.u-turn, .a-msg) {
  padding-top: 6px;
  padding-bottom: 6px;
  line-height: 1.5;
}
html:root :is(.chat-main, .chat) :is(.a-msg, .u-turn) :is(p, ul, ol, blockquote, pre, table) {
  margin-top: 0.42em;
  margin-bottom: 0.42em;
}
html:root :is(.chat-main, .chat) :is(.a-msg, .u-turn) li + li {
  margin-top: 0.15em;
}
html:root :is(.chat-main, .chat) .think {
  margin-top: 4px;
  margin-bottom: 4px;
}
html:root :is(.chat-main, .chat) :is(.composer, .composer-wrap) {
  padding-top: 6px;
  padding-bottom: 8px;
}
html:root aside.side :is([data-session-id], .session-item, .conv-item, .sidebar-item) {
  padding-top: 4px;
  padding-bottom: 4px;
  min-height: 28px;
}
`;

function buildCodeFontScaleCss(scalePct) {
  if (scalePct === 100) return "";
  const factor = (scalePct / 100).toFixed(2);
  return `
html:root :is(.chat-main, .chat, .a-msg, .u-turn) :is(pre, .code-block, .wb-code-block pre) {
  font-size: calc(var(--text-code, var(--text-sm, 13px)) * ${factor});
}
html:root :is(.chat-main, .chat, .a-msg, .u-turn) pre code {
  font-size: 1em;
}
html:root :is(.chat-main, .chat, .a-msg, .u-turn) :not(pre) > code {
  font-size: calc(0.88em * ${factor});
}
`;
}

function buildVisibleTweaksCss(config) {
  const bodyScale = (config.bodyFontScale / 100).toFixed(2);
  const gap = config.density === "airy" ? "18px" : "8px";
  const radius = config.cornerStyle === "soft" ? "18px" : "4px";
  const rules = [];
  if (config.bodyFontScale !== 100) rules.push(`
html:root :is(.chat-main, .chat) :is(.a-msg, .u-turn) :is(p, li, blockquote) {
  font-size: calc(var(--text-base, 14px) * ${bodyScale});
}`);
  if (config.density !== "default") rules.push(`
html:root :is(.chat-main, .chat) :is(.chat-messages, .msg-list, .message-list, .turns, .turn-list) {
  gap: ${gap};
}`);
  if (config.cornerStyle !== "default") rules.push(`
html:root :is(.chat-main, .chat) :is(.composer, .composer-wrap, .composer-box, .composer-shell, pre, .code-block) {
  border-radius: ${radius};
}`);
  return rules.join("\n");
}

function buildStylesheet(config) {
  const parts = [];
  if (config.widescreen) {
    parts.push(buildWidescreenCss(config.chatMaxWidth));
  }
  if (config.sidebarTidy) {
    parts.push(SIDEBAR_TIDY_CSS);
  }
  const accentPalette = resolveAccentPalette(config);
  if (accentPalette) {
    parts.push(buildAccentCss(accentPalette));
  }
  if (config.compactDensity) {
    parts.push(COMPACT_DENSITY_CSS);
  }
  if (config.subtleCodeFontScale !== 100) {
    parts.push(buildCodeFontScaleCss(config.subtleCodeFontScale));
  }
  if (config.bodyFontScale !== 100 || config.density !== "default" || config.cornerStyle !== "default") {
    parts.push(buildVisibleTweaksCss(config));
  }
  return parts.join("\n").trim();
}

// Guard copied from Monitor's sidebar-tidy check: skip when aside.side .ch
// renders extra visible controls outside .ch-brand and .ch-collapse so
// flattening the header never overlaps controls such as a device selector.
function tidyHeaderSafe() {
  const header = document.querySelector("aside.side .ch");
  if (!header) return true;
  const allowed = new Set();
  for (const selector of [".ch-brand", ".ch-collapse"]) {
    const element = header.querySelector(selector);
    if (!element) continue;
    for (let node = element; node && node !== header; node = node.parentElement) {
      allowed.add(node);
    }
    element.querySelectorAll("*").forEach((node) => allowed.add(node));
  }
  return ![...header.querySelectorAll("*")].some((element) => {
    if (allowed.has(element)) return false;
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });
}

async function readConfigFromStorage(ctx) {
  if (!ctx?.storage?.get) return { ...DEFAULT_CONFIG };
  const raw = {};
  await Promise.all(
    CONFIG_KEYS.map(async (key) => {
      try {
        const value = await ctx.storage.get(key);
        if (value !== undefined) raw[key] = value;
      } catch {
        // fall back to default for unreadable keys
      }
    }),
  );
  return normalizeConfig(raw);
}

export async function activate(ctx) {
  let disposed = false;
  let styleEl = null;
  let tidyObserver = null;
  let tidyObserverTarget = null;
  let tidyTimer = null;
  let config = { ...DEFAULT_CONFIG };
  let loadSeq = 0;
  let previewOwner;
  let appliedCss;

  function ensureStyleElement() {
    if (disposed || !document?.head) return null;
    if (styleEl && styleEl.isConnected) return styleEl;
    const existing = document.head.querySelector(`style[${STYLE_ATTR}="${STYLE_ATTR_VALUE}"]`);
    if (existing) {
      styleEl = existing;
      return styleEl;
    }
    styleEl = document.createElement("style");
    styleEl.setAttribute(STYLE_ATTR, STYLE_ATTR_VALUE);
    document.head.append(styleEl);
    return styleEl;
  }

  function stopTidyObserver() {
    if (tidyTimer) {
      clearTimeout(tidyTimer);
      tidyTimer = null;
    }
    if (tidyObserver) {
      tidyObserver.disconnect();
      tidyObserver = null;
    }
    tidyObserverTarget = null;
  }

  function syncSidebarTidy() {
    if (disposed || !document?.documentElement) return;
    const enabled = config.sidebarTidy === true && tidyHeaderSafe();
    document.documentElement.classList.toggle(SIDEBAR_TIDY_CLASS, enabled);
  }

  function scheduleTidyCheck() {
    if (disposed || !config.sidebarTidy || tidyTimer) return;
    tidyTimer = setTimeout(() => {
      tidyTimer = null;
      if (disposed || !config.sidebarTidy) return;
      syncSidebarTidy();
      rebindTidyObserverTarget();
    }, TIDY_OBSERVER_DELAY_MS);
  }

  function rebindTidyObserverTarget() {
    if (disposed || !config.sidebarTidy || !tidyObserver || !document?.documentElement) return;
    const desiredTarget = document.querySelector("aside.side") || document.body || document.documentElement;
    if (!desiredTarget || (tidyObserverTarget === desiredTarget && desiredTarget.isConnected)) return;
    tidyObserver.disconnect();
    tidyObserverTarget = desiredTarget;
    const isScopedSide = desiredTarget.matches?.("aside.side");
    tidyObserver.observe(desiredTarget, isScopedSide
      ? { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "hidden"] }
      : { childList: true, subtree: true });
  }

  function syncTidyObserver() {
    if (disposed || !document?.documentElement) return;
    if (!config.sidebarTidy) {
      stopTidyObserver();
      document.documentElement.classList.remove(SIDEBAR_TIDY_CLASS);
      return;
    }
    syncSidebarTidy();
    if (!tidyObserver && typeof MutationObserver === "function") {
      tidyObserver = new MutationObserver(changes => {
        if (disposed || !config.sidebarTidy) {
          stopTidyObserver();
          return;
        }
        const side = document.querySelector("aside.side");
        if (side && tidyObserverTarget !== side) {
          rebindTidyObserverTarget();
          scheduleTidyCheck();
          return;
        }
        const header = side?.querySelector(".ch") || document.querySelector("aside.side .ch");
        if (!header || changes.some(({ target }) => header.contains(target) || target.contains(header))) {
          scheduleTidyCheck();
        }
      });
    }
    rebindTidyObserverTarget();
  }

  function applyConfig(nextConfig) {
    if (disposed) return;
    config = normalizeConfig(nextConfig);
    const el = ensureStyleElement();
    if (el) {
      const css = buildStylesheet(config);
      if (appliedCss !== css) {
        el.textContent = css;
        appliedCss = css;
      }
    }
    syncTidyObserver();
  }

  async function reloadFromStorage() {
    const seq = ++loadSeq;
    const next = await readConfigFromStorage(ctx);
    if (disposed || seq !== loadSeq) return;
    applyConfig(next);
  }

  function onTweaksUpdated(event) {
    if (disposed) return;
    const { config: draft, owner } = event.detail || {};
    if (draft) {
      previewOwner = owner;
      loadSeq += 1;
      applyConfig(draft);
    } else if (owner === previewOwner) {
      previewOwner = undefined;
      void reloadFromStorage();
    }
  }

  function onWindowStorage() {
    if (!disposed && !previewOwner) void reloadFromStorage();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    stopTidyObserver();
    globalThis.removeEventListener?.(UPDATED_EVENT, onTweaksUpdated);
    globalThis.removeEventListener?.("storage", onWindowStorage);
    document?.documentElement?.classList.remove(SIDEBAR_TIDY_CLASS);
    if (styleEl) {
      styleEl.remove();
      styleEl = null;
    }
    if (document?.head) {
      for (const stale of document.head.querySelectorAll(`style[${STYLE_ATTR}="${STYLE_ATTR_VALUE}"]`)) {
        stale.remove();
      }
    }
  }

  ctx?.onDispose?.(dispose);
  if (disposed) return { status: "disposed", dispose };

  globalThis.addEventListener?.(UPDATED_EVENT, onTweaksUpdated);
  globalThis.addEventListener?.("storage", onWindowStorage);

  await reloadFromStorage();
  if (disposed) return { status: "disposed", dispose };

  return { status: "active", dispose };
}

export function renderSettings(ctx, element) {
  const form = element.parentElement?.querySelector(".ekdp-schema-header form");
  if (!form) return;
  const owner = Symbol("tweaks-settings");
  const doc = element.ownerDocument;
  const root = doc.createElement("section");
  root.className = "ekdp-p-card ekdp-p-col";
  const title = doc.createElement("strong");
  title.textContent = "实时预览";
  const code = doc.createElement("code");
  code.className = "ekdp-p-mono";
  const hint = doc.createElement("small");
  hint.className = "ekdp-p-muted";
  hint.textContent = "修改会立即预览，点击「保存设置」后保留；所有「默认」选项即官方原样。";
  root.append(title, code, hint);
  element.append(root);

  const applyTheme = (theme) => {
    const scheme = theme?.scheme === "dark" ? "dark" : "light";
    root.dataset.ekdpScheme = scheme;
    root.dataset.colorScheme = scheme;
  };
  applyTheme(ctx.ui?.theme?.());
  const themeSub = ctx.ui?.onThemeChange?.(applyTheme);
  let disposed = false;
  let changed = false;
  const fields = new Map(CONFIG_KEYS.map(key => [key, form.querySelector(`[data-ekdp-field-key="${key}"]`)]));

  function update(event) {
    if (event && event.type === "click" && !event.target.closest?.('[role="switch"], .ekdp-kit-schema-actions button[type="button"]')) return;
    const values = {};
    for (const [key, field] of fields) {
      const toggle = field?.querySelector('[role="switch"]');
      const input = field?.querySelector("input, select");
      if (toggle) values[key] = toggle.getAttribute("aria-checked") === "true";
      else if (input?.value && input.validity?.valid !== false) values[key] = input.value;
    }
    const config = normalizeConfig(values);
    const accent = resolveAccentPalette(config);
    code.textContent = `正文 ${config.bodyFontScale}% · 代码 ${config.subtleCodeFontScale}% · ${config.density === "airy" ? "舒展间距" : config.density === "compact" ? "紧凑间距" : "默认间距"}`;
    code.style.fontSize = `${config.bodyFontScale}%`;
    code.style.color = accent ? `light-dark(${accent.light.ink}, ${accent.dark.ink})` : "";
    if (event) {
      changed = true;
      globalThis.dispatchEvent(new CustomEvent(UPDATED_EVENT, { detail: { owner, config } }));
    }
  }

  const events = ["input", "change", "click"];
  for (const event of events) form.addEventListener(event, update);
  update();

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    for (const event of events) form.removeEventListener(event, update);
    themeSub?.dispose?.();
    root.remove();
    if (changed) globalThis.dispatchEvent(new CustomEvent(UPDATED_EVENT, { detail: { owner } }));
  };
  ctx.onDispose?.(cleanup);
  return cleanup;
}

import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { test, type TestContext } from "node:test";
import { FakeDocument, FakeElement, FakeObserver } from "./helpers/fake-dom.js";

const tweaksUrl = new URL("../../../../plugins/tweaks/renderer.js", import.meta.url).href;

interface TweaksPaletteTokens {
  accent: string;
  hover: string;
  ink: string;
  soft: string;
  line: string;
  onAccent: string;
  contrast: { ratio: number; hoverRatio?: number; inkRatio: number; passesAA: boolean; adjusted: boolean; hoverAdjusted?: boolean };
}

interface TweaksPalette {
  id: string;
  light: TweaksPaletteTokens;
  dark: TweaksPaletteTokens;
}

interface SkinPaletteScheme {
  bg: string;
  sidebarBg: string;
  surface: string;
  surfaceRaised: string;
  composerBg: string;
  userBubbleBg: string;
  text: string;
  textMuted: string;
  line: string;
  accent: string;
  accentHover: string;
  onAccent: string;
  contrastRatio: number;
}

interface SkinPack {
  format: string;
  schemaVersion: number;
  id: string;
  name: string;
  subtitle: string;
  tier: string;
  builtin: boolean;
  appearance: string;
  palette: { light: SkinPaletteScheme; dark: SkinPaletteScheme };
  material: Record<string, unknown>;
  wallpaper: Record<string, unknown>;
  ambient: Record<string, unknown>;
  sound: Record<string, unknown>;
  customCss: string;
}

const tweaks = (await import(tweaksUrl)) as {
  CONFIG_KEYS: readonly string[];
  DEFAULT_CONFIG: Record<string, unknown>;
  ACCENT_PRESETS: Record<string, TweaksPalette>;
  STYLE_ATTR: string;
  STYLE_ATTR_VALUE: string;
  SIDEBAR_TIDY_CLASS: string;
  MONITOR_SIDEBAR_TIDY_CLASS: string;
  SIDEBAR_TIDY_OWNERS_ATTR: string;
  UPDATED_EVENT: string;
  OFFICIAL_SKIN_ID: string;
  SKIN_STATE_KEY: string;
  SKIN_ACTIVE_ATTR: string;
  SKIN_ID_ATTR: string;
  SKIN_REGION_ATTR: string;
  SKIN_ROUTE_ATTR: string;
  SKIN_WALLPAPER_ATTR: string;
  COMMAND_OPEN: string;
  COMMAND_RESET: string;
  COMMAND_CYCLE: string;
  COMMAND_TOGGLE_SWITCHER: string;
  BUILTIN_SKINS: readonly SkinPack[];
  SIMPLE_SKIN_PRESETS: readonly SkinPack[];
  SHOWCASE_SKIN_PRESETS: readonly SkinPack[];
  ANTI_LOCKOUT_CSS: string;
  contrastRatio(a: string, b: string): number;
  pickAccessibleForeground(bg: string): { color: string; ratio: number; passesAA: boolean };
  ensureAccessibleAccent(hex: string): { accent: string; onAccent: string; ratio: number; passesAA: boolean; adjusted: boolean } | null;
  inspectHexInput(raw: unknown): { status: string; valid: boolean; normalized: string; reason: string };
  buildCustomPalette(hex: string): TweaksPalette | null;
  resolveDensityPlan(config: Record<string, unknown>): {
    effective: string;
    source: string;
    overriddenLegacyCompact: boolean;
    gap: string | null;
    lineHeight: string | null;
  };
  buildStylesheet(config: Record<string, unknown>): string;
  buildCompositeStylesheet(input: {
    tweaksConfig?: Record<string, unknown>;
    skin?: SkinPack | null;
    preferences?: Record<string, unknown> | null;
    assetUrls?: Map<string, string> | Record<string, string> | null;
    useHotVarDefaults?: boolean;
  }): {
    css: string;
    skinActive: boolean;
    wallpaperActive: boolean;
    sanitizedCustomCss: { css: string; warnings: string[]; blockedCount: number; truncated: boolean };
    hotVars?: Record<string, string> | null;
  };
  clearStylesheetCache(): void;
  getSkinStylesheetCacheStats(): { size: number; hits: number; misses: number };
  getAnchorProbeStats(): { queries: number };
  resetAnchorProbeStats(): void;
  syncSemanticAnchors(doc: unknown, opts?: { enabled?: boolean }): { route: string; regions: Array<{ key: string; matched: boolean }> };
  cloneSkin(skin: SkinPack): SkinPack;
  sanitizeCustomCss(
    rawCss: string,
    opts?: { assetUrls?: Map<string, string> | Record<string, string> | null; maxBytes?: number },
  ): { css: string; warnings: string[]; blockedCount: number; truncated: boolean };
  encodeSkinShareCode(skin: SkinPack): string;
  decodeSkinShareCode(raw: string): { ok: true; source: string; skin: SkinPack } | { ok: false; error: string };
  extractPaletteFromPixels(
    rgbaData: Uint8Array | Uint8ClampedArray,
    width: number,
    height: number,
  ): { scheme: "light" | "dark"; avgLuminance: number; dominantHex: string; accentHex: string };
  buildSkinFromExtractedColors(input: {
    name?: string;
    blobId?: string;
    assetName?: string;
    extracted: { scheme: "light" | "dark"; dominantHex: string; accentHex: string };
  }): SkinPack;
  buildZipArchive(entries: Array<{ name: string; data: string | Uint8Array }>): Uint8Array;
  detectHostSurfaceSupport(doc: unknown): {
    chatMain: boolean;
    chatMessages: boolean;
    composer: boolean;
    sidebar: boolean;
    widescreenSupported: boolean;
    typographySupported: boolean;
    sidebarTidySupported: boolean;
    monitorSidebarTidyActive: boolean;
    missingReasons: Record<string, string>;
  };
  isRelevantStorageEvent(event: unknown): boolean;
  activate(ctx: unknown): Promise<{ status: string; dispose(): void; runtime?: Record<string, unknown> }>;
  renderSettings(ctx: unknown, element: FakeElement): void | (() => void);
};

class TweaksTestDocument extends FakeDocument {
  hidden = false;
  visibilityState = "visible";
  defaultView = {
    innerWidth: 1440,
    get ResizeObserver() { return globalThis.ResizeObserver; },
    get MutationObserver() { return globalThis.MutationObserver; },
  };

  constructor() {
    super();
    this.head.ownerDocument = this;
    this.body.ownerDocument = this;
    this.documentElement.ownerDocument = this;
  }

  createTextNode(text: string): FakeElement {
    const node = new FakeElement("#text");
    node.textContent = String(text);
    node.ownerDocument = this;
    return node;
  }
}

function installTestEnv(t: TestContext, opts: { withObserver?: boolean } = {}) {
  const doc = new TweaksTestDocument();
  const events = new EventTarget();
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const resizeObservers: Array<{ observe(target: unknown): void; disconnect(): void; emit(entries: ResizeObserverEntry[]): void }> = [];
  const install = (key: string, value: unknown) => {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, value });
  };
  install("document", doc);
  install("innerWidth", 1440);
  install("ResizeObserver", class {
    callback: (entries: ResizeObserverEntry[]) => void;
    constructor(callback: (entries: ResizeObserverEntry[]) => void) {
      this.callback = callback;
      resizeObservers.push(this);
    }
    observe(_target: unknown) {}
    disconnect() {}
    emit(entries: ResizeObserverEntry[]) { this.callback(entries); }
  });
  for (const key of ["addEventListener", "removeEventListener", "dispatchEvent"]) {
    install(key, (events as unknown as Record<string, (...args: unknown[]) => unknown>)[key].bind(events));
  }
  if (opts.withObserver) {
    FakeObserver.live = [];
    install("MutationObserver", FakeObserver);
  }
  t.after(() => {
    FakeObserver.live = [];
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
  return { doc, events, resizeObservers };
}

function makeField(
  doc: FakeDocument,
  key: string,
  kind: "switch" | "select" | "input",
  value: string | boolean,
): { field: FakeElement; control: FakeElement & { value?: string; validity?: { valid: boolean } } } {
  const field = doc.createElement("div");
  field.setAttribute("data-ekdp-field-key", key);
  if (kind === "switch") {
    const sw = doc.createElement("button");
    sw.setAttribute("role", "switch");
    sw.setAttribute("aria-checked", value ? "true" : "false");
    field.append(sw);
    return { field, control: sw };
  }
  const input = doc.createElement(kind) as FakeElement & { value: string; validity: { valid: boolean } };
  input.value = String(value);
  input.validity = { valid: true };
  field.append(input);
  return { field, control: input };
}

function mountFullForm(
  doc: FakeDocument,
  initial: Record<string, string | boolean> = {},
): {
  header: FakeElement;
  form: FakeElement;
  custom: FakeElement;
  controls: Map<string, FakeElement & { value?: string; validity?: { valid: boolean } }>;
} {
  const header = doc.createElement("div");
  header.className = "ekdp-schema-header";
  const form = doc.createElement("form");
  form.setAttribute("data-ekdp-schema-form", "true");
  const controls = new Map<string, FakeElement & { value?: string; validity?: { valid: boolean } }>();
  const defs: Array<[string, "switch" | "select" | "input", string | boolean]> = [
    ["widescreen", "switch", false],
    ["chatMaxWidth", "input", "1160"],
    ["sidebarTidy", "switch", false],
    ["accentPreset", "select", "default"],
    ["customAccentHex", "input", ""],
    ["compactDensity", "switch", false],
    ["subtleCodeFontScale", "input", "100"],
    ["bodyFontScale", "select", "100"],
    ["density", "select", "default"],
    ["cornerStyle", "select", "default"],
  ];
  for (const [key, kind, fallback] of defs) {
    const val = key in initial ? initial[key]! : fallback;
    const { field, control } = makeField(doc, key, kind, val);
    form.append(field);
    controls.set(key, control);
  }
  const custom = doc.createElement("div");
  header.append(form, custom);
  doc.body.append(header);
  return { header, form, custom, controls };
}

function deepText(el: FakeElement | null | undefined): string {
  if (!el) return "";
  return [el.textContent, ...el.children.map((child) => deepText(child))].filter(Boolean).join(" ");
}

test("P2-02: density priority resolves airy vs compactDensity without conflicting CSS rules", () => {
  assert.equal(tweaks.buildStylesheet(tweaks.DEFAULT_CONFIG), "");

  const airyOverride = tweaks.resolveDensityPlan({ density: "airy", compactDensity: true });
  assert.equal(airyOverride.effective, "airy");
  assert.equal(airyOverride.source, "density");
  assert.equal(airyOverride.overriddenLegacyCompact, true);
  assert.equal(airyOverride.gap, "18px");

  const airyCss = tweaks.buildStylesheet({ density: "airy", compactDensity: true });
  assert.match(airyCss, /gap: 18px;/);
  assert.equal((airyCss.match(/(?:^|[\s{;])gap:/gm) || []).length, 1, "must emit exactly one gap property rule");
  assert.doesNotMatch(airyCss, /gap: 10px|gap: 8px/);
  assert.match(airyCss, /--ekdp-tweaks-line-height: 1\.68/);

  const explicitCompactCss = tweaks.buildStylesheet({ density: "compact", compactDensity: true });
  assert.match(explicitCompactCss, /gap: 8px;/);
  assert.equal((explicitCompactCss.match(/(?:^|[\s{;])gap:/gm) || []).length, 1);

  const legacyCompact = tweaks.resolveDensityPlan({ density: "default", compactDensity: true });
  assert.equal(legacyCompact.effective, "compact");
  assert.equal(legacyCompact.source, "compactDensity");
  assert.equal(legacyCompact.overriddenLegacyCompact, false);
  const legacyCss = tweaks.buildStylesheet({ density: "default", compactDensity: true });
  assert.match(legacyCss, /gap: 10px;/);
  assert.equal((legacyCss.match(/(?:^|[\s{;])gap:/gm) || []).length, 1);
});

test("P2-03: typography scales body, headings, tables, and stacked code sizes cohesively", () => {
  const css = tweaks.buildStylesheet({ bodyFontScale: 120, subtleCodeFontScale: 100 });
  assert.match(css, /calc\(var\(--text-base, 14px\) \* 1\.20\)/);
  assert.match(css, /--ekdp-tweaks-body-size: calc\(var\(--text-base, 14px\) \* 1\.20\)/);
  assert.match(css, /h1\s*\{[\s\S]*calc\(var\(--ekdp-tweaks-body-size\) \* 1\.55\)/);
  assert.match(css, /:is\(table, th, td\)\s*\{[\s\S]*calc\(var\(--ekdp-tweaks-body-size\) \* 0\.94\)/);
  assert.match(css, /calc\(var\(--text-code, var\(--text-sm, 13px\)\) \* 1\.20\)/);
  assert.match(css, /:not\(pre\) > code\s*\{[\s\S]*calc\(0\.88em \* 1\.00\)/);

  const stacked = tweaks.buildStylesheet({ bodyFontScale: 120, subtleCodeFontScale: 110 });
  assert.match(stacked, /calc\(var\(--text-code, var\(--text-sm, 13px\)\) \* 1\.32\)/);
  assert.match(stacked, /:not\(pre\) > code\s*\{[\s\S]*calc\(0\.88em \* 1\.10\)/);
});

test("P2-05: all 5 presets and custom colors guarantee WCAG 2.1 AA >= 4.5:1 in light and dark themes", () => {
  const presetNames = ["glacier", "emerald", "amber", "coral", "teal"];
  for (const name of presetNames) {
    const palette = tweaks.ACCENT_PRESETS[name];
    assert.ok(palette, `preset ${name} exists`);
    const lightRatio = tweaks.contrastRatio(palette.light.accent, palette.light.onAccent);
    const darkRatio = tweaks.contrastRatio(palette.dark.accent, palette.dark.onAccent);
    assert.ok(lightRatio >= 4.5, `${name} light onAccent ratio ${lightRatio} must be >= 4.5`);
    assert.ok(darkRatio >= 4.5, `${name} dark onAccent ratio ${darkRatio} must be >= 4.5`);
    assert.equal(palette.light.contrast.passesAA, true);
    assert.equal(palette.dark.contrast.passesAA, true);

    const lightInkRatio = tweaks.contrastRatio(palette.light.ink, "#ffffff");
    const darkInkRatio = tweaks.contrastRatio(palette.dark.ink, "#18181b");
    assert.ok(lightInkRatio >= 4.5, `${name} light ink ratio ${lightInkRatio} must be >= 4.5`);
    assert.ok(darkInkRatio >= 4.5, `${name} dark ink ratio ${darkInkRatio} must be >= 4.5`);
  }

  // Bright yellow must pick dark text; deep blue must pick white text
  assert.equal(tweaks.pickAccessibleForeground("#ffeb3b").color, "#111827");
  assert.equal(tweaks.pickAccessibleForeground("#1d4ed8").color, "#ffffff");

  // Dead-zone midtones and extreme colors all guarantee >= 4.5:1
  for (const hex of ["#000000", "#1d4ed8", "#7a7a7a", "#808080", "#2c83a3", "#d97706", "#ffeb3b", "#ffffff"]) {
    const custom = tweaks.buildCustomPalette(hex);
    assert.ok(custom, `palette generated for ${hex}`);
    const lr = tweaks.contrastRatio(custom.light.accent, custom.light.onAccent);
    const dr = tweaks.contrastRatio(custom.dark.accent, custom.dark.onAccent);
    assert.ok(lr >= 4.5, `custom ${hex} light contrast ${lr} >= 4.5`);
    assert.ok(dr >= 4.5, `custom ${hex} dark contrast ${dr} >= 4.5`);
  }
});

test("P2-04: style node removal or head replacement rewrites CSS even when config signature is unchanged", async (t) => {
  const { doc } = installTestEnv(t);
  const storage = new Map<string, unknown>([["bodyFontScale", "120"]]);
  const instance = await tweaks.activate({
    storage: { async get(key: string) { return storage.get(key); } },
  });
  t.after(() => instance.dispose());

  const initialStyle = doc.head.querySelector('style[data-ekdp-tweaks="1"]');
  assert.ok(initialStyle);
  assert.match(initialStyle.textContent, /1\.20/);

  // Simulate host deleting style element while config stays identical
  initialStyle.remove();
  assert.equal(doc.head.querySelector('style[data-ekdp-tweaks="1"]'), null);
  globalThis.dispatchEvent(new Event("storage"));
  await setImmediate();
  const rebuiltStyle = doc.head.querySelector('style[data-ekdp-tweaks="1"]');
  assert.ok(rebuiltStyle, "rebuilt style element mounted");
  assert.match(rebuiltStyle.textContent, /1\.20/, "rebuilt style element must not stay empty due to stale CSS cache");

  // Simulate host replacing document.head wholesale
  const newHead = new FakeElement("head");
  newHead.ownerDocument = doc;
  newHead.setConnected(true);
  doc.head = newHead;
  globalThis.dispatchEvent(new Event("storage"));
  await setImmediate();
  const headReplacedStyle = doc.head.querySelector('style[data-ekdp-tweaks="1"]');
  assert.ok(headReplacedStyle, "style element recreated inside replaced head");
  assert.match(headReplacedStyle.textContent, /1\.20/);
});

test("P2-01 & P2-06: detectHostSurfaceSupport reports real hits/misses and keeps preview styles out of head", async (t) => {
  const { doc } = installTestEnv(t);
  const emptySupport = tweaks.detectHostSurfaceSupport(doc);
  assert.equal(emptySupport.widescreenSupported, false);
  assert.equal(emptySupport.sidebarTidySupported, false);
  assert.ok(emptySupport.missingReasons.widescreen);
  assert.ok(emptySupport.missingReasons.sidebarTidy);

  const { custom } = mountFullForm(doc, { widescreen: true });
  const cleanup = tweaks.renderSettings({
    ui: { theme: () => ({ scheme: "light" }), onThemeChange: () => ({ dispose() {} }) },
    onDispose(fn: () => void) { t.after(fn); },
  }, custom);

  assert.equal(doc.head.querySelector('style[data-ekdp-tweaks-preview="1"]'), null, "preview CSS must not pollute document.head");
  assert.ok(custom.querySelector('style[data-ekdp-tweaks-preview="1"]'), "preview CSS is scoped inside settings card");
  assert.ok(custom.querySelector('[data-ekdp-tweaks-surface-note="1"]'), "unmounted chat surface explains why widescreen is waiting");
  cleanup?.();

  // Add semantic chat + composer + sidebar containers
  const chatMain = doc.createElement("div");
  chatMain.className = "chat-main";
  const composer = doc.createElement("div");
  composer.className = "composer-card";
  const side = doc.createElement("aside");
  side.className = "side";
  doc.body.append(chatMain, composer, side);

  const mountedSupport = tweaks.detectHostSurfaceSupport(doc);
  assert.equal(mountedSupport.widescreenSupported, true);
  assert.equal(mountedSupport.composer, true);
  assert.equal(mountedSupport.sidebarTidySupported, true);
});

test("P2-07: shared sidebar tidy ownership preserves Monitor ksb-sidebar-tidy and shows warning in settings", async (t) => {
  const { doc } = installTestEnv(t);
  doc.documentElement.classList.add(tweaks.MONITOR_SIDEBAR_TIDY_CLASS);
  doc.documentElement.setAttribute(tweaks.SIDEBAR_TIDY_OWNERS_ATTR, "monitor");

  const storage = new Map<string, unknown>([["sidebarTidy", true]]);
  const instance = await tweaks.activate({
    storage: { async get(key: string) { return storage.get(key); } },
  });

  const owners = doc.documentElement.getAttribute(tweaks.SIDEBAR_TIDY_OWNERS_ATTR) || "";
  assert.ok(owners.split(",").includes("monitor"));
  assert.ok(owners.split(",").includes("tweaks"));
  assert.equal(doc.documentElement.classList.contains("ksb-sidebar-tidy"), true);

  const style = doc.head.querySelector('style[data-ekdp-tweaks="1"]');
  assert.match(style?.textContent || "", /html\.ekdp-tweaks-sidebar-tidy:not\(\.ksb-sidebar-tidy\)/);

  const { custom } = mountFullForm(doc, { sidebarTidy: true });
  const cleanup = tweaks.renderSettings({
    ui: { theme: () => ({ scheme: "dark" }), onThemeChange: () => ({ dispose() {} }) },
    onDispose(fn: () => void) { t.after(fn); },
  }, custom);
  const monitorNotice = custom.querySelector('[data-ekdp-tweaks-monitor-notice="true"]');
  assert.ok(monitorNotice, "Monitor overlap notice must be displayed");
  assert.match(monitorNotice.textContent, /Monitor 状态监控当前也开启了侧栏整理/);
  cleanup?.();

  // Disposing tweaks must remove only "tweaks" and keep Monitor intact
  instance.dispose();
  assert.equal(doc.documentElement.classList.contains("ksb-sidebar-tidy"), true);
  assert.equal(doc.documentElement.classList.contains(tweaks.SIDEBAR_TIDY_CLASS), false);
  assert.equal(doc.documentElement.getAttribute(tweaks.SIDEBAR_TIDY_OWNERS_ATTR), "monitor");
});

test("P2-08: invalid/partial hex gives inline feedback, preserves last valid accent, and supports one-click reset", async (t) => {
  const { doc } = installTestEnv(t);
  const storage = new Map<string, unknown>([
    ["accentPreset", "custom"],
    ["customAccentHex", "#0f9d76"],
  ]);
  const instance = await tweaks.activate({
    storage: { async get(key: string) { return storage.get(key); } },
  });
  t.after(() => instance.dispose());

  const { form, custom, controls } = mountFullForm(doc, {
    accentPreset: "custom",
    customAccentHex: "#0f9d76",
  });
  const cleanup = tweaks.renderSettings({
    storage: { async get(key: string) { return storage.get(key); } },
    ui: { theme: () => ({ scheme: "light" }), onThemeChange: () => ({ dispose() {} }) },
    onDispose(fn: () => void) { t.after(fn); },
  }, custom);
  await setImmediate();

  const hexInput = controls.get("customAccentHex")!;
  const presetSelect = controls.get("accentPreset")!;
  const style = doc.head.querySelector('style[data-ekdp-tweaks="1"]')!;
  assert.match(style.textContent, /#0f9d76/);

  for (const bad of ["#12g", "#fff", "abc"]) {
    hexInput.value = bad;
    hexInput.validity = { valid: false };
    form.dispatchEvent({ type: "input", target: hexInput, preventDefault() {}, stopPropagation() {} });
    const err = custom.querySelector('[data-ekdp-tweaks-hex-error="true"]');
    assert.ok(err, `error banner shown for invalid hex ${bad}`);
    assert.match(deepText(err), /#0f9d76/, `error banner confirms last valid color preserved for ${bad}`);
    assert.match(style.textContent, /#0f9d76/, `live stylesheet retains last valid accent for ${bad}`);
  }

  // Click one-click reset button
  const resetBtn = custom.querySelector('[data-ekdp-tweaks-reset-accent="true"]');
  assert.ok(resetBtn, "one-click reset button exists");
  resetBtn.click();
  assert.equal(presetSelect.value, "default");
  assert.equal(hexInput.value, "");
  assert.equal(custom.querySelector('[data-ekdp-tweaks-hex-error="true"]'), null);
  assert.equal(style.textContent, "", "resetting accent to default clears accent rules");

  cleanup?.();
});

test("P2-09: filters unrelated storage events, coalesces bursts, narrows MutationObserver, and defers while hidden", async (t) => {
  const { doc } = installTestEnv(t, { withObserver: true });

  // Build sidebar structure with extra control spy
  const side = doc.createElement("aside");
  side.className = "side";
  const col = doc.createElement("div");
  col.className = "col";
  const header = doc.createElement("div");
  header.className = "ch";
  const brand = doc.createElement("div");
  brand.className = "ch-brand";
  const extra = doc.createElement("div");
  extra.className = "extra-control";
  let rectCalls = 0;
  Object.assign(extra, {
    getBoundingClientRect() {
      rectCalls += 1;
      return { width: 40, height: 24 };
    },
  });
  header.append(brand, extra);
  col.append(header);
  side.append(col);
  doc.body.append(side);

  // Start hidden to prove layout measurement is deferred
  doc.hidden = true;
  doc.visibilityState = "hidden";

  let getCalls = 0;
  const storage = new Map<string, unknown>([["sidebarTidy", true]]);
  const instance = await tweaks.activate({
    storage: {
      async get(key: string) {
        getCalls += 1;
        return storage.get(key);
      },
    },
  });

  // Initial load calls storage.get once per CONFIG_KEY (10 keys) + 1 atomic skin state key
  const expectedPerReload = tweaks.CONFIG_KEYS.length + 1;
  assert.equal(getCalls, expectedPerReload);
  // While hidden, tidyHeaderSafe must NOT measure getBoundingClientRect
  assert.equal(rectCalls, 0, "no layout measurement while document is hidden");

  // Narrow MutationObserver must observe ONLY col (without subtree) and header (with subtree), NEVER body/documentElement
  assert.equal(FakeObserver.live.length, 1);
  const obs = FakeObserver.live[0]!;
  assert.equal(obs.observed.some((o) => o.target === doc.body || o.target === doc.documentElement), false);
  assert.equal(obs.observed.some((o) => o.target === col && !o.options.subtree), true);
  assert.equal(obs.observed.some((o) => o.target === header && o.options.subtree === true), true);

  // Unrelated storage events must be completely ignored
  assert.equal(tweaks.isRelevantStorageEvent({ key: "unrelated-key" }), false);
  assert.equal(tweaks.isRelevantStorageEvent({ key: null }), true);
  assert.equal(tweaks.isRelevantStorageEvent({ key: "bodyFontScale" }), true);
  assert.equal(tweaks.isRelevantStorageEvent({ key: tweaks.SKIN_STATE_KEY }), true);

  const unrelatedEvent = Object.assign(new Event("storage"), { key: "unrelated-key" });
  globalThis.dispatchEvent(unrelatedEvent);
  await setImmediate();
  assert.equal(getCalls, expectedPerReload, "unrelated storage key must trigger zero reads");

  // Burst of 3 relevant storage events coalesces into a single reload
  storage.set("density", "airy");
  globalThis.dispatchEvent(Object.assign(new Event("storage"), { key: "density" }));
  globalThis.dispatchEvent(Object.assign(new Event("storage"), { key: "bodyFontScale" }));
  globalThis.dispatchEvent(new Event("storage"));
  await setImmediate();
  assert.equal(getCalls, expectedPerReload * 2, "3 synchronous relevant storage events coalesce into 1 reload");

  // Restore visibility -> deferred measurement runs and blocks tidy because extra control is visible
  doc.hidden = false;
  doc.visibilityState = "visible";
  doc.dispatchEvent({ type: "visibilitychange", preventDefault() {}, stopPropagation() {} });
  assert.ok(rectCalls > 0, "visibilitychange triggers deferred sidebar header measurement");
  assert.equal(doc.documentElement.classList.contains(tweaks.SIDEBAR_TIDY_CLASS), false);

  // Dispose cleans up everything with zero residue
  instance.dispose();
  assert.equal(FakeObserver.live.length, 0);
  assert.equal(doc.listenerCount("visibilitychange"), 0);
  assert.equal(doc.head.querySelector('style[data-ekdp-tweaks="1"]'), null);
  assert.equal(doc.documentElement.getAttribute(tweaks.SIDEBAR_TIDY_OWNERS_ATTR), null);
});

test("P2-10 & onboarding: missing/partial form degrades safely, shows side-by-side preview, and discard restores saved state", async (t) => {
  const { doc } = installTestEnv(t);
  const storage = new Map<string, unknown>([
    ["bodyFontScale", "110"],
    ["density", "airy"],
    ["cornerStyle", "soft"],
  ]);
  const instance = await tweaks.activate({
    storage: { async get(key: string) { return storage.get(key); } },
  });
  t.after(() => instance.dispose());

  // 1) Completely missing form -> safe degraded read-only card, live stylesheet untouched
  const orphanContainer = doc.createElement("div");
  doc.body.append(orphanContainer);
  const degradedCleanup = tweaks.renderSettings({
    storage: { async get(key: string) { return storage.get(key); } },
    ui: { theme: () => ({ scheme: "light" }), onThemeChange: () => ({ dispose() {} }) },
    onDispose(fn: () => void) { t.after(fn); },
  }, orphanContainer);
  await setImmediate();

  assert.ok(orphanContainer.querySelector('[data-ekdp-tweaks-form-degraded="full"]'));
  assert.equal(orphanContainer.querySelector('[data-ekdp-tweaks-status]')?.getAttribute("data-ekdp-tweaks-status"), "degraded");
  assert.match(orphanContainer.querySelector("code")?.textContent || "", /正文 110%/);
  const style = doc.head.querySelector('style[data-ekdp-tweaks="1"]')!;
  assert.match(style.textContent, /1\.10/);
  assert.match(style.textContent, /gap: 18px/);
  degradedCleanup?.();

  // 1b) Partial form (only 2 fields bound) -> warns partial degradation & preserves saved values of missing fields
  const partialHeader = doc.createElement("div");
  partialHeader.className = "ekdp-schema-header";
  const partialForm = doc.createElement("form");
  const partialFont = makeField(doc, "bodyFontScale", "select", "120");
  const partialCorner = makeField(doc, "cornerStyle", "select", "square");
  partialForm.append(partialFont.field, partialCorner.field);
  const partialCustom = doc.createElement("div");
  partialHeader.append(partialForm, partialCustom);
  doc.body.append(partialHeader);

  const partialCleanup = tweaks.renderSettings({
    storage: { async get(key: string) { return storage.get(key); } },
    ui: { theme: () => ({ scheme: "light" }), onThemeChange: () => ({ dispose() {} }) },
    onDispose(fn: () => void) { t.after(fn); },
  }, partialCustom);
  await setImmediate();
  assert.ok(partialCustom.querySelector('[data-ekdp-tweaks-form-degraded="partial"]'));
  partialForm.dispatchEvent({ type: "change", target: partialFont.control, preventDefault() {}, stopPropagation() {} });
  assert.match(style.textContent, /1\.20/, "bound field previews immediately");
  assert.match(style.textContent, /border-radius: 4px/, "bound cornerStyle previews immediately");
  assert.match(style.textContent, /gap: 18px/, "missing density field preserves saved airy value");
  partialCleanup?.();
  await setImmediate();

  // 2) Full form -> 3-second headline, baseline/active panes, saved vs preview status, discard restores saved state
  const { form, custom, controls } = mountFullForm(doc, {
    bodyFontScale: "110",
    density: "airy",
    cornerStyle: "soft",
  });
  const fullCleanup = tweaks.renderSettings({
    storage: { async get(key: string) { return storage.get(key); } },
    ui: { theme: () => ({ scheme: "light" }), onThemeChange: () => ({ dispose() {} }) },
    onDispose(fn: () => void) { t.after(fn); },
  }, custom);
  await setImmediate();

  assert.match(custom.querySelector(".ekdp-tweaks-preview__headline")?.textContent || "", /聊天更宽、字更大、间距更舒服/);
  assert.ok(custom.querySelector('[data-ekdp-tweaks-pane="baseline"]'));
  assert.ok(custom.querySelector('[data-ekdp-tweaks-pane="active"]'));
  assert.equal(custom.querySelector('[data-ekdp-tweaks-status]')?.textContent, "已保存生效");

  // Edit bodyFontScale to 120 -> enters preview state
  const fontSelect = controls.get("bodyFontScale")!;
  fontSelect.value = "120";
  form.dispatchEvent({ type: "change", target: fontSelect, preventDefault() {}, stopPropagation() {} });
  assert.equal(custom.querySelector('[data-ekdp-tweaks-status]')?.textContent, "正在预览（未保存）");
  assert.match(style.textContent, /1\.20/);

  // Discard preview -> returns to saved 110%
  const discardBtn = custom.querySelector('[data-ekdp-tweaks-discard-preview="true"]');
  assert.ok(discardBtn && !discardBtn.hidden);
  discardBtn.click();
  await setImmediate();
  assert.equal(custom.querySelector('[data-ekdp-tweaks-status]')?.textContent, "已保存生效");
  assert.match(style.textContent, /1\.10/);

  fullCleanup?.();
});

test("W34 P1-1: primary buttons apply onAccent foreground and all presets + boundary custom colors guarantee AA hover & ink contrast", () => {
  assert.equal(tweaks.buildStylesheet(tweaks.DEFAULT_CONFIG), "");

  for (const name of ["glacier", "emerald", "amber", "coral", "teal"]) {
    const palette = tweaks.ACCENT_PRESETS[name]!;
    assert.ok(tweaks.contrastRatio(palette.light.accent, palette.light.onAccent) >= 4.5, `${name} light accent >= 4.5`);
    assert.ok(tweaks.contrastRatio(palette.light.hover, palette.light.onAccent) >= 4.5, `${name} light hover >= 4.5`);
    assert.ok(tweaks.contrastRatio(palette.light.ink, "#ffffff") >= 4.5, `${name} light ink >= 4.5`);
    assert.ok(tweaks.contrastRatio(palette.dark.accent, palette.dark.onAccent) >= 4.5, `${name} dark accent >= 4.5`);
    assert.ok(tweaks.contrastRatio(palette.dark.hover, palette.dark.onAccent) >= 4.5, `${name} dark hover >= 4.5`);
    assert.ok(tweaks.contrastRatio(palette.dark.ink, "#18181b") >= 4.5, `${name} dark ink >= 4.5`);
    assert.equal(palette.light.contrast.passesAA, true);
    assert.equal(palette.dark.contrast.passesAA, true);
  }

  for (const hex of ["#ffff00", "#00ffff", "#808080", "#000000", "#ff00ff", "#0891b2", "#ffffff", "#1d4ed8"]) {
    const custom = tweaks.buildCustomPalette(hex);
    assert.ok(custom, `custom palette for ${hex}`);
    assert.ok(tweaks.contrastRatio(custom.light.accent, custom.light.onAccent) >= 4.5, `${hex} light accent >= 4.5`);
    assert.ok(tweaks.contrastRatio(custom.light.hover, custom.light.onAccent) >= 4.5, `${hex} light hover >= 4.5`);
    assert.ok(tweaks.contrastRatio(custom.light.ink, "#ffffff") >= 4.5, `${hex} light ink >= 4.5`);
    assert.ok(tweaks.contrastRatio(custom.dark.accent, custom.dark.onAccent) >= 4.5, `${hex} dark accent >= 4.5`);
    assert.ok(tweaks.contrastRatio(custom.dark.hover, custom.dark.onAccent) >= 4.5, `${hex} dark hover >= 4.5`);
    assert.ok(tweaks.contrastRatio(custom.dark.ink, "#18181b") >= 4.5, `${hex} dark ink >= 4.5`);
  }

  const yellowCss = tweaks.buildStylesheet({ accentPreset: "custom", customAccentHex: "#ffff00" });
  assert.match(yellowCss, /--ekdp-tweaks-on-accent: #111827;/);
  assert.match(yellowCss, /\.ekdp-p-btn-primary[\s\S]*color: var\(--ekdp-tweaks-on-accent/);
  assert.match(yellowCss, /button\[class\*="primary"\][\s\S]*color: var\(--ekdp-tweaks-on-accent/);
  assert.match(yellowCss, /:hover[\s\S]*background: var\(--ekdp-tweaks-accent-hover[\s\S]*color: var\(--ekdp-tweaks-on-accent/);
});

test("W34 P1-3: sidebarTidy activated before aside.side mounts watches for mount, backs off on extra control, and narrows observer", async (t) => {
  const { doc } = installTestEnv(t, { withObserver: true });
  t.mock.timers.enable({ apis: ["setTimeout"] });

  const storage = new Map<string, unknown>([["sidebarTidy", true]]);
  const instance = await tweaks.activate({
    storage: { async get(key: string) { return storage.get(key); } },
  });
  t.after(() => instance.dispose());

  // Initially aside.side is not mounted: tidy class is applied and a temporary mount observer watches body
  assert.equal(doc.documentElement.classList.contains(tweaks.SIDEBAR_TIDY_CLASS), true);
  assert.equal(doc.documentElement.getAttribute(tweaks.SIDEBAR_TIDY_OWNERS_ATTR), "tweaks");
  assert.equal(FakeObserver.live.length, 1);
  const waitObs = FakeObserver.live[0]!;
  assert.equal(waitObs.observed.some((o) => o.target === doc.body && o.options.subtree === true), true);

  // Unrelated DOM mutation before sidebar mounts keeps waiting without switching observer
  const unrelated = doc.createElement("div");
  doc.body.append(unrelated);
  waitObs.emit([{ target: doc.body, addedNodes: [unrelated] }]);
  assert.equal(FakeObserver.live.length, 1);
  assert.equal(FakeObserver.live[0], waitObs);

  // SPA mounts aside.side > .col > .ch with a visible extra device selector
  const side = doc.createElement("aside");
  side.className = "side";
  const col = doc.createElement("div");
  col.className = "col";
  const header = doc.createElement("div");
  header.className = "ch";
  const brand = doc.createElement("div");
  brand.className = "ch-brand";
  let extraVisible = true;
  const deviceSelector = doc.createElement("div");
  deviceSelector.className = "device-selector";
  Object.assign(deviceSelector, {
    getBoundingClientRect() {
      return extraVisible ? { width: 48, height: 24 } : { width: 0, height: 0 };
    },
  });
  header.append(brand, deviceSelector);
  col.append(header);
  side.append(col);
  doc.body.append(side);

  waitObs.emit([{ target: doc.body, addedNodes: [side] }]);

  // Safety guard backs off immediately and switches to a narrow observer on col + header only
  assert.equal(doc.documentElement.classList.contains(tweaks.SIDEBAR_TIDY_CLASS), false);
  assert.equal(doc.documentElement.getAttribute(tweaks.SIDEBAR_TIDY_OWNERS_ATTR), null);
  assert.equal(waitObs.disconnected, true, "wide mount observer must be disconnected once sidebar mounts");
  assert.equal(FakeObserver.live.length, 1);
  const narrowObs = FakeObserver.live[0]!;
  assert.equal(narrowObs.observed.some((o) => o.target === doc.body || o.target === doc.documentElement), false);
  assert.equal(narrowObs.observed.some((o) => o.target === col && !o.options.subtree), true);
  assert.equal(narrowObs.observed.some((o) => o.target === header && o.options.subtree === true), true);

  // If the extra control later hides, the narrow observer restores sidebarTidy cleanly
  extraVisible = false;
  narrowObs.emit([{ target: header, type: "attributes", attributeName: "hidden" }]);
  t.mock.timers.tick(150);
  assert.equal(doc.documentElement.classList.contains(tweaks.SIDEBAR_TIDY_CLASS), true);
  assert.equal(doc.documentElement.getAttribute(tweaks.SIDEBAR_TIDY_OWNERS_ATTR), "tweaks");
});

test("W34 P2-3: discardPreview restores form controls so theme change never resurrects draft, and slow submit >120ms syncs saved status", async (t) => {
  const { doc } = installTestEnv(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });

  const storage = new Map<string, unknown>([
    ["widescreen", false],
    ["bodyFontScale", "110"],
    ["accentPreset", "default"],
    ["customAccentHex", ""],
  ]);
  const instance = await tweaks.activate({
    storage: { async get(key: string) { return storage.get(key); } },
  });
  t.after(() => instance.dispose());

  const themeListeners: Array<(theme: { scheme: string }) => void> = [];
  const { form, custom, controls } = mountFullForm(doc, {
    widescreen: false,
    bodyFontScale: "110",
    accentPreset: "default",
    customAccentHex: "",
  });

  const cleanup = tweaks.renderSettings({
    storage: { async get(key: string) { return storage.get(key); } },
    ui: {
      theme: () => ({ scheme: "light" }),
      onThemeChange: (fn: (theme: { scheme: string }) => void) => {
        themeListeners.push(fn);
        return { dispose() { themeListeners.length = 0; } };
      },
    },
    onDispose(fn: () => void) { t.after(fn); },
  }, custom);
  await setImmediate();

  const style = doc.head.querySelector('style[data-ekdp-tweaks="1"]')!;
  const widescreenSwitch = controls.get("widescreen")!;
  const fontSelect = controls.get("bodyFontScale")!;
  const presetSelect = controls.get("accentPreset")!;
  const hexInput = controls.get("customAccentHex")!;

  // Edit multiple controls into preview state
  widescreenSwitch.setAttribute("aria-checked", "true");
  fontSelect.value = "120";
  presetSelect.value = "custom";
  hexInput.value = "#ff00ff";
  form.dispatchEvent({ type: "change", target: fontSelect, preventDefault() {}, stopPropagation() {} });
  assert.equal(custom.querySelector('[data-ekdp-tweaks-status]')?.textContent, "正在预览（未保存）");
  assert.match(style.textContent, /1\.20/);

  // Discard preview -> restores all bound DOM controls back to savedConfig
  const discardBtn = custom.querySelector('[data-ekdp-tweaks-discard-preview="true"]')!;
  discardBtn.click();
  await setImmediate();
  assert.equal(widescreenSwitch.getAttribute("aria-checked"), "false");
  assert.equal(fontSelect.value, "110");
  assert.equal(presetSelect.value, "default");
  assert.equal(hexInput.value, "");
  assert.equal(custom.querySelector('[data-ekdp-tweaks-status]')?.textContent, "已保存生效");
  assert.equal(discardBtn.hidden, true);

  // Trigger host theme switch -> must NOT resurrect discarded draft
  assert.equal(themeListeners.length, 1);
  themeListeners[0]!({ scheme: "dark" });
  await setImmediate();
  assert.equal(custom.querySelector('[data-ekdp-tweaks-status]')?.textContent, "已保存生效");
  assert.equal(discardBtn.hidden, true);
  assert.match(style.textContent, /1\.10/);
  assert.doesNotMatch(style.textContent, /1\.20/);
  assert.doesNotMatch(style.textContent, /#ff00ff/);

  // Slow storage write (> 120ms): edit font to 120 and submit
  fontSelect.value = "120";
  form.dispatchEvent({ type: "change", target: fontSelect, preventDefault() {}, stopPropagation() {} });
  assert.equal(custom.querySelector('[data-ekdp-tweaks-status]')?.textContent, "正在预览（未保存）");

  form.dispatchEvent({ type: "submit", target: form, preventDefault() {}, stopPropagation() {} });
  // At 60ms, storage still has old value 110
  t.mock.timers.tick(60);
  await setImmediate();
  assert.equal(custom.querySelector('[data-ekdp-tweaks-status]')?.textContent, "正在预览（未保存）");

  // Simulate host finishing slow serial writes at 140ms
  t.mock.timers.tick(80);
  storage.set("bodyFontScale", "120");
  // Next backoff probe at 160ms picks up saved config and exits preview state cleanly
  t.mock.timers.tick(30);
  await setImmediate();
  await setImmediate();
  assert.equal(custom.querySelector('[data-ekdp-tweaks-status]')?.textContent, "已保存生效");
  assert.equal(discardBtn.hidden, true);

  cleanup?.();
});

test("Final audit P1-3: clicking host save button (preventDefault + sync disabled, no form submit) syncs saved state cleanly", async (t) => {
  const { doc } = installTestEnv(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });

  const storage = new Map<string, unknown>([
    ["widescreen", false],
    ["bodyFontScale", "105"],
    ["accentPreset", "default"],
    ["customAccentHex", ""],
  ]);
  const instance = await tweaks.activate({
    storage: { async get(key: string) { return storage.get(key); } },
  });
  t.after(() => instance.dispose());

  const { form, custom, controls } = mountFullForm(doc, {
    widescreen: false,
    bodyFontScale: "105",
    accentPreset: "default",
    customAccentHex: "",
  });

  // Mount a realistic host schema-settings actions bar where button[type="submit"] prevents
  // default submit, sets disabled=true synchronously, and writes storage asynchronously.
  const actionsBar = doc.createElement("div");
  actionsBar.className = "ekdp-kit-schema-actions";
  const saveBtn = doc.createElement("button") as FakeElement & { disabled: boolean };
  saveBtn.setAttribute("type", "submit");
  saveBtn.textContent = "保存设置";
  saveBtn.disabled = false;
  saveBtn.addEventListener("click", (event) => {
    event.preventDefault();
    saveBtn.disabled = true;
    saveBtn.setAttribute("disabled", "");
    const nextFont = controls.get("bodyFontScale")!.value!;
    setTimeout(() => {
      storage.set("bodyFontScale", nextFont);
      saveBtn.disabled = false;
      saveBtn.removeAttribute("disabled");
    }, 90);
  });
  actionsBar.append(saveBtn);
  form.append(actionsBar);

  const cleanup = tweaks.renderSettings({
    storage: { async get(key: string) { return storage.get(key); } },
    ui: {
      theme: () => ({ scheme: "light" }),
      onThemeChange: () => ({ dispose() {} }),
    },
    onDispose(fn: () => void) { t.after(fn); },
  }, custom);
  await setImmediate();

  const fontSelect = controls.get("bodyFontScale")!;
  const discardBtn = custom.querySelector('[data-ekdp-tweaks-discard-preview="true"]')!;
  const style = doc.head.querySelector('style[data-ekdp-tweaks="1"]')!;

  // Case 1: direct saveBtn.click() (FakeDOM non-bubbling path after host onClick sets disabled=true)
  fontSelect.value = "120";
  form.dispatchEvent({ type: "change", target: fontSelect, preventDefault() {}, stopPropagation() {} });
  assert.equal(custom.querySelector('[data-ekdp-tweaks-status]')?.textContent, "正在预览（未保存）");

  saveBtn.click();
  assert.equal(saveBtn.disabled, true);
  t.mock.timers.tick(60);
  await setImmediate();
  assert.equal(custom.querySelector('[data-ekdp-tweaks-status]')?.textContent, "正在预览（未保存）");

  t.mock.timers.tick(100);
  await setImmediate();
  await setImmediate();
  assert.equal(custom.querySelector('[data-ekdp-tweaks-status]')?.textContent, "已保存生效");
  assert.equal(discardBtn.hidden, true);
  assert.match(style.textContent, /1\.20/);

  // Case 2: edit again to 110 and click "放弃预览" -> must restore newly saved 120, NOT stale 105
  fontSelect.value = "110";
  form.dispatchEvent({ type: "change", target: fontSelect, preventDefault() {}, stopPropagation() {} });
  assert.equal(custom.querySelector('[data-ekdp-tweaks-status]')?.textContent, "正在预览（未保存）");
  discardBtn.click();
  await setImmediate();
  assert.equal(fontSelect.value, "120");
  assert.equal(custom.querySelector('[data-ekdp-tweaks-status]')?.textContent, "已保存生效");
  assert.match(style.textContent, /1\.20/);

  // Case 3: real browser capture-phase event arriving at form before target disables saveBtn
  fontSelect.value = "115";
  form.dispatchEvent({ type: "change", target: fontSelect, preventDefault() {}, stopPropagation() {} });
  const browserClickEvent = { type: "click", target: saveBtn, eventPhase: 1, preventDefault() {}, stopPropagation() {} };
  form.dispatchEvent(browserClickEvent as unknown as Parameters<typeof form.dispatchEvent>[0]);
  saveBtn.dispatchEvent(browserClickEvent as unknown as Parameters<typeof saveBtn.dispatchEvent>[0]);
  t.mock.timers.tick(60);
  await setImmediate();
  t.mock.timers.tick(100);
  await setImmediate();
  await setImmediate();
  assert.equal(custom.querySelector('[data-ekdp-tweaks-status]')?.textContent, "已保存生效");
  assert.match(style.textContent, /1\.15/);

  cleanup?.();
});

test("Skin 2.0 presets: 5 simple + 5 showcase skins satisfy WCAG AA contrast and official outputs zero CSS", () => {
  assert.equal(tweaks.SIMPLE_SKIN_PRESETS.length, 5);
  assert.equal(tweaks.SHOWCASE_SKIN_PRESETS.length, 5);
  assert.equal(tweaks.BUILTIN_SKINS.length, 10);

  const official = tweaks.BUILTIN_SKINS.find((s) => s.id === tweaks.OFFICIAL_SKIN_ID);
  assert.ok(official, "official preset exists");

  const officialRes = tweaks.buildCompositeStylesheet({
    tweaksConfig: tweaks.DEFAULT_CONFIG,
    skin: official,
  });
  assert.equal(officialRes.skinActive, false);
  assert.equal(officialRes.wallpaperActive, false);
  assert.equal(officialRes.css, "");

  for (const skin of tweaks.BUILTIN_SKINS) {
    for (const scheme of ["light", "dark"] as const) {
      const p = skin.palette[scheme];
      assert.ok(tweaks.contrastRatio(p.text, p.bg) >= 4.5, `${skin.id} ${scheme} text/bg >= 4.5`);
      assert.ok(tweaks.contrastRatio(p.accent, p.onAccent) >= 4.5, `${skin.id} ${scheme} accent/onAccent >= 4.5`);
      assert.ok(tweaks.contrastRatio(p.accentHover, p.onAccent) >= 4.5, `${skin.id} ${scheme} hover/onAccent >= 4.5`);
      assert.ok(p.contrastRatio >= 4.5, `${skin.id} ${scheme} recorded contrastRatio >= 4.5`);
    }
  }
});

test("Skin 2.0 L1-L4 composite CSS: respects accent override, wallpaper reading plate, and bans backdrop-filter on .a-msg", () => {
  const dream = tweaks.SHOWCASE_SKIN_PRESETS.find((s) => s.id === "dream-glass")!;
  assert.ok(dream);

  const skinAccentRes = tweaks.buildCompositeStylesheet({
    tweaksConfig: { ...tweaks.DEFAULT_CONFIG, accentPreset: "coral", widescreen: true, chatMaxWidth: 1280 },
    skin: dream,
    preferences: { accentOverrideMode: "skin" },
  });
  assert.equal(skinAccentRes.skinActive, true);
  assert.equal(skinAccentRes.wallpaperActive, true);
  assert.match(skinAccentRes.css, /--color-bg:/);
  assert.match(skinAccentRes.css, /--ekdp-tweaks-chat-max-width:\s*1280px/);
  assert.match(skinAccentRes.css, /--p-content-max:\s*min\(var\(--ekdp-tweaks-chat-max-width\), 100%\)/);
  assert.match(skinAccentRes.css, /--read-max:\s*min\(var\(--ekdp-tweaks-chat-max-width\), 100%\)/);
  assert.doesNotMatch(skinAccentRes.css, /--ekdp-tweaks-accent:/, "skin mode does not let tweaks accent overwrite skin");

  const tweaksAccentRes = tweaks.buildCompositeStylesheet({
    tweaksConfig: { ...tweaks.DEFAULT_CONFIG, accentPreset: "coral" },
    skin: dream,
    preferences: { accentOverrideMode: "tweaks" },
  });
  assert.match(tweaksAccentRes.css, /--ekdp-tweaks-accent:/, "tweaks override mode layers personal accent over skin");

  // Performance & anti-flicker invariant: never apply live backdrop-filter to
  // streaming assistant messages (.a-msg) or full-height scrolling containers
  // (aside.side / .pt-shell), which trigger macOS Metal/CoreAnimation flicker in Electron.
  for (const skin of tweaks.BUILTIN_SKINS) {
    const res = tweaks.buildCompositeStylesheet({ tweaksConfig: tweaks.DEFAULT_CONFIG, skin });
    assert.doesNotMatch(
      res.css,
      /\.a-msg[^{]*\{[^}]*backdrop-filter/i,
      `${skin.id} must not attach backdrop-filter directly to .a-msg`,
    );
    assert.doesNotMatch(
      res.css,
      /(aside\.side|\.pt-shell)[^{]*\{[^}]*backdrop-filter/i,
      `${skin.id} must not attach backdrop-filter to scrolling sidebar/right-panel containers`,
    );
  }
});

test("Skin 2.0 L4 CSS sanitizer blocks dangerous rules/URLs, balances braces, resolves local blob assets, and appends anti-lockout", () => {
  const assets = new Map<string, string>([
    ["bg.webp", "blob:https://local.test/1111"],
    ["bad.webp", "https://evil.example/leak.png"],
  ]);
  const hostile = [
    '@import url("https://evil.example/a.css");',
    '@charset "utf-8";',
    "</style><script>alert(1)</script>",
    '.box { background-image: url("https://evil.example/t.png"); color: expression(alert(1)); }',
    '.ok { background-image: url("asset://bg.webp"); }',
    '.spoof { background-image: url("asset://bad.webp"); }',
    '.js { background: url("javascript:alert(1)"); }',
    ".unclosed { color: red;",
  ].join("\n");

  const out = tweaks.sanitizeCustomCss(hostile, { assetUrls: assets });
  assert.ok(out.blockedCount >= 5, `expected >= 5 blocked items, got ${out.blockedCount}`);
  assert.ok(out.warnings.length >= 3);
  assert.doesNotMatch(out.css, /@import/i);
  assert.doesNotMatch(out.css, /<script/i);
  assert.doesNotMatch(out.css, /https:\/\/evil\.example/i);
  assert.doesNotMatch(out.css, /javascript:/i);
  assert.doesNotMatch(out.css, /expression\s*\(/i);
  assert.match(out.css, /url\("blob:https:\/\/local\.test\/1111"\)/);
  assert.match(out.css, /\.spoof\s*\{\s*background-image:\s*none;/);

  // Verify braces are balanced
  const opens = (out.css.match(/\{/g) || []).length;
  const closes = (out.css.match(/\}/g) || []).length;
  assert.equal(opens, closes);

  // Verify anti-lockout CSS is always appended when L4 customCss is present
  const retro = tweaks.SHOWCASE_SKIN_PRESETS.find((s) => s.id === "retro-qq-2009")!;
  const compiled = tweaks.buildCompositeStylesheet({ tweaksConfig: tweaks.DEFAULT_CONFIG, skin: retro });
  assert.ok(compiled.css.includes('[data-ekdp-skin-safe-reset="1"]'));
  assert.ok(tweaks.ANTI_LOCKOUT_CSS.includes('[data-ekdp-skin-studio="1"]'));
});

test("Skin 2.0 share codes: kimi-skin-v1 roundtrip and Codex codex-theme-v1 native import", () => {
  const claude = tweaks.SHOWCASE_SKIN_PRESETS.find((s) => s.id === "claude-studio")!;
  const shareCode = tweaks.encodeSkinShareCode(claude);
  assert.ok(shareCode.startsWith("kimi-skin-v1:"));

  const decoded = tweaks.decodeSkinShareCode(shareCode);
  assert.equal(decoded.ok, true);
  if (decoded.ok) {
    assert.equal(decoded.source, "kimi-skin-v1");
    assert.equal(decoded.skin.name, claude.name);
    assert.equal(decoded.skin.builtin, false);
    assert.equal(decoded.skin.palette.dark.accent, claude.palette.dark.accent);
  }

  const codexInput = 'codex-theme-v1:{"codeThemeId":"catppuccin-mocha","variant":"dark","theme":{"accent":"#cba6f7","ink":"#cdd6f4","surface":"#1e1e2e","contrast":65}}';
  const codexDecoded = tweaks.decodeSkinShareCode(codexInput);
  assert.equal(codexDecoded.ok, true);
  if (codexDecoded.ok) {
    assert.equal(codexDecoded.source, "codex-theme-v1");
    assert.equal(codexDecoded.skin.appearance, "dark");
    assert.equal(codexDecoded.skin.palette.dark.bg, "#1e1e2e");
    assert.ok(tweaks.contrastRatio(codexDecoded.skin.palette.dark.text, codexDecoded.skin.palette.dark.bg) >= 4.5);
    assert.ok(tweaks.contrastRatio(codexDecoded.skin.palette.dark.accent, codexDecoded.skin.palette.dark.onAccent) >= 4.5);
  }

  const invalid = tweaks.decodeSkinShareCode("not-a-valid-skin");
  assert.equal(invalid.ok, false);
});

test("Skin 2.0 one-photo pixel quantization and standard STORE ZIP archive generation", () => {
  // Light warm sky + vivid blue accent pixels
  const lightPixels = new Uint8Array(10 * 10 * 4);
  for (let i = 0; i < 100; i += 1) {
    const off = i * 4;
    if (i < 80) {
      lightPixels[off] = 246;
      lightPixels[off + 1] = 240;
      lightPixels[off + 2] = 232;
      lightPixels[off + 3] = 255;
    } else {
      lightPixels[off] = 24;
      lightPixels[off + 1] = 118;
      lightPixels[off + 2] = 238;
      lightPixels[off + 3] = 255;
    }
  }
  const lightExtracted = tweaks.extractPaletteFromPixels(lightPixels, 10, 10);
  assert.equal(lightExtracted.scheme, "light");
  assert.match(lightExtracted.accentHex, /^#[0-9a-f]{6}$/);

  const generated = tweaks.buildSkinFromExtractedColors({
    name: "sunset-sakura.webp",
    blobId: "blob-1",
    assetName: "wallpapers/sunset-sakura.webp",
    extracted: lightExtracted,
  });
  assert.equal(generated.wallpaper.mode, "blob");
  assert.equal(generated.wallpaper.blobId, "blob-1");
  assert.equal(generated.material.readingPlate, true);
  assert.ok(tweaks.contrastRatio(generated.palette.light.text, generated.palette.light.bg) >= 4.5);

  // Dark scene pixels
  const darkPixels = new Uint8Array(10 * 10 * 4);
  for (let i = 0; i < 100; i += 1) {
    const off = i * 4;
    darkPixels[off] = 18;
    darkPixels[off + 1] = 24;
    darkPixels[off + 2] = 42;
    darkPixels[off + 3] = 255;
  }
  const darkExtracted = tweaks.extractPaletteFromPixels(darkPixels, 10, 10);
  assert.equal(darkExtracted.scheme, "dark");

  // ZIP writer produces valid PK0304 local header, PK0102 central directory, PK0506 EOCD
  const zipBytes = tweaks.buildZipArchive([
    { name: "skin.json", data: JSON.stringify({ name: "测试皮肤" }) },
    { name: "../escape/wallpaper.png", data: new Uint8Array([137, 80, 78, 71]) },
  ]);
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  assert.equal(view.getUint32(0, true), 0x04034b50, "ZIP local file header signature");
  assert.equal(view.getUint32(zipBytes.length - 22, true), 0x06054b50, "ZIP EOCD signature");
  assert.equal(view.getUint16(zipBytes.length - 12, true), 2, "ZIP entry count");
  const asciiText = new TextDecoder().decode(zipBytes);
  assert.ok(asciiText.includes("skin.json"));
  assert.ok(asciiText.includes("escape/wallpaper.png"), "path traversal segments stripped");
  assert.ok(!asciiText.includes("../"));
});

test("Skin 2.0 lifecycle: activates skin, mounts wallpaper & semantic anchors, renders studio panel, resets via command, follows panel resize, and disposes cleanly", async (t) => {
  const { doc, resizeObservers } = installTestEnv(t, { withObserver: true });

  // Mount representative official Kimi Code DOM skeleton (home screen)
  const app = doc.createElement("div");
  app.className = "app";
  const side = doc.createElement("aside");
  side.className = "side";
  const chatMain = doc.createElement("main");
  chatMain.className = "con chat-main";
  const emptyComposer = doc.createElement("div");
  emptyComposer.className = "empty-composer";
  const composerCard = doc.createElement("div");
  composerCard.className = "composer-card";
  chatMain.append(emptyComposer, composerCard);
  app.append(side, chatMain);
  doc.body.append(app);

  const storage = new Map<string, unknown>([
    [tweaks.SKIN_STATE_KEY, { activeSkinId: "dream-glass", preferences: { quickSwitcherMode: "auto" }, customSkinIds: [] }],
  ]);

  let panelSpec: { title: string; render: (el: FakeElement) => (() => void) | void } | undefined;
  let floatingRender: ((el: FakeElement) => (() => void) | void) | null = null;
  const registeredCommands = new Map<string, () => Promise<unknown> | unknown>();
  let entrySpec: { id: string; title: string } | undefined;
  let entryAdded = false;

  const instance = await tweaks.activate({
    plugin: { surface: "main" },
    storage: {
      async get(key: string) { return storage.get(key); },
      async set(key: string, val: unknown) { storage.set(key, val); },
      async delete(key: string) { storage.delete(key); },
    },
    rightPanel: {
      mount(spec: { title: string; render: (el: FakeElement) => (() => void) | void }) {
        panelSpec = spec;
        return { open() {}, close() {}, dispose() {} };
      },
    },
    entry: {
      add(spec: { id: string; title: string }) {
        entrySpec = spec;
        entryAdded = true;
        return { dispose() { entryAdded = false; } };
      },
    },
    ui: {
      theme: () => ({ scheme: "dark" }),
      onThemeChange: () => ({ dispose() {} }),
      mount(_slot: string, render: (el: FakeElement) => (() => void) | void) {
        floatingRender = render;
        return { dispose() {} };
      },
    },
    commands: {
      async register(id: string, def: { title: string; run: () => Promise<unknown> | unknown }) {
        registeredCommands.set(id, def.run);
        return { dispose() { registeredCommands.delete(id); } };
      },
    },
  });

  // 1) Active skin applied with root attrs, wallpaper backdrop, semantic anchors & route=home
  assert.equal(doc.documentElement.getAttribute(tweaks.SKIN_ACTIVE_ATTR), "1");
  assert.equal(doc.documentElement.getAttribute(tweaks.SKIN_ID_ATTR), "dream-glass");
  assert.equal(doc.documentElement.getAttribute(tweaks.SKIN_WALLPAPER_ATTR), "1");
  assert.equal(doc.documentElement.getAttribute(tweaks.SKIN_ROUTE_ATTR), "home");
  assert.equal(side.getAttribute(tweaks.SKIN_REGION_ATTR), "sidebar");
  assert.equal(chatMain.getAttribute(tweaks.SKIN_REGION_ATTR), "chat-main");
  assert.equal(composerCard.getAttribute(tweaks.SKIN_REGION_ATTR), "composer");
  assert.ok(doc.body.querySelector('[data-ekdp-skin-backdrop="1"]'));
  assert.equal(entryAdded, true);
  assert.equal(entrySpec?.title, "外观与皮肤", "upgraded legacy entry and panel use the new plugin name");
  assert.equal(panelSpec?.title, "外观与皮肤");
  assert.ok(registeredCommands.has(tweaks.COMMAND_OPEN));
  assert.ok(registeredCommands.has(tweaks.COMMAND_RESET));
  assert.ok(registeredCommands.has(tweaks.COMMAND_CYCLE));

  // 2) Render rebuilt single-stage Studio Panel, check O(1) persistent cards & sub-views
  assert.ok(panelSpec);
  const panelHost = doc.createElement("div");
  doc.body.append(panelHost);
  const cleanupPanel = (panelSpec as { render: (el: FakeElement) => (() => void) | void }).render(panelHost);
  assert.ok(panelHost.querySelector('[data-ekdp-skin-studio="1"]'));
  assert.ok(panelHost.querySelector('[data-ekdp-skin-safe-reset="1"]'));
  assert.ok(panelHost.querySelector('[data-ekdp-onboarding="1"]'));
  const initialCards = panelHost.querySelectorAll('[data-skin-card]');
  assert.equal(initialCards.length, 10, "gallery renders all 10 built-in skins");
  const dreamCardBefore = panelHost.querySelector('[data-skin-card="dream-glass"]');
  assert.ok(dreamCardBefore);

  // Filter chips (全部 / 氛围高定 / 轻量护眼 / 我的皮肤 / 收藏)
  const filterTabs = panelHost.querySelectorAll('[role="tab"]');
  assert.equal(filterTabs.length, 5);
  for (const tab of filterTabs) tab.click();
  filterTabs[0]!.click();

  // Open each sub-view (studio / import / layout) and verify view switching without errors
  for (const viewId of ["studio", "import", "layout"]) {
    const btn = panelHost.querySelector(`[data-ekdp-open-view="${viewId}"]`);
    assert.ok(btn, `quick button opens ${viewId} view`);
    btn.click();
    assert.equal(panelHost.querySelector(`[data-ekdp-view="${viewId}"]`)?.hidden, false);
  }

  assert.ok(floatingRender);
  const floatHost = doc.createElement("div");
  doc.body.append(floatHost);
  const cleanupFloat = (floatingRender as (el: FakeElement) => (() => void) | void)(floatHost);
  assert.ok(floatHost.querySelector('[data-ekdp-skin-quick-switcher="1"]'));
  assert.equal(floatHost.querySelector("canvas"), null, "ambient particles must use pure CSS GPU layers instead of 60fps fullscreen canvas");
  const particlesHost = floatHost.querySelector('[data-ekdp-skin-particles="1"]');
  assert.ok(particlesHost, "dream-glass mounts pure-CSS particle layer");
  assert.ok((particlesHost?.children.length ?? 0) >= 6, "dream-glass populates deterministic stardust particles");
  const quickWrap = floatHost.querySelector('[data-ekdp-skin-quick-switcher="1"]')!;
  assert.equal(quickWrap.style.right, "16px", "default quick switcher stays at the window edge");
  const panel = doc.createElement("aside") as FakeElement & { getBoundingClientRect(): { width: number; height: number; left: number; right: number } };
  panel.className = "session-info";
  let panelBounds = { width: 320, height: 600, left: 1120, right: 1440 };
  panel.getBoundingClientRect = () => panelBounds;
  doc.body.append(panel);
  resizeObservers[0]!.emit([{ target: panel, contentRect: panelBounds } as unknown as ResizeObserverEntry]);
  assert.equal(quickWrap.style.right, "334px", "right offset follows the panel's actual left edge");
  panelBounds = { ...panelBounds, width: 48, height: 44, left: 1392 };
  resizeObservers[0]!.emit([{ target: panel, contentRect: panelBounds } as unknown as ResizeObserverEntry]);
  assert.equal(quickWrap.style.right, "62px", "collapsing the panel moves the switcher without a reopen or window resize");
  panelBounds = { ...panelBounds, width: 320, left: 1120 };
  resizeObservers[0]!.emit([{ target: panel, contentRect: panelBounds } as unknown as ResizeObserverEntry]);
  assert.equal(quickWrap.style.right, "334px", "re-expanding restores the same offset");

  // Switching to codex-anime-stage (sakura) updates pure-CSS sakura particles AND preserves persistent card DOM identity
  await (instance as { runtime?: { selectSkin: (id: string) => Promise<void> } }).runtime?.selectSkin("codex-anime-stage");
  assert.equal(panelHost.querySelector('[data-skin-card="dream-glass"]'), dreamCardBefore, "switching skin must update cards in-place in O(1) without recreating DOM nodes");
  assert.equal(floatHost.querySelector("canvas"), null);
  assert.equal(particlesHost?.getAttribute("data-effect"), "sakura");
  assert.ok((particlesHost?.children.length ?? 0) >= 6, "codex-anime-stage populates deterministic sakura particles");

  // 3) COMMAND_RESET restores official skin & clears semantic anchors, wallpaper backdrop, and stylesheet content
  await registeredCommands.get(tweaks.COMMAND_RESET)!();
  assert.equal(doc.documentElement.getAttribute(tweaks.SKIN_ACTIVE_ATTR), null);
  assert.equal(doc.documentElement.getAttribute(tweaks.SKIN_ID_ATTR), null);
  assert.equal(doc.documentElement.getAttribute(tweaks.SKIN_ROUTE_ATTR), null);
  assert.equal(side.getAttribute(tweaks.SKIN_REGION_ATTR), null);
  assert.equal(doc.body.querySelector('[data-ekdp-skin-backdrop="1"]'), null);
  assert.equal(doc.head.querySelector('style[data-ekdp-tweaks="1"]')?.textContent, "");

  // 4) Cleanup & dispose leave zero residue
  cleanupPanel?.();
  cleanupFloat?.();
  instance.dispose();
  assert.equal(doc.head.querySelector('style[data-ekdp-tweaks="1"]'), null);
  assert.equal(FakeObserver.live.length, 0);
  assert.equal(registeredCommands.size, 0);
  assert.equal(entryAdded, false);
});

test("Skin 2.0 multi-ecosystem import: VS Code JSONC, Base16 YAML, Base24 JSON, and Codex themes auto-convert with AA contrast", () => {
  // 1) VS Code JSONC theme with comments & trailing commas
  const vsCodeJsonc = `{
    // Tokyo Night inspired sample
    "name": "Tokyo Night Storm",
    "type": "dark",
    "colors": {
      "editor.background": "#1a1b26",
      "editor.foreground": "#c0caf5",
      "sideBar.background": "#16161e",
      "button.background": "#7aa2f7",
      "input.background": "#1f2335",
      "panel.border": "#292e42",
    },
    "tokenColors": [
      { "scope": "string", "settings": { "foreground": "#9ece6a" } },
      { "scope": ["keyword", "storage.type"], "settings": { "foreground": "#bb9af7" } },
    ]
  }`;
  const vsRes = tweaks.decodeSkinShareCode(vsCodeJsonc);
  assert.equal(vsRes.ok, true);
  if (vsRes.ok) {
    assert.equal(vsRes.source, "vscode-theme");
    assert.equal(vsRes.skin.appearance, "dark");
    assert.equal(vsRes.skin.palette.dark.bg, "#1a1b26");
    assert.ok(tweaks.contrastRatio(vsRes.skin.palette.dark.text, vsRes.skin.palette.dark.bg) >= 4.5);
    assert.ok(tweaks.contrastRatio(vsRes.skin.palette.dark.accent, vsRes.skin.palette.dark.onAccent) >= 4.5);
    assert.ok(tweaks.contrastRatio(vsRes.skin.palette.light.text, vsRes.skin.palette.light.bg) >= 4.5);
  }

  // 2) Base16 YAML with inline comments
  const base16Yaml = [
    'scheme: "Gruvbox Dark"',
    'author: "Dawid Kurek"',
    'base00: "282828" # background',
    'base01: "3c3836"',
    'base02: "504945"',
    'base03: "665c54"',
    'base04: "bdae93"',
    'base05: "d5c4a1" # foreground',
    'base08: "fb4934"',
    'base0B: "b8bb26"',
    'base0D: "83a598" # accent',
    'base0E: "d3869b"',
  ].join("\n");
  const b16Res = tweaks.decodeSkinShareCode(base16Yaml);
  assert.equal(b16Res.ok, true);
  if (b16Res.ok) {
    assert.equal(b16Res.source, "base16");
    assert.equal(b16Res.skin.name, "Gruvbox Dark");
    assert.equal(b16Res.skin.palette.dark.bg, "#282828");
    assert.ok(tweaks.contrastRatio(b16Res.skin.palette.dark.text, b16Res.skin.palette.dark.bg) >= 4.5);
  }

  // 3) Base24 JSON
  const base24Json = JSON.stringify({
    name: "Catppuccin Base24",
    palette: {
      base00: "#1e1e2e",
      base01: "#181825",
      base05: "#cdd6f4",
      base0D: "#89b4fa",
      base10: "#11111b",
      base16: "#74c7ec",
      base17: "#cba6f7",
    },
  });
  const b24Res = tweaks.decodeSkinShareCode(base24Json);
  assert.equal(b24Res.ok, true);
  if (b24Res.ok) {
    assert.equal(b24Res.source, "base24");
    assert.equal(b24Res.skin.palette.dark.sidebarBg, "#11111b");
  }
});

test("Skin 2.0 performance: dual-track memoization, rAF hot-var slider updates, zero-scan streaming, and zero backdrop-filter", async (t) => {
  const { doc } = installTestEnv(t, { withObserver: true });

  // Build full chat DOM with all 7 regions
  const app = doc.createElement("div");
  app.className = "app";
  const side = doc.createElement("aside");
  side.className = "side";
  const chatMain = doc.createElement("main");
  chatMain.className = "con chat-main";
  const chatHeader = doc.createElement("header");
  chatHeader.className = "chat-header";
  const msgs = doc.createElement("div");
  msgs.className = "chat-messages";
  const aiMsg = doc.createElement("div");
  aiMsg.className = "a-msg";
  msgs.append(aiMsg);
  const composer = doc.createElement("div");
  composer.className = "composer-card";
  const rightPanel = doc.createElement("div");
  rightPanel.className = "pt-shell";
  chatMain.append(chatHeader, msgs, composer);
  app.append(side, chatMain, rightPanel);
  doc.body.append(app);

  // 1) Dual-track cache hit check
  tweaks.clearStylesheetCache();
  const dream = tweaks.SHOWCASE_SKIN_PRESETS.find((s) => s.id === "dream-glass")!;
  const r1 = tweaks.buildCompositeStylesheet({ tweaksConfig: tweaks.DEFAULT_CONFIG, skin: dream, useHotVarDefaults: true });
  const stats1 = tweaks.getSkinStylesheetCacheStats();
  assert.equal(stats1.misses, 1);
  assert.equal(stats1.hits, 0);

  // Changing hot numeric sliders hits structural CSS cache directly (0 misses)
  const modified = tweaks.cloneSkin(dream);
  modified.wallpaper.dimOpacity = 48;
  modified.material.sidebarOpacity = 70;
  const r2 = tweaks.buildCompositeStylesheet({ tweaksConfig: tweaks.DEFAULT_CONFIG, skin: modified, useHotVarDefaults: true });
  const stats2 = tweaks.getSkinStylesheetCacheStats();
  assert.equal(stats2.misses, 1, "hot-path slider change must not miss structural CSS cache");
  assert.equal(stats2.hits, 1);
  assert.equal(r2.css, r1.css);
  assert.equal(r2.hotVars?.["--ekds-wp-dim"], "48%");
  assert.equal(r2.hotVars?.["--ekds-sidebar-alpha"], "70%");

  // Strict anti-flicker: zero backdrop-filter across all 10 built-in skins
  for (const skin of tweaks.BUILTIN_SKINS) {
    const out = tweaks.buildCompositeStylesheet({ tweaksConfig: tweaks.DEFAULT_CONFIG, skin });
    assert.doesNotMatch(out.css, /backdrop-filter/i, `${skin.id} must not emit live backdrop-filter`);
  }

  // 2) Live runtime: rAF hot-var slider updates do NOT rewrite <style> textContent
  const storage = new Map<string, unknown>([
    [tweaks.SKIN_STATE_KEY, { activeSkinId: "dream-glass", preferences: { quickSwitcherMode: "auto" }, customSkinIds: [] }],
  ]);
  const instance = await tweaks.activate({
    storage: {
      async get(key: string) { return storage.get(key); },
      async set(key: string, val: unknown) { storage.set(key, val); },
    },
  });
  t.after(() => instance.dispose());

  const styleEl = doc.head.querySelector('style[data-ekdp-tweaks="1"]')!;
  const initialCss = styleEl.textContent;
  let cssWrites = 0;
  let backing = initialCss;
  Object.defineProperty(styleEl, "textContent", {
    configurable: true,
    get() { return backing; },
    set(val: string) { cssWrites += 1; backing = val; },
  });

  const rt = instance.runtime as { setPreviewHotVars: (skin: SkinPack) => void };
  for (let i = 10; i <= 60; i += 5) {
    const next = tweaks.cloneSkin(dream);
    next.wallpaper.dimOpacity = i;
    rt.setPreviewHotVars(next);
  }
  assert.equal(cssWrites, 0, "hot-var slider updates must never rewrite <style> textContent");
  assert.equal(doc.documentElement.style["--ekds-wp-dim"], "60%");

  // 3) Streaming message mutations trigger ZERO anchor DOM scans
  tweaks.resetAnchorProbeStats();
  assert.ok(FakeObserver.live.length >= 1);
  const anchorObs = FakeObserver.live[FakeObserver.live.length - 1]!;
  assert.equal(anchorObs.observed.some((o) => o.target === app), true, "anchor observer narrows to .app instead of body");
  for (let i = 0; i < 40; i += 1) {
    const chunk = doc.createElement("span");
    chunk.textContent = `token-${i}`;
    aiMsg.append(chunk);
    anchorObs.emit([{ target: aiMsg, addedNodes: [chunk] }]);
  }
  assert.equal(tweaks.getAnchorProbeStats().queries, 0, "streaming AI output inside .a-msg must trigger 0 anchor scans");

  // 4) Repeated syncSemanticAnchors uses O(1) element cache (0 extra queries when regions connected)
  const rep1 = tweaks.syncSemanticAnchors(doc, { enabled: true });
  assert.equal(rep1.route, "chat");
  const afterFirst = tweaks.getAnchorProbeStats().queries;
  tweaks.syncSemanticAnchors(doc, { enabled: true });
  tweaks.syncSemanticAnchors(doc, { enabled: true });
  assert.equal(tweaks.getAnchorProbeStats().queries, afterFirst, "connected regions hit O(1) reference cache");
});

test("Skin 2.0 concurrency & memory safety: stale async blob loads never overwrite newer skin and dispose revokes all blob URLs", async (t) => {
  const { doc } = installTestEnv(t);

  const createdUrls: string[] = [];
  const revokedUrls: string[] = [];
  const origCreate = URL.createObjectURL;
  const origRevoke = URL.revokeObjectURL;
  let urlSeq = 0;
  URL.createObjectURL = () => {
    const u = `blob:test://skin/${++urlSeq}`;
    createdUrls.push(u);
    return u;
  };
  URL.revokeObjectURL = (u: string) => {
    revokedUrls.push(u);
  };
  t.after(() => {
    URL.createObjectURL = origCreate;
    URL.revokeObjectURL = origRevoke;
  });

  let resolveSlowBlob!: (val: { id: string; name: string; contentType: string; dataBase64: string }) => void;
  const slowBlobPromise = new Promise<{ id: string; name: string; contentType: string; dataBase64: string }>((resolve) => {
    resolveSlowBlob = resolve;
  });

  const skinA = {
    id: "slow-wp-skin",
    name: "慢速壁纸皮肤",
    tier: "custom",
    wallpaper: { mode: "blob", blobId: "blob-slow", assetName: "slow.png" },
  };
  const storage = new Map<string, unknown>([
    [tweaks.SKIN_STATE_KEY, { activeSkinId: "official", preferences: {}, customSkinIds: ["slow-wp-skin"] }],
    ["skin.pack.slow-wp-skin", skinA],
  ]);

  const instance = await tweaks.activate({
    storage: {
      async get(key: string) { return storage.get(key); },
      async set(key: string, val: unknown) { storage.set(key, val); },
      blobs: {
        async list() { return { items: [], totalBytes: 0, quotaBytes: 1024 * 1024, maxCount: 32 }; },
        async put() { throw new Error("unused"); },
        async get(id: string) {
          if (id === "blob-slow") return slowBlobPromise;
          return null;
        },
      },
    },
  });

  const rt = instance.runtime as {
    selectSkin: (id: string) => Promise<void>;
    getActiveBlobUrlCount: () => number;
  };

  // Start selecting skinA (blocks on slow blob fetch), then immediately switch to claude-warm
  const slowSwitch = rt.selectSkin("slow-wp-skin");
  await rt.selectSkin("claude-warm");
  assert.equal(doc.documentElement.getAttribute(tweaks.SKIN_ID_ATTR), "claude-warm");

  // Now let slow blob resolve — stale sequence MUST NOT overwrite claude-warm
  resolveSlowBlob({ id: "blob-slow", name: "slow.png", contentType: "image/png", dataBase64: "iVBORw0KGgo=" });
  await slowSwitch;
  assert.equal(doc.documentElement.getAttribute(tweaks.SKIN_ID_ATTR), "claude-warm", "stale async blob result must not overwrite newer active skin");

  // Disposing revokes every created object URL and zeroes active count
  instance.dispose();
  assert.equal(rt.getActiveBlobUrlCount(), 0);
  for (const url of createdUrls) {
    assert.ok(revokedUrls.includes(url), `object URL ${url} must be revoked on dispose`);
  }
});

test("Skin 2.0 readability & plugin surface sync: overrides stale [data-ekdp-scheme] snapshots, sets composer text contrast, and supports standalone snowing composer", async (t) => {
  const { doc } = installTestEnv(t);
  doc.documentElement.setAttribute("data-color-scheme", "light");

  // Simulate host UIKit <style data-ekd-kit-styles> with stale dark snapshot on [data-ekdp-scheme="light"]
  const kitStyle = doc.createElement("style");
  kitStyle.setAttribute("data-ekd-kit-styles", "1");
  kitStyle.textContent = '[data-ekdp-scheme="light"]{--ekdp-bg:#090f14;--ekdp-surface:#101921;--ekdp-text:#dcf5f1;}';
  doc.head.append(kitStyle);

  const app = doc.createElement("div");
  app.className = "app";
  const composer = doc.createElement("div");
  composer.className = "composer-card";
  const editor = doc.createElement("div");
  editor.className = "ProseMirror";
  composer.append(editor);
  app.append(composer);
  doc.body.append(app);

  // Verify compiled CSS targets [data-ekdp-scheme], settings mounts, explicit color-scheme, and composer editor text
  const codex = tweaks.SIMPLE_SKIN_PRESETS.find((s) => s.id === "codex-slate")!;
  const compiled = tweaks.buildCompositeStylesheet({ tweaksConfig: tweaks.DEFAULT_CONFIG, skin: codex });
  assert.match(compiled.css, /\[data-ekdp-scheme\]/);
  assert.match(compiled.css, /color-scheme:light/);
  assert.match(compiled.css, /color-scheme:dark/);
  assert.match(compiled.css, /\.ProseMirror/);
  assert.match(compiled.css, /caret-color:var\(--color-accent\)/);

  // Standalone snowing composer effect works even on official skin without altering official colors
  const storage = new Map<string, unknown>();
  let panelSpec: { render: (el: FakeElement) => (() => void) | void } | null = null;
  const instance = await tweaks.activate({
    plugin: { surface: "main" },
    storage: {
      async get(key: string) { return storage.get(key); },
      async set(key: string, val: unknown) { storage.set(key, val); },
    },
    rightPanel: {
      mount(spec: { render: (el: FakeElement) => (() => void) | void }) {
        panelSpec = spec;
        return { open() {}, close() {}, dispose() {} };
      },
    },
    ui: { theme: () => ({ scheme: "light" }), onThemeChange: () => ({ dispose() {} }) },
  });

  // Tweaks style element must sit AFTER host kitStyle in document.head
  const tweaksStyle = doc.head.querySelector('style[data-ekdp-tweaks="1"]')!;
  assert.ok(tweaksStyle);
  assert.equal(doc.head.lastElementChild, tweaksStyle, "tweaks style must stay after host UIKit style in head");

  // Toggle snowing composer directly from Skin Center gallery button while on official skin
  const panelHost = doc.createElement("div");
  doc.body.append(panelHost);
  const cleanupPanel = panelSpec!.render(panelHost);
  const snowBtn = panelHost.querySelector('[data-ekdp-composer-snow-toggle="1"]');
  assert.ok(snowBtn, "standalone snowing composer toggle exists in Skin Center");
  snowBtn.click();
  await setImmediate();

  assert.equal(doc.documentElement.getAttribute("data-ekdp-composer-effect"), "snow");
  const snowLayer = composer.querySelector('[data-ekdp-composer-fx="snow"]');
  assert.ok(snowLayer, "pure-CSS outer snow canopy mounts on composer");
  assert.equal(composer.querySelector("canvas"), null, "snowing composer uses pure CSS without canvas");
  assert.ok((snowLayer?.children.length ?? 0) >= 20, "3-depth micro-crystal snow canopy has layered flakes");
  assert.equal(snowLayer?.querySelector(".ekdp-cfx-ledge"), null, "outer snow canopy has no horizontal ledge bar");
  assert.ok(snowLayer?.querySelector(".ekdp-cfx-flake.is-far") && snowLayer?.querySelector(".ekdp-cfx-flake.is-near"));
  assert.match(tweaksStyle.textContent, /bottom:calc\(100% \+ 2px\)/, "snow canopy floats cleanly above composer");
  assert.match(tweaksStyle.textContent, /background:transparent/, "snow canopy uses pure transparent air with no strip background");
  assert.doesNotMatch(tweaksStyle.textContent, /#60a5fa|#38bdf8/, "snow effect must not hardcode garish neon blue");
  assert.doesNotMatch(tweaksStyle.textContent, /--color-bg:/, "official skin with snowing composer leaves official palette untouched");

  // Turning off or disposing cleans up completely
  snowBtn.click();
  await setImmediate();
  assert.equal(doc.documentElement.getAttribute("data-ekdp-composer-effect"), null);
  assert.equal(composer.querySelector('[data-ekdp-composer-fx="snow"]'), null);
  assert.equal(tweaksStyle.textContent, "");

  // Verify Monitor (#ksb-widget) token overrides on dark-locked and light-locked skins
  const cyber = tweaks.SHOWCASE_SKIN_PRESETS.find((s) => s.id === "cyber-terminal")!;
  const cyberCompiled = tweaks.buildCompositeStylesheet({ tweaksConfig: tweaks.DEFAULT_CONFIG, skin: cyber });
  assert.match(cyberCompiled.css, /#ksb-widget/);
  assert.match(cyberCompiled.css, /--ksb-text:#/);
  assert.match(cyberCompiled.css, /--ksb-fill-1:rgba\(/);
  const retro = tweaks.SHOWCASE_SKIN_PRESETS.find((s) => s.id === "retro-qq-2009")!;
  const retroCompiled = tweaks.buildCompositeStylesheet({ tweaksConfig: tweaks.DEFAULT_CONFIG, skin: retro });
  assert.match(retroCompiled.css, /#ksb-widget/);
  assert.match(retroCompiled.css, /--ksb-text:#/);

  // Verify Skin Center layout view exposes accentPreset + customAccentHex and header restores hidden quick switcher
  const layoutBtn = panelHost.querySelectorAll("button").find((b) => b.textContent?.includes("排版"));
  assert.ok(layoutBtn, "layout view button exists");
  layoutBtn.click();
  await setImmediate();
  const accentPresetSelect = panelHost.querySelector('[data-ekdp-layout-accent-preset="1"]') as FakeElement | null;
  const customHexInput = panelHost.querySelector('[data-ekdp-layout-custom-hex="1"]') as FakeElement | null;
  assert.ok(accentPresetSelect, "layout view exposes accentPreset selector");
  assert.ok(customHexInput, "layout view exposes customAccentHex input");

  const restoreSwitcherBtn = panelHost.querySelector('[data-ekdp-restore-switcher="1"]') as FakeElement | null;
  assert.ok(restoreSwitcherBtn, "Skin Center header includes restore-switcher button");
  assert.equal(restoreSwitcherBtn.hidden, true, "restore-switcher button is hidden while switcher is enabled");
  const quickModeSelect = panelHost.querySelectorAll("select").find((s) =>
    s.children.some((opt) => (opt as unknown as { value?: string }).value === "hidden"),
  );
  assert.ok(quickModeSelect, "quickSwitcherMode select exists in layout view");
  (quickModeSelect as unknown as { value: string }).value = "hidden";
  quickModeSelect.dispatchEvent({ type: "change", target: quickModeSelect, preventDefault() {}, stopPropagation() {} });
  await setImmediate();
  assert.equal(restoreSwitcherBtn.hidden, false, "restore-switcher button appears immediately when quick switcher is hidden");
  restoreSwitcherBtn.click();
  await setImmediate();
  assert.equal(restoreSwitcherBtn.hidden, true, "clicking restore-switcher brings back the floating switcher");

  cleanupPanel?.();
  instance.dispose();
});

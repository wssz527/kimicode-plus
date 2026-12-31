import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { test, type TestContext } from "node:test";
import { FakeDocument, FakeElement, FakeObserver } from "./helpers/fake-dom.js";

const tweaksUrl = new URL("../../../../plugins/tweaks/renderer.js", import.meta.url).href;

const observerBusKey = Symbol.for("ekdp.dom-observer.v1");
const sidebarTidyKey = Symbol.for("ekdp.sidebar-tidy.v1");
const originalObserverBus = Object.getOwnPropertyDescriptor(globalThis, observerBusKey);
const originalSidebarTidy = Object.getOwnPropertyDescriptor(globalThis, sidebarTidyKey);

function restoreGlobalSymbol(key: symbol, descriptor: PropertyDescriptor | undefined) {
  if (descriptor) Object.defineProperty(globalThis, key, descriptor);
  else Reflect.deleteProperty(globalThis, key);
}

function installSidebarTidyStub(t: TestContext) {
  const owners = new Map<string, boolean>();
  Object.defineProperty(globalThis, sidebarTidyKey, {
    configurable: true,
    value: {
      version: 1,
      sync(owner: string, enabled: boolean) {
        if (!enabled) {
          owners.delete(owner);
          return () => {};
        }
        owners.set(owner, true);
        return () => owners.delete(owner);
      },
    },
  });
  t.after(() => {
    owners.clear();
    restoreGlobalSymbol(sidebarTidyKey, originalSidebarTidy);
  });
  return owners;
}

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
  SKIN_STATE_EVENT: string;
  COMPOSER_EFFECT_ATTR: string;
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
    hostDomObserverReady: boolean;
    sidebarTidyServiceReady: boolean;
    missingReasons: Record<string, string>;
  };
  isRelevantStorageEvent(event: unknown): boolean;
  activate(ctx: unknown): Promise<{
    status: string;
    dispose(): void;
    runtime?: {
      updatePreferences(patch: Record<string, unknown>): Promise<void>;
      resetToOfficial(): Promise<void>;
      selectSkin(id: string): Promise<void>;
      saveCustomSkin(skin: SkinPack, options?: { imported?: boolean; activate?: boolean }): Promise<SkinPack>;
      deleteCustomSkin(id: string): Promise<void>;
      importSkinZip(file: Blob): Promise<{ skin: SkinPack; importedMediaCount: number }>;
      exportSkinZip(skin: SkinPack): Promise<{ bytes: Uint8Array; fileCount: number }>;
      getSnapshot(): { preferences: Record<string, unknown>; effectiveSkin: SkinPack };
      setPreviewHotVars(skin: SkinPack): void;
      setPreviewSkin(skin: SkinPack): void;
      getActiveBlobUrlCount(): number;
    };
  }>;
  renderSettings(ctx: unknown, element: FakeElement): void | (() => void);
};

class TweaksTestDocument extends FakeDocument {
  hidden = false;
  visibilityState = "visible";
  focused = true;
  defaultView = {
    innerWidth: 1440,
    events: new EventTarget(),
    get ResizeObserver() { return globalThis.ResizeObserver; },
    get MutationObserver() { return globalThis.MutationObserver; },
    addEventListener(type: string, listener: EventListener) { this.events.addEventListener(type, listener); },
    removeEventListener(type: string, listener: EventListener) { this.events.removeEventListener(type, listener); },
    dispatchEvent(event: Event) { return this.events.dispatchEvent(event); },
  };

  // Standard Document API only: browsers focus-check via document.hasFocus(),
  // so the mock must not fabricate a Window.hasFocus shortcut.
  hasFocus(): boolean { return this.focused; }

  constructor(focused = true) {
    super();
    this.focused = focused;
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

interface RecordingBus {
  version: number;
  subscriptions: Array<{
    options: MutationObserverInit & { target: unknown };
    callback: (records: MutationRecord[]) => void;
    disposed: boolean;
  }>;
  observe(options: MutationObserverInit & { target: unknown }, callback: (records: MutationRecord[]) => void): () => void;
}

function makeRecordingBus(): RecordingBus {
  return {
    version: 1,
    subscriptions: [],
    observe(options, callback) {
      const subscription = { options, callback, disposed: false };
      this.subscriptions.push(subscription);
      return () => { subscription.disposed = true; };
    },
  };
}

function installTestEnv(t: TestContext, opts: { withObserver?: boolean; sidebarTidy?: boolean; focused?: boolean } = {}) {
  const doc = new TweaksTestDocument(opts.focused !== false);
  const events = new EventTarget();
  const bus = makeRecordingBus();
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const resizeObservers: Array<{
    registry: Set<unknown>;
    isObserved(target: unknown): boolean;
    observe(target: unknown): void;
    unobserve(target: unknown): void;
    disconnect(): void;
    emit(entries: ResizeObserverEntry[]): void;
  }> = [];
  const install = (key: string, value: unknown) => {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, value });
  };
  install("document", doc);
  install("innerWidth", 1440);
  const frames: FrameRequestCallback[] = [];
  install("animationFrames", frames);
  install("requestAnimationFrame", (callback: FrameRequestCallback) => { frames.push(callback); return frames.length; });
  install("cancelAnimationFrame", () => {});
  install("ResizeObserver", class {
    callback: (entries: ResizeObserverEntry[]) => void;
    // Mock-internal registry, mirroring the real browser's private target list.
    // The plugin-facing surface stays the standard observe/unobserve/disconnect.
    registry = new Set<unknown>();
    constructor(callback: (entries: ResizeObserverEntry[]) => void) {
      this.callback = callback;
      this.frames = frames;
      resizeObservers.push(this);
    }
    isObserved(target: unknown) { return this.registry.has(target); }
    observe(target: unknown) { this.registry.add(target); }
    unobserve(target: unknown) { this.registry.delete(target); }
    disconnect() { this.registry.clear(); }
    emit(entries: ResizeObserverEntry[]) {
      // Real browsers only deliver entries for currently observed targets.
      this.callback(entries.filter((entry) => this.registry.has(entry.target)));
      const pending = this.frames.splice(0);
      for (const callback of pending) callback(0);
    }
    frames: Array<FrameRequestCallback> = [];
  });
  for (const key of ["addEventListener", "removeEventListener", "dispatchEvent"]) {
    install(key, (events as unknown as Record<string, (...args: unknown[]) => unknown>)[key].bind(events));
  }
  Object.defineProperty(globalThis, observerBusKey, { configurable: true, value: bus });
  if (opts.withObserver) {
    FakeObserver.live = [];
    install("MutationObserver", FakeObserver);
  }
  if (opts.sidebarTidy) installSidebarTidyStub(t);
  t.after(() => {
    FakeObserver.live = [];
    restoreGlobalSymbol(observerBusKey, originalObserverBus);
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
  return { doc, bus, events, resizeObservers, frames };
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
  const { doc, bus } = installTestEnv(t);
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

  // The style node must stay unmanaged so the host bus delivers its removal:
  // the head guard then re-mounts it with no config change in between.
  assert.equal(headReplacedStyle.hasAttribute("data-ekdp-managed"), false, "style node must not carry the managed marker");
  headReplacedStyle.remove();
  assert.equal(doc.head.querySelector('style[data-ekdp-tweaks="1"]'), null);
  const headSub = bus.subscriptions.find((item) => item.options.target === doc.head);
  assert.ok(headSub, "style head guard subscribes through the host bus");
  headSub.callback([{ target: doc.head, addedNodes: [], removedNodes: [headReplacedStyle] } as unknown as MutationRecord]);
  const healedStyle = doc.head.querySelector('style[data-ekdp-tweaks="1"]');
  assert.ok(healedStyle, "removal notification re-mounts the stylesheet without any config event");
  assert.match(healedStyle.textContent, /1\.20/);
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
  const { doc } = installTestEnv(t, { sidebarTidy: true });
  doc.documentElement.classList.add(tweaks.MONITOR_SIDEBAR_TIDY_CLASS);
  doc.documentElement.setAttribute(tweaks.SIDEBAR_TIDY_OWNERS_ATTR, "monitor");

  const storage = new Map<string, unknown>([["sidebarTidy", true]]);
  const instance = await tweaks.activate({
    storage: { async get(key: string) { return storage.get(key); } },
  });

  const owners = doc.documentElement.getAttribute(tweaks.SIDEBAR_TIDY_OWNERS_ATTR) || "";
  assert.ok(owners.split(",").includes("monitor"));
  assert.equal(doc.documentElement.classList.contains("ksb-sidebar-tidy"), true);

  const style = doc.head.querySelector('style[data-ekdp-tweaks="1"]');
  assert.equal(style?.textContent, "", "sidebar tidy CSS belongs to the host service, not the tweaks stylesheet");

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
  assert.equal(doc.documentElement.getAttribute(tweaks.SIDEBAR_TIDY_OWNERS_ATTR), "monitor");
  assert.equal(FakeObserver.live.length, 0, "tweaks must not create a second sidebar observer");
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

test("P2-09: filters unrelated storage events, coalesces bursts, and defers host DOM work while hidden", async (t) => {
  const { doc, bus } = installTestEnv(t, { withObserver: true });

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

  // Sidebar structure and measurement belong to the host service, not Tweaks.
  assert.equal(FakeObserver.live.length, 0, "no plugin-owned MutationObserver is ever constructed");
  assert.equal(bus.subscriptions.length, 1, "only the style head subscription exists");
  assert.equal(bus.subscriptions[0]!.options.target, doc.head);
  assert.equal(doc.documentElement.getAttribute("data-ekdp-window-active"), null);
  assert.equal(doc.documentElement.getAttribute("data-ekdp-motion-frozen"), "1", "hidden document freezes animations");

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

  // Restoring visibility only re-enables the host subscription; Tweaks never measures the header.
  doc.hidden = false;
  doc.visibilityState = "visible";
  doc.dispatchEvent({ type: "visibilitychange", preventDefault() {}, stopPropagation() {} });
  assert.equal(rectCalls, 0, "sidebar header measurement stays in the host service");
  assert.equal(doc.documentElement.getAttribute("data-ekdp-window-active"), "1");
  assert.equal(doc.documentElement.getAttribute("data-ekdp-motion-frozen"), null, "visible focused document unfreezes animations");

  // Dispose cleans up everything with zero residue
  instance.dispose();
  assert.equal(FakeObserver.live.length, 0);
  assert.equal(bus.subscriptions.every((item) => item.disposed), true, "dispose releases every host bus subscription");
  assert.equal(doc.listenerCount("visibilitychange"), 0);
  assert.equal(doc.head.querySelector('style[data-ekdp-tweaks="1"]'), null);
  assert.equal(doc.documentElement.getAttribute("data-ekdp-window-active"), null);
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

test("W34 P1-3: sidebarTidy delegates structure to the host service without a second observer", async (t) => {
  const { doc, bus } = installTestEnv(t, { withObserver: true, sidebarTidy: true });
  const storage = new Map<string, unknown>([["sidebarTidy", true]]);
  const instance = await tweaks.activate({
    storage: { async get(key: string) { return storage.get(key); } },
  });
  t.after(() => instance.dispose());

  assert.equal(FakeObserver.live.length, 0, "no plugin-owned MutationObserver is ever constructed");
  assert.equal(bus.subscriptions.length, 1, "only the style head is observed");
  assert.equal(bus.subscriptions[0]!.options.target, doc.head);
  assert.notEqual(bus.subscriptions[0]!.options.target, doc.body);
  assert.equal(doc.head.querySelector('style[data-ekdp-tweaks="1"]')?.textContent, "", "host owns the visual tidy class and its CSS");

  doc.body.append(doc.createElement("aside"));
  assert.equal(bus.subscriptions.length, 1, "DOM churn does not create a replacement observer");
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
  assert.doesNotMatch(skinAccentRes.css, /#app\{[^}]*position\s*:/i, "skins must not override official #app positioning");
  assert.match(skinAccentRes.css, /html\[data-ekdp-skin-wallpaper="1"\] #app\{background:transparent;\}/, "opaque official #app background insurance for the z-index:-1 backdrop");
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

test("M8: official defaults, explicit snow, visibility focus, reset and dispose share one state broadcast", async (t) => {
  const { doc, bus, frames } = installTestEnv(t, { focused: false });
  const composer = doc.createElement("div");
  composer.className = "composer-card";
  doc.body.append(composer);
  const states: Array<{ skinId: string; isPreview: boolean }> = [];
  const onSkinState = (event: Event) => states.push((event as CustomEvent).detail);
  globalThis.addEventListener(tweaks.SKIN_STATE_EVENT, onSkinState);
  t.after(() => {
    if (typeof globalThis.removeEventListener === "function") globalThis.removeEventListener(tweaks.SKIN_STATE_EVENT, onSkinState);
  });

  const storage = new Map<string, unknown>();
  const instance = await tweaks.activate({
    storage: {
      async get(key: string) { return storage.get(key); },
      async set(key: string, value: unknown) { storage.set(key, value); },
    },
  });
  const runtime = instance.runtime!;
  assert.equal(doc.documentElement.getAttribute(tweaks.COMPOSER_EFFECT_ATTR), null);
  assert.equal(doc.querySelector("[data-ekdp-composer-fx]"), null, "official defaults never mount snow");
  assert.equal(doc.documentElement.hasAttribute("data-color-scheme"), false);
  assert.equal(doc.documentElement.hasAttribute("data-theme"), false);

  await runtime.updatePreferences({ composerEffect: "snow" });
  const snow = doc.querySelector('[data-ekdp-composer-fx="snow"]') as FakeElement;
  assert.ok(snow, "explicit independent snow setting is respected on official skin");
  assert.equal(snow.parentElement, composer, "snow mounts inside the composer card instead of a body-level layer");
  assert.equal(snow.children.length, 8);
  assert.equal(snow.hidden, true, "blurred windows do not run snow");
  assert.equal(doc.documentElement.getAttribute("data-ekdp-window-active"), null);

  doc.focused = true;
  doc.defaultView.dispatchEvent(new Event("focus"));
  assert.equal(snow.hidden, false, "focus resumes the existing snow layer");
  doc.focused = false;
  doc.defaultView.dispatchEvent(new Event("blur"));
  assert.equal(snow.hidden, true, "blur pauses snow via standard document.hasFocus()");
  assert.equal(doc.documentElement.getAttribute("data-ekdp-window-active"), null, "blur removes the window-active flag");
  assert.equal(doc.documentElement.getAttribute("data-ekdp-motion-frozen"), "1", "blur freezes ambient animations");
  doc.focused = true;
  doc.defaultView.dispatchEvent(new Event("focus"));
  assert.equal(snow.hidden, false, "refocus resumes snow");
  assert.equal(doc.documentElement.getAttribute("data-ekdp-motion-frozen"), null, "refocus unfreezes animations");
  doc.hidden = true;
  doc.visibilityState = "hidden";
  doc.dispatchEvent({ type: "visibilitychange", preventDefault() {}, stopPropagation() {} });
  assert.equal(snow.hidden, true, "hidden windows stop snow");
  doc.hidden = false;
  doc.visibilityState = "visible";
  doc.dispatchEvent({ type: "visibilitychange", preventDefault() {}, stopPropagation() {} });
  assert.equal(snow.hidden, false, "visibility restores snow only when focused");

  await runtime.selectSkin("dream-glass");
  await runtime.resetToOfficial();
  assert.equal(states.at(-1)?.skinId, "official", "reset broadcasts official state without host theme attributes");
  assert.equal(doc.querySelector("[data-ekdp-composer-fx]"), snow, "independent snow survives a skin round-trip");
  instance.dispose();
  assert.equal(doc.querySelector("[data-ekdp-composer-fx]"), null, "dispose removes snow and all effect attributes");
  assert.equal(doc.documentElement.getAttribute(tweaks.COMPOSER_EFFECT_ATTR), null);
  assert.equal(doc.documentElement.getAttribute("data-ekdp-window-active"), null, "dispose removes the window-activity attribute");
  assert.equal(doc.documentElement.getAttribute("data-ekdp-motion-frozen"), null, "dispose removes the motion-frozen attribute");
  assert.equal(bus.subscriptions.length > 0 && bus.subscriptions.every((item) => item.disposed), true, "dispose releases every host bus subscription");
  assert.equal(frames.length, 0, "no rAF frame stays scheduled after dispose");
  assert.equal(states.at(-1)?.skinId, "official", "dispose broadcasts the same official skin-state primitive");
  assert.equal(states.at(-1)?.isPreview, false);
});

test("M8 P2-2: missing host services stay retryable and surface explicit diagnostics", async (t) => {
  const { doc, bus } = installTestEnv(t);
  // Drop the shared bus entirely: a missing service must not break mounting and must be diagnosable.
  Reflect.deleteProperty(globalThis, observerBusKey);
  const storage = new Map<string, unknown>([["sidebarTidy", true]]);
  const instance = await tweaks.activate({
    storage: { async get(key: string) { return storage.get(key); } },
  });
  t.after(() => instance.dispose());

  assert.ok(doc.head.querySelector('style[data-ekdp-tweaks="1"]'), "missing bus must not break stylesheet mounting");
  const support = tweaks.detectHostSurfaceSupport(doc);
  assert.equal(support.hostDomObserverReady, false);
  assert.equal(support.sidebarTidyServiceReady, false);
  assert.match(support.missingReasons.sidebarTidyService || "", /0\.2\.23/);

  const { custom } = mountFullForm(doc, { sidebarTidy: true });
  const cleanup = tweaks.renderSettings({
    ui: { theme: () => ({ scheme: "light" }), onThemeChange: () => ({ dispose() {} }) },
    onDispose(fn: () => void) { t.after(fn); },
  }, custom);
  const note = custom.querySelector('[data-ekdp-tweaks-surface-note="1"]');
  assert.ok(note, "settings surface shows the explicit missing-service diagnostic");
  assert.match(note?.textContent || "", /共享服务未就绪/);
  assert.match(note?.textContent || "", /DOM 观察总线未就绪/, "missing DOM-observer bus is diagnosed in the settings surface, not only the console");
  cleanup?.();

  // Owner registration must stay retryable and never latch on the first failure.
  const owners = installSidebarTidyStub(t);
  doc.dispatchEvent({ type: "visibilitychange", preventDefault() {}, stopPropagation() {} });
  assert.ok(owners.has("tweaks"), "owner registers once the service becomes available");

  // Head guard retry: once the bus returns, the style subscription registers on
  // the next CSS change and never duplicates across repeated syncs.
  Object.defineProperty(globalThis, observerBusKey, { configurable: true, value: bus });
  const liveHeadSubs = () => bus.subscriptions.filter((item) => item.options.target === doc.head && !item.disposed);
  storage.set("bodyFontScale", "120");
  globalThis.dispatchEvent(new Event("storage"));
  await setImmediate();
  assert.equal(liveHeadSubs().length, 1, "head guard retries its subscription after the bus returns");
  storage.set("bodyFontScale", "110");
  globalThis.dispatchEvent(new Event("storage"));
  await setImmediate();
  assert.equal(liveHeadSubs().length, 1, "repeated syncs never duplicate the head subscription");

  storage.set("sidebarTidy", false);
  globalThis.dispatchEvent(new Event("storage"));
  await setImmediate();
  assert.equal(owners.has("tweaks"), false, "owner is released after the setting turns off");
});

test("M8 P2-4: battery low-power gates animations until charging resumes", async (t) => {
  const { doc } = installTestEnv(t);
  const composer = doc.createElement("div");
  composer.className = "composer-card";
  doc.body.append(composer);

  const batteryListeners = new Map<string, Set<() => void>>();
  const battery = {
    level: 1,
    charging: true,
    addEventListener(type: string, listener: () => void) {
      const set = batteryListeners.get(type) ?? new Set();
      set.add(listener);
      batteryListeners.set(type, set);
    },
    removeEventListener(type: string, listener: () => void) {
      batteryListeners.get(type)?.delete(listener);
    },
    dispatch(type: string) {
      for (const listener of [...(batteryListeners.get(type) || [])]) listener();
    },
  };
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { getBattery: () => Promise.resolve(battery) },
  });
  t.after(() => {
    if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
    else Reflect.deleteProperty(globalThis, "navigator");
  });

  const storage = new Map<string, unknown>();
  const instance = await tweaks.activate({
    storage: {
      async get(key: string) { return storage.get(key); },
      async set(key: string, value: unknown) { storage.set(key, value); },
    },
  });
  const runtime = instance.runtime!;
  await runtime.updatePreferences({ composerEffect: "snow" });
  await setImmediate();

  assert.equal(doc.documentElement.getAttribute("data-ekdp-window-active"), "1", "full battery keeps the window active");
  assert.equal(doc.documentElement.getAttribute("data-ekdp-motion-frozen"), null, "full battery keeps animations unfrozen");
  const snow = doc.querySelector('[data-ekdp-composer-fx="snow"]') as FakeElement;
  assert.ok(snow);
  assert.equal(snow.hidden, false);

  battery.level = 0.15;
  battery.charging = false;
  battery.dispatch("levelchange");
  battery.dispatch("chargingchange");
  assert.equal(doc.documentElement.getAttribute("data-ekdp-window-active"), "1", "low power does not deactivate a visible focused window");
  assert.equal(doc.documentElement.getAttribute("data-ekdp-motion-frozen"), "1", "a <=20% discharging battery freezes animations");
  assert.equal(snow.hidden, true, "low power pauses and hides the snow layer");

  battery.charging = true;
  battery.dispatch("chargingchange");
  assert.equal(doc.documentElement.getAttribute("data-ekdp-motion-frozen"), null, "plugging in unfreezes animations");
  assert.equal(snow.hidden, false);

  instance.dispose();
  assert.equal(batteryListeners.get("levelchange")?.size ?? 0, 0, "dispose releases battery event listeners");
  assert.equal(batteryListeners.get("chargingchange")?.size ?? 0, 0);
});

test("M8 R2: scanlines and aurora overlays render while frozen, animations gate separately", async (t) => {
  const { doc } = installTestEnv(t, { withObserver: true });
  // Reduced motion active from the start: static ambient layers must render
  // (frozen), not be hidden by any visibility/display rule.
  const originalMatchMedia = Object.getOwnPropertyDescriptor(globalThis, "matchMedia");
  Object.defineProperty(globalThis, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      addEventListener() {},
      removeEventListener() {},
    }),
  });
  t.after(() => {
    if (originalMatchMedia) Object.defineProperty(globalThis, "matchMedia", originalMatchMedia);
    else Reflect.deleteProperty(globalThis, "matchMedia");
  });

  const app = doc.createElement("div");
  app.className = "app";
  doc.body.append(app);

  const storage = new Map<string, unknown>([
    [tweaks.SKIN_STATE_KEY, { activeSkinId: "cyber-terminal", preferences: { quickSwitcherMode: "always" }, customSkinIds: [] }],
  ]);
  let floatingRender: ((el: FakeElement) => (() => void) | void) | null = null;
  const instance = await tweaks.activate({
    plugin: { surface: "main" },
    storage: {
      async get(key: string) { return storage.get(key); },
      async set(key: string, val: unknown) { storage.set(key, val); },
    },
    ui: {
      theme: () => ({ scheme: "dark" }),
      onThemeChange: () => ({ dispose() {} }),
      mount(_slot: string, render: (el: FakeElement) => (() => void) | void) {
        floatingRender = render;
        return { dispose() {} };
      },
    },
  });

  const floatHost = doc.createElement("div");
  doc.body.append(floatHost);
  const cleanupFloat = floatingRender!(floatHost);
  const overlay = floatHost.querySelector(".ekdp-skin-ambient-overlay") as FakeElement;
  const particles = floatHost.querySelector('[data-ekdp-skin-particles="1"]') as FakeElement;
  assert.ok(overlay && particles, "ambient layers exist");

  // Render/playback split: reduced motion freezes animations but never deactivates
  // the window, and the frozen overlay must not match any hiding rule.
  assert.equal(doc.documentElement.getAttribute("data-ekdp-window-active"), "1", "reduced motion does not deactivate a visible focused window");
  assert.equal(doc.documentElement.getAttribute("data-ekdp-motion-frozen"), "1", "reduced motion freezes ambient animations");
  assert.equal(overlay.getAttribute("data-effect"), "scanlines");
  assert.equal(overlay.hidden, false, "scanlines overlay renders for cyber-terminal");
  assert.equal(particles.hidden, true, "particle layers keep their hide-when-frozen behavior");
  const floatingCssText = (floatHost.querySelector("style")?.textContent || "").trim();
  assert.ok(floatingCssText.includes(".ekdp-skin-ambient-overlay"), "floating stylesheet is readable from the mounted layer");
  assert.doesNotMatch(floatingCssText, /visibility\s*:/, "no CSS rule may hide the static ambient overlay");
  assert.ok(floatingCssText.includes('html[data-ekdp-motion-frozen="1"] :is(.ekdp-skin-particles,.ekdp-skin-ambient-overlay,.ekdp-skin-sticker){animation-play-state:paused!important}'), "the single freeze rule pauses animations without hiding layers");

  // Blur: animations stop, static overlay still renders.
  doc.focused = false;
  doc.defaultView.dispatchEvent(new Event("blur"));
  assert.equal(doc.documentElement.getAttribute("data-ekdp-window-active"), null);
  assert.equal(doc.documentElement.getAttribute("data-ekdp-motion-frozen"), "1");
  assert.equal(overlay.hidden, false, "static overlay is not hidden while blurred");
  assert.equal(particles.hidden, true);

  // Aurora via the real save flow keeps the same guarantees.
  const dream = tweaks.SHOWCASE_SKIN_PRESETS.find((s) => s.id === "dream-glass")!;
  const auroraSkin = tweaks.cloneSkin(dream);
  auroraSkin.id = "aurora-test";
  auroraSkin.name = "Aurora Test";
  auroraSkin.builtin = false;
  auroraSkin.tier = "custom";
  auroraSkin.ambient = { effect: "aurora-glow", intensity: 60 };
  await (instance.runtime as unknown as { saveCustomSkin: (skin: SkinPack) => Promise<SkinPack> }).saveCustomSkin(auroraSkin);
  assert.equal(overlay.getAttribute("data-effect"), "aurora-glow");
  assert.equal(overlay.hidden, false, "aurora-glow overlay renders while frozen");

  // Refocus (still reduced motion): window active again, animations stay frozen.
  doc.focused = true;
  doc.defaultView.dispatchEvent(new Event("focus"));
  assert.equal(doc.documentElement.getAttribute("data-ekdp-window-active"), "1");
  assert.equal(doc.documentElement.getAttribute("data-ekdp-motion-frozen"), "1", "reduced motion keeps animations frozen after refocus");
  assert.equal(overlay.hidden, false);

  cleanupFloat?.();
  instance.dispose();
  assert.equal(doc.documentElement.getAttribute("data-ekdp-motion-frozen"), null, "dispose clears the freeze flag");
});

test("M8 R5: motion-frozen follows reduce-motion and saveData preference changes at runtime", async (t) => {
  const { doc } = installTestEnv(t);
  const composer = doc.createElement("div");
  composer.className = "composer-card";
  doc.body.append(composer);

  // Standard-API mocks with fireable change listeners: the reduced-motion
  // media query and navigator.connection.saveData.
  const mediaListeners = new Set<() => void>();
  const mediaQuery = {
    matches: false,
    addEventListener(_type: string, listener: () => void) { mediaListeners.add(listener); },
    removeEventListener(_type: string, listener: () => void) { mediaListeners.delete(listener); },
  };
  const connectionListeners = new Set<() => void>();
  const connection = {
    saveData: false,
    addEventListener(_type: string, listener: () => void) { connectionListeners.add(listener); },
    removeEventListener(_type: string, listener: () => void) { connectionListeners.delete(listener); },
  };
  const originalMatchMedia = Object.getOwnPropertyDescriptor(globalThis, "matchMedia");
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "matchMedia", { configurable: true, value: () => mediaQuery });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { connection } });
  t.after(() => {
    if (originalMatchMedia) Object.defineProperty(globalThis, "matchMedia", originalMatchMedia);
    else Reflect.deleteProperty(globalThis, "matchMedia");
    if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
    else Reflect.deleteProperty(globalThis, "navigator");
  });

  const storage = new Map<string, unknown>();
  const instance = await tweaks.activate({
    storage: {
      async get(key: string) { return storage.get(key); },
      async set(key: string, value: unknown) { storage.set(key, value); },
    },
  });
  const runtime = instance.runtime!;
  await runtime.updatePreferences({ composerEffect: "snow" });
  const snow = doc.querySelector('[data-ekdp-composer-fx="snow"]') as FakeElement;
  assert.ok(snow);
  assert.equal(mediaListeners.size, 1, "activation owns the composer motion preference");
  assert.equal(connectionListeners.size, 1, "activation owns the composer connection preference");

  assert.equal(doc.documentElement.getAttribute("data-ekdp-window-active"), "1");
  assert.equal(doc.documentElement.getAttribute("data-ekdp-motion-frozen"), null);
  assert.equal(snow.hidden, false);

  // reduce-motion ON at runtime: root freezes without any focus/visibility event.
  mediaQuery.matches = true;
  for (const listener of [...mediaListeners]) listener();
  assert.equal(doc.documentElement.getAttribute("data-ekdp-motion-frozen"), "1", "runtime reduce-motion change freezes animations");
  assert.equal(doc.documentElement.getAttribute("data-ekdp-window-active"), "1", "reduce-motion keeps the visible focused window active");
  assert.equal(snow.hidden, true, "snow layer pauses and hides under runtime reduce-motion");

  // reduce-motion OFF: root unfreezes through the same subscription.
  mediaQuery.matches = false;
  for (const listener of [...mediaListeners]) listener();
  assert.equal(doc.documentElement.getAttribute("data-ekdp-motion-frozen"), null, "turning reduce-motion off unfreezes without focus/visibility events");
  assert.equal(snow.hidden, false, "snow resumes after reduce-motion turns off");

  // saveData toggles flow through the same preference layer and freeze machine.
  connection.saveData = true;
  for (const listener of [...connectionListeners]) listener();
  assert.equal(doc.documentElement.getAttribute("data-ekdp-motion-frozen"), "1", "saveData change freezes through the shared preference layer");
  assert.equal(snow.hidden, true);

  connection.saveData = false;
  for (const listener of [...connectionListeners]) listener();
  assert.equal(doc.documentElement.getAttribute("data-ekdp-motion-frozen"), null, "saveData off unfreezes");
  assert.equal(snow.hidden, false);

  instance.dispose();
  assert.equal(mediaListeners.size, 0, "dispose releases the matchMedia preference listeners");
  assert.equal(connectionListeners.size, 0, "dispose releases the connection preference listeners");
});

test("Skin 2.0 lifecycle: activates skin, mounts wallpaper & semantic anchors, renders studio panel, resets via command, follows panel resize, and disposes cleanly", async (t) => {
  const { doc, resizeObservers, frames } = installTestEnv(t, { withObserver: true });
  t.mock.timers.enable({ apis: ["setTimeout"] });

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
  assert.equal(particlesHost?.children.length, 6, "dream-glass populates six bounded stardust particles");
  const quickWrap = floatHost.querySelector('[data-ekdp-skin-quick-switcher="1"]')!;
  assert.equal(quickWrap.style.right, "16px", "default quick switcher stays at the window edge");
  const panel = doc.createElement("aside") as FakeElement & { getBoundingClientRect(): { width: number; height: number; left: number; right: number } };
  panel.className = "session-info";
  let panelBounds = { width: 320, height: 600, left: 1120, right: 1440 };
  panel.getBoundingClientRect = () => panelBounds;
  doc.body.append(panel);
  resizeObservers[0]!.emit([{ target: panel, contentRect: panelBounds } as unknown as ResizeObserverEntry]);
  await setImmediate();
  assert.equal(quickWrap.style.right, "334px", "right offset follows the panel's actual left edge");
  panelBounds = { ...panelBounds, width: 48, height: 44, left: 1392 };
  resizeObservers[0]!.emit([{ target: panel, contentRect: panelBounds } as unknown as ResizeObserverEntry]);
  await setImmediate();
  assert.equal(quickWrap.style.right, "62px", "collapsing the panel moves the switcher without a reopen or window resize");
  panelBounds = { ...panelBounds, width: 320, left: 1120 };
  resizeObservers[0]!.emit([{ target: panel, contentRect: panelBounds } as unknown as ResizeObserverEntry]);
  await setImmediate();
  assert.equal(quickWrap.style.right, "334px", "re-expanding restores the same offset");
  assert.ok(resizeObservers[0]!.registry.size <= 2, "quick switcher keeps a bounded panel subscription");

  panel.remove();
  doc.body.append(doc.createElement("div"));
  resizeObservers[0]!.emit([]);
  assert.equal(resizeObservers[0]!.isObserved(panel), false, "removed panels are unobserved instead of accumulating");

  // Switching to codex-anime-stage (sakura) updates pure-CSS sakura particles AND preserves persistent card DOM identity
  await (instance as { runtime?: { selectSkin: (id: string) => Promise<void> } }).runtime?.selectSkin("codex-anime-stage");
  assert.equal(panelHost.querySelector('[data-skin-card="dream-glass"]'), dreamCardBefore, "switching skin must update cards in-place in O(1) without recreating DOM nodes");
  assert.equal(floatHost.querySelector("canvas"), null);
  assert.equal(particlesHost?.getAttribute("data-effect"), "sakura");
  assert.equal(particlesHost?.children.length, 6, "codex-anime-stage populates six bounded sakura particles");

  // 3) COMMAND_RESET restores official skin & clears semantic anchors, wallpaper backdrop, and stylesheet content
  await registeredCommands.get(tweaks.COMMAND_RESET)!();
  assert.equal(doc.documentElement.getAttribute(tweaks.SKIN_ACTIVE_ATTR), null);
  assert.equal(doc.documentElement.getAttribute(tweaks.SKIN_ID_ATTR), null);
  assert.equal(doc.documentElement.getAttribute(tweaks.SKIN_ROUTE_ATTR), null);
  assert.equal(side.getAttribute(tweaks.SKIN_REGION_ATTR), null);
  assert.equal(doc.body.querySelector('[data-ekdp-skin-backdrop="1"]'), null);
  assert.equal(doc.head.querySelector('style[data-ekdp-tweaks="1"]')?.textContent, "");

  tweaks.resetAnchorProbeStats();
  const bus = {
    version: 1,
    subscriptions: [] as Array<{ options: MutationObserverInit & { target: unknown }; callback: (records: MutationRecord[]) => void; disposed: boolean }>,
    observe(options: MutationObserverInit & { target: unknown }, callback: (records: MutationRecord[]) => void) {
      const subscription = { options, callback, disposed: false };
      this.subscriptions.push(subscription);
      return () => { subscription.disposed = true; };
    },
  };
  Object.defineProperty(globalThis, observerBusKey, { configurable: true, value: bus });
  await registeredCommands.get(tweaks.COMMAND_CYCLE)!();
  const streamingMessage = doc.createElement("div");
  streamingMessage.className = "a-msg";
  chatMain.append(streamingMessage);
  emptyComposer.remove();
  const anchorSub = bus.subscriptions.find((item) => item.options.target === app && item.options.childList);
  assert.ok(anchorSub, "switching skins subscribes through the host DOM bus");
  anchorSub.callback([{ target: chatMain, addedNodes: [streamingMessage] } as unknown as MutationRecord]);
  t.mock.timers.tick(200);
  const routeBefore = doc.documentElement.getAttribute(tweaks.SKIN_ROUTE_ATTR);
  assert.equal(routeBefore, "chat");
  const queriesBefore = tweaks.getAnchorProbeStats().queries;
  const framesBefore = frames.length;
  anchorSub.callback([{ target: streamingMessage, addedNodes: [doc.createElement("span")] } as unknown as MutationRecord]);
  t.mock.timers.tick(200);
  assert.equal(tweaks.getAnchorProbeStats().queries, queriesBefore, "idle DOM churn does not trigger per-frame measurements");
  assert.equal(doc.documentElement.getAttribute(tweaks.SKIN_ROUTE_ATTR), routeBefore);
  assert.equal(frames.length, framesBefore, "idle streaming mutations schedule no layout frame");
  instance.dispose();
  assert.equal(bus.subscriptions.every((item) => item.disposed), true);

  // 4) Cleanup & dispose leave zero residue
  cleanupPanel?.();
  cleanupFloat?.();
  assert.equal(doc.head.querySelector('style[data-ekdp-tweaks="1"]'), null);
  assert.equal(FakeObserver.live.length, 0);
  assert.equal(doc.listenerCount("pointerdown"), 0, "floating layer releases its document listeners");
  assert.equal(doc.listenerCount("visibilitychange"), 0, "activation releases its document listeners");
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
  const { doc, frames } = installTestEnv(t, { withObserver: true });
  const bus = {
    version: 1,
    subscriptions: [] as Array<{ options: MutationObserverInit & { target: unknown }; callback: (records: MutationRecord[]) => void; disposed: boolean }>,
    observe(options: MutationObserverInit & { target: unknown }, callback: (records: MutationRecord[]) => void) {
      const subscription = { options, callback, disposed: false };
      this.subscriptions.push(subscription);
      return () => { subscription.disposed = true; };
    },
  };
  Object.defineProperty(globalThis, observerBusKey, { configurable: true, value: bus });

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

  // Strict anti-flicker: no positive-cost backdrop blur across built-in skins.
  for (const skin of tweaks.BUILTIN_SKINS) {
    const out = tweaks.buildCompositeStylesheet({ tweaksConfig: tweaks.DEFAULT_CONFIG, skin });
    assert.doesNotMatch(out.css, /backdrop-filter\s*:\s*(?!none)/i, `${skin.id} must not emit live backdrop blur`);
    if (skin.id !== tweaks.OFFICIAL_SKIN_ID) {
      assert.match(out.css, /topbar[^{]*\{[^}]*backdrop-filter:none!important/, "official vibrancy surfaces are neutralized for non-official skins");
    }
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
  const hotFrames = frames.splice(0);
  for (const callback of hotFrames) callback(0);
  assert.equal(doc.documentElement.style["--ekds-wp-dim"], "60%");

  // 3) Streaming message mutations use the host bus and trigger zero anchor DOM scans.
  tweaks.resetAnchorProbeStats();
  assert.equal(FakeObserver.live.length, 0, "host bus replaces the plugin-owned observer");
  const anchorSub = bus.subscriptions.find((item) => item.options.target === app && item.options.childList);
  assert.ok(anchorSub, "anchor subscription narrows to .app instead of body");
  for (let i = 0; i < 40; i += 1) {
    const chunk = doc.createElement("span");
    chunk.textContent = `token-${i}`;
    aiMsg.append(chunk);
    anchorSub.callback([{ target: aiMsg, addedNodes: [chunk] } as unknown as MutationRecord]);
  }
  assert.equal(tweaks.getAnchorProbeStats().queries, 0, "streaming AI output inside .a-msg must trigger 0 anchor scans");
  assert.equal(frames.length, 0, "streaming DOM does not schedule layout frames");
  instance.dispose();
  assert.equal(bus.subscriptions.every((item) => item.disposed), true, "dispose releases every host subscription");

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
  const { doc, bus } = installTestEnv(t);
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
  assert.match(compiled.css, /caret-color:var\(--ekdp-composer-caret,var\(--color-accent\)\)/);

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
  assert.equal(doc.head.querySelector('style[data-ekd-kit-styles="1"]'), kitStyle, "Tweaks moves only its own node, never the host UIKit stylesheet");
  {
    const headChildren = [...doc.head.children];
    assert.ok(headChildren.indexOf(tweaksStyle) > headChildren.indexOf(kitStyle), "skin tokens sit after the UIKit stylesheet to win the cascade");
  }

  // Host UIKit rebuild (slot-engine re-entry) lands its node after ours; the
  // head guard re-appends OUR node only, so the cascade guarantee self-heals.
  kitStyle.remove();
  const rebuiltKit = doc.createElement("style");
  rebuiltKit.setAttribute("data-ekd-kit-styles", "1");
  rebuiltKit.textContent = '[data-ekdp-scheme="light"]{--ekdp-bg:#090f14;}';
  doc.head.append(rebuiltKit);
  const headSub = bus.subscriptions.find((item) => item.options.target === doc.head);
  assert.ok(headSub, "style head guard subscribes through the host bus");
  headSub.callback([{ type: "childList", target: doc.head, addedNodes: [rebuiltKit], removedNodes: [] } as unknown as MutationRecord]);
  const ourStyleAfterRebuild = doc.head.querySelector('style[data-ekdp-tweaks="1"]');
  assert.equal(ourStyleAfterRebuild, tweaksStyle, "order guard re-appends the same node instead of recreating it");
  {
    const headChildren = [...doc.head.children];
    assert.ok(headChildren.indexOf(rebuiltKit) < headChildren.indexOf(ourStyleAfterRebuild!), "rebuilt UIKit node sits before the skin stylesheet again");
  }

  // Toggle snowing composer directly from Skin Center gallery button while on official skin
  const panelHost = doc.createElement("div");
  doc.body.append(panelHost);
  const cleanupPanel = panelSpec!.render(panelHost);
  const snowBtn = panelHost.querySelector('[data-ekdp-composer-snow-toggle="1"]');
  assert.ok(snowBtn, "standalone snowing composer toggle exists in Skin Center");
  snowBtn.click();
  await setImmediate();

  assert.equal(doc.documentElement.getAttribute("data-ekdp-composer-effect"), "snow");
  const snowLayer = doc.querySelector('[data-ekdp-composer-fx="snow"]');
  assert.ok(snowLayer, "pure-CSS snow layer mounts once inside the composer card");
  assert.equal((snowLayer as FakeElement).parentElement, composer, "snow attaches to the composer card, not document.body");
  assert.equal(composer.querySelector("canvas"), null, "snowing composer uses pure CSS without canvas");
  assert.equal(snowLayer?.children.length, 8, "snow keeps three depth bands with eight compositor particles");
  assert.equal(snowLayer?.querySelector(".ekdp-cfx-ledge"), null, "outer snow canopy has no horizontal ledge bar");
  assert.ok(snowLayer?.querySelector(".ekdp-cfx-flake.is-far") && snowLayer?.querySelector(".ekdp-cfx-flake.is-near"));
  assert.match(tweaksStyle.textContent, /\[data-ekdp-composer-fx="snow"\]\{position:absolute/, "snow is a composer-local absolute layer hovering over its top edge");
  assert.match(tweaksStyle.textContent, /bottom:calc\(100% \+ 2px\)/);
  assert.ok(String(tweaksStyle.textContent).includes('html[data-ekdp-composer-effect="snow"] :where(.composer-card,.composer,[data-ekds-region="composer"]){position:relative!important'), "snow geometry overrides stay scoped to the composer rule");
  assert.doesNotMatch(tweaksStyle.textContent, /mask-image/i, "snow canopy uses pure transparency without a mask");
  assert.doesNotMatch(tweaksStyle.textContent, /position:fixed[^{]*data-ekdp-composer-fx|z-index:9009/, "no body-level fullscreen snow layer remains");
  assert.match(tweaksStyle.textContent, /background:transparent/, "snow canopy uses pure transparent air with no strip background");
  assert.doesNotMatch(tweaksStyle.textContent, /#60a5fa|#38bdf8/, "snow effect must not hardcode garish neon blue");
  assert.doesNotMatch(tweaksStyle.textContent, /--color-bg:/, "official skin with snowing composer leaves official palette untouched");

  // Turning off or disposing cleans up completely
  snowBtn.click();
  await setImmediate();
  assert.equal(doc.documentElement.getAttribute("data-ekdp-composer-effect"), null);
  assert.equal(doc.querySelector('[data-ekdp-composer-fx="snow"]'), null);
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

test("Windows vibrancy flag keeps composer and ambient snow visible until blur", async (t) => {
  const { doc } = installTestEnv(t, { withObserver: true });
  doc.focused = true;
  Object.assign(doc.defaultView, { navigator: { platform: "Win32" }, kimiDesktop: { getVibrancy: async () => true } });
  const composer = doc.createElement("div");
  composer.className = "composer-card";
  const host = doc.createElement("div");
  doc.body.append(composer, host);
  const storage = new Map<string, unknown>();
  const instance = await tweaks.activate({
    plugin: { surface: "main" },
    storage: {
      async get(key: string) { return storage.get(key); },
      async set(key: string, val: unknown) { storage.set(key, val); },
    },
    ui: { mount(_slot: string, render: (el: FakeElement) => () => void) { return { dispose: render(host) }; } },
  });
  t.after(() => instance.dispose());
  const runtime = instance.runtime!;
  await runtime.updatePreferences({ composerEffect: "snow" });
  const skin = tweaks.BUILTIN_SKINS.find(s => s.id === "dream-glass")!;
  const preview = async (intensity: number, effect = "snow") => {
    runtime.setPreviewSkin({ ...skin, id: "test-snow", ambient: { effect, intensity } } as SkinPack);
    await setImmediate();
    return host.querySelector('[data-ekdp-skin-particles="1"]') as FakeElement;
  };
  const ambient = await preview(50);
  const snow = composer.querySelector('[data-ekdp-composer-fx="snow"]') as FakeElement;
  assert.equal(snow.hidden, false);
  assert.equal(ambient.hidden, false);
  assert.equal(doc.documentElement.getAttribute("data-ekdp-motion-frozen"), null);
  assert.equal(snow.children.length, 8);
  for (const flake of snow.children) assert.ok(parseFloat(flake.style["--cfx-s"]) >= 3);
  assert.equal(ambient.children.length, 40);
  assert.equal((await preview(100)).children.length, 60);
  assert.equal((await preview(50, "sakura")).children.length, 6);
  const restored = await preview(50);
  doc.focused = false;
  doc.defaultView.dispatchEvent(new Event("blur"));
  assert.equal(snow.hidden, true);
  assert.equal(restored.hidden, true);
  doc.focused = true;
  doc.defaultView.dispatchEvent(new Event("focus"));
  assert.equal(snow.hidden, false);
  assert.equal(restored.hidden, false);
});

test("macOS host vibrancy freezes continuous particle animations while keeping window active and keyframes literal", async (t) => {
  const { doc } = installTestEnv(t, { withObserver: true });
  Object.assign(doc.defaultView, { navigator: { platform: "MacIntel" } });
  doc.focused = true;
  const composer = doc.createElement("div");
  composer.className = "composer-card";
  doc.body.append(composer);

  let vibrancy = true;
  (doc.defaultView as unknown as { kimiDesktop?: { getVibrancy: () => Promise<boolean> } }).kimiDesktop = {
    async getVibrancy() { return vibrancy; },
  };
  t.after(() => {
    delete (doc.defaultView as unknown as { kimiDesktop?: unknown }).kimiDesktop;
  });

  const storage = new Map<string, unknown>();
  const instance = await tweaks.activate({
    storage: {
      async get(key: string) { return storage.get(key); },
      async set(key: string, value: unknown) { storage.set(key, value); },
    },
  });
  t.after(() => instance.dispose());

  const runtime = instance.runtime!;
  await runtime.updatePreferences({ composerEffect: "snow" });
  await setImmediate();

  const snow = doc.querySelector('[data-ekdp-composer-fx="snow"]') as FakeElement;
  assert.ok(snow);
  assert.equal(doc.documentElement.getAttribute("data-ekdp-window-active"), "1", "vibrancy keeps focused window active");
  assert.equal(doc.documentElement.getAttribute("data-ekdp-motion-frozen"), "1", "macOS vibrancy freezes continuous particle animations");
  assert.equal(snow.hidden, true, "macOS vibrancy hides continuous snow layer to avoid NSVisualEffectView re-compositing");

  const tweaksStyle = doc.head.querySelector('style[data-ekdp-tweaks="1"]') as FakeElement;
  assert.doesNotMatch(tweaksStyle.textContent, /@keyframes\s+ekdp-cfx-drift[^{]*\{[^}]*var\(/, "snow keyframes must not reference CSS custom properties");

  vibrancy = false;
  doc.defaultView.dispatchEvent(new Event("focus"));
  await setImmediate();
  assert.equal(doc.documentElement.getAttribute("data-ekdp-motion-frozen"), null, "turning host vibrancy off unfreezes animations on focus");
  assert.equal(snow.hidden, false, "snow layer resumes once host vibrancy is disabled");
});

test("quick switcher menu preserves button nodes across pointerdown/focusin so clicking a skin switches immediately", async (t) => {
  const { doc } = installTestEnv(t, { withObserver: true });
  doc.focused = true;
  const floatingHost = doc.createElement("div");
  doc.body.append(floatingHost);
  let cleanupFloating: (() => void) | null = null;
  const storage = new Map<string, unknown>();

  const instance = await tweaks.activate({
    storage: {
      async get(key: string) { return storage.get(key); },
      async set(key: string, value: unknown) { storage.set(key, value); },
    },
    ui: {
      mount(slot: string, render: (el: unknown) => () => void) {
        if (slot === "floating") cleanupFloating = render(floatingHost);
        return { dispose() { cleanupFloating?.(); } };
      },
    },
  });
  t.after(() => instance.dispose());

  const runtime = instance.runtime!;
  await runtime.updatePreferences({ quickSwitcherMode: "always" });
  await setImmediate();

  const pillBtn = floatingHost.querySelector(".ekdp-skin-quick-pill") as FakeElement;
  const menuEl = floatingHost.querySelector(".ekdp-skin-quick-menu") as FakeElement;
  assert.ok(pillBtn && menuEl);

  pillBtn.click();
  assert.equal(menuEl.hidden, false, "clicking quick switcher pill opens menu");

  const targetItem = menuEl.querySelectorAll(".ekdp-skin-quick-item").find(
    (btn) => btn.querySelector(".ekdp-skin-quick-item__name")?.textContent === "Claude 暖纸陶橙",
  ) as FakeElement | undefined;
  assert.ok(targetItem, "target skin item exists in quick switcher menu");

  // Simulate real browser click sequence: pointerdown -> focusin -> click.
  doc.dispatchEvent({ type: "pointerdown", target: targetItem, preventDefault() {}, stopPropagation() {} });
  doc.dispatchEvent({ type: "focusin", target: targetItem, preventDefault() {}, stopPropagation() {} });
  assert.equal(targetItem.isConnected, true, "focusin must not tear down the clicked menu button before click fires");
  assert.equal(menuEl.hidden, false, "menu stays open during pointerdown/focusin on its own item");

  targetItem.click();
  await setImmediate();
  assert.equal(runtime.getSnapshot().effectiveSkin.id, "claude-warm", "clicking quick switcher item switches active skin");
  assert.equal(menuEl.hidden, true, "menu closes after selecting a skin");
});


test("sound skins follow active session events and release subscriptions on mute and disposal", async t => {
  installTestEnv(t, { withObserver: true });
  const scopes = new Set<string>();
  let current = "a";
  let watches = 0;
  let registrations = 0;
  let resume!: () => void;
  const registering = new Promise<void>(resolve => { resume = resolve; });
  const starting = tweaks.activate({
    storage: { async get(key: string) { return key === "skin.state" ? { activeSkinId: "retro-qq-2009" } : undefined; } },
    activeSessionId: () => current,
    sessions: { watch() { watches++; } },
    events: { on(name: string) { scopes.add(name); return { dispose() { scopes.delete(name); } }; } },
    commands: { async register() { registrations++; await registering; } },
  });
  await setImmediate();
  const parallel = registrations;
  resume();
  const instance = await starting;
  t.after(() => instance.dispose());
  assert.equal(parallel, 4);
  assert.equal(watches, 0);
  assert.deepEqual([...scopes], ["session:a"]);
  current = "b";
  globalThis.dispatchEvent(new Event("ekd:active-session"));
  assert.deepEqual([...scopes], ["session:b"]);
  await instance.runtime!.updatePreferences({ soundMuted: true });
  assert.equal(scopes.size, 0);
  await instance.runtime!.updatePreferences({ soundMuted: false });
  assert.equal(scopes.size, 1);
  instance.dispose();
  globalThis.dispatchEvent(new Event("ekd:active-session"));
  assert.equal(scopes.size, 0);
});

test("tweaks 2.0.6: storage read failure preserves last valid skin instead of reverting to official default", async (t) => {
  const { doc } = installTestEnv(t);
  let failReads = false;
  const storage = new Map<string, unknown>([
    ["skin.state", { activeSkinId: "claude-studio", preferences: { composerEffect: "snow" }, customSkinIds: [] }],
  ]);
  const instance = await tweaks.activate({
    storage: {
      async get(key: string) {
        if (failReads) throw new Error("core temporarily busy");
        return storage.get(key);
      },
    },
  });
  t.after(() => instance.dispose());

  const styleBefore = doc.head.querySelector('style[data-ekdp-tweaks="1"]');
  assert.ok(styleBefore && styleBefore.textContent.length > 100, "claude-studio CSS applied");
  assert.equal(doc.documentElement.getAttribute("data-ekdp-skin-id"), "claude-studio");
  assert.ok(doc.querySelector('[data-ekdp-skin-backdrop="1"]'), "backdrop mounted");

  // Simulate transient RPC/storage failure during reload.
  failReads = true;
  globalThis.dispatchEvent(new Event("storage"));
  await setImmediate();
  await setImmediate();

  const styleDuringError = doc.head.querySelector('style[data-ekdp-tweaks="1"]');
  assert.ok(styleDuringError && styleDuringError.textContent.length > 100, "skin CSS must remain intact on storage error");
  assert.equal(doc.documentElement.getAttribute("data-ekdp-skin-id"), "claude-studio", "active skin must not fall back to official");
  assert.equal(instance.runtime!.getSnapshot().effectiveSkin.id, "claude-studio");
  assert.ok(doc.querySelector('[data-ekdp-skin-backdrop="1"]'), "backdrop must remain mounted on storage error");

  // Once storage recovers and skin changes, normal updates still apply.
  failReads = false;
  storage.set("skin.state", { activeSkinId: "retro-qq-2009", preferences: { composerEffect: "none" }, customSkinIds: [] });
  globalThis.dispatchEvent(new Event("storage"));
  await setImmediate();
  await setImmediate();
  assert.equal(doc.documentElement.getAttribute("data-ekdp-skin-id"), "retro-qq-2009");
});

test("tweaks 2.0.6: late old instance dispose does not delete new instance styles, backdrop, snow, or root attrs", async (t) => {
  const { doc } = installTestEnv(t);
  const storage = new Map<string, unknown>([
    ["skin.state", { activeSkinId: "claude-studio", preferences: { composerEffect: "snow" }, customSkinIds: [] }],
  ]);
  const ctx = { storage: { async get(key: string) { return storage.get(key); } } };

  const oldInstance = await tweaks.activate(ctx);
  const oldOwner = doc.head.querySelector('style[data-ekdp-tweaks="1"]')?.getAttribute("data-ekdp-tweaks-owner");
  assert.ok(oldOwner, "old instance tags stylesheet owner");

  const newInstance = await tweaks.activate(ctx);
  t.after(() => newInstance.dispose());
  const newOwner = doc.head.querySelector('style[data-ekdp-tweaks="1"]')?.getAttribute("data-ekdp-tweaks-owner");
  assert.ok(newOwner && newOwner !== oldOwner, "new instance takes distinct owner id");

  // Late dispose of old instance must NOT touch anything owned by newInstance.
  oldInstance.dispose();

  const styleAfter = doc.head.querySelector('style[data-ekdp-tweaks="1"]');
  assert.ok(styleAfter && styleAfter.textContent.length > 100, "new stylesheet survived old dispose");
  assert.equal(styleAfter.getAttribute("data-ekdp-tweaks-owner"), newOwner);
  assert.equal(doc.documentElement.getAttribute("data-ekdp-skin-id"), "claude-studio");
  assert.equal(doc.documentElement.getAttribute("data-ekdp-skin-active"), "1");
  assert.ok(doc.querySelector('[data-ekdp-skin-backdrop="1"]'), "new backdrop survived old dispose");

  // Explicit dispose of the active owner leaves zero residue.
  newInstance.dispose();
  assert.equal(doc.head.querySelector('style[data-ekdp-tweaks="1"]'), null);
  assert.equal(doc.querySelector('[data-ekdp-skin-backdrop="1"]'), null);
  assert.equal(doc.querySelector('[data-ekdp-composer-fx]'), null);
  assert.equal(doc.documentElement.getAttribute("data-ekdp-skin-active"), null);
  assert.equal(doc.documentElement.getAttribute("data-ekdp-skin-id"), null);
  assert.equal(doc.documentElement.getAttribute("data-ekdp-tweaks-root-owner"), null);
});

test("tweaks 2.0.6: host remount handoff keeps skin mounted across async storage read and resetToOfficial leaves zero residue", async (t) => {
  const { doc } = installTestEnv(t);
  const storage = new Map<string, unknown>([
    ["skin.state", { activeSkinId: "claude-studio", preferences: { composerEffect: "snow" }, customSkinIds: [] }],
  ]);

  const first = await tweaks.activate({
    storage: { async get(key: string) { return storage.get(key); } },
  });

  // Simulate Host UI remount handoff window.
  const handoffKey = Symbol.for("ekdp.tweaks-remount-handoff.v1");
  const handoffHost = globalThis as Record<PropertyKey, any>;
  handoffHost[handoffKey] = { active: true, expiresAt: Date.now() + 8000 };
  first.dispose();
  handoffHost[handoffKey].active = false;
  t.after(() => {
    if (handoffHost[handoffKey]?.fallbackTimer) clearTimeout(handoffHost[handoffKey].fallbackTimer);
    delete handoffHost[handoffKey];
  });

  // Immediately after remount dispose, skin CSS and backdrop are still present (zero flash!).
  const handoffStyle = doc.head.querySelector('style[data-ekdp-tweaks="1"]');
  assert.ok(handoffStyle && handoffStyle.textContent.length > 100, "skin CSS stays mounted during host remount gap");
  assert.ok(doc.querySelector('[data-ekdp-skin-backdrop="1"]'), "backdrop stays mounted during host remount gap");

  // Start second instance with a deferred storage read: during IPC wait, skin must STILL stay mounted.
  let releaseRead!: () => void;
  const readGate = new Promise<void>(resolve => { releaseRead = resolve; });
  const activating = tweaks.activate({
    storage: {
      async get(key: string) {
        await readGate;
        return storage.get(key);
      },
      async set(key: string, val: unknown) {
        storage.set(key, val);
      },
    },
  });
  await setImmediate();
  assert.ok(doc.head.querySelector('style[data-ekdp-tweaks="1"]')?.textContent.length! > 100, "skin CSS stays mounted while new instance awaits storage");
  assert.ok(doc.querySelector('[data-ekdp-skin-backdrop="1"]'), "backdrop stays mounted while new instance awaits storage");

  releaseRead();
  const second = await activating;
  t.after(() => second.dispose());
  assert.equal(doc.documentElement.getAttribute("data-ekdp-skin-id"), "claude-studio");

  // Explicit resetToOfficial (and disabling independent composerEffect) removes all skin styling cleanly.
  await second.runtime!.updatePreferences({ composerEffect: "none" });
  await second.runtime!.resetToOfficial();
  assert.equal(doc.head.querySelector('style[data-ekdp-tweaks="1"]')?.textContent, "");
  assert.equal(doc.querySelector('[data-ekdp-skin-backdrop="1"]'), null);
  assert.equal(doc.documentElement.getAttribute("data-ekdp-skin-active"), null);
  assert.equal(doc.documentElement.getAttribute("data-ekdp-skin-id"), null);
});

test("tweaks 2.0.6 P1-01: two distinct module URL imports of built renderer.js never collide owner IDs on late dispose", async (t) => {
  const { doc } = installTestEnv(t);
  const composer = doc.createElement("div");
  composer.className = "composer-card";
  doc.body.append(composer);

  const stamp = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const modOld = (await import(`${tweaksUrl}?p101=old-${stamp}`)) as typeof tweaks;
  const modNew = (await import(`${tweaksUrl}?p101=new-${stamp}`)) as typeof tweaks;
  assert.notEqual(modOld, modNew, "two query-distinct imports must produce two separate module instances");

  const storage = new Map<string, unknown>([
    ["skin.state", { activeSkinId: "dream-glass", preferences: { composerEffect: "snow" }, customSkinIds: [] }],
  ]);
  const ctx = { storage: { async get(key: string) { return storage.get(key); } } };

  const oldInstance = await modOld.activate(ctx);
  const oldOwner = doc.head.querySelector('style[data-ekdp-tweaks="1"]')?.getAttribute("data-ekdp-tweaks-owner");
  assert.ok(oldOwner, "old module instance sets stylesheet owner");

  const newInstance = await modNew.activate(ctx);
  t.after(() => newInstance.dispose());
  const newOwner = doc.head.querySelector('style[data-ekdp-tweaks="1"]')?.getAttribute("data-ekdp-tweaks-owner");
  assert.ok(newOwner && newOwner !== oldOwner, `distinct module instances must get distinct owners (${oldOwner} vs ${newOwner})`);
  assert.equal(doc.documentElement.getAttribute("data-ekdp-tweaks-root-owner"), newOwner);

  // Late dispose of the first module instance must NOT delete anything owned by the new module instance.
  oldInstance.dispose();

  const styleAfter = doc.head.querySelector('style[data-ekdp-tweaks="1"]');
  assert.ok(styleAfter && styleAfter.textContent.length > 100, "new module stylesheet survived old module dispose");
  assert.equal(styleAfter.getAttribute("data-ekdp-tweaks-owner"), newOwner);
  assert.equal(doc.documentElement.getAttribute("data-ekdp-skin-active"), "1");
  assert.equal(doc.documentElement.getAttribute("data-ekdp-skin-id"), "dream-glass");
  assert.ok(doc.documentElement.style["--ekds-wp-dim"], "hot CSS vars survived old module dispose");
  assert.ok(doc.documentElement.style["--ekds-sidebar-alpha"], "all hot CSS vars survived old module dispose");
  const backdropAfter = doc.querySelector('[data-ekdp-skin-backdrop="1"]');
  assert.ok(backdropAfter, "backdrop survived old module dispose");
  assert.equal(backdropAfter.getAttribute("data-ekdp-tweaks-owner"), newOwner);
  const snowAfter = doc.querySelector('[data-ekdp-composer-fx="snow"]');
  assert.ok(snowAfter, "composer snow survived old module dispose");
  assert.equal(snowAfter.getAttribute("data-ekdp-tweaks-owner"), newOwner);

  // Explicit dispose of the active owner leaves zero residue.
  newInstance.dispose();
  assert.equal(doc.head.querySelector('style[data-ekdp-tweaks="1"]'), null);
  assert.equal(doc.querySelector('[data-ekdp-skin-backdrop="1"]'), null);
  assert.equal(doc.querySelector('[data-ekdp-composer-fx]'), null);
  assert.equal(doc.documentElement.getAttribute("data-ekdp-skin-active"), null);
  assert.equal(doc.documentElement.getAttribute("data-ekdp-skin-id"), null);
  assert.equal(doc.documentElement.style["--ekds-wp-dim"], undefined);
  assert.equal(doc.documentElement.style["--ekds-sidebar-alpha"], undefined);
});

test("tweaks 2.0.6 P1-02: theme change while awaiting storage during remount handoff does not flash official default", async (t) => {
  const { doc } = installTestEnv(t);
  const storage = new Map<string, unknown>([
    ["skin.state", { activeSkinId: "claude-studio", preferences: { composerEffect: "none" }, customSkinIds: [] }],
  ]);

  const first = await tweaks.activate({
    ui: { theme: () => ({ scheme: "light" }), onThemeChange: () => ({ dispose() {} }) },
    storage: { async get(key: string) { return storage.get(key); } },
  });
  const handoffKey = Symbol.for("ekdp.tweaks-remount-handoff.v1");
  const handoffHost = globalThis as Record<PropertyKey, any>;
  handoffHost[handoffKey] = { active: true, expiresAt: Date.now() + 8000 };
  first.dispose();
  handoffHost[handoffKey].active = false;
  t.after(() => {
    if (handoffHost[handoffKey]?.fallbackTimer) clearTimeout(handoffHost[handoffKey].fallbackTimer);
    delete handoffHost[handoffKey];
  });

  let releaseRead!: () => void;
  const readGate = new Promise<void>(resolve => { releaseRead = resolve; });
  let themeCb: ((theme: { scheme: string }) => void) | undefined;
  const activating = tweaks.activate({
    ui: {
      theme: () => ({ scheme: "light" }),
      onThemeChange(cb: (theme: { scheme: string }) => void) {
        themeCb = cb;
        return { dispose() { themeCb = undefined; } };
      },
    },
    storage: {
      async get(key: string) {
        await readGate;
        return storage.get(key);
      },
    },
  });
  await setImmediate();
  assert.ok(themeCb, "theme listener registered before storage completes");

  // Trigger a host theme change while reloadFromStorage() is still awaiting IPC.
  doc.documentElement.setAttribute("data-color-scheme", "dark");
  (themeCb as (theme: { scheme: string }) => void)({ scheme: "dark" });
  doc.defaultView.dispatchEvent(new Event("focus"));

  // Preserved handoff skin must NOT be overwritten with official default.
  assert.ok((doc.head.querySelector('style[data-ekdp-tweaks="1"]')?.textContent.length ?? 0) > 100);
  assert.equal(doc.documentElement.getAttribute("data-ekdp-skin-active"), "1");
  assert.equal(doc.documentElement.getAttribute("data-ekdp-skin-id"), "claude-studio");
  assert.ok(doc.querySelector('[data-ekdp-skin-backdrop="1"]'));

  releaseRead();
  const second = await activating;
  t.after(() => second.dispose());
  assert.equal(doc.documentElement.getAttribute("data-ekdp-skin-id"), "claude-studio");
  assert.equal((second.runtime!.getSnapshot() as { scheme?: string }).scheme, "dark", "deferred theme change took effect once storage loaded");
});

test("tweaks 2.0.6 P1-03: partial custom skin pack read failure preserves failed skin ID across metadata writes", async (t) => {
  const { doc } = installTestEnv(t);
  void doc;
  const dream = tweaks.SHOWCASE_SKIN_PRESETS.find((s) => s.id === "dream-glass")!;
  const skinA = { ...tweaks.cloneSkin(dream), id: "custom-alpha", name: "Alpha", builtin: false, tier: "custom" as const };
  const skinB = { ...tweaks.cloneSkin(dream), id: "custom-beta", name: "Beta", builtin: false, tier: "custom" as const };

  let failBetaPack = true;
  const storage = new Map<string, unknown>([
    ["skin.state", { activeSkinId: "custom-alpha", preferences: { quickSwitcherMode: "auto" }, customSkinIds: ["custom-alpha", "custom-beta"] }],
    ["skin.pack.custom-alpha", skinA],
    ["skin.pack.custom-beta", skinB],
  ]);

  const instance = await tweaks.activate({
    storage: {
      async get(key: string) {
        if (failBetaPack && key === "skin.pack.custom-beta") {
          throw new Error("transient storage read timeout");
        }
        return storage.get(key);
      },
      async set(key: string, val: unknown) {
        storage.set(key, val);
      },
      async delete(key: string) {
        storage.delete(key);
      },
    },
  });
  t.after(() => instance.dispose());

  // User updates preferences and favorites while custom-beta failed to load.
  await instance.runtime!.updatePreferences({ soundMuted: true });
  await (instance.runtime as unknown as { toggleFavorite(id: string): Promise<void> }).toggleFavorite("custom-alpha");

  const persistedAfterPrefs = storage.get("skin.state") as { customSkinIds?: string[] };
  assert.deepEqual(persistedAfterPrefs?.customSkinIds, ["custom-alpha", "custom-beta"], "unreadable custom skin ID must not be dropped from persisted index");

  // Explicit deleteCustomSkin removes the requested ID.
  failBetaPack = false;
  await (instance.runtime as unknown as { deleteCustomSkin(id: string): Promise<void> }).deleteCustomSkin("custom-beta");
  const persistedAfterDelete = storage.get("skin.state") as { customSkinIds?: string[] };
  assert.deepEqual(persistedAfterDelete?.customSkinIds, ["custom-alpha"], "explicit delete removes custom skin ID");
});

test("tweaks 2.0.6 P1-04: handoff claims composer snow so disabling or explicit dispose leaves zero residue while resetToOfficial keeps independent snow", async (t) => {
  const { doc } = installTestEnv(t);
  const composer = doc.createElement("div");
  composer.className = "composer-card";
  doc.body.append(composer);

  const storage = new Map<string, unknown>([
    ["skin.state", { activeSkinId: "dream-glass", preferences: { composerEffect: "snow" }, customSkinIds: [] }],
  ]);

  const first = await tweaks.activate({
    storage: {
      async get(key: string) { return storage.get(key); },
      async set(key: string, val: unknown) { storage.set(key, val); },
    },
  });
  assert.ok(doc.querySelector('[data-ekdp-composer-fx="snow"]'), "first instance mounts snow");

  // Remount handoff preserves snow across dispose, then new instance with composerEffect=none removes it cleanly.
  const handoffKey = Symbol.for("ekdp.tweaks-remount-handoff.v1");
  const handoffHost = globalThis as Record<PropertyKey, any>;
  handoffHost[handoffKey] = { active: true, expiresAt: Date.now() + 8000 };
  first.dispose();
  handoffHost[handoffKey].active = false;
  t.after(() => {
    if (handoffHost[handoffKey]?.fallbackTimer) clearTimeout(handoffHost[handoffKey].fallbackTimer);
    delete handoffHost[handoffKey];
  });
  assert.ok(doc.querySelector('[data-ekdp-composer-fx="snow"]'), "snow stays mounted across handoff");

  storage.set("skin.state", { activeSkinId: "dream-glass", preferences: { composerEffect: "none" }, customSkinIds: [] });
  const second = await tweaks.activate({
    storage: {
      async get(key: string) { return storage.get(key); },
      async set(key: string, val: unknown) { storage.set(key, val); },
    },
  });
  assert.equal(doc.querySelector('[data-ekdp-composer-fx]'), null, "claimed handoff snow is cleanly removed when new config sets composerEffect=none");

  // Re-enable snow, handoff to third instance keeping snow: resetToOfficial keeps independent snow, explicit dispose clears all.
  await second.runtime!.updatePreferences({ composerEffect: "snow" });
  const previousSnow = doc.querySelector('[data-ekdp-composer-fx="snow"]') as FakeElement;
  for (const flake of previousSnow.children) {
    flake.style["--cfx-s"] = "0.25px";
    flake.style["--cfx-o"] = "0.28";
  }
  handoffHost[handoffKey] = { active: true, expiresAt: Date.now() + 8000 };
  second.dispose();
  handoffHost[handoffKey].active = false;

  const third = await tweaks.activate({
    storage: {
      async get(key: string) { return storage.get(key); },
      async set(key: string, val: unknown) { storage.set(key, val); },
    },
  });
  assert.equal(doc.querySelector('[data-ekdp-composer-fx="snow"]'), previousSnow);
  assert.deepEqual(previousSnow.children.map(f => f.style["--cfx-s"]), ["3px", "3.5px", "3.2px", "4px", "4.5px", "4.2px", "5px", "6px"]);
  assert.ok(previousSnow.children.every(f => parseFloat(f.style["--cfx-o"]) >= 0.6));
  await third.runtime!.resetToOfficial();
  assert.equal(doc.documentElement.getAttribute("data-ekdp-skin-active"), null, "resetToOfficial clears skin active attr");
  assert.ok(doc.querySelector('[data-ekdp-composer-fx="snow"]'), "resetToOfficial preserves independent snow per contract");

  third.dispose();
  assert.equal(doc.querySelector('[data-ekdp-composer-fx]'), null, "explicit non-handoff dispose clears claimed snow with zero residue");
  assert.equal(doc.head.querySelector('style[data-ekdp-tweaks="1"]'), null);
  assert.equal(doc.querySelector('[data-ekdp-skin-backdrop="1"]'), null);
});

test("tweaks 2.0.6 R2-P1-01: failed active pack or initial meta read never overwrites activeSkinId/favorites/composerEffect on preference update", async (t) => {
  const { doc } = installTestEnv(t);
  const composer = doc.createElement("div");
  composer.className = "composer-card";
  doc.body.append(composer);

  const dream = tweaks.SHOWCASE_SKIN_PRESETS.find((s) => s.id === "dream-glass")!;
  const customA = { ...tweaks.cloneSkin(dream), id: "custom-a", name: "Custom A", builtin: false, tier: "custom" as const };

  const storage = new Map<string, unknown>([
    ["skin.state", {
      activeSkinId: "custom-a",
      preferences: { favoriteSkinIds: ["custom-a"], composerEffect: "snow", soundMuted: false },
      customSkinIds: ["custom-a"],
    }],
    ["skin.pack.custom-a", customA],
  ]);

  // Case 1: Active custom skin pack fails to read on remount, then user toggles soundMuted.
  let failActivePack = true;
  const stamp = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const mod1 = (await import(`${tweaksUrl}?r2p101=1-${stamp}`)) as typeof tweaks;
  const mod2 = (await import(`${tweaksUrl}?r2p101=2-${stamp}`)) as typeof tweaks;

  const first = await mod1.activate({
    storage: {
      async get(key: string) { return storage.get(key); },
      async set(key: string, val: unknown) { storage.set(key, val); },
    },
  });
  const handoffKey = Symbol.for("ekdp.tweaks-remount-handoff.v1");
  const handoffHost = globalThis as Record<PropertyKey, any>;
  handoffHost[handoffKey] = { active: true, expiresAt: Date.now() + 8000 };
  first.dispose();
  handoffHost[handoffKey].active = false;
  t.after(() => {
    if (handoffHost[handoffKey]?.fallbackTimer) clearTimeout(handoffHost[handoffKey].fallbackTimer);
    delete handoffHost[handoffKey];
  });

  const second = await mod2.activate({
    storage: {
      async get(key: string) {
        if (failActivePack && key === "skin.pack.custom-a") throw new Error("pack rpc timeout");
        return storage.get(key);
      },
      async set(key: string, val: unknown) { storage.set(key, val); },
    },
  });
  t.after(() => second.dispose());

  await second.runtime!.updatePreferences({ soundMuted: true });
  const persisted = storage.get("skin.state") as {
    activeSkinId?: string;
    preferences?: { favoriteSkinIds?: string[]; composerEffect?: string; soundMuted?: boolean };
    customSkinIds?: string[];
  };
  assert.equal(persisted.activeSkinId, "custom-a", "activeSkinId must remain custom-a");
  assert.deepEqual(persisted.preferences?.favoriteSkinIds, ["custom-a"], "favoriteSkinIds must remain intact");
  assert.equal(persisted.preferences?.composerEffect, "snow", "composerEffect must remain snow");
  assert.equal(persisted.preferences?.soundMuted, true, "patched soundMuted must be persisted");
  assert.deepEqual(persisted.customSkinIds, ["custom-a"], "customSkinIds must remain intact");

  // Case 2: skin.state itself unreadable on write -> refuses overwrite completely.
  const third = await tweaks.activate({
    storage: {
      async get() { throw new Error("core unreachable"); },
      async set(key: string, val: unknown) { storage.set(key, val); },
    },
  });
  t.after(() => third.dispose());
  const writeRes = await (third.runtime!.updatePreferences({ soundMuted: false }) as unknown as Promise<{ ok?: boolean; persisted?: boolean }>);
  assert.equal(writeRes?.persisted, false, "unreadable skin.state must refuse destructive write");
  const persistedUnchanged = storage.get("skin.state") as { activeSkinId?: string; preferences?: { soundMuted?: boolean } };
  assert.equal(persistedUnchanged.activeSkinId, "custom-a");
  assert.equal(persistedUnchanged.preferences?.soundMuted, true, "stored state untouched when read failed");
  failActivePack = false;
});

test("tweaks 2.0.6 R2-P1-02: explicit resetToOfficial exits handoff protection and clears local visuals immediately even when storage keeps failing", async (t) => {
  const { doc } = installTestEnv(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const storage = new Map<string, unknown>([
    ["skin.state", { activeSkinId: "claude-studio", preferences: { composerEffect: "none" }, customSkinIds: [] }],
  ]);

  const first = await tweaks.activate({
    storage: { async get(key: string) { return storage.get(key); } },
  });
  const handoffKey = Symbol.for("ekdp.tweaks-remount-handoff.v1");
  const handoffHost = globalThis as Record<PropertyKey, any>;
  handoffHost[handoffKey] = { active: true, expiresAt: Date.now() + 8000 };
  first.dispose();
  handoffHost[handoffKey].active = false;
  t.after(() => {
    if (handoffHost[handoffKey]?.fallbackTimer) clearTimeout(handoffHost[handoffKey].fallbackTimer);
    delete handoffHost[handoffKey];
  });

  // Second instance fails EVERY storage get & set call, exhausting all 4 backoff retries.
  const second = await tweaks.activate({
    storage: {
      async get() { throw new Error("storage permanently down"); },
      async set() { throw new Error("storage permanently down"); },
    },
  });
  t.after(() => second.dispose());
  for (const ms of [1000, 2000, 4000, 8000]) {
    t.mock.timers.tick(ms);
    await Promise.resolve();
  }
  assert.ok((doc.head.querySelector('style[data-ekdp-tweaks="1"]')?.textContent.length ?? 0) > 100, "handoff skin stays mounted while storage fails");

  // User explicitly clicks resetToOfficial: local skin visuals MUST clear immediately despite storage failure!
  const resetRes = await (second.runtime!.resetToOfficial() as unknown as Promise<{ ok?: boolean; persisted?: boolean; error?: string }>);
  assert.equal(resetRes?.persisted, false, "reset reports persistence failure instead of claiming saved");
  assert.equal(doc.head.querySelector('style[data-ekdp-tweaks="1"]')?.textContent, "", "local CSS cleared immediately");
  assert.equal(doc.querySelector('[data-ekdp-skin-backdrop="1"]'), null, "local backdrop cleared immediately");
  assert.equal(doc.documentElement.getAttribute("data-ekdp-skin-active"), null, "skin-active cleared immediately");
  assert.equal(doc.documentElement.getAttribute("data-ekdp-skin-id"), null, "skin-id cleared immediately");
  assert.equal(doc.documentElement.style["--ekds-wp-dim"], undefined, "hot CSS vars cleared immediately");
});

test("tweaks 2.0.6 R2-P2-01: late old instance dispose never broadcasts official skin state", async (t) => {
  const { doc } = installTestEnv(t);
  void doc;
  const stamp = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const modOld = (await import(`${tweaksUrl}?r2p201=old-${stamp}`)) as typeof tweaks;
  const modNew = (await import(`${tweaksUrl}?r2p201=new-${stamp}`)) as typeof tweaks;

  const storage = new Map<string, unknown>([
    ["skin.state", { activeSkinId: "claude-studio", preferences: { composerEffect: "none" }, customSkinIds: [] }],
  ]);
  const ctx = { storage: { async get(key: string) { return storage.get(key); } } };

  const oldInst = await modOld.activate(ctx);
  const newInst = await modNew.activate(ctx);
  t.after(() => newInst.dispose());

  const events: Array<{ skinId?: string }> = [];
  const onSkinState = (e: Event) => {
    events.push((e as CustomEvent).detail || {});
  };
  globalThis.addEventListener("ekdp-tweaks:skin-state", onSkinState);
  t.after(() => globalThis.removeEventListener?.("ekdp-tweaks:skin-state", onSkinState));

  oldInst.dispose();
  globalThis.removeEventListener?.("ekdp-tweaks:skin-state", onSkinState);
  assert.equal(events.length, 0, `late old dispose must not broadcast official skin-state, got ${JSON.stringify(events)}`);
});

test("tweaks 2.0.6 R2-P2-02: remount handoff preserves custom wallpaper blob URL until new instance replaces it", async (t) => {
  const { doc } = installTestEnv(t);
  const createdUrls: string[] = [];
  const revokedUrls = new Set<string>();
  const origCreate = URL.createObjectURL;
  const origRevoke = URL.revokeObjectURL;
  let urlSeq = 0;
  URL.createObjectURL = () => {
    urlSeq += 1;
    const u = `blob:ekdp-test/${urlSeq}`;
    createdUrls.push(u);
    return u;
  };
  URL.revokeObjectURL = (u: string) => {
    revokedUrls.add(u);
  };
  t.after(() => {
    URL.createObjectURL = origCreate;
    URL.revokeObjectURL = origRevoke;
  });

  const dream = tweaks.SHOWCASE_SKIN_PRESETS.find((s) => s.id === "dream-glass")!;
  const blobSkin = {
    ...tweaks.cloneSkin(dream),
    id: "custom-blob-wp",
    name: "Blob WP",
    builtin: false,
    tier: "custom" as const,
    wallpaper: { ...dream.wallpaper, mode: "blob" as const, blobId: "wp-blob-1", assetName: "wp.png" },
  };
  const storage = new Map<string, unknown>([
    ["skin.state", { activeSkinId: "custom-blob-wp", preferences: { composerEffect: "none" }, customSkinIds: ["custom-blob-wp"] }],
    ["skin.pack.custom-blob-wp", blobSkin],
  ]);
  const makeCtx = (gate?: Promise<void>) => ({
    storage: {
      async get(key: string) {
        if (gate) await gate;
        return storage.get(key);
      },
      blobs: {
        async get(id: string) {
          if (id === "wp-blob-1") return { id: "wp-blob-1", name: "wp.png", contentType: "image/png", dataBase64: "AQIDBA==" };
          return null;
        },
        async put() { throw new Error("unused"); },
        async list() { return { items: [], totalBytes: 0, quotaBytes: 1024 * 1024, maxCount: 32 }; },
      },
    },
  });

  const first = await tweaks.activate(makeCtx());
  const firstUrl = createdUrls[0];
  assert.ok(firstUrl && doc.head.querySelector('style[data-ekdp-tweaks="1"]')?.textContent.includes(firstUrl), "initial CSS references first blob URL");

  const handoffKey = Symbol.for("ekdp.tweaks-remount-handoff.v1");
  const handoffHost = globalThis as Record<PropertyKey, any>;
  handoffHost[handoffKey] = { active: true, expiresAt: Date.now() + 8000 };
  first.dispose();
  handoffHost[handoffKey].active = false;
  t.after(() => {
    if (handoffHost[handoffKey]?.fallbackTimer) clearTimeout(handoffHost[handoffKey].fallbackTimer);
    delete handoffHost[handoffKey];
  });

  // Across handoff gap BEFORE new instance loads, firstUrl MUST NOT be revoked!
  assert.equal(revokedUrls.has(firstUrl), false, "handoff must NOT revoke blob URL still referenced by preserved CSS");

  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const activating = tweaks.activate(makeCtx(gate));
  await setImmediate();
  assert.equal(revokedUrls.has(firstUrl), false, "blob URL stays valid while new instance awaits storage");

  release();
  const second = await activating;
  t.after(() => second.dispose());
  const secondUrl = createdUrls[1];
  assert.ok(secondUrl && secondUrl !== firstUrl, "new instance resolves fresh blob URL");
  assert.ok(doc.head.querySelector('style[data-ekdp-tweaks="1"]')?.textContent.includes(secondUrl), "new CSS uses fresh blob URL");
  assert.equal(revokedUrls.has(firstUrl), true, "old handoff blob URL is revoked cleanly once new CSS replaces it");
  assert.equal(revokedUrls.has(secondUrl), false, "new blob URL stays active");
});

test("tweaks 2.0.6: cleanupOrphans never deletes referenced blobs after transient pack read failures", async (t) => {
  const { doc } = installTestEnv(t);
  void doc;
  const dream = tweaks.SHOWCASE_SKIN_PRESETS.find((s) => s.id === "dream-glass")!;
  const skinA = {
    ...tweaks.cloneSkin(dream),
    id: "custom-alpha",
    name: "Alpha",
    builtin: false,
    tier: "custom" as const,
    wallpaper: { ...dream.wallpaper, mode: "blob" as const, blobId: "blob-used", assetName: "used.png" },
  };

  let failPack = true;
  const storage = new Map<string, unknown>([
    ["skin.state", { activeSkinId: "custom-alpha", preferences: {}, customSkinIds: ["custom-alpha"] }],
    ["skin.pack.custom-alpha", skinA],
  ]);
  const deletedBlobIds: string[] = [];
  const blobItems = new Map([
    ["blob-used", { id: "blob-used", size: 40000 }],
    ["blob-orphan", { id: "blob-orphan", size: 1000 }],
  ]);

  const instance = await tweaks.activate({
    storage: {
      async get(key: string) {
        if (failPack && key === "skin.pack.custom-alpha") {
          throw new Error("simulated storage read failure");
        }
        return storage.get(key);
      },
      async set(key: string, val: unknown) { storage.set(key, val); },
      async delete(key: string) { storage.delete(key); },
      blobs: {
        async get() { return null; },
        async put() { throw new Error("unused"); },
        async list() {
          const items = [...blobItems.values()].filter((b) => !deletedBlobIds.includes(b.id));
          return { items, totalBytes: items.reduce((s, b) => s + b.size, 0), quotaBytes: 1024 * 1024, maxCount: 32 };
        },
        async delete(id: string) {
          deletedBlobIds.push(id);
          blobItems.delete(id);
        },
      },
    },
  });
  t.after(() => instance.dispose());

  const cleanup = (instance.runtime as unknown as { cleanupOrphans(): Promise<{ deletedCount: number; reclaimedBytes: number; skipped?: boolean; reason?: string }> }).cleanupOrphans;
  const duringFailure = await cleanup();
  assert.equal(duringFailure.deletedCount, 0, "must not delete blobs while custom skin pack failed to load");
  assert.equal((duringFailure as { skipped?: boolean }).skipped, true);
  assert.deepEqual(deletedBlobIds, [], "zero blob deletions requested during read failure");

  failPack = false;
  const afterRecovery = await cleanup();
  assert.equal(afterRecovery.deletedCount, 1, "after recovery, true orphan blob is cleaned normally");
  assert.equal((afterRecovery as { skipped?: boolean }).skipped, false);
  assert.deepEqual(deletedBlobIds, ["blob-orphan"], "referenced wallpaper blob is preserved after recovery");
  assert.ok(blobItems.has("blob-used"));
});


test("skin 2.1 validates rendered composer colors and separates reading preferences from the pack", () => {
  const skin = tweaks.cloneSkin(tweaks.BUILTIN_SKINS.find(s => s.id === "cyber-terminal")!);
  const palette = skin.palette.dark;
  palette.composerBg = palette.text;
  const original = JSON.stringify(skin);
  const render = (readingFont: string) => tweaks.buildCompositeStylesheet({
    tweaksConfig: tweaks.DEFAULT_CONFIG, skin, preferences: { readingFont },
  }).css;
  const css = render("serif");
  for (const [name, min] of [["fg", 4.5], ["placeholder", 4.5], ["caret", 3]] as const) {
    const value = css.match(new RegExp(`--ekdp-composer-${name}:(#[0-9a-f]{6});`, "i"))?.[1];
    assert.ok(value && tweaks.contrastRatio(value, palette.composerBg) >= min, `${name} ${value} on ${palette.composerBg}`);
  }
  const font = (text: string, key: string) => text.match(new RegExp(`--user-font-${key}:([^;]+);`))?.[1];
  const normal = render("skin");
  assert.notEqual(font(css, "transcript"), font(normal, "transcript"));
  for (const key of ["mono", "ui"]) assert.equal(font(css, key), font(normal, key));
  assert.equal(JSON.stringify(skin), original);
});

test("skin 2.1 serializes rapid selections and keeps old packs on import collisions or an index write failure", async t => {
  installTestEnv(t);
  const data = new Map<string, unknown>();
  let rejectIndex = false;
  const instance = await tweaks.activate({ storage: {
    async get(key: string) { return structuredClone(data.get(key)); },
    async set(key: string, value: unknown) {
      if (rejectIndex && key === "skin.state") throw new Error("index offline");
      data.set(key, structuredClone(value));
    },
    async delete(key: string) { data.delete(key); },
  } });
  t.after(() => instance.dispose());
  const rt = instance.runtime!;
  const state = () => data.get("skin.state") as { activeSkinId: string; customSkinIds: string[]; preferences: { recentSkinIds: string[] } };
  await Promise.all(["claude-warm", "nord-mist", "rose-pine", "dream-glass"].map(id => rt.selectSkin(id)));
  assert.equal(state().activeSkinId, "dream-glass");
  assert.deepEqual(state().preferences.recentSkinIds, ["rose-pine", "nord-mist", "claude-warm"]);
  const builtin = tweaks.BUILTIN_SKINS.find(s => s.id === "claude-studio")!;
  const imported = await rt.saveCustomSkin(builtin, { imported: true });
  assert.equal(imported.id, "claude-studio-2");
  const longId = "a".repeat(48);
  const saved = await rt.saveCustomSkin({ ...imported, id: longId, name: "原作" });
  const duplicate = await rt.saveCustomSkin({ ...saved, name: "副本" }, { imported: true });
  assert.equal(duplicate.id, `${"a".repeat(46)}-2`);
  const key = `skin.pack.${longId}`;
  const before = structuredClone(data.get(key));
  rejectIndex = true;
  await assert.rejects(rt.saveCustomSkin({ ...saved, name: "未保存" }), /index offline/);
  assert.deepEqual(data.get(key), before);
  await assert.rejects(rt.saveCustomSkin({ ...saved, id: "new-pack" }), /index offline/);
  assert.equal(data.has("skin.pack.new-pack"), false);
  await assert.rejects(rt.deleteCustomSkin(longId), /index offline/);
  assert.deepEqual(data.get(key), before);
  rejectIndex = false;
  data.set(key, { ...saved, name: "另一窗口" });
  await assert.rejects(rt.saveCustomSkin(saved), /另存/);
  assert.equal((data.get(key) as SkinPack).name, "另一窗口");
  await rt.deleteCustomSkin(duplicate.id);
  assert.ok(!state().preferences.recentSkinIds.includes(duplicate.id));
  assert.ok(!state().customSkinIds.includes(duplicate.id));
});

test("skin 2.1 shares no local media and binds ZIP assets only to matching files from that import", async t => {
  installTestEnv(t);
  const base = tweaks.cloneSkin(tweaks.BUILTIN_SKINS.find(s => s.id === "claude-studio")!);
  const pack = { ...base, id: "demo-wall", builtin: false,
    wallpaper: { ...base.wallpaper, mode: "blob", blobId: "local-a", assetName: "old-wall.png" },
    sticker: { enabled: true, blobId: "local-b", assetName: "old-sticker.png" },
    sound: { ...base.sound, enabled: true, preset: "custom", onStart: true, startBlobId: "local-c", startAssetName: "voice.mp3" },
  };
  const code = tweaks.encodeSkinShareCode(pack);
  assert.doesNotMatch(Buffer.from(code.split(":")[1]!, "base64url").toString(), /local-[abc]|old-wall|old-sticker|voice\.mp3/);
  const decoded = tweaks.decodeSkinShareCode(code);
  assert.ok(decoded.ok);
  if (!decoded.ok) return;
  assert.equal(decoded.skin.wallpaper.mode, "none");
  assert.equal((decoded.skin as SkinPack & {sticker:{enabled:boolean}}).sticker.enabled, false);
  assert.equal(decoded.skin.sound.enabled, false);
  const data = new Map<string, unknown>();
  const deleted: string[] = [];
  let mediaType = "audio/mpeg";
  const manifest = { ...base, id: "zip-pack", hero: "assets/old-wall.png", wallpaper: {}, sticker: { enabled: false }, sound: { enabled: false } };
  const instance = await tweaks.activate({ storage: {
    async get(key: string) { return data.get(key); },
    async set(key: string, value: unknown) { data.set(key, value); },
    async delete(key: string) { data.delete(key); },
    blobs: {
      async list() { return { items: [] }; }, async put() { throw new Error("unused"); },
      async delete(id: string) { deleted.push(id); },
      async get(id: string) {
        if (id === "imported-wall") return { dataBase64: "YWJj", contentType: "image/png", name: "old-wall.png" };
        return id === "json" ? { dataBase64: Buffer.from(JSON.stringify(manifest)).toString("base64") } : null;
      },
      async importZip() { return { items: [{ id: "json", name: "theme.json" }, { id: "imported-wall", name: "assets/old-wall.png", contentType: mediaType }] }; },
    },
  } });
  t.after(() => instance.dispose());
  const rt = instance.runtime!;
  assert.equal((await rt.exportSkinZip(decoded.skin)).fileCount, 1);
  await assert.rejects(rt.exportSkinZip(pack), /壁纸/);
  const file = new Blob(["fixture"]);
  await assert.rejects(rt.importSkinZip(file), /缺少.*壁纸/);
  assert.ok(deleted.includes("imported-wall"));
  mediaType = "image/png";
  const result = await rt.importSkinZip(file);
  assert.equal(result.importedMediaCount, 1);
  assert.equal(result.skin.wallpaper.blobId, "imported-wall");
  const zip = await rt.exportSkinZip(result.skin);
  assert.equal(zip.fileCount, 2);
  const packed = new TextDecoder().decode(zip.bytes);
  assert.match(packed, /"mode": "blob"/);
  assert.match(packed, /assets\/wallpaper\.png/);
  assert.doesNotMatch(packed, /imported-wall|old-wall\.png/);
});

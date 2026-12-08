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
  activate(ctx: unknown): Promise<{ status: string; dispose(): void }>;
  renderSettings(ctx: unknown, element: FakeElement): void | (() => void);
};

class TweaksTestDocument extends FakeDocument {
  hidden = false;
  visibilityState = "visible";

  constructor() {
    super();
    this.head.ownerDocument = this;
    this.body.ownerDocument = this;
    this.documentElement.ownerDocument = this;
  }
}

function installTestEnv(t: TestContext, opts: { withObserver?: boolean } = {}) {
  const doc = new TweaksTestDocument();
  const events = new EventTarget();
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const install = (key: string, value: unknown) => {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, value });
  };
  install("document", doc);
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
  return { doc, events };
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

  // Initial load calls storage.get once per CONFIG_KEY (10 keys)
  assert.equal(getCalls, tweaks.CONFIG_KEYS.length);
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

  const unrelatedEvent = Object.assign(new Event("storage"), { key: "unrelated-key" });
  globalThis.dispatchEvent(unrelatedEvent);
  await setImmediate();
  assert.equal(getCalls, tweaks.CONFIG_KEYS.length, "unrelated storage key must trigger zero reads");

  // Burst of 3 relevant storage events coalesces into a single reload
  storage.set("density", "airy");
  globalThis.dispatchEvent(Object.assign(new Event("storage"), { key: "density" }));
  globalThis.dispatchEvent(Object.assign(new Event("storage"), { key: "bodyFontScale" }));
  globalThis.dispatchEvent(new Event("storage"));
  await setImmediate();
  assert.equal(getCalls, tweaks.CONFIG_KEYS.length * 2, "3 synchronous relevant storage events coalesce into 1 reload");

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

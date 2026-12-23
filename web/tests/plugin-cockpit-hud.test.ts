import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { test, type TestContext } from "node:test";
import { FakeDocument, type FakeElement } from "./helpers/fake-dom.js";

const cockpitUrl = new URL("../../../../plugins/cockpit/renderer.js", import.meta.url).href;

interface CockpitModule {
  STORAGE_HUD_COLLAPSED: string;
  hasHostFeature(ctx: unknown, feature: string): boolean;
  resolveCollapsedLayoutMode(opts: { supportsCompact?: boolean; actualHeight?: number }): "compact" | "centered";
  measureHudTargetHeight(
    root: unknown,
    opts?: { collapsed?: boolean; supportsCompact?: boolean; observedHeights?: WeakMap<object, number> | null },
  ): number;
  activate(ctx: unknown): Promise<{ status: string; dispose(): void }>;
}

const cockpit = await import(cockpitUrl) as CockpitModule;

interface LayoutMetrics {
  barHeight: number;
  cardHeight: number;
  calmHeight: number;
  noticeHeight: number;
  padY: number;
  gap: number;
  extraContentDelta: number;
}

function attachLayoutBox(node: FakeElement, metrics: LayoutMetrics) {
  const measureSelf = (): number => {
    if (node.classList.contains("ekdp-ck-hud-bar")) return metrics.barHeight;
    if (node.classList.contains("ekdp-ck-hud-item")) return metrics.cardHeight;
    if (node.classList.contains("ekdp-ck-hud-calm") || node.classList.contains("ekdp-ck-hud-empty-filter")) {
      return metrics.calmHeight;
    }
    if (node.classList.contains("ekdp-ck-hud-notice")) return metrics.noticeHeight;
    if (node.classList.contains("ekdp-ck-hud-content")) {
      const kids = node.children;
      if (kids.length === 0) return 0;
      let sum = 0;
      for (const kid of kids) {
        const kidRect = (kid as FakeElement & { getBoundingClientRect?: () => { height: number } }).getBoundingClientRect?.();
        sum += kidRect?.height ?? 0;
      }
      return metrics.padY * 2 + sum + metrics.gap * Math.max(0, kids.length - 1) + metrics.extraContentDelta;
    }
    return 0;
  };

  Object.defineProperty(node, "offsetHeight", {
    configurable: true,
    get: () => measureSelf(),
  });
  Object.defineProperty(node, "scrollHeight", {
    configurable: true,
    get: () => measureSelf(),
  });
  (node as FakeElement & { getBoundingClientRect: () => DOMRect }).getBoundingClientRect = () => {
    const height = measureSelf();
    let top = 0;
    if (node.classList.contains("ekdp-ck-hud-content")) {
      top = metrics.barHeight;
    } else if (node.parentElement?.classList.contains("ekdp-ck-hud-content")) {
      top = metrics.barHeight + metrics.padY;
      for (const sibling of node.parentElement.children) {
        if (sibling === node) break;
        const sibRect = (sibling as FakeElement & { getBoundingClientRect?: () => { height: number } }).getBoundingClientRect?.();
        top += (sibRect?.height ?? 0) + metrics.gap;
      }
    }
    return {
      x: 0,
      y: top,
      top,
      left: 0,
      width: 376,
      height,
      right: 376,
      bottom: top + height,
      toJSON() { return {}; },
    } as DOMRect;
  };
  return node;
}

class HudTestDocument extends FakeDocument {
  visibilityState = "visible";
  metrics: LayoutMetrics;

  constructor(metrics: Partial<LayoutMetrics> = {}) {
    super();
    this.metrics = {
      barHeight: 40,
      cardHeight: 58,
      calmHeight: 32,
      noticeHeight: 28,
      padY: 6,
      gap: 6,
      extraContentDelta: 0,
      ...metrics,
    };
  }

  createTextNode(text: string) {
    const node = this.createElement("span");
    node.textContent = text;
    return node;
  }

  createElement(tag: string) {
    const node = super.createElement(tag);
    return attachLayoutBox(node, this.metrics);
  }
}

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  callback: ResizeObserverCallback;
  observed = new Set<FakeElement>();
  disconnected = false;

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
    FakeResizeObserver.instances.push(this);
  }

  observe(target: FakeElement) {
    this.observed.add(target);
  }

  unobserve(target: FakeElement) {
    this.observed.delete(target);
  }

  disconnect() {
    this.disconnected = true;
    this.observed.clear();
  }

  trigger(target: FakeElement, height?: number) {
    const measured = height ?? (target as FakeElement & { offsetHeight?: number }).offsetHeight ?? 0;
    this.callback(
      [{ target, contentRect: { height: measured, width: 376 } } as unknown as ResizeObserverEntry],
      this as unknown as ResizeObserver,
    );
  }
}

type SessionFixture = Record<string, unknown>;

interface HudHarnessOptions {
  surface?: "hud" | "main";
  host?: { version: string; features: string[] };
  initialStorage?: Record<string, unknown>;
  sessions?: SessionFixture[];
  viewsById?: Record<string, Record<string, unknown>>;
  resizeImpl?: (height: number) => Promise<{ height: number } | void> | { height: number } | void;
  initialWindowHeight?: number;
  withResizeObserver?: boolean;
  theme?: { scheme: "light" | "dark" };
  metrics?: Partial<LayoutMetrics>;
}

async function createHudHarness(t: TestContext, opts: HudHarnessOptions = {}) {
  FakeResizeObserver.instances = [];
  const doc = new HudTestDocument(opts.metrics);
  const surface = opts.surface ?? "hud";
  const hostEl = doc.createElement("div");
  if (surface === "hud") hostEl.dataset.ekdpHud = "true";
  doc.body.append(hostEl);

  const storage = new Map<string, unknown>(Object.entries(opts.initialStorage ?? {}));
  const resizeCalls: number[] = [];
  const openSettingsCalls: string[] = [];
  const activatedSessions: string[] = [];
  const approvedCalls: Array<{ sessionId: string; decision: string }> = [];
  const themeListeners = new Set<(theme: { scheme: string }) => void>();
  let currentTheme = opts.theme ?? { scheme: "light" };
  let sessions: SessionFixture[] = opts.sessions ?? [];
  const viewsById = new Map<string, Record<string, unknown>>(Object.entries(opts.viewsById ?? {}));

  const windowListeners = new Map<string, Set<(ev: unknown) => void>>();
  let mockInnerHeight = opts.initialWindowHeight ?? (opts.host?.features?.includes("hud.compact") ? 120 : 84);
  const mockWindow = {
    get innerHeight() { return mockInnerHeight; },
    set innerHeight(v: number) { mockInnerHeight = v; },
    innerWidth: 376,
    addEventListener(type: string, fn: (ev: unknown) => void) {
      if (!windowListeners.has(type)) windowListeners.set(type, new Set());
      windowListeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: (ev: unknown) => void) {
      windowListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev: { type: string; detail?: unknown }) {
      for (const fn of [...(windowListeners.get(ev.type) ?? [])]) fn(ev);
      return true;
    },
  };

  const origWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const origRO = Object.getOwnPropertyDescriptor(globalThis, "ResizeObserver");
  Object.defineProperty(globalThis, "window", { configurable: true, value: mockWindow });
  if (opts.withResizeObserver !== false) {
    Object.defineProperty(globalThis, "ResizeObserver", { configurable: true, value: FakeResizeObserver });
  } else {
    Object.defineProperty(globalThis, "ResizeObserver", { configurable: true, value: undefined });
  }
  t.after(() => {
    if (origWindow) Object.defineProperty(globalThis, "window", origWindow);
    else Reflect.deleteProperty(globalThis, "window");
    if (origRO) Object.defineProperty(globalThis, "ResizeObserver", origRO);
    else Reflect.deleteProperty(globalThis, "ResizeObserver");
  });

  try {
    t.mock.timers.reset();
  } catch {
    // not enabled yet
  }
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_800_000_000_000 });

  const ctx = {
    plugin: { id: "kimicode-plus.cockpit", surface },
    ...(opts.host ? { host: opts.host } : {}),
    storage: {
      async get(key: string) { return storage.get(key); },
      async set(key: string, value: unknown) { storage.set(key, value); },
    },
    events: {
      on() { return { dispose() {} }; },
    },
    commands: {
      async register() {},
      async unregister() {},
      async invoke() {},
    },
    core: {
      async request(method: string, params: Record<string, unknown>) {
        if (method === "sessions.list") return { items: sessions };
        if (method === "tasks.list") return { tasks: [] };
        if (method === "sessions.view") {
          const id = String(params.id ?? "");
          return viewsById.get(id) ?? { session: sessions.find(s => s.id === id) ?? { id, status: "idle" }, approvals: [] };
        }
        if (method === "sessions.approve") {
          const val = params.value as { decision?: string } | undefined;
          approvedCalls.push({ sessionId: String(params.id ?? ""), decision: String(val?.decision ?? "") });
          return { ok: true };
        }
        return {};
      },
    },
    sessions: {
      async open(id: string) {
        activatedSessions.push(id);
      },
    },
    ui: {
      theme: () => currentTheme,
      onThemeChange(cb: (theme: { scheme: string }) => void) {
        themeListeners.add(cb);
        return { dispose: () => themeListeners.delete(cb) };
      },
      async openSettings(tab: string) {
        openSettingsCalls.push(tab);
      },
      async resizeHud(height: number) {
        resizeCalls.push(height);
        if (opts.resizeImpl) return await opts.resizeImpl(height);
        const clamped = opts.host?.features?.includes("hud.compact")
          ? Math.max(40, Math.min(380, height))
          : Math.max(84, Math.min(340, height));
        mockInnerHeight = clamped;
        return { height: clamped };
      },
      async setAlwaysOnTop(pinned: boolean) {
        return { alwaysOnTop: pinned };
      },
      async closeHud() {},
    },
    rightPanel: {
      mount({ render }: { render(el: FakeElement): () => void }) {
        const dispose = render(hostEl);
        return { open() {}, close() {}, dispose };
      },
    },
  };

  const handle = await cockpit.activate(ctx);
  t.after(() => handle.dispose());

  const tick = async (ms = 400) => {
    t.mock.timers.tick(ms);
    await setImmediate();
    await setImmediate();
  };

  await tick(350);
  await tick(100);

  return {
    doc,
    hostEl,
    storage,
    resizeCalls,
    openSettingsCalls,
    activatedSessions,
    approvedCalls,
    mockWindow,
    setSessions(next: SessionFixture[], nextViews?: Record<string, Record<string, unknown>>) {
      sessions = next;
      if (nextViews) {
        viewsById.clear();
        for (const [k, v] of Object.entries(nextViews)) viewsById.set(k, v);
      }
    },
    emitTheme(next: { scheme: "light" | "dark" }) {
      currentTheme = next;
      for (const cb of themeListeners) cb(next);
    },
    tick,
    getRoot: () => hostEl.querySelector(".ekdp-ck-root")!,
  };
}

function collectText(node: FakeElement | null | undefined): string {
  if (!node) return "";
  const own = node.textContent ?? "";
  const kids = node.children.map(child => collectText(child)).join(" ");
  return `${own} ${kids}`.trim();
}

function makeRunningSessions(count: number, now = 1_800_000_000_000): SessionFixture[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `run-${idx + 1}`,
    title: `运行会话 ${idx + 1}`,
    status: "running",
    phase: "running",
    busy: true,
    model: "kimi-k2",
    updated_at: now - (idx + 1) * 1000,
  }));
}

test("HUD measures actual content height instead of hardcoded tiers, debounces ResizeObserver, and suppresses <2px jitter", async t => {
  const h = await createHudHarness(t, {
    host: { version: "0.2.17", features: ["hud.compact", "hud.geometry"] },
    sessions: makeRunningSessions(2),
    metrics: { barHeight: 40, cardHeight: 58, padY: 6, gap: 6 },
  });

  // Expected exact measured height for 2 cards:
  // bar(40) + content(padTop 6 + 58 + gap 6 + 58 + padBottom 6 = 134) + border(2) = 176
  // (Old hardcoded 2-card tier was 170!)
  assert.equal(h.resizeCalls.at(-1), 176);

  const ro = FakeResizeObserver.instances.at(-1);
  assert.ok(ro, "ResizeObserver should be attached to HUD content");
  const contentEl = h.getRoot().querySelector(".ekdp-ck-hud-content")!;
  assert.ok(ro.observed.has(contentEl), "ResizeObserver should observe .ekdp-ck-hud-content");

  const callsBeforeJitter = h.resizeCalls.length;
  h.doc.metrics.extraContentDelta = 1; // +1px (< 2px threshold)
  ro.trigger(contentEl);
  await h.tick(120);
  assert.equal(h.resizeCalls.length, callsBeforeJitter, "diff < 2px must not invoke resizeHud");

  // Rapid changes within debounce window should coalesce into a single resizeHud call
  h.doc.metrics.extraContentDelta = 4; // 180px
  ro.trigger(contentEl);
  await h.tick(20);
  h.doc.metrics.extraContentDelta = 10; // 186px
  ro.trigger(contentEl);
  assert.equal(h.resizeCalls.length, callsBeforeJitter, "debounce should wait before calling resizeHud");
  await h.tick(80);
  assert.equal(h.resizeCalls.length, callsBeforeJitter + 1, "coalesced ResizeObserver updates should call resizeHud once");
  assert.equal(h.resizeCalls.at(-1), 186);
});

test("HUD measured height fallback works when ResizeObserver is unavailable", async t => {
  const h = await createHudHarness(t, {
    withResizeObserver: false,
    host: { version: "0.2.17", features: ["hud.compact"] },
    sessions: makeRunningSessions(1),
    metrics: { barHeight: 40, cardHeight: 62, padY: 6, gap: 6 },
  });

  // bar(40) + content(6 + 62 + 6 = 74) + border(2) = 116 (old hardcoded 1-card tier was 110)
  assert.equal(h.resizeCalls.at(-1), 116);
});

test("HUD collapsed mode requests 40px on hud.compact core and uses compact single-row bar", async t => {
  const h = await createHudHarness(t, {
    host: { version: "0.2.17", features: ["hud.compact"] },
    sessions: makeRunningSessions(2),
  });

  const root = h.getRoot();
  const controls = root.querySelectorAll(".ekdp-ck-hud-controls button");
  assert.deepEqual(
    controls.map(btn => btn.getAttribute("data-ekdp-hud-action")),
    ["pin", "toggle-collapse", "open-full", "close"],
    "right control cluster must contain the 4 fixed buttons in order",
  );

  const collapseBtn = root.querySelector('[data-ekdp-hud-action="toggle-collapse"]')!;
  assert.equal(collapseBtn.getAttribute("aria-expanded"), "true");
  collapseBtn.click();
  await setImmediate();

  assert.equal(h.resizeCalls.at(-1), 40, "hud.compact core must request 40px when collapsed");
  assert.equal(root.getAttribute("data-ekdp-hud-collapsed"), "true");
  assert.equal(root.getAttribute("data-ekdp-hud-collapsed-mode"), "compact");
  assert.ok(root.classList.contains("is-collapsed-compact"));
  assert.deepEqual(
    root.querySelectorAll(".ekdp-ck-hud-controls button").map(btn => btn.getAttribute("data-ekdp-hud-action")),
    ["toggle-collapse", "close"],
    "the compact HUD must be closable without expanding first",
  );
  assert.equal(root.querySelector(".ekdp-ck-hud-body"), null, "collapsed HUD must not render card list body");
  assert.equal(root.querySelectorAll(".ekdp-ck-hud-item").length, 0, "collapsed HUD must never render half-cards");
  assert.equal(h.storage.get(cockpit.STORAGE_HUD_COLLAPSED), true, "collapsed state must persist to ctx.storage");
});

test("HUD on 0.2.16 legacy core (no ctx.host) clamps at 84px with centered whitespace layout and zero cards", async t => {
  const h = await createHudHarness(t, {
    // No ctx.host -> simulates v0.2.16 legacy core
    sessions: makeRunningSessions(3),
    initialWindowHeight: 240,
    // 0.2.16 runtime drops resizeHud return value (returns void) and window clamps at 84px
    resizeImpl: async height => {
      h.mockWindow.innerHeight = Math.max(84, Math.min(340, height));
    },
  });

  const root = h.getRoot();
  assert.equal(cockpit.hasHostFeature({}, "hud.compact"), false);

  const collapseBtn = root.querySelector('[data-ekdp-hud-action="toggle-collapse"]')!;
  collapseBtn.click();
  await setImmediate();

  assert.equal(h.resizeCalls.at(-1), 84, "0.2.16 legacy core without hud.compact must not request 40px");
  assert.equal(root.getAttribute("data-ekdp-hud-collapsed"), "true");
  assert.equal(root.getAttribute("data-ekdp-hud-collapsed-mode"), "centered");
  assert.ok(root.classList.contains("is-collapsed-centered"));
  assert.ok(!root.classList.contains("is-collapsed-compact"));
  assert.equal(root.querySelector(".ekdp-ck-hud-body"), null);
  assert.equal(root.querySelectorAll(".ekdp-ck-hud-item").length, 0);

  // User manually drags the collapsed 0.2.16 window taller -> remains safely centered with zero cards
  h.mockWindow.innerHeight = 144;
  h.mockWindow.dispatchEvent({ type: "resize" });
  assert.equal(root.getAttribute("data-ekdp-hud-collapsed-mode"), "centered");
  assert.equal(root.querySelectorAll(".ekdp-ck-hud-item").length, 0);

  // Expanding after manual drag restores full expanded list and resizes to measured content height
  root.querySelector('[data-ekdp-hud-action="toggle-collapse"]')!.click();
  await setImmediate();
  assert.equal(root.getAttribute("data-ekdp-hud-collapsed"), "false");
  assert.equal(root.querySelectorAll(".ekdp-ck-hud-item").length, 3);
  assert.equal(h.resizeCalls.at(-1), 240);

  // Even if resizeHud returns { height: 84 } on a hud.compact host, feature detection stays based on ctx.host.features
  // while actual height still engages centered whitespace layout so no broken gap appears.
  assert.equal(
    cockpit.resolveCollapsedLayoutMode({ supportsCompact: true, actualHeight: 84 }),
    "centered",
  );
  assert.equal(
    cockpit.resolveCollapsedLayoutMode({ supportsCompact: true, actualHeight: 40 }),
    "compact",
  );
});

test("HUD restores persisted collapsed preference and expands with category filter when clicking a count capsule", async t => {
  const now = 1_800_000_000_000;
  const h = await createHudHarness(t, {
    host: { version: "0.2.17", features: ["hud.compact"] },
    initialStorage: { [cockpit.STORAGE_HUD_COLLAPSED]: true },
    sessions: [
      { id: "app-1", title: "待审批对话", status: "waiting_approval", phase: "awaiting_approval", pending_interaction: "a1", updated_at: now - 2000 },
      { id: "err-1", title: "异常对话", status: "error", phase: "error", updated_at: now - 3000 },
      { id: "run-1", title: "运行中对话", status: "running", phase: "running", busy: true, updated_at: now - 1000 },
    ],
    viewsById: {
      "app-1": {
        session: { id: "app-1", title: "待审批对话", phase: "awaiting_approval", pending_interaction: "a1" },
        approvals: [{ id: "a1", toolName: "Shell", summary: "npm test" }],
      },
    },
  });

  const root = h.getRoot();
  assert.equal(root.getAttribute("data-ekdp-hud-collapsed"), "true", "persisted collapsed preference should restore on open");
  assert.equal(h.resizeCalls[0], 40, "restored collapsed HUD on hud.compact core should resize straight to 40px");
  assert.equal(root.querySelectorAll(".ekdp-ck-hud-item").length, 0);

  // Clicking the "异常" capsule while collapsed expands HUD and filters to stalled/error only
  const errorPill = root.querySelector('[data-ekdp-hud-filter="stalled"]')!;
  assert.equal(errorPill.textContent, "异常 1");
  errorPill.click();
  await setImmediate();

  assert.equal(root.getAttribute("data-ekdp-hud-collapsed"), "false");
  assert.equal(h.storage.get(cockpit.STORAGE_HUD_COLLAPSED), false);
  const items = root.querySelectorAll(".ekdp-ck-hud-item");
  assert.equal(items.length, 1);
  assert.ok(items[0]!.classList.contains("is-stalled"));
  assert.equal(root.querySelector('[data-ekdp-hud-filter="stalled"]')?.getAttribute("aria-selected"), "true");

  // Re-collapse, then click the SAME "异常" capsule again -> must still expand & keep "stalled" filter (never toggle back to all)
  root.querySelector('[data-ekdp-hud-action="toggle-collapse"]')!.click();
  await setImmediate();
  assert.equal(root.getAttribute("data-ekdp-hud-collapsed"), "true");
  root.querySelector('[data-ekdp-hud-filter="stalled"]')!.click();
  await setImmediate();
  assert.equal(root.getAttribute("data-ekdp-hud-collapsed"), "false");
  assert.equal(root.querySelectorAll(".ekdp-ck-hud-item").length, 1);
  assert.ok(root.querySelector(".ekdp-ck-hud-item")!.classList.contains("is-stalled"));
});

test("HUD expanded view displays 0/1/2/3/5 active sessions cleanly, caps height at 4 full cards with internal scroll, and preserves card interactions & background badge", async t => {
  const metrics = { barHeight: 40, cardHeight: 54, calmHeight: 32, padY: 6, gap: 6 };
  const expectedForCards = (n: number) => {
    const visible = Math.min(4, n);
    if (visible === 0) return 40 + (6 + 32 + 6) + 2; // 86
    return 40 + (6 + visible * 54 + (visible - 1) * 6 + 6) + 2;
  };

  for (const count of [0, 1, 2, 3, 5] as const) {
    const h = await createHudHarness(t, {
      host: { version: "0.2.17", features: ["hud.compact"] },
      sessions: makeRunningSessions(count),
      metrics,
    });
    const root = h.getRoot();
    assert.equal(root.getAttribute("data-ekdp-hud-collapsed"), "false");
    assert.equal(root.querySelectorAll(".ekdp-ck-hud-item").length, count);
    assert.equal(
      root.getAttribute("data-ekdp-hud-scrollable"),
      String(count > 4),
      `count=${count} scrollable flag mismatch`,
    );
    if (count === 0) {
      assert.ok(root.querySelector(".ekdp-ck-hud-calm"), "0 sessions should render friendly calm state");
      assert.equal(root.querySelector(".ekdp-ck-hud-bar")?.getAttribute("data-ekdp-hud-calm"), "true");
    }
    assert.equal(
      h.resizeCalls.at(-1),
      expectedForCards(count),
      `count=${count} should match exact measured height (capped at 4 full cards)`,
    );
  }

  // Verify card click opens session while button stopPropagation prevents card click, and phase="background" shows 后台任务 badge
  const now = 1_800_000_000_000;
  const h = await createHudHarness(t, {
    host: { version: "0.2.17", features: ["hud.compact"] },
    sessions: [
      { id: "app-1", title: "需审批", status: "waiting_approval", phase: "awaiting_approval", pending_interaction: "a1", updated_at: now - 1000 },
      { id: "bg-1", title: "后台打包", status: "idle", phase: "background", busy: false, updated_at: now - 2000 },
    ],
    viewsById: {
      "app-1": {
        session: { id: "app-1", title: "需审批", phase: "awaiting_approval", pending_interaction: "a1" },
        approvals: [{ id: "a1", toolName: "Shell", summary: "rm -rf build" }],
      },
      "bg-1": {
        session: { id: "bg-1", title: "后台打包", phase: "background" },
      },
    },
  });

  const root = h.getRoot();
  const bgCard = root.querySelector('.ekdp-ck-hud-item[data-ekdp-session-id="bg-1"]')!;
  assert.ok(bgCard, "background phase session should render in HUD");
  assert.ok(collectText(bgCard).includes("后台任务"), "background phase HUD card must show 后台任务 badge");

  // Click card body directly -> activates session
  bgCard.click();
  await setImmediate();
  assert.deepEqual(h.activatedSessions, ["bg-1"]);

  // Click approve button inside approval card with real bubbling simulation -> triggers approval and stops propagation before card click
  const approveCard = root.querySelector('.ekdp-ck-hud-item.is-approval')!;
  const approveBtn = approveCard.querySelector(".ekdp-ck-btn.is-approve")!;
  let stopped = false;
  let cur: FakeElement | null = approveBtn;
  while (cur && !stopped) {
    cur.dispatchEvent({
      type: "click",
      target: approveBtn,
      preventDefault() {},
      stopPropagation() { stopped = true; },
    });
    cur = cur.parentElement;
  }
  await setImmediate();
  assert.equal(stopped, true, "approval button click must call stopPropagation()");
  assert.equal(h.approvedCalls.length, 1);
  assert.deepEqual(h.approvedCalls[0], { sessionId: "app-1", decision: "approved" });
  assert.deepEqual(h.activatedSessions, ["bg-1"], "clicking action button must not bubble to card open");
});

test("HUD syncs light/dark scheme via onThemeChange and ekd:theme-change, and main surface routes settings to plugins-ekd", async t => {
  const hud = await createHudHarness(t, {
    surface: "hud",
    host: { version: "0.2.17", features: ["hud.compact"] },
    theme: { scheme: "light" },
  });
  const hudRoot = hud.getRoot();
  assert.equal(hudRoot.dataset.ekdpScheme, "light");
  assert.equal(hudRoot.dataset.colorScheme, "light");

  hud.emitTheme({ scheme: "dark" });
  assert.equal(hudRoot.dataset.ekdpScheme, "dark");
  assert.equal(hudRoot.dataset.colorScheme, "dark");
  assert.equal(hud.doc.documentElement.dataset.colorScheme, "dark");

  hud.mockWindow.dispatchEvent({ type: "ekd:theme-change", detail: { scheme: "light" } });
  assert.equal(hudRoot.dataset.ekdpScheme, "light");
  assert.equal(hudRoot.dataset.colorScheme, "light");

  hud.doc.dispatchEvent({ type: "ekd:theme-change", detail: "dark", preventDefault() {}, stopPropagation() {} } as never);
  assert.equal(hudRoot.dataset.ekdpScheme, "dark");
  assert.equal(hudRoot.dataset.colorScheme, "dark");

  // Main surface: openSettings routes to "plugins-ekd", and accepted empty state ("打开悬浮小窗试试" + recentIdle) stays intact
  const now = 1_800_000_000_000;
  const main = await createHudHarness(t, {
    surface: "main",
    sessions: [
      { id: "idle-1", title: "刚完成的对话", status: "idle", busy: false, updated_at: now - 30_000 },
    ],
  });
  const mainRoot = main.getRoot();
  const settingsBtn = mainRoot.querySelectorAll("button").find(b => collectText(b).includes("调整卡住时间与悬浮小窗设置"));
  assert.ok(settingsBtn, "settings shortcut button should exist");
  settingsBtn!.click();
  await setImmediate();
  assert.deepEqual(main.openSettingsCalls, ["plugins-ekd"]);

  const tryHudBtn = mainRoot.querySelectorAll("button").find(b => collectText(b).includes("打开悬浮小窗试试"));
  assert.ok(tryHudBtn, "empty state HUD CTA must remain intact");
  const recentRow = mainRoot.querySelector(".ekdp-ck-recent-row");
  assert.ok(recentRow, "recentIdle section must remain intact");
});


test("cockpit releases listeners when stopped during command registration", async () => {
  let stop: (() => void) | undefined;
  let resume!: () => void;
  const registering = new Promise<void>(resolve => { resume = resolve; });
  const held = new Set<string>();
  const commands = new Set<string>();
  let reads = 0;
  const starting = cockpit.activate({
    onDispose(fn: () => void) { stop = fn; },
    events: { on(name: string) { held.add(name); return { dispose() { held.delete(name); } }; } },
    commands: {
      async register(name: string) { commands.add(name); await registering; },
      async unregister(name: string) { commands.delete(name); },
    },
    storage: { async get() { reads++; } },
  });
  try {
    assert.equal(commands.size, 4);
    assert.ok(held.size > 0);
    assert.ok(stop);
    stop();
    assert.equal(held.size, 0);
  } finally {
    resume();
    (await starting).dispose();
  }
  assert.equal(commands.size, 0);
  assert.equal(reads, 0);
});

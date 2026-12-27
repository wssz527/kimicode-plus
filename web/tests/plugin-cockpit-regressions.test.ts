import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";
import { FakeDocument, type FakeElement } from "./helpers/fake-dom.js";

type Row = Record<string, unknown>;
type Size = { height: number; width: number; collapsed: boolean };
const plugin = (path: string) => new URL("../../../../plugins/" + path, import.meta.url);
const cockpit = await import(plugin("cockpit/renderer.js").href) as {
  activate(ctx: unknown): Promise<{ dispose(): void }>;
  classifyCockpitSessions(args: Row): Record<string, Row[]>;
  formatDuration(ms: number): string;
  STORAGE_HUD_COLLAPSED: string;
  COMMAND_TOGGLE_HUD: string;
  COMMAND_RECEIVE_GUARD_ALERTS: string;
  COMMAND_RECEIVE_RELAY_SNAPSHOT: string;
};
const now = 1_800_000_000_000;
const running = { id: "s1", title: "执行任务", status: "running", busy: true, updated_at: now - 2000 };
const waiting = { id: "s2", status: "waiting_approval", phase: "awaiting_approval", pending_interaction: "a1", updated_at: now - 5000 };
const guardKey = "cockpit.hudGuardAlerts";
const relayKey = "cockpit.hudRelaySnapshot";
const openKey = "cockpit.floatingHudOpen";
const collapsedKey = cockpit.STORAGE_HUD_COLLAPSED;
const guard = (updatedAt: number, summary = "缓存命中下降") => ({
  source: "kimicode-plus.guard", version: 1, updatedAt,
  alerts: summary ? [{ id: "g1", sessionId: "s1", kind: "CACHE_MISS_SPIKE", at: updatedAt, summary }] : [],
});
const relay = (updatedAt: number) => ({
  source: "kimicode-plus.relay", version: 1, updatedAt,
  run: { id: "r1", sessionId: "s1", status: "waiting_gate", goal: "确认交棒", startedAtMs: now - 4000 },
});
const toggle = '[data-ekdp-hud-action="toggle-collapse"]';
const closeHud = '[aria-label="关闭悬浮小窗"]';
const dismissHint = '[aria-label="关闭提示"]';
const pill = (name: string) => '[data-ekdp-hud-filter="' + name + '"]';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

class TestDocument extends FakeDocument {
  visibilityState = "visible";
  contentHeight = 80;
  measuredWidths: string[] = [];
  created = 0;
  createElement(tag: string) {
    this.created++;
    const node = super.createElement(tag);
    Object.defineProperty(node, "offsetHeight", {
      get: () => {
        if (!node.classList.contains("ekdp-ck-hud-content")) return 0;
        this.measuredWidths.push(node.closest(".ekdp-ck-root")?.style.width || "");
        return this.contentHeight;
      },
    });
    return node;
  }
  createTextNode(text: string) {
    const node = this.createElement("span");
    node.textContent = text;
    return node;
  }
}

interface Options {
  main?: boolean;
  nativePopout?: boolean;
  sessions?: Row[];
  storage?: Row;
  open?: () => Promise<void>;
  close?: () => Promise<void>;
  window?: { close?(): Promise<void>; closeHud?(): Promise<void> };
  resize?: (size: Size) => Promise<{ height: number }>;
  request?: (method: string, id: string, params: Row) => unknown;
  invoke?: (name: string) => unknown;
  read?: (key: string) => void | Promise<void>;
  write?: (key: string, value: unknown) => void | Promise<void>;
}

async function mount(t: TestContext, opts: Options = {}) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now });
  const doc = new TestDocument();
  const panel = doc.createElement("div");
  if (opts.nativePopout) panel.dataset.ekdpHud = "true";
  const floating = doc.createElement("div");
  doc.body.append(panel, floating);
  const sessions = opts.sessions || [running];
  const storage = new Map<string, unknown>(Object.entries({ pollSeconds: 60, ...opts.storage }));
  const reads: string[] = [];
  const writes: [string, unknown][] = [];
  const sizes: Size[] = [];
  const commands = new Map<string, (args?: unknown) => unknown>();
  const listeners = new Map<string, (event: Row) => void>();
  const handle = await cockpit.activate({
    plugin: { id: "kimicode-plus.cockpit", surface: opts.nativePopout ? "popout" : opts.main ? "main" : "hud" },
    host: { features: ["hud.compact", "hud.geometry"] },
    storage: {
      async get(key: string) {
        reads.push(key);
        const pending = opts.read?.(key);
        if (pending) await pending;
        return storage.get(key);
      },
      async set(key: string, value: unknown) {
        writes.push([key, value]);
        const pending = opts.write?.(key, value);
        if (pending) await pending;
        storage.set(key, value);
      },
    },
    commands: {
      async register(name: string, command: { run(args?: unknown): unknown }) { commands.set(name, command.run); },
      async unregister(name: string) { commands.delete(name); },
      async invoke(name: string) { return opts.invoke?.(name); },
    },
    events: {
      on(name: string, cb: (event: Row) => void) {
        listeners.set(name, cb);
        return { dispose() { listeners.delete(name); } };
      },
    },
    core: {
      async request(method: string, params: { id: string }) {
        const custom = opts.request?.(method, params.id, params);
        if (custom !== undefined) return custom;
        if (method === "sessions.list") return { items: sessions };
        if (method === "sessions.view") return {
          session: sessions.find(s => s.id === params.id),
          approvals: params.id === "s2" ? [{ id: "a1", toolName: "Shell" }] : [],
        };
        if (method === "tasks.list") return { tasks: [] };
        return {};
      },
    },
    rightPanel: {
      mount({ render }: { render(node: FakeElement): () => void }) { return { dispose: render(panel) }; },
    },
    window: opts.window,
    ui: {
      openHud: opts.open,
      closeHud: opts.close,
      async resizeHud(height: number, options: Omit<Size, "height">) {
        const size = { height, ...options };
        sizes.push(size);
        return opts.resize ? opts.resize(size) : size;
      },
      async setAlwaysOnTop(value: boolean) { return value; },
      mount(_slot: string, render: (node: FakeElement) => () => void) { return { dispose: render(floating) }; },
    },
  });
  t.after(() => handle.dispose());
  const tick = async (ms = 0) => {
    t.mock.timers.tick(ms);
    await setImmediate();
  };
  await tick(350);
  await tick(100);
  const root = panel.querySelector(".ekdp-ck-root")!;
  const click = (selector: string) => root.querySelector(selector)!.click();
  const activity = (type: string, at = Date.now()) => listeners.get("activity")!({ type, session_id: "s1", payload: { at } });
  return { tick, root, click, activity, commands, sizes, reads, writes, storage, floating, doc, handle };
}

test("F1 narrow capsule styles keep the connection label and a draggable grip", () => {
  const css = readFileSync(plugin("cockpit-src/src/styles/cockpit.css"), "utf8");
  assert.doesNotMatch(css, /\.ekdp-ck-hud-calm-tag[^{]*\{[^}]*display:\s*none/);
  assert.match(css, /\.ekdp-ck-hud-grip\s*\{[^}]*min-width:\s*16px[^}]*-webkit-app-region:\s*drag/);
  const [base, narrow] = css.split("@container (max-width: 332px)");
  for (const name of ["pill", "bar"]) {
    const rules = (text: string) => [...text.matchAll(new RegExp("([^{}]*\\.ekdp-ck-hud-" + name + ")\\s*\\{[^}]*padding:", "g"))];
    const specificity = (text: string) => Math.max(...rules(text).map(m => m[1].split(".").length - 1));
    assert.ok(rules(narrow).length && specificity(narrow) >= specificity(base), name);
  }
});

test("F1 collapsed HUD fits three or four counters and replaces stale counts on disconnect", async t => {
  let offline = false;
  const h = await mount(t, {
    sessions: [running, ...Array.from({ length: 11 }, (_, i) => ({ ...running, id: "run-" + i }))],
    storage: { [collapsedKey]: true },
    request(method) { if (offline && method === "sessions.list") throw new Error("未连接"); },
  });
  assert.equal(h.root.querySelector(pill("running"))?.textContent, "运行 12");
  assert.equal(h.sizes.at(-1)!.width, 272 + 7);
  assert.ok(h.root.querySelector(closeHud)?.classList.contains("ekdp-ck-hud-nodrag"));
  h.storage.set(guardKey, guard(now));
  h.activity("turn.updated");
  await h.tick(320);
  await h.tick(80);
  assert.equal(h.root.querySelectorAll(".ekdp-ck-hud-pill").length, 4);
  assert.equal(h.sizes.at(-1)!.width, 324 + 7);
  offline = true;
  h.activity("turn.updated");
  await h.tick(320);
  await h.tick(80);
  assert.equal(h.root.querySelector(".ekdp-ck-hud-calm-tag")?.textContent, "未连接");
  assert.equal(h.root.querySelector(".ekdp-ck-hud-pills"), null);
  assert.equal(h.sizes.at(-1)!.width, 208);
  assert.ok(h.root.querySelector(closeHud));
  h.click(toggle);
  assert.ok(h.root.querySelector(".ekdp-ck-hud-body"));
});

test("F2 late expanded resize cannot override the newer compact result", async t => {
  const a = deferred<{ height: number }>();
  const b = deferred<{ height: number }>();
  let hold = false;
  const h = await mount(t, {
    storage: { [collapsedKey]: true },
    resize: size => hold ? (size.collapsed ? b.promise : a.promise) : Promise.resolve(size),
  });
  hold = true;
  h.click(toggle);
  h.click(toggle);
  assert.deepEqual(h.sizes.slice(-2).map(s => s.collapsed), [false, true]);
  b.resolve({ height: 40 });
  await h.tick();
  a.resolve({ height: 240 });
  await h.tick();
  assert.ok(h.root.classList.contains("is-collapsed-compact"));
  assert.equal(h.root.getAttribute("data-ekdp-hud-collapsed-mode"), "compact");
});

test("F2 pending collapse stays compact until the host confirms a taller window", async t => {
  const b = deferred<{ height: number }>();
  const h = await mount(t, { resize: size => size.collapsed ? b.promise : Promise.resolve(size) });
  h.click(toggle);
  assert.ok(h.root.classList.contains("is-collapsed-compact"));
  b.resolve({ height: 84 });
  await h.tick();
  assert.ok(h.root.classList.contains("is-collapsed-centered"));
});

test("F2 a rejected resize can retry the same target on the next render", async t => {
  let fail = true;
  const h = await mount(t, {
    resize(size) {
      if (size.collapsed && fail) { fail = false; return Promise.reject(new Error("busy")); }
      return Promise.resolve(size);
    },
  });
  h.click(toggle);
  await h.tick();
  h.activity("turn.updated");
  await h.tick(310);
  await h.tick(80);
  assert.equal(h.sizes.filter(s => s.collapsed).length, 2);
  assert.ok(h.root.classList.contains("is-collapsed-compact"));
});

test("F2 expansion measures again at the confirmed width without ResizeObserver", async t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  const viewport = { innerWidth: 248, innerHeight: 40 };
  Object.defineProperty(globalThis, "window", { configurable: true, value: viewport });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "window", original);
    else Reflect.deleteProperty(globalThis, "window");
  });
  const a = deferred<{ height: number }>();
  const h = await mount(t, {
    storage: { [collapsedKey]: true },
    resize: size => size.collapsed ? Promise.resolve(size) : a.promise,
  });
  h.doc.contentHeight = 198;
  h.click(toggle);
  assert.equal(h.doc.measuredWidths.at(-1), "376px");
  assert.ok(!h.root.style.width);
  viewport.innerWidth = 376;
  h.doc.contentHeight = 90;
  a.resolve({ height: 240 });
  await h.tick();
  await h.tick(80);
  assert.equal(h.sizes.at(-1)?.height, 132);
  assert.equal(h.doc.measuredWidths.at(-1), "");
});

test("F2 a second height request during expansion still remeasures after the width settles", async t => {
  const first = deferred<{ height: number }>();
  const second = deferred<{ height: number }>();
  const h = await mount(t, {
    storage: { [collapsedKey]: true },
    resize: size => size.height === 122 ? first.promise : size.height === 192 ? second.promise : Promise.resolve(size),
  });
  h.click(toggle);
  h.doc.contentHeight = 150;
  h.click('[data-ekdp-hud-action="pin"]');
  await h.tick(80);
  assert.deepEqual(h.sizes.slice(-2).map(s => s.height), [122, 192]);
  h.doc.contentHeight = 90;
  second.resolve({ height: 192 });
  await h.tick();
  first.resolve({ height: 122 });
  await h.tick(80);
  assert.equal(h.sizes.at(-1)?.height, 132);
});

test("F3 zero count expands to all and a vanishing concern clears the HUD filter", async t => {
  const h = await mount(t, { storage: { [collapsedKey]: true, [guardKey]: guard(now) } });
  h.click(pill("stalled"));
  assert.ok(h.root.querySelector(".is-running"));
  h.click(pill("suspected"));
  assert.equal(h.root.querySelector(".is-running"), null);
  h.storage.set(guardKey, guard(now + 1, ""));
  h.activity("turn.updated");
  await h.tick(310);
  assert.equal(h.root.querySelector(pill("suspected")), null);
  assert.ok(h.root.querySelector(".is-running"));
});

test("F3 the panel returns to all when the last concern clears", async t => {
  const h = await mount(t, { main: true });
  const receive = h.commands.get(cockpit.COMMAND_RECEIVE_GUARD_ALERTS)!;
  receive(guard(now));
  h.click('[data-view-key="suspected"]');
  assert.equal(h.root.querySelector(".is-running"), null);
  receive(guard(now + 1, ""));
  assert.ok(h.root.querySelector(".is-running"));
});

test("F4 toggle closes the floating fallback without changing native collapse", async t => {
  let opens = 0;
  const h = await mount(t, {
    main: true, storage: { [collapsedKey]: true, "cockpit.floatingHudCollapsed": false },
    open: async () => { opens++; throw new Error("unavailable"); },
  });
  const toggleHud = h.commands.get(cockpit.COMMAND_TOGGLE_HUD)!;
  assert.deepEqual(await toggleHud(), { open: true, mode: "floating" });
  assert.ok(h.floating.querySelector(".ekdp-ck-float"));
  assert.deepEqual(await toggleHud(), { open: false, mode: "floating" });
  assert.equal(opens, 1);
  assert.equal(h.floating.children.length, 0);
  assert.equal(h.storage.get(openKey), false);
  assert.ok(!h.writes.some(([key]) => key === collapsedKey));
});

test("F5 running HUD rows show keepalive followed by recovery", async t => {
  const h = await mount(t, {
    request(method) {
      if (method === "keepalive.list") return { items: [{ sessionId: "s1", active: true, remainingCount: 3 }] };
      if (method === "recovery.get") return { entries: [{ id: "session:s1", status: "RESUMING" }] };
    },
  });
  const line = h.root.querySelector(".is-running .ekdp-ck-hud-title-line")!;
  assert.deepEqual(line.querySelectorAll(".ekdp-ck-badge").map(b => b.textContent), ["保活中（剩 3 次）", "429 自动续跑中"]);
});

test("F6 approval feedback is visible in the HUD and expires after 3.2 seconds", async t => {
  const h = await mount(t, { sessions: [waiting] });
  h.click(".is-approve");
  await h.tick();
  const notice = () => h.root.querySelector(".ekdp-ck-hud-notice span")?.textContent;
  assert.equal(notice(), "已批准「Shell」");
  await h.tick(3199);
  assert.equal(notice(), "已批准「Shell」");
  await h.tick(1);
  assert.equal(notice(), undefined);
});

test("F6 retrying a disconnected HUD shows the manual refresh result", async t => {
  let offline = true;
  const h = await mount(t, {
    request(method) { if (offline && method === "sessions.list") throw new Error("未连接"); },
  });
  offline = false;
  h.click(".ekdp-ck-hud-row button");
  await h.tick();
  assert.equal(h.root.querySelector(".ekdp-ck-hud-notice span")?.textContent, "已刷新");
  assert.ok(h.root.querySelector(".is-running"));
});

for (const main of [false, true]) {
  test("F7 rerender preserves live clocks on " + (main ? "panel" : "HUD"), async t => {
    const h = await mount(t, {
      main, sessions: [running, waiting, { id: "s3", status: "error", updated_at: now - 3000 }, { ...running, id: "s4" }],
      request(method, id) {
        if (method === "tasks.list" && id === "s1") return [{ task_id: "healthy", kind: "shell", status: "running", detached: true, started_at: now - 6000 }];
        if (method === "tasks.list" && id === "s4") return [{ task_id: "blocked", status: "running", detached: true, error: "失败", started_at: now - 7000, last_output_at: now - 4000 }];
      },
    });
    await h.tick(15_000);
    if (main) {
      h.click('[data-view-key="running"]');
      h.click('[data-view-key="running"]');
    } else h.click('[data-ekdp-hud-action="pin"]');
    const clocks = h.root.querySelectorAll("[data-ekdp-live-since]");
    assert.ok(clocks.length >= (main ? 6 : 4));
    if (main) assert.ok(clocks.some(clock => clock.getAttribute("data-ekdp-live-prefix") === "后台任务已运行 "));
    for (const clock of clocks) {
      const since = Number(clock.getAttribute("data-ekdp-live-since"));
      const prefix = clock.getAttribute("data-ekdp-live-prefix") || "";
      assert.equal(clock.textContent, prefix + cockpit.formatDuration(Date.now() - since));
    }
  });
}

test("F8 startup and auto-show share one native open without empty writes", async t => {
  const gate = deferred<void>();
  let opens = 0;
  const saved = { [openKey]: true, hudAutoShow: true, [guardKey]: guard(now - 1000), [relayKey]: relay(now - 1000) };
  const h = await mount(t, {
    main: true, sessions: [running, waiting], storage: saved,
    open: async () => { opens++; await gate.promise; },
    invoke() { throw Object.assign(new Error("starting"), { code: "PLUGIN_COMMAND_UNAVAILABLE" }); },
  });
  gate.resolve();
  await h.tick();
  assert.equal(opens, 1);
  assert.equal(h.storage.get(openKey), true);
  assert.ok(h.root.querySelector(".is-suspected"));
  assert.ok(h.root.querySelector('[data-ekdp-approval-id="relay:gate:r1:0"]'));
  assert.deepEqual(h.storage.get(guardKey), saved[guardKey]);
  assert.deepEqual(h.storage.get(relayKey), saved[relayKey]);
});

function hudEvents(t: TestContext, events = new EventTarget()) {
  for (const key of ["addEventListener", "removeEventListener"] as const) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value: events[key].bind(events) });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  return (open: boolean, reason = "user") => events.dispatchEvent(new CustomEvent("ekd:hud-state", { detail: { open, reason } }));
}

test("H5: the actual popout HUD reloads only its own settings without writing them back or listening after dispose", async t => {
  const events = new EventTarget();
  hudEvents(t, events);
  const emit = (pluginId: string) => events.dispatchEvent(new CustomEvent("ekd:plugin-settings-changed", { detail: { pluginId } }));
  let lists = 0;
  const h = await mount(t, {
    nativePopout: true,
    storage: { [openKey]: true },
    request(method) { if (method === "sessions.list") lists++; },
    open: async () => { throw new Error("child HUD cannot open another HUD"); },
  });
  assert.equal(h.commands.size, 0, "a HUD is not a host command owner");
  const before = h.reads.length;
  h.storage.set("pollSeconds", 3);
  emit("kimicode-plus.guard");
  await h.tick();
  assert.equal(h.reads.length, before);
  emit("kimicode-plus.cockpit");
  await h.tick();
  assert.deepEqual(h.reads.slice(before).sort(), ["hudAutoShow", "pollSeconds", "stallMinutes", "subagentStallMinutes"]);
  const priorLists = lists;
  await h.tick(3001);
  assert.equal(lists, priorLists + 1, "new interval takes effect before the old 60-second poll");
  assert.deepEqual(h.writes, []);
  h.handle.dispose();
  const finalReads = h.reads.length;
  emit("kimicode-plus.cockpit");
  await h.tick(60000);
  assert.equal(h.reads.length, finalReads);
});

test("a pending approval observed while HUD preferences are loading is shown once after restoration", async t => {
  const gate = deferred<void>();
  const started = deferred<void>();
  let opens = 0;
  let scans = 0;
  const mounting = mount(t, {
    main: true, sessions: [waiting], storage: { [openKey]: false, hudAutoShow: true },
    read(key) { if (key === openKey) { started.resolve(); return gate.promise; } },
    request(method) { if (method === "sessions.list") scans++; },
    open: async () => { opens++; },
  });
  await started.promise;
  t.mock.timers.tick(350);
  await setImmediate();
  assert.ok(scans > 0);
  assert.equal(opens, 0, "must wait for the saved preference");
  gate.resolve();
  const h = await mounting;
  await h.tick(400);
  assert.equal(opens, 1, "the approval is still waiting and has not caused an auto-open yet");
  assert.equal(h.storage.get(openKey), true);
});

test("F8 external HUD open merges storage before older plugin replies", async t => {
  const emit = hudEvents(t);
  const h = await mount(t, {
    main: true, storage: { [guardKey]: guard(now, "新提醒"), [relayKey]: relay(now) },
    invoke(name) {
      return name.includes("guard") ? guard(now - 1000, "旧提醒") : { ...relay(now - 1000), run: null };
    },
  });
  emit(true);
  await h.tick();
  assert.equal(h.root.querySelector(".is-suspected .ekdp-ck-reason")?.textContent, "新提醒");
  assert.ok(h.root.querySelector('[data-ekdp-approval-id="relay:gate:r1:0"]'));
  assert.deepEqual(h.storage.get(guardKey), guard(now, "新提醒"));
  assert.deepEqual(h.storage.get(relayKey), relay(now));
});

test("F8 disposal cancels the startup retry and later snapshot reads", async t => {
  let opens = 0;
  const h = await mount(t, {
    main: true, storage: { [openKey]: true },
    open: async () => { opens++; throw new Error("starting"); },
  });
  h.handle.dispose();
  await h.tick(1000);
  assert.equal(opens, 1);
  assert.equal(h.floating.children.length, 0);
});

test("F8 newer in-memory Guard and Relay data reach storage before open", async t => {
  const snapshots: unknown[] = [];
  const h = await mount(t, {
    main: true, storage: { [guardKey]: guard(now - 1000, "旧内容"), [relayKey]: relay(now - 1000) },
    open: async () => { snapshots.push(h.storage.get(guardKey), h.storage.get(relayKey)); },
  });
  h.commands.get(cockpit.COMMAND_RECEIVE_GUARD_ALERTS)!(guard(now, "新内容"));
  h.commands.get(cockpit.COMMAND_RECEIVE_RELAY_SNAPSHOT)!({ ...relay(now), run: null });
  await h.commands.get(cockpit.COMMAND_TOGGLE_HUD)!();
  assert.match(JSON.stringify(snapshots[0]), /新内容/);
  assert.equal((snapshots[1] as Row).run, null);
});

test("F8 failed storage reads still allow opening and keep uninitialized snapshots untouched", async t => {
  const h = await mount(t, {
    main: true, open: async () => {}, storage: { [guardKey]: guard(now), [relayKey]: relay(now) },
    read(key) { if ([guardKey, relayKey].includes(key)) throw new Error("unavailable"); },
  });
  assert.deepEqual(await h.commands.get(cockpit.COMMAND_TOGGLE_HUD)!(), { open: true, mode: "native" });
  await h.tick();
  assert.ok(!h.writes.some(([key]) => [guardKey, relayKey].includes(key)));
});

test("F8 visible HUD syncs changed snapshots and settings before a 60s poll and stops on dispose", async t => {
  let lists = 0;
  const h = await mount(t, { request(method) { if (method === "sessions.list") lists++; } });
  h.storage.set(guardKey, guard(now + 1));
  h.storage.set(relayKey, relay(now + 1));
  h.storage.set("stallMinutes", 4);
  await h.tick(4000);
  assert.ok(h.root.querySelector(".is-suspected"));
  assert.ok(h.root.querySelector('[data-ekdp-relay-item="gate"]'));
  assert.equal(h.reads.filter(key => key === "stallMinutes").length, 2);
  const created = h.doc.created;
  await h.tick(4000);
  assert.equal(h.doc.created, created, "an unchanged snapshot should not redraw");
  assert.equal(lists, 1);
  h.storage.set(guardKey, guard(now + 1, "同一时间的新内容"));
  await h.tick(4000);
  assert.equal(h.root.querySelector(".is-suspected .ekdp-ck-hud-snippet")?.textContent, "同一时间的新内容");
  h.handle.dispose();
  const reads = h.reads.length;
  await h.tick(6000);
  assert.equal(h.reads.length, reads);
});

test("F9 visibility uses the last observer entry and ignores an empty batch", async t => {
  let observe!: (entries: { isIntersecting: boolean }[]) => void;
  const original = Object.getOwnPropertyDescriptor(globalThis, "IntersectionObserver");
  Object.defineProperty(globalThis, "IntersectionObserver", { configurable: true, value: class {
    constructor(callback: typeof observe) { observe = callback; }
    observe() {}
    disconnect() {}
  } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "IntersectionObserver", original);
    else Reflect.deleteProperty(globalThis, "IntersectionObserver");
  });
  const h = await mount(t);
  observe([{ isIntersecting: false }, { isIntersecting: true }]);
  await h.tick(310);
  assert.ok(h.root.querySelector(".is-running"));
  observe([]);
  h.handle.dispose();
  observe([{ isIntersecting: true }]);
});

test("F10 idle lists and ended turns discard stale approval metadata and phase", () => {
  const result = cockpit.classifyCockpitSessions({
    nowMs: now,
    rawSessions: [{ id: "idle", status: "idle", title: "空闲" }, { id: "ended", status: "running", title: "结束", turn_id: "t1" }],
    viewsById: new Map([
      ["idle", { session: { status: "waiting_approval", title: "旧审批", phase: "awaiting_approval" } }],
      ["ended", { session: { status: "running", title: "旧回合" } }],
    ]),
    activityById: new Map([["ended", { turnEnd: { turnId: "t1", receivedMs: now } }]]),
  });
  assert.deepEqual(result.approvals, []);
  assert.deepEqual(result.running, []);
  assert.deepEqual(result.recentIdle.map(item => item.sessionTitle), ["空闲", "结束"]);
});

test("F10 keepalive turns and messages do not reset progress or the run start", () => {
  const origin = { kind: "keepalive_probe" };
  const view = {
    turns: [{ started_at: now - 90_000 }, { started_at: now - 100, origin }],
    messages: [{ at: now - 30_000 }, { at: now, origin }],
  };
  const result = cockpit.classifyCockpitSessions({
    nowMs: now,
    rawSessions: [running, { id: "failed", status: "error", updated_at: now - 60_000 }],
    viewsById: new Map([["s1", view], ["failed", view]]),
  });
  assert.equal(result.stalledOrError[0].sinceMs, now - 30_000);
  assert.equal(result.running[0].startedAtMs, now - 90_000);
});

test("F11 idless interaction end removes only session approvals and preserves the Relay gate", async t => {
  const h = await mount(t, {
    main: true, sessions: [{ ...waiting, id: "s1" }],
    request(method) { if (method === "sessions.view") return { approvals: [{ id: "a1" }] }; },
  });
  h.commands.get(cockpit.COMMAND_RECEIVE_RELAY_SNAPSHOT)!(relay(now));
  assert.equal(h.root.querySelectorAll(".is-approval").length, 2);
  h.activity("interaction.ended");
  assert.equal(h.root.querySelector('[data-ekdp-approval-id="a1"]'), null);
  assert.ok(h.root.querySelector('[data-ekdp-approval-id="relay:gate:r1:0"]'));
});

for (const type of ["turn.ended", "turns.failed"]) {
  test("F11 " + type + " rejects a late start but accepts a newer turn", async t => {
    const h = await mount(t);
    h.activity("turn.started", now);
    h.activity(type, now + 200);
    h.activity("turn.started", now + 100);
    await h.tick(310);
    assert.ok(!h.root.querySelector(".is-running"));
    h.activity("turn.started", now + 500);
    await h.tick(310);
    assert.ok(h.root.querySelector(".is-running"));
  });
}

test("HUD dismisses one sync failure until the message changes or a successful read separates failures", async t => {
  let failure = "网络中断";
  const h = await mount(t, {
    storage: { [guardKey]: guard(now) },
    read(key) { if (key === guardKey && failure) throw new Error(failure); },
  });
  const hint = () => h.root.querySelector(".ekdp-ck-hud-notice span")?.textContent;
  assert.match(hint()!, /网络中断/);
  assert.ok(h.root.querySelector(dismissHint));
  h.click(dismissHint);
  assert.equal(hint(), undefined);
  await h.tick(4000);
  assert.equal(hint(), undefined);
  failure = "读取超时";
  await h.tick(4000);
  assert.match(hint()!, /读取超时/);
  h.click(dismissHint);
  failure = "";
  await h.tick(4000);
  assert.ok(h.root.querySelector(".is-suspected"));
  assert.equal(hint(), undefined, "successful sync does not leave a permanent timestamp banner");
  failure = "读取超时";
  await h.tick(4000);
  assert.match(hint()!, /读取超时/);
});

test("HUD dismisses action feedback and a simultaneous dropped-alert warning together", async t => {
  const h = await mount(t, {
    storage: { [guardKey]: { ...guard(now), dropped: 3 } },
    invoke() { throw new Error("offline"); },
  });
  const hint = () => h.root.querySelector(".ekdp-ck-hud-notice span")?.textContent;
  h.click('[data-ekdp-hud-action="open-full"]');
  await h.tick();
  assert.match(hint()!, /主窗口/);
  assert.match(hint()!, /省略了 3 条/);
  h.click(dismissHint);
  assert.equal(hint(), undefined);
  h.storage.set(guardKey, { ...guard(now + 1), dropped: 3 });
  await h.tick(4000);
  assert.equal(hint(), undefined);
  h.storage.set(guardKey, { ...guard(now + 2), dropped: 4 });
  await h.tick(4000);
  assert.match(hint()!, /省略了 4 条/);
  h.click(dismissHint);
  h.click('[data-ekdp-hud-action="open-full"]');
  await h.tick();
  assert.match(hint()!, /主窗口/);
  h.click(dismissHint);
  assert.equal(hint(), undefined);
});

test("Guard write failures can be dismissed in the panel without hiding real task errors", async t => {
  let fail = true;
  const h = await mount(t, {
    main: true, sessions: [{ ...running, phase: "error" }],
    open: async () => {},
    write(key) { if (key === guardKey && fail) throw new Error("空间不足"); },
  });
  await h.commands.get(cockpit.COMMAND_TOGGLE_HUD)!();
  const receive = h.commands.get(cockpit.COMMAND_RECEIVE_GUARD_ALERTS)!;
  const warning = () => h.root.querySelector(".ekdp-ck-banner.is-warning");
  receive(guard(now));
  await h.tick();
  assert.ok(warning()?.querySelector('[aria-label="关闭同步提示"]'));
  warning()!.querySelector('[aria-label="关闭同步提示"]')!.click();
  receive(guard(now + 1));
  await h.tick();
  assert.equal(warning(), null);
  assert.ok(h.root.querySelector(".is-stalled"));
  fail = false;
  receive(guard(now + 2));
  await h.tick();
  fail = true;
  receive(guard(now + 3));
  await h.tick();
  assert.ok(warning());
});

test("floating HUD shows dismissible feedback and non-draggable controls, closes synchronously, and stays closed", async t => {
  const sessions: Row[] = [running];
  const h = await mount(t, {
    main: true, sessions, storage: { hudAutoShow: true },
    invoke() { throw new Error("offline"); },
  });
  const toggleHud = h.commands.get(cockpit.COMMAND_TOGGLE_HUD)!;
  await toggleHud();
  h.commands.get(cockpit.COMMAND_RECEIVE_GUARD_ALERTS)!(guard(now));
  h.floating.querySelector('[title="打开防卡死提醒详情"]')!.click();
  await h.tick();
  assert.equal(h.floating.querySelector(".ekdp-ck-hud-notice span")?.textContent, "防卡死提醒暂不可用");
  h.floating.querySelector(dismissHint)!.click();
  assert.equal(h.floating.querySelector(".ekdp-ck-hud-notice"), null);
  h.floating.querySelector('[aria-label="收起悬浮小窗"]')!.click();
  const controls = h.floating.querySelector(".ekdp-ck-hud-controls")!;
  assert.ok(controls.classList.contains("ekdp-ck-hud-nodrag"));
  assert.ok(controls.querySelectorAll("button").every(b => b.classList.contains("ekdp-ck-hud-nodrag")));
  h.floating.querySelector(closeHud)!.click();
  assert.equal(h.floating.children.length, 0);
  assert.equal(h.storage.get(openKey), false);
  sessions.push(waiting);
  h.activity("turn.updated");
  await h.tick(400);
  assert.equal(h.floating.children.length, 0);
  assert.deepEqual(await toggleHud(), { open: true, mode: "floating" });
});

for (const offline of [true, false]) {
  test("collapsed HUD can close itself with unavailable core, sync error and " + (offline ? "disconnect" : "failed task"), async t => {
    const gate = deferred<void>();
    let selfCloses = 0;
    const h = await mount(t, {
      storage: { [collapsedKey]: true, [openKey]: true },
      sessions: [{ ...running, phase: "error" }],
      read(key) { if (key === guardKey) throw new Error("同步失败"); },
      request(method) { if (offline && method === "sessions.list") throw new Error("未连接"); },
      close: async () => { throw new Error("核心已断开"); },
      window: { async close() { selfCloses++; await gate.promise; } },
    });
    assert.equal(h.root.querySelector(offline ? ".ekdp-ck-hud-calm-tag" : pill("stalled"))?.textContent, offline ? "未连接" : "异常 1");
    assert.ok(h.root.querySelector(closeHud));
    h.click(closeHud);
    assert.equal(h.storage.get(openKey), false, "save before the window can be destroyed");
    await h.tick();
    assert.equal(selfCloses, 1);
    gate.resolve();
    await h.tick(4000);
    assert.equal(h.storage.get(openKey), false);
  });
}

test("main HUD close retries only the HUD bridge if the first call rejects", async t => {
  let closed = 0;
  let mainClosed = false;
  const h = await mount(t, {
    main: true, open: async () => {},
    close: async () => { throw new Error("bridge busy"); },
    window: { async close() { mainClosed = true; }, async closeHud() { closed++; } },
  });
  const toggleHud = h.commands.get(cockpit.COMMAND_TOGGLE_HUD)!;
  await toggleHud();
  assert.deepEqual(await toggleHud(), { open: false, mode: "native" });
  assert.equal(h.storage.get(openKey), false);
  assert.equal(closed, 1);
  assert.equal(mainClosed, false);
});

test("an old open preference write cannot win after a manual close", async t => {
  const gate = deferred<void>();
  const h = await mount(t, {
    main: true, open: async () => {}, close: async () => {},
    write(key, value) { if (key === openKey && value) return gate.promise; },
  });
  const toggleHud = h.commands.get(cockpit.COMMAND_TOGGLE_HUD)!;
  await toggleHud();
  await toggleHud();
  assert.equal(h.storage.get(openKey), false);
  gate.resolve();
  await h.tick();
  assert.equal(h.storage.get(openKey), false);
});

test("a HUD observes a main-window dismissal if both main close routes fail, ignoring old false on startup", async t => {
  let closed = 0;
  const h = await mount(t, {
    storage: { [openKey]: false },
    window: { async close() { closed++; } },
    read(key) { if (key === guardKey) throw new Error("snapshot unavailable"); },
  });
  await h.tick(4000);
  assert.equal(closed, 0);
  h.storage.set(openKey, true);
  await h.tick(4000);
  h.storage.set(openKey, false);
  await h.tick(4000);
  await h.tick(4000);
  assert.equal(closed, 1);
});

test("a failed main-window close remains retryable and never closes the main window", async t => {
  let fail = true;
  let mainClosed = false;
  const close = async () => { if (fail) throw new Error("bridge unavailable"); };
  const h = await mount(t, {
    main: true, open: async () => {}, close,
    window: { closeHud: close, async close() { mainClosed = true; } },
  });
  const toggle = h.commands.get(cockpit.COMMAND_TOGGLE_HUD)!;
  await toggle();
  assert.deepEqual(await toggle(), { open: true, mode: "native" });
  assert.equal(h.storage.get(openKey), false);
  fail = false;
  assert.deepEqual(await toggle(), { open: false, mode: "native" });
  assert.equal(mainClosed, false);
});

test("a failed HUD initialization can fall back without saving a user dismissal", async t => {
  const emit = hudEvents(t);
  const h = await mount(t, {
    main: true,
    open: async () => { emit(false, "failed"); throw new Error("initialization failed"); },
  });
  assert.deepEqual(await h.commands.get(cockpit.COMMAND_TOGGLE_HUD)!(), { open: true, mode: "floating" });
  assert.equal(h.storage.get(openKey), true);
});

test("manual close cancels startup retry without opening the fallback or waking on an approval", async t => {
  let opens = 0;
  const sessions: Row[] = [running];
  const h = await mount(t, {
    main: true, sessions, storage: { [openKey]: true, hudAutoShow: true },
    open: async () => { opens++; if (opens === 1) throw new Error("busy"); },
    close: async () => {},
  });
  const toggleHud = h.commands.get(cockpit.COMMAND_TOGGLE_HUD)!;
  const closing = toggleHud();
  assert.equal(h.storage.get(openKey), false);
  assert.deepEqual(await closing, { open: false, mode: "native" });
  sessions.push(waiting);
  h.activity("turn.updated");
  await h.tick(4000);
  assert.equal(opens, 1);
  assert.equal(h.floating.children.length, 0);
  assert.deepEqual(await toggleHud(), { open: true, mode: "native" });
  assert.equal(h.storage.get(openKey), true);
});

for (const resolves of [true, false]) {
  test("manual close cancels in-flight open, including a late " + (resolves ? "success" : "failure"), async t => {
    const gate = deferred<void>();
    let active = false;
    const h = await mount(t, {
      main: true, storage: { [openKey]: true },
      open: async () => { await gate.promise; active = true; },
      close: async () => { active = false; },
    });
    const closing = h.commands.get(cockpit.COMMAND_TOGGLE_HUD)!();
    assert.equal(h.storage.get(openKey), false);
    if (resolves) gate.resolve();
    else gate.reject(new Error("late failure"));
    await closing;
    await h.tick(4000);
    assert.equal(h.storage.get(openKey), false);
    assert.equal(active, false);
    assert.equal(h.floating.children.length, 0);
  });
}

test("a child HUD close during open takes precedence over a late open broadcast and completion", async t => {
  const emit = hudEvents(t);
  const gate = deferred<void>();
  const h = await mount(t, {
    main: true, storage: { [openKey]: true },
    open: () => gate.promise, close: async () => {},
  });
  emit(true);
  emit(false);
  emit(true);
  gate.resolve();
  await h.tick(4000);
  assert.equal(h.storage.get(openKey), false);
  assert.equal(h.floating.children.length, 0);
  assert.deepEqual(await h.commands.get(cockpit.COMMAND_TOGGLE_HUD)!(), { open: true, mode: "native" });
});

test("a legacy idle session that moved to a different completed turn no longer reports an old failure", () => {
  const session = { id: "s1", status: "idle", turn_id: "next", updated_at: now, last_turn_reason: "completed" };
  const failure = { lastError: "旧回合失败", turnEnd: { turnId: "failed", publishedMs: now - 5000, receivedMs: now - 5000 } };
  const classify = (row: Row) => cockpit.classifyCockpitSessions({
    nowMs: now, rawSessions: [row], activityById: new Map([["s1", failure]]),
  });
  assert.deepEqual(classify(session).stalledOrError, []);
  assert.deepEqual(classify({ ...session, turn_id: "" }).stalledOrError, []);
  assert.equal(classify({ ...session, turn_id: "", last_turn_reason: "" }).stalledOrError.length, 1);
  assert.equal(classify({ ...session, turn_id: "", updated_at: now - 6000 }).stalledOrError.length, 1);
  assert.equal(classify({ ...session, turn_id: "failed", last_turn_reason: "" }).stalledOrError.length, 1);
  assert.equal(classify({ ...session, phase: "error" }).stalledOrError.length, 1);
});


test("manual pause is immediate, conflicts are never replayed and idle sessions can be released", async t => {
  const events = new EventTarget();
  hudEvents(t, events);
  const sessions: Row[] = [running];
  const sent: Row[] = [];
  let revision = "r1";
  let items: Row[] = [];
  const h = await mount(t, { main: true, sessions, request(method, id, params) {
    if (method === "automation.holds") return { revision, items };
    if (method !== "automation.hold.set") return;
    sent.push(params);
    if (revision === "r1") {
      revision = "r2";
      throw Object.assign(new Error("state changed"), { status: 409 });
    }
    assert.equal(id, "s1");
    assert.equal(params.expectedRevision, revision);
    items = params.held ? [{ id, until: new Date(now + 3600_000).toISOString() }] : [];
    revision = params.held ? "r3" : "r4";
    return { revision, items };
  }});
  const press = async (label: string) => {
    const button = h.root.querySelectorAll("button").find(el => el.textContent === label);
    assert.ok(button, label);
    button.click();
    await h.tick(5);
  };
  await press("暂停 1h");
  assert.equal(sent.length, 1, "a conflict must not cause an automatic replay");
  await press("暂停 1h");
  assert.equal(sent.length, 2);
  sessions.length = 0;
  events.dispatchEvent(new Event("blur"));
  events.dispatchEvent(new Event("focus"));
  await h.tick(500);
  assert.equal(h.root.querySelector(".ekdp-ck-card"), null);
  assert.ok(h.root.querySelector(".ekdp-ck-holds"));
  await press("提前恢复"); await press("取消");
  assert.equal(sent.length, 2);
  await press("提前恢复"); await press("确认恢复");
  assert.deepEqual(sent.map(row => [row.expectedRevision, row.held]), [["r1", true], ["r2", true], ["r3", false]]);
  assert.equal(h.root.querySelector(".ekdp-ck-holds"), null);
});

test("rapid focus after an offline return preserves the original approval baseline", async t => {
  const events = new EventTarget();
  hudEvents(t, events);
  let offline = false;
  const sessions: Row[] = [running];
  const h = await mount(t, { main: true, sessions, request(method) {
    if (method === "sessions.list" && offline) throw new Error("failed to fetch");
  }});
  const back = async () => {
    events.dispatchEvent(new Event("blur"));
    events.dispatchEvent(new Event("focus"));
    await h.tick(100);
  };
  assert.equal(h.root.querySelector(".ekdp-ck-away"), null);
  sessions.push(waiting);
  offline = true;
  await back();
  assert.equal(h.root.querySelector(".ekdp-ck-away"), null);
  offline = false;
  await back();
  assert.equal(h.root.querySelectorAll(".ekdp-ck-away-row").length, 1);
  h.root.querySelector(".ekdp-ck-away")!.querySelector(".ekdp-ck-icon-btn")!.click();
  assert.equal(h.root.querySelector(".ekdp-ck-away"), null);
});

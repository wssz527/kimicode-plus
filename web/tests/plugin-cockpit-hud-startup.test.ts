import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";
import { FakeDocument, type FakeElement } from "./helpers/fake-dom.js";

type Row = Record<string, unknown>;
type Size = { height: number; width: number; collapsed: boolean };
const plugin = (path: string) => new URL("../../../../plugins/" + path, import.meta.url);
const cockpit = await import(plugin("cockpit/renderer.js").href) as {
  activate(ctx: unknown): Promise<{ dispose(): void }>;
  STORAGE_HUD_COLLAPSED: string;
};

const NOW = 1_800_000_000_000;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

class TestDocument extends FakeDocument {
  visibilityState = "visible";
  contentHeight = 80;
  measureCount = 0;
  candidates = 0;
  runningCandidates = 0;
  approvalCandidates = 0;
  createElement(tag: string) {
    const node = super.createElement(tag);
    const attr = node.setAttribute.bind(node);
    node.setAttribute = (name: string, value: string) => {
      if (name === "data-ekdp-approval-id") this.approvalCandidates++;
      if (name === "data-ekdp-session-id") {
        this.candidates++;
        if (value.startsWith("run-")) this.runningCandidates++;
      }
      attr(name, value);
    };
    Object.defineProperty(node, "offsetHeight", {
      get: () => {
        if (!node.classList.contains("ekdp-ck-hud-content")) return 0;
        this.measureCount += 1;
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

function textOf(node: FakeElement | null | undefined): string {
  return node ? [node.textContent, ...node.children.map(textOf)].join(" ") : "";
}

test("first HUD visibility refresh fires immediately (<300ms) and only once across mount/visibility", async (t: TestContext) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: NOW });
  const doc = new TestDocument();
  const panel = doc.createElement("div");
  const floating = doc.createElement("div");
  doc.body.append(panel, floating);
  let listCalls = 0;
  const handle = await cockpit.activate({
    plugin: { id: "kimicode-plus.cockpit", surface: "hud" },
    host: { features: ["hud.compact", "hud.geometry"] },
    storage: { async get() { return undefined; }, async set() {} },
    core: {
      async request(method: string) {
        if (method === "sessions.list") { listCalls += 1; return { items: [] }; }
        return {};
      },
    },
    rightPanel: { mount({ render }: { render(node: FakeElement): () => void }) { return { dispose: render(panel) }; } },
    ui: {
      async resizeHud(height: number, options: Row) { return { height, ...options }; },
      async setAlwaysOnTop(v: boolean) { return v; },
      mount(_slot: string, render: (node: FakeElement) => () => void) { return { dispose: render(floating) }; },
    },
  });
  t.after(() => handle.dispose());
  await setImmediate();
  await setImmediate();
  assert.equal(listCalls, 1, "first refresh must start before 300ms debounce and run only once");
  t.mock.timers.tick(350);
  await setImmediate();
  assert.equal(listCalls, 1, "300ms tail schedule must not duplicate the initial refresh");
});

test("delayed getAlwaysOnTop and slow snapshot do not block sessions.list startup or HUD resize after collapsed pref resolves", async (t: TestContext) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: NOW });
  const doc = new TestDocument();
  const panel = doc.createElement("div");
  const floating = doc.createElement("div");
  doc.body.append(panel, floating);
  const pinDeferred = deferred<boolean>();
  const guardDeferred = deferred<unknown>();
  let listCalls = 0;
  const sizes: Size[] = [];
  const activating = cockpit.activate({
    plugin: { id: "kimicode-plus.cockpit", surface: "hud" },
    host: { features: ["hud.compact", "hud.geometry"] },
    storage: {
      async get(key: string) {
        if (key === cockpit.STORAGE_HUD_COLLAPSED) return true;
        if (key === "cockpit.hudGuardAlerts") return guardDeferred.promise;
        return undefined;
      },
      async set() {},
    },
    core: {
      async request(method: string) {
        if (method === "sessions.list") { listCalls += 1; return { items: [{ id: "s1", status: "running", phase: "running", busy: true, main_turn_active: true }] }; }
        if (method === "sessions.view") return { session: { id: "s1", status: "running", phase: "running", busy: true, main_turn_active: true } };
        return {};
      },
    },
    rightPanel: { mount({ render }: { render(node: FakeElement): () => void }) { return { dispose: render(panel) }; } },
    ui: {
      async resizeHud(height: number, options: Omit<Size, "height">) {
        const size = { height, ...options };
        sizes.push(size);
        return size;
      },
      getAlwaysOnTop: () => pinDeferred.promise,
      async setAlwaysOnTop(v: boolean) { return v; },
      mount(_slot: string, render: (node: FakeElement) => () => void) { return { dispose: render(floating) }; },
    },
  });
  await setImmediate();
  await setImmediate();
  await setImmediate();
  assert.ok(listCalls >= 1, "sessions.list must start in parallel without waiting for slow guard snapshot or getAlwaysOnTop");
  assert.ok(sizes.length >= 1, "collapsed pref resolved must allow immediate resize without waiting for getAlwaysOnTop");

  pinDeferred.resolve(false);
  guardDeferred.resolve(undefined);
  const handle = await activating;
  t.after(() => handle.dispose());
});

test("jumpToSession aborts previous in-flight open when user clicks a different target quickly, and reports accurate unavailable message", async (t: TestContext) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: NOW });
  const doc = new TestDocument();
  const panel = doc.createElement("div");
  const floating = doc.createElement("div");
  doc.body.append(panel, floating);
  const openCalls: Array<{ id: string; signal?: AbortSignal }> = [];
  const firstOpen = deferred<void>();
  const sessions = [
    { id: "s1", title: "对话一", status: "running", phase: "running", busy: true, main_turn_active: true, updated_at: NOW - 1000 },
    { id: "s2", title: "对话二", status: "running", phase: "running", busy: true, main_turn_active: true, updated_at: NOW - 2000 },
  ];
  const handle = await cockpit.activate({
    plugin: { id: "kimicode-plus.cockpit", surface: "hud" },
    host: { features: ["hud.compact", "hud.geometry"] },
    storage: { async get() { return undefined; }, async set() {} },
    sessions: {
      async open(id: string, opts?: { signal?: AbortSignal }) {
        openCalls.push({ id, signal: opts?.signal });
        if (id === "s1") return firstOpen.promise;
        if (id === "s2") {
          const err = new Error("unavailable") as Error & { code?: string };
          err.code = "PLUGIN_SESSION_UNAVAILABLE";
          throw err;
        }
      },
    },
    core: {
      async request(method: string, params: Row = {}) {
        if (method === "sessions.list") return { items: sessions };
        if (method === "sessions.view") return { session: sessions.find(s => s.id === params.id) };
        return {};
      },
    },
    rightPanel: { mount({ render }: { render(node: FakeElement): () => void }) { return { dispose: render(panel) }; } },
    ui: {
      async resizeHud(height: number, options: Row) { return { height, ...options }; },
      async setAlwaysOnTop(v: boolean) { return v; },
      mount(_slot: string, render: (node: FakeElement) => () => void) { return { dispose: render(floating) }; },
    },
  });
  t.after(() => handle.dispose());
  await setImmediate();
  await setImmediate();
  t.mock.timers.tick(350);
  await setImmediate();
  await setImmediate();

  const row1 = panel.querySelector('.ekdp-ck-hud-item[data-ekdp-session-id="s1"]')!;
  const row2 = panel.querySelector('.ekdp-ck-hud-item[data-ekdp-session-id="s2"]')!;
  row1.click();
  await setImmediate();
  row2.click();
  await setImmediate();

  assert.equal(openCalls.length, 2);
  assert.equal(openCalls[0].signal?.aborted, true, "second target click must abort previous in-flight open");
  assert.doesNotMatch(textOf(panel), /已定位目标会话/);
  assert.match(textOf(panel), /无法自动跳转|手动选择/);

  // Late rejection from aborted first open must not flash an error
  firstOpen.reject(Object.assign(new Error("aborted"), { code: "PLUGIN_ABORTED" }));
  await setImmediate();
  assert.doesNotMatch(textOf(panel), /打开对话失败/);
});

test("collapsed HUD invalidates detached list cache when content changes and cleans up on dispose", async (t: TestContext) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: NOW });
  const doc = new TestDocument();
  const panel = doc.createElement("div");
  const floating = doc.createElement("div");
  doc.body.append(panel, floating);
  let sessions: Row[] = [
    { id: "s-old", title: "旧对话标题", status: "running", phase: "running", busy: true, main_turn_active: true, updated_at: NOW - 1000 },
  ];
  const listeners = new Map<string, (event: Row) => void>();
  const handle = await cockpit.activate({
    plugin: { id: "kimicode-plus.cockpit", surface: "hud" },
    host: { features: ["hud.compact", "hud.geometry"] },
    storage: { async get() { return undefined; }, async set() {} },
    events: {
      on(name: string, cb: (event: Row) => void) {
        listeners.set(name, cb);
        return { dispose() { listeners.delete(name); } };
      },
    },
    core: {
      async request(method: string, params: Row = {}) {
        if (method === "sessions.list") return { items: sessions };
        if (method === "sessions.view") return { session: sessions.find(s => s.id === params.id) };
        return {};
      },
    },
    rightPanel: { mount({ render }: { render(node: FakeElement): () => void }) { return { dispose: render(panel) }; } },
    ui: {
      async resizeHud(height: number, options: Row) { return { height, ...options }; },
      async setAlwaysOnTop(v: boolean) { return v; },
      mount(_slot: string, render: (node: FakeElement) => () => void) { return { dispose: render(floating) }; },
    },
  });
  await setImmediate();
  await setImmediate();
  assert.match(textOf(panel), /旧对话标题/);

  // Collapse HUD -> body detaches
  panel.querySelector('[data-ekdp-hud-action="toggle-collapse"]')!.click();
  await setImmediate();
  assert.equal(panel.querySelector(".ekdp-ck-hud-body"), null);

  // Content changes while collapsed
  sessions = [
    { id: "s-new", title: "新对话标题", status: "running", phase: "running", busy: true, main_turn_active: true, updated_at: NOW + 1000 },
  ];
  listeners.get("activity")?.({ type: "turn.started", session_id: "s-new", payload: { at: NOW + 1000 } });
  t.mock.timers.tick(350);
  await setImmediate();
  await setImmediate();

  // Re-expand -> must show NEW session, not stale detached cache
  panel.querySelector('[data-ekdp-hud-filter="running"]')!.click();
  await setImmediate();
  await setImmediate();
  assert.match(textOf(panel), /新对话标题/);
  assert.doesNotMatch(textOf(panel), /旧对话标题/);

  handle.dispose();
  assert.equal(listeners.size, 0, "dispose must unsubscribe all listeners");
});

test("P1-01 approval mutating to question with same ID while collapsed never reuses stale approve button or sends old decision", async (t: TestContext) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: NOW });
  const doc = new TestDocument();
  const panel = doc.createElement("div");
  const floating = doc.createElement("div");
  doc.body.append(panel, floating);
  let isQuestion = false;
  const approved: unknown[] = [];
  const handle = await cockpit.activate({
    plugin: { id: "kimicode-plus.cockpit", surface: "hud" },
    host: { features: ["hud.compact", "hud.geometry"] },
    storage: { async get() { return undefined; }, async set() {} },
    core: {
      async request(method: string, params: Row = {}) {
        if (method === "sessions.approve") approved.push(params);
        if (method === "sessions.list") return { items: [{ id: "s1", title: isQuestion ? "新标题" : "旧标题", status: "waiting_approval", phase: "awaiting_approval", pending_interaction: "a1", updated_at: NOW - 1000 }] };
        if (method === "sessions.view") {
          return {
            session: { id: "s1", title: isQuestion ? "新标题" : "旧标题", status: "waiting_approval", phase: "awaiting_approval", updated_at: NOW - 1000 },
            approvals: [isQuestion
              ? { id: "a1", toolName: "Ask", kind: "question", questions: [{ question: "请回复" }] }
              : { id: "a1", toolName: "Shell", kind: "approval", detail: "旧命令" }],
          };
        }
        return {};
      },
    },
    rightPanel: { mount({ render }: { render(node: FakeElement): () => void }) { return { dispose: render(panel) }; } },
    ui: {
      async resizeHud(height: number, options: Row) { return { height, ...options }; },
      async setAlwaysOnTop(v: boolean) { return v; },
      mount(_slot: string, render: (node: FakeElement) => () => void) { return { dispose: render(floating) }; },
    },
  });
  t.after(() => handle.dispose());
  await setImmediate();
  await setImmediate();
  t.mock.timers.tick(50);
  await setImmediate();
  assert.match(textOf(panel), /批准/);

  const priorButton = panel.querySelector(".is-approve");
  assert.ok(priorButton);
  // Collapse, mutate same interaction ID from approval -> question, refresh WHILE collapsed, then expand!
  panel.querySelector('[data-ekdp-hud-action="toggle-collapse"]')!.click();
  await setImmediate();
  isQuestion = true;
  t.mock.timers.tick(61_000);
  await setImmediate();
  await setImmediate();
  panel.querySelector('[data-ekdp-hud-action="toggle-collapse"]')!.click();
  await setImmediate();
  assert.doesNotMatch(textOf(panel), /批准/, "re-expanding after same-ID approval->question must not reuse stale approve button");
  assert.match(textOf(panel), /等待回复/);
  priorButton.click();
  await setImmediate();
  assert.equal(approved.length, 0);
});

test("P1-15 slow session view does not block ready sessions from appearing on first HUD screen", async (t: TestContext) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: NOW });
  const doc = new TestDocument();
  const panel = doc.createElement("div");
  const floating = doc.createElement("div");
  doc.body.append(panel, floating);
  const slowView = deferred<unknown>();
  const handle = await cockpit.activate({
    plugin: { id: "kimicode-plus.cockpit", surface: "hud" },
    host: { features: ["hud.compact", "hud.geometry"] },
    storage: { async get() { return undefined; }, async set() {} },
    core: {
      async request(method: string, params: Row = {}) {
        if (method === "sessions.list") return {
          items: [
            { id: "s-fast", title: "已就绪对话", status: "running", phase: "running", busy: true, main_turn_active: true, updated_at: NOW - 1000 },
            { id: "s-slow", title: "慢响应对话", status: "running", phase: "running", busy: true, main_turn_active: true, updated_at: NOW - 2000 },
          ],
        };
        if (method === "sessions.view") {
          if (params.id === "s-slow") return slowView.promise;
          return { session: { id: "s-fast", title: "已就绪对话", model: "detail-only-model", status: "running", phase: "running", updated_at: NOW - 1000 }, tasks: [] };
        }
        return { tasks: [] };
      },
    },
    rightPanel: { mount({ render }: { render(node: FakeElement): () => void }) { return { dispose: render(panel) }; } },
    ui: {
      async resizeHud(height: number, options: Row) { return { height, ...options }; },
      async setAlwaysOnTop(v: boolean) { return v; },
      mount(_slot: string, render: (node: FakeElement) => () => void) { return { dispose: render(floating) }; },
    },
  });
  t.after(() => handle.dispose());
  await setImmediate();
  await setImmediate();
  await setImmediate();
  assert.match(textOf(panel), /detail-only-model/);
  assert.match(textOf(panel), /已就绪对话/, "ready session must appear before slow session finishes");
  assert.doesNotMatch(textOf(panel), /正在读取所有对话状态/);
  slowView.resolve({ session: { id: "s-slow", title: "慢响应对话", status: "running", phase: "running", updated_at: NOW - 2000 }, tasks: [] });
  await setImmediate();
  await setImmediate();
});

test("P2-04 duplicate visibility callback during in-flight initial refresh does not trigger extra list call", async (t: TestContext) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: NOW });
  const doc = new TestDocument();
  const panel = doc.createElement("div");
  const floating = doc.createElement("div");
  doc.body.append(panel, floating);
  let listCalls = 0;
  const firstList = deferred<unknown>();
  const visListeners: Array<() => void> = [];
  const origAdd = doc.addEventListener.bind(doc);
  doc.addEventListener = (type: string, cb: Parameters<FakeDocument["addEventListener"]>[1]) => {
    if (type === "visibilitychange") visListeners.push(() => cb({ type: "visibilitychange" } as never));
    origAdd(type, cb);
  };
  const handle = await cockpit.activate({
    plugin: { id: "kimicode-plus.cockpit", surface: "hud" },
    host: { features: ["hud.compact", "hud.geometry"] },
    storage: { async get() { return undefined; }, async set() {} },
    core: {
      async request(method: string) {
        if (method === "sessions.list") {
          listCalls += 1;
          return listCalls === 1 ? firstList.promise : { items: [] };
        }
        return {};
      },
    },
    rightPanel: { mount({ render }: { render(node: FakeElement): () => void }) { return { dispose: render(panel) }; } },
    ui: {
      async resizeHud(height: number, options: Row) { return { height, ...options }; },
      async setAlwaysOnTop(v: boolean) { return v; },
      mount(_slot: string, render: (node: FakeElement) => () => void) { return { dispose: render(floating) }; },
    },
  });
  t.after(() => handle.dispose());
  for (const fn of visListeners) fn();
  t.mock.timers.tick(350);
  firstList.resolve({ items: [] });
  await setImmediate();
  await setImmediate();
  await setImmediate();
  assert.equal(listCalls, 1, "duplicate visibility event while initial refresh is in-flight must not queue a second refresh");
});

test("P2-05 rapid A -> B -> A click cancels B and starts fresh A even before old A settles", async (t: TestContext) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: NOW });
  const doc = new TestDocument();
  const panel = doc.createElement("div");
  const floating = doc.createElement("div");
  doc.body.append(panel, floating);
  const opens: Array<{ id: string; signal?: AbortSignal }> = [];
  const pA1 = deferred<void>();
  const pB = deferred<void>();
  const pA2 = deferred<void>();
  let aCount = 0;
  const sessions = [
    { id: "sA", title: "对话A", status: "running", phase: "running", busy: true, main_turn_active: true, updated_at: NOW - 1000 },
    { id: "sB", title: "对话B", status: "running", phase: "running", busy: true, main_turn_active: true, updated_at: NOW - 2000 },
  ];
  const handle = await cockpit.activate({
    plugin: { id: "kimicode-plus.cockpit", surface: "hud" },
    host: { features: ["hud.compact", "hud.geometry"] },
    storage: { async get() { return undefined; }, async set() {} },
    sessions: {
      async open(id: string, opts?: { signal?: AbortSignal }) {
        opens.push({ id, signal: opts?.signal });
        if (id === "sA") {
          aCount += 1;
          return aCount === 1 ? pA1.promise : pA2.promise;
        }
        return pB.promise;
      },
    },
    core: {
      async request(method: string, params: Row = {}) {
        if (method === "sessions.list") return { items: sessions };
        if (method === "sessions.view") return { session: sessions.find(s => s.id === params.id) };
        return {};
      },
    },
    rightPanel: { mount({ render }: { render(node: FakeElement): () => void }) { return { dispose: render(panel) }; } },
    ui: {
      async resizeHud(height: number, options: Row) { return { height, ...options }; },
      async setAlwaysOnTop(v: boolean) { return v; },
      mount(_slot: string, render: (node: FakeElement) => () => void) { return { dispose: render(floating) }; },
    },
  });
  t.after(() => handle.dispose());
  await setImmediate();
  await setImmediate();
  const rowA = panel.querySelector('.ekdp-ck-hud-item[data-ekdp-session-id="sA"]')!;
  const rowB = panel.querySelector('.ekdp-ck-hud-item[data-ekdp-session-id="sB"]')!;
  rowA.click();
  await setImmediate();
  rowB.click();
  await setImmediate();
  rowA.click();
  await setImmediate();

  assert.equal(opens.length, 3, "A -> B -> A must invoke open for final A even while first A has not settled");
  assert.equal(opens[0].signal?.aborted, true);
  assert.equal(opens[1].signal?.aborted, true);
  assert.equal(opens[2].signal?.aborted, false);
  rowA.click();
  assert.equal(opens.length, 3);
  pA1.resolve();
  pB.resolve();
  await setImmediate();
  rowA.click();
  assert.equal(opens.length, 3, "old finally cannot release the current A");
  pA2.resolve();
  await setImmediate();
});

test("P1-16 and P2-03 late empty Guard snapshot clears a visible row after list failure and error banner invalidates height cache", async (t: TestContext) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: NOW });
  const doc = new TestDocument();
  const panel = doc.createElement("div");
  const floating = doc.createElement("div");
  doc.body.append(panel, floating);
  const delayedSnap = deferred<unknown>();
  const storage = new Map<string, unknown>();
  let failList = false;
  let delayed = false;
  const resizeHeights: number[] = [];
  const handle = await cockpit.activate({
    plugin: { id: "kimicode-plus.cockpit", surface: "hud" },
    host: { features: ["hud.compact", "hud.geometry"] },
    storage: {
      async get(key: string) {
        if (key === "cockpit.hudGuardAlerts") return delayed ? delayedSnap.promise : {
          version: 2, updatedAt: NOW, alerts: [{ id: "legacy", sessionId: "s1", kind: "TOOL_LOOP", summary: "旧提醒" }],
        };
        return storage.get(key);
      },
      async set(key: string, v: unknown) { storage.set(key, v); },
    },
    core: {
      async request(method: string) {
        if (method === "sessions.list") {
          if (failList) throw new Error("list down");
          return { items: [{ id: "s1", title: "会话1", status: "running", phase: "running", busy: true, main_turn_active: true, updated_at: NOW }] };
        }
        if (method === "sessions.view") return { session: { id: "s1", title: "会话1", status: "running", phase: "running", updated_at: NOW }, tasks: [] };
        return { tasks: [] };
      },
    },
    rightPanel: { mount({ render }: { render(node: FakeElement): () => void }) { return { dispose: render(panel) }; } },
    ui: {
      async resizeHud(height: number, options: Row) {
        resizeHeights.push(height);
        return { height, ...options };
      },
      async setAlwaysOnTop(v: boolean) { return v; },
      mount(_slot: string, render: (node: FakeElement) => () => void) { return { dispose: render(floating) }; },
    },
  });
  t.after(() => handle.dispose());
  await setImmediate();
  await setImmediate();

  assert.ok(panel.querySelector(".ekdp-ck-hud-item.is-stalled"));
  delayed = true;
  failList = true;
  t.mock.timers.tick(61_000);
  await setImmediate();
  assert.ok(panel.querySelector(".ekdp-ck-hud-item.is-stalled"));
  assert.match(textOf(panel), /list down/);
  delayedSnap.resolve({ version: 2, updatedAt: NOW + 50, dropped: 0, alerts: [] });
  await setImmediate();
  await setImmediate();

  assert.equal(panel.querySelector(".ekdp-ck-hud-item.is-stalled"), null);
  assert.match(textOf(panel), /list down/);
  // P2-03: recover list, measure at 100, collapse, introduce error, re-expand -> must NOT reuse cached height 142
  failList = false;
  doc.contentHeight = 100;
  t.mock.timers.tick(61_000);
  await setImmediate();
  await setImmediate();
  panel.querySelector('[data-ekdp-hud-action="toggle-collapse"]')!.click();
  await setImmediate();
  failList = true;
  doc.contentHeight = 160;
  t.mock.timers.tick(61_000);
  await setImmediate();
  await setImmediate();
  resizeHeights.length = 0;
  panel.querySelector('[data-ekdp-hud-action="toggle-collapse"]')!.click();
  await setImmediate();
  await setImmediate();
  assert.ok(resizeHeights.length > 0 && resizeHeights[0]! >= 200, `expected first expanded resize to reflect new error banner height (>=200), got ${JSON.stringify(resizeHeights)}`);
});

interface Probe {
  main?: boolean;
  request(method: string, params: Row): unknown;
  read?(key: string): unknown;
  height?: number;
  resize?(size: Size): unknown;
}
async function probeHud(t: TestContext, options: Probe) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: NOW });
  const doc = new TestDocument();
  doc.contentHeight = options.height ?? 100;
  const root = doc.createElement("div");
  doc.body.append(root);
  const decisions: Row[] = [];
  const sizes: Size[] = [];
  let activity!: (event: Row) => void;
  const pending = cockpit.activate({
    plugin: { id: "kimicode-plus.cockpit", surface: options.main ? "main" : "hud" },
    host: { features: ["hud.compact", "hud.geometry"] },
    storage: { async get(key: string) { return options.read?.(key) ?? (key === "pollSeconds" ? 60 : undefined); }, async set() {} },
    events: { on(type: string, cb: (event: Row) => void) { if (type === "activity") activity = cb; return { dispose() {} }; } },
    core: { async request(method: string, params: Row = {}) {
      if (method === "sessions.approve") decisions.push(params);
      return options.request(method, params) ?? {};
    } },
    rightPanel: { mount({ render }: { render(node: FakeElement): () => void }) { return { dispose: render(root) }; } },
    ui: {
      async resizeHud(height: number, args: Omit<Size, "height">) {
        const size = { height, ...args };
        sizes.push(size);
        return options.resize?.(size) ?? size;
      },
      async setAlwaysOnTop(v: boolean) { return v; },
    },
  });
  t.after(async () => { (await pending).dispose(); });
  const tick = async (ms = 0) => { t.mock.timers.tick(ms); await setImmediate(); await setImmediate(); };
  const visible = (v: boolean) => {
    doc.visibilityState = v ? "visible" : "hidden";
    doc.dispatchEvent({ type: "visibilitychange", preventDefault() {}, stopPropagation() {} });
  };
  const toggle = () => root.querySelector('[data-ekdp-hud-action="toggle-collapse"]')!.click();
  await tick();
  return { root, doc, sizes, decisions, tick, visible, toggle, pending, activity,
    emit: (type: string, payload: Row) => activity({ type, payload, session_id: "s" }) };
}
const waiting = { id: "s", phase: "awaiting_approval", pending_interaction: "a", updated_at: NOW - 1000 };
const approval = { id: "a", kind: "approval", toolName: "synthetic-tool", detail: "仅详情可见" };
const active = { id: "s", title: "合成运行", phase: "running", updated_at: NOW - 1000 };
const snap = { version: 2, updatedAt: NOW, alerts: [{ id: "test", sessionId: "s", kind: "TASK_STALLED", taskId: "synthetic", summary: "合成提醒" }] };

for (const mode of ["equal", "missing", "no-view-pending", "none", "turn-change"]) {
  test("A01 live submission gate rejects cached approval when only list changes: " + mode, async t => {
    const view = deferred<Row>();
    let changed = false;
    const initial = { ...waiting, turn_id: "first", updated_at: mode === "missing" ? undefined : waiting.updated_at };
    const current = mode === "turn-change" ? { ...initial, turn_id: "second" }
      : { ...initial, pending_interaction: mode === "none" ? "none" : "question",
        updated_at: mode === "no-view-pending" ? NOW : initial.updated_at };
    const h = await probeHud(t, { request(method) {
      if (method === "sessions.list") return { items: [changed ? current : initial] };
      if (method === "sessions.view") return changed ? view.promise : {
        session: mode === "no-view-pending" ? { ...initial, pending_interaction: undefined } : initial, approvals: [approval],
      };
      return { tasks: [] };
    } });
    const stale = h.root.querySelector(".is-approve");
    assert.ok(stale);
    changed = true;
    await h.tick(61000);
    stale.click();
    await h.tick();
    assert.equal(h.decisions.length, 0);
    assert.equal(h.root.querySelector(".is-approve"), null);
    view.resolve({ session: current, approvals: [] });
    await h.tick();
  });
}

test("A01 cold pending hint cannot authorize an action; matching detail permits exactly one real SDK request", async t => {
  const view = deferred<Row>();
  const session = { ...waiting, pending_interaction: "approval" };
  const h = await probeHud(t, {
    read(key) { if (key === "cockpit.hudGuardAlerts") return snap; },
    request(method) {
      if (method === "sessions.list") return { items: [session] };
      if (method === "sessions.view") return view.promise;
      return { tasks: [] };
    },
  });
  h.emit("interaction.pending", { interactionId: "a", kind: "approval", at: NOW - 6000 });
  h.visible(true);
  await h.tick();
  assert.ok(h.root.querySelector(".is-approval"));
  assert.equal(h.root.querySelector(".is-approve"), null);
  view.resolve({ session, approvals: [approval] });
  await h.tick();
  const button = h.root.querySelector(".is-approve");
  assert.ok(button);
  button.click();
  await h.tick();
  assert.equal(h.decisions.length, 1);
  assert.equal(h.decisions[0].interactionId, "a");
});

test("A01 error list wins over stale waiting view plus an unrelated pending hint", async t => {
  const h = await probeHud(t, { request(method) {
    if (method === "sessions.list") return { items: [{ id: "s", phase: "error", pending_interaction: "none", updated_at: NOW }] };
    if (method === "sessions.view") return { session: { ...waiting, updated_at: NOW - 60000 }, approvals: [approval] };
    return { tasks: [] };
  } });
  h.emit("interaction.pending", { interactionId: "other", at: NOW - 5000 });
  h.visible(true);
  await h.tick();
  assert.ok(h.root.querySelector(".is-stalled"));
  assert.equal(h.root.querySelector(".is-approve"), null);
});

test("A13 confirmed approval expands and delayed Guard publishes before sibling view or own tasks finish", async t => {
  const list = deferred<Row>(), slow = deferred<Row>(), tasks = deferred<Row>(), guard = deferred<Row>();
  const h = await probeHud(t, {
    read(k) {
      if (k === "hudAutoShow" || k === cockpit.STORAGE_HUD_COLLAPSED) return true;
      if (k === "cockpit.hudGuardAlerts") return guard.promise;
      return undefined;
    },
    request(method, params) {
      if (method === "sessions.list") return list.promise;
      if (method === "sessions.view") return params.id === "slow" ? slow.promise : { session: waiting, approvals: [approval] };
      if (method === "tasks.list") return tasks.promise;
      return {};
    },
  });
  assert.equal(h.root.querySelector(".ekdp-ck-hud-content"), null);
  list.resolve({ items: [waiting, { ...active, id: "slow" }] });
  await h.tick();
  assert.ok(h.root.querySelector(".is-approve"));
  assert.match(textOf(h.root), /仅详情可见/);
  assert.equal(h.root.querySelector(".is-stalled"), null);
  guard.resolve(snap);
  await h.tick();
  assert.ok(h.root.querySelector(".ekdp-ck-hud-item.is-stalled"));
  tasks.resolve({ tasks: [] });
  await h.tick(5300);
  assert.ok(h.root.querySelector(".is-approve"));
  slow.resolve({ session: { ...active, id: "slow" } });
  await h.tick();
});

test("P1-16 late auto show setting expands a ready approval before a new poll", async t => {
  const setting = deferred<boolean>();
  const h = await probeHud(t, {
    read(k) { return k === "hudAutoShow" ? setting.promise : k === cockpit.STORAGE_HUD_COLLAPSED ? true : undefined; },
    request(method) {
      if (method === "sessions.list") return { items: [waiting] };
      if (method === "sessions.view") return { session: waiting, approvals: [approval] };
      return { tasks: [] };
    },
  });
  assert.equal(h.root.querySelector(".ekdp-ck-hud-content"), null);
  setting.resolve(true);
  await h.pending;
  await h.tick();
  assert.ok(h.root.querySelector(".is-approve"));
});

for (const mode of ["pending", "visibility"]) {
  test("P2-04 real forced refresh during initial list queues one tail: " + mode, async t => {
    const first = deferred<Row>();
    let calls = 0;
    const h = await probeHud(t, { request(method) {
      if (method === "sessions.list") return ++calls === 1 ? first.promise : { items: [] };
      return {};
    } });
    if (mode === "pending") {
      for (let i = 0; i < 10; i++) h.emit("interaction.pending", { at: NOW, interactionId: "a" });
    } else { h.visible(false); h.visible(true); }
    await h.tick(351);
    assert.equal(calls, 1);
    first.resolve({ items: [] });
    await h.tick();
    assert.equal(calls, 2);
  });
}

test("B01 only model changes while detached, first expansion already has the replacement", async t => {
  let model = "Model_A";
  const h = await probeHud(t, { request(method) {
    if (method === "sessions.list") return { items: [{ ...active, model }] };
    if (method === "sessions.view") return { session: { ...active, model } };
    return { tasks: [] };
  } });
  assert.match(textOf(h.root), /Model_A/);
  h.toggle();
  model = "Model_B";
  await h.tick(61000);
  h.toggle();
  assert.match(textOf(h.root), /Model_B/);
  assert.doesNotMatch(textOf(h.root), /Model_A/);
});

test("B08 equal-length banner wrapping invalidates first expansion height", async t => {
  let message = "";
  const h = await probeHud(t, { request(method) {
    if (method === "sessions.list") {
      if (message) throw new Error(message);
      return { items: [active] };
    }
    if (method === "sessions.view") return { session: active };
    return { tasks: [] };
  } });
  message = "i".repeat(50);
  h.doc.contentHeight = 125;
  await h.tick(61000);
  await h.tick(100);
  assert.equal(h.sizes.at(-1)?.height, 167);
  h.toggle();
  message = "宽".repeat(50);
  h.doc.contentHeight = 160;
  await h.tick(61000);
  h.sizes.length = 0;
  h.toggle();
  await h.tick();
  assert.equal(h.sizes[0].height, 202);
});

test("B08 absent resize event plus echoing core and constrained viewport retries exactly once", async t => {
  const old = Object.getOwnPropertyDescriptor(globalThis, "window");
  const viewport = { innerWidth: 272, innerHeight: 80 };
  Object.defineProperty(globalThis, "window", { configurable: true, value: viewport });
  t.after(() => { if (old) Object.defineProperty(globalThis, "window", old); else Reflect.deleteProperty(globalThis, "window"); });
  const h = await probeHud(t, { request(method) {
    if (method === "sessions.list") return { items: [active] };
    if (method === "sessions.view") return { session: active };
    return { tasks: [] };
  }, resize(size) { viewport.innerWidth = size.width; return size; } });
  await h.tick(100);
  await h.tick(1000);
  assert.deepEqual(h.sizes.map(s => s.height), [142, 142]);
});

const nativeStart = { type: "turn.started", agent_id: "main", session_id: "s", turn_id: "T2" };
for (const timing of ["rendered", "pending-view", "same-id-pending"]) {
  test("R4 P1-01 native turn boundary invalidates decisions before debounce: " + timing, async t => {
    const list = { ...waiting, pending_interaction: "approval" };
    const view = { session: list, turns: [{ id: "T1" }], approvals: [approval] };
    const late = deferred<Row>();
    let requests = 0, views = 0, current = view;
    const h = await probeHud(t, { request(method) {
      if (method === "sessions.list") { requests++; return { items: [list] }; }
      if (method === "sessions.view") { views++; return timing === "pending-view" && views === 1 ? late.promise : current; }
      return { tasks: [] };
    } });
    assert.equal(views, 1);
    const old = h.root.querySelector(".is-approve");
    if (timing !== "pending-view") assert.ok(old);
    h.activity(nativeStart);
    if (timing === "same-id-pending") h.emit("interaction.pending", { interactionId: "a", kind: "approval" });
    if (old) old.click();
    late.resolve(view);
    await h.tick();
    assert.equal(requests, 1);
    assert.equal(h.decisions.length, 0);
    assert.equal(Boolean(h.root.querySelector(".is-approve")), false);
    await h.tick(351);
    assert.equal(Boolean(h.root.querySelector(".is-approve")), false, "a fresh request returning T1 is still stale");
    current = { ...view, turns: [{ id: "T2" }] };
    h.emit("turn.updated", {});
    await h.tick(351);
    const live = h.root.querySelector(".is-approve");
    assert.ok(live);
    live.click();
    assert.equal(h.decisions.length, 1);
  });
}

test("R4 P1-01 explicit legacy error denies approval, consistent pending double click sends once", async t => {
  let list: Row = { id: "s", updated_at: NOW, status: "error" };
  const decision = deferred<Row>();
  const h = await probeHud(t, { request(method) {
    if (method === "sessions.list") return { items: [list] };
    if (method === "sessions.view") return { session: { id: "s", updated_at: NOW }, approvals: [approval] };
    if (method === "sessions.approve") return decision.promise;
    return { tasks: [] };
  } });
  assert.equal(Boolean(h.root.querySelector(".is-approve")), false);
  list = { ...list, status: "waiting_approval", pending_interaction: "a" };
  h.emit("turn.updated", {});
  await h.tick(351);
  const button = h.root.querySelector(".is-approve");
  assert.ok(button);
  button.click(); button.click();
  assert.deepEqual(h.decisions.map(d => d.interactionId), ["a"]);
  decision.resolve({});
  await h.tick();
});

test("R4 P2-06 pagehide suppresses queued tail until exactly one pageshow refresh", async t => {
  const bus = new EventTarget();
  for (const key of ["addEventListener", "removeEventListener"] as const) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value: bus[key].bind(bus) });
    t.after(() => { if (original) Object.defineProperty(globalThis, key, original); else Reflect.deleteProperty(globalThis, key); });
  }
  const first = deferred<Row>();
  let calls = 0;
  const h = await probeHud(t, { request(method) {
    if (method === "sessions.list") return ++calls === 1 ? first.promise : { items: [] };
  } });
  h.emit("turn.updated", {});
  await h.tick(351);
  assert.equal(calls, 1);
  bus.dispatchEvent(new Event("pagehide"));
  first.resolve({ items: [] });
  await h.tick();
  assert.equal(calls, 1);
  await h.tick(61000);
  assert.equal(calls, 1);
  bus.dispatchEvent(new Event("pageshow"));
  await h.tick(351);
  assert.equal(calls, 2);
});

for (const result of ["failed", "older", "empty", "newer"]) {
  test("R4 P2-08 fresh list wins while detached and pending, detail " + result, async t => {
    const first = { ...active, title: "Title_A", model: "Model_A" };
    const next = { ...first, name: "Title_B", title: "", model: "Model_B", updated_at: NOW + 100 };
    const view = deferred<Row>();
    let changed = false;
    const h = await probeHud(t, { request(method) {
      if (method === "sessions.list") return { items: [changed ? next : first] };
      if (method === "sessions.view") return changed ? view.promise : { session: first };
      return { tasks: [] };
    } });
    const check = (letter: string) => {
      assert.match(textOf(h.root), new RegExp("Title_" + letter));
      assert.match(textOf(h.root), new RegExp("Model_" + letter));
    };
    check("A");
    h.toggle(); changed = true;
    await h.tick(61000);
    h.toggle();
    check("B");
    if (result === "failed") view.reject(new Error("synthetic failure"));
    else view.resolve({ session: result === "older" ? first : result === "empty" ? { id: "s" }
      : { ...next, title: "Title_C", model: "Model_C", updated_at: NOW + 500 } });
    await h.tick();
    check(result === "newer" ? "C" : "B");
  });
}

for (const main of [false, true]) {
  test("R4 P2-07 18 sessions reuse unchanged rows through 36 staggered responses " + (main ? "panel" : "HUD"), async t => {
    const sessions = [waiting, ...Array.from({ length: 17 }, (_, index) => ({ ...active, id: "run-" + index }))];
    const pending: Array<() => void> = [];
    let peak = 0, sequence = 0;
    const h = await probeHud(t, { main, request(method, params) {
      if (method === "sessions.list") return { items: sessions };
      if (method !== "sessions.view" && method !== "tasks.list") return {};
      const session = sessions.find(item => item.id === params.id)!;
      const result = method === "tasks.list" ? { tasks: [] } : {
        session, approvals: session.id === "s" ? [{ ...approval, detail: "合成详情-" + sequence }] : [],
      };
      if (sequence) return result;
      const step = deferred<Row>();
      pending.push(() => step.resolve(result));
      peak = Math.max(peak, pending.length);
      return step.promise;
    } });
    const canApprove = () => {
      const button = h.root.querySelector(".is-approve");
      return Boolean(button && !Reflect.get(button, "disabled"));
    };
    const rows = () => h.root.querySelectorAll(main ? ".ekdp-ck-card.is-running" : ".ekdp-ck-hud-item.is-running");
    assert.equal(rows().length, 17);
    const stable = rows()[0];
    assert.equal(canApprove(), false);
    h.doc.candidates = h.doc.runningCandidates = h.doc.approvalCandidates = 0;
    for (let i = 0; i < 36; i++) {
      const release = pending.shift();
      assert.ok(release, "missing response " + i);
      release();
      await h.tick();
      assert.ok(canApprove(), "approval published while tasks are pending");
      assert.match(textOf(h.root), /合成详情-0/);
      assert.ok(rows()[0] === stable);
      assert.equal(h.root.querySelector(".is-approve")!.listenerCount("click"), 1);
    }
    assert.equal(peak, 4);
    assert.equal(pending.length, 0);
    assert.equal(rows().length, 17);
    t.diagnostic("R4 " + (main ? "panel" : "HUD") + " candidates=" + h.doc.candidates + ", running=" + h.doc.runningCandidates + ", approvals=" + h.doc.approvalCandidates);
    assert.equal(h.doc.approvalCandidates, 1);
    assert.ok(h.doc.candidates < 60, "total candidates=" + h.doc.candidates);
    assert.ok(h.doc.runningCandidates < 35, "running candidates=" + h.doc.runningCandidates);
    sequence++;
    h.emit("turn.updated", {});
    await h.tick(351);
    assert.match(textOf(h.root), /合成详情-1/);
    assert.doesNotMatch(textOf(h.root), /合成详情-0/);
    assert.ok(canApprove());
    h.activity(nativeStart);
    assert.equal(canApprove(), false);
    assert.equal(h.decisions.length, 0);
  });
}

test("R4 P2-07 normal details coalesce until a frame, approval bypasses it and dispose cancels it", async t => {
  const views = new Map(["s", "one", "two", "three"].map(id => [id, deferred<Row>()]));
  const tasks = deferred<Row>();
  const h = await probeHud(t, { request(method, params) {
    if (method === "sessions.list") return { items: [waiting, ...["one", "two", "three"].map(id => ({ ...active, id }))] };
    if (method === "sessions.view") return views.get(String(params.id))!.promise;
    if (method === "tasks.list") return tasks.promise;
  } });
  const frames = new Map<number, () => void>();
  let seq = 0;
  for (const [key, value] of Object.entries({
    requestAnimationFrame: (cb: () => void) => { frames.set(++seq, cb); return seq; },
    cancelAnimationFrame: (id: number) => frames.delete(id),
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => { if (original) Object.defineProperty(globalThis, key, original); else Reflect.deleteProperty(globalThis, key); });
  }
  for (const id of ["one", "two"]) {
    views.get(id)!.resolve({ session: { ...active, id, model: "detail-" + id } });
    await h.tick();
    assert.equal(frames.size, 1);
    assert.doesNotMatch(textOf(h.root), /detail-/);
  }
  views.get("s")!.resolve({ session: waiting, approvals: [approval] });
  await h.tick();
  assert.ok(h.root.querySelector(".is-approve"));
  assert.match(textOf(h.root), /detail-one/);
  assert.match(textOf(h.root), /detail-two/);
  h.activity(nativeStart);
  assert.equal(Boolean(h.root.querySelector(".is-approve")), false);
  views.get("three")!.resolve({ session: { ...active, id: "three", model: "detail-three" } });
  await h.tick();
  assert.ok(frames.size >= 1);
  const stale = [...frames.values()];
  (await h.pending).dispose();
  assert.equal(frames.size, 0);
  const sizes = h.sizes.length;
  stale.forEach(run => run());
  tasks.resolve({ tasks: [] });
  await h.tick(500);
  assert.equal(h.sizes.length, sizes);
});

test("R4 P1-01 turn started while the list is pending cannot authorize its stale detail", async t => {
  const first = deferred<Row>();
  let calls = 0, views = 0;
  const h = await probeHud(t, { request(method) {
    if (method === "sessions.list") return ++calls === 1 ? first.promise : { items: [waiting] };
    if (method === "sessions.view") {
      views++;
      return { session: waiting, turns: [{ turn_id: "T2" }], approvals: [approval] };
    }
    return { tasks: [] };
  } });
  assert.equal(calls, 1);
  h.activity(nativeStart);
  first.resolve({ items: [waiting] });
  await h.tick();
  assert.equal(views, 0);
  assert.equal(Boolean(h.root.querySelector(".is-approve")), false);
  await h.tick(351);
  assert.equal(views, 1);
  assert.ok(h.root.querySelector(".is-approve"));
});

test("R4 P1-01 changed list turn requires new detail turn even when the interaction id matches", async t => {
  let turn = "first";
  let detailTurn = "first";
  const h = await probeHud(t, { request(method) {
    if (method === "sessions.list") return { items: [{ ...waiting, turn_id: turn }] };
    if (method === "sessions.view") return { session: waiting, turns: [{ turn_id: detailTurn }], approvals: [approval] };
    return { tasks: [] };
  } });
  assert.ok(h.root.querySelector(".is-approve"));
  turn = "second";
  for (const stale of ["first", ""]) {
    detailTurn = stale;
    h.emit("turn.updated", {});
    await h.tick(351);
    assert.equal(Boolean(h.root.querySelector(".is-approve")), false);
  }
  detailTurn = turn;
  h.emit("turn.updated", {});
  await h.tick(351);
  assert.ok(h.root.querySelector(".is-approve"));
});

test("R4 P1-01 detached T1 handler cannot submit even when T2 reuses the view object and id", async t => {
  const shared = { session: waiting, turns: [{ turn_id: "T1" }], approvals: [approval] };
  let reads = 0;
  const h = await probeHud(t, { request(method) {
    if (method === "sessions.list") return { items: [waiting] };
    if (method === "sessions.view") { reads++; return shared; }
    return { tasks: [] };
  } });
  const t1 = h.root.querySelector(".is-approve");
  assert.ok(t1);
  h.toggle();
  assert.equal(t1.isConnected, false);
  h.activity(nativeStart);
  shared.turns[0]!.turn_id = "T2";
  await h.tick(351);
  assert.equal(reads, 2);
  assert.equal(t1.isConnected, false);
  t1.click();
  assert.equal(h.decisions.length, 0);
  h.toggle();
  const t2 = h.root.querySelector(".is-approve");
  assert.ok(t2);
  t2.click();
  assert.equal(h.decisions.length, 1);
});

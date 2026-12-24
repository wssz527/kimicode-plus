import { createPluginRuntime } from "../src/plugin-runtime/runtime.js";
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";
import { FakeDocument, type FakeElement } from "./helpers/fake-dom.js";

type Row = Record<string, unknown>;
type CockpitModule = {
  activate(ctx: unknown): Promise<{ dispose(): void }>;
  COMMAND_RECEIVE_GUARD_ALERTS: string;
  COMMAND_RECEIVE_RELAY_SNAPSHOT: string;
};

const plugin = (path: string) => new URL("../../../../plugins/" + path, import.meta.url);
const cockpit = await import(plugin("cockpit/renderer.js").href) as CockpitModule;

const MIN = 60_000;
const BASE_NOW = 1_800_000_000_000;

class TestDocument extends FakeDocument {
  visibilityState = "visible";
  createElement(tag: string) {
    const node = super.createElement(tag);
    Object.defineProperty(node, "offsetHeight", {
      get: () => (node.classList.contains("ekdp-ck-hud-content") ? 120 : 0),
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

interface MountOpts {
  sessions?: Row[];
  tasks?: Row[];
  storage?: Map<string, unknown>;
  withCas?: boolean;
  failWriteKey?: string;
  casConflictOnce?: boolean;
  main?: boolean;
  native?: boolean;
}

const timersEnabled = new WeakSet<TestContext>();

async function mountCtx(t: TestContext, opts: MountOpts = {}) {
  if (!timersEnabled.has(t)) {
    t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: BASE_NOW });
    timersEnabled.add(t);
  }
  const doc = new TestDocument();
  const panel = doc.createElement("div");
  const floating = doc.createElement("div");
  doc.body.append(panel, floating);
  const storage = opts.storage ?? new Map<string, unknown>();
  if (!storage.has("pollSeconds")) storage.set("pollSeconds", 60);
  const commands = new Map<string, (args?: unknown) => unknown>();
  const listeners = new Map<string, (event: Row) => void>();
  const sessions = opts.sessions ?? [
    { id: "sess-v1", title: "合成会话A", status: "running", phase: "running", busy: true, main_turn_active: true, turn_id: "t1", updated_at: BASE_NOW - 1000 },
  ];
  let tasks = opts.tasks ?? [];
  let listCalls = 0;
  const stops: Row[] = [];
  const sideEffects = { open: 0, approve: 0, abort: 0, stop: 0, closeHud: 0 };
  let conflictsLeft = opts.casConflictOnce ? 1 : 0;

  const storageApi: Record<string, unknown> = {
    async get(key: string) { return storage.get(key); },
    async set(key: string, value: unknown) {
      if (opts.failWriteKey && key === opts.failWriteKey) throw new Error("disk full");
      storage.set(key, value);
    },
  };
  if (opts.withCas !== false) {
    storageApi.compareAndSet = async (key: string, expected: unknown, value: unknown) => {
      if (opts.failWriteKey && key === opts.failWriteKey) throw new Error("cas disk full");
      const has = storage.has(key);
      const cur = storage.get(key);
      if (conflictsLeft > 0) {
        conflictsLeft -= 1;
        const otherWindowValue = {
          version: 1,
          updatedAt: BASE_NOW,
          ignored: [{ key: JSON.stringify(["sess-other", "main", "bash-other", "error", [BASE_NOW - 5_000, BASE_NOW - 1_000]]), sessionId: "sess-other", agentId: "main", taskId: "bash-other", reasonCode: "error", startedAtMs: BASE_NOW - 5_000, endedAtMs: BASE_NOW - 1_000, ignoredAt: BASE_NOW }],
          snoozed: [],
        };
        storage.set(key, otherWindowValue);
        return { swapped: false, found: true, current: otherWindowValue };
      }
      const match = expected === undefined ? !has : (has && JSON.stringify(cur) === JSON.stringify(expected));
      if (!match) return has ? { swapped: false, found: true, current: cur } : { swapped: false, found: false };
      storage.set(key, value);
      return { swapped: true, found: true, current: value };
    };
  }

  const handle = await cockpit.activate({
    plugin: { id: "kimicode-plus.cockpit", surface: opts.main ? "main" : "hud" },
    host: { features: ["hud.compact", "hud.geometry"] },
    storage: storageApi,
    commands: {
      async register(name: string, cmd: { run(args?: unknown): unknown }) { commands.set(name, cmd.run); },
      async unregister(name: string) { commands.delete(name); },
      async invoke() { return undefined; },
    },
    events: {
      on(name: string, cb: (event: Row) => void) {
        listeners.set(name, cb);
        return { dispose() { listeners.delete(name); } };
      },
    },
    sessions: {
      async open() { sideEffects.open += 1; },
    },
    core: {
      async request(method: string, params: Row = {}) {
        if (method === "sessions.list") { listCalls++; return { items: sessions }; }
        if (method === "sessions.view") return { session: sessions.find(s => s.id === params.id), tasks };
        if (method === "tasks.list") return { tasks };
        if (method === "sessions.approve") { sideEffects.approve += 1; return {}; }
        if (method === "sessions.abort") { sideEffects.abort += 1; return {}; }
        if (method === "tasks.stop") { stops.push(params); sideEffects.stop += 1; return {}; }
        return {};
      },
    },
    rightPanel: { mount({ render }: { render(node: FakeElement): () => void }) { return { dispose: render(panel) }; } },
    ui: {
      openHud: opts.native ? async () => {} : undefined,
      async closeHud() { sideEffects.closeHud += 1; },
      async resizeHud(height: number, options: Row) { return { height, ...options }; },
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
  await tick(50);
  const root = panel.querySelector(".ekdp-ck-root")!;
  return {
    root, doc, storage, commands, sideEffects, stops, tick, handle, listCalls: () => listCalls,
    setTasks(next: Row[]) { tasks = next; },
    emitActivity(event: Row) { listeners.get("activity")!(event); },
    pillText(name: string) { return root.querySelector(`[data-ekdp-hud-filter="${name}"]`)?.textContent || ""; },
  };
}

test("single ignore and dismiss-all(N) hide only current terminal errors without triggering open/close/approve/stop, and persist across restart", async t => {
  const sharedStorage = new Map<string, unknown>();
  const tasks = [
    { task_id: "bash-1", agent_id: "main", kind: "shell", detached: true, status: "ended", outcome: "failed", started_at: BASE_NOW - 6 * MIN, ended_at: BASE_NOW - 5 * MIN },
    { task_id: "bash-2", agent_id: "main", kind: "shell", detached: true, status: "ended", outcome: "failed", started_at: BASE_NOW - 5 * MIN, ended_at: BASE_NOW - 4 * MIN },
    { task_id: "bash-3", agent_id: "main", kind: "shell", detached: true, status: "ended", outcome: "failed", started_at: BASE_NOW - 4 * MIN, ended_at: BASE_NOW - 3 * MIN },
  ];
  const h = await mountCtx(t, { storage: sharedStorage, tasks });
  assert.equal(h.pillText("stalled"), "异常 3");
  assert.equal(h.pillText("running"), "运行 1");

  // Filter to stalled tab
  h.root.querySelector('[data-ekdp-hud-filter="stalled"]')!.click();
  await h.tick();

  // Single dismiss button on first card
  const firstIgnore = h.root.querySelector('[data-ekdp-hud-action="dismiss-issue"]');
  assert.ok(firstIgnore, "terminal error card must expose an ignore button");
  firstIgnore.click();
  await h.tick(50);

  assert.equal(h.pillText("stalled"), "异常 2");
  assert.deepEqual(h.sideEffects, { open: 0, approve: 0, abort: 0, stop: 0, closeHud: 0 });

  // Batch dismiss remaining 2
  const dismissAll = h.root.querySelector('[data-ekdp-hud-action="dismiss-all-issues"]');
  assert.ok(dismissAll, "stalled view must show dismiss-all button");
  assert.match(dismissAll.textContent, /全部忽略.*2/);
  dismissAll.click();
  await h.tick(50);

  assert.equal(h.pillText("stalled"), "异常 0");
  assert.deepEqual(h.sideEffects, { open: 0, approve: 0, abort: 0, stop: 0, closeHud: 0 });

  // New failure arriving AFTER batch click must NOT be swallowed
  const nextTasks = [
    ...tasks,
    { task_id: "bash-4", agent_id: "main", kind: "shell", detached: true, status: "ended", outcome: "failed", started_at: BASE_NOW - 30_000, ended_at: BASE_NOW - 10_000 },
  ];
  h.setTasks(nextTasks);
  h.emitActivity({ type: "turn.updated", session_id: "sess-v1", payload: { at: BASE_NOW + 100 } });
  await h.tick(350);
  assert.equal(h.pillText("stalled"), "异常 1");

  // Simulated restart with same storage keeps bash-1..3 hidden and bash-4 visible
  h.handle.dispose();
  const h2 = await mountCtx(t, { storage: sharedStorage, tasks: nextTasks });
  assert.equal(h2.pillText("stalled"), "异常 1");
});

test("reused taskId with newer started_at re-alerts even after earlier failure was ignored; active issue uses 15m snooze", async t => {
  const sharedStorage = new Map<string, unknown>();
  const oldTask = { task_id: "bash-same", agent_id: "main", kind: "shell", detached: true, status: "ended", outcome: "failed", started_at: BASE_NOW - 8 * MIN, ended_at: BASE_NOW - 7 * MIN };
  const h = await mountCtx(t, { storage: sharedStorage, tasks: [oldTask] });
  assert.equal(h.pillText("stalled"), "异常 1");

  const ignoreBtn = h.root.querySelector('[data-ekdp-hud-action="dismiss-issue"]');
  assert.ok(ignoreBtn);
  ignoreBtn.click();
  await h.tick(50);
  assert.equal(h.pillText("stalled"), "异常 0");

  // Same taskId, NEW started_at + ended_at -> must reappear
  h.setTasks([{ task_id: "bash-same", agent_id: "main", kind: "shell", detached: true, status: "ended", outcome: "failed", started_at: BASE_NOW - 30_000, ended_at: BASE_NOW - 10_000 }]);
  h.emitActivity({ type: "turn.updated", session_id: "sess-v1", payload: { at: BASE_NOW + 100 } });
  await h.tick(350);
  assert.equal(h.pillText("stalled"), "异常 1");

  // Active running task with error uses 15m snooze instead of permanent ignore
  h.setTasks([{ task_id: "bash-live", agent_id: "main", kind: "shell", detached: true, status: "running", error: "still failing", started_at: BASE_NOW - 2 * MIN }]);
  h.emitActivity({ type: "turn.updated", session_id: "sess-v1", payload: { at: BASE_NOW + 200 } });
  await h.tick(350);
  const snoozeBtn = h.root.querySelector('[data-ekdp-hud-action="snooze-issue"]');
  assert.ok(snoozeBtn, "active issue must offer 15m snooze");
  assert.match(snoozeBtn.textContent, /15/);
  assert.equal(h.root.querySelector('[data-ekdp-hud-action="dismiss-issue"]'), null);
  snoozeBtn.click();
  await h.tick(50);
  assert.equal(h.pillText("stalled"), "异常 0");

  // After 15 minutes, snoozed active issue reappears
  await h.tick(15 * MIN + 1_000);
  assert.equal(h.pillText("stalled"), "异常 1");
});

test("CAS conflict merges ignored records from both windows", async t => {
  const sharedStorage = new Map<string, unknown>();
  const h = await mountCtx(t, {
    storage: sharedStorage,
    casConflictOnce: true,
    tasks: [{ task_id: "bash-cas", agent_id: "main", kind: "shell", detached: true, status: "ended", outcome: "failed", started_at: BASE_NOW - 5 * MIN, ended_at: BASE_NOW - 4 * MIN }],
  });
  h.root.querySelector('[data-ekdp-hud-action="dismiss-issue"]')!.click();
  await h.tick(100);
  assert.equal(h.pillText("stalled"), "异常 0");
  const saved = sharedStorage.get("cockpit:ignoredIssues:v1") as { ignored?: Array<{ taskId?: string }> };
  assert.ok(saved?.ignored?.some(x => x.taskId === "bash-other"), "must merge other window entry");
  assert.ok(saved?.ignored?.some(x => x.taskId === "bash-cas"), "must keep local entry");
});

test("storage write failure still hides locally with unsaved notice", async t => {
  const hFail = await mountCtx(t, {
    failWriteKey: "cockpit:ignoredIssues:v1",
    tasks: [{ task_id: "bash-wf", agent_id: "main", kind: "shell", detached: true, status: "ended", outcome: "failed", started_at: BASE_NOW - 5 * MIN, ended_at: BASE_NOW - 4 * MIN }],
  });
  hFail.root.querySelector('[data-ekdp-hud-action="dismiss-issue"]')!.click();
  await hFail.tick(50);
  assert.equal(hFail.pillText("stalled"), "异常 0");
  assert.match(textOf(hFail.root), /未能保存|未保存/);
});

test("corrupt ignored storage recovers cleanly and ignored task does not hide independent Relay failure", async t => {
  const sharedStorage = new Map<string, unknown>([["cockpit:ignoredIssues:v1", "not-an-object"]]);
  const h = await mountCtx(t, {
    main: true,
    storage: sharedStorage,
    tasks: [{ task_id: "bash-r", agent_id: "main", kind: "shell", detached: true, status: "ended", outcome: "failed", started_at: BASE_NOW - 5 * MIN, ended_at: BASE_NOW - 4 * MIN }],
  });
  assert.equal(h.root.querySelectorAll(".ekdp-ck-card.is-stalled").length, 1);
  h.commands.get(cockpit.COMMAND_RECEIVE_RELAY_SNAPSHOT)!({
    source: "kimicode-plus.relay",
    version: 1,
    updatedAt: BASE_NOW + 100,
    run: { id: "rel-1", sessionId: "sess-v1", status: "failed", stageIndex: 0, stageCount: 2, stageName: "汇总", goal: "接力失败", startedAtMs: BASE_NOW - 20_000, summary: "阶段失败" },
  });
  await h.tick(50);
  // Dismiss the bash task failure; independent relay failure MUST remain visible!
  h.root.querySelector('[data-ekdp-hud-action="dismiss-issue"]')!.click();
  await h.tick(50);
  const stalledCards = h.root.querySelectorAll(".ekdp-ck-card.is-stalled");
  assert.equal(stalledCards.length, 1);
  assert.match(textOf(stalledCards[0]), /接力异常|阶段失败/);
  // Relay gate/failure must not offer ignore or snooze
  assert.equal(stalledCards[0].querySelector('[data-ekdp-hud-action="dismiss-issue"]'), null);
  assert.equal(stalledCards[0].querySelector('[data-ekdp-hud-action="snooze-issue"]'), null);
});

test("legacy Guard re-push never permanently hides new generation, and ignored budget stays within 128 entries / 24 KiB", async t => {
  const sharedStorage = new Map<string, unknown>();
  const h = await mountCtx(t, {
    main: true,
    storage: sharedStorage,
    sessions: [{ id: "sess-v1", title: "合成会话A", status: "running", phase: "running", busy: true, main_turn_active: true, updated_at: BASE_NOW - 1000 }],
    tasks: [],
  });
  h.commands.get(cockpit.COMMAND_RECEIVE_GUARD_ALERTS)!({
    source: "kimicode-plus.guard",
    version: 1,
    updatedAt: BASE_NOW + 100,
    alerts: [{ id: "legacy-gen-1", sessionId: "sess-v1", taskId: "bash-g", kind: "TASK_STALLED", severity: "high", reasonCode: "error", at: BASE_NOW + 100, summary: "旧版告警" }],
  });
  await h.tick(50);
  const snooze = h.root.querySelector('[data-ekdp-hud-action="snooze-issue"]');
  assert.ok(snooze, "legacy Guard alert without terminal metadata must offer 15m snooze");
  assert.equal(h.root.querySelector('[data-ekdp-hud-action="dismiss-issue"]'), null);
  snooze.click();
  await h.tick(50);
  assert.equal(h.root.querySelectorAll(".ekdp-ck-card.is-stalled").length, 0);

  h.commands.get(cockpit.COMMAND_RECEIVE_GUARD_ALERTS)!({
    source: "kimicode-plus.guard",
    version: 1,
    updatedAt: BASE_NOW + 200,
    alerts: [{ id: "gen-2", sessionId: "sess-v1", taskId: "bash-g", kind: "TASK_STALLED", severity: "high", reasonCode: "error", at: BASE_NOW + 200, startedAtMs: BASE_NOW - 30_000, endedAtMs: BASE_NOW - 10_000, summary: "新版故障" }],
  });
  await h.tick(50);
  assert.equal(h.root.querySelectorAll(".ekdp-ck-card.is-stalled").length, 1);

  const manyTasks = Array.from({ length: 150 }, (_, i) => ({
    task_id: `bash-bulk-${String(i).padStart(3, "0")}`,
    agent_id: "main",
    kind: "shell",
    detached: true,
    status: "ended",
    outcome: "failed",
    started_at: BASE_NOW - 6 * MIN - i * 1000,
    ended_at: BASE_NOW - 5 * MIN - i * 1000,
  }));
  h.setTasks(manyTasks);
  h.emitActivity({ type: "turn.updated", session_id: "sess-v1", payload: { at: BASE_NOW + 500 } });
  await h.tick(350);
  const dismissAll = h.root.querySelector('[data-ekdp-hud-action="dismiss-all-issues"]');
  assert.ok(dismissAll);
  dismissAll.click();
  await h.tick(100);
  const saved = sharedStorage.get("cockpit:ignoredIssues:v1") as { ignored?: unknown[] };
  assert.ok(saved && Array.isArray(saved.ignored));
  assert.ok(saved.ignored.length <= 128, `expected <=128 entries, got ${saved.ignored.length}`);
  assert.ok(new TextEncoder().encode(JSON.stringify(saved)).byteLength <= 24 * 1024, "ignored payload must fit in 24 KiB");
});

test("P1-08 timestampless terminal error uses snooze only; pinning first endedAt re-alerts on second endedAt; non-terminal ignores ignored table", async t => {
  const sharedStorage = new Map<string, unknown>();
  const h = await mountCtx(t, {
    storage: sharedStorage,
    tasks: [{ task_id: "bash-notime", agent_id: "main", kind: "shell", detached: true, status: "ended", outcome: "failed" }],
  });
  assert.equal(h.root.querySelector('[data-ekdp-hud-action="dismiss-issue"]'), null, "timestampless failure must not be permanently ignorable");
  assert.ok(h.root.querySelector('[data-ekdp-hud-action="snooze-issue"]'), "timestampless failure must offer 15m snooze");

  // Ignore (S, 0), then see (S, E1) -> hidden (pins E1), then see (S, E2) -> MUST re-alert!
  const S = BASE_NOW - 8 * MIN;
  h.setTasks([{ task_id: "bash-pin", agent_id: "main", kind: "shell", detached: true, status: "ended", outcome: "failed", started_at: S }]);
  h.emitActivity({ type: "turn.updated", session_id: "sess-v1", payload: { at: BASE_NOW + 100 } });
  await h.tick(350);
  const dismissPin = h.root.querySelector('[data-ekdp-hud-action="dismiss-issue"]');
  assert.ok(dismissPin);
  dismissPin.click();
  await h.tick(50);

  h.setTasks([{ task_id: "bash-pin", agent_id: "main", kind: "shell", detached: true, status: "ended", outcome: "failed", started_at: S, ended_at: S + 10_000 }]);
  h.emitActivity({ type: "turn.updated", session_id: "sess-v1", payload: { at: BASE_NOW + 200 } });
  await h.tick(350);
  assert.equal(h.pillText("stalled"), "异常 0", "first endedAt completing ignored (S,0) stays hidden");

  h.setTasks([{ task_id: "bash-pin", agent_id: "main", kind: "shell", detached: true, status: "ended", outcome: "failed", started_at: S, ended_at: S + 30_000 }]);
  h.emitActivity({ type: "turn.updated", session_id: "sess-v1", payload: { at: BASE_NOW + 300 } });
  await h.tick(350);
  assert.equal(h.pillText("stalled"), "异常 1", "distinct second endedAt E2 must re-alert");
  await replaceTasks(h, [{ task_id: "bash-pin", detached: true, started_at: S, status: "running", error: "synthetic" }]);
  assert.equal(h.pillText("stalled"), "异常 1");
  assert.ok(h.root.querySelector('[data-ekdp-hud-action="snooze-issue"]'));
});

test("P1-09 snooze does not suppress suspected->confirmed escalation or new Guard generation, and does not falsely ack hidden Guard alerts", async t => {
  const sharedStorage = new Map<string, unknown>();
  const h = await mountCtx(t, {
    main: true,
    storage: sharedStorage,
    sessions: [{ id: "sess-v1", title: "合成会话A", status: "running", phase: "running", busy: true, main_turn_active: true, updated_at: BASE_NOW - 1000 }],
    tasks: [],
  });
  // Push active Guard alert without endedAt, snooze it, clear via empty snapshot, push new alert for same task.
  const push1 = h.commands.get(cockpit.COMMAND_RECEIVE_GUARD_ALERTS)!({
    source: "kimicode-plus.guard",
    version: 1,
    updatedAt: BASE_NOW + 100,
    alerts: [{ id: "task_stalled:sess-v1:bash-g9", sessionId: "sess-v1", taskId: "bash-g9", kind: "TASK_STALLED", severity: "warning", reasonCode: "silent", at: BASE_NOW + 100, summary: "静默关注" }],
  }) as { received: string[] };
  assert.deepEqual(push1.received, ["task_stalled:sess-v1:bash-g9"]);
  await h.tick(50);
  const snoozeBtn = h.root.querySelector('[data-ekdp-hud-action="snooze-issue"]')!;
  assert.ok(snoozeBtn);
  snoozeBtn.click();
  await h.tick(50);

  const repeated = { id: "task_stalled:sess-v1:bash-g9", sessionId: "sess-v1", taskId: "bash-g9",
    kind: "TASK_STALLED", severity: "warning", reasonCode: "silent", at: BASE_NOW + 150, summary: "静默关注" };
  assert.deepEqual(pushGuard(h, [repeated], BASE_NOW + 150), []);
  assert.deepEqual(pushGuard(h, [{ ...repeated, severity: "high" }], BASE_NOW + 160), [repeated.id]);
  await h.tick();
  assert.equal(stalled(h), 1);
  await clickIssue(h, "snooze-issue");
  assert.equal(stalled(h), 0);
  assert.deepEqual(pushGuard(h, [{ ...repeated, severity: "high" }], BASE_NOW + 170), []);
  // Empty snapshot advances Guard generation
  h.commands.get(cockpit.COMMAND_RECEIVE_GUARD_ALERTS)!({ source: "kimicode-plus.guard", version: 1, updatedAt: BASE_NOW + 200, alerts: [] });
  await h.tick(50);

  // New confirmed alert on same task must NOT be suppressed by prior snooze and must NOT be falsely acked if hidden
  const push2 = h.commands.get(cockpit.COMMAND_RECEIVE_GUARD_ALERTS)!({
    source: "kimicode-plus.guard",
    version: 1,
    updatedAt: BASE_NOW + 300,
    alerts: [{ id: "task_stalled:sess-v1:bash-g9", sessionId: "sess-v1", taskId: "bash-g9", kind: "TASK_STALLED", severity: "high", reasonCode: "silent", at: BASE_NOW + 300, summary: "升级确认" }],
  }) as { received: string[] };
  await h.tick(50);
  assert.equal(h.root.querySelectorAll(".ekdp-ck-card.is-stalled").length, 1, "escalated alert after empty snapshot must re-alert");
  assert.deepEqual(push2.received, ["task_stalled:sess-v1:bash-g9"]);
});

test("P1-10 expired local failure is not resurrected by legacy Guard alert; distinct agentIds sharing taskId do not collide", async t => {
  const sharedStorage = new Map<string, unknown>();
  const h = await mountCtx(t, {
    main: true,
    storage: sharedStorage,
    sessions: [{ id: "sess-v1", title: "合成会话A", status: "running", phase: "running", busy: true, main_turn_active: true, updated_at: BASE_NOW - 1000 }],
    tasks: [{ task_id: "bash-exp", agent_id: "main", kind: "shell", detached: true, status: "ended", outcome: "failed", started_at: BASE_NOW - 30 * MIN, ended_at: BASE_NOW - 25 * MIN }],
  });
  assert.equal(h.root.querySelectorAll(".ekdp-ck-card.is-stalled").length, 0);

  // Legacy Guard payload (no terminal timestamps) for the exact expired local instance must NOT resurrect it.
  h.commands.get(cockpit.COMMAND_RECEIVE_GUARD_ALERTS)!({
    source: "kimicode-plus.guard",
    version: 1,
    updatedAt: BASE_NOW + 100,
    alerts: [{ id: "legacy-exp", sessionId: "sess-v1", agentId: "main", taskId: "bash-exp", kind: "TASK_STALLED", severity: "high", reasonCode: "error", at: BASE_NOW + 100, summary: "旧告警" }],
  });
  await h.tick(50);
  assert.equal(h.root.querySelectorAll(".ekdp-ck-card.is-stalled").length, 0, "legacy Guard must inherit expired local terminal status");

  await replaceTasks(h, []);
  assert.equal(stalled(h), 0, "continuous legacy alert stays archived after clean local snapshot");
  // Two distinct agents sharing same taskId must both remain visible!
  h.setTasks([{ task_id: "shared-t", agent_id: "main", kind: "shell", detached: true, status: "ended", outcome: "failed", started_at: BASE_NOW - 5 * MIN, ended_at: BASE_NOW - 4 * MIN }]);
  h.emitActivity({ type: "turn.updated", session_id: "sess-v1", payload: { at: BASE_NOW + 200 } });
  await h.tick(350);
  h.commands.get(cockpit.COMMAND_RECEIVE_GUARD_ALERTS)!({
    source: "kimicode-plus.guard",
    version: 1,
    updatedAt: BASE_NOW + 300,
    alerts: [{ id: "sub-quota", sessionId: "sess-v1", agentId: "sub-1", taskId: "shared-t", kind: "TASK_STALLED", severity: "high", reasonCode: "quota_exhausted", at: BASE_NOW + 300, summary: "子代理额度用完" }],
  });
  await h.tick(50);
  assert.equal(h.root.querySelectorAll(".ekdp-ck-card.is-stalled").length, 2, "distinct agentIds sharing taskId must not overwrite each other");
});

test("P1-11 and P2-01 open HUD reloads ignored store on visibility/poll; older window write preserves longer snooze; combined cap <= 128", async t => {
  const sharedStorage = new Map<string, unknown>();
  const tasks = [
    { task_id: "bash-sync-1", agent_id: "main", kind: "shell", detached: true, status: "ended", outcome: "failed", started_at: BASE_NOW - 5 * MIN, ended_at: BASE_NOW - 4 * MIN },
  ];
  const main = await mountCtx(t, { main: true, storage: sharedStorage, tasks });
  const hud = await mountCtx(t, { storage: sharedStorage, tasks });
  assert.equal(hud.pillText("stalled"), "异常 1");

  // Dismiss in main window -> HUD must reflect on next poll/visibility reload
  main.root.querySelector('[data-ekdp-hud-action="dismiss-issue"]')!.click();
  await main.tick(100);
  await hud.tick(61_000);
  assert.equal(hud.pillText("stalled"), "异常 0", "open HUD must reload ignoredIssues from storage");

  // Combined 128 cap across ignored + snoozed (P2-01)
  const mixed = {
    version: 1,
    updatedAt: BASE_NOW,
    snoozed: Array.from({ length: 125 }, (_, i) => ({ key: JSON.stringify(["snooze", "s", "main", `task:t${i}`, "", "", 0]), expiresAt: BASE_NOW + 15 * MIN + i })),
    ignored: Array.from({ length: 10 }, (_, i) => ({ key: JSON.stringify(["s", "main", `ig${i}`, "error", [BASE_NOW - 1000, BASE_NOW]]), sessionId: "s", agentId: "main", taskId: `ig${i}`, reasonCode: "error", level: "confirmed_anomaly", startedAtMs: BASE_NOW - 1000, endedAtMs: BASE_NOW, ignoredAt: BASE_NOW + 2000 + i })),
  };
  sharedStorage.set("cockpit:ignoredIssues:v1", mixed);
  const hCap = await mountCtx(t, {
    storage: sharedStorage,
    tasks: [{ task_id: "bash-cap", agent_id: "main", kind: "shell", detached: true, status: "ended", outcome: "failed", started_at: BASE_NOW - 5 * MIN, ended_at: BASE_NOW - 4 * MIN }],
  });
  hCap.root.querySelector('[data-ekdp-hud-action="dismiss-issue"]')!.click();
  await hCap.tick(100);
  const after = sharedStorage.get("cockpit:ignoredIssues:v1") as { ignored: unknown[]; snoozed: unknown[] };
  assert.ok(after.ignored.length + after.snoozed.length <= 128, `combined ignored+snoozed must be <=128, got ${after.ignored.length + after.snoozed.length}`);
  assert.equal(after.ignored.length, 11, "newer ignored entries must not be evicted before older snoozed entries");
});

test("P1-12 unified hidden store persists dismiss immediately and survives fast dispose restart", async t => {
  const sharedStorage = new Map<string, unknown>();
  const tasks = ["bash-fs1", "bash-fs2"].map(task_id => ({ task_id, agent_id: "main", kind: "shell", detached: true,
    status: "ended", outcome: "failed", started_at: BASE_NOW - 5 * MIN, ended_at: BASE_NOW - 4 * MIN }));
  const h1 = await mountCtx(t, { storage: sharedStorage, tasks });
  await clickIssue(h1, "dismiss-issue");
  h1.handle.dispose();
  await h1.tick(20);
  const raw = sharedStorage.get(savedKey) as { ignored: Row[]; snoozed: Row[] };
  assert.ok(Array.isArray(raw?.ignored) && raw.ignored.length === 1, "single dismiss persists one record immediately without a separate firstSeen key");
  assert.ok(!sharedStorage.has("cockpit:firstSeenFailures:v1"), "no independent firstSeen storage key");
  const restarted = await mountCtx(t, { storage: sharedStorage, tasks });
  assert.equal(restarted.pillText("stalled"), "异常 1", "only the ignored instance stays hidden after immediate dispose and restart");
  restarted.root.querySelector('[data-ekdp-hud-filter="stalled"]')!.click();
  await restarted.tick();
  const allBtn = restarted.root.querySelector('[data-ekdp-hud-action="dismiss-all-issues"]');
  assert.ok(allBtn);
  allBtn.click();
  await restarted.tick(50);
  assert.equal(restarted.pillText("stalled"), "异常 0");
  restarted.handle.dispose();
  const again = await mountCtx(t, { storage: sharedStorage, tasks });
  assert.equal(again.pillText("stalled"), "异常 0", "dismiss-all survives immediate dispose");
});

test("P1-16 late ignoredIssues reload hides already-ignored card without waiting for manual click", async t => {
  const delayedIgnored = deferred<{ version: number; updatedAt: number; ignored: unknown[]; snoozed: unknown[] }>();
  const startedAt = BASE_NOW - 6 * MIN;
  const endedAt = BASE_NOW - 5 * MIN;
  const ignoredKey = JSON.stringify(["sess-v1", "main", "bash-late", "error", [startedAt, endedAt]]);
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: BASE_NOW });
  const doc = new TestDocument();
  const panel = doc.createElement("div");
  const floating = doc.createElement("div");
  doc.body.append(panel, floating);
  const handlePromise = cockpit.activate({
    plugin: { id: "kimicode-plus.cockpit", surface: "hud" },
    host: { features: ["hud.compact", "hud.geometry"] },
    storage: {
      async get(key: string) {
        if (key === "cockpit:ignoredIssues:v1") return delayedIgnored.promise;
        return undefined;
      },
      async set() {},
    },
    core: {
      async request(method: string) {
        if (method === "sessions.list") return { items: [{ id: "sess-v1", title: "会话A", status: "running", phase: "running", busy: true, main_turn_active: true, updated_at: BASE_NOW }] };
        if (method === "sessions.view") return { session: { id: "sess-v1", title: "会话A", status: "running", phase: "running", updated_at: BASE_NOW }, tasks: [] };
        if (method === "tasks.list") return { tasks: [{ task_id: "bash-late", agent_id: "main", kind: "shell", detached: true, status: "ended", outcome: "failed", started_at: startedAt, ended_at: endedAt }] };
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
  assert.equal(panel.querySelector('[data-ekdp-hud-filter="stalled"]')?.textContent, "异常 1", "list renders before the storage read resolves");
  delayedIgnored.resolve({
    version: 1,
    updatedAt: BASE_NOW,
    ignored: [{ key: ignoredKey, sessionId: "sess-v1", agentId: "main", taskId: "bash-late", reasonCode: "error", level: "confirmed_anomaly", startedAtMs: startedAt, endedAtMs: endedAt, ignoredAt: BASE_NOW - 1000 }],
    snoozed: [],
  });
  const handle = await handlePromise;
  t.after(() => handle.dispose());
  await setImmediate();
  await setImmediate();
  assert.equal(panel.querySelector('[data-ekdp-hud-filter="stalled"]')?.textContent, "异常 0", "late ignoredIssues reload must re-render and hide ignored card");
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

type Mounted = Awaited<ReturnType<typeof mountCtx>>;
const savedKey = "cockpit:ignoredIssues:v1";
const guardKey = "cockpit.hudGuardAlerts";
const sid = "sess-v1";
const sample = { task_id: "synthetic", kind: "shell", detached: true, status: "ended", outcome: "failed",
  started_at: BASE_NOW - 40 * MIN, ended_at: BASE_NOW - 3 * MIN };
const alert = { id: "task_stalled:sess-v1:synthetic", sessionId: sid, taskId: sample.task_id,
  kind: "TASK_STALLED", severity: "high", reasonCode: "error", at: BASE_NOW, summary: "合成告警" };
const background = [{ id: sid, phase: "background", title: "合成后台", updated_at: BASE_NOW }];
function stalled(h: Mounted) { return h.root.querySelectorAll(".ekdp-ck-card.is-stalled").length; }
function running(h: Mounted) { return h.root.querySelectorAll(".ekdp-ck-card.is-running").length; }
function recent(h: Mounted) { return h.root.querySelectorAll(".ekdp-ck-recent-row").length; }
function pushGuard(h: Mounted, alerts: Row[], updatedAt = Date.now()) {
  return (h.commands.get(cockpit.COMMAND_RECEIVE_GUARD_ALERTS)!({
    source: "kimicode-plus.guard", version: 1, updatedAt, alerts,
  }) as { received: string[] }).received;
}
function relay(h: Mounted, status = "running") {
  h.commands.get(cockpit.COMMAND_RECEIVE_RELAY_SNAPSHOT)!({
    source: "kimicode-plus.relay", version: 1, updatedAt: Date.now(),
    run: { id: "synthetic-run", sessionId: sid, status, stageIndex: 0, stageCount: 1, goal: "测试", summary: "测试" },
  });
}
async function clickIssue(h: Mounted, action: string, index = 0) {
  const button = h.root.querySelectorAll('[data-ekdp-hud-action="' + action + '"]')[index];
  assert.ok(button, action);
  button.click();
  await h.tick();
}
async function replaceTasks(h: Mounted, tasks: Row[]) {
  h.setTasks(tasks);
  h.emitActivity({ type: "turn.updated", session_id: sid, payload: { at: Date.now() } });
  await h.tick(351);
}
function saved(h: Mounted) { return h.storage.get(savedKey) as { ignored: Row[]; snoozed: Row[] }; }

test("A04 anonymous archive accepts E1 but does not consume a new observed running cycle", async t => {
  const failure = { ...sample, started_at: undefined, ended_at: undefined };
  const h = await mountCtx(t, { tasks: [failure] });
  assert.equal(h.pillText("stalled"), "异常 1");
  await h.tick(21 * MIN);
  assert.equal(h.pillText("stalled"), "异常 0");
  await replaceTasks(h, [{ ...failure, ended_at: Date.now() - MIN }]);
  assert.equal(h.pillText("stalled"), "异常 0");
  await replaceTasks(h, []);
  await replaceTasks(h, [{ task_id: sample.task_id, detached: true, status: "running" }]);
  await replaceTasks(h, [failure]);
  assert.equal(h.pillText("stalled"), "异常 1");
});

test("A05 B04 expired E1 pins before filtering; two decisions survive separate activations even with a reused runId", async t => {
  for (const run_id of ["", "same"]) {
    const storage = new Map();
    const task = { ...sample, run_id, ended_at: undefined };
    const h = await mountCtx(t, { storage, tasks: [task] });
    assert.equal(h.pillText("stalled"), "异常 1");
    await clickIssue(h, "dismiss-issue");
    const e1 = BASE_NOW - 25 * MIN, e2 = BASE_NOW - MIN;
    await replaceTasks(h, [{ ...task, ended_at: e1 }]);
    assert.equal(h.pillText("stalled"), "异常 0");
    assert.equal(saved(h).ignored[0].endedAtMs, e1);
    await replaceTasks(h, [{ ...task, ended_at: e2 }]);
    assert.equal(h.pillText("stalled"), "异常 1");
    await clickIssue(h, "dismiss-issue");
    assert.deepEqual(new Set(saved(h).ignored.map(v => v.endedAtMs)), new Set([e1, e2]));
    h.handle.dispose();
    const reboot = await mountCtx(t, { storage, tasks: [{ ...task, ended_at: e2 }] });
    assert.equal(reboot.pillText("stalled"), "异常 0");
    await replaceTasks(reboot, [{ ...task, ended_at: e2, run_id: "new-run" }]);
    assert.equal(reboot.pillText("stalled"), "异常 1");
    reboot.handle.dispose();
  }
});

test("A06 legacy HUD snapshots keep one snooze through at-only updates and reset it on an observed empty snapshot", async t => {
  const storage = new Map<string, unknown>([[guardKey, { version: 2, updatedAt: BASE_NOW, alerts: [alert] }]]);
  const h = await mountCtx(t, { storage });
  assert.equal(h.pillText("stalled"), "异常 1");
  await clickIssue(h, "snooze-issue");
  for (const [alerts, count] of [[[ { ...alert, at: BASE_NOW + 1 } ], 0], [[], 0], [[alert], 1]] as const) {
    storage.set(guardKey, { version: 2, updatedAt: Date.now(), alerts });
    await h.tick(5100);
    assert.equal(h.pillText("stalled"), "异常 " + count);
  }
  const { budgetHudGuardSnapshot } = await import(plugin("cockpit/renderer.js").href);
  assert.equal(budgetHudGuardSnapshot([{ ...alert, guardGeneration: 17 }], BASE_NOW).alerts[0].guardGeneration, 17);
});

test("A06 error snooze belongs to a turn even when list timestamp never advances", async t => {
  const h = await mountCtx(t, { sessions: [{ id: sid, phase: "error", updated_at: BASE_NOW - MIN }] });
  assert.equal(h.pillText("stalled"), "异常 1");
  await clickIssue(h, "snooze-issue");
  assert.equal(h.pillText("stalled"), "异常 0");
  for (const type of ["turn.started", "turns.failed"]) {
    h.emitActivity({ type, session_id: sid, payload: { turn_id: "next-turn", at: Date.now() } });
    await h.tick(351);
    assert.equal(h.pillText("stalled"), "异常 1", type);
  }
});

test("A07 A08 only the visible Guard reason owns the receipt, main is the default agent", async t => {
  const h = await mountCtx(t, { main: true, tasks: [sample] });
  const one = { ...alert, agentId: "main" };
  assert.deepEqual(pushGuard(h, [one]), [one.id]);
  await h.tick();
  assert.equal(stalled(h), 1);
  pushGuard(h, [{ ...one, agentId: "other" }]);
  await h.tick();
  assert.equal(stalled(h), 2);
  const quota = { ...one, reasonCode: "quota_exhausted" };
  assert.deepEqual(pushGuard(h, [quota]), [quota.id]);
  await h.tick();
  assert.equal(stalled(h), 2);
  await clickIssue(h, "snooze-issue");
  assert.equal(stalled(h), 1);
  assert.deepEqual(pushGuard(h, [{ ...quota, at: Date.now() + 100 }]), []);
});

test("A08 identical task and Guard IDs on different agents, individual and bulk actions target the correct rows", async t => {
  const pair = ["a", "b"].map(agentId => ({ ...alert, agentId, startedAtMs: sample.started_at, endedAtMs: sample.ended_at, status: "ended", outcome: "failed" }));
  for (const local of [true, false]) {
    for (const bulk of [false, true]) {
      const h = await mountCtx(t, { main: true, tasks: local ? pair.map(a => ({ ...sample, agent_id: a.agentId })) : [] });
      if (!local) pushGuard(h, pair);
      await h.tick();
      assert.equal(stalled(h), 2);
      await clickIssue(h, bulk ? "dismiss-all-issues" : "dismiss-issue", bulk ? 0 : 1);
      assert.equal(stalled(h), bulk ? 0 : 1);
      assert.deepEqual(saved(h).ignored.map(v => v.agentId).sort(), bulk ? ["a", "b"] : ["b"]);
      h.handle.dispose();
    }
  }
});

test("A09 legacy archive follows its own agent only, active or different execution evidence wins", async t => {
  const old = { ...sample, agent_id: "a", ended_at: BASE_NOW - 25 * MIN };
  const h = await mountCtx(t, { main: true, tasks: [old, { ...sample, agent_id: "b" }] });
  const legacy = { ...alert, agentId: "a" };
  pushGuard(h, [legacy]);
  await h.tick();
  assert.equal(stalled(h), 1);
  await replaceTasks(h, []);
  assert.equal(stalled(h), 0);
  pushGuard(h, [{ ...legacy, startedAtMs: BASE_NOW - MIN, active: true, status: "running" }]);
  await h.tick();
  assert.equal(stalled(h), 1);
  await replaceTasks(h, [{ ...sample, agent_id: "a" }]);
  pushGuard(h, [{ ...legacy, startedAtMs: BASE_NOW - MIN, endedAtMs: BASE_NOW - 1000, runId: "new", outcome: "failed" }]);
  await h.tick();
  assert.equal(stalled(h), 2);
  await clickIssue(h, "dismiss-issue");
  assert.equal(stalled(h), 1);
  const active = { task_id: sample.task_id, detached: true, status: "running", started_at: BASE_NOW - MIN };
  const live = await mountCtx(t, { main: true, sessions: background, tasks: [active] });
  assert.equal(running(live), 1);
  pushGuard(live, [{ ...alert, endedAtMs: BASE_NOW - 10 * MIN, status: "ended", outcome: "failed" }]);
  await live.tick();
  assert.equal(running(live), 1);
});

test("A12 B07 local blocked or active error stays out of idle and Relay cannot manufacture a runner", async t => {
  for (const patch of [{ status: "blocked" }, { status: "waiting_interaction" }, { status: "running", error: "failed" }]) {
    const h = await mountCtx(t, { main: true, sessions: background, tasks: [{ task_id: sample.task_id, detached: true, ...patch }] });
    assert.equal(running(h), 0);
    assert.equal(recent(h), 0);
    relay(h);
    await h.tick();
    if (patch.error) {
      assert.equal(stalled(h), 1);
      await clickIssue(h, "snooze-issue");
      assert.equal(stalled(h), 0);
    }
    assert.equal(running(h), 0);
    assert.equal(recent(h), 0);
    assert.doesNotMatch(textOf(h.root), /当前对话都空闲/);
    h.handle.dispose();
  }
});

test("A12 B09 Guard silence blocks only the matching background even after Relay plus snooze, missing coverage is labeled", async t => {
  const hud = await mountCtx(t, { sessions: background });
  assert.equal(hud.pillText("running"), "运行 1");
  assert.match(textOf(hud.root), /详情覆盖不足/);
  for (const details of [false, true]) {
    const active = { task_id: sample.task_id, status: "running", detached: true };
    const h = await mountCtx(t, { main: true, sessions: background, tasks: details ? [active] : [] });
    assert.equal(running(h), 1);
    if (!details) assert.match(textOf(h.root), /详情覆盖不足/);
    pushGuard(h, [{ ...alert, reasonCode: "silent" }]);
    await h.tick();
    assert.equal(running(h), 0);
    relay(h);
    await h.tick();
    assert.equal(running(h), 0);
    assert.equal(stalled(h), 1);
    await clickIssue(h, "snooze-issue");
    assert.equal(stalled(h), 0);
    assert.equal(running(h), 0);
    assert.equal(recent(h), 0);
    await replaceTasks(h, [active, { ...active, task_id: "independent" }]);
    assert.equal(running(h), 1);
    h.handle.dispose();
  }
});

test("B05 seven errors overlap a main run, HUD dismissals reach visible panel and survive late frames and restart", async t => {
  const tasks = Array.from({ length: 7 }, (_, i) => ({ ...sample, task_id: "case-" + i }));
  const storage = new Map();
  const panel = await mountCtx(t, { main: true, storage, tasks });
  const hud = await mountCtx(t, { storage, tasks });
  assert.equal(stalled(panel), 7);
  assert.equal(hud.pillText("running"), "运行 1");
  assert.equal(hud.pillText("stalled"), "异常 7");
  assert.equal(hud.root.querySelectorAll('[data-ekdp-hud-action="dismiss-issue"]').length, 7);
  await clickIssue(hud, "dismiss-issue");
  assert.equal(hud.pillText("stalled"), "异常 6");
  assert.match(textOf(hud.root), /子任务异常 6/);
  await hud.tick(5100);
  assert.equal(stalled(panel), 6);
  hud.root.querySelector('[data-ekdp-hud-filter="stalled"]')!.click();
  await hud.tick();
  await clickIssue(hud, "dismiss-all-issues");
  await hud.tick(61000);
  assert.equal(stalled(panel), 0);
  assert.equal(running(panel), 1);
  assert.equal(saved(hud).ignored.length, 7);
  await replaceTasks(hud, tasks.map(task => ({ ...task, ended_at: undefined })));
  assert.equal(hud.pillText("stalled"), "异常 0");
  panel.handle.dispose();
  hud.handle.dispose();
  const reboot = await mountCtx(t, { storage, tasks });
  assert.equal(reboot.pillText("stalled"), "异常 0");
  await replaceTasks(reboot, [{ ...tasks[0], started_at: sample.started_at + 1 }, ...tasks.slice(1)]);
  assert.equal(reboot.pillText("stalled"), "异常 1");
  assert.equal(reboot.pillText("running"), "运行 1");
});

const stores = await import(plugin("cockpit-src/src/state/ignored-issues.js").href);
test("A10 real runtime persists while active and never retries storage after deactivation", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: BASE_NOW });
  const calls: string[] = [];
  const runtime = createPluginRuntime({ slots: {}, request: async path => {
    calls.push(path.split("/").pop()!);
    return path.endsWith("/storage.get") ? { value: { found: false } } : { value: { swapped: true } };
  } });
  t.after(() => runtime.dispose());
  let attempts = 0;
  await runtime.activate({ activate(ctx) {
    const store = stores.createIssueHiddenStore({ ctx: { storage: {
      ...ctx.storage,
      get(key: string) { attempts++; return ctx.storage!.get(key); },
    } } });
    ctx.onDispose(() => store.dispose());
    void store.dismissItems([{ taskId: "fresh", sessionId: sid, agentId: "main", level: "confirmed_anomaly",
      status: "ended", outcome: "failed", reasonCode: "error", startedAtMs: BASE_NOW - MIN, endedAtMs: BASE_NOW - 1000 }], Date.now());
  } }, { id: "synthetic.cockpit", version: "1.0.0", granted: ["storage"], token: "fixture" });
  await setImmediate();
  t.mock.timers.tick(100);
  await setImmediate();
  runtime.deactivate("synthetic.cockpit");
  for (let i = 0; i < 4; i++) { t.mock.timers.tick(501); await setImmediate(); }
  assert.deepEqual(calls.filter(name => name.startsWith("storage.")), ["storage.get", "storage.cas"]);
  assert.equal(attempts, 1);
});

test("A10 pagehide pauses both surfaces without requiring visibilitychange and pageshow restarts once", async t => {
  const bus = new EventTarget();
  const originals = ["addEventListener", "removeEventListener"] as const;
  for (const key of originals) {
    const desc = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value: bus[key].bind(bus) });
    t.after(() => { if (desc) Object.defineProperty(globalThis, key, desc); else Reflect.deleteProperty(globalThis, key); });
  }
  const both = [await mountCtx(t), await mountCtx(t, { main: true })];
  assert.deepEqual(both.map(h => h.listCalls()), [1, 1]);
  bus.dispatchEvent(new Event("pagehide"));
  await both[0].tick(61000);
  assert.deepEqual(both.map(h => h.listCalls()), [1, 1]);
  bus.dispatchEvent(new Event("pageshow"));
  await both[0].tick(351);
  assert.deepEqual(both.map(h => h.listCalls()), [2, 2]);
  both.forEach(h => h.handle.dispose());
  bus.dispatchEvent(new Event("pageshow"));
  await both[0].tick(61000);
  assert.deepEqual(both.map(h => h.listCalls()), [2, 2]);
});

test("B06 unified hidden store merges CAS writers, never blind sets on conflict or after dispose", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: BASE_NOW });
  for (const mode of ["merge", "no-cas", "conflict"]) {
    let value: Row | undefined;
    let gets = 0, writes = 0, conflicts = 0, warnings = 0;
    const storage = {
      async get() { gets++; return value; },
      async set(_key: string, v: Row) { value = v; writes++; },
      compareAndSet: mode === "no-cas" ? undefined : async (_key: string, expected: unknown, next: Row) => {
        if (mode === "conflict") { conflicts++; return { swapped: false, found: false }; }
        if (JSON.stringify(expected) !== JSON.stringify(value)) { conflicts++; return { swapped: false, found: true, current: value }; }
        value = next;
        return { swapped: true, found: true, current: next };
      },
    };
    const writers = ["one", "two"].map(() => stores.createIssueHiddenStore({ ctx: { storage }, onNotice() { warnings++; } }));
    const results = await Promise.all(writers.map((store, i) => store.dismissItems([{
      taskId: mode === "merge" ? ["one", "two"][i]! : "one", sessionId: sid, agentId: "main", level: "confirmed_anomaly",
      status: "ended", outcome: "failed", reasonCode: "error", startedAtMs: BASE_NOW - MIN, endedAtMs: BASE_NOW - 1,
    }], BASE_NOW)));
    if (mode === "merge") {
      assert.ok(results.every(r => r.saved));
      const probe = stores.createIssueHiddenStore({ ctx: { storage } });
      await probe.reload(BASE_NOW);
      const [a, b] = ["one", "two"].map(taskId => ({ taskId, sessionId: sid, agentId: "main", level: "confirmed_anomaly",
        status: "ended", outcome: "failed", reasonCode: "error", startedAtMs: BASE_NOW - MIN, endedAtMs: BASE_NOW - 1 }));
      assert.deepEqual([probe.isIgnored(a!), probe.isIgnored(b!)], [true, true]);
    } else if (mode === "no-cas") {
      assert.equal(writes, 0);
      assert.ok(results.every(r => !r.saved));
    } else {
      assert.ok(conflicts > 0 && writes === 0);
      assert.ok(results.every(r => !r.saved));
    }
    const before = gets;
    writers.forEach(store => store.dispose());
    for (let i = 0; i < 4; i++) { t.mock.timers.tick(501); await setImmediate(); }
    assert.equal(gets, before);
    assert.equal(writes, 0);
  }
});

test("P1-11 stale writer never shortens a newer snooze, P2-01 UTF-8 bytes evict older entries first", async () => {
  for (const conflictFirst of [false, true]) {
    const mem = new Map();
    let injected = false;
    const storage = { async get(k: string) { return mem.get(k); }, async set(k: string, v: unknown) { mem.set(k, v); },
      compareAndSet: async (k: string, expected: unknown, v: unknown) => {
        if (conflictFirst && !injected) { injected = true; return { swapped: false, found: false }; }
        assert.equal(JSON.stringify(expected), JSON.stringify(mem.get(k))); mem.set(k, v); return { swapped: true };
      } };
    const make = () => stores.createIssueHiddenStore({ ctx: { storage } });
    const a = make(), b = make();
    await a.snoozeItem(alert, BASE_NOW);
    await b.snoozeItem(alert, BASE_NOW + 2 * MIN);
    await a.snoozeItem({ ...alert, taskId: "other" }, BASE_NOW + 3 * MIN);
    assert.equal(mem.get(savedKey).snoozed[0].expiresAt, BASE_NOW + 18 * MIN);
    assert.ok(mem.get(savedKey).snoozed.some((v: Row) => v.expiresAt === BASE_NOW + 17 * MIN));
    const rows = Array.from({ length: 95 }, (_, i) => ({ ...alert, taskId: "字".repeat(36) + i, level: "confirmed_anomaly",
      status: "ended", outcome: "failed", startedAtMs: sample.started_at, endedAtMs: sample.ended_at }));
    await a.dismissItems(rows, BASE_NOW + 4 * MIN);
    const stored = mem.get(savedKey);
    assert.equal(stored.snoozed.length, 0);
    assert.ok(stored.ignored.length > 0 && stored.ignored.length < rows.length);
    assert.ok(new TextEncoder().encode(JSON.stringify(stored)).byteLength <= 24 * 1024);
  }
});

test("B04 two explicitly ignored E1/E2 failures with same run and start remain independently hidden after reload", async t => {
  const storage = new Map();
  const task = { ...sample, run_id: "shared" };
  const h = await mountCtx(t, { tasks: [task], storage });
  await clickIssue(h, "dismiss-issue");
  assert.equal(h.pillText("stalled"), "异常 0");
  const second = { ...task, ended_at: task.ended_at + MIN };
  await replaceTasks(h, [second]);
  assert.equal(h.pillText("stalled"), "异常 1");
  await clickIssue(h, "dismiss-issue");
  assert.equal(saved(h).ignored.length, 2);
  h.handle.dispose();
  const reboot = await mountCtx(t, { tasks: [second], storage });
  assert.equal(reboot.pillText("stalled"), "异常 0");
  await replaceTasks(reboot, [task]);
  assert.equal(reboot.pillText("stalled"), "异常 0");
  await replaceTasks(reboot, [sample]);
  assert.equal(reboot.pillText("stalled"), "异常 0", "late frame omits run but uniquely matches both times");
});

test("A05 a stale window cannot rebind the same no-end decision to E2 after its peer saved E1", async t => {
  const storage = new Map();
  const task = { ...sample, ended_at: undefined };
  const a = await mountCtx(t, { tasks: [task], storage });
  await clickIssue(a, "dismiss-issue");
  const b = await mountCtx(t, { tasks: [task], storage });
  assert.equal(b.pillText("stalled"), "异常 0");
  await b.tick(1100); // Both windows just read (S,0). Do not let B poll between E1 and E2.
  await replaceTasks(a, [sample]);
  assert.equal(saved(a).ignored[0].endedAtMs, sample.ended_at);
  await replaceTasks(b, [{ ...sample, ended_at: sample.ended_at + MIN }]);
  assert.equal(saved(b).ignored.length, 1);
  assert.equal(saved(b).ignored[0].endedAtMs, sample.ended_at);
  assert.equal(b.pillText("stalled"), "异常 1");
});

test("A06 main-to-HUD stamped snooze and withdrawal, identical at-only updates keep their generation", async t => {
  const storage = new Map();
  const main = await mountCtx(t, { main: true, storage, native: true });
  await main.commands.get("kimicode-plus.cockpit.toggleHud")!();
  pushGuard(main, [alert]);
  await main.tick();
  await clickIssue(main, "snooze-issue");
  const record = saved(main).snoozed[0];
  const generation = JSON.parse(String(record.key)).at(-1);
  const snapshot = () => (storage.get(guardKey) as { alerts: Row[] }).alerts;
  assert.ok(generation > 0);
  assert.equal(snapshot()[0].guardGeneration, generation);
  const hud = await mountCtx(t, { storage });
  assert.equal(hud.pillText("stalled"), "异常 0");
  pushGuard(main, [{ ...alert, at: Date.now() }]);
  await hud.tick(5100);
  assert.equal(snapshot()[0].guardGeneration, generation);
  assert.equal(hud.pillText("stalled"), "异常 0");
  pushGuard(main, []);
  await main.tick();
  assert.equal(snapshot().length, 0);
  pushGuard(main, [alert], Date.now() + 1);
  await main.tick();
  assert.notEqual(snapshot()[0].guardGeneration, generation);
  await hud.tick(5100);
  assert.equal(hud.pillText("stalled"), "异常 1");
});

test("A09 A12 missing detail plus confirmed Guard overrides weak busy, independent active main still runs", async t => {
  const session: Row = { id: sid, busy: true, main_turn_active: false, updated_at: BASE_NOW };
  const h = await mountCtx(t, { main: true, sessions: [session] });
  assert.equal(running(h), 1, "weak busy before Guard");
  pushGuard(h, [{ ...alert, reasonCode: "silent" }]);
  await h.tick();
  assert.equal(stalled(h), 1);
  assert.equal(running(h), 0);
  await clickIssue(h, "snooze-issue");
  relay(h);
  await h.tick();
  assert.equal(running(h), 0);
  session.main_turn_active = true;
  await replaceTasks(h, []);
  assert.equal(running(h), 1);
});

test("A08 stale detached row and batch buttons cannot target an instance that replaced their snapshot", async t => {
  const h = await mountCtx(t, { tasks: [sample] });
  h.root.querySelector('[data-ekdp-hud-filter="stalled"]')!.click();
  await h.tick();
  const one = h.root.querySelector('[data-ekdp-hud-action="dismiss-issue"]');
  const all = h.root.querySelector('[data-ekdp-hud-action="dismiss-all-issues"]');
  assert.ok(one && all);
  h.root.querySelector('[data-ekdp-hud-action="toggle-collapse"]')!.click();
  await replaceTasks(h, [{ ...sample, started_at: sample.started_at + 1000 }]);
  one.click();
  all.click();
  await h.tick();
  assert.equal(saved(h), undefined);
  assert.equal(h.pillText("stalled"), "异常 1");
});

test("A10 failed in-flight storage call settling after dispose schedules no additional requests", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: BASE_NOW });
  const pending = deferred<unknown>();
  let reads = 0;
  const store = stores.createIssueHiddenStore({ ctx: { storage: {
    async get() { reads++; return pending.promise; }, async compareAndSet() { assert.fail("late CAS"); },
  } } });
  void store.dismissItems([{ taskId: "test", sessionId: "s", agentId: "main", level: "confirmed_anomaly",
    status: "ended", outcome: "failed", reasonCode: "error", startedAtMs: BASE_NOW - MIN, endedAtMs: BASE_NOW - 1 }], BASE_NOW);
  await setImmediate();
  assert.equal(reads, 1);
  store.dispose();
  pending.reject(new Error("disabled"));
  await setImmediate();
  t.mock.timers.tick(3000);
  await setImmediate();
  assert.equal(reads, 1);
});

test("A03 Guard state conflict survives snapshot serialization and refuses permanent ignore", async t => {
  const main = await mountCtx(t, { main: true, native: true });
  await main.commands.get("kimicode-plus.cockpit.toggleHud")!();
  const past = { ...alert, status: "ended", outcome: "failed", startedAtMs: sample.started_at, endedAtMs: BASE_NOW - 25 * MIN };
  pushGuard(main, [past]);
  await main.tick();
  assert.equal(stalled(main), 0);
  pushGuard(main, [{ ...past, state_reason: "waiting_interaction" }], Date.now() + 1);
  await main.tick();
  assert.equal(stalled(main), 1);
  const hud = await mountCtx(t, { storage: main.storage });
  assert.equal(hud.pillText("stalled"), "异常 1");
  assert.equal(hud.root.querySelectorAll('[data-ekdp-hud-action="dismiss-issue"]').length, 0);
});

test("B06 main and HUD CAS ignores persist in one table and both stay hidden after restarting both instances", async t => {
  const storage = new Map();
  const tasks = ["main-task", "hud-task"].map(task_id => ({ ...sample, task_id }));
  const a = await mountCtx(t, { main: true, storage, tasks: [tasks[0]] });
  const b = await mountCtx(t, { storage, tasks: [tasks[1]] });
  assert.equal(stalled(a), 1);
  assert.equal(b.pillText("stalled"), "异常 1");
  await clickIssue(a, "dismiss-issue");
  await clickIssue(b, "dismiss-issue");
  assert.equal(stalled(a), 0);
  assert.equal(b.pillText("stalled"), "异常 0");
  a.handle.dispose();
  b.handle.dispose();
  const restarted = await mountCtx(t, { storage, tasks });
  assert.equal(restarted.pillText("stalled"), "异常 0");
  assert.equal(((storage.get(savedKey) as Row).snoozed as Row[]).length, 0);
});

test("A12 B07 ignoring a fully ended background permits recent idle but no synthetic Relay runner", async t => {
  const h = await mountCtx(t, { main: true, sessions: background, tasks: [sample] });
  assert.equal(stalled(h), 1);
  relay(h);
  await h.tick();
  assert.equal(running(h), 0);
  await clickIssue(h, "dismiss-issue");
  assert.equal(stalled(h), 0);
  assert.equal(running(h), 0);
  assert.equal(recent(h), 1);
  relay(h, "failed");
  await h.tick();
  assert.equal(stalled(h), 1);
  assert.equal(recent(h), 0);
});

for (const mode of ["agent", "start", "run"]) {
  test("R4 P1-02 stop confirmation belongs to one active execution: " + mode, async t => {
    const a = { task_id: "same", agent_id: "a", detached: true, started_at: BASE_NOW - MIN, status: "running",
      error: "I/O failed", description: "任务 A", runId: "r1" };
    const b = { ...a, agent_id: "b", description: "任务 B" };
    const next = mode === "agent" ? b : mode === "start" ? { ...a, started_at: BASE_NOW } : { ...a, runId: "r2" };
    const h = await mountCtx(t, { main: true, tasks: mode === "agent" ? [a, b] : [a] });
    const buttons = (label: string) => h.root.querySelectorAll("button").filter(node => node.textContent === label);
    const row = h.root.querySelectorAll(".ekdp-ck-subtask-row").find(node => textOf(node).includes("任务 A"));
    assert.ok(row);
    assert.equal(buttons("停止后台任务").length, mode === "agent" ? 2 : 1);
    row.querySelector("button")!.click();
    await h.tick();
    assert.equal(buttons("确认停止？").length, 1);
    assert.equal(buttons("停止后台任务").length, mode === "agent" ? 1 : 0);
    const stale = buttons("确认停止？")[0]!;
    await replaceTasks(h, [next]);
    assert.equal(buttons("确认停止？").length, 0);
    assert.equal(buttons("停止后台任务").length, 1);
    stale.click();
    await h.tick();
    assert.equal(h.stops.length, 0);
    assert.equal(buttons("确认停止？").length, 0);
    buttons("停止后台任务")[0]!.click();
    await h.tick();
    buttons("确认停止？")[0]!.click();
    await h.tick();
    assert.deepEqual(h.stops, [{ id: sid, taskId: "same", agentId: next.agent_id }]);
  });
}

for (const gap of [20, 250, 351, 0]) {
  test("R4 P1-03 anonymous restart survives merged events, gap " + gap, async t => {
    const failure = { ...sample, started_at: "", ended_at: "", turn_id: gap ? undefined : "task-T1" };
    const h = await mountCtx(t, { tasks: [failure] });
    assert.equal(h.pillText("stalled"), "异常 1");
    await h.tick(21 * MIN);
    assert.equal(h.pillText("stalled"), "异常 0");
    await replaceTasks(h, []);
    h.emitActivity({ type: "turn.started", session_id: sid, turn_id: "T2", agent_id: "main" });
    if (gap) {
      const activeTask = { task_id: sample.task_id, started_at: "", detached: true, status: "running" };
      h.setTasks([activeTask]);
      h.emitActivity({ type: "task.updated", session_id: sid, agent_id: "main", payload: activeTask });
      await h.tick(gap);
    }
    const next = { ...failure, turn_id: gap ? undefined : "task-T2", ended_at: Date.now() - 1 };
    h.setTasks([next]);
    h.emitActivity({ type: "task.ended", session_id: sid, agent_id: "main", payload: next });
    await h.tick(351);
    assert.equal(h.pillText("stalled"), "异常 1");
  });
}

test("R4 P1-03 changing only the parent turn does not unbind late E1", async t => {
  const failure = { ...sample, started_at: "", ended_at: "" };
  const h = await mountCtx(t, { tasks: [failure] });
  assert.equal(h.pillText("stalled"), "异常 1");
  await h.tick(21 * MIN);
  await replaceTasks(h, []);
  h.emitActivity({ type: "turn.started", session_id: sid, agent_id: "main", turn_id: "T2" });
  await replaceTasks(h, [{ ...failure, ended_at: Date.now() - 1 }]);
  assert.equal(h.pillText("stalled"), "异常 0");
});

for (const transient of [false, true]) {
  test("R4 P1-04 continuous Guard receipt follows S2 and excludes snoozes: " + transient, async t => {
    const h = await mountCtx(t, { main: true, sessions: background, tasks: [sample] });
    assert.deepEqual(pushGuard(h, [alert]), [alert.id]);
    assert.equal(stalled(h), 1);
    await clickIssue(h, "dismiss-issue");
    assert.equal(stalled(h), 0);
    assert.deepEqual(pushGuard(h, [alert]), [], "ignored S1 cannot sign for a hidden alert");
    await replaceTasks(h, []);
    assert.equal(stalled(h), 0, "no counterevidence yet");
    const second = { task_id: sample.task_id, detached: true, started_at: BASE_NOW - MIN, status: "running",
      ...(transient ? { error: "transient" } : {}) };
    await replaceTasks(h, [second]);
    await h.tick(10100);
    const changed = { ...alert, at: Date.now(), sinceMs: BASE_NOW, lastProgressMs: BASE_NOW, summary: "新执行" };
    assert.deepEqual(pushGuard(h, [changed]), [alert.id]);
    await h.tick();
    assert.equal(stalled(h), 1);
    assert.equal(running(h), 0);
    await clickIssue(h, "snooze-issue");
    assert.equal(stalled(h), 0);
    assert.deepEqual(pushGuard(h, [{ ...changed, at: Date.now() + 1 }]), []);
    assert.equal(running(h), 0);
  });
}

for (const [age, skew] of [[30 * MIN, 1], [30 * MIN, 61000], [5000, 1]] as const) {
  test("R4 P2-02 negative duration only offers snooze " + age + "/" + skew, async t => {
    const start = BASE_NOW - age;
    const invalid = { task_id: "t", detached: true, error: "transient",
      started_at: new Date(start).toISOString(), ended_at: new Date(start - skew).toISOString() };
    const h = await mountCtx(t, { tasks: [invalid] });
    for (const task of [invalid, { ...invalid, status: "ended", outcome: "failed" }]) {
      await replaceTasks(h, [task]);
      assert.equal(h.pillText("stalled"), "异常 1");
      assert.ok(!h.root.querySelector('[data-ekdp-hud-action="dismiss-issue"]'));
      assert.ok(h.root.querySelector('[data-ekdp-hud-action="snooze-issue"]'));
    }
    await h.tick(21 * MIN);
    assert.equal(h.pillText("stalled"), "异常 1");
    await clickIssue(h, "snooze-issue");
    assert.equal(h.pillText("stalled"), "异常 0");
  });
}

for (const explicit of [false, true]) {
  test("R4 P2-03 Guard-only obstruction survives snooze with unrelated expired failure: " + explicit, async t => {
    for (const sessions of [background, [{ id: sid, updated_at: BASE_NOW }]]) {
      const old = { ...sample, task_id: "unrelated", ended_at: BASE_NOW - 25 * MIN };
      const h = await mountCtx(t, { main: true, sessions, tasks: [old] });
      const guard = { ...alert, reasonCode: "silent", ...(explicit ? { active: true, status: "running" } : {}) };
      assert.deepEqual(pushGuard(h, [guard]), [guard.id]);
      await h.tick();
      assert.equal(stalled(h), 1);
      assert.equal(recent(h), 0);
      await clickIssue(h, "snooze-issue");
      assert.equal(stalled(h), 0);
      assert.equal(recent(h), 0);
      assert.doesNotMatch(textOf(h.root), /当前对话都空闲/);
      relay(h);
      await h.tick();
      assert.equal(running(h), 0);
      await replaceTasks(h, [old, { task_id: "healthy", detached: true, status: "running", started_at: BASE_NOW }]);
      assert.equal(running(h), 1);
      h.handle.dispose();
    }
  });
}

for (const mode of ["missing", "unsupported", "returned"]) {
  test("R4 P2-05 degraded CAS never blind-writes or creates side keys, and still hides locally: " + mode, async t => {
    t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: BASE_NOW });
    const shared = new Map<string, unknown>();
    let setCalls = 0;
    const storage = {
      async get(key: string) { return shared.get(key); },
      async set(key: string, value: unknown) { setCalls++; shared.set(key, value); },
      compareAndSet: mode === "missing" ? undefined : async () => {
        if (mode === "returned") return { unsupported: true };
        throw new Error("unsupported");
      },
    };
    const items = ["A", "B"].map(taskId => ({ taskId, sessionId: sid, level: "confirmed_anomaly",
      status: "ended", outcome: "failed", reasonCode: "error", startedAtMs: BASE_NOW - MIN, endedAtMs: BASE_NOW - 1 }));
    const mod = await import(plugin("cockpit-src/src/state/ignored-issues.js").href + "?nocas" + mode);
    const writer = mod.createIssueHiddenStore({ ctx: { plugin: { surface: "popout" }, storage } });
    for (const item of items) {
      const result = await writer.dismissItems([item]);
      assert.equal(result.count, 1);
      assert.equal(result.saved, false);
      assert.equal(writer.isIgnored(item), true, "local window still hides immediately");
    }
    assert.equal(setCalls, 0, "never falls back to blind storage.set");
    assert.equal(shared.size, 0, "no fallback keys written");
    writer.dispose();
  });
}

test("R4 P2-05b independent module instances merge concurrent CAS dismissals into one key and reload both", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: BASE_NOW });
  const shared = new Map<string, unknown>();
  const storage = {
    async get(key: string) { return shared.get(key); },
    async set(key: string, value: unknown) { shared.set(key, value); },
    async compareAndSet(key: string, expected: unknown, value: unknown) {
      if (JSON.stringify(shared.get(key)) !== JSON.stringify(expected)) {
        return { swapped: false, found: shared.has(key), current: shared.get(key) };
      }
      shared.set(key, value);
      return { swapped: true, found: true, current: value };
    },
  };
  const items = ["A", "B"].map(taskId => ({ taskId, sessionId: sid, level: "confirmed_anomaly",
    status: "ended", outcome: "failed", reasonCode: "error", startedAtMs: BASE_NOW - MIN, endedAtMs: BASE_NOW - 1 }));
  const mods: any[] = await Promise.all(["modA", "modB"].map(surface =>
    import(plugin("cockpit-src/src/state/ignored-issues.js").href + "?" + surface)));
  const stores2 = mods.map(mod => mod.createIssueHiddenStore({ ctx: { storage } }));
  const results: Row[] = await Promise.all(stores2.map((store: any, i: number) => store.dismissItems([items[i]]) as Promise<Row>));
  assert.ok(results.every(r => r.saved), "both CAS writers eventually succeed after conflict re-read");
  assert.deepEqual([...shared.keys()], [savedKey], "only one unified storage key is used");
  for (const mod of mods) {
    const fresh = mod.createIssueHiddenStore({ ctx: { storage } });
    await fresh.reload();
    assert.deepEqual(items.map(item => fresh.isIgnored(item)), [true, true]);
    fresh.dispose();
  }
});

test("R4 P1-02 a replacement event cancels an armed stop before the next poll", async t => {
  const first = { task_id: "replace", detached: true, started_at: BASE_NOW - MIN, status: "running", error: "I/O failed" };
  const h = await mountCtx(t, { main: true, tasks: [first] });
  const button = (text: string) => h.root.querySelectorAll("button").find(node => node.textContent === text);
  button("停止后台任务")!.click();
  const armed = button("确认停止？");
  assert.ok(armed);
  h.emitActivity({ session_id: sid, type: "task.updated", payload: { ...first, started_at: BASE_NOW } });
  armed.click();
  assert.equal(h.stops.length, 0);
  assert.ok(!button("确认停止？"));
  assert.ok(button("停止后台任务"));
});

test("R4 P1-03 an accepted anonymous running frame resets firstSeen even without a final timestamp", async t => {
  const anon = { ...sample, started_at: "", ended_at: "" };
  const h = await mountCtx(t, { tasks: [anon] });
  assert.equal(h.pillText("stalled"), "异常 1");
  await h.tick(21 * MIN);
  assert.equal(h.pillText("stalled"), "异常 0");
  await replaceTasks(h, []);
  h.emitActivity({ type: "task.updated", session_id: sid, payload: { taskId: anon.task_id, status: "running", startedAt: "" } });
  await h.tick(20);
  h.setTasks([anon]);
  h.emitActivity({ type: "task.ended", session_id: sid, payload: anon });
  await h.tick(351);
  assert.equal(h.pillText("stalled"), "异常 1");
  h.handle.dispose();
  const rebuilt = await mountCtx(t, { tasks: [anon], storage: h.storage });
  assert.equal(rebuilt.pillText("stalled"), "异常 1");
  await rebuilt.tick(21 * MIN);
  assert.equal(rebuilt.pillText("stalled"), "异常 0");
});

test("R4 P1-03 task turn survives partial completion and a different task turn defeats ignore", async t => {
  const anon = { ...sample, started_at: "", ended_at: "", turn_id: "local-first" };
  const h = await mountCtx(t, { tasks: [anon] });
  assert.equal(h.pillText("stalled"), "异常 1");
  await h.tick(21 * MIN);
  assert.equal(h.pillText("stalled"), "异常 0");
  await replaceTasks(h, [{ ...anon, turn_id: undefined, ended_at: Date.now() - 100 }]);
  assert.equal(h.pillText("stalled"), "异常 0", "partial E1 did not prove restart");
  const second = { ...sample, turn_id: "local-second", started_at: Date.now() - MIN, ended_at: Date.now() - 10 };
  await replaceTasks(h, [second]);
  assert.equal(h.pillText("stalled"), "异常 1");
  await clickIssue(h, "dismiss-issue");
  assert.equal(h.pillText("stalled"), "异常 0");
  await replaceTasks(h, [{ ...second, turn_id: "local-third" }]);
  assert.equal(h.pillText("stalled"), "异常 1");
});

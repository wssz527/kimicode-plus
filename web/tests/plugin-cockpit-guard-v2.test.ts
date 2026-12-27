import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { test, type TestContext } from "node:test";
import { FakeDocument, type FakeElement } from "./helpers/fake-dom.js";

type RecordData = Record<string, unknown>;
type Level = "long_running" | "suspected_stall" | "confirmed_anomaly";
interface Progress {
  level: Level;
  kind: string;
  label: string;
  reasonCode: string;
  confidence: string;
  coverage: string;
  active: boolean;
  elapsedMs: number;
  lastProgressMs: number;
  stalledMs: number;
  nextCheckMs: number;
  evidenceSource: string;
  observation: RecordData;
}
interface TaskResult extends Progress { taskId: string; status: string; }
interface Alert {
  id: string;
  taskId?: string;
  level: Level;
  severity: string;
  lastProgressMs: number;
  sinceMs: number;
  failCount?: number;
  relativeDropPct?: number;
}
interface Snapshot { sinceMs: number; id: string; updatedAt?: number; alerts: Alert[]; }
interface PluginModule {
  activate(ctx: unknown): Promise<{ dispose(): void }>;
  classifyTaskKind(task: RecordData): string;
  evaluateTaskProgress(task: RecordData, options?: RecordData): Progress;
}
const pluginUrl = (name: string) => new URL(`../../../../plugins/${name}/renderer.js`, import.meta.url).href;
const cockpit = await import(pluginUrl("cockpit")) as PluginModule & {
  COMMAND_RECEIVE_GUARD_ALERTS: string;
  COMMAND_TOGGLE_HUD: string;
  COMMAND_OPEN: string;
  normalizeSettings(settings: RecordData): { stallMinutes: number; subagentStallMinutes: number };
  normalizeGuardAlerts(alerts: RecordData[], nowMs?: number): Alert[];
  budgetHudGuardSnapshot(alerts: RecordData[], at: number, budget?: number): Snapshot;
  classifyCockpitSessions(args: RecordData): {
    approvals: { interactionId: string }[];
    stalledOrError: Alert[];
    suspected: Alert[];
    running: { activeTasks: TaskResult[] }[];
  };
};
const guard = await import(pluginUrl("guard")) as PluginModule & {
  COMMAND_SCAN_NOW: string;
  COMMAND_GUARD_SNAPSHOT: string;
  COMMAND_COCKPIT_ALERTS: string;
  normalizeSettings(settings: RecordData): { taskStallMinutes: number; subagentStallMinutes: number };
  detectStalledTaskAlerts(options: RecordData): { alerts: Alert[]; inspectedTasks: TaskResult[] };
  detectToolLoopAlert(options: RecordData): Alert | null;
  detectCacheMissSpikeAlert(options: RecordData): Alert | null;
  isToolCallFailed(call: RecordData): boolean;
};
const minute = 60_000;
const nowMs = 1_800_000_000_000;
const background = { id: "s1", title: "后台工作", status: "idle", phase: "background", updated_at: nowMs };
const running = { id: "s1", title: "执行中", status: "running", phase: "running", busy: true, updated_at: nowMs };
const task = (taskId: string, changes: RecordData = {}) => ({
  task_id: taskId, kind: "shell", status: "running", detached: true, started_at: nowMs - 50 * minute, ...changes,
});
const message = (alerts: RecordData[], at = nowMs) => ({ version: 1, source: "kimicode-plus.guard", updatedAt: at, alerts });
const explicitAlert = (id: string, taskId?: string, summary = "任务报错") => ({
  id, taskId, sessionId: "s1", kind: taskId ? "TASK_STALLED" : "TOOL_LOOP", summary, at: nowMs, stalledMs: 20 * minute,
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((r, j) => { resolve = r; reject = j; });
  return { promise, resolve, reject };
}

class TestDocument extends FakeDocument {
  visibilityState = "visible";
  createTextNode(text: string) {
    const node = this.createElement("span");
    node.textContent = text;
    return node;
  }
}

function textOf(node: FakeElement | null): string {
  return node ? [node.textContent, ...node.children.map(textOf)].join(" ") : "";
}

async function flush() {
  await setImmediate();
  await setImmediate();
}

type Request = (action: string, params?: RecordData, options?: { signal?: AbortSignal }) => unknown;
interface HarnessOptions {
  request: Request;
  invoke?: (id: string, input?: unknown) => unknown;
  listCommands?: () => unknown;
  storage?: Map<string, unknown>;
  write?: (key: string, value: unknown) => unknown;
  openHud?: () => Promise<void>;
  emitOnRegister?: { id: string; input: unknown };
}
async function mount(t: TestContext, plugin: PluginModule, opts: HarnessOptions) {
  const doc = new TestDocument();
  const panel = doc.createElement("div");
  doc.body.append(panel);
  const commands = new Map<string, (value?: unknown) => unknown>();
  const listeners = new Map<string, (event: RecordData) => void>();
  const storage = opts.storage || new Map();
  const opens: string[] = [];
  const counts = { mounts: 0, disposed: 0, registrations: 0, gets: 0 };
  const ctx = {
    plugin: { surface: "main" },
    activeSessionId: () => "s1",
    core: { request: async (...args: Parameters<Request>) => opts.request(...args) },
    sessions: { async open(id: string) { opens.push(id); } },
    events: {
      on(name: string, callback: (value: RecordData) => void) {
        listeners.set(name, callback);
        return { dispose() { listeners.delete(name); } };
      },
    },
    commands: {
      ...(opts.listCommands ? { list: async () => opts.listCommands?.() } : {}),
      async register(id: string, options: { run: (value?: unknown) => unknown }) {
        commands.set(id, options.run);
        counts.registrations += 1;
        if (opts.emitOnRegister?.id === id) options.run(opts.emitOnRegister.input);
      },
      async unregister(id: string) { commands.delete(id); },
      async invoke(id: string, input?: unknown) { return opts.invoke?.(id, input); },
    },
    storage: {
      async get(key: string) { counts.gets += 1; return storage.get(key); },
      async set(key: string, value: unknown) {
        await opts.write?.(key, value);
        storage.set(key, value);
      },
    },
    rightPanel: {
      mount({ render }: { render(node: FakeElement): () => void }) {
        const cleanup = render(panel);
        return { open() {}, dispose: cleanup };
      },
    },
    ui: {
      theme: () => ({ scheme: "light" }),
      openHud: opts.openHud,
      onThemeChange() { return { dispose() { counts.disposed += 1; } }; },
      mount(_slot: string, render: (node: FakeElement) => (() => void) | undefined) {
        counts.mounts += 1;
        const host = doc.createElement("div");
        doc.body.append(host);
        const cleanup = render(host);
        return { dispose() { cleanup?.(); host.remove(); } };
      },
    },
  };
  const handle = await plugin.activate(ctx);
  t.after(() => handle.dispose());
  return { ctx, handle, commands, listeners, panel, doc, opens, storage, counts };
}

function clock(t: TestContext) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: nowMs });
  return async (ms = 350) => {
    t.mock.timers.tick(ms);
    await flush();
  };
}

function clickRefresh(panel: FakeElement) {
  panel.querySelector('[title="刷新对话状态"]')!.click();
}

test("both release bundles use the same three levels, type thresholds and evidence limits", () => {
  assert.equal(cockpit.normalizeSettings({}).stallMinutes, 15);
  assert.equal(guard.normalizeSettings({}).taskStallMinutes, 15);
  assert.equal(cockpit.normalizeSettings({ stallMinutes: 8 }).stallMinutes, 8);
  assert.equal(guard.normalizeSettings({ taskStallMinutes: 10 }).subagentStallMinutes, 25);
  const cases: Array<[RecordData, Level, string, string?]> = [
    [task("shell-output", { started_at: nowMs - 15 * minute, last_output_at: nowMs - 1000 }), "long_running", "shell"],
    [task("agent-output", { kind: "agent", startedAt: nowMs - 15 * minute, started_at: undefined, lastOutputAt: nowMs - 500 }), "long_running", "subagent"],
    [task("old-agent", { started_at: nowMs - 26 * minute, childAgentId: "worker" }), "long_running", "subagent"],
    [task("silent-shell", { lastActivityAt: nowMs - 16 * minute }), "suspected_stall", "shell", "silent"],
    [task("subagent-wider", { child_agent_id: "worker", lastActivityAt: nowMs - 22 * minute }), "long_running", "subagent"],
    [task("silent-agent", { kind: "subagent", last_output_at: nowMs - 26 * minute }), "suspected_stall", "subagent", "silent"],
    [task("reliable-long", { last_output_at: nowMs - 31 * minute }), "confirmed_anomaly", "shell", "silent"],
    [task("error", { status: "failed", error: "network denied" }), "confirmed_anomaly", "shell", "error"],
    [task("quota", { state_reason: "quota_exhausted", kind: "" }), "confirmed_anomaly", "unknown", "quota_exhausted"],
    [task("rate-limit", { error: { status_code: 429 }, status: "blocked" }), "confirmed_anomaly", "shell", "rate_limited"],
    [task("explicit-429", { error: { status_code: 429 } }), "confirmed_anomaly", "shell", "rate_limited"],
    [task("retry", { stateReason: "429_retrying" }), "long_running", "shell"],
    [task("persistent-retry", { stateReason: "429_retrying", rateLimitedSince: nowMs - 20 * minute }), "suspected_stall", "shell", "retrying"],
    [task("tool-loop", { stateReason: "tool_loop", lastActivityAt: nowMs - 1000 }), "confirmed_anomaly", "shell", "tool_loop"],
    [task("approval", { status: "awaiting_approval", interactionId: "a1" }), "confirmed_anomaly", "shell", "approval"],
    [task("wrong-approval", { status: "awaiting_approval", interactionId: "a2" }), "long_running", "shell"],
    [task("foreground", { detached: false, error: "error" }), "long_running", "shell"],
  ];
  for (const [item, level, kind, reason] of cases) {
    const options = { nowMs, view: { approvals: [{ id: "a1" }] } };
    const state = cockpit.evaluateTaskProgress(item, options);
    assert.deepEqual(guard.evaluateTaskProgress(item, options), state, String(item.task_id));
    assert.equal(state.level, level, String(item.task_id));
    assert.equal(state.kind, kind);
    if (reason) assert.equal(state.reasonCode, reason);
    if (item.task_id === "old-agent") {
      assert.equal(state.confidence, "unobservable");
      assert.match(state.label, /运行较久（无法探测输出活跃度）/);
      assert.equal(state.elapsedMs, 26 * minute);
    }
  }
});

test("step count, child turn and RPC coverage never borrow progress from a sibling task", () => {
  const a = task("one", { child_agent_id: "worker-one", step_count: 2 });
  const b = task("two", { child_agent_id: "worker-two" });
  const previous = cockpit.evaluateTaskProgress(a, { nowMs: nowMs - 30 * minute });
  assert.equal(cockpit.evaluateTaskProgress(a, { nowMs, observation: previous.observation }).level, "suspected_stall");
  assert.equal(cockpit.evaluateTaskProgress({ ...a, step_count: 3 }, { nowMs, observation: previous.observation }).level, "long_running");
  const view = { turns: [{ agent_id: "worker-one", steps: [{ ended_at: nowMs - 1000 }] }, { agent_id: "main", updated_at: nowMs }] };
  assert.equal(cockpit.evaluateTaskProgress(a, { nowMs, view }).lastProgressMs, nowMs - 1000);
  assert.equal(cockpit.evaluateTaskProgress(b, { nowMs, view }).confidence, "unobservable");
  assert.equal(cockpit.evaluateTaskProgress(task("limited", { lastOutputAt: nowMs - 45 * minute }), { nowMs, coverage: "limited" }).level, "long_running");
});

test("Cockpit classifies real pure-background issues and counts a matching approval only once", () => {
  const result = cockpit.classifyCockpitSessions({
    nowMs, rawSessions: [background, { ...background, id: "s2", phase: "awaiting_approval", pending_interaction: "a1" }],
    viewsById: new Map([["s2", { approvals: [{ id: "a1" }] }]]),
    tasksById: new Map([
      ["s1", [task("limit", { state_reason: "quota_exhausted" }), task("silent", { last_output_at: nowMs - 16 * minute }), task("healthy", { last_output_at: nowMs - 5 })]],
      ["s2", [task("approval", { stateReason: "waiting_approval", interactionId: "a1" })]],
    ]),
  });
  assert.deepEqual(result.stalledOrError.map(item => item.taskId), ["limit"]);
  assert.deepEqual(result.suspected.map(item => item.taskId), ["silent"]);
  assert.deepEqual(result.approvals.map(item => item.interactionId), ["a1"]);
  const legacy = cockpit.classifyCockpitSessions({ nowMs, rawSessions: [background], tasksById: new Map([["s1", [task("legacy", { kind: "agent" })]]]) });
  assert.equal(legacy.stalledOrError.length, 0);
  assert.equal(legacy.suspected.length, 0);
  assert.equal(legacy.running[0]?.activeTasks[0]?.confidence, "unobservable");
});

test("late turns.failed with an older turn ID or server time never ends the current turn", async t => {
  const tick = clock(t);
  const h = await mount(t, cockpit, { request: action => action === "sessions.list" ? [running] : action === "sessions.view" ? { session: running } : [] });
  await tick();
  const emit = h.listeners.get("activity")!;
  const event = (type: string, turnId: string, at: number) => emit({ type, turn_id: turnId, session_id: "s1", payload: { at } });
  event("turn.started", "new", nowMs + 100);
  event("turns.failed", "old", nowMs + 200);
  event("turns.failed", "", nowMs - 1000);
  assert.ok(h.panel.querySelector(".ekdp-ck-card.is-running"));
  assert.equal(h.panel.querySelector(".ekdp-ck-card.is-stalled"), null);
  event("turns.failed", "new", nowMs + 300);
  assert.ok(h.panel.querySelector(".ekdp-ck-card.is-stalled"));
});

test("Cockpit keeps task events across view failure and merges an event arriving during tasks.list", async t => {
  const tick = clock(t);
  const waitTasks = deferred<unknown>();
  let phase = "fail";
  const h = await mount(t, cockpit, {
    request(action) {
      if (action === "sessions.list") return [background];
      if (action === "sessions.view" && phase === "fail") throw new Error("view unavailable");
      if (action === "sessions.view") return { session: background };
      if (phase === "fail") throw new Error("task list unavailable");
      return phase === "hold" ? waitTasks.promise : { tasks: [] };
    },
  });
  h.listeners.get("activity")!({ type: "task.updated", session_id: "s1", payload: task("early", { state_reason: "quota_exhausted" }) });
  await tick();
  assert.match(textOf(h.panel.querySelector(".ekdp-ck-card.is-stalled")), /额度/);
  clickRefresh(h.panel);
  await flush();
  assert.ok(h.panel.querySelector(".ekdp-ck-card.is-stalled"));
  phase = "hold";
  clickRefresh(h.panel);
  await flush();
  h.listeners.get("activity")!({ type: "task.updated", session_id: "s1", payload: task("late", { status: "failed", description: "途中到达" }) });
  waitTasks.resolve({ tasks: [] });
  await flush();
  assert.match(textOf(h.panel.querySelector(".ekdp-ck-card.is-stalled")), /途中到达/);
  phase = "good";
  clickRefresh(h.panel);
  await flush();
  assert.equal(h.panel.querySelector(".ekdp-ck-card.is-stalled"), null);
});

test("Cockpit approval removes only the selected ID and reads back after an older refresh", async t => {
  const tick = clock(t);
  const oldView = deferred<unknown>();
  const freshView = deferred<unknown>();
  const pending = { ...running, phase: "awaiting_approval", pending_interaction: "a1" };
  const approvals = [{ id: "a1", toolName: "Shell" }, { id: "a2", toolName: "Read" }];
  const submitted: string[] = [];
  let reads = 0;
  const h = await mount(t, cockpit, {
    request(action, params) {
      if (action === "sessions.list") return [pending];
      if (action === "sessions.view") {
        reads += 1;
        if (reads === 1) return { session: pending, approvals };
        return reads === 2 ? oldView.promise : freshView.promise;
      }
      if (action === "sessions.approve") submitted.push(String(params?.interactionId));
      return {};
    },
  });
  await tick();
  clickRefresh(h.panel);
  await flush();
  const second = h.panel.querySelector('[data-ekdp-approval-id="a2"]');
  h.panel.querySelector('[data-ekdp-approval-id="a1"]')!.querySelector(".is-approve")!.click();
  await flush();
  assert.deepEqual(submitted, ["a1"]);
  assert.equal(h.panel.querySelector('[data-ekdp-approval-id="a1"]'), null);
  assert.equal(h.panel.querySelector('[data-ekdp-approval-id="a2"]'), second);
  assert.equal(reads, 2);
  oldView.resolve({ session: pending, approvals });
  await flush();
  assert.equal(reads, 3);
  freshView.resolve({ session: pending, approvals: approvals.slice(1) });
  await flush();
  assert.equal(h.panel.querySelector('[data-ekdp-approval-id="a1"]'), null);
  assert.equal(h.panel.querySelector('[data-ekdp-approval-id="a2"]'), second);
});

test("Cockpit retains first-load Guardian push, de-duplicates by task, honors freshness and reports failed HUD sync", async t => {
  const tick = clock(t);
  const h = await mount(t, cockpit, {
    request: action => action === "sessions.list" ? [background] : action === "sessions.view" ? { session: background } : [task("same", { error: "最新本地证据" })],
    emitOnRegister: { id: cockpit.COMMAND_RECEIVE_GUARD_ALERTS, input: message([explicitAlert("earlier", "same"), explicitAlert("latest", "same"), explicitAlert("loop")]) },
    openHud: async () => {},
    write(key) { if (key === "cockpit.hudGuardAlerts") throw new Error("quota"); },
  });
  await tick();
  assert.equal(h.panel.querySelectorAll(".ekdp-ck-card.is-stalled").length, 2);
  const receive = h.commands.get(cockpit.COMMAND_RECEIVE_GUARD_ALERTS)!;
  assert.deepEqual(receive(message([], nowMs - 1)), { received: [] });
  assert.equal(h.panel.querySelectorAll(".ekdp-ck-card.is-stalled").length, 2);
  await h.commands.get(cockpit.COMMAND_TOGGLE_HUD)!();
  await flush();
  assert.match(textOf(h.panel.querySelector(".ekdp-ck-banners")), /同步失败.*quota/);
  const alerts = cockpit.normalizeGuardAlerts([explicitAlert("earlier", "same"), explicitAlert("latest", "same")], nowMs);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0]?.id, "latest");
  assert.equal(alerts[0]?.sinceMs, nowMs - 20 * minute);
});

test("HUD budgets serialized UTF-8 bytes and keeps stable IDs before dropping rows", () => {
  const input = Array.from({ length: 20 }, (_, index) => ({
    ...explicitAlert(`重要-${index}`, `任务-${index}`),
    sessionTitle: "并行开发中".repeat(45), summary: '诊断📦"\n'.repeat(250),
  }));
  const snapshot = cockpit.budgetHudGuardSnapshot(input, nowMs);
  assert.ok(Buffer.byteLength(JSON.stringify(snapshot), "utf8") <= 24 * 1024);
  assert.deepEqual(snapshot.alerts.map(alert => alert.id), input.map(alert => alert.id));
  assert.equal(cockpit.budgetHudGuardSnapshot(input, nowMs, 600).alerts[0]?.id, "重要-0");
});

test("Cockpit keeps keyed nodes and scroll position, exposes detailed status and releases all surfaces", async t => {
  const tick = clock(t);
  let tasks = [task("worker", { kind: "agent", started_at: nowMs - 26 * minute })];
  const h = await mount(t, cockpit, { request: action => action === "sessions.list" ? [background] : action === "sessions.view" ? { session: background } : tasks });
  await tick();
  const row = h.panel.querySelector(".ekdp-ck-card.is-running");
  const body = h.panel.querySelector(".ekdp-ck-body")! as FakeElement & { scrollTop: number };
  body.scrollTop = 77;
  assert.match(textOf(row), /运行较久（无法探测输出活跃度）/);
  clickRefresh(h.panel);
  await flush();
  assert.equal(h.panel.querySelector(".ekdp-ck-card.is-running"), row);
  assert.equal(h.panel.querySelector(".ekdp-ck-body"), body);
  assert.equal(body.scrollTop, 77);
  tasks = [task("worker", { kind: "shell", last_output_at: nowMs - 16 * minute })];
  clickRefresh(h.panel);
  await flush();
  const concern = h.panel.querySelector(".ekdp-ck-card.is-suspected");
  assert.match(textOf(concern), /打开对话排查/);
  assert.match(textOf(concern), /最后进展.*任务输出/);
  assert.equal(h.panel.querySelector(".ekdp-ck-card.is-stalled"), null);
  h.handle.dispose();
  await flush();
  assert.equal(h.panel.children.length, 0);
  assert.equal(h.doc.head.children.length, 0);
  assert.equal(h.listeners.size, 0);
  assert.equal(h.commands.size, 0);
  assert.equal(h.counts.disposed, 1);
});

test("Guard times out one session RPC, continues healthy sessions, and releases the scan", async t => {
  const tick = clock(t);
  let slow = true;
  let signal: AbortSignal | undefined;
  const sessions = [{ ...background, id: "s1", title: "读取慢" }, { ...background, id: "s2", title: "可正常读取" }];
  const h = await mount(t, guard, {
    request(action, params, options) {
      if (action === "sessions.list") return { items: sessions };
      if (action === "sessions.view") {
        if (slow && params?.id === "s1") {
          signal = options?.signal;
          return new Promise(() => {});
        }
        return { session: sessions.find(item => item.id === params?.id) };
      }
      if (action === "tasks.list") return { tasks: params?.id === "s2" ? [task("error", { status: "failed", description: "已检查后续会话" })] : [] };
      return [];
    },
  });
  const scan = h.commands.get(guard.COMMAND_SCAN_NOW)!;
  const first = scan();
  await flush();
  const initialSignal = signal;
  assert.equal(initialSignal?.aborted, false);
  await tick(1400);
  assert.equal(initialSignal?.aborted, true);
  await tick(150);
  assert.notEqual(signal, initialSignal);
  await tick(1400);
  const result = await first as { highCount: number };
  assert.equal(signal?.aborted, true);
  assert.equal(result.highCount, 1);
  assert.match(textOf(h.panel), /对话内容暂时未获取/);
  assert.match(textOf(h.panel), /已检查后续会话/);
  const reads = h.counts.gets;
  slow = false;
  await scan();
  assert.equal(h.counts.gets, reads, "recurring scans reuse settings");
  assert.doesNotMatch(textOf(h.panel), /部分检查受限|暂时未获取|本次检查未完成/);
});

function cacheTurn(turnId: string, index: number, hits: number, total = 16_000) {
  return { turnId, at: nowMs + index * 1000, inputCacheRead: hits, inputCacheCreation: total - hits, inputOther: 0, model: "kimi" };
}

test("Guard cache detector rejects cold starts and clears warning at the latest comparable recovered turn", async t => {
  const cold = [cacheTurn("cold-1", 0, 0), cacheTurn("cold-2", 1, 0)];
  assert.equal(guard.detectCacheMissSpikeAlert({ sessionId: "s1", nowMs, turns: cold }), null);
  const degraded = [cacheTurn("baseline", 0, 14_000), cacheTurn("down", 1, 1500)];
  assert.ok((guard.detectCacheMissSpikeAlert({ sessionId: "s1", nowMs, turns: degraded })?.relativeDropPct ?? 0) > 80);
  assert.equal(guard.detectCacheMissSpikeAlert({ sessionId: "s1", turns: [...degraded, cacheTurn("ok", 2, 15_000)] }), null);
  assert.equal(guard.detectCacheMissSpikeAlert({ sessionId: "s1", turns: [degraded[0], cacheTurn("too-big", 3, 0, 40_000)] }), null);
  assert.equal(guard.detectCacheMissSpikeAlert({ sessionId: "s1", turns: [...degraded, cacheTurn("incomparable", 3, 40_000, 40_000)] })?.relativeDropPct, 89);
  let data = degraded;
  const h = await mount(t, guard, { request: action => action === "sessions.list" ? [background] : action === "sessions.view" ? { session: background } : action === "cache.turns" ? data : [] });
  const scan = h.commands.get(guard.COMMAND_SCAN_NOW)!;
  await scan();
  assert.ok(h.panel.querySelector('[data-view-key="cache_miss:s1"]'));
  data = [...degraded, cacheTurn("ok", 2, 15_000)];
  await scan();
  assert.equal(h.panel.querySelector('[data-view-key="cache_miss:s1"]'), null);
});

test("Guard probes Cockpit with bounded backoff and keeps an independent alarm", async t => {
  const tick = clock(t);
  let probes = 0;
  let invokes = 0;
  const h = await mount(t, guard, {
    request: () => [],
    listCommands() { probes += 1; return []; },
    invoke() { invokes += 1; },
  });
  h.listeners.get("activity")!({ type: "task.updated", session_id: "s1", payload: task("explicit", { error: "known failure" }) });
  await flush();
  assert.equal(probes, 1);
  assert.ok(h.doc.querySelector(".guard-banner"));
  await tick(1000);
  await tick(2000);
  await tick(4000);
  await tick(9000);
  assert.equal(probes, 4);
  assert.equal(invokes, 0);
  assert.ok(h.doc.querySelector(".guard-banner"));
});

test("Guard shares task counters from live and polled data and filters alerts without detaching their nodes", async t => {
  const tick = clock(t);
  let tasks = [task("counter", { step_count: 4 })];
  const h = await mount(t, guard, {
    request: action => action === "sessions.list" ? [background] : action === "sessions.view" ? { session: background } : action === "tasks.list" ? { tasks } : [],
  });
  const scan = h.commands.get(guard.COMMAND_SCAN_NOW)!;
  await scan();
  await tick(14 * minute);
  h.listeners.get("activity")!({ type: "task.updated", session_id: "s1", payload: { taskId: "counter", stepCount: 5 } });
  tasks = [task("counter", { step_count: 5 })];
  await tick(2 * minute);
  await scan();
  assert.equal(h.panel.querySelector(".guard-card"), null, "a live counter change remains fresh after the poll");
  await tick(14 * minute);
  const concerned = h.panel.querySelector('[data-view-key="task_stalled:s1:counter"]');
  assert.ok(concerned);
  assert.ok(concerned.classList.contains("is-warning"));
  h.panel.querySelector('.guard-stat[data-view-key="TOOL_LOOP"]')!.click();
  assert.equal(concerned.hidden, true);
  h.panel.querySelector('.guard-stat[data-view-key="TOOL_LOOP"]')!.click();
  assert.equal(concerned.hidden, false);
  assert.equal(h.panel.querySelector('[data-view-key="task_stalled:s1:counter"]'), concerned);
  h.listeners.get("activity")!({ type: "task.ended", session_id: "s1", payload: { taskId: "counter", status: "completed" } });
  assert.equal(h.panel.querySelector('[data-view-key="task_stalled:s1:counter"]'), null);
});

test("Guard deduplicates matching tool call IDs and uses the same failure signals through the stream and poll", async t => {
  const tick = clock(t);
  const failure = { status: "ended", outcome: "failed", output: { exit_code: 2 } };
  assert.equal(guard.isToolCallFailed({ status: "ended", outcome: "failed" }), true);
  assert.equal(guard.isToolCallFailed({ exit_code: 2 }), true);
  const toolCalls = Array.from({ length: 3 }, (_, i) => ({ name: "Shell", id: `call-${i}`, ...failure }));
  const view = { session: background, messages: [{ role: "assistant", turn_id: "active", toolCalls }] };
  assert.equal(guard.detectToolLoopAlert({ sessionId: "s1", view })?.failCount, 3);
  const initialCall = { role: "assistant", turn_id: "active", toolCalls: [{ id: "call-0", name: "Shell", status: "running" }] };
  assert.equal(guard.detectToolLoopAlert({ sessionId: "s1", view: { ...view, messages: [initialCall, ...view.messages] } })?.failCount, 3);
  const h = await mount(t, guard, { request: action => action === "sessions.list" ? [background] : action === "sessions.view" ? view : [] });
  const emit = h.listeners.get("activity")!;
  emit({ session_id: "s1", type: "turn.started", turn_id: "active" });
  for (const call of toolCalls) {
    const sample = { session_id: "s1", type: "tool.result", turn_id: "active", payload: { ...call, toolName: "Shell", callId: call.id, at: nowMs } };
    emit(sample);
    emit(sample);
  }
  await tick(1);
  assert.match(textOf(h.panel.querySelector(".guard-card")), /连续失败 3 次/);
  await h.commands.get(guard.COMMAND_SCAN_NOW)!();
  assert.equal(h.panel.querySelectorAll(".guard-card").length, 1);
  assert.match(textOf(h.panel.querySelector(".guard-card")), /连续失败 3 次/);
  emit({ session_id: "s1", type: "turn.started", turn_id: "new" });
  emit({ session_id: "s1", type: "turns.failed", turn_id: "active" });
  assert.equal(h.panel.querySelector(".guard-card"), null);
});

test("an explicit Guard fault reaches Cockpit and the banner only suppresses an acknowledged alert", async t => {
  const tick = clock(t);
  const request: Request = action => action === "sessions.list" ? [background] : action === "sessions.view" ? { session: background } : [];
  const ck = await mount(t, cockpit, { request });
  await tick();
  const gd = await mount(t, guard, {
    request,
    listCommands: () => [{ name: guard.COMMAND_COCKPIT_ALERTS }],
    invoke: (id, args) => ck.commands.get(id)?.(args),
  });
  gd.listeners.get("activity")!({ type: "task.updated", session_id: "s1", payload: task("quota", { state_reason: "quota_exhausted" }) });
  assert.ok(gd.doc.querySelector(".guard-banner"));
  await flush();
  assert.match(textOf(ck.panel.querySelector(".ekdp-ck-card.is-stalled")), /额度/);
  assert.equal(gd.doc.querySelector(".guard-banner"), null);
  gd.handle.dispose();
  await flush();
  assert.equal(ck.panel.querySelector(".ekdp-ck-card.is-stalled"), null);
});


test("Guard forwards a yellow concern without presenting it to legacy Cockpit as a red alarm", async t => {
  const tick = clock(t);
  const h = await mount(t, guard, { request: () => [] });
  h.listeners.get("activity")!({ type: "task.updated", session_id: "s1", payload: task("quiet", { updatedAt: nowMs - 16 * minute }) });
  await tick(1);
  const snapshot = h.commands.get(guard.COMMAND_GUARD_SNAPSHOT)!() as { alerts: RecordData[] };
  assert.equal(snapshot.alerts[0]?.kind, "TASK_STALL_SUSPECTED");
  assert.equal(cockpit.normalizeGuardAlerts(snapshot.alerts, nowMs)[0]?.level, "suspected_stall");
  assert.equal(h.doc.querySelector(".guard-banner"), null);
  assert.match(textOf(h.panel.querySelector(".guard-card.is-warning")), /疑似无进展/);
});


test("an agent-scoped task snapshot leaves other agents' tasks intact in both plugins", async t => {
  const tick = clock(t);
  let listFails = false;
  const tasks = [task("main-task", { agent_id: "main", error: "主会话任务报错" }), task("child-task", { agent_id: "child", error: "子会话任务报错" })];
  const request: Request = action => {
    if (action === "sessions.list") return [background];
    if (action === "sessions.view") return { session: background };
    if (action === "tasks.list") {
      if (listFails) throw new Error("unavailable");
      return { tasks };
    }
    return [];
  };
  const ck = await mount(t, cockpit, { request });
  const gd = await mount(t, guard, { request });
  await tick();
  await gd.commands.get(guard.COMMAND_SCAN_NOW)!();
  assert.equal(ck.panel.querySelectorAll(".ekdp-ck-card.is-stalled").length, 2);
  assert.equal(gd.panel.querySelectorAll(".guard-card.is-high").length, 2);
  listFails = true;
  const scope = { session_id: "s1", agent_id: "main", type: "task.list", payload: { tasks: [] } };
  ck.listeners.get("activity")!(scope);
  gd.listeners.get("activity")!(scope);
  assert.equal(gd.panel.querySelectorAll(".guard-card.is-high").length, 1);
  assert.match(textOf(gd.panel.querySelector(".guard-card.is-high")), /子会话任务报错/);
  listFails = false;
  tasks.splice(0, 1);
  await tick();
  assert.equal(ck.panel.querySelectorAll(".ekdp-ck-card.is-stalled").length, 1);
  assert.match(textOf(ck.panel.querySelector(".ekdp-ck-card.is-stalled")), /子会话任务报错/);
});

test("4N review regressions: static updated_at, clock skew, benign error fields, and threshold-aware long-running labels", () => {
  const created = nowMs - 31 * minute;
  const staticFirst = cockpit.evaluateTaskProgress(
    { task_id: "t-static", kind: "shell", status: "running", detached: true, started_at: created, updated_at: created },
    { nowMs },
  );
  assert.equal(staticFirst.level, "long_running");
  assert.equal(staticFirst.confidence, "unobservable");
  const staticSecond = cockpit.evaluateTaskProgress(
    { task_id: "t-static", kind: "shell", status: "running", detached: true, started_at: created, updated_at: created },
    { nowMs: nowMs + 6_000, observation: staticFirst.observation },
  );
  assert.equal(staticSecond.level, "long_running");

  const movedUpdated = cockpit.evaluateTaskProgress(
    { task_id: "t-upd", kind: "shell", status: "running", detached: true, started_at: created - 5 * minute, updated_at: created },
    { nowMs },
  );
  assert.equal(movedUpdated.level, "suspected_stall");
  assert.equal(movedUpdated.nextCheckMs, 15 * minute, "weak source nextCheckMs must wait for observation window instead of spinning at 1s");
  const sixSecondsLater = cockpit.evaluateTaskProgress(
    { task_id: "t-upd", kind: "shell", status: "running", detached: true, started_at: created - 5 * minute, updated_at: created },
    { nowMs: nowMs + 6_000, observation: movedUpdated.observation },
  );
  assert.equal(sixSecondsLater.level, "suspected_stall", "updated_at alone must not jump to red after 6s");
  assert.equal(sixSecondsLater.nextCheckMs, 15 * minute - 6_000);
  const fullWindowLater = cockpit.evaluateTaskProgress(
    { task_id: "t-upd", kind: "shell", status: "running", detached: true, started_at: created - 5 * minute, updated_at: created },
    { nowMs: nowMs + 15 * minute, observation: movedUpdated.observation },
  );
  assert.equal(fullWindowLater.level, "confirmed_anomaly");
  assert.equal(fullWindowLater.nextCheckMs, 0);

  const aheadCold = cockpit.evaluateTaskProgress(
    { task_id: "t-skew", kind: "shell", status: "running", detached: true, started_at: nowMs - 20 * minute, last_output_at: nowMs + 100 },
    { nowMs },
  );
  assert.equal(aheadCold.confidence, "observable");
  assert.equal(aheadCold.level, "long_running");
  const withStep = cockpit.evaluateTaskProgress(
    { task_id: "t-step", kind: "shell", status: "running", detached: true, started_at: nowMs - 20 * minute, step_count: 3 },
    { nowMs: nowMs - 16 * minute },
  );
  const aheadLater = cockpit.evaluateTaskProgress(
    { task_id: "t-step", kind: "shell", status: "running", detached: true, started_at: nowMs - 20 * minute, step_count: 3, last_output_at: nowMs + 100 },
    { nowMs, observation: withStep.observation },
  );
  assert.equal(aheadLater.level, "long_running");

  for (const benign of [
    { status_code: 200 },
    { error_code: 0 },
    { error: {} },
    { error: { code: 0, status_code: 200 } },
  ]) {
    const res = cockpit.evaluateTaskProgress(
      { task_id: "t-benign", kind: "shell", status: "running", detached: true, started_at: nowMs - 2 * minute, ...benign },
      { nowMs },
    );
    assert.equal(res.level, "long_running", `benign ${JSON.stringify(benign)} must not become error`);
  }

  const subagent16m = cockpit.evaluateTaskProgress(
    { task_id: "t-sub", kind: "agent", status: "running", detached: true, started_at: nowMs - 16 * minute },
    { nowMs },
  );
  assert.equal(subagent16m.label, "运行中");
  const customShell10m = cockpit.evaluateTaskProgress(
    { task_id: "t-custom", kind: "shell", status: "running", detached: true, started_at: nowMs - 10 * minute },
    { nowMs, shellStallMinutes: 5 },
  );
  assert.equal(customShell10m.label, "运行较久（无法探测输出活跃度）");
});

test("4N review regressions: tasks.list sequence snapshot, non-silent timer prefix, CACHE_MISS_SPIKE visibility, and Guard timeout retention", async t => {
  const tick = clock(t);
  const viewGate = deferred<unknown>();
  let viewCalls = 0;
  let tasksCalls = 0;
  const h = await mount(t, cockpit, {
    request(action) {
      if (action === "sessions.list") return [running];
      if (action === "sessions.view") {
        viewCalls += 1;
        return viewGate.promise;
      }
      if (action === "tasks.list") {
        tasksCalls += 1;
        return { tasks: [{ task_id: "t1", status: "completed", ended_at: nowMs }] };
      }
      return [];
    },
  });
  await tick();
  assert.equal(viewCalls, 1, "initial refresh must enter sessions.view");
  assert.equal(tasksCalls, 0, "tasks.list must wait for sessions.view");
  h.listeners.get("activity")!({
    type: "task.updated",
    session_id: "s1",
    payload: { task_id: "t1", status: "running", detached: true, error: "old_err", started_at: nowMs - 5 * minute },
  });
  viewGate.resolve({ session: running });
  await flush();
  assert.equal(tasksCalls, 1, "tasks.list must run after sessions.view resolves");
  assert.equal(h.panel.querySelector(".ekdp-ck-card.is-stalled"), null, "stale event before tasks.list must not overwrite completed snapshot");
  assert.ok(h.panel.querySelector(".ekdp-ck-card.is-running"), "running session must render after initial refresh");

  await h.commands.get(cockpit.COMMAND_RECEIVE_GUARD_ALERTS)!(message([
    { id: "loop-1", sessionId: "s1", sessionTitle: "后台工作", kind: "TOOL_LOOP", severity: "high", reasonCode: "tool_loop", summary: "Shell 连续失败 3 次", at: nowMs, durationMs: 60_000 },
    { id: "cache-1", sessionId: "s1", sessionTitle: "后台工作", kind: "CACHE_MISS_SPIKE", severity: "warning", summary: "缓存命中下降", at: nowMs, durationMs: 60_000 },
  ], nowMs));
  await flush();
  const loopCard = h.panel.querySelector(".ekdp-ck-card.is-stalled");
  assert.match(textOf(loopCard), /已持续 /);
  assert.doesNotMatch(textOf(loopCard), /静默 /);

  await h.commands.get(cockpit.COMMAND_RECEIVE_GUARD_ALERTS)!(message([
    { id: "cache-only", sessionId: "s1", sessionTitle: "后台工作", kind: "CACHE_MISS_SPIKE", severity: "warning", summary: "缓存命中下降", at: nowMs + 1_000, durationMs: 60_000 },
  ], nowMs + 1_000));
  await flush();
  assert.ok(h.panel.querySelector(".ekdp-ck-card.is-suspected"));
  assert.ok(h.panel.querySelector(".ekdp-ck-card.is-running"), "CACHE_MISS_SPIKE must not hide healthy running session");

  let failTasks = false;
  let failView = false;
  const approvalTask = task("t-approve", { status: "waiting_approval", interaction_id: "ap-1" });
  const silentTask = task("t-silent", { last_output_at: nowMs - 35 * minute });
  const gd = await mount(t, guard, {
    request(action) {
      if (action === "sessions.list") return [background];
      if (action === "sessions.view") {
        if (failView) throw new Error("view timeout");
        return { session: background, approvals: [{ id: "ap-1", task_id: "t-approve", toolName: "Shell" }], tasks: [approvalTask, silentTask] };
      }
      if (action === "tasks.list") {
        if (failTasks) throw new Error("tasks timeout");
        return { tasks: [approvalTask, silentTask] };
      }
      return [];
    },
  });
  const scan = gd.commands.get(guard.COMMAND_SCAN_NOW)!;
  const snap = () => gd.commands.get(guard.COMMAND_GUARD_SNAPSHOT)!() as { alerts: RecordData[] };
  await scan();
  assert.equal(snap().alerts.length, 2);
  failTasks = true;
  await scan();
  assert.equal(snap().alerts.length, 2, "tasks.list timeout must retain both approval and silent alerts");
  gd.listeners.get("activity")!({
    type: "task.updated",
    session_id: "s1",
    payload: { task_id: "t-sibling", kind: "shell", status: "running", detached: true, started_at: nowMs - minute, last_output_at: nowMs },
  });
  await flush();
  assert.equal(snap().alerts.filter(a => a.taskId === "t-silent").length, 1, "sibling event during limited coverage must not drop retained silent alert");
  gd.listeners.get("activity")!({
    type: "task.ended",
    session_id: "s1",
    payload: { task_id: "t-silent", status: "completed", ended_at: nowMs },
  });
  await flush();
  assert.equal(snap().alerts.filter(a => a.taskId === "t-silent").length, 0, "terminal event must clear retained silent alert");
  failTasks = false;
  failView = true;
  await scan();
  assert.equal(snap().alerts.filter(a => a.taskId === "t-approve").length, 1, "sessions.view timeout must retain approval alert");
  await tick(1);
});

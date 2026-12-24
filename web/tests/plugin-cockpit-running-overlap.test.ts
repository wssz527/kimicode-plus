import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";
import { FakeDocument, type FakeElement } from "./helpers/fake-dom.js";

type Row = Record<string, unknown>;
type CockpitModule = {
  activate(ctx: unknown): Promise<{ dispose(): void }>;
  classifyCockpitSessions(args: Row): Record<string, Row[]>;
  COMMAND_RECEIVE_GUARD_ALERTS: string;
  COMMAND_RECEIVE_RELAY_SNAPSHOT: string;
};

const plugin = (path: string) => new URL("../../../../plugins/" + path, import.meta.url);
const cockpit = await import(plugin("cockpit/renderer.js").href) as CockpitModule;

const MIN = 60_000;
const NOW = 1_800_000_000_000;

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

test("active main turn coexists with confirmed task errors and concerns, showing 1 running card with subtask error badge", async t => {
  const session = { id: "s-run", title: "并行总控", status: "running", phase: "running", busy: true, main_turn_active: true, updated_at: NOW - 2_000 };
  const confirmed = { task_id: "b1", agent_id: "main", kind: "shell", detached: true, status: "ended", outcome: "failed", started_at: NOW - 5 * MIN, ended_at: NOW - 4 * MIN };
  const concern = { task_id: "b2", agent_id: "main", kind: "shell", detached: true, status: "running", started_at: NOW - 18 * MIN, last_output_at: NOW - 16 * MIN };

  const res = cockpit.classifyCockpitSessions({
    nowMs: NOW,
    rawSessions: [session],
    tasksById: new Map([["s-run", [confirmed, concern]]]),
  });

  assert.equal(res.stalledOrError.length, 1);
  assert.equal(res.suspected.length, 1);
  assert.equal(res.running.length, 1);
  assert.equal(res.running[0]?.sessionId, "s-run");
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: NOW });
  const doc = new TestDocument();
  const root = doc.createElement("div");
  doc.body.append(root);
  const handle = await cockpit.activate({
    plugin: { id: "kimicode-plus.cockpit", surface: "hud" },
    storage: { async get() {}, async set() {} },
    core: { async request(method: string) {
      if (method === "sessions.list") return { items: [session] };
      if (method === "sessions.view") return { session };
      return { tasks: [confirmed, concern] };
    } },
    rightPanel: { mount({ render }: { render(node: FakeElement): () => void }) { return { dispose: render(root) }; } },
    ui: { async resizeHud(height: number, options: Row) { return { height, ...options }; } },
  });
  t.after(() => handle.dispose());
  await setImmediate();
  assert.equal(root.querySelector('[data-ekdp-hud-filter="running"]')?.textContent, "运行 1");
  assert.equal(root.querySelector('[data-ekdp-hud-filter="stalled"]')?.textContent, "异常 1");
  assert.match(textOf(root), /子任务异常 1/);
  assert.equal(res.recentIdle.length, 0);
});

test("real session error, recovering, awaiting_approval, and stale finished turn stay out of running", () => {
  const res = cockpit.classifyCockpitSessions({
    nowMs: NOW,
    rawSessions: [
      { id: "s-err", title: "错误", status: "error", phase: "error", updated_at: NOW - 1000 },
      { id: "s-rec", title: "恢复", status: "recovering", updated_at: NOW - 1000 },
      { id: "s-app", title: "审批", status: "waiting_approval", phase: "awaiting_approval", pending_interaction: "a1", updated_at: NOW - 1000 },
      { id: "s-bg-all-bad", title: "全失败后台", status: "running", phase: "background", busy: true, updated_at: NOW - 1000 },
      { id: "s-bg-healthy", title: "有健康后台", status: "running", phase: "background", busy: true, updated_at: NOW - 1000 },
      { id: "s-bg-missing", title: "缺详情后台", status: "running", phase: "background", busy: true, updated_at: NOW - 1000 },
    ],
    viewsById: new Map([["s-app", { approvals: [{ id: "a1" }] }]]),
    tasksById: new Map([
      ["s-bg-all-bad", [{ task_id: "t1", kind: "shell", detached: true, status: "ended", outcome: "failed", ended_at: NOW - 2 * MIN }]],
      ["s-bg-healthy", [
        { task_id: "t2", kind: "shell", detached: true, status: "ended", outcome: "failed", ended_at: NOW - 2 * MIN },
        { task_id: "t3", kind: "agent", detached: true, status: "running", started_at: NOW - 3 * MIN, last_activity_at: NOW - 5_000 },
      ]],
    ]),
  });

  assert.deepEqual(res.running.map(r => r.sessionId).sort(), ["s-bg-healthy", "s-bg-missing"]);
  assert.ok(res.approvals.some(a => a.sessionId === "s-app"));
  assert.ok(res.stalledOrError.some(e => e.sessionId === "s-err"));
  assert.ok(res.stalledOrError.some(e => e.sessionId === "s-rec"));
  // No abnormal session may leak into recentIdle
  for (const badId of ["s-err", "s-rec", "s-app", "s-bg-all-bad"]) {
    assert.ok(!res.recentIdle.some(i => i.sessionId === badId), `${badId} must not appear in recentIdle`);
  }
});

test("merged Guard TASK_STALLED keeps active main turn running with badge; CACHE_MISS_SPIKE does not block; session TOOL_LOOP blocks", async (t: TestContext) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: NOW });
  const doc = new TestDocument();
  const panel = doc.createElement("div");
  const floating = doc.createElement("div");
  doc.body.append(panel, floating);
  const commands = new Map<string, (args?: unknown) => unknown>();
  const sessions = [
    { id: "s1", title: "主会话一", status: "running", phase: "running", busy: true, main_turn_active: true, updated_at: NOW - 1000 },
    { id: "s2", title: "主会话二", status: "running", phase: "running", busy: true, main_turn_active: true, updated_at: NOW - 1000 },
    { id: "s3", title: "主会话三", status: "running", phase: "running", busy: true, main_turn_active: true, updated_at: NOW - 1000 },
  ];
  const handle = await cockpit.activate({
    plugin: { id: "kimicode-plus.cockpit", surface: "hud" },
    host: { features: ["hud.compact", "hud.geometry"] },
    storage: { async get() { return undefined; }, async set() {} },
    commands: {
      async register(name: string, cmd: { run(args?: unknown): unknown }) { commands.set(name, cmd.run); },
      async unregister(name: string) { commands.delete(name); },
    },
    core: {
      async request(method: string, params: Row = {}) {
        if (method === "sessions.list") return { items: sessions };
        if (method === "sessions.view") return { session: sessions.find(s => s.id === params.id), tasks: [] };
        if (method === "tasks.list") return { tasks: [] };
        return {};
      },
    },
    rightPanel: { mount({ render }: { render(node: FakeElement): () => void }) { return { dispose: render(panel) }; } },
    ui: {
      async resizeHud(height: number, options: Row) { return { height, ...options }; },
      async setAlwaysOnTop(value: boolean) { return value; },
      mount(_slot: string, render: (node: FakeElement) => () => void) { return { dispose: render(floating) }; },
    },
  });
  t.after(() => handle.dispose());
  t.mock.timers.tick(350);
  await setImmediate();
  await setImmediate();

  // Also test main-window command receiver path
  const mainDoc = new TestDocument();
  const mainPanel = mainDoc.createElement("div");
  mainDoc.body.append(mainPanel);
  const mainCmds = new Map<string, (args?: unknown) => unknown>();
  const mainHandle = await cockpit.activate({
    plugin: { id: "kimicode-plus.cockpit", surface: "main" },
    host: { features: ["hud.compact", "hud.geometry"] },
    storage: { async get() { return undefined; }, async set() {} },
    commands: {
      async register(name: string, cmd: { run(args?: unknown): unknown }) { mainCmds.set(name, cmd.run); },
      async unregister(name: string) { mainCmds.delete(name); },
    },
    core: {
      async request(method: string, params: Row = {}) {
        if (method === "sessions.list") return { items: sessions };
        if (method === "sessions.view") return { session: sessions.find(s => s.id === params.id), tasks: [] };
        if (method === "tasks.list") return { tasks: [] };
        return {};
      },
    },
    rightPanel: { mount({ render }: { render(node: FakeElement): () => void }) { return { dispose: render(mainPanel) }; } },
    ui: { async resizeHud(height: number, options: Row) { return { height, ...options }; }, async setAlwaysOnTop(v: boolean) { return v; } },
  });
  t.after(() => mainHandle.dispose());
  t.mock.timers.tick(350);
  await setImmediate();
  await setImmediate();

  mainCmds.get(cockpit.COMMAND_RECEIVE_GUARD_ALERTS)!({
    source: "kimicode-plus.guard",
    version: 1,
    updatedAt: NOW + 50,
    alerts: [
      { id: "g-task", sessionId: "s1", taskId: "bash-g1", kind: "TASK_STALLED", severity: "high", reasonCode: "error", at: NOW + 50, summary: "Guard 子任务异常", endedAtMs: NOW - 2 * MIN },
      { id: "g-cache", sessionId: "s2", kind: "CACHE_MISS_SPIKE", severity: "warning", at: NOW + 50, summary: "缓存下降" },
      { id: "g-loop", sessionId: "s3", kind: "TOOL_LOOP", severity: "high", at: NOW + 50, summary: "工具循环" },
    ],
  });
  await setImmediate();

  const runningIds = mainPanel.querySelectorAll(".ekdp-ck-card.is-running").map(el => el.getAttribute("data-ekdp-session-id"));
  assert.deepEqual(runningIds.sort(), ["s1", "s2"]);
  const s1RunCard = mainPanel.querySelector('.ekdp-ck-card.is-running[data-ekdp-session-id="s1"]')!;
  assert.match(textOf(s1RunCard), /子任务异常\s*1/);
  // s3 has session-level TOOL_LOOP -> must be excluded from running
  assert.equal(mainPanel.querySelector('.ekdp-ck-card.is-running[data-ekdp-session-id="s3"]'), null);
});

test("P1-13 blocked/waiting background tasks are not healthy; stale view main_turn_active cannot override newer list; fresh status=running coexists with failed task", () => {
  const blockedBg = cockpit.classifyCockpitSessions({
    nowMs: NOW,
    rawSessions: [{ id: "s-blk", title: "受阻后台", status: "idle", phase: "background", updated_at: NOW - 1000 }],
    tasksById: new Map([["s-blk", [{ task_id: "b1", kind: "shell", detached: true, status: "blocked", started_at: NOW - 5 * MIN }]]]),
  });
  assert.equal(blockedBg.running.length, 0, "blocked background task must not count as healthy running");

  const staleView = cockpit.classifyCockpitSessions({
    nowMs: NOW,
    rawSessions: [{ id: "s-stale", title: "无phase新列表", status: "idle", busy: true, main_turn_active: false, updated_at: NOW }],
    viewsById: new Map([["s-stale", { session: { id: "s-stale", main_turn_active: true, updated_at: NOW - 10 * MIN } }]]),
    tasksById: new Map([["s-stale", [{ task_id: "f1", kind: "shell", detached: true, status: "ended", outcome: "failed", started_at: NOW - 5 * MIN, ended_at: NOW - 4 * MIN }]]]),
  });
  assert.equal(staleView.running.length, 0, "stale view main_turn_active must not override newer list");

  for (const age of [10 * MIN, 0]) {
    const res = cockpit.classifyCockpitSessions({
      nowMs: NOW, rawSessions: [{ id: "age", busy: true, main_turn_active: false, updated_at: NOW }],
      viewsById: new Map([["age", { session: { id: "age", phase: "running", updated_at: NOW - age } }]]),
      tasksById: new Map([["age", [{ task_id: "x", detached: true, status: "ended", outcome: "failed", ended_at: NOW - MIN }]]]),
    });
    assert.equal(res.stalledOrError.length, 1);
    assert.equal(res.running.length, age === 0 ? 1 : 0, "A11 phase freshness");
  }
  const freshRunning = cockpit.classifyCockpitSessions({
    nowMs: NOW,
    rawSessions: [{ id: "s-fr", title: "新鲜运行", status: "running", updated_at: NOW - 1000 }],
    tasksById: new Map([["s-fr", [{ task_id: "f2", kind: "shell", detached: true, status: "ended", outcome: "failed", started_at: NOW - 5 * MIN, ended_at: NOW - 4 * MIN }]]]),
  });
  assert.equal(freshRunning.running.length, 1, "fresh explicit status=running must coexist with failed task");
});

test("P1-14 and P2-02 snoozing blocking issues does not resurrect running or Relay synthetic running; ignoring last local error returns session to recentIdle", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: NOW });
  const doc = new TestDocument();
  const panel = doc.createElement("div");
  doc.body.append(panel);
  const cmds = new Map<string, (args?: unknown) => unknown>();
  const sessions = [
    { id: "s-loop", title: "循环会话", status: "running", phase: "running", busy: true, main_turn_active: true, updated_at: NOW - 1000 },
    { id: "s-bg-only", title: "单后台", status: "idle", phase: "background", updated_at: NOW - 1000 },
    { id: "s-err-relay", title: "错误接力", status: "error", phase: "error", updated_at: NOW - 1000 },
    { id: "s-idle-bg", title: "可回空闲", status: "idle", phase: "background", updated_at: NOW - 5000 },
  ];
  const handle = await cockpit.activate({
    plugin: { id: "kimicode-plus.cockpit", surface: "main" },
    storage: { async get() { return undefined; }, async set() {} },
    commands: {
      async register(name: string, cmd: { run(args?: unknown): unknown }) { cmds.set(name, cmd.run); },
      async unregister(name: string) { cmds.delete(name); },
    },
    core: {
      async request(method: string, params: Row = {}) {
        if (method === "sessions.list") return { items: sessions };
        if (method === "sessions.view") return { session: sessions.find(s => s.id === params.id), tasks: [] };
        if (method === "tasks.list") {
          if (params.id === "s-bg-only") return { tasks: [{ task_id: "bg1", agent_id: "main", kind: "shell", detached: true, status: "running", started_at: NOW - 5 * MIN }] };
          if (params.id === "s-idle-bg") return { tasks: [{ task_id: "bg-end", agent_id: "main", kind: "shell", detached: true, status: "ended", outcome: "failed", started_at: NOW - 6 * MIN, ended_at: NOW - 5 * MIN }] };
          return { tasks: [] };
        }
        return {};
      },
    },
    rightPanel: { mount({ render }: { render(node: FakeElement): () => void }) { return { dispose: render(panel) }; } },
    ui: { async resizeHud(h: number, o: Row) { return { height: h, ...o }; }, async setAlwaysOnTop(v: boolean) { return v; } },
  });
  t.after(() => handle.dispose());
  await setImmediate();
  await setImmediate();
  t.mock.timers.tick(350);
  await setImmediate();
  await setImmediate();

  // Guard TOOL_LOOP on s-loop + Guard confirmed silent on s-bg-only
  cmds.get(cockpit.COMMAND_RECEIVE_GUARD_ALERTS)!({
    source: "kimicode-plus.guard",
    version: 1,
    updatedAt: NOW + 50,
    alerts: [
      { id: "g-loop", sessionId: "s-loop", kind: "TOOL_LOOP", severity: "high", at: NOW + 50, summary: "循环" },
      { id: "g-bg", sessionId: "s-bg-only", taskId: "bg1", kind: "TASK_STALLED", severity: "high", reasonCode: "silent", at: NOW + 50, summary: "静默确认" },
    ],
  });
  await setImmediate();
  assert.equal(panel.querySelector('.ekdp-ck-card.is-running[data-ekdp-session-id="s-bg-only"]'), null, "single bg task confirmed anomalous by Guard must not stay running");

  // Relay running on errored session s-err-relay
  cmds.get(cockpit.COMMAND_RECEIVE_RELAY_SNAPSHOT)!({
    source: "kimicode-plus.relay",
    version: 1,
    updatedAt: NOW + 60,
    run: { id: "r1", sessionId: "s-err-relay", status: "running", stageIndex: 0, stageCount: 2, stageName: "阶段", goal: "接力", startedAtMs: NOW - 1000, summary: "跑" },
  });
  await setImmediate();

  // Snooze TOOL_LOOP on s-loop and error on s-err-relay -> neither may resurrect as running!
  for (const sid of ["s-loop", "s-err-relay", "s-bg-only", "s-idle-bg"]) {
    const cards = () => panel.querySelectorAll(".ekdp-ck-card.is-stalled").filter(row => row.getAttribute("data-ekdp-session-id") === sid);
    assert.equal(cards().length, 1);
    const action = sid === "s-idle-bg" ? "dismiss-issue" : "snooze-issue";
    const button = cards()[0].querySelector('[data-ekdp-hud-action="' + action + '"]');
    assert.ok(button, sid);
    button.click();
    await setImmediate();
    assert.equal(cards().length, 0);
  }
  assert.equal(panel.querySelectorAll(".ekdp-ck-recent-row").length, 1);
  assert.match(textOf(panel.querySelector(".ekdp-ck-recent-row")), /可回空闲/);
  cmds.get(cockpit.COMMAND_RECEIVE_RELAY_SNAPSHOT)!({
    source: "kimicode-plus.relay", version: 1, updatedAt: NOW + 100,
    run: { id: "r2", sessionId: "s-idle-bg", status: "failed", stageIndex: 0, stageCount: 2, goal: "测试", summary: "合成失败" },
  });
  await setImmediate();
  assert.equal(panel.querySelectorAll(".ekdp-ck-card.is-stalled").length, 1);
  assert.equal(panel.querySelectorAll(".ekdp-ck-recent-row").length, 0);
  assert.equal(panel.querySelector('.ekdp-ck-card.is-running[data-ekdp-session-id="s-loop"]'), null, "snoozed TOOL_LOOP must not turn session running");
  assert.equal(panel.querySelector('.ekdp-ck-card.is-running[data-ekdp-session-id="s-err-relay"]'), null, "snoozed error session must not get synthetic Relay running card");
});

test("P1-02 newer awaiting_approval view and pending event surface approval even when list still says phase=running", () => {
  const res = cockpit.classifyCockpitSessions({
    nowMs: NOW,
    rawSessions: [{ id: "s-wait", title: "等待确认", status: "running", phase: "running", busy: true, main_turn_active: true, updated_at: NOW - 5_000 }],
    viewsById: new Map([["s-wait", {
      session: { id: "s-wait", status: "waiting_approval", phase: "awaiting_approval", updated_at: NOW - 1_000 },
      approvals: [{ id: "a-new", toolName: "Shell", kind: "approval", detail: "待确认" }],
    }]]),
    viewFetchedAtById: new Map([["s-wait", NOW - 500]]),
    activityById: new Map([["s-wait", {
      pending: new Map([["a-new", { kind: "approval", toolName: "Shell", sinceMs: NOW - 1_000, publishedMs: NOW - 1_000, receivedMs: NOW - 900 }]]),
      endedIds: new Map(),
      optimisticApprovals: new Map(),
    }]]),
  });
  assert.equal(res.approvals.length, 1, "newer awaiting_approval view must surface approval");
  assert.equal(res.running.length, 0, "session with newer active approval must not stay in running");
});

test("A11 untimed running detail requires current fetch and matching turn", () => {
  const list = { id: "current", updated_at: NOW - 1000, turn_id: "new", busy: true, main_turn_active: false };
  for (const [fetched, turn, count] of [[NOW, "new", 1], [NOW - 2000, "new", 0], [0, "new", 0], [NOW, "old", 0]] as const) {
    const result = cockpit.classifyCockpitSessions({
      rawSessions: [list], nowMs: NOW, viewsById: new Map([[list.id, { session: { ...list, updated_at: undefined, phase: "running", turn_id: turn } }]]),
      viewFetchedAtById: new Map([[list.id, fetched]]),
      tasksById: new Map([[list.id, [{ task_id: "ended", detached: true, status: "ended", outcome: "failed", ended_at: NOW - MIN }]]]),
    });
    assert.equal(result.stalledOrError.length, 1);
    assert.equal(result.running.length, count, String(fetched) + turn);
  }
});

test("R4 P2-04 weak busy cannot promote a blocked or waiting task to a main turn", () => {
  for (const status of ["blocked", "waiting", "paused", "waiting_interaction"]) {
    const blocked = { task_id: "blocked", detached: true, status, started_at: NOW - 500 };
    const healthy = { ...blocked, task_id: "healthy", status: "running" };
    const count = (patch: Row, tasks = [blocked]) => cockpit.classifyCockpitSessions({
      nowMs: NOW, rawSessions: [{ id: "compat", busy: true, main_turn_active: false, ...patch }],
      tasksById: new Map([["compat", tasks]]),
    }).running.length;
    assert.equal(count({}), 0, status);
    assert.equal(count({ status: "background" }), 0);
    assert.equal(count({ phase: "background" }), 0);
    assert.equal(count({ main_turn_active: true }), 1);
    assert.equal(count({}, [blocked, healthy]), 1);
  }
});

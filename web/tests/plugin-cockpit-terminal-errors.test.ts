import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";
import { FakeDocument, type FakeElement } from "./helpers/fake-dom.js";

type Row = Record<string, unknown>;
type CockpitModule = {
  activate(ctx: unknown): Promise<{ dispose(): void }>;
  classifyCockpitSessions(args: Row): Record<string, Row[]>;
  STORAGE_HUD_COLLAPSED: string;
};

const plugin = (path: string) => new URL("../../../../plugins/" + path, import.meta.url);
const cockpit = await import(plugin("cockpit/renderer.js").href) as CockpitModule;

const MIN = 60_000;
const BASE_NOW = 1_800_000_000_000;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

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

function makeSubagentTask(id: string, startedAtMs = BASE_NOW - 8 * MIN) {
  return {
    task_id: id,
    agent_id: `sub-${id}`,
    child_agent_id: `sub-${id}`,
    kind: "agent",
    detached: true,
    status: "running",
    started_at: startedAtMs,
    last_activity_at: BASE_NOW - 5_000,
    description: `合成子代理 ${id}`,
  };
}

function makeSanitizedFailedBashEvent(id: string, endedAtMs: number, startedAtMs = endedAtMs - 10_000) {
  return {
    type: "task.ended",
    session_id: "sess-syn-1",
    agent_id: "main",
    payload: {
      task_id: id,
      agent_id: "main",
      kind: "shell",
      detached: true,
      status: "ended",
      outcome: "failed",
      started_at: startedAtMs,
      ended_at: endedAtMs,
      at: endedAtMs,
    },
  };
}

interface MountOpts {
  now?: number;
  sessions?: Row[];
  storage?: Row;
  request?: (method: string, params: Row) => unknown;
}

async function mountHud(t: TestContext, opts: MountOpts = {}) {
  const startNow = opts.now ?? BASE_NOW;
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: startNow });
  const doc = new TestDocument();
  const panel = doc.createElement("div");
  const floating = doc.createElement("div");
  doc.body.append(panel, floating);
  const storage = new Map<string, unknown>(Object.entries({ pollSeconds: 60, ...opts.storage }));
  const listeners = new Map<string, (event: Row) => void>();
  const sessions = opts.sessions ?? [
    { id: "sess-syn-1", title: "合成主会话", status: "running", phase: "running", busy: true, main_turn_active: true, turn_id: "turn-1", updated_at: startNow - 2_000 },
  ];
  const handle = await cockpit.activate({
    plugin: { id: "kimicode-plus.cockpit", surface: "hud" },
    host: { features: ["hud.compact", "hud.geometry"] },
    storage: {
      async get(key: string) { return storage.get(key); },
      async set(key: string, value: unknown) { storage.set(key, value); },
    },
    events: {
      on(name: string, cb: (event: Row) => void) {
        listeners.set(name, cb);
        return { dispose() { listeners.delete(name); } };
      },
    },
    core: {
      async request(method: string, params: Row = {}) {
        const custom = opts.request?.(method, params);
        if (custom !== undefined) return custom;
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
  const tick = async (ms = 0) => {
    t.mock.timers.tick(ms);
    await setImmediate();
  };
  await tick(350);
  await tick(50);
  const root = panel.querySelector(".ekdp-ck-root")!;
  const emitActivity = (event: Row) => listeners.get("activity")!(event);
  const pillText = (name: string) => root.querySelector(`[data-ekdp-hud-filter="${name}"]`)?.textContent || "";
  return { root, doc, storage, tick, emitActivity, pillText, handle, sessions };
}

test("7 sanitized failed bash events + 6 running subagents: 404 keeps 7/1 while fresh, clean snapshot clears to 0/1, 20m TTL expires to 0/1", async t => {
  const subs = Array.from({ length: 6 }, (_, i) => makeSubagentTask(`sub-${i + 1}`));
  let tasksMode: "404" | "clean" = "404";
  const h = await mountHud(t, {
    request(method) {
      if (method === "sessions.view") return { session: { id: "sess-syn-1", title: "合成主会话", status: "running", phase: "running", busy: true, main_turn_active: true, updated_at: BASE_NOW - 1000 }, tasks: subs };
      if (method === "tasks.list") {
        if (tasksMode === "404") {
          const err = new Error("Not Found") as Error & { status?: number };
          err.status = 404;
          throw err;
        }
        return { tasks: subs };
      }
      return undefined;
    },
  });

  // 7 sanitized task.ended failures aged 3m12s .. 5m36s
  const ages = [336_000, 305_000, 278_000, 248_000, 233_000, 210_000, 192_000];
  ages.forEach((age, i) => {
    h.emitActivity(makeSanitizedFailedBashEvent(`bash-f${i + 1}`, BASE_NOW - age));
  });
  await h.tick(350);
  await h.tick(50);

  assert.equal(h.pillText("stalled"), "异常 7");
  assert.equal(h.pillText("running"), "运行 1");

  // Clean authoritative snapshot removes stale events cleanly
  tasksMode = "clean";
  h.emitActivity({ type: "turn.updated", session_id: "sess-syn-1", payload: { at: BASE_NOW + 1_000 } });
  await h.tick(350);
  await h.tick(50);
  assert.equal(h.pillText("stalled"), "异常 0");
  assert.equal(h.pillText("running"), "运行 1");

  // Re-emit fresh failure, switch back to 404, verify 20m TTL expires it proactively without needing network
  tasksMode = "404";
  h.emitActivity(makeSanitizedFailedBashEvent("bash-ttl-1", BASE_NOW + 2_000));
  await h.tick(350);
  assert.equal(h.pillText("stalled"), "异常 1");
  await h.tick(20 * MIN + 5_000);
  assert.equal(h.pillText("stalled"), "异常 0");
  assert.equal(h.pillText("running"), "运行 1");
});

test("348ms task result notification and keepalive probe never hide failure early; simple TTL governs hiding", () => {
  const failAt = BASE_NOW - 4 * MIN;
  const failedTask = {
    task_id: "bash-early",
    agent_id: "main",
    kind: "shell",
    detached: true,
    status: "ended",
    outcome: "failed",
    started_at: failAt - 5_000,
    ended_at: failAt,
  };
  const session = { id: "sess-1", title: "合成会话", status: "running", phase: "running", busy: true, main_turn_active: true, updated_at: BASE_NOW };

  // Notification turn (origin.kind=task) 348ms after failure and keepalive probe must NOT archive it
  const viewWithNoise = {
    session,
    turns: [
      { turn_id: "t-task-note", origin: { kind: "task" }, started_at: failAt + 348, status: "completed", steps: [{ ended_at: failAt + 1_000 }] },
      { turn_id: "t-probe", origin: { kind: "keepalive_probe" }, started_at: failAt + 10_000, status: "completed", steps: [{ ended_at: failAt + 11_000 }] },
    ],
  };
  const resNoise = cockpit.classifyCockpitSessions({
    nowMs: BASE_NOW,
    rawSessions: [session],
    viewsById: new Map([["sess-1", viewWithNoise]]),
    tasksById: new Map([["sess-1", [failedTask]]]),
  });
  assert.equal(resNoise.stalledOrError.length, 1);
  assert.equal(resNoise.running.length, 1);

  // Within 3 minutes, even a real subsequent main turn keeps it visible
  const resMin = cockpit.classifyCockpitSessions({
    nowMs: failAt + 2 * MIN,
    rawSessions: [session],
    viewsById: new Map([["sess-1", {
      session,
      turns: [{ turn_id: "t-main-2", started_at: failAt + 30_000, status: "running", steps: [{ ended_at: failAt + 60_000 }] }],
    }]]),
    tasksById: new Map([["sess-1", [failedTask]]]),
  });
  assert.equal(resMin.stalledOrError.length, 1);

  // Without progress inference, even a real subsequent main turn keeps it visible until 20m TTL
  const resBeforeTtl = cockpit.classifyCockpitSessions({
    nowMs: failAt + 10 * MIN,
    rawSessions: [session],
    viewsById: new Map([["sess-1", {
      session,
      turns: [{ turn_id: "t-main-2", started_at: failAt + 30_000, status: "running", steps: [{ ended_at: failAt + 90_000 }] }],
    }]]),
    tasksById: new Map([["sess-1", [failedTask]]]),
  });
  assert.equal(resBeforeTtl.stalledOrError.length, 1);
  const resArchived = cockpit.classifyCockpitSessions({
    nowMs: failAt + 21 * MIN,
    rawSessions: [session],
    viewsById: new Map([["sess-1", {
      session,
      turns: [{ turn_id: "t-main-2", started_at: failAt + 30_000, status: "running", steps: [{ ended_at: failAt + 90_000 }] }],
    }]]),
    tasksById: new Map([["sess-1", [failedTask]]]),
  });
  assert.equal(resArchived.stalledOrError.length, 0);
  assert.equal(resArchived.running.length, 1);
});

test("terminal timestamps support seconds, milliseconds, ISO; reject future timestamps; missing times use bounded first-seen without renewal", async t => {
  const isoEnded = new Date(BASE_NOW - 21 * MIN).toISOString();
  const secEnded = Math.floor((BASE_NOW - 22 * MIN) / 1000);
  const futureEnded = BASE_NOW + 60 * MIN;
  const session = { id: "sess-ts", title: "时间边界", status: "running", phase: "running", busy: true, main_turn_active: true, updated_at: BASE_NOW };

  const res = cockpit.classifyCockpitSessions({
    nowMs: BASE_NOW,
    rawSessions: [session],
    tasksById: new Map([["sess-ts", [
      { task_id: "t-iso", kind: "shell", detached: true, status: "ended", outcome: "failed", ended_at: isoEnded },
      { task_id: "t-sec", kind: "shell", detached: true, status: "ended", outcome: "failed", ended_at: secEnded },
      { task_id: "t-future", kind: "shell", detached: true, status: "ended", outcome: "failed", ended_at: futureEnded },
      { task_id: "t-missing", kind: "shell", detached: true, status: "ended", outcome: "failed" },
    ]]]),
  });
  // ISO (21m ago) and sec (22m ago) expired; future (rejected -> falls back to firstSeen) and missing (firstSeen=now) stay visible
  assert.deepEqual(res.stalledOrError.map(i => i.taskId).sort(), ["t-future", "t-missing"]);

  // Active running task with error signal, approval, quota, rate_limited, tool_loop must NOT expire via terminal TTL
  const nonExpiring = cockpit.classifyCockpitSessions({
    nowMs: BASE_NOW + 60 * MIN,
    rawSessions: [session],
    tasksById: new Map([["sess-ts", [
      { task_id: "t-run-err", kind: "shell", detached: true, status: "running", error: "transient", started_at: BASE_NOW - 5 * MIN },
      { task_id: "t-retry", kind: "shell", detached: true, status: "retrying", error: "429", started_at: BASE_NOW - 5 * MIN },
      { task_id: "t-quota", kind: "shell", detached: true, status: "ended", state_reason: "quota_exhausted", ended_at: BASE_NOW - 25 * MIN },
      { task_id: "t-loop", kind: "shell", detached: true, status: "ended", toolLoop: true, ended_at: BASE_NOW - 25 * MIN },
    ]]]),
  });
  assert.deepEqual(nonExpiring.stalledOrError.map(i => i.taskId).sort(), ["t-loop", "t-quota", "t-run-err"]);

  // Same taskId reused with newer started_at switches instance cleanly and does not leak old ended_at
  const reused = cockpit.classifyCockpitSessions({
    nowMs: BASE_NOW,
    rawSessions: [session],
    viewsById: new Map([["sess-ts", { session, tasks: [{ task_id: "bash-reuse", kind: "shell", detached: true, status: "ended", outcome: "failed", started_at: BASE_NOW - 10 * MIN, ended_at: BASE_NOW - 9 * MIN }] }]]),
    tasksById: new Map([["sess-ts", [{ task_id: "bash-reuse", kind: "shell", detached: true, status: "running", started_at: BASE_NOW - 20_000 }]]]),
  });
  assert.equal(reused.stalledOrError.length, 0);
  assert.equal(reused.running.length, 1);
  assert.equal(reused.running[0]?.activeTaskCount, 1);
  void t;
  void deferred;
});

test("dual failure (view + tasks.list fail) preserves sanitized events, in-flight event survives, message-only IDs never create cards", async t => {
  let failBoth = true;
  let holdTasks = deferred<unknown>();
  let hold = false;
  const h = await mountHud(t, {
    request(method) {
      if (method === "sessions.view") {
        if (failBoth) throw new Error("view down");
        return { session: { id: "sess-syn-1", status: "running", phase: "running", busy: true, main_turn_active: true }, messages: [{ role: "assistant", text: "bash-msg-only failed" }], tasks: [] };
      }
      if (method === "tasks.list") {
        if (failBoth) throw new Error("tasks down");
        return hold ? holdTasks.promise : { tasks: [] };
      }
      return undefined;
    },
  });

  // Only mentioned in messages -> 0 errors
  failBoth = false;
  h.emitActivity({ type: "turn.updated", session_id: "sess-syn-1", payload: { at: BASE_NOW + 100 } });
  await h.tick(350);
  assert.equal(h.pillText("stalled"), "异常 0");

  // Dual failure keeps sanitized event
  failBoth = true;
  const previous = makeSanitizedFailedBashEvent("bash-df", BASE_NOW + 200);
  h.emitActivity({ ...previous, payload: { ...previous.payload, description: "前一故障" } });
  await h.tick(350);
  assert.equal(h.pillText("stalled"), "异常 1");

  assert.match(textOf(h.root), /前一故障/);

  // Event arriving during in-flight tasks.list survives into next render
  failBoth = false;
  hold = true;
  h.emitActivity({ type: "turn.updated", session_id: "sess-syn-1", payload: { at: BASE_NOW + 500 } });
  await h.tick(350);
  const next = makeSanitizedFailedBashEvent("bash-inflight", BASE_NOW + 600);
  h.emitActivity({ ...next, payload: { ...next.payload, description: "在途故障" } });
  holdTasks.resolve({ tasks: [] });
  await h.tick(50);
  assert.equal(h.pillText("stalled"), "异常 1");

  assert.match(textOf(h.root), /在途故障/);
  assert.doesNotMatch(textOf(h.root), /前一故障/);

  // Agent-targeted task.list replacement clears old event for that agent only
  hold = false;
  h.emitActivity({ type: "task.list", session_id: "sess-syn-1", agent_id: "main", payload: { tasks: [] } });
  await h.tick(350);
  assert.equal(h.pillText("stalled"), "异常 0");
  holdTasks = deferred<unknown>();
});

test("idle hides task error temporarily, list request failure keeps disconnected/error state", async t => {
  let status: "running" | "idle" | "fail-list" = "running";
  let task = { ...makeSanitizedFailedBashEvent("t1", BASE_NOW - MIN).payload, description: "此前失败" };
  const h = await mountHud(t, {
    request(method) {
      if (method === "sessions.list") {
        if (status === "fail-list") throw new Error("core unreachable");
        return { items: [{ id: "sess-syn-1", title: "合成主会话", status, phase: status, updated_at: BASE_NOW }] };
      }
      if (method === "tasks.list") return { tasks: [task] };
      return undefined;
    },
  });
  assert.equal(h.pillText("stalled"), "异常 1");
  assert.match(textOf(h.root), /此前失败/);
  const refresh = async () => {
    h.emitActivity({ type: "turn.updated", session_id: "sess-syn-1", payload: { at: Date.now() } });
    await h.tick(350);
  };
  status = "idle";
  await refresh();
  assert.equal(h.pillText("stalled"), "异常 0");
  assert.doesNotMatch(textOf(h.root), /此前失败/);
  status = "fail-list";
  h.emitActivity({ type: "task.ended", session_id: "sess-syn-1", payload: task });
  await refresh();
  assert.ok(textOf(h.root).includes("重试") || textOf(h.root).includes("未连接"));
  assert.doesNotMatch(textOf(h.root), /此前失败/);
  status = "running";
  task = { ...makeSanitizedFailedBashEvent("t2", BASE_NOW).payload, description: "恢复后失败" };
  await refresh();
  assert.equal(h.pillText("stalled"), "异常 1");
  assert.match(textOf(h.root), /恢复后失败/);
  assert.doesNotMatch(textOf(h.root), /此前失败/);
});

test("P1-03 late ended frame with empty startedAt or older runId never overwrites newer running task", async t => {
  let viewTasks: Row[] = [
    { task_id: "t-r", agent_id: "main", kind: "shell", detached: true, status: "running", run_id: "r-new", started_at: BASE_NOW - 2 * MIN, description: "新执行描述" },
  ];
  const h = await mountHud(t, {
    request(method) {
      if (method === "sessions.list") return { items: [{ id: "sess-syn-1", title: "合成主会话", status: "running", phase: "background", busy: true, main_turn_active: false, updated_at: BASE_NOW - 1000 }] };
      if (method === "sessions.view") return { session: { id: "sess-syn-1", title: "合成主会话", status: "running", phase: "background", updated_at: BASE_NOW - 1000 }, tasks: viewTasks };
      if (method === "tasks.list") throw Object.assign(new Error("404"), { status: 404 });
      return undefined;
    },
  });
  assert.equal(h.pillText("stalled"), "异常 0");
  assert.equal(h.pillText("running"), "运行 1");

  // Late task.ended with empty startedAt and older endedAt must NOT overwrite running task.
  h.emitActivity({
    type: "task.ended",
    session_id: "sess-syn-1",
    agent_id: "main",
    payload: { task_id: "t-r", startedAt: "", endedAt: BASE_NOW - 10 * MIN, status: "ended", outcome: "failed", detached: true },
  });
  await h.tick(350);
  assert.equal(h.pillText("stalled"), "异常 0", "late ended frame without startedAt must be ignored");

  // Late task.ended with different older runId must also be ignored.
  h.emitActivity({
    type: "task.ended",
    session_id: "sess-syn-1",
    agent_id: "main",
    payload: { task_id: "t-r", run_id: "r-old", started_at: BASE_NOW - 15 * MIN, ended_at: BASE_NOW - 12 * MIN, status: "ended", outcome: "failed", detached: true },
  });
  await h.tick(350);
  assert.equal(h.pillText("stalled"), "异常 0", "older runId ended frame must not replace newer run");
  for (const timing of [
    { startedAt: "", endedAt: BASE_NOW - 2 * MIN - 1000 },
    { run_id: "r-old", started_at: BASE_NOW - 2 * MIN, ended_at: BASE_NOW - 2 * MIN + 500 },
  ]) {
    h.emitActivity({ type: "task.ended", session_id: "sess-syn-1", agent_id: "main",
      payload: { task_id: "t-r", ...timing, status: "ended", outcome: "failed", detached: true } });
    await h.tick(350);
    assert.equal(h.pillText("stalled"), "异常 0", JSON.stringify(timing));
    assert.equal(h.pillText("running"), "运行 1");
  }
});

test("P1-04 error text, phase=failed, waiting_interaction, status/outcome conflict, and invalid endedAt do not grant terminal eligibility", async () => {
  const cases: Array<[string, Row]> = [
    ["phase-only", { task_id: "b1", detached: true, phase: "failed", started_at: BASE_NOW - 2 * MIN }],
    ["error-text-only", { task_id: "b2", detached: true, error: "error", started_at: BASE_NOW - 2 * MIN }],
    ["waiting-interaction", { task_id: "b3", detached: true, status: "waiting_interaction", error: "failed", started_at: BASE_NOW - 2 * MIN }],
    ["conflict-outcome-completed", { task_id: "b4", detached: true, status: "failed", outcome: "completed", started_at: BASE_NOW - 2 * MIN }],
    ["future-endedAt", { task_id: "b5", detached: true, error: "transient", started_at: BASE_NOW - MIN, ended_at: BASE_NOW + 2 * MIN }],
    ["before-start-endedAt", { task_id: "b6", detached: true, error: "transient", started_at: BASE_NOW - MIN, ended_at: BASE_NOW - 4 * MIN }],
  ];
  for (const [label, task] of cases) {
    const res = cockpit.classifyCockpitSessions({
      nowMs: BASE_NOW,
      rawSessions: [{ id: "s1", title: "合成", status: "running", phase: "running", busy: true, main_turn_active: true, updated_at: BASE_NOW }],
      tasksById: new Map([["s1", [task]]]),
    });
    assert.equal(res.stalledOrError.length, 1, label);
    for (const issue of res.stalledOrError) {
      assert.equal(Boolean(issue.terminalError), false, `${label} must NOT be classified as definitely terminal error`);
    }
  }
});

const hiddenStores = await import(plugin("cockpit-src/src/state/ignored-issues.js").href);
function newHiddenStore() {
  return hiddenStores.createIssueHiddenStore({ ctx: { storage: {
    async get() { return undefined; }, async compareAndSet() { return { swapped: true }; },
  } } });
}

test("P1-05 running updatedAt never expires or renews terminal error; completing endedAt keeps hidden state", async t => {
  const session = { id: "s1", title: "合成", status: "running", phase: "running", busy: true, main_turn_active: true, updated_at: BASE_NOW };
  const taskNoEnd = { task_id: "t-upd", agent_id: "main", kind: "shell", detached: true, status: "ended", outcome: "failed", started_at: BASE_NOW - 40 * MIN, updated_at: BASE_NOW - 25 * MIN };
  const res1 = cockpit.classifyCockpitSessions({ nowMs: BASE_NOW, rawSessions: [session], tasksById: new Map([["s1", [taskNoEnd]]]) });
  assert.equal(res1.stalledOrError.length, 1, "running-era updated_at must not immediately expire a freshly observed failure");

  // Completing endedAt after archival must keep the same instance archived instead of resurrecting.
  const hiddenStore = hiddenStores.createIssueHiddenStore({ ctx: { storage: {
    async get() { return undefined; }, async compareAndSet() { return { swapped: true }; },
  } } });
  t.after(() => hiddenStore.dispose());
  const startedAt = BASE_NOW - 6 * MIN;
  const taskBeforeEnd = { task_id: "t-arch", agent_id: "main", kind: "shell", detached: true, status: "ended", outcome: "failed", started_at: startedAt };
  cockpit.classifyCockpitSessions({
    nowMs: BASE_NOW - 4 * MIN,
    rawSessions: [session],
    tasksById: new Map([["s1", [taskBeforeEnd]]]),
    hiddenStore,
  });
  const viewWithProgress = {
    session,
    turns: [{
      turn_id: "t-next",
      origin: { kind: "user" },
      agent_id: "main",
      status: "completed",
      outcome: "completed",
      started_at: BASE_NOW - 2 * MIN,
      ended_at: BASE_NOW - MIN,
    }],
  };
  const resBeforeTtl = cockpit.classifyCockpitSessions({
    nowMs: BASE_NOW,
    rawSessions: [session],
    viewsById: new Map([["s1", viewWithProgress]]),
    viewFetchedAtById: new Map([["s1", BASE_NOW]]),
    tasksById: new Map([["s1", [taskBeforeEnd]]]),
    hiddenStore,
  });
  assert.equal(resBeforeTtl.stalledOrError.length, 1, "without early main-turn progress inference, item stays visible until TTL");

  const resArch = cockpit.classifyCockpitSessions({
    nowMs: BASE_NOW + 17 * MIN,
    rawSessions: [session],
    viewsById: new Map([["s1", viewWithProgress]]),
    viewFetchedAtById: new Map([["s1", BASE_NOW]]),
    tasksById: new Map([["s1", [taskBeforeEnd]]]),
    hiddenStore,
  });
  assert.equal(resArch.stalledOrError.length, 0, "auto-expires after simple 20m TTL from firstSeen");

  const taskWithEnd = { ...taskBeforeEnd, ended_at: BASE_NOW - 4 * MIN };
  const resAfterEnd = cockpit.classifyCockpitSessions({
    nowMs: BASE_NOW + 17 * MIN + 1000,
    rawSessions: [session],
    tasksById: new Map([["s1", [taskWithEnd]]]),
    hiddenStore,
  });
  assert.equal(resAfterEnd.stalledOrError.length, 0, "completing endedAt on hidden instance must not resurrect it");
});

test("P1-06 failed steps, kind=task turns, step.task_id, and steps before turn start never archive early; list turnId does not block real new turn", () => {
  const failureAt = BASE_NOW - 4 * MIN;
  const session = { id: "s1", title: "合成", status: "running", phase: "running", busy: true, main_turn_active: true, turn_id: "t-new", updated_at: BASE_NOW };
  const failedTask = { task_id: "t-fail", agent_id: "main", kind: "shell", detached: true, status: "ended", outcome: "failed", started_at: failureAt - 10_000, ended_at: failureAt };

  const badTurns: Array<[string, Row]> = [
    ["failed-step", { turn_id: "t2", status: "failed", error: "boom", started_at: failureAt + 348, steps: [{ outcome: "failed", started_at: failureAt + 500 }] }],
    ["only-step-failed", { status: "running", started_at: failureAt + 348, steps: [{ outcome: "failed", started_at: failureAt + 500 }] }],
    ["string-prompt-origin", { promptOrigin: "task", kind: "user", status: "completed", started_at: failureAt + 348 }],
    ["origin-type", { origin: { kind: "user", type: "notification" }, status: "completed", started_at: failureAt + 348 }],
    ["mixed-origin", { origin: { kind: "user" }, kind: "task", status: "completed", started_at: failureAt + 348 }],
    ["heartbeat", { status: "running", started_at: failureAt + 348, steps: [{ kind: "heartbeat", updated_at: failureAt + 500 }] }],
    ["step-source", { status: "running", started_at: failureAt + 348, steps: [{ origin: { kind: "user" }, type: "keepalive_probe", started_at: failureAt + 500 }] }],
    ["kind-task", { turn_id: "t3", kind: "task", status: "completed", started_at: failureAt + 1000, ended_at: failureAt + 2000 }],
    ["step-task-id", { turn_id: "t4", status: "running", started_at: failureAt + 1000, steps: [{ task_id: "child", started_at: failureAt + 2000 }] }],
    ["step-before-turn-start", { turn_id: "t5", status: "running", started_at: failureAt + 5000, steps: [{ started_at: failureAt + 100 }] }],
  ];
  for (const [label, turn] of badTurns) {
    const res = cockpit.classifyCockpitSessions({
      nowMs: BASE_NOW,
      rawSessions: [session],
      viewsById: new Map([["s1", { session, turns: [turn] }]]),
      viewFetchedAtById: new Map([["s1", BASE_NOW]]),
      tasksById: new Map([["s1", [failedTask]]]),
    });
    assert.equal(res.stalledOrError.length, 1, `${label} must NOT archive failure early`);
  }

  // Without progress inference a real main turn does not hide it before TTL; TTL expiry still hides on schedule.
  const resBefore = cockpit.classifyCockpitSessions({
    nowMs: BASE_NOW,
    rawSessions: [session],
    viewsById: new Map([["s1", { session, turns: [{ turn_id: "t-new", kind: "user", status: "completed", outcome: "completed", started_at: failureAt + 10_000, ended_at: failureAt + 20_000 }] }]]),
    viewFetchedAtById: new Map([["s1", BASE_NOW]]),
    tasksById: new Map([["s1", [failedTask]]]),
  });
  assert.equal(resBefore.stalledOrError.length, 1, "task remains visible until simple TTL expiry");
  const resGood = cockpit.classifyCockpitSessions({
    nowMs: failureAt + 21 * MIN,
    rawSessions: [session],
    viewsById: new Map([["s1", { session, turns: [{ turn_id: "t-new", kind: "user", status: "completed", outcome: "completed", started_at: failureAt + 10_000, ended_at: failureAt + 20_000 }] }]]),
    viewFetchedAtById: new Map([["s1", failureAt + 21 * MIN]]),
    tasksById: new Map([["s1", [failedTask]]]),
  });
  assert.equal(resGood.stalledOrError.length, 0, "simple 20m TTL expiry hides it without needing main-turn progress");
});

test("P1-07 schedules simple TTL recheck at expiry and hides on time even while refresh fails offline", async t => {
  const failureAt = BASE_NOW - 2 * MIN;
  let failList = false;
  const h = await mountHud(t, {
    request(method) {
      if (method === "sessions.list") {
        if (failList) throw new Error("offline");
        return { items: [{ id: "sess-syn-1", title: "合成主会话", status: "running", phase: "running", busy: true, main_turn_active: true, updated_at: BASE_NOW }] };
      }
      if (method === "sessions.view") {
        return {
          session: { id: "sess-syn-1", title: "合成主会话", status: "running", phase: "running", updated_at: BASE_NOW },
          turns: [{ turn_id: "t-ok", kind: "user", agent_id: "main", status: "completed", outcome: "completed", started_at: failureAt + 30_000, ended_at: failureAt + 40_000 }],
        };
      }
      if (method === "tasks.list") {
        return { tasks: [{ task_id: "t-ttl", agent_id: "main", kind: "shell", detached: true, status: "ended", outcome: "failed", started_at: failureAt - 10_000, ended_at: failureAt }] };
      }
      return undefined;
    },
  });
  assert.equal(h.pillText("stalled"), "异常 1");
  failList = true;
  await h.tick(18 * MIN - 2000);
  assert.equal(h.pillText("stalled"), "异常 1", "still visible before simple 20m TTL");
  await h.tick(2500);
  assert.equal(h.pillText("stalled"), "异常 0", "unified expiry timer hides it at 20m TTL without network refresh");
});

const failureModel = await import(plugin("cockpit-src/src/model/task-failure.js").href);
const { mergeTaskRecords } = await import(plugin("build/shared/stall-policy.js").href);
const F = BASE_NOW - 4 * MIN;
const terminal = { task_id: "test-task", status: "ended", outcome: "failed", detached: true, started_at: F - MIN };
const main = { id: "test-session", phase: "running" };
const nextTurn = { status: "running", started_at: F + 348, steps: [{ started_at: F + 500 }] };
function classifyFailure(tasks: Row[], extra: Row = {}) {
  const store = extra.hiddenStore || newHiddenStore();
  return cockpit.classifyCockpitSessions({ rawSessions: [main], nowMs: BASE_NOW,
    tasksById: new Map([[main.id, tasks]]), ...extra, hiddenStore: store }).stalledOrError;
}

test("A02 partial frames preserve metadata, bare start resets outcome, late same-time run cannot take over", () => {
  const merge = (a: Row, b: Row) => failureModel.mergeTaskInstanceRecord(a, b, mergeTaskRecords, BASE_NOW);
  const meta = { description: "合成任务", command: "synthetic-check", detached: true, observationCoverage: "limited" };
  const active = { ...meta, task_id: "t", started_at: F, runId: "new", status: "running" };
  const part = merge(active, { task_id: "t", status: "running", startedAt: "" });
  for (const [field, value] of Object.entries(meta)) assert.equal(part[field], value);
  assert.equal(part.taskId, "t");
  assert.equal(merge(active, { ...terminal, task_id: "t", started_at: F, runId: "old", ended_at: F + 500 }).status, "running");
  const withoutStart = merge(active, { task_id: "t", ended_at: F - 1, outcome: "failed" });
  assert.equal(withoutStart.outcome, undefined);
  const newer = merge({ taskId: "t", endedAt: F, outcome: "failed", error: "synthetic" }, { task_id: "t", started_at: F + MIN });
  assert.equal(newer.taskId, "t");
  for (const key of ["endedAt", "outcome", "error"]) assert.equal(newer[key], undefined);
  const restart = merge({ ...active, status: "ended", outcome: "failed", ended_at: F }, { ...active, runId: "next", started_at: F - 1 });
  assert.equal(restart.runId, "next");
  assert.equal(restart.outcome, undefined);
});

test("A03 contradictory status, outcome or reason never gains TTL or dismissal", () => {
  for (const conflict of [{ status: "success" }, { status: "completed" }, { status: "failed", outcome: "running" },
    { state_reason: "waiting_interaction" }, { phase: "retrying" }]) {
    for (const age of [1, 25]) {
      const issues = classifyFailure([{ ...terminal, ...conflict, started_at: BASE_NOW - 30 * MIN, ended_at: BASE_NOW - age * MIN }]);
      assert.equal(issues.length, 1, JSON.stringify(conflict));
      assert.equal(issues[0].terminalError, false, JSON.stringify(conflict));
    }
  }
  const guard = { source: "guard", taskId: "t", status: "ended", outcome: "failed", level: "confirmed_anomaly" };
  assert.equal(failureModel.isDefinitelyTerminalError({ ...guard, reasonCode: "error" }), true);
  assert.equal(failureModel.isDefinitelyTerminalError({ ...guard, reasonCode: "" }), false);
});

test("A04 B03 simple TTL without progress inference and new execution re-alerts", () => {
  for (const runId of ["", "reused"]) {
    const hiddenStore = newHiddenStore();
    const task = { ...terminal, runId };
    const progress = { viewsById: new Map([[main.id, { turns: [nextTurn] }]]) };
    assert.equal(classifyFailure([task], { hiddenStore }).length, 1);
    assert.equal(classifyFailure([task], { hiddenStore, ...progress }).length, 1, "subsequent main turn does not early-hide");
    assert.equal(classifyFailure([{ ...task, ended_at: F }], { hiddenStore }).length, 1, "E1 before 20m TTL remains visible");
    assert.equal(classifyFailure([{ ...task, ended_at: F }], { hiddenStore, nowMs: F + 21 * MIN }).length, 0, "expired after 20m from endedAt");
    assert.equal(classifyFailure([{ ...task, started_at: F + MIN }], { hiddenStore }).length, 1, "new startedAt instance re-alerts");
    assert.equal(classifyFailure([{ ...task, started_at: F + MIN, ended_at: F + 2 * MIN }], { hiddenStore, nowMs: F + 21 * MIN }).length, 1, "new instance is not swallowed by old TTL");
    hiddenStore.dispose();
  }
});

test("B02 257 TTL-expired items never rebound despite table budget, and timeless items use simple firstSeen TTL", () => {
  const hiddenStore = newHiddenStore();
  const tasks = Array.from({ length: 257 }, (_, i) => ({ ...terminal, task_id: "t-" + i, ended_at: F }));
  assert.equal(classifyFailure(tasks, { hiddenStore }).length, 257);
  assert.equal(classifyFailure(tasks, { hiddenStore, viewsById: new Map([[main.id, { turns: [nextTurn] }]]), nowMs: F + 21 * MIN }).length, 0);
  assert.equal(classifyFailure([tasks[0]], { hiddenStore, nowMs: F + 21 * MIN }).length, 0);
  const timeless = { ...terminal, started_at: undefined, ended_at: undefined };
  assert.equal(classifyFailure([timeless], { hiddenStore, nowMs: BASE_NOW }).length, 1, "first seen timeless terminal failure is visible");
  assert.equal(classifyFailure([timeless], { hiddenStore, nowMs: BASE_NOW + 21 * MIN }).length, 0, "timeless item hidden after simple 20m TTL");
  assert.equal(classifyFailure([timeless], { hiddenStore, nowMs: BASE_NOW + 25 * 60 * MIN }).length, 1, "after 24h firstSeen retention, re-observation is fresh");
  hiddenStore.dispose();
});

test("P1-07 visibility resumes overdue 20m expiry before any successful refresh", async t => {
  let offline = false;
  const h = await mountHud(t, { request(method) {
    if (method === "sessions.list" && offline) return new Promise(() => {});
    if (method === "tasks.list") return { tasks: [{ ...terminal, ended_at: F }] };
    return undefined;
  } });
  assert.equal(h.pillText("stalled"), "异常 1");
  offline = true;
  h.doc.visibilityState = "hidden";
  h.doc.dispatchEvent({ type: "visibilitychange", preventDefault() {}, stopPropagation() {} });
  await h.tick(21 * MIN);
  h.doc.visibilityState = "visible";
  h.doc.dispatchEvent({ type: "visibilitychange", preventDefault() {}, stopPropagation() {} });
  await h.tick();
  assert.equal(h.pillText("stalled"), "异常 0");
});

test("A02 A08 event queue keeps each owner and rejects retired execution on a same-clock replay", async () => {
  const { createTaskEventQueue } = await import(plugin("cockpit-src/src/state/view-cache.js").href);
  const q = createTaskEventQueue();
  const first = { task_id: "t", started_at: F, runId: "first", status: "running" };
  q.put([first], { agent: "a" });
  q.put([first], { agent: "b" });
  assert.equal(q.visible().size, 2);
  q.put([{ ...first, runId: "second" }], { agent: "a" });
  q.put([first], { agent: "a" });
  const all: Row[] = [...q.visible().values()];
  assert.equal(all.find(task => task.agentId === "a")?.runId, "second");
  assert.equal(all.find(task => task.agentId === "b")?.runId, "first");
  const since = q.snapshot();
  q.put([], { agent: "a", replace: true });
  const records = q.mergeSnapshot(all, q.snapshot(), since);
  assert.deepEqual(records.map((task: Row) => task.agentId), ["b"]);
});

test("A04 timed-out terminal remains hidden on a later partial frame without ending or view", () => {
  const hiddenStore = newHiddenStore();
  assert.equal(classifyFailure([{ ...terminal, ended_at: F }], { hiddenStore, nowMs: F + 21 * MIN }).length, 0, "expired at 20m TTL");
  assert.equal(classifyFailure([terminal], { hiddenStore, nowMs: F + 21 * MIN + 1000 }).length, 0, "later no-E partial frame of same instance stays hidden");
  assert.equal(classifyFailure([{ ...terminal, ended_at: F + 20 * MIN }], { hiddenStore, nowMs: F + 21 * MIN + 2000 }).length, 1, "distinct recent endedAt E2 re-alerts");
  hiddenStore.dispose();
});

for (const delta of [0, 1]) {
  test("R4 P2-01 retired run cannot return in pre-request snapshot: " + delta, async t => {
    const session = { id: "sess-syn-1", phase: "background", updated_at: BASE_NOW - 1000 };
    const first = { task_id: "t", detached: true, started_at: F, status: "running", runId: "R1" };
    const second = { ...first, started_at: F + delta, runId: "R2" };
    const hold = deferred<Row>();
    let changed = false, requests = 0;
    const h = await mountHud(t, { sessions: [session], request(method) {
      if (method === "sessions.view") return { session, tasks: [changed ? second : first] };
      if (method === "tasks.list") { requests++; return changed ? hold.promise : { tasks: [first] }; }
      return undefined;
    } });
    assert.equal(h.pillText("running"), "运行 1");
    changed = true;
    for (const payload of [first, second]) h.emitActivity({ type: "task.updated", session_id: session.id, payload });
    await h.tick(351);
    assert.equal(requests, 2);
    assert.equal(h.pillText("stalled"), "异常 0");
    hold.resolve({ tasks: [{ ...first, status: "ended", outcome: "failed", ended_at: F + 500, description: "退役执行" }] });
    await h.tick();
    assert.equal(h.pillText("stalled"), "异常 0");
    assert.equal(h.pillText("running"), "运行 1");
    assert.doesNotMatch(textOf(h.root), /退役执行/);
    const { createTaskEventQueue } = await import(plugin("cockpit-src/src/state/view-cache.js").href);
    const q = createTaskEventQueue();
    q.put([first, second]);
    for (let i = 0; i < 2; i++) {
      const replay = q.mergeSnapshot([{ ...first, status: "failed", ended_at: F + 500 }], q.snapshot(), q.snapshot(), [second]);
      assert.deepEqual(replay.map((r: Row) => [r.runId, r.status]), [["R2", "running"]]);
    }
    const reused = q.mergeSnapshot([{ ...first, started_at: F + 1000 }], q.snapshot(), q.snapshot());
    assert.equal(reused[0].runId, "R1");
    assert.equal(reused[0].started_at ?? reused[0].startedAt, F + 1000);
  });
}

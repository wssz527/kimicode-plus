import assert from "node:assert/strict";
import test from "node:test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createRedactor } from "../src/plugin-sdk/index.js";
import { FakeDocument, type FakeElement } from "./helpers/fake-dom.js";

const load = (path: string) => import(pathToFileURL(resolve("../plugins", path)).href);
const frame = await load("diagnostics/frame.js");
const { createProbeRunner } = await load("diagnostics-src/src/services/probe.js");
const { createProbeHistory, serializeProbeHistory } = await load("diagnostics-src/src/state/history.js");
const { createClusterCache } = await load("diagnostics-src/src/model/clusters.js");
const redactor = createRedactor();
const tick = () => new Promise<void>(done => setImmediate(done));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(complete => { resolve = complete; });
  return { promise, resolve };
}

function click(root: FakeElement, label: string) {
  const button = root.querySelectorAll("button").find(node => node.textContent === label
    || node.children.some(child => child.textContent === label));
  assert.ok(button, `missing ${label}`);
  button.click();
}

function page(calls: unknown[], turnId = "turn-current") {
  return { messages: [{ id: `msg-${turnId}`, role: "assistant", turnId, toolCalls: calls }] };
}

function failure(id: string, path: string, error: string, fields = {}) {
  return { id, name: "Read", status: "failed", input: { path }, error, ...fields };
}

test("independent probe deadlines free the batch and ignore late credential-bearing results", async () => {
  const late = deferred<unknown>();
  const requests: Array<{ name: string; signal: AbortSignal }> = [];
  const runner = createProbeRunner({ redactor, serviceTimeoutMs: 50, batchTimeoutMs: 1000,
    async request(_action: string, params: { name: string }, options: { signal: AbortSignal }) {
      requests.push({ name: params.name, signal: options.signal });
      if (params.name === "hung") return late.promise;
      if (params.name === "bad") throw Error("Cookie: failure-fixture");
      return { ok: true, output: { apiKey: "success-fixture", summary: "connected" } };
    },
  });
  try {
    const inFlight = runner.probe("hung", "/repo");
    await tick();
    const records = new Map();
    const stats = await runner.probeAll([{ name: "hung" }, { name: "bad" }, { name: "ok" }, { name: "disabled", enabled: false }], "/repo",
      (_stats: unknown, record?: { name: string; output: string; error: string }) => { if (record) records.set(record.name, record); });
    assert.deepEqual(stats, { passed: 1, failed: 1, timeout: 0, skipped: 2, cancelled: 0, total: 4, done: 4 });
    assert.match(records.get("ok").output, /connected/);
    assert.doesNotMatch(records.get("ok").output, /success-fixture/);
    assert.doesNotMatch(records.get("bad").error, /failure-fixture/);
    const result = await inFlight;
    assert.equal(result.status, "timeout");
    assert.equal(requests[0]?.signal.aborted, true);
    late.resolve({ ok: true, output: "token=ignored-late-fixture" });
    const batch = await runner.probeAll([{ name: "hung" }, { name: "ok" }], "/repo", () => {});
    assert.equal(batch.passed, 2);
    assert.equal(runner.pending.size, 0);
  } finally {
    runner.dispose();
  }
});

test("a timed-out service leaves room for queued work and batch cancellation covers active and waiting items", async () => {
  const invoked: string[] = [];
  const runner = createProbeRunner({ redactor, serviceTimeoutMs: 20, batchTimeoutMs: 1000,
    async request(_action: string, params: { name: string }) {
      invoked.push(params.name);
      return params.name.startsWith("hang") ? new Promise(() => {}) : { ok: true };
    },
  });
  try {
    const names = [{ name: "hang-a" }, { name: "hang-b" }, { name: "next" }];
    const result = await runner.probeAll(names, "", () => {});
    assert.deepEqual(invoked, ["hang-a", "hang-b", "next"]);
    assert.equal(result.timeout, 2);
    assert.equal(result.passed, 1);
    invoked.length = 0;
    const batch = runner.probeAll(names, "", () => {});
    await tick();
    runner.cancelBatch();
    assert.equal((await batch).cancelled, 3);
    assert.deepEqual(invoked, ["hang-a", "hang-b"]);
  } finally {
    runner.dispose();
  }
  const slow = createProbeRunner({ redactor, serviceTimeoutMs: 500, batchTimeoutMs: 15, request: () => new Promise(() => {}) });
  try {
    const summary = await slow.probeAll([{ name: "a" }, { name: "b" }, { name: "c" }], "", () => {});
    assert.equal(summary.cancelled, 3);
    assert.equal(summary.timeout, 0);
  } finally {
    slow.dispose();
  }
});

test("interleaved explicit and increasing retries survive alongside parallel failures and scope boundaries", () => {
  const history = page([
    failure("a", "/a", "missing A", { attempt: 1 }), failure("b", "/b", "missing B", { attempt: 1 }),
    failure("a2", "/a", "missing A", { attempt: 2 }), failure("b2", "/b", "missing B", { retryOf: "b" }),
    failure("x", "/shared", "first cause", { parentCallId: "p" }),
    failure("y", "/shared", "other cause", { parentCallId: "p" }),
    failure("z", "/a", "missing A", { attempt: 2 }),
    { id: "ok", name: "Read", status: "success", input: { path: "/a" } },
    failure("a3", "/a", "missing A", { attempt: 3 }),
  ]);
  const timeline = frame.extractFailureTimeline({}, [history], [], redactor);
  timeline.push({ kind: "boundary", turnId: "turn-current" }, { ...timeline[3], id: "b-new", scope: undefined });
  const clusters = frame.clusterFailures(timeline);
  const roots = new Map(clusters.map((cluster: { rootCause: { id: string } }) => [cluster.rootCause.id, cluster]));
  assert.deepEqual((roots.get("a") as { retries: Array<{ event: { id: string } }> }).retries.map(retry => retry.event.id), ["a2"]);
  assert.deepEqual((roots.get("b") as { retries: Array<{ event: { id: string } }> }).retries.map(retry => retry.event.id), ["b2"]);
  for (const id of ["x", "y"]) assert.equal((roots.get(id) as { parallel: boolean }).parallel, true);
  for (const id of ["z", "a3", "b-new"]) assert.ok(roots.has(id));
});

test("turn deduplication retains distinct codes and first lines, and cache reuses unaffected clusters across pages", () => {
  const msg = (id: string, errorCode: string, text: string) => ({ id, role: "error", turnId: "same", errorCode, text });
  const latest = { messages: [msg("e1", "turns.failed", "line 1"), msg("duplicate", "turns.failed", "line 1\nextra"),
    msg("e2", "turns.timeout", "line 1"), msg("e3", "turns.failed", "line 2")] };
  const view = { turns: [{ turn_id: "same", ordinal: 3, error: { code: "turns.failed", message: "line 1" } }] };
  const cache = createClusterCache();
  const before = cache(frame.extractFailureTimeline(view, [latest], [], redactor));
  const after = cache(frame.extractFailureTimeline(view, [latest, page([failure("older", "/older", "old")], "older-turn")], [], redactor));
  assert.equal(before.length, 3);
  assert.equal(after.length, 4);
  assert.equal(after[1], before[0]);
  assert.equal(after[3], before[2]);
});

test("probe history merges concurrent writers within the 28 KiB UTF-8 budget", async () => {
  const oversized = new Map(Array.from({ length: 60 }, (_, i) => [`a:${i}`, {
    name: `服务${i}`, cwd: "/repo", status: "passed", ok: true, output: "😀资料\"".repeat(100), probedAt: i + 1,
  }]));
  const budget = serializeProbeHistory(oversized, redactor, 10);
  assert.ok(Buffer.byteLength(JSON.stringify(budget), "utf8") <= 28 * 1024);
  const retained = Object.values(budget.records) as Array<{ output: string }>;
  assert.ok(retained.length > 1 && retained.length < oversized.size);
  assert.ok(retained.every(item => Buffer.from(item.output).toString("utf8") === item.output));

  let current: unknown;
  let commits = 0;
  const storage = {
    get: async () => current,
    compareAndSet: async (_key: string, expected: unknown, update: unknown) => {
      if (expected !== current) return { swapped: false };
      current = update;
      commits += 1;
      return { swapped: true };
    },
  };
  const first = createProbeHistory(storage, redactor);
  const second = createProbeHistory(storage, redactor);
  for (const [index, history] of [first, second].entries()) {
    history.record(`service:${index}`, { name: `service${index}`, ok: false, status: "failed", error: "passwd=merge-fixture", probedAt: index + 1 });
  }
  await Promise.all([first.flush(), second.flush()]);
  assert.equal(commits, 2);
  assert.equal(Object.keys((current as { records: object }).records).length, 2);
  assert.doesNotMatch(JSON.stringify(current), /merge-fixture/);
});

test("mounted batch patches progress and cards in place, and history paging and silent refresh preserve the export and failure views", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const doc = new FakeDocument();
  const root = doc.createElement("section");
  doc.body.append(root);
  const first = deferred<unknown>();
  const second = deferred<unknown>();
  let subscribed: (() => void) | undefined;
  let writes = 0;
  let historyLoads = 0;
  const dispose = frame.mount({
    redact: redactor,
    activeSessionId: () => "s",
    events: { on(_topic: string, handler: () => void) { subscribed = handler; return { dispose() {} }; } },
    storage: { get: async () => undefined, set: async () => { writes += 1; } },
    ui: { copyText: async () => ({ copied: false }) },
    core: { async request(action: string, params: { name?: string; beforeOrdinal?: number }) {
      switch (action) {
        case "sessions.list": return { items: [{ id: "s", title: "测试会话" }] };
        case "sessions.view": return { turns: [] };
        case "sessions.history":
          historyLoads += 1;
          if (params.beforeOrdinal) return page([failure("old", "/old", "旧报错")], "old-turn");
          return { ...page([failure("new", "/new", "首行\n完整报错输出示例")]), hasMore: true, nextBefore: 2 };
        case "mcp.servers": return { servers: [{ name: "a" }, { name: "b" }] };
        case "tools.list": return [];
        case "mcp.test": return params.name === "a" ? first.promise : second.promise;
        default: assert.fail(action);
      }
    } },
  }, root);
  try {
    await tick();
    click(root, "全部测一下");
    await tick();
    const progress = root.querySelector("progress");
    const card = root.querySelector("article");
    assert.ok(progress && card);
    first.resolve({ ok: true, output: "token=batch-fixture" });
    await tick();
    assert.equal(root.querySelector("progress"), progress);
    assert.equal(root.querySelector("article"), card);
    assert.equal(writes, 0);
    second.resolve({ ok: false, error: "timed out remotely" });
    await tick();
    assert.equal(writes, 1);
    click(root, "报错原因汇总");
    const failureCard = root.querySelector("article");
    click(root, "查看完整输出与入参");
    click(root, "复制报告");
    await tick();
    const exportText = root.querySelector("textarea") as FakeElement & { selectionStart: number; selectionEnd: number };
    assert.ok(exportText);
    exportText.selectionStart = 3;
    exportText.selectionEnd = 13;
    click(root, "往前多查一些对话记录");
    await tick();
    subscribed?.();
    t.mock.timers.tick(1200);
    await tick();
    assert.equal(historyLoads, 3);
    assert.equal(root.querySelectorAll("article").length, 2);
    assert.equal(root.querySelector("article"), failureCard);
    assert.equal(root.querySelector("textarea"), exportText);
    assert.equal(exportText.selectionStart, 3);
    assert.equal(exportText.selectionEnd, 13);
    assert.ok(root.querySelectorAll("pre").some(node => node.textContent.includes("完整报错输出示例")));
  } finally {
    dispose();
  }
});

test("session selector keeps select.value and option.selected synced across patches, retryOf preserves lastAttempt, and timeout records latencyMs", async () => {
  const events = frame.extractFailureTimeline({ turns: [] }, [page([
    failure("c1", "/a", "boom", { attempt: 1 }),
    failure("c2", "/a", "boom", { retryOf: "c1" }),
    failure("c3", "/a", "boom", { attempt: 3 }),
  ])], [], redactor);
  const clusters = frame.clusterFailures(events);
  assert.equal(clusters.length, 1);
  assert.deepEqual(clusters[0].retries.map((r: { event: { id: string } }) => r.event.id), ["c2", "c3"]);

  const runner = createProbeRunner({ redactor, serviceTimeoutMs: 25, batchTimeoutMs: 500, request: () => new Promise(() => {}) });
  try {
    const timedOut = await runner.probe("slow-mcp", "/repo");
    assert.equal(timedOut.status, "timeout");
    assert.ok(timedOut.latencyMs >= 1, `expected positive timeout latencyMs, got ${timedOut.latencyMs}`);
  } finally {
    runner.dispose();
  }

  const doc = new FakeDocument();
  const root = doc.createElement("section");
  doc.body.append(root);
  let active = "s1";
  const dispose = frame.mount({
    redact: redactor,
    activeSessionId: () => active,
    storage: { get: async () => undefined },
    core: { async request(action: string) {
      switch (action) {
        case "sessions.list": return { items: [{ id: "s1", title: "会话一" }, { id: "s2", title: "会话二" }] };
        case "sessions.view": return { turns: [] };
        case "sessions.history": return { messages: [] };
        case "mcp.servers": return { servers: [] };
        case "tools.list": return [];
        default: assert.fail(action);
      }
    } },
  }, root);
  try {
    await tick();
    const select = root.querySelector("select") as FakeElement & { value: string };
    assert.ok(select);
    assert.equal(select.value, "s1");
    assert.deepEqual(
      select.querySelectorAll("option").map(opt => {
        const option = opt as FakeElement & { value?: string; selected?: boolean };
        return [option.value, Boolean(option.selected)];
      }),
      [["s1", true], ["s2", false]],
    );

    active = "s2";
    const refreshBtn = root.querySelectorAll("button").find(node => node.getAttribute("aria-label") === "刷新诊断数据");
    assert.ok(refreshBtn, "missing refresh button");
    refreshBtn.click();
    await tick();
    assert.equal(root.querySelector("select"), select);
    assert.equal(select.value, "s2");
    assert.deepEqual(
      select.querySelectorAll("option").map(opt => {
        const option = opt as FakeElement & { value?: string; selected?: boolean };
        return [option.value, Boolean(option.selected)];
      }),
      [["s1", false], ["s2", true]],
    );
  } finally {
    dispose();
  }
});

import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { test, type TestContext } from "node:test";
import { FakeDocument, type FakeElement } from "./helpers/fake-dom.js";

const relay = await import(new URL("../../../../plugins/relay/renderer.js", import.meta.url).href);
type Row = Record<string, any>;
type Field = FakeElement & { value: string; selectionStart: number; selectionEnd: number; disabled?: boolean; focus(): void };
type Options = {
  storage?: Map<string, any>;
  models?: Row[];
  active?: string;
  handoff?: boolean;
  noReceipt?: boolean;
  rejectDelivery?: string;
  right?: FakeElement;
  createWithHistory?: boolean;
  outcomes?: Array<{ text?: string; failed?: boolean; running?: boolean }>;
  onSet?(key: string, value: any): void | Promise<void>;
};

class RelayDocument extends FakeDocument {
  activeElement: FakeElement | null = null;

  createTextNode(text: string) {
    const node = this.createElement("text-node");
    node.textContent = text;
    return node;
  }

  createElementNS(_namespace: string, tag: string) { return this.createElement(tag); }

  createElement(tag: string) {
    const node = super.createElement(tag) as Field;
    node.value = "";
    node.selectionStart = 0;
    node.selectionEnd = 0;
    Object.assign(node, {
      focus: () => { this.activeElement = node; },
      setSelectionRange: (start: number, end: number) => { node.selectionStart = start; node.selectionEnd = end; },
    });
    return node;
  }
}

const text = (node: FakeElement): string => [node.textContent, ...node.children.filter(child => child.tagName !== "STYLE").map(text)].filter(Boolean).join(" ");

function control(root: FakeElement, title: string) {
  const node = root.querySelectorAll("button").find(button => text(button).trim() === title);
  assert.ok(node, `missing control ${title}\n${text(root).slice(0, 1200)}`);
  return node;
}

function field(root: FakeElement, key: string): Field {
  const node = root.querySelectorAll("[data-rl-focus]").find(item => item.getAttribute("data-rl-focus") === key);
  assert.ok(node, `missing field ${key}`);
  return node as Field;
}

function edit(input: Field, value: string, type = "input") {
  input.value = value;
  input.focus();
  input.dispatchEvent({ type, target: input, preventDefault() {}, stopPropagation() {} });
}

async function until(predicate: () => unknown, detail: () => string = () => "state transition") {
  for (let i = 0; i < 800; i += 1) {
    if (predicate()) return;
    await setImmediate();
  }
  assert.fail(`timed out waiting for ${detail()}`);
}

function turn(id: string, time = Date.now(), failed = false, model = "") {
  return { turn_id: id, status: "completed", end_reason: failed ? "failed" : "completed", started_at: new Date(time).toISOString(), ended_at: new Date(time + 50).toISOString(), model };
}

function snapshot(id: string, turns: Row[] = [], messages: Row[] = []) {
  return { session: { id, status: "idle", busy: false, pending_interaction: "none" }, turns, messages };
}

function record(storage: Map<string, any>, id: string) {
  const meta = storage.get(`relay:run:${id}:meta`);
  if (!meta) return undefined;
  return { ...meta, stages: meta.stages.map((_: unknown, index: number) => storage.get(`relay:run:${id}:stage:${index}${meta.stageSlots[index] ? ":alternate" : ""}`)) };
}

const catalog = [
  { id: "reasoner", name: "Reasoner Pro", support_efforts: ["high"] },
  { id: "codex", name: "Codex", provider: "Coding" },
  { id: "reviewer", name: "Review Model" },
];

async function start(t: TestContext, options: Options = {}) {
  const doc = new RelayDocument();
  const root = doc.createElement("div");
  doc.body.append(root);
  const storage = options.storage || new Map<string, any>();
  const writes: string[] = [];
  const calls: Array<{ method: string; input: Row }> = [];
  const sends: Array<Row> = [];
  const opens: string[] = [];
  const views = new Map<string, ReturnType<typeof snapshot>>();
  const lists = [{ id: "base", title: "已有会话", cwd: "/workspace" }, { id: "existing", title: "恢复目标", cwd: "/workspace" }];
  if (options.active) views.set(options.active, snapshot(options.active));
  let opener: (() => void) | undefined;
  let clean: (() => void) | undefined;
  let counter = 0;
  const watched = new Set<string>();
  const listeners = new Map<string, (event: Row) => void>();
  const logs: string[] = [];

  function makeTarget(withHistory = false) {
    const id = `session-${++counter}`;
    lists.push({ id, title: id, cwd: "/workspace" });
    views.set(id, withHistory ? snapshot(id, [turn("old", Date.now() - 10000)], [{ id: "old-user", turnId: "old", role: "user", text: "old" }]) : snapshot(id));
    return id;
  }

  function send(id: string, input: Row) {
    const summary = storage.get("relay:history:index:v1")?.[0];
    const stage = summary && record(storage, summary.id)?.stages[record(storage, summary.id).currentStageIndex];
    assert.equal(stage?.status, "dispatching", "must persist the baseline before calling the host");
    assert.ok(stage.dispatchedAtMs <= Date.now());
    if (options.createWithHistory) assert.ok(stage.baselineTurnIds.includes("old"));
    sends.push({ ...input, id, baselineMs: stage.dispatchedAtMs });
    const num = sends.length;
    const idForTurn = `turn-${num}`;
    const outcome = options.outcomes?.[num - 1];
    const prior = views.get(id) || snapshot(id);
    const turnState = turn(idForTurn, stage.dispatchedAtMs - 450, outcome?.failed, input.model || "host-default");
    if (outcome?.running) Object.assign(turnState, { status: "running", end_reason: "", ended_at: "" });
    views.set(id, snapshot(id,
      [...prior.turns, turnState],
      [...prior.messages,
        { id: `user-${num}`, turnId: idForTurn, role: "user", text: input.text },
        { id: `assistant-${num}-1`, role: "assistant", text: outcome?.text ?? `stage ${num} complete` },
        { id: `assistant-${num}-2`, role: "assistant", text: "## 验证\n- `go test ./...` 通过" },
      ],
    ));
    return options.noReceipt ? { sessionId: id } : { sessionId: id, turnId: idForTurn, promptId: `prompt-${num}`, userMessageId: `user-${num}` };
  }

  const handle = await relay.activate({
    plugin: { id: "kimicode-plus.relay", surface: "main" },
    storage: {
      async get(key: string) { return storage.has(key) ? structuredClone(storage.get(key)) : undefined; },
      async set(key: string, value: any) {
        assert.ok(relay.jsonByteLength(value) <= 28000, `oversized write ${key}`);
        await options.onSet?.(key, value);
        writes.push(key);
        storage.set(key, structuredClone(value));
      },
      async delete(key: string) { storage.delete(key); },
    },
    models: { async list() { return options.models ?? catalog; } },
    sessions: { activeId: () => options.active || "", async open(id: string) { opens.push(id); }, async watch(id: string) { watched.add(id); }, async unwatch(id: string) { watched.delete(id); } },
    events: { subscribe(scope: string, listener: (event: Row) => void) { listeners.set(scope, listener); return { dispose() { listeners.delete(scope); } }; } },
    handoff: options.handoff ? { async commit(input: Row) {
      calls.push({ method: "handoff.commit", input });
      if (options.rejectDelivery) throw Object.assign(new Error("preflight"), { code: options.rejectDelivery });
      return send(makeTarget(), input);
    } } : undefined,
    core: {
      async request(method: string, input: Row) {
        calls.push({ method, input });
        switch (method) {
          case "sessions.list": return { items: lists };
          case "sessions.create": return { id: makeTarget(options.createWithHistory) };
          case "sessions.send":
            if (options.rejectDelivery) throw Object.assign(new Error("preflight"), { code: options.rejectDelivery });
            return send(String(input.id), input);
          case "sessions.view": return views.get(String(input.id)) || snapshot(String(input.id));
          case "sessions.prompts": return { active: null, queued: [], items: [] };
          case "sessions.wait": return { session: { id: input.id, status: "idle" } };
          default: throw new Error(`unexpected request ${method}`);
        }
      },
    },
    ui: { theme: () => ({ scheme: "light" }), onThemeChange: () => ({ dispose() {} }) },
    sidebarNav: { add(entry: { open(): void }) { opener = entry.open; } },
    mainArea: { mount({ render }: { render(node: FakeElement): () => void }) { clean = render(root); return { dispose: () => clean?.() }; } },
    rightPanel: options.right && { mount({ render }: { render(node: FakeElement): () => void }) {
      const dispose = render(options.right!);
      return { dispose };
    } },
    log(_level: string, message: string) { logs.push(message); },
  });
  t.after(() => handle.dispose());
  opener!();
  await until(() => root.querySelectorAll("button").some(button => text(button).includes("开始任务接力")), () => `builder ready (${logs.join("; ")})`);
  async function waitStatus(status: string) {
    await until(() => storage.get("relay:history:index:v1")?.[0]?.status === status, () => `${status}, current ${storage.get("relay:history:index:v1")?.[0]?.status}\n${text(root).slice(0, 1400)}\n${logs.join("; ")}`);
    return record(storage, storage.get("relay:history:index:v1")[0].id);
  }
  return { doc, root, storage, writes, calls, sends, opens, views, watched, listeners, logs, handle, waitStatus, open: opener! };
}

function stage(index: number, overrides: Row = {}) {
  return { id: `step-${index}`, name: `第 ${index + 1} 步`, model: "", target: "new_session", handoffMode: "normal", gate: "auto_on_clean", prompt: `第 ${index + 1} 步\n{{goal}}\n{{prev_session}}\n{{prev_output}}`, ...overrides };
}

function legacyRun(id: string, stages: Row[], overrides: Row = {}) {
  return { id, templateId: "test-flow", templateName: id, goal: "续跑目标", cwd: "/workspace", baseSessionId: "base", status: "running", currentStageIndex: 0, startedAt: new Date().toISOString(), stages, logs: [], ...overrides };
}

function draft(stages: Row[], baseSessionId = "") {
  return new Map<string, any>([
    ["relay:templates:v1", [{ id: "test-flow", name: "测试流程", stages }]],
    ["relay:draft:v1", { selectedTemplateId: "test-flow", draftGoal: "测试一个发布流程", draftCwd: "/workspace", draftBaseSessionId: baseSessionId }],
  ]);
}

function remember(storage: Map<string, any>, ...runs: Row[]) {
  storage.set("relay:history:index:v1", runs.map(run => ({ id: run.id, templateName: run.templateName, templateId: run.templateId, goal: run.goal, status: run.status, startedAt: run.startedAt, stageCount: run.stages.length, completedCount: run.stages.filter((s: Row) => s.status === "completed").length })));
  for (const run of runs) storage.set(`relay:run:${run.id}`, run);
}

async function recover(root: FakeElement, name: string) {
  control(root, "历史记录").click();
  const card = root.querySelectorAll(".rl-history-card").find(row => text(row).startsWith(name));
  assert.ok(card, name);
  control(card, "查看详情").click();
  await until(() => root.querySelectorAll("button").some(button => text(button) === "从断点续跑"));
  control(root, "从断点续跑").click();
}

test("attribution prioritizes authoritative receipts, honors clock tolerance and excludes known baseline turns", () => {
  const now = Date.now();
  const base = relay.newBaselineSnapshot("same task", "", { dispatchedAtMs: now, freshSession: true });
  base.turnIds.add("old");
  const turns = [turn("old", now - 420), turn("actual", now - 640), turn("much-older", now - 9000)];
  const view = snapshot("s", turns, [
    { turn_id: "old", role: "user", text: "same task" },
    { turn_id: "actual", role: "user", id: "u1", prompt_id: "p1", dispatch_token: "d1", text: "same task" },
    { turn_id: "actual", role: "assistant", text: "correct" },
    { turn_id: "much-older", role: "user", text: "same task" },
  ]);
  assert.equal(relay.extractStageOutcome(view, base).latestTurnId, "actual");
  for (const marker of [{ trackedTurnId: "actual" }, { receiptPromptId: "p1" }, { receiptMessageId: "u1" }, { dispatchToken: "d1" }]) {
    assert.equal(relay.extractStageOutcome(view, { ...base, ...marker, dispatchedAtMs: now + 30000 }).latestTurnId, "actual");
  }
  assert.equal(relay.extractStageOutcome(view, { ...base, trackedTurnId: "different" }).verifiedNewTurn, false);
  const same = snapshot("s", [turn("a", now), turn("b", now)], [
    { role: "user", turnId: "a", text: "same task" }, { role: "user", turnId: "b", text: "same task" },
  ]);
  assert.equal(relay.extractStageOutcome(same, base).deliveryUncertain, true);
  const first = snapshot("s", [turn("first", now - 120)], []);
  assert.equal(relay.extractStageOutcome(first, base).latestTurnId, "first");
  assert.equal(relay.extractStageOutcome(first, { ...base, freshSession: false }).verifiedNewTurn, false);
});

test("message index picks multiple direct or bounded assistant messages and rejects a neighboring reply", () => {
  const base = relay.newBaselineSnapshot("task", "", { trackedTurnId: "target" });
  const messages = [
    { role: "user", turnId: "old", text: "previous" }, { role: "assistant", text: "too old" },
    { role: "user", turnId: "target", text: "task" }, { role: "assistant", text: "analysis one" },
    { role: "tool", text: "must not leak" }, { role: "assistant", text: "final two" },
    { role: "user", turnId: "next", text: "next" }, { role: "assistant", turnId: "next", text: "too new" },
  ];
  const view = snapshot("s", [turn("old"), turn("target"), turn("next")], messages);
  const bounded = relay.extractStageOutcome(view, base, null, relay.indexSessionMessages(messages));
  assert.equal(bounded.outputText, "analysis one\n\nfinal two");
  assert.equal(bounded.attribution, "bounded_after_user");
  const direct = messages.map((message, index) => index === 3 || index === 5 ? { ...message, turnId: "target" } : message);
  assert.equal(relay.extractStageOutcome({ ...view, messages: direct }, base).outputText, bounded.outputText);
  assert.equal(relay.extractStageOutcome({ ...view, messages: direct }, base).attribution, "turn_id_direct");
  const fallback = relay.extractStageOutcome(snapshot("s", [turn("target")], [{ role: "assistant", text: "fallback" }]), base);
  assert.equal(fallback.attribution, "fallback_last_assistant");
  assert.equal(relay.buildHandoffPackage({ outputText: fallback.outputText, attribution: fallback.attribution }).conclusions, "未提及 / 待核对");
});

test("handoff extracts explicit fields, preserves scope, and builds the exact approved next prompt", () => {
  const original = "## 已定结论\n- 保留公共接口。\n## 涉及文件\n- `src/relay.go:23`\n## 验证\n- `go test ./...` 通过\n## 风险\n- 并发仍需核对";
  const handoff = relay.buildHandoffPackage({ goal: "修复恢复", outputText: original, sessionId: "s-old", turnId: "t-old", truncated: true });
  assert.equal(handoff.conclusions, "保留公共接口。");
  assert.match(handoff.files, /src\/relay.go:23/);
  assert.match(handoff.verification, /go test.*通过/);
  assert.match(handoff.risks, /并发仍需核对/);
  assert.match(handoff.source, /s-old.*t-old/);
  assert.match(handoff.truncation, /截断/);
  const run = legacyRun("refs", [stage(0, { status: "completed", runtimeOutput: original, sessionId: "s-old", handoffPackage: handoff }), stage(1, { status: "failed", runtimeOutput: "untrusted", sessionId: "bad" }), stage(2, { status: "skipped" }), stage(3)]);
  relay.completeStageResult(run, 1, { hasError: true, outputText: "untrusted" });
  assert.equal(relay.resolvePrevCompletedRefs(run, 3).prevSessionId, "s-old");
  assert.equal(relay.resolvePrevCompletedRefs(run, 0).prevOutput, "");
  const prompt = relay.prepareStagePrompt(run, 3, { handoffText: "用户确认的方案", note: "请先记回归结果" });
  assert.match(prompt.text, /s-old\n用户确认的方案[\s\S]*请先记回归结果/);
  assert.doesNotMatch(prompt.text, /untrusted/);
});

test("handoff extracts Windows, UNC, Chinese and spaced paths while preserving relative and POSIX paths", () => {
  for (const outputText of [
    String.raw`修改了 C:\项目\src\app.js`,
    String.raw`输出在 C:\项目\工作 副本\说明.txt。`,
    String.raw`共享位置 \\server\共享 文件夹\报告.txt`,
    String.raw`相对路径 .\项目 工作\说明.txt`,
    String.raw`相对路径 ..\资料 备份\说明.txt`,
    String.raw`相对路径 src\项目\app.js`,
    "POSIX 路径 src/relay.go:23",
    "POSIX 路径 ./src/relay.go",
    "相对路径 ../docs/说明 文档.md",
  ]) {
    assert.equal(relay.buildHandoffPackage({ outputText }).files, outputText, outputText);
  }
  for (const outputText of ["已确认 读取/写入 正常", "已确认读取/写入均正常"]) {
    assert.equal(relay.buildHandoffPackage({ outputText }).files, "未提及 / 待核对", outputText);
  }
});

for (const route of ["handoff", "create", "current-fallback"] as const) {
  test(`two stages through ${route} sample before send and complete without receipt IDs`, async t => {
    const startTarget = route === "current-fallback" ? "current_session" : "new_session";
    const h = await start(t, { handoff: route === "handoff", noReceipt: true, createWithHistory: route !== "handoff", storage: draft([stage(0, { target: startTarget }), stage(1)]) });
    control(h.root, "开始任务接力").click();
    const detail = await h.waitStatus("completed");
    assert.equal(h.sends.length, 2);
    assert.deepEqual(detail.stages.map((s: Row) => s.trackedTurnId), ["turn-1", "turn-2"]);
    assert.ok(detail.stages.every((s: Row) => s.attribution === "bounded_after_user"));
    assert.equal(h.calls.filter(call => call.method === (route === "handoff" ? "handoff.commit" : "sessions.create")).length, 2);
    if (route !== "handoff") {
      const labels = h.calls.map(call => call.method);
      assert.ok(labels.indexOf("sessions.create") < labels.indexOf("sessions.view"));
      assert.ok(labels.indexOf("sessions.view") < labels.indexOf("sessions.send"));
    }
  });
}

test("three independent models show their roles and wait at the editable three-column handoff", async t => {
  const h = await start(t, { handoff: true });
  assert.match(text(h.root), /普通单会话[\s\S]*严格串行/);
  assert.match(text(h.root), /本次将按顺序依次新建 3 个独立对话/);
  assert.match(text(h.root), /新开独立对话[\s\S]*Reasoner Pro[\s\S]*暂停等你确认/);
  assert.deepEqual(relay.recommendStageModels(relay.BUILTIN_TEMPLATES[0].stages, catalog).map((item: Row) => item.modelId), ["reasoner", "codex", "reviewer"]);
  control(h.root, "收起对比").click();
  assert.doesNotMatch(text(h.root), /普通单会话/);
  control(h.root, "展开使用说明").click();
  control(h.root, "填个示例看看").click();
  assert.match(field(h.root, "goal").value, /断点续传/);
  control(h.root, "开始任务接力").click();
  await h.waitStatus("waiting_gate");
  assert.deepEqual(h.sends.map(input => input.model), ["reasoner"]);
  for (const label of ["上步原始产出", "提炼交接包", "下步实际收到的提示词"]) assert.ok(text(h.root).includes(label));
  edit(field(h.root, "gate-handoff"), "人工修订的交接包");
  edit(field(h.root, "gate-note"), "先验证新接口");
  assert.match(text(h.root), /人工修订的交接包[\s\S]*先验证新接口/);
  control(h.root, "继续下一步").click();
  const completed = await h.waitStatus("completed");
  assert.deepEqual(h.sends.map(input => input.model), ["reasoner", "codex", "reviewer"]);
  assert.equal(new Set(h.sends.map(input => input.id)).size, 3);
  assert.equal(completed.stages[1].sentPrompt, h.sends[1].text);
  assert.equal(completed.stages[1].incomingHandoffText, "人工修订的交接包");
  assert.match(completed.stages[1].sentPrompt, /先验证新接口/);
  await until(() => text(h.root).includes("回合 turn-3"));
  assert.match(text(h.root), /交接包 ↓/);
  assert.match(text(h.root), /模型 Codex/);
  control(h.root, "历史记录").click();
  control(h.root, "查看详情").click();
  await until(() => text(h.root).includes("回合 turn-3"));
  const source = h.root.querySelectorAll("button").find(node => node.getAttribute("title") === "打开原对话 session-1");
  assert.ok(source);
  source.click();
  await until(() => h.opens.includes("session-1"));
});

test("single-model preview explains benefits and an explicit host-default choice survives starting", async t => {
  const single = await start(t, { models: [catalog[0]] });
  assert.match(text(single.root), /当前仅检测到 1 个模型[\s\S]*独立干净上下文 \+ 门禁把关/);
  assert.doesNotMatch(text(single.root), /一键套用模型建议/);
  const multi = await start(t, { storage: draft([stage(0), stage(1)]) });
  control(multi.root, "一键套用模型建议").click();
  edit(field(multi.root, "model-step-0"), "", "change");
  control(multi.root, "开始任务接力").click();
  await multi.waitStatus("completed");
  assert.equal(multi.sends[0].model, undefined);
  assert.ok(multi.sends.every(send => !("thinking" in send)));
  assert.ok((await multi.waitStatus("completed")).stages.every((s: Row) => !("effort" in s)));
  assert.ok(multi.sends[1].model);
});

for (const handoff of [true, false]) {
  test(`first delivery keeps each stage's effort through reset and storage (handoff=${handoff})`, async t => {
    const storage = draft([stage(0, { model: "same", effort: "deep" }), stage(1, { model: "same" })]);
    const models = [{ id: "same", support_efforts: ["deep", "rapid", "rapid"] }, { id: "other", adaptive_thinking: true }];
    const h = await start(t, { storage, models, handoff });
    const effort = () => field(h.root, "effort-step-0");
    assert.deepEqual(effort().children.map(option => option.getAttribute("value")), ["", "deep", "rapid"]);
    edit(field(h.root, "model-step-0"), "other", "change");
    assert.equal(effort().value, "deep");
    assert.equal((control(h.root, "开始任务接力") as Field).disabled, true);
    control(h.root, "开始任务接力").click();
    assert.equal(h.sends.length, 0);
    assert.equal(field(h.root, "goal").value, "测试一个发布流程");
    edit(field(h.root, "model-step-0"), "same", "change");
    edit(field(h.root, "effort-step-1"), "rapid", "change");
    control(h.root, "开始任务接力").click();
    const complete = await h.waitStatus("completed");
    assert.deepEqual(complete.stages.map((item: Row) => item.effort), ["deep", "rapid"]);
    assert.deepEqual(h.sends.map(input => [input.model, input.thinking]), [["same", "deep"], ["same", "rapid"]]);
    assert.equal(new Set(h.sends.map(input => input.dispatchToken)).size, 2);
    const deliveries = h.calls.filter(call => ["sessions.create", "sessions.send", "handoff.commit"].includes(call.method));
    assert.deepEqual(deliveries.map(call => [call.method, call.input.thinking]), ["deep", "rapid"].flatMap(level =>
      (handoff ? ["handoff.commit"] : ["sessions.create", "sessions.send"]).map(method => [method, level])));
  });
}

for (const handoff of [true, false]) {
  for (const rejected of [true, false]) {
    test(`effort dispatch distinguishes pre-submit rejection from lost receipt (handoff=${handoff}, rejected=${rejected})`, async t => {
      const storage = draft([stage(0, { model: "reasoner", effort: "high" })]);
      const h = await start(t, { storage, handoff, rejectDelivery: rejected ? "SESSION_EFFORT_NOT_SENT" : "PLUGIN_ACTION_FAILED" });
      control(h.root, "开始任务接力").click();
      const run = await h.waitStatus("waiting_gate");
      assert.equal(run.gateReason, rejected ? "error_blocked" : "delivery_unverified");
      assert.equal(run.stages[0].status, rejected ? "failed" : "delivery_unverified");
      assert.equal(Boolean(run.stages[0].deliveryUncertain), !rejected);
      assert.equal(Boolean(run.stages[0].dispatchToken), !rejected);
      assert.equal(run.stages[0].effort, "high");
      assert.equal(run.goal, "测试一个发布流程");
      assert.equal(h.sends.length, 0);
      assert.equal(h.calls.filter(c => c.method === (handoff ? "handoff.commit" : "sessions.send")).length, 1);
    });
  }
}

test("right panel only clears the goal after accepted delivery", async t => {
  for (const rejected of [true, false]) {
    const doc = new RelayDocument();
    const right = doc.createElement("div");
    doc.body.append(right);
    const storage = draft([stage(0, { model: "reasoner", effort: "high" }), stage(1)]);
    storage.get("relay:draft:v1").rightQuickTemplateId = "test-flow";
    const h = await start(t, { storage, handoff: true, right, rejectDelivery: rejected ? "SESSION_EFFORT_NOT_SENT" : undefined });
    edit(field(right, "quick-goal"), "保留目标");
    control(right, "开始接力").click();
    await h.waitStatus(rejected ? "waiting_gate" : "completed");
    assert.equal(field(right, "quick-goal").value, rejected ? "保留目标" : "");
    assert.equal(h.sends.length, rejected ? 0 : 2);
    control(h.root, "发起接力").click();
    assert.equal(field(h.root, "goal").value, rejected ? "测试一个发布流程" : "保留目标");
  }
});

test("model or account changes invalidate relay effort without losing the goal", async t => {
  const prior = Object.getOwnPropertyDescriptor(globalThis, "window");
  const win = new EventTarget();
  Object.defineProperty(globalThis, "window", { configurable: true, value: win });
  const models = [{ id: "reasoner", support_efforts: ["high"] }];
  const h = await start(t, { models, storage: draft([stage(0, { model: "reasoner", effort: "high" })]) });
  t.after(() => { if (prior) Object.defineProperty(globalThis, "window", prior); else Reflect.deleteProperty(globalThis, "window"); });
  for (const name of ["ekd:official-config-changed", "ekd:config-saved", "ekd:account-switched"]) {
    models[0].support_efforts = ["other-" + name];
    win.dispatchEvent(new Event(name));
    await until(() => field(h.root, "effort-step-0").children.some(option => option.getAttribute("value") === "other-" + name));
    assert.equal((control(h.root, "开始任务接力") as Field).disabled, true);
    assert.equal(field(h.root, "goal").value, "测试一个发布流程");
    assert.equal(h.sends.length, 0);
  }
});

test("on error the retry uses the last successful session, with its failed attempt kept visible", async t => {
  const h = await start(t, { handoff: true, storage: draft([stage(0), stage(1), stage(2, { target: "current_session" })]), outcomes: [{ text: "established facts" }, { text: "failed-only data", failed: true }, { text: "retried clean" }, {}] });
  control(h.root, "开始任务接力").click();
  await h.waitStatus("waiting_gate");
  control(h.root, "重试上阶段").click();
  const completed = await h.waitStatus("completed");
  assert.equal(h.sends.length, 4);
  assert.match(h.sends[2].text, /session-1[\s\S]*established facts/);
  assert.doesNotMatch(h.sends[2].text, /failed-only data/);
  assert.equal(h.sends[2].id, h.sends[3].id);
  assert.equal(completed.stages[1].attemptHistory[0].sessionId, "session-2");
  assert.match(completed.stages[1].attemptHistory[0].output, /failed-only data/);
});

test("restored gate, skip and subsequent approval keep the last completed reference", async t => {
  const saved = new Map<string, any>();
  const run = legacyRun("gate-run", [
    stage(0, { status: "completed", sessionId: "base", runtimeOutput: "known facts" }),
    stage(1, { status: "failed", hasError: true, sessionId: "bad", runtimeOutput: "bad facts" }),
    stage(2, { status: "waiting_gate" }),
    stage(3, { status: "pending", target: "current_session" }),
  ], { status: "waiting_gate", currentStageIndex: 1, gateReason: "error_blocked" });
  remember(saved, run);
  const h = await start(t, { storage: saved, active: "base" });
  await recover(h.root, "gate-run");
  await h.waitStatus("waiting_gate");
  control(h.root, "跳过下阶段").click();
  await until(() => text(h.root).includes("上一阶段被人工跳过"));
  control(h.root, "继续下一步").click();
  const finished = await h.waitStatus("failed");
  assert.equal(h.sends.length, 1);
  assert.equal(h.sends[0].id, "base");
  assert.match(h.sends[0].text, /known facts/);
  assert.doesNotMatch(h.sends[0].text, /bad facts/);
  assert.deepEqual(finished.stages.map((s: Row) => s.status), ["completed", "failed", "skipped", "completed"]);
});

for (const decision of ["confirm", "resend", "found", "unknown-target"] as const) {
  test(`cold-start scans a second dispatching record and handles delivery decision ${decision}`, async t => {
    const saved = new Map<string, any>();
    const goal = "续跑目标";
    const baselineAt = Date.now() - 1000;
    const wanted = `第 1 步\n${goal}\n（无关联前序会话）\n（暂无上一阶段产出）`;
    const targeted = decision !== "unknown-target";
    const run = legacyRun("second-run", [stage(0, { model: "reasoner", effort: "high", status: "dispatching", sessionId: targeted ? "existing" : "", dispatchedAtMs: baselineAt, sentPrompt: wanted, promptSignature: relay.promptSignatureOf(wanted), dispatchToken: "d-legacy", deliveryUncertain: true, freshSession: decision === "unknown-target" }), stage(1, { status: "pending", target: "current_session" })], { status: "dispatching" });
    const other = legacyRun("first-run", [stage(0, { status: "running", sessionId: "base" }), stage(1, { status: "pending" })]);
    remember(saved, other, run);
    const h = await start(t, { storage: saved });
    assert.deepEqual(saved.get("relay:history:index:v1").map((row: Row) => row.status), ["interrupted", "interrupted"]);
    assert.deepEqual(record(saved, "second-run").stages.map((s: Row) => s.status), ["interrupted", "pending"]);
    assert.ok(!saved.has("relay:run:second-run"));
    if (decision === "found") h.views.set("existing", snapshot("existing", [turn("existing-turn", baselineAt)], [{ role: "user", turnId: "existing-turn", text: wanted }, { role: "assistant", turnId: "existing-turn", text: "already delivered" }]));
    await recover(h.root, "second-run");
    if (decision !== "found") {
      await h.waitStatus("waiting_gate");
      assert.equal(record(saved, "second-run").gateReason, "delivery_unverified");
      assert.match(text(h.root), /重复执行/);
      assert.ok(control(h.root, "打开目标会话核对"));
      if (decision === "resend") control(h.root, "确认未送达，重新投递本步").click();
      else {
        if (!targeted) edit(field(h.root, "delivery-session"), "existing");
        h.views.set("existing", snapshot("existing", [turn("existing-turn", baselineAt)], [{ role: "user", turnId: "existing-turn", text: wanted }, { role: "assistant", turnId: "existing-turn", text: "already delivered" }]));
        control(h.root, "我已确认送达，接着跟踪结果").click();
      }
    }
    const complete = await h.waitStatus("completed");
    assert.equal(h.sends.length, decision === "resend" ? 2 : 1);
    assert.equal(complete.stages[0].sessionId, "existing");
    assert.equal(complete.stages[0].effort, "high");
    assert.deepEqual(h.sends.map(input => input.thinking), decision === "resend" ? ["high", undefined] : [undefined]);
    assert.equal(complete.stages[0].trackedTurnId, decision === "resend" ? "turn-1" : "existing-turn");
  });
}

test("long Unicode results use stage keys and legacy records migrate only after readback", async t => {
  const huge = "实际中文结果😀，打开会话查原文。\n".repeat(2100);
  assert.ok(new TextEncoder().encode(huge).length > 40 * 1024);
  const saved = draft([stage(0), stage(1)]);
  const old = legacyRun("old-run", [stage(0, { status: "completed", sessionId: "base", runtimeOutput: "旧记录" }), stage(1, { status: "completed" })], { status: "completed" });
  remember(saved, old);
  const h = await start(t, { storage: saved, outcomes: [{ text: `## 结论\n已修复模块\n${huge}` }] });
  assert.equal(record(saved, "old-run").stages[0].runtimeOutput, "旧记录");
  assert.ok(!saved.has("relay:run:old-run"));
  assert.ok(!saved.has("relay:templates:v1"));
  assert.ok(saved.has("relay:template:test-flow"));
  control(h.root, "开始任务接力").click();
  await until(() => saved.get("relay:history:index:v1")?.[0]?.id !== "old-run");
  const done = await h.waitStatus("completed");
  assert.match(done.stages[0].runtimeOutput, /按 UTF-8 字节截断/);
  assert.equal(done.stages[0].sessionId, "session-1");
  assert.match(done.stages[0].handoffPackage.truncation, /历史中的原始产出/);
  assert.ok(saved.has(`relay:run:${done.id}:stage:0`));
  assert.ok(saved.has(`relay:run:${done.id}:stage:1`));
  assert.ok(!saved.has(`relay:run:${done.id}`));
  for (const value of saved.values()) assert.ok(relay.jsonByteLength(value) < 32768);
});

test("partial storage failure retains the last committed run and dispose drops pending writes", async () => {
  const data = new Map<string, any>();
  const notifications: string[] = [];
  const initial = legacyRun("stable", [stage(0, { status: "running" }), stage(1, { status: "pending" })]);
  const state = { runCache: new Map(), historyIndex: [], storageWarning: "" };
  let reject = false;
  let finish: () => void = () => {};
  let blocking = false;
  let began = false;
  const sameSdk = {
    async get(key: string) { return data.get(key); },
    async set(key: string, value: Row) {
      if (reject && key.endsWith(":meta")) throw new Error("disk busy");
      if (blocking && key === "block") {
        began = true;
        await new Promise<void>(resolve => { finish = resolve; });
      }
      data.set(key, structuredClone(value));
    },
    async delete(key: string) { data.delete(key); },
  };
  const service = relay.createRelayStorage({ storage: sameSdk }, state, (scope: string) => notifications.push(scope));
  assert.equal(await service.persistRun(initial), true);
  reject = true;
  assert.equal(await service.persistRun({ ...initial, stages: [stage(0, { status: "completed", runtimeOutput: "new text" }), stage(1)] }), false);
  assert.match(state.storageWarning, /保存失败.*重启/);
  const cold = relay.createRelayStorage({ storage: sameSdk }, { runCache: new Map(), historyIndex: state.historyIndex }, () => {});
  assert.equal((await cold.loadRunDetail("stable")).stages[0].status, "running");
  blocking = true;
  const inflight = service.setPreference("block", "already started");
  await until(() => began);
  const delayed = service.setPreference("block", "must not land");
  service.scheduleDraft({ draftGoal: "also cancelled" });
  service.dispose();
  const notificationCount = notifications.length;
  finish();
  await Promise.all([inflight, delayed]);
  assert.equal(service.storageQueues.size, 0);
  assert.equal(state.runCache.size, 0);
  assert.equal(data.get("block"), "already started");
  assert.equal(data.has("relay:draft:v1"), false);
  assert.equal(notifications.length, notificationCount);
  assert.ok(record(data, "stable"));
  cold.dispose();
});

test("debounced drafts keep input identity, focus, selection and flush when leaving the builder", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const h = await start(t, { models: [catalog[0]] });
  const input = field(h.root, "goal");
  edit(input, "编辑");
  input.selectionStart = 1;
  input.selectionEnd = 2;
  edit(input, "编辑中的目标");
  t.mock.timers.tick(299);
  await setImmediate();
  assert.equal(h.writes.filter(key => key === "relay:draft:v1").length, 0);
  assert.equal(h.doc.activeElement, input);
  assert.equal(field(h.root, "goal"), input);
  assert.equal(input.selectionStart, 1);
  assert.equal(input.selectionEnd, 2);
  t.mock.timers.tick(1);
  await until(() => h.writes.includes("relay:draft:v1"));
  assert.equal(h.storage.get("relay:draft:v1").draftGoal, "编辑中的目标");
  edit(input, "切换时保存");
  control(h.root, "历史记录").click();
  await until(() => h.storage.get("relay:draft:v1").draftGoal === "切换时保存");
  control(h.root, "发起接力").click();
  assert.equal(field(h.root, "goal").value, "切换时保存");
});


test("stream views coalesce into one in-place update and a terminal frame wakes the runner immediately", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const h = await start(t, { storage: draft([stage(0), stage(1, { gate: "manual_confirm" })]), outcomes: [{ running: true }] });
  control(h.root, "开始任务接力").click();
  await until(() => h.listeners.has("session:session-1") && text(h.root).includes("stage 1 complete"));
  const listener = h.listeners.get("session:session-1")!;
  const linked = h.views.get("session-1")!;
  const output = h.root.querySelectorAll("[data-rl-output]").find(node => node.getAttribute("data-rl-output") === "0")!;
  listener({ ...linked, messages: [...linked.messages.slice(0, 1), { role: "assistant", turnId: "turn-1", text: "intermediate text" }] });
  listener({ ...linked, messages: [...linked.messages.slice(0, 1), { role: "assistant", turnId: "turn-1", text: "latest stream text" }] });
  t.mock.timers.tick(99);
  assert.doesNotMatch(output.textContent, /latest stream text/);
  t.mock.timers.tick(1);
  assert.match(output.textContent, /latest stream text/);
  assert.equal(h.root.querySelectorAll("[data-rl-output]")[0], output);
  const final = snapshot("session-1", [turn("turn-1")], [{ role: "assistant", turnId: "turn-1", text: "terminal text" }]);
  h.views.set("session-1", final);
  listener({ type: "turn.ended", turn_id: "turn-1", ...final });
  await h.waitStatus("waiting_gate");
  assert.match(text(h.root), /terminal text/);
  assert.equal(h.sends.length, 1);
  assert.equal(h.watched.size, 0);
});

test("host truncation markers, session model and tool verification stay bound to the attributed turn", () => {
  const baseline = relay.newBaselineSnapshot("target", "", { trackedTurnId: "bound" });
  const view = {
    ...snapshot("s", [turn("bound")], [
      { turnId: "bound", role: "user", text: "target" },
      { turnId: "bound", role: "assistant", text: "短输出\n…（内容已截断）" },
      { turnId: "bound", role: "tool", toolCalls: [{ name: "Shell", input: { command: "go test ./..." }, status: "completed", output: { exit_code: 0 } }] },
      { turnId: "older", role: "tool", toolCalls: [{ name: "Shell", input: { command: "npm test secret-old-command" }, status: "completed" }] },
    ]),
    session: { id: "s", model: "observed-model" },
  };
  const result = relay.extractStageOutcome(view, baseline);
  assert.equal(result.truncated, true);
  assert.equal(result.actualModel, "observed-model");
  const summary = relay.buildHandoffPackage({ outputText: result.outputText, tools: result.tools, truncated: result.truncated });
  assert.match(summary.verification, /go test \.\/\.\.\. · 退出码 0/);
  assert.doesNotMatch(summary.verification, /secret-old-command/);
  assert.match(summary.truncation, /宿主返回的原始产出已截断/);
});

test("4N review regressions: reused session untagged messages, oversized prompt budget, corrupted shard deletion, and right-panel draftGoal redraw", async t => {
  const promptText = "继续修复复用会话的单元测试";
  const baseWithTurn = {
    ...relay.newBaselineSnapshot(promptText, "", { trackedTurnId: "t2" }),
    freshSession: false,
    turnIds: new Set(["t1"]),
    baselineTurnIds: ["t1"],
    baselineLastMessageId: "a1",
  };
  const reusedView = {
    session: { id: "s-reuse", model: "kimi-k2" },
    turns: [turn("t1"), turn("t2")],
    messages: [
      { id: "u1", role: "user", text: "旧问题" },
      { id: "a1", role: "assistant", text: "旧回复" },
      { id: "m2", role: "user", text: promptText },
      { id: "a2", role: "assistant", text: "新回合的真实产出" },
    ],
  };
  const withTracked = relay.extractStageOutcome(reusedView, baseWithTurn);
  assert.equal(withTracked.verifiedNewTurn, true);
  assert.equal(withTracked.outputText, "新回合的真实产出");
  assert.equal(withTracked.attribution, "bounded_after_user");

  const baseReceiptOnly = {
    ...relay.newBaselineSnapshot(promptText, "", { receiptMessageId: "m2" }),
    freshSession: false,
    turnIds: new Set(["t1"]),
    baselineTurnIds: ["t1"],
    baselineLastMessageId: "a1",
  };
  const withReceipt = relay.extractStageOutcome(reusedView, baseReceiptOnly);
  assert.equal(withReceipt.verifiedNewTurn, true);
  assert.equal(withReceipt.latestTurnId, "t2");
  assert.equal(withReceipt.outputText, "新回合的真实产出");

  const conflictBase = {
    ...relay.newBaselineSnapshot(promptText, "", { trackedTurnId: "t_expected" }),
    freshSession: false,
    turnIds: new Set(["t1"]),
    baselineTurnIds: ["t1"],
    baselineLastMessageId: "a1",
  };
  const conflictResult = relay.extractStageOutcome(reusedView, conflictBase);
  assert.equal(conflictResult.verifiedNewTurn, false, "singleTurn fallback must reject turn conflicting with trackedTurnId");

  const hugePrompt = "超长自定义阶段模板提示词".repeat(1200);
  const sharded = relay.serializeRunShards({
    id: "run-huge",
    templateId: "custom",
    templateName: "超长模板",
    goal: "测试预算",
    cwd: "/tmp/demo",
    status: "completed",
    stages: [{
      id: "st1",
      name: "阶段 1",
      status: "completed",
      prompt: hugePrompt,
      runtimeOutput: "产出".repeat(2000),
      sentPrompt: "投递".repeat(2000),
      baselineTurnIds: Array.from({ length: 100 }, (_, i) => `turn-id-long-${i}`),
      handoffPackage: {
        goal: "目标".repeat(200),
        conclusions: "结论".repeat(3000),
        files: "file.ts\n".repeat(1500),
        verification: "go test ./...\n".repeat(1000),
        risks: "风险".repeat(3000),
        source: "来自阶段 1",
        truncation: "",
      },
    }],
    logs: [],
  });
  assert.ok(Buffer.byteLength(JSON.stringify(sharded.stages[0]), "utf8") <= 28_000);
  assert.equal(sharded.stages[0].promptTruncated, true);

  const oversizedTemplateErr = relay.validateTemplate({
    id: "tpl-big",
    name: "超大三阶段模板",
    stages: [
      { id: "s1", name: "一", prompt: "a".repeat(10_000) },
      { id: "s2", name: "二", prompt: "b".repeat(10_000) },
      { id: "s3", name: "三", prompt: "c".repeat(10_000) },
    ],
  });
  assert.match(oversizedTemplateErr, /28000/);

  const corruptStore = new Map<string, any>([
    ["relay:history:index:v1", [{ id: "corrupt-1", templateName: "坏记录", goal: "g", status: "interrupted", stageCount: 8, completedCount: 0 }]],
    ["relay:run:corrupt-1:meta", { id: "corrupt-1", templateName: "坏记录", goal: "g", status: "interrupted", stages: Array.from({ length: 8 }, (_, i) => ({ id: `s${i}` })), stageSlots: Array(8).fill(0) }],
    ["relay:run:corrupt-1:stage:7", { id: "s7", name: "八", status: "completed" }],
  ]);
  const h = await start(t, { storage: corruptStore });
  control(h.root, "历史记录").click();
  await until(() => text(h.root).includes("坏记录"));
  control(h.root, "删除").click();
  await until(() => !h.storage.has("relay:run:corrupt-1:meta") && !h.storage.has("relay:run:corrupt-1:stage:7"));
  assert.equal(h.storage.has("relay:run:corrupt-1:meta"), false);
  assert.equal(h.storage.has("relay:run:corrupt-1:stage:7"), false);

  const rightDoc = new RelayDocument();
  const mainEl = rightDoc.createElement("div");
  const rightEl = rightDoc.createElement("div");
  rightDoc.body.append(mainEl, rightEl);
  let openMain: (() => void) | undefined;
  let mainClean: (() => void) | undefined;
  let rightClean: (() => void) | undefined;
  const dualHandle = await relay.activate({
    plugin: { id: "kimicode-plus.relay", surface: "main" },
    storage: { async get() { return undefined; }, async set() {}, async delete() {} },
    models: { async list() { return catalog; } },
    sessions: { activeId: () => "base", async open() {}, async watch() {}, async unwatch() {} },
    events: { subscribe() { return { dispose() {} }; } },
    core: { async request(method: string) { return method === "sessions.list" ? { items: [{ id: "base", title: "Base", cwd: "/workspace" }] } : {}; } },
    ui: { theme: () => ({ scheme: "light" }), onThemeChange: () => ({ dispose() {} }) },
    sidebarNav: { add(entry: { open(): void }) { openMain = entry.open; } },
    mainArea: { mount({ render }: { render(node: FakeElement): () => void }) { mainClean = render(mainEl); return { dispose: () => mainClean?.() }; } },
    rightPanel: { mount({ render }: { render(node: FakeElement): () => void }) { rightClean = render(rightEl); return { dispose: () => rightClean?.() }; } },
    onDispose() {},
    log() {},
  });
  t.after(() => { mainClean?.(); rightClean?.(); dualHandle.dispose(); });
  openMain!();
  await until(() => mainEl.querySelector("textarea") !== null && rightEl.querySelector("textarea") !== null);
  const rightInput = rightEl.querySelector("textarea") as Field;
  rightInput.value = "从右侧栏同步过来的新目标";
  rightInput.dispatchEvent({ type: "input", preventDefault() {}, stopPropagation() {} });
  control(rightEl, "配每步模型").click();
  await until(() => (mainEl.querySelector("textarea") as Field)?.value === "从右侧栏同步过来的新目标");
  assert.equal((mainEl.querySelector("textarea") as Field).value, "从右侧栏同步过来的新目标");
});

test("Final audit P2: relay budgets long run.meta.goal for dispatch and shards valid large template drafts cleanly", async t => {
  const longGoal = "长目标需求背景说明".repeat(1200);
  assert.ok(Buffer.byteLength(longGoal, "utf8") > 28_000);

  const sharded = relay.serializeRunShards({
    id: "run-long-goal",
    templateId: "builtin-plan-impl-review",
    templateName: "规划 → 实现 → 审查",
    goal: longGoal,
    cwd: "/workspace/repo",
    status: "running",
    currentStageIndex: 0,
    startedAt: "2026-12-08T00:00:00.000Z",
    stages: [
      { id: "st-1", name: "规划方案", status: "dispatching", prompt: "分析：{{goal}}", sentPrompt: `分析：${longGoal}` },
      { id: "st-2", name: "代码实现", status: "pending", prompt: "实现：{{goal}}" },
    ],
    logs: [
      { at: "2026-12-08T00:00:00.000Z", level: "info", text: "准备发往新对话", stageIndex: 0 },
    ],
  });
  assert.ok(relay.jsonByteLength(sharded.meta) <= 28_000);
  assert.equal(sharded.meta.goalTruncated, true);
  assert.equal(sharded.meta.logs.length, 1, "recent logs should be preserved when trimming huge goal");
  assert.ok(relay.jsonByteLength(sharded.stages[0]) <= 28_000);

  // End-to-end: starting a relay with a >28 KiB goal must pass persistRun and dispatch stage 1
  const h = await start(t, { outcomes: [{ text: "第一阶段完成" }, { text: "第二阶段完成" }, { text: "第三阶段完成" }] });
  edit(field(h.root, "goal"), longGoal);
  control(h.root, "开始任务接力").click();
  await until(() => h.sends.length >= 1, () => text(h.root));
  assert.ok(h.sends.length >= 1, "long goal must not fail dispatchStage persistRun gate");
  assert.equal(text(h.root).includes("投递前记录未能保存"), false);

  // Valid ~24.6 KiB 3-stage template + ~5.2 KiB draftGoal must persist via sharded draft with zero warning & lossless reload
  const bigTemplate = {
    id: "tpl-large-valid",
    name: "三阶段大模板",
    description: "用于验证 28 KiB 草稿分片",
    builtin: false,
    stages: [
      { id: "s1", name: "阶段一", model: "", target: "new_session", handoffMode: "normal", gate: "auto_on_clean", prompt: "a".repeat(8000) },
      { id: "s2", name: "阶段二", model: "", target: "new_session", handoffMode: "normal", gate: "auto_on_clean", prompt: "b".repeat(8000) },
      { id: "s3", name: "阶段三", model: "", target: "new_session", handoffMode: "normal", gate: "auto_on_clean", prompt: "c".repeat(8000) },
    ],
  };
  assert.equal(relay.validateTemplate(bigTemplate), "", "fixture template must be valid <= 28 KiB");
  const mediumGoal = "需求细则".repeat(450); // ~5.4 KiB UTF-8
  assert.ok(relay.jsonByteLength({ editingTemplate: bigTemplate, draftGoal: mediumGoal }) > 28_000);

  const backing = new Map<string, any>();
  const draftState = { storageWarning: "", historyIndex: [], runCache: new Map(), currentRun: null };
  const draftSvc = relay.createRelayStorage(
    {
      storage: {
        async get(key: string) { return backing.has(key) ? structuredClone(backing.get(key)) : undefined; },
        async set(key: string, value: any) {
          assert.ok(relay.jsonByteLength(value) <= 28_000, `draft key ${key} exceeded 28 KiB`);
          backing.set(key, structuredClone(value));
        },
        async delete(key: string) { backing.delete(key); },
      },
      log() {},
    },
    draftState,
    () => {},
  );
  t.after(() => draftSvc.dispose());

  draftSvc.scheduleDraft({
    selectedTemplateId: bigTemplate.id,
    editingTemplate: bigTemplate,
    draftGoal: mediumGoal,
    draftCwd: "/workspace/repo",
    draftBaseSessionId: "base",
    rightQuickTemplateId: bigTemplate.id,
    rightQuickGoal: "",
  });
  const ok = await draftSvc.flushDraft();
  assert.equal(ok, true);
  assert.equal(draftState.storageWarning, "");
  assert.ok(backing.has(relay.DRAFT_KEY));
  assert.ok(backing.has(relay.DRAFT_TEMPLATE_KEY));

  const reloaded = await draftSvc.loadDraft();
  assert.equal(reloaded.draftGoal, mediumGoal);
  assert.deepEqual(reloaded.editingTemplate, bigTemplate);

  // Oversized unsaved template (>28 KiB) + oversized goal (>28 KiB) must also stay within budget without warning
  const oversizedTemplate = {
    ...bigTemplate,
    stages: bigTemplate.stages.map(s => ({ ...s, prompt: "超长未保存提示词".repeat(800) })),
  };
  draftSvc.scheduleDraft({
    selectedTemplateId: oversizedTemplate.id,
    editingTemplate: oversizedTemplate,
    draftGoal: longGoal,
    draftCwd: "/workspace/repo",
    draftBaseSessionId: "base",
    rightQuickTemplateId: oversizedTemplate.id,
    rightQuickGoal: longGoal,
  });
  const oversizedOk = await draftSvc.flushDraft();
  assert.equal(oversizedOk, true);
  assert.equal(draftState.storageWarning, "");
  assert.ok(relay.jsonByteLength(backing.get(relay.DRAFT_KEY)) <= 28_000);
  assert.ok(relay.jsonByteLength(backing.get(relay.DRAFT_TEMPLATE_KEY)) <= 28_000);

  // Clearing editingTemplate deletes DRAFT_TEMPLATE_KEY
  draftSvc.scheduleDraft({
    selectedTemplateId: bigTemplate.id,
    editingTemplate: null,
    draftGoal: "短目标",
    draftCwd: "/workspace/repo",
    draftBaseSessionId: "base",
    rightQuickTemplateId: bigTemplate.id,
    rightQuickGoal: "",
  });
  assert.equal(await draftSvc.flushDraft(), true);
  assert.equal(backing.has(relay.DRAFT_TEMPLATE_KEY), false);

  // Re-review boundary regressions:
  // 1) Oversized template.name / 6-stage stage.name with normal 100-300B prompts must never throw
  const longNameCases = [
    {
      id: "tpl-repro-a1",
      name: "多阶段长名模板",
      description: "",
      stages: Array.from({ length: 6 }, (_, i) => ({
        id: `s${i + 1}`, name: `阶段${i + 1}_` + "n".repeat(4800), prompt: "p".repeat(150),
      })),
    },
    {
      id: "tpl-repro-a2",
      name: "x".repeat(30_000),
      description: "",
      stages: [
        { id: "s1", name: "一", prompt: "p".repeat(120) },
        { id: "s2", name: "二", prompt: "q".repeat(120) },
      ],
    },
    {
      id: "tpl-repro-a3",
      name: "x".repeat(27_800),
      description: "",
      stages: [
        { id: "s1", name: "一", prompt: "p".repeat(100) },
        { id: "s2", name: "二", prompt: "q".repeat(120) },
      ],
    },
  ];
  for (const tpl of longNameCases) {
    const split = relay.splitAndBudgetDraft({ editingTemplate: tpl, draftGoal: "ok" });
    assert.ok(relay.jsonByteLength(split.meta) <= 28_000);
    assert.ok(relay.jsonByteLength(split.editingTemplate) <= 28_000);
  }

  // 2) Exact 28,000-byte boundary scan on serializeRunShards (start === 0 marker.trimStart() vs marker 2-byte delta)
  let hitExact28000 = false;
  for (let pad = 27_610; pad <= 27_630; pad += 1) {
    const boundary = relay.serializeRunShards({
      id: "run-b",
      templateId: "tpl",
      templateName: "t",
      goal: "g".repeat(200),
      cwd: "/w",
      status: "running",
      currentStageIndex: 0,
      startedAt: "2026-12-08T00:00:00.000Z",
      extraPad: "z".repeat(pad),
      stages: [{ id: "s1", name: "一", status: "pending", prompt: "p" }],
      logs: [],
    });
    const bytes = relay.jsonByteLength(boundary.meta);
    assert.ok(bytes <= 28_000, `boundary pad=${pad} overflowed (${bytes})`);
    if (bytes === 28_000) hitExact28000 = true;
  }
  assert.equal(hitExact28000, true, "boundary scan must exercise exact 28000-byte start===0 case");

  for (let pad = 27_600; pad <= 27_800; pad += 1) {
    const gated = relay.serializeRunShards({
      id: "run-g",
      templateId: "tpl",
      templateName: "t",
      goal: "g".repeat(200),
      gateMessage: "m".repeat(pad),
      cwd: "/w",
      status: "running",
      currentStageIndex: 0,
      startedAt: "2026-12-08T00:00:00.000Z",
      stages: [{ id: "s1", name: "一", status: "pending", prompt: "p" }],
      logs: [],
    });
    assert.ok(relay.jsonByteLength(gated.meta) <= 28_000, `gateMessage pad=${pad} overflowed`);
  }

  // 3) Extreme stage counts (140, 180, 220 stages) in budgetTemplateDraft must never throw
  for (const stageCount of [140, 180, 220]) {
    const extreme = {
      id: `tpl-extreme-${stageCount}`,
      name: "极端阶段数模板",
      description: "",
      stages: Array.from({ length: stageCount }, (_, i) => relay.normalizeStage({ id: `s${i + 1}`, name: `阶段 ${i + 1}`, prompt: "p".repeat(100) }, i)),
    };
    const split = relay.splitAndBudgetDraft({ editingTemplate: extreme, draftGoal: "ok" });
    assert.ok(relay.jsonByteLength(split.editingTemplate) <= 28_000, `${stageCount} stages overflowed`);
    if (stageCount <= 180) {
      assert.equal(split.editingTemplate.stages.length, stageCount, "<=180 stages should fit by clearing prompts without dropping stages");
    }
  }

  // 4) Re-serialization must preserve existing *Truncated: true flags
  const firstRun = relay.serializeRunShards({
    id: "run-reserial",
    templateId: "tpl",
    templateName: "t",
    goal: longGoal,
    cwd: "/w",
    status: "running",
    currentStageIndex: 0,
    startedAt: "2026-12-08T00:00:00.000Z",
    stages: [{ id: "s1", name: "一", status: "pending", prompt: "p" }],
    logs: [],
  });
  assert.equal(firstRun.meta.goalTruncated, true);
  const secondRun = relay.serializeRunShards({ ...firstRun.meta, stages: firstRun.stages, logs: [] });
  assert.equal(secondRun.meta.goalTruncated, true, "re-serializing truncated run must preserve goalTruncated");

  const firstDraft = relay.splitAndBudgetDraft({
    selectedTemplateId: bigTemplate.id,
    editingTemplate: oversizedTemplate,
    draftGoal: longGoal,
    rightQuickGoal: longGoal,
  });
  assert.equal(firstDraft.meta.draftGoalTruncated, true);
  assert.equal(firstDraft.meta.rightQuickGoalTruncated, true);
  assert.equal(firstDraft.meta.editingTemplateTruncated, true);
  const secondDraft = relay.splitAndBudgetDraft({ ...firstDraft.meta, editingTemplate: firstDraft.editingTemplate });
  assert.equal(secondDraft.meta.draftGoalTruncated, true, "re-serializing truncated draft must preserve draftGoalTruncated");
  assert.equal(secondDraft.meta.rightQuickGoalTruncated, true, "re-serializing truncated draft must preserve rightQuickGoalTruncated");
  assert.equal(secondDraft.meta.editingTemplateTruncated, true, "re-serializing truncated draft must preserve editingTemplateTruncated");

  // 5) serializeStage tight boundary with entryDecision.note / handoffText must not overshoot or omit promptTruncated
  for (const [noteLen, promptLen] of [[27412, 120], [27482, 50], [29000, 120]]) {
    const res = relay.serializeRunShards({
      id: "run-stage-tight",
      templateId: "tpl",
      templateName: "t",
      goal: "g",
      cwd: "/w",
      status: "running",
      currentStageIndex: 0,
      startedAt: "2026-12-08T00:00:00.000Z",
      stages: [{
        id: "s1",
        name: "一",
        status: "running",
        prompt: "p".repeat(promptLen),
        sentPrompt: "s".repeat(500),
        runtimeOutput: "r".repeat(500),
        entryDecision: { note: "n".repeat(noteLen), handoffText: "h".repeat(1200) },
      }],
      logs: [],
    });
    const st = res.stages[0];
    assert.ok(relay.jsonByteLength(st) <= 28_000);
    if (st.prompt !== "p".repeat(promptLen)) {
      assert.equal(st.promptTruncated, true, "truncated stage.prompt must always set promptTruncated");
    }
  }
});

test("quick handoff binds preview to source and draft and never retries an ambiguous receipt", async t => {
  const doc = new RelayDocument();
  const host = doc.createElement("div");
  doc.body.append(host);
  let source = "A", mismatch = true, commits = 0;
  const handle = await relay.activate({
    storage: { async get() {}, async set() {} },
    sessions: { activeId: () => source },
    rightPanel: { mount({ render }: { render(root: FakeElement): () => void }) { return { dispose: render(host) }; } },
    handoff: {
      async preview(input: Row) {
        return { ...input, newSession: true, cwd: mismatch ? undefined : input.cwd, bytes: new TextEncoder().encode(input.text).length };
      },
      async commit() { commits++; return { sessionId: "B", session_id: "C", created: true }; },
    },
    core: { async request() { return { items: [] }; } },
  });
  t.after(() => handle.dispose());
  await setImmediate();
  field(host, "qh-toggle").click();
  edit(field(host, "qh-text"), "目标");
  edit(field(host, "qh-cwd"), "/demo");
  control(host, "预览交接").click();
  await until(() => text(host).includes("预览目录"));
  mismatch = false;
  const preview = async () => {
    control(host, "预览交接").click();
    await until(() => text(host).includes("创建并发送"));
  };
  await preview();
  edit(field(host, "qh-text"), "新的目标");
  assert.doesNotMatch(text(host), /创建并发送/);
  await preview();
  source = "D";
  control(host, "创建并发送").click();
  assert.equal(commits, 0);
  control(host, "使用当前会话").click();
  assert.equal(field(host, "qh-text").value, "新的目标");
  await preview();
  const commit = control(host, "创建并发送");
  commit.click(); commit.click();
  await until(() => text(host).includes("不会自动重发"));
  assert.equal(commits, 1);
  assert.doesNotMatch(text(host), /打开新会话/);
});

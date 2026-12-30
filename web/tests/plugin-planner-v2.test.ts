import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { createPluginRuntime, shouldActivateOnStartup } from "../src/plugin-runtime/runtime.js";
import type { PluginModule, PlannerThread } from "../src/plugin-sdk/index.js";
import { FakeDocument, FakeElement } from "./helpers/fake-dom.js";

const source = readFileSync("../plugins/planner/renderer.js", "utf8");
const manifest = JSON.parse(readFileSync("../plugins/planner/plugin.json", "utf8"));
const artifact = `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const planner = await import(artifact);
const { DRAFT_KEYS, DRAFT_BUDGET } = planner;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

async function settled() {
  await new Promise<void>(resolve => setImmediate(resolve));
}

class PanelElement extends FakeElement {
  value = "";
  disabled = false;
  checked = false;
  readOnly = false;
  shadowRoot: PanelElement | null = null;
  scrollHeight = 200;
  scrollTop = 0;
  clientHeight = 200;
  bounds = { left: 10, top: 20, width: 320, height: 480 };

  attachShadow() {
    this.shadowRoot = new PanelElement("shadow");
    this.shadowRoot.ownerDocument = this.ownerDocument;
    this.shadowRoot.setConnected(this.isConnected);
    return this.shadowRoot;
  }
  override setConnected(value: boolean) {
    super.setConnected(value);
    this.shadowRoot?.setConnected(value);
  }
  getBoundingClientRect() { return this.bounds; }
  focus() {}
  fire(type: string) {
    this.dispatchEvent({ type, preventDefault() {}, stopPropagation() {} });
  }
}

class PanelDocument extends FakeDocument {
  windowEvents = new EventTarget();
  frames = new Map<number, () => void>();
  created = 0;
  private frame = 0;
  defaultView = {
    addEventListener: (name: string, listener: EventListener) => this.windowEvents.addEventListener(name, listener),
    removeEventListener: (name: string, listener: EventListener) => this.windowEvents.removeEventListener(name, listener),
    requestAnimationFrame: (fn: () => void) => {
      this.frames.set(++this.frame, fn);
      return this.frame;
    },
    cancelAnimationFrame: (frame: number) => { this.frames.delete(frame); },
  };
  paint() {
    const frames = [...this.frames.values()];
    this.frames.clear();
    for (const frame of frames) frame();
  }
  override createElement(tag: string) {
    this.created++;
    const element = new PanelElement(tag);
    element.ownerDocument = this;
    return element;
  }
  createTextNode(text: string) {
    const element = this.createElement("text");
    Object.assign(element, { nodeType: 3, nodeValue: text, textContent: text });
    return element;
  }
  createDocumentFragment() { return this.createElement("fragment"); }
}

function control(root: FakeElement, selector: string): PanelElement {
  const found = root.querySelector(selector);
  assert.ok(found, `missing ${selector}`);
  return found as PanelElement;
}

function button(root: FakeElement, label: string): PanelElement {
  const found = root.querySelectorAll("button").find(node => node.textContent === label);
  assert.ok(found, `missing ${label}`);
  return found as PanelElement;
}

function thread(change: Partial<PlannerThread> = {}): PlannerThread {
  return {
    id: "thread-1", title: "已有规划", revision: 1, status: "idle", messages: [],
    preset: "review", model: "model-1", options: { context: true, skills: false, tools: true, readOnly: true },
    ...change,
  };
}

function host(initial = thread()) {
  const values = new Map<string, unknown>();
  const disposers: Array<() => void> = [];
  const events = new Map<string, (value: unknown) => void>();
  const logs: string[] = [];
  let mountPanel!: (element: PanelElement) => () => void;
  const plannerApi = {
    async threads() { return [initial]; },
    async get(_id: string) { return initial; },
    async configure(_id: string, input: Pick<PlannerThread, "preset" | "model" | "options">) {
      return thread({ ...input, revision: 2 });
    },
    async send(_id: string, _message: string) { return thread({ status: "running", revision: 5 }); },
    async retry(_id: string, _revision: number) { return thread({ status: "running", revision: 2 }); },
    async stop(_id: string) { return thread({ status: "stopped", revision: 3 }); },
  };
  const ctx = {
    plugin: { id: manifest.id },
    storage: {
      async get(key: string) { return values.get(key); },
      async set(key: string, value: unknown) { values.set(key, value); },
      async delete(key: string) { values.delete(key); },
    },
    planner: plannerApi,
    models: { async list() { return [{ id: "model-1", name: "Model 1" }]; } },
    events: {
      on(topic: string, handler: (value: unknown) => void) {
        events.set(topic, handler);
        return { dispose() { events.delete(topic); } };
      },
    },
    onDispose(dispose: () => void) { disposers.push(dispose); },
    log(_level: string, message: string) { logs.push(message); },
    rightPanel: {
      mount(def: { render(element: PanelElement): () => void }) {
        mountPanel = def.render;
        return { open() {}, close() {} };
      },
    },
  };
  return {
    ctx, values, plannerApi, events, logs,
    mount(doc: PanelDocument, width = 320) {
      const element = doc.createElement("div");
      element.bounds.width = width;
      doc.body.append(element);
      const unmount = mountPanel(element);
      const root = (element.children[0] as PanelElement).shadowRoot!;
      return { element, root, unmount };
    },
    dispose() { for (const dispose of disposers.splice(0).reverse()) dispose(); },
  };
}

async function chooseThread(root: FakeElement) {
  control(root, 'button[aria-label="更多"]').click();
  await settled();
  button(root, "已有规划").click();
  await settled();
}

for (const [status, label] of [["quota", "解除等待后继续"], ["truncated", "从截断处继续"]] as const) {
  test(`P0-01: ${status} without error renders its continue action`, async () => {
    const h = host(thread({ status, canContinue: true }));
    const doc = new PanelDocument();
    h.values.set("planner.source", "local");
    let retries = 0;
    h.plannerApi.retry = async (_id, revision) => {
      retries++;
      assert.equal(revision, 1);
      return thread({ revision: 2, status: "running" });
    };
    await planner.activate(h.ctx);
    try {
      const { root } = h.mount(doc);
      await chooseThread(root);
      const retry = button(root, label);
      assert.equal(retry.disabled, false);
      assert.equal(root.querySelector(".ekd-scroll .is-error"), null);
      retry.click();
      await settled();
      assert.equal(retries, 1);
      assert.equal(doc.listenerCount("visibilitychange"), 1);
    } finally { h.dispose(); }
  });
}

test("P0-02: retry holds both the in-flight and the running lock", async () => {
  const h = host(thread({ status: "truncated", canContinue: true }));
  const doc = new PanelDocument();
  const pending = deferred<PlannerThread>();
  h.values.set("planner.source", "local");
  const calls: string[] = [];
  h.plannerApi.retry = async () => { calls.push("retry"); return pending.promise; };
  h.plannerApi.send = async () => { calls.push("send"); return thread(); };
  await planner.activate(h.ctx);
  try {
    const { root } = h.mount(doc);
    await chooseThread(root);
    const retry = button(root, "从截断处继续");
    const send = button(root, "发送");
    const input = control(root, 'textarea[aria-label="规划内容"]');
    input.value = "另一个目标";
    input.fire("input");
    retry.click();
    retry.click();
    send.click();
    await settled();
    assert.deepEqual(calls, ["retry"]);
    pending.resolve(thread({ status: "running", revision: 2 }));
    await settled();
    assert.equal(send.disabled, true);
    retry.click();
    send.click();
    assert.deepEqual(calls, ["retry"]);
    h.events.get("planner:thread-1")!(thread({ revision: 3 }));
    doc.paint();
    assert.equal(send.disabled, false);
  } finally { h.dispose(); }
});

test("P0-02: a queued read-only setting wins and send waits for confirmation", async () => {
  const h = host();
  const doc = new PanelDocument();
  h.values.set("planner.source", "local");
  const writes: Array<Pick<PlannerThread, "preset" | "model" | "options">> = [];
  const stale = deferred<PlannerThread>();
  const latest = deferred<PlannerThread>();
  let sends = 0;
  h.plannerApi.configure = async (_id, input) => {
    writes.push(input);
    return writes.length === 1 ? stale.promise : latest.promise;
  };
  h.plannerApi.send = async () => { sends++; return thread({ revision: 4, status: "running" }); };
  await planner.activate(h.ctx);
  try {
    const { root } = h.mount(doc);
    await chooseThread(root);
    const preset = control(root, 'select[aria-label="规划预设"]');
    preset.value = "full";
    preset.fire("change");
    await settled();
    assert.equal(writes[0]!.options?.readOnly, false);
    preset.value = "review";
    preset.fire("change");
    const input = control(root, 'textarea[aria-label="规划内容"]');
    input.value = "只讨论实现策略";
    input.fire("input");
    button(root, "发送").click();
    await settled();
    assert.equal(writes.length, 1);
    assert.equal(sends, 0);
    stale.resolve(thread({ ...writes[0], revision: 2 }));
    await settled();
    assert.equal(writes.length, 2);
    assert.equal(writes[1]!.options?.readOnly, true);
    assert.equal(sends, 0);
    assert.equal(preset.value, "review");
    latest.resolve(thread({ ...writes[1], revision: 3 }));
    await settled();
    assert.equal(sends, 1);
  } finally { h.dispose(); }
});

test("quota wait can be stopped after account and model changes invalidate effort", async () => {
  const h = host(thread({ status: "quota", options: { ...thread().options, effort: "deep" } }));
  const doc = new PanelDocument();
  h.values.set("planner.source", "local");
  let levels = ["deep"], stops = 0, retries = 0;
  h.ctx.models.list = async () => [{ id: "model-1", name: "Model 1", support_efforts: levels }];
  h.plannerApi.stop = async () => { stops++; return thread({ status: "stopped", revision: 2 }); };
  h.plannerApi.retry = async () => { retries++; return thread(); };
  await planner.activate(h.ctx);
  try {
    const { root } = h.mount(doc);
    await chooseThread(root);
    const effort = control(root, 'select[aria-label="思考程度"]');
    assert.equal(effort.value, "deep");
    for (const name of ["ekd:official-config-changed", "ekd:config-saved", "ekd:account-switched"]) {
      levels = ["quick-" + name];
      doc.windowEvents.dispatchEvent(new Event(name));
      await settled();
      assert.equal(effort.value, "deep");
      assert.ok(effort.children.some(item => (item as PanelElement).value === levels[0]));
      assert.equal(button(root, "解除等待后继续").disabled, true);
    }
    button(root, "解除额度等待").click();
    await settled();
    assert.equal(stops, 1);
    assert.equal(retries, 0);
    assert.equal(effort.disabled, false);
    assert.equal(button(root, "发送").disabled, true);
  } finally { h.dispose(); }
});

for (const mode of ["confirmed", "readback", "refresh", "rejected", "missing", "stale", "unsupported", "legacy", "clear"] as const) {
  test(`local effort before first send with no options in create response (${mode})`, async () => {
    const h = host();
    h.values.set("planner.source", "local");
    h.values.set("planner.settings", { model: "model-1", preset: "review", ...(mode === "legacy" ? {} : { effort: "intensive" }) });
    h.ctx.models.list = async () => [
      { id: "model-1", name: "Model 1", support_efforts: ["intensive", "brief", "brief"] },
      { id: "other", name: "Model 2", adaptive_thinking: true },
    ];
    const sends: unknown[][] = [];
    const writes: string[] = [];
    const expected = mode === "legacy" || mode === "clear" ? undefined : "intensive";
    const noOptions = thread({ options: undefined });
    Object.assign(h.plannerApi, { async create(input: PlannerThread) {
      writes.push("create");
      assert.equal(input.options?.effort, expected);
      assert.equal(Object.hasOwn(input.options!, "effort"), expected !== undefined);
      return noOptions;
    } });
    h.plannerApi.get = async () => noOptions;
    h.plannerApi.configure = async (_id, input) => {
      writes.push("configure");
      assert.equal(input.options?.effort, "intensive");
      if (mode === "rejected") throw new Error("rejected");
      if (mode === "missing") return noOptions;
      if (mode === "readback") {
        h.plannerApi.get = async () => thread({ ...input, revision: 7 });
        return thread({ ...input, revision: 0 });
      }
      return thread({ ...input, revision: mode === "stale" ? 0 : 7 });
    };
    h.plannerApi.send = async (...args) => {
      sends.push(args);
      return thread({ status: "running", revision: 8 });
    };
    await planner.activate(h.ctx);
    try {
      const doc = new PanelDocument();
      const { root } = h.mount(doc);
      await settled();
      const effort = control(root, 'select[aria-label="思考程度"]');
      assert.deepEqual(effort.children.map(option => (option as PanelElement).value), ["", "intensive", "brief"]);
      assert.equal(effort.value, mode === "legacy" ? "" : "intensive");
      const input = control(root, 'textarea[aria-label="规划内容"]');
      input.value = "first prompt";
      input.fire("input");
      if (mode === "refresh") {
        const list = h.ctx.models.list;
        h.ctx.models.list = async () => { throw new Error("offline"); };
        doc.windowEvents.dispatchEvent(new Event("ekd:account-switched"));
        await settled();
        button(root, "发送").click();
        await settled();
        assert.deepEqual(writes, []);
        assert.deepEqual(sends, []);
        assert.equal(input.value, "first prompt");
        assert.equal(effort.value, "intensive");
        assert.equal(effort.getAttribute("aria-invalid"), "false");
        assert.equal(button(root, "发送").disabled, false);
        h.ctx.models.list = list;
      } else if (mode === "unsupported") {
        const model = control(root, 'select[aria-label="规划模型"]');
        model.value = "other";
        model.fire("change");
        assert.equal(effort.value, "intensive");
        assert.equal(button(root, "发送").disabled, true);
      } else if (mode === "clear") {
        effort.value = "";
        effort.fire("change");
      }
      button(root, "发送").click();
      await settled();
      if (mode === "confirmed" || mode === "readback" || mode === "refresh") {
        assert.deepEqual(writes, ["create", "configure"]);
        assert.deepEqual(sends, [["thread-1", "first prompt", "", 7]]);
      } else if (mode === "legacy" || mode === "clear") {
        assert.deepEqual(sends, [["thread-1", "first prompt", ""]]);
        assert.equal(Object.hasOwn(h.values.get("planner.settings") as object, "effort"), false);
      } else {
        if (mode === "unsupported") assert.deepEqual(writes, []);
        assert.deepEqual(sends, []);
        assert.equal(input.value, "first prompt");
      }
    } finally { h.dispose(); }
  });
}

test("P0-02: conflicting planner readback blocks sending and keeps the draft", async () => {
  const h = host();
  const doc = new PanelDocument();
  h.values.set("planner.source", "local");
  let sends = 0;
  h.plannerApi.configure = async () => thread();
  h.plannerApi.send = async () => { sends++; return thread(); };
  await planner.activate(h.ctx);
  try {
    const { root } = h.mount(doc);
    await chooseThread(root);
    const preset = control(root, 'select[aria-label="规划预设"]');
    preset.value = "full";
    preset.fire("change");
    const input = control(root, 'textarea[aria-label="规划内容"]');
    input.value = "保留当前输入";
    input.fire("input");
    button(root, "发送").click();
    await settled();
    assert.equal(sends, 0);
    assert.equal(input.value, "保留当前输入");
    assert.match(control(root, ".ekd-banner span").textContent, /核心未确认最新规划配置/);
  } finally { h.dispose(); }
});

test("P1-01: adapter serializes live headings, detached text, lists and fenced code", () => {
  function text(value: string) { return { nodeType: 3, nodeValue: value, textContent: value }; }
  function element(tagName: string, ...childNodes: Array<ReturnType<typeof text> | { textContent: string }>) {
    return { tagName, nodeType: 1, childNodes, innerText: "FLATTENED", textContent: childNodes.map(child => child.textContent).join("") };
  }
  const tree = element("MAIN", text("页首"), element("H2", text("目标")), element("P", text("第一段")),
    element("OL", element("LI", text("步骤甲")), element("LI", text("步骤乙"))),
    element("PRE", text("line 1\n\n\nCopy\nline 4")), text("游离文本"), element("P", text("末段")));
  const result = runInNewContext(`(${planner.GENERIC_PAGE_ADAPTER_SOURCE})({})`, {
    document: { querySelector: (selector: string) => selector === "main" ? tree : null, querySelectorAll: () => [] },
  });
  assert.equal(result.messages[0].text, "页首\n## 目标\n第一段\n1. 步骤甲\n2. 步骤乙\n```\nline 1\n\n\nCopy\nline 4\n```\n游离文本\n末段");
});

test("P1-01: controlled composer uses the owner realm's native setter and verifies the resulting value", async () => {
  let observed = "";
  let trackedWrites = 0;
  let rollback = false;
  class TextArea {
    tagName = "TEXTAREA";
    data = "旧稿";
    ownerDocument = doc;
    set value(value: string) { this.data = value; }
    get value() { return this.data; }
    dispatchEvent(event: Event) {
      if (event.type === "input") observed = this.value;
      if (event.type === "change" && rollback) this.data = "回写旧稿";
    }
  }
  const doc = { defaultView: { HTMLTextAreaElement: TextArea, Event }, querySelector: () => input };
  const input = new TextArea();
  Object.defineProperty(input, "value", {
    get: () => input.data, set: () => { trackedWrites++; },
  });
  const run = runInNewContext(`(${planner.COMPOSER_SOURCE})`, {
    document: doc, location: { href: "https://chatgpt.com" }, crypto: { randomUUID: () => "ticket" },
    setTimeout: (fn: () => void) => fn(),
  });
  const selectors = ["textarea"];
  const first = await run({ selectors });
  assert.equal((await run({ selectors, mode: "write", ticket: first.ticket, text: "方案" })).ok, true);
  assert.equal(observed, "方案");
  assert.equal(trackedWrites, 0);
  rollback = true;
  const second = await run({ selectors });
  assert.equal((await run({ selectors, mode: "write", ticket: second.ticket, text: "第二份方案" })).ok, false);
});

test("P1-01: clearing a draft refreshes the frame and actions immediately", async () => {
  const h = host();
  const doc = new PanelDocument();
  h.values.set(DRAFT_KEYS.web, "网页计划草稿");
  await planner.activate(h.ctx);
  try {
    const { root } = h.mount(doc);
    const frame = control(root, ".ekd-draftbar");
    const clear = button(frame, "清空草稿");
    const resume = button(frame, "继续编辑");
    assert.equal(frame.hidden, false);
    assert.equal(resume.disabled, false);
    clear.click();
    assert.equal(frame.hidden, true);
    assert.equal(clear.disabled, true);
    assert.equal(resume.disabled, true);
    await settled();
    assert.equal(h.values.get(DRAFT_KEYS.web), "");
  } finally { h.dispose(); }
});

test("P1-02: summaries favor live events and preserve success after cleanup failure", async () => {
  const issues: string[] = [];
  let read = 0;
  let listener!: (value: PlannerThread) => void;
  const plan = "## 验收\n核对测试输出";
  const result = planner.runWebSummarization({
    planner: {
      async create(input: PlannerThread) {
        assert.equal(Object.hasOwn(input.options ?? {}, "effort"), false);
        return thread();
      },
      async send() { return thread({ status: "running", revision: 2 }); },
      async get() { read++; throw new Error("unexpected poll"); },
      async remove() { throw new Error("cleanup offline"); },
    },
    events: { on(_topic: string, accept: typeof listener) { listener = accept; return { dispose() {} }; } },
    onCleanupError(_label: string, error: Error) { issues.push(error.message); },
    wait: { initial: 500, timeout: 2_000 },
  }, { model: "model-1", text: "从网页整理规划", effort: "intensive" });
  await settled();
  listener(thread({ revision: 3, messages: [{ id: "reply", role: "assistant", text: plan }] }));
  assert.equal(await result, plan);
  assert.equal(read, 0);
  assert.deepEqual(issues, ["cleanup offline"]);
});

test("P1-02: silent reads back off and cancel stops both polling and the temporary thread", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const calls: string[] = [];
  let cancel!: () => Promise<void>;
  const running = thread({ revision: 2, status: "running" });
  const result = planner.runWebSummarization({
    planner: {
      async create() { return thread(); },
      async send() { return running; },
      async get() { calls.push("get"); return running; },
      async stop() { calls.push("stop"); },
      async remove() { calls.push("remove"); },
    },
    onCancelReady(stop: typeof cancel) { cancel = stop; },
    wait: { initial: 10, max: 80 },
  }, { model: "model-1", text: "需要取消的归纳" });
  await settled();
  t.mock.timers.tick(9);
  assert.deepEqual(calls, []);
  t.mock.timers.tick(1);
  await settled();
  assert.deepEqual(calls, ["get"]);
  t.mock.timers.tick(19);
  assert.deepEqual(calls, ["get"]);
  t.mock.timers.tick(1);
  await settled();
  assert.deepEqual(calls, ["get", "get"]);
  const rejected = assert.rejects(result, /已取消模型归纳/);
  await cancel();
  await rejected;
  t.mock.timers.tick(100);
  assert.deepEqual(calls, ["get", "get", "stop", "remove"]);
});

test("P1-03: two Chinese drafts migrate independently under the serialized byte budget", async () => {
  const old = { local: "\\中\"😀".repeat(9400), web: "网\n🙂".repeat(9500) };
  const values = new Map<string, unknown>([[DRAFT_KEYS.legacy, old]]);
  const sequence: string[] = [];
  const drafts = await planner.restoreDrafts({
    async get(key: string) { sequence.push("read " + key); return values.get(key); },
    async set(key: string, value: string) { sequence.push("write " + key); values.set(key, value); },
    async delete(key: string) { sequence.push("delete " + key); values.delete(key); },
  });
  assert.deepEqual(drafts, old);
  assert.equal(sequence.at(-1), `delete ${DRAFT_KEYS.legacy}`);
  for (const source of ["local", "web"] as const) {
    const key = DRAFT_KEYS[source];
    const cropped = values.get(key) as string;
    assert.ok(old[source].startsWith(cropped));
    assert.ok(Buffer.byteLength(JSON.stringify(cropped)) <= 28_000);
    const next = [...old[source].slice(cropped.length)][0]!;
    assert.ok(Buffer.byteLength(JSON.stringify(cropped + next)) > 28_000);
    assert.equal(sequence.filter(op => op === `read ${key}`).length, 2);
  }
  assert.equal(planner.boundDraft("中".repeat(9_332) + "xx").bytes, DRAFT_BUDGET);
});

test("P1-03: failed migration retains the old key and failed saves retain editable input", async () => {
  const h = host();
  const doc = new PanelDocument();
  h.values.set("planner.source", "local");
  h.values.set(DRAFT_KEYS.legacy, { local: "本地旧稿", web: "网页旧稿" });
  let failing = DRAFT_KEYS.web;
  const set = h.ctx.storage.set;
  h.ctx.storage.set = async (key, value) => {
    if (key === failing) throw new Error("本机存储不可写");
    await set(key, value);
  };
  await planner.activate(h.ctx);
  try {
    assert.ok(h.values.has(DRAFT_KEYS.legacy));
    assert.equal(h.values.get(DRAFT_KEYS.local), "本地旧稿");
    const { root } = h.mount(doc);
    const input = control(root, 'textarea[aria-label="规划内容"]');
    failing = DRAFT_KEYS.local;
    input.value = "中😀".repeat(5_000);
    const full = input.value;
    input.fire("input");
    button(root, "网页").click();
    button(root, "本地").click();
    await settled();
    assert.equal(input.value, full);
    const messages = root.querySelectorAll(".ekd-banner").flatMap(banner => banner.children.map(child => child.textContent));
    assert.ok(messages.some(message => /本机存储不可写.*第 \d+–10000 字符/.test(message)));
    assert.equal(h.values.get(DRAFT_KEYS.local), "本地旧稿");
    failing = "";
    button(root, "重试保存").click();
    await settled();
    assert.equal(h.values.get(DRAFT_KEYS.local), planner.boundDraft(full).text);
    assert.equal(input.value, full);
  } finally { h.dispose(); }
});

test("P1-04: native layouts are deduplicated and a remount reuses the open view in its owner document", async () => {
  const h = host();
  const first = new PanelDocument();
  const second = new PanelDocument();
  const calls: string[] = [];
  let opens = 0;
  const view = {
    url: "https://www.kimi.com/", async show(bounds: unknown) { calls.push(JSON.stringify(bounds)); },
    async hide() { calls.push("hide"); }, async close() { calls.push("close"); },
    onNavigate() { return { dispose() { calls.push("unsubscribe"); } }; },
  };
  Object.assign(h.ctx, { browser: { async open() { opens++; return view; } } });
  await planner.activate(h.ctx);
  try {
    const a = h.mount(first);
    await settled();
    first.paint();
    await settled();
    const shape = '{"x":10,"y":20,"width":320,"height":480}';
    assert.deepEqual(calls, [shape]);
    const viewport = a.root.querySelector('[aria-label="网页内容"]') as PanelElement;
    viewport.bounds.left = 10.1;
    first.dispatchEvent({ type: "visibilitychange", preventDefault() {}, stopPropagation() {} });
    first.paint();
    await settled();
    assert.deepEqual(calls, [shape]);
    a.unmount();
    const previous = first.created;
    const b = h.mount(second);
    a.unmount();
    await settled();
    second.paint();
    await settled();
    assert.deepEqual(calls, [shape, "hide", shape]);
    assert.equal(opens, 1);
    assert.equal(first.created, previous);
    assert.equal(control(b.root, '.ekd-p').ownerDocument, second);
    assert.equal(first.listenerCount("visibilitychange"), 0);
    assert.equal(second.listenerCount("visibilitychange"), 1);
  } finally { h.dispose(); }
  await settled();
  assert.deepEqual(calls.slice(-3), ["unsubscribe", "hide", "close"]);
});

test("P1-04: markdown reuses closed blocks and invalidates edits and incomplete tables", () => {
  const cache = planner.createPlanMarkdownCache();
  const first = "## 决策\n- 项目审查\n\n```js\nconsole.log(1)\n```\n\n新段";
  const a = cache.update(first);
  const next = first + "落\n\nA | B\n--- | --";
  const b = cache.update(next);
  assert.equal(b.retained, 3);
  for (let index = 0; index < 3; index++) assert.equal(b.blocks[index], a.blocks[index]);
  const complete = next + "-\n1 | 2";
  const c = cache.update(complete);
  assert.deepEqual(c.blocks, planner.parsePlanMarkdown(complete));
  assert.equal(c.blocks.at(-1).type, "table");
  assert.equal(cache.update(complete.replace("项目审查", "自定义")).retained, 0);
});

test("P2-01: manifest stays startup-activated for v0.2.15 hot-update safety while activate cleanly mounts and reactivates", async () => {
  assert.equal(shouldActivateOnStartup(manifest.activationEvents), true);
  assert.equal(manifest.activationEvents, undefined);
  const doc = new PanelDocument();
  const entries = new Map<string, { open: () => void | Promise<void> }>();
  const container = doc.createElement("main");
  container.hidden = true;
  doc.body.append(container);
  let mounted = 0;
  let opened = 0;
  const browserCalls: string[] = [];
  const runtime = createPluginRuntime({
    slots: {}, document: doc as unknown as Document,
    request: async (path, body) => {
      if (path.endsWith("storage.get")) return { value: { found: false } };
      if (path.endsWith("browser.open")) return { value: (body as { params: unknown }).params };
      return { value: { ok: true } };
    },
    browserHost: {
      async open(_id, viewId) {
        browserCalls.push("open " + viewId);
        return async () => { browserCalls.push("release " + viewId); };
      },
      async navigate() {}, async history() { return false; }, async external() {}, async extract() { return ""; },
      async adapter() { return "https://www.kimi.com/"; }, async close() {},
      async bounds(_id, viewId, bounds) { if (bounds.visible) browserCalls.push("show " + viewId); },
    },
    entryHost: {
      register(_id, def) {
        entries.set(def.id, def);
        return { dispose() { if (entries.get(def.id) === def) entries.delete(def.id); } };
      },
    },
    rightPanelHost: {
      mount(_id, def) {
        mounted++;
        const cleanup = def.render(container as unknown as HTMLElement);
        return {
          open() { opened++; container.hidden = false; }, close() {}, open_: false,
          dispose() { if (typeof cleanup === "function") cleanup(); },
        };
      },
    },
  });
  try {
    await runtime.activate(planner as PluginModule, {
      id: manifest.id, version: manifest.version, apiVersion: 2,
      granted: manifest.capabilities, token: "planner-fixture-1",
    });
    assert.equal(entries.size, 1);
    await entries.get("planner")!.open();
    assert.deepEqual([mounted, opened, entries.size], [1, 1, 1]);
    await settled();
    doc.paint();
    await settled();
    assert.deepEqual(browserCalls, ["open planner-web", "show planner-web"]);
    runtime.deactivate(manifest.id);
    assert.equal(container.children.length, 0);
    assert.equal(browserCalls.at(-1), "release planner-web");
    await runtime.activate(planner as PluginModule, {
      id: manifest.id, version: manifest.version, apiVersion: 2,
      granted: manifest.capabilities, token: "planner-fixture-2",
    });
    assert.deepEqual([mounted, entries.size], [2, 1]);
    assert.equal(container.children.length, 1);
  } finally { runtime.dispose(); }
});

test("4N review regressions: li > p list extraction and contenteditable trailing newline in COMPOSER_SOURCE", async () => {
  const doc = new PanelDocument();
  const root = doc.createElement("div");
  const ul = doc.createElement("ul");
  for (const label of ["Step one", "Step two"]) {
    const li = doc.createElement("li");
    const p = doc.createElement("p");
    p.append(Object.assign(doc.createElement("#text"), { nodeType: 3, nodeValue: label, textContent: label }));
    li.append(p);
    ul.append(li);
  }
  const ol = doc.createElement("ol");
  const oli = doc.createElement("li");
  const op = doc.createElement("p");
  op.append(Object.assign(doc.createElement("#text"), { nodeType: 3, nodeValue: "Ordered one", textContent: "Ordered one" }));
  oli.append(op);
  ol.append(oli);
  root.append(ul, ol);
  const article = doc.createElement("article");
  article.setAttribute("data-testid", "conversation-turn-2");
  const assistant = doc.createElement("div");
  assistant.setAttribute("data-message-author-role", "assistant");
  assistant.append(root);
  article.append(assistant);
  doc.body.append(article);
  const extract = runInNewContext(`(${planner.SITE_ADAPTERS.chatgpt})`, { document: doc });
  const extracted = extract({}) as { messages: Array<{ text: string }> };
  const extractedText = extracted.messages[0]!.text;
  assert.match(extractedText, /- Step one/);
  assert.match(extractedText, /- Step two/);
  assert.match(extractedText, /1\. Ordered one/);
  assert.doesNotMatch(extractedText, /-\s*\nStep one/);

  const ceNode = {
    tagName: "DIV",
    isContentEditable: true,
    innerText: "",
    textContent: "",
    focus() {},
    dispatchEvent() {},
    getBoundingClientRect: () => ({ width: 200, height: 40 }),
  };
  const ceDoc = {
    defaultView: { HTMLTextAreaElement: class {}, Event },
    querySelector: () => ceNode,
    getSelection: () => ({ removeAllRanges() {}, addRange() {} }),
    createRange: () => ({ selectNodeContents() {} }),
    execCommand(_cmd: string, _ui: boolean, text: string) {
      ceNode.innerText = text + "\n";
      ceNode.textContent = text + "\n";
      return true;
    },
  };
  const runComposer = runInNewContext(`(${planner.COMPOSER_SOURCE})`, {
    document: ceDoc, location: { href: "https://kimi.com" }, crypto: { randomUUID: () => "t-ce" },
    setTimeout: (fn: () => void) => fn(),
  });
  const snap = await runComposer({ selectors: ["div[contenteditable]"] });
  const writeRes = await runComposer({ selectors: ["div[contenteditable]"], mode: "write", ticket: snap.ticket, text: "Hello plan" });
  assert.equal(writeRes.ok, true);
  assert.equal(planner.verifyDraftFill("Hello plan", writeRes.text).ok, true);
});

test("onboarding shows a read-only sample and keeps fresh local input ready", async () => {
  const h = host();
  const doc = new PanelDocument();
  h.values.set("planner.source", "local");
  await planner.activate(h.ctx);
  try {
    const { root } = h.mount(doc);
    assert.ok(control(root, ".ekd-guide").children.some(node => node.textContent === "先理清方案，再把确认过的计划发给执行对话"));
    assert.match(control(root, ".ekd-scope").textContent, /本地来源 · 仅讨论/);
    button(root, "预览示例方案").click();
    const example = control(root, 'textarea[aria-label="交接内容"]');
    assert.match(example.value, /验证步骤/);
    assert.equal(example.readOnly, true);
    assert.equal(button(root, "预览").hidden, true);
    button(control(root, ".ekd-preview"), "返回").click();
    const preset = control(root, 'select[aria-label="规划预设"]');
    preset.value = "full";
    preset.fire("change");
    assert.match(control(root, ".ekd-scope").textContent, /允许改动/);
  } finally { h.dispose(); }
});

test("session picker labels Windows, POSIX, trailing-slash and root working directories", async () => {
  const h = host();
  const doc = new PanelDocument();
  h.values.set("planner.source", "web");
  let requests = 0;
  Object.assign(h.ctx, {
    core: {
      async request(action: string) {
        assert.equal(action, "sessions.list");
        requests += 1;
        return {
          items: [
            { id: "cn", title: "中文空格", cwd: "C:\\Users\\张三\\我的 项目\\仓库" },
            { id: "mixed", title: "混合分隔", cwd: "D:/work/my repo/" },
            { id: "posix", title: "Unix 路径", cwd: "/tmp/p/" },
            { id: "empty", title: "无目录", cwd: "" },
            { id: "drive", title: "盘符根", cwd: "C:\\" },
            { id: "unc", title: "共享目录", cwd: "\\\\server\\share\\repo\\" },
            { id: "root", title: "根目录", cwd: "/" },
          ],
        };
      },
    },
  });
  await planner.activate(h.ctx);
  try {
    const { root } = h.mount(doc);
    control(root, 'button[aria-label="更多"]').click();
    await settled();
    button(root, "把会话摘要填入网页").click();
    await settled();
    assert.equal(requests, 1);
    const picker = control(root, '[data-ekd-picker="session"] .ekd-list');
    assert.deepEqual(picker.querySelectorAll("small").map(label => label.textContent), [
      "仓库", "my repo", "p", "", "C:", "repo", "/",
    ]);
  } finally { h.dispose(); }
});

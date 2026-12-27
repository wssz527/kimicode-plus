import assert from "node:assert/strict";
import { setImmediate, setTimeout } from "node:timers/promises";
import { test, type TestContext } from "node:test";
import { FakeDocument, FakeElement } from "./helpers/fake-dom.js";

const scheduler = await import(new URL("../../../../plugins/scheduler/renderer.js", import.meta.url).href);
const iso = (rule: Record<string, unknown>, now: string) => scheduler.estimateNextRun(rule, new Date(now))?.toISOString() ?? null;

test("next-run previews apply core boundaries to every supported schedule kind", t => {
  const zone = process.env.TZ;
  process.env.TZ = "Asia/Shanghai";
  t.after(() => zone ? (process.env.TZ = zone) : delete process.env.TZ);
  const now = "2026-11-18T08:35:44+08:00";
  assert.equal(iso({ scheduleKind: "daily", time: "09:00", startDate: "2027-02-01" }, now), "2027-02-01T01:00:00.000Z");
  assert.equal(iso({ scheduleKind: "weekly", weekdays: [1], time: "09:00", startDate: "2026-11-19" }, now), "2026-11-23T01:00:00.000Z");
  assert.equal(iso({ scheduleKind: "weekdays", time: "09:00", startDate: "2026-11-21" }, now), "2026-11-23T01:00:00.000Z");
  assert.equal(iso({ scheduleKind: "weekly", weekdays: [], time: "09:00" }, now), null);
  assert.equal(iso({ scheduleKind: "once", date: "2026-11-18", time: "08:35" }, now), null);
  assert.equal(iso({ scheduleKind: "once", date: "2026-11-18", time: "08:36" }, now), "2026-11-18T00:36:00.000Z");
  assert.equal(iso({ scheduleKind: "hourly", minute: 10, startDate: "2026-11-22" }, now), "2026-11-21T16:10:00.000Z");
  assert.equal(iso({ scheduleKind: "hourly", minute: 10, endDate: "2026-11-18" }, "2026-11-18T23:20:00+08:00"), null);
  assert.equal(iso({ scheduleKind: "interval", intervalValue: 30, endDate: "2026-11-18" }, "2026-11-18T23:50:00+08:00"), null);
  assert.equal(iso({ scheduleKind: "interval", intervalValue: 30, startDate: "2026-11-20" }, now), "2026-11-19T16:00:00.000Z");
  assert.equal(iso({ scheduleKind: "interval", intervalValue: 45, startDate: "2026-11-18" }, now), "2026-11-18T01:00:00.000Z");
  assert.equal(iso({ scheduleKind: "interval", intervalValue: 30 }, now), "2026-11-18T01:05:00.000Z");
  assert.equal(iso({ scheduleKind: "times", times: ["18:00", "09:00"], weekdays: [1, 3], startDate: "2026-11-20", endDate: "2026-11-24" }, now), "2026-11-23T01:00:00.000Z");
  assert.equal(iso({ scheduleKind: "monthly", time: "18:00", daysOfMonth: [], lastDay: true }, "2024-02-01T00:00:00+08:00"), "2024-02-29T10:00:00.000Z");
  assert.equal(iso({ scheduleKind: "monthly", time: "18:00", daysOfMonth: [31] }, "2026-01-31T20:00:00+08:00"), "2026-03-31T10:00:00.000Z");
});

test("calendar schedules preserve wall time across spring and fall DST", t => {
  const zone = process.env.TZ;
  process.env.TZ = "America/New_York";
  t.after(() => zone ? (process.env.TZ = zone) : delete process.env.TZ);
  assert.equal(iso({ scheduleKind: "daily", time: "23:30" }, "2026-03-07T23:45:00-05:00"), "2026-03-09T03:30:00.000Z");
  assert.equal(iso({ scheduleKind: "daily", time: "00:15" }, "2026-11-01T00:30:00-04:00"), "2026-11-02T05:15:00.000Z");
  assert.equal(iso({ scheduleKind: "weekly", weekdays: [0], time: "02:30" }, "2026-03-07T23:45:00-05:00"), "2026-03-08T06:30:00.000Z");
  assert.equal(iso({ scheduleKind: "hourly", minute: 30 }, "2026-11-01T01:40:00-04:00"), "2026-11-01T07:30:00.000Z");
});

class SchedulerElement extends FakeElement {
  value = "";
  checked = false;
  disabled = false;
  open = false;
  scrollTop = 0;
  attachShadow() {
    const root = this.ownerDocument!.createElement("shadow-root");
    this.append(root);
    return root;
  }
  showModal() { this.open = true; }
  close() { this.open = false; }
  override insertBefore(node: FakeElement, reference: FakeElement) {
    if (reference) return super.insertBefore(node, reference);
    this.append(node);
    return node;
  }
}

class SchedulerDocument extends FakeDocument {
  override createElement(tag: string) {
    const element = new SchedulerElement(tag);
    element.ownerDocument = this;
    return element;
  }
  createTextNode(text: string) {
    const element = this.createElement("text-node");
    element.textContent = text;
    return element;
  }
}

type RequestData = Record<string, unknown>;
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { resolve, promise };
}
function emit(node: FakeElement, type: string) {
  node.dispatchEvent({ type, target: node, preventDefault() {}, stopPropagation() {} });
}
function text(node: FakeElement): string {
  return [node.textContent, ...node.children.map(text)].join(" ").trim();
}
function button(node: FakeElement, label: string) {
  const result = node.querySelectorAll("button").find(item => text(item) === label && !item.hidden);
  assert.ok(result, `missing visible button ${label}`);
  return result as SchedulerElement;
}
function setPermission(dialog: FakeElement, mode: string) {
  const select = dialog.querySelectorAll("select").find(node => node.children.some(option => (option as SchedulerElement).value === "yolo")) as SchedulerElement;
  select.value = mode;
  emit(select, "change");
}

async function mount(t: TestContext, options: {
  events?: boolean;
  openSession?: (id: string) => Promise<void>;
  request?(action: string, payload: RequestData): unknown;
  pickDirectory?: () => Promise<unknown>;
  models?: () => Promise<unknown[]>;
} = {}) {
  const doc = new SchedulerDocument();
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: doc });
  t.after(() => previous ? Object.defineProperty(globalThis, "document", previous) : Reflect.deleteProperty(globalThis, "document"));
  const host = doc.createElement("div");
  doc.body.append(host);
  let sidebarOpen!: () => void;
  let event!: () => void;
  const dispose: Array<() => void> = [];
  const calls: Array<{ action: string; data: RequestData }> = [];
  const clean = { isGitRepo: true, clean: true };
  await scheduler.activate({
    core: { async request(action: string, data: RequestData) {
      calls.push({ action, data });
      const result = options.request?.(action, data);
      if (result !== undefined) return result;
      if (action === "schedule.list") return { items: [], kapConnected: true };
      if (action === "schedule.runs") return { items: [] };
      if (action === "sessions.list") return { items: [{ id: "s1", title: "Active", cwd: "/workspace/base" }] };
      if (action === "schedule.checkGit") return clean;
      if (action === "schedule.save") return { id: "saved" };
      return {};
    } },
    ...(options.events === false ? {} : { events: { on(_channel: string, callback: () => void) { event = callback; return { dispose() {} }; } } }),
    sessions: { activeId: () => "s1", open: options.openSession },
    models: { async list() { calls.push({ action: "models.list", data: {} }); return options.models ? options.models() : []; } },
    ui: { pickDirectory: options.pickDirectory },
    sidebarNav: { add(item: { open(): void }) { sidebarOpen = item.open; } },
    mainArea: { mount(def: { render(element: FakeElement): () => void }) { return { dispose: def.render(host) }; } },
    onDispose(fn: () => void) { dispose.push(fn); },
  });
  t.after(() => { for (const fn of dispose) fn(); });
  sidebarOpen();
  await setImmediate();
  const currentDialog = () => doc.body.querySelector("dialog")!;
  return { doc, host, calls, event, currentDialog, openDialog() { button(host, "+ 新建任务").click(); return currentDialog(); } };
}

test("submit waits for the latest directory and unknown status needs its own confirmation", async t => {
  const a = deferred<unknown>();
  const b = deferred<unknown>();
  const h = await mount(t, { request(action, payload) {
    if (action !== "schedule.checkGit") return;
    if (payload.cwd === "/workspace/a") return a.promise;
    if (payload.cwd === "/workspace/b") return b.promise;
  } });
  const dialog = h.openDialog();
  setPermission(dialog, "yolo");
  await setImmediate();
  const cwd = dialog.querySelector('[data-ekd-focus="cwd"]') as SchedulerElement;
  cwd.value = "/workspace/a";
  emit(cwd, "input");
  button(dialog, "立即试运行").click();
  await setImmediate();
  assert.ok(h.calls.some(call => call.action === "schedule.checkGit" && call.data.cwd === "/workspace/a"));
  cwd.value = "/workspace/b";
  emit(cwd, "input");
  a.resolve({ isGitRepo: true, clean: true });
  await setImmediate();
  assert.equal(h.calls.filter(call => call.action === "schedule.save").length, 0);
  button(dialog, "立即试运行").click();
  await setImmediate();
  assert.ok(h.calls.some(call => call.action === "schedule.checkGit" && call.data.cwd === "/workspace/b"));
  b.resolve({ isGitRepo: false, clean: true, error: "目录无法访问" });
  await setImmediate();
  assert.match(text(dialog), /未知工作区状态/);
  assert.doesNotMatch(text(dialog), /工作区干净/);
  const confirm = dialog.querySelector("[data-ekd-confirm-dirty-yolo]") as SchedulerElement;
  confirm.checked = true;
  emit(confirm, "change");
  button(dialog, "立即试运行").click();
  await setImmediate();
  const saved = h.calls.find(call => call.action === "schedule.save");
  assert.equal(saved?.data.cwd, "/workspace/b");
  assert.equal(saved?.data.confirmDirtyYolo, true);
  assert.equal(h.calls.filter(call => call.action === "schedule.runNow").length, 1);
});

test("missing events degrade gracefully, Git timeout is unknown, and closed dialogs ignore directory replies", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pick = deferred<string>();
  const never = deferred<unknown>();
  const h = await mount(t, { events: false, pickDirectory: () => pick.promise,
    request: action => action === "schedule.checkGit" ? never.promise : undefined });
  const dialog = h.openDialog();
  const archive = dialog.querySelectorAll("input").find(item => (item as SchedulerElement).checked) as SchedulerElement;
  assert.ok(archive);
  archive.checked = false;
  emit(archive, "change");
  assert.match(text(dialog.querySelector("[data-ekd-archive-hint]")!), /关闭自动归档/);
  setPermission(dialog, "yolo");
  await setImmediate();
  t.mock.timers.tick(6500);
  await setImmediate();
  assert.match(text(dialog), /未知工作区状态.*超时/);
  button(dialog, "选择文件夹…").click();
  dialog.querySelector('[aria-label="关闭对话框"]')!.click();
  const reopened = h.openDialog();
  pick.resolve("/workspace/late");
  await setImmediate();
  assert.equal(h.currentDialog(), reopened);
  assert.equal((reopened.querySelector('[data-ekd-focus="cwd"]') as SchedulerElement).value, "/workspace/base");
});

test("schedule events coalesce without replacing task or edited guardrail nodes, and in-flight runs deduplicate", async t => {
  const run = deferred<unknown>();
  const item = { id: "task-1", name: "Check", mode: "new_session", enabled: true, permissionMode: "manual" };
  const h = await mount(t, { request(action) {
    if (action === "schedule.list") return { items: [{ ...item }], kapConnected: true };
    if (action === "schedule.runNow") return run.promise;
  } });
  const card = h.host.querySelector("[data-ekd-task-id]")!;
  const guardrail = h.host.querySelector('[aria-label="全局并发上限"]') as SchedulerElement;
  guardrail.value = "7";
  emit(guardrail, "input");
  button(card, "删除").click();
  button(card, "确认删除");
  const reads = h.calls.filter(call => call.action === "schedule.list").length;
  for (let i = 0; i < 20; i += 1) h.event();
  await setTimeout(70);
  assert.equal(h.calls.filter(call => call.action === "schedule.list").length, reads + 1);
  assert.equal(h.calls.filter(call => call.action === "sessions.list").length, 1);
  assert.equal(h.calls.filter(call => call.action === "models.list").length, 0);
  assert.equal(h.host.querySelector("[data-ekd-task-id]"), card);
  assert.equal(h.host.querySelector('[aria-label="全局并发上限"]'), guardrail);
  assert.equal(guardrail.value, "7");
  button(card, "确认删除");
  button(card, "取消").click();
  const runButton = button(card, "立即运行一次");
  runButton.click();
  runButton.click();
  assert.equal(runButton.disabled, true);
  assert.equal(h.calls.filter(call => call.action === "schedule.runNow").length, 1);
  run.resolve({});
  await setImmediate();
});

test("editing a task with effort preserves effort across async models.list loading and save", async t => {
  const modelsDeferred = deferred<unknown[]>();
  const existingTask = {
    id: "task-think",
    name: "Reasoning Job",
    prompt: "Analyze codebase",
    mode: "new_session",
    cwd: "/workspace/base",
    model: "kimi-k2-thinking",
    effort: "high",
    permissionMode: "manual",
    enabled: true,
    schedule: { kind: "daily", time: "09:00" },
  };
  const h = await mount(t, {
    models: () => modelsDeferred.promise,
    request(action) {
      if (action === "schedule.list") return { items: [existingTask], kapConnected: true };
      if (action === "schedule.save") return { id: existingTask.id };
    },
  });

  const card = h.host.querySelector('[data-ekd-task-id="task-think"]')!;
  button(card, "编辑").click();
  const dialog = h.currentDialog();
  const effortSelect = dialog.querySelector("[data-ekd-effort-select]") as SchedulerElement;
  assert.ok(effortSelect);
  assert.equal(effortSelect.value, "high", "effort must not be wiped before models.list resolves");

  modelsDeferred.resolve([
    {
      id: "kimi-k2-thinking",
      name: "Kimi K2 Thinking",
      capabilities: ["thinking"],
      support_efforts: ["low", "medium", "high"],
    },
    {
      id: "plain-model",
      name: "Plain Model",
      capabilities: [],
    },
  ]);
  await setImmediate();
  await setImmediate();
  assert.equal(effortSelect.value, "high");
  assert.equal(effortSelect.disabled, false);

  button(dialog, "保存").click();
  await setImmediate();
  const saved = h.calls.find(call => call.action === "schedule.save");
  assert.ok(saved);
  assert.equal(saved.data.model, "kimi-k2-thinking");
  assert.equal(saved.data.effort, "high");

  // Switching to a model that does not support effort explicitly clears effort.
  button(card, "编辑").click();
  const dialog2 = h.currentDialog();
  const modelSelect = dialog2.querySelector("[data-ekd-model-select]") as SchedulerElement;
  modelSelect.value = "plain-model";
  emit(modelSelect, "change");
  const effortAfterSwitch = dialog2.querySelector("[data-ekd-effort-select]") as SchedulerElement;
  assert.equal(effortAfterSwitch.value, "");
  assert.equal(effortAfterSwitch.disabled, true);
});

test("once preview ignores hidden startDate/endDate and monthly filters daysOfMonth below 1", async t => {
  const zone = process.env.TZ;
  process.env.TZ = "Asia/Shanghai";
  t.after(() => zone ? (process.env.TZ = zone) : delete process.env.TZ);
  const now = "2026-11-18T08:35:44+08:00";

  assert.equal(
    iso({ scheduleKind: "once", date: "2026-11-20", time: "10:00", startDate: "2026-11-25", endDate: "2026-11-19" }, now),
    "2026-11-20T02:00:00.000Z",
  );
  assert.equal(iso({ scheduleKind: "monthly", time: "09:00", daysOfMonth: [0] }, now), null);
  assert.equal(
    iso({ scheduleKind: "monthly", time: "09:00", daysOfMonth: [-2, 0, 20] }, now),
    "2026-11-20T01:00:00.000Z",
  );

  // Switching from a periodic task with an expired endDate to once must produce a valid preview.
  const periodicTask = {
    id: "task-periodic",
    name: "Switch Once",
    prompt: "Check",
    mode: "new_session",
    cwd: "/workspace/base",
    permissionMode: "manual",
    enabled: true,
    schedule: { kind: "daily", time: "09:00", startDate: "2020-01-01", endDate: "2020-01-02" },
  };
  const h = await mount(t, {
    request(action) {
      if (action === "schedule.list") return { items: [periodicTask], kapConnected: true };
    },
  });
  const card = h.host.querySelector('[data-ekd-task-id="task-periodic"]')!;
  button(card, "编辑").click();
  const dialog = h.currentDialog();
  button(dialog, "单次执行").click();
  const dateInput = dialog.querySelectorAll("input").find(node => node.getAttribute("type") === "date") as SchedulerElement;
  assert.ok(dateInput);
  dateInput.value = "2099-12-31";
  emit(dateInput, "input");
  const nextRunText = text(dialog.querySelector("[data-ekd-next-run]")!);
  assert.match(nextRunText, /预计下次执行/);
});

for (const permissionMode of ["yolo", "auto"]) {
  test(`dirty ${permissionMode} card requires explicit workspace confirmation`, async t => {
    const blockedTask = {
      id: "task-dirty-blocked",
      name: "Dirty Blocked",
      prompt: "Run",
      mode: "new_session",
      cwd: "/workspace/dirty",
      permissionMode,
      allowDirtyYolo: false,
      enabled: true,
    };
    const allowedTask = {
      id: "task-dirty-allowed",
      name: "Dirty Allowed",
      prompt: "Run",
      mode: "new_session",
      cwd: "/workspace/dirty",
      permissionMode,
      allowDirtyYolo: true,
      enabled: true,
    };
    const h = await mount(t, {
      request(action, payload) {
        if (action === "schedule.list") return { items: [blockedTask, allowedTask], kapConnected: true };
        if (action === "schedule.checkGit" && payload.cwd === "/workspace/dirty") {
          return { isGitRepo: true, clean: false, dirtyCount: 2, sample: ["M src/app.ts"] };
        }
      },
    });

    const blockedCard = h.host.querySelector('[data-ekd-task-id="task-dirty-blocked"]')!;
    button(blockedCard, "立即运行一次").click();
    await setImmediate();
    await setImmediate();

    assert.equal(h.calls.filter(call => call.action === "schedule.runNow").length, 0);
    assert.equal(
      blockedCard.querySelectorAll("button").some(btn => !btn.hidden && text(btn) === "确认风险并运行"),
      false,
      "must not render a dead confirm-and-run button when allowDirtyYolo is false",
    );
    const editRiskBtn = button(blockedCard, "去编辑确认风险");
    assert.match(text(blockedCard.querySelector("[data-ekd-run-hint]")!), /允许脏工作区/);

    editRiskBtn.click();
    await setImmediate();
    await setImmediate();
    const dialog = h.currentDialog();
    assert.ok(dialog);
    assert.ok(dialog.querySelector('[data-ekd-yolo-region][data-ekd-focus-yolo-risk="true"]'));
    assert.ok(dialog.querySelector("[data-ekd-confirm-dirty-yolo]"));
    dialog.querySelector('[aria-label="关闭对话框"]')!.click();

    const allowedCard = h.host.querySelector('[data-ekd-task-id="task-dirty-allowed"]')!;
    button(allowedCard, "立即运行一次").click();
    await setImmediate();
    await setImmediate();
    const runCalls = h.calls.filter(call => call.action === "schedule.runNow");
    assert.equal(runCalls.length, 1);
    assert.equal(runCalls[0].data.id, "task-dirty-allowed");
  });
}


test("switching permission modes invalidates a dirty workspace confirmation", async t => {
  const h = await mount(t, { request(action) {
    if (action === "schedule.checkGit") return { isGitRepo: true, clean: false, dirtyCount: 1 };
  } });
  const dialog = h.openDialog();
  setPermission(dialog, "auto");
  await setImmediate();
  const confirm = () => dialog.querySelector("[data-ekd-confirm-dirty-yolo]") as SchedulerElement;
  assert.ok(confirm());
  confirm().checked = true;
  emit(confirm(), "change");
  setPermission(dialog, "yolo");
  await setImmediate();
  assert.ok(confirm());
  assert.equal(confirm().checked, false);
  button(dialog, "立即试运行").click();
  await setImmediate();
  assert.equal(h.calls.some(call => call.action === "schedule.save"), false);
  setPermission(dialog, "manual");
  await setImmediate();
  assert.equal(confirm(), null);
});

for (const success of [false, true]) {
  test(`opening an unread run marks it read only after success (${success})`, async t => {
    const order: string[] = [];
    const fx = await mount(t, {
      request(action, payload) {
        if (action === "schedule.runs") return { items: [{ id: "run", taskName: "检查", unread: true, sessionId: "s1", status: "failed" }] };
        if (action === "schedule.markRead") { order.push("read"); assert.equal(payload.archive, false); }
      },
      async openSession(id) { order.push(id); if (!success) throw new Error("offline"); },
    });
    const tab = fx.host.querySelectorAll("button").find(el => text(el).includes("运行记录"));
    assert.ok(tab);
    emit(tab, "click");
    await setImmediate();
    const open = button(fx.host, "打开会话");
    open.click();
    open.click();
    await setImmediate();
    assert.deepEqual(order, success ? ["s1", "read"] : ["s1"]);
    if (!success) assert.match(text(fx.host), /offline|失败/);
  });
}

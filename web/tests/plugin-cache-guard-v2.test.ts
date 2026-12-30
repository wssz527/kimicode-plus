import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { test, type TestContext } from "node:test";
import { FakeDocument, FakeElement, type FakeEvent } from "./helpers/fake-dom.js";

type Data = Record<string, unknown>;
type Dispose = () => void;
type Mount = (element: Element) => Dispose | void;
type RequestHandler = (action: string, params?: Data, signal?: AbortSignal) => unknown;
type Command = (args?: unknown) => { opened: boolean; sessionId: string };
const release = new URL("../../../../plugins/cache-guard/", import.meta.url);
const plugin = await import(new URL("renderer.js", release).href) as {
  activate(ctx: unknown): Promise<{ status: string } | undefined>;
  renderSettings(ctx: unknown, element: Element): Dispose;
};

function deferred<T = unknown>() {
  let resolve!: (value: T) => void;
  let reject!: (cause: Error) => void;
  const promise = new Promise<T>((onResolve, onReject) => { resolve = onResolve; reject = onReject; });
  return { promise, resolve, reject };
}

class Element extends FakeElement {
  declare ownerDocument: Document;
  value = "";
  title = "";
  disabled = false;
  readOnly = false;
  scrollTop = 0;

  override append(...nodes: Array<FakeElement | string>) {
    super.append(...nodes.map(node => {
      if (typeof node !== "string") return node;
      const text = this.ownerDocument.createElement("#text");
      text.textContent = node;
      return text;
    }));
  }

  getRootNode() { return this.ownerDocument; }
  getBoundingClientRect() { return { width: 120, height: 24, bottom: 720, top: 696, left: 480, right: 600 }; }
  focus() {
    if (this.ownerDocument.activeElement === this) return;
    this.ownerDocument.activeElement?.blur();
    this.ownerDocument.activeElement = this;
    this.dispatchEvent(event("focus"));
  }
  blur() {
    if (this.ownerDocument.activeElement !== this) return;
    this.ownerDocument.activeElement = null;
    this.dispatchEvent(event("blur"));
  }
  override click() {
    if (this.isConnected && !this.disabled) super.click();
  }
}

class Document extends FakeDocument {
  activeElement: Element | null = null;
  visibilityState = "visible";
  defaultView = new EventTarget();

  override createElement(tag: string) {
    const el = new Element(tag);
    el.ownerDocument = this;
    return el;
  }
  override createElementNS(_namespace: string, tag: string) { return this.createElement(tag); }
}

function event(type: string, more = {}): FakeEvent {
  return { type, preventDefault() {}, stopPropagation() {}, ...more };
}

function text(node: FakeElement | null): string {
  return node ? [node.textContent, ...node.children.map(text)].filter(Boolean).join(" ") : "";
}

function one(root: FakeElement, selector: string) {
  const found = root.querySelector(selector) as Element | null;
  assert.ok(found, `missing ${selector}`);
  return found;
}

function button(root: FakeElement, label: string) {
  const found = root.querySelectorAll("button").find(node => text(node).trim() === label || node.getAttribute("aria-label") === label) as Element | undefined;
  assert.ok(found, `missing button ${label}`);
  return found;
}

async function until(ready: () => unknown, description = "expected state", ms = 2400) {
  const finish = Date.now() + ms;
  while (Date.now() < finish) {
    if (ready()) return;
    await sleep(10);
  }
  assert.fail(`Timed out waiting for ${description}`);
}

const basePolicy = {
  idleKeepAlive: { enabled: true, pinnedOnly: true, defaultCount: 2, minQuotaPercent: 10 },
  compaction: { enabled: false, warmOnly: true, pinnedOnly: true, idleMinutes: 25, contextThreshold: 60 },
  recovery: { enabled: true, intervalSeconds: 60, entries: [], rateLimitedSessions: [] },
};

function session(id: string, overrides: Data = {}) {
  return {
    sessionId: id,
    mode: "default",
    globalEnabled: true,
    globalCount: 2,
    effectiveEnabled: false,
    state: "disabled",
    effectiveLimit: 0,
    remainingCount: 0,
    usedCount: 0,
    statusLabel: `状态 ${id}`,
    statusTone: "muted",
    pinned: false,
    pinnedDurationMinutes: 0,
    policy: { intervalMinutes: 25 },
    ...overrides,
  };
}

function receipt(name: string) {
  return { kind: "idle_keepalive", state: "hit", sessionTitle: name, sessionId: name, note: "静默续住缓存", spentTokens: 249, savedTokens: 11800 };
}

function defaultValue(action: string, params?: Data) {
  switch (action) {
    case "automation.get": return basePolicy;
    case "recovery.get": case "recovery.check": return basePolicy.recovery;
    case "keepalive.session.get": return session(String(params?.id));
    case "keepalive.list": return { items: [] };
    case "cache.summary": return { today: { hitRate: 0.6 }, quota: { state: "AVAILABLE" } };
    case "cache.sessions": case "cache.receipts": return [];
    case "cache.retention": return { idleBuckets: [] };
    case "cache.history": return { range: params?.range, points: [] };
  }
  throw new Error(`Unexpected request ${action}`);
}

interface HarnessOptions {
  handle?: RequestHandler;
  register?: Promise<unknown>;
  hidden?: boolean;
  onInvoke?: (name: string) => unknown;
}

function harness(t: TestContext, options: HarnessOptions = {}) {
  const doc = new Document();
  doc.visibilityState = options.hidden ? "hidden" : "visible";
  const calls: Array<{ action: string; params?: Data; signal?: AbortSignal }> = [];
  const subscriptions = new Map<string, Set<(data: Data) => void>>();
  const disposal = new Set<Dispose>();
  const commands = new Map<string, Command>();
  const executedCommands: string[] = [];
  const entries: Array<{ id: string; title: string; open?: () => void; disposed: boolean }> = [];
  const rightPanels: Array<{ title: string; render: Mount; container: Element | null; cleanup?: Dispose; open: boolean; disposed: boolean; openPanel(): void; closePanel(): void }> = [];
  const counts = { entryDisposed: 0, panelDisposed: 0, unregistered: 0, registered: 0, forbiddenMounts: 0 };
  let active = "A";

  const root = () => {
    const el = doc.createElement("div");
    doc.body.append(el);
    return el;
  };
  function emit(scope: string, data: Data) {
    for (const listener of [...(subscriptions.get(scope) ?? [])]) listener(data);
  }
  function dispose() {
    for (const cleanup of [...disposal]) cleanup();
  }
  const previousAdd = Object.getOwnPropertyDescriptor(globalThis, "addEventListener");
  const previousRemove = Object.getOwnPropertyDescriptor(globalThis, "removeEventListener");
  const listeners = new Map<string, Set<EventListener>>();
  Object.defineProperty(globalThis, "addEventListener", { configurable: true, value: (type: string, listener: EventListener) => {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type)!.add(listener);
  } });
  Object.defineProperty(globalThis, "removeEventListener", { configurable: true, value: (type: string, listener: EventListener) => {
    listeners.get(type)?.delete(listener);
  } });
  t.after(() => {
    dispose();
    if (previousAdd) Object.defineProperty(globalThis, "addEventListener", previousAdd);
    else Reflect.deleteProperty(globalThis, "addEventListener");
    if (previousRemove) Object.defineProperty(globalThis, "removeEventListener", previousRemove);
    else Reflect.deleteProperty(globalThis, "removeEventListener");
  });

  const context = {
    activeSessionId: () => active,
    core: { request(action: string, params?: Data, { signal }: { signal?: AbortSignal } = {}) {
      calls.push({ action, params, signal });
      return options.handle ? options.handle(action, params, signal) : defaultValue(action, params);
    } },
    entry: {
      add(spec: { id: string; title: string; open?: () => void }) {
        const rec = { ...spec, disposed: false };
        entries.push(rec);
        return {
          dispose() {
            if (rec.disposed) return;
            rec.disposed = true;
            counts.entryDisposed += 1;
          },
        };
      },
    },
    rightPanel: {
      mount(spec: { title: string; render: Mount }) {
        const rec = {
          title: spec.title,
          render: spec.render,
          container: null as Element | null,
          cleanup: undefined as Dispose | undefined,
          open: false,
          disposed: false,
          openPanel() {
            if (rec.disposed) return;
            if (!rec.open) {
              rec.container = root();
              rec.open = true;
              rec.cleanup = rec.render(rec.container) || undefined;
            }
          },
          closePanel() {
            if (!rec.open) return;
            rec.open = false;
            rec.cleanup?.();
            rec.cleanup = undefined;
            rec.container?.remove();
            rec.container = null;
          },
        };
        rightPanels.push(rec);
        return {
          open: () => rec.openPanel(),
          close: () => rec.closePanel(),
          dispose() {
            if (rec.disposed) return;
            rec.disposed = true;
            rec.closePanel();
            counts.panelDisposed += 1;
          },
        };
      },
    },
    ui: {
      mount() {
        counts.forbiddenMounts += 1;
        throw new Error("cache-guard must not mount composer-toolbar or floating slots");
      },
      mountSettingsSlot() {
        counts.forbiddenMounts += 1;
        throw new Error("cache-guard must not mount settings-slot");
      },
    },
    events: { on(scope: string, listener: (data: Data) => void) {
      if (!subscriptions.has(scope)) subscriptions.set(scope, new Set());
      subscriptions.get(scope)!.add(listener);
      return { dispose: () => subscriptions.get(scope)!.delete(listener) };
    } },
    commands: {
      async register(name: string, { run }: { run: Command }) {
        counts.registered += 1;
        await options.register;
        commands.set(name, run);
      },
      async unregister(name: string) {
        counts.unregistered += 1;
        commands.delete(name);
      },
      async list() {
        return [...commands.keys()].map(name => ({ name, title: name }));
      },
      async invoke(name: string) {
        executedCommands.push(name);
        return await options.onInvoke?.(name);
      },
    },
    onDispose(cleanup: Dispose) { disposal.add(cleanup); },
  };
  return {
    doc, calls, context, root, commands, executedCommands, counts, entries, rightPanels, dispose, subscriptions, emit, listeners,
    setActive(id: string) {
      active = id;
      for (const listener of listeners.get("ekd:active-session") ?? []) listener(new Event("ekd:active-session"));
    },
    setVisible(visible: boolean) {
      doc.visibilityState = visible ? "visible" : "hidden";
      doc.dispatchEvent(event("visibilitychange"));
    },
    requests(action: string) { return calls.filter(call => call.action === action); },
    async dashboard() {
      const target = root();
      plugin.renderSettings(context, target);
      return target;
    },
  };
}

const panel = (doc: Document) => one(doc.body, ".ekdp-cg-root--panel");

async function openA(h: ReturnType<typeof harness>) {
  await plugin.activate(h.context);
  assert.equal(h.entries.length, 1, "registers a single right-sidebar entry");
  h.entries[0]!.open?.();
  await until(() => h.requests("keepalive.session.get").some(c => c.params?.id === "A"), "open session A");
  await sleep(15);
  return panel(h.doc);
}

test("release uses a self-contained entry and keeps the 1.0.10 right-panel manifest contract for core 0.2.38", () => {
  const manifest = JSON.parse(readFileSync(new URL("plugin.json", release), "utf8"));
  assert.equal(manifest.version, "1.0.10");
  assert.equal(manifest.minCoreVersion, "0.2.38");
  assert.deepEqual(manifest.entry, { renderer: "renderer.js", settings: "renderer.js" });
  assert.deepEqual(manifest.capabilities, ["ui:entry", "ui:right-panel", "ui:settings", "metrics:read", "automation:manage", "recovery:manage", "commands"]);
  assert.deepEqual(manifest.contributes.entries, [{ id: "cache-guard-panel", title: "缓存保活", slot: "right-panel", icon: "database" }]);
  assert.deepEqual(Object.keys(plugin).sort(), ["activate", "renderSettings"]);
});

test("a late A save neither overwrites B's cached view nor closes B's open panel", async t => {
  const write = deferred();
  const h = harness(t, {
    handle(action, params) {
      if (action === "keepalive.session.set") return write.promise;
      if (action === "keepalive.session.get" && params?.id === "A") {
        return session("A", { mode: "count", effectiveEnabled: true, state: "keeping_alive", leaseId: "lease_a", targetCount: 5 });
      }
      if (action === "keepalive.session.get" && params?.id === "B") {
        return session("B", { mode: "default", pinned: true, globalEnabled: true });
      }
      return defaultValue(action, params);
    },
  });
  const dialog = await openA(h);
  assert.equal(h.counts.forbiddenMounts, 0);
  one(dialog, '[data-ekdp-cg-stop="true"]').click();
  await until(() => h.requests("keepalive.session.set").length === 1);
  assert.equal(h.requests("keepalive.session.set")[0]?.params?.id, "A");
  assert.equal(h.requests("keepalive.session.set")[0]?.params?.mode, "off");

  h.setActive("B");
  await until(() => text(dialog).includes("离开后自动续保"));
  write.resolve(session("A", { mode: "off", effectiveEnabled: false, state: "disabled" }));
  await sleep(20);
  assert.equal(panel(h.doc), dialog);
  assert.match(text(dialog), /离开后自动续保/);

  h.setActive("A");
  await until(() => text(dialog).includes("未开启"));
  assert.equal(h.requests("keepalive.session.get").filter(call => call.params?.id === "A").length, 1);
});

test("right-panel exposes 2 clean tabs, single-column 1-8h wheel, recovery-first top card, collapsed guide, and zero manual compaction", async t => {
  const h = harness(t, {
    handle(action, params) {
      if (action === "recovery.get") {
        return {
          enabled: true,
          intervalSeconds: 60,
          entries: [{ id: "session:S-429", kind: "session", title: "核心重构任务", status: "WAITING", note: "等待 5 小时额度刷新" }],
          rateLimitedSessions: [],
        };
      }
      return defaultValue(action, params);
    },
  });
  await plugin.activate(h.context);
  assert.equal(h.counts.forbiddenMounts, 0);
  assert.equal(h.doc.querySelector(".ekdp-cg-root--panel"), null);

  const res = h.commands.get("kimicode-plus.cache-guard.sessionMenu")!();
  assert.equal(res.opened, true);
  assert.equal(res.sessionId, "A");
  await until(() => h.doc.querySelector(".ekdp-cg-root--panel") !== null);
  const view = panel(h.doc);

  // Exactly 2 clean tabs: 保活与续跑 | 效果与记录
  const tabMain = button(view, "保活与续跑");
  const tabStats = button(view, "效果与记录");
  const panes = view.querySelectorAll(".ekdp-cg-tab-pane");
  assert.equal(panes.length, 2);
  assert.equal(tabMain.getAttribute("aria-selected"), "true");
  assert.equal(panes[0]!.hidden, false);
  assert.equal(panes[1]!.hidden, true);

  // Top recovery card shows 429 waiting task with direct account-switch relay button
  await until(() => text(view).includes("核心重构任务"));
  assert.match(text(view), /1 个任务等待恢复/);
  button(view, "切备用号直接续跑").click();
  assert.deepEqual(h.executedCommands, ["kimicode-plus.accounts.openSwitch"]);

  // Single-column 1-8h wheel (8 items, no minute column, no manual compaction button)
  const wheelItems = view.querySelectorAll(".ekdp-cg-wheel-item");
  assert.equal(wheelItems.length, 8);
  assert.equal(view.querySelectorAll(".ekdp-cg-wheel-col").length, 1);
  assert.equal(view.querySelector(".ekdp-cg-compaction"), null);
  assert.doesNotMatch(text(view), /手动压缩上下文/);

  // Guide is collapsed by default, opens via header 原理图解 and switches flows
  const guide = one(view, "[data-ekdp-cg-guide]");
  assert.equal(one(guide, ".ekdp-cg-guide-body").hidden, true, "guide defaults to collapsed");
  button(view, "原理图解").click();
  assert.equal(one(guide, ".ekdp-cg-guide-body").hidden, false);
  assert.equal(one(guide, '[data-ekdp-flow="keepalive"]').hidden, false);
  assert.match(text(guide), /K3\.2 Flash.*临时副本.*原会话以你下次提问/);
  button(guide, "多账号直切接力").click();
  assert.equal(one(guide, '[data-ekdp-flow="accounts"]').hidden, false);
  assert.equal(one(guide, '[data-ekdp-flow="keepalive"]').hidden, true);

  // Switch to Tab 2 (效果与记录) and back
  tabStats.click();
  assert.equal(tabStats.getAttribute("aria-selected"), "true");
  assert.equal(panes[1]!.hidden, false);
  tabMain.click();
  assert.equal(panes[0]!.hidden, false);

  // Disposes without leaks
  h.rightPanels[0]!.closePanel();
  assert.equal(h.doc.querySelector(".ekdp-cg-root--panel"), null);
  h.dispose();
  assert.equal(h.counts.entryDisposed, 1);
  assert.equal(h.counts.panelDisposed, 1);
  assert.equal(h.doc.listenerCount("visibilitychange"), 0);
  assert.equal(h.listeners.get("ekd:active-session")?.size, 0);
});

test("account switch invokes the real commands API and explains a missing Accounts plugin", async t => {
  const h = harness(t, {
    handle(action, params) {
      if (action === "recovery.get") {
        return {
          enabled: true,
          intervalSeconds: 60,
          entries: [{ id: "session:S-429", kind: "session", title: "核心重构任务", status: "WAITING", note: "等待 5 小时额度刷新" }],
          rateLimitedSessions: [],
        };
      }
      return defaultValue(action, params);
    },
    onInvoke(name) {
      assert.equal(name, "kimicode-plus.accounts.openSwitch");
      throw Object.assign(new Error("目标命令不可用"), { code: "PLUGIN_COMMAND_UNKNOWN" });
    },
  });
  await plugin.activate(h.context);
  h.entries[0]!.open?.();
  await until(() => h.doc.querySelector(".ekdp-cg-root--panel") !== null);
  const view = panel(h.doc);
  await until(() => text(view).includes("核心重构任务"));

  button(view, "切备用号直接续跑").click();
  await until(() => text(view).includes("请先安装并启用「多账号切换」插件。"));
  assert.deepEqual(h.executedCommands, ["kimicode-plus.accounts.openSwitch"]);
  h.dispose();
});

test("single-column hour wheel presets, start/extend/stop, pin/unpin, and pinned list work end-to-end", async t => {
  let pinnedItems = [
    { sessionId: "S-OTHER", title: "支付模块跨库重构", pinned: true, pinnedDurationMinutes: 120, active: false },
  ];
  const h = harness(t, {
    handle(action, params) {
      if (action === "keepalive.list") return { items: pinnedItems };
      if (action === "keepalive.session.set") {
        if (params?.id === "S-OTHER" && params?.pinned === false) {
          pinnedItems = [];
          return session("S-OTHER", { mode: "off", pinned: false });
        }
        return session(String(params?.id || "A"), {
          mode: params?.mode === "pin" ? "count" : String(params?.mode || "default"),
          effectiveEnabled: params?.mode === "count" || params?.mode === "pin",
          state: params?.mode === "count" || params?.mode === "pin" ? "keeping_alive" : "disabled",
          targetCount: Number(params?.targetCount || 0),
          leaseId: params?.mode === "count" || params?.mode === "pin" ? "lease_new_1" : "",
          pinned: Boolean(params?.pinned),
          pinnedDurationMinutes: Number(params?.pinnedDurationMinutes || 0),
          untilAt: params?.mode === "count" ? new Date(Date.now() + Number(params?.durationMinutes || 120) * 60_000).toISOString() : "",
        });
      }
      return defaultValue(action, params);
    },
  });
  const view = await openA(h);

  // Pinned list renders existing pinned session from keepalive.list
  await until(() => text(view).includes("支付模块跨库重构"));
  assert.match(text(view), /1 个已标记/);

  // Click 4 小时 preset -> button updates to 单次保活 4 小时 -> click start -> sends durationMinutes=240, targetCount=10
  one(view, '[data-preset-hours="4"]').click();
  const startBtn = one(view, '[data-ekdp-cg-start="true"]');
  assert.equal(text(startBtn).trim(), "单次保活 4 小时");
  startBtn.click();
  await until(() => h.requests("keepalive.session.set").length === 1);
  assert.deepEqual(h.requests("keepalive.session.set")[0]?.params, {
    id: "A",
    mode: "count",
    targetCount: 10,
    durationMinutes: 240,
    allowWallet: false,
  });

  // Running state exposes 延长 1 小时 & 停止保活
  await until(() => one(view, '[data-ekdp-cg-extend="true"]').parentElement!.hidden === false);
  one(view, '[data-ekdp-cg-extend="true"]').click();
  await until(() => h.requests("keepalive.session.set").length === 2);
  assert.equal(h.requests("keepalive.session.set")[1]?.params?.durationMinutes, 300);
  assert.equal(h.requests("keepalive.session.set")[1]?.params?.targetCount, 12);

  // Pin current session
  one(view, '[data-ekdp-cg-pin="true"]').click();
  await until(() => h.requests("keepalive.session.set").length === 3);
  assert.deepEqual(h.requests("keepalive.session.set")[2]?.params, {
    id: "A", mode: "pin", pinned: true, pinnedDurationMinutes: 300,
  });

  // Unpin other session from pinned list
  const unpinBtns = view.querySelectorAll(".ekdp-cg-pinned-item button");
  const otherUnpin = unpinBtns.find(b => text(b.parentElement).includes("支付模块跨库重构")) as Element | undefined;
  assert.ok(otherUnpin, "expected 取消标记 button for S-OTHER");
  otherUnpin.click();
  await until(() => h.requests("keepalive.session.set").some(r => r.params?.id === "S-OTHER" && r.params?.pinned === false));
});

test("blur updates the numeric control locally and preserves the following click", async t => {
  const saved = deferred();
  const h = harness(t, {
    handle(action, params) {
      if (action === "automation.set") return saved.promise;
      if (action === "recovery.get") {
        return { enabled: true, intervalSeconds: 60, entries: [{ id: "session:s1", kind: "session", title: "受限任务", status: "WAITING" }] };
      }
      return defaultValue(action, params);
    },
  });
  const dashboard = await h.dashboard();
  const input = one(dashboard, 'input[aria-label="低额度自动暂停线"]');
  await until(() => !input.disabled && input.value === "10" && text(dashboard).includes("受限任务"));
  const check = button(dashboard, "立即检查");
  input.focus();
  input.value = "20";
  input.dispatchEvent(event("input"));
  input.blur();
  assert.equal(input.getAttribute("aria-busy"), "true");
  assert.equal(input.value, "20");
  assert.equal(button(dashboard, "立即检查"), check);
  check.click();
  await until(() => h.requests("recovery.check").length === 1 && h.requests("automation.set").length === 1);
  saved.resolve({ ...basePolicy, idleKeepAlive: { ...basePolicy.idleKeepAlive, minQuotaPercent: 18 } });
  await until(() => input.value === "18");
  assert.equal(one(dashboard, 'input[aria-label="低额度自动暂停线"]'), input);
  assert.equal(input.getAttribute("aria-busy"), null);
});

test("manual and event reads wait for editing and collapse into one refresh", async t => {
  const h = harness(t);
  const dashboard = await h.dashboard();
  const input = one(dashboard, 'input[aria-label="低额度自动暂停线"]');
  await until(() => !input.disabled && input.value === "10" && h.requests("automation.get").length === 1);
  const before = h.calls.length;
  input.focus();
  input.value = "30";
  input.dispatchEvent(event("input"));
  button(dashboard, "刷新").click();
  h.emit("cache", { type: "cache.summary" });
  h.emit("cache", { type: "cache.history" });
  h.emit("automation", { idleKeepAlive: { minQuotaPercent: 15 } });
  await sleep(180);
  // keepalive.list is triggered by refresh click directly, while dashboard readings wait for editing
  assert.equal(h.requests("cache.summary").length, 1);
  assert.equal(h.doc.activeElement, input);
  assert.equal(input.value, "30");
  assert.equal(one(dashboard, 'input[aria-label="低额度自动暂停线"]'), input);
  input.dispatchEvent(event("keydown", { key: "Escape" }));
  await until(() => h.requests("cache.summary").length === 2);
  await sleep(140);
  assert.equal(h.requests("cache.summary").length, 2);
  assert.equal(h.requests("automation.set").length, 0);
  assert.ok(h.calls.length > before);
});

test("reading history and receipts has independent error and retry states, and late receipts are ignored", async t => {
  const first = deferred();
  const fresh = deferred();
  let receiptReads = 0;
  let historyReads = 0;
  const h = harness(t, { handle(action, params) {
    if (action === "cache.history" && ++historyReads === 1) throw new Error("历史连接失败");
    if (action === "cache.receipts") {
      receiptReads += 1;
      if (receiptReads === 1) return first.promise;
      if (receiptReads === 2) return fresh.promise;
      if (receiptReads === 3) throw new Error("回执连接失败");
      return [receipt("重试成功的会话")];
    }
    return defaultValue(action, params);
  } });
  const dashboard = await h.dashboard();
  await until(() => text(dashboard).includes("历史连接失败") && receiptReads === 1);
  assert.doesNotMatch(text(dashboard), /这段时间还没有用量记录/);
  button(dashboard, "重试读取用量趋势").click();
  await until(() => text(dashboard).includes("这段时间还没有用量记录"));

  h.emit("automation", { kind: "idle_keepalive" });
  h.emit("cache", { type: "cache.receipts" });
  h.emit("automation", { kind: "recovery" });
  await until(() => receiptReads === 2);
  assert.equal(h.requests("cache.receipts")[0]?.signal?.aborted, true);
  fresh.resolve([receipt("新会话回执"), { ...receipt("副本测试"), forkProbe: true, note: "保活副本读取了缓存", savedTokens: 0 }]);
  first.resolve([receipt("过期会话回执")]);
  await until(() => text(dashboard).includes("新会话回执"));
  assert.doesNotMatch(text(dashboard), /过期会话回执/);
  assert.match(text(dashboard), /保活命中.*副本命中.*保活副本读取了缓存/s);
  assert.match(text(dashboard), /本次省了约 11\.8K Token/);
  assert.equal(receiptReads, 2);

  h.emit("automation", { kind: "idle_keepalive" });
  await until(() => text(dashboard).includes("回执连接失败"));
  assert.match(text(dashboard), /保留上次读取的记录/);
  assert.doesNotMatch(text(dashboard), /还没有保活或续跑记录/);
  button(dashboard, "重试读取最近动态").click();
  await until(() => text(dashboard).includes("重试成功的会话"));
  assert.doesNotMatch(text(dashboard), /回执连接失败|新会话回执/);
});

test("the first visible dashboard refreshes, and visible again coalesces pending work", async t => {
  const h = harness(t, { hidden: true });
  const target = await h.dashboard();
  h.emit("cache", { type: "cache.summary" });
  await sleep(155);
  assert.equal(h.calls.length, 0);
  h.setVisible(true);
  await until(() => h.requests("cache.summary").length === 1 && text(target).includes("今日命中率"));
  h.setVisible(false);
  h.emit("cache", { type: "cache.retention" });
  h.setVisible(true);
  await until(() => h.requests("cache.summary").length === 2);
  await sleep(150);
  assert.equal(h.requests("cache.summary").length, 2);
});

test("cache events refresh only changed sections and keep unchanged chart nodes", async t => {
  let revision = 0;
  const h = harness(t, { handle(action, params) {
    if (action === "cache.summary") return { models: [{ model: `model-${revision}`, hitRate: 0.4 }] };
    if (action === "cache.history") return { points: [{ bucket: "2025", totals: { inputCacheRead: 5 } }] };
    return defaultValue(action, params);
  } });
  const dashboard = await h.dashboard();
  await until(() => text(dashboard).includes("model-0") && dashboard.querySelector(".ekdp-cg-spark"));
  const history = one(dashboard, ".ekdp-cg-spark");
  revision = 1;
  h.emit("cache", { type: "cache.heartbeat" });
  h.emit("cache", { changed: ["summary"] });
  h.emit("cache", { type: "cache.summary" });
  await until(() => text(dashboard).includes("model-1"));
  assert.equal(h.requests("cache.summary").length, 2);
  assert.equal(h.requests("cache.history").length, 1);
  assert.equal(one(dashboard, ".ekdp-cg-spark"), history);
});

test("zero-width charts report zero, and switching time range keeps stable tabs and local progress", async t => {
  const pending = deferred();
  const h = harness(t, { handle(action, params) {
    if (action === "cache.summary") return { models: [{ model: "zero", hitRate: 0 }, { model: "positive", hitRate: 0.001 }] };
    if (action === "cache.retention") return { idleBuckets: [{ hitRate: 0 }, { hitRate: 0.001 }] };
    if (action === "cache.history") {
      if (params?.range === "7d") return pending.promise;
      return { points: [{ bucket: "empty", totals: {} }, { bucket: "hit", totals: { inputCacheRead: 1 } }] };
    }
    return defaultValue(action, params);
  } });
  const dashboard = await h.dashboard();
  await until(() => dashboard.querySelectorAll(".ekdp-cg-meter-fill").length === 4 && dashboard.querySelector(".ekdp-cg-spark"));
  assert.deepEqual(dashboard.querySelectorAll(".ekdp-cg-meter-fill").map(node => node.style.width), ["0%", "2%", "0%", "2%"]);
  assert.deepEqual(dashboard.querySelectorAll(".ekdp-cg-spark-bar").map(node => node.style.height), ["0%", "100%"]);
  const tab = button(dashboard, "7d");
  const input = one(dashboard, 'input[aria-label="低额度自动暂停线"]');
  tab.click();
  await until(() => text(dashboard).includes("正在读取用量趋势"));
  assert.equal(tab.getAttribute("aria-pressed"), "true");
  assert.equal(button(dashboard, "7d"), tab);
  assert.equal(one(dashboard, 'input[aria-label="低额度自动暂停线"]'), input);
  pending.resolve({ points: [] });
  await until(() => text(dashboard).includes("这段时间还没有用量记录"));
  assert.doesNotMatch(text(dashboard), /正在读取用量趋势/);
});

test("late command registration is undone after unload and activation cannot resurrect resources", async t => {
  const registration = deferred();
  const h = harness(t, { register: registration.promise });
  const activation = plugin.activate(h.context);
  await until(() => h.counts.registered === 1);
  assert.equal(h.entries.length, 1);
  h.dispose();
  assert.equal(h.counts.entryDisposed, 1);
  assert.equal(h.counts.panelDisposed, 1);
  assert.equal(h.doc.listenerCount("visibilitychange"), 0);
  assert.ok([...h.subscriptions.values()].every(listeners => listeners.size === 0));
  registration.resolve(undefined);
  assert.equal(await activation, undefined);
  await until(() => h.counts.unregistered === 1);
  assert.equal(h.commands.size, 0);
  assert.equal(h.doc.head.querySelectorAll("style").length, 0);
});

test("the session cache evicts old entries by capacity and TTL", async t => {
  const h = harness(t);
  await openA(h);
  await until(() => h.requests("keepalive.session.get").length === 1);
  for (let index = 0; index < 65; index += 1) {
    const id = `S-${index}`;
    h.emit("keepalive", { type: "keepalive.session", sessionId: id, view: session(id) });
  }
  h.setActive("S-64");
  await sleep(10);
  assert.equal(h.requests("keepalive.session.get").length, 1);
  h.setActive("S-0");
  await until(() => h.requests("keepalive.session.get").length === 2);
  const now = Date.now();
  const clock = t.mock.method(Date, "now", () => now + 10_001);
  h.setActive("S-64");
  clock.mock.restore();
  await until(() => h.requests("keepalive.session.get").length === 3);
});

test("guardrail stop alerts display plainly and read failures offer retry", async t => {
  let failB = true;
  const h = harness(t, { handle(action, params) {
    if (action === "keepalive.session.get" && params?.id === "B") {
      if (failB) throw new Error("暂时离线");
      return session("B", { mode: "count", effectiveEnabled: true, state: "keeping_alive", leaseId: "lease_b_01", targetCount: 5 });
    }
    return defaultValue(action, params);
  } });
  const dialog = await openA(h);
  const card = one(dialog, ".ekdp-cg-session-card");
  h.emit("keepalive", { type: "keepalive.session", sessionId: "A", view: session("A", { state: "stopped", stoppedReason: "quota_low" }) });
  assert.match(text(card), /当前额度偏低，已自动暂停保活/);
  h.emit("keepalive", { type: "keepalive.session", sessionId: "A", view: session("A", { state: "stopped", stoppedReason: "coverage_low", anomaly: true }) });
  assert.match(text(card), /缓存覆盖率低于 50%/);
  h.setActive("B");
  await until(() => text(card).includes("读取状态失败"));
  failB = false;
  button(card, "重试读取").click();
  await until(() => text(card).includes("单次保活中"));
});

test("live keepalive.session confirmation unlocks follow-up save before slow RPC resolves and rejects stale lease events", async t => {
  const firstRpc = deferred<unknown>();
  let setCalls = 0;
  const h = harness(t, { handle(action, params) {
    if (action === "keepalive.session.get") {
      return session(String(params?.id || "A"), { leaseId: "lease_old", untilAt: "2026-12-10T14:00:00Z", walletStatus: "enabled" });
    }
    if (action === "keepalive.session.set") {
      setCalls += 1;
      if (setCalls === 1) return firstRpc.promise;
      return session(String(params?.id || "A"), { mode: String(params?.mode || "off"), effectiveEnabled: false, state: "disabled" });
    }
    return defaultValue(action, params);
  } });
  const dialog = await openA(h);
  const card = one(dialog, ".ekdp-cg-session-card");
  one(card, '[data-ekdp-cg-start="true"]').click();
  await until(() => h.requests("keepalive.session.set").length === 1);

  // Stale live event with old leaseId must NOT confirm
  h.emit("keepalive", {
    type: "keepalive.session",
    sessionId: "A",
    view: session("A", { mode: "count", targetCount: 5, leaseId: "lease_old", untilAt: "2026-12-10T14:00:00Z" }),
  });
  await sleep(15);
  assert.doesNotMatch(text(card), /已保存/);

  // Fresh live event confirms and unlocks follow-up stop before slow RPC resolves
  h.emit("keepalive", {
    type: "keepalive.session",
    sessionId: "A",
    view: session("A", { mode: "count", effectiveEnabled: true, state: "keeping_alive", targetCount: 5, leaseId: "lease_new", untilAt: "2026-12-10T16:00:00Z" }),
  });
  await until(() => text(card).includes("已保存"));
  one(card, '[data-ekdp-cg-stop="true"]').click();
  await until(() => h.requests("keepalive.session.set").length === 2, "follow-up stop must not be blocked by pendingSaves");
  firstRpc.resolve(session("A", { mode: "count", targetCount: 5, leaseId: "lease_new" }));
  await sleep(10);
  assert.equal(h.requests("keepalive.session.set")[1]?.params?.mode, "off");
});


test("an enabled default view without a lease offers single keepalive", async t => {
  const h = harness(t, {
    handle(action, params) {
      if (action === "keepalive.session.get") {
        return session(String(params?.id || "A"), { mode: "default", pinned: false, effectiveEnabled: true, globalEnabled: true, state: "active", leaseId: "" });
      }
      return defaultValue(action, params);
    },
  });
  const view = await openA(h);
  assert.match(text(one(view, '[data-ekdp-cg-start="true"]')), /单次保活/);
  assert.equal(one(view, '[data-ekdp-cg-start="true"]').parentElement!.hidden, false);
  assert.equal(one(view, '[data-ekdp-cg-stop="true"]').parentElement!.hidden, true);
});

test("unknown keepalive delivery requires a fresh read and an omitted pinned field confirms unpin", async t => {
  let pinned = true;
  const h = harness(t, { handle(action, params) {
    if (action === "keepalive.session.get") return session("A", { pinned });
    if (action === "keepalive.session.set") {
      if (params?.mode === "pin") {
        pinned = false;
        const result: Data = session("A");
        delete result.pinned;
        return result;
      }
      return { effectiveEnabled: true, mode: "count", leaseId: "foreign" };
    }
    return defaultValue(action, params);
  } });
  const card = one(await openA(h), ".ekdp-cg-session-card");
  one(card, '[data-ekdp-cg-pin="true"]').click();
  await until(() => text(card).includes("已取消常驻标记"));
  const start = one(card, '[data-ekdp-cg-start="true"]');
  start.click();
  await until(() => text(card).includes("结果未确认"));
  start.click();
  button(card, "刷新状态").click();
  await until(() => !text(card).includes("结果未确认"));
  assert.equal(h.requests("keepalive.session.set").length, 2);
});

test("a reset invalidates outstanding writes before the service can cache another account's view", async () => {
  const { createKeepAliveService } = await import(new URL("../../../../plugins/cache-guard-src/src/services/keepalive.js", import.meta.url).href);
  const wait = deferred<unknown>();
  const service = createKeepAliveService({ core: { request: () => wait.promise } });
  const prior = service.setMode("A", "count", {});
  await Promise.resolve();
  service.invalidateAll();
  service.acceptLive("A", session("A", { mode: "off" }));
  wait.resolve(session("A", { mode: "count", effectiveEnabled: true, leaseId: "old" }));
  await prior;
  assert.equal(service.peek("A").mode, "off");
  service.dispose();
});

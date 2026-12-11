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
  const found = root.querySelectorAll("button").find(node => text(node) === label || node.getAttribute("aria-label") === label) as Element | undefined;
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
  idleKeepAlive: { enabled: true, defaultCount: 2, minQuotaPercent: 10 },
  recovery: { enabled: true, intervalSeconds: 60, entries: [] },
};

function session(id: string, overrides: Data = {}) {
  return {
    sessionId: id, mode: "default", globalEnabled: true, globalCount: 2, effectiveEnabled: true,
    state: "keeping_alive", effectiveLimit: 2, remainingCount: 2, usedCount: 0,
    statusLabel: `状态 ${id}`, lastResult: "hit", lastResultLabel: "命中", estimatedTokens: 800,
    spentTokens: 2100, budgetTokens: 400000, policy: { intervalMinutes: 25 }, ...overrides,
  };
}

function receipt(name: string) {
  return { kind: "idle_keepalive", state: "hit", sessionTitle: name, sessionId: name, note: "命中车间缓存", spentTokens: 249, savedTokens: 11800 };
}

function defaultValue(action: string, params?: Data) {
  switch (action) {
    case "automation.get": return basePolicy;
    case "recovery.get": case "recovery.check": return basePolicy.recovery;
    case "keepalive.session.get": return session(String(params?.id));
    case "cache.summary": return { today: { hitRate: 0.6 }, quota: { state: "AVAILABLE" } };
    case "cache.sessions": case "cache.receipts": return [];
    case "cache.retention": return { idleBuckets: [] };
    case "cache.history": return { range: params?.range, points: [] };
  }
  throw new Error(`Unexpected request ${action}`);
}

interface HarnessOptions {
  handle?: RequestHandler;
  floating?: "sync" | "deferred" | "sync-cleanup";
  register?: Promise<unknown>;
  hidden?: boolean;
}

function harness(t: TestContext, options: HarnessOptions = {}) {
  const doc = new Document();
  doc.visibilityState = options.hidden ? "hidden" : "visible";
  const calls: Array<{ action: string; params?: Data; signal?: AbortSignal }> = [];
  const subscriptions = new Map<string, Set<(data: Data) => void>>();
  const disposal = new Set<Dispose>();
  const commands = new Map<string, Command>();
  const mountedToolbars: Element[] = [];
  const hosts: Array<{ container: Element; fire(): void; dispose(): void; cleanup?: Dispose }> = [];
  const counts = { floatDisposed: 0, unregistered: 0, toolbarDisposed: 0, registered: 0 };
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
    ui: { mount(slot: string, render: Mount) {
      if (slot === "composer-toolbar") {
        const cleanups = [root(), root()].map(el => {
          mountedToolbars.push(el);
          return render(el);
        });
        return { dispose() {
          counts.toolbarDisposed += 1;
          cleanups.forEach(cleanup => cleanup?.());
        } };
      }
      assert.equal(slot, "floating");
      const container = root();
      let closed = false;
      const host: (typeof hosts)[number] = {
        container,
        fire() { host.cleanup = render(container) || undefined; },
        dispose() {
          if (closed) return;
          closed = true;
          counts.floatDisposed += 1;
          host.cleanup?.();
          container.remove();
        },
      };
      hosts.push(host);
      if (options.floating !== "deferred") host.fire();
      if (options.floating === "sync-cleanup") host.dispose();
      return { dispose: host.dispose };
    } },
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
    },
    onDispose(cleanup: Dispose) { disposal.add(cleanup); },
  };
  return {
    doc, calls, context, root, commands, counts, hosts, dispose, subscriptions, mountedToolbars, emit, listeners,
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

const menu = (doc: Document) => one(doc.body, ".ekdp-cg-popover");
const pill = (toolbar: Element) => one(toolbar, ".ekdp-cg-pill");

async function openA(h: ReturnType<typeof harness>) {
  await plugin.activate(h.context);
  pill(h.mountedToolbars[0]!).click();
  await until(() => text(h.doc.body).includes("状态 A"), "open session A");
  return menu(h.doc);
}

test("release uses a self-contained entry and keeps the 0.2.25 manifest contract", () => {
  const manifest = JSON.parse(readFileSync(new URL("plugin.json", release), "utf8"));
  assert.equal(manifest.version, "1.0.4");
  assert.equal(manifest.minCoreVersion, "0.2.25");
  assert.deepEqual(manifest.entry, { renderer: "renderer.js", settings: "renderer.js" });
  assert.deepEqual(manifest.capabilities, ["ui:settings", "ui:settings-slot", "ui:composer-toolbar", "ui:floating", "metrics:read", "automation:manage", "recovery:manage", "commands"]);
  assert.deepEqual(Object.keys(plugin).sort(), ["activate", "renderSettings"]);
});

test("a late A save neither overwrites B's cached view nor closes B's open menu", async t => {
  const write = deferred();
  const h = harness(t, { handle: (action, params) => action === "keepalive.session.set" ? write.promise : defaultValue(action, params) });
  const dialog = await openA(h);
  button(dialog, "关闭此会话").click();
  await until(() => h.requests("keepalive.session.set").length === 1);
  assert.deepEqual(h.requests("keepalive.session.set")[0]?.params, { id: "A", mode: "off" });
  h.setActive("B");
  await until(() => text(dialog).includes("状态 B"));
  write.resolve(session("A", { mode: "off", statusLabel: "A 已关闭" }));
  await sleep(20);
  assert.equal(menu(h.doc), dialog);
  assert.match(text(dialog), /状态 B/);
  assert.doesNotMatch(text(dialog), /A 已关闭/);
  h.setActive("A");
  await until(() => text(dialog).includes("A 已关闭"));
  assert.equal(h.requests("keepalive.session.get").filter(call => call.params?.id === "A").length, 1);
});

test("synchronous host cleanup during mount clears menu state and restores the exact trigger", async t => {
  const h = harness(t, { floating: "sync-cleanup" });
  await plugin.activate(h.context);
  const first = pill(h.mountedToolbars[0]!);
  const second = pill(h.mountedToolbars[1]!);
  first.click();
  assert.equal(h.doc.querySelector(".ekdp-cg-popover"), null);
  assert.equal(h.counts.floatDisposed, 1);
  assert.equal(first.getAttribute("aria-expanded"), "false");
  assert.equal(second.getAttribute("aria-expanded"), "false");
  assert.equal(h.doc.activeElement, first);
  assert.equal(h.doc.listenerCount("pointerdown"), 0);
});

test("deferred mount remains alive, closes cleanly and cannot resurrect after unload", async t => {
  const h = harness(t, { floating: "deferred" });
  await plugin.activate(h.context);
  const first = pill(h.mountedToolbars[0]!);
  const second = pill(h.mountedToolbars[1]!);
  second.click();
  assert.equal(h.counts.floatDisposed, 0);
  assert.equal(second.getAttribute("aria-expanded"), "true");
  h.hosts[0]!.fire();
  const dialog = menu(h.doc);
  button(dialog, "关闭弹窗").click();
  assert.equal(h.doc.activeElement, second);
  assert.equal(h.counts.floatDisposed, 1);
  assert.equal(h.doc.listenerCount("pointerdown"), 0);
  first.click();
  h.dispose();
  h.hosts[1]!.fire();
  assert.equal(h.doc.querySelector(".ekdp-cg-popover"), null);
  assert.equal(h.doc.querySelectorAll(".ekdp-cg-pill").length, 0);
  assert.equal(h.doc.listenerCount("visibilitychange"), 0);
  assert.equal(h.listeners.get("ekd:active-session")?.size, 0);
  assert.equal(h.counts.floatDisposed, 2);
  assert.equal(h.counts.toolbarDisposed, 1);
});

test("a host policy update and a confirming live event preserve the open custom form and its draft", async t => {
  const read = deferred();
  const write = deferred();
  let gets = 0;
  const h = harness(t, { handle(action, params) {
    if (action === "keepalive.session.get" && ++gets > 1) return read.promise;
    if (action === "keepalive.session.set") return write.promise;
    return defaultValue(action, params);
  } });
  const dialog = await openA(h);
  one(dialog, ".ekdp-cg-pop-item[aria-expanded]").click();
  const input = one(dialog, "input");
  const form = one(dialog, "form");
  assert.equal(h.doc.activeElement, input);
  input.value = "8";
  input.dispatchEvent(event("input"));
  h.emit("automation", { idleKeepAlive: { enabled: true } });
  await until(() => gets === 2);
  h.emit("keepalive", { type: "keepalive.session", sessionId: "A", view: session("A", { globalCount: 4, statusLabel: "新策略已更新" }) });
  read.resolve(session("A", { globalCount: 2, statusLabel: "过时状态" }));
  await until(() => text(dialog).includes("新策略已更新"));
  assert.equal(form.hidden, false);
  assert.equal(one(dialog, "input"), input);
  assert.equal(h.doc.activeElement, input);
  assert.equal(input.value, "8");
  assert.doesNotMatch(text(dialog), /过时状态/);

  form.dispatchEvent(event("submit"));
  await until(() => h.requests("keepalive.session.set").length === 1);
  h.emit("keepalive", { type: "keepalive.session", sessionId: "A", view: session("A", { mode: "count", targetCount: 8 }) });
  assert.match(text(dialog), /已保存/);
  write.resolve(session("A", { mode: "count", targetCount: 8 }));
  await sleep(20);
  assert.equal(menu(h.doc), dialog);
  assert.equal(form.hidden, false);
  assert.equal(input.value, "8");
  assert.deepEqual(h.requests("keepalive.session.set")[0]?.params, { id: "A", mode: "count", targetCount: 8, durationMinutes: 120, allowWallet: false });
});

test("blur updates the numeric control locally and preserves the following click", async t => {
  const saved = deferred();
  const h = harness(t, { handle: (action, params) => action === "automation.set" ? saved.promise : defaultValue(action, params) });
  const dashboard = await h.dashboard();
  const input = one(dashboard, 'input[aria-label="默认保活次数"]');
  await until(() => !input.disabled && input.value === "2");
  const check = button(dashboard, "立即检查");
  input.focus();
  input.value = "7";
  input.dispatchEvent(event("input"));
  input.blur();
  assert.equal(input.getAttribute("aria-busy"), "true");
  assert.equal(input.value, "7");
  assert.equal(button(dashboard, "立即检查"), check);
  check.click();
  await until(() => h.requests("recovery.check").length === 1 && h.requests("automation.set").length === 1);
  saved.resolve({ ...basePolicy, idleKeepAlive: { ...basePolicy.idleKeepAlive, defaultCount: 6 } });
  await until(() => input.value === "6");
  assert.equal(one(dashboard, 'input[aria-label="默认保活次数"]'), input);
  assert.equal(input.getAttribute("aria-busy"), null);
});

test("manual and event reads wait for editing and collapse into one refresh", async t => {
  const h = harness(t);
  const dashboard = await h.dashboard();
  const input = one(dashboard, 'input[aria-label="默认保活次数"]');
  await until(() => !input.disabled && input.value === "2" && h.calls.length === 7);
  input.focus();
  input.value = "9";
  input.dispatchEvent(event("input"));
  button(dashboard, "刷新数据").click();
  h.emit("cache", { type: "cache.summary" });
  h.emit("cache", { type: "cache.history" });
  h.emit("automation", { idleKeepAlive: { defaultCount: 5 } });
  await sleep(180);
  assert.equal(h.calls.length, 7);
  assert.equal(h.doc.activeElement, input);
  assert.equal(input.value, "9");
  assert.equal(one(dashboard, 'input[aria-label="默认保活次数"]'), input);
  input.dispatchEvent(event("keydown", { key: "Escape" }));
  await until(() => h.calls.length === 14);
  await sleep(140);
  assert.equal(h.calls.length, 14);
  assert.equal(h.requests("automation.set").length, 0);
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
  fresh.resolve([receipt("新会话回执")]);
  first.resolve([receipt("过期会话回执")]);
  await until(() => text(dashboard).includes("新会话回执"));
  assert.doesNotMatch(text(dashboard), /过期会话回执/);
  assert.match(text(dashboard), /消耗 249 Token · 节省 11.8K Token/);
  assert.equal(receiptReads, 2);

  h.emit("automation", { kind: "idle_keepalive" });
  await until(() => text(dashboard).includes("回执连接失败"));
  assert.match(text(dashboard), /保留上次读取的记录/);
  assert.doesNotMatch(text(dashboard), /还没有保活或续跑记录/);
  button(dashboard, "重试读取保活与续跑记录").click();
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
  await until(() => h.calls.length === 7 && text(target).includes("今日缓存命中率"));
  h.setVisible(false);
  h.emit("cache", { type: "cache.retention" });
  h.setVisible(true);
  await until(() => h.calls.length === 14);
  await sleep(150);
  assert.equal(h.calls.length, 14);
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
  assert.equal(h.calls.length, 8);
  assert.equal(h.requests("cache.summary").length, 2);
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
  const input = one(dashboard, 'input[aria-label="默认保活次数"]');
  tab.click();
  await until(() => text(dashboard).includes("正在读取用量趋势"));
  assert.equal(tab.getAttribute("aria-pressed"), "true");
  assert.equal(button(dashboard, "7d"), tab);
  assert.equal(one(dashboard, 'input[aria-label="默认保活次数"]'), input);
  pending.resolve({ points: [] });
  await until(() => text(dashboard).includes("这段时间还没有用量记录"));
  assert.doesNotMatch(text(dashboard), /正在读取用量趋势/);
});

test("late command registration is undone after unload and activation cannot resurrect resources", async t => {
  const registration = deferred();
  const h = harness(t, { register: registration.promise });
  const activation = plugin.activate(h.context);
  await until(() => h.counts.registered === 1);
  assert.equal(h.doc.querySelectorAll(".ekdp-cg-pill").length, 2);
  h.dispose();
  assert.equal(h.doc.querySelectorAll(".ekdp-cg-pill").length, 0);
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
  await plugin.activate(h.context);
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

test("session UI decouples manual lease from global toggle, shows lease details & stop reasons, and offers read retry", async t => {
  let failB = true;
  const h = harness(t, { handle(action, params) {
    if (action === "keepalive.session.get" && params?.id === "B") {
      if (failB) throw new Error("暂时离线");
      return session("B", {
        mode: "count",
        targetCount: 7,
        effectiveLimit: 7,
        remainingCount: 6,
        usedCount: 1,
        globalEnabled: false,
        effectiveEnabled: true,
        leaseId: "lease_b_manual_01",
        untilAt: "2026-12-10T16:30:00Z",
        anchorSource: "client_submit",
        lastCoverage: 0.82,
        lastOutputTokens: 128,
        walletStatus: "disabled",
        contextTokens: 180_000,
        contextLimit: 1_000_000,
      });
    }
    return defaultValue(action, params);
  } });
  const dialog = await openA(h);
  assert.match(text(dialog), /下次检查.*保活间隔 25 分钟/);
  assert.match(text(dialog), /剩余次数.*2 \/ 2 次.*每次估算.*800 Token/);
  assert.match(text(dialog), /短请求会消耗额度.*最新回执.*命中/);
  h.emit("keepalive", { type: "keepalive.session", sessionId: "A", view: session("A", { state: "stopped", stoppedReason: "quota_low" }) });
  assert.match(text(dialog), /暂无可用于保活的额度/);
  h.emit("keepalive", { type: "keepalive.session", sessionId: "A", view: session("A", { state: "stopped", stoppedReason: "coverage_low", anomaly: true }) });
  assert.match(text(dialog), /缓存覆盖率低于 50%/);
  h.setActive("B");
  await until(() => text(dialog).includes("暂时离线"));
  failB = false;
  button(dialog, "重试读取").click();
  await until(() => text(dialog).includes("lease_b_manual_01"));
  assert.doesNotMatch(text(dialog), /策略尚未生效/);
  assert.match(text(dialog), /客户端提交时刻/);
  assert.match(text(dialog), /82\.0%/);
  assert.match(text(dialog), /128 Token/);
  assert.match(text(dialog), /未开启（仅用订阅额度）/);
  assert.doesNotMatch(pill(h.mountedToolbars[0]!).textContent, /未开总开关/);
});

test("manual lease form works when globalEnabled=false, rejects stale live event dedup, and keeps admission failure open", async t => {
  const rpc = deferred<unknown>();
  let modeCalls = 0;
  const h = harness(t, { handle(action, params) {
    if (action === "keepalive.session.get" && params?.id === "A") {
      return session("A", {
        mode: "default",
        globalEnabled: false,
        effectiveEnabled: false,
        state: "disabled",
        statusLabel: "状态 A",
        statusTone: "muted",
        leaseId: "lease_old_001",
        untilAt: "2026-12-10T14:00:00Z",
        walletStatus: "enabled",
      });
    }
    if (action === "keepalive.session.set") {
      modeCalls += 1;
      if (modeCalls === 1) return rpc.promise;
      return session("A", {
        mode: "count",
        targetCount: Number(params?.targetCount || 3),
        globalEnabled: false,
        effectiveEnabled: false,
        state: "stopped",
        leaseId: "",
        stoppedReason: "wallet_unauthorized",
        stoppedDetail: "当前账号额外钱包已启用但本次租约未授权",
      });
    }
    return defaultValue(action, params);
  } });
  const dialog = await openA(h);
  one(dialog, ".ekdp-cg-pop-item[aria-expanded]").click();
  const countInput = one(dialog, "input");
  const durationSelect = one(dialog, 'select[aria-label="保活时长"]');
  const walletSwitch = one(dialog, 'button[role="switch"][aria-label="允许动用额外钱包额度"]');
  const form = one(dialog, "form");
  countInput.value = "5";
  countInput.dispatchEvent(event("input"));
  durationSelect.value = "240";
  durationSelect.dispatchEvent(event("change"));
  walletSwitch.click();
  assert.equal(walletSwitch.getAttribute("aria-checked"), "true");
  form.dispatchEvent(event("submit"));
  await until(() => h.requests("keepalive.session.set").length === 1);
  assert.deepEqual(h.requests("keepalive.session.set")[0]?.params, {
    id: "A",
    mode: "count",
    targetCount: 5,
    durationMinutes: 240,
    allowWallet: true,
  });

  // Stale live event with old leaseId and same mode/targetCount must NOT confirm or override new RPC lease.
  h.emit("keepalive", {
    type: "keepalive.session",
    sessionId: "A",
    view: session("A", {
      mode: "count",
      targetCount: 5,
      leaseId: "lease_old_001",
      untilAt: "2026-12-10T14:00:00Z",
      allowWallet: true,
      statusLabel: "旧租约状态",
    }),
  });
  await sleep(20);
  assert.doesNotMatch(text(dialog), /已保存/);

  rpc.resolve(session("A", {
    mode: "count",
    targetCount: 5,
    globalEnabled: false,
    effectiveEnabled: true,
    leaseId: "lease_new_999",
    untilAt: "2026-12-10T18:00:00Z",
    allowWallet: true,
    statusLabel: "新租约已生效",
  }));
  await until(() => h.doc.querySelector(".ekdp-cg-popover") === null, "accepted lease closes popover");
  assert.match(pill(h.mountedToolbars[0]!).title, /lease_new_999/);

  // Reopen and trigger admission refusal: popover must stay open with refusal reason.
  pill(h.mountedToolbars[0]!).click();
  await until(() => h.doc.querySelector(".ekdp-cg-popover") !== null);
  const reopened = menu(h.doc);
  one(reopened, ".ekdp-cg-pop-item[aria-expanded]").click();
  one(reopened, "form").dispatchEvent(event("submit"));
  await until(() => text(reopened).includes("当前账号额外钱包已启用但本次租约未授权"));
  assert.equal(menu(h.doc), reopened);
});

test("manual compaction prompt appears at >=300K tokens and invokes sessions.compact", async t => {
  const compactRpc = deferred<unknown>();
  let contextTokens = 299_999;
  const h = harness(t, { handle(action, params) {
    if (action === "keepalive.session.get") {
      return session(String(params?.id || "A"), {
        contextTokens,
        contextLimit: 1_000_000,
        compactionHintThreshold: 300_000,
        suggestManualCompaction: contextTokens >= 300_000,
      });
    }
    if (action === "sessions.compact") return compactRpc.promise;
    return defaultValue(action, params);
  } });
  const dialog = await openA(h);
  const compactionBox = one(dialog, ".ekdp-cg-pop-compaction");
  assert.equal(compactionBox.hidden, true, "compaction prompt stays hidden below 300K");

  contextTokens = 340_000;
  h.emit("keepalive", {
    type: "keepalive.session",
    sessionId: "A",
    view: session("A", {
      contextTokens: 340_000,
      contextLimit: 1_000_000,
      compactionHintThreshold: 300_000,
      suggestManualCompaction: true,
    }),
  });
  await until(() => compactionBox.hidden === false);
  assert.match(text(compactionBox), /重上下文长离或切号前，可先手动压缩以降低冷启动与后续读缓存消耗/);
  assert.doesNotMatch(text(compactionBox), /%/);
  const compactBtn = button(dialog, "手动压缩上下文");
  compactBtn.click();
  await until(() => h.requests("sessions.compact").length === 1);
  assert.deepEqual(h.requests("sessions.compact")[0]?.params, { id: "A" });
  assert.equal(compactBtn.disabled, true);
  compactRpc.resolve({ ok: true });
  await until(() => text(dialog).includes("已提交手动压缩请求") && !compactBtn.disabled);
});

test("4N review regression: live keepalive.session confirmation unlocks follow-up save before slow RPC resolves", async t => {
  const firstRpc = deferred<unknown>();
  let setCalls = 0;
  const h = harness(t, { handle(action, params) {
    if (action === "keepalive.session.set") {
      setCalls += 1;
      if (setCalls === 1) return firstRpc.promise;
      return session(String(params?.id || "A"), { mode: String(params?.mode || "off"), targetCount: Number(params?.targetCount || 0) });
    }
    return defaultValue(action, params);
  } });
  const dialog = await openA(h);
  one(dialog, ".ekdp-cg-pop-item[aria-expanded]").click();
  const input = one(dialog, "input");
  const form = one(dialog, "form");
  input.value = "4";
  input.dispatchEvent(event("input"));
  form.dispatchEvent(event("submit"));
  await until(() => h.requests("keepalive.session.set").length === 1);
  h.emit("keepalive", { type: "keepalive.session", sessionId: "A", view: session("A", { mode: "count", targetCount: 4 }) });
  await until(() => text(dialog).includes("已保存"));
  button(dialog, "关闭此会话").click();
  await until(() => h.requests("keepalive.session.set").length === 2, "follow-up submit must not be dropped by pendingSaves");
  firstRpc.resolve(session("A", { mode: "count", targetCount: 4 }));
  await sleep(10);
  const reopened = await openA(h);
  assert.equal(h.requests("keepalive.session.set")[1]?.params?.mode, "off");
  assert.equal(button(reopened, "关闭此会话").disabled, false);
});

test("Step 4 bounded auto-keepalive lease source renders distinctly in session popover", async t => {
  const h = harness(t, {
    handle(action, params) {
      if (action === "keepalive.session.get") {
        return session(String(params?.id || "A"), {
          mode: "count",
          targetCount: 2,
          effectiveLimit: 2,
          remainingCount: 1,
          usedCount: 1,
          leaseId: "lease_auto_1",
          leaseSource: "auto_bounded",
          untilAt: "2026-12-10T16:00:00Z",
          walletStatus: "disabled",
          allowWallet: false,
        });
      }
      return defaultValue(action, params);
    },
  });
  const dialog = await openA(h);
  assert.match(text(dialog), /租约来源/);
  assert.match(text(dialog), /受限自动保活/);
  assert.match(text(dialog), /lease_auto_1/);
});

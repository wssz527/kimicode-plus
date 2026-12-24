import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { installNativeRenderer } from "../src/host/index.js";
import { FakeDocument, FakeElement, FakeObserver } from "./helpers/fake-dom.js";

type Scenario = "ok" | "list403" | "moduleHang" | "list503" | "asset404" | "activate" | "render" | "pending" | "partial"
  | "cockpit" | "storage.get" | "window.getAlwaysOnTop" | "deferredClose"
  | "empty" | "missing" | "disabled" | "safe" | "lazy" | "lazyThrow" | "noToken" | "listHangs" | "delayed" | "tail" | "deferredDOM" | "lateFail";
const cockpitPath = new URL("../../../../plugins/cockpit/", import.meta.url);
const cockpitManifest = JSON.parse(readFileSync(new URL("plugin.json", cockpitPath), "utf8"));
const cockpitSource = readFileSync(new URL(cockpitManifest.entry.renderer, cockpitPath), "utf8");
const prefix = "/enhance/v1/plugins";
const moduleURL = (name: string) => JSON.stringify(new URL("../src/" + name + ".js", import.meta.url).href);
const source = [
  'export { createNativeHost } from ' + moduleURL("native"),
  'export { createPluginRuntime, shouldActivateOnStartup } from ' + moduleURL("plugin-runtime/runtime"),
  'export { createFaultBreaker } from ' + moduleURL("plugin-runtime/fault-breaker"),
  'export { entryPath as pluginEntryPath, loadModule as loadPluginModule } from ' + moduleURL("plugin-runtime/loader"),
  'export { createEntryMountManager } from ' + moduleURL("plugin-runtime/entries"),
  'export * from ' + moduleURL("plugin-runtime/contracts"),
  'import { evaluateDOMContracts as evaluate } from ' + moduleURL("plugin-runtime/contracts"),
  'export function evaluateDOMContracts(...args) { globalThis.__hudTest.scans++; return evaluate(...args); }',
  'export const createEventChannel = () => globalThis.__hudTest.channel',
  'export const mountSurface = () => ({ unmount() {} })',
].join(";\n");

// The real loader imports this module, and the runtime wraps its asynchronous
// render and cleanup in the same activation scope used by a detached plugin.
function renderer(scenario: Scenario, revision: number) {
  const prelude = scenario === "moduleHang" ? "await new Promise(resolve => { globalThis.__hudTest.finish = resolve; });" : "";
  return prelude + `
    export function activate(ctx) {
      const test = globalThis.__hudTest;
      const mode = ${JSON.stringify(scenario)};
      test.activations++;
      test.sessions = ctx.sessions;
      test.active = ctx.sessions.activeId();
      if (mode === "deferredClose") {
        ctx.onDispose(() => queueMicrotask(() => {
          ctx.window.close().then(() => { test.closeHandled = true; });
        }));
        return;
      }
      if (mode === "activate" || mode === "lazyThrow") throw new Error("synthetic activation failure");
      if (mode === "empty") return;
      const handle = ctx.rightPanel.mount({
        title: "Synthetic HUD",
        render(root) {
          test.renders++;
          const el = document.createElement("div");
          el.setAttribute("data-revision", "${revision}");
          el.textContent = "READY";
          const mount = () => { root.replaceChildren(el); return () => el.remove(); };
          if (mode === "render") { mount(); throw new Error("synthetic render failure"); }
          if (mode === "deferredDOM") { test.finish = mount; return; }
          if (mode === "partial") { mount(); return new Promise(() => {}); }
          if (mode === "pending" || mode === "delayed") {
            return new Promise(resolve => { test.finish = () => resolve(mount()); });
          }
          return mount();
        },
      });
      handle.open();
      if (mode === "tail" || mode === "lateFail") return new Promise((resolve, reject) => {
        test.finish = () => mode === "tail" ? resolve() : reject(new Error("synthetic late failure"));
      });
      return () => handle.dispose();
    }
    //# sourceURL=fixture-hud.js
  `;
}

function textOf(node?: FakeElement | null): string {
  return node ? [node.textContent, ...node.children.map(textOf)].join(" ") : "";
}

async function until(check: () => unknown, label: string, ms = 1500) {
  const until = Date.now() + ms;
  while (!check()) {
    if (Date.now() >= until) assert.fail("未发生预期事件 " + label);
    await delay(5);
  }
}

let sequence = 0;
async function fixture(t: TestContext, initial: Scenario = "ok", surface: "plugin" | "settings" | "host" = "plugin", hud = true) {
  const cockpit = ["cockpit", "storage.get", "window.getAlwaysOnTop"].includes(initial);
  const id = cockpit ? cockpitManifest.id : "test.hud";
  const globals = new Map<PropertyKey, PropertyDescriptor | undefined>();
  function replace(key: PropertyKey, value: unknown) {
    globals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  const liveTimers = new Set<ReturnType<typeof setTimeout>>();
  const startTimer = globalThis.setTimeout;
  const cancelTimer = globalThis.clearTimeout;
  const savedObservers = FakeObserver.live;
  FakeObserver.live = [];
  t.after(async () => {
    try {
      await win.__ekdNativeUI?.remove();
    } finally {
      for (const timer of liveTimers) cancelTimer(timer);
      FakeObserver.live = savedObservers;
      for (const [key, desc] of globals) {
        if (desc) Object.defineProperty(globalThis, key, desc);
        else Reflect.deleteProperty(globalThis, key);
      }
    }
  });
  // Advance only the real HUD deadline. The runtime's longer activation
  // deadline must still be pending when the user clicks retry.
  let expireHud: (() => void) | undefined;
  replace("setTimeout", (callback: (...args: unknown[]) => void, ms: number, ...args: unknown[]) => {
    const timer = startTimer(() => { liveTimers.delete(timer); callback(...args); }, ms);
    liveTimers.add(timer);
    if (cockpit && ms === 10000 && !expireHud) {
      expireHud = () => {
        assert.ok(liveTimers.delete(timer), "HUD deadline is still active");
        cancelTimer(timer);
        callback(...args);
      };
    }
    return timer;
  });
  replace("clearTimeout", (timer: ReturnType<typeof setTimeout>) => {
    liveTimers.delete(timer);
    cancelTimer(timer);
  });
  for (const key of ["ekdp.dom-observer.v1", "ekdp.sidebar-tidy.v1"]) replace(Symbol.for(key), undefined);
  replace("MutationObserver", FakeObserver);
  replace("Element", FakeElement);
  replace("getComputedStyle", (el: FakeElement) => ({ ...el.style, getPropertyValue: () => "" }));
  replace("createProviderEnhance", () => ({ install() {}, remove() {}, setEnabled() {} }));
  replace("Blob", class { constructor(public parts: string[]) {} });
  replace("URL", class extends URL {
    static override createObjectURL(blob: Blob) {
      const content = (blob as unknown as { parts: string[] }).parts.join("");
      return "data:text/javascript;base64," + Buffer.from(content).toString("base64") + "#" + ++sequence;
    }
    static override revokeObjectURL() {}
  });

  class ObservedElement extends FakeElement {
    override append(...children: FakeElement[]) {
      super.append(...children);
      for (const obs of FakeObserver.live) {
        if (obs.observed.some(o => o.target === this && o.options.childList)) {
          queueMicrotask(() => { if (!obs.disconnected) obs.emit([{ target: this, addedNodes: children }]); });
        }
      }
    }
  }
  class Document extends FakeDocument {
    visibilityState = "visible";
    createTextNode(text: string) {
      const node = this.createElement("span");
      node.textContent = text;
      return node;
    }
    override createElement(tag: string) {
      const node = new ObservedElement(tag);
      node.ownerDocument = this;
      return node;
    }
  }
  const doc = new Document();
  replace("document", doc);
  const stores = new Set<string>();
  const store = (name: string) => ({ activeSessionId: "s-main", config: {}, $subscribe() {
    stores.add(name);
    return () => stores.delete(name);
  } });
  const app = doc.createElement("div");
  app.id = "app";
  Object.assign(app, { __vue_app__: { config: { globalProperties: { $pinia: { _s: new Map([
    ["kimi.sessions", store("sessions")], ["kimi.config", store("config")],
  ]) } } } } });
  doc.body.append(app);
  type Listener = (data: any) => void;
  const listeners = new Map<string, Set<Listener>>();
  const channels = new Map<string, Set<Listener>>();
  const add = (map: Map<string, Set<Listener>>, key: string, fn: Listener) => {
    if (!map.has(key)) map.set(key, new Set());
    map.get(key)!.add(fn);
    return () => map.get(key)?.delete(fn);
  };
  const data = {
    mode: initial, revision: 1, scans: 0, active: "", activations: 0, renders: 0, lists: 0, assets: 0, closeHandled: false,
    sessions: null as null | { watch(id: string): Promise<unknown>; unwatch(id: string): Promise<unknown> },
    finish: null as null | (() => void),
    channel: {
      subscribe: (key: string, fn: Listener) => add(channels, key, fn),
      close: () => channels.clear(),
    },
  };
  replace("__hudTest", data);
  const actions: string[] = [];
  const requests: string[] = [];
  const storageWaiters: Array<() => void> = [];
  let storageGateOpen = false;
  const releaseStorage = () => {
    storageGateOpen = true;
    for (const resolve of storageWaiters.splice(0)) resolve();
  };
  const count = (action: string) => actions.filter(a => a === action).length;
  const emit = (key: string, detail: unknown = {}) => {
    for (const listener of [...channels.get(key) ?? []]) listener(detail);
  };
  const win = {
    innerWidth: 376, innerHeight: 132,
    __ekdNativeUI: undefined as undefined | { remove(): Promise<void>; plugins?: { stats(): { plugins: number } } },
    addEventListener: (name: string, fn: Listener) => add(listeners, name, fn),
    removeEventListener: (name: string, fn: Listener) => listeners.get(name)?.delete(fn),
    dispatchEvent(event: { type: string; detail: unknown }) {
      for (const fn of listeners.get(event.type) ?? []) fn(event);
    },
    async fetch(_url: string, init: { body: string; signal?: AbortSignal }) {
      const req = JSON.parse(init.body);
      const { action, payload } = req;
      actions.push(action);
      if (initial === "storage.get" && data.assets < 2 && !storageGateOpen && action === "core.fetch" && payload.path.endsWith("/storage.get")) {
        if (!data.finish) data.finish = releaseStorage;
        await new Promise<void>(resolve => { storageWaiters.push(resolve); });
      } else if (!data.finish && initial === "window.getAlwaysOnTop" && action === initial) {
        await new Promise<void>(resolve => { data.finish = resolve; });
      }
      let result: unknown = {};
      if (action === "window.getAlwaysOnTop") result = { pinned: true };
      if (action === "features.get") result = { multiSession: false };
      if (action === "session.watch") result = { watching: true };
      if (action === "core.fetch") {
        const path = payload.path as string;
        requests.push(path);
        const { mode, revision } = data;
        const descriptor = {
          id, enabled: mode !== "disabled", version: "1.0." + revision, updatedAt: "2026-01-01", revision,
          entry: { renderer: "renderer.js" }, apiVersion: 2, capabilities: ["ui:right-panel", "sessions:read"],
          activationEvents: mode.startsWith("lazy") ? ["onSlot:right-panel"] : [],
          ...(cockpit ? cockpitManifest : {}),
        };
        let status = 200;
        let body: unknown = { value: { recorded: true } };
        if (path === prefix) {
          data.lists++;
          if (mode === "listHangs") await new Promise((_, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason)));
          if (mode === "list403") status = 403;
          if (mode === "list503") status = 503;
          body = { items: mode === "missing" ? [] : [descriptor], safeMode: mode === "safe" };
        } else if (path === prefix + "/" + id + "/token") {
          body = mode === "noToken" ? {} : { token: "fixture" };
        } else if (path.startsWith(prefix + "/" + id + "/assets/renderer.js?")) {
          data.assets++;
          if (mode === "asset404") status = 404;
          body = { ...descriptor, source: cockpit ? cockpitSource : renderer(mode, revision) };
        } else if (path.endsWith("/events.poll")) {
          await delay(20);
          body = { value: { events: [], next: 0 } };
        } else if (path.endsWith("/sessions.list")) {
          body = { value: { items: [] } };
        } else if (path.endsWith("/storage.get")) {
          body = { value: { found: false } };
        }
        if (status >= 400) body = { error: { code: "TEST_FAILURE", message: "synthetic" } };
        result = { status, bodyBase64: Buffer.from(JSON.stringify(body)).toString("base64") };
      }
      return { ok: true, status: 200, json: async () => ({ protocol: 1, id: req.id, result }) };
    },
  };
  replace("window", win);
  if (cockpit) {
    for (const name of ["addEventListener", "removeEventListener", "dispatchEvent"] as const) replace(name, win[name]);
  }
  const status = () => doc.querySelector("[data-ekdp-hud-status]");
  const retry = () => doc.querySelector("[data-ekdp-hud-retry]");
  const close = () => doc.querySelector("[data-ekdp-hud-close]");
  const root = () => doc.querySelector("[data-ekdp-hud]");
  const ready = () => root()?.querySelector(cockpit ? ".ekdp-ck-hud-bar" : '[data-revision="' + data.revision + '"]')
    && win.__ekdNativeUI?.plugins?.stats().plugins === 1 && !status();
  const remove = async () => {
    await win.__ekdNativeUI?.remove();
    await delay(0);
    assert.equal(status(), null);
    assert.equal(root(), null);
    assert.equal(FakeObserver.live.length, 0);
    assert.equal(stores.size, 0);
    assert.equal(channels.size, 0);
    assert.deepEqual([...listeners].filter(([, set]) => set.size).map(([name]) => name), []);
    assert.equal(liveTimers.size, 0, "timers left after removal");
  };
  const result = await installNativeRenderer({
    moduleSource: source, surface, hud, popout: surface === "plugin", pluginId: id,
    sourceSessionId: surface === "plugin" ? "s-source" : undefined,
    theme: "dark", activationTimeoutMs: cockpit ? 15000 : 130, endpoint: "http://bridge.test", bridgeKey: "fixture",
    nativeFeatures: cockpit ? ["hud.compact"] : [],
  });
  assert.equal(result.status, "installed");
  return { doc, data, win, stores, channels, listeners, count, requests, emit, status, root, retry, close, ready, remove, liveTimers,
    expireHud: () => { assert.ok(expireHud); expireHud(); } };
}

test("native HUD keeps source, theme, explicit SDK watches and revision changes without automatic watches or scans", async t => {
  const fx = await fixture(t);
  assert.equal(fx.doc.listenerCount("click"), 0);
  assert.equal(fx.doc.listenerCount("scroll"), 0);
  assert.equal(fx.stores.size, 0);
  assert.equal(fx.listeners.has("ekd:config-saved"), false);
  assert.equal(fx.channels.has("schedule"), false);
  assert.equal(fx.channels.has("accounts"), false);
  assert.ok(fx.channels.has("features") && fx.channels.has("plugins"));
  await until(fx.ready, "首挂");
  assert.equal(fx.data.active, "s-source");
  assert.equal(fx.count("session.watch"), 0);
  assert.equal(fx.doc.documentElement.dataset.colorScheme, "dark");
  fx.win.dispatchEvent({ type: "ekd:theme-change", detail: { theme: "light" } });
  assert.equal(fx.doc.documentElement.dataset.colorScheme, "light");
  for (const multiSession of [true, false, true]) {
    const before = fx.data.lists;
    fx.emit("features", { multiSession });
    await until(() => fx.data.lists > before, "功能触发插件同步");
  }
  assert.equal(fx.data.activations, 1);
  await fx.data.sessions!.watch("s-explicit");
  await fx.data.sessions!.unwatch("s-explicit");
  assert.equal(fx.requests.filter(p => p.endsWith("/plugin-runtime/sessions.watch")).length, 1);
  assert.equal(fx.requests.filter(p => p.endsWith("/plugin-runtime/sessions.unwatch")).length, 1);
  fx.data.revision++;
  fx.emit("plugins");
  await until(fx.ready, "热更");
  assert.equal(fx.data.renders, 2);
  assert.equal(fx.root()!.children.length, 1);
  assert.equal(fx.count("session.watch"), 0);
  assert.equal(fx.data.scans, 0);
  assert.equal(FakeObserver.live.length, 0);
  fx.data.mode = "disabled";
  fx.emit("plugins");
  await until(() => textOf(fx.status()).includes("停用"), "停用提示");
  assert.equal(fx.root()!.children.length, 0);
  assert.equal(fx.retry(), null);
  fx.data.mode = "ok";
  fx.emit("plugins");
  await until(fx.ready, "重新启用");
  fx.data.mode = "safe";
  fx.emit("plugins");
  await until(() => textOf(fx.status()).includes("安全模式"), "安全模式提示");
  assert.equal(fx.root()!.children.length, 0);
  await fx.remove();
  assert.equal(fx.count("session.unwatch"), 0);
});

for (const mode of ["list403", "asset404", "moduleHang", "noToken", "activate", "render", "pending", "partial", "empty", "lazyThrow"] as const) {
  test("HUD reports " + mode + " and a real retry replaces the failed attempt", async t => {
    const fx = await fixture(t, mode);
    await until(fx.retry, "重试按钮 " + mode);
    const retry = fx.retry()!;
    const close = fx.close()!;
    const previous = fx.data.finish;
    if (mode === "moduleHang") assert.ok(previous);
    assert.match(textOf(retry), /重试/);
    assert.match(textOf(close), /关闭/);
    assert.equal(fx.status()!.parentElement, fx.doc.body);
    assert.ok(fx.status()!.hasAttribute("data-ekdp-managed"));
    if (mode === "pending" || mode === "render" || mode === "partial") assert.equal(fx.data.renders, 1);
    if (mode === "asset404") assert.equal(fx.data.assets, 1);
    if (mode === "activate" || mode === "lazyThrow") assert.equal(fx.data.activations, 1);
    fx.data.mode = "ok";
    if (mode === "pending") fx.data.revision = 2;
    retry.click();
    await until(fx.ready, "重试后实际挂载");
    assert.equal(fx.data.lists, 2);
    assert.equal(retry.listenerCount(), 0);
    assert.equal(close.listenerCount(), 0);
    previous?.();
    await delay(5);
    assert.ok(fx.ready(), "late render must not touch the new root");
    assert.equal(FakeObserver.live.length, 0);
    assert.equal(fx.liveTimers.size, 0);
    await fx.remove();
  });
}

test("an activated plugin without a panel can be retried even on the same revision", async t => {
  const fx = await fixture(t, "empty");
  await until(fx.retry, "未挂载提示");
  fx.data.mode = "ok";
  fx.retry()!.click();
  await until(fx.ready, "重载未变更的修订");
  assert.equal(fx.data.activations, 2);
  assert.equal(fx.data.assets, 2);
  await fx.remove();
});

for (const mode of ["safe", "disabled", "missing"] as const) {
  test("HUD gives an actionable close-only message for " + mode, async t => {
    const fx = await fixture(t, mode);
    await until(() => /安全模式|停用|未安装/.test(textOf(fx.status())), "停用或安全模式");
    assert.equal(fx.retry(), null);
    assert.equal(fx.data.assets, 0);
    const close = fx.close()!;
    close.click();
    assert.equal(fx.count("window.close"), 1);
    await fx.remove();
    assert.equal(close.listenerCount(), 0);
  });
}

test("HUD tracks delayed content and lazy right-panel activation", async t => {
  const fx = await fixture(t, "delayed");
  await until(() => fx.data.finish, "进入异步渲染");
  assert.match(textOf(fx.status()), /加载/);
  fx.data.finish!();
  await until(fx.ready, "异步渲染");
  fx.data.mode = "lazy";
  fx.data.revision++;
  fx.emit("plugins");
  await until(fx.ready, "可见插槽懒激活");
  assert.equal(fx.data.renders, 2);
  await fx.remove();
});

for (const tail of ["storage.get"] as const) {
  test("Cockpit HUD retries without closing the shared window during " + tail, async t => {
    const fx = await fixture(t, tail);
    await until(() => fx.data.finish && fx.root()?.querySelector(".ekdp-ck-hud-bar"), "首个面板已绘制，等待 " + tail);
    const oldRoot = fx.root();
    fx.expireHud();
    assert.ok(fx.retry());
    assert.equal(fx.count("window.close"), 0);
    fx.retry()!.click();
    assert.equal(fx.count("window.close"), 0, "synchronous cancellation closed the window");
    await until(fx.ready, "新 Cockpit 实例完整挂载");
    assert.notEqual(fx.root(), oldRoot);
    assert.equal(fx.data.lists, 2);
    assert.equal(fx.data.assets, 2);
    assert.equal(fx.count("window.close"), 0);
    fx.data.finish!();
    await delay(30);
    assert.ok(fx.ready());
    assert.equal(fx.doc.querySelectorAll(".ekdp-ck-hud-bar").length, 1);
    assert.equal(fx.count("window.close"), 0, "late response closed the new window");
    assert.equal(fx.count("plugin.hud.close"), 0);
    assert.equal(fx.count("session.watch"), 0);
    await fx.remove();
    assert.equal(fx.count("window.close"), 1, "the new instance can still close on disposal");
  });
}

test("Cockpit HUD mounts without waiting for slow window.getAlwaysOnTop or showing a blocking overlay", async t => {
  const fx = await fixture(t, "window.getAlwaysOnTop");
  await until(() => fx.data.finish && fx.root()?.querySelector(".ekdp-ck-hud-bar"), "慢置顶时首个面板已绘制");
  await until(fx.ready, "慢置顶不阻塞 Cockpit 激活进入 ready");
  assert.equal(fx.status(), null);
  assert.equal(fx.retry(), null);
  assert.equal(fx.count("window.close"), 0);
  fx.data.finish!();
  await delay(30);
  assert.ok(fx.ready());
  assert.equal(fx.status(), null);
  assert.equal(fx.count("window.close"), 0);
  assert.equal(fx.count("session.watch"), 0);
  await fx.remove();
  assert.equal(fx.count("window.close"), 1);
});

for (const action of ["remove", "disabled", "safe"] as const) {
  test("Cockpit HUD preserves normal close on " + action, async t => {
    const fx = await fixture(t, "cockpit");
    await until(fx.ready, "Cockpit 首挂");
    assert.equal(fx.count("window.close"), 0);
    if (action !== "remove") {
      fx.data.mode = action;
      fx.emit("plugins");
      await until(() => /安全模式|停用/.test(textOf(fx.status())), "请求关闭已停用的小窗");
      assert.equal(fx.count("window.close"), 1);
    }
    await fx.remove();
    assert.equal(fx.count("window.close"), 1);
  });
}

test("Cockpit HUD user close is delivered immediately even in the retry turn", async t => {
  const fx = await fixture(t, "storage.get");
  await until(() => fx.data.finish && fx.root()?.querySelector(".ekdp-ck-hud-bar"), "等待 Cockpit 偏好");
  fx.expireHud();
  fx.retry()!.click();
  assert.equal(fx.count("window.close"), 0);
  fx.close()!.click();
  assert.equal(fx.count("window.close"), 1);
  fx.data.finish!();
  await until(fx.ready, "假桥保留窗口后再次挂载");
  await fx.remove();
});

test("HUD retry resolves the old plugin's queued close without an RPC", async t => {
  const fx = await fixture(t, "deferredClose");
  await until(fx.retry, "已激活但没有面板");
  fx.data.mode = "ok";
  fx.retry()!.click();
  await until(fx.ready, "替换挂载完成");
  assert.equal(fx.data.closeHandled, true);
  assert.equal(fx.count("window.close"), 0);
  await fx.remove();
});

test("HUD manual retry cancels pending 503 backoff after successful mount", async t => {
  const fx = await fixture(t, "list503");
  await until(fx.retry, "503 后显示重试");
  assert.equal(fx.data.lists, 1);
  fx.data.mode = "ok";
  fx.retry()!.click();
  await until(fx.ready, "手动恢复");
  assert.equal(fx.data.lists, 2);
  await delay(620);
  assert.equal(fx.data.lists, 2);
  assert.equal(fx.data.renders, 1);
  assert.equal(fx.data.assets, 1);
  await fx.remove();
});

test("HUD preserves automatic retry after transient service failures", async t => {
  const fx = await fixture(t, "list503");
  await until(() => fx.data.lists === 1, "第一次列表请求");
  fx.data.mode = "ok";
  await until(fx.ready, "退避后自动加载");
  assert.equal(fx.data.lists, 2);
  await fx.remove();
});

for (const mode of ["pending", "moduleHang", "listHangs", "list503"] as const) {
  test("HUD teardown releases in-flight work and timers during " + mode, async t => {
    const fx = await fixture(t, mode);
    await until(() => mode === "pending" || mode === "moduleHang" ? fx.data.finish : fx.data.lists, "等待挂载或列表");
    await fx.remove();
    fx.data.finish?.();
    await delay(5);
    assert.equal(fx.doc.body.children.length, 0);
    assert.equal(fx.data.lists, 1);
  });
}

test("settings keeps one click handler and one scroll handler", async t => {
  const fx = await fixture(t, "ok", "settings");
  assert.equal(fx.doc.listenerCount("click"), 1);
  assert.equal(fx.doc.listenerCount("scroll"), 1);
  assert.equal(fx.count("features.get"), 0);
  await fx.remove();
  assert.equal(fx.doc.listenerCount("click"), 0);
  assert.equal(fx.doc.listenerCount("scroll"), 0);
});

for (const surface of ["host", "plugin"] as const) {
  test(surface + " without native HUD retains official listeners, scans and paired active watches", async t => {
    const fx = await fixture(t, "ok", surface, false);
    await until(() => fx.count("session.watch") > 0 && fx.data.scans, "常规界面扫描和活动流");
    assert.equal(fx.doc.listenerCount("click"), 3);
    assert.equal(fx.doc.listenerCount("scroll"), 1);
    assert.ok(fx.channels.has("schedule") && fx.channels.has("accounts"));
    if (surface === "host") {
      assert.equal(fx.stores.size, 2);
      assert.ok(fx.channels.has("session:s-main"));
    }
    assert.ok(FakeObserver.live.some(o => o.observed.some(item => item.target === fx.doc.body)));
    const watches = fx.count("session.watch");
    await fx.remove();
    assert.equal(fx.count("session.unwatch"), watches);
    assert.equal(fx.doc.listenerCount("click"), 0);
  });
}

test("HUD reveals the first rendered panel before the plugin finishes loading preferences", async t => {
  const fx = await fixture(t, "tail");
  await until(() => fx.data.finish, "插件等待偏好");
  assert.equal(fx.root()!.children.length, 1);
  assert.equal(fx.status(), null);
  fx.data.finish!();
  await until(fx.ready, "尾部完成");
  await fx.remove();
});

test("HUD reopens the failure controls if the activation tail rejects", async t => {
  const fx = await fixture(t, "lateFail");
  await until(() => fx.data.finish, "尾部等待");
  fx.data.finish!();
  await until(fx.retry, "尾部失败可重试");
  fx.data.mode = "ok";
  fx.retry()!.click();
  await until(fx.ready, "尾部失败后重启");
  await fx.remove();
});

test("only actual panel content completes a deferred mount, and removal disconnects the observer", async t => {
  const fx = await fixture(t, "deferredDOM");
  await until(() => fx.data.finish && FakeObserver.live.length, "等待首个子节点");
  assert.equal(fx.status()!.parentElement, fx.doc.body);
  assert.equal(FakeObserver.live.length, 1);
  fx.data.finish!();
  await until(fx.ready, "渲染后提示清除");
  assert.equal(FakeObserver.live.length, 0);
  fx.data.revision++;
  fx.emit("plugins");
  await until(() => fx.data.activations === 2 && FakeObserver.live.length, "换版等待中");
  await fx.remove();
});

test("an old render finishing after hot replacement cannot clear the new revision", async t => {
  const fx = await fixture(t, "pending");
  await until(() => fx.data.finish, "旧版挂载");
  const stale = fx.data.finish!;
  fx.data.revision++;
  fx.data.mode = "ok";
  fx.emit("plugins");
  await until(fx.ready, "当前修订首挂");
  stale();
  await delay(5);
  assert.ok(fx.ready(), "stale render replaced the new HUD");
  await fx.remove();
});

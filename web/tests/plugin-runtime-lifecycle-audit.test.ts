import assert from "node:assert/strict";
import { test } from "node:test";
import type { PluginContext } from "../src/plugin-runtime/context.js";
import { createPluginRuntime, DARK_THEME_TOKENS } from "../src/plugin-runtime/runtime.js";
import { mountSandboxFrame } from "../src/plugin-runtime/sandbox.js";
import { FakeDocument } from "./helpers/fake-dom.js";

const wait = (ms = 10) => new Promise<void>(resolve => setTimeout(resolve, ms));

async function until(check: () => boolean, attempts = 100): Promise<void> {
  for (let i = 0; i < attempts; i += 1) {
    if (check()) return;
    await Promise.resolve();
  }
  assert.fail("condition did not settle");
}

test("deactivate aborts old bridge work and blocks ordinary calls while allowing teardown RPCs", async t => {
  const cleanupCalls: string[] = [];
  let readSignal: AbortSignal | undefined;
  const runtime = createPluginRuntime({
    slots: {},
    request: async (path, _body, options) => {
      if (path.endsWith("/storage.get")) {
        readSignal = options?.signal;
        return new Promise((_, reject) => {
          options?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
        });
      }
      if (path.endsWith("/commands.unregister")) {
        cleanupCalls.push(path);
        return { value: { removed: true } };
      }
      return { value: {} };
    },
  });
  t.after(() => runtime.dispose());
  let captured!: PluginContext;
  await runtime.activate({ activate(context) { captured = context; } }, {
    id: "audit.lifecycle", version: "1.0.0", granted: ["storage", "commands"], token: "t",
  });
  let teardown!: Promise<boolean>;
  let duringCleanup!: Promise<string>;
  captured.onDispose(() => {
    teardown = captured.commands!.unregister("open");
    duringCleanup = captured.storage!.get("during-teardown").then(() => "unexpected", error => error.code);
  });
  const oldRead = captured.storage!.get("old");
  await until(() => Boolean(readSignal));
  assert.doesNotThrow(() => runtime.deactivate("audit.lifecycle"));
  assert.equal(readSignal?.aborted, true);
  await assert.rejects(oldRead, { code: "PLUGIN_DISABLED" });
  assert.deepEqual(cleanupCalls, ["/plugin-runtime/commands.unregister"]);
  assert.equal(await teardown, true);
  assert.equal(await duringCleanup, "PLUGIN_DISABLED");
  assert.equal(runtime.get("audit.lifecycle"), null);
});

test("deactivation during onActivated rejects the activation and cannot resurrect it", async t => {
  let entered = false;
  let release!: () => void;
  const hook = new Promise<void>(resolve => { release = resolve; });
  const runtime = createPluginRuntime({
    slots: {},
    request: async () => ({ value: {} }),
    onActivated: () => { entered = true; return hook; },
  });
  t.after(() => runtime.dispose());
  const activation = runtime.activate({ activate() {} }, {
    id: "audit.activation", version: "1.0.0", granted: [], token: "t",
  });
  await until(() => entered);
  runtime.deactivate("audit.activation");
  await assert.rejects(activation, { code: "PLUGIN_DISABLED" });
  release();
  await wait();
  assert.equal(runtime.get("audit.activation"), null);
});

test("cancelled lazy command registration is removed later without deleting a newer generation", async t => {
  const pending: Array<{ token: string; resolve: () => void }> = [];
  const unregistered: Array<[string, string, string | undefined]> = [];
  const runtime = createPluginRuntime({
    slots: {},
    request: async () => ({ value: {} }),
    commandHost: {
      register: (_pluginId, _name, token = "") => new Promise<void>(resolve => pending.push({ token, resolve })),
      unregister: async (pluginId, name, token) => { unregistered.push([pluginId, name, token]); },
      invoke: async () => null,
    },
  });
  t.after(() => runtime.dispose());
  const register = (token: string) => runtime.registerLazy({
    id: "audit.lazy", version: "1.0.0", granted: ["commands"], token,
    contributes: { commands: [{ id: "open", title: "Open" }] },
    activationEvents: ["onCommand:open"],
    load: async () => ({ module: { activate() {} } }),
  });
  const first = register("t1");
  await until(() => pending.length === 1);
  first.dispose();
  const second = register("t2");
  await until(() => pending.length === 2);
  pending[0]!.resolve();
  await wait();
  assert.deepEqual(unregistered, []);
  assert.ok(runtime.listCommands().some(item => item.ownerId === "audit.lazy" && item.command === "open"));
  second.dispose();
  pending[1]!.resolve();
  await wait();
  assert.deepEqual(unregistered, [["audit.lazy", "open", "t2"]]);
});

test("ctx.assets rejects invalid MIME types and ignores a result that arrives after deactivation", async t => {
  let resolveRead!: (value: { source: string; encoding?: "utf8" }) => void;
  let readSignal: AbortSignal | undefined;
  const runtime = createPluginRuntime({
    slots: {},
    request: async () => ({ value: {} }),
    readAsset: async (_id, _path, options) => {
      readSignal = options?.signal;
      return new Promise(resolve => { resolveRead = resolve; });
    },
  });
  t.after(() => runtime.dispose());
  let assets!: NonNullable<PluginContext["assets"]>;
  await runtime.activate({ activate(context) { assets = context.assets!; } }, {
    id: "audit.assets", version: "1.0.0", granted: ["storage"], token: "t",
  });
  await assert.rejects(() => assets.readDataURL("assets/a.txt", "text/plain; charset=utf-8"), {
    code: "PLUGIN_ASSET_INVALID_MIME",
  });
  await assert.rejects(() => assets.readDataURL("assets/a.txt", "text/plain,image/svg+xml"), {
    code: "PLUGIN_ASSET_INVALID_MIME",
  });
  const pending = assets.readText("assets/a.txt");
  await until(() => Boolean(readSignal));
  runtime.deactivate("audit.assets");
  assert.equal(readSignal?.aborted, true);
  resolveRead({ source: "stale" });
  await assert.rejects(pending, { code: "PLUGIN_DISABLED" });
});

test("sandbox exposes ctx.assets through its bound context and aborts outstanding reads on dispose", async t => {
  const doc = new FakeDocument();
  const parentWindow = {
    listeners: new Set<(event: MessageEvent) => void>(),
    posted: [] as Array<{ data: unknown; transfer: readonly unknown[] }>,
    addEventListener(type: string, listener: (event: MessageEvent) => void) { if (type === "message") this.listeners.add(listener); },
    removeEventListener(type: string, listener: (event: MessageEvent) => void) { if (type === "message") this.listeners.delete(listener); },
    dispatch(event: MessageEvent) { for (const listener of [...this.listeners]) listener(event); },
    postMessage(data: unknown, _origin: string, transfer: readonly unknown[] = []) { this.posted.push({ data, transfer }); },
  };
  const framePosted: Array<{ data: unknown; transfer: readonly unknown[] }> = [];
  let frameWindow: {
    posted: Array<{ data: unknown; transfer: readonly unknown[] }>;
    postMessage(data: unknown, origin?: string, transfer?: readonly unknown[]): void;
  } | null = null;
  const originalCreate = doc.createElement.bind(doc);
  doc.createElement = (tag: string) => {
    const element = originalCreate(tag);
    if (tag === "iframe") {
      frameWindow = {
        posted: framePosted,
        postMessage(data: unknown, _origin?: string, transfer: readonly unknown[] = []) {
          this.posted.push({ data, transfer });
        },
      };
      Object.defineProperty(element, "contentWindow", { configurable: true, value: frameWindow });
    }
    return element;
  };
  (doc as unknown as { defaultView: unknown }).defaultView = parentWindow;
  const outbound: unknown[] = [];
  const port1 = {
    onmessage: null as ((event: MessageEvent) => void) | null,
    start() {},
    close() {},
    postMessage(message: unknown) { outbound.push(message); },
  };
  const port2 = { start() {}, close() {}, postMessage() {} };
  const assetSignals: AbortSignal[] = [];
  const context = {
    plugin: { id: "audit.sandbox", version: "1.0.0", dataVersion: 2, surface: "host" },
    host: { version: "1", features: [] },
    activeSessionId: () => "",
    events: { on: () => ({ dispose() {} }) },
    log() {},
    assets: {
      readText: async (path: string, options?: { signal?: AbortSignal }) => {
        if (options?.signal) assetSignals.push(options.signal);
        return `sandbox:${path}`;
      },
      readDataURL: async (path: string, mime: string, options?: { signal?: AbortSignal }) => {
        if (options?.signal) assetSignals.push(options.signal);
        return `data:${mime};base64,${Buffer.from(path).toString("base64")}`;
      },
    },
  } as unknown as PluginContext;
  const container = doc.createElement("div");
  doc.body.append(container);
  const handle = mountSandboxFrame({
    container: container as unknown as HTMLElement,
    frameSource: "export function mount() {}",
    plugin: context.plugin,
    slot: "main-area",
    granted: ["storage"],
    theme: { scheme: "dark", tokens: { ...DARK_THEME_TOKENS } },
    context,
    document: doc as unknown as Document,
    window: parentWindow as unknown as Window,
    createMessageChannel: () => ({ port1, port2 } as unknown as MessageChannel),
  });
  handle.ready.catch(() => {});
  t.after(() => handle.dispose());
  const srcdoc = (handle.iframe as unknown as { srcdoc: string }).srcdoc;
  const nonce = /var HANDSHAKE_NONCE = "([^"]+)";/.exec(srcdoc)?.[1];
  assert.ok(nonce, "sandbox srcdoc must contain the handshake nonce");
  parentWindow.dispatch({
    type: "message",
    data: { type: "ekdp:boot", nonce },
    source: frameWindow,
  } as unknown as MessageEvent);
  const init = framePosted.find(item => (item.data as { type?: string }).type === "ekdp:init");
  assert.ok(init, "boot must send ekdp:init");
  assert.equal((init!.data as { assets?: boolean }).assets, true);
  assert.equal(init!.transfer[0], port2);
  port1.onmessage?.({
    data: { type: "ekdp:rpc", callId: "a1", method: "assets.readText", params: { path: "assets/a.txt", pluginId: "other" } },
  } as unknown as MessageEvent);
  await until(() => outbound.some(item => (item as { callId?: string }).callId === "a1"));
  const result = outbound.find(item => (item as { callId?: string }).callId === "a1") as { ok: boolean; value: string };
  assert.equal(result.ok, true);
  assert.equal(result.value, "sandbox:assets/a.txt");
  const signal = assetSignals[0];
  assert.ok(signal);
  handle.dispose();
  assert.equal(signal.aborted, true);
});

test("host floating container survives plugin unmount and runtime disposal", async t => {
  const doc = new FakeDocument();
  const hostLayer = doc.createElement("div");
  hostLayer.id = "host-floating";
  doc.body.append(hostLayer);
  const runtime = createPluginRuntime({
    document: doc as unknown as Document,
    slots: { floating: () => hostLayer as unknown as HTMLElement },
    request: async () => ({ value: {} }),
  });
  t.after(() => runtime.dispose());
  await runtime.activate({ activate(context) { context.ui.mount("floating", () => {}); } }, {
    id: "audit.floating", version: "1.0.0", granted: ["ui:floating"], token: "t",
  });
  runtime.deactivate("audit.floating");
  assert.equal(hostLayer.parentElement, doc.body);
  runtime.dispose();
  assert.equal(hostLayer.parentElement, doc.body);
});

test("disposing registered UI handles twice and then unloading calls each host release once", async t => {
  let entryReleases = 0;
  let navReleases = 0;
  let mainReleases = 0;
  let panelReleases = 0;
  const runtime = createPluginRuntime({
    slots: {},
    request: async () => ({ value: {} }),
    entryHost: { register: () => ({ dispose() { entryReleases += 1; } }) },
    sidebarNavHost: { register: () => ({ dispose() { navReleases += 1; } }) },
    mainAreaHost: {
      mount: () => ({ setWidth() {}, width: () => 100, dispose() { mainReleases += 1; } }),
    },
    rightPanelHost: {
      mount: () => ({ open() {}, close() {}, open_: false, dispose() { panelReleases += 1; } }),
    },
  });
  t.after(() => runtime.dispose());
  await runtime.activate({
    activate(context) {
      const entry = context.entry!.add({ id: "entry", title: "Entry", open() {} });
      const nav = context.sidebarNav!.add({ id: "nav", title: "Nav", open() {} });
      const main = context.mainArea!.mount({ render() {} });
      const panel = context.rightPanel!.mount({ title: "Panel", render() {} });
      entry.dispose();
      entry.dispose();
      nav.dispose();
      nav.dispose();
      main.dispose();
      main.dispose();
      panel.dispose();
      panel.dispose();
      assert.equal(main.width(), 0);
    },
  }, {
    id: "audit.handles", version: "1.0.0",
    granted: ["ui:entry", "ui:sidebar-nav", "ui:main-area", "ui:right-panel"], token: "t",
  });
  runtime.deactivate("audit.handles");
  assert.deepEqual([entryReleases, navReleases, mainReleases, panelReleases], [1, 1, 1, 1]);
});

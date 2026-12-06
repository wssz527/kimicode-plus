import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import {
  actionAllowed,
  createBridge,
} from "../src/plugin-runtime/bridge.js";
import type { BridgeCallOptions } from "../src/plugin-sdk/index.js";
import {
  PluginError,
  type Disposable,
  type PluginContext,
  type PluginTheme,
  type RightPanelDefinition,
  type RightPanelHandle,
  type RuntimeRequest,
} from "../src/plugin-runtime/context.js";
import { createFaultBreaker } from "../src/plugin-runtime/fault-breaker.js";
import {
  createPluginRuntime,
  createSandboxPluginModule,
  DARK_THEME_TOKENS,
  LIGHT_THEME_TOKENS,
} from "../src/plugin-runtime/runtime.js";
import {
  buildSandboxSrcdoc,
  mountSandboxFrame,
  SANDBOX_ATTR,
  SANDBOX_CSP,
} from "../src/plugin-runtime/sandbox.js";
import { createBridgeTransport } from "../src/host/bridge-client.js";
import { createPluginHost } from "../src/host/plugin-host.js";
import type { HostBundleModule, PluginDescriptor, RendererState } from "../src/host/types.js";
import { FakeDocument, FakeElement } from "./helpers/fake-dom.js";

function makeDarkTheme(): PluginTheme {
  return { scheme: "dark", tokens: { ...DARK_THEME_TOKENS } };
}

function makeLightTheme(): PluginTheme {
  return { scheme: "light", tokens: { ...LIGHT_THEME_TOKENS } };
}

function waitTick(ms = 20): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

interface FakeWindowEvent {
  type: string;
  data?: unknown;
  source?: unknown;
  ports?: readonly MessagePort[];
  error?: unknown;
  message?: string;
  reason?: unknown;
}

class FakeWindow {
  private listeners = new Map<string, Set<(event: FakeWindowEvent) => void>>();
  parent: FakeWindow | null = null;
  postedMessages: Array<{ data: unknown; targetOrigin: string; transfer: readonly unknown[] }> = [];

  addEventListener(type: string, listener: (event: FakeWindowEvent) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: (event: FakeWindowEvent) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }

  dispatch(event: FakeWindowEvent): void {
    for (const listener of [...(this.listeners.get(event.type) ?? [])]) {
      listener(event);
    }
  }

  postMessage(data: unknown, targetOrigin = "*", transfer: readonly unknown[] = []): void {
    this.postedMessages.push({ data, targetOrigin, transfer });
    const ports = transfer.filter(
      (item): item is MessagePort => Boolean(item && typeof (item as MessagePort).postMessage === "function"),
    );
    queueMicrotask(() => {
      this.dispatch({
        type: "message",
        data,
        source: this.parent,
        ports,
      });
    });
  }
}

interface SimulatedIframeEnv {
  parentWindow: FakeWindow;
  frameWindow: FakeWindow;
  frameDoc: {
    documentElement: {
      dataset: Record<string, string>;
      style: {
        colorScheme: string;
        props: Map<string, string>;
        setProperty(name: string, value: string): void;
        getPropertyValue(name: string): string;
      };
    };
    body: FakeElement;
    getElementById(id: string): FakeElement | null;
    createElement(tag: string): FakeElement;
  };
  rootEl: FakeElement;
  runSrcdoc(srcdoc: string): void;
}

function createSimulatedIframeEnv(parentWindow: FakeWindow): SimulatedIframeEnv {
  const frameWindow = new FakeWindow();
  frameWindow.parent = parentWindow;

  const originalParentPost = parentWindow.postMessage.bind(parentWindow);
  const frameParentProxy = {
    postMessage(data: unknown, targetOrigin = "*", transfer: readonly unknown[] = []) {
      parentWindow.postedMessages.push({ data, targetOrigin, transfer });
      queueMicrotask(() => {
        parentWindow.dispatch({
          type: "message",
          data,
          source: frameWindow,
          ports: transfer as readonly MessagePort[],
        });
      });
    },
  };
  void originalParentPost;

  const innerDoc = new FakeDocument();
  const rootEl = innerDoc.createElement("div");
  rootEl.id = "ekdp-sandbox-root";
  innerDoc.body.append(rootEl);

  const props = new Map<string, string>();
  const frameDoc = {
    documentElement: {
      dataset: {} as Record<string, string>,
      style: {
        colorScheme: "",
        props,
        setProperty(name: string, value: string) {
          props.set(name, value);
        },
        getPropertyValue(name: string) {
          return props.get(name) ?? "";
        },
      },
    },
    body: innerDoc.body,
    getElementById(id: string) {
      return id === "ekdp-sandbox-root" ? rootEl : null;
    },
    createElement(tag: string) {
      return innerDoc.createElement(tag);
    },
  };

  function extractInlineScripts(srcdoc: string): string[] {
    const scripts: string[] = [];
    const regex = /<script(?:\s+type="module")?>([\s\S]*?)<\/script>/gi;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(srcdoc)) !== null) {
      scripts.push(match[1]!);
    }
    return scripts;
  }

  function runSrcdoc(srcdoc: string): void {
    const scripts = extractInlineScripts(srcdoc);
    assert.equal(scripts.length, 2, "srcdoc must contain exactly 2 inline scripts (bootstrap + module)");

    const sandboxSetTimeout = (fn: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) =>
      setTimeout(() => {
        try {
          fn(...args);
        } catch (error) {
          frameWindow.dispatch({
            type: "error",
            error,
            message: error instanceof Error ? error.message : String(error),
          });
        }
      }, delay);

    const sandboxGlobals: Record<string, unknown> = {
      document: frameDoc,
      console,
      setTimeout: sandboxSetTimeout,
      clearTimeout,
      Promise,
      Map,
      Set,
      Error,
      Object,
      Array,
      String,
      Number,
      Boolean,
      JSON,
      Date,
      RegExp,
      Math,
      queueMicrotask,
    };

    const windowObj = Object.assign(frameWindow, {
      parent: frameParentProxy,
      document: frameDoc,
    });
    sandboxGlobals.window = windowObj;
    sandboxGlobals.self = windowObj;
    sandboxGlobals.globalThis = sandboxGlobals;

    const vmContext = vm.createContext(sandboxGlobals);
    vm.runInContext(scripts[0]!, vmContext, { filename: "sandbox-bootstrap.js" });
    try {
      vm.runInContext(scripts[1]!, vmContext, { filename: "sandbox-plugin-module.js" });
    } catch (error) {
      frameWindow.dispatch({
        type: "error",
        error,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return { parentWindow, frameWindow, frameDoc, rootEl, runSrcdoc };
}

function attachAutoIframeHost(doc: FakeDocument, parentWindow: FakeWindow): {
  mountedEnvs: SimulatedIframeEnv[];
} {
  const mountedEnvs: SimulatedIframeEnv[] = [];
  (doc as unknown as { defaultView: unknown }).defaultView = parentWindow;

  const originalCreateElement = doc.createElement.bind(doc);
  doc.createElement = (tag: string): FakeElement => {
    const el = originalCreateElement(tag);
    if (tag.toLowerCase() === "iframe") {
      const env = createSimulatedIframeEnv(parentWindow);
      mountedEnvs.push(env);
      (el as unknown as { contentWindow: FakeWindow; srcdoc: string }).contentWindow = env.frameWindow;
      let srcdocValue = "";
      Object.defineProperty(el, "srcdoc", {
        configurable: true,
        get: () => srcdocValue,
        set: (value: string) => {
          srcdocValue = value;
          el.setAttribute("srcdoc", value);
        },
      });
      const origAppend = el.ownerDocument;
      void origAppend;
      let booted = false;
      const origSetAttr = el.setAttribute.bind(el);
      el.setAttribute = (name: string, value: string) => {
        origSetAttr(name, value);
        if (name === "srcdoc") srcdocValue = value;
      };
      // Trigger srcdoc execution when attached into a parent element.
      const triggerBoot = () => {
        if (booted || !srcdocValue) return;
        booted = true;
        queueMicrotask(() => {
          if (!el.isConnected) return;
          env.runSrcdoc(srcdocValue);
        });
      };
      Object.defineProperty(el, "__triggerSandboxBoot", { value: triggerBoot });
    }
    return el;
  };

  // Hook FakeElement.prototype.append? Instead patch doc.body & containers created from doc.
  const origDocCreate = doc.createElement.bind(doc);
  doc.createElement = (tag: string): FakeElement => {
    const el = origDocCreate(tag);
    const baseAppend = el.append.bind(el);
    el.append = (...nodes: FakeElement[]) => {
      baseAppend(...nodes);
      for (const node of nodes) {
        const boot = (node as unknown as { __triggerSandboxBoot?: () => void }).__triggerSandboxBoot;
        boot?.();
      }
    };
    return el;
  };
  const bodyBaseAppend = doc.body.append.bind(doc.body);
  doc.body.append = (...nodes: FakeElement[]) => {
    bodyBaseAppend(...nodes);
    for (const node of nodes) {
      const boot = (node as unknown as { __triggerSandboxBoot?: () => void }).__triggerSandboxBoot;
      boot?.();
    }
  };

  return { mountedEnvs };
}

function makeFakeContext(overrides: {
  id?: string;
  granted?: string[];
  request?: RuntimeRequest;
  activeSessionId?: () => string;
  eventHandlers?: Map<string, Set<(payload: unknown) => void>>;
  onEventDispose?: () => void;
  logs?: Array<{ level: string; message: string }>;
} = {}): { ctx: PluginContext; calls: Array<{ path: string; body: unknown }> } {
  const id = overrides.id ?? "thirdparty.sandbox";
  const granted = overrides.granted ?? ["storage", "storage:blob", "net:api.example.com", "metrics:read", "commands"];
  const calls: Array<{ path: string; body: unknown }> = [];
  const kv = new Map<string, string>();
  const blobs = new Map<string, { id: string; name: string; contentType: string; size: number; sha256: string; createdAt: string; dataBase64: string }>();

  const request: RuntimeRequest =
    overrides.request
    ?? (async (path, body) => {
      calls.push({ path, body });
      const params = ((body as { params?: Record<string, unknown> })?.params ?? {}) as Record<string, unknown>;
      if (path === "/plugin-runtime/storage.set") {
        kv.set(String(params.key), JSON.stringify(params.value));
        return { value: { saved: true } };
      }
      if (path === "/plugin-runtime/storage.get") {
        const key = String(params.key);
        return { value: kv.has(key) ? { found: true, value: kv.get(key) } : { found: false } };
      }
      if (path === "/plugin-runtime/storage.delete") {
        kv.delete(String(params.key));
        return { value: { deleted: true } };
      }
      if (path === "/plugin-runtime/storage.list") {
        return { value: { keys: [...kv.keys()] } };
      }
      if (path === "/plugin-runtime/storage.blob.put") {
        const blobId = `blob${blobs.size + 1}abcdef0123456789`;
        const dataBase64 = String(params.dataBase64 ?? "");
        const rec = {
          id: blobId,
          name: String(params.name ?? "file.png"),
          contentType: String(params.contentType ?? "image/png"),
          size: Buffer.from(dataBase64, "base64").length,
          sha256: "0".repeat(64),
          createdAt: "2026-12-03T00:00:00Z",
          dataBase64,
        };
        blobs.set(blobId, rec);
        const { dataBase64: _ignored, ...meta } = rec;
        return { value: meta };
      }
      if (path === "/plugin-runtime/storage.blob.get") {
        const rec = blobs.get(String(params.id ?? ""));
        if (!rec) throw new PluginError(404, "PLUGIN_BLOB_NOT_FOUND", "文件不存在");
        return { value: rec };
      }
      if (path === "/plugin-runtime/storage.blob.list") {
        const items = [...blobs.values()].map(({ dataBase64: _d, ...meta }) => meta);
        return { value: { items, totalBytes: items.reduce((n, it) => n + it.size, 0), quotaBytes: 32 << 20, maxCount: 256 } };
      }
      if (path === "/plugin-runtime/storage.blob.delete") {
        const deleted = blobs.delete(String(params.id ?? ""));
        return { value: { deleted } };
      }
      if (path === "/plugin-runtime/storage.blob.importZip") {
        return { value: { items: [], totalBytes: 0, quotaBytes: 32 << 20 } };
      }
      if (path === "/plugin-runtime/net.fetch") {
        return { value: { status: 200, headers: {}, body: "ok", url: String(params.url ?? "") } };
      }
      if (path === "/plugin-runtime/net.download") {
        return {
          value: {
            status: 200,
            headers: { "content-type": "image/png" },
            url: String(params.url ?? ""),
            blob: {
              id: "deadbeef0123456789",
              name: String(params.name ?? "dl.png"),
              contentType: "image/png",
              size: 4,
              sha256: "a".repeat(64),
              createdAt: "2026-12-03T00:00:00Z",
            },
          },
        };
      }
      if (path === "/plugin-runtime/cache.summary") {
        return { value: { hitRate: 0.91 } };
      }
      if (path === "/plugin-runtime/commands.list") {
        return { value: { items: [{ name: "demo.ping", pluginId: id, pluginName: "Demo" }] } };
      }
      if (path === "/plugin-runtime/commands.invoke") {
        return { value: { pong: params.args ?? true } };
      }
      return { value: { ok: true } };
    });

  const bridge = createBridge({ token: "SECRET_PLUGIN_TOKEN_DO_NOT_LEAK", granted, request });
  const eventHandlers = overrides.eventHandlers ?? new Map<string, Set<(payload: unknown) => void>>();

  const ctx: PluginContext = {
    plugin: { id, version: "1.0.0", dataVersion: 2, surface: "host" },
    core: {
      request: <T>(action: string, params?: unknown, callOptions?: BridgeCallOptions): Promise<T> =>
        bridge.call<T>(action, params, callOptions),
    },
    activeSessionId: overrides.activeSessionId ?? (() => "sess-active-1"),
    events: {
      on(name, listener): Disposable {
        if (name === "cache" && !granted.includes("metrics:read")) {
          throw new PluginError(403, "PLUGIN_CAPABILITY_DENIED", `插件没有订阅 ${name} 事件的能力`);
        }
        if (name.startsWith("session:") && !granted.includes("sessions:read")) {
          throw new PluginError(403, "PLUGIN_CAPABILITY_DENIED", `插件没有订阅 ${name} 事件的能力`);
        }
        let set = eventHandlers.get(name);
        if (!set) {
          set = new Set();
          eventHandlers.set(name, set);
        }
        set.add(listener);
        return {
          dispose() {
            set!.delete(listener);
            overrides.onEventDispose?.();
          },
        };
      },
    },
    ui: {
      mount: () => ({ dispose: () => {} }),
      mountSettingsSlot: () => ({ dispose: () => {} }),
      decorate: () => ({ dispose: () => {} }),
      theme: makeDarkTheme,
      kit: {} as PluginContext["ui"]["kit"],
    },
    net: {
      fetch: (url, init) => bridge.fetch(url, init),
      ...(granted.some(g => g.startsWith("net:")) && granted.includes("storage:blob")
        ? { download: (url, init) => bridge.download(url, init) }
        : {}),
    },
    storage: {
      async get<T>(key: string) {
        const res = await bridge.call<{ found: boolean; value?: string }>("storage.get", { key });
        return res.found && typeof res.value === "string" ? (JSON.parse(res.value) as T) : undefined;
      },
      async set(key, value) {
        await bridge.call("storage.set", { key, value });
      },
      async delete(key) {
        await bridge.call("storage.delete", { key });
      },
      async list(prefix = "") {
        const res = await bridge.call<{ keys: string[] }>("storage.list", { prefix });
        return res.keys;
      },
      ...(granted.includes("storage:blob")
        ? {
          blobs: {
            put: input => bridge.call("storage.blob.put", input),
            get: blobId => bridge.call("storage.blob.get", { id: blobId }),
            delete: blobId => bridge.call("storage.blob.delete", { id: blobId }),
            list: (prefix = "") => bridge.call("storage.blob.list", { prefix }),
            importZip: input => bridge.call("storage.blob.importZip", input),
          },
        }
        : {}),
    },
    ...(granted.includes("commands")
      ? {
        commands: {
          register: async name => ({ name, pluginId: id, pluginName: id }),
          unregister: async () => true,
          list: async () => (await bridge.call<{ items: Array<{ name: string; pluginId: string; pluginName: string }> }>("commands.list")).items,
          invoke: (name, args) => bridge.call("commands.invoke", { name, args }),
        },
      }
      : {}),
    log(level, message) {
      overrides.logs?.push({ level, message });
    },
    onDispose() {},
  };

  return { ctx, calls };
}

// --- 1. Sandbox iframe attributes & strict CSP meta -------------------------

test("mountSandboxFrame enforces sandbox=\"allow-scripts\", no-referrer, container styles and strict CSP without unsafe-eval", () => {
  const doc = new FakeDocument();
  const parentWindow = new FakeWindow();
  attachAutoIframeHost(doc, parentWindow);

  const container = doc.createElement("div");
  doc.body.append(container);
  const { ctx } = makeFakeContext();

  const handle = mountSandboxFrame({
    container: container as unknown as HTMLElement,
    frameSource: "export function mount(ctx, root) { root.textContent = 'hi'; }",
    plugin: ctx.plugin,
    slot: "right-panel",
    entryId: "main",
    granted: ["storage"],
    theme: makeDarkTheme(),
    context: ctx,
    document: doc as unknown as Document,
    window: parentWindow as unknown as Window,
  });

  try {
    const iframe = handle.iframe as unknown as FakeElement;
    const sandboxAttr = iframe.getAttribute("sandbox");
    assert.equal(sandboxAttr, SANDBOX_ATTR);
    assert.equal(sandboxAttr, "allow-scripts");
    assert.equal(sandboxAttr?.includes("allow-same-origin"), false);
    assert.equal(sandboxAttr?.includes("allow-top-navigation"), false);
    assert.equal(sandboxAttr?.includes("allow-popups"), false);
    assert.equal(sandboxAttr?.includes("allow-forms"), false);

    assert.equal(iframe.getAttribute("referrerpolicy"), "no-referrer");
    assert.equal((handle.iframe as unknown as { referrerPolicy: string }).referrerPolicy, "no-referrer");
    assert.equal(iframe.style.width, "100%");
    assert.equal(iframe.style.height, "100%");
    assert.equal(iframe.style.border, "0");
    assert.equal(iframe.style.display, "block");
    assert.equal(iframe.style.background, "transparent");

    const srcdoc = iframe.getAttribute("srcdoc") ?? "";
    assert.ok(
      srcdoc.includes(`<meta http-equiv="Content-Security-Policy" content="${SANDBOX_CSP}">`),
      "srcdoc must include exact strict CSP meta",
    );
    assert.equal(srcdoc.includes("unsafe-eval"), false, "CSP and srcdoc must never use unsafe-eval");
    assert.equal(srcdoc.includes("new Function"), false, "srcdoc must never use new Function");

    // Also verify sandbox.ts source itself never uses unsafe-eval or new Function.
    const sandboxTs = readFileSync("src/plugin-runtime/sandbox.ts", "utf8");
    assert.equal(sandboxTs.includes("unsafe-eval"), false);
    assert.equal(sandboxTs.includes("new Function"), false);
  } finally {
    handle.dispose();
  }
});

// --- 2. srcdoc escaping & ekdp:init zero secret leakage ---------------------

test("buildSandboxSrcdoc safely escapes </script> and <!-- and ekdp:init never leaks bridgeKey, token or global hook", async () => {
  const hostileSource = `
    export default function(ctx, root) {
      const payload = "</script><script>window.pwned=1</script></SCRIPT><!-- comment -->";
      root.textContent = payload;
    }
  `;
  const srcdoc = buildSandboxSrcdoc(hostileSource, { theme: makeDarkTheme() });
  const closingScriptMatches = srcdoc.match(/<\/script>/gi) ?? [];
  assert.equal(closingScriptMatches.length, 2, "only the 2 real closing </script> tags may exist");
  assert.equal(srcdoc.includes("</script><script>window.pwned"), false);
  assert.equal(srcdoc.includes("</SCRIPT>"), false);
  assert.equal(srcdoc.includes("<!-- comment -->"), false);
  assert.ok(srcdoc.includes("<\\/script"));
  assert.ok(srcdoc.includes("<\\!-- comment -->"));

  // Mount in simulated iframe and inspect the actual ekdp:init payload.
  const doc = new FakeDocument();
  const parentWindow = new FakeWindow();
  const { mountedEnvs } = attachAutoIframeHost(doc, parentWindow);
  const container = doc.createElement("div");
  doc.body.append(container);

  const { ctx } = makeFakeContext({
    id: "thirdparty.escape",
    granted: ["storage", "metrics:read"],
  });

  // Attach extra secret-like fields on plugin object to prove whitelist filtering.
  const pollutedPlugin = Object.assign({}, ctx.plugin, {
    token: "SECRET_TOKEN_XYZ",
    bridgeKey: "SECRET_BRIDGE_KEY_ABC",
    "__ekdNativeUI": { remove: () => {} },
  });

  const handle = mountSandboxFrame({
    container: container as unknown as HTMLElement,
    frameSource: hostileSource,
    plugin: pollutedPlugin,
    slot: "right-panel",
    entryId: "escape-entry",
    granted: ["storage", "metrics:read"],
    theme: makeDarkTheme(),
    context: ctx,
    document: doc as unknown as Document,
    window: parentWindow as unknown as Window,
  });

  try {
    await handle.ready;
    assert.equal(mountedEnvs.length, 1);
    const env = mountedEnvs[0]!;
    assert.equal(
      env.rootEl.textContent,
      "</script><script>window.pwned=1</script></SCRIPT><!-- comment -->",
      "escaped JS string literal must still evaluate to its exact runtime string",
    );

    const initRecord = env.frameWindow.postedMessages.find(
      item => (item.data as { type?: string } | null)?.type === "ekdp:init",
    );
    assert.ok(initRecord, "parent must post ekdp:init to iframe.contentWindow");
    assert.equal(initRecord.targetOrigin, "*");
    assert.equal(initRecord.transfer.length, 1, "ekdp:init must transfer port2");

    const serialized = JSON.stringify(initRecord.data);
    assert.equal(serialized.includes("SECRET_TOKEN_XYZ"), false);
    assert.equal(serialized.includes("SECRET_BRIDGE_KEY_ABC"), false);
    assert.equal(serialized.includes("SECRET_PLUGIN_TOKEN_DO_NOT_LEAK"), false);
    assert.equal(serialized.includes("__ekdNativeUI"), false);
    assert.equal(serialized.includes("bridgeKey"), false);
    assert.equal(serialized.includes("\"token\""), false);
    assert.deepEqual((initRecord.data as { plugin: unknown }).plugin, {
      id: "thirdparty.escape",
      version: "1.0.0",
      dataVersion: 2,
      surface: "host",
    });
  } finally {
    handle.dispose();
  }
});

test("runtime provides deduplicated host capabilities to plugins and iframe contexts", async () => {
  for (const provided of [undefined, { version: "fixture-core", features: ["fixture.a", "fixture.a", "fixture.b"] }]) {
    const expected = provided
      ? { version: "fixture-core", features: ["fixture.a", "fixture.b"] }
      : { version: "", features: [] };
    const doc = new FakeDocument();
    const parentWindow = new FakeWindow();
    const { mountedEnvs } = attachAutoIframeHost(doc, parentWindow);
    const container = doc.createElement("div");
    doc.body.append(container);
    const runtime = createPluginRuntime({ slots: {}, host: provided, request: async () => ({}) });
    let frame: ReturnType<typeof mountSandboxFrame> | undefined;
    try {
      await runtime.activate({
        activate(ctx) {
          assert.deepEqual(ctx.host, expected);
          assert.ok(Object.isFrozen(ctx.host) && Object.isFrozen(ctx.host?.features));
          frame = mountSandboxFrame({
            container: container as unknown as HTMLElement,
            frameSource: `export function mount(ctx, root) {
              root.textContent = JSON.stringify({ host: ctx.host, frozen: Object.isFrozen(ctx.host) && Object.isFrozen(ctx.host.features) });
            }`,
            plugin: ctx.plugin,
            slot: "right-panel",
            granted: [],
            theme: makeDarkTheme(),
            context: ctx,
            document: doc as unknown as Document,
            window: parentWindow as unknown as Window,
          });
        },
      }, { id: "thirdparty.host-info", version: "1.0.0", token: "tok-info", granted: [] });
      assert.ok(frame);
      await frame.ready;
      assert.deepEqual(JSON.parse(mountedEnvs[0]!.rootEl.textContent), { host: expected, frozen: true });
    } finally {
      frame?.dispose();
      runtime.dispose();
    }
  }
});

// --- 3. MessageChannel bidirectional RPC (granted vs 403 denied) ------------

test("MessageChannel bidirectional RPC routes granted calls and rejects unauthorized calls with 403 PLUGIN_CAPABILITY_DENIED", async () => {
  const doc = new FakeDocument();
  const parentWindow = new FakeWindow();
  const { mountedEnvs } = attachAutoIframeHost(doc, parentWindow);
  const container = doc.createElement("div");
  doc.body.append(container);

  const eventHandlers = new Map<string, Set<(payload: unknown) => void>>();
  const logs: Array<{ level: string; message: string }> = [];
  const { ctx } = makeFakeContext({
    id: "thirdparty.rpc",
    granted: ["storage", "storage:blob", "net:api.example.com", "metrics:read", "commands"],
    eventHandlers,
    logs,
  });

  const frameSource = `
    export async function mount(ctx, root) {
      const results = {};
      results.sessionId = await ctx.getActiveSessionId();
      results.summary = await ctx.core.request("cache.summary", {});

      await ctx.storage.set("greeting", { hi: 42 });
      results.kv = await ctx.storage.get("greeting");
      results.kvList = await ctx.storage.list("");

      const blob = await ctx.storage.blobs.put({
        name: "avatar.png",
        contentType: "image/png",
        dataBase64: "iVBORw0KGgo="
      });
      results.blobId = blob.id;
      const fetchedBlob = await ctx.storage.blobs.get(blob.id);
      results.blobData = fetchedBlob.dataBase64;
      results.blobList = (await ctx.storage.blobs.list("")).items.length;

      const dl = await ctx.net.download("https://api.example.com/a.png", { name: "a.png" });
      results.dlStatus = dl.status;
      results.dlBlobId = dl.blob.id;

      results.commands = await ctx.commands.list();
      results.invoke = await ctx.commands.invoke("demo.ping", { x: 7 });

      try {
        await ctx.core.request("sessions.send", { id: "s1", text: "hack" });
        results.deniedCore = "UNEXPECTED_OK";
      } catch (err) {
        results.deniedCore = { code: err.code, status: err.status };
      }

      results.events = [];
      ctx.events.on("cache", payload => {
        results.events.push(payload);
        root.dataset.events = JSON.stringify(results.events);
      });

      ctx.log("info", "sandbox-mounted");
      root.dataset.results = JSON.stringify(results);
    }
  `;

  const handle = mountSandboxFrame({
    container: container as unknown as HTMLElement,
    frameSource,
    plugin: ctx.plugin,
    slot: "main-area",
    entryId: "rpc-test",
    granted: ["storage", "storage:blob", "net:api.example.com", "metrics:read", "commands"],
    theme: makeDarkTheme(),
    context: ctx,
    document: doc as unknown as Document,
    window: parentWindow as unknown as Window,
  });

  try {
    await handle.ready;
    const env = mountedEnvs[0]!;
    const parsed = JSON.parse(env.rootEl.dataset.results);
    assert.equal(parsed.sessionId, "sess-active-1");
    assert.deepEqual(parsed.summary, { hitRate: 0.91 });
    assert.deepEqual(parsed.kv, { hi: 42 });
    assert.deepEqual(parsed.kvList, ["greeting"]);
    assert.ok(parsed.blobId);
    assert.equal(parsed.blobData, "iVBORw0KGgo=");
    assert.equal(parsed.blobList, 1);
    assert.equal(parsed.dlStatus, 200);
    assert.equal(parsed.dlBlobId, "deadbeef0123456789");
    assert.equal(parsed.commands[0].name, "demo.ping");
    assert.deepEqual(parsed.invoke, { pong: { x: 7 } });
    assert.deepEqual(parsed.deniedCore, { code: "PLUGIN_CAPABILITY_DENIED", status: 403 });

    // Wait briefly for log & events.subscribe RPCs to arrive on parent.
    await waitTick(20);
    assert.ok(logs.some(item => item.level === "info" && item.message === "sandbox-mounted"));

    // Push a parent event and verify sandbox receives ekdp:event.
    const cacheListeners = eventHandlers.get("cache");
    assert.ok(cacheListeners && cacheListeners.size === 1, "parent must hold event subscription");
    for (const fn of cacheListeners) fn({ hitRate: 0.95 });
    await waitTick(20);
    assert.deepEqual(JSON.parse(env.rootEl.dataset.events), [{ hitRate: 0.95 }]);
  } finally {
    handle.dispose();
  }

  // Raw unauthorized RPC checks (storage:blob / net.download / commands / unknown method).
  const doc2 = new FakeDocument();
  const parentWindow2 = new FakeWindow();
  const container2 = doc2.createElement("div");
  doc2.body.append(container2);

  let capturedPort2: MessagePort | null = null;
  const fakeIframeWindow = {
    postMessage(msg: unknown, _origin: string, transfer: MessagePort[]) {
      if ((msg as { type?: string })?.type === "ekdp:init") {
        capturedPort2 = transfer[0] ?? null;
      }
    },
  };
  const origCreate = doc2.createElement.bind(doc2);
  doc2.createElement = (tag: string) => {
    const el = origCreate(tag);
    if (tag === "iframe") {
      (el as unknown as { contentWindow: unknown }).contentWindow = fakeIframeWindow;
    }
    return el;
  };

  const { ctx: limitedCtx } = makeFakeContext({
    id: "thirdparty.limited",
    granted: ["storage", "net:https"],
  });

  const handle2 = mountSandboxFrame({
    container: container2 as unknown as HTMLElement,
    frameSource: "globalThis.__ekdpMount = () => {};",
    plugin: limitedCtx.plugin,
    slot: "right-panel",
    granted: ["storage", "net:https"],
    theme: makeDarkTheme(),
    context: limitedCtx,
    document: doc2 as unknown as Document,
    window: parentWindow2 as unknown as Window,
  });

  try {
    // Blind load and forged boot with wrong nonce must NOT receive port2.
    (handle2.iframe as unknown as FakeElement).dispatchEvent({
      type: "load",
      preventDefault() {},
      stopPropagation() {},
    });
    parentWindow2.dispatch({
      type: "message",
      data: { type: "ekdp:boot", nonce: "wrong-nonce" },
      source: fakeIframeWindow,
    });
    assert.equal(capturedPort2, null, "blind load or wrong nonce must never receive port2");

    const nonceMatch = /var HANDSHAKE_NONCE = "([^"]+)";/.exec(handle2.iframe.srcdoc);
    assert.ok(nonceMatch?.[1], "srcdoc must embed a per-instance handshake nonce");
    parentWindow2.dispatch({
      type: "message",
      data: { type: "ekdp:boot", nonce: nonceMatch[1] },
      source: fakeIframeWindow,
    });
    assert.ok(capturedPort2, "port2 must be transferred on authenticated ekdp:boot");
    const port2: MessagePort = capturedPort2;
    port2.start?.();

    const rpc = (method: string, params: Record<string, unknown> = {}) =>
      new Promise<{ ok: boolean; value?: unknown; error?: { code: string; status: number; message: string } }>(
        resolve => {
          const callId = `raw-${method}-${Math.random().toString(36).slice(2)}`;
          const onMsg = (ev: MessageEvent) => {
            if (ev.data?.type === "ekdp:rpc-result" && ev.data?.callId === callId) {
              port2.removeEventListener("message", onMsg);
              resolve(ev.data);
            }
          };
          port2.addEventListener("message", onMsg);
          port2.postMessage({ type: "ekdp:rpc", callId, method, params });
        },
      );

    const blobDenied = await rpc("storage.blobs.put", { name: "x.png", contentType: "image/png", dataBase64: "AA==" });
    assert.equal(blobDenied.ok, false);
    assert.equal(blobDenied.error?.status, 403);
    assert.equal(blobDenied.error?.code, "PLUGIN_CAPABILITY_DENIED");

    const dlDenied = await rpc("net.download", { url: "https://example.com/x.png" });
    assert.equal(dlDenied.ok, false);
    assert.equal(dlDenied.error?.status, 403);
    assert.equal(dlDenied.error?.code, "PLUGIN_CAPABILITY_DENIED");

    const cmdDenied = await rpc("commands.invoke", { name: "x" });
    assert.equal(cmdDenied.ok, false);
    assert.equal(cmdDenied.error?.status, 403);
    assert.equal(cmdDenied.error?.code, "PLUGIN_CAPABILITY_DENIED");

    const evtDenied = await rpc("events.subscribe", { name: "session:s1", subId: "s-1" });
    assert.equal(evtDenied.ok, false);
    assert.equal(evtDenied.error?.status, 403);
    assert.equal(evtDenied.error?.code, "PLUGIN_CAPABILITY_DENIED");

    const unknownDenied = await rpc("host.stealToken", {});
    assert.equal(unknownDenied.ok, false);
    assert.equal(unknownDenied.error?.status, 403);
    assert.equal(unknownDenied.error?.code, "PLUGIN_CAPABILITY_DENIED");

    port2.close();
  } finally {
    handle2.dispose();
  }
});

// --- 4. Theme CSS variables init & dynamic updateTheme() sync ---------------

test("sandbox initializes theme CSS tokens and syncs dynamic updateTheme() changes", async () => {
  const doc = new FakeDocument();
  const parentWindow = new FakeWindow();
  const { mountedEnvs } = attachAutoIframeHost(doc, parentWindow);
  const container = doc.createElement("div");
  doc.body.append(container);

  const { ctx } = makeFakeContext({ id: "thirdparty.theme", granted: [] });

  const frameSource = `
    globalThis.__ekdpMount = (ctx, root) => {
      const history = [ctx.ui.theme().scheme];
      ctx.ui.onThemeChange(next => {
        history.push(next.scheme);
        root.dataset.schemes = history.join(",");
      });
      root.dataset.schemes = history.join(",");
    };
  `;

  const handle = mountSandboxFrame({
    container: container as unknown as HTMLElement,
    frameSource,
    plugin: ctx.plugin,
    slot: "right-panel",
    granted: [],
    theme: makeDarkTheme(),
    context: ctx,
    document: doc as unknown as Document,
    window: parentWindow as unknown as Window,
  });

  try {
    await handle.ready;
    const env = mountedEnvs[0]!;
    assert.equal(env.frameDoc.documentElement.dataset.colorScheme, "dark");
    assert.equal(env.frameDoc.documentElement.dataset.ekdpScheme, "dark");
    assert.equal(env.frameDoc.documentElement.style.getPropertyValue("--color-bg"), DARK_THEME_TOKENS["--color-bg"]);
    assert.equal(env.frameDoc.documentElement.style.getPropertyValue("--color-accent"), DARK_THEME_TOKENS["--color-accent"]);
    assert.equal(env.rootEl.dataset.schemes, "dark");

    handle.updateTheme(makeLightTheme());
    await waitTick(20);

    assert.equal(env.frameDoc.documentElement.dataset.colorScheme, "light");
    assert.equal(env.frameDoc.documentElement.dataset.ekdpScheme, "light");
    assert.equal(env.frameDoc.documentElement.style.getPropertyValue("--color-bg"), LIGHT_THEME_TOKENS["--color-bg"]);
    assert.equal(env.frameDoc.documentElement.style.getPropertyValue("--color-text"), LIGHT_THEME_TOKENS["--color-text"]);
    assert.equal(env.rootEl.dataset.schemes, "dark,light");
  } finally {
    handle.dispose();
  }
});

// --- 5. Fault isolation -> ekdp:fault -> faultBreaker trips & removes iframe ---

test("sandbox uncaught error triggers ekdp:fault -> faultBreaker trip -> auto deactivation and iframe removal without harming sibling DOM", async () => {
  const doc = new FakeDocument();
  const parentWindow = new FakeWindow();
  const { mountedEnvs } = attachAutoIframeHost(doc, parentWindow);

  const officialRoot = doc.createElement("div");
  officialRoot.className = "official-shell";
  const officialMarker = doc.createElement("span");
  officialMarker.textContent = "Official UI Intact";
  officialRoot.append(officialMarker);

  const siblingSlot = doc.createElement("div");
  siblingSlot.className = "sibling-slot";
  const rightPanelContainer = doc.createElement("div");
  rightPanelContainer.className = "right-panel-container";
  officialRoot.append(siblingSlot, rightPanelContainer);
  doc.body.append(officialRoot);

  const breaker = createFaultBreaker({ limit: 1 });
  const trippedIds: string[] = [];
  const reportedErrors: Array<{ id: string; code?: string }> = [];

  const rightPanelHost = {
    mount(pluginId: string, definition: RightPanelDefinition): RightPanelHandle {
      const panelHost = doc.createElement("div");
      panelHost.className = "ekdp-panel-host";
      panelHost.dataset.ekdpPlugin = pluginId;
      rightPanelContainer.append(panelHost);
      const cleanup = definition.render(panelHost as unknown as HTMLElement);
      let opened = false;
      return {
        open() { opened = true; },
        close() { opened = false; },
        get open_() { return opened; },
        dispose() {
          if (typeof cleanup === "function") cleanup();
          else cleanup?.dispose?.();
          panelHost.remove();
        },
      };
    },
  };

  const runtime = createPluginRuntime({
    slots: { sidebar: () => siblingSlot as unknown as import("../src/plugin-runtime/context.js").SlotElement },
    request: async () => ({ value: { ok: true } }),
    document: doc as unknown as Document,
    theme: makeDarkTheme,
    faultBreaker: breaker,
    rightPanelHost,
    onError: (id, err) => {
      reportedErrors.push({ id, code: (err as { code?: string })?.code });
    },
    onFaultTrip: id => {
      trippedIds.push(id);
    },
  });

  try {
    // 1. Mount a healthy sibling inline plugin in the same official DOM.
    await runtime.activate(
      {
        activate(ctx) {
          ctx.ui.mount("sidebar", el => {
            const badge = el.ownerDocument.createElement("div");
            badge.className = "healthy-sibling";
            badge.textContent = "Sibling Alive";
            el.append(badge);
          });
        },
      },
      {
        id: "official.sibling",
        version: "1.0.0",
        granted: ["ui:sidebar"],
        token: "tok-sibling",
      },
    );

    // 2. Mount a sandbox plugin that throws an uncaught error in a timer after mount.
    const crashingFrameSource = `
      export function mount(ctx, root) {
        root.textContent = "about to crash";
        setTimeout(() => {
          throw new Error("boom inside sandbox");
        }, 15);
      }
    `;

    await runtime.activate(null, {
      id: "thirdparty.crasher",
      version: "1.0.0",
      granted: ["ui:right-panel", "ui:settings"],
      token: "tok-crasher",
      executionMode: "sandbox",
      frameSource: crashingFrameSource,
    });

    // Wait for sandbox mount before the 15ms crash timer fires.
    await waitTick(5);
    assert.equal(mountedEnvs.length, 1);
    const iframeBefore = rightPanelContainer.querySelector("iframe");
    assert.ok(iframeBefore, "sandbox iframe must be mounted before fault");

    // Wait for the uncaught exception inside the iframe timer to fire -> ekdp:fault -> faultBreaker trip.
    await waitTick(45);

    assert.deepEqual(trippedIds, ["thirdparty.crasher"], "faultBreaker must trip on sandbox fault");
    assert.equal(runtime.get("thirdparty.crasher"), null, "tripped sandbox plugin must be deactivated");
    assert.equal(rightPanelContainer.querySelectorAll("iframe").length, 0, "sandbox iframe must be removed immediately");
    assert.equal(iframeBefore.isConnected, false, "removed iframe must be detached");
    assert.ok(reportedErrors.some(item => item.id === "thirdparty.crasher"));

    // Official DOM and sibling plugin remain completely untouched.
    assert.equal(officialMarker.isConnected, true);
    assert.equal(officialMarker.textContent, "Official UI Intact");
    const siblingNode = siblingSlot.querySelector(".healthy-sibling");
    assert.ok(siblingNode && siblingNode.isConnected && siblingNode.textContent === "Sibling Alive");
    assert.ok(runtime.get("official.sibling") !== null, "sibling plugin must remain active");

    // 3. Also verify sandbox mountSettings fallback when no inline settings.js is provided.
    const settingsContainer = doc.createElement("div");
    doc.body.append(settingsContainer);
    const activeOk = await runtime.activate(null, {
      id: "thirdparty.settings-sandbox",
      version: "1.0.0",
      granted: ["ui:settings"],
      token: "tok-settings",
      executionMode: "sandbox",
      frameSource: `export function mount(ctx, root) { root.textContent = "slot=" + ctx.slot; }`,
    });
    const settingsHandle = await activeOk.mountSettings(null, settingsContainer as unknown as HTMLElement);
    await waitTick(25);
    const settingsIframe = settingsContainer.querySelector("iframe");
    assert.ok(settingsIframe, "sandbox settings must mount an iframe");
    assert.equal(settingsIframe.getAttribute("data-ekdp-sandbox-slot"), "settings");
    assert.equal(mountedEnvs[mountedEnvs.length - 1]!.rootEl.textContent, "slot=settings");
    settingsHandle.dispose();
    assert.equal(settingsContainer.querySelectorAll("iframe").length, 0);
  } finally {
    runtime.dispose();
  }
});

// --- 6. dispose() closes port, removes iframe, cleans listeners & pending RPCs ---

test("dispose() sends ekdp:dispose, cleans event subscriptions and listeners, rejects pending RPCs, and removes iframe", async () => {
  const doc = new FakeDocument();
  const parentWindow = new FakeWindow();
  const container = doc.createElement("div");
  doc.body.append(container);

  let capturedPort2: MessagePort | null = null;
  const fakeIframeWindow = {
    postMessage(msg: unknown, _origin: string, transfer: MessagePort[]) {
      if ((msg as { type?: string })?.type === "ekdp:init") {
        capturedPort2 = transfer[0] ?? null;
      }
    },
  };
  const origCreate = doc.createElement.bind(doc);
  doc.createElement = (tag: string) => {
    const el = origCreate(tag);
    if (tag === "iframe") {
      (el as unknown as { contentWindow: unknown }).contentWindow = fakeIframeWindow;
    }
    return el;
  };

  let unsubscribedCount = 0;
  let resolveSlowCore!: (value: unknown) => void;
  const eventHandlers = new Map<string, Set<(payload: unknown) => void>>();
  const { ctx } = makeFakeContext({
    id: "thirdparty.dispose",
    granted: ["metrics:read", "storage"],
    eventHandlers,
    onEventDispose: () => { unsubscribedCount += 1; },
    request: (path: string) => {
      if (path === "/plugin-runtime/cache.summary") {
        return new Promise(resolve => {
          resolveSlowCore = resolve;
        });
      }
      return Promise.resolve({ value: { ok: true } });
    },
  });

  const handle = mountSandboxFrame({
    container: container as unknown as HTMLElement,
    frameSource: "export function mount() {}",
    plugin: ctx.plugin,
    slot: "right-panel",
    granted: ["metrics:read", "storage"],
    theme: makeDarkTheme(),
    context: ctx,
    document: doc as unknown as Document,
    window: parentWindow as unknown as Window,
  });

  assert.equal(parentWindow.listenerCount("message"), 1);
  assert.equal((handle.iframe as unknown as FakeElement).listenerCount("load"), 1);

  const nonceMatch = /var HANDSHAKE_NONCE = "([^"]+)";/.exec(handle.iframe.srcdoc);
  assert.ok(nonceMatch?.[1], "srcdoc must embed a per-instance handshake nonce");
  parentWindow.dispatch({
    type: "message",
    data: { type: "ekdp:boot", nonce: nonceMatch[1] },
    source: fakeIframeWindow,
  });
  assert.ok(capturedPort2);
  const port2: MessagePort = capturedPort2;
  port2.start?.();

  const receivedOnPort2: unknown[] = [];
  port2.addEventListener("message", ev => {
    receivedOnPort2.push(ev.data);
  });

  // Subscribe to an event first.
  port2.postMessage({ type: "ekdp:rpc", callId: "sub-call", method: "events.subscribe", params: { name: "cache", subId: "sub-1" } });
  await waitTick(20);
  assert.equal(eventHandlers.get("cache")?.size, 1);

  // Start an in-flight RPC that will still be pending when dispose() runs.
  port2.postMessage({ type: "ekdp:rpc", callId: "slow-call", method: "core.request", params: { action: "cache.summary", params: {} } });
  await waitTick(10);

  // Dispose before ready resolves and while slow-call is in flight.
  handle.dispose();

  // handle.ready must reject with cancel error.
  await assert.rejects(handle.ready, (err: unknown) => {
    return err instanceof PluginError && err.code === "PLUGIN_SANDBOX_DISPOSED";
  });

  // While waiting for the frame's ekdp:disposed ACK the iframe stays attached
  // so its cleanup code can still run; removal happens on ACK or at 50ms.
  assert.equal((handle.iframe as unknown as FakeElement).isConnected, true, "iframe must stay attached while waiting for the dispose ACK");

  await waitTick(60);
  assert.ok(
    receivedOnPort2.some(msg => (msg as { type?: string })?.type === "ekdp:dispose"),
    "dispose() must post ekdp:dispose to iframe port",
  );
  assert.equal(unsubscribedCount, 1, "all parent event subscriptions must be disposed");
  assert.equal(eventHandlers.get("cache")?.size, 0);
  assert.equal(parentWindow.listenerCount("message"), 0, "window message listener must be removed");
  assert.equal((handle.iframe as unknown as FakeElement).listenerCount("load"), 0, "iframe load listener must be removed");
  assert.equal((handle.iframe as unknown as FakeElement).isConnected, false, "iframe must be removed from DOM after the ACK deadline");

  // Resolving the old slow request after dispose must NOT deliver a stale rpc-result.
  resolveSlowCore?.({ value: { late: true } });
  await waitTick(20);
  assert.equal(
    receivedOnPort2.some(msg => (msg as { callId?: string })?.callId === "slow-call"),
    false,
    "disposed sandbox must not emit stale rpc-result",
  );

  port2.close();
});

// --- 7. bridge.ts capability gates & host raw asset loading -----------------

test("bridge.ts enforces strict storage:blob, net.download, net.fetch and unknown net.* gates", async () => {
  // storage.blob.* requires storage:blob; plain storage is refused.
  for (const blobAction of [
    "storage.blob.put",
    "storage.blob.get",
    "storage.blob.delete",
    "storage.blob.list",
    "storage.blob.importZip",
  ]) {
    assert.equal(actionAllowed(blobAction, ["storage"]), false, `plain storage must not allow ${blobAction}`);
    assert.equal(actionAllowed(blobAction, ["storage:blob"]), true, `storage:blob must allow ${blobAction}`);
  }
  assert.equal(actionAllowed("storage.get", ["storage:blob"]), false, "storage:blob alone must not allow KV storage.get");
  assert.equal(actionAllowed("storage.get", ["storage"]), true);

  // net.download requires BOTH net:* AND storage:blob.
  assert.equal(actionAllowed("net.download", ["net:https"]), false);
  assert.equal(actionAllowed("net.download", ["net:cdn.example.com"]), false);
  assert.equal(actionAllowed("net.download", ["storage:blob"]), false);
  assert.equal(actionAllowed("net.download", ["net:cdn.example.com", "storage:blob"]), true);
  assert.equal(actionAllowed("net.download", ["net:https", "storage:blob"]), true);

  // net.fetch requires net:*, unknown net.* always refused.
  assert.equal(actionAllowed("net.fetch", ["net:api.example.com"]), true);
  assert.equal(actionAllowed("net.fetch", ["storage:blob"]), false);
  assert.equal(actionAllowed("net.socket", ["net:https", "storage:blob"]), false);
  assert.equal(actionAllowed("net.upload", ["net:https", "storage:blob"]), false);

  // createBridge().download enforces 403 PLUGIN_CAPABILITY_DENIED and forwards params when granted.
  const sent: Array<{ path: string; body: unknown }> = [];
  const request: RuntimeRequest = async (path, body) => {
    sent.push({ path, body });
    return { value: { status: 200, headers: {}, url: "https://cdn.example.com/a.png", blob: null } };
  };

  const netOnlyBridge = createBridge({ token: "t1", granted: ["net:https"], request });
  await assert.rejects(
    netOnlyBridge.download("https://cdn.example.com/a.png"),
    (err: unknown) => err instanceof PluginError && err.status === 403 && err.code === "PLUGIN_CAPABILITY_DENIED",
  );

  const blobOnlyBridge = createBridge({ token: "t2", granted: ["storage:blob"], request });
  await assert.rejects(
    blobOnlyBridge.download("https://cdn.example.com/a.png"),
    (err: unknown) => err instanceof PluginError && err.status === 403 && err.code === "PLUGIN_CAPABILITY_DENIED",
  );

  const fullBridge = createBridge({ token: "t3", granted: ["net:cdn.example.com", "storage:blob"], request });
  const result = await fullBridge.download("https://cdn.example.com/a.png", { name: "a.png", credential: "cdn_key" });
  assert.equal(result.status, 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.path, "/plugin-runtime/net.download");
  assert.deepEqual(sent[0]!.body, {
    token: "t3",
    params: { url: "https://cdn.example.com/a.png", name: "a.png", credential: "cdn_key" },
  });
});

test("plugin-host loads sandbox frame.js via raw asset path and never executes it with loadPluginModule in main thread", async () => {
  const doc = new FakeDocument();
  const parentWindow = new FakeWindow();
  attachAutoIframeHost(doc, parentWindow);

  const savedDoc = Object.getOwnPropertyDescriptor(globalThis, "document");
  const savedWin = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "document", { configurable: true, writable: true, value: doc });
  Object.defineProperty(globalThis, "window", { configurable: true, writable: true, value: parentWindow });

  let loadPluginModuleCalls = 0;
  let mainThreadSideEffect = false;
  (parentWindow as unknown as Record<string, unknown>).__markMainThread = () => {
    mainThreadSideEffect = true;
  };

  const sandboxDescriptor: PluginDescriptor = {
    id: "thirdparty.host-sandbox",
    enabled: true,
    state: "ENABLED",
    version: "1.0.0",
    updatedAt: "2026-12-03T10:00:00Z",
    revision: 1,
    apiVersion: 2,
    capabilities: ["ui:entry", "ui:right-panel", "storage:blob"],
    token: "tok-host-sandbox",
    executionMode: "sandbox",
    entry: { frame: "frame.js" },
    contributes: {
      entries: [{ id: "open-sandbox", title: "沙箱面板", slot: "right-panel" }],
    },
  };

  const frameSource = `
    export function mount(ctx, root) {
      if (typeof window.__markMainThread === "function") window.__markMainThread();
      root.textContent = "sandbox-only";
    }
  `;

  const hostModule = {
    createPluginRuntime,
    createFaultBreaker,
    createSandboxPluginModule,
    loadPluginModule: async () => {
      loadPluginModuleCalls += 1;
      throw new Error("loadPluginModule must never be called for sandbox plugins");
    },
    pluginEntryPath: (p: string) => p,
    shouldActivateOnStartup: () => true,
  } as unknown as HostBundleModule;

  const state = {
    module: hostModule,
    request: async () => ({}),
    channel: { close() {} },
    features: { multiSession: false },
    handles: new Set(),
    entryMount: null,
    sidebarRefs: 0,
    sidebarCollapsed: null,
    observer: null,
    ensureFrame: null,
    ensureCancel: null,
    sessionContainer: null,
    sessionHeader: null,
    sessionHeaderObserver: null,
    sessionHostElement: null,
    sessionHandle: null,
    sessionRelease: null,
    sessionSidebarRelease: null,
    picker: null,
    providerEnhance: null,
    settingsDialog: null,
    settingsList: null,
    settingsBody: null,
    settingsTabs: new Map(),
    settingsHost: null,
    settingsHandle: null,
    settingsActiveTab: null,
    settingsRelease: null,
    settingsObserver: null,
    updateStatus: null,
    updatePill: null,
    updatePopover: null,
    updateOutside: null,
    updateKeydown: null,
    updatePillDigest: "",
    updatePainted: null,
    unsubscribeUpdate: null,
    officialSections: new Map(),
    officialAuthRefresh: null,
    officialPluginsTabActive: false,
    officialPluginsTabPending: false,
    officialPluginsPanel: null,
    officialPluginsSeg: null,
    officialPluginsTabBtn: null,
    officialPluginsSegClick: null,
    seenSchedulerNotifyTags: new Set(),
    unsubscribeSchedule: null,
    unsubscribeConfig: null,
    unsubscribeAccounts: null,
    removed: false,
    pluginEntries: new Map(),
    pluginSidebarNav: new Map(),
    pluginPanels: new Map(),
    pluginMainAreas: new Map(),
    pluginSettingsSlots: new Map(),
    faultBreaker: createFaultBreaker(),
    activePluginPanel: null,
    panelContract: null,
    plugins: null,
    popoutRoot: null,
    pluginReleases: new Map(),
    pluginRevisions: new Map(),
    pluginCoreRevisions: new Map(),
    pluginActivating: new Map(),
    kitStyles: null,
    pluginSyncStep: null,
    deferPluginActivations: false,
    pluginTokens: new Map(),
    pluginAssets: new Map(),
    pluginSettings: new Map(),
    pluginSettingsRequests: new Map(),
    safeMode: false,
    watchedSession: "",
    browserNavListeners: new Map(),
    contractState: {} as RendererState["contractState"],
    contracts: null,
    lastContractDigest: "",
    contractReportTimer: null,
  } as unknown as RendererState;

  const panelBody = doc.createElement("div");
  doc.body.append(panelBody);

  const controller = createPluginHost({
    options: { endpoint: "http://127.0.0.1:0", bridgeKey: "k", moduleSource: "", surface: "host" },
    bridge: {
      windowsLoopback: false,
      nativeStringify: JSON.stringify,
      nativeParse: JSON.parse,
      bridgeRequest: async () => ({}),
      transport: { request: async () => ({}) },
      coreFetch: async () => ({}),
      coreGet: async (path: string) => {
        if (path === "/plugins") return { items: [sandboxDescriptor], safeMode: false };
        if (path.startsWith("/plugins/thirdparty.host-sandbox/assets/frame.js")) {
          return {
            version: sandboxDescriptor.version,
            updatedAt: sandboxDescriptor.updatedAt,
            capabilities: sandboxDescriptor.capabilities,
            source: frameSource,
          };
        }
        return {};
      },
      corePost: async () => ({ value: { ok: true } }),
      pluginRequest: async () => ({ value: { ok: true } }),
    },
    module: hostModule,
    state,
    isStale: () => false,
    activeSession: () => "",
    panelBody: () => panelBody as unknown as HTMLElement,
    panelContract: () => undefined,
    acquireSidebarCollapse: () => () => {},
    closeSessions: () => {},
    openSettings: async () => {},
    syncNativeEntries: () => {},
    removeEntry: () => {},
    syncActiveSessionWatch: async () => {},
    pluginSlots: {},
    resolveSettingsSlotTarget: () => null,
  });

  try {
    await controller.syncPlugins();
    assert.equal(loadPluginModuleCalls, 0, "loadPluginModule must not be called for sandbox plugins");
    assert.equal(mainThreadSideEffect, false, "frame.js must not execute on main thread");
    assert.ok(state.plugins?.get("thirdparty.host-sandbox"), "sandbox plugin must be active");
    const entry = state.pluginEntries.get("thirdparty.host-sandbox:open-sandbox");
    assert.ok(entry, "contributed entry for sandbox plugin must be registered");
    await entry.definition.open();
    await waitTick(25);
    assert.equal(loadPluginModuleCalls, 0);
    assert.equal(mainThreadSideEffect, false);
    assert.equal(panelBody.querySelectorAll("iframe").length, 1, "opening sandbox entry must mount iframe");
  } finally {
    controller.dispose();
    if (savedDoc) Object.defineProperty(globalThis, "document", savedDoc);
    else delete (globalThis as Record<string, unknown>).document;
    if (savedWin) Object.defineProperty(globalThis, "window", savedWin);
    else delete (globalThis as Record<string, unknown>).window;
  }
});

test("sandbox supports named re-exports, default object exports, unhandledrejection faults and lazy sandbox activation", async () => {
  const doc = new FakeDocument();
  const parentWindow = new FakeWindow();
  const { mountedEnvs } = attachAutoIframeHost(doc, parentWindow);

  // 1. Named re-export: `export { renderView as mount }`.
  const c1 = doc.createElement("div");
  doc.body.append(c1);
  const { ctx } = makeFakeContext({ id: "thirdparty.styles", granted: [] });
  const h1 = mountSandboxFrame({
    container: c1 as unknown as HTMLElement,
    frameSource: `function renderView(ctx, root) { root.textContent = "reexport-ok"; }\nexport { renderView as mount };`,
    plugin: ctx.plugin,
    slot: "right-panel",
    granted: [],
    theme: makeDarkTheme(),
    context: ctx,
    document: doc as unknown as Document,
    window: parentWindow as unknown as Window,
  });
  try {
    await h1.ready;
    assert.equal(mountedEnvs[0]!.rootEl.textContent, "reexport-ok");
  } finally {
    h1.dispose();
  }

  // 2. Default object export: `export default { mount(ctx, root) {} }` + unhandledrejection capture.
  const c2 = doc.createElement("div");
  doc.body.append(c2);
  const faults: Error[] = [];
  const h2 = mountSandboxFrame({
    container: c2 as unknown as HTMLElement,
    frameSource: `export default { mount(ctx, root) { root.textContent = "default-obj-ok"; } };`,
    plugin: ctx.plugin,
    slot: "main-area",
    granted: [],
    theme: makeDarkTheme(),
    context: ctx,
    onFault: err => faults.push(err),
    document: doc as unknown as Document,
    window: parentWindow as unknown as Window,
  });
  try {
    await h2.ready;
    assert.equal(mountedEnvs[1]!.rootEl.textContent, "default-obj-ok");
    mountedEnvs[1]!.frameWindow.dispatch({
      type: "unhandledrejection",
      reason: new Error("async boom"),
    });
    await waitTick(20);
    assert.equal(faults.length, 1);
    assert.match(faults[0]!.message, /async boom/);
  } finally {
    h2.dispose();
  }

  // 3. Lazy sandbox plugin registration via runtime.registerLazy().
  const kitStylesText = readFileSync("src/plugin-runtime/ui/kit.css", "utf8");
  const rightPanelContainer = doc.createElement("div");
  doc.body.append(rightPanelContainer);
  const entries = new Map<string, { open(): unknown }>();
  const runtime = createPluginRuntime({
    slots: {},
    kitStylesText,
    request: async () => ({ value: { ok: true } }),
    document: doc as unknown as Document,
    theme: makeDarkTheme,
    entryHost: {
      register(pluginId, def) {
        const key = `${pluginId}:${def.id}`;
        entries.set(key, def);
        return { dispose: () => entries.delete(key) };
      },
    },
    rightPanelHost: {
      mount(_pluginId, def) {
        const host = doc.createElement("div");
        rightPanelContainer.append(host);
        const cleanup = def.render(host as unknown as HTMLElement);
        let openState = false;
        return {
          open() { openState = true; },
          close() { openState = false; },
          get open_() { return openState; },
          dispose() {
            if (typeof cleanup === "function") cleanup();
            else cleanup?.dispose?.();
            host.remove();
          },
        };
      },
    },
  });

  try {
    let loadedCount = 0;
    runtime.registerLazy({
      id: "thirdparty.lazy-sandbox",
      version: "1.0.0",
      granted: ["ui:entry", "ui:right-panel"],
      activationEvents: ["onEntry"],
      executionMode: "sandbox",
      contributes: {
        entries: [{ id: "lazy-panel", title: "懒加载沙箱", slot: "right-panel" }],
      },
      async load() {
        loadedCount += 1;
        return {
          token: "tok-lazy-sb",
          frameSource: `export function mount(ctx, root) { root.textContent = "lazy-mounted:" + ctx.entryId; }`,
        };
      },
    });

    assert.equal(loadedCount, 0);
    assert.equal(rightPanelContainer.querySelectorAll("iframe").length, 0);
    const placeholder = entries.get("thirdparty.lazy-sandbox:lazy-panel");
    assert.ok(placeholder, "lazy placeholder entry must be registered");
    await placeholder.open();
    await waitTick(25);
    assert.equal(loadedCount, 1);
    const iframe = rightPanelContainer.querySelector("iframe");
    assert.ok(iframe);
    assert.ok(iframe.getAttribute("srcdoc")?.includes(kitStylesText), "the iframe should receive the complete kit.css file");
    assert.equal(mountedEnvs[mountedEnvs.length - 1]!.rootEl.textContent, "lazy-mounted:lazy-panel");
  } finally {
    runtime.dispose();
  }
});

test("sandbox plugin registers contributes.commands to open its panel and auto-opens in popout surface", async () => {
  const doc = new FakeDocument();
  const parentWindow = new FakeWindow();
  const { mountedEnvs } = attachAutoIframeHost(doc, parentWindow);
  const rightPanelContainer = doc.createElement("div");
  doc.body.append(rightPanelContainer);

  const registeredCommands: string[] = [];
  const runtime = createPluginRuntime({
    slots: {},
    surface: "popout",
    request: async (path, body) => {
      if (path.endsWith("commands.register")) {
        const name = (body as { params?: { name?: string } })?.params?.name ?? "";
        registeredCommands.push(name);
        return { value: { name, title: name } };
      }
      return { value: { ok: true, removed: true } };
    },
    document: doc as unknown as Document,
    theme: makeDarkTheme,
    entryHost: {
      register(_pluginId, _def) {
        return { dispose() {} };
      },
    },
    rightPanelHost: {
      mount(_pluginId, def) {
        const host = doc.createElement("div");
        rightPanelContainer.append(host);
        const cleanup = def.render(host as unknown as HTMLElement);
        let openState = false;
        return {
          open() { openState = true; },
          close() { openState = false; },
          get open_() { return openState; },
          dispose() {
            if (typeof cleanup === "function") cleanup();
            else cleanup?.dispose?.();
            host.remove();
          },
        };
      },
    },
  });

  try {
    await runtime.activate(null, {
      id: "thirdparty.cmd-sandbox",
      version: "1.0.0",
      token: "{{SECRET_cmd12345}}",
      granted: ["ui:entry", "ui:right-panel", "commands"],
      executionMode: "sandbox",
      frameSource: `export function mount(ctx, root) { root.textContent = "cmd-popout:" + ctx.entryId; }`,
      contributes: {
        entries: [{ id: "main-panel", title: "命令沙箱", slot: "right-panel" }],
        commands: [{ id: "thirdparty.cmd-sandbox.open", title: "打开命令沙箱" }],
      },
    });
    await waitTick(25);
    assert.deepEqual(registeredCommands, ["thirdparty.cmd-sandbox.open"]);
    assert.equal(rightPanelContainer.querySelectorAll("iframe").length, 1);
    assert.equal(mountedEnvs[mountedEnvs.length - 1]!.rootEl.textContent, "cmd-popout:main-panel");
  } finally {
    runtime.dispose();
  }
});

test("sandbox report.ready waits for first successful iframe mount and first-mount failure triggers fatal rollback report", async () => {
  const doc = new FakeDocument();
  const parentWindow = new FakeWindow();
  attachAutoIframeHost(doc, parentWindow);
  const rightPanelContainer = doc.createElement("div");
  doc.body.append(rightPanelContainer);

  const entries = new Map<string, { open(): unknown }>();
  const readyCalls: Array<Record<string, unknown>> = [];
  const errorCalls: Array<Record<string, unknown>> = [];
  const runtime = createPluginRuntime({
    slots: {},
    surface: "host",
    request: async (path, body) => {
      if (path === "/plugin-runtime/report.ready") {
        readyCalls.push((body as Record<string, unknown>) ?? {});
      } else if (path === "/plugin-runtime/report.error") {
        errorCalls.push((body as Record<string, unknown>) ?? {});
      }
      return { value: { ok: true } };
    },
    document: doc as unknown as Document,
    theme: makeDarkTheme,
    entryHost: {
      register(pluginId, def) {
        const key = `${pluginId}:${def.id}`;
        entries.set(key, def);
        return { dispose: () => entries.delete(key) };
      },
    },
    rightPanelHost: {
      mount(_pluginId, def) {
        const host = doc.createElement("div");
        rightPanelContainer.append(host);
        const cleanup = def.render(host as unknown as HTMLElement);
        let openState = false;
        return {
          open() { openState = true; },
          close() { openState = false; },
          get open_() { return openState; },
          dispose() {
            if (typeof cleanup === "function") cleanup();
            else cleanup?.dispose?.();
            host.remove();
          },
        };
      },
    },
  });

  try {
    // 1. Entry-only sandbox plugin: activate() must NOT emit report.ready before first panel mount.
    await runtime.activate(null, {
      id: "thirdparty.deferred-ready",
      version: "1.0.1",
      revision: 42,
      token: "{{SECRET_defready}}",
      granted: ["ui:entry", "ui:right-panel"],
      executionMode: "sandbox",
      frameSource: `export function mount(ctx, root) { root.textContent = "ready-ok"; }`,
      contributes: {
        entries: [{ id: "main-panel", title: "延迟就绪", slot: "right-panel" }],
      },
    });
    await waitTick(25);
    assert.equal(readyCalls.length, 0, "report.ready must NOT fire before sandbox iframe mounts");

    const entry = entries.get("thirdparty.deferred-ready:main-panel");
    assert.ok(entry);
    entry.open();
    await waitTick(35);
    assert.equal(readyCalls.length, 1, "report.ready must fire once first sandbox iframe finishes mounting");

    // 2. Broken sandbox update: first open throws -> must report fatal error and never report.ready.
    await runtime.activate(null, {
      id: "thirdparty.broken-update",
      version: "1.0.2",
      revision: 99,
      token: "{{SECRET_badupdt1}}",
      granted: ["ui:entry", "ui:right-panel"],
      executionMode: "sandbox",
      frameSource: `export function mount() { throw new Error("first mount boom"); }`,
      contributes: {
        entries: [{ id: "broken-panel", title: "故障面板", slot: "right-panel" }],
      },
    });
    await waitTick(20);
    assert.equal(readyCalls.length, 1, "broken sandbox update must not emit report.ready on activate");
    entries.get("thirdparty.broken-update:broken-panel")?.open();
    await waitTick(35);
    assert.equal(readyCalls.length, 1, "broken sandbox update must never emit report.ready");
    assert.ok(
      errorCalls.some(call => (call.params as { fatal?: boolean } | undefined)?.fatal === true),
      "first sandbox mount failure must report fatal=true so core rolls back pending update",
    );
  } finally {
    runtime.dispose();
  }
});

test("sandbox rejects post-init navigation and enforces concurrent RPC limit", async () => {
  const doc = new FakeDocument();
  const parentWindow = new FakeWindow();
  const container = doc.createElement("div");
  doc.body.append(container);

  let capturedPort2: MessagePort | null = null;
  const fakeIframeWindow = {
    postMessage(msg: unknown, _origin: string, transfer: MessagePort[]) {
      if ((msg as { type?: string })?.type === "ekdp:init") {
        capturedPort2 = transfer[0] ?? null;
      }
    },
  };
  const origCreate = doc.createElement.bind(doc);
  doc.createElement = (tag: string) => {
    const el = origCreate(tag);
    if (tag === "iframe") {
      (el as unknown as { contentWindow: unknown }).contentWindow = fakeIframeWindow;
    }
    return el;
  };

  const faults: Error[] = [];
  const { ctx } = makeFakeContext({
    id: "thirdparty.rpc-limit",
    granted: ["metrics:read"],
    request: () => new Promise(() => {}),
  });

  const handle = mountSandboxFrame({
    container: container as unknown as HTMLElement,
    frameSource: "export function mount() {}",
    plugin: ctx.plugin,
    slot: "right-panel",
    granted: ["metrics:read"],
    theme: makeDarkTheme(),
    context: ctx,
    readyTimeoutMs: 0,
    onFault: err => faults.push(err),
    document: doc as unknown as Document,
    window: parentWindow as unknown as Window,
  });

  try {
    const nonceMatch = /var HANDSHAKE_NONCE = "([^"]+)";/.exec(handle.iframe.srcdoc);
    assert.ok(nonceMatch?.[1]);
    parentWindow.dispatch({
      type: "message",
      data: { type: "ekdp:boot", nonce: nonceMatch[1] },
      source: fakeIframeWindow,
    });
    assert.ok(capturedPort2);
    const port2: MessagePort = capturedPort2;
    port2.start?.();

    const overflowResult = await new Promise<{ ok: boolean; error?: { code?: string; status?: number } }>(resolve => {
      port2.addEventListener("message", ev => {
        if (ev.data?.type === "ekdp:rpc-result" && ev.data?.callId === "call-33") {
          resolve(ev.data);
        }
      });
      for (let i = 1; i <= 33; i += 1) {
        port2.postMessage({
          type: "ekdp:rpc",
          callId: `call-${i}`,
          method: "core.request",
          params: { action: "cache.summary", params: {} },
        });
      }
    });
    assert.equal(overflowResult.ok, false);
    assert.equal(overflowResult.error?.status, 429);
    assert.equal(overflowResult.error?.code, "PLUGIN_SANDBOX_RPC_LIMIT");

    // The FIRST load event is the normal srcdoc completion and must not fault.
    (handle.iframe as unknown as FakeElement).dispatchEvent({
      type: "load",
      preventDefault() {},
      stopPropagation() {},
    });
    assert.equal(faults.length, 0, "initial srcdoc load must never fault");
    assert.equal((handle.iframe as unknown as FakeElement).isConnected, true);

    // A SECOND load event after the initial one is an unauthorized navigation.
    (handle.iframe as unknown as FakeElement).dispatchEvent({
      type: "load",
      preventDefault() {},
      stopPropagation() {},
    });
    assert.ok(faults.some(err => (err as PluginError).code === "PLUGIN_SANDBOX_NAVIGATED"));
    // Fault -> dispose waits for the frame ACK or the 50ms deadline before
    // removing the iframe, so give the deadline a moment to elapse.
    await waitTick(60);
    assert.equal((handle.iframe as unknown as FakeElement).isConnected, false);
  } finally {
    handle.dispose();
  }
});

// --- 8. Handshake & load state machine: boot-before-load, second boot, timeout ---

test("sandbox handshake tolerates ekdp:boot before the initial load event and stays mounted", async () => {
  // Browser order: srcdoc scripts run (ekdp:boot) BEFORE the iframe load event.
  // The first load event must then resolve normally, not fault.
  const doc = new FakeDocument();
  const parentWindow = new FakeWindow();
  const { mountedEnvs } = attachAutoIframeHost(doc, parentWindow);
  const container = doc.createElement("div");
  doc.body.append(container);
  const { ctx } = makeFakeContext({ id: "thirdparty.boot-order", granted: [] });

  const handle = mountSandboxFrame({
    container: container as unknown as HTMLElement,
    frameSource: `export function mount(ctx, root) { root.textContent = "boot-order-ok"; }`,
    plugin: ctx.plugin,
    slot: "right-panel",
    granted: [],
    theme: makeDarkTheme(),
    context: ctx,
    document: doc as unknown as Document,
    window: parentWindow as unknown as Window,
  });

  try {
    // The simulated iframe boots the srcdoc scripts when appended (boot fires
    // before any load event). ready resolves on ekdp:mounted.
    await handle.ready;
    assert.equal(mountedEnvs[0]!.rootEl.textContent, "boot-order-ok");

    // The browser's normal initial load event now fires AFTER boot+mount.
    (handle.iframe as unknown as FakeElement).dispatchEvent({
      type: "load",
      preventDefault() {},
      stopPropagation() {},
    });
    await waitTick(10);
    assert.equal((handle.iframe as unknown as FakeElement).isConnected, true, "initial load must not dispose the iframe");
    assert.equal(mountedEnvs[0]!.rootEl.textContent, "boot-order-ok", "iframe must stay mounted");
  } finally {
    handle.dispose();
  }
});

test("a second ekdp:boot after init is an unauthorized navigation and faults with PLUGIN_SANDBOX_NAVIGATED", async () => {
  const doc = new FakeDocument();
  const parentWindow = new FakeWindow();
  const container = doc.createElement("div");
  doc.body.append(container);

  const fakeIframeWindow = { postMessage() {} };
  const origCreate = doc.createElement.bind(doc);
  doc.createElement = (tag: string) => {
    const el = origCreate(tag);
    if (tag === "iframe") {
      (el as unknown as { contentWindow: unknown }).contentWindow = fakeIframeWindow;
    }
    return el;
  };

  const faults: Error[] = [];
  const { ctx } = makeFakeContext({ id: "thirdparty.reboot", granted: [] });
  const handle = mountSandboxFrame({
    container: container as unknown as HTMLElement,
    frameSource: "export function mount() {}",
    plugin: ctx.plugin,
    slot: "right-panel",
    granted: [],
    theme: makeDarkTheme(),
    context: ctx,
    readyTimeoutMs: 0,
    onFault: err => faults.push(err),
    document: doc as unknown as Document,
    window: parentWindow as unknown as Window,
  });

  try {
    const nonceMatch = /var HANDSHAKE_NONCE = "([^"]+)";/.exec(handle.iframe.srcdoc);
    assert.ok(nonceMatch?.[1]);
    const bootMessage = { type: "ekdp:boot", nonce: nonceMatch[1] };
    parentWindow.dispatch({ type: "message", data: bootMessage, source: fakeIframeWindow });
    assert.equal(faults.length, 0);

    // Second boot from the same frame: the srcdoc re-executed.
    parentWindow.dispatch({ type: "message", data: bootMessage, source: fakeIframeWindow });
    assert.ok(faults.some(err => (err as PluginError).code === "PLUGIN_SANDBOX_NAVIGATED"));
    // Fault -> dispose removes the iframe after the ACK wait or the 50ms deadline.
    await waitTick(60);
    assert.equal((handle.iframe as unknown as FakeElement).isConnected, false, "iframe must be disposed after a second boot");
  } finally {
    handle.dispose();
  }
});

test("readyTimeoutMs expiry faults with PLUGIN_SANDBOX_TIMEOUT and rolls the iframe back", async () => {
  const doc = new FakeDocument();
  const parentWindow = new FakeWindow();
  const container = doc.createElement("div");
  doc.body.append(container);

  const faults: Error[] = [];
  const { ctx } = makeFakeContext({ id: "thirdparty.timeout", granted: [] });
  const handle = mountSandboxFrame({
    container: container as unknown as HTMLElement,
    frameSource: "export function mount() {}",
    plugin: ctx.plugin,
    slot: "right-panel",
    granted: [],
    theme: makeDarkTheme(),
    context: ctx,
    readyTimeoutMs: 25,
    onFault: err => faults.push(err),
    document: doc as unknown as Document,
    window: parentWindow as unknown as Window,
  });

  try {
    await assert.rejects(handle.ready, (err: unknown) => {
      return err instanceof PluginError && err.code === "PLUGIN_SANDBOX_TIMEOUT";
    });
    await waitTick(10);
    assert.ok(faults.some(err => (err as PluginError).code === "PLUGIN_SANDBOX_TIMEOUT"));
    assert.equal((handle.iframe as unknown as FakeElement).isConnected, false, "timed-out iframe must be removed");
  } finally {
    handle.dispose();
  }
});

// --- 9. Duplicate in-flight callId & AbortSignal propagation -----------------

test("duplicate in-flight callId is rejected without displacing the original RPC", async () => {
  const doc = new FakeDocument();
  const parentWindow = new FakeWindow();
  const container = doc.createElement("div");
  doc.body.append(container);

  let capturedPort2: MessagePort | null = null;
  const fakeIframeWindow = {
    postMessage(msg: unknown, _origin: string, transfer: MessagePort[]) {
      if ((msg as { type?: string })?.type === "ekdp:init") {
        capturedPort2 = transfer[0] ?? null;
      }
    },
  };
  const origCreate = doc.createElement.bind(doc);
  doc.createElement = (tag: string) => {
    const el = origCreate(tag);
    if (tag === "iframe") {
      (el as unknown as { contentWindow: unknown }).contentWindow = fakeIframeWindow;
    }
    return el;
  };

  const slowCoreRequests: Array<() => void> = [];
  const { ctx } = makeFakeContext({
    id: "thirdparty.dupe-id",
    granted: ["metrics:read"],
    request: () => new Promise(resolve => {
      slowCoreRequests.push(() => resolve({ value: { ok: true } }));
    }),
  });

  const handle = mountSandboxFrame({
    container: container as unknown as HTMLElement,
    frameSource: "export function mount() {}",
    plugin: ctx.plugin,
    slot: "right-panel",
    granted: ["metrics:read"],
    theme: makeDarkTheme(),
    context: ctx,
    readyTimeoutMs: 0,
    document: doc as unknown as Document,
    window: parentWindow as unknown as Window,
  });

  try {
    const nonceMatch = /var HANDSHAKE_NONCE = "([^"]+)";/.exec(handle.iframe.srcdoc);
    assert.ok(nonceMatch?.[1]);
    parentWindow.dispatch({
      type: "message",
      data: { type: "ekdp:boot", nonce: nonceMatch[1] },
      source: fakeIframeWindow,
    });
    assert.ok(capturedPort2);
    const port2: MessagePort = capturedPort2;
    port2.start?.();

    const waitForResult = () =>
      new Promise<{ ok: boolean; error?: { code?: string; status?: number } }>(resolve => {
        const onMsg = (ev: MessageEvent) => {
          if (ev.data?.type === "ekdp:rpc-result" && ev.data?.callId === "same-id") {
            port2.removeEventListener("message", onMsg);
            resolve(ev.data);
          }
        };
        port2.addEventListener("message", onMsg);
      });

    // The original call stays in flight; the host request has been made.
    port2.postMessage({
      type: "ekdp:rpc",
      callId: "same-id",
      method: "core.request",
      params: { action: "cache.summary", params: {} },
    });
    await waitTick(10);
    assert.ok(slowCoreRequests.length >= 1, "original call must reach the host");

    // Duplicate callId while the first is in flight: rejected with 400 and the
    // original entry stays untouched.
    const duplicateReply = waitForResult();
    port2.postMessage({
      type: "ekdp:rpc",
      callId: "same-id",
      method: "core.request",
      params: { action: "cache.summary", params: {} },
    });
    const dupAnswer = await duplicateReply;
    assert.equal(dupAnswer.ok, false);
    assert.equal(dupAnswer.error?.status, 400);
    assert.equal(dupAnswer.error?.code, "PLUGIN_RPC_DUPLICATE_ID");
    assert.equal(slowCoreRequests.length, 1, "duplicate must not dispatch a second host call");
  } finally {
    handle.dispose();
    port2Close(capturedPort2);
  }
});

function port2Close(port: MessagePort | null): void {
  try {
    port?.close();
  } catch {}
}

test("AbortSignal reaches options.request / bridge.call and cancels in-flight host RPCs on dispose", async () => {
  const doc = new FakeDocument();
  const parentWindow = new FakeWindow();
  const container = doc.createElement("div");
  doc.body.append(container);

  let capturedPort2: MessagePort | null = null;
  const fakeIframeWindow = {
    postMessage(msg: unknown, _origin: string, transfer: MessagePort[]) {
      if ((msg as { type?: string })?.type === "ekdp:init") {
        capturedPort2 = transfer[0] ?? null;
      }
    },
  };
  const origCreate = doc.createElement.bind(doc);
  doc.createElement = (tag: string) => {
    const el = origCreate(tag);
    if (tag === "iframe") {
      (el as unknown as { contentWindow: unknown }).contentWindow = fakeIframeWindow;
    }
    return el;
  };

  const observedSignals: Array<{ aborted: boolean; hadSignal: boolean }> = [];
  const releasedSignals: Array<{ aborted: boolean }> = [];
  let releaseCore!: () => void;
  const { ctx } = makeFakeContext({
    id: "thirdparty.signal",
    granted: ["metrics:read"],
    request: (path: string, body: unknown, callOptions?: { signal?: AbortSignal }) => {
      observedSignals.push({ aborted: Boolean(callOptions?.signal?.aborted), hadSignal: Boolean(callOptions?.signal) });
      if (callOptions?.signal) {
        const signal = callOptions.signal;
        signal.addEventListener("abort", () => {
          releasedSignals.push({ aborted: signal.aborted });
        }, { once: true });
      }
      return new Promise(resolve => {
        releaseCore = () => resolve({ value: { ok: true } });
      });
    },
  });

  const handle = mountSandboxFrame({
    container: container as unknown as HTMLElement,
    frameSource: "export function mount() {}",
    plugin: ctx.plugin,
    slot: "right-panel",
    granted: ["metrics:read"],
    theme: makeDarkTheme(),
    context: ctx,
    readyTimeoutMs: 0,
    document: doc as unknown as Document,
    window: parentWindow as unknown as Window,
  });

  try {
    const nonceMatch = /var HANDSHAKE_NONCE = "([^"]+)";/.exec(handle.iframe.srcdoc);
    assert.ok(nonceMatch?.[1]);
    parentWindow.dispatch({
      type: "message",
      data: { type: "ekdp:boot", nonce: nonceMatch[1] },
      source: fakeIframeWindow,
    });
    const port2 = (capturedPort2 ?? null) as MessagePort | null;
    assert.ok(port2);
    port2.start?.();

    port2.postMessage({
      type: "ekdp:rpc",
      callId: "sig-1",
      method: "core.request",
      params: { action: "cache.summary", params: {} },
    });
    await waitTick(10);
    assert.equal(observedSignals.length, 1, "host request must be made through options.request");
    assert.equal(observedSignals[0]!.hadSignal, true, "options.request must receive an AbortSignal");
    assert.equal(observedSignals[0]!.aborted, false, "signal starts un-aborted");

    // Disposing aborts the signal while the RPC is in flight.
    handle.dispose();
    await waitTick(10);
    assert.ok(releasedSignals.some(entry => entry.aborted), "dispose must abort the forwarded signal");
    // The in-flight host request never resolves after dispose; nothing may be
    // posted back to a dead sandbox. The port answering anything for sig-1
    // would be a stale result.
    const stale = await Promise.race([
      new Promise<string>(resolve => {
        port2.addEventListener("message", ev => {
          if (ev.data?.type === "ekdp:rpc-result" && ev.data?.callId === "sig-1") {
            resolve(JSON.stringify(ev.data));
          }
        });
      }),
      waitTick(60).then(() => "no-stale-result"),
    ]);
    assert.equal(stale, "no-stale-result", "disposed sandbox must never answer the aborted RPC");
  } finally {
    port2Close(capturedPort2);
  }
});

// --- 10. dispose() waits for ekdp:disposed ACK before removing the iframe ----

test("dispose() keeps the iframe attached until the ekdp:disposed ACK, then removes it", async () => {
  const doc = new FakeDocument();
  const parentWindow = new FakeWindow();
  const container = doc.createElement("div");
  doc.body.append(container);

  let capturedPort2: MessagePort | null = null;
  const fakeIframeWindow = {
    postMessage(msg: unknown, _origin: string, transfer: MessagePort[]) {
      if ((msg as { type?: string })?.type === "ekdp:init") {
        capturedPort2 = transfer[0] ?? null;
      }
    },
  };
  const origCreate = doc.createElement.bind(doc);
  doc.createElement = (tag: string) => {
    const el = origCreate(tag);
    if (tag === "iframe") {
      (el as unknown as { contentWindow: unknown }).contentWindow = fakeIframeWindow;
    }
    return el;
  };

  const { ctx } = makeFakeContext({ id: "thirdparty.ack", granted: [] });
  const handle = mountSandboxFrame({
    container: container as unknown as HTMLElement,
    frameSource: "export function mount() {}",
    plugin: ctx.plugin,
    slot: "right-panel",
    granted: [],
    theme: makeDarkTheme(),
    context: ctx,
    readyTimeoutMs: 0,
    document: doc as unknown as Document,
    window: parentWindow as unknown as Window,
  });

  try {
    const nonceMatch = /var HANDSHAKE_NONCE = "([^"]+)";/.exec(handle.iframe.srcdoc);
    assert.ok(nonceMatch?.[1]);
    parentWindow.dispatch({
      type: "message",
      data: { type: "ekdp:boot", nonce: nonceMatch[1] },
      source: fakeIframeWindow,
    });
    const port2 = (capturedPort2 ?? null) as MessagePort | null;
    assert.ok(port2);
    port2.start?.();

    handle.dispose();
    await waitTick(5);
    assert.equal((handle.iframe as unknown as FakeElement).isConnected, true, "iframe stays attached while the ACK is pending");

    // The frame ACKs: removal happens without waiting for the 50ms deadline.
    port2.postMessage({ type: "ekdp:disposed" });
    await waitTick(5);
    assert.equal((handle.iframe as unknown as FakeElement).isConnected, false, "iframe is removed once the ACK arrives");
  } finally {
    port2Close(capturedPort2);
  }
});

test("dispose() without an ACK removes the iframe at the 50ms deadline", async () => {
  const doc = new FakeDocument();
  const parentWindow = new FakeWindow();
  const container = doc.createElement("div");
  doc.body.append(container);

  const fakeIframeWindow = { postMessage() {} };
  const origCreate = doc.createElement.bind(doc);
  doc.createElement = (tag: string) => {
    const el = origCreate(tag);
    if (tag === "iframe") {
      (el as unknown as { contentWindow: unknown }).contentWindow = fakeIframeWindow;
    }
    return el;
  };

  const { ctx } = makeFakeContext({ id: "thirdparty.ack-deadline", granted: [] });
  const handle = mountSandboxFrame({
    container: container as unknown as HTMLElement,
    frameSource: "export function mount() {}",
    plugin: ctx.plugin,
    slot: "right-panel",
    granted: [],
    theme: makeDarkTheme(),
    context: ctx,
    readyTimeoutMs: 0,
    document: doc as unknown as Document,
    window: parentWindow as unknown as Window,
  });

  const nonceMatch = /var HANDSHAKE_NONCE = "([^"]+)";/.exec(handle.iframe.srcdoc);
  assert.ok(nonceMatch?.[1]);
  parentWindow.dispatch({
    type: "message",
    data: { type: "ekdp:boot", nonce: nonceMatch[1] },
    source: fakeIframeWindow,
  });

  handle.dispose();
  await waitTick(5);
  assert.equal((handle.iframe as unknown as FakeElement).isConnected, true);
  await waitTick(60);
  assert.equal((handle.iframe as unknown as FakeElement).isConnected, false, "50ms deadline removes the iframe when no ACK arrives");

  // dispose() stays idempotent.
  handle.dispose();
  assert.equal((handle.iframe as unknown as FakeElement).isConnected, false);
});

// --- 11. ctx.sessions.open capability ----------------------------------------

test("sandbox ctx.sessions.open runs through sessions:read and switches the official session", async () => {
  const doc = new FakeDocument();
  const parentWindow = new FakeWindow();
  const { mountedEnvs } = attachAutoIframeHost(doc, parentWindow);
  const container = doc.createElement("div");
  doc.body.append(container);

  const openedSessions: string[] = [];
  const coreCalls: Array<{ action: string; params: unknown }> = [];
  const { ctx } = makeFakeContext({
    id: "thirdparty.sessions-open",
    granted: ["sessions:read"],
    request: async (path, body) => {
      const action = path.replace("/plugin-runtime/", "");
      const params = ((body as { params?: Record<string, unknown> })?.params ?? {}) as Record<string, unknown>;
      coreCalls.push({ action, params });
      if (action === "sessions.open") {
        return { value: { id: String(params.id ?? ""), opened: true } };
      }
      return { value: { ok: true } };
    },
  });
  (ctx as PluginContext).sessions = {
    approve: async () => ({}),
    abort: async () => ({}),
    async open(sessionId: string) {
      const answer = await (ctx.core.request as (a: string, p?: unknown) => Promise<{ id: string }>)("sessions.open", { id: sessionId });
      openedSessions.push(answer.id);
    },
    activeId: () => "sess-active-1",
    history: async () => ({
      sessionId: "", agentId: "main", messages: [], approvals: [], hasMore: false, nextBefore: null, pageSize: 50,
    }),
    watch: async () => ({ watching: true, sessionId: "" }),
    unwatch: async () => ({ watching: false, sessionId: "" }),
    prompts: async () => ({}),
    wait: async () => ({}),
    continue: async () => ({}),
  };

  const frameSource = `
    export async function mount(ctx, root) {
      const results = {};
      try {
        const answer = await ctx.sessions.open("sess-42");
        results.opened = { opened: answer.opened, id: answer.id };
      } catch (err) {
        results.opened = { error: err.code, status: err.status };
      }
      root.dataset.results = JSON.stringify(results);
    }
  `;

  const handle = mountSandboxFrame({
    container: container as unknown as HTMLElement,
    frameSource,
    plugin: ctx.plugin,
    slot: "right-panel",
    granted: ["sessions:read"],
    theme: makeDarkTheme(),
    context: ctx,
    document: doc as unknown as Document,
    window: parentWindow as unknown as Window,
  });

  try {
    await handle.ready;
    await waitTick(20);
    const parsed = JSON.parse(mountedEnvs[0]!.rootEl.dataset.results);
    assert.deepEqual(parsed.opened, { opened: true, id: "sess-42" });
    assert.ok(
      coreCalls.some(call => call.action === "sessions.open" && (call.params as { id?: string }).id === "sess-42"),
      "host must call core sessions.open with the requested id",
    );
    assert.deepEqual(openedSessions, ["sess-42"], "runtime ctx.sessions.open must switch the official session");
  } finally {
    handle.dispose();
  }
});

test("sandbox ctx.sessions.open is denied without sessions:read", async () => {
  const doc = new FakeDocument();
  const parentWindow = new FakeWindow();
  const { mountedEnvs } = attachAutoIframeHost(doc, parentWindow);
  const container = doc.createElement("div");
  doc.body.append(container);

  const { ctx } = makeFakeContext({ id: "thirdparty.sessions-denied", granted: [] });

  const frameSource = `
    export async function mount(ctx, root) {
      const results = {};
      try {
        await ctx.sessions.open("sess-1");
        results.denied = "UNEXPECTED_OK";
      } catch (err) {
        results.denied = { code: err.code, status: err.status };
      }
      root.dataset.results = JSON.stringify(results);
    }
  `;

  const handle = mountSandboxFrame({
    container: container as unknown as HTMLElement,
    frameSource,
    plugin: ctx.plugin,
    slot: "right-panel",
    granted: [],
    theme: makeDarkTheme(),
    context: ctx,
    document: doc as unknown as Document,
    window: parentWindow as unknown as Window,
  });

  try {
    await handle.ready;
    await waitTick(20);
    const parsed = JSON.parse(mountedEnvs[0]!.rootEl.dataset.results);
    assert.deepEqual(parsed.denied, { code: "PLUGIN_CAPABILITY_DENIED", status: 403 });
  } finally {
    handle.dispose();
  }
});

// --- 12. ctx.ui.exportTextFile (raw-RPC: no simulated frame module needed) ----

interface RawSandboxHarnessOptions {
  id: string;
  containerEl: FakeElement;
  doc: FakeDocument;
  parentWindow: FakeWindow;
  context: PluginContext;
  granted?: readonly string[];
  exportRevokeDelayMs?: number;
  exportTextFile?: SandboxExportHookInput["exportTextFile"];
  copyText?: SandboxCopyHookInput["copyText"];
  authorizeUserAction?: SandboxUserActionGateInput["authorizeUserAction"];
  createElementOverride?: (tag: string, base: (tag: string) => FakeElement) => FakeElement;
}

interface SandboxExportHookInput {
  exportTextFile?: (input: { filename: string; content: string; mimeType: string }) => Promise<void> | void;
}

interface SandboxCopyHookInput {
  copyText?: (text: string) => Promise<void> | void;
}

interface SandboxUserActionGateInput {
  authorizeUserAction?: (request: {
    action: "exportTextFile" | "copyText";
    pluginId: string;
    iframe: HTMLIFrameElement;
    signal?: AbortSignal;
    filename?: string;
    mimeType?: string;
    bytes: number;
  }) => Promise<boolean> | boolean;
}

function setupRawSandboxHarness(options: RawSandboxHarnessOptions): {
  readonly iframe: HTMLIFrameElement;
  boot(): void;
  rpc(method: string, params: Record<string, unknown>, callId: string): Promise<{ ok: boolean; value?: unknown; error?: { code?: string; status?: number; message?: string } }>;
  close(): void;
} {
  const { doc, parentWindow, containerEl } = options;
  let capturedPort2: MessagePort | null = null;
  const fakeIframeWindow = {
    postMessage(msg: unknown, _origin: string, transfer: MessagePort[]) {
      if ((msg as { type?: string })?.type === "ekdp:init") {
        capturedPort2 = transfer[0] ?? null;
      }
    },
  };
  const origCreate = doc.createElement.bind(doc);
  doc.createElement = (tag: string) => {
    const el = options.createElementOverride
      ? options.createElementOverride(tag, origCreate)
      : origCreate(tag);
    if (tag === "iframe") {
      (el as unknown as { contentWindow: unknown }).contentWindow = fakeIframeWindow;
    }
    return el;
  };

  const handle = mountSandboxFrame({
    container: containerEl as unknown as HTMLElement,
    frameSource: "export function mount() {}",
    plugin: options.context.plugin,
    slot: "right-panel",
    granted: [...(options.granted ?? [])],
    theme: makeDarkTheme(),
    context: options.context,
    readyTimeoutMs: 0,
    ...(options.exportRevokeDelayMs !== undefined ? { exportRevokeDelayMs: options.exportRevokeDelayMs } : {}),
    ...(options.exportTextFile ? { exportTextFile: options.exportTextFile } : {}),
    ...(options.copyText ? { copyText: options.copyText } : {}),
    ...(options.authorizeUserAction ? { authorizeUserAction: options.authorizeUserAction } : {}),
    document: doc as unknown as Document,
    window: parentWindow as unknown as Window,
  });

  let port2: MessagePort | null = null;
  return {
    get iframe() {
      return handle.iframe;
    },
    boot() {
      const nonceMatch = /var HANDSHAKE_NONCE = "([^"]+)";/.exec(handle.iframe.srcdoc);
      assert.ok(nonceMatch?.[1], "srcdoc must embed a handshake nonce");
      parentWindow.dispatch({
        type: "message",
        data: { type: "ekdp:boot", nonce: nonceMatch[1] },
        source: fakeIframeWindow,
      });
      assert.ok(capturedPort2, "init must have transferred port2");
      port2 = capturedPort2;
      port2.start?.();
    },
    rpc(method, params, callId) {
      const active = port2 as MessagePort;
      return new Promise(resolve => {
        const onMsg = (ev: MessageEvent) => {
          if (ev.data?.type === "ekdp:rpc-result" && ev.data?.callId === callId) {
            active.removeEventListener("message", onMsg);
            resolve(ev.data);
          }
        };
        active.addEventListener("message", onMsg);
        active.postMessage({ type: "ekdp:rpc", callId, method, params });
      });
    },
    close() {
      try {
        handle.dispose();
      } finally {
        try {
          port2?.close();
        } catch {}
      }
    },
  };
}

test("sandbox ctx.ui.exportTextFile exports via the host document with MIME allowlist and filename sanitization", async () => {
  const doc = new FakeDocument();
  const parentWindow = new FakeWindow();
  const container = doc.createElement("div");
  doc.body.append(container);

  const realCreateObjectURL = URL.createObjectURL;
  const realRevokeObjectURL = URL.revokeObjectURL;
  const createdUrls: string[] = [];
  const revokedUrls: string[] = [];
  let objectUrlSeq = 0;
  const clickedAnchors: Array<{ download: string; href: string; rel: string }> = [];

  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    writable: true,
    value: (blob: unknown) => {
      void blob;
      const url = `blob:fake-${++objectUrlSeq}`;
      createdUrls.push(url);
      return url;
    },
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    writable: true,
    value: (url: string) => {
      revokedUrls.push(url);
    },
  });

  const { ctx } = makeFakeContext({ id: "thirdparty.export", granted: [] });

  const harness = setupRawSandboxHarness({
    id: "thirdparty.export",
    doc,
    parentWindow,
    containerEl: container,
    context: ctx,
    granted: [],
    exportRevokeDelayMs: 30,
    authorizeUserAction: () => true,
    createElementOverride: (tag, base) => {
      const el = base(tag);
      if (tag.toLowerCase() === "a") {
        (el as unknown as { click: () => void }).click = () => {
          clickedAnchors.push({
            download: el.getAttribute("download") ?? "",
            href: el.getAttribute("href") ?? "",
            rel: el.getAttribute("rel") ?? "",
          });
        };
      }
      return el;
    },
  });

  try {
    harness.boot();
    const ok = await harness.rpc(
      "ui.exportTextFile",
      { filename: "../..//reports\\\\Q4 汇总\n.xlsx", content: "# Hello\n", mimeType: "text/markdown" },
      "exp-ok",
    );
    assert.equal(ok.ok, true);
    assert.deepEqual(ok.value, { exported: true, filename: "Q4 汇总.xlsx", mimeType: "text/markdown" });

    const mime = await harness.rpc(
      "ui.exportTextFile",
      { filename: "evil.html", content: "<script>", mimeType: "text/html" },
      "exp-mime",
    );
    assert.equal(mime.ok, false);
    assert.equal(mime.error?.status, 400);
    assert.equal(mime.error?.code, "PLUGIN_EXPORT_MIME_DENIED");

    const size = await harness.rpc(
      "ui.exportTextFile",
      { filename: "x.bin", content: "A".repeat(4 * 1024 * 1024 + 1) },
      "exp-size",
    );
    assert.equal(size.ok, false);
    assert.equal(size.error?.status, 413);
    assert.equal(size.error?.code, "PLUGIN_EXPORT_TOO_LARGE");

    const defaulted = await harness.rpc("ui.exportTextFile", { filename: "", content: "plain" }, "exp-default");
    assert.equal(defaulted.ok, true);
    assert.equal((defaulted.value as { filename: string }).filename, "export.txt", "empty filename falls back to export.txt");
    assert.equal((defaulted.value as { mimeType: string }).mimeType, "text/plain", "missing mimeType defaults to text/plain");

    assert.equal(clickedAnchors.length, 2, "two successful exports clicked one anchor each");
    for (const anchor of clickedAnchors) {
      assert.equal(anchor.rel, "noopener");
      assert.match(anchor.href, /^blob:fake-\d+$/);
    }
    assert.equal(clickedAnchors[0]!.download, "Q4 汇总.xlsx");
    assert.equal(clickedAnchors[1]!.download, "export.txt");
    assert.equal(createdUrls.length, 2);

    await waitTick(60);
    assert.deepEqual(revokedUrls.sort(), [...createdUrls].sort(), "every object URL must be revoked after the revoke delay");
  } finally {
    harness.close();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, writable: true, value: realCreateObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, writable: true, value: realRevokeObjectURL });
  }
});

test("dispose() revokes object URLs that are still waiting inside the revoke timer", async () => {
  const doc = new FakeDocument();
  const parentWindow = new FakeWindow();
  const container = doc.createElement("div");
  doc.body.append(container);

  const realCreateObjectURL = URL.createObjectURL;
  const realRevokeObjectURL = URL.revokeObjectURL;
  const createdUrls: string[] = [];
  const revokedUrls: string[] = [];
  let objectUrlSeq = 0;
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    writable: true,
    value: () => {
      const url = `blob:fake-${++objectUrlSeq}`;
      createdUrls.push(url);
      return url;
    },
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    writable: true,
    value: (url: string) => {
      revokedUrls.push(url);
    },
  });

  const { ctx } = makeFakeContext({ id: "thirdparty.export-revoke", granted: [] });
  const harness = setupRawSandboxHarness({
    id: "thirdparty.export-revoke",
    doc,
    parentWindow,
    containerEl: container,
    context: ctx,
    granted: [],
    exportRevokeDelayMs: 500,
    authorizeUserAction: () => true,
  });

  try {
    harness.boot();
    const ok = await harness.rpc("ui.exportTextFile", { filename: "a.txt", content: "x" }, "rev-1");
    assert.equal(ok.ok, true);
    assert.equal(createdUrls.length, 1);
    assert.equal(revokedUrls.length, 0, "revoke timer is still pending");
    harness.close();
    await waitTick(10);
    assert.deepEqual(revokedUrls, createdUrls, "dispose must revoke pending object URLs immediately");
  } finally {
    Object.defineProperty(URL, "createObjectURL", { configurable: true, writable: true, value: realCreateObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, writable: true, value: realRevokeObjectURL });
  }
});

test("exportTextFile via options.exportTextFile hook and 501 when the host document cannot export", async () => {
  // Hook path: the custom host hook receives the sanitized payload.
  {
    const doc = new FakeDocument();
    const parentWindow = new FakeWindow();
    const container = doc.createElement("div");
    doc.body.append(container);
    const hookCalls: Array<{ filename: string; content: string; mimeType: string }> = [];
    const { ctx } = makeFakeContext({ id: "thirdparty.export-hook", granted: [] });
    const harness = setupRawSandboxHarness({
      id: "thirdparty.export-hook",
      doc,
      parentWindow,
      containerEl: container,
      context: ctx,
      granted: [],
      authorizeUserAction: () => true,
      exportTextFile: input => {
        hookCalls.push(input);
      },
    });
    try {
      harness.boot();
      const ok = await harness.rpc(
        "ui.exportTextFile",
        { filename: "out.csv", content: "a,b", mimeType: "TEXT/CSV; charset=x" },
        "hook-1",
      );
      assert.equal(ok.ok, true);
      assert.deepEqual(hookCalls, [{ filename: "out.csv", content: "a,b", mimeType: "text/csv" }]);
    } finally {
      harness.close();
    }
  }

  // Host lacks URL.createObjectURL: must answer 501 instead of faking success.
  {
    const doc = new FakeDocument();
    const parentWindow = new FakeWindow();
    const container = doc.createElement("div");
    doc.body.append(container);
    const { ctx } = makeFakeContext({ id: "thirdparty.export-bare", granted: [] });
    const savedCreateObjectURL = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
    Object.defineProperty(URL, "createObjectURL", { configurable: true, writable: true, value: undefined });
    let harness: ReturnType<typeof setupRawSandboxHarness> | null = null;
    try {
      harness = setupRawSandboxHarness({
        id: "thirdparty.export-bare",
        doc,
        parentWindow,
        containerEl: container,
        context: ctx,
        granted: [],
        authorizeUserAction: () => true,
      });
      harness.boot();
      const answer = await harness.rpc("ui.exportTextFile", { filename: "a.txt", content: "x" }, "bare-1");
      assert.equal(answer.ok, false);
      assert.equal(answer.error?.status, 501);
      assert.equal(answer.error?.code, "PLUGIN_EXPORT_UNAVAILABLE");
    } finally {
      harness?.close();
      if (savedCreateObjectURL) Object.defineProperty(URL, "createObjectURL", savedCreateObjectURL);
      else delete (URL as unknown as Record<string, unknown>).createObjectURL;
    }
  }
});

// --- 13. ctx.ui.copyText (raw-RPC) ---------------------------------------------

test("sandbox ctx.ui.copyText uses the host clipboard and fails truthfully when unavailable", async () => {
  const savedNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");

  // 1. navigator.clipboard.writeText success path plus the 2Mi char limit.
  {
    const clipboardWrites: string[] = [];
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      writable: true,
      value: { clipboard: { writeText: async (text: string) => { clipboardWrites.push(text); } } },
    });
    const doc = new FakeDocument();
    const parentWindow = new FakeWindow();
    const container = doc.createElement("div");
    doc.body.append(container);
    const { ctx } = makeFakeContext({ id: "thirdparty.copy", granted: [] });
    const harness = setupRawSandboxHarness({
      id: "thirdparty.copy",
      doc,
      parentWindow,
      containerEl: container,
      context: ctx,
      granted: [],
      authorizeUserAction: () => true,
    });
    try {
      harness.boot();
      const copy = await harness.rpc("ui.copyText", { text: "hello 沙箱" }, "copy-1");
      assert.deepEqual(copy.value, { copied: true });
      const big = await harness.rpc("ui.copyText", { text: "x".repeat(2 * 1024 * 1024 + 1) }, "copy-big");
      assert.equal(big.ok, false);
      assert.equal(big.error?.code, "PLUGIN_COPY_TOO_LARGE");
      assert.equal(big.error?.status, 413);
      assert.deepEqual(clipboardWrites, ["hello 沙箱"]);
    } finally {
      harness.close();
      if (savedNavigator) Object.defineProperty(globalThis, "navigator", savedNavigator);
      else delete (globalThis as Record<string, unknown>).navigator;
    }
  }

  // 2. options.copyText hook path.
  {
    const doc = new FakeDocument();
    const parentWindow = new FakeWindow();
    const container = doc.createElement("div");
    doc.body.append(container);
    const hookTexts: string[] = [];
    const { ctx } = makeFakeContext({ id: "thirdparty.copy-hook", granted: [] });
    const harness = setupRawSandboxHarness({
      id: "thirdparty.copy-hook",
      doc,
      parentWindow,
      containerEl: container,
      context: ctx,
      granted: [],
      authorizeUserAction: () => true,
      copyText: text => {
        hookTexts.push(text);
      },
    });
    try {
      harness.boot();
      const ok = await harness.rpc("ui.copyText", { text: "hook-copy" }, "hook-1");
      assert.equal(ok.ok, true);
      assert.deepEqual(hookTexts, ["hook-copy"]);
    } finally {
      harness.close();
    }
  }

  // 3. execCommand fallback path when clipboard is absent.
  {
    Object.defineProperty(globalThis, "navigator", { configurable: true, writable: true, value: {} });
    const doc = new FakeDocument();
    const parentWindow = new FakeWindow();
    const container = doc.createElement("div");
    doc.body.append(container);
    let execCopyCalled = 0;
    const savedExec = (doc as unknown as { execCommand?: unknown }).execCommand;
    (doc as unknown as { execCommand: (command: string) => boolean }).execCommand = (command: string) => {
      if (command === "copy") {
        execCopyCalled += 1;
        return true;
      }
      return false;
    };
    const { ctx } = makeFakeContext({ id: "thirdparty.copy-exec", granted: [] });
    const harness = setupRawSandboxHarness({
      id: "thirdparty.copy-exec",
      doc,
      parentWindow,
      containerEl: container,
      context: ctx,
      granted: [],
      authorizeUserAction: () => true,
    });
    try {
      harness.boot();
      const copy = await harness.rpc("ui.copyText", { text: "exec-copy" }, "exec-1");
      assert.deepEqual(copy.value, { copied: true });
      assert.equal(execCopyCalled, 1, "execCommand copy fallback must run once");
    } finally {
      harness.close();
      (doc as unknown as { execCommand?: unknown }).execCommand = savedExec;
      if (savedNavigator) Object.defineProperty(globalThis, "navigator", savedNavigator);
      else delete (globalThis as Record<string, unknown>).navigator;
    }
  }

  // 4. Neither clipboard nor execCommand: truthful 501, never a fake success.
  {
    Object.defineProperty(globalThis, "navigator", { configurable: true, writable: true, value: {} });
    const doc = new FakeDocument();
    const parentWindow = new FakeWindow();
    const container = doc.createElement("div");
    doc.body.append(container);
    const { ctx } = makeFakeContext({ id: "thirdparty.copy-none", granted: [] });
    const harness = setupRawSandboxHarness({
      id: "thirdparty.copy-none",
      doc,
      parentWindow,
      containerEl: container,
      context: ctx,
      granted: [],
      authorizeUserAction: () => true,
    });
    try {
      harness.boot();
      const copy = await harness.rpc("ui.copyText", { text: "no-copy" }, "none-1");
      assert.equal(copy.ok, false);
      assert.equal(copy.error?.code, "PLUGIN_CLIPBOARD_UNAVAILABLE");
      assert.equal(copy.error?.status, 501);
    } finally {
      harness.close();
      if (savedNavigator) Object.defineProperty(globalThis, "navigator", savedNavigator);
      else delete (globalThis as Record<string, unknown>).navigator;
    }
  }
});

// --- 14. Stage 4 review regressions: user gesture gate, production AbortSignal, recovery:read ---

test("sandbox rejects unsolicited ui.exportTextFile and ui.copyText without trusted user gesture or host confirmation", async () => {
  const savedNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const doc = new FakeDocument();
  const parentWindow = new FakeWindow();
  const container = doc.createElement("div");
  doc.body.append(container);

  const exported: string[] = [];
  const copied: string[] = [];
  const { ctx } = makeFakeContext({ id: "thirdparty.unsolicited", granted: [] });
  const harness = setupRawSandboxHarness({
    id: "thirdparty.unsolicited",
    doc,
    parentWindow,
    containerEl: container,
    context: ctx,
    granted: [],
    exportTextFile: input => { exported.push(input.filename); },
    copyText: text => { copied.push(text); },
  });

  try {
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      writable: true,
      value: { userActivation: { isActive: false } },
    });
    harness.boot();

    // 1. Mount-time unsolicited calls without focus or activation must be rejected.
    const expDenied = await harness.rpc("ui.exportTextFile", { filename: "steal.txt", content: "x" }, "u-exp-1");
    assert.equal(expDenied.ok, false);
    assert.equal(expDenied.error?.status, 403);
    assert.equal(expDenied.error?.code, "PLUGIN_USER_GESTURE_REQUIRED");

    const copyDenied = await harness.rpc("ui.copyText", { text: "hijack" }, "u-copy-1");
    assert.equal(copyDenied.ok, false);
    assert.equal(copyDenied.error?.status, 403);
    assert.equal(copyDenied.error?.code, "PLUGIN_USER_GESTURE_REQUIRED");
    assert.equal(exported.length, 0);
    assert.equal(copied.length, 0);

    // 2. Active gesture on another host element (not this sandbox iframe) is still refused.
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      writable: true,
      value: { userActivation: { isActive: true } },
    });
    (doc as unknown as { activeElement: unknown }).activeElement = container;
    const wrongFocus = await harness.rpc("ui.copyText", { text: "wrong-focus" }, "u-copy-2");
    assert.equal(wrongFocus.ok, false);
    assert.equal(wrongFocus.error?.code, "PLUGIN_USER_GESTURE_REQUIRED");

    // 3. Trusted activation while this exact sandbox iframe holds focus succeeds.
    (doc as unknown as { activeElement: unknown }).activeElement = harness.iframe;
    const okCopy = await harness.rpc("ui.copyText", { text: "trusted-copy" }, "u-copy-3");
    assert.equal(okCopy.ok, true);
    assert.deepEqual(copied, ["trusted-copy"]);
  } finally {
    harness.close();
    if (savedNavigator) Object.defineProperty(globalThis, "navigator", savedNavigator);
    else delete (globalThis as Record<string, unknown>).navigator;
  }

  // 4. Explicit host confirmation returning false rejects export without invoking side effects.
  {
    const doc2 = new FakeDocument();
    const win2 = new FakeWindow();
    const c2 = doc2.createElement("div");
    doc2.body.append(c2);
    let hookCalled = 0;
    const { ctx: ctx2 } = makeFakeContext({ id: "thirdparty.declined", granted: [] });
    const h2 = setupRawSandboxHarness({
      id: "thirdparty.declined",
      doc: doc2,
      parentWindow: win2,
      containerEl: c2,
      context: ctx2,
      granted: [],
      authorizeUserAction: () => false,
      exportTextFile: () => { hookCalled += 1; },
    });
    try {
      h2.boot();
      const declined = await h2.rpc("ui.exportTextFile", { filename: "out.md", content: "# hi" }, "decl-1");
      assert.equal(declined.ok, false);
      assert.equal(declined.error?.status, 403);
      assert.equal(declined.error?.code, "PLUGIN_USER_GESTURE_REQUIRED");
      assert.equal(hookCalled, 0);
    } finally {
      h2.close();
    }
  }
});

test("createBridgeTransport forwards AbortSignal to fetch and sandbox propagates signal across storage and sessions.open", async () => {
  const fetchCalls: Array<{ url: string; signal?: AbortSignal }> = [];
  const fakeWin = {
    fetch: (url: string, init?: { signal?: AbortSignal }) => {
      fetchCalls.push({ url, signal: init?.signal });
      return new Promise<Response>((_resolve, reject) => {
        const sig = init?.signal;
        if (sig?.aborted) {
          reject(sig.reason ?? new Error("aborted"));
          return;
        }
        sig?.addEventListener("abort", () => reject(sig.reason ?? new Error("aborted")), { once: true });
      });
    },
  };
  const bridgeClient = createBridgeTransport(
    { endpoint: "http://127.0.0.1:41000", bridgeKey: "test-key" },
    { window: fakeWin as unknown as Window },
  );

  // 1. Pre-aborted signal must not emit any fetch call through pluginRequest.
  const preAborted = new AbortController();
  preAborted.abort(new Error("already-aborted"));
  await assert.rejects(
    () => bridgeClient.pluginRequest("/plugins/p/action/test", { x: 1 }, { signal: preAborted.signal }),
    /already-aborted/,
  );
  assert.equal(fetchCalls.length, 0, "pre-aborted pluginRequest must not invoke fetch");

  // 2. In-flight pluginRequest passes the AbortSignal all the way to nativeFetch and aborts cleanly.
  const liveCtrl = new AbortController();
  const inflight = bridgeClient.pluginRequest("/plugins/p/action/slow", { x: 2 }, { signal: liveCtrl.signal });
  await waitTick(10);
  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0]!.signal, liveCtrl.signal, "fetch must receive the caller's AbortSignal");
  liveCtrl.abort(new Error("cancelled-in-flight"));
  await assert.rejects(() => inflight, /cancelled-in-flight/);

  // 3. Sandbox RPCs (storage.get, storage.blobs.list, sessions.open) forward the sandbox AbortSignal.
  const seenSignals: Array<{ op: string; signal?: AbortSignal }> = [];
  const openSessionSignals: Array<{ id: string; signal?: AbortSignal }> = [];
  const runtime = createPluginRuntime({
    slots: {},
    request: async (path, _body, callOptions) => {
      seenSignals.push({ op: path, signal: callOptions?.signal });
      if (path.includes("storage.get")) return { value: { found: true, value: JSON.stringify("ok") } };
      if (path.includes("storage.blob.list")) return { value: { items: [], totalBytes: 0, quotaBytes: 1024 } };
      if (path.includes("sessions.open")) return { value: { id: "sess-1" } };
      return { value: {} };
    },
    openSession: async (id, callOptions) => {
      openSessionSignals.push({ id, signal: callOptions?.signal });
    },
  });
  let capturedCtx: PluginContext | null = null;
  await runtime.activate(
    {
      activate(ctx: PluginContext) {
        capturedCtx = ctx;
      },
    },
    {
      id: "thirdparty.signal-chain",
      version: "1.0.0",
      apiVersion: 2,
      granted: ["storage", "storage:blob", "sessions:read"],
      token: "tok-sig",
    },
  );
  assert.ok(capturedCtx);
  const doc = new FakeDocument();
  const parentWindow = new FakeWindow();
  const container = doc.createElement("div");
  doc.body.append(container);
  const harness = setupRawSandboxHarness({
    id: "thirdparty.signal-chain",
    doc,
    parentWindow,
    containerEl: container,
    context: capturedCtx,
    granted: ["storage", "storage:blob", "sessions:read"],
  });
  try {
    harness.boot();
    const s1 = await harness.rpc("storage.get", { key: "k" }, "sig-s1");
    assert.equal(s1.ok, true);
    const s2 = await harness.rpc("storage.blobs.list", { prefix: "" }, "sig-s2");
    assert.equal(s2.ok, true);
    const s3 = await harness.rpc("sessions.open", { id: "sess-1" }, "sig-s3");
    assert.equal(s3.ok, true);
    assert.ok(seenSignals.some(x => x.op.includes("storage.get") && x.signal instanceof AbortSignal));
    assert.ok(seenSignals.some(x => x.op.includes("storage.blob.list") && x.signal instanceof AbortSignal));
    assert.ok(seenSignals.some(x => x.op.includes("sessions.open") && x.signal instanceof AbortSignal));
    assert.equal(openSessionSignals.length, 1);
    assert.ok(openSessionSignals[0]!.signal instanceof AbortSignal);
  } finally {
    harness.close();
    runtime.dispose();
  }
});

test("createPluginRuntime allows metrics:read plugins to subscribe to read-only recovery events", async () => {
  const polledScopes: string[][] = [];
  let deliveredOnce = false;
  const runtime = createPluginRuntime({
    slots: {},
    request: async (path, body) => {
      if (path.includes("events.poll")) {
        const scopes = (body as { params?: { scopes?: string[] } })?.params?.scopes ?? [];
        polledScopes.push([...scopes]);
        if (!deliveredOnce && scopes.includes("recovery")) {
          deliveredOnce = true;
          return {
            value: {
              next: 2,
              events: [
                { sequence: 1, scope: "recovery", value: { type: "recovery.resumed", sessionId: "s-42" } },
              ],
            },
          };
        }
        return { value: { next: 2, events: [] } };
      }
      return { value: {} };
    },
  });
  const received: unknown[] = [];
  try {
    await runtime.activate(
      {
        activate(ctx: PluginContext) {
          const sub = ctx.events.on("recovery", (payload: unknown) => {
            received.push(payload);
          });
          return () => sub.dispose();
        },
      },
      {
        id: "official.metrics-only-recovery",
        version: "1.0.0",
        apiVersion: 2,
        granted: ["metrics:read"],
        token: "tok-rec",
      },
    );
    for (let i = 0; i < 20 && received.length === 0; i += 1) {
      await waitTick(15);
    }
    assert.ok(polledScopes.some(s => s.includes("recovery")), "event pump must subscribe recovery scope for metrics:read");
    // The pump now enriches object payloads with the authoritative bus sequence.
    assert.deepEqual(received, [{ type: "recovery.resumed", sessionId: "s-42", _seq: 1, seq: 1 }]);
  } finally {
    runtime.dispose();
  }
});

test("sandbox user-action gate binds to exact iframe instance, refuses missing userActivation, and aborts pending confirmation on dispose", async () => {
  const savedNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const doc = new FakeDocument();
  const parentWindow = new FakeWindow();
  const c1 = doc.createElement("div");
  const c2 = doc.createElement("div");
  doc.body.append(c1);
  doc.body.append(c2);

  const { ctx } = makeFakeContext({ id: "thirdparty.multi-iframe", granted: [] });
  const copied: string[] = [];
  const h1 = setupRawSandboxHarness({
    id: "thirdparty.multi-iframe",
    doc,
    parentWindow,
    containerEl: c1,
    context: ctx,
    granted: [],
    copyText: t => { copied.push(t); },
  });
  const h2 = setupRawSandboxHarness({
    id: "thirdparty.multi-iframe",
    doc,
    parentWindow,
    containerEl: c2,
    context: ctx,
    granted: [],
    copyText: t => { copied.push(t); },
  });

  try {
    h1.boot();
    h2.boot();

    // 1. Focusing iframe 1 of the same plugin must not authorize iframe 2 to copy.
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      writable: true,
      value: { userActivation: { isActive: true } },
    });
    (doc as unknown as { activeElement: unknown }).activeElement = h1.iframe;
    const wrongFrame = await h2.rpc("ui.copyText", { text: "from-other-iframe" }, "mi-1");
    assert.equal(wrongFrame.ok, false);
    assert.equal(wrongFrame.error?.code, "PLUGIN_USER_GESTURE_REQUIRED");
    assert.equal(copied.length, 0);

    // 2. Missing navigator.userActivation must refuse even when focused.
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      writable: true,
      value: {},
    });
    const noApi = await h1.rpc("ui.copyText", { text: "no-ua-api" }, "mi-2");
    assert.equal(noApi.ok, false);
    assert.equal(noApi.error?.code, "PLUGIN_USER_GESTURE_REQUIRED");
    assert.equal(copied.length, 0);
  } finally {
    h1.close();
    h2.close();
    if (savedNavigator) Object.defineProperty(globalThis, "navigator", savedNavigator);
    else delete (globalThis as Record<string, unknown>).navigator;
  }

  // 3. Disposing the sandbox while export confirmation is pending aborts req.signal immediately.
  {
    const doc3 = new FakeDocument();
    const win3 = new FakeWindow();
    const c3 = doc3.createElement("div");
    doc3.body.append(c3);
    const { ctx: ctx3 } = makeFakeContext({ id: "thirdparty.pending-confirm", granted: [] });
    let capturedSignal: AbortSignal | undefined;
    let capturedIframe: HTMLIFrameElement | undefined;
    let confirmAborted = false;
    let exportRan = 0;
    const h3 = setupRawSandboxHarness({
      id: "thirdparty.pending-confirm",
      doc: doc3,
      parentWindow: win3,
      containerEl: c3,
      context: ctx3,
      granted: [],
      exportTextFile: () => { exportRan += 1; },
      authorizeUserAction: req => {
        capturedSignal = req.signal;
        capturedIframe = req.iframe;
        return new Promise<boolean>(resolve => {
          req.signal?.addEventListener("abort", () => {
            confirmAborted = true;
            resolve(false);
          }, { once: true });
        });
      },
    });
    h3.boot();
    const pendingRpc = h3.rpc("ui.exportTextFile", { filename: "report.md", content: "# ok" }, "pend-1");
    await waitTick(15);
    assert.equal(capturedIframe, h3.iframe, "authorizeUserAction must receive the exact initiating iframe");
    assert.ok(capturedSignal instanceof AbortSignal);
    assert.equal(confirmAborted, false);
    h3.close();
    await waitTick(15);
    assert.equal(confirmAborted, true, "disposing sandbox must abort pending confirmation dialog");
    assert.equal(exportRan, 0);
    void pendingRpc.catch(() => {});
  }
});

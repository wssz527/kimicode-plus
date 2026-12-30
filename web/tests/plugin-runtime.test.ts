import test from "node:test";
import assert from "node:assert/strict";
import { actionAllowed, createBridge } from "../src/plugin-runtime/bridge.js";
import { createSharedReads } from "../src/plugin-runtime/shared-reads.js";
import { Scope } from "../src/plugin-runtime/scope.js";
import { createPluginRuntime, defaultTheme } from "../src/plugin-runtime/runtime.js";
import { pluginHostBridge, syncPluginHost } from "../src/plugin-runtime/host.js";
import { entryPath } from "../src/plugin-runtime/loader.js";
import { PluginError, type RuntimeRequest } from "../src/plugin-runtime/context.js";
import { FakeDocument } from "./helpers/fake-dom.js";

/** A transport that records what the runtime actually sent to the core. */
function recordingTransport(respond: (path: string, body: unknown) => unknown = () => ({ value: {} })) {
  const calls: Array<{ path: string; body: unknown }> = [];
  const request: RuntimeRequest = async (path, body) => {
    calls.push({ path, body });
    return respond(path, body);
  };
  return { request, calls };
}

test("planner sends a confirmed revision only when requested and handoff forwards thinking", async () => {
  const { request, calls } = recordingTransport();
  const runtime = createPluginRuntime({ slots: {}, request });
  try {
    await runtime.activate({ async activate(ctx) {
      await ctx.planner!.configure("p", { model: "m", options: { effort: "deep" } });
      await ctx.planner!.send("p", "plan", "source", 8);
      await ctx.planner!.send("legacy", "plan", "source");
      await ctx.handoff!.commit({ text: "build", model: "m", thinking: "quick" });
    } }, { id: "plugin.effort", version: "1.0.0", granted: ["planner:run", "handoff"], token: "t" });
    assert.deepEqual(calls.filter(({path}) => /planner\.|handoff\./.test(path)).map(({body}) => (body as {params: unknown}).params), [
      { id: "p", model: "m", options: { effort: "deep" } },
      { id: "p", text: "plan", sourceSessionId: "source", revision: 8 },
      { id: "legacy", text: "plan", sourceSessionId: "source" },
      { text: "build", model: "m", thinking: "quick" },
    ]);
  } finally { runtime.dispose(); }
});

test("the runtime refuses an action the plugin was not granted", async () => {
  const { request, calls } = recordingTransport();
  const bridge = createBridge({ token: "t", granted: ["storage"], request });
  await assert.rejects(() => bridge.call("config.save", {}), /PLUGIN_CAPABILITY_DENIED|没有执行/);
  // The refusal happens in the runtime, so nothing reached the core.
  assert.equal(calls.length, 0);
});

test("an action missing from the capability table is refused, not forwarded", () => {
  assert.equal(actionAllowed("root.everything", ["config:write", "storage"]), false);
  assert.equal(actionAllowed("config.save", ["config:write"]), true);
  assert.equal(actionAllowed("config.save", ["config:read"]), false);
});

test("network actions require a declared net host", () => {
  assert.equal(actionAllowed("net.fetch", ["ui:sidebar"]), false);
  assert.equal(actionAllowed("net.fetch", ["net:api.example.com"]), true);
});

test("credential actions require a declared credential name", () => {
  assert.equal(actionAllowed("credentials.list", ["storage"]), false);
  assert.equal(actionAllowed("credentials.save", ["credentials:translator"]), true);
  assert.equal(actionAllowed("credentials.save", ["net:api.example.com"]), false);
});

test("notify.channel.* actions require credentials:notifier-channels and reject unknown suffixes", async () => {
  for (const action of ["notify.channel.status", "notify.channel.save", "notify.channel.delete", "notify.channel.send"]) {
    assert.equal(actionAllowed(action, ["credentials:notifier-channels"]), true, `${action} allowed with notifier-channels credential`);
    assert.equal(actionAllowed(action, ["credentials:translator", "net:https"]), false, `${action} denied without notifier-channels credential`);
  }
  assert.equal(actionAllowed("notify.channel.unknown", ["credentials:notifier-channels"]), false);
  const { request, calls } = recordingTransport(() => ({ value: { unlocked: true } }));
  const bridge = createBridge({ token: "tok", granted: ["credentials:notifier-channels"], request });
  await bridge.call("notify.channel.status", {});
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, "/plugin-runtime/notify.channel.status");
});

test("a granted storage call reaches the runtime route with the token", async () => {
  const { request, calls } = recordingTransport(() => ({ value: { saved: true } }));
  const bridge = createBridge({ token: "secret-token", granted: ["storage"], request });
  await bridge.call("storage.set", { key: "k", value: 1 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, "/plugin-runtime/storage.set");
  assert.deepEqual(calls[0].body, { token: "secret-token", params: { key: "k", value: 1 } });
});

test("a scope releases in reverse order and one failure does not strand the rest", () => {
  const order: string[] = [];
  const scope = new Scope();
  scope.add(() => order.push("first"));
  scope.add(() => {
    throw new Error("boom");
  });
  scope.add(() => order.push("last"));
  scope.dispose();
  assert.deepEqual(order, ["last", "first"]);
});

test("work registered after disposal runs immediately instead of leaking", () => {
  let ran = false;
  const scope = new Scope();
  scope.dispose();
  scope.add(() => {
    ran = true;
  });
  assert.equal(ran, true);
});

test("mounting an ungranted slot is refused by the runtime", () => {
  const runtime = createPluginRuntime({ slots: {}, request: async () => ({ value: {} }) });
  return runtime
    .activate({ activate: context => void context.ui.mount("sidebar", () => {}) }, {
      id: "test.plugin",
      version: "1.0.0",
      granted: [],
      token: "t",
    })
    .then(
      () => assert.fail("an ungranted slot was mounted"),
      error => {
        assert.match(String(error.message), /没有挂载 sidebar 的能力/);
        runtime.dispose();
      },
    );
});

test("a granted slot mounts into the provided element and unmount releases it", async () => {
  const host = fakeElement();
  const runtime = createPluginRuntime({ slots: { sidebar: () => host }, request: async () => ({ value: {} }) });
  await runtime.activate(
    {
      activate: context => {
        context.ui.mount("sidebar", element => {
          const row = element.ownerDocument.createElement("span") as {
            textContent: string;
            dataset: Record<string, string>;
            remove(): void;
          };
          row.textContent = "hello";
          element.append(row as never);
          row.dataset.ekdpPlugin = "test.plugin";
          return { dispose: () => row.remove() };
        });
      },
    },
    { id: "test.plugin", version: "1.0.0", granted: ["ui:sidebar"], token: "t" },
  );
  assert.equal(host.children.length, 1);
  runtime.deactivate("test.plugin");
  assert.equal(host.children.length, 0);
});

test("plugin entry paths cannot escape the plugin directory", () => {
  assert.throws(() => entryPath("../b/renderer.js"), /相对路径/);
  assert.throws(() => entryPath("/etc/passwd.js"), /相对路径/);
  assert.throws(() => entryPath("https://evil.test/x.js"), /相对路径/);
  assert.throws(() => entryPath("sub\\renderer.js"), /相对路径/);
  assert.equal(entryPath("sub/renderer.js"), "sub/renderer.js");
});

/**
 * A DOM-free stand-in for the one element shape the slot tests need. The runtime
 * only appends its own container and removes it, so a full DOM is unnecessary
 * and casting keeps the fake honest about being a test double.
 */
function fakeElement() {
  const children: FakeNode[] = [];
  const element = {
    ownerDocument: {
      createElement(): HTMLElement {
        const node: FakeNode = {
          dataset: {},
          className: "",
          // A real DOM child carries its ownerDocument, and the runtime relies on
          // it to create the plugin's container.
          ownerDocument: element.ownerDocument,
          append() {},
          remove() {
            const index = children.indexOf(node);
            if (index >= 0) children.splice(index, 1);
          },
        };
        return node as unknown as HTMLElement;
      },
    },
    append(node: HTMLElement) {
      children.push(node as unknown as FakeNode);
    },
    replaceChildren() {
      children.splice(0, children.length);
    },
    children,
  };
  return element;
}

interface FakeNode {
  dataset: Record<string, string>;
  className: string;
  ownerDocument: { createElement(tag: string): HTMLElement };
  append(child: HTMLElement): void;
  remove(): void;
}

test("disposing one mount removes its container and leaves the other mount alone", async () => {
  const host = fakeElement();
  let first: { dispose(): void } | null = null;
  let second: { dispose(): void } | null = null;
  const runtime = createPluginRuntime({ slots: { sidebar: () => host }, request: async () => ({ value: {} }) });
  await runtime.activate(
    {
      activate: context => {
        first = context.ui.mount("sidebar", () => {});
        second = context.ui.mount("sidebar", () => {});
      },
    },
    { id: "test.plugin", version: "1.0.0", granted: ["ui:sidebar"], token: "t" },
  );
  assert.equal(host.children.length, 2);
  first!.dispose();
  assert.equal(host.children.length, 1, "a released mount left its container behind");
  second!.dispose();
  assert.equal(host.children.length, 0);
  runtime.dispose();
});

test("deactivating a plugin removes every container it mounted", async () => {
  const host = fakeElement();
  const runtime = createPluginRuntime({ slots: { sidebar: () => host, thinking: () => host }, request: async () => ({ value: {} }) });
  await runtime.activate(
    {
      activate: context => {
        context.ui.mount("sidebar", () => {});
        context.ui.mount("thinking", () => {});
      },
    },
    { id: "test.plugin", version: "1.0.0", granted: ["ui:sidebar", "ui:thinking"], token: "t" },
  );
  assert.equal(host.children.length, 2);
  runtime.deactivate("test.plugin");
  assert.equal(host.children.length, 0);
  runtime.dispose();
});

test("the settings module mounts into the caller's container and releases it", async () => {
  const host = fakeElement();
  const runtime = createPluginRuntime({ slots: {}, request: async () => ({ value: {} }) });
  const active = await runtime.activate(
    { activate: () => {} },
    { id: "test.plugin", version: "1.0.0", granted: ["ui:settings"], token: "t" },
  );
  const page = fakeElement();
  const release = await active.mountSettings(
    {
      renderSettings: (_context, element) => {
        element.append((element.ownerDocument as unknown as { createElement(tag: string): HTMLElement }).createElement("p"));
        return () => {};
      },
    },
    page as unknown as HTMLElement,
  );
  assert.equal(page.children.length, 1);
  release.dispose();
  assert.equal(page.children.length, 0, "closing the settings page left nodes behind");
  runtime.dispose();
  assert.equal(host.children.length, 0);
});

test("an ungranted settings module is refused instead of mounted", async () => {
  const runtime = createPluginRuntime({ slots: {}, request: async () => ({ value: {} }) });
  const active = await runtime.activate({ activate: () => {} }, { id: "test.plugin", version: "1.0.0", granted: [], token: "t" });
  const page = fakeElement();
  await assert.rejects(
    () => active.mountSettings({ renderSettings: () => {} }, page as unknown as HTMLElement),
    /没有提供设置页的能力/,
  );
  runtime.dispose();
});

test("each plugin polls on its own loop, so an idle plugin never blocks another", async () => {
  let stalled = 0;
  let fastPolls = 0;
  const runtime = createPluginRuntime({
    slots: {},
    request: async (path, body) => {
      if (path !== "/plugin-runtime/events.poll") return { value: {} };
      const token = (body as { token: string }).token;
      if (token === "token-stalled") {
        // A plugin whose long poll hangs forever (a stalled stream). The old
        // shared loop would have frozen every other plugin behind it.
        stalled += 1;
        await new Promise(() => {});
      }
      fastPolls += 1;
      return { value: { events: [], next: 1 } };
    },
  });
  try {
    await runtime.activate(
      { activate: context => { context.events.on("session:s1", () => {}); } },
      { id: "plugin.stalled", version: "1.0.0", granted: ["sessions:read"], token: "token-stalled" },
    );
    await runtime.activate(
      { activate: context => { context.events.on("cache", () => {}); } },
      { id: "plugin.fast", version: "1.0.0", granted: ["metrics:read"], token: "token-fast" },
    );
    const deadline = Date.now() + 1500;
    while (fastPolls < 2 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(stalled >= 1, "the stalled plugin was never polled");
    assert.ok(fastPolls >= 2, "a stalled plugin blocked another plugin's event loop");
    assert.equal(runtime.eventLoops(), 2, "each plugin should own one loop");
  } finally {
    runtime.dispose();
  }
  assert.equal(runtime.eventLoops(), 0, "dispose left a loop running");
});

test("a reset fetches the latest planner thread even when its final event was lost", async () => {
  const reads: string[] = [];
  const states: string[] = [];
  let polls = 0;
  const runtime = createPluginRuntime({
    slots: {},
    request: async (path, body) => {
      if (path === "/plugin-runtime/events.poll") {
        polls++;
        if (polls === 1) return { value: { events: [{ sequence: 1, scope: "planner:p1", value: { status: "running" } }], next: 1 } };
        if (polls === 2) return { value: { events: [], next: 2400, reset: true } };
        return { value: { events: [], next: 2400 } };
      }
      if (path === "/plugin-runtime/planner.get") {
        reads.push((body as { params: { id: string } }).params.id);
        return { value: { id: "p1", revision: 8, status: "truncated" } };
      }
      return { value: {} };
    },
  });
  try {
    await runtime.activate(
      { activate: context => { context.events.on("planner:p1", value => states.push((value as { status: string }).status)); } },
      { id: "plugin.planner", version: "1.0.0", granted: ["planner:run"], token: "t" },
    );
    const deadline = Date.now() + 1000;
    while (states.length < 2 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
    assert.deepEqual(reads, ["p1"]);
    assert.deepEqual(states, ["running", "truncated"]);
  } finally {
    runtime.dispose();
  }
});

test("deactivating one plugin leaves the other plugin's event subscription working", async () => {
  const delivered: Array<{ token: string; value: unknown }> = [];
  let releaseTwo: (() => void) | null = null;
  const runtime = createPluginRuntime({
    slots: {},
    request: async (path, body) => {
      if (path !== "/plugin-runtime/events.poll") return { value: {} };
      // The core long-polls, so the double waits too; a poll that answers
      // instantly would make the shared loop spin.
      await new Promise(resolve => setTimeout(resolve, 60));
      const token = (body as { token: string }).token;
      const scopes = (body as { params?: { scopes?: string[] } }).params?.scopes ?? [];
      return { value: { events: [{ sequence: 1, scope: scopes[0], value: token }], next: 2 } };
    },
  });
  await runtime.activate(
    {
      activate: context => {
        context.events.on("cache", value => delivered.push({ token: "one", value }));
      },
    },
    { id: "plugin.one", version: "1.0.0", granted: ["metrics:read"], token: "token-one" },
  );
  try {
    await runtime.activate(
      {
        activate: context => {
          const disposable = context.events.on("cache", value => delivered.push({ token: "two", value }));
          releaseTwo = () => disposable.dispose();
        },
      },
      { id: "plugin.two", version: "1.0.0", granted: ["metrics:read"], token: "token-two" },
    );
    await new Promise(resolve => setTimeout(resolve, 200));
    runtime.deactivate("plugin.one");
    const afterOne = delivered.length;
    await new Promise(resolve => setTimeout(resolve, 400));
    const later = delivered.slice(afterOne);
    assert.ok(later.length > 0, "deactivating one plugin stopped the other plugin's events");
    assert.ok(later.every(item => item.token === "two"), "a deactivated plugin still received events");
    assert.ok(releaseTwo, "the surviving subscription was never registered");
  } finally {
    runtime.dispose();
  }
});

test("the last plugin stops the shared loop and a later activation restarts one loop", async () => {
  let polls = 0;
  const runtime = createPluginRuntime({
    slots: {},
    request: async path => {
      if (path === "/plugin-runtime/events.poll") {
        polls += 1;
        await new Promise(resolve => setTimeout(resolve, 50));
        return { value: { events: [], next: polls } };
      }
      return { value: {} };
    },
  });
  const waitForLoop = async (expected: number) => {
    const start = Date.now();
    while (runtime.eventLoops() !== expected) {
      if (Date.now() - start > 1500) throw new Error(`event loop did not become ${expected}`);
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  };
  const install = { id: "plugin.one", version: "1.0.0", granted: ["metrics:read"], token: "t" };
  try {
    await runtime.activate({ activate: context => { context.events.on("cache", () => {}); } }, install);
    await waitForLoop(1);
    runtime.deactivate("plugin.one");
    await waitForLoop(0);
    await runtime.activate({ activate: context => { context.events.on("cache", () => {}); } }, install);
    await waitForLoop(1);
    assert.ok(polls >= 2, "reactivation did not resume polling");
  } finally {
    runtime.dispose();
  }
  assert.equal(runtime.eventLoops(), 0);
});

test("a throwing listener only removes its own subscription", async () => {
  let healthy = 0;
  const runtime = createPluginRuntime({
    slots: {},
    request: async (path, body) => {
      if (path !== "/plugin-runtime/events.poll") return { value: {} };
      await new Promise(resolve => setTimeout(resolve, 60));
      const scopes = (body as { params?: { scopes?: string[] } }).params?.scopes ?? [];
      return { value: { events: [{ sequence: 1, scope: scopes[0], value: 1 }], next: 2 } };
    },
  });
  await runtime.activate(
    {
      activate: context => {
        context.events.on("cache", () => { throw new Error("boom"); });
        context.events.on("cache", () => { healthy += 1; });
      },
    },
    { id: "plugin.one", version: "1.0.0", granted: ["metrics:read"], token: "t" },
  );
  await new Promise(resolve => setTimeout(resolve, 250));
  runtime.dispose();
  assert.ok(healthy > 0, "a throwing listener stopped the healthy one");
});

test("storage values come back as the value that was stored, not its JSON text", async () => {
  const runtime = createPluginRuntime({
    slots: {},
    request: async (path, body) => {
      if (path !== "/plugin-runtime/storage.get") return { value: {} };
      const key = (body as { params: { key: string } }).params.key;
      if (key === "missing") return { value: { found: false, value: null } };
      // The core returns the stored JSON text verbatim.
      return { value: { found: true, value: key === "count" ? "3" : JSON.stringify({ ok: true }) } };
    },
  });
  let read: { count: unknown; object: unknown; missing: unknown } | null = null;
  await runtime.activate(
    {
      activate: async context => {
        read = {
          count: await context.storage.get("count"),
          object: await context.storage.get("object"),
          missing: await context.storage.get("missing"),
        };
      },
    },
    { id: "test.plugin", version: "1.0.0", granted: ["storage"], token: "t" },
  );
  runtime.dispose();
  assert.equal(read!.count, 3);
  assert.deepEqual(read!.object, { ok: true });
  assert.equal(read!.missing, undefined);
});

test("a plugin that mounts and then throws leaves nothing behind", async () => {
  const host = fakeElement();
  let polls = 0;
  const runtime = createPluginRuntime({
    slots: { sidebar: () => host },
    request: async path => {
      if (path === "/plugin-runtime/events.poll") polls += 1;
      return { value: { events: [], next: 1 } };
    },
  });
  let attempts = 0;
  const broken = {
    activate: (context: Parameters<Parameters<typeof runtime.activate>[0]["activate"]>[0]) => {
      attempts += 1;
      context.ui.mount("sidebar", () => {});
      context.events.on("cache", () => {});
      throw new Error("boom after mount");
    },
  };
  for (let index = 0; index < 3; index += 1) {
    await assert.rejects(
      () => runtime.activate(broken, { id: "test.broken", version: "1.0.0", granted: ["ui:sidebar", "metrics:read"], token: "t" }),
      /boom after mount/,
    );
    // Finish only the poll that was already issued for this failed activation.
    // With no remaining subscribers, the next attempt must start a fresh loop.
    const deadline = Date.now() + 250;
    while (runtime.eventLoops() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(runtime.eventLoops(), 0, "a failed activation left the event loop running");
    assert.equal(polls, index + 1, "a failed activation left an event subscription behind");
  }
  assert.equal(host.children.length, 0, "a failed activation left its container behind");
  assert.equal(attempts, 3);
  runtime.dispose();
  assert.equal(runtime.eventLoops(), 0, "dispose left the event loop running");
});

test("the settings host bridge is absent outside the native host", () => {
  // A plain browser page has no plugin runtime; the settings panel must render
  // its explanation rather than throw while reading an undefined bridge.
  const original = (globalThis as { window?: unknown }).window;
  delete (globalThis as { window?: unknown }).window;
  try {
    assert.equal(pluginHostBridge(), null);
  } finally {
    if (original !== undefined) (globalThis as { window?: unknown }).window = original;
  }
});

test("the settings bridge resolves to the host's release function", async () => {
  const mounted: string[] = [];
  const released: string[] = [];
  // The native host builds the release as a closure (see mountPluginSettings in
  // internal/desktop/assets/renderer.js), so the bridge must be typed and used as
  // a function. Treating it as an object with .dispose() crashed the page.
  const bridge = {
    sync: async () => {},
    list: () => [],
    mountSettings: async (id: string) => {
      mounted.push(id);
      return () => released.push(id);
    },
  };
  const scope = globalThis as { window?: { __ekdPlugins?: typeof bridge } };
  const original = scope.window;
  scope.window = { __ekdPlugins: bridge };
  try {
    const found = pluginHostBridge();
    assert.ok(found);
    const release = await found.mountSettings("test.plugin", {} as HTMLElement);
    assert.equal(typeof release, "function");
    release();
    assert.deepEqual(mounted, ["test.plugin"]);
    assert.deepEqual(released, ["test.plugin"]);
  } finally {
    if (original === undefined) delete scope.window;
    else scope.window = original;
  }
});

test("settings actions await sidebar synchronization and retain a refresh failure", async () => {
  const scope = globalThis as { window?: { __ekdPlugins?: { sync: () => Promise<void> } } };
  const original = scope.window;
  let finish = () => {};
  scope.window = {
    __ekdPlugins: {
      sync: () => new Promise<void>(resolve => { finish = resolve; }),
    },
  };
  try {
    let settled = false;
    const pending = syncPluginHost().then(result => { settled = true; return result; });
    await Promise.resolve();
    assert.equal(settled, false, "a sidebar refresh was treated as complete before its Promise resolved");
    finish();
    assert.equal(await pending, null);
    scope.window = { __ekdPlugins: { sync: async () => { throw new Error("host unavailable"); } } };
    assert.equal(await syncPluginHost(), "host unavailable");
  } finally {
    if (original === undefined) delete scope.window;
    else scope.window = original;
  }
});

test("a failed activation is reported with a phase code the host can treat as fatal", async () => {
  const reported: Array<{ id: string; code?: string; message: string }> = [];
  const runtime = createPluginRuntime({
    slots: { sidebar: () => fakeElement() },
    request: async () => ({ value: {} }),
    onError: (id, error) => {
      reported.push({
        id,
        code: (error as { code?: string }).code,
        message: error instanceof Error ? error.message : String(error),
      });
    },
  });
  await assert.rejects(
    () =>
      runtime.activate(
        {
          activate: () => {
            throw new Error("fixture: activation always fails");
          },
        },
        { id: "test.throws", version: "1.0.0", granted: ["ui:sidebar"], token: "t" },
      ),
    /activation always fails/,
  );
  assert.equal(reported.length, 1, "the activation failure was not reported once");
  assert.equal(reported[0].id, "test.throws");
  assert.equal(
    reported[0].code,
    "PLUGIN_ACTIVATION_FAILED",
    "the host cannot tell a failed activation from a later mount error",
  );
  // Nothing was registered as active, so the plugin cannot be disposed twice or
  // keep a surface it never finished mounting.
  assert.equal(runtime.get("test.throws"), null);
  runtime.dispose();
});

test("a mount failure inside an activation is tagged with its own phase", async () => {
  const codes: string[] = [];
  const runtime = createPluginRuntime({
    slots: { sidebar: () => fakeElement() },
    request: async () => ({ value: {} }),
    onError: (_id, error) => codes.push((error as { code?: string }).code ?? "none"),
  });
  // A mount that throws propagates out of activate as well, so the assertion has
  // to let the rejection through and check what was reported alongside it.
  await assert.rejects(
    () =>
      runtime.activate(
        {
          activate: context => {
            context.ui.mount("sidebar", () => {
              throw new Error("render crashed");
            });
          },
        },
        { id: "test.mount", version: "1.0.0", granted: ["ui:sidebar"], token: "t" },
      ),
    /render crashed/,
  );
  // Exactly one report: the mount phase already named the failure, so activating
  // the same error again would count one broken render as two faults.
  assert.deepEqual(codes, ["PLUGIN_MOUNT_FAILED"]);
  runtime.dispose();
});

test("defaultTheme follows explicit schemes and the system media query", () => {
  const names = ["document", "getComputedStyle", "matchMedia"];
  const saved = new Map(names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  let light = false;
  try {
    for (const [configured, systemLight, expected] of [["light", false, "light"], ["dark", true, "dark"], ["system", true, "light"], ["system", false, "dark"]] as const) {
      Object.defineProperty(globalThis, "document", { configurable: true, value: { documentElement: { dataset: { colorScheme: configured } } } });
      Object.defineProperty(globalThis, "getComputedStyle", { configurable: true, value: () => ({ getPropertyValue: () => "" }) });
      Object.defineProperty(globalThis, "matchMedia", { configurable: true, value: (query: string) => ({ matches: query === "(prefers-color-scheme: light)" ? light : !light }) });
      light = systemLight;
      assert.equal(defaultTheme().scheme, expected);
    }
  } finally {
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete (globalThis as Record<string, unknown>)[name];
    }
  }
});

// --- API v2 ---------------------------------------------------------------
//
// The v2 surfaces are host-provided, so the tests use small doubles that record
// calls and can be inspected after a deactivation. The point of each test is the
// lifetime: every resource a plugin creates must be gone when its scope is.

function fakeHosts() {
  const entries: string[] = [];
  const mainAreas: Array<{ pluginId: string; disposed: boolean }> = [];
  const panels: Array<{ pluginId: string; disposed: boolean }> = [];
  let sidebarReleased = 0;
  const browserCalls: string[] = [];
  const hosts = {
    entryHost: {
      register(pluginId: string, definition: { id: string }) {
        entries.push(`${pluginId}:${definition.id}`);
        return { dispose: () => { const index = entries.indexOf(`${pluginId}:${definition.id}`); if (index >= 0) entries.splice(index, 1); } };
      },
    },
    mainAreaHost: {
      mount(pluginId: string) {
        const record = { pluginId, disposed: false };
        mainAreas.push(record);
        return { setWidth: () => {}, width: () => 420, dispose: () => { record.disposed = true; } };
      },
    },
    rightPanelHost: {
      mount(pluginId: string) {
        const record = { pluginId, disposed: false };
        panels.push(record);
        return { open: () => {}, close: () => {}, open_: false, dispose: () => { record.disposed = true; } };
      },
    },
    layoutHost: {
      acquireSidebarCollapse() {
        let released = false;
        return { dispose: () => { if (!released) { released = true; sidebarReleased += 1; } } };
      },
    },
    browserHost: {
      open: async (pluginId: string, viewId: string) => { browserCalls.push(`open:${pluginId}/${viewId}`); },
      navigate: async (pluginId: string, viewId: string) => { browserCalls.push(`navigate:${pluginId}/${viewId}`); },
      history: async (pluginId: string, viewId: string, action: "back" | "forward" | "reload") => { browserCalls.push(`${action}:${pluginId}/${viewId}`); return true; },
      external: async (pluginId: string, viewId: string) => { browserCalls.push(`external:${pluginId}/${viewId}`); },
      bounds: async (pluginId: string, viewId: string) => { browserCalls.push(`bounds:${pluginId}/${viewId}`); },
      extract: async () => "page text",
      adapter: async (_pluginId: string, _viewId: string, adapter: { source: string; args: unknown }) => ({ ran: adapter.source.length > 0, args: adapter.args }),
      close: async (pluginId: string, viewId: string) => { browserCalls.push(`close:${pluginId}/${viewId}`); },
    },
  };
  return { hosts, entries, mainAreas, panels, browserCalls, sidebarReleased: () => sidebarReleased };
}

test("deactivating a plugin releases every v2 surface it mounted", async () => {
  const fake = fakeHosts();
  const runtime = createPluginRuntime({
    slots: {},
    request: async () => ({ value: {} }),
    ...fake.hosts,
  });
  await runtime.activate(
    {
      activate: context => {
        context.entry!.add({ id: "open", title: "打开", open: () => {} });
        context.mainArea!.mount({ render: () => {} });
        context.rightPanel!.mount({ title: "面板", render: () => {} });
        context.layout!.acquireSidebarCollapse();
      },
    },
    {
      id: "test.plugin",
      version: "2.0.0",
      granted: ["ui:entry", "ui:main-area", "ui:right-panel", "ui:layout"],
      token: "t",
    },
  );
  assert.deepEqual(fake.entries, ["test.plugin:open"]);
  assert.equal(fake.mainAreas.length, 1);
  assert.equal(fake.panels.length, 1);
  runtime.deactivate("test.plugin");
  assert.deepEqual(fake.entries, [], "entry survived deactivation");
  assert.equal(fake.mainAreas[0]!.disposed, true, "main area survived deactivation");
  assert.equal(fake.panels[0]!.disposed, true, "right panel survived deactivation");
  assert.equal(fake.sidebarReleased(), 1, "sidebar reference was not released");
  runtime.dispose();
});

test("deactivating one plugin leaves another plugin's v2 surfaces alone", async () => {
  const fake = fakeHosts();
  const runtime = createPluginRuntime({ slots: {}, request: async () => ({ value: {} }), ...fake.hosts });
  const grant = ["ui:entry", "ui:main-area"];
  await runtime.activate(
    { activate: context => { context.entry!.add({ id: "a", title: "A", open: () => {} }); context.mainArea!.mount({ render: () => {} }); } },
    { id: "plugin.one", version: "2.0.0", granted: grant, token: "t1" },
  );
  await runtime.activate(
    { activate: context => { context.entry!.add({ id: "b", title: "B", open: () => {} }); context.mainArea!.mount({ render: () => {} }); } },
    { id: "plugin.two", version: "2.0.0", granted: grant, token: "t2" },
  );
  runtime.deactivate("plugin.one");
  assert.deepEqual(fake.entries, ["plugin.two:b"]);
  assert.equal(fake.mainAreas.find(item => item.pluginId === "plugin.two")!.disposed, false);
  runtime.dispose();
});

test("a v2 surface without its grant is refused before reaching the host", async () => {
  const fake = fakeHosts();
  const runtime = createPluginRuntime({ slots: {}, request: async () => ({ value: {} }), ...fake.hosts });
  await runtime.activate(
    {
      activate: context => {
        // The context exposes no v2 surface at all when the grant is absent, so a
        // plugin cannot even call one by mistake.
        assert.equal(context.entry, undefined);
        assert.equal(context.mainArea, undefined);
        assert.equal(context.browser, undefined);
        assert.equal(context.planner, undefined);
      },
    },
    { id: "test.plugin", version: "2.0.0", granted: [], token: "t" },
  );
  runtime.dispose();
});

test("a browser view is created through the core and destroyed with the plugin", async () => {
  const calls: string[] = [];
  const fake = fakeHosts();
  const runtime = createPluginRuntime({
    slots: {},
    ...fake.hosts,
    request: async (path, body) => {
      calls.push(path);
      if (path === "/plugin-runtime/browser.open") {
        return { value: { viewId: (body as { params: { viewId: string } }).params.viewId, url: "https://example.com/" } };
      }
      return { value: {} };
    },
  });
  await runtime.activate(
    {
      activate: async context => {
        const view = await context.browser!.open("main", "https://example.com/");
        await view.setBounds({ x: 0, y: 0, width: 600, height: 400, visible: true });
        assert.equal(await view.back(), true);
        assert.equal(await view.forward(), true);
        await view.reload();
        await view.openExternal();
        await view.extract();
      },
    },
    { id: "test.plugin", version: "2.0.0", granted: ["browser:view"], token: "t" },
  );
  assert.ok(calls.includes("/plugin-runtime/browser.open"));
  assert.ok(fake.browserCalls.includes("open:test.plugin/main"));
  assert.ok(fake.browserCalls.includes("back:test.plugin/main"));
  assert.ok(fake.browserCalls.includes("forward:test.plugin/main"));
  assert.ok(fake.browserCalls.includes("reload:test.plugin/main"));
  assert.ok(fake.browserCalls.includes("external:test.plugin/main"));
  assert.ok(calls.includes("/plugin-runtime/browser.openExternal"));
  runtime.deactivate("test.plugin");
  assert.ok(fake.browserCalls.includes("close:test.plugin/main"), "view was not destroyed with the plugin");
  runtime.dispose();
});

test("a browser adapter runs through the core and returns the host's JSON", async () => {
  const calls: Array<{ path: string; params: unknown }> = [];
  const fake = fakeHosts();
  const runtime = createPluginRuntime({
    slots: {},
    ...fake.hosts,
    request: async (path, body) => {
      calls.push({ path, params: (body as { params?: unknown }).params });
      if (path === "/plugin-runtime/browser.open") return { value: { viewId: "main", url: "https://example.com/" } };
      if (path === "/plugin-runtime/browser.adapter") {
        const params = (body as { params: { viewId: string; adapter: { source: string; args: unknown } } }).params;
        return { value: { pluginId: "test.plugin", viewId: "main", url: "https://example.com/", adapter: params.adapter } };
      }
      return { value: {} };
    },
  });
  let answer: unknown = null;
  await runtime.activate(
    {
      activate: async context => {
        const view = await context.browser!.open("main", "https://example.com/");
        answer = await view.adapter("(args) => ({ title: document.title, asked: args })", { page: 2 });
      },
    },
    { id: "test.plugin", version: "2.0.0", granted: ["browser:view"], token: "t" },
  );
  const adapterCall = calls.find(call => call.path === "/plugin-runtime/browser.adapter");
  assert.ok(adapterCall, "the adapter did not go through the core");
  const params = adapterCall.params as { viewId: string; adapter: { source: string; args: unknown } };
  assert.equal(params.viewId, "main");
  assert.match(params.adapter.source, /document\.title/);
  assert.deepEqual(params.adapter.args, { page: 2 });
  assert.deepEqual(answer, { ran: true, args: { page: 2 } });
  runtime.dispose();
});

test("an empty adapter is refused before it reaches the core", async () => {
  const calls: string[] = [];
  const fake = fakeHosts();
  const runtime = createPluginRuntime({
    slots: {},
    ...fake.hosts,
    request: async (path, body) => {
      calls.push(path);
      if (path === "/plugin-runtime/browser.open") return { value: { viewId: "main", url: "https://example.com/" } };
      return { value: {} };
    },
  });
  await runtime.activate(
    {
      activate: async context => {
        const view = await context.browser!.open("main", "https://example.com/");
        await assert.rejects(() => view.adapter("   "), { code: "PLUGIN_ADAPTER_REQUIRED" });
      },
    },
    { id: "test.plugin", version: "2.0.0", granted: ["browser:view"], token: "t" },
  );
  assert.equal(calls.filter(path => path === "/plugin-runtime/browser.adapter").length, 0);
  runtime.dispose();
});

test("the cleanup an activate returns runs when the plugin is deactivated", async () => {  const runtime = createPluginRuntime({ slots: {}, request: async () => ({ value: {} }) });
  let cleaned = 0;
  await runtime.activate(
    { activate: () => () => { cleaned += 1; } },
    { id: "test.plugin", version: "2.0.0", granted: [], token: "t" },
  );
  assert.equal(cleaned, 0);
  runtime.deactivate("test.plugin");
  assert.equal(cleaned, 1, "a function returned from activate was not registered in the scope");
  runtime.dispose();
});

test("an invalid view id is refused before the core is called", async () => {
  let called = false;
  const fake = fakeHosts();
  const runtime = createPluginRuntime({
    slots: {},
    ...fake.hosts,
    request: async () => { called = true; return { value: {} }; },
  });
  await runtime.activate(
    {
      activate: async context => {
        await assert.rejects(() => context.browser!.open("../evil", "https://example.com/"), /viewId/);
      },
    },
    { id: "test.plugin", version: "2.0.0", granted: ["browser:view"], token: "t" },
  );
  assert.equal(called, false);
  runtime.dispose();
});

test("session history pages carry hasMore and nextBefore through", async () => {
  const runtime = createPluginRuntime({
    slots: {},
    request: async path => {
      if (path !== "/plugin-runtime/sessions.history") return { value: {} };
      return { value: { sessionId: "s1", agentId: "main", messages: [{ id: "m1", role: "user", text: "hi" }], approvals: [], hasMore: true, nextBefore: 12, pageSize: 20 } };
    },
  });
  let page: { hasMore: boolean; nextBefore: number | null; messages: unknown[] } | null = null;
  await runtime.activate(
    { activate: async context => { page = await context.sessions!.history({ id: "s1", pageSize: 20 }); } },
    { id: "test.plugin", version: "2.0.0", granted: ["sessions:history"], token: "t" },
  );
  assert.equal(page!.hasMore, true);
  assert.equal(page!.nextBefore, 12);
  assert.equal(page!.messages.length, 1);
  runtime.dispose();
});

test("a command runs the owner's own body and returns its real answer", async () => {
  const fake = fakeHosts();
  const sideEffects: string[] = [];
  const runtime = createPluginRuntime({
    slots: {},
    ...fake.hosts,
    request: async (path, body) => {
      if (path === "/plugin-runtime/commands.register") {
        const params = (body as { params: { name: string; title?: string } }).params;
        return { value: { name: params.name, pluginId: "kimicode-plus.owner", pluginName: "Owner", title: params.title } };
      }
      if (path !== "/plugin-runtime/commands.invoke") return { value: {} };
      const name = (body as { params: { command: string } }).params.command;
      if (name === "multiSession.open") {
        // The core authorizes the owner and forwards the args it was given.
        return { value: { command: name, ownerId: "kimicode-plus.owner", owner: "Owner", title: "同屏打开", args: { sessionId: "s1" } } };
      }
      throw new Error("没有插件注册命令 " + name);
    },
  });
  // The owner registers a body; the caller is a different plugin.
  await runtime.activate(
    {
      activate: async context => {
        await context.commands!.register("multiSession.open", {
          title: "同屏打开",
          run: (args: unknown) => {
            const input = args as { sessionId: string };
            sideEffects.push("opened:" + input.sessionId);
            return { opened: input.sessionId };
          },
        });
      },
    },
    { id: "kimicode-plus.owner", version: "2.0.0", granted: ["commands"], token: "t-owner" },
  );
  let answer: unknown = null;
  let failure: unknown = null;
  await runtime.activate(
    {
      activate: async context => {
        answer = await context.commands!.invoke("multiSession.open", { sessionId: "s1" });
        failure = await context.commands!.invoke("missing.command").catch(error => error);
      },
    },
    { id: "kimicode-plus.caller", version: "2.0.0", granted: ["commands"], token: "t-caller" },
  );
  assert.deepEqual(sideEffects, ["opened:s1"], "the owner's body did not run with the forwarded args");
  assert.deepEqual(answer, { opened: "s1" }, "the caller received the protocol object instead of the command's answer");
  assert.match(String(failure), /没有插件注册命令/);

  // A body is gone with its owner: the same call must now fail honestly.
  runtime.deactivate("kimicode-plus.owner");
  let afterDisable: unknown = null;
  await runtime.activate(
    {
      activate: async context => {
        afterDisable = await context.commands!.invoke("multiSession.open", { sessionId: "s2" }).catch(error => error);
      },
    },
    { id: "kimicode-plus.caller2", version: "2.0.0", granted: ["commands"], token: "t-caller2" },
  );
  assert.match(String(afterDisable), /没有可执行实现/);
  assert.deepEqual(sideEffects, ["opened:s1"], "a disabled owner still ran its command body");
  runtime.dispose();
});

test("a command whose owner has no local body fails instead of returning metadata", async () => {
  const fake = fakeHosts();
  const runtime = createPluginRuntime({
    slots: {},
    ...fake.hosts,
    request: async (path, body) => {
      if (path !== "/plugin-runtime/commands.invoke") return { value: {} };
      const name = (body as { params: { command: string } }).params.command;
      // The core knows the command and its owner, but that owner registered no
      // body in this renderer: that is a truthful "unavailable", not a success.
      return { value: { command: name, ownerId: "kimicode-plus.absent", owner: "Absent" } };
    },
  });
  let failure: unknown = null;
  await runtime.activate(
    {
      activate: async context => {
        failure = await context.commands!.invoke("multiSession.open", {}).catch(error => error);
      },
    },
    { id: "test.plugin", version: "2.0.0", granted: ["commands"], token: "t" },
  );
  assert.match(String(failure), /PLUGIN_COMMAND_UNAVAILABLE|没有可执行实现/);
  runtime.dispose();
});

test("a plugin is told its own manifest apiVersion, not the host's newest", async () => {
  const seen: Array<{ id: string; dataVersion: number }> = [];
  const runtime = createPluginRuntime({ slots: {}, request: async () => ({ value: {} }) });
  await runtime.activate(
    { activate: context => { seen.push({ id: context.plugin.id, dataVersion: context.plugin.dataVersion }); } },
    { id: "test.v1", version: "1.0.0", apiVersion: 1, granted: [], token: "t1" },
  );
  await runtime.activate(
    { activate: context => { seen.push({ id: context.plugin.id, dataVersion: context.plugin.dataVersion }); } },
    { id: "test.v2", version: "2.0.0", apiVersion: 2, granted: [], token: "t2" },
  );
  assert.deepEqual(seen, [
    { id: "test.v1", dataVersion: 1 },
    { id: "test.v2", dataVersion: 2 },
  ]);
  runtime.dispose();
});

test("ui.pickDirectory requires workspace capability and handles selection and cancellation", async () => {
  const receivedOptions: Array<{ title?: string; defaultPath?: string } | undefined> = [];
  let nextReturn: string | null = "  /tmp/project-alpha  ";
  const runtime = createPluginRuntime({
    slots: {},
    request: async () => ({ value: {} }),
    pickDirectory: async opts => {
      receivedOptions.push(opts);
      return nextReturn;
    },
  });

  let denied: unknown = null;
  await runtime.activate(
    {
      activate: async context => {
        denied = await context.ui.pickDirectory!({ title: "选目录" }).catch(error => error);
      },
    },
    { id: "test.unprivileged", version: "1.0.0", apiVersion: 2, granted: ["ui:thinking"], token: "t-denied" },
  );
  assert.match(String(denied), /打开目录选择器的能力/);

  let picked: string | null = null;
  let canceled: string | null = "not-null";
  await runtime.activate(
    {
      activate: async context => {
        picked = await context.ui.pickDirectory!({ title: "选择任务目录", defaultPath: "/tmp" });
        nextReturn = "";
        canceled = await context.ui.pickDirectory!({});
      },
    },
    { id: "test.scheduler", version: "1.0.1", apiVersion: 2, granted: ["schedule:manage"], token: "t-sched" },
  );
  assert.equal(picked, "/tmp/project-alpha");
  assert.equal(canceled, null);
  assert.deepEqual(receivedOptions, [{ title: "选择任务目录", defaultPath: "/tmp" }, {}]);
  runtime.dispose();
});

test("a plugin can replace its own command callback by registering again", async () => {
  const runtime = createPluginRuntime({
    slots: {},
    request: async (path, body) => {
      if (path === "/plugin-runtime/commands.register") {
        const params = (body as { params: { name: string } }).params;
        return { value: { name: params.name, title: params.name } };
      }
      return { value: {} };
    },
  });
  let context: Parameters<Parameters<typeof runtime.activate>[0]["activate"]>[0] | null = null;
  await runtime.activate(
    {
      activate: async ctx => {
        context = ctx;
        await ctx.commands?.register("demo.run", { run: () => "first" });
      },
    },
    { id: "plugin.cmd", version: "1.0.0", granted: ["commands"], token: "t" },
  );
  assert.equal(await runtime.invokeLocal({ command: "demo.run", ownerId: "plugin.cmd" }), "first");
  await context!.commands!.register("demo.run", { run: () => "second" });
  assert.equal(
    await runtime.invokeLocal({ command: "demo.run", ownerId: "plugin.cmd" }),
    "second",
    "re-registering a command kept the stale callback",
  );
  runtime.dispose();
});

test("concurrent activate calls for the same plugin share one in-flight activation", async () => {
  const host = fakeElement();
  const runtime = createPluginRuntime({
    slots: { sidebar: () => host },
    request: async () => ({ value: {} }),
  });
  let release!: () => void;
  const gate = new Promise<void>(resolve => {
    release = resolve;
  });
  let activateCalls = 0;
  const module = {
    activate: async (context: Parameters<Parameters<typeof runtime.activate>[0]["activate"]>[0]) => {
      activateCalls += 1;
      await gate;
      context.ui.mount("sidebar", () => {});
    },
  };
  const install = { id: "plugin.singleflight", version: "1.0.0", granted: ["ui:sidebar"], token: "t" };
  const first = runtime.activate(module, install);
  const second = runtime.activate(module, install);
  assert.strictEqual(first, second, "concurrent activate did not reuse the in-flight promise");

  release();
  const [one, two] = await Promise.all([first, second]);
  assert.strictEqual(one, two);
  assert.equal(activateCalls, 1, "module.activate executed more than once");
  assert.equal(host.children.length, 1, "sidebar slot mounted more than once");
  assert.deepEqual(runtime.stats(), { plugins: 1, decorators: 0 });
  runtime.dispose();
});

test("deactivating a plugin while activation is pending cancels and cleans up without reporting failure", async () => {
  const host = fakeElement();
  const failures: Array<{ id: string; error: unknown }> = [];
  const runtime = createPluginRuntime({
    slots: { sidebar: () => host },
    onError: (id, error) => failures.push({ id, error }),
    request: async path => {
      if (path === "/plugin-runtime/events.poll") return { value: { events: [], next: 1 } };
      return { value: {} };
    },
  });
  let release!: () => void;
  const gate = new Promise<void>(resolve => {
    release = resolve;
  });
  let onDisposeRan = false;
  let returnedDisposeRan = false;
  const module = {
    activate: async (context: Parameters<Parameters<typeof runtime.activate>[0]["activate"]>[0]) => {
      context.onDispose(() => {
        onDisposeRan = true;
      });
      await gate;
      context.ui.mount("sidebar", () => {});
      context.events.on("cache", () => {});
      return {
        dispose() {
          returnedDisposeRan = true;
        },
      };
    },
  };
  const install = {
    id: "plugin.cancelled",
    version: "1.0.0",
    granted: ["ui:sidebar", "metrics:read"],
    token: "t",
  };
  const pending = runtime.activate(module, install);
  runtime.deactivate(install.id);

  await assert.rejects(
    () => pending,
    (error: unknown) =>
      error instanceof PluginError &&
      error.status === 409 &&
      error.code === "PLUGIN_DISABLED" &&
      /插件已停用/.test(error.message),
  );
  assert.equal(onDisposeRan, true, "onDispose callback did not run");
  release();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(returnedDisposeRan, true, "returned dispose callback did not run");
  assert.equal(host.children.length, 0, "mounted slot leaked after cancelled activation");
  assert.equal(runtime.get(install.id), null, "cancelled plugin was registered as active");
  assert.equal(runtime.stats().plugins, 0);
  assert.equal(failures.length, 0, "deliberate deactivation was reported as an activation failure");
  const deadline = Date.now() + 250;
  while (runtime.eventLoops() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(runtime.eventLoops(), 0, "event loop leaked after cancelled activation");
  runtime.dispose();
});

test("disposing the runtime while activation is pending cancels and cleans up", async () => {
  const host = fakeElement();
  const failures: Array<{ id: string; error: unknown }> = [];
  const runtime = createPluginRuntime({
    slots: { sidebar: () => host },
    onError: (id, error) => failures.push({ id, error }),
    request: async () => ({ value: {} }),
  });
  let release!: () => void;
  const gate = new Promise<void>(resolve => {
    release = resolve;
  });
  let cleaned = false;
  const pending = runtime.activate(
    {
      activate: async context => {
        await gate;
        context.ui.mount("sidebar", () => {});
        return () => {
          cleaned = true;
        };
      },
    },
    { id: "plugin.disposed", version: "1.0.0", granted: ["ui:sidebar"], token: "t" },
  );
  runtime.dispose();

  await assert.rejects(
    () => pending,
    (error: unknown) => error instanceof PluginError && error.code === "PLUGIN_DISABLED",
  );
  release();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(cleaned, true);
  assert.equal(host.children.length, 0);
  assert.equal(runtime.get("plugin.disposed"), null);
  assert.equal(failures.length, 0);
});

test("synchronous re-entrant activate reuses the in-flight promise and activates once", async () => {
  const host = fakeElement();
  const runtime = createPluginRuntime({
    slots: { sidebar: () => host },
    request: async () => ({ value: {} }),
  });
  let activateCalls = 0;
  let reentrant: Promise<unknown> | null = null;
  let release!: () => void;
  const gate = new Promise<void>(resolve => {
    release = resolve;
  });
  const install = { id: "plugin.reentrant", version: "1.0.0", granted: ["ui:sidebar"], token: "t" };
  const module = {
    activate: async (context: Parameters<Parameters<typeof runtime.activate>[0]["activate"]>[0]) => {
      activateCalls += 1;
      reentrant = runtime.activate(module, install);
      context.ui.mount("sidebar", () => {});
      await gate;
    },
  };
  const outer = runtime.activate(module, install);
  assert.strictEqual(reentrant, outer, "synchronous re-entrant activate did not receive the same promise");
  assert.equal(activateCalls, 1, "module.activate ran more than once on synchronous re-entry");

  release();
  const [one, two] = await Promise.all([outer, reentrant!]);
  assert.strictEqual(one, two);
  assert.equal(host.children.length, 1);
  runtime.dispose();
});

test("deactivating or disposing while activation never settles synchronously disposes mounted resources", async () => {
  const host = fakeElement();
  const failures: Array<{ id: string; error: unknown }> = [];
  const runtime = createPluginRuntime({
    slots: { sidebar: () => host },
    onError: (id, error) => failures.push({ id, error }),
    request: async path => {
      if (path === "/plugin-runtime/events.poll") return { value: { events: [], next: 1 } };
      return { value: {} };
    },
  });
  let onDisposeRan = false;
  let mountCleaned = false;
  const never = new Promise<void>(() => {});
  const stalledPromise = runtime.activate(
    {
      activate: async context => {
        context.onDispose(() => {
          onDisposeRan = true;
        });
        context.ui.mount("sidebar", () => () => {
          mountCleaned = true;
        });
        context.events.on("cache", () => {});
        await never;
      },
    },
    { id: "plugin.stalled", version: "1.0.0", granted: ["ui:sidebar", "metrics:read"], token: "t" },
  );
  assert.equal(host.children.length, 1);
  assert.equal(onDisposeRan, false);
  assert.equal(mountCleaned, false);

  runtime.deactivate("plugin.stalled");
  assert.equal(onDisposeRan, true, "onDispose did not run synchronously on deactivate");
  assert.equal(mountCleaned, true, "mounted cleanup did not run synchronously on deactivate");
  assert.equal(host.children.length, 0, "mounted slot leaked when activation never resolved");
  assert.equal(runtime.get("plugin.stalled"), null);
  await assert.rejects(
    () => stalledPromise,
    (error: unknown) =>
      error instanceof PluginError &&
      error.status === 409 &&
      error.code === "PLUGIN_DISABLED" &&
      /插件已停用/.test(error.message),
  );
  assert.equal(failures.length, 0);
  const deadline = Date.now() + 250;
  while (runtime.eventLoops() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(runtime.eventLoops(), 0, "event loop leaked after deactivating stalled activation");

  let disposeCleanupRan = false;
  const stalledDisposePromise = runtime.activate(
    {
      activate: async context => {
        context.onDispose(() => {
          disposeCleanupRan = true;
        });
        context.ui.mount("sidebar", () => {});
        await never;
      },
    },
    { id: "plugin.stalled-dispose", version: "1.0.0", granted: ["ui:sidebar"], token: "t2" },
  );
  assert.equal(host.children.length, 1);
  runtime.dispose();
  assert.equal(disposeCleanupRan, true, "runtime.dispose did not synchronously clean up stalled activation");
  assert.equal(host.children.length, 0);
  await assert.rejects(
    () => stalledDisposePromise,
    (error: unknown) =>
      error instanceof PluginError &&
      error.status === 409 &&
      error.code === "PLUGIN_DISABLED" &&
      /插件已停用/.test(error.message),
  );
  assert.equal(failures.length, 0);
});

test("mountSettings scopes ctx.onDispose to the settings panel and cleans up during pending mount", async () => {
  const runtime = createPluginRuntime({ slots: {}, request: async () => ({ value: {} }) });
  let pluginDisposed = false;
  const active = await runtime.activate(
    {
      activate: context => {
        context.onDispose(() => {
          pluginDisposed = true;
        });
      },
    },
    { id: "plugin.settings-scope", version: "1.0.0", granted: ["ui:settings"], token: "t" },
  );

  // Closing the settings panel disposes settings ctx.onDispose without disabling the plugin.
  const page = fakeElement();
  let settingsDisposed = 0;
  const handle = await active.mountSettings(
    {
      renderSettings: (context, element) => {
        element.append((element.ownerDocument as unknown as { createElement(tag: string): HTMLElement }).createElement("section"));
        context.onDispose(() => {
          settingsDisposed += 1;
        });
      },
    },
    page as unknown as HTMLElement,
  );
  assert.equal(page.children.length, 1);
  handle.dispose();
  assert.equal(settingsDisposed, 1, "settings ctx.onDispose did not run when settings handle was disposed");
  assert.equal(page.children.length, 0);
  assert.equal(pluginDisposed, false, "disposing settings panel unexpectedly disposed the plugin");
  assert.strictEqual(runtime.get("plugin.settings-scope"), active);

  // Deactivating the plugin while renderSettings is awaiting immediately runs registered cleanup and clears late DOM.
  let releasePending!: () => void;
  const pendingGate = new Promise<void>(resolve => {
    releasePending = resolve;
  });
  let earlyDisposed = false;
  let returnedDisposed = false;
  const pendingPage = fakeElement();
  const mountPromise = active.mountSettings(
    {
      renderSettings: async (context, element) => {
        element.append((element.ownerDocument as unknown as { createElement(tag: string): HTMLElement }).createElement("section"));
        context.onDispose(() => {
          earlyDisposed = true;
        });
        await pendingGate;
        element.append((element.ownerDocument as unknown as { createElement(tag: string): HTMLElement }).createElement("div"));
        return () => {
          returnedDisposed = true;
        };
      },
    },
    pendingPage as unknown as HTMLElement,
  );
  assert.equal(pendingPage.children.length, 1);

  runtime.deactivate("plugin.settings-scope");
  assert.equal(earlyDisposed, true, "settings onDispose did not run synchronously on plugin deactivation");
  assert.equal(pendingPage.children.length, 0, "settings container was not cleared synchronously on deactivation");

  releasePending();
  await mountPromise;
  assert.equal(returnedDisposed, true, "returned settings cleanup did not run after deactivation");
  assert.equal(pendingPage.children.length, 0, "late DOM mounted after deactivation leaked in settings container");
  runtime.dispose();
});

test("late completion of a released mountSettings does not clear or pollute a newly mounted settings container", async () => {
  const runtime = createPluginRuntime({ slots: {}, request: async () => ({ value: {} }) });
  const doc = new FakeDocument();
  const sharedElement = doc.createElement("div");
  doc.body.append(sharedElement);

  const oldPlugin = await runtime.activate(
    { activate: () => {} },
    { id: "plugin.settings-race", version: "1.0.0", granted: ["ui:settings"], token: "t1" },
  );

  let releaseOldRender!: () => void;
  const oldGate = new Promise<void>(resolve => {
    releaseOldRender = resolve;
  });
  let oldEarlyDisposed = false;
  let oldReturnedDisposed = false;

  const oldMount = oldPlugin.mountSettings(
    {
      renderSettings: async (context, element) => {
        const early = doc.createElement("section");
        early.className = "old-early";
        early.textContent = "Old Early";
        element.append(early as unknown as HTMLElement);
        context.onDispose(() => {
          oldEarlyDisposed = true;
        });
        await oldGate;
        const late = doc.createElement("div");
        late.className = "old-late";
        late.textContent = "Old Late";
        element.append(late as unknown as HTMLElement);
        return () => {
          oldReturnedDisposed = true;
        };
      },
    },
    sharedElement as unknown as HTMLElement,
  );
  assert.equal(sharedElement.querySelector(".old-early")?.textContent, "Old Early");

  runtime.deactivate("plugin.settings-race");
  assert.equal(oldEarlyDisposed, true);
  assert.equal(sharedElement.children.length, 0);

  const newPlugin = await runtime.activate(
    { activate: () => {} },
    { id: "plugin.settings-race", version: "2.0.0", granted: ["ui:settings"], token: "t2" },
  );
  const newHandle = await newPlugin.mountSettings(
    {
      renderSettings: (_context, element) => {
        const panel = doc.createElement("section");
        panel.className = "new-settings";
        panel.textContent = "New Settings v2";
        element.append(panel as unknown as HTMLElement);
      },
    },
    sharedElement as unknown as HTMLElement,
  );
  assert.equal(sharedElement.children.length, 1);
  assert.equal(sharedElement.querySelector(".new-settings")?.textContent, "New Settings v2");

  releaseOldRender();
  const oldHandle = await oldMount;
  oldHandle.dispose();

  assert.equal(oldReturnedDisposed, true, "stale returned cleanup did not run");
  assert.equal(sharedElement.children.length, 1, "stale settings cleanup cleared the new settings container");
  assert.equal(
    sharedElement.querySelector(".new-settings")?.textContent,
    "New Settings v2",
    "new settings content was lost after stale renderSettings settled",
  );
  assert.equal(sharedElement.querySelector(".old-early"), null, "stale early node leaked into shared container");
  assert.equal(sharedElement.querySelector(".old-late"), null, "stale late node leaked into shared container");

  // Also verify overlapping mounts on the same active plugin where the older mount resolves and disposes late.
  let releaseOverlap!: () => void;
  const overlapGate = new Promise<void>(resolve => {
    releaseOverlap = resolve;
  });
  const staleMount = newPlugin.mountSettings(
    {
      renderSettings: async (_context, element) => {
        await overlapGate;
        const stale = doc.createElement("div");
        stale.className = "overlap-stale";
        stale.textContent = "Overlap Stale";
        element.append(stale as unknown as HTMLElement);
      },
    },
    sharedElement as unknown as HTMLElement,
  );
  const v3Handle = await newPlugin.mountSettings(
    {
      renderSettings: (_context, element) => {
        const panel = doc.createElement("section");
        panel.className = "v3-settings";
        panel.textContent = "New Settings v3";
        element.append(panel as unknown as HTMLElement);
      },
    },
    sharedElement as unknown as HTMLElement,
  );
  releaseOverlap();
  const staleHandle = await staleMount;
  staleHandle.dispose();

  assert.equal(sharedElement.children.length, 1);
  assert.equal(sharedElement.querySelector(".v3-settings")?.textContent, "New Settings v3");
  assert.equal(sharedElement.querySelector(".overlap-stale"), null);

  newHandle.dispose();
  v3Handle.dispose();
  assert.equal(sharedElement.children.length, 0);
  runtime.dispose();
});

test("mountSettings propagates AbortSignal to childScope for synchronous listener disposal and suppresses post-abort fault reporting", async () => {
  const faults: Array<{ id: string; error: unknown }> = [];
  const runtime = createPluginRuntime({
    slots: {},
    request: async () => ({ value: {} }),
    onError: (id, error) => faults.push({ id, error }),
  });
  const doc = new FakeDocument();
  const hostElement = doc.createElement("div");
  doc.body.append(hostElement);

  const active = await runtime.activate(
    { activate: () => {} },
    { id: "kimicode-plus.kct", version: "1.0.4", granted: ["ui:settings"], token: "tok-kct" },
  );

  // 1. Pre-aborted signal fails immediately with SETTINGS_MOUNT_CANCELLED without touching DOM or reporting faults.
  const preAborted = new AbortController();
  preAborted.abort();
  let preAbortedCalled = false;
  await assert.rejects(
    active.mountSettings(
      {
        renderSettings: () => {
          preAbortedCalled = true;
        },
      },
      hostElement as unknown as HTMLElement,
      { signal: preAborted.signal },
    ),
    (err: { code?: string }) => err?.code === "SETTINGS_MOUNT_CANCELLED",
  );
  assert.equal(preAbortedCalled, false);
  assert.equal(hostElement.children.length, 0);
  assert.equal(faults.length, 0);

  // 2. KCT-style settings module registers window listener + ctx.onDispose before awaiting async credentials.list.
  const fakeWindow = new EventTarget();
  let settingsEventsReceived = 0;
  let rejectPending!: (err: Error) => void;
  const pendingCredentials = new Promise<void>((_resolve, reject) => {
    rejectPending = reject;
  });

  const controllerA = new AbortController();
  const mountA = active.mountSettings(
    {
      renderSettings: async (ctx, element) => {
        const card = doc.createElement("section");
        card.className = "kct-panel-a";
        element.append(card as unknown as HTMLElement);
        const onSettings = () => {
          settingsEventsReceived += 1;
        };
        fakeWindow.addEventListener("ekdp-kct:settings", onSettings);
        ctx.onDispose(() => {
          fakeWindow.removeEventListener("ekdp-kct:settings", onSettings);
          card.remove();
        });
        await pendingCredentials;
      },
    },
    hostElement as unknown as HTMLElement,
    { signal: controllerA.signal },
  );

  // Listener is active while panel A is open.
  fakeWindow.dispatchEvent(new Event("ekdp-kct:settings"));
  assert.equal(settingsEventsReceived, 1);

  // Closing panel A triggers AbortSignal -> ctx.onDispose MUST remove listener synchronously before async request settles.
  controllerA.abort();
  assert.equal(hostElement.children.length, 0, "aborted panel mountRoot must be removed immediately");
  fakeWindow.dispatchEvent(new Event("ekdp-kct:settings"));
  assert.equal(settingsEventsReceived, 1, "window listener must be removed synchronously on abort before async request returns");

  // Reopen panel B for the same plugin before panel A's pending request rejects.
  let panelBEvents = 0;
  const controllerB = new AbortController();
  const handleB = await active.mountSettings(
    {
      renderSettings: (ctx, element) => {
        const card = doc.createElement("section");
        card.className = "kct-panel-b";
        element.append(card as unknown as HTMLElement);
        const onSettings = () => {
          panelBEvents += 1;
        };
        fakeWindow.addEventListener("ekdp-kct:settings", onSettings);
        ctx.onDispose(() => {
          fakeWindow.removeEventListener("ekdp-kct:settings", onSettings);
          card.remove();
        });
      },
    },
    hostElement as unknown as HTMLElement,
    { signal: controllerB.signal },
  );

  // Reject panel A's stale async request: must NOT call onError / PLUGIN_SETTINGS_FAILED and must leave panel B intact.
  rejectPending(new Error("credentials.list failed after close"));
  await assert.rejects(mountA, /credentials\.list failed after close/);
  assert.equal(faults.length, 0, "rejection after AbortSignal must never be reported as PLUGIN_SETTINGS_FAILED");
  assert.ok(hostElement.querySelector(".kct-panel-b"), "reopened panel B must stay mounted");
  fakeWindow.dispatchEvent(new Event("ekdp-kct:settings"));
  assert.equal(settingsEventsReceived, 1);
  assert.equal(panelBEvents, 1);

  // 3. A genuine non-aborted renderSettings failure while plugin is active STILL reports PLUGIN_SETTINGS_FAILED.
  const controllerFail = new AbortController();
  const failEl = doc.createElement("div");
  await assert.rejects(
    active.mountSettings(
      {
        renderSettings: async () => {
          throw new Error("real render crash");
        },
      },
      failEl as unknown as HTMLElement,
      { signal: controllerFail.signal },
    ),
    /real render crash/,
  );
  assert.equal(faults.length, 1);
  assert.equal(faults[0]!.id, "kimicode-plus.kct");
  assert.equal((faults[0]!.error as { code?: string }).code, "PLUGIN_SETTINGS_FAILED");

  handleB.dispose();
  runtime.dispose();
});

test("the event pump forwards the authoritative bus sequence into the payload", async () => {
  const delivered: Array<Record<string, unknown>> = [];
  let polls = 0;
  const runtime = createPluginRuntime({
    slots: {},
    request: async (path, body) => {
      if (path === "/plugin-runtime/events.poll") {
        polls++;
        if (polls === 1) {
          return {
            value: {
              events: [
                { sequence: 41, scope: "recovery", value: { type: "recovery.rate_limited", sessionId: "s1" } },
                { sequence: 42, scope: "recovery", value: { type: "recovery.resumed", sessionId: "s2", seq: 999, at: "own" } },
                { sequence: 43, scope: "recovery", value: "plain-string" },
              ],
              next: 43,
            },
          };
        }
        return { value: { events: [], next: 43 } };
      }
      return { value: {} };
    },
  });
  try {
    await runtime.activate(
      { activate: context => { context.events.on("recovery", value => delivered.push(value as Record<string, unknown>)); } },
      { id: "plugin.relay", version: "1.0.0", granted: ["metrics:read"], token: "t" },
    );
    const deadline = Date.now() + 1500;
    while (delivered.length < 3 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(delivered.length, 3, `expected 3 events, got ${delivered.length}`);
    // A payload without ordering gains the envelope's authoritative numbers.
    assert.equal(delivered[0]!._seq, 41);
    assert.equal(delivered[0]!.seq, 41);
    // A payload that already carries its own seq keeps it; _seq stays the bus truth.
    assert.equal(delivered[1]!.seq, 999);
    assert.equal(delivered[1]!._seq, 42);
    assert.equal(delivered[1]!.at, "own");
    // Non-object payloads pass through untouched.
    assert.equal(delivered[2]!, "plain-string");
  } finally {
    runtime.dispose();
  }
});

test("the event pump resets cursor to 0 and immediately re-polls when bootId changes after core restart", async () => {
  const delivered: Array<Record<string, unknown>> = [];
  const requestedAfters: number[] = [];
  let restarted = false;
  const runtime = createPluginRuntime({
    slots: {},
    request: async (path, body) => {
      if (path === "/plugin-runtime/events.poll") {
        const after = Number((body as { params?: { after?: number } })?.params?.after ?? 0);
        requestedAfters.push(after);
        if (!restarted) {
          if (after === 0) {
            return {
              value: {
                bootId: "boot-old",
                events: [{ sequence: 8, scope: "recovery", value: { type: "recovery.old", seq: 8 } }],
                next: 8,
              },
            };
          }
          // Simulate core restart before the second poll completes: new core has seq 1..3
          restarted = true;
          return {
            value: {
              bootId: "boot-new",
              events: [],
              next: 3,
              reset: true,
            },
          };
        }
        if (after === 0) {
          return {
            value: {
              bootId: "boot-new",
              events: [
                { sequence: 1, scope: "recovery", value: { type: "recovery.new1" } },
                { sequence: 2, scope: "recovery", value: { type: "recovery.new2" } },
                { sequence: 3, scope: "recovery", value: { type: "recovery.new3" } },
              ],
              next: 3,
            },
          };
        }
        return { value: { bootId: "boot-new", events: [], next: 3 } };
      }
      return { value: {} };
    },
  });
  try {
    await runtime.activate(
      { activate: context => { context.events.on("recovery", value => delivered.push(value as Record<string, unknown>)); } },
      { id: "plugin.bootreset", version: "1.0.0", granted: ["metrics:read"], token: "t" },
    );
    const deadline = Date.now() + 1500;
    while (delivered.length < 4 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(delivered.length, 4, `expected 4 events (1 old + 3 new), got ${delivered.length}`);
    assert.equal(delivered[0]!._bootId, "boot-old");
    assert.equal(delivered[0]!._seq, 8);
    assert.equal(delivered[1]!._bootId, "boot-new");
    assert.equal(delivered[1]!._seq, 1);
    assert.equal(delivered[2]!._seq, 2);
    assert.equal(delivered[3]!._seq, 3);
    assert.deepEqual(requestedAfters.slice(0, 3), [0, 8, 0]);
  } finally {
    runtime.dispose();
  }
});

test("ctx.storage.compareAndSet sends expectedExists and decodes JSON current value", async () => {
  const calls: Array<{ path: string; params: Record<string, unknown> }> = [];
  const runtime = createPluginRuntime({
    slots: {},
    request: async (path, body) => {
      const params = ((body as { params?: Record<string, unknown> } | undefined)?.params ?? {}) as Record<string, unknown>;
      calls.push({ path, params });
      if (path === "/plugin-runtime/storage.cas" && params.expectedExists === false) {
        return { value: { swapped: true, found: true, current: JSON.stringify({ status: "active" }) } };
      }
      if (path === "/plugin-runtime/storage.cas" && params.expectedExists === true) {
        return { value: { swapped: false, found: true, current: JSON.stringify({ status: "revoked", revoked: true }) } };
      }
      return { value: {} };
    },
  });
  try {
    let casCreate: unknown;
    let casMismatch: unknown;
    await runtime.activate(
      {
        activate: async context => {
          casCreate = await context.storage.compareAndSet!("pass.guard.s1", undefined, { status: "active" });
          casMismatch = await context.storage.compareAndSet!("pass.guard.s1", { status: "active" }, { status: "active", allowedRoot: "/proj" });
        },
      },
      { id: "plugin.castest", version: "1.0.0", granted: ["storage"], token: "t" },
    );
    assert.equal(calls.length, 2);
    assert.equal(calls[0]!.path, "/plugin-runtime/storage.cas");
    assert.equal(calls[0]!.params.expectedExists, false);
    assert.deepEqual(casCreate, { swapped: true, found: true, current: { status: "active" } });
    assert.equal(calls[1]!.params.expectedExists, true);
    assert.deepEqual(casMismatch, { swapped: false, found: true, current: { status: "revoked", revoked: true } });
  } finally {
    runtime.dispose();
  }
});

test("createSharedReads treats schedule.prefs as a write and cross-invalidates automation and recovery", async () => {
  const reads = createSharedReads();
  const gate = reads.forPlugin(() => true);
  let listCalls = 0;
  let prefsCalls = 0;
  let recoveryCalls = 0;
  let automationCalls = 0;

  await gate("schedule.list", {}, undefined, async () => ({ rev: ++listCalls }));
  const cachedList = await gate("schedule.list", {}, undefined, async () => ({ rev: ++listCalls }));
  assert.deepEqual(cachedList, { rev: 1 });

  await gate("schedule.prefs", { autoMarkRead: true }, undefined, async () => ({ n: ++prefsCalls }));
  await gate("schedule.prefs", { autoMarkRead: true }, undefined, async () => ({ n: ++prefsCalls }));
  assert.equal(prefsCalls, 2, "schedule.prefs must never be served from read cache");

  const refreshedList = await gate("schedule.list", {}, undefined, async () => ({ rev: ++listCalls }));
  assert.deepEqual(refreshedList, { rev: 2 }, "schedule.prefs must invalidate cached schedule.list");

  await gate("recovery.get", {}, undefined, async () => ({ rev: ++recoveryCalls }));
  await gate("automation.set", { recovery: { enabled: true } }, undefined, async () => ({ ok: true }));
  const refreshedRecovery = await gate("recovery.get", {}, undefined, async () => ({ rev: ++recoveryCalls }));
  assert.deepEqual(refreshedRecovery, { rev: 2 }, "automation.set must invalidate cached recovery.get");

  await gate("automation.get", {}, undefined, async () => ({ rev: ++automationCalls }));
  await gate("recovery.watch", { id: "s1", kind: "session" }, undefined, async () => ({ ok: true }));
  const refreshedAutomation = await gate("automation.get", {}, undefined, async () => ({ rev: ++automationCalls }));
  assert.deepEqual(refreshedAutomation, { rev: 2 }, "recovery.watch must invalidate cached automation.get");
});

test("schedule summary is an independent read-only grant", () => {
  assert.equal(actionAllowed("schedule.summary", ["schedule:summary"]), true);
  assert.equal(actionAllowed("schedule.summary", ["schedule:manage", "metrics:read"]), false);
  for (const action of ["schedule.list", "schedule.runs", "schedule.save", "schedule.runNow", "schedule.markRead"]) {
    assert.equal(actionAllowed(action, ["schedule:summary"]), false);
  }
});

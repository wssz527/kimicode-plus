import assert from "node:assert/strict";
import test from "node:test";
import { createPluginRuntime, DARK_THEME_TOKENS, LIGHT_THEME_TOKENS } from "../src/plugin-runtime/runtime.js";
import { buildSandboxSrcdoc } from "../src/plugin-runtime/sandbox.js";
import type { PluginContext, PluginTheme } from "../src/plugin-sdk/index.js";
import { createEventPump } from "../src/plugin-runtime/event-pump.js";
import { Scope } from "../src/plugin-runtime/scope.js";

async function connect(runtime: ReturnType<typeof createPluginRuntime>, id: string, granted: string[], start?: (context: PluginContext) => void) {
  let context!: PluginContext;
  await runtime.activate({ activate(ctx) { context = ctx; start?.(ctx); } }, { id, version: "1.0.0", granted, token: id });
  return context;
}

async function until(condition: () => boolean) {
  const timeout = Date.now() + 1000;
  while (!condition() && Date.now() < timeout) await new Promise(resolve => setTimeout(resolve, 5));
  assert.ok(condition(), "condition did not settle");
}

test("shared reads isolate results, honor local grants and cancellation, and invalidate related data after writes", async t => {
  const reads: string[] = [];
  const runtime = createPluginRuntime({ slots: {}, request: async path => {
    if (path.endsWith("sessions.view") || path.endsWith("cache.summary")) {
      reads.push(path);
      return { value: { record: { revision: reads.length } } };
    }
    return { value: {} };
  } });
  t.after(() => runtime.dispose());
  const a = await connect(runtime, "test.a", ["sessions:read", "sessions:send", "metrics:read"]);
  const b = await connect(runtime, "test.b", ["sessions:read"]);
  const denied = await connect(runtime, "test.denied", []);
  type Result = { record: { revision: number } };
  const controller = new AbortController();
  const abortable = a.core.request as (action: string, params: unknown, options: { signal: AbortSignal }) => Promise<unknown>;
  const cancelled = abortable("sessions.view", { id: "s", query: { x: 1, y: 2 } }, { signal: controller.signal });
  const first = a.core.request<Result>("sessions.view", { id: "s", query: { x: 1, y: 2 } });
  const second = b.core.request<Result>("sessions.view", { query: { y: 2, x: 1 }, id: "s" });
  controller.abort();
  await assert.rejects(cancelled, { code: "PLUGIN_SANDBOX_DISPOSED" });
  const [left, right] = await Promise.all([first, second]);
  left.record.revision = 9;
  assert.equal(right.record.revision, 1);
  await assert.rejects(denied.core.request("sessions.view", { id: "s", query: { x: 1, y: 2 } }), { code: "PLUGIN_CAPABILITY_DENIED" });
  assert.equal(reads.length, 1);
  await a.core.request("cache.summary");
  await a.core.request("sessions.send", { id: "s", text: "next" });
  await a.core.request("cache.summary");
  const after = await b.core.request<Result>("sessions.view", { id: "s", query: { x: 1, y: 2 } });
  assert.equal(after.record.revision, 3);
  assert.equal(reads.length, 3);
});

test("shared reads retry failures and expire cached results after 1500 ms", async t => {
  const now = t.mock.method(Date, "now", () => 1000);
  let attempts = 0;
  const runtime = createPluginRuntime({ slots: {}, request: async path => {
    if (!path.endsWith("sessions.list")) return { value: {} };
    if (++attempts === 1) throw new Error("transient failure");
    return { value: attempts };
  } });
  t.after(() => runtime.dispose());
  const ctx = await connect(runtime, "test.expiry", ["sessions:read"]);
  await assert.rejects(ctx.core.request("sessions.list"), /transient failure/);
  assert.equal(await ctx.core.request("sessions.list"), 2);
  now.mock.mockImplementation(() => 2499);
  assert.equal(await ctx.core.request("sessions.list"), 2);
  now.mock.mockImplementation(() => 2500);
  assert.equal(await ctx.core.request("sessions.list"), 3);
});

test("a scoped event invalidates an in-flight read without caching its stale response", async t => {
  let resolveRead!: (response: unknown) => void;
  let resolvePoll!: (response: unknown) => void;
  let invalidated = false;
  let calls = 0;
  const runtime = createPluginRuntime({ slots: {}, request: async path => {
    if (path.endsWith("events.poll")) return new Promise(resolve => { resolvePoll = resolve; });
    if (path.endsWith("cache.summary") && ++calls === 1) return new Promise(resolve => { resolveRead = resolve; });
    return { value: 2 };
  } });
  t.after(() => runtime.dispose());
  const ctx = await connect(runtime, "test.invalidate", ["metrics:read"], value => value.events.on("cache", () => { invalidated = true; }));
  const old = ctx.core.request("cache.summary");
  resolvePoll({ value: { next: 1, events: [{ sequence: 1, scope: "cache", value: {} }] } });
  await until(() => invalidated);
  assert.equal(await ctx.core.request("cache.summary"), 2);
  resolveRead({ value: 1 });
  assert.equal(await old, 1);
  assert.equal(await ctx.core.request("cache.summary"), 2);
  assert.equal(calls, 2);
});

test("a poll serves ten authorized peers, checks revocation each round, and hands off on deactivation", async t => {
  const polls: { token: string; peers: string[]; signal?: AbortSignal; respond(revoked?: string): void }[] = [];
  const deliveries = new Map<string, number>();
  let sequence = 0;
  const runtime = createPluginRuntime({ slots: {}, request: (path, body, options) => {
    if (!path.endsWith("events.poll")) return Promise.resolve({ value: {} });
    const { token, params } = body as { token: string; params: { peerTokens?: string[] } };
    const peers = params.peerTokens ?? [];
    return new Promise(resolve => polls.push({ token, peers, signal: options?.signal, respond(revoked) {
      const next = ++sequence;
      resolve({ value: {
        next, events: [{ sequence: next, scope: "cache", value: { next } }],
        peerScopes: peers.map(peer => peer === revoked ? null : ["cache"]),
      } });
    } }));
  } });
  t.after(() => runtime.dispose());
  const ids = Array.from({ length: 10 }, (_, i) => `test.peer${i}`);
  await Promise.all(ids.map(id => connect(runtime, id, ["metrics:read"], ctx => ctx.events.on("cache", () => {
    deliveries.set(id, (deliveries.get(id) ?? 0) + 1);
  }))));
  await until(() => polls.some(poll => poll.peers.length === 9));
  const first = polls.find(poll => poll.peers.length === 9)!;
  assert.equal(runtime.eventLoops(), 1);
  first.respond();
  await until(() => deliveries.size === 10);
  await until(() => polls.some(poll => poll !== first && poll.peers.length === 9));
  const second = polls.find(poll => poll !== first && poll.peers.length === 9)!;
  const revoked = second.peers.at(-1)!;
  second.respond(revoked);
  await until(() => deliveries.get(second.token) === 2);
  assert.equal(deliveries.get(revoked), 1);
  await until(() => polls.some(poll => poll.peers.length === 8));
  const third = polls.find(poll => poll.peers.length === 8)!;
  runtime.deactivate(third.token);
  assert.equal(third.signal?.aborted, true);
  await until(() => polls.some(poll => poll.peers.length === 7));
  const takeover = polls.find(poll => poll.peers.length === 7)!;
  assert.notEqual(takeover.token, third.token);
  takeover.respond();
  await until(() => deliveries.get(takeover.token) === 3);
  assert.equal(deliveries.get(third.token), 2);
});

test("an unauthorized lead poll backs off while the healthy plugin takes over", async t => {
  const tokens: string[] = [];
  const delivered: string[] = [];
  const runtime = createPluginRuntime({ slots: {}, request: async (path, body) => {
    if (!path.endsWith("events.poll")) return { value: {} };
    const token = (body as { token: string }).token;
    tokens.push(token);
    if (token === "test.refused") throw Object.assign(new Error("disabled"), { status: 403, code: "PLUGIN_DISABLED" });
    return { value: { next: 1, events: [{ sequence: 1, scope: "cache", value: null }] } };
  } });
  t.after(() => runtime.dispose());
  await Promise.all(["test.refused", "test.healthy"].map(id => connect(runtime, id, ["metrics:read"], ctx => {
    ctx.events.on("cache", () => delivered.push(id));
  })));
  await until(() => delivered.length > 0);
  assert.deepEqual(tokens.slice(0, 2), ["test.refused", "test.healthy"]);
  assert.equal(tokens.filter(token => token === "test.refused").length, 1);
  assert.ok(delivered.every(id => id === "test.healthy"));
});

test("shared poll keeps all peers coalesced even when clock ticks across member delivery", async t => {
  const realNow = Date.now;
  let skewMs = 0;
  t.mock.method(Date, "now", () => realNow() + skewMs);
  const polls: { peers: string[]; respond(): void }[] = [];
  let deliveredCount = 0;
  const runtime = createPluginRuntime({ slots: {}, request: (path, body) => {
    if (!path.endsWith("events.poll")) return Promise.resolve({ value: {} });
    const peers = (body as { params: { peerTokens?: string[] } }).params.peerTokens ?? [];
    return new Promise(resolve => polls.push({ peers, respond() {
      resolve({ value: {
        next: 1,
        events: [{ sequence: 1, scope: "cache", value: { ok: true } }],
        peerScopes: peers.map(() => ["cache"]),
      } });
    } }));
  } });
  t.after(() => runtime.dispose());
  const ids = Array.from({ length: 10 }, (_, i) => `test.skew${i}`);
  await Promise.all(ids.map(id => connect(runtime, id, ["metrics:read"], ctx => ctx.events.on("cache", () => {
    deliveredCount++;
    if (deliveredCount === 5) skewMs += 60;
  }))));
  await until(() => polls.some(poll => poll.peers.length === 9));
  const first = polls.find(poll => poll.peers.length === 9)!;
  first.respond();
  await until(() => deliveredCount === 10);
  await until(() => polls.some(poll => poll !== first && poll.peers.length === 9));
  assert.equal(runtime.eventLoops(), 1);
});

test("theme listeners share one host observer, isolate callbacks, and disconnect with their scopes", async t => {
  const previousObserver = Object.getOwnPropertyDescriptor(globalThis, "MutationObserver");
  let notify!: () => void;
  let mediaNotify!: () => void;
  let activeObservers = 0;
  let activeMedia = 0;
  Object.defineProperty(globalThis, "MutationObserver", { configurable: true, value: class {
    constructor(callback: () => void) { notify = callback; }
    observe() { activeObservers++; }
    disconnect() { activeObservers--; }
  } });
  t.after(() => {
    if (previousObserver) Object.defineProperty(globalThis, "MutationObserver", previousObserver);
    else Reflect.deleteProperty(globalThis, "MutationObserver");
  });
  const document = { documentElement: {}, defaultView: { matchMedia: () => ({
    addEventListener(_name: string, callback: () => void) { mediaNotify = callback; activeMedia++; },
    removeEventListener() { activeMedia--; },
  }) } } as unknown as Document;
  let current: PluginTheme = { scheme: "light", tokens: { ...LIGHT_THEME_TOKENS } };
  const runtime = createPluginRuntime({ slots: {}, document, theme: () => current, request: async () => ({ value: {} }) });
  t.after(() => runtime.dispose());
  const seen: string[] = [];
  await connect(runtime, "test.theme.a", [], ctx => ctx.ui.onThemeChange!(theme => {
    theme.tokens["--color-text"] = "edited";
    throw new Error("listener failed");
  }));
  await connect(runtime, "test.theme.b", [], ctx => ctx.ui.onThemeChange!(theme => seen.push(theme.tokens["--color-text"] ?? "")));
  assert.equal(activeObservers, 1);
  assert.equal(activeMedia, 1);
  assert.deepEqual(seen, []);
  current = { scheme: "dark", tokens: { ...DARK_THEME_TOKENS, "--color-text": "white" } };
  mediaNotify();
  notify();
  assert.deepEqual(seen, ["white"]);
  runtime.deactivate("test.theme.a");
  assert.equal(activeObservers, 1);
  runtime.deactivate("test.theme.b");
  assert.equal(activeObservers, 0);
  assert.equal(activeMedia, 0);
  const srcdoc = buildSandboxSrcdoc("export function mount() {}", { theme: current });
  assert.match(srcdoc, /<html data-color-scheme="dark" data-ekdp-scheme="dark">/);
  assert.match(srcdoc, /\.ekdp-p-banner/);
});


test("poll outages recover without charging the plugin breaker and listener rejections stay isolated", async t => {
  const errors: string[] = [];
  let polls = 0;
  let deliveries = 0;
  const runtime = createPluginRuntime({ slots: {}, onError: (_, error) => errors.push((error as Error).message), request: async path => {
    assert.ok(path.endsWith("events.poll"));
    if (++polls === 1) throw new Error("channel unavailable");
    return { value: { next: polls, events: [{ sequence: polls, scope: "activity", value: {} }] } };
  } });
  t.after(() => runtime.dispose());
  const id = "test.poll";
  const ctx = await connect(runtime, id, ["metrics:read"], ctx => {
    ctx.events.on("activity", () => { deliveries++; });
    ctx.events.on("activity", async () => { throw new Error("callback failed"); });
  });
  await until(() => errors.length === 1);
  assert.equal(runtime.faultBreaker.count(id), 0);
  assert.ok(runtime.get(id));
  const now = Date.now;
  t.mock.method(Date, "now", () => now() + 1500);
  ctx.events.on("activity", () => {});
  await until(() => deliveries >= 2);
  assert.deepEqual(errors, ["channel unavailable", "callback failed"]);
  assert.equal(runtime.faultBreaker.count(id), 1);
});

test("late command and event operations from an old activation cannot replace new handlers", async t => {
  const pending: Array<() => void> = [];
  let delay = false;
  const runtime = createPluginRuntime({ slots: {}, request: async path => {
    if (delay) await new Promise<void>(resolve => pending.push(resolve));
    return { value: path.endsWith("commands.register") ? { name: "open" } : { removed: true } };
  } });
  t.after(() => runtime.dispose());
  const id = "test.command";
  const old = await connect(runtime, id, ["commands", "metrics:read"]);
  await old.commands!.register("open", { run: () => 1 });
  delay = true;
  const registering = old.commands!.register("open", { run: () => 2 });
  const unregistering = old.commands!.unregister("open");
  runtime.deactivate(id);
  delay = false;
  const next = await connect(runtime, id, ["commands"]);
  await next.commands!.register("open", { run: () => 3 });
  old.events.on("activity", () => {}).dispose();
  assert.equal(runtime.eventLoops(), 0);
  pending.forEach(resolve => resolve());
  await assert.rejects(registering, { code: "PLUGIN_DISABLED" });
  await unregistering;
  assert.equal(await runtime.invokeLocal({ ownerId: id, command: "open" }), 3);
});

test("a popout activation failure cannot stop the main renderer sharing its token", async t => {
  const reports: unknown[] = [];
  const runtime = createPluginRuntime({ surface: "popout", slots: {}, request: async (_, body) => {
    reports.push((body as { params: { fatal: boolean } }).params.fatal);
    return {};
  } });
  t.after(() => runtime.dispose());
  await assert.rejects(runtime.activate({ activate() { throw new Error("window failed"); } }, {
    id: "test.popout", version: "1", revision: 1, granted: [], token: "test",
  }));
  assert.deepEqual(reports, [false]);
  assert.equal(runtime.get("test.popout"), null);
});


test("64 session subscriptions respect the core limit and preserve each batch cursor", async t => {
  const requests: { scopes: string[]; after: number }[] = [];
  const seen = new Set<string>();
  const runtime = createPluginRuntime({ slots: {}, request: async (_, body) => {
    const { params } = body as { params: { scopes: string[]; after: number } };
    requests.push(params);
    if (requests.length > 2) return new Promise(() => {});
    return { value: { next: requests.length * 100, events: params.scopes.map((scope, i) => ({ scope, value: {}, sequence: i + 1 })) } };
  } });
  t.after(() => runtime.dispose());
  await connect(runtime, "test.large", ["sessions:read"], ctx => {
    for (let i = 0; i < 64; i++) {
      const scope = `session:${i}`;
      ctx.events.on(scope, () => { seen.add(scope); });
    }
  });
  await until(() => requests.length >= 3);
  assert.deepEqual(requests.map(p => [p.scopes.length, p.after]), [[32, 0], [32, 0], [32, 100]]);
  assert.equal(seen.size, 64);
});

test("an unanswered ready request releases activation, retries and aborts when disposed", async t => {
  const signals: Array<AbortSignal | undefined> = [];
  const runtime = createPluginRuntime({ slots: {}, activationTimeoutMs: 50, readyRetryDelaysMs: [1, 1],
    request: async (path, _, options) => {
      assert.ok(path.endsWith("report.ready"));
      signals.push(options?.signal);
      return new Promise(() => {});
    },
  });
  t.after(() => runtime.dispose());
  const id = "test.ready";
  const active = runtime.activate({ activate() {} }, { id, version: "1", revision: 1, granted: [], token: id });
  await until(() => signals.length >= 2);
  assert.equal((await active).id, id);
  assert.equal(signals[0]?.aborted, true);
  runtime.deactivate(id);
  assert.equal(signals[1]?.aborted, true);
});

test("a disposed context cannot replace the next activation's entries and panels", async t => {
  let registrations = 0;
  const register = () => { registrations++; return { dispose() {} }; };
  const runtime = createPluginRuntime({ slots: {}, request: async () => ({}),
    entryHost: { register }, sidebarNavHost: { register },
    mainAreaHost: { mount: () => ({ ...register(), setWidth() {}, width: () => 0 }) },
    rightPanelHost: { mount: () => ({ ...register(), open() {}, close() {}, open_: false }) },
  });
  t.after(() => runtime.dispose());
  const id = "test.remount";
  const granted = ["ui:entry", "ui:sidebar-nav", "ui:main-area", "ui:right-panel"];
  const stale = await connect(runtime, id, granted);
  runtime.deactivate(id);
  const next = await connect(runtime, id, granted);
  for (const ctx of [next, stale]) {
    const item = { id: "panel", title: "Panel", open() {}, render() {} };
    ctx.entry!.add(item);
    ctx.sidebarNav!.add(item);
    ctx.mainArea!.mount(item);
    ctx.rightPanel!.mount(item);
  }
  assert.equal(registrations, 4);
});

test("unsubscribing from old sessions also frees their scope cleanups", () => {
  const scope = new Scope();
  const pump = createEventPump(() => {}, () => {}, () => {});
  const bridge = { call: async () => { throw Error(); }, fetch: async () => { throw Error(); }, download: async () => { throw Error(); } };
  for (let i = 0; i < 100; i++) {
    pump.subscribe("test", "token", bridge, `session:${i}`, () => {}, scope, null, () => true).dispose();
  }
  pump.stop();
  assert.equal(scope.size, 0);
});

test("unrelated plugin polls reserve browser connections and rotate across permission groups", async () => {
  const pump = createEventPump(() => {}, () => {}, () => {});
  const seen = new Set<number>();
  let active = 0;
  let peak = 0;
  const pending: Array<() => void> = [];
  try {
    for (let i = 0; i < 9; ++i) {
      const scope = `planner:${i}`;
      const bridge = {
        call: <T>() => new Promise<T>(resolve => {
          seen.add(i);
          peak = Math.max(peak, ++active);
          pending.push(() => {
            active--;
            resolve({ events: [], next: 0 } as T);
          });
        }),
        fetch: async () => { throw Error(); }, download: async () => { throw Error(); },
      };
      pump.subscribe(`p${i}`, `t${i}`, bridge, scope, () => {}, new Scope(), null, s => s === scope);
    }
    for (let turn = 0; seen.size < 9 && turn < 9; turn++) {
      await until(() => pending.length > 0);
      assert.ok(peak <= 3, `peak polls: ${peak}`);
      pending.splice(0).forEach(finish => finish());
    }
    assert.equal(seen.size, 9);
  } finally {
    pump.stop();
    pending.splice(0).forEach(finish => finish());
  }
});

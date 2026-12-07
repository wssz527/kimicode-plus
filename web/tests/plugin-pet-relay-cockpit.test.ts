import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { test, type TestContext } from "node:test";
import { FakeDocument, type FakeElement } from "./helpers/fake-dom.js";

const petUrl = new URL("../../../../plugins/pet/renderer.js", import.meta.url).href;
const relayUrl = new URL("../../../../plugins/relay/renderer.js", import.meta.url).href;
const cockpitUrl = new URL("../../../../plugins/cockpit/renderer.js", import.meta.url).href;

const pet = await import(petUrl) as {
  CODEX_9_ROWS: readonly string[];
  COMMAND_TOGGLE: string;
  classifySessionSummary(opts: Record<string, unknown>): { approvals: unknown[]; errors: unknown[]; running: unknown[] };
  normalizeBuiltinAction(action?: string, facing?: number): { kind: string; facing: number };
  drawBuiltinPet(ctx2d: unknown, width: number, height: number, opts?: Record<string, unknown>): void;
  BUILTIN_PETS: ReadonlyArray<{ id: string; name: string; description: string }>;
  resolveActionRow(action: string, config: Record<string, unknown>, facing?: number): number;
  drawSpriteFrame(ctx2d: unknown, width: number, height: number, sheetSource: unknown, opts?: Record<string, unknown>): void;
  activate(ctx: unknown): Promise<{ status: string; dispose(): void }>;
};

const relay = await import(relayUrl) as {
  EXAMPLE_GOALS: Array<{ id: string; label: string; templateId: string; goal: string }>;
  BUILTIN_TEMPLATES: Array<{ id: string; name: string; stages: Array<{ id: string; name: string }> }>;
  activate(ctx: unknown): Promise<{ status: string }>;
};

const cockpit = await import(cockpitUrl) as {
  COMMAND_RECEIVE_GUARD_ALERTS: string;
  COMMAND_GUARD_SNAPSHOT: string;
  COMMAND_TOGGLE_HUD: string;
  activate(ctx: unknown): Promise<{ dispose(): void }>;
  classifyCockpitSessions(opts: Record<string, unknown>): {
    approvals: Array<{ sessionId: string }>;
    stalledOrError: Array<{ sessionId: string; reason: string; stalledTasks?: Array<{ taskId: string }> }>;
    running: Array<{ sessionId: string; isBackground?: boolean }>;
    recentIdle: Array<{ sessionId: string; sessionTitle: string; updatedAtMs: number }>;
    scannedCount: number;
  };
};

const guardUrl = new URL("../../../../plugins/guard/renderer.js", import.meta.url).href;
const guard = await import(guardUrl) as {
  COMMAND_GUARD_SNAPSHOT: string;
  COMMAND_COCKPIT_ALERTS: string;
  activate(ctx: unknown): Promise<{ dispose(): void }>;
  reconcileGuardAcknowledgements(linked: Set<string>, alerts: Array<{ id: string }>, response: unknown): string[];
};

const ledgerUrl = new URL("../../../../plugins/ledger/frame.js", import.meta.url).href;
const ledger = await import(ledgerUrl) as {
  buildSelectedCommandsScript(commands: Array<Record<string, unknown>>, ids: Set<string>): string;
  extractLedgerData(input: Record<string, unknown>): { commands: Array<Record<string, unknown>> };
  mount(ctx: unknown, root: FakeElement): () => void;
};

const tweaksUrl = new URL("../../../../plugins/tweaks/renderer.js", import.meta.url).href;
const tweaks = await import(tweaksUrl) as {
  activate(ctx: unknown): Promise<{ dispose(): void }>;
  renderSettings(ctx: unknown, element: FakeElement): void | (() => void);
};

function createRecordingCanvasContext() {
  const ops: string[] = [];
  let fillStyle = "";
  return {
    ops,
    imageSmoothingEnabled: true,
    get fillStyle() { return fillStyle; },
    set fillStyle(v: string) { fillStyle = v; },
    clearRect(x: number, y: number, w: number, h: number) { ops.push(`clear:${x},${y},${w},${h}`); },
    fillRect(x: number, y: number, w: number, h: number) { ops.push(`rect:${fillStyle}:${x},${y},${w},${h}`); },
    save() { ops.push("save"); },
    restore() { ops.push("restore"); },
    translate(x: number, y: number) { ops.push(`translate:${Math.round(x)},${Math.round(y)}`); },
    scale(x: number, y: number) { ops.push(`scale:${x},${y}`); },
    rotate(angle: number) { ops.push(`rotate:${angle}`); },
    beginPath() {},
    ellipse() {},
    fill() {},
    drawImage(_src: unknown, sx: number, sy: number, sw: number, sh: number) {
      ops.push(`draw:${Math.round(sx)},${Math.round(sy)},${Math.round(sw)},${Math.round(sh)}`);
    },
  };
}

test("ledger mount copies and exports selected commands through the sandbox host", async t => {
  const doc = new SessionTestDocument();
  const original = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: doc });
  t.after(() => original ? Object.defineProperty(globalThis, "document", original) : Reflect.deleteProperty(globalThis, "document"));
  const view = {
    session: { id: "s1", title: "Demo", cwd: "/repo" },
    messages: [
      { id: "call-1", role: "assistant", tool: "Bash", input: { command: "npm run build", cwd: "/repo" }, toolCalls: [{ id: "tc1", name: "Bash", input: { command: "npm run build", cwd: "/repo" }, status: "completed", exitCode: 0, output: "done" }] },
      { id: "call-2", role: "assistant", tool: "Bash", input: { command: "npm test", cwd: "/repo" }, toolCalls: [{ id: "tc2", name: "Bash", input: { command: "npm test", cwd: "/repo" }, status: "completed", exitCode: 0, output: "passed" }] },
    ],
  };
  const parsed = ledger.extractLedgerData({ view });
  assert.equal(parsed.commands.length, 2, "the real command extractor must supply both test commands");
  const copies: string[] = [];
  const exports: Array<{ filename: string; content: string; mimeType: string }> = [];
  const root = doc.createElement("div");
  doc.body.append(root);
  const cleanup = ledger.mount({
    ui: {
      theme: () => ({ scheme: "dark" }),
      onThemeChange: () => ({ dispose() {} }),
      async copyText(text: string) { copies.push(text); return { copied: true }; },
      async exportTextFile(input: { filename: string; content: string; mimeType: string }) { exports.push(input); return { exported: true }; },
    },
    core: {
      async request(method: string) {
        if (method === "sessions.list") return { items: [view.session] };
        if (method === "sessions.view") return view;
        if (method === "sessions.history") return { messages: [], hasMore: false };
        if (method === "storage.list") return { keys: [] };
        throw new Error(`unexpected request ${method}`);
      },
    },
    storage: { async list() { return []; }, async get() { return undefined; } },
    getActiveSessionId: async () => "s1",
    activeSessionId: () => "s1",
    events: { on() { return { dispose() {} }; } },
    onDispose() {},
  }, root);
  t.after(cleanup);
  for (let i = 0; i < 8 && !root.querySelector(".ekl-batch-actions"); i += 1) await setImmediate();
  assert.ok(root.querySelector(".ekl-workflow-guide"), "the command workflow has an inline guide");
  const buttons = root.querySelectorAll(".ekl-batch-actions button");
  assert.equal(buttons.length, 2);
  buttons[0]!.click();
  buttons[1]!.click();
  await setImmediate();
  assert.equal(copies.length, 1);
  assert.ok(copies[0]!.includes("npm run build") && copies[0]!.includes("npm test"));
  assert.equal(exports.length, 1);
  assert.equal(exports[0]!.mimeType, "text/plain");
  assert.ok(exports[0]!.filename.endsWith(".sh"));
  assert.equal(exports[0]!.content, copies[0]);
});

test("pet builtin renderer animates every Codex 9-row action and sleep with distinct frames", () => {
  const actions = [...pet.CODEX_9_ROWS, "sleep"];
  const idleFrame0 = createRecordingCanvasContext();
  pet.drawBuiltinPet(idleFrame0, 64, 64, { action: "idle", frame: 0, facing: 1 });
  const idleSig = idleFrame0.ops.join("|");

  for (const act of actions) {
    const f0 = createRecordingCanvasContext();
    const f1 = createRecordingCanvasContext();
    const f2 = createRecordingCanvasContext();
    const f4 = createRecordingCanvasContext();
    pet.drawBuiltinPet(f0, 64, 64, { action: act, frame: 0, facing: 1 });
    pet.drawBuiltinPet(f1, 64, 64, { action: act, frame: 1, facing: 1 });
    pet.drawBuiltinPet(f2, 64, 64, { action: act, frame: 2, facing: 1 });
    pet.drawBuiltinPet(f4, 64, 64, { action: act, frame: 4, facing: 1 });

    const uniqueFrames = new Set([f0.ops.join("|"), f1.ops.join("|"), f2.ops.join("|"), f4.ops.join("|")]);
    assert.ok(uniqueFrames.size >= 2, `action "${act}" should animate across frames`);
    if (act !== "idle") {
      assert.notEqual(f0.ops.join("|"), idleSig, `action "${act}" should visually differ from idle`);
    }
  }

  assert.deepEqual(pet.normalizeBuiltinAction("run-right", -1), { kind: "run", facing: 1 });
  assert.deepEqual(pet.normalizeBuiltinAction("run-left", 1), { kind: "run", facing: -1 });
  assert.equal(pet.normalizeBuiltinAction("wave", 1).kind, "wave");
  assert.equal(pet.normalizeBuiltinAction("jump", 1).kind, "jump");
  assert.equal(pet.normalizeBuiltinAction("fail", 1).kind, "error");
  assert.equal(pet.normalizeBuiltinAction("wait", 1).kind, "approve");
  assert.equal(pet.normalizeBuiltinAction("review", 1).kind, "review");
});

test("ledger merges selected commands in original order without executing them", () => {
  const commands = [
    { id: "c1", command: "npm run build\necho done", category: "build", verdict: "passed", exitCode: 0, cwd: "/repo/a" },
    { id: "c2", command: "go test ./...", category: "test", verdict: "failed", exitCode: 1, cwd: "/repo/b\nnot-a-folder" },
    { id: "c3", command: "npm test", category: "test", verdict: "running", exitCode: null, cwd: "" },
  ];
  assert.equal(ledger.buildSelectedCommandsScript(commands, new Set()), "");
  const script = ledger.buildSelectedCommandsScript(commands, new Set(["c3", "c1"]));
  assert.ok(script.indexOf("npm run build") < script.indexOf("npm test"), "checkbox order must not reorder execution history");
  assert.ok(!script.includes("go test ./..."));
  assert.match(script, /通过|exit 0/);
  assert.match(script, /运行中/);
  assert.match(script, /仅汇总历史命令/);
  assert.ok(!script.includes("not-a-folder"), "cwd newlines must stay inside a comment");
  assert.ok(!/^npm run build.*&&/m.test(script), "do not silently chain arbitrary commands");
});

test("pet exposes seven illustrated variants and preserves the legacy fallback", () => {
  assert.deepEqual(pet.BUILTIN_PETS.map(item => item.id), [
    "classic", "doraemon", "no-face", "totoro", "mochi", "spark", "ember",
  ]);
  const signatures = new Set();
  for (const variant of ["classic", "mochi", "spark", "ember", "unknown"]) {
    const ctx2d = createRecordingCanvasContext();
    pet.drawBuiltinPet(ctx2d, 64, 64, { action: "idle", frame: 0, variant });
    signatures.add(ctx2d.ops.join("|"));
  }
  assert.equal(signatures.size, 4, "four variants must have distinct silhouettes or colors; unknown falls back to classic");
});

test("pet illustrated sprites select blink and walking frames and respect reduced motion", () => {
  function draw(action: string, frame: number, reducedMotion = false) {
    const ctx = createRecordingCanvasContext();
    pet.drawBuiltinPet(ctx, 64, 64, { action, frame, reducedMotion, variant: "ember", artwork: {} });
    return ctx.ops;
  }

  assert.ok(draw("idle", 0).includes("draw:0,0,168,168"));
  assert.ok(draw("idle", 7).includes("draw:168,0,168,168"));
  assert.ok(draw("sleep", 0).includes("draw:168,0,168,168"));
  assert.ok(draw("run-left", 0).includes("draw:336,0,168,168"));
  assert.ok(draw("run-left", 2).includes("draw:504,0,168,168"));
  assert.ok(draw("run-right", 0).includes("scale:-1,1"));
  for (const action of ["idle", "sleep", "run-left", "run-right", "jump", "wave", "approve"]) {
    assert.deepEqual(draw(action, 0, true), draw(action, 7, true), action);
  }
});

test("tweaks defaults leave the official appearance untouched and settings produce concrete CSS", async t => {
  const doc = new SessionTestDocument();
  const events = new EventTarget();
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const install = (key: string, value: unknown) => {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, value });
  };
  install("document", doc);
  for (const key of ["addEventListener", "removeEventListener", "dispatchEvent"]) {
    install(key, (events as unknown as Record<string, (...args: unknown[]) => unknown>)[key].bind(events));
  }
  t.after(() => instance.dispose());
  t.after(() => {
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
  const storage = new Map<string, unknown>();
  const instance = await tweaks.activate({
    storage: {
      async get(key: string) { return storage.get(key); },
    },
    ui: { theme: () => ({ scheme: "light" }) },
  });
  t.after(() => instance.dispose());
  const style = doc.head.querySelector('style[data-ekdp-tweaks="1"]');
  assert.ok(style);
  assert.equal(style.textContent, "", "default settings must not add a rule that overrides official text or density");

  storage.set("bodyFontScale", "120");
  storage.set("density", "airy");
  storage.set("cornerStyle", "square");
  globalThis.dispatchEvent(new Event("storage"));
  await setImmediate();
  assert.match(style.textContent || "", /calc\(var\(--text-base, 14px\) \* 1\.20\)/);
  assert.match(style.textContent || "", /gap: 18px/);
  assert.match(style.textContent || "", /border-radius: 4px/);

  const form = doc.createElement("form");
  const field = doc.createElement("div");
  const input = doc.createElement("select") as FakeElement & { value: string };
  input.value = "120";
  field.setAttribute("data-ekdp-field-key", "bodyFontScale");
  field.append(input);
  form.append(field);
  const header = doc.createElement("div");
  header.className = "ekdp-schema-header";
  header.append(form);
  const custom = doc.createElement("div");
  header.append(custom);
  doc.body.append(header);
  const cleanup = tweaks.renderSettings({
    ui: { theme: () => ({ scheme: "light" }), onThemeChange: () => ({ dispose() {} }) },
    onDispose(fn: () => void) { t.after(fn); },
  }, custom);
  const code = custom.querySelector("code");
  assert.equal(code?.textContent?.includes("正文 120%"), true);
  input.dispatchEvent({ type: "input", target: input, preventDefault() {}, stopPropagation() {} });
  assert.match(style.textContent || "", /1\.20/);
  cleanup?.();
});

test("guard alert acknowledgements only cover the current snapshot", () => {
  const linked = new Set(["old", "a", "b"]);
  assert.deepEqual(guard.reconcileGuardAcknowledgements(linked, [{ id: "a" }, { id: "b" }], { received: ["a", "other", 2] }), ["a"]);
  assert.deepEqual([...linked], ["a"]);
  assert.deepEqual(guard.reconcileGuardAcknowledgements(linked, [{ id: "a" }], null), []);
  assert.equal(linked.size, 0, "missing or failed acknowledgement restores the independent reminder");
  assert.deepEqual(guard.reconcileGuardAcknowledgements(linked, [{ id: "a" }, { id: "b" }], { received: ["a", "b"] }), ["a", "b"]);
});

test("cockpit receives guard alerts through its registered main-window command", async t => {
  const h = await startSessionPlugin(t, cockpit);
  const receive = h.commands.get(cockpit.COMMAND_RECEIVE_GUARD_ALERTS);
  assert.ok(receive);
  const alerts = [{ id: "task_stalled:s1:one", sessionId: "s1", sessionTitle: "Demo", kind: "TASK_STALLED", summary: "后台任务无进展", stalledMs: 600000, taskId: "one" }];
  assert.deepEqual(await receive!({ version: 1, source: "kimicode-plus.guard", alerts }), { received: ["task_stalled:s1:one"] });
  assert.match(h.panel.querySelector(".ekdp-ck-card.is-stalled .ekdp-ck-reason")?.textContent || "", /后台任务无进展/);
  assert.deepEqual(await receive!({ version: 1, source: "untrusted", alerts }), { received: [] });
  assert.deepEqual(await receive!({ version: 1, source: "kimicode-plus.guard", alerts: [] }), { received: [] });
  assert.ok(!h.panel.querySelector(".ekdp-ck-card.is-stalled"));
});

test("cockpit restores a visible snapshot without overwriting a newer push or mounting a HUD", async t => {
  let resolveSnapshot!: (value: unknown) => void;
  let pulls = 0;
  const h = await startSessionPlugin(t, cockpit, false, {
    invoke: async id => {
      if (id !== cockpit.COMMAND_GUARD_SNAPSHOT) return { received: [] };
      pulls += 1;
      return new Promise(resolve => { resolveSnapshot = resolve; });
    },
  });
  const receive = h.commands.get(cockpit.COMMAND_RECEIVE_GUARD_ALERTS)!;
  const newer = { id: "new", sessionId: "s1", kind: "TOOL_LOOP", summary: "最新提醒" };
  await receive({ version: 1, source: "kimicode-plus.guard", alerts: [newer] });
  resolveSnapshot({ version: 1, source: "kimicode-plus.guard", alerts: [{ id: "old", sessionId: "s1", kind: "TASK_STALLED", summary: "过期提醒" }] });
  await setImmediate();
  assert.equal(h.panel.querySelector(".ekdp-ck-reason")?.textContent, "最新提醒");
  h.doc.visibilityState = "visible";
  h.doc.dispatchEvent({ type: "visibilitychange", preventDefault() {}, stopPropagation() {} });
  await setImmediate();
  assert.ok(pulls >= 2);
  resolveSnapshot({ version: 1, source: "kimicode-plus.guard", alerts: [] });
  await setImmediate();
  assert.ok(!h.panel.querySelector(".ekdp-ck-card.is-stalled"));
});

test("cockpit HUD surface does not recursively restore or receive main-window alerts", async t => {
  const storage = new Map<string, unknown>([["cockpit.floatingHudOpen", true]]);
  let opened = 0;
  let pulled = 0;
  const h = await startSessionPlugin(t, cockpit, false, {
    surface: "hud",
    initialStorage: storage,
    openHud: async () => { opened += 1; },
    invoke: async () => { pulled += 1; return {}; },
  });
  assert.equal(opened, 0);
  assert.equal(pulled, 0);
  assert.equal(h.commands.has(cockpit.COMMAND_RECEIVE_GUARD_ALERTS), false);
  assert.equal(storage.get("cockpit.floatingHudOpen"), true);
  h.instance.dispose();
  await setImmediate();
  assert.equal(storage.get("cockpit.floatingHudOpen"), true, "closing a HUD child must not overwrite the main-window preference");
});

test("cockpit HUD reads guard summaries from plugin storage without invoking the main window", async t => {
  const storage = new Map<string, unknown>();
  const main = await startSessionPlugin(t, cockpit, false, {
    initialStorage: storage,
    openHud: async () => {},
    invoke: async () => undefined,
    mockTimers: false,
  });
  await main.commands.get(cockpit.COMMAND_TOGGLE_HUD)!();
  main.doc.visibilityState = "hidden";
  const receive = main.commands.get(cockpit.COMMAND_RECEIVE_GUARD_ALERTS)!;
  const message = { version: 1, source: "kimicode-plus.guard", alerts: [{ id: "alert", sessionId: "s1", kind: "TOOL_LOOP", summary: "工具连续调用失败" }] };
  assert.deepEqual(await receive(message), { received: [] }, "a hidden main window must keep the independent reminder available");
  let invocations = 0;
  const hud = await startSessionPlugin(t, cockpit, false, {
    surface: "hud",
    initialStorage: storage,
    mockTimers: false,
    invoke: async () => { invocations += 1; },
  });
  assert.equal(hud.panel.querySelector(".ekdp-ck-hud-snippet")?.textContent, "工具连续调用失败");
  assert.equal(invocations, 0);
});

test("cockpit saves explicit HUD dismissal and restores only a previously open HUD", async t => {
  const storage = new Map<string, unknown>();
  const events = new EventTarget();
  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const key of ["addEventListener", "removeEventListener", "dispatchEvent"]) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, value: (events as unknown as Record<string, (...args: unknown[]) => unknown>)[key].bind(events) });
  }
  t.after(() => {
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
  let opened = 0;
  let closed = 0;
  const overrides = {
    initialStorage: storage,
    mockTimers: false,
    openHud: async () => { opened += 1; },
    closeHud: async () => { closed += 1; },
  };
  const first = await startSessionPlugin(t, cockpit, false, overrides);
  assert.equal(opened, 0);
  const toggle = first.commands.get(cockpit.COMMAND_TOGGLE_HUD)!;
  await toggle();
  assert.equal(opened, 1);
  assert.equal(storage.get("cockpit.floatingHudOpen"), true);
  first.instance.dispose();
  await setImmediate();
  assert.equal(storage.get("cockpit.floatingHudOpen"), true, "hot update must preserve the open preference");

  const second = await startSessionPlugin(t, cockpit, false, overrides);
  assert.equal(opened, 2);
  globalThis.dispatchEvent(new Event("ekd:hud-state"));
  await setImmediate();
  assert.equal(storage.get("cockpit.floatingHudOpen"), true);
  globalThis.dispatchEvent(new CustomEvent("ekd:hud-state", { detail: { pluginId: "kimicode-plus.cockpit", open: false } }));
  assert.equal(storage.get("cockpit.floatingHudOpen"), false);
  second.instance.dispose();
  await setImmediate();
  const third = await startSessionPlugin(t, cockpit, false, overrides);
  assert.equal(opened, 2, "an explicitly closed HUD must not reopen at restart");
  assert.equal(closed, 1, "the first reload closes its child; the explicitly closed state has no child left to close");
});

test("guard activation does not wait for cockpit and received alerts suppress only acknowledged banners", async t => {
  const doc = new SessionTestDocument();
  const emitted: Array<{ args: { alerts: Array<{ id: string }> }; respond(response: unknown): void }> = [];
  const commands = new Map<string, (args?: unknown) => unknown>();
  let activity: ((event: SessionRow) => void) | undefined;
  const instance = await guard.activate({
    plugin: { surface: "main" },
    storage: { async get() { return undefined; } },
    core: { async request() { return { items: [] }; } },
    events: { on(_scope: string, fn: (event: SessionRow) => void) { activity = fn; return { dispose() {} }; } },
    commands: {
      async register(id: string, command: { run(args?: unknown): unknown }) { commands.set(id, command.run); },
      async unregister(id: string) { commands.delete(id); },
      invoke(id: string, args: { alerts: Array<{ id: string }> }) {
        assert.equal(id, guard.COMMAND_COCKPIT_ALERTS);
        let resolve!: (value: unknown) => void;
        const response = new Promise(r => { resolve = r; });
        emitted.push({ args, respond: resolve });
        return response;
      },
    },
    ui: {
      mount(_slot: string, render: (node: FakeElement) => void) {
        const root = doc.createElement("div");
        doc.body.append(root);
        render(root);
        return { dispose() { root.remove(); } };
      },
    },
  });
  t.after(() => instance.dispose());
  const alert = (id: string) => ({ type: "task.updated", session_id: "s1", payload: { taskId: id, status: "running", detached: true, startedAt: Date.now() - 20 * 60_000, updatedAt: Date.now() - 20 * 60_000, description: id } });
  activity!(alert("one"));
  assert.equal(emitted.length, 1);
  assert.ok(doc.querySelector(".guard-banner"), "activation and the independent banner do not wait for Cockpit");
  emitted[0]!.respond({ received: ["task_stalled:s1:one"] });
  await setImmediate();
  assert.equal(emitted.length, 1, "acknowledgement must not recursively send a new snapshot");
  assert.ok(!doc.querySelector(".guard-banner"));

  activity!(alert("two"));
  const previous = emitted.at(-1)!;
  assert.equal(previous.args.alerts.length, 2);
  activity!(alert("three"));
  const latest = emitted.at(-1)!;
  assert.equal(latest.args.alerts.length, 3);
  previous.respond({ received: previous.args.alerts.map(item => item.id) });
  await setImmediate();
  assert.ok(doc.querySelector(".guard-banner"), "a stale acknowledgement must not hide newer unacknowledged alerts");
  latest.respond({ received: [latest.args.alerts[0]!.id] });
  await setImmediate();
  assert.ok(doc.querySelector(".guard-banner"), "an unacknowledged alert retains the independent fallback");
  assert.equal(commands.has(guard.COMMAND_GUARD_SNAPSHOT), true);
  instance.dispose();
  await setImmediate();
  assert.deepEqual(emitted.at(-1)!.args.alerts, [], "disabling Guard clears its Cockpit-owned alerts");
  assert.equal(emitted.at(-1)!.args.alerts.length, 0);
});

test("guard late acknowledgement cannot modify a newer snapshot after disposal", async t => {
  let resolve!: (value: unknown) => void;
  let activity: ((event: SessionRow) => void) | undefined;
  let mounts = 0;
  const instance = await guard.activate({
    storage: { async get() { return undefined; } },
    events: { on(_scope: string, fn: (event: SessionRow) => void) { activity = fn; return { dispose() {} }; } },
    commands: {
      async register() {},
      invoke() { return new Promise(r => { resolve = r; }); },
    },
    ui: { mount() { mounts += 1; return { dispose() {} }; } },
  });
  activity!({ type: "task.updated", session_id: "s1", payload: { taskId: "one", status: "running", detached: true, startedAt: Date.now() - 20 * 60_000, updatedAt: Date.now() - 20 * 60_000 } });
  instance.dispose();
  resolve({ received: ["task_stalled:s1:one"] });
  await setImmediate();
  assert.equal(mounts, 1);
});
for (const [variant, expected] of [["ember", "橘子"], ["doro", "小蓝"], ["gugugaga", "小蓝"]]) {
  test(`pet restores ${variant} as ${expected} after activation`, async t => {
    const h = await startSessionPlugin(t, pet, true, {
      initialStorage: new Map([["pet.activeSource", { type: "builtin", blobId: "", variant }]]),
    });
    assert.equal(h.panel.querySelector(".pet-lib-item.is-active .pet-lib-name")?.textContent, expected);
  });
}

test("pet sprite sheet honors explicit run-left/run-right rows without double-flipping", () => {
  const cfg = { spec: "codex-9", rows: 9, cols: 8, fps: 8 };
  assert.equal(pet.resolveActionRow("run-left", cfg, 1), 2);
  assert.equal(pet.resolveActionRow("run-right", cfg, -1), 1);

  const sheet = { width: 256, height: 288 };
  const ctxLeft = createRecordingCanvasContext();
  pet.drawSpriteFrame(ctxLeft, 64, 64, sheet, { action: "run-left", frame: 0, facing: -1, config: cfg });
  assert.ok(!ctxLeft.ops.includes("scale:-1,1"), "dedicated codex run-left row must not be mirrored horizontally");
  assert.ok(ctxLeft.ops.some(op => op.startsWith("draw:0,64,")), "run-left must sample row index 2");

  const ctxRight = createRecordingCanvasContext();
  pet.drawSpriteFrame(ctxRight, 64, 64, sheet, { action: "run-right", frame: 0, facing: -1, config: cfg });
  assert.ok(!ctxRight.ops.includes("scale:-1,1"), "explicit run-right preview must not be mirrored");
  assert.ok(ctxRight.ops.some(op => op.startsWith("draw:0,32,")), "run-right must sample row index 1");
});

test("relay ships onboarding examples, renders guide and collapsible advanced section", async () => {
  assert.ok(relay.EXAMPLE_GOALS.length >= 3);
  for (const ex of relay.EXAMPLE_GOALS) {
    assert.ok(
      relay.BUILTIN_TEMPLATES.some(t => t.id === ex.templateId),
      `example ${ex.id} must reference a valid builtin template`,
    );
  }

  class RelayDocument extends FakeDocument {
    createTextNode(text: string) {
      const node = this.createElement("span");
      node.textContent = text;
      return node;
    }
    createElementNS(_ns: string, tag: string) {
      return this.createElement(tag);
    }
  }
  const doc = new RelayDocument();
  const storage = new Map<string, unknown>();
  let mountedRender = null as ((el: unknown) => (() => void) | void) | null;
  let openMain = null as (() => void) | null;
  const cleanups: Array<() => void> = [];

  await relay.activate({
    plugin: { id: "kimicode-plus.relay", surface: "main" },
    storage: {
      async get(k: string) { return storage.get(k); },
      async set(k: string, v: unknown) { storage.set(k, v); },
      async delete(k: string) { storage.delete(k); },
    },
    models: {
      async list() { return [{ id: "kimi-k2", name: "Kimi K2" }]; },
    },
    core: {
      async request(method: string) {
        if (method === "sessions.list") return { items: [{ id: "s1", title: "Demo", cwd: "/tmp/demo" }] };
        return {};
      },
    },
    sessions: { activeId: () => "s1" },
    ui: { theme: () => ({ scheme: "light" }), onThemeChange: () => ({ dispose() {} }) },
    sidebarNav: {
      add(entry: { open(): void }) { openMain = entry.open; },
    },
    mainArea: {
      mount(opts: { render: (el: unknown) => (() => void) | void }) {
        mountedRender = opts.render;
        return { dispose() {} };
      },
    },
    onDispose(fn: () => void) { cleanups.push(fn); },
    log() {},
  });

  await new Promise(resolve => setTimeout(resolve, 20));
  assert.ok(openMain, "relay should register sidebarNav opener");
  openMain!();
  assert.ok(mountedRender, "relay should mount mainArea on open");

  const container = doc.createElement("div");
  const unmount = mountedRender!(container);
  await new Promise(resolve => setTimeout(resolve, 20));

  const collectText = (node: unknown): string => {
    if (!node || typeof node !== "object") return "";
    const el = node as { textContent?: string; children?: unknown[] };
    const own = typeof el.textContent === "string" ? el.textContent : "";
    const kids = Array.isArray(el.children) ? el.children.map(collectText).join(" ") : "";
    return `${own} ${kids}`.trim();
  };
  const htmlText = collectText(container);
  assert.match(htmlText, /3 步上手任务接力/, "new user without history sees onboarding guide");
  assert.match(htmlText, /选择接力流程与每步模型/, "shows workflow picker first");
  assert.match(htmlText, /写下这次要做的事并启动/, "shows goal and launch bar");
  assert.match(htmlText, /自定义提示词、增删步骤与模板管理/, "shows collapsed advanced disclosure");
  assert.doesNotMatch(htmlText, /渲染预览（示例变量替换效果）/, "hides raw template prompt preview while collapsed");

  if (typeof unmount === "function") unmount();
  for (const fn of cleanups) fn();
});

test("cockpit classifyCockpitSessions preserves active buckets and collects sorted recentIdle", () => {
  const now = 1_700_000_000_000;
  const result = cockpit.classifyCockpitSessions({
    nowMs: now,
    rawSessions: [
      { id: "run-1", title: "Running", status: "running", busy: true, updated_at: now - 5_000 },
      { id: "idle-old", title: "Old Idle", status: "idle", updated_at: now - 120_000 },
      { id: "idle-new", title: "New Idle", status: "idle", updated_at: now - 15_000 },
      { id: "archived-1", title: "Archived", status: "idle", archived: true, updated_at: now - 1_000 },
    ],
  });

  assert.equal(result.scannedCount, 4);
  assert.equal(result.running.length, 1);
  assert.deepEqual(
    result.recentIdle.map(item => item.sessionId),
    ["idle-new", "idle-old"],
    "recentIdle should exclude running and archived sessions and sort newest first",
  );
});

test("pet panel mounts preview canvas without dropping it on initial theme sync and responds to every action click", async () => {
  const canvasContexts = new WeakMap<object, ReturnType<typeof createRecordingCanvasContext>>();

  class PetDocument extends FakeDocument {
    createElement(tag: string) {
      const node = super.createElement(tag) as ReturnType<FakeDocument["createElement"]> & {
        width?: number;
        height?: number;
        getContext?: (kind: string) => unknown;
      };
      if (tag.toLowerCase() === "canvas") {
        node.width = 0;
        node.height = 0;
        const ctx2d = createRecordingCanvasContext();
        canvasContexts.set(node, ctx2d);
        node.getContext = () => ctx2d;
      }
      return node;
    }
    createTextNode(text: string) {
      const node = this.createElement("span");
      node.textContent = text;
      return node;
    }
    createElementNS(_ns: string, tag: string) {
      return this.createElement(tag);
    }
  }

  const doc = new PetDocument();
  const storage = new Map<string, unknown>();
  let rightPanelRender = null as ((el: unknown) => (() => void) | void) | null;
  let floatingRender = null as ((el: unknown) => (() => void) | void) | null;

  const handle = await pet.activate({
    plugin: { id: "kimicode-plus.pet", surface: "main" },
    storage: {
      async get(k: string) { return storage.get(k); },
      async set(k: string, v: unknown) { storage.set(k, v); },
      async delete(k: string) { storage.delete(k); },
      blobs: {
        async list() { return { items: [], totalBytes: 0, quotaBytes: 32 * 1024 * 1024, maxCount: 256 }; },
      },
    },
    ui: {
      theme: () => ({ scheme: "light" }),
      onThemeChange: () => ({ dispose() {} }),
      mount(slot: string, render: (el: unknown) => (() => void) | void) {
        if (slot === "floating") floatingRender = render;
        return { dispose() {} };
      },
    },
    rightPanel: {
      mount(opts: { render: (el: unknown) => (() => void) | void }) {
        rightPanelRender = opts.render;
        return { open() {}, dispose() {} };
      },
    },
    log() {},
  });

  assert.ok(rightPanelRender, "pet should register rightPanel renderer");
  assert.ok(floatingRender, "pet should register floating renderer");

  const panelRoot = doc.createElement("div");
  const floatingRoot = doc.createElement("div");
  doc.body.append(panelRoot);
  doc.body.append(floatingRoot);

  const unmountFloat = floatingRender!(floatingRoot);
  const unmountPanel = rightPanelRender!(panelRoot);

  try {
    const previewCanvas = panelRoot.querySelector("canvas.pet-preview-canvas");
    assert.ok(previewCanvas, "preview canvas should be mounted in right panel");
    const previewCtx = canvasContexts.get(previewCanvas!)!;
    assert.ok(previewCtx.ops.length > 0, "preview canvas must draw immediately on initial mount");

    const collectText = (node: unknown): string => {
      if (!node || typeof node !== "object") return "";
      const el = node as { textContent?: string; children?: unknown[] };
      const own = typeof el.textContent === "string" ? el.textContent : "";
      const kids = Array.isArray(el.children) ? el.children.map(collectText).join(" ") : "";
      return `${own} ${kids}`.trim();
    };
    const collectButtons = (root: { children?: unknown[]; tagName?: string; textContent?: string; click?: () => void }) => {
      const out: Array<typeof root> = [];
      const walk = (n: typeof root) => {
        if (n.tagName === "BUTTON") out.push(n);
        if (Array.isArray(n.children)) {
          for (const c of n.children) walk(c as typeof root);
        }
      };
      walk(root);
      return out;
    };

    for (const label of ["待机", "向右跑", "向左跑", "挥手", "跳跃", "失败反应", "等待", "思考工作", "回顾", "打盹休息"]) {
      const btn = collectButtons(panelRoot).find(b => collectText(b) === label);
      assert.ok(btn, `action button "${label}" should exist`);
      const beforeLen = previewCtx.ops.length;
      btn!.click!();
      assert.ok(previewCtx.ops.length > beforeLen, `clicking "${label}" should redraw preview canvas`);
    }

    for (const { id: variant } of [...pet.BUILTIN_PETS.slice(1), pet.BUILTIN_PETS[0]]) {
      const item = panelRoot.querySelectorAll(".pet-lib-item").find(node =>
        node.querySelector(".pet-lib-name")?.textContent === pet.BUILTIN_PETS.find(pet => pet.id === variant)?.name,
      );
      const enable = item?.querySelector("button");
      assert.ok(enable, `${variant} should have an enable button`);
      enable!.click();
      await setImmediate();
      assert.deepEqual(storage.get("pet.activeSource"), { type: "builtin", blobId: "", variant });
      const active = panelRoot.querySelectorAll(".pet-lib-item.is-active").find(node =>
        node.querySelector(".pet-lib-name")?.textContent === pet.BUILTIN_PETS.find(pet => pet.id === variant)?.name,
      );
      assert.ok(active, `${variant} should be active after its enable button is clicked`);
    }

    const motionBtn = collectButtons(panelRoot).find(b => collectText(b).includes("流畅动画"));
    assert.ok(motionBtn, "motion mode toggle button should exist");
    motionBtn!.click!();
    assert.equal(storage.get("pet.motionMode"), "reduced", "clicking motion toggle persists reduced mode");
  } finally {
    if (typeof unmountPanel === "function") unmountPanel();
    if (typeof unmountFloat === "function") unmountFloat();
    handle.dispose();
  }
});


test("cockpit excludes foreground tools and prioritizes the longest stalled background task", () => {
  const nowMs = Date.now();
  const result = cockpit.classifyCockpitSessions({
    nowMs,
    stallMinutes: 2,
    rawSessions: [{ ...runningSession, phase: "running", updated_at: nowMs }],
    tasksById: new Map([["s1", [
      { task_id: "foreground", status: "running", detached: false, description: "quick shell", started_at: nowMs - 3600_000 },
      { task_id: "newer", status: "running", detached: true, description: "newer background", started_at: nowMs - 180_000 },
      { task_id: "oldest", status: "running", detached: true, description: "oldest background", started_at: nowMs - 300_000 },
    ]]]),
  });
  assert.equal(result.stalledOrError.length, 1);
  assert.deepEqual(result.stalledOrError[0]?.stalledTasks?.map(task => task.taskId), ["oldest", "newer"]);
  assert.match(result.stalledOrError[0]?.reason, /oldest background/);
  assert.doesNotMatch(result.stalledOrError[0]?.reason, /quick shell/);
});

test("cockpit failed task refresh drops unconfirmed cache and recovers a confirmed detached task", async t => {
  let taskCalls = 0;
  const h = await startSessionPlugin(t, cockpit, false, {
    tasks: () => {
      taskCalls += 1;
      if (taskCalls === 2) throw new Error("task snapshot unavailable");
      return {
        tasks: [{ task_id: "old", status: "running", detached: true, started_at: Date.now() - 3600_000 }],
      };
    },
  });
  assert.ok(h.panel.querySelector(".ekdp-ck-card.is-stalled"), "a long-running detached task is stalled");
  h.panel.querySelector('[title="刷新对话状态"]')!.click();
  await h.tick();
  assert.ok(!h.panel.querySelector(".ekdp-ck-card.is-stalled"), "an unavailable snapshot must not preserve an old stalled task");
  h.panel.querySelector('[title="刷新对话状态"]')!.click();
  await h.tick();
  assert.ok(h.panel.querySelector(".ekdp-ck-card.is-stalled"), "a fresh detached snapshot must restore the task");
  assert.equal(taskCalls, 3);
});

test("cockpit drops a cached view task when both queries fail", async t => {
  const old = { task_id: "old", status: "running", detached: true, started_at: 1_800_000_000_000 - 3600_000 };
  let unavailable = false;
  const h = await startSessionPlugin(t, cockpit, false, {
    view: () => {
      if (unavailable) throw new Error("session snapshot unavailable");
      return { session: runningSession, tasks: [old] };
    },
    tasks: () => { throw new Error("task snapshot unavailable"); },
  });
  assert.ok(h.panel.querySelector(".ekdp-ck-card.is-stalled"), "a fresh view confirms the task");
  unavailable = true;
  h.panel.querySelector('[title="刷新对话状态"]')!.click();
  await h.tick();
  assert.ok(!h.panel.querySelector(".ekdp-ck-card.is-stalled"), "a failed view refresh cannot confirm the cached task");
  const warning = h.panel.querySelector(".ekdp-ck-banner.is-warning .ekdp-ck-banner-text");
  assert.match(warning?.textContent || "", /^1 个对话/);
});

test("cockpit clears a view task absent from a successful task snapshot", async t => {
  const old = { task_id: "old", status: "running", detached: true, started_at: 1_800_000_000_000 - 3600_000 };
  let taskSnapshot: unknown[] = [old];
  const h = await startSessionPlugin(t, cockpit, false, {
    view: () => ({ session: runningSession, tasks: [old] }),
    tasks: () => ({ tasks: taskSnapshot }),
  });
  assert.ok(h.panel.querySelector(".ekdp-ck-card.is-stalled"));
  taskSnapshot = [];
  h.panel.querySelector('[title="刷新对话状态"]')!.click();
  await h.tick();
  assert.ok(!h.panel.querySelector(".ekdp-ck-card.is-stalled"), "a successful task query controls snapshot membership");
});

test("cockpit only uses a fresh task event during a snapshot outage", async t => {
  const h = await startSessionPlugin(t, cockpit, false, {
    view: () => { throw new Error("session snapshot unavailable"); },
    tasks: () => { throw new Error("task snapshot unavailable"); },
  });
  const emit = h.listeners.get("activity");
  assert.ok(emit);
  emit({ session_id: "s1", type: "task.updated", payload: {
    taskId: "old", status: "running", detached: true, startedAt: Date.now() - 3600_000,
  } });
  await h.tick();
  assert.ok(h.panel.querySelector(".ekdp-ck-card.is-stalled"), "a new task event confirms the task");
  h.panel.querySelector('[title="刷新对话状态"]')!.click();
  await h.tick();
  assert.ok(!h.panel.querySelector(".ekdp-ck-card.is-stalled"), "a later failed refresh cannot reuse the same task event");
});

test("cockpit preserves detached state and task age when later sources omit fields", () => {
  const nowMs = Date.now();
  const result = cockpit.classifyCockpitSessions({
    nowMs,
    stallMinutes: 2,
    rawSessions: [{ ...runningSession, phase: "running", updated_at: nowMs }],
    viewsById: new Map([["s1", { tasks: [
      { task_id: "foreground", status: "running", detached: false, started_at: nowMs - 3600_000 },
      { task_id: "oldest", status: "running", detached: true, started_at: nowMs - 300_000 },
      { task_id: "newer", status: "running", detached: true, started_at: nowMs - 180_000 },
    ] }]]),
    tasksById: new Map([["s1", [
      { task_id: "foreground", status: "running" },
      { task_id: "newer", status: "running", started_at: nowMs - 180_000 },
      { task_id: "oldest", status: "running" },
    ]]]),
  });
  assert.deepEqual(result.stalledOrError[0]?.stalledTasks?.map(task => task.taskId), ["oldest", "newer"]);
});

test("guard ignores explicit foreground shell tasks but retains detached and legacy tasks", async () => {
  const guardUrl = new URL("../../../../plugins/guard/renderer.js", import.meta.url).href;
  const guard = await import(guardUrl) as { extractRunningTasks(response: unknown, view?: unknown): Array<{ taskId: string }> };
  const tasks = guard.extractRunningTasks({ items: [
    { task_id: "foreground", status: "running", detached: false },
    { task_id: "foreground-from-view", status: "running" },
    { task_id: "detached", status: "running", detached: true },
    { task_id: "legacy", status: "running" },
  ] }, { tasks: [
    { task_id: "foreground", status: "running" },
    { task_id: "foreground-from-view", status: "running", detached: false },
  ] });
  assert.deepEqual(tasks.map(task => task.taskId), ["detached", "legacy"]);
});


test("relay runs two stages through the real launch control and persists completion", async t => {
  class RelayDocument extends FakeDocument {
    createTextNode(text: string) {
      const node = this.createElement("text-node");
      node.textContent = text;
      return node;
    }
    createElementNS(_ns: string, tag: string) { return this.createElement(tag); }
  }
  const doc = new RelayDocument();
  const storage = new Map<string, unknown>([
    ["relay:templates:v1", [{
      id: "test-auto-relay",
      name: "Two automatic stages",
      stages: [
        { id: "first", name: "First", target: "current_session", gate: "auto_on_clean", prompt: "First: {{goal}}" },
        { id: "second", name: "Second", target: "current_session", gate: "auto_on_clean", prompt: "Second: {{prev_output}}" },
      ],
    }]],
    ["relay:draft:v1", {
      selectedTemplateId: "test-auto-relay",
      draftGoal: "Verify a two-stage relay",
      draftCwd: "/workspace",
      draftBaseSessionId: "s1",
    }],
  ]);
  const sessions = new Map<string, { text: string; index: number }>();
  let renderMain: ((el: FakeElement) => (() => void) | void) | null = null;
  let openMain: (() => void) | null = null;
  const cleanups: Array<() => void> = [];
  const handle = await relay.activate({
    plugin: { id: "kimicode-plus.relay", surface: "main" },
    storage: {
      async get(k: string) { return storage.get(k); },
      async set(k: string, v: unknown) { storage.set(k, v); },
      async delete(k: string) { storage.delete(k); },
    },
    models: { async list() { return [{ id: "kimi-k2", name: "Kimi K2" }]; } },
    core: {
      async request(method: string, input: Record<string, unknown>) {
        if (method === "sessions.list") return { items: [{ id: "s1", title: "Base", cwd: "/workspace" }] };
        if (method === "sessions.send") {
          const id = String(input.id);
          const prior = sessions.get(id);
          const index = (prior?.index ?? 0) + 1;
          sessions.set(id, { text: String(input.text), index });
          return { sessionId: id, turnId: `turn-${index}` };
        }
        if (method === "sessions.wait") return { session: { id: String(input.id), status: "idle" } };
        if (method === "sessions.prompts") return { active: null, queued: [], items: [] };
        if (method === "sessions.view") {
          const id = String(input.id);
          const session = sessions.get(id);
          if (!session) return { session: { id, status: "idle" }, turns: [], messages: [] };
          return {
            session: { id, status: "idle", busy: false, main_turn_active: false },
            turns: [{ turn_id: `turn-${session.index}`, status: "completed", started_at: new Date().toISOString(), ended_at: new Date().toISOString() }],
            messages: [
              { id: `user-${session.index}`, turnId: `turn-${session.index}`, role: "user", text: session.text },
              { id: `assistant-${session.index}`, turnId: `turn-${session.index}`, role: "assistant", text: `stage ${session.index} complete` },
            ],
          };
        }
        throw new Error(`unexpected request: ${method}`);
      },
    },
    sessions: { activeId: () => "s1" },
    ui: { theme: () => ({ scheme: "light" }), onThemeChange: () => ({ dispose() {} }) },
    sidebarNav: { add(entry: { open(): void }) { openMain = entry.open; } },
    mainArea: { mount(opts: { render: (el: FakeElement) => (() => void) | void }) { renderMain = opts.render; return { dispose() {} }; } },
    onDispose(fn: () => void) { cleanups.push(fn); },
    log() {},
  });
  void handle;
  t.after(() => { for (const fn of cleanups) fn(); });
  await setImmediate();
  openMain!();
  const root = doc.createElement("div");
  doc.body.append(root);
  const unmount = renderMain!(root);
  t.after(() => { if (typeof unmount === "function") unmount(); });
  await setImmediate();
  const textOf = (node: FakeElement): string => `${node.textContent} ${node.children.map(textOf).join(" ")}`;
  const start = root.querySelectorAll("button").find(button => textOf(button).includes("开始任务接力"));
  assert.ok(start, "the primary launch button must be visible");
  start!.click();
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    const index = storage.get("relay:history:index:v1") as Array<{ status?: string }> | undefined;
    if (index?.[0]?.status === "completed") break;
    await setImmediate();
  }
  const index = storage.get("relay:history:index:v1") as Array<{ id: string; status: string }> | undefined;
  assert.equal(index?.[0]?.status, "completed");
  assert.equal(sessions.get("s1")?.index, 2);
  const detail = storage.get(`relay:run:${index![0]!.id}`) as { stages: Array<{ status: string; outputSummary: string }> };
  assert.deepEqual(detail.stages.map(stage => stage.status), ["completed", "completed"]);
  assert.match(detail.stages[1]!.outputSummary, /stage 2 complete/);
});


class SessionTestDocument extends FakeDocument {
  visibilityState = "visible";

  constructor() {
    super();
    Object.assign(this.head, { appendChild: (node: FakeElement) => { this.head.append(node); return node; } });
    Object.assign(this.body, {
      appendChild: (node: FakeElement) => { this.body.append(node); return node; },
      removeChild: (node: FakeElement) => { node.remove(); return node; },
    });
  }

  createTextNode(text: string) {
    const node = this.createElement("text-node");
    node.textContent = text;
    return node;
  }

  createDocumentFragment() {
    return this.createElement("fragment");
  }

  createElement(tag: string) {
    const node = super.createElement(tag);
    Object.assign(node, { appendChild: (child: FakeElement) => { node.append(child); return child; } });
    if (tag === "canvas") Object.assign(node, { getContext: () => createRecordingCanvasContext() });
    return node;
  }
}

type SessionRow = Record<string, unknown>;
const runningSession = { id: "s1", title: "Session", status: "running", busy: true };
const idleSession = { ...runningSession, status: "idle", busy: false, pending_interaction: "none" };
const approval = { id: "a1", toolName: "Shell" };

type SessionOverrides = {
  tasks?: () => unknown;
  view?: () => unknown;
  initialStorage?: Map<string, unknown>;
  invoke?: (id: string, args?: unknown) => Promise<unknown>;
  openHud?: () => Promise<void>;
  closeHud?: () => Promise<void>;
  surface?: string;
  mockTimers?: boolean;
};

async function startSessionPlugin(t: TestContext, plugin: typeof pet | typeof cockpit, useGlobalDocument = false, overrides: SessionOverrides = {}) {
  const doc = new SessionTestDocument();
  if (useGlobalDocument) {
    const original = Object.getOwnPropertyDescriptor(globalThis, "document");
    Object.defineProperty(globalThis, "document", { configurable: true, value: doc });
    t.after(() => original ? Object.defineProperty(globalThis, "document", original) : Reflect.deleteProperty(globalThis, "document"));
  }
  if (overrides.mockTimers !== false) t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_800_000_000_000 });
  const panel = doc.createElement("div");
  const floating = doc.createElement("div");
  doc.body.append(panel, floating);
  const listeners = new Map<string, (event: SessionRow) => void>();
  const commands = new Map<string, (args?: unknown) => Promise<unknown> | unknown>();
  const viewCalls: string[] = [];
  const state = {
    list: runningSession as SessionRow,
    view: { session: runningSession, approvals: [] } as SessionRow,
  };
  const storageMap = overrides.initialStorage ?? new Map<string, unknown>();
  const storage = {
    async get(key: string) { return storageMap.get(key); },
    async set(key: string, value: unknown) { storageMap.set(key, value); },
  };
  const panelMount = ({ render }: { render(node: FakeElement): () => void }) => ({ dispose: render(panel) });
  const instance = await plugin.activate({
    plugin: { surface: overrides.surface || "main" },
    storage,
    events: {
      on(scope: string, callback: (event: SessionRow) => void) {
        listeners.set(scope, callback);
        return { dispose: () => listeners.delete(scope) };
      },
    },
    commands: {
      async register(id: string, command: { run(args?: unknown): Promise<unknown> | unknown }) { commands.set(id, command.run); },
      async unregister(id: string) { commands.delete(id); },
      async invoke(id: string, args?: unknown) {
        if (overrides.invoke) return overrides.invoke(id, args);
        const command = commands.get(id);
        if (!command) throw new Error(`command unavailable: ${id}`);
        return command(args);
      },
    },
    core: {
      async request(method: string, params: { id: string }) {
        if (method === "sessions.list") return { items: [state.list] };
        if (method === "tasks.list") {
          if (overrides.tasks) return overrides.tasks();
          return { tasks: [] };
        }
        assert.equal(method, "sessions.view");
        viewCalls.push(params.id);
        return overrides.view ? overrides.view() : state.view;
      },
    },
    ui: {
      openHud: overrides.openHud,
      closeHud: overrides.closeHud,
      mount(slot: string, render: (node: FakeElement) => () => void) {
        assert.equal(slot, "floating");
        return { dispose: render(floating) };
      },
    },
    rightPanel: { mount: panelMount },
  });
  t.after(() => instance.dispose());
  const tick = async (ms = 300) => {
    if (overrides.mockTimers === false) {
      await new Promise(resolve => setTimeout(resolve, ms));
    } else {
      t.mock.timers.tick(ms);
    }
    await setImmediate();
  };
  await tick();
  return { doc, panel, floating, state, listeners, commands, viewCalls, storage, tick, instance };
}

function petMetric(panel: FakeElement, metric: string) {
  return panel.querySelectorAll(".pet-session-metrics .pet-badge").find(node => node.textContent.startsWith(metric))?.textContent;
}

for (const source of ["toggle", "visibility", "refresh"] as const) {
  test(`pet ${source} forces a view reload for idle list rows with cached work or approval`, async t => {
    const h = await startSessionPlugin(t, pet, true);
    assert.equal(petMetric(h.panel, "运行中"), "运行中 1");
    const emit = h.listeners.get("session:s1");
    assert.ok(emit);
    emit({ session: runningSession, approvals: [approval] });
    assert.equal(petMetric(h.panel, "待审批"), "待审批 1");
    const toggle = h.commands.get(pet.COMMAND_TOGGLE);
    assert.ok(toggle);
    const setVisibility = (value: string) => {
      h.doc.visibilityState = value;
      h.doc.dispatchEvent({ type: "visibilitychange", preventDefault() {}, stopPropagation() {} });
    };
    if (source === "toggle") await toggle();
    if (source === "visibility") setVisibility("hidden");
    h.state.list = idleSession;
    h.state.view = { session: idleSession, approvals: [] };
    const calls = h.viewCalls.length;
    if (source === "toggle") await toggle();
    if (source === "visibility") setVisibility("visible");
    if (source === "refresh") h.panel.querySelector('[title="立即刷新对话状态"]')!.click();
    await h.tick();
    assert.equal(h.viewCalls.length, calls + 1);
    assert.equal(petMetric(h.panel, "运行中"), "运行中 0");
    assert.equal(petMetric(h.panel, "待审批"), "待审批 0");
  });
}

for (const type of ["turn.ended", "turns.failed", "interaction.ended"] as const) {
  test(`pet ${type} drops the cached activity synchronously`, async t => {
    const h = await startSessionPlugin(t, pet, true);
    const emit = h.listeners.get("session:s1");
    assert.ok(emit);
    if (type === "interaction.ended") {
      emit({ session: { ...idleSession, pending_interaction: "a1" }, approvals: [approval] });
      assert.equal(petMetric(h.panel, "待审批"), "待审批 1");
    } else {
      assert.equal(petMetric(h.panel, "运行中"), "运行中 1");
    }
    const calls = h.viewCalls.length;
    emit({ session_id: "s1", type, payload: { interactionId: "a1" } });
    assert.equal(h.viewCalls.length, calls);
    assert.equal(petMetric(h.panel, "运行中"), "运行中 0");
    assert.equal(petMetric(h.panel, "待审批"), "待审批 0");
    assert.equal(petMetric(h.panel, "异常"), type === "turns.failed" ? "异常 1" : "异常 0");
  });
}

test("pet drops pending activity when a list refresh explicitly clears it", async t => {
  const h = await startSessionPlugin(t, pet, true);
  const emit = h.listeners.get("session:s1");
  assert.ok(emit);
  emit({ session_id: "s1", type: "interaction.pending", payload: { interactionId: "a1" } });
  await h.tick();
  assert.equal(petMetric(h.panel, "待审批"), "待审批 1");
  h.state.list = idleSession;
  h.state.view = { session: idleSession, approvals: [] };
  h.panel.querySelector('[title="立即刷新对话状态"]')!.click();
  await setImmediate();
  assert.equal(petMetric(h.panel, "待审批"), "待审批 0");
  h.state.list = { id: "s1", status: "idle" };
  h.state.view = { session: h.state.list };
  h.panel.querySelector('[title="立即刷新对话状态"]')!.click();
  await setImmediate();
  assert.equal(petMetric(h.panel, "待审批"), "待审批 0", "the cleared hint must not return when the field is absent");
});

test("pet legacy classification ignores stale running view data, active, and agent-only status", () => {
  for (const session of [{ ...idleSession, status: "running" }, { id: "s1", status: "active" }, { id: "s1" }]) {
    const raw = session.status === "running" ? idleSession : { id: "s1", status: session.status };
    const result = pet.classifySessionSummary({
      rawSessions: [raw],
      viewsById: new Map([["s1", { session, agent: { status: "running" } }]]),
    });
    assert.equal(result.running.length, 0, JSON.stringify(session));
  }
  const result = pet.classifySessionSummary({
    rawSessions: [idleSession],
    viewsById: new Map([["s1", { approvals: [approval] }]]),
    activityById: new Map([["s1", { pending: new Map([["a1", { toolName: "Shell" }]]) }]]),
  });
  assert.equal(result.approvals.length, 0);
});

test("pet classifies every phase ahead of stale legacy fields", () => {
  for (const [phase, expected] of Object.entries({ running: [0, 0, 1], background: [0, 0, 1], awaiting_approval: [1, 0, 0], error: [0, 1, 0], idle: [0, 0, 0] })) {
    for (const fromList of [true, false]) {
      const legacy = { ...runningSession, pending_interaction: "a1", last_turn_reason: "failed" };
      const result = pet.classifySessionSummary({
        rawSessions: [fromList ? { ...legacy, phase } : legacy],
        viewsById: new Map([["s1", { session: fromList ? legacy : { ...legacy, phase }, approvals: phase === "awaiting_approval" ? [] : [approval] }]]),
      });
      assert.deepEqual([result.approvals.length, result.errors.length, result.running.length], expected, phase);
    }
  }
});

test("cockpit idle list outranks a stale running view and idle session ignores agent status", () => {
  const runningSinceMap = new Map([["s1", Date.now()], ["s2", Date.now()]]);
  const result = cockpit.classifyCockpitSessions({
    rawSessions: [idleSession, { ...idleSession, id: "s2" }],
    viewsById: new Map([
      ["s1", { session: runningSession, agent: { status: "running" } }],
      ["s2", { session: { ...idleSession, id: "s2" }, agent: { status: "running" } }],
    ]),
    runningSinceMap,
  });
  assert.deepEqual(result.running, []);
  assert.deepEqual(result.recentIdle.map(item => item.sessionId), ["s1", "s2"]);
  assert.equal(runningSinceMap.size, 0);
});

test("cockpit prioritizes phase for all buckets and marks background work", () => {
  const nowMs = Date.now();
  const phases = ["running", "background", "awaiting_approval", "error", "idle"];
  for (const fromList of [true, false]) {
    const rows = phases.map(id => ({ ...runningSession, id, title: id, pending_interaction: "a1", updated_at: nowMs }));
    const result = cockpit.classifyCockpitSessions({
      nowMs,
      rawSessions: rows.map(row => fromList ? { ...row, phase: row.id } : row),
      viewsById: new Map(rows.map(row => [row.id, {
        session: fromList ? row : { ...row, phase: row.id }, agent: { status: "running" }, turnsError: "stale error",
        approvals: row.id === "awaiting_approval" ? [] : [approval],
      }])),
    });
    assert.deepEqual(result.running.map(item => [item.sessionId, item.isBackground === true]), [["running", false], ["background", true]]);
    assert.deepEqual(result.approvals.map(item => item.sessionId), ["awaiting_approval"]);
    assert.deepEqual(result.stalledOrError.map(item => item.sessionId), ["error"]);
    assert.deepEqual(result.recentIdle.map(item => item.sessionId), ["idle"]);
  }
});

test("cockpit keeps the current turn running when an older turn ends late", async t => {
  const h = await startSessionPlugin(t, cockpit);
  const emit = h.listeners.get("activity");
  assert.ok(emit);
  emit({ session_id: "s1", type: "turn.started", turn_id: "current" });
  await h.tick();
  emit({ session_id: "s1", type: "turn.ended", turn_id: "previous" });
  assert.ok(h.panel.querySelector(".ekdp-ck-card.is-running [data-ekdp-live-since]"));
  emit({ session_id: "s1", type: "turn.ended", turn_id: "current" });
  assert.ok(!h.panel.querySelector(".ekdp-ck-card.is-running [data-ekdp-live-since]"));
});

for (const type of ["turn.ended", "turns.failed"] as const) {
  test(`cockpit ${type} stops the running clock and stale polls cannot restart it`, async t => {
    const h = await startSessionPlugin(t, cockpit);
    const emit = h.listeners.get("activity");
    assert.ok(emit);
    assert.ok(h.panel.querySelector(".ekdp-ck-card.is-running [data-ekdp-live-since]"));
    emit({ session_id: "s1", type });
    assert.ok(!h.panel.querySelector(".ekdp-ck-card.is-running [data-ekdp-live-since]"));
    await h.tick();
    assert.ok(!h.panel.querySelector(".ekdp-ck-card.is-running [data-ekdp-live-since]"));
    assert.equal(Boolean(h.panel.querySelector(".ekdp-ck-card.is-stalled")), type === "turns.failed");
    h.state.list = { ...runningSession, updated_at: Date.now() };
    h.state.view = { session: h.state.list, approvals: [] };
    emit({ session_id: "s1", type: "turn.started" });
    await h.tick();
    assert.equal(h.panel.querySelector(".ekdp-ck-card.is-running [data-ekdp-live-since]")?.getAttribute("data-ekdp-live-since"), String(Date.now() - 300));
  });
}


test("pet understands 0.2.16 session snapshots for a finished turn and a subsequent new turn", async t => {
  const h = await startSessionPlugin(t, pet, true);
  const emit = h.listeners.get("session:s1");
  assert.ok(emit);
  emit({
    session: { ...runningSession, activity: "idle", busy: false, pending_interaction: "none" },
    agent: { status: "running" },
    turns: [{ started_at: Date.now() - 1000, ended_at: Date.now(), error: { code: "failed" } }],
    turnsError: "会话内容加载失败",
    approvals: [],
  });
  assert.equal(petMetric(h.panel, "运行中"), "运行中 0");
  assert.equal(petMetric(h.panel, "异常"), "异常 1");
  await h.tick();
  assert.equal(petMetric(h.panel, "运行中"), "运行中 0", "a stale running list must not restart a finished turn");
  emit({
    session: { ...runningSession, activity: "turn", main_turn_active: true, pending_interaction: "none" },
    turns: [{ started_at: Date.now() }],
    turnsError: "会话内容加载失败",
    approvals: [],
  });
  assert.equal(petMetric(h.panel, "运行中"), "运行中 1");
  assert.equal(petMetric(h.panel, "异常"), "异常 0");
});

test("pet clears an ended approval from the 0.2.16 session snapshot even when the later view is stale", async t => {
  const h = await startSessionPlugin(t, pet, true);
  const emit = h.listeners.get("session:s1");
  assert.ok(emit);
  const pendingSession = { ...runningSession, pending_interaction: "approval" };
  emit({ session: pendingSession, approvals: [approval] });
  assert.equal(petMetric(h.panel, "待审批"), "待审批 1");
  emit({ session: { ...runningSession, pending_interaction: "none" }, approvals: [] });
  assert.equal(petMetric(h.panel, "待审批"), "待审批 0");
  h.state.list = pendingSession;
  h.state.view = { session: pendingSession, approvals: [approval] };
  await h.tick();
  assert.equal(petMetric(h.panel, "待审批"), "待审批 0");
});

test("cockpit idle list on 0.2.16 ignores stale tasksCache background tasks", () => {
  const nowMs = Date.now();
  const result = cockpit.classifyCockpitSessions({
    nowMs,
    rawSessions: [idleSession],
    viewsById: new Map([["s1", { session: idleSession, tasks: [] }]]),
    tasksById: new Map([["s1", [{ id: "bg-1", status: "running", title: "stale bg", startedAtMs: nowMs - 3600_000 }]]]),
    runningSinceMap: new Map([["s1", nowMs - 3600_000]]),
  });
  assert.deepEqual(result.running, []);
  assert.deepEqual(result.stalledOrError, []);
  assert.deepEqual(result.recentIdle.map(item => item.sessionId), ["s1"]);
});

test("pet onWindowFocus syncs persisted motionMode into runtime animation state", async t => {
  const focusListeners: Array<() => void> = [];
  const originalWin = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      innerWidth: 1280,
      innerHeight: 800,
      addEventListener(type: string, fn: () => void) { if (type === "focus") focusListeners.push(fn); },
      removeEventListener(type: string, fn: () => void) {
        if (type === "focus") {
          const i = focusListeners.indexOf(fn);
          if (i >= 0) focusListeners.splice(i, 1);
        }
      },
    },
  });
  t.after(() => originalWin ? Object.defineProperty(globalThis, "window", originalWin) : Reflect.deleteProperty(globalThis, "window"));
  const h = await startSessionPlugin(t, pet, true);
  assert.equal(h.panel.querySelector(".pet-motion-toggle")?.getAttribute("aria-pressed"), "true");
  await h.storage.set("pet.motionMode", "reduced");
  assert.equal(focusListeners.length, 1);
  focusListeners[0]();
  await h.tick();
  assert.equal(h.panel.querySelector(".pet-motion-toggle")?.getAttribute("aria-pressed"), "false");
  assert.ok(h.panel.querySelector(".pet-motion-toggle")?.getAttribute("title")?.includes("静态省电"));
});

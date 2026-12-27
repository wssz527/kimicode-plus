import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { pathToFileURL } from "node:url";
import { FakeDocument, FakeElement, type FakeEvent } from "./helpers/fake-dom.js";

const importPluginFile = (file: string) => import(pathToFileURL(resolve("../plugins", file)).href);
const accounts = await importPluginFile("accounts/renderer.js");
const manualCommand = "kimicode-plus.accounts.checkRelay";
const turn = () => new Promise<void>(done => setImmediate(done));
const waiting = { entries: [{ id: "session:original", sessionId: "original", turnId: "turn-1", contextRevision: "revision-1", title: "原任务", status: "WAITING" }] };
const empty = { entries: [] };

type Params = Record<string, unknown>;
type Cleanup = () => void;
type Deferred = ReturnType<typeof deferred>;
type Element = FakeElement & {
  disabled: boolean;
  checked: boolean;
  value: string;
  focus(): void;
  selectionStart: number;
  selectionEnd: number;
  setSelectionRange(start: number, end: number): void;
};
type Render = (element: FakeElement) => Cleanup | undefined;
type Call = { action: string; params: Params; signal?: AbortSignal };

function deferred() {
  let resolve!: (value?: unknown) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<unknown>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

async function until(condition: () => unknown, description: string) {
  for (let i = 0; i < 40; i += 1) {
    if (condition()) return;
    await turn();
  }
  assert.fail(description);
}

function text(node: FakeElement | null): string {
  return node ? node.textContent + node.children.map(text).join("") : "";
}

function button(node: FakeElement | null, label: string) {
  return node?.querySelectorAll("button").find(item => text(item) === label) as Element | undefined;
}

function click(node: FakeElement | null, label: string) {
  const match = button(node, label);
  assert.ok(match, `missing button: ${label} in ${text(node)}`);
  match.click();
}

function events(type: string, extra: Record<string, unknown> = {}): FakeEvent {
  return { type, preventDefault() {}, stopPropagation() {}, ...extra };
}

function state(current = "source", includeTarget = true) {
  const quota = () => ({ status: "ok", checkedAt: new Date().toISOString(), limit5hUsed: 20, limit7dUsed: 35 });
  const all = [{ id: "source", userId: "u-source", label: "主账号" }, { id: "target", userId: "u-target", label: "接力账号" },
    { id: "external", userId: "u-external", label: "外部账号" }].map(account => ({
    ...account, status: "ready", current: account.id === current,
    quota: account.id === "external" ? { ...quota(), limit5hUsed: 100 } : quota(),
  }));
  return {
    currentAccountId: current, currentProfile: all.find(account => account.current),
    accounts: includeTarget ? all : all.filter(account => account.id === "source"),
    vaultUnlocked: true, signedIn: true, addFlow: null as null | { active: boolean },
  };
}

function preflight(id: string) {
  return { target: { id, label: id }, busySessions: [], canSwitch: true, vaultUnlocked: true };
}

class TestDocument extends FakeDocument {
  activeElement: FakeElement | null = null;
  visibilityState = "visible";

  override createElement(tag: string): Element {
    const element = super.createElement(tag) as Element;
    element.disabled = false;
    element.focus = () => { this.activeElement = element; };
    element.setSelectionRange = (start, end) => {
      element.selectionStart = start;
      element.selectionEnd = end;
    };
    const setConnected = element.setConnected.bind(element);
    element.setConnected = connected => {
      if (!connected && this.activeElement === element) this.activeElement = null;
      setConnected(connected);
    };
    return element;
  }
}

function fixture(t: TestContext, options: { floating?: "sync" | "async" | "failed"; slot?: boolean; recovery?: Params; prefs?: Params } = {}) {
  const doc = new TestDocument();
  const settings = doc.createElement("div");
  const slot = doc.createElement("div");
  doc.body.append(settings, slot);
  const calls: Call[] = [];
  const listeners = new Map<string, Set<(payload: Params) => void>>();
  const commands = new Map<string, (args?: unknown) => unknown>();
  const requestHandlers = new Map<string, (params: Params) => unknown>();
  const stored = { ...options.prefs };
  const writes: Params[] = [];
  const openSessions: string[] = [];
  const modalRecords: Array<{ root: FakeElement; close: () => void }> = [];
  const disposers = new Set<Cleanup>();
  const mounts: Array<{ attach: () => void; disposed: boolean }> = [];
  let accountState = state();
  let recovery = options.recovery || empty;
  let preferenceRead: Deferred | undefined;
  let storageWrites: Deferred[] = [];
  let reads = 0;
  let floatingAttempts = 0;

  const renderControl = (tag: string, props: Params, eventName: string, toValue?: (el: Element) => unknown) => {
    const element = doc.createElement(tag);
    element.disabled = Boolean(props.disabled);
    element.value = String(props.value ?? "");
    element.checked = Boolean(props.checked);
    if (typeof props.ariaLabel === "string") element.setAttribute("aria-label", props.ariaLabel);
    const callback = props[eventName] as ((arg?: unknown) => void) | undefined;
    const name = eventName.slice(2).toLowerCase();
    const handler = () => { if (!element.disabled) callback?.(toValue?.(element)); };
    element.addEventListener(name, handler);
    return Object.assign(element, { dispose: () => element.removeEventListener(name, handler) });
  };
  const kit = {
    createButton(props: Params) {
      const element = renderControl("button", props, "onClick");
      const label = doc.createElement("span");
      label.className = "ekdp-kit-btn-label";
      label.textContent = String(props.label ?? "");
      element.append(label);
      return element;
    },
    createSwitch: (props: Params) => renderControl("input", props, "onChange", el => el.checked),
    createSelect: (props: Params) => renderControl("select", props, "onChange", el => el.value),
    createInput: (props: Params) => renderControl("input", props, "onInput", el => el.value),
    createBadge: (props: Params) => simpleText(props.label),
    createLoadingState: (props: Params) => simpleText(props.label),
    createEmptyState: (props: Params) => {
      const item = simpleText(`${props.title} ${props.description}`);
      if (props.action) item.append(kit.createButton(props.action as Params));
      return item;
    },
    createCard: (props: Params) => {
      const item = simpleText(props.title);
      item.append(props.body as FakeElement);
      return item;
    },
    createList: (props: Params) => {
      const list = doc.createElement("ul");
      const render = props.renderItem as (item: unknown) => FakeElement;
      for (const item of props.items as unknown[]) list.append(render(item));
      return list;
    },
    createModal(props: Params) {
      const root = doc.createElement("section");
      root.className = "fixture-modal";
      root.append(props.content as FakeElement);
      const container = (props.container || doc.body) as FakeElement;
      container.append(root);
      const onClose = props.onClose as Cleanup;
      const dispose = () => root.remove();
      modalRecords.push({ root, close: () => { dispose(); onClose(); } });
      return { dispose };
    },
  };
  function simpleText(value: unknown) {
    const element = doc.createElement("p");
    element.textContent = String(value ?? "");
    return element;
  }

  const ctx = {
    core: {
      async request(action: string, params: Params, callOptions?: { signal?: AbortSignal }) {
        calls.push({ action, params, signal: callOptions?.signal });
        const responder = requestHandlers.get(action);
        if (responder) return responder(params);
        if (action === "accounts.list") return accountState;
        if (action === "recovery.get") return recovery;
        if (action === "sessions.list") return { items: [{ id: "original", model: "managed:kimi-code/k2.8" }] };
        if (action === "accounts.switchPreflight") return preflight(String(params.id));
        if (action === "accounts.switch") {
          accountState = state(String(params.id));
          return { switched: true, account: accountState.accounts.find(account => account.current) };
        }
        if (action === "sessions.continue") return { continued: true };
        return {};
      },
    },
    events: {
      on(scope: string, cb: (payload: Params) => void) {
        const set = listeners.get(scope) || new Set();
        listeners.set(scope, set);
        set.add(cb);
        return { dispose: () => set.delete(cb) };
      },
    },
    commands: {
      register: async (id: string, { run }: { run: (args?: unknown) => unknown }) => { commands.set(id, run); },
      unregister: async (id: string) => { commands.delete(id); },
    },
    storage: {
      async get(key: string) {
        assert.equal(key, "relayPrefs");
        reads += 1;
        return preferenceRead ? await preferenceRead.promise : { ...stored };
      },
      async set(key: string, value: Params) {
        assert.equal(key, "relayPrefs");
        writes.push(value);
        await storageWrites.shift()?.promise;
        Object.assign(stored, value);
      },
    },
    activeSessionId: () => "original",
    sessions: { open: async (id: string) => { openSessions.push(id); } },
    ui: {
      kit,
      theme: () => ({ scheme: "light" }),
      mountSettingsSlot(_name: string, render: Render) {
        const cleanup = options.slot ? render(slot) : undefined;
        return { dispose: () => cleanup?.() };
      },
      mount(name: string, render: Render) {
        if (name !== "floating") return { dispose() {} };
        floatingAttempts += 1;
        if (options.floating === "failed") throw new Error("no floating slot");
        const element = doc.createElement("div");
        doc.body.append(element);
        let cleanup: Cleanup | undefined;
        const mount = {
          disposed: false,
          attach() { cleanup = render(element); },
        };
        mounts.push(mount);
        if (options.floating !== "async") mount.attach();
        return { dispose() { mount.disposed = true; cleanup?.(); element.remove(); } };
      },
    },
    onDispose: (fn: Cleanup) => disposers.add(fn),
  };

  const oldDoc = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: doc });
  t.after(() => {
    for (const dispose of [...disposers].reverse()) dispose();
    if (oldDoc) Object.defineProperty(globalThis, "document", oldDoc);
    else Reflect.deleteProperty(globalThis, "document");
  });

  return {
    doc, settings, slot, ctx, calls, commands, listeners, mounts, modalRecords, requestHandlers, writes, openSessions,
    activate: async () => accounts.activate(ctx) as Promise<Cleanup>,
    settingsOpen: () => accounts.renderSettings({ ...ctx, ui: { ...ctx.ui } }, settings) as Cleanup,
    emit: (scope: string, payload: Params) => { for (const listener of listeners.get(scope) || []) listener(payload); },
    trail: (action: string) => calls.filter(call => call.action === action),
    relay: () => doc.querySelector("[data-ekdp-acc-relay]"),
    quick: () => doc.querySelector("[data-ekdp-acc-quick-switch]"),
    manual: () => commands.get(manualCommand)!() as Promise<{ opened?: boolean; message?: string }>,
    openSwitch: (id?: string) => commands.get(accounts.COMMAND_OPEN_SWITCH)!(id),
    setState: (value: ReturnType<typeof state>) => { accountState = value; },
    setRecovery: (value: Params) => { recovery = value; },
    gateRead: () => (preferenceRead = deferred()),
    gateWrites: (...values: Deferred[]) => { storageWrites = values; },
    get reads() { return reads; },
    get floatingAttempts() { return floatingAttempts; },
  };
}

test("bundle keeps the public exports and the v1.1.7 manifest contract", () => {
  assert.deepEqual(Object.keys(accounts).sort(), ["COMMAND_OPEN_SWITCH", "PLUGIN_ID", "activate", "formatQuotaSummary", "normalizeQuotaWindow", "renderSettings"]);
  const manifest = JSON.parse(readFileSync("../plugins/accounts/plugin.json", "utf8"));
  assert.equal(manifest.version, "1.1.7");
  assert.equal(manifest.minCoreVersion, "0.2.25");
  assert.deepEqual(manifest.entry, { renderer: "renderer.js", settings: "renderer.js" });
  assert.deepEqual(manifest.capabilities, ["ui:settings", "ui:settings-slot", "ui:floating", "accounts:read", "accounts:manage", "metrics:read", "sessions:read", "sessions:send", "storage", "commands"]);
});

test("onboarding flowchart guide auto-expands for single-account users and switches between switch and keepalive flows", async t => {
  const fx = fixture(t);
  fx.setState(state("source", false));
  fx.settingsOpen();
  await until(() => fx.settings.querySelector("[data-ekdp-acc-guide]") !== null && text(fx.settings).includes("主账号"), "manager rendered");
  const guide = fx.settings.querySelector("[data-ekdp-acc-guide]")!;
  assert.doesNotMatch(text(guide), /每周/);
  assert.match(text(guide), /5 小时.*月额度.*按量钱包/);
  assert.equal(guide.querySelector(".ekdp-acc-guide-body")!.hidden, false, "expanded by default when <= 1 account");
  assert.equal(guide.querySelector('[data-ekdp-acc-flow="accounts"]')!.hidden, false);
  click(guide, "保活联动");
  assert.equal(guide.querySelector('[data-ekdp-acc-flow="keepalive"]')!.hidden, false);
  assert.equal(guide.querySelector('[data-ekdp-acc-flow="accounts"]')!.hidden, true);
  click(guide, "收起引导");
  assert.equal(guide.querySelector(".ekdp-acc-guide-body")!.hidden, true);
});

test("manager and quick switch show only actual quota meters, including legacy OAuth windows", async t => {
  const fx = fixture(t, { slot: true });
  const s = state();
  const short = { status: "known", usedPercent: 20 };
  const month = { status: "known", usedRatio: 0.3 };
  const quotas = [
    { sevenDayApplicability: "not_applicable", wallet: { present: true, status: "disabled" }, windows: {
      limit_5h: short, limit_7d: { status: "not_applicable" }, limit_month_total: month,
    } },
    { windows: { limit5h: short, monthTotal: month, monthCode: { status: "known", remainingPercent: 40 } },
      wallet: { status: "enabled", balanceCents: 1250 } },
    { sevenDayApplicability: "known", windows: { limit_5h: short, limit_7d: { status: "known", usedPercent: 65 } } },
  ];
  fx.requestHandlers.set("accounts.list", () => ({
    ...s,
    accounts: s.accounts.map((account, i) => ({
      ...account, quota: { status: "ok", checkedAt: new Date().toISOString(), ...quotas[i] },
    })),
  }));
  await fx.activate();
  fx.openSwitch();
  await until(() => fx.slot.querySelector("[data-ekdp-acc-id]") && button(fx.quick(), "切换"), "both account lists rendered");
  for (const root of [fx.slot, fx.quick()!]) {
    const rows = root.querySelectorAll(".ekdp-acc-quota-group");
    assert.equal(rows.length, 3);
    assert.match(text(rows[0]!), /5小时 剩余 80%.*月额度 剩余 70%/);
    assert.doesNotMatch(text(rows[0]!), /每周|不适用|实时用量|当前活跃账号|钱包/);
    assert.match(text(rows[1]!), /5小时 剩余 80%.*月总 剩余 70%.*月Code 剩余 40%.*按量钱包：已开启（余额 ¥12\.50）/);
    assert.doesNotMatch(text(rows[1]!), /每周/);
    assert.match(text(rows[2]!), /每周 剩余 35%/);
  }
});

test("the manager translates a core wait target with an OAuth month key", async t => {
  const fx = fixture(t);
  const s = state("source", false);
  const waitUntil = new Date(Date.now() + 3_600_000).toISOString();
  fx.requestHandlers.set("accounts.list", () => ({
    ...s,
    accounts: [{ ...s.accounts[0], quota: { status: "ok", checkedAt: new Date().toISOString(), windows: {
      limit5h: { status: "known", usedPercent: 20 },
      monthTotal: { status: "known", usedPercent: 100, resetAt: waitUntil },
    } } }],
    waitTarget: { known: true, waitUntil, accountId: "source", blockingWindow: "monthTotal" },
  }));
  fx.settingsOpen();
  await until(() => text(fx.settings).includes("暂无可用账号，预计"), "wait notice displayed");
  assert.match(text(fx.settings), /最快 月额度 /);
  assert.doesNotMatch(text(fx.settings), /monthTotal|每周/);
});

test("manager and relay defer to a core wait target when every alternate is below the Code quota requirement", async t => {
  const fx = fixture(t);
  const s = state();
  const waitUntil = new Date(Date.now() + 3_600_000).toISOString();
  fx.requestHandlers.set("accounts.list", () => ({
    ...s,
    accounts: s.accounts.map(account => ({ ...account, quota: {
      status: "ok", checkedAt: new Date().toISOString(), sevenDayApplicability: "not_applicable",
      windows: {
        limit5h: { status: "known", usedPercent: 20 },
        monthTotal: { status: "known", usedPercent: 30 },
        monthCode: { status: "known", usedPercent: account.current ? 100 : 99.5, resetAt: waitUntil },
      },
    } })),
    relay: { candidates: [] },
    waitTarget: { known: true, waitUntil, label: "接力账号", accountId: "target", blockingWindow: "monthCode" },
  }));
  await fx.activate();
  fx.settingsOpen();
  await until(() => fx.settings.querySelector("[data-ekdp-acc-id]"), "manager rendered");
  assert.match(text(fx.settings), /预计「接力账号」最快 月Code /);
  assert.doesNotMatch(text(fx.settings), /→ 可切换到/);
  fx.setRecovery(waiting);
  assert.match((await fx.manual()).message || "", /月Code预计/);
  assert.equal(fx.relay(), null);
});

test("relay rechecks core eligibility before switching", async t => {
  const fx = fixture(t, { recovery: waiting });
  let eligible = true;
  fx.requestHandlers.set("accounts.list", () => ({
    ...state(), relay: { candidates: eligible ? [{ accountId: "target" }] : [] },
  }));
  await fx.activate();
  await until(() => fx.relay(), "relay opened");
  eligible = false;
  click(fx.relay(), "确认切号并续跑");
  await until(() => text(fx.relay()).includes("额度") || fx.trail("accounts.switch").length, "eligibility rechecked");
  assert.equal(fx.trail("accounts.switch").length, 0);
});

test("relay rechecks core eligibility before submitting a separate continue", async t => {
  const fx = fixture(t, { recovery: waiting });
  let switched = false;
  fx.requestHandlers.set("accounts.list", () => ({
    ...state(switched ? "target" : "source"),
    relay: { candidates: switched ? [] : [{ accountId: "target" }] },
  }));
  fx.requestHandlers.set("accounts.switch", () => {
    switched = true;
    return { switched: true, account: { id: "target" } };
  });
  await fx.activate();
  await until(() => fx.relay(), "relay opened");
  click(fx.relay(), "确认切号并续跑");
  await until(() => switched && (text(fx.relay()).includes("额度") || fx.trail("sessions.continue").length), "post-switch eligibility rechecked");
  assert.equal(fx.trail("sessions.continue").length, 0);
});

test("P0: preflight A returning after B cannot replace B or confirm the wrong account", async t => {
  const fx = fixture(t);
  const a = deferred();
  const b = deferred();
  fx.requestHandlers.set("accounts.switchPreflight", ({ id }) => id === "source" ? a.promise : b.promise);
  await fx.activate();
  fx.openSwitch("source");
  await until(() => fx.trail("accounts.switchPreflight").length === 1, "A preflight");
  fx.openSwitch("target");
  await until(() => fx.trail("accounts.switchPreflight").length === 2, "B preflight");
  b.resolve(preflight("target"));
  await until(() => button(fx.quick(), "确认切换"), "B confirmation");
  a.resolve(preflight("source"));
  await turn();
  assert.match(text(fx.quick()), /切换到「target」/);
  assert.ok(fx.trail("accounts.switchPreflight")[0]?.signal?.aborted);
  click(fx.quick(), "确认切换");
  await until(() => text(fx.quick()).includes("当前账号「接力账号」"), "B completion");
  assert.deepEqual(fx.trail("accounts.switch").map(call => call.params), [{ id: "target" }]);
});

test("P0: Back and stale list finally cannot end a newer preflight or authorize a mismatched target", async t => {
  const fx = fixture(t);
  const staleList = deferred();
  const stalePreflight = deferred();
  const finalPreflight = deferred();
  let lists = 0;
  fx.requestHandlers.set("accounts.list", () => ++lists === 2 ? staleList.promise : state());
  fx.requestHandlers.set("accounts.switchPreflight", ({ id }) => id === "target" ? stalePreflight.promise : finalPreflight.promise);
  await fx.activate();
  fx.openSwitch();
  await until(() => button(fx.quick(), "切换"), "initial picker");
  click(fx.quick(), "切换");
  await until(() => fx.trail("accounts.switchPreflight").length === 1, "first preflight");
  click(fx.quick(), "返回列表");
  await until(() => fx.trail("accounts.list").length === 2, "back list request");
  fx.openSwitch("external");
  await until(() => fx.trail("accounts.switchPreflight").length === 2, "second preflight");
  staleList.resolve(state());
  stalePreflight.resolve(preflight("target"));
  await turn();
  assert.match(text(fx.quick()), /正在核对目标账号/);
  finalPreflight.resolve(preflight("target"));
  await until(() => text(fx.quick()).includes("目标账号已变化"), "mismatched preflight rejection");
  assert.equal(button(fx.quick(), "确认切换"), undefined);
  assert.equal(fx.trail("accounts.switch").length, 0);
});

test("P1-01 / P1-02: manual checks wait for their force job, take priority and coalesce event refreshes without force", async t => {
  const fx = fixture(t, { recovery: waiting });
  const autoState = deferred();
  const forced = deferred();
  const eventRead = deferred();
  let listReads = 0;
  let ordinary = 0;
  fx.requestHandlers.set("accounts.list", () => ++listReads === 1 ? autoState.promise : state());
  fx.requestHandlers.set("recovery.get", params => params.force ? forced.promise : ++ordinary === 1 ? waiting : eventRead.promise);
  await fx.activate();
  await until(() => fx.trail("accounts.list").length === 1, "auto inspection starts");
  fx.emit("recovery", { type: "recovery.rate_limited" });
  let manualDone = false;
  const manual = fx.manual().then(value => { manualDone = true; return value; });
  autoState.resolve(state("source", false));
  await until(() => fx.trail("recovery.get").length === 2, "manual force request starts after automatic inspection");
  assert.deepEqual(fx.trail("recovery.get").map(call => call.params), [{}, { force: true }]);
  assert.equal(manualDone, false);
  for (let i = 0; i < 40; i += 1) fx.emit("recovery", { type: "recovery.rate_limited" });
  forced.resolve(waiting);
  assert.equal((await manual).opened, true);
  await until(() => fx.trail("recovery.get").length === 3, "ordinary event refresh");
  eventRead.resolve(waiting);
  await turn();
  assert.deepEqual(fx.trail("recovery.get").map(call => call.params), [{}, { force: true }, {}]);
  assert.ok(fx.relay());
});

test("P1-02 / P1-05: a late confirmation snapshot cannot restore a turn removed by a newer force snapshot", async t => {
  const fx = fixture(t, { recovery: waiting });
  const stale = deferred();
  fx.requestHandlers.set("recovery.get", params => params.accountsRead ? stale.promise : params.force ? empty : waiting);
  await fx.activate();
  await until(() => fx.relay(), "initial relay card");
  click(fx.relay(), "确认切号并续跑");
  await until(() => fx.trail("recovery.get").length === 2, "in-flight verification snapshot");
  await fx.manual();
  stale.resolve(waiting);
  await until(() => text(fx.relay()).includes("离开本次撞限等待"), "newer snapshot governs confirmation");
  assert.equal(fx.trail("accounts.switch").length, 0);
  assert.equal(fx.trail("sessions.continue").length, 0);
});

test("P1-03: preferences await the initial read and serialize writes over the latest committed switches", async () => {
  const { createRelayPreferences } = await importPluginFile("accounts-src/src/state/preferences.js");
  const initial = deferred();
  const first = deferred();
  const second = deferred();
  const writes: Params[] = [];
  const snapshots: Params[] = [];
  let reads = 0;
  const prefs = createRelayPreferences({
    get: () => { reads += 1; return initial.promise; },
    set: (_key: string, value: Params) => {
      writes.push(value);
      return writes.length === 1 ? first.promise : second.promise;
    },
  }, () => {});
  prefs.subscribe((value: Params) => snapshots.push(value));
  const one = prefs.savePref("enabled", false);
  const two = prefs.savePref("autoContinueAfterSwitch", true);
  await turn();
  assert.equal(reads, 1);
  assert.deepEqual(writes, []);
  initial.resolve({ enabled: true, autoContinueAfterSwitch: false });
  await until(() => writes.length === 1, "first write");
  assert.deepEqual(writes, [{ enabled: false, autoContinueAfterSwitch: false }]);
  first.resolve();
  await one;
  await until(() => writes.length === 2, "second write");
  assert.deepEqual(writes[1], { enabled: false, autoContinueAfterSwitch: true });
  second.resolve();
  await two;
  assert.deepEqual(await prefs.getPrefs(), writes[1]);
  assert.deepEqual(snapshots, writes);
  prefs.dispose();
});

test("P1-03 / P2: both entries show preference loading and reflect persisted writes", async t => {
  const fx = fixture(t, { slot: true });
  const initial = fx.gateRead();
  const first = deferred();
  fx.gateWrites(first);
  await fx.activate();
  fx.settingsOpen();
  assert.match(text(fx.slot), /正在读取接力设置/);
  assert.match(text(fx.settings), /一眼看剩余额度/);
  assert.match(text(fx.settings), /正在读取接力设置/);
  assert.equal(fx.settings.querySelector('input[aria-label="默认勾选续跑"]'), null);
  initial.resolve({ enabled: false, autoContinueAfterSwitch: false });
  await until(() => fx.settings.querySelector('input[aria-label="默认勾选续跑"]'), "preference controls become visible");
  const setting = (node: FakeElement) => node.querySelector('input[aria-label="默认勾选续跑"]') as Element;
  assert.equal(fx.reads, 1);
  assert.equal(setting(fx.slot).checked, false);
  const toggle = setting(fx.settings);
  toggle.checked = true;
  toggle.dispatchEvent(events("change"));
  await until(() => fx.writes.length === 1, "first storage write");
  assert.equal(setting(fx.slot).checked, false);
  assert.deepEqual(fx.writes[0], { enabled: false, autoContinueAfterSwitch: true });
  first.resolve();
  await until(() => setting(fx.slot).checked, "both surfaces see committed preference");
});

test("P1-04: asynchronous handles mount one picker and one relay, and obsolete callbacks do not attach", async t => {
  const fx = fixture(t, { floating: "async" });
  await fx.activate();
  fx.openSwitch("source");
  fx.openSwitch("target");
  assert.equal(fx.floatingAttempts, 2);
  assert.equal(fx.quick(), null);
  assert.equal(fx.mounts[0]?.disposed, true);
  fx.mounts[0]?.attach();
  fx.mounts[1]?.attach();
  await until(() => button(fx.quick(), "确认切换"), "delayed picker");
  assert.deepEqual(fx.trail("accounts.switchPreflight").map(call => call.params.id), ["target"]);
  assert.equal(fx.doc.querySelectorAll("[data-ekdp-acc-quick-switch]").length, 1);
  fx.setRecovery(waiting);
  assert.equal((await fx.manual()).opened, true);
  assert.equal(fx.relay(), null);
  fx.mounts[2]?.attach();
  assert.equal(fx.doc.querySelectorAll("[data-ekdp-acc-relay]").length, 1);
});

test("P1-04: a failed floating registration has one functional fallback", async t => {
  const fx = fixture(t, { floating: "failed" });
  await fx.activate();
  fx.openSwitch("target");
  await until(() => button(fx.quick(), "确认切换"), "fallback preflight");
  assert.equal(fx.floatingAttempts, 1);
  assert.equal(fx.doc.querySelectorAll("[data-ekdp-acc-quick-switch]").length, 1);
  fx.setRecovery(waiting);
  assert.equal((await fx.manual()).opened, true);
  assert.equal(fx.doc.querySelectorAll("[data-ekdp-acc-relay]").length, 1);
});

test("P1-05: collapsed relay keeps its running flow, blocks external account changes, and restores retry", async t => {
  const fx = fixture(t, { recovery: waiting });
  const switching = deferred();
  fx.requestHandlers.set("accounts.switch", () => switching.promise);
  await fx.activate();
  await until(() => fx.relay(), "synchronous relay mount");
  assert.equal(button(fx.relay(), "打开会话 · 原任务")?.getAttribute("aria-label"), "打开会话 · 原任务");
  click(fx.relay(), "打开会话 · 原任务");
  await until(() => fx.openSessions.length === 1, "source link opens original session");
  assert.deepEqual(fx.openSessions, ["original"]);
  click(fx.relay(), "确认切号并续跑");
  await until(() => fx.trail("accounts.switch").length === 1, "switch started");
  fx.relay()?.querySelector(".ekdp-acc-relay-close")?.click();
  assert.equal(fx.relay(), null);
  fx.setState(state("external"));
  fx.emit("accounts", { type: "account.switched", accountId: "external" });
  switching.resolve({ switched: true, account: state("target").currentProfile });
  await until(() => fx.trail("accounts.list").length >= 3, "completion account verification");
  assert.equal(fx.trail("sessions.continue").length, 0);
  assert.equal((await fx.manual()).opened, true);
  await until(() => button(fx.relay(), "重试续跑"), "retry stays available after restoring collapsed card");
  assert.match(text(fx.relay()), /当前账号「外部账号」/);
  fx.setState(state("target"));
  click(fx.relay(), "重试续跑");
  await until(() => text(fx.relay()).includes("续跑请求已送达原会话"), "confirmed receipt");
  assert.deepEqual(fx.trail("sessions.continue")[0]?.params, {
    id: "original", expectedAccountId: "target", expectedAccountUserId: "u-target",
    expectedContextRevision: "revision-1", expectedTurnId: "turn-1",
  });
  assert.equal(fx.trail("accounts.switch").length, 1);
});

test("P1-05: an unconfirmed resume stays retryable and final account verification reports later external switches", async t => {
  const fx = fixture(t, { recovery: waiting });
  const continueReceipt = deferred();
  let attempts = 0;
  fx.requestHandlers.set("sessions.continue", () => {
    if (++attempts === 1) throw new Error("收到回执前连接中断");
    return continueReceipt.promise;
  });
  await fx.activate();
  await until(() => fx.relay(), "relay mount");
  click(fx.relay(), "确认切号并续跑");
  await until(() => text(fx.relay()).includes("续跑未确认"), "missing receipt warning");
  fx.relay()?.querySelector(".ekdp-acc-relay-close")?.click();
  await fx.manual();
  click(fx.relay(), "重试续跑");
  await until(() => attempts === 2, "second continue call");
  fx.setState(state("external"));
  continueReceipt.resolve({ continued: true });
  await until(() => text(fx.relay()).includes("账号已再次变化"), "external account after submit is detected without an event");
  assert.match(text(fx.relay()), /当前账号「外部账号」.*续跑请求已送达原会话/);
  assert.equal(fx.trail("accounts.switch").length, 1);
});

test("P1-05: fresh target checks distinguish invalid accounts from locked vaults", async t => {
  const fx = fixture(t, { recovery: waiting });
  await fx.activate();
  await until(() => fx.relay(), "relay mount");
  fx.setState({ ...state(), vaultUnlocked: false });
  click(fx.relay(), "确认切号并续跑");
  await until(() => text(fx.relay()).includes("加密凭据库已锁定"), "vault is locked after inspection");
  fx.setState(state("source", false));
  click(fx.relay(), "确认切号并续跑");
  await until(() => text(fx.relay()).includes("接力账号已失效"), "target disappeared after inspection");
  assert.equal(fx.trail("accounts.switch").length, 0);
});

test("P1-06: delete owns one transaction across surfaces and close waits for submit and cleanup", async t => {
  const fx = fixture(t, { slot: true });
  const submission = deferred();
  const finalRead = deferred();
  fx.requestHandlers.set("accounts.delete", () => submission.promise);
  await fx.activate();
  fx.settingsOpen();
  await until(() => button(fx.settings, "删除") && button(fx.slot, "删除"), "both account managers loaded");
  const fromSlot = button(fx.slot, "删除")!;
  const fromSettings = button(fx.settings, "删除")!;
  fromSlot.click();
  fromSlot.click();
  fromSettings.click();
  assert.equal(fx.modalRecords.length, 1);
  const dialog = fx.modalRecords[0]!;
  const confirm = button(dialog.root, "确认删除")!;
  confirm.click();
  confirm.click();
  dialog.close();
  assert.equal(fx.trail("accounts.delete").length, 1);
  assert.equal(button(fx.settings, "删除")?.disabled, true);
  fx.requestHandlers.set("accounts.list", () => finalRead.promise);
  submission.resolve({});
  await until(() => fx.trail("accounts.list").length === 2, "delete cleanup refresh remains in flight");
  assert.equal(button(fx.settings, "删除")?.disabled, true);
  finalRead.resolve(state());
  await until(() => button(fx.settings, "删除")?.disabled === false, "lock released after cleanup");
  click(fx.settings, "删除");
  assert.equal(fx.modalRecords.length, 2);
  click(fx.modalRecords[1]!.root, "取消");
  assert.equal(button(fx.slot, "删除")?.disabled, false);
});

test("P1-07: background refresh preserves keyed rows, IME composition, focus and selection", async t => {
  const fx = fixture(t, { slot: true });
  await fx.activate();
  await until(() => button(fx.slot, "重命名"), "account rows");
  const sourceRow = fx.slot.querySelector('[data-ekdp-acc-id="source"]')!;
  const targetRow = fx.slot.querySelector('[data-ekdp-acc-id="target"]')!;
  click(sourceRow, "重命名");
  const input = sourceRow.querySelector('input[aria-label="重命名账号"]') as Element;
  assert.equal(fx.doc.activeElement, input);
  input.dispatchEvent(events("compositionstart"));
  input.value = "正在输入的名称";
  input.dispatchEvent(events("input"));
  input.setSelectionRange(1, 4);
  const changed = state();
  changed.accounts[1]!.label = "另一个接力账号";
  changed.accounts.reverse();
  fx.setState(changed);
  fx.emit("accounts", { type: "account.changed" });
  await until(() => text(targetRow).includes("另一个接力账号"), "non-editing row updates in place");
  assert.equal(fx.slot.querySelector('[data-ekdp-acc-id="source"]'), sourceRow);
  assert.equal(sourceRow.querySelector("input"), input);
  assert.equal(fx.doc.activeElement, input);
  assert.deepEqual([input.value, input.selectionStart, input.selectionEnd], ["正在输入的名称", 1, 4]);
  input.dispatchEvent(events("keydown", { key: "Escape", isComposing: true }));
  sourceRow.querySelector("form")!.dispatchEvent(events("submit"));
  assert.equal(fx.trail("accounts.rename").length, 0);
  input.dispatchEvent(events("compositionend"));
  sourceRow.querySelector("form")!.dispatchEvent(events("submit"));
  await until(() => fx.trail("accounts.rename").length === 1, "rename submits after composition");
  assert.deepEqual(fx.trail("accounts.rename")[0]?.params, { id: "source", label: "正在输入的名称" });
});

test("P1-07: handled IDs expire, evict the oldest at capacity, and forget vanished events without identity", async () => {
  const { createHandledEntries } = await importPluginFile("accounts-src/src/model/handled.js");
  let now = 0;
  const handled = createHandledEntries(() => now);
  for (let i = 0; i <= 128; i += 1) handled.add(`event-${i}`);
  assert.equal(handled.has("event-0"), false);
  assert.equal(handled.has("event-1"), true);
  assert.equal(handled.has("event-128"), true);
  handled.prune([{ key: "event-128", hasEventId: false }, { key: "event-127", hasEventId: true }], new Set());
  assert.equal(handled.has("event-128"), false);
  assert.equal(handled.has("event-127"), true);
  now = 30 * 60_000;
  assert.equal(handled.has("event-127"), false);
});

test("P1-08: avatar decoding accepts bounded raster data and trusted HTTPS only", async () => {
  const { isSafeAvatarUrl } = await importPluginFile("accounts-src/src/services/accounts.js");
  for (const url of ["https://static.kimi.com/a.png", "https://kimiusercontent.com/a.webp", "data:image/png;base64,iVBORw0KGgo="]) {
    assert.equal(isSafeAvatarUrl(url), true, url);
  }
  for (const url of ["javascript:alert(1)", "http://static.kimi.com/a.png", "https://kimi.com.example.test/x", "https://example.test/a.png",
    "https://example.test@kimi.com/x", "https://kimi.com:9999/x", "https://127.0.0.1/a.png", "https:\\kimi.com/x", "data:image/svg+xml;base64,AAAA",
    "data:image/png;anything,AAAA", "data:image/png;base64,", "data:image/png;base64," + "A".repeat(128 * 1024)]) {
    assert.equal(isSafeAvatarUrl(url), false, url.slice(0, 100));
  }
});

test("P2: both surfaces share one add-flow poll and release it with the last visible manager", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const fx = fixture(t, { slot: true });
  fx.setState({ ...state(), addFlow: { active: true } });
  const activation = await fx.activate();
  const settings = fx.settingsOpen();
  await turn();
  assert.equal(fx.trail("accounts.list").length, 1);
  assert.equal(fx.listeners.get("recovery")?.size, 1);
  assert.equal(fx.doc.listenerCount("visibilitychange"), 2);
  t.mock.timers.tick(2500);
  await turn();
  assert.equal(fx.trail("accounts.completeAdd").length, 1);
  fx.doc.visibilityState = "hidden";
  fx.doc.dispatchEvent(events("visibilitychange"));
  t.mock.timers.tick(5000);
  await turn();
  assert.equal(fx.trail("accounts.completeAdd").length, 1);
  settings();
  fx.doc.visibilityState = "visible";
  fx.doc.dispatchEvent(events("visibilitychange"));
  await turn();
  t.mock.timers.tick(2500);
  await turn();
  assert.equal(fx.trail("accounts.completeAdd").length, 2);
  activation();
  t.mock.timers.tick(5000);
  await turn();
  assert.equal(fx.trail("accounts.completeAdd").length, 2);
  assert.equal(fx.doc.listenerCount("visibilitychange"), 0);
  assert.equal(fx.listeners.get("recovery")?.size, 0);
  assert.equal(fx.listeners.get("accounts")?.size, 0);
  assert.equal(fx.doc.head.querySelectorAll("[data-ekdp-acc-style]").length, 0);
});


test("P1-05: closing after a switch without auto-continue preserves the manual task link", async t => {
  const fx = fixture(t, { recovery: waiting, prefs: { autoContinueAfterSwitch: false } });
  await fx.activate();
  await until(() => fx.relay(), "relay card available");
  click(fx.relay(), "确认切号");
  await until(() => text(fx.relay()).includes("可打开原会话手动继续"), "manual continuation result");
  click(fx.relay(), "关闭");
  assert.equal(fx.relay(), null);
  assert.equal((await fx.manual()).opened, true);
  click(fx.relay(), "打开会话 · 原任务");
  await until(() => fx.openSessions.length === 1, "manual result restores the source link");
  assert.deepEqual(fx.openSessions, ["original"]);
  assert.equal(fx.trail("sessions.continue").length, 0);
});

test("P1-03: an unsuccessful preference read cannot overwrite saved settings, and rejected writes recover before merging", async () => {
  const { createRelayPreferences } = await importPluginFile("accounts-src/src/state/preferences.js");
  let stored = { enabled: true, autoContinueAfterSwitch: false };
  let reads = 0;
  let writes = 0;
  const prefs = createRelayPreferences({
    async get() {
      if (++reads === 1) throw new Error("read unavailable");
      return stored;
    },
    async set(_key: string, value: typeof stored) {
      stored = value;
      if (++writes === 1) throw new Error("acknowledgement lost");
    },
  }, () => {});
  await assert.rejects(prefs.savePref("enabled", false), /read unavailable/);
  assert.equal(writes, 0);
  await assert.rejects(prefs.savePref("enabled", false), /acknowledgement lost/);
  await prefs.savePref("autoContinueAfterSwitch", true);
  assert.deepEqual(stored, { enabled: false, autoContinueAfterSwitch: true });
  assert.equal(reads, 3);
  prefs.dispose();
});

test("P1-04 / P2: uninstall before deferred mounts and reads settle leaves no UI, style or listeners", async t => {
  const fx = fixture(t, { floating: "async", slot: true });
  const deferredList = deferred();
  fx.requestHandlers.set("accounts.list", () => deferredList.promise);
  const cleanup = await fx.activate();
  const settings = fx.settingsOpen();
  fx.openSwitch("target");
  await until(() => fx.trail("accounts.list").length === 1, "shared account read starts");
  assert.equal(fx.mounts.length, 1);
  settings();
  cleanup();
  fx.mounts[0]?.attach();
  deferredList.resolve(state());
  await turn();
  assert.equal(fx.quick(), null);
  assert.equal(fx.slot.querySelector("[data-ekdp-accounts-view]"), null);
  assert.equal(fx.doc.head.querySelectorAll("[data-ekdp-acc-style]").length, 0);
  assert.equal(fx.listeners.get("accounts")?.size, 0);
  assert.equal(fx.trail("accounts.list")[0]?.signal?.aborted, true);
  assert.equal(fx.trail("accounts.switchPreflight").length, 0);
});

test("4N review regressions: collapsed retry relay clears once session leaves waiting and quick-switch preserves switch_failed error", async t => {
  const s1Waiting = { entries: [{ id: "session:s1", sessionId: "s1", turnId: "t1", contextRevision: "r1", title: "旧会话", status: "WAITING" }] };
  const s2Waiting = { entries: [{ id: "session:s2", sessionId: "s2", turnId: "t1", contextRevision: "r1", title: "新会话", status: "WAITING" }] };
  let recoveryPayload = s1Waiting;
  const fx = fixture(t, { recovery: s1Waiting });
  fx.requestHandlers.set("recovery.get", () => recoveryPayload);
  fx.requestHandlers.set("sessions.list", () => ({ items: [{ id: "s1", title: "旧会话" }, { id: "s2", title: "新会话" }] }));
  fx.requestHandlers.set("sessions.continue", () => {
    throw new Error("暂无法续跑");
  });
  await fx.activate();
  await until(() => fx.relay() !== null, "s1 relay card opens");
  click(fx.relay(), "确认切号并续跑");
  await until(() => text(fx.relay()).includes("重试续跑"), "s1 enters retry state");
  click(fx.relay(), "关闭");
  await until(() => fx.relay() === null, "s1 collapses");
  recoveryPayload = s2Waiting;
  fx.setState(state("source"));
  fx.emit("recovery", { type: "recovery.rate_limited", sessionId: "s2" });
  await until(() => fx.relay() !== null && text(fx.relay()).includes("新会话"), "stale collapsed retry card must clear and allow s2");

  fx.openSwitch("source");
  await until(() => fx.quick() !== null && !text(fx.quick()).includes("加载中"), "quick switch picker loads");
  fx.emit("accounts", { type: "account.switch_failed", error: "后台切号失败原因XYZ" });
  await turn();
  await turn();
  assert.match(text(fx.quick()), /后台切号失败原因XYZ/);
});

test("Step 3 relay card: busy preflight offers primary queue + confirm-bound secondary force switch, handles CONFIRMATION_STALE, and continues single turn only", async t => {
  const multiWaiting = {
    entries: [
      { id: "session:original", sessionId: "original", turnId: "turn-1", contextRevision: "revision-1", title: "原任务", status: "WAITING" },
      { id: "session:other-old", sessionId: "other-old", turnId: "turn-old", contextRevision: "rev-old", title: "历史任务", status: "WAITING" },
      { id: "session:probe-only", sessionId: "probe-only", turnId: "turn-probe", contextRevision: "rev-probe", title: "探针", status: "WAITING", attribution: { failureClass: "keepalive_probe", providerType: "subscription" } },
    ],
  };
  const fx = fixture(t, { recovery: multiWaiting });
  const richState = (current = "source") => {
    const s = state(current);
    return {
      ...s,
      bindingEpoch: 7,
      currentProfile: s.currentProfile ? { ...s.currentProfile, workspaceId: current === "source" ? "ws-source" : "ws-target" } : undefined,
      accounts: s.accounts.map(acc => ({
        ...acc,
        workspaceId: acc.id === "source" ? "ws-source" : "ws-target",
        quota: {
          ...acc.quota,
          sevenDayApplicability: "not_applicable",
          limitMonthTotal: { status: "known", usedPercent: 35 },
          wallet: { present: true, status: "disabled" },
        },
      })),
    } as unknown as ReturnType<typeof state>;
  };
  fx.setState(richState("source"));

  let switchCalls = 0;
  let preflightEpoch = 7;
  fx.requestHandlers.set("accounts.switchPreflight", ({ id }) => ({
    target: { id, userId: "u-target", workspaceId: "ws-target", label: "接力账号" },
    sourcePrincipal: { userId: "u-source", workspaceId: "ws-source", bindingEpoch: preflightEpoch },
    bindingEpoch: preflightEpoch,
    vaultUnlocked: true,
    canSwitch: false,
    canForceSwitch: true,
    busySessions: [{ id: "busy-1", title: "并行后台任务", reason: "有待审批操作" }],
    impactItems: [{ id: "busy-1", title: "并行后台任务", reason: "有待审批操作" }],
  }));
  fx.requestHandlers.set("accounts.switch", params => {
    switchCalls += 1;
    if (switchCalls === 1) {
      preflightEpoch = 8;
      fx.setState({ ...richState("source"), bindingEpoch: preflightEpoch } as ReturnType<typeof state>);
      throw Object.assign(new Error("会话或绑定周期已变更"), { code: "CONFIRMATION_STALE", status: 409 });
    }
    fx.setState(richState("target"));
    return {
      switched: true,
      bindingEpoch: 8,
      continued: true,
      account: { id: String(params.id), userId: "u-target", label: "接力账号", current: true },
    };
  });

  await fx.activate();
  await until(() => fx.relay() !== null, "relay card opens for focused session");
  assert.doesNotMatch(text(fx.relay()), /每周/);
  assert.match(text(fx.relay()), /5 小时剩余 80% · 月额度剩余 65%/);

  // Click initial confirm -> hits busy preflight -> presents primary waitUntilIdle + secondary force switch.
  click(fx.relay(), "确认切号并续跑");
  await until(() => button(fx.relay(), "排队等待空闲后切号") && button(fx.relay(), "仍然立即切换"), "busy options rendered");

  // Secondary button requires explicit second confirmation before invoking accounts.switch.
  click(fx.relay(), "仍然立即切换");
  await until(() => button(fx.relay(), "确认仍然立即切换"), "second confirmation prompt rendered");
  assert.match(text(fx.relay()), /二次确认：仍然立即切换/);
  assert.match(text(fx.relay()), /进行中的流式请求不保证不受影响/);
  assert.equal(fx.trail("accounts.switch").length, 0);

  // Confirming triggers CONFIRMATION_STALE (409); card refreshes preflight instead of silently retrying.
  click(fx.relay(), "确认仍然立即切换");
  await until(() => text(fx.relay()).includes("确认信息已过期"), "CONFIRMATION_STALE surfaces fresh confirmation");
  assert.equal(fx.trail("accounts.switch").length, 1);
  assert.equal(button(fx.relay(), "确认仍然立即切换"), undefined, "stale second confirmation must reset");
  assert.ok(button(fx.relay(), "排队等待空闲后切号"));
  assert.ok(button(fx.relay(), "仍然立即切换"));

  // Fresh user confirmation succeeds with full bound payload at new epoch 8 and does NOT double-continue when L2 continued=true.
  click(fx.relay(), "仍然立即切换");
  await until(() => button(fx.relay(), "确认仍然立即切换"), "fresh second confirmation");
  click(fx.relay(), "确认仍然立即切换");
  await until(() => text(fx.relay()).includes("续跑请求已送达原会话"), "switch and guarded single-turn continue completed");
  assert.equal(fx.trail("accounts.switch").length, 2);
  assert.deepEqual(fx.trail("accounts.switch")[1]?.params, {
    id: "target",
    force: true,
    confirmForce: true,
    expectedSourceUserId: "u-source",
    expectedSourceWorkspaceId: "ws-source",
    expectedTargetId: "target",
    expectedTargetUserId: "u-target",
    expectedTargetWorkspaceId: "ws-target",
    expectedSessionId: "original",
    expectedContextRevision: "revision-1",
    expectedTurnId: "turn-1",
    expectedBindingEpoch: 8,
    continueTurnId: "turn-1",
    activeModel: "managed:kimi-code/k2.8",
  });
  // Core already returned continued: true, and other sessions (other-old, probe-only) are never continued.
  assert.equal(fx.trail("sessions.continue").length, 0);
});


test("a known binding epoch must not disappear between relay suggestion and confirmation", async t => {
  const fx = fixture(t, { recovery: waiting });
  fx.setState(Object.assign(state(), { bindingEpoch: 7 }));
  await fx.activate();
  await until(() => fx.relay(), "relay card");
  fx.setState(state());
  click(fx.relay(), "确认切号并续跑");
  await until(() => text(fx.relay()).includes("无法核实账号绑定周期"), "missing epoch warning");
  assert.equal(fx.trail("accounts.switch").length, 0);
  assert.equal(fx.trail("sessions.continue").length, 0);
});

for (const [name, receipt, expected] of [
  ["missing", {}, "未确认"],
  ["advanced", { continueResult: { alreadyAdvanced: true, continued: false } }, "原会话已推进"],
  ["conflicting IDs", { continueResult: { turnId: "x", turn_id: "y" } }, "未确认"],
  ["foreign session", { continueResult: { session_id: "elsewhere", turn_id: "next" } }, "未确认"],
] as const) {
  test(`a bound switch never replays continuation (${name} receipt)`, async t => {
    const fx = fixture(t, { recovery: waiting });
    fx.requestHandlers.set("accounts.switchPreflight", ({ id }) => ({ ...preflight(String(id)), bindingEpoch: 7 }));
    fx.requestHandlers.set("accounts.switch", () => {
      fx.setState(state("target"));
      return { switched: true, account: state("target").currentProfile, bindingEpoch: 8, ...receipt };
    });
    await fx.activate();
    await until(() => fx.relay(), "relay card");
    click(fx.relay(), "确认切号并续跑");
    await until(() => fx.trail("accounts.switch").length === 1, "switch submitted");
    await turn();
    assert.equal(fx.trail("accounts.switch")[0]?.params.continueTurnId, "turn-1");
    assert.equal(fx.trail("sessions.continue").length, 0);
    assert.ok(text(fx.relay()).includes(expected), text(fx.relay()));
    assert.doesNotMatch(text(fx.relay()), /已送达原会话/);
  });
}

test("an unconfirmed inline continuation never triggers a second automatic request", async t => {
  const fx = fixture(t, { recovery: waiting });
  fx.requestHandlers.set("accounts.switch", () => {
    fx.setState(state("target"));
    return { switched: true, account: state("target").currentProfile, continued: true, continueResult: { deliveryUnknown: true } };
  });
  await fx.activate();
  await until(() => fx.relay(), "relay card");
  click(fx.relay(), "确认切号并续跑");
  await until(() => text(fx.relay()).includes("未确认"), "unconfirmed receipt");
  assert.equal(fx.trail("sessions.continue").length, 0);
  assert.equal(fx.trail("accounts.switch").length, 1);
  assert.doesNotMatch(text(fx.relay()), /已送达原会话/);
});

test("account readers share a bounded retry after failed quota refresh and stop when hidden", async t => {
  const fx = fixture(t, { slot: true });
  let time = 1_800_000_000_000;
  t.mock.method(Date, "now", () => time);
  const stale = state();
  stale.accounts[0]!.quota.checkedAt = new Date(time - 65_000).toISOString();
  fx.setState(stale);
  fx.requestHandlers.set("accounts.refreshQuotas", () => { throw new Error("offline"); });
  await fx.activate();
  fx.settingsOpen();
  await until(() => text(fx.slot).includes("主账号") && text(fx.settings).includes("主账号"), "both account readers");
  const attempts = () => fx.trail("accounts.refreshQuotas").length;
  assert.equal(attempts(), 1);
  fx.emit("accounts", { type: "account.changed" });
  await turn();
  assert.equal(attempts(), 1);
  time += 61_000;
  fx.doc.visibilityState = "hidden";
  fx.doc.dispatchEvent(events("visibilitychange"));
  fx.emit("accounts", { type: "account.changed" });
  await turn();
  assert.equal(attempts(), 1);
  fx.doc.visibilityState = "visible";
  fx.doc.dispatchEvent(events("visibilitychange"));
  await turn();
  assert.equal(attempts(), 2);
});


test("one-click account switching needs an explicit idle preflight and unchanged identities", async () => {
  const { evaluateDirectSwitch } = await importPluginFile("accounts-src/src/services/accounts.js");
  const sourcePrincipal = { userId: "source", workspaceId: "w1", bindingEpoch: 3 };
  const target = { id: "b", userId: "other", workspaceId: "w2" };
  const snapshot = { sourcePrincipal, bindingEpoch: 3, vaultUnlocked: true, accounts: [target] };
  const pre = { ...snapshot, target, canSwitch: true, canSwitchDirectly: true, busySessions: [], impactItems: [] };
  const check = (change: object, latest: object = {}) => evaluateDirectSwitch({ ...pre, ...change }, snapshot, { ...snapshot, ...latest }, "b");
  assert.deepEqual(check({}), { expectedSourceUserId: "source", expectedSourceWorkspaceId: "w1", expectedTargetId: "b", expectedTargetUserId: "other", expectedTargetWorkspaceId: "w2", expectedBindingEpoch: 3 });
  for (const change of [{ canSwitchDirectly: undefined }, { canSwitch: false }, { busySessions: [{}] }, { impactItems: [{}] }, { cliRunning: true }, { modelMayDiffer: true }, { target: { ...target, userId: "new" } }]) assert.equal(check(change), null);
  for (const change of [{ bindingEpoch: 4 }, { vaultUnlocked: false }, { pendingSwitch: {} }, { sourcePrincipal: { ...sourcePrincipal, workspaceId: "changed" } }]) assert.equal(check({}, change), null);
});

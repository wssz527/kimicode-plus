import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { installMiniDomHarness, makeMiniNode } from "./helpers/monitor-dom.js";
import { monitorPluginCtx, stubRive, stubRiveLifecycle } from "./helpers/monitor-runtime.js";

const runtime = globalThis as unknown as Record<string, any>;
const dataUrl = (path: string) => `data:text/javascript;base64,${readFileSync(path).toString("base64")}`;
const renderer = dataUrl("../plugins/monitor/renderer.js");
const settings = dataUrl("../plugins/monitor/settings.js");
const { startDatasource, bucketsFromHistory } = await import(dataUrl("../plugins/monitor-src/src/datasource.js"));
const tick = () => new Promise((resolve) => setTimeout(resolve, 15));
const observedAt = "2026-12-08T15:59:00Z";
const layoutKey = "kimi-statusbar.config";

function fixture() {
  const listeners = new Map<string, Set<(event: any) => void>>();
  const save = Object.getOwnPropertyDescriptors(globalThis);
  runtime.addEventListener = (type: string, callback: (event: any) => void) => {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type)!.add(callback);
  };
  runtime.removeEventListener = (type: string, callback: (event: any) => void) => listeners.get(type)?.delete(callback);
  runtime.dispatchEvent = (event: any) => {
    for (const callback of listeners.get(event.type) || []) callback(event);
    return true;
  };
  runtime.CustomEvent = class {
    constructor(public type: string, public init?: { detail: unknown }) {}
    get detail() { return this.init?.detail; }
  };
  const dom = installMiniDomHarness(runtime);
  const rive = stubRive(runtime);
  const dispose: Array<() => void> = [];
  const store = new Map<string, unknown>();
  return {
    dispose, store,
    fire: (type: string, detail?: unknown) => runtime.dispatchEvent(new runtime.CustomEvent(type, { detail })),
    find: (selector: string) => runtime.document.querySelector(selector),
    close() {
      for (const release of dispose.reverse()) release();
      rive.restore();
      dom.restore();
      for (const key of ["addEventListener", "removeEventListener", "dispatchEvent", "CustomEvent", "chrome", "localStorage", "__kcm", "rive"]) {
        if (save[key]) Object.defineProperty(globalThis, key, save[key]);
        else delete runtime[key];
      }
    }
  };
}

test("local hourly buckets and offset-bearing history align across midnight", () => {
  const midnight = new Date(2026, 11, 9, 0, 0).toISOString();
  const offsetOne = new Date(+new Date(2026, 11, 9, 1) + 3_600_000).toISOString().replace("Z", "+01:00");
  const result = bucketsFromHistory({ unit: "hour", points: [
    { bucket: "2026-12-08T23:00", totals: { inputOther: 11 } },
    { bucket: "2026-12-09T00:00", totals: { inputOther: 13 } },
    { bucket: midnight, totals: { inputOther: 17 } },
    { bucket: offsetOne, totals: { inputOther: 19 } },
    { bucket: "2026-02-30T00:00", totals: { inputOther: 100 } }
  ] });
  assert.equal(result.hourly["2026-12-08T23"].input, 11);
  assert.equal(result.hourly["2026-12-09T00"].input, 30);
  assert.equal(result.hourly["2026-12-09T01"].input, 19);
  assert.equal(result.daily["2026-12-09"].input, 49);
  assert.equal(result.daily["2026-12-08"].input, 11);
  assert.equal(Object.keys(result.daily).length, 2);
});

test("background activity stays in its own session and an account switch drops bridge snapshots", async () => {
  const f = fixture();
  let account = "old";
  let focused = "shared";
  let activity = (_payload: any) => {};
  const ctx = monitorPluginCtx(runtime, f.store, f.dispose, {
    activeSessionId: () => focused,
    coreRequest: async (action, params) => {
      if (action !== "cache.turns") return null;
      if (params.id !== "shared") return [];
      return [{ stepId: "same-step", inputOther: account === "old" ? 10 : 7 }];
    }
  });
  try {
    const mod = await import(`${renderer}#account-focus`);
    await mod.activate({ ...ctx, events: { on: (_scope: string, callback: typeof activity) => {
      activity = callback;
      return { dispose() {} };
    } } });
    await tick();
    assert.equal(f.find("#ksb-input-tokens")?.textContent, "10");
    activity({ type: "turn.started", session_id: "background" });
    activity({ type: "turn.step.completed", session_id: "background", payload: { stepId: "other", usage: { inputOther: 31 } } });
    activity({ type: "turn.ended", session_id: "background" });
    await tick();
    assert.equal(f.find("#ksb-input-tokens")?.textContent, "10");
    assert.equal(f.find(".ekdp-monitor-overview"), null);
    f.fire("ekd:active-session", focused = "background");
    await tick();
    assert.equal(f.find("#ksb-input-tokens")?.textContent, "31");
    f.fire("ekd:active-session", focused = "shared");
    await tick();
    assert.equal(f.find("#ksb-input-tokens")?.textContent, "10", "same-account restoration does not double-count steps");
    account = "new";
    f.fire("ekd:account-switched", { accountId: account });
    await tick();
    assert.equal(f.find("#ksb-input-tokens")?.textContent, "7", "the same session and step ID from the new account can be counted");
    f.fire("ekd:active-session", focused = "background");
    await tick();
    assert.equal(f.find("#ksb-input-tokens")?.textContent, "0", "the old account's inactive session snapshot cannot be restored");
  } finally {
    f.close();
  }
});

test("quota error keeps the last row and observation date, then an authoritative empty response clears rows and wallet", async () => {
  const f = fixture();
  let outcome = "ok";
  let quota = "AVAILABLE";
  f.store.set(layoutKey, {
    version: 3,
    modules: { header: { show: "full" }, pet: { stat: "balance" } },
    orderFull: ["header", "external", "output", "cache", "input", "speed"],
    orderHidden: ["duration", "agents", "usageChart"]
  });
  const ctx = monitorPluginCtx(runtime, f.store, f.dispose, {
    coreRequest: async (action) => {
      if (action === "cache.summary") return { generatedAt: observedAt, quota: { state: quota } };
      if (action === "cache.history") return { points: [] };
      if (action !== "quota.balances") return null;
      if (outcome === "error") return { cards: [], readError: "供应商列表暂不可用" };
      if (outcome === "empty") return { cards: [], kimiCode: { status: "not_configured" } };
      return {
        refreshedAt: observedAt,
        cards: [{ providerId: "last", providerName: "Last provider", status: "ok", observedAt,
          records: [{ kind: "api_balance", unit: "CNY", remaining: 12 }] }],
        kimiCode: { status: "ok", observedAt, wallet: { balanceCents: 2100 } }
      };
    }
  });
  try {
    await (await import(`${renderer}#quota-states`)).activate(ctx);
    await tick();
    const external = () => f.find("#ksb-external-list").innerHTML;
    assert.equal(f.find(".ekdp-monitor-overview"), null);
    assert.match(external(), /Last provider/);
    assert.equal(f.find("#ksb-pet-total-text").textContent, "¥21.00");
    assert.equal(f.find("#ksb-pet-status-text").textContent, "空闲");
    outcome = "error";
    quota = "EXHAUSTED";
    f.fire("ekd:official-config-changed");
    f.find(".ksb-title").dispatchClick();
    await tick();
    assert.match(external(), /Last provider/);
    assert.equal(f.find("#ksb-pet-status-text").textContent, "额度耗尽");
    assert.equal(f.find("#ksb-pet-status").dataset.status, "exhausted");
    outcome = "empty";
    quota = "UNKNOWN";
    f.find(".ksb-title").dispatchClick();
    await tick();
    assert.doesNotMatch(external(), /Last provider/);
    assert.equal(f.find("#ksb-pet-total-text").textContent, "余额 --");
    assert.equal(f.find("#ksb-pet-status-text").textContent, "额度未知");
    assert.equal(f.find("#ksb-pet-status").dataset.status, "unknown");
  } finally {
    f.close();
  }
});

test("hidden suspension cancels period and post-turn refreshes and resumes one batch", async () => {
  const originalSet = globalThis.setTimeout;
  const originalClear = globalThis.clearTimeout;
  const timers = new Map<number, number>();
  const calls: Array<{ action: string; signal: AbortSignal }> = [];
  let nextTimer = 0;
  runtime.setTimeout = (_fn: unknown, delay: number) => { timers.set(++nextTimer, delay); return nextTimer; };
  runtime.clearTimeout = (timer: number) => timers.delete(timer);
  let activity = (_payload: any) => {};
  const ds = startDatasource({
    log() {},
    core: { request: async (action: string, _params: unknown, options: { signal: AbortSignal }) => {
      calls.push({ action, signal: options.signal });
      return action === "quota.balances" ? { cards: [] } : null;
    } },
    events: { on: (_scope: string, callback: typeof activity) => { activity = callback; return { dispose() {} }; } }
  }, () => {}, () => "focused", () => true);
  try {
    ds.watchActivity();
    await ds.start();
    assert.ok([...timers.values()].includes(60_000));
    activity({ type: "turn.ended", session_id: "focused" });
    assert.ok([...timers.values()].includes(600));
    assert.ok([...timers.values()].includes(5_600));
    const pending = calls.slice(-4);
    ds.setPaused(true);
    await Promise.resolve();
    assert.ok(pending.every(({ signal }) => signal.aborted));
    assert.ok(![...timers.values()].some((delay) => [600, 5_600, 60_000].includes(delay)));
    const before = calls.length;
    activity({ type: "turn.ended", session_id: "focused" });
    await ds.refresh();
    assert.equal(calls.length, before);
    ds.setPaused(false);
    ds.setPaused(false);
    await ds.refresh();
    assert.equal(calls.slice(before).filter(({ action }) => action === "cache.summary").length, 1);
    assert.equal(calls.slice(before).filter(({ action }) => action === "quota.balances").length, 1);
  } finally {
    ds.dispose();
    globalThis.setTimeout = originalSet;
    globalThis.clearTimeout = originalClear;
  }
});

test("activation preserves host globals and legacy clear only deletes Monitor keys", async () => {
  const f = fixture();
  const native = { getItem: () => null, clear: () => assert.fail("host clear was called") };
  const chrome = { runtime: { marker: true } };
  const define = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
  try {
    define("localStorage", native);
    define("chrome", chrome);
    define("__kcm", { host: true });
    const snapshot = () => Object.fromEntries(["localStorage", "chrome", "rive", "__kcm", "__kcmDebug"].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
    const before = snapshot();
    await (await import(`${renderer}#existing-host`)).activate(monitorPluginCtx(runtime, f.store, f.dispose));
    assert.deepEqual(snapshot(), before);
    f.dispose.pop()!();
    assert.deepEqual(snapshot(), before);

    delete runtime.chrome;
    const legacy = snapshot();
    f.store.set("kcm.daily.v2", "{}");
    f.store.set("kimi-statusbar.mini", "1");
    await (await import(`${renderer}#legacy-clear`)).activate(monitorPluginCtx(runtime, f.store, f.dispose));
    f.store.set("host.preserved", "unrelated");
    runtime.localStorage.clear();
    await tick();
    assert.ok(!f.store.has("kcm.daily.v2"));
    assert.ok(!f.store.has("kimi-statusbar.mini"));
    assert.equal(f.store.get("host.preserved"), "unrelated");
    f.dispose.pop()!();
    assert.deepEqual(snapshot(), legacy);
  } finally {
    f.close();
  }
});

test("identical refreshes skip chart and balance updates, and hourly-only updates stay hourly-only", async () => {
  const messages: any[] = [];
  let amount = 3;
  const ds = startDatasource({ log() {}, core: { request: async (action: string, params: any) => {
    if (action === "quota.balances") return { cards: [] };
    if (action === "cache.history") return params.range === "24h"
      ? { unit: "hour", points: [{ bucket: "2000-01-01T23:00", totals: { output: amount } }] }
      : { unit: "day", points: [{ bucket: "2000-01-01", totals: { output: 9 } }] };
    return null;
  } } }, (msg: any) => messages.push(msg), () => "panel");
  try {
    await ds.start();
    messages.length = 0;
    await ds.refresh();
    assert.ok(!messages.some(({ type }) => ["usageDaily", "external", "quota", "status"].includes(type)));
    messages.length = 0;
    amount = 5;
    await ds.refresh();
    const changes = messages.filter(({ type }) => type === "usageDaily");
    assert.equal(changes.length, 1);
    assert.equal(changes[0].daily, undefined);
    assert.equal(changes[0].hourly["2000-01-01T23"].output, 5);
  } finally {
    ds.dispose();
  }
});

test("settings reads the latest layout, retries a CAS conflict and follows sidebar writes", async () => {
  const f = fixture();
  const element = makeMiniNode();
  let value: any = { modules: { usageChart: { chartRange: "week" }, pet: { sidebarTidy: false } }, orderFull: ["input"] };
  let races = 0;
  const ctx = { storage: {
    get: async (key: string) => key === layoutKey ? structuredClone(value) : undefined,
    set: async () => assert.fail("CAS is available"),
    compareAndSet: async (_key: string, expected: any, next: any) => {
      if (races++ === 0) value.modules.external = { hiddenAccounts: ["secret-account"] };
      if (JSON.stringify(expected) !== JSON.stringify(value)) return { swapped: false, found: true, current: structuredClone(value) };
      value = next;
      return { swapped: true, found: true };
    }
  } };
  try {
    f.dispose.push((await import(settings)).renderSettings(ctx, element));
    await tick();
    value.orderFull = ["output", "input"];
    const month = element.querySelector(".ekdp-mon-seg")!.children.at(-1)!;
    month.dispatchClick();
    await tick();
    assert.equal(races, 2);
    assert.deepEqual(value.orderFull, ["output", "input"]);
    assert.deepEqual(value.modules.external.hiddenAccounts, ["secret-account"]);
    assert.equal(value.modules.usageChart.chartRange, "month");
    assert.equal(month.getAttribute("aria-pressed"), "true");
    value.modules.usageChart.chartRange = "day";
    f.fire("ekdp-monitor-storage-changed", { key: layoutKey, value });
    assert.equal(month.getAttribute("aria-pressed"), "false");
    assert.equal(element.querySelector(".ekdp-mon-seg")!.children[0].getAttribute("aria-pressed"), "true");
  } finally {
    f.close();
  }
});

function withEnhancedDom(f: ReturnType<typeof fixture>) {
  const docListeners = new Map<string, Set<(event: any) => void>>();
  const origAdd = runtime.document.addEventListener.bind(runtime.document);
  const origRemove = runtime.document.removeEventListener.bind(runtime.document);
  runtime.document.addEventListener = (type: string, fn: (event: any) => void) => {
    origAdd(type, fn);
    if (!docListeners.has(type)) docListeners.set(type, new Set());
    docListeners.get(type)!.add(fn);
  };
  runtime.document.removeEventListener = (type: string, fn: (event: any) => void) => {
    origRemove(type, fn);
    docListeners.get(type)?.delete(fn);
  };

  let activeFocus: any = null;
  const matchesSimple = (el: any, part: string): boolean => {
    if (!el || typeof el !== "object") return false;
    if (part === "*") return true;
    const tagMatch = /^([a-zA-Z0-9-]+)/.exec(part);
    if (tagMatch && el.tag !== tagMatch[1].toLowerCase()) return false;
    const idMatch = /#([A-Za-z0-9_-]+)/.exec(part);
    if (idMatch && el.id !== idMatch[1]) return false;
    for (const cls of part.matchAll(/\.([A-Za-z0-9_-]+)/g)) {
      if (!el.classList?.contains(cls[1])) return false;
    }
    for (const attr of part.matchAll(/\[([^\]=]+)(?:="([^"]*)")?\]/g)) {
      const name = attr[1];
      let has = name in (el.attrs || {});
      let val = el.attrs?.[name];
      if (!has && name.startsWith("data-")) {
        const camel = name.slice(5).replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
        if (el.dataset && camel in el.dataset) {
          has = true;
          val = el.dataset[camel];
        }
      }
      if (!has) return false;
      if (attr[2] !== undefined && val !== attr[2]) return false;
    }
    return true;
  };
  const matchesSelector = (el: any, selector: string): boolean => selector.split(",").map((s) => s.trim()).filter(Boolean).some((chain) => {
    const tokens = chain.replace(/\s*>\s*/g, " > ").split(/\s+/).filter(Boolean);
    const walk = (node: any, idx: number): boolean => {
      if (!node || !matchesSimple(node, tokens[idx])) return false;
      if (idx === 0) return true;
      if (tokens[idx - 1] === ">") return walk(node.parent, idx - 2);
      for (let cur = node.parent; cur; cur = cur.parent) {
        if (walk(cur, idx - 1)) return true;
      }
      return false;
    };
    return walk(el, tokens.length - 1);
  });
  const queryAll = (root: any, selector: string): any[] => {
    const out: any[] = [];
    const visit = (cur: any) => {
      for (const child of cur?.children || []) {
        if (matchesSelector(child, selector)) out.push(child);
        visit(child);
      }
    };
    visit(root);
    return out;
  };
  const patchTree = (node: any) => {
    if (!node || typeof node !== "object") return node;
    if (!node.__patched) {
      node.__patched = true;
      node.matches = (sel: string) => matchesSelector(node, sel);
      node.focus = () => { activeFocus = node; };
      node.querySelectorAll = (sel: string) => queryAll(node, sel).map(patchTree);
      node.querySelector = (sel: string) => queryAll(node, sel).map(patchTree)[0] ?? null;
      const origInnerDesc = Object.getOwnPropertyDescriptor(node, "innerHTML");
      if (origInnerDesc?.set && origInnerDesc?.get) {
        Object.defineProperty(node, "innerHTML", {
          configurable: true,
          get: () => origInnerDesc.get!.call(node),
          set: (val: string) => {
            origInnerDesc.set!.call(node, val);
            for (const child of queryAll(node, "*")) patchTree(child);
          }
        });
      }
      const origAppend = node.append?.bind(node);
      if (origAppend) {
        node.append = (...nodes: any[]) => {
          origAppend(...nodes);
          for (const item of nodes) {
            patchTree(item);
            for (const child of queryAll(item, "*")) patchTree(child);
          }
        };
      }
    }
    for (const child of node.children || []) patchTree(child);
    return node;
  };

  const origCreate = runtime.document.createElement.bind(runtime.document);
  runtime.document.createElement = (tag: string) => patchTree(origCreate(tag));
  patchTree(runtime.document.__docRoot);
  patchTree(runtime.document.body);
  runtime.document.querySelectorAll = (sel: string) => {
    const found = [...queryAll(runtime.document.__docRoot, sel), ...queryAll(runtime.document.body, sel)];
    return found.map(patchTree);
  };
  runtime.document.querySelector = (sel: string) => runtime.document.querySelectorAll(sel)[0] ?? null;
  runtime.document.getElementById = (id: string) => runtime.document.querySelector(`#${id}`);

  const dispatchKey = (target: any, key: string, isTrusted = true) => {
    let stopped = false;
    const event = {
      key,
      isTrusted,
      target,
      defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { stopped = true; }
    };
    for (let cur = target; cur && !stopped; cur = cur.parent) {
      for (const fn of cur.listeners?.get("keydown") || []) {
        fn(event);
        if (stopped) break;
      }
    }
    if (!stopped) {
      for (const fn of [...(docListeners.get("keydown") || [])]) {
        fn(event);
        if (stopped) break;
      }
    }
    return event;
  };

  return {
    getFocused: () => activeFocus,
    setFocused: (node: any) => { activeFocus = node; },
    patchTree,
    dispatchKey
  };
}

test("P1-1: external accounts remain rendered across settings updates, edit mode, accountToggle and Escape", async () => {
  const f = fixture();
  const dom = withEnhancedDom(f);
  const ctx = monitorPluginCtx(runtime, f.store, f.dispose, {
    coreRequest: async (action) => {
      if (action === "cache.summary") return { generatedAt: observedAt, quota: { state: "AVAILABLE" } };
      if (action === "cache.history") return { points: [] };
      if (action === "quota.balances") {
        return {
          refreshedAt: observedAt,
          cards: [
            { providerId: "alpha", providerName: "Alpha Cloud", status: "ok", observedAt, records: [{ kind: "api_balance", unit: "CNY", remaining: 18 }] },
            { providerId: "beta", providerName: "Beta Studio", status: "ok", observedAt, records: [{ kind: "api_balance", unit: "USD", remaining: 9 }] }
          ]
        };
      }
      return null;
    }
  });
  try {
    await (await import(`${renderer}#p1-1-external`)).activate(ctx);
    await tick();
    const listHtml = () => f.find("#ksb-external-list")?.innerHTML || "";
    assert.match(listHtml(), /Alpha Cloud/);
    assert.match(listHtml(), /Beta Studio/);

    // 1. Settings update rebuilds widget structure without dropping external accounts
    const updated = structuredClone(f.store.get(layoutKey) as any);
    updated.modules.usageChart.chartRange = "month";
    f.fire("ekdp-monitor-storage-changed", { key: layoutKey, value: updated });
    await tick();
    assert.match(listHtml(), /Alpha Cloud/);
    assert.match(listHtml(), /Beta Studio/);

    // 2. Keyboard Enter enters edit mode and keeps external accounts visible
    const widget = f.find("#ksb-widget");
    dom.dispatchKey(widget, "Enter", true);
    await tick();
    assert.ok(widget.classList.contains("ksb-editing"));
    assert.match(listHtml(), /Alpha Cloud/);
    assert.match(listHtml(), /Beta Studio/);

    // 3. Clicking accountToggle hides one account while keeping the remaining visible account rendered
    const externalBadge = f.find('.ksb-module[data-module="external"] .ksb-module-badge');
    assert.ok(externalBadge);
    externalBadge.dispatchClick();
    await tick();
    const alphaToggle = f.find('#ksb-edit-menu button.ksb-menu-opt[data-kind="accountToggle"][data-value="alpha"]');
    assert.ok(alphaToggle);
    alphaToggle.dispatchClick();
    await tick();
    assert.doesNotMatch(listHtml(), /Alpha Cloud/);
    assert.match(listHtml(), /Beta Studio/);

    // 4. Escape exits edit mode and preserves the remaining visible external account
    dom.dispatchKey(f.find('.ksb-module[data-module="external"] .ksb-module-badge') || widget, "Escape", true);
    // First Escape closes the still-open accountToggle menu; second Escape exits edit mode
    if (widget.classList.contains("ksb-editing")) {
      dom.dispatchKey(widget, "Escape", true);
    }
    await tick();
    assert.ok(!widget.classList.contains("ksb-editing"));
    assert.doesNotMatch(listHtml(), /Alpha Cloud/);
    assert.match(listHtml(), /Beta Studio/);
  } finally {
    f.close();
  }
});

test("P1-2: focusing a session with a completed background turn stays idle past 1500ms", async () => {
  const f = fixture();
  let focused = "sA";
  let activity = (_payload: any) => {};
  const ctx = monitorPluginCtx(runtime, f.store, f.dispose, {
    activeSessionId: () => focused,
    coreRequest: async (action) => {
      if (action === "cache.summary") return { generatedAt: observedAt, quota: { state: "AVAILABLE" } };
      if (action === "cache.history") return { points: [] };
      if (action === "cache.turns") return [];
      return null;
    }
  });
  try {
    const mod = await import(`${renderer}#p1-2-bg-turn`);
    await mod.activate({
      ...ctx,
      events: {
        on: (_scope: string, callback: typeof activity) => {
          activity = callback;
          return { dispose() {} };
        }
      }
    });
    await tick();
    assert.equal(f.find(".ekdp-monitor-overview"), null);
    assert.equal(f.find("#ksb-pet-status-text")?.textContent, "空闲");

    // Background session sB completes a full turn while sA is focused
    activity({ type: "turn.started", session_id: "sB" });
    activity({ type: "turn.step.completed", session_id: "sB", payload: { stepId: "bg-1", usage: { inputOther: 42 } } });
    activity({ type: "turn.ended", session_id: "sB" });

    // Background session sC starts a turn and is still busy
    activity({ type: "turn.started", session_id: "sC" });
    activity({ type: "turn.step.completed", session_id: "sC", payload: { stepId: "bg-c1", usage: { inputOther: 19 } } });

    f.fire("ekd:active-session", focused = "sB");
    await new Promise((resolve) => setTimeout(resolve, 35));
    assert.equal(f.find("#ksb-input-tokens")?.textContent, "42");
    assert.equal(f.find("#ksb-pet-status-text")?.textContent, "空闲");
    assert.equal(f.find("#ksb-pet-status")?.dataset.status, "idle");

    // Past the 1500ms STATUS_MIN_DISPLAY_MS window, sB must remain idle (not flip to thinking)
    await new Promise((resolve) => setTimeout(resolve, 1650));
    assert.equal(f.find("#ksb-pet-status-text")?.textContent, "空闲");
    assert.equal(f.find("#ksb-pet-status")?.dataset.status, "idle");

    // Focusing an actively running background session sC shows thinking
    f.fire("ekd:active-session", focused = "sC");
    await new Promise((resolve) => setTimeout(resolve, 35));
    assert.equal(f.find("#ksb-input-tokens")?.textContent, "19");
    assert.equal(f.find("#ksb-pet-status-text")?.textContent, "思考中");
    assert.equal(f.find("#ksb-pet-status")?.dataset.status, "thinking");

    f.fire("ekd:active-session", focused = "sA");
    activity({ type: "turn.started", session_id: "sA" });
    await tick();
    f.fire("ekd:active-session", focused = "sB");
    activity({ type: "turn.ended", session_id: "sA" });
    f.fire("ekd:active-session", focused = "sA");
    await tick();
    assert.equal(f.find("#ksb-pet-status")?.dataset.status, "idle", "cached active turn finished while another session was focused");
    f.fire("ekd:active-session", focused = "sB");

    // Layer-1 regression: rapid live turn.started -> turn.ended within the 1500ms idle window
    // must clear pendingStatusTimer in setAgentStatus instead of flipping to thinking later
    f.fire("ekd:active-session", focused = "sA");
    await new Promise((resolve) => setTimeout(resolve, 35));
    assert.equal(f.find("#ksb-pet-status")?.dataset.status, "idle");
    activity({ type: "turn.started", session_id: "sA" });
    activity({ type: "turn.ended", session_id: "sA" });
    await new Promise((resolve) => setTimeout(resolve, 1650));
    assert.equal(f.find("#ksb-pet-status-text")?.textContent, "空闲");
    assert.equal(f.find("#ksb-pet-status")?.dataset.status, "idle");
  } finally {
    f.close();
  }
});

test("P1-3 & P2-2: bundled renderer CSS removes outer overview strip, keeps exhausted/unknown pet colors and no stray EOF", async () => {
  const bundleText = readFileSync("../plugins/monitor/renderer.js", "utf8");
  assert.doesNotMatch(bundleText, /ekdp-monitor-overview/);
  assert.doesNotMatch(bundleText, /(?:^|\n)EOF(?:\r?\n|$)/);
  assert.match(bundleText, /\.ksb-pet-status\[data-status="exhausted"\]/);
  assert.match(bundleText, /\.ksb-pet-status\[data-status="unknown"\]/);
});

test("P1-4: authoritative empty quota.balances and removed cache.summary windows clear 5h and month bars", async () => {
  const f = fixture();
  const futureReset = new Date(Date.now() + 3_600_000).toISOString();
  let phase: "balance-ok" | "balance-err" | "balance-empty" | "summary-both" | "summary-5h-only" = "balance-ok";
  f.store.set(layoutKey, {
    version: 6,
    modules: { header: { show: "full" } },
    orderFull: ["header", "external", "output", "cache", "input", "speed"],
    orderHidden: ["duration", "agents", "usageChart"]
  });
  const ctx = monitorPluginCtx(runtime, f.store, f.dispose, {
    coreRequest: async (action) => {
      if (action === "cache.history") return { points: [] };
      if (action === "cache.summary") {
        if (phase === "summary-both") {
          return {
            generatedAt: observedAt,
            quota: {
              state: "AVAILABLE",
              value: {
                quota: {
                  usages: {
                    limit_5h: { usedRatio: 0.6, resetAt: futureReset },
                    limit_month_total: { usedRatio: 0.3, resetAt: futureReset }
                  }
                }
              }
            }
          };
        }
        if (phase === "summary-5h-only") {
          return {
            generatedAt: observedAt,
            quota: {
              state: "AVAILABLE",
              value: {
                quota: {
                  usages: {
                    limit_5h: { usedRatio: 0.25, resetAt: futureReset }
                  }
                }
              }
            }
          };
        }
        return { generatedAt: observedAt, quota: { state: "AVAILABLE" } };
      }
      if (action !== "quota.balances") return null;
      if (phase === "balance-err") return { cards: [], readError: "额度查询超时" };
      if (phase === "balance-empty" || phase === "summary-both" || phase === "summary-5h-only") {
        return { cards: [], kimiCode: { status: "not_configured", windows: [], wallet: null } };
      }
      return {
        refreshedAt: observedAt,
        cards: [],
        kimiCode: {
          status: "ok",
          observedAt,
          windows: [
            { key: "limit_5h", usedRatio: 0.72, resetAt: futureReset },
            { key: "limit_month_total", usedRatio: 0.45, resetAt: futureReset }
          ],
          wallet: { balanceCents: 1500 }
        }
      };
    }
  });
  try {
    await (await import(`${renderer}#p1-4-clear-quota`)).activate(ctx);
    await tick();
    const clickRefresh = () => f.find(".ksb-title").dispatchClick();
    assert.equal(f.find("#ksb-5h-pct")?.textContent, "72%");
    assert.equal(f.find("#ksb-5h-fill")?.style.width, "72%");
    assert.equal(f.find("#ksb-month-pct")?.textContent, "45%");
    assert.equal(f.find("#ksb-month-fill")?.style.width, "45%");

    // Failed refresh must keep the previous 5h/month bars intact
    phase = "balance-err";
    clickRefresh();
    await tick();
    assert.equal(f.find("#ksb-5h-pct")?.textContent, "72%");
    assert.equal(f.find("#ksb-month-pct")?.textContent, "45%");

    // Authoritative not_configured / empty windows must clear 5h and month bars
    phase = "balance-empty";
    clickRefresh();
    await tick();
    assert.equal(f.find("#ksb-5h-pct")?.textContent, "--");
    assert.equal(f.find("#ksb-5h-fill")?.style.width, "0%");
    assert.equal(f.find("#ksb-month-pct")?.textContent, "--");
    assert.equal(f.find("#ksb-month-fill")?.style.width, "0%");

    // Authoritative cache.summary populates both windows, then drops limit_month_total
    phase = "summary-both";
    clickRefresh();
    await tick();
    assert.equal(f.find("#ksb-5h-pct")?.textContent, "60%");
    assert.equal(f.find("#ksb-month-pct")?.textContent, "30%");

    phase = "summary-5h-only";
    clickRefresh();
    await tick();
    assert.equal(f.find("#ksb-5h-pct")?.textContent, "25%");
    assert.equal(f.find("#ksb-month-pct")?.textContent, "--");
    assert.equal(f.find("#ksb-month-fill")?.style.width, "0%");
  } finally {
    f.close();
  }
});

test("P2-1: sidebar tidy delegates to the host shared bus and releases on toggle and dispose", async () => {
  const f = fixture();
  const service = Symbol.for("ekdp.sidebar-tidy.v1");
  const bus = runtime as unknown as Record<symbol, any>;
  const calls: Array<{ owner: string; value: boolean }> = [];
  const releases: Array<() => void> = [];
  bus[service] = {
    sync(owner: string, value: boolean) {
      calls.push({ owner, value });
      const release = () => releases.push(release);
      return release;
    },
  };
  f.store.set(layoutKey, { version: 3, modules: { pet: { sidebarTidy: true } } });
  const ctx = monitorPluginCtx(runtime, f.store, f.dispose);
  try {
    await (await import(`${renderer}#p2-1-tidy-service`)).activate(ctx);
    await tick();
    assert.deepEqual(calls, [{ owner: "monitor", value: true }], "activation claims tidy for the monitor owner");

    // 用户在模块菜单关掉改造：同步释放宿主侧的整理声明
    calls.length = 0;
    releases.length = 0;
    const updated = structuredClone(f.store.get(layoutKey) as any);
    updated.modules.pet.sidebarTidy = false;
    f.store.set(layoutKey, updated);
    f.fire("ekdp-monitor-storage-changed", { key: layoutKey, value: updated });
    await tick();
    assert.deepEqual(calls, [{ owner: "monitor", value: false }], "config change re-syncs the shared bus");
    assert.equal(releases.length, 1, "toggling off releases the previous claim");
  } finally {
    f.close();
    delete bus[service];
  }
  // 停用插件：宿主侧不得残留 monitor 的整理声明
  assert.equal(releases.length, 2, "dispose releases the final claim");
});

test("desktop defaults never enable sidebar tidy during the initial mount", async () => {
  const f = fixture();
  const warnings: string[] = [];
  const ctx = { ...monitorPluginCtx(runtime, f.store, f.dispose), log: (level: string, message: string) => {
    if (level === "warn" && /侧栏整理/.test(message)) warnings.push(message);
  } };
  try {
    await (await import(`${renderer}#default-tidy`)).activate(ctx);
    await tick();
    assert.deepEqual(warnings, []);
  } finally {
    f.close();
  }
});

test("P2-1: sidebar tidy warns once when the host bus is missing", async () => {
  const f = fixture();
  const service = Symbol.for("ekdp.sidebar-tidy.v1");
  const bus = runtime as unknown as Record<symbol, any>;
  f.store.set(layoutKey, { version: 3, modules: { pet: { sidebarTidy: true } } });
  const warnings: string[] = [];
  const ctx = { ...monitorPluginCtx(runtime, f.store, f.dispose), log: (level: string, message: string) => {
    if (level === "warn") warnings.push(message);
  } };
  try {
    assert.equal(bus[service], undefined, "no host bus is installed");
    await (await import(`${renderer}#p2-1-tidy-legacy-host`)).activate(ctx);
    await tick();
    assert.equal(warnings.length, 1, "missing bus warns exactly once while enabled");
    assert.match(warnings[0], /侧栏整理/);
    // 关掉后重新打开：服务仍缺失，但告警不重复
    const updated = structuredClone(f.store.get(layoutKey) as any);
    updated.modules.pet.sidebarTidy = false;
    f.fire("ekdp-monitor-storage-changed", { key: layoutKey, value: updated });
    await tick();
    updated.modules.pet.sidebarTidy = true;
    f.fire("ekdp-monitor-storage-changed", { key: layoutKey, value: updated });
    await tick();
    assert.equal(warnings.length, 1, "warn-once is not repeated for the same activation");
  } finally {
    f.close();
  }
});

test("P2-1: neither the bundle nor the source tree toggles the tidy class anymore", () => {
  // 类名与样式统一归宿主共享总线所有：Monitor 只声明所有权，不直接改 DOM
  const bundleText = readFileSync("../plugins/monitor/renderer.js", "utf8");
  assert.doesNotMatch(bundleText, /ksb-sidebar-tidy/);
  const tidySource = readFileSync("../plugins/monitor-src/src/ui/tidy.js", "utf8");
  assert.match(tidySource, /ekdp\.sidebar-tidy\.v1/);
  assert.match(tidySource, /service\.sync\("monitor"/);
  assert.doesNotMatch(tidySource, /documentElement/);
  assert.doesNotMatch(tidySource, /MutationObserver/);
  // 设置键继续由 Monitor 持有：菜单与设置页写入同一存储字段
  const settingsSource = readFileSync("../plugins/monitor-src/src/settings.js", "utf8");
  assert.match(settingsSource, /modules\.pet\.sidebarTidy/);
});

test("P2-2: keyboard edit mode enforces user gesture, provides menu ARIA and restores focus on Escape", async () => {
  const f = fixture();
  const dom = withEnhancedDom(f);
  const ctx = monitorPluginCtx(runtime, f.store, f.dispose);
  try {
    await (await import(`${renderer}#p2-2-a11y`)).activate(ctx);
    await tick();
    const widget = f.find("#ksb-widget");
    const menu = f.find("#ksb-edit-menu");
    assert.equal(menu.getAttribute("role"), "menu");
    assert.ok(menu.getAttribute("aria-label"));

    // Untrusted Enter must not enter edit mode
    dom.dispatchKey(widget, "Enter", false);
    assert.equal(widget.classList.contains("ksb-editing"), false);

    // Trusted Enter enters edit mode and focuses first module badge
    dom.dispatchKey(widget, "Enter", true);
    assert.equal(widget.classList.contains("ksb-editing"), true);
    const firstBadge = f.find(".ksb-module-badge");
    assert.equal(dom.getFocused(), firstBadge);

    // Opening a module menu updates menu aria-label, Escape closes menu back to badge
    firstBadge.dispatchClick();
    assert.equal(menu.hidden, false);
    assert.match(menu.getAttribute("aria-label") || "", /模块设置/);
    dom.dispatchKey(menu, "Escape", true);
    assert.equal(menu.hidden, true);
    assert.equal(dom.getFocused(), firstBadge);

    // Pressing Escape in edit mode exits and restores focus to #ksb-widget
    dom.dispatchKey(firstBadge, "Escape", true);
    assert.equal(widget.classList.contains("ksb-editing"), false);
    assert.equal(dom.getFocused(), widget);
  } finally {
    f.close();
  }
});

test("pet lifecycle: idle stays a static frame, status animations play, finite playback stops rendering", async () => {
  const f = fixture();
  const pet = stubRiveLifecycle(runtime);
  if (runtime.window === undefined) runtime.window = globalThis;
  const origOpen = runtime.window.open;
  runtime.window.open = () => null; // 点球跳转在桩环境里无处可开
  let activity = (_payload: any) => {};
  const ctx = monitorPluginCtx(runtime, f.store, f.dispose, {
    activeSessionId: () => "s1",
    coreRequest: async (action) => {
      if (action === "cache.summary") return { generatedAt: observedAt, quota: { state: "AVAILABLE" } };
      if (action === "cache.history") return { points: [] };
      if (action !== "cache.turns") return null;
      return [{ stepId: "s1-hist", inputOther: 5 }];
    }
  });
  try {
    await (await import(`${renderer}#pet-lifecycle-static`)).activate({
      ...ctx,
      events: { on: (_scope: string, callback: typeof activity) => {
        activity = callback;
        return { dispose() {} };
      } }
    });
    await tick();
    const instance = pet.latest();
    assert.ok(instance, "rive instance created for the pet canvas");
    assert.equal(instance.loaded, true, "stub onLoad fired");
    assert.equal(instance.calls.some((c: string) => c.startsWith("play:")), false, "idle never starts a looping animation");
    assert.ok(instance.calls.includes("stopRendering"), "idle stops the render loop");
    assert.ok(instance.calls.includes("drawFrame"), "idle paints one static frame");

    // 回答状态：loading 动画播放且渲染循环重启
    activity({ type: "turn.started", session_id: "s1" });
    await tick();
    assert.ok(instance.calls.includes("play:loading"), "answering status plays the loading animation");
    assert.ok(instance.calls.includes("startRendering"), "rendering loop restarts while playing");

    // 一轮结束回到 idle：动画停掉，渲染循环再次停止并补一帧静态画面
    activity({ type: "turn.ended", session_id: "s1" });
    await new Promise((resolve) => setTimeout(resolve, 1700));
    const tail = instance.calls.slice(instance.calls.lastIndexOf("play:loading") + 1);
    assert.ok(tail.includes("stop"), "idle stops the playing animation");
    assert.ok(tail.includes("stopRendering"), "idle stops the render loop again");
    assert.ok(tail.includes("drawFrame"), "idle repaints the static frame");

    // 用户点击：一次性动作播放，自然结束后回到静态并停止渲染
    const before = instance.calls.length;
    f.find("#ksb-pet-canvas")!.dispatchClick();
    await tick();
    const clickPlay = instance.calls.slice(before).find((c: string) => c.startsWith("play:"));
    assert.ok(clickPlay, "user gesture plays a one-shot animation");
    const motion = clickPlay!.slice("play:".length);
    instance.finish(motion);
    await tick();
    const afterFinish = instance.calls.slice(before);
    assert.ok(afterFinish.includes("stopRendering"), "finite playback ends with stopRendering");
    assert.equal(instance.isPlaying, false, "nothing keeps the render loop alive after finish");
  } finally {
    if (origOpen === undefined) delete runtime.window.open;
    else runtime.window.open = origOpen;
    pet.restore();
    f.close();
  }
});
test("pet lifecycle: page hidden suspends clock and rendering, rebuilds and status updates do not flush it, visible resumes", async () => {
  const f = fixture();
  const pet = stubRiveLifecycle(runtime);
  const docListeners = new Map<string, Set<(event?: any) => void>>();
  const origDocAdd = runtime.document.addEventListener.bind(runtime.document);
  const origDocRemove = runtime.document.removeEventListener.bind(runtime.document);
  runtime.document.addEventListener = (type: string, fn: (event?: any) => void) => {
    origDocAdd(type, fn);
    if (!docListeners.has(type)) docListeners.set(type, new Set());
    docListeners.get(type)!.add(fn);
  };
  runtime.document.removeEventListener = (type: string, fn: (event?: any) => void) => {
    origDocRemove(type, fn);
    docListeners.get(type)?.delete(fn);
  };
  const intervals = new Set<number>();
  const origSetInterval = runtime.setInterval;
  const origClearInterval = runtime.clearInterval;
  let nextInterval = 500;
  runtime.setInterval = (fn: () => void, ms?: number) => {
    const id = ++nextInterval;
    intervals.add(id);
    return id as unknown as ReturnType<typeof setInterval>;
  };
  runtime.clearInterval = (id: number) => { intervals.delete(Number(id)); };
  const ambientTimeouts = new Set<number>();
  const origSetTimeout = runtime.setTimeout;
  const origClearTimeout = runtime.clearTimeout;
  // Math.random 钉成 0：闲置氛围延时固定 8000ms——全进程唯一落在这个档位的
  // 定时器（datasource 的中止兜底是 12s/30s，周期是 60s），可以精确追踪
  const origRandom = Math.random;
  Math.random = () => 0;
  runtime.setTimeout = (fn: () => void, ms?: number) => {
    const id = origSetTimeout(fn, ms);
    if (Number(ms) === 8_000) ambientTimeouts.add(id as unknown as number);
    return id;
  };
  runtime.clearTimeout = (id: number) => {
    // Node 的定时器句柄是对象：按原引用删除，不做数值化（Number(Timeout) 恒为 NaN）
    origClearTimeout(id as unknown as ReturnType<typeof setTimeout>);
    ambientTimeouts.delete(id as unknown as number);
  };
  const setHidden = (hidden: boolean) => {
    runtime.document.hidden = hidden;
    for (const fn of docListeners.get("visibilitychange") || []) fn();
  };
  try {
    await (await import(`${renderer}#pet-lifecycle-suspend`)).activate(monitorPluginCtx(runtime, f.store, f.dispose, {
      coreRequest: async (action) => {
        if (action === "cache.summary") return { generatedAt: observedAt, quota: { state: "AVAILABLE" } };
        if (action === "cache.history") return { points: [] };
        return null;
      }
    }));
    await tick();
    const instance = pet.latest();
    assert.ok(instance && instance.loaded, "pet loaded while visible");
    assert.equal(ambientTimeouts.size, 1, "idle schedules the ambient one-shot");
    assert.ok(intervals.size >= 1, "pet clock and status ticker run while visible");

    // 页面隐藏：时钟与氛围定时器清掉，渲染循环停掉
    const callsBeforeHide = instance.calls.length;
    setHidden(true);
    await tick();
    assert.equal(intervals.size, 0, "all tickers stop when hidden");
    assert.equal(ambientTimeouts.size, 0, "ambient one-shot cleared when hidden");
    assert.ok(instance.calls.slice(callsBeforeHide).includes("stopRendering"), "render loop stops when hidden");

    // 隐藏期间的结构重建：新 canvas 走 petStart，onLoad 再触发也不得冲掉暂停
    const updated = structuredClone(f.store.get(layoutKey) ?? { version: 3, modules: {}, orderFull: [], orderMini: [], orderHidden: [] } as any);
    updated.modules = { ...(updated.modules || {}), usageChart: { ...(updated.modules?.usageChart || {}), chartRange: "month" } };
    f.fire("ekdp-monitor-storage-changed", { key: layoutKey, value: updated });
    await tick();
    const rebuilt = pet.latest();
    assert.ok(rebuilt && rebuilt !== instance, "structure rebuild created a fresh rive instance");
    assert.ok(rebuilt.loaded, "rebuild onLoad fired while hidden");
    assert.equal(rebuilt.calls.some((c: string) => c.startsWith("play:")), false, "hidden onLoad never starts animations");
    assert.equal(intervals.size, 0, "hidden onLoad never restarts tickers");
    assert.equal(ambientTimeouts.size, 0, "hidden onLoad never reschedules the ambient");

    // 隐藏期间的状态更新（等过 1500ms 最短展示窗后真正落到宠物）：保持暂停
    runtime.__kcm?.push({ v: 1, type: "event", sessionId: "s9", event: { type: "turn.started", session_id: "s9", agent_id: "main" } });
    await new Promise((resolve) => setTimeout(resolve, 1700));
    assert.equal(rebuilt.calls.some((c: string) => c.startsWith("play:")), false, "hidden petUpdateStatus never starts animations");
    assert.equal(intervals.size, 0, "hidden petUpdateStatus never restarts tickers");

    // 恢复可见：被抑制的 thinking 状态补放 loading，时钟与氛围回到运行态
    const callsBeforeResume = rebuilt.calls.length;
    setHidden(false);
    await tick();
    assert.ok(rebuilt.calls.slice(callsBeforeResume).includes("play:loading"), "suppressed thinking status flushes into the loading animation on resume");
    assert.ok(intervals.size >= 1, "tickers resume when visible");
    assert.equal(ambientTimeouts.size, 0, "non-idle status keeps the ambient off");
  } finally {
    Math.random = origRandom;
    runtime.setTimeout = origSetTimeout;
    runtime.clearTimeout = origClearTimeout;
    runtime.setInterval = origSetInterval;
    runtime.clearInterval = origClearInterval;
    runtime.document.addEventListener = origDocAdd;
    runtime.document.removeEventListener = origDocRemove;
    pet.restore();
    f.close();
  }
});

test("P1: external balances received while unfocused paint on focus resume", async () => {
  const f = fixture();
  const ctx = monitorPluginCtx(runtime, f.store, f.dispose, {
    coreRequest: async (action) => {
      if (action === "cache.summary") return { generatedAt: observedAt, quota: { state: "AVAILABLE" } };
      if (action === "cache.history") return { points: [] };
      if (action !== "quota.balances") return null;
      return { cards: [] };
    }
  });
  try {
    await (await import(`${renderer}#p1-blur-resume`)).activate(ctx);
    await tick();
    const external = () => f.find("#ksb-external-list")!.innerHTML;
    assert.doesNotMatch(external(), /Blur Provider/);

    // 失焦窗口：turn 事件让 renderAll 置脏，external 更新了 panel 数据但绘制被暂停丢弃
    f.fire("blur");
    await tick();
    runtime.__kcm?.push({ v: 1, type: "event", sessionId: "s1", event: { type: "turn.step.completed", session_id: "s1", agent_id: "main", seq: 1, payload: { stepId: "blur-step", usage: { inputOther: 10 } } } });
    runtime.__kcm?.push({ v: 1, type: "external", providers: [{ id: "blur-1", name: "Blur Provider", kind: "balance", currency: "¥", total: 7, granted: 0, paid: 7 }] });
    await tick();
    assert.doesNotMatch(external(), /Blur Provider/, "paused window keeps the paint dropped");

    // 恢复焦点：dirty 分支也必须补 renderExternal/renderChart（数据源去重不会重发）
    f.fire("focus");
    await tick();
    assert.match(external(), /Blur Provider/, "resume repaints external rows unconditionally");
    assert.match(external(), /¥7\.00/, "balance value survives the resume repaint");
  } finally {
    f.close();
  }
});

test("P2: pet wall clock repaints after structure rebuilds and foreign writes within the same minute", async () => {
  const f = fixture();
  const pet = stubRiveLifecycle(runtime);
  try {
    await (await import(`${renderer}#p2-clock-rebuild`)).activate(monitorPluginCtx(runtime, f.store, f.dispose, {
      coreRequest: async (action) => {
        if (action === "cache.summary") return { generatedAt: observedAt, quota: { state: "AVAILABLE" } };
        if (action === "cache.history") return { points: [] };
        return null;
      }
    }));
    await tick();
    const num = () => f.find("#ksb-pet-clock-num")!;
    const ampm = () => f.find("#ksb-pet-ampm")!;
    assert.ok(num(), "clock node exists");
    // 激活期 loadWidgetConfig 会触发一次结构重建（审查复现的空白场景）：
    // 修复前同一分钟的字符串判重让新节点空白到分钟变化，现在靠 DOM 判重补写
    await new Promise((resolve) => setTimeout(resolve, 1100));
    assert.match(num().textContent, /^\d{1,2}:\d{2}$/, "wall clock repainted after the activation rebuild in the same minute");
    assert.match(ampm().textContent, /^(AM|PM)$/, "ampm label painted");

    // 再次结构重建（同一分钟内）：新节点为空，下一次 tick 必须完整写回
    const updated = structuredClone(f.store.get(layoutKey) ?? { version: 3, modules: {}, orderFull: [], orderMini: [], orderHidden: [] } as any);
    updated.modules = { ...(updated.modules || {}), usageChart: { ...(updated.modules?.usageChart || {}), chartRange: "month" } };
    f.fire("ekdp-monitor-storage-changed", { key: layoutKey, value: updated });
    await new Promise((resolve) => setTimeout(resolve, 1100));
    assert.match(num().textContent, /^\d{1,2}:\d{2}$/, "clock text survives a rebuild in the same minute");
    assert.match(ampm().textContent, /^(AM|PM)$/, "ampm label survives a rebuild in the same minute");

    // 外部写穿（缓存提醒退出残留形状）：同一分钟内恢复挂钟，不留旧文本
    num().textContent = "STALE";
    ampm().textContent = "";
    await new Promise((resolve) => setTimeout(resolve, 1100));
    assert.match(num().textContent, /^\d{1,2}:\d{2}$/, "clock repainted over foreign text within the same minute");
    assert.match(ampm().textContent, /^(AM|PM)$/, "ampm restored over residue within the same minute");
  } finally {
    pet.restore();
    f.close();
  }
});

test("an unmarked legacy UTC hour and the corresponding desktop local hour agree", () => {
  const when = new Date(2026, 11, 9, 0, 0);
  const points = (bucket: string) => [{bucket, totals: {inputOther: 12}}];
  const legacy = bucketsFromHistory({ unit: "hour", points: points(when.toISOString().slice(0, 16)) }, true);
  const local = bucketsFromHistory({ unit: "hour", timeBasis: "local", points: points("2026-12-09T00:00") });
  assert.deepEqual(legacy, local);
  assert.equal(local.daily["2026-12-09"].input, 12);
});

test("v4.0.2: cache.turns projects firstTokenMs/decodeMs to single-step TPS and TTFT and syncs durationFormat with settings", async () => {
  const f = fixture();
  const settingsHost = makeMiniNode();
  const ctx = monitorPluginCtx(runtime, f.store, f.dispose, {
    activeSessionId: () => "sess-ttft",
    coreRequest: async (action) => {
      if (action === "cache.summary") return { generatedAt: observedAt, quota: { state: "AVAILABLE" } };
      if (action === "cache.history") return { points: [] };
      if (action === "cache.turns") {
        return [
          { stepId: "m-1", turnId: "t1", agent: "main", model: "k2", inputOther: 100, output: 120, firstTokenMs: 1400, decodeMs: 600 },
          { stepId: "sub-1", turnId: "t1", agent: "sub-a", model: "k2", inputOther: 20, output: 500, firstTokenMs: 200, decodeMs: 500 },
        ];
      }
      return null;
    }
  });
  const settingsCtx = {
    storage: {
      get: (k: string) => ctx.storage.get(k),
      set: (k: string, v: unknown) => ctx.storage.set(k, v),
    }
  };
  try {
    await (await import(`${renderer}#v402-ttft-settings`)).activate(ctx);
    f.dispose.push((await import(settings)).renderSettings(settingsCtx, settingsHost));
    await tick();

    // 主代理单步速度（120 tokens / 0.6s = 200tok/s）不受子代理样本干扰；右上角默认显示 TTFT 1.4s
    assert.equal(f.find("#ksb-speed-val")?.textContent, "200tok/s");
    assert.equal(f.find("#ksb-duration-word")?.textContent, "TTFT");
    assert.equal(f.find("#ksb-duration-val")?.textContent, "1.4s");
    assert.equal(f.find("#ksb-duration-sub")?.hidden, false);

    // 切到总耗时口径：推送一轮 turn.ended 后，设置页点「上轮总耗时」同步驱动侧栏切换
    runtime.__kcm?.push({
      v: 1,
      type: "event",
      sessionId: "sess-ttft",
      event: { type: "turn.ended", session_id: "sess-ttft", agent_id: "main", seq: 99, payload: { turnId: "t1", durationMs: 8500 } },
    });
    await tick();
    const groups = settingsHost.querySelectorAll(".ekdp-mon-seg");
    const durationGroup = groups.find((g: any) => g.getAttribute("aria-label") === "耗时口径");
    assert.ok(durationGroup, "settings renders durationFormat segmented control");
    assert.equal(durationGroup.children[0].getAttribute("aria-pressed"), "true", "TTFT is active by default");

    durationGroup.children[1].dispatchClick();
    await tick();
    assert.equal(durationGroup.children[1].getAttribute("aria-pressed"), "true");
    assert.equal(f.find("#ksb-duration-word")?.textContent, "上轮");
    assert.equal(f.find("#ksb-duration-val")?.textContent, "8.5s");
  } finally {
    f.close();
  }
});

test("v4.0.2: legacy v3 layout with quotaWeek migrates once to v6 paired 5h+month without losing user flags", async () => {
  const f = fixture();
  f.store.set(layoutKey, {
    version: 3,
    modules: {
      quota5h: { show: "mini", span: 2, pace: false, resetFormat: "absolute" },
      quotaWeek: { show: "mini", span: 2, pace: false, resetFormat: "absolute" },
      pet: { show: "mini", span: 2, sidebarTidy: true },
      external: { show: "full", span: 2, hiddenAccounts: ["keep-hidden"] }
    },
    orderFull: ["external", "output", "cache", "input", "speed"],
    orderMini: ["pet", "quota5h", "quotaWeek"],
    orderHidden: ["header", "duration", "agents", "usageChart"]
  });
  const ctx = monitorPluginCtx(runtime, f.store, f.dispose);
  try {
    await (await import(`${renderer}#v402-v3-to-v6`)).activate(ctx);
    await tick();
    const stored = f.store.get(layoutKey) as any;
    assert.equal(stored?.version, 6, "legacy v3 layout is persisted as version 6");
    assert.deepEqual(stored?.orderMini, ["pet", "quota5h", "quotaMonth"]);
    assert.equal(stored?.modules?.quota5h?.span, 1, "paired 5h migrates to half-width");
    assert.equal(stored?.modules?.quotaMonth?.span, 1, "paired month migrates to half-width");
    assert.equal(stored.modules.quotaMonth.pace, false);
    assert.equal(stored.modules.quotaMonth.resetFormat, "absolute");
    assert.equal(stored?.modules?.quota5h?.pace, false, "user pace setting survives migration");
    assert.equal(stored?.modules?.quota5h?.resetFormat, "absolute", "user resetFormat survives migration");
    assert.equal(stored?.modules?.pet?.sidebarTidy, true, "user sidebarTidy flag survives migration");
    assert.deepEqual(stored?.modules?.external?.hiddenAccounts, ["keep-hidden"], "user hiddenAccounts survive migration");
    assert.equal(f.find("#ksb-week-pct"), null, "quotaWeek placeholder is removed from DOM");
    assert.ok(f.find("#ksb-month-pct"), "quotaMonth renders in DOM");
  } finally {
    f.close();
  }
});

test("v4.0.2: sidebar edits migrate the latest v3 storage even when the startup write was lost", async () => {
  const f = fixture();
  const dom = withEnhancedDom(f);
  const legacy = {
    version: 3,
    modules: {
      quota5h: { show: "mini", span: 2, pace: false },
      quotaWeek: { show: "mini", span: 2, resetFormat: "absolute" },
      pet: { show: "mini", span: 2, sidebarTidy: true },
    },
    orderMini: ["pet", "quota5h", "quotaWeek"],
  };
  f.store.set(layoutKey, structuredClone(legacy));
  try {
    await (await import(`${renderer}#v402-late-upgrade`)).activate(monitorPluginCtx(runtime, f.store, f.dispose));
    await tick();
    f.store.set(layoutKey, legacy);
    dom.dispatchKey(f.find("#ksb-widget"), "Enter", true);
    f.find('.ksb-module[data-module="quota5h"] .ksb-module-badge').dispatchClick();
    f.find('#ksb-edit-menu button.ksb-menu-opt[data-kind="pace"][data-value="true"]').dispatchClick();
    await tick();
    const result = f.store.get(layoutKey) as any;
    assert.equal(result.version, 6);
    assert.equal(result.modules.quota5h.pace, true);
    assert.deepEqual(result.orderMini, ["pet", "quota5h", "quotaMonth"]);
    assert.equal(result.modules.quotaWeek, undefined);
    assert.equal(result.modules.quotaMonth.resetFormat, "absolute");
    assert.equal(result.modules.quotaMonth.span, 1);
    assert.equal(result.modules.quota5h.span, 1);
  } finally { f.close(); }
});

test("v4.0.2: incremental usage scanner state and fallback work without polluting globalThis", async () => {
  const f = fixture();
  const todayKey = (() => {
    const d = new Date();
    const p = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  })();
  const ctx = monitorPluginCtx(runtime, f.store, f.dispose);
  try {
    await (await import(`${renderer}#v402-incremental-scanner`)).activate(ctx);
    await tick();
    // 静态/权威底数先落位
    runtime.__kcm?.push({
      v: 1,
      type: "usageDaily",
      authoritative: true,
      daily: { [todayKey]: { input: 100, output: 20, cacheRead: 0 } },
      connected: true,
    });
    await tick();
    assert.equal(f.find("#ksb-pet-total-text")?.textContent, "120");

    // 增量扫描接管，且不污染 globalThis.__kcmUsageScannerActive
    runtime.__kcm?.push({
      v: 1,
      type: "usageDaily",
      source: "incremental",
      daily: { [todayKey]: { input: 450, output: 50, cacheRead: 0 } },
      connected: true,
    });
    await tick();
    assert.equal(f.find("#ksb-pet-total-text")?.textContent, "500");
    assert.equal((globalThis as any).__kcmUsageScannerActive, undefined, "must not leak __kcmUsageScannerActive onto globalThis");

    // partial degraded 保持增量接管
    runtime.__kcm?.push({ v: 1, type: "usageScannerState", status: "degraded", partial: true });
    await tick();
    assert.equal(f.find("#ksb-pet-total-text")?.textContent, "500");

    // 全局 auth 错误立即回退到权威底数
    runtime.__kcm?.push({ v: 1, type: "usageScannerState", status: "auth" });
    await tick();
    assert.equal(f.find("#ksb-pet-total-text")?.textContent, "120");
  } finally {
    f.close();
  }
});

test("v4.0.2: turn ending while page is hidden still settles back to idle on resume", async () => {
  const f = fixture();
  const docListeners = new Map<string, Set<(event?: any) => void>>();
  const origDocAdd = runtime.document.addEventListener.bind(runtime.document);
  const origDocRemove = runtime.document.removeEventListener.bind(runtime.document);
  runtime.document.addEventListener = (type: string, fn: (event?: any) => void) => {
    origDocAdd(type, fn);
    if (!docListeners.has(type)) docListeners.set(type, new Set());
    docListeners.get(type)!.add(fn);
  };
  runtime.document.removeEventListener = (type: string, fn: (event?: any) => void) => {
    origDocRemove(type, fn);
    docListeners.get(type)?.delete(fn);
  };
  let activity = (_payload: any) => {};
  const ctx = monitorPluginCtx(runtime, f.store, f.dispose, {
    activeSessionId: () => "sess-hidden-end",
    coreRequest: async (action) => {
      if (action === "cache.summary") return { generatedAt: observedAt, quota: { state: "AVAILABLE" } };
      if (action === "cache.history") return { points: [] };
      return null;
    }
  });
  const setHidden = (hidden: boolean) => {
    runtime.document.hidden = hidden;
    for (const fn of docListeners.get("visibilitychange") || []) fn();
  };
  try {
    await (await import(`${renderer}#v402-hidden-turn-end`)).activate({
      ...ctx,
      events: {
        on: (_scope: string, callback: typeof activity) => {
          activity = callback;
          return { dispose() {} };
        }
      }
    });
    await tick();
    activity({ type: "turn.started", session_id: "sess-hidden-end" });
    await tick();
    assert.equal(f.find("#ksb-pet-status")?.dataset.status, "thinking");

    setHidden(true);
    activity({ type: "turn.ended", session_id: "sess-hidden-end" });
    setHidden(false);
    await new Promise((resolve) => setTimeout(resolve, 1650));
    assert.equal(f.find("#ksb-pet-status")?.dataset.status, "idle", "turn that ended while hidden settles to idle on resume");
  } finally {
    runtime.document.hidden = false;
    runtime.document.addEventListener = origDocAdd;
    runtime.document.removeEventListener = origDocRemove;
    f.close();
  }
});

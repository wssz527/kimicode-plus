import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { installMiniDomHarness, makeMiniNode } from "./helpers/monitor-dom.js";
import { monitorPluginCtx, stubRive } from "./helpers/monitor-runtime.js";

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
    assert.match(f.find(".ekdp-monitor-overview-scope").textContent, /shared/);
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
    assert.match(f.find(".ekdp-monitor-overview-scope").textContent, /new/);
  } finally {
    f.close();
  }
});

test("quota error keeps the last row and observation date, then an authoritative empty response clears rows and wallet", async () => {
  const f = fixture();
  let outcome = "ok";
  let quota = "AVAILABLE";
  f.store.set(layoutKey, { version: 3, modules: { pet: { stat: "balance" } } });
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
    const feedback = () => f.find(".ekdp-monitor-overview-feedback").textContent;
    assert.match(external(), /Last provider/);
    assert.equal(f.find("#ksb-pet-total-text").textContent, "¥21.00");
    assert.match(f.find(".ekdp-monitor-overview-line").textContent, /额度可用/);
    assert.equal(f.find("#ksb-pet-status-text").textContent, "空闲");
    outcome = "error";
    quota = "EXHAUSTED";
    f.fire("ekd:official-config-changed");
    f.find(".ekdp-monitor-overview-line").children.at(-1).dispatchClick();
    await tick();
    assert.match(external(), /Last provider/);
    assert.match(feedback(), /余额查询失败.*保留.*旧数据/);
    assert.match(f.find(".ekdp-monitor-overview-line").textContent, /额度耗尽/);
    assert.match(f.find(".ekdp-monitor-overview-line").children[0].className, /ksb-dot-off/);
    assert.ok(f.find(".ekdp-monitor-overview-line").children[1].title.includes("2026"));
    outcome = "empty";
    quota = "UNKNOWN";
    f.find(".ekdp-monitor-overview-line").children.at(-1).dispatchClick();
    await tick();
    assert.doesNotMatch(external(), /Last provider/);
    assert.equal(f.find("#ksb-pet-total-text").textContent, "余额 --");
    assert.match(feedback(), /未配置外部供应商/);
    assert.match(f.find(".ekdp-monitor-overview-line").textContent, /额度未知/);
    assert.match(f.find(".ekdp-monitor-overview-line").children[0].className, /ksb-dot-warn/);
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
    assert.match(f.find(".ekdp-monitor-overview-line")?.textContent || "", /额度可用/);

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

test("P1-3 & P2-2: bundled renderer CSS has clean overview selectors, exhausted/unknown pet colors and no stray EOF", async () => {
  const bundleText = readFileSync("../plugins/monitor/renderer.js", "utf8");
  assert.doesNotMatch(bundleText, /EOF\.ekdp-monitor-overview/);
  assert.doesNotMatch(bundleText, /(?:^|\n)EOF(?:\r?\n|$)/);
  assert.match(bundleText, /\.ekdp-monitor-overview\s+\.ksb-dot-sub\s*\{/);
  assert.match(bundleText, /\.ksb-pet-status\[data-status="exhausted"\]/);
  assert.match(bundleText, /\.ksb-pet-status\[data-status="unknown"\]/);
});

test("P1-4: authoritative empty quota.balances and removed cache.summary windows clear 5h and week bars", async () => {
  const f = fixture();
  const futureReset = new Date(Date.now() + 3_600_000).toISOString();
  let phase: "balance-ok" | "balance-err" | "balance-empty" | "summary-both" | "summary-5h-only" = "balance-ok";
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
                    limit_7d: { usedRatio: 0.3, resetAt: futureReset }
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
            { key: "limit_7d", usedRatio: 0.45, resetAt: futureReset }
          ],
          wallet: { balanceCents: 1500 }
        }
      };
    }
  });
  try {
    await (await import(`${renderer}#p1-4-clear-quota`)).activate(ctx);
    await tick();
    const clickRefresh = () => f.find(".ekdp-monitor-overview-line").children.at(-1).dispatchClick();
    assert.equal(f.find("#ksb-5h-pct")?.textContent, "72%");
    assert.equal(f.find("#ksb-5h-fill")?.style.width, "72%");
    assert.equal(f.find("#ksb-week-pct")?.textContent, "45%");
    assert.equal(f.find("#ksb-week-fill")?.style.width, "45%");

    // Failed refresh must keep the previous 5h/week bars intact
    phase = "balance-err";
    clickRefresh();
    await tick();
    assert.equal(f.find("#ksb-5h-pct")?.textContent, "72%");
    assert.equal(f.find("#ksb-week-pct")?.textContent, "45%");

    // Authoritative not_configured / empty windows must clear 5h and week bars
    phase = "balance-empty";
    clickRefresh();
    await tick();
    assert.equal(f.find("#ksb-5h-pct")?.textContent, "--");
    assert.equal(f.find("#ksb-5h-fill")?.style.width, "0%");
    assert.equal(f.find("#ksb-week-pct")?.textContent, "--");
    assert.equal(f.find("#ksb-week-fill")?.style.width, "0%");

    // Authoritative cache.summary populates both windows, then drops limit_7d
    phase = "summary-both";
    clickRefresh();
    await tick();
    assert.equal(f.find("#ksb-5h-pct")?.textContent, "60%");
    assert.equal(f.find("#ksb-week-pct")?.textContent, "30%");

    phase = "summary-5h-only";
    clickRefresh();
    await tick();
    assert.equal(f.find("#ksb-5h-pct")?.textContent, "25%");
    assert.equal(f.find("#ksb-week-pct")?.textContent, "--");
    assert.equal(f.find("#ksb-week-fill")?.style.width, "0%");
  } finally {
    f.close();
  }
});

test("P2-1: sidebar tidy observes late-mounted aside.side, narrows targets and catches nested .ch insertions", async () => {
  const f = fixture();
  const dom = withEnhancedDom(f);
  const observers: Array<{ callback: (records: any[]) => void; targets: Array<{ target: any; options: any }> }> = [];
  runtime.MutationObserver = class {
    entry: { callback: (records: any[]) => void; targets: Array<{ target: any; options: any }> };
    constructor(callback: (records: any[]) => void) {
      this.entry = { callback, targets: [] };
      observers.push(this.entry);
    }
    observe(target: any, options: any) { this.entry.targets.push({ target, options }); }
    disconnect() { this.entry.targets.length = 0; }
  };
  f.store.set(layoutKey, { version: 3, modules: { pet: { sidebarTidy: true } } });
  const ctx = monitorPluginCtx(runtime, f.store, f.dispose);
  try {
    await (await import(`${renderer}#p2-1-tidy`)).activate(ctx);
    await tick();
    const tidyObs = observers.find((o) => o.targets.length > 0);
    assert.ok(tidyObs, "tidy installs a fallback observer when aside.side is not yet mounted");
    assert.equal(runtime.document.documentElement.classList.contains("ksb-sidebar-tidy"), false);
    assert.equal(tidyObs!.targets[0].target, runtime.document.body);
    assert.equal(tidyObs!.targets[0].options.subtree, true);

    // Mount aside.side with an extra visible control (device picker) inside .ch
    const aside = dom.patchTree(makeMiniNode("aside", { class: "side" }));
    const col = dom.patchTree(makeMiniNode("div", { class: "col" }));
    const ch = dom.patchTree(makeMiniNode("div", { class: "ch" }));
    const brand = dom.patchTree(makeMiniNode("span", { class: "ch-brand" }));
    const picker = dom.patchTree(makeMiniNode("div", { class: "device-picker" }));
    picker.getBoundingClientRect = () => ({ top: 0, left: 0, width: 80, height: 24, bottom: 24, right: 80 });
    ch.append(brand, picker);
    col.append(ch);
    aside.append(col);
    runtime.document.body.append(aside);

    tidyObs!.callback([{ target: runtime.document.body, addedNodes: [aside], removedNodes: [] }]);
    await new Promise((resolve) => setTimeout(resolve, 110));
    assert.equal(runtime.document.documentElement.classList.contains("ksb-sidebar-tidy"), false, "unsafe extra control blocks tidy");
    assert.ok(tidyObs!.targets.some((t) => t.target === ch), "observer narrows to header");
    assert.ok(!tidyObs!.targets.some((t) => t.target === runtime.document.body), "observer disconnects from document.body");

    // Removing the extra control enables tidy
    picker.remove();
    tidyObs!.callback([{ target: ch, addedNodes: [], removedNodes: [picker] }]);
    await new Promise((resolve) => setTimeout(resolve, 110));
    assert.equal(runtime.document.documentElement.classList.contains("ksb-sidebar-tidy"), true);

    // Replacing header with a wrapped nested .ch carrying an extra visible control disables tidy
    ch.remove();
    ch.isConnected = false;
    const wrapper = dom.patchTree(makeMiniNode("div", { class: "ch-wrap" }));
    const nestedCh = dom.patchTree(makeMiniNode("div", { class: "ch" }));
    const extra = dom.patchTree(makeMiniNode("div", { class: "rc-badge" }));
    extra.getBoundingClientRect = () => ({ top: 0, left: 0, width: 40, height: 18, bottom: 18, right: 40 });
    nestedCh.append(extra);
    wrapper.append(nestedCh);
    col.append(wrapper);

    tidyObs!.callback([{ target: col, addedNodes: [wrapper], removedNodes: [] }]);
    await new Promise((resolve) => setTimeout(resolve, 110));
    assert.equal(runtime.document.documentElement.classList.contains("ksb-sidebar-tidy"), false, "nested .ch insertion triggers recheck and removes tidy");
  } finally {
    f.close();
  }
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

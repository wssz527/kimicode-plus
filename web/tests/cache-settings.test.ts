import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { FakeDocument, FakeElement, type FakeEvent } from "./helpers/fake-dom.js";
const {
  CACHE_NOT_REPORTED,
  hitRateLabel,
  idleLabel,
  speedLabel,
  tokenLabel,
} = await import(new URL("../../../../plugins/cache-guard-src/src/model/formatters.js", import.meta.url).href) as {
  CACHE_NOT_REPORTED: string;
  hitRateLabel(value: { hitRate: number | null; reported?: string } | null | undefined): string;
  idleLabel(value: number | null | undefined): string;
  speedLabel(value: { tokensPerSecond?: number } | null | undefined): string;
  tokenLabel(value: number | null | undefined): string;
};
const {
  DEFAULT_POLICY,
  parseIntInRange,
  normalizePolicy,
} = await import(new URL("../../../../plugins/cache-guard-src/src/model/policy.js", import.meta.url).href) as {
  DEFAULT_POLICY: Policy;
  parseIntInRange(text: string, min: number, max: number): number | null;
  normalizePolicy(raw: unknown, base?: Policy): Policy;
};

interface Policy {
  keepAlive: { enabled: boolean; minutes: number };
  idleKeepAlive: { enabled: boolean; defaultCount: number; minQuotaPercent: number };
  compaction: { enabled: boolean; idleMinutes: number; contextThreshold: number };
  recovery: { enabled: boolean; intervalSeconds: number; entries: Array<{ id: string }> };
}

const dashboardSource = readFileSync("../plugins/cache-guard-src/src/state/dashboard.js", "utf8");
const popoverSource = readFileSync("../plugins/cache-guard-src/src/ui/session-popover.js", "utf8");
const dashboardViewSource = readFileSync("../plugins/cache-guard-src/src/ui/dashboard.js", "utf8");

test("a provider that never reported cache fields is never shown as 0%", () => {
  assert.equal(hitRateLabel({ hitRate: null, reported: CACHE_NOT_REPORTED }), "未上报");
  assert.equal(hitRateLabel({ hitRate: 0, reported: "REPORTED" }), "0.0%");
  assert.equal(hitRateLabel({ hitRate: 0.975, reported: "REPORTED" }), "97.5%");
  assert.equal(hitRateLabel({ hitRate: null, reported: "NO_SAMPLES" }), "--");
  assert.equal(hitRateLabel(undefined), "--");
});

test("idle label never fabricates a countdown", () => {
  assert.equal(idleLabel(45), "45 分钟");
  assert.equal(idleLabel(0.4), "不到 1 分钟");
  assert.equal(idleLabel(90), "1.5 小时");
  assert.equal(idleLabel(60 * 24 * 3), "3 天");
  assert.equal(idleLabel(null), "尚无请求");
  assert.equal(idleLabel(undefined), "尚无请求");
  assert.doesNotMatch(idleLabel(45), /还剩|剩余|过期/);
});

test("token and speed labels keep unknown as a dash", () => {
  assert.equal(tokenLabel(999), "999");
  assert.equal(tokenLabel(1500), "1.5K");
  assert.equal(tokenLabel(2_500_000), "2.50M");
  assert.equal(tokenLabel(null), "--");
  assert.equal(tokenLabel(-1), "--");
  assert.equal(speedLabel({ tokensPerSecond: 140.44 }), "140.4 tok/s");
  assert.equal(speedLabel({ tokensPerSecond: undefined }), "--");
  assert.equal(speedLabel(null), "--");
});

test("policy parsing accepts only integers inside the allowed range", () => {
  assert.equal(parseIntInRange("25", 5, 60), 25);
  assert.equal(parseIntInRange(" 5 ", 5, 60), 5);
  assert.equal(parseIntInRange("60", 5, 60), 60);
  for (const text of ["4", "61", "25.5", "", "abc"]) {
    assert.equal(parseIntInRange(text, 5, 60), null, text);
  }
});

test("normalizing a partial policy keeps fields the server owns", () => {
  const base = normalizePolicy({ recovery: { entries: [{ id: "r1" }] } });
  const merged = normalizePolicy({ keepAlive: { enabled: true, minutes: 30 } }, base);
  assert.equal(merged.keepAlive.enabled, true);
  assert.equal(merged.keepAlive.minutes, 30);
  assert.deepEqual(merged.compaction, base.compaction);
  assert.deepEqual(merged.recovery, base.recovery);
  assert.deepEqual(normalizePolicy(null, base), base);
  assert.equal(normalizePolicy({ compaction: { contextThreshold: 80 } }, base).compaction.idleMinutes, 25);
});

test("keepalive policy defaults stay off", () => {
  assert.equal(DEFAULT_POLICY.keepAlive.enabled, false);
  assert.equal(DEFAULT_POLICY.idleKeepAlive.enabled, false);
  assert.equal(DEFAULT_POLICY.idleKeepAlive.defaultCount, 2);
  assert.equal(DEFAULT_POLICY.compaction.enabled, false);
  assert.equal(DEFAULT_POLICY.recovery.enabled, false);
  const merged = normalizePolicy({ idleKeepAlive: { enabled: true, defaultCount: 3, providerTTL: { subscriptionMinutes: 40 } } });
  assert.deepEqual(merged.idleKeepAlive, { enabled: true, defaultCount: 3, minQuotaPercent: 10 });
});

// ---------------------------------------------------- 仪表盘策略写入行为

type Data = Record<string, unknown>;
type Dispose = () => void;
type RequestHandler = (action: string, params?: Data) => unknown;

const cacheGuardRelease = new URL("../../../../plugins/cache-guard/", import.meta.url);
const cacheGuard = await import(new URL("renderer.js", cacheGuardRelease).href) as {
  renderSettings(ctx: unknown, element: DashboardElement): Dispose;
};

function deferred<T = unknown>() {
  let resolve!: (value: T) => void;
  let reject!: (cause: Error) => void;
  const promise = new Promise<T>((onResolve, onReject) => { resolve = onResolve; reject = onReject; });
  return { promise, resolve, reject };
}

class DashboardElement extends FakeElement {
  declare ownerDocument: DashboardDocument;
  value = "";
  disabled = false;
  readOnly = false;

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

class DashboardDocument extends FakeDocument {
  activeElement: DashboardElement | null = null;
  visibilityState = "visible";
  defaultView = new EventTarget();

  override createElement(tag: string) {
    const element = new DashboardElement(tag);
    element.ownerDocument = this;
    return element;
  }
  override createElementNS(_namespace: string, tag: string) { return this.createElement(tag); }
}

function event(type: string, more: Record<string, unknown> = {}): FakeEvent {
  return { type, preventDefault() {}, stopPropagation() {}, ...more };
}

function one(root: FakeElement, selector: string): DashboardElement {
  const found = root.querySelector(selector) as DashboardElement | null;
  assert.ok(found, `missing ${selector}`);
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

function dashboardHarness(t: TestContext, options: { handle?: RequestHandler } = {}) {
  const doc = new DashboardDocument();
  const calls: Array<{ action: string; params?: Data }> = [];
  const subscriptions = new Map<string, Set<(data: Data) => void>>();
  const disposal = new Set<Dispose>();
  let persisted = structuredClone(DEFAULT_POLICY) as unknown as Data;

  const context = {
    core: { request(action: string, params?: Data) {
      calls.push({ action, params });
      if (action === "automation.set") {
        // The core persists and merges a section patch at request time, so a
        // later write lands on the result the earlier write already accepted.
        const entries = Object.entries(params ?? {});
        assert.equal(entries.length, 1, "automation.set must patch exactly one policy section");
        const [key, value] = entries[0]!;
        assert.ok(key && value && typeof value === "object", "automation.set must patch a policy section object");
        persisted = { ...persisted, [key]: { ...(persisted[key] as Data), ...(value as Data) } };
      }
      const handled = options.handle?.(action, params);
      if (handled !== undefined) return handled;
      if (action === "automation.get") return persisted;
      if (action === "automation.set") return persisted;
      switch (action) {
        case "recovery.get": return persisted.recovery;
        case "cache.summary": return { today: { hitRate: 0.6 }, quota: { state: "AVAILABLE" } };
        case "cache.sessions": case "cache.receipts": return [];
        case "cache.retention": return { idleBuckets: [] };
        case "cache.history": return { range: params?.range, points: [] };
      }
      throw new Error(`Unexpected request ${action}`);
    } },
    events: { on(scope: string, listener: (data: Data) => void) {
      if (!subscriptions.has(scope)) subscriptions.set(scope, new Set());
      subscriptions.get(scope)!.add(listener);
      return { dispose: () => subscriptions.get(scope)!.delete(listener) };
    } },
    onDispose(cleanup: Dispose) { disposal.add(cleanup); },
  };
  t.after(() => { for (const cleanup of [...disposal]) cleanup(); });

  return {
    doc, calls,
    emit(scope: string, data: Data) {
      for (const listener of [...(subscriptions.get(scope) ?? [])]) listener(data);
    },
    requests(action: string) { return calls.filter(call => call.action === action); },
    currentPolicy: () => structuredClone(persisted),
    async dashboard() {
      const target = doc.createElement("div");
      doc.body.append(target);
      cacheGuard.renderSettings(context, target);
      return target;
    },
  };
}

test("policy writes are refused until the persisted policy has been read", async t => {
  const policyRead = deferred();
  const h = dashboardHarness(t, { handle(action) {
    if (action === "automation.get") return policyRead.promise;
    return undefined;
  } });
  const dashboard = await h.dashboard();
  const toggle = one(dashboard, 'button[role="switch"][aria-label="启用全局空闲缓存保活"]');
  assert.equal(toggle.disabled, true, "the switch stays disabled before automation.get succeeds");
  toggle.click();
  await sleep(30);
  assert.equal(h.requests("automation.set").length, 0, "nothing may be written before the policy read");

  policyRead.resolve(h.currentPolicy());
  await until(() => !toggle.disabled, "the policy read to unlock the controls");
  toggle.click();
  await until(() => h.requests("automation.set").length === 1, "the accepted switch to reach the core");
  assert.deepEqual(h.requests("automation.set")[0]?.params, { idleKeepAlive: { enabled: true } });
  await until(() => toggle.getAttribute("aria-checked") === "true" && !toggle.disabled, "the saved policy to render");
});

test("a queued policy write is not dropped and lands on the policy the first write accepted", async t => {
  const firstWrite = deferred();
  let writes = 0;
  const h = dashboardHarness(t, { handle(action) {
    if (action === "automation.set") {
      writes += 1;
      if (writes === 1) return firstWrite.promise;
      return undefined;
    }
    return undefined;
  } });
  const dashboard = await h.dashboard();
  const input = one(dashboard, 'input[aria-label="默认保活次数"]');
  await until(() => !input.disabled && input.value === "2", "the policy form to load");
  input.focus();
  input.value = "9";
  input.blur();
  await until(() => h.requests("automation.set").length === 1, "the committed edit to reach the core");
  assert.deepEqual(h.requests("automation.set")[0]?.params, { idleKeepAlive: { defaultCount: 9 } });
  assert.equal(input.getAttribute("aria-busy"), "true", "the field stays pending while its write is in flight");

  const toggle = one(dashboard, 'button[role="switch"][aria-label="启用全局空闲缓存保活"]');
  toggle.click();
  await sleep(30);
  assert.equal(h.requests("automation.set").length, 1, "the second write waits for the first");
  assert.equal(toggle.getAttribute("aria-checked"), "true", "the switch shows its pending state immediately");

  firstWrite.resolve(h.currentPolicy());
  await until(() => h.requests("automation.set").length === 2, "the queued switch to be sent");
  assert.deepEqual(h.requests("automation.set")[1]?.params, { idleKeepAlive: { enabled: true } });
  await until(() => input.value === "9" && !input.readOnly && !toggle.disabled && toggle.getAttribute("aria-checked") === "true", "both edits to settle");
  assert.deepEqual(h.currentPolicy().idleKeepAlive as Data, { enabled: true, defaultCount: 9, minQuotaPercent: 10 }, "the core merged both edits");
});

test("a background policy event does not clobber an edit in flight", async t => {
  const h = dashboardHarness(t);
  const dashboard = await h.dashboard();
  const input = one(dashboard, 'input[aria-label="默认保活次数"]');
  await until(() => !input.disabled && input.value === "2", "the policy form to load");
  input.focus();
  input.value = "9";
  input.dispatchEvent(event("input"));
  h.emit("automation", { idleKeepAlive: { enabled: true, defaultCount: 5 } });
  await sleep(40);
  assert.equal(input.value, "9", "the draft survives the background policy event");
  assert.equal(one(dashboard, 'input[aria-label="默认保活次数"]'), input, "no re-render may replace the focused field");
  assert.equal(h.requests("automation.set").length, 0, "a background event must not write");

  input.dispatchEvent(event("keydown", { key: "Escape" }));
  const toggle = one(dashboard, 'button[role="switch"][aria-label="启用全局空闲缓存保活"]');
  await until(() => input.value === "5" && toggle.getAttribute("aria-checked") === "true", "the event policy to render after the edit ends");
  assert.equal(h.requests("automation.set").length, 0, "a cancelled edit never writes");
});

test("keepalive surfaces display interval, budget, and stop details without a fake countdown", async () => {
  assert.match(popoverSource, /view\.policy\?\.intervalMinutes/);
  assert.match(popoverSource, /view\.estimatedTokens/);
  assert.match(popoverSource, /view\.spentTokens.*view\.budgetTokens/);
  assert.match(popoverSource, /view\.stoppedDetail/);
  assert.doesNotMatch(popoverSource, /untilAt|截止时刻/);
  assert.match(dashboardSource, /event\?\.type === "keepalive\.alert"/);
  const { RECEIPT_STATE } = await import(new URL("../../../../plugins/cache-guard-src/src/model/formatters.js", import.meta.url).href) as {
    RECEIPT_STATE: Record<string, { label: string }>;
  };
  assert.equal(RECEIPT_STATE.sent?.label, "已发送");
  assert.equal(RECEIPT_STATE.hit?.label, "命中");
  assert.equal(RECEIPT_STATE.miss?.label, "未命中");
  assert.doesNotMatch(dashboardViewSource, /providerTTL|80 分钟|已抑制官方通知/);
});

test("the model retention dropdown resets to all models when the selected model disappears", () => {
  assert.match(dashboardViewSource, /if \(state\.retentionModel && !byModel\.some\(item => item\.model === state\.retentionModel\)\) \{\s*state\.retentionModel = "";/);
  assert.match(dashboardViewSource, /typeof item\.samples === "number" && item\.samples > 0/);
  assert.match(dashboardViewSource, /（\$\{item\.samples\} 次）/);
});

test("the sparkline scales against one peak and marks empty buckets", () => {
  assert.equal(dashboardViewSource.match(/points\.reduce\(/g)?.length, 1);
  assert.equal(dashboardViewSource.includes("Math.max(...state.history.points.map"), false);
  assert.match(dashboardViewSource, /const peak = points\.reduce\(/);
  assert.match(dashboardViewSource, /const empty = total <= 0/);
  assert.match(dashboardViewSource, /ekdp-cg-spark-bar\$\{empty \? " is-empty" : ""\}/);
  assert.match(dashboardViewSource, /：无记录/);
});

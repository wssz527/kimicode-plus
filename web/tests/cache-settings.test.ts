import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { FakeDocument, FakeElement, type FakeEvent } from "./helpers/fake-dom.js";
const {
  CACHE_NOT_REPORTED,
  RECEIPT_STATE,
  anchorSourceLabel,
  formatEndClock,
  formatHoursLabel,
  friendlyStopAlert,
  hitRateLabel,
  idleLabel,
  receiptUsage,
  speedLabel,
  stopReasonLabel,
  summarizePill,
  tokenLabel,
  walletStatusLabel,
} = await import(new URL("../../../../plugins/cache-guard-src/src/model/formatters.js", import.meta.url).href) as {
  CACHE_NOT_REPORTED: string;
  RECEIPT_STATE: Record<string, { label: string }>;
  anchorSourceLabel(source: string): string;
  formatEndClock(minutes: number, nowMs?: number): string;
  formatHoursLabel(minutes: number): string;
  friendlyStopAlert(reason?: string, detail?: string): string;
  hitRateLabel(value: { hitRate: number | null; reported?: string } | null | undefined): string;
  idleLabel(value: number | null | undefined): string;
  receiptUsage(receipt: Record<string, unknown>): string;
  speedLabel(value: { tokensPerSecond?: number } | null | undefined): string;
  stopReasonLabel(reason: string): string;
  summarizePill(sessionId: string, view: Record<string, unknown> | undefined, loading: boolean): { text: string; tone: string; title: string };
  tokenLabel(value: number | null | undefined): string;
  walletStatusLabel(status: string, allowWallet?: boolean): string;
};
const {
  DEFAULT_POLICY,
  HOUR_OPTIONS,
  PRESET_HOURS,
  hoursToCount,
  parseIntInRange,
  normalizePolicy,
  matchesKeepAliveLeaseView,
  matchesPendingKeepAliveConfirm,
} = await import(new URL("../../../../plugins/cache-guard-src/src/model/policy.js", import.meta.url).href) as {
  DEFAULT_POLICY: Policy;
  HOUR_OPTIONS: readonly number[];
  PRESET_HOURS: readonly number[];
  hoursToCount(hours: number): number;
  parseIntInRange(text: string, min: number, max: number): number | null;
  normalizePolicy(raw: unknown, base?: Policy): Policy;
  matchesKeepAliveLeaseView(liveView: Record<string, unknown>, rpcView: Record<string, unknown>, payload?: Record<string, unknown>): boolean;
  matchesPendingKeepAliveConfirm(request: Record<string, unknown>, view: Record<string, unknown>): boolean;
};

interface Policy {
  keepAlive: { enabled: boolean; minutes: number };
  idleKeepAlive: {
    enabled: boolean;
    pinnedOnly: boolean;
    defaultCount: number;
    minQuotaPercent: number;
    autoMinContextTokens: number;
    autoMaxCount: number;
    autoMaxDurationMinutes: number;
    autoMaxSessions: number;
    autoAllowWallet: boolean;
  };
  compaction: {
    enabled: boolean;
    idleMinutes: number;
    contextThreshold: number;
    warmOnly: boolean;
    pinnedOnly: boolean;
  };
  recovery: {
    enabled: boolean;
    intervalSeconds: number;
    entries: Array<{ id: string }>;
    rateLimitedSessions: Array<{ sessionId: string }>;
  };
}

const dashboardSource = readFileSync("../plugins/cache-guard-src/src/state/dashboard.js", "utf8");
const sessionCardSource = readFileSync("../plugins/cache-guard-src/src/ui/session-card.js", "utf8");
const dashboardViewSource = readFileSync("../plugins/cache-guard-src/src/ui/dashboard.js", "utf8");
const guideSource = readFileSync("../plugins/cache-guard-src/src/ui/guide.js", "utf8");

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

test("token, speed, and 1-8h duration helpers format accurately", () => {
  assert.equal(tokenLabel(999), "999");
  assert.equal(tokenLabel(1500), "1.5K");
  assert.equal(tokenLabel(2_500_000), "2.50M");
  assert.equal(tokenLabel(null), "--");
  assert.equal(tokenLabel(-1), "--");
  assert.equal(speedLabel({ tokensPerSecond: 140.44 }), "140.4 tok/s");
  assert.equal(speedLabel({ tokensPerSecond: undefined }), "--");
  assert.equal(speedLabel(null), "--");

  assert.deepEqual([...HOUR_OPTIONS], [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual([...PRESET_HOURS], [1, 2, 4, 8]);
  assert.equal(hoursToCount(1), 3);
  assert.equal(hoursToCount(2), 5);
  assert.equal(hoursToCount(4), 10);
  assert.equal(hoursToCount(8), 20);
  assert.equal(hoursToCount(24), 20);
  assert.equal(formatHoursLabel(120), "2 小时");
  assert.equal(formatHoursLabel(480), "8 小时");
  assert.match(formatEndClock(120), /^\d{2}:\d{2}$/);
});

test("policy parsing accepts only integers inside the allowed range", () => {
  assert.equal(parseIntInRange("25", 5, 60), 25);
  assert.equal(parseIntInRange(" 5 ", 5, 60), 5);
  assert.equal(parseIntInRange("60", 5, 60), 60);
  for (const text of ["4", "61", "25.5", "", "abc"]) {
    assert.equal(parseIntInRange(text, 5, 60), null, text);
  }
});

test("normalizing a partial policy keeps fields the server owns including pinnedOnly and warmOnly", () => {
  const base = normalizePolicy({ recovery: { entries: [{ id: "r1" }] } });
  const merged = normalizePolicy({ keepAlive: { enabled: true, minutes: 30 } }, base);
  assert.equal(merged.keepAlive.enabled, true);
  assert.equal(merged.keepAlive.minutes, 30);
  assert.deepEqual(merged.compaction, base.compaction);
  assert.deepEqual(merged.recovery, base.recovery);
  assert.deepEqual(normalizePolicy(null, base), base);
  assert.equal(normalizePolicy({ compaction: { contextThreshold: 80 } }, base).compaction.idleMinutes, 25);
  assert.equal(normalizePolicy({ compaction: { enabled: true, warmOnly: true, pinnedOnly: true } }, base).compaction.warmOnly, true);
});

test("keepalive policy defaults stay off and enforce bounded auto-keepalive + warm-only compaction defaults", () => {
  assert.equal(DEFAULT_POLICY.keepAlive.enabled, false);
  assert.equal(DEFAULT_POLICY.idleKeepAlive.enabled, false);
  assert.equal(DEFAULT_POLICY.idleKeepAlive.defaultCount, 2);
  assert.equal(DEFAULT_POLICY.idleKeepAlive.autoMinContextTokens, 80_000);
  assert.equal(DEFAULT_POLICY.idleKeepAlive.autoMaxCount, 2);
  assert.equal(DEFAULT_POLICY.idleKeepAlive.autoMaxDurationMinutes, 60);
  assert.equal(DEFAULT_POLICY.idleKeepAlive.autoMaxSessions, 1);
  assert.equal(DEFAULT_POLICY.idleKeepAlive.autoAllowWallet, false);
  assert.equal(DEFAULT_POLICY.compaction.enabled, false);
  assert.equal(DEFAULT_POLICY.compaction.warmOnly, true);
  assert.equal(DEFAULT_POLICY.compaction.pinnedOnly, true);
  assert.equal(DEFAULT_POLICY.recovery.enabled, false);
  const merged = normalizePolicy({
    idleKeepAlive: {
      enabled: true,
      pinnedOnly: true,
      defaultCount: 3,
      autoMinContextTokens: 10_000,
      autoMaxCount: 9,
      autoMaxDurationMinutes: 240,
      autoMaxSessions: 8,
      autoAllowWallet: true,
      providerTTL: { subscriptionMinutes: 40 },
    },
  });
  assert.deepEqual(merged.idleKeepAlive, {
    enabled: true,
    pinnedOnly: true,
    defaultCount: 3,
    minQuotaPercent: 10,
    autoMinContextTokens: 80_000,
    autoMaxCount: 2,
    autoMaxDurationMinutes: 60,
    autoMaxSessions: 2,
    autoAllowWallet: false,
  });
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
        case "keepalive.list": return { items: [] };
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
  const toggle = one(dashboard, 'button[role="switch"][aria-label="启用全局自动保活"]');
  assert.equal(toggle.disabled, true, "the switch stays disabled before automation.get succeeds");
  toggle.click();
  await sleep(30);
  assert.equal(h.requests("automation.set").length, 0, "nothing may be written before the policy read");

  policyRead.resolve(h.currentPolicy());
  await until(() => !toggle.disabled, "the policy read to unlock the controls");
  toggle.click();
  await until(() => h.requests("automation.set").length === 1, "the accepted switch to reach the core");
  assert.deepEqual(h.requests("automation.set")[0]?.params, { idleKeepAlive: { enabled: true, pinnedOnly: true } });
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
  const input = one(dashboard, 'input[aria-label="低额度自动暂停线"]');
  await until(() => !input.disabled && input.value === "10", "the policy form to load");
  input.focus();
  input.value = "25";
  input.blur();
  await until(() => h.requests("automation.set").length === 1, "the committed edit to reach the core");
  assert.deepEqual(h.requests("automation.set")[0]?.params, { idleKeepAlive: { minQuotaPercent: 25 } });
  assert.equal(input.getAttribute("aria-busy"), "true", "the field stays pending while its write is in flight");

  const toggle = one(dashboard, 'button[role="switch"][aria-label="启用全局自动保活"]');
  toggle.click();
  await sleep(30);
  assert.equal(h.requests("automation.set").length, 1, "the second write waits for the first");
  assert.equal(toggle.getAttribute("aria-checked"), "true", "the switch shows its pending state immediately");

  firstWrite.resolve(h.currentPolicy());
  await until(() => h.requests("automation.set").length === 2, "the queued switch to be sent");
  assert.deepEqual(h.requests("automation.set")[1]?.params, { idleKeepAlive: { enabled: true, pinnedOnly: true } });
  await until(() => input.value === "25" && !input.readOnly && !toggle.disabled && toggle.getAttribute("aria-checked") === "true", "both edits to settle");
  assert.deepEqual(h.currentPolicy().idleKeepAlive as Data, {
    enabled: true,
    pinnedOnly: true,
    defaultCount: 2,
    minQuotaPercent: 25,
    autoMinContextTokens: 80_000,
    autoMaxCount: 2,
    autoMaxDurationMinutes: 60,
    autoMaxSessions: 1,
    autoAllowWallet: false,
  }, "the core merged both edits");
});

test("a background policy event does not clobber an edit in flight", async t => {
  const h = dashboardHarness(t);
  const dashboard = await h.dashboard();
  const input = one(dashboard, 'input[aria-label="低额度自动暂停线"]');
  await until(() => !input.disabled && input.value === "10", "the policy form to load");
  input.focus();
  input.value = "35";
  input.dispatchEvent(event("input"));
  h.emit("automation", { idleKeepAlive: { enabled: true, minQuotaPercent: 18 } });
  await sleep(40);
  assert.equal(input.value, "35", "the draft survives the background policy event");
  assert.equal(one(dashboard, 'input[aria-label="低额度自动暂停线"]'), input, "no re-render may replace the focused field");
  assert.equal(h.requests("automation.set").length, 0, "a background event must not write");

  input.dispatchEvent(event("keydown", { key: "Escape" }));
  const toggle = one(dashboard, 'button[role="switch"][aria-label="启用全局自动保活"]');
  await until(() => input.value === "18" && toggle.getAttribute("aria-checked") === "true", "the event policy to render after the edit ends");
  assert.equal(h.requests("automation.set").length, 0, "a cancelled edit never writes");
});

test("minimal redesign eliminates manual compaction and jargon while preserving guardrails and plain-Chinese flows", async () => {
  assert.doesNotMatch(sessionCardSource, /sessions\.compact|手动压缩上下文|租约 ID|时间锚点|最近探针覆盖率|minWheel/);
  assert.match(sessionCardSource, /保活时长（最长 8 小时）/);
  assert.match(sessionCardSource, /标记常驻/);
  assert.match(guideSource, /保活 · 压缩 · 续跑/);
  assert.match(guideSource, /多账号直切接力/);
  assert.doesNotMatch(guideSource, /:undo|400K|300K|手动压缩上下文/);
  assert.match(dashboardSource, /event\?\.type === "keepalive\.alert"/);
  assert.equal(RECEIPT_STATE.sent?.label, "已发送");
  assert.equal(RECEIPT_STATE.hit?.label, "命中");
  assert.equal(RECEIPT_STATE.miss?.label, "未命中");
  assert.equal(RECEIPT_STATE.unconfirmed?.label, "未确认");
  assert.doesNotMatch(dashboardViewSource, /providerTTL|80 分钟|已抑制官方通知|连续两次未命中|才会撤回|autoAllowWallet/);
  assert.match(dashboardViewSource, /临期趁热自动压缩/);
  assert.match(dashboardViewSource, /撞限自动续跑/);

  for (const reason of [
    "coverage_low", "tool_call", "output_exceeded", "unconfirmed", "probe_429",
    "quota_low", "wallet_unauthorized", "user_message", "account_switched", "expired",
  ]) {
    assert.ok(stopReasonLabel(reason).length > 0, `missing stop reason label for ${reason}`);
  }
  assert.ok(friendlyStopAlert("quota_low").includes("暂停保活"));
  assert.equal(friendlyStopAlert("user_message"), "");
  assert.equal(anchorSourceLabel("client_submit"), "客户端提交时刻");
  assert.equal(anchorSourceLabel("derived_step_end"), "步骤完成反推（估算）");
  assert.equal(walletStatusLabel("enabled", false), "已开启（默认不自动动用）");
  assert.equal(walletStatusLabel("enabled", true), "已开启（本租约已授权）");

  const pill = summarizePill("s1", {
    mode: "count",
    targetCount: 5,
    globalEnabled: false,
    effectiveEnabled: true,
    effectiveLimit: 5,
    usedCount: 1,
    state: "keeping_alive",
    statusLabel: "保活中",
    statusTone: "ok",
    untilAt: "2026-12-10T16:00:00Z",
  }, false);
  assert.equal(pill.text, "单次保活中");
  assert.equal(pill.tone, "ok");

  const pinnedPill = summarizePill("s1", {
    mode: "count",
    pinned: true,
    effectiveEnabled: true,
    state: "keeping_alive",
  }, false);
  assert.equal(pinnedPill.text, "常驻保活中");
});

test("lease dedup helpers reject stale live events with same mode and count but different lease identity or params", () => {
  const payload = { mode: "count", targetCount: 5, durationMinutes: 120, allowWallet: false, pinned: true };
  const rpcView = { mode: "count", targetCount: 5, leaseId: "lease_new", untilAt: "2026-12-10T16:00:00Z", allowWallet: false, pinned: true };
  assert.equal(
    matchesKeepAliveLeaseView({ mode: "count", targetCount: 5, leaseId: "lease_old", untilAt: "2026-12-10T14:00:00Z", allowWallet: false, pinned: true }, rpcView, payload),
    false,
  );
  assert.equal(
    matchesKeepAliveLeaseView({ mode: "count", targetCount: 5, leaseId: "lease_new", untilAt: "2026-12-10T16:00:00Z", allowWallet: false, pinned: false }, rpcView, payload),
    false,
  );
  assert.equal(
    matchesKeepAliveLeaseView({ mode: "count", targetCount: 5, leaseId: "lease_new", untilAt: "2026-12-10T16:00:00Z", allowWallet: false, pinned: true, usedCount: 1 }, rpcView, payload),
    true,
  );

  const req = { mode: "count", targetCount: 5, durationMinutes: 120, allowWallet: false, pinned: true, previousLeaseId: "lease_old", previousUntilAt: "2026-12-10T14:00:00Z" };
  assert.equal(matchesPendingKeepAliveConfirm(req, { mode: "count", targetCount: 5, leaseId: "lease_old", untilAt: "2026-12-10T14:00:00Z", pinned: true }), false);
  assert.equal(matchesPendingKeepAliveConfirm(req, { mode: "count", targetCount: 5, leaseId: "lease_new", untilAt: "2026-12-10T16:00:00Z", pinned: true }), true);
});

test("structured receipts format cleanly in formatter and plain-Chinese receipt card", async t => {
  const formatted = receiptUsage({
    kind: "idle_keepalive",
    state: "miss",
    leaseId: "lease_1234567890",
    origin: "keepalive_probe",
    anchorSource: "derived_step_end",
    anomaly: true,
    anomalyReason: "coverage_low",
    usage: { coverage: 0.325, output: 412, lateReconciled: true },
  });
  assert.match(formatted, /覆盖率 32\.5%/);
  assert.match(formatted, /输出 412 Token/);
  assert.match(formatted, /异常：缓存覆盖率低于 50%/);

  const h = dashboardHarness(t, { handle(action) {
    if (action === "cache.receipts") {
      return [{
        kind: "idle_keepalive",
        state: "miss",
        sessionId: "s-receipt",
        sessionTitle: "长上下文会话",
        note: "探针未达标",
        anomaly: true,
        anomalyReason: "output_exceeded",
        at: "2026-12-10T14:00:00Z",
      }];
    }
    return undefined;
  } });
  const dashboard = await h.dashboard();
  await until(() => dashboard.querySelectorAll(".ekdp-cg-receipt-note").map(n => n.textContent).join(" ").includes("探针未达标"));
  const noteEl = one(dashboard, ".ekdp-cg-receipt-note");
  assert.equal(noteEl.classList.contains("is-anomaly"), true);
  assert.match(noteEl.textContent, /探针输出超出保活预算/);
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

test("warm-only compaction switch and collapsed advanced protection controls commit valid patches", async t => {
  const h = dashboardHarness(t);
  const dashboard = await h.dashboard();
  const compactSwitch = one(dashboard, 'button[role="switch"][aria-label="启用临期趁热自动压缩"]');
  const minQuotaInput = one(dashboard, 'input[aria-label="低额度自动暂停线"]');
  const intervalInput = one(dashboard, 'input[aria-label="撞限恢复检查频率"]');
  await until(() => !compactSwitch.disabled && !minQuotaInput.disabled, "controls loaded");

  compactSwitch.click();
  await until(() => h.requests("automation.set").length === 1);
  assert.deepEqual(h.requests("automation.set")[0]?.params, {
    compaction: { enabled: true, warmOnly: true, pinnedOnly: true, idleMinutes: 25, contextThreshold: 60 },
  });

  // Out-of-bounds values must be rejected locally without sending automation.set.
  minQuotaInput.focus();
  minQuotaInput.value = "120";
  minQuotaInput.blur();
  intervalInput.focus();
  intervalInput.value = "5";
  intervalInput.blur();
  await sleep(30);
  assert.equal(h.requests("automation.set").length, 1, "out-of-bounds advanced controls must not commit");

  intervalInput.focus();
  intervalInput.value = "90";
  intervalInput.blur();
  await until(() => h.requests("automation.set").length === 2);
  assert.deepEqual(h.requests("automation.set")[1]?.params, { recovery: { intervalSeconds: 90 } });
});

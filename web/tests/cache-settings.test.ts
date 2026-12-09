import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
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

test("cache-guard policy writes wait for a loaded policy and are serialized", () => {
  assert.match(dashboardSource, /if \(lifecycle\.closed \|\| !state\.policyReady\) return Promise\.resolve\(\)/);
  assert.match(dashboardSource, /policyTail = policyTail\.then\(run\)/);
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

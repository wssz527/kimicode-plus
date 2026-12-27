import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { resetAccountVault, type AccountsState, type NativeHost } from "../src/native.js";
import type { PluginModule, SlotElement } from "../src/plugin-runtime/context.js";
import { createPluginRuntime } from "../src/plugin-runtime/runtime.js";
import { FakeDocument } from "./helpers/fake-dom.js";

const { formatQuotaSummary } = await import(new URL("../../../../plugins/accounts/renderer.js", import.meta.url).href) as {
  formatQuotaSummary(quota: Record<string, unknown> | null | undefined, now?: number): string;
};
const { relayQuotaFresh, relayCandidates, computeRelayWaitTarget, relayQuotaLabel } =
  await import(new URL("../../../../plugins/accounts-src/src/model/quota.js", import.meta.url).href) as {
    relayQuotaFresh(q: Record<string, unknown>, now: number, opts?: Record<string, unknown>): boolean;
    relayCandidates(state: Record<string, unknown>, now: number, opts?: Record<string, unknown>): Array<Record<string, unknown>>;
    computeRelayWaitTarget(state: Record<string, unknown>, now: number, opts?: Record<string, unknown>): Record<string, unknown>;
    relayQuotaLabel(candidate: Record<string, unknown>): string;
  };

test("account quota summaries keep missing and failed values unknown and surface new-plan / monthly / wallet fields", () => {
  assert.equal(formatQuotaSummary(null), "5小时：未知");
  assert.equal(formatQuotaSummary(undefined), "5小时：未知");
  assert.equal(formatQuotaSummary({ status: "unknown", error: "network_error" }), "5小时：未知（network_error）");
  assert.equal(formatQuotaSummary({ status: "auth_rejected" }), "令牌已失效，需要重新登录");
  assert.match(formatQuotaSummary({ status: "ok", limit5hUsed: 24.6, limit7dUsed: 71.2 }), /5小时 剩余 75%[\s\S]*每周 剩余 29%/);
  assert.equal(formatQuotaSummary({ status: "ok", limit5hUsed: 0 }), "上次读数（缺少读取时间） · 5小时 剩余 100%（已用 0%）");

  const newPlanSummary = formatQuotaSummary({
    status: "ok",
    limit5hUsed: 20,
    sevenDayApplicability: "not_applicable",
    limitMonthTotal: { key: "limit_month_total", status: "known", usedPercent: 30 },
    limitMonthCode: { key: "limit_month_code", status: "known", usedPercent: 10 },
    wallet: { present: true, status: "enabled", balanceCents: 1250, currency: "¥" },
  });
  assert.match(newPlanSummary, /5小时 剩余 80%/);
  assert.doesNotMatch(newPlanSummary, /每周/);
  assert.match(newPlanSummary, /月总 剩余 70%/);
  assert.match(newPlanSummary, /月Code 剩余 90%/);
  assert.match(newPlanSummary, /按量钱包：已开启（余额 ¥12\.50）/);
});

const checkedAt = "2026-12-10T12:00:00.000Z";
const quotaNow = Date.parse(checkedAt);
const reset5h = "2026-12-10T15:00:00.000Z";
const resetMonth = "2027-01-01T00:00:00.000Z";
const fiveHours = { status: "known", usedPercent: 20, resetAt: reset5h };
const monthTotal = { status: "known", usedRatio: 0.6, resetAt: resetMonth };
const noWeek = { status: "not_applicable", label: "每周窗口" };

function relayState(windows: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  const quota = { status: "ok", checkedAt, windows, ...extra };
  return { accounts: [{ id: "target", status: "ready", quota }] };
}

test("absent and inapplicable weekly limits neither block nor appear on 5h + monthly relay candidates", () => {
  const windows = { limit_5h: fiveHours, limit_month_total: monthTotal };
  for (const state of [
    relayState(windows),
    relayState({ ...windows, limit_7d: noWeek }),
    relayState(windows, { sevenDayApplicability: "not_applicable", limit7dUsed: 100 }),
  ]) {
    const quota = state.accounts[0]!.quota;
    assert.equal(relayQuotaFresh(quota, quotaNow), true);
    assert.equal(formatQuotaSummary(quota, quotaNow), "5小时 剩余 80%（已用 20%） · 月额度 剩余 40%（已用 60%）");
    for (const relay of [undefined, { candidates: [{ accountId: "target" }] }]) {
      const [candidate] = relayCandidates({ ...state, relay }, quotaNow);
      assert.ok(candidate);
      assert.equal(candidate.remaining7d, null);
      assert.equal(candidate.bottleneckWindow, "月额度");
      assert.equal(relayQuotaLabel(candidate), "5 小时剩余 80% · 月额度剩余 40%");
    }
  }
});

test("old OAuth keys preserve monthly total, Code subset and pressure without adding them together", () => {
  const state = relayState({ limit5h: fiveHours, monthTotal, monthCode: { status: "known", remainingPercent: 10 } });
  assert.equal(formatQuotaSummary(state.accounts[0]!.quota, quotaNow),
    "5小时 剩余 80%（已用 20%） · 月总 剩余 40%（已用 60%） · 月Code 剩余 10%（已用 90%）");
  const [candidate] = relayCandidates(state, quotaNow);
  assert.ok(candidate);
  assert.equal(candidate.bottleneckRemaining, 10);
  assert.equal(candidate.longTermPressureBucket, 3);
  assert.equal(relayQuotaLabel(candidate), "5 小时剩余 80% · 月总剩余 40% · 月Code剩余 10%");
  const only5h = relayState({ limit5h: fiveHours });
  assert.equal(formatQuotaSummary(only5h.accounts[0]!.quota, quotaNow), "5小时 剩余 80%（已用 20%）");
  assert.equal(relayCandidates(only5h, quotaNow).length, 1);
});

test("declared but unreadable weekly windows block relay without advertising a weekly meter", () => {
  const windows = { limit_5h: fiveHours, limit_month_total: monthTotal };
  for (const state of [
    relayState({ ...windows, limit_7d: { status: "unknown" } }),
    relayState({ ...windows }, { sevenDayApplicability: "known" }),
    relayState({ ...windows }, { sevenDayApplicability: "unknown", limit7dUsed: 30 }),
  ]) {
    const quota = state.accounts[0]!.quota;
    assert.doesNotMatch(formatQuotaSummary(quota), /每周/);
    assert.equal(relayQuotaFresh(quota, quotaNow), false);
    assert.deepEqual(relayCandidates(state, quotaNow), []);
    quota.windows.limit_5h = { ...fiveHours, usedPercent: 100 };
    assert.equal(computeRelayWaitTarget(state, quotaNow).known, false);
  }
});

test("a mixed snapshot cannot hide an expired or exhausted OAuth month behind a Code reading", () => {
  const canonical = { limit_5h: fiveHours, limit_month_total: monthTotal };
  const expired = relayState({ ...canonical, monthTotal: { ...monthTotal, usedRatio: 0.1, resetAt: checkedAt } });
  assert.equal(relayQuotaFresh(expired.accounts[0]!.quota, quotaNow), false);
  expired.accounts[0]!.quota.windows.limit_5h = { ...fiveHours, usedPercent: 100 };
  assert.equal(computeRelayWaitTarget(expired, quotaNow).known, false);
  const exhausted = { ...monthTotal, usedRatio: 1 };
  for (const windows of [{ ...canonical, monthTotal: exhausted }, { monthTotal: exhausted, ...canonical }]) {
    const state = relayState(windows, { limitMonthTotal: monthTotal });
    assert.equal(formatQuotaSummary(state.accounts[0]!.quota, quotaNow), "上次读数（窗口读数冲突，已按更紧值显示） · 5小时 剩余 80%（已用 20%） · 月额度 剩余 0%（已用 100%）");
    assert.deepEqual(relayCandidates(state, quotaNow), []);
    assert.equal(computeRelayWaitTarget(state, quotaNow).waitUntil, resetMonth);
  }
});

test("invalid stored percentages cannot turn into spendable quota or a predictable wait", () => {
  for (const invalid of [{ usedRatio: -0.1 }, { usedPercent: -1 }, { remainingPercent: -1 }, { remainingPercent: 110 }]) {
    const state = relayState({ limit5h: fiveHours, monthTotal, monthCode: { ...invalid, status: "known", resetAt: resetMonth } });
    assert.equal(relayQuotaFresh(state.accounts[0]!.quota, quotaNow), false);
    assert.deepEqual(relayCandidates(state, quotaNow), []);
    assert.equal(computeRelayWaitTarget(state, quotaNow).known, false);
    assert.match(formatQuotaSummary(state.accounts[0]!.quota), /月Code：未知/);
  }
});

test("relay honors the core decision even when a Code subset has a little quota left", () => {
  const state = relayState({ limit5h: fiveHours, monthTotal, monthCode: { ...monthTotal, usedRatio: 0.995 } });
  const waitTarget = { accountId: "target", known: true, waitUntil: resetMonth, blockingWindow: "limit_month_code" };
  for (const candidates of [[], [{ accountId: "other" }]]) {
    const blocked = { ...state, relay: { candidates, waitTarget } };
    assert.deepEqual(relayCandidates(blocked, quotaNow), []);
    assert.equal(computeRelayWaitTarget(blocked, quotaNow).blockingWindow, "月Code");
  }
});

test("relay honors core freshness but still requires a future reset", () => {
  const admitted = { candidates: [{ accountId: "target" }] };
  const old = relayState({ limit5h: fiveHours, monthTotal }, { checkedAt: new Date(quotaNow - 120_000).toISOString() });
  assert.equal(relayCandidates({ ...old, relay: admitted }, quotaNow).length, 1, "core freshness wins over the plugin refresh interval");
  const expired = relayState({ limit5h: fiveHours, monthTotal: { ...monthTotal, resetAt: checkedAt } });
  assert.deepEqual(relayCandidates({ ...expired, relay: admitted }, quotaNow), [], "an elapsed reset still requires a new read");
});

test("legacy fallback applies the same default work and cold-start requirement as the core", () => {
  const state = relayState({ limit5h: fiveHours, monthTotal, monthCode: { ...monthTotal, usedRatio: 0.99 } });
  assert.deepEqual(relayCandidates(state, quotaNow), []);
  assert.equal(computeRelayWaitTarget(state, quotaNow).blockingWindow, "月Code");
  const edge = relayState({ limit5h: fiveHours, monthTotal, monthCode: { ...monthTotal, usedRatio: 0.985 } });
  assert.equal(relayCandidates(edge, quotaNow).length, 1);
  assert.equal(computeRelayWaitTarget(edge, quotaNow).known, false);
  assert.equal(computeRelayWaitTarget({ ...state, currentAccountId: "target" }, quotaNow).known, false);
});

test("relay does not fabricate a wait target after an explicit core refusal or invalid local evidence", () => {
  const exhausted = { limit5h: fiveHours, monthTotal: { ...monthTotal, usedRatio: 1 } };
  const state = relayState(exhausted);
  const declined = { known: false, reason: "needs refresh" };
  assert.deepEqual(computeRelayWaitTarget({ ...state, relay: { candidates: [], waitTarget: declined } }, quotaNow), declined);
});

test("local relay waits require a fresh observation and a usable wallet status", () => {
  const exhausted = { limit5h: fiveHours, monthTotal: { ...monthTotal, usedRatio: 1 } };
  for (const extra of [
    { checkedAt: new Date(quotaNow - 120_000).toISOString() },
    { wallet: { status: "" } },
    { wallet: { status: "disabled", observedAt: new Date(quotaNow - 120_000).toISOString() } },
  ]) {
    assert.equal(computeRelayWaitTarget(relayState(exhausted, extra), quotaNow).known, false);
  }
});

test("real weekly windows stay visible and enforce remaining quota under canonical and legacy keys", () => {
  for (const key of ["limit_7d", "limit7d", "weekly"]) {
    const week = { status: "known", usedPercent: 35 };
    const state = relayState({ limit_5h: fiveHours, [key]: week }, { sevenDayApplicability: "known" });
    assert.match(formatQuotaSummary(state.accounts[0]!.quota), /每周 剩余 65%/);
    const [candidate] = relayCandidates(state, quotaNow);
    assert.ok(candidate);
    assert.match(relayQuotaLabel(candidate), /每周剩余 65%/);
    week.usedPercent = 100;
    assert.deepEqual(relayCandidates(state, quotaNow), []);
  }
});

test("wait targets follow the exhausted 5h, monthly or Code window and ignore absent or inapplicable weeks", () => {
  const exhausted5h = { ...fiveHours, usedPercent: 100 };
  const exhaustedMonth = { ...monthTotal, usedRatio: 1 };
  for (const [windows, waitUntil, blockingWindow] of [
    [{ limit_5h: exhausted5h, limit_month_total: monthTotal }, reset5h, "5小时"],
    [{ limit_5h: fiveHours, limit_month_total: exhaustedMonth, limit_7d: noWeek }, resetMonth, "月额度"],
    [{ limit5h: exhausted5h, monthTotal, monthCode: exhaustedMonth }, resetMonth, "月Code"],
  ] as const) {
    const state = relayState(windows);
    assert.deepEqual(relayCandidates(state, quotaNow), []);
    const wait = computeRelayWaitTarget(state, quotaNow);
    assert.equal(wait.waitUntil, waitUntil);
    assert.equal(wait.blockingWindow, blockingWindow);
  }
});

test("server wait targets retain their timestamp and translate older OAuth keys for the relay card", () => {
  const state = relayState({ limit5h: fiveHours, monthTotal: { ...monthTotal, usedRatio: 1 } });
  const waitTarget = { accountId: "target", known: true, waitUntil: resetMonth, blockingWindow: "monthTotal" };
  assert.deepEqual(computeRelayWaitTarget({ ...state, relay: { waitTarget } }, quotaNow),
    { ...waitTarget, blockingWindow: "月额度" });
  const oldWeek = { ...waitTarget, blockingWindow: "每周窗口" };
  assert.equal(computeRelayWaitTarget({ ...state, waitTarget: oldWeek }, quotaNow).blockingWindow, "");
});

test("multi-window quota model handles 7d not_applicable, monthly exhaustion fail-closed, expired reset, wallet guard, ranking, and waitTarget", () => {
  const now = Date.parse("2026-12-10T12:00:00Z");
  const freshAt = "2026-12-10T11:59:30Z";
  const future5h = "2026-12-10T15:00:00Z";
  const futureMonth = "2026-12-31T00:00:00Z";

  // New-plan clean account without 7d is NOT rejected.
  const newPlanQuota = {
    status: "ok",
    checkedAt: freshAt,
    limit5hUsed: 25,
    limit5hReset: future5h,
    sevenDayApplicability: "not_applicable",
    limitMonthTotal: { key: "limit_month_total", status: "known", usedPercent: 40, resetAt: futureMonth },
    windows: {
      limit_5h: { key: "limit_5h", status: "known", usedPercent: 25, resetAt: future5h },
      limit_7d: { key: "limit_7d", status: "not_applicable" },
      limit_month_total: { key: "limit_month_total", status: "known", usedPercent: 40, resetAt: futureMonth },
    },
    wallet: { present: true, status: "disabled" },
  };
  assert.equal(relayQuotaFresh(newPlanQuota, now), true);

  // Unknown 7d, unrecognized window != known, expired resetAt, status != ok, and unauthorized/unknown wallet fail closed.
  assert.equal(relayQuotaFresh({ ...newPlanQuota, status: "unknown" }, now), false);
  assert.equal(relayQuotaFresh({ ...newPlanQuota, sevenDayApplicability: "unknown" }, now), false);
  assert.equal(relayQuotaFresh({
    ...newPlanQuota,
    windows: { ...newPlanQuota.windows, vendor_burst: { key: "vendor_burst", status: "unknown" } },
  }, now), false);
  assert.equal(relayQuotaFresh({
    ...newPlanQuota,
    windows: { ...newPlanQuota.windows, limit_5h: { key: "limit_5h", status: "known", usedPercent: 25, resetAt: "2026-12-10T12:00:00Z" } },
  }, now), false);
  assert.equal(relayQuotaFresh({ ...newPlanQuota, wallet: { present: true, status: "unknown" } }, now), false);
  assert.equal(relayQuotaFresh({ ...newPlanQuota, wallet: { present: true, status: "enabled" } }, now), false);
  assert.equal(relayQuotaFresh({ ...newPlanQuota, wallet: { present: true, status: "enabled" } }, now, { allowWallet: true }), true);

  // Monthly exhausted fails closed in relayCandidates; lexicographic ordering prefers lower priority & pressure bucket.
  const stateObj = {
    currentAccountId: "src",
    accounts: [
      { id: "src", userId: "u-src", current: true, status: "ready", credentialSaved: true, quota: newPlanQuota },
      {
        id: "month-exhausted",
        userId: "u-m",
        status: "ready",
        credentialSaved: true,
        quota: {
          ...newPlanQuota,
          limitMonthTotal: { key: "limit_month_total", status: "known", usedPercent: 100, resetAt: futureMonth },
          windows: {
            ...newPlanQuota.windows,
            limit_month_total: { key: "limit_month_total", status: "known", usedPercent: 100, resetAt: futureMonth },
          },
        },
      },
      {
        id: "b-low-pressure",
        userId: "u-b",
        priority: 1,
        status: "ready",
        credentialSaved: true,
        quota: newPlanQuota,
      },
      {
        id: "a-high-priority",
        userId: "u-a",
        priority: 0,
        status: "ready",
        credentialSaved: true,
        quota: {
          ...newPlanQuota,
          limitMonthTotal: { key: "limit_month_total", status: "known", usedPercent: 60, resetAt: futureMonth },
          windows: {
            ...newPlanQuota.windows,
            limit_month_total: { key: "limit_month_total", status: "known", usedPercent: 60, resetAt: futureMonth },
          },
        },
      },
    ],
  };
  const cands = relayCandidates(stateObj, now);
  assert.deepEqual(cands.map(c => (c.account as { id: string }).id), ["a-high-priority", "b-low-pressure"]);

  // Wait target computes min_i max_w t_{i,w} when all accounts are unavailable.
  const exhaustedState = {
    currentAccountId: "src",
    accounts: [
      {
        id: "acc-slow",
        userId: "u-slow",
        label: "慢恢复号",
        status: "ready",
        credentialSaved: true,
        quota: {
          status: "ok",
          checkedAt: freshAt,
          sevenDayApplicability: "not_applicable",
          windows: {
            limit_5h: { key: "limit_5h", label: "5小时", status: "known", usedPercent: 100, resetAt: "2026-12-10T14:00:00Z" },
            limit_month_total: { key: "limit_month_total", label: "月总", status: "known", usedPercent: 100, resetAt: "2026-12-20T00:00:00Z" },
          },
          wallet: { present: true, status: "disabled" },
        },
      },
      {
        id: "acc-fast",
        userId: "u-fast",
        label: "快恢复号",
        status: "ready",
        credentialSaved: true,
        quota: {
          status: "ok",
          checkedAt: freshAt,
          sevenDayApplicability: "not_applicable",
          windows: {
            limit_5h: { key: "limit_5h", label: "5小时", status: "known", usedPercent: 100, resetAt: "2026-12-10T16:00:00Z" },
            limit_month_total: { key: "limit_month_total", label: "月总", status: "known", usedPercent: 10, resetAt: "2026-12-30T00:00:00Z" },
          },
          wallet: { present: true, status: "disabled" },
        },
      },
      {
        id: "acc-auth-rejected",
        userId: "u-bad",
        status: "relogin_required",
        credentialSaved: true,
        quota: { status: "auth_rejected" },
      },
    ],
  };
  const wt = computeRelayWaitTarget(exhaustedState, now);
  assert.equal(wt.known, true);
  assert.equal(wt.accountId, "acc-fast");
  assert.equal(wt.waitUntil, "2026-12-10T16:00:00.000Z");
  assert.equal(wt.blockingWindow, "5小时");
});

test("the active accounts plugin keeps busy-session force and queued switch choices", () => {
  const source = readFileSync("../plugins/accounts-src/src/ui/common.js", "utf8");
  assert.equal(source.includes("已拒绝立即切换"), false, "copy should warn instead of hard-refusing");
  assert.ok(source.includes("个会话正在运行"));
  assert.ok(source.includes("仍然立即切换"));
  assert.ok(source.includes("空闲后自动切换"));
  const controller = readFileSync("../plugins/accounts-src/src/state/quick-switch.js", "utf8");
  assert.match(controller, /if \(force\) payload\.force = true;\s*else if \(waitUntilIdle\) payload\.waitUntilIdle = true;/);
  const active = readFileSync("../plugins/accounts/renderer.js", "utf8");
  assert.ok(active.includes('body.dataset.ekdpAccPreflight = "true"'));
  assert.ok(active.includes('"accounts.switch", payload'));
});

test("account switch auth-refresh event bus stays intact in renderer.js while built-in account UI is retired", () => {
  const surface = readFileSync("src/components/SettingsSurface.tsx", "utf8");
  const catalog = readFileSync("src/lib/pluginCatalog.ts", "utf8");
  assert.equal(surface.includes("AccountsManagerSection"), false, "KimiCode+ should not embed AccountsManagerSection");
  assert.equal(surface.includes("AccountSettingsSection"), false, "KimiCode+ should not embed retired AccountSettingsSection");
  assert.ok(surface.includes('openSettings("plugins-ekd")'), "KimiCode+ settings should guide users to Plugins -> KimiCode+");
  assert.ok(catalog.includes("kimicode-plus.accounts"), "KimiCode+ catalog should include the kimicode-plus.accounts plugin");
  const renderer = readFileSync("../internal/desktop/assets/renderer.js", "utf8");
  assert.ok(renderer.includes("refreshOfficialAuth"), "global auth refresh handler must stay intact for account switch events");
  assert.ok(renderer.includes("ekd:account-switched"), "global ekd:account-switched event bus must stay intact");
  assert.equal(renderer.includes("syncAccountMenu"), false, "built-in user-menu account injection should be retired");
  assert.equal(renderer.includes("account-switch-modal"), false, "built-in account-switch-modal surface should be retired");
  assert.equal(renderer.includes("refreshAccountsCache"), false, "built-in accounts.list cache polling should be retired");
});

test("resetAccountVault asks the core for an explicit confirmed reset", async () => {
  const calls: Array<{ action: string; payload: unknown }> = [];
  const host = {
    request: async (action: string, payload?: unknown) => {
      calls.push({ action, payload });
      return {} as never;
    },
  } as unknown as NativeHost;

  await resetAccountVault(host);

  assert.deepEqual(calls, [{ action: "accounts.resetVault", payload: { confirm: true } }]);
});

test("AccountsState carries optional OS key store fields for old and new cores", () => {
  const state: AccountsState = {
    vaultUnlocked: true,
    vaultOsKeychain: true,
    vaultOsKeychainAvailable: true,
    vaultOsKeychainBackend: "MACOS_KEYCHAIN",
    legacyPasswordVault: false,
    signedIn: true,
    accounts: [],
    cliRunning: false,
  };
  assert.equal(state.vaultOsKeychain, true);
  assert.equal(state.vaultOsKeychainBackend, "MACOS_KEYCHAIN");
  assert.equal(state.legacyPasswordVault, false);

  const legacy: AccountsState = { vaultUnlocked: false, signedIn: false, accounts: [], cliRunning: false };
  assert.equal(legacy.vaultOsKeychain, undefined);
  assert.equal(legacy.vaultOsKeychainAvailable, undefined);
  assert.equal(legacy.legacyPasswordVault, undefined);
});

test("the trusted settings vault auto-unlock and two-step reset stay available without plugin access", () => {
  const surface = readFileSync("src/components/SettingsSurface.tsx", "utf8");
  const parsed = ts.createSourceFile("SettingsSurface.tsx", surface, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const names = new Set(["describeCredentialVault", "normalizeVaultResponse", "normalizeAccountsVaultState", "CredentialVaultSection"]);
  const snippet = parsed.statements
    .filter((statement): statement is ts.FunctionDeclaration => ts.isFunctionDeclaration(statement) && names.has(statement.name?.text ?? ""))
    .map(statement => statement.getText(parsed))
    .join("\n");
  const { outputText } = ts.transpileModule(snippet, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React } });
  const exports = {} as {
    CredentialVaultSection: React.ComponentType<{ host: object; initialStatus?: Record<string, unknown> | null }>;
  };
  new Function("exports", "React", "useCallback", "useEffect", "useState", "useRef", "features", "resetAccountVault", "errorText", outputText)(
    exports,
    React,
    React.useCallback,
    React.useEffect,
    React.useState, React.useRef,
    { vault: async () => ({}), unlock: async () => ({}) },
    async () => ({}),
    (error: unknown) => String(error),
  );
  const render = (initialStatus: Record<string, unknown>) => renderToStaticMarkup(React.createElement(exports.CredentialVaultSection, {
    host: { request: async () => ({}), subscribe: () => () => {} },
    initialStatus,
  }));
  const unlocked = render({ unlocked: true, osKeychain: true, osKeychainAvailable: true, osKeychainBackend: "MACOS_KEYCHAIN", legacyPasswordVault: false });
  assert.ok(unlocked.includes("macOS 钥匙串自动保管，无需额外密码"));
  assert.equal(unlocked.includes("data-ekd-vault-password"), false);
  assert.equal(unlocked.includes("data-ekd-vault-reset"), false);
  const legacy = render({ unlocked: false, osKeychain: false, osKeychainAvailable: true, legacyPasswordVault: true });
  assert.ok(legacy.includes("忘记密码，重置凭据库"));
  const reset = readFileSync("src/components/SettingsSurface.tsx", "utf8");
  assert.ok(reset.includes("不会让你退出当前官方 Kimi 账号"));
  assert.ok(reset.includes("确认重置凭据库"));
  assert.ok(reset.includes("resetAccountVault(host)"));
  assert.ok(legacy.includes('data-ekd-vault-unlock="true"'));
  assert.ok(legacy.includes("忘记密码，重置凭据库"));
  assert.equal(legacy.includes('data-ekd-vault-reset="confirm"'), false);
});

test("Stage 3 re-review Medium #5: accounts plugin mounts account-menu switcher under ui:floating, triggers switch flow, refreshes on events, and cleans up", async () => {
  const manifest = JSON.parse(readFileSync("../plugins/accounts/plugin.json", "utf8")) as {
    id: string;
    version: string;
    apiVersion: number;
    capabilities: string[];
  };
  assert.ok(manifest.capabilities.includes("ui:floating"), "accounts plugin must reuse existing ui:floating grant");
  assert.equal(
    manifest.capabilities.includes("ui:account-menu"),
    false,
    "must not introduce any undeclared ui:account-menu capability",
  );

  const pluginModule = (await import(pathToFileURL(resolve("..", "plugins/accounts/renderer.js")).href)) as PluginModule;

  const doc = new FakeDocument();
  const userMenu = doc.createElement("div");
  userMenu.className = "user-menu";
  const nativeSep = doc.createElement("div");
  nativeSep.className = "ui-menu-sep";
  userMenu.append(nativeSep);
  doc.body.append(userMenu);

  let accountMenuEnabled = true;
  let accountList: Array<Record<string, unknown>> = [
    { id: "acc-1", label: "主账号", nickname: "主账号", current: true, status: "active", plan: "Pro" },
    { id: "acc-2", label: "备用号", nickname: "备用号", current: false, status: "active", plan: "Team" },
    { id: "acc-3", label: "过期号", nickname: "过期号", current: false, status: "relogin_required" },
  ];
  const pendingEvents: Array<{ sequence: number; scope: string; value: unknown }> = [];
  let seq = 0;
  const actionCalls: Array<{ action: string; params: Record<string, unknown> }> = [];
  let escapeDispatched = 0;
  doc.addEventListener("keydown", evt => {
    if (evt.key === "Escape") escapeDispatched += 1;
  });

  const prevKeyboardEvent = (globalThis as { KeyboardEvent?: unknown }).KeyboardEvent;
  (globalThis as { KeyboardEvent?: unknown }).KeyboardEvent = class FakeKeyboardEvent {
    type: string;
    key: string;
    bubbles: boolean;
    constructor(type: string, init?: { key?: string; bubbles?: boolean }) {
      this.type = type;
      this.key = init?.key ?? "";
      this.bubbles = Boolean(init?.bubbles);
    }
  };

  const runtime = createPluginRuntime({
    document: doc as unknown as Document,
    slots: {
      "account-menu": () => (accountMenuEnabled && userMenu.isConnected ? (userMenu as unknown as SlotElement) : null),
    },
    async request(path, body) {
      const action = path.replace(/^\/plugin-runtime\//, "");
      const params = ((body as { params?: Record<string, unknown> })?.params ?? {}) as Record<string, unknown>;
      if (action === "events.poll") {
        const after = Number(params.after ?? 0);
        const batch = pendingEvents.filter(e => e.sequence > after);
        if (batch.length > 0) {
          return { value: { events: batch, next: batch[batch.length - 1]!.sequence } };
        }
        await new Promise(resolve => setTimeout(resolve, 15));
        const nextBatch = pendingEvents.filter(e => e.sequence > after);
        return { value: { events: nextBatch, next: nextBatch.length ? nextBatch[nextBatch.length - 1]!.sequence : after } };
      }
      actionCalls.push({ action, params });
      if (action === "accounts.list") {
        return { value: { vaultUnlocked: true, signedIn: true, accounts: accountList, cliRunning: false } };
      }
      if (action === "accounts.switchPreflight") {
        return {
          value: {
            vaultUnlocked: true,
            requiresLogin: false,
            canForceSwitch: true,
            target: { id: "acc-2", label: "备用号", nickname: "备用号", status: "active" },
            busySessions: [{ id: "sess-1", title: "重构任务", reason: "运行中" }],
            warnings: ["切换后新消息将使用目标账号额度"],
          },
        };
      }
      if (action === "accounts.switch") {
        accountList = accountList.map(acc => ({ ...acc, current: acc.id === params.id }));
        return { value: { switched: true, account: accountList.find(acc => acc.id === params.id), sessionsCount: 2 } };
      }
      return { value: { ok: true } };
    },
  });

  try {
    await runtime.activate(pluginModule, {
      id: manifest.id,
      version: manifest.version,
      apiVersion: manifest.apiVersion,
      revision: 1,
      granted: manifest.capabilities,
      token: "tok-accounts-menu",
    });

    for (let i = 0; i < 30 && !userMenu.querySelector("[data-ekdp-account-menu]"); i += 1) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }

    const group = userMenu.querySelector("[data-ekdp-account-menu]");
    assert.ok(group, "account-menu group must render inside .user-menu");
    assert.ok(group!.querySelector(".ui-menu-sep"), "must render native separator .ui-menu-sep");
    assert.equal(group!.querySelector(".ekdp-acc-menu-title")?.textContent, "切换账号");
    const items = group!.querySelectorAll(".ekdp-acc-menu-item");
    assert.equal(items.length, 3);
    assert.equal(items[0]!.querySelector(".ekdp-acc-menu-name")?.textContent, "主账号");
    assert.equal(items[0]!.querySelector(".ekdp-acc-menu-check")?.textContent, "✓");
    assert.equal(items[1]!.querySelector(".ekdp-acc-menu-name")?.textContent, "备用号");
    assert.equal(items[1]!.querySelector(".ekdp-acc-menu-meta")?.textContent, "Team");
    assert.equal(items[2]!.querySelector(".ekdp-acc-menu-meta")?.textContent, "需重登");

    // Clicking a non-current account dispatches Escape and runs switchPreflight + busy modal -> accounts.switch.
    items[1]!.click();
    assert.equal(escapeDispatched, 1, "clicking account menu item should dismiss native menu via Escape");
    for (let i = 0; i < 30 && !actionCalls.some(c => c.action === "accounts.switchPreflight"); i += 1) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    const preflightCall = actionCalls.find(c => c.action === "accounts.switchPreflight");
    assert.equal(preflightCall?.params?.id, "acc-2");

    const readText = (node: { textContent: string; children: Array<{ textContent: string; children?: unknown[] }> }): string =>
      node.textContent + node.children.map(child => readText(child as typeof node)).join("");
    for (let i = 0; i < 30 && !doc.body.querySelector("[data-ekdp-acc-preflight]"); i += 1) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    const modalButtons = doc.body.querySelectorAll("[data-ekdp-acc-quick-switch] button");
    const forceBtn = modalButtons.find(btn => readText(btn).includes("仍然立即切换"));
    assert.ok(forceBtn, "busy preflight modal must offer switch confirmation button");
    forceBtn!.click();
    for (let i = 0; i < 30 && !actionCalls.some(c => c.action === "accounts.switch"); i += 1) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    const switchCall = actionCalls.find(c => c.action === "accounts.switch");
    assert.equal(switchCall?.params?.id, "acc-2");

    // Empty account list via accounts event clears menu group (no empty separator/header).
    accountList = [];
    pendingEvents.push({ sequence: ++seq, scope: "accounts", value: { type: "accounts.changed" } });
    for (let i = 0; i < 40 && userMenu.querySelector("[data-ekdp-account-menu]"); i += 1) {
      await new Promise(resolve => setTimeout(resolve, 15));
    }
    assert.equal(userMenu.querySelector("[data-ekdp-account-menu]"), null, "empty account list must not render empty group");

    // Restore list via accounts event -> live re-renders in open .user-menu.
    accountList = [{ id: "acc-2", label: "备用号", current: true, status: "active" }];
    pendingEvents.push({ sequence: ++seq, scope: "accounts", value: { type: "accounts.changed" } });
    for (let i = 0; i < 40 && !userMenu.querySelector("[data-ekdp-account-menu]"); i += 1) {
      await new Promise(resolve => setTimeout(resolve, 15));
    }
    assert.ok(userMenu.querySelector("[data-ekdp-account-menu]"), "accounts event must refresh open account-menu");

    // Disabling dom.account_menu removes slot container completely (no fallback probing).
    accountMenuEnabled = false;
    runtime.syncSlots("account-menu");
    assert.equal(userMenu.querySelectorAll(".ekdp-slot-account-menu").length, 0);
    assert.equal(userMenu.querySelectorAll("[data-ekdp-account-menu]").length, 0);

    // Re-enable dom.account_menu then deactivate plugin -> zero residue in .user-menu.
    accountMenuEnabled = true;
    runtime.syncSlots("account-menu");
    for (let i = 0; i < 30 && !userMenu.querySelector("[data-ekdp-account-menu]"); i += 1) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.equal(userMenu.querySelectorAll(".ekdp-slot-account-menu").length, 1);
    runtime.deactivate(manifest.id);
    assert.equal(userMenu.querySelectorAll(".ekdp-slot-account-menu").length, 0);
    assert.equal(userMenu.querySelectorAll("[data-ekdp-account-menu]").length, 0);
    assert.equal(userMenu.children.length, 1, "native .user-menu children must remain clean after plugin deactivation");
  } finally {
    runtime.dispose();
    if (prevKeyboardEvent === undefined) delete (globalThis as { KeyboardEvent?: unknown }).KeyboardEvent;
    else (globalThis as { KeyboardEvent?: unknown }).KeyboardEvent = prevKeyboardEvent;
  }
});


test("relay rejects future evidence even after core admission and marks stale readings", () => {
  const future = new Date(quotaNow + 3600_000).toISOString();
  const quota = relayState({ limit_5h: fiveHours }).accounts[0]!.quota;
  for (const invalid of [
    { ...quota, checkedAt: future },
    { ...quota, windows: { limit_5h: { ...fiveHours, observedAt: future } } },
    { ...quota, wallet: { status: "disabled", observedAt: future } },
    { ...quota, windows: { limit_5h: { ...fiveHours, remainingPercent: 5 } } },
  ]) {
    for (const coreAdmitted of [false, true]) assert.equal(relayQuotaFresh(invalid, quotaNow, { coreAdmitted }), false);
  }
  assert.match(formatQuotaSummary({ ...quota, checkedAt: future }, quotaNow), /上次读数.*未来/);
  assert.match(formatQuotaSummary(quota, quotaNow + 61_000), /上次读数.*过期.*剩余 80%/);
  assert.match(formatQuotaSummary(quota, Date.parse(reset5h)), /已过重置时间/);
});

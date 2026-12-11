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
  formatQuotaSummary(quota: Record<string, unknown> | null | undefined): string;
};

test("account quota summaries keep missing and failed values unknown and surface new-plan / monthly / wallet fields", () => {
  assert.equal(formatQuotaSummary(null), "5小时：未知 · 每周：未知");
  assert.equal(formatQuotaSummary(undefined), "5小时：未知 · 每周：未知");
  assert.match(formatQuotaSummary({ status: "unknown", error: "network_error" }), /5小时：未知 · 每周：未知/);
  assert.equal(formatQuotaSummary({ status: "auth_rejected" }), "令牌已失效，需要重新登录");
  assert.match(formatQuotaSummary({ status: "ok", limit5hUsed: 24.6, limit7dUsed: 71.2 }), /5小时 剩余 75%[\s\S]*每周 剩余 29%/);
  assert.match(formatQuotaSummary({ status: "ok", limit5hUsed: 0, limit7dUsed: undefined }), /5小时 剩余 100%[\s\S]*每周：未知/);

  const newPlanSummary = formatQuotaSummary({
    status: "ok",
    limit5hUsed: 20,
    sevenDayApplicability: "not_applicable",
    limitMonthTotal: { key: "limit_month_total", status: "known", usedPercent: 30 },
    limitMonthCode: { key: "limit_month_code", status: "known", usedPercent: 10 },
    wallet: { present: true, status: "enabled", balanceCents: 1250, currency: "¥" },
  });
  assert.match(newPlanSummary, /5小时 剩余 80%/);
  assert.match(newPlanSummary, /每周：不适用/);
  assert.match(newPlanSummary, /月总 剩余 70%/);
  assert.match(newPlanSummary, /月Code 剩余 90%/);
  assert.match(newPlanSummary, /按量钱包：已开启（余额 ¥12\.50）/);
});

test("multi-window quota model handles 7d not_applicable, monthly exhaustion fail-closed, expired reset, wallet guard, ranking, and waitTarget", async () => {
  const {
    relayQuotaFresh,
    relayCandidates,
    computeRelayWaitTarget,
  } = await import(new URL("../../../../plugins/accounts-src/src/model/quota.js", import.meta.url).href) as {
    relayQuotaFresh(q: Record<string, unknown>, now: number, opts?: Record<string, unknown>): boolean;
    relayCandidates(state: Record<string, unknown>, now: number, opts?: Record<string, unknown>): Array<Record<string, unknown>>;
    computeRelayWaitTarget(state: Record<string, unknown>, now: number, opts?: Record<string, unknown>): Record<string, unknown>;
  };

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
  assert.ok(source.includes("个会话仍在运行中"));
  assert.ok(source.includes("仍然立即切换"));
  assert.ok(source.includes("排队等待空闲后切号"));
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
  new Function("exports", "React", "useCallback", "useEffect", "useState", "features", "resetAccountVault", "errorText", outputText)(
    exports,
    React,
    React.useCallback,
    React.useEffect,
    React.useState,
    { vault: async () => ({}), unlock: async () => ({}) },
    async () => ({}),
    (error: unknown) => String(error),
  );
  const render = (initialStatus: Record<string, unknown>) => renderToStaticMarkup(React.createElement(exports.CredentialVaultSection, {
    host: { request: async () => ({}), subscribe: () => () => {} },
    initialStatus,
  }));
  const unlocked = render({ unlocked: true, osKeychain: true, osKeychainAvailable: true, osKeychainBackend: "MACOS_KEYCHAIN", legacyPasswordVault: false });
  assert.ok(unlocked.includes("已通过系统钥匙串自动解锁（macOS 钥匙串）"));
  assert.equal(unlocked.includes("data-ekd-vault-password"), false);
  assert.equal(unlocked.includes("data-ekd-vault-reset"), false);
  const legacy = render({ unlocked: false, osKeychain: false, osKeychainAvailable: true, legacyPasswordVault: true });
  assert.ok(legacy.includes("忘记密码，重置凭据库"));
  const reset = readFileSync("src/components/SettingsSurface.tsx", "utf8");
  assert.ok(reset.includes("不会退出当前官方 Kimi 登录"));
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

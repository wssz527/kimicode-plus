import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import {
  formatAccountQuotaLine,
  listAccounts,
  preflightAccountSwitch,
  resetAccountVault,
  switchAccount,
  type AccountsState,
  type NativeHost,
} from "../src/native.js";
import type { PluginModule, SlotElement } from "../src/plugin-runtime/context.js";
import { createPluginRuntime } from "../src/plugin-runtime/runtime.js";
import { FakeDocument } from "./helpers/fake-dom.js";

test("formatAccountQuotaLine never fabricates 0% on missing or failed quota", () => {
  assert.equal(formatAccountQuotaLine(null), "5小时：未知 · 每周：未知");
  assert.equal(formatAccountQuotaLine(undefined), "5小时：未知 · 每周：未知");
  assert.equal(formatAccountQuotaLine({ status: "unknown", error: "network_error" }), "5小时：未知 · 每周：未知");
  assert.equal(formatAccountQuotaLine({ status: "auth_rejected" }), "令牌已失效，需要重新登录");
  assert.equal(formatAccountQuotaLine({ status: "ok", limit5hUsed: 24.6, limit7dUsed: 71.2 }), "5小时 25% · 每周 71%");
  assert.equal(formatAccountQuotaLine({ status: "ok", limit5hUsed: 0, limit7dUsed: undefined }), "5小时 0% · 每周：未知");
});

test("account action wrappers send exact action names and payloads", async () => {
  const calls: { action: string; payload: unknown }[] = [];
  const host = {
    request: async (action: string, payload?: unknown) => {
      calls.push({ action, payload });
      return {} as never;
    },
  } as unknown as NativeHost;

  await listAccounts(host, true);
  await preflightAccountSwitch(host, "acc_1", "managed:kimi-code/k2.8");
  await switchAccount(host, "acc_1", true);
  await switchAccount(host, "acc_1", false, true);

  assert.deepEqual(calls, [
    { action: "accounts.list", payload: { refreshQuota: true } },
    { action: "accounts.switchPreflight", payload: { id: "acc_1", activeModel: "managed:kimi-code/k2.8" } },
    { action: "accounts.switch", payload: { id: "acc_1", waitUntilIdle: true } },
    { action: "accounts.switch", payload: { id: "acc_1", force: true } },
  ]);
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
  const calls: { action: string; payload: unknown }[] = [];
  const host = {
    request: async (action: string, payload?: unknown) => {
      calls.push({ action, payload });
      return {} as never;
    },
  } as unknown as NativeHost;

  await resetAccountVault(host);

  // The core refuses a reset without confirm:true, so the wrapper must send it.
  assert.deepEqual(calls, [{ action: "accounts.resetVault", payload: { confirm: true } }]);
});

test("AccountsState carries the OS key store fields the vault reports", () => {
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

  // A core that predates OS key management answers without these fields; the
  // panel must not treat that as "no key store" or crash on the missing keys.
  const legacy: AccountsState = { vaultUnlocked: false, signedIn: false, accounts: [], cliRunning: false };
  assert.equal(legacy.vaultOsKeychain, undefined);
  assert.equal(legacy.vaultOsKeychainAvailable, undefined);
  assert.equal(legacy.legacyPasswordVault, undefined);
});

test("the accounts section hides the password prompt once the OS vault auto-unlocks", () => {
  const section = readFileSync("src/components/AccountsSection.tsx", "utf8");
  // Unlocked: only a calm status line, never the password form.
  assert.ok(section.includes("state.vaultUnlocked && state.vaultOsKeychain"), "no OS-managed unlocked branch");
  assert.ok(section.includes("由 macOS 钥匙串自动解锁"), "macOS keychain hint missing");
  assert.ok(section.includes("由 Windows DPAPI 自动解锁"), "Windows DPAPI hint missing");
  assert.ok(section.includes("系统凭据库已自动解锁"), "generic key store hint missing");
  // The unlock form stays keyed on a locked vault alone.
  assert.ok(section.includes("{state && !state.vaultUnlocked ? ("), "the unlock form must only render while locked");
});

test("a forgotten legacy vault password can be reset in two steps and says what is lost", () => {
  const section = readFileSync("src/components/AccountsSection.tsx", "utf8");
  assert.ok(section.includes("检测到旧版密码保护的凭据库"), "the legacy vault is not explained");
  assert.ok(section.includes("解锁并转为自动托管"), "the migrating unlock action is missing");
  assert.ok(section.includes("忘记密码，重置凭据库"), "the reset entry is missing");
  assert.ok(section.includes("确认重置凭据库"), "the second confirmation step is missing");
  assert.ok(section.includes("resetAccountVault(host)"), "the reset does not go through the host action");
  assert.ok(section.includes("已重置并切换为系统自动托管"), "a successful reset is not confirmed");
  // The copy must be honest about the destructive part and the untouched login.
  assert.ok(section.includes("不会让你退出当前官方"), "the copy does not say the official login survives");
  assert.ok(section.includes("state.legacyPasswordVault || state.vaultOsKeychainAvailable"), "both legacy markers should offer the reset");
});

test("busy sessions warn without deadlocking and offer both wait and force switch", () => {
  const section = readFileSync("src/components/AccountsSection.tsx", "utf8");
  assert.equal(section.includes("已拒绝立即切换"), false, "copy should warn instead of hard-refusing");
  assert.ok(section.includes("以下会话仍在运行中"), "busy session warning heading missing");
  assert.ok(section.includes("仍然立即切换"), "force switch button missing in confirm dialog");
  assert.ok(section.includes("等完成后自动切换"), "wait-until-idle option should remain available");
  assert.ok(section.includes('data-ekd-account-force-switch="true"'), "force switch hook missing");
  assert.ok(section.includes('data-ekd-account-force-pending="true"'), "pending banner immediate switch hook missing");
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

  const pluginModule = (await import(
    pathToFileURL(resolve("..", "plugins/accounts/renderer.js")).href
  )) as PluginModule;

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

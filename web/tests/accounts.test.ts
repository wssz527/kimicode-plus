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

test("account quota summaries keep missing and failed values unknown", () => {
  assert.equal(formatQuotaSummary(null), "5小时：未知 · 每周：未知");
  assert.equal(formatQuotaSummary(undefined), "5小时：未知 · 每周：未知");
  assert.match(formatQuotaSummary({ status: "unknown", error: "network_error" }), /5小时：未知 · 每周：未知/);
  assert.equal(formatQuotaSummary({ status: "auth_rejected" }), "令牌已失效，需要重新登录");
  assert.match(formatQuotaSummary({ status: "ok", limit5hUsed: 24.6, limit7dUsed: 71.2 }), /5小时 剩余 75%[\s\S]*每周 剩余 29%/);
  assert.match(formatQuotaSummary({ status: "ok", limit5hUsed: 0, limit7dUsed: undefined }), /5小时 剩余 100%[\s\S]*每周：未知/);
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

test("accounts plugin mounts the native menu switcher and cleans up", async () => {
  const manifest = JSON.parse(readFileSync("../plugins/accounts/plugin.json", "utf8")) as {
    id: string;
    version: string;
    apiVersion: number;
    capabilities: string[];
  };
  assert.ok(manifest.capabilities.includes("ui:floating"), "accounts plugin must reuse existing ui:floating grant");
  assert.equal(manifest.capabilities.includes("ui:account-menu"), false);

  const pluginModule = (await import(pathToFileURL(resolve("..", "plugins/accounts/renderer.js")).href)) as PluginModule;
  const doc = new FakeDocument();
  const userMenu = doc.createElement("div");
  userMenu.className = "user-menu";
  userMenu.append(doc.createElement("div"));
  doc.body.append(userMenu);
  const pendingEvents: Array<{ sequence: number; scope: string; value: unknown }> = [];
  const actionCalls: Array<{ action: string; params: Record<string, unknown> }> = [];
  let sequence = 0;
  const runtime = createPluginRuntime({
    document: doc as unknown as Document,
    slots: { "account-menu": () => userMenu as unknown as SlotElement },
    async request(path, body) {
      const action = path.replace(/^\/plugin-runtime\//, "");
      const params = ((body as { params?: Record<string, unknown> })?.params ?? {}) as Record<string, unknown>;
      if (action === "events.poll") {
        const after = Number(params.after ?? 0);
        const events = pendingEvents.filter(event => event.sequence > after);
        return { value: { events, next: events.at(-1)?.sequence ?? after } };
      }
      actionCalls.push({ action, params });
      if (action === "accounts.list") return { value: { vaultUnlocked: true, signedIn: true, accounts: [{ id: "a", label: "A", current: true }], cliRunning: false } };
      if (action === "accounts.switchPreflight") return { value: { target: { id: "b", label: "B" }, vaultUnlocked: true, canForceSwitch: true, busySessions: [{ id: "s", title: "运行中" }] } };
      if (action === "accounts.switch") return { value: { switched: true } };
      return { value: {} };
    },
  });
  try {
    await runtime.activate(pluginModule, { id: manifest.id, version: manifest.version, apiVersion: manifest.apiVersion, revision: 1, granted: manifest.capabilities, token: "tok" });
    const deadline = Date.now() + 2000;
    while (!userMenu.querySelector("[data-ekdp-account-menu]") && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(userMenu.querySelector("[data-ekdp-account-menu]"));
    runtime.deactivate(manifest.id);
    assert.equal(userMenu.querySelector("[data-ekdp-account-menu]"), null);
  } finally {
    runtime.dispose();
  }
});

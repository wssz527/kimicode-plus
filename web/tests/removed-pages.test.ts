import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync, readFileSync } from "node:fs";

const source = (path: string) => readFileSync(path, "utf8");

test("the retired standalone workbench and management pages are gone", () => {
  for (const path of [
    "index.html",
    "vite.config.ts",
    "src/main.tsx",
    "src/App.tsx",
    "src/AppShell.tsx",
    "src/auth.tsx",
    "src/PairingScreen.tsx",
    "src/routes.ts",
    "src/host.ts",
    "src/pages/BrowserPage.tsx",
    "src/pages/ChatPage.tsx",
    "src/pages/HomePage.tsx",
    "src/pages/OverviewPage.tsx",
    "src/pages/PluginsPage.tsx",
    "src/pages/SettingsPage.tsx",
    "src/pages/UsagePage.tsx",
    "src/pages/WorkspacePage.tsx",
    "src/pages/ModelsPage.tsx",
    "src/pages/CredentialsPage.tsx",
    "src/pages/HandoffPage.tsx",
    "src/components/ManagementWindow.tsx",
    "src/components/ProviderDiscovery.tsx",
    "src/components/PublicCatalogImport.tsx",
    "src/components/AccountsSection.tsx",
    "src/components/CacheSettings.tsx",
    "src/components/ModelSelect.tsx",
    "src/components/NativeSettings.tsx",
    "src/components/SessionKeepAliveMenu.tsx",
    "src/components/UsageImport.tsx",
    "src/lib/attachments.ts",
    "src/lib/contract.ts",
    "src/lib/importFile.ts",
    "src/lib/models.ts",
    "src/lib/usage.ts",
    "src/styles/app.css",
    "src/styles/cache-settings.css",
    "src/styles/native-settings.css",
    "src/styles/pages.css",
    "src/styles/session-keepalive.css",
  ]) {
    assert.equal(existsSync(path), false, `${path} should be deleted`);
  }
  const packageJson = JSON.parse(source("package.json")) as { scripts: Record<string, string> };
  for (const script of ["dev", "build", "preview"]) {
    assert.equal(packageJson.scripts[script], undefined, `legacy npm ${script} script should be removed`);
  }
  for (const script of ["typecheck", "test", "build:renderer", "build:host", "build:sdk"]) {
    assert.ok(packageJson.scripts[script], `production ${script} script must remain`);
  }
});

test("the host bridge no longer opens or whitelists a management window", () => {
  const bootstrap = source("../internal/desktop/assets/bootstrap.js");
  assert.equal(bootstrap.includes("window.openManagement"), false, "bootstrap still exposes the window action");
  assert.equal(bootstrap.includes("managementPaths"), false, "bootstrap still whitelists management routes");
  assert.equal(bootstrap.includes("'management'"), false, "bootstrap still binds a management surface");
  const renderer = source("../internal/desktop/assets/renderer.js");
  assert.equal(renderer.includes("'management'"), false, "renderer still mounts the management surface");
});

test("retired management, task-bridge and chat API methods stay absent", () => {
  for (const [path, needle] of [
    ["src/api.ts", '"/tasks"'],
    ["src/api.ts", '"/tasks/preview"'],
    ["src/api.ts", '"/web-targets"'],
    ["src/api.ts", '"/attachments"'],
    ["src/api.ts", "webTargets:"],
    ["src/native.ts", "openManagement"],
    ["src/native.ts", "managementPaths"],
    ["src/host-entry.tsx", "ManagementWindow"],
    ["src/components/SettingsSurface.tsx", "独立窗口"],
    ["src/components/PluginSettings.tsx", "../AppShell"],
  ] as const) {
    assert.equal(source(path).includes(needle), false, `${path} still mentions ${needle}`);
  }
  const bridgeSource = source("src/plugin-runtime/bridge.ts");
  assert.ok(bridgeSource.includes('"handoff.preview"'), "planner handoff.preview capability must remain");
  assert.ok(bridgeSource.includes('"handoff.commit"'), "planner handoff.commit capability must remain");
  assert.ok(source("src/components/SettingsSurface.tsx").includes('module.id !== "bridge"'));
});

test("agent-config leaves subagent model selection to the native settings and keeps runtime limits", () => {
  const pool = source("../plugins/agent-config-src/src/ui/pool-section.js");
  const entry = source("../plugins/agent-config-src/src/entry/renderer.js");
  assert.equal(pool.includes("模型别名"), false, "the free-text model fallback is back");
  assert.equal(pool.includes("子代理模型池"), false, "legacy subagent model pool UI must stay removed");
  assert.equal(entry.includes('mountSettingsSlot("agent-subagent"'), false, "agent-subagent slot must not be mounted");
  assert.ok(entry.includes('mountSettingsSlot("agent-permissions"'), "permissions slot must remain mounted");
  assert.ok(pool.includes("timeoutText") && pool.includes("stepsText"), "timeout and max steps limits must remain");
});

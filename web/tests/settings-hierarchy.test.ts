import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import {
  evaluateDOMContracts,
  findOfficialSettingsPanel,
  findOfficialSettingsSection,
  hasActiveSettingsSubpage,
  resolveSettingsFallbacks,
} from "../src/plugin-runtime/contracts.js";
import { actionAllowed } from "../src/plugin-runtime/bridge.js";
import { acquireSidebarCollapse } from "../src/host/slot-engine.js";
import { FakeDocument } from "./helpers/fake-dom.js";

const source = (path: string) => readFileSync(path, "utf8");

test("KimiCode+ settings tab is slimmed to diagnostics, safe mode, quick catalog entry, collapsible advanced diagnostics, and fallbacks", () => {
  const surface = source("src/components/SettingsSurface.tsx");
  assert.equal(surface.includes("CacheSettingsSurface"), false, "built-in CacheSettingsSurface should be retired");
  assert.equal(surface.includes("<CacheSettings"), false, "built-in CacheSettings should be retired from core settings");
  assert.equal(surface.includes("<NativeSettings"), false, "built-in NativeSettings should be retired from core settings");
  assert.equal(surface.includes("AccountsManagerSection"), false, "built-in AccountsManagerSection should be retired from core settings");
  assert.equal(surface.includes("const SECTIONS"), false, "5-row secondary list should be removed");
  assert.equal(surface.includes("Kimi Code 配置"), false, "native config entry should live in official agent tab");
  assert.equal(surface.includes("附加功能"), false, "addons entry should live in plugins catalog");
  assert.equal(surface.includes("Monitor 与故障隔离"), false, "outdated Monitor copy should be removed");
  assert.equal(surface.includes("缓存与额度"), false, "cache section should be named 缓存与用量");
  assert.equal(surface.includes("OFFICIAL_PLUGIN_GUIDES"), false, "hardcoded 4-card plugin guide list must be removed");
  assert.equal(surface.includes("data-ekd-official-plugin-guide"), false, "hardcoded plugin guide block must be removed");
  assert.equal(surface.includes("展开插件管理"), false, "inline nested plugin manager toggle must be removed");
  assert.equal(surface.includes("LabSettingsSection"), false, "lab section must not be imported or rendered");

  assert.equal(surface.includes('data-ekd-section="cache"'), false, "cache is provided on demand by kimicode-plus.cache-guard");
  assert.equal(surface.includes('data-ekd-section="plugins"'), false, "enhanced plugins mount into the official 插件 tab");
  assert.ok(surface.includes('data-ekd-section="diagnostics"'));
  assert.ok(surface.includes('data-ekd-safe-mode-section="true"'));
  assert.ok(surface.includes('data-ekd-hostui-section="true"'));
  assert.ok(surface.includes('data-ekd-advanced-diagnostics="true"'), "advanced diagnostics must be collapsed inside 高级与排查 details");
  assert.ok(surface.includes("<strong>高级与排查</strong>"));
  assert.ok(surface.includes("<strong>界面热更新包</strong>"));
  assert.ok(surface.includes('label="随 Kimi Code 启动自动接入"'), "auto-attach must use Toggle control");
  assert.ok(surface.includes('data-ekd-section="entries"'));
  assert.ok(surface.includes(">状态与诊断<"));
  assert.ok(surface.includes(">功能入口<"));
  assert.ok(surface.includes('data-ekd-entry-summary="true"'));
  assert.ok(surface.includes('where: "插件 → KimiCode+"'), "entry summary must point directly to 插件 → KimiCode+");
  assert.equal(surface.includes('label: "实验室"'), false, "lab entry must be removed from settings summary");
});

test("SettingsWindow renders a slot fallback only for a disabled settings probe", () => {
  const surface = source("src/components/SettingsSurface.tsx");
  const parsed = ts.createSourceFile("SettingsSurface.tsx", surface, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const component = parsed.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === "SettingsWindow");
  assert.ok(component);
  const { outputText } = ts.transpileModule(component.getText(parsed), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React },
  });
  const { SettingsWindow } = new Function("React", "resolveSettingsFallbacks", `
    const exports = {};
    const { useCallback, useEffect, useRef, useState } = React;
    const DiagnosticsSection = () => null, MultiSessionSetting = () => null;
    const CredentialVaultSection = DiagnosticsSection, FallbackNotice = DiagnosticsSection, PluginsSettingsSection = DiagnosticsSection;
    const FEATURE_ENTRIES = [];
    ${outputText}
    return exports;
  `)(React, resolveSettingsFallbacks) as { SettingsWindow: React.ComponentType<{ host: object; initialContracts: { probes: Array<{ id: string; status: string }> } }> };

  const render = (id: string, status: string) => renderToStaticMarkup(React.createElement(SettingsWindow, {
    host: {},
    initialContracts: { probes: [{ id, status }] },
  }));
  const fallback = /data-ekd-settings-slot-fallback="true"/;
  assert.doesNotMatch(render("dom.settings_account", "available"), fallback);
  assert.doesNotMatch(render("dom.settings_account", "untested"), fallback);
  assert.doesNotMatch(render("dom.settings_providers", "disabled"), fallback);
  assert.match(render("dom.settings_account", "disabled"), fallback);
  assert.match(render("dom.settings_lab", "disabled"), fallback);
});

test("enhanced plugins keep the 增强插件 name, mount into the official plugins tab, keep session layout in core settings, and retire lab injection", () => {
  const pluginSettings = source("src/components/PluginSettings.tsx");
  const pluginCatalog = source("src/lib/pluginCatalog.ts");
  assert.ok(pluginSettings.includes("返回增强插件"));
  assert.ok(pluginSettings.includes("安装本地增强插件"));
  assert.ok(pluginSettings.includes("启用增强插件"));
  assert.ok(pluginSettings.includes("停用增强插件"));
  assert.equal(pluginSettings.includes("PLANNER_PLUGIN_ID"), false, "planner must no longer be filtered out of plugins catalog");
  assert.ok(pluginCatalog.includes('"kimicode-plus.planner"'), "planner must be included in catalog metadata");
  assert.doesNotMatch(pluginCatalog, /multi-session|builtin-feature/);
  assert.match(source("src/components/SettingsSurface.tsx"), /<Toggle label="会话并排"/);
  assert.ok(pluginSettings.includes('data-ekd-official-catalog="true"'), "official plugin catalog grid must be rendered");
  assert.equal(pluginSettings.includes("返回插件列表"), false);
  assert.equal(pluginSettings.includes("还没有插件"), false);
  assert.equal(pluginSettings.includes("安装本地插件"), false);
  for (const outdated of ["预装", "内置副本", "私有存储", "先检查签名", "待校验签名"]) {
    assert.equal(pluginSettings.includes(outdated), false, `PluginSettings.tsx must not retain outdated copy: ${outdated}`);
  }

  const credentials = source("src/components/PluginCredentials.tsx");
  assert.equal(credentials.includes("重新安装这个增强插件并勾选对应能力"), false);

  const officialSections = source("src/components/OfficialSettingsSections.tsx");
  assert.equal(officialSections.includes("LabSettingsSection"), false, "LabSettingsSection must be removed");
  assert.equal(officialSections.includes("AccountsManagerSection"), false, "retired AccountsManagerSection must not be imported");

  const hostEntry = source("src/host-entry.tsx");
  assert.equal(hostEntry.includes("settings-lab"), false, "host-entry must not mount settings-lab");

  const slotEngine = source("src/host/slot-engine.ts");
  assert.equal(slotEngine.includes("settings-lab"), false, "slot-engine must not inject into official lab tab");
  assert.equal(slotEngine.includes("添加同屏会话"), false, "slot-engine must unify label to 会话并排");
  assert.ok(slotEngine.includes("请先在 KimiCode+ 设置中开启「会话并排」"));
  assert.ok(slotEngine.includes("title: '会话并排'"));

  const renderer = source("../internal/desktop/assets/renderer.js");
  assert.match(renderer, /findOfficialSettingsPanel\(\s*document,\s*['"]plugins['"]\s*\)/, "enhanced plugins mount into the official 插件 tab");
  assert.ok(renderer.includes("data-ekd-plugins-tab"), "official plugins toolbar should receive a dedicated KimiCode+ segmented tab");
  assert.ok(renderer.includes("settings-plugins"));
  assert.ok(renderer.includes("hasCacheSettingsSlot"), "cache settings tab must be dynamically driven by cache settings-slot plugins");
  assert.ok(renderer.includes("缓存与用量"));
  assert.ok(renderer.includes(".upd-pill") || renderer.includes("upd-pill"));
  assert.ok(renderer.includes("officialPluginsTabPending"), "plugins-ekd navigation must survive the official panel transition");
  for (const retired of [
    "settings-cache",
    "settings-account",
    "settings-agent-permissions",
    "settings-agent-subagent",
    "account-switch-modal",
    "session-keepalive-menu",
    "syncAccountMenu",
    "syncSessionInfoKeepAlive",
    "legacySurfaces",
  ]) {
    assert.equal(renderer.includes(retired), false, `renderer.js must not retain retired built-in surface ${retired}`);
  }
  const kct = source("../plugins/kct/renderer.js");
  assert.ok(kct.includes('ctx.ui.openSettings("plugins-ekd")'), "KCT settings must open the enhanced section in the official plugins tab");
  assert.ok(pluginSettings.includes('name === "net:https"'), "the broad HTTPS grant needs accurate consent copy");
  assert.ok(pluginSettings.includes("访问任意公网 HTTPS 服务"));
});

test("the active host keeps the enhanced plugins name and mount point without a standalone shell", () => {
  assert.equal(existsSync("src/AppShell.tsx"), false);
  assert.equal(existsSync("src/routes.ts"), false);
  assert.ok(source("src/host-entry.tsx").includes('surface === "settings-plugins"'));
  assert.ok(source("src/components/PluginSettings.tsx").includes("返回增强插件"));
  assert.ok(source("src/components/PluginSettings.tsx").includes('data-ekd-official-catalog="true"'));
});

test("resolveSettingsFallbacks activates only disabled official tab probes and keeps KimiCode+ fallback copy", () => {
  const healthy = resolveSettingsFallbacks([
    { id: "dom.settings_account", status: "available" },
    { id: "dom.settings_agent", status: "untested" },
    { id: "dom.settings_plugins", status: "available" },
    { id: "dom.settings_lab", status: "available" },
  ]);
  assert.equal(healthy.account, null);
  assert.equal(healthy.agent, null);
  assert.equal(healthy.plugins, null);
  assert.equal(healthy.lab, null);

  const degraded = resolveSettingsFallbacks([
    { id: "dom.settings_account", status: "disabled", reason: "账户页结构变化" },
    { id: "dom.settings_agent", status: "available" },
    { id: "dom.settings_plugins", status: "disabled", reason: "插件页结构变化" },
    { id: "dom.settings_lab", status: "disabled", reason: "实验室页结构变化" },
  ]);
  assert.equal(degraded.account?.reason, "账户页结构变化");
  assert.equal(degraded.agent, null);
  assert.equal(degraded.plugins?.reason, "插件页结构变化");
  assert.equal(degraded.lab?.reason, "实验室页结构变化");

  const officialSections = source("src/components/OfficialSettingsSections.tsx");
  assert.ok(officialSections.includes("官方页面结构已变，暂时显示在这里"));
  assert.ok(officialSections.includes("export function PluginsSettingsSection"), "enhanced plugins need a mount point for the official 插件 tab");
  assert.equal(officialSections.includes("export function LabSettingsSection"), false, "lab injection section is retired");
  const surface = source("src/components/SettingsSurface.tsx");
  assert.ok(surface.includes('data-ekd-fallback="account"'));
  assert.ok(surface.includes('data-ekd-fallback="agent"'));
  assert.ok(surface.includes('data-ekd-fallback="plugins"'));
  assert.equal(surface.includes('data-ekd-fallback="lab"'), false, "lab fallback section is retired");
  assert.ok(surface.includes("<PluginsSettingsSection"));
});

test("findOfficialSettingsPanel ignores hidden v-show panels and locates official agent sections", () => {
  const doc = new FakeDocument();
  const dialog = doc.createElement("div");
  dialog.className = "settings-dialog";
  dialog.setAttribute("role", "dialog");

  const list = doc.createElement("div");
  list.className = "settings-tab-list";
  list.setAttribute("role", "tablist");
  for (const [id, label] of [
    ["general", "通用"],
    ["account", "账户"],
    ["agent", "智能体与会话"],
    ["lab", "实验室"],
  ]) {
    const tab = doc.createElement("button");
    tab.className = id === "agent" ? "tab on" : "tab";
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-selected", id === "agent" ? "true" : "false");
    const span = doc.createElement("span");
    span.textContent = label;
    tab.append(span);
    list.append(tab);
  }

  const region = doc.createElement("section");
  region.className = "settings-region";
  const body = doc.createElement("div");
  body.className = "body";

  // Hidden general panel (appears FIRST in DOM, matching 1.3.7 v-show order)
  // Include a nested .panel-sections child to prove hidden ancestors exclude descendants.
  const generalPanel = doc.createElement("section");
  generalPanel.className = "panel";
  generalPanel.setAttribute("style", "display: none;");
  generalPanel.setAttribute("data-panel", "general");
  const generalNested = doc.createElement("div");
  generalNested.className = "panel-sections";
  generalPanel.append(generalNested);
  body.append(generalPanel);

  // Hidden account panel
  const accountPanel = doc.createElement("section");
  accountPanel.className = "panel";
  accountPanel.setAttribute("style", "display: none;");
  accountPanel.setAttribute("data-panel", "account");
  body.append(accountPanel);

  // Visible agent panel with official sections
  const agentPanel = doc.createElement("section");
  agentPanel.className = "panel";
  agentPanel.setAttribute("data-panel", "agent");
  const defaultsSec = doc.createElement("section");
  defaultsSec.className = "sec";
  const defaultsH3 = doc.createElement("h3");
  defaultsH3.className = "sec-title";
  defaultsH3.textContent = "Agent 默认值";
  defaultsSec.append(defaultsH3);

  const subagentSec = doc.createElement("section");
  subagentSec.className = "sec";
  const subagentH3 = doc.createElement("h3");
  subagentH3.className = "sec-title";
  subagentH3.textContent = "子智能体";
  subagentSec.append(subagentH3);

  agentPanel.append(defaultsSec, subagentSec);
  body.append(agentPanel);

  // Hidden lab panel
  const labPanel = doc.createElement("section");
  labPanel.className = "panel";
  labPanel.setAttribute("style", "display: none;");
  labPanel.setAttribute("data-panel", "lab");
  body.append(labPanel);

  region.append(body);
  dialog.append(list, region);
  doc.body.append(dialog);

  const resolved = findOfficialSettingsPanel(doc as unknown as Document, "agent");
  assert.equal(resolved, agentPanel, "must return visible agent panel, not hidden general panel");
  assert.equal(
    findOfficialSettingsSection(agentPanel as unknown as Element, doc as unknown as Document, "settings.agentDefaults"),
    defaultsSec,
  );
  assert.equal(
    findOfficialSettingsSection(agentPanel as unknown as Element, doc as unknown as Document, "settings.secondaryModelSection"),
    subagentSec,
  );

  const evaluation = evaluateDOMContracts(doc as unknown as Document);
  assert.equal(evaluation.byId["dom.settings_agent"]?.status, "available");
});

test("embedded plugin settings space actions from list, align row status columns, and explain unverified host versions", () => {
  const pluginSurfacesCss = source("src/styles/plugin-surfaces.css");
  assert.match(pluginSurfacesCss, /\.ekds-plugins\s*\{[^}]*display:\s*flex[^}]*flex-direction:\s*column[^}]*gap:\s*14px/s);

  const surface = source("src/components/SettingsSurface.tsx");
  assert.ok(surface.includes("自动兼容"));
  assert.ok(surface.includes("无需额外操作"));
});

test("KCT migration panel always queries migration status and surfaces reappeared standalone loader even when enabled", () => {
  const pluginSettings = source("src/components/PluginSettings.tsx");
  assert.ok(pluginSettings.includes("<KctMigrationPanel pluginEnabled={current.enabled}"));
  assert.equal(
    pluginSettings.includes('<KctMigrationPanel show={!current.enabled || current.state === "BLOCKED"}'),
    false,
    "KctMigrationPanel must not be hidden solely because the plugin is enabled",
  );
  assert.ok(pluginSettings.includes("resolveKctMigrationView"));
  assert.ok(pluginSettings.includes("bindKctMigrationReload"));
  assert.ok(pluginSettings.includes("重新检测到独立版 KCT"));
  const panelBlock = pluginSettings.slice(
    pluginSettings.indexOf("function KctMigrationPanel("),
    pluginSettings.indexOf("function MonitorMigrationPanel("),
  );
  assert.ok(panelBlock.includes("bindKctMigrationReload(window, document, report.reload)"));
  assert.ok(panelBlock.includes("[pluginEnabled, report.reload]"));
  const recheckMatches = panelBlock.match(/ActionButton variant="quiet" onClick=\{report\.reload\}[^>]*>\s*重新检测\s*<\/ActionButton>/g) ?? [];
  assert.equal(recheckMatches.length, 2, "both confirm and migrated cards must expose a quiet 重新检测 action");
});

test("PluginSettingsPanel binds mountSettings to version, updatedAt, and capabilities", () => {
  const pluginSettings = source("src/components/PluginSettings.tsx");
  const panelBlock = pluginSettings.slice(
    pluginSettings.indexOf("function PluginSettingsPanel("),
    pluginSettings.indexOf("function resolveKctMigrationView("),
  );
  assert.ok(panelBlock.includes("version: plugin.version"));
  assert.ok(panelBlock.includes("updatedAt: plugin.updatedAt"));
  assert.ok(panelBlock.includes("capabilities: plugin.capabilities"));
  assert.ok(panelBlock.includes('(plugin.capabilities ?? []).join(",")'));
  assert.ok(panelBlock.includes("[plugin.id, plugin.version, plugin.updatedAt, capabilitiesKey, retrySeq]"));
  assert.ok(panelBlock.includes('code === "PLUGIN_REVISION_MISMATCH"'));
  assert.ok(panelBlock.includes("bridge.subscribe(() =>"));
  assert.ok(panelBlock.includes("if (!latest || !latest.enabled)"));
  assert.ok(panelBlock.includes("sawDisabled = true;"));
  assert.ok(panelBlock.includes("if (lastTriggeredRev === latestRev) return;"));
  assert.ok(panelBlock.includes('if (!sawDisabled || stateRef.current !== "failed") return;'));
  assert.ok(pluginSettings.includes('host?.subscribe("plugins"'));
  assert.ok(pluginSettings.includes("pluginHostBridge()?.subscribe?.("));
  assert.ok(pluginSettings.includes("<PluginSettingsPanel plugin={current} onRevisionMismatch={() => plugins.reload()} />"));
});

test("1.5.0 agent settings nested wrappers and SettingsSubpage avoid misplaced or leaked injected sections", () => {
  const doc = new FakeDocument();
  const dialog = doc.createElement("div");
  dialog.className = "settings-dialog";
  dialog.setAttribute("role", "dialog");
  const list = doc.createElement("div");
  list.className = "settings-tab-list";
  list.setAttribute("role", "tablist");
  const tab = doc.createElement("button");
  tab.className = "tab on";
  tab.setAttribute("role", "tab");
  tab.setAttribute("aria-selected", "true");
  tab.textContent = "智能体与会话";
  list.append(tab);
  const region = doc.createElement("section");
  region.className = "settings-region";
  const body = doc.createElement("div");
  body.className = "body";

  // 1.5.0 wraps Agent Defaults and Subagents inside v-show divs next to GlobalAgentsMdSetting
  const agentPanel = doc.createElement("section");
  agentPanel.className = "panel";
  const defaultsWrap = doc.createElement("div");
  const defaultsSec = doc.createElement("section");
  defaultsSec.className = "sec";
  const defaultsTitle = doc.createElement("h3");
  defaultsTitle.className = "sec-title";
  defaultsTitle.textContent = "Agent 默认值";
  defaultsSec.append(defaultsTitle);
  defaultsWrap.append(defaultsSec);

  const subagentWrap = doc.createElement("div");
  const subagentSec = doc.createElement("section");
  subagentSec.className = "sec";
  const subagentTitle = doc.createElement("h3");
  subagentTitle.className = "sec-title";
  subagentTitle.textContent = "子智能体";
  subagentSec.append(subagentTitle);
  subagentWrap.append(subagentSec);

  agentPanel.append(defaultsWrap, subagentWrap);
  body.append(agentPanel);
  region.append(body);
  dialog.append(list, region);
  doc.body.append(dialog);

  assert.equal(findOfficialSettingsPanel(doc as unknown as Document, "agent"), agentPanel);
  assert.equal(findOfficialSettingsSection(agentPanel as unknown as Element, doc as unknown as Document, "settings.agentDefaults"), defaultsSec);
  assert.equal(findOfficialSettingsSection(agentPanel as unknown as Element, doc as unknown as Document, "settings.secondaryModelSection"), subagentSec);
  assert.equal(hasActiveSettingsSubpage(agentPanel as unknown as Element), false);

  // Opening Global AGENTS.md subpage hides both wrapper divs and renders .settings-subpage
  defaultsWrap.setAttribute("style", "display: none;");
  subagentWrap.setAttribute("style", "display: none;");
  const subpage = doc.createElement("section");
  subpage.className = "settings-subpage";
  agentPanel.append(subpage);

  assert.equal(hasActiveSettingsSubpage(agentPanel as unknown as Element), true);
  assert.equal(findOfficialSettingsSection(agentPanel as unknown as Element, doc as unknown as Document, "settings.agentDefaults"), null);
  assert.equal(findOfficialSettingsSection(agentPanel as unknown as Element, doc as unknown as Document, "settings.secondaryModelSection"), null);
  assert.equal(evaluateDOMContracts(doc as unknown as Document).byId["dom.settings_agent"]?.status, "available");

  // Renderer keeps relative insertion inside wrapper container, avoids subpages,
  // and collapses/expands the sidebar via findSidebarToggleButton.
  const renderer = source("../internal/desktop/assets/renderer.js");
  assert.ok(renderer.includes("panel.contains(placement.anchor)"));
  assert.ok(renderer.includes("module.hasActiveSettingsSubpage("));
  assert.ok(renderer.includes("module.findSidebarToggleButton("));
  const sidebarActions: string[] = [];
  const sidebarState = { sidebarRefs: 0, sidebarCollapsed: null as boolean | null };
  const releaseSidebar = acquireSidebarCollapse(
    sidebarState,
    {
      findSidebarToggleButton(_doc: Document, action: "collapse" | "expand") {
        return { click() { sidebarActions.push(action); } } as unknown as HTMLElement;
      },
    },
    doc as unknown as Document,
  );
  releaseSidebar();
  assert.deepEqual(sidebarActions, ["collapse", "expand"]);
});

test("Stage 3 Medium #7: SettingsSurface exposes trusted credential vault unlock, migration, and two-step reset without exposing accounts.resetVault to plugins", () => {
  const surface = source("src/components/SettingsSurface.tsx");
  assert.ok(surface.includes('data-ekd-vault-section="true"'), "SettingsSurface must expose trusted vault section anchor");
  assert.ok(surface.includes(">安全与凭据保险库<"), "SettingsSurface must include 安全与凭据保险库 heading");
  assert.ok(surface.includes("resetAccountVault(host)"), "two-step reset must invoke trusted host resetAccountVault");

  // Transpile and render CredentialVaultSection directly to verify real markup across all vault states.
  const parsed = ts.createSourceFile("SettingsSurface.tsx", surface, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const keepNames = new Set([
    "describeCredentialVault",
    "normalizeVaultResponse",
    "normalizeAccountsVaultState",
    "CredentialVaultSection",
  ]);
  const snippet = parsed.statements
    .filter((stmt): stmt is ts.FunctionDeclaration => ts.isFunctionDeclaration(stmt) && keepNames.has(stmt.name?.text ?? ""))
    .map(stmt => stmt.getText(parsed))
    .join("\n");
  const { outputText } = ts.transpileModule(snippet, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
    },
  });
  const mod = {} as {
    describeCredentialVault(status: Record<string, unknown> | null): Record<string, unknown>;
    CredentialVaultSection: React.ComponentType<{
      host: { request: () => Promise<unknown>; subscribe: () => () => void };
      initialStatus?: Record<string, unknown> | null;
    }>;
  };
  const fakeHost = { request: async () => ({}), subscribe: () => () => {} };
  new Function(
    "exports",
    "React",
    "useCallback",
    "useEffect",
    "useState",
    "features",
    "resetAccountVault",
    "useRef",
    "errorText",
    outputText,
  )(
    mod,
    React,
    React.useCallback,
    React.useEffect,
    React.useState,
    { vault: async () => ({}), unlock: async () => ({}) },
    async () => ({}),
    React.useRef,
    (err: unknown) => String(err),
  );

  // 1) Auto-unlocked via OS keychain: concise non-intrusive status only.
  const osHtml = renderToStaticMarkup(
    React.createElement(mod.CredentialVaultSection, {
      host: fakeHost,
      initialStatus: {
        unlocked: true,
        osKeychain: true,
        osKeychainAvailable: true,
        osKeychainBackend: "MACOS_KEYCHAIN",
        legacyPasswordVault: false,
      },
    }),
  );
  assert.ok(osHtml.includes("macOS 钥匙串自动保管，无需额外密码"));
  assert.ok(osHtml.includes('data-ekd-vault-status="os-unlocked"'));
  assert.equal(osHtml.includes("data-ekd-vault-password"), false, "auto-unlocked vault must not prompt for password");
  assert.equal(osHtml.includes("data-ekd-vault-reset"), false, "auto-unlocked vault must not show reset prompt");

  // 2) Locked legacy manual password vault with OS keychain available: one combined action and a collapsed recovery entry.
  const lockedHtml = renderToStaticMarkup(
    React.createElement(mod.CredentialVaultSection, {
      host: fakeHost,
      initialStatus: {
        unlocked: false,
        osKeychain: false,
        osKeychainAvailable: true,
        osKeychainBackend: "MACOS_KEYCHAIN",
        legacyPasswordVault: true,
      },
    }),
  );
  assert.ok(lockedHtml.includes('data-ekd-vault-status="locked"'));
  assert.ok(lockedHtml.includes('data-ekd-vault-password="true"'));
  assert.ok(lockedHtml.includes('data-ekd-vault-unlock="true"'));
  assert.ok(!lockedHtml.includes('data-ekd-vault-migrate="true"'));
  assert.ok(lockedHtml.includes("解锁并自动保管"));
  const unavailable = renderToStaticMarkup(React.createElement(mod.CredentialVaultSection, {
    host: fakeHost,
    initialStatus: { unlocked: false, osKeychainAvailable: true, osKeychainRetryable: true, legacyPasswordVault: true },
  }));
  assert.match(unavailable, /暂时无法访问系统钥匙串/);
  assert.doesNotMatch(unavailable, /vault-password|vault-reset|vault-migrate|旧版/);
  assert.ok(lockedHtml.includes('data-ekd-vault-reset="open"'));
  assert.ok(lockedHtml.includes("忘记密码，重置凭据库"));
  // Confirmation step must stay hidden until step 1 button is clicked.
  assert.equal(lockedHtml.includes('data-ekd-vault-reset="confirm"'), false);

  // 3) Unlocked manually with OS keychain available: shows pending migration entry.
  const pendingMigrateHtml = renderToStaticMarkup(
    React.createElement(mod.CredentialVaultSection, {
      host: fakeHost,
      initialStatus: {
        unlocked: true,
        osKeychain: false,
        osKeychainAvailable: true,
        osKeychainBackend: "WINDOWS_DPAPI",
        legacyPasswordVault: false,
      },
    }),
  );
  assert.ok(pendingMigrateHtml.includes('data-ekd-vault-status="pending-migration"'));
  assert.ok(pendingMigrateHtml.includes('data-ekd-vault-migrate="true"'));
  assert.ok(pendingMigrateHtml.includes("Windows DPAPI"));

  // 4) Plugins must NEVER be authorized for accounts.resetVault even with full accounts + credentials grants.
  assert.equal(actionAllowed("accounts.resetVault", []), false);
  assert.equal(
    actionAllowed("accounts.resetVault", ["accounts:read", "accounts:manage", "credentials:read", "credentials:write"]),
    false,
  );
  assert.equal(source("src/plugin-runtime/bridge.ts").includes("accounts.resetVault"), false);
  assert.equal(source("src/plugin-runtime/runtime.ts").includes("accounts.resetVault"), false);
});

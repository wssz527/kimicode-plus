import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import {
  createBridgeTransport,
  createInstallSession,
  loadHostModule,
} from "../src/host/bridge-client.js";
import {
  coreRevisionOf,
  createFallbackFaultBreaker,
  createPluginBrowserHost,
  parsePluginRevision,
  pluginRevisionOf,
} from "../src/host/plugin-host.js";
import {
  findProviderFormAnchorFallback,
  hasActiveProviderFormPlugin,
  resolveHostSettingsSlotTarget,
  SETTINGS_SLOT_SECTIONS,
  shouldWatchActiveSession,
  syncProviderEnhanceBridge,
} from "../src/host/slot-engine.js";
import { actionAllowed } from "../src/plugin-runtime/bridge.js";
import {
  createDOMContractState,
  evaluateDOMContracts,
  findChatHeaderTail,
  findComposerToolbarAnchor,
  findOfficialSettingsPanel,
  findOfficialSettingsSection,
  findOfficialSettingsTab,
  findProviderFormAnchor,
  findSessionInfoKeepAliveAnchor,
  findSettingsDialogParts,
  findSidebarToggleButton,
  hasActiveSettingsSubpage,
  resolveSettingsSlotTarget,
} from "../src/plugin-runtime/contracts.js";
import { createPluginRuntime, ensureFloatingLayer } from "../src/plugin-runtime/runtime.js";
import type { PluginContext } from "../src/plugin-runtime/context.js";
import { FakeDocument, FakeElement } from "./helpers/fake-dom.js";

const RENDERER_PATH = "../internal/desktop/assets/renderer.js";
const PROVIDER_ENHANCE_PATH = "../internal/desktop/assets/provider_enhance.js";

test("built renderer.js satisfies the single-function expression contract with zero top-level ESM", () => {
  const rendererSource = readFileSync(RENDERER_PATH, "utf8");
  const providerSource = readFileSync(PROVIDER_ENHANCE_PATH, "utf8");
  const parsed = ts.createSourceFile(RENDERER_PATH, rendererSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);

  let foundInstaller = false;
  for (const stmt of parsed.statements) {
    assert.equal(ts.isImportDeclaration(stmt), false, `unexpected top-level import: ${stmt.getText(parsed)}`);
    assert.equal(ts.isExportDeclaration(stmt), false, `unexpected top-level export declaration: ${stmt.getText(parsed)}`);
    assert.equal(ts.isExportAssignment(stmt), false, `unexpected top-level export assignment: ${stmt.getText(parsed)}`);
    const modifiers = ts.canHaveModifiers(stmt) ? ts.getModifiers(stmt) : undefined;
    const hasExportModifier = Boolean(modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword));
    assert.equal(hasExportModifier, false, `unexpected export modifier on statement: ${stmt.getText(parsed).slice(0, 80)}`);
    if (ts.isFunctionDeclaration(stmt) && stmt.name?.text === "installNativeRenderer") {
      const hasAsync = Boolean(modifiers?.some(m => m.kind === ts.SyntaxKind.AsyncKeyword));
      assert.equal(hasAsync, true, "installNativeRenderer must be declared async");
      foundInstaller = true;
    }
  }
  assert.equal(foundInstaller, true, "renderer.js must declare top-level async function installNativeRenderer");

  // Match internal/desktop/host_ui.go wrapping: provider_enhance.js + renderer.js inside one function(options).
  const directFactory = new Function(
    "options",
    `${providerSource}\n${rendererSource}\nreturn installNativeRenderer;`,
  );
  assert.equal(typeof directFactory({}), "function");

  const wrappedExpression = new Function(
    `return (function(options) {\n${providerSource}\n${rendererSource}\nreturn installNativeRenderer(options);\n});`,
  )();
  assert.equal(typeof wrappedExpression, "function");

  // Preserve the four global hooks and same-scope createProviderEnhance integration.
  for (const hook of [
    "window.__ekdNativeUI",
    "window.__ekdPluginBrowserNavigated",
    "window.__ekdPlugins",
    "__ekdNativeInstall",
    "createProviderEnhance(",
  ]) {
    assert.ok(rendererSource.includes(hook), `renderer.js must preserve ${hook}`);
  }
});

test("bridge-client pins native fetch/JSON against global tampering and encodes UTF-8 coreFetch payloads", async () => {
  const seenHeaders: Array<Record<string, string>> = [];
  let tamperCalls = 0;
  const originalFetch = async (_url: string, init: { headers?: Record<string, string>; body?: string }) => {
    seenHeaders.push(init.headers ?? {});
    const req = JSON.parse(init.body ?? "{}") as {
      id: string;
      action: string;
      payload?: { path?: string; method?: string; bodyBase64?: string };
    };
    if (req.action === "core.fetch") {
      const decoded = req.payload?.bodyBase64
        ? Buffer.from(req.payload.bodyBase64, "base64").toString("utf8")
        : "";
      if (req.payload?.path === "/enhance/v1/fail-cred") {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            protocol: 1,
            id: req.id,
            result: {
              status: 401,
              bodyBase64: Buffer.from(JSON.stringify({ error: { code: "TOKEN_EXPIRED", message: "bad" } })).toString("base64"),
            },
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          protocol: 1,
          id: req.id,
          result: {
            status: 200,
            bodyBase64: Buffer.from(JSON.stringify({ echoed: decoded ? JSON.parse(decoded) : null, note: "中文响应" })).toString("base64"),
          },
        }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ protocol: 1, id: req.id, result: { ok: true } }),
    };
  };

  const win: Record<string, unknown> = { fetch: originalFetch };
  const client = createBridgeTransport(
    { endpoint: "http://bridge", bridgeKey: "secret-bridge-key", transport: "main-loopback-rpc" },
    { window: win as unknown as Window },
  );

  // Tamper with window.fetch after transport initialization; host calls must still use the pinned reference.
  win.fetch = async () => {
    tamperCalls += 1;
    throw new Error("tampered fetch must never be invoked");
  };

  const res = await client.corePost("/echo", { greeting: "你好 KimiCode+" });
  assert.deepEqual(res, { echoed: { greeting: "你好 KimiCode+" }, note: "中文响应" });
  assert.equal(tamperCalls, 0);
  assert.equal(seenHeaders[0]?.["X-EKD-Bridge"], "secret-bridge-key");

  await assert.rejects(
    () => client.coreGet("/fail-cred"),
    (err: unknown) => {
      const e = err as { code?: string; retryable?: boolean };
      return e?.code === "BRIDGE_SESSION_EXPIRED" && e?.retryable === true;
    },
  );
});

test("bridge-client install session handles generation preemption and loadHostModule revokes stale URLs", async () => {
  const win: Record<string, unknown> = {};
  const first = createInstallSession({ window: win as unknown as Window });
  let firstRemoved = 0;
  first.setActiveRemove(async () => {
    firstRemoved += 1;
  });
  assert.equal(first.isStale(), false);

  const second = createInstallSession({ window: win as unknown as Window });
  await second.teardownDone;
  assert.equal(first.isStale(), true);
  assert.equal(second.isStale(), false);
  assert.equal(firstRemoved, 1);

  const revoked: string[] = [];
  const dataUrl = "data:text/javascript,export%20const%20ok%20%3D%20true%3B";
  const loaded = await loadHostModule(
    "export const ok = true;",
    () => true,
    {
      URL: {
        createObjectURL: () => dataUrl,
        revokeObjectURL: (url: string) => { revoked.push(url); },
      } as unknown as typeof URL,
      Blob: class FakeBlob {
        constructor(readonly parts: BlobPart[]) {}
      } as unknown as typeof Blob,
    },
  );
  assert.equal(loaded, null);
  assert.deepEqual(revoked, [dataUrl]);
});

test("slot-engine and contracts resolve cache settings slot and provider-form anchors cleanly", () => {
  assert.equal(SETTINGS_SLOT_SECTIONS.has("cache"), true);

  const doc = new FakeDocument();
  const fallback = doc.createElement("div");
  fallback.setAttribute("data-ekd-settings-slot-fallback", "1");
  doc.body.append(fallback);

  const fallbackTarget = resolveSettingsSlotTarget(doc as unknown as Document, "cache", fallback as unknown as Element);
  assert.equal(fallbackTarget, null, "cache has a dedicated tab and no fallback probe");

  const cacheSection = doc.createElement("section");
  cacheSection.setAttribute("data-ekd-section", "cache");
  doc.body.append(cacheSection);

  const directTarget = resolveSettingsSlotTarget(doc as unknown as Document, "cache", fallback as unknown as Element);
  assert.equal(directTarget?.container, cacheSection as unknown as Element);
  assert.equal(directTarget?.fallback, false);

  const hostTarget = resolveHostSettingsSlotTarget(
    { contracts: null, settingsHost: null, settingsActiveTab: "cache", settingsBody: null },
    { resolveSettingsSlotTarget },
    "cache",
    null,
    doc as unknown as Document,
  );
  assert.equal(hostTarget?.container, cacheSection as unknown as Element);
  assert.equal(hostTarget?.fallback, false);

  // Provider form anchor resolution: ignores hidden .pf inside .ap, prefers visible edit .pf, falls back to visible .ap.
  const formDoc = new FakeDocument();
  const ap = formDoc.createElement("div");
  ap.className = "ap";
  const hiddenPf = formDoc.createElement("div");
  hiddenPf.className = "pf";
  hiddenPf.setAttribute("style", "display: none;");
  ap.append(hiddenPf);
  formDoc.body.append(ap);

  assert.equal(findProviderFormAnchor(formDoc as unknown as Document), ap as unknown as Element);
  assert.equal(findProviderFormAnchorFallback(formDoc as unknown as Document), ap as unknown as Element);

  const editPf = formDoc.createElement("div");
  editPf.className = "pf";
  const pmt = formDoc.createElement("div");
  pmt.className = "pmt";
  editPf.append(pmt);
  formDoc.body.append(editPf);

  assert.equal(findProviderFormAnchor(formDoc as unknown as Document), editPf as unknown as Element);
  assert.equal(findProviderFormAnchorFallback(formDoc as unknown as Document), editPf as unknown as Element);
});

test("plugin-host fault breaker, revision parsing, and browser host navigation listeners", () => {
  const breaker = createFallbackFaultBreaker();
  const passive = Object.assign(new Error("disabled"), { code: "PLUGIN_DISABLED" });
  assert.equal(breaker.record("p.demo", passive).ignored, true);
  assert.equal(breaker.record("p.demo", new Error("boom-1")).tripped, false);
  assert.equal(breaker.record("p.demo", new Error("boom-2")).tripped, false);
  assert.equal(breaker.record("p.demo", new Error("boom-3")).tripped, false);
  assert.equal(breaker.record("p.demo", new Error("boom-4")).tripped, false);
  const fifth = breaker.record("p.demo", new Error("boom-5"));
  assert.equal(fifth.tripped, true);
  assert.equal(fifth.count, 5);
  breaker.reset("p.demo");
  assert.equal(breaker.record("p.demo", new Error("boom-after-reset")).count, 1);

  const rev = pluginRevisionOf({ version: "1.2.3", updatedAt: "2026-12-03T00:00:00Z", capabilities: ["ui:provider-form", "models:write"] });
  assert.deepEqual(parsePluginRevision(rev), {
    version: "1.2.3",
    updatedAt: "2026-12-03T00:00:00Z",
    capabilities: "ui:provider-form,models:write",
  });
  assert.equal(coreRevisionOf({ revision: 7, version: "1.2.3" }), 7);
  assert.equal(coreRevisionOf({ version: "1.2.3", updatedAt: "t1", capabilities: [] }), "1.2.3|t1|");

  const navMap = new Map<string, Set<(url: string) => void>>();
  const host = createPluginBrowserHost({ request: async () => ({}) }, () => "tok", navMap);
  const seen: string[] = [];
  const unsub = host.onNavigate!("p.demo", "v1", url => seen.push(url));
  for (const listener of navMap.get("p.demo:v1") ?? []) listener("https://example.com");
  assert.deepEqual(seen, ["https://example.com"]);
  unsub();
  assert.equal(navMap.has("p.demo:v1"), false);
});

test("Stage 3A plugin-runtime action capabilities, provider-form/cache slots, and event scopes match Go capability.go", async () => {
  const stage3AActions: Array<[string, string]> = [
    ["agents.pool.get", "config:read"],
    ["agents.pool.set", "config:agent:write"],
    ["agents.rules.get", "config:read"],
    ["agents.rules.set", "config:agent:write"],
    ["accounts.saveCurrent", "accounts:manage"],
    ["accounts.beginAdd", "accounts:manage"],
    ["accounts.completeAdd", "accounts:manage"],
    ["accounts.rename", "accounts:manage"],
    ["accounts.delete", "accounts:manage"],
    ["automation.get", "metrics:read"],
    ["automation.set", "automation:manage"],
    ["keepalive.session.get", "metrics:read"],
    ["keepalive.session.set", "automation:manage"],
    ["providers.modelSuggestion", "models:read"],
    ["providers.updateModel", "models:write"],
    ["providers.updateModels", "models:write"],
  ];

  for (const [action, requiredCap] of stage3AActions) {
    assert.equal(actionAllowed(action, [requiredCap]), true, `${action} must be allowed with ${requiredCap}`);
    assert.equal(actionAllowed(action, []), false, `${action} must be denied without ${requiredCap}`);
    const wrongCap = requiredCap === "metrics:read" ? "automation:manage" : "metrics:read";
    assert.equal(actionAllowed(action, [wrongCap]), false, `${action} must be denied with ${wrongCap}`);
  }

  // Verify ui:provider-form slot mounting, cache settings-slot section, and keepalive/automation event scopes.
  const doc = new FakeDocument();
  const pf = doc.createElement("div");
  pf.className = "pf";
  const pmt = doc.createElement("div");
  pmt.className = "pmt";
  pf.append(pmt);
  doc.body.append(pf);

  const cacheHost = doc.createElement("div");
  doc.body.append(cacheHost);

  const mountedSections: string[] = [];
  const runtime = createPluginRuntime({
    slots: {},
    document: doc as unknown as Document,
    request: async () => ({ value: {} }),
    settingsSlotHost: {
      mount(_pluginId, section, render) {
        mountedSections.push(section);
        const slotEl = doc.createElement("div");
        cacheHost.append(slotEl);
        const cleanup = render(slotEl as unknown as HTMLElement);
        return {
          fallback: false,
          dispose() {
            if (typeof cleanup === "function") cleanup();
            slotEl.remove();
          },
        };
      },
    },
  });

  let capturedCtx: PluginContext | null = null;
  await runtime.activate(
    {
      activate(ctx) {
        capturedCtx = ctx;
      },
    },
    {
      id: "test.stage3a",
      version: "1.0.0",
      apiVersion: 2,
      granted: ["ui:provider-form", "ui:settings-slot", "automation:manage"],
      token: "tok-stage3a",
    },
  );
  assert.ok(capturedCtx);
  const ctx = capturedCtx as PluginContext;

  const badge = doc.createElement("div");
  badge.className = "provider-form-widget";
  const pfDisp = ctx.ui.mount("provider-form", container => {
    container.append(badge as unknown as Node);
    return () => { badge.remove(); };
  });
  assert.equal(badge.parentElement?.parentElement, pf);
  pfDisp.dispose();
  assert.equal(badge.parentElement, null);

  const cachePanel = doc.createElement("div");
  const cacheDisp = ctx.ui.mountSettingsSlot?.("cache", container => {
    container.append(cachePanel as unknown as Node);
    return () => { cachePanel.remove(); };
  });
  assert.ok(cacheDisp);
  assert.deepEqual(mountedSections, ["cache"]);
  cacheDisp.dispose();

  // `keepalive` event scope is granted by `automation:manage`, whereas `automation` requires `metrics:read`.
  const keepaliveSub = ctx.events.on("keepalive", () => {});
  keepaliveSub.dispose();
  assert.throws(
    () => ctx.events.on("automation", () => {}),
    (err: unknown) => (err as { code?: string })?.code === "PLUGIN_CAPABILITY_DENIED",
  );

  // Without ui:provider-form, mounting provider-form must fail closed.
  let unprivilegedCtx: PluginContext | null = null;
  await runtime.activate(
    {
      activate(c) {
        unprivilegedCtx = c;
      },
    },
    {
      id: "test.unpriv",
      version: "1.0.0",
      apiVersion: 2,
      granted: ["metrics:read"],
      token: "tok-unpriv",
    },
  );
  assert.throws(
    () => (unprivilegedCtx as unknown as PluginContext).ui.mount("provider-form", () => {}),
    (err: unknown) => (err as { code?: string })?.code === "PLUGIN_CAPABILITY_DENIED",
  );
  assert.throws(
    () => (unprivilegedCtx as unknown as PluginContext).events.on("keepalive", () => {}),
    (err: unknown) => (err as { code?: string })?.code === "PLUGIN_CAPABILITY_DENIED",
  );
  const autoSub = (unprivilegedCtx as unknown as PluginContext).events.on("automation", () => {});
  autoSub.dispose();

  runtime.dispose();
});

interface MockOfficialDOM {
  doc: FakeDocument;
  tabs: Record<string, FakeElement>;
  panels: Record<string, FakeElement>;
  settingsTabList: FakeElement;
  settingsBody: FakeElement;
  agentDefaultsSec: FakeElement;
  subagentSec: FakeElement;
  composerToolbar: FakeElement;
  userMenu: FakeElement;
  sessionInfoAside: FakeElement;
  providerForm: FakeElement;
  selectOfficialTab(key: string): void;
  switchActiveSession(id: string): void;
  authRefreshCounts: { resetAuth: number; checkAuth: number; probeMembership: number; loadConfig: number };
}

function buildOfficialHostDOM(): MockOfficialDOM {
  const doc = new FakeDocument();

  const authRefreshCounts = { resetAuth: 0, checkAuth: 0, probeMembership: 0, loadConfig: 0 };
  const sessionSubscribers = new Set<() => void>();
  const sessionStore = {
    activeSessionId: "sess-1",
    $subscribe(cb: () => void) {
      sessionSubscribers.add(cb);
      return () => sessionSubscribers.delete(cb);
    },
  };
  const authStore = {
    resetAuth() { authRefreshCounts.resetAuth += 1; },
    async checkAuth() { authRefreshCounts.checkAuth += 1; },
    async probeMembership() { authRefreshCounts.probeMembership += 1; },
  };
  const configStore = {
    config: { model: "k2" },
    async loadConfig() { authRefreshCounts.loadConfig += 1; },
    $subscribe() { return () => {}; },
  };
  const piniaMap = new Map<string, unknown>([
    ["kimi.sessions", sessionStore],
    ["kimi.auth", authStore],
    ["kimi.config", configStore],
  ]);

  const appRoot = doc.createElement("div");
  appRoot.id = "app";
  (appRoot as unknown as Record<string, unknown>).__vue_app__ = {
    config: { globalProperties: { $pinia: { _s: piniaMap } } },
  };
  doc.body.append(appRoot);

  // Sidebar + account trigger + user menu
  const sideColumn = doc.createElement("div");
  sideColumn.className = "side";
  const sideFooter = doc.createElement("div");
  sideFooter.className = "side-footer";
  const accountTrigger = doc.createElement("button");
  accountTrigger.className = "user-menu-trigger side-footer-account";
  const settingsBtn = doc.createElement("button");
  settingsBtn.className = "side-footer-settings";
  sideFooter.append(accountTrigger, settingsBtn);
  sideColumn.append(sideFooter);
  doc.body.append(sideColumn);

  const userMenu = doc.createElement("div");
  userMenu.className = "user-menu";
  const menuSep = doc.createElement("div");
  menuSep.className = "ui-menu-sep";
  userMenu.append(menuSep);
  doc.body.append(userMenu);

  // Session info aside + composer toolbar + right panel
  const sessionInfoAside = doc.createElement("aside");
  sessionInfoAside.className = "session-info";
  const siFolders = doc.createElement("div");
  siFolders.className = "si-folders";
  const sit = doc.createElement("div");
  sit.className = "sit";
  sessionInfoAside.append(siFolders, sit);
  doc.body.append(sessionInfoAside);

  const chatMain = doc.createElement("div");
  chatMain.className = "chat-main";
  const composer = doc.createElement("div");
  composer.className = "composer";
  const composerToolbar = doc.createElement("div");
  composerToolbar.className = "composer-toolbar";
  composer.append(composerToolbar);
  chatMain.append(composer);
  doc.body.append(chatMain);

  const ptShell = doc.createElement("div");
  ptShell.className = "pt-shell";
  const ptBody = doc.createElement("div");
  ptBody.className = "pt-body";
  ptShell.append(ptBody);
  doc.body.append(ptShell);

  // Settings dialog with official tabs and panels
  const dialog = doc.createElement("div");
  dialog.className = "settings-dialog";
  dialog.setAttribute("role", "dialog");
  const settingsTabList = doc.createElement("div");
  settingsTabList.className = "settings-tab-list";
  settingsTabList.setAttribute("role", "tablist");

  const tabSpecs: Array<[string, string]> = [
    ["general", "通用"],
    ["account", "账户"],
    ["agent", "智能体与会话"],
    ["providers", "模型供应商"],
    ["plugins", "插件"],
    ["lab", "实验室"],
    ["archived", "已归档的会话"],
  ];
  const tabs: Record<string, FakeElement> = {};
  for (const [key, label] of tabSpecs) {
    const tab = doc.createElement("button");
    tab.className = "tab";
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-selected", "false");
    const svg = doc.createElement("svg");
    const span = doc.createElement("span");
    span.textContent = label;
    tab.append(svg, span);
    settingsTabList.append(tab);
    tabs[key] = tab;
  }

  const settingsRegion = doc.createElement("section");
  settingsRegion.className = "settings-region";
  const settingsBody = doc.createElement("div");
  settingsBody.className = "body";

  const generalPanel = doc.createElement("section");
  generalPanel.className = "panel";
  generalPanel.setAttribute("data-panel", "general");
  generalPanel.setAttribute("style", "display: none;");

  const accountPanel = doc.createElement("section");
  accountPanel.className = "panel";
  accountPanel.setAttribute("data-panel", "account");
  accountPanel.setAttribute("style", "display: none;");

  const agentPanel = doc.createElement("section");
  agentPanel.className = "panel";
  agentPanel.setAttribute("data-panel", "agent");
  agentPanel.setAttribute("style", "display: none;");
  const agentDefaultsSec = doc.createElement("section");
  agentDefaultsSec.className = "sec";
  const defaultsTitle = doc.createElement("h3");
  defaultsTitle.className = "sec-title";
  defaultsTitle.textContent = "Agent 默认值";
  agentDefaultsSec.append(defaultsTitle);
  const subagentSec = doc.createElement("section");
  subagentSec.className = "sec";
  const subagentTitle = doc.createElement("h3");
  subagentTitle.className = "sec-title";
  subagentTitle.textContent = "子智能体";
  subagentSec.append(subagentTitle);
  agentPanel.append(agentDefaultsSec, subagentSec);

  const providersPanel = doc.createElement("section");
  providersPanel.className = "panel";
  providersPanel.setAttribute("data-panel", "providers");
  providersPanel.setAttribute("style", "display: none;");
  const providerForm = doc.createElement("div");
  providerForm.className = "pf";
  const pmt = doc.createElement("div");
  pmt.className = "pmt";
  providerForm.append(pmt);
  providersPanel.append(providerForm);

  const panels: Record<string, FakeElement> = {
    general: generalPanel,
    account: accountPanel,
    agent: agentPanel,
    providers: providersPanel,
  };
  settingsBody.append(generalPanel, accountPanel, agentPanel, providersPanel);
  settingsRegion.append(settingsBody);
  dialog.append(settingsTabList, settingsRegion);
  doc.body.append(dialog);

  const selectOfficialTab = (key: string) => {
    for (const [k, btn] of Object.entries(tabs)) {
      const on = k === key;
      btn.classList.toggle("on", on);
      btn.setAttribute("aria-selected", String(on));
    }
    for (const [k, panel] of Object.entries(panels)) {
      if (k === key) panel.removeAttribute("style");
      else panel.setAttribute("style", "display: none;");
    }
  };
  selectOfficialTab("account");

  return {
    doc,
    tabs,
    panels,
    settingsTabList,
    settingsBody,
    agentDefaultsSec,
    subagentSec,
    composerToolbar,
    userMenu,
    sessionInfoAside,
    providerForm,
    selectOfficialTab,
    switchActiveSession(id: string) {
      sessionStore.activeSessionId = id;
      for (const cb of sessionSubscribers) cb();
    },
    authRefreshCounts,
  };
}

function installRendererInHarness(opts: {
  dom: MockOfficialDOM;
  pluginsProvider: () => Array<{
    id: string;
    version: string;
    updatedAt: string;
    enabled: boolean;
    state?: string;
    apiVersion: number;
    capabilities: string[];
    token: string;
    entry: { renderer: string };
  }>;
  safeModeProvider?: () => boolean;
  pluginModules?: Record<string, { activate(ctx: PluginContext): unknown }>;
  updateStatusProvider?: () => Record<string, unknown>;
  pluginUpdatesProvider?: () => Record<string, Record<string, unknown>>;
  onPluginUpdate?: (id: string, request: import("../src/api.js").PluginUpdateRequest) => void | Promise<void>;
}) {
  const rendererSource = readFileSync(RENDERER_PATH, "utf8");
  const tmpDir = mkdtempSync(join(tmpdir(), "ekd-zero-plugin-"));
  const testKey = `__ekdZeroTest_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const recordedActions: string[] = [];
  const mountedSurfaces: string[] = [];
  const eventSubscribers = new Map<string, Set<(event: unknown) => void>>();
  const localStorageMap = new Map<string, string>();
  const providerEnhanceLog = {
    installCalls: [] as Array<Record<string, unknown> | undefined>,
    setEnabledCalls: [] as boolean[],
    clearDecorationsCount: 0,
    removeCount: 0,
    currentEnabled: false,
  };
  const windowListeners = new Map<string, Set<(event: unknown) => void>>();
  let blobSeq = 0;

  (globalThis as Record<string, unknown>)[testKey] = {
    createDOMContractState,
    evaluateDOMContracts,
    findChatHeaderTail,
    findComposerToolbarAnchor,
    findOfficialSettingsPanel,
    findOfficialSettingsSection,
    findOfficialSettingsTab,
    findProviderFormAnchor,
    findSessionInfoKeepAliveAnchor,
    findSettingsDialogParts,
    findSidebarToggleButton,
    hasActiveSettingsSubpage,
    resolveSettingsSlotTarget,
    createPluginRuntime,
    ensureFloatingLayer,
    loadPluginModule: async (source: string) => {
      const match = /pluginId\s*=\s*"([^"]+)"/.exec(source);
      const id = match?.[1] ?? "";
      return opts.pluginModules?.[id] ?? { activate() {} };
    },
    mountSurface(_el: HTMLElement, surface: string) {
      mountedSurfaces.push(surface);
      return { updateContext() {}, unmount() {} };
    },
    subscribeChannel(stream: string, listener: (event: unknown) => void) {
      let set = eventSubscribers.get(stream);
      if (!set) {
        set = new Set();
        eventSubscribers.set(stream, set);
      }
      set.add(listener);
      return () => { set?.delete(listener); };
    },
  };

  const moduleSource = [
    `const h = globalThis.${testKey};`,
    "export function createEventChannel() { return { subscribe: (s, l) => h.subscribeChannel(s, l), close() {} }; }",
    "export function createNativeHost(_t, _h, channel) { return { subscribe: (s, l) => channel.subscribe(s, l), close() {} }; }",
    "export function createEntryMountManager() { return { sync() {}, remove() {}, dispose() {} }; }",
    "export function mountMainAreaSurface() { return { setWidth() {}, width: 0, dispose() {} }; }",
    "export function pluginEntryPath(p) { return p; }",
    "export const createDOMContractState = (...a) => h.createDOMContractState(...a);",
    "export const evaluateDOMContracts = (...a) => h.evaluateDOMContracts(...a);",
    "export const findChatHeaderTail = (...a) => h.findChatHeaderTail(...a);",
    "export const findComposerToolbarAnchor = (...a) => h.findComposerToolbarAnchor(...a);",
    "export const findOfficialSettingsPanel = (...a) => h.findOfficialSettingsPanel(...a);",
    "export const findOfficialSettingsSection = (...a) => h.findOfficialSettingsSection(...a);",
    "export const findOfficialSettingsTab = (...a) => h.findOfficialSettingsTab(...a);",
    "export const findProviderFormAnchor = (...a) => h.findProviderFormAnchor(...a);",
    "export const findSessionInfoKeepAliveAnchor = (...a) => h.findSessionInfoKeepAliveAnchor(...a);",
    "export const findSettingsDialogParts = (...a) => h.findSettingsDialogParts(...a);",
    "export const findSidebarToggleButton = (...a) => h.findSidebarToggleButton(...a);",
    "export const hasActiveSettingsSubpage = (...a) => h.hasActiveSettingsSubpage(...a);",
    "export const resolveSettingsSlotTarget = (...a) => h.resolveSettingsSlotTarget(...a);",
    "export const createPluginRuntime = (...a) => h.createPluginRuntime(...a);",
    "export const ensureFloatingLayer = (...a) => h.ensureFloatingLayer(...a);",
    "export const loadPluginModule = (...a) => h.loadPluginModule(...a);",
    "export const mountSurface = (...a) => h.mountSurface(...a);",
  ].join("\n");

  const fakeURL = {
    createObjectURL(blob: { __text: string }) {
      const file = join(tmpDir, `mod-${++blobSeq}.mjs`);
      writeFileSync(file, blob.__text, "utf8");
      return pathToFileURL(file).href;
    },
    revokeObjectURL() {},
  };
  class FakeBlob {
    __text: string;
    constructor(parts: unknown[]) {
      this.__text = parts.map(String).join("");
    }
  }
  const activeObservers = new Set<{ cb: (records: unknown[]) => void; active: boolean }>();
  class FakeMutationObserver {
    private entry: { cb: (records: unknown[]) => void; active: boolean };
    constructor(cb: (records: unknown[]) => void) {
      this.entry = { cb, active: false };
    }
    observe() {
      this.entry.active = true;
      activeObservers.add(this.entry);
    }
    disconnect() {
      this.entry.active = false;
      activeObservers.delete(this.entry);
    }
  }
  class FakeCustomEvent {
    type: string;
    detail: unknown;
    constructor(type: string, init?: { detail?: unknown }) {
      this.type = type;
      this.detail = init?.detail;
    }
  }

  const windowObj: Record<string, unknown> = {
    addEventListener(type: string, fn: (event: unknown) => void) {
      let set = windowListeners.get(type);
      if (!set) {
        set = new Set();
        windowListeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type: string, fn: (event: unknown) => void) {
      windowListeners.get(type)?.delete(fn);
    },
    dispatchEvent(event: { type: string }) {
      for (const fn of [...(windowListeners.get(event.type) ?? [])]) fn(event);
      return true;
    },
    requestAnimationFrame: (cb: () => void) => setTimeout(cb, 0),
    cancelAnimationFrame: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
    location: { href: "app://renderer/index.html" },
    innerWidth: 1280,
    innerHeight: 800,
    localStorage: {
      getItem: (k: string) => localStorageMap.get(k) ?? null,
      setItem: (k: string, v: string) => { localStorageMap.set(k, String(v)); },
      removeItem: (k: string) => { localStorageMap.delete(k); },
    },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    fetch: async (_url: string, init: { body: string }) => {
      const req = JSON.parse(init.body) as { id: string; action: string; payload?: { method?: string; path?: string; bodyBase64?: string } };
      recordedActions.push(req.action);
      let result: unknown = {};
      if (req.action === "features.get") {
        result = { multiSession: false };
      } else if (req.action === "update.status") {
        result = opts.updateStatusProvider?.() ?? { state: "idle", currentVersion: "0.2.26", updateAvailable: false, canApply: false };
      } else if (req.action === "session.watch" || req.action === "session.unwatch") {
        result = { watching: req.action === "session.watch" };
      } else if (req.action === "core.fetch") {
        const reqPath = req.payload?.path ?? "";
        const reqMethod = (req.payload?.method ?? "GET").toUpperCase();
        let payload: unknown = {};
        if (reqPath.endsWith("/plugins")) {
          payload = { items: opts.pluginsProvider(), safeMode: Boolean(opts.safeModeProvider?.()) };
        } else if (reqPath.endsWith("/plugins/updates")) {
          payload = { items: opts.pluginUpdatesProvider?.() ?? {} };
        } else if (reqMethod === "POST" && /\/plugins\/([^/]+)\/update$/.test(reqPath)) {
          const idMatch = /\/plugins\/([^/]+)\/update$/.exec(reqPath);
          const pluginId = idMatch?.[1] ? decodeURIComponent(idMatch[1]) : "";
          const request = JSON.parse(Buffer.from(req.payload?.bodyBase64 ?? "", "base64").toString());
          await opts.onPluginUpdate?.(pluginId, request);
          payload = { ok: true, id: pluginId };
        } else {
          const idMatch = /\/plugins\/([^/]+)\/asset/.exec(reqPath);
          const pluginId = idMatch?.[1] ? decodeURIComponent(idMatch[1]) : "";
          const entry = opts.pluginsProvider().find(item => item.id === pluginId);
          payload = {
            source: `export const pluginId = "${pluginId}";`,
            version: entry?.version ?? "1.0.0",
            updatedAt: entry?.updatedAt ?? "2026-12-03T00:00:00Z",
            capabilities: entry?.capabilities ?? [],
          };
        }
        result = { status: 200, bodyBase64: Buffer.from(JSON.stringify(payload)).toString("base64") };
      }
      return { ok: true, status: 200, json: async () => ({ protocol: 1, id: req.id, result }) };
    },
  };

  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = windowObj;

  const install = new Function(
    "window", "document", "Element", "MutationObserver", "URL", "Blob", "CustomEvent", "getComputedStyle", "createProviderEnhance",
    `${rendererSource}\nreturn installNativeRenderer;`,
  )(
    windowObj,
    opts.dom.doc,
    FakeElement,
    FakeMutationObserver,
    fakeURL,
    FakeBlob,
    FakeCustomEvent,
    () => ({ getPropertyValue: () => "32px" }),
    () => ({
      install(installOpts?: Record<string, unknown>) {
        providerEnhanceLog.installCalls.push(installOpts);
        providerEnhanceLog.currentEnabled = installOpts?.enabled === true;
      },
      remove() {
        providerEnhanceLog.removeCount += 1;
        providerEnhanceLog.currentEnabled = false;
      },
      setEnabled(next: boolean) {
        providerEnhanceLog.setEnabledCalls.push(Boolean(next));
        providerEnhanceLog.currentEnabled = Boolean(next);
      },
      clearDecorations() {
        providerEnhanceLog.clearDecorationsCount += 1;
      },
      scan() {},
    }),
  ) as (options: Record<string, unknown>) => Promise<{ status: string }>;

  return {
    windowObj,
    recordedActions,
    mountedSurfaces,
    providerEnhanceLog,
    FakeCustomEvent,
    localStorageMap,
    emitEvent(stream: string, event: unknown) {
      for (const fn of [...(eventSubscribers.get(stream) ?? [])]) fn(event);
    },
    triggerMutation() {
      const record = { type: "childList", target: opts.dom.doc.body, addedNodes: [], removedNodes: [] };
      for (const observer of [...activeObservers]) {
        if (observer.active) observer.cb([record]);
      }
    },
    async install() {
      return install({
        endpoint: "http://bridge",
        bridgeKey: "bridge-key",
        surface: "host",
        coreURL: "http://127.0.0.1:1001",
        moduleSource,
        cssSource: "",
      });
    },
    async cleanup() {
      const ui = windowObj.__ekdNativeUI as { remove?: () => Promise<void> } | undefined;
      if (ui?.remove) await ui.remove();
      (globalThis as { window?: unknown }).window = prevWindow;
      delete (globalThis as Record<string, unknown>)[testKey];
      rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

test("zero-plugin state leaves official settings, composer toolbar and account menu clean with zero background polling", async () => {
  const dom = buildOfficialHostDOM();
  const harness = installRendererInHarness({
    dom,
    pluginsProvider: () => [],
  });

  try {
    const installed = await harness.install();
    assert.equal(installed.status, "installed");
    const pluginsBridge = harness.windowObj.__ekdPlugins as { sync(): Promise<void> };
    await pluginsBridge.sync();
    await new Promise(resolve => setTimeout(resolve, 40));

    // Official account panel stays untouched.
    assert.equal(dom.panels.account!.querySelectorAll("[data-ekd-official-section]").length, 0);
    assert.equal(dom.panels.account!.children.length, 0);

    // Switch to official agent panel and trigger ensure via focus/visibility.
    dom.selectOfficialTab("agent");
    const ui = harness.windowObj.__ekdNativeUI as { openSettings(tab?: string): Promise<void> };
    await ui.openSettings("agent");
    await new Promise(resolve => setTimeout(resolve, 70));
    assert.equal(dom.panels.agent!.querySelectorAll("[data-ekd-official-section]").length, 0);
    assert.equal(dom.panels.agent!.children.length, 2, "only official Agent 默认值 and 子智能体 sections remain");

    // No built-in cache tab is injected when no cache settings-slot plugin is enabled.
    assert.equal(dom.settingsTabList.querySelector('[data-ekd-settings-tab="cache"]'), null);
    assert.ok(dom.settingsTabList.querySelector('[data-ekd-settings-tab="kimicode-plus"]'), "core KimiCode+ tab stays available");

    // Composer toolbar, user menu, and session info sidebar stay completely clean.
    assert.equal(dom.composerToolbar.children.length, 0);
    assert.equal(dom.userMenu.querySelectorAll("[data-ekd-account-menu]").length, 0);
    assert.equal(dom.sessionInfoAside.querySelectorAll("[data-ekd-keepalive-row], [data-ekd-keepalive-wrap]").length, 0);

    // Switching sessions does not trigger keepalive or automation polling.
    dom.switchActiveSession("sess-2");
    await new Promise(resolve => setTimeout(resolve, 40));

    // Retired built-in surfaces are never mounted.
    for (const retired of [
      "settings-account",
      "settings-agent-permissions",
      "settings-agent-subagent",
      "settings-cache",
      "account-switch-modal",
      "session-keepalive-menu",
    ]) {
      assert.equal(harness.mountedSurfaces.includes(retired), false, `must not mount retired surface ${retired}`);
    }

    // Zero forbidden background requests in zero-plugin state (including proactive session.watch).
    for (const forbidden of ["accounts.list", "keepalive.session.get", "automation.get", "session.watch"]) {
      assert.equal(harness.recordedActions.includes(forbidden), false, `must not request ${forbidden} with 0 plugins`);
    }

    // Provider form save bridge remains strictly disabled in zero-plugin state.
    assert.equal(harness.providerEnhanceLog.installCalls.length, 1);
    assert.equal(harness.providerEnhanceLog.installCalls[0]?.enabled, false);
    assert.equal(harness.providerEnhanceLog.setEnabledCalls.includes(true), false, "zero-plugin state must never call providerEnhance.setEnabled(true)");
    assert.equal(harness.providerEnhanceLog.currentEnabled, false);

    // Global ekd:account-switched event bus still refreshes official auth without calling accounts.list.
    (harness.windowObj.dispatchEvent as (e: unknown) => void)(new harness.FakeCustomEvent("ekd:account-switched", { detail: { refreshAuth: true } }));
    await new Promise(resolve => setTimeout(resolve, 80));
    assert.equal(dom.authRefreshCounts.resetAuth, 1);
    assert.equal(dom.authRefreshCounts.checkAuth, 1);
    assert.equal(dom.authRefreshCounts.probeMembership, 1);
    assert.equal(dom.authRefreshCounts.loadConfig, 1);
    assert.equal(harness.recordedActions.includes("accounts.list"), false);
  } finally {
    await harness.cleanup();
  }
});

test("plugins mount seamlessly into official slots and leave zero DOM residue after disable/uninstall", async () => {
  const dom = buildOfficialHostDOM();
  let pluginsEnabled = true;
  const cleanups: string[] = [];

  const pluginModules: Record<string, { activate(ctx: PluginContext): unknown }> = {
    "kimicode-plus.accounts": {
      activate(ctx) {
        const slot = ctx.ui.mountSettingsSlot?.("account", el => {
          const node = dom.doc.createElement("div");
          node.className = "test-accounts-widget";
          el.append(node as unknown as Node);
          return () => {
            cleanups.push("accounts:slot");
            node.remove();
          };
        });
        const flt = ctx.ui.mount("floating", el => {
          const modal = dom.doc.createElement("div");
          modal.className = "test-accounts-floating";
          el.append(modal as unknown as Node);
          return () => {
            cleanups.push("accounts:floating");
            modal.remove();
          };
        });
        return () => {
          slot?.dispose();
          flt.dispose();
        };
      },
    },
    "kimicode-plus.agent-config": {
      activate(ctx) {
        const perm = ctx.ui.mountSettingsSlot?.("agent-permissions", el => {
          const node = dom.doc.createElement("div");
          node.className = "test-agent-perm-widget";
          el.append(node as unknown as Node);
          return () => {
            cleanups.push("agent-config:perm");
            node.remove();
          };
        });
        const sub = ctx.ui.mountSettingsSlot?.("agent-subagent", el => {
          const node = dom.doc.createElement("div");
          node.className = "test-agent-sub-widget";
          el.append(node as unknown as Node);
          return () => {
            cleanups.push("agent-config:sub");
            node.remove();
          };
        });
        return () => {
          perm?.dispose();
          sub?.dispose();
        };
      },
    },
    "kimicode-plus.cache-guard": {
      activate(ctx) {
        const cacheSlot = ctx.ui.mountSettingsSlot?.("cache", el => {
          const node = dom.doc.createElement("div");
          node.className = "test-cache-dashboard";
          el.append(node as unknown as Node);
          return () => {
            cleanups.push("cache-guard:slot");
            node.remove();
          };
        });
        const toolbar = ctx.ui.mount("composer-toolbar", el => {
          const pill = dom.doc.createElement("button");
          pill.className = "test-cache-pill";
          el.append(pill as unknown as Node);
          return () => {
            cleanups.push("cache-guard:toolbar");
            pill.remove();
          };
        });
        return () => {
          cacheSlot?.dispose();
          toolbar.dispose();
        };
      },
    },
    "kimicode-plus.model-config": {
      activate(ctx) {
        const pf = ctx.ui.mount("provider-form", el => {
          const card = dom.doc.createElement("div");
          card.className = "test-model-config-card";
          el.append(card as unknown as Node);
          return () => {
            cleanups.push("model-config:provider-form");
            card.remove();
          };
        });
        return () => {
          pf.dispose();
        };
      },
    },
  };

  const harness = installRendererInHarness({
    dom,
    pluginsProvider: () =>
      pluginsEnabled
        ? [
            {
              id: "kimicode-plus.accounts",
              version: "1.0.0",
              updatedAt: "2026-12-03T00:00:00Z",
              enabled: true,
              apiVersion: 2,
              capabilities: ["ui:settings-slot", "ui:floating"],
              token: "tok-accounts",
              entry: { renderer: "renderer.js" },
            },
            {
              id: "kimicode-plus.agent-config",
              version: "1.0.0",
              updatedAt: "2026-12-03T00:00:00Z",
              enabled: true,
              apiVersion: 2,
              capabilities: ["ui:settings-slot"],
              token: "tok-agent",
              entry: { renderer: "renderer.js" },
            },
            {
              id: "kimicode-plus.cache-guard",
              version: "1.0.0",
              updatedAt: "2026-12-03T00:00:00Z",
              enabled: true,
              apiVersion: 2,
              capabilities: ["ui:settings-slot", "ui:composer-toolbar"],
              token: "tok-cache",
              entry: { renderer: "renderer.js" },
            },
            {
              id: "kimicode-plus.model-config",
              version: "1.0.0",
              updatedAt: "2026-12-03T00:00:00Z",
              enabled: true,
              apiVersion: 2,
              capabilities: ["ui:provider-form"],
              token: "tok-model",
              entry: { renderer: "renderer.js" },
            },
          ]
        : [],
    pluginModules,
  });

  try {
    await harness.install();
    const pluginsBridge = harness.windowObj.__ekdPlugins as { sync(): Promise<void> };
    const ui = harness.windowObj.__ekdNativeUI as { openSettings(tab?: string): Promise<void> };
    await pluginsBridge.sync();
    await new Promise(resolve => setTimeout(resolve, 60));

    // 1. accounts mounted in official account panel + floating layer; cache-guard mounted in composer-toolbar + dynamic cache tab.
    assert.ok(dom.panels.account!.querySelector(".test-accounts-widget"), "accounts plugin must mount in official account tab");
    assert.ok(dom.doc.querySelector(".test-accounts-floating"), "accounts floating overlay must mount");
    assert.ok(dom.composerToolbar.querySelector(".test-cache-pill"), "cache-guard pill must mount in composer toolbar");
    assert.ok(dom.settingsTabList.querySelector('[data-ekd-settings-tab="cache"]'), "cache tab must appear dynamically when cache-guard is enabled");

    // 2. Opening cache tab mounts cache-guard dashboard into light-DOM target without legacy settings-cache React surface.
    await ui.openSettings("cache");
    await new Promise(resolve => setTimeout(resolve, 60));
    assert.ok(dom.settingsBody.querySelector('[data-ekd-settings-slot-target="cache"] .test-cache-dashboard'), "cache-guard dashboard must mount in cache tab");
    assert.equal(harness.mountedSurfaces.includes("settings-cache"), false, "must not mount retired settings-cache React surface");

    // 3. Switching to agent tab mounts both agent-config slots cleanly after their official anchors.
    dom.selectOfficialTab("agent");
    await ui.openSettings("agent");
    await new Promise(resolve => setTimeout(resolve, 70));
    assert.ok(dom.panels.agent!.querySelector(".test-agent-perm-widget"), "agent-permissions slot must mount in official agent tab");
    assert.ok(dom.panels.agent!.querySelector(".test-agent-sub-widget"), "agent-subagent slot must mount in official agent tab");
    assert.equal(dom.agentDefaultsSec.nextElementSibling?.getAttribute("data-ekdp-settings-slot"), "agent-permissions");
    assert.equal(dom.subagentSec.nextElementSibling?.getAttribute("data-ekdp-settings-slot"), "agent-subagent");

    // 4. Switching to providers tab mounts model-config into provider-form.
    dom.selectOfficialTab("providers");
    await ui.openSettings("providers");
    await new Promise(resolve => setTimeout(resolve, 70));
    assert.ok(dom.providerForm.querySelector(".test-model-config-card"), "model-config must mount in provider-form");

    // 5. Re-open cache tab before disabling all plugins to prove active cache tab also tears down cleanly.
    await ui.openSettings("cache");
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.ok(dom.settingsBody.querySelector(".test-cache-dashboard"));

    // Disable/uninstall all plugins and reconcile.
    pluginsEnabled = false;
    await pluginsBridge.sync();
    await new Promise(resolve => setTimeout(resolve, 70));

    // All plugin slot DOM, dynamic cache tab, and containment must be completely gone.
    assert.equal(dom.doc.querySelectorAll("[data-ekdp-plugin]").length, 0, "zero plugin DOM wrappers may remain after uninstall");
    assert.equal(dom.doc.querySelectorAll(".ekdp-slot").length, 0, "zero slot wrappers may remain after uninstall");
    assert.equal(dom.panels.account!.querySelector(".test-accounts-widget"), null);
    assert.equal(dom.panels.agent!.querySelector(".test-agent-perm-widget"), null);
    assert.equal(dom.panels.agent!.querySelector(".test-agent-sub-widget"), null);
    assert.equal(dom.composerToolbar.children.length, 0);
    assert.equal(dom.providerForm.querySelector(".test-model-config-card"), null);
    assert.equal(dom.doc.querySelector(".test-accounts-floating"), null);
    assert.equal(dom.settingsTabList.querySelector('[data-ekd-settings-tab="cache"]'), null, "dynamic cache tab must vanish after cache-guard uninstall");
    assert.equal(dom.settingsBody.querySelector(".ekd-settings-mount"), null, "active cache settings mount must vanish after uninstall");
    assert.equal(dom.settingsBody.hasAttribute("data-ekd-containment"), false, "settings containment must release cleanly");
    assert.ok(cleanups.includes("cache-guard:slot"));
    assert.ok(cleanups.includes("cache-guard:toolbar"));
    assert.ok(cleanups.includes("model-config:provider-form"));
    assert.ok(cleanups.includes("accounts:floating"));
  } finally {
    await harness.cleanup();
  }
});

test("providerEnhance bridge stays disabled in zero-plugin/safeMode states and tracks ui:provider-form plugin lifecycle", async () => {
  const dom = buildOfficialHostDOM();
  let safeMode = false;
  let activePlugins: Array<{
    id: string;
    version: string;
    updatedAt: string;
    enabled: boolean;
    state?: string;
    apiVersion: number;
    capabilities: string[];
    token: string;
    entry: { renderer: string };
  }> = [];

  const harness = installRendererInHarness({
    dom,
    pluginsProvider: () => activePlugins,
    safeModeProvider: () => safeMode,
    pluginModules: {
      "kimicode-plus.accounts": {
        activate() { return () => {}; },
      },
      "kimicode-plus.model-config": {
        activate(ctx) {
          const h = ctx.ui.mount("provider-form", el => {
            const node = dom.doc.createElement("div");
            node.className = "test-mc-bridge-card";
            el.append(node as unknown as Node);
            return () => node.remove();
          });
          return () => h.dispose();
        },
      },
    },
  });

  try {
    await harness.install();
    const pluginsBridge = harness.windowObj.__ekdPlugins as { sync(): Promise<void> };
    const ui = harness.windowObj.__ekdNativeUI as { openSettings(tab?: string): Promise<void> };
    await pluginsBridge.sync();
    dom.selectOfficialTab("providers");
    await ui.openSettings("providers");
    await new Promise(resolve => setTimeout(resolve, 50));

    // 1. Zero plugins: never enabled even after opening providers settings tab.
    assert.equal(harness.providerEnhanceLog.installCalls[0]?.enabled, false);
    assert.equal(harness.providerEnhanceLog.setEnabledCalls.includes(true), false);
    assert.equal(harness.providerEnhanceLog.currentEnabled, false);

    // 2. Enter safeMode and exit safeMode with zero plugins: still never enabled.
    safeMode = true;
    await pluginsBridge.sync();
    assert.equal(harness.providerEnhanceLog.currentEnabled, false);
    safeMode = false;
    await pluginsBridge.sync();
    await ui.openSettings("providers");
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.equal(harness.providerEnhanceLog.setEnabledCalls.includes(true), false, "exiting safeMode with 0 plugins must not enable providerEnhance");
    assert.equal(harness.providerEnhanceLog.currentEnabled, false);

    // 3. Enabling a plugin WITHOUT ui:provider-form keeps providerEnhance disabled.
    activePlugins = [
      {
        id: "kimicode-plus.accounts",
        version: "1.0.0",
        updatedAt: "2026-12-03T00:00:00Z",
        enabled: true,
        state: "ENABLED",
        apiVersion: 2,
        capabilities: ["ui:settings-slot", "ui:floating"],
        token: "tok-acc",
        entry: { renderer: "renderer.js" },
      },
    ];
    await pluginsBridge.sync();
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.equal(harness.providerEnhanceLog.setEnabledCalls.includes(true), false);
    assert.equal(harness.providerEnhanceLog.currentEnabled, false);

    // 4. Enabling kimicode-plus.model-config (ui:provider-form) automatically activates providerEnhance.
    activePlugins = [
      ...activePlugins,
      {
        id: "kimicode-plus.model-config",
        version: "1.0.0",
        updatedAt: "2026-12-03T00:00:00Z",
        enabled: true,
        state: "ENABLED",
        apiVersion: 2,
        capabilities: ["ui:provider-form", "ui:settings-slot", "models:read", "models:write"],
        token: "tok-mc",
        entry: { renderer: "renderer.js" },
      },
    ];
    await pluginsBridge.sync();
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(harness.providerEnhanceLog.currentEnabled, true, "enabling ui:provider-form plugin must activate providerEnhance");
    assert.ok(dom.providerForm.querySelector(".test-mc-bridge-card"));

    // 5. Entering safeMode immediately disables providerEnhance and clears decorations.
    const clearsBeforeSafe = harness.providerEnhanceLog.clearDecorationsCount;
    safeMode = true;
    await pluginsBridge.sync();
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.equal(harness.providerEnhanceLog.currentEnabled, false, "safeMode must disable providerEnhance");
    assert.ok(harness.providerEnhanceLog.clearDecorationsCount > clearsBeforeSafe);
    assert.equal(dom.providerForm.querySelector(".test-mc-bridge-card"), null);

    // 6. Exiting safeMode while model-config remains enabled re-enables providerEnhance.
    safeMode = false;
    await pluginsBridge.sync();
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(harness.providerEnhanceLog.currentEnabled, true);

    // 7. Disabling model-config (leaving only accounts) disables providerEnhance and releases decorations.
    const clearsBeforeDisable = harness.providerEnhanceLog.clearDecorationsCount;
    activePlugins = activePlugins.filter(item => item.id !== "kimicode-plus.model-config");
    await pluginsBridge.sync();
    await ui.openSettings("providers");
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(harness.providerEnhanceLog.currentEnabled, false, "disabling ui:provider-form plugin must disable providerEnhance");
    assert.ok(harness.providerEnhanceLog.clearDecorationsCount > clearsBeforeDisable);

    // 8. Pure helper checks: faulted/tripped/disabled contract/non-host surface stay disabled.
    const modelPlugin = {
      id: "kimicode-plus.model-config",
      version: "1.0.0",
      enabled: true,
      state: "ENABLED",
      capabilities: ["ui:provider-form"],
    };
    const trippedBreaker = createFallbackFaultBreaker();
    trippedBreaker.recordActivationFailure("kimicode-plus.model-config", new Error("boom"));
    assert.equal(hasActiveProviderFormPlugin({ safeMode: true, pluginList: [modelPlugin], faultBreaker: null }), false);
    assert.equal(hasActiveProviderFormPlugin({ safeMode: false, pluginList: [{ ...modelPlugin, state: "FAULTED" }], faultBreaker: null }), false);
    assert.equal(hasActiveProviderFormPlugin({ safeMode: false, pluginList: [modelPlugin], faultBreaker: trippedBreaker }), false);
    assert.equal(hasActiveProviderFormPlugin({ safeMode: false, pluginList: [modelPlugin], faultBreaker: null }), true);

    const calls: string[] = [];
    const stubHandle = {
      install() {},
      remove() {},
      setEnabled(v: boolean) { calls.push(`set:${v}`); },
      clearDecorations() { calls.push("clear"); },
    };
    assert.equal(
      syncProviderEnhanceBridge(
        {
          removed: false,
          safeMode: false,
          pluginList: [modelPlugin],
          faultBreaker: null,
          contracts: { byId: { "dom.settings_providers": { id: "dom.settings_providers", group: "dom", label: "p", status: "disabled" } }, probes: [], state: createDOMContractState(), sidebarMode: "standard" },
          providerEnhance: stubHandle,
        },
        "host",
      ),
      false,
    );
    assert.deepEqual(calls, ["set:false", "clear"]);
    assert.equal(
      syncProviderEnhanceBridge(
        {
          removed: false,
          safeMode: false,
          pluginList: [modelPlugin],
          faultBreaker: null,
          contracts: { byId: { "dom.settings_providers": { id: "dom.settings_providers", group: "dom", label: "p", status: "available" } }, probes: [], state: createDOMContractState(), sidebarMode: "standard" },
          providerEnhance: stubHandle,
        },
        "settings",
      ),
      false,
    );
  } finally {
    await harness.cleanup();
  }
});

test("Stage 3 Low #2: zero-plugin clean state skips proactive session.watch and establishes/releases watch with plugin lifecycle", async () => {
  // 1) Pure helper checks.
  assert.equal(
    shouldWatchActiveSession({
      removed: false,
      safeMode: false,
      features: { multiSession: false },
      plugins: null,
      pluginReleases: new Map(),
      pluginActivating: new Map(),
      sessionHandle: null,
    }),
    false,
  );
  assert.equal(
    shouldWatchActiveSession({
      removed: false,
      safeMode: false,
      features: { multiSession: true },
      plugins: null,
      pluginReleases: new Map(),
      pluginActivating: new Map(),
      sessionHandle: null,
    }),
    true,
  );
  assert.equal(
    shouldWatchActiveSession({
      removed: false,
      safeMode: true,
      features: { multiSession: false },
      plugins: {} as never,
      pluginReleases: new Map([["p1", () => {}]]),
      pluginActivating: new Map(),
      sessionHandle: null,
    }),
    false,
  );
  assert.equal(
    shouldWatchActiveSession({
      removed: true,
      safeMode: false,
      features: { multiSession: true },
      plugins: {} as never,
      pluginReleases: new Map([["p1", () => {}]]),
      pluginActivating: new Map(),
      sessionHandle: null,
    }),
    false,
  );

  // 2) Full renderer.js lifecycle: 0 plugins -> enable plugin -> switch session -> disable all plugins.
  const dom = buildOfficialHostDOM();
  let pluginsEnabled = false;
  const harness = installRendererInHarness({
    dom,
    pluginsProvider: () =>
      pluginsEnabled
        ? [
            {
              id: "kimicode-plus.watcher",
              version: "1.0.0",
              revision: 1,
              updatedAt: "2026-12-03T07:00:00Z",
              enabled: true,
              state: "ENABLED",
              apiVersion: 2,
              capabilities: [],
              token: "tok-watcher",
              entry: { renderer: "renderer.js" },
            },
          ]
        : [],
    pluginModules: {
      "kimicode-plus.watcher": {
        activate() {},
      },
    },
  });

  try {
    const installed = await harness.install();
    assert.equal(installed.status, "installed");
    const pluginsBridge = harness.windowObj.__ekdPlugins as { sync(): Promise<void> };
    await pluginsBridge.sync();
    await new Promise(resolve => setTimeout(resolve, 35));

    // Zero plugins on startup and session switch -> zero session.watch calls.
    dom.switchActiveSession("sess-2");
    await new Promise(resolve => setTimeout(resolve, 35));
    assert.equal(harness.recordedActions.includes("session.watch"), false, "zero-plugin startup & session switch must not call session.watch");

    // Enabling a plugin triggers reconcilePlugins and subscribes to current active session (sess-2).
    pluginsEnabled = true;
    await pluginsBridge.sync();
    await new Promise(resolve => setTimeout(resolve, 40));
    const watchCountAfterEnable = harness.recordedActions.filter(a => a === "session.watch").length;
    assert.equal(watchCountAfterEnable, 1, "enabling a plugin must establish session.watch for active session");

    // Switching sessions while plugin is enabled updates subscription.
    dom.switchActiveSession("sess-3");
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.equal(harness.recordedActions.filter(a => a === "session.unwatch").length, 1);
    assert.equal(harness.recordedActions.filter(a => a === "session.watch").length, 2);

    // Disabling all plugins releases the watched session and stops future session.watch calls.
    pluginsEnabled = false;
    await pluginsBridge.sync();
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.equal(harness.recordedActions.filter(a => a === "session.unwatch").length, 2, "disabling all plugins must unwatch active session");

    dom.switchActiveSession("sess-4");
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.equal(harness.recordedActions.filter(a => a === "session.watch").length, 2, "switching sessions after disabling all plugins must not call session.watch");
  } finally {
    await harness.cleanup();
  }
});

test("Stage 3 re-review Medium #5 e2e: renderer.js wires account-menu dynamic slot cleanly across zero-plugin, open/close, contract-disable, and plugin-disable", async () => {
  const dom = buildOfficialHostDOM();
  // Start with .user-menu closed to verify dynamic mounting when opened later.
  dom.userMenu.remove();

  let accountsEnabled = false;
  let menuMounts = 0;
  let menuCleanups = 0;
  const harness = installRendererInHarness({
    dom,
    pluginsProvider: () =>
      accountsEnabled
        ? [
            {
              id: "kimicode-plus.accounts",
              version: "1.0.0",
              revision: 1,
              updatedAt: "2026-12-03T08:00:00Z",
              enabled: true,
              state: "ENABLED",
              apiVersion: 2,
              capabilities: ["ui:settings", "ui:settings-slot", "ui:floating", "accounts:read", "accounts:manage", "commands"],
              token: "tok-acc-e2e",
              entry: { renderer: "renderer.js" },
            },
          ]
        : [],
    pluginModules: {
      "kimicode-plus.accounts": {
        activate(ctx) {
          ctx.ui.mount("account-menu", el => {
            menuMounts += 1;
            const group = el.ownerDocument.createElement("div");
            group.dataset.ekdpAccountMenu = "true";
            group.textContent = "切换账号";
            el.append(group);
            return () => {
              menuCleanups += 1;
              group.remove();
            };
          });
        },
      },
    },
  });

  try {
    const installed = await harness.install();
    assert.equal(installed.status, "installed");
    const pluginsBridge = harness.windowObj.__ekdPlugins as { sync(): Promise<void> };
    await pluginsBridge.sync();
    await new Promise(resolve => setTimeout(resolve, 35));

    // 1) Zero plugins installed: opening .user-menu injects nothing.
    dom.doc.body.append(dom.userMenu);
    harness.triggerMutation();
    await new Promise(resolve => setTimeout(resolve, 35));
    assert.equal(dom.userMenu.querySelectorAll(".ekdp-slot-account-menu").length, 0);
    assert.equal(dom.userMenu.querySelectorAll("[data-ekdp-account-menu]").length, 0);

    // 2) Close .user-menu, enable accounts plugin, then open .user-menu -> mounts dynamically.
    dom.userMenu.remove();
    harness.triggerMutation();
    accountsEnabled = true;
    await pluginsBridge.sync();
    await new Promise(resolve => setTimeout(resolve, 35));
    assert.equal(menuMounts, 0, "must not mount account-menu while .user-menu is closed");

    dom.doc.body.append(dom.userMenu);
    harness.triggerMutation();
    await new Promise(resolve => setTimeout(resolve, 35));
    assert.equal(menuMounts, 1, "opening .user-menu must trigger account-menu mount");
    assert.equal(dom.userMenu.querySelectorAll(".ekdp-slot-account-menu [data-ekdp-account-menu]").length, 1);

    // 3) Closing .user-menu unmounts and runs cleanup.
    dom.userMenu.remove();
    harness.triggerMutation();
    await new Promise(resolve => setTimeout(resolve, 35));
    assert.equal(menuCleanups, 1);
    assert.equal(dom.userMenu.querySelectorAll(".ekdp-slot-account-menu").length, 0);

    // 4) Re-open .user-menu then disable plugin -> zero residue.
    dom.doc.body.append(dom.userMenu);
    harness.triggerMutation();
    await new Promise(resolve => setTimeout(resolve, 35));
    assert.equal(menuMounts, 2);
    assert.equal(dom.userMenu.querySelectorAll(".ekdp-slot-account-menu").length, 1);

    accountsEnabled = false;
    await pluginsBridge.sync();
    await new Promise(resolve => setTimeout(resolve, 35));
    assert.equal(menuCleanups, 2);
    assert.equal(dom.userMenu.querySelectorAll(".ekdp-slot-account-menu").length, 0);
    assert.equal(dom.userMenu.querySelectorAll("[data-ekdp-account-menu]").length, 0);
  } finally {
    await harness.cleanup();
  }
});

test("topbar update pill notifies only installed updatable plugins, supports batch update, dismiss-by-batch, and unified core+plugin popover", async () => {
  const dom = buildOfficialHostDOM();
  const origCreate = dom.doc.createElement.bind(dom.doc);
  dom.doc.createElement = (tag: string) => {
    const el = origCreate(tag) as FakeElement & { getBoundingClientRect?: () => Record<string, number> };
    el.getBoundingClientRect = () => ({ left: 960, right: 1120, top: 8, bottom: 36, width: 160, height: 28 });
    Object.defineProperty(el, "childElementCount", { get: () => el.children.length, configurable: true });
    return el;
  };
  const chatHeader = dom.doc.createElement("header");
  chatHeader.className = "chat-header";
  const chTail = dom.doc.createElement("div");
  chTail.className = "ch-tail";
  chatHeader.append(chTail);
  dom.doc.body.append(chatHeader);

  let coreUpdateStatus: Record<string, unknown> = {
    state: "idle",
    currentVersion: "0.2.26",
    updateAvailable: false,
    canApply: false,
  };
  let installedPlugins = [
    {
      id: "kimicode-plus.cache-guard",
      name: "缓存保活",
      version: "1.0.4",
      updatedAt: "2026-12-03T08:00:00Z",
      enabled: true,
      state: "ENABLED",
      apiVersion: 2,
      capabilities: ["ui:entry", "ui:right-panel"],
      token: "tok-cg",
      entry: { renderer: "renderer.js" },
    },
    {
      id: "kimicode-plus.accounts",
      name: "多账号切换",
      version: "1.1.3",
      updatedAt: "2026-12-03T08:00:00Z",
      enabled: true,
      state: "ENABLED",
      apiVersion: 2,
      capabilities: ["ui:settings-slot"],
      token: "tok-acc",
      entry: { renderer: "renderer.js" },
    },
  ];
  let pluginUpdates: Record<string, Record<string, unknown>> = {
    "kimicode-plus.cache-guard": {
      id: "kimicode-plus.cache-guard",
      name: "缓存保活",
      currentVersion: "1.0.4",
      latestVersion: "1.0.5",
      updateAvailable: true,
      installed: true,
      canApply: true,
      requiresCoreUpdate: false,
      needsConsent: true,
      addedCapabilities: ["ui:right-panel"],
    },
    // Uninstalled plugin in catalog updates MUST NOT trigger topbar alerts
    "kimicode-plus.uninstalled-extra": {
      id: "kimicode-plus.uninstalled-extra",
      name: "未安装插件",
      currentVersion: "",
      latestVersion: "2.0.0",
      updateAvailable: false,
      installAvailable: true,
      installed: false,
      canApply: true,
    },
  };
  const updatedPluginIds: string[] = [];

  const harness = installRendererInHarness({
    dom,
    pluginsProvider: () => installedPlugins,
    updateStatusProvider: () => coreUpdateStatus,
    pluginUpdatesProvider: () => pluginUpdates,
    onPluginUpdate(id, request) {
      assert.deepEqual(request, {
        installedOnly: true,
        expectedVersion: pluginUpdates[id]?.latestVersion,
        confirmCapabilities: true,
        confirmPrivileged: id === "kimicode-plus.accounts",
      });
      updatedPluginIds.push(id);
      delete pluginUpdates[id];
      installedPlugins = installedPlugins.map(item =>
        item.id === id ? { ...item, version: "1.0.5" } : item,
      );
    },
  });

  const deepText = (node: FakeElement | null | undefined): string =>
    node ? [node.textContent, ...node.children.map(child => deepText(child))].filter(Boolean).join(" ") : "";

  try {
    const installed = await harness.install();
    assert.equal(installed.status, "installed");
    await new Promise(resolve => setTimeout(resolve, 50));

    // 1) Only 1 installed plugin has an update; uninstalled plugin is ignored.
    const pill = chTail.querySelector('[data-ekd-update-pill="true"]') as FakeElement | null;
    assert.ok(pill, "installed updatable plugin must show topbar update pill");
    assert.ok(deepText(pill).includes("1 个插件可更新"), `unexpected pill label: ${deepText(pill)}`);

    // Click pill to open popover and verify only installed plugin is listed.
    pill.click();
    const pop = dom.doc.body.querySelector('[data-ekd-update-popover="true"]') as FakeElement | null;
    assert.ok(pop, "clicking pill must open update popover");
    assert.ok(deepText(pop).includes("缓存保活"));
    assert.ok(deepText(pop).includes("v1.0.4 → v1.0.5"));
    assert.equal(deepText(pop).includes("未安装插件"), false, "uninstalled plugin must not appear in update popover");
    assert.match(deepText(pop), /新增权限：ui:right-panel/);
    assert.match(deepText(pop), /即同意授予以上新增权限/);

    // 2) Dismiss current batch -> pill hides, then a newer version re-surfaces it.
    const dismissBtn = Array.from(pop.querySelectorAll("button")).find(b => deepText(b).trim() === "忽略本次更新");
    assert.ok(dismissBtn, "popover must render 忽略本次更新 button");
    dismissBtn.click();
    assert.equal(chTail.querySelector('[data-ekd-update-pill="true"]'), null, "dismissed batch must hide pill");

    pluginUpdates["kimicode-plus.accounts"] = {
      id: "kimicode-plus.accounts",
      name: "多账号切换",
      currentVersion: "1.1.3",
      latestVersion: "1.1.4",
      updateAvailable: true,
      installed: true,
      canApply: true,
      requiresCoreUpdate: false,
      needsConsent: true,
      addedCapabilities: ["process:spawn"],
      addedPrivileged: ["process:spawn"],
    };
    harness.emitEvent("plugins", { type: "plugins.updates_checked" });
    await new Promise(resolve => setTimeout(resolve, 50));

    const pill2 = chTail.querySelector('[data-ekd-update-pill="true"]') as FakeElement | null;
    assert.ok(pill2, "new plugin update batch must re-surface pill after prior dismiss");
    assert.ok(deepText(pill2).includes("2 个插件可更新"), `expected 2 plugins updatable, got ${deepText(pill2)}`);

    // Both update sections keep their actions. Privileged consent is explicit.
    coreUpdateStatus = {
      state: "available", currentVersion: "0.2.26", latestVersion: "0.2.27", updateAvailable: true, canApply: true,
    };
    harness.emitEvent("update", coreUpdateStatus);
    pill2.click();
    const pop2 = dom.doc.body.querySelector('[data-ekd-update-popover="true"]') as FakeElement | null;
    assert.ok(pop2);
    assert.match(deepText(pop2), /下载并更新/);
    assert.match(deepText(pop2), /忽略本次更新/);
    assert.match(deepText(pop2), /新增高权限：process:spawn/);
    const batchBtn = Array.from(pop2.querySelectorAll("button")).find(b => deepText(b).trim() === "一键全部更新") as (FakeElement & { disabled: boolean }) | undefined;
    assert.ok(batchBtn?.disabled);
    batchBtn.click();
    assert.deepEqual(updatedPluginIds, []);
    const consent = pop2.querySelector("input") as (FakeElement & { checked: boolean }) | null;
    assert.ok(consent);
    consent.checked = true;
    consent.dispatchEvent({ type: "change", target: consent, preventDefault() {}, stopPropagation() {} });
    assert.equal(batchBtn.disabled, false);
    batchBtn.click();
    await new Promise(resolve => setTimeout(resolve, 60));
    assert.deepEqual(updatedPluginIds, ["kimicode-plus.cache-guard", "kimicode-plus.accounts"]);
    assert.ok(chTail.querySelector('[data-ekd-update-pill="true"]'), "independent core update remains visible");
    pill2.click();

    // 4) Unified Core + Installed Plugin (blocked by minCoreVersion) popover.
    coreUpdateStatus = {
      state: "available",
      currentVersion: "0.2.25",
      latestVersion: "0.2.26",
      updateAvailable: true,
      canApply: true,
      releaseNotes: "核心更新说明",
    };
    pluginUpdates = {
      "kimicode-plus.cache-guard": {
        id: "kimicode-plus.cache-guard",
        name: "缓存保活",
        currentVersion: "1.0.5",
        latestVersion: "1.0.6",
        updateAvailable: true,
        installed: true,
        canApply: false,
        hostCompatible: true,
        minCoreVersion: "0.2.27",
        requiresCoreUpdate: true,
        cannotApplyReason: "Needs a higher version",
      },
    };
    harness.emitEvent("update", coreUpdateStatus);
    harness.emitEvent("plugins", { type: "plugins.updates_checked" });
    await new Promise(resolve => setTimeout(resolve, 50));

    const pill3 = chTail.querySelector('[data-ekd-update-pill="true"]') as FakeElement | null;
    assert.ok(pill3, "combined core+plugin updates must render single unified pill");
    assert.ok(deepText(pill3).includes("有新版本"), `expected core label, got ${deepText(pill3)}`);
    pill3.click();
    const pop3 = dom.doc.body.querySelector('[data-ekd-update-popover="true"]') as FakeElement | null;
    assert.ok(pop3);
    assert.ok(deepText(pop3).includes("发现新版本 v0.2.26"));
    assert.ok(deepText(pop3).includes("已安装插件更新（1）"));
    assert.ok(deepText(pop3).includes("需先升核心"));
    const ignoreCore = Array.from(pop3.querySelectorAll("button")).find(b => deepText(b).trim() === "忽略此版本");
    assert.ok(ignoreCore);
    ignoreCore.click();
    const pluginsOnly = chTail.querySelector('[data-ekd-update-pill="true"]') as FakeElement | null;
    assert.ok(pluginsOnly);
    pluginsOnly.click();
    const blocked = dom.doc.body.querySelector('[data-ekd-update-popover="true"]') as FakeElement;
    assert.match(deepText(blocked), /需先升核心/);
    assert.doesNotMatch(deepText(blocked), /一键全部更新/);
  } finally {
    await harness.cleanup();
  }
});

test("update pill mounts after .ch-spacer inside Kimi Code 1.7.0 chat-header and falls back cleanly when chat-header unmounts", async () => {
  const dom = buildOfficialHostDOM();
  const origCreate = dom.doc.createElement.bind(dom.doc);
  dom.doc.createElement = (tag: string) => {
    const el = origCreate(tag) as FakeElement & { getBoundingClientRect?: () => Record<string, number> };
    el.getBoundingClientRect = () => ({ left: 820, right: 920, top: 12, bottom: 36, width: 100, height: 24 });
    Object.defineProperty(el, "childElementCount", { get: () => el.children.length, configurable: true });
    return el;
  };

  // Sidebar header with .ch > .ch-tail (Kimi Code 1.7.0 macOS)
  const side = dom.doc.createElement("aside");
  side.className = "side macos-desktop history-nav";
  const sideCh = dom.doc.createElement("div");
  sideCh.className = "ch";
  const sideTail = dom.doc.createElement("div");
  sideTail.className = "ch-tail";
  sideCh.append(sideTail);
  side.append(sideCh);

  // Main chat header without .ch-tail (Kimi Code 1.7.0)
  const chatHeader = dom.doc.createElement("header");
  chatHeader.className = "chat-header macos-desktop";
  const chId = dom.doc.createElement("div");
  chId.className = "ch-id";
  const chMore = dom.doc.createElement("button");
  chMore.className = "ch-act-more";
  const chSpacer = dom.doc.createElement("div");
  chSpacer.className = "ch-spacer";
  const chSessionInfo = dom.doc.createElement("button");
  chSessionInfo.className = "ch-session-info";
  const chToggles = dom.doc.createElement("div");
  chToggles.className = "ch-toggles";
  chatHeader.append(chId, chMore, chSpacer, chSessionInfo, chToggles);
  dom.doc.body.append(side, chatHeader);

  const harness = installRendererInHarness({
    dom,
    pluginsProvider: () => [],
    updateStatusProvider: () => ({
      state: "available",
      currentVersion: "0.2.28",
      latestVersion: "0.2.29",
      updateAvailable: true,
      canApply: true,
    }),
  });

  try {
    await harness.install();
    await new Promise(resolve => setTimeout(resolve, 40));

    const pillInHeader = chatHeader.querySelector('[data-ekd-update-pill="true"]');
    assert.ok(pillInHeader, "update pill must mount inside header.chat-header");
    assert.equal(sideTail.querySelector('[data-ekd-update-pill="true"]'), null, "sidebar .ch-tail must not capture the pill when chat-header is visible");
    assert.equal(chSpacer.nextElementSibling, pillInHeader, "pill must be inserted right after .ch-spacer");
    assert.equal(pillInHeader.nextElementSibling, chSessionInfo, "pill must appear before .ch-session-info");

    // When chat-header unmounts (e.g. switching to empty welcome page), pill falls back to sidebar .ch-tail.
    chatHeader.remove();
    harness.emitEvent("update", {
      state: "available",
      currentVersion: "0.2.28",
      latestVersion: "0.2.29",
      updateAvailable: true,
      canApply: true,
    });
    await new Promise(resolve => setTimeout(resolve, 40));

    const pillInSide = sideTail.querySelector('[data-ekd-update-pill="true"]');
    assert.ok(pillInSide, "update pill must fall back to sidebar .ch-tail when chat-header unmounts");
  } finally {
    await harness.cleanup();
  }
});

function featureNoticeHarness(currentVersion: string) {
  const dom = buildOfficialHostDOM();
  const origCreate = dom.doc.createElement.bind(dom.doc);
  dom.doc.createElement = (tag: string) => {
    const el = origCreate(tag) as FakeElement & { getBoundingClientRect?: () => Record<string, number> };
    el.getBoundingClientRect = () => ({ left: 960, right: 1120, top: 8, bottom: 36, width: 160, height: 28 });
    Object.defineProperty(el, "childElementCount", { get: () => el.children.length, configurable: true });
    return el;
  };
  const chatHeader = dom.doc.createElement("header");
  chatHeader.className = "chat-header";
  const chTail = dom.doc.createElement("div");
  chTail.className = "ch-tail";
  chatHeader.append(chTail);
  dom.doc.body.append(chatHeader);

  const deepText = (node: FakeElement | null | undefined): string =>
    node ? [node.textContent, ...node.children.map(child => deepText(child))].filter(Boolean).join(" ") : "";

  const harness = installRendererInHarness({
    dom,
    pluginsProvider: () => [],
    updateStatusProvider: () => ({ state: "idle", currentVersion, updateAvailable: false, canApply: false }),
  });
  const pill = () => chTail.querySelector('[data-ekd-update-pill="true"]');
  const popup = () => dom.doc.body.querySelector('[data-ekd-update-popover="true"]');
  const click = (label: string) => {
    const button = popup()?.querySelectorAll('button').find(node => deepText(node).trim() === label);
    assert.ok(button, `${label} missing in ${deepText(popup())}`);
    button.click();
  };
  return { harness, dom, chTail, deepText, pill, popup, click };
}

for (const linkTag of ["div", "button"]) test(`1.9 Extensions shows a single installed core entry and a separate plugin tab with notice navigation via ${linkTag}`, async () => {
  const { harness, dom, pill, click } = featureNoticeHarness("0.2.38");
  const { doc, settingsTabList } = dom;
  const dialog = settingsTabList.parentElement!;
  const add = (parent: typeof dialog, className: string, tag = "div") => {
    const node = doc.createElement(tag);
    node.className = className;
    parent.append(node);
    return node;
  };
  dom.tabs.plugins!.remove();
  const link = add(settingsTabList, "tab tab--external", linkTag);
  link.setAttribute("data-settings-link", "extensions");
  const external = linkTag === "button" ? link : add(link, "", "button");
  external.addEventListener("click", () => dialog.remove());
  const page = add(doc.body, "ext-page");
  const body = add(page, "ext-body");
  const tabs = add(add(body, "ext-header"), "ui-page-tabs");
  const market = add(tabs, "ui-page-tabs__tab", "button");
  const installed = add(tabs, "ui-page-tabs__tab is-on", "button");
  for (const button of [market, installed]) {
    button.setAttribute("role", "tab");
    button.setAttribute("aria-selected", String(button === installed));
  }
  const input = Object.assign(add(add(body, "ext-search"), "", "input"), { value: "" });
  const search = add(body, "ext-search__menu");
  const kind = add(add(body, "ext-kind-tabs"), "ext-kind-tab", "button");
  kind.setAttribute("aria-selected", "true");
  const list = add(add(body, "ext-scroll--list"), "ext-container--list");
  const original = add(list, "pp-view");
  const focused: string[] = [];
  (harness.windowObj as unknown as Window).addEventListener("ekd:focus-plugin", event => focused.push((event as CustomEvent).detail.id));
  const row = () => list.querySelector("[data-ekd-core-row]");
  const panel = () => body.querySelector("[data-ekd-ext-panel]");
  try {
    await harness.install();
    for (let i = 0; i < 50 && !(row() && pill()); i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(row());
    assert.equal(settingsTabList.querySelector("[data-ekd-settings-tab]"), null);
    assert.equal(list.firstElementChild, row());
    row()!.click();
    assert.equal(harness.mountedSurfaces.at(-1), "settings");
    panel()!.querySelector(".ekd-ext-back")!.click();
    assert.equal(panel(), null);
    input.value = "KimiCode+ 核心";
    page.dispatchEvent({ type: "input", target: input, preventDefault() {}, stopPropagation() {} });
    const result = search.querySelector("[data-ekd-core-result]")!;
    let prevented = false;
    result.dispatchEvent({ type: "mousedown", target: result, preventDefault() { prevented = true; }, stopPropagation() {} });
    assert.equal(prevented, true);
    result.click();
    assert.equal(panel()?.getAttribute("data-ekd-ext-panel"), "settings");
    dialog.dispatchEvent({ type: "click", target: external, preventDefault() {}, stopPropagation() {} });
    assert.equal(panel(), null);
    input.value = "other";
    page.dispatchEvent({ type: "input", target: input, preventDefault() {}, stopPropagation() {} });
    assert.equal(search.querySelector("[data-ekd-core-result]"), null);
    assert.equal(row(), null);
    input.value = "";
    page.dispatchEvent({ type: "input", target: input, preventDefault() {}, stopPropagation() {} });
    assert.ok(row());
    const tab = tabs.querySelector("[data-ekd-ext-tab]")!;
    tab.click();
    assert.equal(harness.mountedSurfaces.at(-1), "settings-plugins");
    assert.equal(installed.getAttribute("aria-selected"), "false");
    assert.equal(tab.getAttribute("aria-selected"), "true");
    tabs.dispatchEvent({ type: "click", target: installed, preventDefault() {}, stopPropagation() {} });
    assert.equal(panel(), null);
    assert.equal(installed.getAttribute("aria-selected"), "true");
    kind.setAttribute("aria-selected", "false");
    harness.triggerMutation();
    for (let i = 0; i < 50 && row(); i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(row(), null);
    pill()!.click();
    click("任务接力");
    click("查看任务接力插件");
    for (let i = 0; i < 50 && !focused.length; i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.deepEqual(focused, ["kimicode-plus.relay"]);
    assert.equal(dialog.isConnected, false);
    assert.equal(tabs.querySelectorAll("[data-ekd-ext-tab]").length, 1);
    assert.equal(body.querySelectorAll("[data-ekd-ext-panel]").length, 1);
  } finally { await harness.cleanup(); }
  assert.equal(panel(), null);
  assert.equal(tabs.querySelector("[data-ekd-ext-tab]"), null);
  assert.equal(installed.getAttribute("aria-selected"), "true");
  assert.equal(original.parentElement, list);
});

test("1.9 settings fall back to dialog tabs when the main Extensions page is missing", async () => {
  const { harness, dom, pill, click } = featureNoticeHarness("0.2.38");
  const { doc, settingsBody, settingsTabList } = dom;
  const dialog = settingsTabList.parentElement!;
  const layout = doc.createElement("div");
  layout.className = "sd";
  const nav = doc.createElement("nav");
  nav.className = "settings-tabs";
  nav.setAttribute("role", "tablist");
  settingsTabList.removeAttribute("role");
  const link = doc.createElement("div");
  link.className = "tab tab--external";
  link.setAttribute("data-settings-link", "extensions");
  link.append(doc.createElement("button"));
  settingsTabList.insertBefore(link, dom.tabs.plugins!);
  dom.tabs.plugins!.remove();
  settingsBody.parentElement!.remove();
  nav.append(settingsTabList);
  layout.append(nav, settingsBody);
  dialog.append(layout);
  const focused: string[] = [];
  const win = harness.windowObj as unknown as Window;
  win.addEventListener("ekd:focus-plugin", event => focused.push((event as CustomEvent).detail.id));
  const standalone = () => settingsTabList.querySelector('[data-ekd-settings-tab="plugins-ekd"]');
  try {
    assert.equal(findSettingsDialogParts(doc as unknown as Document)?.body === (settingsBody as unknown as Element), true);
    await harness.install();
    const ui = harness.windowObj.__ekdNativeUI as { openSettings(tab: string): Promise<void> };
    for (let n = 0; n < 50 && !(standalone() && pill()); n++) await new Promise(resolve => setTimeout(resolve, 10));
    const plus = settingsTabList.querySelector('[data-ekd-settings-tab="kimicode-plus"]');
    assert.ok(plus);
    assert.ok(standalone());
    assert.equal(findOfficialSettingsTab(doc as unknown as Document, "plugins"), null);
    assert.equal(evaluateDOMContracts(doc as unknown as Document).byId["dom.settings_plugins"]?.status, "available");
    plus.click();
    assert.equal(harness.mountedSurfaces.at(-1), "settings");
    standalone()!.click();
    assert.equal(harness.mountedSurfaces.at(-1), "settings-plugins");
    assert.equal(standalone()!.getAttribute("aria-selected"), "true");
    assert.equal(plus.getAttribute("aria-selected"), "false");
    let reselected = 0;
    win.addEventListener("ekd:plugins-tab-reselect", () => { reselected++; });
    standalone()!.click();
    assert.equal(reselected, 1);
    await ui.openSettings("account");
    assert.equal(settingsBody.hasAttribute("data-ekd-containment"), false);
    assert.equal(settingsBody.querySelector(".ekd-settings-mount"), null);
    await ui.openSettings("plugins-ekd");
    assert.equal(harness.mountedSurfaces.at(-1), "settings-plugins");
    await ui.openSettings("kimicode-plus");
    pill()!.click();
    click("任务接力");
    click("查看任务接力插件");
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.deepEqual(focused, ["kimicode-plus.relay"]);
    assert.equal(settingsTabList.querySelectorAll('[data-ekd-settings-tab="plugins-ekd"]').length, 1);
    assert.equal(settingsBody.querySelectorAll(".ekd-settings-mount").length, 1);
    assert.equal(link.parentElement, settingsTabList);
  } finally { await harness.cleanup(); }
  assert.equal(standalone(), null);
  assert.equal(settingsBody.hasAttribute("data-ekd-containment"), false);
});

for (const detailOpen of [false, true]) {
  test(`image notice on an unsegmented plugin panel ${detailOpen ? "shows a navigation error without hiding other notices" : "focuses the image plugin immediately"}`, async () => {
    const { harness, dom, deepText, pill, click } = featureNoticeHarness("0.2.37");
    const panel = dom.doc.createElement("section");
    panel.className = "plugins-panel";
    if (detailOpen) {
      const detail = dom.doc.createElement("div");
      detail.className = "plugin-details";
      panel.append(detail);
    }
    dom.panels.plugins = panel;
    dom.settingsBody.append(panel);
    dom.selectOfficialTab("plugins");
    const focused: string[] = [];
    (harness.windowObj as unknown as Window).addEventListener("ekd:focus-plugin", event => focused.push((event as CustomEvent).detail.id));
    try {
      await harness.install();
      await new Promise(resolve => setTimeout(resolve, 40));
      pill()!.click();
      click("图片侧边预览");
      click("管理图片预览");
      await new Promise(resolve => setTimeout(resolve, 100));
      const alert = dom.doc.body.querySelector('[data-ekd-feature-error="true"]');
      if (detailOpen) {
        assert.match(deepText(alert), /返回官方插件列表/);
        assert.deepEqual(focused, []);
      } else {
        assert.equal(alert, null);
        assert.deepEqual(focused, ["kimicode-plus.context-images"]);
      }
      harness.emitEvent("update", { state: "idle", currentVersion: "0.2.37" });
      await new Promise(resolve => setTimeout(resolve, 40));
      assert.match(deepText(pill()), /4 项新功能/);
    } finally {
      await harness.cleanup();
    }
    assert.equal(dom.doc.body.querySelector('[data-ekd-feature-error="true"]'), null);
  });
}

test("feature details are read individually, including on outside close and after a core upgrade", async () => {
  const key = "ekd.featureNoticeDismissed";
  const first = featureNoticeHarness("0.2.36");
  try {
    await first.harness.install();
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.match(first.deepText(first.pill()), /5 项新功能/);
    assert.equal(first.harness.localStorageMap.has(key), false);
    first.pill()!.click();
    assert.match(first.deepText(first.popup()), /新功能：模型设置/);
    for (const title of ["子代理池", "任务总览", "外观编辑", "浏览器扩展"]) {
      assert.ok(first.deepText(first.popup()).includes(title));
    }
    assert.doesNotMatch(first.deepText(first.popup()), /图片侧边预览/, "0.2.36 core must not advertise the 0.2.37-only image strip");
    first.harness.emitEvent("update", { state: "idle", currentVersion: "0.2.36" });
    assert.match(first.deepText(first.popup()), /新功能：模型设置/);
    first.click("任务总览");
    assert.match(first.deepText(first.popup()), /临时接管/);
    first.dom.doc.dispatchEvent({ type: "pointerdown", target: first.dom.doc.body, preventDefault() {}, stopPropagation() {} });
    assert.equal(first.popup(), null);
    assert.match(first.deepText(first.pill()), /3 项新功能/);
  } finally {
    await first.harness.cleanup();
  }
  const next = featureNoticeHarness("0.2.37");
  try {
    for (const [k, v] of first.harness.localStorageMap) next.harness.localStorageMap.set(k, v);
    await next.harness.install();
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.match(next.deepText(next.pill()), /4 项新功能/);
    next.pill()!.click();
    assert.match(next.deepText(next.popup()), /新功能：子代理池/);
    assert.doesNotMatch(next.deepText(next.popup()), /模型设置|任务总览/);
    next.click("外观编辑");
    next.click("知道了");
    assert.match(next.deepText(next.pill()), /2 项新功能/);
    next.pill()!.click();
    assert.match(next.deepText(next.popup()), /新功能：图片侧边预览/);
    assert.ok(next.deepText(next.popup()).includes("缩略图"));
    next.click("知道了");
    assert.match(next.deepText(next.pill()), /新功能：浏览器扩展/);
    next.pill()!.click();
    assert.match(next.deepText(next.popup()), /浏览器扩展桥接/);
    next.pill()!.click();
    assert.equal(next.pill(), null);
    next.harness.emitEvent("update", { state: "idle", currentVersion: "0.2.38" });
    assert.match(next.deepText(next.pill()), /3 项新功能/);
    next.pill()!.click();
    assert.doesNotMatch(next.deepText(next.popup()), /往期|模型设置/);
  } finally {
    await next.harness.cleanup();
  }
});

test("0.2.39 explains default image access once and preserves unread effort and cache topics", async () => {
  const key = "ekd.featureNoticeDismissed";
  for (const past of [[], ["v0.2.37-context-images"]]) {
    const { harness, pill, popup, click, deepText } = featureNoticeHarness("0.2.39");
    try {
      harness.localStorageMap.set(key, JSON.stringify(past));
      await harness.install();
      for (let n = 0; n < 50 && !pill(); n++) await new Promise(resolve => setTimeout(resolve, 10));
      assert.match(deepText(pill()), /新功能：图片侧边预览已预装/);
      pill()!.click();
      click("往期未读（8）");
      assert.equal(deepText(popup()).split("图片侧边预览").length, 2);
      assert.match(deepText(popup()), /缓存保活.*任务接力.*本地规划/);
      click("图片侧边预览已预装");
      assert.match(deepText(popup()), /默认启用.*读取会话中的工具图片.*停用或卸载/);
      click("知道了");
      assert.equal(pill(), null);
      assert.deepEqual(JSON.parse(harness.localStorageMap.get(key)!), [...past, "v0.2.39-context-images"]);
    } finally { await harness.cleanup(); }
  }
});

test("release notes let users choose a topic without consuming other or older notices", async () => {
  const key = "ekd.featureNoticeDismissed";
  for (const past of [[], ["v0.2.36-model-config", "v0.2.30-browser-ext"]]) {
    const { harness, pill, popup, click, deepText } = featureNoticeHarness("0.2.38");
    try {
      if (past.length) harness.localStorageMap.set(key, JSON.stringify(past));
      const seen = (): string[] => JSON.parse(harness.localStorageMap.get(key) || "[]");
      await harness.install();
      await new Promise(resolve => setTimeout(resolve, 40));
      assert.match(deepText(pill()), /3 项新功能/);
      pill()!.click();
      assert.match(deepText(popup()), /缓存保活.*任务接力.*本地规划/);
      assert.doesNotMatch(deepText(popup()), /模型设置|图片侧边预览/);
      click("往期未读（" + (6 - past.length) + "）");
      assert.match(deepText(popup()), /图片侧边预览/);
      if (past.length) assert.doesNotMatch(deepText(popup()), /模型设置|浏览器扩展/);
      assert.deepEqual(seen(), past);
      click("任务接力");
      assert.match(deepText(pill()), /2 项新功能/);
      assert.match(deepText(popup()), /每个阶段.*思考程度/);
      click("知道了");
      assert.deepEqual(seen(), [...past, "v0.2.38-relay-effort"]);
      assert.match(deepText(pill()), /2 项新功能/);
      pill()!.click();
      assert.doesNotMatch(deepText(popup()), /任务接力/);
      click("本次全部已读");
      assert.equal(pill(), null);
      assert.equal(seen().length, past.length + 3);
      assert.ok(!seen().includes("v0.2.37-context-images"));
    } finally { await harness.cleanup(); }
  }
});

test("release notice menu follows earlier and current reads across windows", async () => {
  const { harness, pill, popup, click, deepText } = featureNoticeHarness("0.2.38");
  try {
    await harness.install();
    await new Promise(resolve => setTimeout(resolve, 40));
    const win = harness.windowObj as unknown as { dispatchEvent(event: unknown): void };
    const sync = (...ids: string[]) => {
      const key = "ekd.featureNoticeDismissed", newValue = JSON.stringify(ids);
      harness.localStorageMap.set(key, newValue);
      win.dispatchEvent({ type: "storage", key, newValue });
    };
    pill()!.click();
    click("往期未读（6）");
    sync("v0.2.37-context-images");
    assert.match(deepText(popup()), /往期未读（5）/);
    assert.doesNotMatch(deepText(popup()), /图片侧边预览/);
    assert.match(deepText(pill()), /3 项新功能/);
    sync("v0.2.37-context-images", "v0.2.38-cache-fork");
    assert.match(deepText(pill()), /2 项新功能/);
    assert.doesNotMatch(deepText(popup()), /缓存保活/);
    sync("v0.2.37-context-images", "v0.2.38-cache-fork", "v0.2.38-relay-effort", "v0.2.38-planner-effort");
    assert.equal(popup(), null);
    assert.equal(pill(), null);
  } finally { await harness.cleanup(); }
});

test("legacy browser read markers stay hidden and update prompts never consume unread features", async () => {
  const key = "ekd.featureNoticeDismissed";
  for (const marker of ["v0.2.30-browser-ext", JSON.stringify(["v0.2.30-browser-ext", "future-notice"])]) {
    const { harness, deepText, pill, popup, click } = featureNoticeHarness("0.2.36");
    try {
      harness.localStorageMap.set(key, marker);
      await harness.install();
      await new Promise(resolve => setTimeout(resolve, 40));
      assert.match(deepText(pill()), /4 项新功能/);
      harness.emitEvent("update", { state: "available", currentVersion: "0.2.36", latestVersion: "0.2.37" });
      pill()!.click();
      assert.doesNotMatch(deepText(popup()), /模型设置/);
      click("忽略此版本");
      assert.match(deepText(pill()), /4 项新功能/);
      pill()!.click();
      assert.doesNotMatch(deepText(popup()), /浏览器扩展/);
      click("全部已读");
      assert.equal(pill(), null);
      const seen = JSON.parse(harness.localStorageMap.get(key)!);
      assert.ok(seen.includes("v0.2.30-browser-ext"));
      if (marker.includes("future-notice")) assert.ok(seen.includes("future-notice"));
    } finally {
      await harness.cleanup();
    }
  }
});

test("plugin spotlight and storage events remove only the read notices across windows", async () => {
  const { harness, pill, popup, deepText } = featureNoticeHarness("0.2.37");
  try {
    await harness.install();
    await new Promise(resolve => setTimeout(resolve, 40));
    const win = harness.windowObj as unknown as { dispatchEvent(event: unknown): void };
    const key = "ekd.featureNoticeDismissed";
    harness.localStorageMap.set(key, JSON.stringify(["v0.2.30-browser-ext"]));
    win.dispatchEvent(new harness.FakeCustomEvent("ekd:feature-notice-seen"));
    assert.match(deepText(pill()), /5 项新功能/);
    const value = JSON.stringify(["v0.2.30-browser-ext", "v0.2.36-cockpit"]);
    harness.localStorageMap.set(key, value);
    win.dispatchEvent({ type: "storage", key, newValue: value });
    assert.match(deepText(pill()), /4 项新功能/);
    pill()!.click();
    assert.doesNotMatch(deepText(popup()), /浏览器扩展|任务总览/);
  } finally {
    await harness.cleanup();
  }
});

test("one-time topbar feature notice appears on v0.2.30+ when idle, yields to updates, and dismisses permanently", async () => {
  const { dom, chTail, harness, deepText } = featureNoticeHarness("0.2.30");
  try {
    await harness.install();
    await new Promise(resolve => setTimeout(resolve, 40));

    const pill = chTail.querySelector('[data-ekd-update-pill="true"]') as FakeElement | null;
    assert.ok(pill, "v0.2.30+ must show one-time topbar feature notice when no updates are pending");
    assert.equal(pill.dataset.state, "feature");
    assert.ok(deepText(pill).includes("新功能：浏览器扩展"));

    // Real core update must take precedence over the feature notice.
    harness.emitEvent("update", {
      state: "available",
      currentVersion: "0.2.30",
      latestVersion: "0.2.31",
      updateAvailable: true,
      canApply: true,
    });
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.equal(pill.dataset.state, "available");
    assert.ok(deepText(pill).includes("有新版本"));

    // Return to idle -> feature notice comes back until user dismisses it.
    harness.emitEvent("update", {
      state: "idle",
      currentVersion: "0.2.30",
      updateAvailable: false,
      canApply: false,
    });
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.equal(pill.dataset.state, "feature");

    pill.click();
    const pop = dom.doc.body.querySelector('[data-ekd-update-popover="true"]') as FakeElement | null;
    assert.ok(pop, "clicking feature notice pill must open compact popover");
    assert.ok(deepText(pop).includes("新功能：浏览器扩展桥接"));
    const ackBtn = Array.from(pop.querySelectorAll("button")).find(b => deepText(b).trim() === "知道了");
    assert.ok(ackBtn, "popover must offer 知道了 dismiss button");
    ackBtn.click();

    assert.equal(chTail.querySelector('[data-ekd-update-pill="true"]'), null, "dismissed one-time feature notice must disappear");
    assert.equal(dom.doc.body.querySelector('[data-ekd-update-popover="true"]'), null);

    // Subsequent status events must NEVER re-show the dismissed one-time feature notice.
    harness.emitEvent("update", {
      state: "idle",
      currentVersion: "0.2.30",
      updateAvailable: false,
      canApply: false,
    });
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.equal(chTail.querySelector('[data-ekd-update-pill="true"]'), null, "dismissed notice must stay hidden permanently");
  } finally {
    await harness.cleanup();
  }
});

test("dismissing browser-ext spotlight after writing shared storage immediately hides the top-right feature pill", async () => {
  const dom = buildOfficialHostDOM();
  const chatHeader = dom.doc.createElement("header");
  chatHeader.className = "chat-header";
  const chTail = dom.doc.createElement("div");
  chTail.className = "ch-tail";
  chatHeader.append(chTail);
  dom.doc.body.append(chatHeader);

  const harness = installRendererInHarness({
    dom,
    pluginsProvider: () => [],
    updateStatusProvider: () => ({
      state: "idle",
      currentVersion: "0.2.30",
      updateAvailable: false,
      canApply: false,
    }),
  });

  try {
    await harness.install();
    await new Promise(resolve => setTimeout(resolve, 40));

    const pill = chTail.querySelector('[data-ekd-update-pill="true"]') as FakeElement | null;
    assert.ok(pill, "top-right feature pill should be visible initially");
    assert.equal(pill.dataset.state, "feature");

    // Match markBrowserExtSpotlightDismissed(): write storage BEFORE dispatching ekd:feature-notice-seen.
    const winObj = harness.windowObj as {
      localStorage?: { setItem(k: string, v: string): void };
      sessionStorage?: { setItem(k: string, v: string): void };
      dispatchEvent(e: unknown): void;
    };
    winObj.localStorage?.setItem("ekd.featureNoticeDismissed", JSON.stringify(["v0.2.30-browser-ext"]));
    winObj.sessionStorage?.setItem("ekd.featureNoticeDismissed", "v0.2.30-browser-ext");
    winObj.dispatchEvent(new harness.FakeCustomEvent("ekd:feature-notice-seen"));

    assert.equal(
      chTail.querySelector('[data-ekd-update-pill="true"]'),
      null,
      "top-right feature pill must disappear immediately when dismissed from PluginSettings spotlight",
    );
  } finally {
    await harness.cleanup();
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { build } from "vite";
import { actionAllowed } from "../src/plugin-runtime/bridge.js";
import type { SlotElement } from "../src/plugin-runtime/context.js";
import {
  createPluginRuntime,
  DARK_THEME_TOKENS,
  defaultTheme,
  ensureFloatingLayer,
  LIGHT_THEME_TOKENS,
  shouldActivateOnStartup,
} from "../src/plugin-runtime/runtime.js";
import {
  createUIKit,
  DEFAULT_KIT_STYLES,
  ensureUIKitStyles,
  KIT_STYLE_ATTRIBUTE,
} from "../src/plugin-runtime/ui/kit.js";
import {
  normalizeSettingsSchemaFields,
  renderSchemaSettings,
  validateSchemaField,
  validateSchemaValues,
} from "../src/plugin-runtime/schema-settings.js";
import { createEventChannel, createNativeHost, type SessionView } from "../src/native.js";
import {
  createFaultBreaker,
  DEFAULT_FAULT_LIMIT,
  DEFAULT_FAULT_WINDOW_MS,
  isPassiveRefusal,
  PASSIVE_REFUSAL_CODES,
} from "../src/plugin-runtime/fault-breaker.js";
import {
  api,
  applyHostUI,
  checkHostUI,
  connectHostTransport,
  describeHostUIStatus,
  devWatch,
  hostUIStatus,
  installOfficialPlugin,
  isHostUIHotUpdate,
  resetHostUI,
} from "../src/api.js";
import { entryPath as pluginEntryPath } from "../src/plugin-runtime/loader.js";
import {
  collectOfficialCatalogItems,
  describeOfficialCatalogItem,
} from "../src/lib/pluginCatalog.js";
import {
  createDOMContractState,
  evaluateDOMContracts,
  findAccountMenuAnchor,
  findChatHeaderTail,
  findComposerToolbarAnchor,
  findOfficialSettingsPanel,
  findOfficialSettingsSection,
  findOfficialSettingsTab,
  findRightPanelContainers,
  findSessionInfoAvailableContainers,
  findSessionInfoKeepAliveAnchor,
  findSettingsDialogParts,
  findSidebarFooter,
  findSidebarNewChatButtons,
  findSidebarToggleButton,
  hasActiveSettingsSubpage,
  isOfficialSettingsTabSelected,
  resolveSettingsSlotTarget,
} from "../src/plugin-runtime/contracts.js";
import type {
  PluginContext,
  PluginSettingsSchema,
  RuntimeRequest,
} from "../src/plugin-runtime/context.js";
import { FakeDocument, FakeElement, FakeObserver } from "./helpers/fake-dom.js";

function withMockGlobals<T>(
  overrides: Record<string, unknown>,
  fn: () => T,
): T {
  const saved = new Map<string, PropertyDescriptor | undefined>();
  for (const key of Object.keys(overrides)) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: overrides[key] });
  }
  try {
    return fn();
  } finally {
    for (const [key, desc] of saved) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete (globalThis as Record<string, unknown>)[key];
    }
  }
}

function makeMemoryTransport() {
  const storage = new Map<string, string>();
  const calls: Array<{ path: string; body: unknown }> = [];
  const request: RuntimeRequest = async (path, body) => {
    calls.push({ path, body });
    const params = ((body as { params?: Record<string, unknown> })?.params ?? {}) as Record<string, unknown>;
    if (path === "/plugin-runtime/storage.get") {
      const key = String(params.key ?? "");
      return { value: storage.has(key) ? { found: true, value: storage.get(key) } : { found: false } };
    }
    if (path === "/plugin-runtime/storage.set") {
      storage.set(String(params.key ?? ""), JSON.stringify(params.value));
      return { value: { saved: true } };
    }
    if (path === "/plugin-runtime/storage.delete") {
      storage.delete(String(params.key ?? ""));
      return { value: { deleted: true } };
    }
    if (path === "/plugin-runtime/storage.list") {
      return { value: { keys: [...storage.keys()] } };
    }
    if (path === "/plugin-runtime/commands.register") {
      return { value: { name: String(params.name ?? ""), pluginId: "test.plugin", pluginName: "Test", title: params.title } };
    }
    return { value: { ok: true, params } };
  };
  return { request, calls, storage };
}

// --- 1. Complete ui.theme() design tokens & light/dark fallbacks ------------

test("defaultTheme returns complete design tokens with cohesive light/dark fallbacks and host overrides", () => {
  const requiredTokens = [
    "--color-bg", "--color-bg-secondary", "--color-surface", "--color-surface-elevated",
    "--color-text", "--color-text-secondary", "--color-text-muted",
    "--color-line", "--color-border", "--color-hover", "--color-active",
    "--blue", "--color-accent", "--color-success", "--color-warning", "--color-danger",
    "--radius-sm", "--radius-md", "--radius-lg", "--shadow-sm", "--shadow-md",
    "--font-ui", "--font-mono", "--text-xs", "--text-sm", "--text-md",
    "--space-1", "--space-2", "--space-3", "--space-4", "--space-5", "--space-6",
  ] as const;

  const lightTheme = withMockGlobals(
    {
      document: { documentElement: { dataset: { colorScheme: "light" } } },
      getComputedStyle: () => ({ getPropertyValue: () => "" }),
      matchMedia: () => ({ matches: false }),
    },
    () => defaultTheme(),
  );
  assert.equal(lightTheme.scheme, "light");
  for (const token of requiredTokens) {
    assert.ok(lightTheme.tokens[token], `light theme missing ${token}`);
    assert.equal(lightTheme.tokens[token], LIGHT_THEME_TOKENS[token]);
  }

  const darkTheme = withMockGlobals(
    {
      document: { documentElement: { dataset: { colorScheme: "dark" } } },
      getComputedStyle: () => ({
        getPropertyValue: (name: string) => {
          if (name === "--color-bg") return "#0d0f12";
          if (name === "--blue") return "#3b82f6";
          if (name === "--mono") return '"JetBrains Mono", monospace';
          return "";
        },
      }),
      matchMedia: () => ({ matches: false }),
    },
    () => defaultTheme(),
  );
  assert.equal(darkTheme.scheme, "dark");
  assert.equal(darkTheme.tokens["--color-bg"], "#0d0f12");
  assert.equal(darkTheme.tokens["--blue"], "#3b82f6");
  assert.equal(darkTheme.tokens["--color-accent"], "#3b82f6", "--color-accent should inherit host --blue");
  assert.equal(darkTheme.tokens["--font-mono"], '"JetBrains Mono", monospace', "--font-mono should inherit host --mono");
  assert.equal(darkTheme.tokens["--color-surface"], DARK_THEME_TOKENS["--color-surface"]);
  assert.notEqual(lightTheme.tokens["--color-bg"], darkTheme.tokens["--color-bg"]);
  assert.notEqual(lightTheme.tokens["--color-text"], darkTheme.tokens["--color-text"]);
});

// --- 2. ctx.ui.kit components: creation, interaction, disposal & theme ------

test("createUIKit builds interactive .ekdp-kit-* components with theme semantics and leak-free disposal", () => {
  const doc = new FakeDocument();
  const managedHost = doc.createElement("div");
  managedHost.className = "ekdp-test-overlay-container";
  doc.body.append(managedHost);
  let scheme: "light" | "dark" = "dark";
  const kit = createUIKit({
    document: doc as unknown as Document,
    theme: () => ({ scheme, tokens: scheme === "dark" ? { ...DARK_THEME_TOKENS } : { ...LIGHT_THEME_TOKENS } }),
    overlayContainer: managedHost as unknown as HTMLElement,
  });

  // Button: click, disabled, loading, dispose
  let clicks = 0;
  const btn = kit.createButton({ label: "保存", variant: "primary", size: "sm", onClick: () => { clicks += 1; } });
  assert.equal(btn.getAttribute("data-ekdp-scheme"), null);
  assert.ok(btn.classList.contains("ekdp-kit-btn"));
  assert.ok(btn.classList.contains("ekdp-kit-btn--primary"));
  assert.ok(btn.classList.contains("ekdp-kit-btn--sm"));
  doc.body.append(btn as unknown as FakeElement);
  (btn as unknown as FakeElement).click();
  assert.equal(clicks, 1);
  btn.dispose();
  assert.equal((btn as unknown as FakeElement).listenerCount("click"), 0);
  assert.equal((btn as unknown as FakeElement).isConnected, false);

  let loadingClicks = 0;
  const loadingBtn = kit.createButton({ label: "提交", loading: true, onClick: () => { loadingClicks += 1; } });
  assert.equal(loadingBtn.getAttribute("aria-busy"), "true");
  assert.ok(loadingBtn.hasAttribute("disabled"));
  (loadingBtn as unknown as FakeElement).click();
  assert.equal(loadingClicks, 0);
  loadingBtn.dispose();

  // Input & Select
  let inputVal = "";
  let changedVal = "";
  const input = kit.createInput({
    value: "init",
    placeholder: "输入内容",
    ariaLabel: "名称",
    onInput: v => { inputVal = v; },
    onChange: v => { changedVal = v; },
  });
  assert.ok(input.classList.contains("ekdp-kit-input"));
  input.value = "updated";
  (input as unknown as FakeElement).dispatchEvent({ type: "input", preventDefault() {}, stopPropagation() {} });
  (input as unknown as FakeElement).dispatchEvent({ type: "change", preventDefault() {}, stopPropagation() {} });
  assert.equal(inputVal, "updated");
  assert.equal(changedVal, "updated");
  input.dispose();
  assert.equal((input as unknown as FakeElement).listenerCount("input"), 0);

  let selectVal = "";
  const select = kit.createSelect({
    value: "b",
    options: [{ value: "a", label: "选项 A" }, { value: "b", label: "选项 B" }],
    onChange: v => { selectVal = v; },
  });
  assert.ok(select.classList.contains("ekdp-kit-select"));
  assert.equal(select.value, "b");
  select.value = "a";
  (select as unknown as FakeElement).dispatchEvent({ type: "change", preventDefault() {}, stopPropagation() {} });
  assert.equal(selectVal, "a");
  select.dispose();
  assert.equal((select as unknown as FakeElement).listenerCount("change"), 0);

  // Switch
  let switched: boolean[] = [];
  const sw = kit.createSwitch({
    checked: false,
    label: "自动同步",
    description: "定时检查更新",
    onChange: next => switched.push(next),
  });
  assert.equal(sw.checked, false);
  assert.equal(sw.button.getAttribute("role"), "switch");
  assert.equal(sw.button.getAttribute("aria-checked"), "false");
  (sw.button as unknown as FakeElement).click();
  assert.equal(sw.checked, true);
  assert.equal(sw.button.getAttribute("aria-checked"), "true");
  assert.deepEqual(switched, [true]);
  sw.dispose();
  assert.equal((sw.button as unknown as FakeElement).listenerCount("click"), 0);

  // List with dynamic update and nested item disposal
  let disposedItems = 0;
  const list = kit.createList({
    items: ["x", "y"],
    renderItem: label => {
      const b = kit.createBadge({ label, tone: "info" });
      const origDispose = b.dispose;
      b.dispose = () => { disposedItems += 1; origDispose(); };
      return b;
    },
    emptyText: "无项目",
  });
  assert.equal((list as unknown as FakeElement).querySelectorAll(".ekdp-kit-list-item").length, 2);
  list.update([]);
  assert.equal(disposedItems, 2, "updating list must dispose previous rendered items");
  assert.equal((list as unknown as FakeElement).querySelector(".ekdp-kit-list-empty")?.textContent, "无项目");
  list.dispose();

  // Drawer: ESC closes, cleans document keydown listener, invokes onClose once
  let drawerClosed = 0;
  const drawer = kit.createDrawer({ title: "侧边抽屉", content: "详情内容", onClose: () => { drawerClosed += 1; } });
  assert.equal(drawer.isOpen, true);
  assert.equal(doc.listenerCount("keydown"), 1);
  doc.dispatchEvent({ type: "keydown", key: "Escape", preventDefault() {}, stopPropagation() {} });
  assert.equal(drawer.isOpen, false);
  assert.equal(drawerClosed, 1);
  assert.equal(doc.listenerCount("keydown"), 0, "ESC close must release document keydown listener");
  assert.equal((drawer as unknown as FakeElement).isConnected, false);
  drawer.dispose();

  // Modal: action button click + backdrop close + light scheme check
  scheme = "light";
  let modalClosed = 0;
  let actionClicked = 0;
  const modal = kit.createModal({
    title: "确认操作",
    content: "确定继续吗？",
    actions: [{ label: "确定", variant: "primary", onClick: () => { actionClicked += 1; } }],
    onClose: () => { modalClosed += 1; },
  });
  assert.equal(modal.getAttribute("data-ekdp-scheme"), null);
  assert.equal(modal.isOpen, true);
  const actionBtn = (modal as unknown as FakeElement).querySelector(".ekdp-kit-btn--primary")!;
  actionBtn.click();
  // Action click runs async microtask before closing.
  return Promise.resolve().then(() => {
    assert.equal(actionClicked, 1);
    assert.equal(modalClosed, 1);
    assert.equal(modal.isOpen, false);
    assert.equal(doc.listenerCount("keydown"), 0);
    modal.dispose();

    // Card, EmptyState, LoadingState, Badge
    const card = kit.createCard({ title: "概览", description: "说明", body: "主体", footer: "页脚" });
    const empty = kit.createEmptyState({ title: "空列表", description: "暂无内容", action: { label: "新建" } });
    const loading = kit.createLoadingState({ label: "同步中…" });
    const badge = kit.createBadge({ label: "正常", tone: "success" });
    assert.ok(card.classList.contains("ekdp-kit-card"));
    assert.ok(empty.classList.contains("ekdp-kit-empty"));
    assert.ok(loading.classList.contains("ekdp-kit-loading"));
    assert.ok(badge.classList.contains("ekdp-kit-badge--success"));
    card.dispose();
    empty.dispose();
    loading.dispose();
    badge.dispose();
  });
});

// --- 3. schema-settings.ts rendering, validation, saving & auto-settings ----

test("schema-settings validates, persists typed fields to ctx.storage, and mounts automatically without settings.js", async () => {
  const doc = new FakeDocument();
  const { request, storage } = makeMemoryTransport();
  storage.set("endpoint", JSON.stringify("https://api.example.com"));
  storage.set("interval", JSON.stringify(15));
  storage.set("enabled", JSON.stringify(true));

  const schema: PluginSettingsSchema = {
    title: "基础配置",
    description: "由插件清单自动生成",
    fields: [
      { key: "endpoint", type: "string", title: "接口地址", required: true, pattern: "^https://" },
      { key: "interval", type: "number", title: "轮询间隔", default: 10, min: 5, max: 60 },
      { key: "enabled", type: "boolean", title: "启用提醒", default: false },
      { key: "mode", type: "select", title: "模式", default: "fast", options: ["fast", { value: "safe", label: "安全模式" }] },
    ],
  };

  // Direct validation checks
  const bad = validateSchemaValues(schema, { endpoint: "http://bad", interval: "999", enabled: true, mode: "invalid" });
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.endpoint);
  assert.ok(bad.errors.interval);
  assert.ok(bad.errors.mode);

  const runtime = createPluginRuntime({
    slots: {},
    request,
    document: doc as unknown as Document,
  });

  const active = await runtime.activate(
    { activate: () => {} },
    {
      id: "test.schema",
      version: "1.0.0",
      granted: ["storage"],
      token: "tok",
      contributes: { settingsSchema: schema },
    },
  );

  const host = doc.createElement("div") as unknown as HTMLElement;
  doc.body.append(host as unknown as FakeElement);
  const handle = await active.mountSettings(null, host);

  const form = (host as unknown as FakeElement).querySelector("[data-ekdp-schema-form]")!;
  assert.ok(form, "schema form must mount without a custom settings.js");

  const endpointInput = form.querySelector('[data-ekdp-field-key="endpoint"] input') as unknown as HTMLInputElement;
  const intervalInput = form.querySelector('[data-ekdp-field-key="interval"] input') as unknown as HTMLInputElement;
  const modeSelect = form.querySelector('[data-ekdp-field-key="mode"] select') as unknown as HTMLSelectElement;
  const switchBtn = form.querySelector('[data-ekdp-field-key="enabled"] .ekdp-kit-switch')!;
  const saveBtn = form.querySelector(".ekdp-kit-btn--primary")!;
  const statusEl = form.querySelector(".ekdp-kit-schema-status")!;

  assert.equal(endpointInput.value, "https://api.example.com");
  assert.equal(intervalInput.value, "15");
  assert.equal(modeSelect.value, "fast");
  assert.equal(switchBtn.getAttribute("aria-checked"), "true");

  // Trigger validation error first (out-of-range number)
  intervalInput.value = "120";
  saveBtn.click();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.match(statusEl.textContent, /修正/);
  assert.equal(JSON.parse(storage.get("interval")!), 15, "invalid value must not overwrite storage");

  // Fix values and save
  endpointInput.value = "https://v2.example.com";
  intervalInput.value = "30";
  modeSelect.value = "safe";
  switchBtn.click(); // toggle true -> false
  saveBtn.click();
  await new Promise(resolve => setTimeout(resolve, 10));

  assert.match(statusEl.textContent, /已保存/);
  assert.equal(JSON.parse(storage.get("endpoint")!), "https://v2.example.com");
  assert.equal(JSON.parse(storage.get("interval")!), 30);
  assert.equal(JSON.parse(storage.get("enabled")!), false);
  assert.equal(JSON.parse(storage.get("mode")!), "safe");

  handle.dispose();
  assert.equal((host as unknown as FakeElement).children.length, 0);
  runtime.dispose();
});

test("renderSchemaSettings can also be mounted directly with ctx.ui.kit and resets defaults", async () => {
  const doc = new FakeDocument();
  const { request } = makeMemoryTransport();
  let capturedCtx: PluginContext | null = null;
  const runtime = createPluginRuntime({ slots: {}, request, document: doc as unknown as Document });
  await runtime.activate(
    { activate: ctx => { capturedCtx = ctx; } },
    { id: "test.direct", version: "1.0.0", granted: ["storage"], token: "t" },
  );
  const container = doc.createElement("div") as unknown as HTMLElement;
  const disp = await renderSchemaSettings(capturedCtx!, container, {
    fields: [{ key: "label", type: "string", default: "默认标题" }],
  });
  const input = (container as unknown as FakeElement).querySelector("input") as unknown as HTMLInputElement;
  input.value = "临时修改";
  const resetBtn = (container as unknown as FakeElement).querySelector(".ekdp-kit-btn--ghost")!;
  resetBtn.click();
  assert.equal(input.value, "默认标题");
  disp.dispose();
  runtime.dispose();
});

// --- 4. fault-breaker.ts sliding window, activation fatal, passiveRefusals --

test("PluginFaultBreaker enforces 5 faults / 60s sliding window, immediate activation fatal, and passiveRefusal allowlist", () => {
  let clock = 10_000;
  const trips: string[] = [];
  const breaker = createFaultBreaker({
    now: () => clock,
    onTrip: id => trips.push(id),
  });
  assert.equal(breaker.windowMs, DEFAULT_FAULT_WINDOW_MS);
  assert.equal(breaker.limit, DEFAULT_FAULT_LIMIT);

  // Passive refusals and 401 are ignored completely
  for (const code of PASSIVE_REFUSAL_CODES) {
    assert.equal(isPassiveRefusal({ code }), true);
    const d = breaker.record("p.passive", { code, message: "revoked" });
    assert.equal(d.ignored, true);
    assert.equal(d.tripped, false);
  }
  assert.equal(breaker.record("p.passive", { status: 401, message: "unauth" }).ignored, true);
  assert.equal(breaker.count("p.passive"), 0);
  assert.equal(breaker.isTripped("p.passive"), false);

  // Sliding window: 4 faults do not trip; advancing past 60s expires earlier faults
  for (let i = 0; i < 4; i += 1) {
    const d = breaker.record("p.flaky", new Error(`err-${i}`));
    assert.equal(d.tripped, false);
    assert.equal(d.fatal, false);
    assert.equal(d.count, i + 1);
    clock += 1000;
  }
  clock += 65_000; // all 4 earlier faults expired
  assert.equal(breaker.count("p.flaky"), 0);
  for (let i = 0; i < 4; i += 1) {
    assert.equal(breaker.record("p.flaky", new Error(`burst-${i}`)).tripped, false);
  }
  const fifth = breaker.record("p.flaky", new Error("burst-4"));
  assert.equal(fifth.tripped, true);
  assert.equal(fifth.fatal, true);
  assert.equal(breaker.isTripped("p.flaky"), true);
  assert.deepEqual(trips, ["p.flaky"]);

  // First activation failure is immediately fatal
  const act = breaker.recordActivationFailure("p.bad", new Error("init failed"));
  assert.equal(act.tripped, true);
  assert.equal(act.fatal, true);
  assert.equal(breaker.isTripped("p.bad"), true);
  assert.deepEqual(trips, ["p.flaky", "p.bad"]);

  breaker.reset("p.bad");
  assert.equal(breaker.isTripped("p.bad"), false);
});

test("runtime built-in faultBreaker automatically deactivates a plugin on 5th runtime fault", async () => {
  const doc = new FakeDocument();
  const { request } = makeMemoryTransport();
  const tripped: string[] = [];
  const runtime = createPluginRuntime({
    slots: { sidebar: () => doc.body as unknown as HTMLElement },
    request,
    document: doc as unknown as Document,
    onFaultTrip: id => tripped.push(id),
  });

  let savedCtx: PluginContext | null = null;
  await runtime.activate(
    { activate: ctx => { savedCtx = ctx; } },
    { id: "p.noisy", version: "1.0.0", granted: ["ui:sidebar"], token: "t" },
  );
  assert.ok(runtime.get("p.noisy"));

  for (let i = 0; i < 5; i += 1) {
    assert.throws(() => {
      savedCtx!.ui.mount("sidebar", () => {
        throw new Error(`boom-${i}`);
      });
    });
  }
  assert.equal(runtime.faultBreaker.isTripped("p.noisy"), true);
  assert.deepEqual(tripped, ["p.noisy"]);
  assert.equal(runtime.get("p.noisy"), null, "tripped plugin must be deactivated automatically");
  runtime.dispose();
});

// --- 5. Declarative activationEvents lazy activation & 3 new slots ----------

test("shouldActivateOnStartup preserves eager startup for legacy manifests and defers non-startup events", () => {
  assert.equal(shouldActivateOnStartup(undefined), true);
  assert.equal(shouldActivateOnStartup([]), true);
  assert.equal(shouldActivateOnStartup(["onStartup"]), true);
  assert.equal(shouldActivateOnStartup(["onCommand:ping", "onStartup"]), true);
  assert.equal(shouldActivateOnStartup(["onCommand:ping"]), false);
  assert.equal(shouldActivateOnStartup(["onEntry:open"]), false);
  assert.equal(shouldActivateOnStartup(["onSettings"]), false);
  assert.equal(shouldActivateOnStartup(["onSlot:composer-toolbar"]), false);
});

test("lazy activation defers module loading until first entry, command, settings, or slot trigger", async () => {
  const doc = new FakeDocument();
  const { request } = makeMemoryTransport();
  const entries = new Map<string, { id: string; title: string; open: () => void | Promise<void> }>();
  const runtime = createPluginRuntime({
    slots: {},
    request,
    document: doc as unknown as Document,
    entryHost: {
      register(pluginId, def) {
        const key = `${pluginId}:${def.id}`;
        entries.set(key, def);
        return { dispose: () => { entries.delete(key); } };
      },
    },
  });

  // 1) Lazy entry + command plugin
  let loadCount = 0;
  let activateCount = 0;
  let realEntryOpened = 0;
  runtime.registerLazy({
    id: "lazy.tool",
    version: "1.0.0",
    granted: ["ui:entry", "commands"],
    token: "tok-lazy",
    activationEvents: ["onEntry:panel", "onCommand:ping"],
    contributes: {
      entries: [{ id: "panel", title: "懒加载工具", slot: "entry" }],
      commands: [{ id: "ping", title: "Ping" }],
    },
    async load() {
      loadCount += 1;
      return {
        module: {
          async activate(ctx) {
            activateCount += 1;
            ctx.entry!.add({
              id: "panel",
              title: "懒加载工具",
              open: () => { realEntryOpened += 1; },
            });
            await ctx.commands!.register("ping", {
              title: "Ping",
              run: args => ({ pong: args }),
            });
          },
        },
      };
    },
  });

  // Before trigger: not loaded, not activated, static placeholder exists
  assert.equal(loadCount, 0);
  assert.equal(activateCount, 0);
  assert.equal(runtime.hasLazy("lazy.tool"), true);
  assert.equal(runtime.get("lazy.tool"), null);
  assert.ok(entries.has("lazy.tool:panel"), "static entry placeholder must be registered before activation");

  // Trigger via static placeholder click
  await entries.get("lazy.tool:panel")!.open();
  assert.equal(loadCount, 1);
  assert.equal(activateCount, 1);
  assert.equal(realEntryOpened, 1, "clicking placeholder must forward to real entry open()");
  assert.equal(runtime.hasLazy("lazy.tool"), false);
  assert.ok(runtime.get("lazy.tool"));

  // Command invocation works on activated plugin
  const pong = await runtime.invokeLocal({ ownerId: "lazy.tool", command: "ping", args: 42 });
  assert.deepEqual(pong, { pong: 42 });

  // 2) Lazy onCommand-only plugin activated directly via invokeLocal
  let cmdLoads = 0;
  runtime.registerLazy({
    id: "lazy.cmd",
    version: "1.0.0",
    granted: ["commands"],
    token: "tok-cmd",
    activationEvents: ["onCommand:hello"],
    contributes: { commands: [{ id: "hello", title: "Hello" }] },
    async load() {
      cmdLoads += 1;
      return {
        module: {
          async activate(ctx) {
            await ctx.commands!.register("hello", { run: v => `hi:${String(v)}` });
          },
        },
      };
    },
  });
  assert.equal(cmdLoads, 0);
  const answer = await runtime.invokeLocal({ ownerId: "lazy.cmd", command: "hello", args: "kimi" });
  assert.equal(cmdLoads, 1);
  assert.equal(answer, "hi:kimi");

  // 3) Lazy onSlot & onSettings plugins
  let slotLoads = 0;
  let settingsLoads = 0;
  runtime.registerLazy({
    id: "lazy.slot",
    version: "1.0.0",
    granted: ["ui:composer-toolbar"],
    token: "tok-slot",
    activationEvents: ["onSlot:composer-toolbar"],
    async load() {
      slotLoads += 1;
      return { module: { activate: () => {} } };
    },
  });
  runtime.registerLazy({
    id: "lazy.cfg",
    version: "1.0.0",
    granted: ["storage"],
    token: "tok-cfg",
    activationEvents: ["onSettings"],
    async load() {
      settingsLoads += 1;
      return { module: { activate: () => {} } };
    },
  });

  await runtime.triggerSlot("composer-toolbar");
  assert.equal(slotLoads, 1);
  assert.equal(settingsLoads, 0);

  await runtime.triggerActivation("onSettings", "lazy.cfg");
  assert.equal(settingsLoads, 1);

  runtime.dispose();
});

test("floating, settings-slot (official + contract-mismatch fallback), and composer-toolbar slots enforce grants and clean up on deactivate", async () => {
  const doc = new FakeDocument();
  const { request } = makeMemoryTransport();

  // Official settings dialog with selected "account" tab & panel, plus KimiCode+ fallback host
  const dialog = doc.createElement("div");
  dialog.className = "settings-dialog";
  const tabList = doc.createElement("div");
  tabList.className = "settings-tab-list";
  const accountTab = doc.createElement("button");
  accountTab.setAttribute("role", "tab");
  accountTab.setAttribute("data-tab", "account");
  accountTab.setAttribute("aria-selected", "true");
  accountTab.textContent = "账户";
  tabList.append(accountTab);
  const region = doc.createElement("section");
  region.className = "settings-region";
  const body = doc.createElement("div");
  body.className = "body";
  const officialPanel = doc.createElement("div");
  officialPanel.className = "panel";
  body.append(officialPanel);
  region.append(body);
  dialog.append(tabList, region);
  doc.body.append(dialog);

  const fallbackHost = doc.createElement("div");
  fallbackHost.setAttribute("data-ekd-settings-slot-fallback", "true");
  doc.body.append(fallbackHost);

  // Official composer with toolbar
  const composer = doc.createElement("div");
  composer.className = "composer";
  const composerToolbar = doc.createElement("div");
  composerToolbar.className = "composer-toolbar";
  composer.append(composerToolbar);
  doc.body.append(composer);

  const runtime = createPluginRuntime({
    slots: { settings: () => fallbackHost as unknown as HTMLElement },
    request,
    document: doc as unknown as Document,
  });

  // 1) Ungranted plugin is refused for all 3 new slots
  await runtime.activate(
    {
      activate(ctx) {
        assert.throws(() => ctx.ui.mount("floating", () => {}), /没有挂载 floating 的能力/);
        assert.throws(() => ctx.ui.mountSettingsSlot("account", () => {}), /没有挂载 settings-slot 的能力/);
        assert.throws(() => ctx.ui.mount("composer-toolbar", () => {}), /没有挂载 composer-toolbar 的能力/);
      },
    },
    { id: "p.denied", version: "1.0.0", granted: [], token: "t0" },
  );

  // 2) Granted plugin mounts floating, official settings-slot, fallback settings-slot, and composer-toolbar
  let cleanups = 0;
  await runtime.activate(
    {
      activate(ctx) {
        // floating
        ctx.ui.mount("floating", el => {
          const widget = el.ownerDocument.createElement("div");
          widget.textContent = "pet-hud";
          el.append(widget);
          return () => { cleanups += 1; };
        });

        // settings-slot matching official "account" panel
        ctx.ui.mountSettingsSlot("account", el => {
          const box = el.ownerDocument.createElement("div");
          box.textContent = "account-extra";
          el.append(box);
          return () => { cleanups += 1; };
        });

        // settings-slot for "lab" (unmatched official tab -> automatic fallback to KimiCode+ settings fallback card)
        ctx.ui.mount("settings-slot", el => {
          const box = el.ownerDocument.createElement("div");
          box.textContent = "lab-fallback";
          el.append(box);
          return () => { cleanups += 1; };
        }, { section: "lab" });

        // composer-toolbar
        ctx.ui.mount("composer-toolbar", el => {
          const btn = ctx.ui.kit.createButton({ label: "快捷操作", size: "sm" });
          el.append(btn);
          return () => { cleanups += 1; btn.dispose(); };
        });
      },
    },
    {
      id: "p.slots",
      version: "1.0.0",
      granted: ["ui:floating", "ui:settings-slot", "ui:composer-toolbar"],
      token: "t1",
    },
  );

  const floatingLayer = doc.querySelector("#ekdp-floating-layer")!;
  assert.ok(floatingLayer, "#ekdp-floating-layer must be created on document.body");
  assert.equal(floatingLayer.style.position, "fixed");
  assert.equal(floatingLayer.style.pointerEvents, "none");
  assert.equal(floatingLayer.style.zIndex, "9000");
  assert.equal(floatingLayer.children.length, 1);
  assert.equal(floatingLayer.children[0]!.style.pointerEvents, "auto");

  const accountMount = officialPanel.querySelector('[data-ekdp-settings-slot="account"]')!;
  assert.ok(accountMount, "matched section mounts into official settings panel");
  assert.equal(accountMount.getAttribute("data-ekdp-slot-fallback"), "false");

  const labFallbackMount = fallbackHost.querySelector('[data-ekdp-settings-slot="lab"]')!;
  assert.ok(labFallbackMount, "mismatched official section falls back to KimiCode+ settings area");
  assert.equal(labFallbackMount.getAttribute("data-ekdp-slot-fallback"), "true");
  assert.ok(labFallbackMount.classList.contains("ekdp-slot-settings-fallback"));

  assert.equal(composerToolbar.querySelectorAll(".ekdp-slot-composer-toolbar").length, 1);

  // Deactivate: all 4 mounts & managed floating layer cleaned up cleanly
  runtime.deactivate("p.slots");
  assert.equal(cleanups, 4);
  assert.equal(doc.querySelector("#ekdp-floating-layer"), null, "empty managed floating layer must be removed");
  assert.equal(officialPanel.querySelector('[data-ekdp-settings-slot="account"]'), null);
  assert.equal(fallbackHost.querySelector('[data-ekdp-settings-slot="lab"]'), null);
  assert.equal(composerToolbar.querySelectorAll(".ekdp-slot-composer-toolbar").length, 0);

  // Contract mismatch degradation for composer-toolbar when .composer is absent (must not throw)
  composer.remove();
  await runtime.activate(
    {
      activate(ctx) {
        const handle = ctx.ui.mount("composer-toolbar", () => {
          assert.fail("render should not run when composer anchor is absent");
        });
        handle.dispose();
      },
    },
    { id: "p.no-composer", version: "1.0.0", granted: ["ui:composer-toolbar"], token: "t2" },
  );

  runtime.dispose();
});

// --- 6. Stage 2 bridge actions, event scopes, context APIs, REST & SDK ------

test("stage 2 bridge actions, recovery/accounts event scopes, and context APIs enforce grants", async () => {
  const matrix: Array<[string, string]> = [
    ["sessions.prompts", "sessions:read"],
    ["sessions.wait", "sessions:read"],
    ["sessions.continue", "sessions:send"],
    ["tools.list", "sessions:read"],
    ["mcp.servers", "sessions:read"],
    ["mcp.test", "mcp:probe"],
    ["tasks.list", "sessions:read"],
    ["tasks.watch", "sessions:read"],
    ["tasks.unwatch", "sessions:read"],
    ["tasks.stop", "sessions:abort"],
    ["recovery.get", "metrics:read"],
    ["recovery.check", "recovery:manage"],
    ["recovery.watch", "recovery:manage"],
    ["recovery.unwatch", "recovery:manage"],
    ["accounts.list", "accounts:read"],
    ["accounts.refreshQuotas", "accounts:read"],
    ["accounts.switchPreflight", "accounts:manage"],
    ["accounts.switch", "accounts:manage"],
    ["accounts.cancelPending", "accounts:manage"],
  ];

  for (const [action, cap] of matrix) {
    assert.equal(actionAllowed(action, []), false, `${action} must be denied without ${cap}`);
    assert.equal(actionAllowed(action, [cap]), true, `${action} must be allowed with ${cap}`);
  }

  const { request, calls } = makeMemoryTransport();
  const runtime = createPluginRuntime({ slots: {}, request });

  await runtime.activate(
    {
      async activate(ctx) {
        assert.throws(() => ctx.events.on("recovery", () => {}), /没有订阅 recovery/);
        assert.throws(() => ctx.events.on("accounts", () => {}), /没有订阅 accounts/);

        await ctx.sessions!.watch("s1", { agentIds: ["sub-1", "sub-2"] });
        await ctx.sessions!.prompts({ id: "s1" });
        await ctx.sessions!.wait({ id: "s1", timeoutMs: 3000 });
        await ctx.sessions!.continue({ id: "s1" });
        await ctx.tools!.list({ id: "s1" });
        await ctx.mcp!.servers({ cwd: "/tmp" });
        await ctx.mcp!.test({ name: "github" });
        await ctx.tasks!.list({ id: "s1" });
        await ctx.tasks!.stop({ id: "s1", taskId: "t1" });
      },
    },
    {
      id: "p.stage2",
      version: "1.0.0",
      granted: ["sessions:read", "sessions:send", "sessions:abort", "mcp:probe"],
      token: "tok2",
    },
  );

  const actionPaths = calls.map(c => c.path);
  assert.deepEqual(actionPaths, [
    "/plugin-runtime/sessions.watch",
    "/plugin-runtime/sessions.prompts",
    "/plugin-runtime/sessions.wait",
    "/plugin-runtime/sessions.continue",
    "/plugin-runtime/tools.list",
    "/plugin-runtime/mcp.servers",
    "/plugin-runtime/mcp.test",
    "/plugin-runtime/tasks.list",
    "/plugin-runtime/tasks.stop",
  ]);
  assert.deepEqual(
    (calls[0]!.body as { params: unknown }).params,
    { id: "s1", agentIds: ["sub-1", "sub-2"] },
  );

  // Granted recovery & accounts event scopes subscribe cleanly
  await runtime.activate(
    {
      activate(ctx) {
        const sub1 = ctx.events.on("recovery", () => {});
        const sub2 = ctx.events.on("accounts", () => {});
        sub1.dispose();
        sub2.dispose();
      },
    },
    { id: "p.scopes", version: "1.0.0", granted: ["recovery:manage", "accounts:read"], token: "tok3" },
  );

  runtime.dispose();
});

test("api.ts exposes official install, host-ui hot-update, and devWatch endpoints with exact contracts", async () => {
  const seen: Array<{ path: string; method: string; body: unknown }> = [];
  connectHostTransport(async (path, init) => {
    const body = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
    seen.push({ path, method: init.method ?? "GET", body });
    if (path.includes("/desktop/actions/hostui.")) {
      return new Response(JSON.stringify({ value: { source: "embedded", activeDigest: "abc", coreCompatible: true, updateAvailable: false } }), { status: 200 });
    }
    if (path.endsWith("/plugins/dev-watch")) {
      return new Response(JSON.stringify({ items: [{ pluginId: "dev.demo", sourceDir: "/tmp/demo", startedAt: "2026-12-03T00:00:00Z" }] }), { status: 200 });
    }
    if (path.includes("/dev-watch")) {
      return new Response(JSON.stringify({ pluginId: "dev.demo", sourceDir: "/tmp/demo", startedAt: "2026-12-03T00:00:00Z" }), { status: 200 });
    }
    return new Response(JSON.stringify({ id: "kimicode-plus.cockpit", name: "驾驶舱", state: "DISABLED" }), { status: 200 });
  });

  try {
    const installed = await installOfficialPlugin("kimicode-plus.cockpit", {
      expectedVersion: "1.0.0",
      confirmCapabilities: true,
      confirmPrivileged: true,
    });
    assert.equal(installed.id, "kimicode-plus.cockpit");

    assert.equal((await hostUIStatus()).source, "embedded");
    assert.equal((await checkHostUI()).source, "embedded");
    assert.equal((await applyHostUI()).source, "embedded");
    assert.equal((await resetHostUI()).source, "embedded");

    const watches = await devWatch.list();
    assert.equal(watches.items.length, 1);
    await api.devWatch.start("dev.demo", "/tmp/demo");
    await api.devWatch.stop("dev.demo");

    assert.deepEqual(
      seen.map(item => `${item.method} ${item.path}`),
      [
        "POST /enhance/v1/plugins/kimicode-plus.cockpit/install-official",
        "POST /enhance/v1/desktop/actions/hostui.status",
        "POST /enhance/v1/desktop/actions/hostui.check",
        "POST /enhance/v1/desktop/actions/hostui.apply",
        "POST /enhance/v1/desktop/actions/hostui.reset",
        "GET /enhance/v1/plugins/dev-watch",
        "POST /enhance/v1/plugins/dev.demo/dev-watch",
        "DELETE /enhance/v1/plugins/dev.demo/dev-watch",
      ],
    );
  } finally {
    connectHostTransport(null);
  }
});

test("PluginSettings renders official catalog online-install UI and SDK package exports complete public types", () => {
  const settingsSource = readFileSync("src/components/PluginSettings.tsx", "utf8");
  assert.ok(settingsSource.includes("data-ekd-official-catalog"));
  assert.ok(settingsSource.includes("在线安装"));
  assert.ok(settingsSource.includes("api.plugins.installOfficial"));
  assert.ok(settingsSource.includes("confirmPrivileged"));

  const sdkSource = readFileSync("src/plugin-sdk/index.ts", "utf8");
  for (const symbol of [
    "PluginContext",
    "PluginTheme",
    "PluginThemeTokens",
    "PluginUIKit",
    "PluginContributes",
    "PluginActivationEvent",
    "SlotName",
    "Disposable",
    "BlockInfo",
    "ProxyRequestInit",
    "ProxyResponse",
    "TaskWatchOptions",
    "TaskUnwatchOptions",
    "TaskWatchResult",
  ]) {
    assert.ok(sdkSource.includes(symbol), `src/plugin-sdk/index.ts must export ${symbol}`);
  }
  assert.equal(existsSync("tsconfig.sdk.json"), true);
});

// --- 7. Stage 2 Review Fixes (High 2, Medium 3, 7, 8, 9) --------------------

interface RendererHarnessOptions {
  transport?: string;
  onBridgeRequest: (action: string, payload: Record<string, unknown>) => Promise<unknown> | unknown;
  loadPluginModule: (source: string, requiredExport: string) => Promise<unknown>;
  uiKitStyles?: string;
  setupDocument?: (doc: FakeDocument) => void;
  withContracts?: boolean;
  activationTimeoutMs?: number;
  rendererSource?: string;
  surface?: "host" | "plugin";
  nativeFeatures?: string[];
  onEnsureKitStyles?: (document: FakeDocument) => void;
}

let rendererBuild: Promise<string> | undefined;
function buildRendererSource() {
  return rendererBuild ??= build({ configFile: "vite.renderer.config.ts", logLevel: "silent", build: { write: false } }).then(bundle => {
    assert.ok(!Array.isArray(bundle) && "output" in bundle);
    const renderer = bundle.output.find(chunk => chunk.type === "chunk" && chunk.fileName === "renderer.js");
    assert.ok(renderer?.type === "chunk");
    return renderer.code;
  });
}

async function createRendererHarness(opts: RendererHarnessOptions) {
  const renderer = opts.rendererSource ?? readFileSync("../internal/desktop/assets/renderer.js", "utf8");
  const tmpDir = mkdtempSync(join(tmpdir(), "ekd-stage2-renderer-"));
  const hookKey = `__ekdStage2Hook_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const doc = new FakeDocument();
  opts.setupDocument?.(doc);
  const prevWindow = (globalThis as { window?: unknown }).window;
  const createdObservers: FakeObserver[] = [];
  class ScopedObserver extends FakeObserver {
    constructor(callback: (records: MutationRecord[]) => void) {
      super(callback);
      createdObservers.push(this);
    }
  }

  (globalThis as Record<string, unknown>)[hookKey] = {
    createPluginRuntime: (options: Parameters<typeof createPluginRuntime>[0]) => createPluginRuntime(opts.rendererSource ? {
      ...options,
      document: doc as unknown as Document,
      theme: () => withMockGlobals({ document: doc }, defaultTheme),
    } : options),
    ensureFloatingLayer,
    ensureUIKitStyles: (...args: Parameters<typeof ensureUIKitStyles>) => {
      opts.onEnsureKitStyles?.(doc);
      return ensureUIKitStyles(...args);
    },
    UI_KIT_STYLES: opts.uiKitStyles ?? DEFAULT_KIT_STYLES,
    shouldActivateOnStartup,
    pluginEntryPath,
    createDOMContractState,
    evaluateDOMContracts,
    findAccountMenuAnchor,
    findChatHeaderTail,
    findComposerToolbarAnchor,
    findOfficialSettingsPanel,
    findOfficialSettingsSection,
    findOfficialSettingsTab,
    findRightPanelContainers,
    findSessionInfoAvailableContainers,
    findSessionInfoKeepAliveAnchor,
    findSettingsDialogParts,
    findSidebarFooter,
    findSidebarNewChatButtons,
    findSidebarToggleButton,
    hasActiveSettingsSubpage,
    isOfficialSettingsTabSelected,
    resolveSettingsSlotTarget,
    createFaultBreaker,
    loadPluginModule: opts.loadPluginModule,
  };

  const moduleSource = [
    `const hooks = globalThis.${hookKey};`,
    `export const createPluginRuntime = (...args) => hooks.createPluginRuntime(...args);`,
    `export const ensureFloatingLayer = (...args) => hooks.ensureFloatingLayer(...args);`,
    `export const ensureUIKitStyles = (...args) => hooks.ensureUIKitStyles(...args);`,
    `export const UI_KIT_STYLES = hooks.UI_KIT_STYLES;`,
    `export const shouldActivateOnStartup = (...args) => hooks.shouldActivateOnStartup(...args);`,
    `export const pluginEntryPath = (...args) => hooks.pluginEntryPath(...args);`,
    `export const createDOMContractState = (...args) => hooks.createDOMContractState(...args);`,
    ...(opts.withContracts ? [
      `export const evaluateDOMContracts = (...args) => hooks.evaluateDOMContracts(...args);`,
      `export const findAccountMenuAnchor = (...args) => hooks.findAccountMenuAnchor(...args);`,
      `export const findChatHeaderTail = (...args) => hooks.findChatHeaderTail(...args);`,
      `export const findComposerToolbarAnchor = (...args) => hooks.findComposerToolbarAnchor(...args);`,
      `export const findOfficialSettingsPanel = (...args) => hooks.findOfficialSettingsPanel(...args);`,
      `export const findOfficialSettingsSection = (...args) => hooks.findOfficialSettingsSection(...args);`,
      `export const findOfficialSettingsTab = (...args) => hooks.findOfficialSettingsTab(...args);`,
      `export const findRightPanelContainers = (...args) => hooks.findRightPanelContainers(...args);`,
      `export const findSessionInfoAvailableContainers = (...args) => hooks.findSessionInfoAvailableContainers(...args);`,
      `export const findSessionInfoKeepAliveAnchor = (...args) => hooks.findSessionInfoKeepAliveAnchor(...args);`,
      `export const findSettingsDialogParts = (...args) => hooks.findSettingsDialogParts(...args);`,
      `export const findSidebarFooter = (...args) => hooks.findSidebarFooter(...args);`,
      `export const findSidebarNewChatButtons = (...args) => hooks.findSidebarNewChatButtons(...args);`,
      `export const findSidebarToggleButton = (...args) => hooks.findSidebarToggleButton(...args);`,
      `export const hasActiveSettingsSubpage = (...args) => hooks.hasActiveSettingsSubpage(...args);`,
      `export const isOfficialSettingsTabSelected = (...args) => hooks.isOfficialSettingsTabSelected(...args);`,
      `export const resolveSettingsSlotTarget = (...args) => hooks.resolveSettingsSlotTarget(...args);`,
    ] : []),
    `export const createFaultBreaker = (...args) => hooks.createFaultBreaker(...args);`,
    `export const loadPluginModule = (...args) => hooks.loadPluginModule(...args);`,
    `export const createEventChannel = () => ({ subscribe: () => () => {}, close() {} });`,
    `export const createEntryMountManager = () => ({ setEntries() {}, setSidebarNav() {}, sync() {}, ensure() {}, remove() {}, dispose() {} });`,
    `export const createNativeHost = () => ({ request: async () => ({}), subscribe: () => () => {}, close() {} });`,
    `export const mountSurface = () => ({ updateContext() {}, unmount() {} });`,
  ].join("\n");

  const blobURLs = new Map<string, string>();
  let blobSeq = 0;
  class FakeBlob {
    parts: unknown[];
    constructor(parts: unknown[]) { this.parts = parts; }
  }
  const fakeURL = {
    createObjectURL(blob: FakeBlob) {
      const file = join(tmpDir, `mod-${++blobSeq}.mjs`);
      writeFileSync(file, blob.parts.map(part => String(part)).join(""), "utf8");
      const url = pathToFileURL(file).href;
      blobURLs.set(url, file);
      return url;
    },
    revokeObjectURL(url: string) {
      blobURLs.delete(url);
    },
  };

  type TestEvent = { type: string; detail?: unknown };
  type Listener = (event: TestEvent) => void;
  const listeners = new Map<string, Set<Listener>>();
  const dispatch = (event: TestEvent) => {
    for (const listener of listeners.get(event.type) ?? []) listener(event);
  };
  const windowObj: Record<string, unknown> = {
    addEventListener(type: string, listener: Listener) {
      const registered = listeners.get(type) ?? new Set<Listener>();
      registered.add(listener);
      listeners.set(type, registered);
    },
    removeEventListener(type: string, listener: Listener) { listeners.get(type)?.delete(listener); },
    dispatchEvent: dispatch,
    requestAnimationFrame: (cb: () => void) => setTimeout(cb, 0),
    cancelAnimationFrame: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
    location: { href: "app://renderer/index.html" },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    fetch: async (_url: string, init: { body: string }) => {
      const req = JSON.parse(init.body) as { id: string; action: string; payload?: Record<string, unknown> };
      try {
        const result = await opts.onBridgeRequest(req.action, req.payload ?? {});
        return { ok: true, status: 200, json: async () => ({ protocol: 1, id: req.id, result }) };
      } catch (error) {
        const err = error as { status?: number; code?: string; message?: string };
        const status = err.status ?? 500;
        return {
          ok: false,
          status,
          json: async () => ({
            protocol: 1,
            id: req.id,
            error: { code: err.code ?? `HTTP_${status}`, message: err.message ?? String(error), status },
          }),
        };
      }
    },
  };
  (globalThis as { window?: unknown }).window = windowObj;

  const install = new Function(
    "window", "document", "MutationObserver", "URL", "Blob", "CustomEvent", "createProviderEnhance",
    `${renderer}\nreturn installNativeRenderer;`,
  )(
    windowObj,
    doc,
    ScopedObserver,
    fakeURL,
    FakeBlob,
    class CustomEvent {
      type: string;
      detail: unknown;
      constructor(type: string, init?: { detail?: unknown }) {
        this.type = type;
        this.detail = init?.detail;
      }
    },
    () => ({ install() {}, remove() {} }),
  ) as (options: Record<string, unknown>) => Promise<{ status: string }>;

  await install({
    endpoint: "http://127.0.0.1:19999",
    coreURL: "http://127.0.0.1:19998",
    bridgeKey: "test-key",
    surface: opts.surface ?? "host",
    pluginId: opts.surface === "plugin" ? W2_PLUGIN_ID : undefined,
    theme: "light",
    nativeFeatures: opts.nativeFeatures,
    instanceId: "inst-stage2",
    transport: opts.transport ?? "electron",
    activationTimeoutMs: opts.activationTimeoutMs,
    moduleSource,
    cssSource: "",
  });

  const cleanup = async () => {
    const ui = windowObj.__ekdNativeUI as { remove?: () => Promise<void> } | undefined;
    await ui?.remove?.();
    delete (globalThis as Record<string, unknown>)[hookKey];
    if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = prevWindow;
    rmSync(tmpDir, { recursive: true, force: true });
  };

  return {
    doc,
    windowObj,
    observers: createdObservers,
    dispatch,
    pluginsBridge: () => windowObj.__ekdPlugins as {
      sync: (opts?: { waitForActivationMs?: number }) => Promise<void>;
      invokeCommand: (target: { command: string; ownerId?: string; args?: unknown }) => Promise<unknown>;
      list: () => unknown[];
    },
    cleanup,
  };
}

test("High 2: runtime reports report.ready on eager and lazy activation, attaches revision to report.error, and triggers resync on rollback", async () => {
  const requests: Array<{ path: string; body: { token: string; params: Record<string, unknown> } }> = [];
  let syncReasons: string[] = [];
  let rollbackNext = false;

  const runtime = createPluginRuntime({
    slots: {},
    request: async (path, body) => {
      const typed = body as { token: string; params: Record<string, unknown> };
      requests.push({ path, body: typed });
      if (path === "/plugin-runtime/commands.register") {
        return { value: { name: String(typed.params.name ?? ""), pluginId: "p.lazy", pluginName: "Lazy" } };
      }
      if (path === "/plugin-runtime/report.error" && rollbackNext) {
        rollbackNext = false;
        return { value: { recorded: true, rolledBack: true, restoredVersion: "1.0.0", state: "ENABLED" } };
      }
      return { value: { ok: true } };
    },
    onSyncRequired: reason => { syncReasons.push(reason ?? ""); },
  });

  // 1) Eager activation sends report.ready with numeric revision
  await runtime.activate(
    { activate: () => {} },
    { id: "p.eager", version: "1.2.0", revision: 4, granted: [], token: "tok-eager" },
  );
  assert.deepEqual(requests, [
    { path: "/plugin-runtime/report.ready", body: { token: "tok-eager", params: { revision: 4, surface: "host" } } },
  ]);

  // 2) Lazy activation defers report.ready until first trigger, then commits revision
  requests.length = 0;
  runtime.registerLazy({
    id: "p.lazy",
    version: "2.0.0",
    revision: 7,
    granted: ["commands"],
    token: "tok-lazy",
    activationEvents: ["onCommand:ping"],
    contributes: { commands: [{ id: "ping", title: "Ping" }] },
    async load() {
      return {
        module: {
          async activate(ctx) {
            await ctx.commands!.register("ping", { run: () => "pong" });
          },
        },
      };
    },
  });
  assert.equal(requests.length, 0, "lazy plugin must not send report.ready before activation");
  assert.equal(await runtime.invokeLocal({ command: "ping", ownerId: "p.lazy" }), "pong");
  assert.ok(
    requests.some(r => r.path === "/plugin-runtime/report.ready" && r.body.token === "tok-lazy" && r.body.params.revision === 7),
    "lazy activation must submit report.ready with revision",
  );

  // 3) Activation failure reports fatal error with revision and invokes onSyncRequired when rolledBack=true
  requests.length = 0;
  rollbackNext = true;
  await assert.rejects(
    () => runtime.activate(
      { activate: () => { throw new Error("broken update"); } },
      { id: "p.broken", version: "1.3.0", revision: 9, granted: [], token: "tok-broken" },
    ),
    /broken update/,
  );
  await new Promise(resolve => setTimeout(resolve, 10));
  const errReport = requests.find(r => r.path === "/plugin-runtime/report.error");
  assert.ok(errReport, "activation failure must call report.error");
  const errParams = errReport.body.params as Record<string, unknown>;
  assert.equal(errReport.body.token, "tok-broken");
  assert.equal(errParams.fatal, true);
  assert.equal(errParams.revision, 9);
  assert.deepEqual(syncReasons, ["rollback"]);

  runtime.dispose();
});

test("High 2 e2e: renderer.js submits report.ready, attaches revision on activation/import failure, and auto-resyncs restored plugin on rolledBack", async () => {
  const readyReports: Array<{ token: string; params: Record<string, unknown> }> = [];
  const errorReports: Array<{ token: string; params: Record<string, unknown> }> = [];
  const activatedVersions: string[] = [];

  let currentPlugin = {
    id: "official.auto",
    version: "2.0.0",
    revision: 2,
    updatedAt: "2026-12-03T01:00:00Z",
    enabled: true,
    apiVersion: 2,
    capabilities: [] as string[],
    token: "tok-v2",
    entry: { renderer: "renderer.js" },
  };
  let failImportOnce = true;

  const harness = await createRendererHarness({
    onBridgeRequest(action, payload) {
      if (action === "features.list" || action === "features.get") return { multiSession: false };
      if (action === "core.fetch") {
        const path = String(payload.path ?? "");
        const body = payload.bodyBase64
          ? JSON.parse(Buffer.from(String(payload.bodyBase64), "base64").toString("utf8")) as { token: string; params: Record<string, unknown> }
          : null;
        if (path.endsWith("/plugins")) {
          return {
            status: 200,
            bodyBase64: Buffer.from(JSON.stringify({ items: [{ ...currentPlugin }] })).toString("base64"),
          };
        }
        if (path.includes("/assets/")) {
          return {
            status: 200,
            bodyBase64: Buffer.from(JSON.stringify({
              source: `version:${currentPlugin.version}`,
              version: currentPlugin.version,
              updatedAt: currentPlugin.updatedAt,
              capabilities: currentPlugin.capabilities,
            })).toString("base64"),
          };
        }
        if (path.endsWith("/plugin-runtime/report.ready") && body) {
          readyReports.push(body);
          return { status: 200, bodyBase64: Buffer.from(JSON.stringify({ value: { committed: true } })).toString("base64") };
        }
        if (path.endsWith("/plugin-runtime/report.error") && body) {
          errorReports.push(body);
          if (body.params.revision === 2) {
            currentPlugin = {
              ...currentPlugin,
              version: "1.9.0",
              revision: 3,
              updatedAt: "2026-12-03T01:01:00Z",
              token: "tok-v19",
            };
            return {
              status: 200,
              bodyBase64: Buffer.from(JSON.stringify({
                value: { recorded: true, rolledBack: true, restoredVersion: "1.9.0", state: "ENABLED" },
              })).toString("base64"),
            };
          }
          return { status: 200, bodyBase64: Buffer.from(JSON.stringify({ value: { recorded: true, stopped: true } })).toString("base64") };
        }
      }
      return {};
    },
    async loadPluginModule(source) {
      if (source === "version:2.0.0" && failImportOnce) {
        failImportOnce = false;
        throw new Error("corrupt v2.0.0 bundle");
      }
      const ver = source.replace(/^version:/, "");
      return {
        activate() {
          activatedVersions.push(ver);
        },
      };
    },
  });

  try {
    await harness.pluginsBridge().sync();
    // Wait briefly for rollback-triggered syncPlugins() to finish activating restored version 1.9.0
    for (let i = 0; i < 30 && readyReports.length === 0; i += 1) {
      await new Promise(resolve => setTimeout(resolve, 15));
    }
    assert.equal(errorReports.length, 1, "import failure must send report.error");
    assert.equal(errorReports[0]!.token, "tok-v2");
    assert.equal(errorReports[0]!.params.fatal, true);
    assert.equal(errorReports[0]!.params.revision, 2);

    assert.deepEqual(activatedVersions, ["1.9.0"], "rollback must trigger syncPlugins() and activate restored version");
    assert.equal(readyReports.length, 1, "restored version must submit report.ready");
    assert.equal(readyReports[0]!.token, "tok-v19");
    assert.equal(readyReports[0]!.params.revision, 3);
  } finally {
    await harness.cleanup();
  }
});

test("Medium 3: SettingsSurface & api.ts recognize host-ui source 'hot-update' and render version, digest, and reset button", async () => {
  assert.equal(isHostUIHotUpdate({ source: "hot-update" }), true);
  assert.equal(isHostUIHotUpdate({ source: "external" }), true);
  assert.equal(isHostUIHotUpdate({ source: "embedded" }), false);

  const hotSummary = describeHostUIStatus({
    source: "hot-update",
    activeVersion: "0.2.15",
    activeDigest: "abcdef0123456789fedcba",
    coreCompatible: true,
    updateAvailable: false,
  });
  assert.equal(hotSummary.isHotUpdate, true);
  assert.equal(hotSummary.showResetButton, true);
  assert.equal(hotSummary.resetButtonLabel, "重置回内嵌版");
  assert.ok(hotSummary.label.includes("v0.2.15"));
  assert.ok(hotSummary.label.includes("abcdef012345"));

  const embeddedSummary = describeHostUIStatus({
    source: "embedded",
    activeDigest: "1234567890abcdef1234",
    coreCompatible: true,
    updateAvailable: false,
  });
  assert.equal(embeddedSummary.isHotUpdate, false);
  assert.equal(embeddedSummary.showResetButton, false);
  assert.ok(embeddedSummary.label.includes("核心内嵌版"));
  assert.ok(embeddedSummary.label.includes("1234567890ab"));

  const settingsSurfaceSrc = readFileSync("src/components/SettingsSurface.tsx", "utf8");
  assert.ok(settingsSurfaceSrc.includes("describeHostUIStatus"), "SettingsSurface must use describeHostUIStatus");
  assert.ok(!settingsSurfaceSrc.includes('status.source === "external"'), "SettingsSurface must not hardcode only 'external'");

  connectHostTransport(async path => {
    if (path.includes("/desktop/actions/hostui.status")) {
      return new Response(JSON.stringify({
        value: { source: "hot-update", activeVersion: "0.2.15", activeDigest: "abcdef0123456789", coreCompatible: true, updateAvailable: false },
      }), { status: 200 });
    }
    return new Response("{}", { status: 200 });
  });
  try {
    const status = await hostUIStatus();
    assert.equal(status.source, "hot-update");
    assert.equal(isHostUIHotUpdate(status), true);
  } finally {
    connectHostTransport(null);
  }
});

test("Medium 7 e2e: onCommand lazy activation registers with real token on commandHost and works without commandHost (Windows CDP)", async () => {
  // 1) Electron mode with commandHost: pre-fetches token, registers command with real token, activates on invokeCommand
  const hostCommandCalls: Array<{ action: string; payload: Record<string, unknown> }> = [];
  let tokenFetches = 0;
  let electronLoads = 0;
  const readyRevisions: unknown[] = [];

  const electronHarness = await createRendererHarness({
    transport: "electron",
    onBridgeRequest(action, payload) {
      if (action === "features.list" || action === "features.get") return { multiSession: false };
      if (action.startsWith("plugin.command.")) {
        hostCommandCalls.push({ action, payload });
        if (action === "plugin.command.register") {
          assert.equal(payload.token, "tok-lazy-fetched", "commandHost.register must carry real fetched token");
          return { registered: true, ownerId: "lazy.cmd", command: payload.name };
        }
        return { removed: true };
      }
      if (action === "core.fetch") {
        const path = String(payload.path ?? "");
        const body = payload.bodyBase64
          ? JSON.parse(Buffer.from(String(payload.bodyBase64), "base64").toString("utf8")) as { token: string; params: Record<string, unknown> }
          : null;
        if (path.endsWith("/plugins")) {
          return {
            status: 200,
            bodyBase64: Buffer.from(JSON.stringify({
              items: [{
                id: "lazy.cmd",
                version: "1.0.0",
                revision: 5,
                updatedAt: "2026-12-03T02:00:00Z",
                enabled: true,
                apiVersion: 2,
                capabilities: ["commands"],
                contributes: { commands: [{ id: "lazy.ping", title: "Lazy Ping" }] },
                activationEvents: ["onCommand:lazy.ping"],
                entry: { renderer: "renderer.js" },
              }],
            })).toString("base64"),
          };
        }
        if (path.endsWith("/plugins/lazy.cmd/token")) {
          tokenFetches += 1;
          return { status: 200, bodyBase64: Buffer.from(JSON.stringify({ id: "lazy.cmd", token: "tok-lazy-fetched" })).toString("base64") };
        }
        if (path.includes("/assets/")) {
          return {
            status: 200,
            bodyBase64: Buffer.from(JSON.stringify({
              source: "lazy-cmd-src",
              version: "1.0.0",
              updatedAt: "2026-12-03T02:00:00Z",
              capabilities: ["commands"],
            })).toString("base64"),
          };
        }
        if (path.endsWith("/plugin-runtime/commands.register") && body) {
          return {
            status: 200,
            bodyBase64: Buffer.from(JSON.stringify({ value: { name: body.params.name, pluginId: "lazy.cmd", pluginName: "Lazy" } })).toString("base64"),
          };
        }
        if (path.endsWith("/plugin-runtime/report.ready") && body) {
          readyRevisions.push(body.params.revision);
          return { status: 200, bodyBase64: Buffer.from(JSON.stringify({ value: { committed: true } })).toString("base64") };
        }
      }
      return {};
    },
    async loadPluginModule() {
      electronLoads += 1;
      return {
        async activate(ctx: PluginContext) {
          await ctx.commands!.register("lazy.ping", {
            title: "Lazy Ping",
            run: args => ({ ok: true, echo: args }),
          });
        },
      };
    },
  });

  try {
    await electronHarness.pluginsBridge().sync();
    assert.equal(tokenFetches, 1, "lazy command plugin must fetch token upfront before commandHost.register");
    assert.equal(electronLoads, 0, "lazy command plugin must not load module before command invocation");
    assert.ok(
      hostCommandCalls.some(c => c.action === "plugin.command.register" && c.payload.name === "lazy.ping" && c.payload.token === "tok-lazy-fetched"),
      "bootstrap plugin.command.register must receive valid token and command name",
    );

    // Invoke via window.__ekdPlugins.invokeCommand (simulating bootstrap.js dispatch)
    const answer = await electronHarness.pluginsBridge().invokeCommand({
      command: "lazy.ping",
      ownerId: "lazy.cmd",
      args: { value: 99 },
    });
    assert.equal(electronLoads, 1);
    assert.deepEqual(answer, { ok: true, echo: { value: 99 } });
    assert.deepEqual(readyRevisions, [5], "lazy onCommand activation must submit report.ready");
  } finally {
    await electronHarness.cleanup();
  }

  // 2) Windows CDP mode (windowsLoopback => commandHost: undefined): local registry + invokeCommand + ctx.commands.invoke
  let cdpLoads = 0;
  let peerResult: unknown = null;
  const cdpHarness = await createRendererHarness({
    transport: "windows-cdp-loopback",
    onBridgeRequest(action, payload) {
      if (action === "features.list" || action === "features.get") return { multiSession: false };
      if (action === "core.fetch") {
        const path = String(payload.path ?? "");
        const body = payload.bodyBase64
          ? JSON.parse(Buffer.from(String(payload.bodyBase64), "base64").toString("utf8")) as { token: string; params: Record<string, unknown> }
          : null;
        if (path.endsWith("/plugins")) {
          return {
            status: 200,
            bodyBase64: Buffer.from(JSON.stringify({
              items: [
                {
                  id: "cdp.lazy",
                  version: "1.0.0",
                  revision: 1,
                  updatedAt: "2026-12-03T02:10:00Z",
                  enabled: true,
                  apiVersion: 2,
                  capabilities: ["commands"],
                  token: "tok-cdp-lazy",
                  contributes: { commands: [{ id: "cdp.echo", title: "CDP Echo" }] },
                  activationEvents: ["onCommand:cdp.echo"],
                  entry: { renderer: "lazy.js" },
                },
                {
                  id: "cdp.caller",
                  version: "1.0.0",
                  revision: 1,
                  updatedAt: "2026-12-03T02:10:00Z",
                  enabled: true,
                  apiVersion: 2,
                  capabilities: ["commands"],
                  token: "tok-cdp-caller",
                  entry: { renderer: "caller.js" },
                },
              ],
            })).toString("base64"),
          };
        }
        if (path.includes("/assets/")) {
          const isLazy = path.includes("lazy.js");
          return {
            status: 200,
            bodyBase64: Buffer.from(JSON.stringify({
              source: isLazy ? "cdp-lazy" : "cdp-caller",
              version: "1.0.0",
              updatedAt: "2026-12-03T02:10:00Z",
              capabilities: ["commands"],
            })).toString("base64"),
          };
        }
        if (path.endsWith("/plugin-runtime/commands.register") && body) {
          return {
            status: 200,
            bodyBase64: Buffer.from(JSON.stringify({ value: { name: body.params.name, pluginId: "cdp.lazy", pluginName: "CDP Lazy" } })).toString("base64"),
          };
        }
        if (path.endsWith("/plugin-runtime/commands.invoke") && body) {
          return {
            status: 200,
            bodyBase64: Buffer.from(JSON.stringify({
              value: { command: body.params.command, ownerId: "cdp.lazy", owner: "CDP Lazy", args: body.params.args },
            })).toString("base64"),
          };
        }
        if (path.endsWith("/plugin-runtime/report.ready")) {
          return { status: 200, bodyBase64: Buffer.from(JSON.stringify({ value: { committed: true } })).toString("base64") };
        }
      }
      return {};
    },
    async loadPluginModule(source) {
      if (source === "cdp-lazy") {
        cdpLoads += 1;
        return {
          async activate(ctx: PluginContext) {
            await ctx.commands!.register("cdp.echo", { run: v => `cdp:${String(v)}` });
          },
        };
      }
      return {
        async activate(ctx: PluginContext) {
          await ctx.commands!.register("caller.trigger", {
            run: async v => {
              peerResult = await ctx.commands!.invoke("cdp.echo", v);
              return peerResult;
            },
          });
        },
      };
    },
  });

  try {
    await cdpHarness.pluginsBridge().sync();
    assert.equal(cdpLoads, 0, "Windows CDP lazy command plugin must remain unloaded before invoke");

    // External call omitting ownerId resolves via local command registry and triggers lazy load
    const externalRes = await cdpHarness.pluginsBridge().invokeCommand({ command: "cdp.echo", args: "external" });
    assert.equal(cdpLoads, 1);
    assert.equal(externalRes, "cdp:external");

    // Peer plugin ctx.commands.invoke also routes cleanly without commandHost
    const callerRes = await cdpHarness.pluginsBridge().invokeCommand({ command: "caller.trigger", ownerId: "cdp.caller", args: "peer" });
    assert.equal(callerRes, "cdp:peer");
    assert.equal(peerResult, "cdp:peer");
  } finally {
    await cdpHarness.cleanup();
  }
});

test("Medium 8: light DOM UI Kit styles, Modal/Drawer permission boundaries, empty floating container cleanup, and callback fault breaker", async () => {
  const doc = new FakeDocument();
  let scheme: "light" | "dark" = "light";
  const themeFn = () => ({ scheme, tokens: scheme === "dark" ? { ...DARK_THEME_TOKENS } : { ...LIGHT_THEME_TOKENS } });

  // 1) Idempotent light DOM style injection + theme sync + teardown cleanup
  const style1 = ensureUIKitStyles(doc as unknown as Document, { theme: themeFn });
  const style2 = ensureUIKitStyles(doc as unknown as Document, { theme: themeFn });
  assert.equal(doc.head.querySelectorAll(`style[${KIT_STYLE_ATTRIBUTE}]`).length, 1, "light DOM kit styles must be idempotent");
  const styleNode = doc.head.querySelector(`style[${KIT_STYLE_ATTRIBUTE}]`)!;
  assert.ok(styleNode.textContent.includes(".ekdp-kit-btn"));
  assert.ok(styleNode.textContent.includes('--ekdp-bg: #ffffff'));
  scheme = "dark";
  style1.syncTheme();
  assert.ok(styleNode.textContent.includes('--ekdp-bg: #121212'), "theme sync must update light DOM CSS variables");
  style1.dispose();
  assert.equal(doc.head.querySelectorAll(`style[${KIT_STYLE_ATTRIBUTE}]`).length, 1, "style stays while refcount > 0");
  style2.dispose();
  assert.equal(doc.head.querySelectorAll(`style[${KIT_STYLE_ATTRIBUTE}]`).length, 0, "style removed when last handle disposes");

  // 2) Direct createUIKit without mountOverlay/overlayContainer refuses direct document.body mount
  const bareKit = createUIKit({ document: doc as unknown as Document });
  assert.throws(
    () => bareKit.createModal({ title: "禁止直挂", content: "x" }),
    /PLUGIN_OVERLAY_HOST_REQUIRED|禁止直接挂载/,
  );
  assert.throws(
    () => bareKit.createDrawer({ title: "禁止直挂", content: "x" }),
    /PLUGIN_OVERLAY_HOST_REQUIRED|禁止直接挂载/,
  );
  assert.equal(doc.body.children.length, 0, "refused modal/drawer must not pollute document.body");

  // 3) Plugin runtime: explicit floating layer passed by host (like renderer.js) is cleaned up when last floating plugin unmounts
  const sidebarHost = doc.createElement("div");
  sidebarHost.className = "sidebar-host";
  doc.body.append(sidebarHost);

  const explicitFloatingAnchor = () => ensureFloatingLayer(doc as unknown as Document) as unknown as HTMLElement;
  const faults: Array<{ id: string; code: string; fatal: boolean; count: number }> = [];
  const trippedIds: string[] = [];
  const breaker = createFaultBreaker({ limit: 5 });
  const { request } = makeMemoryTransport();

  const runtime = createPluginRuntime({
    slots: {
      sidebar: () => sidebarHost as unknown as HTMLElement,
      floating: explicitFloatingAnchor,
    },
    request,
    document: doc as unknown as Document,
    theme: themeFn,
    faultBreaker: breaker,
    onFault: (id, _error, decision) => faults.push({ id, code: decision.code, fatal: decision.fatal, count: decision.count }),
    onFaultTrip: id => trippedIds.push(id),
  });

  // 3a) Plugin WITHOUT ui:floating cannot create floating modal/drawer or mount into document.body,
  //     but MAY mount a contained modal inside its own managed sidebar container.
  let containedModal: ReturnType<PluginContext["ui"]["kit"]["createModal"]> | null = null;
  await runtime.activate(
    {
      activate(ctx) {
        assert.throws(() => ctx.ui.kit.createModal({ title: "无权弹窗", content: "denied" }), /ui:floating/);
        assert.throws(() => ctx.ui.kit.createDrawer({ title: "无权抽屉", content: "denied" }), /ui:floating/);
        assert.throws(
          () => ctx.ui.kit.createModal({ title: "伪造容器", content: "denied", container: doc.body as unknown as HTMLElement }),
          /自身受管容器|document\.body/,
        );
        ctx.ui.mount("sidebar", el => {
          containedModal = ctx.ui.kit.createModal({ title: "受管容器弹窗", content: "inside sidebar", container: el });
        });
      },
    },
    { id: "p.no-floating", version: "1.0.0", granted: ["ui:sidebar"], token: "tok-nf" },
  );
  assert.ok(containedModal, "plugin may create modal inside its own managed slot container");
  assert.ok((containedModal as unknown as FakeElement).classList.contains("is-contained"));
  assert.equal(doc.querySelector("#ekdp-floating-layer"), null, "no floating layer created for plugin without ui:floating");
  runtime.deactivate("p.no-floating");
  assert.equal(sidebarHost.children.length, 0, "deactivating plugin removes contained modal and sidebar container");

  // 3b) Two plugins WITH ui:floating share explicitly passed floating layer; modal/drawer get unified z-index
  //     and auto-close on deactivation; removing the last plugin removes the empty floating layer container.
  let modalA: ReturnType<PluginContext["ui"]["kit"]["createModal"]> | null = null;
  let drawerA: ReturnType<PluginContext["ui"]["kit"]["createDrawer"]> | null = null;
  await runtime.activate(
    {
      activate(ctx) {
        ctx.ui.mount("floating", el => {
          const badge = ctx.ui.kit.createBadge({ label: "hud-a" });
          el.append(badge);
          return () => badge.dispose();
        });
        modalA = ctx.ui.kit.createModal({ title: "浮层弹窗", content: "A" });
        drawerA = ctx.ui.kit.createDrawer({ title: "浮层抽屉", content: "A" });
      },
    },
    { id: "p.floatA", version: "1.0.0", granted: ["ui:floating"], token: "tok-fa" },
  );
  await runtime.activate(
    {
      activate(ctx) {
        ctx.ui.mount("floating", el => {
          const badge = ctx.ui.kit.createBadge({ label: "hud-b" });
          el.append(badge);
          return () => badge.dispose();
        });
      },
    },
    { id: "p.floatB", version: "1.0.0", granted: ["ui:floating"], token: "tok-fb" },
  );

  const floatingLayer = doc.querySelector("#ekdp-floating-layer")!;
  assert.ok(floatingLayer, "floating layer exists");
  assert.equal(doc.head.querySelectorAll(`style[${KIT_STYLE_ATTRIBUTE}]`).length, 1, "runtime injects light DOM kit styles for external slots");
  const overlayHosts = floatingLayer.querySelectorAll(".ekdp-kit-overlay-host");
  assert.equal(overlayHosts.length, 2, "modal and drawer mount under host-managed overlay wrappers");
  assert.equal(overlayHosts[0]!.getAttribute("data-ekdp-plugin"), "p.floatA");
  assert.ok(Number(overlayHosts[1]!.style.zIndex) > Number(overlayHosts[0]!.style.zIndex), "unified z-index must increase monotonically");

  runtime.deactivate("p.floatA");
  assert.equal(modalA!.isOpen, false, "deactivating plugin closes its modal");
  assert.equal(drawerA!.isOpen, false, "deactivating plugin closes its drawer");
  assert.equal(doc.querySelector("#ekdp-floating-layer"), floatingLayer, "floating layer stays while p.floatB is mounted");
  assert.equal(floatingLayer.children.length, 1);

  runtime.deactivate("p.floatB");
  assert.equal(doc.querySelector("#ekdp-floating-layer"), null, "explicit host floating layer must be removed once last floating plugin unmounts");

  // 4) UI Kit callbacks (sync throw + async Promise rejection) count toward plugin fault breaker and trip cleanly
  let syncBtn!: FakeElement;
  let asyncBtn!: FakeElement;
  let faultyInput!: FakeElement;
  let faultyList!: ReturnType<PluginContext["ui"]["kit"]["createList"]>;
  let faultyModal!: ReturnType<PluginContext["ui"]["kit"]["createModal"]>;

  await runtime.activate(
    {
      activate(ctx) {
        ctx.ui.mount("floating", el => {
          const b1 = ctx.ui.kit.createButton({
            label: "sync-boom",
            onClick: () => { throw new Error("sync button boom"); },
          });
          const b2 = ctx.ui.kit.createButton({
            label: "async-boom",
            onClick: async () => { throw new Error("async button boom"); },
          });
          const inp = ctx.ui.kit.createInput({
            onInput: () => { throw new Error("input callback boom"); },
          });
          const list = ctx.ui.kit.createList<string>({
            items: ["ok"],
            renderItem: item => {
              if (item === "bad") throw new Error("list render boom");
              return item;
            },
          });
          const modal = ctx.ui.kit.createModal({
            title: "回调异常弹窗",
            content: "test",
            actions: [{
              label: "触发拒绝",
              variant: "primary",
              onClick: () => Promise.reject(new Error("modal action rejected")),
            }],
          });
          syncBtn = b1 as unknown as FakeElement;
          asyncBtn = b2 as unknown as FakeElement;
          faultyInput = inp as unknown as FakeElement;
          faultyList = list;
          faultyModal = modal;
          el.append(b1, b2, inp, list);
        });
      },
    },
    { id: "p.kit-fault", version: "1.0.0", granted: ["ui:floating"], token: "tok-kf" },
  );

  // Fault 1: sync button throw
  syncBtn.click();
  assert.equal(breaker.count("p.kit-fault"), 1);

  // Fault 2: async button rejected Promise
  asyncBtn.click();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(breaker.count("p.kit-fault"), 2);

  // Fault 3: sync input callback throw
  faultyInput.dispatchEvent({ type: "input", preventDefault() {}, stopPropagation() {} });
  assert.equal(breaker.count("p.kit-fault"), 3);

  // Fault 4: list renderItem throw
  faultyList.update(["bad"]);
  assert.equal(breaker.count("p.kit-fault"), 4);

  // Fault 5: modal action rejected Promise -> trips breaker (limit=5) and deactivates plugin
  const modalActionBtn = (faultyModal as unknown as FakeElement).querySelector(".ekdp-kit-btn--primary")!;
  modalActionBtn.click();
  await new Promise(resolve => setTimeout(resolve, 10));

  assert.equal(breaker.isTripped("p.kit-fault"), true);
  assert.deepEqual(trippedIds, ["p.kit-fault"]);
  assert.equal(runtime.get("p.kit-fault"), null, "tripped plugin must be deactivated");
  assert.equal(faultyModal.isOpen, false, "tripped plugin's modal must be closed");
  assert.equal(doc.querySelector("#ekdp-floating-layer"), null, "floating layer removed after tripped plugin cleanup");
  assert.equal(faults.filter(f => f.id === "p.kit-fault").length, 5);
  assert.equal(faults.at(-1)?.fatal, true);

  runtime.dispose();
  assert.equal(doc.head.querySelectorAll(`style[${KIT_STYLE_ATTRIBUTE}]`).length, 0, "runtime.dispose cleans up light DOM kit styles");

  // 5) renderer.js injects idempotent light DOM <style data-ekd-kit-styles> and cleans it up on host remove()
  const styleHarness = await createRendererHarness({
    onBridgeRequest(action) {
      if (action === "features.list" || action === "features.get") return { multiSession: false };
      if (action === "core.fetch") return { status: 200, bodyBase64: Buffer.from(JSON.stringify({ items: [] })).toString("base64") };
      return {};
    },
    async loadPluginModule() {
      return { activate() {} };
    },
  });
  try {
    assert.equal(
      styleHarness.doc.head.querySelectorAll(`style[${KIT_STYLE_ATTRIBUTE}]`).length,
      1,
      "renderer.js must inject light DOM UI Kit stylesheet into document.head",
    );
  } finally {
    await styleHarness.cleanup();
  }
  assert.equal(
    styleHarness.doc.head.querySelectorAll(`style[${KIT_STYLE_ATTRIBUTE}]`).length,
    0,
    "renderer.js remove() must clean up light DOM UI Kit stylesheet",
  );
});

test("Medium 9: full SDK SettingsSchema supports textarea, secret, label/help aliases, required, min/max/step, pattern, and {value, label} options", async () => {
  const doc = new FakeDocument();
  const { request, storage } = makeMemoryTransport();

  const fullSchema: PluginSettingsSchema = {
    title: "完整设置",
    description: "验证全部后端与 SDK 同步字段",
    fields: [
      {
        key: "api_url",
        type: "string",
        label: "服务地址",
        help: "使用 label/help 别名字段",
        placeholder: "https://api.example.com",
        required: true,
        pattern: "^https://",
      },
      {
        key: "retry_count",
        type: "number",
        title: "重试次数",
        description: "范围 1-10，步长 1",
        default: 3,
        required: true,
        min: 1,
        max: 10,
        step: 1,
      },
      {
        key: "enabled",
        type: "boolean",
        label: "开启同步",
        help: "布尔开关",
        default: true,
      },
      {
        key: "region",
        type: "select",
        title: "区域",
        required: true,
        default: "cn",
        options: ["global", { value: "cn", label: "中国区" }],
      },
      {
        key: "prompt_tpl",
        type: "textarea",
        label: "系统提示词",
        help: "多行文本",
        placeholder: "输入模板…",
        required: true,
        min: 4,
        max: 100,
        default: "默认模板内容",
      },
      {
        key: "api_secret",
        type: "secret",
        title: "密钥令牌",
        placeholder: "sk-...",
        required: true,
        pattern: "^sk-[a-z0-9]+$",
      },
    ],
  };

  // Validation checks
  const invalid = validateSchemaValues(fullSchema, {
    api_url: "",
    retry_count: 20,
    enabled: true,
    region: "unknown",
    prompt_tpl: "ab",
    api_secret: "bad-token",
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.api_url, "required string must fail");
  assert.ok(invalid.errors.retry_count, "number > max must fail");
  assert.ok(invalid.errors.region, "invalid select option must fail");
  assert.ok(invalid.errors.prompt_tpl, "textarea shorter than min must fail");
  assert.ok(invalid.errors.api_secret, "secret failing pattern must fail");

  const valid = validateSchemaValues(fullSchema, {
    api_url: "https://example.com",
    retry_count: "5",
    enabled: false,
    region: "cn",
    prompt_tpl: "你好世界模板",
    api_secret: "sk-abc123",
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.values.retry_count, 5);
  assert.equal(valid.values.region, "cn");
  assert.equal(valid.values.prompt_tpl, "你好世界模板");
  assert.equal(valid.values.api_secret, "sk-abc123");

  // Full DOM render, validation block, and save persistence
  const runtime = createPluginRuntime({
    slots: {},
    request,
    document: doc as unknown as Document,
  });
  const active = await runtime.activate(
    { activate: () => {} },
    { id: "test.full-schema", version: "1.0.0", granted: ["storage"], token: "tok-fs", contributes: { settingsSchema: fullSchema } },
  );
  const host = doc.createElement("div") as unknown as HTMLElement;
  doc.body.append(host as unknown as FakeElement);
  const handle = await active.mountSettings(null, host);

  const form = (host as unknown as FakeElement).querySelector("[data-ekdp-schema-form]")!;
  const urlRow = form.querySelector('[data-ekdp-field-key="api_url"]')!;
  assert.ok(urlRow.querySelector(".ekdp-kit-field-label")!.textContent.includes("服务地址"));
  assert.equal(urlRow.querySelector(".ekdp-kit-field-desc")!.textContent, "使用 label/help 别名字段");

  const retryInput = form.querySelector('[data-ekdp-field-key="retry_count"] input')!;
  assert.equal(retryInput.getAttribute("min"), "1");
  assert.equal(retryInput.getAttribute("max"), "10");
  assert.equal(retryInput.getAttribute("step"), "1");

  const selectEl = form.querySelector('[data-ekdp-field-key="region"] select')!;
  const options = selectEl.querySelectorAll("option");
  assert.equal(options.length, 2);
  assert.equal(options[1]!.getAttribute("value"), "cn");
  assert.equal(options[1]!.textContent, "中国区");

  const textareaEl = form.querySelector('[data-ekdp-field-key="prompt_tpl"] textarea') as unknown as HTMLTextAreaElement;
  assert.ok(textareaEl, "textarea field must render <textarea>");
  assert.equal(textareaEl.value, "默认模板内容");

  const secretInput = form.querySelector('[data-ekdp-field-key="api_secret"] input') as unknown as HTMLInputElement;
  assert.equal(secretInput.getAttribute("type"), "password", "secret field must render password input");
  assert.equal(secretInput.getAttribute("autocomplete"), "off");
  assert.equal(secretInput.getAttribute("pattern"), "^sk-[a-z0-9]+$");

  // Save with missing required fields -> blocked, nothing persisted
  const saveBtn = form.querySelector(".ekdp-kit-btn--primary")!;
  saveBtn.click();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(storage.size, 0, "invalid form must not persist to storage");

  // Fill valid values and save
  const urlInput = urlRow.querySelector("input") as unknown as HTMLInputElement;
  urlInput.value = "https://kimi.example.com";
  textareaEl.value = "新的自定义提示词";
  secretInput.value = "sk-xyz987";
  saveBtn.click();
  await new Promise(resolve => setTimeout(resolve, 15));

  assert.equal(JSON.parse(storage.get("api_url")!), "https://kimi.example.com");
  assert.equal(JSON.parse(storage.get("retry_count")!), 3);
  assert.equal(JSON.parse(storage.get("enabled")!), true);
  assert.equal(JSON.parse(storage.get("region")!), "cn");
  assert.equal(JSON.parse(storage.get("prompt_tpl")!), "新的自定义提示词");
  assert.equal(JSON.parse(storage.get("api_secret")!), "sk-xyz987");

  handle.dispose();
  runtime.dispose();
});

// --- 8. Stage 2 Review Fixes (#6, #7, #13) ----------------------------------

test("Review #6: lazy activation sync/async ui.mount failure reports single fatal error with revision, triggers rollback sync, and preserves faultBreaker until revision change or success", async () => {
  const doc = new FakeDocument();
  const requests: Array<{ path: string; body: { token: string; params: Record<string, unknown> } }> = [];
  const onErrors: Array<{ id: string; code?: string; message: string }> = [];
  const syncReasons: string[] = [];
  let rollbackOnNextError = false;

  const runtime = createPluginRuntime({
    slots: {
      sidebar: () => doc.body as unknown as HTMLElement,
      "composer-toolbar": () => doc.body as unknown as HTMLElement,
    },
    request: async (path, body) => {
      const typed = body as { token: string; params: Record<string, unknown> };
      requests.push({ path, body: typed });
      if (path === "/plugin-runtime/report.error" && rollbackOnNextError) {
        rollbackOnNextError = false;
        return { value: { recorded: true, rolledBack: true, restoredVersion: "1.9.0", state: "ENABLED" } };
      }
      return { value: { ok: true } };
    },
    document: doc as unknown as Document,
    onError: (id, error) => {
      onErrors.push({
        id,
        code: (error as { code?: string })?.code,
        message: error instanceof Error ? error.message : String(error),
      });
    },
    onSyncRequired: reason => { syncReasons.push(reason ?? ""); },
  });

  // 1) Lazy onCommand activation where ctx.ui.mount throws synchronously
  rollbackOnNextError = true;
  runtime.registerLazy({
    id: "lazy.mount-sync",
    version: "2.0.0",
    revision: 11,
    granted: ["commands", "ui:sidebar"],
    token: "tok-sync-mount",
    activationEvents: ["onCommand:run"],
    contributes: { commands: [{ id: "run", title: "Run" }] },
    async load() {
      return {
        module: {
          activate(ctx) {
            ctx.ui.mount("sidebar", () => {
              throw new Error("sync mount boom");
            });
          },
        },
      };
    },
  });

  await assert.rejects(
    () => runtime.invokeLocal({ ownerId: "lazy.mount-sync", command: "run" }),
    /sync mount boom/,
  );
  await new Promise(resolve => setTimeout(resolve, 15));

  const syncErrors = requests.filter(r => r.path === "/plugin-runtime/report.error");
  assert.equal(syncErrors.length, 1, "sync mount failure during lazy activation must report exactly one error");
  assert.equal(syncErrors[0]!.body.token, "tok-sync-mount");
  assert.equal(syncErrors[0]!.body.params.fatal, true);
  assert.equal(syncErrors[0]!.body.params.revision, 11);
  assert.equal(syncErrors[0]!.body.params.code, "PLUGIN_MOUNT_FAILED");
  assert.equal(
    requests.some(r => r.path === "/plugin-runtime/report.ready"),
    false,
    "failed lazy activation must not submit report.ready",
  );
  assert.equal(onErrors.length, 1, "same error object must be deduplicated in onError");
  assert.equal(onErrors[0]!.code, "PLUGIN_MOUNT_FAILED");
  assert.deepEqual(syncReasons, ["rollback"]);
  assert.equal(runtime.faultBreaker.isTripped("lazy.mount-sync"), true);

  // 2) Lazy onSlot activation where ctx.ui.mount throws asynchronously (delayed)
  requests.length = 0;
  onErrors.length = 0;
  syncReasons.length = 0;
  rollbackOnNextError = true;
  runtime.registerLazy({
    id: "lazy.mount-async",
    version: "2.0.0",
    revision: 12,
    granted: ["ui:composer-toolbar"],
    token: "tok-async-mount",
    activationEvents: ["onSlot:composer-toolbar"],
    async load() {
      return {
        module: {
          activate(ctx) {
            ctx.ui.mount("composer-toolbar", (async () => {
              await new Promise(resolve => setTimeout(resolve, 5));
              throw new Error("async mount boom");
            }) as unknown as (el: HTMLElement) => void);
          },
        },
      };
    },
  });

  await assert.rejects(() => runtime.triggerSlot("composer-toolbar"), /async mount boom/);
  await new Promise(resolve => setTimeout(resolve, 15));

  const asyncErrors = requests.filter(r => r.path === "/plugin-runtime/report.error");
  assert.equal(asyncErrors.length, 1, "async mount failure during lazy activation must report exactly one error");
  assert.equal(asyncErrors[0]!.body.token, "tok-async-mount");
  assert.equal(asyncErrors[0]!.body.params.fatal, true);
  assert.equal(asyncErrors[0]!.body.params.revision, 12);
  assert.equal(asyncErrors[0]!.body.params.code, "PLUGIN_MOUNT_FAILED");
  assert.equal(requests.some(r => r.path === "/plugin-runtime/report.ready"), false);
  assert.deepEqual(syncReasons, ["rollback"]);

  // 3) Async mount rejects BEFORE async activate() finishes awaiting
  requests.length = 0;
  syncReasons.length = 0;
  rollbackOnNextError = true;
  runtime.registerLazy({
    id: "lazy.mount-early-reject",
    version: "2.0.0",
    revision: 13,
    granted: ["ui:sidebar"],
    token: "tok-early-reject",
    activationEvents: ["onSlot:sidebar"],
    async load() {
      return {
        module: {
          async activate(ctx) {
            ctx.ui.mount("sidebar", (async () => {
              throw new Error("early async mount boom");
            }) as unknown as (el: HTMLElement) => void);
            await new Promise(resolve => setTimeout(resolve, 10));
          },
        },
      };
    },
  });
  await assert.rejects(() => runtime.triggerSlot("sidebar"), /early async mount boom/);
  await new Promise(resolve => setTimeout(resolve, 15));
  const earlyErrors = requests.filter(r => r.path === "/plugin-runtime/report.error");
  assert.equal(earlyErrors.length, 1);
  assert.equal(earlyErrors[0]!.body.params.fatal, true);
  assert.equal(earlyErrors[0]!.body.params.revision, 13);
  assert.equal(requests.some(r => r.path === "/plugin-runtime/report.ready"), false);
  assert.deepEqual(syncReasons, ["rollback"]);

  // 4) FaultBreaker count/tripped state is NOT cleared when retrying same version/revision,
  //    and IS reset when revision changes or reactivation succeeds.
  runtime.faultBreaker.record("p.keep-faults", new Error("fault-1"));
  runtime.faultBreaker.record("p.keep-faults", new Error("fault-2"));
  assert.equal(runtime.faultBreaker.count("p.keep-faults"), 2);

  await assert.rejects(
    () => runtime.activate(
      {
        activate() {
          throw Object.assign(new Error("still disabled"), { code: "PLUGIN_DISABLED" });
        },
      },
      { id: "p.keep-faults", version: "2.0.0", revision: 20, granted: [], token: "tok-kf" },
    ),
    /still disabled/,
  );
  assert.equal(runtime.faultBreaker.count("p.keep-faults"), 2, "failed activation on same revision must preserve breaker count");

  // Re-attempting same version/revision again must still preserve count until success
  await assert.rejects(
    () => runtime.activate(
      {
        activate() {
          throw Object.assign(new Error("still disabled"), { code: "PLUGIN_DISABLED" });
        },
      },
      { id: "p.keep-faults", version: "2.0.0", revision: 20, granted: [], token: "tok-kf" },
    ),
    /still disabled/,
  );
  assert.equal(runtime.faultBreaker.count("p.keep-faults"), 2);

  // Successful reactivation resets breaker count
  await runtime.activate(
    { activate: () => {} },
    { id: "p.keep-faults", version: "2.0.0", revision: 20, granted: [], token: "tok-kf" },
  );
  assert.equal(runtime.faultBreaker.count("p.keep-faults"), 0, "successful activation must reset breaker");
  runtime.deactivate("p.keep-faults");

  // Tripped breaker on same revision stays tripped when registerLazy re-registers same revision,
  // and resets when revision/version changes (e.g. rollback).
  runtime.faultBreaker.recordActivationFailure("p.keep-faults", new Error("tripped"));
  assert.equal(runtime.faultBreaker.isTripped("p.keep-faults"), true);
  runtime.registerLazy({
    id: "p.keep-faults",
    version: "2.0.0",
    revision: 20,
    granted: [],
    token: "tok-kf",
    activationEvents: ["onSettings"],
    async load() {
      return { module: { activate: () => {} } };
    },
  });
  assert.equal(runtime.faultBreaker.isTripped("p.keep-faults"), true, "same version/revision must not reset tripped breaker");

  runtime.registerLazy({
    id: "p.keep-faults",
    version: "1.9.0",
    revision: 21,
    granted: [],
    token: "tok-kf-restored",
    activationEvents: ["onSettings"],
    async load() {
      return { module: { activate: () => {} } };
    },
  });
  assert.equal(runtime.faultBreaker.isTripped("p.keep-faults"), false, "changed version/revision must reset breaker");

  runtime.dispose();
});

test("Review #6 e2e: renderer.js lazy activation mount crash reports single fatal error with revision and rolls back to restored version", async () => {
  const readyReports: Array<{ token: string; params: Record<string, unknown> }> = [];
  const errorReports: Array<{ token: string; params: Record<string, unknown> }> = [];
  let currentPlugin = {
    id: "official.lazy",
    version: "2.0.0",
    revision: 2,
    updatedAt: "2026-12-03T04:00:00Z",
    enabled: true,
    apiVersion: 2,
    capabilities: ["commands", "ui:floating"],
    token: "tok-lazy-v2",
    contributes: { commands: [{ id: "lazy.open", title: "Lazy Open" }] },
    activationEvents: ["onCommand:lazy.open"],
    entry: { renderer: "renderer.js" },
  };

  const harness = await createRendererHarness({
    transport: "windows-cdp-loopback",
    onBridgeRequest(action, payload) {
      if (action === "features.list" || action === "features.get") return { multiSession: false };
      if (action === "core.fetch") {
        const path = String(payload.path ?? "");
        const body = payload.bodyBase64
          ? JSON.parse(Buffer.from(String(payload.bodyBase64), "base64").toString("utf8")) as { token: string; params: Record<string, unknown> }
          : null;
        if (path.endsWith("/plugins")) {
          return {
            status: 200,
            bodyBase64: Buffer.from(JSON.stringify({ items: [{ ...currentPlugin }] })).toString("base64"),
          };
        }
        if (path.includes("/assets/")) {
          return {
            status: 200,
            bodyBase64: Buffer.from(JSON.stringify({
              source: `lazy-version:${currentPlugin.version}`,
              version: currentPlugin.version,
              updatedAt: currentPlugin.updatedAt,
              capabilities: currentPlugin.capabilities,
            })).toString("base64"),
          };
        }
        if (path.endsWith("/plugin-runtime/commands.register") && body) {
          return {
            status: 200,
            bodyBase64: Buffer.from(JSON.stringify({ value: { name: body.params.name, pluginId: "official.lazy", pluginName: "Official Lazy" } })).toString("base64"),
          };
        }
        if (path.endsWith("/plugin-runtime/report.ready") && body) {
          readyReports.push(body);
          return { status: 200, bodyBase64: Buffer.from(JSON.stringify({ value: { committed: true } })).toString("base64") };
        }
        if (path.endsWith("/plugin-runtime/report.error") && body) {
          errorReports.push(body);
          if (body.params.fatal === true && body.params.revision === 2) {
            currentPlugin = {
              ...currentPlugin,
              version: "1.9.0",
              revision: 3,
              updatedAt: "2026-12-03T04:01:00Z",
              token: "tok-lazy-v19",
            };
            return {
              status: 200,
              bodyBase64: Buffer.from(JSON.stringify({
                value: { recorded: true, rolledBack: true, restoredVersion: "1.9.0", state: "ENABLED" },
              })).toString("base64"),
            };
          }
          return { status: 200, bodyBase64: Buffer.from(JSON.stringify({ value: { recorded: true, stopped: false } })).toString("base64") };
        }
      }
      return {};
    },
    async loadPluginModule(source) {
      if (source === "lazy-version:2.0.0") {
        return {
          activate(ctx: PluginContext) {
            ctx.ui.mount("floating", () => {
              throw new Error("v2 lazy floating mount crashed");
            });
          },
        };
      }
      return {
        async activate(ctx: PluginContext) {
          await ctx.commands!.register("lazy.open", {
            title: "Lazy Open",
            run: () => "restored-1.9.0",
          });
        },
      };
    },
  });

  try {
    await harness.pluginsBridge().sync();
    assert.equal(readyReports.length, 0);

    await assert.rejects(
      () => harness.pluginsBridge().invokeCommand({ command: "lazy.open", ownerId: "official.lazy" }),
      /v2 lazy floating mount crashed/,
    );
    // Allow rollback-triggered syncPlugins() to finish registering restored v1.9.0
    for (let i = 0; i < 30 && currentPlugin.version !== "1.9.0"; i += 1) {
      await new Promise(resolve => setTimeout(resolve, 15));
    }
    await new Promise(resolve => setTimeout(resolve, 30));

    assert.equal(errorReports.length, 1, "lazy mount failure must send exactly one fatal report.error");
    assert.equal(errorReports[0]!.token, "tok-lazy-v2");
    assert.equal(errorReports[0]!.params.fatal, true);
    assert.equal(errorReports[0]!.params.revision, 2);
    assert.equal(errorReports[0]!.params.code, "PLUGIN_MOUNT_FAILED");
    assert.equal(readyReports.length, 0, "crashed v2.0.0 must not submit report.ready");

    // Invoking command after rollback sync activates restored v1.9.0 and submits report.ready
    const result = await harness.pluginsBridge().invokeCommand({ command: "lazy.open", ownerId: "official.lazy" });
    assert.equal(result, "restored-1.9.0");
    assert.equal(readyReports.length, 1);
    assert.equal(readyReports[0]!.token, "tok-lazy-v19");
    assert.equal(readyReports[0]!.params.revision, 3);
  } finally {
    await harness.cleanup();
  }
});

test("Review #7: tasks.watch and tasks.unwatch enforce sessions:read across bridge and SDK runtime with deactivate cleanup", async () => {
  assert.equal(actionAllowed("tasks.watch", []), false);
  assert.equal(actionAllowed("tasks.unwatch", []), false);
  assert.equal(actionAllowed("tasks.watch", ["sessions:abort"]), false);
  assert.equal(actionAllowed("tasks.unwatch", ["sessions:abort"]), false);
  assert.equal(actionAllowed("tasks.watch", ["sessions:read"]), true);
  assert.equal(actionAllowed("tasks.unwatch", ["sessions:read"]), true);

  const { request, calls } = makeMemoryTransport();
  const runtime = createPluginRuntime({ slots: {}, request });

  // 1) Plugin holding sessions:read can watch/unwatch with optional params, and leaked watches auto-unwatch on deactivate
  let hasTaskWatch = false;
  let hasTaskUnwatch = false;
  await runtime.activate(
    {
      async activate(ctx) {
        hasTaskWatch = typeof ctx.tasks?.watch === "function";
        hasTaskUnwatch = typeof ctx.tasks?.unwatch === "function";
        await ctx.tasks!.watch("s1", "t1", { agentId: "sub-1", sinceOffset: 128, tailBytes: 4096 });
        await ctx.tasks!.unwatch("s1", "t1", { agentId: "sub-1" });
        await ctx.tasks!.watch("s2", "t2");
      },
    },
    { id: "p.task-reader", version: "1.0.0", granted: ["sessions:read"], token: "tok-read" },
  );
  assert.equal(hasTaskWatch, true);
  assert.equal(hasTaskUnwatch, true);

  assert.deepEqual(calls.map(c => c.path), [
    "/plugin-runtime/tasks.watch",
    "/plugin-runtime/tasks.unwatch",
    "/plugin-runtime/tasks.watch",
  ]);
  assert.deepEqual((calls[0]!.body as { params: unknown }).params, {
    id: "s1",
    taskId: "t1",
    agentId: "sub-1",
    sinceOffset: 128,
    tailBytes: 4096,
  });
  assert.deepEqual((calls[1]!.body as { params: unknown }).params, {
    id: "s1",
    taskId: "t1",
    agentId: "sub-1",
  });
  assert.deepEqual((calls[2]!.body as { params: unknown }).params, {
    id: "s2",
    taskId: "t2",
  });

  // Deactivating releases remaining held watch (s2/t2) without re-releasing already-unwatched s1/t1
  runtime.deactivate("p.task-reader");
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(calls.length, 4);
  assert.equal(calls[3]!.path, "/plugin-runtime/tasks.unwatch");
  assert.deepEqual((calls[3]!.body as { params: unknown }).params, { id: "s2", taskId: "t2" });

  // 2) Plugin without sessions:read is denied locally before touching transport
  calls.length = 0;
  await runtime.activate(
    {
      async activate(ctx) {
        assert.equal(ctx.tasks, undefined);
        await assert.rejects(
          () => ctx.core.request("tasks.watch", { id: "s1", taskId: "t1" }),
          (err: unknown) => (err as { code?: string })?.code === "PLUGIN_CAPABILITY_DENIED",
        );
        await assert.rejects(
          () => ctx.core.request("tasks.unwatch", { id: "s1", taskId: "t1" }),
          (err: unknown) => (err as { code?: string })?.code === "PLUGIN_CAPABILITY_DENIED",
        );
      },
    },
    { id: "p.task-none", version: "1.0.0", granted: [], token: "tok-none" },
  );
  assert.equal(calls.length, 0);

  // 3) Plugin with only sessions:abort gets ctx.tasks for stop, but watch/unwatch are refused
  await runtime.activate(
    {
      async activate(ctx) {
        await assert.rejects(
          () => ctx.tasks!.watch("s1", "t1"),
          (err: unknown) => (err as { code?: string })?.code === "PLUGIN_CAPABILITY_DENIED",
        );
        await assert.rejects(
          () => ctx.tasks!.unwatch("s1", "t1"),
          (err: unknown) => (err as { code?: string })?.code === "PLUGIN_CAPABILITY_DENIED",
        );
      },
    },
    { id: "p.task-abort-only", version: "1.0.0", granted: ["sessions:abort"], token: "tok-abort" },
  );
  assert.equal(calls.length, 0);

  runtime.dispose();
});

test("Review #13: schema-settings validates number step with float tolerance and shares validation between button click and form submit", async () => {
  // 1) Pure validation checks: integer step, non-zero min base, and decimal step without float false positives
  const stepFive = { key: "interval", type: "number" as const, title: "间隔", min: 0, step: 5 };
  const badThree = validateSchemaField(stepFive, "3");
  assert.equal(badThree.ok, false);
  if (!badThree.ok) assert.match(badThree.error, /步长 5/);
  assert.deepEqual(validateSchemaField(stepFive, "5"), { ok: true, value: 5 });
  assert.deepEqual(validateSchemaField(stepFive, "0"), { ok: true, value: 0 });
  assert.deepEqual(validateSchemaField(stepFive, "15"), { ok: true, value: 15 });

  const offsetStep = { key: "offset", type: "number" as const, title: "偏移", min: 1, step: 5 };
  assert.equal(validateSchemaField(offsetStep, "5").ok, false);
  assert.deepEqual(validateSchemaField(offsetStep, "6"), { ok: true, value: 6 });

  const decimalStep = { key: "ratio", type: "number" as const, title: "系数", min: 0, step: 0.1 };
  for (const good of [0, 0.1, 0.2, 0.3, 0.1 + 0.2, "0.7", "1.4", "100.3"]) {
    const res = validateSchemaField(decimalStep, good);
    assert.equal(res.ok, true, `step=0.1 must accept ${String(good)}`);
  }
  for (const bad of [0.15, "0.35", "0.31"]) {
    const res = validateSchemaField(decimalStep, bad);
    assert.equal(res.ok, false, `step=0.1 must reject ${String(bad)}`);
  }

  const decimalOffset = { key: "temp", type: "number" as const, title: "温度", min: 0.1, step: 0.2 };
  assert.equal(validateSchemaField(decimalOffset, "0.3").ok, true);
  assert.equal(validateSchemaField(decimalOffset, "0.5").ok, true);
  assert.equal(validateSchemaField(decimalOffset, "0.4").ok, false);

  // 2) DOM integration: both clicking Save button and form submit (Enter) use identical validation
  const doc = new FakeDocument();
  const { request, storage } = makeMemoryTransport();
  const schema: PluginSettingsSchema = {
    title: "步长测试",
    fields: [
      { key: "interval", type: "number", title: "间隔", min: 0, step: 5, default: 0 },
      { key: "ratio", type: "number", title: "系数", min: 0, step: 0.1, default: 0.1 },
    ],
  };

  let capturedCtx: PluginContext | null = null;
  const runtime = createPluginRuntime({ slots: {}, request, document: doc as unknown as Document });
  await runtime.activate(
    { activate: ctx => { capturedCtx = ctx; } },
    { id: "test.step-schema", version: "1.0.0", granted: ["storage"], token: "tok-step" },
  );

  const host = doc.createElement("div") as unknown as HTMLElement;
  doc.body.append(host as unknown as FakeElement);
  const handle = await renderSchemaSettings(capturedCtx!, host, schema);

  const form = (host as unknown as FakeElement).querySelector("[data-ekdp-schema-form]")!;
  assert.equal(form.getAttribute("novalidate"), "", "form must disable native validation so click and Enter share custom validation");

  const intervalInput = form.querySelector('[data-ekdp-field-key="interval"] input') as unknown as HTMLInputElement;
  const intervalError = form.querySelector('[data-ekdp-field-key="interval"] .ekdp-kit-field-error')!;
  const ratioInput = form.querySelector('[data-ekdp-field-key="ratio"] input') as unknown as HTMLInputElement;
  const saveBtn = form.querySelector(".ekdp-kit-btn--primary")!;
  const statusEl = form.querySelector(".ekdp-kit-schema-status")!;

  // Click save with interval=3 -> rejected, error displayed, storage untouched
  intervalInput.value = "3";
  saveBtn.click();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(intervalError.hidden, false);
  assert.match(intervalError.textContent, /步长 5/);
  assert.match(statusEl.textContent, /修正/);
  assert.equal(storage.size, 0, "button click must reject value violating step");

  // Keyboard Enter submit (form submit event) with interval=3 -> identically rejected
  let prevented = false;
  form.dispatchEvent({
    type: "submit",
    target: form,
    preventDefault: () => { prevented = true; },
    stopPropagation: () => {},
  });
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(prevented, true);
  assert.equal(intervalError.hidden, false);
  assert.match(intervalError.textContent, /步长 5/);
  assert.equal(storage.size, 0, "form submit must reject value violating step");

  // Enter valid step values (5 and 0.3) and submit via form Enter event -> saved
  intervalInput.value = "5";
  ratioInput.value = "0.3";
  form.dispatchEvent({
    type: "submit",
    target: form,
    preventDefault: () => {},
    stopPropagation: () => {},
  });
  await new Promise(resolve => setTimeout(resolve, 15));
  assert.equal(intervalError.hidden, true);
  assert.match(statusEl.textContent, /已保存/);
  assert.equal(JSON.parse(storage.get("interval")!), 5);
  assert.equal(JSON.parse(storage.get("ratio")!), 0.3);

  // Update and save via button click -> saved identically
  intervalInput.value = "10";
  ratioInput.value = "0.7";
  saveBtn.click();
  await new Promise(resolve => setTimeout(resolve, 15));
  assert.equal(JSON.parse(storage.get("interval")!), 10);
  assert.equal(JSON.parse(storage.get("ratio")!), 0.7);

  handle.dispose();
  runtime.dispose();
});

// --- 8. Stage 2 Round 2 Review Fixes (High #5, High #6, Medium 2.4, Low #13) -

test("Round 2 High #5: stale async mount rejections from deactivated v1 never fault or deactivate healthy v2 in runtime.ts and renderer.js", async () => {
  // 1) Runtime unit test: v1 leaves 5 pending async mounts -> deactivate v1 -> activate healthy v2 -> all 5 reject
  const doc = new FakeDocument();
  const requests: Array<{ path: string; body: { token: string; params: Record<string, unknown> } }> = [];
  const onErrors: Array<{ id: string; error: unknown }> = [];
  const onFaultTrips: Array<{ id: string }> = [];

  const runtime = createPluginRuntime({
    slots: {
      sidebar: () => doc.body as unknown as HTMLElement,
    },
    request: async (path, body) => {
      requests.push({ path, body: body as { token: string; params: Record<string, unknown> } });
      return { value: { ok: true } };
    },
    document: doc as unknown as Document,
    onError: (id, error) => onErrors.push({ id, error }),
    onFaultTrip: id => onFaultTrips.push({ id }),
  });

  const pendingRejectors: Array<(reason: Error) => void> = [];
  let v1Ctx: PluginContext | null = null;
  await runtime.activate(
    {
      activate(ctx) {
        v1Ctx = ctx;
      },
    },
    { id: "p.stale-async", version: "1.0.0", revision: 1, granted: ["ui:sidebar"], token: "tok-v1" },
  );

  // Leave 5 pending async mounts from v1 after activation
  for (let i = 0; i < 5; i += 1) {
    v1Ctx!.ui.mount("sidebar", (() => new Promise<void>((_resolve, reject) => {
      pendingRejectors.push(reject);
    })) as unknown as (el: HTMLElement) => void);
  }
  assert.equal(pendingRejectors.length, 5);

  // Also test stale UI kit button callback from v1
  const v1Btn = v1Ctx!.ui.kit.createButton({
    label: "stale-btn",
    onClick: () => {
      throw new Error("stale v1 button boom");
    },
  });

  // Deactivate v1 and activate healthy v2 with different token & revision
  runtime.deactivate("p.stale-async");
  requests.length = 0;
  onErrors.length = 0;
  onFaultTrips.length = 0;

  await runtime.activate(
    {
      activate(ctx) {
        ctx.ui.mount("sidebar", el => {
          el.textContent = "healthy-v2";
        });
      },
    },
    { id: "p.stale-async", version: "2.0.0", revision: 2, granted: ["ui:sidebar"], token: "tok-v2" },
  );
  assert.ok(runtime.get("p.stale-async"), "healthy v2 must be active");

  // Reject all 5 stale v1 async mounts and trigger stale v1 UI callback
  for (let i = 0; i < pendingRejectors.length; i += 1) {
    pendingRejectors[i]!(new Error(`stale v1 mount reject #${i + 1}`));
  }
  (v1Btn as unknown as FakeElement).click();
  await new Promise(resolve => setTimeout(resolve, 20));

  const errorReports = requests.filter(r => r.path === "/plugin-runtime/report.error");
  assert.equal(errorReports.length, 0, "stale v1 rejections must never call report.error");
  assert.equal(
    errorReports.some(r => r.body.token === "tok-v2" || r.body.params.revision === 2),
    false,
    "stale v1 rejections must never use v2 token or revision",
  );
  assert.ok(runtime.get("p.stale-async"), "healthy v2 must remain active after 5 stale v1 rejections");
  assert.equal(runtime.faultBreaker.count("p.stale-async"), 0, "faultBreaker count must stay clean for v2");
  assert.equal(runtime.faultBreaker.isTripped("p.stale-async"), false, "faultBreaker must not trip for v2");
  assert.equal(onErrors.length, 0);
  assert.equal(onFaultTrips.length, 0);

  // Also verify mid-activation pending async mounts from cancelled v1 cannot taint v2
  const midRejectors: Array<(reason: Error) => void> = [];
  const pMid = runtime.activate(
    {
      activate(ctx) {
        for (let i = 0; i < 5; i += 1) {
          ctx.ui.mount("sidebar", (() => new Promise<void>((_resolve, reject) => {
            midRejectors.push(reject);
          })) as unknown as (el: HTMLElement) => void);
        }
      },
    },
    { id: "p.stale-mid", version: "1.0.0", revision: 10, granted: ["ui:sidebar"], token: "tok-mid-v1" },
  );
  pMid.catch(() => {});
  assert.equal(midRejectors.length, 5);
  runtime.deactivate("p.stale-mid");
  requests.length = 0;

  await runtime.activate(
    { activate: () => {} },
    { id: "p.stale-mid", version: "2.0.0", revision: 11, granted: ["ui:sidebar"], token: "tok-mid-v2" },
  );
  for (let i = 0; i < midRejectors.length; i += 1) {
    midRejectors[i]!(new Error(`stale mid reject #${i + 1}`));
  }
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(requests.filter(r => r.path === "/plugin-runtime/report.error").length, 0);
  assert.ok(runtime.get("p.stale-mid"), "healthy v2 must remain active after cancelled mid-activation rejects");
  assert.equal(runtime.faultBreaker.count("p.stale-mid"), 0);
  runtime.dispose();

  // 2) renderer.js end-to-end test: hot-update replaces v1 with healthy v2 -> 5 stale rejects do not hit report.error
  const rendererErrorReports: Array<{ token: string; params: Record<string, unknown> }> = [];
  const rendererRejectors: Array<(reason: Error) => void> = [];
  let activeRecord = {
    id: "e2e.stale-async",
    version: "1.0.0",
    revision: 1,
    updatedAt: "2026-12-03T05:00:00Z",
    enabled: true,
    apiVersion: 2,
    capabilities: ["ui:floating", "commands"],
    token: "tok-e2e-v1",
    entry: { renderer: "renderer.js" },
  };
  const harness = await createRendererHarness({
    transport: "windows-cdp-loopback",
    onBridgeRequest(action, payload) {
      if (action === "features.list" || action === "features.get") return { multiSession: false };
      if (action === "core.fetch") {
        const path = String(payload.path ?? "");
        const body = payload.bodyBase64
          ? JSON.parse(Buffer.from(String(payload.bodyBase64), "base64").toString("utf8")) as { token: string; params: Record<string, unknown> }
          : null;
        if (path.endsWith("/plugins")) {
          return {
            status: 200,
            bodyBase64: Buffer.from(JSON.stringify({ items: [{ ...activeRecord }] })).toString("base64"),
          };
        }
        if (path.includes("/assets/")) {
          return {
            status: 200,
            bodyBase64: Buffer.from(JSON.stringify({
              source: `ver:${activeRecord.version}`,
              version: activeRecord.version,
              updatedAt: activeRecord.updatedAt,
              capabilities: activeRecord.capabilities,
            })).toString("base64"),
          };
        }
        if (path.endsWith("/plugin-runtime/commands.register") && body) {
          return {
            status: 200,
            bodyBase64: Buffer.from(JSON.stringify({ value: { name: body.params.name, pluginId: activeRecord.id, pluginName: "StaleAsync" } })).toString("base64"),
          };
        }
        if (path.endsWith("/plugin-runtime/report.ready")) {
          return { status: 200, bodyBase64: Buffer.from(JSON.stringify({ value: { committed: true } })).toString("base64") };
        }
        if (path.endsWith("/plugin-runtime/report.error") && body) {
          rendererErrorReports.push(body);
          return { status: 200, bodyBase64: Buffer.from(JSON.stringify({ value: { recorded: true, stopped: false } })).toString("base64") };
        }
      }
      return {};
    },
    async loadPluginModule(source) {
      if (source === "ver:1.0.0") {
        return {
          async activate(ctx: PluginContext) {
            await ctx.commands!.register("spawn.stale", {
              run: () => {
                for (let i = 0; i < 5; i += 1) {
                  ctx.ui.mount("floating", (() => new Promise<void>((_resolve, reject) => {
                    rendererRejectors.push(reject);
                  })) as unknown as (el: HTMLElement) => void);
                }
                return rendererRejectors.length;
              },
            });
          },
        };
      }
      return {
        async activate(ctx: PluginContext) {
          await ctx.commands!.register("ping.v2", { run: () => "v2-healthy" });
        },
      };
    },
  });

  try {
    await harness.pluginsBridge().sync();
    assert.equal(await harness.pluginsBridge().invokeCommand({ ownerId: "e2e.stale-async", command: "spawn.stale" }), 5);

    // Hot-update to healthy v2
    activeRecord = {
      ...activeRecord,
      version: "2.0.0",
      revision: 2,
      updatedAt: "2026-12-03T05:01:00Z",
      token: "tok-e2e-v2",
    };
    await harness.pluginsBridge().sync();

    // Reject all 5 stale mounts left over from v1
    for (let i = 0; i < rendererRejectors.length; i += 1) {
      rendererRejectors[i]!(new Error(`renderer stale reject #${i + 1}`));
    }
    await new Promise(resolve => setTimeout(resolve, 25));

    assert.equal(rendererErrorReports.length, 0, "renderer.js must not report errors for stale v1 mounts");
    assert.equal(
      await harness.pluginsBridge().invokeCommand({ ownerId: "e2e.stale-async", command: "ping.v2" }),
      "v2-healthy",
      "healthy v2 in renderer.js must remain active",
    );
  } finally {
    await harness.cleanup();
  }
});

test("Round 2 High #6: synchronous settings-slot mount crash during lazy activation reports fatal error, blocks report.ready, and cleans up DOM", async () => {
  // 1) Runtime test with both rethrowing host and swallowing host (that emits non-fatal fault first)
  for (const mode of ["rethrow", "swallow-with-nonfatal"] as const) {
    const doc = new FakeDocument();
    const requests: Array<{ path: string; body: { token: string; params: Record<string, unknown> } }> = [];
    const slotRegistry = new Map<string, HTMLElement>();
    let runtimeRef: ReturnType<typeof createPluginRuntime> | null = null;

    const runtime = createPluginRuntime({
      slots: {},
      settingsSlotHost: {
        mount(pluginId, section, render) {
          const el = doc.createElement("div") as unknown as HTMLElement;
          doc.body.append(el as unknown as FakeElement);
          const key = `${pluginId}:${section}`;
          slotRegistry.set(key, el);
          const dispose = () => {
            slotRegistry.delete(key);
            (el as unknown as FakeElement).remove();
          };
          try {
            render(el);
          } catch (error) {
            dispose();
            if (mode === "rethrow") {
              throw error;
            }
            // Simulate a buggy host that swallowed the sync throw and recorded a non-fatal fault
            runtimeRef?.faultBreaker.record(pluginId, error);
          }
          return { dispose };
        },
      },
      request: async (path, body) => {
        requests.push({ path, body: body as { token: string; params: Record<string, unknown> } });
        return { value: { ok: true } };
      },
      document: doc as unknown as Document,
    });
    runtimeRef = runtime;

    runtime.registerLazy({
      id: `lazy.settings-${mode}`,
      version: "2.0.0",
      revision: 31,
      granted: ["ui:settings-slot"],
      token: `tok-ss-${mode}`,
      activationEvents: ["onSlot:settings-slot"],
      async load() {
        return {
          module: {
            activate(ctx) {
              ctx.ui.mountSettingsSlot("account", () => {
                throw new Error(`settings slot sync crash (${mode})`);
              });
            },
          },
        };
      },
    });

    await assert.rejects(() => runtime.triggerSlot("settings-slot"), /settings slot sync crash/);
    await new Promise(resolve => setTimeout(resolve, 15));

    const errorReports = requests.filter(r => r.path === "/plugin-runtime/report.error");
    const readyReports = requests.filter(r => r.path === "/plugin-runtime/report.ready");
    assert.equal(errorReports.length, 1, `[${mode}] must send fatal report.error`);
    assert.equal(errorReports[0]!.body.token, `tok-ss-${mode}`);
    assert.equal(errorReports[0]!.body.params.fatal, true);
    assert.equal(errorReports[0]!.body.params.revision, 31);
    assert.equal(errorReports[0]!.body.params.code, "PLUGIN_MOUNT_FAILED");
    assert.equal(readyReports.length, 0, `[${mode}] must never send report.ready`);
    assert.equal(runtime.get(`lazy.settings-${mode}`), null, `[${mode}] crashed plugin must not stay active`);
    assert.equal(slotRegistry.size, 0, `[${mode}] slot registry must be cleaned up`);
    runtime.dispose();
  }

  // 2) Real renderer.js end-to-end test: official Account settings section already ready
  const readyReports: Array<{ token: string; params: Record<string, unknown> }> = [];
  const errorReports: Array<{ token: string; params: Record<string, unknown> }> = [];

  const harness = await createRendererHarness({
    transport: "windows-cdp-loopback",
    withContracts: true,
    setupDocument(doc) {
      const dialog = doc.createElement("div");
      dialog.className = "settings-dialog";
      const tabList = doc.createElement("div");
      tabList.className = "settings-tab-list";
      const accountTab = doc.createElement("button");
      accountTab.className = "tab on";
      accountTab.setAttribute("role", "tab");
      accountTab.setAttribute("aria-selected", "true");
      accountTab.textContent = "账户";
      tabList.append(accountTab);
      const region = doc.createElement("section");
      region.className = "settings-region";
      const body = doc.createElement("div");
      body.className = "body";
      const panel = doc.createElement("div");
      panel.className = "panel";
      body.append(panel);
      region.append(body);
      dialog.append(tabList, region);
      doc.body.append(dialog);
    },
    onBridgeRequest(action, payload) {
      if (action === "features.list" || action === "features.get") return { multiSession: false };
      if (action === "core.fetch") {
        const path = String(payload.path ?? "");
        const body = payload.bodyBase64
          ? JSON.parse(Buffer.from(String(payload.bodyBase64), "base64").toString("utf8")) as { token: string; params: Record<string, unknown> }
          : null;
        if (path.endsWith("/plugins")) {
          return {
            status: 200,
            bodyBase64: Buffer.from(JSON.stringify({
              items: [{
                id: "lazy.settings-e2e",
                version: "2.0.0",
                revision: 42,
                updatedAt: "2026-12-03T05:10:00Z",
                enabled: true,
                apiVersion: 2,
                capabilities: ["ui:settings-slot"],
                token: "tok-settings-slot-v2",
                activationEvents: ["onSlot:settings-slot"],
                entry: { renderer: "renderer.js" },
              }],
            })).toString("base64"),
          };
        }
        if (path.includes("/assets/")) {
          return {
            status: 200,
            bodyBase64: Buffer.from(JSON.stringify({
              source: "settings-slot-crash",
              version: "2.0.0",
              updatedAt: "2026-12-03T05:10:00Z",
              capabilities: ["ui:settings-slot"],
            })).toString("base64"),
          };
        }
        if (path.endsWith("/plugin-runtime/report.ready") && body) {
          readyReports.push(body);
          return { status: 200, bodyBase64: Buffer.from(JSON.stringify({ value: { committed: true } })).toString("base64") };
        }
        if (path.endsWith("/plugin-runtime/report.error") && body) {
          errorReports.push(body);
          return { status: 200, bodyBase64: Buffer.from(JSON.stringify({ value: { recorded: true, stopped: false } })).toString("base64") };
        }
      }
      return {};
    },
    async loadPluginModule() {
      return {
        activate(ctx: PluginContext) {
          ctx.ui.mountSettingsSlot("account", () => {
            throw new Error("official account section mount boom");
          });
        },
      };
    },
  });

  try {
    await harness.pluginsBridge().sync();
    for (let i = 0; i < 30 && errorReports.length === 0; i += 1) {
      await new Promise(resolve => setTimeout(resolve, 15));
    }
    await new Promise(resolve => setTimeout(resolve, 25));

    assert.equal(errorReports.length, 1, "renderer.js must send exactly one fatal report.error for sync settings-slot crash");
    assert.equal(errorReports[0]!.token, "tok-settings-slot-v2");
    assert.equal(errorReports[0]!.params.fatal, true);
    assert.equal(errorReports[0]!.params.revision, 42);
    assert.equal(errorReports[0]!.params.code, "PLUGIN_MOUNT_FAILED");
    assert.equal(readyReports.length, 0, "renderer.js must never send report.ready after settings-slot sync crash");
    assert.equal(
      harness.doc.querySelectorAll(".ekdp-slot-settings-slot").length,
      0,
      "crashed settings-slot container must be removed from DOM",
    );
    const nativeUI = harness.windowObj.__ekdNativeUI as { plugins: { stats(): { plugins: number } } | null };
    assert.equal(nativeUI.plugins?.stats().plugins ?? 0, 0, "crashed plugin must not remain active");
  } finally {
    await harness.cleanup();
  }
});

test("Round 2 Medium 2.4: renderer.js triggers onSlot:sidebar and all standard UI slots when native DOM appears", async () => {
  const activatedSlots: string[] = [];
  const readyReports: Array<{ token: string; params: Record<string, unknown> }> = [];
  const allSlots = [
    "sidebar",
    "sidebar-nav",
    "entry",
    "main-area",
    "right-panel",
    "layout",
    "settings",
    "settings-slot",
    "composer-toolbar",
    "floating",
    "thinking",
    "message",
  ] as const;

  const pluginItems = allSlots.map((slot, index) => ({
    id: `slot.${slot}`,
    version: "1.0.0",
    revision: index + 1,
    updatedAt: "2026-12-03T05:20:00Z",
    enabled: true,
    apiVersion: 2,
    capabilities: slot === "sidebar" ? ["ui:sidebar"] : [],
    token: `tok-slot-${slot}`,
    activationEvents: [`onSlot:${slot}`],
    entry: { renderer: "renderer.js" },
  }));

  const harness = await createRendererHarness({
    transport: "windows-cdp-loopback",
    withContracts: true,
    onBridgeRequest(action, payload) {
      if (action === "features.list" || action === "features.get") return { multiSession: false };
      if (action === "core.fetch") {
        const path = String(payload.path ?? "");
        const body = payload.bodyBase64
          ? JSON.parse(Buffer.from(String(payload.bodyBase64), "base64").toString("utf8")) as { token: string; params: Record<string, unknown> }
          : null;
        if (path.endsWith("/plugins")) {
          return {
            status: 200,
            bodyBase64: Buffer.from(JSON.stringify({ items: pluginItems })).toString("base64"),
          };
        }
        if (path.includes("/assets/")) {
          const match = /\/plugins\/([^/]+)\/assets\//.exec(path);
          const pluginId = decodeURIComponent(match?.[1] ?? "");
          const item = pluginItems.find(p => p.id === pluginId)!;
          return {
            status: 200,
            bodyBase64: Buffer.from(JSON.stringify({
              source: pluginId,
              version: item.version,
              updatedAt: item.updatedAt,
              capabilities: item.capabilities,
            })).toString("base64"),
          };
        }
        if (path.endsWith("/plugin-runtime/report.ready") && body) {
          readyReports.push(body);
          return { status: 200, bodyBase64: Buffer.from(JSON.stringify({ value: { committed: true } })).toString("base64") };
        }
      }
      return {};
    },
    async loadPluginModule(source) {
      return {
        activate(ctx: PluginContext) {
          activatedSlots.push(source);
          if (source === "slot.sidebar") {
            ctx.ui.mount("sidebar", el => {
              el.textContent = "sidebar-mounted";
            });
          }
        },
      };
    },
  });

  const emitBodyMutation = (addedNode: FakeElement) => {
    for (const observer of harness.observers) {
      if (observer.observed.some(item => item.target === harness.doc.body)) {
        observer.emit([{ type: "childList", target: harness.doc.body, addedNodes: [addedNode] }]);
      }
    }
  };

  try {
    await harness.pluginsBridge().sync();
    await new Promise(resolve => setTimeout(resolve, 25));

    // Only floating should activate on empty document.body; sidebar must wait until native sidebar DOM appears
    assert.deepEqual(activatedSlots, ["slot.floating"], "only onSlot:floating should fire before native surfaces exist");
    assert.equal(activatedSlots.includes("slot.sidebar"), false, "onSlot:sidebar must not fire before sidebar DOM appears");

    // 1) Native sidebar appears -> triggers sidebar, sidebar-nav, entry, layout
    const sidebar = harness.doc.createElement("aside");
    sidebar.className = "side";
    const actions = harness.doc.createElement("div");
    actions.className = "sidebar-actions";
    const newChat = harness.doc.createElement("button");
    newChat.className = "btn-new-chat";
    newChat.textContent = "新建会话";
    actions.append(newChat);
    const footer = harness.doc.createElement("div");
    footer.className = "side-footer";
    sidebar.append(actions, footer);
    harness.doc.body.append(sidebar);
    emitBodyMutation(sidebar);

    for (let i = 0; i < 30 && !activatedSlots.includes("slot.sidebar"); i += 1) {
      await new Promise(resolve => setTimeout(resolve, 15));
    }
    await new Promise(resolve => setTimeout(resolve, 25));
    assert.ok(activatedSlots.includes("slot.sidebar"), "onSlot:sidebar must activate when native sidebar appears");
    assert.ok(activatedSlots.includes("slot.sidebar-nav"), "onSlot:sidebar-nav must activate when native sidebar appears");
    assert.ok(activatedSlots.includes("slot.entry"), "onSlot:entry must activate when native sidebar appears");
    assert.ok(activatedSlots.includes("slot.layout"), "onSlot:layout must activate when native sidebar/layout appears");
    assert.ok(
      harness.doc.querySelector("[data-ekdp-sidebar-anchor]")?.querySelector(".ekdp-slot-sidebar"),
      "onSlot:sidebar plugin must mount cleanly into native sidebar anchor",
    );

    // 2) Main chat area, composer, thinking block, message block, right panel, and settings dialog appear
    const chatMain = harness.doc.createElement("div");
    chatMain.className = "chat-main";
    const think = harness.doc.createElement("div");
    think.className = "think";
    const msg = harness.doc.createElement("div");
    msg.className = "a-msg";
    const composer = harness.doc.createElement("div");
    composer.className = "composer";
    chatMain.append(think, msg, composer);
    const rightPanel = harness.doc.createElement("div");
    rightPanel.className = "pt-shell";
    const ptBody = harness.doc.createElement("div");
    ptBody.className = "pt-body";
    rightPanel.append(ptBody);
    const settingsDialog = harness.doc.createElement("div");
    settingsDialog.className = "settings-dialog";
    const settingsRegion = harness.doc.createElement("div");
    settingsRegion.className = "settings-region";
    settingsDialog.append(settingsRegion);
    harness.doc.body.append(chatMain, rightPanel, settingsDialog);
    emitBodyMutation(chatMain);

    for (let i = 0; i < 30 && activatedSlots.length < allSlots.length; i += 1) {
      await new Promise(resolve => setTimeout(resolve, 15));
    }
    await new Promise(resolve => setTimeout(resolve, 25));

    for (const slot of allSlots) {
      assert.ok(activatedSlots.includes(`slot.${slot}`), `expected onSlot:${slot} to be triggered by renderer.js`);
      assert.ok(
        readyReports.some(report => report.token === `tok-slot-${slot}`),
        `expected report.ready for onSlot:${slot}`,
      );
    }
  } finally {
    await harness.cleanup();
  }
});

test("Round 2 Low #13: matchesNumberStep avoids large-scale tolerance overflow and validates empty optional number defaults", () => {
  // 1) Large integer exact step check: min: 0, step: 2 rejects 100000000000001 and accepts 100000000000002
  const bigEvenField = { key: "big", type: "number" as const, title: "大偶数", min: 0, step: 2 };
  assert.equal(validateSchemaField(bigEvenField, 100000000000001).ok, false, "step=2 must reject 100000000000001");
  assert.equal(validateSchemaField(bigEvenField, "100000000000001").ok, false, "step=2 must reject '100000000000001'");
  assert.equal(validateSchemaField(bigEvenField, 100000000000001.5).ok, false, "step=2 must reject non-integer 100000000000001.5");
  const bigValid = validateSchemaField(bigEvenField, 100000000000002);
  assert.equal(bigValid.ok, true, "step=2 must accept 100000000000002");
  if (bigValid.ok) assert.equal(bigValid.value, 100000000000002);

  // 2) Decimal steps 0.1 and 0.25 accept exact multiples and reject off-step values
  const step01 = { key: "s01", type: "number" as const, title: "步长0.1", min: 0, step: 0.1 };
  for (const good of [0, 0.1, 0.2, 0.3, 0.1 + 0.2, "100.3", "1000000.7"]) {
    assert.equal(validateSchemaField(step01, good).ok, true, `step=0.1 must accept ${String(good)}`);
  }
  for (const bad of [0.15, "0.31", "0.30000001", "1000000.75"]) {
    assert.equal(validateSchemaField(step01, bad).ok, false, `step=0.1 must reject ${String(bad)}`);
  }

  const step025 = { key: "s025", type: "number" as const, title: "步长0.25", min: 0, step: 0.25 };
  for (const good of [0, 0.25, 0.5, 0.75, "1.25", "1000000.75"]) {
    assert.equal(validateSchemaField(step025, good).ok, true, `step=0.25 must accept ${String(good)}`);
  }
  for (const bad of [0.1, 0.26, "0.3", "1.2", "1000000.1"]) {
    assert.equal(validateSchemaField(step025, bad).ok, false, `step=0.25 must reject ${String(bad)}`);
  }

  // 3) Empty optional number fallback must still pass through min/max/step validation
  const badDefaultStep = { key: "badStepDef", type: "number" as const, title: "偶数", min: 0, step: 2, default: 3 };
  assert.equal(validateSchemaField(badDefaultStep, "").ok, false, "clearing optional field with default=3 violating step=2 must fail");
  assert.equal(validateSchemaField(badDefaultStep, undefined).ok, false, "undefined optional field with default=3 violating step=2 must fail");
  assert.equal(validateSchemaField(badDefaultStep, null).ok, false, "null optional field with default=3 violating step=2 must fail");

  const badDefaultMin = { key: "badMinDef", type: "number" as const, title: "下限", min: 10, max: 20, default: 5 };
  assert.equal(validateSchemaField(badDefaultMin, "").ok, false, "clearing optional field with default<min must fail");

  const minFallbackValid = { key: "minFallback", type: "number" as const, title: "回落下限", min: 10, max: 20, step: 2 };
  const minFallbackRes = validateSchemaField(minFallbackValid, "");
  assert.equal(minFallbackRes.ok, true, "clearing optional field without default falls back to finite min and validates");
  if (minFallbackRes.ok) assert.equal(minFallbackRes.value, 10);

  const zeroFallbackInvalid = { key: "zeroBad", type: "number" as const, title: "负上限", max: -5 };
  assert.equal(validateSchemaField(zeroFallbackInvalid, "").ok, false, "clearing optional field falling back to 0 must still fail max=-5");
});

test("Round 3 Low #13: BigInt decimal step validation handles 10000000.3 (min=0.1, step=0.1) and rejects 0.30000000001", () => {
  const min01Step01 = { key: "m01", type: "number" as const, title: "高精度小数", min: 0.1, step: 0.1 };
  assert.equal(validateSchemaField(min01Step01, 10000000.3).ok, true, "min=0.1, step=0.1 must accept 10000000.3");
  assert.equal(validateSchemaField(min01Step01, "10000000.3").ok, true, "min=0.1, step=0.1 must accept '10000000.3'");
  assert.equal(validateSchemaField(min01Step01, "10000000.35").ok, false, "min=0.1, step=0.1 must reject '10000000.35'");

  const min0Step01 = { key: "m0", type: "number" as const, title: "零基准小数", min: 0, step: 0.1 };
  assert.equal(validateSchemaField(min0Step01, 0.30000000001).ok, false, "min=0, step=0.1 must reject 0.30000000001");
  assert.equal(validateSchemaField(min0Step01, "0.30000000001").ok, false, "min=0, step=0.1 must reject '0.30000000001'");
  assert.equal(validateSchemaField(min0Step01, 0.1 + 0.2).ok, true, "min=0, step=0.1 must still accept IEEE-754 0.1 + 0.2");
  assert.equal(validateSchemaField(min0Step01, "0.30000000000000004").ok, false, "exact string '0.30000000000000004' must be rejected");
});

test("Round 3 High #6: DOMException sync mount throw & deferred settings-slot first-mount failure report fatal and gate report.ready", async () => {
  // 1) Synchronous DOMException (read-only .code getter) swallowed inside activate() must STILL fail activation and block report.ready.
  {
    const doc = new FakeDocument();
    const requests: Array<{ path: string; body: any }> = [];
    const runtime = createPluginRuntime({
      document: doc as unknown as Document,
      slots: {},
      settingsSlotHost: {
        mount(_pluginId, _section, render) {
          const el = doc.createElement("div") as unknown as HTMLElement;
          render(el);
          return { dispose: () => {} };
        },
      },
      async request(path, body) {
        requests.push({ path, body });
        return {};
      },
    });
    await assert.rejects(
      runtime.activate(
        {
          activate(ctx) {
            try {
              ctx.ui.mountSettingsSlot("account", () => {
                throw new DOMException("readonly code boom", "InvalidStateError");
              });
            } catch {
              // Plugin swallows synchronous mount error.
            }
          },
        },
        {
          id: "acme.dom-exc",
          version: "2.0.0",
          revision: 9,
          granted: ["ui:settings-slot"],
          token: "tok-dom",
        },
      ),
    );
    assert.equal(
      requests.some(r => r.path === "/plugin-runtime/report.ready"),
      false,
      "DOMException sync mount failure must never send report.ready",
    );
    assert.ok(
      requests.some(r => r.path === "/plugin-runtime/report.error" && r.body?.params?.fatal === true),
      "DOMException sync mount failure must report fatal error",
    );
    runtime.dispose();
  }

  // 2) Deferred settings-slot mount: unavailable slot at activate() does not deadlock report.ready; first-mount crash still reports fatal=true.
  {
    const doc = new FakeDocument();
    const requests: Array<{ path: string; body: any }> = [];
    let deferredTrigger: ((el: HTMLElement) => void) | null = null;
    const runtime = createPluginRuntime({
      document: doc as unknown as Document,
      slots: {},
      settingsSlotHost: {
        mount(_pluginId, _section, render) {
          deferredTrigger = el => {
            render(el);
          };
          return { dispose: () => {} };
        },
      },
      async request(path, body) {
        requests.push({ path, body });
        return {};
      },
    });
    await runtime.activate(
      {
        activate(ctx) {
          ctx.ui.mountSettingsSlot("account", () => {
            throw new DOMException("deferred boom", "SyntaxError");
          });
        },
      },
      {
        id: "acme.deferred-fail",
        version: "2.0.0",
        revision: 11,
        granted: ["ui:settings-slot"],
        token: "tok-def-fail",
      },
    );
    const readyCalls = requests.filter(r => r.path === "/plugin-runtime/report.ready");
    assert.equal(readyCalls.length, 1, "unavailable lazy settings-slot must not block report.ready");
    assert.equal(readyCalls[0]?.body?.params?.revision, 11);
    assert.equal(readyCalls[0]?.body?.params?.surface, "host");
    assert.ok(deferredTrigger, "expected deferred settings slot mount callback");
    assert.throws(() => {
      deferredTrigger!(doc.createElement("div") as unknown as HTMLElement);
    });
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(
      requests.some(r => r.path === "/plugin-runtime/report.error" && r.body?.params?.fatal === true),
      "deferred settings-slot first-mount failure must report fatal=true",
    );
    assert.equal(runtime.get("acme.deferred-fail"), null, "plugin must be deactivated on deferred first-mount crash");
    runtime.dispose();
  }

  // 3) Deferred settings-slot mount reports ready once on activation and does not duplicate when section opens later.
  {
    const doc = new FakeDocument();
    const requests: Array<{ path: string; body: any }> = [];
    let deferredTrigger: ((el: HTMLElement) => void) | null = null;
    const runtime = createPluginRuntime({
      document: doc as unknown as Document,
      slots: {},
      settingsSlotHost: {
        mount(_pluginId, _section, render) {
          deferredTrigger = el => {
            render(el);
          };
          return { dispose: () => {} };
        },
      },
      async request(path, body) {
        requests.push({ path, body });
        return {};
      },
    });
    await runtime.activate(
      {
        activate(ctx) {
          ctx.ui.mountSettingsSlot("account", el => {
            el.textContent = "ok";
          });
        },
      },
      {
        id: "acme.deferred-ok",
        version: "2.0.0",
        revision: 12,
        granted: ["ui:settings-slot"],
        token: "tok-def-ok",
      },
    );
    assert.equal(requests.filter(r => r.path === "/plugin-runtime/report.ready").length, 1);
    deferredTrigger!(doc.createElement("div") as unknown as HTMLElement);
    await new Promise(resolve => setTimeout(resolve, 10));
    const readyCalls = requests.filter(r => r.path === "/plugin-runtime/report.ready");
    assert.equal(readyCalls.length, 1, "report.ready must fire exactly once even after deferred settings-slot mounts later");
    assert.equal(readyCalls[0]?.body?.params?.revision, 12);
    assert.equal(readyCalls[0]?.body?.params?.surface, "host");
    runtime.dispose();
  }
});

// --- 10. Round 5 Review Fixes (Medium #3, #4, #8) ---------------------------

test("Round 5 Medium #3: native event batch isolates throwing listeners and task.output events without dropping subsequent session events", async () => {
  // 1) A batch containing task.output (no session field) + session snapshots must not abort delivery
  //    when one listener throws, and must not notify native:error (transport backoff).
  let polls = 0;
  let hostRef: ReturnType<typeof createNativeHost> | null = null;
  const host = createNativeHost(
    {
      request: async <T = unknown>(action: string): Promise<T> => {
        assert.equal(action, "events.poll");
        polls += 1;
        if (polls === 1) return { events: [], next: 0 } as T;
        if (polls === 2) {
          return {
            events: [
              { sequence: 1, scope: "session:s1", value: { type: "task.output", sessionId: "s1", taskId: "t1", chunk: "hello" } },
              { sequence: 2, scope: "session:s1", value: { session: { id: "s1", title: "Session 1" }, messages: [] } },
              { sequence: 3, scope: "session:s2", value: { session: { id: "s2", title: "Session 2" }, messages: [] } },
            ],
            next: 3,
          } as T;
        }
        return { events: [], next: 3 } as T;
      },
    },
    { activeSession: () => "s1", close: () => {} },
  );
  hostRef = host;

  const transportErrors: string[] = [];
  const s1FaultySeen: unknown[] = [];
  const s1Snapshots: SessionView[] = [];
  const s2Snapshots: SessionView[] = [];

  host.subscribe<string>("native:error", message => {
    transportErrors.push(message);
  });
  host.subscribe<SessionView>("session:s1", next => {
    s1FaultySeen.push(next);
    // Simulate an unguarded listener accessing next.session.id on task.output.
    void next.session.id;
  });
  host.subscribe<SessionView>("session:s1", next => {
    if (!next?.session?.id || next.session.id !== "s1") return;
    s1Snapshots.push(next);
  });
  host.subscribe<SessionView>("session:s2", next => {
    if (!next?.session?.id || next.session.id !== "s2") return;
    s2Snapshots.push(next);
    hostRef?.close();
  });

  const deadline = Date.now() + 2000;
  while (s2Snapshots.length === 0 && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  host.close();

  assert.equal(s1FaultySeen.length, 2, "faulty listener should be called for both s1 events");
  assert.equal(s1Snapshots.length, 1, "defensive s1 listener must ignore task.output and still receive snapshot");
  assert.equal(s1Snapshots[0]?.session.id, "s1");
  assert.equal(s2Snapshots.length, 1, "subsequent s2 event in the same batch must still be delivered");
  assert.equal(s2Snapshots[0]?.session.id, "s2");
  assert.deepEqual(transportErrors, [], "listener exception must not trigger native:error transport backoff");

  // 2) Throwing native:error listener must not prevent sibling native:error listeners from running.
  let errPolls = 0;
  const channel = createEventChannel(
    {
      request: async () => {
        errPolls += 1;
        throw new Error("poll failed");
      },
    },
    500,
  );
  const siblingErrors: string[] = [];
  channel.subscribe("native:error", () => {
    throw new Error("broken error handler");
  });
  channel.subscribe("native:error", message => {
    siblingErrors.push(String(message));
    channel.close();
  });
  channel.subscribe("session:err", () => {});

  const errDeadline = Date.now() + 2000;
  while (siblingErrors.length === 0 && Date.now() < errDeadline) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  channel.close();
  assert.equal(errPolls >= 1, true);
  assert.deepEqual(siblingErrors, ["poll failed"]);

  // 3) Confirm SessionPanes.tsx guards session:<id> events against missing session field.
  const sessionPanesSource = readFileSync(
    join(process.cwd(), "src/components/workbench/SessionPanes.tsx"),
    "utf8",
  );
  assert.match(
    sessionPanesSource,
    /!next\?\.session\?\.id/,
    "SessionPanes.tsx must guard against non-snapshot events missing next.session.id",
  );
});

test("Round 5 Medium #4: report.ready retries with bounded backoff after failure and cancels on deactivate/dispose", async () => {
  // 1) Transient failure retries and marks ready once resolved (no extra calls afterwards).
  {
    const readyCalls: Array<{ token: string; revision: unknown }> = [];
    let remainingFailures = 2;
    const runtime = createPluginRuntime({
      slots: {},
      readyRetryDelaysMs: [10, 20, 40],
      async request(path, body) {
        if (path === "/plugin-runtime/report.ready") {
          const payload = body as { token: string; params: { revision: unknown } };
          readyCalls.push({ token: payload.token, revision: payload.params.revision });
          if (remainingFailures > 0) {
            remainingFailures -= 1;
            throw new Error("temporary bridge disconnect");
          }
          return { value: { committed: true, stale: false } };
        }
        return { value: { ok: true } };
      },
    });

    await runtime.activate(
      { activate: () => {} },
      { id: "acme.ready-retry", version: "1.0.0", revision: 7, granted: [], token: "tok-r7" },
    );
    assert.equal(readyCalls.length, 1, "initial report.ready attempt runs during activation");

    const deadline = Date.now() + 1000;
    while (readyCalls.length < 3 && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.equal(readyCalls.length, 3, "report.ready must retry until it succeeds");
    for (const call of readyCalls) {
      assert.equal(call.token, "tok-r7");
      assert.equal(call.revision, 7);
    }

    await new Promise(resolve => setTimeout(resolve, 80));
    assert.equal(readyCalls.length, 3, "no extra report.ready calls after confirmation succeeds");
    runtime.dispose();
  }

  // 2) Deactivating before retry timer fires cancels pending retry and prevents stale revision reports.
  {
    const readyCalls: Array<{ token: string; revision: unknown }> = [];
    const runtime = createPluginRuntime({
      slots: {},
      readyRetryDelaysMs: [35, 60],
      async request(path, body) {
        if (path === "/plugin-runtime/report.ready") {
          const payload = body as { token: string; params: { revision: unknown } };
          readyCalls.push({ token: payload.token, revision: payload.params.revision });
          if (payload.params.revision === 10) {
            throw new Error("rev 10 transient error");
          }
          return { value: { committed: true, stale: false } };
        }
        return { value: { ok: true } };
      },
    });

    await runtime.activate(
      { activate: () => {} },
      { id: "acme.ready-cancel", version: "1.0.0", revision: 10, granted: [], token: "tok-r10" },
    );
    assert.equal(readyCalls.length, 1);

    runtime.deactivate("acme.ready-cancel");
    await new Promise(resolve => setTimeout(resolve, 90));
    assert.equal(
      readyCalls.filter(c => c.revision === 10).length,
      1,
      "deactivate must cancel scheduled report.ready retries for old revision",
    );

    // Replacing with newer revision reports ready cleanly without interference from old revision.
    await runtime.activate(
      { activate: () => {} },
      { id: "acme.ready-cancel", version: "1.0.1", revision: 11, granted: [], token: "tok-r11" },
    );
    await new Promise(resolve => setTimeout(resolve, 90));
    assert.equal(readyCalls.filter(c => c.revision === 10).length, 1);
    assert.equal(readyCalls.filter(c => c.revision === 11).length, 1);
    runtime.dispose();
  }

  // 3) runtime.dispose() cancels pending retry, and exhausted retry budget stops cleanly.
  {
    let disposeReadyCalls = 0;
    const disposableRuntime = createPluginRuntime({
      slots: {},
      readyRetryDelaysMs: [35, 60],
      async request(path) {
        if (path === "/plugin-runtime/report.ready") {
          disposeReadyCalls += 1;
          throw new Error("offline");
        }
        return { value: { ok: true } };
      },
    });
    await disposableRuntime.activate(
      { activate: () => {} },
      { id: "acme.ready-dispose", version: "1.0.0", revision: 1, granted: [], token: "tok-d1" },
    );
    assert.equal(disposeReadyCalls, 1);
    disposableRuntime.dispose();
    await new Promise(resolve => setTimeout(resolve, 90));
    assert.equal(disposeReadyCalls, 1, "runtime.dispose() must clear report.ready retry timer");

    let boundedReadyCalls = 0;
    const boundedRuntime = createPluginRuntime({
      slots: {},
      readyRetryDelaysMs: [10, 15],
      async request(path) {
        if (path === "/plugin-runtime/report.ready") {
          boundedReadyCalls += 1;
          throw new Error("persistent error");
        }
        return { value: { ok: true } };
      },
    });
    await boundedRuntime.activate(
      { activate: () => {} },
      { id: "acme.ready-bounded", version: "1.0.0", revision: 2, granted: [], token: "tok-b2" },
    );
    await new Promise(resolve => setTimeout(resolve, 120));
    assert.equal(boundedReadyCalls, 3, "bounded retry budget (initial + 2 retries) must stop at 3 attempts");
    boundedRuntime.dispose();
  }
});

test("Round 5 Medium #8: renderSchemaSettings and mountSettings support standard JSON Schema properties/required/enum/integer/multipleOf/format", async () => {
  const doc = new FakeDocument();
  const { request, storage } = makeMemoryTransport();

  const jsonSchema: PluginSettingsSchema = {
    type: "object",
    title: "标准 JSON Schema 设置",
    description: "由 properties 与 required 声明自动生成",
    required: ["apiKey", "mode", "retries"],
    properties: {
      apiKey: {
        type: "string",
        title: "API 密钥",
        description: "用于访问上游服务的凭证",
        format: "password",
        pattern: "^sk-[a-z0-9]+$",
        placeholder: "sk-...",
      },
      promptNote: {
        type: "string",
        title: "自定义提示",
        format: "textarea",
        default: "默认系统提示",
      },
      mode: {
        type: "string",
        title: "执行模式",
        enum: ["fast", "balanced", "deep"],
        default: "balanced",
      },
      retries: {
        type: "integer",
        title: "重试次数",
        minimum: 1,
        maximum: 10,
        default: 3,
      },
      interval: {
        type: "integer",
        title: "轮询间隔",
        minimum: 1,
        maximum: 60,
        multipleOf: 5,
        default: 10,
      },
      ratio: {
        type: "number",
        title: "采样步长",
        minimum: 0.1,
        maximum: 100000000,
        multipleOf: 0.1,
        default: 0.3,
      },
      autoSync: {
        type: "boolean",
        title: "自动同步",
        default: true,
      },
    },
  };

  // 1) Normalization mapping verification
  const normalized = normalizeSettingsSchemaFields(jsonSchema);
  assert.equal(normalized.length, 7);
  const byKey = new Map(normalized.map(f => [f.key, f]));
  assert.equal(byKey.get("apiKey")?.type, "secret");
  assert.equal(byKey.get("apiKey")?.required, true);
  assert.equal(byKey.get("promptNote")?.type, "textarea");
  assert.equal(byKey.get("mode")?.type, "select");
  assert.deepEqual(byKey.get("mode")?.options, ["fast", "balanced", "deep"]);
  assert.equal(byKey.get("mode")?.required, true);
  assert.equal(byKey.get("retries")?.type, "number");
  assert.equal(byKey.get("retries")?.min, 1);
  assert.equal(byKey.get("retries")?.max, 10);
  assert.equal(byKey.get("retries")?.step, 1);
  assert.equal(byKey.get("interval")?.step, 5);
  assert.equal(byKey.get("ratio")?.step, 0.1);
  assert.equal(byKey.get("autoSync")?.type, "boolean");

  // 2) Validation verification (including integer, multipleOf with non-multiple minimum, and BigInt exact step)
  const invalid = validateSchemaValues(jsonSchema, {
    apiKey: "",
    promptNote: "ok",
    mode: "turbo",
    retries: "2.5",
    interval: "7",
    ratio: "0.30000000001",
    autoSync: true,
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.apiKey, "required apiKey must fail when empty");
  assert.ok(invalid.errors.mode, "invalid enum value must fail");
  assert.ok(invalid.errors.retries, "non-integer value must fail integer property");
  assert.ok(invalid.errors.interval, "value 7 must fail multipleOf=5");
  assert.ok(invalid.errors.ratio, "0.30000000001 must fail exact BigInt multipleOf=0.1");

  const valid = validateSchemaValues(jsonSchema, {
    apiKey: "sk-abc123",
    promptNote: "自定义内容",
    mode: "deep",
    retries: "5",
    interval: "5",
    ratio: 10000000.3,
    autoSync: false,
  });
  assert.equal(valid.valid, true, `expected valid values, got errors: ${JSON.stringify(valid.errors)}`);
  assert.equal(valid.values.apiKey, "sk-abc123");
  assert.equal(valid.values.mode, "deep");
  assert.equal(valid.values.retries, 5);
  assert.equal(valid.values.interval, 5);
  assert.equal(valid.values.ratio, 10000000.3);
  assert.equal(valid.values.autoSync, false);

  // 3) Auto-mounting via runtime.mountSettings(null, host) without fields[] or settings.js
  const runtime = createPluginRuntime({
    slots: {},
    request,
    document: doc as unknown as Document,
  });
  const active = await runtime.activate(
    { activate: () => {} },
    {
      id: "acme.json-schema",
      version: "1.0.0",
      granted: ["storage"],
      token: "tok-js",
      contributes: { settingsSchema: jsonSchema },
    },
  );

  const host = doc.createElement("div") as unknown as HTMLElement;
  doc.body.append(host as unknown as FakeElement);
  const handle = await active.mountSettings(null, host);

  const form = (host as unknown as FakeElement).querySelector("[data-ekdp-schema-form]")!;
  assert.ok(form, "JSON Schema form must auto-mount without settings.js or fields[]");
  assert.equal(form.querySelector(".ekdp-kit-schema-title")?.textContent, "标准 JSON Schema 设置");
  assert.equal(form.querySelector(".ekdp-kit-schema-desc")?.textContent, "由 properties 与 required 声明自动生成");

  const apiKeyInput = form.querySelector('[data-ekdp-field-key="apiKey"] input') as unknown as HTMLInputElement;
  assert.equal(apiKeyInput.getAttribute("type"), "password");
  assert.equal(apiKeyInput.getAttribute("autocomplete"), "off");
  assert.equal(apiKeyInput.getAttribute("placeholder"), "sk-...");

  const promptTextarea = form.querySelector('[data-ekdp-field-key="promptNote"] textarea') as unknown as HTMLTextAreaElement;
  assert.ok(promptTextarea, "format=textarea must render <textarea>");
  assert.equal(promptTextarea.value, "默认系统提示");

  const modeSelect = form.querySelector('[data-ekdp-field-key="mode"] select') as unknown as HTMLSelectElement;
  assert.equal(modeSelect.value, "balanced");
  assert.equal(form.querySelectorAll('[data-ekdp-field-key="mode"] option').length, 3);

  const retriesInput = form.querySelector('[data-ekdp-field-key="retries"] input') as unknown as HTMLInputElement;
  assert.equal(retriesInput.getAttribute("type"), "number");
  assert.equal(retriesInput.getAttribute("min"), "1");
  assert.equal(retriesInput.getAttribute("max"), "10");
  assert.equal(retriesInput.getAttribute("step"), "1");

  const intervalInput = form.querySelector('[data-ekdp-field-key="interval"] input') as unknown as HTMLInputElement;
  assert.equal(intervalInput.getAttribute("step"), "5");

  const ratioInput = form.querySelector('[data-ekdp-field-key="ratio"] input') as unknown as HTMLInputElement;
  assert.equal(ratioInput.getAttribute("step"), "0.1");

  const autoSyncBtn = form.querySelector('[data-ekdp-field-key="autoSync"] .ekdp-kit-switch')!;
  assert.equal(autoSyncBtn.getAttribute("aria-checked"), "true");

  const saveBtn = form.querySelector(".ekdp-kit-btn--primary")!;
  const resetBtn = form.querySelector(".ekdp-kit-btn--ghost")!;
  const statusEl = form.querySelector(".ekdp-kit-schema-status")!;

  // Missing required apiKey must block saving
  saveBtn.click();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(storage.size, 0, "invalid JSON Schema form must not save to storage");
  assert.match(statusEl.textContent, /修正/);

  // Invalid integer value must also block saving
  apiKeyInput.value = "sk-valid123";
  retriesInput.value = "4.5";
  saveBtn.click();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(storage.size, 0, "non-integer input must block saving");

  // Fill valid values and save
  retriesInput.value = "6";
  intervalInput.value = "15";
  ratioInput.value = "0.5";
  modeSelect.value = "deep";
  promptTextarea.value = "更新后的提示词";
  autoSyncBtn.click(); // true -> false
  saveBtn.click();
  await new Promise(resolve => setTimeout(resolve, 15));

  assert.match(statusEl.textContent, /已保存/);
  assert.equal(JSON.parse(storage.get("apiKey")!), "sk-valid123");
  assert.equal(JSON.parse(storage.get("promptNote")!), "更新后的提示词");
  assert.equal(JSON.parse(storage.get("mode")!), "deep");
  assert.equal(JSON.parse(storage.get("retries")!), 6);
  assert.equal(JSON.parse(storage.get("interval")!), 15);
  assert.equal(JSON.parse(storage.get("ratio")!), 0.5);
  assert.equal(JSON.parse(storage.get("autoSync")!), false);

  // Reset restores JSON Schema defaults
  resetBtn.click();
  assert.equal(modeSelect.value, "balanced");
  assert.equal(retriesInput.value, "3");
  assert.equal(intervalInput.value, "10");
  assert.equal(promptTextarea.value, "默认系统提示");
  assert.equal(autoSyncBtn.getAttribute("aria-checked"), "true");

  handle.dispose();
  runtime.dispose();
});

test("Stage 2 round-6: popout surface never sends report.ready while main host sends surface=host", async () => {
  const doc = new FakeDocument();
  const readyCalls: Array<{ surface: string; params: Record<string, unknown> }> = [];
  const makeRequest = (surfaceLabel: string) => async (path: string, body?: unknown) => {
    const record = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    if (path === "/plugin-runtime/report.ready") {
      readyCalls.push({ surface: surfaceLabel, params: (record.params as Record<string, unknown>) ?? {} });
    }
    return { value: { ok: true } };
  };

  const popoutRuntime = createPluginRuntime({
    document: doc as unknown as Document,
    slots: {},
    surface: "popout",
    request: makeRequest("popout"),
  });
  await popoutRuntime.activate(
    { activate() {} },
    { id: "kimicode-plus.r6pop", version: "2.0.0", revision: 9, granted: ["storage"], token: "tok-pop" },
  );
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(readyCalls.length, 0, "popout surface must never send report.ready");

  const hostRuntime = createPluginRuntime({
    document: doc as unknown as Document,
    slots: {},
    surface: "host",
    request: makeRequest("host"),
  });
  await hostRuntime.activate(
    { activate() {} },
    { id: "kimicode-plus.r6pop", version: "2.0.0", revision: 9, granted: ["storage"], token: "tok-pop" },
  );
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(readyCalls.length, 1, "main host surface must send report.ready once");
  assert.equal(readyCalls[0]?.params.surface, "host");
  assert.equal(readyCalls[0]?.params.revision, 9);

  popoutRuntime.dispose();
  hostRuntime.dispose();
});

test("Stage 2 round-6: hanging lazy activation times out with fatal report and never blocks sibling plugin on same slot", async () => {
  const doc = new FakeDocument();
  const fatalReports: Array<{ id: string; code: string; fatal: boolean }> = [];
  let siblingActivated = false;

  const runtime = createPluginRuntime({
    document: doc as unknown as Document,
    slots: {},
    activationTimeoutMs: 60,
    request: async (path, body?: unknown) => {
      const record = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
      if (path === "/plugin-runtime/report.error") {
        const params = (record.params as Record<string, unknown>) ?? {};
        fatalReports.push({
          id: String(record.token ?? ""),
          code: String(params.code ?? ""),
          fatal: Boolean(params.fatal),
        });
      }
      return { value: { ok: true } };
    },
  });

  runtime.registerLazy({
    id: "test.r6-hang",
    version: "2.0.0",
    revision: 5,
    granted: ["ui:settings-slot"],
    token: "tok-hang",
    activationEvents: ["onSlot:settings-slot"],
    load: async () => ({
      module: {
        async activate() {
          await new Promise(() => {});
        },
      },
      token: "tok-hang",
    }),
  });

  runtime.registerLazy({
    id: "test.r6-sibling",
    version: "1.0.0",
    revision: 2,
    granted: ["ui:settings-slot"],
    token: "tok-sibling",
    activationEvents: ["onSlot:settings-slot"],
    load: async () => ({
      module: {
        activate() {
          siblingActivated = true;
        },
      },
      token: "tok-sibling",
    }),
  });

  let caught: unknown = null;
  try {
    await runtime.triggerSlot("settings-slot");
  } catch (err) {
    caught = err;
  }
  assert.ok(caught instanceof Error, "triggerSlot should reject with the hanging plugin's timeout error");
  assert.equal((caught as { code?: string }).code, "PLUGIN_ACTIVATION_TIMEOUT");
  assert.equal(siblingActivated, true, "sibling plugin on the same slot must still activate despite hanging peer");
  assert.ok(
    fatalReports.some(r => r.id === "tok-hang" && r.fatal && r.code === "PLUGIN_ACTIVATION_TIMEOUT"),
    `hanging plugin must report fatal timeout to trigger rollback; got ${JSON.stringify(fatalReports)}`,
  );

  runtime.dispose();
});

test("Stage 3 High #4: startup plugin loadPluginModule hang times out with fatal report carrying revision and auto-resyncs rollback", async () => {
  const readyReports: Array<{ token: string; params: Record<string, unknown> }> = [];
  const errorReports: Array<{ token: string; params: Record<string, unknown> }> = [];
  const activatedVersions: string[] = [];

  let currentPlugin = {
    id: "official.startup-hang",
    version: "2.0.0",
    revision: 4,
    updatedAt: "2026-12-03T06:00:00Z",
    enabled: true,
    apiVersion: 2,
    capabilities: [] as string[],
    token: "tok-startup-hang-v2",
    entry: { renderer: "renderer.js" },
  };

  const harness = await createRendererHarness({
    activationTimeoutMs: 50,
    onBridgeRequest(action, payload) {
      if (action === "features.list" || action === "features.get") return { multiSession: false };
      if (action === "core.fetch") {
        const path = String(payload.path ?? "");
        const body = payload.bodyBase64
          ? JSON.parse(Buffer.from(String(payload.bodyBase64), "base64").toString("utf8")) as { token: string; params: Record<string, unknown> }
          : null;
        if (path.endsWith("/plugins")) {
          return {
            status: 200,
            bodyBase64: Buffer.from(JSON.stringify({ items: [{ ...currentPlugin }] })).toString("base64"),
          };
        }
        if (path.includes("/assets/")) {
          return {
            status: 200,
            bodyBase64: Buffer.from(JSON.stringify({
              source: `version:${currentPlugin.version}`,
              version: currentPlugin.version,
              updatedAt: currentPlugin.updatedAt,
              capabilities: currentPlugin.capabilities,
            })).toString("base64"),
          };
        }
        if (path.endsWith("/plugin-runtime/report.ready") && body) {
          readyReports.push(body);
          return { status: 200, bodyBase64: Buffer.from(JSON.stringify({ value: { committed: true } })).toString("base64") };
        }
        if (path.endsWith("/plugin-runtime/report.error") && body) {
          errorReports.push(body);
          if (body.params.revision === 4) {
            currentPlugin = {
              ...currentPlugin,
              version: "1.9.0",
              revision: 5,
              updatedAt: "2026-12-03T06:01:00Z",
              token: "tok-startup-restored-v19",
            };
            return {
              status: 200,
              bodyBase64: Buffer.from(JSON.stringify({
                value: { recorded: true, rolledBack: true, restoredVersion: "1.9.0", state: "ENABLED" },
              })).toString("base64"),
            };
          }
          return { status: 200, bodyBase64: Buffer.from(JSON.stringify({ value: { recorded: true, stopped: true } })).toString("base64") };
        }
      }
      return {};
    },
    async loadPluginModule(source) {
      if (source === "version:2.0.0") {
        return await new Promise(() => {});
      }
      const ver = source.replace(/^version:/, "");
      return {
        activate() {
          activatedVersions.push(ver);
        },
      };
    },
  });

  try {
    await harness.pluginsBridge().sync();
    for (let i = 0; i < 40 && readyReports.length === 0; i += 1) {
      await new Promise(resolve => setTimeout(resolve, 15));
    }
    assert.equal(errorReports.length, 1, "hanging startup loadPluginModule must report exactly one fatal error");
    assert.equal(errorReports[0]!.token, "tok-startup-hang-v2");
    assert.equal(errorReports[0]!.params.fatal, true);
    assert.equal(errorReports[0]!.params.code, "PLUGIN_ACTIVATION_TIMEOUT");
    assert.equal(errorReports[0]!.params.revision, 4);

    assert.deepEqual(activatedVersions, ["1.9.0"], "rollback resync must activate restored version 1.9.0");
    assert.equal(readyReports.length, 1, "restored version must submit report.ready");
    assert.equal(readyReports[0]!.token, "tok-startup-restored-v19");
    assert.equal(readyReports[0]!.params.revision, 5);
  } finally {
    await harness.cleanup();
  }
});

test("Stage 3 High #4: delayed first settings-slot async mount hang times out with fatal revision report and unblocks report.ready lifecycle", async () => {
  const doc = new FakeDocument();
  const requests: Array<{ path: string; body: { token: string; params: Record<string, unknown> } }> = [];
  const syncReasons: string[] = [];
  let deferredTrigger: ((el: HTMLElement) => void) | null = null;
  let hostDisposedCount = 0;

  const runtime = createPluginRuntime({
    document: doc as unknown as Document,
    slots: {},
    activationTimeoutMs: 50,
    settingsSlotHost: {
      mount(_pluginId, _section, render) {
        deferredTrigger = el => {
          render(el);
        };
        return {
          dispose() {
            hostDisposedCount += 1;
          },
        };
      },
    },
    onSyncRequired(reason) {
      if (reason) syncReasons.push(reason);
    },
    async request(path, body) {
      const record = (body && typeof body === "object" ? body : {}) as { token: string; params: Record<string, unknown> };
      requests.push({ path, body: record });
      if (path === "/plugin-runtime/report.error") {
        return { value: { recorded: true, rolledBack: true } };
      }
      return { value: { ok: true } };
    },
  });

  await runtime.activate(
    {
      activate(ctx) {
        ctx.ui.mountSettingsSlot("account", () => new Promise(() => {}) as unknown as void);
      },
    },
    {
      id: "acme.deferred-hang",
      version: "2.0.0",
      revision: 15,
      granted: ["ui:settings-slot"],
      token: "tok-deferred-hang-15",
    },
  );

  const initialReady = requests.filter(r => r.path === "/plugin-runtime/report.ready");
  assert.equal(initialReady.length, 1, "unavailable lazy settings-slot must not deadlock report.ready during activate()");
  assert.equal(initialReady[0]!.body.params.revision, 15);
  assert.equal(initialReady[0]!.body.params.surface, "host");
  assert.ok(deferredTrigger, "expected deferred settings-slot callback");

  const slotContainer = doc.createElement("div");
  doc.body.append(slotContainer);
  (deferredTrigger as (el: HTMLElement) => void)(slotContainer as unknown as HTMLElement);

  for (let i = 0; i < 30 && !requests.some(r => r.path === "/plugin-runtime/report.error"); i += 1) {
    await new Promise(resolve => setTimeout(resolve, 15));
  }
  await new Promise(resolve => setTimeout(resolve, 20));

  const errorReports = requests.filter(r => r.path === "/plugin-runtime/report.error");
  assert.equal(errorReports.length, 1, "delayed first settings-slot hang must report fatal timeout");
  assert.equal(errorReports[0]!.body.token, "tok-deferred-hang-15");
  assert.equal(errorReports[0]!.body.params.fatal, true);
  assert.equal(errorReports[0]!.body.params.code, "PLUGIN_ACTIVATION_TIMEOUT");
  assert.equal(errorReports[0]!.body.params.revision, 15);
  assert.ok(hostDisposedCount >= 1, "timed-out settings-slot container/handle must be released");
  assert.equal(runtime.get("acme.deferred-hang"), null, "faulted plugin must be deactivated on timeout");
  assert.deepEqual(syncReasons, ["rollback"], "rollback response must trigger resync");

  // Restored revision activates cleanly and reports ready immediately without deadlocking on unopened settings.
  deferredTrigger = null;
  await runtime.activate(
    {
      activate(ctx) {
        ctx.ui.mountSettingsSlot("account", (async (el: HTMLElement) => {
          el.textContent = "restored-ok";
        }) as unknown as (el: HTMLElement) => void);
      },
    },
    {
      id: "acme.deferred-hang",
      version: "1.9.0",
      revision: 16,
      granted: ["ui:settings-slot"],
      token: "tok-deferred-ok-16",
    },
  );
  assert.ok(deferredTrigger);
  (deferredTrigger as (el: HTMLElement) => void)(doc.createElement("div") as unknown as HTMLElement);
  await new Promise(resolve => setTimeout(resolve, 20));
  const restoredReady = requests.filter(r => r.path === "/plugin-runtime/report.ready" && r.body.params.revision === 16);
  assert.equal(restoredReady.length, 1, "restored revision must report ready exactly once");
  assert.equal(restoredReady[0]!.body.token, "tok-deferred-ok-16");
  assert.equal(restoredReady[0]!.body.params.surface, "host");

  runtime.dispose();
});

test("Stage 3 Medium #8: explicit null host resolver for provider-form and composer-toolbar forbids generic DOM fallback", async () => {
  const doc = new FakeDocument();
  const pf = doc.createElement("form");
  pf.className = "pf";
  const composer = doc.createElement("div");
  composer.className = "composer";
  const toolbar = doc.createElement("div");
  toolbar.className = "composer-toolbar";
  composer.append(toolbar);
  doc.body.append(pf, composer);

  // 1) Host explicitly provides resolvers returning null (e.g. contract disabled): runtime must NEVER fall back to generic DOM probing.
  let disabledRenderCount = 0;
  const blockedRuntime = createPluginRuntime({
    document: doc as unknown as Document,
    slots: {
      "provider-form": () => null,
      "composer-toolbar": () => null,
    },
    request: async () => ({}),
  });
  await blockedRuntime.activate(
    {
      activate(ctx) {
        ctx.ui.mount("provider-form", el => {
          disabledRenderCount += 1;
          el.textContent = "should-not-mount-pf";
        });
        ctx.ui.mount("composer-toolbar", el => {
          disabledRenderCount += 1;
          el.textContent = "should-not-mount-ct";
        });
      },
    },
    {
      id: "acme.contract-guarded",
      version: "1.0.0",
      revision: 1,
      granted: ["ui:provider-form", "ui:composer-toolbar"],
      token: "tok-guarded",
    },
  );
  blockedRuntime.syncSlots();
  assert.equal(disabledRenderCount, 0, "explicit null host resolvers must prevent generic DOM fallback mounting");
  assert.equal(pf.querySelectorAll(".ekdp-slot-provider-form").length, 0);
  assert.equal(toolbar.querySelectorAll(".ekdp-slot-composer-toolbar").length, 0);
  blockedRuntime.dispose();

  // 2) Without host resolvers (undefined), generic DOM probing remains available as fallback.
  let fallbackRenderCount = 0;
  const fallbackRuntime = createPluginRuntime({
    document: doc as unknown as Document,
    slots: {},
    request: async () => ({}),
  });
  await fallbackRuntime.activate(
    {
      activate(ctx) {
        ctx.ui.mount("provider-form", el => {
          fallbackRenderCount += 1;
          el.textContent = "fallback-pf";
        });
        ctx.ui.mount("composer-toolbar", el => {
          fallbackRenderCount += 1;
          el.textContent = "fallback-ct";
        });
      },
    },
    {
      id: "acme.fallback-ok",
      version: "1.0.0",
      revision: 1,
      granted: ["ui:provider-form", "ui:composer-toolbar"],
      token: "tok-fallback",
    },
  );
  assert.equal(fallbackRenderCount, 2, "unconfigured slot resolvers may still use generic DOM fallback");
  assert.equal(pf.querySelectorAll(".ekdp-slot-provider-form").length, 1);
  assert.equal(toolbar.querySelectorAll(".ekdp-slot-composer-toolbar").length, 1);
  fallbackRuntime.dispose();
});

test("Stage 3 Low #1: PluginSettings exposes offline official bootstrap catalog metadata without bypassing signature verification", () => {
  const settingsSource = readFileSync("src/components/PluginSettings.tsx", "utf8");
  const offlineBootstrapIds = [
    "kimicode-plus.accounts",
    "kimicode-plus.agent-config",
    "kimicode-plus.cache-guard",
    "kimicode-plus.kct",
    "kimicode-plus.model-config",
    "kimicode-plus.monitor",
    "kimicode-plus.planner",
    "kimicode-plus.scheduler",
  ];
  const offlineItems: Record<string, import("../src/api.js").PluginUpdateItem> = {};
  for (const id of offlineBootstrapIds) {
    offlineItems[id] = {
      pluginId: id,
      name: id.replace("kimicode-plus.", ""),
      currentVersion: "",
      latestVersion: "1.0.0",
      updateAvailable: false,
      needsConsent: false,
      description: `Offline bootstrap description for ${id}`,
      capabilities: ["ui:settings", "ui:settings-slot"],
      installed: false,
      installAvailable: false,
      canApply: false,
      cannotApplyReason: "官方插件按需安装需要先联网检查签名目录；请点击检查更新后一键安装",
      hostCompatible: true,
    };
  }

  const coldStartList = collectOfficialCatalogItems(offlineItems, []);
  assert.equal(coldStartList.length, 8, "all 8 offline official plugins including planner must be visible in KimiCode+ catalog");
  assert.equal(
    coldStartList.some(item => item.pluginId === "kimicode-plus.planner"),
    true,
    "planner is integrated directly into the KimiCode+ catalog instead of filtered out",
  );
  // Active installed plugin is excluded; UNINSTALLED plugin remains visible.
  const partialList = collectOfficialCatalogItems(offlineItems, [
    { id: "kimicode-plus.accounts", state: "ENABLED" },
    { id: "kimicode-plus.kct", state: "UNINSTALLED" },
  ]);
  assert.equal(partialList.some(item => item.pluginId === "kimicode-plus.accounts"), false);
  assert.equal(partialList.some(item => item.pluginId === "kimicode-plus.kct"), true);

  const offlineDesc = describeOfficialCatalogItem(offlineItems["kimicode-plus.accounts"]!, "idle");
  assert.equal(offlineDesc.canOnlineInstall, false);
  assert.equal(offlineDesc.needsManifestRefresh, true);
  assert.equal(offlineDesc.blocked, false);
  assert.equal(offlineDesc.actionLabel, "安装");

  const verifiedDesc = describeOfficialCatalogItem(
    { ...offlineItems["kimicode-plus.accounts"]!, installAvailable: true, canApply: true, cannotApplyReason: "" },
    "ready",
  );
  assert.equal(verifiedDesc.canOnlineInstall, true);
  assert.equal(verifiedDesc.needsManifestRefresh, false);
  assert.equal(verifiedDesc.blocked, false);
  assert.equal(verifiedDesc.actionLabel, "安装");

  const blockedDesc = describeOfficialCatalogItem(
    { ...offlineItems["kimicode-plus.accounts"]!, installAvailable: false, canApply: false, cannotApplyReason: "安全模式下无法安装插件" },
    "ready",
  );
  assert.equal(blockedDesc.canOnlineInstall, false);
  assert.equal(blockedDesc.needsManifestRefresh, false);
  assert.equal(blockedDesc.blocked, true);
  assert.equal(blockedDesc.actionLabel, "暂不可安装");

  // Source guards: unverified offline items trigger silent signed-manifest check before calling installOfficial,
  // and legacy "先检查签名" / "待校验签名" jargon is removed.
  assert.equal(settingsSource.includes("先检查签名"), false);
  assert.equal(settingsSource.includes("待校验签名"), false);
  assert.ok(settingsSource.includes("if (!targetItem.installAvailable)"));
  assert.ok(settingsSource.includes("api.plugins.checkUpdates()"));
  assert.ok(settingsSource.includes("if (!targetItem.installAvailable || !targetItem.canApply)"));
});

test("Stage 3 re-review Medium #4: explicit null resolvers for floating, settings-slot, and account-menu forbid DOM fallback", async () => {
  const doc = new FakeDocument();
  const dialog = doc.createElement("div");
  dialog.className = "settings-dialog";
  dialog.setAttribute("role", "dialog");
  const tabList = doc.createElement("div");
  tabList.className = "settings-tab-list";
  const accountTab = doc.createElement("button");
  accountTab.setAttribute("role", "tab");
  accountTab.setAttribute("data-tab", "account");
  accountTab.setAttribute("aria-selected", "true");
  accountTab.textContent = "账户";
  tabList.append(accountTab);
  const region = doc.createElement("section");
  region.className = "settings-region";
  const body = doc.createElement("div");
  body.className = "body";
  const officialPanel = doc.createElement("div");
  officialPanel.className = "panel";
  body.append(officialPanel);
  region.append(body);
  dialog.append(tabList, region);
  const fallbackHost = doc.createElement("div");
  fallbackHost.setAttribute("data-ekd-settings-slot-fallback", "true");
  const userMenu = doc.createElement("div");
  userMenu.className = "user-menu";
  doc.body.append(dialog, fallbackHost, userMenu);

  // 1) Explicit null resolvers: no default floating layer, no settings DOM probing, no account-menu probing.
  let blockedRenders = 0;
  let overlayErrorCode = "";
  const blockedRuntime = createPluginRuntime({
    document: doc as unknown as Document,
    slots: {
      floating: () => null,
      "settings-slot": () => null,
      "account-menu": () => null,
    },
    request: async () => ({}),
  });
  await blockedRuntime.activate(
    {
      activate(ctx) {
        ctx.ui.mount("floating", el => {
          blockedRenders += 1;
          el.textContent = "floating-should-not-mount";
        });
        ctx.ui.mountSettingsSlot("account", el => {
          blockedRenders += 1;
          el.textContent = "settings-should-not-mount";
        });
        ctx.ui.mount("settings-slot", el => {
          blockedRenders += 1;
          el.textContent = "settings-lab-should-not-mount";
        }, { section: "lab" });
        ctx.ui.mount("account-menu", el => {
          blockedRenders += 1;
          el.textContent = "account-menu-should-not-mount";
        });
        try {
          ctx.ui.kit.createModal({
            title: "Blocked Modal",
            content: doc.createElement("div") as unknown as HTMLElement,
          });
        } catch (err) {
          overlayErrorCode = String((err as { code?: unknown })?.code ?? "");
        }
      },
    },
    {
      id: "acme.explicit-null-slots",
      version: "1.0.0",
      revision: 1,
      granted: ["ui:floating", "ui:settings-slot"],
      token: "tok-explicit-null",
    },
  );
  blockedRuntime.syncSlots();
  assert.equal(blockedRenders, 0, "explicit null resolvers must prevent all fallback DOM mounts");
  assert.equal(overlayErrorCode, "PLUGIN_FLOATING_UNAVAILABLE");
  assert.equal(doc.querySelector("#ekdp-floating-layer"), null, "slots.floating: () => null must not create #ekdp-floating-layer");
  assert.equal(officialPanel.querySelectorAll(".ekdp-slot-settings-slot").length, 0);
  assert.equal(fallbackHost.querySelectorAll(".ekdp-slot-settings-slot").length, 0);
  assert.equal(userMenu.querySelectorAll(".ekdp-slot-account-menu").length, 0);
  blockedRuntime.dispose();

  // 2) Omitted (undefined) resolvers still allow default fallback probing.
  let fallbackRenders = 0;
  const fallbackRuntime = createPluginRuntime({
    document: doc as unknown as Document,
    slots: {},
    request: async () => ({}),
  });
  await fallbackRuntime.activate(
    {
      activate(ctx) {
        ctx.ui.mount("floating", el => {
          fallbackRenders += 1;
          el.textContent = "floating-fallback";
        });
        ctx.ui.mountSettingsSlot("account", el => {
          fallbackRenders += 1;
          el.textContent = "settings-fallback";
        });
        ctx.ui.mount("account-menu", el => {
          fallbackRenders += 1;
          el.textContent = "account-menu-fallback";
        });
      },
    },
    {
      id: "acme.undefined-fallback-slots",
      version: "1.0.0",
      revision: 2,
      granted: ["ui:floating", "ui:settings-slot"],
      token: "tok-undefined-fallback",
    },
  );
  assert.equal(fallbackRenders, 3);
  assert.ok(doc.querySelector("#ekdp-floating-layer"), "undefined floating resolver may create default floating layer");
  assert.equal(officialPanel.querySelectorAll('[data-ekdp-settings-slot="account"]').length, 1);
  assert.equal(userMenu.querySelectorAll(".ekdp-slot-account-menu").length, 1);
  fallbackRuntime.dispose();
});

test("Stage 3 re-review Medium #6: unavailable deferred slots send report.ready while active-phase async hang triggers fatal rollback", async () => {
  // 1) Permanently disabled contracts & unopened settings dialog must not block report.ready.
  {
    const doc = new FakeDocument();
    const requests: Array<{ path: string; body: { token: string; params: Record<string, unknown> } }> = [];
    const runtime = createPluginRuntime({
      document: doc as unknown as Document,
      slots: {
        "composer-toolbar": () => null,
        "provider-form": () => null,
        "account-menu": () => null,
      },
      settingsSlotHost: {
        mount() {
          return { dispose: () => {} };
        },
      },
      async request(path, body) {
        requests.push({ path, body: body as { token: string; params: Record<string, unknown> } });
        return { value: { ok: true } };
      },
    });

    await runtime.activate(
      {
        activate(ctx) {
          ctx.ui.mountSettingsSlot("account", () => {});
          ctx.ui.mount("composer-toolbar", () => {});
          ctx.ui.mount("provider-form", () => {});
          ctx.ui.mount("account-menu", () => {});
        },
      },
      {
        id: "acme.lazy-slots-ready",
        version: "1.0.0",
        revision: 23,
        granted: ["ui:settings-slot", "ui:composer-toolbar", "ui:provider-form", "ui:floating"],
        token: "tok-lazy-ready",
      },
    );

    const readyCalls = requests.filter(r => r.path === "/plugin-runtime/report.ready");
    assert.equal(readyCalls.length, 1, "plugin with unavailable lazy slots must report ready immediately");
    assert.deepEqual(readyCalls[0]!.body, {
      token: "tok-lazy-ready",
      params: { revision: 23, surface: "host" },
    });

    // Non-positive or non-integer revision must never send a malformed report.ready.
    await runtime.activate(
      { activate() {} },
      { id: "acme.bad-rev-str", version: "1.0.0", revision: "1.0.0|ts|", granted: [], token: "tok-bad-1" },
    );
    await runtime.activate(
      { activate() {} },
      { id: "acme.bad-rev-zero", version: "1.0.0", revision: 0, granted: [], token: "tok-bad-2" },
    );
    await runtime.activate(
      { activate() {} },
      { id: "acme.bad-rev-float", version: "1.0.0", revision: 1.5, granted: [], token: "tok-bad-3" },
    );
    assert.equal(
      requests.filter(r => r.path === "/plugin-runtime/report.ready").length,
      1,
      "non-positive or non-integer revisions must not emit report.ready",
    );
    runtime.dispose();
  }

  // 2) Immediately available settings-slot during activate() with hanging async render times out with fatal=true and never sends report.ready.
  {
    const doc = new FakeDocument();
    const requests: Array<{ path: string; body: { token: string; params: Record<string, unknown> } }> = [];
    const syncReasons: string[] = [];
    let disposedCount = 0;

    const runtime = createPluginRuntime({
      document: doc as unknown as Document,
      slots: {},
      activationTimeoutMs: 45,
      settingsSlotHost: {
        mount(_pluginId, _section, render) {
          const el = doc.createElement("div");
          doc.body.append(el);
          render(el as unknown as HTMLElement);
          return {
            dispose() {
              disposedCount += 1;
              el.remove();
            },
          };
        },
      },
      onSyncRequired(reason) {
        if (reason) syncReasons.push(reason);
      },
      async request(path, body) {
        requests.push({ path, body: body as { token: string; params: Record<string, unknown> } });
        if (path === "/plugin-runtime/report.error") {
          return { value: { recorded: true, rolledBack: true } };
        }
        return { value: { ok: true } };
      },
    });

    await assert.rejects(
      runtime.activate(
        {
          activate(ctx) {
            ctx.ui.mountSettingsSlot("account", () => new Promise(() => {}) as unknown as void);
          },
        },
        {
          id: "acme.immediate-settings-hang",
          version: "2.0.0",
          revision: 24,
          granted: ["ui:settings-slot"],
          token: "tok-imm-settings",
        },
      ),
      (err: unknown) => (err as { code?: string })?.code === "PLUGIN_ACTIVATION_TIMEOUT",
    );

    const errorReports = requests.filter(r => r.path === "/plugin-runtime/report.error");
    assert.equal(errorReports.length, 1);
    assert.equal(errorReports[0]!.body.token, "tok-imm-settings");
    assert.equal(errorReports[0]!.body.params.fatal, true);
    assert.equal(errorReports[0]!.body.params.code, "PLUGIN_ACTIVATION_TIMEOUT");
    assert.equal(errorReports[0]!.body.params.revision, 24);
    assert.equal(requests.some(r => r.path === "/plugin-runtime/report.ready"), false);
    assert.ok(disposedCount >= 1);
    assert.deepEqual(syncReasons, ["rollback"]);
    runtime.dispose();
  }

  // 3) Immediately available dynamic slot during activate() with hanging async render times out with fatal=true and never sends report.ready.
  {
    const doc = new FakeDocument();
    const userMenu = doc.createElement("div");
    userMenu.className = "user-menu";
    doc.body.append(userMenu);
    const requests: Array<{ path: string; body: { token: string; params: Record<string, unknown> } }> = [];

    const runtime = createPluginRuntime({
      document: doc as unknown as Document,
      slots: {
        "account-menu": () => userMenu as unknown as SlotElement,
      },
      activationTimeoutMs: 45,
      async request(path, body) {
        requests.push({ path, body: body as { token: string; params: Record<string, unknown> } });
        return { value: { recorded: true } };
      },
    });

    await assert.rejects(
      runtime.activate(
        {
          activate(ctx) {
            ctx.ui.mount("account-menu", () => new Promise(() => {}) as unknown as void);
          },
        },
        {
          id: "acme.immediate-dynamic-hang",
          version: "2.0.0",
          revision: 25,
          granted: ["ui:floating"],
          token: "tok-imm-dyn",
        },
      ),
      (err: unknown) => (err as { code?: string })?.code === "PLUGIN_ACTIVATION_TIMEOUT",
    );

    const errorReports = requests.filter(r => r.path === "/plugin-runtime/report.error");
    assert.equal(errorReports.length, 1);
    assert.equal(errorReports[0]!.body.params.fatal, true);
    assert.equal(errorReports[0]!.body.params.revision, 25);
    assert.equal(requests.some(r => r.path === "/plugin-runtime/report.ready"), false);
    assert.equal(userMenu.querySelectorAll(".ekdp-slot-account-menu").length, 0);
    runtime.dispose();
  }
});

test("Stage 3 Medium #5 (Scenario A): closing and reopening an async slot isolates stale rejection, timeout, and late cleanup from the new mount", async () => {
  // 1) Settings-slot: mount #1 pending -> close slot -> reopen slot (mount #2 succeeds) -> wait past timeout & reject mount #1.
  {
    const doc = new FakeDocument();
    const requests: Array<{ path: string; body: { token: string; params: Record<string, unknown> } }> = [];
    const onErrors: unknown[] = [];
    const onFaults: Array<{ id: string; fatal: boolean }> = [];
    let mountHandler: ((el: HTMLElement) => CleanupLike) | null = null;
    type CleanupLike = void | (() => void) | { dispose(): void };
    let hostDisposedCount = 0;

    const runtime = createPluginRuntime({
      document: doc as unknown as Document,
      slots: {},
      activationTimeoutMs: 45,
      settingsSlotHost: {
        mount(_pluginId, _section, render) {
          mountHandler = el => render(el);
          return {
            dispose() {
              hostDisposedCount += 1;
            },
          };
        },
      },
      onError(_id, err) {
        onErrors.push(err);
      },
      onFault(id, _err, decision) {
        onFaults.push({ id, fatal: decision.fatal });
      },
      async request(path, body) {
        requests.push({ path, body: body as { token: string; params: Record<string, unknown> } });
        return { value: { ok: true } };
      },
    });

    let mountCount = 0;
    let rejectFirstMount!: (err: Error) => void;
    let resolveThirdMount!: (cleanup: () => void) => void;
    let lateCleanupCalls = 0;

    await runtime.activate(
      {
        activate(ctx) {
          ctx.ui.mountSettingsSlot("account", ((el: HTMLElement) => {
            mountCount += 1;
            if (mountCount === 1) {
              return new Promise<void>((_resolve, reject) => {
                rejectFirstMount = reject;
              });
            }
            if (mountCount === 2) {
              return Promise.resolve().then(() => {
                el.textContent = "settings-reopened-ok";
              });
            }
            return new Promise<() => void>(resolve => {
              resolveThirdMount = resolve;
            });
          }) as unknown as (el: HTMLElement) => void);
        },
      },
      {
        id: "acme.settings-reopen",
        version: "2.0.0",
        revision: 31,
        granted: ["ui:settings-slot"],
        token: "tok-settings-reopen",
      },
    );

    assert.ok(mountHandler);
    const el1 = doc.createElement("div");
    doc.body.append(el1);
    const unmount1 = (mountHandler as (el: HTMLElement) => CleanupLike)(el1 as unknown as HTMLElement);
    assert.equal(typeof unmount1, "function");

    // Close slot #1 before its async render settles, then reopen slot #2.
    (unmount1 as () => void)();
    el1.remove();

    const el2 = doc.createElement("div");
    doc.body.append(el2);
    const unmount2 = (mountHandler as (el: HTMLElement) => CleanupLike)(el2 as unknown as HTMLElement);
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(el2.textContent, "settings-reopened-ok");

    // Wait past activationTimeoutMs and reject the closed mount #1.
    await new Promise(resolve => setTimeout(resolve, 65));
    rejectFirstMount(new Error("stale closed settings-slot boom"));
    await new Promise(resolve => setTimeout(resolve, 20));

    assert.equal(requests.filter(r => r.path === "/plugin-runtime/report.error").length, 0);
    assert.equal(onErrors.length, 0);
    assert.equal(onFaults.length, 0);
    assert.equal(hostDisposedCount, 0, "stale rejection must never dispose outer settings-slot handle");
    assert.ok(runtime.get("acme.settings-reopen"), "plugin must stay active");
    assert.equal(el2.isConnected, true);
    assert.equal(el2.textContent, "settings-reopened-ok");

    // Also verify late resolution returning a cleanup on a closed mount runs cleanup immediately.
    (unmount2 as () => void)();
    el2.remove();
    const el3 = doc.createElement("div");
    doc.body.append(el3);
    const unmount3 = (mountHandler as (el: HTMLElement) => CleanupLike)(el3 as unknown as HTMLElement);
    (unmount3 as () => void)();
    el3.remove();
    resolveThirdMount(() => {
      lateCleanupCalls += 1;
    });
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(lateCleanupCalls, 1, "late cleanup resolved after slot close must run immediately once");

    runtime.dispose();
  }

  // 2) Dynamic slot (composer-toolbar): mount #1 pending -> close anchor -> reopen anchor (mount #2 succeeds) -> reject mount #1.
  {
    const doc = new FakeDocument();
    const requests: Array<{ path: string; body: { token: string; params: Record<string, unknown> } }> = [];
    const onFaults: Array<{ id: string; fatal: boolean }> = [];
    let currentAnchor: FakeElement | null = null;

    const runtime = createPluginRuntime({
      document: doc as unknown as Document,
      slots: {
        "composer-toolbar": () => currentAnchor as unknown as SlotElement | null,
      },
      activationTimeoutMs: 45,
      onFault(id, _err, decision) {
        onFaults.push({ id, fatal: decision.fatal });
      },
      async request(path, body) {
        requests.push({ path, body: body as { token: string; params: Record<string, unknown> } });
        return { value: { ok: true } };
      },
    });

    let mountCount = 0;
    let rejectFirstMount!: (err: Error) => void;

    await runtime.activate(
      {
        activate(ctx) {
          ctx.ui.mount("composer-toolbar", ((el: HTMLElement) => {
            mountCount += 1;
            if (mountCount === 1) {
              return new Promise<void>((_resolve, reject) => {
                rejectFirstMount = reject;
              });
            }
            return Promise.resolve().then(() => {
              el.textContent = "dynamic-reopened-ok";
            });
          }) as unknown as (el: HTMLElement) => void);
        },
      },
      {
        id: "acme.dynamic-reopen",
        version: "2.0.0",
        revision: 32,
        granted: ["ui:composer-toolbar"],
        token: "tok-dynamic-reopen",
      },
    );

    const anchor1 = doc.createElement("div");
    doc.body.append(anchor1);
    currentAnchor = anchor1;
    runtime.syncSlots("composer-toolbar");
    assert.equal(mountCount, 1);

    // Close dynamic slot before mount #1 settles.
    currentAnchor = null;
    anchor1.remove();
    runtime.syncSlots("composer-toolbar");

    // Reopen dynamic slot -> mount #2 succeeds.
    const anchor2 = doc.createElement("div");
    doc.body.append(anchor2);
    currentAnchor = anchor2;
    runtime.syncSlots("composer-toolbar");
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(mountCount, 2);
    const activeNodes = anchor2.querySelectorAll(".ekdp-slot-composer-toolbar");
    assert.equal(activeNodes.length, 1);
    assert.equal(activeNodes[0]!.textContent, "dynamic-reopened-ok");

    // Wait past activationTimeoutMs and reject stale mount #1.
    await new Promise(resolve => setTimeout(resolve, 65));
    rejectFirstMount(new Error("stale dynamic slot boom"));
    await new Promise(resolve => setTimeout(resolve, 20));

    assert.equal(requests.filter(r => r.path === "/plugin-runtime/report.error").length, 0);
    assert.equal(onFaults.length, 0);
    assert.ok(runtime.get("acme.dynamic-reopen"), "plugin must stay active");
    assert.equal(anchor2.querySelectorAll(".ekdp-slot-composer-toolbar").length, 1, "new mount DOM must remain intact");
    assert.equal(anchor2.querySelectorAll(".ekdp-slot-composer-toolbar")[0]!.textContent, "dynamic-reopened-ok");

    runtime.dispose();
  }
});

test("Stage 3 Medium #5 (Scenario B): late cleanup function or Disposable resolved after activate() timeout is invoked automatically once", async () => {
  const doc = new FakeDocument();
  const requests: Array<{ path: string; body: { token: string; params: Record<string, unknown> } }> = [];
  const runtime = createPluginRuntime({
    document: doc as unknown as Document,
    slots: {},
    activationTimeoutMs: 40,
    async request(path, body) {
      requests.push({ path, body: body as { token: string; params: Record<string, unknown> } });
      return { value: { recorded: true } };
    },
  });

  // 1) Plain cleanup function returned late after activation timeout.
  let resolveFnActivate!: (cleanup: () => void) => void;
  let fnCleanupCalls = 0;
  await assert.rejects(
    runtime.activate(
      {
        activate() {
          return new Promise<() => void>(resolve => {
            resolveFnActivate = resolve;
          });
        },
      },
      {
        id: "acme.late-activate-fn",
        version: "1.0.0",
        revision: 41,
        granted: [],
        token: "tok-late-fn",
      },
    ),
    (err: unknown) => (err as { code?: string })?.code === "PLUGIN_ACTIVATION_TIMEOUT",
  );
  assert.equal(fnCleanupCalls, 0);
  resolveFnActivate(() => {
    fnCleanupCalls += 1;
  });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(fnCleanupCalls, 1, "late cleanup function from timed-out activate() must run exactly once");

  // 2) Disposable object returned late after activation timeout.
  let resolveDispActivate!: (cleanup: { dispose(): void }) => void;
  let dispCleanupCalls = 0;
  await assert.rejects(
    runtime.activate(
      {
        activate() {
          return new Promise<{ dispose(): void }>(resolve => {
            resolveDispActivate = resolve;
          });
        },
      },
      {
        id: "acme.late-activate-disposable",
        version: "1.0.0",
        revision: 42,
        granted: [],
        token: "tok-late-disp",
      },
    ),
    (err: unknown) => (err as { code?: string })?.code === "PLUGIN_ACTIVATION_TIMEOUT",
  );
  assert.equal(dispCleanupCalls, 0);
  resolveDispActivate({
    dispose() {
      dispCleanupCalls += 1;
    },
  });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(dispCleanupCalls, 1, "late Disposable from timed-out activate() must be disposed exactly once");

  // 3) Late rejection after activation timeout must not cause unhandled rejection or duplicate error reports.
  let rejectLateActivate!: (err: Error) => void;
  await assert.rejects(
    runtime.activate(
      {
        activate() {
          return new Promise<void>((_resolve, reject) => {
            rejectLateActivate = reject;
          });
        },
      },
      {
        id: "acme.late-activate-reject",
        version: "1.0.0",
        revision: 43,
        granted: [],
        token: "tok-late-reject",
      },
    ),
    (err: unknown) => (err as { code?: string })?.code === "PLUGIN_ACTIVATION_TIMEOUT",
  );
  const errorCountBeforeLateReject = requests.filter(r => r.path === "/plugin-runtime/report.error").length;
  rejectLateActivate(new Error("late rejection after timeout"));
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(
    requests.filter(r => r.path === "/plugin-runtime/report.error").length,
    errorCountBeforeLateReject,
    "late rejection after timeout must not emit duplicate report.error",
  );

  runtime.dispose();
});

test("Stage 3 Medium #5: closing a pending mount during activation unblocks activation, keeps the reopened mount intact, and handles late cleanup or rejection", async () => {
  // 1) composer-toolbar: pending mount #1 during activate() -> close after activate enters wait -> reopen mount #2 -> late resolve returns cleanup function.
  {
    const doc = new FakeDocument();
    const requests: Array<{ path: string; body: { token: string; params: Record<string, unknown> } }> = [];
    const onErrors: unknown[] = [];
    const onFaults: Array<{ id: string; fatal: boolean }> = [];
    const anchor1 = doc.createElement("div");
    doc.body.append(anchor1);
    let currentAnchor: FakeElement | null = anchor1;

    const runtime = createPluginRuntime({
      document: doc as unknown as Document,
      slots: {
        "composer-toolbar": () => currentAnchor as unknown as SlotElement | null,
      },
      activationTimeoutMs: 50,
      onError(_id, err) {
        onErrors.push(err);
      },
      onFault(id, _err, decision) {
        onFaults.push({ id, fatal: decision.fatal });
      },
      async request(path, body) {
        requests.push({ path, body: body as { token: string; params: Record<string, unknown> } });
        return { value: { ok: true } };
      },
    });

    let mountCount = 0;
    let resolveFirstMount!: (cleanup: () => void) => void;
    let lateCleanupCalls = 0;
    let secondCleanupCalls = 0;
    let activateSettled = false;

    const activatePromise = runtime.activate(
      {
        activate(ctx) {
          ctx.ui.mount("composer-toolbar", ((el: HTMLElement) => {
            mountCount += 1;
            if (mountCount === 1) {
              return new Promise<() => void>(resolve => {
                resolveFirstMount = resolve;
              });
            }
            return Promise.resolve().then(() => {
              el.textContent = "activation-reopened-ok";
              return () => {
                secondCleanupCalls += 1;
              };
            });
          }) as unknown as (el: HTMLElement) => void);
        },
      },
      {
        id: "acme.activation-reopen-resolve",
        version: "2.0.0",
        revision: 51,
        granted: ["ui:composer-toolbar"],
        token: "tok-activation-reopen-resolve",
      },
    ).finally(() => {
      activateSettled = true;
    });

    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(mountCount, 1);
    assert.equal(activateSettled, false, "activation should be waiting on the initial pending mount");

    currentAnchor = null;
    anchor1.remove();
    runtime.syncSlots("composer-toolbar");

    const anchor2 = doc.createElement("div");
    doc.body.append(anchor2);
    currentAnchor = anchor2;
    runtime.syncSlots("composer-toolbar");

    const activePlugin = await activatePromise;
    assert.ok(activePlugin);
    assert.equal(mountCount, 2);
    assert.equal(anchor2.querySelectorAll(".ekdp-slot-composer-toolbar").length, 1);
    assert.equal(anchor2.querySelectorAll(".ekdp-slot-composer-toolbar")[0]!.textContent, "activation-reopened-ok");

    await new Promise(resolve => setTimeout(resolve, 75));
    assert.equal(requests.filter(r => r.path === "/plugin-runtime/report.error").length, 0);
    assert.equal(requests.filter(r => r.path === "/plugin-runtime/report.ready").length, 1);
    assert.equal(onErrors.length, 0);
    assert.equal(onFaults.length, 0);
    assert.ok(runtime.get("acme.activation-reopen-resolve"), "plugin must stay active past activationTimeoutMs");
    assert.equal(secondCleanupCalls, 0, "new mount must not be torn down");
    assert.equal(anchor2.querySelectorAll(".ekdp-slot-composer-toolbar").length, 1);
    assert.equal(anchor2.querySelectorAll(".ekdp-slot-composer-toolbar")[0]!.textContent, "activation-reopened-ok");

    resolveFirstMount(() => {
      lateCleanupCalls += 1;
    });
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(lateCleanupCalls, 1, "late cleanup from abandoned activation mount must run once");
    assert.equal(secondCleanupCalls, 0);
    assert.equal(requests.filter(r => r.path === "/plugin-runtime/report.error").length, 0);
    assert.equal(onErrors.length, 0);
    assert.equal(onFaults.length, 0);
    assert.equal(anchor2.querySelectorAll(".ekdp-slot-composer-toolbar").length, 1);

    runtime.dispose();
    assert.equal(secondCleanupCalls, 1);
  }

  // 2) composer-toolbar: late rejection of the abandoned activation mount must not trigger unhandledRejection, fatal error, or teardown.
  {
    const doc = new FakeDocument();
    const requests: Array<{ path: string; body: { token: string; params: Record<string, unknown> } }> = [];
    const onErrors: unknown[] = [];
    const onFaults: Array<{ id: string; fatal: boolean }> = [];
    const unhandledRejections: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandledRejections.push(reason);
    };
    process.on("unhandledRejection", onUnhandled);
    try {
      const anchor1 = doc.createElement("div");
      doc.body.append(anchor1);
      let currentAnchor: FakeElement | null = anchor1;

      const runtime = createPluginRuntime({
        document: doc as unknown as Document,
        slots: {
          "composer-toolbar": () => currentAnchor as unknown as SlotElement | null,
        },
        activationTimeoutMs: 50,
        onError(_id, err) {
          onErrors.push(err);
        },
        onFault(id, _err, decision) {
          onFaults.push({ id, fatal: decision.fatal });
        },
        async request(path, body) {
          requests.push({ path, body: body as { token: string; params: Record<string, unknown> } });
          return { value: { ok: true } };
        },
      });

      let mountCount = 0;
      let rejectFirstMount!: (err: Error) => void;
      let secondCleanupCalls = 0;
      let activateSettled = false;

      const activatePromise = runtime.activate(
        {
          activate(ctx) {
            ctx.ui.mount("composer-toolbar", ((el: HTMLElement) => {
              mountCount += 1;
              if (mountCount === 1) {
                return new Promise<void>((_resolve, reject) => {
                  rejectFirstMount = reject;
                });
              }
              return Promise.resolve().then(() => {
                el.textContent = "activation-reopened-reject-ok";
                return () => {
                  secondCleanupCalls += 1;
                };
              });
            }) as unknown as (el: HTMLElement) => void);
          },
        },
        {
          id: "acme.activation-reopen-reject",
          version: "2.0.0",
          revision: 52,
          granted: ["ui:composer-toolbar"],
          token: "tok-activation-reopen-reject",
        },
      ).finally(() => {
        activateSettled = true;
      });

      await new Promise(resolve => setTimeout(resolve, 10));
      assert.equal(mountCount, 1);
      assert.equal(activateSettled, false);

      currentAnchor = null;
      anchor1.remove();
      runtime.syncSlots("composer-toolbar");

      await activatePromise;

      const anchor2 = doc.createElement("div");
      doc.body.append(anchor2);
      currentAnchor = anchor2;
      runtime.syncSlots("composer-toolbar");
      await new Promise(resolve => setTimeout(resolve, 15));

      assert.equal(mountCount, 2);
      assert.equal(anchor2.querySelectorAll(".ekdp-slot-composer-toolbar").length, 1);
      assert.equal(anchor2.querySelectorAll(".ekdp-slot-composer-toolbar")[0]!.textContent, "activation-reopened-reject-ok");

      await new Promise(resolve => setTimeout(resolve, 75));
      rejectFirstMount(new Error("abandoned activation mount boom"));
      await new Promise(resolve => setTimeout(resolve, 25));

      assert.equal(unhandledRejections.length, 0, "late rejection must be absorbed without unhandledRejection");
      assert.equal(requests.filter(r => r.path === "/plugin-runtime/report.error").length, 0);
      assert.equal(requests.filter(r => r.path === "/plugin-runtime/report.ready").length, 1);
      assert.equal(onErrors.length, 0);
      assert.equal(onFaults.length, 0);
      assert.ok(runtime.get("acme.activation-reopen-reject"));
      assert.equal(secondCleanupCalls, 0);
      assert.equal(anchor2.querySelectorAll(".ekdp-slot-composer-toolbar").length, 1);
      assert.equal(anchor2.querySelectorAll(".ekdp-slot-composer-toolbar")[0]!.textContent, "activation-reopened-reject-ok");

      runtime.dispose();
      assert.equal(secondCleanupCalls, 1);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  }

  // 3) settings-slot: closing a pending mount during activation also unblocks activation and disposes a late Disposable cleanup once.
  {
    const doc = new FakeDocument();
    const requests: Array<{ path: string; body: { token: string; params: Record<string, unknown> } }> = [];
    const onFaults: Array<{ id: string; fatal: boolean }> = [];
    type CleanupLike = void | (() => void) | { dispose(): void };
    let mountHandler: ((el: HTMLElement) => CleanupLike) | null = null;
    let firstUnmount: (() => void) | null = null;
    let el1: FakeElement | null = null;

    const runtime = createPluginRuntime({
      document: doc as unknown as Document,
      slots: {},
      activationTimeoutMs: 50,
      settingsSlotHost: {
        mount(_pluginId, _section, render) {
          mountHandler = el => render(el);
          el1 = doc.createElement("div");
          doc.body.append(el1);
          const cleanup = render(el1 as unknown as HTMLElement);
          firstUnmount = typeof cleanup === "function" ? cleanup : null;
          return { dispose: () => {} };
        },
      },
      onFault(id, _err, decision) {
        onFaults.push({ id, fatal: decision.fatal });
      },
      async request(path, body) {
        requests.push({ path, body: body as { token: string; params: Record<string, unknown> } });
        return { value: { ok: true } };
      },
    });

    let mountCount = 0;
    let resolveFirstMount!: (cleanup: { dispose(): void }) => void;
    let lateDisposeCalls = 0;
    let activateSettled = false;

    const activatePromise = runtime.activate(
      {
        activate(ctx) {
          ctx.ui.mountSettingsSlot("account", ((el: HTMLElement) => {
            mountCount += 1;
            if (mountCount === 1) {
              return new Promise<{ dispose(): void }>(resolve => {
                resolveFirstMount = resolve;
              });
            }
            return Promise.resolve().then(() => {
              el.textContent = "settings-activation-reopened-ok";
            });
          }) as unknown as (el: HTMLElement) => void);
        },
      },
      {
        id: "acme.activation-settings-reopen",
        version: "2.0.0",
        revision: 53,
        granted: ["ui:settings-slot"],
        token: "tok-activation-settings-reopen",
      },
    ).finally(() => {
      activateSettled = true;
    });

    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(mountCount, 1);
    assert.equal(activateSettled, false);
    assert.ok(firstUnmount);
    assert.ok(mountHandler);

    (firstUnmount as () => void)();
    el1!.remove();

    const el2 = doc.createElement("div");
    doc.body.append(el2);
    (mountHandler as (el: HTMLElement) => CleanupLike)(el2 as unknown as HTMLElement);

    await activatePromise;
    await new Promise(resolve => setTimeout(resolve, 75));

    assert.equal(requests.filter(r => r.path === "/plugin-runtime/report.error").length, 0);
    assert.equal(requests.filter(r => r.path === "/plugin-runtime/report.ready").length, 1);
    assert.equal(onFaults.length, 0);
    assert.ok(runtime.get("acme.activation-settings-reopen"));
    assert.equal(el2.textContent, "settings-activation-reopened-ok");

    resolveFirstMount({
      dispose() {
        lateDisposeCalls += 1;
      },
    });
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(lateDisposeCalls, 1, "late Disposable from abandoned settings-slot mount must dispose once");
    assert.equal(el2.textContent, "settings-activation-reopened-ok");

    runtime.dispose();
  }
});

test("Windows CDP compat mode refuses to mount sandbox plugins and surfaces PLATFORM_UNSUPPORTED", async () => {
  let assetFetches = 0;
  const cdpHarness = await createRendererHarness({
    transport: "windows-cdp-loopback",
    onBridgeRequest(action, payload) {
      if (action === "features.list" || action === "features.get") return { multiSession: false };
      if (action === "core.fetch") {
        const path = String(payload.path ?? "");
        if (path.endsWith("/plugins")) {
          return {
            status: 200,
            bodyBase64: Buffer.from(JSON.stringify({
              items: [
                {
                  id: "thirdparty.sandbox-win",
                  version: "1.0.0",
                  revision: 1,
                  updatedAt: "2026-12-04T00:00:00Z",
                  enabled: true,
                  apiVersion: 2,
                  executionMode: "sandbox",
                  capabilities: ["ui:right-panel", "ui:settings"],
                  token: "tok-sandbox-win",
                  entry: { frame: "frame.js" },
                },
              ],
            })).toString("base64"),
          };
        }
        if (path.includes("/assets/")) {
          assetFetches += 1;
          return {
            status: 200,
            bodyBase64: Buffer.from(JSON.stringify({ source: "export function mount() {}" })).toString("base64"),
          };
        }
      }
      return {};
    },
    async loadPluginModule() {
      throw new Error("unexpected inline module load for blocked sandbox plugin");
    },
  });
  try {
    await cdpHarness.pluginsBridge().sync();
    assert.equal(assetFetches, 0, "Windows CDP compat mode must never fetch or mount sandbox plugin frame assets");
    const hostEl = cdpHarness.doc.createElement("div");
    cdpHarness.doc.body.append(hostEl);
    const bridge = cdpHarness.pluginsBridge() as unknown as {
      mountSettings: (id: string, el: HTMLElement) => Promise<() => void>;
    };
    await assert.rejects(
      () => bridge.mountSettings("thirdparty.sandbox-win", hostEl as unknown as HTMLElement),
      (err: unknown) => {
        const e = err as { code?: string; message?: string };
        return e?.code === "PLATFORM_UNSUPPORTED" && String(e?.message || "").includes("will-frame-navigate");
      },
      "mountSettings on blocked sandbox plugin must surface PLATFORM_UNSUPPORTED",
    );
  } finally {
    await cdpHarness.cleanup();
  }
});


test("ready retries a stale response and rolls back unconfirmed updates after exhaustion", async () => {
  for (const committed of [true, false]) {
    const routes: string[] = [];
    let signalCompletion!: () => void;
    const completion = new Promise<void>(resolve => { signalCompletion = resolve; });
    let readyAttempts = 0;
    let syncReason: string | undefined;
    let rollbackBody: unknown;
    const runtime = createPluginRuntime({
      slots: {},
      readyRetryDelaysMs: [0],
      request: async (path, body) => {
        routes.push(path);
        if (path === "/plugin-runtime/report.ready") {
          readyAttempts += 1;
          if (committed && readyAttempts === 2) {
            signalCompletion();
            return { value: { committed: true, stale: false } };
          }
          return { value: { committed: false, stale: true, recorded: false } };
        }
        rollbackBody = body;
        return { value: { rolledBack: true } };
      },
      onSyncRequired(reason) {
        syncReason = reason;
        signalCompletion();
      },
    });
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await runtime.activate({ activate() {} }, { id: "acme.stale-ready", revision: 77, token: "tok-stale-ready", version: "1.0.0", granted: [] });
      await Promise.race([completion, new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error("ready retry did not complete")), 1000);
      })]);
      assert.deepEqual(routes, ["/plugin-runtime/report.ready", "/plugin-runtime/report.ready", ...(committed ? [] : ["/plugin-runtime/report.error"])]);
      if (!committed) {
        const report = rollbackBody as { token: string; params: Record<string, unknown> };
        assert.equal(report.token, "tok-stale-ready");
        assert.equal(report.params.revision, 77);
        assert.equal(report.params.fatal, true);
        assert.equal(report.params.pendingUpdateOnly, true);
        assert.equal(syncReason, "rollback");
      }
    } finally {
      clearTimeout(timeout);
      runtime.dispose();
    }
  }
});

function w2CoreReply(value: unknown) {
  return { status: 200, bodyBase64: Buffer.from(JSON.stringify(value)).toString("base64") };
}

const W2_PLUGIN_ID = "fixture.w2";

function w2PluginList(capabilities: string[], host: { coreVersion?: string; coreFeatures?: string[] } = {}) {
  return w2CoreReply({
    ...host,
    items: [{
      id: W2_PLUGIN_ID,
      enabled: true,
      apiVersion: 2,
      version: "1.0.0",
      revision: 1,
      capabilities,
      token: "fixture-token",
      entry: { renderer: "renderer.js" },
    }],
  });
}

test("main renderer broadcasts effective theme changes and remounts settings slots at live official anchors", async () => {
  const broadcasts: unknown[] = [];
  const slotCleanups: string[] = [];
  const capabilities = ["ui:settings-slot"];
  const harness = await createRendererHarness({
    rendererSource: await buildRendererSource(),
    withContracts: true,
    setupDocument(doc) {
      doc.documentElement.dataset.colorScheme = "light";
      const dialog = doc.createElement("div");
      dialog.className = "settings-dialog";
      const tabs = doc.createElement("div");
      tabs.className = "settings-tab-list";
      for (const key of ["agent", "account"]) {
        const tab = doc.createElement("button");
        tab.className = "tab";
        tab.setAttribute("role", "tab");
        tab.setAttribute("data-tab", key);
        tab.setAttribute("aria-selected", String(key === "agent"));
        tabs.append(tab);
      }
      const region = doc.createElement("section");
      region.className = "settings-region";
      const body = doc.createElement("div");
      body.className = "body";
      const panel = doc.createElement("div");
      panel.className = "panel";
      addW2AgentAnchor(doc, panel);
      body.append(panel);
      region.append(body);
      dialog.append(tabs, region);
      const fallback = doc.createElement("div");
      fallback.setAttribute("data-ekd-settings-slot-fallback", "true");
      doc.body.append(dialog, fallback);
    },
    onBridgeRequest(action, payload) {
      if (action === "host.themeChanged") {
        broadcasts.push(payload);
        throw new Error("unsupported action on older main process");
      }
      if (action === "core.fetch") {
        const path = String(payload.path);
        if (path.endsWith("/plugins")) return w2PluginList(capabilities);
        if (path.includes("/assets/")) return w2CoreReply({ source: "fixture", version: "1.0.0", updatedAt: "", capabilities });
        return w2CoreReply({ value: { committed: true } });
      }
      return {};
    },
    async loadPluginModule() {
      return {
        activate(ctx: PluginContext) {
          ctx.ui.mountSettingsSlot("agent-permissions", () => () => { slotCleanups.push("agent"); });
          ctx.ui.mountSettingsSlot("account", () => () => { slotCleanups.push("account"); });
        },
      };
    },
  });

  const { doc } = harness;
  const root = doc.documentElement;
  const themeObserver = harness.observers.find(observer => observer.observed.some(item => item.target === root));
  const selector = '[data-ekdp-settings-slot="agent-permissions"]';
  const accountSelector = '[data-ekdp-settings-slot="account"]';
  const fallback = doc.querySelector("[data-ekd-settings-slot-fallback]")!;
  const panel = doc.querySelector(".panel")!;
  const accountTab = doc.querySelector('[data-tab="account"]')!;
  try {
    assert.ok(themeObserver);
    root.dataset.colorScheme = "dark";
    themeObserver.emit([{ type: "attributes", target: root, attributeName: "data-color-scheme" }]);
    themeObserver.emit([{ type: "attributes", target: root, attributeName: "class" }]);
    root.removeAttribute("data-color-scheme");
    root.classList.add("theme-light");
    themeObserver.emit([{ type: "attributes", target: root, attributeName: "class" }]);
    // Theme pushes now carry themeEpoch/themeSeq ordering stamps alongside the
    // effective theme; the stamps must advance monotonically per install.
    assert.deepEqual(broadcasts.map(item => {
      const { themeEpoch: _epoch, themeSeq: _seq, ...rest } = item as Record<string, unknown>;
      return rest;
    }), [{ theme: "dark" }, { theme: "light" }]);
    assert.deepEqual(broadcasts.map(item => (item as { themeSeq?: number }).themeSeq), [1, 2]);

    await harness.pluginsBridge().sync();
    await new Promise(resolve => setTimeout(resolve, 25));
    const firstAnchor = panel.querySelector(".sec")!;
    const firstMount = panel.querySelector(selector);
    assert.ok(firstMount);
    assert.equal(firstAnchor.nextElementSibling, firstMount);
    assert.equal(fallback.children.length, 0);

    const newAnchor = addW2AgentAnchor(doc, panel);
    firstAnchor.remove();
    accountTab.remove();
    const observer = harness.observers.find(item => item.observed.some(observation => observation.target === doc.body));
    assert.ok(observer);
    observer.emit([{ target: panel, addedNodes: [newAnchor], removedNodes: [firstAnchor, accountTab] }]);
    await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(firstMount.isConnected, false);
    assert.equal(newAnchor.nextElementSibling, panel.querySelector(selector));
    assert.deepEqual(slotCleanups, ["agent"]);
    assert.equal(fallback.querySelector(accountSelector)?.dataset.ekdpSlotFallback, "true");

    doc.querySelector(".settings-tab-list")!.append(accountTab);
    observer.emit([{ target: accountTab.parentElement!, addedNodes: [accountTab] }]);
    await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(fallback.querySelector(accountSelector), null);
    assert.deepEqual(slotCleanups, ["agent", "account"]);
  } finally {
    await harness.cleanup();
  }
  assert.equal(themeObserver?.disconnected, true);
});

function addW2AgentAnchor(doc: FakeDocument, panel: FakeElement) {
  const anchor = doc.createElement("section");
  anchor.className = "sec";
  const heading = doc.createElement("h3");
  heading.textContent = "Agent Defaults";
  anchor.append(heading);
  panel.append(anchor);
  return anchor;
}

test("plugin renderer applies theme before styling, updates existing subscribers, and exposes provider capabilities and resize results", async () => {
  const rendererSource = await buildRendererSource();
  const initialSchemes: string[] = [];
  const themeChanges: string[] = [];
  const hudRequests: unknown[] = [];
  const bounds = { x: 30, y: 60, width: 376, height: 40 };
  const capabilities = ["ui:hud"];
  let context: PluginContext | undefined;
  const oldObserver = Object.getOwnPropertyDescriptor(globalThis, "MutationObserver");
  Object.defineProperty(globalThis, "MutationObserver", { configurable: true, value: FakeObserver });
  try {
    const harness = await createRendererHarness({
      rendererSource,
      withContracts: true,
      surface: "plugin",
      nativeFeatures: ["fixture.native", "fixture.shared", "fixture.native"],
      onEnsureKitStyles(doc) { initialSchemes.push(doc.documentElement.dataset.colorScheme); },
      onBridgeRequest(action, payload) {
        assert.notEqual(action, "host.themeChanged", "plugin window must not broadcast to native host");
        if (action === "window.resizeHud") {
          hudRequests.push(payload);
          return hudRequests.length === 1 ? { height: 40, bounds } : undefined;
        }
        if (action === "core.fetch") {
          const path = String(payload.path);
          if (path.endsWith("/plugins")) return w2PluginList(capabilities, {
            coreVersion: "7.8.9",
            coreFeatures: ["fixture.core", "fixture.shared", "fixture.core"],
          });
          if (path.includes("/assets/")) return w2CoreReply({ source: "fixture", version: "1.0.0", updatedAt: "", capabilities });
          return w2CoreReply({ value: { committed: true } });
        }
        return {};
      },
      async loadPluginModule() {
        return {
          activate(ctx: PluginContext) {
            context = ctx;
            ctx.ui.onThemeChange?.(theme => themeChanges.push(theme.scheme));
          },
        };
      },
    });
    const root = harness.doc.documentElement;
    try {
      assert.deepEqual(initialSchemes, ["light"]);
      await harness.pluginsBridge().sync();
      const plugin = context;
      assert.ok(plugin);
      assert.deepEqual(plugin.host, { version: "7.8.9", features: ["fixture.core", "fixture.shared", "fixture.native"] });
      assert.deepEqual(await plugin.ui.resizeHud?.(39.7), { height: 40, bounds });
      assert.equal(await plugin.ui.resizeHud?.(80), undefined);
      assert.equal(await plugin.ui.resizeHud?.(NaN), undefined);
      assert.deepEqual(hudRequests, [{ height: 40 }, { height: 80 }]);

      harness.dispatch({ type: "ekd:theme-change", detail: { theme: "invalid" } });
      assert.equal(root.dataset.colorScheme, "light");
      for (const scheme of ["dark", "light"]) {
        harness.dispatch({ type: "ekd:theme-change", detail: { theme: scheme } });
        assert.equal(root.dataset.colorScheme, scheme);
        assert.equal(root.dataset.ekdpScheme, scheme);
        assert.equal(root.style.colorScheme, scheme);
        FakeObserver.live.find(observer => observer.observed.some(item => item.target === root))?.emit([
          { type: "attributes", target: root, attributeName: "data-color-scheme" },
        ]);
      }
      assert.deepEqual(themeChanges, ["dark", "light"]);
    } finally {
      await harness.cleanup();
    }
    harness.dispatch({ type: "ekd:theme-change", detail: { theme: "dark" } });
    assert.equal(root.dataset.colorScheme, "light");
  } finally {
    if (oldObserver) Object.defineProperty(globalThis, "MutationObserver", oldObserver);
    else Reflect.deleteProperty(globalThis, "MutationObserver");
  }
});


test("shared controls keep the same theme and switch geometry in the host and fallback", () => {
  const host = readFileSync("src/plugin-runtime/ui/kit.css", "utf8");
  const shared = readFileSync("src/plugin-runtime/ui/surface-css.ts", "utf8").split("`")[1]!.trim();
  assert.ok(host.includes(shared));
  for (const selector of [".ekdp-kit-switch", 'input.ekdp-p-switch[type="checkbox"]']) {
    const rule = shared.split(`${selector} {`)[1]?.split("}")[0] ?? "";
    assert.match(rule, /width:\s*32px;\s*height:\s*18px;/);
  }
  assert.match(shared, /input\.ekdp-p-switch:checked::after\s*\{\s*transform:translateX\(14px\)/);
  assert.match(shared, /input\.ekdp-p-switch:focus-visible/);
  assert.doesNotMatch(shared, /(?:^|\n)input\[type="checkbox"\]/);
});

test("both shared surface styles keep button labels and tab rows on one line", () => {
  const sheetPaths = ["src/plugin-runtime/ui/kit.css", "src/plugin-runtime/ui/surface-css.ts"];
  for (const path of sheetPaths) {
    const source = readFileSync(path, "utf8");
    const button = source.match(/\.ekdp-p-btn,\.ekdp-p-tab\s*\{([^}]*)\}/)?.[1];
    assert.match(button ?? "", /white-space\s*:\s*nowrap[;\s}]/, path);
    assert.match(button ?? "", /flex-shrink\s*:\s*0[;\s}]/, path);
    const tabs = source.match(/(?:^|\n)\.ekdp-p-tabs\s*\{([^}]*)\}/)?.[1];
    assert.match(tabs ?? "", /flex-wrap\s*:\s*nowrap[;\s}]/, path);
    assert.match(tabs ?? "", /overflow-x\s*:\s*auto\s*;?\s*$/, path);
    assert.doesNotMatch(source, /\.ekdp-p-tabs\s*\{[^}]*flex-wrap\s*:\s*wrap\b/, path);
  }
});


test("renderer retries unavailable startup reads and reattaches the selected panel without a second activation", async t => {
  const capabilities = ["ui:right-panel"];
  let assets = 0;
  let activations = 0;
  let faults = 0;
  let panel: ReturnType<NonNullable<PluginContext["rightPanel"]>["mount"]> | undefined;
  const harness = await createRendererHarness({
    rendererSource: await buildRendererSource(),
    withContracts: true,
    setupDocument(doc) {
      const shell = doc.createElement("div");
      shell.className = "pt-shell";
      const body = doc.createElement("div");
      body.className = "pt-body";
      shell.append(body);
      doc.body.append(shell);
    },
    onBridgeRequest(action, payload) {
      if (action !== "core.fetch") return {};
      const path = String(payload.path);
      if (path.endsWith("/plugins")) return w2PluginList(capabilities);
      if (path.includes("/assets/")) {
        if (++assets === 1) return { status: 503 };
        return w2CoreReply({ source: "fixture", version: "1.0.0", updatedAt: "", capabilities });
      }
      if (path.endsWith("report.error")) faults++;
      return w2CoreReply({ value: { committed: true } });
    },
    async loadPluginModule() {
      return { activate(ctx: PluginContext) {
        activations++;
        const stale = ctx.rightPanel!.mount({ title: "Previous", render() {} });
        panel = ctx.rightPanel!.mount({ title: "Fixture", render(el) { el.textContent = "persisted"; } });
        stale.open();
        assert.equal(panel.open_, false);
        panel.open();
        stale.close();
        assert.equal(panel.open_, true);
      } };
    },
  });
  t.after(harness.cleanup);
  const { doc } = harness;
  const shell = doc.querySelector(".pt-shell")!;
  const observer = harness.observers.find(item => item.observed.some(entry => entry.target === doc.body))!;
  const deadline = Date.now() + 2500;
  while (!panel && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(panel);
  assert.equal(assets, 2);
  assert.equal(faults, 0);
  panel.open();
  const first = doc.querySelector(".pt-body")!;
  const node = first.querySelector(".ekdp-panel-host")!;
  assert.equal(node.textContent, "persisted");
  first.remove();
  observer.emit([{ type: "childList", target: shell, removedNodes: [first] }]);
  await new Promise(resolve => setTimeout(resolve, 180));
  assert.equal(panel.open_, true);
  const second = doc.createElement("div");
  second.className = "pt-body";
  shell.append(second);
  observer.emit([{ type: "childList", target: shell, addedNodes: [second] }]);
  await new Promise(resolve => setTimeout(resolve, 180));
  assert.equal(second.querySelector(".ekdp-panel-host"), node);
  assert.equal(second.dataset.ekdpPanel, W2_PLUGIN_ID);
  panel.close();
  assert.equal(panel.open_, false);
  assert.equal(activations, 1);
});

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildCatalogGroups,
  collectOfficialCatalogItems,
  describeOfficialCatalogItem,
  OFFICIAL_EXTENSION_LIST,
  PLUGIN_CATEGORIES,
  pluginSettingsCache,
  resetPluginSettingsCache,
  resolveExtensionMeta,
} from "../src/lib/pluginCatalog.js";
import type { PluginRecord, PluginUpdateItem } from "../src/api.js";
import {
  classifyBodyMutations,
  createFocusSyncGate,
} from "../src/host/slot-engine.js";
import { createPluginRuntime } from "../src/plugin-runtime/runtime.js";

function makeUpdateItem(id: string, overrides: Partial<PluginUpdateItem> = {}): PluginUpdateItem {
  return {
    pluginId: id,
    name: id.replace(/^kimicode-plus\./, ""),
    currentVersion: "",
    latestVersion: "1.0.0",
    updateAvailable: false,
    needsConsent: false,
    description: `desc for ${id}`,
    installed: false,
    installAvailable: true,
    canApply: true,
    hostCompatible: true,
    ...overrides,
  };
}

function makePluginRecord(id: string, overrides: Partial<PluginRecord> = {}): PluginRecord {
  return {
    id,
    name: id.replace(/^kimicode-plus\./, ""),
    version: "1.0.0",
    description: `installed desc for ${id}`,
    source: "BUNDLED",
    official: true,
    enabled: true,
    state: "ENABLED",
    capabilities: [],
    activationEvents: [],
    hasSettings: false,
    ...overrides,
  };
}

test("restorable bundled plugins stay discoverable with a missing, stale or current update catalog", () => {
  const id = "kimicode-plus.context-images";
  const plugin = makePluginRecord(id, { state: "UNINSTALLED", enabled: false, restorable: true });
  const available = (plugin: PluginRecord, update?: PluginUpdateItem) => buildCatalogGroups({
    installedPlugins: [plugin], updateItems: update ? { [id]: update } : {},
    statusFilter: "available", categoryFilter: "appearance", query: "图片",
  }).sections.flatMap(section => section.items);
  for (const update of [undefined, makeUpdateItem(id, { installed: true }), makeUpdateItem(id)]) {
    const cards = available(plugin, update);
    assert.equal(cards.length, 1);
    assert.equal(cards[0].id, id);
    assert.equal(cards[0].kind, "available-plugin");
    assert.equal(cards[0].restorable, true);
    assert.equal(cards[0].update, update?.installed === false ? update : undefined);
  }
  assert.deepEqual(available({ ...plugin, restorable: false }), []);
  assert.deepEqual(available({ ...plugin, state: "DISABLED" }, makeUpdateItem(id)), []);
});

test("pluginCatalog: 22 entries grouped into 5 fixed scenario categories including context-images, planner and browser-ext", () => {
  assert.equal(PLUGIN_CATEGORIES.length, 5);
  assert.deepEqual(
    PLUGIN_CATEGORIES.map(c => c.key),
    ["core", "workflow", "automation", "diagnostics", "appearance"],
  );
  assert.equal(OFFICIAL_EXTENSION_LIST.length, 22);

  const officialPluginIds = OFFICIAL_EXTENSION_LIST
    .map(item => item.id);
  assert.equal(officialPluginIds.length, 22);
  assert.ok(officialPluginIds.includes("kimicode-plus.planner"), "planner must be included in 22 official plugins");
  assert.ok(officialPluginIds.includes("kimicode-plus.browser-ext"), "browser-ext must be included in 22 official plugins");
  assert.ok(officialPluginIds.includes("kimicode-plus.context-images"), "context-images must be included in 22 official plugins");

  const updateItems: Record<string, PluginUpdateItem> = {};
  for (const id of officialPluginIds) {
    updateItems[id] = makeUpdateItem(id);
  }

  const cold = buildCatalogGroups({
    installedPlugins: [],
    updateItems,
    statusFilter: "all",
    categoryFilter: "all",
  });
  assert.equal(cold.installedCount, 0);
  assert.equal(cold.availableCount, 22);
  assert.deepEqual(cold.sections.map(s => s.key), ["available"]);
  assert.equal(cold.sections[0]?.label, "未安装插件");
  assert.equal(cold.sections[0]?.count, 22);
  assert.deepEqual(
    cold.groups.map(g => g.key),
    ["core", "workflow", "automation", "diagnostics", "appearance"],
  );
  assert.equal(
    cold.groups.reduce((acc, g) => acc + g.items.length, 0),
    22,
  );
  const search = (query: string, statusFilter: "installed" | "all" = "all") => buildCatalogGroups({
    installedPlugins: [makePluginRecord("kimicode-plus.monitor")], updateItems,
    statusFilter, categoryFilter: "workflow", query,
  }).sections.flatMap(section => section.items.map(item => item.id));
  assert.deepEqual(search("  PLANNER  "), ["kimicode-plus.planner"]);
  assert.deepEqual(search("方案规划"), ["kimicode-plus.planner"]);
  assert.deepEqual(search("monitor"), []);
  assert.deepEqual(search("planner", "installed"), []);
  const workflowGroup = cold.groups.find(g => g.key === "workflow");
  assert.ok(workflowGroup);
  assert.ok(workflowGroup.items.some(item => item.id === "kimicode-plus.planner"));
  assert.deepEqual(search("会话并排"), []);

  const mixed = buildCatalogGroups({
    installedPlugins: [
      makePluginRecord("kimicode-plus.monitor"),
      makePluginRecord("kimicode-plus.kct", { state: "DISABLED", enabled: false }),
      makePluginRecord("kimicode-plus.planner", { state: "UNINSTALLED", enabled: false }),
      makePluginRecord("acme.custom-tool", { official: false, source: "LOCAL", name: "Custom Tool" }),
    ],
    updateItems: {
      ...updateItems,
      "kimicode-plus.monitor": makeUpdateItem("kimicode-plus.monitor", { installed: true, entryHint: "后端覆盖入口" }),
    },
    statusFilter: "all",
    categoryFilter: "all",
  });
  assert.equal(mixed.installedCount, 3);
  assert.equal(mixed.availableCount, 20);
  assert.deepEqual(mixed.sections.map(s => s.key), ["installed", "available"]);
  assert.equal(mixed.sections[0]?.label, "已安装插件");
  assert.equal(mixed.sections[0]?.count, 3);
  assert.equal(mixed.sections[1]?.label, "未安装插件");
  assert.equal(mixed.sections[1]?.count, 20);
  assert.deepEqual(
    new Set(mixed.sections[0]?.items.map(i => i.id)),
    new Set(["kimicode-plus.monitor", "kimicode-plus.kct", "acme.custom-tool"]),
  );
  assert.equal(
    mixed.sections[1]?.items.some(i => i.id === "kimicode-plus.monitor"),
    false,
    "installed plugins must not appear inside the uninstalled section",
  );
  assert.equal(mixed.groups[mixed.groups.length - 1]?.key, "other");
  assert.equal(mixed.groups[mixed.groups.length - 1]?.label, "本地扩展");
  const monitorCard = mixed.groups.find(g => g.key === "core")?.items.find(i => i.id === "kimicode-plus.monitor");
  assert.equal(monitorCard?.meta.entryHint, "后端覆盖入口", "backend entryHint overrides fallback");

  // Status filter: installed only
  const installedOnly = buildCatalogGroups({
    installedPlugins: [makePluginRecord("kimicode-plus.monitor")],
    updateItems,
    statusFilter: "installed",
    categoryFilter: "all",
  });
  assert.deepEqual(
    installedOnly.groups.flatMap(g => g.items.map(i => i.id)),
    ["kimicode-plus.monitor"],
  );
  assert.deepEqual(installedOnly.sections.map(s => s.key), ["installed"]);

  // Category filter: appearance only
  const appearanceOnly = buildCatalogGroups({
    installedPlugins: [],
    updateItems,
    statusFilter: "available",
    categoryFilter: "appearance",
  });
  assert.deepEqual(appearanceOnly.sections.map(s => s.key), ["available"]);
  assert.deepEqual(
    appearanceOnly.groups.map(g => g.key),
    ["appearance"],
  );
  assert.deepEqual(
    appearanceOnly.groups[0]?.items.map(i => i.id),
    ["kimicode-plus.tweaks", "kimicode-plus.pet", "kimicode-plus.context-images"],
  );
});

test("pluginCatalog: describeOfficialCatalogItem removes signature jargon and resolveExtensionMeta handles fallback", () => {
  const unverified = describeOfficialCatalogItem(
    makeUpdateItem("kimicode-plus.kct", { installAvailable: false, canApply: false }),
    "idle",
  );
  assert.equal(unverified.actionLabel, "安装");
  assert.equal(unverified.needsManifestRefresh, true);
  assert.equal(unverified.blocked, false);

  const blocked = describeOfficialCatalogItem(
    makeUpdateItem("kimicode-plus.kct", { installAvailable: false, canApply: false, cannotApplyReason: "版本过低" }),
    "ready",
  );
  assert.equal(blocked.actionLabel, "暂不可安装");
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.blockedReason, "版本过低");

  const meta = resolveExtensionMeta("kimicode-plus.kct", {
    entryHint: "  自定义思考块  ",
    description: "  来自清单的实时说明  ",
  });
  assert.equal(meta.displayName, "思考翻译");
  assert.equal(resolveExtensionMeta("kimicode-plus.tweaks", {
    name: "外观微调",
    description: "旧版安装记录",
  }).displayName, "外观与皮肤", "legacy installed names resolve to the current plugin name");
  assert.equal(meta.entryHint, "自定义思考块");
  assert.equal(meta.shortDescription, "来自清单的实时说明");

  const passMeta = resolveExtensionMeta("kimicode-plus.pass");
  assert.match(passMeta.shortDescription, /测试与构建仍需确认/);
  assert.doesNotMatch(passMeta.shortDescription, /跑测试不用一直点允许/);
  assert.match(resolveExtensionMeta("kimicode-plus.cockpit").shortDescription, /悬浮小窗/);
  assert.match(resolveExtensionMeta("kimicode-plus.guard").shortDescription, /工具连续失败.*任务无进展.*缓存命中下滑/);

  const cold = collectOfficialCatalogItems(
    { "kimicode-plus.planner": makeUpdateItem("kimicode-plus.planner") },
    [],
  );
  assert.equal(cold.length, 1);
  assert.equal(cold[0]?.pluginId, "kimicode-plus.planner");
});

test("pluginCatalog: module-level snapshot cache stores and resets state", () => {
  resetPluginSettingsCache();
  assert.equal(pluginSettingsCache.list, null);
  assert.equal(pluginSettingsCache.updates, null);
  pluginSettingsCache.list = { items: [], total: 0, safeMode: false };
  resetPluginSettingsCache();
  assert.equal(pluginSettingsCache.list, null);
});

test("classifyBodyMutations filters streaming chat mutations, triggers lightweight thinking path, and keeps host structure full", () => {
  interface FakeEl {
    nodeType: number;
    parentElement: FakeEl | null;
    matches(sel: string): boolean;
    closest(sel: string): FakeEl | null;
    querySelector(sel: string): FakeEl | null;
  }

  function makeEl(tags: string[], parent: FakeEl | null = null, children: FakeEl[] = []): FakeEl {
    const matchToken = (sel: string): boolean =>
      sel.split(",").map(s => s.trim()).some(part => tags.includes(part));
    const el: FakeEl = {
      nodeType: 1,
      parentElement: parent,
      matches: matchToken,
      closest(sel: string) {
        let cur: FakeEl | null = el;
        while (cur) {
          if (cur.matches(sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelector(sel: string) {
        for (const child of children) {
          if (child.matches(sel)) return child;
          const nested = child.querySelector(sel);
          if (nested) return nested;
        }
        return null;
      },
    };
    return el;
  }

  const chatArea = makeEl([".chat-messages"]);
  const plainSpan = makeEl(["span"], chatArea);
  const textNode = { nodeType: 3, parentElement: plainSpan } as unknown as Node;

  assert.equal(
    classifyBodyMutations([
      {
        type: "childList",
        target: plainSpan as unknown as Node,
        addedNodes: [textNode] as unknown as NodeList,
        removedNodes: [] as unknown as NodeList,
      },
    ]),
    "ignore",
    "plain streaming text inside chat message area must be ignored",
  );

  // Attribute-only class/style mutation is ignored
  assert.equal(
    classifyBodyMutations([
      { type: "attributes", attributeName: "class", target: plainSpan as unknown as Node },
      { type: "attributes", attributeName: "style", target: plainSpan as unknown as Node },
    ]),
    "ignore",
  );

  // Thinking block inside chat triggers lightweight thinking path
  const thinkNode = makeEl([".think"], chatArea);
  assert.equal(
    classifyBodyMutations([
      {
        type: "childList",
        target: chatArea as unknown as Node,
        addedNodes: [thinkNode as unknown as Node] as unknown as NodeList,
        removedNodes: [] as unknown as NodeList,
      },
    ]),
    "thinking",
    "inserted .think node must route to lightweight thinking check",
  );

  // Host structure (dialog) inside mutation escalates to full ensure
  const dialogNode = makeEl(["[role=\"dialog\"]"], chatArea);
  assert.equal(
    classifyBodyMutations([
      {
        type: "childList",
        target: chatArea as unknown as Node,
        addedNodes: [dialogNode as unknown as Node] as unknown as NodeList,
        removedNodes: [] as unknown as NodeList,
      },
    ]),
    "full",
    "host dialog structure must trigger full ensure",
  );

  // Mutation outside streaming chat area escalates to full ensure
  const sidebar = makeEl(["aside"]);
  assert.equal(
    classifyBodyMutations([
      {
        type: "childList",
        target: sidebar as unknown as Node,
        addedNodes: [] as unknown as NodeList,
        removedNodes: [] as unknown as NodeList,
      },
    ]),
    "full",
    "mutations outside chat message container must trigger full ensure",
  );
});

test("createFocusSyncGate enforces 15s deduplication cooldown", () => {
  let now = 1000;
  const gate = createFocusSyncGate(15000, () => now);
  assert.equal(gate.shouldSync(), true, "first sync is allowed");

  gate.markSynced();
  assert.equal(gate.shouldSync(), false, "immediate repeat sync is suppressed");

  now += 14999;
  assert.equal(gate.shouldSync(), false, "sync within 15s cooldown is still suppressed");

  now += 1;
  assert.equal(gate.shouldSync(), true, "sync after 15s cooldown is allowed again");
});

test("createPluginRuntime gates and forwards HUD window methods (setAlwaysOnTop, getAlwaysOnTop, resizeHud) on ui:hud", async () => {
  const bridgeCalls: Array<{ path: string; body: unknown }> = [];
  const hostCalls: Array<{ method: string; args: unknown[] }> = [];
  let pinnedState = false;

  const runtime = createPluginRuntime({
    slots: {},
    request: async (path, body) => {
      bridgeCalls.push({ path, body });
      return { ok: true };
    },
    host: { version: "fixture-core", features: ["fixture.hud", "fixture.hud"] },
    windowHost: {
      popout: async () => {},
      close: async () => {},
      openHud: async id => { hostCalls.push({ method: "openHud", args: [id] }); },
      closeHud: async id => { hostCalls.push({ method: "closeHud", args: [id] }); },
      setAlwaysOnTop: async pinned => {
        hostCalls.push({ method: "setAlwaysOnTop", args: [pinned] });
        pinnedState = pinned;
        return pinnedState;
      },
      getAlwaysOnTop: async () => {
        hostCalls.push({ method: "getAlwaysOnTop", args: [] });
        return pinnedState;
      },
      resizeHud: async height => {
        hostCalls.push({ method: "resizeHud", args: [height] });
        return { height: height - 1, bounds: { x: 2, y: 3, width: 376, height: height - 1 } };
      },
    },
  });

  await runtime.activate(
    {
      async activate(ctx) {
        assert.deepEqual(ctx.host, { version: "fixture-core", features: ["fixture.hud"] });
        assert.ok(Object.isFrozen(ctx.host) && Object.isFrozen(ctx.host?.features));
        assert.equal(typeof ctx.ui.setAlwaysOnTop, "function");
        assert.equal(typeof ctx.ui.getAlwaysOnTop, "function");
        assert.equal(typeof ctx.ui.resizeHud, "function");
        assert.equal(typeof ctx.window?.setAlwaysOnTop, "function");
        assert.equal(typeof ctx.window?.getAlwaysOnTop, "function");
        assert.equal(typeof ctx.window?.resizeHud, "function");

        assert.equal(await ctx.ui.setAlwaysOnTop!(true), true);
        assert.equal(await ctx.ui.getAlwaysOnTop!(), true);
        assert.deepEqual(await ctx.ui.resizeHud!(180), { height: 179, bounds: { x: 2, y: 3, width: 376, height: 179 } });

        assert.equal(await ctx.window!.setAlwaysOnTop!(false), false);
        assert.equal(await ctx.window!.getAlwaysOnTop!(), false);
        assert.deepEqual(await ctx.window!.resizeHud!(120), { height: 119, bounds: { x: 2, y: 3, width: 376, height: 119 } });
      },
    },
    {
      id: "kimicode-plus.cockpit",
      version: "1.0.0",
      granted: ["ui:hud"],
      token: "tok-hud",
    },
  );

  assert.equal(
    bridgeCalls.filter(c => c.path === "/plugin-runtime/ui.hud").length,
    6,
    "every HUD window operation must pass through ui.hud bridge guard",
  );
  assert.deepEqual(hostCalls, [
    { method: "setAlwaysOnTop", args: [true] },
    { method: "getAlwaysOnTop", args: [] },
    { method: "resizeHud", args: [180] },
    { method: "setAlwaysOnTop", args: [false] },
    { method: "getAlwaysOnTop", args: [] },
    { method: "resizeHud", args: [120] },
  ]);

  // Without ui:hud (even with ui:right-panel), HUD methods must not be exposed
  await runtime.activate(
    {
      async activate(ctx) {
        assert.equal(ctx.ui.setAlwaysOnTop, undefined);
        assert.equal(ctx.ui.getAlwaysOnTop, undefined);
        assert.equal(ctx.ui.resizeHud, undefined);
        assert.equal(ctx.window?.setAlwaysOnTop, undefined);
        assert.equal(ctx.window?.getAlwaysOnTop, undefined);
        assert.equal(ctx.window?.resizeHud, undefined);
      },
    },
    {
      id: "kimicode-plus.no-hud",
      version: "1.0.0",
      granted: ["ui:right-panel"],
      token: "tok-no-hud",
    },
  );

  runtime.dispose();
});

test("UX polish contracts: searchable single-column catalog, skeleton, 4-block modal, dark border fixes, anti-flash keepalive, z-index layers, and focusMainWindow", () => {
  const pluginSettings = readFileSync("src/components/PluginSettings.tsx", "utf8");
  const pluginCreds = readFileSync("src/components/PluginCredentials.tsx", "utf8");
  const pluginCss = readFileSync("src/styles/plugin-surfaces.css", "utf8");
  const componentsCss = readFileSync("src/styles/components.css", "utf8");
  const hostCss = readFileSync("src/styles/host.css", "utf8");
  const settingsSurface = readFileSync("src/components/SettingsSurface.tsx", "utf8");
  const nativeSettingsCss = readFileSync("src/styles/native-settings-surface.css", "utf8");
  const slotEngine = readFileSync("src/host/slot-engine.ts", "utf8");
  const hostIndex = readFileSync("src/host/index.ts", "utf8");
  const kitCss = readFileSync("src/plugin-runtime/ui/kit.css", "utf8");

  assert.match(pluginCss, /\.plugin-sections\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(pluginCss, /@container [^{]+\{\s*\.plugins-search \{ flex-basis: 100%/);
  assert.ok(pluginSettings.includes('aria-label="搜索增强插件"'));
  assert.ok(pluginSettings.includes('aria-label="按安装状态筛选"'));
  assert.ok(pluginSettings.includes('aria-label="按使用场景筛选"'));
  assert.ok(pluginSettings.includes('section.items.map(renderCatalogCard)'));
  assert.ok(pluginCss.includes("color-mix(in srgb, var(--ekds-muted"));
  assert.ok(pluginSettings.includes('data-ekd-plugin-skeleton="true"'));

  // Official install modal is centered 4-block modal without releaseNotes or checkboxes, stays on catalog page with toast
  assert.ok(pluginSettings.includes("data-ekd-official-install-modal"));
  assert.ok(pluginSettings.includes("data-ekd-plugin-toast"));
  assert.ok(pluginSettings.includes("打开设置"));
  assert.ok(pluginSettings.includes("data-ekd-uninstall-modal"));
  assert.ok(pluginSettings.includes("data-ekd-force-enable-modal"));
  assert.ok(!pluginSettings.includes("data-ekd-autoattach-prompt"));
  assert.ok(pluginSettings.includes("data-ekd-plugin-entry-guide"));
  assert.ok(pluginCss.includes(".plugin-disclosure-chevron"));
  assert.ok(pluginCss.includes("transform: rotate(180deg)"));

  // Legacy jargon cleaned across PluginSettings and PluginCredentials
  assert.equal(pluginCreds.includes("私有存储"), false);
  assert.equal(pluginSettings.includes("预装"), false);
  assert.equal(pluginSettings.includes("内置副本"), false);

  // Dark-mode hardcoded light borders replaced with theme variables
  assert.equal(componentsCss.includes("#a9b7c8"), false);
  assert.equal(hostCss.includes("#b9dcc9"), false);

  // SettingsSurface simplification: Toggle + collapsed advanced details
  assert.ok(settingsSurface.includes("data-ekd-advanced-diagnostics"));
  assert.ok(settingsSurface.includes("高级与排查"));
  assert.ok(settingsSurface.includes("<Toggle"));
  assert.equal(settingsSurface.includes("预装"), false);

  // Anti-flash keepalive: switching official plugin subtabs toggles visibility instead of unmounting shadow DOM
  assert.ok(slotEngine.includes("existingPlugins.hostEl.hidden = true"));
  assert.ok(slotEngine.includes("entry.hostEl.hidden = false"));
  assert.ok(slotEngine.includes("desired.add('plugins')"));

  // Three-layer z-index规范 and removal of 2147483000
  assert.ok(kitCss.includes("--ekdp-z-banner: 9100"));
  assert.ok(kitCss.includes("--ekdp-z-widget: 9300"));
  assert.ok(kitCss.includes("--ekdp-z-modal: 9500"));
  assert.equal(slotEngine.includes("2147483000"), false);
  assert.equal(nativeSettingsCss.includes("2147483000"), false);

  // Scheduler notification requests host main window focus
  assert.ok(hostIndex.includes("host.focusMainWindow"));
});

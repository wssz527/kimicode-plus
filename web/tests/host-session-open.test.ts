import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createSlotEngine } from "../src/host/slot-engine.js";
import { createPluginRuntime } from "../src/plugin-runtime/runtime.js";
import { mountMainAreaSurface } from "../src/plugin-runtime/entries.js";
import { createBridgeTransport } from "../src/host/bridge-client.js";
import { findChatHeaderTail, findSettingsDialogParts, hasActiveSettingsSubpage } from "../src/plugin-runtime/contracts.js";
import { FakeDocument, FakeElement } from "./helpers/fake-dom.js";

class DatasetElement extends FakeElement {
  clicked = 0;
  onClick?: () => void;

  click(): void {
    this.clicked += 1;
    this.onClick?.();
    super.click();
  }

  getBoundingClientRect() { return { right: 700, top: 10, bottom: 40 }; }
}

class HostDocument extends FakeDocument {
  override createElement(tag: string): FakeElement {
    const el = new DatasetElement(tag);
    el.ownerDocument = this;
    return el;
  }
}

function makeHostFixture({
  surface = "host",
  hud = false,
  watchedSession = "",
  sourceSessionId = "",
  activeSessionId = "s-1",
  sidebarTag = "aside" as "aside" | "div",
  includeChatMain = true,
  includeChat = true,
  chatParentHidden = false,
  chatParentDisplayNone = false,
  settingsDialogKind = "none" as "none" | "class" | "role-region" | "role-tablist" | "native-dialog",
  sidebarRowId = null as string | null,
  decoyPlacement = "none" as "none" | "leading-nav" | "content-before-side" | "content-only-virtual",
  decoyId = "s-2",
  mountPluginMain = "none" as "none" | "page" | "split",
  storeThrowsOnRead = false,
  storeSetThrows = false,
  acceptStoreWrite = true,
  afterSelection = () => {},
} = {}) {
  const doc = new HostDocument();
  const rowClicks: string[] = [];
  const storeSets: string[] = [];

  let currentId = activeSessionId;
  const store: Record<string, unknown> = {
    setActiveSessionId(id: string) {
      if (storeSetThrows) throw new Error("store failure");
      storeSets.push(id);
      if (acceptStoreWrite) {
        currentId = id;
        afterSelection();
      }
    },
  };
  Object.defineProperty(store, "activeSessionId", {
    enumerable: true,
    get() {
      if (storeThrowsOnRead) throw new Error("activeSessionId getter failed");
      return currentId;
    },
    set(v: string) {
      currentId = v;
    },
  });

  const appEl = doc.createElement("div");
  appEl.id = "app";
  (appEl as unknown as Record<string, unknown>).__vue_app__ = {
    config: { globalProperties: { $pinia: { _s: new Map([["kimi.sessions", store]]) } } },
  };
  doc.body.append(appEl);

  let decoyBtn: DatasetElement | null = null;
  const makeSessionItem = (id: string, label: string) => {
    const wrap = doc.createElement("div") as DatasetElement;
    wrap.setAttribute("data-session-id", id);
    const btn = doc.createElement("button") as DatasetElement;
    btn.className = "row";
    btn.textContent = label;
    wrap.append(btn);
    return { wrap, btn };
  };

  if (decoyPlacement === "leading-nav") {
    const nav = doc.createElement("nav");
    const decoy = makeSessionItem(decoyId, "decoy-nav");
    decoyBtn = decoy.btn;
    nav.append(decoy.wrap);
    doc.body.append(nav);
  }
  if (decoyPlacement === "content-before-side" || decoyPlacement === "content-only-virtual") {
    const contentDecoy = doc.createElement("div");
    contentDecoy.className = "content-area";
    const decoy = makeSessionItem(decoyId, "decoy-content");
    decoyBtn = decoy.btn;
    contentDecoy.append(decoy.wrap);
    doc.body.append(contentDecoy);
  }

  const sidebar = doc.createElement(sidebarTag);
  sidebar.className = "side";
  let sidebarRowBtn: DatasetElement | null = null;
  if (sidebarRowId) {
    const item = makeSessionItem(sidebarRowId, "official-row");
    sidebarRowBtn = item.btn;
    sidebarRowBtn.onClick = () => {
      rowClicks.push(sidebarRowId);
      currentId = sidebarRowId;
      afterSelection();
    };
    sidebar.append(item.wrap);
  }
  doc.body.append(sidebar);

  let chatMainEl: FakeElement | null = null;
  let chatEl: FakeElement | null = null;
  if (includeChatMain) {
    chatMainEl = doc.createElement("div");
    chatMainEl.className = "chat-main";
    const chatWrapper = doc.createElement("div");
    chatWrapper.className = "chat-wrap";
    if (chatParentHidden) chatWrapper.hidden = true;
    if (chatParentDisplayNone) chatWrapper.style.display = "none";
    if (includeChat) {
      chatEl = doc.createElement("div");
      chatEl.className = "chat";
      chatWrapper.append(chatEl);
    }
    chatMainEl.append(chatWrapper);
    doc.body.append(chatMainEl);
  }

  if (settingsDialogKind === "class") {
    const dlg = doc.createElement("div");
    dlg.className = "settings-dialog";
    doc.body.append(dlg);
  } else if (settingsDialogKind === "role-region") {
    const dlg = doc.createElement("div");
    dlg.setAttribute("role", "dialog");
    const region = doc.createElement("section");
    region.className = "settings-region";
    dlg.append(region);
    doc.body.append(dlg);
  } else if (settingsDialogKind === "role-tablist") {
    const dlg = doc.createElement("div");
    dlg.setAttribute("role", "dialog");
    const list = doc.createElement("div");
    list.className = "settings-tab-list";
    dlg.append(list);
    doc.body.append(dlg);
  } else if (settingsDialogKind === "native-dialog") {
    const dlg = doc.createElement("dialog");
    dlg.setAttribute("open", "");
    doc.body.append(dlg);
  }

  const pluginMainAreas = new Map<string, { mode: "page" | "split"; dispose: () => void }>();
  let sessionUnmounted = false;
  if (mountPluginMain !== "none" && chatMainEl) {
    const handle = mountMainAreaSurface({
      document: doc as unknown as Document,
      container: chatMainEl as unknown as HTMLElement,
      pluginId: "test.main-area",
      definition: { mode: mountPluginMain, width: 420, minWidth: 280, maxWidth: 800, render: () => () => {} },
    });
    pluginMainAreas.set("test.main-area", {
      mode: mountPluginMain,
      dispose: () => {
        handle.dispose();
        pluginMainAreas.delete("test.main-area");
      },
    });
  }

  // P2-5: track exact property presence so newly added globals are deleted on restore.
  const globalsToPatch: Array<[string, unknown]> = [
    ["document", doc],
    ["window", { innerWidth: 900, innerHeight: 620, addEventListener() {}, removeEventListener() {}, dispatchEvent() {} }],
    ["getComputedStyle", (node: FakeElement) => ({ ...node.style, visibility: node.dataset.visibility || node.style.visibility })],
    ["CSS", { escape: (s: string) => s.replace(/["\\]/g, "\\$&") }],
  ];
  const saved = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, value] of globalsToPatch) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, value });
  }
  const restore = () => {
    for (const [key, desc] of saved) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else Reflect.deleteProperty(globalThis, key);
    }
  };

  const requests: Array<{ action: string; id: string }> = [];
  const state = {
    watchedSession,
    features: { multiSession: true },
    pluginMainAreas,
    pluginPanels: new Map(),
    pluginEntries: new Map(),
    pluginSidebarNav: new Map(),
    pluginSettingsSlots: new Map(),
    pluginUpdates: [],
    handles: new Set(),
    sessionHandle: { unmount() { sessionUnmounted = true; } },
    sessionHostElement: doc.createElement("div"),
    sessionHeaderObserver: null,
    sessionHeader: null,
    sessionRelease: null,
    sessionSidebarRelease: null,
    sessionContainer: doc.createElement("div"),
    contracts: null,
    contractState: {},
    removed: false,
    safeMode: false,
  };
  const engine = createSlotEngine({
    options: { endpoint: "http://bridge", bridgeKey: "k", moduleSource: "", surface, hud, sourceSessionId } as never,
    bridge: { transport: { request: async (action: string, payload: { id: string }) => {
      requests.push({ action, id: payload.id });
      return { watching: true };
    } }, nativeStringify: JSON.stringify } as never,
    module: {
      createDOMContractState: () => ({}),
      createEntryMountManager: () => ({ sync() {}, remove() {}, dispose() {} }),
      findChatHeaderTail, findSettingsDialogParts, hasActiveSettingsSubpage,
      UI_KIT_STYLES: "",
    } as never,
    moduleURL: "",
    state: state as never,
    freeze: null as never,
    installCtrl: { seq: 1 } as never,
    mySeq: 1,
    isStale: () => false,
    pendingUI: {} as never,
    pluginHooks: { noteFault() {}, triggerSlotIfAvailable() {}, triggerVisibleSlots() {}, syncPluginSettingsSlots() {}, syncPluginPanelTab() {}, deactivatePluginPanel() {}, getPublishedPlugins: () => null, getPublishedBrowserNav: () => null, disposePluginHost() {} },
    domObserver: { observe: () => () => {} } as never,
  });

  return {
    doc,
    requests,
    chatMainEl,
    sidebarRowBtn,
    decoyBtn,
    pluginMainAreas,
    rowClicks,
    storeSets,
    engine,
    wasSessionClosed: () => sessionUnmounted,
    currentSessionId: () => currentId,
    restore,
  };
}

test("the HUD watch gate releases a previous watch without starting one for the source", async () => {
  const fx = makeHostFixture({ surface: "plugin", hud: true, sourceSessionId: "s-source", watchedSession: "s-old" });
  try {
    await fx.engine.syncActiveSessionWatch("s-source");
    await fx.engine.syncActiveSessionWatch("s-source");
    assert.deepEqual(fx.requests, [{ action: "session.unwatch", id: "s-old" }]);
  } finally { fx.restore(); }
});

test("openOfficial skips duplicate click and store write only when main window chat is truly visible and clean", () => {
  const fx = makeHostFixture({ activeSessionId: "s-1", sidebarRowId: "s-1" });
  try {
    const res = fx.engine.openOfficial("s-1");
    assert.deepEqual(res, { opened: true });
    assert.equal(fx.wasSessionClosed(), true, "closeSessions must still run");
    assert.equal(fx.rowClicks.length, 0);
    assert.equal(fx.storeSets.length, 0);
  } finally {
    fx.restore();
  }
});

for (const sidebarRowId of ["s-2", null]) {
  for (const insertion of ["sync", "microtask", "empty"] as const) {
    test("openOfficial accepts " + insertion + " chat after " + (sidebarRowId ? "row" : "Pinia") + " selection", async () => {
      const insert = () => {
        const node = fx.doc.createElement("div");
        node.className = "chat";
        fx.chatMainEl!.append(node);
      };
      const fx = makeHostFixture({
        activeSessionId: "", sidebarRowId, includeChat: false,
        afterSelection() {
          if (insertion === "sync") insert();
          if (insertion === "microtask") queueMicrotask(insert);
        },
      });
      try {
        const ui = fx.engine.publishNativeUI();
        assert.deepEqual(ui.openOfficial("s-2"), { opened: true });
        assert.equal(Boolean(fx.chatMainEl!.querySelector(".chat")), insertion === "sync");
        await Promise.resolve();
        assert.equal(Boolean(fx.chatMainEl!.querySelector(".chat")), insertion !== "empty");
        if (insertion !== "sync") await delay(60);
        assert.equal(fx.currentSessionId(), "s-2");
        assert.deepEqual(fx.rowClicks, sidebarRowId ? ["s-2"] : []);
        assert.deepEqual(fx.storeSets, sidebarRowId ? [] : ["s-2"]);
      } finally { fx.restore(); }
    });
  }
}

test("openOfficial accepts the host update popover but blocks managed modals and settings", () => {
  const fx = makeHostFixture();
  try {
    const header = fx.doc.createElement("header");
    header.className = "chat-header";
    fx.chatMainEl!.append(header);
    fx.engine.applyUpdateStatus({ state: "available", latestVersion: "1.2.3" });
    header.querySelector("[data-ekd-update-pill]")!.click();
    const popover = fx.doc.querySelector("[data-ekd-update-popover]")!;
    assert.equal(popover.getAttribute("role"), "dialog");
    assert.ok(popover.hasAttribute("data-ekdp-managed"));
    assert.equal(popover.style.width, "348px");
    assert.deepEqual(fx.engine.openOfficial("s-2"), { opened: true });
    assert.equal(fx.currentSessionId(), "s-2");
    const modal = fx.doc.createElement("div");
    modal.setAttribute("data-ekdp-managed", "true");
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    fx.doc.body.append(modal);
    assert.throws(() => fx.engine.openOfficial("s-2"), /遮挡/);
    modal.removeAttribute("aria-modal");
    const region = fx.doc.createElement("section");
    region.className = "settings-region";
    modal.append(region);
    assert.throws(() => fx.engine.openOfficial("s-2"), /遮挡/);
  } finally { fx.engine.disposeUpdateSurface(); fx.restore(); }
});

test("empty chat never skips selection or excuses a hidden main, a modal or a retained page", async () => {
  for (const obstruction of ["none", "hidden", "settings", "page"]) {
    const fx = makeHostFixture({ includeChat: false, sidebarRowId: "s-1",
      settingsDialogKind: obstruction === "settings" ? "role-region" : "none" });
    try {
      if (obstruction === "hidden") fx.chatMainEl!.hidden = true;
      if (obstruction === "page") fx.pluginMainAreas.set("retained", { mode: "page", dispose() {} });
      if (obstruction === "none") {
        assert.deepEqual(fx.engine.openOfficial("s-1"), { opened: true });
        await delay(60);
      }
      else assert.throws(() => fx.engine.openOfficial("s-1"), /遮挡/);
      assert.deepEqual(fx.rowClicks, ["s-1"]);
    } finally { fx.restore(); }
  }
});

test("openOfficial rechecks pending layout once and leaves a newer selection alone", async () => {
  for (const switchAgain of [false, true]) {
    const fx = makeHostFixture();
    try {
      let rendered = false;
      let checks = 0;
      const rects = () => [{}];
      Object.assign(fx.doc.documentElement, { getClientRects: rects });
      Object.assign(fx.chatMainEl!, { getClientRects: rects });
      Object.assign(fx.chatMainEl!.querySelector(".chat")!, {
        getClientRects() { checks++; return rendered ? rects() : []; },
      });
      assert.deepEqual(fx.engine.openOfficial("s-2"), { opened: true });
      assert.equal(checks, 1);
      await Promise.resolve();
      rendered = true;
      if (switchAgain) fx.engine.activateSession("s-3");
      await delay(80);
      assert.equal(checks, switchAgain ? 1 : 2);
      assert.deepEqual(fx.storeSets, switchAgain ? ["s-2", "s-3"] : ["s-2"]);
    } finally { fx.restore(); }
  }
});

test("Windows loopback accepts next-microtask chat and forwards synchronous modal errors", async () => {
  const fx = makeHostFixture({ includeChat: false, afterSelection() {
    queueMicrotask(() => {
      if (fx.chatMainEl!.querySelector(".chat")) return;
      const chat = fx.doc.createElement("div");
      chat.className = "chat";
      fx.chatMainEl!.append(chat);
    });
  } });
  try {
    const win = { __ekdNativeUI: fx.engine.publishNativeUI(), fetch() { assert.fail("unexpected network hop"); } };
    const bridge = createBridgeTransport({ transport: "windows-cdp-loopback", endpoint: "http://bridge.test", bridgeKey: "fixture" },
      { window: win as never });
    await bridge.transport.request("host.openSession", { id: "s-2" });
    assert.ok(fx.chatMainEl!.querySelector(".chat"));
    assert.equal(fx.currentSessionId(), "s-2");
    const dialog = fx.doc.createElement("dialog");
    dialog.setAttribute("open", "");
    fx.doc.body.append(dialog);
    await assert.rejects(bridge.transport.request("host.openSession", { id: "s-3" }), /遮挡/);
  } finally { fx.restore(); }
});

// P1-3: hidden .chat ancestor, role-based settings dialog, split plugin main area, and getter throw must prevent fast-return.
test("P1-3 openOfficial requires visible chat and handles role dialogs and a throwing store getter", () => {
  for (const [label, opts] of [
    ["hidden ancestor", { activeSessionId: "s-1", sidebarRowId: "s-1", chatParentHidden: true }],
    ["display:none ancestor", { activeSessionId: "s-1", sidebarRowId: "s-1", chatParentDisplayNone: true }],
    ["role dialog with settings-region", { activeSessionId: "s-1", sidebarRowId: "s-1", settingsDialogKind: "role-region" as const }],
    ["role dialog with settings-tab-list", { activeSessionId: "s-1", sidebarRowId: "s-1", settingsDialogKind: "role-tablist" as const }],
    ["class settings-dialog", { activeSessionId: "s-1", sidebarRowId: "s-1", settingsDialogKind: "class" as const }],
    ["native dialog[open]", { activeSessionId: "s-1", sidebarRowId: "s-1", settingsDialogKind: "native-dialog" as const }],
    ["no chat main", { sidebarRowId: "s-1", includeChatMain: false }],
  ] as const) {
    const fx = makeHostFixture(opts);
    try {
      assert.throws(() => fx.engine.openOfficial("s-1"), /不可见|遮挡|未恢复/, label);
      assert.equal(fx.rowClicks.length, 1, label);
    } finally {
      fx.restore();
    }
  }

  // sourceSessionId === targetId in non-main context must NOT fast-return
  const fxSource = makeHostFixture({ surface: "host", sourceSessionId: "s-1", activeSessionId: "s-1", sidebarRowId: "s-1" });
  try {
    fxSource.engine.openOfficial("s-1");
    assert.equal(fxSource.rowClicks.length, 1, "must not trust sourceSessionId");
  } finally {
    fxSource.restore();
  }

  // store getter throwing must be absorbed by probe and fall through to row click
  const fxThrow = makeHostFixture({ activeSessionId: "s-1", sidebarRowId: "s-1", storeThrowsOnRead: true });
  try {
    assert.throws(() => fxThrow.engine.openOfficial("s-1"), /官方宿主没有接受会话切换/);
    assert.equal(fxThrow.rowClicks.length, 1, "getter throw must not skip row selection");
  } finally {
    fxThrow.restore();
  }
});

test("a visible split stays mounted, and plugin windows never assume the main chat is active", () => {
  for (const options of [{ mountPluginMain: "split" as const }, { surface: "plugin", sourceSessionId: "s-1" }]) {
    const fx = makeHostFixture({ ...options, sidebarRowId: "s-1" });
    try {
      assert.deepEqual(fx.engine.openOfficial("s-1"), { opened: true });
      assert.deepEqual(fx.rowClicks, ["s-1"]);
      if (options.mountPluginMain) {
        assert.equal(fx.pluginMainAreas.size, 1);
        assert.equal(fx.doc.querySelector(".ekdp-main-native")?.hidden, false);
      }
    } finally { fx.restore(); }
  }
});

test("computed visibility, attribute-only hiding and settings subpages must be resolved before success", () => {
  for (const kind of ["computed", "attribute", "subpage"]) {
    const fx = makeHostFixture({ sidebarRowId: "s-1" });
    try {
      const chat = fx.chatMainEl!;
      const subpage = fx.doc.createElement("section");
      subpage.className = "settings-subpage";
      if (kind === "computed") chat.dataset.visibility = "hidden";
      if (kind === "attribute") chat.setAttribute("hidden", "");
      if (kind === "subpage") fx.doc.body.append(subpage);
      assert.throws(() => fx.engine.openOfficial("s-1"), /不可见|遮挡|未恢复/);
      assert.equal(fx.sidebarRowBtn!.clicked, 1);
      fx.sidebarRowBtn!.onClick = () => {
        chat.removeAttribute("hidden");
        delete chat.dataset.visibility;
        subpage.remove();
      };
      assert.deepEqual(fx.engine.openOfficial("s-1"), { opened: true });
      assert.equal(fx.sidebarRowBtn!.clicked, 2);
    } finally { fx.restore(); }
  }
});

test("activateSession keeps the enhanced surface and openOfficial fails closed on stuck page handles or shells", () => {
  for (const broken of ["throw", "stale", "shell"]) {
    const fx = makeHostFixture({ mountPluginMain: "page" });
    try {
      assert.deepEqual(fx.engine.activateSession("s-2"), { opened: true });
      assert.equal(fx.wasSessionClosed(), false);
      assert.equal(fx.pluginMainAreas.size, 1);
      const handle = fx.pluginMainAreas.get("test.main-area")!;
      handle.dispose = () => {
        if (broken === "throw") throw new Error("plugin error");
        if (broken === "shell") fx.pluginMainAreas.clear();
      };
      assert.throws(() => fx.engine.openOfficial("s-2"), /遮挡|未恢复|关闭/);
    } finally { fx.restore(); }
  }
});

// P1-4: real mountMainAreaSurface page overlay with same ID and missing sidebar row must dispose page and restore official chat.
test("P1-4 openOfficial disposes page plugin overlay and restores native chat even when Pinia already matches and sidebar row is missing", () => {
  for (const [label, opts] of [
    ["same ID, missing sidebar row", { activeSessionId: "s-1", sidebarRowId: null, mountPluginMain: "page" as const, target: "s-1" }],
    ["same ID, sidebar row present", { activeSessionId: "s-1", sidebarRowId: "s-1", mountPluginMain: "page" as const, target: "s-1" }],
    ["different ID, missing sidebar row", { activeSessionId: "s-other", sidebarRowId: null, mountPluginMain: "page" as const, target: "s-1" }],
    ["different ID, sidebar row present", { activeSessionId: "s-other", sidebarRowId: "s-1", mountPluginMain: "page" as const, target: "s-1" }],
  ] as const) {
    const { target, ...fixtureOpts } = opts;
    const fx = makeHostFixture(fixtureOpts);
    try {
      const beforeNative = fx.doc.querySelector(".ekdp-main-native");
      assert.ok(beforeNative && beforeNative.hidden === true, `${label}: setup should hide native chat`);
      const res = fx.engine.openOfficial(target);
      assert.deepEqual(res, { opened: true });
      assert.equal(fx.currentSessionId(), target);
      assert.equal(fx.pluginMainAreas.size, 0, `${label}: page plugin handle must be disposed`);
      assert.equal(fx.doc.querySelector(".ekdp-main-native"), null, `${label}: split wrapper must be removed`);
      assert.equal(fx.doc.querySelector(".ekdp-main-split"), null, `${label}: no residual .ekdp-main-split`);
      assert.equal(fx.chatMainEl?.querySelector(".chat")?.parentElement?.hidden, false, `${label}: chat must be visible`);
    } finally {
      fx.restore();
    }
  }
});

// P1-4: if official chat remains hidden even after disposing page overlay, openOfficial must fail instead of returning opened:true.
test("P1-4 openOfficial throws instead of returning fake opened:true when official chat remains hidden", () => {
  const fx = makeHostFixture({ activeSessionId: "s-1", sidebarRowId: null, mountPluginMain: "page", chatParentHidden: true });
  try {
    assert.throws(() => fx.engine.openOfficial("s-1"), /不可见|遮挡|未恢复/);
  } finally {
    fx.restore();
  }
});

// P2-2: narrow sidebar lookup avoids leading <nav>, content decoys before div.side, and virtual-list decoys.
test("P2-2 activateSession searches only official sidebar roots and falls back to Pinia on virtualized miss", () => {
  for (const [label, opts] of [
    ["leading nav decoy before aside.side", { sidebarTag: "aside" as const, decoyPlacement: "leading-nav" as const, sidebarRowId: "s-2", decoyId: "s-2" }],
    ["content decoy before div.side", { sidebarTag: "div" as const, decoyPlacement: "content-before-side" as const, sidebarRowId: "s-2", decoyId: "s-2" }],
  ] as const) {
    const fx = makeHostFixture({ activeSessionId: "s-1", ...opts });
    try {
      const res = fx.engine.openOfficial("s-2");
      assert.deepEqual(res, { opened: true });
      assert.equal(fx.rowClicks.length, 1, `${label}: must click real sidebar row`);
      assert.equal(fx.decoyBtn?.clicked ?? 0, 0, `${label}: must not click decoy`);
    } finally {
      fx.restore();
    }
  }

  // Virtualized sidebar (missing row) with decoy in content area -> must NOT click decoy, must fall back to Pinia.
  const fxVirtual = makeHostFixture({
    activeSessionId: "s-1",
    sidebarTag: "div",
    decoyPlacement: "content-only-virtual",
    sidebarRowId: null,
    decoyId: "s-99",
  });
  try {
    const res = fxVirtual.engine.openOfficial("s-99");
    assert.deepEqual(res, { opened: true });
    assert.equal(fxVirtual.decoyBtn?.clicked ?? 0, 0, "virtual miss must not click content decoy");
    assert.deepEqual(fxVirtual.storeSets, ["s-99"], "virtual miss must fall back to Pinia setActiveSessionId");
  } finally {
    fxVirtual.restore();
  }
});

test("managed and session-info rows are excluded and failed selection never succeeds on source ID alone", () => {
  for (const kind of ["managed", "session-info"]) {
    const fx = makeHostFixture({ sidebarRowId: "s-2", sourceSessionId: "s-2", acceptStoreWrite: false });
    try {
      const item = fx.sidebarRowBtn!.parentElement!;
      if (kind === "managed") item.setAttribute("data-ekdp-managed", "true");
      else item.className = "session-info";
      assert.throws(() => fx.engine.openOfficial("s-2"), /没有接受/);
      assert.deepEqual(fx.storeSets, ["s-2"]);
      assert.equal(fx.sidebarRowBtn!.clicked, 0);
    } finally { fx.restore(); }
  }
});

test("a missing CSS.escape and quoted selector punctuation cannot redirect a click to another ID", () => {
  const fx = makeHostFixture({ sidebarRowId: "s-2" });
  try {
    Reflect.deleteProperty(globalThis, "CSS");
    const id = 's-1"],[data-session-id="s-2';
    assert.deepEqual(fx.engine.openOfficial(id), { opened: true });
    assert.deepEqual(fx.rowClicks, []);
    assert.deepEqual(fx.storeSets, [id]);
  } finally { fx.restore(); }
});

type OpenSession = (id: string, options?: { signal?: AbortSignal }) => Promise<void>;
async function activateOpener(runtime: ReturnType<typeof createPluginRuntime>, read = true) {
  let open!: OpenSession;
  await runtime.activate({
    activate(ctx) {
      assert.ok(ctx.sessions);
      open = ctx.sessions.open;
    },
  }, { id: read ? "test.opener" : "test.denied", version: "2.0.0", granted: [read ? "sessions:read" : "sessions:history"], token: "fixture" });
  assert.equal(typeof open, "function");
  return open;
}

test("runtime gates the first hop, uses the verified ID and drops late results after abort, replacement or disposal", async () => {
  const opened: string[] = [];
  const pending = new Map<string, (answer: unknown) => void>();
  const runtime = createPluginRuntime({
    slots: {},
    request: async (path, body) => {
      assert.equal(path, "/plugin-runtime/sessions.open");
      const { id } = (body as { params: { id: string } }).params;
      return new Promise(resolve => { pending.set(id, resolve); });
    },
    openSession: async id => { opened.push(id); },
  });
  try {
    const denied = await activateOpener(runtime, false);
    await assert.rejects(denied("denied"), { code: "PLUGIN_CAPABILITY_DENIED" });
    const open = await activateOpener(runtime);
    const ctrl = new AbortController();
    ctrl.abort();
    await assert.rejects(open("early", { signal: ctrl.signal }), { code: "PLUGIN_ABORTED" });
    assert.equal(pending.size, 0);
    const old = new AbortController();
    const earlier = open("old", { signal: old.signal });
    const later = open("new");
    assert.equal(pending.size, 2);
    old.abort();
    pending.get("new")!({ value: { id: "verified" } });
    await later;
    pending.get("old")!({ value: { id: "stale" } });
    await assert.rejects(earlier);
    for (const operation of ["deactivate", "dispose"]) {
      const active = operation === "deactivate" ? open : await activateOpener(runtime);
      const result = active(operation);
      if (operation === "deactivate") runtime.deactivate("test.opener");
      else runtime.dispose();
      pending.get(operation)!({ value: { id: operation } });
      await assert.rejects(result, { code: "PLUGIN_DISABLED" });
      await assert.rejects(active("after"));
    }
    assert.deepEqual(opened, ["verified"]);
  } finally { runtime.dispose(); }
});

test("runtime reports unavailable host after verification", async () => {
  const runtime = createPluginRuntime({ slots: {}, request: async () => ({ value: { id: "s1" } }) });
  try {
    await assert.rejects((await activateOpener(runtime))("s1"), { code: "PLUGIN_SESSION_UNAVAILABLE" });
  } finally { runtime.dispose(); }
});

for (const transport of ["electron", "windows-cdp-loopback"]) {
  test(transport + " bridge preserves preflight errors and invokes the host only for the verified ID", async () => {
    let response: [number, string] = [200, ""];
    const opened: string[] = [];
    const win = {
      __ekdNativeUI: { openOfficial(id: string) { opened.push(id); } },
      async fetch(_path: string, init: RequestInit) {
        const { id, action, payload } = JSON.parse(String(init.body));
        const [status, code] = response;
        const body = status === 200 ? { value: { id: "canonical" } } : { error: { code, message: "fixture" } };
        if (action === "core.fetch") assert.equal(payload.path, "/enhance/v1/plugin-runtime/sessions.open");
        else {
          assert.equal(action, "host.openSession");
          opened.push(payload.id);
        }
        return { ok: true, status: 200, json: async () => ({ protocol: 1, id, result: {
          status, bodyBase64: Buffer.from(JSON.stringify(body)).toString("base64"),
        } }) };
      },
    };
    const bridge = createBridgeTransport({ transport, endpoint: "http://bridge.test", bridgeKey: "fixture" }, { window: win as never });
    const runtime = createPluginRuntime({
      slots: {},
      request: (path, body, opts) => bridge.coreFetch("POST", path, body, opts),
      openSession: async id => { await bridge.transport.request("host.openSession", { id }); },
    });
    try {
      const open = await activateOpener(runtime);
      for (const [status, code] of [[499, "SESSION_OPEN_CANCELLED"], [502, "NATIVE_UNAVAILABLE"], [504, "NATIVE_TIMEOUT"],
        [404, "SESSION_NOT_FOUND"], [401, "NATIVE_UNAUTHORIZED"], [403, "SESSION_OPEN_FORBIDDEN"]] as const) {
        response = [status, code];
        await assert.rejects(open("s1"), { status, code });
      }
      assert.deepEqual(opened, []);
      response = [200, ""];
      await open("s1");
      assert.deepEqual(opened, ["canonical"]);
    } finally { runtime.dispose(); }
  });
}

test("openBeside verifies source, target, permission and lifetime without normal navigation", async () => {
  let source = "A";
  let reply!: (data: unknown) => void;
  const opened: string[][] = [];
  const runtime = createPluginRuntime({
    slots: {}, activeSession: () => source,
    request: async path => {
      assert.equal(path, "/plugin-runtime/sessions.open");
      return new Promise(resolve => { reply = resolve; });
    },
    openSession: async () => { assert.fail("unwanted navigation"); },
    openSessionBeside: async (id, from) => { opened.push([from, id]); },
  });
  let beside!: (id: string) => Promise<void>;
  try {
    await runtime.activate({ activate(ctx) { assert.equal(ctx.sessions?.openBeside, undefined); } },
      { id: "test.denied", version: "2.0.0", token: "test", granted: ["sessions:history"] });
    await runtime.activate({ activate(ctx) { beside = ctx.sessions!.openBeside!; } },
      { id: "test.opener", version: "2.0.0", token: "test", granted: ["sessions:read"] });
    await assert.rejects(beside("A"));
    for (const step of ["drift", "mismatch", "ok", "disable"]) {
      source = "A";
      const run = beside("B");
      if (step === "drift") source = "C";
      if (step === "disable") runtime.deactivate("test.opener");
      reply({ value: { id: step === "mismatch" ? "D" : "B" } });
      if (step === "ok") await run;
      else await assert.rejects(run);
    }
    assert.deepEqual(opened, [["A", "B"]]);
  } finally { runtime.dispose(); }
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { createElement, type MemoExoticComponent, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import type { NativeMessage, NativeTurnOrigin, SessionView } from "../src/native.js";
import {
  buildTurnOriginLookup,
  createSlotEngine,
  reconcileKeepAliveProbeDom,
  resolveHostMessageTurnId,
  shouldCollapseKeepAliveOrigin,
  shouldWatchActiveSession,
} from "../src/host/slot-engine.js";
import { actionAllowed } from "../src/plugin-runtime/bridge.js";
import { createSharedReads } from "../src/plugin-runtime/shared-reads.js";
import { FakeDocument, FakeElement } from "./helpers/fake-dom.js";

function loadPiecesModule() {
  const path = "src/components/workbench/pieces.tsx";
  const source = readFileSync(path, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: path,
  });
  const require = createRequire(import.meta.url);
  const exports: {
    ConversationTurn?: MemoExoticComponent<
      ComponentType<{ messages: NativeMessage[]; origin?: NativeTurnOrigin; onReply: (text: string) => void }>
    > & {
      compare?: (
        prev: { messages: NativeMessage[]; origin?: NativeTurnOrigin; onReply: (text: string) => void },
        next: { messages: NativeMessage[]; origin?: NativeTurnOrigin; onReply: (text: string) => void },
      ) => boolean;
    };
  } = {};
  new Function("require", "exports", outputText)(
    (name: string) => (name === "../Icon" ? { Icon: () => null } : name.startsWith(".") ? {} : require(name)),
    exports,
  );
  return exports;
}

const { ConversationTurn } = loadPiecesModule();
const noopReply = () => {};

test("workbench ConversationTurn collapses normal keepalive_probe by default and keeps anomalous or user-typed turns expanded", () => {
  assert.ok(ConversationTurn);

  const normalOrigin: NativeTurnOrigin = {
    kind: "keepalive_probe",
    intentId: "intent-1",
    leaseId: "lease-1",
    state: "completed",
    anomalous: false,
  };
  const probeMessages: NativeMessage[] = [
    { id: "m1", turnId: "t1", role: "user", text: "[保活]仅回复1", origin: normalOrigin },
    { id: "m2", turnId: "t1", role: "assistant", text: "1", origin: normalOrigin },
  ];
  const normalHtml = renderToStaticMarkup(
    createElement(ConversationTurn, { messages: probeMessages, origin: normalOrigin, onReply: noopReply }),
  );
  assert.match(normalHtml, /<details class="wb-keepalive-probe">/);
  assert.doesNotMatch(normalHtml, /<details class="wb-keepalive-probe"[^>]*open/);
  assert.match(normalHtml, /<summary[^>]*>.*保活探针.*<\/summary>/);
  assert.match(normalHtml, /\[保活\]仅回复1/);

  const anomalousOrigin: NativeTurnOrigin = {
    kind: "keepalive_probe",
    intentId: "intent-2",
    leaseId: "lease-1",
    state: "unconfirmed",
    anomalous: true,
    anomalyReason: "coverage_low",
  };
  const anomalousMessages: NativeMessage[] = [
    { id: "m3", turnId: "t2", role: "user", text: "[保活]仅回复1", origin: anomalousOrigin },
    { id: "m4", turnId: "t2", role: "assistant", text: "unexpected long reply", origin: anomalousOrigin },
  ];
  const anomalousHtml = renderToStaticMarkup(
    createElement(ConversationTurn, { messages: anomalousMessages, origin: anomalousOrigin, onReply: noopReply }),
  );
  assert.doesNotMatch(anomalousHtml, /<details class="wb-keepalive-probe">/);
  assert.match(anomalousHtml, /is-keepalive-probe-anomalous/);
  assert.match(anomalousHtml, /coverage_low/);
  assert.match(anomalousHtml, /unexpected long reply/);

  // User-typed identical text with origin == undefined MUST NEVER collapse.
  const userTypedMessages: NativeMessage[] = [
    { id: "m5", turnId: "t3", role: "user", text: "[保活]仅回复1" },
    { id: "m6", turnId: "t3", role: "assistant", text: "1" },
  ];
  const userTypedHtml = renderToStaticMarkup(
    createElement(ConversationTurn, { messages: userTypedMessages, onReply: noopReply }),
  );
  assert.doesNotMatch(userTypedHtml, /wb-keepalive-probe/);
  assert.match(userTypedHtml, /\[保活\]仅回复1/);
});

test("ConversationTurn memo comparator (equalMessage / equalOrigin) detects late origin.anomalous and origin.state updates", () => {
  assert.ok(ConversationTurn?.compare);
  const compare = ConversationTurn.compare;

  const baseOrigin: NativeTurnOrigin = {
    kind: "keepalive_probe",
    intentId: "intent-1",
    leaseId: "lease-1",
    state: "sent",
    anomalous: false,
  };
  const baseMsg: NativeMessage = {
    id: "m1",
    turnId: "t1",
    role: "assistant",
    text: "1",
    origin: { ...baseOrigin },
  };

  assert.equal(
    compare(
      { messages: [baseMsg], origin: { ...baseOrigin }, onReply: noopReply },
      { messages: [{ ...baseMsg, origin: { ...baseOrigin } }], origin: { ...baseOrigin }, onReply: noopReply },
    ),
    true,
  );

  // Flipping origin.anomalous on the message triggers re-render.
  assert.equal(
    compare(
      { messages: [baseMsg], onReply: noopReply },
      {
        messages: [{ ...baseMsg, origin: { ...baseOrigin, anomalous: true, anomalyReason: "output_exceeded" } }],
        onReply: noopReply,
      },
    ),
    false,
  );

  // Updating origin.state on the message triggers re-render.
  assert.equal(
    compare(
      { messages: [baseMsg], onReply: noopReply },
      {
        messages: [{ ...baseMsg, origin: { ...baseOrigin, state: "completed" } }],
        onReply: noopReply,
      },
    ),
    false,
  );

  // Flipping origin prop from SessionView.turns triggers re-render.
  assert.equal(
    compare(
      { messages: [{ id: "m1", turnId: "t1", role: "assistant", text: "1" }], origin: baseOrigin, onReply: noopReply },
      {
        messages: [{ id: "m1", turnId: "t1", role: "assistant", text: "1" }],
        origin: { ...baseOrigin, anomalous: true },
        onReply: noopReply,
      },
    ),
    false,
  );

  // SessionPanes wires view.turns origins to ConversationTurn.
  const sessionPanesSource = readFileSync("src/components/workbench/SessionPanes.tsx", "utf8");
  assert.match(sessionPanesSource, /turnOrigins/);
  assert.match(sessionPanesSource, /origin=\{turnOrigins\.get\(turn\.id\)\}/);
});

test("slot-engine resolves .u-turn / .a-msg strictly via verified IDs and degrades gracefully without IDs", () => {
  const doc = new FakeDocument();
  const thread = doc.createElement("div");
  thread.className = "chat-messages";
  doc.body.append(thread);

  // Turn 1: verified via data-turn-id -> normal keepalive_probe (collapsed).
  const u1 = doc.createElement("div");
  u1.className = "u-turn";
  u1.setAttribute("data-turn-id", "t-probe-1");
  u1.textContent = "[保活]仅回复1";
  const a1 = doc.createElement("div");
  a1.className = "a-msg";
  a1.setAttribute("data-turn-id", "t-probe-1");
  a1.textContent = "1";

  // Turn 2: verified via data-message-id + data-message-key -> normal keepalive_probe (collapsed).
  const u2 = doc.createElement("div");
  u2.className = "u-turn";
  u2.setAttribute("data-message-id", "msg-u2");
  const a2 = doc.createElement("div");
  a2.className = "a-msg";
  a2.setAttribute("data-message-key", "msg-a2");

  // Turn 3: verified via Pinia kimi.sessions store binding -> anomalous keepalive_probe (stays expanded).
  const u3 = doc.createElement("div");
  u3.className = "u-turn";
  const a3 = doc.createElement("div");
  a3.className = "a-msg";

  // Turn 4: NO DOM IDs and NO store binding, even though text matches probe text -> MUST stay uncollapsed!
  const u4 = doc.createElement("div");
  u4.className = "u-turn";
  u4.textContent = "[保活]仅回复1";
  const a4 = doc.createElement("div");
  a4.className = "a-msg";
  a4.textContent = "1";

  thread.append(u1, a1, u2, a2, u3, a3, u4, a4);

  const view: SessionView = {
    session: { id: "s1", title: "Session 1" },
    approvals: [],
    turns: [
      { turn_id: "t-probe-1", origin: { kind: "keepalive_probe", state: "completed", anomalous: false } },
      { turn_id: "t-probe-2", origin: { kind: "keepalive_probe", state: "completed", anomalous: false } },
      { turn_id: "t-probe-3", origin: { kind: "keepalive_probe", state: "unconfirmed", anomalous: true, anomalyReason: "tool_call" } },
    ],
    messages: [
      { id: "msg-u2", turnId: "t-probe-2", role: "user", text: "[保活]仅回复1" },
      { id: "msg-a2", turnId: "t-probe-2", role: "assistant", text: "1" },
    ],
  };

  const sessionsStore = {
    elementTurnIds: new Map<unknown, string>([
      [u3, "t-probe-3"],
      [a3, "t-probe-3"],
    ]),
  };

  const lookup = buildTurnOriginLookup(view);
  assert.equal(resolveHostMessageTurnId(u4 as unknown as Element, lookup, sessionsStore), null);
  assert.equal(resolveHostMessageTurnId(a4 as unknown as Element, lookup, sessionsStore), null);
  assert.equal(shouldCollapseKeepAliveOrigin(view.turns![0]!.origin), true);
  assert.equal(shouldCollapseKeepAliveOrigin(view.turns![2]!.origin), false);

  const userExpandedTurns = new Map<string, boolean>();
  reconcileKeepAliveProbeDom({
    doc: doc as unknown as Document,
    view,
    safeMode: false,
    sessionsStore,
    userExpandedTurns,
  });

  // Two collapsed probe groups (t-probe-1 and t-probe-2), tagged with data-ekdp-managed="true".
  const toggles = thread.querySelectorAll("details.wb-keepalive-probe");
  assert.equal(toggles.length, 2);
  for (const toggle of toggles) {
    assert.equal(toggle.getAttribute("data-ekdp-managed"), "true");
    assert.equal(toggle.hasAttribute("open"), false);
    const summary = toggle.querySelector("summary");
    assert.ok(summary);
    assert.equal(summary.getAttribute("data-ekdp-managed"), "true");
  }

  assert.equal(u1.getAttribute("data-ekdp-keepalive-collapsed"), "true");
  assert.equal(a1.getAttribute("data-ekdp-keepalive-collapsed"), "true");
  assert.equal(u1.hidden, true);
  assert.equal(u2.getAttribute("data-ekdp-keepalive-collapsed"), "true");
  assert.equal(a2.getAttribute("data-ekdp-keepalive-collapsed"), "true");

  // Anomalous turn 3 and unmapped turn 4 remain completely uncollapsed.
  assert.equal(u3.hasAttribute("data-ekdp-keepalive-collapsed"), false);
  assert.equal(a3.hasAttribute("data-ekdp-keepalive-collapsed"), false);
  assert.equal(u4.hasAttribute("data-ekdp-keepalive-collapsed"), false);
  assert.equal(a4.hasAttribute("data-ekdp-keepalive-collapsed"), false);
  assert.equal(u4.hidden, false);

  // Clicking summary expands t-probe-1.
  toggles[0]!.querySelector("summary")!.click();
  assert.equal(toggles[0]!.hasAttribute("open"), true);
  assert.equal(u1.hasAttribute("data-ekdp-keepalive-collapsed"), false);
  assert.equal(a1.hasAttribute("data-ekdp-keepalive-collapsed"), false);
  assert.equal(u1.hidden, false);

  // Late usage settlement flips t-probe-2 to anomalous -> toggle removed & nodes uncollapsed.
  const updatedView: SessionView = {
    ...view,
    turns: [
      view.turns![0]!,
      { turn_id: "t-probe-2", origin: { kind: "keepalive_probe", state: "unconfirmed", anomalous: true, anomalyReason: "coverage_low" } },
      view.turns![2]!,
    ],
  };
  reconcileKeepAliveProbeDom({
    doc: doc as unknown as Document,
    view: updatedView,
    safeMode: false,
    sessionsStore,
    userExpandedTurns,
  });
  assert.equal(thread.querySelectorAll("details.wb-keepalive-probe").length, 1);
  assert.equal(u2.hasAttribute("data-ekdp-keepalive-collapsed"), false);
  assert.equal(a2.hasAttribute("data-ekdp-keepalive-collapsed"), false);
  assert.equal(u2.hidden, false);

  // safeMode restores everything.
  reconcileKeepAliveProbeDom({
    doc: doc as unknown as Document,
    view: updatedView,
    safeMode: true,
    sessionsStore,
    userExpandedTurns,
  });
  assert.equal(thread.querySelectorAll("details.wb-keepalive-probe").length, 0);
  assert.equal(u1.hasAttribute("data-ekdp-keepalive-collapsed"), false);
});

test("slot-engine observes SessionView.turns independently of features.multiSession when not in safeMode", async () => {
  assert.equal(
    shouldWatchActiveSession({
      removed: false,
      safeMode: true,
      features: { multiSession: true },
      plugins: {} as never,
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
      features: { multiSession: false },
      plugins: {} as never,
      pluginReleases: new Map(),
      pluginActivating: new Map(),
      sessionHandle: null,
    }),
    true,
  );

  const doc = new FakeDocument();
  const thread = doc.createElement("div");
  thread.className = "chat-messages";
  const u1 = doc.createElement("div");
  u1.className = "u-turn";
  u1.setAttribute("data-turn-id", "t-live-1");
  const a1 = doc.createElement("div");
  a1.className = "a-msg";
  a1.setAttribute("data-turn-id", "t-live-1");
  thread.append(u1, a1);
  doc.body.append(thread);

  const prevDoc = Object.getOwnPropertyDescriptor(globalThis, "document");
  const prevWin = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "document", { configurable: true, value: doc });
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() { return true; },
    },
  });

  try {
    const channelListeners = new Map<string, Set<(value: unknown) => void>>();
    const watchCalls: string[] = [];
    const state = {
      module: {} as never,
      request: async () => ({}),
      channel: {
        subscribe(scope: string, listener: (value: unknown) => void) {
          let set = channelListeners.get(scope);
          if (!set) {
            set = new Set();
            channelListeners.set(scope, set);
          }
          set.add(listener);
          return () => { set?.delete(listener); };
        },
        close() {},
      },
      features: { multiSession: false },
      handles: new Set(),
      entryMount: null,
      sidebarRefs: 0,
      sidebarCollapsed: null,
      observer: null,
      ensureFrame: null,
      ensureCancel: null,
      sessionContainer: null,
      sessionHeader: null,
      sessionHeaderObserver: null,
      sessionHostElement: null,
      sessionHandle: null,
      sessionRelease: null,
      sessionSidebarRelease: null,
      picker: null,
      providerEnhance: null,
      settingsDialog: null,
      settingsList: null,
      settingsBody: null,
      settingsTabs: new Map(),
      settingsHost: null,
      settingsHandle: null,
      settingsActiveTab: null,
      settingsRelease: null,
      settingsObserver: null,
      updateStatus: null,
      updatePill: null,
      updatePopover: null,
      updateOutside: null,
      updateKeydown: null,
      updatePillDigest: "",
      updatePainted: null,
      unsubscribeUpdate: null,
      officialSections: new Map(),
      officialAuthRefresh: null,
      officialPluginsTabActive: false,
      officialPluginsTabPending: false,
      officialPluginsPanel: null,
      officialPluginsSeg: null,
      officialPluginsTabBtn: null,
      officialPluginsSegClick: null,
      seenSchedulerNotifyTags: new Set(),
      unsubscribeSchedule: null,
      unsubscribeConfig: null,
      unsubscribeAccounts: null,
      removed: false,
      pluginEntries: new Map(),
      pluginSidebarNav: new Map(),
      pluginPanels: new Map(),
      pluginMainAreas: new Map(),
      pluginSettingsSlots: new Map(),
      faultBreaker: null,
      activePluginPanel: null,
      panelContract: null,
      plugins: {} as never,
      popoutRoot: null,
      pluginReleases: new Map(),
      pluginRevisions: new Map(),
      pluginCoreRevisions: new Map(),
      pluginActivating: new Map(),
      kitStyles: null,
      pluginSyncStep: null,
      deferPluginActivations: true,
      pluginTokens: new Map(),
      pluginAssets: new Map(),
      pluginSettings: new Map(),
      pluginSettingsRequests: new Map(),
      safeMode: false,
      watchedSession: "",
      browserNavListeners: new Map(),
      contractState: {} as never,
      contracts: null,
      lastContractDigest: "",
      contractReportTimer: null,
    } as any;

    const engine = createSlotEngine({
      options: { endpoint: "http://bridge", bridgeKey: "k", moduleSource: "", surface: "host" },
      bridge: {
        windowsLoopback: false,
        nativeStringify: JSON.stringify,
        nativeParse: JSON.parse,
        bridgeRequest: async () => ({}),
        transport: {
          request: async (action: string, payload?: Record<string, unknown>) => {
            if (action === "session.watch") {
              watchCalls.push(String(payload?.id ?? ""));
              return {
                watching: true,
                view: {
                  session: { id: "s-active", title: "Active" },
                  approvals: [],
                  messages: [],
                  turns: [{ turn_id: "t-live-1", origin: { kind: "keepalive_probe", state: "sent", anomalous: false } }],
                },
              };
            }
            return { watching: false };
          },
        },
        coreFetch: async () => ({}),
        coreGet: async () => ({}),
        corePost: async () => ({}),
        pluginRequest: async () => ({}),
      },
      module: {
        createEntryMountManager: () => ({ sync() {}, remove() {}, dispose() {} }),
      } as never,
      moduleURL: "blob:test",
      state,
      freeze: Object.freeze,
      installCtrl: { seq: 1, chain: Promise.resolve() },
      mySeq: 1,
      isStale: () => false,
      pendingUI: { remove: async () => {} },
      pluginHooks: {
        noteFault() {},
        triggerSlotIfAvailable() {},
        triggerVisibleSlots() {},
        syncPluginSettingsSlots() {},
        syncPluginPanelTab() {},
        deactivatePluginPanel() {},
        getPublishedPlugins: () => null,
        getPublishedBrowserNav: () => null,
        disposePluginHost() {},
      },
      domObserver: {
        observe: () => () => {},
      },
    });

    await engine.syncActiveSessionWatch("s-active");
    assert.deepEqual(watchCalls, ["s-active"]);
    assert.equal(thread.querySelectorAll("details.wb-keepalive-probe").length, 1);
    assert.equal(u1.getAttribute("data-ekdp-keepalive-collapsed"), "true");

    // Live push on session:s-active flips origin.anomalous to true and expands the turn.
    for (const listener of channelListeners.get("session:s-active") ?? []) {
      listener({
        session: { id: "s-active", title: "Active" },
        approvals: [],
        messages: [],
        turns: [{ turn_id: "t-live-1", origin: { kind: "keepalive_probe", state: "unconfirmed", anomalous: true, anomalyReason: "coverage_low" } }],
      });
    }
    assert.equal(thread.querySelectorAll("details.wb-keepalive-probe").length, 0);
    assert.equal(u1.hasAttribute("data-ekdp-keepalive-collapsed"), false);

    await engine.createRemove()();
  } finally {
    if (prevDoc) Object.defineProperty(globalThis, "document", prevDoc);
    else Reflect.deleteProperty(globalThis, "document");
    if (prevWin) Object.defineProperty(globalThis, "window", prevWin);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("bridge.ts and shared-reads.ts wire sessions.compact capability and multi-scope cache invalidation", async () => {
  assert.equal(actionAllowed("sessions.compact", []), false);
  assert.equal(actionAllowed("sessions.compact", ["sessions:send"]), false);
  assert.equal(actionAllowed("sessions.compact", ["automation:manage"]), true);

  const shared = createSharedReads();
  const plugin = shared.forPlugin(() => true);
  let calls = 0;
  const send = (action: string) => async () => {
    calls += 1;
    return { action, seq: calls };
  };

  // Warm sessions, keepalive, automation, and cache/quota shared reads.
  await plugin("sessions.view", { id: "s1" }, undefined, send("sessions.view"));
  await plugin("keepalive.session.get", { id: "s1" }, undefined, send("keepalive.session.get"));
  await plugin("automation.get", {}, undefined, send("automation.get"));
  await plugin("cache.summary", {}, undefined, send("cache.summary"));
  await plugin("quota.balances", {}, undefined, send("quota.balances"));
  assert.equal(calls, 5);

  // Cached hits before write.
  await plugin("sessions.view", { id: "s1" }, undefined, send("sessions.view"));
  await plugin("keepalive.session.get", { id: "s1" }, undefined, send("keepalive.session.get"));
  await plugin("cache.summary", {}, undefined, send("cache.summary"));
  assert.equal(calls, 5);

  // sessions.send invalidates sessions, NOT cache.summary.
  await plugin("sessions.send", { id: "s1", text: "hi" }, undefined, send("sessions.send"));
  assert.equal(calls, 6);
  await plugin("cache.summary", {}, undefined, send("cache.summary"));
  assert.equal(calls, 6, "sessions.send must keep cache.summary cached");
  await plugin("sessions.view", { id: "s1" }, undefined, send("sessions.view"));
  assert.equal(calls, 7);

  // sessions.compact invalidates sessions, keepalive, AND cache/quota shared reads.
  await plugin("sessions.compact", { id: "s1" }, undefined, send("sessions.compact"));
  assert.equal(calls, 8);
  await plugin("sessions.view", { id: "s1" }, undefined, send("sessions.view"));
  await plugin("keepalive.session.get", { id: "s1" }, undefined, send("keepalive.session.get"));
  await plugin("automation.get", {}, undefined, send("automation.get"));
  await plugin("cache.summary", {}, undefined, send("cache.summary"));
  await plugin("quota.balances", {}, undefined, send("quota.balances"));
  assert.equal(calls, 13);

  // keepalive.list requires metrics:read, and accounts.switch / accounts scope invalidates quota, cache, keepalive, recovery.
  assert.equal(actionAllowed("keepalive.list", []), false);
  assert.equal(actionAllowed("keepalive.list", ["metrics:read"]), true);
  await plugin("keepalive.list", {}, undefined, send("keepalive.list"));
  await plugin("recovery.get", {}, undefined, send("recovery.get"));
  assert.equal(calls, 15);
  await plugin("accounts.switch", { id: "acc-2" }, undefined, send("accounts.switch"));
  assert.equal(calls, 16);
  await plugin("quota.balances", {}, undefined, send("quota.balances"));
  await plugin("keepalive.list", {}, undefined, send("keepalive.list"));
  await plugin("recovery.get", {}, undefined, send("recovery.get"));
  assert.equal(calls, 19);
});

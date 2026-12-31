import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { createSharedDOMObserver } from "../src/host/dom-observer.js";
import { installSidebarTidyService, sidebarTidyHeaderSafe } from "../src/host/sidebar-tidy.js";
import { classifyBodyMutations } from "../src/host/slot-engine.js";

interface FakeNode {
  nodeType: number;
  parentNode: FakeNode | null;
  hasAttribute(name: string): boolean;
  children?: FakeNode[];
}

function node(nodeType: number, managed = false): FakeNode {
  const value: FakeNode = {
    nodeType,
    parentNode: null,
    hasAttribute: name => name === "data-ekdp-managed" && managed,
  };
  return value;
}

class ObserverDouble {
  static instances: ObserverDouble[] = [];
  observed: Array<{ target: unknown; options: MutationObserverInit }> = [];
  disconnected = false;
  constructor(readonly callback: (records: MutationRecord[]) => void) {
    ObserverDouble.instances.push(this);
  }
  observe(target: unknown, options: MutationObserverInit) {
    this.observed.push({ target, options });
  }
  disconnect() {
    this.disconnected = true;
  }
  emit(records: Array<{ target: FakeNode | MutationRecord["target"]; addedNodes?: Array<FakeNode | Node> | NodeList; removedNodes?: Array<FakeNode | Node> | NodeList }>) {
    this.callback(records.map(record => ({
      type: "childList",
      target: record.target,
      addedNodes: record.addedNodes ?? [],
      removedNodes: record.removedNodes ?? [],
      attributeName: null,
    }) as unknown as MutationRecord));
  }
}

test("shared DOM observer coalesces identical targets/options and dispose is idempotent", () => {
  ObserverDouble.instances = [];
  const target = node(1) as unknown as Element;
  const hub = createSharedDOMObserver(ObserverDouble as unknown as typeof MutationObserver);
  const first: MutationRecord[][] = [];
  const second: MutationRecord[][] = [];
  const disposeFirst = hub.observe({ target, childList: true, subtree: true }, records => first.push(records));
  const disposeSecond = hub.observe({ target, childList: true, subtree: true }, records => second.push(records));
  assert.equal(ObserverDouble.instances.length, 1);
  assert.equal(hub.subscriptionCount(), 2);
  const record = { target, addedNodes: [], removedNodes: [] } as unknown as MutationRecord;
  ObserverDouble.instances[0]!.emit([record]);
  assert.equal(first.length, 1);
  assert.equal(second.length, 1);
  disposeFirst();
  disposeFirst();
  assert.equal(hub.subscriptionCount(), 1);
  assert.equal(ObserverDouble.instances[0]!.disconnected, false);
  disposeSecond();
  assert.equal(hub.subscriptionCount(), 0);
  assert.equal(ObserverDouble.instances[0]!.disconnected, true);
});

test("shared DOM observer drops managed self-writes without hiding official siblings", () => {
  ObserverDouble.instances = [];
  const target = node(1);
  const managed = node(1, true);
  const official = node(1);
  const managedChild = node(1);
  managedChild.parentNode = managed;
  const hub = createSharedDOMObserver(ObserverDouble as unknown as typeof MutationObserver);
  const batches: MutationRecord[][] = [];
  const dispose = hub.observe({ target: target as unknown as Element, childList: true, subtree: true }, records => batches.push(records));
  ObserverDouble.instances[0]!.emit([
    { target: managed, addedNodes: [] },
    { target: managedChild, addedNodes: [] },
    { target, addedNodes: [official as unknown as Node] },
  ]);
  assert.equal(batches.length, 1);
  assert.equal(batches[0]!.length, 1);
  assert.equal(batches[0]![0]!.target, target);
  dispose();
});

test("shared DOM observer rejects idle subscriptions and supports directed attribute filters", () => {
  ObserverDouble.instances = [];
  const target = node(1) as unknown as Element;
  const hub = createSharedDOMObserver(ObserverDouble as unknown as typeof MutationObserver);
  assert.throws(() => hub.observe({ target }, () => {}), /childList|attributes/);
  const dispose = hub.observe({ target, attributes: true, attributeFilter: ["data-color-scheme"] }, () => {});
  assert.deepEqual(ObserverDouble.instances[0]!.observed[0]!.options, {
    childList: false,
    subtree: false,
    attributes: true,
    attributeFilter: ["data-color-scheme"],
  });
  dispose();
});

test("shared DOM observer filters whole managed subtrees but delivers external removals of managed nodes", () => {
  ObserverDouble.instances = [];
  const bodyNode = node(1);
  const body = bodyNode as unknown as Element;
  const managed = node(1, true);
  managed.parentNode = bodyNode;
  const managedInner = node(1);
  managedInner.parentNode = managed;
  const official = node(1);
  const pluginNode = node(1);
  pluginNode.parentNode = managed;
  const hub = createSharedDOMObserver(ObserverDouble as unknown as typeof MutationObserver);
  const batches: MutationRecord[][] = [];
  const dispose = hub.observe({ target: body, childList: true, subtree: true }, records => batches.push(records));
  const observer = ObserverDouble.instances[0]!;
  // Everything inside a managed subtree follows the self-write rule — host
  // writes and nested plugin nodes alike (the node or any ancestor carries
  // the mark), so neither can loop ensure.
  observer.emit([{ target: body, addedNodes: [managed as unknown as Node] }]);
  observer.emit([{ target: managed as unknown as Element, addedNodes: [managedInner as unknown as Node] }]);
  observer.emit([{ target: managed as unknown as Element, removedNodes: [managedInner as unknown as Node] }]);
  observer.emit([{ target: managed as unknown as Element, addedNodes: [pluginNode as unknown as Node] }]);
  observer.emit([{ target: managed as unknown as Element, removedNodes: [pluginNode as unknown as Node] }]);
  assert.equal(batches.length, 0);
  // An external actor removing a managed node (e.g. a guarded style) must be
  // delivered so owners can react instead of silently losing their node.
  observer.emit([{ target: body, removedNodes: [managed as unknown as Node] }]);
  assert.equal(batches.length, 1);
  // Official content added outside managed containers stays observable.
  observer.emit([{ target: body, addedNodes: [official as unknown as Node] }]);
  assert.equal(batches.length, 2);
  dispose();
});

test("sidebar tidy service shares owners, legacy class and CSS, then restores the entry state", () => {
  const key = Symbol.for("ekdp.sidebar-tidy.v1");
  const previous = Object.getOwnPropertyDescriptor(globalThis, key);
  const classes = new Set<string>();
  const attributes = new Map<string, string>([["data-existing", "kept"]]);
  const styleNodes: Array<{ dataset: Record<string, string>; textContent: string; remove(): void }> = [];
  const root = {
    classList: {
      contains: (name: string) => classes.has(name),
      toggle: (name: string, enabled: boolean) => enabled ? classes.add(name) : classes.delete(name),
    },
    getAttribute: (name: string) => attributes.get(name) ?? null,
    setAttribute: (name: string, value: string) => attributes.set(name, value),
    removeAttribute: (name: string) => attributes.delete(name),
    querySelector: () => null,
  };
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: {
      documentElement: root,
      body: {},
      hidden: false,
      visibilityState: "visible",
      createElement: () => {
        const style = { dataset: {} as Record<string, string>, textContent: "", remove() {} };
        styleNodes.push(style);
        return style;
      },
      head: { append(style: unknown) { styleNodes.push(style as typeof styleNodes[number]); } },
      querySelector: () => null,
    },
  });
  try {
    const service = installSidebarTidyService();
    const disposeTweaks = service.sync("tweaks", true);
    const duplicate = service.sync("tweaks", true);
    const disposeMonitor = service.sync("monitor", true);
    assert.equal(attributes.get("data-ekdp-sidebar-tidy-owners"), "tweaks,monitor");
    assert.equal(classes.has("ksb-sidebar-tidy"), true);
    assert.match(styleNodes[0]!.textContent, /html\.ksb-sidebar-tidy aside\.side \.ch/);
    assert.equal(attributes.get("data-ekdp-sidebar-tidy-owners"), "tweaks,monitor");
    assert.equal(attributes.get("data-ekdp-sidebar-tidy-owners"), "tweaks,monitor");
    disposeTweaks();
    assert.equal(attributes.get("data-ekdp-sidebar-tidy-owners"), "monitor");
    assert.equal(classes.has("ksb-sidebar-tidy"), true);
    disposeMonitor();
    assert.equal(attributes.has("data-ekdp-sidebar-tidy-owners"), false);
    assert.equal(attributes.get("data-existing"), "kept");
    assert.equal(classes.has("ksb-sidebar-tidy"), false);
    assert.equal(styleNodes[0]!.textContent.length! > 0, true);
    disposeMonitor();
  } finally {
    if (previousDocument) Object.defineProperty(globalThis, "document", previousDocument);
    else Reflect.deleteProperty(globalThis, "document");
    if (previous) Object.defineProperty(globalThis, key, previous);
    else Reflect.deleteProperty(globalThis, key);
  }
});

test("sidebar tidy safety accepts official controls but rejects unexpected visible header content", () => {
  const makeElement = (visible: boolean, className = "") => {
    const element = {
      className,
      parentElement: null as unknown,
      children: [] as unknown[],
      hidden: !visible,
      getBoundingClientRect: () => ({ width: visible ? 20 : 0, height: visible ? 20 : 0 }),
      querySelector: (selector: string) => className === "ch" && selector === ".ch-brand" ? (element as unknown as { brand?: unknown }).brand ?? null : null,
    };
    return element;
  };
  void makeElement;
  const header = makeElement(true, "ch");
  const brand = makeElement(true, "ch-brand");
  brand.parentElement = header;
  (header as unknown as { brand: unknown }).brand = brand;
  header.children = [brand];
  const doc = { querySelector: (selector: string) => selector === "aside.side .ch" ? header : brand } as unknown as Document;
  assert.equal(sidebarTidyHeaderSafe(doc), true);
  const unexpected = makeElement(true, "new-control");
  unexpected.parentElement = header;
  header.children.push(unexpected);
  assert.equal(sidebarTidyHeaderSafe(doc), false);
});

interface ThemeHarnessRequest {
  id?: string;
  action: string;
  payload: Record<string, unknown>;
}

interface ThemeHarness {
  root: Record<string, any> & { dataset: Record<string, string> };
  requests: ThemeHarnessRequest[];
  skinVars: Record<string, string>;
  handleRequest: (req: ThemeHarnessRequest) =>
    { ok: boolean; status: number; json: () => Promise<unknown> } | Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;
  emitThemeChange(attributeName: string): void;
  windowObj: Record<string, unknown>;
  install: () => Promise<{ status: string }>;
  themeObserver(): { options: MutationObserverInit | null; emit(attributeName: string): void };
  close(): Promise<void>;
}

const domObserverKeys = [Symbol.for("ekdp.dom-observer.v1"), Symbol.for("ekdp.sidebar-tidy.v1")];

function createThemeHarness(transport?: string): ThemeHarness {
  const makeNode = (tag: string) => ({
    tagName: tag.toUpperCase(),
    dataset: {} as Record<string, string>,
    style: { cssText: "", colorScheme: "", setProperty() {}, removeProperty() {} },
    className: "",
    children: [] as unknown[],
    isConnected: false,
    textContent: "",
    append(...items: unknown[]) { this.children.push(...items); },
    replaceChildren(...items: unknown[]) { this.children = [...items]; },
    remove() { this.isConnected = false; },
    setAttribute() {},
    removeAttribute() {},
    getAttribute: () => null,
    hasAttribute: () => false,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {},
  });
  const root = { ...makeNode("html"), nodeType: 1 } as ThemeHarness["root"];
  root.dataset.colorScheme = "light";
  const head = { ...makeNode("head"), nodeType: 1 };
  const body = { ...makeNode("body"), nodeType: 1 };
  const documentObj = {
    title: "", head, body, documentElement: root,
    createElement: makeNode,
    createTextNode: (text: string) => text,
    addEventListener() {}, removeEventListener() {},
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  const skinVars: Record<string, string> = {};
  const savedDescriptors = new Map<symbol, PropertyDescriptor | undefined>();
  for (const key of domObserverKeys) savedDescriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  for (const key of domObserverKeys) Reflect.deleteProperty(globalThis, key);
  class HarnessObserver {
    static instances: HarnessObserver[] = [];
    callback: (records: MutationRecord[]) => void;
    options: MutationObserverInit | null = null;
    constructor(callback: (records: MutationRecord[]) => void) { this.callback = callback; HarnessObserver.instances.push(this); }
    observe(_target: unknown, options: MutationObserverInit) { this.options = options; }
    disconnect() {}
    emit(attributeName: string) { this.callback([{ type: "attributes", target: root, attributeName, addedNodes: [], removedNodes: [] } as unknown as MutationRecord]); }
  }
  const requests: ThemeHarnessRequest[] = [];
  const harness: ThemeHarness = {
    root,
    requests,
    skinVars,
    handleRequest(req) {
      const result = req.action === "features.get" ? { multiSession: false } : {};
      return { ok: true, status: 200, json: async () => ({ protocol: 1, id: req.id, result }) };
    },
    emitThemeChange(attributeName) {
      for (const observer of HarnessObserver.instances) {
        if (observer.options?.attributeFilter?.includes(attributeName)) observer.emit(attributeName);
      }
    },
    windowObj: {},
    install: undefined as unknown as ThemeHarness["install"],
    themeObserver() {
      const observer = HarnessObserver.instances.find(observer => observer.options?.attributeFilter?.includes("data-ekdp-skin-active"));
      assert.ok(observer);
      return observer;
    },
    close: undefined as unknown as ThemeHarness["close"],
  };
  const windowObj: Record<string, unknown> = {
    addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
    location: { href: "app://renderer/index.html" },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    fetch: async (_url: string, init: { body: string }) => {
      const req = JSON.parse(init.body) as ThemeHarnessRequest & { id: string };
      if (req.action === "host.themeChanged") requests.push({ action: req.action, payload: req.payload });
      return harness.handleRequest(req);
    },
  };
  harness.windowObj = windowObj;
  const moduleSource = [
    "export function createEventChannel() { return { subscribe() { return () => {}; }, close() {} }; }",
    "export function createDOMContractState() { return {}; }",
    "export function evaluateDOMContracts() { return { probes: [], byId: {}, gates: {} }; }",
    "export function createEntryMountManager() { return { sync() {}, remove() {}, dispose() {} }; }",
    "export function createNativeHost(_t, _h, channel) { return { subscribe: (s, l) => channel.subscribe(s, l), close() {} }; }",
    "export function findSettingsDialogParts() { return null; }",
    "export function findOfficialSettingsPanel() { return null; }",
    "export function findOfficialSettingsSection() { return null; }",
    "export function findOfficialSettingsTab() { return null; }",
    "export function findSessionInfoKeepAliveAnchor() { return null; }",
    "export function findChatHeaderTail() { return null; }",
    "export function createPluginRuntime() { return { activate: async () => {}, deactivate() {}, dispose() {}, get() { return null; }, stats() { return {}; }, eventLoops() { return 0; }, invokeLocal() {} }; }",
    "export function loadPluginModule() { return {}; }",
    "export function pluginEntryPath(p) { return p; }",
    "export function mountSurface() { return { unmount() {} }; }",
    "export function mountMainAreaSurface() { return { setWidth() {}, width: 0, dispose() {} }; }",
  ].join("\n");
  const renderer = readFileSync("../internal/desktop/assets/renderer.js", "utf8");
  const tmpDir = mkdtempSync(join(tmpdir(), "ekd-theme-sync-"));
  let blobCounter = 0;
  const fakeURL = {
    createObjectURL(blob: { __text: string }) {
      const file = join(tmpDir, `mod-${++blobCounter}.mjs`);
      writeFileSync(file, blob.__text, "utf8");
      return pathToFileURL(file).href;
    },
    revokeObjectURL() {},
  };
  class FakeBlob { __text: string; constructor(parts: string[]) { this.__text = parts.join(""); } }
  const install = new Function(
    "window", "document", "MutationObserver", "URL", "Blob", "CustomEvent", "createProviderEnhance", "getComputedStyle",
    `${renderer}\nreturn installNativeRenderer;`,
  )(
    windowObj, documentObj, HarnessObserver, fakeURL, FakeBlob,
    class CustomEvent { type: string; detail: unknown; constructor(type: string, init?: { detail?: unknown }) { this.type = type; this.detail = init?.detail; } },
    () => ({ install() {}, remove() {}, clearDecorations() {} }),
    () => ({ getPropertyValue: (name: string) => root.dataset.ekdpSkinActive === "1" ? skinVars[name] ?? "" : "" }),
  ) as (options: Record<string, unknown>) => Promise<{ status: string }>;
  harness.install = () => install({ transport, endpoint: "http://bridge", bridgeKey: "key", surface: "host", coreURL: "http://127.0.0.1:1001", moduleSource, cssSource: "" });
  harness.close = async () => {
    await (windowObj.__ekdNativeUI as { remove(): Promise<void> }).remove();
    for (const key of domObserverKeys) {
      const saved = savedDescriptors.get(key);
      if (saved) Object.defineProperty(globalThis, key, saved);
      else Reflect.deleteProperty(globalThis, key);
    }
    rmSync(tmpDir, { recursive: true, force: true });
  };
  return harness;
}

test("Windows renderer-only sessions do not broadcast theme changes to a missing main process", async () => {
  const harness = createThemeHarness("windows-cdp-loopback");
  try {
    await harness.install();
    harness.root.dataset.colorScheme = "dark";
    harness.emitThemeChange("data-color-scheme");
    assert.deepEqual(harness.requests, []);
  } finally {
    await harness.close();
  }
});

test("theme synchronization sends directly without rAF and retries failures unconditionally", async () => {
  const harness = createThemeHarness();
  try {
    const { root, requests, install, themeObserver } = harness;
    let failNext = false;
    const baseHandler = harness.handleRequest.bind(harness);
    harness.handleRequest = req => {
      if (req.action === "host.themeChanged" && failNext) {
        failNext = false;
        return { ok: false, status: 500, json: async () => ({ protocol: 1, id: req.id ?? "", error: { code: "HTTP_500", message: "retry" } }) };
      }
      return baseHandler(req);
    };
    await install();
    failNext = true;
    const themeObserverInstance = themeObserver();
    assert.equal(themeObserverInstance.options?.subtree, false);
    root.dataset.colorScheme = "dark";
    themeObserverInstance.emit("data-color-scheme");
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.deepEqual(requests.map(item => item.payload.theme), ["dark"]);
    themeObserverInstance.emit("class");
    await new Promise(resolve => setTimeout(resolve, 300));
    assert.deepEqual(requests.map(item => item.payload.theme), ["dark", "dark"]);
  } finally {
    await harness.close();
  }
});

test("theme sync forwards the mirrored skin with rgba alpha intact and keeps build order under concurrency", async () => {
  const harness = createThemeHarness();
  try {
    const { root, requests, skinVars, install, themeObserver } = harness;
    let releaseFirst: (() => void) | null = null;
    const firstGate = new Promise<void>(resolve => { releaseFirst = resolve; });
    let firstSeen = false;
    const baseHandler = harness.handleRequest.bind(harness);
    harness.handleRequest = async req => {
      if (req.action === "host.themeChanged" && !firstSeen) {
        firstSeen = true;
        await firstGate;
      }
      return baseHandler(req);
    };
    root.dataset.ekdpSkinActive = "1";
    root.dataset.ekdpEffectiveScheme = "dark";
    skinVars["--ekdp-surface"] = "rgba(250, 248, 242, 0.9)";
    skinVars["--ekdp-text"] = "rgb(20, 20, 20)";
    await install();
    const themeObserverInstance = themeObserver();
    themeObserverInstance.emit("data-color-scheme");
    root.dataset.ekdpEffectiveScheme = "light";
    themeObserverInstance.emit("data-ekdp-effective-scheme");
    await new Promise(resolve => setTimeout(resolve, 30));
    // Dispatch stays synchronous: both snapshots reach the bridge in build
    // order even while the first request is still awaiting its response.
    assert.equal(requests.length, 2);
    assert.equal(requests[0]!.payload.skinBg, "rgba(250, 248, 242, 0.9)");
    assert.match(String(requests[0]!.payload.skinCss), /rgba\(250, 248, 242, 0\.9\)/);
    assert.equal(requests[0]!.payload.theme, "dark");
    assert.equal(requests[0]!.payload.themeEpoch, 1);
    assert.equal(requests[0]!.payload.themeSeq, 1);
    assert.equal(requests[1]!.payload.theme, "light");
    assert.equal(requests[1]!.payload.themeEpoch, 1);
    assert.equal(requests[1]!.payload.themeSeq, 2);
    releaseFirst!();
    await new Promise(resolve => setTimeout(resolve, 30));
    // A redundant mutation after both succeeded must not resend anything.
    themeObserverInstance.emit("class");
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(requests.length, 2);
  } finally {
    await harness.close();
  }
});

test("theme sync honors only the latest pending sequence across stale responses", async () => {
  const harness = createThemeHarness();
  try {
    const { root, requests, install, themeObserver } = harness;
    let releaseFirst: (() => void) | null = null;
    const firstGate = new Promise<void>(resolve => { releaseFirst = resolve; });
    const slowSeqs = new Set<number>();
    const baseHandler = harness.handleRequest.bind(harness);
    harness.handleRequest = async req => {
      if (req.action === "host.themeChanged") {
        const seq = Number((req.payload as { themeSeq?: number }).themeSeq);
        if (slowSeqs.has(seq)) await firstGate;
      }
      return baseHandler(req);
    };
    await install();
    const themeObserverInstance = themeObserver();
    // seq 1 (dark) goes out slow and still in flight; the newer snapshot for
    // the same state is dispatched right away and succeeds.
    slowSeqs.add(1);
    root.dataset.colorScheme = "dark";
    themeObserverInstance.emit("data-color-scheme");
    root.dataset.colorScheme = "light";
    themeObserverInstance.emit("data-color-scheme");
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(requests.length, 2);
    // seq 3 fails: its retry must rebuild from current state and resend.
    slowSeqs.add(3);
    let thirdFailures = 0;
    harness.handleRequest = async req => {
      if (req.action === "host.themeChanged" && Number((req.payload as { themeSeq?: number }).themeSeq) === 3) {
        thirdFailures += 1;
        if (thirdFailures === 1) return { ok: false, status: 500, json: async () => ({ protocol: 1, id: req.id ?? "", error: { code: "HTTP_500", message: "retry" } }) };
      }
      return baseHandler(req);
    };
    root.dataset.colorScheme = "dark";
    themeObserverInstance.emit("data-color-scheme");
    releaseFirst!();
    await new Promise(resolve => setTimeout(resolve, 400));
    const themes = requests.map(item => item.payload.theme);
    const seqs = requests.map(item => item.payload.themeSeq);
    assert.deepEqual(themes, ["dark", "light", "dark", "dark"]);
    assert.deepEqual(seqs, [1, 2, 3, 4]);
  } finally {
    await harness.close();
  }
});

test("failure retry resends the current snapshot even when an older request won", async () => {
  const harness = createThemeHarness();
  try {
    const { root, requests, install, themeObserver } = harness;
    let releaseFirst: (() => void) | null = null;
    const firstGate = new Promise<void>(resolve => { releaseFirst = resolve; });
    let firstSeen = false;
    const baseHandler = harness.handleRequest.bind(harness);
    harness.handleRequest = async req => {
      if (req.action === "host.themeChanged") {
        const seq = Number((req.payload as { themeSeq?: number }).themeSeq);
        if (seq === 1 && !firstSeen) {
          firstSeen = true;
          await firstGate;
        }
        if (seq === 2) return { ok: false, status: 500, json: async () => ({ protocol: 1, id: req.id ?? "", error: { code: "HTTP_500", message: "fail" } }) };
      }
      return baseHandler(req);
    };
    await install();
    const themeObserverInstance = themeObserver();
    // seq1 (dark) is held in flight; seq2 (light, the current DOM state) is
    // dispatched and fails. seq1 then succeeds late — bootstrap applies the
    // older dark theme, and nothing advanced any remembered snapshot.
    root.dataset.colorScheme = "dark";
    themeObserverInstance.emit("data-color-scheme");
    root.dataset.colorScheme = "light";
    themeObserverInstance.emit("data-color-scheme");
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(requests.length, 2);
    releaseFirst!();
    // The retry must resend the current snapshot unconditionally: skipping it
    // because the snapshot matches the unadvanced previous would leave the
    // HUD on the older dark theme until the next real change.
    await new Promise(resolve => setTimeout(resolve, 400));
    assert.deepEqual(requests.map(item => item.payload.theme), ["dark", "light", "light"]);
    assert.deepEqual(requests.map(item => item.payload.themeSeq), [1, 2, 3]);
  } finally {
    await harness.close();
  }
});

test("a stale verdict is not a failure: no retry churn after it", async () => {
  const harness = createThemeHarness();
  try {
    const { root, requests, install, themeObserver } = harness;
    const baseHandler = harness.handleRequest.bind(harness);
    harness.handleRequest = req => {
      if (req.action === "host.themeChanged") {
        return { ok: true, status: 200, json: async () => ({ protocol: 1, id: req.id ?? "", result: { stale: true } }) };
      }
      return baseHandler(req);
    };
    await install();
    root.dataset.colorScheme = "dark";
    themeObserver().emit("data-color-scheme");
    await new Promise(resolve => setTimeout(resolve, 300));
    assert.equal(requests.length, 1);
    assert.equal(requests[0]!.payload.theme, "dark");
  } finally {
    await harness.close();
  }
});

test("host self-writes converge on the shared bus: managed additions stay silent, removals deliver", () => {
  ObserverDouble.instances = [];
  const bodyNode = node(1);
  const body = bodyNode as unknown as Element;
  const managedRoot = node(1, true);
  managedRoot.parentNode = bodyNode;
  const managedChild = node(1);
  managedChild.parentNode = managedRoot;
  const hub = createSharedDOMObserver(ObserverDouble as unknown as typeof MutationObserver);
  let ensureCalls = 0;
  const dispose = hub.observe({ target: body, childList: true, subtree: true }, records => {
    const kind = classifyBodyMutations(records);
    if (kind === "ignore") return;
    ensureCalls += 1;
  });
  const observer = ObserverDouble.instances[0]!;
  // Bursts of host self-writes (every created node is marked) must not loop
  // ensure; the bus filters them before classifyBodyMutations ever sees them.
  // Nested plugin changes inside managed containers follow the same rule.
  const pluginNode = node(1);
  pluginNode.parentNode = managedRoot;
  for (let burst = 0; burst < 50; burst += 1) {
    const fresh = node(1);
    fresh.parentNode = managedRoot;
    observer.emit([
      { target: body, addedNodes: [managedChild as unknown as Node] },
      { target: managedRoot as unknown as Element, addedNodes: [fresh as unknown as Node] },
      { target: managedRoot as unknown as Element, addedNodes: [pluginNode as unknown as Node] },
      { target: managedRoot as unknown as Element, removedNodes: [pluginNode as unknown as Node] },
    ]);
  }
  assert.equal(ensureCalls, 0);
  // External writes deliver exactly once each.
  observer.emit([{ target: body, addedNodes: [node(1) as unknown as Node] }]);
  observer.emit([{ target: body, addedNodes: [node(1) as unknown as Node] }]);
  assert.equal(ensureCalls, 2);
  // An external removal of a managed node delivers once so guards can react.
  observer.emit([{ target: body, removedNodes: [managedChild as unknown as Node] }]);
  assert.equal(ensureCalls, 3);
  dispose();
  dispose();
});

test("host sources route every created element through markSelfManaged", () => {
  const sources = [
    "src/host/slot-engine.ts",
    "src/host/extensions.ts",
    "src/plugin-runtime/entries.ts",
    "src/host/plugin-host.ts",
    "src/host/index.ts",
    "src/host/sidebar-tidy.ts",
  ];
  for (const rel of sources) {
    const source = readFileSync(rel, "utf8");
    for (const [index, line] of source.split("\n").entries()) {
      if (!/\.createElement\(|\.createElementNS\(|\.cloneNode\(/.test(line)) continue;
      assert.match(line, /markSelfManaged/, `${rel}:${index + 1} creates an element without markSelfManaged`);
    }
  }
});

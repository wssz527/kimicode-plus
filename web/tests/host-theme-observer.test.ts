import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { createSharedDOMObserver } from "../src/host/dom-observer.js";
import { installSidebarTidyService, sidebarTidyHeaderSafe } from "../src/host/sidebar-tidy.js";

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

test("theme synchronization sends directly without rAF and only advances previous after success", async () => {
  const renderer = readFileSync("../internal/desktop/assets/renderer.js", "utf8");
  const tmpDir = mkdtempSync(join(tmpdir(), "ekd-theme-sync-"));
  const testKey = "__EKD_THEME_SYNC_TEST__";
  try {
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
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener() {},
      removeEventListener() {},
    });
    const root = { ...makeNode("html"), nodeType: 1 };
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
    class ObserverDouble {
      static instances: ObserverDouble[] = [];
      callback: (records: MutationRecord[]) => void;
      options: MutationObserverInit | null = null;
      constructor(callback: (records: MutationRecord[]) => void) { this.callback = callback; ObserverDouble.instances.push(this); }
      observe(_target: unknown, options: MutationObserverInit) { this.options = options; }
      disconnect() {}
      emit(attributeName: string) { this.callback([{ type: "attributes", target: root, attributeName, addedNodes: [], removedNodes: [] } as unknown as MutationRecord]); }
    }
    const requests: Array<{ action: string; payload: Record<string, unknown> }> = [];
    let failNext = false;
    const windowObj: Record<string, unknown> = {
      addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
      location: { href: "app://renderer/index.html" },
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      fetch: async (_url: string, init: { body: string }) => {
        const req = JSON.parse(init.body) as { id: string; action: string; payload: Record<string, unknown> };
        if (req.action === "host.themeChanged") {
          requests.push({ action: req.action, payload: req.payload });
          if (failNext) {
            failNext = false;
            return { ok: false, status: 500, json: async () => ({ protocol: 1, id: req.id, error: { code: "HTTP_500", message: "retry" } }) };
          }
        }
        const result = req.action === "features.get" ? { multiSession: false } : {};
        return { ok: true, status: 200, json: async () => ({ protocol: 1, id: req.id, result }) };
      },
    };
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
      "window", "document", "MutationObserver", "URL", "Blob", "CustomEvent", "createProviderEnhance",
      `${renderer}\nreturn installNativeRenderer;`,
    )(
      windowObj, documentObj, ObserverDouble, fakeURL, FakeBlob,
      class CustomEvent { type: string; detail: unknown; constructor(type: string, init?: { detail?: unknown }) { this.type = type; this.detail = init?.detail; } },
      () => ({ install() {}, remove() {}, clearDecorations() {} }),
    ) as (options: Record<string, unknown>) => Promise<{ status: string }>;
    await install({ endpoint: "http://bridge", bridgeKey: "key", surface: "host", coreURL: "http://127.0.0.1:1001", moduleSource, cssSource: "" });
    failNext = true;
    const themeObserver = ObserverDouble.instances.find(observer => observer.options?.attributeFilter?.includes("data-ekdp-skin-active"));
    assert.ok(themeObserver);
    assert.equal(themeObserver.options?.subtree, false);
    root.dataset.colorScheme = "dark";
    themeObserver.emit("data-color-scheme");
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.deepEqual(requests.map(item => item.payload.theme), ["dark"]);
    themeObserver.emit("class");
    await new Promise(resolve => setTimeout(resolve, 300));
    assert.deepEqual(requests.map(item => item.payload.theme), ["dark", "dark"]);
    await (windowObj.__ekdNativeUI as { remove(): Promise<void> }).remove();
  } finally {
    delete (globalThis as Record<string, unknown>)[testKey];
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

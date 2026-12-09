import assert from "node:assert/strict";
import { test } from "node:test";
import { watchHostTheme } from "../src/plugin-runtime/theme-watch.js";

const BUS_KEY = Symbol.for("ekdp.dom-observer.v1");

interface FakeElement {
  nodeType: number;
  hasAttribute(name: string): boolean;
}

function fakeElement(): FakeElement {
  return { nodeType: 1, hasAttribute: () => false };
}

class HubDouble {
  version = 1;
  calls: Array<{ target: unknown; options: Record<string, unknown> }> = [];
  callbacks: Array<() => void> = [];
  released = 0;
  observe(options: { target: unknown; attributes?: boolean; attributeFilter?: readonly string[] }, callback: () => void): () => void {
    this.calls.push({ target: options.target, options: options as Record<string, unknown> });
    this.callbacks.push(callback);
    return () => { this.released += 1; };
  }
  emit() {
    for (const callback of [...this.callbacks]) callback();
  }
}

function fakeDocument(): Document {
  const root = fakeElement();
  return {
    documentElement: root,
    defaultView: {
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    },
  } as unknown as Document;
}

function withBus(value: HubDouble | undefined, run: () => void): void {
  const previous = Object.getOwnPropertyDescriptor(globalThis, BUS_KEY);
  if (value === undefined) Reflect.deleteProperty(globalThis, BUS_KEY);
  else Object.defineProperty(globalThis, BUS_KEY, { configurable: true, value, enumerable: false, writable: false });
  try {
    run();
  } finally {
    if (previous) Object.defineProperty(globalThis, BUS_KEY, previous);
    else Reflect.deleteProperty(globalThis, BUS_KEY);
  }
}

test("theme watch subscribes through the shared DOM bus and releases it on the last dispose", () => {
  const hub = new HubDouble();
  const doc = fakeDocument();
  withBus(hub, () => {
    const seen: string[] = [];
    const first = watchHostTheme(doc, () => seen.push("first"));
    const second = watchHostTheme(doc, () => seen.push("second"));
    assert.equal(hub.calls.length, 1);
    assert.equal(hub.calls[0]!.target, doc.documentElement);
    assert.deepEqual(hub.calls[0]!.options.attributeFilter, ["data-color-scheme", "data-theme"]);
    assert.equal(hub.calls[0]!.options.attributes, true);
    hub.emit();
    assert.deepEqual(seen, ["first", "second"]);
    first.dispose();
    hub.emit();
    assert.deepEqual(seen, ["first", "second", "second"]);
    second.dispose();
    assert.equal(hub.released, 1);
    const third = watchHostTheme(doc, () => {});
    assert.equal(hub.calls.length, 2);
    third.dispose();
    assert.equal(hub.released, 2);
  });
});

test("theme watch keeps one bus subscription for concurrent listeners and never notifies idle", () => {
  const hub = new HubDouble();
  const doc = fakeDocument();
  withBus(hub, () => {
    const first = watchHostTheme(doc, () => {});
    const second = watchHostTheme(doc, () => {});
    assert.equal(hub.calls.length, 1);
    first.dispose();
    assert.equal(hub.released, 0);
    second.dispose();
    assert.equal(hub.released, 1);
    // No timer and no subscription remain: a fresh watch re-subscribes.
    const third = watchHostTheme(doc, () => {});
    third.dispose();
    assert.equal(hub.released, 2);
  });
});

test("theme watch falls back to its own observer when the bus is absent", () => {
  const doc = fakeDocument();
  withBus(undefined, () => {
    const observed: Array<{ target: unknown; options: MutationObserverInit }> = [];
    const instances: Array<{ callback: () => void }> = [];
    let disconnected = 0;
    class FallbackObserver {
      constructor(readonly callback: () => void) { instances.push(this); }
      observe(target: unknown, options: MutationObserverInit) { observed.push({ target, options }); }
      disconnect() { disconnected += 1; }
    }
    const previous = Object.getOwnPropertyDescriptor(globalThis, "MutationObserver");
    Object.defineProperty(globalThis, "MutationObserver", { configurable: true, value: FallbackObserver });
    try {
      const seen: string[] = [];
      const subscription = watchHostTheme(doc, () => seen.push("hit"));
      assert.equal(observed.length, 1);
      assert.equal(observed[0]!.target, doc.documentElement);
      assert.deepEqual(observed[0]!.options.attributeFilter, ["data-color-scheme", "data-theme"]);
      instances[0]!.callback();
      assert.deepEqual(seen, ["hit"]);
      subscription.dispose();
      assert.equal(disconnected, 1);
      const next = watchHostTheme(doc, () => {});
      assert.equal(observed.length, 2);
      next.dispose();
      assert.equal(disconnected, 2);
    } finally {
      if (previous) Object.defineProperty(globalThis, "MutationObserver", previous);
      else Reflect.deleteProperty(globalThis, "MutationObserver");
    }
  });
});

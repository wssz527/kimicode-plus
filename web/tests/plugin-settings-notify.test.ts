import test from "node:test";
import assert from "node:assert/strict";
import { createPluginRuntime } from "../src/plugin-runtime/runtime.js";
import type { PluginSettingsSchema } from "../src/plugin-runtime/context.js";
import type { RuntimeRequest } from "../src/plugin-runtime/context.js";
import { createPluginSettingsSavedNotifier } from "../src/host/plugin-host.js";
import { FakeDocument, type FakeElement } from "./helpers/fake-dom.js";

const flush = async (ms = 20) => {
  await new Promise(resolve => setTimeout(resolve, ms));
};

function memoryStorageRequest(options: { failSet?: boolean; beforeSet?: (key: string) => Promise<void> } = {}) {
  const values = new Map<string, string>();
  const request: RuntimeRequest = async (path, body) => {
    const { params } = body as { params: { key: string; value?: unknown } };
    if (path.endsWith("/storage.get")) {
      return { value: { found: values.has(params.key), value: values.get(params.key) } };
    }
    if (path.endsWith("/storage.set")) {
      if (options.failSet) throw new Error("storage quota exceeded");
      await options.beforeSet?.(params.key);
      values.set(params.key, JSON.stringify(params.value));
      return { value: true };
    }
    if (path.endsWith("/storage.delete")) {
      values.delete(params.key);
      return { value: true };
    }
    return { value: {} };
  };
  return { request, values };
}

const schema: PluginSettingsSchema = {
  fields: [
    { key: "endpoint", type: "string", default: "https://example.com" },
    { key: "interval", type: "number", min: 5, max: 60, default: 15 },
  ],
};

function findSaveButton(root: FakeElement): FakeElement {
  const forms = root.querySelectorAll("[data-ekdp-schema-form]");
  assert.equal(forms.length, 1, "expected exactly one schema form");
  const btn = forms[0]!.querySelector(".ekdp-kit-btn--primary");
  assert.ok(btn, "schema form must render a primary save button");
  return btn!;
}

function fieldInput(root: FakeElement, key: string) {
  const field = root.querySelector(`[data-ekdp-field-key="${key}"]`);
  assert.ok(field, `field ${key} must exist`);
  const input = field!.querySelector("input");
  assert.ok(input, `input for ${key} must exist`);
  return input! as unknown as HTMLInputElement;
}

test("H5: pure schema settings notify once per successful save and never on invalid input or failed write", async () => {
  const doc = new FakeDocument();
  const tokens: string[] = [];
  const transport = memoryStorageRequest();
  const runtime = createPluginRuntime({
    slots: {},
    request: transport.request,
    document: doc as unknown as Document,
    onPluginSettingsSaved: token => { tokens.push(token); },
  });
  const active = await runtime.activate(
    { activate: () => {} },
    { id: "test.h5.pure", version: "1.0.0", granted: ["storage"], token: "tok-pure-1", contributes: { settingsSchema: schema } },
  );
  const host = doc.createElement("div") as unknown as HTMLElement;
  doc.body.append(host as unknown as FakeElement);
  const handle = await active.mountSettings(null, host);
  const root = host as unknown as FakeElement;
  const saveBtn = findSaveButton(root);

  saveBtn.click();
  await flush();
  assert.equal(transport.values.get("interval"), "15");
  assert.equal(tokens.length, 1, "valid save notifies once");
  assert.equal(tokens[0], "tok-pure-1");

  fieldInput(root, "interval").value = "2";
  saveBtn.click();
  await flush();
  assert.equal(tokens.length, 1, "validation failure must not notify");

  fieldInput(root, "interval").value = "20";
  const failingTransport = memoryStorageRequest({ failSet: true });
  const failingRuntime = createPluginRuntime({
    slots: {},
    request: failingTransport.request,
    document: doc as unknown as Document,
    onPluginSettingsSaved: token => { tokens.push(token); },
  });
  const failingActive = await failingRuntime.activate(
    { activate: () => {} },
    { id: "test.h5.fail", version: "1.0.0", granted: ["storage"], token: "tok-fail", contributes: { settingsSchema: schema } },
  );
  const failHost = doc.createElement("div") as unknown as HTMLElement;
  doc.body.append(failHost as unknown as FakeElement);
  await failingActive.mountSettings(null, failHost);
  findSaveButton(failHost as unknown as FakeElement).click();
  await flush();
  assert.equal(tokens.length, 1, "storage write failure must not notify");

  handle.dispose();
  failingRuntime.dispose();
  runtime.dispose();
});

test("H5: disposing a mounted settings page during the last storage write suppresses the late host notification", async () => {
  const doc = new FakeDocument();
  const calls: string[] = [];
  let complete!: () => void;
  let writing!: () => void;
  const pending = new Promise<void>(resolve => { complete = resolve; });
  const started = new Promise<void>(resolve => { writing = resolve; });
  const transport = memoryStorageRequest({ beforeSet: async key => {
    if (key === "interval") { writing(); await pending; }
  } });
  const runtime = createPluginRuntime({
    slots: {}, request: transport.request, document: doc as unknown as Document,
    onPluginSettingsSaved: createPluginSettingsSavedNotifier({
      windowsLoopback: false, nativeFeatures: ["plugin.settingsChanged"],
      request: async action => { calls.push(action); },
    }),
  });
  try {
    const active = await runtime.activate({ activate: () => {} }, {
      id: "test.h5.dispose", version: "1.0.0", granted: ["storage"], token: "tok-dispose",
      contributes: { settingsSchema: schema },
    });
    const host = doc.createElement("div");
    doc.body.append(host);
    const page = await active.mountSettings(null, host as unknown as HTMLElement);
    fieldInput(host, "interval").value = "27";
    findSaveButton(host).click();
    await started;
    page.dispose();
    complete();
    await flush(0);
    assert.equal(transport.values.get("interval"), "27");
    assert.deepEqual(calls, []);
  } finally {
    complete();
    runtime.dispose();
  }
});

test("H5: mixed schema + custom settings page notifies once per schema save and custom-only page never notifies automatically", async () => {
  const doc = new FakeDocument();
  const tokens: string[] = [];
  const transport = memoryStorageRequest();
  const runtime = createPluginRuntime({
    slots: {},
    request: transport.request,
    document: doc as unknown as Document,
    onPluginSettingsSaved: token => { tokens.push(token); },
  });

  const mixedActive = await runtime.activate(
    { activate: () => {} },
    {
      id: "test.h5.mixed",
      version: "1.0.0",
      granted: ["storage", "ui:settings"],
      token: "tok-mixed",
      contributes: { settingsSchema: schema },
    },
  );
  const mixedHost = doc.createElement("div") as unknown as HTMLElement;
  doc.body.append(mixedHost as unknown as FakeElement);
  const mixedHandle = await mixedActive.mountSettings(
    { renderSettings: (_ctx, el) => { el.append((el.ownerDocument as unknown as Document).createElement("p")); } },
    mixedHost,
  );
  findSaveButton(mixedHost as unknown as FakeElement).click();
  await flush();
  assert.deepEqual(tokens, ["tok-mixed"], "mixed settings schema save must notify exactly once");
  mixedHandle.dispose();

  const customOnly = await runtime.activate(
    { activate: () => {} },
    { id: "test.h5.custom", version: "1.0.0", granted: ["ui:settings"], token: "tok-custom" },
  );
  const customHost = doc.createElement("div") as unknown as HTMLElement;
  doc.body.append(customHost as unknown as FakeElement);
  const customHandle = await customOnly.mountSettings(
    { renderSettings: (_ctx, el) => { el.append((el.ownerDocument as unknown as Document).createElement("button")); } },
    customHost,
  );
  (customHost as unknown as FakeElement).querySelector("button")!.click();
  await flush();
  assert.deepEqual(tokens, ["tok-mixed"], "custom settings save without schema hook must not synthesize a notification");
  customHandle.dispose();
  runtime.dispose();
});

test("H5: createPluginSettingsSavedNotifier gates on nativeFeatures and loopback and swallows bridge errors", async () => {
  const calls: Array<{ action: string; payload?: Record<string, unknown> }> = [];
  const enabled = createPluginSettingsSavedNotifier({
    windowsLoopback: false,
    nativeFeatures: ["hud.compact", "plugin.settingsChanged"],
    request: async (action: string, payload?: Record<string, unknown>) => { calls.push({ action, payload }); },
  });
  enabled("tok-abc");
  await flush(5);

  const noCap = createPluginSettingsSavedNotifier({
    windowsLoopback: false,
    nativeFeatures: ["hud.compact"],
    request: async (action: string, payload?: Record<string, unknown>) => { calls.push({ action, payload }); },
  });
  noCap("tok-abc");

  const winLoopback = createPluginSettingsSavedNotifier({
    windowsLoopback: true,
    nativeFeatures: ["plugin.settingsChanged"],
    request: async (action: string, payload?: Record<string, unknown>) => { calls.push({ action, payload }); },
  });
  winLoopback("tok-abc");

  enabled("");
  await flush(5);
  assert.equal(calls.length, 1, "old bootstrap, loopback and empty token must not send bridge requests");
  assert.deepEqual(calls, [{ action: "host.pluginSettingsChanged", payload: { token: "tok-abc" } }]);

  let unhandled = 0;
  const onUnhandled = () => { unhandled += 1; };
  process.on("unhandledRejection", onUnhandled);
  try {
    const failing = createPluginSettingsSavedNotifier({
      windowsLoopback: false,
      nativeFeatures: ["plugin.settingsChanged"],
      request: async () => { throw new Error("bridge gone"); },
    });
    failing("tok-err");
    await flush(15);
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
  assert.equal(unhandled, 0, "bridge rejection must be caught");
});

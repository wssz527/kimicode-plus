import assert from "node:assert/strict";
import { test } from "node:test";
import { FakeDocument, FakeElement, type FakeEvent } from "./helpers/fake-dom.js";

const modelConfigUrl = new URL("../../../../plugins/model-config/renderer.js", import.meta.url).href;

interface ModelConfigModule {
  PLUGIN_ID: string;
  OPEN_COMMAND_ID: string;
  activate(ctx: unknown): Promise<() => void>;
  renderSettings(ctx: unknown, element: unknown): () => void;
  setNativeInputValue(input: unknown, nextValue: string | number): boolean;
  resolveTableProviderId(form: unknown, items: unknown[], rowIds: string[], opts?: Record<string, unknown>): {
    providerId: string;
    status: string;
    readonly: boolean;
    managed: boolean;
    reason: string;
  };
}

const modelConfig = await import(modelConfigUrl) as ModelConfigModule;

const flushMicrotasks = async (rounds = 24) => {
  for (let i = 0; i < rounds; i += 1) {
    await Promise.resolve();
  }
};

class TableTestElement extends FakeElement {
  type = "";
  disabled = false;
  checked = false;
  placeholder = "";
  title = "";
  private _value = "";
  private _rootNode: unknown = null;
  readonly dispatched: Array<{ type: string; bubbles: boolean }> = [];
  readonly nativeSetLog: string[] = [];

  constructor(tagName = "div", className = "") {
    super(tagName, className);
  }

  get value(): string {
    return this._value;
  }

  set value(next: string) {
    this._value = String(next ?? "");
  }

  setValueViaNativeProto(next: string): void {
    const str = String(next ?? "");
    this._value = str;
    this.nativeSetLog.push(str);
  }

  setRootNode(root: unknown): void {
    this._rootNode = root;
    for (const child of this.children) {
      if (child instanceof TableTestElement) child.setRootNode(root);
    }
  }

  getRootNode(): unknown {
    if (this._rootNode) return this._rootNode;
    let cur: FakeElement | null = this;
    while (cur.parentElement) cur = cur.parentElement;
    if (cur instanceof TableTestElement && cur._rootNode) return cur._rootNode;
    return this.ownerDocument;
  }

  override append(...nodes: FakeElement[]): void {
    super.append(...nodes);
    if (this._rootNode) {
      for (const node of nodes) {
        if (node instanceof TableTestElement) node.setRootNode(this._rootNode);
      }
    }
  }

  before(...nodes: FakeElement[]): void {
    const parent = this.parentElement;
    if (!parent) return;
    for (const node of nodes) {
      parent.insertBefore(node, this);
    }
  }

  override dispatchEvent(event: unknown): boolean {
    const ev = event as { type: string; bubbles?: boolean; target?: unknown };
    this.dispatched.push({ type: ev.type, bubbles: Boolean(ev.bubbles) });
    const wrapped = {
      type: ev.type,
      bubbles: Boolean(ev.bubbles),
      target: this,
      preventDefault: () => {},
      stopPropagation: () => {},
    };
    super.dispatchEvent(wrapped);
    if (ev.bubbles && this.parentElement) {
      this.parentElement.dispatchEvent(wrapped);
    }
    return true;
  }

  focus(): void {
    // no-op for synthetic focus
  }
}

class MockShadowRoot extends TableTestElement {
  override readonly nodeType = 11 as unknown as 1;
  readonly host: TableTestElement;

  constructor(host: TableTestElement) {
    super("#shadow-root");
    this.host = host;
    this.ownerDocument = host.ownerDocument;
    this.isConnected = true;
    this.setRootNode(this);
  }
}

class TableTestDocument extends FakeDocument {
  readonly nodeType = 9;
  defaultView: Record<string, unknown>;
  private docListeners = new Map<string, Array<(e: FakeEvent) => void>>();

  constructor(win: Record<string, unknown>) {
    super();
    this.defaultView = win;
    this.head = new TableTestElement("head");
    this.body = new TableTestElement("body");
    this.head.ownerDocument = this;
    this.body.ownerDocument = this;
    this.head.isConnected = true;
    this.body.isConnected = true;
  }

  override createElement(tag: string): TableTestElement {
    const el = new TableTestElement(tag);
    el.ownerDocument = this;
    return el;
  }

  createElementNS(_ns: string, tag: string): TableTestElement {
    return this.createElement(tag);
  }

  createTextNode(text: string): TableTestElement {
    const node = this.createElement("span");
    node.textContent = text;
    return node;
  }

  override addEventListener(type: string, fn: (e: FakeEvent) => void): void {
    const list = this.docListeners.get(type) ?? [];
    list.push(fn);
    this.docListeners.set(type, list);
  }

  override removeEventListener(type: string, fn: (e: FakeEvent) => void): void {
    const list = this.docListeners.get(type);
    if (!list) return;
    const idx = list.indexOf(fn);
    if (idx >= 0) list.splice(idx, 1);
  }

  dispatchDocEvent(type: string, event: FakeEvent): void {
    for (const fn of [...(this.docListeners.get(type) ?? [])]) {
      fn(event);
    }
  }

  docListenerCount(type: string): number {
    return this.docListeners.get(type)?.length ?? 0;
  }
}

function createHarness() {
  const windowEvents: Array<{ type: string; detail?: unknown }> = [];
  const winListeners = new Map<string, Set<(e: unknown) => void>>();
  let observerActive = 0;
  let observerDisconnects = 0;
  const observerCallbacks = new Set<(records: unknown[]) => void>();

  class MockMutationObserver {
    #cb: (records: unknown[]) => void;
    #active = false;
    constructor(cb: (records: unknown[]) => void) {
      this.#cb = cb;
    }
    observe() {
      if (!this.#active) {
        this.#active = true;
        observerActive += 1;
        observerCallbacks.add(this.#cb);
      }
    }
    disconnect() {
      if (this.#active) {
        this.#active = false;
        observerActive -= 1;
        observerDisconnects += 1;
        observerCallbacks.delete(this.#cb);
      }
    }
  }

  const nativeSetterCalls: Array<{ target: TableTestElement; value: string }> = [];
  class MockHTMLInputElement {}
  Object.defineProperty(MockHTMLInputElement.prototype, "value", {
    configurable: true,
    get() {
      return (this as TableTestElement).value;
    },
    set(next: string) {
      nativeSetterCalls.push({ target: this as TableTestElement, value: String(next) });
      (this as TableTestElement).setValueViaNativeProto(next);
    },
  });

  const win: Record<string, unknown> = {
    Event,
    CustomEvent,
    MutationObserver: MockMutationObserver,
    HTMLInputElement: MockHTMLInputElement,
    addEventListener(type: string, fn: (e: unknown) => void) {
      const set = winListeners.get(type) ?? new Set();
      set.add(fn);
      winListeners.set(type, set);
    },
    removeEventListener(type: string, fn: (e: unknown) => void) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev: Event & { detail?: unknown }) {
      windowEvents.push({ type: ev.type, detail: ev.detail });
      for (const fn of [...(winListeners.get(ev.type) ?? [])]) {
        fn(ev);
      }
      return true;
    },
  };

  const doc = new TableTestDocument(win);
  const triggerMutations = (records: unknown[] = []) => {
    for (const cb of [...observerCallbacks]) cb(records);
  };

  return {
    doc,
    win,
    windowEvents,
    nativeSetterCalls,
    triggerMutations,
    observerStats: () => ({ active: observerActive, disconnects: observerDisconnects }),
    windowListenerCount: () => {
      let total = 0;
      for (const set of winListeners.values()) total += set.size;
      return total;
    },
  };
}

function buildOfficialProviderForm(
  doc: TableTestDocument,
  {
    providerName = "team",
    rows = [
      { id: "alpha", context: "131072", name: "Alpha" },
      { id: "beta", context: "65536", name: "Beta" },
    ],
    wrapInAddPage = false,
  }: {
    providerName?: string;
    rows?: Array<{ id: string; context: string; name?: string }>;
    wrapInAddPage?: boolean;
  } = {},
) {
  const dialog = doc.createElement("section");
  dialog.className = "settings-dialog";
  dialog.setAttribute("role", "dialog");

  const form = doc.createElement("div");
  form.className = "pf";

  const backBtn = doc.createElement("button");
  backBtn.className = "pf-back";
  backBtn.textContent = "返回";

  const field = doc.createElement("div");
  field.className = "pf-field";
  const nameInput = doc.createElement("input");
  nameInput.className = "ui-input";
  nameInput.value = providerName;
  field.append(nameInput);

  const table = doc.createElement("div");
  table.className = "pmt";
  const head = doc.createElement("div");
  head.className = "pmt-grid pmt-head";
  const h1 = doc.createElement("span");
  h1.textContent = "模型 ID";
  const h2 = doc.createElement("span");
  h2.textContent = "上下文";
  const h3 = doc.createElement("span");
  h3.textContent = "显示名称";
  const h4 = doc.createElement("span");
  head.append(h1, h2, h3, h4);
  table.append(head);

  const addRow = (item: { id: string; context: string; name?: string }) => {
    const row = doc.createElement("div");
    row.className = "pmt-grid";
    const idInput = doc.createElement("input");
    idInput.className = "ui-input";
    idInput.value = item.id;
    const ctxInput = doc.createElement("input");
    ctxInput.className = "ui-input";
    ctxInput.value = item.context;
    const displayInput = doc.createElement("input");
    displayInput.className = "ui-input";
    displayInput.value = item.name ?? "";
    const removeBtn = doc.createElement("button");
    removeBtn.setAttribute("aria-label", "移除模型");
    row.append(idInput, ctxInput, displayInput, removeBtn);
    table.append(row);
    return { row, idInput, ctxInput, displayInput, removeBtn };
  };

  const rowHandles = rows.map(addRow);
  const slotContainer = doc.createElement("div");
  slotContainer.className = "ekdp-slot ekdp-slot-provider-form";

  form.append(backBtn, field, table, slotContainer);
  if (wrapInAddPage) {
    const addPage = doc.createElement("div");
    addPage.className = "ap";
    addPage.append(form);
    dialog.append(addPage);
  } else {
    dialog.append(form);
  }
  doc.body.append(dialog);

  return { dialog, form, nameInput, table, head, rowHandles, slotContainer, addRow };
}

function createMockCtx({
  slotContainer,
  requests,
  host,
  scheme = "light",
}: {
  slotContainer: TableTestElement;
  requests: (action: string, payload?: Record<string, unknown>) => Promise<unknown>;
  host?: { version: string; features: string[] };
  scheme?: "light" | "dark";
}) {
  const rpcCalls: Array<{ action: string; payload?: Record<string, unknown> }> = [];
  const openSettingsCalls: string[] = [];
  const settingsSlotCalls: string[] = [];
  const registeredCommands: string[] = [];
  let currentScheme = scheme;
  const themeListeners = new Set<(t: { scheme: string }) => void>();
  const mountCleanups: Array<() => void> = [];

  const ctx = {
    plugin: { id: modelConfig.PLUGIN_ID, version: "1.0.2", dataVersion: 2 },
    host,
    log: () => {},
    core: {
      request: async (action: string, payload?: Record<string, unknown>) => {
        rpcCalls.push({ action, payload });
        return requests(action, payload);
      },
    },
    ui: {
      theme: () => ({ scheme: currentScheme }),
      onThemeChange: (fn: (t: { scheme: string }) => void) => {
        themeListeners.add(fn);
        return { dispose: () => themeListeners.delete(fn) };
      },
      openSettings: async (tab?: string) => {
        openSettingsCalls.push(String(tab ?? ""));
      },
      mountSettingsSlot: (section: string) => {
        settingsSlotCalls.push(section);
        return { dispose: () => {} };
      },
      mount: (slot: string, render: (el: TableTestElement) => (() => void) | void) => {
        if (slot === "provider-form") {
          const cleanup = render(slotContainer);
          if (typeof cleanup === "function") mountCleanups.push(cleanup);
          return {
            dispose: () => {
              if (typeof cleanup === "function") cleanup();
            },
          };
        }
        return { dispose: () => {} };
      },
    },
    commands: {
      register: async (id: string) => {
        registeredCommands.push(id);
      },
      unregister: async () => {},
    },
    onDispose: () => {},
  };

  return {
    ctx,
    rpcCalls,
    openSettingsCalls,
    settingsSlotCalls,
    registeredCommands,
    setTheme: (next: "light" | "dark") => {
      currentScheme = next;
      for (const fn of themeListeners) fn({ scheme: next });
    },
  };
}

test("decorates official .pf .pmt table with tail column and toolbar, opens inline drawer, saves via providers.updateModel and syncs official context input via native value setter", async () => {
  const harness = createHarness();
  const { form, table, head, rowHandles, slotContainer } = buildOfficialProviderForm(harness.doc, {
    providerName: "team",
    rows: [
      { id: "alpha", context: "131072", name: "Alpha" },
      { id: "beta", context: "65536", name: "Beta" },
    ],
  });

  const mock = createMockCtx({
    slotContainer,
    requests: async (action, payload) => {
      if (action === "models.list") {
        return {
          items: [
            { id: "team/alpha", provider: "team", model: "alpha", name: "Alpha", max_context_size: 131072, capabilities: ["tool_use"] },
            { id: "team/beta", provider: "team", model: "beta", name: "Beta", max_context_size: 65536 },
          ],
        };
      }
      if (action === "providers.updateModel") {
        return {
          provider: payload?.providerId,
          key: payload?.model,
          model: {
            provider: payload?.providerId,
            model: "alpha",
            max_context_size: (payload?.edit as Record<string, unknown>)?.max_context_size ?? 131072,
            max_output_size: (payload?.edit as Record<string, unknown>)?.max_output_size,
            capabilities: (payload?.edit as Record<string, unknown>)?.capabilities ?? ["tool_use"],
          },
        };
      }
      return {};
    },
  });

  const dispose = await modelConfig.activate(mock.ctx);
  await flushMicrotasks();

  assert.deepEqual(mock.settingsSlotCalls, [], "must never call mountSettingsSlot('general')");
  assert.equal(table.getAttribute("data-ekdp-mc-table"), "1");
  assert.equal(head.querySelector("[data-ekdp-mc-head]")?.textContent, "能力与限制");

  const toolbar = form.querySelector(".ekdp-mc-table-toolbar") as TableTestElement | null;
  assert.ok(toolbar, "toolbar must be inserted above .pmt");
  assert.equal(toolbar.hidden, false);
  assert.equal(form.children.indexOf(toolbar) + 1, form.children.indexOf(table));
  assert.ok(toolbar.querySelector('[data-ekdp-mc-action="backfill"]'));
  assert.ok(toolbar.querySelector('[data-ekdp-mc-action="batch-toggle"]'));

  const alphaRow = rowHandles[0]!;
  const alphaTrigger = alphaRow.row.querySelector('[data-ekdp-mc-trigger="1"]') as TableTestElement | null;
  assert.ok(alphaTrigger, "row tail trigger button must be mounted");
  assert.equal(alphaTrigger.querySelector(".ekdp-mc-row-btn-label")?.textContent, "能力与限制");

  alphaTrigger.click();
  await flushMicrotasks();

  const drawer = alphaRow.row.querySelector("#ekdp-mc-drawer") as TableTestElement | null;
  assert.ok(drawer, "drawer must expand inline inside the clicked model row");

  const imagePill = drawer.querySelector('[data-capability="image_in"]') as TableTestElement | null;
  assert.ok(imagePill);
  imagePill.click();

  const ctxField = drawer.querySelector('[data-ekdp-mc-field="context"]') as TableTestElement | null;
  const outField = drawer.querySelector('[data-ekdp-mc-field="output"]') as TableTestElement | null;
  assert.ok(ctxField && outField);
  ctxField.value = "256K";
  ctxField.dispatchEvent(new Event("input", { bubbles: true }));
  outField.value = "32K";
  outField.dispatchEvent(new Event("input", { bubbles: true }));

  const saveBtn = drawer.querySelector('[data-ekdp-mc-action="save"]') as TableTestElement | null;
  assert.ok(saveBtn);
  assert.equal(saveBtn.disabled, false);
  saveBtn.click();
  await flushMicrotasks();

  const updateCall = mock.rpcCalls.find(c => c.action === "providers.updateModel");
  assert.ok(updateCall, "save button must call providers.updateModel");
  assert.deepEqual(updateCall.payload, {
    providerId: "team",
    model: "team/alpha",
    edit: {
      capabilities: ["image_in", "tool_use"],
      max_context_size: 262144,
      max_output_size: 32768,
    },
  });

  assert.equal(alphaRow.ctxInput.value, "262144");
  assert.deepEqual(
    alphaRow.ctxInput.nativeSetLog,
    ["262144"],
    "must sync official context input through HTMLInputElement.prototype value setter",
  );
  assert.deepEqual(
    alphaRow.ctxInput.dispatched,
    [
      { type: "input", bubbles: true },
      { type: "change", bubbles: true },
    ],
    "must dispatch bubbling input and change events on official context input",
  );
  assert.ok(
    harness.windowEvents.some(e => e.type === "ekd:config-saved"),
    "must dispatch ekd:config-saved after saving",
  );

  dispose();
});

test("handles slash model IDs on core 0.2.16 using ${providerId}/${rowModelId} with readback notice and recovers cleanly on 0.2.17", async () => {
  const h0216 = createHarness();
  const { rowHandles: rows16, slotContainer: slot16 } = buildOfficialProviderForm(h0216.doc, {
    providerName: "openrouter",
    rows: [{ id: "openai/gpt-4o", context: "128000", name: "GPT-4o" }],
  });

  const mock16 = createMockCtx({
    slotContainer: slot16,
    requests: async (action, payload) => {
      if (action === "models.list") {
        // Core 0.2.16 kap.go modelPart() strips "openai/" prefix in models.list.
        return {
          items: [
            { id: "openrouter/gpt-4o", provider: "openrouter", model: "gpt-4o", max_context_size: 128000, capabilities: ["image_in"] },
          ],
        };
      }
      if (action === "providers.updateModel") {
        return { provider: "openrouter", key: payload?.model, model: { provider: "openrouter", model: "openai/gpt-4o", max_context_size: 262144, max_output_size: 16384 } };
      }
      return {};
    },
  });

  const dispose16 = await modelConfig.activate(mock16.ctx);
  await flushMicrotasks();

  const trigger16 = rows16[0]!.row.querySelector('[data-ekdp-mc-trigger="1"]') as TableTestElement | null;
  assert.ok(trigger16);
  trigger16.click();
  await flushMicrotasks();

  const drawer16 = rows16[0]!.row.querySelector("#ekdp-mc-drawer") as TableTestElement | null;
  assert.ok(drawer16);
  const slashNotice16 = drawer16.querySelector('[data-ekdp-mc-slash-notice="1"]');
  assert.ok(slashNotice16, "0.2.16 must show readback limitation notice for slash model IDs");
  assert.match(slashNotice16.textContent, /当前核心版本无法回显已存值/);

  const ctx16 = drawer16.querySelector('[data-ekdp-mc-field="context"]') as TableTestElement;
  const out16 = drawer16.querySelector('[data-ekdp-mc-field="output"]') as TableTestElement;
  ctx16.value = "256K";
  ctx16.dispatchEvent(new Event("input", { bubbles: true }));
  out16.value = "16K";
  out16.dispatchEvent(new Event("input", { bubbles: true }));
  (drawer16.querySelector('[data-ekdp-mc-action="save"]') as TableTestElement).click();
  await flushMicrotasks();

  const update16 = mock16.rpcCalls.find(c => c.action === "providers.updateModel");
  assert.ok(update16);
  assert.equal(update16.payload?.model, "openrouter/openai/gpt-4o", "must construct write key from ${providerId}/${rowModelId}");
  assert.equal(rows16[0]!.ctxInput.value, "262144");
  assert.deepEqual(rows16[0]!.ctxInput.nativeSetLog, ["262144"]);
  dispose16();

  // Core 0.2.17 with models.slashKey feature and exact slash key readback.
  const h0217 = createHarness();
  const { rowHandles: rows17, slotContainer: slot17 } = buildOfficialProviderForm(h0217.doc, {
    providerName: "openrouter",
    rows: [{ id: "openai/gpt-4o", context: "262144", name: "GPT-4o" }],
  });
  const mock17 = createMockCtx({
    slotContainer: slot17,
    host: { version: "0.2.17", features: ["models.slashKey"] },
    requests: async (action) => {
      if (action === "models.list") {
        return {
          items: [
            { id: "openrouter/openai/gpt-4o", provider: "openrouter", model: "openai/gpt-4o", max_context_size: 262144, max_output_size: 16384, capabilities: ["image_in", "thinking"] },
          ],
        };
      }
      return {};
    },
  });

  const dispose17 = await modelConfig.activate(mock17.ctx);
  await flushMicrotasks();
  (rows17[0]!.row.querySelector('[data-ekdp-mc-trigger="1"]') as TableTestElement).click();
  await flushMicrotasks();

  const drawer17 = rows17[0]!.row.querySelector("#ekdp-mc-drawer") as TableTestElement | null;
  assert.ok(drawer17);
  assert.equal(drawer17.querySelector('[data-ekdp-mc-slash-notice="1"]'), null, "0.2.17 exact readback must not show 0.2.16 warning");
  assert.equal(drawer17.querySelector('[data-capability="image_in"]')?.getAttribute("aria-pressed"), "true");
  assert.equal(drawer17.querySelector('[data-mode="toggle"]')?.getAttribute("aria-pressed"), "true");
  dispose17();
});

test("keeps new provider forms (.ap), ambiguous provider matches, and managed:* builtin providers read-only", async () => {
  // 1. New provider form (.ap)
  const hAp = createHarness();
  const apForm = buildOfficialProviderForm(hAp.doc, {
    providerName: "team",
    rows: [{ id: "alpha", context: "128000" }],
    wrapInAddPage: true,
  });
  const mockAp = createMockCtx({
    slotContainer: apForm.slotContainer,
    requests: async () => ({
      items: [{ id: "team/alpha", provider: "team", model: "alpha", max_context_size: 128000 }],
    }),
  });
  const disposeAp = await modelConfig.activate(mockAp.ctx);
  await flushMicrotasks();

  const apToolbar = apForm.form.querySelector(".ekdp-mc-table-toolbar") as TableTestElement;
  assert.equal(apToolbar.hidden, false, ".ap new form must expose upstream discovery & smart match toolbar");
  assert.equal((apToolbar.querySelector('[data-ekdp-mc-action="batch-toggle"]') as TableTestElement).hidden, true, ".ap new form must hide saved-only batch toggle");
  assert.equal(apForm.rowHandles[0]!.row.querySelector('[data-ekdp-mc-trigger="1"]'), null, "must not mount writable trigger in .ap new form");
  assert.equal(
    apForm.rowHandles[0]!.row.querySelector('[data-ekdp-mc-readonly="1"]')?.getAttribute("data-ekdp-mc-readonly-status"),
    "new-form",
  );
  disposeAp();

  // 2. Ambiguous provider match (two providers share the same model ID, name input does not match either)
  const hAmb = createHarness();
  const ambForm = buildOfficialProviderForm(hAmb.doc, {
    providerName: "renamed-alias",
    rows: [{ id: "gpt-4o", context: "128000" }],
  });
  const mockAmb = createMockCtx({
    slotContainer: ambForm.slotContainer,
    requests: async () => ({
      items: [
        { id: "p1/gpt-4o", provider: "p1", model: "gpt-4o", max_context_size: 128000 },
        { id: "p2/gpt-4o", provider: "p2", model: "gpt-4o", max_context_size: 128000 },
      ],
    }),
  });
  const disposeAmb = await modelConfig.activate(mockAmb.ctx);
  await flushMicrotasks();

  assert.equal((ambForm.form.querySelector(".ekdp-mc-table-toolbar") as TableTestElement).hidden, true);
  assert.equal(ambForm.rowHandles[0]!.row.querySelector('[data-ekdp-mc-trigger="1"]'), null, "must not mount writable trigger when providerId is ambiguous");
  assert.equal(
    ambForm.rowHandles[0]!.row.querySelector('[data-ekdp-mc-readonly="1"]')?.getAttribute("data-ekdp-mc-readonly-status"),
    "ambiguous",
  );
  disposeAmb();

  // 3. Managed builtin subscription provider
  const hManaged = createHarness();
  const managedForm = buildOfficialProviderForm(hManaged.doc, {
    providerName: "managed:kimi-code",
    rows: [{ id: "k2.5", context: "262144" }],
  });
  const mockManaged = createMockCtx({
    slotContainer: managedForm.slotContainer,
    requests: async () => ({
      items: [{ id: "managed:kimi-code/k2.5", provider: "managed:kimi-code", model: "k2.5", max_context_size: 262144, capabilities: ["image_in"] }],
    }),
  });
  const disposeManaged = await modelConfig.activate(mockManaged.ctx);
  await flushMicrotasks();

  assert.equal((managedForm.form.querySelector(".ekdp-mc-table-toolbar") as TableTestElement).hidden, true);
  const managedTrigger = managedForm.rowHandles[0]!.row.querySelector('[data-ekdp-mc-trigger="1"]') as TableTestElement;
  assert.equal(managedTrigger.querySelector(".ekdp-mc-row-btn-label")?.textContent, "只读");
  managedTrigger.click();
  await flushMicrotasks();

  const managedDrawer = managedForm.rowHandles[0]!.row.querySelector("#ekdp-mc-drawer") as TableTestElement;
  assert.ok(managedDrawer);
  assert.equal(managedDrawer.querySelector('[data-ekdp-mc-action="save"]'), null, "managed drawer must have no Save button");
  assert.equal((managedDrawer.querySelector('[data-capability="image_in"]') as TableTestElement).disabled, true);
  disposeManaged();
});

test("supports catalog backfill, batch edit, MutationObserver row updates, and zero-residual teardown on disable", async () => {
  const harness = createHarness();
  const { form, table, head, rowHandles, slotContainer, addRow } = buildOfficialProviderForm(harness.doc, {
    providerName: "team",
    rows: [
      { id: "alpha", context: "131072", name: "Alpha" },
      { id: "beta", context: "65536", name: "Beta" },
    ],
  });
  const initialHeadChildren = head.children.length;
  const initialRowChildren = rowHandles[0]!.row.children.length;

  const mock = createMockCtx({
    slotContainer,
    requests: async (action, payload) => {
      if (action === "models.list") {
        return {
          items: [
            { id: "team/alpha", provider: "team", model: "alpha", max_context_size: 131072 },
            { id: "team/beta", provider: "team", model: "beta", max_context_size: 65536 },
            { id: "team/gamma", provider: "team", model: "gamma", max_context_size: 32768 },
          ],
        };
      }
      if (action === "providers.modelSuggestion") {
        return {
          suggestions: {
            alpha: { image_in: true, tool_use: true, thinking: true, max_context_size: 262144, max_output_size: 32768 },
          },
        };
      }
      if (action === "providers.updateModels") {
        return { provider: payload?.providerId, models: [] };
      }
      return {};
    },
  });

  const dispose = await modelConfig.activate(mock.ctx);
  await flushMicrotasks();

  // Dynamic row addition tracked via MutationObserver.
  const gamma = addRow({ id: "gamma", context: "32768", name: "Gamma" });
  harness.triggerMutations([{ type: "childList", target: table, addedNodes: [gamma.row], removedNodes: [] }]);
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(gamma.row.querySelector('[data-ekdp-mc-trigger="1"]'), "newly added row must be decorated via MutationObserver");

  // Catalog backfill updates context via native setter.
  const backfillBtn = form.querySelector('[data-ekdp-mc-action="backfill"]') as TableTestElement;
  backfillBtn.click();
  await flushMicrotasks();
  const backfillCall = mock.rpcCalls.find(c => c.action === "providers.updateModels");
  assert.ok(backfillCall, "catalog backfill must call providers.updateModels");
  assert.equal(rowHandles[0]!.ctxInput.value, "262144");
  assert.deepEqual(rowHandles[0]!.ctxInput.nativeSetLog, ["262144"]);

  // Batch edit selects saved rows and submits template via providers.updateModels.
  const batchToggle = form.querySelector('[data-ekdp-mc-action="batch-toggle"]') as TableTestElement;
  batchToggle.click();
  assert.equal(table.getAttribute("data-ekdp-mc-selecting"), "1");
  const selectAll = form.querySelector('[data-ekdp-mc-action="select-all"]') as TableTestElement;
  selectAll.click();
  const batchEditBtn = form.querySelector('[data-ekdp-mc-action="batch-edit"]') as TableTestElement;
  assert.equal(batchEditBtn.disabled, false);
  batchEditBtn.click();
  await flushMicrotasks();
  const batchDrawer = form.querySelector('#ekdp-mc-drawer[data-ekdp-mc-batch="1"]') as TableTestElement | null;
  assert.ok(batchDrawer, "batch template drawer must open below toolbar");
  (batchDrawer.querySelector('[data-capability="video_in"]') as TableTestElement).click();
  (batchDrawer.querySelector('[data-ekdp-mc-action="save"]') as TableTestElement).click();
  await flushMicrotasks();
  const batchCalls = mock.rpcCalls.filter(c => c.action === "providers.updateModels");
  assert.equal(batchCalls.length, 2, "batch edit save must call providers.updateModels");
  const batchModels = (batchCalls[1]!.payload?.models as Array<{ model: string; edit: Record<string, unknown> }>) ?? [];
  assert.deepEqual(batchModels.map(m => m.model), ["team/alpha", "team/beta", "team/gamma"]);
  assert.deepEqual(batchModels[0]!.edit.capabilities, ["video_in"]);

  // Open a drawer, then dispose/disable and verify zero residual DOM, attributes, styles, or observers.
  (rowHandles[0]!.row.querySelector('[data-ekdp-mc-trigger="1"]') as TableTestElement).click();
  await flushMicrotasks();
  assert.ok(table.querySelector("#ekdp-mc-drawer"));
  assert.equal(harness.doc.head.querySelectorAll('[data-ekdp-mc-styles="table"]').length, 1);
  assert.equal(harness.observerStats().active, 1);

  dispose();

  assert.equal(table.getAttribute("data-ekdp-mc-table"), null);
  assert.equal(table.getAttribute("data-ekdp-mc-selecting"), null);
  assert.equal(table.getAttribute("data-ekdp-mc-cols"), null);
  assert.equal(rowHandles[0]!.row.getAttribute("data-ekdp-mc-row"), null);
  assert.equal(harness.doc.body.querySelectorAll("[data-ekdp-mc-mount]").length, 0, "all injected nodes must be removed");
  assert.equal(harness.doc.head.querySelectorAll("[data-ekdp-mc-styles]").length, 0, "injected table stylesheet must be removed");
  assert.equal(head.children.length, initialHeadChildren, "table header must return to exact original structure");
  assert.equal(rowHandles[0]!.row.children.length, initialRowChildren, "table row must return to exact original structure");
  assert.equal(harness.observerStats().active, 0, "MutationObserver must be disconnected");
  assert.equal(harness.doc.docListenerCount("input"), 0, "document input listener must be removed");
  assert.equal(harness.windowListenerCount(), 0, "window listeners must be removed");
});

test("renders compact fallback card after 1.5s when .pmt is absent and never jumps to general settings", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const harness = createHarness();
  const slotContainer = harness.doc.createElement("div");
  slotContainer.className = "ekdp-slot ekdp-slot-provider-form";
  harness.doc.body.append(slotContainer);

  const mock = createMockCtx({
    slotContainer,
    requests: async () => ({ items: [] }),
  });

  const dispose = await modelConfig.activate(mock.ctx);
  assert.deepEqual(mock.settingsSlotCalls, [], "must not mount into general settings slot");
  assert.equal(slotContainer.querySelector('[data-ekdp-mc-fallback="1"]'), null, "must wait ~1.5s before showing fallback card");

  t.mock.timers.tick(1499);
  assert.equal(slotContainer.querySelector('[data-ekdp-mc-fallback="1"]'), null);

  t.mock.timers.tick(1);
  const fallbackCard = slotContainer.querySelector('[data-ekdp-mc-fallback="1"]') as TableTestElement | null;
  assert.ok(fallbackCard, "must render compact fallback card after 1500ms without .pmt");

  const openBtn = fallbackCard.querySelector('[data-ekdp-mc-fallback-open="1"]') as TableTestElement | null;
  assert.ok(openBtn);
  openBtn.click();
  await flushMicrotasks();

  assert.deepEqual(mock.openSettingsCalls, ["plugins-ekd"], "fallback card must open plugin settings overview, never 'general'");

  dispose();
  assert.equal(slotContainer.querySelector('[data-ekdp-mc-fallback="1"]'), null);
  assert.equal(harness.doc.head.querySelectorAll("[data-ekdp-mc-styles]").length, 0);
});

test("injects renderSettings styles into ShadowRoot via getRootNode() and wires '前往提供商设置' button to openSettings('providers')", async () => {
  const harness = createHarness();
  const host = harness.doc.createElement("div");
  harness.doc.body.append(host);
  const shadowRoot = new MockShadowRoot(host);
  const mountEl = harness.doc.createElement("div");
  mountEl.className = "ekdp-settings-mount";
  shadowRoot.append(mountEl);

  const mock = createMockCtx({
    slotContainer: mountEl,
    scheme: "dark",
    requests: async (action) => {
      if (action === "models.list") {
        return {
          items: [
            { id: "team/alpha", provider: "team", model: "alpha", name: "Alpha", max_context_size: 131072, capabilities: ["image_in"] },
          ],
        };
      }
      return {};
    },
  });

  const dispose = modelConfig.renderSettings(mock.ctx, mountEl);
  await flushMicrotasks();

  assert.equal(
    shadowRoot.querySelectorAll('[data-ekdp-mc-styles="panel"]').length,
    1,
    "renderSettings must inject styles into its ShadowRoot via getRootNode()",
  );
  assert.equal(
    harness.doc.head.querySelectorAll('[data-ekdp-mc-styles="panel"]').length,
    0,
    "ShadowRoot renderSettings must not inject styles into document.head",
  );

  const rootSection = mountEl.querySelector(".ekdp-mc-root") as TableTestElement | null;
  assert.ok(rootSection);
  assert.equal(rootSection.dataset.ekdpScheme, "dark");

  const providersBtn = mountEl.querySelector('[data-ekdp-mc-open-providers="1"]') as TableTestElement | null;
  assert.ok(providersBtn, "renderSettings must show top '前往提供商设置' button");
  providersBtn.click();
  await flushMicrotasks();
  assert.deepEqual(mock.openSettingsCalls, ["providers"]);

  dispose();
  assert.equal(shadowRoot.querySelectorAll('[data-ekdp-mc-styles="panel"]').length, 0, "ShadowRoot style must be removed on dispose");
});

test("upstream discovery drawer filters new models, preserves manual config by default, and imports selected rows with pending capabilities", async () => {
  const pendingKey = Symbol.for("ekd.providerPendingModels");
  delete (globalThis as Record<PropertyKey, unknown>)[pendingKey];
  const harness = createHarness();
  const { form, table, rowHandles, slotContainer, addRow } = buildOfficialProviderForm(harness.doc, {
    providerName: "relay",
    rows: [{ id: "alpha", context: "131072", name: "Alpha" }],
  });
  const addBtn = harness.doc.createElement("button");
  addBtn.textContent = "添加模型";
  addBtn.addEventListener("click", () => {
    addRow({ id: "", context: "", name: "" });
  });
  table.append(addBtn);

  const mock = createMockCtx({
    slotContainer,
    requests: async (action) => {
      if (action === "models.list") {
        return { items: [{ id: "relay/alpha", provider: "relay", model: "alpha", max_context_size: 131072, capabilities: ["image_in"] }] };
      }
      if (action === "providers.discoverModels") {
        return {
          providerId: "relay",
          baseUrl: "https://relay.example.com/v1",
          total: 2,
          models: [
            {
              id: "alpha",
              displayName: "Alpha",
              existing: true,
              matchLevel: "L2_official_exact",
              sourceLabel: "官方精确",
              suggestion: { image_in: false, tool_use: true, max_context_size: 200000 },
            },
            {
              id: "claude-sonnet-4-5",
              displayName: "Claude Sonnet 4.5",
              existing: false,
              matchLevel: "L3_name_match",
              sourceLabel: "按名称匹配",
              suggestion: { image_in: true, tool_use: true, thinking: "toggle", support_efforts: ["low", "medium", "high"], max_context_size: 200000, max_output_size: 64000 },
            },
          ],
          catalogStatus: { modelCount: 320, checkedAt: new Date().toISOString() },
        };
      }
      return {};
    },
  });

  const dispose = await modelConfig.activate(mock.ctx);
  await flushMicrotasks();

  const discoverBtn = form.querySelector('[data-ekdp-mc-action="discover"]') as TableTestElement;
  assert.ok(discoverBtn, "toolbar must include discover button");
  discoverBtn.click();
  await flushMicrotasks();

  const drawer = form.querySelector('[data-ekdp-mc-discover-drawer="1"]') as TableTestElement;
  assert.equal(drawer.hidden, false, "discovery drawer must open");
  const overwriteCheck = drawer.querySelector('[data-ekdp-mc-discover-overwrite="1"]') as TableTestElement;
  assert.equal(overwriteCheck.checked, false, "overwrite manual config checkbox must default to unchecked");

  const newModelCb = drawer.querySelector('[data-ekdp-mc-discover-id="claude-sonnet-4-5"]') as TableTestElement;
  assert.ok(newModelCb, "new upstream model must appear in checklist");
  newModelCb.checked = true;
  newModelCb.dispatchEvent({ type: "change" });

  const importBtn = drawer.querySelector('[data-ekdp-mc-action="discover-import-selected"]') as TableTestElement;
  assert.equal(importBtn.disabled, false);
  importBtn.click();
  await new Promise(resolve => setTimeout(resolve, 40));
  await flushMicrotasks();

  const rowsAfter = table.querySelectorAll(".pmt-grid").filter(el => !el.classList.contains("pmt-head"));
  assert.equal(rowsAfter.length, 2, "importing 1 model must add 1 official table row");
  const addedInputs = rowsAfter[1]!.querySelectorAll("input").filter(el => (el as TableTestElement).type !== "checkbox");
  assert.equal((addedInputs[0] as TableTestElement).value, "claude-sonnet-4-5");
  assert.equal((addedInputs[1] as TableTestElement).value, "200000");
  assert.equal((addedInputs[2] as TableTestElement).value, "Claude Sonnet 4.5");

  const pendingStore = (globalThis as Record<PropertyKey, unknown>)[pendingKey] as Map<string, Map<string, Record<string, unknown>>>;
  assert.ok(pendingStore?.get("relay")?.get("claude-sonnet-4-5"), "imported model capabilities must be staged for official Save");
  assert.equal(rowHandles[0]!.idInput.value, "alpha");

  dispose();
  delete (globalThis as Record<PropertyKey, unknown>)[pendingKey];
});

test("manual model ID typing shows inline recommendation bar with 3 explicit confirmation actions without mutating Model ID by default", async () => {
  const pendingKey = Symbol.for("ekd.providerPendingModels");
  delete (globalThis as Record<PropertyKey, unknown>)[pendingKey];
  const harness = createHarness();
  const apForm = buildOfficialProviderForm(harness.doc, {
    providerName: "new-relay",
    rows: [{ id: "", context: "", name: "" }],
    wrapInAddPage: true,
  });

  const mock = createMockCtx({
    slotContainer: apForm.slotContainer,
    requests: async (action, payload) => {
      if (action === "models.list") return { items: [] };
      if (action === "providers.resolveModelPreview") {
        return {
          modelId: payload?.modelId,
          candidates: [
            {
              canonicalId: "claude-sonnet-4-5",
              displayName: "Claude Sonnet 4.5",
              matchLevel: "L3_name_match",
              sourceLabel: "按名称匹配",
              suggestion: {
                image_in: true,
                tool_use: true,
                thinking: "toggle",
                support_efforts: ["low", "medium", "high"],
                max_context_size: 200000,
                max_output_size: 64000,
              },
            },
          ],
        };
      }
      return {};
    },
  });

  const dispose = await modelConfig.activate(mock.ctx);
  await flushMicrotasks();

  const row = apForm.rowHandles[0]!;
  // 1. Typing triggers debounced preview; blur triggers immediately.
  row.idInput.value = "my-relay/claude-sonnet-4-5-20250929";
  row.idInput.dispatchEvent({ type: "input" });
  row.idInput.dispatchEvent({ type: "blur" });
  await flushMicrotasks();

  const bar = row.row.querySelector('[data-ekdp-mc-inline-suggest="1"]') as TableTestElement | null;
  assert.ok(bar, "inline recommendation bar must appear below typed row");
  const replaceCheck = bar.querySelector('[data-ekdp-mc-replace-id="1"]') as TableTestElement | null;
  assert.ok(replaceCheck, "optional replace canonical ID checkbox must appear when IDs differ");
  assert.equal(replaceCheck.checked, false, "replace canonical ID checkbox must default to unchecked");

  // 2. Clicking '填能力并更新显示名' WITHOUT checking replace-id updates displayName ONLY and preserves custom Model ID!
  (bar.querySelector('[data-ekdp-mc-action="inline-apply-name"]') as TableTestElement).click();
  await flushMicrotasks();
  assert.equal(row.idInput.value, "my-relay/claude-sonnet-4-5-20250929", "must NOT overwrite API Model ID unless explicitly checked");
  assert.equal(row.displayInput.value, "Claude Sonnet 4.5", "must update Display Name column");
  assert.equal(row.ctxInput.value, "200000", "must fill context window");
  assert.equal(row.row.querySelector('[data-ekdp-mc-inline-suggest="1"]'), null, "bar must hide after apply");
  const pendingStore = (globalThis as Record<PropertyKey, unknown>)[pendingKey] as Map<string, Map<string, Record<string, unknown>>>;
  assert.ok(pendingStore?.get("__new__")?.get("my-relay/claude-sonnet-4-5-20250929"), "must stage pending capabilities under __new__");

  // 3. Edit ID again -> re-triggers -> test '仅填能力' keeps displayName untouched.
  row.displayInput.value = "My Custom Label";
  row.idInput.value = "custom-sonnet-v2";
  row.idInput.dispatchEvent({ type: "input" });
  row.idInput.dispatchEvent({ type: "blur" });
  await flushMicrotasks();
  const bar2 = row.row.querySelector('[data-ekdp-mc-inline-suggest="1"]') as TableTestElement | null;
  assert.ok(bar2);
  (bar2.querySelector('[data-ekdp-mc-action="inline-apply-caps"]') as TableTestElement).click();
  await flushMicrotasks();
  assert.equal(row.idInput.value, "custom-sonnet-v2");
  assert.equal(row.displayInput.value, "My Custom Label", "'仅填能力' must preserve existing Display Name");

  // 4. Edit ID again -> test '忽略' dismisses and stays dismissed on blur.
  row.idInput.value = "ignored-sonnet";
  row.idInput.dispatchEvent({ type: "input" });
  row.idInput.dispatchEvent({ type: "blur" });
  await flushMicrotasks();
  const bar3 = row.row.querySelector('[data-ekdp-mc-inline-suggest="1"]') as TableTestElement | null;
  assert.ok(bar3);
  (bar3.querySelector('[data-ekdp-mc-action="inline-dismiss"]') as TableTestElement).click();
  await flushMicrotasks();
  assert.equal(row.row.querySelector('[data-ekdp-mc-inline-suggest="1"]'), null);
  row.idInput.dispatchEvent({ type: "blur" });
  await flushMicrotasks();
  assert.equal(row.row.querySelector('[data-ekdp-mc-inline-suggest="1"]'), null, "dismissed ID must stay dismissed until edited");

  dispose();
  assert.equal(harness.doc.body.querySelectorAll("[data-ekdp-mc-mount]").length, 0, "dispose must leave zero DOM residue");
  delete (globalThis as Record<PropertyKey, unknown>)[pendingKey];
});

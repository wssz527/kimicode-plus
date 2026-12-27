import assert from "node:assert/strict";
import { test } from "node:test";
import { FakeDocument, FakeElement, type FakeEvent } from "./helpers/fake-dom.js";

const bundleUrl = new URL("../../../../plugins/model-config/renderer.js", import.meta.url).href;

interface ModelConfigExports {
  PLUGIN_ID: string;
  activate(ctx: unknown): Promise<() => void>;
  inspectHostRow(row: unknown, hasName?: boolean): Record<string, unknown> | null;
  inspectHostTable(table: unknown): { fields: Map<unknown, Record<string, unknown>> } | null;
  mountOfficialDialogPanel(ctx: unknown, dialogEl: unknown, options?: Record<string, unknown>): {
    node: FakeElement;
    dirty: boolean;
    save(opts?: { closeAfter?: boolean }): Promise<boolean>;
    buildEdit(): Record<string, unknown>;
    dispose(): void;
  } | null;
  normalizeModelItem(raw: unknown): Record<string, unknown>;
}

const mc = await import(bundleUrl) as ModelConfigExports;

class DomNode extends FakeElement {
  value = "";
  type = "text";
  disabled = false;
  checked = false;
  placeholder = "";
  private domListeners = new Map<string, Array<{ fn: (e: Record<string, unknown>) => void; capture: boolean }>>();

  override addEventListener(type: string, listener: (event: never) => void, options?: unknown): void {
    const capture = Boolean(options && (options === true || (typeof options === "object" && (options as { capture?: boolean }).capture)));
    const list = this.domListeners.get(type) ?? [];
    list.push({ fn: listener as unknown as (e: Record<string, unknown>) => void, capture });
    this.domListeners.set(type, list);
  }

  override removeEventListener(type: string, listener: (event: never) => void, options?: unknown): void {
    const capture = Boolean(options && (options === true || (typeof options === "object" && (options as { capture?: boolean }).capture)));
    const list = this.domListeners.get(type);
    if (!list) return;
    const target = listener as unknown as (e: Record<string, unknown>) => void;
    this.domListeners.set(type, list.filter(item => item.fn !== target || item.capture !== capture));
  }

  override dispatchEvent(event: FakeEvent): boolean {
    const raw = event as unknown as Record<string, unknown>;
    let defaultPrevented = false;
    let propagationStopped = false;
    let immediateStopped = false;
    const ancestors: DomNode[] = [];
    let cur = this.parentElement as DomNode | null;
    while (cur) {
      ancestors.unshift(cur);
      cur = cur.parentElement as DomNode | null;
    }
    const invoke = (node: DomNode, phaseCapture: boolean) => {
      const view: Record<string, unknown> = {
        type: raw.type,
        target: this,
        currentTarget: node,
        get defaultPrevented() { return defaultPrevented; },
        preventDefault() { defaultPrevented = true; },
        stopPropagation() { propagationStopped = true; },
        stopImmediatePropagation() { immediateStopped = true; propagationStopped = true; },
      };
      for (const item of [...(node.domListeners?.get(String(raw.type)) ?? [])]) {
        if (item.capture !== phaseCapture) continue;
        item.fn(view);
        if (immediateStopped) return;
      }
    };
    if (!propagationStopped) for (const node of ancestors) { invoke(node, true); if (propagationStopped) break; }
    if (!propagationStopped) { invoke(this, true); if (!immediateStopped) invoke(this, false); }
    if (!propagationStopped) for (const node of [...ancestors].reverse()) { invoke(node, false); if (propagationStopped) break; }
    return !defaultPrevented;
  }

  override click(): void {
    this.dispatchEvent({ type: "click", preventDefault: () => {}, stopPropagation: () => {} });
  }
}

class DomDoc extends FakeDocument {
  override createElement(tag: string): FakeElement {
    const el = new DomNode(tag);
    el.ownerDocument = this;
    return el;
  }
  createDomElement(tag: string): DomNode {
    return this.createElement(tag) as DomNode;
  }
}

function makeButton(doc: DomDoc, label: string, cls: string): DomNode {
  const b = doc.createDomElement("button");
  b.className = cls;
  b.textContent = label;
  return b;
}

function buildAdvancedDialog(doc: DomDoc, opts: {
  model?: string;
  context?: string;
  output?: string;
  efforts?: string[];
  caps?: { image_in?: boolean; video_in?: boolean; dynamically_loaded_tools?: boolean };
} = {}) {
  const dialog = doc.createDomElement("div");
  dialog.className = "ui-dialog ui-dialog--md pmad-panel";
  const head = doc.createDomElement("div");
  head.className = "ui-dialog__head";
  const title = doc.createDomElement("div");
  title.className = "ui-dialog__title";
  title.textContent = "模型配置";
  const closeBtn = makeButton(doc, "", "ui-dialog__close");
  head.append(title, closeBtn);

  const body = doc.createDomElement("div");
  body.className = "ui-dialog__body";
  const pmad = doc.createDomElement("div");
  pmad.className = "pmad";

  const mkInput = (val: string) => {
    const inp = doc.createDomElement("input");
    inp.className = "ui-input";
    inp.type = "text";
    inp.value = val;
    return inp;
  };
  const idInput = mkInput(opts.model ?? "glm-5.3-flash");
  const grid2 = doc.createDomElement("div");
  grid2.className = "pmad-grid2";
  const ctxInput = mkInput(opts.context ?? "131072");
  const outInput = mkInput(opts.output ?? "");
  grid2.append(ctxInput, outInput);

  const effortsRoot = doc.createDomElement("div");
  effortsRoot.className = "pmad-efforts";
  let effortSeq = 0;
  const addEffortRow = (value = "") => {
    const row = doc.createDomElement("div");
    row.className = "pmad-effort";
    const inp = mkInput(value);
    const rm = makeButton(doc, "", "pmad-effort-remove");
    rm.addEventListener("click", () => {
      row.remove();
    });
    // Simulate Vue v-model sync and comma auto-split on input
    inp.addEventListener("input", () => {
      const raw = inp.value;
      if (/[,，]/.test(raw)) {
        const parts = raw.split(/[,，]/);
        inp.value = parts[0]!.trim();
        for (const part of parts.slice(1)) {
          if (part.trim()) addEffortRow(part.trim().toLowerCase());
        }
      }
    });
    row.append(inp, rm);
    effortsRoot.insertBefore(row, addEffortBtn);
    effortSeq += 1;
  };
  const addEffortBtn = makeButton(doc, "添加思考等级", "ui-button");
  effortsRoot.append(addEffortBtn);
  addEffortBtn.addEventListener("click", () => addEffortRow(""));
  for (const e of opts.efforts ?? []) addEffortRow(e);

  const capsRoot = doc.createDomElement("div");
  capsRoot.className = "pmad-caps";
  const capDefs: Array<[string, string, boolean]> = [
    ["读图能力", "image_in", opts.caps?.image_in ?? false],
    ["读视频能力", "video_in", opts.caps?.video_in ?? false],
    ["动态加载工具", "dynamically_loaded_tools", opts.caps?.dynamically_loaded_tools ?? false],
  ];
  const capSwitches: Record<string, DomNode> = {};
  for (const [label, key, on] of capDefs) {
    const cap = doc.createDomElement("div");
    cap.className = "pmad-cap";
    const span = doc.createDomElement("span");
    span.textContent = label;
    const sw = makeButton(doc, "", "ui-switch");
    sw.setAttribute("role", "switch");
    sw.setAttribute("aria-checked", String(on));
    sw.addEventListener("click", () => {
      sw.setAttribute("aria-checked", sw.getAttribute("aria-checked") === "true" ? "false" : "true");
    });
    capSwitches[key] = sw;
    cap.append(span, sw);
    capsRoot.append(cap);
  }

  pmad.append(idInput, grid2, effortsRoot, capsRoot);
  body.append(pmad);

  const foot = doc.createDomElement("div");
  foot.className = "ui-dialog__foot";
  const cancelBtn = makeButton(doc, "取消", "ui-button ui-button--secondary");
  const confirmBtn = makeButton(doc, "确定", "ui-button ui-button--primary");
  foot.append(cancelBtn, confirmBtn);

  dialog.append(head, body, foot);

  const officialConfirmCalls: number[] = [];
  let closed = false;
  confirmBtn.addEventListener("click", () => {
    if (idInput.value.trim() === "" || !/^\d+$/.test(ctxInput.value.trim())) {
      officialConfirmCalls.push(-1);
      return;
    }
    officialConfirmCalls.push(1);
    closed = true;
  });
  closeBtn.addEventListener("click", () => { closed = true; });
  cancelBtn.addEventListener("click", () => { closed = true; });

  doc.body.append(dialog);
  return {
    dialog, head, body, foot, pmad, idInput, ctxInput, outInput,
    effortsRoot, addEffortBtn, capSwitches, confirmBtn, cancelBtn, closeBtn,
    officialConfirmCalls,
    isClosed: () => closed || !dialog.isConnected,
    resetClosed: () => { closed = false; },
  };
}

function buildTable180(doc: DomDoc, rows: Array<{ id: string; context: string; managed?: boolean }>) {
  const form = doc.createDomElement("div");
  form.className = "pf";
  const back = doc.createDomElement("button");
  back.className = "pf-back";
  const pfHead = doc.createDomElement("div");
  pfHead.className = "pf-head-sticky";
  const field = doc.createDomElement("div");
  field.className = "pf-field";
  const pid = doc.createDomElement("div");
  pid.className = "pid";
  const pidLabel = doc.createDomElement("span");
  pidLabel.className = "pid-label";
  pidLabel.textContent = "供应商 ID";
  const pidVal = doc.createDomElement("code");
  pidVal.className = "pid-value";
  pidVal.textContent = "team";
  pid.append(pidLabel, pidVal);
  field.append(pid);

  const table = doc.createDomElement("div");
  table.className = "pmt";
  const head = doc.createDomElement("div");
  head.className = "pmt-grid pmt-head";
  for (const label of ["模型 ID*", "上下文*", "显示名", ""]) {
    const s = doc.createDomElement("span");
    s.textContent = label;
    head.append(s);
  }
  table.append(head);

  const rowNodes: DomNode[] = [];
  for (const r of rows) {
    const row = doc.createDomElement("div");
    row.className = "pmt-grid";
    for (const val of [r.id, r.context, ""]) {
      const inp = doc.createDomElement("input");
      inp.className = "ui-input";
      inp.type = "text";
      inp.value = val;
      if (r.managed) inp.disabled = true;
      row.append(inp);
    }
    if (r.managed) {
      row.append(doc.createDomElement("span"));
    } else {
      const actions = doc.createDomElement("span");
      actions.className = "pmt-actions";
      const adv = makeButton(doc, "", "ui-button");
      adv.setAttribute("aria-label", "高级");
      adv.setAttribute("title", "高级");
      const rm = makeButton(doc, "", "ui-button");
      rm.setAttribute("aria-label", "移除模型");
      actions.append(adv, rm);
      row.append(actions);
    }
    table.append(row);
    rowNodes.push(row);
  }
  form.append(back, pfHead, field, table);
  doc.body.append(form);
  return { form, table, head, rowNodes };
}

function makeCtx(doc: DomDoc, rpcImpl: (action: string, payload?: Record<string, unknown>) => Promise<unknown>, mounted: Record<string, DomNode>) {
  const rpcCalls: Array<{ action: string; payload?: Record<string, unknown> }> = [];
  const ctx = {
    log: () => {},
    core: {
      request: async (action: string, payload?: Record<string, unknown>) => {
        rpcCalls.push({ action, payload });
        return rpcImpl(action, payload);
      },
    },
    ui: {
      theme: () => ({ scheme: "light" }),
      onThemeChange: () => ({ dispose: () => {} }),
      mount: (slot: string, render: (el: DomNode) => unknown) => {
        const host = doc.createDomElement("div");
        doc.body.append(host);
        const cleanup = render(host);
        mounted[slot] = host;
        return {
          dispose: () => {
            if (typeof cleanup === "function") (cleanup as () => void)();
            host.remove();
          },
        };
      },
    },
    commands: { register: async () => {}, unregister: async () => {} },
    onDispose: (fn: () => void) => fn,
  };
  return { ctx, rpcCalls };
}

const sleep = (ms = 15) => new Promise(resolve => setTimeout(resolve, ms));

function withFakeGlobals(doc: DomDoc, fn: () => Promise<void>): Promise<void> {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevHTML = (globalThis as Record<string, unknown>).HTMLInputElement;
  class FakeHTMLInputElement {}
  Object.defineProperty(FakeHTMLInputElement.prototype, "value", {
    configurable: true,
    get() { return (this as unknown as DomNode).value; },
    set(v: string) { (this as unknown as DomNode).value = String(v); },
  });
  Object.defineProperty(doc, "defaultView", {
    configurable: true,
    value: Object.assign(new EventTarget(), { HTMLInputElement: FakeHTMLInputElement, Event, MutationObserver: undefined }),
  });
  globalThis.document = doc as unknown as Document;
  globalThis.window = globalThis as unknown as Window & typeof globalThis;
  globalThis.MutationObserver = undefined as unknown as typeof MutationObserver;
  (globalThis as Record<string, unknown>).HTMLInputElement = FakeHTMLInputElement;
  return fn().finally(() => {
    if (prevDoc === undefined) delete (globalThis as Record<string, unknown>).document;
    else globalThis.document = prevDoc;
    if (prevWin === undefined) delete (globalThis as Record<string, unknown>).window;
    else globalThis.window = prevWin;
    if (prevHTML === undefined) delete (globalThis as Record<string, unknown>).HTMLInputElement;
    else (globalThis as Record<string, unknown>).HTMLInputElement = prevHTML;
  });
}

test("model-config inspectHostTable and nativeGrid mode handle official 1.8.0 rows without mutating columns", async () => {
  const doc = new DomDoc();
  const { table, head, rowNodes } = buildTable180(doc, [
    { id: "alpha", context: "131072" },
    { id: "beta", context: "65536" },
  ]);
  const shape = mc.inspectHostTable(table);
  assert.ok(shape);
  assert.equal(shape!.fields.size, 2);
  const f0 = shape!.fields.get(rowNodes[0])!;
  assert.ok(f0.advancedAction, "advanced button detected");
  assert.ok(f0.removeAction, "remove button detected");
  assert.equal(f0.readonly, false);

  const managedDoc = new DomDoc();
  const managedRows = buildTable180(managedDoc, [{ id: "managed-a", context: "200000", managed: true }]);
  const mShape = mc.inspectHostTable(managedRows.table);
  assert.equal(mShape!.fields.get(managedRows.rowNodes[0])!.readonly, true);

  await withFakeGlobals(doc, async () => {
    const storedModels = {
      items: [{ id: "team/alpha", provider: "team", model: "alpha", max_context_size: 131072, capabilities: ["thinking"] }],
    };
    const mounted: Record<string, DomNode> = {};
    const { ctx } = makeCtx(doc, async action => action === "models.list" ? storedModels : {}, mounted);
    const cleanup = await mc.activate(ctx);
    await sleep(25);
    try {
      assert.equal(table.getAttribute("data-ekdp-mc-native-grid"), "1", "nativeGrid marker set");
      assert.equal(head.children.length, 4, "header columns unchanged");
      for (const row of rowNodes) {
        assert.equal(row.children.length, 4, "row children unchanged");
        assert.equal(row.querySelector("[data-ekdp-mc-trigger]"), null, "no row trigger injected");
      }
      assert.ok(mounted["provider-form"], "toolbar mounted in provider-form slot");
    } finally {
      await cleanup();
    }
    assert.equal(table.getAttribute("data-ekdp-mc-native-grid"), null, "nativeGrid marker cleaned on dispose");
  });
});

test("model-config dialog panel saves extended capabilities for saved model and replays official confirm once", async () => {
  const doc = new DomDoc();
  const saved: Array<Record<string, unknown>> = [];
  const store = {
    snapshot: {
      loaded: true,
      models: [],
      byKey: new Map([["team/glm-5.3-flash", {
        id: "team/glm-5.3-flash", qualifiedKey: "team/glm-5.3-flash", provider: "team", modelId: "glm-5.3-flash",
        knownCaps: ["tool_use"], customCaps: [], thinking: "toggle", adaptiveThinking: false,
        supportEfforts: ["low", "high"], defaultEffort: "low", offEffort: "",
        maxContextSize: 131072, maxOutputSize: 8192, readonly: false,
      }]]),
    },
    receipts: new Map(),
    save: async (providerId: string, entries: Array<{ model: string; edit: Record<string, unknown> }>) => {
      for (const entry of entries) saved.push({ providerId, ...entry });
      return new Map(entries.map(e => [e.model, store.snapshot.byKey.get(e.model)]));
    },
    refresh: async () => {},
    subscribe: () => () => {},
  };
  const handle = mc.mountOfficialDialogPanel({ ui: { theme: () => ({ scheme: "light" }), onThemeChange: () => ({ dispose: () => {} }) }, core: { request: async () => ({}) } }, buildAdvancedDialog(doc, {
    model: "glm-5.3-flash", context: "131072", efforts: ["low", "high"],
  }).dialog, { store, providerId: "team", rowContextInput: null });

  try {
    assert.ok(handle);
    const d = handle as NonNullable<typeof handle>;
    const bodyPanel = d.node;
    assert.equal(bodyPanel.parentElement?.classList.contains("ui-dialog__body"), true, "panel appended inside dialog body after .pmad");
    assert.equal((d.buildEdit().edit as Record<string, unknown>).thinking, "toggle");
    const defaultInput = d.node.querySelector("[data-ekdp-mc-default-effort]") as unknown as unknown as DomNode;
    assert.equal(defaultInput.value, "low", "seeded default_effort from model record");
    assert.equal(d.node.querySelector("[data-ekdp-mc-adaptive]"), null);
    const control = d.node.querySelector("[data-ekdp-mc-tool-use]")!;
    assert.equal(control.getAttribute("role"), "switch");
    assert.equal(control.getAttribute("aria-label"), "工具调用");
    assert.match(control.getAttribute("aria-checked") ?? "", /^(true|false)$/);

    defaultInput.value = "max";
    defaultInput.dispatchEvent({ type: "input", preventDefault: () => {}, stopPropagation: () => {} });
    const offInput = d.node.querySelector("[data-ekdp-mc-off-effort]") as unknown as unknown as DomNode;
    offInput.value = "none";
    offInput.dispatchEvent({ type: "input", preventDefault: () => {}, stopPropagation: () => {} });

    (d.node.querySelector('[data-ekdp-mc-thinking="always"]') as unknown as DomNode).click();
    await sleep(20);
    (d.node.querySelector('[data-ekdp-mc-thinking="toggle"]') as unknown as DomNode).click();
    await sleep(20);

    const ok = await d.save({ closeAfter: true });
    assert.equal(ok, true);
    assert.equal(saved.length, 1, "providers.updateModel called once");
    const edit = saved[0]!.edit as Record<string, unknown>;
    assert.equal(edit.default_effort, undefined);
    assert.equal(defaultInput.disabled, true);
    assert.equal(edit.off_effort, "none");
    assert.equal(edit.thinking, "toggle");
    assert.equal(Object.hasOwn(edit, "adaptive_thinking"), false);
    assert.deepEqual(edit.support_efforts, ["low", "high"], "read-only defaults cannot change efforts");
    assert.ok((edit.capabilities as string[]).includes("thinking"));
    assert.ok((edit.capabilities as string[]).includes("tool_use"));
  } finally {
    (handle as NonNullable<typeof handle>)?.dispose();
  }
});

test("model-config dialog intercepts dirty official confirm, stages changes until outer save and leaves invalid input open", async () => {
  const doc = new DomDoc();
  await withFakeGlobals(doc, async () => {

    let calls = 0;
    const { ctx } = makeCtx(doc, async action => {
      if (action === "models.list") {
        return { items: [{ revision: "r1", id: "team/glm-5.3-flash", provider: "team", model: "glm-5.3-flash", max_context_size: 131072, max_output_size: 8192, capabilities: ["tool_use", "thinking"], support_efforts: ["low", "high"], default_effort: "high", off_effort: "none", adaptive_thinking: true }] };
      }
      if (action === "providers.updateModel") {
        calls += 1;

      }
      return {};
    }, {});

    const d = buildAdvancedDialog(doc, { model: "glm-5.3-flash", context: "131072", efforts: ["low", "high"] });
    const form = buildTable180(doc, [{ id: "glm-5.3-flash", context: "131072" }]);
    const cleanup = await mc.activate(ctx);
    try {
      // Trigger watcher scan via document click (capture listener registered by watcher)
      doc.dispatchEvent({ type: "click", preventDefault: () => {}, stopPropagation: () => {} });
      await sleep(30);
      assert.ok(d.dialog.querySelector("[data-ekdp-mc-dialog-panel]"), "watcher auto-mounted panel into open official dialog");

      // 1. Non-dirty click on official confirm must NOT be intercepted
      d.confirmBtn.click();
      assert.deepEqual(d.officialConfirmCalls, [1], "non-dirty confirm passes straight to official handler");
      assert.equal(calls, 0, "non-dirty confirm does not call providers.updateModel");

      // Re-open state for dirty case
      d.resetClosed();
      const tokenChip = d.dialog.querySelector('[data-ekdp-mc-effort-token="medium"]') as unknown as DomNode;
      tokenChip.click();
      await sleep(30);

      // 2. Dirty click on official confirm: intercepted, saves, then replays official confirm once
      d.confirmBtn.click();
      assert.equal(d.officialConfirmCalls.length, 1, "dirty click suppressed original official confirm synchronously");
      await sleep(40);
      assert.equal(calls, 0, "outer form owns the write");
      const drafts = (globalThis as Record<symbol, unknown>)[Symbol.for("ekd.providerPendingModels")] as Map<string,Map<string,Record<string,unknown>>>;
      const pending = drafts.get("team")!.get("glm-5.3-flash")!;
      assert.equal(pending.expectedRevision, "r1");
      assert.equal(pending.originalModelId, "glm-5.3-flash");
      assert.deepEqual(pending.support_efforts, ["low", "high", "medium"]);
      assert.equal(Object.hasOwn(pending, "adaptive_thinking"), false);
      assert.equal(pending.default_effort, undefined);
      assert.equal(pending.max_context_size, undefined);
      assert.equal(pending.max_output_size, undefined);
      assert.equal(d.officialConfirmCalls.length, 2, "after save success, official confirm replayed to write back official 5 fields and close");
      const rowCtx = form.rowNodes[0]!.querySelectorAll("input")[1] as unknown as DomNode;
      assert.equal(rowCtx.value, "131072");

      // 3. Failure keeps dialog open and shows error
      d.resetClosed();
      d.officialConfirmCalls.length = 0;
      tokenChip.click(); // toggle medium off -> dirty again
      await sleep(30);
      changeInput(d.ctxInput, "invalid");
      d.confirmBtn.click();
      await sleep(40);
      assert.equal(d.isClosed(), false, "failed save must not close dialog");
      assert.equal(d.officialConfirmCalls.length, 0, "official confirm not replayed on failure");
      const status = d.dialog.querySelector("[data-ekdp-mc-dialog-status]")!;
      assert.match(status.textContent, /保存失败/);
      assert.equal(d.dialog.querySelectorAll("[data-ekdp-mc-dialog-panel]").length, 1, "panel mounted only once");
    } finally {
      await cleanup();
    }
    assert.equal(d.dialog.querySelector("[data-ekdp-mc-dialog-panel]"), null, "dispose removes panel");
  });
});

test("model-config dialog fill-suggestion populates official inputs, switches and efforts, then pending-saves unsaved model without touching providers.updateModel", async () => {
  const doc = new DomDoc();
  await withFakeGlobals(doc, async () => {
    const rpcCalls: Array<{ action: string; payload?: Record<string, unknown> }> = [];
    const { ctx } = makeCtx(doc, async (action, payload) => {
      rpcCalls.push({ action, payload });
      if (action === "models.list") return { items: [] };
      if (action === "providers.modelSuggestion") {
        return { suggestion: {
          thinking: "toggle", adaptive_thinking: false, support_efforts: ["low", "high", "max"], default_effort: "high",
          image_in: true, video_in: false, tool_use: true, dynamically_loaded_tools: true,
          max_context_size: 262144, max_output_size: 32768,
        } };
      }
      return {};
    }, {});

    // Unsaved provider form (not matched to a stored provider with rows): use newForm option directly on panel
    const d = buildAdvancedDialog(doc, { model: "brand-new-llm", context: "131072", efforts: [] });
    const handle = mc.mountOfficialDialogPanel(ctx, d.dialog, { store: {
      snapshot: { loaded: true, models: [], byKey: new Map() }, receipts: new Map(),
      refresh: async () => {}, subscribe: () => () => {}, save: async () => { throw new Error("must not direct-save unsaved model"); },
    }, providerId: "new-prov", newForm: true });
    assert.ok(handle);
    try {
      (handle!.node.querySelector('[data-ekdp-mc-action="fill-suggestion"]') as unknown as DomNode).click();
      await sleep(40);
      assert.equal(d.ctxInput.value, "262144", "context filled into official input");
      assert.equal(d.outInput.value, "32768", "max output filled into official input");
      assert.equal(d.capSwitches.image_in!.getAttribute("aria-checked"), "true", "official image switch toggled");
      assert.equal(d.capSwitches.dynamically_loaded_tools!.getAttribute("aria-checked"), "true", "official dynamic tools switch toggled");

      assert.equal(Object.hasOwn(handle!.buildEdit().edit as object, "adaptive_thinking"), false);
      const saved = await handle!.save({ closeAfter: false });
      assert.equal(saved, true, "pending draft prepared without throwing");
      assert.equal(rpcCalls.filter(c => c.action === "providers.updateModel").length, 0);
      assert.equal(d.outInput.value, "32768");
    } finally {
      handle!.dispose();
    }
  });
});

function mountTestPanel(doc: DomDoc, d: ReturnType<typeof buildAdvancedDialog>, edits: Record<string, unknown>[]) {
  const model = mc.normalizeModelItem({id: "team/alpha", provider: "team", model: "alpha", capabilities: ["thinking"]});
  const store = {
    snapshot: { loaded: true, byKey: new Map([["team/alpha", model]]) },
    save: async (_: string, entries: Array<{edit: Record<string, unknown>}>) => {
      edits.push(entries[0]!.edit);
      return new Map([["team/alpha", model]]);
    },
  };
  const { ctx } = makeCtx(doc, async () => ({}), {});
  const handle = mc.mountOfficialDialogPanel(ctx, d.dialog, { store, providerId: "team" });
  assert.ok(handle);
  return handle;
}

function changeInput(input: DomNode, value: string) {
  input.value = value;
  input.dispatchEvent({type: "input", preventDefault() {}, stopPropagation() {}});
}

test("dialog waits for delayed effort rows, blur cleanup and input commits before replay, including an initially empty list", async () => {
  for (const initial of [[], ["low"]]) {
    const doc = new DomDoc();
    const d = buildAdvancedDialog(doc, {model: "alpha", efforts: initial});
    const edits: Record<string, unknown>[] = [];
    const handle = mountTestPanel(doc, d, edits);
    // Simulate a batched render in a later task, nextTick focus and R(F)
    // deleting the previous input on blur if it was still blank.
    const committed = new Map<DomNode, string>();
    const inputs = () => d.effortsRoot.querySelectorAll("input") as DomNode[];
    let focused: DomNode | undefined;
    function bind(input: DomNode) {
      committed.set(input, input.value);
      input.addEventListener("input", () => {
        const value = input.value;
        queueMicrotask(() => committed.set(input, value));
      });
    }
    inputs().forEach(bind);
    const add = d.addEffortBtn.click.bind(d.addEffortBtn);
    d.addEffortBtn.click = () => {
      setTimeout(() => {
        add();
        const input = inputs().at(-1)!;
        bind(input);
        queueMicrotask(() => {
          if (focused?.isConnected && !committed.get(focused)?.trim()) focused.parentElement?.remove();
          focused = input;
        });
      }, 8);
    };
    const replayed: string[][] = [];
    d.confirmBtn.addEventListener("click", () => replayed.push(inputs().map(i => committed.get(i) ?? "?")));
    try {
      handle.node.querySelector('[data-ekdp-mc-action="effort-preset-标准"]')!.click();

      d.confirmBtn.click();
      d.confirmBtn.click();
      for (let i = 0; i < 60 && !replayed.length; i++) await sleep(5);
      assert.deepEqual(replayed, [["low", "medium", "high"]]);
      assert.equal(edits.length, 1);
      assert.deepEqual(edits[0]!.support_efforts, replayed[0]);
    } finally {
      handle.dispose();
    }
  }
});

test("dialog accepts subsequent native effort edits, normalizes context and clears visible efforts when thinking is disabled", async () => {
  const doc = new DomDoc();
  const d = buildAdvancedDialog(doc, {model: "alpha", context: "128K", efforts: ["low", "medium"]});
  const edits: Record<string, unknown>[] = [];
  const handle = mountTestPanel(doc, d, edits);
  try {
    handle.node.querySelector('[data-ekdp-mc-action="effort-preset-精简"]')!.click();
    await sleep(25);
    changeInput(d.effortsRoot.querySelectorAll("input")[1] as DomNode, "MAX");
    assert.equal(await handle.save({closeAfter:true}), true);
    assert.deepEqual(edits[0]!.support_efforts, ["low", "max"]);
    assert.equal(d.ctxInput.value, "131072");
    assert.deepEqual(d.officialConfirmCalls, [1]);
    handle.node.querySelector('[data-ekdp-mc-thinking="none"]')!.click();
    assert.equal(await handle.save({closeAfter:true}), true);
    assert.deepEqual(edits[1]!.support_efforts, []);
    assert.equal(d.effortsRoot.querySelectorAll("input").length, 0);
  } finally { handle.dispose(); }
});

test("dialog never persists or confirms if the native effort list cannot reach the requested shape", async () => {
  const doc = new DomDoc();
  const d = buildAdvancedDialog(doc, {model:"alpha"});
  const edits: Record<string, unknown>[] = [];
  const handle = mountTestPanel(doc, d, edits);
  d.addEffortBtn.click = () => {};
  try {
    handle.node.querySelector('[data-ekdp-mc-action="effort-preset-标准"]')!.click();
    assert.equal(await handle.save({closeAfter:true}), false);
    assert.equal(edits.length, 0);
    assert.deepEqual(d.officialConfirmCalls, []);
    assert.match(handle.node.querySelector("[data-ekdp-mc-dialog-status]")!.textContent, /思考等级/);
  } finally { handle.dispose(); }
});

test("dialog watcher releases hidden ancestors, avoids duplicate IDs and binds renames to the original row", async () => {
  const doc = new DomDoc();
  await withFakeGlobals(doc, async () => {
    const { ctx, rpcCalls } = makeCtx(doc, async action => action === "models.list" ? {
      items: ["alpha","beta"].map(model => ({id: "team/"+model, provider:"team", model, capabilities:["thinking"]})),
    } : {}, {});
    const table = buildTable180(doc, [{id:"alpha",context:"8192"}, {id:"beta",context:"65536"}]);
    const d = buildAdvancedDialog(doc, { model:"alpha", context:"16384" });
    const overlay = doc.createDomElement("div");
    doc.body.append(overlay);
    overlay.append(d.dialog);
    const pendingKey = Symbol.for("ekd.providerPendingModels");
    const globals = globalThis as Record<PropertyKey, unknown>;
    const cleanup = await mc.activate(ctx);
    const rescan = async () => {
      doc.dispatchEvent({type:"click", preventDefault() {}, stopPropagation() {}});
      await sleep(20);
    };
    try {
      await rescan();
      const panel = () => d.dialog.querySelector("[data-ekdp-mc-dialog-panel]");
      assert.ok(panel());
      panel()!.querySelector('[data-ekdp-mc-tool-use]')!.click();
      overlay.style.display = "none";
      await rescan();
      assert.ok(!panel(), "hidden dialog must detach its panel");
      overlay.style.display = "";
      await rescan();
      assert.ok(panel());
      changeInput(d.idInput, "beta");
      panel()!.querySelector('[data-ekdp-mc-tool-use]')!.click();
      d.confirmBtn.click();
      await sleep(20);
      assert.equal(rpcCalls.some(c => c.action === "providers.updateModel"), false);
      assert.equal(d.officialConfirmCalls.length, 0);
      changeInput(d.idInput, "gamma");
      d.confirmBtn.click();
      await sleep(20);
      const drafts = globals[pendingKey] as Map<string,Map<string,unknown>>;
      assert.ok(drafts.get("team")?.has("gamma"));
      assert.equal((table.rowNodes[0]!.querySelectorAll("input")[1] as DomNode).value, "16384");
      assert.equal((table.rowNodes[1]!.querySelectorAll("input")[1] as DomNode).value, "65536");
      assert.deepEqual(d.officialConfirmCalls, [1]);
    } finally { cleanup(); delete globals[pendingKey]; }
  });
});

test("dialog skips popouts and does not guess the owner across two visible matching forms", async () => {
  const doc = new DomDoc();
  await withFakeGlobals(doc, async () => {
    const mounted: Record<string, DomNode> = {};
    const {ctx} = makeCtx(doc, async () => ({items:[]}), mounted);
    buildTable180(doc, [{id:"alpha",context:"8192"}]);
    const d = buildAdvancedDialog(doc, {model:"alpha"});
    const popout = await mc.activate({...ctx, plugin: {surface:"popout"}});
    try {
      await sleep(20);
      assert.deepEqual(Object.keys(mounted), []);
      assert.ok(!d.dialog.querySelector("[data-ekdp-mc-dialog-panel]"));
    } finally { popout(); }
    buildTable180(doc, [{id:"alpha",context:"65536"}]);
    const cleanup = await mc.activate(ctx);
    try {
      await sleep(20);
      assert.ok(!d.dialog.querySelector("[data-ekdp-mc-dialog-panel]"));
    } finally { cleanup(); }
  });
});

test("renaming an existing dialog to the ID of another saved model cannot direct-save that model", async () => {
  const doc = new DomDoc();
  await withFakeGlobals(doc, async () => {
    const {ctx, rpcCalls} = makeCtx(doc, async action => action === "models.list" ? {
      items: ["alpha","beta"].map(model => ({id: "team/"+model, provider:"team", model})),
    } : {}, {});
    buildTable180(doc, [{id:"alpha", context:"8192"}, {id:"beta",context:"65536"}]);
    const d = buildAdvancedDialog(doc, {model:"alpha"});
    const cleanup = await mc.activate(ctx);
    try {
      await sleep(20);
      changeInput(d.idInput, "beta");
      d.dialog.querySelector("[data-ekdp-mc-tool-use]")!.click();
      d.confirmBtn.click();
      await sleep(20);
      assert.equal(rpcCalls.some(c => c.action === "providers.updateModel"), false);
      assert.equal(d.officialConfirmCalls.length, 0);
    } finally { cleanup(); }
  });
});

test("managed 1.8 rows use the fixed four-column grid even without action buttons", async () => {
  const doc = new DomDoc();
  await withFakeGlobals(doc, async () => {
    const {ctx} = makeCtx(doc, async () => ({items:[]}), {});
    const {head, rowNodes} = buildTable180(doc, [{id:"alpha",context:"8192",managed:true}]);
    const cleanup = await mc.activate(ctx);
    try {
      await sleep(20);
      assert.equal(head.children.length, 4);
      assert.equal(rowNodes[0]!.children.length, 4);
    } finally { cleanup(); }
  });
});

test("a preset enables thinking on an initially disabled model and stages only the extension fields for outer save", async () => {
  const doc = new DomDoc();
  await withFakeGlobals(doc, async () => {
    const {ctx, rpcCalls} = makeCtx(doc, async action => action === "models.list" ? {
      items: [{id:"team/alpha", provider:"team", model:"alpha", max_context_size:8192, max_output_size:2048}],
    } : {}, {});
    buildTable180(doc, [{id:"alpha",context:"8192"}]);
    const d = buildAdvancedDialog(doc, {model:"alpha",context:"8192",output:"2048"});
    const cleanup = await mc.activate(ctx);
    try {
      await sleep(20);
      d.dialog.querySelector('[data-ekdp-mc-action="effort-preset-精简"]')!.click();
      changeInput(d.ctxInput, "16384");
      d.confirmBtn.click();
      for (let count=0; count<60 && !d.isClosed(); count++) await sleep(5);
      assert.equal(rpcCalls.some(c => c.action === "providers.updateModel"), false);
      const drafts = (globalThis as Record<symbol, unknown>)[Symbol.for("ekd.providerPendingModels")] as Map<string,Map<string,Record<string,unknown>>>;
      const sent = drafts.get("team")!.get("alpha")!;
      assert.deepEqual(sent.support_efforts, ["low","high"]);
      assert.equal(sent.thinking,"toggle");
      assert.equal(sent.max_context_size, undefined);
      assert.equal(d.ctxInput.value, "16384");
    } finally { cleanup(); }
  });
});

test("new provider with a provisional ID keeps its draft only for the lifetime of its own form", async () => {
  const doc = new DomDoc();
  await withFakeGlobals(doc, async () => {
    const key = Symbol.for("ekd.providerPendingModels");
    const globals = globalThis as Record<PropertyKey,unknown>;
    delete globals[key];
    const {ctx} = makeCtx(doc, async () => ({items:[]}), {});
    const {form} = buildTable180(doc, [{id:"alpha",context:"8192"}]);
    const ap = doc.createDomElement("div");
    ap.className = "ap";
    ap.append(form);
    doc.body.append(ap);
    const d = buildAdvancedDialog(doc, {model:"alpha",context:"8192"});
    const cleanup = await mc.activate(ctx);
    try {
      await sleep(20);
      d.dialog.querySelector("[data-ekdp-mc-tool-use]")!.click();
      d.confirmBtn.click();
      await sleep(20);
      const drafts = globals[key] as Map<string,Map<string,unknown>>;
      assert.ok(drafts.get("__new__")?.has("alpha"));
      form.remove();
      cleanup();
      assert.equal(drafts.size, 0);
    } finally { cleanup(); delete globals[key]; }
  });
});

test("a newer models.list supersedes the displayed default while a dialog edit is pending", async () => {
  const doc = new DomDoc();
  await withFakeGlobals(doc, async () => {
    let saved = false;
    const model = {id:"team/alpha", provider:"team", model:"alpha", max_context_size:8192,
      capabilities:["thinking"], support_efforts:["low","high"]};
    const {ctx, rpcCalls} = makeCtx(doc, async action => {
      if (action === "models.list") return {items:[{...model, default_effort: saved ? "high" : "low"}]};
      if (action === "providers.updateModel") {
        saved = true;
        return {key:"team/alpha",model:{...model, default_effort:"low"}};
      }
      return {};
    }, {});
    buildTable180(doc, [{id:"alpha",context:"8192"}]);
    const open = () => buildAdvancedDialog(doc, {model:"alpha",context:"8192",efforts:["low","high"]});
    const first = open();
    const cleanup = await mc.activate(ctx);
    try {
      await sleep(20);
      first.dialog.querySelector("[data-ekdp-mc-tool-use]")!.click();
      first.confirmBtn.click();
      await sleep(25);
      assert.equal(saved, false);
      saved = true;
      document.defaultView!.dispatchEvent(new Event("ekdp-mc:models-updated"));
      await sleep(25);
      assert.ok(rpcCalls.filter(c => c.action === "models.list").length >= 2);
      first.dialog.remove();
      const next = open();
      doc.dispatchEvent({type:"click",preventDefault(){},stopPropagation(){}});
      await sleep(20);
      assert.equal((next.dialog.querySelector("[data-ekdp-mc-default-effort]") as DomNode).value, "high");
    } finally { cleanup(); }
  });
});

test("native grid batch edit stages every revision and discards changes on close", async () => {
  const doc = new DomDoc();
  await withFakeGlobals(doc, async () => {
    const models = ["group/alpha", "beta"].map((model, i) => ({
      id: `team/${model}`, provider: "team", model, revision: `r${i}`, max_context_size: 65536,
    }));
    buildTable180(doc, models.map(m => ({ id: m.model, context: "65536" })));
    const { ctx, rpcCalls } = makeCtx(doc, async action => action === "models.list" ? { items: models } : {}, {});
    const cleanup = await mc.activate(ctx);
    const key = Symbol.for("ekd.providerPendingModels");
    const globals = globalThis as Record<symbol, unknown>;
    try {
      await sleep(40);
      for (const selector of ['[data-ekdp-mc-action="batch-toggle"]', '[data-ekdp-mc-action="select-all"]',
        '[data-ekdp-mc-action="batch-edit"]', '[data-capability="video_in"]', '[data-ekdp-mc-action="save"]']) {
        const control = doc.body.querySelector(selector) as unknown as DomNode;
        assert.ok(control, selector);
        control.click();
      }
      await sleep(35);
      const drafts = globals[key] as Map<string, Map<string, Record<string, unknown>>>;
      for (const m of models) {
        const draft = drafts.get("team")!.get(m.model)!;
        assert.equal(draft.expectedRevision, m.revision);
        assert.equal(draft.originalModelId, m.model);
        assert.deepEqual(draft.capabilities, ["video_in"]);
      }
      assert.ok(rpcCalls.every(c => c.action === "models.list"));
      await cleanup();
      assert.equal(drafts.has("team"), false);
    } finally { await cleanup(); delete globals[key]; }
  });
});

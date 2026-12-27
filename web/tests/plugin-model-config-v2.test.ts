import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { FakeDocument, FakeElement, FakeObserver, type FakeEvent } from "./helpers/fake-dom.js";

const renderer = new URL("../../../../plugins/model-config/renderer.js", import.meta.url);
interface Plugin {
  activate(ctx: unknown): Promise<() => void>;
  renderSettings(ctx: unknown, el: unknown): () => void;
  parseTokenSize(text: string): { value: number | null; error: string };
}
const bytes = await readFile(renderer);
const plugin = await import(`data:text/javascript;base64,${bytes.toString("base64")}`) as Plugin;

class Element extends FakeElement {
  value = "";
  type = "";
  disabled = false;
  checked = false;
  nativeEvents: string[] = [];
  queries = 0;
  writes = 0;

  focus() {
    (this.ownerDocument as Document).activeElement = this;
  }

  override setAttribute(name: string, value: string) {
    this.writes += 1;
    super.setAttribute(name, value);
  }

  override querySelectorAll(selector: string): Element[] {
    this.queries += 1;
    return super.querySelectorAll(selector) as Element[];
  }

  override dispatchEvent(event: unknown) {
    const type = (event as FakeEvent).type;
    this.nativeEvents.push(type);
    return super.dispatchEvent({ preventDefault() {}, stopPropagation() {}, ...event as Partial<FakeEvent>, type, target: this });
  }
}

class WindowBus extends EventTarget {
  Event = Event;
  CustomEvent = CustomEvent;
  MutationObserver = class extends FakeObserver {
    override observe(target: unknown, options: MutationObserverInit) {
      if (!FakeObserver.live.includes(this)) FakeObserver.live.push(this);
      super.observe(target, options);
    }

    override disconnect() {
      this.observed.length = 0;
      super.disconnect();
    }
  };
  HTMLInputElement = class {};
}

class Document extends FakeDocument {
  nodeType = 9;
  defaultView = new WindowBus();
  activeElement: Element | null = null;

  override createElement(tag: string): Element {
    const element = new Element(tag);
    element.ownerDocument = this;
    return element;
  }
}

function make(doc: Document, tag: string, style = "", text = "") {
  const element = doc.createElement(tag);
  element.className = style;
  element.textContent = text;
  return element;
}

function node(root: FakeElement, selector: string): Element {
  const found = root.querySelector(selector);
  assert.ok(found, `missing ${selector}`);
  return found as Element;
}

function action(root: FakeElement, name: string) {
  return node(root, `[data-ekdp-mc-action="${name}"]`);
}

function field(root: FakeElement, name: string) {
  return node(root, `[data-ekdp-mc-field="${name}"]`);
}

function type(input: Element, value: string) {
  input.value = value;
  input.dispatchEvent({ type: "input" });
}

function texts(root: FakeElement): string {
  return [root.textContent, ...root.children.map(texts)].join(" ");
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (cause: unknown) => void;
  const promise = new Promise<T>((success, error) => { resolve = success; reject = error; });
  return { promise, resolve, reject };
}

async function flush() {
  for (let i = 0; i < 40; i++) await Promise.resolve();
}

function model(id: string, extra: Record<string, unknown> = {}) {
  return { id: `team/${id}`, provider: "team", model: id, name: id, max_context_size: 131072, ...extra };
}

function providerForm(doc: Document, ids: string[], columns = ["Model ID", "Context Window", "Display Name", ""]) {
  const dialog = make(doc, "div", "settings-dialog");
  const form = make(doc, "div", "pf");
  const provider = make(doc, "div", "pf-field");
  const name = make(doc, "input");
  name.value = "team";
  provider.append(name);
  const table = make(doc, "div", "pmt");
  const head = make(doc, "div", "pmt-grid pmt-head");
  for (const column of columns) head.append(make(doc, "span", "", column));
  table.append(head);
  const add = (id: string) => {
    const row = make(doc, "div", "pmt-grid");
    const idInput = make(doc, "input");
    idInput.value = id;
    const context = make(doc, "input");
    context.value = "131072";
    const display = make(doc, "input");
    display.value = id;
    const remove = make(doc, "button");
    remove.setAttribute("aria-label", "モデルを削除");
    row.append(idInput, context, display, remove);
    table.append(row);
    return { id, row, idInput, context, display };
  };
  const rows = ids.map(add);
  const slot = make(doc, "div", "ekdp-slot-provider-form");
  form.append(provider, table, slot);
  dialog.append(form);
  doc.body.append(dialog);
  return { dialog, form, table, head, rows, add, slot };
}

interface Call { action: string; payload?: Record<string, unknown>; signal?: AbortSignal }
function harness(request: (call: Call) => unknown | Promise<unknown>) {
  const doc = new Document();
  const log: Call[] = [];
  const commands: string[] = [];
  const cleanups: Array<() => void> = [];
  const core = {
    async request(action: string, payload?: Record<string, unknown>, options?: { signal?: AbortSignal }) {
      const call = { action, payload, signal: options?.signal };
      log.push(call);
      return request(call);
    },
  };
  function context(slots: Element[] = []) {
    return {
      core,
      host: { features: ["models.slashKey"] },
      ui: { mount(_slot: string, render: (element: Element) => () => void) {
        const dispose = slots.map(render);
        return { dispose: () => dispose.forEach(clean => clean?.()) };
      } },
      commands: {
        async register(id: string) { commands.push(`register ${id}`); },
        async unregister(id: string) { commands.push(`unregister ${id}`); },
      },
      onDispose(fn: () => void) { cleanups.push(fn); },
    };
  }
  function overview() {
    const mount = make(doc, "div");
    doc.body.append(mount);
    return { mount, dispose: plugin.renderSettings(context(), mount) };
  }
  return { doc, log, commands, cleanups, context, overview };
}

function overviewRow(mount: Element, id: string) {
  const row = mount.querySelectorAll(".ekdp-mc-item").find(row => node(row, ".ekdp-mc-item-id").textContent === id);
  assert.ok(row, `missing model ${id}`);
  return row;
}

function openOverview(mount: Element, id: string) {
  const row = overviewRow(mount, id);
  action(row, "model-toggle").click();
  return node(row, ".ekdp-mc-editor-form");
}

function openDrawer(row: FakeElement) {
  node(row, "[data-ekdp-mc-trigger]").click();
  return node(row, ".ekdp-mc-drawer");
}

test("host input projects one row without reading layout, rescanning the table or mutating sibling rows", async t => {
  const names = Array.from({ length: 120 }, (_, index) => `model-${index}`);
  const h = harness(() => ({ items: names.map(id => model(id)) }));
  const { form, table, rows, slot } = providerForm(h.doc, names);
  const original = Object.getOwnPropertyDescriptor(globalThis, "getComputedStyle");
  const layout = t.mock.fn(() => { assert.fail("layout must not be measured while enhancing the native model form"); });
  Object.defineProperty(globalThis, "getComputedStyle", { value: layout, configurable: true });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "getComputedStyle", original);
    else Reflect.deleteProperty(globalThis, "getComputedStyle");
  });
  const dispose = await plugin.activate(h.context([slot]));
  t.after(dispose);
  await flush();
  const first = rows[0]!;
  const other = node(rows[119]!.row, "[data-ekdp-mc-trigger]");
  const originalTail = node(first.row, "[data-ekdp-mc-trigger]");
  const initial = [form.queries, table.queries, other.writes, h.log.length];
  for (const value of ["1", "12", "128", "1280"]) type(first.context, value);
  for (const value of ["m", "mo", "model-0"]) type(first.idInput, value);
  assert.deepEqual([form.queries, table.queries, other.writes, h.log.length], initial);
  assert.equal(node(first.row, "[data-ekdp-mc-trigger]"), originalTail);
  assert.equal(layout.mock.callCount(), 0);
  const observed = FakeObserver.live.at(-1)!.observed;
  assert.ok(observed.some(({ target, options }) => target === table && options.attributes));
  assert.ok(observed.every(({ options }) => !(options.subtree && options.attributes)));
});

test("unrecognized or reordered official headers block inline writes and offer the working overview", async t => {
  const h = harness(call => call.action === "models.list" ? { items: [model("alpha")] } : {});
  const { rows, slot, table } = providerForm(h.doc, ["alpha"], ["Model ID", "Display Name", "Context Window", ""]);
  t.after(await plugin.activate(h.context([slot])));
  await flush();
  assert.equal(rows[0]!.row.querySelector("[data-ekdp-mc-trigger]"), null);
  assert.equal(table.getAttribute("data-ekdp-mc-table"), null);
  const fallback = node(slot, "[data-ekdp-mc-fallback]");
  assert.match(texts(fallback), /无法确认官方模型表/);
  node(fallback, "[data-ekdp-mc-fallback-open]").click();
  const editor = openOverview(fallback, "alpha");
  assert.ok(field(editor, "context"));
  assert.equal(h.log.filter(call => call.action.startsWith("providers.update")).length, 0);
});

test("duplicate model IDs cannot create a write target even on a recognized table", async t => {
  const h = harness(() => ({ items: [model("alpha")] }));
  const { rows, slot, form } = providerForm(h.doc, ["alpha", "alpha"]);
  t.after(await plugin.activate(h.context([slot])));
  await flush();
  const drawer = openDrawer(rows[0]!.row);
  assert.match(texts(drawer), /模型 ID 重复/);
  assert.equal(drawer.querySelector('[data-ekdp-mc-action="save"]'), null);
  assert.equal(action(form, "backfill").disabled, true);
});

test("one shared refresh per event burst and stale snapshots preserve the active IME, focus and draft", async t => {
  const older = deferred<unknown>();
  const newer = deferred<unknown>();
  let count = 0;
  const h = harness(() => [ { items: [model("alpha"), model("beta")] }, older.promise, newer.promise ][count++]);
  const { slot } = providerForm(h.doc, ["alpha", "beta"]);
  t.after(await plugin.activate(h.context([slot])));
  const view = h.overview();
  t.after(view.dispose);
  await flush();
  assert.equal(count, 1, "the table and overview reuse the same initial list");
  const editor = openOverview(view.mount, "alpha");
  const ctx = field(editor, "context");
  ctx.focus();
  ctx.dispatchEvent({ type: "compositionstart" });
  ctx.value = "1.5M";
  ctx.dispatchEvent({ type: "input", isComposing: true });
  const { defaultView: win } = h.doc;
  const detail = { changeId: "same-source" };
  win.dispatchEvent(new CustomEvent("ekdp-mc:models-updated", { detail }));
  win.dispatchEvent(new CustomEvent("ekd:config-saved", { detail }));
  win.dispatchEvent(new CustomEvent("ekd:official-config-changed"));
  await flush();
  assert.equal(count, 2);
  win.dispatchEvent(new CustomEvent("ekdp-mc:models-updated", { detail }));
  await flush();
  assert.equal(count, 2, "a tagged counterpart arriving later is still deduplicated");
  win.dispatchEvent(new CustomEvent("ekd:official-config-changed"));
  await flush();
  assert.equal(count, 3);
  assert.equal(h.log[1]!.signal?.aborted, true);
  newer.resolve({ items: [model("alpha", { name: "Latest Alpha" }), model("beta", { name: "Latest Beta" })] });
  await flush();
  older.resolve({ items: [model("alpha", { name: "Stale Alpha" })] });
  await flush();
  assert.equal(h.doc.activeElement, ctx);
  assert.equal(field(editor, "context"), ctx);
  assert.equal(ctx.value, "1.5M");
  assert.match(texts(view.mount), /Latest Alpha.*Latest Beta/);
  assert.doesNotMatch(texts(view.mount), /Stale Alpha/);
  assert.equal(action(editor, "save").disabled, true);
  ctx.dispatchEvent({ type: "compositionend" });
  assert.equal(action(editor, "save").disabled, false);
  assert.match(texts(editor), /1,572,864 Token/);
});

test("a suggestion drops after draft edits or model switches and blocks an overlapping save", async t => {
  const first = deferred<unknown>();
  const second = deferred<unknown>();
  let suggestions = 0;
  const h = harness(call => {
    if (call.action === "models.list") return { items: [model("alpha"), model("beta")] };
    if (call.action === "providers.modelSuggestion") return [first.promise, second.promise][suggestions++];
    return {};
  });
  const table = providerForm(h.doc, ["alpha", "beta"]);
  t.after(await plugin.activate(h.context([table.slot])));
  const view = h.overview();
  t.after(view.dispose);
  await flush();
  const editor = openOverview(view.mount, "alpha");
  const drawer = openDrawer(table.rows[0]!.row);
  type(field(drawer, "output"), "32K");
  action(editor, "suggest").click();
  assert.equal(action(drawer, "save").disabled, true);
  action(drawer, "save").click();
  assert.equal(h.log.some(call => call.action === "providers.updateModel"), false);
  type(field(editor, "context"), "256K");
  first.resolve({ suggestion: { max_context_size: 524288 } });
  await flush();
  assert.equal(field(editor, "context").value, "256K");
  assert.equal(action(drawer, "save").disabled, false);
  action(editor, "suggest").click();
  const beta = openOverview(view.mount, "beta");
  second.resolve({ suggestion: { image_in: true } });
  await flush();
  assert.equal(node(editor, '[data-capability="image_in"]').getAttribute("aria-pressed"), "false");
  assert.equal(node(beta, '[data-capability="image_in"]').getAttribute("aria-pressed"), "false");
});

test("single, selected batch and suggestions lock only the overlapping provider/model keys", async t => {
  const batch = deferred<unknown>();
  const gamma = deferred<unknown>();
  const records = [model("alpha"), model("beta"), model("gamma")];
  const h = harness(call => {
    if (call.action === "models.list") return { items: records };
    if (call.action === "providers.updateModel") return gamma.promise;
    if (call.action === "providers.updateModels") return batch.promise;
    return {};
  });
  const table = providerForm(h.doc, ["alpha", "beta", "gamma"]);
  t.after(await plugin.activate(h.context([table.slot])));
  const view = h.overview();
  t.after(view.dispose);
  await flush();
  const alpha = openOverview(view.mount, "alpha");
  type(field(alpha, "context"), "256K");
  const beta = openOverview(view.mount, "beta");
  type(field(beta, "context"), "256K");
  const third = openOverview(view.mount, "gamma");
  type(field(third, "context"), "256K");
  action(table.form, "batch-toggle").click();
  for (const row of table.rows.slice(0, 2)) {
    const select = node(row.row, ".ekdp-mc-sel-input");
    select.checked = true;
    select.dispatchEvent({ type: "change" });
  }
  action(table.form, "batch-edit").click();
  const drawer = node(table.form, "[data-ekdp-mc-batch]");
  for (const editor of [alpha, drawer]) assert.doesNotMatch(texts(editor), /自适应/);
  node(drawer, '[data-capability="image_in"]').click();
  action(drawer, "save").click();
  assert.equal(action(alpha, "save").disabled, true);
  assert.equal(action(beta, "suggest").disabled, true);
  assert.equal(action(third, "save").disabled, false);
  action(alpha, "save").click();
  action(beta, "suggest").click();
  action(third, "save").click();
  assert.deepEqual(h.log.filter(call => call.action !== "models.list").map(call => call.action),
    ["providers.updateModels", "providers.updateModel"]);
  assert.equal(h.log.find(call => call.action === "providers.updateModel")?.payload?.model, "team/gamma");
  batch.resolve({ provider: "team", models: records.slice(0, 2).map(model => ({ key: model.id, model })) });
  gamma.resolve({ provider: "team", key: "team/gamma", model: records[2] });
  await flush();
  assert.equal(action(alpha, "save").disabled, false);
  assert.equal(action(beta, "suggest").disabled, false);
});

test("save replies cannot mutate a removed table or an edited native context", async t => {
  const reply = deferred<unknown>();
  const second = deferred<unknown>();
  let saves = 0;
  const h = harness(call => call.action === "models.list" ? { items: [model("alpha")] } : [reply.promise, second.promise][saves++]);
  const first = providerForm(h.doc, ["alpha"]);
  const secondForm = providerForm(h.doc, ["alpha"]);
  t.after(await plugin.activate(h.context([first.slot, secondForm.slot])));
  await flush();
  const drawer = openDrawer(first.rows[0]!.row);
  type(field(drawer, "context"), "256K");
  action(drawer, "save").click();
  first.table.remove();
  reply.resolve({ provider: "team", key: "team/alpha", model: model("alpha", { max_context_size: 262144 }) });
  await flush();
  assert.equal(first.rows[0]!.context.value, "131072");
  assert.deepEqual(first.rows[0]!.context.nativeEvents, []);
  const other = openDrawer(secondForm.rows[0]!.row);
  type(field(other, "context"), "512K");
  action(other, "save").click();
  type(secondForm.rows[0]!.context, "900001");
  second.resolve({ provider: "team", key: "team/alpha", model: model("alpha", { max_context_size: 524288 }) });
  await flush();
  assert.equal(secondForm.rows[0]!.context.value, "900001");
  assert.deepEqual(secondForm.rows[0]!.context.nativeEvents, ["input"]);
});

test("a save re-resolves a replaced row in the current table and never writes the old input", async t => {
  const reply = deferred<unknown>();
  const h = harness(call => call.action === "models.list" ? { items: [model("alpha")] } : reply.promise);
  const table = providerForm(h.doc, ["alpha"]);
  t.after(await plugin.activate(h.context([table.slot])));
  await flush();
  const previous = table.rows[0]!;
  const drawer = openDrawer(previous.row);
  type(field(drawer, "context"), "256K");
  action(drawer, "save").click();
  previous.row.remove();
  const next = table.add("alpha");
  reply.resolve({ provider: "team", key: "team/alpha", model: model("alpha", { max_context_size: 262144 }) });
  await flush();
  assert.equal(previous.context.value, "131072");
  assert.equal(next.context.value, "262144");
  assert.deepEqual(next.context.nativeEvents, ["input", "change"]);
});

test("output fallback is shared, bounded, and superseded by an explicit core value", async t => {
  let records = [model("alpha")];
  const h = harness(call => {
    if (call.action === "models.list") return { items: records };
    return { provider: "team", key: "team/alpha", model: model("alpha", { max_output_size: 32768 }) };
  });
  const table = providerForm(h.doc, ["alpha"]);
  t.after(await plugin.activate(h.context([table.slot])));
  const view = h.overview();
  t.after(view.dispose);
  await flush();
  const drawer = openDrawer(table.rows[0]!.row);
  type(field(drawer, "output"), "32K");
  action(drawer, "save").click();
  await flush();
  const overview = openOverview(view.mount, "alpha");
  assert.equal(field(overview, "output").value, "32K");
  assert.match(texts(drawer), /读回：.*32,768 Token.*下次使用此模型/);
  records = [model("alpha", { max_output_size: 65536 })];
  h.doc.defaultView.dispatchEvent(new CustomEvent("ekd:official-config-changed"));
  await flush();
  assert.equal(field(overview, "output").value, "64K");
  assert.equal(field(drawer, "output").value, "64K");
  records = [model("alpha", { max_output_size: null })];
  h.doc.defaultView.dispatchEvent(new CustomEvent("ekd:official-config-changed"));
  await flush();
  assert.equal(field(overview, "output").value, "");
  assert.match(texts(overview), /模型默认值/);
  records = [model("alpha", { max_output_size: 8192 }), ...Array.from({ length: 260 }, (_, i) => model(`recent-${i}`, { max_output_size: 16384 }))];
  h.doc.defaultView.dispatchEvent(new CustomEvent("ekd:official-config-changed"));
  await flush();
  records = [model("alpha"), model("recent-259")];
  h.doc.defaultView.dispatchEvent(new CustomEvent("ekd:official-config-changed"));
  await flush();
  assert.equal(field(overview, "output").value, "");
  assert.equal(field(openOverview(view.mount, "recent-259"), "output").value, "16K");
});

test("activation binds cleanup before registration and unregisters after an in-flight registration finishes", async () => {
  const registration = deferred<void>();
  const h = harness(() => ({ items: [model("alpha")] }));
  const table = providerForm(h.doc, ["alpha"]);
  const ctx = h.context([table.slot]);
  ctx.commands.register = async (id: string) => {
    h.commands.push(`register ${id}`);
    assert.equal(h.cleanups.length, 1);
    return registration.promise;
  };
  const active = plugin.activate(ctx);
  await flush();
  assert.ok(table.table.hasAttribute("data-ekdp-mc-table"));
  h.cleanups[0]!();
  assert.equal(table.table.hasAttribute("data-ekdp-mc-table"), false);
  assert.equal(h.doc.head.querySelectorAll("[data-ekdp-mc-styles]").length, 0);
  registration.resolve();
  const dispose = await active;
  dispose();
  assert.deepEqual(h.commands, ["register kimicode-plus.model-config.open", "unregister kimicode-plus.model-config.open"]);
});

test("independent drawers and stable capability controls expose exact decimal token values and bounds", async t => {
  const h = harness(() => ({ items: [model("alpha"), model("beta")] }));
  const first = providerForm(h.doc, ["alpha"]);
  const second = providerForm(h.doc, ["beta"]);
  t.after(await plugin.activate(h.context([first.slot, second.slot])));
  const view = h.overview();
  t.after(view.dispose);
  await flush();
  const a = openDrawer(first.rows[0]!.row);
  const b = openDrawer(second.rows[0]!.row);
  assert.notEqual(a.id, b.id);
  assert.equal(node(first.rows[0]!.row, "[data-ekdp-mc-trigger]").getAttribute("aria-controls"), a.id);
  assert.equal(node(second.rows[0]!.row, "[data-ekdp-mc-trigger]").getAttribute("aria-controls"), b.id);
  const viewEditor = openOverview(view.mount, "alpha");
  const overviewItem = overviewRow(view.mount, "alpha");
  const otherItem = overviewRow(view.mount, "beta");
  const pill = node(viewEditor, '[data-capability="image_in"]');
  pill.focus();
  pill.click();
  assert.equal(h.doc.activeElement, pill);
  assert.equal(node(viewEditor, '[data-capability="image_in"]'), pill);
  assert.equal(pill.getAttribute("aria-pressed"), "true");
  assert.ok(pill.classList.contains("is-active"));
  assert.match(node(overviewItem, ".ekdp-mc-item-summary").textContent, /图片/);
  assert.equal(overviewRow(view.mount, "beta"), otherItem);
  for (const editor of [a, viewEditor]) {
    type(field(editor, "context"), "1.5M");
    type(field(editor, "output"), "128.5K");
    assert.match(texts(editor), /1,572,864 Token · 可填 1–1,000,000,000 Token/);
    assert.match(texts(editor), /131,584 Token · 可填 1–1,572,864 Token/);
    assert.match(texts(editor), /将保存：/);
    type(field(editor, "output"), "1.51M");
    assert.match(texts(editor), /换算后必须是整数/);
    assert.equal(action(editor, "save").disabled, true);
    type(field(editor, "output"), "1,000,000,001");
    assert.match(texts(editor), /1 到 1,000,000,000/);
  }
  assert.deepEqual(plugin.parseTokenSize("1.5M"), { value: 1572864, error: "" });
  assert.deepEqual(plugin.parseTokenSize("128.5K"), { value: 131584, error: "" });
  assert.equal(plugin.parseTokenSize("0.00000095367431640625M").value, 1);
  assert.equal(plugin.parseTokenSize("0.000000953674316406249M").value, null);
});

test("suggestion comparisons name their source and a failed save preserves the same editable draft for retry", async t => {
  let writes = 0;
  const h = harness(call => {
    if (call.action === "models.list") return { items: [model("alpha")] };
    if (call.action === "providers.modelSuggestion") return { suggestion: { max_context_size: 262144 } };
    if (++writes === 1) throw new Error("core temporarily unavailable");
    return { provider: "team", key: "team/alpha", model: model("alpha", { max_context_size: 262144 }) };
  });
  const view = h.overview();
  t.after(view.dispose);
  await flush();
  const form = openOverview(view.mount, "alpha");
  const input = field(form, "context");
  action(form, "suggest").click();
  await flush();
  assert.equal(input.value, "256K");
  assert.match(texts(form), /来源：models\.dev.*131,072 Token → 262,144 Token/);
  action(form, "save").click();
  await flush();
  assert.match(texts(form), /草稿已保留，可重试/);
  assert.equal(field(form, "context"), input);
  assert.equal(input.value, "256K");
  action(form, "save").click();
  await flush();
  assert.match(texts(form), /读回：上下文 262,144 Token.*下次使用此模型对话/);
});

function nativeProviderId(h: ReturnType<typeof harness>, form: Element, provider: string) {
  const wrapper = make(h.doc, "div", "pid");
  wrapper.append(make(h.doc, "span", "pid-label", "Provider ID"), make(h.doc, "code", "pid-value", provider));
  node(form, ".pf-field").append(wrapper);
}

test("official required marks and the explicit provider ID disambiguate identical model IDs", async t => {
  const h = harness(call => call.action === "models.list"
    ? { items: [model("alpha"), { ...model("alpha"), id: "another/alpha", provider: "another" }] }
    : { provider: "team", key: "team/alpha", model: model("alpha", { max_context_size: 262144 }) });
  const { rows, form, slot } = providerForm(h.doc, ["alpha"], ["模型 ID *", "上下文 *", "显示名", ""]);
  node(form, ".pf-field input").value = "another";
  nativeProviderId(h, form, "team");
  t.after(await plugin.activate(h.context([slot])));
  await flush();
  const editor = openDrawer(rows[0]!.row);
  type(field(editor, "context"), "256K");
  action(editor, "save").click();
  await flush();
  assert.equal(h.log.find(call => call.action === "providers.updateModel")?.payload?.model, "team/alpha");
  assert.equal(rows[0]!.context.value, "262144");
});

test("the official managed span and disabled fields allow an inspect-only drawer", async t => {
  const h = harness(() => ({ items: [{ ...model("alpha"), id: "managed:kimi-code/alpha", provider: "managed:kimi-code" }] }));
  const { rows, slot } = providerForm(h.doc, ["alpha"], ["Model ID *", "Context *", "Display name", ""]);
  const first = rows[0]!;
  first.row.children.at(-1)!.remove();
  first.row.append(make(h.doc, "span"));
  for (const input of [first.idInput, first.context, first.display]) input.disabled = true;
  t.after(await plugin.activate(h.context([slot])));
  await flush();
  const editor = openDrawer(first.row);
  assert.match(texts(editor), /官方托管/);
  assert.equal(editor.querySelector('[data-ekdp-mc-action="save"]'), null);
});

test("catalog preview shows all proposed changes before a separately confirmed batch write", async t => {
  const h = harness(call => {
    if (call.action === "models.list") return { items: [model("alpha"), model("beta")] };
    if (call.action === "providers.modelSuggestion") return { suggestions: { alpha: { image_in: true }, beta: { max_context_size: 262144 } } };
    return { provider: "team", models: [{ key: "team/beta", model: model("beta", { max_context_size: 262144 }) }] };
  });
  const table = providerForm(h.doc, ["alpha", "beta"]);
  t.after(await plugin.activate(h.context([table.slot])));
  await flush();
  action(table.form, "preview-backfill").click();
  await flush();
  const preview = node(table.form, ".ekdp-mc-catalog-preview");
  assert.equal(preview.hidden, false);
  assert.match(texts(preview), /models\.dev.*alpha.*输入与工具 无 → 图片.*beta.*131,072 Token → 262,144 Token/);
  assert.equal(h.log.filter(call => call.action === "providers.updateModels").length, 0);
  action(preview, "apply-backfill").click();
  await flush();
  assert.equal(h.log.filter(call => call.action === "providers.modelSuggestion").length, 1);
  assert.equal(h.log.filter(call => call.action === "providers.updateModels").length, 1);
  assert.equal(table.rows[1]!.context.value, "262144");
  assert.equal(preview.hidden, true);
});

test("switching to recognized localized headers and adding or removing rows retains surviving controls", async t => {
  const h = harness(() => ({ items: [model("alpha"), model("beta"), model("gamma")] }));
  const table = providerForm(h.doc, ["alpha", "beta"], ["模型 ID *", "上下文 *", "显示名", ""]);
  t.after(await plugin.activate(h.context([table.slot])));
  await flush();
  const first = table.rows[0]!;
  const trigger = node(first.row, "[data-ekdp-mc-trigger]");
  const drawer = openDrawer(first.row);
  type(field(drawer, "context"), "256K");
  const headers = table.head.children.filter(child => !child.hasAttribute("data-ekdp-mc-mount"));
  headers[0]!.textContent = "Model ID *";
  headers[1]!.textContent = "Context *";
  headers[2]!.textContent = "Display name";
  const removed = table.rows[1]!.row;
  removed.remove();
  const added = table.add("gamma");
  FakeObserver.live.at(-1)!.emit([
    { type: "characterData", target: headers[0] },
    { type: "childList", target: table.table, addedNodes: [added.row], removedNodes: [removed] },
  ]);
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(node(first.row, "[data-ekdp-mc-trigger]"), trigger);
  assert.equal(field(drawer, "context").value, "256K");
  assert.ok(node(added.row, "[data-ekdp-mc-trigger]"));
  assert.equal(removed.querySelector("[data-ekdp-mc-trigger]"), null);
});

test("4N review regression: empty public suggestion does not treat saved model itself as official catalog match", async t => {
  const h = harness(call => {
    if (call.action === "models.list") return { items: [model("custom-x", { capabilities: ["image_in", "thinking"] })] };
    if (call.action === "providers.modelSuggestion") return { suggestion: {} };
    return {};
  });
  const view = h.overview();
  t.after(view.dispose);
  await flush();
  const form = openOverview(view.mount, "custom-x");
  const imgPill = node(form, '[data-capability="image_in"]');
  assert.equal(imgPill.getAttribute("aria-pressed"), "true");
  imgPill.click();
  assert.equal(imgPill.getAttribute("aria-pressed"), "false");
  action(form, "suggest").click();
  await flush();
  assert.equal(node(form, '[data-capability="image_in"]').getAttribute("aria-pressed"), "false", "must not revert user uncheck");
  assert.match(texts(form), /暂无此模型的建议/);
  assert.doesNotMatch(texts(form), /来源：官方模型目录/);
});

test("saved model receipts use the original model id for custom aliases and nested paths", async () => {
  const { readSavedModels } = await import(new URL("../../../../plugins/model-config-src/src/services/providers.js", import.meta.url).href);
  const saved = readSavedModels({ models: [
    { key: "custom", revision: "r2", model: { provider: "p", model: "group/a" } },
    { key: "other", revision: "wrong", model: { provider: "q", model: "group/a" } },
  ] }, "p", [{ model: "p/group/a" }]);
  assert.equal(saved.size, 1);
  assert.equal(saved.get("p/group/a").revision, "r2");
});

test("catalog fill preserves disabled thinking unless overwrite is selected", async () => {
  const { buildCatalogBackfillEdit } = await import(new URL("../../../../plugins/model-config-src/src/services/suggestions.js", import.meta.url).href);
  const model = { thinking: "none", knownCaps: [], adaptiveThinking: false, supportEfforts: [], maxContextSize: 100000 };
  const recommended = { thinking: "toggle", adaptive_thinking: true, support_efforts: ["high"], max_output_size: 8000 };
  const fill = (overwriteManual: boolean) => buildCatalogBackfillEdit(model, recommended, { overwriteManual });
  assert.deepEqual(fill(false), { max_output_size: 8000 });
  assert.equal(fill(true).thinking, "toggle");
  model.thinking = "toggle";
  assert.equal(fill(false).adaptive_thinking, undefined);
  assert.equal(Object.hasOwn(fill(true), "adaptive_thinking"), false);
});

test("drafts, batch templates and suggestions never override the provider's thinking protocol", async () => {
  const source = new URL("../../../../plugins/model-config-src/src/", import.meta.url);
  const { normalizeModelItem } = await import(new URL("model/models.js", source).href);
  const { createDraftFromModel, computeDraftPatch, describeReadback, batchTemplate } = await import(new URL("model/draft.js", source).href);
  const { applySuggestionToDraft, suggestionToPendingEdit } = await import(new URL("services/suggestions.js", source).href);
  for (const stored of [{}, { adaptive_thinking: false }, { adaptiveThinking: true }]) {
    const item = normalizeModelItem({ id: "team/m", provider: "team", model: "m", capabilities: ["thinking"], max_context_size: 8192, ...stored });
    const draft = createDraftFromModel(item);
    assert.doesNotMatch(describeReadback(item), /自适应/);
    draft.contextText = "16384";
    assert.deepEqual(computeDraftPatch(item, draft).edit, { max_context_size: 16384 });
    const recommendation = { thinking: "toggle", adaptive_thinking: true, support_efforts: ["high"] };
    const result = applySuggestionToDraft(item, draft, recommendation, null);
    assert.doesNotMatch(result.applied.join(" "), /自适应/);
    assert.equal(Object.hasOwn(draft, "adaptiveThinking"), false);
    assert.deepEqual(suggestionToPendingEdit(recommendation), { thinking: "toggle", support_efforts: ["high"] });
    for (const thinking of ["toggle", "none", "always"]) {
      draft.thinking = thinking;
      for (const { edit } of [computeDraftPatch(item, draft), batchTemplate(draft)]) {
        assert.equal(Object.hasOwn(edit, "adaptive_thinking"), false);
        assert.deepEqual(edit.support_efforts ?? [], thinking === "none" ? [] : ["high"]);
      }
    }
  }
});

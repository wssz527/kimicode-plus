import { normalizeModelItem, summarizeModelCapabilities, hasCustomModelConfig } from "../model/models.js";
import { describeChanges, describeReadback } from "../model/draft.js";
import { parseTokenSize } from "../model/token-size.js";
import { findHostTable, inspectHostRow, inspectHostTable, providerIdentity, resolveRowModelRecord, resolveTableProviderId,
  rowAlias, setNativeInputValue, TABLE_MOUNT_ATTR, TABLE_MOUNT_SELECTOR } from "../services/host-table.js";
import { buildCatalogBackfillEdit, loadCatalogSuggestions } from "../services/suggestions.js";
import { connectSync } from "../state/sync.js";
import { acquireStyles, observeTheme } from "../styles/styles.js";
import { CHEVRON_DOWN_PATHS, SLIDERS_ICON_PATHS, createNode, createSvgIcon, errorMessage,
  insertAfterNode, insertBeforeNode, prependChild, setTextIfChanged } from "./dom.js";
import { button, createEditorForm } from "./editor-form.js";
import { mountOverview } from "./overview.js";

const FALLBACK_DELAY_MS = 1500;
const UNKNOWN_TABLE = "无法确认官方模型表的列或模型 ID，已停用行内编辑。请打开模型能力总览。";
const activeDrawerIds = new WeakMap();
let nextDrawer = 0;

function takeDrawerId(doc) {
  let ids = activeDrawerIds.get(doc);
  if (!ids) {
    ids = new Set();
    activeDrawerIds.set(doc, ids);
  }
  let id = "ekdp-mc-drawer";
  while (ids.has(id) || doc.querySelector?.(`#${id}`)) id = `ekdp-mc-drawer-${++nextDrawer}`;
  ids.add(id);
  return { id, release: () => ids.delete(id) };
}

function mountFallback(ctx, container, onOpen, reason, store) {
  const doc = container.ownerDocument;
  const root = createNode(doc, "div", "ekdp-mc-root");
  root.setAttribute("data-ekdp-mc-fallback", "1");
  root.setAttribute(TABLE_MOUNT_ATTR, "1");
  const releaseStyles = acquireStyles(container);
  const releaseTheme = observeTheme(ctx, root);
  const inner = createNode(doc, "div", "ekdp-mc-quick-card");
  const copy = createNode(doc, "p", "ekdp-mc-quick-meta", reason);
  let overview;
  const open = button(doc, "ekdp-p-btn", "打开模型能力总览", "", () => {
    if (!store) {
      void onOpen();
      return;
    }
    if (overview) {
      overview();
      overview = null;
    } else overview = mountOverview(ctx, root, store);
    open.setAttribute("aria-expanded", String(Boolean(overview)));
    setTextIfChanged(open, overview ? "收起模型能力总览" : "打开模型能力总览");
  });
  if (store) open.setAttribute("aria-expanded", "false");
  open.setAttribute("data-ekdp-mc-fallback-open", "1");
  inner.append(copy, open);
  root.append(inner);
  container.append(root);
  return {
    get isOpen() { return Boolean(overview); },
    setReason: text => setTextIfChanged(copy, text),
    dispose() {
      overview?.();
      releaseTheme();
      releaseStyles();
      root.remove();
    },
  };
}

function indexRow(index, id, row, remove = false) {
  if (!id) return;
  if (remove) {
    const rows = index.get(id);
    rows?.delete(row);
    if (!rows?.size) index.delete(id);
  } else {
    if (!index.has(id)) index.set(id, new Set());
    index.get(id).add(row);
  }
}

export function mountProviderFormEntry(ctx, container, store, onOpen) {
  const doc = container.ownerDocument ?? document;
  const win = doc.defaultView ?? globalThis.window;
  const slashKeys = ctx.host?.features?.includes("models.slashKey") ?? false;
  const scope = container.closest(".pf")?.parentElement ?? container.parentElement ?? container;
  const sync = connectSync(win, store);
  let table;
  let opened;
  let fallback;
  let fallbackReason;
  let fallbackTimer;
  let scanTimer;
  let disposed = false;
  let scheme = ctx.ui?.theme?.()?.scheme === "dark" ? "dark" : "light";
  const officialCompositions = new WeakSet();

  function paint(node) {
    if (node) node.dataset.ekdpScheme = scheme;
  }
  const theme = ctx.ui?.onThemeChange?.(value => {
    scheme = value?.scheme === "dark" ? "dark" : "light";
    if (table) {
      for (const node of [table.toolbar, table.preview, table.headCol, ...[...table.rows.values()].map(row => row.tail)]) paint(node);
    }
    paint(opened?.node);
  });

  function close(force = false) {
    if (!opened) return true;
    if (!force && (opened.editor?.isSaving || opened.editor?.isComposing)) return false;
    if (!force && opened.editor?.isDirty) {
      opened.editor.promptUnsaved();
      return false;
    }
    const drawer = opened;
    opened = null;
    drawer.editor?.dispose();
    drawer.trigger.setAttribute("aria-expanded", "false");
    drawer.trigger.removeAttribute("aria-controls");
    drawer.node.remove();
    drawer.releaseId();
    if (!force && drawer.trigger.isConnected) drawer.trigger.focus?.();
    return true;
  }

  function mountDrawer(ts, trigger, row, batch) {
    const identity = takeDrawerId(doc);
    const node = createNode(doc, "div", "ekdp-mc-drawer");
    node.id = identity.id;
    node.setAttribute("role", "region");
    node.setAttribute("aria-label", batch ? "批量能力模板" : "能力与限制");
    node.setAttribute(TABLE_MOUNT_ATTR, "1");
    if (batch) node.setAttribute("data-ekdp-mc-batch", "1");
    for (const event of ["input", "change"]) node.addEventListener(event, e => e.stopPropagation?.());
    paint(node);
    trigger.setAttribute("aria-expanded", "true");
    trigger.setAttribute("aria-controls", identity.id);
    if (row) row.node.append(node);
    else insertAfterNode(ts.toolbar, node);
    opened = { node, trigger, row, batch, releaseId: identity.release };
    return opened;
  }

  function openInfo(ts, row, text) {
    const drawer = mountDrawer(ts, row.tail, row, false);
    drawer.node.append(createNode(doc, "p", "ekdp-mc-d-notice", text),
      button(doc, "ekdp-mc-d-quiet", "打开模型能力总览", "", () => void onOpen()),
      button(doc, "ekdp-mc-d-quiet", "收起", "close", () => close()));
  }

  function stillMounted(ts) {
    return !disposed && table === ts && ts.table.isConnected && ts.form.isConnected && ts.form.contains(ts.table);
  }

  function resolution(ts, ids = ts.byId.keys(), identity = providerIdentity(ts.form)) {
    return resolveTableProviderId(ts.form, [], ids, { index: store.snapshot, hostSupportsSlashKey: slashKeys, identity });
  }

  function recordFor(ts, row) {
    return resolveRowModelRecord({ providerId: ts.providerId, rowModelId: row.id, rowContextText: row.fields.context.value,
      hostSupportsSlashKey: slashKeys, sessionSavedModels: store.receipts, knownOutputs: store.knownOutputs,
      rowIds: ts.byId, aliases: ts.aliases, index: store.snapshot });
  }

  function liveTargets(ts, providerId, ids, writable = true) {
    if (!stillMounted(ts)) return null;
    const candidate = findHostTable(container, scope);
    if (candidate?.table !== ts.table) return null;
    const shape = inspectHostTable(ts.table);
    if (!shape || shape.head !== ts.head || shape.hasName !== ts.hasName || (writable && shape.nativeReadonly)) return null;
    const live = new Map();
    const byId = new Map();
    const aliases = new Map();
    for (const [node, fields] of shape.fields) {
      const id = String(fields.id.value ?? "").trim();
      if (id) {
        const item = { node, fields, id };
        live.set(id, item);
        indexRow(byId, id, item);
        indexRow(aliases, rowAlias(id), item);
      }
    }
    const probed = resolution(ts, byId.keys());
    if (probed.providerId !== providerId || (writable && probed.readonly)) return null;
    const records = new Map();
    for (const id of ids) {
      const item = live.get(id);
      if (!item || !item.node.isConnected) return null;
      const record = recordFor({ providerId, byId, aliases }, item);
      if (!record.saved) return null;
      records.set(id, { ...item, record });
    }
    return records;
  }

  async function write(ts, providerId, ids, edits, batch) {
    const targets = liveTargets(ts, providerId, ids);
    if (!targets) throw new Error(UNKNOWN_TABLE);
    const before = new Map([...targets].map(([id, row]) => [id, String(row.fields.context.value ?? "")]));
    const receipt = await store.save(providerId, ids.map(id => ({ model: `${providerId}/${id}`, edit: edits.get(id) })), batch);
    const after = liveTargets(ts, providerId, ids);
    if (after) {
      for (const [id, row] of after) {
        const patch = edits.get(id);
        if (!stillMounted(ts) || !row.node.isConnected || !ts.table.contains(row.node)) continue;
        const fields = inspectHostRow(row.node, ts.hasName);
        if (fields?.context !== row.fields.context || String(fields.id.value ?? "").trim() !== id) continue;
        if (!Object.hasOwn(patch, "max_context_size") || officialCompositions.has(row.fields.context)
          || String(row.fields.context.value ?? "") !== before.get(id)) continue;
        const actual = receipt.get(row.record.writeKey)?.maxContextSize || patch.max_context_size;
        setNativeInputValue(row.fields.context, actual);
      }
    }
    const refreshed = await sync.saved();
    return { receipt, refreshed, validRows: liveTargets(ts, providerId, ids) };
  }

  function openEditor(ts, trigger, row, ids, batch = false) {
    const previous = opened?.trigger;
    if (!close() || previous === trigger || !stillMounted(ts)) return;
    const providerId = ts.providerId;
    const latest = liveTargets(ts, providerId, ids, !ts.managed);
    if (!latest) {
      if (row) openInfo(ts, row, row.record?.reason || "请先保存模型并确认模型 ID。也可在模型能力总览中编辑已保存的模型。");
      return;
    }
    const first = latest.get(ids[0]);
    const model = batch ? normalizeModelItem({ id: `${providerId}/${ids[0]}` }) : first.record.model;
    const drawer = mountDrawer(ts, trigger, row, batch);
    const title = createNode(doc, "div", "ekdp-mc-d-head");
    title.append(createNode(doc, "span", "ekdp-mc-d-name", batch ? "批量能力模板" : "能力与限制"),
      createNode(doc, "span", "ekdp-mc-d-id", batch ? `${providerId} · ${ids.length} 个模型` : `${providerId} / ${ids[0]}`));
    drawer.node.append(title);
    if (batch) {
      drawer.node.append(createNode(doc, "p", "ekdp-mc-d-meta", "套用输入、工具和思考配置，保留各自的上下文及输出上限。"),
        createNode(doc, "p", "ekdp-mc-d-id", ids.join("、")));
    } else if (model.readonly) drawer.node.append(createNode(doc, "p", "ekdp-mc-d-notice", model.readonlyReason));
    else if (first.record.slashReadbackLimited) {
      const note = createNode(doc, "p", "ekdp-mc-d-notice ekdp-mc-d-notice--warn", first.record.hasSessionSnapshot
        ? "当前核心版本无法回显已存值。此处显示本次会话保存时的读回值。"
        : "当前核心版本无法回显已存值，保存后会直接写入生效。");
      note.setAttribute("data-ekdp-mc-slash-notice", "1");
      drawer.node.append(note);
    }
    drawer.ts = ts;
    drawer.providerId = providerId;
    drawer.ids = ids;
    drawer.keys = ids.map(id => `${providerId}/${id}`);
    drawer.editor = createEditorForm({ doc, core: ctx.core, store, model, keys: drawer.keys, batch,
      valid: () => opened === drawer && stillMounted(ts) && (!row || (row.node.isConnected && ts.rows.get(row.node) === row
        && String(row.fields.id.value ?? "").trim() === ids[0])) && Boolean(liveTargets(ts, providerId, ids, !ts.managed)),
      onClose: close,
      onSave: async edit => {
        const { receipt, refreshed, validRows } = await write(ts, providerId, ids, new Map(ids.map(id => [id, edit])), batch);
        if (!validRows || opened !== drawer) return {};
        if (batch) {
          ts.selecting = false;
          ts.selected.clear();
          const models = [...validRows.values()].slice(0, 3).map(item => {
            const actual = receipt.get(item.record.writeKey) ?? (refreshed ? item.record.model : null);
            return actual ? `${actual.name} ${describeReadback(actual)}` : "";
          }).filter(Boolean);
          feedback(ts, `已保存 ${ids.length} 个模型。${models.join(" ") || "当前无法读回核对，可刷新后查看。"}`, "ok");
          paintSelection(ts);
        }
        return { model: receipt.get(drawer.keys[0]) ?? (refreshed ? validRows.get(ids[0])?.record.model : null) };
      },
    });
    drawer.node.append(drawer.editor.node);
  }

  function feedback(ts, text, tone = "") {
    setTextIfChanged(ts.status, text);
    ts.status.dataset.tone = tone;
  }

  function paintSelection(ts) {
    for (const row of ts.rows.values()) paintCheckbox(ts, row);
    paintToolbar(ts);
  }

  function paintToolbar(ts) {
    if (ts.selecting) ts.table.setAttribute("data-ekdp-mc-selecting", "1");
    else ts.table.removeAttribute("data-ekdp-mc-selecting");
    ts.headSel.hidden = !ts.selecting;
    ts.selectAll.hidden = ts.batchEdit.hidden = !ts.selecting;
    const selected = ts.selected.size;
    const affected = ts.selecting ? ts.selected : ts.eligible;
    const busy = ts.selecting ? ts.busySelected : ts.busyEligible;
    ts.backfill.disabled = ts.previewCatalog.disabled = Boolean(ts.catalog) || !affected.size || Boolean(busy.size);
    ts.applyCatalog.disabled = Boolean(ts.catalog) || Boolean(busy.size);
    ts.batchEdit.disabled = !selected || Boolean(ts.catalog) || Boolean(ts.busySelected.size);
    ts.selectAll.disabled = !ts.eligible.size || Boolean(ts.catalog);
    ts.batchToggle.disabled = Boolean(ts.catalog);
    setTextIfChanged(ts.batchToggle, ts.selecting ? "退出批量配置" : "批量配置");
    setTextIfChanged(ts.selectionCount, ts.selecting ? `已选 ${selected} 个模型` : "");
  }

  function paintCheckbox(ts, row) {
    const busy = ts.eligible.has(row) && store.isBusy([row.record.writeKey]);
    if (busy) ts.busyEligible.add(row);
    else ts.busyEligible.delete(row);
    if (busy && ts.selected.has(row)) ts.busySelected.add(row);
    else ts.busySelected.delete(row);
    row.selection.hidden = !ts.selecting;
    row.select.disabled = !ts.eligible.has(row) || Boolean(ts.catalog);
    row.select.checked = ts.selected.has(row);
    if (ts.eligible.has(row)) row.selection.removeAttribute("data-empty");
    else row.selection.setAttribute("data-empty", "1");
  }

  function setCatalogPreview(ts, plan) {
    ts.plan = plan;
    ts.preview.hidden = !plan;
    ts.previewList.replaceChildren(...(plan?.changes ?? []).map(change => createNode(doc, "li", "", change)));
  }

  async function catalogBackfill(ts, previewOnly = false, plan = null) {
    if (!stillMounted(ts) || ts.catalog || !close()) return;
    const rows = ts.selecting ? ts.selected : ts.eligible;
    const ids = [...rows].map(row => row.id);
    const requested = new Set(ids);
    const providerId = ts.providerId;
    if (plan && (plan.generation !== store.snapshot.generation || plan.providerId !== providerId
      || plan.ids.length !== ids.length || plan.ids.some(id => !requested.has(id)))) {
      setCatalogPreview(ts, null);
      feedback(ts, "模型或所选范围已变化。请重新预览目录建议。", "error");
      return;
    }
    if (!liveTargets(ts, providerId, ids) || !ids.length) return;
    const release = store.lock(ids.map(id => `${providerId}/${id}`));
    if (!release) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);
    ts.catalog = controller;
    if (!plan) setCatalogPreview(ts, null);
    paintSelection(ts);
    ts.backfill.setAttribute("aria-busy", "true");
    if (!plan) feedback(ts, "正在读取 models.dev 公共模型目录…");
    try {
      let edits = plan?.edits;
      if (!edits) {
        const suggestions = await loadCatalogSuggestions(ctx.core, providerId, ids.map(id => `${providerId}/${id}`), controller.signal);
        const current = liveTargets(ts, providerId, ids);
        if (!current || controller.signal.aborted) return;
        edits = new Map();
        for (const [id, { record }] of current) {
          const suggestion = Object.hasOwn(suggestions, id) ? suggestions[id] : suggestions[record.writeKey];
          const edit = buildCatalogBackfillEdit(record.model, suggestion);
          if (Object.keys(edit).length) edits.set(id, edit);
        }
        const changes = [...edits].map(([id, edit]) => `${id}：${describeChanges(current.get(id).record.model, edit).join("、")}`);
        if (previewOnly && edits.size) {
          setCatalogPreview(ts, { ids, providerId, edits, changes, generation: store.snapshot.generation });
          feedback(ts, `可预览 ${edits.size} 个模型的目录建议。`);
          return;
        }
      }
      if (!edits.size) {
        feedback(ts, "models.dev 公共模型目录没有可套用的新建议。", "ok");
        return;
      }
      feedback(ts, `来源：models.dev 公共模型目录。正在套用 ${edits.size} 个模型的建议。`);
      const result = await write(ts, providerId, [...edits.keys()], edits, true);
      if (!result.validRows) return;
      const summaries = [...result.validRows].slice(0, 3).map(([id, { record }]) => {
        const saved = result.receipt.get(record.writeKey) ?? (result.refreshed ? record.model : null);
        return saved ? `${id} ${describeReadback(saved)}` : "";
      }).filter(Boolean);
      ts.selecting = false;
      ts.selected.clear();
      setCatalogPreview(ts, null);
      feedback(ts, `已按 models.dev 目录补全 ${edits.size} 个模型。${summaries.join(" ") || "当前无法读回核对，可刷新后查看。"}`, "ok");
    } catch (error) {
      if (stillMounted(ts)) feedback(ts, `按目录补全失败。保留现有选择，可重试。${errorMessage(error)}`, "error");
    } finally {
      clearTimeout(timeout);
      ts.catalog = null;
      release();
      if (stillMounted(ts)) {
        ts.backfill.removeAttribute("aria-busy");
        paintSelection(ts);
      }
    }
  }

  function createToolbar(ts) {
    ts.status = createNode(doc, "span", "ekdp-mc-tb-status");
    ts.status.setAttribute("role", "status");
    ts.selectionCount = createNode(doc, "span", "ekdp-mc-d-meta");
    ts.previewCatalog = button(doc, "ekdp-mc-tb-btn", "预览目录建议", "preview-backfill", () => void catalogBackfill(ts, true));
    ts.backfill = button(doc, "ekdp-mc-tb-btn", "直接按目录补全", "backfill", () => void catalogBackfill(ts));
    ts.batchToggle = button(doc, "ekdp-mc-tb-btn", "批量配置", "batch-toggle", () => {
      if (opened?.batch && !close()) return;
      setCatalogPreview(ts, null);
      ts.selecting = !ts.selecting;
      if (!ts.selecting) ts.selected.clear();
      paintSelection(ts);
    });
    ts.selectAll = button(doc, "ekdp-mc-tb-btn", "全选已保存", "select-all", () => {
      setCatalogPreview(ts, null);
      ts.selected = new Set(ts.eligible);
      paintSelection(ts);
    });
    ts.batchEdit = button(doc, "ekdp-mc-d-primary", "编辑能力模板", "batch-edit", () => {
      if (!ts.selecting || !ts.selected.size) return;
      const ids = [...ts.selected].map(row => row.id);
      openEditor(ts, ts.batchEdit, null, ids, true);
    });
    ts.batchEdit.setAttribute("aria-expanded", "false");
    const toolbar = createNode(doc, "div", "ekdp-mc-table-toolbar");
    toolbar.setAttribute(TABLE_MOUNT_ATTR, "1");
    toolbar.setAttribute("role", "group");
    toolbar.setAttribute("aria-label", "模型能力与批量配置");
    paint(toolbar);
    toolbar.append(ts.status, ts.selectionCount, ts.previewCatalog, ts.backfill, ts.batchToggle, ts.selectAll, ts.batchEdit);
    insertBeforeNode(ts.table, toolbar);
    ts.toolbar = toolbar;
    ts.preview = createNode(doc, "section", "ekdp-mc-drawer ekdp-mc-catalog-preview");
    ts.preview.setAttribute(TABLE_MOUNT_ATTR, "1");
    ts.preview.hidden = true;
    paint(ts.preview);
    ts.previewList = createNode(doc, "ul", "ekdp-mc-catalog-changes");
    const buttons = createNode(doc, "div", "ekdp-mc-d-actions");
    ts.applyCatalog = button(doc, "ekdp-mc-d-primary", "应用目录建议", "apply-backfill", () => {
      if (ts.plan) void catalogBackfill(ts, false, ts.plan);
    });
    buttons.append(ts.applyCatalog, button(doc, "ekdp-mc-d-quiet", "关闭预览", "", () => setCatalogPreview(ts, null)));
    ts.preview.append(createNode(doc, "p", "ekdp-mc-d-meta", "来源：models.dev 公共模型目录"), ts.previewList, buttons);
    ts.toolbar.append(ts.preview);
  }

  function createTail(ts, row, passive) {
    const node = row.node;
    const tail = passive ? createNode(doc, "span", "ekdp-mc-row-readonly") : button(doc, "ekdp-mc-row-btn", undefined, "", (event) => {
      event.stopPropagation?.();
      const current = ts.rows.get(node);
      if (!current || !stillMounted(ts)) return;
      openEditor(ts, tail, current, [current.id]);
    });
    tail.setAttribute(TABLE_MOUNT_ATTR, "1");
    const label = passive ? tail : createNode(doc, "span", "ekdp-mc-row-btn-label");
    let dot;
    if (passive) tail.setAttribute("data-ekdp-mc-readonly", "1");
    else {
      tail.setAttribute("data-ekdp-mc-trigger", "1");
      tail.setAttribute("aria-expanded", "false");
      const caret = createNode(doc, "span", "ekdp-mc-row-caret");
      caret.append(createSvgIcon(doc, CHEVRON_DOWN_PATHS));
      dot = createNode(doc, "span", "ekdp-mc-row-dot");
      dot.setAttribute("aria-hidden", "true");
      tail.append(createSvgIcon(doc, SLIDERS_ICON_PATHS), label, dot, caret);
    }
    paint(tail);
    insertAfterNode(row.fields.action, tail);
    Object.assign(row, { tail, label, dot, passive });
  }

  function projectRow(ts, row) {
    const passive = ts.readonly && !ts.managed;
    if (!row.tail || row.passive !== passive) {
      if (opened?.row === row) close(true);
      row.tail?.remove();
      createTail(ts, row, passive);
    }
    row.record = recordFor(ts, row);
    if (row.record.saved && !ts.readonly) ts.eligible.add(row);
    else {
      ts.eligible.delete(row);
      ts.selected.delete(row);
    }
    if (passive) {
      setTextIfChanged(row.label, ts.statusCode === "ambiguous" ? "只读（未唯一匹配）" : "保存后配置");
      row.tail.setAttribute("data-ekdp-mc-readonly-status", ts.statusCode);
      row.tail.title = ts.reason;
    } else {
      const summary = row.record.reason || (row.record.slashReadbackLimited ? "含 / 模型（可写入）" : summarizeModelCapabilities(row.record.model, ts.managed));
      setTextIfChanged(row.label, ts.managed ? "只读" : "能力与限制");
      row.tail.setAttribute("data-ekdp-mc-summary", summary);
      row.tail.setAttribute("aria-label", `${row.id || "新模型"}的能力与限制，${summary}`);
      row.tail.title = summary;
      row.dot.hidden = ts.managed || !hasCustomModelConfig(row.record.model);
    }
    row.select.setAttribute("aria-label", `选择模型 ${row.id}`);
    paintCheckbox(ts, row);
  }

  function handleRowInput(ts, row, identityMayChange) {
    if (!stillMounted(ts)) return;
    if (!identityMayChange) {
      projectRow(ts, row);
      return;
    }
    const id = String(row.fields.id.value ?? "").trim();
    if (id === row.id) return;
    const priorAlias = rowAlias(row.id);
    const nextAlias = rowAlias(id);
    if (opened?.row === row || opened?.ids?.includes(row.id)) close(true);
    indexRow(ts.byId, row.id, row, true);
    indexRow(ts.aliases, priorAlias, row, true);
    row.id = id;
    ts.selected.delete(row);
    indexRow(ts.byId, id, row);
    indexRow(ts.aliases, nextAlias, row);
    const affected = new Set([row, ...(ts.aliases.get(priorAlias) ?? []), ...(ts.aliases.get(nextAlias) ?? [])]);
    for (const item of affected) projectRow(ts, item);
    paintToolbar(ts);
  }

  function addRow(ts, node, fields) {
    const selection = createNode(doc, "label", "ekdp-mc-sel");
    const select = createNode(doc, "input", "ekdp-mc-sel-input");
    select.type = "checkbox";
    selection.setAttribute(TABLE_MOUNT_ATTR, "1");
    selection.append(select);
    prependChild(node, selection);
    node.setAttribute("data-ekdp-mc-row", "1");
    const id = String(fields.id.value ?? "").trim();
    const row = { node, id, fields, selection, select };
    const idInput = (event) => { if (!event.isComposing) handleRowInput(ts, row, true); };
    const contextInput = (event) => { if (!event.isComposing) handleRowInput(ts, row, false); };
    select.addEventListener("input", event => event.stopPropagation?.());
    select.addEventListener("change", event => {
      event.stopPropagation?.();
      setCatalogPreview(ts, null);
      if (select.checked && ts.eligible.has(row)) ts.selected.add(row);
      else ts.selected.delete(row);
      paintCheckbox(ts, row);
      paintToolbar(ts);
    });
    fields.id.addEventListener("input", idInput);
    fields.id.addEventListener("compositionend", idInput);
    fields.id.addEventListener("change", projectAfterIdentityChange);
    const startComposition = () => officialCompositions.add(fields.context);
    const endComposition = event => {
      officialCompositions.delete(fields.context);
      contextInput(event);
    };
    fields.context.addEventListener("input", contextInput);
    fields.context.addEventListener("compositionstart", startComposition);
    fields.context.addEventListener("compositionend", endComposition);
    function projectAfterIdentityChange(event) {
      idInput(event);
      if (stillMounted(ts)) projectTable(ts);
    }
    row.dispose = () => {
      fields.id.removeEventListener("input", idInput);
      fields.id.removeEventListener("compositionend", idInput);
      fields.id.removeEventListener("change", projectAfterIdentityChange);
      fields.context.removeEventListener("input", contextInput);
      fields.context.removeEventListener("compositionstart", startComposition);
      fields.context.removeEventListener("compositionend", endComposition);
      row.selection.remove();
      row.tail?.remove();
      node.removeAttribute("data-ekdp-mc-row");
    };
    ts.rows.set(node, row);
    indexRow(ts.byId, id, row);
    indexRow(ts.aliases, rowAlias(id), row);
  }

  function reindex(ts, shape) {
    for (const [node, row] of ts.rows) {
      const current = shape.fields.get(node);
      if (current?.id === row.fields.id && current?.context === row.fields.context && current?.action === row.fields.action) continue;
      if (opened?.row === row) close(true);
      indexRow(ts.byId, row.id, row, true);
      indexRow(ts.aliases, rowAlias(row.id), row, true);
      ts.eligible.delete(row);
      ts.selected.delete(row);
      ts.busyEligible.delete(row);
      ts.busySelected.delete(row);
      row.dispose();
      ts.rows.delete(node);
    }
    for (const [node, fields] of shape.fields) {
      const row = ts.rows.get(node);
      if (!row) addRow(ts, node, fields);
      else handleRowInput(ts, row, true);
    }
  }

  function projectTable(ts) {
    if (!stillMounted(ts)) return;
    const next = resolution(ts);
    if (ts.nativeReadonly && !next.managed) {
      Object.assign(next, { readonly: true, status: "ambiguous", reason: UNKNOWN_TABLE });
    }
    if (ts.providerId !== next.providerId) {
      close(true);
      ts.selecting = false;
      ts.selected.clear();
    }
    Object.assign(ts, { providerId: next.providerId, managed: next.managed, readonly: next.readonly,
      statusCode: next.status, reason: next.reason });
    ts.toolbar.hidden = next.readonly;
    for (const row of ts.rows.values()) projectRow(ts, row);
    paintToolbar(ts);
    if (opened?.editor && opened.ts === ts && !opened.batch && opened.row?.record?.saved) {
      opened.editor.rebase(opened.row.record.model);
    }
    if (next.status === "ambiguous" || (next.status === "unmatched" && store.snapshot.loaded)) showFallback(next.reason);
    else clearFallback();
  }

  function clearFallback(force = false) {
    if (fallbackTimer) clearTimeout(fallbackTimer);
    fallbackTimer = null;
    if (fallback?.isOpen && !force) return;
    fallback?.dispose();
    fallback = null;
    fallbackReason = null;
  }

  function showFallback(reason) {
    if (disposed || fallbackReason === reason) return;
    if (fallback?.isOpen) {
      fallback.setReason(reason);
      fallbackReason = reason;
      return;
    }
    clearFallback();
    fallbackReason = reason;
    fallback = mountFallback(ctx, container, onOpen, reason, table || reason === UNKNOWN_TABLE ? store : null);
  }

  function detach() {
    if (!table) return;
    const ts = table;
    table = null;
    close(true);
    ts.catalog?.abort();
    ts.nameInput?.removeEventListener("change", ts.nameChange);
    for (const name of ["data-ekdp-mc-table", "data-ekdp-mc-selecting", "data-ekdp-mc-cols"]) ts.table.removeAttribute(name);
    ts.toolbar.remove();
    ts.preview.remove();
    ts.headSel.remove();
    ts.headCol.remove();
    for (const row of ts.rows.values()) row.dispose();
    ts.releaseStyles();
    if (!disposed) observeTable();
  }

  function rescan() {
    if (disposed) return;
    const target = findHostTable(container, scope);
    if (!target) {
      detach();
      if (!fallbackTimer && !fallback) fallbackTimer = setTimeout(() => {
        fallbackTimer = null;
        if (findHostTable(container, scope)) rescan();
        else showFallback("未检测到可用的官方模型表。可在模型能力总览中编辑已保存的模型。");
      }, FALLBACK_DELAY_MS);
      return;
    }
    const shape = inspectHostTable(target.table);
    if (!shape) {
      detach();
      showFallback(UNKNOWN_TABLE);
      return;
    }
    if (table?.table !== target.table || table.head !== shape.head || table.hasName !== shape.hasName || table.nativeReadonly !== shape.nativeReadonly) {
      detach();
      table = { ...target, head: shape.head, hasName: shape.hasName, nativeReadonly: shape.nativeReadonly, rows: new Map(), byId: new Map(), aliases: new Map(),
        eligible: new Set(), selected: new Set(), busyEligible: new Set(), busySelected: new Set(), providerId: "", selecting: false, releaseStyles: acquireStyles(target.table, "table") };
      table.table.setAttribute("data-ekdp-mc-table", "1");
      if (!table.hasName) table.table.setAttribute("data-ekdp-mc-cols", "3");
      table.headSel = createNode(doc, "span", "ekdp-mc-head-sel");
      table.headSel.setAttribute("aria-hidden", "true");
      table.headSel.setAttribute(TABLE_MOUNT_ATTR, "1");
      prependChild(table.head, table.headSel);
      table.headCol = createNode(doc, "span", "ekdp-mc-head-col", "能力与限制");
      table.headCol.setAttribute(TABLE_MOUNT_ATTR, "1");
      table.headCol.setAttribute("data-ekdp-mc-head", "1");
      paint(table.headCol);
      table.head.append(table.headCol);
      createToolbar(table);
      table.nameChange = () => { if (table) projectTable(table); };
      observeTable(table);
    }
    const { input: name } = providerIdentity(table.form);
    if (name !== table.nameInput) {
      table.nameInput?.removeEventListener("change", table.nameChange);
      table.nameInput = name;
      name?.addEventListener("change", table.nameChange);
    }
    reindex(table, shape);
    projectTable(table);
  }

  function own(node) {
    return node?.nodeType === 1 && node.closest(TABLE_MOUNT_SELECTOR);
  }
  const Observer = win?.MutationObserver ?? globalThis.MutationObserver;
  const observer = Observer && new Observer(records => {
    if (disposed) return;
    if (records.length && !records.some(record => {
      if (own(record.target)) return false;
      const changes = [...(record.addedNodes ?? []), ...(record.removedNodes ?? [])];
      return !changes.length || !changes.every(own);
    })) return;
    if (!scanTimer) scanTimer = setTimeout(() => {
      scanTimer = null;
      rescan();
    }, 0);
  });
  function observeTable(ts) {
    if (!observer) return;
    observer.disconnect();
    observer.observe(scope, { childList: true, subtree: true });
    if (!ts) return;
    const attrs = { attributes: true, attributeFilter: ["style", "hidden", "aria-hidden", "class"] };
    observer.observe(ts.form, attrs);
    observer.observe(ts.table, attrs);
    observer.observe(ts.head, { childList: true, subtree: true, characterData: true });
  }
  observeTable();
  const unsubscribe = store.subscribe(change => {
    if (!table || !stillMounted(table)) return;
    if (change.type === "snapshot") projectTable(table);
    else {
      if (opened?.keys?.some(key => change.keys.includes(key))) opened.editor?.render();
      const prefix = `${table.providerId}/`;
      for (const key of change.keys) {
        if (!key.startsWith(prefix)) continue;
        for (const row of table.byId.get(key.slice(prefix.length)) ?? []) paintCheckbox(table, row);
      }
      paintToolbar(table);
    }
  });
  const keydown = event => {
    if (!opened || event.key !== "Escape" || event.isComposing) return;
    event.preventDefault?.();
    event.stopImmediatePropagation?.();
    close();
  };
  scope.addEventListener?.("keydown", keydown);
  rescan();
  if (!store.snapshot.loaded) void store.refresh();

  return () => {
    if (disposed) return;
    disposed = true;
    observer?.disconnect();
    if (scanTimer) clearTimeout(scanTimer);
    clearFallback(true);
    detach();
    unsubscribe();
    sync.release();
    theme?.dispose?.();
    scope.removeEventListener?.("keydown", keydown);
  };
}

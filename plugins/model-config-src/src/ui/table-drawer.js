import { normalizeModelItem, summarizeModelCapabilities, hasCustomModelConfig } from "../model/models.js";
import { describeChanges, describeReadback } from "../model/draft.js";
import { parseTokenSize } from "../model/token-size.js";
import {
  findAddModelButton, findHostTable, inspectHostRow, inspectHostTable, providerIdentity,
  readFormConnectionInfo, resolveRowModelRecord, resolveTableProviderId,
  rowAlias, setNativeInputValue, TABLE_MOUNT_ATTR, TABLE_MOUNT_SELECTOR,
} from "../services/host-table.js";
import {
  clearPendingScope, deletePendingModel, getPendingModel, pendingScopeFor, renamePendingModel, setPendingModel,
} from "../services/pending-drafts.js";
import {
  buildCatalogBackfillEdit, discoverUpstreamModels, formatCatalogFreshness,
  formatSuggestionSummary, loadCatalogSuggestions, loadModelPreviewCandidates,
  refreshPublicCatalog, suggestionToPendingEdit,
} from "../services/suggestions.js";
import { connectSync } from "../state/sync.js";
import { acquireStyles, observeTheme } from "../styles/styles.js";
import {
  CHEVRON_DOWN_PATHS, SLIDERS_ICON_PATHS, createNode, createSvgIcon, errorMessage,
  insertAfterNode, insertBeforeNode, prependChild, setTextIfChanged,
} from "./dom.js";
import { button, createEditorForm } from "./editor-form.js";
import { mountOverview } from "./overview.js";

const FALLBACK_DELAY_MS = 1500;
const INLINE_SUGGEST_DEBOUNCE_MS = 350;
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

function createSourceBadge(doc, matchLevel, sourceLabel) {
  const badge = createNode(doc, "span", "ekdp-mc-source-badge", sourceLabel || "目录匹配");
  if (matchLevel) badge.dataset.level = matchLevel;
  return badge;
}

function normalizeRevisionValue(rev) {
  return typeof rev === "string" && rev.trim().length > 0 ? rev.trim() : undefined;
}

function normalizeRevision(model) {
  return normalizeRevisionValue(model?.revision);
}

function readOriginalModelId(model) {
  const id = typeof model?.modelId === "string" ? model.modelId.trim() : "";
  return id || undefined;
}

function hasPendingMetadataPair(obj) {
  return Boolean(
    obj
    && normalizeRevisionValue(obj.expectedRevision) !== undefined
    && typeof obj.originalModelId === "string"
    && obj.originalModelId.trim().length > 0,
  );
}

function hasPendingEditFields(pending) {
  if (!pending || typeof pending !== "object") return false;
  return Object.keys(pending).some(key => key !== "expectedRevision" && key !== "originalModelId");
}

function sanitizeModelEdit(rawEdit, model = null, { preserveExistingOffEffort = false } = {}) {
  if (!rawEdit || typeof rawEdit !== "object") return {};
  const edit = { ...rawEdit };
  delete edit.default_effort;
  delete edit.defaultEffort;
  if (Object.hasOwn(edit, "offEffort")) {
    if (!Object.hasOwn(edit, "off_effort")) edit.off_effort = edit.offEffort;
    delete edit.offEffort;
  }
  if (Object.hasOwn(edit, "off_effort")) {
    const val = edit.off_effort;
    const trimmed = typeof val === "string" ? val.trim() : "";
    const hasExistingOff = typeof model?.offEffort === "string" && model.offEffort.trim().length > 0;
    if (!trimmed || (preserveExistingOffEffort && hasExistingOff)) delete edit.off_effort;
    else edit.off_effort = trimmed;
  }
  return edit;
}

function formatEditChanges(model, edit) {
  const known = {};
  for (const key of ["capabilities", "thinking", "support_efforts", "max_context_size", "max_output_size"]) {
    if (Object.hasOwn(edit, key)) known[key] = edit[key];
  }
  const lines = Object.keys(known).length ? describeChanges(model, known) : [];
  if (Object.hasOwn(edit, "off_effort")) {
    lines.push(model
      ? `关闭思考档位 ${model.offEffort || "未设置"} → ${edit.off_effort}`
      : `关闭思考档位 ${edit.off_effort}`);
  }
  return lines;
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
      for (const node of [
        table.toolbar, table.preview, table.discoverDrawer, table.headCol,
        ...[...table.rows.values()].flatMap(row => [row.tail, row.suggestBar]),
      ]) paint(node);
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

  function isNewForm(ts) {
    return ts.statusCode === "new-form";
  }

  function canUseSmartTools(ts) {
    return !ts.managed && (!ts.readonly || isNewForm(ts));
  }

  function isFocused(node) {
    if (!node) return false;
    const active = node.getRootNode?.()?.activeElement ?? doc.activeElement;
    return active === node;
  }

  function hasAliasConflict(ts, row) {
    if (!row?.id) return false;
    if ((ts.byId.get(row.id)?.size ?? 0) > 1) return true;
    const alias = rowAlias(row.id);
    return Boolean(alias && (ts.aliases.get(alias)?.size ?? 0) > 1);
  }

  function applyPendingContext(fields, edit) {
    const contextSize = edit?.max_context_size;
    if (!Number.isSafeInteger(contextSize) || contextSize <= 0 || !fields?.context) {
      return { applied: false, skipped: false };
    }
    if (officialCompositions.has(fields.context) || isFocused(fields.context)) {
      return { applied: false, skipped: true };
    }
    setNativeInputValue(fields.context, contextSize);
    return { applied: true, skipped: false };
  }

  function stagePendingModel(
    scopeKey,
    modelId,
    rawEdit,
    { row = null, fields = row?.fields ?? null, model = null, saved = false, expectedRevision, originalModelId, preserveExistingOffEffort = false } = {},
  ) {
    const cleanId = String(modelId ?? "").trim();
    if (!cleanId) return { staged: false, pending: null, contextApplied: false, contextSkipped: false };
    const existingRaw = getPendingModel(scopeKey, cleanId);
    const existing = existingRaw && typeof existingRaw === "object" ? { ...existingRaw } : {};
    const existingPair = hasPendingMetadataPair(existing)
      ? { expectedRevision: normalizeRevisionValue(existing.expectedRevision), originalModelId: existing.originalModelId.trim() }
      : null;

    const cleanExisting = sanitizeModelEdit(existing, model, { preserveExistingOffEffort: false });
    delete cleanExisting.max_context_size;
    delete cleanExisting.maxContextSize;
    delete cleanExisting.expectedRevision;
    delete cleanExisting.originalModelId;

    const cleanIncoming = sanitizeModelEdit(rawEdit, model, { preserveExistingOffEffort });
    if (preserveExistingOffEffort && typeof cleanExisting.off_effort === "string" && cleanExisting.off_effort.trim()) {
      delete cleanIncoming.off_effort;
    }
    const contextResult = applyPendingContext(fields, cleanIncoming);
    delete cleanIncoming.max_context_size;
    delete cleanIncoming.maxContextSize;
    delete cleanIncoming.expectedRevision;
    delete cleanIncoming.originalModelId;

    const merged = { ...cleanExisting, ...cleanIncoming };
    if (!hasPendingEditFields(merged)) {
      if (existingRaw && !hasPendingEditFields(cleanExisting)) {
        deletePendingModel(scopeKey, cleanId);
      }
      return {
        staged: false,
        pending: null,
        contextApplied: contextResult.applied,
        contextSkipped: contextResult.skipped,
      };
    }

    if (existingPair) {
      merged.expectedRevision = existingPair.expectedRevision;
      merged.originalModelId = existingPair.originalModelId;
    } else if (saved) {
      const rev = expectedRevision !== undefined ? normalizeRevisionValue(expectedRevision) : normalizeRevision(model);
      const origId = typeof originalModelId === "string" && originalModelId.trim()
        ? originalModelId.trim()
        : readOriginalModelId(model);
      if (rev !== undefined && origId) {
        merged.expectedRevision = rev;
        merged.originalModelId = origId;
      }
    }

    setPendingModel(scopeKey, cleanId, merged);
    return {
      staged: true,
      pending: merged,
      contextApplied: contextResult.applied,
      contextSkipped: contextResult.skipped,
    };
  }

  function resolution(ts, ids = ts.byId.keys(), identity = providerIdentity(ts.form)) {
    return resolveTableProviderId(ts.form, [], ids, { index: store.snapshot, hostSupportsSlashKey: slashKeys, identity });
  }

  function recordFor(ts, row) {
    return resolveRowModelRecord({
      providerId: ts.providerId, rowModelId: row.id, rowContextText: row.fields.context.value,
      hostSupportsSlashKey: slashKeys, sessionSavedModels: store.receipts, knownOutputs: store.knownOutputs,
      rowIds: ts.byId, aliases: ts.aliases, index: store.snapshot,
    });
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
      if (!id) return null;
      const item = live.get(id);
      if (!item || !item.node.isConnected) return null;
      if (byId.get(id)?.size !== 1) return null;
      const alias = rowAlias(id);
      if (alias && (aliases.get(alias)?.size ?? 0) > 1) return null;
      const record = recordFor({ providerId, byId, aliases }, item);
      if (!record.saved || (writable && record.model?.readonly)) return null;
      records.set(id, { ...item, record });
    }
    return records;
  }

  async function write(ts, providerId, ids, edits, batch, expectedRevisions) {
    if (ts.nativeGrid) throw new Error("原生表单模式仅支持暂存，请点击官方表单「保存」提交。");
    if (!ids.length) throw new Error(UNKNOWN_TABLE);
    const targets = liveTargets(ts, providerId, ids, true);
    if (!targets) throw new Error(UNKNOWN_TABLE);
    const entries = [];
    const sanitizedEdits = new Map();
    for (const id of ids) {
      const target = targets.get(id);
      const edit = sanitizeModelEdit(edits.get(id), target.record.model);
      if (!Object.keys(edit).length) continue;
      sanitizedEdits.set(id, edit);
      const entry = { model: `${providerId}/${id}`, edit };
      const expectedRevision = expectedRevisions instanceof Map && expectedRevisions.has(id)
        ? expectedRevisions.get(id)
        : normalizeRevision(target.record.model);
      if (expectedRevision !== undefined) entry.expectedRevision = expectedRevision;
      entries.push(entry);
    }
    if (!entries.length) {
      return { receipt: new Map(), refreshed: false, validRows: targets };
    }
    const writeIds = [...sanitizedEdits.keys()];
    const before = new Map(writeIds.map(id => [id, {
      node: targets.get(id).node,
      context: String(targets.get(id).fields.context.value ?? ""),
    }]));
    const receipt = await store.save(providerId, entries, batch);
    const after = liveTargets(ts, providerId, writeIds, true);
    if (after) {
      for (const [id, row] of after) {
        const prev = before.get(id);
        const patch = sanitizedEdits.get(id);
        if (!prev || !stillMounted(ts) || !row.node.isConnected || !ts.table.contains(row.node)) continue;
        const fields = inspectHostRow(row.node, ts.hasName);
        if (fields?.context !== row.fields.context || String(fields.id.value ?? "").trim() !== id) continue;
        if (!Object.hasOwn(patch, "max_context_size") || officialCompositions.has(row.fields.context)
          || isFocused(row.fields.context) || String(row.fields.context.value ?? "") !== prev.context) continue;
        const actual = receipt.get(row.record.writeKey)?.maxContextSize || patch.max_context_size;
        setNativeInputValue(row.fields.context, actual);
      }
    }
    const refreshed = await sync.saved();
    return { receipt, refreshed, validRows: liveTargets(ts, providerId, writeIds, true) };
  }

  function openEditor(ts, trigger, row, ids, batch = false) {
    const previous = opened?.trigger;
    if (!close() || previous === trigger || !stillMounted(ts)) return;
    const providerId = ts.providerId;
    const allowReadonlyInspect = !batch && (ts.managed || (!ts.readonly && Boolean(row?.record?.model?.readonly)));
    let latest = liveTargets(ts, providerId, ids, !allowReadonlyInspect);
    if (latest && allowReadonlyInspect && !ts.managed && !latest.get(ids[0])?.record.model?.readonly) {
      latest = liveTargets(ts, providerId, ids, true);
    }
    if (!latest) {
      if (row) {
        const pending = getPendingModel(pendingScopeFor(ts.providerId), row.id);
        const hint = row.record?.model?.readonly
          ? (row.record.model.readonlyReason || "该模型为只读，无法直接写入配置。")
          : pending
            ? "已为该未保存模型准备好推荐能力，点击官方表单「保存」即可写入生效。"
            : (row.record?.reason || "请先保存模型并确认模型 ID。也可在模型能力总览中编辑已保存的模型。");
        openInfo(ts, row, hint);
      }
      return;
    }
    const first = latest.get(ids[0]);
    const model = batch ? normalizeModelItem({ id: `${providerId}/${ids[0]}` }) : first.record.model;
    const expectedRevisions = new Map(ids.map(id => [id, normalizeRevision(latest.get(id)?.record.model)]));
    const readonlyInspect = !batch && Boolean(ts.managed || model.readonly);
    const drawer = mountDrawer(ts, trigger, row, batch);
    const title = createNode(doc, "div", "ekdp-mc-d-head");
    title.append(createNode(doc, "span", "ekdp-mc-d-name", batch ? "批量能力模板" : "能力与限制"),
      createNode(doc, "span", "ekdp-mc-d-id", batch ? `${providerId} · ${ids.length} 个模型` : `${providerId} / ${ids[0]}`));
    drawer.node.append(title);
    if (batch) {
      drawer.node.append(createNode(doc, "p", "ekdp-mc-d-meta", "套用输入、工具和思考配置，保留各自的上下文及输出上限。"),
        createNode(doc, "p", "ekdp-mc-d-id", ids.join("、")));
    } else if (model.readonly) drawer.node.append(createNode(doc, "p", "ekdp-mc-d-notice", model.readonlyReason || "该模型为只读，无法直接写入配置。"));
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
    drawer.expectedRevisions = expectedRevisions;
    drawer.readonlyInspect = readonlyInspect;
    if (ts.nativeGrid && !model.readonly) {
      drawer.node.append(createNode(doc, "p", "ekdp-mc-d-meta", "变更将先暂存，点击官方表单「保存」后统一生效。"));
    }
    drawer.editor = createEditorForm({
      doc, core: ctx.core, store, model, keys: drawer.keys, batch, stageOnly: ts.nativeGrid,
      valid: () => opened === drawer && stillMounted(ts) && (!row || (row.node.isConnected && ts.rows.get(row.node) === row
        && String(row.fields.id.value ?? "").trim() === ids[0])) && Boolean(liveTargets(ts, providerId, ids, !drawer.readonlyInspect)),
      onClose: close,
      onSave: async (edit, ...revisionArgs) => {
        const hasRevisionArg = revisionArgs.length > 0;
        const revisionOrMap = revisionArgs[0];
        const nextExpectedRevisions = batch
          ? (revisionOrMap instanceof Map
            ? new Map(ids.map(id => [id, normalizeRevisionValue(revisionOrMap.get(`${providerId}/${id}`))]))
            : (hasRevisionArg ? new Map(ids.map(id => [id, undefined])) : drawer.expectedRevisions))
          : new Map([[ids[0], hasRevisionArg ? normalizeRevisionValue(revisionOrMap) : drawer.expectedRevisions.get(ids[0])]]);
        if (ts.nativeGrid) {
          const targets = liveTargets(ts, providerId, ids, true);
          if (!targets || opened !== drawer) throw new Error(UNKNOWN_TABLE);
          const scopeKey = pendingScopeFor(isNewForm(ts) ? "" : providerId);
          if (batch) {
            let stagedCount = 0;
            for (const id of ids) {
              const target = targets.get(id);
              const result = stagePendingModel(scopeKey, id, edit, {
                row: target,
                model: target.record.model,
                saved: target.record.saved,
                expectedRevision: nextExpectedRevisions.get(id),
                originalModelId: readOriginalModelId(target.record.model),
              });
              if (result.staged || result.contextApplied) stagedCount++;
            }
            ts.selecting = false;
            ts.selected.clear();
            feedback(ts, `已暂存 ${stagedCount} 个模型的修改，点击官方表单「保存」后生效。`, "ok");
            paintSelection(ts);
            return {};
          }
          const target = targets.get(ids[0]);
          const result = stagePendingModel(scopeKey, ids[0], edit, {
            row: target,
            model: target.record.model,
            saved: target.record.saved,
            expectedRevision: nextExpectedRevisions.get(ids[0]),
            originalModelId: readOriginalModelId(target.record.model),
          });
          if (!result.staged && result.contextSkipped) {
            throw new Error("上下文输入框正在编辑或组合中，请完成后再暂存。");
          }
          if (result.contextSkipped) {
            feedback(ts, "已暂存能力修改，上下文输入框正在编辑未覆盖。请确认后点击官方表单「保存」生效。", "ok");
          } else if (result.staged) {
            feedback(ts, `已暂存 ${ids[0]} 的修改，点击官方表单「保存」后生效。`, "ok");
          } else if (result.contextApplied) {
            feedback(ts, `已更新 ${ids[0]} 的上下文上限，点击官方表单「保存」后生效。`, "ok");
          } else {
            feedback(ts, "没有可暂存的新变更。", "ok");
          }
          projectRow(ts, row);
          close(true);
          return {};
        }
        const { receipt, refreshed, validRows } = await write(ts, providerId, ids, new Map(ids.map(id => [id, edit])), batch, nextExpectedRevisions);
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

  function updateCatalogAge(ts, status) {
    if (!ts?.catalogAge || !status) return;
    setTextIfChanged(ts.catalogAge, formatCatalogFreshness(status));
    ts.catalogAge.hidden = false;
  }

  function paintSelection(ts) {
    for (const row of ts.rows.values()) paintCheckbox(ts, row);
    paintToolbar(ts);
  }

  function nonEmptyRows(ts) {
    return [...ts.rows.values()].filter(row => Boolean(row.id));
  }

  function paintToolbar(ts) {
    const newFormMode = isNewForm(ts);
    if (ts.selecting && !newFormMode) ts.table.setAttribute("data-ekdp-mc-selecting", "1");
    else ts.table.removeAttribute("data-ekdp-mc-selecting");
    if (ts.nativeGrid) ts.table.setAttribute("data-ekdp-mc-native-grid", "1");
    if (ts.headSel) ts.headSel.hidden = Boolean(ts.nativeGrid) || !ts.selecting || newFormMode;
    ts.batchToggle.hidden = newFormMode;
    ts.selectAll.hidden = ts.batchEdit.hidden = !ts.selecting || newFormMode;
    const selected = ts.selected.size;
    const affected = newFormMode
      ? nonEmptyRows(ts).filter(row => !hasAliasConflict(ts, row))
      : (ts.selecting ? [...ts.selected] : [...ts.eligible]);
    const busy = ts.selecting ? ts.busySelected : ts.busyEligible;
    const catalogBusy = Boolean(ts.catalog || ts.discovering || ts.refreshingCatalog);
    ts.discoverBtn.disabled = catalogBusy || !canUseSmartTools(ts);
    ts.refreshCatalogBtn.disabled = catalogBusy || !canUseSmartTools(ts);
    ts.backfill.disabled = ts.previewCatalog.disabled = catalogBusy || !affected.length || Boolean(busy.size);
    ts.applyCatalog.disabled = catalogBusy || Boolean(busy.size);
    ts.batchEdit.disabled = !selected || catalogBusy || Boolean(ts.busySelected.size);
    ts.selectAll.disabled = !ts.eligible.size || catalogBusy;
    ts.batchToggle.disabled = catalogBusy;
    setTextIfChanged(ts.batchToggle, ts.selecting ? "退出批量配置" : "批量配置");
    setTextIfChanged(ts.selectionCount, ts.selecting && !newFormMode ? `已选 ${selected} 个模型` : "");
  }

  function paintCheckbox(ts, row) {
    const busy = ts.eligible.has(row) && store.isBusy([row.record.writeKey]);
    if (busy) ts.busyEligible.add(row);
    else ts.busyEligible.delete(row);
    if (busy && ts.selected.has(row)) ts.busySelected.add(row);
    else ts.busySelected.delete(row);
    if (!row.selection || !row.select) {
      const on = Boolean(ts.selecting && ts.selected.has(row));
      row.node.classList.toggle("is-ekdp-mc-selected", on);
      if (on) row.node.setAttribute("data-ekdp-mc-selected", "1");
      else row.node.removeAttribute("data-ekdp-mc-selected");
      return;
    }
    row.selection.hidden = !ts.selecting || isNewForm(ts);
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

  // --- Part 2: Inline Manual Model Input Recommendation Bar ---

  function removeRowSuggestBar(row) {
    if (row.suggestBar) {
      row.suggestBar.remove();
      row.suggestBar = null;
    }
    row.candidates = [];
    row.activeCandidateIdx = 0;
  }

  function cancelRowSuggest(row) {
    if (row.suggestTimer) {
      clearTimeout(row.suggestTimer);
      row.suggestTimer = null;
    }
    if (row.suggestAbort) {
      row.suggestAbort.abort();
      row.suggestAbort = null;
    }
  }

  function scheduleRowSuggest(ts, row, delay = INLINE_SUGGEST_DEBOUNCE_MS) {
    cancelRowSuggest(row);
    row.suggestTimer = setTimeout(() => {
      row.suggestTimer = null;
      void runRowSuggest(ts, row);
    }, delay);
  }

  async function applyInlineCandidate(ts, row, candidate, { updateDisplayName = false, replaceModelId = false } = {}) {
    if (!stillMounted(ts) || !row.node.isConnected || !candidate?.suggestion || !canUseSmartTools(ts) || row.composingId) return;
    const providerId = ts.providerId;
    const typedId = String(row.fields.id.value ?? "").trim();
    if (!typedId) return;
    const initialRecord = recordFor(ts, row);
    if (initialRecord.model?.readonly || (initialRecord.saved && ts.readonly) || hasAliasConflict(ts, row)) {
      feedback(ts, initialRecord.model?.readonlyReason || "当前模型为只读或存在别名冲突，已跳过修改。", "error");
      removeRowSuggestBar(row);
      return;
    }

    let effectiveId = typedId;
    const scopeKey = pendingScopeFor(isNewForm(ts) ? "" : providerId);
    if (replaceModelId && candidate.canonicalId && candidate.canonicalId !== typedId) {
      const targetAlias = rowAlias(candidate.canonicalId);
      const idConflict = [...(ts.byId.get(candidate.canonicalId) ?? [])].some(item => item !== row);
      const aliasConflict = targetAlias && [...(ts.aliases.get(targetAlias) ?? [])].some(item => item !== row);
      if (idConflict || aliasConflict) {
        feedback(ts, `目标模型 ID (${candidate.canonicalId}) 与当前表已有模型冲突，已取消替换。`, "error");
        return;
      }
      setNativeInputValue(row.fields.id, candidate.canonicalId);
      renamePendingModel(scopeKey, typedId, candidate.canonicalId);
      effectiveId = candidate.canonicalId;
      handleRowInput(ts, row, true);
    }

    if (updateDisplayName && row.fields.name && candidate.displayName && !isFocused(row.fields.name)) {
      setNativeInputValue(row.fields.name, candidate.displayName);
    }

    const latestRecord = recordFor(ts, row);
    if (latestRecord.model?.readonly || hasAliasConflict(ts, row)) {
      feedback(ts, latestRecord.model?.readonlyReason || "当前模型为只读或存在别名冲突，已跳过修改。", "error");
      removeRowSuggestBar(row);
      return;
    }
    const canDirectSave = Boolean(!ts.nativeGrid && latestRecord.saved && !ts.readonly && !ts.managed && effectiveId === typedId);
    if (canDirectSave) {
      const edit = sanitizeModelEdit(
        buildCatalogBackfillEdit(latestRecord.model, candidate.suggestion, { overwriteManual: true }),
        latestRecord.model,
        { preserveExistingOffEffort: true },
      );
      if (Object.keys(edit).length > 0) {
        const expectedRevisions = new Map([[effectiveId, normalizeRevision(latestRecord.model)]]);
        const release = store.lock([latestRecord.writeKey]);
        if (!release) {
          feedback(ts, "该模型正在保存中，请稍后再试。", "error");
          return;
        }
        try {
          await write(ts, providerId, [effectiveId], new Map([[effectiveId, edit]]), false, expectedRevisions);
          if (stillMounted(ts) && ts.providerId === providerId) {
            feedback(ts, `已为 ${effectiveId} 应用推荐能力（${candidate.sourceLabel || "模型库"}）。`, "ok");
          }
        } catch (err) {
          if (stillMounted(ts) && ts.providerId === providerId) {
            feedback(ts, `应用推荐能力失败：${errorMessage(err)}`, "error");
          }
          return;
        } finally {
          release();
        }
      }
    } else if (!ts.readonly || isNewForm(ts)) {
      const renamedFromSaved = Boolean(replaceModelId && effectiveId !== typedId && initialRecord.saved);
      const baselineRecord = latestRecord.saved ? latestRecord : (renamedFromSaved ? initialRecord : null);
      const rawPending = baselineRecord && latestRecord.saved && effectiveId === typedId
        ? buildCatalogBackfillEdit(baselineRecord.model, candidate.suggestion, { overwriteManual: true })
        : suggestionToPendingEdit(candidate.suggestion);
      const staged = stagePendingModel(scopeKey, effectiveId, rawPending, {
        row,
        model: baselineRecord?.model ?? null,
        saved: Boolean(baselineRecord?.saved),
        expectedRevision: baselineRecord ? normalizeRevision(baselineRecord.model) : undefined,
        originalModelId: baselineRecord ? readOriginalModelId(baselineRecord.model) : undefined,
        preserveExistingOffEffort: true,
      });
      if (!staged.staged && !staged.contextApplied) {
        feedback(
          ts,
          staged.contextSkipped
            ? `上下文输入框正在编辑，未覆盖 ${effectiveId} 的上下文上限。`
            : `未获取到可写入 ${effectiveId} 的推荐能力。`,
          staged.contextSkipped ? "error" : "ok",
        );
        return;
      }
      projectRow(ts, row);
      feedback(
        ts,
        staged.contextSkipped
          ? `已为 ${effectiveId} 暂存推荐能力（上下文正在编辑未覆盖），点击官方表单「保存」生效。`
          : `已为 ${effectiveId} 暂存推荐能力，点击官方表单「保存」生效。`,
        "ok",
      );
    } else {
      feedback(ts, "当前表单为只读，无法写入推荐能力。", "error");
      return;
    }

    row.dismissedId = effectiveId;
    removeRowSuggestBar(row);
  }

  function renderRowSuggestBar(ts, row, typedId) {
    if (!stillMounted(ts) || !row.node.isConnected || !row.candidates?.length) {
      removeRowSuggestBar(row);
      return;
    }
    const active = row.candidates[row.activeCandidateIdx] ?? row.candidates[0];
    if (!active) {
      removeRowSuggestBar(row);
      return;
    }

    if (!row.suggestBar) {
      const bar = createNode(doc, "div", "ekdp-mc-inline-suggest");
      bar.setAttribute(TABLE_MOUNT_ATTR, "1");
      bar.setAttribute("data-ekdp-mc-inline-suggest", "1");
      bar.setAttribute("role", "region");
      bar.setAttribute("aria-label", "模型能力自动推荐");
      for (const ev of ["input", "change"]) bar.addEventListener(ev, e => e.stopPropagation?.());
      paint(bar);
      row.suggestBar = bar;
      row.node.append(bar);
    }

    const bar = row.suggestBar;
    bar.replaceChildren();

    if (row.candidates.length > 1) {
      const chips = createNode(doc, "div", "ekdp-mc-inline-candidates");
      row.candidates.forEach((cand, idx) => {
        const chip = button(
          doc,
          `ekdp-mc-inline-chip${idx === row.activeCandidateIdx ? " is-active" : ""}`,
          cand.displayName || cand.canonicalId,
          "",
          (ev) => {
            ev.stopPropagation?.();
            row.activeCandidateIdx = idx;
            renderRowSuggestBar(ts, row, typedId);
          },
        );
        chip.setAttribute("data-ekdp-mc-candidate-idx", String(idx));
        chip.setAttribute("aria-pressed", String(idx === row.activeCandidateIdx));
        chips.append(chip);
      });
      bar.append(chips);
    }

    const head = createNode(doc, "div", "ekdp-mc-inline-head");
    const titleWrap = createNode(doc, "div", "ekdp-mc-inline-title-wrap");
    titleWrap.append(
      createNode(doc, "span", "ekdp-mc-inline-title", `匹配推荐：${active.displayName || active.canonicalId}`),
      createSourceBadge(doc, active.matchLevel, active.sourceLabel),
    );
    head.append(titleWrap);
    bar.append(head);

    const summary = createNode(doc, "p", "ekdp-mc-inline-summary", formatSuggestionSummary(active.suggestion));
    bar.append(summary);

    const actions = createNode(doc, "div", "ekdp-mc-inline-actions");
    let replaceCheck = null;
    if (active.canonicalId && active.canonicalId !== typedId) {
      const checkLabel = createNode(doc, "label", "ekdp-mc-inline-check");
      replaceCheck = createNode(doc, "input");
      replaceCheck.type = "checkbox";
      replaceCheck.checked = false;
      replaceCheck.setAttribute("data-ekdp-mc-replace-id", "1");
      checkLabel.append(replaceCheck, createNode(doc, "span", "", `同时替换为标准 ID (${active.canonicalId})`));
      actions.append(checkLabel);
    }

    const btnCaps = button(doc, "ekdp-mc-d-primary", "仅填能力", "inline-apply-caps", (ev) => {
      ev.stopPropagation?.();
      void applyInlineCandidate(ts, row, active, { updateDisplayName: false, replaceModelId: false });
    });
    const btnWithName = button(doc, "ekdp-mc-tb-btn", "填能力并更新显示名", "inline-apply-name", (ev) => {
      ev.stopPropagation?.();
      void applyInlineCandidate(ts, row, active, {
        updateDisplayName: true,
        replaceModelId: Boolean(replaceCheck?.checked),
      });
    });
    const btnDismiss = button(doc, "ekdp-mc-d-quiet", "忽略", "inline-dismiss", (ev) => {
      ev.stopPropagation?.();
      row.dismissedId = typedId;
      removeRowSuggestBar(row);
    });
    actions.append(btnCaps, btnWithName, btnDismiss);
    bar.append(actions);
  }

  async function runRowSuggest(ts, row) {
    if (!stillMounted(ts) || !row.node.isConnected || !canUseSmartTools(ts) || row.record?.model?.readonly || hasAliasConflict(ts, row)) {
      removeRowSuggestBar(row);
      return;
    }
    const providerId = ts.providerId;
    const typedId = String(row.fields.id.value ?? "").trim();
    if (typedId.length < 2 || typedId === row.dismissedId) {
      removeRowSuggestBar(row);
      return;
    }
    cancelRowSuggest(row);
    const seq = ++row.suggestSeq;
    row.lastQueriedId = typedId;
    const controller = new AbortController();
    row.suggestAbort = controller;
    try {
      const conn = readFormConnectionInfo(ts.form);
      const res = await loadModelPreviewCandidates(ctx.core, {
        providerId,
        baseUrl: conn.baseUrl,
        protocol: conn.type,
        modelId: typedId,
      }, controller.signal);
      if (controller.signal.aborted || !stillMounted(ts) || ts.providerId !== providerId || !row.node.isConnected || row.suggestSeq !== seq) return;
      if (String(row.fields.id.value ?? "").trim() !== typedId) return;
      if (row.record?.model?.readonly || hasAliasConflict(ts, row)) {
        removeRowSuggestBar(row);
        return;
      }
      if (res.catalogStatus) updateCatalogAge(ts, res.catalogStatus);
      const candidates = res.candidates.filter(c => c?.suggestion && Object.keys(c.suggestion).length > 0);
      if (!candidates.length) {
        removeRowSuggestBar(row);
        return;
      }
      row.candidates = candidates;
      row.activeCandidateIdx = 0;
      renderRowSuggestBar(ts, row, typedId);
    } catch {
      // Non-blocking preview; fail silently without disturbing typing.
    } finally {
      if (row.suggestAbort === controller) row.suggestAbort = null;
    }
  }

  // --- Part 1: Upstream /models Discovery & Selection Drawer ---

  function closeDiscoverDrawer(ts) {
    if (!ts?.discoverDrawer) return;
    ts.discoverData = null;
    ts.discoverSelected = new Set();
    ts.discoverDrawer.hidden = true;
    ts.discoverDrawer.replaceChildren();
  }

  async function waitForAddedRow(ts, previousNodes, timeoutMs = 400) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const shape = inspectHostTable(ts.table);
      if (shape) {
        for (const [node, fields] of shape.fields) {
          if (!previousNodes.has(node)) return { node, fields };
        }
      }
      await new Promise(resolve => setTimeout(resolve, 15));
    }
    return null;
  }

  async function importSelectedDiscoveredModels(ts, selectedItems) {
    if (!stillMounted(ts) || !canUseSmartTools(ts) || !selectedItems.length) return;
    const providerId = ts.providerId;
    const scopeKey = pendingScopeFor(isNewForm(ts) ? "" : providerId);
    const addBtn = findAddModelButton(ts.table);
    let imported = 0;
    const fallbackIds = [];

    for (const item of selectedItems) {
      if (!stillMounted(ts) || ts.providerId !== providerId || !canUseSmartTools(ts)) break;
      const alias = rowAlias(item.id);
      if (ts.byId.has(item.id) || (alias && ts.aliases.has(alias))) continue;
      const shape = inspectHostTable(ts.table);
      if (!shape) break;

      // Reuse an existing blank row if available; otherwise click official Add Model button.
      let targetFields = null;
      for (const [, fields] of shape.fields) {
        if (!String(fields.id.value ?? "").trim() && !isFocused(fields.id)) {
          targetFields = fields;
          break;
        }
      }
      if (!targetFields) {
        if (!addBtn) {
          fallbackIds.push(item.id);
          continue;
        }
        const before = new Set(shape.fields.keys());
        addBtn.click();
        const added = await waitForAddedRow(ts, before);
        if (!added || !stillMounted(ts) || ts.providerId !== providerId) {
          fallbackIds.push(item.id);
          continue;
        }
        targetFields = added.fields;
      }

      setNativeInputValue(targetFields.id, item.id);
      if (targetFields.name && item.displayName && !isFocused(targetFields.name)) {
        setNativeInputValue(targetFields.name, item.displayName);
      }
      stagePendingModel(scopeKey, item.id, suggestionToPendingEdit(item.suggestion), {
        fields: targetFields,
        saved: false,
        preserveExistingOffEffort: true,
      });
      imported++;
    }

    const latestShape = inspectHostTable(ts.table);
    if (latestShape) {
      reindex(ts, latestShape);
      projectTable(ts);
    }

    if (fallbackIds.length > 0 && imported === 0) {
      feedback(ts, `未找到官方「添加模型」按钮，请手动添加以下模型 ID：${fallbackIds.slice(0, 5).join("、")}`, "error");
      return;
    }
    closeDiscoverDrawer(ts);
    feedback(
      ts,
      fallbackIds.length > 0
        ? `已导入 ${imported} 个模型并填入能力（另有 ${fallbackIds.length} 个需手动添加）。请点击官方表单「保存」生效。`
        : `已导入 ${imported} 个模型并填入推荐能力，请点击官方表单「保存」一次性生效。`,
      "ok",
    );
  }

  function renderDiscoverDrawer(ts) {
    const data = ts.discoverData;
    const drawer = ts.discoverDrawer;
    if (!data || !drawer) return;
    drawer.replaceChildren();
    drawer.hidden = false;

    const head = createNode(doc, "div", "ekdp-mc-d-head");
    const titleWrap = createNode(doc, "div", "ekdp-mc-d-title");
    titleWrap.append(
      createNode(doc, "span", "ekdp-mc-d-name", `拉取到 ${data.total} 个上游模型`),
      createNode(doc, "span", "ekdp-mc-d-id", data.baseUrl || ""),
    );
    const closeBtn = button(doc, "ekdp-mc-d-quiet", "收起", "discover-close", () => closeDiscoverDrawer(ts));
    head.append(titleWrap, closeBtn);
    drawer.append(head);

    const existingModels = [];
    const newModels = [];
    for (const item of data.models) {
      if (ts.byId.has(item.id)) existingModels.push(item);
      else newModels.push(item);
    }

    // Section 1: Existing models in current form
    if (existingModels.length > 0) {
      const sec1 = createNode(doc, "div", "ekdp-mc-discover-sec");
      const secHead = createNode(doc, "div", "ekdp-mc-discover-sec-head");
      secHead.append(createNode(doc, "span", "ekdp-mc-d-label", `当前列表可补全模型（${existingModels.length}）`));

      const overwriteLabel = createNode(doc, "label", "ekdp-mc-inline-check");
      const overwriteCheck = createNode(doc, "input");
      overwriteCheck.type = "checkbox";
      overwriteCheck.checked = Boolean(ts.discoverOverwrite);
      overwriteCheck.setAttribute("data-ekdp-mc-discover-overwrite", "1");
      overwriteCheck.addEventListener("change", () => {
        ts.discoverOverwrite = overwriteCheck.checked;
        renderDiscoverDrawer(ts);
      });
      overwriteLabel.append(overwriteCheck, createNode(doc, "span", "", "覆盖已有手动配置"));
      secHead.append(overwriteLabel);
      sec1.append(secHead);

      const diffList = createNode(doc, "ul", "ekdp-mc-catalog-changes");
      const actionable = [];
      const providerId = ts.providerId;
      for (const item of existingModels) {
        const rows = [...(ts.byId.get(item.id) ?? [])];
        if (rows.length !== 1) continue;
        const row = rows[0];
        if (!row || hasAliasConflict(ts, row)) continue;
        const rec = recordFor(ts, row);
        if (rec.model?.readonly) continue;
        if (rec.saved && (ts.readonly || ts.managed || ts.nativeReadonly)) continue;
        if (!rec.saved && ts.readonly && !isNewForm(ts)) continue;
        const edit = sanitizeModelEdit(
          rec.saved
            ? buildCatalogBackfillEdit(rec.model, item.suggestion, { overwriteManual: Boolean(ts.discoverOverwrite) })
            : suggestionToPendingEdit(item.suggestion),
          rec.model,
          { preserveExistingOffEffort: true },
        );
        if (!Object.keys(edit).length) continue;
        actionable.push({
          item,
          row,
          rec,
          edit,
          expectedRevision: normalizeRevision(rec.model),
          originalModelId: readOriginalModelId(rec.model),
        });
        const li = createNode(doc, "li", "ekdp-mc-discover-diff-item");
        const desc = rec.saved
          ? formatEditChanges(rec.model, edit).join("、")
          : formatSuggestionSummary(item.suggestion);
        li.append(
          createNode(doc, "strong", "", item.id),
          createSourceBadge(doc, item.matchLevel, item.sourceLabel),
          createNode(doc, "span", "", ` ${desc}`),
        );
        diffList.append(li);
      }

      if (actionable.length > 0) {
        sec1.append(diffList);
        const applyBtn = button(doc, "ekdp-mc-d-primary", `应用到当前模型（${actionable.length}）`, "discover-apply-existing", async () => {
          if (!stillMounted(ts) || ts.providerId !== providerId || ts.discoverData !== data || !canUseSmartTools(ts)) return;
          const savedEdits = new Map();
          const expectedRevisions = new Map();
          const stagedEntries = [];
          const scopeKey = pendingScopeFor(isNewForm(ts) ? "" : providerId);
          for (const entry of actionable) {
            if (!ts.nativeGrid && entry.rec.saved && !ts.readonly && !ts.managed && !ts.nativeReadonly) {
              savedEdits.set(entry.item.id, entry.edit);
              expectedRevisions.set(entry.item.id, entry.expectedRevision);
            } else if ((ts.nativeGrid && entry.rec.saved && !ts.readonly && !ts.managed && !ts.nativeReadonly)
              || (!entry.rec.saved && (!ts.readonly || isNewForm(ts)))) {
              stagedEntries.push(entry);
            }
          }
          if (savedEdits.size > 0) {
            const ids = [...savedEdits.keys()];
            const release = store.lock(ids.map(id => `${providerId}/${id}`));
            if (!release) {
              feedback(ts, "所选模型正在保存中，请稍后再试。", "error");
              return;
            }
            try {
              await write(ts, providerId, ids, savedEdits, true, expectedRevisions);
            } catch (err) {
              if (stillMounted(ts) && ts.providerId === providerId) {
                feedback(ts, `补全已有模型失败：${errorMessage(err)}`, "error");
              }
              return;
            } finally {
              release();
            }
          }
          let stagedCount = 0;
          let contextSkippedCount = 0;
          if (stillMounted(ts) && ts.providerId === providerId && canUseSmartTools(ts)) {
            for (const { item, row, rec, edit, expectedRevision, originalModelId } of stagedEntries) {
              if (!row.node.isConnected || String(row.fields.id.value ?? "").trim() !== item.id || hasAliasConflict(ts, row)) continue;
              const staged = stagePendingModel(scopeKey, item.id, edit, {
                row,
                model: rec.model,
                saved: rec.saved,
                expectedRevision,
                originalModelId,
                preserveExistingOffEffort: true,
              });
              if (staged.contextSkipped) contextSkippedCount++;
              projectRow(ts, row);
              if (staged.staged || staged.contextApplied) stagedCount++;
            }
          }
          if (!stillMounted(ts) || ts.providerId !== providerId) return;
          const skipNote = contextSkippedCount ? `（${contextSkippedCount} 个上下文输入框正在编辑未覆盖）` : "";
          feedback(
            ts,
            savedEdits.size && stagedCount
              ? `已更新 ${savedEdits.size} 个已保存模型，并为 ${stagedCount} 个模型暂存能力${skipNote}（点保存生效）。`
              : savedEdits.size
                ? `已按上游拉取与模型库更新 ${savedEdits.size} 个模型的配置。`
                : `已为 ${stagedCount} 个模型暂存推荐能力${skipNote}，点击官方表单「保存」生效。`,
            "ok",
          );
          if (ts.discoverData === data) renderDiscoverDrawer(ts);
        });
        const actRow = createNode(doc, "div", "ekdp-mc-d-actions");
        actRow.append(applyBtn);
        sec1.append(actRow);
      } else {
        sec1.append(createNode(doc, "p", "ekdp-mc-d-meta", "当前列表中的模型能力已与匹配结果一致（勾选「覆盖已有手动配置」可强制重填）。"));
      }
      drawer.append(sec1);
    }

    // Section 2: New upstream models checklist
    const sec2 = createNode(doc, "div", "ekdp-mc-discover-sec");
    const sec2Head = createNode(doc, "div", "ekdp-mc-discover-sec-head");
    sec2Head.append(createNode(doc, "span", "ekdp-mc-d-label", `上游新增可用模型（${newModels.length}）`));
    sec2.append(sec2Head);

    if (newModels.length === 0) {
      sec2.append(createNode(doc, "p", "ekdp-mc-d-meta", "上游返回的模型都已在当前表单中。"));
    } else {
      const filterBar = createNode(doc, "div", "ekdp-mc-discover-filter");
      const searchInput = createNode(doc, "input", "ekdp-mc-d-input ekdp-mc-discover-search");
      searchInput.type = "search";
      searchInput.placeholder = "搜索上游模型 ID 或名称…";
      searchInput.value = ts.discoverQuery || "";
      searchInput.setAttribute("data-ekdp-mc-discover-search", "1");

      const listEl = createNode(doc, "div", "ekdp-mc-discover-list");
      const importBtn = button(doc, "ekdp-mc-d-primary", "导入所选模型并填入能力", "discover-import-selected", () => {
        const picked = newModels.filter(m => ts.discoverSelected.has(m.id));
        void importSelectedDiscoveredModels(ts, picked);
      });

      const getFiltered = () => {
        const q = String(ts.discoverQuery || "").trim().toLowerCase();
        if (!q) return newModels;
        return newModels.filter(m =>
          m.id.toLowerCase().includes(q) || String(m.displayName || "").toLowerCase().includes(q),
        );
      };

      const renderList = () => {
        const filtered = getFiltered();
        listEl.replaceChildren();
        const capped = filtered.slice(0, 120);
        for (const item of capped) {
          const rowLabel = createNode(doc, "label", "ekdp-mc-discover-item");
          const cb = createNode(doc, "input");
          cb.type = "checkbox";
          cb.checked = ts.discoverSelected.has(item.id);
          cb.setAttribute("data-ekdp-mc-discover-id", item.id);
          cb.addEventListener("change", () => {
            if (cb.checked) ts.discoverSelected.add(item.id);
            else ts.discoverSelected.delete(item.id);
            updateImportBtn();
          });
          const body = createNode(doc, "div", "ekdp-mc-discover-item-body");
          const line1 = createNode(doc, "div", "ekdp-mc-discover-item-head");
          line1.append(
            createNode(doc, "span", "ekdp-mc-discover-item-id", item.id),
            item.displayName && item.displayName !== item.id
              ? createNode(doc, "span", "ekdp-mc-discover-item-name", item.displayName)
              : createNode(doc, "span", ""),
            createSourceBadge(doc, item.matchLevel, item.sourceLabel),
          );
          const line2 = createNode(doc, "span", "ekdp-mc-d-meta", formatSuggestionSummary(item.suggestion));
          body.append(line1, line2);
          rowLabel.append(cb, body);
          listEl.append(rowLabel);
        }
        if (filtered.length > capped.length) {
          listEl.append(createNode(doc, "p", "ekdp-mc-d-meta", `仅展示前 ${capped.length} 项（共 ${filtered.length} 项），请输入关键词进一步筛选。`));
        }
        if (!filtered.length) {
          listEl.append(createNode(doc, "p", "ekdp-mc-d-meta", "没有匹配搜索条件的模型。"));
        }
        updateImportBtn();
      };

      const updateImportBtn = () => {
        const count = ts.discoverSelected.size;
        setTextIfChanged(importBtn, count ? `导入所选模型（${count}）并填入能力` : "勾选要导入的模型");
        importBtn.disabled = count === 0;
      };

      searchInput.addEventListener("input", () => {
        ts.discoverQuery = searchInput.value;
        renderList();
      });

      const selFilteredBtn = button(doc, "ekdp-mc-tb-btn", "全选筛选结果", "discover-select-filtered", () => {
        for (const item of getFiltered().slice(0, 50)) ts.discoverSelected.add(item.id);
        renderList();
      });
      const clearSelBtn = button(doc, "ekdp-mc-d-quiet", "清空选择", "discover-clear-selection", () => {
        ts.discoverSelected.clear();
        renderList();
      });

      filterBar.append(searchInput, selFilteredBtn, clearSelBtn);
      sec2.append(filterBar, listEl);
      const foot = createNode(doc, "div", "ekdp-mc-d-actions");
      foot.append(importBtn);
      sec2.append(foot);
      renderList();
    }
    drawer.append(sec2);
  }

  async function runDiscoverModels(ts) {
    if (!stillMounted(ts) || ts.discovering || !canUseSmartTools(ts)) return;
    if (!close()) return;
    const providerId = ts.providerId;
    setCatalogPreview(ts, null);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 18_000);
    ts.discovering = controller;
    paintToolbar(ts);
    ts.discoverBtn.setAttribute("aria-busy", "true");
    feedback(ts, "正在从上游接口拉取模型列表并自动匹配能力…");
    try {
      const conn = readFormConnectionInfo(ts.form);
      const result = await discoverUpstreamModels(ctx.core, {
        providerId,
        type: conn.type,
        baseUrl: conn.baseUrl,
        apiKey: conn.apiKey,
      }, controller.signal);
      if (!stillMounted(ts) || ts.providerId !== providerId || controller.signal.aborted) return;
      if (result?.catalogStatus) updateCatalogAge(ts, result.catalogStatus);
      const models = Array.isArray(result?.models) ? result.models : [];
      if (!models.length) {
        closeDiscoverDrawer(ts);
        feedback(ts, "上游接口未返回可用模型，可在下方手动输入模型 ID 获取自动匹配推荐。", "ok");
        return;
      }
      ts.discoverData = { ...result, models };
      ts.discoverSelected = new Set();
      ts.discoverQuery = "";
      ts.discoverOverwrite = false;
      renderDiscoverDrawer(ts);
      feedback(ts, `已拉取 ${models.length} 个模型，请按需应用补全或勾选导入。`, "ok");
    } catch (error) {
      if (stillMounted(ts)) {
        feedback(ts, `拉取上游模型失败：${errorMessage(error)}`, "error");
      }
    } finally {
      clearTimeout(timeout);
      ts.discovering = null;
      if (stillMounted(ts)) {
        ts.discoverBtn.removeAttribute("aria-busy");
        paintToolbar(ts);
      }
    }
  }

  async function runRefreshCatalog(ts) {
    if (!stillMounted(ts) || ts.refreshingCatalog) return;
    const controller = new AbortController();
    ts.refreshingCatalog = controller;
    paintToolbar(ts);
    feedback(ts, "正在更新公共模型库（models.dev + OpenRouter）…");
    try {
      const status = await refreshPublicCatalog(ctx.core, controller.signal);
      if (!stillMounted(ts)) return;
      updateCatalogAge(ts, status);
      feedback(ts, `公共模型库已更新（共收录 ${status?.modelCount ?? 0} 个规范模型）。`, "ok");
    } catch (error) {
      if (stillMounted(ts)) {
        feedback(ts, `更新模型库失败（已保留旧缓存）：${errorMessage(error)}`, "error");
      }
    } finally {
      ts.refreshingCatalog = null;
      if (stillMounted(ts)) paintToolbar(ts);
    }
  }

  async function catalogBackfill(ts, previewOnly = false, plan = null) {
    if (!stillMounted(ts) || ts.catalog || !canUseSmartTools(ts) || !close()) return;
    const newFormMode = isNewForm(ts);
    const stageOnly = newFormMode || Boolean(ts.nativeGrid);
    const rows = (newFormMode ? nonEmptyRows(ts) : [...(ts.selecting ? ts.selected : ts.eligible)])
      .filter(row => !hasAliasConflict(ts, row) && !row.record?.model?.readonly && (newFormMode || ts.eligible.has(row)));
    const ids = rows.map(row => row.id);
    const requested = new Set(ids);
    const providerId = ts.providerId;
    if (plan && ((!newFormMode && plan.generation !== store.snapshot.generation) || plan.providerId !== providerId
      || plan.ids.length !== ids.length || plan.ids.some(id => !requested.has(id)))) {
      setCatalogPreview(ts, null);
      feedback(ts, "模型或所选范围已变化。请重新预览目录建议。", "error");
      return;
    }
    if (!ids.length) return;
    if (!newFormMode && !liveTargets(ts, providerId, ids, true)) return;

    const release = stageOnly ? () => {} : store.lock(ids.map(id => `${providerId}/${id}`));
    if (!release) {
      feedback(ts, "所选模型正在保存中，请稍后再试。", "error");
      return;
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);
    ts.catalog = controller;
    if (!plan) setCatalogPreview(ts, null);
    paintSelection(ts);
    ts.backfill.setAttribute("aria-busy", "true");
    if (!plan) feedback(ts, "正在匹配公共模型库建议…");
    try {
      let edits = plan?.edits;
      let expectedRevisions = plan?.expectedRevisions;
      let originalModelIds = plan?.originalModelIds;
      let models = plan?.models;
      if (!edits) {
        const conn = readFormConnectionInfo(ts.form);
        const suggestions = await loadCatalogSuggestions(
          ctx.core,
          providerId,
          ids.map(id => (providerId ? `${providerId}/${id}` : id)),
          controller.signal,
          conn,
        );
        if (!stillMounted(ts) || ts.providerId !== providerId || controller.signal.aborted) return;
        edits = new Map();
        expectedRevisions = new Map();
        originalModelIds = new Map();
        models = new Map();
        const changes = [];
        if (newFormMode) {
          for (const row of rows) {
            const suggestion = suggestions[row.id];
            const edit = sanitizeModelEdit(suggestionToPendingEdit(suggestion), null, { preserveExistingOffEffort: true });
            if (Object.keys(edit).length) {
              edits.set(row.id, edit);
              changes.push(`${row.id}：${formatSuggestionSummary(suggestion)}`);
            }
          }
        } else {
          const current = liveTargets(ts, providerId, ids, true);
          if (!current) return;
          for (const [id, { record }] of current) {
            const suggestion = Object.hasOwn(suggestions, id) ? suggestions[id] : suggestions[record.writeKey];
            const edit = sanitizeModelEdit(
              buildCatalogBackfillEdit(record.model, suggestion),
              record.model,
              { preserveExistingOffEffort: true },
            );
            if (Object.keys(edit).length) {
              edits.set(id, edit);
              expectedRevisions.set(id, normalizeRevision(record.model));
              originalModelIds.set(id, readOriginalModelId(record.model));
              models.set(id, record.model);
              changes.push(`${id}：${formatEditChanges(record.model, edit).join("、")}`);
            }
          }
        }
        if (previewOnly && edits.size) {
          setCatalogPreview(ts, { ids, providerId, edits, expectedRevisions, originalModelIds, models, changes, generation: store.snapshot.generation });
          feedback(ts, `可预览 ${edits.size} 个模型的目录建议。`);
          return;
        }
      }
      if (!edits.size) {
        feedback(ts, "公共模型库没有可套用的新建议。", "ok");
        return;
      }
      if (stageOnly) {
        const scopeKey = pendingScopeFor(newFormMode ? "" : providerId);
        let stagedCount = 0;
        let contextSkippedCount = 0;
        for (const row of rows) {
          if (!row.node.isConnected || String(row.fields.id.value ?? "").trim() !== row.id || hasAliasConflict(ts, row)) continue;
          const edit = edits.get(row.id);
          if (!edit) continue;
          const targetModel = newFormMode ? null : (models?.get(row.id) ?? row.record?.model ?? null);
          const staged = stagePendingModel(scopeKey, row.id, edit, {
            row,
            model: targetModel,
            saved: !newFormMode,
            expectedRevision: newFormMode ? undefined : expectedRevisions?.get(row.id),
            originalModelId: newFormMode ? undefined : (originalModelIds?.get(row.id) ?? readOriginalModelId(targetModel)),
            preserveExistingOffEffort: true,
          });
          if (staged.contextSkipped) contextSkippedCount++;
          projectRow(ts, row);
          if (staged.staged || staged.contextApplied) stagedCount++;
        }
        ts.selecting = false;
        ts.selected.clear();
        setCatalogPreview(ts, null);
        const skipNote = contextSkippedCount ? `（${contextSkippedCount} 个上下文输入框正在编辑未覆盖）` : "";
        feedback(ts, `已为 ${stagedCount} 个模型暂存推荐能力${skipNote}，点击官方表单「保存」生效。`, "ok");
        return;
      }
      feedback(ts, `来源：models.dev 公共模型目录。正在套用 ${edits.size} 个模型的建议。`);
      const result = await write(ts, providerId, [...edits.keys()], edits, true, expectedRevisions);
      if (!result.validRows) return;
      const summaries = [...result.validRows].slice(0, 3).map(([id, { record }]) => {
        const saved = result.receipt.get(record.writeKey) ?? (result.refreshed ? record.model : null);
        return saved ? `${id} ${describeReadback(saved)}` : "";
      }).filter(Boolean);
      ts.selecting = false;
      ts.selected.clear();
      setCatalogPreview(ts, null);
      feedback(ts, `已按公共模型目录补全 ${edits.size} 个模型。${summaries.join(" ") || "当前无法读回核对，可刷新后查看。"}`, "ok");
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
    ts.catalogAge = createNode(doc, "span", "ekdp-mc-catalog-age");
    ts.catalogAge.hidden = true;
    ts.discoverBtn = button(doc, "ekdp-mc-tb-btn ekdp-mc-tb-btn--primary", "拉取并匹配模型", "discover", () => void runDiscoverModels(ts));
    ts.previewCatalog = button(doc, "ekdp-mc-tb-btn", "预览目录建议", "preview-backfill", () => void catalogBackfill(ts, true));
    ts.backfill = button(doc, "ekdp-mc-tb-btn", "直接按目录补全", "backfill", () => void catalogBackfill(ts));
    ts.refreshCatalogBtn = button(doc, "ekdp-mc-tb-btn", "更新模型库", "refresh-catalog", () => void runRefreshCatalog(ts));
    ts.batchToggle = button(doc, "ekdp-mc-tb-btn", "批量配置", "batch-toggle", () => {
      if (opened?.batch && !close()) return;
      setCatalogPreview(ts, null);
      closeDiscoverDrawer(ts);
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
      const ids = [...ts.selected].filter(row => ts.eligible.has(row) && !row.record?.model?.readonly && !hasAliasConflict(ts, row)).map(row => row.id);
      if (!ids.length) return;
      openEditor(ts, ts.batchEdit, null, ids, true);
    });
    ts.batchEdit.setAttribute("aria-expanded", "false");
    const toolbar = createNode(doc, "div", "ekdp-mc-table-toolbar");
    toolbar.setAttribute(TABLE_MOUNT_ATTR, "1");
    toolbar.setAttribute("role", "group");
    toolbar.setAttribute("aria-label", "模型能力与批量配置");
    paint(toolbar);
    toolbar.append(
      ts.status,
      ts.selectionCount,
      ts.discoverBtn,
      ts.previewCatalog,
      ts.backfill,
      ts.batchToggle,
      ts.selectAll,
      ts.batchEdit,
      ts.refreshCatalogBtn,
      ts.catalogAge,
    );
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
    ts.preview.append(createNode(doc, "p", "ekdp-mc-d-meta", "来源：models.dev 公共模型目录 / OpenRouter"), ts.previewList, buttons);
    ts.toolbar.append(ts.preview);

    ts.discoverDrawer = createNode(doc, "section", "ekdp-mc-drawer ekdp-mc-discover-drawer");
    ts.discoverDrawer.setAttribute(TABLE_MOUNT_ATTR, "1");
    ts.discoverDrawer.setAttribute("data-ekdp-mc-discover-drawer", "1");
    ts.discoverDrawer.hidden = true;
    for (const ev of ["input", "change"]) ts.discoverDrawer.addEventListener(ev, e => e.stopPropagation?.());
    paint(ts.discoverDrawer);
    ts.toolbar.append(ts.discoverDrawer);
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
    if (ts.nativeGrid) {
      row.record = recordFor(ts, row);
      const readonlyRow = Boolean(ts.managed || row.record.model?.readonly);
      const conflict = hasAliasConflict(ts, row);
      if (row.record.saved && !ts.readonly && !readonlyRow && !conflict) ts.eligible.add(row);
      else {
        ts.eligible.delete(row);
        ts.selected.delete(row);
      }
      if (readonlyRow || conflict || !canUseSmartTools(ts)) {
        cancelRowSuggest(row);
        removeRowSuggestBar(row);
      }
      paintCheckbox(ts, row);
      return;
    }
    const passive = ts.readonly && !ts.managed;
    if (!row.tail || row.passive !== passive) {
      if (opened?.row === row) close(true);
      row.tail?.remove();
      createTail(ts, row, passive);
    }
    row.record = recordFor(ts, row);
    const readonlyRow = Boolean(ts.managed || row.record.model?.readonly);
    const conflict = hasAliasConflict(ts, row);
    if (row.record.saved && !ts.readonly && !readonlyRow && !conflict) ts.eligible.add(row);
    else {
      ts.eligible.delete(row);
      ts.selected.delete(row);
    }
    if (readonlyRow || conflict || !canUseSmartTools(ts)) {
      cancelRowSuggest(row);
      removeRowSuggestBar(row);
    }
    const pending = row.id ? getPendingModel(pendingScopeFor(ts.providerId), row.id) : null;
    if (passive) {
      if (ts.statusCode === "new-form" && pending) {
        setTextIfChanged(row.label, "已配能力 · 待保存");
        row.tail.setAttribute("data-ekdp-mc-pending", "1");
        row.tail.title = `待随表单保存写入：${formatSuggestionSummary(pending)}`;
      } else {
        setTextIfChanged(row.label, ts.statusCode === "ambiguous" ? "只读（未唯一匹配）" : "保存后配置");
        row.tail.removeAttribute("data-ekdp-mc-pending");
        row.tail.title = ts.reason;
      }
      row.tail.setAttribute("data-ekdp-mc-readonly-status", ts.statusCode);
    } else {
      const summary = !row.record.saved && pending
        ? `待随保存写入：${formatSuggestionSummary(pending)}`
        : (row.record.reason || (readonlyRow && row.record.model?.readonlyReason
          ? row.record.model.readonlyReason
          : (row.record.slashReadbackLimited ? "含 / 模型（可写入）" : summarizeModelCapabilities(row.record.model, readonlyRow))));
      setTextIfChanged(row.label, readonlyRow ? "只读" : (!row.record.saved && pending ? "已配 · 待保存" : "能力与限制"));
      row.tail.setAttribute("data-ekdp-mc-summary", summary);
      row.tail.setAttribute("aria-label", `${row.id || "新模型"}的能力与限制，${summary}`);
      row.tail.title = summary;
      row.dot.hidden = readonlyRow || (!pending && !hasCustomModelConfig(row.record.model));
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
    const scope = pendingScopeFor(isNewForm(ts) ? "" : ts.providerId);
    if (row.id && !hasAliasConflict(ts, row)) {
      const draft = getPendingModel(scope, row.id);
      if (draft) {
        row.renamedDraft = draft;
        deletePendingModel(scope, row.id);
      }
    }
    if (id && row.renamedDraft && !ts.byId.has(id) && !getPendingModel(scope, id)) {
      const targetAlias = rowAlias(id);
      const aliasConflict = targetAlias && [...(ts.aliases.get(targetAlias) ?? [])].some(item => item !== row);
      if (!aliasConflict) {
        setPendingModel(scope, id, row.renamedDraft);
        row.renamedDraft = null;
      }
    }
    const priorAlias = rowAlias(row.id);
    const nextAlias = rowAlias(id);
    if (opened?.row === row || opened?.ids?.includes(row.id)) close(true);
    if (row.dismissedId && row.dismissedId !== id) row.dismissedId = "";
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
    if (ts.nativeGrid) {
      node.setAttribute("data-ekdp-mc-row", "1");
      const rowClick = event => {
        if (!ts.selecting || isNewForm(ts) || ts.catalog) return;
        if (event.target?.closest?.("input, button, select, textarea, label, a, [data-ekdp-mc-mount]")) return;
        const targetRow = ts.rows.get(node);
        if (!targetRow || !ts.eligible.has(targetRow)) return;
        event.preventDefault?.();
        setCatalogPreview(ts, null);
        if (ts.selected.has(targetRow)) ts.selected.delete(targetRow);
        else ts.selected.add(targetRow);
        paintSelection(ts);
      };
      node.addEventListener("click", rowClick);
      const id = String(fields.id.value ?? "").trim();
      const row = {
        node, id, fields, rowClick, nativeOnly: true,
        composingId: false, suggestTimer: null, suggestAbort: null, suggestSeq: 0,
        lastQueriedId: id, dismissedId: "", suggestBar: null, candidates: [], activeCandidateIdx: 0,
      };
      const startIdComposition = () => { row.composingId = true; };
      const endIdComposition = () => {
        row.composingId = false;
        handleRowInput(ts, row, true);
        if (canUseSmartTools(ts) && !row.record?.model?.readonly && !hasAliasConflict(ts, row)) {
          scheduleRowSuggest(ts, row, INLINE_SUGGEST_DEBOUNCE_MS);
        }
      };
      const idInput = event => {
        if (event.isComposing || row.composingId) return;
        handleRowInput(ts, row, true);
        if (canUseSmartTools(ts) && !row.record?.model?.readonly && !hasAliasConflict(ts, row)) {
          const nextId = String(row.fields.id.value ?? "").trim();
          if (nextId.length < 2) {
            cancelRowSuggest(row);
            removeRowSuggestBar(row);
          } else if (nextId !== row.dismissedId) {
            scheduleRowSuggest(ts, row, INLINE_SUGGEST_DEBOUNCE_MS);
          }
        } else {
          cancelRowSuggest(row);
          removeRowSuggestBar(row);
        }
      };
      const idBlur = () => {
        if (row.composingId || !canUseSmartTools(ts) || row.record?.model?.readonly || hasAliasConflict(ts, row)) return;
        const nextId = String(row.fields.id.value ?? "").trim();
        if (nextId.length >= 2 && nextId !== row.lastQueriedId && nextId !== row.dismissedId) void runRowSuggest(ts, row);
      };
      const contextInput = event => { if (!event.isComposing) handleRowInput(ts, row, false); };
      const startComposition = () => officialCompositions.add(fields.context);
      const endComposition = event => { officialCompositions.delete(fields.context); contextInput(event); };
      function projectAfterIdentityChange(event) {
        idInput(event);
        if (stillMounted(ts)) projectTable(ts);
      }
      fields.id.addEventListener("input", idInput);
      fields.id.addEventListener("compositionstart", startIdComposition);
      fields.id.addEventListener("compositionend", endIdComposition);
      fields.id.addEventListener("blur", idBlur);
      fields.id.addEventListener("change", projectAfterIdentityChange);
      fields.context.addEventListener("input", contextInput);
      fields.context.addEventListener("compositionstart", startComposition);
      fields.context.addEventListener("compositionend", endComposition);
      row.dispose = () => {
        cancelRowSuggest(row);
        removeRowSuggestBar(row);
        node.removeEventListener("click", rowClick);
        fields.id.removeEventListener("input", idInput);
        fields.id.removeEventListener("compositionstart", startIdComposition);
        fields.id.removeEventListener("compositionend", endIdComposition);
        fields.id.removeEventListener("blur", idBlur);
        fields.id.removeEventListener("change", projectAfterIdentityChange);
        fields.context.removeEventListener("input", contextInput);
        fields.context.removeEventListener("compositionstart", startComposition);
        fields.context.removeEventListener("compositionend", endComposition);
        node.removeAttribute("data-ekdp-mc-row");
        node.removeAttribute("data-ekdp-mc-selected");
      };
      ts.rows.set(node, row);
      indexRow(ts.byId, id, row);
      indexRow(ts.aliases, rowAlias(id), row);
      return;
    }
    const selection = createNode(doc, "label", "ekdp-mc-sel");
    const select = createNode(doc, "input", "ekdp-mc-sel-input");
    select.type = "checkbox";
    selection.setAttribute(TABLE_MOUNT_ATTR, "1");
    selection.append(select);
    prependChild(node, selection);
    node.setAttribute("data-ekdp-mc-row", "1");
    const id = String(fields.id.value ?? "").trim();
    const row = {
      node, id, fields, selection, select,
      composingId: false, suggestTimer: null, suggestAbort: null, suggestSeq: 0,
      lastQueriedId: id, dismissedId: "", suggestBar: null, candidates: [], activeCandidateIdx: 0,
    };
    const startIdComposition = () => { row.composingId = true; };
    const endIdComposition = (event) => {
      row.composingId = false;
      handleRowInput(ts, row, true);
      if (canUseSmartTools(ts) && !row.record?.model?.readonly && !hasAliasConflict(ts, row)) {
        scheduleRowSuggest(ts, row, INLINE_SUGGEST_DEBOUNCE_MS);
      }
      void event;
    };
    const idInput = (event) => {
      if (event.isComposing || row.composingId) return;
      handleRowInput(ts, row, true);
      if (canUseSmartTools(ts) && !row.record?.model?.readonly && !hasAliasConflict(ts, row)) {
        const nextId = String(row.fields.id.value ?? "").trim();
        if (nextId.length < 2) {
          cancelRowSuggest(row);
          removeRowSuggestBar(row);
        } else if (nextId !== row.dismissedId) {
          scheduleRowSuggest(ts, row, INLINE_SUGGEST_DEBOUNCE_MS);
        }
      } else {
        cancelRowSuggest(row);
        removeRowSuggestBar(row);
      }
    };
    const idBlur = () => {
      if (row.composingId || !canUseSmartTools(ts) || row.record?.model?.readonly || hasAliasConflict(ts, row)) return;
      const nextId = String(row.fields.id.value ?? "").trim();
      if (nextId.length >= 2 && nextId !== row.lastQueriedId && nextId !== row.dismissedId) {
        void runRowSuggest(ts, row);
      }
    };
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
    fields.id.addEventListener("compositionstart", startIdComposition);
    fields.id.addEventListener("compositionend", endIdComposition);
    fields.id.addEventListener("blur", idBlur);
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
      cancelRowSuggest(row);
      removeRowSuggestBar(row);
      fields.id.removeEventListener("input", idInput);
      fields.id.removeEventListener("compositionstart", startIdComposition);
      fields.id.removeEventListener("compositionend", endIdComposition);
      fields.id.removeEventListener("blur", idBlur);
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
      if (row.id && ![...shape.fields.values()].some(fields => String(fields.id.value ?? "").trim() === row.id)) {
        deletePendingModel(pendingScopeFor(isNewForm(ts) ? "" : ts.providerId), row.id);
      }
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
      closeDiscoverDrawer(ts);
      setCatalogPreview(ts, null);
      ts.catalog?.abort();
      ts.discovering?.abort();
      ts.selecting = false;
      ts.selected.clear();
      for (const row of ts.rows.values()) {
        cancelRowSuggest(row);
        removeRowSuggestBar(row);
        row.renamedDraft = null;
        row.dismissedId = "";
        row.lastQueriedId = "";
      }
    }
    Object.assign(ts, {
      providerId: next.providerId, managed: next.managed, readonly: next.readonly,
      statusCode: next.status, reason: next.reason,
    });
    ts.toolbar.hidden = next.readonly && next.status !== "new-form";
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
    if ((disposed || !ts.form.isConnected) && (ts.providerId || isNewForm(ts))) {
      clearPendingScope(pendingScopeFor(ts.providerId));
    }
    table = null;
    close(true);
    ts.catalog?.abort();
    ts.discovering?.abort();
    ts.refreshingCatalog?.abort();
    ts.nameInput?.removeEventListener("change", ts.nameChange);
    for (const name of ["data-ekdp-mc-table", "data-ekdp-mc-native-grid", "data-ekdp-mc-selecting", "data-ekdp-mc-cols"]) ts.table.removeAttribute(name);
    ts.toolbar.remove();
    ts.preview.remove();
    ts.discoverDrawer?.remove();
    ts.headSel?.remove();
    ts.headCol?.remove();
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
    // Older managed tables also have an empty action span. Keep their
    // inspect-only drawer unless the native form and input markers match.
    const nativeGrid = [...shape.fields.values()].some(f =>
      f.advancedAction || f.action?.classList?.contains?.("pmt-actions")
      || (shape.nativeReadonly && shape.hasName && f.id.classList.contains("ui-input") && target.form.querySelector(".pf-head-sticky")));
    if (table?.table !== target.table || table.head !== shape.head || table.hasName !== shape.hasName || table.nativeReadonly !== shape.nativeReadonly || Boolean(table.nativeGrid) !== nativeGrid) {
      detach();
      table = {
        ...target, head: shape.head, hasName: shape.hasName, nativeReadonly: shape.nativeReadonly,
        rows: new Map(), byId: new Map(), aliases: new Map(),
        eligible: new Set(), selected: new Set(), busyEligible: new Set(), busySelected: new Set(),
        providerId: "", selecting: false, discoverSelected: new Set(), discoverQuery: "", discoverOverwrite: false,
        releaseStyles: acquireStyles(target.table, "table"),
      };
      table.nativeGrid = nativeGrid;
      table.table.setAttribute("data-ekdp-mc-table", "1");
      if (nativeGrid) table.table.setAttribute("data-ekdp-mc-native-grid", "1");
      else {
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
      }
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

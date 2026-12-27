import { getModelStore } from "../state/store.js";
import { FOCUS_EVENT } from "../state/sync.js";
import { errorMessage } from "../ui/dom.js";
import { mountOverview } from "../ui/overview.js";
import { mountProviderFormEntry } from "../ui/table-drawer.js";
import { inspectHostTable, providerIdentity, resolveTableProviderId } from "../services/host-table.js";
export { resolveTableProviderId, inspectHostTable } from "../services/host-table.js";
import { mountModelDialogWatcher, isVisible } from "../ui/dialog-enhance.js";

export { KNOWN_CAPABILITIES, THINKING_MODES, STANDARD_EFFORTS, normalizeModelItem } from "../model/models.js";
export { createDraftFromModel, computeDraftPatch } from "../model/draft.js";
export { formatTokenSize, parseTokenSize } from "../model/token-size.js";
export { applySuggestionToDraft, buildCatalogBackfillEdit } from "../services/suggestions.js";
export { setNativeInputValue, resolveRowModelRecord, inspectHostRow } from "../services/host-table.js";
export { mountOfficialDialogPanel } from "../ui/dialog-enhance.js";

export const PLUGIN_ID = "kimicode-plus.model-config";
export const OPEN_COMMAND_ID = `${PLUGIN_ID}.open`;

export async function activate(ctx) {
  let disposed = false;
  const disposers = [];
  let pendingFocusTimer;
  const retain = (dispose) => {
    if (disposed) dispose();
    else disposers.push(dispose);
  };
  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    clearTimeout(pendingFocusTimer);
    for (const dispose of disposers.splice(0)) {
      try { dispose(); } catch (error) { ctx.log?.("warn", errorMessage(error)); }
    }
  };
  ctx.onDispose?.(cleanup);
  if (disposed || ctx.plugin?.surface === "popout") return cleanup;
  const store = getModelStore(ctx.core);
  const focus = () => {
    if (!disposed && typeof globalThis.CustomEvent === "function") {
      globalThis.window?.dispatchEvent(new CustomEvent(FOCUS_EVENT));
    }
  };
  const openModelConfig = async () => {
    if (disposed) return;
    const ui = ctx.ui?.openSettings ? ctx.ui : ctx.host;
    if (ui?.openSettings) {
      for (const tab of ["plugins-ekd", "plugins", "kimicode-plus"]) {
        if (disposed) return;
        try {
          await ui.openSettings(tab);
          break;
        } catch (error) {
          ctx.log?.("warn", errorMessage(error));
        }
      }
    }
    if (disposed) return;
    focus();
    clearTimeout(pendingFocusTimer);
    pendingFocusTimer = setTimeout(focus, 120);
  };

  const slashKeys = ctx.host?.features?.includes("models.slashKey") ?? false;
  const resolveDialogInfo = (dialogEl) => {
    const doc = dialogEl?.ownerDocument || globalThis.document;
    if (!doc) return { skip: true };
    const valsInputs = [...(dialogEl.querySelectorAll?.("input.ui-input") ?? [])]
      .filter(input => !input.closest?.(".pmad-efforts") && !input.closest?.("[data-ekdp-mc-dialog-panel]"));
    const modelId = String(valsInputs[0]?.value ?? "").trim();
    const matches = [];
    for (const form of doc.querySelectorAll(".pf")) {
      if (!isVisible(form)) continue;
      const table = form.querySelector?.(".pmt");
      if (!table || !isVisible(table)) continue;
      const shape = inspectHostTable(table);
      if (!shape) continue;
      for (const fields of shape.fields.values()) {
        if (String(fields.id.value ?? "").trim() === modelId) matches.push({ form, table, shape, fields });
      }
    }
    if (matches.length !== 1) return { skip: true };
    const [matched] = matches;
    const originalProvider = providerIdentity(matched.form).name;
    const row = {
      rowContextInput: matched.fields.context,
      validateRow(nextId) {
        if (!matched.table.isConnected || !isVisible(matched.form) || providerIdentity(matched.form).name !== originalProvider) return false;
        const current = inspectHostTable(matched.table);
        if (!current) return false;
        let found = false;
        for (const fields of current.fields.values()) {
          const id = String(fields.id.value ?? "").trim();
          if (fields.id === matched.fields.id) {
            found = id === modelId && fields.context === matched.fields.context && !fields.readonly;
          } else if (id === nextId || id === modelId) return false;
        }
        return found;
      },
    };
    const rowIds = [...(matched.shape.fields.values())].map(f => String(f.id.value ?? "").trim()).filter(Boolean);
    const resolved = resolveTableProviderId(matched.form, store.snapshot.models, rowIds, {
      index: store.snapshot, hostSupportsSlashKey: slashKeys,
    });
    if (matched.fields.readonly || resolved.managed || resolved.providerId?.startsWith?.("managed:")) {
      return { managed: true, readonly: true, providerId: "" };
    }
    if (resolved.status === "ambiguous") return { skip: true };
    if (resolved.status === "new-form") {
      return { ...row, providerId: "", pendingOnly: true, newForm: true };
    }
    if (resolved.providerId && resolved.status === "ready") {
      // The outer provider form owns the commit, including Cancel.
      return { ...row, providerId: resolved.providerId, pendingOnly: true };
    }
    const draftIdentity = providerIdentity(matched.form);
    const draftProviderId = String(draftIdentity.name || "").trim();
    if (!draftProviderId || draftProviderId.startsWith("managed:")) return { skip: true };
    return { ...row, providerId: draftProviderId, pendingOnly: true };
  };

  try {
    const handle = ctx.ui?.mount?.("provider-form", el => {
      if (!disposed) return mountProviderFormEntry(ctx, el, store, openModelConfig);
    });
    if (handle) retain(() => handle.dispose?.());
  } catch (error) {
    ctx.log?.("warn", `挂载供应商表单失败：${errorMessage(error)}`);
  }
  try {
    retain(mountModelDialogWatcher(ctx, store, resolveDialogInfo));
  } catch (error) {
    ctx.log?.("warn", `挂载模型弹窗扩展失败：${errorMessage(error)}`);
  }

  if (!disposed && ctx.commands?.register) {
    try {
      await ctx.commands.register(OPEN_COMMAND_ID, { title: "配置模型能力与上限", run: openModelConfig });
      retain(() => { void Promise.resolve(ctx.commands.unregister?.(OPEN_COMMAND_ID)).catch(() => {}); });
    } catch (error) {
      ctx.log?.("warn", `注册命令失败：${errorMessage(error)}`);
    }
  }
  return cleanup;
}

export function renderSettings(ctx, element) {
  const cleanup = mountOverview(ctx, element, getModelStore(ctx.core));
  ctx.onDispose?.(cleanup);
  return cleanup;
}

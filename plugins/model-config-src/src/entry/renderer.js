import { getModelStore } from "../state/store.js";
import { FOCUS_EVENT } from "../state/sync.js";
import { errorMessage } from "../ui/dom.js";
import { mountOverview } from "../ui/overview.js";
import { mountProviderFormEntry } from "../ui/table-drawer.js";

export { KNOWN_CAPABILITIES, THINKING_MODES, STANDARD_EFFORTS, normalizeModelItem } from "../model/models.js";
export { createDraftFromModel, computeDraftPatch } from "../model/draft.js";
export { formatTokenSize, parseTokenSize } from "../model/token-size.js";
export { applySuggestionToDraft, buildCatalogBackfillEdit } from "../services/suggestions.js";
export { setNativeInputValue, resolveTableProviderId, resolveRowModelRecord } from "../services/host-table.js";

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
  if (disposed) return cleanup;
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

  try {
    const handle = ctx.ui?.mount?.("provider-form", el => {
      if (!disposed) return mountProviderFormEntry(ctx, el, store, openModelConfig);
    });
    if (handle) retain(() => handle.dispose?.());
  } catch (error) {
    ctx.log?.("warn", `挂载供应商表单失败：${errorMessage(error)}`);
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

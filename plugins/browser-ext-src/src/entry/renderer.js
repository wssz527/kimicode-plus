import { acquireExtBridge } from "../state/store.js";
import { mountExtBridgePanel } from "../ui/panel.js";
import { mountGeneralSlotCard } from "../ui/general-slot.js";

export const PLUGIN_ID = "kimicode-plus.browser-ext";
const COMMAND_REFRESH = "kimicode-plus.browser-ext.refresh";

export async function activate(ctx) {
  const store = acquireExtBridge(ctx);
  const disposables = [];
  let disposed = false;

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    while (disposables.length > 0) {
      const item = disposables.pop();
      try {
        if (typeof item === "function") item();
        else item?.dispose?.();
      } catch {
        // ignore cleanup errors
      }
    }
    store.release();
  };
  ctx.onDispose?.(cleanup);

  try {
    const slot = ctx.ui?.mountSettingsSlot?.("general", element => {
      if (!disposed) return mountGeneralSlotCard(ctx, element, store);
    });
    if (slot) disposables.push(slot);

    if (typeof ctx.commands?.register === "function") {
      try {
        await ctx.commands.register(COMMAND_REFRESH, {
          title: "刷新浏览器扩展桥接状态",
          run: () => store.refresh(),
        });
        const unregister = () => void Promise.resolve(ctx.commands?.unregister?.(COMMAND_REFRESH)).catch(() => {});
        if (disposed) unregister();
        else disposables.push(unregister);
      } catch {
        // non-fatal
      }
    }
  } catch (cause) {
    cleanup();
    throw cause;
  }

  return cleanup;
}

export function renderSettings(ctx, element) {
  const store = acquireExtBridge(ctx);
  let unmount;
  try {
    unmount = mountExtBridgePanel(ctx, element, store);
  } catch (cause) {
    store.release();
    throw cause;
  }
  const cleanup = () => {
    if (!unmount) return;
    const dispose = unmount;
    unmount = null;
    try { dispose(); } finally { store.release(); }
  };
  ctx.onDispose?.(cleanup);
  return cleanup;
}

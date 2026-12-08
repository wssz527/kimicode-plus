import { mountAccountManager } from "../ui/manager.js";
import { mountAccountMenu } from "../ui/account-menu.js";
import { flushDisposers } from "../ui/common.js";
import { acquireAccounts } from "../state/shared.js";
import { formatError } from "../services/accounts.js";

export { normalizeQuotaWindow, formatQuotaSummary } from "../model/quota.js";
export const PLUGIN_ID = "kimicode-plus.accounts";
export const COMMAND_OPEN_SWITCH = "kimicode-plus.accounts.openSwitch";
const COMMAND_CHECK_RELAY = "kimicode-plus.accounts.checkRelay";

export async function activate(ctx) {
  const shared = acquireAccounts(ctx);
  const { styles, quickSwitch, relay, menuCache } = shared;
  const disposables = [];
  const commands = [];
  let disposed = false;
  const unregister = id => void Promise.resolve(ctx.commands?.unregister?.(id)).catch(() => {});
  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    flushDisposers(disposables);
    for (const id of commands.splice(0)) unregister(id);
    shared.release();
  };
  ctx.onDispose?.(cleanup);

  try {
    const slot = ctx.ui?.mountSettingsSlot?.("account", el => {
      if (!disposed) return mountAccountManager(ctx, el, shared, "settings-slot");
    });
    if (slot) disposables.push(slot);
    try {
      const menu = ctx.ui?.mount?.("account-menu", el => {
        if (!disposed) return mountAccountMenu(ctx, el, styles, quickSwitch, menuCache);
      });
      if (menu) disposables.push(menu);
    } catch (cause) {
      if (cause?.code !== "PLUGIN_CAPABILITY_DENIED") throw cause;
    }

    for (const [id, title, run] of [
      [COMMAND_OPEN_SWITCH, "快速切换账号", args => {
        if (disposed) return;
        quickSwitch.open(args);
        return { opened: true };
      }],
      [COMMAND_CHECK_RELAY, "检查 429 撞限接力建议", () => relay.check(true)],
    ]) {
      if (disposed || typeof ctx.commands?.register !== "function") break;
      try {
        await ctx.commands.register(id, { title, run });
        if (disposed) unregister(id);
        else commands.push(id);
      } catch (cause) {
        ctx.log?.("warn", `注册命令 ${id} 失败：${formatError(cause)}`);
      }
    }
  } catch (cause) {
    cleanup();
    throw cause;
  }
  return cleanup;
}

export function renderSettings(ctx, element) {
  const shared = acquireAccounts(ctx);
  let unmount;
  try {
    unmount = mountAccountManager(ctx, element, shared, "settings");
  } catch (cause) {
    shared.release();
    throw cause;
  }
  const cleanup = () => {
    unmount();
    shared.release();
  };
  ctx.onDispose?.(cleanup);
  return cleanup;
}

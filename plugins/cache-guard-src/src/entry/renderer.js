import { errorText } from "../model/formatters.js";
import { createDashboard } from "../state/dashboard.js";
import { createSessionMenu } from "../state/session-menu.js";
import { createCleanup } from "../ui/dom.js";

const COMMAND_SESSION_MENU = "kimicode-plus.cache-guard.sessionMenu";

export async function activate(ctx) {
  const lifecycle = createCleanup();
  ctx.onDispose?.(lifecycle.dispose);
  if (lifecycle.closed) return;
  const session = createSessionMenu(ctx, lifecycle);

  function mount(render) {
    return element => {
      if (lifecycle.closed) return;
      return lifecycle.add(render(element));
    };
  }

  try {
    lifecycle.add(ctx.ui?.mountSettingsSlot?.("cache", mount(element => createDashboard(ctx, element))));
    if (lifecycle.closed) return;
    lifecycle.add(ctx.ui?.mount?.("composer-toolbar", mount(session.mountToolbar)));
    if (lifecycle.closed) return;
    if (ctx.commands?.register) {
      const unregister = () => {
        void Promise.resolve().then(() => ctx.commands.unregister?.(COMMAND_SESSION_MENU)).catch(cause => {
          ctx.log?.("warn", `注销会话保活命令失败：${errorText(cause)}`);
        });
      };
      try {
        await ctx.commands.register(COMMAND_SESSION_MENU, {
          title: "当前会话缓存保活设置",
          run: session.runCommand,
        });
        lifecycle.add(unregister);
      } catch (cause) {
        ctx.log?.("warn", `注册会话保活命令失败：${errorText(cause)}`);
      }
    }
  } catch (cause) {
    lifecycle.dispose();
    throw cause;
  }
  if (!lifecycle.closed) return { status: "active" };
}

export function renderSettings(ctx, element) {
  const lifecycle = createCleanup();
  ctx.onDispose?.(lifecycle.dispose);
  if (!lifecycle.closed) lifecycle.add(createDashboard(ctx, element));
  return lifecycle.dispose;
}

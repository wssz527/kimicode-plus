import { errorText } from "../model/formatters.js";
import { createDashboard } from "../state/dashboard.js";
import { createSessionLeaseController } from "../state/session-lease.js";
import { createCleanup } from "../ui/dom.js";

const COMMAND_SESSION_MENU = "kimicode-plus.cache-guard.sessionMenu";
const ENTRY_ID = "cache-guard-panel";
const CLOCK_ICON_PATH = "M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2Zm0 5v5l3 2";

export async function activate(ctx) {
  const lifecycle = createCleanup();
  ctx.onDispose?.(lifecycle.dispose);
  if (lifecycle.closed) return;

  const sessionLease = createSessionLeaseController(ctx, lifecycle);
  const mountedPanels = new Set();
  let panelHandle = null;

  function openPanel(focusSession = true) {
    if (lifecycle.closed) return { opened: false, sessionId: "" };
    panelHandle?.open?.();
    if (focusSession) {
      for (const panel of mountedPanels) panel.focusSession?.();
      sessionLease.syncActive(true);
    }
    return { opened: Boolean(panelHandle), sessionId: (ctx.activeSessionId?.() || "").trim() };
  }

  try {
    if (ctx.rightPanel?.mount) {
      panelHandle = ctx.rightPanel.mount({
        title: "缓存保活",
        render(element) {
          if (lifecycle.closed) return;
          const panel = createDashboard(ctx, element, {
            surface: "right-panel",
            sessionController: sessionLease,
          });
          mountedPanels.add(panel);
          const release = lifecycle.add(() => {
            mountedPanels.delete(panel);
            panel.dispose();
          });
          return () => release?.();
        },
      });
      lifecycle.add(panelHandle);

      if (ctx.plugin?.surface === "popout") {
        panelHandle?.open?.();
      } else if (ctx.entry?.add) {
        lifecycle.add(ctx.entry.add({
          id: ENTRY_ID,
          title: "缓存保活",
          icon: CLOCK_ICON_PATH,
          open: () => openPanel(true),
        }));
      }
    }

    if (lifecycle.closed) return;
    if (ctx.commands?.register) {
      const unregister = () => {
        void Promise.resolve().then(() => ctx.commands.unregister?.(COMMAND_SESSION_MENU)).catch(cause => {
          ctx.log?.("warn", `注销缓存保活面板命令失败：${errorText(cause)}`);
        });
      };
      try {
        await ctx.commands.register(COMMAND_SESSION_MENU, {
          title: "打开缓存保活面板",
          run: () => openPanel(true),
        });
        lifecycle.add(unregister);
      } catch (cause) {
        ctx.log?.("warn", `注册缓存保活面板命令失败：${errorText(cause)}`);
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
  if (!lifecycle.closed) {
    lifecycle.add(createDashboard(ctx, element, { surface: "settings" }));
  }
  return lifecycle.dispose;
}

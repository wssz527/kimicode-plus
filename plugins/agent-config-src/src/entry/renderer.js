import { PLUGIN_ID, OPEN_COMMAND_ID } from "../model/ids.js";
import { errorMessage } from "../services/agents.js";
import { acquireStyles, createNode, disposeAllIn, observeTheme, setButtonDisabled } from "../ui/shared.js";
import { mountSubagentSection } from "../ui/pool-section.js";
import { mountPermissionsSection } from "../ui/permissions-section.js";

export { PLUGIN_ID, OPEN_COMMAND_ID };

export async function activate(ctx) {
  let disposed = false;
  const disposers = [];
  const activeSlotCleanups = new Set();

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    disposeAllIn(disposers);
    for (const release of Array.from(activeSlotCleanups)) {
      try {
        release();
      } catch {
        // ignore slot cleanup failures
      }
    }
    activeSlotCleanups.clear();
  };

  ctx.onDispose?.(cleanup);
  if (disposed) return cleanup;

  const trackSlotCleanup = (fn) => {
    const wrapped = () => {
      activeSlotCleanups.delete(wrapped);
      fn();
    };
    activeSlotCleanups.add(wrapped);
    return wrapped;
  };

  if (typeof ctx.ui?.mountSettingsSlot === "function") {
    try {
      const permissionsHandle = ctx.ui.mountSettingsSlot("agent-permissions", (el) => {
        if (disposed) return;
        return trackSlotCleanup(mountPermissionsSection(ctx, el, {
          sectionHeading: "权限规则与危险命令防护",
          description: "决定什么时候需要你点允许。",
        }).dispose);
      });
      if (disposed) permissionsHandle?.dispose?.();
      else if (permissionsHandle) disposers.push(() => permissionsHandle.dispose?.());
    } catch (err) {
      ctx.log?.("warn", `挂载 agent-permissions 设置槽位失败：${errorMessage(err)}`);
    }
  }

  if (disposed) return cleanup;

  if (ctx.commands && typeof ctx.commands.register === "function") {
    try {
      await ctx.commands.register(OPEN_COMMAND_ID, {
        title: "打开智能体与权限配置",
        run: async () => {
          if (disposed) return;
          if (typeof ctx.ui?.openSettings === "function") {
            await ctx.ui.openSettings("agent");
          }
        },
      });
      const unregister = () => { void ctx.commands?.unregister?.(OPEN_COMMAND_ID)?.catch?.(() => {}); };
      if (disposed) unregister();
      else disposers.push(unregister);
    } catch (err) {
      ctx.log?.("warn", `注册命令 ${OPEN_COMMAND_ID} 失败：${errorMessage(err)}`);
    }
  }

  return cleanup;
}

export async function renderSettings(ctx, element) {
  const doc = element.ownerDocument || document;
  const kit = ctx.ui.kit;
  const releaseStyles = acquireStyles(element);
  const disposers = [];
  let disposed = false;

  const page = createNode(doc, "div", "ekdp-ac-page ekdp-p-root");
  page.dataset.ekdpPlugin = PLUGIN_ID;

  const stopTheme = observeTheme(ctx, page);
  disposers.push(stopTheme);

  const header = createNode(doc, "header", "ekdp-ac-page-header ekdp-p-wrap ekdp-p-between");
  const heading = createNode(doc, "div", "ekdp-ac-page-heading ekdp-p-col");
  const title = createNode(doc, "h2", "ekdp-ac-page-title", "权限规则与运行上限");
  const subtitle = createNode(doc, "p", "ekdp-ac-page-subtitle", "管理危险命令防护规则、子代理超时与单轮步数上限。");
  heading.append(title, subtitle);

  const actions = createNode(doc, "div", "ekdp-ac-page-actions ekdp-p-wrap");

  let subagentHandle = null;
  let permissionsHandle = null;

  const refreshAllBtn = kit.createButton({
    label: "刷新全部",
    variant: "secondary",
    size: "sm",
    onClick: () => {
      void subagentHandle?.refresh?.();
      void permissionsHandle?.refresh?.();
    },
  });
  disposers.push(() => refreshAllBtn.dispose?.());
  actions.append(refreshAllBtn);
  const topButtons = [refreshAllBtn];
  const busySections = new Set();
  const syncBusy = section => busy => {
    if (busy) busySections.add(section);
    else busySections.delete(section);
    for (const button of topButtons) setButtonDisabled(button, busySections.size > 0);
  };

  if (typeof ctx.ui?.openSettings === "function") {
    const openAgentTabBtn = kit.createButton({
      label: "前往智能体设置页",
      variant: "ghost",
      size: "sm",
      onClick: () => {
        void ctx.ui.openSettings("agent").catch(() => {});
      },
    });
    disposers.push(() => openAgentTabBtn.dispose?.());
    actions.append(openAgentTabBtn);
    topButtons.push(openAgentTabBtn);
  }

  header.append(heading, actions);

  const subagentSlot = doc.createElement("div");
  const divider = createNode(doc, "hr", "ekdp-ac-divider");
  const permissionsSlot = doc.createElement("div");

  page.append(header, subagentSlot, divider, permissionsSlot);
  element.append(page);

  subagentHandle = mountSubagentSection(ctx, subagentSlot, {
    settings: true,
    onBusyChange: syncBusy("pool"),
  });
  permissionsHandle = mountPermissionsSection(ctx, permissionsSlot, {
    settings: true,
    sectionHeading: "权限规则",
    description: "管理危险命令防护开关与工具调用权限规则，写入均受版本校验保护。",
    refreshLabel: "刷新权限配置",
    onBusyChange: syncBusy("rules"),
  });
  disposers.push(
    () => subagentHandle?.dispose?.(),
    () => permissionsHandle?.dispose?.(),
  );

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    disposeAllIn(disposers);
    page.remove();
    releaseStyles();
  };

  ctx.onDispose?.(cleanup);
  return cleanup;
}

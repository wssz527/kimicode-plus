import { bindStorage, disposeHost, monitorLocalStorage, openExternalUrl, storeLayout, syncStorageKey } from "./host.js";
import { bindRiveAssets, releaseMonitorRive } from "./rive-loader.js";
import { panel } from "../vendor/content/panel-state.js";
import { normalizeWidgetConfig } from "../vendor/metrics.js";
import {
  applyModeClasses,
  applyWidgetConfig,
  disposeWidgetStructure,
  initWidgetStructure,
  isEditing,
  loadWidgetConfig,
  mountWidget
} from "../vendor/content/widget-structure.js";
import { disposeRender, initRender, resetAgentStatusThrottle, setAgentStatus, setRenderPaused } from "../vendor/content/render.js";
import {
  initPet,
  petUpdateStatus,
  petSetMounted,
  petSetIntersecting,
  petSetPageVisible,
  petSetWindowFocused,
  petSyncRendering,
  disposePet
} from "../vendor/content/pet-panel.js";
import { disposeBridge, getSessionId, installBridge, installStatusTicker, markBridgeReady, pushBridge, setStatusTickerPaused } from "../vendor/panel-app/bridge.js";
import { syncLocaleFromPage } from "../vendor/i18n.js";
import { startDatasource } from "./datasource.js";
import { CONFIG_KEY, MINI_KEY, STORAGE_EVENT, withDesktopDefaults } from "./state/widget-config.js";
import { displayStatus } from "./model/status.js";
import { createSidebarTidy } from "./ui/tidy.js";

const PANEL_WIDGET_CONFIG = {
  version: 6,
  modules: {
    header: { show: "hidden", span: 2, stat: "balance", dataLink: "subscription" },
    input: { show: "full", span: 1 },
    cache: { show: "full", span: 1 },
    output: { show: "full", span: 1 },
    speed: { show: "full", span: 1, durationFormat: "ttft" },
    duration: { show: "hidden", span: 2, durationFormat: "ttft" },
    quota5h: { show: "mini", span: 1, pace: true, resetFormat: "countdown" },
    quotaMonth: { show: "mini", span: 1, pace: true, resetFormat: "countdown" },
    usageChart: { show: "hidden", span: 2, chartRange: "week" },
    pet: { show: "mini", span: 2, stat: "daily", sidebarTidy: false, ballLink: "subscription" },
    agents: { show: "hidden", span: 2, hiddenAgents: [] },
    external: { show: "full", span: 2, hiddenAccounts: [] }
  },
  orderFull: ["external", "output", "cache", "input", "speed"],
  orderMini: ["pet", "quota5h", "quotaMonth"],
  orderHidden: ["header", "duration", "agents", "usageChart"]
};

export async function activate(ctx) {
  let disposed = false;
  let datasource;
  let sideVisible = false;
  let windowFocused = document.hasFocus?.() !== false;
  let balanceWanted = false;
  let quotaStatus = "";
  let configRevision = 0;
  const disposables = [];
  const isDisposed = () => disposed;
  const own = (handle) => { if (handle) disposables.push(handle); };
  const listen = (target, type, listener) => {
    target.addEventListener?.(type, listener);
    own(() => target.removeEventListener?.(type, listener));
  };
  ctx.onDispose(() => {
    if (disposed) return;
    disposed = true;
    for (const handle of disposables.reverse()) {
      try {
        if (typeof handle === "function") handle();
        else handle.dispose?.();
      } catch (error) {
        ctx.log("warn", `面板释放失败：${error?.message || error}`);
      }
    }
  });
  own(disposeHost);
  bindRiveAssets(ctx);
  own(releaseMonitorRive);
  await bindStorage(ctx, isDisposed);
  if (disposed) return { status: "disposed" };

  const style = document.createElement("style");
  style.dataset.ekdpMonitor = "";
  style.textContent = MONITOR_CSS;
  document.head.append(style);
  own(() => style.remove());

  panel.standaloneMode = true;
  panel.widgetConfig = normalizeWidgetConfig(PANEL_WIDGET_CONFIG);
  if (monitorLocalStorage.getItem("kimi-locale")) syncLocaleFromPage();
  const tidy = createSidebarTidy(() => ctx.log("warn", "侧栏整理需要更新宿主后生效"));
  own(tidy);
  function syncLifecycle() {
    const hidden = document.hidden === true;
    const suspended = hidden || !windowFocused || !sideVisible;
    petSetPageVisible(!hidden);
    petSetWindowFocused(windowFocused);
    petSetIntersecting(sideVisible);
    petSyncRendering();
    setStatusTickerPaused(suspended);
    setRenderPaused(suspended);
    datasource?.setPaused(hidden);
  }

  const syncPresentation = () => {
    tidy.sync(panel.widgetConfig.modules.pet?.sidebarTidy === true);
    petSyncRendering();
    const modules = panel.widgetConfig.modules;
    const mini = panel.els?.widget?.classList.contains("ksb-mini");
    const visible = (module) => Boolean(module && module.show !== "hidden" && (!mini || module.show === "mini"));
    const next = sideVisible && (visible(modules.external)
      || (visible(modules.header) && modules.header.stat === "balance")
      || (visible(modules.pet) && modules.pet.stat === "balance"));
    if (next === balanceWanted) return;
    balanceWanted = next;
    if (next) void datasource?.refreshBalance();
    else datasource?.syncBalanceDemand();
  };

  initWidgetStructure({
    isDisposed,
    manualRefresh: () => void datasource?.refresh(),
    refreshBalance: () => void datasource?.refreshBalance(),
    cliLockAccumulate: true,
    disableCacheHint: true,
    enableSidebarTidyMenu: true,
    onConfigChange: syncPresentation,
    onModeChange: syncPresentation,
    configRevision: () => configRevision,
    resolveConfig: (raw) => withDesktopDefaults(raw, PANEL_WIDGET_CONFIG),
    persistConfig: (previous, next, meta) => storeLayout(previous, next, PANEL_WIDGET_CONFIG, meta)
  });
  own(disposeWidgetStructure);
  initPet({ isDisposed, getSessionId });
  initRender({
    isDisposed,
    petUpdateStatus,
    resolveAgentStatus: (activity) => displayStatus(activity, quotaStatus),
    refreshBalance: () => void datasource?.refreshBalance(),
    onQuotaReset: () => void datasource?.refresh()
  });
  own(disposeRender);
  installBridge();
  own(disposeBridge);

  own(ctx.ui.mount("sidebar", (element) => {
    if (disposed) return;
    const mountPoint = document.createElement("div");
    mountPoint.className = "ekdp-monitor-host";
    element.append(mountPoint);
    const onExternalClick = (event) => {
      if (!event?.isTrusted || isEditing()) return;
      const target = event.target?.closest?.(".ksb-external-row[data-url], .ksb-external-stat[data-url]");
      if (!target) return;
      event.stopPropagation();
      openExternalUrl(target.dataset.url);
    };
    mountPoint.addEventListener("click", onExternalClick);
    petSetMounted(true);
    mountWidget(mountPoint);
    let observer;
    if (typeof IntersectionObserver === "function") {
      observer = new IntersectionObserver(([entry]) => {
        if (disposed) return;
        sideVisible = entry.isIntersecting;
        syncLifecycle();
        syncPresentation();
      });
      observer.observe(mountPoint);
    } else {
      sideVisible = true;
      syncLifecycle();
      syncPresentation();
    }
    petSetPageVisible(document.hidden !== true);
    petSetWindowFocused(windowFocused);
    petSyncRendering();
    return () => {
      observer?.disconnect();
      sideVisible = false;
      petSetMounted(false);
      petSetIntersecting(false);
      if (!disposed) syncPresentation();
      mountPoint.removeEventListener("click", onExternalClick);
      disposePet();
      mountPoint.remove();
    };
  }));

  listen(globalThis, STORAGE_EVENT, (event) => {
    const { key, value } = event.detail || {};
    if (key !== CONFIG_KEY && key !== MINI_KEY) return;
    syncStorageKey(key, value);
    if (key === CONFIG_KEY) {
      configRevision += 1;
      applyWidgetConfig(value);
    } else applyModeClasses();
  });

  try {
    const revision = configRevision;
    const stored = await ctx.storage.get(CONFIG_KEY);
    if (disposed) return { status: "disposed" };
    if (revision === configRevision) {
      if (stored != null) syncStorageKey(CONFIG_KEY, stored);
      else if (ctx.storage.compareAndSet) {
        const result = await ctx.storage.compareAndSet(CONFIG_KEY, stored, PANEL_WIDGET_CONFIG);
        if (!disposed && revision === configRevision) {
          syncStorageKey(CONFIG_KEY, result.swapped ? PANEL_WIDGET_CONFIG : result.current);
        }
      } else {
        await ctx.storage.set(CONFIG_KEY, PANEL_WIDGET_CONFIG);
        if (!disposed && revision === configRevision) syncStorageKey(CONFIG_KEY, PANEL_WIDGET_CONFIG);
      }
    }
  } catch (error) {
    ctx.log("warn", `面板布局读取失败：${error?.message || error}`);
  }
  if (disposed) return { status: "disposed" };
  await loadWidgetConfig();
  if (disposed) return { status: "disposed" };
  syncPresentation();

  markBridgeReady();
  datasource = startDatasource(ctx, (message) => {
    if (message.type === "status" || message.type === "account") {
      const next = message.type === "account" ? "" : (message.status || "unknown");
      if (next !== quotaStatus) {
        quotaStatus = next;
        resetAgentStatusThrottle();
        setAgentStatus(panel.metrics.agentStatus);
      }
    }
    pushBridge(message);
  }, () => ctx.activeSessionId?.() || "panel", () => balanceWanted);
  own(datasource);
  own(datasource.watchActivity());
  listen(globalThis, "ekd:active-session", (event) => {
    void datasource.syncSession(typeof event.detail === "string" ? event.detail : undefined);
  });
  listen(globalThis, "ekd:account-switched", (event) => {
    void datasource.resetForAccountSwitch(event.detail?.accountId || event.detail?.account?.id || "");
  });
  listen(globalThis, "ekd:official-config-changed", () => void datasource.refreshBalance({ replace: true }));
  listen(document, "visibilitychange", syncLifecycle);
  listen(globalThis, "focus", () => {
    windowFocused = true;
    syncLifecycle();
  });
  listen(globalThis, "blur", () => {
    windowFocused = false;
    syncLifecycle();
  });
  syncLifecycle();
  if (!document.hidden && windowFocused && sideVisible) installStatusTicker();
  void datasource.start();
  return { status: "active" };
}

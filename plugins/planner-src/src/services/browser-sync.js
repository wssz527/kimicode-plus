import { errorText } from './planner-api.js';
import { normalizeUrl, DEFAULT_SITES, CURRENT_URL_SOURCE } from './site-adapters.js';

/**
 * Runs one navigation action on the plugin's own browser view. `back` reports
 * whether the host actually had somewhere to go; `reload` and `external` have
 * no such answer, so they only report success.
 */
export async function runPageAction(view, kind) {
  if (!view) throw new Error("网页视图还没有打开");
  if (kind === "back") return { moved: Boolean(await view.back()) };
  if (kind === "reload") {
    await view.reload();
    return { moved: true };
  }
  if (kind === "external") {
    await view.openExternal();
    return { moved: true };
  }
  throw new Error("未知的页面动作：" + kind);
}

/**
 * Moves the panel into its own window. The host opens a window that mounts the
 * same plugin; closing this tab's panel only drops this mount, so the instance
 * (and its storage) keeps running in the popout. A popout that asks to pop out
 * again is refused instead of opening a third window.
 */
export async function popoutIntoWindow(apis) {
  if (!apis?.window) throw new Error("当前宿主没有开放弹出窗口的接口（ui:right-panel）");
  if (apis.surface === "popout") throw new Error("当前已经在独立窗口里");
  await apis.window.popout();
  if (apis.panel?.close) apis.panel.close();
  return { surface: "popout" };
}

/** Closes the popout the panel is mounted in. A host surface has no window. */
export async function closePopoutWindow(apis) {
  if (!apis?.window) throw new Error("当前宿主没有开放窗口接口（ui:right-panel）");
  if (apis.surface !== "popout") throw new Error("当前不在独立窗口里");
  await apis.window.close();
  return { surface: "host" };
}

/**
 * Opens a committed session through whichever path the host actually offers:
 * A2's same-screen command when it is published, the host's own session
 * navigation otherwise. A host with neither refuses instead of pretending.
 */

/**
 * The view is an OS-level layer: it must be hidden whenever the panel's own
 * HTML is on top of it (menu, sheet, handoff preview) or the panel is closed.
 * `apply()` reads fresh state each time, so a stale resize cannot show it again
 * after a menu opened.
 */
export function createBrowserSync(options) {
  const { view, getRect, isCovered = () => false } = options;
  let visible = false;
  let applied = '';
  let disposed = false;
  let pending = null;

  function desiredBounds() {
    if (disposed || isCovered()) return null;
    const rect = getRect();
    if (!rect) return null;
    const { x, y, width, height } = rect;
    if (![x, y, width, height].every(Number.isFinite) || width <= 2 || height <= 2) return null;
    return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
  }

  async function reconcile() {
    for (;;) {
      const bounds = desiredBounds();
      const key = bounds ? JSON.stringify(bounds) : '';
      if (key === applied) return { visible };
      if (bounds) await view.show(bounds);
      else await view.hide();
      visible = Boolean(bounds);
      applied = key;
    }
  }

  function apply() {
    if (disposed) return Promise.resolve({ visible: false });
    if (!pending) pending = Promise.resolve().then(reconcile).finally(() => { pending = null; });
    return pending;
  }

  return {
    apply,
    get visible() { return visible; },
    async dispose() {
      if (disposed) return;
      disposed = true;
      await pending?.catch(() => {});
      if (visible) {
        await view.hide();
        visible = false;
        applied = '';
      }
    },
  };
}

export function createViewLauncher({ open, defaultUrl, onOpen, onError }) {
  let view = null;
  let pending = null;
  let autoFailed = false;

  async function ensure(targetUrl = "") {
    if (view) return view;
    if (pending) {
      await pending;
      if (view) return view;
      if (!targetUrl) return null;
    }
    const url = normalizeUrl(targetUrl) || normalizeUrl(defaultUrl?.());
    if (!url) return null;
    const attempt = (async () => {
      try {
        const opened = await open(url);
        if (!opened) return null;
        view = opened;
        autoFailed = false;
        onOpen?.(opened, url);
        return opened;
      } catch (error) {
        autoFailed = true;
        onError?.(error);
        return null;
      }
    })();
    pending = attempt;
    try {
      return await attempt;
    } finally {
      if (pending === attempt) pending = null;
    }
  }

  async function openTo(rawUrl) {
    const url = normalizeUrl(rawUrl);
    if (!url) throw new Error("地址必须是完整的 http 或 https 链接");
    autoFailed = false;
    const alreadyOpen = Boolean(view);
    if (pending) await pending;
    if (!view) return ensure(url);
    if (alreadyOpen || normalizeUrl(view.url) !== url) {
      await view.navigate(url);
    }
    return view;
  }

  return {
    get view() { return view; },
    get pending() { return Boolean(pending); },
    get autoFailed() { return autoFailed; },
    ensure,
    openTo,
    resetAutoFailure() { autoFailed = false; },
    clear() { view = null; autoFailed = false; },
  };
}

export function createPanelBrowser(app) {
  const { ctx, state, el, browser, windowHost, surface, mount, STORAGE_KEYS } = app;
  const { actions } = app;
  let released = Promise.resolve();
  let sync = null;
  let viewNavSubscription = null;
  let bindingEpoch = 0;

  function unbindBrowserMount() {
    bindingEpoch++;
    if (mount.syncFrame !== null) app.window?.cancelAnimationFrame(mount.syncFrame);
    mount.syncFrame = null;
    if (sync) {
      released = sync.dispose().catch(error => ctx.log("warn", "隐藏网页视图失败：" + errorText(error)));
      sync = null;
    }
    return released;
  }

  async function bindBrowserMount() {
    const view = state.view;
    const host = mount.mountHost;
    if (!view || !host || mount.disposed) return;
    const epoch = ++bindingEpoch;
    await released;
    if (epoch !== bindingEpoch || mount.disposed || state.view !== view || mount.mountHost !== host) return;
    sync = createBrowserSync({ view, getRect: () => rectOf(el.viewport), isCovered: obscuring });
    scheduleSync();
  }

  function disposeBrowser() {
    const view = state.view;
    state.view = null;
    viewNavSubscription?.dispose?.();
    viewNavSubscription = null;
    viewLauncher.clear();
    void unbindBrowserMount().then(() => view?.close()).catch(error => ctx.log("warn", "关闭网页视图失败：" + errorText(error)));
  }

  const viewLauncher = createViewLauncher({
    defaultUrl: webUrl,
    open: async targetUrl => {
      const view = await browser.open("planner-web", targetUrl);
      if (mount.disposed) {
        await view.close().catch(() => {});
        return null;
      }
      return view;
    },
    onOpen: (view, targetUrl) => {
      state.view = view;
      state.viewUrl = view.url || targetUrl;
      viewNavSubscription?.dispose?.();
      viewNavSubscription = typeof view.onNavigate === "function"
        ? view.onNavigate(nextUrl => { syncViewUrl(nextUrl); })
        : null;
      void bindBrowserMount();
      if (el.fallback) el.fallback.hidden = true;
      if (el.webStatus) el.webStatus.textContent = "";
      scheduleSync();
    },
    onError: error => {
      showFallback("内嵌网页无法打开：" + errorText(error) + "。可以先在系统浏览器里打开并登录，再用“粘贴内容导入”。");
      actions.renderToolbar();
    },
  });

  function webUrl() {
    return normalizeUrl(state.viewUrl) || normalizeUrl(state.lastWebUrl) || state.sites[0]?.url || DEFAULT_SITES[0].url;
  }

  function obscuring() {
    const { document } = app;
    const { panelVisible } = actions;
    if (!mount.root || !mount.root.isConnected) return true;
    // A closed panel leaves the mount in the DOM but hidden; the OS-level view
    // must not stay on screen above whatever the host shows instead.
    if (document.hidden || !panelVisible()) return true;
    if (state.source !== "web") return true;
    if (state.preview) return true;
    if (state.pickOpen) return true;
    if (el.menu && !el.menu.hidden) return true;
    if (el.fillChoice && !el.fillChoice.hidden) return true;
    if (el.sessionPicker && !el.sessionPicker.hidden) return true;
    if (document.querySelector(".settings-dialog, dialog[open], .ekd-session-picker[open]")) return true;
    return false;
  }

  function rectOf(element) {
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    if (!rect || rect.width <= 2 || rect.height <= 2) return null;
    return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
  }

  function scheduleSync() {
    const { window } = app;
    if (!sync || !window || mount.syncFrame !== null) return;
    mount.syncFrame = -1;
    const frame = window.requestAnimationFrame(() => {
      mount.syncFrame = null;
      if (!sync) return;
      sync.apply().catch(error => ctx.log("warn", "网页视图同步失败：" + errorText(error)));
    });
    if (mount.syncFrame !== null) mount.syncFrame = frame;
  }

  function syncViewUrl(rawUrl) {
    const { resetFillUi, persist, renderToolbar } = actions;
    const url = normalizeUrl(rawUrl);
    if (!url || url === state.viewUrl) return false;
    state.viewUrl = url;
    state.lastWebUrl = url;
    if (state.pendingFill || state.fillInFlight || (el.sessionPicker && !el.sessionPicker.hidden)) resetFillUi();
    void persist(STORAGE_KEYS.lastWeb, url);
    renderToolbar();
    return true;
  }

  async function ensureView(initialUrl = "") {
    if (state.view) return state.view;
    if (!browser) {
      showFallback("当前宿主没有提供网页视图能力（browser:view），无法在内嵌页面里登录。");
      return null;
    }
    return viewLauncher.ensure(initialUrl);
  }

  function showFallback(text) {
    if (!el.fallback) return;
    el.fallback.hidden = false;
    el.fallbackText.textContent = text;
  }

  async function navigate(raw) {
    const { setStatus, renderToolbar, persist } = actions;
    const url = normalizeUrl(raw);
    if (!url) {
      setStatus("地址必须是完整的 http 或 https 链接", true);
      return;
    }
    if (!browser) {
      showFallback("当前宿主没有提供网页视图能力（browser:view），无法在内嵌页面里登录。");
      return;
    }
    state.busy = "navigate";
    renderToolbar();
    try {
      const view = await viewLauncher.openTo(url);
      if (!view) return;
      if (el.fallback) el.fallback.hidden = true;
      state.viewUrl = url;
      state.lastWebUrl = url;
      await persist(STORAGE_KEYS.lastWeb, url);
      renderToolbar();
      scheduleSync();
      setStatus("已打开 " + new URL(url).hostname);
    } catch (error) {
      setStatus("打开失败：" + errorText(error), true);
    } finally {
      state.busy = "";
      renderToolbar();
    }
  }

  async function pageAction(kind, label) {
    const { setStatus } = actions;
    if (!state.view) {
      setStatus("网页视图还没有打开", true);
      return;
    }
    try {
      const result = await runPageAction(state.view, kind);
      await refreshCurrentUrl();
      if (result.moved === false) setStatus("没有可返回的历史页面");
      else setStatus(label + "完成");
    } catch (error) {
      setStatus(label + "失败：" + errorText(error), true);
    }
  }

  async function openExternal() {
    const { setStatus } = actions;
    if (!state.view) {
      setStatus("先打开网页再在系统浏览器里打开。", true);
      return;
    }
    try {
      await runPageAction(state.view, "external");
      setStatus("已在系统浏览器打开当前页面");
    } catch (error) {
      setStatus("打开系统浏览器失败：" + errorText(error), true);
    }
  }

  async function popOut() {
    const { setMenuOpen, setStatus } = actions;
    setMenuOpen(false);
    try {
      const panelHandle = mount.panelHandle;
      await popoutIntoWindow({ window: windowHost, surface, panel: panelHandle });
      setStatus("已在独立窗口打开规划面板");
    } catch (error) {
      setStatus("弹出窗口失败：" + errorText(error), true);
    }
  }

  async function closePopout() {
    const { setMenuOpen, setStatus } = actions;
    setMenuOpen(false);
    try {
      await closePopoutWindow({ window: windowHost, surface });
    } catch (error) {
      setStatus("关闭窗口失败：" + errorText(error), true);
    }
  }

  async function refreshCurrentUrl() {
    const { persist, renderToolbar } = actions;
    if (!state.view) return;
    try {
      const current = await state.view.adapter(CURRENT_URL_SOURCE, {});
      const url = normalizeUrl(current);
      if (url && url !== state.viewUrl) {
        state.viewUrl = url;
        state.lastWebUrl = url;
        await persist(STORAGE_KEYS.lastWeb, url);
        renderToolbar();
      }
    } catch {
      /* 页面跳转中的地址读取失败不影响其余操作 */
    }
  }

  return { rectOf, scheduleSync, ensureView, navigate, pageAction, openExternal, popOut, closePopout, refreshCurrentUrl, viewLauncher, bindBrowserMount, unbindBrowserMount, disposeBrowser };
}

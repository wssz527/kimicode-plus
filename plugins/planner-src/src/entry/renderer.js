import { createWebPane } from '../ui/web-pane.js';
import { createLocalPane } from '../ui/local-pane.js';
import { createPreviewPane } from '../ui/preview.js';
import { createThreadState } from '../state/thread.js';
import { createWebSummary } from '../state/web-summary.js';
import { createPersistence } from '../state/drafts.js';
import { createPanelBrowser } from '../services/browser-sync.js';
import STYLE from '../styles/planner.css';
import { planOptions } from '../model/plan.js';
import { createDom, shouldCloseMenuOnInteraction } from '../ui/dom.js';
import { DEFAULT_SITES } from '../services/site-adapters.js';
import { errorText } from '../services/planner-api.js';

export * from '../services/site-adapters.js';
export * from '../state/web-summary.js';
export * from '../model/handoff.js';
export * from '../model/plan.js';
export * from '../model/markdown.js';
export * from '../services/planner-api.js';
export * from '../services/browser-sync.js';
export * from '../state/drafts.js';
export { localRunLocked, threadCanContinue, createPlannerConfigQueue } from '../state/thread.js';
export * from '../ui/dom.js';

// 规划插件 · 预装，默认关闭
//
// 一个“规划”入口：右侧面板里切换网页来源与本地来源，结果经可编辑预览交接
// 给 Code 会话。网页视图、规划线程与交接都由宿主 v2 接口提供，本插件只编排
// 界面和请求，不直接访问核心私有通道。
//
// 本文件必须保持单文件：插件 loader 以 blob URL 导入，相对 import 无法解析。
// 纯函数单独导出，供 Node 测试读取真实文件后按 data URL 导入。

export const PLUGIN_ID = "kimicode-plus.planner";

// Official rows are cloned, so the entry carries only the path drawn into the
// official icon slot. The compass is the planner's own mark.
export const PLANNER_ENTRY_ICON = "M12 4a8 8 0 1 0 0 16 8 8 0 1 0 0-16Zm3 5-2 4-4 2 2-4Z";

const STORAGE_KEYS = {
  sites: "planner.sites",
  lastWeb: "planner.lastWebUrl",
  source: "planner.source",
  settings: "planner.settings",
};

const GAPS = {
  directory: "插件接口没有目录选择器，新会话工作目录需要手工输入已存在的路径。",
};

export async function activate(ctx) {
  const pluginId = ctx.plugin?.id || PLUGIN_ID;
  const { storage, planner, handoff, browser, commands, sessions, models: modelsApi } = ctx;
  const supported = feature => !ctx.plugin?.platformLimitations?.some(item => item.feature === feature);
  const webAvailable = supported("browser.view");
  const windowHost = supported("window.popout") ? ctx.window : undefined;
  const surface = ctx.plugin?.surface === "popout" ? "popout" : "host";

  const state = {
    source: webAvailable ? "web" : "local",
    sites: DEFAULT_SITES.map(site => ({ ...site })),
    lastWebUrl: DEFAULT_SITES[0].url,
    drafts: { web: "", local: "" },
    draftStatus: { web: null, local: null },
    view: null,
    viewUrl: "",
    extraction: null,
    selected: new Set(),
    pickOpen: false,
    previewSeq: 0,
    previewDraftSeq: 0,
    preview: null,
    committed: null,
    status: "",
    statusError: false,
    recoverSource: false,
    busy: "",
    fillMode: "summary",
    pendingFill: null,
    fillGeneration: 0,
    fillInFlight: false,
    summarize: {
      busy: false,
      model: "",
      cancel: null,
      seq: 0,
    },
    local: {
      thread: null,
      threads: [],
      showAllThreads: false,
      models: [],
      modelsLoaded: false,
      model: "",
      preset: "review",
      custom: { context: true, skills: false, tools: false, readOnly: true },
      effort: "",
      sourceSessionId: ctx.activeSessionId?.() || "",
      operation: "",
      stopping: false,
      draftRevision: 0,
      selectionGeneration: 0,
      confirmingDelete: "",
      renamingId: "",
      renameDraft: "",
      renameBusy: false,
    },
    handoffModels: [],
    sessions: null,
  };

  const el = {};

  const mount = {
    panelHandle: null,
    mountHost: null,
    shadow: null,
    root: null,
    syncFrame: null,
    sidebarRelease: null,
    panelObserver: null,
    disposed: false,
    threadSubscription: null,
    threadFrame: null,
    cleanup: null,
  };
  const actions = { setStatus, setMenuOpen, applyChrome, renderDraftStatus, renderScope, setSource, panelVisible };
  const app = {
    ctx, pluginId, storage, planner, handoff, browser, commands, sessions, modelsApi,
    webAvailable, windowHost, surface, state, el, mount, STORAGE_KEYS, GAPS, actions,
    get document() { return mount.mountHost?.ownerDocument ?? globalThis.document; },
    get window() { return app.document?.defaultView ?? globalThis.window; },
    get navigator() { return app.window?.navigator; },
    get ResizeObserver() { return app.window?.ResizeObserver; },
    ...createDom(() => app.document),
  };
  const { node, button } = app;
  Object.assign(actions, createPersistence(app));
  const panelBrowser = createPanelBrowser(app);
  Object.assign(actions, panelBrowser, createWebSummary(app), createThreadState(app), createWebPane(app), createLocalPane(app), createPreviewPane(app));
  const {
    resetFillUi, renderToolbar, renderPicker, buildBar, buildWebPane, buildPickPane, renderThread,
    buildLocalPane, buildComposer, renderPreview, buildPreviewPane, openPreview, loadModels, persist,
    flushDrafts, retryDraft, restore, rectOf, scheduleSync, ensureView, refreshCurrentUrl, viewLauncher,
    bindBrowserMount, unbindBrowserMount, disposeBrowser,
  } = actions;

  function setStatus(text, isError = false, recoverSource = false) {
    state.status = String(text || "");
    state.statusError = Boolean(isError) && Boolean(text);
    state.recoverSource = recoverSource;
    if (!el.banner) return;
    el.banner.hidden = !state.status;
    el.banner.classList.toggle("is-error", state.statusError);
    el.bannerText.textContent = state.status;
    el.changeSource.hidden = !recoverSource || !webAvailable;
    scheduleSync();
  }

  function renderScope() {
    if (!el.scope) return;
    const source = state.preview?.from || state.source;
    const canWrite = source === "local" && !planOptions(state.local.preset, state.local.custom).readOnly;
    el.scope.textContent = source === "example" ? "示例 · 仅供预览" : (source === "web" ? "网页来源" : "本地来源") + " · " + (canWrite ? "允许改动（需审批）" : "仅讨论");
    el.scope.classList.toggle("allows-changes", canWrite);
  }

  function renderDraftStatus() {
    if (!el.draftIssue) return;
    const source = state.preview?.from === "web" ? "web" : state.source;
    const issue = state.draftStatus[source];
    el.draftIssue.hidden = !issue;
    if (!issue) return;
    const label = source === "web" ? "网页草稿" : "本地草稿";
    const detail = issue.omitted ? `（第 ${issue.kept + 1}–${issue.kept + issue.omitted} 字符，${issue.originalBytes - issue.bytes} 字节）` : "";
    el.draftIssueText.textContent = issue.error
      ? label + " · " + issue.error + (detail ? " · 此范围超出保存上限" + detail : "")
      : `${label}已保存前 ${issue.kept} 个字符（${issue.bytes} 字节），末尾${detail}仅保留在当前面板。`;
    el.retryDraft.hidden = !issue.error;
    scheduleSync();
  }

  function setMenuOpen(open) {
    if (!el.menu) return;
    const next = Boolean(open);
    el.menu.hidden = !next;
    if (el.moreBtn) el.moreBtn.setAttribute("aria-expanded", String(next));
  }

  function applyChrome() {
    for (const [name, target] of Object.entries(el.sourceButtons || {})) {
      target.setAttribute("aria-pressed", String(state.source === name));
    }
    if (el.webPane) el.webPane.hidden = state.source !== "web" || state.pickOpen || Boolean(state.preview);
    if (el.localPane) el.localPane.hidden = state.source !== "local" || state.pickOpen || Boolean(state.preview);
    if (el.pickPane) el.pickPane.hidden = !state.pickOpen;
    if (el.previewPane) el.previewPane.hidden = !state.preview;
    if (el.webTools) el.webTools.hidden = state.source !== "web";
    if (el.localTools) el.localTools.hidden = state.source !== "local";
    if (el.composer) el.composer.hidden = state.source !== "local" || state.pickOpen || Boolean(state.preview);
    if (el.webDraft) {
      const has = Boolean(state.drafts.web.trim());
      el.webDraft.hidden = !has || state.source !== "web" || state.pickOpen || Boolean(state.preview);
      el.webDraftResume.disabled = !has;
      el.webDraftClear.disabled = !has;
      el.webDraftText.textContent = has ? "网页草稿 · " + state.drafts.web.length + " 字符" : "";
    }
    if (el.guide) el.guide.hidden = Boolean(state.preview || state.pickOpen);
    renderScope();
    renderDraftStatus();
    scheduleSync();
  }

  function renderRoot() {
    mount.root = node("div", "ekd-p");
    mount.root.append(buildBar());
    const guide = node("div", "ekd-guide");
    el.guide = guide;
    const example = button("预览示例方案", "ekd-outline");
    example.addEventListener("click", () => openPreview(
      "## 目标与范围\n让新成员能在五分钟内运行项目。\n\n## 实施步骤\n1. 核对启动命令与依赖。\n2. 补充快速开始和常见错误。\n\n## 验证步骤\n在干净目录运行启动命令，确认页面可打开。",
      "example",
    ));
    guide.append(node("span", "", "先理清方案，再把确认过的计划发给执行对话"), example);
    el.scope = node("div", "ekd-scope");
    el.banner = node("div", "ekd-banner");
    el.bannerText = node("span");
    el.bannerText.setAttribute("role", "status");
    el.changeSource = button("换来源", "ekd-outline");
    el.changeSource.addEventListener("click", () => {
      setStatus("");
      setSource(state.source === "web" ? "local" : "web");
    });
    el.banner.append(el.bannerText, el.changeSource);
    el.draftIssue = node("div", "ekd-banner");
    el.draftIssueText = node("span");
    el.draftIssueText.setAttribute("role", "status");
    el.retryDraft = button("重试保存", "ekd-outline");
    el.retryDraft.addEventListener("click", () => retryDraft(state.preview?.from === "web" ? "web" : state.source));
    el.draftIssue.append(el.draftIssueText, el.retryDraft);
    mount.root.append(guide, el.scope, el.banner, el.draftIssue);
    setStatus(state.status, state.statusError, state.recoverSource);
    const body = node("div", "ekd-body");
    body.append(buildWebPane(), buildLocalPane(), buildPickPane(), buildPreviewPane());
    mount.root.append(body, buildComposer());
    renderToolbar();
    renderThread();
    renderPicker();
    renderPreview();
    applyChrome();
  }

  // --- lifecycle -----------------------------------------------------------
  function setSource(source) {
    if (source !== "local" && (source !== "web" || !webAvailable)) return;
    if (state.source === source) {
      applyChrome();
      return;
    }
    flushDrafts();
    resetFillUi();
    state.source = source;
    if (state.preview && !state.preview.committing) {
      state.preview = null;
      state.committed = null;
      state.previewSeq++;
    }
    state.pickOpen = false;
    setMenuOpen(false);
    void persist(STORAGE_KEYS.source, source);
    if (source === "web") {
      viewLauncher.resetAutoFailure();
      void ensureView().then(() => renderToolbar());
    } else {
      if (el.draft) el.draft.value = state.drafts.local;
      refreshModels();
    }
    applyChrome();
  }

  function panelVisible() {
    if (!mount.mountHost || !mount.mountHost.isConnected) return false;
    // The right-panel host toggles `hidden` on the container it handed us when
    // another tab becomes active or the tab is closed.
    if (mount.mountHost.hidden) return false;
    return Boolean(rectOf(mount.mountHost));
  }

  function panelStateChanged() {
    const visible = panelVisible();
    if (visible && !mount.sidebarRelease && ctx.layout) mount.sidebarRelease = ctx.layout.acquireSidebarCollapse();
    if (!visible && mount.sidebarRelease) {
      mount.sidebarRelease.dispose();
      mount.sidebarRelease = null;
    }
    if (!visible) {
      flushDrafts();
      if (state.pendingFill || state.fillInFlight || (el.sessionPicker && !el.sessionPicker.hidden)) resetFillUi();
    }
    if (visible) {
      if (!state.view && !viewLauncher.pending && !viewLauncher.autoFailed && state.source === "web") {
        void ensureView().then(() => renderToolbar());
      } else if (state.view && state.source === "web" && typeof state.view.onNavigate !== "function") {
        void refreshCurrentUrl();
      }
      if (!state.local.models.length) {
        void loadModels().then(() => renderThread()).catch(error => setStatus("读取模型失败：" + errorText(error), true));
      }
      renderToolbar();
    }
    scheduleSync();
  }

  const modelEvents = ["ekd:official-config-changed", "ekd:config-saved", "ekd:account-switched"];
  function refreshModels() {
    state.handoffModels = [];
    void loadModels({ force: true }).then(() => renderThread()).catch(error => setStatus("读取模型失败：" + errorText(error), true));
    renderThread();
  }

  function observePanel() {
    const { ResizeObserver, window, document } = app;
    if (!mount.mountHost) return;
    if (typeof ResizeObserver !== "undefined") {
      mount.panelObserver = new ResizeObserver(() => panelStateChanged());
      mount.panelObserver.observe(mount.mountHost);
      if (mount.mountHost.parentElement) mount.panelObserver.observe(mount.mountHost.parentElement);
      if (el.viewport) mount.panelObserver.observe(el.viewport);
    }
    for (const name of modelEvents) window.addEventListener(name, refreshModels);
    window.addEventListener("resize", scheduleSync);
    document.addEventListener("visibilitychange", scheduleSync);
    // The host's settings sheet and pickers are Vue nodes the plugin must not
    // observe globally (PLUGINS.md: one host-owned decoration observer). They
    // open and close on user interaction, so re-check the layer on interaction
    // and on focus changes instead of watching the whole document.
    document.addEventListener("pointerdown", onHostInteraction, true);
    document.addEventListener("focusin", onHostInteraction, true);
    document.addEventListener("keydown", onHostInteraction, true);
  }

  function onHostInteraction(event) {
    if (!mount.mountHost) return;
    if (shouldCloseMenuOnInteraction(event, el.menu, el.moreBtn)) {
      if (event?.type === "keydown" && event.key === "Escape") {
        event.stopPropagation?.();
        el.moreBtn?.focus?.();
      }
      setMenuOpen(false);
    }
    scheduleSync();
  }

  function releasePanelObservers() {
    const { window, document } = app;
    mount.panelObserver?.disconnect();
    mount.panelObserver = null;
    for (const name of modelEvents) window?.removeEventListener(name, refreshModels);
    window?.removeEventListener("resize", scheduleSync);
    document?.removeEventListener("visibilitychange", scheduleSync);
    document?.removeEventListener("pointerdown", onHostInteraction, true);
    document?.removeEventListener("focusin", onHostInteraction, true);
    document?.removeEventListener("keydown", onHostInteraction, true);
  }

  ctx.onDispose(() => {
    mount.disposed = true;
    state.summarize.seq++;
    const pendingSummarizeCancel = state.summarize.cancel;
    state.summarize.cancel = null;
    state.summarize.busy = false;
    if (typeof pendingSummarizeCancel === "function") {
      void pendingSummarizeCancel().catch(() => {});
    }
    flushDrafts();
    mount.cleanup?.();
    mount.threadSubscription?.dispose();
    mount.threadSubscription = null;
    disposeBrowser();
  });

  await restore();
  if (mount.disposed) return;

  if (ctx.entry) {
    ctx.entry.add({
      id: "planner",
      title: "规划",
      icon: PLANNER_ENTRY_ICON,
      open: () => {
        if (!mount.panelHandle) {
          setStatus("右侧面板尚未就绪，请稍后再试。", true);
          return;
        }
        mount.panelHandle.open();
        panelStateChanged();
      },
    });
  }

  if (!ctx.rightPanel) {
    ctx.log("warn", "规划插件没有获得右侧面板能力（ui:right-panel），面板不会出现。");
    return { status: "degraded" };
  }

  mount.panelHandle = ctx.rightPanel.mount({
    title: "规划",
    render: element => {
      mount.cleanup?.();
      mount.mountHost = element;
      const { document } = app;
      const host = document.createElement("div");
      host.setAttribute("data-ekdp-thinking-root", "");
      const applyTheme = (theme) => {
        const scheme = theme?.scheme === "dark" ? "dark" : "light";
        host.dataset.ekdpScheme = scheme;
        host.dataset.colorScheme = scheme;
      };
      applyTheme(ctx.ui?.theme?.());
      const themeSub = ctx.ui?.onThemeChange?.(applyTheme);
      host.style.cssText = "display:flex;flex-direction:column;flex:1 1 auto;min-height:0;min-width:0;height:100%";
      mount.shadow = host.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent = STYLE;
      mount.shadow.append(style);
      element.append(host);
      renderRoot();
      mount.shadow.append(mount.root);
      observePanel();
      void bindBrowserMount();
      panelStateChanged();
      const cleanup = () => {
        if (mount.cleanup !== cleanup) return;
        mount.cleanup = null;
        themeSub?.dispose?.();
        flushDrafts();
        resetFillUi();
        releasePanelObservers();
        actions.invalidateModels();
        state.handoffModels = [];
        mount.sidebarRelease?.dispose();
        mount.sidebarRelease = null;
        void unbindBrowserMount();
        if (mount.threadFrame !== null) app.window?.cancelAnimationFrame(mount.threadFrame);
        mount.threadFrame = null;
        host.remove();
        mount.root = null;
        mount.shadow = null;
        mount.mountHost = null;
        for (const key of Object.keys(el)) delete el[key];
      };
      mount.cleanup = cleanup;
      return cleanup;
    },
  });


  return {
    status: "active",
    panel() {
      return { open: () => mount.panelHandle?.open(), close: () => mount.panelHandle?.close(), open_: Boolean(mount.panelHandle?.open_) };
    },
  };
}

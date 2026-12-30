import css from "../styles/relay.css";
import { BUILTIN_TEMPLATES, normalizeTemplate } from "../model/templates.js";
import { COMMAND_COCKPIT_RECEIVE_RELAY, COMMAND_STATUS_SNAPSHOT, buildRelayStatusSnapshot, relaySnapshotSignature } from "../model/cockpit-snapshot.js";
import { deepClone, errorText, formatDuration } from "../model/text.js";
import { createDelivery } from "../services/delivery.js";
import { createSessionServices, createStageTracker } from "../services/sessions.js";
import { createRelayStorage, GUIDE_KEY, HISTORY_KEY } from "../services/storage.js";
import { createStore } from "../state/store.js";
import { appendRunLog, createRunEngine } from "../state/engine.js";
import { createResumeFlow } from "../state/resume.js";
import { createBuilderView } from "../ui/builder.js";
import { BACK_ICON, HELP_ICON, REFRESH_ICON, RELAY_ICON, el, makeSvg, replacePreservingView } from "../ui/dom.js";
import { createHistoryView } from "../ui/history.js";
import { renderOnboardingGuide } from "../ui/onboarding.js";
import { createRightPanel } from "../ui/right-panel.js";
import { createRunnerView } from "../ui/runner.js";
import { createTimelineView } from "../ui/timeline.js";

export { PLUGIN_ID, RELAY_ICON } from "../ui/dom.js";
export { EXAMPLE_GOALS, BUILTIN_TEMPLATES, GATE_MODES, TARGET_MODES, HANDOFF_MODES, PROMPT_VARIABLES, STAGE_STATUS_META, RUN_STATUS_META, normalizeStage, normalizeTemplate, validateTemplate, renderTemplatePrompt } from "../model/templates.js";
export { formatDuration, truncateText, truncateUtf8Bytes } from "../model/text.js";
export { formatModelOptionLabel, recommendStageModels } from "../model/model-match.js";
export { extractBaseline, extractStageOutcome, hasIdentifierConflict, indexSessionMessages, newBaselineSnapshot, promptSignatureOf, promptPrefixSignatureOf } from "../model/attribution.js";
export { buildHandoffPackage, formatHandoffPackage, prepareStagePrompt, resolvePrevCompletedRefs } from "../model/handoff-package.js";
export { serializeRunShards, splitAndBudgetDraft, jsonByteLength } from "../model/storage-budget.js";
export { createRelayStorage, DRAFT_KEY, DRAFT_TEMPLATE_KEY } from "../services/storage.js";
export { WAIT_CHUNK_MS, hasPendingInteractions, isSessionBusy } from "../services/sessions.js";
export { evaluateGateDecision } from "../state/gates.js";
export { completeStageResult } from "../state/engine.js";
export { findResumePoint, interruptUnfinishedRun } from "../state/resume.js";
export { COMMAND_STATUS_SNAPSHOT, COMMAND_COCKPIT_RECEIVE_RELAY, buildRelayStatusSnapshot, relaySnapshotSignature } from "../model/cockpit-snapshot.js";

const COMMAND = "kimicode-plus.relay.open";

export async function activate(ctx) {
  let mainHandle = null;
  let mainElement = null;
  let panelHandle = null;
  let elapsedTimer = null;
  let lastPushedRelaySig = "";
  const surfaceDraws = new Set();
  const surfaceHosts = new Set();
  const activeSession = () => ctx.sessions?.activeId?.() || ctx.activeSessionId?.() || "";
  const primaryTemplate = BUILTIN_TEMPLATES[0];
  const state = {
    disposed: false, loading: true, activeTab: "builder", notice: "", error: "", storageWarning: "",
    models: [], sessions: [], activeSessionId: activeSession(),
    templates: BUILTIN_TEMPLATES.map(template => normalizeTemplate(deepClone(template))),
    selectedTemplateId: primaryTemplate.id, editingTemplate: normalizeTemplate(deepClone(primaryTemplate)),
    selectedStageIndex: 0, templateDirty: false, draftGoal: "", draftCwd: "", draftBaseSessionId: "",
    historyIndex: [], runCache: new Map(), currentRun: null, activeController: null, activeHistoryId: "", viewingRunId: "",
    gateHandoffDraft: null, gateNoteDraft: "", gateSessionDraft: "", rightQuickTemplateId: primaryTemplate.id, rightQuickGoal: "",
    guideDismissed: false, advancedOpen: false, goalHighlight: false,
  };

  function pushCockpitRelaySnapshot(forceEmpty = false) {
    if (typeof ctx.commands?.invoke !== "function") return;
    const snapshot = buildRelayStatusSnapshot(forceEmpty ? null : state.currentRun);
    const sig = relaySnapshotSignature(snapshot);
    if (!forceEmpty && sig === lastPushedRelaySig) return;
    lastPushedRelaySig = sig;
    try {
      void Promise.resolve(ctx.commands.invoke(COMMAND_COCKPIT_RECEIVE_RELAY, snapshot)).catch(() => {
        if (!forceEmpty && lastPushedRelaySig === sig) lastPushedRelaySig = "";
      });
    } catch {
      if (!forceEmpty && lastPushedRelaySig === sig) lastPushedRelaySig = "";
    }
  }

  function notify(scope = "all") {
    if (state.disposed) return;
    pushCockpitRelaySnapshot(false);
    const ticking = state.activeController && state.currentRun?.status === "running";
    if (ticking && !elapsedTimer) elapsedTimer = setInterval(() => {
      for (const host of surfaceHosts) {
        if (!host.isConnected || host.closest("[hidden]")) continue;
        for (const node of host.querySelectorAll("[data-rl-elapsed-start]")) {
          const started = Number(node.getAttribute("data-rl-elapsed-start"));
          if (started) node.textContent = formatDuration(Math.max(0, Date.now() - started));
        }
      }
    }, 1000);
    if (!ticking && elapsedTimer) { clearInterval(elapsedTimer); elapsedTimer = null; }
    for (const listener of surfaceDraws) {
      try { listener(scope); }
      catch (error) { ctx.log?.("warn", `渲染任务接力失败：${errorText(error)}`); }
    }
  }

  const storage = createRelayStorage(ctx, state, notify);
  const persistDraft = () => {
    if (state.loading) return;
    storage.scheduleDraft({
      selectedTemplateId: state.selectedTemplateId,
      editingTemplate: state.templateDirty ? state.editingTemplate : null,
      draftGoal: state.draftGoal, draftCwd: state.draftCwd, draftBaseSessionId: state.draftBaseSessionId,
      rightQuickTemplateId: state.rightQuickTemplateId, rightQuickGoal: state.rightQuickGoal,
    });
  };
  const store = createStore({ ctx, state, notify, persistDraft, persistTemplates: storage.persistTemplates });
  const services = createSessionServices({ ctx, isDisposed: () => state.disposed });
  const delivery = createDelivery({ ctx, state, refreshEnvironment: store.refreshEnvironment, persistRun: storage.persistRun, ...services, appendRunLog });
  const recovery = createResumeFlow({ state, notify, ...storage, ...delivery, appendRunLog });
  const waitForStageCompletion = createStageTracker({ ctx, isDisposed: () => state.disposed, ...services, notify, appendRunLog });
  const engine = createRunEngine({ state, notify, ...services, ...storage, ...delivery, ...recovery, ...store, waitForStageCompletion });
  const timeline = createTimelineView({ state, openTargetSession });
  const runner = createRunnerView({ state, notify, ...engine, ...store, ...timeline, openTargetSession, openMainArea, setTab });
  const history = createHistoryView({ state, notify, ...store, ...storage, persistDraft, setTab });
  const { renderBuilderView } = createBuilderView({
    ctx, state, notify, ...store, ...engine, persistDraft,
    renderOnboardingGuide: (doc, applyExampleGoal) => renderOnboardingGuide(doc, { applyExampleGoal, setGuideDismissed }),
  });
  const { renderRightPanel } = createRightPanel({
    ctx, state, surfaceDraws, surfaceHosts, applyThemeToHost, openMainArea, notify, setGuideDismissed,
    persistDraft, ...store, ...engine, ...storage, ...runner, ...timeline,
  });

  function setGuideDismissed(dismissed) {
    state.guideDismissed = dismissed;
    void storage.setPreference(GUIDE_KEY, dismissed);
    notify("builder");
  }

  async function hydrate() {
    const [templates, draft, index, guide] = await Promise.all([
      storage.loadTemplates(), storage.loadDraft(), storage.readPreference(HISTORY_KEY), storage.readPreference(GUIDE_KEY),
    ]);
    if (state.disposed) return;
    state.templates = store.mergeLoadedTemplates(templates);
    state.guideDismissed = guide === true;
    const fields = ["draftGoal", "draftCwd", "draftBaseSessionId", "rightQuickGoal"];
    for (const field of fields) if (typeof draft?.[field] === "string") state[field] = draft[field];
    store.selectTemplate(draft?.selectedTemplateId || primaryTemplate.id);
    if (draft?.editingTemplate?.id === state.selectedTemplateId) {
      state.editingTemplate = normalizeTemplate(draft.editingTemplate);
      state.templateDirty = true;
    }
    if (state.templates.some(template => template.id === draft?.rightQuickTemplateId)) state.rightQuickTemplateId = draft.rightQuickTemplateId;
    if (Array.isArray(index)) state.historyIndex = index.filter(item => item?.id);
    await recovery.recoverHistory();
    if (state.disposed) return;
    state.loading = false;
    notify("all");
  }

  function setTab(tab) {
    if (state.activeTab !== tab) void storage.flushDraft();
    state.activeTab = tab;
    notify("all");
  }

  function applyThemeToHost(host, theme = ctx.ui?.theme?.()) {
    const scheme = theme?.scheme === "dark" ? "dark" : "light";
    host.dataset.ekdpScheme = scheme;
    host.dataset.colorScheme = scheme;
  }

  function renderMainArea(element) {
    const doc = element.ownerDocument;
    const host = el(doc, "div", { class: "ekdp-relay-host" });
    const style = el(doc, "style", { text: css });
    const shell = el(doc, "div", { class: "rl-shell ekdp-p-root" });
    const head = el(doc, "header", { class: "rl-head" });
    const tabs = el(doc, "nav", { class: "rl-tabs", "aria-label": "任务接力页面" });
    const feedback = el(doc, "div", { class: "rl-feedback" });
    const contents = el(doc, "div", { class: "rl-body-inner" });
    const body = el(doc, "div", { class: "rl-body" }, [feedback, contents]);
    shell.append(head, tabs, body);
    host.append(style, shell);
    element.append(host);
    surfaceHosts.add(host);
    applyThemeToHost(host);
    let lastTab = "";
    let builderKey = "";
    let runnerKey = "";
    let chromeKey = "";
    let feedbackKey = "";
    let composing = false;
    let deferredBuilder = false;
    const nav = [ ["builder", "发起接力"], ["runner", "运行监控"], ["history", "历史记录"] ];
    const tabButtons = nav.map(([id, label]) => el(doc, "button", { type: "button", class: "rl-tab", text: label, onClick: () => setTab(id) }));
    tabs.append(...tabButtons);

    function updateChrome() {
      const count = state.models.length;
      const key = `${state.guideDismissed}:${count}:${Boolean(state.activeController)}`;
      if (key !== chromeKey) {
        chromeKey = key;
        head.replaceChildren(el(doc, "div", { class: "rl-head-main" }, [
          el(doc, "div", { class: "rl-head-title-row" }, [makeSvg(doc, RELAY_ICON, 16), el(doc, "h2", { class: "rl-title", text: "任务接力" })]),
          state.guideDismissed ? el(doc, "p", { class: "rl-subtitle", text: "同一个目标，按顺序拆给多个独立对话或不同模型接力完成。" }) : null,
        ]), el(doc, "div", { class: "rl-head-actions" }, [
          el(doc, "button", { type: "button", class: "rl-btn quiet", "aria-expanded": String(!state.guideDismissed), onClick: () => { setTab("builder"); setGuideDismissed(!state.guideDismissed); } }, [makeSvg(doc, HELP_ICON, 13), state.guideDismissed ? "展开使用说明" : "收起说明"]),
          el(doc, "button", { type: "button", class: "rl-btn", onClick: () => void store.refreshEnvironment() }, [makeSvg(doc, REFRESH_ICON, 13), "刷新模型"]),
          el(doc, "button", { type: "button", class: "rl-btn quiet", onClick: closeMainArea }, [makeSvg(doc, BACK_ICON, 13), "返回聊天"]),
        ]));
      }
      for (let i = 0; i < nav.length; i += 1) tabButtons[i].setAttribute("aria-selected", String(nav[i][0] === state.activeTab));
    }

    function updateFeedback() {
      const key = JSON.stringify([state.error, state.storageWarning, state.notice]);
      if (key === feedbackKey) return;
      feedbackKey = key;
      feedback.replaceChildren(...[
        state.storageWarning && el(doc, "div", { class: "rl-banner warn", role: "alert", text: state.storageWarning }),
        state.error && el(doc, "div", { class: "rl-banner error", role: "alert", text: state.error }),
        state.notice && el(doc, "div", { class: "rl-banner ok", role: "status", text: state.notice }),
      ].filter(Boolean));
      feedback.hidden = !feedback.children.length;
    }

    function draw(scope) {
      if (state.disposed) return;
      updateChrome();
      updateFeedback();
      const changedTab = lastTab !== state.activeTab;
      if (!changedTab && scope === "notice") return;
      if (!changedTab && state.activeTab === "builder" && (scope === "runner" || scope === "history")) return;
      if (!changedTab && state.activeTab === "runner" && (scope === "history" || scope === "builder")) return;
      if (!changedTab && state.activeTab === "history" && scope === "runner") return;
      if (!changedTab && state.activeTab === "builder" && (composing || scope === "env" && contents.contains(doc.activeElement))) {
        deferredBuilder = true;
        return;
      }
      const viewedRun = store.getViewedRun();
      const nextRunnerKey = timeline.runnerShape(viewedRun);
      if (!changedTab && scope === "runner" && viewedRun && nextRunnerKey === runnerKey) {
        timeline.updateStageProgress(contents, viewedRun);
        return;
      }
      const nextBuilderKey = JSON.stringify([state.loading, state.guideDismissed, state.selectedTemplateId, Boolean(state.activeController)]);
      if (!changedTab && state.activeTab === "builder" && scope === "all" && builderKey === nextBuilderKey) return;
      lastTab = state.activeTab;
      runnerKey = nextRunnerKey;
      builderKey = nextBuilderKey;
      const nodes = state.loading ? [el(doc, "div", { class: "rl-banner", role: "status", text: "正在加载接力流程与历史记录…" })]
        : state.activeTab === "builder" ? renderBuilderView(doc)
          : state.activeTab === "runner" ? runner.renderRunnerView(doc, viewedRun) : history.renderHistoryView(doc);
      const unchanged = nodes.length === contents.children.length && nodes.every((node, i) => node === contents.children[i]);
      if (!unchanged) replacePreservingView(contents, nodes);
      if (changedTab) body.scrollTop = 0;
    }
    contents.addEventListener("compositionstart", () => { composing = true; });
    contents.addEventListener("compositionend", () => { composing = false; });
    contents.addEventListener("focusout", () => {
      if (!deferredBuilder) return;
      deferredBuilder = false;
      queueMicrotask(() => { if (surfaceDraws.has(draw) && !contents.contains(doc.activeElement)) draw("builder"); });
    });
    surfaceDraws.add(draw);
    draw("all");
    return () => {
      void storage.flushDraft();
      surfaceDraws.delete(draw);
      surfaceHosts.delete(host);
      host.remove();
    };
  }

  function closeMainArea() {
    void storage.flushDraft();
    const handle = mainHandle;
    mainHandle = null;
    mainElement = null;
    handle?.dispose?.();
  }

  function openMainArea(initialTab) {
    if (state.disposed || !ctx.mainArea) return;
    if (initialTab) setTab(initialTab);
    if (mainElement && !mainElement.isConnected) mainHandle = null;
    if (!mainHandle) {
      mainHandle = ctx.mainArea.mount({ mode: "page", render: element => {
        mainElement = element;
        const cleanup = renderMainArea(element);
        return () => { if (mainElement === element) { mainElement = null; mainHandle = null; } cleanup(); };
      } });
    }
    void store.refreshEnvironment();
  }

  async function openTargetSession(sessionId) {
    if (!sessionId || state.disposed) return;
    try {
      if (typeof ctx.sessions?.open === "function") await ctx.sessions.open(sessionId);
      else await ctx.core.request("sessions.open", { id: sessionId });
      if (state.disposed) return;
      panelHandle?.open?.();
      closeMainArea();
    } catch (error) {
      if (!state.disposed) { state.error = `打开会话失败：${errorText(error)}`; notify("notice"); }
    }
  }

  function openRightPanel() {
    if (state.disposed) return;
    state.activeSessionId = activeSession();
    if (panelHandle) { panelHandle.open(); notify("all"); void store.refreshEnvironment(); }
    else openMainArea("builder");
  }

  function onActiveSessionChange() {
    const id = activeSession();
    if (id && id !== state.activeSessionId && state.activeTab !== "runner") closeMainArea();
    state.activeSessionId = id;
    notify("env");
  }

  const themeSub = ctx.ui?.onThemeChange?.(theme => { for (const host of surfaceHosts) applyThemeToHost(host, theme); });
  globalThis.window?.addEventListener("ekd:active-session", onActiveSessionChange);
  const environmentEvents = ["ekd:attach-changed", "ekd:official-config-changed", "ekd:config-saved", "ekd:account-switched"];
  function invalidateEnvironment() {
    state.models = [];
    notify("env");
    void store.refreshEnvironment();
  }
  for (const name of environmentEvents) globalThis.window?.addEventListener(name, invalidateEnvironment);
  ctx.sidebarNav?.add({ id: "relay-nav", title: "任务接力", icon: RELAY_ICON, open: () => openMainArea() });
  panelHandle = ctx.rightPanel?.mount({ title: "任务接力", render: renderRightPanel });
  ctx.entry?.add({ id: "relay-panel", title: "任务接力", icon: RELAY_ICON, open: openRightPanel });
  void ctx.commands?.register(COMMAND, {
    title: "打开任务接力",
    run: input => {
      const requestedTab = input && typeof input === "object" && ["builder", "runner", "history"].includes(input.tab)
        ? input.tab
        : (state.currentRun ? "runner" : undefined);
      openMainArea(requestedTab);
      return { opened: true, tab: state.activeTab };
    },
  })?.catch(error => {
    if (!state.disposed) ctx.log?.("warn", `注册接力命令失败：${errorText(error)}`);
  });
  void ctx.commands?.register(COMMAND_STATUS_SNAPSHOT, {
    title: "读取当前任务接力状态摘要",
    run: () => buildRelayStatusSnapshot(state.currentRun),
  })?.catch(error => {
    if (!state.disposed) ctx.log?.("warn", `注册接力状态命令失败：${errorText(error)}`);
  });

  function dispose() {
    if (state.disposed) return;
    state.disposed = true;
    pushCockpitRelaySnapshot(true);
    void ctx.commands?.unregister?.(COMMAND)?.catch?.(() => {});
    void ctx.commands?.unregister?.(COMMAND_STATUS_SNAPSHOT)?.catch?.(() => {});
    storage.dispose();
    clearInterval(elapsedTimer);
    state.activeController?.abort("dispose");
    void state.activeController?.cleanupAll();
    state.activeController = null;
    state.currentRun = null;
    state.activeHistoryId = "";
    surfaceDraws.clear();
    surfaceHosts.clear();
    themeSub?.dispose?.();
    globalThis.window?.removeEventListener("ekd:active-session", onActiveSessionChange);
    for (const name of environmentEvents) globalThis.window?.removeEventListener(name, invalidateEnvironment);
    closeMainArea();
    panelHandle?.dispose?.();
    panelHandle = null;
  }
  ctx.onDispose?.(dispose);
  void Promise.all([hydrate(), store.refreshEnvironment()]).catch(error => {
    if (state.disposed) return;
    state.loading = false;
    state.error = `无法完整加载任务接力：${errorText(error)}`;
    notify("all");
  });
  return { status: "active", dispose };
}

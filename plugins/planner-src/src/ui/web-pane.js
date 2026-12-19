import { adapterFor, GENERIC_PAGE_ADAPTER_SOURCE, chooseExtraction, selectPlanningIds, composerFor, COMPOSER_SOURCE, normalizeUrl, removeSite, isPlanningMessage, addSite } from '../services/site-adapters.js';
import { errorText } from '../services/planner-api.js';
import { buildHandoffText, sessionDirectoryLabel, sessionDiff, sessionSummary, fillPlan, verifyDraftFill } from '../model/handoff.js';
import { localRunLocked } from '../state/thread.js';

export function createWebPane(app) {
  const { ctx, sessions, state, el, node, button, webAvailable, iconButton, windowHost, surface, STORAGE_KEYS, GAPS } = app;
  const { actions } = app;
  async function extract(options = {}) {
    const { setStatus, refreshCurrentUrl, setMenuOpen, loadModels, applyChrome, summarizeToPreview } = actions;
    const wantSummarize = Boolean(options && options.summarize);
    if (!state.view) {
      setStatus("先打开网页再提取。", true);
      return;
    }
    if (state.summarize.busy) {
      setStatus("正在进行模型归纳，可先取消归纳或等待完成。", true);
      return;
    }
    state.busy = "extract";
    renderToolbar();
    setStatus("正在按站点规则去噪读取当前页面…");
    await refreshCurrentUrl();
    const adapter = adapterFor(state.viewUrl);
    let answer = null;
    let genericAdapter = null;
    let adapterError = "";
    if (adapter) {
      try {
        answer = await state.view.adapter(adapter.source, { limit: 60 });
      } catch (error) {
        adapterError = errorText(error);
      }
    }
    if (!answer || !Array.isArray(answer.messages) || answer.messages.length === 0) {
      try {
        genericAdapter = await state.view.adapter(GENERIC_PAGE_ADAPTER_SOURCE, { limit: 60 });
      } catch (error) {
        if (!adapterError) adapterError = errorText(error);
      }
    }
    let pageText = "";
    let pageError = "";
    const hasStructured =
      (Array.isArray(answer?.messages) && answer.messages.length > 0) ||
      (Array.isArray(genericAdapter?.messages) && genericAdapter.messages.length > 0);
    if (!hasStructured) {
      try {
        pageText = await state.view.extract();
      } catch (error) {
        pageError = errorText(error);
      }
    }
    const result = chooseExtraction({
      site: adapter?.site || "",
      adapter: answer,
      genericAdapter,
      adapterError,
      pageText,
    });
    state.busy = "";
    renderToolbar();
    if (!result.messages.length) {
      setStatus(result.notice + (pageError ? " 读取正文失败：" + pageError : "") + "。现有草稿已保留。", true, true);
      return;
    }
    state.extraction = result;
    state.selected = selectPlanningIds(result.messages);
    setMenuOpen(false);
    await loadModels().catch(() => []);
    if (!state.summarize.model && state.local.model) {
      state.summarize.model = state.local.model;
    }
    if (wantSummarize) {
      const chosen = selectedMessages();
      const rawText = buildHandoffText(chosen.length ? chosen : result.messages, new Set((chosen.length ? chosen : result.messages).map(item => item.id)), { site: result.site || "" });
      if (!state.summarize.model) {
        state.pickOpen = true;
        renderPicker();
        applyChrome();
        setStatus("当前尚未配置可用归纳模型，已打开去噪提取结果；可直接勾选后点「直接交接所选」。", true);
        return;
      }
      await summarizeToPreview(rawText, { site: result.site || "", fallbackToPicker: true });
      return;
    }
    state.pickOpen = true;
    renderPicker();
    applyChrome();
    setStatus(result.notice, result.mode === "fallback");
  }

  function selectedMessages() {
    return (state.extraction?.messages || []).filter(message => state.selected.has(message.id));
  }

  // --- code to web ---------------------------------------------------------
  function selectedHandoffText() {
    return buildHandoffText(selectedMessages(), state.selected, { site: state.extraction?.site || "" });
  }

  async function loadSessions(force = false) {
    if (state.sessions && !force) return state.sessions;
    const page = await ctx.core.request("sessions.list", {});
    state.sessions = Array.isArray(page?.items) ? page.items : [];
    return state.sessions;
  }

  function resetFillUi() {
    const { scheduleSync } = actions;
    state.fillGeneration++;
    state.pendingFill = null;
    if (el.fillChoice) {
      el.fillChoice.hidden = true;
      el.fillChoice.replaceChildren();
    }
    if (el.sessionPicker) {
      el.sessionPicker.hidden = true;
      el.sessionPickerList.replaceChildren();
    }
    scheduleSync();
  }

  async function pickSessionForFill(mode = state.fillMode) {
    const { setMenuOpen, setStatus, panelVisible, scheduleSync } = actions;
    if (state.fillInFlight) return;
    resetFillUi();
    const generation = state.fillGeneration;
    state.fillMode = mode === "diff" ? "diff" : "summary";
    setMenuOpen(false);
    setStatus("正在读取 Code 会话列表…");
    try {
      const sessions = await loadSessions(true);
      if (generation !== state.fillGeneration || state.source !== "web" || !panelVisible()) return;
      if (!sessions.length) {
        setStatus("还没有可用的 Code 会话。", true);
        return;
      }
      renderSessionPicker(sessions);
      el.sessionPicker.hidden = false;
      scheduleSync();
      setStatus("");
    } catch (error) {
      setStatus("读取会话失败：" + errorText(error), true);
    }
  }

  function renderSessionPicker(sessions) {
    const { setStatus } = actions;
    el.sessionPickerList.replaceChildren();
    const modeNote = state.fillMode === "diff"
      ? "选择要填入网页输入框的 Code 会话 Diff（只读工作区变更与消息片段，经核心脱敏后填入）："
      : "选择要填入网页输入框的 Code 会话（只读摘要，不会改动会话）：";
    const modeRow = node("div", "ekd-row");
    const summaryTab = button("会话摘要", state.fillMode === "summary" ? "ekd-primary" : "");
    summaryTab.setAttribute("aria-pressed", String(state.fillMode === "summary"));
    summaryTab.addEventListener("click", () => {
      state.fillMode = "summary";
      renderSessionPicker(sessions);
    });
    const diffTab = button("工作区 Diff", state.fillMode === "diff" ? "ekd-primary" : "");
    diffTab.setAttribute("aria-pressed", String(state.fillMode === "diff"));
    diffTab.addEventListener("click", () => {
      state.fillMode = "diff";
      renderSessionPicker(sessions);
    });
    modeRow.append(summaryTab, diffTab);
    el.sessionPicker.replaceChildren(modeRow, node("p", "ekd-note", modeNote), el.sessionPickerList);
    for (const session of sessions) {
      const item = button("", "ekd-item");
      item.dataset.sessionId = String(session.id);
      const grow = node("span", "ekd-grow", String(session.title || session.id));
      item.append(grow, node("small", "", sessionDirectoryLabel(session.cwd)));
      item.addEventListener("click", () => void prepareFill(session, state.fillMode));
      el.sessionPickerList.append(item);
    }
    const cancel = button("取消");
    cancel.addEventListener("click", () => {
      resetFillUi();
      setStatus("");
    });
    el.sessionPicker.append(cancel);
  }

  async function prepareFill(session, mode = state.fillMode) {
    const { setStatus, panelVisible, scheduleSync } = actions;
    if (state.fillInFlight) return;
    const kind = mode === "diff" ? "diff" : "summary";
    el.sessionPicker.hidden = true;
    state.fillInFlight = true;
    setStatus(kind === "diff" ? "正在读取会话 Diff 与网页输入框…" : "正在读取会话内容与网页输入框…");
    const generation = state.fillGeneration;
    const view = state.view;
    try {
      if (!view) {
        setStatus("先打开网页再填入内容", true);
        return;
      }
      const composer = composerFor(state.viewUrl);
      if (!composer) {
        setStatus("当前网站没有输入框适配器，无法安全填入。可以复制后手动粘贴。", true);
        return;
      }
      const reading = await view.adapter(COMPOSER_SOURCE, { mode: "read", selectors: composer.inputs });
      if (generation !== state.fillGeneration) return;
      if (!reading?.ok || !reading.ticket || normalizeUrl(reading.url) !== normalizeUrl(state.viewUrl)) {
        setStatus("未能确认当前网页的输入框。请打开对话页，再选择要填入的会话。", true);
        return;
      }
      let fill = null;
      if (kind === "diff") {
        let diffAnswer = null;
        try {
          diffAnswer = await ctx.core.request("sessions.diff", { id: session.id });
        } catch {
          diffAnswer = null;
        }
        if (diffAnswer?.available && !diffAnswer?.clean && (diffAnswer.diff || diffAnswer.status)) {
          fill = sessionDiff(diffAnswer, { session });
        } else {
          const view = await ctx.core.request("sessions.view", { id: session.id });
          fill = sessionDiff(diffAnswer, { ...view, session: view?.session || session });
        }
        if (!fill.ok) {
          setStatus(fill.error, true);
          return;
        }
      } else {
        const view = await ctx.core.request("sessions.view", { id: session.id });
        fill = sessionSummary({ ...view, session: view?.session || session });
      }
      if (generation !== state.fillGeneration || state.source !== "web" || !panelVisible()) return;
      state.pendingFill = { mode: kind, summary: fill, before: String(reading.text || ""), inputs: composer.inputs, ticket: reading.ticket, view };
      if (!state.pendingFill.before.trim()) {
        await writeFill("write", true);
        return;
      }
      renderFillChoice();
    } catch (error) {
      if (generation === state.fillGeneration) setStatus("填入失败：" + errorText(error), true);
    } finally {
      state.fillInFlight = false;
      scheduleSync();
    }
  }

  function renderFillChoice() {
    const { setStatus, scheduleSync } = actions;
    const pending = state.pendingFill;
    if (!pending || !el.fillChoice) return;
    el.fillChoice.replaceChildren();
    el.fillChoice.hidden = false;
    el.fillChoice.append(node("p", "ekd-note", "网页输入框已有 " + pending.before.length + " 个字符。选择如何处理："));
    const row = node("div", "ekd-row");
    const append = button(pending.mode === "diff" ? "追加 Diff" : "追加摘要", "ekd-primary");
    append.addEventListener("click", () => void writeFill("append"));
    const replace = button("覆盖输入框");
    replace.addEventListener("click", () => void writeFill("replace"));
    const cancel = button("取消");
    cancel.addEventListener("click", () => {
      resetFillUi();
      setStatus("未改动网页输入框。");
    });
    row.append(append, replace, cancel);
    el.fillChoice.append(row);
    el.fillChoice.append(node("p", "ekd-note", "填入后只读回校验，不会发送。"));
    scheduleSync();
  }

  async function writeFill(choice, automatic = false) {
    const { panelVisible, setStatus } = actions;
    const pending = state.pendingFill;
    if (!pending || (state.fillInFlight && !automatic) || pending.view !== state.view || state.source !== "web" || !panelVisible()) return;
    const plan = fillPlan({ before: pending.before, text: pending.summary.text, choice });
    if (!plan.ok) {
      if (plan.needsChoice) renderFillChoice();
      else setStatus(plan.error, true);
      return;
    }
    state.fillInFlight = true;
    try {
      const written = await pending.view.adapter(COMPOSER_SOURCE, { mode: "write", selectors: pending.inputs, text: plan.text, ticket: pending.ticket });
      if (state.pendingFill !== pending) return;
      if (!written?.ok) {
        if (!written?.reason && typeof written?.text === "string") {
          const check = verifyDraftFill(plan.text, written.text);
          if (!check.ok) {
            resetFillUi();
            setStatus("写入后读回的内容与预期不一致（预期 " + check.wanted.length + " 字符，实际 " + check.got.length + " 字符）。没有发送任何内容，请手动核对。", true);
            return;
          }
        } else {
          resetFillUi();
          setStatus(written?.reason === "composer-changed" || written?.reason === "no-input"
            ? "网页或草稿已变化，未写入。请重新发起回填。"
            : "未收到网页写入确认，请先检查输入框。", true);
          return;
        }
      }
      const check = verifyDraftFill(plan.text, written.text);
      if (!check.ok) {
        resetFillUi();
        setStatus("写入后读回的内容与预期不一致（预期 " + check.wanted.length + " 字符，实际 " + check.got.length + " 字符）。没有发送任何内容，请手动核对。", true);
        return;
      }
      resetFillUi();
      const label = pending.mode === "diff" ? "Diff " : "摘要";
      setStatus("已填入 " + pending.summary.text.length + " 个字符并读回校验通过；本插件不会自动发送。" + (pending.summary.truncated ? label + "已按上限截断。" : ""));
    } catch (error) {
      if (state.pendingFill === pending) {
        resetFillUi();
        setStatus("未能确认网页写入结果，请先检查输入框。" + errorText(error), true);
      }
    } finally {
      state.fillInFlight = false;
    }
  }

  async function pasteImport() {
    const { setMenuOpen, openPreview, setStatus } = actions;
    setMenuOpen(false);
    if (state.drafts.web.trim()) {
      openPreview(state.drafts.web, "web");
      return;
    }
    setStatus("请在交接预览里粘贴网页内容；也可以先从网页勾选消息再进入。");
    openPreview("", "web");
  }

  function renderToolbar() {
    const { navigate } = actions;
    if (!el.siteChips) return;
    el.siteChips.replaceChildren();
    for (const site of state.sites) {
      const chip = button(site.label);
      chip.className = "ekd-site";
      const current = normalizeUrl(site.url) === normalizeUrl(state.viewUrl);
      chip.setAttribute("aria-pressed", String(current));
      chip.title = site.url;
      chip.addEventListener("click", () => void navigate(site.url));
      el.siteChips.append(chip);
    }
    if (!state.sites.length) el.siteChips.append(node("span", "ekd-note", "没有常用站点"));
    if (el.address) el.address.value = state.viewUrl || state.lastWebUrl || "";
    if (el.backBtn) el.backBtn.disabled = !state.view;
    if (el.reloadBtn) el.reloadBtn.disabled = !state.view;
    if (el.extractBtn) {
      el.extractBtn.disabled = !state.view || state.busy === "extract" || state.summarize.busy;
      el.extractBtn.textContent = state.busy === "extract" ? "读取中…" : "直接提取";
    }
    if (el.summarizeExtractBtn) {
      el.summarizeExtractBtn.hidden = state.summarize.busy;
      el.summarizeExtractBtn.disabled = !state.view || state.busy === "extract" || state.summarize.busy;
      el.summarizeExtractBtn.textContent = "模型归纳";
    }
    if (el.cancelSummarizeBtn) {
      el.cancelSummarizeBtn.hidden = !state.summarize.busy;
    }
    if (el.webStatus) {
      el.webStatus.textContent = state.view ? "" : "选择上方站点，或从「更多」粘贴内容导入";
      el.webStatus.hidden = Boolean(state.view);
    }
    renderSiteEditors();
  }

  function renderSiteEditors() {
    const { persist } = actions;
    if (!el.siteEditorList) return;
    el.siteEditorList.replaceChildren();
    for (const site of state.sites) {
      const row = node("div", "ekd-item");
      const name = node("span", "ekd-grow", site.label);
      name.title = site.url;
      const remove = button("移除", "ekd-danger");
      remove.addEventListener("click", () => {
        // A list saved before ids were made unique can hold several rows with the
        // same id; the URL identifies exactly the row the user clicked.
        const duplicated = state.sites.filter(item => item.id === site.id).length > 1;
        state.sites = removeSite(state.sites, duplicated ? site.url : site.id);
        void persist(STORAGE_KEYS.sites, state.sites);
        renderToolbar();
        renderSiteEditors();
      });
      row.append(name, remove);
      el.siteEditorList.append(row);
    }
    if (!state.sites.length) el.siteEditorList.append(node("p", "ekd-note", "站点列表为空；默认站点只在首次运行时写入。"));
  }

  function renderSummarizeSelect(selectNode) {
    const { document } = app;
    if (!selectNode) return;
    selectNode.replaceChildren();
    const list = state.local.models;
    if (!list.length) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "无可用归纳模型";
      selectNode.append(opt);
      selectNode.disabled = true;
      return;
    }
    for (const model of list) {
      const opt = document.createElement("option");
      opt.value = model.id;
      opt.textContent = model.name;
      selectNode.append(opt);
    }
    const wanted = state.summarize.model || state.local.model || list[0]?.id || "";
    state.summarize.model = wanted;
    selectNode.value = wanted;
    selectNode.disabled = state.summarize.busy;
  }

  function renderPicker() {
    const { document } = app;
    const extraction = state.extraction;
    if (!el.pickList) return;
    el.pickList.replaceChildren();
    el.pickNotice.textContent = extraction?.notice || "";
    renderSummarizeSelect(el.pickSummarizeModel);
    if (!extraction) {
      updatePickCount();
      return;
    }
    for (const message of extraction.messages) {
      const label = document.createElement("label");
      label.className = "ekd-check";
      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = state.selected.has(message.id);
      box.addEventListener("change", () => {
        if (box.checked) state.selected.add(message.id);
        else state.selected.delete(message.id);
        updatePickCount();
      });
      const body = node("span", "");
      const roleTag = isPlanningMessage(message) && message.role === "assistant"
        ? (message.label || "助手") + " · 规划内容"
        : (message.label || "");
      body.append(node("strong", "", roleTag), document.createTextNode("\n"), node("span", "", message.text.slice(0, 300)));
      label.append(box, body);
      el.pickList.append(label);
    }
    if (extraction.truncated) el.pickList.append(node("p", "ekd-note", "内容过长，已按上限截断。"));
    updatePickCount();
  }

  function updatePickCount() {
    if (!el.pickCount) return;
    const total = state.extraction?.messages.length || 0;
    const empty = state.selected.size === 0;
    el.pickCount.textContent = "已选 " + state.selected.size + " / " + total;
    if (el.pickGo) el.pickGo.disabled = empty || state.summarize.busy;
    if (el.pickSummarizeBtn) {
      el.pickSummarizeBtn.hidden = state.summarize.busy;
      el.pickSummarizeBtn.disabled = empty || !state.local.models.length;
    }
    if (el.pickCancelSummarizeBtn) {
      el.pickCancelSummarizeBtn.hidden = !state.summarize.busy;
    }
  }

  function siteChips() {
    const wrap = node("div", "ekd-sites");
    wrap.setAttribute("role", "group");
    wrap.setAttribute("aria-label", "站点快切");
    return wrap;
  }

  function buildBar() {
    const { document } = app;
    const { setSource, pageAction, cancelSummarize, resetThread, renderThread, setStatus, setMenuOpen, renderHistory, loadThreads, refreshCurrentUrl, scheduleSync, navigate, persist, openExternal, closePopout, popOut } = actions;
    const bar = node("div", "ekd-bar");
    bar.setAttribute("role", "toolbar");
    bar.setAttribute("aria-label", "规划工具条");

    const sourceGroup = node("div", "ekd-src");
    sourceGroup.setAttribute("role", "group");
    sourceGroup.setAttribute("aria-label", "规划来源");
    el.sourceButtons = {};
    for (const [id, label] of [["web", "网页"], ["local", "本地"]]) {
      if (id === "web" && !webAvailable) continue;
      const item = button(label);
      item.setAttribute("aria-pressed", String(state.source === id));
      item.addEventListener("click", () => setSource(id));
      el.sourceButtons[id] = item;
      sourceGroup.append(item);
    }
    bar.append(sourceGroup);

    const webTools = node("div", "ekd-tools");
    el.webTools = webTools;
    el.backBtn = iconButton("back", "后退");
    el.backBtn.addEventListener("click", () => void pageAction("back", "后退"));
    el.reloadBtn = iconButton("reload", "刷新");
    el.reloadBtn.addEventListener("click", () => void pageAction("reload", "刷新"));
    el.siteChips = siteChips();
    el.extractBtn = button("直接提取", "ekd-outline", "按站点去噪提取页面对话，勾选后直接交接（不经模型归纳）");
    el.extractBtn.addEventListener("click", () => void extract({ summarize: false }));
    el.summarizeExtractBtn = button("模型归纳", "ekd-primary", "提取页面对话并由模型归纳提炼规划方案（可选项）");
    el.summarizeExtractBtn.addEventListener("click", () => void extract({ summarize: true }));
    el.cancelSummarizeBtn = button("取消归纳", "ekd-danger", "取消正在进行的模型归纳");
    el.cancelSummarizeBtn.hidden = true;
    el.cancelSummarizeBtn.addEventListener("click", () => void cancelSummarize());
    webTools.append(el.backBtn, el.reloadBtn, el.siteChips, el.extractBtn, el.summarizeExtractBtn, el.cancelSummarizeBtn);
    bar.append(webTools);

    const localTools = node("div", "ekd-tools");
    el.localTools = localTools;
    el.threadTitle = node("span", "ekd-chip", "新规划");
    const newThread = button("新建规划");
    el.newThread = newThread;
    newThread.addEventListener("click", () => {
      if (localRunLocked(state.local)) return;
      resetThread();
      renderThread();
      setStatus("");
      el.draft.focus();
    });
    localTools.append(el.threadTitle, newThread);
    bar.append(localTools);

    const more = node("div", "ekd-more");
    el.moreBtn = iconButton("more", "更多");
    el.moreBtn.setAttribute("aria-haspopup", "true");
    el.moreBtn.setAttribute("aria-expanded", "false");
    el.menu = node("div", "ekd-menu");
    el.menu.hidden = true;
    el.menu.setAttribute("role", "menu");
    el.moreBtn.addEventListener("click", event => {
      event.stopPropagation();
      const open = el.menu.hidden;
      setMenuOpen(open);
      if (open) {
        renderHistory();
        void loadThreads();
        if (webAvailable) {
          renderSiteEditors();
          el.address.value = state.viewUrl || state.lastWebUrl || "";
          el.address.focus();
          void refreshCurrentUrl();
        }
      }
      scheduleSync();
    });
    el.menu.addEventListener("click", event => event.stopPropagation());

    const addressLabel = document.createElement("label");
    addressLabel.append(node("span", "", "地址（仅 http/https）"));
    el.address = document.createElement("input");
    el.address.type = "url";
    el.address.placeholder = "https://";
    el.address.setAttribute("inputmode", "url");
    el.address.addEventListener("keydown", event => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      setMenuOpen(false);
      void navigate(el.address.value);
    });
    const go = button("打开");
    go.addEventListener("click", () => {
      setMenuOpen(false);
      void navigate(el.address.value);
    });
    const addressRow = node("div", "ekd-row");
    addressRow.append(el.address, go);
    addressLabel.append(addressRow);
    if (webAvailable) el.menu.append(addressLabel, node("div", "ekd-sep"), node("p", "ekd-note", "常用站点"));
    el.siteEditorList = node("div", "ekd-list");
    if (webAvailable) el.menu.append(el.siteEditorList);
    const addRow = node("div", "ekd-row");
    el.newSiteLabel = document.createElement("input");
    el.newSiteLabel.placeholder = "名称";
    el.newSiteLabel.setAttribute("aria-label", "站点名称");
    el.newSiteUrl = document.createElement("input");
    el.newSiteUrl.placeholder = "https://";
    el.newSiteUrl.setAttribute("aria-label", "站点地址");
    el.newSiteUrl.setAttribute("inputmode", "url");
    const add = iconButton("plus", "添加站点");
    add.addEventListener("click", () => {
      const result = addSite(state.sites, { label: el.newSiteLabel.value, url: el.newSiteUrl.value });
      if (!result.ok) {
        setStatus(result.error, true);
        return;
      }
      state.sites = result.sites;
      el.newSiteLabel.value = "";
      el.newSiteUrl.value = "";
      void persist(STORAGE_KEYS.sites, state.sites);
      renderToolbar();
      renderSiteEditors();
      setStatus("站点已添加");
    });
    addRow.append(el.newSiteLabel, el.newSiteUrl, add);
    if (webAvailable) el.menu.append(addRow, node("div", "ekd-sep"));
    const paste = button("粘贴内容导入");
    paste.addEventListener("click", () => void pasteImport());
    const fillSummary = button("把会话摘要填入网页");
    fillSummary.addEventListener("click", () => void pickSessionForFill("summary"));
    const fillDiff = button("把会话 Diff 填入网页");
    fillDiff.addEventListener("click", () => void pickSessionForFill("diff"));
    el.menu.append(paste);
    if (webAvailable) el.menu.append(fillSummary, fillDiff, node("p", "ekd-note", "只填入输入框并读回校验，不发送、不读取网页回复。"));
    if (webAvailable || windowHost) el.menu.append(node("div", "ekd-sep"), node("p", "ekd-note", "窗口"));
    const external = button("在系统浏览器打开");
    external.addEventListener("click", () => {
      setMenuOpen(false);
      void openExternal();
    });
    if (webAvailable) el.menu.append(external);
    if (surface === "popout") {
      const closeWindow = button("关闭窗口");
      closeWindow.addEventListener("click", () => void closePopout());
      el.menu.append(closeWindow);
    } else if (windowHost) {
      const popout = button("弹出独立窗口");
      popout.title = "在独立窗口里继续这个规划面板；原右侧面板会关闭，插件不会被停用";
      popout.addEventListener("click", () => void popOut());
      el.menu.append(popout);
    }
    el.menu.append(node("div", "ekd-sep"), node("p", "ekd-note", "规划线程"));
    el.historyList = node("div", "ekd-list");
    el.menu.append(el.historyList);
    el.menu.append(node("p", "ekd-note", GAPS.directory));
    more.append(el.moreBtn, el.menu);
    bar.append(more);
    return bar;
  }

  function buildWebPane() {
    const { openPreview, setDraft, flushDrafts, applyChrome } = actions;
    const pane = node("div", "ekd-view");
    el.webPane = pane;
    el.viewport = node("div", "ekd-view");
    el.viewport.setAttribute("aria-label", "网页内容");
    el.fallback = node("div", "ekd-fallback");
    el.fallbackText = node("p", "");
    const switchToLocal = button("换来源", "ekd-outline");
    switchToLocal.addEventListener("click", () => actions.setSource("local"));
    el.fallback.append(node("strong", "", "网页视图不可用"), el.fallbackText, switchToLocal);
    el.fallback.hidden = true;
    el.webStatus = node("div", "ekd-status ekd-web-status");
    el.fillChoice = node("div", "ekd-menu ekd-inline-picker");
    el.fillChoice.hidden = true;
    el.fillChoice.dataset.ekdPicker = "fill-choice";
    el.fillChoice.setAttribute("aria-label", "选择填入方式");
    el.sessionPicker = node("div", "ekd-menu ekd-inline-picker");
    el.sessionPicker.hidden = true;
    el.sessionPicker.dataset.ekdPicker = "session";
    el.sessionPicker.setAttribute("aria-label", "选择代码会话");
    el.sessionPickerList = node("div", "ekd-list");
    el.webDraft = node("div", "ekd-draftbar");
    el.webDraft.hidden = true;
    el.webDraftText = node("span", "ekd-grow", "");
    const resume = button("继续编辑");
    el.webDraftResume = resume;
    resume.addEventListener("click", () => openPreview(state.drafts.web, "web"));
    const clear = button("清空草稿", "ekd-danger");
    el.webDraftClear = clear;
    clear.addEventListener("click", () => {
      setDraft("web", "");
      flushDrafts();
      applyChrome();
    });
    el.webDraft.append(el.webDraftText, resume, clear);
    pane.append(el.viewport, el.webStatus, el.fallback, el.webDraft, el.fillChoice, el.sessionPicker);
    return pane;
  }

  function buildPickPane() {
    const { document } = app;
    const { applyChrome, openPreview, summarizeToPreview, cancelSummarize } = actions;
    const pane = node("div", "ekd-view");
    el.pickPane = pane;
    const head = node("div", "ekd-bar");
    head.append(node("strong", "", "提取结果"));
    el.pickCount = node("span", "ekd-chip", "已选 0 / 0");
    const spacer = node("span", "ekd-spacer");
    spacer.style.flex = "1 1 auto";
    const back = button("返回");
    back.addEventListener("click", () => {
      state.pickOpen = false;
      applyChrome();
    });
    head.append(el.pickCount, spacer, back);

    const filterBar = node("div", "ekd-subbar");
    const onlyPlan = button("仅选规划内容", "ekd-filter-btn", "只勾选助手回复中的规划正文，跳过提问与寒暄");
    onlyPlan.addEventListener("click", () => {
      if (!state.extraction) return;
      state.selected = selectPlanningIds(state.extraction.messages);
      renderPicker();
    });
    const onlyLatest = button("仅选最新回复", "ekd-filter-btn", "只勾选最后一条助手回复");
    onlyLatest.addEventListener("click", () => {
      const list = state.extraction?.messages || [];
      const lastAssistant = [...list].reverse().find(item => item.role === "assistant") || list[list.length - 1];
      state.selected = lastAssistant ? new Set([lastAssistant.id]) : new Set();
      renderPicker();
    });
    const selectAll = button("全选", "ekd-filter-btn");
    selectAll.addEventListener("click", () => {
      state.selected = new Set((state.extraction?.messages || []).map(item => item.id));
      renderPicker();
    });
    const clearAll = button("清空", "ekd-filter-btn");
    clearAll.addEventListener("click", () => {
      state.selected = new Set();
      renderPicker();
    });
    filterBar.append(onlyPlan, onlyLatest, selectAll, clearAll);

    const actionBar = node("div", "ekd-subbar");
    el.pickSummarizeModel = document.createElement("select");
    el.pickSummarizeModel.setAttribute("aria-label", "归纳模型");
    el.pickSummarizeModel.title = "选择用于归纳提炼规划内容的模型（可选功能）";
    el.pickSummarizeModel.addEventListener("change", () => {
      state.summarize.model = el.pickSummarizeModel.value;
    });
    const actionSpacer = node("span", "ekd-spacer");
    actionSpacer.style.flex = "1 1 auto";
    el.pickGo = button("直接交接所选", "ekd-outline", "不经过模型归纳，直接将所选去噪内容带入交接预览");
    el.pickGo.addEventListener("click", () => {
      const rawText = selectedHandoffText();
      if (!rawText) return;
      openPreview(rawText, "web", { rawText, variant: "raw", site: state.extraction?.site || "" });
    });
    el.pickSummarizeBtn = button("模型归纳后交接", "ekd-primary", "用所选模型把勾选内容提炼为结构化规划后再进入交接预览");
    el.pickSummarizeBtn.addEventListener("click", () => {
      const rawText = selectedHandoffText();
      if (!rawText) return;
      void summarizeToPreview(rawText, { site: state.extraction?.site || "", fallbackToPicker: false });
    });
    el.pickCancelSummarizeBtn = button("取消归纳", "ekd-danger");
    el.pickCancelSummarizeBtn.hidden = true;
    el.pickCancelSummarizeBtn.addEventListener("click", () => void cancelSummarize());
    actionBar.append(el.pickSummarizeModel, actionSpacer, el.pickGo, el.pickSummarizeBtn, el.pickCancelSummarizeBtn);

    const scroll = node("div", "ekd-scroll");
    el.pickNotice = node("p", "ekd-note");
    el.pickList = node("div", "ekd-list");
    scroll.append(el.pickNotice, el.pickList);
    pane.append(head, filterBar, actionBar, scroll);
    return pane;
  }

  return { extract, selectedMessages, selectedHandoffText, loadSessions, resetFillUi, pickSessionForFill, renderSessionPicker, prepareFill, renderFillChoice, writeFill, pasteImport, renderToolbar, renderSiteEditors, renderSummarizeSelect, renderPicker, updatePickCount, siteChips, buildBar, buildWebPane, buildPickPane };
}

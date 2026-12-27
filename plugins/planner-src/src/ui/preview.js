import { defaultHandoffMode, handoffInput, sameHandoffPayload } from '../model/handoff.js';
import { pickHandoffModel, errorText, openTarget, openButtonState, openSessionTarget } from '../services/planner-api.js';

export function createPreviewPane(app) {
  const { ctx, commands, sessions, handoff, state, el, node, button, field } = app;
  const { actions: panelActions } = app;
  // --- handoff -------------------------------------------------------------
  /** Re-opens the message picker with the previous selection intact. */
  function returnToPicker() {
    const { renderPicker } = panelActions;
    if (!state.extraction?.messages?.length) return;
    state.pickOpen = true;
    renderPicker();
  }

  function openPreview(text, from, extra = {}) {
    const { applyChrome, loadModels, setDraft, queueDrafts } = panelActions;
    const preserved = extra.preserveFields && state.preview ? state.preview : null;
    state.pickOpen = false;
    state.committed = null;
    state.previewSeq = (Number(state.previewSeq) || 0) + 1;
    state.previewDraftSeq = (Number(state.previewDraftSeq) || 0) + 1;
    const draftId = state.previewDraftSeq;
    const initialText = String(text || "");
    state.preview = {
      draftId,
      seq: state.previewSeq,
      text: initialText,
      rawText: typeof extra.rawText === "string" ? extra.rawText : (from === "web" ? initialText : ""),
      summarizedText: typeof extra.summarizedText === "string" ? extra.summarizedText : "",
      variant: extra.variant === "summary" ? "summary" : "raw",
      site: String(extra.site || state.extraction?.site || ""),
      from,
      target: preserved ? preserved.target : "",
      mode: preserved ? preserved.mode : defaultHandoffMode(""),
      cwd: preserved ? preserved.cwd : "",
      model: preserved ? preserved.model : pickHandoffModel(state.local.model, state.handoffModels),
      title: preserved ? preserved.title : "",
      confirmed: null,
      confirmedPayload: null,
    };
    if (from === "web" && initialText) {
      setDraft("web", initialText);
      queueDrafts();
    }
    renderPreview();
    applyChrome();
    if (from === "example") return;
    // Model loading is async. Re-rendering the whole preview when it returns
    // rewrites the textarea value and moves the caret away from whatever the
    // user has typed meanwhile; only the controls that depend on models are
    // refreshed.
    void loadModels()
      .then(() => {
        if (!state.preview || state.preview.draftId !== draftId) return;
        renderPreviewStructure(state.preview, { keepText: true });
        syncPreviewControls(state.preview);
      })
      .catch(() => {});
    void populatePreviewTargets(draftId);
    void populatePreviewModels(draftId);
  }

  async function populatePreviewModels(draftId = state.preview?.draftId) {
    const { loadHandoffModels } = panelActions;
    if (!el.previewModel) return;
    const list = await loadHandoffModels();
    if (!state.preview || (draftId && state.preview.draftId !== draftId)) return;
    if (!state.preview.model && !state.preview.confirmed && !state.preview.busy && !state.preview.committing) {
      state.preview.model = pickHandoffModel(state.local.model, list);
    }
    renderPreviewModels(state.preview.model, list);
    syncPreviewControls(state.preview);
  }

  async function populatePreviewTargets(draftId = state.preview?.draftId) {
    const { document } = app;
    const { loadSessions, setStatus } = panelActions;
    if (!el.previewTarget) return;
    try {
      const sessions = await loadSessions(true);
      if (!state.preview || (draftId && state.preview.draftId !== draftId)) return;
      const fragment = document.createDocumentFragment();
      const fresh = document.createElement("option");
      fresh.value = "";
      fresh.textContent = "新会话";
      fragment.append(fresh);
      for (const session of sessions) {
        const option = document.createElement("option");
        option.value = String(session.id);
        option.textContent = String(session.title || session.id);
        fragment.append(option);
      }
      el.previewTarget.replaceChildren(fragment);
      el.previewTarget.value = state.preview?.target || "";
    } catch (error) {
      setStatus("读取会话列表失败：" + errorText(error), true);
    }
  }

  function previewValues() {
    if (!state.preview) return null;
    return {
      text: String(el.previewText?.value ?? state.preview.text),
      target: String(el.previewTarget?.value ?? state.preview.target),
      mode: String(el.previewMode?.value ?? state.preview.mode),
      cwd: String(el.previewCwd?.value ?? state.preview.cwd),
      model: String(el.previewModel?.value ?? state.preview.model),
      title: String(el.previewTitle?.value ?? state.preview.title),
    };
  }

  async function previewHandoff() {
    const current = previewValues();
    if (!current || state.preview?.from === "example") return;
    const payload = handoffInput(current);
    const nextSeq = Math.max(Number(state.previewSeq) || 0, Number(state.preview?.seq) || 0) + 1;
    state.previewSeq = nextSeq;
    if (!payload.text) {
      state.committed = null;
      state.preview = { ...state.preview, ...current, seq: nextSeq, confirmed: null, confirmedPayload: null, busy: false, error: "交接内容不能为空" };
      renderPreview();
      return;
    }
    state.committed = null;
    state.preview = { ...state.preview, ...current, seq: nextSeq, error: "", confirmed: null, confirmedPayload: null, busy: true };
    renderPreview();
    try {
      const confirmed = await handoff.preview(payload);
      if (!state.preview || state.preview.seq !== nextSeq) return;
      const latest = previewValues();
      if (!latest || !sameHandoffPayload(handoffInput(latest), payload)) {
        state.preview = { ...state.preview, ...latest, confirmed: null, confirmedPayload: null, busy: false };
        renderPreview();
        return;
      }
      state.preview = { ...state.preview, confirmed, confirmedPayload: payload, busy: false };
    } catch (error) {
      if (!state.preview || state.preview.seq !== nextSeq) return;
      state.preview = { ...state.preview, confirmed: null, confirmedPayload: null, busy: false, error: errorText(error) };
    }
    renderPreview();
  }

  const { setStatus } = panelActions;
  function exportMarkdown(event) {
    const preview = state.preview;
    const text = String(el.previewText?.value ?? preview?.text ?? "");
    if (!text.trim() || (preview?.from !== "local" && preview?.from !== "web")) {
      event.preventDefault();
      return;
    }
    // Let the user's own link activation perform the download. Never click a page control.
    const link = event.currentTarget;
    const win = app.document?.defaultView || globalThis;
    try {
      if (!("download" in link) || !win.URL?.createObjectURL || !win.URL.revokeObjectURL) {
        throw new Error("当前环境不支持文件下载");
      }
      const url = win.URL.createObjectURL(new win.Blob([text], { type: "text/markdown;charset=utf-8" }));
      link.href = url;
      win.setTimeout(() => { if (link.href === url) link.href = "#"; }, 0);
      win.setTimeout(() => win.URL.revokeObjectURL(url), 10000);
      setStatus("已请求下载 handoff.md，仅包含交接正文。");
    } catch (error) {
      event.preventDefault();
      if (!el.previewText?.disabled) {
        el.previewText?.focus?.();
        el.previewText?.select?.();
      }
      setStatus("无法发起下载（" + errorText(error) + "），请手动复制交接正文。", true);
    }
  }

  async function commitHandoff(onCommitted) {
    const preview = state.preview;
    if (!preview || preview.from === "example" || preview.committing || preview.busy || state.committed) return;
    const current = previewValues();
    if (!current) return;
    const payload = handoffInput(current);
    if (!preview.confirmed || !preview.confirmedPayload || !sameHandoffPayload(preview.confirmedPayload, payload)) {
      state.preview = {
        ...preview,
        ...current,
        confirmed: null,
        confirmedPayload: null,
        error: preview.confirmed ? "交接内容或目标已变更，请重新预览确认。" : "请先预览确认内容与目标。",
      };
      renderPreview();
      return;
    }
    const commitDraftId = preview.draftId || 0;
    state.preview = { ...preview, ...current, committing: true, error: "" };
    renderPreview();
    try {
      const result = await handoff.commit(payload);
      const sessionId = String(result?.sessionId || "");
      if (!sessionId) throw new Error("核心未返回会话标识，请核对交接结果");
      setStatus("已交接，会话 " + sessionId);
      if (!state.preview || (commitDraftId && state.preview.draftId !== commitDraftId)) return;
      state.committed = { sessionId, created: result?.created !== false };
      state.preview = { ...state.preview, committing: false, confirmed: null, confirmedPayload: null };
      onCommitted?.(preview, current);
      void refreshOpenButton();
    } catch (error) {
      if (!state.preview || (commitDraftId && state.preview.draftId !== commitDraftId)) return;
      state.preview = { ...state.preview, committing: false, error: errorText(error) };
    }
    renderPreview();
  }

  async function availableCommands() {
    try {
      return await commands?.list() || [];
    } catch {
      return [];
    }
  }

  async function refreshOpenButton() {
    const { scheduleSync } = panelActions;
    if (!el.openSessionBtn) return;
    const list = await availableCommands();
    const target = openTarget(list, state.committed?.sessionId || "");
    const view = openButtonState(target, { commands, sessions });
    el.openSessionBtn.dataset.mode = view.mode;
    el.openSessionBtn.disabled = view.disabled;
    el.openSessionBtn.textContent = view.label;
    el.openSessionBtn.title = view.title;
    scheduleSync();
  }

  async function openCommitted() {
    const { setStatus } = panelActions;
    if (!state.committed) return;
    const list = await availableCommands();
    const target = openTarget(list, state.committed.sessionId);
    try {
      const result = await openSessionTarget({ commands, sessions }, target);
      setStatus(result.via === "command"
        ? "已请求在同屏会话中打开 " + target.args.sessionId
        : "已在 Code 中打开会话 " + target.args.sessionId);
    } catch (error) {
      setStatus("打开会话失败：" + errorText(error), true);
    }
  }

  function renderPreviewModels(selectedModel, list = state.handoffModels) {
    const { document } = app;
    if (!el.previewModel) return;
    el.previewModel.replaceChildren();
    const fallback = document.createElement("option");
    fallback.value = "";
    fallback.textContent = "默认（跟随官方客户端）";
    el.previewModel.append(fallback);
    for (const model of list) {
      const option = document.createElement("option");
      option.value = model.id;
      option.textContent = model.name;
      el.previewModel.append(option);
    }
    if (selectedModel && !list.some(model => model.id === selectedModel)) {
      const option = document.createElement("option");
      option.value = selectedModel;
      option.textContent = selectedModel;
      el.previewModel.append(option);
    }
    el.previewModel.value = selectedModel || "";
  }

  function renderPreviewStructure(preview, options = {}) {
    const { renderSummarizeSelect } = panelActions;
    if (!preview || !el.previewPane) return;
    // keepText leaves the textarea value alone, so an async model refresh cannot
    // move the caret away from whatever the user is typing.
    if (el.previewText && !options.keepText) el.previewText.value = preview.text;
    if (el.previewMode) {
      const inherit = el.previewInheritOption;
      inherit.disabled = !preview.target;
      inherit.hidden = !preview.target;
      el.previewMode.value = preview.mode;
    }
    if (el.previewTarget) el.previewTarget.value = preview.target;
    if (el.previewCwd) el.previewCwd.value = preview.cwd;
    if (el.previewTitle) el.previewTitle.value = preview.title;
    renderPreviewModels(preview.model, state.handoffModels);
    if (el.previewVariantBar) {
      const isWeb = preview.from === "web";
      el.previewVariantBar.hidden = !isWeb;
      if (isWeb) {
        renderSummarizeSelect(el.previewSummarizeModel);
        const hasBoth = Boolean(preview.summarizedText && preview.rawText);
        if (el.previewVariantLabel) {
          el.previewVariantLabel.textContent = hasBoth
            ? (preview.variant === "summary" ? "当前：模型归纳版" : "当前：直接提取原文")
            : "当前：直接提取 / 粘贴原文";
        }
        if (el.previewToggleVariantBtn) {
          el.previewToggleVariantBtn.hidden = !hasBoth;
          el.previewToggleVariantBtn.disabled = state.summarize.busy || Boolean(preview.committing);
          el.previewToggleVariantBtn.textContent = preview.variant === "summary" ? "切回提取原文" : "切回模型归纳版";
        }
        if (el.previewRunSummarizeBtn) {
          el.previewRunSummarizeBtn.hidden = state.summarize.busy;
          el.previewRunSummarizeBtn.disabled = Boolean(preview.committing) || !state.local.models.length;
          el.previewRunSummarizeBtn.textContent = hasBoth ? "重新归纳" : "用模型归纳规划";
        }
        if (el.previewCancelSummarizeBtn) {
          el.previewCancelSummarizeBtn.hidden = !state.summarize.busy;
        }
      }
    }
  }

  function renderPreview() {
    const { scheduleSync } = panelActions;
    const preview = state.preview;
    if (!preview || !el.previewPane) return;
    renderPreviewStructure(preview);
    syncPreviewControls(preview);
    scheduleSync();
  }

  /**
   * Re-renders only what a keystroke can change. Rewriting the textarea's value
   * on every input would move the caret to the end mid-sentence, so the value is
   * written by renderPreviewStructure and left alone while the user types.
   */
  function syncPreviewControls(preview) {
    if (!preview || !el.previewPane) return;
    // The textarea owns its own value while the user types; only the structural
    // render writes it.
    const example = preview.from === "example";
    const existing = Boolean(preview.target);
    if (el.previewTargetFields) el.previewTargetFields.hidden = example;
    if (el.previewOrigin) el.previewOrigin.textContent = example ? "示例方案" : "交接预览";
    if (el.previewSourceBtn) el.previewSourceBtn.hidden = example;
    const locked = Boolean(preview.committing);
    const summarizing = Boolean(state.summarize.busy);
    if (el.previewNewFields) el.previewNewFields.hidden = existing || example;
    if (el.previewExistingNote) el.previewExistingNote.hidden = !existing || example;
    if (el.previewText) {
      el.previewText.disabled = locked || summarizing;
      el.previewText.readOnly = example;
    }
    if (el.previewTarget) el.previewTarget.disabled = locked;
    if (el.previewMode) el.previewMode.disabled = locked;
    if (el.previewCwd) el.previewCwd.disabled = locked;
    if (el.previewTitle) el.previewTitle.disabled = locked;
    if (el.previewModel) el.previewModel.disabled = existing || locked;
    const currentValues = previewValues() || preview;
    const validConfirmed = preview.confirmed && preview.confirmedPayload && sameHandoffPayload(preview.confirmedPayload, handoffInput(currentValues))
      ? preview.confirmed
      : null;
    if (el.previewConfirm) {
      el.previewConfirm.hidden = example || Boolean(state.committed);
      el.previewConfirm.disabled = Boolean(example || preview.busy || preview.committing || summarizing || state.committed);
      el.previewConfirm.textContent = preview.busy ? "预览中…" : "预览";
    }
    if (el.previewCommit) {
      el.previewCommit.hidden = !validConfirmed;
      el.previewCommit.disabled = Boolean(preview.committing || summarizing) || !validConfirmed;
      el.previewCommit.textContent = preview.committing ? "交接中…" : validConfirmed?.newSession ? "创建会话并交接" : "交接到已有会话";
    }
    const canExport = preview.from === "local" || preview.from === "web";
    if (el.previewExportBtn) {
      el.previewExportBtn.hidden = !canExport;
      const enabled = canExport && Boolean(currentValues.text.trim());
      el.previewExportBtn.setAttribute("aria-disabled", String(!enabled));
      if (enabled) el.previewExportBtn.setAttribute("href", "#");
      else el.previewExportBtn.removeAttribute("href");
    }
    if (el.previewExportHint) el.previewExportHint.hidden = !canExport;
    if (el.previewSummary) {
      el.previewSummary.hidden = !validConfirmed;
      el.previewSummary.textContent = validConfirmed
        ? "将写入：" + (validConfirmed.newSession ? "新会话" : "会话 " + validConfirmed.targetId) + " · 模式 " + (validConfirmed.mode === "inherit" ? "保留会话模式" : validConfirmed.mode) + " · " + validConfirmed.bytes + " 字节"
        : "";
    }
    if (el.previewError) {
      el.previewError.hidden = !preview.error;
      el.previewError.textContent = preview.error || "";
    }
    if (el.previewResult) {
      el.previewResult.hidden = !state.committed;
      if (state.committed) {
        el.previewResultText.textContent = "已交接，会话 ID：" + state.committed.sessionId + (state.committed.created ? "（新建）" : "（已有会话）");
      }
    }
  }

  // --- skeleton ------------------------------------------------------------

  /*! // --- skeleton */
  function buildPreviewPane() {
    const { document } = app;
    const { applyChrome, setDraft, queueDrafts, setStatus, summarizeToPreview, cancelSummarize } = panelActions;
    const pane = node("div", "ekd-preview");
    el.previewPane = pane;
    const head = node("div", "ekd-bar");
    el.previewOrigin = node("strong", "", "交接预览");
    head.append(el.previewOrigin);
    const spacer = node("span", "ekd-spacer");
    spacer.style.flex = "1 1 auto";
    const back = button("返回");
    const closePreview = (viewSource = false) => {
      const from = state.preview?.from;
      const fromPicker = Boolean(state.preview?.from === "web" && state.extraction?.messages?.length);
      state.previewSeq = (Number(state.previewSeq) || 0) + 1;
      state.preview = null;
      state.committed = null;
      // Coming back from a preview that was built on a multi-select list should
      // land on that list again, not on an empty web pane that forgets the
      // selection the user just made.
      if (viewSource && (from === "web" || from === "local")) panelActions.setSource(from);
      if (fromPicker) returnToPicker();
      applyChrome();
    };
    back.addEventListener("click", () => closePreview());
    el.previewSourceBtn = button("查看来源");
    el.previewSourceBtn.addEventListener("click", () => closePreview(true));
    head.append(spacer, el.previewSourceBtn, back);

    function invalidatePreviewConfirmation() {
      if (!state.preview) return;
      state.committed = null;
      state.previewSeq = (Number(state.previewSeq) || 0) + 1;
      state.preview.seq = state.previewSeq;
      state.preview.confirmed = null;
      state.preview.confirmedPayload = null;
      state.preview.busy = false;
      state.preview.error = "";
      syncPreviewControls(state.preview);
    }

    function bindPreviewField(control, events, apply) {
      const handler = () => {
        if (!state.preview) return;
        apply();
        invalidatePreviewConfirmation();
      };
      for (const name of events) control.addEventListener(name, handler);
    }

    el.previewVariantBar = node("div", "ekd-variant-bar");
    el.previewVariantBar.hidden = true;
    el.previewVariantLabel = node("span", "ekd-status", "当前：直接提取 / 粘贴原文");
    const variantSpacer = node("span", "ekd-spacer");
    variantSpacer.style.flex = "1 1 auto";
    el.previewToggleVariantBtn = button("切回提取原文", "ekd-filter-btn");
    el.previewToggleVariantBtn.hidden = true;
    el.previewToggleVariantBtn.addEventListener("click", () => {
      if (!state.preview || state.preview.from !== "web") return;
      if (!state.preview.rawText || !state.preview.summarizedText) return;
      const nextVariant = state.preview.variant === "summary" ? "raw" : "summary";
      state.preview.variant = nextVariant;
      state.preview.text = nextVariant === "summary" ? state.preview.summarizedText : state.preview.rawText;
      setDraft("web", state.preview.text);
      queueDrafts();
      invalidatePreviewConfirmation();
      renderPreviewStructure(state.preview);
      applyChrome();
    });
    el.previewSummarizeModel = document.createElement("select");
    el.previewSummarizeModel.setAttribute("aria-label", "归纳模型");
    el.previewSummarizeModel.title = "选择用于归纳提炼规划内容的模型";
    el.previewSummarizeModel.addEventListener("change", () => {
      state.summarize.model = el.previewSummarizeModel.value;
    });
    el.previewRunSummarizeBtn = button("用模型归纳规划", "ekd-outline");
    el.previewRunSummarizeBtn.addEventListener("click", () => {
      if (!state.preview || state.preview.from !== "web") return;
      const sourceText = (state.preview.rawText || el.previewText?.value || state.preview.text || "").trim();
      if (!sourceText) {
        setStatus("请先输入或提取要归纳的内容。", true);
        return;
      }
      state.preview.rawText = sourceText;
      void summarizeToPreview(sourceText, {
        site: state.preview.site || state.extraction?.site || "",
        fallbackToPicker: false,
        preserveFields: true,
      });
    });
    el.previewCancelSummarizeBtn = button("取消归纳", "ekd-danger");
    el.previewCancelSummarizeBtn.hidden = true;
    el.previewCancelSummarizeBtn.addEventListener("click", () => void cancelSummarize());
    el.previewVariantBar.append(
      el.previewVariantLabel,
      variantSpacer,
      el.previewToggleVariantBtn,
      el.previewSummarizeModel,
      el.previewRunSummarizeBtn,
      el.previewCancelSummarizeBtn,
    );

    el.previewText = document.createElement("textarea");
    el.previewText.setAttribute("aria-label", "交接内容");
    bindPreviewField(el.previewText, ["input", "change"], () => {
      state.preview.text = el.previewText.value;
      if (state.preview.from === "web") {
        if (state.preview.variant === "summary") {
          state.preview.summarizedText = el.previewText.value;
        } else {
          state.preview.rawText = el.previewText.value;
        }
        setDraft("web", el.previewText.value);
        queueDrafts();
      }
      applyChrome();
    });

    el.previewTarget = document.createElement("select");
    el.previewTarget.setAttribute("aria-label", "交接目标");
    const fresh = document.createElement("option");
    fresh.value = "";
    fresh.textContent = "新会话";
    el.previewTarget.append(fresh);
    bindPreviewField(el.previewTarget, ["change"], () => {
      state.preview.target = el.previewTarget.value;
      state.preview.mode = defaultHandoffMode(state.preview.target);
      renderPreviewStructure(state.preview, { keepText: true });
    });

    el.previewMode = document.createElement("select");
    el.previewMode.setAttribute("aria-label", "交接模式");
    for (const [value, label] of [["inherit", "保留会话模式"], ["normal", "普通"], ["plan", "Plan"], ["tower", "Tower"]]) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      el.previewMode.append(option);
      if (value === "inherit") el.previewInheritOption = option;
    }
    bindPreviewField(el.previewMode, ["change"], () => {
      state.preview.mode = el.previewMode.value;
    });

    el.previewCwd = document.createElement("input");
    el.previewCwd.placeholder = "工作目录（留空使用核心默认）";
    el.previewCwd.setAttribute("aria-label", "新会话工作目录");
    bindPreviewField(el.previewCwd, ["input", "change"], () => {
      state.preview.cwd = el.previewCwd.value;
    });
    el.previewTitle = document.createElement("input");
    el.previewTitle.placeholder = "会话标题";
    el.previewTitle.setAttribute("aria-label", "新会话标题");
    bindPreviewField(el.previewTitle, ["input", "change"], () => {
      state.preview.title = el.previewTitle.value;
    });
    el.previewModel = document.createElement("select");
    el.previewModel.setAttribute("aria-label", "新会话模型");
    bindPreviewField(el.previewModel, ["change"], () => {
      state.preview.model = el.previewModel.value;
    });
    el.previewNewFields = node("div", "ekd-grid");
    el.previewNewFields.append(field("工作目录", el.previewCwd), field("会话标题", el.previewTitle), field("模型", el.previewModel));
    el.previewExistingNote = node("p", "ekd-note", "已有会话保持自己的模型、目录和标题；这三项不会随交接提交。");
    el.previewExistingNote.hidden = true;

    el.previewSummary = node("p", "ekd-note");
    el.previewSummary.hidden = true;
    el.previewError = node("p", "ekd-status is-error");
    el.previewError.hidden = true;

    const actions = node("div", "ekd-row");
    el.previewConfirm = button("预览", "ekd-primary");
    el.previewConfirm.addEventListener("click", () => void previewHandoff());
    el.previewCommit = button("交接", "ekd-primary");
    el.previewCommit.hidden = true;
    el.previewCommit.addEventListener("click", () => void commitHandoff((preview, current) => {
      if (preview.from === "web" && state.drafts.web === current.text) {
        setDraft("web", "");
        queueDrafts();
      }
    }));
    el.previewExportBtn = node("a", "ekd-export", "导出 Markdown");
    el.previewExportBtn.setAttribute("download", "handoff.md");
    el.previewExportBtn.rel = "noopener";
    el.previewExportBtn.title = "仅导出当前交接正文为 handoff.md，可粘贴至任务接力的普通交接框";
    el.previewExportBtn.hidden = true;
    el.previewExportBtn.addEventListener("click", exportMarkdown);
    actions.append(el.previewConfirm, el.previewCommit, el.previewExportBtn);
    el.previewExportHint = node("p", "ekd-note", "导出的 handoff.md 仅含交接正文，可粘贴至任务接力的普通交接框。");
    el.previewExportHint.hidden = true;

    el.previewResult = node("div", "ekd-msg");
    el.previewResult.hidden = true;
    el.previewResultText = node("div", "ekd-msg-text");
    el.openSessionBtn = button("打开会话");
    el.openSessionBtn.addEventListener("click", () => void openCommitted());
    el.previewResult.append(el.previewResultText, el.openSessionBtn);

    const targetField = node("div", "ekd-grid");
    el.previewTargetFields = targetField;
    targetField.append(field("目标", el.previewTarget), field("模式", el.previewMode));
    pane.append(head, el.previewVariantBar, el.previewText, targetField, el.previewNewFields, el.previewExistingNote, actions, el.previewExportHint, el.previewSummary, el.previewError, el.previewResult);
    return pane;
  }

  return { returnToPicker, openPreview, populatePreviewModels, populatePreviewTargets, previewValues, previewHandoff, commitHandoff, availableCommands, refreshOpenButton, openCommitted, renderPreviewModels, renderPreviewStructure, renderPreview, syncPreviewControls, buildPreviewPane };
}

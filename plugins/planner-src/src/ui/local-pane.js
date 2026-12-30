import { nearBottom, clockText } from './dom.js';
import { buildHandoffText } from '../model/handoff.js';
import { createPlanMarkdownCache } from '../model/markdown.js';
import { localRunLocked, threadCanContinue } from '../state/thread.js';
import { threadActions, PRESETS, effortSelectionState } from '../model/plan.js';

export function createLocalPane(app) {
  const { el, state, node, button, surface, planBlockView, pluginId, iconButton } = app;
  const { actions: panelActions } = app;
  let renderedThread = null;
  let modelChoices = null;
  let effortChoicesKey = null;
  let threadFooter = null;
  const messageViews = new Map();
  function renderThread() {
    const { document } = app;
    const { retryLocal, renderScope } = panelActions;
    renderScope();
    if (!el.threadList) return;
    const stickToBottom = el.threadScroll && nearBottom(el.threadScroll);
    const thread = state.local.thread;
    const effortState = effortSelectionState(state.local);
    if (renderedThread !== (thread?.id || "")) {
      renderedThread = thread?.id || "";
      messageViews.clear();
      el.threadList.replaceChildren();
      threadFooter = node("div", "ekd-list");
      el.threadList.append(threadFooter);
      if (!thread) {
        const empty = node("div", "ekd-empty");
        empty.append(node("strong", "", "从一个目标开始"), node("span", "", "在下方写下想解决的问题和希望达成的结果。"));
        threadFooter.append(empty);
      }
    }
    if (thread) {
      const messages = thread.messages || [];
      const ids = new Set(messages.map(item => item.id));
      for (const [id, view] of messageViews) {
        if (ids.has(id)) continue;
        view.wrapper.remove();
        messageViews.delete(id);
      }
      let cursor = el.threadList.firstElementChild;
      for (const message of messages) {
        let view = messageViews.get(message.id);
        if (!view) {
          view = messageView(message);
          messageViews.set(message.id, view);
        }
        view.update(message, thread.status === "running" && message === messages.at(-1));
        if (view.wrapper !== cursor) el.threadList.insertBefore(view.wrapper, cursor || threadFooter);
        cursor = view.wrapper.nextElementSibling;
      }
      const approval = thread.approval;
      const error = thread.error || "";
      const canContinue = threadCanContinue(thread);
      const footerKey = JSON.stringify([approval?.id, error, canContinue, thread.status]);
      if (threadFooter.dataset.revisionKey !== footerKey) {
        threadFooter.dataset.revisionKey = footerKey;
        threadFooter.replaceChildren();
        if (approval) threadFooter.append(approvalCard(approval));
        if (error) {
          const banner = node("div", thread.status === "truncated" ? "ekd-status" : "ekd-status is-error", error);
          banner.setAttribute("role", "status");
          threadFooter.append(banner);
        }
        if (canContinue) {
          const retry = button(thread.status === "truncated" ? "从截断处继续" : thread.status === "quota" ? "解除等待后继续" : "继续生成");
          retry.classList.add("ekd-retry");
          retry.addEventListener("click", () => void retryLocal());
          const row = node("div", "ekd-row");
          row.append(retry);
          if (thread.status === "quota") {
            const stop = button("解除额度等待");
            stop.classList.add("ekd-release-quota");
            stop.addEventListener("click", () => void panelActions.stopLocal());
            row.append(stop);
          }
          threadFooter.append(row);
        }
      }
      const retry = threadFooter.querySelector(".ekd-retry");
      if (retry) retry.disabled = localRunLocked(state.local) || effortState.invalid;
      const stop = threadFooter.querySelector(".ekd-release-quota");
      if (stop) stop.disabled = localRunLocked(state.local);
    }
    const status = thread?.status || "";
    if (el.runStatus) {
      el.runStatus.textContent = status === "running" ? "生成中…" : status === "quota" ? "等待额度恢复" : status === "truncated" ? "输出已截断" : status === "error" ? "上次未完成" : status === "stopped" ? "已停止" : state.local.operation === "send" ? "准备生成…" : "";
      el.runStatus.hidden = !el.runStatus.textContent;
    }
    if (el.stopBtn) {
      el.stopBtn.hidden = status !== "running";
      el.stopBtn.disabled = state.local.stopping;
    }
    if (el.sendBtn) {
      el.sendBtn.disabled = localRunLocked(state.local) || status === "quota" || effortState.invalid;
      el.sendBtn.textContent = state.local.operation === "send" ? "发送中…" : "发送";
    }
    if (el.threadTitle) el.threadTitle.textContent = thread?.title || "新规划";
    if (el.newThread) el.newThread.disabled = localRunLocked(state.local);
    if (el.workspace) {
      const workspace = thread?.workspace || "";
      el.workspace.textContent = workspace || (surface === "popout" ? "首轮使用弹出时的项目目录" : "首轮使用当前项目目录");
      el.workspace.title = workspace;
    }
    const locked = localRunLocked(state.local) || status === "quota";
    if (el.modelSelect) {
      const models = state.local.models;
      const saved = state.local.model;
      const missing = saved && !models.some(model => model.id === saved) ? saved : "";
      if (!modelChoices || modelChoices.list !== models || modelChoices.missing !== missing) {
        modelChoices = { list: models, missing };
        const choices = missing ? [...models, { id: saved, name: saved + "（目录未列出）" }] : models;
        el.modelSelect.replaceChildren();
        for (const model of choices.length ? choices : [{ id: "", name: "没有可用模型" }]) {
          const option = document.createElement("option");
          option.value = model.id;
          option.textContent = model.name;
          el.modelSelect.append(option);
        }
      }
      el.modelSelect.value = saved;
      el.modelSelect.disabled = locked || !models.length;
    }
    if (el.effortSelect) {
      const nextKey = JSON.stringify([effortState.supported, effortState.effort, effortState.invalid]);
      if (effortChoicesKey !== nextKey) {
        effortChoicesKey = nextKey;
        el.effortSelect.replaceChildren();
        const add = (value, label, disabled = false) => {
          const option = document.createElement("option");
          option.value = value;
          option.textContent = label;
          option.disabled = disabled;
          el.effortSelect.append(option);
        };
        add("", "思考：跟随模型默认");
        for (const level of effortState.supported) add(level, "思考：" + level);
        if (effortState.effort && !effortState.supported.includes(effortState.effort)) {
          add(effortState.effort, effortState.effort + (effortState.invalid ? "（不支持）" : "（待核对）"), true);
        }
      }
      el.effortSelect.hidden = !effortState.supported.length && !effortState.effort;
      el.effortSelect.value = effortState.effort;
      el.effortSelect.disabled = locked || (!state.local.models.length && !effortState.invalid);
      el.effortSelect.classList.toggle("is-invalid", effortState.invalid);
      el.effortSelect.setAttribute("aria-invalid", String(effortState.invalid));
      el.effortSelect.title = effortState.invalid ? effortState.message : "本地规划思考程度";
    }
    if (el.effortNotice) {
      el.effortNotice.hidden = !effortState.invalid;
      el.effortNotice.textContent = effortState.message;
    }
    if (el.presetSelect) {
      el.presetSelect.value = state.local.preset;
      el.presetSelect.disabled = locked;
    }
    if (el.customRow) el.customRow.hidden = state.local.preset !== "custom";
    for (const [key, control] of Object.entries({ context: el.customContext, skills: el.customSkills, tools: el.customTools, readOnly: el.customReadOnly })) {
      if (!control) continue;
      control.checked = key === "readOnly" && !state.local.custom.tools || state.local.custom[key];
      control.disabled = locked || key === "readOnly" && !state.local.custom.tools;
    }
    if (stickToBottom && state.local.thread) {
      el.threadScroll.scrollTop = el.threadScroll.scrollHeight;
    }
  }

  function messageView(message) {
    const { document, navigator, window } = app;
    const { openPreview } = panelActions;
    const mine = message.role === "user";
    const wrapper = node("article", "ekd-msg" + (mine ? " is-mine" : ""));
    wrapper.dataset.messageId = message.id;
    const head = node("div", "ekd-msg-head");
    head.append(node("span", "ekd-who", mine ? "你" : message.role === "assistant" ? "规划" : message.role === "tool" ? "工具" : String(message.role || "")));
    if (message.at) {
      const time = document.createElement("time");
      time.dateTime = message.at;
      time.textContent = clockText(message.at);
      head.append(time);
    }
    wrapper.append(head);
    const details = node("details", "ekd-tool ekd-reasoning");
    const reasoning = node("div");
    const text = node("div");
    reasoning.append(text);
    details.append(node("summary", "", "思考过程"), reasoning);
    const content = node("div", mine ? "ekd-msg-text" : "ekd-plan-text");
    wrapper.append(details, content);
    const actions = node("div", "ekd-msg-actions");
    const copy = button("复制");
    const pick = button("选择交接");
    let current = null;
    let rendered = [];
    const markdown = createPlanMarkdownCache();
    const handoffMessage = item => openPreview(buildHandoffText([item], new Set([item.id]), { sessionTitle: state.local.thread?.title }), "local");
    copy.addEventListener("click", async () => {
      try {
        if (!navigator.clipboard) throw new Error("当前宿主没有剪贴板接口");
        await navigator.clipboard.writeText(current.text || "");
        copy.textContent = "已复制";
      } catch {
        copy.textContent = "复制失败";
      }
      window.setTimeout(() => { copy.textContent = "复制"; }, 1600);
    });
    pick.addEventListener("click", () => handoffMessage(current));
    actions.append(copy, pick);
    wrapper.append(actions);
    return {
      wrapper,
      update(next, streaming) {
        const previous = current;
        current = next;
        const thinking = Boolean(next.reasoning && !next.tool);
        details.toggleAttribute("data-streaming", thinking && streaming);
        if (!previous || previous.reasoning !== next.reasoning || previous.tool !== next.tool || (next.tool && previous.text !== next.text)) {
          details.hidden = !next.reasoning && !next.tool;
          details.toggleAttribute("data-ekdp-thinking", thinking);
          reasoning.toggleAttribute("data-ekdp-thinking-body", thinking);
          if (thinking) reasoning.setAttribute("data-ekdp-thinking-source", next.reasoning);
          else reasoning.removeAttribute("data-ekdp-thinking-source");
          details.firstElementChild.textContent = next.tool ? "工具 · " + next.tool : "思考过程";
          text.textContent = next.tool ? next.text || "" : next.reasoning || "";
        }
        actions.hidden = !next.text?.trim();
        const hideEmpty = !next.text?.trim() && !next.reasoning && !next.tool;
        wrapper.hidden = hideEmpty;
        if (next.tool || previous?.text === next.text) return;
        if (mine) {
          content.textContent = next.text || "";
          return;
        }
        const { blocks, retained } = markdown.update(next.text || "");
        const updated = rendered.slice(0, retained);
        for (let index = retained; index < blocks.length; index++) {
          const block = blocks[index];
          const key = JSON.stringify(block);
          const cached = rendered[index];
          if (key === cached?.key) {
            updated.push(cached);
            continue;
          }
          const view = planBlockView(block, code => handoffMessage({ ...current, text: code, label: "代码段" }));
          content.insertBefore(view, cached?.view || null);
          cached?.view.remove();
          updated.push({ key, view });
        }
        for (const entry of rendered.slice(updated.length)) entry.view.remove();
        rendered = updated;
      },
    };
  }

  function approvalCard(approval) {
    const { approveLocal } = panelActions;
    const card = node("div", "ekd-msg");
    card.append(node("strong", "", "需要审批：" + (approval.title || "工具写入")));
    if (state.local.thread?.workspace) card.append(node("div", "ekd-workspace", "工作目录 · " + state.local.thread.workspace));
    if (approval.detail) card.append(node("div", "ekd-msg-text", approval.detail));
    const row = node("div", "ekd-row");
    const allow = button("允许", "ekd-primary");
    allow.addEventListener("click", () => void approveLocal(approval.id, true));
    const deny = button("拒绝", "ekd-danger");
    deny.addEventListener("click", () => void approveLocal(approval.id, false));
    row.append(allow, deny);
    card.append(row);
    return card;
  }

  function renderHistory() {
    const { document } = app;
    const { renameThread, openThread, deleteThread } = panelActions;
    if (!el.historyList) return;
    el.historyList.replaceChildren();
    if (!state.local.threads.length) {
      el.historyList.append(node("p", "ekd-note", "还没有本插件创建的规划线程。"));
      return;
    }
    const totalThreads = state.local.threads.length;
    const visibleThreads = state.local.showAllThreads ? state.local.threads : state.local.threads.slice(0, 12);
    for (const thread of visibleThreads) {
      const row = node("div", "ekd-item");
      const actions = threadActions(thread, pluginId);
      if (state.local.renamingId === thread.id) {
        const input = document.createElement("input");
        input.type = "text";
        input.className = "ekd-grow";
        input.value = state.local.renameDraft;
        input.setAttribute("aria-label", "规划标题");
        input.maxLength = 200;
        input.title = "最多 200 字节，中文约 66 个字";
        input.addEventListener("input", () => {
          state.local.renameDraft = input.value;
        });
        input.addEventListener("keydown", event => {
          if (event.key === "Enter") {
            event.preventDefault();
            void renameThread(thread.id, input.value);
          } else if (event.key === "Escape") {
            event.preventDefault();
            cancelRename();
          }
        });
        const save = button("保存", "ekd-primary");
        save.disabled = state.local.renameBusy;
        save.addEventListener("click", () => void renameThread(thread.id, input.value));
        const cancel = button("取消");
        cancel.addEventListener("click", () => cancelRename());
        row.append(input, save, cancel);
        el.historyList.append(row);
        queueMicrotask(() => input.focus());
        continue;
      }
      const open = button("", "ekd-grow");
      open.textContent = String(thread.title || "未命名规划");
      open.title = thread.title || "";
      open.addEventListener("click", () => void openThread(thread.id));
      row.append(open, node("small", "", String(thread.status || "")));
      if (state.local.confirmingDelete === thread.id) {
        const yes = button("确认删除", "ekd-danger");
        yes.addEventListener("click", () => void deleteThread(thread.id));
        const no = button("取消");
        no.addEventListener("click", () => {
          state.local.confirmingDelete = "";
          renderHistory();
        });
        row.append(yes, no);
      } else {
        const rename = button("重命名");
        rename.disabled = !actions.canRename || state.local.renameBusy;
        rename.title = actions.canRename ? "修改这个规划线程的标题" : "只能重命名本插件创建的规划线程";
        rename.addEventListener("click", () => startRename(thread));
        const remove = button("删除");
        remove.disabled = !actions.canDelete;
        remove.title = actions.canDelete ? "删除这个规划线程" : "只能删除本插件创建的规划线程";
        remove.addEventListener("click", () => {
          state.local.confirmingDelete = thread.id;
          renderHistory();
        });
        row.append(rename, remove);
      }
      el.historyList.append(row);
    }
    if (totalThreads > 12) {
      const toggle = button(
        state.local.showAllThreads ? "收起多余记录（仅显示前 12 条）" : `显示全部 ${totalThreads} 条`,
        "ekd-grow",
      );
      toggle.addEventListener("click", () => {
        state.local.showAllThreads = !state.local.showAllThreads;
        renderHistory();
      });
      const moreRow = node("div", "ekd-row");
      moreRow.append(toggle);
      el.historyList.append(moreRow);
    }
  }

  function startRename(thread) {
    state.local.renamingId = thread.id;
    state.local.renameDraft = String(thread.title || "");
    state.local.confirmingDelete = "";
    renderHistory();
  }

  function cancelRename() {
    state.local.renamingId = "";
    state.local.renameDraft = "";
    renderHistory();
  }

  function buildLocalPane() {
    const pane = node("div", "ekd-view");
    el.localPane = pane;
    el.threadScroll = node("div", "ekd-scroll");
    el.threadList = node("div", "ekd-list");
    renderedThread = null;
    modelChoices = null;
    effortChoicesKey = null;
    el.threadScroll.append(el.threadList);
    pane.append(el.threadScroll);
    return pane;
  }

  function buildComposer() {
    const { document } = app;
    const { setDraft, queueDrafts, sendLocal, changePlannerSettings, stopLocal } = panelActions;
    const composer = node("div", "ekd-composer");
    el.composer = composer;
    el.draft = document.createElement("textarea");
    el.draft.placeholder = "描述要规划的问题；Ctrl/Cmd+Enter 发送";
    el.draft.setAttribute("aria-label", "规划内容");
    el.draft.value = state.drafts.local;
    el.draft.addEventListener("input", () => {
      state.local.draftRevision++;
      setDraft("local", el.draft.value);
      queueDrafts();
    });
    el.draft.addEventListener("keydown", event => {
      if (!event.isComposing && (event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        void sendLocal();
      }
    });
    el.workspace = node("div", "ekd-workspace");
    composer.append(el.workspace, el.draft);
    const foot = node("div", "ekd-foot");
    el.runStatus = node("span", "ekd-status");
    el.runStatus.setAttribute("role", "status");
    el.runStatus.hidden = true;
    el.modelSelect = document.createElement("select");
    el.modelSelect.setAttribute("aria-label", "规划模型");
    el.modelSelect.addEventListener("change", () => {
      if (localRunLocked(state.local)) return;
      state.local.model = el.modelSelect.value;
      void changePlannerSettings();
    });
    effortChoicesKey = null;
    el.effortSelect = document.createElement("select");
    el.effortSelect.setAttribute("aria-label", "思考程度");
    el.effortSelect.hidden = true;
    el.effortSelect.addEventListener("change", () => {
      if (localRunLocked(state.local)) return;
      state.local.effort = el.effortSelect.value;
      void changePlannerSettings();
    });
    el.presetSelect = document.createElement("select");
    el.presetSelect.setAttribute("aria-label", "规划预设");
    for (const preset of PRESETS) {
      const option = document.createElement("option");
      option.value = preset.id;
      option.textContent = preset.label;
      option.title = preset.hint;
      el.presetSelect.append(option);
    }
    el.presetSelect.addEventListener("change", () => {
      if (localRunLocked(state.local)) return;
      state.local.preset = el.presetSelect.value;
      void changePlannerSettings();
    });
    el.stopBtn = iconButton("stop", "停止生成");
    el.stopBtn.hidden = true;
    el.stopBtn.addEventListener("click", () => void stopLocal());
    el.sendBtn = button("发送", "ekd-primary");
    el.sendBtn.addEventListener("click", () => void sendLocal());
    foot.append(el.modelSelect, el.effortSelect, el.presetSelect, el.runStatus, node("span", "ekd-spacer"), el.stopBtn, el.sendBtn);
    composer.append(foot);

    el.customRow = node("div", "ekd-foot");
    el.customRow.hidden = true;
    const toggle = (label, key) => {
      const wrap = document.createElement("label");
      wrap.className = "ekd-chip";
      wrap.style.display = "inline-flex";
      wrap.style.alignItems = "center";
      wrap.style.gap = "4px";
      const box = document.createElement("input");
      box.type = "checkbox";
      box.addEventListener("change", () => {
        if (localRunLocked(state.local)) return;
        state.local.custom[key] = box.checked;
        void changePlannerSettings();
      });
      wrap.append(box, document.createTextNode(label));
      return { wrap, box };
    };
    const context = toggle("注入上下文", "context");
    const skills = toggle("加载 Skill", "skills");
    const tools = toggle("开放工具", "tools");
    el.customContext = context.box;
    el.customSkills = skills.box;
    el.customTools = tools.box;
    const readOnly = toggle("只读工具", "readOnly");
    el.customReadOnly = readOnly.box;
    el.customRow.append(context.wrap, skills.wrap, tools.wrap, readOnly.wrap);
    composer.append(el.customRow);
    el.effortNotice = node("div", "ekd-status is-error");
    el.effortNotice.setAttribute("role", "status");
    el.effortNotice.hidden = true;
    composer.append(el.effortNotice);
    return composer;
  }

  return { renderThread, messageView, approvalCard, renderHistory, startRename, cancelRename, buildLocalPane, buildComposer };
}

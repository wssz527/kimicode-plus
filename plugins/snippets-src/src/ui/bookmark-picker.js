import { createBookmark, MAX_BOOKMARKS } from "../state/bookmarks.js";
import { formatShortTime } from "../model/excerpt.js";
import { privacyStatus, redactContent } from "../model/redact-rules.js";
import { button, createIcon, el } from "./dom.js";

export function createBookmarkCard(doc, bm, store) {
  const { ctx, setNotice, insertPromptText, mutateBookmarks } = store;

  const card = el(doc, "article", "ekdp-snip-card");
  const meta = el(doc, "div", "ekdp-snip-card-meta");
  meta.appendChild(el(doc, "span", `ekdp-snip-badge${bm.role === "user" ? " ekdp-snip-badge--accent" : " ekdp-snip-badge--ok"}`, bm.role === "user" ? "用户" : "助手"));
  meta.appendChild(el(doc, "span", "", bm.sessionTitle));
  const t = formatShortTime(bm.createdAt);
  if (t) meta.appendChild(el(doc, "span", "", `· ${t}`));
  for (const tag of bm.tags) {
    meta.appendChild(el(doc, "span", "ekdp-snip-badge", `#${tag}`));
  }
  card.appendChild(meta);
  if (bm.note) {
    card.appendChild(el(doc, "div", "ekdp-snip-card-title", bm.note));
  }
  card.appendChild(el(doc, "div", "ekdp-snip-preview", bm.excerpt));

  const acts = el(doc, "div", "ekdp-snip-actions");
  if (bm.sessionId && typeof ctx?.sessions?.open === "function") {
    const openBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--xs");
    openBtn.type = "button";
    openBtn.appendChild(createIcon(doc, "external", 12));
    openBtn.appendChild(el(doc, "span", "", "跳转会话"));
    openBtn.addEventListener("click", async () => {
      try {
        await ctx.sessions.open(bm.sessionId);
        setNotice("ok", `已切换到「${bm.sessionTitle}」。`);
      } catch (err) {
        setNotice("danger", `打开会话失败：${err?.message || err}`);
      }
    });
    acts.appendChild(openBtn);
  }

  const quoteBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--xs");
  quoteBtn.type = "button";
  quoteBtn.appendChild(createIcon(doc, "send", 12));
  quoteBtn.appendChild(el(doc, "span", "", "引用插入"));
  quoteBtn.addEventListener("click", () => {
    const quoted = `> [摘录自 ${bm.sessionTitle}]\n${bm.excerpt.split("\n").map(l => `> ${l}`).join("\n")}\n\n`;
    void insertPromptText(doc, quoted, "", null);
  });
  acts.appendChild(quoteBtn);

  const delBtn = el(doc, "button", "ekdp-snip-btn ekdp-snip-btn--ghost ekdp-snip-btn--danger ekdp-snip-btn--xs");
  delBtn.type = "button";
  delBtn.title = "删除书签";
  delBtn.appendChild(createIcon(doc, "trash", 13));
  delBtn.addEventListener("click", async () => {
    if (store.storageLoadFailed) {
      setNotice("danger", store.storageLoadNotice, 0);
      return;
    }
    try {
      await mutateBookmarks(list => list.filter(item => item.id !== bm.id));
      if (store.storageLoadFailed) {
        setNotice("danger", store.storageLoadNotice, 0);
        return;
      }
    } catch (err) {
      setNotice("danger", `删除书签失败：${err?.message || err}`);
      return;
    }
    setNotice("ok", "已移除书签。");
  });
  acts.appendChild(delBtn);

  card.appendChild(acts);
  return card;
}

export function mountBookmarkPicker(doc, container, store) {
  const { state, ctx, setNotice } = store;
  const picker = el(doc, "section", "ekdp-snip-card");
  const head = el(doc, "div", "ekdp-snip-card-head");
  const refresh = button(doc, "同步会话", () => void store.loadCurrentSession({ force: true }));
  head.append(el(doc, "div", "ekdp-snip-card-title", "从当前会话收藏消息"), refresh);
  const message = el(doc, "div", "ekdp-snip-card-meta");
  const form = el(doc, "div", "ekdp-snip-stack");
  const select = el(doc, "select", "ekdp-snip-select");
  select.setAttribute("aria-label", "选择要收藏的消息");
  select.addEventListener("change", () => { state.bookmarkDraftMessageId = select.value; });
  const row = el(doc, "div", "ekdp-snip-form-row");
  const note = el(doc, "input", "ekdp-snip-input");
  note.placeholder = "备注（可选）";
  note.setAttribute("aria-label", note.placeholder);
  note.value = state.bookmarkDraftNote;
  note.addEventListener("input", () => { state.bookmarkDraftNote = note.value; });
  const tags = el(doc, "input", "ekdp-snip-input");
  tags.placeholder = "标签，如 结论, 方案";
  tags.setAttribute("aria-label", tags.placeholder);
  tags.value = state.bookmarkDraftTags;
  tags.addEventListener("input", () => { state.bookmarkDraftTags = tags.value; });
  row.append(note, tags);
  const pathNote = el(doc, "div", "ekdp-snip-card-meta");
  const actions = el(doc, "div", "ekdp-snip-actions");
  const prefs = button(doc, "调整路径遮盖", () => {
    state.activeTab = "export";
    store.notifyAll();
  }, "ekdp-snip-btn--ghost");
  const save = button(doc, "脱敏收藏该消息", async () => {
    if (!store.canUseLoadedSession() || store.storageLoadFailed || !store.storageReady || saving) return;
    const selected = state.currentMessages.find(item => item.id === state.bookmarkDraftMessageId);
    if (!selected) return;
    const draft = { note: state.bookmarkDraftNote, tags: state.bookmarkDraftTags };
    const { item, result } = createBookmark({
      message: selected, sessionId: state.loadedSessionId, sessionTitle: state.currentSessionTitle,
      ...draft, redactPaths: state.exportRedactPaths,
    }, ctx.redact);
    saving = true;
    update();
    try {
      const saved = await store.mutateBookmarks(list => [item, ...list].slice(0, MAX_BOOKMARKS));
      if (!saved) return;
      if (state.bookmarkDraftNote === draft.note) note.value = state.bookmarkDraftNote = "";
      if (state.bookmarkDraftTags === draft.tags) tags.value = state.bookmarkDraftTags = "";
      setNotice("ok", `已收藏。${privacyStatus(result)}。`);
    } catch {
      setNotice("danger", "收藏未保存，备注和标签已保留。", 0, { label: "重试", run: () => save.click() });
    } finally {
      saving = false;
      update();
    }
  }, "ekdp-snip-btn--primary");
  actions.append(prefs, save);
  form.append(select, row, pathNote, actions);
  picker.append(head, message, form);
  container.appendChild(picker);
  let lastMessages;
  let lastPaths;
  let saving = false;

  function update() {
    refresh.disabled = state.loadingSession;
    refresh.textContent = state.loadingSession ? "读取中…" : "同步会话";
    const ready = store.canUseLoadedSession();
    const haveMessages = ready && state.currentMessages.length > 0;
    form.hidden = !haveMessages;
    message.hidden = haveMessages;
    message.textContent = state.loadingSession ? "正在读取当前会话内容…" : state.sessionError || (ready
      ? "当前会话暂无可收藏的文本消息。" : "打开任意聊天，就能收藏其中的回答。");
    save.disabled = !haveMessages || !store.storageReady || store.storageLoadFailed || saving;
    save.textContent = saving ? "正在收藏…" : "脱敏收藏该消息";
    pathNote.textContent = state.exportRedactPaths ? "保存前会遮盖已知凭据、文件路径和内网地址。" : "保存前会遮盖已知凭据，文件路径和内网地址可能保留。";
    if (!haveMessages || (lastMessages === state.currentMessages && lastPaths === state.exportRedactPaths)) return;
    lastMessages = state.currentMessages;
    lastPaths = state.exportRedactPaths;
    const recent = state.currentMessages.slice(-30).reverse();
    if (!recent.some(item => item.id === state.bookmarkDraftMessageId)) state.bookmarkDraftMessageId = recent[0].id;
    select.replaceChildren(...recent.map(item => {
      const preview = redactContent(ctx.redact, item.text, state.exportRedactPaths).text.replace(/\s+/g, " ").slice(0, 56);
      const option = el(doc, "option", "", `[${item.role === "user" ? "用户" : "助手"}] ${preview}`);
      option.value = item.id;
      return option;
    }));
    select.value = state.bookmarkDraftMessageId;
  }
  return update;
}

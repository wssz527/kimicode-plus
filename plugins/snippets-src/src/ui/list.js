import { searchBookmarks, searchPrompts } from "../model/search.js";
import { createBookmarkCard, mountBookmarkPicker } from "./bookmark-picker.js";
import { button, el, setPressed } from "./dom.js";
import { createPromptEmptyState } from "./onboarding.js";
import { createPromptCard, renderPromptEditor } from "./prompt-editor.js";

export function createKeyedList(container, createRow, keyOf = item => item.id, same = Object.is) {
  const entries = new Map();
  return function update(items) {
    const scrollTop = container.scrollTop;
    const needed = new Set(items.map(keyOf));
    for (const [id, entry] of entries) {
      if (!needed.has(id)) {
        entry.node.remove();
        entries.delete(id);
      }
    }
    for (const [index, item] of items.entries()) {
      const id = keyOf(item);
      const previous = entries.get(id);
      const node = previous && same(previous.item, item) ? previous.node : createRow(item);
      if (previous && previous.node !== node) previous.node.remove();
      const before = container.children[index];
      if (before !== node) {
        if (before && typeof container.insertBefore === "function") container.insertBefore(node, before);
        else container.appendChild(node);
      }
      entries.set(id, { item, node });
    }
    if (container.scrollTop !== scrollTop) container.scrollTop = scrollTop;
  };
}

export function bindSearch(input, onSearch) {
  let composing = false;
  let queued = false;
  function schedule(evt) {
    if (composing || evt?.isComposing || queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (!composing && input.isConnected !== false) onSearch(input.value);
    });
  }
  input.addEventListener("compositionstart", () => { composing = true; });
  input.addEventListener("compositionend", () => {
    composing = false;
    schedule();
  });
  input.addEventListener("input", schedule);
}

export function mountLibrary(doc, body, store, type, { hasNoticeBar = false } = {}) {
  const { state } = store;
  const prompts = type === "prompts";
  const queryKey = prompts ? "promptSearch" : "bookmarkSearch";
  const filterKey = prompts ? "promptCategory" : "bookmarkTag";
  const control = el(doc, "header", "ekdp-snip-library-controls");
  const toolbar = el(doc, "div", "ekdp-snip-toolbar");
  const chips = el(doc, "div", "ekdp-snip-chips");
  const search = el(doc, "input", "ekdp-snip-input ekdp-snip-search");
  const placeholder = prompts ? "搜索标题、内容或标签…" : "搜索书签内容、备注或会话名…";
  search.type = "search";
  search.placeholder = placeholder;
  search.setAttribute("aria-label", placeholder);
  search.value = state[queryKey];
  toolbar.appendChild(search);
  const add = prompts ? button(doc, "新建", () => {
    if (store.disposed || !store.storageReady || store.storageLoadFailed) return;
    state.editingPrompt = { id: "", title: "", category: "通用", tagsText: "", body: "", pinned: false };
    state.variableFill = null;
    store.notifyAll();
  }, "ekdp-snip-btn--primary") : null;
  if (add) toolbar.appendChild(add);
  control.append(toolbar, chips);

  const form = el(doc, "div", "ekdp-snip-stack");
  const updatePicker = prompts ? null : mountBookmarkPicker(doc, form, store);
  const results = el(doc, "div", "ekdp-snip-stack ekdp-snip-results");
  const rows = el(doc, "div", "ekdp-snip-stack");
  const empty = el(doc, "div", "ekdp-snip-empty");
  const retry = button(doc, "重新加载", () => void store.reloadPersistedState());
  const starter = prompts ? createPromptEmptyState(doc, store) : null;
  results.append(rows, empty, retry);
  if (starter) results.appendChild(starter);
  body.append(...(prompts ? [control, form, results] : [form, control, results]));

  let lastForm = null;
  let chipUpdateQueued = false;
  const chipNodes = new Map();
  const updateRows = createKeyedList(rows, item => prompts ? createPromptCard(doc, item, store) : createBookmarkCard(doc, item, store));
  const updateChips = createKeyedList(chips, text => {
    const chip = button(doc, prompts || text === "全部" ? text : `#${text}`, () => {
      state[filterKey] = text;
      if (chipUpdateQueued) return;
      chipUpdateQueued = true;
      queueMicrotask(() => {
        chipUpdateQueued = false;
        if (!store.disposed && chips.isConnected !== false) renderResults();
      });
    }, "ekdp-snip-chip");
    chipNodes.set(text, chip);
    return chip;
  }, text => text);

  let desiredScrollTop = body.scrollTop;
  let restoredScrollTop = body.scrollTop;
  function renderResults() {
    if (store.disposed) return;
    if (body.scrollTop !== restoredScrollTop) desiredScrollTop = body.scrollTop;
    const canShowItems = store.hasLoadedStorage ?? (store.storageReady && !store.storageLoadFailed);
    const list = canShowItems ? state[type] : [];
    const choices = ["全部", ...new Set((prompts ? list.map(item => item.category) : list.flatMap(item => item.tags)).filter(value => value !== "全部"))];
    if (!choices.includes(state[filterKey])) state[filterKey] = "全部";
    const shownChoices = choices.length > 1 ? (prompts ? choices : choices.slice(0, 12)) : [];
    if (!shownChoices.includes(state[filterKey])) state[filterKey] = "全部";
    updateChips(shownChoices);
    for (const key of chipNodes.keys()) {
      if (!shownChoices.includes(key)) chipNodes.delete(key);
      else setPressed(chipNodes.get(key), key === state[filterKey]);
    }
    const filtered = !canShowItems ? [] : prompts
      ? searchPrompts(list, state[queryKey], state[filterKey]) : searchBookmarks(list, state[queryKey], state[filterKey]);
    updateRows(filtered);
    const noticeHandlesError = hasNoticeBar && Boolean(state.notice?.storageError);
    const showLoading = !canShowItems && !store.storageReady;
    const showFailed = !canShowItems && store.storageReady && store.storageLoadFailed && !noticeHandlesError;
    if (showLoading) {
      empty.hidden = false;
      empty.textContent = "正在加载已保存的内容…";
    } else if (showFailed) {
      empty.hidden = false;
      empty.textContent = store.storageLoadNotice;
    } else if (!canShowItems && store.storageLoadFailed) {
      empty.hidden = true;
      empty.textContent = "";
    } else {
      empty.hidden = filtered.length > 0;
      empty.textContent = list.length ? "没有匹配结果，试试清除搜索或筛选。" : prompts ? "还没有常用提示词，可以新建一条或先试用示例。"
        : "还没有收藏，可以从当前会话保存一条有用的回答。";
    }
    retry.hidden = !(store.storageLoadFailed && !noticeHandlesError && (!canShowItems || !hasNoticeBar));
    if (starter) starter.hidden = !canShowItems || !store.storageReady || store.storageLoadFailed || list.length > 0;
    if (body.scrollTop !== desiredScrollTop) body.scrollTop = desiredScrollTop;
    restoredScrollTop = body.scrollTop;
  }

  bindSearch(search, value => {
    if (store.disposed) return;
    state[queryKey] = value;
    renderResults();
  });
  return {
    update() {
      if (store.disposed) return;
      if (add) add.disabled = !store.storageReady || store.storageLoadFailed;
      if (prompts) {
        const draft = state.variableFill || state.editingPrompt;
        if (lastForm !== draft) {
          lastForm = draft;
          form.replaceChildren();
          renderPromptEditor(doc, form, store);
        }
      } else {
        updatePicker();
      }
      renderResults();
    },
  };
}

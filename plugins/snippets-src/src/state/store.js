import { extractSessionMessages } from "../model/excerpt.js";
import { copyText } from "../services/clipboard.js";
import { captureComposerSelection, findActiveComposerInput, insertIntoComposer } from "../services/composer.js";
import { createItemShardStore } from "../services/chunk-store.js";
import { createPrefs } from "../services/prefs.js";
import { normalizeBookmarks } from "./bookmarks.js";
import { createDownloads } from "./export.js";
import { extractTemplateVariables, normalizeSnippetStore } from "./prompts.js";

const storageLoadNotice = "提示词与收藏读取失败，已暂停写入以保护已有内容。请重新加载。";

export function createStore(ctx) {
  const state = {
    scheme: ctx.ui?.theme?.()?.scheme === "dark" ? "dark" : "light",
    activeTab: "prompts",
    notice: null,
    prompts: [],
    promptSearch: "",
    promptCategory: "全部",
    editingPrompt: null,
    variableFill: null,
    bookmarks: [],
    bookmarkSearch: "",
    bookmarkTag: "全部",
    bookmarkDraftMessageId: "",
    bookmarkDraftNote: "",
    bookmarkDraftTags: "",
    requestedSessionId: "",
    loadedSessionId: "",
    currentSessionTitle: "",
    currentMessages: [],
    loadingSession: false,
    sessionError: "",
    exportSource: "session",
    exportSelectedIds: new Set(),
    exportRedactPaths: true,
    exportCardScheme: "dark",
    exportPreviewMode: "markdown",
  };
  const listeners = new Set();
  const activeTimers = new Set();
  const downloads = createDownloads();
  const prefs = createPrefs(ctx.storage);
  const collections = {
    prompts: createItemShardStore(ctx.storage, { indexKey: "snippets_prompt_index_v1", legacyKey: "snippets_prompts_v1", label: "提示词" }),
    bookmarks: createItemShardStore(ctx.storage, { indexKey: "snippets_bookmark_index_v1", legacyKey: "snippets_bookmarks_v1", label: "书签" }),
  };
  const selections = new WeakMap();
  let disposed = false;
  let storageReady = false;
  let storageLoadFailed = false;
  let loadPromise;
  let writes = Promise.resolve();
  let prefsRevision = 0;
  let sessionRevision = 0;
  let useTimer;
  let pendingUses = new Map();

  function notifyAll() {
    if (disposed) return;
    for (const listener of listeners) listener();
  }

  function setTrackedTimeout(fn, delay) {
    const id = setTimeout(() => {
      activeTimers.delete(id);
      if (!disposed) fn();
    }, delay);
    activeTimers.add(id);
    return id;
  }

  function setNotice(tone, text, ttl = 3600, action = null) {
    if (disposed) return;
    const notice = { tone, text, action };
    state.notice = notice;
    notifyAll();
    if (ttl > 0) setTrackedTimeout(() => {
      if (state.notice !== notice) return;
      state.notice = null;
      notifyAll();
    }, ttl);
  }

  function enqueue(job) {
    const result = writes.then(job);
    writes = result.catch(() => {});
    return result;
  }

  async function load() {
    try {
      const [oldPrompts, oldBookmarks, loadedPrefs] = await Promise.all([
        collections.prompts.read(), collections.bookmarks.read(), prefs.read(),
      ]);
      if (disposed) return;
      let prompts = normalizeSnippetStore(oldPrompts.exists ? { items: oldPrompts.items } : null).items;
      let bookmarks = normalizeBookmarks(oldBookmarks.items, ctx.redact);
      Object.assign(state, loadedPrefs, { prompts, bookmarks });
      if (ctx.storage?.set) {
        if (!oldPrompts.exists || oldPrompts.needsMigration || JSON.stringify(oldPrompts.items) !== JSON.stringify(prompts)) {
          prompts = await collections.prompts.persist(prompts, { verify: true }) ?? prompts;
        }
        if (oldBookmarks.exists) bookmarks = await collections.bookmarks.persist(bookmarks, { verify: true }) ?? bookmarks;
        state.prompts = prompts;
        state.bookmarks = bookmarks;
      }

    } catch {
      storageLoadFailed = true;
      ctx.log?.("warn", "读取或迁移提示词与收藏失败");
      setNotice("danger", storageLoadNotice, 0, { label: "重新加载", run: () => void reloadPersistedState() });
    } finally {
      storageReady = true;
      notifyAll();
    }
  }

  async function reloadPersistedState() {
    if (disposed || !storageReady || !storageLoadFailed) return;
    storageReady = false;
    storageLoadFailed = false;
    state.notice = null;
    loadPromise = load();
    notifyAll();
    await loadPromise;
    if (!storageLoadFailed) setNotice("ok", `已重新加载 ${state.prompts.length} 条提示词和 ${state.bookmarks.length} 条书签。`);
  }

  function writeCollection(key, mutator, flush = false) {
    if (disposed || storageLoadFailed) return Promise.resolve(null);
    return enqueue(async () => {
      await loadPromise;
      if ((!flush && disposed) || storageLoadFailed) return null;
      const previous = state[key];
      const next = mutator(previous);
      if (!Array.isArray(next)) return previous;
      try {
        const saved = await collections[key].persist(next);
        const committed = Array.isArray(saved) ? saved : next;
        state[key] = committed;
        notifyAll();
        return committed;
      } catch (error) {
        if (error?.storageNeedsReload) {
          storageLoadFailed = true;
          setNotice("danger", storageLoadNotice, 0, { label: "重新加载", run: () => void reloadPersistedState() });
          return null;
        }
        throw error;
      }
    });
  }

  function mutatePrefs(patch) {
    if (!storageReady || storageLoadFailed || disposed) return Promise.resolve(null);
    const revision = ++prefsRevision;
    Object.assign(state, patch);
    notifyAll();
    return enqueue(async () => {
      try {
        const saved = await prefs.persist(patch);
        if (revision === prefsRevision && saved) {
          Object.assign(state, saved);
          notifyAll();
        }
        return saved;
      } catch {
        if (revision === prefsRevision) {
          Object.assign(state, prefs.current());
          setNotice("danger", "导出偏好未保存，已恢复上次设置。", 0, { label: "重试", run: () => void mutatePrefs(patch) });
        }
        return null;
      }
    });
  }

  function flushUses() {
    clearTimeout(useTimer);
    useTimer = undefined;
    if (pendingUses.size === 0) return Promise.resolve();
    const batch = pendingUses;
    pendingUses = new Map();
    return writeCollection("prompts", items => items.map(item => {
      const update = batch.get(item.id);
      return update ? { ...item, useCount: item.useCount + update.count, updatedAt: Math.max(item.updatedAt, update.at) } : item;
    }), true).catch(() => {
      for (const [id, update] of batch) {
        const pending = pendingUses.get(id);
        pendingUses.set(id, { count: update.count + (pending?.count || 0), at: Math.max(update.at, pending?.at || 0) });
      }
      ctx.log?.("warn", "提示词使用次数未保存");
      setNotice("warn", "提示词已使用，使用次数尚未保存。", 0, { label: "重试", run: () => void flushUses() });
    });
  }

  function recordUse(id) {
    if (!id || disposed || !ctx.storage?.set) return;
    pendingUses.set(id, { count: (pendingUses.get(id)?.count || 0) + 1, at: Date.now() });
    clearTimeout(useTimer);
    useTimer = setTimeout(flushUses, 1500);
  }

  function getActiveSessionId() {
    for (const [owner, method] of [[ctx.sessions, "activeId"], [ctx, "activeSessionId"]]) {
      try {
        const id = owner?.[method]?.();
        if (id) return String(id).trim();
      } catch {}
    }
    return "";
  }

  async function loadCurrentSession({ force = false } = {}) {
    const sid = getActiveSessionId();
    if (disposed || (!force && state.requestedSessionId === sid && (state.loadingSession || state.loadedSessionId === sid))) return;
    const revision = ++sessionRevision;
    const changed = sid !== state.requestedSessionId;
    const selectDefault = changed || (!state.loadedSessionId && state.exportSelectedIds.size === 0);
    Object.assign(state, { requestedSessionId: sid, loadedSessionId: "", currentSessionTitle: "", currentMessages: [], loadingSession: Boolean(sid), sessionError: "" });
    if (changed) {
      state.exportSelectedIds.clear();
      state.bookmarkDraftMessageId = "";
    }
    notifyAll();
    if (!sid) return;
    const [view, history] = await Promise.all([
      Promise.resolve().then(() => ctx.core?.request?.("sessions.view", { id: sid })).catch(() => null),
      Promise.resolve().then(() => ctx.sessions?.history?.({ id: sid, pageSize: 60 })).catch(() => null),
    ]);
    if (disposed || revision !== sessionRevision) return;
    if (getActiveSessionId() !== sid) {
      void loadCurrentSession();
      return;
    }
    const messages = extractSessionMessages(view, history);
    const title = String(view?.session?.title || view?.title || "").trim() || `会话 ${sid.slice(0, 8)}`;
    Object.assign(state, {
      loadedSessionId: view || history ? sid : "",
      currentSessionTitle: title,
      currentMessages: messages,
      loadingSession: false,
      sessionError: view || history ? "" : "无法读取当前会话记录，请确认核心服务已连接后重试。",
    });
    const availableIds = new Set(messages.map(item => item.id));
    for (const id of state.exportSelectedIds) {
      if (!availableIds.has(id)) state.exportSelectedIds.delete(id);
    }
    if (selectDefault) for (const item of messages.slice(-8)) state.exportSelectedIds.add(item.id);
    notifyAll();
  }

  function canUseLoadedSession() {
    return Boolean(state.loadedSessionId && !state.loadingSession && state.loadedSessionId === getActiveSessionId());
  }

  function rememberComposerSelection(doc, anchorEl) {
    const target = findActiveComposerInput(doc, anchorEl);
    const range = captureComposerSelection(doc, target);
    if (range) selections.set(target, range);
  }

  async function insertPromptText(doc, text, promptId = "", anchorEl = null) {
    const target = findActiveComposerInput(doc, anchorEl);
    const composer = ctx.composer?.insertText ? ctx.composer : ctx.ui?.composer;
    if (await insertIntoComposer(doc, text, { composer, target, selection: selections.get(target) })) {
      recordUse(promptId);
      setNotice("ok", "已插入到输入框。");
      return true;
    }
    const copy = async () => {
      if (await copyText(doc, text)) {
        recordUse(promptId);
        setNotice("warn", "无法插入当前输入框，已复制到剪贴板，可直接粘贴。");
        return true;
      }
      setNotice("danger", "提示词未插入，剪贴板写入受限。请重新聚焦聊天输入框，或重试复制。", 0, { label: "重试复制", run: () => void copy() });
      return false;
    };
    return copy();
  }

  function handleUsePrompt(doc, prompt, { anchorEl = null } = {}) {
    const vars = extractTemplateVariables(prompt.body);
    if (vars.length === 0) return insertPromptText(doc, prompt.body, prompt.id, anchorEl);
    state.variableFill = { promptId: prompt.id, title: prompt.title, body: prompt.body, vars, values: Object.create(null), anchorEl };
    state.editingPrompt = null;
    state.activeTab = "prompts";
    notifyAll();
    return null;
  }

  return {
    ctx, state, storageLoadNotice, notifyAll, setNotice, loadCurrentSession, canUseLoadedSession, getActiveSessionId,
    reloadPersistedState, setTrackedTimeout, rememberComposerSelection, insertPromptText, handleUsePrompt, mutatePrefs,
    mutatePrompts: mutator => writeCollection("prompts", mutator),
    mutateBookmarks: mutator => writeCollection("bookmarks", mutator),
    download: (doc, blob, filename) => !disposed && downloads.download(doc, blob, filename, setTrackedTimeout),
    get disposed() { return disposed; },
    get storageReady() { return storageReady; },
    get storageLoadFailed() { return storageLoadFailed; },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      loadPromise = load();
      void loadCurrentSession();
    },
    dispose() {
      if (disposed) return writes;
      const flushed = flushUses();
      disposed = true;
      listeners.clear();
      for (const timer of activeTimers) clearTimeout(timer);
      activeTimers.clear();
      downloads.dispose();
      return flushed.then(() => writes);
    },
  };
}

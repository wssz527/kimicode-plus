import { extractSessionMessages } from "../model/excerpt.js";
import { copyText } from "../services/clipboard.js";
import { captureComposerSelection, findActiveComposerInput, insertIntoComposer } from "../services/composer.js";
import { createItemShardStore } from "../services/chunk-store.js";
import { createPrefs } from "../services/prefs.js";
import { normalizeBookmarks } from "./bookmarks.js";
import { createDownloads } from "./export.js";
import { extractTemplateVariables, normalizeSnippetStore, renderTemplate } from "./prompts.js";

const storageLoadNotice = "暂时无法读取提示词与收藏。重新加载后即可编辑。";
const LOAD_RETRY_DELAYS = [80, 200];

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
  const activeWaiters = new Set();
  const downloads = createDownloads();
  const prefs = createPrefs(ctx.storage);
  const collections = {
    prompts: createItemShardStore(ctx.storage, { indexKey: "snippets_prompt_index_v1", legacyKey: "snippets_prompts_v1", label: "提示词" }),
    bookmarks: createItemShardStore(ctx.storage, { indexKey: "snippets_bookmark_index_v1", legacyKey: "snippets_bookmarks_v1", label: "书签" }),
  };
  const selections = new WeakMap();
  let disposed = false;
  let storageReady = false;
  let hasLoadedStorage = false;
  let storageLoadFailed = false;
  let inFlightLoad = null;
  let loadPromise;
  let writes = Promise.resolve();
  let prefsRevision = 0;
  let sessionRevision = 0;
  let variableFillToken = 0;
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

  function setNotice(tone, text, ttl = 3600, action = null, extra = null) {
    if (disposed) return null;
    const notice = extra ? { ...extra, tone, text, action } : { tone, text, action };
    state.notice = notice;
    notifyAll();
    if (ttl > 0) setTrackedTimeout(() => {
      if (state.notice !== notice) return;
      state.notice = null;
      notifyAll();
    }, ttl);
    return notice;
  }

  function enqueue(job) {
    const result = writes.then(job);
    writes = result.catch(() => {});
    return result;
  }

  function waitRetryDelay(delay) {
    return new Promise(resolve => {
      if (disposed) {
        resolve(false);
        return;
      }
      let settled = false;
      const finish = ok => {
        if (settled) return;
        settled = true;
        activeWaiters.delete(cancel);
        resolve(ok);
      };
      const id = setTrackedTimeout(() => finish(true), delay);
      const cancel = () => {
        clearTimeout(id);
        activeTimers.delete(id);
        finish(false);
      };
      activeWaiters.add(cancel);
    });
  }

  function notifyStorageLoadFailed() {
    if (disposed) return null;
    if (state.notice?.storageError) return state.notice;
    return setNotice("danger", storageLoadNotice, 0, {
      label: "重新加载",
      run: () => void reloadPersistedState(),
    }, { storageError: true });
  }

  function validateReadResult(result) {
    if (!result || typeof result !== "object" || typeof result.exists !== "boolean") {
      throw new Error("invalid storage read");
    }
    if (result.exists && !Array.isArray(result.items)) {
      throw new Error("invalid storage items");
    }
    return result;
  }

  async function readPersistedSnapshot() {
    let lastError;
    for (let attempt = 0; attempt <= LOAD_RETRY_DELAYS.length; attempt++) {
      if (disposed) return null;
      try {
        const [rawPrompts, rawBookmarks, loadedPrefs] = await Promise.all([
          collections.prompts.read(), collections.bookmarks.read(), prefs.read(),
        ]);
        if (disposed) return null;
        return [validateReadResult(rawPrompts), validateReadResult(rawBookmarks), loadedPrefs];
      } catch (error) {
        lastError = error;
        if (disposed || attempt === LOAD_RETRY_DELAYS.length) break;
        const shouldContinue = await waitRetryDelay(LOAD_RETRY_DELAYS[attempt]);
        if (!shouldContinue || disposed) return null;
      }
    }
    throw lastError;
  }

  function startLoad(priorWrites = Promise.resolve()) {
    if (disposed) return Promise.resolve();
    if (inFlightLoad) return inFlightLoad;
    let task;
    task = (async () => {
      let failed = false;
      try {
        await priorWrites;
        if (disposed) return;
        const snapshot = await readPersistedSnapshot();
        if (!snapshot || disposed) return;
        const [oldPrompts, oldBookmarks, loadedPrefs] = snapshot;
        let prompts = normalizeSnippetStore(oldPrompts.exists ? { items: oldPrompts.items } : null).items;
        let bookmarks = normalizeBookmarks(oldBookmarks.items, ctx.redact);
        if (ctx.storage?.set) {
          if (!oldPrompts.exists || oldPrompts.needsMigration || JSON.stringify(oldPrompts.items) !== JSON.stringify(prompts)) {
            prompts = await collections.prompts.persist(prompts, { verify: true }) ?? prompts;
            if (disposed) return;
          }
          if (oldBookmarks.exists && (oldBookmarks.needsMigration || JSON.stringify(oldBookmarks.items) !== JSON.stringify(bookmarks))) {
            bookmarks = await collections.bookmarks.persist(bookmarks, { verify: true }) ?? bookmarks;
            if (disposed) return;
          }
        }
        if (disposed) return;
        const safePrefs = loadedPrefs && typeof loadedPrefs === "object" ? loadedPrefs : {};
        Object.assign(state, safePrefs, { prompts, bookmarks });
        hasLoadedStorage = true;
        storageLoadFailed = false;
        if (state.notice?.storageError) state.notice = null;
      } catch {
        if (disposed) return;
        failed = true;
        storageLoadFailed = true;
        ctx.log?.("warn", "读取或迁移提示词与收藏失败");
      } finally {
        if (inFlightLoad === task) inFlightLoad = null;
        if (!disposed) {
          storageReady = true;
          if (failed) {
            const hadNotice = Boolean(state.notice?.storageError);
            notifyStorageLoadFailed();
            if (hadNotice) notifyAll();
          } else {
            notifyAll();
          }
        }
      }
    })();
    inFlightLoad = task;
    loadPromise = task;
    return task;
  }

  async function reloadPersistedState() {
    if (disposed) return;
    if (inFlightLoad) return inFlightLoad;
    const priorWrites = writes;
    storageReady = false;
    storageLoadFailed = false;
    if (state.notice?.storageError) state.notice = null;
    const task = startLoad(priorWrites);
    notifyAll();
    await task;
    if (!disposed && !storageLoadFailed && hasLoadedStorage) {
      setNotice("ok", `已重新加载 ${state.prompts.length} 条提示词和 ${state.bookmarks.length} 条书签。`);
    }
  }

  function writeCollection(key, mutator, flush = false) {
    if (disposed || storageLoadFailed) return Promise.resolve(null);
    // A later reload waits for this write. Only wait for the read that preceded it.
    const precedingLoad = loadPromise;
    return enqueue(async () => {
      if (precedingLoad) await precedingLoad;
      if ((!flush && disposed) || storageLoadFailed || !hasLoadedStorage) return null;
      const previous = state[key];
      const next = mutator(previous);
      if (!Array.isArray(next)) return previous;
      try {
        const saved = await collections[key].persist(next);
        const committed = Array.isArray(saved) ? saved : next;
        if (!disposed) {
          state[key] = committed;
          notifyAll();
        }
        return committed;
      } catch (error) {
        if (error?.storageNeedsReload) {
          if (!disposed) {
            storageLoadFailed = true;
            notifyStorageLoadFailed();
          }
          return null;
        }
        throw error;
      }
    });
  }

  function mutatePrefs(patch) {
    if (!storageReady || storageLoadFailed || !hasLoadedStorage || disposed) return Promise.resolve(null);
    const revision = ++prefsRevision;
    Object.assign(state, patch);
    notifyAll();
    return enqueue(async () => {
      if (disposed || storageLoadFailed || !hasLoadedStorage) return null;
      try {
        const saved = await prefs.persist(patch);
        if (!disposed && revision === prefsRevision && saved) {
          Object.assign(state, saved);
          notifyAll();
        }
        return saved;
      } catch {
        if (!disposed && revision === prefsRevision) {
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
      if (disposed) return;
      ctx.log?.("warn", "提示词使用次数未保存");
      setNotice("warn", "提示词已使用，使用次数尚未保存。", 0, { label: "重试", run: () => void flushUses() });
    });
  }

  function recordUse(id) {
    if (!id || disposed || storageLoadFailed || !hasLoadedStorage || !ctx.storage?.set) return;
    pendingUses.set(id, { count: (pendingUses.get(id)?.count || 0) + 1, at: Date.now() });
    clearTimeout(useTimer);
    useTimer = setTimeout(() => {
      if (!disposed) void flushUses();
    }, 1500);
  }

  function readAuthoritativeSession() {
    let hasReader = false;
    let hadError = false;
    for (const [owner, method] of [[ctx.sessions, "activeId"], [ctx, "activeSessionId"]]) {
      if (typeof owner?.[method] !== "function") continue;
      hasReader = true;
      try {
        const raw = owner[method]();
        if (raw === null || raw === undefined) continue;
        if (typeof raw !== "string" && (typeof raw !== "number" || !Number.isFinite(raw))) {
          hadError = true;
          continue;
        }
        const id = String(raw).trim();
        if (id) return { ok: true, id, hasReader: true };
      } catch {
        hadError = true;
      }
    }
    if (hadError) return { ok: false, id: "", hasReader };
    return { ok: true, id: "", hasReader };
  }

  function getActiveSessionId() {
    return readAuthoritativeSession().id;
  }

  function verifyVariableFillSession(vf) {
    if (!vf || !vf.sessionOk) return { ok: false, reason: "read_failed", currentId: "" };
    const current = readAuthoritativeSession();
    if (!current.ok || (vf.sessionHasReader && !current.hasReader) || (!vf.sessionHasReader && current.hasReader && current.id)) {
      return { ok: false, reason: "read_failed", currentId: "" };
    }
    if (current.id !== vf.sessionId) return { ok: false, reason: "session_changed", currentId: current.id };
    return { ok: true, reason: "ok", currentId: current.id };
  }

  function clearVariableFillNotice(vf) {
    if (vf?.notice && state.notice === vf.notice) state.notice = null;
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
    clearVariableFillNotice(state.variableFill);
    const session = readAuthoritativeSession();
    const sessionTitle = session.ok && session.id && state.loadedSessionId === session.id
      ? state.currentSessionTitle
      : "";
    state.variableFill = {
      token: ++variableFillToken,
      promptId: prompt.id,
      title: prompt.title,
      body: prompt.body,
      vars,
      values: Object.create(null),
      anchorEl,
      sessionOk: session.ok,
      sessionId: session.id,
      sessionHasReader: session.hasReader,
      sessionTitle,
      submitting: false,
      notice: null,
    };
    state.editingPrompt = null;
    state.activeTab = "prompts";
    notifyAll();
    return null;
  }

  function cancelVariableFill(vf = state.variableFill) {
    if (disposed || !state.variableFill) return;
    if (vf && state.variableFill !== vf) return;
    clearVariableFillNotice(state.variableFill);
    state.variableFill = null;
    notifyAll();
  }

  async function copyVariableFill(doc, vf = state.variableFill, fallbackText = "") {
    if (disposed) return false;
    const text = vf && state.variableFill === vf
      ? renderTemplate(vf.body, vf.values)
      : (fallbackText || (vf ? renderTemplate(vf.body, vf.values) : ""));
    if (!text) return false;
    if (await copyText(doc, text)) {
      recordUse(vf?.promptId);
      const notice = setNotice("ok", "已复制填充后的提示词到剪贴板，可直接粘贴。");
      if (vf && state.variableFill === vf) vf.notice = notice;
      return true;
    }
    const notice = setNotice("danger", "剪贴板写入受限，未能复制，已保留当前填写内容。", 0, {
      label: "重试复制",
      run: () => void copyVariableFill(doc, vf, text),
    });
    if (vf && state.variableFill === vf) vf.notice = notice;
    return false;
  }

  async function submitVariableFill(doc, vf = state.variableFill, renderedText = null) {
    if (disposed || !vf || state.variableFill !== vf || vf.submitting) return false;
    const token = vf.token;
    const rendered = renderedText === null ? renderTemplate(vf.body, vf.values) : String(renderedText);
    const isStillCurrent = () => !disposed && state.variableFill === vf && vf.token === token;
    const notifyBlocked = reason => {
      const targetLabel = !vf.sessionOk
        ? "原会话"
        : vf.sessionId
          ? (vf.sessionTitle ? `原会话「${vf.sessionTitle}」` : `原会话（${vf.sessionId.slice(0, 8)}）`)
          : "原新对话";
      const message = !vf.sessionOk
        ? "打开时无法读取活动会话，未插入输入框也未自动复制，已保留填写内容。请切回原会话后重新打开，或手动复制。"
        : reason === "read_failed"
          ? `无法读取当前活动会话，未插入输入框也未自动复制，已保留填写内容。请确认并切回${targetLabel}后重试，或手动复制。`
          : `活动会话已切换，未插入当前输入框也未自动复制，已保留填写内容。请切回${targetLabel}后重试，或手动复制。`;
      vf.notice = setNotice("warn", message, 0, {
        label: "复制已填内容",
        run: () => void copyVariableFill(doc, vf, rendered),
      });
    };

    const initialCheck = verifyVariableFillSession(vf);
    if (!initialCheck.ok) {
      notifyBlocked(initialCheck.reason);
      return false;
    }

    vf.submitting = true;
    const canStillInsert = () => isStillCurrent() && verifyVariableFillSession(vf).ok;
    let inserted = false;
    try {
      const target = findActiveComposerInput(doc, vf.anchorEl);
      const composer = ctx.composer?.insertText ? ctx.composer : ctx.ui?.composer;
      inserted = await insertIntoComposer(doc, rendered, {
        composer,
        target,
        selection: selections.get(target),
        canInsert: canStillInsert,
      });
    } finally {
      vf.submitting = false;
    }

    if (inserted) {
      if (disposed) return true;
      recordUse(vf.promptId);
      if (isStillCurrent() && rendered === renderTemplate(vf.body, vf.values)) {
        vf.notice = null;
        state.variableFill = null;
        setNotice("ok", "已插入到输入框。");
      }
      return true;
    }

    if (!isStillCurrent()) return false;

    const afterCheck = verifyVariableFillSession(vf);
    if (!afterCheck.ok) {
      notifyBlocked(afterCheck.reason);
      return false;
    }

    vf.notice = setNotice("warn", "无法插入当前输入框，已保留填写内容。请重新聚焦聊天输入框后重试，或手动复制。", 0, {
      label: "复制已填内容",
      run: () => void copyVariableFill(doc, vf, rendered),
    });
    return false;
  }

  return {
    ctx, state, storageLoadNotice, notifyAll, setNotice, notifyStorageLoadFailed, loadCurrentSession, canUseLoadedSession, getActiveSessionId,
    reloadPersistedState, setTrackedTimeout, rememberComposerSelection, insertPromptText, handleUsePrompt,
    submitVariableFill, copyVariableFill, cancelVariableFill, mutatePrefs,
    mutatePrompts: mutator => writeCollection("prompts", mutator),
    mutateBookmarks: mutator => writeCollection("bookmarks", mutator),
    download: (doc, blob, filename) => !disposed && downloads.download(doc, blob, filename, setTrackedTimeout),
    get disposed() { return disposed; },
    get storageReady() { return storageReady; },
    get hasLoadedStorage() { return hasLoadedStorage; },
    get storageLoadFailed() { return storageLoadFailed; },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      if (disposed) return;
      if (!inFlightLoad && !hasLoadedStorage) startLoad();
      void loadCurrentSession();
    },
    dispose() {
      if (disposed) return writes;
      const flushed = flushUses();
      disposed = true;
      listeners.clear();
      for (const cancel of [...activeWaiters]) cancel();
      activeWaiters.clear();
      for (const timer of activeTimers) clearTimeout(timer);
      activeTimers.clear();
      downloads.dispose();
      return flushed.then(() => writes);
    },
  };
}

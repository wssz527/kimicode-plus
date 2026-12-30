import { loadPlannerModels, normalizeModelItems, errorText, renamePlannerThread } from '../services/planner-api.js';
import { planOptions, plannerSettings, effortSelectionState } from '../model/plan.js';

export function localRunLocked(local) {
  return Boolean(local.operation || local.stopping || local.thread?.status === "running");
}

export function threadCanContinue(thread) {
  return Boolean(thread && thread.status !== "running" && !thread.approval &&
    (thread.canContinue || ["quota", "error", "truncated"].includes(thread.status)));
}

function sameSettings(a, b) {
  return Boolean(a && b && a.model === b.model && a.preset === b.preset &&
    (a.options?.effort ?? "") === (b.options?.effort ?? "") &&
    Object.keys(b.options).every(key => key === "effort" || a.options?.[key] === b.options[key]));
}

function confirmsSettings(thread, input) {
  return (!input.options?.effort || (Number.isSafeInteger(thread?.revision) && thread.revision > 0)) &&
    sameSettings(thread && { ...thread, preset: thread.preset || plannerSettings(thread).preset }, input);
}

export function createPlannerConfigQueue(apply, accept) {
  let epoch = 0;
  let latest = null;
  let tail = Promise.resolve();

  function submit(id, input) {
    const ticket = { id, input, epoch: ++epoch, failed: false };
    latest = ticket;
    ticket.done = tail.then(async () => {
      if (ticket.epoch !== epoch) return;
      const snapshot = await apply(id, input);
      if (ticket.epoch === epoch) accept(snapshot);
    }).catch(error => {
      ticket.failed = true;
      if (ticket.epoch === epoch) throw error;
    });
    tail = ticket.done.catch(() => {});
    return ticket;
  }

  async function confirm(id, input) {
    if (latest?.id !== id || latest.failed || !sameSettings(latest.input, input)) submit(id, input);
    while (latest?.id === id) {
      const ticket = latest;
      try {
        await ticket.done;
      } catch (error) {
        if (ticket === latest) throw error;
      }
      if (ticket === latest) return;
    }
    throw new Error("规划线程已切换，请重新发送");
  }

  return { submit, confirm, isCurrent: ticket => latest === ticket, reset() { epoch++; latest = null; } };
}

export function createThreadState(app) {
  const { ctx, planner, modelsApi, state, el, mount, STORAGE_KEYS } = app;
  const { actions } = app;
  const local = state.local;
  let configurationSnapshot = null;
  let configurationUncertain = false;
  const configuration = createPlannerConfigQueue(async (id, input) => {
    if (mount.disposed || local.thread?.id !== id) throw new Error("规划线程已切换");
    const known = configurationSnapshot?.id === id && configurationSnapshot.revision >= local.thread.revision
      ? configurationSnapshot : local.thread;
    if (!configurationUncertain && confirmsSettings(known, input)) return known;
    configurationUncertain = true;
    let result = await planner.configure(id, input);
    if (result?.id !== id || !confirmsSettings(result, input)) result = await planner.get(id);
    if (mount.disposed || local.thread?.id !== id) throw new Error("规划线程已切换");
    if (result?.id !== id || !confirmsSettings(result, input)) throw new Error("核心未确认最新规划配置，草稿已保留");
    configurationSnapshot = result;
    configurationUncertain = false;
    return result;
  }, acceptThread);
  let loadingModels;
  function invalidateModels() {
    loadingModels = null;
    local.models = [];
    local.modelsLoaded = false;
  }
  async function loadModels({ force = false } = {}) {
    if (force) invalidateModels();
    if (loadingModels) return loadingModels;
    if (local.models.length) return local.models;
    const request = loadPlannerModels({ planner, models: modelsApi }).then(list => {
      if (mount.disposed || loadingModels !== request) return local.models;
      local.models = list;
      local.modelsLoaded = true;
      if (!local.model) local.model = list[0]?.id || "";
      return list;
    }).finally(() => { if (loadingModels === request) loadingModels = null; });
    loadingModels = request;
    return request;
  }

  async function loadHandoffModels() {
    if (state.handoffModels.length) return state.handoffModels;
    if (!modelsApi || typeof modelsApi.list !== "function") return [];
    try {
      const list = normalizeModelItems(await modelsApi.list());
      state.handoffModels = list;
      return list;
    } catch {
      return [];
    }
  }

  function acceptThread(snapshot) {
    const { window } = app;
    const { renderThread } = actions;
    const current = state.local.thread;
    if (mount.disposed || !snapshot || snapshot.id !== current?.id || (snapshot.revision ?? 0) < (current.revision ?? 0)) return;
    state.local.thread = snapshot;
    if (mount.mountHost && window && mount.threadFrame === null) {
      mount.threadFrame = -1;
      const frame = window.requestAnimationFrame(() => {
        mount.threadFrame = null;
        if (!mount.disposed) renderThread();
      });
      if (mount.threadFrame !== null) mount.threadFrame = frame;
    }
  }

  function subscribeThread(threadId) {
    mount.threadSubscription?.dispose();
    mount.threadSubscription = null;
    if (!threadId) return;
    mount.threadSubscription = ctx.events?.on("planner:" + threadId, acceptThread);
    void planner.get(threadId).then(acceptThread).catch(() => {});
  }

  async function changePlannerSettings() {
    const { persist, renderThread, setStatus } = actions;
    const { model, preset, custom, thread, effort } = local;
    void persist(STORAGE_KEYS.settings, { model, preset, custom: { ...custom }, ...(effort ? { effort } : {}) });
    renderThread();
    if (effortSelectionState(local).invalid) {
      configuration.reset();
      return;
    }
    if (!thread) return;
    const ticket = configuration.submit(thread.id, currentPlannerInput());
    try {
      await ticket.done;
    } catch (error) {
      if (!mount.disposed && configuration.isCurrent(ticket)) setStatus("保存规划配置失败：" + errorText(error), true);
    }
  }

  function currentPlannerInput() {
    const { model, preset, custom } = local;
    return { model, preset, options: planOptions(preset, custom, local.effort) };
  }

  function checkEffort() {
    if (local.effort && !local.modelsLoaded) throw new Error("模型列表待核对，请稍后重试");
    const check = effortSelectionState(local);
    if (check.invalid) throw new Error(check.message);
  }

  async function confirmCurrentSettings() {
    const id = local.thread.id;
    const input = currentPlannerInput();
    checkEffort();
    await configuration.confirm(id, input);
    checkEffort();
    if (local.thread?.id !== id || !confirmsSettings(local.thread, currentPlannerInput())) {
      throw new Error("核心未确认最新规划配置，草稿已保留");
    }
  }

  async function sendLocal() {
    const { setStatus, renderThread, setDraft, flushDrafts } = actions;
    if (localRunLocked(local)) return;
    const text = String(el.draft.value || "").trim();
    if (!text) {
      setStatus("请输入规划内容。", true);
      return;
    }
    if (local.thread?.status === "quota") {
      setStatus("额度等待中，请从当前进度继续。", true);
      return;
    }
    const draftRevision = local.draftRevision;
    local.selectionGeneration++;
    local.operation = "send";
    renderThread();
    try {
      await loadModels();
      if (mount.disposed) return;
      checkEffort();
      if (!local.model) {
        setStatus("没有可用模型。请先配置模型，草稿已保留。", true);
        return;
      }
      if (!local.thread) {
        const input = currentPlannerInput();
        const thread = await planner.create({ ...input, sourceSessionId: local.sourceSessionId });
        if (mount.disposed) return;
        if (!thread?.id) throw new Error("核心没有返回已创建的规划线程");
        local.thread = thread;
        subscribeThread(thread.id);
        if (input.options.effort || thread.options || !sameSettings(input, currentPlannerInput())) {
          await confirmCurrentSettings();
        }
      } else {
        await confirmCurrentSettings();
      }
      if (mount.disposed) return;
      const { id, revision } = local.thread;
      if (local.effort && (!Number.isSafeInteger(revision) || revision < 1 || !confirmsSettings(local.thread, currentPlannerInput()))) {
        throw new Error("核心未确认规划配置版本，草稿已保留");
      }
      const sent = local.effort
        ? await planner.send(id, text, local.sourceSessionId, revision)
        : await planner.send(id, text, local.sourceSessionId);
      acceptThread(sent);
      if (mount.disposed) return;
      if (local.draftRevision === draftRevision) {
        setDraft("local", "");
        if (el.draft) el.draft.value = "";
        flushDrafts();
      }
      setStatus("");
    } catch (error) {
      setStatus(errorText(error), true);
    } finally {
      local.operation = "";
      if (!mount.disposed) renderThread();
    }
  }

  async function stopLocal() {
    const { renderThread, setStatus } = actions;
    const thread = local.thread;
    if (local.stopping || !["running", "quota"].includes(thread?.status) || (thread.status === "quota" && local.operation)) return;
    local.stopping = true;
    renderThread();
    try {
      acceptThread(await planner.stop(thread.id));
    } catch (error) {
      setStatus("停止失败：" + errorText(error), true);
    } finally {
      local.stopping = false;
      if (!mount.disposed) renderThread();
    }
  }

  async function retryLocal() {
    const { renderThread, setStatus } = actions;
    const thread = local.thread;
    if (localRunLocked(local) || !threadCanContinue(thread)) return;
    local.operation = "retry";
    renderThread();
    try {
      if (local.effort) await loadModels();
      await confirmCurrentSettings();
      if (mount.disposed) return;
      acceptThread(await planner.retry(thread.id, local.thread.revision));
      setStatus("");
    } catch (error) {
      setStatus("继续失败：" + errorText(error), true);
    } finally {
      local.operation = "";
      if (!mount.disposed) renderThread();
    }
  }

  function resetThread() {
    configuration.reset();
    configurationSnapshot = null;
    configurationUncertain = false;
    local.selectionGeneration++;
    local.thread = null;
    local.sourceSessionId = ctx.activeSessionId?.() || "";
    subscribeThread(null);
  }

  async function approveLocal(approvalId, allow) {
    const { setStatus, renderThread } = actions;
    const thread = state.local.thread;
    if (!thread) return;
    try {
      acceptThread(await planner.approve(thread.id, approvalId, allow));
    } catch (error) {
      setStatus("审批失败：" + errorText(error), true);
    }
    renderThread();
  }

  async function loadThreads() {
    const { setStatus, renderHistory } = actions;
    try {
      state.local.threads = await planner.threads();
    } catch (error) {
      setStatus("读取规划历史失败：" + errorText(error), true);
      return;
    }
    renderHistory();
  }

  async function openThread(id) {
    const { setMenuOpen, setSource, renderThread, setStatus } = actions;
    if (localRunLocked(local)) return;
    const generation = ++state.local.selectionGeneration;
    const sourceSessionId = ctx.activeSessionId?.() || "";
    try {
      const thread = await planner.get(id);
      if (localRunLocked(local) || mount.disposed || generation !== local.selectionGeneration) return;
      configuration.reset();
      configurationSnapshot = null;
      configurationUncertain = false;
      state.local.thread = thread;
      Object.assign(state.local, plannerSettings(thread));
      state.local.sourceSessionId = sourceSessionId;
      state.local.confirmingDelete = "";
      setMenuOpen(false);
      subscribeThread(thread.id);
      setSource("local");
      renderThread();
      setStatus("已打开规划线程《" + (thread.title || "未命名规划") + "》");
    } catch (error) {
      setStatus("打开规划线程失败：" + errorText(error), true);
    }
  }

  async function deleteThread(id) {
    const { renderThread, setStatus } = actions;
    try {
      await planner.remove(id);
      if (state.local.thread?.id === id) {
        resetThread();
      }
      state.local.confirmingDelete = "";
      await loadThreads();
      renderThread();
      setStatus("规划线程已删除");
    } catch (error) {
      setStatus("删除失败：" + errorText(error), true);
    }
  }

  async function renameThread(id, title) {
    const { setStatus, renderHistory, renderThread } = actions;
    const value = String(title ?? "").trim();
    if (!value) {
      setStatus("标题不能为空", true);
      return;
    }
    state.local.renameBusy = true;
    renderHistory();
    try {
      const stored = await renamePlannerThread({ planner }, id, value);
      if (state.local.thread?.id === id) acceptThread(stored.thread);
      state.local.threads = stored.threads;
      state.local.renamingId = "";
      state.local.renameDraft = "";
      renderThread();
      setStatus("标题已改为《" + (stored.thread?.title || value) + "》");
    } catch (error) {
      setStatus("重命名失败：" + errorText(error), true);
    } finally {
      state.local.renameBusy = false;
      renderHistory();
    }
  }

  return { loadModels, invalidateModels, loadHandoffModels, acceptThread, subscribeThread, changePlannerSettings, resetThread, sendLocal, stopLocal, retryLocal, approveLocal, loadThreads, openThread, deleteThread, renameThread };
}

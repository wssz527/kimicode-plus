import { assertStorageBudget, budgetHistoryIndex, compactRunForIndex, MAX_HISTORY_RUNS, serializeRunShards, splitAndBudgetDraft } from "../model/storage-budget.js";
import { deepClone, errorText } from "../model/text.js";

export const DRAFT_KEY = "relay:draft:v1";
export const DRAFT_TEMPLATE_KEY = "relay:draft:template:v1";
export const GUIDE_KEY = "relay:guideDismissed:v1";
export const HISTORY_KEY = "relay:history:index:v1";
const LEGACY_TEMPLATES_KEY = "relay:templates:v1";
const TEMPLATES_KEY = "relay:templates:index:v1";
const runKey = id => `relay:run:${id}`;
const stageKey = (id, index, slot = 0) => `${runKey(id)}:stage:${index}${slot ? ":alternate" : ""}`;
const templateKey = (id, slot = 0) => `relay:template:${id}${slot ? ":alternate" : ""}`;

function sameValue(left, right) {
  if (left === right) return true;
  if (!left || !right || typeof left !== "object" || typeof right !== "object" || Array.isArray(left) !== Array.isArray(right)) return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every(key => Object.hasOwn(right, key) && sameValue(left[key], right[key]));
}

export function createRelayStorage(ctx, state, notify) {
  const storageQueues = new Map();
  const committedRuns = new Map();
  const warnedScopes = new Map();
  let disposed = false;
  let draftTimer = null;
  let pendingDraft = null;
  let draftWrite = Promise.resolve(true);
  let committedDraftMeta;
  let committedTemplateDraft;

  function warn(scope, message) {
    if (disposed) return;
    warnedScopes.set(scope, message);
    state.storageWarning = [...warnedScopes.values()].join("\n");
    ctx.log?.("warn", message);
    notify("notice");
  }

  function clearWarning(scope) {
    if (disposed || !warnedScopes.delete(scope)) return;
    state.storageWarning = [...warnedScopes.values()].join("\n");
    notify("notice");
  }

  function ensureActive() {
    if (disposed) throw new Error("接力插件已卸载");
    if (!ctx.storage) throw new Error("当前宿主未提供插件存储");
  }

  async function read(key) {
    ensureActive();
    const value = await ctx.storage.get(key);
    ensureActive();
    return value;
  }

  async function save(key, value) {
    ensureActive();
    assertStorageBudget(value);
    await ctx.storage.set(key, value);
    ensureActive();
  }

  async function remove(key) {
    ensureActive();
    await ctx.storage.delete(key);
    ensureActive();
  }

  async function verify(key, expected) {
    if (!sameValue(await read(key), expected)) throw new Error(`读回核对失败（${key}）`);
  }

  function enqueue(channel, scope, action) {
    if (disposed) return Promise.resolve(false);
    const previous = storageQueues.get(channel) || Promise.resolve();
    const next = previous.then(async () => {
      if (disposed) return false;
      try {
        await action();
        clearWarning(scope);
        return true;
      } catch (error) {
        const impact = scope === "history" ? "当前内容仍可查看，重启后的续跑仅能使用上次确认保存的进度。" : "编辑内容仍在当前界面，重新打开可能回到上次保存的版本。";
        warn(scope, `保存失败：${errorText(error)}。${impact}`);
        return false;
      }
    });
    storageQueues.set(channel, next);
    void next.then(() => { if (storageQueues.get(channel) === next) storageQueues.delete(channel); });
    return next;
  }

  async function readPreference(key) {
    try { return await read(key); }
    catch (error) { warn(key, `读取任务接力设置或历史失败：${errorText(error)}。`); return null; }
  }

  function scheduleDraft(payload) {
    if (disposed) return;
    pendingDraft = deepClone(payload);
    clearTimeout(draftTimer);
    draftTimer = setTimeout(flushDraft, 300);
  }

  function flushDraft() {
    clearTimeout(draftTimer);
    draftTimer = null;
    if (!pendingDraft || disposed) return draftWrite;
    const draft = pendingDraft;
    pendingDraft = null;
    draftWrite = enqueue(DRAFT_KEY, "draft", async () => {
      try {
        const { meta, editingTemplate } = splitAndBudgetDraft(draft);
        if (editingTemplate) {
          if (!sameValue(committedTemplateDraft, editingTemplate)) {
            await save(DRAFT_TEMPLATE_KEY, editingTemplate);
            committedTemplateDraft = editingTemplate;
          }
          if (!sameValue(committedDraftMeta, meta)) {
            await save(DRAFT_KEY, meta);
            committedDraftMeta = meta;
          }
        } else {
          if (!sameValue(committedDraftMeta, meta)) {
            await save(DRAFT_KEY, meta);
            committedDraftMeta = meta;
          }
          if (committedTemplateDraft !== null) {
            await remove(DRAFT_TEMPLATE_KEY);
            committedTemplateDraft = null;
          }
        }
      } catch (error) {
        if (!disposed && !pendingDraft) pendingDraft = draft;
        throw error;
      }
    });
    return draftWrite;
  }

  async function loadDraft() {
    const meta = await readPreference(DRAFT_KEY);
    if (!meta || typeof meta !== "object") return null;
    committedDraftMeta = meta;
    if (meta.editingTemplate && typeof meta.editingTemplate === "object") {
      return meta;
    }
    if (meta.hasEditingTemplate) {
      const template = await readPreference(DRAFT_TEMPLATE_KEY);
      if (template && typeof template === "object") {
        committedTemplateDraft = template;
        return { ...meta, editingTemplate: template };
      }
      committedTemplateDraft = null;
    }
    return meta;
  }

  function setPreference(key, value) {
    return enqueue(key, key, () => save(key, value));
  }

  async function readShards(id) {
    const meta = await read(`${runKey(id)}:meta`);
    if (!meta?.id || !Array.isArray(meta.stages)) return null;
    const stages = await Promise.all(meta.stages.map((_, i) => read(stageKey(id, i, meta.stageSlots?.[i]))));
    if (stages.some(stage => !stage || typeof stage !== "object")) throw new Error(`接力 ${id} 缺少阶段记录`);
    return { meta, stages };
  }

  async function writeShards(run, verifyMigration = false) {
    const payload = serializeRunShards(run);
    const id = run.id;
    const previous = committedRuns.get(id) || await readShards(id);
    for (let i = 0; i < payload.stages.length; i += 1) {
      const slot = previous?.meta.stageSlots?.[i] || 0;
      const unchanged = sameValue(previous?.stages[i], payload.stages[i]);
      payload.meta.stageSlots[i] = previous && previous.stages[i] && !unchanged ? 1 - slot : slot;
      if (!unchanged) await save(stageKey(id, i, payload.meta.stageSlots[i]), payload.stages[i]);
    }
    if (verifyMigration) {
      await Promise.all(payload.stages.map((stage, i) => verify(stageKey(id, i, payload.meta.stageSlots[i]), stage)));
    }
    if (!sameValue(previous?.meta, payload.meta)) await save(`${runKey(id)}:meta`, payload.meta);
    if (verifyMigration) await verify(`${runKey(id)}:meta`, payload.meta);
    committedRuns.set(id, payload);
  }

  async function deleteShards(id) {
    let previous = committedRuns.get(id) || null;
    if (!previous) {
      try {
        previous = await readShards(id);
      } catch {
        previous = null;
      }
    }
    let stageCount = previous?.stages?.length || 0;
    if (!stageCount) {
      try {
        const meta = await read(`${runKey(id)}:meta`);
        if (Array.isArray(meta?.stages) && meta.stages.length) stageCount = meta.stages.length;
        else if (Array.isArray(meta?.stageSlots) && meta.stageSlots.length) stageCount = meta.stageSlots.length;
      } catch {
        stageCount = 0;
      }
    }
    const count = Math.max(stageCount, 6);
    committedRuns.delete(id);
    await remove(`${runKey(id)}:meta`);
    await remove(runKey(id));
    for (let i = 0; i < count; i += 1) {
      await remove(stageKey(id, i));
      await remove(stageKey(id, i, 1));
    }
  }

  function persistRun(run, { preserveOrder = false } = {}) {
    if (disposed) return Promise.resolve(false);
    const snapshot = deepClone(run);
    state.runCache.set(run.id, snapshot);
    return enqueue(HISTORY_KEY, "history", async () => {
      const summary = compactRunForIndex(snapshot);
      const index = state.historyIndex.slice();
      const existing = index.findIndex(item => item.id === run.id);
      if (preserveOrder && existing >= 0) index[existing] = summary;
      else {
        if (existing >= 0) index.splice(existing, 1);
        index.unshift(summary);
      }
      const nextIndex = budgetHistoryIndex(index);
      await writeShards(snapshot);
      if (!sameValue(state.historyIndex, nextIndex)) await save(HISTORY_KEY, nextIndex);
      state.historyIndex = nextIndex;
      notify("history");
      for (const item of index.slice(MAX_HISTORY_RUNS)) {
        state.runCache.delete(item.id);
        await deleteShards(item.id);
      }
    });
  }

  async function loadRunDetail(id) {
    if (!id || disposed) return null;
    if (state.currentRun?.id === id) return state.currentRun;
    if (state.runCache.has(id)) return state.runCache.get(id);
    try {
      let shards;
      try { shards = await readShards(id); }
      catch (error) {
        const legacy = await read(runKey(id));
        if (!legacy?.id) throw error;
        state.runCache.set(id, legacy);
        warn("history", `读取新格式阶段失败，已显示旧记录：${errorText(error)}。`);
        return legacy;
      }
      if (shards) {
        committedRuns.set(id, shards);
        const { stageSlots, ...meta } = shards.meta;
        const result = { ...meta, stages: shards.stages };
        state.runCache.set(id, result);
        return result;
      }
      const legacy = await read(runKey(id));
      if (!legacy?.id || !Array.isArray(legacy.stages)) return null;
      state.runCache.set(id, legacy);
      await enqueue(HISTORY_KEY, "history", async () => {
        await writeShards(legacy, true);
        await verify(HISTORY_KEY, state.historyIndex);
        await remove(runKey(id));
      });
      return disposed ? null : legacy;
    } catch (error) {
      warn("history", `历史记录读取失败：${errorText(error)}。无法从这条记录续跑。`);
      return null;
    }
  }

  async function deleteHistoryRun(id) {
    if (!id || disposed || state.activeHistoryId === id && state.activeController) return false;
    return enqueue(HISTORY_KEY, "history", async () => {
      const index = state.historyIndex.filter(item => item.id !== id);
      await save(HISTORY_KEY, index);
      state.historyIndex = index;
      state.runCache.delete(id);
      if (state.viewingRunId === id) state.viewingRunId = state.activeHistoryId === id ? index[0]?.id || "" : state.activeHistoryId || index[0]?.id || "";
      if (state.currentRun?.id === id) state.currentRun = null;
      notify("history");
      await deleteShards(id);
    });
  }

  async function writeTemplates(templates, migration = false) {
    const existing = await read(TEMPLATES_KEY);
    const index = [];
    for (const template of templates) {
      const revision = Array.isArray(existing) ? existing.find(item => (item.id || item) === template.id) : null;
      const oldSlot = revision?.slot || 0;
      const previous = revision ? await read(templateKey(template.id, oldSlot)) : null;
      const unchanged = sameValue(previous, template);
      const slot = previous && !unchanged ? 1 - oldSlot : oldSlot;
      const key = templateKey(template.id, slot);
      if (!unchanged) await save(key, template);
      if (migration) await verify(key, template);
      index.push({ id: template.id, slot });
    }
    if (!sameValue(existing, index)) await save(TEMPLATES_KEY, index);
    if (migration) {
      await verify(TEMPLATES_KEY, index);
      await remove(LEGACY_TEMPLATES_KEY);
    }
    if (Array.isArray(existing)) {
      for (const item of existing) {
        const id = item.id || item;
        if (index.some(entry => entry.id === id)) continue;
        await remove(templateKey(id));
        await remove(templateKey(id, 1));
      }
    }
  }

  function persistTemplates(templates) {
    const snapshot = deepClone(templates);
    return enqueue(TEMPLATES_KEY, "templates", () => writeTemplates(snapshot));
  }

  async function loadTemplates() {
    try {
      const index = await read(TEMPLATES_KEY);
      if (Array.isArray(index)) {
        const templates = await Promise.all(index.map(item => read(templateKey(item.id || item, item.slot))));
        if (templates.every(template => template?.id)) return templates;
        warn("templates", "模板索引中有记录无法读取，正在检查旧模板。" );
      }
      const legacy = await read(LEGACY_TEMPLATES_KEY);
      if (!Array.isArray(legacy)) return [];
      await enqueue(TEMPLATES_KEY, "templates", () => writeTemplates(legacy, true));
      return disposed ? [] : legacy;
    } catch (error) {
      warn("templates", `读取自定义模板失败：${errorText(error)}。`);
      return [];
    }
  }

  function dispose() {
    disposed = true;
    clearTimeout(draftTimer);
    pendingDraft = null;
    committedDraftMeta = undefined;
    committedTemplateDraft = undefined;
    storageQueues.clear();
    state.runCache.clear();
    committedRuns.clear();
    warnedScopes.clear();
  }

  return { storageQueues, scheduleDraft, flushDraft, loadDraft, setPreference, readPreference, loadTemplates, persistTemplates, persistRun, loadRunDetail, deleteHistoryRun, dispose };
}

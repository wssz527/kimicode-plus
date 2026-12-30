import { BUILTIN_TEMPLATES, MAX_STAGES, MIN_STAGES, normalizeStage, normalizeTemplate, validateTemplate } from "../model/templates.js";
import { availableModels, modelSelectionLabel, recommendStageModels, validateStageEffort } from "../model/model-match.js";
import { MAX_CUSTOM_TEMPLATES } from "../model/storage-budget.js";
import { deepClone, errorText, uid } from "../model/text.js";

export function createStore({ ctx, state, notify, persistDraft, persistTemplates }) {
  let environmentRequest = 0;

  function effectiveStageModel(stage, recommendation) {
    return stage.model || (stage.modelPicked ? "" : recommendation?.modelId || "");
  }

  function prepareTemplateForRun(template) {
    const recommendations = recommendStageModels(template.stages, state.models);
    const stages = template.stages.map((stage, index) => {
      const selected = effectiveStageModel(stage, recommendations[index]);
      const model = selected || (stage.effort && validateStageEffort(stage, state.models, index, selected).model) || "";
      return { ...stage, model, modelLabel: modelSelectionLabel(state.models, model) };
    });
    return { ...template, stages };
  }

  function resolveSessionCwd(sessionId) {
    if (!sessionId) return "";
    const found = state.sessions.find(s => s?.id === sessionId);
    return found?.cwd ? String(found.cwd) : "";
  }

  function mergeLoadedTemplates(savedTemplates) {
    const map = new Map();
    for (const tpl of BUILTIN_TEMPLATES) {
      map.set(tpl.id, normalizeTemplate(deepClone(tpl)));
    }
    if (Array.isArray(savedTemplates)) {
      for (const raw of savedTemplates) {
        const normalized = normalizeTemplate(raw);
        if (map.has(normalized.id)) {
          normalized.builtin = true;
        }
        map.set(normalized.id, normalized);
      }
    }
    return [...map.values()];
  }

  function selectTemplate(templateId) {
    const target = state.templates.find(t => t.id === templateId) || state.templates[0];
    if (!target) return;
    state.selectedTemplateId = target.id;
    state.editingTemplate = normalizeTemplate(deepClone(target));
    state.selectedStageIndex = Math.min(state.selectedStageIndex, state.editingTemplate.stages.length - 1);
    if (state.selectedStageIndex < 0) state.selectedStageIndex = 0;
    state.templateDirty = false;
    persistDraft();
  }


  async function refreshEnvironment() {
    if (state.disposed) return;
    const request = ++environmentRequest;
    try {
      const [modelsRes, sessionsRes] = await Promise.all([
        typeof ctx.models?.list === "function"
          ? ctx.models.list().catch(() => [])
          : ctx.core.request("models.list", {}).then(r => (Array.isArray(r?.items) ? r.items : [])).catch(() => []),
        ctx.core.request("sessions.list", {}).then(r => (Array.isArray(r?.items) ? r.items : [])).catch(() => []),
      ]);
      if (state.disposed || request !== environmentRequest) return;
      state.models = availableModels(modelsRes);
      state.sessions = Array.isArray(sessionsRes) ? sessionsRes : [];
      const currentActive = ctx.sessions?.activeId?.() || ctx.activeSessionId?.() || state.activeSessionId || "";
      if (currentActive) state.activeSessionId = currentActive;
      if (!state.draftCwd) {
        const autoCwd = resolveSessionCwd(state.draftBaseSessionId || state.activeSessionId);
        if (autoCwd) {
          state.draftCwd = autoCwd;
          persistDraft();
        }
      }
    } catch (err) {
      if (!state.disposed) state.error = `读取模型或会话列表失败：${errorText(err)}`;
    }
    notify("env");
  }

  async function saveCurrentTemplate() {
    const err = validateTemplate(state.editingTemplate);
    if (err) {
      state.error = err;
      notify("all");
      return false;
    }
    const next = normalizeTemplate({
      ...deepClone(state.editingTemplate),
      updatedAt: new Date().toISOString(),
    });
    const templates = state.templates.map(template => template.id === next.id ? next : template);
    if (!templates.some(template => template.id === next.id)) templates.push(next);
    const current = state.editingTemplate;
    const saved = await persistTemplates(templates);
    if (!saved || state.disposed) return false;
    state.templates = templates;
    if (current === state.editingTemplate && JSON.stringify(normalizeTemplate({ ...current, updatedAt: next.updatedAt })) === JSON.stringify(next)) {
      state.editingTemplate = normalizeTemplate(deepClone(next));
      state.templateDirty = false;
      persistDraft();
    }
    state.error = "";
    state.notice = `已保存模板「${next.name}」`;
    notify("builder");
    return true;
  }

  async function createCustomTemplateFrom(source) {
    if (state.templates.filter(template => !template.builtin).length >= MAX_CUSTOM_TEMPLATES) {
      state.error = `最多保存 ${MAX_CUSTOM_TEMPLATES} 个自定义模板。`;
      notify("notice");
      return;
    }
    const base = deepClone(source || BUILTIN_TEMPLATES[0]);
    const custom = normalizeTemplate({ ...base, id: uid("tpl"), name: `${base.name}（副本）`, builtin: false, updatedAt: new Date().toISOString() });
    const templates = [...state.templates, custom];
    if (!await persistTemplates(templates) || state.disposed) return;
    state.templates = templates;
    selectTemplate(custom.id);
    state.notice = `已创建模板「${custom.name}」`;
    state.error = "";
    notify("builder");
  }

  async function resetOrDeleteCurrentTemplate() {
    const current = state.editingTemplate;
    const builtin = BUILTIN_TEMPLATES.find(template => template.id === current.id);
    const templates = builtin ? state.templates.map(template => template.id === current.id ? normalizeTemplate(builtin) : template)
      : state.templates.filter(template => template.id !== current.id);
    if (!await persistTemplates(templates) || state.disposed) return;
    state.templates = templates;
    selectTemplate(builtin?.id || templates[0].id);
    state.notice = builtin ? `已恢复内置模板「${builtin.name}」` : `已删除自定义模板「${current.name}」`;
    state.error = "";
    notify("builder");
  }

  function addStageToEditing() {
    if (state.editingTemplate.stages.length >= MAX_STAGES) return;
    const idx = state.editingTemplate.stages.length;
    state.editingTemplate.stages.push(normalizeStage({
      id: uid("st"),
      name: `阶段 ${idx + 1}`,
      model: "",
      target: "new_session",
      handoffMode: "normal",
      gate: "auto_on_clean",
      prompt: [
        "请基于上一阶段（会话 {{prev_session}}）的结果继续推进目录 {{cwd}} 中的工作：",
        "",
        "总目标：{{goal}}",
        "",
        "上一阶段产出：",
        "{{prev_output}}",
      ].join("\n"),
    }, idx));
    state.selectedStageIndex = idx;
    state.templateDirty = true;
    persistDraft();
    notify("builder");
  }

  function removeStageFromEditing(index) {
    if (state.editingTemplate.stages.length <= MIN_STAGES) return;
    state.editingTemplate.stages.splice(index, 1);
    state.selectedStageIndex = Math.max(0, Math.min(state.selectedStageIndex, state.editingTemplate.stages.length - 1));
    state.templateDirty = true;
    persistDraft();
    notify("builder");
  }

  function moveStageInEditing(index, delta) {
    const target = index + delta;
    const stages = state.editingTemplate.stages;
    if (target < 0 || target >= stages.length) return;
    const [moved] = stages.splice(index, 1);
    stages.splice(target, 0, moved);
    state.selectedStageIndex = target;
    state.templateDirty = true;
    persistDraft();
    notify("builder");
  }

  function getViewedRun() {
    if (state.currentRun && (!state.viewingRunId || state.viewingRunId === state.currentRun.id)) {
      return state.currentRun;
    }
    if (state.viewingRunId && state.runCache.has(state.viewingRunId)) {
      return state.runCache.get(state.viewingRunId);
    }
    return state.currentRun || null;
  }

  function applyExampleGoal(example, { focusInput = null } = {}) {
    if (!example) return;
    if (example.templateId && state.templates.some(t => t.id === example.templateId)) {
      selectTemplate(example.templateId);
      state.rightQuickTemplateId = example.templateId;
    }
    state.draftGoal = example.goal;
    state.rightQuickGoal = example.goal;
    state.goalHighlight = false;
    state.error = "";
    state.notice = `已填入示例目标，你可以直接修改后点「开始任务接力」。`;
    persistDraft();
    notify("builder");
    if (focusInput && typeof focusInput.focus === "function") {
      try { focusInput.focus(); } catch {}
    }
  }

  return { effectiveStageModel, prepareTemplateForRun, resolveSessionCwd, mergeLoadedTemplates, selectTemplate, refreshEnvironment, saveCurrentTemplate, createCustomTemplateFrom, resetOrDeleteCurrentTemplate, addStageToEditing, removeStageFromEditing, moveStageInEditing, getViewedRun, applyExampleGoal };
}

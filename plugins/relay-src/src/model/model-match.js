export function formatModelOptionLabel(model) {
  if (!model) return "";
  return [model.name || model.id, model.provider || model.providerId].filter(Boolean).join(" · ");
}

export function availableModels(models) {
  const rows = Array.isArray(models) ? models : models?.items || [];
  return [...new Map(rows.filter(model => model?.id && model.available !== false && model.enabled !== false).map(model => [model.id, model])).values()];
}

export function normalizeStageEffort(value) {
  return typeof value === "string" ? value.trim() : "";
}

export function validateStageEffort(stage, models, index, modelId = stage.model) {
  const catalog = availableModels(models);
  const model = modelId ? catalog.find(item => item.id === modelId)
    : catalog.find(item => item.default || item.isDefault) || (catalog.length === 1 ? catalog[0] : null);
  const levels = model?.support_efforts ?? model?.supportEfforts;
  const supportedEfforts = Array.isArray(levels) ? [...new Set(levels.map(normalizeStageEffort).filter(Boolean))] : [];
  const effort = normalizeStageEffort(stage.effort);
  const valid = !effort || supportedEfforts.includes(effort);
  const message = valid ? "" : `第 ${index + 1} 步「${stage.name}」无法使用思考程度「${effort}」，请重新选择模型或思考程度。`;
  return { effort, supportedEfforts, valid, message, model: model?.id };
}

const roles = {
  planning: { label: "规划与推理", stage: /规划|调研|方案|设计|研究|research|plan|design/, model: /reason|think|research|o[134](?:\b|[-_])|\br1\b|opus|pro\b/ },
  implementation: { label: "编码与实现", stage: /实现|编码|开发|修复|单测|code|implement|build|fix/, model: /codex|coding|coder|code|sonnet|devstral|swe/ },
  review: { label: "独立审查", stage: /审查|复核|验收|评审|review|audit|verify|accept/, model: /review|audit|reason|think|opus|gemini|\br1\b/ },
};

export function recommendStageModels(stages, models) {
  const catalog = availableModels(models);
  if (catalog.length < 2) return stages.map(() => null);
  const used = new Set();
  const byRole = new Map();
  return stages.map((stage, index) => {
    const name = `${stage.id || ""} ${stage.name || ""}`.toLowerCase();
    const role = ["review", "planning", "implementation"].find(key => roles[key].stage.test(name))
      || (stage.handoffMode === "plan" || index === 0 ? "planning" : index === stages.length - 1 ? "review" : "implementation");
    if (byRole.has(role)) return byRole.get(role);
    const ranking = catalog.map(model => {
      const hint = [model.id, model.name, model.model, ...(model.capabilities || [])].join(" ").toLowerCase();
      const specialized = roles[role].model.test(hint) || (role === "planning" && (model.adaptive_thinking || model.support_efforts?.includes("high")));
      return { model, specialized, score: (specialized ? 2 : 0) + (used.has(model.id) ? 0 : 4) };
    }).sort((left, right) => right.score - left.score);
    const choice = ranking[0];
    used.add(choice.model.id);
    const recommendation = {
      modelId: choice.model.id,
      role,
      reason: choice.specialized ? `目录信息与${roles[role].label}匹配` : `用于${roles[role].label}，按已配置模型分工`,
    };
    byRole.set(role, recommendation);
    return recommendation;
  });
}

export function modelSelectionLabel(models, id, defaultId = "") {
  const lookup = modelId => formatModelOptionLabel(models.find(model => model.id === modelId)) || modelId;
  if (id) return lookup(id);
  const known = defaultId || models.find(model => model.default === true || model.isDefault === true)?.id;
  if (known) return `${lookup(known)}（跟随默认）`;
  return models.length === 1 ? `${lookup(models[0].id)}（跟随默认）` : "跟随默认模型";
}

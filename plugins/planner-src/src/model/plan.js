export const PRESETS = [
  { id: "pure", label: "纯净规划", hint: "不注入上下文、不加载 Skill、不开放工具" },
  { id: "review", label: "项目审查", hint: "注入上下文，仅项目内只读工具" },
  { id: "full", label: "全功能", hint: "注入上下文与 Skill，写文件需审批" },
  { id: "custom", label: "自定义", hint: "三项分别开关；关闭工具即只读" },
];

export function effortSelectionState(local) {
  const effort = local.effort || "";
  const supported = local.models.find(item => item.id === local.model)?.support_efforts || [];
  const invalid = Boolean(effort && local.modelsLoaded && !supported.includes(effort));
  const message = invalid ? `当前模型不支持思考程度「${effort}」，请重新选择或跟随模型默认。` : "";
  return { effort, supported, invalid, message };
}

/** The exact options object sent to planner.create/configure. The core makes
 * tools=false imply readOnly=true; sending it explicitly keeps the request
 * readable and matches the plan's table. */
export function planOptions(preset, custom = {}, effort = "") {
  const options = presetOptions(preset, custom);
  if (typeof effort === "string" && effort.trim()) options.effort = effort.trim();
  return options;
}

function presetOptions(preset, custom) {
  if (preset === "pure") return { context: false, skills: false, tools: false, readOnly: true };
  if (preset === "review") return { context: true, skills: false, tools: true, readOnly: true };
  if (preset === "full") return { context: true, skills: true, tools: true, readOnly: false };
  const tools = custom?.tools === true;
  return { context: custom?.context === true, skills: custom?.skills === true, tools, readOnly: !tools || custom?.readOnly === true };
}

export function plannerSettings(thread) {
  const opts = thread?.options || {};
  const custom = planOptions("custom", opts);
  const matches = preset => Object.keys(custom).every(key => planOptions(preset)[key] === custom[key]);
  const preset = thread?.preset === "custom" || PRESETS.some(item => item.id === thread?.preset && matches(item.id))
    ? thread.preset
    : PRESETS.find(item => item.id !== "custom" && matches(item.id))?.id || "custom";
  const effort = typeof opts.effort === "string" ? opts.effort.trim() : "";
  return { model: String(thread?.model || ""), preset, custom, effort };
}

export function threadActions(thread, pluginId) {
  const owned = Boolean(thread) && Boolean(pluginId) && thread.pluginOwner === pluginId;
  return {
    owned,
    canOpen: Boolean(thread),
    canDelete: owned,
    canRename: owned,
  };
}

/**
 * Resolves how a committed session can be opened. A2's `multiSession.open`
 * puts the session on the same screen; without it `sessions.open` is the
 * host's own navigation, which every plugin with `sessions:read` gets.
 */

import { normalizeStageEffort } from "./model-match.js";
import { STORAGE_BUDGET, jsonByteLength } from "./storage-budget.js";
import { uid, utf8Length } from "./text.js";

export const MAX_STAGE_PROMPT_BYTES = 12_000;

export const EXAMPLE_GOALS = [
  {
    id: "feature-plan-review",
    label: "加功能：规划 → 实现 → 审查",
    templateId: "builtin-plan-impl-review",
    goal: "给当前项目的导出功能补充断点续传与失败重试，补齐关键单元测试，并检查异常边界。",
  },
  {
    id: "fix-and-test",
    label: "修问题：实现 → 单测 → 验收",
    templateId: "builtin-impl-test-verify",
    goal: "定位并修复当前模块报错，补充覆盖边界条件的单元测试，并验证全部检查通过。",
  },
  {
    id: "deep-refactor",
    label: "深重构：调研 → 方案 → 编码 → 复核",
    templateId: "builtin-research-design-code-review",
    goal: "先只读梳理核心模块的数据流与历史坑点，整理重构方案等我确认后再编码和独立复核。",
  },
];

export const MIN_STAGES = 2;
export const MAX_STAGES = 4;

export const GATE_MODES = [
  {
    value: "auto_on_clean",
    label: "无错自动进入",
    shortLabel: "无错自动",
    description: "上一阶段正常结束且无错误时自动进入本阶段；若出错则暂停等待人工处置。",
  },
  {
    value: "manual_confirm",
    label: "人工确认后继续",
    shortLabel: "等你确认",
    description: "上一步完成后先暂停，等你看完结果点「继续下一步」再往下走。",
  },
  {
    value: "auto_always",
    label: "无条件自动进入",
    shortLabel: "无条件续跑",
    description: "上一阶段核实完成后继续。遇到失败、跳过或未核实结果会暂停。 ",
  },
];

export const TARGET_MODES = [
  {
    value: "new_session",
    label: "新开独立对话",
    shortLabel: "新开独立对话",
    description: "自动新建一个独立对话，把整理好的上下文交给所选模型执行。",
  },
  {
    value: "current_session",
    label: "沿用当前对话",
    shortLabel: "沿用当前对话",
    description: "沿用上一步或当前打开的对话继续发消息；如果还没有可用对话会自动新建。",
  },
];

export const HANDOFF_MODES = [
  { value: "normal", label: "常规模式" },
  { value: "plan", label: "规划模式" },
  { value: "tower", label: "多代理模式" },
];

export const PROMPT_VARIABLES = [
  { token: "{{goal}}", label: "任务目标", hint: "本次接力启动时输入的总目标" },
  { token: "{{prev_output}}", label: "上阶段产出", hint: "最近已完成步骤的结构化交接包" },
  { token: "{{prev_session}}", label: "上阶段会话", hint: "上一阶段关联的会话 ID" },
  { token: "{{cwd}}", label: "工作目录", hint: "本次接力的目标目录路径" },
];

export const STAGE_STATUS_META = {
  pending: { label: "待执行", tone: "neutral" },
  dispatching: { label: "投递中", tone: "accent" },
  delivery_unverified: { label: "送达待核对", tone: "warn" },
  running: { label: "运行中", tone: "accent" },
  awaiting_interaction: { label: "等待审批/回答", tone: "warn" },
  awaiting_recovery: { label: "429 等待恢复/切号", tone: "warn" },
  waiting_gate: { label: "等你确认", tone: "warn" },
  completed: { label: "已完成", tone: "ok" },
  failed: { label: "有错误", tone: "danger" },
  skipped: { label: "已跳过", tone: "neutral" },
  stopped: { label: "已停止", tone: "neutral" },
  interrupted: { label: "已中断", tone: "warn" },
};

export const RUN_STATUS_META = {
  running: { label: "执行中", tone: "accent" },
  waiting_gate: { label: "已暂停，等你确认", tone: "warn" },
  completed: { label: "已完成", tone: "ok" },
  failed: { label: "执行失败", tone: "danger" },
  stopped: { label: "已终止", tone: "neutral" },
  interrupted: { label: "上次中断", tone: "warn" },
};

export const BUILTIN_TEMPLATES = [
  {
    id: "builtin-plan-impl-review",
    name: "规划 → 实现 → 审查",
    description: "先规划拆分与风险点，再编码实现，最后由独立会话按 diff 与测试标准做审查。",
    builtin: true,
    stages: [
      {
        id: "st-plan",
        name: "规划方案",
        model: "",
        target: "new_session",
        handoffMode: "plan",
        gate: "auto_on_clean",
        prompt: [
          "请在工作目录 {{cwd}} 中只读分析以下任务目标，并输出清晰的实施方案（涉及文件、核心设计、边界风险与验证步骤），本阶段不要直接修改代码：",
          "",
          "任务目标：{{goal}}",
        ].join("\n"),
      },
      {
        id: "st-impl",
        name: "代码实现",
        model: "",
        target: "new_session",
        handoffMode: "normal",
        gate: "manual_confirm",
        prompt: [
          "请依据上一阶段（会话 {{prev_session}}）确认的方案，在目录 {{cwd}} 中完成代码实现并运行直接相关的检查与测试。",
          "",
          "总目标：{{goal}}",
          "",
          "上一阶段规划产出：",
          "{{prev_output}}",
        ].join("\n"),
      },
      {
        id: "st-review",
        name: "独立审查",
        model: "",
        target: "new_session",
        handoffMode: "normal",
        gate: "auto_on_clean",
        prompt: [
          "请以独立审查者视角核查工作目录 {{cwd}} 中针对以下目标的改动（实现会话 {{prev_session}}），重点检查需求完成度、潜在回归、边界错误与测试覆盖，按严重程度给出明确结论：",
          "",
          "总目标：{{goal}}",
          "",
          "实现阶段汇报：",
          "{{prev_output}}",
        ].join("\n"),
      },
    ],
  },
  {
    id: "builtin-impl-test-verify",
    name: "实现 → 单测修复 → 最终验收",
    description: "在当前会话连续推进实现与单测修复，再交接给全新会话完成最终独立验收。",
    builtin: true,
    stages: [
      {
        id: "st-code",
        name: "功能实现",
        model: "",
        target: "current_session",
        handoffMode: "normal",
        gate: "auto_on_clean",
        prompt: [
          "请在目录 {{cwd}} 中实现以下需求，改动尽量聚焦并输出改动文件与关键设计说明：",
          "",
          "任务目标：{{goal}}",
        ].join("\n"),
      },
      {
        id: "st-test-fix",
        name: "单测修复",
        model: "",
        target: "current_session",
        handoffMode: "normal",
        gate: "auto_on_clean",
        prompt: [
          "请针对刚刚在会话 {{prev_session}} 完成的实现补充或运行相关单元测试与类型检查，定位并修复所有失败项，最终汇报执行的命令与通过情况。",
          "",
          "总目标：{{goal}}",
          "",
          "上一阶段说明：",
          "{{prev_output}}",
        ].join("\n"),
      },
      {
        id: "st-accept",
        name: "最终验收",
        model: "",
        target: "new_session",
        handoffMode: "normal",
        gate: "manual_confirm",
        prompt: [
          "请在工作目录 {{cwd}} 对以下任务执行最终回归验收（前序会话 {{prev_session}}）：核对 git diff、重新验证关键场景与测试结果，确认无遗留临时文件或阻塞问题。",
          "",
          "总目标：{{goal}}",
          "",
          "测试修复阶段汇报：",
          "{{prev_output}}",
        ].join("\n"),
      },
    ],
  },
  {
    id: "builtin-research-design-code-review",
    name: "调研 → 方案 → 编码 → 复核",
    description: "适合跨模块复杂任务的 4 阶段深度接力：调研定位、方案评审、编码落地与最终复核。",
    builtin: true,
    stages: [
      {
        id: "st-research",
        name: "现状调研",
        model: "",
        target: "new_session",
        handoffMode: "normal",
        gate: "auto_on_clean",
        prompt: [
          "请在工作目录 {{cwd}} 中进行只读代码调研，梳理与以下目标相关的模块边界、数据流、已有约定与潜在坑点，不要修改任何文件：",
          "",
          "调研目标：{{goal}}",
        ].join("\n"),
      },
      {
        id: "st-design",
        name: "方案设计",
        model: "",
        target: "new_session",
        handoffMode: "plan",
        gate: "auto_on_clean",
        prompt: [
          "请基于调研阶段（会话 {{prev_session}}）的结论，为目录 {{cwd}} 中的目标设计具体实施方案，明确文件改动清单、接口契约与测试策略：",
          "",
          "总目标：{{goal}}",
          "",
          "调研结论：",
          "{{prev_output}}",
        ].join("\n"),
      },
      {
        id: "st-coding",
        name: "编码落地",
        model: "",
        target: "new_session",
        handoffMode: "normal",
        gate: "manual_confirm",
        prompt: [
          "请严格按照上一阶段（会话 {{prev_session}}）审核通过的方案，在目录 {{cwd}} 中完成代码编写并执行对应验证，最后汇总改动文件与验证结果：",
          "",
          "总目标：{{goal}}",
          "",
          "方案设计：",
          "{{prev_output}}",
        ].join("\n"),
      },
      {
        id: "st-audit",
        name: "独立复核",
        model: "",
        target: "new_session",
        handoffMode: "normal",
        gate: "auto_on_clean",
        prompt: [
          "请以独立视角复核目录 {{cwd}} 中由会话 {{prev_session}} 完成的改动：逐条对照目标核查实现质量、异常处理、测试结果与未完成项。",
          "",
          "总目标：{{goal}}",
          "",
          "编码阶段汇报：",
          "{{prev_output}}",
        ].join("\n"),
      },
    ],
  },
];

export function normalizeStage(raw = {}, index = 0) {
  const validGate = GATE_MODES.some(g => g.value === raw.gate) ? raw.gate : "auto_on_clean";
  const validTarget = TARGET_MODES.some(t => t.value === raw.target) ? raw.target : "new_session";
  const validMode = HANDOFF_MODES.some(m => m.value === raw.handoffMode) ? raw.handoffMode : "normal";
  const effort = normalizeStageEffort(raw.effort);
  return {
    id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : uid(`st${index + 1}`),
    name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : `阶段 ${index + 1}`,
    model: typeof raw.model === "string" ? raw.model.trim() : "",
    modelPicked: raw.modelPicked === true,
    ...(effort ? { effort } : {}),
    target: validTarget,
    handoffMode: validMode,
    gate: validGate,
    prompt: typeof raw.prompt === "string" ? raw.prompt : "",
  };
}

export function normalizeTemplate(raw = {}) {
  const rawStages = Array.isArray(raw.stages) ? raw.stages.slice(0, MAX_STAGES) : [];
  const stages = rawStages.map((s, idx) => normalizeStage(s, idx));
  while (stages.length < MIN_STAGES) {
    const idx = stages.length;
    stages.push(normalizeStage({
      name: `阶段 ${idx + 1}`,
      prompt: idx === 0
        ? "请针对以下目标完成第一阶段工作：\n\n{{goal}}"
        : "请基于上一阶段结果（会话 {{prev_session}}）继续推进：\n\n总目标：{{goal}}\n\n上一阶段产出：\n{{prev_output}}",
    }, idx));
  }
  return {
    id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : uid("tpl"),
    name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : "未命名接力链",
    description: typeof raw.description === "string" ? raw.description.trim() : "",
    builtin: Boolean(raw.builtin),
    stages,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : "",
  };
}

export function validateTemplate(template) {
  if (!template || typeof template !== "object") return "接力链配置无效";
  if (!String(template.name || "").trim()) return "请填写接力链名称";
  const stages = Array.isArray(template.stages) ? template.stages : [];
  if (stages.length < MIN_STAGES || stages.length > MAX_STAGES) {
    return `接力链阶段数量必须为 ${MIN_STAGES}–${MAX_STAGES} 个`;
  }
  for (let i = 0; i < stages.length; i += 1) {
    const stage = stages[i];
    if (!String(stage?.name || "").trim()) return `第 ${i + 1} 阶段缺少名称`;
    const prompt = String(stage?.prompt || "");
    if (!prompt.trim()) return `第 ${i + 1} 阶段「${stage.name}」缺少提示词模板`;
    if (utf8Length(prompt) > MAX_STAGE_PROMPT_BYTES) {
      return `第 ${i + 1} 阶段「${stage.name}」提示词模板超过 ${MAX_STAGE_PROMPT_BYTES} 字节上限`;
    }
  }
  const normalizedSize = jsonByteLength(normalizeTemplate({
    ...template,
    id: String(template.id || "").trim() || "tpl_0000000000000_00000000",
    updatedAt: String(template.updatedAt || "") || "2026-01-01T00:00:00.000Z",
  }));
  const totalBytes = Math.max(jsonByteLength(template), normalizedSize);
  if (totalBytes > STORAGE_BUDGET) {
    return `整份接力链模板体积为 ${totalBytes} 字节，超过 ${STORAGE_BUDGET} 字节存储上限，请精简各阶段提示词`;
  }
  return "";
}

export function renderTemplatePrompt(template, vars = {}) {
  const source = String(template ?? "");
  const replacements = {
    "{{goal}}": String(vars.goal ?? "").trim() || "（未提供任务目标）",
    "{{prev_output}}": String(vars.prev_output ?? "").trim() || "（暂无上一阶段产出）",
    "{{prev_session}}": String(vars.prev_session ?? "").trim() || "（无关联前序会话）",
    "{{cwd}}": String(vars.cwd ?? "").trim() || "（默认工作目录）",
  };
  return source.replace(/\{\{(goal|prev_output|prev_session|cwd)\}\}/g, token => replacements[token] ?? token);
}

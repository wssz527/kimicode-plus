export const PLUGIN_ID = "kimicode-plus.relay";

export const RELAY_ICON = "M6 3.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5ZM6 15.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5ZM18 4.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5ZM6 8.5v7M18 9.5c0 4.5-12 2.5-12 6";

const PLAY_ICON = "M7 5l12 7-12 7V5Z";
const PAUSE_ICON = "M7 5h3v14H7V5Zm7 0h3v14h-3V5Z";
const STOP_ICON = "M6 6h12v12H6V6Z";
const SKIP_ICON = "M5 5l9 7-9 7V5Zm11 0h2v14h-2V5Z";
const CHECK_ICON = "M5 13l4 4L19 7";
const REFRESH_ICON = "M4 4v5h5M20 20v-5h-5M4 9a9 9 0 0 1 14.85-3.36L20 7M20 15a9 9 0 0 1-14.85 3.36L4 17";
const BACK_ICON = "M19 12H5m6-6-6 6 6 6";
const FOLDER_ICON = "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z";
const EXTERNAL_ICON = "M14 5h5v5m0-5-9 9M19 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5";
const PLUS_ICON = "M12 5v14M5 12h14";
const HELP_ICON = "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Zm-2.5-12a2.5 2.5 0 0 1 4.8.9c0 1.6-2.3 2.1-2.3 3.3m0 3h.01";
const CHEVRON_DOWN_ICON = "m6 9 6 6 6-6";
const SPARKLE_ICON = "M12 3l1.7 4.6L18.5 9l-4.8 1.5L12 15l-1.7-4.5L5.5 9l4.8-1.4L12 3Z";
const CLOSE_ICON = "M18 6 6 18M6 6l12 12";

const STORAGE_TEMPLATES_KEY = "relay:templates:v1";
const STORAGE_DRAFT_KEY = "relay:draft:v1";
const STORAGE_GUIDE_KEY = "relay:guideDismissed:v1";
const STORAGE_HISTORY_INDEX_KEY = "relay:history:index:v1";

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
const STORAGE_RUN_PREFIX = "relay:run:";
const MAX_HISTORY_RUNS = 20;
const MAX_CUSTOM_TEMPLATES = 20;
const MIN_STAGES = 2;
const MAX_STAGES = 4;
export const WAIT_CHUNK_MS = 5000;
const MAX_STAGE_DURATION_MS = 45 * 60 * 1000;
const MAX_PROMPT_BYTES = 180_000;
const MAX_RUNTIME_OUTPUT_CHARS = 12_000;
const MAX_STORED_OUTPUT_CHARS = 2200;
const MAX_STORED_PROMPT_CHARS = 1000;
const MAX_STORED_LOGS = 60;

class CancellationError extends Error {
  constructor(message = "接力已终止") {
    super(message);
    this.name = "CancellationError";
  }
}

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
    description: "上一阶段结束后无论是否报错都自动进入本阶段。",
  },
];

export const TARGET_MODES = [
  {
    value: "new_session",
    label: "新建独立对话并交接",
    shortLabel: "新对话交接",
    description: "自动新建一个独立对话，把整理好的上下文交给所选模型执行。",
  },
  {
    value: "current_session",
    label: "当前对话继续",
    shortLabel: "当前对话",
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
  { token: "{{prev_output}}", label: "上阶段产出", hint: "上一阶段最终回复内容摘要" },
  { token: "{{prev_session}}", label: "上阶段会话", hint: "上一阶段关联的会话 ID" },
  { token: "{{cwd}}", label: "工作目录", hint: "本次接力的目标目录路径" },
];

export const STAGE_STATUS_META = {
  pending: { label: "待执行", tone: "neutral" },
  dispatching: { label: "投递中", tone: "accent" },
  running: { label: "运行中", tone: "accent" },
  awaiting_interaction: { label: "等待审批/回答", tone: "warn" },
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

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function uid(prefix = "id") {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

function errorText(error) {
  if (!error) return "未知错误";
  if (error instanceof Error) return error.message || String(error);
  if (typeof error === "object" && typeof error.message === "string" && error.message.trim()) {
    return error.message.trim();
  }
  return String(error);
}

export function truncateText(text, maxChars) {
  const raw = String(text ?? "");
  if (raw.length <= maxChars) return raw;
  return `${raw.slice(0, Math.max(0, maxChars - 1))}…`;
}

function shortDirLabel(pathStr) {
  const raw = String(pathStr ?? "").trim();
  if (!raw) return "";
  const parts = raw.split(/[\\/]+/).filter(Boolean);
  if (parts.length <= 2) return truncateText(raw, 36);
  return truncateText(parts.slice(-2).join("/"), 36);
}

export function truncateUtf8Bytes(text, maxBytes) {
  const raw = String(text ?? "");
  if (typeof TextEncoder === "undefined") {
    return raw.length > maxBytes ? raw.slice(0, maxBytes) : raw;
  }
  const encoder = new TextEncoder();
  if (encoder.encode(raw).length <= maxBytes) return raw;
  let lo = 0;
  let hi = raw.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (encoder.encode(raw.slice(0, mid)).length <= maxBytes - 4) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return `${raw.slice(0, lo)}…`;
}

export function formatDuration(ms) {
  const value = Number(ms);
  if (!Number.isFinite(value) || value < 0) return "--";
  if (value < 1000) return `${Math.round(value)}ms`;
  const totalSec = Math.floor(value / 1000);
  if (totalSec < 60) {
    const tenths = Math.floor((value % 1000) / 100);
    return `${totalSec}.${tenths}s`;
  }
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  if (min < 60) return `${min}m ${String(sec).padStart(2, "0")}s`;
  const hr = Math.floor(min / 60);
  const remMin = min % 60;
  return `${hr}h ${remMin}m`;
}

function formatClock(isoOrDate) {
  const date = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(date.getTime())) return "--:--:--";
  const pad = n => String(n).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function formatDateTime(iso) {
  if (!iso) return "--";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  const pad = n => String(n).padStart(2, "0");
  return `${date.getMonth() + 1}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function gateMeta(gate) {
  return GATE_MODES.find(item => item.value === gate) || GATE_MODES[0];
}

function targetMeta(target) {
  return TARGET_MODES.find(item => item.value === target) || TARGET_MODES[0];
}

export function formatModelOptionLabel(model) {
  if (!model) return "";
  const parts = [model.name || model.id];
  if (model.provider) parts.push(model.provider);
  return parts.join(" · ");
}

export function normalizeStage(raw = {}, index = 0) {
  const validGate = GATE_MODES.some(g => g.value === raw.gate) ? raw.gate : "auto_on_clean";
  const validTarget = TARGET_MODES.some(t => t.value === raw.target) ? raw.target : "new_session";
  const validMode = HANDOFF_MODES.some(m => m.value === raw.handoffMode) ? raw.handoffMode : "normal";
  return {
    id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : uid(`st${index + 1}`),
    name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : `阶段 ${index + 1}`,
    model: typeof raw.model === "string" ? raw.model.trim() : "",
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
    if (!String(stage?.prompt || "").trim()) return `第 ${i + 1} 阶段「${stage.name}」缺少提示词模板`;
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

export function promptSignatureOf(promptText) {
  const raw = String(promptText || "");
  let hash = 5381;
  for (let i = 0; i < raw.length; i += 1) {
    hash = ((hash << 5) + hash + raw.charCodeAt(i)) | 0;
  }
  return `${raw.length}:${(hash >>> 0).toString(36)}`;
}

// Truncation-safe companion of promptSignatureOf: hosts may store user messages
// truncated to ~20 KB, so a full-prompt signature would never match. The prefix
// signature only covers the first PROMPT_PREFIX_SIGNATURE_CHARS characters and
// is also computed over the bounded prompt the host actually received.
const PROMPT_PREFIX_SIGNATURE_CHARS = 4000;
const HOST_TRUNCATION_SUFFIXES = [
  "\n…（内容已截断）",
  "…（内容已截断）",
  "（内容已截断）",
  "[...内容已截断，完整记录请打开对应会话查看]",
  "[...内容已截断]",
  "...[truncated]",
  "[truncated]",
];

export function promptPrefixSignatureOf(promptText) {
  const raw = String(promptText || "");
  // Always hash the truncated head: a host-truncated copy of the message and
  // the full prompt then share one signature (same length key, same digest).
  const head = raw.length > PROMPT_PREFIX_SIGNATURE_CHARS
    ? raw.slice(0, PROMPT_PREFIX_SIGNATURE_CHARS)
    : raw;
  return `p${head.length}:${promptSignatureOf(head)}`;
}

function stripTruncationSuffix(text) {
  const s = String(text || "");
  for (const suffix of HOST_TRUNCATION_SUFFIXES) {
    if (s.endsWith(suffix)) {
      return { body: s.slice(0, s.length - suffix.length), hasMarker: true };
    }
  }
  return { body: s, hasMarker: false };
}

function parsePromptLengthFromSignature(signature) {
  const match = /^(\d+):/.exec(String(signature || ""));
  return match ? Number(match[1]) : 0;
}

function utf8ByteLength(text) {
  try {
    return new TextEncoder().encode(String(text || "")).length;
  } catch {
    return String(text || "").length;
  }
}

function messageIdOf(message) {
  if (!message || typeof message !== "object") return "";
  return String(message.id || message.item_id || message.itemId || message.message_id || message.messageId || "").trim();
}

function extractQueueEntryText(entry) {
  if (!entry || typeof entry !== "object") return "";
  if (typeof entry.text === "string" && entry.text) return entry.text;
  if (typeof entry.prompt === "string" && entry.prompt) return entry.prompt;
  if (typeof entry.message === "string" && entry.message) return entry.message;
  if (typeof entry.content === "string" && entry.content) return entry.content;
  if (Array.isArray(entry.content)) {
    return entry.content
      .map(part => (typeof part === "string" ? part : String(part?.text || "")))
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

function matchesTruncatedPrefix(rawText, { message = null, prefixSignature = "", signature = "", promptText = "" } = {}) {
  if (!prefixSignature) return false;
  const trimmed = String(rawText || "").trim();
  if (!trimmed) return false;
  const expectedFull = String(promptText || "").trim();
  const expectedLen = expectedFull ? expectedFull.length : parsePromptLengthFromSignature(signature);
  const { body, hasMarker } = stripTruncationSuffix(trimmed);
  const cleanBody = body.trim();
  if (!cleanBody) return false;
  const explicitTruncated = Boolean(message?.truncated === true || hasMarker);
  const exactPrefixCap = cleanBody.length === PROMPT_PREFIX_SIGNATURE_CHARS
    && expectedLen > PROMPT_PREFIX_SIGNATURE_CHARS;
  const byteLen = utf8ByteLength(cleanBody);
  const nearHostByteCap = byteLen >= 19800 && byteLen <= 20100
    && (expectedLen > cleanBody.length || utf8ByteLength(expectedFull) > 20000);
  if (!explicitTruncated && !exactPrefixCap && !nearHostByteCap) {
    return false;
  }
  if (expectedFull && !expectedFull.startsWith(cleanBody)) {
    return false;
  }
  if (expectedLen > 0 && cleanBody.length >= expectedLen && !explicitTruncated) {
    return false;
  }
  return promptPrefixSignatureOf(cleanBody) === prefixSignature;
}

function turnStartMs(turn) {
  const raw = String(turn?.started_at || turn?.startedAt || turn?.start_time || "").trim();
  if (!raw) return 0;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function turnMessageMatchesPromptExact(message, signature, promptText) {
  if (!message || String(message?.role || "") !== "user") return false;
  const text = String(message?.text || "").trim();
  if (!text) return false;
  if (signature && promptSignatureOf(text) === signature) return true;
  if (promptText && text === String(promptText).trim()) return true;
  return false;
}

function turnMessageMatchesTruncatedPrefix(message, signature, promptText, prefixSignature) {
  if (!message || String(message?.role || "") !== "user") return false;
  const text = String(message?.text || "").trim();
  if (!text) return false;
  return matchesTruncatedPrefix(text, { message, prefixSignature, signature, promptText });
}

// Saved dispatch receipts pin the identity of the one delivered prompt. A
// candidate (queue entry, view message/turn, or attributed turn) carrying a
// DIFFERENT non-empty value for any of these identifiers is a different
// prompt: attaching or attributing it would overwrite the saved receipts or
// adopt an unrelated turn's outcome. Empty on either side is not a conflict —
// older hosts may omit fields, and a candidate identified purely by text with
// no identifiers of its own cannot contradict the saved ones.
export function hasIdentifierConflict(saved, candidate) {
  for (const key of ["token", "turnId", "promptId", "messageId"]) {
    const a = String(saved?.[key] || "").trim();
    const b = String(candidate?.[key] || "").trim();
    if (a && b && a !== b) return true;
  }
  return false;
}

function userMessageOfTurn(messages, turnId) {
  if (!turnId) return null;
  const list = Array.isArray(messages) ? messages : [];
  return list.find(m => String(m?.role || "") === "user"
    && String(m?.turnId || m?.turn_id || "") === turnId) || null;
}

export function extractBaseline(view) {
  const turnIds = new Set();
  const turns = Array.isArray(view?.turns) ? view.turns : [];
  for (const turn of turns) {
    const tid = turn?.turn_id || turn?.turnId;
    if (tid) turnIds.add(String(tid));
  }
  const messages = Array.isArray(view?.messages) ? view.messages : [];
  const lastAssistant = [...messages].reverse().find(m => m?.role === "assistant");
  const lastTurn = turns.length > 0 ? turns[turns.length - 1] : null;
  return {
    turnIds,
    turnCount: turns.length,
    messageCount: messages.length,
    lastAssistantId: lastAssistant?.id ? String(lastAssistant.id) : "",
    lastTurnId: lastTurn ? String(lastTurn.turn_id || lastTurn.turnId || "") : "",
    capturedAt: Date.now(),
  };
}

export function newBaselineSnapshot(promptText = "", promptMarker = "", options = {}) {
  const prompt = String(promptText || "");
  return {
    turnIds: new Set(),
    turnCount: 0,
    messageCount: 0,
    lastAssistantId: "",
    lastTurnId: "",
    promptCount: -1,
    assistantCount: -1,
    sentAtMs: Date.now(),
    dispatchedAtMs: Date.now(),
    promptText: prompt,
    promptMarker: String(promptMarker || ""),
    promptSignature: typeof promptMarker === "string" && promptMarker ? promptMarker : promptSignatureOf(prompt),
    promptPrefixSignature: typeof options.prefixSignature === "string" && options.prefixSignature
      ? options.prefixSignature
      : promptPrefixSignatureOf(prompt),
    trackedTurnId: String(options.trackedTurnId || "").trim(),
    receiptPromptId: String(options.receiptPromptId || "").trim(),
    receiptMessageId: String(options.receiptMessageId || "").trim(),
    baselineTurnIds: [],
    baselineMessageCount: 0,
  };
}

function mergeBaselineSnapshot(baseline, promptsResult) {
  if (!baseline || baseline.promptCount === undefined || baseline.promptCount < 0) return baseline;
  const next = { ...baseline };
  const active = promptsResult?.active && typeof promptsResult.active === "object" ? promptsResult.active : null;
  const items = Array.isArray(promptsResult?.items) ? promptsResult.items : [];
  const queued = Array.isArray(promptsResult?.queued) ? promptsResult.queued : [];
  let count = items.length + queued.length;
  if (active && Object.keys(active).length > 0) count += 1;
  next.promptCount = count;
  return next;
}

function hasActivePrompts(promptsResult) {
  if (!promptsResult || typeof promptsResult !== "object") return false;
  const active = promptsResult.active;
  if (active && typeof active === "object" && Object.keys(active).length > 0) {
    const status = String(active.status || "").toLowerCase();
    if (!status || status === "running" || status === "pending" || status === "queued" || status === "in_progress") {
      return true;
    }
  }
  if (Array.isArray(promptsResult.queued) && promptsResult.queued.length > 0) return true;
  if (Array.isArray(promptsResult.items) && promptsResult.items.some(item => {
    const st = String(item?.status || "").toLowerCase();
    return st === "running" || st === "queued" || st === "pending";
  })) {
    return true;
  }
  return false;
}

export function hasPendingInteractions(waitResult, view) {
  const waitPending = waitResult?.pendingInteractions ?? waitResult?.pending_interactions;
  if (Array.isArray(waitPending) && waitPending.length > 0) return true;
  if (Array.isArray(view?.approvals) && view.approvals.length > 0) return true;
  const pendingKind = String(view?.session?.pending_interaction || "").toLowerCase();
  if (pendingKind && pendingKind !== "none") return true;
  return false;
}

export function isSessionBusy(view, promptsResult) {
  if (hasActivePrompts(promptsResult)) return true;
  const session = view?.session;
  if (!session || typeof session !== "object") return false;
  if (session.busy || session.main_turn_active) return true;
  const activity = String(session.activity || "").toLowerCase();
  if (activity === "turn" || activity === "running") return true;
  const status = String(session.status || "").toLowerCase();
  if (status === "running" || status === "busy") return true;
  return false;
}

function formatTurnError(err) {
  if (!err) return "";
  if (typeof err === "string") return err.trim();
  if (typeof err === "object") {
    const msg = String(err.message || err.msg || err.detail || "").trim();
    const code = String(err.code || err.status_code || "").trim();
    if (code && msg) return `${code}: ${msg}`;
    return msg || code;
  }
  return String(err);
}

function newTurnErrorText(turn) {
  const err = turn?.error;
  if (!err) return "";
  const msg = typeof err === "string"
    ? err.trim()
    : String(err.message || err.msg || err.detail || err.text || "").trim();
  const code = String(err.code || err.statusCode || err.status_code || "").trim();
  if (code && msg) return `${code}: ${msg}`;
  return msg || code;
}

const BAD_TURN_STATES = new Set([
  "failed",
  "error",
  "errored",
  "aborted",
  "cancelled",
  "canceled",
  "timeout",
  "timed_out",
  "interrupted",
  "stopped",
  "killed",
  "denied",
  "refused",
  "rejected",
]);
const DONE_TURN_STATES = new Set(["completed", "complete", "done", "success", "succeeded", "finished", "ended", "ok"]);

// Lifecycle state (turn.status) and terminal reason (end_reason / outcome /
// stop_reason / termination_reason) are separate facts: a turn can be
// status:"ended" with a full transcript yet end_reason:"interrupted". The
// reason wins over the lifecycle state — an interrupted turn must never be
// treated as success just because its status reads ended (High 3).
function turnEndReasonRaw(turn) {
  if (!turn || typeof turn !== "object") return "";
  const candidates = [
    turn.end_reason,
    turn.endReason,
    turn.outcome,
    turn.stop_reason,
    turn.stopReason,
    turn.termination_reason,
    turn.terminationReason,
    typeof turn.error === "object" ? (turn.error?.reason || turn.error?.code || turn.error?.kind) : "",
    turn.errorMessage,
  ];
  for (const value of candidates) {
    const text = String(value ?? "").trim().toLowerCase();
    if (text) return text;
  }
  return "";
}

// Every terminal-reason field on the turn: any one of them naming a bad
// outcome fails the turn even if another field reads completed (High 3).
function turnEndReasonValues(turn) {
  if (!turn || typeof turn !== "object") return [];
  const values = [
    turn.end_reason,
    turn.endReason,
    turn.outcome,
    turn.stop_reason,
    turn.stopReason,
    turn.termination_reason,
    turn.terminationReason,
    typeof turn.error === "object" ? (turn.error?.reason || turn.error?.code || turn.error?.kind) : "",
    turn.errorMessage,
  ];
  return values
    .map(value => String(value ?? "").trim().toLowerCase())
    .filter(Boolean);
}

function turnLifecycleState(turn) {
  if (!turn || typeof turn !== "object") return "";
  return String(turn?.status || "").trim().toLowerCase();
}

function turnExplicitlySucceeded(turn) {
  if (turnFailedState(turn)) return false;
  const raw = turnLifecycleState(turn);
  if (!raw) return false;
  return DONE_TURN_STATES.has(raw) || raw.startsWith("completed");
}

function turnFailedState(turn) {
  for (const reason of turnEndReasonValues(turn)) {
    if (BAD_TURN_STATES.has(reason)) return reason;
  }
  const lifecycle = turnLifecycleState(turn);
  return BAD_TURN_STATES.has(lifecycle) ? lifecycle : "";
}

function turnEndedNormally(turn) {
  if (turnFailedState(turn)) return false;
  if (!turnExplicitlySucceeded(turn)) return false;
  return Boolean(String(turn?.ended_at || turn?.endedAt || "").trim());
}

function appendTurnError(errors, turn, label) {
  const text = newTurnErrorText(turn);
  if (text) errors.push(label ? `${label}：${text}` : text);
}

function targetAssistantTexts(view, targetTurnId) {
  const messages = Array.isArray(view?.messages) ? view.messages : [];
  let candidates = [];
  if (targetTurnId) {
    candidates = messages.filter(m => String(m?.turnId || m?.turn_id || "") === targetTurnId);
  }
  if (candidates.length === 0) {
    const idx = messages.findIndex(m => String(m?.turnId || m?.turn_id || "") === targetTurnId);
    if (idx >= 0) candidates = messages.slice(idx + 1);
  }
  if (candidates.length === 0) {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (m?.role === "assistant" && String(m?.text || "").trim()) {
        candidates = [m];
        break;
      }
      if (m?.role === "user") break;
    }
  }
  return candidates
    .filter(m => m?.role === "assistant" && String(m?.text || "").trim())
    .map(m => String(m.text).trim());
}

export function extractStageOutcome(view, baseline = null, eventSignals = null) {
  const empty = {
    hasError: false,
    errorMessage: "",
    outputText: "",
    summary: "",
    latestTurnId: "",
    hasNewActivity: false,
    verifiedNewTurn: false,
  };
  const base = baseline && typeof baseline === "object" ? baseline : null;
  if (!base) return empty;
  const baseTurns = base.turnIds instanceof Set ? base.turnIds : new Set();
  const turns = Array.isArray(view?.turns) ? view.turns : [];
  const dispatchedMs = typeof base.dispatchedAtMs === "number" ? base.dispatchedAtMs : 0;
  const signature = typeof base.promptSignature === "string" ? base.promptSignature : "";
  const prefixSignature = typeof base.promptPrefixSignature === "string" ? base.promptPrefixSignature : "";
  const promptText = typeof base.promptText === "string" ? base.promptText : "";
  const trackedTurnId = String(base.trackedTurnId || "").trim();
  const receiptMessageId = String(base.receiptMessageId || "").trim();
  const messages = Array.isArray(view?.messages) ? view.messages : [];

  const candidateById = tid => {
    if (!tid) return null;
    return turns.find(t => String(t?.turn_id || t?.turnId || "") === tid) || null;
  };

  let candidateTurns = [];
  const receiptPromptId = String(base.receiptPromptId || "").trim();
  const dispatchToken = String(base.dispatchToken || "").trim();
  const savedIdentity = {
    token: dispatchToken,
    turnId: trackedTurnId,
    promptId: receiptPromptId,
    messageId: receiptMessageId,
  };

  if (trackedTurnId) {
    const tracked = candidateById(trackedTurnId);
    if (tracked) {
      const trackedMsg = userMessageOfTurn(messages, trackedTurnId);
      if (!hasIdentifierConflict(savedIdentity, { turnId: trackedTurnId, messageId: trackedMsg ? messageIdOf(trackedMsg) : "" })) {
        candidateTurns = [tracked];
      }
    }
  }

  if (candidateTurns.length === 0 && receiptMessageId) {
    const receiptMsg = messages.find(m =>
      String(m?.role || "") === "user" && messageIdOf(m) === receiptMessageId);
    const receiptMsgTurnId = String(receiptMsg?.turnId || receiptMsg?.turn_id || "").trim();
    if (receiptMsgTurnId && !baseTurns.has(receiptMsgTurnId)) {
      const matched = candidateById(receiptMsgTurnId);
      if (matched && !hasIdentifierConflict(savedIdentity, { turnId: receiptMsgTurnId, messageId: messageIdOf(receiptMsg), promptId: "" })) {
        candidateTurns = [matched];
      }
    }
  }

  if (candidateTurns.length === 0) {
    const afterBaseline = turns.filter(t => {
      const tid = String(t?.turn_id || t?.turnId || "");
      return tid && !baseTurns.has(tid);
    });
    const eligibleTurns = afterBaseline.filter(t => {
      if (turnStartMs(t) && dispatchedMs && turnStartMs(t) < dispatchedMs) return false;
      const tid = String(t?.turn_id || t?.turnId || "").trim();
      const uMsg = userMessageOfTurn(messages, tid);
      if (hasIdentifierConflict(savedIdentity, { turnId: tid, messageId: uMsg ? messageIdOf(uMsg) : "" })) {
        return false;
      }
      return true;
    });

    const exactTurnMatches = eligibleTurns.filter(t => {
      const promptMeta = String(t?.prompt || t?.promptText || t?.prompt_signature || t?.promptSignature || "");
      if (promptMeta && (
        (signature && promptSignatureOf(promptMeta) === signature)
        || (promptText && promptMeta.trim() === promptText.trim())
      )) return true;
      const tid = String(t?.turn_id || t?.turnId || "");
      const userMsg = messages.find(m =>
        String(m?.turnId || m?.turn_id || "") === tid
        && (!receiptMessageId || !messageIdOf(m) || messageIdOf(m) === receiptMessageId)
        && turnMessageMatchesPromptExact(m, signature, promptText));
      if (userMsg && receiptMessageId && messageIdOf(userMsg) && messageIdOf(userMsg) !== receiptMessageId) return false;
      return Boolean(userMsg);
    });
    // Multiple full-prompt-identical candidate turns cannot be attributed to
    // this dispatch: picking the last one could adopt an unrelated turn's
    // outcome. Ambiguity must surface as unverified instead of success.
    if (exactTurnMatches.length > 1) {
      return {
        ...empty,
        hasError: true,
        errorMessage: "会话中存在多个完整提示词相同的候选回合，无法唯一归因本次投递的结果，需人工核对。",
        hasNewActivity: true,
        verifiedNewTurn: false,
        deliveryUncertain: true,
      };
    }
    if (exactTurnMatches.length > 0) {
      candidateTurns = exactTurnMatches;
    }

    if (candidateTurns.length === 0 && (signature || promptText)) {
      const matchedUserMessages = messages.filter(m => {
        if (receiptMessageId && messageIdOf(m) && messageIdOf(m) !== receiptMessageId) return false;
        const msgTid = String(m?.turnId || m?.turn_id || "");
        const matches = !msgTid
          ? turnMessageMatchesPromptExact(m, signature, promptText)
          : turnMessageMatchesPromptExact(m, signature, promptText) && !baseTurns.has(msgTid);
        if (!matches) return false;
        return !hasIdentifierConflict(savedIdentity, { turnId: msgTid, messageId: messageIdOf(m) });
      });
      const matchedTurnId = matchedUserMessages.length === 1
        ? String(matchedUserMessages[0]?.turnId || matchedUserMessages[0]?.turn_id || "")
        : "";
      const matchedTurn = matchedTurnId ? candidateById(matchedTurnId) : null;
      if (matchedTurn && !(turnStartMs(matchedTurn) && dispatchedMs && turnStartMs(matchedTurn) < dispatchedMs)) {
        candidateTurns = [matchedTurn];
      }
    }

    if (candidateTurns.length === 0 && prefixSignature) {
      const truncatedTurnMatches = eligibleTurns.filter(t => {
        const promptMeta = String(t?.prompt || t?.promptText || "");
        if (promptMeta && matchesTruncatedPrefix(promptMeta, { prefixSignature, signature, promptText })) {
          return true;
        }
        const tid = String(t?.turn_id || t?.turnId || "");
        const userMsg = messages.find(m =>
          String(m?.turnId || m?.turn_id || "") === tid
          && (!receiptMessageId || !messageIdOf(m) || messageIdOf(m) === receiptMessageId)
          && turnMessageMatchesTruncatedPrefix(m, signature, promptText, prefixSignature));
        if (userMsg && receiptMessageId && messageIdOf(userMsg) && messageIdOf(userMsg) !== receiptMessageId) return false;
        return Boolean(userMsg);
      });
      if (truncatedTurnMatches.length === 1) {
        candidateTurns = truncatedTurnMatches;
      }
    }
  }

  if (candidateTurns.length === 0) {
    if (signature || prefixSignature || promptText || trackedTurnId || receiptMessageId || base.receiptPromptId) {
      return { ...empty, hasNewActivity: false, verifiedNewTurn: false };
    }
    if (turns.length === 0) {
      return { ...empty, hasNewActivity: false };
    }
    const fallbackTurn = turns[turns.length - 1];
    const fallbackId = String(fallbackTurn.turn_id || fallbackTurn.turnId || "");
    if (baseTurns.has(fallbackId)) {
      return { ...empty, hasNewActivity: false };
    }
    if (dispatchedMs && turnStartMs(fallbackTurn) && turnStartMs(fallbackTurn) < dispatchedMs) {
      return { ...empty, hasNewActivity: false };
    }
    candidateTurns = [fallbackTurn];
  }

  const targetTurn = candidateTurns[candidateTurns.length - 1];
  const targetTurnId = String(targetTurn.turn_id || targetTurn.turnId || "");

  let outputText = targetAssistantTexts(view, targetTurnId).join("\n\n").trim();
  if (!outputText && eventSignals?.lastAssistantText && eventSignals?.latestTurnId === targetTurnId) {
    outputText = String(eventSignals.lastAssistantText).trim();
  }
  if (outputText.length > MAX_RUNTIME_OUTPUT_CHARS) {
    outputText = `${outputText.slice(0, MAX_RUNTIME_OUTPUT_CHARS)}\n\n[...内容已截断，完整记录请打开对应会话查看]`;
  }

  const errors = [];
  if (view?.turnsError) errors.push(String(view.turnsError).trim());
  appendTurnError(errors, targetTurn, "阶段回合错误");
  if (eventSignals?.error) errors.push(formatTurnError(eventSignals.error));
  const failedState = turnFailedState(targetTurn);
  if (failedState) {
    errors.push(`回合结束状态：${failedState}`);
  } else if (!turnExplicitlySucceeded(targetTurn)) {
    errors.push("回合未达到明确成功终态（缺少 completed/succeeded 等成功状态或未收到正常结束事件），不能视为本阶段成功。");
  } else if (!turnEndedNormally(targetTurn)) {
    errors.push("回合已成功但缺少正常结束标记，结果未核实。");
  }
  const errorMsgNode = messages.find(m => String(m?.turnId || m?.turn_id || "") === targetTurnId && m?.errorCode);
  if (errorMsgNode) {
    errors.push(String(errorMsgNode.text || errorMsgNode.errorCode).trim());
  }

  const uniqueErrors = [...new Set(errors.filter(Boolean))];
  const hasError = uniqueErrors.length > 0;
  const errorMessage = uniqueErrors.join("；");
  const summary = outputText
    ? truncateText(outputText, MAX_STORED_OUTPUT_CHARS)
    : (hasError ? `执行出错：${errorMessage}` : "（本阶段未产生文本回复）");

  return {
    hasError,
    errorMessage,
    outputText,
    summary,
    latestTurnId: targetTurnId,
    hasNewActivity: true,
    verifiedNewTurn: true,
  };
}

export function evaluateGateDecision(gate, prevOutcome, pauseRequested = false, unverified = false) {
  if (pauseRequested) {
    return {
      action: "pause",
      reason: "manual_pause",
      message: "已按要求暂停，看完本步结果后点「继续下一步」或「终止接力」。",
    };
  }
  if (prevOutcome?.status === "skipped") {
    return {
      action: "pause",
      reason: "prev_skipped",
      message: "上一阶段被人工跳过、没有真实执行结果，为避免把跳过当作正常产出，已暂停。请审核后决定放行、重试或终止。",
    };
  }
  if (unverified || prevOutcome?.deliveryUncertain || prevOutcome?.hasError) {
    const detail = unverified
      ? "本阶段执行结果未能核实，为避免误判已暂停。"
      : (prevOutcome?.hasError ? `上一阶段检测到异常（${prevOutcome.errorMessage || "执行出错"}）。` : "上一阶段投递状态未确认，为避免重复发送已暂停。");
    return {
      action: "pause",
      reason: prevOutcome?.hasError ? "error_blocked" : "unverified",
      message: `${detail}门禁已拦截：即使配置了「无条件自动进入」，出错或未核实的阶段也必须人工处置。请决定放行、重试或终止。`,
    };
  }
  if (gate === "manual_confirm") {
    return {
      action: "pause",
      reason: "manual_confirm",
      message: "已到达「人工审核放行」门禁，请确认上一阶段摘要无误后放行或终止。",
    };
  }
  return {
    action: "proceed",
    reason: gate === "auto_always" ? "auto_always" : "auto_on_clean",
    message: gate === "auto_always"
      ? "上一阶段确认无误，「无条件自动进入」门禁通过，自动续跑下一阶段。"
      : "上一阶段无错完成，「无错自动进入」门禁通过，自动续跑下一阶段。",
  };
}

function compactRunForIndex(run) {
  const stages = Array.isArray(run?.stages) ? run.stages : [];
  return {
    id: run.id,
    templateId: run.templateId || "",
    templateName: truncateText(run.templateName || "未命名接力链", 80),
    goal: truncateText(run.goal || "", 180),
    cwd: truncateText(run.cwd || "", 180),
    status: run.status || "stopped",
    startedAt: run.startedAt || "",
    endedAt: run.endedAt || "",
    durationMs: typeof run.durationMs === "number" ? run.durationMs : 0,
    stageCount: stages.length,
    completedCount: stages.filter(s => s.status === "completed").length,
  }
}

function compactRunForDetail(run) {
  const stages = Array.isArray(run?.stages) ? run.stages.slice(0, MAX_STAGES) : [];
  const logs = Array.isArray(run?.logs) ? run.logs.slice(-MAX_STORED_LOGS) : [];
  return {
    id: run.id,
    templateId: run.templateId || "",
    templateName: truncateText(run.templateName || "未命名接力链", 80),
    goal: truncateText(run.goal || "", 800),
    cwd: truncateText(run.cwd || "", 300),
    baseSessionId: run.baseSessionId || "",
    status: run.status || "stopped",
    currentStageIndex: typeof run.currentStageIndex === "number" ? run.currentStageIndex : 0,
    gateReason: run.gateReason || "",
    gateMessage: truncateText(run.gateMessage || "", 320),
    startedAt: run.startedAt || "",
    endedAt: run.endedAt || "",
    durationMs: typeof run.durationMs === "number" ? run.durationMs : 0,
    stages: stages.map(st => ({
      id: st.id || "",
      name: truncateText(st.name || "", 60),
      model: st.model || "",
      target: st.target || "new_session",
      handoffMode: st.handoffMode || "normal",
      gate: st.gate || "auto_on_clean",
      prompt: truncateText(st.prompt || "", MAX_STORED_PROMPT_CHARS),
      status: st.status || "pending",
      sessionId: st.sessionId || "",
      startedAt: st.startedAt || "",
      endedAt: st.endedAt || "",
      durationMs: typeof st.durationMs === "number" ? st.durationMs : 0,
      hasError: Boolean(st.hasError),
      errorMessage: truncateText(st.errorMessage || "", 320),
      deliveryUncertain: Boolean(st.deliveryUncertain),
      dispatchToken: st.dispatchToken || "",
      promptSignature: st.promptSignature || "",
      promptPrefixSignature: st.promptPrefixSignature || "",
      dispatchedAtMs: typeof st.dispatchedAtMs === "number" ? st.dispatchedAtMs : 0,
      baselineTurnIds: Array.isArray(st.baselineTurnIds) ? st.baselineTurnIds.map(v => String(v)) : [],
      baselineMessageCount: Number.isFinite(st.baselineMessageCount) ? st.baselineMessageCount : 0,
      trackedTurnId: st.trackedTurnId || "",
      receiptPromptId: st.receiptPromptId || "",
      receiptMessageId: st.receiptMessageId || "",
      receiptId: st.receiptId || "",
      dispatchAccepted: Boolean(st.dispatchAccepted),
      runtimeOutput: truncateText(st.runtimeOutput || "", MAX_STORED_OUTPUT_CHARS),
      outputSummary: truncateText(st.outputSummary || "", MAX_STORED_OUTPUT_CHARS),
      renderedPromptPreview: truncateText(st.renderedPromptPreview || "", 600),
    })),
    logs: logs.map(entry => ({
      at: entry.at || "",
      level: entry.level || "info",
      stageIndex: typeof entry.stageIndex === "number" ? entry.stageIndex : -1,
      text: truncateText(entry.text || "", 240),
    })),
  };
}

function safeSubscribe(ctx, scopeName, listener) {
  const subscribeFn = typeof ctx?.events?.subscribe === "function"
    ? ctx.events.subscribe.bind(ctx.events)
    : (typeof ctx?.events?.on === "function" ? ctx.events.on.bind(ctx.events) : null);
  if (!subscribeFn) return { dispose() {} };
  try {
    const handle = subscribeFn(scopeName, listener);
    if (handle && typeof handle.dispose === "function") return handle;
    if (typeof handle === "function") return { dispose: handle };
  } catch (cause) {
    ctx.log?.("warn", `订阅 ${scopeName} 事件失败：${errorText(cause)}`);
  }
  return { dispose() {} };
}

const SHARED_CLASSES = {
  "rl-title": "ekdp-p-title",
  "rl-tabs": "ekdp-p-tabs",
  "rl-tab": "ekdp-p-tab",
  "rl-badge": "ekdp-kit-badge",
  "rl-btn": "ekdp-p-btn ekdp-p-btn-sm",
  "rl-input": "ekdp-p-input",
  "rl-select": "ekdp-p-select",
  "rl-textarea": "ekdp-p-textarea",
  "rl-empty": "ekdp-p-empty",
};

function surfaceClasses(value) {
  const classes = String(value);
  const names = classes.split(/\s+/);
  const shared = names.map(name => Object.hasOwn(SHARED_CLASSES, name) ? SHARED_CLASSES[name] : "").filter(Boolean);
  if (shared.some(name => name.startsWith("ekdp-p-btn "))) {
    if (names.some(name => /(?:^|--|is-)primary$/.test(name))) shared.push("ekdp-p-btn-primary");
    else if (names.some(name => /(?:^|--|is-)danger$/.test(name))) shared.push("ekdp-p-btn-danger");
    else if (names.some(name => /(?:^|--|is-)(?:ghost|quiet)$/.test(name))) shared.push("ekdp-p-btn-ghost");
  }
  return shared.length ? classes + " " + shared.join(" ") : classes;
}

function el(doc, tag, attrs, children) {
  const node = doc.createElement(tag);
  let deferredSelectValue;
  if (attrs && typeof attrs === "object") {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === "text") {
        node.textContent = String(value);
      } else if (key === "class") {
        node.className = surfaceClasses(value);
      } else if (key === "style" && typeof value === "string") {
        node.style.cssText = value;
      } else if (key === "disabled") {
        node.disabled = Boolean(value);
      } else if (key === "value" && tag === "select") {
        deferredSelectValue = String(value);
      } else if (key === "value" && (tag === "input" || tag === "textarea")) {
        node.value = String(value);
      } else if (key === "checked" && tag === "input") {
        node.checked = Boolean(value);
      } else if (key.startsWith("on") && typeof value === "function") {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else {
        node.setAttribute(key, String(value));
      }
    }
  }
  if (Array.isArray(children)) {
    for (const child of children) {
      if (child === null || child === undefined || child === false) continue;
      node.append(typeof child === "string" ? doc.createTextNode(child) : child);
    }
  }
  if (deferredSelectValue !== undefined) {
    node.value = deferredSelectValue;
  }
  return node;
}

function makeSvg(doc, pathD, size = 14) {
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.75");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const path = doc.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", pathD);
  svg.append(path);
  return svg;
}

const SHARED_CSS = `
.ekdp-relay-host { display: flex; flex-direction: column; flex: 1 1 auto; min-width: 0; min-height: 0; height: 100%; color: var(--ekdp-text); font: 13.5px/1.5 var(--ekdp-font-ui, system-ui, -apple-system, BlinkMacSystemFont, sans-serif); }
:where(.ekdp-relay-host) * { box-sizing: border-box; }
:where(.ekdp-relay-host) button, :where(.ekdp-relay-host) input, :where(.ekdp-relay-host) select, :where(.ekdp-relay-host) textarea { font: inherit; color: inherit; -webkit-app-region: no-drag; }
:where(.ekdp-relay-host) button:focus-visible, :where(.ekdp-relay-host) input:focus-visible, :where(.ekdp-relay-host) select:focus-visible, :where(.ekdp-relay-host) textarea:focus-visible { outline: 2px solid var(--ekdp-accent); outline-offset: 1px; }
:where(.ekdp-relay-host) .rl-shell { display: flex; flex-direction: column; flex: 1 1 auto; min-width: 0; min-height: 0; background: var(--ekdp-bg); -webkit-app-region: no-drag; }
:where(.ekdp-relay-host) .rl-head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px 14px; padding: 14px 20px 12px; border-bottom: 1px solid var(--ekdp-line); background: var(--ekdp-bg); flex-shrink: 0; }
:where(.ekdp-relay-host) .rl-shell.compact .rl-head { padding: 10px 12px; gap: 8px; }
:where(.ekdp-relay-host) .rl-head-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 200px; }
:where(.ekdp-relay-host) .rl-head-title-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
:where(.ekdp-relay-host) .rl-title { letter-spacing: -0.015em; }
:where(.ekdp-relay-host) .rl-shell.compact .rl-title { font-size: 14px; }
:where(.ekdp-relay-host) .rl-subtitle { margin: 0; font-size: 12px; color: var(--ekdp-text-muted); line-height: 1.45; }
:where(.ekdp-relay-host) .rl-head-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
:where(.ekdp-relay-host) .rl-tabs { display: flex; align-items: center; gap: 4px; padding: 0 20px; border-bottom: 1px solid var(--ekdp-line); background: var(--ekdp-bg); flex-shrink: 0; }
:where(.ekdp-relay-host) .rl-tab { display: inline-flex; align-items: center; gap: 6px; padding: 9px 12px; border: 0; border-bottom: 2px solid transparent; border-radius: 0; background: transparent; color: var(--ekdp-text-muted); font-size: 13px; font-weight: 500; cursor: pointer; }
:where(.ekdp-relay-host) .rl-tab:hover { color: var(--ekdp-text); }
:where(.ekdp-relay-host) .rl-tab[aria-selected="true"] { color: var(--ekdp-text); border-bottom-color: var(--ekdp-accent); font-weight: 600; background: transparent; }
:where(.ekdp-relay-host) .rl-badge { justify-content: center; min-width: 18px; background: var(--ekdp-surface); color: var(--ekdp-text-muted); font-variant-numeric: tabular-nums; }
:where(.ekdp-relay-host) .rl-badge.accent { background: color-mix(in srgb, var(--ekdp-accent) 13%, transparent); color: var(--ekdp-accent); }
:where(.ekdp-relay-host) .rl-badge.warn { background: color-mix(in srgb, var(--ekdp-warning) 16%, transparent); color: var(--ekdp-warning); }
:where(.ekdp-relay-host) .rl-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 16px 20px 28px; display: flex; flex-direction: column; gap: 14px; scrollbar-width: thin; scrollbar-color: var(--ekdp-border) transparent; }
:where(.ekdp-relay-host) .rl-body-inner { width: 100%; max-width: 960px; margin: 0 auto; display: flex; flex-direction: column; gap: 14px; }
:where(.ekdp-relay-host) .rl-shell.compact .rl-body { padding: 12px; gap: 10px; }
:where(.ekdp-relay-host) .rl-shell.compact .rl-body-inner { max-width: none; gap: 10px; }
:where(.ekdp-relay-host) .rl-banner { padding: 9px 12px; border: 1px solid var(--ekdp-line); border-radius: 8px; background: var(--ekdp-surface); font-size: 12.5px; line-height: 1.5; display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
:where(.ekdp-relay-host) .rl-banner.error { border-color: color-mix(in srgb, var(--ekdp-danger) 42%, transparent); background: color-mix(in srgb, var(--ekdp-danger) 10%, transparent); color: var(--ekdp-danger); }
:where(.ekdp-relay-host) .rl-banner.warn { border-color: color-mix(in srgb, var(--ekdp-warning) 44%, transparent); background: color-mix(in srgb, var(--ekdp-warning) 11%, transparent); color: var(--ekdp-text); }
:where(.ekdp-relay-host) .rl-banner.ok { border-color: color-mix(in srgb, var(--ekdp-success) 36%, transparent); background: color-mix(in srgb, var(--ekdp-success) 10%, transparent); color: var(--ekdp-success); }
:where(.ekdp-relay-host) .rl-guide { border: 1px solid color-mix(in srgb, var(--ekdp-accent) 30%, var(--ekdp-line)); border-radius: 12px; background: color-mix(in srgb, var(--ekdp-accent) 5%, var(--ekdp-surface)); padding: 14px 16px; display: flex; flex-direction: column; gap: 12px; }
:where(.ekdp-relay-host) .rl-guide-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
:where(.ekdp-relay-host) .rl-guide-title { margin: 0; font-size: 13.5px; font-weight: 600; color: var(--ekdp-text); }
:where(.ekdp-relay-host) .rl-guide-steps { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
@media (max-width: 720px) {
  :where(.ekdp-relay-host) .rl-guide-steps { grid-template-columns: 1fr; }
}
:where(.ekdp-relay-host) .rl-guide-step { display: flex; align-items: flex-start; gap: 9px; min-width: 0; padding-top: 2px; }
:where(.ekdp-relay-host) .rl-guide-num { display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border-radius: 999px; background: var(--ekdp-accent); color: #ffffff; font-size: 11px; font-weight: 700; flex: none; margin-top: 1px; font-variant-numeric: tabular-nums; }
:where(.ekdp-relay-host) .rl-guide-copy { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
:where(.ekdp-relay-host) .rl-guide-copy strong { font-size: 12.5px; font-weight: 600; color: var(--ekdp-text); }
:where(.ekdp-relay-host) .rl-guide-copy span { font-size: 12px; color: var(--ekdp-text-secondary); line-height: 1.45; }
:where(.ekdp-relay-host) .rl-compact-guide { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; padding: 9px 10px; border-radius: 8px; border: 1px solid color-mix(in srgb, var(--ekdp-accent) 28%, var(--ekdp-line)); background: color-mix(in srgb, var(--ekdp-accent) 6%, var(--ekdp-surface)); font-size: 12px; line-height: 1.45; color: var(--ekdp-text-secondary); }
:where(.ekdp-relay-host) .rl-compact-guide > span { flex: 1 1 auto; min-width: 0; }
:where(.ekdp-relay-host) .rl-cwd-hint { margin: 0; font-size: 11.5px; color: var(--ekdp-text-muted); line-height: 1.4; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
:where(.ekdp-relay-host) .rl-btn { white-space: nowrap; flex-shrink: 0; }
:where(.ekdp-relay-host) .rl-shell.compact .rl-btn { height: 27px; padding: 0 9px; font-size: 12px; }
:where(.ekdp-relay-host) .rl-shell.compact .rl-btn.rl-guide-close, :where(.ekdp-relay-host) .rl-btn.rl-guide-close { flex: none; width: 22px; height: 22px; min-height: 22px; padding: 0; justify-content: center; }
:where(.ekdp-relay-host) .rl-btn[disabled] { opacity: .45; cursor: not-allowed; }
:where(.ekdp-relay-host) .rl-btn.primary { border-color: transparent; }
:where(.ekdp-relay-host) .rl-btn.primary:hover:not([disabled]) { filter: brightness(1.06); }
:where(.ekdp-relay-host) .rl-btn.lg { min-height: 36px; padding: 0 16px; font-size: 13px; font-weight: 600; }
:where(.ekdp-relay-host) .rl-btn.ok { border-color: transparent; background: var(--ekdp-success); color: #fff; font-weight: 600; }
:where(.ekdp-relay-host) .rl-btn.warn { border-color: color-mix(in srgb, var(--ekdp-warning) 45%, transparent); background: color-mix(in srgb, var(--ekdp-warning) 13%, transparent); color: var(--ekdp-warning); font-weight: 600; }
:where(.ekdp-relay-host) .rl-btn.danger { border-color: color-mix(in srgb, var(--ekdp-danger) 40%, transparent); }
:where(.ekdp-relay-host) .rl-btn.quiet { border-color: transparent; color: var(--ekdp-text-muted); }
:where(.ekdp-relay-host) .rl-btn.quiet:hover:not([disabled]) { color: var(--ekdp-text); }
:where(.ekdp-relay-host) .rl-btn.mini { min-height: 24px; padding: 0 8px; font-size: 11.5px; }
:where(.ekdp-relay-host) .rl-pill { display: inline-flex; align-items: center; gap: 4px; height: 21px; padding: 0 8px; border-radius: 999px; background: var(--ekdp-bg-secondary); color: var(--ekdp-text-secondary); font-size: 11.5px; font-weight: 500; white-space: nowrap; }
:where(.ekdp-relay-host) .rl-pill.accent { background: color-mix(in srgb, var(--ekdp-accent) 13%, transparent); color: var(--ekdp-accent); }
:where(.ekdp-relay-host) .rl-pill.ok { background: color-mix(in srgb, var(--ekdp-success) 15%, transparent); color: var(--ekdp-success); }
:where(.ekdp-relay-host) .rl-pill.warn { background: color-mix(in srgb, var(--ekdp-warning) 16%, transparent); color: var(--ekdp-warning); }
:where(.ekdp-relay-host) .rl-pill.danger { background: color-mix(in srgb, var(--ekdp-danger) 15%, transparent); color: var(--ekdp-danger); }
:where(.ekdp-relay-host) .rl-section { border: 1px solid var(--ekdp-line); border-radius: 12px; background: var(--ekdp-surface); padding: 15px 16px; display: flex; flex-direction: column; gap: 12px; }
:where(.ekdp-relay-host) .rl-shell.compact .rl-section { padding: 11px 12px; gap: 10px; border-radius: 10px; }
:where(.ekdp-relay-host) .rl-section-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
:where(.ekdp-relay-host) .rl-section-title-group { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
:where(.ekdp-relay-host) .rl-section-title { margin: 0; font-size: 13.5px; font-weight: 600; display: flex; align-items: center; gap: 7px; color: var(--ekdp-text); }
:where(.ekdp-relay-host) .rl-template-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 10px; }
:where(.ekdp-relay-host) .rl-tpl-card { display: flex; flex-direction: column; align-items: flex-start; gap: 7px; padding: 11px 12px; border: 1px solid var(--ekdp-line); border-radius: 10px; background: var(--ekdp-bg); cursor: pointer; text-align: left; transition: border-color 140ms ease, background-color 140ms ease; }
:where(.ekdp-relay-host) .rl-tpl-card:hover { background: var(--ekdp-hover); border-color: var(--ekdp-border); }
:where(.ekdp-relay-host) .rl-tpl-card[aria-pressed="true"] { border-color: var(--ekdp-accent); background: color-mix(in srgb, var(--ekdp-accent) 8%, var(--ekdp-bg)); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ekdp-accent) 32%, transparent); }
:where(.ekdp-relay-host) .rl-tpl-card-top { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 6px; }
:where(.ekdp-relay-host) .rl-tpl-chip-name { font-size: 13px; font-weight: 600; color: var(--ekdp-text); max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
:where(.ekdp-relay-host) .rl-tpl-chip-meta { font-size: 11px; color: var(--ekdp-text-muted); flex: none; }
:where(.ekdp-relay-host) .rl-tpl-desc { font-size: 12px; color: var(--ekdp-text-secondary); line-height: 1.45; }
:where(.ekdp-relay-host) .rl-chain-preview { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; font-size: 11px; color: var(--ekdp-text-muted); }
:where(.ekdp-relay-host) .rl-chain-pill { display: inline-flex; align-items: center; gap: 3px; padding: 1px 6px; border-radius: 999px; background: var(--ekdp-bg-secondary); color: var(--ekdp-text-secondary); }
:where(.ekdp-relay-host) .rl-chain-pill.is-gate { background: color-mix(in srgb, var(--ekdp-warning) 14%, transparent); color: var(--ekdp-warning); }
:where(.ekdp-relay-host) .rl-chain-arrow { color: var(--ekdp-text-muted); font-size: 10px; }
:where(.ekdp-relay-host) .rl-form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px 12px; }
:where(.ekdp-relay-host) .rl-field { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
:where(.ekdp-relay-host) .rl-field.full { grid-column: 1 / -1; }
:where(.ekdp-relay-host) .rl-label { font-size: 12px; font-weight: 500; color: var(--ekdp-text-secondary); display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; }
:where(.ekdp-relay-host) .rl-input, :where(.ekdp-relay-host) .rl-select, :where(.ekdp-relay-host) .rl-textarea { width: 100%; }
:where(.ekdp-relay-host) .rl-input, :where(.ekdp-relay-host) .rl-select { height: 32px; padding: 0 9px; }
:where(.ekdp-relay-host) .rl-textarea { padding: 9px 11px; min-height: 84px; resize: vertical; line-height: 1.5; }
:where(.ekdp-relay-host) .rl-textarea.is-attention { border-color: var(--ekdp-warning); box-shadow: 0 0 0 2px color-mix(in srgb, var(--ekdp-warning) 24%, transparent); }
:where(.ekdp-relay-host) .rl-input-row { display: flex; align-items: center; gap: 6px; }
:where(.ekdp-relay-host) .rl-input-row .rl-input { flex: 1 1 auto; min-width: 0; }
:where(.ekdp-relay-host) .rl-examples { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
:where(.ekdp-relay-host) .rl-examples-label { font-size: 11.5px; color: var(--ekdp-text-muted); }
:where(.ekdp-relay-host) .rl-example-chip { display: inline-flex; align-items: center; gap: 4px; padding: 3px 9px; border-radius: 999px; border: 1px solid var(--ekdp-line); background: var(--ekdp-bg); color: var(--ekdp-text-secondary); font-size: 11.5px; cursor: pointer; transition: border-color 120ms ease, color 120ms ease, background-color 120ms ease; }
:where(.ekdp-relay-host) .rl-example-chip:hover { border-color: var(--ekdp-accent); color: var(--ekdp-accent); background: color-mix(in srgb, var(--ekdp-accent) 6%, var(--ekdp-bg)); }
:where(.ekdp-relay-host) .rl-launch-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding-top: 10px; border-top: 1px solid var(--ekdp-line); }
:where(.ekdp-relay-host) .rl-launch-summary { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 260px; font-size: 12px; color: var(--ekdp-text-secondary); }
:where(.ekdp-relay-host) .rl-launch-summary strong { color: var(--ekdp-text); font-weight: 600; }
:where(.ekdp-relay-host) .rl-pipeline { display: flex; align-items: stretch; gap: 8px; overflow-x: auto; padding: 2px 0 4px; }
:where(.ekdp-relay-host) .rl-stage-card { flex: 1 1 210px; min-width: 196px; border: 1px solid var(--ekdp-line); border-radius: 10px; background: var(--ekdp-bg); padding: 11px 12px; display: flex; flex-direction: column; gap: 8px; transition: border-color 140ms ease; }
:where(.ekdp-relay-host) .rl-stage-card.selected { border-color: var(--ekdp-accent); }
:where(.ekdp-relay-host) .rl-stage-node-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
:where(.ekdp-relay-host) .rl-stage-head-left { display: flex; align-items: center; gap: 7px; min-width: 0; }
:where(.ekdp-relay-host) .rl-stage-num { display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border-radius: 999px; background: var(--ekdp-bg-secondary); color: var(--ekdp-text); font-size: 11.5px; font-weight: 700; flex: none; font-variant-numeric: tabular-nums; }
:where(.ekdp-relay-host) .rl-stage-card.selected .rl-stage-num { background: var(--ekdp-accent); color: #fff; }
:where(.ekdp-relay-host) .rl-stage-node-title { font-size: 13px; font-weight: 600; color: var(--ekdp-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
:where(.ekdp-relay-host) .rl-stage-inline-field { display: flex; flex-direction: column; gap: 3px; }
:where(.ekdp-relay-host) .rl-stage-inline-label { font-size: 11px; color: var(--ekdp-text-muted); }
:where(.ekdp-relay-host) .rl-stage-inline-select { height: 28px; padding: 0 7px; font-size: 12px; }
:where(.ekdp-relay-host) .rl-stage-foot { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-top: auto; padding-top: 6px; border-top: 1px dashed var(--ekdp-line); font-size: 11px; color: var(--ekdp-text-muted); }
:where(.ekdp-relay-host) .rl-connector { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; padding: 0 2px; flex: none; min-width: 72px; }
:where(.ekdp-relay-host) .rl-connector-line { font-size: 11px; color: var(--ekdp-text-muted); letter-spacing: 1px; }
:where(.ekdp-relay-host) .rl-gate-toggle { padding: 2px 8px; border-radius: 999px; font-size: 10.5px; font-weight: 600; border: 1px solid var(--ekdp-line); background: var(--ekdp-surface); color: var(--ekdp-text-muted); white-space: nowrap; cursor: pointer; transition: filter 120ms ease; }
:where(.ekdp-relay-host) .rl-gate-toggle:hover { filter: brightness(0.95); }
:where(.ekdp-relay-host) .rl-gate-toggle.manual_confirm { border-color: color-mix(in srgb, var(--ekdp-warning) 45%, transparent); background: color-mix(in srgb, var(--ekdp-warning) 14%, transparent); color: var(--ekdp-warning); }
:where(.ekdp-relay-host) .rl-gate-toggle.auto_on_clean { border-color: color-mix(in srgb, var(--ekdp-success) 40%, transparent); background: color-mix(in srgb, var(--ekdp-success) 12%, transparent); color: var(--ekdp-success); }
:where(.ekdp-relay-host) .rl-gate-toggle.auto_always { border-color: color-mix(in srgb, var(--ekdp-accent) 40%, transparent); background: color-mix(in srgb, var(--ekdp-accent) 13%, transparent); color: var(--ekdp-accent); }
:where(.ekdp-relay-host) .rl-adv-toggle { display: flex; align-items: center; justify-content: space-between; gap: 10px; width: 100%; border: 0; padding: 0; background: transparent; color: var(--ekdp-text); cursor: pointer; text-align: left; }
:where(.ekdp-relay-host) .rl-adv-chevron { display: inline-flex; color: var(--ekdp-text-muted); transition: transform 160ms ease; }
:where(.ekdp-relay-host) .rl-adv-chevron.is-open { transform: rotate(180deg); }
:where(.ekdp-relay-host) .rl-adv-body { display: flex; flex-direction: column; gap: 12px; padding-top: 12px; border-top: 1px solid var(--ekdp-line); }
:where(.ekdp-relay-host) .rl-stage-tabs { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
:where(.ekdp-relay-host) .rl-stage-tab { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 8px; border: 1px solid var(--ekdp-line); background: var(--ekdp-bg); color: var(--ekdp-text-secondary); font-size: 12px; cursor: pointer; }
:where(.ekdp-relay-host) .rl-stage-tab.is-active { border-color: var(--ekdp-accent); background: color-mix(in srgb, var(--ekdp-accent) 10%, var(--ekdp-bg)); color: var(--ekdp-accent); font-weight: 600; }
:where(.ekdp-relay-host) .rl-var-bar { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; }
:where(.ekdp-relay-host) .rl-preview-box { padding: 8px 10px; border: 1px solid var(--ekdp-line); border-radius: 6px; background: var(--ekdp-bg); font-size: 12px; line-height: 1.5; white-space: pre-wrap; word-break: break-word; max-height: 140px; overflow-y: auto; color: var(--ekdp-text); }
:where(.ekdp-relay-host) .rl-run-progress { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding-top: 4px; }
:where(.ekdp-relay-host) .rl-run-node { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px; border: 1px solid var(--ekdp-line); background: var(--ekdp-bg); font-size: 12px; color: var(--ekdp-text-secondary); }
:where(.ekdp-relay-host) .rl-run-node.is-ok { border-color: color-mix(in srgb, var(--ekdp-success) 42%, transparent); background: color-mix(in srgb, var(--ekdp-success) 10%, var(--ekdp-bg)); color: var(--ekdp-success); }
:where(.ekdp-relay-host) .rl-run-node.is-accent { border-color: color-mix(in srgb, var(--ekdp-accent) 46%, transparent); background: color-mix(in srgb, var(--ekdp-accent) 12%, var(--ekdp-bg)); color: var(--ekdp-accent); font-weight: 600; }
:where(.ekdp-relay-host) .rl-run-node.is-warn { border-color: color-mix(in srgb, var(--ekdp-warning) 46%, transparent); background: color-mix(in srgb, var(--ekdp-warning) 12%, var(--ekdp-bg)); color: var(--ekdp-warning); font-weight: 600; }
:where(.ekdp-relay-host) .rl-run-node.is-danger { border-color: color-mix(in srgb, var(--ekdp-danger) 46%, transparent); background: color-mix(in srgb, var(--ekdp-danger) 10%, var(--ekdp-bg)); color: var(--ekdp-danger); }
:where(.ekdp-relay-host) .rl-gate-card { border: 1px solid color-mix(in srgb, var(--ekdp-warning) 50%, transparent); border-radius: 10px; background: color-mix(in srgb, var(--ekdp-warning) 9%, var(--ekdp-surface)); padding: 14px 15px; display: flex; flex-direction: column; gap: 10px; }
:where(.ekdp-relay-host) .rl-timeline { display: flex; flex-direction: column; gap: 10px; }
:where(.ekdp-relay-host) .rl-step-card { border: 1px solid var(--ekdp-line); border-radius: 10px; background: var(--ekdp-bg); padding: 11px 12px; display: flex; flex-direction: column; gap: 7px; }
:where(.ekdp-relay-host) .rl-step-card.active { border-color: var(--ekdp-accent); background: color-mix(in srgb, var(--ekdp-accent) 5%, var(--ekdp-bg)); }
:where(.ekdp-relay-host) .rl-step-card.failed { border-color: color-mix(in srgb, var(--ekdp-danger) 48%, transparent); }
:where(.ekdp-relay-host) .rl-step-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
:where(.ekdp-relay-host) .rl-step-left { display: flex; align-items: center; gap: 7px; min-width: 0; flex-wrap: wrap; }
:where(.ekdp-relay-host) .rl-step-meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; color: var(--ekdp-text-muted); }
:where(.ekdp-relay-host) .rl-output-summary { margin: 0; padding: 8px 10px; border-radius: 6px; background: var(--ekdp-surface); font-size: 12px; line-height: 1.5; white-space: pre-wrap; word-break: break-word; max-height: 150px; overflow-y: auto; }
:where(.ekdp-relay-host) .rl-logs { border: 1px solid var(--ekdp-line); border-radius: 8px; background: var(--ekdp-bg); padding: 8px 10px; max-height: 220px; overflow-y: auto; font-family: var(--ekdp-font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace); font-size: 11.5px; line-height: 1.55; display: flex; flex-direction: column; gap: 4px; }
:where(.ekdp-relay-host) .rl-log-row { display: flex; gap: 8px; align-items: flex-start; word-break: break-word; }
:where(.ekdp-relay-host) .rl-log-time { color: var(--ekdp-text-muted); flex: none; font-variant-numeric: tabular-nums; }
:where(.ekdp-relay-host) .rl-log-lvl { flex: none; font-weight: 700; min-width: 42px; }
:where(.ekdp-relay-host) .rl-log-lvl.info { color: var(--ekdp-accent); }
:where(.ekdp-relay-host) .rl-log-lvl.gate { color: var(--ekdp-warning); }
:where(.ekdp-relay-host) .rl-log-lvl.warn { color: var(--ekdp-warning); }
:where(.ekdp-relay-host) .rl-log-lvl.error { color: var(--ekdp-danger); }
:where(.ekdp-relay-host) .rl-log-lvl.ok { color: var(--ekdp-success); }
:where(.ekdp-relay-host) .rl-history-list { display: flex; flex-direction: column; gap: 8px; }
:where(.ekdp-relay-host) .rl-history-card { border: 1px solid var(--ekdp-line); border-radius: 10px; padding: 11px 12px; background: var(--ekdp-bg); display: flex; flex-direction: column; gap: 7px; }
:where(.ekdp-relay-host) .rl-history-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
:where(.ekdp-relay-host) .rl-empty { padding: 28px 18px; text-align: center; color: var(--ekdp-text-muted); display: flex; flex-direction: column; align-items: center; gap: 10px; border: 1px dashed var(--ekdp-line); border-radius: 12px; background: var(--ekdp-surface); }
:where(.ekdp-relay-host) .rl-empty strong { color: var(--ekdp-text); font-size: 14px; }
:where(.ekdp-relay-host) .rl-empty p { margin: 0; font-size: 12.5px; max-width: 440px; line-height: 1.55; }
:where(.ekdp-relay-host) .rl-pulse { display: inline-block; width: 7px; height: 7px; border-radius: 999px; background: var(--ekdp-accent); animation: rlPulse 1.4s ease-in-out infinite; }
@keyframes rlPulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: .35; transform: scale(.82); }
}
@media (prefers-reduced-motion: reduce) {
  :where(.ekdp-relay-host) .rl-pulse { animation: none; }
  :where(.ekdp-relay-host) .rl-adv-chevron { transition: none; }
}
`;

export async function activate(ctx) {
  let disposed = false;
  let mainHandle = null;
  let panelHandle = null;
  let elapsedTimer = null;

  const surfaceDraws = new Set();
  const surfaceHosts = new Set();
  const storageQueues = new Map();

  const state = {
    loading: true,
    activeTab: "builder",
    notice: "",
    error: "",
    models: [],
    sessions: [],
    activeSessionId: ctx.sessions?.activeId?.() || ctx.activeSessionId?.() || "",
    templates: BUILTIN_TEMPLATES.map(t => normalizeTemplate(deepClone(t))),
    selectedTemplateId: BUILTIN_TEMPLATES[0].id,
    editingTemplate: normalizeTemplate(deepClone(BUILTIN_TEMPLATES[0])),
    selectedStageIndex: 0,
    templateDirty: false,
    draftGoal: "",
    draftCwd: "",
    draftBaseSessionId: "",
    historyIndex: [],
    runCache: new Map(),
    activeRun: null,
    activeController: null,
    activeRunToken: 0,
    resumingRunId: "",
    stopRequested: false,
    viewingRunId: "",
    gateNoteDraft: "",
    rightQuickTemplateId: BUILTIN_TEMPLATES[0].id,
    rightQuickGoal: "",
    guideDismissed: false,
    advancedOpen: false,
    goalHighlight: false,
  };

  function enqueueStorage(key, task) {
    const prev = storageQueues.get(key) || Promise.resolve();
    const next = prev.catch(() => {}).then(async () => {
      if (disposed || !ctx.storage) return;
      await task();
    });
    storageQueues.set(key, next);
    void next.catch(err => {
      ctx.log?.("warn", `写入存储 ${key} 失败：${errorText(err)}`);
    });
    return next;
  }

  function notify(scope = "all") {
    if (disposed) return;
    syncElapsedTimer();
    for (const listener of [...surfaceDraws]) {
      try {
        listener(scope);
      } catch (err) {
        ctx.log?.("warn", `渲染工作流接力视图失败：${errorText(err)}`);
      }
    }
  }

  function updateElapsedNodes() {
    if (disposed) return;
    const now = Date.now();
    for (const host of [...surfaceHosts]) {
      if (!host.isConnected || host.closest("[hidden]")) continue;
      for (const node of host.querySelectorAll("[data-rl-elapsed-start]")) {
        const started = Number(node.getAttribute("data-rl-elapsed-start") || "0");
        if (started > 0) {
          node.textContent = formatDuration(Math.max(0, now - started));
        }
      }
    }
  }

  function syncElapsedTimer() {
    const running = Boolean(
      !disposed
      && state.activeController
      && state.activeRun
      && state.activeRun.status === "running",
    );
    if (running && !elapsedTimer) {
      elapsedTimer = setInterval(updateElapsedNodes, 1000);
    } else if (!running && elapsedTimer) {
      clearInterval(elapsedTimer);
      elapsedTimer = null;
    }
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

  function persistTemplates() {
    const toSave = state.templates
      .slice(0, BUILTIN_TEMPLATES.length + MAX_CUSTOM_TEMPLATES)
      .map(tpl => normalizeTemplate(tpl));
    return enqueueStorage(STORAGE_TEMPLATES_KEY, () => ctx.storage.set(STORAGE_TEMPLATES_KEY, toSave));
  }

  function persistDraft() {
    const payload = {
      selectedTemplateId: state.selectedTemplateId,
      draftGoal: truncateText(state.draftGoal, 1000),
      draftCwd: truncateText(state.draftCwd, 300),
      draftBaseSessionId: state.draftBaseSessionId || "",
      rightQuickTemplateId: state.rightQuickTemplateId || state.selectedTemplateId,
    };
    return enqueueStorage(STORAGE_DRAFT_KEY, () => ctx.storage.set(STORAGE_DRAFT_KEY, payload));
  }

  function persistRun(run) {
    if (!run || !run.id) return Promise.resolve();
    const detail = compactRunForDetail(run);
    state.runCache.set(run.id, detail);
    const summary = compactRunForIndex(detail);
    const nextIndex = [summary, ...state.historyIndex.filter(item => item.id !== run.id)];
    const dropped = nextIndex.slice(MAX_HISTORY_RUNS);
    state.historyIndex = nextIndex.slice(0, MAX_HISTORY_RUNS);

    const p1 = enqueueStorage(`${STORAGE_RUN_PREFIX}${run.id}`, () =>
      ctx.storage.set(`${STORAGE_RUN_PREFIX}${run.id}`, detail),
    );
    const p2 = enqueueStorage(STORAGE_HISTORY_INDEX_KEY, () =>
      ctx.storage.set(STORAGE_HISTORY_INDEX_KEY, state.historyIndex),
    );
    for (const stale of dropped) {
      state.runCache.delete(stale.id);
      void enqueueStorage(`${STORAGE_RUN_PREFIX}${stale.id}`, () =>
        ctx.storage.delete(`${STORAGE_RUN_PREFIX}${stale.id}`),
      );
    }
    return Promise.all([p1, p2]);
  }

  async function loadRunDetail(runId) {
    if (!runId) return null;
    if (state.activeRun && state.activeRun.id === runId) return state.activeRun;
    if (state.runCache.has(runId)) return state.runCache.get(runId);
    if (!ctx.storage) return null;
    try {
      const stored = await ctx.storage.get(`${STORAGE_RUN_PREFIX}${runId}`);
      if (stored && typeof stored === "object" && stored.id) {
        state.runCache.set(runId, stored);
        return stored;
      }
    } catch (err) {
      ctx.log?.("warn", `读取历史接力 ${runId} 失败：${errorText(err)}`);
    }
    return null;
  }

  async function deleteHistoryRun(runId) {
    if (!runId) return;
    if (state.activeRun?.id === runId && (state.activeRun.status === "running" || state.activeRun.status === "waiting_gate")) {
      state.error = "请先停止正在执行的接力链，再删除该记录。";
      notify("all");
      return;
    }
    state.historyIndex = state.historyIndex.filter(item => item.id !== runId);
    state.runCache.delete(runId);
    if (state.viewingRunId === runId) {
      state.viewingRunId = state.activeRun?.id || state.historyIndex[0]?.id || "";
    }
    await Promise.all([
      enqueueStorage(STORAGE_HISTORY_INDEX_KEY, () => ctx.storage.set(STORAGE_HISTORY_INDEX_KEY, state.historyIndex)),
      enqueueStorage(`${STORAGE_RUN_PREFIX}${runId}`, () => ctx.storage.delete(`${STORAGE_RUN_PREFIX}${runId}`)),
    ]);
    notify("all");
  }

  async function refreshEnvironment() {
    if (disposed) return;
    try {
      const [modelsRes, sessionsRes] = await Promise.all([
        typeof ctx.models?.list === "function"
          ? ctx.models.list().catch(() => [])
          : ctx.core.request("models.list", {}).then(r => (Array.isArray(r?.items) ? r.items : [])).catch(() => []),
        ctx.core.request("sessions.list", {}).then(r => (Array.isArray(r?.items) ? r.items : [])).catch(() => []),
      ]);
      if (disposed) return;
      state.models = Array.isArray(modelsRes) ? modelsRes : [];
      state.sessions = Array.isArray(sessionsRes) ? sessionsRes : [];
      const currentActive = ctx.sessions?.activeId?.() || ctx.activeSessionId?.() || state.activeSessionId || "";
      if (currentActive) state.activeSessionId = currentActive;
      if (!state.draftCwd) {
        const autoCwd = resolveSessionCwd(state.draftBaseSessionId || state.activeSessionId);
        if (autoCwd) state.draftCwd = autoCwd;
      }
    } catch (err) {
      if (!disposed) state.error = `读取模型或会话列表失败：${errorText(err)}`;
    }
    notify("env");
  }

  function setGuideDismissed(dismissed) {
    state.guideDismissed = Boolean(dismissed);
    void enqueueStorage(STORAGE_GUIDE_KEY, () => ctx.storage.set(STORAGE_GUIDE_KEY, state.guideDismissed));
    notify("all");
  }

  async function hydrateFromStorage() {
    try {
      const [savedTemplates, savedDraft, savedIndex, savedGuideDismissed] = await Promise.all([
        ctx.storage?.get(STORAGE_TEMPLATES_KEY).catch(() => null),
        ctx.storage?.get(STORAGE_DRAFT_KEY).catch(() => null),
        ctx.storage?.get(STORAGE_HISTORY_INDEX_KEY).catch(() => null),
        ctx.storage?.get(STORAGE_GUIDE_KEY).catch(() => null),
      ]);
      if (disposed) return;
      state.templates = mergeLoadedTemplates(savedTemplates);
      if (typeof savedGuideDismissed === "boolean") {
        state.guideDismissed = savedGuideDismissed;
      } else if (Array.isArray(savedIndex) && savedIndex.length > 0) {
        state.guideDismissed = true;
      }
      if (savedDraft && typeof savedDraft === "object") {
        state.draftGoal = typeof savedDraft.draftGoal === "string" ? savedDraft.draftGoal : "";
        state.draftCwd = typeof savedDraft.draftCwd === "string" ? savedDraft.draftCwd : "";
        state.draftBaseSessionId = typeof savedDraft.draftBaseSessionId === "string" ? savedDraft.draftBaseSessionId : "";
        if (typeof savedDraft.selectedTemplateId === "string" && state.templates.some(t => t.id === savedDraft.selectedTemplateId)) {
          state.selectedTemplateId = savedDraft.selectedTemplateId;
        }
        if (typeof savedDraft.rightQuickTemplateId === "string" && state.templates.some(t => t.id === savedDraft.rightQuickTemplateId)) {
          state.rightQuickTemplateId = savedDraft.rightQuickTemplateId;
        }
      }
      selectTemplate(state.selectedTemplateId);

      if (Array.isArray(savedIndex)) {
        state.historyIndex = savedIndex.slice(0, MAX_HISTORY_RUNS);
        const latest = state.historyIndex[0];
        if (latest) {
          const detail = await loadRunDetail(latest.id);
          if (!disposed && detail) {
            if (detail.status === "running") {
              detail.status = "interrupted";
              for (const st of detail.stages || []) {
                if (st.status === "running" || st.status === "awaiting_interaction") {
                  st.status = "interrupted";
                  st.errorMessage = st.errorMessage || "插件重载或客户端重启，阶段执行已中断";
                }
              }
              detail.logs = Array.isArray(detail.logs) ? detail.logs : [];
              detail.logs.push({
                at: new Date().toISOString(),
                level: "warn",
                stageIndex: detail.currentStageIndex ?? 0,
                text: "检测到上次运行在退出前未结束，已标记为中断，可查看已关联会话或重新启动。",
              });
              void persistRun(detail);
            }
            state.viewingRunId = detail.id;
          }
        }
      }
    } catch (err) {
      ctx.log?.("warn", `加载接力持久化状态失败：${errorText(err)}`);
    } finally {
      if (!disposed) {
        state.loading = false;
        notify("all");
      }
    }
  }

  function appendRunLog(run, level, text, stageIndex = -1) {
    if (!run) return;
    if (!Array.isArray(run.logs)) run.logs = [];
    run.logs.push({
      at: new Date().toISOString(),
      level,
      stageIndex,
      text: String(text || ""),
    });
    if (run.logs.length > 120) {
      run.logs = run.logs.slice(-120);
    }
  }

  function createRunController() {
    let aborted = false;
    let skipStageRequested = false;
    let pauseRequested = false;
    const cancelResolvers = new Set();
    const watchedSessions = new Set();
    const eventSubs = new Set();
    let gateResolver = null;

    function fireCancelWaiters(reason) {
      for (const resolve of [...cancelResolvers]) {
        cancelResolvers.delete(resolve);
        try {
          resolve(reason);
        } catch {}
      }
    }

    function createWaitRace() {
      let resolver = null;
      const promise = new Promise(resolve => {
        resolver = resolve;
        if (aborted) {
          resolve("abort");
        } else if (skipStageRequested) {
          resolve("skip");
        } else {
          cancelResolvers.add(resolve);
        }
      });
      return {
        promise,
        cleanup() {
          if (resolver) cancelResolvers.delete(resolver);
        },
      };
    }

    async function sleepCancelable(ms) {
      if (aborted) return "abort";
      if (skipStageRequested) return "skip";
      const race = createWaitRace();
      let timer = null;
      const timerPromise = new Promise(resolve => {
        timer = setTimeout(() => resolve("timeout"), ms);
      });
      try {
        return await Promise.race([timerPromise, race.promise]);
      } finally {
        if (timer) clearTimeout(timer);
        race.cleanup();
      }
    }

    async function watchSession(sessionId) {
      if (!sessionId || aborted || disposed) return;
      if (watchedSessions.has(sessionId)) return;
      if (typeof ctx.sessions?.watch === "function") {
        try {
          await ctx.sessions.watch(sessionId);
          if (aborted || disposed) {
            void ctx.sessions.unwatch?.(sessionId).catch(() => {});
            return;
          }
          watchedSessions.add(sessionId);
        } catch (err) {
          ctx.log?.("warn", `watch 会话 ${sessionId} 失败：${errorText(err)}`);
        }
      }
    }

    async function unwatchSession(sessionId) {
      if (!sessionId || !watchedSessions.has(sessionId)) return;
      watchedSessions.delete(sessionId);
      try {
        await ctx.sessions?.unwatch?.(sessionId);
      } catch {}
    }

    function trackSubscription(sub) {
      if (!sub) return;
      eventSubs.add(sub);
    }

    function releaseSubscription(sub) {
      if (!sub) return;
      eventSubs.delete(sub);
      try {
        sub.dispose?.();
      } catch {}
    }

    function waitForGateDecision() {
      return new Promise(resolve => {
        if (aborted) {
          resolve({ action: "stop" });
          return;
        }
        gateResolver = decision => {
          gateResolver = null;
          resolve(decision);
        };
      });
    }

    function resolveGate(decision) {
      if (gateResolver) {
        gateResolver(decision);
        return true;
      }
      return false;
    }

    async function cleanupAll() {
      for (const sub of [...eventSubs]) {
        eventSubs.delete(sub);
        try {
          sub.dispose?.();
        } catch {}
      }
      const sessions = [...watchedSessions];
      watchedSessions.clear();
      await Promise.all(sessions.map(sid => Promise.resolve(ctx.sessions?.unwatch?.(sid)).catch(() => {})));
    }

    return {
      get aborted() {
        return aborted;
      },
      get skipStageRequested() {
        return skipStageRequested;
      },
      get pauseRequested() {
        return pauseRequested;
      },
      setPause(flag) {
        pauseRequested = Boolean(flag);
      },
      clearSkipFlag() {
        skipStageRequested = false;
      },
      requestSkipStage() {
        skipStageRequested = true;
        fireCancelWaiters("skip");
        resolveGate({ action: "skip" });
      },
      abort(reason = "abort") {
        if (aborted) return;
        aborted = true;
        fireCancelWaiters(reason);
        resolveGate({ action: "stop" });
      },
      createWaitRace,
      sleepCancelable,
      watchSession,
      unwatchSession,
      trackSubscription,
      releaseSubscription,
      waitForGateDecision,
      resolveGate,
      cleanupAll,
    };
  }

  async function fetchSessionView(sessionId) {
    if (!sessionId) return null;
    try {
      return await ctx.core.request("sessions.view", { id: sessionId });
    } catch {
      return null;
    }
  }

  async function fetchSessionPrompts(sessionId) {
    if (!sessionId) return null;
    try {
      if (typeof ctx.sessions?.prompts === "function") {
        return await ctx.sessions.prompts({ id: sessionId });
      }
      return await ctx.core.request("sessions.prompts", { id: sessionId });
    } catch {
      return null;
    }
  }

  function isCancellationActive(controller) {
    return Boolean(disposed
      || (state.activeRunToken !== runTokenFor(controller))
      || state.stopRequested
      || (controller && controller.aborted));
  }

  function runTokenFor(controller) {
    if (!controller || controller.runToken === undefined) return state.activeRunToken;
    return controller.runToken;
  }

  function assertNotCancelled(controller, actionLabel) {
    if (isCancellationActive(controller)) {
      throw new CancellationError(`接力已终止，已取消${actionLabel || "本次操作"}`);
    }
  }

  function dispatchUncertain(message) {
    return {
      deliveryUncertain: true,
      hasError: false,
      errorMessage: message,
      outputText: "",
      summary: `投递状态未确认：${message}`,
      latestTurnId: "",
      hasNewActivity: false,
    };
  }

  function viewIsUsable(view) {
    return Boolean(view && typeof view === "object"
      && (Array.isArray(view.turns) || Array.isArray(view.messages) || (view.session && typeof view.session === "object")));
  }

  function promptsReadUsable(promptsResult) {
    return Boolean(promptsResult && typeof promptsResult === "object"
      && (promptsResult.active !== undefined || Array.isArray(promptsResult.queued) || Array.isArray(promptsResult.items)));
  }

  function promptActiveCount(promptsResult) {
    if (!promptsResult || typeof promptsResult !== "object") return null;
    const items = Array.isArray(promptsResult.items) ? promptsResult.items : [];
    const queued = Array.isArray(promptsResult.queued) ? promptsResult.queued : [];
    const active = promptsResult.active && typeof promptsResult.active === "object" && Object.keys(promptsResult.active).length > 0
      ? 1
      : 0;
    return active + items.length + queued.length;
  }

  async function dispatchStage(run, stageIndex, promptText, prevSessionId, controller) {
    const stage = run.stages[stageIndex];
    const boundedText = truncateUtf8Bytes(promptText.trim(), MAX_PROMPT_BYTES);
    if (!boundedText) {
      throw new Error("渲染后的阶段提示词为空，无法投递");
    }
    const title = truncateText(`[接力 ${stageIndex + 1}/${run.stages.length}] ${stage.name}`, 100);
    const cwd = String(run.cwd || "").trim();
    const dispatchToken = `${run.id}:${stageIndex + 1}:${Date.now().toString(36)}:${uid("dt")}`;
    const dispatchSignature = promptSignatureOf(boundedText);
    const dispatchPrefixSignature = promptPrefixSignatureOf(boundedText);
    // Pre-dispatch history snapshot: persisted with the dispatch record so a
    // resumed run can tell old same-text turns apart from the turn this stage
    // actually produced (High 2). Filled by the current_session path before
    // persistDispatching runs; empty for fresh-session dispatches.
    let baselineTurnIdsForStage = [];
    let baselineMessageCountForStage = 0;
    const persistDispatching = async (knownSessionId = "") => {
      stage.status = "dispatching";
      if (knownSessionId) {
        stage.sessionId = knownSessionId;
      }
      stage.dispatchToken = dispatchToken;
      stage.promptSignature = dispatchSignature;
      stage.promptPrefixSignature = dispatchPrefixSignature;
      stage.baselineTurnIds = baselineTurnIdsForStage;
      stage.baselineMessageCount = baselineMessageCountForStage;
      stage.dispatchedAtMs = Date.now();
      // The send has not returned yet: from this moment until an authoritative
      // receipt lands (recordDispatchReceipt), the delivery is UNCONFIRMED. If
      // the host crashes here (send received but response lost), a resume must
      // never auto-resend a possibly-delivered prompt — the inspection falls
      // back to the delivery_unverified manual gate instead.
      stage.deliveryUncertain = true;
      stage.dispatchAccepted = false;
      appendRunLog(run, "info", `已登记投递令牌 ${dispatchToken.slice(-12)}，准备发送阶段提示词`, stageIndex);
      await persistRun(run);
    };
    const recordDispatchReceipt = async (result, knownSessionId = "") => {
      const resolvedSessionId = String(knownSessionId || result?.sessionId || result?.session_id || "").trim();
      if (resolvedSessionId) {
        stage.sessionId = resolvedSessionId;
      }
      const turnId = String(result?.turnId || result?.turn_id || "").trim();
      const promptId = String(result?.promptId || result?.prompt_id || "").trim();
      const userMessageId = String(
        result?.userMessageId
        || result?.user_message_id
        || result?.messageId
        || result?.message_id
        || "",
      ).trim();
      const genericId = String(result?.id || "").trim();
      if (turnId) {
        stage.trackedTurnId = turnId;
      }
      if (promptId) {
        stage.receiptPromptId = promptId;
      }
      if (userMessageId) {
        stage.receiptMessageId = userMessageId;
      }
      const receiptSummary = turnId || promptId || userMessageId || (genericId && genericId !== resolvedSessionId ? genericId : "");
      if (receiptSummary) {
        stage.receiptId = receiptSummary;
      }
      stage.dispatchAccepted = true;
      stage.deliveryUncertain = false;
      await persistRun(run);
    };
    const markSent = async (result, knownSessionId = "") => {
      await recordDispatchReceipt(result, knownSessionId);
    };

    if (stage.target === "new_session") {
      if (typeof ctx.handoff?.commit === "function") {
        assertNotCancelled(controller, "新建对话交接");
        const payload = {
          text: boundedText,
          mode: stage.handoffMode || "normal",
          title,
        };
        if (cwd) payload.cwd = cwd;
        if (stage.model) payload.model = stage.model;
        appendRunLog(run, "info", `新建独立对话并交接（模式：${payload.mode}${payload.model ? `，模型：${payload.model}` : ""}）`, stageIndex);
        await persistDispatching();
        assertNotCancelled(controller, "新建对话交接");
        let result;
        try {
          result = await ctx.handoff.commit(payload);
        } catch (err) {
          if (isCancellationActive(controller)) throw new CancellationError("接力已终止");
          stage.deliveryUncertain = true;
          await persistRun(run);
          throw err;
        }
        if (isCancellationActive(controller)) {
          stage.deliveryUncertain = true;
          await persistRun(run);
          throw new CancellationError("接力已终止");
        }
        const sessionId = String(result?.sessionId || result?.id || "").trim();
        if (!sessionId) throw new Error("新建对话交接未返回新会话 ID");
        await markSent(result, sessionId);
        return {
          sessionId,
          baseline: newBaselineSnapshot(boundedText, dispatchSignature, {
            prefixSignature: dispatchPrefixSignature,
            trackedTurnId: stage.trackedTurnId,
            receiptPromptId: stage.receiptPromptId,
            receiptMessageId: stage.receiptMessageId,
          }),
          created: Boolean(result?.created !== false),
        };
      }

      appendRunLog(run, "info", "通过 sessions.create + sessions.send 新建独立会话投递", stageIndex);
      assertNotCancelled(controller, "sessions.create 创建会话");
      const createInput = { title };
      if (cwd) createInput.cwd = cwd;
      await persistDispatching();
      assertNotCancelled(controller, "sessions.create 创建会话");
      let created;
      try {
        created = await ctx.core.request("sessions.create", createInput);
      } catch (err) {
        if (isCancellationActive(controller)) throw new CancellationError("接力已终止");
        stage.deliveryUncertain = true;
        await persistRun(run);
        throw err;
      }
      if (isCancellationActive(controller)) {
        stage.deliveryUncertain = true;
        await persistRun(run);
        throw new CancellationError("接力已终止");
      }
      const sessionId = String(created?.id || created?.sessionId || "").trim();
      if (!sessionId) throw new Error("sessions.create 未返回会话 ID");
      stage.sessionId = sessionId;
      await persistRun(run);
      assertNotCancelled(controller, "sessions.send 投递提示词");
      const sendInput = { id: sessionId, text: boundedText, mode: stage.handoffMode || "normal" };
      if (stage.model) sendInput.model = stage.model;
      let sendResult;
      try {
        sendResult = await ctx.core.request("sessions.send", sendInput);
      } catch (err) {
        if (isCancellationActive(controller)) throw new CancellationError("接力已终止");
        stage.deliveryUncertain = true;
        await persistRun(run);
        throw err;
      }
      if (isCancellationActive(controller)) {
        stage.deliveryUncertain = true;
        await persistRun(run);
        throw new CancellationError("接力已终止");
      }
      assertNotCancelled(controller, "投递结果确认");
      await markSent(sendResult, sessionId);
      return {
        sessionId,
        baseline: newBaselineSnapshot(boundedText, dispatchSignature, {
          prefixSignature: dispatchPrefixSignature,
          trackedTurnId: stage.trackedTurnId,
          receiptPromptId: stage.receiptPromptId,
          receiptMessageId: stage.receiptMessageId,
        }),
        created: true,
      };
    }

    let targetSessionId = String(prevSessionId || run.baseSessionId || state.activeSessionId || "").trim();
    let baseline;
    if (!targetSessionId) {
      appendRunLog(run, "info", "当前无可用活动会话，已自动调用 sessions.create 创建新会话继续", stageIndex);
      assertNotCancelled(controller, "sessions.create 创建会话");
      const createInput = { title };
      if (cwd) createInput.cwd = cwd;
      await persistDispatching();
      assertNotCancelled(controller, "sessions.create 创建会话");
      let created;
      try {
        created = await ctx.core.request("sessions.create", createInput);
      } catch (err) {
        if (isCancellationActive(controller)) throw new CancellationError("接力已终止");
        stage.deliveryUncertain = true;
        await persistRun(run);
        throw err;
      }
      if (isCancellationActive(controller)) {
        stage.deliveryUncertain = true;
        await persistRun(run);
        throw new CancellationError("接力已终止");
      }
      targetSessionId = String(created?.id || created?.sessionId || "").trim();
      if (!targetSessionId) throw new Error("自动创建会话失败，未返回会话 ID");
      stage.sessionId = targetSessionId;
      await persistRun(run);
      assertNotCancelled(controller, "sessions.send 投递提示词");
      const sendInput = { id: targetSessionId, text: boundedText, mode: stage.handoffMode || "normal" };
      if (stage.model) sendInput.model = stage.model;
      let sendResult;
      try {
        sendResult = await ctx.core.request("sessions.send", sendInput);
      } catch (err) {
        if (isCancellationActive(controller)) throw new CancellationError("接力已终止");
        stage.deliveryUncertain = true;
        await persistRun(run);
        throw err;
      }
      if (isCancellationActive(controller)) {
        stage.deliveryUncertain = true;
        await persistRun(run);
        throw new CancellationError("接力已终止");
      }
      assertNotCancelled(controller, "投递结果确认");
      await markSent(sendResult, targetSessionId);
      return {
        sessionId: targetSessionId,
        baseline: newBaselineSnapshot(boundedText, dispatchSignature, {
          prefixSignature: dispatchPrefixSignature,
          trackedTurnId: stage.trackedTurnId,
          receiptPromptId: stage.receiptPromptId,
          receiptMessageId: stage.receiptMessageId,
        }),
        created: true,
      };
    }

    assertNotCancelled(controller, "投递前基线采集");
    const beforeView = await fetchSessionView(targetSessionId);
    if (isCancellationActive(controller)) {
      throw new CancellationError("接力已终止");
    }
    const promptsBefore = await fetchSessionPrompts(targetSessionId);
    if (isCancellationActive(controller)) {
      throw new CancellationError("接力已终止");
    }
    if (!viewIsUsable(beforeView)) {
      appendRunLog(run, "error", `无法读取会话 ${targetSessionId} 的当前状态（sessions.view 无有效返回），为避免本轮输出无法归因、误用其他回合结果，已中止本阶段投递。`, stageIndex);
      stage.deliveryUncertain = true;
      await persistRun(run);
      throw new Error(`投递前基线采集失败：无法读取会话 ${targetSessionId} 的当前状态，已中止本阶段（未发送提示词）`);
    }
    baseline = extractBaseline(beforeView);
    baseline = mergeBaselineSnapshot(baseline, promptsBefore);
    baseline.dispatchedAtMs = Date.now();
    baseline.promptText = boundedText;
    baseline.promptSignature = dispatchSignature;
    baseline.promptPrefixSignature = dispatchPrefixSignature;
    baselineTurnIdsForStage = [...baseline.turnIds];
    baselineMessageCountForStage = baseline.messageCount;
    const sendInput = {
      id: targetSessionId,
      text: boundedText,
      mode: "inherit",
    };
    if (stage.model) sendInput.model = stage.model;
    appendRunLog(run, "info", `向现有会话 ${targetSessionId} 投递任务（sessions.send${stage.model ? `，模型：${stage.model}` : ""}）`, stageIndex);
    assertNotCancelled(controller, "sessions.send 投递提示词");
    await persistDispatching(targetSessionId);
    assertNotCancelled(controller, "sessions.send 投递提示词");
    let sendResult;
    try {
      sendResult = await ctx.core.request("sessions.send", sendInput);
    } catch (err) {
      if (isCancellationActive(controller)) throw new CancellationError("接力已终止");
      stage.deliveryUncertain = true;
      await persistRun(run);
      throw err;
    }
    if (isCancellationActive(controller)) {
      stage.deliveryUncertain = true;
      await persistRun(run);
      throw new CancellationError("接力已终止");
    }
    assertNotCancelled(controller, "投递结果确认");
    await markSent(sendResult, targetSessionId);
    if (stage.trackedTurnId) baseline.trackedTurnId = String(stage.trackedTurnId);
    if (stage.receiptPromptId) baseline.receiptPromptId = String(stage.receiptPromptId);
    if (stage.receiptMessageId) baseline.receiptMessageId = String(stage.receiptMessageId);
    return { sessionId: targetSessionId, baseline, created: false };
  }

  async function waitForStageCompletion(run, stageIndex, sessionId, baseline, controller) {
    const stage = run.stages[stageIndex];
    const startedMs = Date.now();
    const signals = {
      error: null,
      lastAssistantText: "",
      latestTurnId: "",
      latestView: null,
    };

    const sub = safeSubscribe(ctx, `session:${sessionId}`, payload => {
      if (disposed || controller.aborted || controller.skipStageRequested) return;
      if (!payload || typeof payload !== "object") return;
      const type = String(payload.type || "");
      if (type === "turns.failed") {
        signals.error = payload.msg || payload.message || "会话回合加载失败";
        return;
      }
      const mergedView = (payload.session || Array.isArray(payload.turns) || Array.isArray(payload.messages))
        ? payload
        : null;
      if (!mergedView) return;
      signals.latestView = mergedView;
      const outcome = extractStageOutcome(mergedView, baseline, signals);
      if (outcome.outputText) {
        signals.lastAssistantText = outcome.outputText;
        signals.latestTurnId = outcome.latestTurnId;
        stage.outputSummary = truncateText(outcome.outputText, 600);
      }
      if (mergedView.session?.busy || mergedView.session?.main_turn_active || mergedView.session?.mainTurnActive) {
        if (stage.status === "dispatching" || stage.status === "pending") {
          stage.status = "running";
          notify("runner");
        }
      }
      if (hasPendingInteractions(null, mergedView)) {
        if (stage.status !== "awaiting_interaction") {
          stage.status = "awaiting_interaction";
          appendRunLog(run, "warn", `会话 ${sessionId} 正在等待审批或提问回答，请打开会话处理。`, stageIndex);
          notify("runner");
        }
      } else if (stage.status === "awaiting_interaction") {
        stage.status = "running";
        notify("runner");
      }
      notify("runner");
    });
    controller.trackSubscription(sub);
    await controller.watchSession(sessionId);

    let consecutiveErrors = 0;
    let waitUnsupported = false;
    let idleConfirmations = 0;
    let lastReadFailureLogged = "";

    try {
      while (!disposed && !controller.aborted && !controller.skipStageRequested) {
        if (Date.now() - startedMs > MAX_STAGE_DURATION_MS) {
          throw new Error(`阶段执行超过 ${Math.round(MAX_STAGE_DURATION_MS / 60000)} 分钟上限`);
        }

        let waitResult = null;
        if (!waitUnsupported) {
          const race = controller.createWaitRace();
          const waitPromise = (typeof ctx.sessions?.wait === "function"
            ? ctx.sessions.wait({ id: sessionId, timeoutMs: WAIT_CHUNK_MS })
            : ctx.core.request("sessions.wait", { id: sessionId, timeoutMs: WAIT_CHUNK_MS })
          ).then(
            value => ({ ok: true, value }),
            error => ({ ok: false, error }),
          );

          const settled = await Promise.race([
            waitPromise,
            race.promise.then(reason => ({ cancelled: true, reason })),
          ]);
          race.cleanup();

          if (settled?.cancelled || disposed || controller.aborted || controller.skipStageRequested) {
            break;
          }
          if (settled.ok) {
            consecutiveErrors = 0;
            waitResult = settled.value;
          } else {
            const msg = errorText(settled.error);
            if (/unsupported|not found|unknown action|404/i.test(msg)) {
              waitUnsupported = true;
              appendRunLog(run, "warn", "当前核心不支持 sessions.wait，已降级为事件与轮询追踪。", stageIndex);
            } else {
              consecutiveErrors += 1;
              appendRunLog(run, "warn", `sessions.wait 第 ${consecutiveErrors} 次异常：${msg}`, stageIndex);
              if (consecutiveErrors >= 5) {
                throw new Error(`等待会话响应连续失败：${msg}`);
              }
              const slept = await controller.sleepCancelable(Math.min(4000, consecutiveErrors * 1000));
              if (slept !== "timeout") break;
              continue;
            }
          }
        } else {
          const slept = await controller.sleepCancelable(1500);
          if (slept !== "timeout") break;
        }

        if (disposed || controller.aborted || controller.skipStageRequested) break;

        const [promptsState, polledView] = await Promise.all([
          fetchSessionPrompts(sessionId),
          fetchSessionView(sessionId),
        ]);
        if (disposed || controller.aborted || controller.skipStageRequested) break;

        const viewUsable = viewIsUsable(polledView);
        const promptsUsable = promptsReadUsable(promptsState);
        if (!viewUsable || !promptsUsable) {
          const detail = !viewUsable
            ? `会话视图读取失败，无法核实阶段结果（sessions.view 无有效返回）`
            : `提示词队列读取失败，无法核实阶段结果（sessions.prompts 无有效返回）`;
          if (lastReadFailureLogged !== detail) {
            appendRunLog(run, "warn", `${detail}，本阶段将停在门禁等待人工核实。`, stageIndex);
            lastReadFailureLogged = detail;
          }
          const slept = await controller.sleepCancelable(2000);
          if (slept !== "timeout") break;
          continue;
        }
        consecutiveErrors = 0;
        lastReadFailureLogged = "";

        const activeView = polledView
          || signals.latestView
          || (waitResult?.session ? { session: waitResult.session, messages: [], turns: [] } : null);
        if (activeView) {
          signals.latestView = activeView;
          const liveOutcome = extractStageOutcome(activeView, baseline, signals);
          if (liveOutcome.outputText) {
            signals.lastAssistantText = liveOutcome.outputText;
            signals.latestTurnId = liveOutcome.latestTurnId;
            stage.outputSummary = truncateText(liveOutcome.outputText, 600);
          }
        }

        if (hasPendingInteractions(waitResult, activeView)) {
          if (stage.status !== "awaiting_interaction") {
            stage.status = "awaiting_interaction";
            appendRunLog(run, "warn", `会话 ${sessionId} 出现待审批/交互请求，接力暂停等待完成。`, stageIndex);
            notify("runner");
          }
          const slept = await controller.sleepCancelable(1500);
          if (slept !== "timeout") break;
          continue;
        }
        if (stage.status === "awaiting_interaction") {
          stage.status = "running";
          notify("runner");
        }

        const busy = isSessionBusy(activeView, promptsState);
        if (busy) {
          idleConfirmations = 0;
          notify("runner");
          continue;
        }

        const snapshotOutcome = extractStageOutcome(activeView, baseline, signals);
        if (snapshotOutcome.hasNewActivity && snapshotOutcome.verifiedNewTurn) {
          const targetTurn = activeView?.turns?.find(t => String(t?.turn_id || t?.turnId || "") === snapshotOutcome.latestTurnId);
          if (turnFailedState(targetTurn)) {
            return snapshotOutcome;
          }
          if (snapshotOutcome.hasError) {
            if (!turnExplicitlySucceeded(targetTurn) && idleConfirmations < 2 && Date.now() - startedMs < 8000) {
              idleConfirmations += 1;
              const slept = await controller.sleepCancelable(600);
              if (slept !== "timeout") break;
              continue;
            }
            return snapshotOutcome;
          }
          if (snapshotOutcome.outputText && turnExplicitlySucceeded(targetTurn) && turnEndedNormally(targetTurn)) {
            return snapshotOutcome;
          }
          if (turnExplicitlySucceeded(targetTurn) && turnEndedNormally(targetTurn) && idleConfirmations >= 1) {
            return snapshotOutcome;
          }
          idleConfirmations += 1;
          const slept = await controller.sleepCancelable(600);
          if (slept !== "timeout") break;
          continue;
        }

        idleConfirmations += 1;
        if (Date.now() - startedMs >= 8000 && idleConfirmations >= 2) {
          appendRunLog(run, "warn", "会话空闲但未检测到本阶段的新回合，无法确认投递结果，已停在门禁等待人工核实。", stageIndex);
          return { ...snapshotOutcome, deliveryUncertain: true, verifiedNewTurn: false };
        }
        const slept = await controller.sleepCancelable(1500);
        if (slept !== "timeout") break;
      }
    } finally {
      controller.releaseSubscription(sub);
      await controller.unwatchSession(sessionId);
    }

    if (controller.skipStageRequested) {
      const finalView = (await fetchSessionView(sessionId)) || signals.latestView;
      return extractStageOutcome(finalView, baseline, signals);
    }
    if (controller.aborted || disposed) {
      const finalView = (await fetchSessionView(sessionId)) || signals.latestView;
      return extractStageOutcome(finalView, baseline, signals);
    }
    return { ...dispatchUncertain("等待循环异常退出，未能核实阶段结果"), verifiedNewTurn: false };
  }

  function renderPrevPrompt(run, prevIndex, prevOutput, prevSessionId) {
    return renderTemplatePrompt(run.stages[prevIndex].prompt, {
      goal: run.goal,
      prev_output: prevOutput,
      prev_session: prevSessionId,
      cwd: run.cwd,
    });
  }

  function prepareStageStart(run, stage, stageIndex, promptText, options = {}) {
    run.currentStageIndex = stageIndex;
    run.status = "running";
    run.gateReason = "";
    run.gateMessage = "";
    stage.status = "running";
    stage.startedAt = new Date().toISOString();
    stage.endedAt = "";
    stage.durationMs = 0;
    stage.hasError = false;
    stage.errorMessage = "";
    stage.deliveryUncertain = false;
    if (!options.skipDispatch) {
      stage.dispatchToken = "";
      stage.promptSignature = "";
      stage.promptPrefixSignature = "";
      stage.dispatchedAtMs = 0;
      stage.baselineTurnIds = [];
      stage.baselineMessageCount = 0;
      stage.trackedTurnId = "";
      stage.receiptPromptId = "";
      stage.receiptMessageId = "";
      stage.receiptId = "";
      stage.dispatchAccepted = false;
    }
    stage.renderedPromptPreview = truncateText(promptText, 600);
    appendRunLog(run, "info", `开始执行阶段 ${stageIndex + 1}/${run.stages.length}「${stage.name}」`, stageIndex);
    notify("all");
    void persistRun(run);
  }

  function completeStageResult(run, stage, stageIndex, outcome, prevRefs) {
    stage.endedAt = new Date().toISOString();
    stage.durationMs = Math.max(0, Date.now() - (stage.startedAt ? new Date(stage.startedAt).getTime() : Date.now()));
    stage.hasError = Boolean(outcome?.hasError);
    stage.errorMessage = outcome?.errorMessage || "";
    stage.deliveryUncertain = Boolean(outcome?.deliveryUncertain);
    stage.runtimeOutput = outcome?.outputText || "";
    stage.outputSummary = outcome?.summary || "";
    stage.status = stage.deliveryUncertain ? "failed" : (stage.hasError ? "failed" : "completed");
    if (stage.sessionId && stage.status === "completed" && !prevRefs.prevSessionId) {
      prevRefs.prevSessionId = stage.sessionId;
    } else if (stage.sessionId) {
      prevRefs.prevSessionId = stage.sessionId;
    }
    if (stage.runtimeOutput) {
      prevRefs.prevOutput = stage.runtimeOutput;
    }
    appendRunLog(
      run,
      stage.hasError ? "error" : "ok",
      stage.hasError
        ? `阶段「${stage.name}」结束但检测到错误（${stage.errorMessage || "未知异常"}），耗时 ${formatDuration(stage.durationMs)}`
        : `阶段「${stage.name}」无错完成，耗时 ${formatDuration(stage.durationMs)}`,
      stageIndex,
    );
    notify("all");
    void persistRun(run);
  }

  async function enterGateWait(controller, run, stageIndex) {
    const stage = run.stages[stageIndex];
    const prevStage = stageIndex > 0 ? run.stages[stageIndex - 1] : null;
    if (!prevStage) {
      return { action: "proceed", note: "", nextStage: stage };
    }
    const decision = evaluateGateDecision(
      stage.gate,
      prevStage,
      controller.pauseRequested,
      Boolean(prevStage?.deliveryUncertain),
    );
    controller.setPause(false);
    if (decision.action === "proceed") {
      appendRunLog(run, "gate", decision.message, stageIndex);
      return { action: "proceed", note: "", nextStage: stage };
    }
    run.status = "waiting_gate";
    run.gateReason = decision.reason;
    run.gateMessage = decision.message;
    stage.status = "waiting_gate";
    state.gateNoteDraft = "";
    appendRunLog(run, "gate", decision.message, stageIndex);
    notify("all");
    void persistRun(run);

    const gateAction = await controller.waitForGateDecision();
    if (disposed || controller.aborted || gateAction?.action === "stop") {
      stage.status = "stopped";
      appendRunLog(run, "warn", "人工选择终止接力链。", stageIndex);
      controller.abort("stop");
      return { action: "stop", note: "", nextStage: stage };
    }
    if (gateAction?.action === "retry") {
      prevStage.status = "pending";
      stage.status = "pending";
      appendRunLog(run, "gate", `人工选择重试上一阶段「${prevStage.name}」。`, stageIndex - 1);
      return { action: "retry", note: "", nextStage: stage };
    }
    if (gateAction?.action === "skip") {
      stage.status = "skipped";
      appendRunLog(run, "gate", `人工跳过阶段「${stage.name}」。`, stageIndex);
      notify("all");
      void persistRun(run);
      return { action: "skip", note: "", nextStage: stage };
    }
    const extraNote = String(gateAction?.note || "").trim();
    appendRunLog(run, "gate", `门禁已放行，继续进入阶段「${stage.name}」。`, stageIndex);
    return { action: "approve", note: extraNote, nextStage: stage };
  }

  function summarizeTurnShape(turn) {
    if (!turn || typeof turn !== "object") return "";
    const badState = turnFailedState(turn);
    if (badState) return `结束状态 ${badState}`;
    const errText = newTurnErrorText(turn);
    if (errText) return `错误 ${errText}`;
    return "";
  }

  // Queue identity match: collect every entry matching an authoritative saved
  // identifier. Dispatch token wins outright; otherwise multiple DISTINCT
  // entries mean the identifiers cannot single out one delivery (ambiguous).
  function findQueueEntryByDispatchIdentity(promptsState, { token, receiptPromptId, receiptMessageId, trackedTurnId, legacyReceiptId }) {
    if (!promptsState || typeof promptsState !== "object") return { entry: null, ambiguous: false };
    const buckets = [
      promptsState.active,
      Array.isArray(promptsState.items) ? promptsState.items : [],
      Array.isArray(promptsState.queued) ? promptsState.queued : [],
    ];
    const matches = [];
    for (const bucket of buckets) {
      const entries = Array.isArray(bucket) ? bucket : (bucket && typeof bucket === "object" ? [bucket] : []);
      for (const entry of entries) {
        if (!entry || typeof entry !== "object") continue;
        let kind = "";
        if (token) {
          const entryToken = String(entry.dispatchToken || entry.dispatch_token || entry.token || "");
          if (entryToken && entryToken === token) kind = "token";
        }
        if (!kind && receiptPromptId) {
          const entryPromptId = String(entry.promptId || entry.prompt_id || "");
          if (entryPromptId && entryPromptId === receiptPromptId) kind = "promptId";
        }
        if (!kind && receiptMessageId) {
          const entryMsgId = String(entry.userMessageId || entry.user_message_id || entry.messageId || entry.message_id || "");
          if (entryMsgId && entryMsgId === receiptMessageId) kind = "messageId";
        }
        if (!kind && trackedTurnId) {
          const entryTurnId = String(entry.turnId || entry.turn_id || "");
          if (entryTurnId && entryTurnId === trackedTurnId) kind = "turnId";
        }
        if (!kind && legacyReceiptId) {
          const entryAny = [
            entry.turnId,
            entry.turn_id,
            entry.promptId,
            entry.prompt_id,
            entry.userMessageId,
            entry.user_message_id,
          ].map(v => String(v || "").trim()).filter(Boolean);
          if (entryAny.includes(legacyReceiptId)) kind = "legacy";
        }
        if (kind) matches.push({ entry, kind });
      }
    }
    if (matches.length === 0) return { entry: null, ambiguous: false };
    const tokenMatch = matches.find(m => m.kind === "token");
    if (tokenMatch) return { entry: tokenMatch.entry, ambiguous: false };
    if (new Set(matches.map(m => m.entry)).size > 1) return { entry: null, ambiguous: true };
    return { entry: matches[0].entry, ambiguous: false };
  }

  // A queue entry whose own identifiers contradict the saved dispatch receipts
  // must never be adopted as "our" delivery: it is a same-text prompt with a
  // different identity, and attaching it would overwrite the saved receipts.
  function findQueueEntryByExactSignature(promptsState, signature) {
    if (!signature || !promptsState || typeof promptsState !== "object") {
      return { entry: null, ambiguous: false };
    }
    const buckets = [
      promptsState.active,
      Array.isArray(promptsState.items) ? promptsState.items : [],
      Array.isArray(promptsState.queued) ? promptsState.queued : [],
    ];
    const hits = [];
    for (const bucket of buckets) {
      const entries = Array.isArray(bucket) ? bucket : (bucket && typeof bucket === "object" ? [bucket] : []);
      for (const entry of entries) {
        if (!entry || typeof entry !== "object") continue;
        const text = extractQueueEntryText(entry);
        const sig = String(entry.promptSignature || entry.prompt_signature || entry.signature || "");
        if ((text && promptSignatureOf(text.trim()) === signature) || (sig && sig === signature)) {
          hits.push(entry);
        }
      }
    }
    // Full-text matching must be unique: several identical prompts in the queue
    // cannot be attributed to this dispatch with confidence.
    if (hits.length === 1) return { entry: hits[0], ambiguous: false };
    return { entry: null, ambiguous: hits.length > 1 };
  }

  function findUniqueQueueEntryByTruncatedPrefix(promptsState, { prefixSignature, signature, promptText }) {
    if (!prefixSignature || !promptsState || typeof promptsState !== "object") {
      return { entry: null, ambiguous: false };
    }
    const buckets = [
      promptsState.active,
      Array.isArray(promptsState.items) ? promptsState.items : [],
      Array.isArray(promptsState.queued) ? promptsState.queued : [],
    ];
    const hits = [];
    for (const bucket of buckets) {
      const entries = Array.isArray(bucket) ? bucket : (bucket && typeof bucket === "object" ? [bucket] : []);
      for (const entry of entries) {
        if (!entry || typeof entry !== "object") continue;
        const text = extractQueueEntryText(entry);
        if (text && matchesTruncatedPrefix(text, { message: entry, prefixSignature, signature, promptText })) {
          hits.push(entry);
        }
      }
    }
    if (hits.length === 1) return { entry: hits[0], ambiguous: false };
    return { entry: null, ambiguous: hits.length > 1 };
  }

  // History matching for a resumed dispatch record: an old same-text user turn
  // that predates the delivery must never be attached to the stage (High 2).
  // Messages/turns are excluded when they belong to the captured baseline turn
  // set, sit below the captured message count, or are clearly pre-dispatch:
  // started well before the recorded dispatch time (2s tolerance) without
  // extending past it. A turn that ends after dispatchedAtMs is not "clearly"
  // pre-dispatch (host/local clock skew) and stays matchable by signature.
  function isPreDispatchHistory({ turnId, messageIndex, messageTurnId, startedMs, endedMs, dispatchedAtMs, baselineTurnIds, baselineMessageCount, messageCount }) {
    if (baselineTurnIds && baselineTurnIds.size > 0) {
      if (turnId && baselineTurnIds.has(String(turnId))) return true;
      if (messageTurnId && baselineTurnIds.has(String(messageTurnId))) return true;
    }
    if (typeof baselineMessageCount === "number" && baselineMessageCount > 0
      && messageIndex >= 0 && messageIndex < baselineMessageCount) {
      return true;
    }
    if (typeof startedMs === "number" && startedMs > 0
      && typeof dispatchedAtMs === "number" && dispatchedAtMs > 0
      && startedMs < dispatchedAtMs - 2000
      && (!(endedMs > 0) || endedMs < dispatchedAtMs)) {
      return true;
    }
    return false;
  }

  function queueEntryAttachMeta(entry) {
    if (!entry || typeof entry !== "object") return { turnId: "", messageId: "", promptId: "", token: "" };
    const meta = entry.meta && typeof entry.meta === "object" ? entry.meta : null;
    return {
      turnId: String(entry.turnId || entry.turn_id || "").trim(),
      messageId: String(entry.userMessageId || entry.user_message_id || entry.messageId || entry.message_id || "").trim(),
      promptId: String(entry.promptId || entry.prompt_id || "").trim(),
      token: String(
        entry.dispatchToken || entry.dispatch_token
        || entry.clientToken || entry.client_token
        || entry.token
        || (meta ? (meta.dispatchToken || meta.dispatch_token || "") : ""),
      ).trim(),
    };
  }

  async function inspectDeliveryBeforeResend(run, stageIndex, promptText, controller) {
    const stage = run.stages[stageIndex];
    const targetSessionId = String(stage.sessionId || "").trim();
    if (!targetSessionId || stage.status === "waiting_gate") {
      return { needsGate: false, message: "" };
    }
    const boundedPrompt = truncateUtf8Bytes(promptText.trim(), MAX_PROMPT_BYTES);
    const signature = stage.promptSignature || promptSignatureOf(boundedPrompt);
    const prefixSignature = stage.promptPrefixSignature || promptPrefixSignatureOf(boundedPrompt);
    const dispatchToken = String(stage.dispatchToken || "").trim();
    const trackedTurnId = String(stage.trackedTurnId || "").trim();
    const receiptPromptId = String(stage.receiptPromptId || "").trim();
    const receiptMessageId = String(stage.receiptMessageId || "").trim();
    const legacyReceiptId = String(stage.receiptId || "").trim();
    const hasDispatchReceipt = Boolean(
      stage.dispatchAccepted
      || trackedTurnId
      || receiptPromptId
      || receiptMessageId
      || legacyReceiptId,
    );
    const dispatchedAtMs = typeof stage.dispatchedAtMs === "number" ? stage.dispatchedAtMs : 0;
    const baselineTurnIds = new Set(Array.isArray(stage.baselineTurnIds) ? stage.baselineTurnIds.map(v => String(v)) : []);
    const baselineMessageCount = Number.isFinite(stage.baselineMessageCount) ? stage.baselineMessageCount : 0;

    // Query prompts queue BEFORE session view so a prompt transitioning out of
    // the queue into the view cannot slip through the gap between both reads.
    let promptsState = null;
    try {
      promptsState = await fetchSessionPrompts(targetSessionId);
    } catch (err) {
      appendRunLog(run, "warn", `核查投递状态失败（sessions.prompts）：${errorText(err)}`, stageIndex);
    }
    let view = null;
    try {
      view = await ctx.core.request("sessions.view", { id: targetSessionId });
    } catch (err) {
      appendRunLog(run, "warn", `核查投递状态失败（sessions.view）：${errorText(err)}`, stageIndex);
    }
    if (!viewIsUsable(view)) {
      return {
        needsGate: true,
        message: `检测到上次投递状态未明（会话 ${truncateText(targetSessionId, 18)} 的视图读取失败），请核对会话后再决定继续或重试。`,
      };
    }
    const active = promptActiveCount(promptsState);
    if (active === null) {
      appendRunLog(run, "warn", `提示词队列读取失败或返回异常（会话 ${truncateText(targetSessionId, 18)}），无法确认上次投递是否已被接收，按状态未明处理。`, stageIndex);
    }

    const identityMatch = findQueueEntryByDispatchIdentity(promptsState, {
      token: dispatchToken,
      receiptPromptId,
      receiptMessageId,
      trackedTurnId,
      legacyReceiptId: (!trackedTurnId && !receiptPromptId && !receiptMessageId) ? legacyReceiptId : "",
    });
    if (identityMatch.ambiguous) {
      appendRunLog(run, "warn", `核查发现会话 ${truncateText(targetSessionId, 18)} 的提示词队列中存在多条匹配投递标识的候选，无法唯一归因本次投递，转交人工核对。`, stageIndex);
      return {
        needsGate: true,
        message: `会话 ${truncateText(targetSessionId, 18)} 的提示词队列存在多条与投递标识匹配的候选项，无法唯一确认本次投递，请人工核对后再决定继续或重试。`,
      };
    }
    const savedQueueIdentity = {
      token: dispatchToken,
      turnId: trackedTurnId,
      promptId: receiptPromptId,
      messageId: receiptMessageId,
    };
    if (identityMatch.entry) {
      const identityEntry = identityMatch.entry;
      if (hasIdentifierConflict(savedQueueIdentity, queueEntryAttachMeta(identityEntry))) {
        appendRunLog(run, "warn", `核查发现会话 ${truncateText(targetSessionId, 18)} 队列中匹配标识的候选与已保存投递回执冲突，拒绝附着，转交人工核对。`, stageIndex);
        return {
          needsGate: true,
          message: `会话 ${truncateText(targetSessionId, 18)} 的提示词队列候选项与已保存投递回执标识冲突，无法确认归属，请人工核对后再决定继续或重试。`,
        };
      }
      const meta = queueEntryAttachMeta(identityEntry);
      const label = dispatchToken.slice(-12) || (receiptPromptId || trackedTurnId || legacyReceiptId).slice(-12);
      appendRunLog(run, "info", `核查发现本次投递（标识 ${label}）仍在会话 ${truncateText(targetSessionId, 18)} 的提示词队列中，附到现有队列继续等待，不重复投递。`, stageIndex);
      return {
        attachTo: { sessionId: targetSessionId, turnId: meta.turnId, messageId: meta.messageId, promptId: meta.promptId },
        needsGate: false,
        message: "",
      };
    }

    const exactQueueMatch = findQueueEntryByExactSignature(promptsState, signature);
    if (exactQueueMatch.ambiguous) {
      return {
        needsGate: true,
        message: `会话 ${truncateText(targetSessionId, 18)} 的提示词队列存在多条完整提示词相同的候选项，无法唯一确认本次投递，请人工核对后再决定。`,
      };
    }
    if (exactQueueMatch.entry) {
      if (hasIdentifierConflict(savedQueueIdentity, queueEntryAttachMeta(exactQueueMatch.entry))) {
        return {
          needsGate: true,
          message: `会话 ${truncateText(targetSessionId, 18)} 的提示词队列候选项与已保存投递回执标识冲突（同文不同标识），无法确认归属，请人工核对后再决定继续或重试。`,
        };
      }
      const meta = queueEntryAttachMeta(exactQueueMatch.entry);
      appendRunLog(run, "info", `核查发现会话 ${truncateText(targetSessionId, 18)} 的提示词队列中已有本次投递，附到队列继续等待执行，不重复投递。`, stageIndex);
      return {
        attachTo: { sessionId: targetSessionId, turnId: meta.turnId, messageId: meta.messageId, promptId: meta.promptId },
        needsGate: false,
        message: "",
      };
    }
    const truncatedQueueMatch = findUniqueQueueEntryByTruncatedPrefix(promptsState, {
      prefixSignature,
      signature,
      promptText: boundedPrompt,
    });
    if (truncatedQueueMatch.ambiguous) {
      return {
        needsGate: true,
        message: `会话 ${truncateText(targetSessionId, 18)} 的提示词队列存在多条截断前缀相同的候选项，无法唯一确认本次投递，请人工核对后再决定。`,
      };
    }
    if (truncatedQueueMatch.entry) {
      if (hasIdentifierConflict(savedQueueIdentity, queueEntryAttachMeta(truncatedQueueMatch.entry))) {
        return {
          needsGate: true,
          message: `会话 ${truncateText(targetSessionId, 18)} 的截断前缀匹配候选项与已保存投递回执标识冲突，无法确认归属，请人工核对后再决定继续或重试。`,
        };
      }
      const meta = queueEntryAttachMeta(truncatedQueueMatch.entry);
      appendRunLog(run, "info", `核查发现会话 ${truncateText(targetSessionId, 18)} 的提示词队列中存在唯一的截断匹配投递，附到队列继续等待，不重复投递。`, stageIndex);
      return {
        attachTo: { sessionId: targetSessionId, turnId: meta.turnId, messageId: meta.messageId, promptId: meta.promptId },
        needsGate: false,
        message: "",
      };
    }

    const inspectViewSnapshot = currentView => {
      const turns = Array.isArray(currentView.turns) ? currentView.turns : [];
      const messages = Array.isArray(currentView.messages) ? currentView.messages : [];
      const busy = isSessionBusy(currentView, promptsState);

      const lookupTurnId = trackedTurnId || ((!receiptPromptId && !receiptMessageId) ? legacyReceiptId : "");
      if (lookupTurnId) {
        const receiptTurn = turns.find(t => String(t?.turn_id || t?.turnId || "") === lookupTurnId);
        if (receiptTurn) {
          const receiptTurnMsg = userMessageOfTurn(messages, lookupTurnId);
          if (hasIdentifierConflict(savedQueueIdentity, { turnId: lookupTurnId, messageId: receiptTurnMsg ? messageIdOf(receiptTurnMsg) : "" })) {
            return {
              needsGate: true,
              message: `检测到回合 ${truncateText(lookupTurnId, 12)} 关联的用户消息标识与已保存回执冲突，无法确认归属，请人工核对后再决定继续或重试。`,
            };
          }
          const problem = summarizeTurnShape(receiptTurn);
          if (problem) {
            return {
              needsGate: true,
              message: `检测到上次投递已到达会话但结果异常（${problem}），请核对会话后再决定继续或重试。`,
            };
          }
          appendRunLog(run, "info", `核查发现核心回执回合 ${truncateText(lookupTurnId, 12)} 已在本会话接收/执行，直接采用其结果，不再重复投递。`, stageIndex);
          return { attachTo: { sessionId: targetSessionId, turnId: lookupTurnId }, needsGate: false, message: "" };
        }
      }

      if (receiptMessageId) {
        const receiptMsg = messages.find(m => String(m?.role || "") === "user" && messageIdOf(m) === receiptMessageId);
        if (receiptMsg) {
          const msgTurnId = String(receiptMsg?.turnId || receiptMsg?.turn_id || "").trim();
          if (hasIdentifierConflict(savedQueueIdentity, { turnId: msgTurnId, messageId: receiptMessageId })) {
            return {
              needsGate: true,
              message: `检测到回执用户消息 ${truncateText(receiptMessageId, 12)} 指向的回合标识与已保存回执冲突，无法确认归属，请人工核对后再决定继续或重试。`,
            };
          }
          const matchedTurn = msgTurnId ? turns.find(t => String(t?.turn_id || t?.turnId || "") === msgTurnId) : null;
          if (matchedTurn) {
            const problem = summarizeTurnShape(matchedTurn);
            if (problem) {
              return {
                needsGate: true,
                message: `检测到上次投递已到达会话但结果异常（${problem}），请核对会话后再决定继续或重试。`,
              };
            }
            appendRunLog(run, "info", `核查发现回执用户消息 ${truncateText(receiptMessageId, 12)} 已对应回合 ${truncateText(msgTurnId, 12)}，直接附着不再重复投递。`, stageIndex);
            return {
              attachTo: { sessionId: targetSessionId, turnId: msgTurnId, messageId: receiptMessageId },
              needsGate: false,
              message: "",
            };
          }
          if (busy) {
            appendRunLog(run, "info", `核查发现回执用户消息 ${truncateText(receiptMessageId, 12)} 已进入会话且正在执行，继续追踪不再重复投递。`, stageIndex);
            return {
              attachTo: { sessionId: targetSessionId, turnId: msgTurnId, messageId: receiptMessageId },
              needsGate: false,
              message: "",
            };
          }
          return {
            needsGate: true,
            message: `检测到回执用户消息 ${truncateText(receiptMessageId, 12)} 已到达会话，但无法定位对应回合终态，请核对会话后再决定继续或重试。`,
          };
        }
      }

      const exactMatches = [];
      const truncatedPrefixMatches = [];
      messages.forEach((m, idx) => {
        if (String(m?.role || "") !== "user") return;
        if (receiptMessageId && messageIdOf(m) && messageIdOf(m) !== receiptMessageId) return;
        const messageTurnId = String(m?.turnId || m?.turn_id || "");
        if (isPreDispatchHistory({
          turnId: messageTurnId,
          messageIndex: idx,
          messageTurnId,
          startedMs: 0,
          dispatchedAtMs,
          baselineTurnIds,
          baselineMessageCount,
          messageCount: messages.length,
        })) return;
        const matchedTurn = turns.find(t => String(t?.turn_id || t?.turnId || "") === messageTurnId) || null;
        if (isPreDispatchHistory({
          turnId: messageTurnId,
          messageIndex: idx,
          messageTurnId,
          startedMs: matchedTurn ? turnStartMs(matchedTurn) : 0,
          endedMs: matchedTurn ? (Date.parse(String(matchedTurn?.ended_at || matchedTurn?.endedAt || "")) || 0) : 0,
          dispatchedAtMs,
          baselineTurnIds,
          baselineMessageCount,
          messageCount: messages.length,
        })) return;
        if (hasIdentifierConflict(savedQueueIdentity, {
          turnId: messageTurnId,
          promptId: "",
          messageId: messageIdOf(m),
        })) return;
        if (turnMessageMatchesPromptExact(m, signature, boundedPrompt)) {
          exactMatches.push({ message: m, turnId: messageTurnId });
        } else if (turnMessageMatchesTruncatedPrefix(m, signature, boundedPrompt, prefixSignature)) {
          truncatedPrefixMatches.push({ message: m, turnId: messageTurnId });
        }
      });

      if (exactMatches.length > 1) {
        return {
          needsGate: true,
          message: `会话 ${truncateText(targetSessionId, 18)} 中存在 ${exactMatches.length} 条完整提示词相同的候选用户消息，无法唯一归因上次投递，请人工核对后再决定。`,
        };
      }
      if (exactMatches.length === 0 && truncatedPrefixMatches.length > 1) {
        return {
          needsGate: true,
          message: `会话 ${truncateText(targetSessionId, 18)} 中存在多条截断前缀相同的用户消息，无法唯一归因上次投递，请人工核对后再决定。`,
        };
      }
      const userMatch = exactMatches.length > 0
        ? exactMatches
        : (truncatedPrefixMatches.length === 1 ? truncatedPrefixMatches : []);

      if (userMatch.length > 0 || active === null) {
        // A saved receipt pins the identity of the delivered prompt: a same-text
        // message with a conflicting turn/message id must never be adopted, or
        // a completed unrelated turn's receipts would overwrite the saved ones.
        if (userMatch.length > 0) {
          const matched = userMatch[0];
          if (hasIdentifierConflict(savedQueueIdentity, {
            turnId: String(matched.turnId || ""),
            promptId: "",
            messageId: matched.message ? messageIdOf(matched.message) : "",
          })) {
            return {
              needsGate: true,
              message: `检测到会话 ${truncateText(targetSessionId, 18)} 中存在提示词相同但标识（回合/消息 ID）与已保存投递回执不一致的候选，无法确认是否为上次投递，请人工核对后再决定继续或重试。`,
            };
          }
        }
        const matched = userMatch[userMatch.length - 1] || null;
        const userMatchTurnId = String(matched?.turnId || trackedTurnId || "");
        const matchedMsgId = matched ? messageIdOf(matched.message) : "";
        if (busy) {
          appendRunLog(run, "info", `核查发现会话 ${truncateText(targetSessionId, 18)} 正在执行，附到现有回合继续追踪，不再重复投递。`, stageIndex);
          return { attachTo: { sessionId: targetSessionId, turnId: userMatchTurnId, messageId: matchedMsgId }, needsGate: false, message: "" };
        }
        const matchedTurn = userMatchTurnId
          ? turns.find(t => String(t?.turn_id || t?.turnId || "") === userMatchTurnId) || null
          : null;
        const lastTurn = turns.length > 0 ? turns[turns.length - 1] : null;
        const lastTurnId = lastTurn ? String(lastTurn.turn_id || lastTurn.turnId || "") : "";
        if (userMatchTurnId && (lastTurnId === userMatchTurnId || matchedTurn)) {
          const targetTurn = matchedTurn || lastTurn;
          const problem = summarizeTurnShape(targetTurn);
          if (problem) {
            return {
              needsGate: true,
              message: `检测到上次投递已到达会话但结果异常（${problem}），请核对会话后再决定继续或重试。`,
            };
          }
          appendRunLog(run, "info", `核查发现上次投递已在会话 ${truncateText(targetSessionId, 18)} 完成回合 ${truncateText(userMatchTurnId, 12)}，直接采用其结果，不再重复投递。`, stageIndex);
          return { attachTo: { sessionId: targetSessionId, turnId: userMatchTurnId, messageId: matchedMsgId }, needsGate: false, message: "" };
        }
        return {
          needsGate: true,
          message: `检测到上次投递状态未明：提示词曾在会话 ${truncateText(targetSessionId, 18)} 出现，但无法确认其执行结果，请核对会话后再决定继续或重试。`,
        };
      }
      return null;
    };

    const firstViewDecision = inspectViewSnapshot(view);
    if (firstViewDecision) return firstViewDecision;

    if (active > 0) {
      appendRunLog(run, "warn", `会话 ${truncateText(targetSessionId, 18)} 存在 ${active} 条进行中或排队的提示词，但无法确认是否为本次投递，为避免重复发送先交由人工核对。`, stageIndex);
      return {
        needsGate: true,
        message: `会话 ${truncateText(targetSessionId, 18)} 存在进行中或排队的提示词，但无法确认是否为上次投递，请核对会话后再决定继续或重试。`,
      };
    }

    if (hasDispatchReceipt) {
      // A core receipt proves the host already accepted this dispatch. If the
      // prompt just left the queue and has not yet appeared in the cached view,
      // re-check the session view once before pausing for manual verification —
      // never auto-resend a receipted dispatch.
      let retryView = null;
      try {
        retryView = await ctx.core.request("sessions.view", { id: targetSessionId });
      } catch {
        retryView = null;
      }
      if (viewIsUsable(retryView)) {
        const retryDecision = inspectViewSnapshot(retryView);
        if (retryDecision) return retryDecision;
      }
      const receiptLabel = receiptPromptId || receiptMessageId || trackedTurnId || legacyReceiptId || dispatchToken;
      appendRunLog(run, "warn", `阶段已持有核心投递回执（${truncateText(receiptLabel, 18)}），但会话视图与队列均暂未定位到对应回合，禁止自动重发，转交人工核对。`, stageIndex);
      return {
        needsGate: true,
        message: `检测到该阶段已收到核心投递回执（${truncateText(receiptLabel, 18)}），但当前会话视图与提示词队列暂未定位到对应回合（可能仍在落盘或已被清理），为避免重复发送请人工核对后再决定。`,
      };
    }

    // The dispatch flow marks uncertainty as soon as it persists the
    // dispatching state, before the send attempt leaves the process — a crash
    // in that window leaves no marker distinguishing "send attempted" from
    // "send never started". Records written before that contract carry no
    // marker, but a stage still in "dispatching" status is by definition
    // mid-flight: the absence of traces in the queue and view is NOT proof
    // the prompt never went out, so every such stage goes to manual
    // verification. Only a stage verifiably before token registration
    // (checked in performResumeInterruptedRun) may re-dispatch directly.
    if (stage.deliveryUncertain === true || stage.status === "dispatching") {
      appendRunLog(run, "warn", "阶段投递过程曾记录不确定状态（投递结果无法确认），队列与视图均未定位到对应回合，禁止自动重发，转交人工核对。", stageIndex);
      return {
        needsGate: true,
        message: "检测到该阶段上次投递结果无法确认（投递过程中记录了不确定状态），当前队列与视图也未定位到对应回合，为避免重复发送请人工核对后再决定继续或重试。",
      };
    }

    appendRunLog(run, "info", "核查未发现上次投递已被会话接收的迹象，可以安全重新投递。", stageIndex);
    return { needsGate: false, message: "" };
  }

  async function executeRun(run, startIndex = 0, options = {}) {
    const controller = createRunController();
    controller.runToken = state.activeRunToken + 1;
    state.activeRunToken = controller.runToken;
    state.stopRequested = false;
    state.activeRun = run;
    state.activeController = controller;
    state.viewingRunId = run.id;
    state.error = "";
    state.notice = "";
    notify("all");

    const prevRefs = { prevSessionId: "", prevOutput: "" };
    for (let k = startIndex - 1; k >= 0; k -= 1) {
      const prior = run.stages[k];
      if (prior?.sessionId && !prevRefs.prevSessionId) prevRefs.prevSessionId = prior.sessionId;
      if ((prior?.runtimeOutput || prior?.outputSummary) && !prevRefs.prevOutput) {
        prevRefs.prevOutput = prior.runtimeOutput || prior.outputSummary;
      }
    }

    let nextPromptOverride = "";
    if (options.appendNote && startIndex < run.stages.length) {
      nextPromptOverride = `${renderPrevPrompt(run, startIndex, prevRefs.prevOutput, prevRefs.prevSessionId)}\n\n人工放行补充说明：\n${String(options.appendNote).trim()}`;
    }
    const attach = options.skipDispatch && options.attachBaseline ? options : null;
    let bypassGateForIndex = options.bypassEntryGate ? startIndex : -1;
    let stageIndex = startIndex;

    try {
      while (stageIndex < run.stages.length) {
        if (disposed || controller.aborted) break;
        controller.clearSkipFlag();
        const stage = run.stages[stageIndex];

        if (stageIndex > 0 && stageIndex !== bypassGateForIndex) {
          const gate = await enterGateWait(controller, run, stageIndex);
          if (gate.action === "stop") {
            break;
          }
          if (gate.action === "retry") {
            stageIndex -= 1;
            bypassGateForIndex = stageIndex;
            continue;
          }
          if (gate.action === "skip") {
            stageIndex += 1;
            continue;
          }
          if (gate.note) {
            nextPromptOverride = `${renderPrevPrompt(run, stageIndex, prevRefs.prevOutput, prevRefs.prevSessionId)}\n\n人工放行补充说明：\n${gate.note}`;
          }
        }
        bypassGateForIndex = -1;

        const promptText = nextPromptOverride
          ? nextPromptOverride
          : renderPrevPrompt(run, stageIndex, prevRefs.prevOutput, prevRefs.prevSessionId);
        nextPromptOverride = "";

        prepareStageStart(run, stage, stageIndex, promptText, attach && stageIndex === startIndex ? { skipDispatch: true } : {});

        let dispatched;
        if (attach && stageIndex === startIndex) {
          stage.sessionId = String(stage.sessionId || attach.attachSessionId || "").trim();
          stage.status = "running";
          dispatched = { sessionId: stage.sessionId, baseline: attach.attachBaseline, created: false };
          appendRunLog(run, "info", `按人工确认附到会话 ${stage.sessionId} 的既有回合继续追踪，本次不重新投递`, stageIndex);
          notify("runner");
          void persistRun(run);
        } else {
          dispatched = await dispatchStage(run, stageIndex, promptText, prevRefs.prevSessionId, controller);
        }
        if (disposed || controller.aborted) {
          stage.status = "stopped";
          appendRunLog(run, "warn", `阶段「${stage.name}」已随接力终止`, stageIndex);
          break;
        }
        stage.sessionId = dispatched.sessionId;
        if (stage.trackedTurnId) {
          dispatched.baseline.trackedTurnId = stage.trackedTurnId;
        }
        if (stage.receiptPromptId) {
          dispatched.baseline.receiptPromptId = stage.receiptPromptId;
        }
        if (stage.receiptMessageId) {
          dispatched.baseline.receiptMessageId = stage.receiptMessageId;
        }
        appendRunLog(run, "info", `阶段已投递至会话 ${dispatched.sessionId}，开始监听执行状态`, stageIndex);
        notify("runner");
        void persistRun(run);

        const outcome = await waitForStageCompletion(run, stageIndex, dispatched.sessionId, dispatched.baseline, controller);
        completeStageResult(run, stage, stageIndex, outcome, prevRefs);

        if (disposed || controller.aborted) {
          stage.status = "stopped";
          appendRunLog(run, "warn", `阶段「${stage.name}」已随接力终止`, stageIndex);
          break;
        }

        if (controller.skipStageRequested) {
          stage.status = "skipped";
          appendRunLog(run, "warn", `已手动跳过阶段「${stage.name}」`, stageIndex);
          notify("all");
          void persistRun(run);
          stageIndex += 1;
          continue;
        }

        stageIndex += 1;
      }

      if (!disposed) {
        const anyFailed = run.stages.some(s => s.status === "failed");
        if (controller.aborted) {
          run.status = "stopped";
          for (const st of run.stages) {
            if (st.status === "pending" || st.status === "waiting_gate" || st.status === "dispatching") st.status = "stopped";
          }
          appendRunLog(run, "warn", "整条接力链已终止。");
        } else {
          run.status = anyFailed ? "failed" : "completed";
          appendRunLog(run, anyFailed ? "warn" : "ok", anyFailed ? "接力链已结束（包含错误阶段）。" : "接力链全部阶段已顺利完成。");
        }
        run.gateReason = "";
        run.gateMessage = "";
        run.endedAt = new Date().toISOString();
        run.durationMs = Math.max(0, Date.now() - new Date(run.startedAt).getTime());
        await persistRun(run);
      }
    } catch (err) {
      // Any stage still marked in-flight when the run loop exits abnormally is
      // unresolved, not pending: leaving "running"/"dispatching" behind would
      // let resume treat a mid-flight stage as not-yet-started or skip it.
      const markUnfinishedStages = interruptedStatus => {
        for (const st of run.stages) {
          if (st.status === "running" || st.status === "dispatching" || st.status === "awaiting_interaction") {
            st.status = interruptedStatus;
          }
        }
      };
      if (err instanceof CancellationError) {
        run.status = "stopped";
        for (const st of run.stages) {
          if (st.status === "running" || st.status === "dispatching" || st.status === "awaiting_interaction" || st.status === "waiting_gate") {
            st.status = "stopped";
          }
        }
        appendRunLog(run, "warn", `接力链已取消：${errorText(err)}`);
        run.gateReason = "";
        run.gateMessage = "";
        run.endedAt = new Date().toISOString();
        run.durationMs = Math.max(0, Date.now() - new Date(run.startedAt).getTime());
        await persistRun(run);
      } else {
        appendRunLog(run, "error", `接力链执行异常：${errorText(err)}`);
        markUnfinishedStages("interrupted");
        run.status = run.stages.some(s => s.status === "failed") ? "failed" : "interrupted";
        run.endedAt = new Date().toISOString();
        await persistRun(run);
      }
    } finally {
      if (state.activeRunToken === controller.runToken) {
        state.stopRequested = false;
      }
      await controller.cleanupAll();
      if (state.activeController === controller) {
        state.activeController = null;
      }
      notify("all");
    }
  }

  function stopActiveRun() {
    state.stopRequested = true;
    if (state.activeController) {
      state.activeController.abort("stop");
    }
    notify("all");
  }

  function startNewRelay(template, goal, cwd, baseSessionId) {
    if (disposed) return;
    if (state.resumingRunId) {
      state.error = "接力恢复正在执行，请等待其完成或停止后再启动新接力。";
      state.activeTab = "runner";
      notify("all");
      return;
    }
    if (state.activeController && state.activeRun && (state.activeRun.status === "running" || state.activeRun.status === "waiting_gate")) {
      state.error = "当前已有正在运行的接力链，请先完成或停止后再启动新接力。";
      state.activeTab = "runner";
      notify("all");
      return;
    }
    const validationErr = validateTemplate(template);
    if (validationErr) {
      state.error = validationErr;
      notify("all");
      return;
    }
    const cleanGoal = String(goal || "").trim();
    if (!cleanGoal) {
      state.goalHighlight = true;
      state.error = "请先写下本次要完成的任务目标（也可以直接点输入框下方示例体验）。";
      notify("all");
      return;
    }
    state.goalHighlight = false;
    state.error = "";
    state.notice = "";

    const cleanCwd = String(cwd || "").trim() || resolveSessionCwd(baseSessionId || state.activeSessionId);
    const run = {
      id: uid("run"),
      templateId: template.id,
      templateName: template.name,
      goal: cleanGoal,
      cwd: cleanCwd,
      baseSessionId: String(baseSessionId || state.activeSessionId || "").trim(),
      status: "running",
      currentStageIndex: 0,
      gateReason: "",
      gateMessage: "",
      startedAt: new Date().toISOString(),
      endedAt: "",
      durationMs: 0,
      stages: template.stages.map(st => ({
        ...deepClone(st),
        status: "pending",
        sessionId: "",
        startedAt: "",
        endedAt: "",
        durationMs: 0,
        hasError: false,
        errorMessage: "",
        outputSummary: "",
        runtimeOutput: "",
        renderedPromptPreview: "",
      })),
      logs: [],
    };
    state.activeTab = "runner";
    void executeRun(run, 0);
  }

  const RESUMABLE_STAGE_STATUSES = new Set([
    "running",
    "dispatching",
    "interrupted",
    "waiting_gate",
    "failed",
    "pending",
  ]);

  async function resumeInterruptedRun(run) {
    if (!run || disposed) return;
    // Synchronous re-entry guard: two clicks must not both pass the async
    // active-run check below and start two concurrent resumes of the same run.
    if (state.resumingRunId) {
      return;
    }
    if (state.activeController && state.activeRun && (state.activeRun.status === "running" || state.activeRun.status === "waiting_gate")) {
      state.error = "当前已有运行中的接力链，请先停止后再恢复。";
      notify("all");
      return;
    }
    // Prioritize a persisted waiting_gate decision point so resuming a run
    // halted at a failure gate restores the gate rather than auto-rerunning
    // the earlier failed stage without user confirmation.
    let resumeIdx = run.stages.findIndex(s => s.status === "waiting_gate");
    if (resumeIdx < 0) {
      resumeIdx = run.stages.findIndex(s => RESUMABLE_STAGE_STATUSES.has(s.status));
    }
    if (resumeIdx < 0) {
      state.error = "该接力记录没有可续跑的未完成阶段。";
      notify("all");
      return;
    }
    state.resumingRunId = run.id;
    try {
      await performResumeInterruptedRun(run, resumeIdx);
    } finally {
      if (state.resumingRunId === run.id) {
        state.resumingRunId = "";
      }
    }
  }

  async function performResumeInterruptedRun(run, resumeIdx) {
    {
    const cloned = deepClone(run);
    cloned.endedAt = "";
    const resumeStage = cloned.stages[resumeIdx];
    const savedStatus = resumeStage.status;
    const hasDispatchToken = Boolean(
      resumeStage.dispatchToken
      || resumeStage.promptSignature
      || resumeStage.dispatchAccepted
      || resumeStage.receiptId
      || resumeStage.receiptPromptId
      || resumeStage.receiptMessageId
      || resumeStage.trackedTurnId,
    );

    if (savedStatus === "waiting_gate") {
      const prevStage = resumeIdx > 0 ? cloned.stages[resumeIdx - 1] : null;
      cloned.status = "waiting_gate";
      cloned.currentStageIndex = Math.max(0, resumeIdx - 1);
      resumeStage.status = "waiting_gate";
      cloned.gateReason = cloned.gateReason || "resume_waiting_gate";
      cloned.gateMessage = "接力在门禁处中断，等待人工放行：请审核上一阶段产出后放行、重试或终止，本次不会自动投递。";
      appendRunLog(cloned, "gate", "检测到上次运行停在等待确认的步骤，已恢复暂停状态，等你确认后继续。", resumeIdx);
      state.activeTab = "runner";
      notify("all");
      void persistRun(cloned);
      const controller = createRunController();
      controller.runToken = state.activeRunToken + 1;
      state.activeRunToken = controller.runToken;
      state.stopRequested = false;
      state.activeRun = cloned;
      state.activeController = controller;
      state.viewingRunId = cloned.id;
      notify("all");
      try {
        const decision = await controller.waitForGateDecision();
        if (disposed || controller.aborted || decision?.action === "stop") {
          resumeStage.status = "stopped";
          appendRunLog(cloned, "warn", "人工选择终止接力链。", resumeIdx);
          controller.abort("stop");
          cloned.status = "stopped";
          cloned.endedAt = new Date().toISOString();
          await persistRun(cloned);
          return;
        }
        if (decision?.action === "retry") {
          if (prevStage) {
            prevStage.status = "pending";
            resumeStage.status = "pending";
            appendRunLog(cloned, "gate", `人工选择重试阶段「${prevStage.name}」。`, resumeIdx - 1);
          } else {
            resumeStage.status = "pending";
            appendRunLog(cloned, "gate", `人工选择重试阶段「${resumeStage.name}」。`, resumeIdx);
          }
        } else if (decision?.action === "skip") {
          resumeStage.status = "skipped";
          appendRunLog(cloned, "gate", `人工跳过阶段「${resumeStage.name}」。`, resumeIdx);
        }
        const extraNote = String(decision?.action === "approve" || decision?.action === "proceed" ? decision?.note || "" : "").trim();
        await controller.cleanupAll();
        if (state.activeController === controller) {
          state.activeController = null;
        }
        const nextIdx = decision?.action === "retry"
          ? (prevStage ? resumeIdx - 1 : resumeIdx)
          : (decision?.action === "skip" ? resumeIdx + 1 : resumeIdx);
        if (nextIdx >= cloned.stages.length) {
          cloned.status = cloned.stages.some(s => s.status === "failed") ? "failed" : "completed";
          cloned.endedAt = new Date().toISOString();
          await persistRun(cloned);
          notify("all");
          return;
        }
        if (decision?.action === "skip") {
          void executeRun(cloned, nextIdx);
        } else if (extraNote) {
          void executeRun(cloned, nextIdx, { bypassEntryGate: true, appendNote: extraNote });
        } else {
          void executeRun(cloned, nextIdx, { bypassEntryGate: true });
        }
        return;
      } catch (err) {
        if (state.activeController === controller) {
          state.activeController = null;
        }
        await controller.cleanupAll();
        if (err instanceof CancellationError) {
          return;
        }
        state.error = `恢复门禁等待失败：${errorText(err)}`;
        notify("all");
        return;
      }
    }

    // A stage that already entered the dispatch flow (token/signature/receipt,
    // a recorded dispatch time, or a persisted uncertainty marker) must always
    // pass delivery inspection before any resend — regardless of whether it
    // was interrupted, mid-dispatch, running, or already marked failed after
    // its turn errored. Only a stage that provably never entered the flow
    // (no trace at all) may re-dispatch directly without inspection (H1).
    const hasDispatchTrace = Boolean(
      resumeStage.dispatchToken
      || resumeStage.promptSignature
      || resumeStage.dispatchAccepted
      || resumeStage.receiptId
      || resumeStage.receiptPromptId
      || resumeStage.receiptMessageId
      || resumeStage.trackedTurnId
      || resumeStage.deliveryUncertain === true
      || (Number.isFinite(resumeStage.dispatchedAtMs) && resumeStage.dispatchedAtMs > 0),
    );
    if (
      (savedStatus === "interrupted" || savedStatus === "dispatching" || savedStatus === "running" || savedStatus === "failed")
      && hasDispatchTrace
    ) {
      const hasKnownSession = Boolean(String(resumeStage.sessionId || "").trim());
      if (!hasKnownSession) {
        cloned.status = "waiting_gate";
        cloned.currentStageIndex = Math.max(0, resumeIdx - 1);
        cloned.gateReason = "delivery_unverified";
        cloned.gateMessage = "上次投递中断时尚未确认目标会话（可能正在新建会话途中中断），为避免重复创建会话，请人工核对后再决定继续或重试。";
        resumeStage.status = "waiting_gate";
        resumeStage.deliveryUncertain = true;
        appendRunLog(cloned, "gate", "检测到投递记录但没有已知目标会话，先进入人工核对门禁，避免重复创建会话。", resumeIdx);
        notify("all");
        void persistRun(cloned);
        state.notice = "检测到上次投递状态未明，请核对会话后再决定继续或重试。";
        notify("all");
        return;
      }
      appendRunLog(cloned, "info", `检测到阶段「${resumeStage.name}」存在投递记录，先核查目标会话是否已接收提示词。`, resumeIdx);
      state.activeTab = "runner";
      notify("all");
      const previewPrompt = renderPrevPrompt(cloned, resumeIdx,
        resumeStage.runtimeOutput || (resumeIdx > 0 ? (cloned.stages[resumeIdx - 1].runtimeOutput || cloned.stages[resumeIdx - 1].outputSummary) : ""),
        resumeIdx > 0 ? cloned.stages[resumeIdx - 1].sessionId : cloned.baseSessionId);
      const inspection = await inspectDeliveryBeforeResend(cloned, resumeIdx, previewPrompt, null);
      if (inspection.needsGate) {
        cloned.status = "waiting_gate";
        cloned.currentStageIndex = Math.max(0, resumeIdx - 1);
        cloned.gateReason = "delivery_unverified";
        cloned.gateMessage = inspection.message;
        resumeStage.status = "waiting_gate";
        resumeStage.deliveryUncertain = true;
        appendRunLog(cloned, "gate", inspection.message, resumeIdx);
        notify("all");
        void persistRun(cloned);
        state.notice = "检测到上次投递状态未明，请核对会话后再决定继续或重试。";
        notify("all");
        return;
      }
      if (inspection.attachTo) {
        appendRunLog(cloned, "info", "已确认上次投递被会话接收，直接附到该会话追踪本阶段结果。", resumeIdx);
        resumeStage.status = "running";
        resumeStage.sessionId = inspection.attachTo.sessionId;
        const view = await fetchSessionView(inspection.attachTo.sessionId);
        if (!viewIsUsable(view)) {
          cloned.status = "waiting_gate";
          cloned.currentStageIndex = Math.max(0, resumeIdx - 1);
          cloned.gateReason = "delivery_unverified";
          cloned.gateMessage = `无法读取会话 ${inspection.attachTo.sessionId} 的当前状态，无法建立追踪基线，请人工核对后再决定。`;
          resumeStage.status = "waiting_gate";
          resumeStage.deliveryUncertain = true;
          appendRunLog(cloned, "gate", "附着恢复时读取会话失败，进入人工核对门禁。", resumeIdx);
          notify("all");
          void persistRun(cloned);
          state.notice = "检测到上次投递状态未明，请核对会话后再决定继续或重试。";
          notify("all");
          return;
        }
        const baseline = extractBaseline(view);
        if (typeof resumeStage.dispatchedAtMs === "number" && resumeStage.dispatchedAtMs > 0) {
          baseline.dispatchedAtMs = resumeStage.dispatchedAtMs;
        } else {
          baseline.dispatchedAtMs = Date.now();
        }
        baseline.promptSignature = resumeStage.promptSignature || promptSignatureOf(truncateUtf8Bytes(previewPrompt.trim(), MAX_PROMPT_BYTES));
        baseline.promptPrefixSignature = resumeStage.promptPrefixSignature || promptPrefixSignatureOf(truncateUtf8Bytes(previewPrompt.trim(), MAX_PROMPT_BYTES));
        baseline.promptText = "";
        baseline.promptMarker = "";
        // An empty array is affirmative (new session, nothing pre-dates the
        // dispatch); falling back to the post-attach view here would absorb
        // the just-completed turn into the baseline and break receipt
        // attribution. Only pre-contract records without an array fall back.
        if (Array.isArray(resumeStage.baselineTurnIds)) {
          baseline.turnIds = new Set(resumeStage.baselineTurnIds.map(v => String(v)).filter(Boolean));
        }
        if (!Number.isFinite(resumeStage.baselineMessageCount) || resumeStage.baselineMessageCount <= 0) {
          resumeStage.baselineMessageCount = baseline.messageCount;
        }
        baseline.baselineMessageCount = resumeStage.baselineMessageCount;
        const matchedTurnId = String(inspection.attachTo.turnId || "").trim();
        if (matchedTurnId) {
          baseline.turnIds.delete(matchedTurnId);
          resumeStage.trackedTurnId = matchedTurnId;
          baseline.trackedTurnId = matchedTurnId;
        }
        const matchedMessageId = String(inspection.attachTo.messageId || resumeStage.receiptMessageId || "").trim();
        if (matchedMessageId) {
          resumeStage.receiptMessageId = matchedMessageId;
          baseline.receiptMessageId = matchedMessageId;
          const attachViewMessages = Array.isArray(view.messages) ? view.messages : [];
          for (const m of attachViewMessages) {
            const msgTurnId = String(m?.turnId || m?.turn_id || "").trim();
            if (msgTurnId
              && String(m?.role || "") === "user"
              && messageIdOf(m) === matchedMessageId) {
              baseline.turnIds.delete(msgTurnId);
            }
          }
        }
        const matchedPromptId = String(inspection.attachTo.promptId || resumeStage.receiptPromptId || "").trim();
        if (matchedPromptId) {
          resumeStage.receiptPromptId = matchedPromptId;
          baseline.receiptPromptId = matchedPromptId;
        }
        void executeRun(cloned, resumeIdx, { attachBaseline: baseline, skipDispatch: true, bypassEntryGate: true });
        return;
      }
    }

    appendRunLog(cloned, "info", `从阶段 ${resumeIdx + 1}「${resumeStage.name}」恢复执行。`, resumeIdx);
    state.activeTab = "runner";
    notify("all");
    if ((savedStatus === "dispatching" || savedStatus === "interrupted" || savedStatus === "running") && !hasDispatchToken) {
      appendRunLog(cloned, "warn", `阶段「${resumeStage.name}」停留在执行中断但没有投递令牌，按未发送处理，重新投递本阶段。`, resumeIdx);
    } else if (savedStatus === "failed") {
      // A failed stage without ANY dispatch-flow trace (no token, no recorded
      // dispatch time, no uncertainty marker) never reached sessions.send —
      // e.g. it failed before dispatch or on a guard. Anything that entered
      // the dispatch flow already went through the inspection gate above, and
      // inspection returned an affirmative resend decision only when neither
      // receipts nor uncertainty contradicted it.
      const hasDispatchTrace = Boolean(
        String(resumeStage.dispatchToken || "").trim()
        || (Number.isFinite(resumeStage.dispatchedAtMs) && resumeStage.dispatchedAtMs > 0)
        || resumeStage.deliveryUncertain === true,
      );
      if (!hasDispatchTrace) {
        appendRunLog(cloned, "warn", `阶段「${resumeStage.name}」此前失败且未进入投递流程（无投递令牌/投递时间/不确定标记），直接重新投递本阶段。`, resumeIdx);
      }
    }
    void executeRun(cloned, resumeIdx);
    }
  }

  async function openTargetSession(sessionId) {
    if (!sessionId) return;
    try {
      if (typeof ctx.sessions?.open === "function") {
        await ctx.sessions.open(sessionId);
      } else {
        await ctx.core.request("sessions.open", { id: sessionId });
      }
      if (panelHandle) {
        panelHandle.open();
      }
      closeMainArea();
    } catch (err) {
      state.error = `打开会话失败：${errorText(err)}`;
      notify("all");
    }
  }

  function saveCurrentTemplate() {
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
    const idx = state.templates.findIndex(t => t.id === next.id);
    if (idx >= 0) {
      state.templates[idx] = next;
    } else {
      state.templates.push(next);
    }
    state.selectedTemplateId = next.id;
    state.editingTemplate = normalizeTemplate(deepClone(next));
    state.templateDirty = false;
    state.error = "";
    state.notice = `已保存模板「${next.name}」`;
    void persistTemplates();
    persistDraft();
    notify("all");
    return true;
  }

  function createCustomTemplateFrom(source) {
    const base = source ? deepClone(source) : deepClone(BUILTIN_TEMPLATES[0]);
    const custom = normalizeTemplate({
      ...base,
      id: uid("tpl"),
      name: source ? `${base.name}（副本）` : "自定义接力链",
      builtin: false,
      updatedAt: new Date().toISOString(),
    });
    state.templates.push(custom);
    selectTemplate(custom.id);
    state.notice = `已创建模板「${custom.name}」`;
    state.error = "";
    void persistTemplates();
    notify("all");
  }

  function resetOrDeleteCurrentTemplate() {
    const current = state.editingTemplate;
    if (!current) return;
    const builtinDef = BUILTIN_TEMPLATES.find(t => t.id === current.id);
    if (builtinDef) {
      const restored = normalizeTemplate(deepClone(builtinDef));
      const idx = state.templates.findIndex(t => t.id === restored.id);
      if (idx >= 0) state.templates[idx] = restored;
      selectTemplate(restored.id);
      state.notice = `已恢复内置模板「${restored.name}」默认配置`;
      state.error = "";
      void persistTemplates();
      notify("all");
      return;
    }
    if (state.templates.length <= 1) return;
    state.templates = state.templates.filter(t => t.id !== current.id);
    selectTemplate(state.templates[0].id);
    state.notice = `已删除自定义模板「${current.name}」`;
    state.error = "";
    void persistTemplates();
    notify("all");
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
    notify("all");
  }

  function removeStageFromEditing(index) {
    if (state.editingTemplate.stages.length <= MIN_STAGES) return;
    state.editingTemplate.stages.splice(index, 1);
    state.selectedStageIndex = Math.max(0, Math.min(state.selectedStageIndex, state.editingTemplate.stages.length - 1));
    state.templateDirty = true;
    notify("all");
  }

  function moveStageInEditing(index, delta) {
    const target = index + delta;
    const stages = state.editingTemplate.stages;
    if (target < 0 || target >= stages.length) return;
    const [moved] = stages.splice(index, 1);
    stages.splice(target, 0, moved);
    state.selectedStageIndex = target;
    state.templateDirty = true;
    notify("all");
  }

  function getViewedRun() {
    if (state.activeRun && (!state.viewingRunId || state.viewingRunId === state.activeRun.id)) {
      return state.activeRun;
    }
    if (state.viewingRunId && state.runCache.has(state.viewingRunId)) {
      return state.runCache.get(state.viewingRunId);
    }
    return state.activeRun || null;
  }

  function renderRunControls(doc, run, { compact = false } = {}) {
    if (!run) return null;
    const isLive = Boolean(state.activeRun && state.activeRun.id === run.id && state.activeController);
    const controller = state.activeController;
    const buttons = [];

    if (isLive && run.status === "waiting_gate") {
      buttons.push(el(doc, "button", {
        type: "button",
        class: "rl-btn ok",
        onClick: () => {
          controller.resolveGate({ action: "approve", note: state.gateNoteDraft });
          state.gateNoteDraft = "";
        },
      }, [makeSvg(doc, CHECK_ICON, 13), "继续下一步"]));

      if (run.gateReason === "error_blocked") {
        buttons.push(el(doc, "button", {
          type: "button",
          class: "rl-btn warn",
          text: "重试上阶段",
          onClick: () => controller.resolveGate({ action: "retry" }),
        }));
      }
      if (run.currentStageIndex + 2 < run.stages.length) {
        buttons.push(el(doc, "button", {
          type: "button",
          class: "rl-btn",
          onClick: () => controller.resolveGate({ action: "skip" }),
        }, [makeSvg(doc, SKIP_ICON, 13), "跳过下阶段"]));
      }
      buttons.push(el(doc, "button", {
        type: "button",
        class: "rl-btn danger",
        onClick: () => stopActiveRun(),
      }, [makeSvg(doc, STOP_ICON, 13), "终止接力"]));
    } else if (isLive && run.status === "running") {
      buttons.push(el(doc, "button", {
        type: "button",
        class: controller.pauseRequested ? "rl-btn warn" : "rl-btn",
        onClick: () => {
          controller.setPause(!controller.pauseRequested);
          appendRunLog(
            run,
            "gate",
            controller.pauseRequested
              ? "已预约暂停：当前步骤完成后会先停下来等你确认。"
              : "已取消暂停预约，当前步骤完成后按原设置继续。",
            run.currentStageIndex,
          );
          notify("runner");
        },
      }, [makeSvg(doc, PAUSE_ICON, 13), controller.pauseRequested ? "取消暂停预约" : "本阶段后暂停"]));

      buttons.push(el(doc, "button", {
        type: "button",
        class: "rl-btn",
        onClick: () => controller.requestSkipStage(),
      }, [makeSvg(doc, SKIP_ICON, 13), compact ? "跳过" : "跳过到下阶段"]));

      buttons.push(el(doc, "button", {
        type: "button",
        class: "rl-btn danger",
        onClick: () => stopActiveRun(),
      }, [makeSvg(doc, STOP_ICON, 13), compact ? "停止" : "停止整条接力链"]));
    } else if (!isLive && (run.status === "interrupted" || run.status === "waiting_gate")) {
      buttons.push(el(doc, "button", {
        type: "button",
        class: "rl-btn primary",
        onClick: () => resumeInterruptedRun(run),
      }, [makeSvg(doc, PLAY_ICON, 13), "从断点续跑"]));
    }

    if (!buttons.length) return null;
    return el(doc, "div", { class: "rl-head-actions" }, buttons);
  }

  function renderStageTimeline(doc, run, { compact = false } = {}) {
    const isLive = Boolean(state.activeRun && state.activeRun.id === run.id && state.activeController);
    return el(doc, "div", { class: "rl-timeline" }, run.stages.map((stage, idx) => {
      const stMeta = STAGE_STATUS_META[stage.status] || STAGE_STATUS_META.pending;
      const isActive = isLive && run.currentStageIndex === idx && (stage.status === "running" || stage.status === "awaiting_interaction");
      const startedMs = stage.startedAt ? new Date(stage.startedAt).getTime() : 0;
      const modelLabel = stage.model
        ? (formatModelOptionLabel(state.models.find(m => m.id === stage.model)) || stage.model)
        : "默认模型";

      const durationNode = isActive && startedMs > 0
        ? el(doc, "span", {
            class: "rl-pill accent",
            "data-rl-elapsed-start": String(startedMs),
            text: formatDuration(Math.max(0, Date.now() - startedMs)),
          })
        : (stage.durationMs > 0 ? el(doc, "span", { class: "rl-pill", text: formatDuration(stage.durationMs) }) : null);

      const metaChildren = [
        el(doc, "span", { text: `模型：${modelLabel}` }),
        el(doc, "span", { text: `目标：${targetMeta(stage.target).shortLabel}` }),
      ];
      if (idx > 0) {
        metaChildren.push(el(doc, "span", { text: `下一步怎么触发：${gateMeta(stage.gate).shortLabel}` }));
      }
      if (stage.sessionId) {
        metaChildren.push(el(doc, "button", {
          type: "button",
          class: "rl-btn mini",
          onClick: () => void openTargetSession(stage.sessionId),
        }, [makeSvg(doc, EXTERNAL_ICON, 11), `打开会话 ${truncateText(stage.sessionId, 14)}`]));
      }

      const cardChildren = [
        el(doc, "div", { class: "rl-step-head" }, [
          el(doc, "div", { class: "rl-step-left" }, [
            el(doc, "span", { class: "rl-stage-num", text: String(idx + 1) }),
            el(doc, "strong", { text: stage.name }),
            el(doc, "span", { class: `rl-pill ${stMeta.tone}` }, [
              isActive ? el(doc, "span", { class: "rl-pulse" }) : null,
              stMeta.label,
            ]),
            durationNode,
          ]),
        ]),
        el(doc, "div", { class: "rl-step-meta" }, metaChildren),
      ];

      if (stage.errorMessage) {
        cardChildren.push(el(doc, "div", { class: "rl-banner error", text: stage.errorMessage }));
      }
      if (stage.outputSummary && (!compact || stage.status === "completed" || stage.status === "failed" || isActive)) {
        cardChildren.push(el(doc, "pre", {
          class: "rl-output-summary",
          text: compact ? truncateText(stage.outputSummary, 320) : stage.outputSummary,
        }));
      }

      return el(doc, "div", {
        class: `rl-step-card${isActive ? " active" : ""}${stage.status === "failed" ? " failed" : ""}`,
      }, cardChildren);
    }));
  }

  function renderTemplateChainPreview(doc, stages) {
    const items = [];
    (stages || []).forEach((st, idx) => {
      if (idx > 0) {
        items.push(el(doc, "span", { class: "rl-chain-arrow", "aria-hidden": "true", text: "→" }));
      }
      const isGate = idx > 0 && st.gate === "manual_confirm";
      items.push(el(doc, "span", {
        class: `rl-chain-pill${isGate ? " is-gate" : ""}`,
        text: isGate ? `${st.name} · 等你确认` : st.name,
      }));
    });
    return el(doc, "div", { class: "rl-chain-preview" }, items);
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
    notify("all");
    if (focusInput && typeof focusInput.focus === "function") {
      try { focusInput.focus(); } catch {}
    }
  }

  function renderOnboardingGuide(doc) {
    return el(doc, "section", { class: "rl-guide", "aria-label": "任务接力上手说明" }, [
      el(doc, "div", { class: "rl-guide-head" }, [
        el(doc, "h3", { class: "rl-guide-title", text: "3 步上手任务接力" }),
        el(doc, "div", { class: "rl-head-actions" }, [
          el(doc, "button", {
            type: "button",
            class: "rl-btn mini",
            onClick: () => applyExampleGoal(EXAMPLE_GOALS[0]),
          }, [makeSvg(doc, SPARKLE_ICON, 12), "填个示例看看"]),
          el(doc, "button", {
            type: "button",
            class: "rl-btn mini quiet",
            text: "我知道了",
            onClick: () => setGuideDismissed(true),
          }),
        ]),
      ]),
      el(doc, "div", { class: "rl-guide-steps" }, [
        el(doc, "div", { class: "rl-guide-step" }, [
          el(doc, "span", { class: "rl-guide-num", text: "1" }),
          el(doc, "div", { class: "rl-guide-copy" }, [
            el(doc, "strong", { text: "选一条现成流程" }),
            el(doc, "span", { text: "例如「规划 → 实现 → 审查」，每一步可直接挑最适合的模型。" }),
          ]),
        ]),
        el(doc, "div", { class: "rl-guide-step" }, [
          el(doc, "span", { class: "rl-guide-num", text: "2" }),
          el(doc, "div", { class: "rl-guide-copy" }, [
            el(doc, "strong", { text: "写下要做的事并启动" }),
            el(doc, "span", { text: "系统会自动按顺序发消息执行，并把上一步结论自动带给下一步。" }),
          ]),
        ]),
        el(doc, "div", { class: "rl-guide-step" }, [
          el(doc, "span", { class: "rl-guide-num", text: "3" }),
          el(doc, "div", { class: "rl-guide-copy" }, [
            el(doc, "strong", { text: "关键步骤自动等你把关" }),
            el(doc, "span", { text: "标了「等你确认」的步骤前会暂停，你看完方案满意再点放行。" }),
          ]),
        ]),
      ]),
    ]);
  }

  function renderBuilderView(doc) {
    const tpl = state.editingTemplate;
    const stages = tpl.stages;
    const stageIdx = Math.max(0, Math.min(state.selectedStageIndex, stages.length - 1));
    const stage = stages[stageIdx];
    const isBuiltin = BUILTIN_TEMPLATES.some(item => item.id === tpl.id);
    const usesCurrentSession = stages.some(st => st.target === "current_session");
    const effectiveCwd = state.draftCwd || resolveSessionCwd(state.draftBaseSessionId || state.activeSessionId) || "";
    const manualGates = stages
      .map((st, idx) => (idx > 0 && st.gate === "manual_confirm" ? `第 ${idx + 1} 步「${st.name}」` : ""))
      .filter(Boolean);

    const previewBox = el(doc, "div", {
      class: "rl-preview-box",
      text: renderTemplatePrompt(stage.prompt, {
        goal: state.draftGoal || "（示例目标：为导出功能补充断点续传与单元测试）",
        prev_output: stageIdx === 0 ? "（首阶段无上阶段产出）" : "（执行时将自动填入上一阶段最终回复摘要）",
        prev_session: stageIdx === 0 ? "（首阶段）" : "sess-prev-example",
        cwd: effectiveCwd || "/path/to/workspace",
      }),
    });

    const dirtyBadge = el(doc, "span", {
      class: "rl-pill warn",
      style: state.templateDirty ? "" : "display:none",
      text: "未保存修改",
    });

    const markDirty = () => {
      state.templateDirty = true;
      dirtyBadge.style.display = "";
    };

    const refreshPreviewInPlace = () => {
      previewBox.textContent = renderTemplatePrompt(stage.prompt, {
        goal: state.draftGoal || "（示例目标：为导出功能补充断点续传与单元测试）",
        prev_output: stageIdx === 0 ? "（首阶段无上阶段产出）" : "（执行时将自动填入上一阶段最终回复摘要）",
        prev_session: stageIdx === 0 ? "（首阶段）" : "sess-prev-example",
        cwd: state.draftCwd || resolveSessionCwd(state.draftBaseSessionId || state.activeSessionId) || "/path/to/workspace",
      });
    };

    const buildModelOptions = currentModel => {
      const opts = [
        el(doc, "option", { value: "", text: "使用默认模型" }),
        ...state.models.map(m => el(doc, "option", { value: m.id, text: formatModelOptionLabel(m) })),
      ];
      if (currentModel && !state.models.some(m => m.id === currentModel)) {
        opts.push(el(doc, "option", { value: currentModel, text: `${currentModel}（已保存）` }));
      }
      return opts;
    };

    const pipelineItems = [];
    let selectedNodeTitleEl = null;
    stages.forEach((st, idx) => {
      if (idx > 0) {
        const gm = gateMeta(st.gate);
        const toggleGate = () => {
          st.gate = st.gate === "manual_confirm" ? "auto_on_clean" : "manual_confirm";
          markDirty();
          notify("all");
        };
        pipelineItems.push(el(doc, "div", { class: "rl-connector" }, [
          el(doc, "button", {
            type: "button",
            class: `rl-gate-toggle ${st.gate}`,
            title: "点击切换：无错自动继续 / 暂停等你确认",
            text: gm.shortLabel,
            onClick: toggleGate,
          }),
          el(doc, "span", { class: "rl-connector-line", "aria-hidden": "true", text: "───▶" }),
        ]));
      }
      const nodeTitleEl = el(doc, "span", { class: "rl-stage-node-title", text: st.name || `第 ${idx + 1} 步` });
      if (idx === stageIdx) selectedNodeTitleEl = nodeTitleEl;
      const execHint = st.target === "new_session"
        ? `新对话 · ${HANDOFF_MODES.find(m => m.value === st.handoffMode)?.label || "常规"}`
        : "当前对话继续";
      pipelineItems.push(el(doc, "div", {
        class: `rl-stage-card${idx === stageIdx && state.advancedOpen ? " selected" : ""}`,
      }, [
        el(doc, "div", { class: "rl-stage-node-top" }, [
          el(doc, "div", { class: "rl-stage-head-left" }, [
            el(doc, "span", { class: "rl-stage-num", text: String(idx + 1) }),
            nodeTitleEl,
          ]),
        ]),
        el(doc, "label", { class: "rl-stage-inline-field" }, [
          el(doc, "span", { class: "rl-stage-inline-label", text: "执行模型" }),
          el(doc, "select", {
            class: "rl-select rl-stage-inline-select",
            "aria-label": `第 ${idx + 1} 步「${st.name}」执行模型`,
            value: st.model || "",
            onChange: e => {
              st.model = e.target.value;
              markDirty();
              notify("all");
            },
          }, buildModelOptions(st.model)),
        ]),
        el(doc, "div", { class: "rl-stage-foot" }, [
          el(doc, "span", { text: execHint }),
          el(doc, "button", {
            type: "button",
            class: "rl-btn mini quiet",
            text: "调提示词",
            onClick: () => {
              state.selectedStageIndex = idx;
              state.advancedOpen = true;
              notify("all");
            },
          }),
        ]),
      ]));
    });

    const workflowSection = el(doc, "section", { class: "rl-section" }, [
      el(doc, "div", { class: "rl-section-head" }, [
        el(doc, "div", { class: "rl-section-title-group" }, [
          el(doc, "h3", { class: "rl-section-title" }, ["选择接力流程与每步模型", dirtyBadge]),
          el(doc, "p", { class: "rl-subtitle", text: "选一套现成方案即可开跑；在下方步骤卡片中可直接切换每步模型，点步骤间的胶囊可切换是否暂停等你确认。" }),
        ]),
      ]),
      el(doc, "div", { class: "rl-template-grid" }, state.templates.map(item => el(doc, "button", {
        type: "button",
        class: "rl-tpl-card",
        "aria-pressed": item.id === state.selectedTemplateId ? "true" : "false",
        onClick: () => {
          selectTemplate(item.id);
          state.rightQuickTemplateId = item.id;
          state.notice = "";
          state.error = "";
          notify("all");
        },
      }, [
        el(doc, "div", { class: "rl-tpl-card-top" }, [
          el(doc, "span", { class: "rl-tpl-chip-name", text: item.name }),
          el(doc, "span", {
            class: "rl-tpl-chip-meta",
            text: `${item.stages.length} 步${item.builtin ? "" : " · 自定义"}`,
          }),
        ]),
        item.description
          ? el(doc, "span", { class: "rl-tpl-desc", text: item.description })
          : null,
        renderTemplateChainPreview(doc, item.stages),
      ]))),
      el(doc, "div", { class: "rl-pipeline", "aria-label": "当前接力步骤配置" }, pipelineItems),
    ]);

    const goalTextarea = el(doc, "textarea", {
      class: `rl-textarea${state.goalHighlight ? " is-attention" : ""}`,
      value: state.draftGoal,
      placeholder: "描述你希望接力完成的任务，例如：为导出功能增加断点续传、补齐单元测试并做代码审查",
      onInput: e => {
        state.draftGoal = e.target.value;
        if (state.goalHighlight && state.draftGoal.trim()) {
          state.goalHighlight = false;
          goalTextarea.classList.remove("is-attention");
        }
        persistDraft();
        refreshPreviewInPlace();
      },
    });

    const cwdInput = el(doc, "input", {
      type: "text",
      class: "rl-input",
      value: state.draftCwd,
      placeholder: effectiveCwd ? `留空默认使用：${effectiveCwd}` : "留空则自动使用当前对话的工作目录",
      onInput: e => {
        state.draftCwd = e.target.value;
        persistDraft();
        refreshPreviewInPlace();
      },
    });

    const sessionOptions = [
      el(doc, "option", {
        value: "",
        text: state.activeSessionId
          ? `自动跟随当前对话（${truncateText(state.activeSessionId, 18)}）`
          : "自动（无活动对话时自动新建）",
      }),
      ...state.sessions.slice(0, 40).map(s => el(doc, "option", {
        value: s.id,
        text: `${truncateText(s.title || s.id, 36)}${s.cwd ? ` · ${truncateText(s.cwd, 24)}` : ""}`,
      })),
    ];

    const summaryDetail = [
      `共 ${stages.length} 步：${stages.map(s => s.name).join(" → ")}`,
      manualGates.length ? `${manualGates.join("、")} 前暂停等你确认` : "全程自动衔接",
      effectiveCwd ? `目录：${shortDirLabel(effectiveCwd)}` : "目录：自动跟随当前对话",
    ].join(" · ");

    const launchSection = el(doc, "section", { class: "rl-section" }, [
      el(doc, "div", { class: "rl-section-head" }, [
        el(doc, "div", { class: "rl-section-title-group" }, [
          el(doc, "h3", { class: "rl-section-title", text: "写下这次要做的事并启动" }),
          el(doc, "p", { class: "rl-subtitle", text: "不知道怎么写？点下方示例可直接填入模板目标，修改后再运行。" }),
        ]),
      ]),
      el(doc, "div", { class: "rl-form-grid" }, [
        el(doc, "label", { class: "rl-field full" }, [
          el(doc, "span", { class: "rl-label", text: "任务目标" }),
          goalTextarea,
        ]),
        el(doc, "div", { class: "rl-field full" }, [
          el(doc, "div", { class: "rl-examples" }, [
            el(doc, "span", { class: "rl-examples-label", text: "快速填入示例：" }),
            ...EXAMPLE_GOALS.map(ex => el(doc, "button", {
              type: "button",
              class: "rl-example-chip",
              onClick: () => applyExampleGoal(ex, { focusInput: goalTextarea }),
            }, [makeSvg(doc, SPARKLE_ICON, 11), ex.label])),
          ]),
        ]),
        el(doc, "div", { class: usesCurrentSession ? "rl-field" : "rl-field full" }, [
          el(doc, "span", { class: "rl-label", text: "项目工作目录（可选，留空自动使用当前对话目录）" }),
          el(doc, "div", { class: "rl-input-row" }, [
            cwdInput,
            typeof ctx.ui?.pickDirectory === "function"
              ? el(doc, "button", {
                  type: "button",
                  class: "rl-btn",
                  onClick: async () => {
                    try {
                      const picked = await ctx.ui.pickDirectory({
                        title: "选择任务接力工作目录",
                        defaultPath: state.draftCwd || effectiveCwd || undefined,
                      });
                      if (picked) {
                        state.draftCwd = picked;
                        cwdInput.value = picked;
                        persistDraft();
                        refreshPreviewInPlace();
                      }
                    } catch (err) {
                      state.error = `选择目录失败：${errorText(err)}`;
                      notify("all");
                    }
                  },
                }, [makeSvg(doc, FOLDER_ICON, 13), "选择目录"])
              : null,
          ]),
        ]),
        usesCurrentSession
          ? el(doc, "label", { class: "rl-field" }, [
              el(doc, "span", { class: "rl-label", text: "在哪个对话中继续（本方案含「当前对话继续」步骤）" }),
              el(doc, "select", {
                class: "rl-select",
                value: state.draftBaseSessionId,
                onChange: e => {
                  state.draftBaseSessionId = e.target.value;
                  if (!state.draftCwd) {
                    const autoCwd = resolveSessionCwd(state.draftBaseSessionId || state.activeSessionId);
                    if (autoCwd) {
                      state.draftCwd = autoCwd;
                      cwdInput.value = autoCwd;
                    }
                  }
                  persistDraft();
                  refreshPreviewInPlace();
                },
              }, sessionOptions),
            ])
          : null,
      ]),
      el(doc, "div", { class: "rl-launch-bar" }, [
        el(doc, "div", { class: "rl-launch-summary" }, [
          el(doc, "strong", { text: `即将运行：${tpl.name}` }),
          el(doc, "span", { title: effectiveCwd || undefined, text: summaryDetail }),
        ]),
        el(doc, "button", {
          type: "button",
          class: "rl-btn primary lg",
          disabled: Boolean(state.activeController),
          onClick: () => {
            if (!String(state.draftGoal || "").trim()) {
              state.goalHighlight = true;
              state.error = "请先写下本次要完成的任务目标（也可以点上方示例一键填入）。";
              notify("all");
              return;
            }
            if (state.templateDirty) {
              if (!saveCurrentTemplate()) return;
            }
            startNewRelay(state.editingTemplate, state.draftGoal, state.draftCwd, state.draftBaseSessionId);
          },
        }, [makeSvg(doc, PLAY_ICON, 14), state.activeController ? "已有接力运行中" : "开始任务接力"]),
      ]),
    ]);

    const promptTextarea = el(doc, "textarea", {
      class: "rl-textarea",
      value: stage.prompt,
      placeholder: "输入发给本步模型的提示词，可点上方按钮插入任务目标、上步结论等动态变量",
      onInput: e => {
        stage.prompt = e.target.value;
        markDirty();
        refreshPreviewInPlace();
      },
    });

    const insertVar = token => {
      const start = typeof promptTextarea.selectionStart === "number" ? promptTextarea.selectionStart : stage.prompt.length;
      const end = typeof promptTextarea.selectionEnd === "number" ? promptTextarea.selectionEnd : start;
      stage.prompt = `${stage.prompt.slice(0, start)}${token}${stage.prompt.slice(end)}`;
      promptTextarea.value = stage.prompt;
      promptTextarea.focus();
      const caret = start + token.length;
      if (typeof promptTextarea.setSelectionRange === "function") {
        promptTextarea.setSelectionRange(caret, caret);
      }
      markDirty();
      refreshPreviewInPlace();
    };

    const selectStageValue = (key, label, options, full = false) => el(doc, "label", { class: full ? "rl-field full" : "rl-field" }, [
      el(doc, "span", { class: "rl-label" }, Array.isArray(label) ? label : [label]),
      el(doc, "select", { class: "rl-select", value: stage[key], onChange: event => {
        stage[key] = event.target.value;
        markDirty();
        notify("all");
      } }, options),
    ]);
    const modeOptions = options => options.map(({ value, label }) => el(doc, "option", { value, text: label }));
    const stageEditHeading = el(doc, "h4", { class: "rl-section-title", style: "font-size:13px", text: `编辑第 ${stageIdx + 1} 步：${stage.name}` });

    const advancedChildren = [
      el(doc, "button", {
        type: "button",
        class: "rl-adv-toggle",
        "aria-expanded": String(state.advancedOpen),
        onClick: () => {
          state.advancedOpen = !state.advancedOpen;
          notify("all");
        },
      }, [
        el(doc, "div", { class: "rl-section-title-group" }, [
          el(doc, "span", { class: "rl-section-title" }, ["自定义提示词、增删步骤与模板管理", el(doc, "span", { class: "rl-pill", text: "可选" })]),
          el(doc, "span", { class: "rl-subtitle", text: "日常使用可直接用内置流程开跑；需要修改某一步的提示词或新建专属模板时再展开。" }),
        ]),
        el(doc, "span", { class: `rl-adv-chevron${state.advancedOpen ? " is-open" : ""}`, "aria-hidden": "true" }, [
          makeSvg(doc, CHEVRON_DOWN_ICON, 16),
        ]),
      ]),
    ];

    if (state.advancedOpen) {
      advancedChildren.push(
        el(doc, "div", { class: "rl-adv-body" }, [
          el(doc, "div", { class: "rl-section-head" }, [
            el(doc, "span", { class: "rl-section-title", text: `当前模板：${tpl.name}` }),
            el(doc, "div", { class: "rl-head-actions" }, [
              el(doc, "button", {
                type: "button",
                class: "rl-btn",
                onClick: () => createCustomTemplateFrom(tpl),
              }, [makeSvg(doc, PLUS_ICON, 13), "复制为新模板"]),
              el(doc, "button", {
                type: "button",
                class: "rl-btn primary",
                text: "保存模板",
                onClick: () => saveCurrentTemplate(),
              }),
              el(doc, "button", {
                type: "button",
                class: isBuiltin ? "rl-btn quiet" : "rl-btn danger",
                text: isBuiltin ? "恢复默认" : "删除模板",
                onClick: () => resetOrDeleteCurrentTemplate(),
              }),
            ]),
          ]),
          el(doc, "div", { class: "rl-form-grid" }, [
            el(doc, "label", { class: "rl-field" }, [
              el(doc, "span", { class: "rl-label", text: "模板名称" }),
              el(doc, "input", {
                type: "text",
                class: "rl-input",
                value: tpl.name,
                placeholder: "如：规划 → 实现 → 审查",
                onInput: e => {
                  tpl.name = e.target.value;
                  markDirty();
                },
              }),
            ]),
            el(doc, "label", { class: "rl-field" }, [
              el(doc, "span", { class: "rl-label", text: "模板简介" }),
              el(doc, "input", {
                type: "text",
                class: "rl-input",
                value: tpl.description,
                placeholder: "说明该流程适用的开发场景",
                onInput: e => {
                  tpl.description = e.target.value;
                  markDirty();
                },
              }),
            ]),
          ]),
          el(doc, "div", { class: "rl-section-head", style: "padding-top:6px;border-top:1px solid var(--ekdp-line)" }, [
            el(doc, "div", { class: "rl-stage-tabs" }, [
              ...stages.map((st, idx) => el(doc, "button", {
                type: "button",
                class: `rl-stage-tab${idx === stageIdx ? " is-active" : ""}`,
                text: `${idx + 1}. ${st.name || `步骤 ${idx + 1}`}`,
                onClick: () => {
                  state.selectedStageIndex = idx;
                  notify("all");
                },
              })),
              el(doc, "button", {
                type: "button",
                class: "rl-btn mini",
                disabled: stages.length >= MAX_STAGES,
                onClick: () => addStageToEditing(),
              }, [makeSvg(doc, PLUS_ICON, 12), `添加步骤 (${stages.length}/${MAX_STAGES})`]),
            ]),
          ]),
          el(doc, "div", { class: "rl-section-head" }, [
            stageEditHeading,
            el(doc, "div", { class: "rl-head-actions" }, [
              el(doc, "button", {
                type: "button",
                class: "rl-btn mini",
                disabled: stageIdx === 0,
                text: "前移",
                onClick: () => moveStageInEditing(stageIdx, -1),
              }),
              el(doc, "button", {
                type: "button",
                class: "rl-btn mini",
                disabled: stageIdx >= stages.length - 1,
                text: "后移",
                onClick: () => moveStageInEditing(stageIdx, 1),
              }),
              el(doc, "button", {
                type: "button",
                class: "rl-btn mini danger",
                disabled: stages.length <= MIN_STAGES,
                text: "删除本步",
                onClick: () => removeStageFromEditing(stageIdx),
              }),
            ]),
          ]),
          el(doc, "div", { class: "rl-form-grid" }, [
            el(doc, "label", { class: "rl-field" }, [
              el(doc, "span", { class: "rl-label", text: "步骤名称" }),
              el(doc, "input", {
                type: "text",
                class: "rl-input",
                value: stage.name,
                onInput: e => {
                  stage.name = e.target.value;
                  const display = stage.name.trim() || `第 ${stageIdx + 1} 步`;
                  if (selectedNodeTitleEl) selectedNodeTitleEl.textContent = display;
                  stageEditHeading.textContent = `编辑第 ${stageIdx + 1} 步：${display}`;
                  markDirty();
                },
              }),
            ]),
            selectStageValue("model", "使用哪个模型", buildModelOptions(stage.model)),
            selectStageValue("target", "执行方式", modeOptions(TARGET_MODES)),
            stage.target === "new_session" ? selectStageValue("handoffMode", "新对话交接模式", modeOptions(HANDOFF_MODES)) : null,
            stageIdx > 0
              ? selectStageValue("gate", ["下一步怎么触发", el(doc, "span", { text: gateMeta(stage.gate).description })],
                modeOptions(GATE_MODES.map(g => ({ ...g, label: `${g.label} — ${g.description}` }))), true)
              : el(doc, "div", { class: "rl-field full" }, [
                  el(doc, "span", { class: "rl-label", text: "下一步怎么触发" }),
                  el(doc, "div", { class: "rl-banner", text: "第 1 步是整个任务的起点，启动后立即开始；第 2–4 步都可以设置自动继续或暂停等你确认。" }),
                ]),
            el(doc, "div", { class: "rl-field full" }, [
              el(doc, "span", { class: "rl-label" }, [
                "发给模型的提示词",
                el(doc, "span", { class: "rl-var-bar" }, PROMPT_VARIABLES.map(v => el(doc, "button", {
                  type: "button",
                  class: "rl-btn mini",
                  title: `${v.hint}（插入 ${v.token}）`,
                  text: `+ ${v.label}`,
                  onClick: () => insertVar(v.token),
                }))),
              ]),
              promptTextarea,
            ]),
            el(doc, "div", { class: "rl-field full" }, [
              el(doc, "span", { class: "rl-label", text: "实际发送效果预览" }),
              previewBox,
            ]),
          ]),
        ]),
      );
    }

    const advancedSection = el(doc, "section", { class: "rl-section" }, advancedChildren);
    const items = [];
    if (!state.guideDismissed) {
      items.push(renderOnboardingGuide(doc));
    }
    items.push(workflowSection, launchSection, advancedSection);
    return items;
  }

  function renderRunnerView(doc) {
    const run = getViewedRun();
    if (!run) {
      return [
        el(doc, "div", { class: "rl-empty" }, [
          el(doc, "strong", { text: "还没有正在进行的接力任务" }),
          el(doc, "p", { text: "在「发起接力」选好流程并启动后，这里会实时展示每一步的进度条、对应对话链接与交接结果；遇到「等你确认」的步骤时会在这里停下等你放行。" }),
          el(doc, "div", { class: "rl-head-actions" }, [
            el(doc, "button", {
              type: "button",
              class: "rl-btn primary",
              text: "去发起第一个任务接力",
              onClick: () => {
                state.activeTab = "builder";
                notify("all");
              },
            }),
            el(doc, "button", {
              type: "button",
              class: "rl-btn",
              onClick: () => {
                applyExampleGoal(EXAMPLE_GOALS[0]);
                state.activeTab = "builder";
                notify("all");
              },
            }, [makeSvg(doc, SPARKLE_ICON, 12), "填个示例先看看"]),
          ]),
        ]),
      ];
    }

    const statusMeta = RUN_STATUS_META[run.status] || RUN_STATUS_META.stopped;
    const isLive = Boolean(state.activeRun && state.activeRun.id === run.id && state.activeController);
    const runStartMs = run.startedAt ? new Date(run.startedAt).getTime() : 0;
    const totalElapsedNode = isLive && runStartMs > 0
      ? el(doc, "span", {
          class: "rl-pill accent",
          "data-rl-elapsed-start": String(runStartMs),
          text: formatDuration(Math.max(0, Date.now() - runStartMs)),
        })
      : el(doc, "span", { class: "rl-pill", text: `总耗时 ${formatDuration(run.durationMs)}` });

    const progressNodes = [];
    (run.stages || []).forEach((st, idx) => {
      if (idx > 0) {
        progressNodes.push(el(doc, "span", { class: "rl-chain-arrow", "aria-hidden": "true", text: "→" }));
      }
      const stMeta = STAGE_STATUS_META[st.status] || STAGE_STATUS_META.pending;
      const toneCls = stMeta.tone && stMeta.tone !== "neutral" ? ` is-${stMeta.tone}` : "";
      progressNodes.push(el(doc, "span", { class: `rl-run-node${toneCls}` }, [
        st.status === "running" || st.status === "awaiting_interaction"
          ? el(doc, "span", { class: "rl-pulse" })
          : null,
        `${idx + 1}. ${st.name} · ${stMeta.label}`,
      ]));
    });

    const children = [
      el(doc, "section", { class: "rl-section" }, [
        el(doc, "div", { class: "rl-section-head" }, [
          el(doc, "div", { class: "rl-step-left" }, [
            el(doc, "h3", { class: "rl-section-title", text: run.templateName }),
            el(doc, "span", { class: `rl-pill ${statusMeta.tone}` }, [
              isLive && run.status === "running" ? el(doc, "span", { class: "rl-pulse" }) : null,
              statusMeta.label,
            ]),
            totalElapsedNode,
          ]),
          renderRunControls(doc, run),
        ]),
        el(doc, "div", { class: "rl-run-progress", "aria-label": "接力步骤进度总览" }, progressNodes),
        el(doc, "div", { class: "rl-step-meta" }, [
          el(doc, "span", { text: `目标：${run.goal}` }),
          run.cwd ? el(doc, "span", { text: `目录：${run.cwd}` }) : null,
          el(doc, "span", { text: `开始于：${formatDateTime(run.startedAt)}` }),
        ]),
      ]),
    ];

    if (isLive && run.status === "waiting_gate") {
      const prevStage = run.stages[run.currentStageIndex];
      const nextStage = run.stages[run.currentStageIndex + 1];
      children.push(el(doc, "section", { class: "rl-gate-card", role: "region", "aria-label": "等待你确认" }, [
        el(doc, "div", { class: "rl-section-head" }, [
          el(doc, "strong", { text: `已暂停，等你确认 · 即将进入第 ${run.currentStageIndex + 2} 步「${nextStage?.name || ""}」` }),
          prevStage?.sessionId
            ? el(doc, "button", {
                type: "button",
                class: "rl-btn mini",
                onClick: () => void openTargetSession(prevStage.sessionId),
              }, [makeSvg(doc, EXTERNAL_ICON, 11), "打开上一步对话"])
            : null,
        ]),
        el(doc, "div", { text: run.gateMessage || "确认上一步结果没问题后，点「继续下一步」接着跑。" }),
        prevStage?.outputSummary
          ? el(doc, "pre", { class: "rl-output-summary", text: prevStage.outputSummary })
          : null,
        el(doc, "label", { class: "rl-field" }, [
          el(doc, "span", { class: "rl-label", text: "补充说明（可选，会附在下一步提示词末尾）" }),
          el(doc, "textarea", {
            class: "rl-textarea",
            style: "min-height:56px",
            value: state.gateNoteDraft,
            placeholder: "例如：请优先保留现有公共接口签名，仅重构内部实现",
            onInput: e => {
              state.gateNoteDraft = e.target.value;
            },
          }),
        ]),
        renderRunControls(doc, run),
      ]));
    }

    children.push(el(doc, "section", { class: "rl-section" }, [
      el(doc, "div", { class: "rl-section-head" }, [
        el(doc, "h3", { class: "rl-section-title", text: "阶段执行时间线" }),
      ]),
      renderStageTimeline(doc, run),
    ]));

    const logs = Array.isArray(run.logs) ? [...run.logs].reverse() : [];
    children.push(el(doc, "section", { class: "rl-section" }, [
      el(doc, "div", { class: "rl-section-head" }, [
        el(doc, "h3", { class: "rl-section-title", text: `执行日志（${logs.length}）` }),
      ]),
      logs.length
        ? el(doc, "div", { class: "rl-logs" }, logs.map(entry => el(doc, "div", { class: "rl-log-row" }, [
            el(doc, "span", { class: "rl-log-time", text: formatClock(entry.at) }),
            el(doc, "span", { class: `rl-log-lvl ${entry.level || "info"}`, text: String(entry.level || "info").toUpperCase() }),
            el(doc, "span", { text: entry.text }),
          ])))
        : el(doc, "div", { class: "rl-banner", text: "暂无执行日志。" }),
    ]));

    return children;
  }

  function renderHistoryView(doc) {
    if (!state.historyIndex.length) {
      return [
        el(doc, "div", { class: "rl-empty" }, [
          el(doc, "strong", { text: "还没有跑过的接力记录" }),
          el(doc, "p", { text: "最近 20 次任务接力会自动保存下来，重启之后也能随时回来查看每一步结果和对应对话。" }),
        ]),
      ];
    }

    return [
      el(doc, "div", { class: "rl-history-list" }, state.historyIndex.map(item => {
        const meta = RUN_STATUS_META[item.status] || RUN_STATUS_META.stopped;
        const isLive = Boolean(state.activeRun?.id === item.id && state.activeController);
        return el(doc, "div", { class: "rl-history-card" }, [
          el(doc, "div", { class: "rl-history-top" }, [
            el(doc, "div", { class: "rl-step-left" }, [
              el(doc, "strong", { text: item.templateName }),
              el(doc, "span", { class: `rl-pill ${meta.tone}`, text: meta.label }),
              el(doc, "span", { class: "rl-pill", text: `${item.completedCount}/${item.stageCount} 阶段` }),
              item.durationMs > 0 ? el(doc, "span", { class: "rl-pill", text: formatDuration(item.durationMs) }) : null,
            ]),
            el(doc, "span", { class: "rl-subtitle", text: formatDateTime(item.startedAt) }),
          ]),
          el(doc, "div", { style: "font-size:12.5px", text: item.goal }),
          item.cwd ? el(doc, "div", { class: "rl-subtitle", text: `目录：${item.cwd}` }) : null,
          el(doc, "div", { class: "rl-head-actions" }, [
            el(doc, "button", {
              type: "button",
              class: "rl-btn mini primary",
              text: "查看详情",
              onClick: async () => {
                await loadRunDetail(item.id);
                state.viewingRunId = item.id;
                state.activeTab = "runner";
                notify("all");
              },
            }),
            el(doc, "button", {
              type: "button",
              class: "rl-btn mini",
              text: "再用这个目标跑一次",
              onClick: () => {
                if (state.templates.some(t => t.id === item.templateId)) {
                  selectTemplate(item.templateId);
                }
                state.draftGoal = item.goal;
                if (item.cwd) state.draftCwd = item.cwd;
                state.activeTab = "builder";
                persistDraft();
                notify("all");
              },
            }),
            el(doc, "button", {
              type: "button",
              class: "rl-btn mini danger",
              disabled: isLive,
              text: "删除",
              onClick: () => void deleteHistoryRun(item.id),
            }),
          ]),
        ]);
      })),
    ];
  }

  function renderMainArea(element) {
    const doc = element.ownerDocument;
    const host = doc.createElement("div");
    host.style.cssText = "display:flex;flex-direction:column;flex:1 1 auto;min-width:0;min-height:0;height:100%";
    host.classList.add("ekdp-relay-host");
    const style = doc.createElement("style");
    style.textContent = SHARED_CSS;
    const shell = doc.createElement("div");
    shell.className = "rl-shell ekdp-p-root";
    host.append(style, shell);
    element.append(host);
    surfaceHosts.add(host);
    applyThemeToHost(host);

    const draw = (scope = "all") => {
      if (scope === "runner" && state.activeTab === "builder") return;
      if (scope === "env" && state.activeTab === "builder") {
        const focused = host.contains(doc.activeElement) ? doc.activeElement : null;
        if (focused && (focused.tagName === "INPUT" || focused.tagName === "TEXTAREA")) return;
      }

      const activeRun = state.activeRun;
      const isLive = Boolean(activeRun && state.activeController && (activeRun.status === "running" || activeRun.status === "waiting_gate"));

      const head = el(doc, "header", { class: "rl-head" }, [
        el(doc, "div", { class: "rl-head-main" }, [
          el(doc, "div", { class: "rl-head-title-row" }, [
            makeSvg(doc, RELAY_ICON, 16),
            el(doc, "h2", { class: "rl-title", text: "任务接力" }),
            isLive
              ? el(doc, "span", { class: `rl-pill ${activeRun.status === "waiting_gate" ? "warn" : "accent"}` }, [
                  activeRun.status === "running" ? el(doc, "span", { class: "rl-pulse" }) : null,
                  activeRun.status === "waiting_gate" ? "已暂停，等你确认" : `运行中 ${activeRun.currentStageIndex + 1}/${activeRun.stages.length}`,
                ])
              : el(doc, "span", { class: "rl-pill", text: `${state.models.length} 个可用模型` }),
          ]),
          el(doc, "p", {
            class: "rl-subtitle",
            text: "把任务拆成 2–4 步按顺序交给不同模型接着做，自动交接上下文，关键步骤可先停下来等你确认。",
          }),
        ]),
        el(doc, "div", { class: "rl-head-actions" }, [
          el(doc, "button", {
            type: "button",
            class: `rl-btn${state.guideDismissed ? "" : " quiet"}`,
            "aria-pressed": String(!state.guideDismissed),
            onClick: () => {
              state.activeTab = "builder";
              setGuideDismissed(!state.guideDismissed);
            },
          }, [makeSvg(doc, HELP_ICON, 13), state.guideDismissed ? "使用说明" : "收起说明"]),
          el(doc, "button", {
            type: "button",
            class: "rl-btn",
            onClick: () => void refreshEnvironment(),
          }, [makeSvg(doc, REFRESH_ICON, 13), "刷新模型"]),
          el(doc, "button", {
            type: "button",
            class: "rl-btn quiet",
            onClick: () => closeMainArea(),
          }, [makeSvg(doc, BACK_ICON, 13), "返回聊天"]),
        ]),
      ]);

      const tabs = el(doc, "nav", { class: "rl-tabs", role: "tablist" }, [
        el(doc, "button", {
          type: "button",
          class: "rl-tab",
          role: "tab",
          "aria-selected": state.activeTab === "builder" ? "true" : "false",
          onClick: () => {
            state.activeTab = "builder";
            notify("all");
          },
        }, ["发起接力", el(doc, "span", { class: "rl-badge", text: String(state.templates.length) })]),
        el(doc, "button", {
          type: "button",
          class: "rl-tab",
          role: "tab",
          "aria-selected": state.activeTab === "runner" ? "true" : "false",
          onClick: () => {
            state.activeTab = "runner";
            notify("all");
          },
        }, [
          "运行监控",
          isLive
            ? el(doc, "span", {
                class: `rl-badge ${activeRun.status === "waiting_gate" ? "warn" : "accent"}`,
                text: activeRun.status === "waiting_gate" ? "待确认" : "运行中",
              })
            : null,
        ]),
        el(doc, "button", {
          type: "button",
          class: "rl-tab",
          role: "tab",
          "aria-selected": state.activeTab === "history" ? "true" : "false",
          onClick: () => {
            state.activeTab = "history";
            notify("all");
          },
        }, ["历史记录", el(doc, "span", { class: "rl-badge", text: String(state.historyIndex.length) })]),
      ]);

      const bodyItems = [];
      if (state.error) {
        bodyItems.push(el(doc, "div", { class: "rl-banner error", role: "alert" }, [
          el(doc, "span", { text: state.error }),
          el(doc, "button", {
            type: "button",
            class: "rl-btn mini quiet",
            text: "关闭",
            onClick: () => {
              state.error = "";
              notify("all");
            },
          }),
        ]));
      }
      if (state.notice) {
        bodyItems.push(el(doc, "div", { class: "rl-banner ok" }, [
          el(doc, "span", { text: state.notice }),
          el(doc, "button", {
            type: "button",
            class: "rl-btn mini quiet",
            text: "关闭",
            onClick: () => {
              state.notice = "";
              notify("all");
            },
          }),
        ]));
      }

      if (state.loading) {
        bodyItems.push(el(doc, "div", { class: "rl-banner", text: "正在加载接力流程与历史记录…" }));
      } else if (state.activeTab === "builder") {
        bodyItems.push(...renderBuilderView(doc));
      } else if (state.activeTab === "runner") {
        bodyItems.push(...renderRunnerView(doc));
      } else {
        bodyItems.push(...renderHistoryView(doc));
      }

      shell.replaceChildren(
        head,
        tabs,
        el(doc, "div", { class: "rl-body" }, [
          el(doc, "div", { class: "rl-body-inner" }, bodyItems),
        ]),
      );
    };

    surfaceDraws.add(draw);
    draw("all");
    void refreshEnvironment();

    return () => {
      surfaceDraws.delete(draw);
      surfaceHosts.delete(host);
      host.remove();
    };
  }

  function renderRightPanel(element) {
    const doc = element.ownerDocument;
    const host = doc.createElement("div");
    host.style.cssText = "display:flex;flex-direction:column;flex:1 1 auto;min-width:0;min-height:0;height:100%";
    host.classList.add("ekdp-relay-host");
    const style = doc.createElement("style");
    style.textContent = SHARED_CSS;
    const shell = doc.createElement("div");
    shell.className = "rl-shell ekdp-p-root compact";
    host.append(style, shell);
    element.append(host);
    surfaceHosts.add(host);
    applyThemeToHost(host);

    const draw = (scope = "all") => {
      if (scope === "env") {
        const focused = host.contains(doc.activeElement) ? doc.activeElement : null;
        if (focused && (focused.tagName === "INPUT" || focused.tagName === "TEXTAREA")) return;
      }

      const activeRun = state.activeRun;
      const isLive = Boolean(activeRun && state.activeController && (activeRun.status === "running" || activeRun.status === "waiting_gate"));
      const viewed = getViewedRun();

      const head = el(doc, "header", { class: "rl-head" }, [
        el(doc, "div", { class: "rl-head-title-row" }, [
          makeSvg(doc, RELAY_ICON, 15),
          el(doc, "h2", { class: "rl-title", text: "任务接力" }),
        ]),
        el(doc, "div", { class: "rl-head-actions" }, [
          el(doc, "button", {
            type: "button",
            class: "rl-btn",
            text: "展开完整页",
            onClick: () => openMainArea("builder"),
          }),
        ]),
      ]);

      const bodyItems = [];
      if (state.error) {
        bodyItems.push(el(doc, "div", { class: "rl-banner error", role: "alert", text: state.error }));
      }
      if (!state.guideDismissed && !isLive) {
        bodyItems.push(el(doc, "div", { class: "rl-compact-guide" }, [
          el(doc, "span", { text: "怎么用：选一条流程 → 写下任务目标 → 点启动。AI 会按顺序跑完每步并自动把上步结论交给下一步。" }),
          el(doc, "button", {
            type: "button",
            class: "rl-btn mini quiet rl-guide-close",
            "aria-label": "关闭引导提示",
            onClick: () => setGuideDismissed(true),
          }, [makeSvg(doc, CLOSE_ICON, 12)]),
        ]));
      }

      if (viewed && (isLive || viewed.status === "waiting_gate" || viewed.status === "interrupted")) {
        const meta = RUN_STATUS_META[viewed.status] || RUN_STATUS_META.stopped;
        bodyItems.push(el(doc, "section", { class: "rl-section" }, [
          el(doc, "div", { class: "rl-section-head" }, [
            el(doc, "div", { class: "rl-step-left" }, [
              el(doc, "strong", { text: viewed.templateName }),
              el(doc, "span", { class: `rl-pill ${meta.tone}`, text: meta.label }),
            ]),
            el(doc, "button", {
              type: "button",
              class: "rl-btn mini",
              text: "展开监控",
              onClick: () => {
                state.viewingRunId = viewed.id;
                openMainArea("runner");
              },
            }),
          ]),
          el(doc, "div", { class: "rl-subtitle", text: truncateText(viewed.goal, 120) }),
          viewed.status === "waiting_gate" && viewed.gateMessage
            ? el(doc, "div", { class: "rl-banner warn", text: viewed.gateMessage })
            : null,
          renderRunControls(doc, viewed, { compact: true }),
          renderStageTimeline(doc, viewed, { compact: true }),
        ]));
      }

      const quickTpl = state.templates.find(t => t.id === state.rightQuickTemplateId) || state.templates[0];
      const activeIdForQuick = ctx.sessions?.activeId?.() || ctx.activeSessionId?.() || state.activeSessionId || "";
      const quickCwd = resolveSessionCwd(activeIdForQuick) || state.draftCwd;
      bodyItems.push(el(doc, "section", { class: "rl-section" }, [
        el(doc, "div", { class: "rl-section-head" }, [
          el(doc, "h3", { class: "rl-section-title", text: "快速发起接力" }),
          el(doc, "span", { class: "rl-pill", text: `${quickTpl?.stages?.length || 0} 步` }),
        ]),
        el(doc, "label", { class: "rl-field" }, [
          el(doc, "span", { class: "rl-label", text: "选择流程" }),
          el(doc, "select", {
            class: "rl-select",
            value: quickTpl?.id || "",
            onChange: e => {
              state.rightQuickTemplateId = e.target.value;
              persistDraft();
              notify("all");
            },
          }, state.templates.map(t => el(doc, "option", { value: t.id, text: `${t.name}（${t.stages.length} 步）` }))),
        ]),
        quickTpl ? renderTemplateChainPreview(doc, quickTpl.stages) : null,
        el(doc, "label", { class: "rl-field" }, [
          el(doc, "span", { class: "rl-label" }, [
            "任务目标",
            el(doc, "button", {
              type: "button",
              class: "rl-btn mini quiet",
              onClick: () => {
                const match = EXAMPLE_GOALS.find(ex => ex.templateId === quickTpl?.id) || EXAMPLE_GOALS[0];
                state.rightQuickGoal = match.goal;
                state.error = "";
                notify("all");
              },
            }, [makeSvg(doc, SPARKLE_ICON, 11), "填个示例"]),
          ]),
          el(doc, "textarea", {
            class: "rl-textarea",
            style: "min-height:66px",
            value: state.rightQuickGoal,
            placeholder: "写下想让 AI 按步骤完成的任务目标…",
            onInput: e => {
              state.rightQuickGoal = e.target.value;
            },
          }),
        ]),
        quickCwd
          ? el(doc, "div", { class: "rl-cwd-hint", title: quickCwd, text: `目录：${shortDirLabel(quickCwd)}` })
          : null,
        el(doc, "div", { class: "rl-head-actions" }, [
          el(doc, "button", {
            type: "button",
            class: "rl-btn primary",
            disabled: isLive,
            onClick: () => {
              const goal = state.rightQuickGoal.trim();
              if (!goal) {
                state.error = "请先写下任务目标（或点上方「填个示例」体验）。";
                notify("all");
                return;
              }
              const activeId = ctx.sessions?.activeId?.() || ctx.activeSessionId?.() || state.activeSessionId || "";
              const cwd = resolveSessionCwd(activeId) || state.draftCwd;
              state.draftGoal = goal;
              state.rightQuickGoal = "";
              startNewRelay(quickTpl, goal, cwd, activeId);
            },
          }, [makeSvg(doc, PLAY_ICON, 12), isLive ? "已有接力运行中" : "开始接力"]),
          el(doc, "button", {
            type: "button",
            class: "rl-btn quiet",
            text: "配每步模型",
            onClick: () => {
              if (quickTpl) selectTemplate(quickTpl.id);
              if (state.rightQuickGoal.trim()) state.draftGoal = state.rightQuickGoal.trim();
              openMainArea("builder");
            },
          }),
        ]),
      ]));

      const recent = state.historyIndex.slice(0, 5);
      bodyItems.push(el(doc, "section", { class: "rl-section" }, [
        el(doc, "div", { class: "rl-section-head" }, [
          el(doc, "h3", { class: "rl-section-title", text: "最近接力记录" }),
          state.historyIndex.length > 0
            ? el(doc, "button", {
                type: "button",
                class: "rl-btn mini quiet",
                text: `全部 (${state.historyIndex.length})`,
                onClick: () => openMainArea("history"),
              })
            : null,
        ]),
        recent.length
          ? el(doc, "div", { class: "rl-history-list" }, recent.map(item => {
              const meta = RUN_STATUS_META[item.status] || RUN_STATUS_META.stopped;
              return el(doc, "div", { class: "rl-history-card" }, [
                el(doc, "div", { class: "rl-history-top" }, [
                  el(doc, "strong", { style: "font-size:12px", text: item.templateName }),
                  el(doc, "span", { class: `rl-pill ${meta.tone}`, text: meta.label }),
                ]),
                el(doc, "div", { class: "rl-subtitle", text: truncateText(item.goal, 84) }),
                el(doc, "div", { class: "rl-head-actions" }, [
                  el(doc, "span", { class: "rl-subtitle", text: `${formatDateTime(item.startedAt)} · ${item.completedCount}/${item.stageCount}` }),
                  el(doc, "button", {
                    type: "button",
                    class: "rl-btn mini",
                    style: "margin-left:auto",
                    text: "详情",
                    onClick: async () => {
                      await loadRunDetail(item.id);
                      state.viewingRunId = item.id;
                      openMainArea("runner");
                    },
                  }),
                ]),
              ]);
            }))
          : el(doc, "div", { class: "rl-subtitle", text: "暂无历史记录。" }),
      ]));

      shell.replaceChildren(head, el(doc, "div", { class: "rl-body" }, bodyItems));
    };

    surfaceDraws.add(draw);
    draw("all");
    void refreshEnvironment();

    return () => {
      surfaceDraws.delete(draw);
      surfaceHosts.delete(host);
      host.remove();
    };
  }

  let mainHostEl = null;
  function applyThemeToHost(host, theme = ctx.ui?.theme?.()) {
    const scheme = theme?.scheme === "dark" ? "dark" : "light";
    host.dataset.ekdpScheme = scheme;
    host.dataset.colorScheme = scheme;
  }

  const themeSub = ctx.ui?.onThemeChange?.(theme => {
    for (const host of surfaceHosts) applyThemeToHost(host, theme);
  });

  function closeMainArea() {
    if (!mainHandle) return;
    const handle = mainHandle;
    mainHandle = null;
    mainHostEl = null;
    try {
      handle.dispose();
    } catch {}
  }

  function openMainArea(initialTab) {
    if (disposed) return;
    if (initialTab) state.activeTab = initialTab;
    if (!ctx.mainArea) return;
    if (mainHandle && mainHostEl && mainHostEl.isConnected === false) {
      mainHandle = null;
      mainHostEl = null;
    }
    if (!mainHandle) {
      mainHandle = ctx.mainArea.mount({
        mode: "page",
        render: element => {
          mainHostEl = element;
          const cleanup = renderMainArea(element);
          return () => {
            if (mainHostEl === element) {
              mainHostEl = null;
              mainHandle = null;
            }
            cleanup();
          };
        },
      });
    } else {
      notify("all");
    }
    void refreshEnvironment();
  }

  function openRightPanel() {
    if (disposed) return;
    state.activeSessionId = ctx.sessions?.activeId?.() || ctx.activeSessionId?.() || state.activeSessionId;
    if (panelHandle) {
      panelHandle.open();
      notify("all");
      void refreshEnvironment();
    } else {
      openMainArea("builder");
    }
  }

  const onActiveSessionChange = () => {
    const nextId = ctx.sessions?.activeId?.() || ctx.activeSessionId?.() || "";
    const changed = Boolean(nextId && nextId !== state.activeSessionId);
    state.activeSessionId = nextId;
    if (changed && state.activeTab !== "runner") {
      closeMainArea();
    }
    notify("env");
  };
  const onAttachChanged = () => {
    void refreshEnvironment();
  };

  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("ekd:active-session", onActiveSessionChange);
    window.addEventListener("ekd:attach-changed", onAttachChanged);
  }

  if (ctx.sidebarNav) {
    ctx.sidebarNav.add({
      id: "relay-nav",
      title: "任务接力",
      icon: RELAY_ICON,
      open: () => openMainArea(),
    });
  }

  if (ctx.rightPanel) {
    panelHandle = ctx.rightPanel.mount({
      title: "任务接力",
      render: renderRightPanel,
    });
  }

  if (ctx.entry) {
    ctx.entry.add({
      id: "relay-panel",
      title: "任务接力",
      icon: RELAY_ICON,
      open: () => openRightPanel(),
    });
  }

  if (ctx.commands?.register) {
    void ctx.commands.register("kimicode-plus.relay.open", {
      title: "打开任务接力",
      run: () => {
        openMainArea();
        return { opened: true };
      },
    }).catch(err => {
      ctx.log?.("warn", `注册命令 kimicode-plus.relay.open 失败：${errorText(err)}`);
    });
  }

  void hydrateFromStorage();
  void refreshEnvironment();

  ctx.onDispose(() => {
    disposed = true;
    state.stopRequested = true;
    if (elapsedTimer) {
      clearInterval(elapsedTimer);
      elapsedTimer = null;
    }
    if (state.activeController) {
      state.activeController.abort("dispose");
      void state.activeController.cleanupAll();
      state.activeController = null;
    }
    themeSub?.dispose?.();
    if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("ekd:active-session", onActiveSessionChange);
      window.removeEventListener("ekd:attach-changed", onAttachChanged);
    }
    closeMainArea();
    if (panelHandle) {
      try {
        panelHandle.dispose();
      } catch {}
      panelHandle = null;
    }
    surfaceDraws.clear();
    surfaceHosts.clear();
  });

  return { status: "active" };
}

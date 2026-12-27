import { formatTokenSize } from "./token-size.js";

export const KNOWN_CAPABILITIES = [
  { key: "image_in", label: "图片输入", short: "图片" },
  { key: "video_in", label: "视频输入", short: "视频" },
  { key: "tool_use", label: "工具调用", short: "工具" },
];

export const THINKING_MODES = [
  { key: "none", label: "关闭", hint: "不声明思考能力，也不发送思考力度" },
  { key: "toggle", label: "可切换", hint: "声明 thinking 能力，按思考力度决定本次请求是否思考" },
  { key: "always", label: "始终思考", hint: "声明 always_thinking，每次请求均启用思考" },
];

export const STANDARD_EFFORTS = ["low", "medium", "high", "xhigh", "max"];

function cleanEfforts(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || trimmed.toLowerCase() === "no" || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function splitModelKey(rawKey) {
  const text = String(rawKey ?? "").trim();
  const slash = text.indexOf("/");
  if (slash <= 0 || slash === text.length - 1) return { provider: "", model: text };
  return { provider: text.slice(0, slash), model: text.slice(slash + 1) };
}

export function extractModelItems(response) {
  if (Array.isArray(response)) return response;
  if (response && Array.isArray(response.items)) return response.items;
  return [];
}

export function readOptionalPositiveInt(obj, ...keys) {
  if (!obj || typeof obj !== "object") return undefined;
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;
    const val = obj[key];
    if (val === null) return null;
    if (typeof val === "number" && Number.isSafeInteger(val) && val > 0) return val;
  }
  return undefined;
}

export function normalizeModelItem(raw, knownOutputs = null) {
  const id = String(raw?.id ?? "").trim();
  const split = splitModelKey(id);
  const provider = String(raw?.provider ?? "").trim() || split.provider;
  let modelId = String(raw?.model ?? "").trim() || split.model || id;
  if (provider && modelId.startsWith(`${provider}/`) && id !== `${provider}/${modelId}`) {
    modelId = modelId.slice(provider.length + 1);
  }
  const qualifiedKey = provider ? `${provider}/${modelId}` : (id || modelId);
  const name = String(raw?.name ?? raw?.display_name ?? raw?.displayName ?? "").trim() || modelId || id;

  const rawCaps = Array.isArray(raw?.capabilities) ? raw.capabilities.filter(v => typeof v === "string" && v.trim()) : [];
  const capSet = new Set(rawCaps.map(v => v.trim()));
  const knownCapKeys = new Set(KNOWN_CAPABILITIES.map(c => c.key));
  const knownCaps = KNOWN_CAPABILITIES.map(c => c.key).filter(k => capSet.has(k));
  const customCaps = [...capSet].filter(k => !knownCapKeys.has(k) && k !== "thinking" && k !== "always_thinking");

  const supportEfforts = cleanEfforts(raw?.support_efforts ?? raw?.supportEfforts);
  // Some older model lists only signalled reasoning via this flag. Keep it read-only.
  const legacyThinking = (raw?.adaptive_thinking ?? raw?.adaptiveThinking) === true;
  const thinking = capSet.has("always_thinking")
    ? "always"
    : (capSet.has("thinking") || legacyThinking || supportEfforts.length > 0 ? "toggle" : "none");

  const rawDefaultEffort = raw?.default_effort ?? raw?.defaultEffort;
  const defaultEffort = thinking !== "none" && typeof rawDefaultEffort === "string" ? rawDefaultEffort.trim() : "";
  const rawOffEffort = raw?.off_effort ?? raw?.offEffort;
  const offEffort = typeof rawOffEffort === "string" ? rawOffEffort.trim() : "";

  const maxContextRaw = Number(raw?.max_context_size ?? raw?.maxContextSize ?? 0);
  const maxContextSize = Number.isSafeInteger(maxContextRaw) && maxContextRaw > 0 ? maxContextRaw : 0;

  let maxOutputSize = readOptionalPositiveInt(raw, "max_output_size", "maxOutputSize");
  if (maxOutputSize === undefined && !raw?.revision && knownOutputs && knownOutputs.has(qualifiedKey)) {
    maxOutputSize = knownOutputs.get(qualifiedKey);
  }

  const managed = provider.startsWith("managed:");
  const rawReadonly = typeof raw?.readonly === "boolean" ? raw.readonly : false;
  const rawReadonlyReason = typeof raw?.readonlyReason === "string"
    ? raw.readonlyReason.trim()
    : (typeof raw?.readonly_reason === "string" ? raw.readonly_reason.trim() : "");
  const readonly = managed || !provider || rawReadonly;
  const readonlyReason = !readonly
    ? ""
    : (rawReadonlyReason || (managed
      ? "内置订阅供应商由官方托管，模型能力与输出上限为只读。"
      : (!provider
        ? "该模型缺少所属供应商信息，无法直接写入配置。"
        : "该模型由官方托管或来自内置目录（api.json），当前为只读。")));
  const revision = typeof raw?.revision === "string" ? raw.revision.trim() : undefined;

  return {
    id: id || qualifiedKey,
    qualifiedKey,
    provider,
    modelId,
    name,
    knownCaps,
    customCaps,
    thinking,
    supportEfforts: thinking === "none" ? [] : supportEfforts,
    defaultEffort,
    offEffort,
    maxContextSize,
    maxOutputSize,
    managed,
    readonly,
    readonlyReason,
    revision,
  };
}

export function summarizeModelCapabilities(model, managed) {
  if (!model) return managed ? "只读" : "未保存";
  const parts = [];
  for (const cap of KNOWN_CAPABILITIES) {
    if (model.knownCaps.includes(cap.key)) parts.push(cap.short);
  }
  if (model.thinking === "always") parts.push("始终思考");
  else if (model.thinking === "toggle") parts.push("思考");
  if (model.customCaps.length) parts.push(`其他 ${model.customCaps.length} 项`);
  if (!parts.length) parts.push("默认");
  if (model.maxContextSize > 0) parts.push(formatTokenSize(model.maxContextSize));
  if (typeof model.maxOutputSize === "number" && model.maxOutputSize > 0) {
    parts.push(`输出 ${formatTokenSize(model.maxOutputSize)}`);
  }
  return parts.join(" · ");
}

export function hasCustomModelConfig(model) {
  if (!model) return false;
  return model.knownCaps.length > 0
    || model.thinking !== "none"
    || model.supportEfforts.length > 0
    || (typeof model.maxOutputSize === "number" && model.maxOutputSize > 0);
}

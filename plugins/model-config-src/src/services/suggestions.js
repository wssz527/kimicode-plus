import { KNOWN_CAPABILITIES, STANDARD_EFFORTS } from "../model/models.js";
import { formatTokenSize, MAX_SAFE_TOKENS, parseTokenSize } from "../model/token-size.js";
import { sameList } from "../model/draft.js";

function normalizeThinkingMode(raw, fallbackAlways = false) {
  if (raw === "none" || raw === "toggle" || raw === "always") return raw;
  if (typeof raw === "boolean") {
    if (!raw) return "none";
    return fallbackAlways ? "always" : "toggle";
  }
  return "";
}

function cleanEfforts(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    const val = String(item ?? "").trim();
    if (val && val.toLowerCase() !== "no" && !seen.has(val)) {
      seen.add(val);
      out.push(val);
    }
  }
  return out;
}

export function applySuggestionToDraft(model, draft, suggestion, officialMatch) {
  const applied = [];
  let skippedOutput = false;
  const effectiveOfficial = officialMatch
    && officialMatch !== model
    && !(officialMatch.qualifiedKey && officialMatch.qualifiedKey === model?.qualifiedKey)
    ? officialMatch
    : null;
  const hasPublic = Boolean(suggestion && typeof suggestion === "object" && Object.keys(suggestion).length > 0);
  const fromOfficial = Boolean(
    effectiveOfficial
    && (effectiveOfficial.thinking !== "none" || effectiveOfficial.knownCaps.length > 0),
  );

  for (const cap of KNOWN_CAPABILITIES) {
    if (hasPublic && typeof suggestion[cap.key] === "boolean") {
      if (suggestion[cap.key]) draft.caps.add(cap.key);
      else draft.caps.delete(cap.key);
      applied.push(cap.short);
    } else if (effectiveOfficial && effectiveOfficial.knownCaps.includes(cap.key)) {
      draft.caps.add(cap.key);
      applied.push(cap.short);
    }
  }

  const suggestedThinking = hasPublic
    ? normalizeThinkingMode(suggestion.thinking, effectiveOfficial?.thinking === "always")
    : "";
  if (suggestedThinking) {
    draft.thinking = suggestedThinking;
    applied.push("思考模式");
  } else if (effectiveOfficial && effectiveOfficial.thinking !== "none") {
    draft.thinking = effectiveOfficial.thinking;
    applied.push("思考模式");
  }

  if (draft.thinking !== "toggle") {
    draft.adaptiveThinking = false;
  } else if (hasPublic && typeof suggestion.adaptive_thinking === "boolean") {
    draft.adaptiveThinking = suggestion.adaptive_thinking;
    if (suggestion.adaptive_thinking) applied.push("自适应思考");
  } else if (effectiveOfficial?.adaptiveThinking) {
    draft.adaptiveThinking = true;
  }

  const suggestedEfforts = hasPublic ? cleanEfforts(suggestion.support_efforts) : [];
  if (draft.thinking !== "none" && suggestedEfforts.length) {
    draft.efforts = new Set(suggestedEfforts);
    applied.push(`思考强度 ${suggestedEfforts.join("/")}`);
  } else if (draft.thinking !== "none" && effectiveOfficial?.supportEfforts?.length) {
    draft.efforts = new Set(effectiveOfficial.supportEfforts);
  }

  const suggestedContext = Number(suggestion?.max_context_size);
  if (Number.isSafeInteger(suggestedContext) && suggestedContext > 0 && suggestedContext <= MAX_SAFE_TOKENS) {
    draft.contextText = formatTokenSize(suggestedContext);
    applied.push(`上下文 ${formatTokenSize(suggestedContext)}`);
  }

  const parsedCurrentContext = parseTokenSize(draft.contextText).value ?? model.maxContextSize;
  const suggestedOutput = Number(suggestion?.max_output_size);
  if (Number.isSafeInteger(suggestedOutput) && suggestedOutput > 0 && suggestedOutput <= MAX_SAFE_TOKENS) {
    if (parsedCurrentContext > 0 && suggestedOutput > parsedCurrentContext) {
      skippedOutput = true;
    } else {
      draft.outputText = formatTokenSize(suggestedOutput);
      draft.outputTouched = true;
      draft.outputCleared = false;
      applied.push(`最大输出 ${formatTokenSize(suggestedOutput)}`);
    }
  }

  const sources = [];
  if (hasPublic) sources.push(suggestion._sourceLabel || "models.dev 公共模型目录");
  if (fromOfficial) sources.push("官方模型目录");

  return {
    applied,
    skippedOutput,
    sourceLabel: sources.join("、"),
  };
}

export function buildCatalogBackfillEdit(model, suggestion, { overwriteManual = true } = {}) {
  if (!model || !suggestion || typeof suggestion !== "object") return {};
  const edit = {};

  const currentCaps = KNOWN_CAPABILITIES.map(c => c.key).filter(k => model.knownCaps.includes(k));
  const nextCapSet = new Set(currentCaps);
  for (const cap of KNOWN_CAPABILITIES) {
    if (typeof suggestion[cap.key] === "boolean") {
      if (suggestion[cap.key]) nextCapSet.add(cap.key);
      else if (overwriteManual) nextCapSet.delete(cap.key);
    }
  }
  const nextCaps = KNOWN_CAPABILITIES.map(c => c.key).filter(k => nextCapSet.has(k));
  if (!sameList(nextCaps, currentCaps)) {
    edit.capabilities = nextCaps;
  }

  const targetThinking = normalizeThinkingMode(suggestion.thinking, model.thinking === "always");
  const effectiveThinking = (overwriteManual || model.thinking === "none") && targetThinking
    ? targetThinking
    : model.thinking;
  if (effectiveThinking && effectiveThinking !== model.thinking) {
    edit.thinking = effectiveThinking;
  }

  if (effectiveThinking === "toggle" && typeof suggestion.adaptive_thinking === "boolean") {
    if ((overwriteManual || !model.adaptiveThinking) && suggestion.adaptive_thinking !== model.adaptiveThinking) {
      edit.adaptive_thinking = suggestion.adaptive_thinking;
    }
  }

  const suggestedEfforts = cleanEfforts(suggestion.support_efforts);
  if (effectiveThinking !== "none" && suggestedEfforts.length) {
    const order = [...new Set([...STANDARD_EFFORTS, ...suggestedEfforts])];
    const nextEfforts = order.filter(e => suggestedEfforts.includes(e));
    if ((overwriteManual || !model.supportEfforts?.length) && !sameList(nextEfforts, model.supportEfforts ?? [])) {
      edit.support_efforts = nextEfforts;
    }
  }

  let targetContext = model.maxContextSize || 0;
  const suggestedContext = Number(suggestion.max_context_size);
  if (Number.isSafeInteger(suggestedContext) && suggestedContext > 0 && suggestedContext <= MAX_SAFE_TOKENS) {
    if (overwriteManual || targetContext <= 0) {
      targetContext = suggestedContext;
      if (targetContext !== model.maxContextSize) {
        edit.max_context_size = targetContext;
      }
    }
  }

  const suggestedOutput = Number(suggestion.max_output_size);
  if (Number.isSafeInteger(suggestedOutput) && suggestedOutput > 0 && suggestedOutput <= MAX_SAFE_TOKENS && (targetContext <= 0 || suggestedOutput <= targetContext)) {
    if ((overwriteManual || typeof model.maxOutputSize !== "number") && suggestedOutput !== model.maxOutputSize) {
      edit.max_output_size = suggestedOutput;
    }
  } else if (typeof model.maxOutputSize === "number" && targetContext > 0 && model.maxOutputSize > targetContext) {
    edit.max_output_size = null;
  }

  return edit;
}

export function suggestionToPendingEdit(suggestion) {
  if (!suggestion || typeof suggestion !== "object") return {};
  const edit = {};
  const caps = [];
  let hasBoolCap = false;
  for (const cap of KNOWN_CAPABILITIES) {
    if (typeof suggestion[cap.key] === "boolean") {
      hasBoolCap = true;
      if (suggestion[cap.key]) caps.push(cap.key);
    }
  }
  if (hasBoolCap) edit.capabilities = caps;
  const thinking = normalizeThinkingMode(suggestion.thinking, false);
  if (thinking) edit.thinking = thinking;
  if (thinking === "toggle" && typeof suggestion.adaptive_thinking === "boolean") {
    edit.adaptive_thinking = suggestion.adaptive_thinking;
  }
  const efforts = cleanEfforts(suggestion.support_efforts);
  if (thinking !== "none" && efforts.length) {
    edit.support_efforts = efforts;
  }
  if (typeof suggestion.default_effort === "string" && suggestion.default_effort.trim() && thinking !== "none") {
    edit.default_effort = suggestion.default_effort.trim();
  }
  const ctxSize = Number(suggestion.max_context_size);
  if (Number.isSafeInteger(ctxSize) && ctxSize > 0 && ctxSize <= MAX_SAFE_TOKENS) {
    edit.max_context_size = ctxSize;
  }
  const outSize = Number(suggestion.max_output_size);
  if (Number.isSafeInteger(outSize) && outSize > 0 && outSize <= MAX_SAFE_TOKENS && (!edit.max_context_size || outSize <= edit.max_context_size)) {
    edit.max_output_size = outSize;
  }
  return edit;
}

export function formatSuggestionSummary(suggestion) {
  if (!suggestion || typeof suggestion !== "object") return "无能力数据";
  const parts = [];
  const ctxSize = Number(suggestion.max_context_size);
  if (Number.isSafeInteger(ctxSize) && ctxSize > 0) parts.push(`上下文 ${formatTokenSize(ctxSize)}`);
  const outSize = Number(suggestion.max_output_size);
  if (Number.isSafeInteger(outSize) && outSize > 0) parts.push(`输出 ${formatTokenSize(outSize)}`);
  for (const cap of KNOWN_CAPABILITIES) {
    if (suggestion[cap.key] === true) parts.push(cap.short);
  }
  const thinking = normalizeThinkingMode(suggestion.thinking, false);
  const efforts = cleanEfforts(suggestion.support_efforts);
  if (thinking === "always") {
    parts.push(efforts.length ? `始终思考（${efforts.join("·")}）` : "始终思考");
  } else if (thinking === "toggle") {
    parts.push(efforts.length ? `思考（可切换 / ${efforts.join("·")}）` : "思考（可切换）");
  }
  return parts.length ? parts.join(" · ") : "基础文本模型";
}

export function formatCatalogFreshness(status) {
  if (!status || typeof status !== "object") return "模型库 · 待同步";
  if (status.refreshing) return "模型库更新中…";
  const count = Number(status.modelCount) || 0;
  const ts = status.checkedAt || status.retrievedAt;
  if (!ts) return count ? `模型库 ${count} 项` : "模型库 · 待同步";
  const parsed = Date.parse(ts);
  if (!Number.isFinite(parsed)) return count ? `模型库 · ${count} 项` : "模型库已缓存";
  const diffMin = Math.max(0, Math.floor((Date.now() - parsed) / 60_000));
  let age = "刚刚更新";
  if (diffMin >= 1440) age = `${Math.floor(diffMin / 1440)}天前`;
  else if (diffMin >= 60) age = `${Math.floor(diffMin / 60)}小时前`;
  else if (diffMin >= 1) age = `${diffMin}分钟前`;
  return count ? `模型库 ${count} 项 · ${age}` : `模型库 · ${age}`;
}

export async function loadModelSuggestion(core, model, signal) {
  let baseSuggestion = null;
  if (model?.provider && model?.qualifiedKey) {
    const response = await core.request("providers.modelSuggestion", {
      providerId: model.provider,
      model: model.qualifiedKey,
    }, { signal });
    if (response?.suggestion && Object.keys(response.suggestion).length > 0) {
      baseSuggestion = response.suggestion;
    }
  }
  const needsSmart = !baseSuggestion || (baseSuggestion.thinking === true && !Array.isArray(baseSuggestion.support_efforts));
  if (needsSmart) {
    try {
      const smart = await core.request("providers.resolveModelPreview", {
        providerId: model?.provider || "",
        modelId: model?.modelId || "",
      }, { signal });
      if (smart?.match?.suggestion && Object.keys(smart.match.suggestion).length > 0) {
        return {
          ...baseSuggestion,
          ...smart.match.suggestion,
          _sourceLabel: smart.match.sourceLabel || "多源公共模型库",
        };
      }
    } catch {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    }
  }
  return baseSuggestion ?? {};
}

export async function loadCatalogSuggestions(core, providerId, models, signal, connection = null) {
  const bareIds = models.map(k => (providerId && k.startsWith(`${providerId}/`) ? k.slice(providerId.length + 1) : k));
  const out = {};
  if (providerId) {
    const response = await core.request("providers.modelSuggestion", { providerId, models }, { signal });
    const legacy = response?.suggestions ?? {};
    for (const [key, value] of Object.entries(legacy)) {
      if (value && typeof value === "object" && Object.keys(value).length > 0) {
        out[key] = value;
      }
    }
  }
  const missingIds = bareIds.filter(id => !out[id] && !(providerId && out[`${providerId}/${id}`]));
  if (missingIds.length > 0) {
    try {
      const smart = await core.request("providers.resolveModelPreview", {
        providerId: providerId || "",
        baseUrl: connection?.baseUrl || "",
        protocol: connection?.type || "",
        models: missingIds,
      }, { signal });
      if (smart?.matches && typeof smart.matches === "object") {
        for (const [id, candidate] of Object.entries(smart.matches)) {
          if (candidate?.suggestion && Object.keys(candidate.suggestion).length > 0) {
            out[id] = {
              ...candidate.suggestion,
              _sourceLabel: candidate.sourceLabel || "多源公共模型库",
              _displayName: candidate.displayName || "",
            };
          }
        }
      }
    } catch {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    }
  }
  return out;
}

export async function loadModelPreviewCandidates(core, { providerId, baseUrl, protocol, modelId }, signal) {
  const response = await core.request("providers.resolveModelPreview", {
    providerId: providerId || "",
    baseUrl: baseUrl || "",
    protocol: protocol || "",
    modelId: String(modelId ?? "").trim(),
  }, { signal });
  const candidates = Array.isArray(response?.candidates) ? response.candidates : [];
  return {
    match: response?.match ?? candidates[0] ?? null,
    candidates,
    catalogStatus: response?.catalogStatus ?? null,
  };
}

export async function discoverUpstreamModels(core, { providerId, type, baseUrl, apiKey }, signal) {
  return core.request("providers.discoverModels", {
    providerId: providerId || "",
    type: type || "",
    baseUrl: baseUrl || "",
    apiKey: apiKey || "",
  }, { signal });
}

export async function loadCatalogStatus(core, signal) {
  return core.request("providers.catalogStatus", {}, { signal });
}

export async function refreshPublicCatalog(core, signal) {
  return core.request("providers.catalogRefresh", {}, { signal });
}

export function describeSuggestion(applied, comparison) {
  const source = applied.sourceLabel || "models.dev 公共模型目录";
  const details = comparison.length ? comparison.join("；") : "建议与当前值一致";
  const limits = applied.skippedOutput ? "。建议的输出上限高于上下文，仍使用原值" : "";
  return `来源：${source}。${details}${limits}。`;
}

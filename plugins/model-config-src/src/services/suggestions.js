import { KNOWN_CAPABILITIES } from "../model/models.js";
import { formatTokenSize, MAX_SAFE_TOKENS, parseTokenSize } from "../model/token-size.js";
import { sameList } from "../model/draft.js";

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

  if (hasPublic && typeof suggestion.thinking === "boolean") {
    draft.thinking = suggestion.thinking
      ? (effectiveOfficial?.thinking === "always" ? "always" : "toggle")
      : "none";
    applied.push("思考模式");
  } else if (effectiveOfficial && effectiveOfficial.thinking !== "none") {
    draft.thinking = effectiveOfficial.thinking;
    applied.push("思考模式");
  }

  if (draft.thinking !== "toggle") {
    draft.adaptiveThinking = false;
  } else if (effectiveOfficial?.adaptiveThinking) {
    draft.adaptiveThinking = true;
  }
  if (draft.thinking !== "none" && effectiveOfficial?.supportEfforts?.length) {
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
  if (hasPublic) sources.push("models.dev 公共模型目录");
  if (fromOfficial) sources.push("官方模型目录");

  return {
    applied,
    skippedOutput,
    sourceLabel: sources.join("、"),
  };
}

export function buildCatalogBackfillEdit(model, suggestion) {
  if (!model || !suggestion || typeof suggestion !== "object") return {};
  const edit = {};

  const currentCaps = KNOWN_CAPABILITIES.map(c => c.key).filter(k => model.knownCaps.includes(k));
  const nextCapSet = new Set(currentCaps);
  for (const cap of KNOWN_CAPABILITIES) {
    if (typeof suggestion[cap.key] === "boolean") {
      if (suggestion[cap.key]) nextCapSet.add(cap.key);
      else nextCapSet.delete(cap.key);
    }
  }
  const nextCaps = KNOWN_CAPABILITIES.map(c => c.key).filter(k => nextCapSet.has(k));
  if (!sameList(nextCaps, currentCaps)) {
    edit.capabilities = nextCaps;
  }

  if (typeof suggestion.thinking === "boolean") {
    const targetThinking = suggestion.thinking
      ? (model.thinking === "always" ? "always" : "toggle")
      : "none";
    if (targetThinking !== model.thinking) {
      edit.thinking = targetThinking;
    }
  }

  let targetContext = model.maxContextSize || 0;
  const suggestedContext = Number(suggestion.max_context_size);
  if (Number.isSafeInteger(suggestedContext) && suggestedContext > 0 && suggestedContext <= MAX_SAFE_TOKENS) {
    targetContext = suggestedContext;
    if (targetContext !== model.maxContextSize) {
      edit.max_context_size = targetContext;
    }
  }

  const suggestedOutput = Number(suggestion.max_output_size);
  if (Number.isSafeInteger(suggestedOutput) && suggestedOutput > 0 && suggestedOutput <= MAX_SAFE_TOKENS && (targetContext <= 0 || suggestedOutput <= targetContext)) {
    if (suggestedOutput !== model.maxOutputSize) {
      edit.max_output_size = suggestedOutput;
    }
  } else if (typeof model.maxOutputSize === "number" && targetContext > 0 && model.maxOutputSize > targetContext) {
    edit.max_output_size = null;
  }

  return edit;
}

export async function loadModelSuggestion(core, model, signal) {
  const response = await core.request("providers.modelSuggestion", {
    providerId: model.provider,
    model: model.qualifiedKey,
  }, { signal });
  return response?.suggestion;
}

export async function loadCatalogSuggestions(core, providerId, models, signal) {
  const response = await core.request("providers.modelSuggestion", { providerId, models }, { signal });
  return response?.suggestions ?? {};
}

export function describeSuggestion(applied, comparison) {
  const source = applied.sourceLabel || "models.dev 公共模型目录";
  const details = comparison.length ? comparison.join("；") : "建议与当前值一致";
  const limits = applied.skippedOutput ? "。建议的输出上限高于上下文，仍使用原值" : "";
  return `来源：${source}。${details}${limits}。`;
}

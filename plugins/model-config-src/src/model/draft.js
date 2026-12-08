import { KNOWN_CAPABILITIES, STANDARD_EFFORTS } from "./models.js";
import { formatTokenSize, parseTokenSize } from "./token-size.js";

export function createDraftFromModel(model) {
  return {
    caps: new Set(model.knownCaps),
    thinking: model.thinking,
    adaptiveThinking: model.thinking === "toggle" ? model.adaptiveThinking : false,
    efforts: new Set(model.supportEfforts),
    contextText: model.maxContextSize > 0 ? formatTokenSize(model.maxContextSize) : "",
    outputText: typeof model.maxOutputSize === "number" && model.maxOutputSize > 0 ? formatTokenSize(model.maxOutputSize) : "",
    outputTouched: false,
    outputCleared: false,
    suggestNote: "",
  };
}

export function sameList(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function computeDraftPatch(model, draft) {
  const edit = {};
  const errors = { context: "", output: "" };

  const nextCaps = KNOWN_CAPABILITIES.map(c => c.key).filter(k => draft.caps.has(k));
  if (!sameList(nextCaps, model.knownCaps)) {
    edit.capabilities = nextCaps;
  }

  if (draft.thinking !== model.thinking) {
    edit.thinking = draft.thinking;
  }

  if (draft.thinking === "toggle") {
    const nextAdaptive = Boolean(draft.adaptiveThinking);
    if (nextAdaptive !== model.adaptiveThinking || (model.thinking !== "toggle" && nextAdaptive)) {
      edit.adaptive_thinking = nextAdaptive;
    }
  }

  const effortOrder = [...new Set([...STANDARD_EFFORTS, ...model.supportEfforts, ...draft.efforts])];
  const nextEfforts = effortOrder.filter(e => draft.efforts.has(e));
  if (draft.thinking !== "none" && (nextEfforts.length !== model.supportEfforts.length
    || model.supportEfforts.some(effort => !draft.efforts.has(effort)))) {
    edit.support_efforts = nextEfforts;
  }

  const baseContextText = model.maxContextSize > 0 ? formatTokenSize(model.maxContextSize) : "";
  const contextText = draft.contextText.trim();
  const contextTextChanged = contextText !== baseContextText;
  let effectiveContext = model.maxContextSize;

  if (contextTextChanged) {
    const parsedContext = parseTokenSize(contextText);
    if (parsedContext.error || parsedContext.value === null) {
      errors.context = parsedContext.error || "上下文窗口必须为正整数。";
    } else {
      effectiveContext = parsedContext.value;
      if (parsedContext.value !== model.maxContextSize) {
        edit.max_context_size = parsedContext.value;
      }
    }
  }

  let effectiveOutput = model.maxOutputSize;
  const outputText = draft.outputText.trim();

  if (draft.outputTouched) {
    if (draft.outputCleared || !outputText) {
      effectiveOutput = null;
      if (draft.outputCleared || typeof model.maxOutputSize === "number") {
        edit.max_output_size = null;
      }
    } else {
      const parsedOutput = parseTokenSize(outputText);
      if (parsedOutput.error) {
        errors.output = parsedOutput.error;
      } else if (parsedOutput.value !== null) {
        effectiveOutput = parsedOutput.value;
        if (effectiveContext > 0 && parsedOutput.value > effectiveContext) {
          errors.output = "最大输出上限不能超过上下文窗口。";
        } else if (parsedOutput.value !== model.maxOutputSize) {
          edit.max_output_size = parsedOutput.value;
        }
      }
    }
  } else if (
    edit.max_context_size !== undefined
    && typeof model.maxOutputSize === "number"
    && model.maxOutputSize > effectiveContext
  ) {
    errors.output = "当前最大输出上限高于新上下文窗口，请同时调整或清除最大输出上限。";
  }

  const hasError = Boolean(errors.context || errors.output);
  const hasChanges = Object.keys(edit).length > 0;
  const dirty = hasChanges || hasError;

  return {
    edit,
    errors,
    hasError,
    hasChanges,
    dirty,
    effectiveContext,
    effectiveOutput,
  };
}

export function batchTemplate(draft) {
  const edit = {
    capabilities: KNOWN_CAPABILITIES.map(cap => cap.key).filter(key => draft.caps.has(key)),
    thinking: draft.thinking,
  };
  if (draft.thinking === "toggle") edit.adaptive_thinking = Boolean(draft.adaptiveThinking);
  if (draft.thinking !== "none") edit.support_efforts = [...draft.efforts];
  return { edit, errors: { context: "", output: "" }, hasError: false, hasChanges: true, dirty: false };
}

export function describeChanges(model, edit) {
  const caps = values => KNOWN_CAPABILITIES.filter(cap => values.includes(cap.key)).map(cap => cap.short).join("、") || "无";
  const modes = { none: "关闭", toggle: "可切换", always: "始终思考" };
  const switchText = value => value ? "开启" : "关闭";
  const count = value => value === null ? "默认" : value ? `${value.toLocaleString("zh-CN")} Token` : "未知";
  const efforts = values => values.join("、") || "未指定";
  const fields = {
    capabilities: ["输入与工具", model?.knownCaps, caps],
    thinking: ["思考模式", model?.thinking, value => modes[value]],
    adaptive_thinking: ["自适应思考", model?.adaptiveThinking, switchText],
    support_efforts: ["思考强度", model?.supportEfforts, efforts],
    max_context_size: ["上下文上限", model?.maxContextSize, count],
    max_output_size: ["输出上限", model?.maxOutputSize, count],
  };
  return Object.keys(edit).map(key => {
    const [label, previous, format] = fields[key];
    const next = format(edit[key]);
    return model ? `${label} ${previous === undefined ? "未知" : format(previous)} → ${next}` : `${label} ${next}`;
  });
}

export function describeReadback(model) {
  const context = model.maxContextSize ? `${model.maxContextSize.toLocaleString("zh-CN")} Token` : "未知";
  const output = typeof model.maxOutputSize === "number"
    ? `${model.maxOutputSize.toLocaleString("zh-CN")} Token`
    : model.maxOutputSize === null ? "模型默认值" : "未知";
  const capabilities = KNOWN_CAPABILITIES.filter(cap => model.knownCaps.includes(cap.key)).map(cap => cap.short).join("、") || "无";
  const mode = { none: "关闭", toggle: "可切换", always: "始终思考" }[model.thinking];
  const adaptive = model.thinking === "toggle" ? `，自适应${model.adaptiveThinking ? "开启" : "关闭"}` : "";
  const efforts = model.supportEfforts.length ? `，思考强度 ${model.supportEfforts.join("、")}` : "";
  return `读回：上下文 ${context}，输出上限 ${output}，输入与工具 ${capabilities}，思考${mode}${adaptive}${efforts}。下次使用此模型对话时采用这些设置。`;
}

import { KNOWN_CAPABILITIES, STANDARD_EFFORTS } from "./models.js";
import { formatTokenSize, parseTokenSize } from "./token-size.js";

export function createDraftFromModel(model) {
  return {
    caps: new Set(model.knownCaps),
    thinking: model.thinking,
    efforts: new Set(model.supportEfforts),
    offEffortText: model.offEffort || "",
    offEffortTouched: false,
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
  const errors = { context: "", output: "", offEffort: "" };

  const nextCaps = KNOWN_CAPABILITIES.map(c => c.key).filter(k => draft.caps.has(k));
  if (!sameList(nextCaps, model.knownCaps)) {
    edit.capabilities = nextCaps;
  }

  if (draft.thinking !== model.thinking) {
    edit.thinking = draft.thinking;
  }

  if (draft.thinking === "none") {
    if (model.supportEfforts.length > 0) {
      edit.support_efforts = [];
    }
  } else {
    const effortOrder = [...new Set([...model.supportEfforts, ...STANDARD_EFFORTS, ...draft.efforts])];
    const nextEfforts = effortOrder.filter(e => draft.efforts.has(e));
    if (!sameList(nextEfforts, model.supportEfforts)) {
      edit.support_efforts = nextEfforts;
    }
  }

  const baseOffEffort = String(model.offEffort ?? "").trim();
  const nextOffEffort = String(draft.offEffortText ?? "").trim();
  if (draft.offEffortTouched || nextOffEffort !== baseOffEffort) {
    if (!nextOffEffort) {
      if (baseOffEffort) {
        errors.offEffort = "官方接口不支持清空已有的关闭档位（off_effort），请填入非空值或恢复原值。";
      }
    } else if (nextOffEffort !== baseOffEffort) {
      edit.off_effort = nextOffEffort;
    }
  }

  const baseContextText = model.maxContextSize > 0 ? formatTokenSize(model.maxContextSize) : "";
  const contextText = draft.contextText.trim();
  const contextTextChanged = contextText !== baseContextText;
  let effectiveContext = model.maxContextSize;

  if (contextTextChanged) {
    const parsedContext = parseTokenSize(contextText);
    if (parsedContext.error || parsedContext.value === null
      || !Number.isSafeInteger(parsedContext.value) || parsedContext.value <= 0) {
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
        if (!Number.isSafeInteger(parsedOutput.value) || parsedOutput.value <= 0) {
          errors.output = "最大输出上限必须为正整数。";
        } else {
          effectiveOutput = parsedOutput.value;
          if (effectiveContext > 0 && parsedOutput.value > effectiveContext) {
            errors.output = "最大输出上限不能超过上下文窗口。";
          } else if (parsedOutput.value !== model.maxOutputSize) {
            edit.max_output_size = parsedOutput.value;
          }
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

  const hasError = Boolean(errors.context || errors.output || errors.offEffort);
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
  if (draft.thinking === "none") edit.support_efforts = [];
  else edit.support_efforts = [...draft.efforts];
  const offEffort = String(draft.offEffortText ?? "").trim();
  if (draft.offEffortTouched && offEffort) edit.off_effort = offEffort;
  return { edit, errors: { context: "", output: "", offEffort: "" }, hasError: false, hasChanges: true, dirty: false };
}

export function describeChanges(model, edit) {
  const caps = values => KNOWN_CAPABILITIES.filter(cap => values.includes(cap.key)).map(cap => cap.short).join("、") || "无";
  const modes = { none: "关闭", toggle: "可切换", always: "始终思考" };
  const count = value => value === null ? "默认" : value ? `${value.toLocaleString("zh-CN")} Token` : "未知";
  const efforts = values => values.join("、") || "未指定";
  const effortText = value => value || "未设置";
  const fields = {
    capabilities: ["输入与工具", model?.knownCaps, caps],
    thinking: ["思考模式", model?.thinking, value => modes[value]],
    support_efforts: ["思考强度", model?.supportEfforts, efforts],
    off_effort: ["关闭档位", model?.offEffort, effortText],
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
  const efforts = model.supportEfforts.length ? `，思考强度 ${model.supportEfforts.join("、")}` : "";
  const defaultEffort = model.defaultEffort ? `，默认档位 ${model.defaultEffort}` : "";
  const offEffort = model.offEffort ? `，关闭档位 ${model.offEffort}` : "";
  return `读回：上下文 ${context}，输出上限 ${output}，输入与工具 ${capabilities}，思考${mode}${efforts}${defaultEffort}${offEffort}。下次使用此模型对话时采用这些设置。`;
}

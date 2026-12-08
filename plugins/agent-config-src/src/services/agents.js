import { nextRowId } from "../ui/shared.js";
import { readTimeoutMs, timeoutSecondsText } from "../model/timeout.js";

export function errorMessage(cause) {
  if (!cause) return "未知错误";
  if (typeof cause === "string") return cause;
  if (typeof cause.message === "string" && cause.message.trim()) return cause.message.trim();
  return String(cause);
}

export function isConflictError(cause) {
  if (!cause || typeof cause !== "object") {
    return typeof cause === "string" && (/\b409\b/.test(cause) || /AGENT_CONFIG_CONFLICT|冲突|版本.*不一致|已更新|revision/i.test(cause));
  }
  if (cause.status === 409) return true;
  if (typeof cause.code === "string" && /AGENT_CONFIG_CONFLICT|CONFLICT|REVISION|STALE/i.test(cause.code)) return true;
  if (typeof cause.message === "string") {
    if (/\b409\b/.test(cause.message) || /AGENT_CONFIG_CONFLICT|冲突|版本.*不一致|已被其他操作更新|revision/i.test(cause.message)) {
      return true;
    }
  }
  if (cause.cause && cause.cause !== cause) {
    return isConflictError(cause.cause);
  }
  return false;
}


const NORMALIZED_POOL = Symbol("normalizedPool");
const NORMALIZED_RULES = Symbol("normalizedRules");

export function clonePlainValue(value) {
  if (Array.isArray(value)) return value.map(clonePlainValue);
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = clonePlainValue(v);
    return out;
  }
  return value;
}

export function cloneRuleRow(rule) {
  return {
    ...rule,
    rest: clonePlainValue(rule?.rest && typeof rule.rest === "object" && !Array.isArray(rule.rest) ? rule.rest : {}),
  };
}

export function normalizePoolResponse(raw) {
  if (raw && typeof raw === "object" && raw[NORMALIZED_POOL] === true) {
    const result = {
      revision: raw.revision,
      entries: Array.isArray(raw.entries) ? raw.entries.map((item) => ({ ...item })) : [],
      defaultModel: raw.defaultModel,
      timeoutText: raw.timeoutText,
      stepsText: raw.stepsText,
      readbackMatched: raw.readbackMatched,
    };
    Object.defineProperty(result, NORMALIZED_POOL, { value: true });
    return result;
  }
  const data = raw && typeof raw === "object" ? raw : {};
  const entries = [];
  if (Array.isArray(data.entries)) {
    for (const item of data.entries) {
      if (!item || typeof item !== "object") continue;
      const key = typeof item.key === "string" ? item.key.trim() : "";
      const desc = typeof item.desc === "string"
        ? item.desc
        : (typeof item.description === "string" ? item.description : "");
      if (key || desc) {
        entries.push({ id: nextRowId("pool"), key, desc });
      }
    }
  }
  const timeoutMs = readTimeoutMs(data);
  const stepsNum = Number(data.maxStepsPerTurn);
  const result = {
    revision: typeof data.revision === "string" ? data.revision : (data.revision != null ? String(data.revision) : ""),
    entries,
    defaultModel: typeof data.defaultModel === "string" ? data.defaultModel.trim() : "",
    timeoutText: timeoutSecondsText(timeoutMs),
    stepsText: Number.isFinite(stepsNum) && stepsNum > 0 ? String(Math.round(stepsNum)) : "",
    readbackMatched: data.readbackMatched !== false,
  };
  Object.defineProperty(result, NORMALIZED_POOL, { value: true });
  return result;
}

export function normalizeRulesResponse(raw) {
  if (raw && typeof raw === "object" && raw[NORMALIZED_RULES] === true) {
    const result = {
      revision: raw.revision,
      rules: Array.isArray(raw.rules) ? raw.rules.map(cloneRuleRow) : [],
      dangerousCommandGuard: raw.dangerousCommandGuard,
      readbackMatched: raw.readbackMatched,
    };
    Object.defineProperty(result, NORMALIZED_RULES, { value: true });
    return result;
  }
  const data = raw && typeof raw === "object" ? raw : {};
  const rules = [];
  if (Array.isArray(data.rules)) {
    for (const item of data.rules) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const rest = clonePlainValue(item);
      delete rest.decision;
      delete rest.scope;
      delete rest.pattern;
      delete rest.reason;
      rules.push({
        id: nextRowId("rule"),
        decision: typeof item.decision === "string" && item.decision ? item.decision : "ask",
        scope: typeof item.scope === "string" && item.scope ? item.scope : "user",
        pattern: typeof item.pattern === "string" ? item.pattern : "",
        reason: typeof item.reason === "string" ? item.reason : "",
        rest,
      });
    }
  }
  const result = {
    revision: typeof data.revision === "string" ? data.revision : (data.revision != null ? String(data.revision) : ""),
    rules,
    dangerousCommandGuard: Boolean(data.dangerousCommandGuard),
    readbackMatched: data.readbackMatched !== false,
  };
  Object.defineProperty(result, NORMALIZED_RULES, { value: true });
  return result;
}

export function readModels(ctx, options) {
  return typeof ctx.models?.list === "function"
    ? ctx.models.list(undefined, options)
    : ctx.core.request("models.list", undefined, options);
}

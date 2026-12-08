import { nextId } from "./identity.js";
import { STEPS_MIN, STEPS_MAX } from "./limits.js";
import { isWindowsPath, normalizeDirectoryPath } from "./path-match.js";
import { readTimeoutMs as resolvePoolTimeoutMs, timeoutRange, MIN_TIMEOUT_MS, MAX_TIMEOUT_MS } from "./timeout.js";
import { canonicalJSON, normalizeRuleItem, serializeRuleForApi, validateRulePattern } from "./rules.js";
import { resolveEffectiveDefaultModel } from "../../../agent-config-src/src/model/models.js";

export function parseOptionalPositiveInt(raw) {
  if (raw === null || raw === undefined || raw === "") return null;
  let num;
  if (typeof raw === "number") {
    num = raw;
  } else {
    const trimmed = String(raw).trim();
    if (!/^\d+$/.test(trimmed)) return null;
    num = Number(trimmed);
  }
  if (!Number.isFinite(num) || !Number.isInteger(num) || num <= 0) return null;
  return num;
}

export function secondsToTimeoutMinutes(timeoutSeconds) {
  const seconds = Number(timeoutSeconds);
  return seconds > 0 && Number.isFinite(seconds) ? seconds / 60 : null;
}

export function normalizePoolEntries(rawEntries) {
  if (!Array.isArray(rawEntries)) return [];
  const out = [];
  for (const item of rawEntries) {
    if (!item || typeof item !== "object") continue;
    const key = typeof item.key === "string" ? item.key.trim() : "";
    const desc = typeof item.desc === "string"
      ? item.desc.trim()
      : (typeof item.description === "string" ? item.description.trim() : "");
    if (key || desc) {
      out.push({ key, desc });
    }
  }
  return out;
}

export function resolvePoolTimeoutWrite(pool) {
  if (pool?.clearTimeout === true) return { clearTimeout: true };
  const value = resolvePoolTimeoutMs(pool);
  return value >= MIN_TIMEOUT_MS && value <= MAX_TIMEOUT_MS ? { timeoutMs: value } : null;
}

export function normalizeProfile(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const rawPool = src.agentPool && typeof src.agentPool === "object" ? src.agentPool : {};
  const entries = normalizePoolEntries(rawPool.entries);
  const timeoutMs = resolvePoolTimeoutMs(rawPool);
  const maxSteps = parseOptionalPositiveInt(rawPool.maxSteps ?? rawPool.maxStepsPerTurn);
  const rules = Array.isArray(src.rules)
    ? src.rules.map(normalizeRuleItem).filter(Boolean)
    : [];
  const now = Date.now();
  return {
    id: typeof src.id === "string" && src.id.trim() ? src.id.trim() : nextId("profile"),
    name: typeof src.name === "string" ? src.name.trim() : "",
    note: typeof src.note === "string" ? src.note.trim() : "",
    directory: typeof src.directory === "string" ? src.directory.trim() : "",
    matchMode: src.matchMode === "exact" ? "exact" : "prefix",
    applyDefaultModel: Boolean(src.applyDefaultModel),
    defaultModel: typeof src.defaultModel === "string" ? src.defaultModel.trim() : "",
    applyAgentPool: Boolean(src.applyAgentPool),
    agentPool: {
      entries,
      defaultModel: typeof rawPool.defaultModel === "string" ? rawPool.defaultModel.trim() : "",
      timeoutMs: timeoutMs || null,
      ...(rawPool.clearTimeout === true ? { clearTimeout: true } : {}),
      ...(rawPool.clearMaxSteps === true ? { clearMaxSteps: true } : {}),
      maxSteps,
    },
    applyRules: Boolean(src.applyRules),
    dangerousCommandGuard: typeof src.dangerousCommandGuard === "boolean" ? src.dangerousCommandGuard : true,
    rules,
    createdAt: Number.isFinite(Number(src.createdAt)) && Number(src.createdAt) > 0 ? Number(src.createdAt) : now,
    updatedAt: Number.isFinite(Number(src.updatedAt)) && Number(src.updatedAt) > 0 ? Number(src.updatedAt) : now,
  };
}

export function validateProfile(profile) {
  const errors = [];
  if (!String(profile?.name ?? "").trim()) {
    errors.push("预设名称不能为空。");
  }
  const dir = String(profile?.directory ?? "").trim();
  if (!dir) {
    errors.push("请填写或选择绑定的项目目录路径。");
  } else if ((!dir.startsWith("/") && !isWindowsPath(dir)) || !normalizeDirectoryPath(dir)) {
    errors.push("绑定目录必须是绝对路径（例如 /Users/... 或 C:\\...）。");
  }
  if (!profile?.applyDefaultModel && !profile?.applyAgentPool && !profile?.applyRules) {
    errors.push("请至少勾选一项要套用的配置（默认模型、子代理模型池或权限规则）。");
  }
  if (profile?.applyDefaultModel && !String(profile?.defaultModel ?? "").trim()) {
    errors.push("已启用默认模型，请选择或填写目标模型。");
  }
  if (profile?.applyAgentPool) {
    const entries = Array.isArray(profile?.agentPool?.entries) ? profile.agentPool.entries : [];
    const seen = new Set();
    for (let i = 0; i < entries.length; i += 1) {
      const key = String(entries[i]?.key ?? "").trim();
      if (!key) {
        errors.push(`子代理模型池第 ${i + 1} 行未选择模型。`);
      } else if (seen.has(key)) {
        errors.push(`子代理模型池存在重复模型：${key}。`);
      } else {
        seen.add(key);
      }
    }
    const pool = profile.agentPool;
    const precision = pool?.timeoutMs ?? pool?.timeout_ms;
    const rawTimeout = precision ?? pool?.timeoutSeconds ?? pool?.timeoutMinutes;
    if (pool?.timeoutError || (rawTimeout != null && rawTimeout !== "" && !pool?.clearTimeout && !resolvePoolTimeoutWrite(pool))) {
      errors.push(pool?.timeoutError || `子代理超时范围为 ${timeoutRange}。`);
    }
    const rawSteps = profile?.agentPool?.maxSteps;
    if (rawSteps !== null && rawSteps !== undefined && rawSteps !== "") {
      const n = Number(rawSteps);
      if (!Number.isFinite(n) || !Number.isInteger(n) || n < STEPS_MIN || n > STEPS_MAX) {
        errors.push(`单轮最大步数需填写 ${STEPS_MIN}–${STEPS_MAX} 之间的整数，或留空表示不修改。`);
      }
    }
  }
  if (profile?.applyRules) {
    const rules = Array.isArray(profile?.rules) ? profile.rules : [];
    for (let i = 0; i < rules.length; i += 1) {
      const issue = validateRulePattern(rules[i]?.pattern);
      if (issue) {
        errors.push(`权限规则第 ${i + 1} 行：${issue}`);
      }
    }
  }
  return errors;
}

function effectivePoolEntryPair(entry) {
  const key = String(entry?.key ?? "").trim();
  const desc = String(entry?.desc ?? "").trim() || key;
  return { key, desc };
}

export function sameEffectivePoolEntries(a, b) {
  const left = (Array.isArray(a) ? a : []).map(effectivePoolEntryPair).filter(item => item.key);
  const right = (Array.isArray(b) ? b : []).map(effectivePoolEntryPair).filter(item => item.key);
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i += 1) {
    if (left[i].key !== right[i].key || left[i].desc !== right[i].desc) return false;
  }
  return true;
}

export function buildAgentPoolSetPayload(profile, revision) {
  const pool = profile?.agentPool || {};
  const cleaned = normalizePoolEntries(pool.entries).filter(e => e.key);
  const isClearing = cleaned.length === 0;
  const payload = isClearing
    ? { revision: String(revision ?? ""), clearPool: true, entries: [] }
    : {
      revision: String(revision ?? ""),
      clearPool: false,
      entries: cleaned,
      defaultModel: resolveEffectiveDefaultModel(cleaned, pool.defaultModel),
    };
  const timeoutWrite = resolvePoolTimeoutWrite(pool);
  if (timeoutWrite) {
    if (timeoutWrite.clearTimeout) payload.clearTimeout = true;
    else if (timeoutWrite.timeoutMs !== undefined) payload.timeoutMs = timeoutWrite.timeoutMs;
  }
  if (pool.clearMaxSteps === true) {
    payload.clearMaxSteps = true;
  } else {
    const maxSteps = parseOptionalPositiveInt(pool.maxSteps);
    if (maxSteps !== null) {
      payload.maxStepsPerTurn = Math.max(STEPS_MIN, Math.min(STEPS_MAX, maxSteps));
    }
  }
  return payload;
}

// 回退目标必须完整可回放：凡勾选回退的域，其原值与写入返回的最新 revision
// 都必须真实存在。缺失即拒绝破坏性覆写，绝不用默填 false / 旧 revision 谎报成功。
export function validateRollbackTarget(rollbackTarget) {
  const missing = [];
  if (!rollbackTarget || typeof rollbackTarget !== "object") {
    return { ok: false, missing: ["回退快照不存在"] };
  }
  if (rollbackTarget.applyDefaultModel && typeof rollbackTarget.defaultModel !== "string") {
    missing.push("默认模型原值缺失");
  }
  if (rollbackTarget.applyAgentPool) {
    const pool = rollbackTarget.agentPool || {};
    if (!Array.isArray(pool.entries)) missing.push("模型池条目缺失");
    if (typeof pool.defaultModel !== "string") missing.push("模型池默认模型缺失");
    if (typeof pool.expectedRevision !== "string" || !pool.expectedRevision.trim()) {
      missing.push("模型池回退基线 revision 缺失");
    }
  }
  if (rollbackTarget.applyRules) {
    if (!Array.isArray(rollbackTarget.rules)) missing.push("权限规则列表缺失");
    if (typeof rollbackTarget.dangerousCommandGuard !== "boolean") {
      missing.push("危险命令防护原值缺失或未知");
    }
    if (typeof rollbackTarget.rulesExpectedRevision !== "string" || !rollbackTarget.rulesExpectedRevision.trim()) {
      missing.push("权限规则回退基线 revision 缺失");
    }
  }
  return { ok: missing.length === 0, missing };
}

export function buildAgentRulesSetPayload(profile, revision) {
  const serialized = (Array.isArray(profile?.rules) ? profile.rules : []).map(serializeRuleForApi);
  return {
    revision: String(revision ?? ""),
    dangerousCommandGuard: Boolean(profile?.dangerousCommandGuard),
    rules: serialized,
  };
}

export function computeProfileDiff(profile, live) {
  if (!profile || !live) {
    return {
      hasChanges: false,
      changedCount: 0,
      changedLabels: [],
      defaultModel: { enabled: false, changed: false, current: "", target: "" },
      agentPool: {
        enabled: false,
        changed: false,
        entriesChanged: false,
        defaultModelChanged: false,
        timeoutChanged: false,
        stepsChanged: false,
        currentEntries: [],
        targetEntries: [],
        currentDefault: "",
        targetDefault: "",
        currentTimeoutMs: 0,
        targetTimeoutMs: null,
        currentMaxSteps: 0,
        targetMaxSteps: null,
      },
      rules: {
        enabled: false,
        changed: false,
        guardChanged: false,
        rulesChanged: false,
        currentGuard: true,
        targetGuard: true,
        currentRules: [],
        targetRules: [],
        addedCount: 0,
        removedCount: 0,
      },
    };
  }

  const dmEnabled = Boolean(profile.applyDefaultModel) && Boolean(String(profile.defaultModel || "").trim());
  const dmCurrent = live.defaultModel || "";
  const dmTarget = String(profile.defaultModel || "").trim();
  const dmChanged = dmEnabled && dmCurrent !== dmTarget;

  const poolEnabled = Boolean(profile.applyAgentPool);
  const targetEntries = normalizePoolEntries(profile.agentPool?.entries).filter(e => e.key);
  const currentEntries = Array.isArray(live.pool?.entries) ? live.pool.entries : [];
  const targetDefault = targetEntries.length > 0
    ? resolveEffectiveDefaultModel(targetEntries, profile.agentPool?.defaultModel)
    : "";
  const currentDefault = live.pool?.defaultModel || "";
  const timeoutWrite = resolvePoolTimeoutWrite(profile.agentPool);
  const currentTimeoutMs = resolvePoolTimeoutMs(live.pool);
  const targetTimeoutMs = timeoutWrite?.clearTimeout ? 0 : timeoutWrite?.timeoutMs ?? currentTimeoutMs;
  const timeoutChanged = poolEnabled && targetTimeoutMs !== currentTimeoutMs;
  const targetMaxSteps = parseOptionalPositiveInt(profile.agentPool?.maxSteps);
  const currentMaxSteps = Number(live.pool?.maxStepsPerTurn) || 0;

  const entriesChanged = poolEnabled && !sameEffectivePoolEntries(currentEntries, targetEntries);
  const defaultModelChanged = poolEnabled && currentDefault !== targetDefault;
  const stepsChanged = poolEnabled && targetMaxSteps !== null && currentMaxSteps !== targetMaxSteps;
  const poolChanged = entriesChanged || defaultModelChanged || timeoutChanged || stepsChanged;

  const rulesEnabled = Boolean(profile.applyRules);
  const currentGuard = Boolean(live.rules?.dangerousCommandGuard);
  const targetGuard = Boolean(profile.dangerousCommandGuard);
  const currentSerialized = (Array.isArray(live.rules?.rules) ? live.rules.rules : []).map(serializeRuleForApi);
  const targetSerialized = (Array.isArray(profile.rules) ? profile.rules : []).map(serializeRuleForApi);
  const guardChanged = rulesEnabled && currentGuard !== targetGuard;
  const currentSignatures = currentSerialized.map(canonicalJSON);
  const targetSignatures = targetSerialized.map(canonicalJSON);
  const rulesChanged = rulesEnabled && (currentSignatures.length !== targetSignatures.length || currentSignatures.some((signature, i) => signature !== targetSignatures[i]));

  const currentRuleKeys = new Map();
  for (const k of currentSignatures) {
    currentRuleKeys.set(k, (currentRuleKeys.get(k) || 0) + 1);
  }
  const targetRuleKeys = new Map();
  for (const k of targetSignatures) {
    targetRuleKeys.set(k, (targetRuleKeys.get(k) || 0) + 1);
  }
  let addedCount = 0;
  for (const [k, count] of targetRuleKeys.entries()) {
    const cur = currentRuleKeys.get(k) || 0;
    if (count > cur) addedCount += count - cur;
  }
  let removedCount = 0;
  for (const [k, count] of currentRuleKeys.entries()) {
    const tgt = targetRuleKeys.get(k) || 0;
    if (count > tgt) removedCount += count - tgt;
  }

  const changedLabels = [];
  if (dmChanged) changedLabels.push("默认模型");
  if (poolChanged) changedLabels.push("子代理模型池");
  if (guardChanged || rulesChanged) changedLabels.push("权限规则");

  return {
    hasChanges: changedLabels.length > 0,
    changedCount: changedLabels.length,
    changedLabels,
    defaultModel: {
      enabled: dmEnabled,
      changed: dmChanged,
      current: dmCurrent,
      target: dmTarget,
    },
    agentPool: {
      enabled: poolEnabled,
      changed: poolChanged,
      entriesChanged,
      defaultModelChanged,
      timeoutChanged,
      stepsChanged,
      currentEntries,
      targetEntries,
      currentDefault,
      targetDefault,
      currentTimeoutMs,
      targetTimeoutMs,
      currentMaxSteps,
      targetMaxSteps,
    },
    rules: {
      enabled: rulesEnabled,
      changed: guardChanged || rulesChanged,
      guardChanged,
      rulesChanged,
      currentGuard,
      targetGuard,
      currentRules: currentSerialized,
      targetRules: targetSerialized,
      addedCount,
      removedCount,
    },
  };
}

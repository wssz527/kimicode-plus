import { nextId } from "./identity.js";
import { STEPS_MIN, STEPS_MAX } from "./limits.js";
import { isWindowsPath, normalizeDirectoryPath } from "./path-match.js";
import { readTimeoutMs as resolvePoolTimeoutMs, timeoutRange, MIN_TIMEOUT_MS, MAX_TIMEOUT_MS } from "./timeout.js";
import { canonicalJSON, normalizeRuleItem, serializeRuleForApi, validateRulePattern } from "./rules.js";
import { resolveEffectiveDefaultModel } from "../../../build/shared/models.js";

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

export function isPoolV2(pool) {
  return Number(pool?.poolVersion) === 2;
}

export function normalizePoolProviders(rawProviders) {
  if (!Array.isArray(rawProviders)) return [];
  const seen = new Set();
  const out = [];
  for (const item of rawProviders) {
    if (typeof item !== "string") continue;
    const value = item.trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
}

export function samePoolProviders(a, b) {
  const left = normalizePoolProviders(a);
  const right = normalizePoolProviders(b);
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i += 1) {
    if (left[i] !== right[i]) return false;
  }
  return true;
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
    const hasEffort = typeof item.effort === "string";
    const effort = hasEffort ? item.effort.trim() : undefined;
    if (key || desc || (hasEffort && effort)) {
      out.push(hasEffort ? { key, desc, effort } : { key, desc });
    }
  }
  return out;
}

function detectProfilePoolV2(rawPool, hasRawPool) {
  if (!hasRawPool) return true;
  if (Number(rawPool.poolVersion) === 2) return true;
  if (Number(rawPool.poolVersion) === 1) return false;
  if (
    Array.isArray(rawPool.providers)
    || typeof rawPool.followMain === "boolean"
    || typeof rawPool.follow_main === "boolean"
    || typeof rawPool.rule === "string"
    || typeof rawPool.clearPool === "boolean"
  ) {
    return true;
  }
  if (Array.isArray(rawPool.entries) && rawPool.entries.some(e => typeof e?.effort === "string")) {
    return true;
  }
  return false;
}

export function resolvePoolTimeoutWrite(pool) {
  if (pool?.clearTimeout === true) return { clearTimeout: true };
  const value = resolvePoolTimeoutMs(pool);
  return value >= MIN_TIMEOUT_MS && value <= MAX_TIMEOUT_MS ? { timeoutMs: value } : null;
}

export function normalizeProfile(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const hasRawPool = Boolean(src.agentPool && typeof src.agentPool === "object");
  const rawPool = hasRawPool ? src.agentPool : {};
  const applyAgentPool = Boolean(src.applyAgentPool);
  const isV2 = detectProfilePoolV2(rawPool, hasRawPool);
  const clearPool = isV2 && rawPool.clearPool === true;
  const hasRawEntries = Array.isArray(rawPool.entries);
  const normalizedEntries = hasRawEntries
    ? (isV2
      ? normalizePoolEntries(rawPool.entries)
      : normalizePoolEntries(rawPool.entries).map(({ key, desc }) => ({ key, desc })))
    : null;
  const hasExplicitEntries = !clearPool
    && hasRawEntries
    && normalizedEntries.length === rawPool.entries.length && normalizedEntries.every(entry => entry.key);
  const hasProviders = Array.isArray(rawPool.providers);
  const hasFollowMain = typeof rawPool.followMain === "boolean" || typeof rawPool.follow_main === "boolean";
  const followMainRaw = typeof rawPool.followMain === "boolean"
    ? rawPool.followMain
    : rawPool.follow_main;
  const hasRule = typeof rawPool.rule === "string";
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
    applyAgentPool,
    agentPool: isV2
      ? {
        poolVersion: 2,
        ...(clearPool
          ? { clearPool: true }
          : {
            ...(hasExplicitEntries ? { entries: normalizedEntries } : {}),
            ...(hasProviders ? { providers: normalizePoolProviders(rawPool.providers) } : {}),
            ...(hasFollowMain ? { followMain: followMainRaw } : {}),
            ...(hasRule ? { rule: rawPool.rule.trim() } : {}),
          }),
        timeoutMs: timeoutMs || null,
        ...(rawPool.clearTimeout === true ? { clearTimeout: true } : {}),
        ...(rawPool.clearMaxSteps === true ? { clearMaxSteps: true } : {}),
        maxSteps,
      }
      : {
        ...(hasExplicitEntries ? { entries: normalizedEntries } : {}),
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
    const pool = profile.agentPool;
    const isClearingWholePool = isPoolV2(pool) && pool?.clearPool === true;
    if (!isClearingWholePool && pool?.entriesError) {
      errors.push(pool.entriesError);
    }
    const entries = isClearingWholePool ? [] : (Array.isArray(pool?.entries) ? pool.entries : []);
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
    const precision = pool?.timeoutMs ?? pool?.timeout_ms;
    const rawTimeout = precision ?? pool?.timeoutSeconds ?? pool?.timeoutMinutes;
    if (pool?.timeoutError || (rawTimeout != null && rawTimeout !== "" && !pool?.clearTimeout && !resolvePoolTimeoutWrite(pool))) {
      errors.push(pool?.timeoutError || `子代理超时范围为 ${timeoutRange}。`);
    }
    const rawSteps = pool?.maxSteps;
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

function effectivePoolEntry(entry) {
  const key = String(entry?.key ?? "").trim();
  const desc = String(entry?.desc ?? entry?.description ?? "").trim() || key;
  const effort = typeof entry?.effort === "string" ? entry.effort.trim() : "";
  return { key, desc, effort };
}

export function resolveEffectiveTargetEntries(targetEntries, baselineEntries = [], { v2 = true } = {}) {
  const baseEffortByKey = new Map();
  if (v2 && Array.isArray(baselineEntries)) {
    for (const item of baselineEntries) {
      const key = String(item?.key ?? "").trim();
      if (!key) continue;
      const effort = typeof item?.effort === "string" ? item.effort.trim() : "";
      baseEffortByKey.set(key, effort);
    }
  }
  return normalizePoolEntries(targetEntries)
    .filter(item => item.key)
    .map(item => {
      if (!v2) {
        return { key: item.key, desc: item.desc };
      }
      const effort = typeof item.effort === "string"
        ? item.effort
        : (baseEffortByKey.get(item.key) ?? "");
      return { key: item.key, desc: item.desc, effort };
    });
}

export function sameEffectivePoolEntries(a, b) {
  const left = (Array.isArray(a) ? a : []).map(effectivePoolEntry).filter(item => item.key);
  const right = (Array.isArray(b) ? b : []).map(effectivePoolEntry).filter(item => item.key);
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i += 1) {
    if (left[i].key !== right[i].key || left[i].desc !== right[i].desc || left[i].effort !== right[i].effort) {
      return false;
    }
  }
  return true;
}

function resolveLivePool(liveOrOptions) {
  if (!liveOrOptions || typeof liveOrOptions !== "object") return null;
  if (liveOrOptions.pool && typeof liveOrOptions.pool === "object") return liveOrOptions.pool;
  if (liveOrOptions.livePool && typeof liveOrOptions.livePool === "object") return liveOrOptions.livePool;
  return liveOrOptions;
}

export function buildAgentPoolSetPayload(profile, revision, liveOrOptions = null) {
  const pool = profile?.agentPool || {};
  const livePool = resolveLivePool(liveOrOptions);
  const targetV2 = livePool ? isPoolV2(livePool) : true;
  const profileV2 = isPoolV2(pool);

  const timeoutWrite = resolvePoolTimeoutWrite(pool);
  const stepsWrite = pool.clearMaxSteps === true
    ? { clearMaxSteps: true }
    : (() => {
      const maxSteps = parseOptionalPositiveInt(pool.maxSteps);
      return maxSteps !== null
        ? { maxStepsPerTurn: Math.max(STEPS_MIN, Math.min(STEPS_MAX, maxSteps)) }
        : null;
    })();

  const isClearingWholePool = profileV2 && pool.clearPool === true;
  const hasExplicitEntries = !isClearingWholePool && Array.isArray(pool.entries);
  const cleaned = hasExplicitEntries
    ? normalizePoolEntries(pool.entries)
      .filter(e => e.key)
      .map(e => (targetV2 ? e : { key: e.key, desc: e.desc }))
    : [];

  if (hasExplicitEntries && cleaned.length !== pool.entries.length) {
    throw new Error("候选列表不完整，请检查后再套用。");
  }
  let onlyRuntimeLimitsChanged = false;
  let sendTimeout = Boolean(timeoutWrite);
  let sendSteps = Boolean(stepsWrite);

  if (livePool) {
    const currentEntries = normalizePoolEntries(livePool.entries).filter(e => e.key);
    const currentTimeoutMs = resolvePoolTimeoutMs(livePool);
    const targetTimeoutMs = timeoutWrite?.clearTimeout ? 0 : (timeoutWrite?.timeoutMs ?? currentTimeoutMs);
    const timeoutChanged = targetTimeoutMs !== currentTimeoutMs;

    const currentMaxSteps = Number(livePool.maxStepsPerTurn) || 0;
    const stepsChanged = stepsWrite
      ? (stepsWrite.clearMaxSteps ? currentMaxSteps !== 0 : currentMaxSteps !== stepsWrite.maxStepsPerTurn)
      : false;

    if (timeoutChanged || stepsChanged) {
      if (targetV2) {
        const currentProviders = normalizePoolProviders(livePool.providers);
        const currentFollowMain = Boolean(livePool.followMain ?? livePool.follow_main);
        const currentRule = typeof livePool.rule === "string" ? livePool.rule.trim() : "";

        const targetEntries = isClearingWholePool
          ? []
          : (hasExplicitEntries
            ? resolveEffectiveTargetEntries(cleaned, currentEntries, { v2: true })
            : resolveEffectiveTargetEntries(currentEntries, currentEntries, { v2: true }));
        const targetProviders = isClearingWholePool
          ? []
          : (profileV2 && Array.isArray(pool.providers) ? normalizePoolProviders(pool.providers) : currentProviders);
        const targetFollowMain = isClearingWholePool
          ? false
          : (profileV2 && typeof pool.followMain === "boolean" ? pool.followMain : currentFollowMain);
        const targetRule = isClearingWholePool
          ? ""
          : (profileV2 && typeof pool.rule === "string" ? pool.rule.trim() : currentRule);

        const poolConfigChanged = !sameEffectivePoolEntries(currentEntries, targetEntries)
          || !samePoolProviders(currentProviders, targetProviders)
          || currentFollowMain !== targetFollowMain
          || currentRule !== targetRule;

        if (!poolConfigChanged) {
          onlyRuntimeLimitsChanged = true;
          sendTimeout = timeoutChanged;
          sendSteps = stepsChanged;
        }
      } else {
        const currentDefault = typeof livePool.defaultModel === "string" ? livePool.defaultModel.trim() : "";
        const targetEntries = isClearingWholePool
          ? []
          : (hasExplicitEntries ? cleaned : currentEntries);
        const targetDefault = !isClearingWholePool && !hasExplicitEntries
          ? currentDefault
          : (targetEntries.length > 0
            ? resolveEffectiveDefaultModel(targetEntries, profileV2 ? currentDefault : pool.defaultModel)
            : "");
        const poolConfigChanged = !sameEffectivePoolEntries(
          currentEntries.map(({ key, desc }) => ({ key, desc })),
          targetEntries.map(({ key, desc }) => ({ key, desc })),
        ) || currentDefault !== targetDefault;

        if (!poolConfigChanged) {
          onlyRuntimeLimitsChanged = true;
          sendTimeout = timeoutChanged;
          sendSteps = stepsChanged;
        }
      }
    }
  } else if (
    !isClearingWholePool
    && !hasExplicitEntries
    && !(profileV2 && (Array.isArray(pool.providers) || typeof pool.followMain === "boolean" || typeof pool.rule === "string"))
    && (timeoutWrite || stepsWrite)
  ) {
    onlyRuntimeLimitsChanged = true;
  }

  let payload;
  if (onlyRuntimeLimitsChanged) {
    payload = targetV2
      ? { revision: String(revision ?? ""), poolVersion: 2 }
      : { revision: String(revision ?? "") };
  } else if (targetV2) {
    if (isClearingWholePool) {
      payload = {
        revision: String(revision ?? ""),
        poolVersion: 2,
        clearPool: true,
      };
    } else {
      payload = {
        revision: String(revision ?? ""),
        poolVersion: 2,
      };
      if (hasExplicitEntries) {
        payload.entries = cleaned;
      }
      if (profileV2) {
        if (Array.isArray(pool.providers)) {
          payload.providers = normalizePoolProviders(pool.providers);
        }
        if (typeof pool.followMain === "boolean") {
          payload.followMain = pool.followMain;
        }
        if (typeof pool.rule === "string") {
          payload.rule = pool.rule.trim();
        }
      }
    }
  } else if (!isClearingWholePool && !hasExplicitEntries) {
    payload = { revision: String(revision ?? "") };
  } else {
    const isClearing = isClearingWholePool || cleaned.length === 0;
    payload = isClearing
      ? { revision: String(revision ?? ""), clearPool: true, entries: [] }
      : {
        revision: String(revision ?? ""),
        clearPool: false,
        entries: cleaned,
        defaultModel: resolveEffectiveDefaultModel(
          cleaned,
          profileV2 ? (typeof livePool?.defaultModel === "string" ? livePool.defaultModel.trim() : "") : pool.defaultModel,
        ),
      };
  }

  if (sendTimeout && timeoutWrite) {
    if (timeoutWrite.clearTimeout) payload.clearTimeout = true;
    else if (timeoutWrite.timeoutMs !== undefined) payload.timeoutMs = timeoutWrite.timeoutMs;
  }
  if (sendSteps && stepsWrite) {
    if (stepsWrite.clearMaxSteps) payload.clearMaxSteps = true;
    else if (stepsWrite.maxStepsPerTurn !== undefined) payload.maxStepsPerTurn = stepsWrite.maxStepsPerTurn;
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
    if (isPoolV2(pool)) {
      if (!Array.isArray(pool.providers)) missing.push("模型池提供商列表缺失");
      if (typeof pool.followMain !== "boolean") missing.push("模型池跟随主模型原值缺失或未知");
      if (typeof pool.rule !== "string") missing.push("模型池调度规则原值缺失");
    } else if (typeof pool.defaultModel !== "string") {
      missing.push("模型池默认模型缺失");
    }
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
        poolVersion: 2,
        profilePoolVersion: 2,
        clearPool: false,
        entriesSpecified: false,
        providersSpecified: false,
        followMainSpecified: false,
        ruleSpecified: false,
        poolConfigChanged: false,
        entriesChanged: false,
        providersChanged: false,
        followMainChanged: false,
        ruleChanged: false,
        defaultModelChanged: false,
        timeoutChanged: false,
        stepsChanged: false,
        currentEntries: [],
        targetEntries: [],
        currentProviders: [],
        targetProviders: [],
        currentFollowMain: false,
        targetFollowMain: false,
        currentRule: "",
        targetRule: "",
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
  const pool = profile.agentPool || {};
  const livePool = live.pool || {};
  const isLiveV2 = isPoolV2(livePool);
  const isProfileV2 = isPoolV2(pool);
  const isClearingWholePool = isProfileV2 && pool.clearPool === true;
  const entriesSpecified = !isClearingWholePool && Array.isArray(pool.entries);
  const providersSpecified = !isClearingWholePool && isProfileV2 && Array.isArray(pool.providers);
  const followMainSpecified = !isClearingWholePool && isProfileV2 && typeof pool.followMain === "boolean";
  const ruleSpecified = !isClearingWholePool && isProfileV2 && typeof pool.rule === "string";

  const currentEntries = normalizePoolEntries(livePool.entries).filter(e => e.key);
  const targetEntries = isClearingWholePool
    ? []
    : (entriesSpecified
      ? resolveEffectiveTargetEntries(pool.entries, currentEntries, { v2: isLiveV2 })
      : resolveEffectiveTargetEntries(currentEntries, currentEntries, { v2: isLiveV2 }));

  const currentProviders = isLiveV2 ? normalizePoolProviders(livePool.providers) : [];
  const targetProviders = !isLiveV2
    ? []
    : (isClearingWholePool
      ? []
      : (providersSpecified ? normalizePoolProviders(pool.providers) : currentProviders));

  const currentFollowMain = isLiveV2 ? Boolean(livePool.followMain ?? livePool.follow_main) : false;
  const targetFollowMain = !isLiveV2
    ? false
    : (isClearingWholePool
      ? false
      : (followMainSpecified ? pool.followMain : currentFollowMain));

  const currentRule = isLiveV2 && typeof livePool.rule === "string" ? livePool.rule.trim() : "";
  const targetRule = !isLiveV2
    ? ""
    : (isClearingWholePool
      ? ""
      : (ruleSpecified ? pool.rule.trim() : currentRule));

  const currentDefault = isLiveV2 ? "" : (livePool.defaultModel || "");
  const targetDefault = isLiveV2
    ? ""
    : (!isClearingWholePool && !entriesSpecified
      ? currentDefault
      : (targetEntries.length > 0
        ? resolveEffectiveDefaultModel(targetEntries, isProfileV2 ? currentDefault : pool.defaultModel)
        : ""));

  const timeoutWrite = resolvePoolTimeoutWrite(pool);
  const currentTimeoutMs = resolvePoolTimeoutMs(livePool);
  const targetTimeoutMs = timeoutWrite?.clearTimeout ? 0 : timeoutWrite?.timeoutMs ?? currentTimeoutMs;
  const timeoutChanged = poolEnabled && targetTimeoutMs !== currentTimeoutMs;

  const currentMaxSteps = Number(livePool.maxStepsPerTurn) || 0;
  const targetMaxSteps = pool.clearMaxSteps === true ? 0 : parseOptionalPositiveInt(pool.maxSteps);
  const stepsChanged = poolEnabled && targetMaxSteps !== null && currentMaxSteps !== targetMaxSteps;

  const entriesChanged = poolEnabled && !sameEffectivePoolEntries(
    isLiveV2 ? currentEntries : currentEntries.map(({ key, desc }) => ({ key, desc })),
    targetEntries,
  );
  const providersChanged = poolEnabled && isLiveV2 && !samePoolProviders(currentProviders, targetProviders);
  const followMainChanged = poolEnabled && isLiveV2 && currentFollowMain !== targetFollowMain;
  const ruleChanged = poolEnabled && isLiveV2 && currentRule !== targetRule;
  const defaultModelChanged = poolEnabled && !isLiveV2 && currentDefault !== targetDefault;
  const poolConfigChanged = entriesChanged || providersChanged || followMainChanged || ruleChanged || defaultModelChanged;
  const poolChanged = poolConfigChanged || timeoutChanged || stepsChanged;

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
      poolVersion: isLiveV2 ? 2 : 1,
      profilePoolVersion: isProfileV2 ? 2 : 1,
      clearPool: isClearingWholePool,
      entriesSpecified,
      providersSpecified,
      followMainSpecified,
      ruleSpecified,
      poolConfigChanged,
      entriesChanged,
      providersChanged,
      followMainChanged,
      ruleChanged,
      defaultModelChanged,
      timeoutChanged,
      stepsChanged,
      currentEntries,
      targetEntries,
      currentProviders,
      targetProviders,
      currentFollowMain,
      targetFollowMain,
      currentRule,
      targetRule,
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

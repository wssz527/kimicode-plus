import { DEFAULT_SETTINGS } from "../services/settings.js";
import { finiteNumber, parseTimestampMs } from "./format.js";

export function parseCacheTurnStep(step) {
  if (!step || typeof step !== "object") return null;
  const reported = String(step.reported ?? step.Reported ?? "").trim().toUpperCase();
  if (reported === "NOT_REPORTED" || reported === "NO_SAMPLES") return null;

  const cacheRead = finiteNumber(
    step.inputCacheRead,
    step.cache_read_input_tokens,
    step.cacheReadInputTokens,
    step.cacheRead,
    step.cache_read,
  );
  const cacheCreation = finiteNumber(
    step.inputCacheCreation,
    step.cache_creation_input_tokens,
    step.cacheCreationInputTokens,
    step.cacheCreation,
    step.cache_creation,
  );
  const inputOther = finiteNumber(step.inputOther, step.input_other);
  const rawInputTokens = finiteNumber(
    step.input_tokens,
    step.inputTokens,
    step.totalInput,
    step.total_input,
  );

  let totalInput = 0;
  if (inputOther !== null) {
    totalInput = Math.max(0, inputOther) + Math.max(0, cacheRead ?? 0) + Math.max(0, cacheCreation ?? 0);
  } else if (rawInputTokens !== null) {
    const cacheSum = Math.max(0, cacheRead ?? 0) + Math.max(0, cacheCreation ?? 0);
    totalInput = rawInputTokens >= cacheSum ? rawInputTokens : rawInputTokens + cacheSum;
  } else if (cacheRead !== null || cacheCreation !== null) {
    totalInput = Math.max(0, cacheRead ?? 0) + Math.max(0, cacheCreation ?? 0);
  }

  const rawHitRate = finiteNumber(step.hitRate, step.cacheHitRate, step.cache_hit_rate);
  let hitRate = null;
  if (cacheRead !== null && totalInput > 0) {
    hitRate = Math.max(0, Math.min(1, cacheRead / totalInput));
  } else if (rawHitRate !== null) {
    const normalized = rawHitRate > 1 && rawHitRate <= 100 ? rawHitRate / 100 : rawHitRate;
    hitRate = Math.max(0, Math.min(1, normalized));
  }

  if (hitRate === null || totalInput <= 0) return null;

  const effectiveCacheRead = cacheRead !== null ? Math.max(0, cacheRead) : Math.round(totalInput * hitRate);
  const missRatePct = Math.round((1 - hitRate) * 1000) / 10;

  return {
    stepId: String(step.stepId || step.step_id || step.turnId || step.turn_id || step.at || ""),
    turnId: String(step.turnId || step.turn_id || ""),
    model: String(step.model || "").trim() || "未知模型",
    at: step.at || step.time || step.timestamp || "",
    totalInput,
    cacheRead: effectiveCacheRead,
    hitRate,
    missRatePct,
  };
}

export function detectCacheMissSpikeAlert({
  sessionId,
  sessionTitle = "",
  turns = [],
  sessionRow = null,
  missThresholdPct = DEFAULT_SETTINGS.cacheMissThresholdPct,
  minInputTokens = DEFAULT_SETTINGS.cacheMinInputTokens,
  nowMs = Date.now(),
}) {
  if (!sessionId) return null;
  const rawList = Array.isArray(turns) ? turns.slice(-60) : [];
  const groupedByTurn = new Map();
  const groupedOrder = [];

  let idx = 0;
  for (const raw of rawList) {
    const stepIndex = idx++;
    const parsed = parseCacheTurnStep(raw);
    if (!parsed) continue;
    const key = parsed.turnId ? `turn:${parsed.turnId}` : `step:${groupedOrder.length}:${parsed.stepId}`;
    const stepMs = parseTimestampMs(parsed.at);
    let bucket = groupedByTurn.get(key);
    if (!bucket) {
      bucket = {
        stepId: parsed.stepId,
        turnId: parsed.turnId,
        model: parsed.model,
        models: [],
        at: parsed.at,
        lastAtMs: stepMs,
        lastSeq: stepIndex,
        totalInput: 0,
        cacheRead: 0,
        stepCount: 0,
      };
      groupedByTurn.set(key, bucket);
      groupedOrder.push(bucket);
    }
    bucket.totalInput += parsed.totalInput;
    bucket.cacheRead += parsed.cacheRead;
    bucket.stepCount += 1;
    bucket.lastSeq = stepIndex;
    if (parsed.stepId) bucket.stepId = parsed.stepId;
    if (stepMs > 0) {
      if (stepMs >= bucket.lastAtMs) {
        bucket.lastAtMs = stepMs;
        bucket.at = parsed.at;
      }
    } else if (parsed.at && bucket.lastAtMs === 0) {
      bucket.at = parsed.at;
    }
    if (parsed.model && parsed.model !== "未知模型") {
      bucket.model = parsed.model;
      if (!bucket.models.includes(parsed.model)) {
        bucket.models.push(parsed.model);
      }
    }
  }

  const eligible = [];
  for (const bucket of groupedOrder) {
    if (bucket.totalInput < minInputTokens) continue;
    const hitRate = Math.max(0, Math.min(1, bucket.cacheRead / bucket.totalInput));
    const missRatePct = Math.round((1 - hitRate) * 1000) / 10;
    eligible.push({
      stepId: bucket.stepId,
      turnId: bucket.turnId,
      model: bucket.model,
      models: bucket.models,
      at: bucket.at,
      lastAtMs: bucket.lastAtMs,
      lastSeq: bucket.lastSeq,
      totalInput: bucket.totalInput,
      cacheRead: bucket.cacheRead,
      stepCount: bucket.stepCount,
      hitRate,
      missRatePct,
    });
  }

  const hasTimestamps = eligible.every(item => item.lastAtMs > 0);
  eligible.sort((a, b) => (hasTimestamps ? a.lastAtMs - b.lastAtMs : 0) || a.lastSeq - b.lastSeq);

  const window = eligible.slice(-8);
  let latest;
  let comparable = [];
  let baseline = [];
  for (let i = window.length - 1; i > 0; i -= 1) {
    const candidate = window[i];
    const previous = window.slice(0, i).filter(item => item.totalInput >= candidate.totalInput * 0.5 && item.totalInput <= candidate.totalInput * 2);
    baseline = previous.filter(item => item.cacheRead > 0 && item.missRatePct < missThresholdPct);
    if (!baseline.length) continue;
    latest = candidate;
    comparable = [...previous, candidate];
    break;
  }
  if (!latest || latest.missRatePct < missThresholdPct) return null;
  const baselineHitRate = baseline.reduce((sum, item) => sum + item.cacheRead, 0) / baseline.reduce((sum, item) => sum + item.totalInput, 0);
  const relativeDropPct = Math.round(100 * (baselineHitRate - latest.hitRate) / baselineHitRate);
  if (relativeDropPct < missThresholdPct) return null;
  const highMissTurns = [];
  for (let index = comparable.length - 1; index >= 0 && comparable[index].missRatePct >= missThresholdPct; index -= 1) {
    highMissTurns.unshift(comparable[index]);
  }
  const consecutiveHighMiss = highMissTurns.length;
  const aggregateMissPct = latest.missRatePct;

  const distinctModels = [];
  for (const item of comparable) {
    const models = Array.isArray(item.models) && item.models.length > 0 ? item.models : [item.model];
    for (const model of models) {
      if (model && model !== "未知模型" && !distinctModels.includes(model)) {
        distinctModels.push(model);
      }
    }
  }

  const tips = [];
  if (distinctModels.length > 1) {
    tips.push(`检测到近期跨模型切换（${distinctModels.join(" → ")}），前缀缓存会直接失效。`);
  }
  tips.push("建议检查是否改动系统提示词、频繁增删工具/MCP，或会话空闲超时导致上游缓存过期。");

  const newestHigh = latest;
  const anchor = newestHigh.stepId || newestHigh.turnId || String(newestHigh.at || highMissTurns.length);
  const sessionLabel = sessionTitle || sessionRow?.title || sessionId;

  return {
    id: `cache_miss:${sessionId}`,
    kind: "CACHE_MISS_SPIKE",
    severity: "warning",
    sessionId,
    sessionTitle: sessionLabel,
    aggregateMissPct,
    eligibleCount: comparable.length,
    baselineHitRate,
    relativeDropPct,
    highMissCount: highMissTurns.length,
    consecutiveHighMiss,
    thresholdPct: missThresholdPct,
    minInputTokens,
    distinctModels,
    highMissTurns: highMissTurns.slice(-5).reverse(),
    advice: tips.join(" "),
    at: parseTimestampMs(newestHigh.at) || nowMs,
    dismissKey: `cache_miss:${sessionId}:${anchor}`,
    fingerprint: `cache_miss:${sessionId}:${anchor}:${highMissTurns.length}`,
  };
}

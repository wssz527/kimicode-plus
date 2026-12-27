import { nextId } from "../model/identity.js";
import { isPoolV2, normalizePoolProviders, normalizeProfile } from "../model/profile-diff.js";
import { parseTimeout, readTimeoutMs as resolvePoolTimeoutMs, timeoutSecondsText as formatTimeoutSecondsText } from "../model/timeout.js";
import { resolveEffectiveDefaultModel } from "../../../build/shared/models.js";

export function cloneProfileToDraft(profile) {
  const norm = normalizeProfile(profile);
  const isV2 = isPoolV2(norm.agentPool);
  const isClearPool = isV2 && norm.agentPool.clearPool === true;
  const hasExplicitEntries = !isClearPool && Array.isArray(norm.agentPool.entries);
  const entriesMode = !hasExplicitEntries
    ? "keep"
    : (norm.agentPool.entries.length === 0 ? "clear" : "replace");
  const mappedEntries = hasExplicitEntries
    ? norm.agentPool.entries.map(e => ({
      rowId: nextId("pool"),
      key: e.key,
      desc: e.desc,
      ...(isV2 && typeof e.effort === "string" ? { effort: e.effort } : {}),
    }))
    : [];
  return {
    id: norm.id,
    name: norm.name,
    note: norm.note,
    directory: norm.directory,
    matchMode: norm.matchMode,
    applyDefaultModel: norm.applyDefaultModel,
    defaultModel: norm.defaultModel,
    applyAgentPool: norm.applyAgentPool,
    agentPool: {
      ...(isV2 ? { poolVersion: 2, entriesMode } : {}),
      ...(isV2 || hasExplicitEntries ? { entries: mappedEntries } : {}),
      ...(isV2
        ? {
          ...(Array.isArray(norm.agentPool.providers) ? { providers: [...norm.agentPool.providers] } : {}),
          ...(typeof norm.agentPool.followMain === "boolean" ? { followMain: norm.agentPool.followMain } : {}),
          ...(typeof norm.agentPool.rule === "string" ? { rule: norm.agentPool.rule } : {}),
          ...(isClearPool ? { clearPool: true } : {}),
        }
        : {
          defaultModel: norm.agentPool.defaultModel,
        }),
      // M2：初始展示文本按精确毫秒换算（90000 → "90"，90500 → "90.5"），
      // 仅含 timeoutMs 的预设打开编辑器时输入框不再为空。
      timeoutText: formatTimeoutSecondsText(resolvePoolTimeoutMs(norm.agentPool)),
      clearTimeout: norm.agentPool.clearTimeout === true,
      timeoutTextAtOpen: formatTimeoutSecondsText(resolvePoolTimeoutMs(norm.agentPool)),

      maxStepsText: norm.agentPool.maxSteps ? String(norm.agentPool.maxSteps) : "",
    },
    applyRules: norm.applyRules,
    dangerousCommandGuard: norm.dangerousCommandGuard,
    rules: norm.rules.map(r => ({
      rowId: nextId("rule"),
      decision: r.decision,
      scope: r.scope,
      pattern: r.pattern,
      reason: r.reason || "",
      rest: r.rest ? { ...r.rest } : {},
    })),
    createdAt: norm.createdAt,
  };
}

export function draftToProfile(draft) {
  const rawPool = draft.agentPool || {};
  const isV2 = isPoolV2(rawPool)
    || Array.isArray(rawPool.providers)
    || typeof rawPool.providersText === "string"
    || typeof rawPool.followMain === "boolean"
    || typeof rawPool.follow_main === "boolean"
    || typeof rawPool.rule === "string"
    || typeof rawPool.clearPool === "boolean"
    || (Array.isArray(rawPool.entries) && rawPool.entries.some(e => typeof e?.effort === "string"));
  const clearPool = isV2 && rawPool.clearPool === true;
  const hasFollowMain = typeof rawPool.followMain === "boolean" || typeof rawPool.follow_main === "boolean";
  const followMainVal = typeof rawPool.followMain === "boolean"
    ? rawPool.followMain
    : rawPool.follow_main;
  const timeoutRaw = String(rawPool.timeoutText ?? "").trim();
  const stepsRaw = String(rawPool.maxStepsText ?? "").trim();
  const timeout = parseTimeout(timeoutRaw);
  const clearTimeout = !timeoutRaw && (rawPool.clearTimeout || Boolean(rawPool.timeoutTextAtOpen));
  const stepsParsed = stepsRaw === "" ? null : Number(stepsRaw);
  const hasExplicitV2Entries = isV2 && !clearPool && (
    rawPool.entriesMode === "replace"
    || rawPool.entriesMode === "clear"
    || (rawPool.entriesMode !== "keep" && Array.isArray(rawPool.entries))
  );
  const hasExplicitV1Entries = !isV2 && Array.isArray(rawPool.entries);
  const mapEntries = list => (list || []).map(e => {
    const item = {
      key: String(e?.key ?? "").trim(),
      desc: String(e?.desc ?? "").trim(),
    };
    if (isV2 && typeof e?.effort === "string") {
      item.effort = e.effort.trim();
    }
    return item;
  });
  const entries = clearPool
    ? undefined
    : (isV2
      ? (rawPool.entriesMode === "clear"
        ? []
        : (hasExplicitV2Entries ? mapEntries(rawPool.entries) : undefined))
      : (hasExplicitV1Entries ? mapEntries(rawPool.entries) : undefined));
  const entriesError = isV2 && !clearPool && rawPool.entriesMode === "replace" && (!entries || entries.length === 0)
    ? "已选替换候选，请至少添加一项，或改选保持当前或清空现有候选。"
    : null;
  const hasProviders = Array.isArray(rawPool.providers) || typeof rawPool.providersText === "string";
  const providers = clearPool
    ? undefined
    : (Array.isArray(rawPool.providers)
      ? normalizePoolProviders(rawPool.providers)
      : (typeof rawPool.providersText === "string"
        ? normalizePoolProviders(rawPool.providersText.split(/[\n,]/))
        : undefined));
  const hasRule = typeof rawPool.rule === "string";
  const rules = (draft.rules || []).map(r => ({
    decision: r.decision,
    scope: r.scope,
    pattern: String(r.pattern ?? "").trim(),
    reason: String(r.reason ?? "").trim(),
    ...(r.rest && Object.keys(r.rest).length > 0 ? { rest: { ...r.rest } } : {}),
  }));
  return {
    id: draft.id || nextId("profile"),
    name: String(draft.name ?? "").trim(),
    note: String(draft.note ?? "").trim(),
    directory: String(draft.directory ?? "").trim(),
    matchMode: draft.matchMode === "exact" ? "exact" : "prefix",
    applyDefaultModel: Boolean(draft.applyDefaultModel),
    defaultModel: String(draft.defaultModel ?? "").trim(),
    applyAgentPool: Boolean(draft.applyAgentPool),
    agentPool: isV2
      ? {
        poolVersion: 2,
        ...(clearPool
          ? { clearPool: true }
          : {
            ...(entries !== undefined ? { entries } : {}),
            ...(entriesError ? { entriesError } : {}),
            ...(hasProviders ? { providers } : {}),
            ...(hasFollowMain ? { followMain: followMainVal } : {}),
            ...(hasRule ? { rule: rawPool.rule.trim() } : {}),
          }),
        timeoutMs: timeout.value,
        clearTimeout,
        timeoutError: timeout.error,
        maxSteps: stepsRaw === "" ? null : stepsParsed,
      }
      : {
        ...(entries !== undefined ? { entries } : {}),
        defaultModel: entries !== undefined
          ? resolveEffectiveDefaultModel(entries, rawPool.defaultModel)
          : String(rawPool.defaultModel ?? "").trim(),
        timeoutMs: timeout.value,
        clearTimeout,
        timeoutError: timeout.error,
        maxSteps: stepsRaw === "" ? null : stepsParsed,
      },
    applyRules: Boolean(draft.applyRules),
    dangerousCommandGuard: Boolean(draft.dangerousCommandGuard),
    rules,
    createdAt: draft.createdAt || Date.now(),
    updatedAt: Date.now(),
  };
}

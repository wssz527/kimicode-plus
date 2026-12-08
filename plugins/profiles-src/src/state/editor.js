import { nextId } from "../model/identity.js";
import { normalizeProfile } from "../model/profile-diff.js";
import { parseTimeout, readTimeoutMs as resolvePoolTimeoutMs, timeoutSecondsText as formatTimeoutSecondsText } from "../model/timeout.js";
import { resolveEffectiveDefaultModel } from "../../../agent-config-src/src/model/models.js";

export function cloneProfileToDraft(profile) {
  const norm = normalizeProfile(profile);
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
      entries: norm.agentPool.entries.map(e => ({ rowId: nextId("pool"), key: e.key, desc: e.desc })),
      defaultModel: norm.agentPool.defaultModel,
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
  const timeoutRaw = String(draft.agentPool.timeoutText ?? "").trim();
  const stepsRaw = String(draft.agentPool.maxStepsText ?? "").trim();
  const timeout = parseTimeout(timeoutRaw);
  const clearTimeout = !timeoutRaw && (draft.agentPool.clearTimeout || Boolean(draft.agentPool.timeoutTextAtOpen));
  const stepsParsed = stepsRaw === "" ? null : Number(stepsRaw);
  const entries = (draft.agentPool.entries || []).map(e => ({
    key: String(e.key ?? "").trim(),
    desc: String(e.desc ?? "").trim(),
  }));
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
    agentPool: {
      entries,
      defaultModel: resolveEffectiveDefaultModel(entries, draft.agentPool.defaultModel),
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

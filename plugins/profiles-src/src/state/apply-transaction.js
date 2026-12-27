import { normalizeLiveConfigSnapshot, errorText, isConflictError } from "../services/config.js";
import { canonicalJSON, serializeRuleForApi } from "../model/rules.js";
import { readTimeoutMs, formatTimeout } from "../model/timeout.js";
import {
  buildAgentPoolSetPayload,
  buildAgentRulesSetPayload,
  isPoolV2,
  normalizePoolProviders,
  resolveEffectiveTargetEntries,
  sameEffectivePoolEntries,
  samePoolProviders,
} from "../model/profile-diff.js";

function conflict(message) {
  return Object.assign(new Error(message), { status: 409 });
}

function samePoolBaseline(actual, baseline) {
  if (!actual || !baseline) return false;
  const actualV2 = isPoolV2(actual);
  const baselineV2 = isPoolV2(baseline);
  if (actualV2 !== baselineV2) return false;
  if (!sameEffectivePoolEntries(
    actualV2 ? actual.entries : actual.entries.map(({ key, desc }) => ({ key, desc })),
    baselineV2 ? baseline.entries : baseline.entries.map(({ key, desc }) => ({ key, desc })),
  )) {
    return false;
  }
  if (actualV2) {
    if (!samePoolProviders(actual.providers, baseline.providers)) return false;
    if (Boolean(actual.followMain) !== Boolean(baseline.followMain)) return false;
    if (String(actual.rule ?? "").trim() !== String(baseline.rule ?? "").trim()) return false;
  } else if (String(actual.defaultModel ?? "").trim() !== String(baseline.defaultModel ?? "").trim()) {
    return false;
  }
  if ((Number(actual.timeoutMs) || 0) !== (Number(baseline.timeoutMs) || 0)) return false;
  if ((Number(actual.maxStepsPerTurn) || 0) !== (Number(baseline.maxStepsPerTurn) || 0)) return false;
  return true;
}

function domainFor(key, profile, preview, capture, run) {
  if (key === "defaultModel") {
    const target = String(profile.defaultModel ?? "").trim();
    return {
      read: "config.get", write: "config.save",
      check(raw, { preserveCapture = false } = {}) {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw conflict("宿主未返回默认模型，无法核对预览基线。");
        const current = normalizeLiveConfigSnapshot(raw).defaultModel;
        if (current !== preview.defaultModelBaseline) throw conflict("默认模型在预览后被修改。");
        if (!run.isRollback && !preserveCapture) Object.assign(capture, { applyDefaultModel: true, defaultModel: current });
        return { patch: { default_model: target }, expectedDefaultModel: current };
      },
      matchesCapture(raw) {
        if (!capture.applyDefaultModel || !raw || typeof raw !== "object" || Array.isArray(raw)) return false;
        return normalizeLiveConfigSnapshot(raw).defaultModel === capture.defaultModel;
      },
      verify(raw) {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
        if (normalizeLiveConfigSnapshot(raw).defaultModel !== target) return null;
        run.appliedDefaultModel = target;
        return target ? `默认模型已切换为 ${target}。` : "默认模型已清空。";
      },
    };
  }
  if (key === "agentPool") {
    const revision = preview.poolRevision;
    let beforePool = null;
    return {
      read: "agents.pool.get", write: "agents.pool.set",
      getBeforePool: () => beforePool,
      check(raw, { preserveCapture = false } = {}) {
        if (!revision || raw?.revision !== revision) throw conflict("子代理模型池在预览后被修改，或缺少可核对的版本。");
        if (!raw || typeof raw !== "object" || Array.isArray(raw) || !Array.isArray(raw.entries)) {
          throw conflict("子代理模型池读回不完整，无法核对预览基线。");
        }
        const rawV2 = isPoolV2(raw);
        if (rawV2 && (!Array.isArray(raw.providers) || typeof raw.followMain !== "boolean" || typeof raw.rule !== "string")) {
          throw conflict("子代理模型池读回不完整，无法核对预览基线。");
        }
        if (preview.poolVersion && preview.poolVersion !== (rawV2 ? 2 : 1)) {
          throw conflict("子代理模型池协议版本在预览后发生变化。");
        }
        const current = normalizeLiveConfigSnapshot(null, raw, null).pool;
        if (run.isRollback && preview.appliedPoolBaseline && !samePoolBaseline(current, preview.appliedPoolBaseline)) {
          throw conflict("子代理模型池在套用后被修改，无法安全回退。");
        }
        beforePool = current;
        const payload = buildAgentPoolSetPayload(profile, revision, current);
        if (!run.isRollback && !preserveCapture) {
          const touchesTimeout = Boolean(payload.clearTimeout || payload.timeoutMs);
          const touchesSteps = Boolean(payload.clearMaxSteps || payload.maxStepsPerTurn);
          const touchesPool = Boolean(
            payload.clearPool
            || Array.isArray(payload.entries)
            || Array.isArray(payload.providers)
            || typeof payload.followMain === "boolean"
            || typeof payload.rule === "string"
          );
          capture.applyAgentPool = true;
          capture.agentPool = current.poolVersion === 2
            ? {
              poolVersion: 2,
              entries: current.entries.map(e => ({
                key: e.key,
                desc: e.desc,
                effort: typeof e.effort === "string" ? e.effort : "",
              })),
              providers: Array.isArray(current.providers) ? [...current.providers] : [],
              followMain: Boolean(current.followMain),
              rule: typeof current.rule === "string" ? current.rule : "",
              timeoutMs: touchesTimeout ? current.timeoutMs || null : null,
              maxSteps: touchesSteps ? current.maxStepsPerTurn || null : null,
              clearTimeout: touchesTimeout && !current.timeoutMs,
              clearMaxSteps: touchesSteps && !current.maxStepsPerTurn,
              ...(touchesPool ? {} : { timeoutOnly: true }),
            }
            : {
              entries: current.entries.map(e => ({ key: e.key, desc: e.desc })),
              defaultModel: current.defaultModel,
              timeoutMs: touchesTimeout ? current.timeoutMs || null : null,
              maxSteps: touchesSteps ? current.maxStepsPerTurn || null : null,
              clearTimeout: touchesTimeout && !current.timeoutMs,
              clearMaxSteps: touchesSteps && !current.maxStepsPerTurn,
              ...(touchesPool ? {} : { timeoutOnly: true }),
            };
        }
        return payload;
      },
      matchesCapture(raw) {
        if (!capture.applyAgentPool || !raw || typeof raw !== "object" || Array.isArray(raw) || !Array.isArray(raw.entries)) return false;
        const rawV2 = isPoolV2(raw);
        if (rawV2 && (!Array.isArray(raw.providers) || typeof raw.followMain !== "boolean" || typeof raw.rule !== "string")) return false;
        const current = normalizeLiveConfigSnapshot(null, raw, null).pool;
        const cap = capture.agentPool || {};
        const capV2 = isPoolV2(cap);
        if (rawV2 !== capV2) return false;
        if (!sameEffectivePoolEntries(
          rawV2 ? current.entries : current.entries.map(({ key, desc }) => ({ key, desc })),
          capV2 ? cap.entries : (cap.entries || []).map(({ key, desc }) => ({ key, desc })),
        )) return false;
        if (rawV2) {
          if (!samePoolProviders(current.providers, cap.providers)) return false;
          if (Boolean(current.followMain) !== Boolean(cap.followMain)) return false;
          if (String(current.rule ?? "").trim() !== String(cap.rule ?? "").trim()) return false;
        } else if (String(current.defaultModel ?? "").trim() !== String(cap.defaultModel ?? "").trim()) {
          return false;
        }
        if ((cap.timeoutMs || cap.clearTimeout) && (Number(current.timeoutMs) || 0) !== (Number(cap.timeoutMs) || 0)) return false;
        if ((cap.maxSteps || cap.clearMaxSteps) && (Number(current.maxStepsPerTurn) || 0) !== (Number(cap.maxSteps) || 0)) return false;
        return true;
      },
      verify(raw, payload, beforePoolOverride = beforePool) {
        const basePool = beforePoolOverride || beforePool;
        if (!raw || typeof raw !== "object" || Array.isArray(raw) || !Array.isArray(raw.entries) || !raw.revision) return null;
        const expectV2 = isPoolV2(payload) || isPoolV2(basePool);
        if (expectV2) {
          if (!isPoolV2(raw) || !Array.isArray(raw.providers) || typeof raw.followMain !== "boolean" || typeof raw.rule !== "string") {
            return null;
          }
        }
        const actual = normalizeLiveConfigSnapshot(null, raw, null).pool;

        if (payload.clearPool === true) {
          if (actual.entries.length !== 0) return null;
          if (expectV2) {
            if (actual.providers.length !== 0 || actual.followMain !== false || actual.rule !== "") return null;
          } else if (actual.defaultModel !== "") {
            return null;
          }
        } else {
          if (Array.isArray(payload.entries)) {
            const expectedEntries = resolveEffectiveTargetEntries(payload.entries, basePool?.entries, { v2: expectV2 });
            if (!sameEffectivePoolEntries(
              expectV2 ? actual.entries : actual.entries.map(({ key, desc }) => ({ key, desc })),
              expectedEntries,
            )) {
              return null;
            }
            if (!expectV2 && actual.defaultModel !== (payload.defaultModel || "")) return null;
          } else {
            const expectedEntries = resolveEffectiveTargetEntries(basePool?.entries, basePool?.entries, { v2: expectV2 });
            if (!sameEffectivePoolEntries(
              expectV2 ? actual.entries : actual.entries.map(({ key, desc }) => ({ key, desc })),
              expectedEntries,
            )) {
              return null;
            }
            if (!expectV2 && actual.defaultModel !== (basePool?.defaultModel || "")) return null;
          }

          if (expectV2) {
            const expectedProviders = Array.isArray(payload.providers)
              ? normalizePoolProviders(payload.providers)
              : (basePool?.providers || []);
            if (!samePoolProviders(actual.providers, expectedProviders)) return null;

            const expectedFollowMain = typeof payload.followMain === "boolean"
              ? payload.followMain
              : Boolean(basePool?.followMain);
            if (actual.followMain !== expectedFollowMain) return null;

            const expectedRule = typeof payload.rule === "string"
              ? payload.rule.trim()
              : (basePool?.rule || "");
            if (actual.rule !== expectedRule) return null;
          }
        }

        if (payload.clearTimeout || payload.timeoutMs) {
          const hasTimeout = raw.timeoutMs != null || raw.timeout_ms != null || raw.timeoutMinutes != null || raw.timeoutSeconds != null;
          if (!hasTimeout || readTimeoutMs(raw) !== (payload.timeoutMs || 0)) return null;
        }
        if ((payload.clearMaxSteps || payload.maxStepsPerTurn) && actual.maxStepsPerTurn !== (payload.maxStepsPerTurn || 0)) return null;

        run.poolSyncRes = raw;
        const timeout = payload.clearTimeout ? "，超时已清除" : payload.timeoutMs ? `，超时 ${formatTimeout(payload.timeoutMs)}` : "";
        const steps = payload.clearMaxSteps ? "，步数上限已清除" : payload.maxStepsPerTurn ? `，步数上限 ${payload.maxStepsPerTurn}` : "";
        if (payload.clearPool === true) {
          return `已清空模型池${timeout}${steps}。`;
        }
        const touchedPool = Array.isArray(payload.entries)
          || Array.isArray(payload.providers)
          || typeof payload.followMain === "boolean"
          || typeof payload.rule === "string";
        if (!touchedPool) {
          const parts = [];
          if (payload.clearTimeout) parts.push("超时已清除");
          else if (payload.timeoutMs) parts.push(`超时 ${formatTimeout(payload.timeoutMs)}`);
          if (payload.clearMaxSteps) parts.push("步数上限已清除");
          else if (payload.maxStepsPerTurn) parts.push(`步数上限 ${payload.maxStepsPerTurn}`);
          return `已核对${parts.join("，") || "运行上限"}（模型池未改动）。`;
        }
        if (expectV2) {
          const extras = [];
          if (actual.providers.length > 0) extras.push(`${actual.providers.length} 个提供商`);
          if (actual.followMain) extras.push("跟随主模型");
          if (actual.rule) extras.push("含调度规则");
          const extraText = extras.length ? `（${extras.join("、")}）` : "";
          return `已核对 ${actual.entries.length} 个模型${extraText}${timeout}${steps}。`;
        }
        return `已核对 ${actual.entries.length} 个模型${timeout}${steps}。`;
      },
    };
  }
  const revision = preview.rulesRevision;
  return {
    read: "agents.rules.get", write: "agents.rules.set",
    check(raw, { preserveCapture = false } = {}) {
      if (!revision || raw?.revision !== revision) throw conflict("权限规则在预览后被修改，或缺少可核对的版本。");
      if (!run.isRollback && !preserveCapture) {
        if (!Array.isArray(raw.rules) || typeof raw.dangerousCommandGuard !== "boolean") throw conflict("权限规则读回不完整，无法核对预览基线。");
        const current = normalizeLiveConfigSnapshot(null, null, raw).rules;
        Object.assign(capture, { applyRules: true, dangerousCommandGuard: current.dangerousCommandGuard, rules: current.rules });
      }
      return buildAgentRulesSetPayload(profile, revision);
    },
    matchesCapture(raw) {
      if (!capture.applyRules || !raw || typeof raw !== "object" || !Array.isArray(raw.rules) || typeof raw.dangerousCommandGuard !== "boolean") return false;
      if (raw.dangerousCommandGuard !== capture.dangerousCommandGuard) return false;
      const actual = normalizeLiveConfigSnapshot(null, null, raw).rules.rules.map(serializeRuleForApi);
      const expected = (Array.isArray(capture.rules) ? capture.rules : []).map(serializeRuleForApi);
      return canonicalJSON(actual) === canonicalJSON(expected);
    },
    verify(raw, payload) {
      if (!Array.isArray(raw?.rules) || !raw.revision || raw.dangerousCommandGuard !== payload.dangerousCommandGuard) return null;
      const actual = normalizeLiveConfigSnapshot(null, null, raw).rules.rules.map(serializeRuleForApi);
      if (canonicalJSON(actual) !== canonicalJSON(payload.rules)) return null;
      run.rulesSyncRes = raw;
      return `已核对 ${payload.rules.length} 条规则，危险命令防护${payload.dangerousCommandGuard ? "已开启" : "已关闭"}。`;
    },
  };
}

export async function runApplySteps({ request, alive, progress, run, profile, preview, capture }) {
  for (const [index, step] of run.steps.entries()) {
    if (!alive()) return;
    if (step.status === "ok") continue;
    Object.assign(step, { status: "running", conflict: false, readbackWarning: false, detail: "正在检查预览时的配置版本…" });
    progress();
    const domain = domainFor(step.key, profile, preview, capture, run);
    let wrote = Boolean(step.writeAttempted);
    try {
      const before = await request(domain.read);
      if (!alive()) return;
      if (step.writeAttempted && step.pendingPayload) {
        if (step.savedRevision && before?.revision && before.revision !== step.savedRevision) {
          throw conflict("写入后配置又被修改，无法确认此前结果。");
        }
        const verified = domain.verify(before, step.pendingPayload, step.pendingBeforePool);
        if (verified) {
          step.status = "ok";
          step.detail = verified;
          delete step.pendingPayload;
          delete step.pendingBeforePool;
          delete step.savedOk;
          delete step.savedRevision;
          progress();
          continue;
        }
        if (step.savedOk) {
          step.status = "failed";
          step.detail = "写入已返回，但读回未能确认生效。";
          progress();
          continue;
        }
        if (!run.isRollback && !domain.matchesCapture(before)) {
          throw conflict("上次写入结果未知，且当前配置已不同于首次套用前快照。");
        }
      }
      const payload = domain.check(before, { preserveCapture: Boolean(step.writeAttempted) });
      step.detail = "正在写入…";
      progress();
      wrote = true;
      step.writeAttempted = true;
      step.savedOk = false;
      step.savedRevision = "";
      step.pendingPayload = payload;
      step.pendingBeforePool = domain.getBeforePool?.() ?? null;
      const saved = await request(domain.write, payload);
      if (!alive()) return;
      step.savedOk = true;
      step.savedRevision = typeof saved?.revision === "string" ? saved.revision : "";
      step.detail = "正在读回核对…";
      progress();
      const actual = await request(domain.read);
      if (!alive()) return;
      if (saved?.revision && actual?.revision && actual.revision !== saved.revision) throw conflict("写入后配置又被修改，无法确认此前结果。");
      const detail = saved?.readbackMatched === false ? null : domain.verify(actual, payload);
      step.status = detail ? "ok" : "failed";
      step.detail = detail ?? "写入已返回，但读回未能确认生效。";
      if (detail) {
        delete step.pendingPayload;
        delete step.pendingBeforePool;
        delete step.savedOk;
        delete step.savedRevision;
      }
    } catch (error) {
      if (!alive()) return;
      step.conflict = isConflictError(error);
      step.status = step.conflict ? "conflict" : "error";
      step.detail = `${step.conflict ? "版本冲突" : wrote ? "写入结果待核对" : "未写入"}：${errorText(error)}`;
    }
    if (step.conflict) {
      for (const later of run.steps.slice(index + 1)) {
        if (later.status === "pending") Object.assign(later, { status: "skipped", detail: "前一项发生冲突，未写入。" });
      }
      progress();
      return;
    }
    progress();
  }
}

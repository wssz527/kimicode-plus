import { normalizeLiveConfigSnapshot, errorText, isConflictError } from "../services/config.js";
import { canonicalJSON, serializeRuleForApi } from "../model/rules.js";
import { readTimeoutMs, formatTimeout } from "../model/timeout.js";
import { buildAgentPoolSetPayload, buildAgentRulesSetPayload, resolvePoolTimeoutWrite, sameEffectivePoolEntries } from "../model/profile-diff.js";

function conflict(message) {
  return Object.assign(new Error(message), { status: 409 });
}

function domainFor(key, profile, preview, capture, run) {
  if (key === "defaultModel") {
    const target = String(profile.defaultModel ?? "").trim();
    return {
      read: "config.get", write: "config.save",
      check(raw) {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw conflict("宿主未返回默认模型，无法核对预览基线。");
        const current = normalizeLiveConfigSnapshot(raw).defaultModel;
        if (current !== preview.defaultModelBaseline) throw conflict("默认模型在预览后被修改。");
        if (!run.isRollback) Object.assign(capture, { applyDefaultModel: true, defaultModel: current });
        return { patch: { default_model: target }, expectedDefaultModel: current };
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
    return {
      read: "agents.pool.get", write: "agents.pool.set",
      check(raw) {
        if (!revision || raw?.revision !== revision) throw conflict("子代理模型池在预览后被修改，或缺少可核对的版本。");
        if (!run.isRollback) {
          const current = normalizeLiveConfigSnapshot(null, raw, null).pool;
          const touchesTimeout = Boolean(resolvePoolTimeoutWrite(profile.agentPool));
          const touchesSteps = Boolean(profile.agentPool?.maxSteps || profile.agentPool?.clearMaxSteps);
          capture.applyAgentPool = true;
          capture.agentPool = {
            entries: current.entries, defaultModel: current.defaultModel,
            timeoutMs: touchesTimeout ? current.timeoutMs || null : null,
            maxSteps: touchesSteps ? current.maxStepsPerTurn || null : null,
            clearTimeout: touchesTimeout && !current.timeoutMs,
            clearMaxSteps: touchesSteps && !current.maxStepsPerTurn,
          };
        }
        return buildAgentPoolSetPayload(profile, revision);
      },
      verify(raw, payload) {
        if (!Array.isArray(raw?.entries) || !raw.revision || !sameEffectivePoolEntries(raw.entries, payload.entries)) return null;
        const actual = normalizeLiveConfigSnapshot(null, raw, null).pool;
        if (actual.defaultModel !== (payload.defaultModel || "")) return null;
        if (payload.clearTimeout || payload.timeoutMs) {
          const hasTimeout = raw.timeoutMs != null || raw.timeout_ms != null || raw.timeoutMinutes != null || raw.timeoutSeconds != null;
          if (!hasTimeout || readTimeoutMs(raw) !== (payload.timeoutMs || 0)) return null;
        }
        if ((payload.clearMaxSteps || payload.maxStepsPerTurn) && actual.maxStepsPerTurn !== (payload.maxStepsPerTurn || 0)) return null;
        run.poolSyncRes = raw;
        const timeout = payload.clearTimeout ? "，超时已清除" : payload.timeoutMs ? `，超时 ${formatTimeout(payload.timeoutMs)}` : "";
        return `已核对 ${payload.entries.length} 个模型${timeout}。`;
      },
    };
  }
  const revision = preview.rulesRevision;
  return {
    read: "agents.rules.get", write: "agents.rules.set",
    check(raw) {
      if (!revision || raw?.revision !== revision) throw conflict("权限规则在预览后被修改，或缺少可核对的版本。");
      if (!run.isRollback) {
        if (!Array.isArray(raw.rules) || typeof raw.dangerousCommandGuard !== "boolean") throw conflict("权限规则读回不完整，无法核对预览基线。");
        const current = normalizeLiveConfigSnapshot(null, null, raw).rules;
        Object.assign(capture, { applyRules: true, dangerousCommandGuard: current.dangerousCommandGuard, rules: current.rules });
      }
      return buildAgentRulesSetPayload(profile, revision);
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
    let wrote = false;
    try {
      const before = await request(domain.read);
      if (!alive()) return;
      const payload = domain.check(before);
      step.detail = "正在写入…";
      progress();
      wrote = true;
      const saved = await request(domain.write, payload);
      if (!alive()) return;
      step.detail = "正在读回核对…";
      progress();
      const actual = await request(domain.read);
      if (!alive()) return;
      if (saved?.revision && actual?.revision && actual.revision !== saved.revision) throw conflict("写入后配置又被修改，无法确认此前结果。");
      const detail = saved?.readbackMatched === false ? null : domain.verify(actual, payload);
      step.status = detail ? "ok" : "failed";
      step.detail = detail ?? "写入已返回，但读回未能确认生效。";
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

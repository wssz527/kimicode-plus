export { validateRulePattern, simulateRules } from "../../../agent-config-src/src/model/rules.js";

export function normalizeRuleItem(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rest = { ...raw, ...raw.rest };
  delete rest.rowId;
  delete rest.rest;
  delete rest.decision;
  delete rest.scope;
  delete rest.pattern;
  delete rest.reason;
  const decision = raw.decision === "allow" || raw.decision === "deny" || raw.decision === "ask"
    ? raw.decision
    : "ask";
  const scope = raw.scope === "project" || raw.scope === "user" ? raw.scope : "user";
  const pattern = typeof raw.pattern === "string" ? raw.pattern : "";
  const reason = typeof raw.reason === "string" ? raw.reason : "";
  return {
    decision,
    scope,
    pattern,
    reason,
    ...(Object.keys(rest).length > 0 ? { rest } : {}),
  };
}

export function serializeRuleForApi(rule) {
  const base = rule && typeof rule.rest === "object" && rule.rest && !Array.isArray(rule.rest)
    ? { ...rule.rest }
    : {};
  const payload = {
    ...base,
    decision: rule.decision === "allow" || rule.decision === "deny" || rule.decision === "ask" ? rule.decision : "ask",
    scope: rule.scope === "project" || rule.scope === "user" ? rule.scope : "user",
    pattern: String(rule.pattern ?? "").trim(),
  };
  const reason = String(rule.reason ?? "").trim();
  if (reason) payload.reason = reason;
  else delete payload.reason;
  return payload;
}

export function canonicalJSON(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJSON).join(",")}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map(k => `${JSON.stringify(k)}:${canonicalJSON(value[k])}`).join(",")}}`;
}

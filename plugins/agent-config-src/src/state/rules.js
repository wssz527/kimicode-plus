export function serializeRuleRow(row) {
  const payload = {
    ...row.rest,
    decision: row.decision,
    scope: row.scope,
    pattern: row.pattern.trim(),
  };
  const reason = row.reason.trim();
  if (reason) payload.reason = reason;
  return payload;
}

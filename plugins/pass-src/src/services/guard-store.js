import { DEFAULT_DURATION_MINUTES, PRESETS, sanitizeCustomPrefixes } from '../model/policy.js';
import { normalizePath, isAbsolutePath, isRootPath, isWindowsPath } from '../model/path.js';
import { firstNonEmptyString, firstNonEmptyRawString } from '../model/text.js';
const PASS_STORAGE_PREFIX = "pass.guardState:";

function passGuardStorageKey(sessionId) {
  return `${PASS_STORAGE_PREFIX}${encodeURIComponent(String(sessionId || "").trim())}`;
}
const STORAGE_AUDIT_LOG = "pass.auditLog";
const STORAGE_FORM_PREFS = "pass.formPrefs";

const MAX_AUDIT_ENTRIES = 50;

function isActiveGuard(record, nowMs = Date.now()) {
  return record?.status === "active" && record.revoked === false && Date.parse(record.expiresAt) > nowMs;
}

function normalizeStoredPass(raw, key) {
  if (!isActiveGuard(raw)) return null;
  const sessionId = firstNonEmptyString(raw.sessionId);
  const passId = firstNonEmptyString(raw.passId);
  const cwd = firstNonEmptyRawString(raw.allowedRoot);
  const issuedAt = Number(raw.issuedAt);
  if (!sessionId || !passId || passGuardStorageKey(sessionId) !== key || !Number.isFinite(issuedAt)
      || !isAbsolutePath(cwd) || isRootPath(normalizePath(cwd))) return null;
  const presets = Array.isArray(raw.presets) ? raw.presets.filter(id => Boolean(PRESETS[id])) : [];
  const customPrefixes = sanitizeCustomPrefixes(raw.customPatterns || [], { windows: isWindowsPath(cwd) }).valid;
  if (!presets.length && !customPrefixes.length) return null;
  return {
    passId, sessionId, cwd, issuedAt, presets, customPrefixes,
    expiresAt: Date.parse(raw.expiresAt),
    sessionTitle: firstNonEmptyString(raw.sessionTitle) || `会话 ${sessionId.slice(0, 8)}`,
    durationMinutes: Number(raw.durationMinutes) || DEFAULT_DURATION_MINUTES,
    approvedCount: Math.max(0, Number(raw.approvedCount) || 0),
    blockedCount: Math.max(0, Number(raw.blockedCount) || 0),
  };
}

function serializePass(pass) {
  const { cwd, expiresAt, customPrefixes, ...details } = pass;
  return {
    ...details,
    status: "active",
    revoked: false,
    allowedRoot: cwd,
    expiresAt: new Date(expiresAt).toISOString(),
    customPatterns: customPrefixes,
  };
}

function normalizeAuditList(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(item => item && typeof item === "object")
    .slice(0, MAX_AUDIT_ENTRIES)
    .map(item => ({
      id: firstNonEmptyString(item.id) || `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      at: Number.isFinite(Number(item.at)) ? Number(item.at) : Date.now(),
      sessionId: firstNonEmptyString(item.sessionId),
      sessionTitle: firstNonEmptyString(item.sessionTitle),
      interactionId: firstNonEmptyString(item.interactionId),
      outcome: firstNonEmptyString(item.outcome) || "blocked",
      toolName: firstNonEmptyString(item.toolName),
      command: typeof item.command === "string" ? item.command : "",
      targetCwd: firstNonEmptyString(item.targetCwd),
      rule: firstNonEmptyString(item.rule),
      code: firstNonEmptyString(item.code),
      reason: firstNonEmptyString(item.reason),
    }));
}

export { PASS_STORAGE_PREFIX, passGuardStorageKey, STORAGE_AUDIT_LOG, STORAGE_FORM_PREFS, MAX_AUDIT_ENTRIES, isActiveGuard, normalizeStoredPass, serializePass, normalizeAuditList };

export async function updateGuard(storage, pass, update, { revoke = false } = {}) {
  const key = passGuardStorageKey(pass.sessionId);
  const canUpdate = record => record?.passId === pass.passId && !record.revoked && record.status === "active";
  let current = await storage.get(key);
  for (let attempt = 0; attempt < 6; attempt += 1) {
    if (!canUpdate(current)) return;
    const next = update(current);
    if (!next) return;
    const result = await storage.compareAndSet(key, current, next);
    if (result.swapped) return;
    current = result.current;
  }
  if (revoke && !canUpdate(await storage.get(key))) return;
  throw new Error("共享守卫原子写入冲突，请稍后重试");
}

export function revokeGuard(storage, pass) {
  const revokedAt = pass.revokedAt || new Date().toISOString();
  return updateGuard(storage, pass, current => ({
    ...current, status: "revoked", revoked: true, revokedAt,
  }), { revoke: true });
}


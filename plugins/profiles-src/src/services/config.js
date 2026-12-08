import { PLUGIN_ID, OFFICIAL_CONFIG_EVENT, SYNC_EVENT } from "../model/identity.js";
import { normalizePoolEntries } from "../model/profile-diff.js";
import { normalizeRuleItem } from "../model/rules.js";
import { readTimeoutMs as resolvePoolTimeoutMs } from "../model/timeout.js";

export function errorText(err) {
  if (!err) return "未知错误";
  if (typeof err === "string") return err.trim() || "未知错误";
  if (typeof err.message === "string" && err.message.trim()) return err.message.trim();
  return String(err);
}

export function isConflictError(cause) {
  if (!cause || typeof cause !== "object") {
    return typeof cause === "string" && (/\b409\b/.test(cause) || /AGENT_CONFIG_CONFLICT|冲突|版本.*不一致|已更新|revision/i.test(cause));
  }
  if (cause.status === 409) return true;
  if (typeof cause.code === "string" && /AGENT_CONFIG_CONFLICT|CONFLICT|REVISION|STALE/i.test(cause.code)) return true;
  if (typeof cause.message === "string") {
    if (/\b409\b/.test(cause.message) || /AGENT_CONFIG_CONFLICT|冲突|版本.*不一致|已被其他|revision/i.test(cause.message)) {
      return true;
    }
  }
  if (cause.cause && cause.cause !== cause) {
    return isConflictError(cause.cause);
  }
  return false;
}

export function normalizeLiveConfigSnapshot(configRaw, poolRaw, rulesRaw) {
  const cfg = configRaw && typeof configRaw === "object" ? configRaw : {};
  const defaultModel = typeof cfg.default_model === "string" && cfg.default_model.trim()
    ? cfg.default_model.trim()
    : (typeof cfg.defaultModel === "string" ? cfg.defaultModel.trim() : "");

  const pool = poolRaw && typeof poolRaw === "object" ? poolRaw : {};
  const poolEntries = normalizePoolEntries(pool.entries);
  const timeoutMs = resolvePoolTimeoutMs(pool);
  const maxStepsPerTurn = Number.isFinite(Number(pool.maxStepsPerTurn)) && Number(pool.maxStepsPerTurn) > 0
    ? Math.round(Number(pool.maxStepsPerTurn))
    : 0;

  const rulesObj = rulesRaw && typeof rulesRaw === "object" ? rulesRaw : {};
  const rules = Array.isArray(rulesObj.rules)
    ? rulesObj.rules.map(normalizeRuleItem).filter(Boolean)
    : [];

  return {
    loadedAt: Date.now(),
    defaultModel,
    pool: {
      revision: typeof pool.revision === "string" ? pool.revision : "",
      entries: poolEntries,
      defaultModel: typeof pool.defaultModel === "string" ? pool.defaultModel.trim() : "",
      timeoutMs,
      maxStepsPerTurn,
    },
    rules: {
      revision: typeof rulesObj.revision === "string" ? rulesObj.revision : "",
      dangerousCommandGuard: typeof rulesObj.dangerousCommandGuard === "boolean" ? rulesObj.dangerousCommandGuard : true,
      rules,
    },
  };
}

export function getActiveSessionId(ctx, eventDetail = null) {
  if (typeof eventDetail === "string" && eventDetail.trim()) {
    return eventDetail.trim();
  }
  if (eventDetail && typeof eventDetail === "object") {
    const fromObj = eventDetail.id || eventDetail.sessionId || eventDetail.session_id;
    if (typeof fromObj === "string" && fromObj.trim()) return fromObj.trim();
  }
  try {
    const id = typeof ctx?.activeSessionId === "function"
      ? ctx.activeSessionId()
      : (typeof ctx?.sessions?.activeId === "function" ? ctx.sessions.activeId() : "");
    return typeof id === "string" ? id.trim() : "";
  } catch {
    return "";
  }
}

export function extractSessionCwd(item) {
  if (!item || typeof item !== "object") return "";
  const candidates = [
    item.cwd,
    item.workspace_root,
    item.workspaceRoot,
    item.metadata?.cwd,
    item.session?.cwd,
    item.session?.workspace_root,
    item.session?.workspaceRoot,
    item.session?.metadata?.cwd,
  ];
  for (const val of candidates) {
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return "";
}

export const BROADCAST_ORIGIN_ID = `pf-${globalThis.crypto?.randomUUID?.() ?? `${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`}`;

export function broadcastConfigEvents(poolRes, rulesRes, anyChanged) {
  const target = typeof window !== "undefined" ? window : globalThis;
  if ((poolRes || rulesRes || anyChanged) && typeof window !== "undefined" && typeof window.BroadcastChannel === "function") {
    const channel = new window.BroadcastChannel("kimicode-plus.config-refresh");
    channel.postMessage({ sourceId: PLUGIN_ID, originId: BROADCAST_ORIGIN_ID });
    channel.close();
  }
  if (!target || typeof target.dispatchEvent !== "function" || typeof CustomEvent !== "function") return;
  try {
    if (poolRes) {
      target.dispatchEvent(new CustomEvent(SYNC_EVENT, {
        detail: { scope: "pool", sourceId: PLUGIN_ID },
      }));
    }
    if (rulesRes) {
      target.dispatchEvent(new CustomEvent(SYNC_EVENT, {
        detail: { scope: "rules", sourceId: PLUGIN_ID },
      }));
    }
    if (anyChanged) {
      target.dispatchEvent(new CustomEvent(OFFICIAL_CONFIG_EVENT, {
        detail: { sourceId: PLUGIN_ID },
      }));
    }
  } catch {
    // ignore headless dispatch issues
  }
}

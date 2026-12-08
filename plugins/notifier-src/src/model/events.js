

const EVENT_REPLAY_GRACE_MS = 5000;
export const EVENT_TYPES = Object.freeze([
  {
    id: "approval_needed",
    label: "需要人工审批",
    desc: "会话工具调用或操作等待人工批准时触发",
    urgent: true,
    defaultSound: "builtin:alert-double",
    feishuTemplate: "orange",
  },
  {
    id: "turn_completed",
    label: "长任务回合完成",
    desc: "主回合完成且耗时达到最小阈值时触发",
    urgent: false,
    defaultSound: "builtin:chime",
    feishuTemplate: "green",
  },
  {
    id: "turn_error",
    label: "回合异常中断",
    desc: "回合报错或执行失败中断时触发",
    urgent: true,
    defaultSound: "builtin:alert-double",
    feishuTemplate: "red",
  },
  {
    id: "quota_recovered",
    label: "额度恢复 / 续跑",
    desc: "429 额度恢复或自动续跑触发时触发",
    urgent: false,
    defaultSound: "builtin:soft-chord",
    feishuTemplate: "blue",
  },
]);
const EVENT_TYPE_MAP = Object.freeze(
  Object.fromEntries(EVENT_TYPES.map(item => [item.id, item])),
);
function formatIsoTimestamp(nowMs) {
  return new Date(nowMs).toISOString();
}
export function formatDurationSec(sec) {
  const n = Math.max(0, Math.round(Number(sec) || 0));
  if (n < 60) return `${n} 秒`;
  const m = Math.floor(n / 60);
  const rem = n % 60;
  return rem > 0 ? `${m} 分 ${rem} 秒` : `${m} 分钟`;
}

function truncateText(text, maxLen = 140) {
  const s = String(text ?? "").replace(/\s+/g, " ").trim();
  if (s.length <= maxLen) return s;
  return `${s.slice(0, maxLen - 1)}…`;
}

function stripHtmlTags(text) {
  return String(text ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const SAFE_SESSION_TITLE_MAX = 24;

export function sanitizeSessionLabel(sessionId = "", sessionTitle = "") {
  const id = stripHtmlTags(String(sessionId || "")).replace(/[^\w.-]+/g, "_");
  const title = stripHtmlTags(String(sessionTitle || ""));
  if (title) {
    return truncateText(title, SAFE_SESSION_TITLE_MAX) + (id ? ` (${id.slice(0, 8)})` : "");
  }
  if (id) {
    return id.length > 12 ? `${id.slice(0, 12)}…` : id;
  }
  return "全局";
}

export function buildMinimalApprovalNotification({ sessionId = "", sessionTitle = "", pendingCount = 1, toolCategory = "" } = {}) {
  const count = Math.max(1, Math.round(Number(pendingCount) || 1));
  const category = stripHtmlTags(String(toolCategory || "")).trim();
  const safeCategory = /^[\w\u4e00-\u9fa5 ·-]{1,20}$/.test(category) ? category : "";
  return {
    event: "approval_pending",
    title: "等待人工审批",
    summary: safeCategory
      ? `会话有 ${count} 项待审批交互（${safeCategory}），请回到 Kimi Code 客户端确认。`
      : `会话有 ${count} 项待审批交互，请回到 Kimi Code 客户端确认。`,
    sessionLabel: sanitizeSessionLabel(sessionId, sessionTitle),
  };
}

function isQuotaErrorCode(code) {
  if (code === 429) return true;
  const s = String(code ?? "").trim().toLowerCase();
  return s === "429" || s.includes("429") || s.includes("rate_limit") || s.includes("quota");
}

// Dedup keys must be stable across plugin reloads and event-pump replays, so
// they are derived only from the event's own identity fields. The consume-time
// clock (Date.now()) is never mixed in: the pump rebuilds from cursor 0 after a
// reload, and a timestamp taken at consume time would make the same historical
// event look new again.
export function stableEventTimestampMs(raw, payload = null) {
  const sources = raw && typeof raw === "object" ? [raw, payload && typeof payload === "object" ? payload : null] : [];
  for (const src of sources) {
    if (!src) continue;
    for (const field of ["timestamp", "ts", "at", "endedAt", "ended_at", "detectedAt", "createdAt", "created_at"]) {
      const value = src[field];
      if (typeof value === "number" && Number.isFinite(value) && value > 0) {
        return Math.round(value);
      }
      if (typeof value === "string" && value.trim()) {
        const parsed = Date.parse(value.trim());
        if (Number.isFinite(parsed)) return parsed;
      }
    }
  }
  return 0;
}

export function buildTurnEventKey(sessionId, turnId, outcome, timestampMs, streamIdentity = "") {
  const sid = String(sessionId || "").trim();
  const tid = String(turnId || "").trim();
  if (tid) return `turn:${sid}:${tid}:${outcome}`;
  const identity = String(streamIdentity || "").trim()
    || String(timestampMs > 0 ? timestampMs : "");
  if (identity) return `turn:${sid}:${outcome}:${identity}`;
  // No stable identity at all: return "" so the caller skips the permanent
  // dedupe ledger — a per-instance nonce keeps independent events distinct
  // instead of letting "unknown" swallow every later event.
  return "";
}

export function buildRequestErrorKey(sessionId, requestId, turnId, statusCode, errorCode, timestampMs, streamIdentity = "") {
  const sid = String(sessionId || "").trim();
  const identity = String(requestId || "").trim()
    || String(streamIdentity || "").trim()
    || String(turnId || "").trim()
    || String(timestampMs > 0 ? timestampMs : "");
  if (!identity) return "";
  const code = String(statusCode ?? errorCode ?? "").trim() || "unknown";
  return `reqerr:${sid}:${identity}:${code}`;
}

export function buildRecoveryEventKey(eventId, bootScopedSeq, timestampMs, sessionId) {
  const identity = String(eventId ?? "").trim()
    || String(bootScopedSeq ?? "").trim()
    || String(timestampMs > 0 ? timestampMs : "");
  if (!identity) return "";
  return `recovery:${identity}:${String(sessionId || "").trim()}`;
}

// Durable event identity takes precedence over process-local bus sequence
// numbers so a host restart (which resets sequence numbers to 1) never collides
// with previously persisted dedupe records. Sequence numbers are only used for
// persistent dedupe when qualified with the core's per-boot epoch (`_bootId`).
export function eventStreamIdentityOf(raw) {
  if (!raw || typeof raw !== "object") return "";
  for (const field of ["eventId", "event_id", "requestId", "request_id", "id"]) {
    const value = raw[field];
    if (value === undefined || value === null) continue;
    const text = typeof value === "number"
      ? (Number.isFinite(value) ? String(value) : "")
      : String(value).trim();
    if (text) return text;
  }
  const bootId = String(raw._bootId ?? raw.bootId ?? "").trim();
  const seqVal = raw._seq ?? raw.seq;
  if (bootId && seqVal !== undefined && seqVal !== null) {
    const seqText = typeof seqVal === "number"
      ? (Number.isFinite(seqVal) ? String(seqVal) : "")
      : String(seqVal).trim();
    if (seqText) return `${bootId}:${seqText}`;
  }
  return "";
}

export { EVENT_REPLAY_GRACE_MS, EVENT_TYPE_MAP, formatIsoTimestamp, isQuotaErrorCode, truncateText, stripHtmlTags };

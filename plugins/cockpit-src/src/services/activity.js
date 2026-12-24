import { errorText, firstNonEmptyString, parseTimestampMs } from "../model/format.js";

const IDLESS_END_WINDOW_MS = 30_000;
const MAX_ENDED_INTERACTIONS = 128;

export function turnIdOf(item) {
  return firstNonEmptyString(item?.turn_id, item?.turnId, item?.current_turn_id, item?.currentTurnId);
}

export function activityTime(event) {
  const payload = event?.payload;
  return parseTimestampMs(payload?.at ?? payload?.timestamp ?? payload?.ts ?? event?.at ?? event?.timestamp ?? event?.ts);
}

export function applyTurnBoundary(hint, event, nowMs, snapshot = {}) {
  const type = event.type;
  const turnId = turnIdOf(event) || turnIdOf(event.payload);
  const publishedMs = activityTime(event);
  if (type === "turn.started") {
    if (publishedMs && hint.turnPublishedMs && publishedMs < hint.turnPublishedMs) return false;
    hint.viewRevision = (hint.viewRevision || 0) + 1;
    hint.pending.clear();
    hint.turnId = turnId;
    hint.turnStartedMs = publishedMs || nowMs;
    hint.turnPublishedMs = publishedMs;
    hint.turnEnd = null;
    hint.lastError = "";
    return true;
  }
  const currentTurn = hint.turnId || snapshot.turnId;
  if ((turnId && currentTurn && turnId !== currentTurn)
    || (publishedMs && hint.turnPublishedMs && publishedMs < hint.turnPublishedMs)
    || (publishedMs && snapshot.updatedAtMs && publishedMs < snapshot.updatedAtMs && !turnId)) return false;
  hint.turnEnd = { turnId: turnId || currentTurn, publishedMs, receivedMs: nowMs, listUpdatedMs: snapshot.updatedAtMs || 0 };
  hint.turnPublishedMs = Math.max(Number(hint.turnPublishedMs) || 0, publishedMs);
  hint.turnStartedMs = 0;
  hint.activeTool = "";
  const payload = event.payload || {};
  hint.lastError = type === "turns.failed"
    ? (payload.code ? `回合异常（错误码 ${payload.code}）` : "回合异常中断")
    : payload.state === "failed" ? (payload.errorCode ? `回合执行失败（${payload.errorCode}）` : "回合执行失败") : "";
  return true;
}

export function isEndedTurn(hint, snapshot, nowMs) {
  const end = hint?.turnEnd;
  if (!end) return false;
  if (end.turnId && snapshot.turnId) return end.turnId === snapshot.turnId;
  if (end.publishedMs && snapshot.updatedAtMs) return snapshot.updatedAtMs <= end.publishedMs;
  return nowMs - end.receivedMs <= IDLESS_END_WINDOW_MS && (!snapshot.updatedAtMs || snapshot.updatedAtMs <= end.listUpdatedMs);
}

export function rememberEndedInteraction(hint, id, publishedMs, receivedAtMs) {
  hint.pending.delete(id);
  const previous = hint.endedIds.get(id);
  hint.endedIds.delete(id);
  hint.endedIds.set(id, { endedAtMs: Math.max(previous?.endedAtMs || 0, publishedMs), receivedAtMs });
  if (hint.endedIds.size > MAX_ENDED_INTERACTIONS) hint.endedIds.delete(hint.endedIds.keys().next().value);
}

export function safeSubscribe(ctx, scopeName, listener) {
  const subscribe = ctx?.events?.on ?? ctx?.events?.subscribe;
  if (typeof subscribe !== "function") return { dispose() {} };
  try {
    const handle = subscribe.call(ctx.events, scopeName, listener);
    if (handle && typeof handle.dispose === "function") return handle;
    if (typeof handle === "function") return { dispose: handle };
  } catch (cause) {
    ctx.log?.("warn", `订阅 ${scopeName} 事件失败：${errorText(cause)}`);
  }
  return { dispose() {} };
}

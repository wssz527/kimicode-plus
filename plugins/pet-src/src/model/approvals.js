import { WAITING_APPROVAL_STATES, firstNonEmptyString } from "./constants.js";

export function parsePendingInteraction(...values) {
  for (const raw of values) {
    if (raw === undefined) continue;
    const text = firstNonEmptyString(raw);
    const lower = text.toLowerCase();
    if (raw === null || raw === false || raw === "" || ["none", "null", "undefined"].includes(lower)) {
      return { active: false, explicitNone: true, kind: "", id: "" };
    }
    if (!text) continue;
    if (lower === "approval" || lower === "question") {
      return { active: true, kind: lower, id: "" };
    }
    return { active: true, kind: "approval", id: text };
  }
  return { active: false, kind: "", id: "" };
}

export function getEndedTimestamp(endedInteractions, id) {
  if (!endedInteractions || !id) return 0;
  if (endedInteractions instanceof Map) {
    return endedInteractions.has(id) ? (Number(endedInteractions.get(id)) || 1) : 0;
  }
  if (endedInteractions instanceof Set) {
    return endedInteractions.has(id) ? 1 : 0;
  }
  return 0;
}

export function getEndedCount(endedInteractions) {
  if (!endedInteractions) return 0;
  if (endedInteractions instanceof Map || endedInteractions instanceof Set) {
    return endedInteractions.size;
  }
  return 0;
}

export function isInteractionEnded(activityHint, interactionId, observedAtMs = 0) {
  const ended = activityHint?.endedInteractions;
  const endedAllAtMs = Number(activityHint?.endedAllAtMs) || 0;
  const obs = Number(observedAtMs) || 0;
  if (interactionId && getEndedTimestamp(ended, interactionId) > 0) {
    // A concrete interactionId recorded as ended stays ended even if server updated_at has clock skew.
    return true;
  }
  if (endedAllAtMs > 0 && (obs === 0 || endedAllAtMs >= obs)) {
    return true;
  }
  return false;
}

export function getFreshConfirmedApprovals(session, activityHint, snapshotUpdatedAtMs = 0) {
  const found = [];
  if (!activityHint?.pending || !(activityHint.pending instanceof Map) || activityHint.pending.size === 0) {
    return found;
  }
  const snapTs = Number(snapshotUpdatedAtMs) || 0;
  const turnEndedMs = Number(activityHint?.turnEndedMs) || 0;
  for (const [id, info] of activityHint.pending.entries()) {
    if (!id) continue;
    const observedAtMs = Number(info?.observedAtMs) || 0;
    if (isInteractionEnded(activityHint, id, observedAtMs)) continue;
    // Must carry a real event timestamp fresher than both any prior turn end and the lagging snapshot.
    if (observedAtMs <= 0) continue;
    if (turnEndedMs > 0 && observedAtMs <= turnEndedMs) continue;
    if (session.pendingCleared && (session.updatedAtMs === 0 || session.updatedAtMs >= observedAtMs)) {
      continue;
    }
    if (snapTs > 0 && observedAtMs <= snapTs) continue;
    found.push({
      key: `${session.id}:${id}`,
      sessionId: session.id,
      sessionTitle: session.title,
      interactionId: id,
      toolName: info?.toolName || "待审批操作",
      observedAtMs,
    });
  }
  return found;
}

export function extractSessionApprovals(session, view, activityHint, phase, { viewUpdatedAtMs = 0 } = {}) {
  const found = [];
  const seen = new Set();
  const push = (interactionId, toolName, extra = null) => {
    const key = `${session.id}:${interactionId || toolName || "pending"}`;
    if (seen.has(key)) return;
    seen.add(key);
    found.push({
      key,
      sessionId: session.id,
      sessionTitle: session.title,
      interactionId: interactionId || "",
      toolName: toolName || "待审批操作",
      ...(extra || {}),
    });
  };

  const viewTs = Number(viewUpdatedAtMs) || Number(session.updatedAtMs) || 0;
  const approvals = Array.isArray(view?.approvals) ? view.approvals : [];
  let viewValidCount = 0;
  let viewEndedCount = 0;
  for (const approval of approvals) {
    if (!approval?.id) continue;
    viewValidCount += 1;
    if (isInteractionEnded(activityHint, approval.id, viewTs)) {
      viewEndedCount += 1;
      continue;
    }
    push(approval.id, approval.toolName || (approval.questions?.length ? "交互提问" : approval.title));
  }

  for (const [id, info] of activityHint?.pending || []) {
    if (!id) continue;
    if (isInteractionEnded(activityHint, id, info?.observedAtMs)) continue;
    push(id, info?.toolName);
  }

  if (found.length > 0) return found;

  const hasPendingFlag = session.hasPendingInteraction
    || WAITING_APPROVAL_STATES.has(session.status)
    || WAITING_APPROVAL_STATES.has(session.activity);
  const pendingId = session.pendingInteractionId;
  const endedAllAtMs = Number(activityHint?.endedAllAtMs) || 0;
  const endedCount = getEndedCount(activityHint?.endedInteractions);
  const kindLabel = session.pendingInteractionKind === "question" ? "交互提问" : "待审批操作";

  // Known interaction ID: never emit an empty-ID placeholder when this ID already ended.
  if (pendingId) {
    if (isInteractionEnded(activityHint, pendingId, session.updatedAtMs)) {
      return [];
    }
    if (phase === "awaiting_approval" || (hasPendingFlag && !session.pendingCleared)) {
      push(pendingId, kindLabel);
    }
    return found;
  }

  // Anonymous/unknown interaction ID: separate explicitly ended interactions from unknown live ones.
  const allViewApprovalsEnded = viewValidCount > 0 && viewEndedCount === viewValidCount;
  const allEndedByEvent = endedAllAtMs > 0 && (session.updatedAtMs === 0 || session.updatedAtMs <= endedAllAtMs);
  const lastEndedAtMs = Number(activityHint?.lastEndedAtMs) || 0;
  const endedWithoutFreshUpdate = endedCount > 0 && (
    !phase || (lastEndedAtMs > 0 && (session.updatedAtMs === 0 || session.updatedAtMs <= lastEndedAtMs))
  );

  if (allViewApprovalsEnded || allEndedByEvent || endedWithoutFreshUpdate) {
    return [];
  }

  if (phase === "awaiting_approval" || (hasPendingFlag && !session.pendingCleared)) {
    push("", kindLabel);
  }
  return found;
}

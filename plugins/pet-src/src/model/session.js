import {
  ACTIVE_SESSION_STATES,
  ERROR_SESSION_STATES,
  SESSION_PHASES,
  firstNonEmptyString,
} from "./constants.js";
import {
  extractSessionApprovals,
  getFreshConfirmedApprovals,
  parsePendingInteraction,
} from "./approvals.js";

export function parseTimestampMs(raw) {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return raw > 1e12 ? raw : raw * 1000;
  }
  if (typeof raw === "string" && raw.trim()) {
    const asNum = Number(raw);
    if (Number.isFinite(asNum) && asNum > 0) {
      return asNum > 1e12 ? asNum : asNum * 1000;
    }
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

export function normalizeListResponse(raw) {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === "object") {
    if (Array.isArray(raw.items)) return raw.items;
    if (Array.isArray(raw.sessions)) return raw.sessions;
    if (Array.isArray(raw.data)) return raw.data;
  }
  return [];
}

export function normalizeSessionItem(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = firstNonEmptyString(raw.id, raw.session_id, raw.sessionId);
  if (!id) return null;
  const status = firstNonEmptyString(raw.status, raw.state).toLowerCase();
  const activity = firstNonEmptyString(raw.activity).toLowerCase();
  const phase = firstNonEmptyString(raw.phase).toLowerCase();
  const pendingInfo = parsePendingInteraction(raw.pending_interaction, raw.pendingInteraction);
  return {
    id,
    title: firstNonEmptyString(raw.title, raw.name) || `会话 ${id.slice(0, 8)}`,
    status,
    activity,
    phase: SESSION_PHASES.has(phase) ? phase : "",
    archived: Boolean(raw.archived),
    busy: Boolean(raw.busy),
    mainTurnActive: Boolean(raw.main_turn_active ?? raw.mainTurnActive),
    pendingInteraction: pendingInfo.active ? (pendingInfo.id || pendingInfo.kind) : "",
    pendingInteractionKind: pendingInfo.kind,
    pendingInteractionId: pendingInfo.id,
    hasPendingInteraction: pendingInfo.active,
    pendingCleared: pendingInfo.explicitNone === true,
    lastTurnReason: firstNonEmptyString(raw.last_turn_reason, raw.lastTurnReason),
    updatedAtMs: parseTimestampMs(
      raw.updated_at ?? raw.updatedAt ?? raw.last_activity ?? raw.lastActivity ?? raw.created_at ?? raw.createdAt,
    ),
    raw,
  };
}

export function isReasonAnError(reason) {
  const lower = String(reason || "").toLowerCase();
  if (!lower) return false;
  return (
    lower.includes("error")
    || lower.includes("fail")
    || lower.includes("timeout")
    || lower.includes("429")
    || lower.includes("rate_limit")
    || lower.includes("crash")
    || lower.includes("exception")
  );
}

export function classifyPetSession(session, view, hint) {
  const viewSession = view?.session ? normalizeSessionItem({ ...view.session, id: session.id }) : null;
  const rawViewPhase = firstNonEmptyString(view?.session?.phase, view?.phase).toLowerCase();
  const validViewPhase = SESSION_PHASES.has(rawViewPhase) ? rawViewPhase : "";

  let phase = session.phase || validViewPhase;
  if (
    session.phase
    && validViewPhase
    && viewSession
    && viewSession.updatedAtMs > 0
    && session.updatedAtMs > 0
    && viewSession.updatedAtMs > session.updatedAtMs
  ) {
    phase = validViewPhase;
  }

  const effectiveUpdatedAtMs = Math.max(session.updatedAtMs || 0, viewSession?.updatedAtMs || 0);
  const turnEnded = Boolean(hint?.turnEndedMs > 0 && effectiveUpdatedAtMs <= hint.turnEndedMs);
  const failureReason = firstNonEmptyString(
    hint?.lastError,
    view?.turnsError,
    session.lastTurnReason,
    session.status,
    "会话异常中断",
  );

  // P2-01: Confirmed live pending approvals fresher than both a lagging snapshot and prior turnEndedMs take precedence over lagging phases.
  const freshConfirmed = getFreshConfirmedApprovals(session, hint, effectiveUpdatedAtMs);
  if (freshConfirmed.length > 0) {
    return { approvals: freshConfirmed };
  }

  if (phase && !(turnEnded && (phase === "running" || phase === "awaiting_approval"))) {
    if (phase === "awaiting_approval") {
      const approvals = extractSessionApprovals(session, view, hint, phase, {
        viewUpdatedAtMs: viewSession?.updatedAtMs || session.updatedAtMs,
      });
      if (approvals.length > 0) return { approvals };
      // P1-04: Lagging awaiting_approval whose interactions explicitly ended falls through cleanly.
    } else {
      return { phase, reason: failureReason };
    }
  }

  const pending = session.pendingCleared || turnEnded
    ? []
    : extractSessionApprovals(session, view, hint, "", {
      viewUpdatedAtMs: viewSession?.updatedAtMs || session.updatedAtMs,
    });
  if (pending.length) return { approvals: pending };

  const vs = viewSession || normalizeSessionItem({ ...view?.session, id: session.id });
  const listIdle = session.status === "idle" || session.activity === "idle";
  const viewIdle = vs.status === "idle" || vs.activity === "idle";
  const listRunning = session.busy || session.mainTurnActive || ACTIVE_SESSION_STATES.has(session.activity)
    || (!listIdle && ACTIVE_SESSION_STATES.has(session.status));
  const viewRunning = vs.busy || vs.mainTurnActive
    || ACTIVE_SESSION_STATES.has(vs.activity) || (!viewIdle && ACTIVE_SESSION_STATES.has(vs.status));
  const running = !turnEnded && (listRunning || (!listIdle && viewRunning));
  const error = ERROR_SESSION_STATES.has(session.status) || ERROR_SESSION_STATES.has(session.activity)
    || (!listIdle && (ERROR_SESSION_STATES.has(vs.status) || ERROR_SESSION_STATES.has(vs.activity)))
    || (typeof view?.turnsError === "string" && view.turnsError !== hint?.ignoredTurnsError && view.turnsError.trim())
    || (!running && (hint?.lastError || isReasonAnError(session.lastTurnReason)));
  if (error) return { phase: "error", reason: failureReason };
  return { phase: running ? "running" : "idle" };
}

export function classifySessionSummary({ rawSessions = [], viewsById = new Map(), activityById = new Map() } = {}) {
  const approvals = [];
  const errors = [];
  const running = [];
  const sessions = rawSessions.map(normalizeSessionItem).filter(Boolean);

  for (const session of sessions) {
    if (session.archived) continue;
    const view = viewsById.get(session.id) || null;
    const hint = activityById.get(session.id) || null;

    const result = classifyPetSession(session, view, hint);
    const item = { sessionId: session.id, sessionTitle: session.title };
    if (result.approvals) approvals.push(...result.approvals);
    else if (result.phase === "error") errors.push({ ...item, reason: result.reason });
    else if (result.phase === "running" || result.phase === "background") running.push(item);
  }

  return {
    approvals,
    errors,
    running,
    scannedCount: sessions.length,
  };
}

import { isReasonAnError, ACTIVE_SESSION_STATES, SESSION_PHASES, ERROR_SESSION_STATES, WAITING_APPROVAL_STATES } from "../../../build/shared/session.js";
export { isReasonAnError, ACTIVE_SESSION_STATES, SESSION_PHASES, ERROR_SESSION_STATES, WAITING_APPROVAL_STATES };
import { isEndedTurn, turnIdOf } from "../services/activity.js";
import { DEFAULT_SETTINGS } from "../services/storage.js";
import { parseTimestampMs, shortWorkdir, firstNonEmptyString, truncateText } from "./format.js";
import { mergeSessionTasks } from "./task-progress.js";
import { taskInstanceKey, taskSlot, observeTaskRestart, taskHasBlockingState, evaluateTerminalErrorVisibility, isDefinitelyTerminalError } from "./task-failure.js";
import { guardAlertKey, mergeGuardAlerts, sameTaskExecution } from "./guard-alerts.js";
import { mergeRelayStatus } from "./relay-status.js";

export function parsePendingInteraction(...values) {
  for (const raw of values) {
    const text = firstNonEmptyString(raw);
    if (!text) continue;
    const lower = text.toLowerCase();
    if (lower === "none" || lower === "null" || lower === "undefined") {
      return { active: false, explicitNone: true, kind: "", id: "" };
    }
    if (lower === "approval" || lower === "question") {
      return { active: true, explicitNone: false, kind: lower, id: "" };
    }
    return { active: true, explicitNone: false, kind: "approval", id: text };
  }
  return { active: false, explicitNone: false, kind: "", id: "" };
}

export function viewHasExplicitApprovalSchema(view) {
  return Boolean(view && Object.hasOwn(view, "approvals"));
}

export function currentApprovals(view) {
  return Array.isArray(view?.approvals) ? view.approvals.filter(item => typeof item?.id === "string" && item.id) : [];
}

export function viewHasActiveApprovals(view) {
  return viewHasExplicitApprovalSchema(view) ? currentApprovals(view).length > 0
    : parsePendingInteraction(view?.session?.pending_interaction).active;
}

export function collectLiveViewInteractionIds(view) {
  return new Set(currentApprovals(view).map(item => item.id));
}

export function stripApprovalsFromView(view, targetInteractionId = null) {
  const approvals = targetInteractionId ? currentApprovals(view).filter(item => item.id !== targetInteractionId) : [];
  const session = view.session && { ...view.session };
  if (session && !approvals.length) {
    session.pending_interaction = "none";
    for (const key of ["status", "activity"]) {
      if (WAITING_APPROVAL_STATES.has(String(session[key]).toLowerCase())) session[key] = "idle";
    }
  }
  return { ...view, session, approvals };
}

export function normalizeSessionItem(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = firstNonEmptyString(raw.id, raw.session_id, raw.sessionId);
  if (!id) return null;
  const status = firstNonEmptyString(raw.status, raw.state).toLowerCase();
  const activity = firstNonEmptyString(raw.activity).toLowerCase();
  const phase = firstNonEmptyString(raw.phase).toLowerCase();
  const cwd = firstNonEmptyString(raw.cwd, raw.workspace, raw.workdir);
  const model = firstNonEmptyString(
    raw.model,
    raw.agent_config?.model,
    raw.agentConfig?.model,
    raw.agent?.model,
  );
  const updatedAtMs = parseTimestampMs(
    raw.updated_at ?? raw.updatedAt ?? raw.last_activity ?? raw.lastActivity ?? raw.lastTouched ?? raw.created_at ?? raw.createdAt,
  );
  const rawUsage = raw.usage && typeof raw.usage === "object" ? raw.usage : null;
  const contextTokens = Number(rawUsage?.context_tokens ?? rawUsage?.contextTokens);
  const contextLimit = Number(rawUsage?.context_limit ?? rawUsage?.contextLimit);
  const usage = Number.isFinite(contextTokens) && contextTokens >= 0
    ? {
        contextTokens,
        contextLimit: Number.isFinite(contextLimit) && contextLimit > 0 ? contextLimit : 0,
        percent: Number.isFinite(contextLimit) && contextLimit > 0
          ? Math.min(100, Math.round((contextTokens / contextLimit) * 100))
          : null,
      }
    : null;

  const pendingInfo = parsePendingInteraction(raw.pending_interaction, raw.pendingInteraction);

  return {
    id,
    title: firstNonEmptyString(raw.title, raw.name) || `会话 ${id.slice(0, 8)}`,
    cwd,
    cwdShort: shortWorkdir(cwd),
    model,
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
    lastTurnReason: firstNonEmptyString(raw.last_turn_reason, raw.lastTurnReason),
    updatedAtMs,
    usage,
    raw,
  };
}

export function parseApprovalObject(item, session, activityHint, firstSeenMap, nowMs) {
  const interactionId = typeof item.id === "string" ? item.id.trim() : "";
  const question = item.questions?.[0];
  const isQuestion = item.kind === "question" || Boolean(question);
  const toolName = firstNonEmptyString(item.toolName, activityHint?.toolName, isQuestion ? "交互提问" : "", item.title) || "待审批操作";
  const summary = firstNonEmptyString(item.detail, question?.question, question?.header, item.title !== toolName ? item.title : "");

  const seenKey = `${session.id}:${interactionId || toolName}`;
  const explicitTs = parseTimestampMs(
    item.createdAt ?? item.created_at ?? item.requestedAt ?? item.requested_at ?? item.at ?? item.timestamp,
  );
  let waitingSinceMs = explicitTs || activityHint?.sinceMs || 0;
  if (!waitingSinceMs && firstSeenMap) {
    if (!firstSeenMap.has(seenKey)) {
      firstSeenMap.set(seenKey, session.updatedAtMs && session.updatedAtMs <= nowMs ? session.updatedAtMs : nowMs);
    }
    waitingSinceMs = firstSeenMap.get(seenKey);
  }
  if (!waitingSinceMs) waitingSinceMs = session.updatedAtMs || nowMs;

  return {
    key: seenKey,
    sessionId: session.id,
    sessionTitle: session.title,
    cwd: session.cwd,
    cwdShort: session.cwdShort,
    model: session.model,
    interactionId,
    kind: isQuestion ? "question" : "approval",
    toolName,
    summary: summary || "请在确认操作内容后批准或拒绝",
    waitingSinceMs,
    waitingMs: Math.max(0, nowMs - waitingSinceMs),
    canDirectApprove: Boolean(interactionId) && !isQuestion,
  };
}

function allEndedSinceView(activityHint, viewFetchedAt) {
  const received = Number(activityHint?.allEndedReceivedMs) || 0;
  return received > 0 && (!viewFetchedAt || received >= viewFetchedAt);
}

export function extractPendingApprovals(session, view, activityHint, firstSeenMap, nowMs = Date.now(), viewFetchedAt = 0) {
  const results = [];
  const seenIds = new Set();
  const endedByAllSinceView = allEndedSinceView(activityHint, viewFetchedAt);
  const isEndedInHint = interactionId => {
    if (activityHint?.optimisticApprovals?.has(interactionId)) return true;
    if (!interactionId || !activityHint?.endedIds) return false;
    const entry = activityHint.endedIds.get(interactionId);
    if (!entry) return false;
    const endedReceived = typeof entry === "number" ? entry : (Number(entry.receivedAtMs) || Number(entry.endedAtMs) || 0);
    return !viewFetchedAt || endedReceived >= viewFetchedAt;
  };
  const push = (candidate, { fromLiveHint = false } = {}) => {
    if (!candidate) return;
    if (!fromLiveHint) {
      if (endedByAllSinceView) return;
      if (candidate.interactionId && isEndedInHint(candidate.interactionId)) return;
    }
    const dedupeKey = candidate.interactionId ? `id:${candidate.interactionId}` : `key:${candidate.key}`;
    if (seenIds.has(dedupeKey)) return;
    seenIds.add(dedupeKey);
    results.push(candidate);
  };

  const viewAuthoritative = viewHasExplicitApprovalSchema(view);
  const viewApprovals = currentApprovals(view);
  const viewPendingInfo = parsePendingInteraction(view?.session?.pending_interaction, view?.session?.pendingInteraction);
  const sessionPendingExplicitNone = parsePendingInteraction(session.raw?.pending_interaction).explicitNone;
  const viewExplicitlyCleared = viewAuthoritative && !viewApprovals.length && !viewPendingInfo.active;
  for (const item of viewApprovals) {
    push(parseApprovalObject(item, session, activityHint, firstSeenMap, nowMs));
  }

  if (activityHint?.pending && activityHint.pending.size > 0) {
    for (const [interactionId, info] of activityHint.pending.entries()) {
      if (activityHint.optimisticApprovals?.has(interactionId)) continue;
      const publishedMs = Number(info?.publishedMs) || 0;
      const receivedMs = Number(info?.receivedMs) || Number(info?.sinceMs) || 0;
      const endedEntry = activityHint.endedIds?.get(interactionId);
      if (endedEntry) {
        const endedAt = typeof endedEntry === "number" ? endedEntry : (Number(endedEntry.endedAtMs) || 0);
        const endedRecv = typeof endedEntry === "number" ? endedEntry : (Number(endedEntry.receivedAtMs) || 0);
        if (publishedMs > 0 ? publishedMs <= endedAt : receivedMs <= endedRecv) continue;
      }
      if (viewExplicitlyCleared) {
        // Require a publish-side timestamp strictly newer than the authoritative
        // view fetch so late-delivered SSE frames from before the clear cannot
        // resurrect an already-resolved approval.
        const viewUpdatedMs = parseTimestampMs(view.session?.updated_at ?? view.session?.updatedAt);
        if (!(publishedMs && viewUpdatedMs ? publishedMs > viewUpdatedMs : receivedMs > viewFetchedAt)) continue;
      } else if (!view && sessionPendingExplicitNone && !WAITING_APPROVAL_STATES.has(session?.status) && !WAITING_APPROVAL_STATES.has(session?.activity)) {
        if (!(publishedMs > 0 && session?.updatedAtMs > 0 && publishedMs > session.updatedAtMs)) continue;
      }
      push(parseApprovalObject({
        id: interactionId,
        kind: info.kind,
        toolName: info.toolName,
        createdAt: info.sinceMs,
      }, session, info, firstSeenMap, nowMs), { fromLiveHint: true });
    }
  }

  if (results.length === 0) {
    const pendingInfo = view?.session && (view.session.pending_interaction !== undefined || view.session.pendingInteraction !== undefined)
      ? viewPendingInfo
      : parsePendingInteraction(session.pendingInteraction);
    const isPendingQuestion = pendingInfo.kind === "question";
    const pendingId = pendingInfo.id || (!viewAuthoritative ? (session.pendingInteractionId || "") : "");
    const viewStatus = firstNonEmptyString(view?.session?.status, view?.session?.activity).toLowerCase();
    const hasApprovalFlag = (viewExplicitlyCleared || endedByAllSinceView || (pendingId && isEndedInHint(pendingId)))
      ? false
      : Boolean(
          pendingInfo.active
          || (!viewAuthoritative && session.hasPendingInteraction)
          || WAITING_APPROVAL_STATES.has(view?.session ? viewStatus : session.status)
          || WAITING_APPROVAL_STATES.has(view?.session ? viewStatus : session.activity),
        );
    if (hasApprovalFlag) {
      push(parseApprovalObject({
        id: pendingId,
        kind: isPendingQuestion ? "question" : "approval",
        toolName: activityHint?.toolName || (isPendingQuestion ? "等待回复" : "待审批操作"),
        detail: isPendingQuestion
          ? "对话正在等待回复，请打开对话直接回复"
          : "对话有待确认操作，请刷新或打开对话处理",
      }, session, activityHint, firstSeenMap, nowMs));
    }
  }

  return results;
}

function lastNonProbe(entries) {
  if (!Array.isArray(entries)) return null;
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if (entries[i] && entries[i].origin?.kind !== "keepalive_probe") return entries[i];
  }
  return null;
}

// List evidence is captured before starting the view read and checked again
// at dispatch. An explicit turn boundary also invalidates an unchanged list.
export function approvalListIdentity(session) {
  return JSON.stringify([session.phase, session.status, session.activity, session.updatedAtMs,
    session.raw.pending_interaction ?? session.raw.pendingInteraction, turnIdOf(session.raw)]);
}

export function approvalTurnMatches(session, view, hint) {
  const listTurn = turnIdOf(session.raw);
  const last = lastNonProbe(view?.turns);
  const turns = [turnIdOf(view?.session), turnIdOf(view), turnIdOf(last) || last?.id].filter(Boolean);
  const expected = hint?.turnStartedMs && hint.turnId || listTurn;
  if (listTurn && listTurn !== expected) return false;
  // A generic pending flag or a recycled interaction id does not identify a turn.
  return !expected || (turns.length > 0 && turns.every(turn => turn === expected));
}

export function detectSessionError(session, view, activityHint, isRunningNow) {
  const viewStatus = firstNonEmptyString(view?.session?.status).toLowerCase();
  const viewActivity = firstNonEmptyString(view?.session?.activity).toLowerCase();
  if (session.status === "recovering" || session.activity === "recovering" || viewStatus === "recovering" || viewActivity === "recovering") {
    return { kind: "recovering", label: "恢复中", reason: "会话正在从异常中断恢复，如持续停滞可尝试中止回合" };
  }
  if (ERROR_SESSION_STATES.has(session.status) || ERROR_SESSION_STATES.has(session.activity) || ERROR_SESSION_STATES.has(viewStatus)) {
    const code = firstNonEmptyString(session.raw?.errorCode, session.raw?.error, view?.turnsError);
    return { kind: "error", label: "报错中断", reason: code || `会话状态异常（${session.status || viewStatus || session.activity}）` };
  }
  if (typeof view?.turnsError === "string" && view.turnsError.trim()) {
    return { kind: "error", label: "报错中断", reason: view.turnsError.trim() };
  }

  if (!isRunningNow) {
    const latestTurn = lastNonProbe(view?.turns);
    if (latestTurn) {
      const turnErr = latestTurn?.error;
      const turnOutcome = firstNonEmptyString(latestTurn?.outcome, latestTurn?.status, latestTurn?.end_reason).toLowerCase();
      if (turnErr && (turnErr.message || turnErr.code)) {
        const parts = [turnErr.code, turnErr.message].filter(Boolean);
        return { kind: "error", label: "报错中断", reason: parts.join("：") };
      }
      if (turnOutcome === "failed" || turnOutcome === "error" || turnOutcome === "timeout" || turnOutcome === "rate_limited") {
        return { kind: "error", label: "报错中断", reason: `最近回合结束异常（${turnOutcome}）` };
      }
    }
    const lastMsg = lastNonProbe(view?.messages);
    if (lastMsg && (lastMsg?.role === "error" || lastMsg?.errorCode)) {
      const msg = firstNonEmptyString(lastMsg.text, lastMsg.errorCode) || "最近消息包含错误";
      return { kind: "error", label: "报错中断", reason: truncateText(msg, 180) };
    }
  }

  if (!isRunningNow && isReasonAnError(session.lastTurnReason)) {
    return { kind: "error", label: "报错中断", reason: `最近回合异常：${session.lastTurnReason}` };
  }

  if (!isRunningNow && activityHint?.lastError) {
    return { kind: "error", label: "报错中断", reason: activityHint.lastError };
  }

  return null;
}

export function resolveLastProgressMs(session, view, activityHint, runningSinceMap, nowMs) {
  const candidates = [
    session.updatedAtMs,
    parseTimestampMs(view?.session?.updated_at ?? view?.session?.updatedAt),
    activityHint?.lastActivityMs || 0,
  ];
  const lastTurn = lastNonProbe(view?.turns);
  const lastStep = lastNonProbe(lastTurn?.steps);
  candidates.push(parseTimestampMs(lastTurn?.ended_at ?? lastTurn?.started_at));
  candidates.push(parseTimestampMs(lastStep?.ended_at ?? lastStep?.started_at));
  candidates.push(parseTimestampMs(lastNonProbe(view?.messages)?.at));
  const latest = Math.max(0, ...candidates.filter(v => Number.isFinite(v) && v > 0));
  if (latest > 0) return latest;
  if (runningSinceMap) {
    if (!runningSinceMap.has(session.id)) runningSinceMap.set(session.id, nowMs);
    return runningSinceMap.get(session.id);
  }
  return nowMs;
}

export function resolveRunStartMs(session, view, activityHint, runningSinceMap, nowMs) {
  if (activityHint?.turnStartedMs > 0) return activityHint.turnStartedMs;
  const lastTurn = lastNonProbe(view?.turns);
  if (lastTurn) {
    const started = parseTimestampMs(lastTurn?.started_at ?? lastTurn?.startedAt);
    if (started > 0 && !lastTurn?.ended_at && !lastTurn?.endedAt) {
      return started;
    }
  }
  if (runningSinceMap) {
    if (!runningSinceMap.has(session.id)) {
      runningSinceMap.set(session.id, session.updatedAtMs && session.updatedAtMs <= nowMs ? session.updatedAtMs : nowMs);
    }
    return runningSinceMap.get(session.id);
  }
  return session.updatedAtMs || nowMs;
}

/**
 * Shared running-eligibility decision used by both classifyCockpitSessions and
 * updateSessionClassification (after Guard / ignore / snooze merging).
 */
export function resolveSessionRunningEligibility({
  hasApproval = false,
  phase = "",
  errorInfo = null,
  turnEnded = false,
  mainTurnActive = false,
  hasHealthyBackground = false,
  hasUnexplainedBackground = false,
  hasSessionBlockingIssue = false,
} = {}) {
  if (hasApproval || phase === "awaiting_approval") return { canRun: false, isBackground: false };
  if (phase === "error" || phase === "idle" || errorInfo || hasSessionBlockingIssue) {
    return { canRun: false, isBackground: false };
  }
  if (!turnEnded && mainTurnActive) {
    return { canRun: true, isBackground: false };
  }
  if (hasHealthyBackground || hasUnexplainedBackground) {
    return { canRun: true, isBackground: true };
  }
  return { canRun: false, isBackground: false };
}

export function classifyCockpitSessions({
  rawSessions,
  viewsById = new Map(),
  viewFetchedAtById = new Map(),
  staleApprovalViews = new Set(),
  staleDisplayViews = new Set(),
  tasksById = new Map(),
  activityById = new Map(),
  firstSeenApprovals = new Map(),
  runningSinceMap = new Map(),
  stallMinutes = DEFAULT_SETTINGS.stallMinutes,
  subagentStallMinutes = DEFAULT_SETTINGS.subagentStallMinutes,
  taskObservations = new Map(),
  hiddenStore = null,
  observeTerminal = null,
  nowMs = Date.now(),
}) {
  const approvals = [];
  const stalledOrError = [];
  const suspected = [];
  const running = [];
  const recentIdle = [];
  const idleCandidates = [];
  const archivedLocalIndex = new Map();
  const sessionMetaById = new Map();
  let scannedCount = 0;
  let nextExpiryMs = 0;

  const trackExpiry = ms => {
    if (ms > nowMs && (!nextExpiryMs || ms < nextExpiryMs)) nextExpiryMs = ms;
  };

  for (const raw of rawSessions || []) {
    const session = normalizeSessionItem(raw);
    if (!session) continue;
    scannedCount += 1;

    const view = viewsById.get(session.id) || null;
    const viewFetchedAt = Number(viewFetchedAtById?.get?.(session.id)) || 0;
    const extraTasks = tasksById.get(session.id);
    const activityHint = activityById.get(session.id) || null;
    const turnId = turnIdOf(raw);
    const turnEnded = isEndedTurn(activityHint, { turnId, updatedAtMs: session.updatedAtMs }, nowMs);
    const listIdle = session.phase ? session.phase === "idle"
      : !session.busy && !session.mainTurnActive && (session.status === "idle" || session.activity === "idle");
    const currentView = turnEnded || listIdle ? null : view;
    const viewSession = currentView?.session;
    const viewPhase = firstNonEmptyString(viewSession?.phase, currentView?.phase).toLowerCase();
    const viewUpdatedMs = parseTimestampMs(viewSession?.updated_at ?? viewSession?.updatedAt);
    const viewTurnId = turnIdOf(viewSession);
    const viewIsFreshForList = (!viewUpdatedMs || !session.updatedAtMs || viewUpdatedMs >= session.updatedAtMs)
      && (!viewFetchedAt || !session.updatedAtMs || viewFetchedAt >= session.updatedAtMs || viewUpdatedMs > session.updatedAtMs)
      && (!viewTurnId || !turnId || viewTurnId === turnId);
    const currentPhaseEvidence = viewIsFreshForList && (viewUpdatedMs || viewFetchedAt || !session.updatedAtMs);
    const reportedPhase = session.phase || (currentPhaseEvidence && SESSION_PHASES.has(viewPhase) ? viewPhase : "");
    const phase = turnEnded && (reportedPhase === "running" || reportedPhase === "awaiting_approval") ? "" : reportedPhase;
    let isBackground = phase === "background";

    const viewPendingInfo = viewSession?.pending_interaction !== undefined || viewSession?.pendingInteraction !== undefined
      ? parsePendingInteraction(viewSession.pending_interaction, viewSession.pendingInteraction)
      : null;

    const viewConfirmed = Boolean(currentView && currentPhaseEvidence && !staleApprovalViews.has(session.id)
      && approvalTurnMatches(session, currentView, activityHint)
      && !(!session.phase && session.status === "error" && !session.hasPendingInteraction)
      && (!viewSession?.id || viewSession.id === session.id));
    const viewNewerApproval = viewConfirmed && viewPhase === "awaiting_approval" && viewUpdatedMs > session.updatedAtMs
      && !turnEnded && session.phase !== "error" && session.phase !== "idle";
    const listPending = parsePendingInteraction(raw.pending_interaction, raw.pendingInteraction);
    const viewCanSupplyApproval = viewConfirmed && !listPending.explicitNone
      && viewPhase !== "idle" && viewPhase !== "error";
    const effectivePhase = viewNewerApproval ? "awaiting_approval" : phase;
    const preferDetail = currentPhaseEvidence && !staleDisplayViews.has(session.id)
      && (!session.updatedAtMs || viewFetchedAt > session.updatedAtMs);
    const display = (listValue, ...details) => preferDetail
      ? firstNonEmptyString(...details, listValue) : firstNonEmptyString(listValue, ...details);
    const cwd = display(session.cwd, viewSession?.cwd);
    const mergedSession = viewSession
      ? {
          ...session,
          title: display(firstNonEmptyString(raw.title, raw.name), viewSession.title, viewSession.name) || session.title,
          cwd,
          cwdShort: shortWorkdir(cwd),
          model: display(session.model, viewSession.model, currentView.agent?.model, viewSession.agent_config?.model),
          busy: viewIsFreshForList ? Boolean(viewSession.busy ?? session.busy) : session.busy,
          mainTurnActive: viewIsFreshForList ? Boolean(viewSession.main_turn_active ?? session.mainTurnActive) : session.mainTurnActive,
          status: firstNonEmptyString(viewIsFreshForList ? viewSession.status : session.status, session.status).toLowerCase(),
          activity: firstNonEmptyString(viewIsFreshForList ? viewSession.activity : session.activity, session.activity).toLowerCase(),
          usage: session.usage || (viewSession.usage ? normalizeSessionItem(viewSession)?.usage : null),
          ...(viewPendingInfo && viewCanSupplyApproval
            ? {
                pendingInteraction: viewPendingInfo.active ? (viewPendingInfo.id || viewPendingInfo.kind) : "",
                pendingInteractionKind: viewPendingInfo.kind,
                pendingInteractionId: viewPendingInfo.id,
                hasPendingInteraction: viewPendingInfo.active,
              }
            : {}),
        }
      : session;

    const tasks = effectivePhase === "idle" || (!effectivePhase && listIdle)
      ? [] : mergeSessionTasks(mergedSession.id, isBackground ? view : currentView, extraTasks, activityHint, {
        nowMs, shellStallMinutes: stallMinutes, subagentStallMinutes, taskObservations,
      });
    const activeTasks = tasks.filter(task => task.active);
    if (!effectivePhase && activeTasks.length && !session.busy && !session.mainTurnActive && !ACTIVE_SESSION_STATES.has(session.activity) && !ACTIVE_SESSION_STATES.has(session.status)) isBackground = true;

    const effectiveViewForApprovals = viewCanSupplyApproval ? currentView : null;
    const sessionApprovals = effectivePhase === "awaiting_approval" || (!effectivePhase && !turnEnded)
      ? extractPendingApprovals(mergedSession, effectiveViewForApprovals, activityHint, firstSeenApprovals, nowMs, viewFetchedAt) : [];
    if (effectivePhase === "awaiting_approval" && sessionApprovals.length === 0
        && !allEndedSinceView(activityHint, viewFetchedAt) && !activityHint?.endedIds?.has(session.pendingInteractionId)
        && !(session.pendingInteractionId ? activityHint?.optimisticApprovals?.has(session.pendingInteractionId) : activityHint?.optimisticApprovals?.size)) {
      const source = session.hasPendingInteraction ? session : mergedSession;
      sessionApprovals.push(parseApprovalObject({ id: source.pendingInteractionId, kind: source.pendingInteractionKind },
        mergedSession, activityHint, firstSeenApprovals, nowMs));
    }
    const confirmations = currentApprovals(effectiveViewForApprovals);
    const listIdConfirmed = !listPending.id || confirmations.some(item => item.id === listPending.id);
    for (const approval of sessionApprovals) {
      const detail = confirmations.find(item => item.id === approval.interactionId);
      const hint = activityHint?.pending?.get(approval.interactionId);
      const asksQuestion = listPending.kind === "question"
        || viewPendingInfo?.kind === "question" || hint?.kind === "question";
      const matchesPending = !viewPendingInfo?.id || viewPendingInfo.id === approval.interactionId
        || confirmations.some(item => item.id === viewPendingInfo.id);
      const legacyDetail = Boolean(approval.interactionId) && !viewHasExplicitApprovalSchema(effectiveViewForApprovals)
        && viewPendingInfo?.id === approval.interactionId && (!listPending.id || listPending.id === approval.interactionId);
      const expectedTurn = activityHint?.turnStartedMs && activityHint.turnId || turnId;
      const wrongTurn = expectedTurn && turnIdOf(detail) && turnIdOf(detail) !== expectedTurn;
      approval.confirmed = Boolean(viewCanSupplyApproval && !wrongTurn && (detail || legacyDetail)
        && (listIdConfirmed || legacyDetail) && matchesPending && !viewPendingInfo?.explicitNone);
      approval.canDirectApprove = Boolean(approval.canDirectApprove && approval.confirmed && !asksQuestion);
      // Object identity binds a detached callback to this exact view response.
      approval.viewRevision = activityHint?.viewRevision || 0;
      approval.listIdentity = approvalListIdentity(session);
      approval.evidence = approval.confirmed ? effectiveViewForApprovals : null;
    }
    const hasApproval = sessionApprovals.length > 0;
    approvals.push(...sessionApprovals);

    const viewStatus = viewIsFreshForList ? firstNonEmptyString(currentView?.session?.status).toLowerCase() : "";
    const viewActivity = viewIsFreshForList ? firstNonEmptyString(currentView?.session?.activity).toLowerCase() : "";
    const viewIdle = viewStatus === "idle" || viewActivity === "idle";
    const explicitMainTurn = effectivePhase === "running"
      || (!effectivePhase && !turnEnded && Boolean(
        session.mainTurnActive
        || (viewIsFreshForList && currentView?.session?.main_turn_active)
        || ACTIVE_SESSION_STATES.has(session.activity)
        || ACTIVE_SESSION_STATES.has(viewActivity)
        || (!listIdle && !isBackground && ACTIVE_SESSION_STATES.has(session.status))
        || (!viewIdle && !isBackground && ACTIVE_SESSION_STATES.has(viewStatus))
      ));
    // Plain `busy=true` without `main_turn_active` or explicit running status
    // combined with task anomalies must NOT assume the main turn is active.
    const mainTurnActive = explicitMainTurn || (!effectivePhase && !turnEnded && Boolean(session.busy || (viewIsFreshForList && currentView?.session?.busy)) && !isBackground && !tasks.some(t => t.level === "confirmed_anomaly" || taskHasBlockingState(t)));
    const isRunning = effectivePhase ? (effectivePhase === "running" || isBackground) : activeTasks.length > 0 || (!turnEnded && mainTurnActive);

    // Apply terminal error visibility BEFORE issueTasks splitting, without
    // mutating evaluateTaskProgress raw level/facts.
    const visibleIssueTasks = [];
    for (const task of tasks) {
      observeTaskRestart(task, hiddenStore, nowMs);
      if (task.level === "long_running") continue;
      if (task.interactionId && sessionApprovals.some(approval => approval.interactionId === task.interactionId)) continue;
      const taskItem = {
        ...task,
        sessionId: mergedSession.id,
        turnId: firstNonEmptyString(task.turnId, task.turn_id),
      };
      if (task.endedAtMs) observeTerminal?.(taskItem, nowMs);
      const visibility = evaluateTerminalErrorVisibility(taskItem, { hiddenStore, nowMs });
      if (visibility.eligible && visibility.visible) {
        const wakeAt = visibility.nextCheckAtMs || visibility.expiresAtMs;
        if (wakeAt > nowMs) trackExpiry(wakeAt);
      }
      if (!visibility.visible) {
        // Record archived/expired local terminal instance so legacy Guard alerts cannot resurrect it (P1-10).
        if (visibility.archived) {
          archivedLocalIndex.set(guardAlertKey(taskItem), { ...taskItem, archived: true });
        }
        continue;
      }
      visibleIssueTasks.push({
        ...task,
        failureAtMs: visibility.failureAtMs,
        expiresAtMs: visibility.expiresAtMs,
      });
    }

    const confirmed = visibleIssueTasks.filter(task => task.level === "confirmed_anomaly").sort((a, b) => b.stalledMs - a.stalledMs);
    const concerns = visibleIssueTasks.filter(task => task.level === "suspected_stall").sort((a, b) => b.stalledMs - a.stalledMs);

    // Check healthy background instances: exclude blocked/paused/waiting states AND confirmed anomalies (P1-13).
    const healthyBackgroundTasks = activeTasks.filter(t => t.level !== "confirmed_anomaly" && !taskHasBlockingState(t));
    const hasOutstandingTasks = tasks.some(t => t.active || taskHasBlockingState(t) || t.retrying
      || /^(running|started|retrying|pending|queued|active|in_progress|streaming)$/.test(t.rawStatus));
    const hasHealthyBackground = healthyBackgroundTasks.length > 0;
    const hasUnexplainedBackground = isBackground && tasks.length === 0 && !confirmed.length && !concerns.length;

    if (mergedSession.archived && !hasApproval && !isRunning && !confirmed.length) {
      continue;
    }

    // A missed turn.started can leave lastError set on older, phase-less
    // hosts. Only supersede it with evidence from a newer turn, never by age.
    const end = activityHint?.turnEnd;
    const newerTurn = end && !turnEnded && session.updatedAtMs > (end.publishedMs || end.receivedMs)
      && ((end.turnId && turnId && end.turnId !== turnId)
        || (listIdle && /^(completed|succeeded|success)$/i.test(session.lastTurnReason)));
    const errorHint = newerTurn ? null : activityHint;
    const errorInfo = effectivePhase === "error" ? {
      kind: "error", label: "报错中断",
      reason: firstNonEmptyString(errorHint?.lastError, currentView?.turnsError, session.lastTurnReason, "会话异常中断"),
    } : !effectivePhase ? detectSessionError(session, viewIsFreshForList ? currentView : null, errorHint, mainTurnActive || hasHealthyBackground) : null;

    const eligibility = resolveSessionRunningEligibility({
      hasApproval,
      phase: effectivePhase,
      errorInfo,
      turnEnded,
      mainTurnActive,
      hasHealthyBackground,
      hasUnexplainedBackground,
      hasSessionBlockingIssue: false,
    });
    if (!eligibility.canRun) {
      runningSinceMap.delete(mergedSession.id);
    }

    const lastProgressMs = resolveLastProgressMs(mergedSession, currentView, activityHint, eligibility.canRun ? runningSinceMap : null, nowMs);
    const sessionFields = {
      sessionId: mergedSession.id, sessionTitle: mergedSession.title, cwd: mergedSession.cwd,
      cwdShort: mergedSession.cwdShort, model: mergedSession.model, isBackground: eligibility.isBackground,
    };
    sessionMetaById.set(mergedSession.id, {
      tasks,
      phase: effectivePhase,
      errorInfo,
      hasApproval,
      turnEnded,
      mainTurnActive,
      hasHealthyBackground,
      hasUnexplainedBackground,
      healthyBackgroundTasks,
      hasOutstandingTasks,
      explicitMainTurn,
    });

    if (errorInfo) {
      stalledOrError.push({
        ...sessionFields, key: `stalled:${session.id}`, kind: errorInfo.kind, level: "confirmed_anomaly",
        badgeLabel: errorInfo.label, reason: errorInfo.reason, sinceMs: lastProgressMs,
        durationMs: Math.max(0, nowMs - lastProgressMs),
        canAbortSession: (isRunning && !isBackground) || errorInfo.kind === "recovering",
        turnId: firstNonEmptyString(turnEnded && end?.turnId, errorHint?.turnId, turnId),
        turnStartedMs: activityHint?.turnStartedMs || 0,
        sessionUpdatedAtMs: session.updatedAtMs || 0,
        stalledTasks: [], activeTasks,
      });
    }
    for (const task of [...confirmed, ...concerns]) {
      const collection = task.level === "confirmed_anomaly" ? stalledOrError : suspected;
      const issue = {
        ...sessionFields, key: `task:${taskInstanceKey({ ...task, sessionId: mergedSession.id }, nowMs)}`, taskId: task.taskId,
        agentId: task.agentId || "main",
        kind: "task_stalled", level: task.level, reasonCode: task.reasonCode, badgeLabel: task.label,
        reason: `${task.description} · ${task.reason}`,
        sinceMs: task.lastProgressMs || (task.stalledMs ? nowMs - task.stalledMs : 0),
        durationMs: task.stalledMs, evidenceSource: task.evidenceSource,
        lastProgressMs: task.lastProgressMs, canAbortSession: false,
        status: task.status, rawStatus: task.rawStatus, outcome: task.outcome, rawOutcome: task.rawOutcome,
        phase: task.phase, rawPhase: task.rawPhase, stateReason: task.stateReason,
        active: task.active, terminal: task.terminal, detached: task.detached, retrying: task.retrying,
        interactionId: task.interactionId,
        startedAtMs: task.startedAtMs || 0,
        endedAtMs: task.endedAtMs || 0,
        invalidDuration: task.invalidDuration,
        rawEndedAt: task.rawEndedAt || 0,
        updatedAtMs: task.updatedAtMs || 0,
        failureAtMs: task.failureAtMs || 0,
        expiresAtMs: task.expiresAtMs || 0,
        runId: task.runId || "",
        turnId: firstNonEmptyString(task.turnId, task.turn_id),
        stalledTasks: [task], activeTasks,
      };
      issue.terminalError = isDefinitelyTerminalError(issue, nowMs);
      collection.push(issue);
    }

    if (eligibility.canRun) {
      const startedAtMs = eligibility.isBackground
        ? Math.min(lastProgressMs, ...activeTasks.map(task => task.startedAtMs || lastProgressMs))
        : resolveRunStartMs(mergedSession, currentView, activityHint, runningSinceMap, nowMs);
      running.push({
        key: `running:${mergedSession.id}`,
        sessionId: mergedSession.id,
        sessionTitle: mergedSession.title,
        cwd: mergedSession.cwd,
        cwdShort: mergedSession.cwdShort,
        model: mergedSession.model,
        activeTool: eligibility.isBackground ? "" : (activityHint?.activeTool || ""),
        isBackground: eligibility.isBackground,
        coverageLimited: hasUnexplainedBackground,
        activeTaskCount: activeTasks.length,
        activeTasks,
        subtaskErrorCount: confirmed.length,
        subtaskConcernCount: concerns.length,
        startedAtMs,
        elapsedMs: Math.max(0, nowMs - startedAtMs),
        usage: mergedSession.usage,
      });
    } else if (!hasApproval && !mergedSession.archived) {
      const updatedMs = Math.max(mergedSession.updatedAtMs || 0, activityHint?.lastActivityMs || 0);
      const idleRow = {
        key: `recent:${mergedSession.id}`,
        sessionId: mergedSession.id,
        sessionTitle: mergedSession.title,
        cwd: mergedSession.cwd,
        cwdShort: mergedSession.cwdShort,
        model: mergedSession.model,
        updatedAtMs: updatedMs,
        idleMs: updatedMs > 0 ? Math.max(0, nowMs - updatedMs) : 0,
      };
      // Full candidate pool (P2-02): renderer filters after visibility + Relay merge.
      if (!errorInfo && !hasOutstandingTasks) idleCandidates.push(idleRow);
      if (!errorInfo && !hasOutstandingTasks && !confirmed.length && !concerns.length) {
        recentIdle.push(idleRow);
      }
    }
  }

  approvals.sort((a, b) => b.waitingMs - a.waitingMs);
  stalledOrError.sort((a, b) => {
    const rank = item => (item.kind === "error" ? 0 : item.kind === "recovering" ? 1 : 2);
    const diff = rank(a) - rank(b);
    return diff !== 0 ? diff : b.durationMs - a.durationMs;
  });
  running.sort((a, b) => b.elapsedMs - a.elapsedMs);
  recentIdle.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  idleCandidates.sort((a, b) => b.updatedAtMs - a.updatedAtMs);

  suspected.sort((a, b) => b.durationMs - a.durationMs);
  return {
    approvals,
    stalledOrError,
    suspected,
    running,
    recentIdle: recentIdle.slice(0, 6),
    idleCandidates,
    archivedLocalIndex,
    scannedCount,
    nextExpiryMs,
    sessionMetaById,
  };
}

export function assembleCockpitClassification({
  classified,
  guardAlerts = [],
  liveIds = new Set(),
  guardBindings = new Map(),
  hiddenStore = null,
  relayRun = null,
  nowMs = Date.now(),
} = {}) {
  const mergedGuard = mergeGuardAlerts(
    classified,
    guardAlerts,
    liveIds,
    classified.archivedLocalIndex,
    guardBindings,
  );

  const blockedSessionIds = new Set();
  const sessionBlockingIds = new Set();
  const guardTasks = new Map();
  for (const item of mergedGuard.stalledOrError) {
    if (item.kind === "CACHE_MISS_SPIKE") continue;
    if (!item.taskId) {
      sessionBlockingIds.add(item.sessionId);
      blockedSessionIds.add(item.sessionId);
    } else if (item.guardReceipt) {
      if (!guardTasks.has(item.sessionId)) guardTasks.set(item.sessionId, []);
      guardTasks.get(item.sessionId).push(item);
    }
  }
  const qualified = new Set();
  for (const [sid, meta] of classified.sessionMetaById) {
    const guards = guardTasks.get(sid) || [];
    const healthy = meta.healthyBackgroundTasks.some(task => !guards.some(guard => sameTaskExecution(task, guard)));
    const guardBlocked = guards.some(guard => !isDefinitelyTerminalError(guard, nowMs));
    const unobserved = meta.hasUnexplainedBackground && !guardBlocked;
    const weakMainBlocked = !meta.explicitMainTurn && meta.mainTurnActive && guards.length > 0;
    const eligibility = resolveSessionRunningEligibility({
      ...meta, mainTurnActive: meta.mainTurnActive && !weakMainBlocked, hasHealthyBackground: healthy, hasUnexplainedBackground: unobserved,
      hasSessionBlockingIssue: sessionBlockingIds.has(sid),
    });
    if (eligibility.canRun) qualified.add(sid);
    else if (weakMainBlocked || meta.errorInfo || meta.phase === "error" || meta.hasApproval || meta.hasOutstandingTasks
      || guardBlocked) blockedSessionIds.add(sid);
  }

  let nextExpiryMs = classified.nextExpiryMs || 0;
  const trackExpiry = ms => {
    if (ms > nowMs && (!nextExpiryMs || ms < nextExpiryMs)) nextExpiryMs = ms;
  };
  const filterVisibleIssues = list => {
    const out = [];
    for (const item of list) {
      const hidden = hiddenStore ? hiddenStore.isHidden(item, nowMs) : false;
      const vis = evaluateTerminalErrorVisibility(item, { hiddenStore, nowMs });
      if (vis.eligible && vis.visible) {
        const wakeAt = vis.nextCheckAtMs || vis.expiresAtMs;
        if (wakeAt > nowMs) trackExpiry(wakeAt);
      }
      if (!vis.visible) continue;
      if (hidden) continue;
      out.push({
        ...item,
        ...(vis.failureAtMs ? { failureAtMs: vis.failureAtMs } : {}),
        ...(vis.expiresAtMs ? { expiresAtMs: vis.expiresAtMs } : {}),
        terminalError: isDefinitelyTerminalError(item, nowMs),
      });
    }
    return out;
  };

  const visibleStalled = filterVisibleIssues(mergedGuard.stalledOrError);
  const visibleSuspected = filterVisibleIssues(mergedGuard.suspected);
  const snoozeExpiry = hiddenStore?.nextSnoozeExpiryMs?.(nowMs) || 0;
  if (snoozeExpiry > nowMs) trackExpiry(snoozeExpiry);

  const subtaskErrorsBySession = new Map();
  const subtaskConcernsBySession = new Map();
  for (const item of visibleStalled) {
    if (item.kind === "CACHE_MISS_SPIKE" || !item.taskId) continue;
    let set = subtaskErrorsBySession.get(item.sessionId);
    if (!set) subtaskErrorsBySession.set(item.sessionId, set = new Set());
    set.add(taskSlot(item));
  }
  for (const item of visibleSuspected) {
    if (item.kind === "CACHE_MISS_SPIKE" || !item.taskId) continue;
    let set = subtaskConcernsBySession.get(item.sessionId);
    if (!set) subtaskConcernsBySession.set(item.sessionId, set = new Set());
    set.add(taskSlot(item));
  }

  const filteredRunning = classified.running
    .filter(item => qualified.has(item.sessionId))
    .map(item => ({
      ...item,
      subtaskErrorCount: subtaskErrorsBySession.get(item.sessionId)?.size || 0,
      subtaskConcernCount: subtaskConcernsBySession.get(item.sessionId)?.size || 0,
    }));

  const relayBlocked = new Set(blockedSessionIds);
  for (const [sid, meta] of classified.sessionMetaById) {
    if (!qualified.has(sid) && ["background", "idle", "awaiting_approval"].includes(meta.phase)) relayBlocked.add(sid);
  }
  const mergedRelay = mergeRelayStatus({
    approvals: classified.approvals,
    stalledOrError: visibleStalled,
    suspected: visibleSuspected,
    running: filteredRunning,
  }, relayRun, nowMs, { blockedSessionIds: relayBlocked });

  const occupiedSessionIds = new Set([
    ...mergedRelay.approvals.map(i => i.sessionId),
    ...mergedRelay.stalledOrError.map(i => i.sessionId),
    ...mergedRelay.suspected.map(i => i.sessionId),
    ...mergedRelay.running.map(i => i.sessionId),
    ...blockedSessionIds,
  ]);
  const idlePool = Array.isArray(classified.idleCandidates) ? classified.idleCandidates : classified.recentIdle;
  const recentIdle = idlePool.filter(item => !occupiedSessionIds.has(item.sessionId)).slice(0, 6);

  return {
    approvals: mergedRelay.approvals,
    stalledOrError: mergedRelay.stalledOrError,
    suspected: mergedRelay.suspected,
    running: mergedRelay.running,
    recentIdle,
    hasBlockedSessions: blockedSessionIds.size > 0,
    nextExpiryMs,
  };
}

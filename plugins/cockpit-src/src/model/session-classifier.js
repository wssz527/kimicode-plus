import { isEndedTurn, turnIdOf } from "../services/activity.js";
import { DEFAULT_SETTINGS } from "../services/storage.js";
import { parseTimestampMs, shortWorkdir, firstNonEmptyString, truncateText } from "./format.js";
import { mergeSessionTasks } from "./task-progress.js";

export const ACTIVE_SESSION_STATES = new Set([
  "running",
  "streaming",
  "thinking",
  "working",
  "busy",
  "tool_busy",
  "tool_running",
  "executing",
  "compacting",
  "in_progress",
]);

export const SESSION_PHASES = new Set(["running", "awaiting_approval", "background", "error", "idle"]);

export const ERROR_SESSION_STATES = new Set([
  "error",
  "failed",
  "failure",
  "recovering",
  "crashed",
  "disconnected",
  "rate_limited",
  "timeout",
  "timed_out",
  "stalled",
]);

export const WAITING_APPROVAL_STATES = new Set([
  "waiting_approval",
  "awaiting_approval",
  "approval_pending",
  "pending_approval",
  "waiting_interaction",
  "needs_approval",
]);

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

export function extractPendingApprovals(session, view, activityHint, firstSeenMap, nowMs = Date.now(), viewFetchedAt = 0) {
  const results = [];
  const seenIds = new Set();
  const allEndedReceivedMs = Number(activityHint?.allEndedReceivedMs) || 0;
  const endedByAllSinceView = allEndedReceivedMs > 0 && (!viewFetchedAt || allEndedReceivedMs >= viewFetchedAt);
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

  const turns = Array.isArray(view?.turns) ? view.turns : [];
  if (turns.length > 0 && !isRunningNow) {
    let latestTurn = null;
    for (let i = turns.length - 1; i >= 0; i -= 1) {
      if (turns[i]?.origin?.kind === "keepalive_probe") continue;
      latestTurn = turns[i];
      break;
    }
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
  }

  const messages = Array.isArray(view?.messages) ? view.messages : [];
  if (messages.length > 0 && !isRunningNow) {
    let lastMsg = null;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i]?.origin?.kind === "keepalive_probe") continue;
      lastMsg = messages[i];
      break;
    }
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
  const turns = Array.isArray(view?.turns) ? view.turns : [];
  if (turns.length > 0) {
    const lastTurn = turns[turns.length - 1];
    candidates.push(parseTimestampMs(lastTurn?.ended_at ?? lastTurn?.started_at));
    const steps = Array.isArray(lastTurn?.steps) ? lastTurn.steps : [];
    if (steps.length > 0) {
      const lastStep = steps[steps.length - 1];
      candidates.push(parseTimestampMs(lastStep?.ended_at ?? lastStep?.started_at));
    }
  }
  const messages = Array.isArray(view?.messages) ? view.messages : [];
  if (messages.length > 0) {
    candidates.push(parseTimestampMs(messages[messages.length - 1]?.at));
  }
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
  const turns = Array.isArray(view?.turns) ? view.turns : [];
  if (turns.length > 0) {
    const lastTurn = turns[turns.length - 1];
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

export function classifyCockpitSessions({
  rawSessions,
  viewsById = new Map(),
  viewFetchedAtById = new Map(),
  tasksById = new Map(),
  activityById = new Map(),
  firstSeenApprovals = new Map(),
  runningSinceMap = new Map(),
  stallMinutes = DEFAULT_SETTINGS.stallMinutes,
  subagentStallMinutes = DEFAULT_SETTINGS.subagentStallMinutes,
  taskObservations = new Map(),
  nowMs = Date.now(),
}) {
  const approvals = [];
  const stalledOrError = [];
  const suspected = [];
  const running = [];
  const recentIdle = [];
  let scannedCount = 0;

  for (const raw of rawSessions || []) {
    const session = normalizeSessionItem(raw);
    if (!session) continue;
    scannedCount += 1;

    const view = viewsById.get(session.id) || null;
    const viewFetchedAt = Number(viewFetchedAtById?.get?.(session.id)) || 0;
    const extraTasks = tasksById.get(session.id);
    const activityHint = activityById.get(session.id) || null;
    const viewPhase = firstNonEmptyString(view?.session?.phase, view?.phase).toLowerCase();
    const reportedPhase = session.phase || (SESSION_PHASES.has(viewPhase) ? viewPhase : "");
    const turnEnded = isEndedTurn(activityHint, { turnId: turnIdOf(raw), updatedAtMs: session.updatedAtMs }, nowMs);
    const phase = turnEnded && (reportedPhase === "running" || reportedPhase === "awaiting_approval") ? "" : reportedPhase;
    let isBackground = phase === "background";
    const listIdle = !session.busy && !session.mainTurnActive && (session.status === "idle" || session.activity === "idle");
    const currentView = turnEnded || listIdle ? null : view;

    const viewPendingSpecified = Boolean(
      view?.session
      && (view.session.pending_interaction !== undefined || view.session.pendingInteraction !== undefined),
    );
    const viewPendingInfo = viewPendingSpecified
      ? parsePendingInteraction(view.session.pending_interaction, view.session.pendingInteraction)
      : null;

    const mergedSession = view?.session
      ? {
          ...session,
          title: firstNonEmptyString(view.session.title, session.title),
          cwd: firstNonEmptyString(view.session.cwd, session.cwd),
          cwdShort: shortWorkdir(firstNonEmptyString(view.session.cwd, session.cwd)),
          model: firstNonEmptyString(view.session.model, view.agent?.model, view.session.agent_config?.model, session.model),
          busy: Boolean(view.session.busy ?? session.busy),
          mainTurnActive: Boolean(view.session.main_turn_active ?? session.mainTurnActive),
          status: firstNonEmptyString(view.session.status, session.status).toLowerCase(),
          activity: firstNonEmptyString(view.session.activity, session.activity).toLowerCase(),
          usage: session.usage || (view.session.usage ? normalizeSessionItem(view.session)?.usage : null),
          ...(viewPendingInfo
            ? {
                pendingInteraction: viewPendingInfo.active ? (viewPendingInfo.id || viewPendingInfo.kind) : "",
                pendingInteractionKind: viewPendingInfo.kind,
                pendingInteractionId: viewPendingInfo.id,
                hasPendingInteraction: viewPendingInfo.active,
              }
            : {}),
        }
      : session;

    const tasks = phase === "idle" || (!phase && listIdle)
      ? [] : mergeSessionTasks(mergedSession.id, isBackground ? view : currentView, extraTasks, activityHint, {
        nowMs, shellStallMinutes: stallMinutes, subagentStallMinutes, taskObservations,
      });
    const activeTasks = tasks.filter(task => task.active);
    if (!phase && activeTasks.length && !session.busy && !session.mainTurnActive && !ACTIVE_SESSION_STATES.has(session.activity) && !ACTIVE_SESSION_STATES.has(session.status)) isBackground = true;

    const sessionApprovals = phase === "awaiting_approval" || (!phase && !turnEnded)
      ? extractPendingApprovals(mergedSession, view, activityHint, firstSeenApprovals, nowMs, viewFetchedAt) : [];
    if (phase === "awaiting_approval" && sessionApprovals.length === 0 && !activityHint?.endedIds?.has(session.pendingInteractionId) && !(session.pendingInteractionId ? activityHint?.optimisticApprovals?.has(session.pendingInteractionId) : activityHint?.optimisticApprovals?.size)) {
      const source = session.hasPendingInteraction ? session : mergedSession;
      sessionApprovals.push(parseApprovalObject({ id: source.pendingInteractionId, kind: source.pendingInteractionKind },
        mergedSession, activityHint, firstSeenApprovals, nowMs));
    }
    const hasApproval = sessionApprovals.length > 0;
    approvals.push(...sessionApprovals);

    const viewStatus = firstNonEmptyString(currentView?.session?.status).toLowerCase();
    const viewActivity = firstNonEmptyString(currentView?.session?.activity).toLowerCase();
    const viewIdle = viewStatus === "idle" || viewActivity === "idle";
    const isRunning = phase ? (phase === "running" || isBackground) : activeTasks.length > 0 || !turnEnded && Boolean(
      session.busy || session.mainTurnActive || ACTIVE_SESSION_STATES.has(session.activity)
      || (!listIdle && ACTIVE_SESSION_STATES.has(session.status))
      || currentView?.session?.busy || currentView?.session?.main_turn_active
      || ACTIVE_SESSION_STATES.has(viewActivity) || (!viewIdle && ACTIVE_SESSION_STATES.has(viewStatus))
      || activeTasks.length > 0,
    );

    if (mergedSession.archived && !hasApproval && !isRunning && !tasks.some(task => task.level === "confirmed_anomaly")) {
      continue;
    }

    if (!isRunning) {
      runningSinceMap.delete(mergedSession.id);
    }

    const errorInfo = phase === "error" ? {
      kind: "error", label: "报错中断",
      reason: firstNonEmptyString(activityHint?.lastError, view?.turnsError, session.lastTurnReason, "会话异常中断"),
    } : !phase ? detectSessionError(session, currentView, activityHint, isRunning) : null;
    const lastProgressMs = resolveLastProgressMs(mergedSession, currentView, activityHint, isRunning ? runningSinceMap : null, nowMs);
    const issueTasks = tasks.filter(task => task.level !== "long_running"
      && !(task.interactionId && sessionApprovals.some(approval => approval.interactionId === task.interactionId)));
    const confirmed = issueTasks.filter(task => task.level === "confirmed_anomaly").sort((a, b) => b.stalledMs - a.stalledMs);
    const concerns = issueTasks.filter(task => task.level === "suspected_stall").sort((a, b) => b.stalledMs - a.stalledMs);
    const sessionFields = {
      sessionId: mergedSession.id, sessionTitle: mergedSession.title, cwd: mergedSession.cwd,
      cwdShort: mergedSession.cwdShort, model: mergedSession.model, isBackground,
    };
    if (errorInfo) {
      stalledOrError.push({
        ...sessionFields, key: `stalled:${session.id}`, kind: errorInfo.kind, level: "confirmed_anomaly",
        badgeLabel: errorInfo.label, reason: errorInfo.reason, sinceMs: lastProgressMs,
        durationMs: Math.max(0, nowMs - lastProgressMs), canAbortSession: isRunning && !isBackground || errorInfo.kind === "recovering",
        stalledTasks: [], activeTasks,
      });
    }
    for (const task of [...confirmed, ...concerns]) {
      const collection = task.level === "confirmed_anomaly" ? stalledOrError : suspected;
      collection.push({
        ...sessionFields, key: `task:${session.id}:${task.taskId}`, taskId: task.taskId,
        kind: "task_stalled", level: task.level, reasonCode: task.reasonCode, badgeLabel: task.label,
        reason: `${task.description} · ${task.reason}`,
        sinceMs: task.lastProgressMs || (task.stalledMs ? nowMs - task.stalledMs : 0),
        durationMs: task.stalledMs, evidenceSource: task.evidenceSource,
        lastProgressMs: task.lastProgressMs, canAbortSession: false, stalledTasks: [task], activeTasks,
      });
    }
    if (errorInfo || confirmed.length || concerns.length) continue;

    if (isRunning && !hasApproval) {
      const startedAtMs = isBackground
        ? Math.min(lastProgressMs, ...activeTasks.map(task => task.startedAtMs || lastProgressMs))
        : resolveRunStartMs(mergedSession, currentView, activityHint, runningSinceMap, nowMs);
      running.push({
        key: `running:${mergedSession.id}`,
        sessionId: mergedSession.id,
        sessionTitle: mergedSession.title,
        cwd: mergedSession.cwd,
        cwdShort: mergedSession.cwdShort,
        model: mergedSession.model,
        activeTool: isBackground ? "" : (activityHint?.activeTool || ""),
        isBackground,
        activeTaskCount: activeTasks.length,
        activeTasks,
        startedAtMs,
        elapsedMs: Math.max(0, nowMs - startedAtMs),
        usage: mergedSession.usage,
      });
    } else if (!hasApproval && !mergedSession.archived) {
      const updatedMs = Math.max(mergedSession.updatedAtMs || 0, activityHint?.lastActivityMs || 0);
      recentIdle.push({
        key: `recent:${mergedSession.id}`,
        sessionId: mergedSession.id,
        sessionTitle: mergedSession.title,
        cwd: mergedSession.cwd,
        cwdShort: mergedSession.cwdShort,
        model: mergedSession.model,
        updatedAtMs: updatedMs,
        idleMs: updatedMs > 0 ? Math.max(0, nowMs - updatedMs) : 0,
      });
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

  suspected.sort((a, b) => b.durationMs - a.durationMs);
  return { approvals, stalledOrError, suspected, running, recentIdle: recentIdle.slice(0, 6), scannedCount };
}

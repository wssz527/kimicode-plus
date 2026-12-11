import { errorText, isCoreDisconnectedError, parseTimestampMs } from "../model/format.js";
import { ACTIVE_TASK_STATES } from "../model/task-progress.js";
import { ACTIVE_SESSION_STATES, ERROR_SESSION_STATES, WAITING_APPROVAL_STATES, normalizeSessionItem, isReasonAnError,
  parsePendingInteraction, viewHasActiveApprovals, viewHasExplicitApprovalSchema, collectLiveViewInteractionIds, stripApprovalsFromView } from "../model/session-classifier.js";

const MAX_CONCURRENT_VIEWS = 4;
const MAX_INSPECTED_SESSIONS = 18;
const IDLE_VIEW_CACHE_TTL_MS = 20_000;

export function normalizeListResponse(raw) {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === "object") {
    if (Array.isArray(raw.items)) return raw.items;
    if (Array.isArray(raw.sessions)) return raw.sessions;
    if (Array.isArray(raw.data)) return raw.data;
  }
  return [];
}

export function normalizeTaskListResponse(raw) {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === "object") {
    if (Array.isArray(raw.tasks)) return raw.tasks;
    if (Array.isArray(raw.items)) return raw.items;
    if (Array.isArray(raw.data)) return raw.data;
  }
  return [];
}

export async function runWithConcurrency(items, limit, worker) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const cap = Math.max(1, Math.min(limit, items.length));
  const results = new Array(items.length);
  let cursor = 0;

  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const runners = [];
  for (let i = 0; i < cap; i += 1) {
    runners.push(next());
  }
  await Promise.all(runners);
  return results;
}

export function createSessionRefresh({ ctx, state, isDisposed, loadSettings, readHudSnapshot, setSessions, refreshAuxiliaryStatus, viewCache, tasksCache, activityById, runningSinceMap,
  updateSessionClassification, maybeAutoShowHud, notifyRender, setNotice }) {
  function shouldInspectSession(session, nowMs) {
    if (session.phase && session.phase !== "idle") return true;
    const cachedView = viewCache.get(session.id)?.view;
    if (cachedView && viewHasActiveApprovals(cachedView)) return true;
    if (session.hasPendingInteraction) return true;
    if (session.busy || session.mainTurnActive) return true;
    if (WAITING_APPROVAL_STATES.has(session.status) || WAITING_APPROVAL_STATES.has(session.activity)) return true;
    if (ERROR_SESSION_STATES.has(session.status) || ERROR_SESSION_STATES.has(session.activity)) return true;
    if (ACTIVE_SESSION_STATES.has(session.status) || ACTIVE_SESSION_STATES.has(session.activity)) return true;
    if (isReasonAnError(session.lastTurnReason)) return true;
    if (activityById.has(session.id)) {
      const hint = activityById.get(session.id);
      if (hint && nowMs - hint.lastActivityMs < 15 * 60 * 1000) return true;
    }
    const activeId = typeof ctx?.activeSessionId === "function" ? ctx.activeSessionId() : "";
    if (activeId && session.id === activeId) return true;
    if (!session.archived && session.updatedAtMs > 0 && nowMs - session.updatedAtMs < 30 * 60 * 1000) {
      return true;
    }
    return false;
  }

  function sessionInspectPriority(session) {
    if (session.phase) return ["awaiting_approval", "error", "running", "idle"].indexOf(session.phase === "background" ? "running" : session.phase);
    const cachedView = viewCache.get(session.id)?.view;
    if (cachedView && viewHasActiveApprovals(cachedView)) return 0;
    if (session.hasPendingInteraction || WAITING_APPROVAL_STATES.has(session.status) || WAITING_APPROVAL_STATES.has(session.activity)) return 0;
    if (ERROR_SESSION_STATES.has(session.status) || ERROR_SESSION_STATES.has(session.activity) || isReasonAnError(session.lastTurnReason)) return 1;
    if (session.busy || session.mainTurnActive || ACTIVE_SESSION_STATES.has(session.status)) return 2;
    return 3;
  }

  async function refreshSnapshot({ manual, forceViews }) {
    if (isDisposed()) return;
    if (manual) {
      state.refreshing = true;
      state.error = "";
      notifyRender();
    }
    await loadSettings(manual);
    if (isDisposed()) return;
    await readHudSnapshot();
    if (isDisposed()) return;

    let rawSessions = [];
    try {
      const listResp = await ctx.core.request("sessions.list", {});
      if (isDisposed()) return;
      rawSessions = normalizeListResponse(listResp);
      state.disconnected = false;
    } catch (cause) {
      if (isDisposed()) return;
      state.loading = false;
      state.refreshing = false;
      state.disconnected = isCoreDisconnectedError(cause);
      state.error = errorText(cause);
      notifyRender();
      return;
    }

    setSessions(rawSessions);
    refreshAuxiliaryStatus?.();
    const nowMs = Date.now();
    const normalized = rawSessions.map(normalizeSessionItem).filter(Boolean);
    const liveIds = new Set(normalized.map(s => s.id));
    for (const cachedId of viewCache.keys()) {
      if (!liveIds.has(cachedId)) {
        viewCache.delete(cachedId);
        tasksCache.delete(cachedId);
      }
    }

    const candidates = normalized
      .filter(s => shouldInspectSession(s, nowMs))
      .sort((a, b) => {
        const pDiff = sessionInspectPriority(a) - sessionInspectPriority(b);
        return pDiff !== 0 ? pDiff : (b.updatedAtMs - a.updatedAtMs);
      })
      .slice(0, MAX_INSPECTED_SESSIONS);
    const candidateIds = new Set(candidates.map(s => s.id));
    for (const s of normalized) {
      if (candidateIds.has(s.id)) continue;
      const cached = viewCache.get(s.id);
      if (cached?.view && viewHasActiveApprovals(cached.view) && !s.hasPendingInteraction && !WAITING_APPROVAL_STATES.has(s.status)) {
        viewCache.delete(s.id);
      }
    }

    const partialErrorIds = new Set();

    await runWithConcurrency(candidates, MAX_CONCURRENT_VIEWS, async session => {
      if (isDisposed()) return;
      const cached = viewCache.get(session.id);
      const priority = sessionInspectPriority(session);
      const activityHint = activityById.get(session.id);
      const viewRevision = activityHint?.viewRevision || 0;
      const isCurrent = () => !isDisposed() && viewRevision === (activityById.get(session.id)?.viewRevision || 0);
      const hasFreshActivity = Boolean(activityHint && cached && activityHint.lastActivityMs > cached.fetchedAt);
      const cachedHadApprovals = Boolean(cached?.view && viewHasActiveApprovals(cached.view));
      const canReuse = Boolean(
        !forceViews
        && !manual
        && cached
        && !cachedHadApprovals
        && priority === 3
        && !hasFreshActivity
        && cached.updatedAtMs === session.updatedAtMs
        && cached.pendingInteraction === session.pendingInteraction
        && cached.status === session.status
        && nowMs - cached.fetchedAt < IDLE_VIEW_CACHE_TTL_MS,
      );
      if (canReuse) return;

      let view = null;
      let viewFailed = false;
      const viewFetchStartedAt = Date.now();
      try {
        view = await ctx.core.request("sessions.view", { id: session.id });
        if (!isCurrent()) return;
        if (activityHint?.optimisticApprovals.size && viewHasExplicitApprovalSchema(view)) {
          const pendingIds = collectLiveViewInteractionIds(view);
          for (const [id, resolvedAt] of activityHint.optimisticApprovals) {
            if (viewFetchStartedAt >= resolvedAt && !pendingIds.has(id)) activityHint.optimisticApprovals.delete(id);
            else view = stripApprovalsFromView(view, id);
          }
        }
        viewCache.set(session.id, {
          view,
          fetchedAt: Date.now(),
          fetchStartedAt: viewFetchStartedAt,
          updatedAtMs: session.updatedAtMs,
          pendingInteraction: session.pendingInteraction,
          status: session.status,
          error: "",
        });
        if (activityHint?.pending && activityHint.pending.size > 0 && viewHasExplicitApprovalSchema(view)) {
          const liveIdsInView = collectLiveViewInteractionIds(view);
          for (const [interactionId, info] of [...activityHint.pending.entries()]) {
            const viewServerAt = parseTimestampMs(view?.session?.updated_at ?? view?.session?.updatedAt);
            const wasBeforeView = info.publishedMs && viewServerAt ? info.publishedMs <= viewServerAt : info.receivedMs <= viewFetchStartedAt;
            if (!liveIdsInView.has(interactionId) && wasBeforeView) activityHint.pending.delete(interactionId);
          }
        }
      } catch (cause) {
        if (!isCurrent()) return;
        viewFailed = true;
        partialErrorIds.add(session.id);
        const latestCached = viewCache.get(session.id);
        let fallbackView = latestCached?.view ? { ...latestCached.view, tasks: undefined } : null;
        const cachedFetchStart = latestCached?.fetchStartedAt || 0;
        if (fallbackView && viewHasActiveApprovals(fallbackView)) {
          const listCleared = parsePendingInteraction(session.raw?.pending_interaction, session.raw?.pendingInteraction).explicitNone
            || (!session.hasPendingInteraction && !WAITING_APPROVAL_STATES.has(session.status) && !WAITING_APPROVAL_STATES.has(session.activity));
          const allEnded = Boolean(activityHint?.allEndedReceivedMs > 0 && activityHint.allEndedReceivedMs >= cachedFetchStart);
          if (listCleared || allEnded) {
            fallbackView = stripApprovalsFromView(fallbackView, null);
          } else if (activityHint?.endedIds && activityHint.endedIds.size > 0) {
            for (const [endedId, entry] of activityHint.endedIds.entries()) {
              const recvMs = typeof entry === "number" ? entry : (Number(entry?.receivedAtMs) || 0);
              if (recvMs >= cachedFetchStart) {
                fallbackView = stripApprovalsFromView(fallbackView, endedId);
              }
            }
          }
        }
        view = fallbackView;
        viewCache.set(session.id, {
          view: fallbackView,
          fetchedAt: Date.now(),
          fetchStartedAt: cachedFetchStart,
          updatedAtMs: session.updatedAtMs,
          pendingInteraction: session.pendingInteraction,
          status: session.status,
          error: errorText(cause),
        });
      }

      const sessionListIdle = !session.busy && !session.mainTurnActive && (session.status === "idle" || session.activity === "idle");
      const sessionConfirmedIdle = session.phase === "idle" || (!session.phase && sessionListIdle);
      const latestHint = activityById.get(session.id);
      const queue = latestHint?.taskEvents;
      if (sessionConfirmedIdle) {
        tasksCache.delete(session.id);
        return;
      }
      const cachedTasks = tasksCache.get(session.id);
      const hasCachedActiveTasks = cachedTasks?.some(t =>
        t && t.detached !== false && !(t.ended_at || t.endedAt) && ACTIVE_TASK_STATES.has(String(t.status || "").toLowerCase()),
      );
      const viewTasks = Array.isArray(view?.tasks) ? view.tasks : [];
      if (priority > 2 && !viewTasks.length && !queue?.map.size && !hasCachedActiveTasks) return;
      const queueAtTasksStart = activityById.get(session.id)?.taskEvents?.snapshot() || 0;
      try {
        const taskResp = await ctx.core.request("tasks.list", { id: session.id });
        if (!isCurrent()) return;
        const records = normalizeTaskListResponse(taskResp);
        const liveQueue = activityById.get(session.id)?.taskEvents;
        tasksCache.set(session.id, liveQueue ? liveQueue.mergeSnapshot(records, liveQueue.snapshot(), queueAtTasksStart) : records);
      } catch {
        if (!isCurrent()) return;
        partialErrorIds.add(session.id);
        const fallback = viewFailed ? [] : (queue?.reconcileMembership(viewTasks, 0) ?? viewTasks);
        tasksCache.set(session.id, fallback.map(task => ({ ...task, observationCoverage: "limited" })));
      }
    });

    if (isDisposed()) return;
    for (const sid of activityById.keys()) {
      if (!liveIds.has(sid)) activityById.delete(sid);
    }
    for (const sid of runningSinceMap.keys()) {
      if (!liveIds.has(sid)) runningSinceMap.delete(sid);
    }
    updateSessionClassification(liveIds);
    state.partialErrorCount = partialErrorIds.size;
    state.error = "";
    state.loading = false;
    state.refreshing = false;
    state.lastUpdatedMs = Date.now();

    maybeAutoShowHud();
    notifyRender();
    if (manual && partialErrorIds.size === 0) {
      setNotice("已刷新", "success");
    }
  }

  return refreshSnapshot;
}

import { extractStageOutcome, turnIdOf } from "../model/attribution.js";
import { errorText, truncateText } from "../model/text.js";

export const WAIT_CHUNK_MS = 5000;
const MAX_STAGE_DURATION_MS = 45 * 60 * 1000;

function hasActivePrompts(promptsResult) {
  if (!promptsResult || typeof promptsResult !== "object") return false;
  const active = promptsResult.active;
  if (active && typeof active === "object" && Object.keys(active).length > 0) {
    const status = String(active.status || "").toLowerCase();
    if (!status || status === "running" || status === "pending" || status === "queued" || status === "in_progress") {
      return true;
    }
  }
  if (Array.isArray(promptsResult.queued) && promptsResult.queued.length > 0) return true;
  if (Array.isArray(promptsResult.items) && promptsResult.items.some(item => {
    const st = String(item?.status || "").toLowerCase();
    return st === "running" || st === "queued" || st === "pending";
  })) {
    return true;
  }
  return false;
}

export function hasPendingInteractions(waitResult, view) {
  const waitPending = waitResult?.pendingInteractions ?? waitResult?.pending_interactions;
  if (Array.isArray(waitPending) && waitPending.length > 0) return true;
  if (Array.isArray(view?.approvals) && view.approvals.length > 0) return true;
  const pendingKind = String(view?.session?.pending_interaction || "").toLowerCase();
  if (pendingKind && pendingKind !== "none") return true;
  return false;
}

export function isSessionBusy(view, promptsResult) {
  if (hasActivePrompts(promptsResult)) return true;
  const session = view?.session;
  if (!session || typeof session !== "object") return false;
  if (session.busy || session.main_turn_active) return true;
  const activity = String(session.activity || "").toLowerCase();
  if (activity === "turn" || activity === "running") return true;
  const status = String(session.status || "").toLowerCase();
  if (status === "running" || status === "busy") return true;
  return false;
}

function safeSubscribe(ctx, scopeName, listener) {
  const subscribeFn = typeof ctx?.events?.subscribe === "function"
    ? ctx.events.subscribe.bind(ctx.events)
    : (typeof ctx?.events?.on === "function" ? ctx.events.on.bind(ctx.events) : null);
  if (!subscribeFn) return { dispose() {} };
  try {
    const handle = subscribeFn(scopeName, listener);
    if (handle && typeof handle.dispose === "function") return handle;
    if (typeof handle === "function") return { dispose: handle };
  } catch (cause) {
    ctx.log?.("warn", `订阅 ${scopeName} 事件失败：${errorText(cause)}`);
  }
  return { dispose() {} };
}

export function createSessionServices({ ctx, isDisposed }) {
  function createRunController() {
    let aborted = false;
    let skipStageRequested = false;
    let pauseRequested = false;
    const cancelResolvers = new Set();
    const watchedSessions = new Set();
    const eventSubs = new Set();
    let gateResolver = null;

    function fireCancelWaiters(reason) {
      for (const resolve of [...cancelResolvers]) {
        cancelResolvers.delete(resolve);
        try {
          resolve(reason);
        } catch {}
      }
    }

    function createWaitRace() {
      let resolver = null;
      const promise = new Promise(resolve => {
        resolver = resolve;
        if (aborted) {
          resolve("abort");
        } else {
          cancelResolvers.add(resolve);
        }
      });
      return {
        promise,
        cleanup() {
          if (resolver) cancelResolvers.delete(resolver);
        },
      };
    }

    async function watchSession(sessionId) {
      if (!sessionId || aborted || isDisposed()) return;
      if (watchedSessions.has(sessionId)) return;
      if (typeof ctx.sessions?.watch === "function") {
        try {
          await ctx.sessions.watch(sessionId);
          if (aborted || isDisposed()) {
            void Promise.resolve(ctx.sessions.unwatch?.(sessionId)).catch(() => {});
            return;
          }
          watchedSessions.add(sessionId);
        } catch (err) {
          ctx.log?.("warn", `watch 会话 ${sessionId} 失败：${errorText(err)}`);
        }
      }
    }

    async function unwatchSession(sessionId) {
      if (!sessionId || !watchedSessions.has(sessionId)) return;
      watchedSessions.delete(sessionId);
      try {
        await ctx.sessions?.unwatch?.(sessionId);
      } catch {}
    }

    function trackSubscription(sub) {
      if (!sub) return;
      eventSubs.add(sub);
    }

    function releaseSubscription(sub) {
      if (!eventSubs.delete(sub)) return;
      try {
        sub.dispose?.();
      } catch {}
    }

    function waitForGateDecision() {
      return new Promise(resolve => {
        if (aborted) {
          resolve({ action: "stop" });
          return;
        }
        gateResolver = decision => {
          gateResolver = null;
          resolve(decision);
        };
      });
    }

    function resolveGate(decision) {
      if (gateResolver) {
        gateResolver(decision);
        return true;
      }
      return false;
    }

    async function cleanupAll() {
      for (const sub of [...eventSubs]) {
        eventSubs.delete(sub);
        try {
          sub.dispose?.();
        } catch {}
      }
      const sessions = [...watchedSessions];
      watchedSessions.clear();
      await Promise.all(sessions.map(sid => Promise.resolve(ctx.sessions?.unwatch?.(sid)).catch(() => {})));
    }

    return {
      get aborted() {
        return aborted;
      },
      get skipStageRequested() {
        return skipStageRequested;
      },
      get pauseRequested() {
        return pauseRequested;
      },
      setPause(flag) {
        pauseRequested = Boolean(flag);
      },
      clearSkipFlag() {
        skipStageRequested = false;
      },
      requestSkipStage() {
        skipStageRequested = !skipStageRequested;
      },
      abort(reason = "abort") {
        if (aborted) return;
        aborted = true;
        fireCancelWaiters(reason);
        resolveGate({ action: "stop" });
      },
      createWaitRace,
      watchSession,
      unwatchSession,
      trackSubscription,
      releaseSubscription,
      waitForGateDecision,
      resolveGate,
      cleanupAll,
    };
  }

  async function fetchSessionView(sessionId) {
    if (!sessionId) return null;
    try {
      return await ctx.core.request("sessions.view", { id: sessionId });
    } catch {
      return null;
    }
  }

  async function fetchSessionPrompts(sessionId) {
    if (!sessionId) return null;
    try {
      if (typeof ctx.sessions?.prompts === "function") {
        return await ctx.sessions.prompts({ id: sessionId });
      }
      return await ctx.core.request("sessions.prompts", { id: sessionId });
    } catch {
      return null;
    }
  }

  return { createRunController, fetchSessionView, fetchSessionPrompts };
}

export function viewIsUsable(view) {
  return Boolean(view && (Array.isArray(view.turns) || Array.isArray(view.messages)));
}

export function promptsReadUsable(prompts) {
  return Boolean(prompts && (Object.hasOwn(prompts, "active") || Array.isArray(prompts.queued) || Array.isArray(prompts.items)));
}

export function createStageTracker({ ctx, isDisposed, fetchSessionView, fetchSessionPrompts, notify, appendRunLog }) {
  return async function waitForStageCompletion(run, index, sessionId, baseline, controller) {
    const stage = run.stages[index];
    const started = Date.now();
    const stopped = () => isDisposed() || controller.aborted;
    const signal = {};
    let pendingView = null;
    let streamTimer = null;
    let idleSince = null;
    let unsupportedWait = false;
    let readErrors = 0;
    let knownTurn = baseline.trackedTurnId;
    let wake = null;
    let wakeRequested = false;

    function requestPoll() {
      wakeRequested = true;
      wake?.();
    }

    async function waitForChange(delay, operation) {
      if (wakeRequested) {
        wakeRequested = false;
        return { woke: true };
      }
      const race = controller.createWaitRace();
      let timer;
      const event = new Promise(resolve => { wake = () => resolve({ woke: true }); });
      const timeout = new Promise(resolve => { timer = setTimeout(() => resolve({}), delay); });
      const waiting = [event, timeout, race.promise];
      if (operation) waiting.push(Promise.resolve().then(operation).then(value => ({ value }), error => ({ error })));
      try {
        const result = await Promise.race(waiting);
        if (result?.woke) wakeRequested = false;
        return result;
      } finally {
        clearTimeout(timer);
        wake = null;
        race.cleanup();
      }
    }

    function publish(view, waitResult) {
      const wasWaiting = stage.status === "awaiting_interaction";
      const waiting = hasPendingInteractions(waitResult, view);
      const outcome = extractStageOutcome(view, baseline, signal);
      if (outcome.latestTurnId) knownTurn = outcome.latestTurnId;
      const shouldPublish = stage.latestTurnId !== outcome.latestTurnId && outcome.latestTurnId
        || outcome.outputText && truncateText(outcome.outputText, 600) !== stage.outputSummary
        || outcome.actualModel && outcome.actualModel !== stage.actualModel;
      if (outcome.latestTurnId) stage.latestTurnId = outcome.latestTurnId;
      if (outcome.actualModel) stage.actualModel = outcome.actualModel;
      if (outcome.outputText) {
        Object.assign(signal, { lastAssistantText: outcome.outputText, latestTurnId: outcome.latestTurnId, attribution: outcome.attribution });
        stage.outputSummary = truncateText(outcome.outputText, 600);
      }
      if (waiting !== wasWaiting) {
        stage.status = waiting ? "awaiting_interaction" : "running";
        if (waiting) appendRunLog(run, "warn", "目标对话正在等待审批或回答，请打开会话处理。", index);
      }
      if (shouldPublish || waiting !== wasWaiting || outcome.terminal) notify("runner");
      return outcome;
    }

    function isRateLimitOutcome(outcome) {
      if (!outcome?.hasError) return false;
      const text = String(outcome.errorMessage || "");
      return /\b429\b|rate[_\s-]*limit|too many requests|quota|额度|限流/i.test(text);
    }

    async function waitForRecoveryResume(failedTurnId) {
      const recovery = await ctx.core.request("recovery.get", {}).catch(() => null);
      if (stopped() || !recovery || typeof recovery !== "object") return null;
      const entries = Array.isArray(recovery.entries) ? recovery.entries : [];
      const rateLimited = Array.isArray(recovery.rateLimitedSessions) ? recovery.rateLimitedSessions : [];
      const sessionWatched = entries.some(entry => {
        const eid = String(entry?.id || "");
        return (eid === sessionId || eid === `session:${sessionId}`) && String(entry?.status || "").toUpperCase() !== "CANCELLED";
      }) || rateLimited.some(item => String(item?.sessionId || item?.session_id || item?.id || "") === sessionId);
      if (!recovery.enabled && !sessionWatched) return null;

      stage.status = "awaiting_recovery";
      appendRunLog(run, "warn", "遇到 429 限流，等待额度恢复或切号续跑…", index);
      notify("runner");

      const remainingBudget = Math.max(0, MAX_STAGE_DURATION_MS - (Date.now() - started));
      if (remainingBudget <= 0) return null;

      return await new Promise(resolve => {
        let settled = false;
        let timer = null;
        let recSub = null;
        const race = controller.createWaitRace();
        const finish = value => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (recSub) controller.releaseSubscription(recSub);
          race.cleanup();
          resolve(value);
        };
        recSub = safeSubscribe(ctx, "recovery", event => {
          if (stopped() || !event || typeof event !== "object") return;
          if (event.type !== "recovery.resumed") return;
          const sid = String(event.sessionId || event.session_id || event.payload?.sessionId || event.payload?.session_id || "").trim();
          if (sid !== sessionId) return;
          const resumedTurnId = String(event.turnId || event.turn_id || event.payload?.turnId || event.payload?.turn_id || "").trim();
          finish({ resumed: true, turnId: resumedTurnId, previousTurnId: failedTurnId });
        });
        controller.trackSubscription(recSub);
        timer = setTimeout(() => finish(null), remainingBudget);
        void race.promise.then(() => finish(null));
      });
    }

    const subscription = safeSubscribe(ctx, `session:${sessionId}`, event => {
      if (stopped() || !event || typeof event !== "object") return;
      const type = String(event.type || "");
      const eventTurn = turnIdOf(event) || turnIdOf(event.payload);
      if (type === "turns.failed" && eventTurn && eventTurn === knownTurn) {
        signal.error = event.msg || event.message || event.payload?.error || "目标回合读取失败";
        signal.errorTurnId = eventTurn;
      }
      if (viewIsUsable(event)) pendingView = event;
      const ended = type === "turn.ended" || type === "interaction.ended" || type === "turns.failed";
      if (ended) {
        clearTimeout(streamTimer);
        streamTimer = null;
        if (pendingView) publish(pendingView);
        pendingView = null;
        if (!eventTurn || eventTurn === knownTurn) requestPoll();
      } else if (pendingView && !streamTimer) {
        streamTimer = setTimeout(() => {
          streamTimer = null;
          if (!stopped() && pendingView && publish(pendingView).terminal) requestPoll();
          pendingView = null;
        }, 100);
      }
    });
    controller.trackSubscription(subscription);
    try {
      await controller.watchSession(sessionId);
      while (!stopped() && Date.now() - started < MAX_STAGE_DURATION_MS) {
        const [prompts, view] = await Promise.all([fetchSessionPrompts(sessionId), fetchSessionView(sessionId)]);
        if (stopped()) break;
        if (viewIsUsable(view)) {
          const outcome = publish(view);
          const waiting = hasPendingInteractions(null, view);
          // A receipt-bound terminal result remains authoritative when a later unrelated prompt is busy.
          if (outcome.verifiedNewTurn && outcome.terminal && (!waiting || baseline.trackedTurnId === outcome.latestTurnId)) {
            if (isRateLimitOutcome(outcome)) {
              const resumed = await waitForRecoveryResume(outcome.latestTurnId);
              if (stopped()) break;
              if (resumed?.resumed) {
                if (resumed.turnId) {
                  baseline.trackedTurnId = resumed.turnId;
                  stage.trackedTurnId = resumed.turnId;
                  knownTurn = resumed.turnId;
                } else {
                  if (outcome.latestTurnId) baseline.seenTurnIds?.add?.(outcome.latestTurnId);
                  baseline.trackedTurnId = "";
                  knownTurn = "";
                }
                signal.error = "";
                signal.errorTurnId = "";
                idleSince = null;
                stage.status = "running";
                appendRunLog(run, "info", "已收到 429 恢复续跑事件，继续跟踪当前阶段。", index);
                notify("runner");
                continue;
              }
            }
            return outcome;
          }
          if (!waiting && promptsReadUsable(prompts) && !isSessionBusy(view, prompts)) {
            idleSince ??= Date.now();
            if (Date.now() - idleSince >= 8000) {
              return { ...outcome, deliveryUncertain: true, errorMessage: outcome.errorMessage || "对话已空闲，但还未找到可以确认归属并结束的回合。" };
            }
          } else idleSince = null;
        }
        if (!viewIsUsable(view) || !promptsReadUsable(prompts)) {
          readErrors += 1;
          if (readErrors >= 5) return { deliveryUncertain: true, errorMessage: "连续读取会话或提示词队列失败，暂时无法核实结果。" };
        } else readErrors = 0;

        if (!unsupportedWait && idleSince === null && readErrors === 0) {
          const result = await waitForChange(WAIT_CHUNK_MS + 1000, () => typeof ctx.sessions?.wait === "function"
            ? ctx.sessions.wait({ id: sessionId, timeoutMs: WAIT_CHUNK_MS })
            : ctx.core.request("sessions.wait", { id: sessionId, timeoutMs: WAIT_CHUNK_MS }));
          if (stopped()) break;
          if (result?.woke) continue;
          if (result?.error && /unsupported|not found|unknown action|404/i.test(errorText(result.error))) unsupportedWait = true;
          if (hasPendingInteractions(result?.value, view) && stage.status !== "awaiting_interaction") {
            stage.status = "awaiting_interaction";
            notify("runner");
          }
        }
        await waitForChange(idleSince !== null ? 650 : 1500);
      }
      return stopped() ? {} : { deliveryUncertain: true, errorMessage: "等待阶段结果超过 45 分钟，请打开源会话核对。" };
    } finally {
      clearTimeout(streamTimer);
      controller.releaseSubscription(subscription);
      await controller.unwatchSession(sessionId);
    }
  };
}

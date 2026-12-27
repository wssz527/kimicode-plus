import { friendlyStopAlert, stopReasonLabel, summarizePill } from "../model/formatters.js";
import {
  DEFAULT_LEASE_HOURS,
  MAX_LEASE_HOURS,
  clampLeaseHours,
  hoursToCount,
  isPolicyEvent,
  matchesPendingKeepAliveConfirm,
} from "../model/policy.js";
import { createKeepAliveService } from "../services/keepalive.js";
import { subscribe } from "../services/metrics.js";
import { listen } from "../ui/dom.js";

function isValidViewFor(id, view) {
  return Boolean(id && view && typeof view === "object" && view.sessionId === id && typeof view.effectiveEnabled === "boolean");
}

function isTransientReadError(cause) {
  if (!cause || cause.name === "AbortError" || cause.retryable === false) return false;
  return [408, 429, 502, 503, 504].includes(cause.status) || cause.name === "TimeoutError"
    || ["NATIVE_TIMEOUT", "RATE_LIMIT", "ETIMEDOUT", "ECONNRESET"].includes(cause.code);
}

function compactError(cause) {
  if (cause?.status === 403) return "当前无权访问此会话";
  if (cause?.status === 404) return "会话已不存在";
  return "";
}

function getExplicitHoursFromView(view) {
  if (!view || typeof view !== "object") return null;
  if (view.pinned && Number(view.pinnedDurationMinutes) > 0) {
    return clampLeaseHours(Math.round(Number(view.pinnedDurationMinutes) / 60));
  }
  if (view.untilAt) {
    const ms = new Date(view.untilAt).getTime() - Date.now();
    if (Number.isFinite(ms) && ms > 0) {
      return clampLeaseHours(Math.round(ms / 3_600_000));
    }
  }
  if (Number(view.durationMinutes) > 0) {
    return clampLeaseHours(Math.round(Number(view.durationMinutes) / 60));
  }
  return null;
}

function deriveHoursFromView(view) {
  return getExplicitHoursFromView(view) ?? DEFAULT_LEASE_HOURS;
}

function isViewRunning(view) {
  return Boolean(view?.inFlight || (view?.leaseId && view.effectiveEnabled && view.state !== "stopped"));
}

function evaluateSaveResult(mode, opts, view, successMessage) {
  if (mode === "count") {
    if (view.mode !== mode || !view.effectiveEnabled || !view.leaseId || !isViewRunning(view)) {
      if (view.stoppedReason) {
        return {
          ok: false,
          error: friendlyStopAlert(view.stoppedReason, view.stoppedDetail)
            || view.stoppedDetail
            || stopReasonLabel(view.stoppedReason)
            || "保活开启失败",
        };
      }
      return {
        ok: false,
        error: "未确认开启保活，请刷新核对",
      };
    }
    return { ok: true, message: successMessage };
  }
  if (mode === "off") {
    if (view.mode !== mode || view.effectiveEnabled || view.leaseId || view.inFlight) {
      return {
        ok: false,
        error: "未确认停止保活，请刷新核对",
      };
    }
    return { ok: true, message: successMessage };
  }
  if (mode === "pin" && typeof opts?.pinned === "boolean" && (view.pinned ?? false) !== opts.pinned) {
    return {
      ok: false,
      error: opts.pinned
        ? "未确认设为常驻，请刷新核对"
        : "未确认取消常驻，请刷新核对",
    };
  }
  return { ok: true, message: successMessage };
}

export function createSessionLeaseController(ctx, lifecycle) {
  const service = createKeepAliveService(ctx);
  const pendingSaves = new Map();
  const unconfirmedSessions = new Set();
  const listeners = new Set();
  const getActiveId = () => (ctx.activeSessionId?.() || "").trim();
  let autoRetriedTarget = null;

  const state = {
    id: getActiveId(),
    target: Symbol("session"),
    view: null,
    loading: false,
    saving: false,
    error: "",
    readFailed: false,
    saveUnconfirmed: false,
    message: "",
    hoursDraft: DEFAULT_LEASE_HOURS,
    hoursDirty: false,
    allowWalletDraft: false,
    pinnedItems: [],
    unpinningId: "",
    readGeneration: 0,
    resetGeneration: 0,
    listGeneration: 0,
  };

  function isSameEpoch(resetGen) {
    return !lifecycle.closed && state.resetGeneration === resetGen;
  }

  function hasReliableView() {
    return Boolean(
      state.id
      && isValidViewFor(state.id, state.view)
      && !state.loading
      && !state.readFailed
      && !state.saveUnconfirmed,
    );
  }

  function emit() {
    if (lifecycle.closed) return;
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
        // isolate subscriber errors
      }
    }
  }

  function getSummary() {
    const reliable = !state.saveUnconfirmed && !state.readFailed;
    const cached = reliable ? service.peek(state.id) : undefined;
    const view = reliable
      ? (isValidViewFor(state.id, cached) ? cached : (isValidViewFor(state.id, state.view) ? state.view : undefined))
      : undefined;
    return summarizePill(state.id, view, state.loading || service.isLoading(state.id));
  }

  function setTarget(id) {
    state.id = id;
    state.target = Symbol(id || "empty");
    state.readGeneration += 1;
    const peeked = id ? service.peek(id) : null;
    state.view = isValidViewFor(id, peeked) ? peeked : null;
    state.loading = false;
    state.saving = Boolean(id && pendingSaves.has(id));
    state.readFailed = false;
    state.saveUnconfirmed = Boolean(id && unconfirmedSessions.has(id));
    state.error = state.saveUnconfirmed
      ? "上次提交未确认，不会自动重试，请刷新核对"
      : "";
    state.message = "";
    state.hoursDirty = false;
    state.hoursDraft = deriveHoursFromView(state.view);
    state.allowWalletDraft = Boolean(state.view?.allowWallet);
  }

  async function loadPinnedList() {
    if (lifecycle.closed) return;
    const resetEpoch = state.resetGeneration;
    const generation = ++state.listGeneration;
    try {
      const items = await service.list();
      if (!isSameEpoch(resetEpoch) || state.listGeneration !== generation) return;
      const pinned = items.filter(item => item && item.pinned);
      if (JSON.stringify(state.pinnedItems) !== JSON.stringify(pinned)) {
        state.pinnedItems = pinned;
        emit();
      }
    } catch {
      // ignore if host/mock does not expose keepalive.list
    }
  }

  async function load(force = false) {
    if (lifecycle.closed || !state.id) return;
    if (!force && unconfirmedSessions.has(state.id)) return;
    const { id, target } = state;
    const resetEpoch = state.resetGeneration;
    const generation = ++state.readGeneration;
    const isCurrent = () => (
      isSameEpoch(resetEpoch)
      && state.target === target
      && state.id === id
      && state.readGeneration === generation
    );
    const hadUnconfirmed = state.saveUnconfirmed || unconfirmedSessions.has(id);
    const hadReadError = state.readFailed;
    const canAutoRetry = !force
      && !state.view
      && !hadReadError
      && !hadUnconfirmed
      && !pendingSaves.has(id)
      && autoRetriedTarget !== target;
    let request = service.read(id, force);
    state.loading = !state.view || force;
    state.readFailed = false;
    if (force) state.message = "";
    emit();
    let retried = false;
    while (true) {
      try {
        const view = await request;
        if (!isCurrent()) return;
        if (!isValidViewFor(id, view)) {
          throw new Error("未返回当前会话保活状态");
        }
        unconfirmedSessions.delete(id);
        state.view = view;
        state.saveUnconfirmed = false;
        state.readFailed = false;
        if (hadUnconfirmed || hadReadError) state.error = "";
        if (!state.hoursDirty) state.hoursDraft = deriveHoursFromView(view);
        if (!state.saving) state.allowWalletDraft = Boolean(view.allowWallet);
        state.loading = false;
        emit();
        return;
      } catch (cause) {
        if (!isCurrent()) return;
        if (
          canAutoRetry
          && !retried
          && !unconfirmedSessions.has(id)
          && !pendingSaves.has(id)
          && isTransientReadError(cause)
        ) {
          retried = true;
          autoRetriedTarget = target;
          request = service.read(id, force);
          continue;
        }
        const detail = compactError(cause);
        state.loading = false;
        state.readFailed = true;
        state.saveUnconfirmed = hadUnconfirmed;
        state.error = hadUnconfirmed
          ? (detail ? `上次提交未确认，刷新失败，${detail}` : "上次提交未确认，刷新失败，请重试")
          : (detail ? `读取状态失败，${detail}` : "读取状态失败，请重试");
        emit();
        return;
      }
    }
  }

  async function applyMode(mode, options, successMessage = "已保存") {
    const targetSessionId = state.id;
    const resetEpoch = state.resetGeneration;
    if (lifecycle.closed || !targetSessionId || pendingSaves.has(targetSessionId)) return;
    const opts = typeof options === "number"
      ? { targetCount: options }
      : (options && typeof options === "object" ? options : {});
    const request = {
      mode,
      targetCount: opts.targetCount,
      durationMinutes: opts.durationMinutes,
      untilAt: opts.untilAt,
      allowWallet: opts.allowWallet,
      pinned: opts.pinned,
      previousLeaseId: state.view?.leaseId || "",
      previousUntilAt: state.view?.untilAt || "",
      successMessage,
      resetGen: resetEpoch,
      confirmed: false,
    };
    pendingSaves.set(targetSessionId, request);
    state.saving = true;
    state.message = "";
    state.error = "";
    state.readFailed = false;
    state.saveUnconfirmed = false;
    emit();
    try {
      const view = await service.setMode(targetSessionId, mode, opts);
      if (!isSameEpoch(resetEpoch)) return;
      if (request.confirmed) {
        void loadPinnedList();
        emit();
        return;
      }
      if (!isValidViewFor(targetSessionId, view)) {
        throw new Error("未返回保存后的保活状态");
      }
      unconfirmedSessions.delete(targetSessionId);
      const outcome = evaluateSaveResult(mode, opts, view, successMessage);
      if (state.id === targetSessionId) {
        state.readGeneration += 1;
        state.loading = false;
        state.readFailed = false;
        state.saveUnconfirmed = false;
        state.view = view;
        state.allowWalletDraft = Boolean(view.allowWallet);
        if (outcome.ok) {
          state.error = "";
          state.message = outcome.message;
          if (mode === "count") {
            state.hoursDirty = false;
            const explicitHours = getExplicitHoursFromView(view);
            if (explicitHours !== null) state.hoursDraft = explicitHours;
          }
        } else {
          state.message = "";
          state.error = outcome.error;
        }
      }
      void loadPinnedList();
    } catch (cause) {
      if (!isSameEpoch(resetEpoch) || request.confirmed) return;
      unconfirmedSessions.add(targetSessionId);
      if (state.id === targetSessionId) {
        state.readGeneration += 1;
        state.loading = false;
        state.message = "";
        state.readFailed = false;
        state.saveUnconfirmed = true;
        const detail = compactError(cause);
        state.error = detail
          ? `保存结果未确认，不会自动重试，请刷新核对，${detail}`
          : "保存结果未确认，不会自动重试，请刷新核对";
      }
    } finally {
      if (!isSameEpoch(resetEpoch)) return;
      if (pendingSaves.get(targetSessionId) === request) pendingSaves.delete(targetSessionId);
      if (state.id === targetSessionId && state.saving && !pendingSaves.has(targetSessionId)) {
        state.saving = false;
      }
      emit();
    }
  }

  function guardReliableAction() {
    if (lifecycle.closed || !state.id || state.id !== getActiveId() || state.saving || pendingSaves.has(state.id)) return false;
    if (hasReliableView()) return true;
    if (!state.loading) {
      state.message = "";
      if (!state.error) {
        state.error = state.saveUnconfirmed
          ? "上次提交未确认，请先刷新核对"
          : "状态未知，请先刷新核对";
      }
      emit();
    }
    return false;
  }

  function setHours(hours) {
    const next = clampLeaseHours(hours);
    if (state.hoursDraft === next && state.hoursDirty) return;
    state.hoursDraft = next;
    state.hoursDirty = true;
    if (!state.readFailed && !state.saveUnconfirmed) state.error = "";
    emit();
  }

  function setAllowWallet(allow) {
    const next = Boolean(allow);
    if (state.allowWalletDraft === next) return;
    state.allowWalletDraft = next;
    emit();
  }

  function start() {
    if (!guardReliableAction()) return;
    const hours = clampLeaseHours(state.hoursDraft);
    const mins = hours * 60;
    const pinned = Boolean(state.view.pinned);
    return applyMode("count", {
      targetCount: hoursToCount(hours),
      durationMinutes: mins,
      allowWallet: Boolean(state.allowWalletDraft),
      pinnedDurationMinutes: pinned ? mins : undefined,
    }, pinned ? `已开启常驻保活（本轮 ${hours} 小时）` : `已开启单次保活 ${hours} 小时`);
  }

  function extendOneHour() {
    if (!guardReliableAction()) return;
    const base = getExplicitHoursFromView(state.view) ?? clampLeaseHours(state.hoursDraft);
    const nextHours = Math.min(MAX_LEASE_HOURS, base + 1);
    const mins = nextHours * 60;
    const pinned = Boolean(state.view.pinned);
    return applyMode("count", {
      targetCount: hoursToCount(nextHours),
      durationMinutes: mins,
      allowWallet: Boolean(state.allowWalletDraft),
      pinnedDurationMinutes: pinned ? mins : undefined,
    }, nextHours >= MAX_LEASE_HOURS ? "已延长至最长上限 8 小时" : `已延长至 ${nextHours} 小时`);
  }

  function stop() {
    if (!guardReliableAction()) return;
    return applyMode("off", undefined, "已停止当前保活");
  }

  function togglePin() {
    if (!guardReliableAction()) return;
    const nextPinned = !Boolean(state.view.pinned);
    const hours = clampLeaseHours(state.hoursDraft);
    const mins = hours * 60;
    return applyMode("pin", {
      pinned: nextPinned,
      pinnedDurationMinutes: nextPinned ? mins : undefined,
    }, nextPinned ? "已标记为常驻会话，离开后将自动续保" : "已取消常驻标记");
  }

  async function unpinSession(sessionId) {
    const id = String(sessionId || "").trim();
    if (lifecycle.closed || !id || state.unpinningId) return;
    if (id === state.id) {
      if (hasReliableView() && state.view.pinned) await togglePin();
      return;
    }
    const resetEpoch = state.resetGeneration;
    state.unpinningId = id;
    emit();
    try {
      const view = await service.setMode(id, "pin", { pinned: false });
      if (!isSameEpoch(resetEpoch)) return;
      if (!isValidViewFor(id, view) || (view.pinned ?? false) !== false) {
        throw new Error("未确认取消常驻，请刷新核对");
      }
      state.pinnedItems = state.pinnedItems.filter(item => item.sessionId !== id);
      void loadPinnedList();
    } catch (cause) {
      if (!isSameEpoch(resetEpoch)) return;
      const detail = compactError(cause);
      state.error = detail ? `取消常驻失败，${detail}` : "取消常驻失败，请重试";
    } finally {
      if (!isSameEpoch(resetEpoch)) return;
      state.unpinningId = "";
      emit();
    }
  }

  function syncActive(force = false) {
    if (lifecycle.closed) return;
    const id = getActiveId();
    const changed = state.id !== id;
    if (changed) {
      setTarget(id);
    }
    const shouldLoad = Boolean(
      id && (
        force
        || (changed && !unconfirmedSessions.has(id))
        || (!state.view && !state.readFailed && !state.saveUnconfirmed && listeners.size > 0)
      ),
    );
    if (changed && !shouldLoad) {
      emit();
    }
    if (shouldLoad) {
      void load(force);
    }
    if (force || changed || listeners.size > 0) {
      void loadPinnedList();
    }
  }

  function handleReset() {
    if (lifecycle.closed) return;
    service.invalidateAll?.();
    pendingSaves.clear();
    unconfirmedSessions.clear();
    state.resetGeneration += 1;
    state.readGeneration += 1;
    state.listGeneration += 1;
    state.target = Symbol(state.id || "empty");
    state.view = null;
    state.loading = false;
    state.saving = false;
    state.error = "";
    state.readFailed = false;
    state.saveUnconfirmed = false;
    state.message = "";
    state.hoursDirty = false;
    state.hoursDraft = DEFAULT_LEASE_HOURS;
    state.allowWalletDraft = false;
    state.pinnedItems = [];
    state.unpinningId = "";
    const nextId = getActiveId();
    if (!nextId) emit();
    syncActive(true);
  }

  lifecycle.add(() => {
    listeners.clear();
    service.dispose();
    pendingSaves.clear();
    unconfirmedSessions.clear();
  });

  lifecycle.add(subscribe(ctx, "keepalive", event => {
    if (lifecycle.closed) return;
    if (event?.type === "keepalive.reset") {
      handleReset();
      return;
    }
    if (event?.type === "keepalive.changed") {
      void loadPinnedList();
      return;
    }
    if (event?.type !== "keepalive.session") return;
    const id = event.sessionId;
    const view = service.acceptLive(id, event.view);
    if (!view) return;
    const request = pendingSaves.get(id);
    if (request && matchesPendingKeepAliveConfirm(request, view)) {
      request.confirmed = true;
      pendingSaves.delete(id);
    }
    unconfirmedSessions.delete(id);
    if (state.id === id) {
      state.readGeneration += 1;
      state.view = view;
      state.loading = false;
      state.readFailed = false;
      state.saveUnconfirmed = false;
      if (!state.saving || request?.confirmed) {
        state.allowWalletDraft = Boolean(view.allowWallet);
      }
      if (request?.confirmed) {
        state.saving = false;
        const outcome = evaluateSaveResult(request.mode, request, view, request.successMessage || "已保存");
        if (outcome.ok) {
          state.error = "";
          state.message = `已保存，${outcome.message}`;
          if (request.mode === "count") {
            state.hoursDirty = false;
            const explicitHours = getExplicitHoursFromView(view);
            if (explicitHours !== null) state.hoursDraft = explicitHours;
          }
        } else {
          state.message = "";
          state.error = outcome.error;
        }
      } else {
        if (!state.hoursDirty) state.hoursDraft = deriveHoursFromView(view);
        if (!state.saving) { state.error = ""; state.message = ""; }
      }
    }
    void loadPinnedList();
    emit();
  }));

  lifecycle.add(subscribe(ctx, "automation", event => {
    if (lifecycle.closed) return;
    if (event?.type === "keepalive.reset") {
      handleReset();
      return;
    }
    if (!isPolicyEvent(event)) return;
    if (state.id) void load(true);
    void loadPinnedList();
  }));

  lifecycle.add(listen(globalThis, "ekd:active-session", () => syncActive()));
  lifecycle.add(listen(globalThis, "ekd:account-switched", () => handleReset()));

  return {
    state,
    getSummary,
    syncActive,
    load,
    loadPinnedList,
    applyMode,
    setHours,
    setAllowWallet,
    start,
    extendOneHour,
    stop,
    togglePin,
    unpinSession,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

import { errorText, friendlyStopAlert, stopReasonLabel, summarizePill } from "../model/formatters.js";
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

function deriveHoursFromView(view) {
  if (!view || typeof view !== "object") return DEFAULT_LEASE_HOURS;
  if (view.pinned && Number(view.pinnedDurationMinutes) > 0) {
    return clampLeaseHours(Math.round(Number(view.pinnedDurationMinutes) / 60));
  }
  if (view.untilAt) {
    const ms = new Date(view.untilAt).getTime() - Date.now();
    if (Number.isFinite(ms) && ms > 0) {
      return clampLeaseHours(Math.round(ms / 3_600_000));
    }
  }
  return DEFAULT_LEASE_HOURS;
}

export function createSessionLeaseController(ctx, lifecycle) {
  const service = createKeepAliveService(ctx);
  const pendingSaves = new Map();
  const listeners = new Set();
  const getActiveId = () => (ctx.activeSessionId?.() || "").trim();

  const state = {
    id: getActiveId(),
    target: Symbol("session"),
    view: null,
    loading: false,
    saving: false,
    error: "",
    readFailed: false,
    message: "",
    hoursDraft: DEFAULT_LEASE_HOURS,
    hoursDirty: false,
    allowWalletDraft: false,
    pinnedItems: [],
    unpinningId: "",
    readGeneration: 0,
  };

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
    return summarizePill(state.id, service.peek(state.id) ?? state.view ?? undefined, state.loading || service.isLoading(state.id));
  }

  function setTarget(id) {
    state.id = id;
    state.target = Symbol(id || "empty");
    state.view = id ? (service.peek(id) ?? null) : null;
    state.loading = false;
    state.saving = Boolean(id && pendingSaves.has(id));
    state.error = "";
    state.readFailed = false;
    state.message = "";
    state.hoursDirty = false;
    state.hoursDraft = deriveHoursFromView(state.view);
    state.allowWalletDraft = Boolean(state.view?.allowWallet);
  }

  async function loadPinnedList() {
    if (lifecycle.closed) return;
    try {
      const items = await service.list();
      if (lifecycle.closed) return;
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
    const { id, target } = state;
    const generation = ++state.readGeneration;
    const isCurrent = () => !lifecycle.closed && state.target === target && state.readGeneration === generation;
    const request = service.read(id, force);
    state.loading = !state.view;
    state.readFailed = false;
    emit();
    try {
      const view = await request;
      if (!isCurrent()) return;
      state.view = view;
      if (!state.hoursDirty) state.hoursDraft = deriveHoursFromView(view);
      if (!state.saving) state.allowWalletDraft = Boolean(view?.allowWallet);
      state.loading = false;
      emit();
    } catch (cause) {
      if (!isCurrent()) return;
      state.loading = false;
      state.readFailed = true;
      state.error = `读取会话保活状态失败：${errorText(cause)}`;
      emit();
    }
  }

  async function applyMode(mode, options, successMessage = "已保存") {
    const targetSessionId = state.id;
    const target = state.target;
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
      confirmed: false,
    };
    const isSameTarget = () => !lifecycle.closed && state.target === target && state.id === targetSessionId;
    pendingSaves.set(targetSessionId, request);
    state.saving = true;
    state.message = "";
    state.error = "";
    state.readFailed = false;
    emit();
    try {
      const view = await service.setMode(targetSessionId, mode, opts);
      if (lifecycle.closed) return;
      if (request.confirmed) {
        void loadPinnedList();
        emit();
        return;
      }
      if (!view) throw new Error("核心没有返回已保存的会话状态。");
      if (isSameTarget()) {
        state.view = view;
        state.hoursDirty = false;
        if (mode === "count" && !view.leaseId && view.stoppedReason) {
          state.error = friendlyStopAlert(view.stoppedReason, view.stoppedDetail)
            || view.stoppedDetail
            || stopReasonLabel(view.stoppedReason)
            || "保活开启失败";
        } else {
          state.error = "";
          state.message = successMessage;
        }
      }
      void loadPinnedList();
    } catch (cause) {
      if (!isSameTarget() || request.confirmed) return;
      state.error = `保存失败：${errorText(cause)}`;
      void load(true);
    } finally {
      if (pendingSaves.get(targetSessionId) === request) pendingSaves.delete(targetSessionId);
      if (state.id === targetSessionId && state.saving && !pendingSaves.has(targetSessionId)) {
        state.saving = false;
        state.view = service.peek(targetSessionId) ?? state.view;
      }
      emit();
    }
  }

  function setHours(hours) {
    const next = clampLeaseHours(hours);
    if (state.hoursDraft === next && state.hoursDirty) return;
    state.hoursDraft = next;
    state.hoursDirty = true;
    state.error = "";
    emit();
  }

  function setAllowWallet(allow) {
    const next = Boolean(allow);
    if (state.allowWalletDraft === next) return;
    state.allowWalletDraft = next;
    emit();
  }

  function start() {
    const hours = clampLeaseHours(state.hoursDraft);
    const mins = hours * 60;
    const pinned = Boolean(state.view?.pinned);
    return applyMode("count", {
      targetCount: hoursToCount(hours),
      durationMinutes: mins,
      allowWallet: Boolean(state.allowWalletDraft),
      pinned,
      pinnedDurationMinutes: pinned ? mins : undefined,
    }, pinned ? `已开启常驻保活（本轮 ${hours} 小时）` : `已开启单次保活 ${hours} 小时`);
  }

  function extendOneHour() {
    const base = Math.max(clampLeaseHours(state.hoursDraft), deriveHoursFromView(state.view));
    const nextHours = Math.min(MAX_LEASE_HOURS, base + 1);
    state.hoursDraft = nextHours;
    state.hoursDirty = true;
    const mins = nextHours * 60;
    const pinned = Boolean(state.view?.pinned);
    return applyMode("count", {
      targetCount: hoursToCount(nextHours),
      durationMinutes: mins,
      allowWallet: Boolean(state.allowWalletDraft),
      pinned,
      pinnedDurationMinutes: pinned ? mins : undefined,
    }, nextHours >= MAX_LEASE_HOURS ? "已延长至最长上限 8 小时" : `已延长至 ${nextHours} 小时`);
  }

  function stop() {
    const pinned = Boolean(state.view?.pinned);
    const mins = clampLeaseHours(state.hoursDraft) * 60;
    return applyMode("off", {
      pinned,
      pinnedDurationMinutes: pinned ? mins : undefined,
    }, "已停止当前保活");
  }

  function togglePin() {
    const nextPinned = !Boolean(state.view?.pinned);
    const hours = clampLeaseHours(state.hoursDraft);
    const mins = hours * 60;
    const isRunning = Boolean(state.view?.mode === "count" && state.view?.effectiveEnabled && state.view?.state !== "stopped");
    if (isRunning) {
      return applyMode("count", {
        targetCount: hoursToCount(hours),
        durationMinutes: mins,
        allowWallet: Boolean(state.allowWalletDraft),
        pinned: nextPinned,
        pinnedDurationMinutes: nextPinned ? mins : undefined,
      }, nextPinned ? "已标记为常驻会话" : "已取消常驻标记");
    }
    return applyMode("default", {
      pinned: nextPinned,
      pinnedDurationMinutes: nextPinned ? mins : undefined,
    }, nextPinned ? "已标记为常驻会话，离开后将自动续保" : "已取消常驻标记");
  }

  async function unpinSession(sessionId) {
    const id = String(sessionId || "").trim();
    if (lifecycle.closed || !id || state.unpinningId) return;
    if (id === state.id) {
      if (state.view?.pinned) await togglePin();
      return;
    }
    state.unpinningId = id;
    emit();
    try {
      await service.setMode(id, "off", { pinned: false });
      state.pinnedItems = state.pinnedItems.filter(item => item.sessionId !== id);
      void loadPinnedList();
    } catch (cause) {
      state.error = `取消常驻标记失败：${errorText(cause)}`;
    } finally {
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
      emit();
    }
    if (id && (changed || force || (!state.view && listeners.size > 0))) {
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
    state.view = null;
    state.saving = false;
    state.error = "";
    state.message = "";
    state.hoursDirty = false;
    emit();
    syncActive(true);
  }

  lifecycle.add(() => {
    listeners.clear();
    service.dispose();
    pendingSaves.clear();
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
    if (state.id === id) {
      state.readGeneration += 1;
      state.view = view;
      state.loading = false;
      if (!state.hoursDirty) state.hoursDraft = deriveHoursFromView(view);
      if (state.readFailed) state.error = "";
      state.readFailed = false;
      if (request?.confirmed) {
        state.saving = false;
        state.message = "已保存";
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

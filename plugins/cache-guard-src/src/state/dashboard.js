import { errorText } from "../model/formatters.js";
import { isPolicyEvent, normalizePolicy } from "../model/policy.js";
import { cacheChanges, coreRequest, readings, subscribe, timedRead } from "../services/metrics.js";
import { createDashboardView } from "../ui/dashboard.js";
import { createCleanup, listen } from "../ui/dom.js";

const allReadings = Object.keys(readings);
const policySections = ["policy", "recovery", "sessions"];

export function createDashboard(ctx, element) {
  const doc = element.ownerDocument || document;
  const lifecycle = createCleanup();
  const pendingReads = new Map();
  const scheduledReads = new Map();
  const lastReadAt = new Map();
  const pendingDraws = new Set();
  const signatures = new Map();
  let drawTimer;
  let refreshTimer;
  let manualRefresh = false;
  let requestedRefresh = false;
  let intersecting = null;
  let wasVisible = false;
  let policyVersion = 0;
  let recoveryVersion = 0;
  let policyTail = Promise.resolve();
  let policyPending = 0;
  const writes = new AbortController();
  const isVisible = () => doc.visibilityState !== "hidden" && (intersecting ?? !element.closest?.("[hidden]"));

  const state = {
    refreshing: false, error: "", notice: "", keepAliveAlert: "",
    summary: null, showAllModels: false, sessions: [], retention: null, retentionModel: "",
    receipts: [], history: null, range: "24h", readings: {},
    policy: normalizePolicy(), policyReady: false, pendingFields: new Map(),
    editingCount: 0, checkingRecovery: false, recoveryBusyKey: "",
  };

  function queueDraw(...sections) {
    for (const section of sections) pendingDraws.add(section);
    if (lifecycle.closed || state.editingCount || !isVisible() || drawTimer !== undefined || !pendingDraws.size) return;
    drawTimer = setTimeout(() => {
      drawTimer = undefined;
      if (lifecycle.closed || state.editingCount || !isVisible()) return;
      const sections = [...pendingDraws];
      pendingDraws.clear();
      view.render(sections);
    }, 0);
  }

  function beginEdit() { state.editingCount += 1; }
  function endEdit() {
    state.editingCount = Math.max(0, state.editingCount - 1);
    queueDraw();
    scheduleRefresh();
  }

  const view = createDashboardView(ctx, element, state, {
    refresh: () => requestRefresh(true), beginEdit, endEdit, enqueuePolicyPatch, runRecoveryCheck,
    toggleWatchSession,
    chooseRange(range) {
      if (range === state.range) return;
      state.range = range;
      retry("history");
    },
    retry,
  });
  lifecycle.add(view.dispose);
  lifecycle.add(() => {
    clearTimeout(drawTimer);
    clearTimeout(refreshTimer);
    for (const [key, read] of pendingReads) {
      pendingReads.delete(key);
      read.controller.abort();
    }
    writes.abort();
  });

  function updateRecovery(raw) {
    if (!raw || typeof raw !== "object") return;
    const next = normalizePolicy({ recovery: raw }, state.policy).recovery;
    if (JSON.stringify(state.policy.recovery) === JSON.stringify(next)) return;
    state.policy = { ...state.policy, recovery: next };
    queueDraw("recovery", "sessions");
  }

  function updatePolicy(raw, preserveRecovery = false) {
    if (!raw || typeof raw !== "object") return;
    const previous = state.policy;
    state.policy = normalizePolicy(raw, previous);
    if (preserveRecovery) state.policy.recovery = previous.recovery;
    if (!state.policyReady || JSON.stringify(previous) !== JSON.stringify(state.policy)) queueDraw(...policySections);
    state.policyReady = true;
  }

  function invalidate(key) {
    const read = pendingReads.get(key);
    if (!read) return;
    pendingReads.delete(key);
    read.controller.abort();
  }

  function queueRead(key, fresh = false) {
    if (lifecycle.closed) return;
    if (fresh) invalidate(key);
    const due = fresh ? 0 : Math.max(Date.now() + 120, (lastReadAt.get(key) ?? 0) + (readings[key].delay ?? 0));
    scheduledReads.set(key, Math.min(scheduledReads.get(key) ?? Infinity, due));
    scheduleRefresh();
  }

  function requestRefresh(manual = false) {
    requestedRefresh = true;
    manualRefresh ||= manual;
    scheduleRefresh();
  }

  function scheduleRefresh() {
    clearTimeout(refreshTimer);
    refreshTimer = undefined;
    if (lifecycle.closed || state.editingCount || !isVisible() || (!requestedRefresh && scheduledReads.size === 0)) return;
    const delay = requestedRefresh ? 0 : Math.max(0, Math.min(...scheduledReads.values()) - Date.now());
    refreshTimer = setTimeout(flushRefresh, delay);
  }

  function flushRefresh() {
    refreshTimer = undefined;
    if (lifecycle.closed || state.editingCount || !isVisible()) return;
    if (requestedRefresh) {
      const manual = manualRefresh;
      requestedRefresh = false;
      manualRefresh = false;
      scheduledReads.clear();
      void refreshAll(manual);
    } else {
      const now = Date.now();
      for (const [key, due] of scheduledReads) {
        if (due > now) continue;
        scheduledReads.delete(key);
        void load(key);
      }
    }
    scheduleRefresh();
  }

  function retry(key) {
    queueRead(key, true);
    state.readings[key] = { status: "loading" };
    queueDraw(key);
  }

  function load(key) {
    const existing = pendingReads.get(key);
    if (existing) return existing.promise;
    const config = readings[key];
    const params = key === "history" ? { range: state.range } : config.params;
    const read = { controller: new AbortController() };
    const policyAtStart = policyVersion;
    const recoveryAtStart = recoveryVersion;
    lastReadAt.set(key, Date.now());
    if (state.readings[key]?.status !== "ready" || (key === "history" && state.history?.range !== state.range)) {
      state.readings[key] = { status: "loading" };
      queueDraw(key, "banners");
    }
    const isCurrent = () => pendingReads.get(key) === read && !lifecycle.closed;
    read.promise = timedRead(ctx, config.action, params, read.controller).then(value => {
      if (!isCurrent()) return;
      if (key === "policy") {
        if (!policyPending && policyAtStart === policyVersion) updatePolicy(value, recoveryAtStart !== recoveryVersion);
      } else if (key === "recovery") {
        if (recoveryAtStart === recoveryVersion && !state.checkingRecovery && !state.recoveryBusyKey) {
          recoveryVersion += 1;
          updateRecovery(value);
        }
      } else {
        const next = key === "history" && value && typeof value === "object" ? { ...value, range: params.range }
          : Array.isArray(state[key]) ? (Array.isArray(value) ? value : []) : value ?? null;
        const signature = JSON.stringify(next);
        if (signature !== signatures.get(key)) {
          signatures.set(key, signature);
          state[key] = next;
          queueDraw(key);
        }
      }
      if (state.readings[key]?.status !== "ready") {
        state.readings[key] = { status: "ready" };
        queueDraw(key, "banners");
      }
    }).catch(cause => {
      if (!isCurrent()) return;
      state.readings[key] = { status: "error", error: errorText(cause) };
      queueDraw(key, "banners");
    }).finally(() => {
      if (isCurrent()) pendingReads.delete(key);
    });
    pendingReads.set(key, read);
    return read.promise;
  }

  let refreshVersion = 0;
  async function refreshAll(manual) {
    const generation = ++refreshVersion;
    state.refreshing ||= manual;
    if (manual) state.error = "";
    queueDraw("header", "banners");
    await Promise.all(allReadings.map(load));
    if (lifecycle.closed || generation !== refreshVersion) return;
    if (state.refreshing && allReadings.every(key => state.readings[key]?.status === "ready")) state.notice = "数据已刷新。";
    state.refreshing = false;
    queueDraw("header", "banners", "notice");
  }

  function enqueuePolicyPatch(patch, successMessage, field, proposedValue) {
    if (lifecycle.closed || !state.policyReady) return Promise.resolve();
    state.error = "";
    state.notice = "";
    policyPending += 1;
    policyVersion += 1;
    if (patch.recovery) recoveryVersion += 1;
    if (field) state.pendingFields.set(field, proposedValue);
    queueDraw(...policySections, "banners", "notice");
    const run = async () => {
      try {
        const recoveryAtStart = recoveryVersion;
        const saved = await coreRequest(ctx, "automation.set", patch, writes.signal);
        if (lifecycle.closed) return;
        const key = Object.keys(patch)[0];
        if (!saved?.[key] || typeof saved[key] !== "object") throw new Error("核心没有返回已保存的策略。");
        const accepted = key === "recovery" && recoveryAtStart !== recoveryVersion
          ? { ...saved.recovery, entries: state.policy.recovery.entries }
          : saved[key];
        updatePolicy({ [key]: accepted });
        state.notice = successMessage;
      } catch (cause) {
        if (lifecycle.closed) return;
        state.error = `保存策略失败：${errorText(cause)}`;
        queueRead("policy", true);
        if (patch.recovery) queueRead("recovery", true);
      } finally {
        policyPending -= 1;
        if (field) state.pendingFields.delete(field);
        queueDraw(...policySections, "banners", "notice");
      }
    };
    policyTail = policyTail.then(run);
    return policyTail;
  }

  async function recoveryAction(action, params, message) {
    state.error = "";
    state.notice = "";
    recoveryVersion += 1;
    queueDraw("banners", "notice", "recovery", "sessions");
    try {
      const next = await coreRequest(ctx, action, params, writes.signal);
      if (lifecycle.closed) return;
      recoveryVersion += 1;
      updateRecovery(next);
      state.notice = message;
      if (action === "recovery.check") receiptChanged();
    } catch (cause) {
      if (!lifecycle.closed) state.error = `续跑操作失败：${errorText(cause)}`;
    } finally {
      state.checkingRecovery = false;
      state.recoveryBusyKey = "";
      queueDraw("banners", "notice", "recovery", "sessions");
    }
  }

  function runRecoveryCheck() {
    if (lifecycle.closed || state.checkingRecovery || state.recoveryBusyKey) return;
    state.checkingRecovery = true;
    void recoveryAction("recovery.check", undefined, "已执行额度恢复检查。");
  }

  function toggleWatchSession(id, kind, watch) {
    if (lifecycle.closed || !id || state.checkingRecovery || state.recoveryBusyKey) return;
    state.recoveryBusyKey = `${kind}:${id}`;
    void recoveryAction(watch ? "recovery.watch" : "recovery.unwatch", { id, kind }, watch ? "已加入限流自动续跑监听。" : "已停止监听该会话。");
  }

  function receiptChanged() {
    invalidate("receipts");
    queueRead("receipts");
  }

  lifecycle.add(subscribe(ctx, "cache", event => {
    for (const key of cacheChanges(event)) {
      if (key === "receipts") receiptChanged();
      else queueRead(key);
    }
  }));
  lifecycle.add(subscribe(ctx, "automation", event => {
    if (lifecycle.closed) return;
    if (isPolicyEvent(event) && !policyPending) {
      policyVersion += 1;
      if (event.recovery) recoveryVersion += 1;
      updatePolicy(event);
    }
    if (event?.kind) receiptChanged();
  }));
  lifecycle.add(subscribe(ctx, "keepalive", event => {
    if (lifecycle.closed) return;
    if (event?.type === "keepalive.alert" && event.message) {
      state.keepAliveAlert = String(event.message);
      queueDraw("banners");
    } else if (event?.type === "keepalive.reset") {
      invalidate("summary", "sessions", "receipts");
      requestRefresh();
    }
  }));
  lifecycle.add(subscribe(ctx, "recovery", event => {
    if (lifecycle.closed || !event || typeof event !== "object") return;
    if (("entries" in event || "enabled" in event) && !policyPending && !state.checkingRecovery && !state.recoveryBusyKey) {
      recoveryVersion += 1;
      updateRecovery(event);
    }
  }));
  lifecycle.add(listen(globalThis, "ekd:active-session", () => queueDraw("recovery")));
  lifecycle.add(listen(globalThis, "ekd:account-switched", () => {
    if (lifecycle.closed) return;
    invalidate("summary", "sessions", "receipts", "recovery");
    requestRefresh();
  }));

  function checkVisibility() {
    if (!isVisible()) {
      wasVisible = false;
      clearTimeout(refreshTimer);
      refreshTimer = undefined;
      return;
    }
    if (!wasVisible) {
      wasVisible = true;
      requestRefresh();
    }
    queueDraw();
  }

  lifecycle.add(listen(doc, "visibilitychange", checkVisibility));
  const Observer = doc.defaultView?.IntersectionObserver ?? globalThis.IntersectionObserver;
  if (Observer) {
    const observer = new Observer(entries => {
      intersecting = entries.some(entry => entry.isIntersecting);
      checkVisibility();
    });
    observer.observe(view.root);
    lifecycle.add(() => observer.disconnect());
  }
  view.render(["header", "banners", "summary", "history", "policy", "recovery", "retention", "sessions", "receipts", "notice"]);
  checkVisibility();
  return lifecycle.dispose;
}

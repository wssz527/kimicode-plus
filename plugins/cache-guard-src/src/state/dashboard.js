import { errorText } from "../model/formatters.js";
import { isPolicyEvent, normalizePolicy } from "../model/policy.js";
import { cacheChanges, coreRequest, readings, subscribe, timedRead } from "../services/metrics.js";
import { createDashboardView } from "../ui/dashboard.js";
import { createCleanup, listen } from "../ui/dom.js";

const allReadings = Object.keys(readings);
const policySections = ["policy", "compaction", "recovery", "advanced", "sessions"];

export function createDashboard(ctx, element, options = {}) {
  const doc = element.ownerDocument || document;
  const surface = options.surface === "right-panel" ? "right-panel" : "settings";
  const sessionController = options.sessionController || null;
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
    activeTab: "main",
    advancedOpen: false,
    settingsPinnedItems: [],
    unpinningId: "",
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

  async function refreshSettingsPinnedList() {
    if (lifecycle.closed || sessionController) return;
    try {
      const res = await coreRequest(ctx, "keepalive.list", {}, writes.signal);
      if (lifecycle.closed) return;
      const items = Array.isArray(res?.items) ? res.items.filter(item => item && item.pinned) : [];
      if (JSON.stringify(state.settingsPinnedItems) !== JSON.stringify(items)) {
        state.settingsPinnedItems = items;
        queueDraw("policy");
      }
    } catch {
      // ignore if host/mock does not expose keepalive.list
    }
  }

  async function unpinSession(sessionId) {
    const id = String(sessionId || "").trim();
    if (!id || lifecycle.closed) return;
    if (sessionController) {
      await sessionController.unpinSession(id);
      queueDraw("policy");
      return;
    }
    if (state.unpinningId) return;
    state.unpinningId = id;
    queueDraw("policy");
    try {
      await coreRequest(ctx, "keepalive.session.set", { id, mode: "off", pinned: false }, writes.signal);
      if (lifecycle.closed) return;
      state.settingsPinnedItems = state.settingsPinnedItems.filter(item => item.sessionId !== id);
      state.notice = "已取消常驻标记。";
    } catch (cause) {
      if (!lifecycle.closed) state.error = `取消常驻标记失败：${errorText(cause)}`;
    } finally {
      state.unpinningId = "";
      queueDraw("policy", "banners", "notice");
    }
  }

  const view = createDashboardView(ctx, element, state, {
    refresh: () => {
      if (sessionController) sessionController.syncActive(true);
      else void refreshSettingsPinnedList();
      requestRefresh(true);
    },
    beginEdit,
    endEdit,
    enqueuePolicyPatch,
    runRecoveryCheck,
    toggleWatchSession,
    unpinSession,
    toggleAdvanced() {
      state.advancedOpen = !state.advancedOpen;
      view.render(["advanced"]);
    },
    openAccountSwitch() {
      void Promise.resolve(ctx.commands?.execute?.("kimicode-plus.accounts.openSwitch")).catch(() => {
        state.notice = "请先安装并启用「多账号切换」插件。";
        queueDraw("notice");
      });
    },
    chooseRange(range) {
      if (range === state.range) return;
      state.range = range;
      retry("history");
    },
    chooseTab(tab) {
      const normalized = tab === "stats" ? "stats" : "main";
      if (state.activeTab === normalized) return;
      state.activeTab = normalized;
      view.render(["header", "tabs"]);
    },
    retry,
  }, { surface, sessionController });
  lifecycle.add(view.dispose);
  if (sessionController) {
    lifecycle.add(sessionController.subscribe(() => {
      if (!lifecycle.closed) view.render(["header", "policy", "advanced"]);
    }));
  }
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
    queueDraw("recovery", "advanced", "sessions");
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
    if (state.refreshing && allReadings.every(key => state.readings[key]?.status === "ready")) state.notice = "状态已刷新。";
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
    void recoveryAction("recovery.check", undefined, "已核对额度恢复状态。");
  }

  function toggleWatchSession(id, kind, watch) {
    if (lifecycle.closed || !id || state.checkingRecovery || state.recoveryBusyKey) return;
    state.recoveryBusyKey = `${kind}:${id}`;
    void recoveryAction(watch ? "recovery.watch" : "recovery.unwatch", { id, kind }, watch ? "已加入限流自动续跑。" : "已停止监听该任务。");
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
      void refreshSettingsPinnedList();
    } else if (event?.type === "keepalive.session" || event?.type === "keepalive.changed") {
      void refreshSettingsPinnedList();
    }
  }));
  lifecycle.add(subscribe(ctx, "recovery", event => {
    if (lifecycle.closed || !event || typeof event !== "object") return;
    if (("entries" in event || "enabled" in event) && !policyPending && !state.checkingRecovery && !state.recoveryBusyKey) {
      recoveryVersion += 1;
      updateRecovery(event);
    }
  }));
  lifecycle.add(listen(globalThis, "ekd:active-session", () => queueDraw("recovery", "policy")));
  lifecycle.add(listen(globalThis, "ekd:account-switched", () => {
    if (lifecycle.closed) return;
    invalidate("summary", "sessions", "receipts", "recovery");
    requestRefresh();
    void refreshSettingsPinnedList();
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
      void refreshSettingsPinnedList();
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
  const initialSections = ["header", "banners", "recovery", "policy", "compaction", "advanced", "summary", "history", "retention", "sessions", "receipts", "notice"];
  if (surface === "right-panel") initialSections.splice(1, 0, "tabs");
  view.render(initialSections);
  checkVisibility();
  if (sessionController && isVisible()) sessionController.syncActive();
  const handle = () => lifecycle.dispose();
  handle.dispose = handle;
  handle.selectTab = tab => {
    if (lifecycle.closed || surface !== "right-panel") return;
    state.activeTab = tab === "stats" ? "stats" : "main";
    view.render(["header", "tabs"]);
  };
  handle.focusSession = () => {
    if (lifecycle.closed || surface !== "right-panel") return;
    state.activeTab = "main";
    view.render(["header", "tabs"]);
    sessionController?.syncActive(true);
    view.focusSession?.();
  };
  return handle;
}

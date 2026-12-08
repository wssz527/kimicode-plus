import { createTaskDialog } from '../ui/task-dialog.js';
import { renderMainArea } from '../ui/main-view.js';
import { renderSessionRightPanel } from '../ui/right-panel.js';
import { createTaskActions } from './task-actions.js';
import { createTaskCard } from '../ui/task-card.js';
import { createScheduleService } from '../services/schedule.js';
import { createScheduleRefresh } from './refresh.js';
import { SCHEDULER_ICON } from '../model/schedule-rule.js';

async function activate(ctx) {
  let disposed = false;
  let mainHandle = null;
  let panelHandle = null;

  const state = {
    loading: true,
    error: "",
    activeTab: "tasks",
    tasks: [],
    runs: [],
    runFilterTaskId: "",
    kapConnected: true,
    kapReason: "",
    runningTaskIds: [],
    unreadCount: 0,
    prefs: { autoMarkRead: false, maxConcurrent: 2, minQuotaPercent: 10 },
    autoAttach: null,
    highlightRunId: "",
    prefsNotice: "",
    models: [],
    loadingModels: false,
    sessions: [],
    rightPanelSessionId: "",
  };

  const listeners = new Set();
  const actionFor = createTaskActions(notify);
  const card = (doc, task, options) => createTaskCard(doc, task, options, { ctx, state, actionFor, notify, refreshAll, openTaskDialog, isDisposed: () => disposed, service });

  function notify() {
    for (const fn of [...listeners]) {
      try { fn(); } catch {}
    }
  }

  const service = createScheduleService(ctx);
  const refreshState = createScheduleRefresh({ service, state, notify, canRefresh: () => listeners.size > 0 });
  const refreshAll = refreshState.refresh;
  let scheduleSubscription;
  try { scheduleSubscription = ctx.events?.on?.("schedule", refreshState.schedule); } catch {}
  const fallbackPoll = scheduleSubscription ? null : setInterval(() => {
    if (typeof document === "undefined" || document.visibilityState !== "hidden") refreshState.schedule();
  }, 30_000);
  fallbackPoll?.unref?.();
  function refreshSessions() {
    return service.sessions().then(sessions => {
      if (!disposed && state.sessions !== sessions) {
        state.sessions = sessions;
        notify();
      }
    });
  }
  function refreshModels() {
    state.loadingModels = true;
    return service.models().then(models => {
      if (!disposed) {
        state.models = models;
        state.loadingModels = false;
      }
    }).catch(() => {
      if (!disposed) state.loadingModels = false;
    });
  }

  function closeMainArea() {
    if (!mainHandle) return;
    const handle = mainHandle;
    mainHandle = null;
    handle.dispose();
  }

  const onActiveSessionChange = () => {
    closeMainArea();
    // 右侧面板跟随当前会话：切会话后它必须显示新会话的绑定任务，否则卡片
    // 仍属于上一个会话，点进去的创建按钮也会带错 sessionId。
    state.rightPanelSessionId = ctx.sessions?.activeId?.() || "";
    if (listeners.size > 0) void refreshSessions();
    notify();
  };
  const onOpenRunsEvent = event => {
    const detail = event && typeof event === "object" ? event.detail : null;
    if (detail && typeof detail === "object") {
      state.runFilterTaskId = typeof detail.taskId === "string" ? detail.taskId : "";
      state.highlightRunId = typeof detail.runId === "string" ? detail.runId : "";
    }
    openMainArea("runs");
  };
  const onAttachChanged = () => {
    void refreshAll();
  };
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("ekd:active-session", onActiveSessionChange);
    window.addEventListener("ekd:scheduler-open-runs", onOpenRunsEvent);
    window.addEventListener("ekd:attach-changed", onAttachChanged);
  }

  const taskDialog = createTaskDialog({ ctx, state, isDisposed: () => disposed, refreshSessions, refreshModels, refreshAll });
  const openTaskDialog = taskDialog.open;
  const view = { ctx, state, notify, listeners, card, refreshSessions, refreshAll, closeMainArea, openTaskDialog, openMainArea };

  function openMainArea(initialTab) {
    if (disposed) return;
    if (initialTab) state.activeTab = initialTab;
    if (!ctx.mainArea) return;
    if (mainHandle && !state.mainHostEl?.isConnected) {
      mainHandle = null;
    }
    if (!mainHandle) {
      mainHandle = ctx.mainArea.mount({
        mode: "page",
        render: element => {
          const cleanup = renderMainArea(element, view);
          state.mainHostEl = element;
          return () => {
            if (state.mainHostEl === element) {
              state.mainHostEl = null;
              mainHandle = null;
            }
            cleanup();
          };
        },
      });
    } else {
      notify();
      void refreshAll();
    }
  }

  if (ctx.sidebarNav) {
    ctx.sidebarNav.add({
      id: "scheduler",
      title: "定时任务",
      icon: SCHEDULER_ICON,
      open: () => openMainArea(),
    });
  }

  if (ctx.rightPanel) {
    panelHandle = ctx.rightPanel.mount({
      title: "定时任务",
      render: element => renderSessionRightPanel(element, view),
    });
  }

  if (ctx.entry) {
    ctx.entry.add({
      id: "scheduler-session",
      title: "定时任务",
      icon: SCHEDULER_ICON,
      open: () => {
        state.rightPanelSessionId = ctx.sessions?.activeId?.() || "";
        if (panelHandle) {
          const mounted = listeners.size;
          panelHandle.open();
          if (mounted && listeners.size === mounted) void refreshAll();
        } else {
          openMainArea("tasks");
        }
      },
    });
  }

  ctx.onDispose?.(() => {
    disposed = true;
    if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("ekd:active-session", onActiveSessionChange);
      window.removeEventListener("ekd:scheduler-open-runs", onOpenRunsEvent);
      window.removeEventListener("ekd:attach-changed", onAttachChanged);
    }
    scheduleSubscription?.dispose?.();
    if (typeof scheduleSubscription === "function") scheduleSubscription();
    clearInterval(fallbackPoll);
    refreshState.dispose();
    taskDialog.dispose();
    closeMainArea();
    panelHandle?.dispose();
    panelHandle = null;
    listeners.clear();
  });

  return { status: "active" };
}

export { activate };

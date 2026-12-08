import { el, mountShell, syncChildren } from './dom.js';
import { renderTaskList } from './task-list.js';

export function renderSessionRightPanel(element, { ctx, state, listeners, card, refreshSessions, refreshAll, openTaskDialog, openMainArea }) {
  const doc = element.ownerDocument;
  const { shell, dispose } = mountShell(ctx, element, true);

  const heading = el(doc, "div", {});
  const bannersSlot = el(doc, "div", {});
  const body = el(doc, "div", { class: "sched-body" });
  shell.replaceChildren(heading, bannersSlot, body);
  const cards = new Map();
  const draw = () => {
    const activeId = ctx.sessions?.activeId?.() || state.rightPanelSessionId || "";
    state.rightPanelSessionId = activeId;
    const activeSession = state.sessions.find(s => s.id === activeId);
    const boundTasks = activeId ? state.tasks.filter(t => t.mode === "bound_session" && t.sessionId === activeId) : [];

    const head = el(doc, "div", { class: "sched-head" }, [
      el(doc, "div", { class: "sched-head-main" }, [
        el(doc, "h2", { class: "sched-title", text: "本会话定时任务" }),
        el(doc, "p", { class: "sched-subtitle", text: "查看并管理绑定当前会话的定时任务" }),
      ]),
      el(doc, "div", { class: "sched-head-actions" }, [
        el(doc, "button", {
          type: "button",
          class: "sched-btn",
          text: "全部任务",
          onClick: () => openMainArea("tasks"),
        }),
        el(doc, "button", {
          type: "button",
          class: "sched-btn primary",
          disabled: !activeId,
          text: "+ 为本会话创建定时任务",
          onClick: () => openTaskDialog({
            mode: "bound_session",
            sessionId: activeId,
            cwd: activeSession?.cwd || "",
          }),
        }),
      ]),
    ]);

    const bodyChildren = [];
    const taskIds = new Set(boundTasks.map(task => task.id));
    for (const id of cards.keys()) if (!taskIds.has(id)) cards.delete(id);
    if (!activeId) {
      bodyChildren.push(el(doc, "div", { class: "sched-empty" }, [
        el(doc, "strong", { text: "当前没有活动会话" }),
        el(doc, "p", { text: "打开任意会话后再从会话信息进入，即可查看并创建绑定该会话的定时任务。" }),
      ]));
    } else {
      bodyChildren.push(el(doc, "div", {
        class: "sched-banner",
        text: `当前会话：${activeSession?.title || activeId}${activeSession?.cwd ? `（${activeSession.cwd}）` : ""}`,
      }));
      if (state.loading) {
        bodyChildren.push(el(doc, "div", { class: "sched-banner", text: "加载中…" }));
      } else if (boundTasks.length === 0) {
        bodyChildren.push(el(doc, "div", { class: "sched-empty" }, [
          el(doc, "strong", { text: "本会话还没有绑定定时任务" }),
          el(doc, "p", { text: "创建后，任务会按调度自动向本会话投递提示词；若会话正忙，最多等待 10 分钟。" }),
          el(doc, "button", {
            type: "button",
            class: "sched-btn primary",
            text: "为本会话创建定时任务",
            onClick: () => openTaskDialog({
              mode: "bound_session",
              sessionId: activeId,
              cwd: activeSession?.cwd || "",
            }),
          }),
        ]));
      } else {
        bodyChildren.push(...renderTaskList(cards, boundTasks, task => card(doc, task, { compact: true })));
      }
    }

    const banners = [];
    if (state.error) {
      banners.push(el(doc, "div", { class: "sched-banner error", role: "alert", "data-ekd-right-error": "true", text: state.error }));
    }
    heading.replaceChildren(head);
    bannersSlot.replaceChildren(...banners);
    syncChildren(body, bodyChildren);
  };

  listeners.add(draw);
  draw();
  void refreshSessions();
  void refreshAll();
  return () => {
    listeners.delete(draw);
    dispose();
  };
}


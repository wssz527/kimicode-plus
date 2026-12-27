import { el, formatDateTime } from './dom.js';
import { keepAliveStatusText, RUN_STATUS_LABELS, requiresWorkspaceProtection, permissionModeBadgeText } from '../model/schedule-rule.js';
import { checkWorkspace, requiresWorkspaceConfirmation } from '../services/workspace.js';

export function createTaskCard(doc, initialTask, options, { ctx, state, actionFor, notify, refreshAll, openTaskDialog, isDisposed, service }) {
  let task = initialTask;
  const action = actionFor(task.id);
  const title = el(doc, "span", { class: "sched-card-title" });
  const mode = el(doc, "span", { class: "sched-pill" });
  const yolo = el(doc, "span", { class: "sched-pill warn" });
  const status = el(doc, "span", { class: "sched-pill" });
  const meta = el(doc, "div", { class: "sched-meta" });
  let metaKey;

  const onError = error => {
    state.error = error instanceof Error ? error.message : String(error);
    notify();
  };
  const perform = (fn, config) => void action.perform(async () => {
    try { await fn(); } catch (error) { onError(error); }
  }, config);
  const toggle = el(doc, "button", { type: "button", class: "sched-switch", onClick: () => perform(async () => {
    await ctx.core.request("schedule.toggle", { id: task.id, enabled: !task.enabled });
    await refreshAll();
  }) });

  const taskRevision = value => JSON.stringify([value.id, value.mode, value.sessionId, value.cwd, value.permissionMode, Boolean(value.allowDirtyYolo), value.revision, value.updatedAt]);
  async function runNow() {
    const current = task;
    const revision = taskRevision(current);
    const stillCurrent = () => !isDisposed() && state.tasks.some(candidate => candidate.id === current.id && taskRevision(candidate) === revision);
    action.runWarning = null;
    if (requiresWorkspaceProtection(current.permissionMode) && !current.allowDirtyYolo) {
      const sessions = current.mode === "bound_session" ? await service.sessions() : [];
      const cwd = String(sessions.find(session => session.id === current.sessionId)?.cwd || current.cwd || "").trim();
      if (!stillCurrent()) return;
      const result = await checkWorkspace((...args) => ctx.core.request(...args), cwd);
      if (!stillCurrent()) return;
      if (requiresWorkspaceConfirmation(result)) {
        action.runWarning = { revision, cwd, result };
        return;
      }
    }
    if (isDisposed() || !state.kapConnected || state.runningTaskIds.includes(current.id)) return;
    await ctx.core.request("schedule.runNow", { id: current.id });
    if (!options.compact) state.activeTab = "runs";
    await refreshAll();
  }

  const runButton = el(doc, "button", { type: "button", class: "sched-btn", text: "立即运行一次",
    onClick: () => perform(() => runNow(), { run: true }),
  });
  const edit = el(doc, "button", { type: "button", class: "sched-btn", text: "编辑", onClick: () => openTaskDialog(task) });
  const remove = el(doc, "button", { type: "button", class: "sched-btn danger", text: "删除", onClick: () => {
    if (action.busy) return;
    action.confirmingDelete = true;
    action.runWarning = null;
    notify();
  } });
  const confirmDelete = el(doc, "button", { type: "button", class: "sched-btn danger", text: "确认删除", onClick: () => {
    if (action.confirmingDelete) perform(async () => {
      await ctx.core.request("schedule.delete", { id: task.id });
      action.confirmingDelete = false;
      await refreshAll();
    });
  } });
  const cancel = el(doc, "button", { type: "button", class: "sched-btn quiet", text: "取消", onClick: () => {
    action.confirmingDelete = false;
    action.runWarning = null;
    notify();
  } });
  const editRisk = el(doc, "button", { type: "button", class: "sched-btn danger", "data-ekd-edit-risk": "true", text: "去编辑确认风险", onClick: () => {
    action.runWarning = null;
    notify();
    openTaskDialog(task, { focusYoloRisk: true });
  } });
  const deleteHint = el(doc, "span", { class: "sched-delete-hint", "data-ekd-delete-hint": "true" });
  const runHint = el(doc, "span", { class: "sched-delete-hint", "data-ekd-run-hint": "true", role: "status" });
  const node = el(doc, "div", { class: "sched-card", "data-ekd-task-id": task.id }, [
    el(doc, "div", { class: "sched-card-top" }, [title, mode, yolo, status, toggle]), meta, deleteHint, runHint,
    el(doc, "div", { class: "sched-actions" }, [runButton, edit, remove, confirmDelete, editRisk, cancel]),
  ]);

  const row = (label, value) => el(doc, "div", {}, [el(doc, "strong", { text: label }), value]);
  function update(next) {
    task = next;
    const running = state.runningTaskIds.includes(task.id);
    const warning = action.runWarning?.revision === taskRevision(task) ? action.runWarning : null;
    if (!warning) action.runWarning = null;
    title.textContent = task.name;
    mode.textContent = task.mode === "bound_session" ? "绑定会话" : "新开会话";
    const showPermBadge = requiresWorkspaceProtection(task.permissionMode);
    yolo.hidden = !showPermBadge;
    yolo.textContent = showPermBadge ? permissionModeBadgeText(task.permissionMode, task.allowDirtyYolo) : "";
    status.className = `sched-pill${running ? " accent" : task.enabled ? " ok" : ""}`;
    status.textContent = running ? "运行中" : task.enabled ? "已启用" : "已暂停";
    toggle.textContent = task.enabled ? "启用中" : "已暂停";
    toggle.setAttribute("aria-pressed", String(Boolean(task.enabled)));
    toggle.disabled = action.busy;
    runButton.disabled = action.busy || running || !state.kapConnected;
    runButton.textContent = action.running ? "试运行中…" : "立即运行一次";
    runButton.title = state.kapConnected ? "" : "KAP 未连接时无法执行任务。";
    edit.disabled = action.busy;
    remove.hidden = action.confirmingDelete;
    remove.disabled = action.busy;
    confirmDelete.hidden = !action.confirmingDelete;
    confirmDelete.disabled = action.busy;
    editRisk.hidden = !warning;
    editRisk.disabled = action.busy;
    cancel.hidden = !action.confirmingDelete && !warning;
    cancel.disabled = action.busy;
    deleteHint.hidden = !action.confirmingDelete;
    deleteHint.textContent = `删除「${task.name}」后其运行记录也会一并移除，且无法恢复。`;
    const permLabel = permissionModeBadgeText(task.permissionMode, false);
    runHint.hidden = !warning;
    runHint.textContent = warning ? (warning.result.kind === "unknown"
      ? `未知工作区状态（${warning.result.error}），且当前「${permLabel}」任务未开启「允许脏工作区」。请核对目录或前往编辑任务确认风险并保存后再运行。`
      : `目录存在未提交改动，且当前「${permLabel}」任务未开启「允许脏工作区」，核心会拒绝直接运行。请先清理改动，或前往编辑任务勾选风险确认并保存后再运行。`) : "";

    const rows = [
      ["调度：", task.scheduleSummary || "—"],
      ["下次运行：", task.enabled ? (task.nextRunAt ? formatDateTime(task.nextRunAt) : "无后续计划") : "已暂停"],
    ];
    if (task.mode === "bound_session") {
      rows.push(["绑定会话：", task.sessionTitle || task.sessionId], ["缓存保活参考：", keepAliveStatusText(task)]);
    } else if (task.cwd) rows.push(["目录：", task.cwd]);
    const archive = task.mode === "new_session" ? (task.archiveOnRead ? " · 已读自动归档" : " · 已读不归档") : "";
    rows.push(["护栏与归档：", `超时 ${task.timeoutMinutes || 30} 分钟 · ${task.maxTurns > 0 ? `最多 ${task.maxTurns} 回合` : "回合不限"}${archive}`]);
    if (task.lastStatus) {
      rows.push(["上次结果：", `${RUN_STATUS_LABELS[task.lastStatus] || task.lastStatus}${task.lastRunAt ? `（${formatDateTime(task.lastRunAt)}）` : ""}${task.lastSummary ? ` · ${task.lastSummary}` : ""}`]);
    }
    const nextKey = JSON.stringify(rows);
    if (nextKey !== metaKey) {
      metaKey = nextKey;
      meta.replaceChildren(...rows.map(([label, value]) => row(label, value)));
    }
  }
  return { node, update };
}

import { errorText } from "../model/format.js";
import { boundedAdd } from "../state/alerts.js";

export function safeSubscribe(ctx, scope, handler) {
  if (!ctx?.events?.on) return { dispose() {} };
  try {
    const sub = ctx.events.on(scope, handler);
    if (sub && typeof sub.dispose === "function") return sub;
    if (typeof sub === "function") return { dispose: sub };
  } catch {
    // capability or event channel unavailable
  }
  return { dispose() {} };
}

export function getActiveSessionId(ctx) {
  try {
    const id = typeof ctx?.activeSessionId === "function"
      ? ctx.activeSessionId()
      : (typeof ctx?.sessions?.activeId === "function" ? ctx.sessions.activeId() : "");
    return typeof id === "string" ? id.trim() : "";
  } catch {
    return "";
  }
}

export function taskActionLabel(item) {
    if (item.reasonCode === "approval") return "去确认";
    if (["quota_exhausted", "rate_limited"].includes(item.reasonCode)) return "查看限制";
    if (item.level === "suspected_stall") return "打开对话排查";
    return "查看会话";
  }

export function createGuardActions({ ctx, state, isDisposed, notifyUI, appendAudit, setNotice, runScan, invalidateSettings, linkedCockpitAlerts }) {
  const snoozeDurationMs = 15 * 60 * 1000;
  async function openSession(sessionId) {
    if (!sessionId || isDisposed()) return;
    try {
      if (typeof ctx?.sessions?.open === "function") {
        await ctx.sessions.open(sessionId);
      } else {
        await ctx.core.request("sessions.open", { id: sessionId });
      }
    } catch (err) {
      setNotice("error", `打开会话失败：${errorText(err)}`);
    }
  }

  async function abortSessionTurn(alert) {
    if (!alert?.sessionId || isDisposed() || state.busyKeys.has(alert.id)) return;
    state.busyKeys.add(alert.id);
    notifyUI();
    try {
      await ctx.core.request("sessions.abort", { id: alert.sessionId });
      appendAudit(
        "已中止回合",
        `已向「${alert.sessionTitle}」发送中止请求（工具 ${alert.toolName} 连续失败 ${alert.failCount} 次）`,
        alert.sessionTitle,
      );
      boundedAdd(state.dismissedKeys, alert.dismissKey);
      setNotice("ok", `已中止会话「${alert.sessionTitle}」当前回合。`);
      void runScan("action");
    } catch (err) {
      const msg = errorText(err);
      appendAudit("操作失败", `中止会话「${alert.sessionTitle}」失败：${msg}`, alert.sessionTitle);
      setNotice("error", `中止回合失败：${msg}`);
    } finally {
      state.busyKeys.delete(alert.id);
      notifyUI();
    }
  }

  async function stopTaskAction(target) {
    const sessionId = target?.sessionId;
    const taskId = target?.taskId;
    const agentId = target?.agentId || "main";
    const busyKey = target?.id || `task:${sessionId}:${taskId}`;
    if (!sessionId || !taskId || isDisposed() || state.busyKeys.has(busyKey)) return;

    state.busyKeys.add(busyKey);
    notifyUI();
    try {
      await ctx.core.request("tasks.stop", { id: sessionId, taskId, agentId });
      if (target?.fingerprint) {
        boundedAdd(state.dismissedBannerFingerprints, target.fingerprint);
      }
      appendAudit(
        "已停止任务",
        `已停止任务 ${taskId}（${target.title || target.command || agentId}）`,
        target.sessionTitle || sessionId,
      );
      setNotice("ok", `已停止后台任务 ${taskId}。`);
      void runScan("action");
    } catch (err) {
      const msg = errorText(err);
      appendAudit("操作失败", `停止任务 ${taskId} 失败：${msg}`, target.sessionTitle || sessionId);
      setNotice("error", `停止任务失败：${msg}`);
    } finally {
      state.busyKeys.delete(busyKey);
      notifyUI();
    }
  }

  function dismissAlert(alert) {
    if (!alert?.dismissKey || isDisposed()) return;
    boundedAdd(state.dismissedKeys, alert.dismissKey);
    appendAudit(
      "本轮忽略",
      alert.kind === "TOOL_LOOP"
        ? `已忽略本轮工具 ${alert.toolName} 连续失败告警`
        : `已忽略「${alert.sessionTitle}」缓存失效率预警`,
      alert.sessionTitle,
    );
    notifyUI();
  }

  function snoozeTaskAlert(alert) {
    if (!alert?.snoozeKey || isDisposed()) return;
    state.snoozedTasks.set(alert.snoozeKey, Date.now() + snoozeDurationMs);
    appendAudit(
      "延后 15 分钟",
      `已延后任务 ${alert.taskId} 卡死告警 15 分钟`,
      alert.sessionTitle,
    );
    notifyUI();
  }

  function restoreMutedAlerts() {
    state.dismissedKeys.clear();
    state.snoozedTasks.clear();
    state.dismissedBannerFingerprints.clear();
    setNotice("ok", "已恢复显示所有已忽略或延后的告警。");
    notifyUI();
  }

  async function toggleBanner(checked) {
    try {
      await ctx.storage.set("showFloatingBanner", checked);
      if (isDisposed()) return;
      invalidateSettings();
      state.settings.showFloatingBanner = checked;
      notifyUI();
    } catch (err) {
      setNotice("error", `保存失败：${errorText(err)}`);
    }
  }

  async function toggleCockpitLink(checked) {
    try {
      await ctx.storage.set("linkCockpit", checked);
      if (isDisposed()) return;
      invalidateSettings();
      state.settings.linkCockpit = checked;
      if (!checked) linkedCockpitAlerts.clear();
      notifyUI();
    } catch (err) {
      setNotice("error", `保存失败：${errorText(err)}`);
    }
  }

  return { openSession, abortSessionTurn, stopTaskAction, dismissAlert, snoozeTaskAlert, restoreMutedAlerts, toggleBanner, toggleCockpitLink };
}

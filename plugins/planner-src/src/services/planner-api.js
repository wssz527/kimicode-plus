import { planOptions } from '../model/plan.js';

export function normalizeModelItems(result) {
  return (Array.isArray(result) ? result : [])
    .map(item => ({
      id: String(item?.id || ""),
      name: String(item?.name || item?.id || ""),
    }))
    .filter(item => item.id);
}

/**
 * Local planner models come from the official catalog (`models.list`), the same
 * source the subagent pool and handoff read. `planner.models` is kept as a
 * fallback for a core that predates that change; on this core both answer the
 * same provider-qualified keys.
 */
export async function loadPlannerModels({ planner, models } = {}) {
  if (models && typeof models.list === "function") {
    return normalizeModelItems(await models.list());
  }
  if (planner && typeof planner.models === "function") {
    return normalizeModelItems(await planner.models());
  }
  return [];
}

export function pickHandoffModel(localModel, handoffModels = []) {
  const target = String(localModel || "").trim();
  if (!target) return "";
  return Array.isArray(handoffModels) && handoffModels.some(model => model?.id === target) ? target : "";
}

/**
 * A planner thread belongs to whoever created it. `pluginOwner` is set by the
 * core when a plugin creates the thread; an empty owner means the built-in UI
 * created it, which is not this plugin's to change.
 */

export function openTarget(commands, sessionId) {
  const list = Array.isArray(commands) ? commands : [];
  const match = list.find(item => item?.name === "multiSession.open");
  if (match && sessionId) return { mode: "same-screen", action: "multiSession.open", args: { sessionId } };
  return { mode: "same-window", action: "sessions.open", args: { sessionId } };
}

/**
 * What the preview's "open session" button shows. A host without `sessions`
 * disables it and says why; it never claims the session was opened.
 */
export function openButtonState(target, apis) {
  const sameScreen = target?.mode === "same-screen";
  const usable = sameScreen ? Boolean(apis?.commands) : Boolean(apis?.sessions);
  return {
    mode: target?.mode || "same-window",
    label: sameScreen ? "在同屏打开" : "打开会话",
    disabled: !usable,
    title: sameScreen
      ? "经 multiSession.open 在同屏会话中打开"
      : usable
        ? "在 Code 里打开这个会话"
        : "当前宿主没有开放打开会话的接口（sessions:read）",
  };
}

export async function openSessionTarget(apis, target) {
  if (!target?.args?.sessionId) throw new Error("没有可打开的会话");
  if (target.mode === "same-screen") {
    if (!apis?.commands) throw new Error("当前宿主没有开放命令接口");
    await apis.commands.invoke(target.action, target.args);
    return { via: "command" };
  }
  if (!apis?.sessions) throw new Error("当前宿主没有开放打开会话的接口（sessions:read）");
  await apis.sessions.open(target.args.sessionId);
  return { via: "sessions" };
}

/**
 * Renames a planner thread through the core, then reads the list back so the
 * history shows what was really stored. A caller without a rename-capable
 * planner refuses before touching anything.
 */
export async function renamePlannerThread(apis, threadId, title) {
  const value = String(title ?? "").trim();
  // The core measures the limit in bytes, so a 100-character Chinese title is
  // already 300 bytes; refuse here with the same rule instead of a round trip.
  const bytes = new TextEncoder().encode(value).length;
  if (bytes < 1) throw new Error("标题不能为空");
  if (bytes > 200) throw new Error("标题最多 200 字节（中文约 66 个字）");
  if (!apis?.planner?.rename) throw new Error("当前宿主没有开放重命名接口（planner:run）");
  const thread = await apis.planner.rename(threadId, value);
  const threads = typeof apis.planner.threads === "function" ? await apis.planner.threads() : [];
  return { thread, threads: Array.isArray(threads) ? threads : [] };
}

/**
 * What the plugin actually sends for a local turn. Exported so tests can
 * assert the create/configure payload without a browser. */
export async function sendPlanMessage(api, input) {
  const options = planOptions(input.preset, input.custom);
  let thread = input.thread || null;
  if (!thread) {
    thread = await api.create({ model: input.model, options });
  } else {
    thread = await api.configure(thread.id, { model: input.model, options });
  }
  return api.send(thread.id, input.text);
}

export async function approvePlan(api, threadId, approvalId, allow) {
  return api.approve(threadId, approvalId, Boolean(allow));
}

export async function stopPlan(api, threadId) {
  return api.stop(threadId);
}

export function errorText(error) {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return "操作没有完成，请稍后重试。";
}

export const GUARD_INTRO = "后台帮你在聊天里盯防：反复报错打转、确认卡住不动、或缓存突然掉太多时再提醒你。";

export function guardEmptyTitle(state) {
  if (state.scanError) return "部分会话暂未读到";
  if (state.scanning) return "正在体检当前任务";
  if (!state.lastScanAt) return "等待首次体检";
  if (!state.runningTasks.some(task => task.active) && !state.inspectedSessions.some(session => session.busy)) return "暂无运行任务";
  return "体检正常";
}

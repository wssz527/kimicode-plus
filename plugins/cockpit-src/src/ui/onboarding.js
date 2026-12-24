export const COCKPIT_INTRO = "所有正在跑和等你确认的对话一处看，正常长任务不误报，真正卡住或报错优先提醒。";

export function cockpitEmptyTitle(state) {
  if (state.error || state.disconnected) return "刷新暂不可用";
  if (state.hasBlockedSessions) return "仍有对话等待处理或恢复";
  return state.scannedCount ? "当前对话都空闲" : "暂无对话";
}

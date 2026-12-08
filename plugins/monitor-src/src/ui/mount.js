import { localized, monitorStatusAppearance, monitorStatusText } from "../model/status.js";

const clock = (at) => {
  const date = new Date(at || "");
  return Number.isNaN(+date) ? "" : new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(date);
};

export function createOverview(refresh) {
  let state = {};
  let elements;
  const text = (zh, en) => localized(zh, en);

  function paint() {
    if (!elements) return;
    const { scope, status, indicator, feedback, button } = elements;
    const session = state.sessionId && state.sessionId !== "panel" ? state.sessionId : "";
    const account = state.accountId || "";
    const prefix = `${text("会话", "Session")} ${session ? session.slice(0, 12) : text("未选中", "none")}`;
    scope.textContent = `${prefix} · ${account ? `${text("账号", "Account")} ${account.slice(0, 12)}` : text("当前 Kimi Code 账号", "Current Kimi Code account")}`;
    scope.title = [session, account].filter(Boolean).join(" · ");
    const quota = state.status || "unknown";
    status.textContent = quota === "available" ? text("额度可用", "Quota available") : monitorStatusText(quota);
    status.title = state.observedAt ? `${text("额度观测", "Quota observed")} ${new Date(state.observedAt).toLocaleString()}` : "";
    indicator.className = `ksb-status-dot ksb-dot-${quota === "available" ? "sub" : monitorStatusAppearance(quota)}`;
    const hints = [];
    if (state.usage === "empty") hints.push(text("本会话暂无用量", "No usage for this session"));
    if (state.usage === "error") hints.push(text("会话用量读取失败", "Session usage unavailable"));
    if (state.localError) hints.push(text("统计读取不完整", "Some usage data could not be read"));
    if (state.showBalance) {
      if (state.balanceError) {
        const failure = clock(state.balanceFailedAt);
        const last = clock(state.balanceUpdatedAt);
        hints.push(`${text("余额查询失败", "Balance query failed")}${failure ? ` ${failure}` : ""}${last ? ` · ${text("保留", "Showing")} ${last} ${text("的旧数据", "data")}` : ""}`);
      } else if (state.balanceState === "unconfigured") {
        hints.push(text("未配置外部供应商", "No external providers configured"));
      }
    }
    const updated = clock(state.localUpdatedAt);
    if (updated) hints.push(`${text("更新于", "Updated")} ${updated}`);
    const loading = Boolean(state.localLoading || state.balanceLoading);
    if (loading) hints.push(text("刷新中…", "Refreshing…"));
    feedback.textContent = hints.join(" · ");
    feedback.hidden = hints.length === 0;
    feedback.title = state.showBalance ? state.balanceError || "" : "";
    button.textContent = state.localError || (state.showBalance && state.balanceError) ? text("重试", "Retry") : text("刷新", "Refresh");
    button.disabled = loading;
  }

  return {
    update(data) {
      if (data.type === "account") state = { accountId: data.accountId, showBalance: state.showBalance };
      else for (const [key, value] of Object.entries(data)) if (value !== undefined) state[key] = value;
      paint();
    },
    mount(container) {
      const root = document.createElement("div");
      root.className = "ekdp-monitor-overview";
      const line = document.createElement("div");
      line.className = "ekdp-monitor-overview-line";
      const indicator = document.createElement("span");
      indicator.setAttribute("aria-hidden", "true");
      const status = document.createElement("span");
      status.setAttribute("role", "status");
      const scope = document.createElement("div");
      scope.className = "ekdp-monitor-overview-scope";
      const feedback = document.createElement("div");
      feedback.className = "ekdp-monitor-overview-feedback";
      const button = document.createElement("button");
      button.type = "button";
      button.addEventListener("click", refresh);
      line.append(indicator, status, button);
      root.append(line, scope, feedback);
      container.append(root);
      elements = { indicator, scope, status, feedback, button };
      paint();
      return () => {
        elements = undefined;
        button.removeEventListener("click", refresh);
        root.remove();
      };
    }
  };
}

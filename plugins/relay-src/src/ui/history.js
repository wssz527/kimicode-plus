import { RUN_STATUS_META } from "../model/templates.js";
import { formatDuration } from "../model/text.js";
import { el, formatDateTime } from "./dom.js";

export function createHistoryView({ state, notify, loadRunDetail, selectTemplate, persistDraft, deleteHistoryRun, setTab }) {
  let renderedList;
  const rows = new Map();
  function renderHistoryView(doc) {
    if (!state.historyIndex.length) {
      return [
        el(doc, "div", { class: "rl-empty" }, [
          el(doc, "strong", { text: "还没有跑过的接力记录" }),
          el(doc, "p", { text: "最近 20 次任务接力会自动保存下来，重启之后也能随时回来查看每一步结果和对应对话。" }),
        ]),
      ];
    }

    if (!renderedList || renderedList.ownerDocument !== doc) {
      renderedList = el(doc, "div", { class: "rl-history-list" });
      rows.clear();
    }
    const ids = new Set(state.historyIndex.map(item => item.id));
    for (const [id, row] of rows) {
      if (ids.has(id)) continue;
      row.node.remove();
      rows.delete(id);
    }
    const next = state.historyIndex.map(item => {
        const meta = RUN_STATUS_META[item.status] || RUN_STATUS_META.stopped;
        const isLive = Boolean(state.currentRun?.id === item.id && state.activeController);
        const signature = JSON.stringify([item, isLive]);
        if (rows.get(item.id)?.signature === signature) return rows.get(item.id).node;
        rows.get(item.id)?.node.remove();
        const node = el(doc, "div", { class: "rl-history-card" }, [
          el(doc, "div", { class: "rl-history-top" }, [
            el(doc, "div", { class: "rl-step-left" }, [
              el(doc, "strong", { text: item.templateName }),
              el(doc, "span", { class: `rl-pill ${meta.tone}`, text: meta.label }),
              el(doc, "span", { class: "rl-pill", text: `${item.completedCount}/${item.stageCount} 阶段` }),
              item.durationMs > 0 ? el(doc, "span", { class: "rl-pill", text: formatDuration(item.durationMs) }) : null,
            ]),
            el(doc, "span", { class: "rl-subtitle", text: formatDateTime(item.startedAt) }),
          ]),
          el(doc, "div", { style: "font-size:12.5px", text: item.goal }),
          item.cwd ? el(doc, "div", { class: "rl-subtitle", text: `目录：${item.cwd}` }) : null,
          el(doc, "div", { class: "rl-head-actions" }, [
            el(doc, "button", {
              type: "button",
              class: "rl-btn mini primary",
              text: "查看详情",
              "data-rl-focus": `history-open-${item.id}`,
              onClick: async () => {
                if (!await loadRunDetail(item.id) || state.disposed) return;
                state.viewingRunId = item.id;
                setTab("runner");
              },
            }),
            el(doc, "button", {
              type: "button",
              class: "rl-btn mini",
              text: "再用这个目标跑一次",
              onClick: () => {
                if (state.templates.some(t => t.id === item.templateId)) {
                  selectTemplate(item.templateId);
                }
                state.draftGoal = item.goal;
                if (item.cwd) state.draftCwd = item.cwd;
                persistDraft();
                setTab("builder");
              },
            }),
            el(doc, "button", {
              type: "button",
              class: "rl-btn mini danger",
              disabled: isLive,
              text: "删除",
              onClick: () => void deleteHistoryRun(item.id),
            }),
          ]),
        ]);
        rows.set(item.id, { signature, node });
        return node;
    });
    next.forEach((node, index) => {
      const current = renderedList.children[index];
      if (current === node) return;
      if (current) renderedList.insertBefore(node, current);
      else renderedList.append(node);
    });
    return [renderedList];
  }

  return { renderHistoryView };
}

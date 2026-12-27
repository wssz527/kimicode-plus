import { createIcon, el } from "./dom.js";
import { hasPathIdentityNotice, isCoverageLimited, PATH_IDENTITY_LIMIT } from "../model/coverage.js";
import { sessionDisplayTitle } from "../services/sessions.js";

export function createRadar({ doc, state, renderSessionPill, copyTextWithFallback }) {
  function renderRadarList({ tone, icon, title, count, description, cards }) {
    return el(doc, "div", { className: `wt-radar-box wt-radar-box--${tone}` }, [
      el(doc, "div", { className: "wt-radar-box-head" }, [
        el(doc, "span", { className: "wt-radar-box-title" }, [createIcon(doc, icon, 15), el(doc, "span", { text: title })]),
        el(doc, "span", { className: `wt-status-pill wt-status-pill--${tone} wt-num`, text: count }),
      ]),
      el(doc, "p", { className: "wt-radar-box-desc", text: description }),
      el(doc, "div", { className: "wt-radar-list" }, cards),
    ]);
  }

  function renderRadarSection() {
    const section = el(doc, "section", { className: "wt-radar-section", "aria-label": "跨会话冲突预警雷达" });
    const hasFileConflicts = state.fileConflicts.length > 0;
    const hasShared = state.sharedWorktrees.length > 0;
    const coverageLimited = isCoverageLimited(state);
    const tooFewSessions = state.stats.gitSessionCount < 2;
    if (hasPathIdentityNotice(state)) section.append(el(doc, "p", {
      className: "wt-banner is-warning", text: PATH_IDENTITY_LIMIT,
    }));

    if (!hasFileConflicts && !hasShared) {
      section.append(el(doc, "div", { className: coverageLimited ? "wt-radar-box wt-radar-box--warning" : "wt-radar-safe" }, [
        el(doc, "div", { className: "wt-radar-safe-head" }, [
          coverageLimited
            ? el(doc, "span", { className: "wt-status-pill wt-status-pill--warning" }, [
              createIcon(doc, "alertTriangle", 13),
              el(doc, "span", { text: "受限" }),
            ])
            : el(doc, "span", { className: "wt-status-pill wt-status-pill--success" }, [
              createIcon(doc, "shieldCheck", 13),
              el(doc, "span", { text: tooFewSessions ? "等待比较" : "暂无冲突" }),
            ]),
          el(doc, "span", {
            className: "wt-radar-safe-text",
            text: coverageLimited
              ? "已检查范围内暂无冲突，部分结果未读全"
              : tooFewSessions ? "暂无第二个会话可比较" : "当前会话间暂无冲突",
          }),
        ]),
        coverageLimited || tooFewSessions ? el(doc, "p", {
          className: "wt-radar-box-desc",
          text: coverageLimited ? "下方可查看读取错误或截断的范围。" : "打开同一仓库里的另一个对话后，就能比较它们改过的文件。",
        }) : null,
      ]));
    } else {
      if (hasFileConflicts) {
        const cards = state.fileConflicts.map(fc => {
          const wtRows = fc.worktrees.map(wt => {
            const wtSessLabel = wt.sessions.length > 0
              ? wt.sessions.map(s => sessionDisplayTitle(s)).join("、")
              : "未关联会话";
            return el(doc, "div", { className: "wt-conflict-wt-row" }, [
              el(doc, "span", { className: "wt-badge wt-badge--danger", text: wt.branch }),
              el(doc, "span", { className: "wt-mono", text: wt.path, title: wt.path }),
              el(doc, "span", { text: `(${wtSessLabel})` }),
            ]);
          });

          const sessionPills = fc.sessions.map(s => renderSessionPill(s, s.branch && s.branch !== "HEAD" ? s.branch : ""));

          return el(doc, "div", { className: "wt-conflict-card" }, [
            el(doc, "div", { className: "wt-conflict-head" }, [
              el(doc, "span", { className: "wt-conflict-file", title: fc.file }, [
                createIcon(doc, "fileCode", 13),
                el(doc, "span", { text: fc.file }),
              ]),
              el(doc, "span", { className: "wt-badge", text: `仓库 · ${fc.repoName}` }),
            ]),
            el(doc, "div", { className: "wt-conflict-wts" }, wtRows),
            sessionPills.length > 0
              ? el(doc, "div", { className: "wt-sessions-row" }, sessionPills)
              : null,
          ]);
        });

        section.append(renderRadarList({
          tone: "danger", icon: "alertOctagon", title: "多个对话改了同一个文件", count: `${state.fileConflicts.length} 处冲突`,
          description: "以下文件在同一仓库的多个活跃工作树中均有未提交改动，合并时极易覆盖冲突；点击会话标签直接跳转排查。", cards,
        }));
      }

      if (hasShared) {
        const cards = state.sharedWorktrees.map(sw => {
          const isCopied = state.copiedPathKey === `shared:${sw.worktreeKey}`;
          return el(doc, "div", { className: "wt-conflict-card" }, [
            el(doc, "div", { className: "wt-conflict-head" }, [
              el(doc, "div", { className: "wt-shared-title" }, [
                el(doc, "span", { className: "wt-badge wt-badge--warning", text: sw.branch }),
                el(doc, "span", { className: "wt-badge", text: `仓库 · ${sw.repoName}` }),
                el(doc, "span", {
                  className: `wt-badge wt-num${sw.dirtyCount > 0 ? " wt-badge--warning" : ""}`,
                  text: `${sw.dirtyCount} 个未提交改动`,
                }),
              ]),
              el(doc, "span", {
                className: "wt-badge wt-badge--warning wt-num",
                text: `${sw.sessions.length} 个会话共用`,
              }),
            ]),
            el(doc, "div", { className: "wt-path-row" }, [
              el(doc, "span", { className: "wt-path-text", text: sw.worktree, title: sw.worktree }),
              el(doc, "button", {
                type: "button",
                className: `wt-copy-btn${isCopied ? " is-copied" : ""}`,
                title: "复制工作树路径",
                onClick: () => {
                  void copyTextWithFallback(sw.worktree, "已复制工作树路径", "工作树路径", `shared:${sw.worktreeKey}`);
                },
              }, [
                createIcon(doc, isCopied ? "check" : "copy", 12),
                el(doc, "span", { text: isCopied ? "已复制" : "复制" }),
              ]),
            ]),
            el(doc, "div", { className: "wt-sessions-row" }, sw.sessions.map(s => renderSessionPill(s))),
          ]);
        });

        section.append(renderRadarList({
          tone: "warning", icon: "alertTriangle", title: "多个对话共享同一目录", count: `${state.sharedWorktrees.length} 处共用`,
          description: "多个对话正在同一个目录里改代码，建议用独立分支目录隔离并行任务，避免互相覆盖改动。", cards,
        }));
      }
    }

    if ((hasFileConflicts || hasShared) && coverageLimited) section.append(el(doc, "p", {
      className: "wt-banner is-warning", text: "部分仓库或会话未读全，这些是已确认的结果。",
    }));
    const counters = [
      ["Git 仓库", state.stats.repoCount], ["分支目录", state.stats.worktreeCount],
      ["关联会话", state.stats.gitSessionCount], ["有改动的分支", state.stats.dirtyWorktreeCount, state.stats.dirtyWorktreeCount > 0],
    ];
    section.append(el(doc, "div", { className: "wt-kpi-grid" }, counters.map(([label, count, dirty]) =>
      el(doc, "div", { className: "wt-kpi-card" }, [
        el(doc, "span", { className: "wt-kpi-label", text: label }),
        el(doc, "span", { className: `wt-kpi-val${dirty ? " is-warning" : ""}`, text: count }),
      ]),
    )));

    return section;
  }
  return renderRadarSection;
}

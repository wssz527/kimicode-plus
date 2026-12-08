import { createIcon, el, patchChildren } from "./dom.js";
import { formatWorktreeBranch } from "../model/aggregate.js";
import { sessionDisplayTitle } from "../services/sessions.js";
import { foldedDirectoryCount } from "../model/coverage.js";
import { shortHead } from "../services/report.js";

export function createWorktreesView({ doc, state, renderSessionPill, copyTextWithFallback, renderBody, bodyEl, requestStatus, retryRepository }) {
  function matchesFilter(wt, repo) {
    if (state.filterMode === "alerts") {
      if (wt.conflictMap.size === 0 && !wt.isShared) return false;
    } else if (state.filterMode === "dirty") {
      if (!wt.statusKnown || wt.dirtyCount === 0) return false;
    } else if (state.filterMode === "sessions") {
      if (wt.sessions.length === 0) return false;
    }

    const q = state.searchQuery.trim().toLowerCase();
    if (!q) return true;

    if (repo.repoName.toLowerCase().includes(q)) return true;
    if (wt.path.toLowerCase().includes(q)) return true;
    if (formatWorktreeBranch(wt).toLowerCase().includes(q)) return true;
    if (wt.head && wt.head.toLowerCase().includes(q)) return true;
    if (wt.sessions.some(s => sessionDisplayTitle(s).toLowerCase().includes(q) || s.id.toLowerCase().includes(q))) {
      return true;
    }
    if (wt.modifiedFiles.some(f => f.toLowerCase().includes(q))) return true;
    return false;
  }

  function renderWorktreeCard(wt, repo) {
    const hasConflicts = wt.conflictMap.size > 0;
    const isCopied = state.copiedPathKey === wt.pathKey;
    const isExpanded = state.expandedWorktrees.has(wt.pathKey);

    const cardClasses = ["wt-card"];
    if (hasConflicts) cardClasses.push("is-conflict");
    if (wt.isShared) cardClasses.push("is-shared");
    if (wt.missing) cardClasses.push("is-missing");

    const statusBadges = [];
    if (wt.isMain) {
      statusBadges.push(el(doc, "span", { className: "wt-badge", text: "主目录" }));
    }
    if (wt.detached) {
      statusBadges.push(el(doc, "span", { className: "wt-badge wt-badge--warning", text: "detached HEAD" }));
    }
    if (wt.bare) {
      statusBadges.push(el(doc, "span", { className: "wt-badge", text: "bare" }));
    }
    if (wt.locked) {
      statusBadges.push(el(doc, "span", { className: "wt-badge wt-badge--warning", text: "locked" }));
    }
    if (wt.prunable) {
      statusBadges.push(el(doc, "span", { className: "wt-badge wt-badge--warning", text: "prunable" }));
    }
    if (wt.missing) {
      statusBadges.push(el(doc, "span", { className: "wt-badge wt-badge--danger", text: "missing" }));
    }
    if (hasConflicts) {
      statusBadges.push(el(doc, "span", {
        className: "wt-badge wt-badge--danger wt-num",
        text: `${wt.conflictMap.size} 文件冲突`,
      }));
    }
    if (wt.isShared) {
      statusBadges.push(el(doc, "span", {
        className: "wt-badge wt-badge--warning wt-num",
        text: `${wt.sessions.length} 会话共用`,
      }));
    }

    const headChip = wt.head
      ? el(doc, "span", {
        className: "wt-head-chip",
        text: shortHead(wt.head),
        title: `HEAD: ${wt.head}`,
      })
      : null;

    const statsRow = el(doc, "div", { className: "wt-stats-row" }, [
      el(doc, "span", { className: `wt-stat-pill${wt.dirtyCount > 0 ? " is-dirty" : ""}` }, [
        el(doc, "span", { text: "未提交改动" }),
        el(doc, "strong", { text: wt.statusKnown ? String(wt.dirtyCount) : "待查" }),
      ]),
      el(doc, "span", { className: `wt-stat-pill${wt.stagedCount > 0 ? " is-staged" : ""}` }, [
        el(doc, "span", { text: "已暂存" }),
        el(doc, "strong", { text: wt.stagedCount == null ? "—" : String(wt.stagedCount) }),
      ]),
      el(doc, "span", { className: `wt-stat-pill${wt.unstagedCount > 0 ? " is-unstaged" : ""}` }, [
        el(doc, "span", { text: "未暂存" }),
        el(doc, "strong", { text: wt.unstagedCount == null ? "—" : String(wt.unstagedCount) }),
      ]),
      el(doc, "span", { className: `wt-stat-pill${wt.untrackedCount > 0 ? " is-untracked" : ""}` }, [
        el(doc, "span", { text: "未跟踪" }),
        el(doc, "strong", { text: wt.untrackedCount == null ? "—" : String(wt.untrackedCount) }),
      ]),
    ]);

    const sessionsBlock = wt.sessions.length > 0
      ? el(doc, "div", { className: "wt-card-sessions" }, [
        el(doc, "span", { className: "wt-sub-label", text: `挂载的活跃会话 (${wt.sessions.length})` }),
        el(doc, "div", { className: "wt-sessions-row" }, wt.sessions.map(s => renderSessionPill(s))),
      ])
      : null;

    let filesBlock = null;
    if (!wt.bare && !wt.missing) {
      const sortedFiles = [...wt.modifiedFiles].sort((a, b) => {
        const aHit = wt.conflictMap.has(a) ? 1 : 0;
        const bHit = wt.conflictMap.has(b) ? 1 : 0;
        if (aHit !== bHit) return bHit - aHit;
        return a.localeCompare(b);
      });

      const fileListEl = isExpanded
        ? el(doc, "div", { className: "wt-file-list" }, [
          wt.statusError ? el(doc, "p", { className: "wt-truncated-note", text: `读取改动失败：${wt.statusError}` }) : null,
          wt.truncated
            ? el(doc, "div", { className: "wt-truncated-note" }, [
              createIcon(doc, "alertTriangle", 13),
              el(doc, "span", {
                className: "wt-num",
                text: `宿主截断了改动列表，本次返回 ${wt.modifiedFiles.length} 项。`,
              }),
            ])
            : null,
          foldedDirectoryCount(sortedFiles) > 0 ? el(doc, "p", {
            className: "wt-sub-label", text: `${foldedDirectoryCount(sortedFiles)} 个未跟踪目录以目录为一项，未逐文件列出。`,
          }) : null,
          !sortedFiles.length && !wt.truncated && !wt.statusError ? el(doc, "p", {
            className: "wt-sub-label", text: wt.statusKnown ? "暂无未提交改动" : "等待宿主返回改动状态…",
          }) : null,
          ...sortedFiles.map(file => {
            const conflictInfo = wt.conflictMap.get(file);
            const peerHints = [];
            if (conflictInfo) {
              for (const peerWt of conflictInfo.worktrees) {
                if (peerWt.pathKey === wt.pathKey) continue;
                const peerSess = peerWt.sessions.map(s => sessionDisplayTitle(s)).join("、");
                peerHints.push(peerSess ? `${peerWt.branch}（${peerSess}）` : peerWt.branch);
              }
            }
            return el(doc, "div", { className: `wt-file-row${conflictInfo ? " is-conflict" : ""}`, "data-render-key": file }, [
              el(doc, "div", { className: "wt-file-main" }, [
                el(doc, "span", { text: file.endsWith("/") ? `${file}（折叠目录）` : file }),
                peerHints.length > 0
                  ? el(doc, "span", {
                    className: "wt-file-peer",
                    text: `同时被改动于：${peerHints.join("、")}`,
                  })
                  : null,
              ]),
              conflictInfo
                ? el(doc, "span", { className: "wt-badge wt-badge--danger", text: "跨会话冲突" })
                : null,
            ]);
          }),
        ])
        : null;

      filesBlock = el(doc, "div", { className: "wt-files-box" }, [
        el(doc, "button", {
          type: "button",
          className: "wt-expand-btn",
          "aria-expanded": isExpanded ? "true" : "false",
          onClick: () => {
            if (state.expandedWorktrees.has(wt.pathKey)) {
              state.expandedWorktrees.delete(wt.pathKey);
            } else {
              state.expandedWorktrees.add(wt.pathKey);
              requestStatus(repo);
            }
            renderReposSection();
          },
        }, [
          el(doc, "span", { className: "wt-expand-left wt-num" }, [
            createIcon(doc, isExpanded ? "chevronDown" : "chevronRight", 13),
            el(doc, "span", {
              text: isExpanded ? "收起改动列表" : wt.statusKnown ? `展开改动列表 (${wt.modifiedFiles.length})` : "读取改动状态",
            }),
          ]),
          hasConflicts
            ? el(doc, "span", { className: "wt-badge wt-badge--danger wt-num", text: `含 ${wt.conflictMap.size} 冲突` })
            : (wt.truncated ? el(doc, "span", { className: "wt-badge wt-badge--warning", text: "列表截断" }) : null),
        ]),
        fileListEl,
      ]);
    }

    return el(doc, "article", { className: cardClasses.join(" "), "data-render-key": wt.pathKey }, [
      el(doc, "div", { className: "wt-card-top" }, [
        el(doc, "div", { className: "wt-branch-wrap" }, [
          el(doc, "span", { className: "wt-branch-name" }, [
            createIcon(doc, "gitBranch", 13),
            el(doc, "span", { text: formatWorktreeBranch(wt) }),
          ]),
          ...statusBadges,
        ]),
        headChip,
      ]),
      el(doc, "div", { className: "wt-path-row" }, [
        el(doc, "span", { className: "wt-path-text", text: wt.path, title: wt.path }),
        el(doc, "button", {
          type: "button",
          className: `wt-copy-btn${isCopied ? " is-copied" : ""}`,
          title: "复制工作树绝对路径",
          onClick: () => {
            void copyTextWithFallback(wt.path, "已复制工作树路径", "工作树路径", wt.pathKey);
          },
        }, [
          createIcon(doc, isCopied ? "check" : "copy", 12),
          el(doc, "span", { text: isCopied ? "已复制" : "复制" }),
        ]),
      ]),
      statsRow,
      sessionsBlock,
      filesBlock,
    ]);
  }

  function renderReposContainerInto(container) {
    const cards = [];

    const filteredRepos = [];
    for (const repo of state.repos) {
      const matchedWts = repo.worktrees.filter(wt => matchesFilter(wt, repo));
      if (matchedWts.length > 0) {
        filteredRepos.push({ repo, worktrees: matchedWts });
      }
    }

    if (filteredRepos.length === 0) {
      patchChildren(container, [el(doc, "div", { className: "wt-state-box" }, [
        el(doc, "span", { className: "wt-state-icon" }, [createIcon(doc, "search", 16)]),
        el(doc, "p", { className: "wt-state-title", text: "没有找到匹配的分支目录" }),
        el(doc, "p", { className: "wt-state-desc", text: "当前筛选条件或搜索词未命中任何工作树，可清空过滤条件查看全景列表。" }),
        el(doc, "button", {
          type: "button",
          className: "wt-btn wt-btn--sm",
          text: "重置筛选",
          onClick: () => {
            state.filterMode = "all";
            state.searchQuery = "";
            renderBody();
          },
        }),
      ])]);
      return;
    }

    for (const { repo, worktrees } of filteredRepos) {
      const isCollapsed = state.collapsedRepos.has(repo.repoKey);
      const sourceLabel = repo.source === "both"
        ? "活跃会话 + 手动关注"
        : (repo.source === "sessions" ? "活跃会话发现" : "手动关注");

      const repoEl = el(doc, "section", { className: "wt-repo-group", "data-render-key": repo.repoKey }, [
        el(doc, "div", { className: "wt-repo-header" }, [
          el(doc, "button", {
            type: "button",
            className: "wt-repo-toggle",
            "aria-expanded": isCollapsed ? "false" : "true",
            onClick: () => {
              if (state.collapsedRepos.has(repo.repoKey)) {
                state.collapsedRepos.delete(repo.repoKey);
                if (repo.worktrees.some(tree => state.expandedWorktrees.has(tree.pathKey))) requestStatus(repo);
              } else {
                state.collapsedRepos.add(repo.repoKey);
              }
              renderReposSection();
            },
          }, [
            createIcon(doc, isCollapsed ? "chevronRight" : "chevronDown", 14),
            createIcon(doc, "folder", 14),
            el(doc, "span", { className: "wt-repo-name", text: repo.repoName }),
          ]),
          el(doc, "div", { className: "wt-repo-meta" }, [
            el(doc, "span", { className: "wt-badge", text: sourceLabel }),
            el(doc, "span", { className: "wt-badge wt-num", text: `${worktrees.length} 树` }),
            repo.activeSessionCount > 0
              ? el(doc, "span", { className: "wt-badge wt-badge--accent wt-num", text: `${repo.activeSessionCount} 会话` })
              : null,
            repo.fileConflicts.length > 0
              ? el(doc, "span", { className: "wt-badge wt-badge--danger wt-num", text: `${repo.fileConflicts.length} 冲突` })
              : null,
            repo.sharedWorktrees.length > 0
              ? el(doc, "span", { className: "wt-badge wt-badge--warning wt-num", text: `${repo.sharedWorktrees.length} 共用` })
              : null,
          ]),
        ]),
        repo.errors.length ? el(doc, "div", { className: "wt-banner is-warning" }, [
          el(doc, "div", { className: "wt-banner-body" }, repo.errors.map(error => el(doc, "span", { text: error.message }))),
          el(doc, "button", { type: "button", className: "wt-btn wt-btn--sm", text: "重试该仓库",
            onClick: () => retryRepository(repo.queryKeys) }),
        ]) : null,
        !isCollapsed && repo.mainPath
          ? el(doc, "div", { className: "wt-repo-subpath" }, [
            el(doc, "span", {
              className: "wt-path-text",
              text: repo.repoCommonDir ? `仓库目录 ${repo.repoCommonDir}` : repo.mainPath,
              title: repo.repoCommonDir || repo.mainPath,
            }),
          ])
          : null,
        !isCollapsed
          ? el(doc, "div", { className: "wt-wt-grid" }, worktrees.map(wt => renderWorktreeCard(wt, repo)))
          : null,
      ]);

      cards.push(repoEl);
    }
    patchChildren(container, cards);
  }

  function renderReposSection() {
    const existing = bodyEl.querySelector(".wt-repos-list");
    if (existing) {
      renderReposContainerInto(existing);
    }
  }

  function renderFilterBar() {
    const alertCount = state.repos.reduce(
      (sum, r) => sum + r.worktrees.filter(w => w.conflictMap.size > 0 || w.isShared).length,
      0,
    );
    const dirtyCount = state.stats.dirtyWorktreeCount;
    const sessionWtCount = state.repos.reduce(
      (sum, r) => sum + r.worktrees.filter(w => w.sessions.length > 0).length,
      0,
    );

    const pills = [
      { id: "all", label: `全部 (${state.stats.worktreeCount})` },
      { id: "alerts", label: `冲突/共用 (${alertCount})` },
      { id: "dirty", label: `含改动 (${dirtyCount})` },
      { id: "sessions", label: `有会话 (${sessionWtCount})` },
    ];

    const searchInput = el(doc, "input", {
      type: "text",
      className: "wt-input wt-search-input",
      placeholder: "搜索分支、路径、会话或改动文件…",
      value: state.searchQuery,
      "aria-label": "搜索 Worktree",
      onInput: evt => {
        state.searchQuery = evt.target.value;
        const clearBtn = evt.target.closest(".wt-search-wrap")?.querySelector(".wt-search-clear");
        if (clearBtn) clearBtn.style.display = state.searchQuery ? "inline-flex" : "none";
        renderReposSection();
      },
    });

    const clearBtn = el(doc, "button", {
      type: "button",
      className: "wt-search-clear",
      title: "清空搜索",
      style: `display:${state.searchQuery ? "inline-flex" : "none"}`,
      "aria-label": "清空搜索",
      onClick: event => {
        const field = event.target.closest(".wt-search-wrap")?.querySelector("input");
        state.searchQuery = "";
        renderBody();
        field?.focus();
      },
    }, [createIcon(doc, "x", 12)]);

    const searchWrap = el(doc, "div", { className: "wt-search-wrap" }, [
      el(doc, "span", { className: "wt-search-icon" }, [createIcon(doc, "search", 13)]),
      searchInput,
      clearBtn,
    ]);

    return el(doc, "div", { className: "wt-filter-bar" }, [
      el(doc, "div", { className: "wt-filter-pills", role: "tablist", "aria-label": "工作树筛选" }, pills.map(p => el(doc, "button", {
        type: "button",
        role: "tab",
        "aria-selected": state.filterMode === p.id ? "true" : "false",
        className: `wt-filter-pill wt-num${state.filterMode === p.id ? " is-active" : ""}`,
        text: p.label,
        onClick: () => {
          state.filterMode = p.id;
          renderBody();
        },
      }))),
      searchWrap,
    ]);
  }
  return { renderReposContainerInto, renderReposSection, renderFilterBar };
}

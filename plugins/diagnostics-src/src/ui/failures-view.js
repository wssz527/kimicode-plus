import { createIcon, el, patchChildren } from "./dom.js";
import { CATEGORY_META, DEMOTED_ERROR_CODE, displayableErrorCode } from "../model/errors.js";
import { formatClock, prettyValue } from "../model/normalize.js";

export function createFailuresView({ appEl, doc, state, render, refreshDiagnostics, loadOlderHistory, probeSingleServer, effectiveServerStatus, renderSummary, sessionTitle }) {
  function renderFailuresView(container) {
    if (state.sessionError) {
      container.append(el(doc, "div", { className: "diag-banner is-danger" }, [
        el(doc, "span", { text: state.sessionError }),
        el(doc, "button", {
          type: "button",
          className: "diag-btn diag-btn--sm",
          text: "重试",
          onClick: () => { void refreshDiagnostics(); },
        }),
      ]));
    }

    const totalRawFailures = state.clusters.reduce((sum, c) => sum + 1 + c.retries.length, 0);
    const totalCollapsed = totalRawFailures - state.clusters.length;
    const mcpIssueCount = state.mcpServers.filter(s => effectiveServerStatus(s) === "error").length;

    if (state.clusters.length === 0 && !state.sessionError) {
      const allHealthy = mcpIssueCount === 0;
      const boxChildren = [
        el(doc, "span", { className: `diag-state-icon${allHealthy ? " is-success" : " is-warning"}` }, [
          createIcon(doc, allHealthy ? "check" : "alert", 18),
        ]),
        el(doc, "p", {
          className: "diag-state-title",
          text: allHealthy
            ? "当前会话未发现工具失败或异常 MCP 服务"
            : "当前会话未发现工具失败，但检测到异常 MCP 服务",
        }),
        el(doc, "p", {
          className: "diag-state-desc",
          text: allHealthy
            ? "已读取的会话记录里没有发现工具报错。"
            : `检测到 ${mcpIssueCount} 个 MCP 服务处于异常状态，建议前往「MCP 与工具」页签排查。`,
        }),
      ];

      if (state.mcpServers.some(server => server.enabled)) {
        const server = state.mcpServers.find(server => server.enabled && effectiveServerStatus(server) === "error") || state.mcpServers.find(server => server.enabled);
        boxChildren.push(el(doc, "button", { type: "button", className: "diag-btn diag-btn--sm", text: `测试 ${server.name} 连接`, onClick: () => {
          state.activeTab = "mcp";
          state.mcpFilter = "all";
          render();
          void probeSingleServer(server.name);
        } }));
      }
      if (!allHealthy) {
        boxChildren.push(el(doc, "button", {
          type: "button",
          className: "diag-btn diag-btn--sm diag-btn--primary",
          text: "查看异常 MCP 服务",
          onClick: () => {
            state.activeTab = "mcp";
            state.mcpFilter = "error";
            render();
          },
        }));
      }

      if (state.historyHasMore) {
        boxChildren.push(el(doc, "button", {
          type: "button",
          className: "diag-btn diag-btn--sm",
          disabled: state.loadingMoreHistory,
          text: state.loadingMoreHistory ? "正在加载更早记录…" : "往前多查一些对话记录",
          onClick: () => { void loadOlderHistory(); },
        }));
      }

      container.append(el(doc, "div", { className: "diag-state-box" }, boxChildren));
      return;
    }

    container.append(renderSummary([
      ["出错点", state.clusters.length, "danger"],
      ["原始失败", totalRawFailures],
      ["已合并重复重试", `+${totalCollapsed}`, totalCollapsed > 0 ? "warning" : ""],
    ]));

    // Category filter pills (only categories present in current clusters)
    const catCounts = new Map();
    for (const c of state.clusters) {
      const id = c.classification.id;
      catCounts.set(id, (catCounts.get(id) || 0) + 1);
    }

    const chips = [
      el(doc, "button", {
        type: "button",
        className: `diag-chip diag-num${state.failureCategoryFilter === "all" ? " is-active" : ""}`,
        text: `全部 (${state.clusters.length})`,
        onClick: () => {
          state.failureCategoryFilter = "all";
          render();
        },
      }),
    ];
    for (const [catId, count] of catCounts.entries()) {
      const meta = CATEGORY_META[catId] || CATEGORY_META.params;
      chips.push(el(doc, "button", {
        type: "button",
        className: `diag-chip diag-num${state.failureCategoryFilter === catId ? " is-active" : ""}`,
        text: `${meta.label} (${count})`,
        onClick: () => {
          state.failureCategoryFilter = catId;
          render();
        },
      }));
    }
    container.append(el(doc, "div", { className: "diag-chips" }, chips));

    const searchWrap = el(doc, "div", { className: "diag-search-wrap", style: "margin-top:0;" }, [
      el(doc, "span", { className: "diag-search-icon" }, [createIcon(doc, "search", 13)]),
      el(doc, "input", {
        type: "search",
        className: "diag-input",
        placeholder: "按工具名、错误码或报错关键字筛选…",
        "aria-label": "筛选失败根因",
        value: state.failureSearch,
        onInput: evt => {
          state.failureSearch = evt.target.value;
          renderFailureClustersOnly();
        },
      }),
    ]);
    container.append(searchWrap);

    const listHost = el(doc, "div", { className: "diag-card-list", "data-diag-cluster-list": "1" });
    populateFailureClusters(listHost);
    container.append(listHost);

    if (state.historyHasMore) {
      container.append(el(doc, "div", { style: "display:flex;justify-content:center;padding:4px 0 8px;" }, [
        el(doc, "button", {
          type: "button",
          className: "diag-btn diag-btn--sm",
          disabled: state.loadingMoreHistory,
          text: state.loadingMoreHistory ? "正在加载更早记录…" : "往前多查一些对话记录",
          onClick: () => { void loadOlderHistory(); },
        }),
      ]));
    }
  }

  function populateFailureClusters(listHost) {
    const cards = [];
    const query = state.failureSearch.trim().toLowerCase();
    const filtered = state.clusters.filter(cluster => {
      if (state.failureCategoryFilter !== "all" && cluster.classification.id !== state.failureCategoryFilter) {
        return false;
      }
      if (!query) return true;
      const rc = cluster.rootCause;
      return (
        rc.toolName.toLowerCase().includes(query)
        || rc.errorCode.toLowerCase().includes(query)
        || rc.firstLine.toLowerCase().includes(query)
        || cluster.classification.label.toLowerCase().includes(query)
      );
    });

    if (filtered.length === 0) {
      patchChildren(listHost, [el(doc, "div", { className: "diag-state-box", style: "padding:18px 12px;" }, [
        el(doc, "p", { className: "diag-state-desc", text: "没有符合当前筛选条件的报错记录。" }),
      ])]);
      return;
    }

    // Show newest root-cause clusters first while preserving 1st real failure as head inside each cluster.
    const ordered = [...filtered].reverse();

    for (const cluster of ordered) {
      const rc = cluster.rootCause;
      const cat = cluster.classification;
      const catBadgeTone = cat.tone === "danger" ? "diag-badge--danger" : "diag-badge--warning";
      const retriesExpanded = state.expandedRetries.has(cluster.id);
      const rootExpanded = state.expandedRootDetails.has(cluster.id);

      const codePills = [];
      if (rc.errorCode) {
        codePills.push(el(doc, "span", {
          className: "diag-badge diag-badge--neutral diag-mono",
          text: displayableErrorCode(rc.errorCode) || DEMOTED_ERROR_CODE,
        }));
      }
      if (rc.exitCode !== null && rc.exitCode !== undefined) {
        codePills.push(el(doc, "span", {
          className: "diag-badge diag-badge--danger diag-mono",
          text: `exit ${rc.exitCode}`,
        }));
      }

      const matchedServer = rc.mcpServer && state.mcpServers.some(s => s.name === rc.mcpServer)
        ? rc.mcpServer
        : "";

      const cardChildren = [
        el(doc, "div", { className: "diag-card-head" }, [
          el(doc, "div", { className: "diag-card-title-wrap" }, [
            el(doc, "div", { className: "diag-card-title-line" }, [
              el(doc, "span", { className: "diag-badge diag-badge--accent", text: "最早出错" }),
              el(doc, "span", { className: `diag-badge ${catBadgeTone}`, text: cat.label }),
              cluster.parallel ? el(doc, "span", { className: "diag-badge diag-badge--neutral", text: "并行" }) : null,
              ...codePills,
            ]),
            el(doc, "div", { className: "diag-card-title-line" }, [
              el(doc, "span", { className: "diag-server-name", text: rc.toolName }),
              el(doc, "span", {
                className: "diag-meta-row",
                text: `${sessionTitle()} · ${rc.roundLabel}${rc.at ? ` · ${formatClock(rc.at)}` : ""}`,
              }),
            ]),
          ]),
        ]),
        el(doc, "pre", {
          className: "diag-code-block is-danger",
          text: rootExpanded ? prettyValue(rc.detail, 4000) : rc.firstLine,
        }),
      ];

      const hasExtraRootDetail = (rc.detail && rc.detail.length > rc.firstLine.length + 8)
        || (rc.input !== null && rc.input !== undefined && rc.input !== "");

      if (rootExpanded && rc.input !== null && rc.input !== undefined && rc.input !== "") {
        cardChildren.push(el(doc, "div", { style: "display:flex;flex-direction:column;gap:3px;" }, [
          el(doc, "span", { style: "font-size:11px;color:var(--ekdp-text-muted);", text: "首次调用参数" }),
          el(doc, "pre", { className: "diag-code-block", text: prettyValue(rc.input, 1600) }),
        ]));
      }

      if (hasExtraRootDetail) {
        cardChildren.push(el(doc, "div", null, [
          el(doc, "button", {
            type: "button",
            className: "diag-link-btn",
            text: rootExpanded ? "收起完整输出与入参" : "查看完整输出与入参",
            onClick: () => {
              if (rootExpanded) state.expandedRootDetails.delete(cluster.id);
              else state.expandedRootDetails.add(cluster.id);
              render();
            },
          }),
        ]));
      }

      const adviceChildren = [
        el(doc, "div", { className: "diag-advice-text" }, [
          el(doc, "span", { className: "diag-advice-label", text: "排查建议：" }),
          el(doc, "span", { text: cat.advice }),
        ]),
      ];
      if (matchedServer) {
        adviceChildren.push(el(doc, "button", {
          type: "button",
          className: "diag-btn diag-btn--sm",
          text: `测试 ${matchedServer} 连接`,
          onClick: () => {
            state.activeTab = "mcp";
            state.mcpFilter = "all";
            render();
            void probeSingleServer(matchedServer);
          },
        }));
      }
      cardChildren.push(el(doc, "div", { className: "diag-advice" }, adviceChildren));

      if (cluster.retries.length > 0) {
        const retrySummary = cluster.identicalRetryCount > 0
          ? `+${cluster.retries.length} 次后续重试（含 ${cluster.identicalRetryCount} 次原样重试）`
          : `+${cluster.retries.length} 次后续重试`;

        cardChildren.push(el(doc, "button", {
          type: "button",
          className: "diag-retry-toggle diag-num",
          "aria-expanded": String(retriesExpanded),
          onClick: () => {
            if (retriesExpanded) state.expandedRetries.delete(cluster.id);
            else state.expandedRetries.add(cluster.id);
            render();
          },
        }, [
          el(doc, "span", { text: retrySummary }),
          createIcon(doc, retriesExpanded ? "chevronDown" : "chevronRight", 13),
        ]));

        if (retriesExpanded) {
          const retryList = el(doc, "div", { className: "diag-retry-list" });
          for (const retry of cluster.retries) {
            const ev = retry.event;
            const retryKey = `${cluster.id}::${ev.id}`;
            const outExpanded = state.expandedRetryOutputs.has(retryKey);

            const diffNode = retry.diff.empty
              ? el(doc, "span", { style: "font-size:11px;color:var(--ekdp-text-muted);", text: "无工具入参差异" })
              : (retry.diff.identical
                ? el(doc, "span", { className: "diag-badge diag-badge--warning", text: "参数与首次调用完全一致（原样重试）" })
                : el(doc, "div", { className: "diag-diff-list" }, retry.diff.changes.map(ch => el(doc, "div", {
                  className: `diag-diff-line is-${ch.kind}`,
                  text: ch.text,
                }))));

            const retryChildren = [
              el(doc, "div", { className: "diag-card-title-line" }, [
                el(doc, "span", { className: "diag-badge diag-badge--neutral diag-num", text: `重试 #${retry.attemptNumber}` }),
                el(doc, "span", { className: "diag-badge diag-badge--neutral", text: retry.mergeReason }),
                ev.toolName !== rc.toolName
                  ? el(doc, "span", { className: "diag-mono", style: "font-size:11.5px;font-weight:600;", text: ev.toolName })
                  : null,
                ev.errorCode
                  ? el(doc, "span", { className: "diag-badge diag-badge--neutral diag-mono", text: displayableErrorCode(ev.errorCode) || DEMOTED_ERROR_CODE })
                  : null,
                ev.exitCode !== null && ev.exitCode !== undefined
                  ? el(doc, "span", { className: "diag-badge diag-badge--danger diag-mono", text: `exit ${ev.exitCode}` })
                  : null,
                el(doc, "span", {
                  className: "diag-meta-row",
                  text: `${ev.roundLabel}${ev.at ? ` · ${formatClock(ev.at)}` : ""}`,
                }),
              ]),
              diffNode,
              el(doc, "pre", {
                className: "diag-code-block",
                text: outExpanded ? prettyValue(ev.detail, 2500) : ev.firstLine,
              }),
            ];

            if (ev.detail && ev.detail.length > ev.firstLine.length + 8) {
              retryChildren.push(el(doc, "div", null, [
                el(doc, "button", {
                  type: "button",
                  className: "diag-link-btn",
                  text: outExpanded ? "收起输出" : "展开完整输出",
                  onClick: () => {
                    if (outExpanded) state.expandedRetryOutputs.delete(retryKey);
                    else state.expandedRetryOutputs.add(retryKey);
                    render();
                  },
                }),
              ]));
            }

            retryList.append(el(doc, "div", { className: "diag-retry-item", "data-render-key": retryKey }, retryChildren));
          }
          cardChildren.push(retryList);
        }
      }

      cards.push(el(doc, "article", { className: `diag-card ${cat.tone === "danger" ? "is-error" : "is-warning"}`, "data-render-key": cluster.id }, cardChildren));
    }
    patchChildren(listHost, cards);
  }

  function renderFailureClustersOnly() {
    const host = appEl.querySelector("[data-diag-cluster-list='1']");
    if (host) {
      populateFailureClusters(host);
    }
  }
  return renderFailuresView;
}

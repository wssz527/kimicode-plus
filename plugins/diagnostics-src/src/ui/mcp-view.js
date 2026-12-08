import { clearNode, createIcon, el } from "./dom.js";
import { formatDateTime, formatLatency, prettyValue, probeStorageKey, truncate } from "../model/normalize.js";

export function createMcpView({ appEl, doc, state, render, refreshDiagnostics, probeSingleServer, probeAllServers, cancelProbes, renderSummary, renderRefreshError }) {
  function isFreshProbe(probe) {
    return Boolean(probe && state.mcpLoadedAt > 0 && probe.probedAt >= state.mcpLoadedAt);
  }

  function effectiveServerStatus(srv) {
    const probe = state.probeHistory.get(probeStorageKey(state.cwd, srv.name));
    if (srv.status === "disabled") return "disabled";
    if (isFreshProbe(probe)) {
      return probe.ok ? "connected" : "error";
    }
    return srv.status;
  }

  function statusPresentation(status, isFresh = false) {
    switch (status) {
      case "connected":
        return { label: isFresh ? "已连接（实测）" : "已连接", badgeClass: "diag-badge--success", cardClass: "" };
      case "error":
        return { label: isFresh ? "异常（实测）" : "异常", badgeClass: "diag-badge--danger", cardClass: " is-error" };
      case "disabled":
        return { label: "已停用", badgeClass: "diag-badge--neutral", cardClass: "" };
      default:
        return { label: "未知（UNKNOWN）", badgeClass: "diag-badge--warning", cardClass: " is-warning" };
    }
  }
  function renderMcpView(container) {
    if (state.mcpError) container.append(renderRefreshError(`读取 MCP 服务列表失败：${state.mcpError}`));

    const counts = { total: state.mcpServers.length, connected: 0, error: 0, disabled: 0, unknown: 0 };
    for (const srv of state.mcpServers) {
      const st = effectiveServerStatus(srv);
      if (st === "connected") counts.connected += 1;
      else if (st === "error") counts.error += 1;
      else if (st === "disabled") counts.disabled += 1;
      else counts.unknown += 1;
    }

    container.append(renderSummary([
      ["MCP 服务", counts.total],
      ["已连接", counts.connected, counts.connected > 0 ? "success" : ""],
      ["异常", counts.error, counts.error > 0 ? "danger" : ""],
      ["未知/停用", `${counts.unknown}/${counts.disabled}`, counts.unknown > 0 ? "warning" : ""],
    ]));

    container.append(el(doc, "div", { className: "diag-section-bar" }, [
      el(doc, "h2", { className: "diag-section-title" }, [createIcon(doc, "server", 13), el(doc, "span", { text: "工具服务连接" })]),
      el(doc, "button", {
        type: "button", className: "diag-btn diag-btn--sm diag-btn--primary",
        disabled: state.mcpServers.length === 0,
        onClick: () => { if (state.probingAll) cancelProbes(); else void probeAllServers(); },
      }, [el(doc, "span", { text: state.probingAll ? "取消批量测试" : "全部测一下" })]),
    ]));
    if (state.probeStats) {
      const { passed, failed, skipped, timeout, cancelled, total, done } = state.probeStats;
      container.append(el(doc, "div", { className: "diag-probe-box", "data-render-key": "batch-progress" }, [
        el(doc, "progress", { value: done, max: Math.max(total, 1), "aria-label": "连通测试进度" }),
        el(doc, "span", { role: "status", text: `已测 ${passed + failed} · 等待 ${total - done} · 超时 ${timeout} · 取消 ${cancelled}` }),
        el(doc, "span", { text: `通过 ${passed} · 失败 ${failed} · 跳过 ${skipped}` }),
      ]));
    }
    if (state.probeStorageError) container.append(el(doc, "p", {
      className: "diag-state-desc", role: "status", text: `探测历史未能保存：${state.probeStorageError}`,
    }));

    if (state.mcpServers.length > 1 || state.mcpFilter !== "all") {
      const filters = [
        { id: "all", label: `全部 (${counts.total})` },
        { id: "error", label: `异常 (${counts.error})` },
        { id: "connected", label: `已连接 (${counts.connected})` },
        { id: "unknown", label: `未知 (${counts.unknown})` },
      ];
      if (counts.disabled > 0 || state.mcpFilter === "disabled") {
        filters.push({ id: "disabled", label: `已停用 (${counts.disabled})` });
      }
      container.append(el(doc, "div", { className: "diag-chips" }, filters.map(f => el(doc, "button", {
        type: "button",
        className: `diag-chip diag-num${state.mcpFilter === f.id ? " is-active" : ""}`,
        text: f.label,
        onClick: () => {
          state.mcpFilter = f.id;
          render();
        },
      }))));
    }

    const visibleServers = state.mcpServers.filter(srv => {
      if (state.mcpFilter === "all") return true;
      return effectiveServerStatus(srv) === state.mcpFilter;
    });

    if (state.mcpServers.length === 0 && !state.mcpError) {
      const healthyDesc = "可以先查看当前会话记录中的报错原因。";
      container.append(el(doc, "div", { className: "diag-state-box" }, [
        el(doc, "span", { className: `diag-state-icon${state.clusters.length === 0 ? " is-success" : ""}` }, [
          createIcon(doc, state.clusters.length === 0 ? "check" : "server", 18),
        ]),
        el(doc, "p", { className: "diag-state-title", text: "还没有配置 MCP 外部工具" }),
        el(doc, "p", { className: "diag-state-desc", text: healthyDesc }),
        el(doc, "button", { type: "button", className: "diag-btn diag-btn--sm", text: "检查当前会话", onClick: () => {
          state.activeTab = "failures";
          render();
          void refreshDiagnostics({ silent: true });
        } }),
      ]));
    } else if (visibleServers.length === 0) {
      container.append(el(doc, "div", { className: "diag-state-box" }, [
        el(doc, "p", { className: "diag-state-title", text: "当前筛选条件下无匹配 MCP 服务" }),
        el(doc, "button", {
          type: "button",
          className: "diag-btn diag-btn--sm",
          text: "显示全部服务",
          onClick: () => {
            state.mcpFilter = "all";
            render();
          },
        }),
      ]));
    } else {
      const cardList = el(doc, "div", { className: "diag-card-list" });
      for (const srv of visibleServers) {
        const probe = state.probeHistory.get(probeStorageKey(state.cwd, srv.name)) || null;
        const freshProbe = isFreshProbe(probe);
        const effStatus = effectiveServerStatus(srv);
        const pres = statusPresentation(effStatus, freshProbe);
        const isProbing = state.probingServers.has(probeStorageKey(state.cwd, srv.name));
        const displayToolCount = srv.toolCount !== null && srv.toolCount !== undefined
          ? String(srv.toolCount)
          : (probe?.toolCount !== null && probe?.toolCount !== undefined ? String(probe.toolCount) : "--");

        const cardChildren = [
          el(doc, "div", { className: "diag-card-head" }, [
            el(doc, "div", { className: "diag-card-title-wrap" }, [
              el(doc, "div", { className: "diag-card-title-line" }, [
                el(doc, "span", { className: "diag-server-name", text: srv.name }),
                el(doc, "span", { className: `diag-badge ${pres.badgeClass}` }, [
                  el(doc, "span", { className: "diag-dot" }),
                  el(doc, "span", { text: pres.label }),
                ]),
                el(doc, "span", { className: "diag-badge diag-badge--neutral diag-mono", text: srv.transport }),
              ]),
              el(doc, "div", { className: "diag-meta-row" }, [
                el(doc, "span", { text: `挂载工具：${displayToolCount}` }),
                el(doc, "span", { text: `来源：${srv.sourceLabel}` }),
              ]),
              srv.endpoint
                ? el(doc, "div", { className: "diag-endpoint", title: srv.endpoint, text: srv.endpoint })
                : null,
              srv.env && Object.keys(srv.env).length > 0
                ? el(doc, "div", { className: "diag-endpoint", text: `env: ${Object.keys(srv.env).join(", ")} → [REDACTED]` })
                : null,
              srv.headers && Object.keys(srv.headers).length > 0
                ? el(doc, "div", { className: "diag-endpoint", text: `headers: ${Object.keys(srv.headers).join(", ")} → [REDACTED]` })
                : null,
            ]),
            el(doc, "button", {
              type: "button",
              className: "diag-btn diag-btn--sm",
              disabled: srv.status === "disabled",
              title: srv.status === "disabled" ? "该服务已停用" : `检查 ${srv.name} 连通性`,
              onClick: () => { if (isProbing) cancelProbes(srv.name); else void probeSingleServer(srv.name); },
            }, [
              isProbing
                ? el(doc, "span", { className: "diag-spinner", "aria-hidden": "true" })
                : createIcon(doc, "play", 11),
              el(doc, "span", { text: isProbing ? "取消测试" : "连通测试" }),
            ]),
          ]),
        ];

        if (srv.lastError && !(freshProbe && probe.ok)) {
          cardChildren.push(el(doc, "pre", {
            className: "diag-code-block is-danger",
            text: `最近错误：${truncate(srv.lastError, 260)}`,
          }));
        }

        if (probe) {
          const probeKey = probeStorageKey(state.cwd, srv.name);
          const detailText = probe.ok ? probe.output : probe.error;
          const isLong = detailText && detailText.length > 140;
          const isExpanded = state.expandedProbeOutputs.has(probeKey);

          const probeNodes = [
            el(doc, "div", { className: "diag-probe-head" }, [
              el(doc, "div", { className: "diag-card-title-line" }, [
                el(doc, "span", {
                  className: `diag-badge ${probe.ok ? "diag-badge--success" : "diag-badge--danger"}`,
                  text: `${freshProbe ? "" : "上次"}${probe.status === "timeout" ? "测试超时" : probe.ok ? "测试通过" : "测试失败"}`,
                }),
                el(doc, "span", {
                  className: "diag-badge diag-badge--neutral diag-num",
                  text: `耗时 ${formatLatency(probe.latencyMs)}`,
                }),
                probe.toolCount !== null && probe.toolCount !== undefined
                  ? el(doc, "span", {
                    className: "diag-badge diag-badge--accent diag-num",
                    text: `返回 ${probe.toolCount} 工具`,
                  })
                  : null,
              ]),
              el(doc, "span", {
                className: "diag-num",
                style: "font-size:11px;color:var(--ekdp-text-muted);",
                text: formatDateTime(probe.probedAt),
              }),
            ]),
          ];

          if (detailText) {
            probeNodes.push(el(doc, "pre", {
              className: `diag-code-block${probe.ok ? "" : " is-danger"}`,
              text: isExpanded ? prettyValue(detailText, 3000) : truncate(detailText, 160),
            }));
            if (isLong) {
              probeNodes.push(el(doc, "div", null, [
                el(doc, "button", {
                  type: "button",
                  className: "diag-link-btn",
                  text: isExpanded ? "收起探测详情" : "展开完整探测输出",
                  onClick: () => {
                    if (isExpanded) state.expandedProbeOutputs.delete(probeKey);
                    else state.expandedProbeOutputs.add(probeKey);
                    render();
                  },
                }),
              ]));
            }
          }

          cardChildren.push(el(doc, "div", {
            className: `diag-probe-box${probe.ok ? " is-ok" : " is-fail"}`,
          }, probeNodes));
        }

        cardList.append(el(doc, "article", { className: `diag-card${pres.cardClass}`, "data-render-key": probeStorageKey(state.cwd, srv.name) }, cardChildren));
      }
      container.append(cardList);
    }

    container.append(renderToolCatalogSection());
  }

  function renderToolCatalogSection() {
    const builtinTools = state.tools.filter(t => t.sourceKind === "builtin");
    const mcpTools = state.tools.filter(t => t.sourceKind === "mcp");

    const toggleBtn = el(doc, "button", {
      type: "button",
      className: "diag-toggle-row",
      "aria-expanded": String(state.toolsExpanded),
      onClick: () => {
        state.toolsExpanded = !state.toolsExpanded;
        render();
      },
    }, [
      el(doc, "span", { className: "diag-section-title" }, [
        createIcon(doc, "wrench", 13),
        el(doc, "span", { text: "当前会话工具清单" }),
        el(doc, "span", {
          className: "diag-badge diag-badge--neutral diag-num",
          text: `${state.tools.length}（内置 ${builtinTools.length} · MCP ${mcpTools.length}）`,
        }),
      ]),
      createIcon(doc, state.toolsExpanded ? "chevronDown" : "chevronRight", 14),
    ]);

    const sectionChildren = [toggleBtn];

    if (state.toolsExpanded) {
      const bodyChildren = [];
      if (state.toolsError) {
        bodyChildren.push(el(doc, "div", { className: "diag-banner is-warning", style: "margin-top:10px;" }, [
          el(doc, "span", { text: `读取工具清单失败：${state.toolsError}` }),
          el(doc, "button", {
            type: "button",
            className: "diag-btn diag-btn--sm",
            text: "重试",
            onClick: () => { void refreshDiagnostics(); },
          }),
        ]));
      }

      const searchInput = el(doc, "input", {
        type: "search",
        className: "diag-input",
        placeholder: "搜索工具名称、MCP 来源或简介…",
        "aria-label": "搜索当前会话工具",
        value: state.toolSearch,
        onInput: evt => {
          state.toolSearch = evt.target.value;
          renderToolCatalogBodyOnly();
        },
      });

      bodyChildren.push(el(doc, "div", { className: "diag-search-wrap" }, [
        el(doc, "span", { className: "diag-search-icon" }, [createIcon(doc, "search", 13)]),
        searchInput,
      ]));

      bodyChildren.push(el(doc, "div", { className: "diag-chips" }, [
        { id: "all", label: `全部 (${state.tools.length})` },
        { id: "builtin", label: `内置工具 (${builtinTools.length})` },
        { id: "mcp", label: `MCP 工具 (${mcpTools.length})` },
      ].map(item => el(doc, "button", {
        type: "button",
        className: `diag-chip diag-num${state.toolSourceFilter === item.id ? " is-active" : ""}`,
        text: item.label,
        onClick: () => {
          state.toolSourceFilter = item.id;
          render();
        },
      }))));

      const groupsHost = el(doc, "div", { "data-diag-tool-groups": "1", style: "display:flex;flex-direction:column;gap:10px;" });
      populateToolGroups(groupsHost);
      bodyChildren.push(groupsHost);

      sectionChildren.push(el(doc, "div", { className: "diag-collapsible-body" }, bodyChildren));
    }

    return el(doc, "section", { className: "diag-collapsible" }, sectionChildren);
  }

  function populateToolGroups(groupsHost) {
    clearNode(groupsHost);
    const query = state.toolSearch.trim().toLowerCase();
    const filtered = state.tools.filter(tool => {
      if (state.toolSourceFilter !== "all" && tool.sourceKind !== state.toolSourceFilter) return false;
      if (!query) return true;
      return (
        tool.name.toLowerCase().includes(query)
        || tool.description.toLowerCase().includes(query)
        || tool.serverName.toLowerCase().includes(query)
      );
    });

    if (filtered.length === 0) {
      groupsHost.append(el(doc, "div", { className: "diag-state-box", style: "padding:16px 12px;" }, [
        el(doc, "p", {
          className: "diag-state-desc",
          text: state.tools.length === 0 ? "当前会话暂未上报可用工具列表。" : "未找到匹配的工具。",
        }),
      ]));
      return;
    }

    const builtin = filtered.filter(t => t.sourceKind === "builtin");
    const mcpByServer = new Map();
    for (const tool of filtered) {
      if (tool.sourceKind !== "mcp") continue;
      const key = tool.serverName || "未分组 MCP";
      let arr = mcpByServer.get(key);
      if (!arr) {
        arr = [];
        mcpByServer.set(key, arr);
      }
      arr.push(tool);
    }

    const groups = [];
    if (builtin.length > 0) {
      groups.push({ title: "内置工具（Built-in）", tools: builtin });
    }
    for (const srvName of Array.from(mcpByServer.keys()).sort()) {
      groups.push({ title: `MCP · ${srvName}`, tools: mcpByServer.get(srvName) });
    }

    for (const group of groups) {
      const listEl = el(doc, "div", { className: "diag-tool-list" }, group.tools.map(tool => el(doc, "div", {
        className: "diag-tool-row",
      }, [
        el(doc, "div", { className: "diag-tool-name-line" }, [
          el(doc, "span", { className: "diag-tool-name", text: tool.name }),
          !tool.active
            ? el(doc, "span", { className: "diag-badge diag-badge--neutral", text: "未启用" })
            : null,
        ]),
        tool.description
          ? el(doc, "span", { className: "diag-tool-desc", text: tool.description, title: tool.description })
          : null,
      ])));

      groupsHost.append(el(doc, "div", { className: "diag-tool-group" }, [
        el(doc, "div", { className: "diag-tool-group-head" }, [
          el(doc, "span", { text: group.title }),
          el(doc, "span", { className: "diag-num", text: `${group.tools.length} 项` }),
        ]),
        listEl,
      ]));
    }
  }

  function renderToolCatalogBodyOnly() {
    const host = appEl.querySelector("[data-diag-tool-groups='1']");
    if (host) {
      populateToolGroups(host);
    }
  }
  return { effectiveServerStatus, renderMcpView };
}

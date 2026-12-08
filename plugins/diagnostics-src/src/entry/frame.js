import STYLES from "../styles/diagnostics.css";
import { appendNode, clearNode, createIcon, el, patchChildren, patchNode } from "../ui/dom.js";
import { createMcpView } from "../ui/mcp-view.js";
import { createFailuresView } from "../ui/failures-view.js";
import { createController } from "../state/controller.js";
import { errorMessage, safeRedactText, truncate } from "../model/normalize.js";
import { buildDiagnosticsMarkdown } from "../services/report.js";

export { classifyFailure } from "../model/errors.js";
export { normalizeToolItem, normalizeMcpServer, normalizeProbeResult } from "../model/normalize.js";
export { clusterFailures, diffToolInputs, eventTargetSignature } from "../model/clusters.js";
export { extractFailureTimeline } from "../model/timeline.js";
export { buildDiagnosticsMarkdown } from "../services/report.js";

export const PLUGIN_ID = "kimicode-plus.diagnostics";

export function mount(ctx, root) {
  const redactor = ctx.redact;
  const safeError = err => safeRedactText(redactor, errorMessage(err));
  const doc = root?.ownerDocument || document;
  let disposed = false;

  const styleEl = doc.createElement("style");
  styleEl.setAttribute("data-ekdp-diagnostics-style", "1");
  styleEl.textContent = STYLES;
  const styleInHead = Boolean(
    doc.head && (typeof doc.head.append === "function" || typeof doc.head.appendChild === "function"),
  );
  if (styleInHead) {
    appendNode(doc.head, styleEl);
  }

  const applyTheme = theme => {
    const scheme = theme?.scheme === "dark" ? "dark" : "light";
    root.dataset.ekdpScheme = scheme;
    root.dataset.colorScheme = scheme;
  };
  applyTheme(ctx.ui?.theme?.());
  const themeSub = ctx.ui?.onThemeChange?.(applyTheme);

  const state = {
    activeTab: "mcp",
    loading: true,
    refreshing: false,
    coreOffline: false,
    coreError: "",
    sessions: [],
    activeSessionId: "",
    selectedSessionId: "",
    followActiveSession: true,
    sessionView: null,
    historyPages: [],
    historyHasMore: false,
    historyNextBefore: null,
    loadingMoreHistory: false,
    cwd: "",
    mcpServers: [],
    mcpError: "",
    mcpLoadedAt: 0,
    mcpFilter: "all",
    probingServers: new Set(),
    probingAll: false,
    probeStats: null,
    probeStorageError: "",
    probeHistory: new Map(),
    expandedProbeOutputs: new Set(),
    tools: [],
    toolsError: "",
    toolsExpanded: false,
    toolSearch: "",
    toolSourceFilter: "all",
    sessionError: "",
    clusters: [],
    failureCategoryFilter: "all",
    failureSearch: "",
    expandedRetries: new Set(),
    expandedRootDetails: new Set(),
    expandedRetryOutputs: new Set(),
    copyFallbackMarkdown: "",
    openingSession: false,
    toast: null,
  };

  let toastTimer = null;

  const appEl = el(doc, "div", { className: "diag-app ekdp-p-root" });
  clearNode(root);
  if (!styleInHead) {
    appendNode(root, styleEl);
  }
  appendNode(root, appEl);

  const {
    refreshDiagnostics, loadOlderHistory, resolveSelectedSessionMeta, syncActivePollTimer,
    probeSingleServer, probeAllServers, cancelProbes, initialize, dispose: disposeController,
  } = createController({ ctx, doc, root, state, isDisposed: () => disposed, render, renderProbeUpdate, showToast });
  const { effectiveServerStatus, renderMcpView } = createMcpView({
    appEl, doc, state, render, refreshDiagnostics, probeSingleServer, probeAllServers, cancelProbes, renderSummary, renderRefreshError,
  });
  const renderFailuresView = createFailuresView({
    appEl, doc, state, render, refreshDiagnostics, loadOlderHistory, probeSingleServer, effectiveServerStatus, renderSummary,
    sessionTitle: () => safeRedactText(redactor, resolveSelectedSessionMeta()?.title || state.selectedSessionId || "全局配置"),
  });

  function showToast(message, tone = "info") {
    if (disposed) return;
    state.toast = { message, tone };
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastTimer = null;
      if (disposed) return;
      state.toast = null;
      renderToast();
    }, 3200);
    renderToast();
  }

  function renderToast() {
    const existing = appEl.querySelector(".diag-toast");
    if (existing) existing.remove();
    if (!state.toast) return;
    const toneCls = state.toast.tone === "danger"
      ? " is-danger"
      : (state.toast.tone === "success" ? " is-success" : "");
    const toastNode = el(doc, "div", {
      className: `diag-toast${toneCls}`,
      role: "status",
      "aria-live": "polite",
    }, [
      el(doc, "span", { text: state.toast.message }),
      el(doc, "button", {
        type: "button",
        className: "diag-btn diag-btn--ghost diag-btn--sm",
        text: "关闭",
        onClick: () => {
          state.toast = null;
          renderToast();
        },
      }),
    ]);
    appEl.append(toastNode);
  }

  function buildCurrentMarkdown() {
    return buildDiagnosticsMarkdown({
      session: resolveSelectedSessionMeta(),
      cwd: state.cwd,
      mcpServers: state.mcpServers,
      probes: state.probeHistory,
      tools: state.tools,
      clusters: state.clusters,
    }, redactor);
  }

  async function copyDiagnosticsReport() {
    const md = buildCurrentMarkdown();
    let copied = false;

    if (ctx?.ui && typeof ctx.ui.copyText === "function") {
      try {
        const outcome = await ctx.ui.copyText(md);
        copied = outcome?.copied !== false;
      } catch {
        copied = false;
      }
    }

    if (!copied) {
      try {
        if (globalThis.navigator?.clipboard && typeof navigator.clipboard.writeText === "function") {
          await navigator.clipboard.writeText(md);
          copied = true;
        }
      } catch {
        copied = false;
      }
    }

    if (disposed) return;
    if (!copied) {
      const ta = doc.createElement("textarea");
      try {
        ta.value = md;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        ta.style.left = "-9999px";
        doc.body.append(ta);
        ta.focus();
        ta.select();
        copied = typeof doc.execCommand === "function" && doc.execCommand("copy");
      } catch {
        copied = false;
      } finally {
        ta.remove();
      }
    }

    if (copied) {
      state.copyFallbackMarkdown = "";
      showToast("已复制诊断报告 Markdown 到剪贴板", "success");
    } else {
      state.copyFallbackMarkdown = md;
      showToast("沙箱剪贴板受限，已在上方展示可复制报告，或点击「导出 .md」", "info");
    }
    render();
  }

  async function downloadDiagnosticsReport() {
    const md = buildCurrentMarkdown();
    const safeSession = String(state.selectedSessionId || "session").replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 24);
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const filename = `mcp-diagnostics-${safeSession}-${stamp}.md`;

    if (ctx?.ui && typeof ctx.ui.exportTextFile === "function") {
      let result = null;
      try {
        result = await ctx.ui.exportTextFile({ filename, content: md, mimeType: "text/markdown" });
      } catch (err) {
        state.copyFallbackMarkdown = md;
        showToast(`导出失败，已展开报告文本框供手动复制：${safeError(err)}`, "danger");
        render();
        return;
      }
      if (disposed) return;
      if (result?.cancelled) {
        showToast("已取消导出报告", "info");
        return;
      }
      if (result?.exported === false) {
        state.copyFallbackMarkdown = md;
        showToast("未能导出文件，报告可在面板中手动复制", "danger");
        render();
        return;
      }
      const confirmedPath = typeof result?.confirmedPath === "string" && result.confirmedPath.trim()
        ? result.confirmedPath.trim()
        : (typeof result?.savedPath === "string" && result.savedPath.trim()
          ? result.savedPath.trim()
          : (typeof result?.path === "string" && result.path.trim() ? result.path.trim() : ""));
      if (confirmedPath) {
        showToast(`已保存到：${confirmedPath}`, "success");
        return;
      }
      // The sandbox channel only initiates a browser download; without a
      // confirmed saved path the host cannot report whether the file actually
      // landed on disk.
      showToast(`已请求下载「${filename}」，是否保存成功取决于浏览器下载设置`, "success");
      return;
    }

    state.copyFallbackMarkdown = md;
    showToast("当前环境不支持文件导出，已展开报告文本框供手动复制", "info");
    render();
  }

  async function jumpToSelectedSession() {
    const sid = state.selectedSessionId;
    if (!sid || state.openingSession) return;
    state.openingSession = true;
    render();
    try {
      await ctx.sessions.open(sid);
      showToast("已切换到目标会话", "success");
    } catch (err) {
      showToast(`跳转会话失败：${safeError(err)}`, "danger");
    } finally {
      if (!disposed) {
        state.openingSession = false;
        render();
      }
    }
  }

  function renderHeader() {
    const mcpErrorCount = state.mcpServers.filter(s => effectiveServerStatus(s) === "error").length;
    const clusterCount = state.clusters.length;

    const options = [];
    if (state.sessions.length === 0) {
      options.push(el(doc, "option", {
        value: state.selectedSessionId || "",
        selected: true,
        text: state.selectedSessionId ? `会话 ${state.selectedSessionId.slice(0, 12)}` : "暂无可选会话（使用全局配置）",
      }));
    } else {
      const hasSelectedInList = state.sessions.some(s => s.id === state.selectedSessionId);
      if (state.selectedSessionId && !hasSelectedInList) {
        options.push(el(doc, "option", {
          value: state.selectedSessionId,
          selected: true,
          text: `[当前] 会话 ${state.selectedSessionId.slice(0, 12)}`,
        }));
      }
      for (const sess of state.sessions) {
        const isCurrent = sess.id === state.activeSessionId;
        const title = truncate(safeRedactText(redactor, sess.title || sess.id), 38);
        const label = isCurrent ? `[当前] ${title}` : title;
        options.push(el(doc, "option", {
          value: sess.id,
          selected: sess.id === state.selectedSessionId,
          text: label,
        }));
      }
    }

    const selectEl = el(doc, "select", {
      className: "diag-select",
      "aria-label": "选择诊断会话",
      value: state.selectedSessionId || "",
      onChange: evt => {
        const nextId = evt.target.value;
        state.followActiveSession = nextId === state.activeSessionId;
        syncActivePollTimer();
        state.selectedSessionId = nextId;
        state.expandedRetries.clear();
        state.expandedRootDetails.clear();
        state.expandedRetryOutputs.clear();
        state.failureCategoryFilter = "all";
        void refreshDiagnostics({ forceSessionId: nextId });
      },
    }, options);

    const header = el(doc, "header", { className: "diag-header" }, [
      el(doc, "div", { className: "diag-title-row" }, [
        el(doc, "div", { className: "diag-title-group" }, [
          el(doc, "span", { className: "diag-title-icon" }, [createIcon(doc, "stethoscope", 14)]),
          el(doc, "h1", { className: "diag-title", text: "报错排查" }),
        ]),
        el(doc, "div", { className: "diag-actions" }, [
          el(doc, "button", {
            type: "button",
            className: "diag-btn diag-btn--sm",
            title: exportScope,
            "aria-describedby": "diag-export-scope",
            disabled: state.loading || state.coreOffline,
            onClick: () => { void copyDiagnosticsReport(); },
          }, [createIcon(doc, "copy", 12), el(doc, "span", { text: "复制报告" })]),
          el(doc, "button", {
            type: "button",
            className: "diag-btn diag-btn--sm diag-btn--icon",
            title: exportScope,
            "aria-describedby": "diag-export-scope",
            "aria-label": "导出诊断报告",
            disabled: state.loading || state.coreOffline,
            onClick: () => { void downloadDiagnosticsReport(); },
          }, [createIcon(doc, "download", 13)]),
          el(doc, "button", {
            type: "button",
            className: "diag-btn diag-btn--sm diag-btn--icon",
            title: "刷新诊断数据",
            "aria-label": "刷新诊断数据",
            disabled: state.refreshing,
            onClick: () => { void refreshDiagnostics(); },
          }, [
            state.refreshing
              ? el(doc, "span", { className: "diag-spinner", "aria-hidden": "true" })
              : createIcon(doc, "refresh", 13),
          ]),
        ]),
      ]),
      el(doc, "p", { className: "diag-state-desc", text: "检查工具连接，找到这串报错最早的原因" }),
      el(doc, "div", { className: "diag-session-bar" }, [
        selectEl,
        el(doc, "button", {
          type: "button",
          className: "diag-btn diag-btn--sm",
          title: "跳转到该会话",
          disabled: !state.selectedSessionId || state.openingSession || state.coreOffline,
          onClick: () => { void jumpToSelectedSession(); },
        }, [createIcon(doc, "open", 12), el(doc, "span", { text: "跳转" })]),
      ]),
      el(doc, "div", { className: "diag-cwd-row" }, [
        el(doc, "span", {
          className: "diag-cwd-text",
          title: safeRedactText(redactor, state.cwd) || "未指定工作目录，使用全局工具服务配置",
          text: state.cwd ? `目录 ${safeRedactText(redactor, state.cwd)}` : "cwd: 全局配置（当前会话无目录）",
        }),
      ]),
      el(doc, "nav", { className: "diag-tabs", role: "tablist", "aria-label": "诊断视图切换" }, [
        el(doc, "button", {
          type: "button",
          role: "tab",
          "aria-selected": String(state.activeTab === "mcp"),
          className: `diag-tab${state.activeTab === "mcp" ? " is-active" : ""}`,
          onClick: () => {
            state.activeTab = "mcp";
            render();
          },
        }, [
          createIcon(doc, "server", 13),
          el(doc, "span", { text: "工具服务（MCP）" }),
          el(doc, "span", {
            className: `diag-tab-count${mcpErrorCount > 0 ? " is-danger" : (state.mcpServers.length > 0 ? " is-success" : "")}`,
            text: String(state.mcpServers.length),
          }),
        ]),
        el(doc, "button", {
          type: "button",
          role: "tab",
          "aria-selected": String(state.activeTab === "failures"),
          className: `diag-tab${state.activeTab === "failures" ? " is-active" : ""}`,
          onClick: () => {
            state.activeTab = "failures";
            render();
          },
        }, [
          createIcon(doc, "layers", 13),
          el(doc, "span", { text: "报错原因汇总" }),
          el(doc, "span", {
            className: `diag-tab-count${clusterCount > 0 ? " is-danger" : " is-success"}`,
            text: String(clusterCount),
          }),
        ]),
      ]),
    ]);

    return header;
  }

  const exportScope = "报告遮盖可识别的凭据和密钥，保留会话名称、目录、工具名及错误摘要。";

  function renderCopyFallbackBox() {
    if (!state.copyFallbackMarkdown) return null;
    const ta = el(doc, "textarea", {
      className: "diag-fallback-textarea",
      readOnly: true,
      value: state.copyFallbackMarkdown,
      "data-render-key": "export-text",
      "aria-label": "诊断报告 Markdown 内容",
    });
    return el(doc, "div", { className: "diag-fallback-box", "data-render-key": "export-preview" }, [
      el(doc, "div", { className: "diag-section-bar" }, [
        el(doc, "span", { className: "diag-section-title", text: "手动复制诊断报告（Markdown）" }),
        el(doc, "div", { className: "diag-actions" }, [
          el(doc, "button", {
            type: "button",
            className: "diag-btn diag-btn--sm",
            text: "全选",
            onClick: event => {
              const field = event.target.closest(".diag-fallback-box")?.querySelector("textarea");
              field?.focus();
              field?.select();
            },
          }),
          el(doc, "button", {
            type: "button",
            className: "diag-btn diag-btn--sm diag-btn--primary",
            text: "下载 .md",
            onClick: () => { downloadDiagnosticsReport(); },
          }),
          el(doc, "button", {
            type: "button",
            className: "diag-btn diag-btn--sm diag-btn--ghost",
            text: "收起",
            onClick: () => {
              state.copyFallbackMarkdown = "";
              render();
            },
          }),
        ]),
      ]),
      el(doc, "p", { className: "diag-state-desc", text: exportScope }),
      ta,
    ]);
  }

  function renderSummary(stats) {
    return el(doc, "div", { className: "diag-summary-grid" }, stats.map(([label, value, tone]) =>
      el(doc, "div", { className: "diag-stat" }, [
        el(doc, "span", { className: "diag-stat-label", text: label }),
        el(doc, "span", { className: `diag-stat-value${tone ? ` is-${tone}` : ""}`, text: value }),
      ]),
    ));
  }

  function renderRefreshError(message) {
    return el(doc, "div", { className: "diag-banner is-danger" }, [
      el(doc, "span", { text: message }),
      el(doc, "button", { type: "button", className: "diag-btn diag-btn--sm", text: "重试",
        onClick: () => { void refreshDiagnostics(); } }),
    ]);
  }

  function renderBody() {
    const body = el(doc, "main", { className: "diag-body" });

    if (state.loading) {
      body.append(el(doc, "div", { className: "diag-state-box" }, [
        el(doc, "span", { className: "diag-spinner", style: "width:20px;height:20px;" }),
        el(doc, "p", { className: "diag-state-title", text: "正在采集 MCP 与会话失败诊断数据…" }),
        el(doc, "p", { className: "diag-state-desc", text: "读取当前工作目录 MCP 配置、会话工具列表与最近回合记录。" }),
      ]));
      return body;
    }

    if (state.coreOffline) {
      body.append(el(doc, "div", { className: "diag-state-box" }, [
        el(doc, "span", { className: "diag-state-icon is-warning" }, [createIcon(doc, "plugOff", 18)]),
        el(doc, "p", { className: "diag-state-title", text: "核心服务暂未连接" }),
        el(doc, "p", {
          className: "diag-state-desc",
          text: state.coreError || "当前无法访问 KimiCode+ 核心或 Kimi Code Desktop 本地接口，请确认桌面端已启动后重试。",
        }),
        el(doc, "button", {
          type: "button",
          className: "diag-btn diag-btn--primary",
          text: "重新连接",
          onClick: () => { void refreshDiagnostics(); },
        }),
      ]));
      return body;
    }

    body.append(el(doc, "p", { id: "diag-export-scope", className: "diag-state-desc", text: exportScope }));
    const fallbackBox = renderCopyFallbackBox();
    if (fallbackBox) body.append(fallbackBox);

    if (state.coreError) body.append(renderRefreshError(`诊断加载异常：${state.coreError}`));

    const view = el(doc, "section", { className: "diag-view", "data-render-key": state.activeTab });
    if (state.activeTab === "mcp") renderMcpView(view);
    else renderFailuresView(view);
    body.append(view);

    return body;
  }

  function render() {
    if (disposed) return;
    const toast = appEl.querySelector(".diag-toast");
    patchChildren(appEl, [renderHeader(), renderBody(), toast]);
  }

  function renderProbeUpdate() {
    if (disposed || state.loading || state.activeTab !== "mcp") return;
    const live = appEl.querySelector(".diag-view");
    if (!live) return;
    const next = el(doc, "section", { className: "diag-view", "data-render-key": "mcp" });
    renderMcpView(next);
    patchNode(live, next);
  }

  render();
  void initialize();

  function cleanup() {
    if (disposed) return;
    disposed = true;
    disposeController();
    clearTimeout(toastTimer);
    themeSub?.dispose?.();
    styleEl.remove();
    clearNode(root);
  }

  if (ctx && typeof ctx.onDispose === "function") {
    ctx.onDispose(cleanup);
  }

  return cleanup;
}

import STYLES from "../styles/worktree.css";
import { createIcon, el, patchChildren } from "../ui/dom.js";
import { normalizePathKey, isAbsolutePath } from "../model/path-key.js";
import { isCoverageLimited, coverageSummary } from "../model/coverage.js";
import { buildMarkdownReport, formatClockTime } from "../services/report.js";
import { errorMessage } from "../services/workspace.js";
import { sessionDisplayTitle } from "../services/sessions.js";
import { createPreferences, MAX_WATCHED_PATHS } from "../state/prefs.js";
import { createScanPlan } from "../state/scan-plan.js";
import { createRadar } from "../ui/radar.js";
import { createWorktreesView } from "../ui/worktrees.js";

export { buildMarkdownReport } from "../services/report.js";
export { isCoverageLimited } from "../model/coverage.js";

export const PLUGIN_ID = "kimicode-plus.worktree";

export function mount(ctx, root) {
  const doc = root?.ownerDocument || document;
  let disposed = false;

  const styleEl = doc.createElement("style");
  styleEl.setAttribute("data-ekdp-worktree-style", "1");
  styleEl.textContent = STYLES;
  if (doc.head && typeof doc.head.append === "function") {
    doc.head.append(styleEl);
  } else {
    root.append(styleEl);
  }

  const applyTheme = theme => {
    const scheme = theme?.scheme === "dark" ? "dark" : "light";
    root.dataset.ekdpScheme = scheme;
    root.dataset.colorScheme = scheme;
  };
  applyTheme(ctx.ui?.theme?.());
  const themeSub = ctx.ui?.onThemeChange?.(applyTheme);

  const state = {
    loading: true,
    refreshing: false,
    coreOffline: false,
    coreError: "",
    conflictsError: "",
    lastRefreshedAt: 0,
    activeSessionId: "",
    autoRefresh: true,
    includeArchived: false,
    archivedCount: 0,
    watchedPaths: [],
    watchDrawerOpen: false,
    watchInput: "",
    watchInputError: "",
    filterMode: "all",
    searchQuery: "",
    repos: [],
    fileConflicts: [],
    sharedWorktrees: [],
    watchedStatuses: [],
    pathErrors: [],
    stats: {
      repoCount: 0,
      worktreeCount: 0,
      totalSessionCount: 0,
      scannedSessionCount: 0,
      gitSessionCount: 0,
      nonGitSessionCount: 0,
      dirtyWorktreeCount: 0,
      fileConflictCount: 0,
      sharedWorktreeCount: 0,
      truncatedSessionScan: false,
      truncatedConflictScan: false,
      truncatedWorktreeScan: false,
    },
    collapsedRepos: new Set(),
    expandedWorktrees: new Set(),
    autoExpandedOnce: new Set(),
    openingSessionId: "",
    copiedPathKey: "",
    copyFallbackTitle: "",
    copyFallbackText: "",
    toast: null,
  };

  let toastTimer = null;
  let copiedResetTimer = null;

  const appEl = el(doc, "div", { className: "wt-app ekdp-p-root" });
  root.replaceChildren(...(styleEl.parentNode === root ? [styleEl, appEl] : [appEl]));

  const headerSlot = el(doc, "header", { className: "wt-header" });
  const bodyEl = el(doc, "div", { className: "wt-body" });
  appEl.append(headerSlot);
  appEl.append(bodyEl);

  const { loadPreferences, persistPreferences } = createPreferences(ctx, state, () => disposed);
  const { runScan, syncAutoRefreshTimer, dispose: disposeScan } = createScanPlan({
    ctx, doc, root, state, isDisposed: () => disposed, renderHeader, renderBody,
  });
  const renderRadarSection = createRadar({ doc, state, renderSessionPill, copyTextWithFallback });
  const { renderReposContainerInto, renderFilterBar } = createWorktreesView({
    doc, state, renderSessionPill, copyTextWithFallback, renderBody, bodyEl,
    requestStatus: repo => { void runScan({ keys: repo.queryKeys }); },
    retryRepository: keys => { void runScan({ keys, retry: true }); },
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
    const existing = appEl.querySelector(".wt-toast");
    if (existing) existing.remove();
    if (!state.toast) return;
    const toneCls = state.toast.tone === "danger"
      ? " is-danger"
      : (state.toast.tone === "success" ? " is-success" : "");
    appEl.append(el(doc, "div", {
      className: `wt-toast${toneCls}`,
      role: "status",
      "aria-live": "polite",
    }, [
      el(doc, "span", { text: state.toast.message }),
      el(doc, "button", {
        type: "button",
        className: "wt-btn wt-btn--ghost wt-btn--sm",
        text: "关闭",
        onClick: () => {
          state.toast = null;
          renderToast();
        },
      }),
    ]));
  }

  async function copyTextWithFallback(text, successMsg, fallbackTitle, copiedKey = "") {
    let copied = false;
    if (typeof ctx?.ui?.copyText === "function") {
      try {
        const res = await ctx.ui.copyText(text);
        copied = Boolean(res?.copied !== false);
      } catch {
        copied = false;
      }
    }

    if (!copied) {
      try {
        if (globalThis.navigator?.clipboard && typeof navigator.clipboard.writeText === "function") {
          await navigator.clipboard.writeText(text);
          copied = true;
        }
      } catch {
        copied = false;
      }
    }

    if (!copied) {
      try {
        const ta = doc.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        ta.style.left = "-9999px";
        doc.body.append(ta);
        ta.focus();
        ta.select();
        copied = typeof doc.execCommand === "function" && doc.execCommand("copy");
        ta.remove();
      } catch {
        copied = false;
      }
    }

    if (disposed) return;

    if (copied) {
      state.copyFallbackTitle = "";
      state.copyFallbackText = "";
      if (copiedKey) {
        state.copiedPathKey = copiedKey;
        if (copiedResetTimer) clearTimeout(copiedResetTimer);
        copiedResetTimer = setTimeout(() => {
          copiedResetTimer = null;
          if (disposed) return;
          state.copiedPathKey = "";
          renderBody();
        }, 1600);
      }
      showToast(successMsg, "success");
    } else {
      state.copyFallbackTitle = fallbackTitle;
      state.copyFallbackText = text;
      showToast("沙箱剪贴板受限，已在上方展开可复制内容", "info");
    }
    renderBody();
  }

  async function downloadMarkdownReport() {
    const md = buildMarkdownReport(state);
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const filename = `worktree-conflict-report-${stamp}.md`;
    if (typeof ctx?.ui?.exportTextFile !== "function") {
      state.copyFallbackTitle = "只读检查报告 Markdown";
      state.copyFallbackText = md;
      showToast("当前宿主未提供受控文件导出，已展开 Markdown 供手动复制", "info");
      renderBody();
      return;
    }
    try {
      const res = await ctx.ui.exportTextFile({
        filename,
        content: md,
        mimeType: "text/markdown",
      });
      if (disposed) return;
      if (res && res.exported === false) {
        throw Object.assign(new Error("宿主未确认文件导出成功"), { code: res.cancelled ? "EXPORT_CANCELLED" : "" });
      }
      state.copyFallbackTitle = "";
      state.copyFallbackText = "";
      showToast(res?.saved === true
        ? `报告已提交宿主保存：${res?.filename || filename}`
        : `已请求下载报告：${res?.filename || filename}`, "success");
    } catch (err) {
      if (disposed) return;
      if (err?.name === "AbortError" || err?.code === "EXPORT_CANCELLED" || err?.code === "USER_CANCELLED") {
        showToast("已取消导出报告文件。", "info");
        return;
      }
      state.copyFallbackTitle = "只读检查报告 Markdown";
      state.copyFallbackText = md;
      showToast(`导出文件受限，已展开 Markdown 供手动复制：${errorMessage(err)}`, "danger");
      renderBody();
    }
  }

  async function openSessionById(sessionId) {
    const sid = String(sessionId || "").trim();
    if (!sid || state.openingSessionId) return;
    state.openingSessionId = sid;
    renderBody();
    try {
      if (typeof ctx?.sessions?.open === "function") {
        await ctx.sessions.open(sid);
      } else {
        throw new Error("当前宿主未暴露会话跳转能力");
      }
      showToast("已跳转到目标会话", "success");
    } catch (err) {
      showToast(`打开会话失败：${errorMessage(err)}`, "danger");
    } finally {
      if (!disposed) {
        state.openingSessionId = "";
        renderBody();
      }
    }
  }

  async function addWatchedPath(rawInput) {
    const cleaned = String(rawInput || "").trim();
    if (!cleaned) {
      state.watchInputError = "请输入本地 Git 仓库的绝对路径";
      renderHeader();
      renderBody();
      return;
    }
    if (!isAbsolutePath(cleaned)) {
      state.watchInputError = "请输入完整绝对路径（例如 /Users/.../repo 或 C:\\repo，不支持相对路径或 ~）";
      renderHeader();
      renderBody();
      return;
    }
    const key = normalizePathKey(cleaned);
    if (state.watchedPaths.some(p => normalizePathKey(p) === key)) {
      state.watchInputError = "该路径已在额外关注列表中";
      renderHeader();
      renderBody();
      return;
    }
    if (state.watchedPaths.length >= MAX_WATCHED_PATHS) {
      state.watchInputError = `最多支持添加 ${MAX_WATCHED_PATHS} 个额外关注路径`;
      renderHeader();
      renderBody();
      return;
    }

    state.watchInput = "";
    state.watchInputError = "";
    state.watchedPaths = [...state.watchedPaths, cleaned];
    await persistPreferences();
    showToast("已添加关注路径，正在巡检工作树…", "info");
    void runScan({ silent: false });
  }

  async function removeWatchedPath(targetPath) {
    const targetKey = normalizePathKey(targetPath);
    state.watchedPaths = state.watchedPaths.filter(p => normalizePathKey(p) !== targetKey);
    await persistPreferences();
    showToast("已移除关注路径", "info");
    void runScan({ silent: false });
  }

  function renderSessionPill(sessionRef, extraLabel = "") {
    const sid = sessionRef.id;
    const isOpening = state.openingSessionId === sid;
    const dotCls = sessionRef.pendingInteraction
      ? "wt-session-dot is-pending"
      : (sessionRef.busy ? "wt-session-dot is-busy" : "wt-session-dot");
    const display = sessionDisplayTitle(sessionRef);
    const labelText = extraLabel ? `${display} · ${extraLabel}` : display;

    return el(doc, "button", {
      type: "button",
      className: `wt-session-pill${sessionRef.isCurrent ? " is-current" : ""}`,
      disabled: isOpening,
      title: `点击跳转到会话「${display}」(${sid})${sessionRef.worktree ? `\n工作树：${sessionRef.worktree}` : ""}`,
      onClick: () => { void openSessionById(sid); },
    }, [
      el(doc, "span", { className: dotCls }),
      el(doc, "span", { className: "wt-session-pill-label", text: isOpening ? "正在跳转…" : labelText }),
      sessionRef.isCurrent ? el(doc, "span", { className: "wt-badge wt-badge--accent", text: "当前" }) : null,
      createIcon(doc, "externalLink", 11),
    ]);
  }

  function renderHeader() {
    if (disposed) return;

    const titleRow = el(doc, "div", { className: "wt-title-row" }, [
      el(doc, "div", { className: "wt-title-group" }, [
        el(doc, "span", { className: "wt-title-icon" }, [createIcon(doc, "gitFork", 14)]),
        el(doc, "h2", { className: "wt-title", text: "分支冲突" }),

      ]),
      el(doc, "button", {
        type: "button",
        className: `wt-btn wt-btn--sm${state.watchDrawerOpen ? " wt-btn--primary" : ""}`,
        title: "添加或管理额外关注的 Git 仓库绝对路径",
        onClick: () => {
          state.watchDrawerOpen = !state.watchDrawerOpen;
          state.watchInputError = "";
          renderHeader();
        },
      }, [
        createIcon(doc, "folderPlus", 13),
        el(doc, "span", {
          className: "wt-num",
          text: state.watchedPaths.length > 0 ? `关注路径 (${state.watchedPaths.length})` : "关注路径",
        }),
      ]),
    ]);

    const toolbar = el(doc, "div", { className: "wt-toolbar" }, [
      el(doc, "div", { className: "wt-toolbar-group" }, [
        el(doc, "button", {
          type: "button",
          className: "wt-btn wt-btn--sm",
          disabled: state.loading || state.refreshing,
          title: "立即执行只读 Git 工作树与跨会话冲突巡检",
          onClick: () => { void runScan({ force: true }); },
        }, [
          createIcon(doc, "refresh", 13, state.refreshing || state.loading ? "wt-spin" : ""),
          el(doc, "span", { text: state.refreshing ? "巡检中…" : "立即刷新" }),
        ]),
        el(doc, "button", {
          type: "button",
          role: "switch",
          "aria-checked": state.autoRefresh ? "true" : "false",
          className: `wt-switch${state.autoRefresh ? " is-on" : ""}`,
          title: "可见时根据会话活动和缓存有效期更新",
          onClick: () => {
            state.autoRefresh = !state.autoRefresh;
            syncAutoRefreshTimer();
            if (state.autoRefresh) void runScan({ silent: true });
            void persistPreferences();
            showToast(state.autoRefresh ? "已开启自动刷新" : "已暂停自动刷新", "info");
            renderHeader();
          },
        }, [
          el(doc, "span", { className: "wt-switch-track" }, [
            el(doc, "span", { className: "wt-switch-thumb" }),
          ]),
          el(doc, "span", { text: "自动刷新" }),
        ]),
      ]),
      el(doc, "div", { className: "wt-toolbar-group" }, [
        el(doc, "button", {
          type: "button",
          className: "wt-btn wt-btn--sm",
          disabled: state.loading && state.lastRefreshedAt === 0,
          title: "复制只读检查报告 Markdown 到剪贴板",
          onClick: () => {
            const md = buildMarkdownReport(state);
            void copyTextWithFallback(md, "已复制只读检查报告 Markdown", "只读检查报告 Markdown");
          },
        }, [
          createIcon(doc, "copy", 12),
          el(doc, "span", { text: "复制报告" }),
        ]),
        el(doc, "button", {
          type: "button",
          className: "wt-btn wt-btn--sm",
          disabled: state.loading && state.lastRefreshedAt === 0,
          title: "导出只读检查报告 .md 文件",
          onClick: () => { downloadMarkdownReport(); },
        }, [
          createIcon(doc, "download", 12),
          el(doc, "span", { text: "导出 .md" }),
        ]),
      ]),
    ]);

    const metaLeftParts = state.scanProgress
      ? [state.scanProgress]
      : [`上次检查 ${formatClockTime(state.lastRefreshedAt)}`, coverageSummary(state.stats)];

    const metaRow = el(doc, "div", { className: "wt-meta-strip" }, [
      el(doc, "span", { className: "wt-num", role: "status", text: metaLeftParts.join(" · ") }),
      state.archivedCount > 0
        ? el(doc, "button", {
          type: "button",
          className: "wt-btn wt-btn--ghost wt-btn--sm",
          text: state.includeArchived
            ? `已含归档会话 (${state.archivedCount})`
            : `包含已归档会话 (${state.archivedCount})`,
          onClick: () => {
            state.includeArchived = !state.includeArchived;
            void persistPreferences();
            void runScan({ silent: false });
          },
        })
        : null,
    ]);

    const content = [titleRow, el(doc, "p", { className: "wt-state-desc", text: "看看哪两个对话正在改同一份文件" }), toolbar, metaRow];
    if (state.watchDrawerOpen) {
      const watchInputEl = el(doc, "input", {
        type: "text",
        className: "wt-input wt-mono wt-watch-input",
        placeholder: "输入额外关注的 Git 仓库绝对路径，如 /Users/you/repo",
        value: state.watchInput,
        onInput: evt => {
          state.watchInput = evt.target.value;
          if (state.watchInputError) {
            state.watchInputError = "";
            const hintNode = headerSlot.querySelector(".wt-watch-hint");
            if (hintNode) {
              hintNode.className = "wt-watch-hint";
              hintNode.textContent = "路径将保存在本地插件存储中，仅作只读 git status / worktree list 检查。";
            }
          }
        },
        onKeydown: evt => {
          if (evt.key === "Enter" && !evt.isComposing) {
            evt.preventDefault();
            void addWatchedPath(state.watchInput);
          }
        },
      });

      const drawer = el(doc, "div", { className: "wt-watch-drawer" }, [
        el(doc, "div", { className: "wt-watch-form" }, [
          watchInputEl,
          el(doc, "button", {
            type: "button",
            className: "wt-btn wt-btn--primary wt-btn--sm",
            text: "添加",
            onClick: () => { void addWatchedPath(state.watchInput); },
          }),
        ]),
        el(doc, "p", {
          className: `wt-watch-hint${state.watchInputError ? " is-error" : ""}`,
          text: state.watchInputError || "路径将保存在本地插件存储中，仅作只读 git status / worktree list 检查。",
        }),
        state.watchedStatuses.length > 0
          ? el(doc, "div", { className: "wt-watch-list" }, state.watchedStatuses.map(ws => {
            const subCls = ws.status === "error"
              ? "wt-watch-item-sub is-danger"
              : (ws.status === "non-git" ? "wt-watch-item-sub is-warning" : "wt-watch-item-sub");
            return el(doc, "div", { className: "wt-watch-item" }, [
              el(doc, "div", { className: "wt-watch-item-info" }, [
                el(doc, "span", { className: "wt-watch-item-path", text: ws.path, title: ws.path }),
                el(doc, "span", { className: subCls, text: ws.detail }),
              ]),
              el(doc, "button", {
                type: "button",
                className: "wt-btn wt-btn--ghost wt-btn--icon",
                title: "移除此关注路径",
                "aria-label": `移除关注路径 ${ws.path}`,
                onClick: () => { void removeWatchedPath(ws.path); },
              }, [createIcon(doc, "trash", 13)]),
            ]);
          }))
          : null,
      ]);

      content.push(drawer);
    }
    patchChildren(headerSlot, content);
  }
  function renderCopyFallbackBox() {
    if (!state.copyFallbackText) return null;
    const ta = el(doc, "textarea", {
      className: "wt-fallback-textarea",
      readOnly: true,
      value: state.copyFallbackText,
      "aria-label": state.copyFallbackTitle || "可复制内容",
    });
    return el(doc, "div", { className: "wt-fallback-box" }, [
      el(doc, "div", { className: "wt-fallback-head" }, [
        el(doc, "span", { text: `${state.copyFallbackTitle || "待复制内容"}（请按 ⌘C / Ctrl+C 手动复制）` }),
        el(doc, "button", {
          type: "button",
          className: "wt-btn wt-btn--ghost wt-btn--sm",
          text: "关闭",
          onClick: () => {
            state.copyFallbackTitle = "";
            state.copyFallbackText = "";
            renderBody();
          },
        }),
      ]),
      ta,
    ]);
  }

  function renderErrorBanners() {
    const nodes = [];
    if (state.coreError) {
      nodes.push(el(doc, "div", { className: "wt-banner is-danger" }, [
        el(doc, "div", { className: "wt-banner-body" }, [
          el(doc, "span", { text: state.coreError }),
        ]),
        el(doc, "button", {
          type: "button",
          className: "wt-btn wt-btn--sm",
          text: "重试",
          onClick: () => { void runScan({ force: true }); },
        }),
      ]));
    }
    if (state.conflictsError) {
      nodes.push(el(doc, "div", { className: "wt-banner is-warning" }, [
        el(doc, "div", { className: "wt-banner-body" }, [
          el(doc, "span", { text: `跨会话冲突分析部分受限（已降级展示各仓库工作树）：${state.conflictsError}` }),
        ]),
        el(doc, "button", {
          type: "button",
          className: "wt-btn wt-btn--sm",
          text: "重试",
          onClick: () => { void runScan({ force: true }); },
        }),
      ]));
    }
    if (state.pathErrors.some(error => !error.repoKey)) {
      nodes.push(el(doc, "div", { className: "wt-banner is-warning" }, [
        el(doc, "div", { className: "wt-banner-body" }, [
          el(doc, "strong", { text: "有路径未能完整检查" }),
          ...state.pathErrors.filter(pe => !pe.repoKey).map(pe => el(doc, "div", {
            className: "wt-conflict-wt-row",
          }, [
            el(doc, "span", {
              className: "wt-mono",
              text: `${pe.path} — ${pe.message}${pe.code ? ` [${pe.code}]` : ""}`,
            }),
            pe.queryKey ? el(doc, "button", {
              type: "button", className: "wt-btn wt-btn--ghost wt-btn--sm", text: "重试该路径",
              onClick: () => { void runScan({ keys: [pe.queryKey], retry: true }); },
            }) : null,
            pe.watchedPath
              ? el(doc, "button", {
                type: "button",
                className: "wt-btn wt-btn--ghost wt-btn--sm",
                text: "移除关注",
                onClick: () => { void removeWatchedPath(pe.watchedPath); },
              })
              : null,
          ])),
        ]),
      ]));
    }
    return nodes;
  }

  function renderBody() {
    if (disposed) return;
    const wrap = el(doc, "div", { className: "wt-content-wrap" });

    if (state.loading && state.lastRefreshedAt === 0) {
      wrap.append(el(doc, "div", { className: "wt-state-box" }, [
        el(doc, "span", { className: "wt-state-icon" }, [createIcon(doc, "refresh", 18, "wt-spin")]),
        el(doc, "p", { className: "wt-state-title", text: "正在检查各对话改过的文件…" }),
        el(doc, "p", { className: "wt-state-desc", text: "正在确认哪些会话与 Git 仓库可以检查。" }),
      ]));
      patchChildren(bodyEl, [wrap]);
      return;
    }

    if (state.coreOffline) {
      wrap.append(el(doc, "div", { className: "wt-state-box" }, [
        el(doc, "span", { className: "wt-state-icon is-danger" }, [createIcon(doc, "alertOctagon", 18)]),
        el(doc, "p", { className: "wt-state-title", text: "核心服务暂不可用" }),
        el(doc, "p", { className: "wt-state-desc", text: state.coreError || "无法连接到本地 KimiCode+ 核心，请确认核心服务运行后重试。" }),
        el(doc, "button", {
          type: "button",
          className: "wt-btn wt-btn--primary wt-btn--sm",
          text: "重新连接并巡检",
          onClick: () => { void runScan({ silent: false }); },
        }),
      ]));
      patchChildren(bodyEl, [wrap]);
      return;
    }

    const fallbackBox = renderCopyFallbackBox();
    if (fallbackBox) wrap.append(fallbackBox);

    for (const banner of renderErrorBanners()) {
      wrap.append(banner);
    }

    if (state.repos.length === 0) {
      if (isCoverageLimited(state)) {
        wrap.append(renderRadarSection());
      }
      const emptyInput = el(doc, "input", {
        type: "text",
        className: "wt-input wt-mono",
        placeholder: "输入本地 Git 仓库绝对路径，如 /Users/you/project",
        value: state.watchInput,
        onInput: evt => {
          state.watchInput = evt.target.value;
          state.watchInputError = "";
        },
        onKeydown: evt => {
          if (evt.key === "Enter" && !evt.isComposing) {
            evt.preventDefault();
            void addWatchedPath(state.watchInput);
          }
        },
      });

      const emptyDesc = state.stats.scannedSessionCount > 0
        ? `当前 ${state.stats.scannedSessionCount} 个对话目录里还没有检测到 Git 代码仓库；也可以在下方手动添加想监控的项目路径。`
        : "多开对话改同一个 Git 项目时，这里会自动提醒冲突文件；也可以在下方先手动添加想监控的项目路径。";

      wrap.append(el(doc, "div", { className: "wt-state-box" }, [
        el(doc, "span", { className: "wt-state-icon" }, [createIcon(doc, "gitFork", 18)]),
        el(doc, "p", { className: "wt-state-title", text: "还没有检测到可检查的 Git 项目" }),
        el(doc, "p", { className: "wt-state-desc", text: emptyDesc }),
        el(doc, "div", { className: "wt-watch-form wt-empty-form" }, [
          emptyInput,
          el(doc, "button", {
            type: "button",
            className: "wt-btn wt-btn--primary wt-btn--sm",
            text: "添加关注",
            onClick: () => { void addWatchedPath(state.watchInput); },
          }),
        ]),
        state.watchInputError
          ? el(doc, "p", { className: "wt-watch-hint is-error", text: state.watchInputError })
          : null,
      ]));
      patchChildren(bodyEl, [wrap]);
      return;
    }

    wrap.append(renderRadarSection());
    wrap.append(renderFilterBar());

    const reposListEl = el(doc, "div", { className: "wt-repos-list" });
    renderReposContainerInto(reposListEl);
    wrap.append(reposListEl);

    patchChildren(bodyEl, [wrap]);
  }

  renderHeader();
  renderBody();

  void loadPreferences().then(() => {
    if (disposed) return;
    syncAutoRefreshTimer();
    renderHeader();
    return runScan({ silent: false });
  });
  function cleanup() {
    if (disposed) return;
    disposed = true;
    disposeScan();
    clearTimeout(toastTimer);
    clearTimeout(copiedResetTimer);
    themeSub?.dispose?.();
    styleEl.remove();
    root.replaceChildren();
  }
  if (ctx && typeof ctx.onDispose === "function") {
    ctx.onDispose(cleanup);
  }

  return cleanup;
}

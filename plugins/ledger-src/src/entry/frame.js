import STYLES from "../styles/ledger.css";
import { errorText, finiteInt, parseTimestampMs } from "../model/format.js";
import { buildExportReport } from "../model/export-format.js";
import { createLedgerStore } from "../state/store.js";
import { mergeLedger } from "../state/merge.js";
import { reconcileSelection } from "../state/selection.js";
import { createSnapshotService } from "../services/snapshots.js";
import { createHistoryService } from "../services/history.js";
import { el } from "../ui/dom.js";
import { renderHeader } from "../ui/onboarding.js";
import { renderSummaryCards, renderTabs, renderCommandsTab, renderClaimsTab } from "../ui/evidence-view.js";
import { createExportView, renderSnapshotsTab } from "../ui/export-view.js";

export { parseTimestampMs } from "../model/format.js";
export { analyzeShellExitAttribution, commandUsesWindowsNative } from "../model/shell-parser.js";
export { COMMAND_CATEGORIES, classifyCommand, parseMakeArguments } from "../model/command-classify.js";
export { extractExitCodeFromText, evaluateCommandVerdict } from "../model/verdict.js";
export { extractAndVerifyClaims, matchClaimAgainstCommands } from "../model/claims.js";
export { extractLedgerData, mergeLedger } from "../state/merge.js";
export { computeLedgerStats, buildExportReport, buildVerificationMarkdown, buildSelectedCommandsScript, buildSelectedCommandsExport } from "../model/export-format.js";
export { fitSnapshotToBudget, snapshotCountLabel, createSnapshotService } from "../services/snapshots.js";

const PLUGIN_ID = "kimicode-plus.ledger";
const EVENT_REFRESH_DEBOUNCE_MS = 1400;
export function mount(ctx, root) {
  let disposed = false;
  let loadSeq = 0;
  let toastTimer = null;
  let eventRefreshTimer = null;
  let sessionEventSub = null;
  let watchedSessionId = "";

  const state = createLedgerStore();
  const snapshots = createSnapshotService(ctx.storage);
  const history = createHistoryService(ctx);
  let pagingGeneration = 0;

  // Inject styles inside the sandbox iframe head.
  const styleEl = document.createElement("style");
  styleEl.setAttribute("data-ekl-style", PLUGIN_ID);
  styleEl.textContent = STYLES;
  document.head.appendChild(styleEl);

  const container = el("div", "ekl-root");
  const headerHost = el("div", "ekl-slot");
  const scroll = el("main", "ekl-scroll");
  const toastHost = el("div", "ekl-slot");
  const noticeHost = el("div", "ekl-slot");
  const summaryHost = el("div", "ekl-slot");
  const tabsHost = el("div", "ekl-slot");
  const bodyHost = el("div", "ekl-slot");
  const commands = {
    node: el("section", "ekl-slot"),
    toolbar: el("div", "ekl-slot"),
    list: el("div", "ekl-list"),
    footer: el("div", "ekl-slot"),
  };
  commands.node.append(commands.toolbar, commands.list, commands.footer);
  const commandList = { cards: new Map() };
  const exportOptions = { ctx, showToast, saveCurrentSnapshot };
  let exportView;
  let exportSession;
  let shownLedger;
  scroll.append(toastHost, noticeHost, summaryHost, tabsHost, bodyHost);
  container.append(headerHost, scroll);
  root.replaceChildren(container);

  const applyTheme = theme => {
    const scheme = theme?.scheme === "dark" ? "dark" : "light";
    root.dataset.ekdpScheme = scheme;
    root.dataset.colorScheme = scheme;
  };
  applyTheme(ctx.ui?.theme?.());
  const themeSub = ctx.ui?.onThemeChange?.(applyTheme);

  function showToast(text, tone = "info") {
    if (disposed) return;
    if (toastTimer) clearTimeout(toastTimer);
    state.toast = { text, tone };
    renderToast();
    toastTimer = setTimeout(() => {
      toastTimer = null;
      if (disposed) return;
      state.toast = null;
      renderToast();
    }, 3200);
  }

  function clearSessionSubscription() {
    if (sessionEventSub) {
      try { sessionEventSub.dispose(); } catch {}
      sessionEventSub = null;
    }
    watchedSessionId = "";
    if (eventRefreshTimer) {
      clearTimeout(eventRefreshTimer);
      eventRefreshTimer = null;
    }
  }

  function subscribeSelectedSession(sessionId) {
    if (!sessionId || sessionId === watchedSessionId) return;
    clearSessionSubscription();
    watchedSessionId = sessionId;
    try {
      sessionEventSub = ctx.events.on(`session:${sessionId}`, () => {
        if (disposed || state.selectedSessionId !== sessionId) return;
        if (eventRefreshTimer) clearTimeout(eventRefreshTimer);
        eventRefreshTimer = setTimeout(() => {
          eventRefreshTimer = null;
          if (!disposed && state.selectedSessionId === sessionId && !state.loadingSessionData) {
            void refreshCurrentSession({ preserveHistory: true, silent: true });
          }
        }, EVENT_REFRESH_DEBOUNCE_MS);
      });
    } catch {
      sessionEventSub = null;
    }
  }

  function rebuildLedgerAndSelection({ resetSelection = false } = {}) {
    const ledger = mergeLedger({ view: state.view, historyPages: state.historyPages }, state.ledger);
    reconcileSelection(state, ledger, resetSelection);
  }

  async function loadSnapshots() {
    try {
      const index = await snapshots.load();
      if (disposed) return;
      state.snapshots = index;
      state.snapshotsError = "";
    } catch (error) {
      if (disposed) return;
      state.snapshotsError = `读取快照失败（${errorText(error)}），可重试。`;
    }
    state.snapshotsLoaded = true;
    render();
  }

  async function saveCurrentSnapshot() {
    const ledger = state.ledger;
    if (!ledger) return;
    const now = Date.now();
    const report = buildExportReport({ ...state, exportedAt: now });
    try {
      const { index, payload } = await snapshots.save({ ...report,
        id: `snap-${now}-${Math.random().toString(36).slice(2, 12)}`,
        sessionId: ledger.session.id, sessionTitle: ledger.session.title, cwd: ledger.session.cwd,
        savedAt: now, hasMoreHistory: state.hasMoreHistory, totalCommands: ledger.commands.length,
      });
      if (disposed) return;
      state.snapshots = index;
      state.snapshotsLoaded = true;
      state.snapshotsError = "";
      render();
      showToast(`已存档 ${payload.retainedCount.commands} / 原共 ${payload.originalCount.commands} 条命令${payload.mode === "markdown_only" ? "，仅保留报告正文" : (payload.truncated ? "，部分内容已裁剪" : "")}`, "success");
    } catch (error) {
      showToast(`保存快照失败（${errorText(error)}），报告仍可复制或重试。`, "danger");
    }
  }

  async function openSnapshotDetail(id) {
    try {
      const detail = await snapshots.read(id);
      if (disposed || state.activeTab !== "snapshots") return;
      if (!detail || typeof detail !== "object") {
        showToast("未找到该快照详情，可能已被清理", "warning");
        return;
      }
      state.viewingSnapshot = detail;
      state.pendingDeleteSnapshotId = "";
      render();
    } catch (error) {
      showToast(`读取快照失败（${errorText(error)}），可重试。`, "danger");
    }
  }

  async function deleteSnapshot(id) {
    try {
      const index = await snapshots.remove(id);
      if (disposed) return;
      state.snapshots = index;
      if (state.viewingSnapshot?.id === id) state.viewingSnapshot = null;
      state.pendingDeleteSnapshotId = "";
      render();
      showToast("已删除该历史快照", "success");
    } catch (error) {
      showToast(`删除快照失败（${errorText(error)}），可重试。`, "danger");
    }
  }

  async function fetchSessionList() {
    state.loadingSessions = true;
    render();
    try {
      const [activeId, listRes] = await Promise.all([
        history.activeId().catch(() => ctx.activeSessionId?.() || ""),
        history.list(),
      ]);
      if (disposed) return;
      const rawItems = Array.isArray(listRes)
        ? listRes
        : (Array.isArray(listRes?.items) ? listRes.items : (Array.isArray(listRes?.sessions) ? listRes.sessions : []));
      state.sessions = rawItems
        .filter(item => item && typeof item === "object" && item.id)
        .sort((a, b) => parseTimestampMs(b.updated_at || b.updatedAt) - parseTimestampMs(a.updated_at || a.updatedAt));
      state.activeSessionId = typeof activeId === "string" ? activeId : "";

      if (!state.selectedSessionId) {
        if (state.activeSessionId && state.sessions.some(s => s.id === state.activeSessionId)) {
          state.selectedSessionId = state.activeSessionId;
        } else if (state.activeSessionId) {
          state.selectedSessionId = state.activeSessionId;
        } else if (state.sessions.length > 0) {
          state.selectedSessionId = state.sessions[0].id;
        }
      }
      state.loadingSessions = false;
      render();
    } catch (err) {
      if (disposed) return;
      state.loadingSessions = false;
      state.error = `读取会话列表失败：${errorText(err)}`;
      render();
    }
  }

  async function refreshCurrentSession({ preserveHistory = false, silent = false } = {}) {
    const sessionId = state.selectedSessionId;
    if (!sessionId) {
      state.view = null;
      state.historyPages = [];
      state.hasMoreHistory = false;
      state.nextBeforeOrdinal = null;
      state.ledger = null;
      render();
      return;
    }

    const seq = ++loadSeq;
    if (!preserveHistory) {
      pagingGeneration += 1;
      state.loadingMoreHistory = false;
    }
    if (!silent) {
      state.loadingSessionData = true;
      state.error = "";
      state.historyWarning = "";
      render();
    }

    try {
      const [viewResult, historyResult] = await Promise.allSettled([
        history.view(sessionId),
        history.page(sessionId),
      ]);
      if (disposed || seq !== loadSeq) return;

      if (viewResult.status === "rejected" && historyResult.status === "rejected") {
        throw viewResult.reason || historyResult.reason;
      }

      if (viewResult.status === "fulfilled") {
        state.view = viewResult.value;
      } else {
        state.view = {
          session: state.sessions.find(s => s.id === sessionId) || { id: sessionId, title: sessionId },
          messages: [],
        };
      }

      if (historyResult.status === "fulfilled" && historyResult.value) {
        const firstPage = historyResult.value;
        if (preserveHistory && state.historyPages.length > 1) {
          state.historyPages = [firstPage, ...state.historyPages.slice(1)];
        } else {
          state.historyPages = [firstPage];
          state.hasMoreHistory = Boolean(firstPage.hasMore);
          state.nextBeforeOrdinal = finiteInt(firstPage.nextBefore);
        }
        state.historyWarning = "";
      } else if (historyResult.status === "rejected") {
        if (!preserveHistory) {
          state.historyPages = [];
          state.hasMoreHistory = false;
          state.nextBeforeOrdinal = null;
        }
        state.historyWarning = `分页历史不可用（已仅展示当前视图）：${errorText(historyResult.reason)}`;
      }

      state.loadingSessionData = false;
      state.error = "";
      rebuildLedgerAndSelection({ resetSelection: !preserveHistory });
      subscribeSelectedSession(sessionId);
      render();
    } catch (err) {
      if (disposed || seq !== loadSeq) return;
      state.loadingSessionData = false;
      state.error = `读取会话记录失败：${errorText(err)}`;
      render();
    }
  }

  async function loadOlderHistory() {
    if (state.loadingMoreHistory || !state.selectedSessionId || !state.hasMoreHistory) return;
    const beforeOrdinal = state.nextBeforeOrdinal;
    if (beforeOrdinal === null || beforeOrdinal <= 0) {
      state.hasMoreHistory = false;
      render();
      return;
    }
    const targetSessionId = state.selectedSessionId;
    const generation = pagingGeneration;
    state.loadingMoreHistory = true;
    render();
    try {
      const page = await history.page(targetSessionId, beforeOrdinal);
      if (disposed || generation !== pagingGeneration || state.selectedSessionId !== targetSessionId) return;

      const nextOrd = finiteInt(page?.nextBefore);
      const advanced = nextOrd !== null && nextOrd < beforeOrdinal;
      if (page && ((Array.isArray(page.messages) && page.messages.length > 0) || (Array.isArray(page.turns) && page.turns.length > 0))) {
        state.historyPages = [...state.historyPages, page];
      }
      state.hasMoreHistory = Boolean(page?.hasMore && advanced);
      state.nextBeforeOrdinal = advanced ? nextOrd : null;
      state.loadingMoreHistory = false;
      rebuildLedgerAndSelection({ resetSelection: false });
      render();
      showToast(`已载入更早历史（累计 ${state.ledger?.messageCount || 0} 条消息）`, "success");
    } catch (err) {
      if (disposed || generation !== pagingGeneration) return;
      state.loadingMoreHistory = false;
      render();
      showToast(`载入更早历史失败：${errorText(err)}`, "danger");
    }
  }

  async function switchToSession(sessionId) {
    if (!sessionId || sessionId === state.selectedSessionId) return;
    state.selectedSessionId = sessionId;
    state.view = null;
    state.historyPages = [];
    state.hasMoreHistory = false;
    state.nextBeforeOrdinal = null;
    state.ledger = null;
    commandList.cards = new Map();
    commands.list.replaceChildren();
    exportView = null;
    state.expandedCommandIds.clear();
    state.userTouchedSelection = false;
    state.viewingSnapshot = null;
    clearSessionSubscription();
    await refreshCurrentSession({ preserveHistory: false });
  }

  async function followActiveSession() {
    try {
      const latest = await history.activeId();
      if (disposed) return;
      state.activeSessionId = typeof latest === "string" ? latest : "";
      if (!state.activeSessionId) {
        showToast("当前宿主没有活跃会话", "warning");
        return;
      }
      if (state.activeSessionId !== state.selectedSessionId) {
        await switchToSession(state.activeSessionId);
      } else {
        await refreshCurrentSession({ preserveHistory: false });
      }
    } catch (err) {
      showToast(`获取当前会话失败：${errorText(err)}`, "danger");
    }
  }

  async function openSelectedSessionInHost() {
    if (!state.selectedSessionId) return;
    try {
      if (typeof ctx?.sessions?.open === "function") {
        await ctx.sessions.open(state.selectedSessionId);
      } else {
        throw new Error("当前宿主未暴露会话跳转能力");
      }
      showToast("已跳转到对应会话", "success");
    } catch (err) {
      showToast(`打开会话失败：${errorText(err)}`, "warning");
    }
  }

  function renderToast() {
    const toast = state.toast;
    if (!toast) {
      toastHost.replaceChildren();
      return;
    }
    const box = el("div", `ekl-toast ekl-toast--${toast.tone}`, toast.text);
    box.setAttribute("role", "status");
    toastHost.replaceChildren(box);
  }

  function updateExportCount() {
    const badge = tabsHost.querySelector("[data-export-count]");
    if (badge) badge.textContent = String(state.selectedCommandIds.size);
  }

  function render() {
    if (disposed) return;
    const previousScroll = scroll.scrollTop;
    headerHost.replaceChildren(renderHeader(state, { followActiveSession, openSelectedSessionInHost, fetchSessionList, refreshCurrentSession, switchToSession }));
    const notices = [];
    if (state.error) {
      const errBox = el("div", "ekl-toast ekl-toast--danger");
      errBox.appendChild(el("span", "", state.error));
      const retryBtn = el("button", "ekl-btn ekl-btn--xs", "重试");
      retryBtn.type = "button";
      retryBtn.addEventListener("click", () => {
        void fetchSessionList().then(() => refreshCurrentSession({ preserveHistory: true }));
      });
      errBox.appendChild(retryBtn);
      notices.push(errBox);
    }
    if (state.historyWarning) notices.push(el("div", "ekl-toast ekl-toast--warning", state.historyWarning));
    noticeHost.replaceChildren(...notices);
    if (shownLedger !== state.ledger) {
      shownLedger = state.ledger;
      summaryHost.replaceChildren(...(state.ledger ? [renderSummaryCards(state.ledger.stats)] : []));
    }
    tabsHost.replaceChildren(renderTabs(state.ledger?.stats, state, render));

    let content;
    if (state.activeTab === "snapshots") {
      const ref = state.viewingSnapshot;
      if (ref && bodyHost.firstElementChild?.dataset.snapshotId === ref.id) return;
      const panel = el("section", "ekl-slot");
      if (ref) panel.dataset.snapshotId = ref.id;
      panel.appendChild(renderSnapshotsTab(state, { ctx, render, showToast, saveCurrentSnapshot, openSnapshotDetail, deleteSnapshot, loadSnapshots }));
      content = panel;
    } else if (!state.ledger) {
      content = el("div", "ekl-empty");
      content.appendChild(el("div", "ekl-empty-title", state.loadingSessionData ? "正在读取会话命令与声明…" : "选一个对话开始核对"));
    } else if (state.activeTab === "commands") {
      renderCommandsTab(state.ledger, state, { ctx, showToast, render, loadOlderHistory, updateExportCount }, commands, commandList);
      content = commands.node;
    } else if (state.activeTab === "claims") {
      content = renderClaimsTab(state.ledger, state, { render });
    } else {
      if (!exportView || exportSession !== state.selectedSessionId) {
        exportView = createExportView(exportOptions);
        exportSession = state.selectedSessionId;
      }
      content = exportView.node;
      exportView.update(state);
    }
    if (bodyHost.firstElementChild !== content) bodyHost.replaceChildren(content);
    if (scroll.scrollTop !== previousScroll) scroll.scrollTop = previousScroll;
  }

  function cleanup() {
    if (disposed) return;
    disposed = true;
    clearSessionSubscription();
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    if (themeSub && typeof themeSub.dispose === "function") {
      try { themeSub.dispose(); } catch {}
    }
    try { styleEl.remove(); } catch {}
    root.replaceChildren();
  }

  ctx.onDispose(cleanup);

  render();
  void loadSnapshots();
  void fetchSessionList().then(() => {
    if (!disposed && state.selectedSessionId) {
      return refreshCurrentSession({ preserveHistory: false });
    }
  });

  return cleanup;
}

import { createTimelineCache } from "../model/timeline.js";
import { createProbeRunner } from "../services/probe.js";
import { createProbeHistory } from "./history.js";
import { createClusterCache } from "../model/clusters.js";
import { createServerMatcher, isCoreDisconnectedError, normalizeToolItem, normalizeMcpServer, safeRedactText, probeStorageKey, truncate, formatLatency } from "../model/normalize.js";

const ACTIVE_SESSION_POLL_MS = 6000;
const EVENT_DEBOUNCE_MS = 1200;
const HISTORY_PAGE_SIZE = 100;

export function createController({ ctx, doc, root, state, isDisposed, render, renderProbeUpdate, showToast }) {
  const redactor = ctx.redact;
  const safeError = err => safeRedactText(redactor, err?.message || err);
  let intersectsViewport = typeof IntersectionObserver !== "function";
  const isVisible = () => intersectsViewport && doc.visibilityState !== "hidden";
  const timeline = createTimelineCache(redactor);
  const cluster = createClusterCache();
  const history = createProbeHistory(ctx.storage, redactor, error => {
    if (isDisposed()) return;
    state.probeStorageError = error ? safeError(error) : "";
    renderProbeUpdate();
  });
  const probes = createProbeRunner({ request: (...args) => ctx.core.request(...args), redactor });
  state.probeHistory = history.records;
  state.probingServers = probes.pending;
  let serverKey = "";
  let matchServer = createServerMatcher();
  let historySession = "";
  let historyRequest = 0;
  let loadSeq = 0;
  let sessionEventSub = null;
  let subscribedSessionId = "";
  let activePollTimer = null;
  let eventDebounceTimer = null;
  function updateSessionSubscription(sessionId) {
    const nextId = String(sessionId || "").trim();
    if (nextId === subscribedSessionId) return;
    if (sessionEventSub) {
      try { sessionEventSub.dispose(); } catch {}
      sessionEventSub = null;
    }
    subscribedSessionId = "";
    if (!nextId || isDisposed() || !ctx?.events?.on) return;
    try {
      subscribedSessionId = nextId;
      sessionEventSub = ctx.events.on(`session:${nextId}`, () => {
        if (isDisposed() || doc.visibilityState === "hidden" || !intersectsViewport) return;
        if (eventDebounceTimer) clearTimeout(eventDebounceTimer);
        eventDebounceTimer = setTimeout(() => {
          eventDebounceTimer = null;
          if (!isDisposed() && doc.visibilityState !== "hidden" && intersectsViewport && state.selectedSessionId === nextId) {
            void refreshDiagnostics({ silent: true });
          }
        }, EVENT_DEBOUNCE_MS);
      });
    } catch {
      subscribedSessionId = "";
    }
  }

  function recomputeClusters() {
    state.clusters = cluster(timeline(state.sessionView, state.historyPages, matchServer));
  }

  function resolveSelectedSessionMeta() {
    return state.sessions.find(s => s.id === state.selectedSessionId) || state.sessionView?.session || null;
  }

  function extractSessionCwd(sessionObj, viewObj) {
    const candidates = [
      viewObj?.session?.cwd,
      viewObj?.session?.workspace_root,
      sessionObj?.cwd,
      sessionObj?.workspace_root,
      sessionObj?.workspaceRoot,
    ];
    for (const c of candidates) {
      if (typeof c === "string" && c.trim()) return c.trim();
    }
    return "";
  }

  async function refreshDiagnostics(opts = {}) {
    const seq = ++loadSeq;
    const isInitial = !opts.silent && !state.sessionView && state.mcpServers.length === 0 && state.sessions.length === 0;
    if (isInitial) {
      state.loading = true;
    } else if (!opts.silent) {
      state.refreshing = true;
    }
    state.coreOffline = false;
    state.coreError = "";
    render();

    try {
      const [activeRes, sessionsRes] = await Promise.allSettled([
        typeof ctx.getActiveSessionId === "function"
          ? ctx.getActiveSessionId()
          : Promise.resolve(typeof ctx.activeSessionId === "function" ? ctx.activeSessionId() : ""),
        ctx.core.request("sessions.list", {}),
      ]);

      if (isDisposed() || seq !== loadSeq) return;

      const activeId = activeRes.status === "fulfilled" && typeof activeRes.value === "string"
        ? activeRes.value.trim()
        : (typeof ctx.activeSessionId === "function" ? String(ctx.activeSessionId() || "").trim() : "");
      state.activeSessionId = activeId;

      if (sessionsRes.status === "rejected") {
        const err = sessionsRes.reason;
        if (isCoreDisconnectedError(err)) {
          state.coreOffline = true;
          state.coreError = safeError(err);
          state.loading = false;
          state.refreshing = false;
          render();
          return;
        }
        state.sessionError = safeError(err);
      } else {
        const payload = sessionsRes.value;
        const list = Array.isArray(payload?.items)
          ? payload.items
          : (Array.isArray(payload) ? payload : []);
        state.sessions = list.filter(s => s && typeof s === "object" && s.id);
      }

      if (opts.forceSessionId) {
        state.selectedSessionId = opts.forceSessionId;
      } else if (state.followActiveSession && activeId) {
        state.selectedSessionId = activeId;
      } else if (!state.selectedSessionId) {
        state.selectedSessionId = activeId || (state.sessions[0]?.id || "");
      } else if (
        state.sessions.length > 0
        && !state.sessions.some(s => s.id === state.selectedSessionId)
        && state.selectedSessionId !== activeId
      ) {
        state.selectedSessionId = activeId || state.sessions[0].id;
      }

      const sid = state.selectedSessionId;
      updateSessionSubscription(sid);
      if (historySession !== sid) {
        historySession = sid;
        historyRequest += 1;
        state.loadingMoreHistory = false;
        state.historyPages = [];
        state.historyHasMore = false;
        state.historyNextBefore = null;
        state.expandedRetries.clear();
        state.expandedRootDetails.clear();
        state.expandedRetryOutputs.clear();
      }

      let viewData = null;
      let historyPage = null;
      state.sessionError = "";

      if (sid) {
        const [viewRes, histRes] = await Promise.allSettled([
          ctx.core.request("sessions.view", { id: sid }),
          ctx.core.request("sessions.history", { id: sid, pageSize: HISTORY_PAGE_SIZE, beforeOrdinal: 0, agentId: "main" }),
        ]);

        if (isDisposed() || seq !== loadSeq) return;

        if (viewRes.status === "fulfilled") {
          viewData = viewRes.value;
        } else {
          if (isCoreDisconnectedError(viewRes.reason)) {
            state.coreOffline = true;
            state.coreError = safeError(viewRes.reason);
            state.loading = false;
            state.refreshing = false;
            render();
            return;
          }
          state.sessionError = `读取会话视图失败：${safeError(viewRes.reason)}`;
        }

        if (histRes.status === "fulfilled" && histRes.value) {
          historyPage = histRes.value;
        } else if (histRes.status === "rejected") {
          state.sessionError = `读取会话历史失败：${safeError(histRes.reason)}`;
        }
      }

      state.sessionView = viewData;
      if (historyPage) {
        const [previous, ...older] = state.historyPages;
        if (older.length > 0) {
          const bridge = previous.nextBefore !== historyPage.nextBefore ? [previous] : [];
          state.historyPages = [historyPage, ...bridge, ...older];
        } else {
          state.historyPages = [historyPage];
          state.historyHasMore = Boolean(historyPage.hasMore && historyPage.nextBefore);
          state.historyNextBefore = historyPage.nextBefore ?? null;
        }
      }

      const selectedMeta = resolveSelectedSessionMeta();
      const cwd = extractSessionCwd(selectedMeta, viewData);
      state.cwd = cwd;

      const mcpParams = cwd ? { cwd } : {};
      const toolsParams = sid ? { sessionId: sid } : {};

      const [mcpRes, toolsRes] = await Promise.allSettled([
        ctx.core.request("mcp.servers", mcpParams),
        ctx.core.request("tools.list", toolsParams),
      ]);

      if (isDisposed() || seq !== loadSeq) return;

      if (mcpRes.status === "rejected" && toolsRes.status === "rejected" && isCoreDisconnectedError(mcpRes.reason)) {
        state.coreOffline = true;
        state.coreError = safeError(mcpRes.reason);
        state.loading = false;
        state.refreshing = false;
        render();
        return;
      }

      const rawServers = mcpRes.status === "fulfilled"
        ? (Array.isArray(mcpRes.value?.servers)
          ? mcpRes.value.servers
          : (Array.isArray(mcpRes.value?.items)
            ? mcpRes.value.items
            : (Array.isArray(mcpRes.value) ? mcpRes.value : [])))
        : [];
      state.mcpError = mcpRes.status === "rejected" ? safeError(mcpRes.reason) : "";

      const rawServerNames = rawServers.map(item => String(item?.name || item?.id || item?.serverName || item?.server_name || "").trim()).filter(Boolean);
      const nextServerKey = JSON.stringify([...new Set(rawServerNames)].sort());
      if (nextServerKey !== serverKey) {
        serverKey = nextServerKey;
        matchServer = createServerMatcher(rawServerNames);
      }

      const rawTools = toolsRes.status === "fulfilled"
        ? (Array.isArray(toolsRes.value?.tools)
          ? toolsRes.value.tools
          : (Array.isArray(toolsRes.value?.items)
            ? toolsRes.value.items
            : (Array.isArray(toolsRes.value) ? toolsRes.value : [])))
        : [];
      state.toolsError = toolsRes.status === "rejected" ? safeError(toolsRes.reason) : "";

      const normalizedTools = rawTools
        .map(item => normalizeToolItem(item, matchServer))
        .filter(Boolean);
      state.tools = normalizedTools;

      const toolsByServer = new Map();
      for (const tool of normalizedTools) {
        if (tool.sourceKind === "mcp" && tool.serverName) {
          let arr = toolsByServer.get(tool.serverName);
          if (!arr) {
            arr = [];
            toolsByServer.set(tool.serverName, arr);
          }
          arr.push(tool);
        }
      }

      state.mcpServers = rawServers
        .map(item => normalizeMcpServer(item, toolsByServer, redactor))
        .filter(Boolean);
      if (!opts.silent || !state.mcpLoadedAt) state.mcpLoadedAt = Date.now();

      recomputeClusters();
    } catch (err) {
      if (isDisposed() || seq !== loadSeq) return;
      if (isCoreDisconnectedError(err)) {
        state.coreOffline = true;
        state.coreError = safeError(err);
      } else {
        state.coreError = safeError(err);
      }
    } finally {
      if (!isDisposed() && seq === loadSeq) {
        state.loading = false;
        state.refreshing = false;
        render();
      }
    }
  }

  async function loadOlderHistory() {
    if (state.loadingMoreHistory || !state.historyHasMore || !state.historyNextBefore || !state.selectedSessionId) {
      return;
    }
    const targetSid = state.selectedSessionId;
    const request = ++historyRequest;
    state.loadingMoreHistory = true;
    render();
    try {
      const page = await ctx.core.request("sessions.history", {
        id: targetSid,
        beforeOrdinal: state.historyNextBefore,
        pageSize: HISTORY_PAGE_SIZE,
        agentId: "main",
      });
      if (isDisposed() || state.selectedSessionId !== targetSid || request !== historyRequest) return;
      if (page && typeof page === "object") {
        state.historyPages.push(page);
        state.historyHasMore = Boolean(page.hasMore && page.nextBefore && page.nextBefore !== state.historyNextBefore);
        state.historyNextBefore = page.nextBefore ?? null;
        recomputeClusters();
      }
    } catch (err) {
      if (request === historyRequest) showToast(`加载更早历史失败：${safeError(err)}`, "danger");
    } finally {
      if (!isDisposed() && request === historyRequest) {
        state.loadingMoreHistory = false;
        render();
      }
    }
  }

  function recordResult(result) {
    if (result.status !== "skipped" && result.status !== "cancelled") {
      history.record(probeStorageKey(result.cwd, result.name), result);
    }
  }

  async function probeSingleServer(name) {
    const server = state.mcpServers.find(item => item.name === name);
    if (!server || isDisposed()) return;
    const result = await probes.probe(name, state.cwd, {
      enabled: server.enabled && server.status !== "disabled",
      onStart: renderProbeUpdate,
    });
    if (isDisposed()) return result;
    recordResult(result);
    const messages = {
      passed: `连通测试通过（${formatLatency(result.latencyMs)}）`,
      failed: `连通测试失败：${truncate(result.error, 80)}`,
      timeout: "连接超时，可重试",
      skipped: "已跳过，服务已停用或正在测试",
      cancelled: "已取消测试",
    };
    showToast(`${safeRedactText(redactor, name)} · ${messages[result.status]}`, result.ok ? "success" : "info");
    renderProbeUpdate();
    if (!state.probingAll) void history.flush();
    return result;
  }

  async function probeAllServers() {
    if (isDisposed() || state.probingAll || state.mcpServers.length === 0) return;
    state.probingAll = true;
    const result = await probes.probeAll(state.mcpServers, state.cwd, (stats, record) => {
      if (isDisposed()) return;
      if (record) recordResult(record);
      state.probeStats = stats;
      renderProbeUpdate();
    });
    if (isDisposed()) return;
    state.probingAll = false;
    state.probeStats = result;
    renderProbeUpdate();
    void history.flush();
  }

  function cancelProbes(name) {
    if (name) probes.cancel(state.cwd, name);
    else probes.cancelBatch();
  }

  async function checkActiveSession() {
    if (isDisposed() || !isVisible() || !state.followActiveSession) return;
    try {
      const nextId = await ctx.getActiveSessionId();
      if (isDisposed() || !isVisible() || !state.followActiveSession) return;
      const id = typeof nextId === "string" ? nextId.trim() : "";
      if (id && id !== state.selectedSessionId) {
        state.activeSessionId = id;
        state.selectedSessionId = id;
        void refreshDiagnostics({ silent: true, forceSessionId: id });
      }
    } catch {}
  }

  function syncActivePollTimer() {
    if (!isDisposed() && isVisible() && state.followActiveSession && typeof ctx.getActiveSessionId === "function") {
      if (activePollTimer == null) {
        activePollTimer = setInterval(checkActiveSession, ACTIVE_SESSION_POLL_MS);
      }
    } else {
      clearInterval(activePollTimer);
      activePollTimer = null;
      if (!isVisible()) {
        clearTimeout(eventDebounceTimer);
        eventDebounceTimer = null;
      }
    }
  }
  const visibilityObserver = typeof IntersectionObserver === "function" ? new IntersectionObserver(([entry]) => {
    intersectsViewport = entry.isIntersecting;
    syncActivePollTimer();
  }) : null;
  visibilityObserver?.observe(root);
  doc.addEventListener?.("visibilitychange", syncActivePollTimer);
  function dispose() {
    probes.dispose();
    void history.flush();
    loadSeq += 1;
    historyRequest += 1;
    visibilityObserver?.disconnect();
    doc.removeEventListener?.("visibilitychange", syncActivePollTimer);
    clearInterval(activePollTimer);
    clearTimeout(eventDebounceTimer);
    sessionEventSub?.dispose?.();
  }

  function initialize() {
    syncActivePollTimer();
    return history.load().then(() => { if (!isDisposed()) return refreshDiagnostics(); });
  }

  return { refreshDiagnostics, loadOlderHistory, resolveSelectedSessionMeta, syncActivePollTimer, probeSingleServer, probeAllServers, cancelProbes, initialize, dispose };

}

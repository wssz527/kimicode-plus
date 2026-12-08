import { aggregateWorkspaceData } from "../model/aggregate.js";
import { createWorktreeIndex, isAbsolutePath, normalizePathKey, repoIdentity } from "../model/path-key.js";
import { extractSessionCwd, sortSessionsForScan } from "../services/sessions.js";
import { createWorkspaceReader, errorMessage, isCoreDisconnectedError, runWithConcurrency } from "../services/workspace.js";
import { createRepositoryCache, REPOSITORY_TTL_MS } from "./cache.js";

const EVENT_DEBOUNCE_MS = 1_800;
const WORKTREE_QUERY_CONCURRENCY = 3;
export const MAX_CONFLICT_SESSIONS = 64;

export function planSessions(allSessions, activeSessionId, { includeArchived = false, skippedSessionIds = new Set() } = {}) {
  const coverage = { archivedCount: 0, archivedSkippedCount: 0, noDirectoryCount: 0, userSkippedCount: 0, invalidPathCount: 0 };
  const candidates = [];
  for (const session of allSessions) {
    if (session.archived === true) {
      coverage.archivedCount += 1;
      if (!includeArchived) {
        coverage.archivedSkippedCount += 1;
        continue;
      }
    }
    if (skippedSessionIds.has(session.id)) {
      coverage.userSkippedCount += 1;
      continue;
    }
    const cwd = extractSessionCwd(session);
    if (!cwd) coverage.noDirectoryCount += 1;
    else if (!isAbsolutePath(cwd)) coverage.invalidPathCount += 1;
    else candidates.push({ ...session, cwd });
  }
  coverage.eligibleSessionCount = candidates.length;
  coverage.truncatedSessionScan = candidates.length > MAX_CONFLICT_SESSIONS;
  return { coverage, scannedSessions: sortSessionsForScan(candidates, activeSessionId).slice(0, MAX_CONFLICT_SESSIONS) };
}

export function planRepositories(conflicts, sessions, watchedPaths, conflictsFailed) {
  const worktrees = Array.isArray(conflicts?.worktrees) ? conflicts.worktrees : [];
  const filesystem = conflicts?.filesystem;
  const withFs = row => (filesystem ? { filesystem, ...row } : row);
  const identify = createWorktreeIndex(worktrees.map(withFs));
  const knownTrees = new Set();
  const queries = new Map();

  function add(queryPath, common, source, watchedPath, worktreeKey = "") {
    const queryKey = common.key || worktreeKey || normalizePathKey(queryPath, filesystem);
    if (!queryKey || !queryPath || queries.has(queryKey)) return;
    queries.set(queryKey, { queryKey, queryPath, repoCommonDir: common.path, repoCommonKey: common.key, source, watchedPath });
  }

  for (const row of worktrees) {
    const scoped = withFs(row);
    const identity = identify(scoped);
    if (!identity.key) continue;
    knownTrees.add(identity.key);
    add(identity.path, repoIdentity(scoped), "sessions", "", identity.key);
  }
  if (conflictsFailed || conflicts?.truncated === true) {
    const returnedSessions = new Set(worktrees.flatMap(tree => (tree.sessions || []).map(session => session.id)));
    for (const session of sessions) {
      if (returnedSessions.has(session.id)) continue;
      const identity = identify(withFs({ path: session.cwd }));
      if (!knownTrees.has(identity.key)) add(session.cwd, {}, "sessions", "", identity.key);
    }
  }
  for (const path of watchedPaths) {
    const identity = identify(withFs({ path }));
    if (!knownTrees.has(identity.key)) add(path, {}, "watched", path, identity.key);
  }
  return [...queries.values()];
}

export function createScanPlan({ ctx, doc, root, state, isDisposed, renderHeader, renderBody }) {
  const service = createWorkspaceReader(ctx);
  const repositories = createRepositoryCache(service.readWorktrees);
  const subscriptions = new Map();
  const invalidated = new Set();
  let lastSnapshot = null;
  let conflictCache = null;
  let visible = typeof IntersectionObserver !== "function";
  const isVisible = () => visible && doc.visibilityState !== "hidden";
  let ttlTimer;
  let debounceTimer;
  let activeScan;
  let scheduled;
  let resumePending = false;

  function scheduleRefresh() {
    if (isDisposed() || !state.autoRefresh || !isVisible()) return;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = undefined;
      if (!isDisposed() && state.autoRefresh && isVisible()) void runScan({ silent: true });
    }, EVENT_DEBOUNCE_MS);
  }

  function syncAutoRefreshTimer() {
    clearTimeout(ttlTimer);
    if (isDisposed() || !state.autoRefresh || !isVisible()) return;
    const now = Date.now();
    const conflictExpiry = conflictCache?.expiresAt > now ? conflictCache.expiresAt : Infinity;
    const expiresAt = Math.min(conflictExpiry, repositories.nextExpiry());
    const fallbackDelay = conflictCache?.error ? 15_000 : REPOSITORY_TTL_MS;
    ttlTimer = setTimeout(() => {
      if (!isDisposed() && state.autoRefresh && isVisible()) void runScan({ silent: true });
    }, Number.isFinite(expiresAt) ? Math.max(1000, expiresAt - now) : fallbackDelay);
  }

  function syncSessionSubscriptions(sessions) {
    if (!ctx.events?.on) return;
    const desired = new Set(sessions.map(session => session.id));
    for (const [id, subscription] of subscriptions) {
      if (!desired.has(id)) {
        subscription?.dispose?.();
        subscriptions.delete(id);
      }
    }
    for (const id of desired) {
      if (subscriptions.has(id)) continue;
      try {
        const subscription = ctx.events.on(`session:${id}`, () => {
          invalidated.add(id);
          resumePending = true;
          scheduleRefresh();
        });
        subscriptions.set(id, subscription);
      } catch {
        // TTL still refreshes sessions when a subscription is unavailable.
      }
    }
  }

  function apply(snapshot, worktreeResults) {
    if (isDisposed()) return;
    const aggregated = aggregateWorkspaceData({ ...snapshot, worktreeResults });
    Object.assign(state, aggregated, { lastRefreshedAt: Date.now() });
    for (const repo of state.repos) for (const tree of repo.worktrees) {
      if (!tree.conflictMap.size || state.autoExpandedOnce.has(tree.pathKey)) continue;
      state.autoExpandedOnce.add(tree.pathKey);
      state.expandedWorktrees.add(tree.pathKey);
    }
    const existingKeys = new Set(state.repos.flatMap(repo => repo.worktrees.map(tree => tree.pathKey)));
    for (const keys of [state.expandedWorktrees, state.autoExpandedOnce]) {
      for (const key of keys) if (!existingKeys.has(key)) keys.delete(key);
    }
    const repoKeys = new Set(state.repos.map(repo => repo.repoKey));
    for (const key of state.collapsedRepos) if (!repoKeys.has(key)) state.collapsedRepos.delete(key);
    lastSnapshot = { ...snapshot, worktreeResults };
  }

  async function statuses(tasks, currentResults, { forceKeys, forceAll, silent }) {
    const before = new Map(currentResults.map(result => [result.queryKey, result]));
    return runWithConcurrency(tasks, WORKTREE_QUERY_CONCURRENCY, async task => {
      const previous = before.get(task.queryKey);
      if (isDisposed() || silent && !isVisible()) return previous;
      const related = state.repos.find(repo => repo.queryKeys.includes(task.queryKey));
      const expanded = related && !state.collapsedRepos.has(related.repoKey)
        && related.worktrees.some(tree => state.expandedWorktrees.has(tree.pathKey));
      const force = forceAll || forceKeys.has(task.queryKey);
      if (!expanded) return repositories.load(task, false, force);
      const detail = await repositories.load(task, true, force);
      if (detail.ok || isDisposed()) return detail;
      const metadata = previous?.ok ? previous : await repositories.load(task, false, force);
      return metadata.ok ? { ...metadata, detailError: detail.errorMessage } : detail;
    });
  }

  async function scan(options) {
    const partial = lastSnapshot && !options.full;
    state.loading = !state.lastRefreshedAt;
    state.refreshing = !options.silent && Boolean(state.lastRefreshedAt);
    state.scanProgress = partial ? "正在读取所选仓库" : "正在读取会话与检查范围";
    renderHeader();
    if (state.loading) renderBody();
    try {
      if (partial) {
        const chosen = lastSnapshot.tasks.filter(task => options.keys.has(task.queryKey));
        const replacements = await statuses(chosen, lastSnapshot.worktreeResults, { forceKeys: options.forceKeys, forceAll: false, silent: options.silent });
        const byKey = new Map(lastSnapshot.worktreeResults.map(result => [result.queryKey, result]));
        for (const result of replacements) if (result) byKey.set(result.queryKey, result);
        apply(lastSnapshot, [...byKey.values()]);
        return;
      }

      state.coreOffline = false;
      state.coreError = "";
      state.conflictsError = "";
      const changes = new Set(invalidated);
      invalidated.clear();
      resumePending = false;
      if (options.forceAll) {
        repositories.invalidateAll();
      } else {
        for (const repo of state.repos) {
          if (repo.worktrees.some(tree => tree.sessions.some(session => changes.has(session.id)))) {
            for (const key of repo.queryKeys) repositories.invalidate(key);
          }
        }
      }
      const [active, sessions] = await Promise.allSettled([
        Promise.resolve().then(() => ctx.getActiveSessionId?.() ?? ctx.activeSessionId?.()),
        service.request("sessions.list", {}),
      ]);
      if (isDisposed()) return;
      const activeSessionId = active.status === "fulfilled" ? String(active.value || "") : state.activeSessionId;
      state.activeSessionId = activeSessionId;
      const raw = sessions.status === "fulfilled" ? sessions.value : null;
      const allSessions = (Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [])
        .filter(session => typeof session?.id === "string" && session.id.trim());
      if (sessions.status === "rejected") {
        state.coreError = `获取会话列表失败：${errorMessage(sessions.reason)}`;
        state.coreOffline = isCoreDisconnectedError(sessions.reason) && state.watchedPaths.length === 0 && !lastSnapshot;
        if (state.coreOffline) return;
      }
      const { scannedSessions, coverage } = planSessions(allSessions, activeSessionId, state);
      state.archivedCount = coverage.archivedCount;
      syncSessionSubscriptions(scannedSessions);
      const keys = JSON.stringify(scannedSessions.map(session => [session.id, session.cwd]).sort(([a], [b]) => a.localeCompare(b)));
      let conflictsResp = {};
      let conflictsFailed = sessions.status === "rejected";
      if (scannedSessions.length) {
        if (!options.forceAll && changes.size === 0 && conflictCache?.keys === keys && conflictCache.expiresAt > Date.now()) {
          ({ conflictsResp, conflictsFailed } = conflictCache);
          state.conflictsError = conflictCache.error;
        } else {
          try {
            conflictsResp = await service.request("workspace.conflicts", {
              sessions: scannedSessions.map(({ id, title, cwd }) => ({ id, title: title || "", cwd })),
            });
            if (!Array.isArray(conflictsResp?.worktrees)) throw new Error("宿主未返回冲突检查结果");
          } catch (error) {
            conflictsResp = {};
            conflictsFailed = true;
            state.conflictsError = errorMessage(error);
          }
          if (isDisposed()) return;
          conflictCache = { keys, conflictsResp, conflictsFailed, error: state.conflictsError,
            expiresAt: Date.now() + (conflictsFailed ? 15_000 : REPOSITORY_TTL_MS) };
        }
      } else {
        conflictCache = null;
      }
      const watchedPaths = [...state.watchedPaths];
      const tasks = planRepositories(conflictsResp, scannedSessions, watchedPaths, conflictsFailed);
      state.scanProgress = `正在读取 ${tasks.length} 个仓库 · ${scannedSessions.length}/${coverage.eligibleSessionCount} 个可检查会话`;
      renderHeader();
      if (options.silent && !isVisible()) {
        resumePending = true;
        return;
      }
      const worktreeResults = await statuses(tasks, lastSnapshot?.worktreeResults || [], options);
      if (isDisposed()) return;
      apply({ allSessions, scannedSessions, sessionById: new Map(allSessions.map(session => [session.id, session])),
        activeSessionId, conflictsResp, conflictsFailed, watchedPaths, coverage, tasks }, worktreeResults);
    } catch (error) {
      if (!isDisposed()) state.coreError = errorMessage(error);
    } finally {
      if (!isDisposed()) {
        state.loading = false;
        state.refreshing = false;
        state.scanProgress = "";
        renderHeader();
        renderBody();
      }
    }
  }

  function runScan({ silent = false, force = false, keys = null, retry = false } = {}) {
    if (isDisposed()) return;
    if (!scheduled) scheduled = { silent: true, full: false, forceAll: false, keys: new Set(), forceKeys: new Set() };
    scheduled.silent &&= silent;
    scheduled.full ||= keys === null;
    scheduled.forceAll ||= force;
    for (const key of keys || []) {
      scheduled.keys.add(key);
      if (retry) scheduled.forceKeys.add(key);
    }
    if (!activeScan) {
      activeScan = Promise.resolve().then(async () => {
        while (scheduled && !isDisposed()) {
          const options = scheduled;
          scheduled = null;
          if (!options.silent || isVisible()) await scan(options);
          else resumePending = true;
        }
      }).finally(() => {
        activeScan = null;
        syncAutoRefreshTimer();
      });
    }
    return activeScan;
  }

  function onVisibilityChange() {
    if (!isVisible()) {
      clearTimeout(debounceTimer);
      clearTimeout(ttlTimer);
      resumePending = true;
      return;
    }
    if (resumePending) scheduleRefresh();
    else syncAutoRefreshTimer();
  }

  const observer = typeof IntersectionObserver === "function" ? new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    onVisibilityChange();
  }) : null;
  observer?.observe(root);
  doc.addEventListener?.("visibilitychange", onVisibilityChange);

  function dispose() {
    observer?.disconnect();
    doc.removeEventListener?.("visibilitychange", onVisibilityChange);
    clearTimeout(ttlTimer);
    clearTimeout(debounceTimer);
    service.dispose();
    for (const subscription of subscriptions.values()) subscription?.dispose?.();
    subscriptions.clear();
  }

  return { runScan, syncAutoRefreshTimer, dispose };
}

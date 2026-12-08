import { createWorktreeIndex, deriveRepoName, normalizePathKey, repoIdentity } from "./path-key.js";

export function formatWorktreeBranch(wt) {
  if (wt.branch && wt.branch !== "HEAD") return wt.branch;
  if (wt.detached || wt.branch === "HEAD") return "detached HEAD";
  return wt.bare ? "bare" : "HEAD";
}

function list(value) {
  return Array.isArray(value) ? value : [];
}

function mergeSessions(...groups) {
  return [...new Map(groups.flat().filter(session => session.id).map(session => [session.id, session])).values()];
}

export function aggregateWorkspaceData({
  allSessions = [], scannedSessions = [], sessionById = new Map(), activeSessionId,
  conflictsResp = {}, conflictsFailed = false, worktreeResults = [], watchedPaths = [], coverage = {},
}) {
  const summaries = list(conflictsResp.worktrees);
  const shared = list(conflictsResp.sharedWorktrees);
  const results = worktreeResults.filter(Boolean);
  const withFilesystem = (filesystem, row) => (filesystem ? { filesystem, ...row } : row);
  const lookupWorktree = createWorktreeIndex([
    ...summaries.map(row => withFilesystem(conflictsResp.filesystem, row)),
    ...shared.map(row => withFilesystem(conflictsResp.filesystem, row)),
    ...results.flatMap(result => list(result.data?.worktrees).map(row => withFilesystem(result.data?.filesystem, row))),
  ]);
  const repoByWorktree = new Map();
  const groups = new Map();
  const watchedStatuses = new Map();
  const pathErrors = [];
  let pathIdentityLimited = false;
  let truncatedWorktreeScan = false;

  function session(ref, worktree = {}) {
    const full = sessionById.get(ref.id);
    return {
      id: String(ref.id || ""),
      title: String(full?.title || ref.title || "").trim(),
      cwd: String(full?.cwd || ref.cwd || ""),
      worktree: String(ref.worktree || worktree.path || ""),
      branch: String(ref.branch || worktree.branch || ""),
      busy: Boolean(full?.busy || full?.main_turn_active),
      pendingInteraction: Boolean(full?.pending_interaction),
      isCurrent: Boolean(activeSessionId && ref.id === activeSessionId),
    };
  }

  function resolveGroup(common, identities, mainPath) {
    const matches = [...new Set(identities.map(identity => repoByWorktree.get(identity.key)).filter(Boolean))];
    const direct = common.key ? groups.get(common.key) : null;
    let group = direct || matches.find(candidate => !common.key || candidate.repoKey === common.key);
    if (!group) {
      const repoKey = common.key || identities[0]?.key || normalizePathKey(mainPath);
      group = groups.get(repoKey);
      if (!group) {
        group = {
          repoKey, repoCommonDir: common.path, mainPath,
          source: "", worktreeMap: new Map(), queries: new Set(), watched: new Set(),
          fileConflicts: [], sharedWorktrees: [], errors: [],
        };
        groups.set(repoKey, group);
      }
    }
    for (const match of matches) {
      if (match === group || match.repoCommonDir) continue;
      for (const [key, tree] of match.worktreeMap) {
        if (!group.worktreeMap.has(key)) group.worktreeMap.set(key, tree);
        repoByWorktree.set(key, group);
      }
      for (const query of match.queries) group.queries.add(query);
      for (const path of match.watched) group.watched.add(path);
      group.source ||= match.source;
      group.errors.push(...match.errors);
      groups.delete(match.repoKey);
    }
    for (const identity of identities) {
      const existing = repoByWorktree.get(identity.key);
      if (!existing || !existing.repoCommonDir || existing === group) repoByWorktree.set(identity.key, group);
    }
    return group;
  }

  function addTree(group, raw, identity, { main = false, metadata = false, details = false, summary = false } = {}) {
    if (!identity.key) return;
    pathIdentityLimited ||= !identity.authoritative;
    const old = group.worktreeMap.get(identity.key);
    const tree = old || {
      path: identity.path, pathKey: identity.key, conflictMap: new Map(), sessions: [],
      dirtyCount: 0, stagedCount: null, unstagedCount: null, untrackedCount: null,
      modifiedFiles: [], statusKnown: false, statusLoaded: false, truncated: false,
    };
    if (metadata || !old) {
      Object.assign(tree, {
        path: identity.path,
        head: String(raw.head || tree.head || ""),
        branch: String(raw.branch || tree.branch || ""),
        detached: raw.detached === true || raw.branch === "HEAD",
        bare: raw.bare === true,
        locked: raw.locked === true,
        prunable: raw.prunable === true,
        missing: raw.missing === true,
        isMain: main || tree.isMain,
      });
    }
    if (summary || details) {
      if (details || !tree.statusLoaded) {
        tree.statusKnown = true;
        tree.statusLoaded ||= details;
        tree.dirtyCount = Number(raw.dirtyCount) || 0;
        tree.modifiedFiles = list(raw.modifiedFiles).filter(file => typeof file === "string");
        tree.truncated = raw.truncated === true;
      }
      if (details) {
        for (const field of ["stagedCount", "unstagedCount", "untrackedCount"]) {
          tree[field] = Number.isFinite(raw[field]) ? raw[field] : null;
        }
      }
    }
    const error = raw.statusError || raw.error;
    if (error) {
      tree.statusError = String(error.message || error);
      tree.statusKnown = false;
    } else if (details) tree.statusError = "";
    tree.sessions = mergeSessions(tree.sessions, list(raw.sessions).map(ref => session(ref, tree)));
    tree.isShared = tree.sessions.length > 1;
    group.worktreeMap.set(identity.key, tree);
  }

  const summaryRows = new Set(summaries);
  for (const row of [...summaries, ...shared]) {
    const record = withFilesystem(conflictsResp.filesystem, row);
    const identity = lookupWorktree(record);
    if (!identity.key) continue;
    const group = resolveGroup(repoIdentity(record), [identity], identity.path);
    group.source = "sessions";
    addTree(group, row, identity, { summary: summaryRows.has(row) });
  }

  const successful = results.filter(result => result.ok && result.data?.isGitRepo);
  successful.sort((left, right) => Number(Boolean(repoIdentity(right.data).key || right.repoCommonKey))
    - Number(Boolean(repoIdentity(left.data).key || left.repoCommonKey)));
  for (const result of successful) {
    const data = result.data;
    const rows = list(data.worktrees);
    const identities = rows.map(row => lookupWorktree(withFilesystem(data.filesystem, row)));
    const queryIdentity = lookupWorktree(withFilesystem(data.filesystem, { path: result.queryPath }));
    const mainPath = rows[0]?.path || data.repoRoot || result.queryPath;
    const direct = repoIdentity(data);
    const common = direct.key ? direct : { key: result.repoCommonKey, path: result.repoCommonDir };
    const group = resolveGroup(common, [...identities.filter(identity => identity.key), queryIdentity].filter(identity => identity.key), mainPath);
    group.mainPath = mainPath;
    group.source ||= result.source;
    group.queries.add(result.queryKey);
    if (result.watchedPath) group.watched.add(result.watchedPath);
    rows.forEach((row, index) => {
      addTree(group, row, identities[index], { main: index === 0, metadata: true, details: result.includeStatus === true });
    });
  }

  for (const result of results) {
    const watchedKey = normalizePathKey(result.watchedPath);
    const fs = result.data?.filesystem || conflictsResp.filesystem;
    const group = groups.get(result.repoCommonKey)
      || repoByWorktree.get(lookupWorktree(withFilesystem(fs, { path: result.queryPath })).key)
      || repoByWorktree.get(lookupWorktree(result.queryPath).key);
    if (result.data?.truncated === true) truncatedWorktreeScan = true;
    if (!result.ok || result.data?.truncated === true || result.detailError) {
      const error = {
        path: result.queryPath, watchedPath: result.watchedPath, queryKey: result.queryKey,
        repoKey: group?.repoKey, code: result.errorCode,
        message: result.errorMessage || result.detailError || "宿主截断了部分分支目录或改动列表",
      };
      pathErrors.push(error);
      if (group) {
        group.queries.add(result.queryKey);
        group.errors.push(error);
      }
      if (watchedKey) watchedStatuses.set(watchedKey, { path: result.watchedPath, status: "error", detail: error.message });
    } else if (watchedKey && !group) {
      watchedStatuses.set(watchedKey, { path: result.watchedPath, status: "non-git", detail: "该目录不是 Git 仓库" });
    }
  }
  for (const path of watchedPaths) {
    const group = repoByWorktree.get(lookupWorktree(withFilesystem(conflictsResp.filesystem, { path })).key)
      || repoByWorktree.get(lookupWorktree(path).key);
    if (group) group.watched.add(path);
  }
  for (const group of groups.values()) {
    group.repoName = deriveRepoName(group.repoCommonDir, group.mainPath);
    for (const path of group.watched) {
      const key = normalizePathKey(path);
      if (!watchedStatuses.has(key)) watchedStatuses.set(key, { path, status: "ok", detail: `已关联仓库「${group.repoName}」` });
    }
  }

  const fileConflicts = [];
  const seenFiles = new Map();
  for (const raw of list(conflictsResp.fileConflicts)) {
    const paths = list(raw.worktrees).map(path => lookupWorktree(withFilesystem(conflictsResp.filesystem, { path })));
    const common = repoIdentity(withFilesystem(conflictsResp.filesystem, raw));
    const group = groups.get(common.key) || paths.map(identity => repoByWorktree.get(identity.key)).find(Boolean);
    const key = JSON.stringify([group?.repoKey || common.key, raw.file]);
    const conflict = seenFiles.get(key) || {
      repoCommonDir: common.path,
      repoKey: group?.repoKey || common.key,
      repoName: group?.repoName || deriveRepoName(common.path, ""),
      file: String(raw.file || ""), worktrees: [], sessions: [],
    };
    conflict.sessions = mergeSessions(conflict.sessions, list(raw.sessions).map(ref => session(ref)));
    const worktrees = new Map(conflict.worktrees.map(wt => [wt.pathKey, wt]));
    for (const identity of paths) {
      const tree = (group || repoByWorktree.get(identity.key))?.worktreeMap.get(identity.key);
      worktrees.set(identity.key, {
        path: tree?.path || identity.path, pathKey: identity.key,
        branch: tree ? formatWorktreeBranch(tree) : "HEAD", head: tree?.head || "", sessions: tree?.sessions || [],
      });
      if (tree && conflict.file) tree.conflictMap.set(conflict.file, conflict);
    }
    conflict.worktrees = [...worktrees.values()];
    if (!seenFiles.has(key)) {
      seenFiles.set(key, conflict);
      fileConflicts.push(conflict);
      group?.fileConflicts.push(conflict);
    }
  }

  const sharedWorktrees = [];
  const gitSessionIds = new Set();
  const repos = [];
  for (const group of groups.values()) {
    const worktrees = [...group.worktreeMap.values()];
    for (const tree of worktrees) {
      for (const ref of tree.sessions) gitSessionIds.add(ref.id);
      if (tree.isShared) {
        const result = {
          repoName: group.repoName, repoKey: group.repoKey, worktree: tree.path, worktreeKey: tree.pathKey,
          branch: formatWorktreeBranch(tree), dirtyCount: tree.dirtyCount, sessions: tree.sessions,
        };
        sharedWorktrees.push(result);
        group.sharedWorktrees.push(result);
      }
    }
    worktrees.sort((a, b) => b.conflictMap.size - a.conflictMap.size || Number(b.isShared) - Number(a.isShared)
      || b.sessions.length - a.sessions.length || Number(Boolean(b.isMain)) - Number(Boolean(a.isMain))
      || b.dirtyCount - a.dirtyCount || a.path.localeCompare(b.path));
    const { worktreeMap, queries, watched, ...repo } = group;
    repos.push({
      ...repo, source: watched.size && repo.source === "sessions" ? "both" : repo.source,
      matchedWatchedPaths: [...watched], queryKeys: [...queries].filter(Boolean), worktrees,
      totalDirtyFiles: worktrees.reduce((sum, tree) => sum + tree.dirtyCount, 0),
      dirtyWorktreeCount: worktrees.filter(tree => tree.dirtyCount > 0).length,
      activeSessionCount: new Set(worktrees.flatMap(tree => tree.sessions.map(ref => ref.id))).size,
    });
  }
  repos.sort((a, b) => b.fileConflicts.length - a.fileConflicts.length || b.sharedWorktrees.length - a.sharedWorktrees.length
    || b.activeSessionCount - a.activeSessionCount || b.totalDirtyFiles - a.totalDirtyFiles || a.repoName.localeCompare(b.repoName));
  const conflictsTruncated = conflictsResp.truncated === true;

  return {
    repos, fileConflicts, sharedWorktrees, pathErrors,
    watchedStatuses: watchedPaths.map(path => watchedStatuses.get(normalizePathKey(path)) || { path, status: "pending", detail: "等待检查" }),
    stats: {
      ...coverage,
      repoCount: repos.length,
      worktreeCount: repos.reduce((sum, repo) => sum + repo.worktrees.length, 0),
      totalSessionCount: allSessions.length,
      scannedSessionCount: conflictsFailed ? 0 : scannedSessions.length,
      attemptedSessionCount: scannedSessions.length,
      gitSessionCount: gitSessionIds.size,
      nonGitSessionCount: conflictsFailed || conflictsTruncated ? null : Math.max(0, scannedSessions.length - gitSessionIds.size),
      dirtyWorktreeCount: repos.reduce((sum, repo) => sum + repo.dirtyWorktreeCount, 0),
      fileConflictCount: fileConflicts.length,
      sharedWorktreeCount: sharedWorktrees.length,
      truncatedConflictScan: conflictsTruncated,
      truncatedWorktreeScan,
      pathIdentityLimited,
    },
  };
}

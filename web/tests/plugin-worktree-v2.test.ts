import assert from "node:assert/strict";
import test from "node:test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { FakeDocument, type FakeElement } from "./helpers/fake-dom.js";

const load = (path: string) => import(pathToFileURL(resolve("../plugins", path)).href);
const frame = await load("worktree/frame.js");
const { normalizePathKey, createWorktreeIndex } = await load("worktree-src/src/model/path-key.js");
const { aggregateWorkspaceData } = await load("worktree-src/src/model/aggregate.js");
const { planRepositories, planSessions } = await load("worktree-src/src/state/scan-plan.js");
const { createRepositoryCache } = await load("worktree-src/src/state/cache.js");
const { parseTimestampMs } = await load("worktree-src/src/services/sessions.js");
const tick = () => new Promise<void>(done => setImmediate(done));

function text(node: FakeElement): string {
  return [node.textContent, ...node.children.map(text)].join(" ");
}

function button(root: FakeElement, label: string) {
  const match = root.querySelectorAll("button").find(node => text(node).includes(label));
  assert.ok(match, `missing ${label}`);
  return match;
}

test("lexical path fallback respects drive, UNC, case-sensitive directories, and authoritative symlink identities", () => {
  assert.equal(normalizePathKey("C:\\Repos\\a\\..\\B\\.\\"), normalizePathKey("c:/repos/b"));
  assert.equal(normalizePathKey("\\\\server\\share\\..\\folder"), "//server/share/folder");
  assert.equal(normalizePathKey("/repo/a/./b/../"), "/repo/a");
  assert.notEqual(normalizePathKey("/repo/A"), normalizePathKey("/repo/a"));
  assert.notEqual(normalizePathKey("C:/repo/A", { caseSensitive: true }), normalizePathKey("C:/repo/a", { caseSensitive: true }));
  assert.equal(normalizePathKey("/Repo/A", { platform: "macos", caseSensitive: false }), "/repo/a");
  assert.equal(normalizePathKey("/repo/a\\b"), "/repo/a\\b");
  const canonical = { worktree: "/repo/link", realpath: "/actual/repo", canonicalId: "tree-uuid" };
  const identify = createWorktreeIndex([canonical]);
  assert.equal(identify("/actual/repo").key, identify(canonical).key);
  assert.equal(identify(canonical).path, "/repo/link");
  assert.equal(identify("/actual/repo").authoritative, true);
  assert.equal(identify("/unknown/link").authoritative, false);
});

test("session coverage excludes intentional skips and parses seconds, milliseconds, and ISO", () => {
  const seconds = 1_770_000_000;
  const millis = seconds * 1000;
  assert.equal(parseTimestampMs(seconds), millis);
  assert.equal(parseTimestampMs(millis), millis);
  assert.equal(parseTimestampMs(new Date(millis).toISOString()), millis);
  const sessions = [
    { id: "older", cwd: "/repo", updated_at: seconds - 10 },
    { id: "newer", cwd: "/repo", updated_at: millis },
    { id: "iso", cwd: "/repo", updated_at: new Date(millis - 1000).toISOString() },
    { id: "archived", archived: true, cwd: "/repo" },
    { id: "uncwd" }, { id: "skipped", cwd: "/repo" },
  ];
  const plan = planSessions(sessions, "", { skippedSessionIds: new Set(["skipped"]) });
  assert.deepEqual(plan.scannedSessions.map((session: { id: string }) => session.id), ["newer", "iso", "older"]);
  assert.deepEqual(plan.coverage, { archivedCount: 1, archivedSkippedCount: 1, noDirectoryCount: 1, userSkippedCount: 1,
    invalidPathCount: 0, eligibleSessionCount: 3, truncatedSessionScan: false });
  const scan = aggregateWorkspaceData({ allSessions: sessions, ...plan });
  assert.equal(frame.isCoverageLimited(scan), false);
  assert.match(frame.buildMarkdownReport(scan), /3\/3 个可检查会话/);
  const invalid = planSessions([{ id: "invalid", cwd: "relative" }], "");
  assert.equal(invalid.coverage.eligibleSessionCount, 0);
  assert.equal(frame.isCoverageLimited(aggregateWorkspaceData(invalid)), true);
});

test("repository matching prefers common dir, falls back through worktree identity, and keeps partial results", () => {
  const first = { id: "first", cwd: "/repo/alias", title: "First" };
  const second = { id: "second", cwd: "/branches/side", title: "Second" };
  const conflictsResp = {
    worktrees: [
      { worktree: first.cwd, canonicalId: "main", repoCommonDir: "/repo/.git", branch: "main", sessions: [first], dirtyCount: 10, modifiedFiles: ["src/a", "extras/"] },
      { worktree: second.cwd, canonicalId: "side", repoCommonDir: "/repo/.git", branch: "side", sessions: [second], dirtyCount: 1, modifiedFiles: ["src/a"] },
    ],
    sharedWorktrees: [],
    fileConflicts: [{ repoCommonDir: "/repo/.git", file: "src/a", worktrees: [first.cwd, second.cwd], sessions: [first, second] }],
  };
  const tasks = planRepositories(conflictsResp, [first, second], ["/watched"], false);
  assert.equal(tasks.length, 2);
  const result = aggregateWorkspaceData({ allSessions: [first, second], scannedSessions: [first, second], conflictsResp, watchedPaths: ["/watched"],
    worktreeResults: [
      { ...tasks[0], ok: false, errorMessage: "list refused" },
      { ...tasks[1], ok: true, includeStatus: false, data: { isGitRepo: true, worktrees: [{ path: "/repo/real", worktreeId: "main", branch: "main" }] } },
    ],
  });
  assert.equal(result.repos.length, 1);
  assert.equal(result.repos[0].repoKey, "/repo/.git");
  assert.equal(result.repos[0].worktrees.length, 2);
  assert.equal(result.fileConflicts[0].worktrees[0].branch, "main");
  assert.equal(result.repos[0].errors[0].message, "list refused");
  assert.equal(result.repos[0].worktrees.find((tree: { path: string }) => tree.path === "/repo/real").dirtyCount, 10);
  assert.equal(frame.isCoverageLimited({ ...result, pathErrors: [] }), false, "file count mismatch alone never implies truncation");
  assert.equal(frame.isCoverageLimited(result), true);
  assert.match(frame.buildMarkdownReport(result), /未跟踪目录按目录列出/);
  const truncated = aggregateWorkspaceData({ ...result, conflictsResp: { ...conflictsResp, truncated: true } });
  assert.equal(truncated.stats.nonGitSessionCount, null);
  assert.equal(frame.isCoverageLimited(truncated), true);
});

test("repository cache separates topology and status, coalesces requests, expires, and bounds retained aliases", async () => {
  const calls: Array<[string, boolean]> = [];
  let now = 0;
  const cache = createRepositoryCache(async (task: { queryPath: string }, includeStatus: boolean) => {
    calls.push([task.queryPath, includeStatus]);
    return { ok: true, data: { isGitRepo: true, worktrees: [{ path: `${task.queryPath}/alias` }] }, includeStatus };
  }, { now: () => now, ttlMs: 100, limit: 2 });
  const task = (path: string) => ({ queryPath: path, queryKey: path });
  await Promise.all([cache.load(task("/repo")), cache.load(task("/repo"))]);
  await cache.load(task("/repo/alias"));
  assert.deepEqual(calls, [["/repo", false]]);
  await cache.load(task("/repo"), true);
  await cache.load(task("/repo"), true);
  assert.deepEqual(calls, [["/repo", false], ["/repo", true]]);
  now = 101;
  await cache.load(task("/repo"));
  cache.invalidate("/repo");
  await cache.load(task("/repo"));
  await cache.load(task("/other"));
  await cache.load(task("/third"));
  await cache.load(task("/repo/alias"));
  assert.deepEqual(calls.slice(2), [["/repo", false], ["/repo", false], ["/other", false], ["/third", false], ["/repo/alias", false]]);
});

test("mounted radar reads file status on expansion, keeps its list scroll, coalesces visibility refresh, and retries one repository", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000 });
  const doc = Object.assign(new FakeDocument(), { visibilityState: "visible" });
  const root = doc.createElement("section");
  doc.body.append(root);
  const opened: string[] = [];
  const calls: Array<{ action: string; path?: string; includeStatus?: boolean }> = [];
  const subscriptions = new Map<string, () => void>();
  const refs = [{ id: "s", cwd: "/repo", title: "Current" }, { id: "s2", cwd: "/repo", title: "Second" }];
  let failDetails = false;
  const cleanup = frame.mount({
    activeSessionId: () => "s",
    sessions: { open: async (id: string) => { opened.push(id); } },
    storage: { get: async () => ({ watchedPaths: ["/extra"] }) },
    events: { on(topic: string, callback: () => void) {
      subscriptions.set(topic, callback);
      return { dispose: () => subscriptions.delete(topic) };
    } },
    core: { async request(action: string, params: { path?: string; includeStatus?: boolean }) {
      calls.push({ action, ...params });
      switch (action) {
        case "sessions.list": return { items: refs };
        case "workspace.conflicts": return { worktrees: [{ worktree: "/repo", repoCommonDir: "/repo/.git", branch: "main", sessions: refs,
          dirtyCount: 2, modifiedFiles: ["one.txt", "folder/"] }], sharedWorktrees: [], fileConflicts: [] };
        case "workspace.worktrees":
          if (params.path === "/repo" && params.includeStatus && failDetails) throw Error("detail unavailable");
          return { isGitRepo: true, worktrees: [{ path: params.path, branch: "main", dirtyCount: params.includeStatus ? 2 : 0,
            modifiedFiles: params.includeStatus ? ["one.txt", "folder/"] : [] }] };
        default: assert.fail(action);
      }
    } },
  }, root);
  try {
    await tick();
    assert.match(text(root), /看看哪两个对话正在改同一份文件/);
    assert.doesNotMatch(text(root), /无法解析符号链接|部分目录未提供实际位置/);
    assert.equal(calls.filter(call => call.includeStatus === true).length, 0);
    button(root, "展开改动列表 (2)").click();
    await tick();
    const card = root.querySelector(".wt-card")!;
    const fileList = root.querySelector(".wt-file-list") as FakeElement & { scrollTop: number };
    assert.ok(fileList);
    fileList.scrollTop = 44;
    assert.match(text(fileList), /折叠目录/);
    assert.equal(calls.filter(call => call.includeStatus === true && call.path === "/repo").length, 1);
    button(root, "Current").click();
    await tick();
    assert.deepEqual(opened, ["s"]);

    doc.visibilityState = "hidden";
    const visibility = { type: "visibilitychange", preventDefault() {}, stopPropagation() {} };
    doc.dispatchEvent(visibility);
    const beforeHidden = calls.length;
    subscriptions.get("session:s")?.();
    subscriptions.get("session:s2")?.();
    t.mock.timers.tick(91_000);
    await tick();
    assert.equal(calls.length, beforeHidden);
    doc.visibilityState = "visible";
    doc.dispatchEvent(visibility);
    failDetails = true;
    t.mock.timers.tick(1800);
    await tick();
    assert.equal(calls.slice(beforeHidden).filter(call => call.action === "sessions.list").length, 1);
    assert.equal(root.querySelector(".wt-card"), card);
    assert.equal(root.querySelector(".wt-file-list"), fileList);
    assert.equal(fileList.scrollTop, 44);
    assert.match(text(root), /detail unavailable/);
    const beforeRetry = calls.length;
    failDetails = false;
    button(root, "重试该仓库").click();
    await tick();
    assert.deepEqual(calls.slice(beforeRetry), [{ action: "workspace.worktrees", path: "/repo", includeStatus: true }]);
    assert.doesNotMatch(text(root), /detail unavailable/);
    assert.equal(root.querySelector(".wt-file-list"), fileList);
  } finally {
    cleanup();
  }
});

test("worktree index merges case-insensitive volumes and mixed canonicalId + realpath entries without splitting", () => {
  const s1 = { id: "s1", cwd: "/repo/main", title: "Session 1" };
  const ci = aggregateWorkspaceData({
    allSessions: [s1],
    scannedSessions: [s1],
    sessionById: new Map([["s1", s1]]),
    conflictsResp: {
      worktrees: [{ worktree: "/repo/main", branch: "main", sessions: [s1], dirtyCount: 1, modifiedFiles: ["a.js"] }],
      sharedWorktrees: [],
      fileConflicts: [],
    },
    worktreeResults: [{
      ok: true,
      queryKey: "/repo/main",
      queryPath: "/repo/main",
      includeStatus: true,
      data: {
        isGitRepo: true,
        filesystem: { platform: "macos", caseSensitive: false },
        repoCommonDir: "/Real/Main/.git",
        worktrees: [{ path: "/Repo/Main", realpath: "/Real/Main", branch: "main", dirtyCount: 1, stagedCount: 1, modifiedFiles: ["a.js"] }],
      },
    }],
  });
  assert.equal(ci.repos.length, 1);
  assert.equal(ci.repos[0].worktrees.length, 1);
  assert.equal(ci.repos[0].worktrees[0].sessions.length, 1);
  assert.equal(ci.repos[0].worktrees[0].stagedCount, 1);

  const s2 = { id: "s2", cwd: "/repo/link", title: "Session 2" };
  const mixed = aggregateWorkspaceData({
    allSessions: [s2],
    scannedSessions: [s2],
    sessionById: new Map([["s2", s2]]),
    conflictsResp: {
      worktrees: [{ worktree: "/repo/link", canonicalId: "tree-1", realpath: "/actual/repo", branch: "main", sessions: [s2], dirtyCount: 1, modifiedFiles: ["b.js"] }],
      sharedWorktrees: [],
      fileConflicts: [],
    },
    worktreeResults: [{
      ok: true,
      queryKey: "/actual/repo",
      queryPath: "/actual/repo",
      includeStatus: true,
      data: {
        isGitRepo: true,
        repoCommonDir: "/actual/repo/.git",
        worktrees: [{ path: "/actual/repo", realpath: "/actual/repo", branch: "main", dirtyCount: 1, stagedCount: 2, modifiedFiles: ["b.js"] }],
      },
    }],
  });
  assert.equal(mixed.repos.length, 1);
  assert.equal(mixed.repos[0].worktrees.length, 1);
  assert.equal(mixed.repos[0].worktrees[0].sessions.length, 1);
  assert.equal(mixed.repos[0].worktrees[0].stagedCount, 2);
});

test("force refresh while collapsed invalidates cached status and expired conflict cache does not schedule 0ms loops", async t => {
  const scheduledDelays: number[] = [];
  const origSetTimeout = globalThis.setTimeout;
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000 });
  const wrappedSetTimeout = globalThis.setTimeout;
  Object.defineProperty(globalThis, "setTimeout", {
    configurable: true,
    value: ((fn: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) => {
      scheduledDelays.push(Number(delay ?? 0));
      return wrappedSetTimeout(fn, delay, ...args);
    }) as typeof setTimeout,
  });
  t.after(() => Object.defineProperty(globalThis, "setTimeout", { configurable: true, value: origSetTimeout }));

  const doc = Object.assign(new FakeDocument(), { visibilityState: "visible" });
  const root = doc.createElement("section");
  doc.body.append(root);
  let files = ["old-file.js"];
  let statusCalls = 0;
  let failConflicts = false;
  let slowWorktrees = false;
  const refs = [{ id: "s1", cwd: "/repo", title: "One" }];
  const cleanup = frame.mount({
    activeSessionId: () => "s1",
    storage: { get: async () => ({}) },
    core: { async request(action: string, params: { includeStatus?: boolean }) {
      switch (action) {
        case "sessions.list": return { items: refs };
        case "workspace.conflicts":
          if (failConflicts) throw Error("conflicts unavailable");
          return { worktrees: [{ worktree: "/repo", repoCommonDir: "/repo/.git", branch: "main", sessions: refs, dirtyCount: files.length, modifiedFiles: [...files] }], sharedWorktrees: [], fileConflicts: [] };
        case "workspace.worktrees":
          if (params.includeStatus) statusCalls += 1;
          if (slowWorktrees) t.mock.timers.setTime(Date.now() + 16_000);
          return { isGitRepo: true, repoCommonDir: "/repo/.git", worktrees: [{ path: "/repo", branch: "main", dirtyCount: files.length, modifiedFiles: params.includeStatus ? [...files] : [] }] };
        default: assert.fail(action);
      }
    } },
  }, root);
  try {
    await tick();
    button(root, "展开改动列表 (1)").click();
    await tick();
    assert.equal(statusCalls, 1);
    assert.match(text(root), /old-file\.js/);
    button(root, "收起改动列表").click();
    await tick();

    files = ["brand-new-file.js"];
    button(root, "立即刷新").click();
    await tick();
    button(root, "展开改动列表 (1)").click();
    await tick();
    assert.equal(statusCalls, 2);
    assert.match(text(root), /brand-new-file\.js/);
    assert.doesNotMatch(text(root), /old-file\.js/);

    scheduledDelays.length = 0;
    failConflicts = true;
    slowWorktrees = true;
    button(root, "立即刷新").click();
    await tick();
    assert.ok(scheduledDelays.length > 0);
    assert.ok(scheduledDelays.every(delay => delay >= 1000), `expected no 0ms timer, got ${JSON.stringify(scheduledDelays)}`);
  } finally {
    cleanup();
  }
});

test("case-insensitive cache aliases, repository planning, fileConflicts, and single-sided canonicalId+realpath all converge cleanly", async () => {
  let reads = 0;
  const cache = createRepositoryCache(async (task: { queryPath: string }, includeStatus: boolean) => {
    reads += 1;
    return {
      ok: true,
      includeStatus,
      data: {
        isGitRepo: true,
        filesystem: { platform: "macos", caseSensitive: false },
        repoCommonDir: "/Users/alice/Repo/.git",
        worktrees: [{ path: "/Users/alice/Repo", realpath: "/Users/alice/Repo", branch: "main" }],
      },
    };
  }, { now: () => 1000, ttlMs: 60_000 });
  await cache.load({ queryKey: "/Users/alice/Repo", queryPath: "/Users/alice/Repo" });
  await cache.load({ queryKey: "/Users/alice/repo", queryPath: "/Users/alice/repo" });
  assert.equal(reads, 1, "mixed-case alias on case-insensitive macOS volume must hit repository cache");

  const planned = planRepositories({
    filesystem: { platform: "macos", caseSensitive: false },
    worktrees: [
      { worktree: "/Users/alice/Repo", realpath: "/Users/alice/Repo", repoCommonDir: "/Users/alice/Repo/.git" },
      { worktree: "/Users/alice/repo-wt", realpath: "/Users/alice/repo-wt", repoCommonDir: "/Users/alice/repo/.git" },
    ],
  }, [], ["/Users/alice/repo"], false);
  assert.equal(planned.length, 1, "case-insensitive conflicts.filesystem must deduplicate repo tasks and watched paths");

  const leftCi = createWorktreeIndex([
    { path: "/Users/alice/Repo", canonicalId: "id1", realpath: "/Real/Repo", filesystem: { platform: "macos", caseSensitive: false } },
    { path: "/Users/alice/repo", realpath: "/Real/repo" },
  ]);
  assert.equal(leftCi({ path: "/Users/alice/repo", realpath: "/Real/repo" }).key, "id:id1");

  const rightCi = createWorktreeIndex([
    { path: "/Users/alice/Repo", canonicalId: "id1", realpath: "/Real/Repo" },
    { path: "/Users/alice/repo", realpath: "/Real/repo", filesystem: { platform: "macos", caseSensitive: false } },
  ]);
  assert.equal(rightCi({ path: "/Users/alice/repo", realpath: "/Real/repo", filesystem: { platform: "macos", caseSensitive: false } }).key, "id:id1");

  const cs = createWorktreeIndex([
    { path: "/repo/A", canonicalId: "idA", realpath: "/real/A" },
    { path: "/repo/a", realpath: "/real/a" },
  ]);
  assert.equal(cs({ path: "/repo/a", realpath: "/real/a" }).key, "/real/a");

  const watched = aggregateWorkspaceData({
    allSessions: [{ id: "s1", cwd: "/Users/alice/Repo", title: "One" }],
    scannedSessions: [{ id: "s1", cwd: "/Users/alice/Repo", title: "One" }],
    sessionById: new Map([["s1", { id: "s1", cwd: "/Users/alice/Repo", title: "One" }]]),
    watchedPaths: ["/Users/alice/REPO"],
    conflictsResp: {
      filesystem: { platform: "macos", caseSensitive: false },
      worktrees: [{ worktree: "/Users/alice/Repo", repoCommonDir: "/Users/alice/Repo/.git", branch: "main", sessions: [{ id: "s1" }] }],
      sharedWorktrees: [],
      fileConflicts: [],
    },
    worktreeResults: [{
      ok: true,
      queryKey: "/users/alice/repo/.git",
      queryPath: "/Users/alice/Repo",
      includeStatus: false,
      data: {
        isGitRepo: true,
        filesystem: { platform: "macos", caseSensitive: false },
        repoCommonDir: "/Users/alice/Repo/.git",
        worktrees: [{ path: "/Users/alice/Repo", branch: "main" }],
      },
    }],
  });
  assert.equal(watched.repos.length, 1);
  assert.equal(watched.repos[0].source, "both");
  assert.deepEqual(watched.watchedStatuses, [{ path: "/Users/alice/REPO", status: "ok", detail: "已关联仓库「Repo」" }]);
});


test("path identity notice requires separate directories with active sessions", async () => {
  const { hasPathIdentityNotice } = await import(pathToFileURL(resolve("../plugins/worktree-src/src/model/coverage.js")).href);
  const stats = { gitSessionCount: 2, worktreeCount: 2, pathIdentityLimited: true };
  const repos = [{ worktrees: [{ sessions: ["a"] }, { sessions: ["b"] }] }];
  assert.equal(hasPathIdentityNotice({ stats, repos }), true);
  assert.equal(hasPathIdentityNotice({ stats: { ...stats, pathIdentityLimited: false }, repos }), false);
  assert.equal(hasPathIdentityNotice({ stats: { ...stats, worktreeCount: 1 }, repos }), false);
  assert.equal(hasPathIdentityNotice({ stats, repos: [{ worktrees: [{ sessions: ["a", "b"] }, { sessions: [] }] }] }), false);
});

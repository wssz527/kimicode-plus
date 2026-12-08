import { normalizePathKey, repoIdentity, worktreeIdentity } from "../model/path-key.js";

export const REPOSITORY_TTL_MS = 90_000;
const FAILURE_TTL_MS = 15_000;
const MAX_REPOSITORIES = 96;

export function createRepositoryCache(read, { now = Date.now, ttlMs = REPOSITORY_TTL_MS, limit = MAX_REPOSITORIES } = {}) {
  const entries = new Map();
  const aliases = new Map();
  const ciAliases = new Map();

  function resolveKey(queryKey, queryPath = "") {
    const normPath = queryPath ? normalizePathKey(queryPath) : "";
    return aliases.get(queryKey)
      || (normPath ? aliases.get(normPath) : "")
      || (typeof queryKey === "string" && queryKey ? ciAliases.get(queryKey.toLowerCase()) : "")
      || (normPath ? ciAliases.get(normPath.toLowerCase()) : "")
      || queryKey;
  }

  function getEntry(task) {
    const requested = resolveKey(task.queryKey, task.queryPath);
    let entry = entries.get(requested);
    if (!entry) entry = { metadata: null, status: null, pending: new Map(), updatedAt: 0, aliases: new Set(), ciAliases: new Set() };
    entries.delete(requested);
    entries.set(requested, entry);
    if (entries.size > limit) {
      const [oldKey, oldEntry] = entries.entries().next().value;
      for (const alias of oldEntry.aliases) if (aliases.get(alias) === oldKey) aliases.delete(alias);
      for (const alias of oldEntry.ciAliases) if (ciAliases.get(alias) === oldKey) ciAliases.delete(alias);
      entries.delete(oldKey);
    }
    return { entry, key: requested };
  }

  function load(task, includeStatus = false, force = false) {
    const { entry, key } = getEntry(task);
    const kind = includeStatus ? "status" : "metadata";
    const cached = includeStatus ? entry.status : entry.metadata;
    const withTask = result => ({ ...result, ...task, includeStatus: result.includeStatus });
    if (!force && cached && cached.expiresAt > now()) return Promise.resolve(withTask(cached.result));
    const pending = entry.pending.get(kind);
    if (pending) return pending.then(withTask);

    const operation = (async () => {
      const result = await read(task, includeStatus);
      const expiresAt = now() + (result.ok ? ttlMs : Math.min(ttlMs, FAILURE_TTL_MS));
      entry.updatedAt = now();
      entry[kind] = { result, expiresAt };
      if (force && !includeStatus && entry.status) entry.status.expiresAt = 0;
      if (result.ok && result.data?.isGitRepo && entries.get(key) === entry) {
        const filesystem = result.data.filesystem;
        const caseInsensitive = filesystem?.caseSensitive === false;
        for (const alias of [
          task.queryKey,
          normalizePathKey(task.queryPath, filesystem),
          normalizePathKey(task.queryPath),
          repoIdentity(result.data).key,
          ...(result.data.worktrees || []).flatMap(tree => {
            const scoped = filesystem ? { filesystem, ...tree } : tree;
            return [worktreeIdentity(scoped).key, normalizePathKey(tree.path, filesystem), normalizePathKey(tree.path)];
          }),
        ]) {
          if (alias) {
            aliases.set(alias, key);
            entry.aliases.add(alias);
            if (caseInsensitive) {
              const lower = alias.toLowerCase();
              ciAliases.set(lower, key);
              entry.ciAliases.add(lower);
            }
          }
        }
        if (includeStatus) entry.metadata = { result: { ...result, includeStatus: true }, expiresAt };
      }
      return result;
    })().finally(() => entry.pending.delete(kind));
    entry.pending.set(kind, operation);
    return operation.then(withTask);
  }

  function invalidate(queryKey) {
    const entry = entries.get(resolveKey(queryKey));
    if (entry?.metadata) entry.metadata.expiresAt = 0;
    if (entry?.status) entry.status.expiresAt = 0;
  }

  function invalidateAll() {
    for (const entry of entries.values()) {
      if (entry.metadata) entry.metadata.expiresAt = 0;
      if (entry.status) entry.status.expiresAt = 0;
    }
  }

  function nextExpiry() {
    let earliest = Infinity;
    for (const { metadata, status } of entries.values()) {
      if (metadata?.expiresAt > now()) earliest = Math.min(earliest, metadata.expiresAt);
      if (status?.expiresAt > now()) earliest = Math.min(earliest, status.expiresAt);
    }
    return earliest;
  }

  return { load, invalidate, invalidateAll, nextExpiry };
}

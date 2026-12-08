const drive = /^[a-z]:/i;
const unc = /^(?:\\\\|\/\/)[^\\/]+[\\/][^\\/]+/;

export function isAbsolutePath(raw) {
  const path = typeof raw === "string" ? raw.trim() : "";
  return Boolean(path && path.length <= 2000 && !path.includes("\0")
    && (path.startsWith("/") || /^[a-z]:[\\/]/i.test(path) || unc.test(path)));
}

export function normalizePathKey(raw, filesystem = {}) {
  const path = typeof raw === "string" ? raw : "";
  if (!path.trim()) return "";
  const windows = filesystem.platform === "windows" || filesystem.platform === "win32"
    || (filesystem.platform == null && (drive.test(path) || unc.test(path)));
  const normalized = windows ? path.replaceAll("\\", "/") : path;
  const rooted = normalized.match(windows ? /^(?:[a-z]:\/|\/\/[^/]+\/[^/]+\/?|\/)/i : /^\//);
  const root = rooted?.[0] ?? "";
  const segments = [];
  for (const part of normalized.slice(root.length).split("/")) {
    if (!part || part === ".") continue;
    if (part === ".." && segments.length && segments.at(-1) !== "..") segments.pop();
    else if (part !== ".." || !root) segments.push(part);
  }
  let key = root + segments.join("/");
  if (key.startsWith("//")) key = key.replace(/\/$/, "");
  if (windows && drive.test(key)) key = key[0].toLowerCase() + key.slice(1);
  return (filesystem.caseSensitive ?? !windows) ? key : key.toLowerCase();
}

function filesystemHints(record) {
  return {
    platform: record?.filesystem?.platform ?? record?.platform,
    caseSensitive: record?.filesystem?.caseSensitive ?? record?.caseSensitive ?? record?.pathCaseSensitive,
  };
}

export function worktreeIdentity(record, fallbackPath = "") {
  const entry = typeof record === "string" ? { path: record } : record ?? {};
  const path = String(entry.path || entry.worktree || fallbackPath || "");
  const filesystem = filesystemHints(entry);
  const lexical = normalizePathKey(path, filesystem);
  const canonical = entry.canonicalPath || entry.realpath || entry.realPath || entry.worktreeRealPath;
  const canonicalId = entry.canonicalId ?? entry.canonicalPathId ?? entry.realpathId ?? entry.realPathId ?? entry.worktreeId;
  const canonicalKey = normalizePathKey(canonical, filesystem);
  const hasId = (typeof canonicalId === "string" && canonicalId.length > 0) || Number.isFinite(canonicalId);
  return {
    path,
    lexical,
    canonical: typeof canonical === "string" ? canonical : "",
    canonicalKey,
    hasId,
    caseInsensitive: filesystem.caseSensitive === false,
    key: hasId ? `id:${canonicalId}` : canonicalKey || lexical,
    authoritative: hasId || Boolean(canonicalKey),
  };
}

export function repoIdentity(record) {
  const rawPath = String(record?.repoCommonDir || record?.commonDir || "");
  const id = record?.canonicalRepoId ?? record?.repoCommonDirId;
  const canonicalPath = record?.repoCommonDirRealPath || rawPath;
  return {
    key: id != null && id !== "" ? `repo-id:${id}` : normalizePathKey(canonicalPath, filesystemHints(record)),
    path: rawPath || canonicalPath,
  };
}

export function createWorktreeIndex(records) {
  const identities = records.map(record => worktreeIdentity(record));
  const canonicalToId = new Map();
  const canonicalToIdCi = new Map();
  const canonicalLowerToId = new Map();
  const register = (map, key, value) => {
    if (!key) return;
    if (!map.has(key)) map.set(key, value);
    else if (map.get(key) !== value) map.set(key, null);
  };

  for (const identity of identities) {
    if (!identity.hasId || !identity.canonicalKey) continue;
    register(canonicalToId, identity.canonicalKey, identity.key);
    if (identity.canonical) register(canonicalToId, normalizePathKey(identity.canonical), identity.key);
    register(canonicalLowerToId, identity.canonicalKey.toLowerCase(), identity.key);
    if (identity.caseInsensitive) register(canonicalToIdCi, identity.canonicalKey.toLowerCase(), identity.key);
  }

  const aliases = new Map();
  const ciAliases = new Map();
  for (const identity of identities) {
    if (!identity.authoritative) continue;
    const preferredId = !identity.hasId && identity.canonicalKey
      ? (canonicalToId.get(identity.canonicalKey)
        || (identity.caseInsensitive
          ? canonicalLowerToId.get(identity.canonicalKey.toLowerCase())
          : canonicalToIdCi.get(identity.canonicalKey.toLowerCase())))
      : null;
    const targetKey = preferredId || identity.key;
    const keys = new Set([
      identity.lexical,
      identity.canonicalKey,
      normalizePathKey(identity.path),
      identity.canonical ? normalizePathKey(identity.canonical) : "",
    ]);
    for (const key of keys) register(aliases, key, targetKey);
    if (identity.caseInsensitive) {
      for (const key of keys) if (key) register(ciAliases, key.toLowerCase(), targetKey);
    }
  }

  return (record, fallbackPath) => {
    const identity = worktreeIdentity(record, fallbackPath);
    const lookup = key => {
      if (!key) return null;
      if (aliases.has(key)) return aliases.get(key);
      return ciAliases.get(key.toLowerCase()) || null;
    };
    const alias = lookup(identity.lexical);
    const canonicalAlias = lookup(identity.canonicalKey);
    return {
      ...identity,
      key: identity.authoritative
        ? (identity.hasId ? identity.key : canonicalAlias || identity.key)
        : (alias || identity.key),
      authoritative: identity.authoritative || Boolean(alias),
    };
  };
}

function pathBasename(raw) {
  const norm = normalizePathKey(raw, { caseSensitive: true });
  if (!norm || norm === "/") return norm || "仓库";
  return norm.split("/").filter(Boolean).at(-1) || norm;
}

export function deriveRepoName(repoCommonDir, mainPath) {
  if (mainPath) {
    const base = pathBasename(mainPath);
    if (base && base !== ".git") return base;
  }
  const common = normalizePathKey(repoCommonDir, { caseSensitive: true });
  if (!common) return "未命名仓库";
  if (common.endsWith("/.git")) return pathBasename(common.slice(0, -5));
  const base = pathBasename(common);
  return base.endsWith(".git") && base.length > 4 ? base.slice(0, -4) : base;
}

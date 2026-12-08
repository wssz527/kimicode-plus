export function isWindowsPath(raw) {
  return /^[A-Za-z]:[\\/]|^[\\/]{2}[^\\/]/.test(String(raw ?? ""));
}

export function normalizeDirectoryPath(raw) {
  const input = String(raw ?? "").trim();
  if (!input) return "";
  const unc = /^[\\/]{2}[^\\/]/.test(input);
  const windows = isWindowsPath(input);
  const path = windows ? input.replace(/[\\/]+/g, "/").toLowerCase() : input;
  let root = "";
  let rest = path;
  if (unc) {
    const [server, share, ...tail] = path.slice(1).split("/");
    if (!server || !share || [server, share].some(part => part === "." || part === "..")) return "";
    root = `//${server}/${share}`;
    rest = tail.join("/");
  } else if (windows) {
    root = path.slice(0, 3);
    rest = path.slice(3);
  } else if (path.startsWith("/")) {
    root = "/";
    rest = path.slice(1);
  }
  const segments = [];
  for (const part of rest.split("/")) {
    if (!part || part === ".") continue;
    if (part !== "..") segments.push(part);
    else if (segments.length && segments.at(-1) !== "..") segments.pop();
    else if (!root) segments.push(part);
  }
  if (!root || !segments.length) return root || segments.join("/");
  return `${root}${root.endsWith("/") ? "" : "/"}${segments.join("/")}`;
}

export function isDirectoryMatch(cwd, boundDir, matchMode = "prefix") {
  return matchNormalized(normalizeDirectoryPath(cwd), normalizeDirectoryPath(boundDir), matchMode);
}

function matchNormalized(cwd, directory, mode) {
  if (!cwd || !directory || cwd.startsWith("//") !== directory.startsWith("//")) return null;
  if (cwd === directory) return { kind: "exact", specificity: directory.length };
  const prefix = directory.endsWith("/") ? directory : `${directory}/`;
  return mode !== "exact" && cwd.startsWith(prefix) ? { kind: "prefix", specificity: directory.length } : null;
}

const directoryCache = new WeakMap();

export function matchProfileForDirectory(profiles, cwd) {
  const normCwd = normalizeDirectoryPath(cwd);
  if (!normCwd || !Array.isArray(profiles) || profiles.length === 0) return null;
  const candidates = [];
  for (const profile of profiles) {
    if (!profile || typeof profile !== "object") continue;
    let cached = directoryCache.get(profile);
    if (!cached || cached.raw !== profile.directory) {
      cached = { raw: profile.directory, value: normalizeDirectoryPath(profile.directory) };
      directoryCache.set(profile, cached);
    }
    const match = matchNormalized(normCwd, cached.value, profile.matchMode);
    if (!match) continue;
    candidates.push({
      profile,
      matchType: match.kind,
      modeExactRank: profile.matchMode === "exact" ? 1 : 0,
      specificity: match.specificity,
      updatedAt: Number(profile.updatedAt) || 0,
    });
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => {
    const kindDiff = (a.matchType === "exact" ? 0 : 1) - (b.matchType === "exact" ? 0 : 1);
    if (kindDiff !== 0) return kindDiff;
    if (a.matchType === "exact" && a.modeExactRank !== b.modeExactRank) {
      return b.modeExactRank - a.modeExactRank;
    }
    if (b.specificity !== a.specificity) return b.specificity - a.specificity;
    return b.updatedAt - a.updatedAt;
  });
  return {
    profile: candidates[0].profile,
    matchType: candidates[0].matchType,
  };
}

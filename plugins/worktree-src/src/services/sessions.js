export function extractSessionCwd(sessionObj) {
  if (!sessionObj || typeof sessionObj !== "object") return "";
  const candidates = [
    sessionObj.cwd,
    sessionObj.workspace_root,
    sessionObj.workspaceRoot,
  ];
  for (const c of candidates) {
    if (typeof c === "string" && c.trim()) return c.trim();
  }
  return "";
}

export function sessionDisplayTitle(sessionObj) {
  if (!sessionObj) return "未命名会话";
  const title = typeof sessionObj.title === "string" ? sessionObj.title.trim() : "";
  if (title) return title;
  const id = typeof sessionObj.id === "string" ? sessionObj.id.trim() : "";
  return id ? `会话 ${id.slice(0, 8)}` : "未命名会话";
}

export function sortSessionsForScan(sessions, activeSessionId) {
  return [...sessions].sort((a, b) => {
    const aActive = a.id === activeSessionId ? 1 : 0;
    const bActive = b.id === activeSessionId ? 1 : 0;
    if (aActive !== bActive) return bActive - aActive;

    const aBusy = (a.busy || a.main_turn_active || a.pending_interaction) ? 1 : 0;
    const bBusy = (b.busy || b.main_turn_active || b.pending_interaction) ? 1 : 0;
    if (aBusy !== bBusy) return bBusy - aBusy;

    const aTime = parseTimestampMs(a.updated_at ?? a.updatedAt);
    const bTime = parseTimestampMs(b.updated_at ?? b.updatedAt);
    if (aTime !== bTime) return bTime - aTime;

    return String(a.id || "").localeCompare(String(b.id || ""));
  });
}

export function parseTimestampMs(raw) {
  const number = typeof raw === "number" || typeof raw === "string" && /^\d+(?:\.\d+)?$/.test(raw.trim()) ? Number(raw) : NaN;
  if (Number.isFinite(number)) return number > 0 ? (number < 1e12 ? number * 1000 : number) : 0;
  return typeof raw === "string" ? Date.parse(raw) || 0 : 0;
}

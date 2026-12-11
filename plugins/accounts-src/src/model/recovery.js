export function relayEntries(snapshot) {
  const bySession = new Map();
  const upsert = (item) => {
    if (!item || !item.sessionId) return;
    const prev = bySession.get(item.sessionId);
    if (!prev) {
      bySession.set(item.sessionId, item);
      return;
    }
    const mergedTurnId = item.turnId || prev.turnId || "";
    const mergedRev = item.contextRevision || prev.contextRevision || "";
    const mergedDetectedAt = item.detectedAt || prev.detectedAt || "";
    const eventId = mergedTurnId || mergedRev || mergedDetectedAt;
    bySession.set(item.sessionId, {
      sessionId: item.sessionId,
      title: item.title || prev.title || "",
      turnId: mergedTurnId,
      contextRevision: mergedRev,
      detectedAt: mergedDetectedAt,
      key: JSON.stringify([item.sessionId, eventId || prev.rawId || item.rawId || item.sessionId]),
      rawId: item.rawId || prev.rawId || "",
      waiting: Boolean(prev.waiting || item.waiting),
      hasEventId: Boolean(eventId),
    });
  };

  for (const entry of Array.isArray(snapshot?.entries) ? snapshot.entries : []) {
    const id = String(entry?.id || "");
    if (!entry || entry.kind === "planner" || id.startsWith("planner:")) continue;
    const attr = entry.attribution;
    if (attr && (attr.failureClass === "keepalive_probe" || (attr.providerType && attr.providerType !== "subscription"))) continue;
    const sessionId = String(entry.sessionId || (id.startsWith("session:") ? id.slice(8) : id)).trim();
    if (!sessionId) continue;
    const status = String(entry.status || "").toUpperCase();
    const note = String(entry.note || "");
    const limitNote = /^(已监听|尚未触发|未触发)/.test(note) ? "" : note;
    const reason = [entry.kind, entry.reason, limitNote, entry.code, entry.statusCode].join(" ");
    const isLimit = /\b429\b|rate[ _-]?limit|quota|限流|额度/i.test(reason);
    const turnId = String(entry.turnId || attr?.failedTurnId || "").trim();
    const contextRevision = String(entry.contextRevision || "").trim();
    const detectedAt = String(entry.detectedAt || entry.entryKey || "").trim();
    const eventId = turnId || contextRevision || detectedAt;
    upsert({
      sessionId,
      title: entry.title || "",
      turnId,
      contextRevision,
      detectedAt,
      rawId: id,
      key: JSON.stringify([sessionId, eventId || id]),
      waiting: (status === "WAITING" && (isLimit || entry.kind === "session" || entry.sessionId || id.startsWith("session:")))
        || (status === "WATCHING" && isLimit),
      hasEventId: Boolean(eventId),
    });
  }

  for (const hit of Array.isArray(snapshot?.rateLimitedSessions) ? snapshot.rateLimitedSessions : []) {
    const attr = hit?.attribution;
    if (attr && (attr.failureClass === "keepalive_probe" || (attr.providerType && attr.providerType !== "subscription"))) continue;
    const sessionId = String(hit?.sessionId || "").trim();
    if (!sessionId) continue;
    const turnId = String(hit.turnId || attr?.failedTurnId || "").trim();
    const contextRevision = String(hit.contextRevision || "").trim();
    const detectedAt = String(hit.detectedAt || "").trim();
    const eventId = turnId || contextRevision || detectedAt;
    upsert({
      sessionId,
      title: hit.title || "",
      turnId,
      contextRevision,
      detectedAt,
      rawId: `session:${sessionId}`,
      key: JSON.stringify([sessionId, eventId || `session:${sessionId}`]),
      waiting: true,
      hasEventId: Boolean(eventId),
    });
  }

  return Array.from(bySession.values());
}

export function relayStillWaiting(snapshot, key) {
  return relayEntries(snapshot).some((entry) => entry.key === key && entry.waiting);
}

export function relayAccountName(account) {
  return account?.label || account?.nickname || account?.userId || account?.id || "当前登录账号";
}

export function relayCurrentAccount(state) {
  const current = state?.accounts?.find((account) => account.current || account.id === state.currentAccountId);
  const userId = state?.currentProfile?.userId || current?.userId || "";
  const workspaceId = state?.currentProfile?.workspaceId || current?.workspaceId || "";
  const identity = userId || current?.id || state?.currentAccountId;
  return identity ? { identity, userId, workspaceId, name: relayAccountName(current || state.currentProfile) } : null;
}


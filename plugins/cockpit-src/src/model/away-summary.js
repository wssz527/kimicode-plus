const MAX_DISPLAY_ITEMS = 5;
const MAX_BASELINE_KEYS = 2000;
const MAX_TRACKED_ITEMS = 500;
const MAX_TITLE_LEN = 80;
const MAX_KEY_LEN = 160;

const BUCKETS = [
  ["approval", "approvals"],
  ["error", "stalledOrError"],
  ["suspected", "suspected"],
];

function textOf(value) {
  return typeof value === "string" ? value.trim() : "";
}

function hashToken(text) {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

function isSnapshotTrusted(snapshot) {
  if (!snapshot || typeof snapshot !== "object") return false;
  if (snapshot.disconnected) return false;
  if (snapshot.complete === false) return false;
  if (snapshot.loading) return false;
  if (snapshot.refreshing) return false;
  if (snapshot.error) return false;
  if (Number(snapshot.partialErrorCount) > 0) return false;
  return true;
}

function isValidCard(item, bucket) {
  if (!item || typeof item !== "object") return false;
  if (item.archived || item.hidden || item.ignored || item.dismissed || item.expired) return false;
  if (bucket === "approval") {
    if (item.resolved || item.answered || item.active === false) return false;
    return true;
  }
  if (item.kind === "CACHE_MISS_SPIKE" || item.level === "long_running" || item.resolved) return false;
  return true;
}

function containsSensitiveField(rawKey, item) {
  const fields = [item.command, item.reason, item.summary, item.description];
  for (const field of fields) {
    if (typeof field === "string" && field.length >= 4 && rawKey.includes(field)) {
      return true;
    }
  }
  return false;
}

function safeDisplayKey(rawKey, item, fallback) {
  if (!rawKey) return fallback;
  if (rawKey.startsWith("task:")) {
    try {
      const parsed = JSON.parse(rawKey.slice(5));
      if (Array.isArray(parsed) && parsed.length >= 11 && typeof parsed[10] === "string" && parsed[10]) {
        const redacted = parsed.slice();
        redacted[10] = `h:${hashToken(parsed[10])}`;
        const next = `task:${JSON.stringify(redacted)}`;
        return next.length > MAX_KEY_LEN ? `task:h:${hashToken(rawKey)}` : next;
      }
    } catch {
      return `task:h:${hashToken(rawKey)}`;
    }
  }
  if (rawKey.length > MAX_KEY_LEN || /\s/.test(rawKey) || containsSensitiveField(rawKey, item)) {
    return `k:${hashToken(rawKey)}`;
  }
  return rawKey;
}

function sanitizeTitle(item, sessionId) {
  const raw = textOf(item?.sessionTitle) || textOf(item?.title) || (sessionId ? `会话 ${sessionId.slice(0, 8)}` : "未命名会话");
  const collapsed = raw.replace(/\s+/g, " ").trim();
  return collapsed.length > MAX_TITLE_LEN ? `${collapsed.slice(0, MAX_TITLE_LEN - 1)}…` : collapsed;
}

function projectCard(item, bucket, orderIndex) {
  if (!isValidCard(item, bucket)) return null;
  const sessionId = textOf(item.sessionId) || textOf(item.session_id);
  const rawKey = textOf(item.key);
  const interactionId = textOf(item.interactionId) || textOf(item.interaction_id);
  const taskId = textOf(item.taskId) || textOf(item.task_id);
  const agentId = textOf(item.agentId) || textOf(item.agent_id) || "main";
  const runId = textOf(item.runId) || textOf(item.run_id);
  const turnId = textOf(item.turnId) || textOf(item.turn_id);
  const toolName = textOf(item.toolName);

  const fallbackId = bucket === "approval"
    ? (interactionId ? `${sessionId}:${interactionId}` : (toolName ? `${sessionId}:${toolName}` : ""))
    : (taskId
      ? `task:${sessionId}:${agentId}:${taskId}:${runId || Number(item.startedAtMs) || turnId || bucket}`
      : (sessionId ? `${bucket === "error" ? "stalled" : "suspected"}:${sessionId}` : ""));

  if (!rawKey && !fallbackId) return null;

  const identitySource = bucket === "approval" && interactionId
    ? `approval-id:${sessionId}:${interactionId}`
    : (rawKey || fallbackId);
  const identityHash = hashToken(identitySource);
  const dedupeHash = rawKey ? hashToken(rawKey) : identityHash;
  const baselineKey = `${bucket}:${identityHash}`;
  const safeFallback = fallbackId ? safeDisplayKey(fallbackId, item, `k:${identityHash}`) : `k:${identityHash}`;
  const key = safeDisplayKey(rawKey, item, safeFallback);
  const title = sanitizeTitle(item, sessionId);
  const turnHash = bucket === "error" && !taskId && turnId ? hashToken(turnId) : "";
  const rank = bucket === "approval" ? 0 : bucket === "error" ? 1 : 2;
  const subRank = bucket === "error" ? (item.kind === "error" ? 0 : item.kind === "recovering" ? 1 : 2) : 0;

  return { identityHash, dedupeHash, baselineKey, turnHash, key, sessionId, title, kind: bucket, rank, subRank, orderIndex };
}

function compareEntries(a, b) {
  return (a.rank - b.rank) || (a.subRank - b.subRank) || (a.orderIndex - b.orderIndex);
}

function formatSummary(summary) {
  if (!summary || summary.tracked.length === 0) return null;
  const items = summary.tracked.slice(0, MAX_DISPLAY_ITEMS).map(entry => ({
    key: entry.key,
    sessionId: entry.sessionId,
    title: entry.title,
    kind: entry.kind,
  }));
  return { items, total: summary.total };
}

export function createAwaySummary() {
  let baseline = null;
  let baselineTruncated = false;
  let summary = null;

  function read() {
    return formatSummary(summary);
  }

  function leave(snapshot) {
    if (baseline !== null) return read();
    if (!isSnapshotTrusted(snapshot)) return read();

    const nextBaseline = new Map();
    let truncated = false;
    outer: for (const [bucket, listKey] of BUCKETS) {
      const list = Array.isArray(snapshot[listKey]) ? snapshot[listKey] : [];
      for (let i = 0; i < list.length; i += 1) {
        const entry = projectCard(list[i], bucket, i);
        if (!entry) continue;
        if (!nextBaseline.has(entry.baselineKey)) {
          if (nextBaseline.size >= MAX_BASELINE_KEYS) {
            truncated = true;
            break outer;
          }
          nextBaseline.set(entry.baselineKey, entry.turnHash);
        } else if (!nextBaseline.get(entry.baselineKey) && entry.turnHash) {
          nextBaseline.set(entry.baselineKey, entry.turnHash);
        }
      }
    }

    baseline = truncated ? new Map() : nextBaseline;
    baselineTruncated = truncated;
    summary = null;
    return read();
  }

  function returnTo(snapshot) {
    if (baseline === null) return read();
    if (!isSnapshotTrusted(snapshot)) return read();

    const currentBaseline = baseline;
    const wasTruncated = baselineTruncated;
    baseline = null;
    baselineTruncated = false;

    if (wasTruncated) {
      summary = null;
      return null;
    }

    const candidates = [];
    const seen = new Set();
    let total = 0;

    for (const [bucket, listKey] of BUCKETS) {
      const list = Array.isArray(snapshot[listKey]) ? snapshot[listKey] : [];
      for (let i = 0; i < list.length; i += 1) {
        const entry = projectCard(list[i], bucket, i);
        if (!entry) continue;
        if (seen.has(entry.dedupeHash) || seen.has(entry.identityHash)) continue;
        seen.add(entry.dedupeHash);
        seen.add(entry.identityHash);

        if (currentBaseline.has(entry.baselineKey)) {
          const baseTurn = currentBaseline.get(entry.baselineKey);
          if (!baseTurn || !entry.turnHash || baseTurn === entry.turnHash) {
            continue;
          }
        }

        total += 1;
        candidates.push({
          baselineKey: entry.baselineKey,
          turnHash: entry.turnHash,
          key: entry.key,
          sessionId: entry.sessionId,
          title: entry.title,
          kind: entry.kind,
          rank: entry.rank,
          subRank: entry.subRank,
          orderIndex: entry.orderIndex,
        });
        if (candidates.length >= MAX_TRACKED_ITEMS * 2) {
          candidates.sort(compareEntries);
          candidates.length = MAX_TRACKED_ITEMS;
        }
      }
    }

    if (candidates.length === 0) {
      summary = null;
      return null;
    }

    candidates.sort(compareEntries);
    if (candidates.length > MAX_TRACKED_ITEMS) {
      candidates.length = MAX_TRACKED_ITEMS;
    }
    summary = { tracked: candidates, total };
    return read();
  }

  function update(snapshot) {
    if (!summary) return null;
    if (!isSnapshotTrusted(snapshot)) return read();

    const byBaselineKey = new Map();
    for (const entry of summary.tracked) {
      byBaselineKey.set(entry.baselineKey, entry);
    }

    const stillPresent = new Set();
    for (const [bucket, listKey] of BUCKETS) {
      const list = Array.isArray(snapshot[listKey]) ? snapshot[listKey] : [];
      for (let i = 0; i < list.length; i += 1) {
        const entry = projectCard(list[i], bucket, i);
        if (!entry) continue;
        const tracked = byBaselineKey.get(entry.baselineKey);
        if (!tracked) continue;
        if (tracked.turnHash && entry.turnHash && tracked.turnHash !== entry.turnHash) continue;
        stillPresent.add(entry.baselineKey);
      }
    }

    summary.tracked = summary.tracked.filter(entry => stillPresent.has(entry.baselineKey));
    summary.total = summary.tracked.length;
    if (summary.tracked.length === 0) {
      summary = null;
    }
    return read();
  }

  function dismiss() {
    summary = null;
    return null;
  }

  function reset() {
    baseline = null;
    baselineTruncated = false;
    summary = null;
    return null;
  }

  return { leave, returnTo, update, dismiss, reset, read };
}

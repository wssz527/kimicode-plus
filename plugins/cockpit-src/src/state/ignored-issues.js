import { taskInstanceKey, taskInstanceOfKey, normalizeTaskInstance, isDefinitelyTerminalError } from "../model/task-failure.js";
import { STORAGE_IGNORED_ISSUES } from "../services/storage.js";

export const IGNORED_RETENTION_MS = 24 * 60 * 60_000;
export const SNOOZE_DURATION_MS = 15 * 60_000;
export const IGNORED_MAX_ENTRIES = 128;
export const IGNORED_MAX_BYTES = 24 * 1024;
const MAX_CAS_RETRIES = 3;
const encoder = new TextEncoder();

function utf8Bytes(value) {
  return encoder.encode(JSON.stringify(value)).byteLength;
}

export function canDismissIssue(item, nowMs = Date.now()) {
  if (!item || typeof item !== "object") return false;
  if (item.source === "relay") return false;
  const n = normalizeTaskInstance(item, nowMs);
  const hasAnchor = Boolean(n.runId || n.startedAtMs || n.endedAtMs);
  return hasAnchor && isDefinitelyTerminalError(item, nowMs);
}

export function canSnoozeIssue(item, nowMs = Date.now()) {
  if (!item || typeof item !== "object") return false;
  if (item.source === "relay") return false;
  if (canDismissIssue(item, nowMs)) return false;
  if (item.reasonCode === "approval") return false;
  return true;
}

function instanceFromStoredRow(row, nowMs) {
  const keyField = typeof row.instanceKey === "string" ? row.instanceKey : typeof row.key === "string" ? row.key : "";
  try {
    const parts = JSON.parse(keyField);
    if (Array.isArray(parts) && parts.length === 12 && typeof parts[0] === "string") {
      return taskInstanceOfKey(keyField);
    }
  } catch { /* legacy key format */ }
  if (row.taskId !== undefined || row.sessionId !== undefined) return normalizeTaskInstance(row, nowMs);
  return null;
}

// Read both current v1-compatible shape and legacy keys into one unified entry list.
function incomingEntries(raw, nowMs) {
  if (raw === undefined || raw === null) return { valid: true, entries: [] };
  if (typeof raw !== "object" || Array.isArray(raw)) return { valid: false, entries: [] };
  if (raw.version !== undefined && raw.version !== 1) return { valid: false, entries: [] };
  const entries = [];
  for (const [group, isIgnore] of [[raw.ignored, true], [raw.snoozed, false]]) {
    if (group === undefined) continue;
    if (!Array.isArray(group)) return { valid: false, entries: [] };
    for (const row of group) {
      if (!row || typeof row !== "object") continue;
      const inst = instanceFromStoredRow(row, nowMs);
      if (!inst) continue;
      const hiddenUntilMs = isIgnore ? 0 : Number(row.expiresAt ?? row.hiddenUntilMs) || 0;
      if (!isIgnore && hiddenUntilMs <= 0) continue;
      entries.push({
        key: taskInstanceKey(inst, nowMs),
        hiddenUntilMs,
        at: isIgnore ? Number(row.ignoredAt) || nowMs : Number(row.snoozedAt) || nowMs,
        boundFrom: isIgnore && typeof row.boundFrom === "string" ? row.boundFrom : "",
        inst,
      });
    }
  }
  return { valid: true, entries };
}

function projectRow(inst, instanceKey, hiddenUntilMs, at) {
  const base = {
    key: instanceKey,
    instanceKey,
    hiddenUntilMs,
    sessionId: inst.sessionId,
    agentId: inst.agentId,
    taskId: inst.taskId,
    reasonCode: inst.reasonCode,
    level: inst.level,
  };
  if (hiddenUntilMs === 0) {
    return {
      ...base,
      ...(inst.runId ? { runId: inst.runId } : {}),
      ...(inst.turnId ? { turnId: inst.turnId } : {}),
      ...(inst.startedAtMs ? { startedAtMs: inst.startedAtMs } : {}),
      ...(inst.endedAtMs ? { endedAtMs: inst.endedAtMs } : {}),
      ignoredAt: at,
    };
  }
  return {
    ...base,
    expiresAt: hiddenUntilMs,
    snoozedAt: at,
    ...(inst.guardGen ? { source: "guard", guardGeneration: inst.guardGen } : {}),
  };
}

function mergeInstances(rec, incoming) {
  const merged = { ...rec };
  for (const key of Object.keys(incoming)) {
    const value = incoming[key];
    if ((merged[key] === "" || merged[key] === 0 || merged[key] === undefined) && value !== "" && value !== 0 && value !== undefined) {
      merged[key] = value;
    }
  }
  return merged;
}

export function createIssueHiddenStore({ ctx, onNotice, onReconcile }) {
  // One table for manual ignore (hiddenUntilMs = 0), snooze (now + 15m), and
  // auto-expired terminal items (written as hiddenUntilMs = 0 once expired).
  const records = new Map();
  const firstSeenMap = new Map();
  const removedKeys = new Set();
  let loaded = false;
  let disposed = false;
  let writeChain = Promise.resolve();
  let noCasWarned = false;

  function stateSignature() {
    return [...records.entries()].map(([k, v]) => `${k}@${v.hiddenUntilMs}`).sort().join("|");
  }

  // Returns true when local records changed beyond simple union (convergence removal).
  function mergeEntries(entries, nowMs) {
    let reconciled = false;
    for (const entry of entries) {
      if (removedKeys.has(entry.key)) continue;
      if (entry.hiddenUntilMs > 0 && entry.hiddenUntilMs <= nowMs) continue;
      if (nowMs - entry.at > IGNORED_RETENTION_MS) continue;
      const existing = records.get(entry.key);
      if (!existing) {
        records.set(entry.key, {
          hiddenUntilMs: entry.hiddenUntilMs, at: entry.at, inst: { ...entry.inst }, boundFrom: entry.boundFrom || "",
        });
      } else {
        const hiddenUntilMs = existing.hiddenUntilMs === 0 || entry.hiddenUntilMs === 0
          ? 0 : Math.max(existing.hiddenUntilMs, entry.hiddenUntilMs);
        records.set(entry.key, {
          hiddenUntilMs,
          at: Math.min(existing.at, entry.at),
          inst: mergeInstances(existing.inst, entry.inst),
          boundFrom: existing.boundFrom || entry.boundFrom || "",
        });
      }
    }
    // Deterministic convergence for bindings originating from the same no-end
    // wildcard decision: keep only the earliest completion (smallest endedAtMs).
    const winners = new Map();
    for (const [key, entry] of records) {
      if (entry.hiddenUntilMs !== 0 || !entry.boundFrom) continue;
      const prev = winners.get(entry.boundFrom);
      if (!prev || (entry.inst.endedAtMs || Number.MAX_SAFE_INTEGER) < (prev.entry.inst.endedAtMs || Number.MAX_SAFE_INTEGER)) {
        winners.set(entry.boundFrom, { key, entry });
      }
    }
    for (const [key, entry] of records) {
      if (entry.hiddenUntilMs !== 0 || !entry.boundFrom) continue;
      const win = winners.get(entry.boundFrom);
      if (win && win.key !== key) {
        records.delete(key);
        reconciled = true;
        continue;
      }
    }
    // Retire a root no-end wildcard once its confirmed binding exists.
    for (const [key, entry] of records) {
      if (entry.hiddenUntilMs !== 0 || entry.inst.endedAtMs || entry.boundFrom) continue;
      for (const [otherKey, other] of records) {
        if (otherKey === key || other.hiddenUntilMs !== 0 || !other.inst.endedAtMs) continue;
        if (other.boundFrom === key || (sameScope(entry.inst, other.inst) && !fieldConflict(entry.inst, other.inst, false))) {
          records.delete(key);
          removedKeys.add(key);
          reconciled = true;
          break;
        }
      }
    }
    return reconciled;
  }

  function pruneExpired(nowMs) {
    for (const [key, entry] of records) {
      const expiredSnooze = entry.hiddenUntilMs > 0 && entry.hiddenUntilMs <= nowMs;
      const expiredRetention = nowMs - entry.at > IGNORED_RETENTION_MS;
      if (expiredSnooze || expiredRetention) records.delete(key);
    }
  }

  function serializeTable(nowMs) {
    pruneExpired(nowMs);
    const sorted = [...records.entries()].sort((a, b) => b[1].at - a[1].at);
    let keptEntries = sorted.slice(0, IGNORED_MAX_ENTRIES);
    const build = list => ({
      version: 1,
      updatedAt: nowMs,
      ignored: list.filter(([, e]) => e.hiddenUntilMs === 0).map(([k, e]) => ({
        ...projectRow(e.inst, k, 0, e.at),
        ...(e.boundFrom ? { boundFrom: e.boundFrom } : {}),
      })),
      snoozed: list.filter(([, e]) => e.hiddenUntilMs > 0).map(([k, e]) => projectRow(e.inst, k, e.hiddenUntilMs, e.at)),
    });
    let payload = build(keptEntries);
    while (keptEntries.length && utf8Bytes(payload) > IGNORED_MAX_BYTES) {
      keptEntries = keptEntries.slice(0, -1);
      payload = build(keptEntries);
    }
    const kept = new Set(keptEntries.map(([key]) => key));
    for (const key of records.keys()) {
      if (!kept.has(key)) {
        records.delete(key);
        removedKeys.add(key);
      }
    }
    return payload;
  }

  let mergeNeedsNotify = false;

  function buildMergedPayload(raw, nowMs) {
    const parsed = incomingEntries(raw, nowMs);
    if (!parsed.valid) onNotice?.("忽略记录格式异常，已安全重置。", "warning");
    if (mergeEntries(parsed.valid ? parsed.entries : [], nowMs)) mergeNeedsNotify = true;
    return serializeTable(nowMs);
  }

  function persist(nowMs = Date.now()) {
    const run = async () => {
      if (disposed) return { saved: false, error: new Error("插件已销毁") };
      if (typeof ctx?.storage?.compareAndSet !== "function") {
        if (!noCasWarned) {
          noCasWarned = true;
          onNotice?.("当前核心不支持并发合并写入，隐藏记录仅在当前窗口生效。", "warning");
        }
        return { saved: false, error: new Error("不支持 compareAndSet") };
      }
      try {
        let currentRaw = await ctx.storage.get(STORAGE_IGNORED_ISSUES);
        for (let attempt = 0; attempt < MAX_CAS_RETRIES; attempt += 1) {
          if (disposed) return { saved: false, error: new Error("插件已销毁") };
          const nextPayload = buildMergedPayload(currentRaw, nowMs);
          try {
            const res = await ctx.storage.compareAndSet(STORAGE_IGNORED_ISSUES, currentRaw, nextPayload);
            if (disposed) return { saved: false, error: new Error("插件已销毁") };
            if (res?.swapped) {
              removedKeys.clear();
              return { saved: true, error: null };
            }
            currentRaw = res?.found ? res.current : undefined;
          } catch (err) {
            if (disposed) return { saved: false, error: err };
            return { saved: false, error: err };
          }
        }
        return { saved: false, error: new Error("忽略记录写入冲突，请重试") };
      } catch (err) {
        return { saved: false, error: err };
      }
    };
    const resultPromise = writeChain.then(run, run);
    writeChain = resultPromise.catch(() => {});
    return resultPromise.then(result => {
      if (!result.saved && !disposed) {
        onNotice?.(`忽略已在当前窗口生效，但未能保存：${result.error?.message || String(result.error || "未知错误")}`, "warning");
      }
      if (mergeNeedsNotify && !disposed) {
        mergeNeedsNotify = false;
        onReconcile?.();
      }
      return result;
    }, err => {
      mergeNeedsNotify = false;
      throw err;
    });
  }

  function sameScope(a, b) {
    return a.sessionId === b.sessionId && a.agentId === b.agentId
      && a.taskId === b.taskId && a.reasonCode === b.reasonCode && a.level === b.level;
  }

  function fieldConflict(rec, item, strictRun = true) {
    if (rec.runId && item.runId && rec.runId !== item.runId) return true;
    if (strictRun && !rec.runId && item.runId) return true;
    if (rec.startedAtMs && item.startedAtMs && rec.startedAtMs !== item.startedAtMs) return true;
    if (rec.endedAtMs && item.endedAtMs && rec.endedAtMs !== item.endedAtMs) return true;
    if (rec.turnId && item.turnId && rec.turnId !== item.turnId) return true;
    return false;
  }

  function isIgnored(item, nowMs = Date.now()) {
    if (!isDefinitelyTerminalError(item, nowMs)) return false;
    const itemInst = normalizeTaskInstance(item, nowMs);
    let matchedKey = "";
    let matched = null;
    for (const [key, entry] of records) {
      if (entry.hiddenUntilMs !== 0 || nowMs - entry.at > IGNORED_RETENTION_MS) continue;
      const rec = entry.inst;
      if (!sameScope(rec, itemInst)) continue;
      const anonymousRecord = !rec.runId && !rec.startedAtMs;
      // A timeless archive/snooze-free record only matches timeless completions
      // of the same task slot, never a new execution with explicit S or runId.
      if (anonymousRecord && (itemInst.runId || itemInst.startedAtMs)) continue;
      if (fieldConflict(rec, itemInst, true)) continue;
      matchedKey = key;
      matched = entry;
      break;
    }
    if (!matched) return false;
    const mergedInst = mergeInstances(matched.inst, itemInst);
    const nextKey = taskInstanceKey(mergedInst, nowMs);
    if (nextKey !== matchedKey) {
      records.delete(matchedKey);
      records.set(nextKey, { ...matched, inst: mergedInst, boundFrom: matched.boundFrom || matchedKey });
      removedKeys.add(matchedKey);
      void persist(nowMs);
    }
    return true;
  }

  function isSnoozed(item, nowMs = Date.now()) {
    const key = taskInstanceKey(item, nowMs);
    const entry = records.get(key);
    if (!entry) return false;
    if (entry.hiddenUntilMs > nowMs) return true;
    if (entry.hiddenUntilMs > 0) records.delete(key);
    return false;
  }

  function firstSeenAt(item, nowMs = Date.now()) {
    const key = taskInstanceKey(item, nowMs);
    const existing = firstSeenMap.get(key);
    if (existing && nowMs - existing <= IGNORED_RETENTION_MS) return existing;
    if (firstSeenMap.size >= 1024) firstSeenMap.delete(firstSeenMap.keys().next().value);
    firstSeenMap.set(key, nowMs);
    return nowMs;
  }

  function markAutoHidden(item, nowMs = Date.now()) {
    if (disposed) return;
    const key = taskInstanceKey(item, nowMs);
    const existing = records.get(key);
    if (existing && existing.hiddenUntilMs === 0) return;
    const inst = normalizeTaskInstance(item, nowMs);
    records.set(key, { hiddenUntilMs: 0, at: nowMs, inst });
    void persist(nowMs);
  }

  function resetAnonymous(item, nowMs = Date.now()) {
    if (disposed) return;
    const target = normalizeTaskInstance(item, nowMs);
    if (target.runId || target.startedAtMs) return;
    let changed = false;
    for (const [key, instKey] of [...firstSeenMap].map(([k]) => [k, taskInstanceOfKey(k)])) {
      if (instKey.sessionId === target.sessionId && instKey.agentId === target.agentId
        && instKey.taskId === target.taskId && !instKey.runId && !instKey.startedAtMs) {
        firstSeenMap.delete(key);
        changed = true;
      }
    }
    for (const [key, entry] of [...records]) {
      const rec = entry.inst;
      if (entry.hiddenUntilMs === 0 && !rec.runId && !rec.startedAtMs
        && rec.sessionId === target.sessionId && rec.agentId === target.agentId && rec.taskId === target.taskId) {
        records.delete(key);
        removedKeys.add(key);
        changed = true;
      }
    }
    if (changed) void persist(nowMs);
  }

  async function reload(nowMs = Date.now()) {
    if (disposed || typeof ctx?.storage?.get !== "function") return false;
    let raw;
    try {
      raw = await ctx.storage.get(STORAGE_IGNORED_ISSUES);
    } catch {
      loaded = true;
      return false;
    }
    if (disposed) return false;
    const before = stateSignature();
    const parsed = incomingEntries(raw, nowMs);
    if (!parsed.valid) onNotice?.("忽略记录格式异常，已安全重置。", "warning");
    mergeEntries(parsed.valid ? parsed.entries : [], nowMs);
    pruneExpired(nowMs);
    loaded = true;
    return before !== stateSignature();
  }

  async function dismissItems(items, nowMs = Date.now()) {
    if (disposed) return { count: 0, saved: false };
    let count = 0;
    for (const item of items || []) {
      if (!canDismissIssue(item, nowMs)) continue;
      const inst = normalizeTaskInstance(item, nowMs);
      const key = taskInstanceKey(inst, nowMs);
      records.set(key, { hiddenUntilMs: 0, at: nowMs, inst });
      count += 1;
    }
    if (!count) return { count: 0, saved: true };
    const result = await persist(nowMs);
    return { count, saved: result.saved };
  }

  async function snoozeItem(item, nowMs = Date.now()) {
    if (disposed || !canSnoozeIssue(item, nowMs)) return { snoozed: false, saved: true };
    const inst = normalizeTaskInstance(item, nowMs);
    records.set(taskInstanceKey(inst, nowMs), { hiddenUntilMs: nowMs + SNOOZE_DURATION_MS, at: nowMs, inst });
    const result = await persist(nowMs);
    return { snoozed: true, saved: result.saved };
  }

  function nextExpiryMs(nowMs = Date.now()) {
    let min = 0;
    for (const entry of records.values()) {
      if (entry.hiddenUntilMs > nowMs && (!min || entry.hiddenUntilMs < min)) min = entry.hiddenUntilMs;
    }
    return min;
  }

  return {
    get loaded() { return loaded; },
    reload,
    isIgnored,
    isSnoozed,
    isHidden(item, nowMs = Date.now()) {
      return isIgnored(item, nowMs) || isSnoozed(item, nowMs);
    },
    nextExpiryMs,
    nextSnoozeExpiryMs: nextExpiryMs,
    firstSeenAt,
    markAutoHidden,
    resetAnonymous,
    dismissItems,
    snoozeItem,
    dispose() {
      disposed = true;
    },
  };
}

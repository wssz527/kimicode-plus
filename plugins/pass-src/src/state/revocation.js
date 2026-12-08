const LOCAL_KEY = "ekdp:pass:revokedTombstones:v1";
let lastLocalValue;
let localRecords = new Map();

export function readRevocationTombstones() {
  try {
    const raw = globalThis.localStorage?.getItem(LOCAL_KEY) || "{}";
    if (raw === lastLocalValue) return localRecords;
    const records = new Map();
    for (const [passId, record] of Object.entries(JSON.parse(raw) || {})) {
      if (record?.passId === passId && record.sessionId && Number.isFinite(Date.parse(record.revokedAt))) {
        records.set(passId, record);
      }
    }
    lastLocalValue = raw;
    localRecords = records;
  } catch {
    // Pending revocations remain in the per-instance index when browser storage is unavailable.
  }
  return localRecords;
}

export function persistRevocationTombstone(tombstone, remove = false) {
  const records = readRevocationTombstones();
  if (remove) records.delete(tombstone.passId);
  else records.set(tombstone.passId, tombstone);
  try {
    if (!globalThis.localStorage) {
      lastLocalValue = undefined;
      return;
    }
    if (records.size) {
      const serialized = JSON.stringify(Object.fromEntries(records));
      globalThis.localStorage.setItem(LOCAL_KEY, serialized);
      lastLocalValue = serialized;
    } else {
      globalThis.localStorage.removeItem(LOCAL_KEY);
      lastLocalValue = "{}";
    }
  } catch {
    // Force a fresh storage read next time instead of trusting a stale cache key.
    lastLocalValue = undefined;
  }
}

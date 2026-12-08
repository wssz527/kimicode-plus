import { safeRedactText } from "../model/normalize.js";

const STORAGE_PROBE_KEY = "diagnostics.probeHistory.v1";
const LIMIT_BYTES = 28 * 1024;
const LIMIT_RECORDS = 60;

function unwrap(raw) {
  return raw && typeof raw === "object" && "found" in raw ? (raw.found ? raw.value : undefined) : raw;
}

function decode(raw, redactor) {
  const entries = raw?.records || raw || {};
  const records = new Map();
  let changed = false;
  for (const [key, record] of Object.entries(entries)) {
    if (typeof record?.name !== "string") continue;
    const output = safeRedactText(redactor, record.output);
    const error = safeRedactText(redactor, record.error);
    const status = record.status === "timeout" ? "timeout" : record.ok ? "passed" : "failed";
    records.set(key, { ...record, status, output, error });
    changed ||= output !== record.output || error !== record.error;
  }
  return { records, changed };
}

function compact(text) {
  return Array.from(text ?? "").slice(0, 480).join("");
}

export function serializeProbeHistory(records, redactor, updatedAt = Date.now()) {
  const sorted = [...records].sort((a, b) => (b[1].probedAt || 0) - (a[1].probedAt || 0));
  const payload = { version: 1, updatedAt, records: Object.create(null) };
  const encoder = new TextEncoder();
  let bytes = encoder.encode(JSON.stringify(payload)).length;
  let count = 0;
  for (const [key, record] of sorted) {
    if (count === LIMIT_RECORDS) break;
    const clean = {
      name: record.name,
      cwd: record.cwd || "",
      ok: Boolean(record.ok),
      status: record.status,
      latencyMs: Number(record.latencyMs) || 0,
      toolCount: record.toolCount ?? null,
      output: compact(safeRedactText(redactor, record.output)),
      error: compact(safeRedactText(redactor, record.error)),
      probedAt: Number(record.probedAt) || 0,
    };
    const size = Number(count > 0) + encoder.encode(`${JSON.stringify(key)}:${JSON.stringify(clean)}`).length;
    if (bytes + size > LIMIT_BYTES) continue;
    payload.records[key] = clean;
    bytes += size;
    count += 1;
  }
  return payload;
}

export function createProbeHistory(storage, redactor, reportError) {
  const records = new Map();
  const changes = new Map();
  let migration = false;
  let writing = null;

  async function load() {
    try {
      const saved = decode(unwrap(await storage?.get?.(STORAGE_PROBE_KEY)), redactor);
      for (const [key, record] of saved.records) if (!records.has(key)) records.set(key, record);
      migration = saved.changed;
      if (migration) await flush();
    } catch (error) {
      reportError?.(error);
    }
  }

  function record(key, value) {
    records.set(key, value);
    changes.set(key, value);
  }

  async function write() {
    while (changes.size || migration) {
      const current = new Map(changes);
      let committed = false;
      for (let attempt = 0; attempt < 4 && !committed; attempt += 1) {
        const expected = storage?.compareAndSet ? unwrap(await storage.get(STORAGE_PROBE_KEY)) : undefined;
        const merged = storage?.compareAndSet ? decode(expected, redactor).records : new Map(records);
        for (const [key, value] of current) {
          if ((merged.get(key)?.probedAt || 0) <= value.probedAt) merged.set(key, value);
        }
        const payload = serializeProbeHistory(merged, redactor);
        if (storage?.compareAndSet) {
          const result = await storage.compareAndSet(STORAGE_PROBE_KEY, expected, payload);
          committed = result?.swapped === true;
        } else {
          await storage?.set?.(STORAGE_PROBE_KEY, payload);
          committed = true;
        }
        if (committed) {
          for (const [key, value] of current) if (changes.get(key) === value) changes.delete(key);
          for (const key of records.keys()) if (!Object.hasOwn(payload.records, key) && !changes.has(key)) records.delete(key);
          for (const [key, value] of Object.entries(payload.records)) {
            if ((records.get(key)?.probedAt || 0) < value.probedAt) records.set(key, value);
          }
          migration = false;
          reportError?.(null);
        }
      }
      if (!committed) throw new Error("另一个面板正在更新探测记录，请重试");
    }
  }

  function flush() {
    if (!writing) {
      writing = write().catch(error => reportError?.(error)).finally(() => { writing = null; });
    }
    return writing;
  }

  return { records, load, record, flush };
}

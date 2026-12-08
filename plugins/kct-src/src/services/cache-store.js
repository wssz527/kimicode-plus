const CACHE_INDEX_KEY = "cache.index.v1";
const CACHE_ENTRY_PREFIX = "cache.e.v1:";
const CACHE_LIMIT = 200;
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const ENTRY_BYTE_LIMIT = 28 * 1024;
const FLUSH_DELAY_MS = 1000;
const FLUSH_MAX_BACKOFF_MS = 30000;
const FLUSH_MAX_RETRIES = 5;
const CACHE_EVENT = "ekdp-kct:cache";

export { CACHE_INDEX_KEY, CACHE_ENTRY_PREFIX };

function indexEntries(stored) {
  return Array.isArray(stored) ? stored : Array.isArray(stored?.entries) ? stored.entries : [];
}

export async function emptyCacheStorage(storage) {
  await storage.set(CACHE_INDEX_KEY, { entries: [] });
  const keys = await storage.list(CACHE_ENTRY_PREFIX);
  await Promise.all([...keys, "cache.v1"].map(key => storage.delete(key)));
}

export async function clearTranslationCache(storage, source) {
  const detail = { source, clear: null };
  window.dispatchEvent(new CustomEvent(CACHE_EVENT, { detail }));
  if (detail.clear) return detail.clear;
  await emptyCacheStorage(storage);
}

export function createCacheStore(ctx) {
  const { storage } = ctx;
  const index = new Map();
  const texts = new Map();
  const pending = new Map();
  const retired = new Set();
  let revision = 0;
  let committedRevision = 0;
  let generation = 0;
  let timer;
  let flight;
  let clearing;
  let disposed = false;
  let consecutiveFailures = 0;

  function retryDelayMs() {
    if (consecutiveFailures <= 0) return FLUSH_DELAY_MS;
    return Math.min(FLUSH_MAX_BACKOFF_MS, FLUSH_DELAY_MS * 2 ** consecutiveFailures);
  }

  function schedule() {
    if (timer || disposed || clearing || (revision === committedRevision && !retired.size)) return;
    if (consecutiveFailures > FLUSH_MAX_RETRIES) return;
    timer = setTimeout(() => {
      timer = undefined;
      void runFlush().catch(() => {});
    }, retryDelayMs());
  }

  function changed() {
    revision += 1;
    if (consecutiveFailures > 0) {
      consecutiveFailures = 0;
      clearTimeout(timer);
      timer = undefined;
    }
    schedule();
  }

  function drop(key) {
    const item = index.get(key);
    if (!item) return;
    retired.add(item.shard);
    index.delete(key);
    texts.delete(key);
    pending.delete(key);
    changed();
  }

  function prune(now = Date.now()) {
    for (const [key, item] of index) {
      if (now - item.usedAt >= CACHE_TTL_MS) drop(key);
    }
    if (index.size <= CACHE_LIMIT) return;
    const oldest = [...index].sort((a, b) => a[1].usedAt - b[1].usedAt);
    for (const [key] of oldest.slice(0, index.size - CACHE_LIMIT)) drop(key);
  }

  async function load() {
    const stored = await storage.get(CACHE_INDEX_KEY);
    for (const entry of indexEntries(stored)) {
      if (!Array.isArray(entry) || typeof entry[0] !== "string" || !Number.isFinite(entry[1])) continue;
      const [key, usedAt, suffix = key] = entry;
      if (typeof suffix !== "string") continue;
      index.set(key, { usedAt, shard: CACHE_ENTRY_PREFIX + suffix });
    }
    prune();
    const recent = [...index].sort((a, b) => b[1].usedAt - a[1].usedAt).slice(0, 20);
    await Promise.all(recent.map(([key, item]) => readShard(key, item).catch(() => {})));
  }

  async function readShard(key, item) {
    const text = await storage.get(item.shard);
    if (disposed || index.get(key) !== item) return undefined;
    if (typeof text !== "string" || !text.trim()) {
      drop(key);
      return undefined;
    }
    texts.set(key, text);
    return text;
  }

  function get(key) {
    const item = index.get(key);
    if (!item || disposed) return undefined;
    if (Date.now() - item.usedAt >= CACHE_TTL_MS) {
      drop(key);
      return undefined;
    }
    const touch = text => {
      if (text && index.get(key) === item) {
        item.usedAt = Date.now();
        changed();
        return text;
      }
      return undefined;
    };
    return texts.has(key) ? touch(texts.get(key)) : readShard(key, item).then(touch, () => undefined);
  }

  function remember(key, text) {
    if (disposed || texts.get(key) === text || new TextEncoder().encode(JSON.stringify(text)).length >= ENTRY_BYTE_LIMIT) return;
    const previous = index.get(key);
    const base = CACHE_ENTRY_PREFIX + key;
    const shard = previous || retired.has(base)
      ? `${base}:${Date.now().toString(36)}-${(++revision).toString(36)}`
      : base;
    if (previous) retired.add(previous.shard);
    index.set(key, { usedAt: Date.now(), shard });
    texts.set(key, text);
    pending.set(key, { shard, text });
    prune();
    changed();
  }

  async function commit() {
    if (revision !== committedRevision) {
      const snapshotRevision = revision;
      const snapshotGeneration = generation;
      const entries = [...index].sort((a, b) => b[1].usedAt - a[1].usedAt).map(([key, { usedAt, shard }]) => (
        shard === CACHE_ENTRY_PREFIX + key ? [key, usedAt] : [key, usedAt, shard.slice(CACHE_ENTRY_PREFIX.length)]
      ));
      const shards = [...pending];
      for (const [, { shard, text }] of shards) await storage.set(shard, text);
      if (generation !== snapshotGeneration) return;
      await storage.set(CACHE_INDEX_KEY, { entries });
      committedRevision = snapshotRevision;
      for (const [key, item] of shards) {
        if (pending.get(key) === item) pending.delete(key);
      }
    }
    if (revision !== committedRevision || clearing) return;
    const liveShards = new Set([...index.values()].map(item => item.shard));
    for (const shard of retired) {
      if (!liveShards.has(shard)) await storage.delete(shard);
      retired.delete(shard);
    }
  }

  function runFlush() {
    if (clearing) return clearing;
    if (flight) return flight;
    clearTimeout(timer);
    timer = undefined;
    flight = commit().then(
      () => {
        consecutiveFailures = 0;
      },
      error => {
        consecutiveFailures += 1;
        throw error;
      },
    ).finally(() => {
      flight = undefined;
      schedule();
    });
    return flight;
  }

  function flush() {
    consecutiveFailures = 0;
    return runFlush();
  }

  function clearMemoryCache() {
    generation += 1;
    consecutiveFailures = 0;
    clearTimeout(timer);
    timer = undefined;
    index.clear();
    texts.clear();
    pending.clear();
    retired.clear();
    committedRevision = revision;
  }

  function clear() {
    if (clearing) return clearing;
    clearMemoryCache();
    clearing = Promise.resolve(flight).catch(() => {}).then(() => emptyCacheStorage(storage)).finally(() => {
      clearing = undefined;
      schedule();
    });
    return clearing;
  }

  function dispose() {
    disposed = true;
    clearTimeout(timer);
    timer = undefined;
    void runFlush().catch(() => {});
  }

  return { get, remember, load, clear, flush, dispose, clearMemoryCache, get generation() { return generation; }, get count() { return index.size; } };
}

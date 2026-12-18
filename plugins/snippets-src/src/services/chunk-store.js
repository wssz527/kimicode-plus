import { isUnsupportedCas, same } from "../../../build/shared/storage.js";

const STORAGE_BUDGET = 28 * 1024;
const INDEX_ATTEMPTS = 12;
const LOCK_TTL_MS = 5000;
const LOCK_WAIT_MS = 5500;
const encoder = new TextEncoder();
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

function assertFits(value, label) {
  if (encoder.encode(JSON.stringify(value)).byteLength >= STORAGE_BUDGET) {
    throw new Error(`${label}超出 28 KiB 存储预算，请缩短内容后重试`);
  }
}

function componentOf(id) {
  const component = id.replace(/[%:\u0000\r\n\uD800-\uDFFF]/gu, char => `%${char.charCodeAt(0).toString(16).padStart(4, "0")}`);
  if (encoder.encode(component).length <= 190) return component;
  let hash = 0xcbf29ce484222325n;
  for (const byte of encoder.encode(component)) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  return `%${hash.toString(16).padStart(16, "0")}`;
}

function itemKey(base, id, slot) {
  return `${base}:item:${componentOf(id)}:${slot}`;
}

const legacyItemKey = (base, id) => `${base}:${String(id).replace(/[\s:]+/g, "-")}`;
const lockKeyFor = base => `${base}:lock`;

function conflict(label, id) {
  return Object.assign(new Error(`${label}「${id}」已在其他窗口更新，请重新加载后重试`), { storageNeedsReload: true });
}

function mergeItem(baseItem, localItem, remoteItem, label, id) {
  const plain = value => value && typeof value === "object" && !Array.isArray(value);
  if (!plain(baseItem) || !plain(localItem) || !plain(remoteItem)) throw conflict(label, id);
  const merged = { ...remoteItem };
  const keys = new Set([...Object.keys(baseItem), ...Object.keys(localItem), ...Object.keys(remoteItem)]);
  for (const key of keys) {
    const inBase = Object.hasOwn(baseItem, key);
    const inLocal = Object.hasOwn(localItem, key);
    const inRemote = Object.hasOwn(remoteItem, key);
    const localChanged = inBase !== inLocal || (inBase && !same(localItem[key], baseItem[key]));
    if (!localChanged) continue;
    const remoteChanged = inBase !== inRemote || (inBase && !same(remoteItem[key], baseItem[key]));
    if (!remoteChanged) {
      if (inLocal) merged[key] = localItem[key];
      else delete merged[key];
      continue;
    }
    if (!inLocal && !inRemote) continue;
    if (inLocal && inRemote && same(localItem[key], remoteItem[key])) {
      merged[key] = remoteItem[key];
      continue;
    }
    throw conflict(label, id);
  }
  return merged;
}

function mergeCollections(baseItems, desired, remoteItems, label) {
  const local = new Map();
  for (const item of desired) {
    const id = item?.id;
    if (!id || typeof id !== "string" || local.has(id)) throw new Error(`${label} ID 无效或重复`);
    local.set(id, item);
  }
  const merged = new Map();
  for (const [id, baseItem] of baseItems) {
    const inLocal = local.has(id);
    const inRemote = remoteItems.has(id);
    if (!inLocal) {
      if (inRemote && !same(remoteItems.get(id), baseItem)) throw conflict(label, id);
      continue;
    }
    const localItem = local.get(id);
    const localChanged = !same(localItem, baseItem);
    if (!inRemote) {
      if (localChanged) throw conflict(label, id);
      continue;
    }
    const remoteItem = remoteItems.get(id);
    if (!localChanged) merged.set(id, remoteItem);
    else if (same(remoteItem, baseItem)) merged.set(id, localItem);
    else merged.set(id, mergeItem(baseItem, localItem, remoteItem, label, id));
  }
  for (const [id, localItem] of local) {
    if (baseItems.has(id)) continue;
    if (remoteItems.has(id)) {
      const remoteItem = remoteItems.get(id);
      if (!same(localItem, remoteItem)) throw conflict(label, id);
      merged.set(id, remoteItem);
    } else {
      merged.set(id, localItem);
    }
  }
  for (const [id, remoteItem] of remoteItems) {
    if (!baseItems.has(id) && !local.has(id)) merged.set(id, remoteItem);
  }

  const desiredIds = [...local.keys()];
  if (same([...remoteItems.values()], [...baseItems.values()])) {
    return desiredIds.filter(id => merged.has(id)).map(id => merged.get(id));
  }
  const ordered = [...remoteItems.keys()].filter(id => merged.has(id));
  const included = new Set(ordered);
  for (let index = 0; index < desiredIds.length; index += 1) {
    const id = desiredIds[index];
    if (baseItems.has(id) || included.has(id) || !merged.has(id)) continue;
    let insertAt = ordered.length;
    for (let nextIndex = index + 1; nextIndex < desiredIds.length; nextIndex += 1) {
      const found = ordered.indexOf(desiredIds[nextIndex]);
      if (found >= 0) {
        insertAt = found;
        break;
      }
    }
    ordered.splice(insertAt, 0, id);
    included.add(id);
  }
  for (const id of merged.keys()) if (!included.has(id)) ordered.push(id);
  return ordered.map(id => merged.get(id));
}

export function createItemShardStore(storage, { indexKey, legacyKey, label = "条目" }) {
  let queue = Promise.resolve();
  let records = null;
  let baseItems = new Map();
  let oldKeys = new Set();
  const lockKey = lockKeyFor(indexKey);
  const serialize = job => {
    const result = queue.then(job);
    queue = result.catch(() => {});
    return result;
  };

  async function removeKeys(keys, renew) {
    if (typeof storage?.delete !== "function") return;
    for (const key of keys) {
      try { await renew?.(); await storage.delete(key); } catch { return; }
    }
  }

  async function decode(saved, legacy, retries = 3) {
    const keys = Array.isArray(saved?.keys) ? saved.keys : (Array.isArray(saved?.ids) ? saved.ids : []);
    const loaded = new Map();
    const stale = new Set();
    let items = [];
    const isCurrent = saved?.v === 3;
    if (isCurrent) {
      if (!saved.initialized || !Array.isArray(saved.keys) || typeof saved.slots !== "string" || !/^[01]*$/.test(saved.slots) || saved.slots.length !== keys.length) {
        throw new Error(`${label}索引格式无效`);
      }
      for (const [i, id] of keys.entries()) {
        if (typeof id !== "string" || !id || loaded.has(id)) throw new Error(`${label}索引条目无效`);
        const slot = saved.slots[i];
        const key = itemKey(indexKey, id, slot);
        const item = await storage.get(key);
        if (item?.id !== id) {
          if (retries > 0) {
            const latest = await storage.get(indexKey);
            if (!same(latest, saved)) return decode(latest, undefined, retries - 1);
          }
          throw new Error(`${label}分片未能完整读取`);
        }
        loaded.set(id, { item, slot });
        items.push(item);
      }
    } else {
      const seen = new Set();
      for (const [i, id] of keys.entries()) {
        const key = legacyItemKey(indexKey, id);
        const genKey = typeof saved?.gen === "string" && saved.gen ? `${indexKey}:chunk:${saved.gen}:${i}` : null;
        if (genKey) stale.add(genKey);
        stale.add(key);
        const item = (genKey ? await storage?.get?.(genKey) : null) ?? await storage?.get?.(key);
        if (!item || typeof item !== "object") {
          if (saved?.initialized) {
            if (retries > 0) {
              const latest = await storage.get(indexKey);
              if (!same(latest, saved)) return decode(latest, undefined, retries - 1);
            }
            throw new Error(`${label}旧分片未能完整读取`);
          }
          continue;
        }
        const stableId = String(item.id ?? id);
        if (seen.has(stableId)) continue;
        seen.add(stableId);
        items.push(item.id === stableId ? item : { ...item, id: stableId });
      }
      if (items.length === 0 && !saved?.initialized) {
        items = Array.isArray(legacy) ? legacy : (Array.isArray(legacy?.items) ? legacy.items : []);
      }
    }
    if (legacy != null) stale.add(legacyKey);
    // Old generations can contain raw bookmark text, including orphaned shards.
    if (typeof storage?.list === "function") {
      try {
        const legacyPrefix = `${indexKey}:`;
        const listed = await storage.list(legacyPrefix);
        for (const key of Array.isArray(listed) ? listed : listed?.keys ?? []) {
          if (typeof key === "string"
            && key.startsWith(legacyPrefix)
            && !key.startsWith(`${indexKey}:item:`)
            && key !== lockKey) stale.add(key);
        }
      } catch {}
    }
    return { items, records: loaded, stale, isCurrent, exists: saved != null || legacy != null, needsMigration: !isCurrent && (saved != null || legacy != null) };
  }

  async function withStoreLock(run) {
    if (typeof storage?.compareAndSet !== "function" || !storage?.get) return run(null);
    const owner = `snippets-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    const deadline = Date.now() + LOCK_WAIT_MS;
    while (true) {
      if (Date.now() >= deadline) throw new Error(`${label}存储正被其他窗口更新，请稍后重试`);
      const current = await storage.get(lockKey);
      if (current && current.owner !== owner && Number(current.expiresAt) > Date.now()) {
        await delay(5);
        continue;
      }
      let token = { owner, expiresAt: Date.now() + LOCK_TTL_MS };
      let result;
      try {
        result = await storage.compareAndSet(lockKey, current, token);
      } catch (error) {
        if (!isUnsupportedCas(error)) throw error;
        return run(null);
      }
      if (!result?.swapped) {
        await delay(5);
        continue;
      }
      try {
        return await run(async () => {
          if (token.expiresAt - Date.now() > LOCK_TTL_MS / 2) return;
          const next = { owner, expiresAt: Date.now() + LOCK_TTL_MS };
          if (!(await storage.compareAndSet(lockKey, token, next))?.swapped) {
            throw Object.assign(new Error(`${label}写入锁已转移，请重新加载`), { storageNeedsReload: true });
          }
          token = next;
        });
      } finally {
        try {
          await storage.compareAndSet(lockKey, token, null);
        } catch {}
      }
    }
  }

  async function read() {
    const [saved, legacy] = await Promise.all([storage?.get?.(indexKey), storage?.get?.(legacyKey)]);
    const decoded = await decode(saved, legacy);
    records = decoded.records;
    baseItems = new Map(decoded.items.map(item => [item.id, item]));
    oldKeys = decoded.stale;
    return { items: decoded.items, exists: decoded.exists, needsMigration: decoded.needsMigration };
  }

  async function commitIndex(saved, nextIndex, renew) {
    await renew?.();
    try {
      if (renew) return (await storage.compareAndSet(indexKey, saved, nextIndex))?.swapped;
      await storage.set(indexKey, nextIndex);
    } catch (writeError) {
      let confirmed;
      try {
        confirmed = await storage.get(indexKey);
      } catch {
        records = null;
        throw Object.assign(new Error(`${label}索引提交结果无法确认，请重新加载`, { cause: writeError }), { storageNeedsReload: true });
      }
      if (!same(confirmed, nextIndex)) throw writeError;
    }
    return true;
  }

  async function persist(items, { verify = false } = {}) {
    if (!records) throw new Error(`${label}库尚未读取`);
    if (!storage?.set) throw new Error(`${label}存储不可用`);
    return withStoreLock(async renew => {
      for (let attempt = 0; attempt < INDEX_ATTEMPTS; attempt += 1) {
        const saved = await storage.get(indexKey);
        const legacy = saved == null ? await storage.get(legacyKey) : undefined;
        const remote = await decode(saved, legacy);
        const remoteItems = new Map(remote.items.map(item => [item.id, item]));
        const merged = mergeCollections(baseItems, items, remoteItems, label);
        const mergedMap = new Map(merged.map(item => [item.id, item]));
        const next = new Map();
        const dirty = [];
        const obsolete = new Set([...oldKeys, ...remote.stale]);
        const owners = new Map([...remoteItems.keys()].map(id => [itemKey(indexKey, id, "0"), id]));
        for (const item of merged) {
          const id = item.id;
          const previous = remote.records.get(id);
          if (previous && same(previous.item, item)) {
            next.set(id, previous);
            continue;
          }
          assertFits(item, label);
          const ownerKey = itemKey(indexKey, id, "0");
          if (owners.has(ownerKey) && owners.get(ownerKey) !== id) throw new Error(`${label}分片键冲突`);
          owners.set(ownerKey, id);
          const slot = previous?.slot === "0" ? "1" : "0";
          dirty.push([itemKey(indexKey, id, slot), item]);
          next.set(id, { item, slot });
          if (previous) obsolete.add(itemKey(indexKey, id, previous.slot));
        }
        for (const [id, previous] of remote.records) {
          if (!next.has(id)) obsolete.add(itemKey(indexKey, id, previous.slot));
        }
        const nextIndex = { v: 3, initialized: true, keys: [...next.keys()], slots: [...next.values()].map(record => record.slot).join("") };
        assertFits(nextIndex, `${label}索引`);
        const activeKeys = new Set(nextIndex.keys.map((id, i) => itemKey(indexKey, id, nextIndex.slots[i])));
        const cleanupKeys = [...obsolete].filter(key => !activeKeys.has(key));
        if (same(saved, nextIndex)) {
          records = next;
          baseItems = mergedMap;
          oldKeys.clear();
          await removeKeys(cleanupKeys, renew);
          return merged;
        }
        for (const [key, item] of dirty) {
          await renew?.();
          oldKeys.add(key);
          await storage.set(key, item);
          if (verify && !same(await storage.get(key), item)) throw new Error(`${label}迁移分片读回不一致`);
        }
        if (!await commitIndex(saved, nextIndex, renew)) continue;
        records = next;
        baseItems = mergedMap;
        oldKeys.clear();
        await removeKeys(cleanupKeys, renew);
        return merged;
      }
      throw new Error(`${label}索引正被其他窗口更新，请重试`);
    });
  }

  return {
    read: () => serialize(read),
    persist: (items, options) => serialize(() => persist(items, options)),
    idle: () => queue,
  };
}

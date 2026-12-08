const STORAGE_BUDGET = 28 * 1024;
const encoder = new TextEncoder();
function same(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && same(a[key], b[key]));
}

function assertFits(value, label) {
  if (encoder.encode(JSON.stringify(value)).byteLength >= STORAGE_BUDGET) {
    throw new Error(`${label}超出 28 KiB 存储预算，请缩短内容后重试`);
  }
}

function itemKey(base, id, slot) {
  const component = id.replace(/[%:\u0000\r\n\uD800-\uDFFF]/gu, char => `%${char.charCodeAt(0).toString(16).padStart(4, "0")}`);
  const key = `${base}:item:${component}:${slot}`;
  if (encoder.encode(key).length <= 200) return key;
  let hash = 0xcbf29ce484222325n;
  for (const byte of encoder.encode(component)) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  return `${base}:item:%${hash.toString(16).padStart(16, "0")}:${slot}`;
}

const legacyItemKey = (base, id) => `${base}:${String(id).replace(/[\s:]+/g, "-")}`;

export function createItemShardStore(storage, { indexKey, legacyKey, label = "条目" }) {
  let queue = Promise.resolve();
  let records = null;
  let indexed = false;
  let oldKeys = new Set();
  let index = null;
  const serialize = job => {
    const result = queue.then(job);
    queue = result.catch(() => {});
    return result;
  };

  async function removeKeys(keys) {
    if (typeof storage?.delete !== "function") return;
    for (const key of keys) {
      try { await storage.delete(key); } catch {}
    }
  }

  async function read() {
    const [saved, legacy] = await Promise.all([storage?.get?.(indexKey), storage?.get?.(legacyKey)]);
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
        if (item?.id !== id) throw new Error(`${label}分片未能完整读取`);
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
          if (saved?.initialized) throw new Error(`${label}旧分片未能完整读取`);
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
          if (typeof key === "string" && key.startsWith(legacyPrefix) && !key.startsWith(`${indexKey}:item:`)) stale.add(key);
        }
      } catch {}
    }
    records = loaded;
    oldKeys = stale;
    indexed = isCurrent;
    index = isCurrent ? saved : null;
    return { items, exists: saved != null || legacy != null, needsMigration: !isCurrent && (saved != null || legacy != null) };
  }

  async function persist(items, { verify = false } = {}) {
    if (!records) throw new Error(`${label}库尚未读取`);
    if (!storage?.set) throw new Error(`${label}存储不可用`);
    const next = new Map();
    const dirty = [];
    const obsolete = new Set(oldKeys);
    const owners = new Map([...records.keys()].map(id => [itemKey(indexKey, id, "0"), id]));
    for (const item of items) {
      const id = item.id;
      if (!id || typeof id !== "string" || next.has(id)) throw new Error(`${label} ID 无效或重复`);
      const slotKey = itemKey(indexKey, id, "0");
      if (owners.has(slotKey) && owners.get(slotKey) !== id) throw new Error(`${label}分片键冲突`);
      owners.set(slotKey, id);
      const previous = records.get(id);
      if (previous && same(previous.item, item)) {
        next.set(id, previous);
        continue;
      }
      assertFits(item, label);
      const slot = previous?.slot === "0" ? "1" : "0";
      dirty.push([itemKey(indexKey, id, slot), item]);
      next.set(id, { item, slot });
      if (previous) obsolete.add(itemKey(indexKey, id, previous.slot));
    }
    for (const [id, previous] of records) {
      if (!next.has(id)) obsolete.add(itemKey(indexKey, id, previous.slot));
    }
    const nextIndex = { v: 3, initialized: true, keys: [...next.keys()], slots: [...next.values()].map(record => record.slot).join("") };
    assertFits(nextIndex, `${label}索引`);
    if (dirty.length === 0 && indexed && same(index, nextIndex)) {
      await removeKeys(obsolete);
      oldKeys.clear();
      return;
    }
    // A new slot never overwrites the record referenced by the committed index.
    for (const [key, item] of dirty) {
      await storage.set(key, item);
      if (verify && !same(await storage.get(key), item)) throw new Error(`${label}迁移分片读回不一致`);
    }
    try {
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
    records = next;
    indexed = true;
    index = nextIndex;
    oldKeys.clear();
    await removeKeys(obsolete);
  }

  return {
    read: () => serialize(read),
    persist: (items, options) => serialize(() => persist(items, options)),
    idle: () => queue,
  };
}

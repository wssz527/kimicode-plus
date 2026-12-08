export const LEGACY_KEY = "profiles.items";
export const INDEX_KEY = "profiles.index.v2";
export const SETTINGS_KEY = "profiles.settings";
export const HISTORY_KEY = "profiles.history";
export const STORAGE_BUDGET = 28 * 1024;
const encoder = new TextEncoder();

export function serializedBytes(value) {
  return encoder.encode(JSON.stringify(value)).length;
}

function checkBudget(value, label) {
  if (serializedBytes(value) > STORAGE_BUDGET) throw new Error(`${label}超过 28 KiB，缩短说明或减少规则后重试。`);
}

export function createProfileStorage(storage, normalize, alive = () => true) {
  let queue = Promise.resolve();
  const ensureLive = () => {
    if (!alive()) throw new Error("插件已停用");
  };
  const enqueue = operation => {
    const result = queue.then(() => { ensureLive(); return operation(); });
    queue = result.catch(() => {});
    return result;
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const obsolete = keys => Promise.allSettled(keys.map(key => storage.delete?.(key)));

  async function readIndex(index) {
    if (!index || !Array.isArray(index.records)) throw new Error("项目方案索引无法读取");
    const profiles = await Promise.all(index.records.map(record => storage.get(record.key)));
    ensureLive();
    if (profiles.some((value, i) => value?.id !== index.records[i].id)) throw new Error("项目方案记录不完整，请重试读取");
    return profiles.map(normalize);
  }

  async function publish(previous, before, profiles) {
    const original = new Map((previous?.records ?? []).map((record, index) => [record.id, [record, before[index]]]));
    const pending = [];
    const records = profiles.map(profile => {
      const old = original.get(profile.id);
      if (old && same(old[1], profile)) return old[0];
      checkBudget(profile, `方案《${profile.name}》`);
      const nonce = globalThis.crypto.getRandomValues(new Uint32Array(4)).join("-");
      const record = { id: profile.id, key: `profiles.item.${nonce}` };
      pending.push({ record, profile });
      return record;
    });
    const next = { records };
    checkBudget(next, "方案索引");
    let committed = false;
    let publishing = false;
    try {
      for (const { record, profile } of pending) {
        await storage.set(record.key, profile);
        ensureLive();
        if (!same(await storage.get(record.key), profile)) throw new Error("方案记录读回不一致");
        ensureLive();
      }
      publishing = true;
      if (storage.compareAndSet) {
        if (!(await storage.compareAndSet(INDEX_KEY, previous, next)).swapped) {
          publishing = false;
          throw new Error("另一窗口更新了项目方案，请刷新后重试");
        }
      } else {
        if (!same(await storage.get(INDEX_KEY), previous)) {
          publishing = false;
          throw new Error("另一窗口更新了项目方案，请刷新后重试");
        }
        ensureLive();
        await storage.set(INDEX_KEY, next);
      }
      if (!same(await storage.get(INDEX_KEY), next)) throw new Error("方案索引读回不一致，请刷新核对");
      committed = true;
    } finally {
      if (!committed && !publishing && alive()) await obsolete(pending.map(item => item.record.key));
    }
    const keep = new Set(records.map(record => record.key));
    if (alive()) await obsolete((previous?.records ?? []).map(record => record.key).filter(key => !keep.has(key)));
    return profiles;
  }

  async function load() {
    let index = await storage.get(INDEX_KEY);
    ensureLive();
    for (let attempt = 0; index !== undefined && attempt < 2; attempt += 1) {
      try {
        return { index, profiles: await readIndex(index) };
      } catch (error) {
        const latest = await storage.get(INDEX_KEY);
        ensureLive();
        if (attempt || same(latest, index)) throw error;
        index = latest;
      }
    }
    const legacy = await storage.get(LEGACY_KEY);
    ensureLive();
    const profiles = Array.isArray(legacy) ? legacy.map(normalize) : [];
    if (!Array.isArray(legacy)) return { index: undefined, profiles };
    try {
      await publish(undefined, [], profiles);
    } catch (error) {
      ensureLive();
      return { index: undefined, profiles, migrationError: error };
    }
    ensureLive();
    await obsolete([LEGACY_KEY]);
    return { index: await storage.get(INDEX_KEY), profiles };
  }

  return {
    load: () => enqueue(load),
    update: change => enqueue(async () => {
      const { index, profiles, migrationError } = await load();
      ensureLive();
      if (migrationError) throw migrationError;
      const next = change(profiles);
      return same(next, profiles) ? profiles : publish(index, profiles, next);
    }),
    saveSetting: settings => enqueue(() => storage.set(SETTINGS_KEY, settings)),
    saveHistory: history => enqueue(() => {
      const retained = history.slice();
      while (retained.length && serializedBytes(retained) > STORAGE_BUDGET) retained.pop();
      return storage.set(HISTORY_KEY, retained);
    }),
  };
}

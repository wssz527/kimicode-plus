import assert from "node:assert/strict";
import { test } from "node:test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

const { createItemShardStore } = await import(pathToFileURL(resolve("../plugins/snippets-src/src/services/chunk-store.js")).href);
const { createPrefs } = await import(pathToFileURL(resolve("../plugins/snippets-src/src/services/prefs.js")).href);

const indexKey = "concurrency_prompt_index";
const legacyKey = "concurrency_prompts_legacy";
const options = { indexKey, legacyKey, label: "提示词" };

function clone<T>(value: T): T {
  return value === undefined ? value : structuredClone(value);
}

function createCasStorage(seed: Record<string, unknown> = {}) {
  const data = new Map<string, unknown>(Object.entries(seed).map(([key, value]) => [key, clone(value)]));
  const casWrites: string[] = [];
  const setWrites: string[] = [];
  return {
    data,
    casWrites,
    setWrites,
    peek(key: string) {
      return clone(data.get(key));
    },
    async get(key: string) {
      return clone(data.get(key));
    },
    async set(key: string, value: unknown) {
      setWrites.push(key);
      data.set(key, clone(value));
    },
    async delete(key: string) {
      data.delete(key);
    },
    async list(prefix = "") {
      return [...data.keys()].filter(key => key.startsWith(prefix));
    },
    async compareAndSet(key: string, expected: unknown, value: unknown) {
      casWrites.push(key);
      const found = data.has(key);
      const current = data.get(key);
      const matched = expected === undefined ? !found : found && isDeepStrictEqual(current, expected);
      if (!matched) return { swapped: false, found, current: clone(current) };
      data.set(key, clone(value));
      return { swapped: true, found: true, current: clone(value) };
    },
  };
}

const initialItems = [
  { id: "p1", title: "一", body: "原文", pinned: false, useCount: 0, updatedAt: 1 },
  { id: "p2", title: "二", body: "内容", pinned: false, useCount: 0, updatedAt: 1 },
];

async function seededStorage() {
  const storage = createCasStorage();
  const seed = createItemShardStore(storage, options);
  await seed.read();
  await seed.persist(initialItems);
  storage.casWrites.length = 0;
  storage.setWrites.length = 0;
  return storage;
}

test("two item-store windows merge separate additions instead of overwriting the committed index", async () => {
  const storage = await seededStorage();
  const first = createItemShardStore(storage, options);
  const second = createItemShardStore(storage, options);
  await Promise.all([first.read(), second.read()]);

  await Promise.all([
    first.persist([{ id: "added-first", title: "甲", body: "甲" }, ...initialItems]),
    second.persist([...initialItems, { id: "added-second", title: "乙", body: "乙" }]),
  ]);

  const loaded = await createItemShardStore(storage, options).read();
  assert.deepEqual(
    new Set(loaded.items.map((item: { id: string }) => item.id)),
    new Set(["added-first", "added-second", "p1", "p2"]),
  );
  assert.ok(storage.casWrites.includes(indexKey), "index commits should use compare-and-set");
  assert.equal(storage.setWrites.some(key => key === indexKey), false, "CAS hosts should not overwrite the index");
});

test("same-item concurrent edits merge independent fields and reject conflicting fields", async () => {
  const storage = await seededStorage();
  const first = createItemShardStore(storage, options);
  const second = createItemShardStore(storage, options);
  await Promise.all([first.read(), second.read()]);

  await Promise.all([
    first.persist(initialItems.map((item: any) => item.id === "p1" ? { ...item, body: "新正文", updatedAt: 2 } : item)),
    second.persist(initialItems.map((item: any) => item.id === "p1" ? { ...item, pinned: true, useCount: 2 } : item)),
  ]);
  const merged = await createItemShardStore(storage, options).read();
  assert.deepEqual(merged.items.find((item: { id: string }) => item.id === "p1"), {
    ...initialItems[0],
    body: "新正文",
    pinned: true,
    useCount: 2,
    updatedAt: 2,
  });

  const third = createItemShardStore(storage, options);
  const fourth = createItemShardStore(storage, options);
  await Promise.all([third.read(), fourth.read()]);
  await fourth.persist(merged.items.map((item: any) => item.id === "p1" ? { ...item, title: "远端标题" } : item));
  await assert.rejects(
    third.persist(merged.items.map((item: any) => item.id === "p1" ? { ...item, title: "旧窗口标题" } : item)),
    (error: any) => error?.storageNeedsReload === true,
  );
  const preserved = await createItemShardStore(storage, options).read();
  assert.equal(preserved.items.find((item: { id: string }) => item.id === "p1").title, "远端标题");
});

test("legacy v2 generations migrate to v3 while preserving a newer window's additions", async () => {
  const storage = createCasStorage({
    [indexKey]: { v: 2, initialized: true, gen: "old", count: 2, keys: ["p1", "p2"] },
    [`${indexKey}:chunk:old:0`]: initialItems[0],
    [`${indexKey}:chunk:old:1`]: initialItems[1],
  });
  const migrating = createItemShardStore(storage, options);
  const newer = createItemShardStore(storage, options);
  await Promise.all([migrating.read(), newer.read()]);

  await newer.persist([...initialItems, { id: "p3", title: "三", body: "新增" }]);
  await migrating.persist(initialItems.map((item: any) => item.id === "p1" ? { ...item, body: "迁移修订" } : item));

  const loaded = await createItemShardStore(storage, options).read();
  assert.deepEqual(
    new Set(loaded.items.map((item: { id: string }) => item.id)),
    new Set(["p1", "p2", "p3"]),
  );
  assert.equal(loaded.items.find((item: { id: string }) => item.id === "p1").body, "迁移修订");
  assert.equal((storage.peek(indexKey) as { v: number }).v, 3);
  assert.equal(storage.data.has(`${indexKey}:chunk:old:0`), false);
});

test("preferences merge independent fields across windows without whole-object overwrite", async () => {
  const storage = createCasStorage();
  const first = createPrefs(storage);
  const second = createPrefs(storage);
  await Promise.all([first.read(), second.read()]);

  await Promise.all([
    first.persist({ exportRedactPaths: false }),
    second.persist({ exportCardScheme: "light" }),
  ]);
  const merged = await createPrefs(storage).read();
  assert.deepEqual(merged, { exportRedactPaths: false, exportCardScheme: "light" });
});

test("readers retry the refreshed index when another window recycles an old shard", async () => {
  const storage = await seededStorage();
  const reader = createItemShardStore(storage, options);
  const oldShard = `${indexKey}:item:p1:0`;
  const nextShard = `${indexKey}:item:p1:1`;
  const originalGet = storage.get.bind(storage);
  let raced = false;
  storage.get = async (key: string) => {
    if (!raced && key === oldShard) {
      raced = true;
      storage.data.set(nextShard, { ...initialItems[0], body: "另一窗口已提交" });
      storage.data.set(indexKey, { v: 3, initialized: true, keys: ["p1", "p2"], slots: "10" });
      storage.data.delete(oldShard);
    }
    return originalGet(key);
  };

  const loaded = await reader.read();
  assert.equal(raced, true);
  assert.equal(loaded.items.find((item: { id: string }) => item.id === "p1").body, "另一窗口已提交");
});

test("a writer that loses its lease cannot publish a stale shard index", async () => {
  const storage = createCasStorage();
  const store = createItemShardStore(storage, options);
  await store.read();
  const original = storage.set;
  const now = Date.now;
  let elapsed = 0;
  try {
    Date.now = () => now() + elapsed;
    storage.set = async (key, value) => {
      await original(key, value);
      elapsed += 6000;
      storage.data.set(indexKey + ":lock", { owner: "other", expiresAt: Date.now() + 5000 });
    };
    await assert.rejects(store.persist(initialItems), { storageNeedsReload: true });
    assert.equal(storage.peek(indexKey), undefined);
  } finally {
    Date.now = now;
  }
});

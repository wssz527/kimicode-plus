import assert from "node:assert/strict";
import { setImmediate as nextTurn } from "node:timers/promises";
import { test } from "node:test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { FakeDocument, type FakeElement } from "./helpers/fake-dom.js";

const notifierPath = process.env.NOTIFIER_RENDERER_PATH || resolve("../plugins/notifier/renderer.js");
const notifier = await import(pathToFileURL(notifierPath).href);
const { createAuditStore } = await import(pathToFileURL(resolve("../plugins/notifier-src/src/state/audit.js")).href);

const configKey = "notifier.config";
const auditKey = "notifier.auditLog";

function clone<T>(value: T): T {
  return value === undefined ? value : structuredClone(value);
}

function createCasStorage(seed: Record<string, unknown> = {}) {
  const data = new Map<string, unknown>(Object.entries(seed).map(([key, value]) => [key, clone(value)]));
  const casWrites: string[] = [];
  const writes: string[] = [];
  return {
    data,
    casWrites,
    writes,
    peek(key: string) {
      return clone(data.get(key));
    },
    async get(key: string) {
      return clone(data.get(key));
    },
    async set(key: string, value: unknown) {
      writes.push(key);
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

class NotifierDocument extends FakeDocument {
  createTextNode(value: string) {
    const node = this.createElement("#text");
    node.textContent = value;
    return node;
  }
}

function notifierContext(storage: ReturnType<typeof createCasStorage>) {
  return {
    storage,
    core: {
      async request(action: string) {
        if (action === "notify.channel.status") return { unlocked: true, channels: {} };
        return {};
      },
    },
  };
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function textOf(node: FakeElement): string {
  return node.textContent + node.children.map(textOf).join("");
}

function channelRoots(root: FakeElement, label: string) {
  const card = root.querySelectorAll(".nt-card").find(node => textOf(node).includes(label));
  assert.ok(card, `missing channel card ${label}`);
  return {
    confirmDelete() {
      const trigger = card.querySelectorAll("button").find(node => textOf(node) === "删除");
      assert.ok(trigger, `missing delete button for ${label}`);
      trigger.click();
      const confirm = card.querySelectorAll("button").find(node => textOf(node) === "确认删除");
      assert.ok(confirm, `missing confirmation for ${label}`);
      confirm.click();
    },
  };
}

async function settle() {
  for (let index = 0; index < 8; index += 1) await nextTurn();
}

async function waitFor(predicate: () => boolean, label: string) {
  for (let index = 0; index < 80; index += 1) {
    if (predicate()) return;
    await nextTurn();
  }
  assert.fail(`timed out waiting for ${label}`);
}

test("two notifier settings windows merge independent channel and rule edits without replacing the whole config", async t => {
  const storage = createCasStorage({
    [configKey]: {
      channels: [
        { id: "alpha", name: "渠道甲", type: "custom", enabled: true, hasUrl: true },
        { id: "beta", name: "渠道乙", type: "custom", enabled: true, hasUrl: true },
      ],
      filters: { cooldownSec: 30 },
      audio: { masterVolume: 70 },
    },
  });
  const firstDoc = new NotifierDocument();
  const secondDoc = new NotifierDocument();
  const firstRoot = firstDoc.createElement("div");
  const secondRoot = secondDoc.createElement("div");
  firstDoc.body.append(firstRoot);
  secondDoc.body.append(secondRoot);

  const unmountFirst = await notifier.renderSettings(notifierContext(storage), firstRoot);
  const unmountSecond = await notifier.renderSettings(notifierContext(storage), secondRoot);
  t.after(() => {
    unmountFirst();
    unmountSecond();
  });
  await settle();

  const firstSwitch = firstRoot.querySelectorAll("input")
    .find(node => node.getAttribute("aria-label") === "启用 渠道甲") as FakeElement & { checked: boolean };
  const secondSwitch = secondRoot.querySelectorAll("input")
    .find(node => node.getAttribute("aria-label") === "启用 渠道乙") as FakeElement & { checked: boolean };
  assert.ok(firstSwitch && secondSwitch);

  firstSwitch.checked = false;
  firstSwitch.dispatchEvent({ type: "change", target: firstSwitch, preventDefault() {}, stopPropagation() {} });
  secondSwitch.checked = false;
  secondSwitch.dispatchEvent({ type: "change", target: secondSwitch, preventDefault() {}, stopPropagation() {} });
  await settle();

  const saved = storage.peek(configKey) as { channels: Array<{ id: string; enabled: boolean }> };
  assert.deepEqual(
    Object.fromEntries(saved.channels.map(channel => [channel.id, channel.enabled])),
    { alpha: false, beta: false },
  );
  assert.ok(storage.casWrites.includes(configKey), "config writes should use optimistic compare-and-set");
});

test("notifier audit append, append recovery and clear preserve other-window events", async () => {
  const storage = createCasStorage();
  const makeStore = (state: Record<string, unknown>) => createAuditStore({
    ctx: { storage, log() {} },
    state,
    isDisposed: () => false,
    bump() {},
    errorText: (error: unknown) => String((error as Error)?.message || error),
    setNotice() {},
  });
  const firstState: Record<string, unknown> = { auditLog: [], auditError: "" };
  const secondState: Record<string, unknown> = { auditLog: [], auditError: "" };
  const first = makeStore(firstState);
  const second = makeStore(secondState);
  await Promise.all([first.loadAuditLog(), second.loadAuditLog()]);

  await Promise.all([
    first.appendAudit({ id: "first", kind: "webhook", event: "turn_completed", status: "ok", at: 10 }),
    second.appendAudit({ id: "second", kind: "sound", event: "approval_needed", status: "ok", at: 11 }),
  ]);
  const afterAppend = storage.peek(auditKey) as Array<{ id: string }>;
  assert.deepEqual(new Set(afterAppend.map(entry => entry.id)), new Set(["first", "second"]));

  const staleState: Record<string, unknown> = { auditLog: [], auditError: "" };
  const stale = makeStore(staleState);
  await stale.loadAuditLog();
  await second.appendAudit({ id: "third", kind: "webhook", event: "turn_completed", status: "ok", at: 12 });
  await stale.clearAuditLog();
  const afterClear = storage.peek(auditKey) as Array<{ id: string }>;
  assert.deepEqual(afterClear.map(entry => entry.id), ["third"]);
});

test("channel deletion commits the config removal before deleting credentials and preserves other-window edits", async t => {
  const storage = createCasStorage({
    [configKey]: {
      channels: [
        { id: "alpha", name: "渠道甲", type: "custom", enabled: true, hasUrl: true },
        { id: "beta", name: "渠道乙", type: "custom", enabled: true, hasUrl: true },
      ],
      filters: { cooldownSec: 30 },
      audio: { masterVolume: 70 },
    },
  });
  const events: string[] = [];
  const originalCas = storage.compareAndSet.bind(storage);
  storage.compareAndSet = async (key, expected, value) => {
    const result = await originalCas(key, expected, value);
    if (result.swapped && key === configKey) {
      const channels = (value as { channels?: Array<{ id: string }> })?.channels || [];
      events.push(channels.some(channel => channel.id === "alpha") ? "config-commit" : "config-remove");
    }
    return result;
  };
  const credentialStarted = deferred<void>();
  const credentialRelease = deferred<void>();
  let credentialDeletes = 0;
  const ctx = {
    storage,
    core: {
      async request(action: string) {
        if (action === "notify.channel.status") {
          return { unlocked: true, channels: { alpha: { hasUrl: true }, beta: { hasUrl: true } } };
        }
        if (action === "notify.channel.delete") {
          credentialDeletes += 1;
          events.push("credential-delete");
          credentialStarted.resolve();
          await credentialRelease.promise;
          return { deleted: true };
        }
        return {};
      },
    },
  };
  const firstDoc = new NotifierDocument();
  const secondDoc = new NotifierDocument();
  const firstRoot = firstDoc.createElement("div");
  const secondRoot = secondDoc.createElement("div");
  firstDoc.body.append(firstRoot);
  secondDoc.body.append(secondRoot);
  const unmountFirst = await notifier.renderSettings(ctx, firstRoot);
  const unmountSecond = await notifier.renderSettings(ctx, secondRoot);
  t.after(() => {
    unmountFirst();
    unmountSecond();
  });
  await settle();

  channelRoots(firstRoot, "渠道甲").confirmDelete();
  await credentialStarted.promise;
  assert.deepEqual(events, ["config-remove", "credential-delete"]);
  assert.deepEqual(
    (storage.peek(configKey) as { channels: Array<{ id: string }> }).channels.map(channel => channel.id),
    ["beta"],
  );

  const secondSwitch = secondRoot.querySelectorAll("input")
    .find(node => node.getAttribute("aria-label") === "启用 渠道乙") as FakeElement & { checked: boolean };
  assert.ok(secondSwitch);
  secondSwitch.checked = false;
  secondSwitch.dispatchEvent({ type: "change", target: secondSwitch, preventDefault() {}, stopPropagation() {} });
  await waitFor(
    () => (storage.peek(configKey) as { channels: Array<{ id: string; enabled: boolean }> })
      .channels.some(channel => channel.id === "beta" && channel.enabled === false),
    "other-window channel toggle",
  );
  credentialRelease.resolve();
  await settle();

  assert.equal(credentialDeletes, 1);
  const finalConfig = storage.peek(configKey) as {
    channels: Array<{ id: string; enabled: boolean; hasUrl: boolean }>;
    filters: { cooldownSec: number };
    audio: { masterVolume: number };
  };
  assert.deepEqual(
    finalConfig.channels.map(channel => ({ id: channel.id, enabled: channel.enabled, hasUrl: channel.hasUrl })),
    [{ id: "beta", enabled: false, hasUrl: true }],
  );
  assert.equal(finalConfig.filters.cooldownSec, 30);
  assert.equal(finalConfig.audio.masterVolume, 70);
});

test("credential cleanup failure restores only the removed channel via CAS and allows a clean retry", async t => {
  const storage = createCasStorage({
    [configKey]: {
      channels: [
        { id: "alpha", name: "渠道甲", type: "custom", enabled: true, hasUrl: true },
        { id: "beta", name: "渠道乙", type: "custom", enabled: true, hasUrl: true },
      ],
      filters: { cooldownSec: 30 },
      audio: { masterVolume: 70 },
    },
  });
  const firstDeleteStarted = deferred<void>();
  const firstDeleteResult = deferred<unknown>();
  let credentialDeletes = 0;
  const ctx = {
    storage,
    core: {
      async request(action: string) {
        if (action === "notify.channel.status") {
          return { unlocked: true, channels: { alpha: { hasUrl: true }, beta: { hasUrl: true } } };
        }
        if (action === "notify.channel.delete") {
          credentialDeletes += 1;
          if (credentialDeletes === 1) {
            firstDeleteStarted.resolve();
            return firstDeleteResult.promise;
          }
          return { deleted: true };
        }
        return {};
      },
    },
  };
  const firstDoc = new NotifierDocument();
  const secondDoc = new NotifierDocument();
  const firstRoot = firstDoc.createElement("div");
  const secondRoot = secondDoc.createElement("div");
  firstDoc.body.append(firstRoot);
  secondDoc.body.append(secondRoot);
  const unmountFirst = await notifier.renderSettings(ctx, firstRoot);
  const unmountSecond = await notifier.renderSettings(ctx, secondRoot);
  t.after(() => {
    unmountFirst();
    unmountSecond();
  });
  await settle();

  channelRoots(firstRoot, "渠道甲").confirmDelete();
  await firstDeleteStarted.promise;
  assert.deepEqual(
    (storage.peek(configKey) as { channels: Array<{ id: string }> }).channels.map(channel => channel.id),
    ["beta"],
  );

  const secondSwitch = secondRoot.querySelectorAll("input")
    .find(node => node.getAttribute("aria-label") === "启用 渠道乙") as FakeElement & { checked: boolean };
  assert.ok(secondSwitch);
  secondSwitch.checked = false;
  secondSwitch.dispatchEvent({ type: "change", target: secondSwitch, preventDefault() {}, stopPropagation() {} });
  await waitFor(
    () => (storage.peek(configKey) as { channels: Array<{ id: string; enabled: boolean }> })
      .channels.some(channel => channel.id === "beta" && channel.enabled === false),
    "other-window edit before credential failure",
  );

  firstDeleteResult.reject(new Error("vault cleanup unavailable"));
  await waitFor(
    () => (storage.peek(configKey) as { channels: Array<{ id: string; enabled: boolean }> })
      .channels.some(channel => channel.id === "alpha"),
    "removed channel restoration",
  );
  const restored = storage.peek(configKey) as {
    channels: Array<{ id: string; enabled: boolean; hasUrl: boolean }>;
  };
  assert.deepEqual(restored.channels.map(channel => channel.id), ["alpha", "beta"]);
  assert.equal(restored.channels.find(channel => channel.id === "alpha")?.hasUrl, true);
  assert.equal(restored.channels.find(channel => channel.id === "beta")?.enabled, false);
  assert.equal(credentialDeletes, 1);

  channelRoots(firstRoot, "渠道甲").confirmDelete();
  await waitFor(
    () => credentialDeletes === 2
      && !(storage.peek(configKey) as { channels: Array<{ id: string }> })
        .channels.some(channel => channel.id === "alpha"),
    "second channel deletion",
  );
  const finalConfig = storage.peek(configKey) as {
    channels: Array<{ id: string; enabled: boolean }>;
  };
  assert.deepEqual(finalConfig.channels.map(channel => channel.id), ["beta"]);
  assert.equal(finalConfig.channels[0]?.enabled, false);
});

test("failed config removal never touches credentials and can be retried without resurrecting stale config", async t => {
  const storage = createCasStorage({
    [configKey]: {
      channels: [
        { id: "alpha", name: "渠道甲", type: "custom", enabled: true, hasUrl: true },
        { id: "beta", name: "渠道乙", type: "custom", enabled: true, hasUrl: true },
      ],
      filters: { cooldownSec: 30 },
      audio: { masterVolume: 70 },
    },
  });
  const originalCas = storage.compareAndSet.bind(storage);
  let failRemoval = false;
  storage.compareAndSet = async (key, expected, value) => {
    if (failRemoval && key === configKey) {
      failRemoval = false;
      throw new Error("config storage unavailable");
    }
    return originalCas(key, expected, value);
  };
  let credentialDeletes = 0;
  const ctx = {
    storage,
    core: {
      async request(action: string) {
        if (action === "notify.channel.status") {
          return { unlocked: true, channels: { alpha: { hasUrl: true }, beta: { hasUrl: true } } };
        }
        if (action === "notify.channel.delete") {
          credentialDeletes += 1;
          return { deleted: true };
        }
        return {};
      },
    },
  };
  const doc = new NotifierDocument();
  const root = doc.createElement("div");
  doc.body.append(root);
  const unmount = await notifier.renderSettings(ctx, root);
  t.after(unmount);
  await settle();

  failRemoval = true;
  channelRoots(root, "渠道甲").confirmDelete();
  await settle();
  assert.equal(credentialDeletes, 0);
  assert.deepEqual(
    (storage.peek(configKey) as { channels: Array<{ id: string }> }).channels.map(channel => channel.id),
    ["alpha", "beta"],
  );

  channelRoots(root, "渠道甲").confirmDelete();
  await waitFor(
    () => credentialDeletes === 1
      && !(storage.peek(configKey) as { channels: Array<{ id: string }> })
        .channels.some(channel => channel.id === "alpha"),
    "retried channel deletion",
  );
  assert.deepEqual(
    (storage.peek(configKey) as { channels: Array<{ id: string }> }).channels.map(channel => channel.id),
    ["beta"],
  );
});

test("overlapping deletions only clear credentials for a committed removal", async t => {
  const storage = createCasStorage({
    [configKey]: {
      channels: [
        { id: "alpha", name: "渠道甲", type: "custom", enabled: true, hasUrl: true },
        { id: "beta", name: "渠道乙", type: "custom", enabled: true, hasUrl: true },
      ],
      filters: { cooldownSec: 30 },
      audio: { masterVolume: 70 },
    },
  });
  const originalCas = storage.compareAndSet.bind(storage);
  let failRemoval = false;
  storage.compareAndSet = async (key, expected, value) => {
    if (failRemoval && key === configKey && !(value as { channels: Array<{ id: string }> }).channels.some(c => c.id === "beta")) {
      failRemoval = false;
      throw new Error("config storage unavailable");
    }
    return originalCas(key, expected, value);
  };
  const deleted: string[] = [];
  const ctx = {
    storage,
    core: {
      async request(action: string, params: { channelId: string }) {
        if (action === "notify.channel.status") {
          return { unlocked: true, channels: { alpha: { hasUrl: true }, beta: { hasUrl: true } } };
        }
        if (action === "notify.channel.delete") {
          deleted.push(params.channelId);
          return { deleted: true };
        }
        return {};
      },
    },
  };
  const doc = new NotifierDocument();
  const root = doc.createElement("div");
  doc.body.append(root);
  const unmount = await notifier.renderSettings(ctx, root);
  t.after(unmount);
  await settle();

  failRemoval = true;
  channelRoots(root, "渠道甲").confirmDelete();
  channelRoots(root, "渠道乙").confirmDelete();
  await settle();
  assert.deepEqual(deleted, ["alpha"]);
  assert.deepEqual(
    (storage.peek(configKey) as { channels: Array<{ id: string }> }).channels.map(channel => channel.id),
    ["beta"],
  );
});

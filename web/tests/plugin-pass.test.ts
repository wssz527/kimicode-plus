import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { test, type TestContext } from "node:test";
import { FakeDocument, type FakeElement } from "./helpers/fake-dom.js";

type RecordValue = Record<string, unknown>;
const rendererPath = new URL("../../../../plugins/pass/renderer.js", import.meta.url).href;
const passPlugin = await import(rendererPath) as {
  activate(ctx: unknown): Promise<{ dispose(): void }>;
  COMMAND_REVOKE: string;
};
const prefix = "pass.guardState:";
const cwd = "/workspace/repo";

class PassTestDocument extends FakeDocument {
  createTextNode(text: string) {
    const node = this.createElement("text-node");
    node.textContent = text;
    return node;
  }
}

function createStorage() {
  const records = new Map<string, unknown>();
  const lists: string[] = [];
  const reads: string[] = [];
  const writes: string[] = [];
  return { records, lists, reads, writes, storage: {
    async get(key: string) { reads.push(key); return structuredClone(records.get(key)); },
    async list(prefix: string) {
      lists.push(prefix);
      return [...records.keys()].filter(key => key.startsWith(prefix)).sort().slice(0, 500);
    },
    async set(key: string, value: unknown) { writes.push(key); records.set(key, structuredClone(value)); },
    async compareAndSet(key: string, expected: unknown, value: unknown) {
      const current = records.get(key);
      const swapped = JSON.stringify(expected) === JSON.stringify(current);
      if (swapped) { writes.push(key); records.set(key, structuredClone(value)); }
      return { swapped, found: records.has(key), current: structuredClone(current) };
    },
  } };
}

async function startPass(t: TestContext, shared: ReturnType<typeof createStorage>, options: {
  sessionId?: string;
  approvals?: RecordValue[];
  mount?: boolean;
} = {}) {
  const viewed: string[] = [];
  const approvals: RecordValue[] = [];
  const commands = new Map<string, (args?: unknown) => Promise<unknown>>();
  const doc = new PassTestDocument();
  const panel = doc.createElement("div");
  doc.body.append(panel);
  const instance = await passPlugin.activate({
    activeSessionId: () => options.sessionId || "s1",
    storage: shared.storage,
    core: {
      async request(action: string, data: RecordValue) {
        if (action === "sessions.view") {
          const id = String(data.id);
          viewed.push(id);
          return { session: { id, cwd, title: `Title ${id}` }, approvals: options.approvals || [] };
        }
        assert.equal(action, "sessions.approve");
        approvals.push(data);
        return {};
      },
    },
    commands: {
      async register(name: string, command: { run(args?: unknown): Promise<unknown> }) { commands.set(name, command.run); },
      async unregister(name: string) { commands.delete(name); },
    },
    ...(options.mount ? { rightPanel: {
      mount({ render }: { render(element: FakeElement): () => void }) {
        const unmount = render(panel);
        return { dispose: unmount };
      },
    } } : {}),
  });
  t.after(() => instance.dispose());
  await setImmediate();
  return {
    viewed, approvals, instance, panel,
    async issue() {
      const issue = panel.querySelector("[data-ekdp-pass-issue-btn]");
      assert.ok(issue, "missing pass issue button");
      assert.ok(!(issue as FakeElement & { disabled?: boolean }).disabled, "issue button is disabled");
      issue.click();
      await setImmediate();
    },
    async revoke(sessionId: string) {
      const run = commands.get(passPlugin.COMMAND_REVOKE);
      assert.ok(run, "missing revoke command");
      const result = await run({ sessionId });
      await setImmediate();
      return result;
    },
  };
}

function guardRecord(sessionId: string, overrides: RecordValue = {}) {
  return {
    passId: `pass-${sessionId}`, sessionId, sessionTitle: `Title ${sessionId}`,
    status: "active", revoked: false, allowedRoot: cwd,
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
    issuedAt: Date.now(), durationMinutes: 10, presets: ["tests"], customPatterns: [], approvedCount: 0, blockedCount: 0,
    ...overrides,
  };
}

function passWrites(shared: ReturnType<typeof createStorage>) {
  return shared.writes.filter(key => key !== "pass.auditLog" && key !== "pass.formPrefs");
}

test("issues a complete, atomic session guard through the panel, then revokes that record", async t => {
  const shared = createStorage();
  const h = await startPass(t, shared, { mount: true });
  await h.issue();
  const key = prefix + "s1";
  assert.deepEqual(passWrites(shared), [key]);
  const issued = shared.records.get(key) as RecordValue;
  assert.ok(issued.passId);
  assert.equal(issued.status, "active");
  assert.equal(issued.revoked, false);
  assert.equal(issued.allowedRoot, cwd);
  assert.ok(Date.parse(String(issued.expiresAt)) > Date.now());
  assert.equal(issued.sessionId, "s1");
  assert.equal(issued.sessionTitle, "Title s1");
  assert.deepEqual(issued.presets, ["tests", "readonly"]);
  assert.deepEqual(issued.customPatterns, []);
  assert.equal(issued.approvedCount, 0);

  assert.deepEqual(await h.revoke("s1"), { revoked: true, sessionId: "s1" });
  const revoked = shared.records.get(key) as RecordValue;
  assert.deepEqual(revoked, { ...issued, status: "revoked", revoked: true, revokedAt: revoked.revokedAt });
  assert.ok(Date.parse(String(revoked.revokedAt)) <= Date.now());
  assert.deepEqual(passWrites(shared), [key, key]);
});

test("restores active records after reactivation and skips expired and revoked sessions", async t => {
  const shared = createStorage();
  const first = await startPass(t, shared, { mount: true });
  await first.issue();
  first.instance.dispose();
  shared.records.set(prefix + "s2", guardRecord("s2"));
  shared.records.set(prefix + "exp", guardRecord("exp", { expiresAt: new Date(Date.now() - 1000).toISOString() }));
  shared.records.set(prefix + "rev", guardRecord("rev", { status: "revoked", revoked: true }));
  shared.records.set("pass.activePasses", [guardRecord("legacy")]);
  const second = await startPass(t, shared);
  assert.deepEqual(shared.lists, [prefix, prefix]);
  assert.deepEqual(second.viewed.sort(), ["s1", "s2"]);
  assert.ok(shared.reads.includes(prefix + "exp") && shared.reads.includes(prefix + "rev"));
  assert.ok(!shared.reads.includes("pass.activePasses"));
  assert.deepEqual(await second.revoke("s2"), { revoked: true, sessionId: "s2" });
});

test("recovers active sessions beyond the host's storage list limit", async t => {
  const shared = createStorage();
  for (let index = 0; index < 500; index++) {
    const sessionId = `old-${index}`;
    shared.records.set(prefix + sessionId, guardRecord(sessionId, { status: "revoked", revoked: true }));
  }
  shared.records.set(prefix + "z-active", guardRecord("z-active"));
  const h = await startPass(t, shared);
  assert.deepEqual(h.viewed, ["z-active"]);
});

test("blocks dangerous commands, project scripts and paths outside the bound root, and attaches the stored guard to allowed read-only approvals", async t => {
  const shared = createStorage();
  const h = await startPass(t, shared, { mount: true, approvals: [
    { id: "danger", toolName: "Shell", command: "npm test && rm -rf .", cwd },
    { id: "outside-dir", toolName: "Shell", command: "rg foo .", cwd: "/workspace/other" },
    { id: "outside-arg", toolName: "Shell", command: "rg foo /workspace/other", cwd },
    { id: "project-script", toolName: "Shell", command: "go test ./pkg", cwd },
    { id: "safe", toolName: "Shell", command: "rg foo ./pkg", cwd },
  ] });
  await h.issue();
  assert.deepEqual(h.approvals.map(item => item.interactionId), ["safe"]);
  const record = shared.records.get(prefix + "s1") as RecordValue;
  const guard = h.approvals[0]?.passGuard as RecordValue;
  assert.equal(guard.passId, record.passId);
  assert.equal(guard.storageKey, prefix + "s1");
  assert.equal(guard.allowedRoot, cwd);
  assert.equal(guard.workingDir, cwd);
  assert.equal(guard.truncated, false);
  assert.equal(record.blockedCount, 4);
  assert.equal(record.approvedCount, 1);
  assert.deepEqual(new Set(passWrites(shared)), new Set([prefix + "s1"]));
});

test("concurrent issuance commits once and stale revocation cannot overwrite a replacement", async t => {
  const shared = createStorage();
  const a = await startPass(t, shared, { mount: true });
  const b = await startPass(t, shared, { mount: true });
  await Promise.all([a.issue(), b.issue()]);
  assert.deepEqual(passWrites(shared), [prefix + "s1"]);
  const first = shared.records.get(prefix + "s1") as RecordValue;
  const stale = await startPass(t, shared);
  const revoker = await startPass(t, shared);
  assert.deepEqual(await revoker.revoke("s1"), { revoked: true, sessionId: "s1" });
  const issuer = await startPass(t, shared, { mount: true });
  await issuer.issue();
  const replacement = shared.records.get(prefix + "s1") as RecordValue;
  assert.notEqual(replacement.passId, first.passId);
  assert.deepEqual(await stale.revoke("s1"), { revoked: true, sessionId: "s1" });
  assert.deepEqual(shared.records.get(prefix + "s1"), replacement);
});


const tombstonesKey = "ekdp:pass:revokedTombstones:v1";
const safeApproval = { id: "safe", toolName: "Shell", command: "rg foo ./pkg", cwd };

function mockLocalStorage(t: TestContext) {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const records = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => records.get(key) ?? null,
      setItem: (key: string, value: string) => records.set(key, value),
      removeItem: (key: string) => records.delete(key),
    },
  });
  t.after(() => original ? Object.defineProperty(globalThis, "localStorage", original) : Reflect.deleteProperty(globalThis, "localStorage"));
  return () => JSON.parse(records.get(tombstonesKey) || "{}") as Record<string, RecordValue>;
}

test("pass persists a shared revocation record instead of unguarded overwrite after six CAS conflicts", async t => {
  const shared = createStorage();
  const key = prefix + "s1";
  const initial = guardRecord("s1");
  shared.records.set(key, initial);
  const h = await startPass(t, shared);
  let conflicts = 0;
  shared.storage.compareAndSet = async () => {
    const latest = guardRecord("s1", { approvedCount: ++conflicts });
    shared.records.set(key, latest);
    return { swapped: false, found: true, current: structuredClone(latest) };
  };
  const readsBefore = shared.reads.length;
  assert.deepEqual(await h.revoke("s1"), { revoked: false, sessionId: "s1" });
  assert.equal(conflicts, 6);
  assert.equal(shared.reads.length, readsBefore + 2, "must re-read the latest guard after conflicts");
  const stored = shared.records.get(key) as RecordValue;
  assert.equal(stored.approvedCount, 6);
  assert.equal(stored.revoked, false, "must not overwrite guard without CAS");
  const sharedRevocation = shared.records.get(`pass.revoked:${encodeURIComponent(String(initial.passId))}`) as RecordValue;
  assert.equal(sharedRevocation?.revoked, true);
  assert.equal(sharedRevocation?.status, "revoked");
  assert.ok(Date.parse(String(sharedRevocation?.revokedAt)) <= Date.now());
});

test("pass leaves a replacement alone when the last CAS conflict exhausts retries", async t => {
  const shared = createStorage();
  const key = prefix + "s1";
  shared.records.set(key, guardRecord("s1"));
  const h = await startPass(t, shared);
  const replacement = guardRecord("s1", { passId: "replacement" });
  let conflicts = 0;
  shared.storage.compareAndSet = async () => {
    const latest = guardRecord("s1", { approvedCount: ++conflicts });
    shared.records.set(key, conflicts === 6 ? replacement : latest);
    return { swapped: false, found: true, current: structuredClone(latest) };
  };
  assert.deepEqual(await h.revoke("s1"), { revoked: true, sessionId: "s1" });
  assert.equal(conflicts, 6);
  assert.deepEqual(shared.records.get(key), replacement);
});

test("pass does not restore a tombstoned guard after reactivation and clears the tombstone after background repair", async t => {
  const tombstones = mockLocalStorage(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const shared = createStorage();
  const key = prefix + "s1";
  const original = guardRecord("s1");
  shared.records.set(key, original);
  const h = await startPass(t, shared);
  const compareAndSet = shared.storage.compareAndSet;
  const set = shared.storage.set;
  shared.storage.compareAndSet = async () => ({ swapped: false, found: true, current: structuredClone(original) });
  shared.storage.set = async (storageKey, value) => {
    if (storageKey === key) throw new Error("shared write unavailable");
    await set(storageKey, value);
  };
  assert.deepEqual(await h.revoke("s1"), { revoked: false, sessionId: "s1" });
  assert.deepEqual(shared.records.get(key), original);
  const tombstone = tombstones()[original.passId];
  assert.deepEqual(tombstone, { sessionId: "s1", passId: original.passId, revokedAt: tombstone?.revokedAt });
  assert.ok(Date.parse(String(tombstone?.revokedAt)) <= Date.now());
  h.instance.dispose();
  const restart = await startPass(t, shared, { mount: true, approvals: [safeApproval] });
  assert.deepEqual(restart.approvals, []);
  assert.ok(restart.panel.querySelectorAll(".ekdp-ps-notice span").some(node => node.textContent === "撤销未写入共享存储"));
  assert.ok(restart.panel.querySelectorAll("button").some(node => node.textContent === "重试同步"));
  t.mock.timers.tick(1000);
  await setImmediate();
  assert.deepEqual(restart.approvals, []);
  assert.ok(tombstones()[original.passId]);
  shared.storage.compareAndSet = compareAndSet;
  shared.storage.set = set;
  t.mock.timers.tick(30_000);
  await setImmediate();
  assert.equal((shared.records.get(key) as RecordValue).revoked, true);
  assert.equal((shared.records.get(key) as RecordValue).revokedAt, tombstone?.revokedAt);
  assert.equal(tombstones()[original.passId], undefined);
  assert.ok(!restart.panel.querySelectorAll("button").some(node => node.textContent === "重试同步"));
});

test("pass checks same-origin tombstones again after the shared guard read before approving", async t => {
  mockLocalStorage(t);
  const shared = createStorage();
  const key = prefix + "s1";
  shared.records.set(key, guardRecord("s1"));
  const a = await startPass(t, shared);
  const pending: RecordValue[] = [];
  const b = await startPass(t, shared, { mount: true, approvals: pending });
  const get = shared.storage.get;
  const compareAndSet = shared.storage.compareAndSet;
  let completeRead!: (value: unknown) => void;
  const releaseRead = new Promise<unknown>(resolve => { completeRead = resolve; });
  let guardRead = false;
  shared.storage.get = async storageKey => {
    if (storageKey !== key || guardRead) return get(storageKey);
    guardRead = true;
    return releaseRead;
  };
  pending.push(safeApproval);
  b.panel.querySelector('[aria-label="刷新"]')!.click();
  await setImmediate();
  assert.ok(guardRead, "the second window should be at its final guard read");
  shared.storage.compareAndSet = async () => { throw new Error("shared write unavailable"); };
  assert.equal((await a.revoke("s1") as { revoked: boolean }).revoked, false);
  completeRead(await get(key));
  await setImmediate();
  assert.deepEqual(b.approvals, []);
  assert.equal((shared.records.get(key) as RecordValue).status, "active");
  shared.storage.compareAndSet = compareAndSet;
  const retry = b.panel.querySelectorAll("button").find(node => node.textContent === "重试同步");
  assert.ok(retry);
  retry.click();
  await setImmediate();
  assert.equal((shared.records.get(key) as RecordValue).status, "revoked");
});


test("pass keeps the local revocation and working retry when localStorage is inaccessible", async t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new Error("opaque origin"); } });
  t.after(() => original ? Object.defineProperty(globalThis, "localStorage", original) : Reflect.deleteProperty(globalThis, "localStorage"));
  const shared = createStorage();
  const key = prefix + "s1";
  shared.records.set(key, guardRecord("s1"));
  const pending: RecordValue[] = [];
  const h = await startPass(t, shared, { mount: true, approvals: pending });
  const compareAndSet = shared.storage.compareAndSet;
  shared.storage.compareAndSet = async () => { throw new Error("shared write unavailable"); };
  assert.deepEqual(await h.revoke("s1"), { revoked: false, sessionId: "s1" });
  pending.push(safeApproval);
  h.panel.querySelector('[aria-label="刷新"]')!.click();
  await setImmediate();
  assert.deepEqual(h.approvals, []);
  shared.storage.compareAndSet = compareAndSet;
  const retry = h.panel.querySelectorAll("button").find(node => node.textContent === "重试同步");
  assert.ok(retry);
  retry.click();
  await setImmediate();
  assert.equal((shared.records.get(key) as RecordValue).status, "revoked");
});

test("pass does not flash revocation error banner while normal revoke RPC is still in flight", async t => {
  mockLocalStorage(t);
  const shared = createStorage();
  const key = prefix + "s1";
  shared.records.set(key, guardRecord("s1"));
  const h = await startPass(t, shared, { mount: true });
  const compareAndSet = shared.storage.compareAndSet;
  let releaseWrite!: () => void;
  const writeGate = new Promise<void>(resolve => { releaseWrite = resolve; });
  shared.storage.compareAndSet = async (storageKey, expected, next) => {
    await writeGate;
    return compareAndSet(storageKey, expected, next);
  };
  const revoking = h.revoke("s1");
  await setImmediate();
  assert.ok(
    !h.panel.querySelectorAll(".ekdp-ps-notice span").some(node => node.textContent === "撤销未写入共享存储"),
    "in-flight normal revocation must not flash the write-failure banner",
  );
  releaseWrite();
  assert.deepEqual(await revoking, { revoked: true, sessionId: "s1" });
  assert.equal((shared.records.get(key) as RecordValue).status, "revoked");
});

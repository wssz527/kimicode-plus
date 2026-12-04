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

test("blocks dangerous commands and paths outside the bound root, and attaches the stored guard to allowed approvals", async t => {
  const shared = createStorage();
  const h = await startPass(t, shared, { mount: true, approvals: [
    { id: "danger", toolName: "Shell", command: "npm test && rm -rf .", cwd },
    { id: "outside-dir", toolName: "Shell", command: "npm test", cwd: "/workspace/other" },
    { id: "outside-arg", toolName: "Shell", command: "go test /workspace/other", cwd },
    { id: "safe", toolName: "Shell", command: "go test ./pkg", cwd },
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
  assert.equal(record.blockedCount, 3);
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

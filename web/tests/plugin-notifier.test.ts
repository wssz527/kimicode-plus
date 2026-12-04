import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { test, type TestContext } from "node:test";

type Delivery = Record<string, unknown>;
type Audit = { kind: string; event: string; status: string; detail: string };
const rendererPath = new URL("../../../../plugins/notifier/renderer.js", import.meta.url).href;
const notifier = await import(rendererPath) as {
  activate(ctx: unknown): Promise<{ dispose(): void }>;
};
const configKey = "notifier.config";
const auditKey = "notifier.auditLog";
const fakeCredential = "unit-test-credential";

async function startNotifier(t: TestContext, options: {
  filters?: Record<string, unknown>;
  send?: (data: Delivery) => Delivery;
  blobSound?: boolean;
} = {}) {
  const subscriptions = new Map<string, (event: unknown) => void>();
  const sent: Delivery[] = [];
  const writes: string[] = [];
  const reads: string[] = [];
  let played = 0;
  if (options.blobSound) {
    const audio = globalThis.Audio;
    class MockAudio extends EventTarget {
      async play() { played++; }
      pause() {}
      removeAttribute() {}
      load() {}
    }
    Object.defineProperty(globalThis, "Audio", { configurable: true, writable: true, value: MockAudio });
    t.after(() => {
      if (audio === undefined) Reflect.deleteProperty(globalThis, "Audio");
      else globalThis.Audio = audio;
    });
  }
  const storage = new Map<string, unknown>([[configKey, {
    channels: [{ id: "hook", type: "custom", enabled: true, hasUrl: true }],
    events: {
      approval_needed: { webhook: true, sound: Boolean(options.blobSound), soundId: "blob:sample" },
      turn_completed: { webhook: true, sound: false },
      turn_error: { webhook: true, sound: false },
      quota_recovered: { webhook: true, sound: false },
    },
    filters: { minTurnDurationSec: 0, cooldownSec: 0, dndEnabled: false, ...options.filters },
  }]]);
  const instance = await notifier.activate({
    activeSessionId: () => "s1",
    events: {
      on(scope: string, listener: (event: unknown) => void) {
        subscriptions.set(scope, listener);
        return () => subscriptions.delete(scope);
      },
    },
    storage: {
      async get(key: string) { reads.push(key); return storage.get(key); },
      async set(key: string, value: unknown) { writes.push(key); storage.set(key, structuredClone(value)); },
      ...(options.blobSound ? { blobs: {
        async list() { return { items: [{ id: "sample", name: "sounds/sample.wav" }] }; },
        async get() { return { dataBase64: "AQ==", name: "sounds/sample.wav", contentType: "audio/wav" }; },
      } } : {}),
    },
    core: {
      async request(action: string, data: Delivery) {
        if (action === "notify.channel.status") return { unlocked: true, channels: {} };
        if (action === "sessions.list") return { items: [] };
        assert.equal(action, "notify.channel.send");
        sent.push(data);
        return options.send?.(data) ?? { ok: true, status: 200, summary: "已送达", attempts: 1 };
      },
    },
    redact: { text: (text: string) => text.replaceAll(fakeCredential, "[REDACTED]") },
  });
  t.after(() => instance.dispose());
  return {
    sent, reads, writes, instance,
    audioCount: () => played,
    audit: () => (storage.get(auditKey) || []) as Audit[],
    async emit(scope: string, event: unknown) {
      const listener = subscriptions.get(scope);
      assert.ok(listener, `missing ${scope} subscription`);
      listener(event);
      await setImmediate();
    },
  };
}

function turn(turnId: string, payload: Record<string, unknown> = {}, sessionId = "s1") {
  return {
    type: "turn.ended", session_id: sessionId, turn_id: turnId,
    payload: { at: new Date().toISOString(), state: "completed", ...payload },
  };
}

test("deduplicates replayed turn and approval IDs, keeps session scope, and delegates cross-activation dedupe", async t => {
  const delivered = new Set<unknown>();
  const send = (data: Delivery) => {
    const deduped = delivered.has(data.dedupeKey);
    delivered.add(data.dedupeKey);
    return { ok: true, status: 200, deduped, attempts: deduped ? 0 : 1 };
  };
  const first = await startNotifier(t, { send, blobSound: true });
  const completion = turn("a");
  const approval = { type: "interaction.pending", session_id: "s1", payload: { interactionId: "i", at: Date.now() } };
  await first.emit("activity", turn("historical", { at: Date.now() - 6000 }));
  await first.emit("activity", completion);
  await first.emit("activity", turn("a", { eventId: "different-envelope" }));
  await first.emit("activity", approval);
  await first.emit("session:s1", { session: { id: "s1" }, approvals: [{ id: "i" }] });
  await first.emit("activity", { ...approval, session_id: "s2" });
  assert.deepEqual(first.sent.map(data => data.dedupeKey), [
    "hook:turn:s1:a:completed", "hook:approval:s1:i", "hook:approval:s2:i",
  ]);
  assert.equal(first.audioCount(), 2);
  first.instance.dispose();

  const second = await startNotifier(t, { send });
  await second.emit("activity", completion);
  assert.equal(second.sent[0]?.dedupeKey, first.sent[0]?.dedupeKey);
  assert.equal(second.audit()[0]?.status, "skipped");
  assert.match(second.audit()[0]?.detail || "", /跳过重复发送/);
});

test("applies per-session cooldown, minimum duration, and overnight do-not-disturb", async t => {
  const clock = t.mock.method(Date, "now", () => now);
  let now = new Date(2026, 1, 1, 12, 0).getTime();
  t.after(() => clock.mock.restore());
  const h = await startNotifier(t, { filters: {
    cooldownSec: 10, minTurnDurationSec: 4, dndEnabled: true, dndStart: "22:00", dndEnd: "07:00", dndAllowUrgent: false,
  } });
  const timedTurn = (id: string, durationSec = 5, sessionId = "s1") => turn(id, { at: now, durationSec }, sessionId);
  await h.emit("activity", timedTurn("short", 3));
  await h.emit("activity", timedTurn("first"));
  await h.emit("activity", timedTurn("cooldown"));
  await h.emit("activity", timedTurn("other", 5, "s2"));
  now += 10_000;
  await h.emit("activity", timedTurn("after"));
  now = new Date(2026, 1, 2, 1, 0).getTime();
  await h.emit("activity", timedTurn("quiet"));
  assert.deepEqual(h.sent.map(data => data.dedupeKey), [
    "hook:turn:s1:first:completed", "hook:turn:s2:other:completed", "hook:turn:s1:after:completed",
  ]);
  assert.equal(h.audit()[0]?.kind, "filter");
  assert.equal(h.audit()[0]?.status, "skipped");
});

test("429 marker clears on authoritative resume or successful completion, never on turn start", async t => {
  const h = await startNotifier(t);
  const recovered = () => h.sent.filter(data => data.event === "quota_recovered");
  await h.emit("activity", turn("bad", { state: "failed", errorCode: "provider.429" }));
  await h.emit("activity", { type: "turn.started", session_id: "s1", turn_id: "retry", payload: { at: Date.now() } });
  assert.equal(recovered().length, 0);
  const resume = { type: "recovery.resumed", sessionId: "s1", eventId: "resume-1", at: Date.now() };
  await h.emit("recovery", resume);
  await h.emit("recovery", resume);
  await h.emit("activity", turn("retry"));
  assert.equal(recovered().length, 1);

  await h.emit("activity", { type: "turns.failed", session_id: "s1", payload: { code: 429, eventId: "req-2", at: Date.now() } });
  await h.emit("activity", turn("success"));
  await h.emit("activity", turn("ordinary"));
  assert.equal(recovered().length, 2);

  const snapshot = { session: { id: "s1" }, turns: [{ turn_id: "bad3", error: { status_code: 429 } }] };
  await h.emit("session:s1", snapshot);
  await h.emit("activity", turn("bad3", { state: "failed", statusCode: 429 }));
  assert.equal(h.sent.filter(data => data.event === "turn_error").length, 3);
  await h.emit("activity", turn("after-snapshot"));
  await h.emit("recovery", { ...resume, eventId: "late-resume", at: Date.now() });
  await h.emit("session:s1", snapshot);
  await h.emit("activity", turn("after-repeat"));
  assert.equal(recovered().length, 3);
});

test("records the core retry result once and redacts both returned and thrown failures", async t => {
  const h = await startNotifier(t, { send(data) {
    const key = String(data.dedupeKey);
    if (key.includes(":retry:")) return { ok: true, status: 200, summary: "已送达", attempts: 2 };
    if (key.includes(":exhausted:")) return { ok: false, status: 503, summary: `<b>${fakeCredential}</b>`, attempts: 3 };
    throw new Error(`<p>${fakeCredential}</p>`);
  } });
  for (const id of ["retry", "exhausted", "thrown"]) await h.emit("activity", turn(id));
  assert.equal(h.sent.length, 3);
  const [thrown, exhausted, delivered] = h.audit();
  assert.equal(delivered?.status, "ok");
  assert.match(delivered?.detail || "", /尝试 2 次/);
  assert.equal(exhausted?.status, "failed");
  assert.match(exhausted?.detail || "", /\[REDACTED\].*尝试 3 次/);
  assert.equal(thrown?.status, "failed");
  assert.equal(thrown?.detail, "[REDACTED]");
  assert.ok(!JSON.stringify(h.audit()).includes(fakeCredential));
  assert.deepEqual(h.writes, [auditKey, auditKey, auditKey]);
  assert.deepEqual(h.reads.sort(), [auditKey, configKey]);
});

import test from "node:test";
import assert from "node:assert/strict";
import { createCoreTransport, createNativeHost, followNativeSession } from "../src/native.js";

test("native sidebar changes follow the primary pane and preserve extra panes", () => {
  assert.deepEqual(followNativeSession(["a", "b", "c"], "d"), ["d", "b", "c"]);
  assert.deepEqual(followNativeSession(["a", "b", "c"], "b"), ["b", "a", "c"]);
  assert.deepEqual(followNativeSession(["a", "b", "c"], "c"), ["c", "b", "a"]);
  const ids = ["a", "b"];
  assert.equal(followNativeSession(ids, "a"), ids);
  assert.equal(followNativeSession(ids, ""), ids);
  assert.deepEqual(followNativeSession([], "a"), ["a"]);
});

test("native host routes events only to their session and stops polling on close", async () => {
  let polls = 0;
  let closed = false;
  const host = createNativeHost({
    request: async <T = unknown>(action: string): Promise<T> => {
      assert.equal(action, "events.poll");
      polls += 1;
      if (polls === 1) return { events: [], next: 0 } as T;
      return { events: [{ sequence: 1, scope: "session:b", value: { ok: true } }], next: 1 } as T;
    },
  }, { activeSession: () => "b", close: () => { closed = true; } });
  let aCalls = 0;
  let bValue: unknown = null;
  host.subscribe("session:a", () => { aCalls += 1; });
  host.subscribe("session:b", value => { bValue = value; host.close(); });
  // An empty page keeps the loop gentle, so wait for the delivery instead of a
  // fixed delay that depends on the idle guard.
  const deadline = Date.now() + 2000;
  while (!closed && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(aCalls, 0);
  assert.deepEqual(bValue, { ok: true });
  assert.equal(closed, true);
  const settled = polls;
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(polls, settled);
});

test("core transport preserves unicode JSON and returns a real Response", async () => {
  let seen: { action: string; payload: { method?: string; bodyBase64: string; headers: Record<string, string> } } | null = null;
  const host = createNativeHost({
    request: async <T = unknown>(action: string, payload?: Record<string, unknown>): Promise<T> => {
      seen = { action, payload: payload as { method?: string; bodyBase64: string; headers: Record<string, string> } };
      return { status: 200, headers: [["Content-Type", "application/json"]], bodyBase64: Buffer.from(JSON.stringify({ ok: true })).toString("base64") } as T;
    },
  }, { activeSession: () => "", close: () => {} });
  const transport = createCoreTransport(host);
  const response = await transport("/enhance/v1/example", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "规划🙂" }) });
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal(seen!.action, "core.fetch");
  assert.equal(seen!.payload.method, "POST");
  assert.deepEqual(JSON.parse(Buffer.from(seen!.payload.bodyBase64, "base64").toString("utf8")), { text: "规划🙂" });
  assert.equal("authorization" in seen!.payload.headers, false);
});

test("core transport constructs valid Response for HTTP 204 empty bodies", async () => {
  const host = createNativeHost({
    request: async <T = unknown>(): Promise<T> =>
      ({ status: 204, headers: [["Content-Type", "application/json"]], bodyBase64: "" }) as T,
  }, { activeSession: () => "", close: () => {} });
  const transport = createCoreTransport(host);
  const response = await transport("/enhance/v1/credentials/translator", { method: "DELETE" });
  assert.equal(response.status, 204);
  assert.equal(await response.text(), "");
});


test("changing scopes, unsubscribing and closing abort obsolete native long polls", async () => {
  const signals: AbortSignal[] = [];
  const host = createNativeHost({
    request: <T>(_action: string, _params?: unknown, options?: { signal?: AbortSignal }) => new Promise<T>((_, reject) => {
      const signal = options!.signal!;
      signals.push(signal);
      signal.addEventListener("abort", () => reject(signal.reason));
    }),
  }, { activeSession: () => "", close() {} });
  const first = host.subscribe("session:a", () => {});
  await Promise.resolve();
  const second = host.subscribe("session:b", () => {});
  await Promise.resolve();
  assert.deepEqual(signals.map(s => s.aborted), [true, false]);
  first();
  second();
  assert.equal(signals[1]!.aborted, true);
  host.subscribe("plugins", () => {});
  await Promise.resolve();
  host.close();
  assert.equal(signals[2]!.aborted, true);
});

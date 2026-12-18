import assert from "node:assert/strict";
import { test } from "node:test";
import { api, ApiError, connectHostTransport, coreRequest, type CoreTransport } from "../src/api.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function useTransport(t: { after(callback: () => void): void }, transport: CoreTransport) {
  connectHostTransport(transport);
  t.after(() => connectHostTransport(null));
}

test("host transport is required for core reads and routes health without page credentials", async t => {
  connectHostTransport(null);
  await assert.rejects(
    api.health(),
    (error: unknown) => error instanceof ApiError && error.status === 401 && error.code === "AUTH_REQUIRED",
  );

  const calls: Array<{ path: string; method: string; authorization: string | null }> = [];
  useTransport(t, async (path, init) => {
    calls.push({
      path,
      method: init.method ?? "GET",
      authorization: new Headers(init.headers).get("Authorization"),
    });
    return jsonResponse({ status: "OK", version: "1.2.3", modules: [] });
  });
  const health = await api.health();
  assert.equal(health.status, "OK");
  assert.equal(health.version, "1.2.3");
  assert.deepEqual(calls, [{ path: "/enhance/v1/health", method: "GET", authorization: null }]);
});

test("plugin activity accepts both bare arrays and items/total envelopes", async t => {
  let payload: unknown = [{ id: 1, pluginId: "p", kind: "enable", detail: "已启用", at: "2026-12-09T00:00:00Z" }];
  useTransport(t, async () => jsonResponse(payload));
  const bare = await api.plugins.activity("p");
  assert.equal(bare.total, 1);
  assert.equal(bare.items[0]?.pluginId, "p");

  payload = { items: [{ id: 2, pluginId: "p", kind: "disable", detail: "已停用", at: "2026-12-09T00:00:00Z" }], total: 9 };
  const wrapped = await api.plugins.activity("p");
  assert.equal(wrapped.total, 9);
  assert.equal(wrapped.items[0]?.id, 2);

  payload = null;
  assert.deepEqual(await api.plugins.activity("p"), { items: [], total: 0 });
});

test("core errors preserve the contract code, message, status and plugin record", async t => {
  useTransport(t, async () => jsonResponse({
    error: { code: "CONFIG_CONFLICT", message: "设置已变化" },
    plugin: { id: "kimicode-plus.example", name: "Example", state: "BLOCKED" },
  }, 409));
  await assert.rejects(coreRequest("/settings"), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 409);
    assert.equal(error.code, "CONFIG_CONFLICT");
    assert.equal(error.message, "设置已变化");
    assert.equal(error.plugin?.id, "kimicode-plus.example");
    return true;
  });
});

test("empty 204 responses stay undefined and host-mode authorization failures do not detach the surface", async t => {
  let status = 204;
  let requests = 0;
  useTransport(t, async () => {
    requests += 1;
    return status === 204
    ? new Response(null, { status })
    : jsonResponse({ error: { code: "AUTH_REQUIRED", message: "会话已过期" } }, status);
  });
  assert.equal(await coreRequest("/credentials/example"), undefined);
  status = 401;
  await assert.rejects(api.settings.get(), (error: unknown) => error instanceof ApiError && error.status === 401);
  assert.equal(requests, 2, "a 401 response must leave the host transport attached");
});

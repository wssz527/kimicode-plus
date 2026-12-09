import assert from "node:assert/strict";
import { test } from "node:test";
import { api, ApiError, connectHostTransport, coreRequest, type CoreTransport } from "../src/api.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function useTransport(t: { after(callback: () => void): void }, transport: CoreTransport, permissions: string[] = []) {
  connectHostTransport(transport, permissions);
  t.after(() => connectHostTransport(null));
}

test("pair posts the trimmed token through the active core transport and publishes the session", async t => {
  const calls: Array<{ path: string; method: string; body: unknown }> = [];
  useTransport(t, async (path, init) => {
    calls.push({ path, method: init.method ?? "GET", body: JSON.parse(String(init.body)) });
    return jsonResponse({ sessionToken: "session-1", permissions: ["core:read", "plugins:read"] });
  });
  const result = await api.pair("  token-1  ");
  assert.equal(result.sessionToken, "session-1");
  assert.deepEqual(calls, [{ path: "/enhance/v1/pair", method: "POST", body: { pairingToken: "token-1" } }]);
  assert.deepEqual(api.auth.snapshot(), { status: "paired", permissions: ["core:read", "plugins:read"], expiresAt: null, message: null });
  await assert.rejects(api.pair("   "), (error: unknown) => error instanceof ApiError && error.code === "PAIRING_EMPTY");
  assert.equal(calls.length, 1);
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
  useTransport(t, async () => status === 204
    ? new Response(null, { status })
    : jsonResponse({ error: { code: "AUTH_REQUIRED", message: "会话已过期" } }, status), ["core:read"]);
  assert.equal(await coreRequest("/credentials/example"), undefined);
  status = 401;
  await assert.rejects(api.settings.get(), (error: unknown) => error instanceof ApiError && error.status === 401);
  assert.equal(api.auth.snapshot().status, "paired");
});

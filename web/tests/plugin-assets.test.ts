import assert from "node:assert/strict";
import { test } from "node:test";
import { createPluginRuntime } from "../src/plugin-runtime/runtime.js";

test("ctx.assets reads plugin static text/binary assets and rejects traversal or post-dispose calls", async () => {
  const requests: Array<{ pluginId: string; assetPath: string }> = [];
  const runtime = createPluginRuntime({
    slots: {},
    request: async () => ({ ok: true }),
    readAsset: async (pluginId, assetPath) => {
      requests.push({ pluginId, assetPath });
      if (assetPath === "assets/rive/rive.js") {
        return { source: "export const rive = {};", encoding: "utf8" };
      }
      if (assetPath === "assets/rive/rive.wasm") {
        return { source: Buffer.from([0x00, 0x61, 0x73, 0x6d]).toString("base64"), encoding: "base64" };
      }
      throw new Error("not found");
    },
  });

  let capturedAssets: any;
  const active = await runtime.activate(
    {
      async activate(ctx) {
        capturedAssets = ctx.assets;
        assert.ok(ctx.assets, "ctx.assets should be exposed when readAsset is configured");
        const js = await ctx.assets!.readText("assets/rive/rive.js");
        assert.equal(js, "export const rive = {};");
        const wasmUrl = await ctx.assets!.readDataURL("assets/rive/rive.wasm", "application/wasm");
        assert.equal(wasmUrl, "data:application/wasm;base64,AGFzbQ==");
        await assert.rejects(() => ctx.assets!.readText("../renderer.js"), /assets\//);
        await assert.rejects(() => ctx.assets!.readText("assets/../plugin.json"), /assets\//);
        await assert.rejects(() => ctx.assets!.readText("assets/rive/rive.wasm"), /二进制/);
      },
    },
    {
      id: "kimicode-plus.monitor",
      version: "1.1.10",
      granted: ["storage"],
      token: "tok",
    },
  );

  assert.deepEqual(requests, [
    { pluginId: "kimicode-plus.monitor", assetPath: "assets/rive/rive.js" },
    { pluginId: "kimicode-plus.monitor", assetPath: "assets/rive/rive.wasm" },
    { pluginId: "kimicode-plus.monitor", assetPath: "assets/rive/rive.wasm" },
  ]);

  active.dispose();
  await assert.rejects(() => capturedAssets.readText("assets/rive/rive.js"), /已停用/);
});

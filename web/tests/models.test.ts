import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
const {
  normalizeModelOptions,
  resolveEffectiveDefaultModel,
} = await import(new URL("../../../../plugins/agent-config-src/src/model/models.js", import.meta.url).href) as {
  normalizeModelOptions(payload: unknown): Array<{ key: string; provider: string; model: string; displayName: string; label: string }>;
  resolveEffectiveDefaultModel(entries: Array<{ key: string }>, preferred?: string): string;
};

test("the active plugin catalog keeps provider-qualified and bare model ids apart", () => {
  const options = normalizeModelOptions({
    items: [
      { provider: "r2-inspect", model: "r2-inspect/alpha", display_name: "R2 Alpha", capabilities: ["image_in", "tool_use", "image_in"] },
      { provider: "other", model: "other/beta", displayName: "Beta" },
    ],
  });
  const alpha = options.find(option => option.displayName === "R2 Alpha");
  assert.ok(alpha);
  assert.equal(alpha.key, "r2-inspect/alpha");
  assert.equal(alpha.provider, "r2-inspect");
  assert.equal(alpha.model, "alpha");
  assert.equal(alpha.label, "R2 Alpha · r2-inspect · 图片 · 工具");
  assert.equal(options.find(option => option.displayName === "Beta")?.key, "other/beta");
});

test("a bare model id from an older catalog still becomes a usable option", () => {
  const [option] = normalizeModelOptions([{ id: "kimi-k2", name: "Kimi K2" }]);
  assert.equal(option?.key, "kimi-k2");
  assert.equal(option?.provider, "");
  assert.equal(option?.model, "kimi-k2");
  assert.equal(option?.displayName, "Kimi K2");
});

test("duplicates collapse onto one key and names fall back to the key", () => {
  const options = normalizeModelOptions([
    { provider: "p", model: "p/m" },
    { provider: "p", model: "p/m", display_name: "Duplicate" },
    { provider: "p", model: "p/n", display_name: "Named" },
  ]);
  assert.equal(options.length, 2);
  assert.equal(options.find(option => option.key === "p/m")?.displayName, "p/m");
});

test("invalid default selection falls back to the first pool entry", () => {
  const entries = normalizeModelOptions([{ id: "local" }, { id: "remote" }]);
  assert.equal(resolveEffectiveDefaultModel(entries, "missing"), entries[0]!.key);
  assert.equal(resolveEffectiveDefaultModel(entries, "remote"), "remote");
  assert.equal(resolveEffectiveDefaultModel([], "remote"), "");
});

test("the model catalog read uses the public models bridge and missing pool entries stay visible", async () => {
  const source = readFileSync("../plugins/agent-config-src/src/services/agents.js", "utf8");
  assert.match(source, /typeof ctx\.models\?\.list === "function"/);
  assert.match(source, /ctx\.models\.list\(undefined, options\)/);
  assert.match(source, /ctx\.core\.request\("models\.list", undefined, options\)/);
  assert.equal(normalizeModelOptions([{ provider: "p", model: "p/m" }])[0]?.key, "p/m");
  const pool = readFileSync("../plugins/agent-config-src/src/ui/pool-section.js", "utf8");
  assert.doesNotMatch(pool, /trimmedKey.*模型缺失/);
});

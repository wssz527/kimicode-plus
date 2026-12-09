import assert from "node:assert/strict";
import { test } from "node:test";
const { parseIntInRange } = await import(new URL("../../../../plugins/agent-config-src/src/state/pool.js", import.meta.url).href) as {
  parseIntInRange(text: string, min: number, max: number): number | null;
};
import { readAddonFeatures } from "../src/native.js";

test("agent number fields accept zero only where the range allows it", () => {
  assert.equal(parseIntInRange("0", 0, 10000), 0);
  assert.equal(parseIntInRange(" 0 ", 0, 10000), 0);
  assert.equal(parseIntInRange("256", 0, 10000), 256);
  for (const text of ["-1", "1.5", "abc", "", "  ", "1e3", "10001"]) {
    assert.equal(parseIntInRange(text, 0, 10000), null, text);
  }
  assert.equal(parseIntInRange("0", 1, 10080), null);
  assert.equal(parseIntInRange("120", 1, 10080), 120);
});

test("addon reads still go through features.get only", async () => {
  const calls: string[] = [];
  const host = {
    request: async <T = unknown>(action: string): Promise<T> => {
      calls.push(action);
      return { planner: true } as T;
    },
  };
  assert.deepEqual(await readAddonFeatures(host), { planner: true, multiSession: false });
  assert.deepEqual(calls, ["features.get"]);
});

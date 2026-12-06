import assert from "node:assert/strict";
import test from "node:test";
import type { PluginRecord, PluginUpdateItem } from "../src/api.js";
import {
  collectPluginUpdateTargets,
  updatePluginsSequentially,
  type PluginUpdateTarget,
} from "../src/lib/pluginUpdates.js";

function plugin(id: string, state = "ENABLED"): PluginRecord {
  return {
    id,
    name: id,
    version: "1.0.0",
    apiVersion: 2,
    capabilities: [],
    state,
    enabled: state === "ENABLED",
  } as PluginRecord;
}

function update(id: string, canApply = true): PluginUpdateItem {
  return {
    pluginId: id,
    currentVersion: "1.0.0",
    latestVersion: "1.1.0",
    updateAvailable: true,
    canApply,
    needsConsent: false,
    hostCompatible: true,
  };
}

test("batch update includes only installed applicable official updates", () => {
  const targets = collectPluginUpdateTargets([
    plugin("a"), plugin("b"), plugin("c"), plugin("d", "UNINSTALLED"), plugin("e"),
  ], {
    a: update("a"),
    b: update("b", false),
    c: { ...update("c"), updateAvailable: false },
    d: update("d"),
    e: update("e"),
  });
  assert.deepEqual(targets.map(item => item.plugin.id), ["a", "e"]);
});

test("batch update continues after failure and reports ordered progress", async () => {
  const targets = collectPluginUpdateTargets([plugin("a"), plugin("b"), plugin("c")], {
    a: update("a"), b: update("b"), c: update("c"),
  });
  const calls: string[] = [];
  const progress: number[] = [];
  const result = await updatePluginsSequentially(targets, async ({ plugin }) => {
    calls.push(plugin.id);
    if (plugin.id === "b") throw new Error("network unavailable");
  }, completed => progress.push(completed));
  assert.deepEqual(calls, ["a", "b", "c"]);
  assert.deepEqual(progress, [0, 1, 2]);
  assert.deepEqual(result.succeeded.map(item => item.plugin.id), ["a", "c"]);
  assert.deepEqual(result.failed, [{ id: "b", name: "b", message: "network unavailable" }]);
  assert.equal(result.total, 3);
});

test("batch update waits for each plugin before starting the next", async () => {
  const targets: PluginUpdateTarget[] = [
    { plugin: plugin("a"), update: update("a") },
    { plugin: plugin("b"), update: update("b") },
  ];
  let active = 0;
  const result = await updatePluginsSequentially(targets, async () => {
    active += 1;
    assert.equal(active, 1);
    await new Promise(resolve => setTimeout(resolve, 10));
    active -= 1;
  });
  assert.equal(result.succeeded.length, 2);
  assert.equal(active, 0);
});


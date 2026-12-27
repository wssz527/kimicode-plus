import assert from "node:assert/strict";
import { test } from "node:test";
import { actionAllowed } from "../src/plugin-runtime/bridge.js";

test("session holds require their own permission and grant no general automation access", () => {
  for (const method of ["automation.holds", "automation.hold.set"]) {
    assert.ok(actionAllowed(method, ["automation:hold"]));
    assert.equal(actionAllowed(method, ["metrics:read", "automation:manage"]), false);
  }
  assert.equal(actionAllowed("automation.set", ["automation:hold"]), false);
});

await import(new URL("../../../tests/cockpit-away-summary.mjs", import.meta.url).href);
await import(new URL("../../../tests/cockpit-verification.mjs", import.meta.url).href);

test("edit overlap requires matching current main turns with unambiguous successful writes", async () => {
  const { parallelEdits } = await import(new URL("../../../../plugins/cockpit-src/src/model/parallel-edits.js", import.meta.url).href);
  const call = { id: "c", name: "StrReplaceFile", status: "completed", input: { path: "src/a.js" } };
  function row(id: string, patch = {}, cwd = "/project", duplicate = false) {
    const messages = [{ role: "assistant", turnId: "now", toolCalls: [{ ...call, ...patch }, ...(duplicate ? [call] : [])] }];
    return { sessionId: id, cwd, view: { session: { id, cwd }, turns: [{ turn_id: "now", ordinal: 2 }], messages } };
  }
  const a = row("a", { input: { file_path: "/project/src/a.js" } });
  assert.deepEqual([...parallelEdits([a, row("b")])], [["a", 1], ["b", 1]]);
  for (const patch of [{ agent: { id: "sub" } }, { taskId: "task" }, { status: "failed" }, { state: "error" },
    { output: { exitCode: 1 } }, { input: { path: "../src/a.js" } }, { name: "Shell" }, { input: { path: "/elsewhere/src/a.js" } }]) {
    assert.equal(parallelEdits([a, row("b", patch)]).size, 0);
  }
  const old = row("b");
  old.view.turns.push({ turn_id: "later", ordinal: 3 });
  const wrong = row("b");
  wrong.view.session.id = "elsewhere";
  for (const other of [old, wrong, row("b", {}, "/elsewhere"), row("b", {}, "/project", true)]) {
    assert.equal(parallelEdits([a, other]).size, 0);
  }
});

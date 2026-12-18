import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
function loadFunctions(path: string, names: string[], globals: Record<string, unknown>): Record<string, (...args: never[]) => unknown> {
  const source = readFileSync(path, "utf8");
  const parsed = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const found = new Set(names);
  const body = parsed.statements
    .filter((statement): statement is ts.FunctionDeclaration => ts.isFunctionDeclaration(statement) && found.has(statement.name?.text ?? ""))
    .map(statement => statement.getText(parsed))
    .join("\n");
  assert.ok(body);
  const { outputText } = ts.transpileModule(`${body}\nexport { ${names.join(", ")} };`, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const exports: Record<string, (...args: never[]) => unknown> = {};
  new Function("exports", ...Object.keys(globals), outputText)(exports, ...Object.values(globals));
  return exports;
}

const { normalizePoolResponse } = loadFunctions("../plugins/agent-config-src/src/services/agents.js", ["normalizePoolResponse"], {
  nextRowId: (prefix: string) => `${prefix}-test`,
  NORMALIZED_POOL: Symbol("normalizedPool"),
  readTimeoutMs: (pool: { timeoutMs?: number }) => pool.timeoutMs ?? 0,
  timeoutSecondsText: (ms: number) => ms > 0 ? String(ms / 1000) : "",
}) as {
  normalizePoolResponse(raw: unknown): {
    entries: Array<{ key: string; desc: string }>;
    defaultModel: string;
    timeoutText: string;
    stepsText: string;
    readbackMatched: boolean;
  };
};
const { resolveEffectiveDefaultModel } = await import(new URL("../../../../plugins/agent-config-src/src/model/models.js", import.meta.url).href) as {
  resolveEffectiveDefaultModel(entries: Array<{ key: string }>, preferred?: string): string;
};

test("the active pool response preserves entry order, descriptions, timeout and step limits", () => {
  const snapshot = normalizePoolResponse({
    revision: 7,
    entries: [
      { key: "demo-local", desc: "演示实现与规划" },
      { key: "demo-fast", description: "快速执行" },
    ],
    defaultModel: "demo-local",
    timeoutMs: 7_200_000,
    maxStepsPerTurn: 256,
    defaultEffort: "high",
  });
  assert.deepEqual(snapshot.entries.map(({ key, desc }) => ({ key, desc })), [
    { key: "demo-local", desc: "演示实现与规划" },
    { key: "demo-fast", desc: "快速执行" },
  ]);
  assert.equal(snapshot.defaultModel, "demo-local");
  assert.equal(snapshot.timeoutText, "7200");
  assert.equal(snapshot.stepsText, "256");
  assert.equal(snapshot.readbackMatched, true);
});

test("an empty pool stays empty and a missing default resolves to the first entry", () => {
  const snapshot = normalizePoolResponse({ entries: [], defaultModel: "" });
  assert.deepEqual(snapshot.entries, []);
  assert.equal(snapshot.defaultModel, "");
  assert.equal(snapshot.timeoutText, "");
  assert.equal(snapshot.stepsText, "");
  const entries = normalizePoolResponse({ entries: [{ key: "a" }, { key: "b" }], defaultModel: "b" }).entries;
  assert.equal(resolveEffectiveDefaultModel(entries, "missing"), "a");
  assert.equal(resolveEffectiveDefaultModel(entries, "b"), "b");
});

test("an ignored pool write is visible through the readback result", () => {
  assert.equal(normalizePoolResponse({ entries: [{ key: "a" }], readbackMatched: false }).readbackMatched, false);
});

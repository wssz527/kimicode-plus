import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
function loadFunctions(path: string, names: string[]): Record<string, (...args: never[]) => unknown> {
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
  new Function("exports", "nextRowId", "NORMALIZED_RULES", "clonePlainValue", outputText)(
    exports,
    (prefix: string) => `${prefix}-test`,
    Symbol("normalizedRules"),
    (value: unknown) => value && typeof value === "object" && !Array.isArray(value) ? { ...(value as Record<string, unknown>) } : value,
  );
  return exports;
}

const { normalizeRulesResponse } = loadFunctions("../plugins/agent-config-src/src/services/agents.js", ["normalizeRulesResponse"]) as {
  normalizeRulesResponse(raw: unknown): {
    rules: Array<{ decision: string; scope: string; pattern: string; reason: string; rest: Record<string, unknown> }>;
    dangerousCommandGuard: boolean;
    readbackMatched: boolean;
  };
};

const rules = [
  { decision: "ask", scope: "user", pattern: "read", reason: "读取项目文件前询问" },
];

test("the active permissions section keeps the guard switch independent of unsaved rule edits", () => {
  const source = readFileSync("../plugins/agent-config-src/src/ui/permissions-section.js", "utf8");
  assert.match(source, /rules: base\.rules\.map\(serializeRuleRow\),\s*dangerousCommandGuard: Boolean\(nextValue\)/);
  assert.ok(source.includes("applyRulesSnapshot(res, { preserveRulesDraft: state.rulesDirty })"));
  assert.ok(source.includes("危险命令防护已关闭，下次操作生效"));
});

test("the active rules response preserves every submitted field and reports the guard readback", () => {
  const enriched = [{ ...rules[0], note: "保留字段" }];
  const snapshot = normalizeRulesResponse({ revision: "r1", rules: enriched, dangerousCommandGuard: false, readbackMatched: true });
  assert.deepEqual(snapshot.rules.map(({ decision, scope, pattern, reason, rest }) => ({ decision, scope, pattern, reason, rest })), [
    { decision: "ask", scope: "user", pattern: "read", reason: "读取项目文件前询问", rest: { note: "保留字段" } },
  ]);
  assert.equal(snapshot.dangerousCommandGuard, false);
  assert.equal(snapshot.readbackMatched, true);
  assert.equal(normalizeRulesResponse({ rules: enriched, readbackMatched: false }).readbackMatched, false);
});

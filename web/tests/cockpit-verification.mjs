import test from "node:test";
import assert from "node:assert/strict";
import { verificationForView } from "../../plugins/cockpit-src/src/model/verification.js";

function cmdCall(command, extra = {}) {
  return {
    id: extra.id || "call-1",
    name: extra.name || "bash",
    input: { command, ...(extra.cwd ? { cwd: extra.cwd } : {}) },
    ...extra,
  };
}

function makeTurnView(turns, messages, extra = {}) {
  return {
    id: "sess-main",
    turns,
    messages,
    ...extra,
  };
}

test("positive: direct verification commands with exitCode 0 return ok receipts", () => {
  const cases = [
    ["node --test verification.test.mjs", "ℹ tests 5\nℹ pass 5\nℹ fail 0", "最近测试 · 退出码 0"],
    ["npm run build", "built in 1.2s", "最近构建 · 退出码 0"],
    ["tsc --noEmit", "", "最近校验 · 退出码 0"],
    ["npm pack", "pkg-1.0.0.tgz", "最近验收 · 退出码 0"],
  ];

  for (const [command, output, expectedLabel] of cases) {
    const view = makeTurnView(
      [{ turn_id: "t1", ordinal: 1, started_at: "2026-01-01T00:00:00Z" }],
      [
        { id: "m1", role: "user", turnId: "t1", text: "verify" },
        { id: "m2", role: "assistant", turnId: "t1", toolCalls: [cmdCall(command, { exitCode: 0, output })] },
      ],
    );
    assert.deepEqual(verificationForView(view), { label: expectedLabel, tone: "ok" });
  }
});

test("native Shell receipts require an unambiguous, completed main-agent call in this turn", () => {
  const call = cmdCall("npm test", { name: "Shell", status: "completed", output: { exitCode: 0, stdout: "3 passed" } });
  const view = (changes = {}, extra = {}) => makeTurnView([{ turn_id: "t1", ordinal: 1 }], [
    { id: "m1", role: "assistant", turnId: "t1", toolCalls: [{ ...call, ...changes }] },
  ], extra);
  assert.deepEqual(verificationForView(view({ agent: { id: "main" } })), { label: "最近测试 · 退出码 0", tone: "ok" });
  for (const changes of [
    { agent: { id: "review" } }, { agentId: "review" }, { agentId: "main", agent_id: "review" },
    { turnId: "t0" }, { state: "running" }, { outcome: "failed" }, { status: "running" },
    { exitCode: 0, output: { exit_code: 1 } }, { output: { exitCode: 0, returncode: 2 } },
    { output: { exitCode: 0, truncated: true } }, { output: { exitCode: 0, stdout: "x".repeat(20000) } },
  ]) assert.notEqual(verificationForView(view(changes))?.tone, "ok", JSON.stringify(changes).slice(0, 100));
  assert.equal(verificationForView(view({}, { agent: { name: "review" } })), null);
  const next = view();
  next.messages.push({ id: "m2", turnId: "t2", role: "user", text: "next" });
  assert.equal(verificationForView(next), null);
  const duplicate = view();
  duplicate.messages[0].toolCalls.push({ ...call, output: {} });
  assert.notEqual(verificationForView(duplicate)?.tone, "ok");
});

test("positive: non-verification command after passing test keeps ok receipt", () => {
  const view = makeTurnView(
    [{ turn_id: "t1", ordinal: 1 }],
    [
      {
        id: "m1",
        role: "assistant",
        turnId: "t1",
        toolCalls: [
          cmdCall("npm test", { id: "c1", exitCode: 0, output: "3 passed" }),
          cmdCall("git status", { id: "c2", exitCode: 0, output: "clean" }),
        ],
      },
    ],
  );
  assert.deepEqual(verificationForView(view), { label: "最近测试 · 退出码 0", tone: "ok" });
});

test("positive: handles descending turns/messages and edit-then-retest in current turn", () => {
  const view = makeTurnView(
    [
      { turn_id: "t2", ordinal: 2, started_at: "2026-01-01T00:02:00Z" },
      { turn_id: "t1", ordinal: 1, started_at: "2026-01-01T00:01:00Z" },
    ],
    [
      {
        id: "m2",
        role: "assistant",
        turnId: "t2",
        toolCalls: [
          cmdCall("npm test", { id: "c2", exitCode: 1, output: "FAIL" }),
          { id: "e1", name: "edit_file", input: { path: "a.js" } },
          cmdCall("npm test", { id: "c3", exitCode: 0, output: "2 passed" }),
        ],
      },
      {
        id: "m1",
        role: "assistant",
        turnId: "t1",
        toolCalls: [cmdCall("npm run build", { id: "c1", exitCode: 1, output: "Build failed" })],
      },
    ],
  );
  assert.deepEqual(verificationForView(view), { label: "最近测试 · 退出码 0", tone: "ok" });
});

test("negative: failing build or test returns error tone", () => {
  const view = makeTurnView(
    [{ turn_id: "t1", ordinal: 1 }],
    [
      {
        id: "m1",
        role: "assistant",
        turnId: "t1",
        toolCalls: [
          cmdCall("npm test", { id: "c1", exitCode: 0, output: "1 passed" }),
          cmdCall("npm run build", { id: "c2", exitCode: 1, output: "Build failed" }),
        ],
      },
    ],
  );
  assert.deepEqual(verificationForView(view), { label: "最近构建 · 失败", tone: "error" });
});

test("negative: assistant text claim without verification command returns null", () => {
  const view = makeTurnView(
    [{ turn_id: "t1", ordinal: 1 }],
    [
      { id: "m1", role: "user", turnId: "t1", text: "跑测试" },
      { id: "m2", role: "assistant", turnId: "t1", text: "所有测试已通过，退出码 0，任务已完成。" },
    ],
  );
  assert.equal(verificationForView(view), null);
});

test("previous turn: does not reuse passed verification from an earlier turn", () => {
  const withMessagesInNewTurn = makeTurnView(
    [
      { turn_id: "t1", ordinal: 1 },
      { turn_id: "t2", ordinal: 2 },
    ],
    [
      { id: "m1", role: "assistant", turnId: "t1", toolCalls: [cmdCall("npm test", { id: "c1", exitCode: 0, output: "ok" })] },
      { id: "m2", role: "user", turnId: "t2", text: "再改一下文案" },
      { id: "m3", role: "assistant", turnId: "t2", text: "已修改" },
    ],
  );
  assert.equal(verificationForView(withMessagesInNewTurn), null);

  const newerTurnWithoutMessages = makeTurnView(
    [
      { turn_id: "t1", ordinal: 1 },
      { turn_id: "t2", ordinal: 2 },
    ],
    [
      { id: "m1", role: "assistant", turnId: "t1", toolCalls: [cmdCall("npm test", { id: "c1", exitCode: 0, output: "ok" })] },
    ],
  );
  assert.equal(verificationForView(newerTurnWithoutMessages), null);

  const untaggedUserTurns = {
    messages: [
      { id: "m1", role: "user", text: "run tests" },
      { id: "m2", role: "assistant", toolCalls: [cmdCall("npm test", { id: "c1", exitCode: 0, output: "ok" })] },
      { id: "m3", role: "user", text: "next task" },
      { id: "m4", role: "assistant", text: "done" },
    ],
  };
  assert.equal(verificationForView(untaggedUserTurns), null);
});

test("ownerless output and other agents are never treated as passing", () => {
  const orphanWithTurns = makeTurnView(
    [{ turn_id: "t1", ordinal: 1 }],
    [
      { id: "m0", role: "tool", toolCalls: [cmdCall("npm test", { id: "c0", exitCode: 0, output: "ok" })] },
    ],
  );
  assert.equal(verificationForView(orphanWithTurns), null);

  const bareOrphanOutput = {
    messages: [
      { id: "m0", role: "tool", toolCalls: [cmdCall("npm test", { id: "c0", exitCode: 0, output: "ok" })] },
    ],
  };
  assert.equal(verificationForView(bareOrphanOutput), null);

  const subagentView = makeTurnView(
    [{ turn_id: "t1", ordinal: 1 }],
    [
      { id: "m1", role: "assistant", turnId: "t1", isSubagent: true, toolCalls: [cmdCall("npm test", { id: "c1", exitCode: 0, output: "ok" })] },
      { id: "m2", role: "assistant", turnId: "t1", agentId: "other-agent", toolCalls: [cmdCall("npm test", { id: "c2", exitCode: 0, output: "ok" })] },
      { id: "m3", role: "assistant", turnId: "t1", sessionId: "sess-other", toolCalls: [cmdCall("npm test", { id: "c3", exitCode: 0, output: "ok" })] },
      { id: "m4", role: "assistant", turnId: "t1", toolCalls: [{ id: "c4", name: "invoke_subagent", input: { command: "npm test" }, exitCode: 0 }] },
    ],
    { agentId: "main-agent" },
  );
  assert.equal(verificationForView(subagentView), null);
});

test("missing exit code, masked pipes, empty tests, and timeouts never pass", () => {
  const noExitCode = makeTurnView(
    [{ turn_id: "t1", ordinal: 1 }],
    [
      {
        id: "m1",
        role: "assistant",
        turnId: "t1",
        toolCalls: [cmdCall("npm test", { status: "completed", output: "all green\nexit code: 0" })],
      },
    ],
  );
  assert.deepEqual(verificationForView(noExitCode), { label: "测试结果待核对", tone: "unknown" });

  const maskedPipe = makeTurnView(
    [{ turn_id: "t1", ordinal: 1 }],
    [
      {
        id: "m1",
        role: "assistant",
        turnId: "t1",
        toolCalls: [cmdCall("npm test | tee out.log", { exitCode: 0, output: "ok" })],
      },
    ],
  );
  assert.deepEqual(verificationForView(maskedPipe), { label: "测试结果待核对", tone: "unknown" });

  const maskedFallback = makeTurnView(
    [{ turn_id: "t1", ordinal: 1 }],
    [
      {
        id: "m1",
        role: "assistant",
        turnId: "t1",
        toolCalls: [cmdCall("npm test || true", { exitCode: 0, output: "ok" })],
      },
    ],
  );
  assert.deepEqual(verificationForView(maskedFallback), { label: "测试结果待核对", tone: "unknown" });

  const emptyPytest = makeTurnView(
    [{ turn_id: "t1", ordinal: 1 }],
    [
      {
        id: "m1",
        role: "assistant",
        turnId: "t1",
        toolCalls: [cmdCall("pytest", { exitCode: 0, output: "collected 0 items\nno tests ran in 0.01s" })],
      },
    ],
  );
  assert.deepEqual(verificationForView(emptyPytest), { label: "测试结果待核对", tone: "unknown" });

  const emptyNodeTest = makeTurnView(
    [{ turn_id: "t1", ordinal: 1 }],
    [
      {
        id: "m1",
        role: "assistant",
        turnId: "t1",
        toolCalls: [cmdCall("node --test", { exitCode: 0, output: "ℹ tests 0\nℹ pass 0\nℹ fail 0" })],
      },
    ],
  );
  assert.deepEqual(verificationForView(emptyNodeTest), { label: "测试结果待核对", tone: "unknown" });

  const timedOutEvenWithZero = makeTurnView(
    [{ turn_id: "t1", ordinal: 1 }],
    [
      {
        id: "m1",
        role: "assistant",
        turnId: "t1",
        toolCalls: [cmdCall("npm test", { exitCode: 0, status: "timeout", output: "Command timed out after 30s" })],
      },
    ],
  );
  assert.deepEqual(verificationForView(timedOutEvenWithZero), { label: "最近测试 · 超时", tone: "error" });
});

test("edits after latest verification command downgrade to re-verify state", () => {
  const afterEditFile = makeTurnView(
    [{ turn_id: "t1", ordinal: 1 }],
    [
      {
        id: "m1",
        role: "assistant",
        turnId: "t1",
        toolCalls: [
          cmdCall("npm test", { id: "c1", exitCode: 0, output: "2 passed" }),
          { id: "e1", name: "edit_file", input: { path: "src/app.js" } },
        ],
      },
    ],
  );
  assert.deepEqual(verificationForView(afterEditFile), { label: "测试后待复测", tone: "unknown" });

  const afterApplyEdits = makeTurnView(
    [{ turn_id: "t1", ordinal: 1 }],
    [
      {
        id: "m1",
        role: "assistant",
        turnId: "t1",
        toolCalls: [
          cmdCall("npm run build", { id: "c1", exitCode: 0, output: "done" }),
          { id: "e2", name: "mcp_agy-fast_fast_apply_edits", input: { edits: [] } },
        ],
      },
    ],
  );
  assert.deepEqual(verificationForView(afterApplyEdits), { label: "构建后待复测", tone: "unknown" });
});

test("never leaks commands, paths, session content, IDs, or task-completion claims", () => {
  const secrets = [
    "SECRET_CMD_ARG",
    "/example/fixture/secret-repo/app.spec.mjs",
    "SECRET_STDOUT_VALUE",
    "SECRET_SESSION_999",
    "SECRET_TURN_888",
    "SECRET_CALL_777",
    "SECRET_CHAT_CONTENT",
    "任务已完成",
  ];

  const views = [
    makeTurnView(
      [{ turn_id: "SECRET_TURN_888", ordinal: 1 }],
      [
        { id: "m1", role: "user", turnId: "SECRET_TURN_888", text: "SECRET_CHAT_CONTENT" },
        {
          id: "m2",
          role: "assistant",
          turnId: "SECRET_TURN_888",
          toolCalls: [
            cmdCall("node --test /example/fixture/secret-repo/app.spec.mjs --grep=SECRET_CMD_ARG", {
              id: "SECRET_CALL_777",
              cwd: "/example/fixture/secret-repo",
              exitCode: 0,
              output: "SECRET_STDOUT_VALUE\nℹ tests 1\nℹ pass 1",
            }),
          ],
        },
      ],
      { id: "SECRET_SESSION_999" },
    ),
    makeTurnView(
      [{ turn_id: "SECRET_TURN_888", ordinal: 1 }],
      [
        {
          id: "m2",
          role: "assistant",
          turnId: "SECRET_TURN_888",
          toolCalls: [
            cmdCall("npm run build --prefix /example/fixture/secret-repo/app.spec.mjs SECRET_CMD_ARG", {
              id: "SECRET_CALL_777",
              exitCode: 1,
              output: "SECRET_STDOUT_VALUE",
            }),
          ],
        },
      ],
      { id: "SECRET_SESSION_999" },
    ),
    makeTurnView(
      [{ turn_id: "SECRET_TURN_888", ordinal: 1 }],
      [
        {
          id: "m2",
          role: "assistant",
          turnId: "SECRET_TURN_888",
          toolCalls: [
            cmdCall("npm test SECRET_CMD_ARG", {
              id: "SECRET_CALL_777",
              status: "completed",
              output: "SECRET_STDOUT_VALUE",
            }),
          ],
        },
      ],
      { id: "SECRET_SESSION_999" },
    ),
  ];

  for (const view of views) {
    const result = verificationForView(view);
    assert.ok(result && typeof result === "object");
    assert.deepEqual(Object.keys(result).sort(), ["label", "tone"]);
    assert.ok(["ok", "error", "unknown"].includes(result.tone));
    for (const secret of secrets) {
      assert.equal(result.label.includes(secret), false);
    }
  }
});

test("bounded processing on large history and invalid inputs", () => {
  assert.equal(verificationForView(null), null);
  assert.equal(verificationForView({}), null);

  const turns = [];
  const messages = [];
  for (let i = 1; i <= 1500; i += 1) {
    const tid = `t-${i}`;
    turns.push({ turn_id: tid, ordinal: i });
    messages.push({
      id: `m-${i}`,
      role: "assistant",
      turnId: tid,
      toolCalls: [cmdCall("npm test", { id: `c-${i}`, exitCode: i === 1500 ? 0 : 1, output: "x".repeat(500) })],
    });
  }

  const result = verificationForView(makeTurnView(turns, messages));
  assert.deepEqual(result, { label: "最近测试 · 退出码 0", tone: "ok" });
  assert.deepEqual(verificationForView(makeTurnView(turns, [...messages].reverse())), result);
  assert.deepEqual(verificationForView(makeTurnView([...turns].reverse(), messages)), result);
  assert.equal(verificationForView(makeTurnView(turns, [...messages, { role: "user", turnId: "new" }])), null);
});

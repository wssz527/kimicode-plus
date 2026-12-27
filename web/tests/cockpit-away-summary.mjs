import test from "node:test";
import assert from "node:assert/strict";
import { createAwaySummary } from "../../plugins/cockpit-src/src/model/away-summary.js";

function emptySnapshot(overrides = {}) {
  return {
    approvals: [],
    stalledOrError: [],
    suspected: [],
    running: [],
    disconnected: false,
    ...overrides,
  };
}

function makeApproval(sessionId, interactionId, extra = {}) {
  return {
    key: `${sessionId}:${interactionId}`,
    sessionId,
    sessionTitle: `会话 ${sessionId}`,
    interactionId,
    kind: "approval",
    toolName: "shell",
    summary: "敏感审批正文",
    waitingMs: 1000,
    ...extra,
  };
}

function makeSessionError(sessionId, extra = {}) {
  return {
    key: `stalled:${sessionId}`,
    sessionId,
    sessionTitle: `会话 ${sessionId}`,
    kind: "error",
    level: "confirmed_anomaly",
    reason: "敏感错误详情",
    durationMs: 2000,
    ...extra,
  };
}

function makeTaskIssue(sessionId, taskId, level = "confirmed_anomaly", extra = {}) {
  const key = `task:${JSON.stringify([
    sessionId,
    "main",
    taskId,
    level === "confirmed_anomaly" ? "error" : "stalled",
    level,
    extra.runId ?? "run-1",
    extra.startedAtMs ?? 1000,
    extra.endedAtMs ?? 0,
    extra.turnId || "",
    "",
    extra.taskExtra || "",
    0,
  ])}`;
  return {
    key,
    sessionId,
    sessionTitle: `会话 ${sessionId}`,
    taskId,
    agentId: "main",
    kind: "task_stalled",
    level,
    reason: "任务卡住原因",
    durationMs: 3000,
    ...extra,
  };
}

function makeRunning(sessionId) {
  return {
    key: `running:${sessionId}`,
    sessionId,
    sessionTitle: `会话 ${sessionId}`,
    elapsedMs: 5000,
  };
}

test("静默离开与未离开直接返回均得到 null", () => {
  const away = createAwaySummary();
  assert.equal(away.read(), null);
  assert.equal(away.returnTo(emptySnapshot({ approvals: [makeApproval("s1", "a1")] })), null);
  assert.equal(away.update(emptySnapshot({ approvals: [makeApproval("s1", "a1")] })), null);

  const baseline = emptySnapshot({
    approvals: [makeApproval("s1", "a1")],
    stalledOrError: [makeSessionError("s2")],
    running: [makeRunning("s3")],
  });
  away.leave(baseline);
  // 运行中任务消失不得被推断为完成或失败
  assert.equal(away.returnTo(emptySnapshot({
    approvals: [makeApproval("s1", "a1")],
    stalledOrError: [makeSessionError("s2")],
    running: [],
  })), null);
  assert.equal(away.read(), null);
});

test("断连与不完整刷新保留基线等待下一次可信连接", () => {
  const away = createAwaySummary();
  away.leave(emptySnapshot({ approvals: [makeApproval("s1", "old")] }));

  // 断连返回不消费基线，也不误报
  assert.equal(away.returnTo(emptySnapshot({
    disconnected: true,
    approvals: [makeApproval("s1", "old"), makeApproval("s2", "new")],
  })), null);

  // 部分失败返回同样保留基线
  assert.equal(away.returnTo(emptySnapshot({
    partialErrorCount: 1,
    approvals: [makeApproval("s1", "old"), makeApproval("s2", "new")],
  })), null);

  // 恢复可信连接后与最初基线比较
  const res = away.returnTo(emptySnapshot({
    approvals: [makeApproval("s1", "old"), makeApproval("s2", "new")],
  }));
  assert.deepEqual(res, {
    items: [{ key: "s2:new", sessionId: "s2", title: "会话 s2", kind: "approval" }],
    total: 1,
  });

  // 离开时若已断连，不锁空基线以免重连后把旧卡误算新事件
  const awayOffline = createAwaySummary();
  awayOffline.leave(emptySnapshot({ disconnected: true }));
  assert.equal(awayOffline.returnTo(emptySnapshot({
    stalledOrError: [makeSessionError("s9")],
  })), null);
});

test("重复离开锁住第一次基线，不被第二次覆盖", () => {
  const away = createAwaySummary();
  away.leave(emptySnapshot({ approvals: [makeApproval("s1", "old")] }));
  // 第二次离开时新出现的 s2:new 不应被吞进基线
  away.leave(emptySnapshot({
    approvals: [makeApproval("s1", "old"), makeApproval("s2", "new")],
  }));
  // 断连的重复离开也不影响已锁基线
  away.leave(emptySnapshot({ disconnected: true }));

  const res = away.returnTo(emptySnapshot({
    approvals: [makeApproval("s1", "old"), makeApproval("s2", "new")],
  }));
  assert.deepEqual(res, {
    items: [{ key: "s2:new", sessionId: "s2", title: "会话 s2", kind: "approval" }],
    total: 1,
  });
});

test("旧卡片、时间变动、无效项与不再运行都不误算新事件", () => {
  const away = createAwaySummary();
  away.leave(emptySnapshot({
    approvals: [makeApproval("s1", "a1", { waitingMs: 100 })],
    stalledOrError: [
      makeSessionError("s2", { turnId: "", durationMs: 1000, reason: "旧错误" }),
      makeSessionError("s3", { turnId: "t1", reason: "旧回合错误" }),
    ],
    suspected: [
      makeTaskIssue("s4", "task-1", "suspected_stall"),
    ],
    running: [makeRunning("s5")],
  }));

  const res = away.returnTo(emptySnapshot({
    approvals: [
      makeApproval("s1", "a1", { waitingMs: 99999, summary: "变更后的正文" }),
      makeApproval("s6", "resolved-1", { resolved: true }),
      makeApproval("s7", "archived-1", { archived: true }),
    ],
    stalledOrError: [
      makeSessionError("s2", { turnId: "t-later", durationMs: 99999, reason: "刷新后的文案" }),
      makeSessionError("s3", { turnId: "t2", reason: "新回合错误" }),
      makeSessionError("s8", { kind: "CACHE_MISS_SPIKE" }),
      makeTaskIssue("s4", "task-1", "confirmed_anomaly"),
    ],
    suspected: [
      makeTaskIssue("s9", "long-1", "long_running"),
    ],
    running: [],
  }));

  assert.equal(res.total, 2);
  assert.deepEqual(res.items.map(i => [i.sessionId, i.kind]), [
    ["s3", "error"],
    ["s4", "error"],
  ]);
});

test("按重要度排序、去重、最多返回5条且 total 为未截断数", () => {
  const away = createAwaySummary();
  away.leave(emptySnapshot());

  const res = away.returnTo(emptySnapshot({
    suspected: [
      makeTaskIssue("s7", "t7", "suspected_stall"),
      makeTaskIssue("s8", "t8", "suspected_stall"),
    ],
    stalledOrError: [
      makeTaskIssue("s5", "t5", "confirmed_anomaly"),
      makeSessionError("s4", { kind: "recovering" }),
      makeSessionError("s3", { kind: "error" }),
      { ...makeApproval("s1", "a1") },
    ],
    approvals: [
      makeApproval("s1", "a1"),
      makeApproval("s1", "a1"),
      makeApproval("s2", "q2", { kind: "question" }),
    ],
  }));

  assert.equal(res.total, 7);
  assert.equal(res.items.length, 5);
  assert.deepEqual(res.items.map(i => [i.sessionId, i.kind]), [
    ["s1", "approval"],
    ["s2", "approval"],
    ["s3", "error"],
    ["s4", "error"],
    ["s5", "error"],
  ]);
  for (const item of res.items) {
    assert.deepEqual(Object.keys(item).sort(), ["key", "kind", "sessionId", "title"]);
  }

  // 返回值是独立副本
  res.items.pop();
  assert.equal(away.read().items.length, 5);
});

test("update 仅剔除已解除项并补位，断连保留，dismiss 与 reset 生效", () => {
  const away = createAwaySummary();
  away.leave(emptySnapshot());

  const initial = emptySnapshot({
    approvals: [makeApproval("s1", "a1")],
    stalledOrError: [
      makeSessionError("s2", { turnId: "t2" }),
      makeSessionError("s3"),
      makeSessionError("s4"),
      makeSessionError("s5"),
    ],
    suspected: [makeTaskIssue("s6", "t6", "suspected_stall")],
  });
  const afterReturn = away.returnTo(initial);
  assert.equal(afterReturn.total, 6);
  assert.equal(afterReturn.items.length, 5);

  // 断连 update 不清除当前摘要
  assert.equal(away.update(emptySnapshot({ disconnected: true })).total, 6);

  // 解除 s1 与 s2（s2 进入新回合 t3，不算旧项保留也不新增 t3），并新增 s7（不应加入）
  const afterUpdate = away.update(emptySnapshot({
    approvals: [makeApproval("s7", "new-after-return")],
    stalledOrError: [
      makeSessionError("s2", { turnId: "t3" }),
      makeSessionError("s3"),
      makeSessionError("s4"),
      makeSessionError("s5"),
    ],
    suspected: [makeTaskIssue("s6", "t6", "suspected_stall")],
  }));
  assert.equal(afterUpdate.total, 4);
  assert.deepEqual(afterUpdate.items.map(i => i.sessionId), ["s3", "s4", "s5", "s6"]);

  // 全部解除后归为 null
  assert.equal(away.update(emptySnapshot()), null);
  assert.equal(away.read(), null);

  // dismiss 清当前摘要
  away.leave(emptySnapshot());
  assert.equal(away.returnTo(emptySnapshot({ approvals: [makeApproval("s1", "a1")] })).total, 1);
  away.dismiss();
  assert.equal(away.read(), null);
  assert.equal(away.update(emptySnapshot({ approvals: [makeApproval("s1", "a1")] })), null);

  // reset 全清（包括已锁基线）
  away.leave(emptySnapshot());
  away.reset();
  assert.equal(away.returnTo(emptySnapshot({ approvals: [makeApproval("s1", "a1")] })), null);
  assert.equal(away.read(), null);
});

test("不保留正文、敏感命令、证据对象或全量 view", () => {
  const away = createAwaySummary();
  away.leave(emptySnapshot());

  const secretCmd = "probe --private SECRET_TOKEN_123 sample.invalid";
  const secretReason = "SECRET_REASON_XYZ";
  const secretSummary = "SECRET_SUMMARY_ABC";
  const res = away.returnTo(emptySnapshot({
    approvals: [
      makeApproval("s1", "", {
        key: `s1:${secretCmd}`,
        toolName: secretCmd,
        summary: secretSummary,
        evidence: { raw: secretReason },
      }),
    ],
    stalledOrError: [
      makeTaskIssue("s2", "t2", "confirmed_anomaly", {
        runId: "",
        startedAtMs: 0,
        endedAtMs: 0,
        taskExtra: `task_stalled|desc|${secretCmd}|failed`,
        command: secretCmd,
        reason: secretReason,
        stalledTasks: [{ command: secretCmd }],
      }),
    ],
  }));

  const serialized = JSON.stringify(res);
  assert.equal(res.total, 2);
  assert.equal(serialized.includes("SECRET_TOKEN_123"), false);
  assert.equal(serialized.includes("SECRET_REASON_XYZ"), false);
  assert.equal(serialized.includes("SECRET_SUMMARY_ABC"), false);
});

test("有界内存：超限基线 fail-closed 不误报，超限新卡截断但 total 准确", () => {
  const away = createAwaySummary();
  const hugeBaseline = Array.from({ length: 2100 }, (_, i) => makeApproval(`s${i}`, `a${i}`));
  away.leave(emptySnapshot({ approvals: hugeBaseline }));
  assert.equal(away.returnTo(emptySnapshot({
    approvals: [...hugeBaseline, makeApproval("s-new", "a-new")],
  })), null);

  const awayNew = createAwaySummary();
  awayNew.leave(emptySnapshot());
  const hugeNew = Array.from({ length: 600 }, (_, i) => makeApproval(`n${i}`, `i${i}`));
  const res = awayNew.returnTo(emptySnapshot({ approvals: hugeNew }));
  assert.equal(res.total, 600);
  assert.equal(res.items.length, 5);
});

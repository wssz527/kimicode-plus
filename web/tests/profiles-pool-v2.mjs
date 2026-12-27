import test from "node:test";
import assert from "node:assert/strict";

import {
  normalizePoolEntries,
  normalizeProfile,
  validateProfile,
  sameEffectivePoolEntries,
  buildAgentPoolSetPayload,
  validateRollbackTarget,
  computeProfileDiff,
} from "../../plugins/profiles-src/src/model/profile-diff.js";
import { normalizeLiveConfigSnapshot } from "../../plugins/profiles-src/src/services/config.js";
import { cloneProfileToDraft, draftToProfile } from "../../plugins/profiles-src/src/state/editor.js";
import { runApplySteps } from "../../plugins/profiles-src/src/state/apply-transaction.js";

const LEGACY_FORBIDDEN_KEYS = ["defaultModel", "default_model", "model", "force", "default_effort", "effort"];

function assertNoLegacyPoolKeys(obj) {
  for (const key of LEGACY_FORBIDDEN_KEYS) {
    assert.equal(Object.hasOwn(obj, key), false, `不应包含旧协议或全局档位字段: ${key}`);
  }
}

function makeBaseProfile(agentPool, overrides = {}) {
  return {
    id: "synth-profile-1",
    name: "合成预设",
    note: "",
    directory: "/tmp/synth-workspace",
    matchMode: "prefix",
    applyDefaultModel: false,
    defaultModel: "",
    applyAgentPool: true,
    agentPool,
    applyRules: false,
    dangerousCommandGuard: true,
    rules: [],
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    ...overrides,
  };
}

function makeV2PoolRaw(overrides = {}) {
  return {
    poolVersion: 2,
    revision: "rev-1",
    entries: [
      { key: "acme/model_fast", desc: "快速推理", effort: "low" },
      { key: "beta/deep_reasoner", desc: "深度思考" },
    ],
    providers: ["acme", "beta"],
    followMain: true,
    rule: "prefer fast for short tasks",
    timeoutMs: 90500,
    maxStepsPerTurn: 24,
    ...overrides,
  };
}

test("损坏的候选列表不得被缩短后覆盖现有候选", () => {
  const broken = makeBaseProfile({ poolVersion: 2, entries: [{ key: "p/a", desc: "A" }, null], timeoutMs: 1500 });
  assert.throws(() => buildAgentPoolSetPayload(broken, "rev-1", makeV2PoolRaw()), /候选列表不完整/);
  const payload = buildAgentPoolSetPayload(normalizeProfile(broken), "rev-1", makeV2PoolRaw());
  assert.equal(Object.hasOwn(payload, "entries"), false);
});

test("只编辑运行上限的 v2 方案经过保存和再编辑仍保留现有候选及路由", () => {
  const draft = cloneProfileToDraft(makeBaseProfile({ poolVersion: 2 }));
  draft.agentPool.timeoutText = "1.5";
  draft.agentPool.maxStepsText = "32";
  const saved = JSON.parse(JSON.stringify(normalizeProfile(draftToProfile(draft))));
  for (const item of [saved, draftToProfile(cloneProfileToDraft(saved))]) {
    const current = makeV2PoolRaw();
    const payload = buildAgentPoolSetPayload(item, current.revision, current);
    assert.deepEqual(payload, { revision: "rev-1", poolVersion: 2, timeoutMs: 1500, maxStepsPerTurn: 32 });
    const same = { ...current, timeoutMs: 1500, maxStepsPerTurn: 32 };
    assert.equal(computeProfileDiff(item, { pool: same, defaultModel: "", rules: [] }).hasChanges, false);
  }
});

function makeApplyHarness({ before, saved, after, profile, preview = { poolRevision: "rev-1" } }) {
  const calls = [];
  let getCount = 0;
  const run = {
    isRollback: false,
    steps: [
      { key: "agentPool", status: "pending", conflict: false, readbackWarning: false, detail: "" },
    ],
  };
  const capture = {};
  const request = async (method, payload) => {
    calls.push({ method, payload });
    if (method === "agents.pool.get") {
      getCount += 1;
      return getCount === 1 ? before : after;
    }
    if (method === "agents.pool.set") {
      return saved;
    }
    throw new Error(`未预期的请求: ${method}`);
  };
  return {
    calls,
    run,
    capture,
    execute: () => runApplySteps({
      request,
      alive: () => true,
      progress: () => {},
      run,
      profile,
      preview,
      capture,
    }),
  };
}

test("normalizeLiveConfigSnapshot：解析 v2 池快照并保留顺序、alias、单项 effort、全局字段和毫秒超时", () => {
  const snap = normalizeLiveConfigSnapshot(
    { default_model: "main/model_v1" },
    makeV2PoolRaw(),
    { revision: "rules-1", dangerousCommandGuard: true, rules: [] },
  );

  assert.equal(snap.defaultModel, "main/model_v1");
  assert.equal(snap.pool.poolVersion, 2);
  assert.equal(snap.pool.revision, "rev-1");
  assert.deepEqual(snap.pool.entries, [
    { key: "acme/model_fast", desc: "快速推理", effort: "low" },
    { key: "beta/deep_reasoner", desc: "深度思考" },
  ]);
  assert.equal(Object.hasOwn(snap.pool.entries[1], "effort"), false);
  assert.deepEqual(snap.pool.providers, ["acme", "beta"]);
  assert.equal(snap.pool.followMain, true);
  assert.equal(snap.pool.rule, "prefer fast for short tasks");
  assert.equal(snap.pool.timeoutMs, 90500);
  assert.equal(snap.pool.maxStepsPerTurn, 24);
  assert.equal(Object.hasOwn(snap.pool, "effort"), false);
  assert.equal(snap.pool.defaultModel || "", "");
});

test("normalizeLiveConfigSnapshot：v2 显式空全局字段与空 entries 不伪造默认模型或优先级", () => {
  const snap = normalizeLiveConfigSnapshot(
    null,
    makeV2PoolRaw({
      revision: "rev-empty",
      entries: [],
      providers: [],
      followMain: false,
      rule: "",
      timeoutMs: 0,
      maxStepsPerTurn: 0,
    }),
    null,
  );

  assert.equal(snap.pool.poolVersion, 2);
  assert.equal(snap.pool.revision, "rev-empty");
  assert.deepEqual(snap.pool.entries, []);
  assert.deepEqual(snap.pool.providers, []);
  assert.equal(snap.pool.followMain, false);
  assert.equal(snap.pool.rule, "");
  assert.equal(snap.pool.timeoutMs, 0);
  assert.equal(snap.pool.maxStepsPerTurn, 0);
  assert.equal(snap.pool.defaultModel || "", "");
});

test("normalizeLiveConfigSnapshot：旧版 v1 池快照不含 poolVersion 时仍可安全读取", () => {
  const snap = normalizeLiveConfigSnapshot(
    null,
    {
      revision: "rev-legacy",
      entries: [{ key: "acme/model_fast", desc: "快速推理" }],
      timeoutMs: 120250,
      maxStepsPerTurn: 12,
    },
    null,
  );

  assert.equal(snap.pool.revision, "rev-legacy");
  assert.deepEqual(snap.pool.entries, [{ key: "acme/model_fast", desc: "快速推理" }]);
  assert.equal(snap.pool.timeoutMs, 120250);
  assert.equal(snap.pool.maxStepsPerTurn, 12);
});

test("normalizePoolEntries：保留 alias 斜杠下划线、顺序、effort 档位及显式空串，缺省不补", () => {
  const normalized = normalizePoolEntries([
    { key: "acme/model_fast", desc: "快速推理", effort: "high" },
    { key: "beta/deep_reasoner", description: "清除档位", effort: "" },
    { key: "gamma/helper_lite", desc: "继承档位" },
  ]);

  assert.deepEqual(normalized, [
    { key: "acme/model_fast", desc: "快速推理", effort: "high" },
    { key: "beta/deep_reasoner", desc: "清除档位", effort: "" },
    { key: "gamma/helper_lite", desc: "继承档位" },
  ]);
  assert.equal(Object.hasOwn(normalized[1], "effort"), true);
  assert.equal(normalized[1].effort, "");
  assert.equal(Object.hasOwn(normalized[2], "effort"), false);
});

test("sameEffectivePoolEntries：区分顺序与单项 effort 变化或清除", () => {
  const base = [
    { key: "acme/model_fast", desc: "快速推理", effort: "low" },
    { key: "beta/deep_reasoner", desc: "深度思考", effort: "high" },
  ];

  assert.equal(sameEffectivePoolEntries(base, [
    { key: "acme/model_fast", desc: "快速推理", effort: "low" },
    { key: "beta/deep_reasoner", desc: "深度思考", effort: "high" },
  ]), true);

  assert.equal(sameEffectivePoolEntries(base, [base[1], base[0]]), false);

  assert.equal(sameEffectivePoolEntries(base, [
    { key: "acme/model_fast", desc: "快速推理", effort: "medium" },
    { key: "beta/deep_reasoner", desc: "深度思考", effort: "high" },
  ]), false);

  assert.equal(sameEffectivePoolEntries(base, [
    { key: "acme/model_fast", desc: "快速推理", effort: "" },
    { key: "beta/deep_reasoner", desc: "深度思考", effort: "high" },
  ]), false);
});

test("validateProfile：接受带斜杠下划线 alias 与毫秒超时", () => {
  const profile = normalizeProfile(makeBaseProfile({
    poolVersion: 2,
    entries: [
      { key: "acme/model_fast", desc: "快速推理", effort: "low" },
      { key: "beta/deep_reasoner", desc: "深度思考", effort: "" },
    ],
    providers: ["acme"],
    followMain: false,
    rule: "",
    timeoutMs: 90500,
    maxSteps: 16,
  }));

  assert.deepEqual(validateProfile(profile), []);
});

test("草稿往返：保留 v2 单项档位、显式空串、缺省继承、全局字段与精确毫秒超时，不伪造 defaultModel", () => {
  const source = makeBaseProfile({
    poolVersion: 2,
    entries: [
      { key: "acme/model_fast", desc: "快速推理", effort: "high" },
      { key: "beta/deep_reasoner", desc: "清空档位", effort: "" },
      { key: "gamma/helper_lite", desc: "继承档位" },
    ],
    providers: ["beta", "acme"],
    followMain: true,
    rule: "strict order",
    timeoutMs: 90500,
    maxSteps: 18,
  });

  const draft = cloneProfileToDraft(source);
  assert.equal(draft.agentPool.timeoutText, "90.5");
  assert.equal(draft.agentPool.entries[0].key, "acme/model_fast");
  assert.equal(draft.agentPool.entries[0].effort, "high");
  assert.equal(draft.agentPool.entries[1].effort, "");
  assert.equal(Object.hasOwn(draft.agentPool.entries[2], "effort"), false);

  const saved = draftToProfile(draft);
  assert.equal(saved.agentPool.timeoutMs, 90500);
  assert.equal(saved.agentPool.maxSteps, 18);
  assert.deepEqual(saved.agentPool.providers, ["beta", "acme"]);
  assert.equal(saved.agentPool.followMain, true);
  assert.equal(saved.agentPool.rule, "strict order");
  assert.equal(saved.agentPool.entries[0].key, "acme/model_fast");
  assert.equal(saved.agentPool.entries[0].effort, "high");
  assert.equal(saved.agentPool.entries[1].effort, "");
  assert.equal(Object.hasOwn(saved.agentPool.entries[2], "effort"), false);
  assert.equal(saved.agentPool.defaultModel || "", "");
});

test("草稿往返：v2 显式空全局字段与旧档案未指定全局字段严格区分", () => {
  const explicitEmpty = draftToProfile(cloneProfileToDraft(makeBaseProfile({
    poolVersion: 2,
    entries: [],
    providers: [],
    followMain: false,
    rule: "",
  })));
  const emptyPayload = buildAgentPoolSetPayload(explicitEmpty, "rev-2");
  assert.equal(emptyPayload.poolVersion, 2);
  assert.deepEqual(emptyPayload.entries, []);
  assert.notEqual(emptyPayload.clearPool, true);
  assert.deepEqual(emptyPayload.providers, []);
  assert.equal(emptyPayload.followMain, false);
  assert.equal(emptyPayload.rule, "");
  assertNoLegacyPoolKeys(emptyPayload);

  const legacy = draftToProfile(cloneProfileToDraft(makeBaseProfile({
    entries: [{ key: "acme/model_fast", desc: "快速推理" }],
    defaultModel: "acme/model_fast",
  })));
  const legacyPayload = buildAgentPoolSetPayload(legacy, "rev-2");
  assert.equal(legacyPayload.poolVersion, 2);
  assert.equal(Object.hasOwn(legacyPayload, "providers"), false);
  assert.equal(Object.hasOwn(legacyPayload, "followMain"), false);
  assert.equal(Object.hasOwn(legacyPayload, "rule"), false);
  assertNoLegacyPoolKeys(legacyPayload);
});

test("buildAgentPoolSetPayload：v2 有序候选、档位继承/清除、全局字段与原有毫秒超时", () => {
  const profile = makeBaseProfile({
    poolVersion: 2,
    entries: [
      { key: "beta/deep_reasoner", desc: "深度思考", effort: "high" },
      { key: "acme/model_fast", desc: "清除档位", effort: "" },
      { key: "gamma/helper_lite", desc: "继承档位" },
    ],
    defaultModel: "acme/model_fast",
    providers: ["beta", "acme"],
    followMain: false,
    rule: "",
    timeoutMs: 90500,
    maxSteps: 16,
  });

  const payload = buildAgentPoolSetPayload(profile, "rev-7");

  assert.equal(payload.poolVersion, 2);
  assert.equal(payload.revision, "rev-7");
  assert.notEqual(payload.clearPool, true);
  assert.deepEqual(payload.entries, [
    { key: "beta/deep_reasoner", desc: "深度思考", effort: "high" },
    { key: "acme/model_fast", desc: "清除档位", effort: "" },
    { key: "gamma/helper_lite", desc: "继承档位" },
  ]);
  assert.equal(Object.hasOwn(payload.entries[1], "effort"), true);
  assert.equal(Object.hasOwn(payload.entries[2], "effort"), false);
  assert.deepEqual(payload.providers, ["beta", "acme"]);
  assert.equal(payload.followMain, false);
  assert.equal(payload.rule, "");
  assert.equal(payload.timeoutMs, 90500);
  assert.equal(payload.maxStepsPerTurn, 16);
  assertNoLegacyPoolKeys(payload);
});

test("buildAgentPoolSetPayload：entries 为空默认只清显式项，仅 clearPool:true 清整个池", () => {
  const clearExplicitOnly = buildAgentPoolSetPayload(makeBaseProfile({
    poolVersion: 2,
    entries: [],
  }), "rev-8");

  assert.equal(clearExplicitOnly.poolVersion, 2);
  assert.deepEqual(clearExplicitOnly.entries, []);
  assert.notEqual(clearExplicitOnly.clearPool, true);
  assert.equal(Object.hasOwn(clearExplicitOnly, "providers"), false);
  assert.equal(Object.hasOwn(clearExplicitOnly, "followMain"), false);
  assert.equal(Object.hasOwn(clearExplicitOnly, "rule"), false);
  assertNoLegacyPoolKeys(clearExplicitOnly);

  const clearWholePool = buildAgentPoolSetPayload(makeBaseProfile({
    poolVersion: 2,
    clearPool: true,
    entries: [],
    clearTimeout: true,
    clearMaxSteps: true,
  }), "rev-9");

  assert.equal(clearWholePool.poolVersion, 2);
  assert.equal(clearWholePool.clearPool, true);
  assert.deepEqual(clearWholePool.entries ?? [], []);
  assert.equal(clearWholePool.clearTimeout, true);
  assert.equal(Object.hasOwn(clearWholePool, "timeoutMs"), false);
  assert.equal(clearWholePool.clearMaxSteps, true);
  assert.equal(Object.hasOwn(clearWholePool, "maxStepsPerTurn"), false);
  assertNoLegacyPoolKeys(clearWholePool);
});

test("computeProfileDiff：检测单项档位变更、清除与缺省继承，不误报遗留 defaultModel", () => {
  const live = normalizeLiveConfigSnapshot(null, makeV2PoolRaw(), null);

  const inheritOnly = makeBaseProfile({
    poolVersion: 2,
    entries: [
      { key: "acme/model_fast", desc: "快速推理" },
      { key: "beta/deep_reasoner", desc: "深度思考" },
    ],
    defaultModel: "beta/deep_reasoner",
  });
  const inheritDiff = computeProfileDiff(inheritOnly, live);
  assert.equal(inheritDiff.agentPool.entriesChanged, false);
  assert.equal(inheritDiff.agentPool.defaultModelChanged, false);
  assert.equal(inheritDiff.agentPool.changed, false);
  assert.equal(inheritDiff.hasChanges, false);

  const changeEffort = makeBaseProfile({
    poolVersion: 2,
    entries: [
      { key: "acme/model_fast", desc: "快速推理", effort: "high" },
      { key: "beta/deep_reasoner", desc: "深度思考" },
    ],
  });
  const effortDiff = computeProfileDiff(changeEffort, live);
  assert.equal(effortDiff.agentPool.entriesChanged, true);
  assert.equal(effortDiff.agentPool.changed, true);
  assert.equal(effortDiff.hasChanges, true);

  const clearEffort = makeBaseProfile({
    poolVersion: 2,
    entries: [
      { key: "acme/model_fast", desc: "快速推理", effort: "" },
      { key: "beta/deep_reasoner", desc: "深度思考" },
    ],
  });
  const clearEffortDiff = computeProfileDiff(clearEffort, live);
  assert.equal(clearEffortDiff.agentPool.entriesChanged, true);
  assert.equal(clearEffortDiff.agentPool.changed, true);
  assert.equal(clearEffortDiff.hasChanges, true);

  const reorder = makeBaseProfile({
    poolVersion: 2,
    entries: [
      { key: "beta/deep_reasoner", desc: "深度思考" },
      { key: "acme/model_fast", desc: "快速推理", effort: "low" },
    ],
  });
  assert.equal(computeProfileDiff(reorder, live).agentPool.entriesChanged, true);
});

test("computeProfileDiff：检测全局字段变更与显式清空、毫秒超时变化，旧档案缺省不误报清空", () => {
  const live = normalizeLiveConfigSnapshot(null, makeV2PoolRaw({ timeoutMs: 90000 }), null);

  const emptyGlobalsDiff = computeProfileDiff(makeBaseProfile({
    poolVersion: 2,
    entries: [
      { key: "acme/model_fast", desc: "快速推理", effort: "low" },
      { key: "beta/deep_reasoner", desc: "深度思考" },
    ],
    providers: [],
    followMain: false,
    rule: "",
    timeoutMs: 90500,
  }), live);
  assert.equal(emptyGlobalsDiff.agentPool.changed, true);
  assert.equal(emptyGlobalsDiff.agentPool.timeoutChanged, true);
  assert.equal(emptyGlobalsDiff.agentPool.currentTimeoutMs, 90000);
  assert.equal(emptyGlobalsDiff.agentPool.targetTimeoutMs, 90500);

  const providerOrderDiff = computeProfileDiff(makeBaseProfile({
    poolVersion: 2,
    entries: [
      { key: "acme/model_fast", desc: "快速推理", effort: "low" },
      { key: "beta/deep_reasoner", desc: "深度思考" },
    ],
    providers: ["beta", "acme"],
  }), live);
  assert.equal(providerOrderDiff.agentPool.changed, true);

  const legacyOmittedDiff = computeProfileDiff(makeBaseProfile({
    entries: [
      { key: "acme/model_fast", desc: "快速推理", effort: "low" },
      { key: "beta/deep_reasoner", desc: "深度思考" },
    ],
  }), live);
  assert.equal(legacyOmittedDiff.agentPool.changed, false);
  assert.equal(legacyOmittedDiff.hasChanges, false);
});

test("validateRollbackTarget：v2 回退目标无需 defaultModel，缺失 revision 仍拒绝", () => {
  const validV2 = validateRollbackTarget({
    applyAgentPool: true,
    agentPool: {
      poolVersion: 2,
      entries: [{ key: "acme/model_fast", desc: "快速推理", effort: "low" }],
      providers: ["acme"],
      followMain: true,
      rule: "prefer fast",
      expectedRevision: "rev-2",
    },
  });
  assert.equal(validV2.ok, true);
  assert.deepEqual(validV2.missing, []);

  const missingRev = validateRollbackTarget({
    applyAgentPool: true,
    agentPool: {
      poolVersion: 2,
      entries: [],
      providers: [],
      followMain: false,
      rule: "",
      expectedRevision: "",
    },
  });
  assert.equal(missingRev.ok, false);
});

test("runApplySteps：v2 capture 保留单项档位与全局字段，发送 v2 payload 并核对读回", async () => {
  const before = makeV2PoolRaw({ revision: "rev-1" });
  const after = makeV2PoolRaw({
    revision: "rev-2",
    entries: [
      { key: "acme/model_fast", desc: "快速推理", effort: "high" },
      { key: "beta/deep_reasoner", desc: "深度思考", effort: "" },
    ],
    providers: ["beta"],
    followMain: false,
    rule: "",
    timeoutMs: 120250,
    maxStepsPerTurn: 16,
  });
  const profile = makeBaseProfile({
    poolVersion: 2,
    entries: [
      { key: "acme/model_fast", desc: "快速推理", effort: "high" },
      { key: "beta/deep_reasoner", desc: "深度思考", effort: "" },
    ],
    providers: ["beta"],
    followMain: false,
    rule: "",
    timeoutMs: 120250,
    maxSteps: 16,
  });

  const harness = makeApplyHarness({
    before,
    saved: { ...after, readbackMatched: true },
    after,
    profile,
  });
  await harness.execute();

  assert.equal(harness.run.steps[0].status, "ok");
  const setCall = harness.calls.find(c => c.method === "agents.pool.set");
  assert.ok(setCall);
  assert.equal(setCall.payload.poolVersion, 2);
  assert.equal(setCall.payload.revision, "rev-1");
  assert.deepEqual(setCall.payload.providers, ["beta"]);
  assert.equal(setCall.payload.followMain, false);
  assert.equal(setCall.payload.rule, "");
  assert.equal(setCall.payload.timeoutMs, 120250);
  assertNoLegacyPoolKeys(setCall.payload);

  assert.equal(harness.capture.applyAgentPool, true);
  assert.equal(harness.capture.agentPool.entries[0].effort, "low");
  assert.deepEqual(harness.capture.agentPool.providers, ["acme", "beta"]);
  assert.equal(harness.capture.agentPool.followMain, true);
  assert.equal(harness.capture.agentPool.rule, "prefer fast for short tasks");
  assert.equal(harness.capture.agentPool.timeoutMs, 90500);
});

test("runApplySteps：省略 effort 继承当前档位，读回省略已清空 effort 视为通过", async () => {
  const before = makeV2PoolRaw({
    revision: "rev-1",
    entries: [
      { key: "acme/model_fast", desc: "快速推理", effort: "low" },
      { key: "beta/deep_reasoner", desc: "深度思考", effort: "high" },
    ],
  });
  const after = makeV2PoolRaw({
    revision: "rev-2",
    entries: [
      { key: "acme/model_fast", desc: "快速推理", effort: "low" },
      { key: "beta/deep_reasoner", desc: "深度思考" },
    ],
  });
  const profile = makeBaseProfile({
    poolVersion: 2,
    entries: [
      { key: "acme/model_fast", desc: "快速推理" },
      { key: "beta/deep_reasoner", desc: "深度思考", effort: "" },
    ],
  });

  const harness = makeApplyHarness({
    before,
    saved: { ...after, readbackMatched: true },
    after,
    profile,
  });
  await harness.execute();

  assert.equal(harness.run.steps[0].status, "ok");
  const setCall = harness.calls.find(c => c.method === "agents.pool.set");
  assert.equal(Object.hasOwn(setCall.payload.entries[0], "effort"), false);
  assert.equal(setCall.payload.entries[1].effort, "");
});

test("runApplySteps：档位、显式空全局字段或毫秒超时读回不一致时判定失败", async () => {
  const cases = [
    {
      name: "档位未更新",
      profile: makeBaseProfile({
        poolVersion: 2,
        entries: [
          { key: "acme/model_fast", desc: "快速推理", effort: "high" },
          { key: "beta/deep_reasoner", desc: "深度思考" },
        ],
      }),
      after: makeV2PoolRaw({ revision: "rev-2" }),
    },
    {
      name: "档位未清除",
      profile: makeBaseProfile({
        poolVersion: 2,
        entries: [
          { key: "acme/model_fast", desc: "快速推理", effort: "" },
          { key: "beta/deep_reasoner", desc: "深度思考" },
        ],
      }),
      after: makeV2PoolRaw({ revision: "rev-2" }),
    },
    {
      name: "显式空 providers 未生效",
      profile: makeBaseProfile({
        poolVersion: 2,
        entries: [
          { key: "acme/model_fast", desc: "快速推理", effort: "low" },
          { key: "beta/deep_reasoner", desc: "深度思考" },
        ],
        providers: [],
      }),
      after: makeV2PoolRaw({ revision: "rev-2", providers: ["acme"] }),
    },
    {
      name: "显式 false followMain 未生效",
      profile: makeBaseProfile({
        poolVersion: 2,
        entries: [
          { key: "acme/model_fast", desc: "快速推理", effort: "low" },
          { key: "beta/deep_reasoner", desc: "深度思考" },
        ],
        followMain: false,
      }),
      after: makeV2PoolRaw({ revision: "rev-2", followMain: true }),
    },
    {
      name: "显式空 rule 未生效",
      profile: makeBaseProfile({
        poolVersion: 2,
        entries: [
          { key: "acme/model_fast", desc: "快速推理", effort: "low" },
          { key: "beta/deep_reasoner", desc: "深度思考" },
        ],
        rule: "",
      }),
      after: makeV2PoolRaw({ revision: "rev-2", rule: "still here" }),
    },
    {
      name: "毫秒超时读回不一致",
      profile: makeBaseProfile({
        poolVersion: 2,
        entries: [
          { key: "acme/model_fast", desc: "快速推理", effort: "low" },
          { key: "beta/deep_reasoner", desc: "深度思考" },
        ],
        timeoutMs: 90500,
      }),
      after: makeV2PoolRaw({ revision: "rev-2", timeoutMs: 90000 }),
    },
  ];

  for (const item of cases) {
    const harness = makeApplyHarness({
      before: makeV2PoolRaw({ revision: "rev-1" }),
      saved: { ...item.after, readbackMatched: true },
      after: item.after,
      profile: item.profile,
    });
    await harness.execute();
    assert.equal(harness.run.steps[0].status, "failed", `${item.name} 应判定读回失败`);
  }
});

test("runApplySteps：旧档案 entries:[] 不清整池且保留全局字段，显式 clearPool:true 才清整池", async () => {
  const before = makeV2PoolRaw({ revision: "rev-1" });

  const explicitOnlyAfter = makeV2PoolRaw({
    revision: "rev-2",
    entries: [],
  });
  const explicitOnly = makeApplyHarness({
    before,
    saved: { ...explicitOnlyAfter, readbackMatched: true },
    after: explicitOnlyAfter,
    profile: makeBaseProfile({ entries: [] }),
  });
  await explicitOnly.execute();
  assert.equal(explicitOnly.run.steps[0].status, "ok");
  const explicitSet = explicitOnly.calls.find(c => c.method === "agents.pool.set");
  assert.equal(explicitSet.payload.poolVersion, 2);
  assert.notEqual(explicitSet.payload.clearPool, true);
  assert.deepEqual(explicitSet.payload.entries, []);
  assert.equal(Object.hasOwn(explicitSet.payload, "providers"), false);
  assert.equal(Object.hasOwn(explicitSet.payload, "followMain"), false);
  assert.equal(Object.hasOwn(explicitSet.payload, "rule"), false);
  assertNoLegacyPoolKeys(explicitSet.payload);

  const wholePoolAfter = makeV2PoolRaw({
    revision: "rev-3",
    entries: [],
    providers: [],
    followMain: false,
    rule: "",
  });
  const wholePool = makeApplyHarness({
    before,
    saved: { ...wholePoolAfter, readbackMatched: true },
    after: wholePoolAfter,
    profile: makeBaseProfile({ poolVersion: 2, clearPool: true, entries: [] }),
  });
  await wholePool.execute();
  assert.equal(wholePool.run.steps[0].status, "ok");
  const clearSet = wholePool.calls.find(c => c.method === "agents.pool.set");
  assert.equal(clearSet.payload.poolVersion, 2);
  assert.equal(clearSet.payload.clearPool, true);
  assert.deepEqual(clearSet.payload.entries ?? [], []);
  assertNoLegacyPoolKeys(clearSet.payload);
  assert.deepEqual(wholePool.capture.agentPool.providers, ["acme", "beta"]);
  assert.equal(wholePool.capture.agentPool.followMain, true);
  assert.equal(wholePool.capture.agentPool.rule, "prefer fast for short tasks");
});

test("runApplySteps：revision 冲突时中止写入", async () => {
  const harness = makeApplyHarness({
    before: makeV2PoolRaw({ revision: "rev-stale" }),
    saved: makeV2PoolRaw({ revision: "rev-2" }),
    after: makeV2PoolRaw({ revision: "rev-2" }),
    profile: makeBaseProfile({ poolVersion: 2, entries: [] }),
    preview: { poolRevision: "rev-1" },
  });
  await harness.execute();

  assert.equal(harness.run.steps[0].status, "conflict");
  assert.equal(harness.calls.some(c => c.method === "agents.pool.set"), false);
});

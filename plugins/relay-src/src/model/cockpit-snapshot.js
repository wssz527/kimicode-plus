import { truncateText } from "./text.js";

export const COMMAND_STATUS_SNAPSHOT = "kimicode-plus.relay.statusSnapshot";
export const COMMAND_COCKPIT_RECEIVE_RELAY = "kimicode-plus.cockpit.receiveRelaySnapshot";

function parseTimeMs(value, fallback) {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return Math.round(value);
  if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed) && parsed > 0) return Math.round(parsed);
  }
  return fallback;
}

export function buildRelayStatusSnapshot(run, nowMs = Date.now()) {
  const updatedAt = Number.isFinite(nowMs) && nowMs > 0 ? Math.round(nowMs) : Date.now();
  const base = {
    source: "kimicode-plus.relay",
    version: 1,
    updatedAt,
    run: null,
  };
  if (!run || typeof run !== "object") return base;
  const stages = Array.isArray(run.stages) ? run.stages : [];
  if (stages.length === 0) return base;

  const rawStatus = String(run.status || "").trim();
  const idx = Math.max(0, Math.min(stages.length - 1, Number.isInteger(run.currentStageIndex) ? run.currentStageIndex : 0));
  const stage = stages[idx] || {};
  const stageStatus = String(stage.status || "").trim();

  let status = "";
  if (rawStatus === "waiting_gate" || stageStatus === "waiting_gate" || stageStatus === "delivery_unverified") {
    status = "waiting_gate";
  } else if (rawStatus === "failed" || stageStatus === "failed") {
    status = "failed";
  } else if (rawStatus === "running") {
    status = stageStatus === "awaiting_interaction" ? "awaiting_interaction" : "running";
  } else {
    return base;
  }

  const stageName = truncateText(String(stage.name || `阶段 ${idx + 1}`).trim(), 60);
  const goal = truncateText(String(run.goal || "").trim(), 120);
  const templateName = truncateText(String(run.templateName || "").trim(), 60);
  const model = truncateText(String(stage.actualModel || stage.modelLabel || stage.model || "").trim(), 80);
  const sessionId = typeof stage.sessionId === "string" ? stage.sessionId.trim() : "";
  const startedAtMs = parseTimeMs(stage.startedAt || run.startedAt, updatedAt);

  let summary = "";
  if (status === "waiting_gate") {
    summary = truncateText(
      String(run.gateMessage || (stageStatus === "delivery_unverified"
        ? `第 ${idx + 1}/${stages.length} 棒「${stageName}」投递待核对，请确认交棒状态。`
        : `第 ${idx + 1}/${stages.length} 棒「${stageName}」暂停把关，等你审核交接包并放行。`)).trim(),
      240,
    );
  } else if (status === "failed") {
    summary = truncateText(
      String(stage.errorMessage || `第 ${idx + 1}/${stages.length} 棒「${stageName}」执行失败，请前往任务接力处理或重试。`).trim(),
      240,
    );
  } else if (status === "awaiting_interaction") {
    summary = truncateText(`第 ${idx + 1}/${stages.length} 棒「${stageName}」正在等待审批或回复`, 200);
  } else if (stageStatus === "awaiting_recovery") {
    summary = truncateText(`第 ${idx + 1}/${stages.length} 棒「${stageName}」遇到 429 限流，等待额度恢复或切号续跑`, 200);
  } else {
    summary = truncateText(`正在执行第 ${idx + 1}/${stages.length} 棒「${stageName}」`, 200);
  }

  return {
    ...base,
    run: {
      id: String(run.id || "").trim(),
      goal,
      templateName,
      status,
      stageIndex: idx,
      stageCount: stages.length,
      stageName,
      sessionId,
      model,
      startedAtMs,
      summary,
    },
  };
}

export function relaySnapshotSignature(snapshot) {
  if (!snapshot?.run) return "null";
  const r = snapshot.run;
  return JSON.stringify([r.id, r.status, r.stageIndex, r.stageCount, r.stageName, r.sessionId, r.model, r.summary, r.goal]);
}

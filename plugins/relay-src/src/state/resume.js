import { hasDispatchTrace } from "../services/delivery.js";
import { prepareStagePrompt } from "../model/handoff-package.js";
import { deepClone } from "../model/text.js";

const ACTIVE_STAGE = new Set(["dispatching", "running", "awaiting_interaction", "awaiting_recovery", "delivery_unverified"]);
const TERMINAL_RUN = new Set(["completed", "failed", "stopped", "skipped"]);

export function interruptUnfinishedRun(run) {
  if (!run || TERMINAL_RUN.has(run.status) || run.status === "interrupted") return null;
  const next = deepClone(run);
  next.status = "interrupted";
  for (const stage of next.stages) {
    if (!ACTIVE_STAGE.has(stage.status)) continue;
    stage.deliveryUncertain ||= stage.status === "dispatching" || stage.status === "delivery_unverified";
    stage.status = "interrupted";
  }
  return next;
}

export function findResumePoint(run) {
  if (run.gateReason === "delivery_unverified") {
    const index = run.stages.findIndex(stage => stage.deliveryUncertain || stage.status === "delivery_unverified");
    if (index >= 0) return { index, kind: "delivery" };
  }
  const waiting = run.stages.findIndex(stage => stage.status === "waiting_gate");
  if (waiting >= 0) return { index: waiting, kind: "gate" };
  const index = run.stages.findIndex(stage => stage.status !== "completed" && stage.status !== "skipped" && stage.status !== "failed");
  if (index < 0) return { index: -1, kind: "finished" };
  const stage = run.stages[index];
  return { index, kind: hasDispatchTrace(stage) || ACTIVE_STAGE.has(stage.status) || (stage.status === "interrupted" && stage.sessionId) ? "delivery" : "pending" };
}

export function createResumeFlow({ state, notify, loadRunDetail, persistRun, inspectDelivery, appendRunLog }) {
  async function recoverHistory() {
    state.viewingRunId = state.historyIndex[0]?.id || "";
    for (const item of [...state.historyIndex]) {
      if (state.disposed) return;
      if (TERMINAL_RUN.has(item.status) && item.id !== state.viewingRunId) continue;
      const detail = await loadRunDetail(item.id);
      if (state.disposed || !detail) continue;
      const interrupted = interruptUnfinishedRun(detail);
      const record = interrupted || detail;
      if (interrupted) appendRunLog(record, "warn", "客户端上次退出时任务还没结束。续跑前会核对原投递或重新打开把关。", record.currentStageIndex);
      if (interrupted || detail.status !== item.status) await persistRun(record, { preserveOrder: true });
    }
  }

  async function waitForDeliveryDecision(run, index, controller, firstMessage) {
    const stage = run.stages[index];
    const prior = prepareStagePrompt(run, index, stage.entryDecision).text;
    let message = firstMessage;
    while (!controller.aborted && !state.disposed) {
      const decisionPromise = controller.waitForGateDecision();
      run.status = "waiting_gate";
      run.currentStageIndex = index;
      run.gateReason = "delivery_unverified";
      run.gateMessage = message;
      stage.status = "delivery_unverified";
      stage.deliveryUncertain = true;
      notify("all");
      void persistRun(run);
      const decision = await decisionPromise;
      if (controller.aborted || state.disposed || decision?.action === "stop") return { action: "stop" };
      const candidateId = String(decision.sessionId || stage.sessionId || "").trim();
      if (decision.action === "confirm_delivery" && !candidateId) {
        message = "请先选择或填写已收到消息的目标会话 ID。";
        continue;
      }
      const inspection = await inspectDelivery(run, index, prior, candidateId);
      if (controller.aborted || state.disposed) return { action: "stop" };
      if (inspection.attached) {
        appendRunLog(run, "info", "已关联目标会话中的原投递，继续追踪该回合。", index);
        return { action: "attach", ...inspection };
      }
      if (decision.action === "resend") {
        appendRunLog(run, "warn", "已人工确认未送达，授权重新投递本步。", index);
        return { action: "resend", sessionId: candidateId };
      }
      appendRunLog(run, "info", "已人工确认送达，接下来仅跟踪该对话中的原投递。", index);
      return { action: "attach", ...inspection };
    }
    return { action: "stop" };
  }

  return { recoverHistory, waitForDeliveryDecision };
}

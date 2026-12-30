import { deliveryIdentity, extractBaseline, extractStageOutcome, matchQueuedDelivery, newBaselineSnapshot } from "../model/attribution.js";
import { validateStageEffort } from "../model/model-match.js";
import { errorText, truncateText, uid } from "../model/text.js";
import { viewIsUsable } from "./sessions.js";

export function baselineFromStage(stage, prompt = "") {
  // Stored signatures represent the full original payload even if its history copy was truncated.
  const fallback = stage.sentPromptTruncated ? "" : (stage.sentPrompt || prompt);
  return {
    ...newBaselineSnapshot(fallback, stage.promptSignature, {
      dispatchedAtMs: stage.dispatchedAtMs || 0,
      prefixSignature: stage.promptPrefixSignature,
      dispatchToken: stage.dispatchToken,
      trackedTurnId: stage.trackedTurnId,
      receiptPromptId: stage.receiptPromptId,
      receiptMessageId: stage.receiptMessageId,
      freshSession: stage.freshSession,
    }),
    turnIds: new Set(stage.baselineTurnIds || []),
    baselineMessageCount: stage.baselineMessageCount || 0,
    baselineLastMessageId: stage.baselineLastMessageId || "",
    legacyReceiptId: stage.receiptId || "",
    ...(stage.sentPromptTruncated ? { promptText: "" } : {}),
  };
}

export function hasDispatchTrace(stage) {
  return Boolean(stage.dispatchToken || stage.dispatchAccepted || stage.promptSignature || stage.receiptId || stage.trackedTurnId
    || stage.receiptPromptId || stage.receiptMessageId || stage.dispatchedAtMs || stage.deliveryUncertain || stage.status === "dispatching");
}

export class DeliveryUncertainError extends Error {}

function assertActive(controller) {
  if (controller.aborted) throw new Error("阶段已停止追踪");
}

export function createDelivery({ ctx, state, refreshEnvironment, persistRun, fetchSessionView, fetchSessionPrompts, appendRunLog }) {
  async function dispatchStage(run, stageIndex, prompt, prevSessionId, controller, retrySessionId = "") {
    const stage = run.stages[stageIndex];
    if (stage.effort && !validateStageEffort(stage, state.models, stageIndex).valid) {
      await refreshEnvironment?.();
      assertActive(controller);
    }
    const { effort, valid, message, model: resolvedModel } = validateStageEffort(stage, state.models, stageIndex);
    if (!valid) throw new Error(message);
    const title = truncateText(`[接力 ${stageIndex + 1}/${run.stages.length}] ${stage.name}`, 100);
    const choice = { title, ...(run.cwd ? { cwd: run.cwd } : {}) };
    const model = effort ? { model: resolvedModel, thinking: effort } : stage.model ? { model: stage.model } : {};
    let sessionId = retrySessionId || (stage.target === "current_session" ? prevSessionId || run.baseSessionId : "");
    const atomicHandoff = stage.target === "new_session" && !retrySessionId && typeof ctx.handoff?.commit === "function";
    let fresh = Boolean(atomicHandoff);
    let observed = null;
    assertActive(controller);
    if (!sessionId && !atomicHandoff) {
      const createInput = effort ? { ...choice, ...model } : choice;
      const created = await ctx.core.request("sessions.create", createInput);
      sessionId = String(created?.id || created?.sessionId || created?.session_id || "").trim();
      if (!sessionId) throw new Error("宿主创建了对话但没有返回可用的会话 ID，本步未发送。" );
      fresh = true;
    }
    if (sessionId) {
      const view = await fetchSessionView(sessionId);
      if (viewIsUsable(view) && !view.turnsError) observed = extractBaseline(view);
      else if (!fresh) throw new Error(`无法读取对话 ${sessionId}，本步未发送。`);
    }
    assertActive(controller);

    const token = `${run.id}:${stageIndex + 1}:${uid("send")}`;
    const baseline = {
      ...newBaselineSnapshot(prompt.text, "", { dispatchToken: token, freshSession: fresh }),
      ...(observed || {}),
    };
    stage.status = "dispatching";
    stage.sessionId = sessionId;
    stage.sessionCreated = fresh || Boolean(retrySessionId && stage.sessionCreated);
    stage.freshSession = fresh;
    stage.dispatchToken = token;
    stage.dispatchedAtMs = baseline.dispatchedAtMs;
    stage.baselineTurnIds = [...baseline.turnIds];
    stage.baselineMessageCount = baseline.messageCount;
    stage.baselineLastMessageId = baseline.lastMessageId || "";
    stage.promptSignature = baseline.promptSignature;
    stage.promptPrefixSignature = baseline.promptPrefixSignature;
    stage.deliveryUncertain = true;
    stage.sentPrompt = prompt.text;
    stage.incomingHandoffText = prompt.handoffText;
    stage.sourceStageIndex = prompt.sourceStageIndex;
    stage.dispatchMode = fresh || stage.sessionCreated ? stage.handoffMode || "normal" : "inherit";
    appendRunLog(run, "info", `已记录投递前基线，准备${fresh ? "发往新对话" : "发往现有对话"}${sessionId ? ` ${sessionId}` : ""}。`, stageIndex);
    if (!await persistRun(run)) {
      Object.assign(stage, { dispatchToken: "", dispatchedAtMs: 0, promptSignature: "", promptPrefixSignature: "", sentPrompt: "", deliveryUncertain: false });
      throw new Error("投递前记录未能保存，本步未发送。" );
    }
    assertActive(controller);

    let result;
    try {
      const input = { text: prompt.text, mode: stage.dispatchMode, ...model, dispatchToken: token };
      result = atomicHandoff ? await ctx.handoff.commit({ ...choice, ...input }) : await ctx.core.request("sessions.send", { id: sessionId, ...input });
      sessionId ||= String(result?.sessionId || result?.session_id || result?.id || "").trim();
      if (!sessionId) throw new Error("宿主未返回目标会话 ID" );
    } catch (error) {
      if (effort && error?.code === "SESSION_EFFORT_NOT_SENT") {
        Object.assign(stage, { status: "failed", dispatchToken: "", dispatchedAtMs: 0, promptSignature: "", promptPrefixSignature: "", sentPrompt: "", deliveryUncertain: false });
        void refreshEnvironment?.();
        throw error;
      }
      throw new DeliveryUncertainError(`宿主未确认收到这次投递：${errorText(error)}。请先核对目标对话。`);
    }
    if (state.disposed) return { sessionId, baseline };
    const identity = deliveryIdentity(result);
    const actual = result?.modelId || result?.model_id || (typeof result?.model === "string" ? result.model : "");
    stage.sessionId = sessionId;
    stage.trackedTurnId = identity.turnId;
    stage.receiptPromptId = identity.promptId;
    stage.receiptMessageId = identity.messageId;
    stage.dispatchToken = identity.token || stage.dispatchToken;
    stage.receiptId = identity.turnId || identity.promptId || identity.messageId || (result?.id !== sessionId ? String(result?.id || "") : "");
    stage.dispatchAccepted = true;
    stage.deliveryUncertain = false;
    stage.actualModel = actual || "";
    stage.status = "running";
    if (result?.created === false) stage.sessionCreated = false;
    await persistRun(run);
    return { sessionId, baseline: baselineFromStage(stage, prompt.text) };
  }

  async function inspectDelivery(run, index, preview, suppliedSessionId = "") {
    const stage = run.stages[index];
    const sessionId = String(suppliedSessionId || stage.sessionId || "").trim();
    if (!sessionId) return { sessionId: "", message: "重启时尚未记录目标对话。可从最近对话选择目标，或先在聊天中核对是否已创建。" };
    const baseline = baselineFromStage(stage, preview);
    if (!stage.trackedTurnId && !stage.receiptPromptId && !stage.receiptMessageId && baseline.legacyReceiptId) {
      // Older records stored a generic receipt ID. Try it as a turn without treating it as a conflict for signature matching.
      const original = baseline.legacyReceiptId;
      const prompts = await fetchSessionPrompts(sessionId);
      const view = await fetchSessionView(sessionId);
      if (view?.turns?.some(turn => deliveryIdentity(turn).turnId === original)) baseline.trackedTurnId = original;
      return matchExisting(sessionId, baseline, prompts, view);
    }
    // Read the queue first so a queued prompt moving into history remains observable in at least one snapshot.
    const prompts = await fetchSessionPrompts(sessionId);
    const view = await fetchSessionView(sessionId);
    return matchExisting(sessionId, baseline, prompts, view);
  }

  function matchExisting(sessionId, baseline, prompts, view) {
    const outcome = extractStageOutcome(view, baseline);
    if (outcome.verifiedNewTurn) return { sessionId, baseline: { ...baseline, trackedTurnId: outcome.latestTurnId }, attached: true };
    const queued = outcome.deliveryUncertain ? null : matchQueuedDelivery(prompts, baseline);
    if (queued) {
      return { sessionId, attached: true, baseline: {
        ...baseline,
        trackedTurnId: baseline.trackedTurnId || queued.turnId,
        receiptPromptId: baseline.receiptPromptId || queued.promptId,
        receiptMessageId: baseline.receiptMessageId || queued.messageId,
      } };
    }
    return { sessionId, baseline, message: outcome.errorMessage || "目标对话中还没有能关联到这次投递的回合。请核对是否收到提示词。" };
  }

  return { dispatchStage, inspectDelivery };
}

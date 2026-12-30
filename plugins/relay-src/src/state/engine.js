import { buildHandoffPackage, prepareStagePrompt, resolvePrevCompletedRefs } from "../model/handoff-package.js";
import { normalizeStageEffort, validateStageEffort } from "../model/model-match.js";
import { validateTemplate } from "../model/templates.js";
import { deepClone, errorText, formatDuration, truncateText, uid } from "../model/text.js";
import { DeliveryUncertainError } from "../services/delivery.js";
import { evaluateGateDecision } from "./gates.js";
import { findResumePoint } from "./resume.js";

export function appendRunLog(run, level, text, stageIndex = -1) {
  run.logs ||= [];
  run.logs.push({ at: new Date().toISOString(), level, stageIndex, text });
  if (run.logs.length > 120) run.logs.shift();
}

function resetStage(stage) {
  const { id, name, model, modelLabel, target, handoffMode, gate, prompt, recommendModel, attemptHistory = [] } = stage;
  const effort = normalizeStageEffort(stage.effort);
  const attempts = stage.hasError || stage.status === "failed" || stage.status === "delivery_unverified" || stage.status === "dispatching" || stage.deliveryUncertain
    ? [...attemptHistory.slice(-2), {
      sessionId: stage.sessionId || "", turnId: stage.trackedTurnId || "", endedAt: stage.endedAt || "",
      model: stage.actualModel || stage.model || "", output: truncateText(stage.runtimeOutput || stage.outputSummary, 330),
      error: truncateText(stage.errorMessage || (stage.deliveryUncertain ? "投递未核实" : "阶段执行失败"), 200),
    }] : attemptHistory;
  for (const key of Object.keys(stage)) delete stage[key];
  Object.assign(stage, { id, name, model, modelLabel, ...(effort ? { effort } : {}), target, handoffMode, gate, prompt, recommendModel, attemptHistory: attempts, status: "pending" });
}

export function completeStageResult(run, index, outcome) {
  const stage = run.stages[index];
  stage.endedAt = new Date().toISOString();
  stage.durationMs = Math.max(0, Date.now() - (Date.parse(stage.startedAt) || Date.now()));
  stage.hasError = Boolean(outcome.hasError);
  stage.errorMessage = outcome.errorMessage || "";
  stage.deliveryUncertain = Boolean(outcome.deliveryUncertain);
  stage.runtimeOutput = outcome.outputText || "";
  stage.outputSummary = outcome.summary || "";
  stage.trackedTurnId = outcome.latestTurnId || stage.trackedTurnId || "";
  stage.actualModel = outcome.actualModel || stage.actualModel || "";
  stage.attribution = outcome.attribution || "";
  stage.status = stage.deliveryUncertain ? "delivery_unverified" : stage.hasError ? "failed" : "completed";
  stage.handoffPackage = buildHandoffPackage({
    goal: run.goal, outputText: stage.runtimeOutput, sessionId: stage.sessionId, turnId: stage.trackedTurnId,
    attribution: stage.attribution, truncated: outcome.truncated, tools: outcome.tools,
  });
  const message = stage.hasError ? `「${stage.name}」执行有误。${stage.errorMessage}` : `「${stage.name}」已完成，耗时 ${formatDuration(stage.durationMs)}。`;
  appendRunLog(run, stage.hasError ? "error" : "ok", message, index);
}

export function createRunEngine({ state, notify, createRunController, persistRun, dispatchStage, inspectDelivery, waitForStageCompletion, waitForDeliveryDecision, flushDraft, resolveSessionCwd, prepareTemplateForRun }) {
  function mountRun(run) {
    const controller = createRunController();
    state.currentRun = run;
    state.activeHistoryId = run.id;
    state.activeController = controller;
    state.viewingRunId = run.id;
    state.activeTab = "runner";
    state.gateNoteDraft = "";
    state.gateHandoffDraft = null;
    state.gateSessionDraft = "";
    state.error = "";
    state.notice = "";
    notify("all");
    return controller;
  }

  async function normalGate(run, index, controller, restoring) {
    const stage = run.stages[index];
    const gate = restoring ? {
      action: "pause", reason: run.gateReason || "manual_confirm",
      message: run.gateMessage || "上次停在把关环节，可以继续审核交接包。",
    } : evaluateGateDecision(stage.gate, run.stages[index - 1], controller.pauseRequested);
    controller.setPause(false);
    if (gate.action === "proceed") return { action: "proceed" };
    const decision = controller.waitForGateDecision();
    run.currentStageIndex = index;
    run.status = "waiting_gate";
    run.gateReason = gate.reason;
    run.gateMessage = gate.message;
    stage.status = "waiting_gate";
    state.gateNoteDraft = "";
    state.gateHandoffDraft = null;
    appendRunLog(run, "gate", gate.message, index);
    notify("all");
    void persistRun(run);
    return decision;
  }

  async function executeRun(run, controller, { index = 0, kind = "pending", onFirstDelivery } = {}) {
    let bypassGate = -1;
    let restoreKind = kind;
    let recoveredDelivery = null;
    const cancelled = () => state.disposed || controller.aborted;
    try {
      while (index >= 0 && index < run.stages.length && !cancelled()) {
        const stage = run.stages[index];
        if (stage.status === "completed" || stage.status === "skipped") { index += 1; continue; }
        let attach = null;
        let retrySessionId = "";
        let entryDecision = stage.entryDecision || {};
        if (restoreKind === "delivery" || recoveredDelivery) {
          let recovery = recoveredDelivery;
          recoveredDelivery = null;
          if (!recovery) {
            const preview = prepareStagePrompt(run, index, entryDecision).text;
            const inspection = await inspectDelivery(run, index, preview);
            if (cancelled()) break;
            recovery = inspection.attached ? { action: "attach", ...inspection }
              : await waitForDeliveryDecision(run, index, controller, inspection.message);
          }
          if (cancelled() || recovery.action === "stop") break;
          if (recovery.action === "attach") attach = recovery;
          else retrySessionId = recovery.sessionId;
          bypassGate = index;
        } else if ((index > 0 && index !== bypassGate) || restoreKind === "gate") {
          const decision = await normalGate(run, index, controller, restoreKind === "gate");
          if (cancelled() || decision.action === "stop") break;
          if (decision.action === "retry") {
            stage.status = "pending";
            index = Math.max(0, index - 1);
            resetStage(run.stages[index]);
            bypassGate = index;
            restoreKind = "pending";
            continue;
          }
          if (decision.action === "skip") {
            stage.status = "skipped";
            appendRunLog(run, "warn", `已跳过「${stage.name}」。`, index);
            await persistRun(run);
            index += 1;
            restoreKind = "pending";
            continue;
          }
          if (decision.action === "approve") entryDecision = { note: decision.note || "", handoffText: decision.handoffText ?? null };
        }

        const refs = resolvePrevCompletedRefs(run, index);
        const prompt = retrySessionId && stage.sentPrompt && !stage.sentPromptTruncated
          ? { text: stage.sentPrompt, handoffText: stage.incomingHandoffText || "", sourceStageIndex: stage.sourceStageIndex ?? refs.stageIndex }
          : prepareStagePrompt(run, index, entryDecision, refs);
        run.status = "running";
        run.currentStageIndex = index;
        run.gateReason = "";
        run.gateMessage = "";
        restoreKind = "pending";
        bypassGate = -1;
        controller.clearSkipFlag();
        if (!attach) {
          const reusedCreated = retrySessionId && stage.sessionCreated;
          resetStage(stage);
          stage.sessionCreated = Boolean(reusedCreated);
          stage.startedAt = new Date().toISOString();
        }
        stage.entryDecision = entryDecision;
        stage.status = "running";
        stage.startedAt ||= new Date().toISOString();
        stage.renderedPromptPreview = truncateText(prompt.text, 240);
        notify("all");

        let outcome;
        try {
          let dispatched;
          if (attach) {
            stage.sessionId = attach.sessionId;
            stage.trackedTurnId = attach.baseline.trackedTurnId || stage.trackedTurnId;
            stage.receiptPromptId = attach.baseline.receiptPromptId || stage.receiptPromptId;
            stage.receiptMessageId = attach.baseline.receiptMessageId || stage.receiptMessageId;
            stage.deliveryUncertain = false;
            stage.dispatchAccepted = true;
            dispatched = attach;
            await persistRun(run);
          } else {
            dispatched = await dispatchStage(run, index, prompt, refs.prevSessionId, controller, retrySessionId);
            if (index === 0 && !cancelled()) onFirstDelivery?.();
          }
          if (cancelled()) break;
          notify("all");
          outcome = await waitForStageCompletion(run, index, dispatched.sessionId, dispatched.baseline, controller);
        } catch (error) {
          if (cancelled()) break;
          outcome = error instanceof DeliveryUncertainError
            ? { deliveryUncertain: true, errorMessage: errorText(error) }
            : { hasError: true, errorMessage: errorText(error) };
        }
        if (cancelled()) break;
        if (outcome.deliveryUncertain) {
          stage.errorMessage = outcome.errorMessage;
          stage.deliveryUncertain = true;
          if (outcome.latestTurnId) stage.trackedTurnId = outcome.latestTurnId;
          // Give an already-inspected result a chance to settle without repeatedly attaching the same incomplete turn.
          const recovery = await waitForDeliveryDecision(run, index, controller, outcome.errorMessage);
          if (cancelled() || recovery.action === "stop") break;
          recoveredDelivery = recovery;
          continue;
        }
        completeStageResult(run, index, outcome);
        if (controller.skipStageRequested) stage.status = "skipped";
        await persistRun(run);
        notify("all");
        index += 1;
      }
      if (state.disposed) return;
      if (controller.aborted) {
        for (const stage of run.stages) {
          if (["pending", "running", "dispatching", "awaiting_interaction", "awaiting_recovery", "waiting_gate", "delivery_unverified", "interrupted"].includes(stage.status)) stage.status = "stopped";
        }
      }
      run.status = controller.aborted ? "stopped" : run.stages.some(stage => stage.status === "failed") ? "failed" : "completed";
      run.gateReason = "";
      run.gateMessage = "";
      run.endedAt = new Date().toISOString();
      run.durationMs = Math.max(0, Date.now() - (Date.parse(run.startedAt) || Date.now()));
      await persistRun(run);
    } catch (error) {
      if (!state.disposed) {
        run.status = "interrupted";
        appendRunLog(run, "error", errorText(error), run.currentStageIndex);
        state.error = `任务接力已中断：${errorText(error)}`;
        await persistRun(run);
      }
    } finally {
      await controller.cleanupAll();
      if (state.activeController === controller) state.activeController = null;
      notify("all");
    }
  }

  function startNewRelay(template, goal, cwd, baseSessionId, onFirstDelivery) {
    if (state.disposed || state.loading) return false;
    if (state.activeController) {
      state.error = "当前已有接力任务，请先完成或终止当前接力。";
      notify("notice");
      return false;
    }
    const cleanGoal = String(goal || "").trim();
    const problem = validateTemplate(template) || (!cleanGoal && "请先写下任务目标，也可以填个示例再修改。");
    if (problem) {
      state.error = problem;
      state.goalHighlight = !cleanGoal;
      notify("notice");
      return false;
    }
    const selected = prepareTemplateForRun(template);
    for (const [index, stage] of selected.stages.entries()) {
      const check = validateStageEffort(stage, state.models, index);
      if (!check.valid) {
        state.error = check.message;
        notify("notice");
        return false;
      }
    }
    const base = String(baseSessionId || state.activeSessionId || "").trim();
    const run = {
      id: uid("run"), templateId: selected.id, templateName: selected.name, goal: cleanGoal,
      cwd: String(cwd || "").trim() || resolveSessionCwd(base), baseSessionId: base,
      status: "running", currentStageIndex: 0, startedAt: new Date().toISOString(),
      stages: selected.stages.map(stage => ({ ...stage, status: "pending" })), logs: [],
    };
    const controller = mountRun(run);
    void flushDraft().then(() => executeRun(run, controller, { onFirstDelivery }));
    return true;
  }

  function resumeInterruptedRun(run) {
    if (!run || state.disposed || state.activeController) return;
    const next = deepClone(run);
    next.endedAt = "";
    const resume = findResumePoint(next);
    next.currentStageIndex = Math.max(0, resume.index);
    next.status = "running";
    const controller = mountRun(next);
    void flushDraft().then(() => executeRun(next, controller, resume));
  }

  return { startNewRelay, resumeInterruptedRun, stopActiveRun: () => state.activeController?.abort("stop") };
}

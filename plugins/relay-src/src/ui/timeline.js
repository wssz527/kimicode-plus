import { STAGE_STATUS_META } from "../model/templates.js";
import { modelSelectionLabel } from "../model/model-match.js";
import { formatDuration, truncateText } from "../model/text.js";
import { EXTERNAL_ICON, el, makeSvg } from "./dom.js";
import { renderArchivedComparison } from "./handoff-compare.js";

export function createTimelineView({ state, openTargetSession }) {
  function displayedModel(stage) {
    const configured = stage.modelLabel || modelSelectionLabel(state.models, stage.model);
    if (stage.actualModel) return `模型 ${modelSelectionLabel(state.models, stage.actualModel)}`;
    return stage.dispatchAccepted ? `实际模型待核对 · 已设 ${configured}` : `模型 ${configured}`;
  }

  function runnerShape(run) {
    return JSON.stringify([run?.id, run?.status, run?.currentStageIndex, run?.gateReason, run?.stages.map(stage => stage.status), state.activeController?.pauseRequested, state.activeController?.skipStageRequested]);
  }

  function updateStageProgress(root, run, compact = false) {
    const index = run.currentStageIndex;
    const stage = run.stages[index];
    if (!stage) return;
    const set = (name, value) => {
      for (const node of root.querySelectorAll(`[data-rl-${name}]`)) {
        if (node.getAttribute(`data-rl-${name}`) === String(index) && node.textContent !== value) node.textContent = value;
      }
    };
    const turn = stage.trackedTurnId || stage.latestTurnId;
    set("output", truncateText(stage.outputSummary, compact ? 320 : 600));
    set("model", displayedModel(stage));
    set("turn", turn ? `回合 ${turn}` : "");
  }

  function renderStageTimeline(doc, run, { compact = false } = {}) {
    const parts = [];
    const live = state.currentRun?.id === run.id && state.activeController;
    run.stages.forEach((stage, index) => {
      const status = STAGE_STATUS_META[stage.status] || STAGE_STATUS_META.pending;
      const active = live && run.currentStageIndex === index;
      const started = Date.parse(stage.startedAt);
      const running = active && run.status === "running" && started > 0;
      const where = stage.sessionCreated === true || (!stage.sessionId && stage.target === "new_session")
        ? "新开独立对话" : stage.target === "current_session" ? "沿用当前对话" : "独立对话";
      const manual = index > 0 && stage.gate === "manual_confirm";
      const stepAction = stage.sessionId ? el(doc, "button", {
        type: "button", class: "rl-btn mini", title: `打开原对话 ${stage.sessionId}`, "data-rl-focus": `session-${index}`,
        onClick: () => void openTargetSession(stage.sessionId),
      }, [makeSvg(doc, EXTERNAL_ICON, 12), "打开原对话"]) : null;
      if (index > 0) parts.push(el(doc, "li", { class: "rl-timeline-transfer", "aria-hidden": "true", text: "交接包 ↓" }));
      const reason = active && run.status === "waiting_gate" ? run.gateMessage
        : stage.status === "awaiting_interaction" ? "请在原对话中处理审批或回答。"
        : stage.status === "awaiting_recovery" ? "遇到 429 限流，正在等待自动恢复或切号续跑。"
        : stage.errorMessage;
      const details = [
        el(doc, "div", { class: "rl-step-head" }, [
          el(doc, "div", { class: "rl-step-left" }, [
            el(doc, "span", { class: "rl-stage-num", text: String(index + 1) }),
            el(doc, "strong", { text: stage.name }),
            el(doc, "span", { class: `rl-pill ${status.tone}`, text: status.label }),
            running ? el(doc, "span", { class: "rl-pill accent", "data-rl-elapsed-start": String(started), text: formatDuration(Date.now() - started) })
              : Number.isFinite(stage.durationMs) ? el(doc, "span", { class: "rl-pill", text: formatDuration(stage.durationMs) }) : null,
          ]),
          stepAction,
        ]),
        el(doc, "div", { class: "rl-stage-labels" }, [
          el(doc, "span", { class: "rl-pill", text: where }),
          el(doc, "span", { class: "rl-pill", "data-rl-model": String(index), text: displayedModel(stage) }),
          stage.effort ? el(doc, "span", { class: "rl-pill", text: `思考 ${stage.effort}` }) : null,
          el(doc, "span", { class: `rl-pill ${manual ? "warn" : ""}`, text: manual ? "暂停等你确认" : "自动推进" }),
        ]),
        el(doc, "div", { class: "rl-step-meta" }, [
          stage.sessionId ? el(doc, "span", { text: `会话 ${stage.sessionId}` }) : null,
          el(doc, "span", { "data-rl-turn": String(index), text: stage.trackedTurnId || stage.latestTurnId ? `回合 ${stage.trackedTurnId || stage.latestTurnId}` : "" }),
        ]),
        reason ? el(doc, "p", { class: "rl-subtitle", text: reason }) : null,
      ];
      if (!compact && stage.status === "completed" && !(live && run.status === "waiting_gate" && run.currentStageIndex - 1 === index)) details.push(renderArchivedComparison(doc, run, index));
      else if (stage.outputSummary) details.push(el(doc, "pre", { class: "rl-output-summary", "data-rl-output": String(index), text: truncateText(stage.outputSummary, compact ? 320 : 600) }));
      else if (running) details.push(el(doc, "pre", { class: "rl-output-summary", "data-rl-output": String(index), text: "" }));
      if (!compact && stage.attemptHistory?.length) {
        details.push(el(doc, "details", { "data-rl-details": `attempt-${index}` }, [
          el(doc, "summary", { text: `查看此前尝试（${stage.attemptHistory.length}）` }),
          ...stage.attemptHistory.map(attempt => el(doc, "div", { class: "rl-step-meta" }, [
            el(doc, "span", { text: `${attempt.error}${attempt.turnId ? ` · 回合 ${attempt.turnId}` : ""}` }),
            attempt.sessionId ? el(doc, "button", { type: "button", class: "rl-btn mini", text: `打开原对话 ${attempt.sessionId}`, onClick: () => void openTargetSession(attempt.sessionId) }) : null,
            attempt.output ? el(doc, "p", { text: attempt.output }) : null,
          ])),
        ]));
      }
      parts.push(el(doc, "li", { class: `rl-step-card${active ? " active" : ""}${stage.status === "failed" ? " failed" : ""}`, "aria-current": active ? "step" : undefined }, details));
    });
    return el(doc, "ol", { class: "rl-timeline", "aria-label": "多会话接力时间线" }, parts);
  }

  return { renderStageTimeline, runnerShape, updateStageProgress };
}

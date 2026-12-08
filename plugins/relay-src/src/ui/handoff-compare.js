import { buildHandoffPackage, formatHandoffPackage, prepareStagePrompt, resolvePrevCompletedRefs } from "../model/handoff-package.js";
import { el } from "./dom.js";

const confidenceLabels = {
  turn_id_direct: "助手消息直接对应回合 ID",
  bounded_after_user: "在本回合用户消息之后、下一回合之前提取",
  fallback_last_assistant: "只有末条助手消息可读，归属待核对",
};
const labels = ["上步原始产出", "提炼交接包", "下步实际收到的提示词"];

function column(doc, title, content, note = "") {
  return el(doc, "section", { class: "rl-compare-column", "aria-label": title }, [
    el(doc, "h5", { class: "rl-compare-label", text: title }),
    note ? el(doc, "p", { class: "rl-subtitle", text: note }) : null,
    content,
  ]);
}

const textBlock = (doc, text) => el(doc, "pre", { class: "rl-compare-text", tabindex: 0, text });

export function renderGateComparison(doc, run, index, state) {
  const refs = resolvePrevCompletedRefs(run, index);
  const preview = () => prepareStagePrompt(run, index, { handoffText: state.gateHandoffDraft, note: state.gateNoteDraft }, refs);
  const actual = textBlock(doc, preview().text);
  const editor = el(doc, "textarea", {
    class: "rl-textarea", "aria-label": "编辑提炼交接包", "data-rl-focus": "gate-handoff", maxlength: 9500,
    value: state.gateHandoffDraft ?? formatHandoffPackage(refs.handoff),
    placeholder: "可以补入核对过的结论、文件、验证或风险",
    onInput: event => { state.gateHandoffDraft = event.target.value; actual.textContent = preview().text; },
  });
  const note = el(doc, "textarea", {
    class: "rl-textarea rl-gate-note", "aria-label": "补充给下一步的说明", "data-rl-focus": "gate-note", maxlength: 1800,
    value: state.gateNoteDraft, placeholder: "例如：先跑回归测试，再改公共接口",
    onInput: event => { state.gateNoteDraft = event.target.value; actual.textContent = preview().text; },
  });
  return el(doc, "div", { class: "rl-compare" }, [
    column(doc, labels[0], textBlock(doc, refs.original || "还没有已完成步骤的原始产出。"), refs.stageIndex >= 0 ? `来源：${run.stages[refs.stageIndex].name}` : ""),
    column(doc, labels[1], el(doc, "div", { class: "rl-compare-edit" }, [editor,
      el(doc, "label", { class: "rl-field" }, [el(doc, "span", { text: "补充给下一步的说明（可选）" }), note]),
    ])),
    column(doc, labels[2], actual, "放行前预览，当前尚未发送。"),
  ]);
}

export function renderArchivedComparison(doc, run, index) {
  const stage = run.stages[index];
  const downstream = run.stages.slice(index + 1).find(item => item.sourceStageIndex === index && item.dispatchAccepted);
  const original = stage.runtimeOutput || stage.outputSummary || "此阶段没有可查看的文本产出。";
  const handoff = stage.handoffPackage || buildHandoffPackage({ goal: run.goal, outputText: stage.runtimeOutput || stage.outputSummary, sessionId: stage.sessionId, turnId: stage.trackedTurnId });
  const archived = downstream?.sentPrompt || (index === run.stages.length - 1 ? "这是最后一步，无需再交接。" : "暂无下游投递回执。旧版本可能没有保留实际发送的文字。");
  const columns = el(doc, "div", { class: "rl-compare" }, [
    column(doc, labels[0], textBlock(doc, original), confidenceLabels[stage.attribution] || ""),
    column(doc, labels[1], textBlock(doc, downstream?.incomingHandoffText || formatHandoffPackage(handoff)), downstream?.incomingHandoffText ? "实际随下一步发送的版本" : "从该步骤产出提炼"),
    column(doc, labels[2], textBlock(doc, archived), downstream ? `接收步骤：${downstream.name}` : ""),
  ]);
  const received = stage.dispatchAccepted && stage.sentPrompt ? el(doc, "details", { class: "rl-received", "data-rl-details": `received-${index}` }, [
    el(doc, "summary", { text: "查看本步收到的提示词" }), textBlock(doc, stage.sentPrompt),
  ]) : null;
  return el(doc, "div", { class: "rl-archive" }, [columns, received]);
}

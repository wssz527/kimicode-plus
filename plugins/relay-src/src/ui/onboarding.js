import { EXAMPLE_GOALS } from "../model/templates.js";
import { el } from "./dom.js";

export function renderOnboardingGuide(doc, { applyExampleGoal, setGuideDismissed }) {
  const column = (title, steps, points, featured = false) => el(doc, "div", { class: `rl-guide-column${featured ? " featured" : ""}` }, [
    el(doc, "h4", { text: title }),
    el(doc, "p", { class: "rl-guide-flow", text: steps }),
    el(doc, "ul", {}, points.map(text => el(doc, "li", { text }))),
  ]);
  return el(doc, "section", { class: "rl-guide", "aria-label": "普通单会话与任务接力的区别" }, [
    el(doc, "div", { class: "rl-guide-head" }, [
      el(doc, "h3", { class: "rl-guide-title", text: "任务接力和普通聊天有什么区别？" }),
      el(doc, "div", { class: "rl-head-actions" }, [
        el(doc, "button", { type: "button", class: "rl-btn", text: "填个示例看看", onClick: () => applyExampleGoal(EXAMPLE_GOALS[0]) }),
        el(doc, "button", { type: "button", class: "rl-btn quiet", text: "收起对比", onClick: () => setGuideDismissed(true) }),
      ]),
    ]),
    el(doc, "p", { class: "rl-guide-value", text: "同一个目标，按顺序拆给多个独立对话或不同模型接力完成，关键节点先等你拍板。" }),
    el(doc, "div", { class: "rl-guide-comparison" }, [
      column("普通单会话", "同一对话：规划 → 实现 → 审查", [
        "在哪儿做：同一条对话从头做到尾，后一步继续读完整聊天记录。",
        "谁来做：继续用当前模型，切换模型和安排审查由你操作。",
        "怎么把关：你在聊天里看完结果，再发下一条指令。",
      ]),
      column("任务接力", "规划 → 等你确认 → 实现 → 独立审查", [
        "严格串行：上一步结束并通过把关，下一步才开始。",
        "看每步标签：「新开独立对话」只收到提炼后的交接包，适合让审查者独立挑问题。「沿用当前对话」会保留原上下文。",
        "可分工、可暂停：让擅长推理、编码、审查的模型各做一步。标「暂停等你确认」的步骤，放行后才发送。",
      ], true),
    ]),
  ]);
}

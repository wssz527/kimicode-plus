import { EXAMPLE_GOALS, RUN_STATUS_META } from "../model/templates.js";
import { formatDuration, truncateText } from "../model/text.js";
import { el, formatClock, formatDateTime } from "./dom.js";
import { renderGateComparison } from "./handoff-compare.js";

const button = (doc, text, handler, tone = "", attrs = {}) => el(doc, "button", { type: "button", class: `rl-btn ${tone}`, text, onClick: handler, ...attrs });

export function createRunnerView({ state, notify, stopActiveRun, resumeInterruptedRun, renderStageTimeline, applyExampleGoal, openTargetSession, openMainArea, setTab }) {
  function deliveryRecovery(doc, run, compact) {
    if (compact) return button(doc, "展开核对投递", () => openMainArea("runner"), "primary");
    const stage = run.stages[run.currentStageIndex];
    const target = () => stage.sessionId || state.gateSessionDraft.trim();
    const resolve = action => state.activeController?.resolveGate({ action, sessionId: target() });
    const open = button(doc, "打开目标会话核对", () => void openTargetSession(target()), "", { disabled: !target() });
    const confirm = button(doc, "我已确认送达，接着跟踪结果", () => resolve("confirm_delivery"), "primary", { disabled: !target() });
    const updateTarget = event => {
      state.gateSessionDraft = event.target.value;
      open.disabled = !target();
      confirm.disabled = !target();
    };
    return el(doc, "div", { class: "rl-delivery-recovery" }, [
      stage.sessionId ? el(doc, "p", { class: "rl-subtitle", text: `目标会话 ${stage.sessionId}` }) : el(doc, "div", { class: "rl-form-grid" }, [
        el(doc, "label", { class: "rl-field" }, [
          el(doc, "span", { class: "rl-label", text: "选择最近会话" }),
          el(doc, "select", { class: "rl-select", value: state.gateSessionDraft, "data-rl-focus": "delivery-session-select", onChange: event => { updateTarget(event); notify("all"); } }, [
            el(doc, "option", { value: "", text: "选择已收到消息的会话" }),
            ...state.sessions.map(session => el(doc, "option", { value: session.id, text: `${session.title || session.id} · ${session.id}` })),
          ]),
        ]),
        el(doc, "label", { class: "rl-field" }, [
          el(doc, "span", { class: "rl-label", text: "或填写目标会话 ID" }),
          el(doc, "input", { class: "rl-input", "data-rl-focus": "delivery-session", value: state.gateSessionDraft, onInput: updateTarget }),
        ]),
      ]),
      el(doc, "p", { class: "rl-subtitle", text: "如果目标会话其实已收到，重新投递可能让模型重复执行，或再次创建对话。请先打开原对话核对。" }),
      el(doc, "div", { class: "rl-head-actions" }, [
        open, confirm,
        button(doc, "确认未送达，重新投递本步", () => resolve("resend"), "warn"),
        button(doc, "终止接力", stopActiveRun, "danger"),
      ]),
    ]);
  }

  function renderRunControls(doc, run, { compact = false } = {}) {
    if (!run) return null;
    const controller = state.currentRun?.id === run.id ? state.activeController : null;
    if (!controller) return run.status === "interrupted" || run.status === "waiting_gate"
      ? button(doc, "从断点续跑", () => resumeInterruptedRun(run), "primary", { disabled: Boolean(state.activeController) }) : null;
    if (run.status === "waiting_gate") {
      if (run.gateReason === "delivery_unverified") return deliveryRecovery(doc, run, compact);
      return el(doc, "div", { class: "rl-head-actions" }, [
        button(doc, "继续下一步", () => controller.resolveGate({ action: "approve", note: state.gateNoteDraft, handoffText: state.gateHandoffDraft }), "primary"),
        run.gateReason === "error_blocked" || run.gateReason === "prev_skipped" ? button(doc, "重试上阶段", () => controller.resolveGate({ action: "retry" }), "warn") : null,
        button(doc, "跳过下阶段", () => controller.resolveGate({ action: "skip" })),
        button(doc, "终止接力", stopActiveRun, "danger"),
      ]);
    }
    if (run.status !== "running") return null;
    const more = run.currentStageIndex + 1 < run.stages.length;
    return el(doc, "div", { class: "rl-head-actions" }, [
      more ? button(doc, controller.pauseRequested ? "取消暂停预约" : "本阶段后暂停", () => { controller.setPause(!controller.pauseRequested); notify("runner"); }, controller.pauseRequested ? "warn" : "") : null,
      more ? button(doc, controller.skipStageRequested ? "取消跳过预约" : "本阶段结束后跳过其产出", () => { controller.requestSkipStage(); notify("runner"); }, controller.skipStageRequested ? "warn" : "") : null,
      button(doc, compact ? "停止接力" : "停止整条接力链", stopActiveRun, "danger", { title: "停止接力跟踪，已发送的对话可在原会话中停止" }),
    ]);
  }

  function renderRunnerView(doc, run) {
    if (!run) return [el(doc, "div", { class: "rl-empty" }, [
      el(doc, "strong", { text: "还没有正在进行的接力任务" }),
      el(doc, "p", { text: "启动后会在这里看到每一步去哪个对话、何时要确认和实际交接内容。" }),
      el(doc, "div", { class: "rl-head-actions" }, [
        button(doc, "去发起第一个任务接力", () => setTab("builder"), "primary"),
        button(doc, "填个示例先看看", () => { applyExampleGoal(EXAMPLE_GOALS[0]); setTab("builder"); }),
      ]),
    ])];
    const status = RUN_STATUS_META[run.status] || RUN_STATUS_META.stopped;
    const isLive = state.currentRun?.id === run.id && state.activeController;
    const inGate = isLive && run.status === "waiting_gate";
    const stage = run.stages[run.currentStageIndex];
    const started = Date.parse(run.startedAt);
    const elapsed = isLive && run.status === "running" && started
      ? el(doc, "span", { class: "rl-pill", "data-rl-elapsed-start": String(started), text: formatDuration(Date.now() - started) })
      : el(doc, "span", { class: "rl-pill", text: `总耗时 ${formatDuration(run.durationMs ?? (started ? Date.now() - started : 0))}` });
    const details = [el(doc, "section", { class: "rl-section" }, [
      el(doc, "div", { class: "rl-section-head" }, [
        el(doc, "div", { class: "rl-step-left" }, [
          el(doc, "h3", { class: "rl-section-title", text: run.templateName }),
          el(doc, "span", { class: `rl-pill ${status.tone}`, text: status.label }), elapsed,
        ]),
        inGate ? null : renderRunControls(doc, run),
      ]),
      el(doc, "p", { class: "rl-run-goal", text: run.goal }),
      el(doc, "p", { class: "rl-subtitle", text: [run.cwd, `开始于 ${formatDateTime(run.startedAt)}`].filter(Boolean).join(" · ") }),
    ])];
    if (inGate) {
      const delivery = run.gateReason === "delivery_unverified";
      details.push(el(doc, "section", { class: "rl-gate-card", "aria-label": delivery ? "核对本步投递" : "等待你确认" }, [
        el(doc, "h3", { class: "rl-section-title", text: delivery ? `请核对「${stage?.name || "当前阶段"}」是否送达` : `等待你确认，再开始「${stage?.name || "下一步"}」` }),
        el(doc, "p", { class: "rl-subtitle", text: run.gateMessage }),
        delivery ? null : renderGateComparison(doc, run, run.currentStageIndex, state),
        renderRunControls(doc, run),
      ]));
    }
    details.push(el(doc, "section", { class: "rl-section" }, [
      el(doc, "h3", { class: "rl-section-title", text: "阶段执行时间线" }),
      renderStageTimeline(doc, run),
    ]));
    if (run.logs?.length) details.push(el(doc, "details", { class: "rl-section rl-trace", "data-rl-details": "logs" }, [
      el(doc, "summary", { text: `执行日志（${run.logs.length}）` }),
      el(doc, "div", { class: "rl-logs", "data-rl-scroll": "logs" }, [...run.logs].reverse().map(entry => el(doc, "div", { class: "rl-log-row" }, [
        el(doc, "span", { class: "rl-log-time", text: formatClock(entry.at) }),
        el(doc, "span", { class: `rl-log-lvl ${entry.level}`, text: String(entry.level || "info").toUpperCase() }),
        el(doc, "span", { text: truncateText(entry.text, 500) }),
      ]))),
    ]));
    return details;
  }
  return { renderRunnerView, renderRunControls };
}

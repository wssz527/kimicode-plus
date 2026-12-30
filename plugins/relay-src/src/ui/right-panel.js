import css from "../styles/relay.css";
import { EXAMPLE_GOALS, RUN_STATUS_META } from "../model/templates.js";
import { truncateText } from "../model/text.js";
import { RELAY_ICON, PLAY_ICON, CLOSE_ICON, SPARKLE_ICON, el, makeSvg, formatDateTime, shortDirLabel, renderTemplateChainPreview, replacePreservingView } from "./dom.js";
import { createQuickHandoff } from "./quick-handoff.js";

export function createRightPanel({ ctx, state, surfaceDraws, surfaceHosts, applyThemeToHost, getViewedRun, openMainArea, startNewRelay, setGuideDismissed, notify, resolveSessionCwd, persistDraft, flushDraft, renderRunControls, renderStageTimeline, runnerShape, updateStageProgress, selectTemplate, loadRunDetail, refreshEnvironment }) {
  function renderRightPanel(element) {
    const doc = element.ownerDocument;
    const host = doc.createElement("div");
    host.style.cssText = "display:flex;flex-direction:column;flex:1 1 auto;min-width:0;min-height:0;height:100%";
    host.classList.add("ekdp-relay-host");
    const style = doc.createElement("style");
    style.textContent = css;
    const shell = doc.createElement("div");
    shell.className = "rl-shell ekdp-p-root compact";
    host.append(style, shell);
    element.append(host);
    surfaceHosts.add(host);
    applyThemeToHost(host);

    const feedback = el(doc, "div", { class: "rl-banner error", role: "alert" });
    const quickHandoff = createQuickHandoff({ ctx });
    let lastRunnerShape = "";
    const draw = (scope = "all") => {
      if (scope === "notice") {
        feedback.textContent = state.storageWarning || state.error || "";
        feedback.hidden = !feedback.textContent;
        return;
      }

      const activeRun = state.currentRun;
      const isLive = Boolean(activeRun && state.activeController && (activeRun.status === "running" || activeRun.status === "waiting_gate"));
      const viewed = state.currentRun?.status === "running" || state.currentRun?.status === "waiting_gate" ? state.currentRun : getViewedRun();
      const shape = runnerShape(viewed);
      if (scope === "runner" && viewed && shape === lastRunnerShape) {
        updateStageProgress(shell, viewed, true);
        return;
      }
      lastRunnerShape = shape;

      const head = el(doc, "header", { class: "rl-head" }, [
        el(doc, "div", { class: "rl-head-title-row" }, [
          makeSvg(doc, RELAY_ICON, 15),
          el(doc, "h2", { class: "rl-title", text: "任务接力" }),
        ]),
        el(doc, "div", { class: "rl-head-actions" }, [
          el(doc, "button", {
            type: "button",
            class: "rl-btn",
            text: "展开完整页",
            onClick: () => openMainArea("builder"),
          }),
        ]),
      ]);

      feedback.textContent = state.storageWarning || state.error || "";
      feedback.hidden = !feedback.textContent;
      const bodyItems = [feedback];
      if (!state.guideDismissed && !isLive) {
        bodyItems.push(el(doc, "div", { class: "rl-compact-guide" }, [
          el(doc, "span", { text: "按顺序跑完各步，可在独立对话中交接，也可以暂停等你把关。在完整页查看与普通聊天的区别。" }),
          el(doc, "button", {
            type: "button",
            class: "rl-btn mini quiet rl-guide-close",
            "aria-label": "关闭引导提示",
            onClick: () => setGuideDismissed(true),
          }, [makeSvg(doc, CLOSE_ICON, 12)]),
        ]));
      }

      if (viewed && (isLive || viewed.status === "waiting_gate" || viewed.status === "interrupted")) {
        const meta = RUN_STATUS_META[viewed.status] || RUN_STATUS_META.stopped;
        bodyItems.push(el(doc, "section", { class: "rl-section" }, [
          el(doc, "div", { class: "rl-section-head" }, [
            el(doc, "div", { class: "rl-step-left" }, [
              el(doc, "strong", { text: viewed.templateName }),
              el(doc, "span", { class: `rl-pill ${meta.tone}`, text: meta.label }),
            ]),
            el(doc, "button", {
              type: "button",
              class: "rl-btn mini",
              text: "展开监控",
              onClick: () => {
                state.viewingRunId = viewed.id;
                openMainArea("runner");
              },
            }),
          ]),
          el(doc, "div", { class: "rl-subtitle", text: truncateText(viewed.goal, 120) }),
          viewed.status === "waiting_gate" && viewed.gateMessage
            ? el(doc, "div", { class: "rl-banner warn", text: viewed.gateMessage })
            : null,
          renderRunControls(doc, viewed, { compact: true }),
          renderStageTimeline(doc, viewed, { compact: true }),
        ]));
      }

      const quickTpl = state.templates.find(t => t.id === state.rightQuickTemplateId) || state.templates[0];
      const activeIdForQuick = ctx.sessions?.activeId?.() || ctx.activeSessionId?.() || state.activeSessionId || "";
      const quickCwd = resolveSessionCwd(activeIdForQuick) || state.draftCwd;
      bodyItems.push(el(doc, "section", { class: "rl-section" }, [
        el(doc, "div", { class: "rl-section-head" }, [
          el(doc, "h3", { class: "rl-section-title", text: "快速发起接力" }),
          el(doc, "span", { class: "rl-pill", text: `${quickTpl?.stages?.length || 0} 步` }),
        ]),
        el(doc, "label", { class: "rl-field" }, [
          el(doc, "span", { class: "rl-label", text: "选择流程" }),
          el(doc, "select", {
            class: "rl-select",
            value: quickTpl?.id || "",
            "data-rl-focus": "quick-template",
            onChange: e => {
              state.rightQuickTemplateId = e.target.value;
              persistDraft();
              notify("all");
            },
          }, state.templates.map(t => el(doc, "option", { value: t.id, text: `${t.name}（${t.stages.length} 步）` }))),
        ]),
        quickTpl ? renderTemplateChainPreview(doc, quickTpl.stages) : null,
        el(doc, "label", { class: "rl-field" }, [
          el(doc, "span", { class: "rl-label" }, [
            "任务目标",
            el(doc, "button", {
              type: "button",
              class: "rl-btn mini quiet",
              onClick: () => {
                const match = EXAMPLE_GOALS.find(ex => ex.templateId === quickTpl?.id) || EXAMPLE_GOALS[0];
                state.rightQuickGoal = match.goal;
                persistDraft();
                state.error = "";
                notify("all");
              },
            }, [makeSvg(doc, SPARKLE_ICON, 11), "填个示例"]),
          ]),
          el(doc, "textarea", {
            class: "rl-textarea",
            style: "min-height:66px",
            value: state.rightQuickGoal,
            "data-rl-focus": "quick-goal",
            placeholder: "写下想让 AI 按步骤完成的任务目标…",
            onInput: e => {
              state.rightQuickGoal = e.target.value;
              persistDraft();
            },
          }),
        ]),
        quickCwd
          ? el(doc, "div", { class: "rl-cwd-hint", title: quickCwd, text: `目录：${shortDirLabel(quickCwd)}` })
          : null,
        el(doc, "div", { class: "rl-head-actions" }, [
          el(doc, "button", {
            type: "button",
            class: "rl-btn primary",
            disabled: isLive,
            onClick: () => {
              const goal = state.rightQuickGoal.trim();
              if (!goal) {
                state.error = "请先写下任务目标（或点上方「填个示例」体验）。";
                notify("all");
                return;
              }
              const activeId = ctx.sessions?.activeId?.() || ctx.activeSessionId?.() || state.activeSessionId || "";
              const cwd = resolveSessionCwd(activeId) || state.draftCwd;
              const previousGoal = state.draftGoal;
              startNewRelay(quickTpl, goal, cwd, activeId, () => {
                if (state.rightQuickGoal.trim() !== goal) return;
                if (state.draftGoal === previousGoal) state.draftGoal = goal;
                state.rightQuickGoal = "";
                persistDraft();
              });
            },
          }, [makeSvg(doc, PLAY_ICON, 12), isLive ? "已有接力运行中" : "开始接力"]),
          el(doc, "button", {
            type: "button",
            class: "rl-btn quiet",
            text: "配每步模型",
            onClick: () => {
              if (quickTpl) selectTemplate(quickTpl.id);
              if (state.rightQuickGoal.trim()) {
                state.draftGoal = state.rightQuickGoal.trim();
                persistDraft();
              }
              openMainArea("builder");
              notify("builder");
            },
          }),
        ]),
      ]));

      bodyItems.push(quickHandoff.render(doc));

      const recent = state.historyIndex.slice(0, 5);
      bodyItems.push(el(doc, "section", { class: "rl-section" }, [
        el(doc, "div", { class: "rl-section-head" }, [
          el(doc, "h3", { class: "rl-section-title", text: "最近接力记录" }),
          state.historyIndex.length > 0
            ? el(doc, "button", {
                type: "button",
                class: "rl-btn mini quiet",
                text: `全部 (${state.historyIndex.length})`,
                onClick: () => openMainArea("history"),
              })
            : null,
        ]),
        recent.length
          ? el(doc, "div", { class: "rl-history-list" }, recent.map(item => {
              const meta = RUN_STATUS_META[item.status] || RUN_STATUS_META.stopped;
              return el(doc, "div", { class: "rl-history-card" }, [
                el(doc, "div", { class: "rl-history-top" }, [
                  el(doc, "strong", { style: "font-size:12px", text: item.templateName }),
                  el(doc, "span", { class: `rl-pill ${meta.tone}`, text: meta.label }),
                ]),
                el(doc, "div", { class: "rl-subtitle", text: truncateText(item.goal, 84) }),
                el(doc, "div", { class: "rl-head-actions" }, [
                  el(doc, "span", { class: "rl-subtitle", text: `${formatDateTime(item.startedAt)} · ${item.completedCount}/${item.stageCount}` }),
                  el(doc, "button", {
                    type: "button",
                    class: "rl-btn mini",
                    style: "margin-left:auto",
                    text: "详情",
                    onClick: async () => {
                      if (!await loadRunDetail(item.id) || state.disposed) return;
                      state.viewingRunId = item.id;
                      openMainArea("runner");
                    },
                  }),
                ]),
              ]);
            }))
          : el(doc, "div", { class: "rl-subtitle", text: "暂无历史记录。" }),
      ]));

      replacePreservingView(shell, [head, el(doc, "div", { class: "rl-body", "data-rl-scroll": "quick-body" }, bodyItems)]);
    };

    surfaceDraws.add(draw);
    draw("all");
    void refreshEnvironment();

    return () => {
      quickHandoff.dispose();
      void flushDraft();
      surfaceDraws.delete(draw);
      surfaceHosts.delete(host);
      host.remove();
    };
  }

  return { renderRightPanel };
}

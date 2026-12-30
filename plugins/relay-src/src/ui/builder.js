import { BUILTIN_TEMPLATES, EXAMPLE_GOALS, GATE_MODES, HANDOFF_MODES, MAX_STAGES, MIN_STAGES, PROMPT_VARIABLES, TARGET_MODES, renderTemplatePrompt } from "../model/templates.js";
import { formatModelOptionLabel, modelSelectionLabel, recommendStageModels, validateStageEffort } from "../model/model-match.js";
import { errorText, truncateText } from "../model/text.js";
import { CHEVRON_DOWN_ICON, FOLDER_ICON, PLAY_ICON, PLUS_ICON, SPARKLE_ICON, el, makeSvg, renderTemplateChainPreview, shortDirLabel } from "./dom.js";

const gateMeta = gate => GATE_MODES.find(item => item.value === gate) || GATE_MODES[0];

export function describeExecution(stages, hasBaseSession = false) {
  const count = stages.filter(stage => stage.target === "new_session").length;
  const steps = stages.map((stage, index) => `${index > 0 && stage.gate === "manual_confirm" ? "等你确认 → " : ""}${stage.name}`).join(" → ");
  if (count === stages.length) return `本次将按顺序依次新建 ${count} 个独立对话：${steps}`;
  const fallback = !hasBaseSession && stages[0]?.target === "current_session" ? "（首步没有可沿用的对话时会先创建一个）" : "";
  return count ? `本次按顺序执行，${count} 步另开独立对话，其余沿用已有对话${fallback}：${steps}`
    : `本次按顺序沿用同一个对话${fallback}：${steps}`;
}

export function createBuilderView({ ctx, state, notify, resolveSessionCwd, effectiveStageModel, selectTemplate, persistDraft, saveCurrentTemplate, startNewRelay, createCustomTemplateFrom, resetOrDeleteCurrentTemplate, addStageToEditing, moveStageInEditing, removeStageFromEditing, applyExampleGoal, renderOnboardingGuide }) {
  function renderBuilderView(doc) {
    const tpl = state.editingTemplate;
    const stages = tpl.stages;
    const stageIdx = Math.max(0, Math.min(state.selectedStageIndex, stages.length - 1));
    const stage = stages[stageIdx];
    const suggestions = recommendStageModels(stages, state.models);
    const modelFor = (item, index) => effectiveStageModel(item, suggestions[index]);
    const effortChecks = stages.map((st, idx) => validateStageEffort(st, state.models, idx, modelFor(st, idx)));
    const blockingEffortError = effortChecks.find(item => !item.valid) || null;
    const executionText = () => describeExecution(stages, Boolean(state.draftBaseSessionId || state.activeSessionId));
    const execution = el(doc, "p", { class: "rl-execution-copy", text: executionText() });
    const isBuiltin = BUILTIN_TEMPLATES.some(item => item.id === tpl.id);
    const usesCurrentSession = stages.some(st => st.target === "current_session");
    const effectiveCwd = state.draftCwd || resolveSessionCwd(state.draftBaseSessionId || state.activeSessionId) || "";
    const manualGates = stages
      .map((st, idx) => (idx > 0 && st.gate === "manual_confirm" ? `第 ${idx + 1} 步「${st.name}」` : ""))
      .filter(Boolean);

    const previewBox = el(doc, "div", {
      class: "rl-preview-box",
      text: renderTemplatePrompt(stage.prompt, {
        goal: state.draftGoal || "（示例目标：为导出功能补充断点续传与单元测试）",
        prev_output: stageIdx === 0 ? "（首阶段无上阶段产出）" : "（执行时填入最近已完成阶段的结构化交接包）",
        prev_session: stageIdx === 0 ? "（首阶段）" : "sess-prev-example",
        cwd: effectiveCwd || "/path/to/workspace",
      }),
    });

    const dirtyBadge = el(doc, "span", {
      class: "rl-pill warn",
      style: state.templateDirty ? "" : "display:none",
      text: "未保存修改",
    });

    const markDirty = () => {
      state.templateDirty = true;
      dirtyBadge.style.display = "";
      persistDraft();
    };

    const refreshPreviewInPlace = () => {
      execution.textContent = executionText();
      previewBox.textContent = renderTemplatePrompt(stage.prompt, {
        goal: state.draftGoal || "（示例目标：为导出功能补充断点续传与单元测试）",
        prev_output: stageIdx === 0 ? "（首阶段无上阶段产出）" : "（执行时填入最近已完成阶段的结构化交接包）",
        prev_session: stageIdx === 0 ? "（首阶段）" : "sess-prev-example",
        cwd: state.draftCwd || resolveSessionCwd(state.draftBaseSessionId || state.activeSessionId) || "/path/to/workspace",
      });
    };

    const buildModelOptions = currentModel => {
      const opts = [
        el(doc, "option", { value: "", text: "跟随默认模型" }),
        ...state.models.map(m => el(doc, "option", { value: m.id, text: formatModelOptionLabel(m) })),
      ];
      if (currentModel && !state.models.some(m => m.id === currentModel)) {
        opts.push(el(doc, "option", { value: currentModel, text: `${currentModel}（已保存）` }));
      }
      return opts;
    };

    const effortSelect = (item, index, advanced = false) => {
      const { effort, supportedEfforts, valid } = effortChecks[index];
      return el(doc, "select", {
        class: `rl-select${advanced ? "" : " rl-stage-inline-select"}${valid ? "" : " is-invalid"}`,
        "aria-label": `第 ${index + 1} 步「${item.name}」思考程度`,
        "aria-invalid": String(!valid), value: effort,
        disabled: !supportedEfforts.length && !effort,
        "data-rl-focus": `effort-${advanced ? "adv-" : ""}${item.id}`,
        onChange: event => {
          if (event.target.value) item.effort = event.target.value;
          else delete item.effort;
          state.error = "";
          markDirty();
          notify("builder");
        },
      }, [
        el(doc, "option", { value: "", text: "跟随模型默认" }),
        !valid ? el(doc, "option", { value: effort, text: `${effort}（不支持）`, disabled: true }) : null,
        ...supportedEfforts.map(value => el(doc, "option", { value, text: value })),
      ]);
    };

    const pipelineItems = [];
    let selectedNodeTitleEl = null;
    stages.forEach((st, idx) => {
      if (idx > 0) {
        const gm = gateMeta(st.gate);
        const toggleGate = () => {
          st.gate = st.gate === "manual_confirm" ? "auto_on_clean" : "manual_confirm";
          markDirty();
          notify("builder");
        };
        pipelineItems.push(el(doc, "div", { class: "rl-connector" }, [
          el(doc, "button", {
            type: "button",
            class: `rl-gate-toggle ${st.gate}`,
            title: "点击切换：无错自动继续 / 暂停等你确认",
            text: gm.shortLabel,
            onClick: toggleGate,
          }),
          el(doc, "span", { class: "rl-connector-line", "aria-hidden": "true", text: "───▶" }),
        ]));
      }
      const nodeTitleEl = el(doc, "span", { class: "rl-stage-node-title", text: st.name || `第 ${idx + 1} 步` });
      if (idx === stageIdx) selectedNodeTitleEl = nodeTitleEl;
      const execHint = st.target === "new_session" ? "新开独立对话" : "沿用当前对话";
      const plannedModel = modelFor(st, idx);
      const effortCheck = effortChecks[idx];
      const gateLabel = idx > 0 && st.gate === "manual_confirm" ? "暂停等你确认" : "自动推进";
      pipelineItems.push(el(doc, "div", {
        class: `rl-stage-card${idx === stageIdx && state.advancedOpen ? " selected" : ""}${!effortCheck.valid ? " is-invalid" : ""}`,
      }, [
        el(doc, "div", { class: "rl-stage-node-top" }, [
          el(doc, "div", { class: "rl-stage-head-left" }, [
            el(doc, "span", { class: "rl-stage-num", text: String(idx + 1) }),
            nodeTitleEl,
          ]),
        ]),
        el(doc, "div", { class: "rl-stage-labels" }, [
          el(doc, "span", { class: "rl-pill", text: execHint }),
          el(doc, "span", { class: "rl-pill accent", text: modelSelectionLabel(state.models, plannedModel) }),
          el(doc, "span", { class: `rl-pill${gateLabel === "自动推进" ? "" : " warn"}`, text: gateLabel }),
        ]),
        el(doc, "label", { class: "rl-stage-inline-field" }, [
          el(doc, "span", { class: "rl-stage-inline-label", text: "执行模型" }),
          el(doc, "select", {
            class: "rl-select rl-stage-inline-select",
            "aria-label": `第 ${idx + 1} 步「${st.name}」执行模型`,
            value: plannedModel,
            "data-rl-focus": `model-${st.id}`,
            onChange: e => {
              st.model = e.target.value;
              st.modelPicked = true;
              state.error = "";
              markDirty();
              notify("builder");
            },
          }, buildModelOptions(plannedModel)),
        ]),
        el(doc, "label", { class: "rl-stage-inline-field" }, [
          el(doc, "span", { class: "rl-stage-inline-label", text: "思考程度" }),
          effortSelect(st, idx),
        ]),
        el(doc, "div", { class: "rl-stage-foot" }, [
          suggestions[idx]?.modelId === plannedModel && !st.modelPicked
            ? el(doc, "span", { class: "rl-subtitle", text: suggestions[idx].reason }) : null,
          el(doc, "button", {
            type: "button",
            class: "rl-btn mini quiet",
            text: "调提示词",
            onClick: () => {
              state.selectedStageIndex = idx;
              state.advancedOpen = true;
              notify("builder");
            },
          }),
        ]),
      ]));
    });

    const workflowSection = el(doc, "section", { class: "rl-section" }, [
      el(doc, "div", { class: "rl-section-head" }, [
        el(doc, "div", { class: "rl-section-title-group" }, [
          el(doc, "h3", { class: "rl-section-title" }, ["选择接力流程与每步模型", dirtyBadge]),
        ]),
      ]),
      el(doc, "div", { class: "rl-template-grid" }, state.templates.map(item => el(doc, "button", {
        type: "button",
        class: "rl-tpl-card",
        "aria-pressed": item.id === state.selectedTemplateId ? "true" : "false",
        onClick: () => {
          selectTemplate(item.id);
          state.rightQuickTemplateId = item.id;
          state.notice = "";
          state.error = "";
          notify("builder");
        },
      }, [
        el(doc, "div", { class: "rl-tpl-card-top" }, [
          el(doc, "span", { class: "rl-tpl-chip-name", text: item.name }),
          el(doc, "span", {
            class: "rl-tpl-chip-meta",
            text: `${item.stages.length} 步${item.builtin ? "" : " · 自定义"}`,
          }),
        ]),
        item.description
          ? el(doc, "span", { class: "rl-tpl-desc", text: item.description })
          : null,
        renderTemplateChainPreview(doc, item.stages),
      ]))),
      el(doc, "div", { class: "rl-execution-preview" }, [
        el(doc, "div", { class: "rl-section-head" }, [
          el(doc, "h4", { class: "rl-section-title", text: "执行预览" }),
          state.models.length > 1 ? el(doc, "button", {
            type: "button", class: "rl-btn", text: "一键套用模型建议", onClick: () => {
              stages.forEach((item, index) => { item.model = suggestions[index]?.modelId || ""; item.modelPicked = false; });
              state.error = "";
              markDirty();
              notify("builder");
            },
          }) : null,
        ]),
        execution,
        state.models.length === 1 ? el(doc, "p", { class: "rl-subtitle", text: "当前仅检测到 1 个模型，本次接力主要发挥「独立干净上下文 + 门禁把关」优势。如需多模型分工，可去设置添加更多模型。" }) : null,
        !state.models.length ? el(doc, "p", { class: "rl-subtitle", text: "当前未读取到模型列表，启动后会使用宿主默认设置。可点击「刷新模型」重试。" }) : null,
        el(doc, "div", { class: "rl-pipeline", "aria-label": "当前接力步骤配置", "data-rl-scroll": "pipeline" }, pipelineItems),
      ]),
    ]);

    const goalTextarea = el(doc, "textarea", {
      class: `rl-textarea${state.goalHighlight ? " is-attention" : ""}`,
      value: state.draftGoal,
      "data-rl-focus": "goal",
      placeholder: "描述你希望接力完成的任务，例如：为导出功能增加断点续传、补齐单元测试并做代码审查",
      onInput: e => {
        state.draftGoal = e.target.value;
        if (state.goalHighlight && state.draftGoal.trim()) {
          state.goalHighlight = false;
          goalTextarea.classList.remove("is-attention");
        }
        persistDraft();
        refreshPreviewInPlace();
      },
    });

    function applyExampleAndFocus(example) {
      const parent = goalTextarea.closest(".rl-body-inner");
      applyExampleGoal(example);
      const input = parent?.querySelector("[data-rl-focus=\"goal\"]");
      input?.focus?.();
    }

    const cwdInput = el(doc, "input", {
      type: "text",
      class: "rl-input",
      value: state.draftCwd,
      "data-rl-focus": "cwd",
      placeholder: effectiveCwd ? `留空默认使用：${effectiveCwd}` : "留空则自动使用当前对话的工作目录",
      onInput: e => {
        state.draftCwd = e.target.value;
        persistDraft();
        refreshPreviewInPlace();
      },
    });

    const sessionOptions = [
      el(doc, "option", {
        value: "",
        text: state.activeSessionId
          ? `自动跟随当前对话（${truncateText(state.activeSessionId, 18)}）`
          : "自动（无活动对话时自动新建）",
      }),
      ...state.sessions.slice(0, 40).map(s => el(doc, "option", {
        value: s.id,
        text: `${truncateText(s.title || s.id, 36)}${s.cwd ? ` · ${truncateText(s.cwd, 24)}` : ""}`,
      })),
    ];

    const summaryDetail = [
      manualGates.length ? `${manualGates.join("、")} 前暂停等你确认` : "全程自动衔接",
      effectiveCwd ? `目录：${shortDirLabel(effectiveCwd)}` : "目录：自动跟随当前对话",
    ].join(" · ");

    const launchSection = el(doc, "section", { class: "rl-section" }, [
      el(doc, "div", { class: "rl-section-head" }, [
        el(doc, "div", { class: "rl-section-title-group" }, [
          el(doc, "h3", { class: "rl-section-title", text: "写下这次要做的事并启动" }),
          el(doc, "p", { class: "rl-subtitle", text: "不知道怎么写？点下方示例可直接填入模板目标，修改后再运行。" }),
        ]),
      ]),
      el(doc, "div", { class: "rl-form-grid" }, [
        el(doc, "label", { class: "rl-field full" }, [
          el(doc, "span", { class: "rl-label", text: "任务目标" }),
          goalTextarea,
        ]),
        el(doc, "div", { class: "rl-field full" }, [
          el(doc, "div", { class: "rl-examples" }, [
            el(doc, "span", { class: "rl-examples-label", text: "快速填入示例：" }),
            ...EXAMPLE_GOALS.map(ex => el(doc, "button", {
              type: "button",
              class: "rl-example-chip",
              onClick: () => applyExampleAndFocus(ex),
            }, [makeSvg(doc, SPARKLE_ICON, 11), ex.label])),
          ]),
        ]),
        el(doc, "div", { class: usesCurrentSession ? "rl-field" : "rl-field full" }, [
          el(doc, "span", { class: "rl-label", text: "项目工作目录（可选，留空自动使用当前对话目录）" }),
          el(doc, "div", { class: "rl-input-row" }, [
            cwdInput,
            typeof ctx.ui?.pickDirectory === "function"
              ? el(doc, "button", {
                  type: "button",
                  class: "rl-btn",
                  onClick: async () => {
                    try {
                      const picked = await ctx.ui.pickDirectory({
                        title: "选择任务接力工作目录",
                        defaultPath: state.draftCwd || effectiveCwd || undefined,
                      });
                      if (picked) {
                        state.draftCwd = picked;
                        cwdInput.value = picked;
                        persistDraft();
                        refreshPreviewInPlace();
                      }
                    } catch (err) {
                      state.error = `选择目录失败：${errorText(err)}`;
                      notify("builder");
                    }
                  },
                }, [makeSvg(doc, FOLDER_ICON, 13), "选择目录"])
              : null,
          ]),
        ]),
        usesCurrentSession
          ? el(doc, "label", { class: "rl-field" }, [
              el(doc, "span", { class: "rl-label", text: "在哪个对话中继续（本方案含「当前对话继续」步骤）" }),
              el(doc, "select", {
                class: "rl-select",
                value: state.draftBaseSessionId,
              "data-rl-focus": "base-session",
                onChange: e => {
                  state.draftBaseSessionId = e.target.value;
                  if (!state.draftCwd) {
                    const autoCwd = resolveSessionCwd(state.draftBaseSessionId || state.activeSessionId);
                    if (autoCwd) {
                      state.draftCwd = autoCwd;
                      cwdInput.value = autoCwd;
                    }
                  }
                  persistDraft();
                  refreshPreviewInPlace();
                },
              }, sessionOptions),
            ])
          : null,
      ]),
      blockingEffortError ? el(doc, "div", { class: "rl-banner error", role: "alert", text: blockingEffortError.message }) : null,
      el(doc, "div", { class: "rl-launch-bar" }, [
        el(doc, "div", { class: "rl-launch-summary" }, [
          el(doc, "strong", { text: `即将运行：${tpl.name}` }),
          el(doc, "span", { title: effectiveCwd || undefined, text: summaryDetail }),
        ]),
        el(doc, "button", {
          type: "button",
          class: "rl-btn primary lg",
          disabled: Boolean(state.activeController) || Boolean(blockingEffortError),
          onClick: () => {
            if (!String(state.draftGoal || "").trim()) {
              state.goalHighlight = true;
              state.error = "请先写下本次要完成的任务目标（也可以点上方示例一键填入）。";
              notify("builder");
              return;
            }
            startNewRelay(state.editingTemplate, state.draftGoal, state.draftCwd, state.draftBaseSessionId);
          },
        }, [makeSvg(doc, PLAY_ICON, 14), state.activeController ? "已有接力运行中" : "开始任务接力"]),
      ]),
    ]);

    const promptTextarea = el(doc, "textarea", {
      class: "rl-textarea",
      value: stage.prompt,
      "data-rl-focus": `prompt-${stage.id}`,
      "aria-label": "发给模型的提示词",
      placeholder: "输入发给本步模型的提示词，可点上方按钮插入任务目标、上步结论等动态变量",
      onInput: e => {
        stage.prompt = e.target.value;
        markDirty();
        refreshPreviewInPlace();
      },
    });

    const insertVar = token => {
      const start = typeof promptTextarea.selectionStart === "number" ? promptTextarea.selectionStart : stage.prompt.length;
      const end = typeof promptTextarea.selectionEnd === "number" ? promptTextarea.selectionEnd : start;
      stage.prompt = `${stage.prompt.slice(0, start)}${token}${stage.prompt.slice(end)}`;
      promptTextarea.value = stage.prompt;
      promptTextarea.focus();
      const caret = start + token.length;
      if (typeof promptTextarea.setSelectionRange === "function") {
        promptTextarea.setSelectionRange(caret, caret);
      }
      markDirty();
      refreshPreviewInPlace();
    };

    const selectStageValue = (key, label, options, full = false) => el(doc, "label", { class: full ? "rl-field full" : "rl-field" }, [
      el(doc, "span", { class: "rl-label" }, Array.isArray(label) ? label : [label]),
      el(doc, "select", { class: "rl-select", value: key === "model" ? modelFor(stage, stageIdx) : stage[key], "data-rl-focus": `${key}-${stage.id}`, onChange: event => {
        stage[key] = event.target.value;
        if (key === "model") {
          stage.modelPicked = true;
          state.error = "";
        }
        markDirty();
        notify("builder");
      } }, options),
    ]);
    const modeOptions = options => options.map(({ value, label }) => el(doc, "option", { value, text: label }));
    const stageEditHeading = el(doc, "h4", { class: "rl-section-title", style: "font-size:13px", text: `编辑第 ${stageIdx + 1} 步：${stage.name}` });

    const advancedChildren = [
      el(doc, "button", {
        type: "button",
        class: "rl-adv-toggle",
        "aria-expanded": String(state.advancedOpen),
        onClick: () => {
          state.advancedOpen = !state.advancedOpen;
          notify("builder");
        },
      }, [
        el(doc, "div", { class: "rl-section-title-group" }, [
          el(doc, "span", { class: "rl-section-title" }, ["自定义提示词、增删步骤与模板管理", el(doc, "span", { class: "rl-pill", text: "可选" })]),
          el(doc, "span", { class: "rl-subtitle", text: "日常使用可直接用内置流程开跑；需要修改某一步的提示词或新建专属模板时再展开。" }),
        ]),
        el(doc, "span", { class: `rl-adv-chevron${state.advancedOpen ? " is-open" : ""}`, "aria-hidden": "true" }, [
          makeSvg(doc, CHEVRON_DOWN_ICON, 16),
        ]),
      ]),
    ];

    if (state.advancedOpen) {
      advancedChildren.push(
        el(doc, "div", { class: "rl-adv-body" }, [
          el(doc, "div", { class: "rl-section-head" }, [
            el(doc, "span", { class: "rl-section-title", text: `当前模板：${tpl.name}` }),
            el(doc, "div", { class: "rl-head-actions" }, [
              el(doc, "button", {
                type: "button",
                class: "rl-btn",
                onClick: () => createCustomTemplateFrom(tpl),
              }, [makeSvg(doc, PLUS_ICON, 13), "复制为新模板"]),
              el(doc, "button", {
                type: "button",
                class: "rl-btn primary",
                text: "保存模板",
                onClick: () => saveCurrentTemplate(),
              }),
              el(doc, "button", {
                type: "button",
                class: isBuiltin ? "rl-btn quiet" : "rl-btn danger",
                text: isBuiltin ? "恢复默认" : "删除模板",
                onClick: () => resetOrDeleteCurrentTemplate(),
              }),
            ]),
          ]),
          el(doc, "div", { class: "rl-form-grid" }, [
            el(doc, "label", { class: "rl-field" }, [
              el(doc, "span", { class: "rl-label", text: "模板名称" }),
              el(doc, "input", {
                type: "text",
                class: "rl-input",
                value: tpl.name,
                "data-rl-focus": "template-name",
                placeholder: "如：规划 → 实现 → 审查",
                onInput: e => {
                  tpl.name = e.target.value;
                  markDirty();
                },
              }),
            ]),
            el(doc, "label", { class: "rl-field" }, [
              el(doc, "span", { class: "rl-label", text: "模板简介" }),
              el(doc, "input", {
                type: "text",
                class: "rl-input",
                value: tpl.description,
                "data-rl-focus": "template-description",
                placeholder: "说明该流程适用的开发场景",
                onInput: e => {
                  tpl.description = e.target.value;
                  markDirty();
                },
              }),
            ]),
          ]),
          el(doc, "div", { class: "rl-section-head", style: "padding-top:6px;border-top:1px solid var(--ekdp-line)" }, [
            el(doc, "div", { class: "rl-stage-tabs" }, [
              ...stages.map((st, idx) => el(doc, "button", {
                type: "button",
                class: `rl-stage-tab${idx === stageIdx ? " is-active" : ""}`,
                text: `${idx + 1}. ${st.name || `步骤 ${idx + 1}`}`,
                onClick: () => {
                  state.selectedStageIndex = idx;
                  notify("builder");
                },
              })),
              el(doc, "button", {
                type: "button",
                class: "rl-btn mini",
                disabled: stages.length >= MAX_STAGES,
                onClick: () => addStageToEditing(),
              }, [makeSvg(doc, PLUS_ICON, 12), `添加步骤 (${stages.length}/${MAX_STAGES})`]),
            ]),
          ]),
          el(doc, "div", { class: "rl-section-head" }, [
            stageEditHeading,
            el(doc, "div", { class: "rl-head-actions" }, [
              el(doc, "button", {
                type: "button",
                class: "rl-btn mini",
                disabled: stageIdx === 0,
                text: "前移",
                onClick: () => moveStageInEditing(stageIdx, -1),
              }),
              el(doc, "button", {
                type: "button",
                class: "rl-btn mini",
                disabled: stageIdx >= stages.length - 1,
                text: "后移",
                onClick: () => moveStageInEditing(stageIdx, 1),
              }),
              el(doc, "button", {
                type: "button",
                class: "rl-btn mini danger",
                disabled: stages.length <= MIN_STAGES,
                text: "删除本步",
                onClick: () => removeStageFromEditing(stageIdx),
              }),
            ]),
          ]),
          el(doc, "div", { class: "rl-form-grid" }, [
            el(doc, "label", { class: "rl-field" }, [
              el(doc, "span", { class: "rl-label", text: "步骤名称" }),
              el(doc, "input", {
                type: "text",
                class: "rl-input",
                value: stage.name,
                "data-rl-focus": `name-${stage.id}`,
                onInput: e => {
                  stage.name = e.target.value;
                  const display = stage.name.trim() || `第 ${stageIdx + 1} 步`;
                  if (selectedNodeTitleEl) selectedNodeTitleEl.textContent = display;
                  stageEditHeading.textContent = `编辑第 ${stageIdx + 1} 步：${display}`;
                  execution.textContent = executionText();
                  markDirty();
                },
              }),
            ]),
            selectStageValue("model", "使用哪个模型", buildModelOptions(modelFor(stage, stageIdx))),
            el(doc, "label", { class: "rl-field" }, [
              el(doc, "span", { class: "rl-label", text: "思考程度" }),
              effortSelect(stage, stageIdx, true),
            ]),
            selectStageValue("target", "执行方式", modeOptions(TARGET_MODES)),
            stage.target === "new_session" ? selectStageValue("handoffMode", "新对话交接模式", modeOptions(HANDOFF_MODES)) : null,
            stageIdx > 0
              ? selectStageValue("gate", ["下一步怎么触发", el(doc, "span", { text: gateMeta(stage.gate).description })],
                modeOptions(GATE_MODES.map(g => ({ ...g, label: `${g.label} — ${g.description}` }))), true)
              : el(doc, "div", { class: "rl-field full" }, [
                  el(doc, "span", { class: "rl-label", text: "下一步怎么触发" }),
                  el(doc, "div", { class: "rl-banner", text: "第 1 步是整个任务的起点，启动后立即开始；第 2–4 步都可以设置自动继续或暂停等你确认。" }),
                ]),
            el(doc, "div", { class: "rl-field full" }, [
              el(doc, "span", { class: "rl-label" }, [
                "发给模型的提示词",
                el(doc, "span", { class: "rl-var-bar" }, PROMPT_VARIABLES.map(v => el(doc, "button", {
                  type: "button",
                  class: "rl-btn mini",
                  title: `${v.hint}（插入 ${v.token}）`,
                  text: `+ ${v.label}`,
                  onClick: () => insertVar(v.token),
                }))),
              ]),
              promptTextarea,
            ]),
            el(doc, "div", { class: "rl-field full" }, [
              el(doc, "span", { class: "rl-label", text: "实际发送效果预览" }),
              previewBox,
            ]),
          ]),
        ]),
      );
    }

    const advancedSection = el(doc, "section", { class: "rl-section" }, advancedChildren);
    const items = [];
    if (!state.guideDismissed) items.push(renderOnboardingGuide(doc, applyExampleAndFocus));
    items.push(workflowSection, launchSection, advancedSection);
    return items;
  }

  return { renderBuilderView };
}

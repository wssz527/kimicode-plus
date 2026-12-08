import { nextId } from "../model/identity.js";
import { STEPS_MIN, STEPS_MAX } from "../model/limits.js";
import { parseTimeout, readTimeoutMs as resolvePoolTimeoutMs, formatTimeout, timeoutRange } from "../model/timeout.js";
import { simulateRules, validateRulePattern } from "../model/rules.js";
import { resolveEffectiveDefaultModel } from "../../../agent-config-src/src/model/models.js";
import { createSvg, createSwitchButton, DECISIONS, displayBasename, el, formatDateTime, ICONS,
  observeHostTheme, SCOPES, truncateText } from "./common.js";
import { errorText } from "../services/config.js";
import { createPreview } from "./preview.js";
import RIGHT_PANEL_CSS from "../styles/profiles.css";

export function createPanel({ ctx, state, panelRenderers, alive, notifyUI, setNotice, cachedDiff, evaluateWorkspace,
  openInspectView, openNewEditor, openEditEditor, captureCurrentConfigToEditor, saveDraftProfile,
  deleteProfile, duplicateProfile, savePromptSetting, saveHistoryToStorage,
  executeProfileApply, retryWithLatestBaseline }) {
  function formatModelLabel(key) {
    if (!key) return "未设置";
    const found = state.modelIndex.get(key);
    return found ? `${found.displayName} (${found.key})` : key;
  }

  function renderProfileChips(doc, profile) {
    const chips = [];
    if (profile.applyDefaultModel) {
      chips.push(el(doc, "span", { class: "pf-chip", title: profile.defaultModel }, [
        el(doc, "span", { class: "pf-chip-label", text: "模型:" }),
        doc.createTextNode(profile.defaultModel || "未选"),
      ]));
    }
    if (profile.applyAgentPool) {
      const count = profile.agentPool?.entries?.length || 0;
      const parts = [count === 0 ? "清空池" : `${count} 个模型`];
      const timeout = resolvePoolTimeoutMs(profile.agentPool);
      if (timeout) parts.push(formatTimeout(timeout));
      else if (profile.agentPool.clearTimeout) parts.push("清除超时");
      if (profile.agentPool?.maxSteps) parts.push(`${profile.agentPool.maxSteps}步`);
      chips.push(el(doc, "span", { class: "pf-chip" }, [
        el(doc, "span", { class: "pf-chip-label", text: "子代理:" }),
        doc.createTextNode(parts.join(" · ")),
      ]));
    }
    if (profile.applyRules) {
      chips.push(el(doc, "span", { class: "pf-chip" }, [
        el(doc, "span", { class: "pf-chip-label", text: "规则:" }),
        doc.createTextNode(`${profile.dangerousCommandGuard ? "防护开" : "防护关"} · ${profile.rules.length} 条`),
      ]));
    }
    return el(doc, "div", { class: "pf-chips" }, chips);
  }

  function renderListView(doc, container) {
    const workspaceCard = el(doc, "div", { class: "pf-card is-sunken" });
    const cwdLine = el(doc, "div", { class: "pf-path-line" }, [
      createSvg(doc, ICONS.folder, 13),
      el(doc, "span", {
        class: "pf-path-text",
        text: state.activeCwd || "未检测到当前会话工作目录",
        title: state.activeCwd || "",
      }),
    ]);

    const statusHead = el(doc, "div", { class: "pf-card-head" }, [
      el(doc, "div", { class: "pf-card-title-group" }, [
        el(doc, "span", { class: "pf-card-title", text: "当前工作区状态" }),
        state.matched
          ? el(doc, "span", {
            class: "pf-pill is-accent",
            text: state.matched.matchType === "exact" ? "精确匹配" : "前缀匹配",
          })
          : el(doc, "span", { class: "pf-pill", text: "无绑定预设" }),
      ]),
    ]);
    workspaceCard.append(statusHead, cwdLine);

    if (state.matched) {
      const mProfile = state.matched.profile;
      const mDiff = state.matchedDiff;
      const statusText = !state.live
        ? `已匹配《${mProfile.name}》（正在读取本机配置…）`
        : mDiff?.hasChanges
          ? `匹配《${mProfile.name}》· ${mDiff.changedCount} 项配置待同步（${mDiff.changedLabels.join("、")}）`
          : `匹配《${mProfile.name}》· 本机配置已与预设一致`;
      workspaceCard.append(
        el(doc, "p", { class: "pf-note", text: statusText }),
        el(doc, "div", { class: "pf-actions" }, [
          el(doc, "button", {
            type: "button",
            class: `pf-btn is-xs${mDiff?.hasChanges ? " is-primary" : ""}`,
            text: mDiff?.hasChanges ? "去套用预设" : "查看预设",
            onClick: () => openInspectView(mProfile.id, mDiff?.hasChanges ? "apply" : "diff"),
          }),
          el(doc, "button", {
            type: "button",
            class: "pf-btn is-xs",
            text: "查看差异",
            onClick: () => openInspectView(mProfile.id, "diff"),
          }),
        ]),
      );
    }

    workspaceCard.append(
      createSwitchButton(doc, ctx.ui?.kit, {
        checked: state.settings.autoPrompt,
        label: "切项目自动提示",
        description: "切换项目或新建会话命中预设且与本机配置存在差异时，在右上角弹出轻提示。",
        disabled: state.settingsSaving,
        onChange: next => void savePromptSetting(next),
      }),
    );

    container.append(workspaceCard);

    if (state.liveError) {
      container.append(
        el(doc, "div", { class: "pf-banner is-danger", role: "alert" }, [
          el(doc, "div", { class: "pf-banner-head" }, [
            el(doc, "span", { text: "读取本机当前配置失败" }),
            el(doc, "button", {
              type: "button",
              class: "pf-btn is-xs",
              text: "重试",
              onClick: () => void evaluateWorkspace({ refreshLive: true, silent: false }),
            }),
          ]),
          el(doc, "p", { class: "pf-banner-msg", text: state.liveError }),
        ]),
      );
    }

    if (state.profiles.length === 0) {
      container.append(
        el(doc, "div", { class: "pf-empty" }, [
          el(doc, "p", { class: "pf-empty-title", text: "还没有项目配置方案" }),
          el(doc, "p", {
            class: "pf-empty-desc",
            text: "按项目文件夹记住各自常用的模型、子助手顺序和权限规则。切到对应项目时会自动提示，点一下就能切换。",
          }),
          el(doc, "div", { class: "pf-actions" }, [
            el(doc, "button", {
              type: "button",
              class: "pf-btn is-primary",
              disabled: state.capturing,
              onClick: () => void captureCurrentConfigToEditor(),
            }, [createSvg(doc, ICONS.camera, 13), doc.createTextNode(state.capturing ? "读取中…" : "把当前设置存为方案")]),
            el(doc, "button", {
              type: "button",
              class: "pf-btn",
              onClick: () => openNewEditor(),
            }, [createSvg(doc, ICONS.plus, 13), doc.createTextNode("手动新建")]),
          ]),
        ]),
      );
    } else {
      for (const profile of state.profiles) {
        const isCurrentMatch = state.matched?.profile?.id === profile.id;
        const diff = state.previewSnapshot?.profileId === profile.id
          ? state.previewSnapshot.diff
          : (typeof cachedDiff === "function" ? cachedDiff(profile, state.live) : null);
        const confirmingDelete = state.confirmDeleteId === profile.id;

        const badges = [];
        if (isCurrentMatch) {
          badges.push(el(doc, "span", { class: "pf-pill is-accent", text: "当前匹配" }));
        }
        if (diff) {
          if (diff.hasChanges) {
            badges.push(el(doc, "span", { class: "pf-pill is-warn", text: `${diff.changedCount} 项差异` }));
          } else {
            badges.push(el(doc, "span", { class: "pf-pill is-ok", text: "已一致" }));
          }
        }

        const card = el(doc, "div", { class: `pf-card${isCurrentMatch ? " is-matched" : ""}` }, [
          el(doc, "div", { class: "pf-card-head" }, [
            el(doc, "div", { class: "pf-card-title-group" }, [
              el(doc, "h4", { class: "pf-card-title", text: profile.name || "未命名预设" }),
              ...badges,
            ]),
            el(doc, "span", {
              class: "pf-pill",
              text: profile.matchMode === "exact" ? "精确目录" : "目录及子目录",
            }),
          ]),
          el(doc, "div", { class: "pf-path-line" }, [
            createSvg(doc, ICONS.folder, 12),
            el(doc, "span", { class: "pf-path-text", text: profile.directory || "未绑定目录", title: profile.directory }),
          ]),
          profile.note ? el(doc, "p", { class: "pf-note", text: profile.note }) : null,
          renderProfileChips(doc, profile),
        ]);

        if (confirmingDelete) {
          card.append(
            el(doc, "div", { class: "pf-actions" }, [
              el(doc, "span", { class: "pf-error-text", text: "确认删除该预设？" }),
              el(doc, "span", { class: "pf-spacer" }),
              el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs is-danger",
                text: "确认删除",
                onClick: () => void deleteProfile(profile.id),
              }),
              el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs",
                text: "取消",
                onClick: () => {
                  state.confirmDeleteId = null;
                  notifyUI();
                },
              }),
            ]),
          );
        } else {
          card.append(
            el(doc, "div", { class: "pf-actions" }, [
              el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs is-primary",
                text: "立即套用",
                onClick: () => openInspectView(profile.id, "apply"),
              }),
              el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs",
                text: "查看差异",
                onClick: () => openInspectView(profile.id, "diff"),
              }),
              el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs",
                text: "编辑",
                onClick: () => openEditEditor(profile.id),
              }),
              el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs is-ghost",
                text: "复制",
                onClick: () => void duplicateProfile(profile.id),
              }),
              el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs is-ghost-danger",
                text: "删除",
                onClick: () => {
                  state.confirmDeleteId = profile.id;
                  notifyUI();
                },
              }),
            ]),
          );
        }

        container.append(card);
      }
    }

    const historyDetails = el(doc, "details", { class: "pf-details" }, [
      el(doc, "summary", {}, [
        el(doc, "span", { text: `最近套用记录 (${state.history.length})` }),
        el(doc, "span", { class: "pf-hint", text: "展开查看" }),
      ]),
    ]);
    const historyBody = el(doc, "div", { class: "pf-details-body" });
    if (state.history.length === 0) {
      historyBody.append(el(doc, "p", { class: "pf-note", text: "尚未执行过预设套用。" }));
    } else {
      for (const item of state.history) {
        const tone = item.status === "ok"
          ? "is-ok"
          : (item.status === "partial" ? "is-warn" : "is-danger");
        const statusLabel = item.status === "ok"
          ? "全部成功"
          : (item.status === "conflict" ? "版本冲突 (409)" : (item.status === "partial" ? "部分成功" : "执行失败"));
        const row = el(doc, "div", { class: "pf-history-item" }, [
          el(doc, "div", { class: "pf-history-top" }, [
            el(doc, "strong", { text: item.profileName }),
            el(doc, "span", { class: `pf-pill ${tone}`, text: statusLabel }),
          ]),
          el(doc, "div", { class: "pf-hint", text: `${formatDateTime(item.at)}${item.directory ? ` · ${displayBasename(item.directory)}` : ""}` }),
        ]);
        if (Array.isArray(item.steps)) {
          for (const step of item.steps) {
            row.append(el(doc, "div", { class: "pf-hint", text: `· ${step.label}：${step.detail}` }));
          }
        }
        historyBody.append(row);
      }
      historyBody.append(
        el(doc, "div", { class: "pf-actions" }, [
          el(doc, "button", {
            type: "button",
            class: "pf-btn is-xs is-ghost",
            text: "清空记录",
            onClick: () => {
              state.history = [];
              void saveHistoryToStorage();
              notifyUI();
            },
          }),
        ]),
      );
    }
    historyDetails.append(historyBody);
    container.append(historyDetails);
  }

  function paintOptions(doc, select, options, value, placeholder) {
    if (!select.isConnected) return;
    const nodes = [el(doc, "option", { value: "", text: placeholder })];
    if (value && !state.modelIndex.has(value)) nodes.push(el(doc, "option", { value, text: `${value}（模型缺失）` }));
    for (const option of options) nodes.push(el(doc, "option", { value: option.key, text: option.label }));
    select.replaceChildren(...nodes);
    select.value = value;
  }

  function renderEditorView(doc, container, footer, observers) {
    const draft = state.draft;
    if (!draft) {
      state.view = "list";
      renderListView(doc, container);
      return;
    }

    const titleMap = {
      new: "新建工作区预设",
      edit: "编辑工作区预设",
      capture: "保存当前配置为预设",
    };

    container.append(
      el(doc, "div", { class: "pf-card-head" }, [
        el(doc, "button", {
          type: "button",
          class: "pf-btn is-xs is-ghost",
          onClick: () => {
            state.view = "list";
            state.draft = null;
            state.draftErrors = [];
            notifyUI();
          },
        }, [createSvg(doc, ICONS.back, 13), doc.createTextNode("返回列表")]),
        el(doc, "span", { class: "pf-card-title", text: titleMap[state.editorSource] || "编辑预设" }),
        el(doc, "button", {
          type: "button",
          class: "pf-btn is-xs",
          disabled: state.capturing,
          text: state.capturing ? "采集中…" : "重新采集",
          onClick: () => void captureCurrentConfigToEditor({ preserveIdentity: Boolean(state.editingId) }),
        }),
      ]),
    );

    if (state.draftErrors.length > 0) {
      container.append(
        el(doc, "div", { class: "pf-banner is-danger", role: "alert" }, [
          el(doc, "div", { class: "pf-banner-head", text: "保存前请修正以下问题" }),
          ...state.draftErrors.map(msg => el(doc, "div", { class: "pf-banner-msg", text: `· ${msg}` })),
        ]),
      );
    }

    // Section 1: Basic info & directory binding
    const basicCard = el(doc, "div", { class: "pf-card" });
    basicCard.append(el(doc, "h4", { class: "pf-card-title", text: "基本信息与目录绑定" }));

    const nameInput = el(doc, "input", {
      type: "text",
      class: "pf-input",
      value: draft.name,
      placeholder: "例如：Go 后端工程 / 前端 UI 项目",
      "aria-label": "预设名称",
      onInput: e => {
        draft.name = e.target.value;
      },
    });
    basicCard.append(el(doc, "div", { class: "pf-field" }, [
      el(doc, "label", { class: "pf-label", text: "预设名称 *" }),
      nameInput,
    ]));

    const noteInput = el(doc, "textarea", {
      class: "pf-textarea",
      placeholder: "可选备注，说明适用场景或注意事项",
      "aria-label": "备注",
      onInput: e => {
        draft.note = e.target.value;
      },
    });
    noteInput.value = draft.note;
    basicCard.append(el(doc, "div", { class: "pf-field" }, [
      el(doc, "label", { class: "pf-label", text: "备注" }),
      noteInput,
    ]));

    const dirInput = el(doc, "input", {
      type: "text",
      class: "pf-input pf-mono",
      value: draft.directory,
      placeholder: "/path/to/project",
      "aria-label": "绑定项目目录",
      onInput: e => {
        draft.directory = e.target.value;
      },
    });
    const dirActions = [
      el(doc, "button", {
        type: "button",
        class: "pf-btn is-xs",
        onClick: async () => {
          if (typeof ctx?.ui?.pickDirectory !== "function") {
            setNotice("warn", "当前宿主暂不支持系统目录选择器，请手动输入目录绝对路径。");
            return;
          }
          try {
            const picked = await ctx.ui.pickDirectory({
              title: "选择预设绑定的项目目录",
              defaultPath: draft.directory || state.activeCwd || undefined,
            });
            if (!alive() || !picked || state.draft !== draft) return;
            draft.directory = picked;
            if (!draft.name.trim()) {
              const base = displayBasename(picked);
              if (base) draft.name = `${base} 预设`;
            }
            notifyUI();
          } catch (err) {
            if (alive()) setNotice("danger", `选择目录失败：${errorText(err)}`);
          }
        },
      }, [createSvg(doc, ICONS.folder, 12), doc.createTextNode("选择目录")]),
    ];
    if (state.activeCwd) {
      dirActions.push(
        el(doc, "button", {
          type: "button",
          class: "pf-btn is-xs",
          text: "填入当前会话目录",
          title: state.activeCwd,
          onClick: () => {
            draft.directory = state.activeCwd;
            if (!draft.name.trim()) {
              const base = displayBasename(state.activeCwd);
              if (base) draft.name = `${base} 预设`;
            }
            notifyUI();
          },
        }),
      );
    }
    basicCard.append(el(doc, "div", { class: "pf-field" }, [
      el(doc, "label", { class: "pf-label", text: "绑定项目目录（绝对路径）*" }),
      dirInput,
      el(doc, "div", { class: "pf-actions" }, dirActions),
    ]));

    const modeSelect = el(doc, "select", {
      class: "pf-select",
      "aria-label": "目录匹配模式",
      onChange: e => {
        draft.matchMode = e.target.value === "exact" ? "exact" : "prefix";
      },
    }, [
      el(doc, "option", { value: "prefix", text: "目录及子目录（prefix，最长前缀优先）" }),
      el(doc, "option", { value: "exact", text: "仅精确匹配该目录（exact，最高优先级）" }),
    ]);
    modeSelect.value = draft.matchMode;
    basicCard.append(el(doc, "div", { class: "pf-field" }, [
      el(doc, "label", { class: "pf-label", text: "匹配方式" }),
      modeSelect,
    ]));

    container.append(basicCard);

    // Section 2: Default Model
    const dmCard = el(doc, "div", { class: "pf-card" });
    dmCard.append(createSwitchButton(doc, ctx.ui?.kit, {
      checked: draft.applyDefaultModel,
      label: "套用默认模型",
      description: "切到这个项目时，同步切换默认主模型。",
      onChange: checked => {
        draft.applyDefaultModel = checked;
        if (checked && !draft.defaultModel) {
          draft.defaultModel = state.live?.defaultModel || state.models[0]?.key || "";
        }
        notifyUI();
      },
    }));

    if (draft.applyDefaultModel) {
      if (state.models.length > 0) {
        const opts = [el(doc, "option", { value: "", text: "请选择默认模型" })];
        const known = state.modelIndex.has(draft.defaultModel);
        if (draft.defaultModel && !known) {
          opts.push(el(doc, "option", {
            value: draft.defaultModel,
            text: `${draft.defaultModel}（当前模型目录未列出）`,
          }));
        }
        for (const m of state.models) {
          opts.push(el(doc, "option", { value: m.key, text: m.label }));
        }
        const dmSelect = el(doc, "select", {
          class: "pf-select",
          "aria-label": "默认模型",
          onChange: e => {
            draft.defaultModel = e.target.value;
          },
        }, opts);
        const updateChoices = () => paintOptions(doc, dmSelect, state.models, draft.defaultModel, "请选择默认模型");
        observers.add(updateChoices);
        dmSelect.value = draft.defaultModel;
        dmCard.append(el(doc, "div", { class: "pf-field" }, [
          el(doc, "label", { class: "pf-label", text: "目标默认模型" }),
          dmSelect,
        ]));
      } else {
        const dmInput = el(doc, "input", {
          type: "text",
          class: "pf-input pf-mono",
          value: draft.defaultModel,
          placeholder: "provider/model",
          "aria-label": "默认模型标识",
          onInput: e => {
            draft.defaultModel = e.target.value;
          },
        });
        dmCard.append(el(doc, "div", { class: "pf-field" }, [
          el(doc, "label", { class: "pf-label", text: "目标默认模型（模型目录未加载，可手填）" }),
          dmInput,
          state.modelsError ? el(doc, "span", { class: "pf-hint", text: `目录读取提示：${state.modelsError}` }) : null,
        ]));
      }
    }
    container.append(dmCard);

    // Section 3: Agent Pool
    const poolCard = el(doc, "div", { class: "pf-card" });
    poolCard.append(createSwitchButton(doc, ctx.ui?.kit, {
      checked: draft.applyAgentPool,
      label: "套用子助手模型与运行上限",
      description: "同步切换子助手的模型顺序、默认子助手模型和运行上限。",
      onChange: checked => {
        draft.applyAgentPool = checked;
        notifyUI();
      },
    }));

    if (draft.applyAgentPool) {
      const entries = draft.agentPool.entries;
      const effectiveDefault = resolveEffectiveDefaultModel(entries, draft.agentPool.defaultModel);

      poolCard.append(
        el(doc, "div", { class: "pf-card-head" }, [
          el(doc, "span", {
            class: "pf-label",
            text: entries.length === 0 ? "模型池为空（套用时将清空模型池）" : `优先级列表（共 ${entries.length} 个模型）`,
          }),
          el(doc, "div", { class: "pf-actions" }, [
            el(doc, "button", {
              type: "button",
              class: "pf-btn is-xs",
              onClick: () => {
                const used = new Set(entries.map(e => e.key.trim()).filter(Boolean));
                const nextOpt = state.models.find(m => !used.has(m.key));
                entries.push({
                  rowId: nextId("pool"),
                  key: nextOpt ? nextOpt.key : "",
                  desc: "",
                });
                if (!draft.agentPool.defaultModel && nextOpt) {
                  draft.agentPool.defaultModel = nextOpt.key;
                }
                notifyUI();
              },
            }, [createSvg(doc, ICONS.plus, 12), doc.createTextNode("添加模型")]),
            entries.length > 0
              ? el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs is-ghost-danger",
                text: "清空",
                onClick: () => {
                  draft.agentPool.entries = [];
                  draft.agentPool.defaultModel = "";
                  notifyUI();
                },
              })
              : null,
          ]),
        ]),
      );

      if (entries.length > 0) {
        const list = el(doc, "div", { class: "pf-sub-list" });
        entries.forEach((entry, index) => {
          const isDef = Boolean(entry.key.trim()) && entry.key.trim() === effectiveDefault;
          const item = el(doc, "div", { class: "pf-sub-item" });

          const head = el(doc, "div", { class: "pf-sub-item-head" }, [
            el(doc, "div", { class: "pf-card-title-group" }, [
              el(doc, "span", { class: "pf-rank", text: `#${index + 1}` }),
              isDef
                ? el(doc, "span", { class: "pf-pill is-accent", text: "默认子代理" })
                : el(doc, "button", {
                  type: "button",
                  class: "pf-btn is-xs is-ghost",
                  disabled: !entry.key.trim(),
                  text: "设为默认",
                  onClick: () => {
                    draft.agentPool.defaultModel = entry.key.trim();
                    notifyUI();
                  },
                }),
            ]),
            el(doc, "div", { class: "pf-actions" }, [
              el(doc, "button", {
                type: "button",
                class: "pf-icon-btn",
                disabled: index === 0,
                "aria-label": "上移优先级",
                title: "上移",
                onClick: () => {
                  if (index === 0) return;
                  const tmp = entries[index - 1];
                  entries[index - 1] = entries[index];
                  entries[index] = tmp;
                  notifyUI();
                },
              }, [createSvg(doc, ICONS.up, 12)]),
              el(doc, "button", {
                type: "button",
                class: "pf-icon-btn",
                disabled: index === entries.length - 1,
                "aria-label": "下移优先级",
                title: "下移",
                onClick: () => {
                  if (index >= entries.length - 1) return;
                  const tmp = entries[index + 1];
                  entries[index + 1] = entries[index];
                  entries[index] = tmp;
                  notifyUI();
                },
              }, [createSvg(doc, ICONS.down, 12)]),
              el(doc, "button", {
                type: "button",
                class: "pf-icon-btn is-danger",
                "aria-label": "移除模型",
                title: "移除",
                onClick: () => {
                  entries.splice(index, 1);
                  if (draft.agentPool.defaultModel === entry.key.trim()) {
                    draft.agentPool.defaultModel = entries[0]?.key?.trim() || "";
                  }
                  notifyUI();
                },
              }, [createSvg(doc, ICONS.trash, 12)]),
            ]),
          ]);
          item.append(head);

          if (state.models.length > 0) {
            const opts = [el(doc, "option", { value: "", text: "选择模型" })];
            const known = state.modelIndex.has(entry.key);
            if (entry.key && !known) {
              opts.push(el(doc, "option", { value: entry.key, text: `${entry.key}（目录未列出）` }));
            }
            for (const m of state.models) {
              opts.push(el(doc, "option", { value: m.key, text: m.label }));
            }
            const sel = el(doc, "select", {
              class: "pf-select",
              "aria-label": `第 ${index + 1} 位子代理模型`,
              onChange: e => {
                const wasDef = entry.key.trim() && entry.key.trim() === effectiveDefault;
                entry.key = e.target.value;
                if (wasDef) draft.agentPool.defaultModel = entry.key.trim();
                notifyUI();
              },
            }, opts);
            observers.add(() => paintOptions(doc, sel, state.models, entry.key, "选择模型"));
            sel.value = entry.key;
            item.append(sel);
          } else {
            item.append(el(doc, "input", {
              type: "text",
              class: "pf-input pf-mono",
              value: entry.key,
              placeholder: "provider/model",
              "aria-label": `第 ${index + 1} 位子代理模型`,
              onInput: e => {
                entry.key = e.target.value;
              },
            }));
          }

          item.append(el(doc, "input", {
            type: "text",
            class: "pf-input",
            value: entry.desc,
            placeholder: "用途说明（例如：代码审查 / 日常实现）",
            "aria-label": "模型用途说明",
            onInput: e => {
              entry.desc = e.target.value;
            },
          }));

          list.append(item);
        });
        poolCard.append(list);
      }

      const timeoutHintEl = el(doc, "span", { class: "pf-hint" });
      const updateTimeoutHint = () => {
        const parsed = parseTimeout(draft.agentPool.timeoutText);
        const clear = draft.agentPool.clearTimeout || draft.agentPool.timeoutTextAtOpen;
        timeoutHintEl.textContent = parsed.error ?? (parsed.value
          ? `将设为 ${formatTimeout(parsed.value)}（${parsed.value} 毫秒）。`
          : clear ? "套用时将清除当前超时设置。" : "留空时保留当前超时设置。");
      };
      updateTimeoutHint();
      const timeoutInput = el(doc, "input", {
        type: "text", class: "pf-input", value: draft.agentPool.timeoutText,
        placeholder: "例如 1.5s 或 1501ms", "aria-label": "子代理超时",
        onInput: e => { draft.agentPool.timeoutText = e.target.value; updateTimeoutHint(); },
      });
      const timeoutRangeHint = el(doc, "span", { class: "pf-hint", text: timeoutRange });

      const stepsInput = el(doc, "input", {
        type: "number",
        class: "pf-input",
        min: String(STEPS_MIN),
        max: String(STEPS_MAX),
        step: "1",
        value: draft.agentPool.maxStepsText,
        placeholder: "如 200（留空不改）",
        "aria-label": "单轮最大步数",
        onInput: e => {
          draft.agentPool.maxStepsText = e.target.value;
        },
      });

      poolCard.append(el(doc, "div", { class: "pf-grid-2" }, [
        el(doc, "div", { class: "pf-field" }, [
          el(doc, "label", { class: "pf-label", text: "子代理超时（秒）" }),
          timeoutInput, timeoutRangeHint,
          timeoutHintEl,
        ]),
        el(doc, "div", { class: "pf-field" }, [
          el(doc, "label", { class: "pf-label", text: "单轮最大步数" }),
          stepsInput,
          el(doc, "span", { class: "pf-hint", text: `范围 ${STEPS_MIN}–${STEPS_MAX} 步，留空不改。` }),
        ]),
      ]));
    }
    container.append(poolCard);

    // Section 4: Permission Rules
    const rulesCard = el(doc, "div", { class: "pf-card" });
    rulesCard.append(createSwitchButton(doc, ctx.ui?.kit, {
      checked: draft.applyRules,
      label: "套用工具权限与危险命令拦截",
      description: "同步切换工具权限和危险命令拦截。",
      onChange: checked => {
        draft.applyRules = checked;
        notifyUI();
      },
    }));

    if (draft.applyRules) {
      rulesCard.append(createSwitchButton(doc, ctx.ui?.kit, {
        checked: draft.dangerousCommandGuard,
        label: "启用危险命令防护",
        description: "对高危 Shell 命令先拦截询问，不静默放行。",
        onChange: checked => {
          draft.dangerousCommandGuard = checked;
          notifyUI();
        },
      }));

      rulesCard.append(el(doc, "div", { class: "pf-card-head" }, [
        el(doc, "span", { class: "pf-label", text: `权限规则列表（${draft.rules.length} 条）` }),
        el(doc, "button", {
          type: "button",
          class: "pf-btn is-xs",
          onClick: () => {
            draft.rules.push({
              rowId: nextId("rule"),
              decision: "ask",
              scope: "project",
              pattern: "",
              reason: "",
              rest: {},
            });
            notifyUI();
          },
        }, [createSvg(doc, ICONS.plus, 12), doc.createTextNode("添加规则")]),
      ]));

      const simulationMessage = el(doc, "p", { class: "pf-hint", role: "status" });
      const simulationRows = [];
      function updateSimulation() {
        const match = simulateRules(draft.rules, state.ruleSimulation);
        simulationRows.forEach((row, index) => row.classList.toggle("is-rule-match", match?.index === index));
        simulationMessage.textContent = !match ? "从上往下，先匹配的规则生效。" : match.error
          ? `第 ${match.error.position + 1} 个字符：${match.error.message}` : match.index < 0
            ? "未命中，交由宿主权限流程。" : `命中第 ${match.index + 1} 条 · ${ { allow: "放行", ask: "确认", deny: "拦截" }[match.decision] }`;
      }
      if (draft.rules.length === 0) {
        rulesCard.append(el(doc, "p", { class: "pf-hint", text: "规则列表为空（套用时将清空自定义规则，仅保留防护开关设置）。" }));
      } else {
        const rulesList = el(doc, "div", { class: "pf-sub-list" });
        draft.rules.forEach((rule, idx) => {
          const row = el(doc, "div", { class: "pf-sub-item" });

          simulationRows.push(row);
          const decSelect = el(doc, "select", {
            class: "pf-select",
            "aria-label": `规则 ${idx + 1} 决策`,
            onChange: e => {
              rule.decision = e.target.value;
              updateSimulation();
            },
          }, DECISIONS.map(d => el(doc, "option", { value: d.value, text: d.label })));
          decSelect.value = rule.decision;

          const scopeSelect = el(doc, "select", {
            class: "pf-select",
            "aria-label": `规则 ${idx + 1} 作用域`,
            onChange: e => {
              rule.scope = e.target.value;
              updateSimulation();
            },
          }, SCOPES.map(s => el(doc, "option", { value: s.value, text: s.label })));
          scopeSelect.value = rule.scope;

          const topControls = el(doc, "div", { class: "pf-input-row" }, [
            decSelect,
            scopeSelect,
            ...[[-1, "上移"], [1, "下移"]].map(([offset, label]) => {
              const button = el(doc, "button", { type: "button", class: "pf-btn is-xs", text: label,
                "aria-label": `${label}规则 ${idx + 1}`, disabled: !draft.rules[idx + offset],
                onClick: () => {
                  const other = idx + offset;
                  [draft.rules[idx], draft.rules[other]] = [draft.rules[other], draft.rules[idx]];
                  state.ruleFocus = { row: rule.rowId, offset: draft.rules[other + offset] ? offset : -offset };
                  notifyUI();
                },
              });
              if (state.ruleFocus?.row === rule.rowId && state.ruleFocus.offset === offset) {
                state.ruleFocus = null;
                queueMicrotask(() => { if (button.isConnected) button.focus(); });
              }
              return button;
            }),
            el(doc, "button", {
              type: "button",
              class: "pf-icon-btn is-danger",
              "aria-label": "删除规则",
              title: "删除规则",
              onClick: () => {
                draft.rules.splice(idx, 1);
                notifyUI();
              },
            }, [createSvg(doc, ICONS.trash, 12)]),
          ]);

          const patternErrEl = el(doc, "span", { class: "pf-error-text" });
          const syncPatternErr = () => {
            const issue = rule.pattern.trim() ? validateRulePattern(rule.pattern) : "";
            patternErrEl.textContent = issue || "";
            patternErrEl.style.display = issue ? "" : "none";
          };
          syncPatternErr();

          const patternInput = el(doc, "input", {
            type: "text",
            class: "pf-input pf-mono",
            value: rule.pattern,
            placeholder: "工具名或匹配式，如 Shell(git push*)",
            "aria-label": `规则 ${idx + 1} 匹配模式`,
            onInput: e => {
              rule.pattern = e.target.value;
              syncPatternErr();
              updateSimulation();
            },
          });

          const reasonInput = el(doc, "input", {
            type: "text",
            class: "pf-input",
            value: rule.reason,
            placeholder: "原因说明（可选）",
            "aria-label": `规则 ${idx + 1} 原因`,
            onInput: e => {
              rule.reason = e.target.value;
            },
          });

          row.append(topControls, patternInput, patternErrEl, reasonInput);
          rulesList.append(row);
        });
        rulesCard.append(rulesList);
      }
      rulesCard.append(el(doc, "label", { class: "pf-field" }, [
        el(doc, "span", { class: "pf-label", text: "试一试权限规则" }),
        el(doc, "input", { type: "text", class: "pf-input", value: state.ruleSimulation || "",
          placeholder: "例如 write(src/index.js)", "aria-label": "模拟命令或工具调用",
          onInput: event => { state.ruleSimulation = event.target.value; updateSimulation(); },
        }),
        simulationMessage,
      ]));
      updateSimulation();
    }
    container.append(rulesCard);

    footer.append(
      el(doc, "button", {
        type: "button",
        class: "pf-btn",
        text: "取消",
        onClick: () => {
          state.view = "list";
          state.draft = null;
          state.draftErrors = [];
          notifyUI();
        },
      }),
      el(doc, "button", {
        type: "button",
        class: "pf-btn is-primary",
        text: state.editingId ? "保存修改" : "保存预设",
        "data-pf-save": "true",
        disabled: state.savingDraft === draft,
        onClick: () => void saveDraftProfile(),
      }),
    );
  }

  const { renderInspectView } = createPreview({
    state, renderListView, formatModelLabel, notifyUI, evaluateWorkspace,
    executeProfileApply, retryWithLatestBaseline, openEditEditor,
  });

  function renderRightPanel(container) {
    const doc = container.ownerDocument || document;
    const host = doc.createElement("div");
    host.setAttribute("data-ekdp-profiles-panel", "true");
    host.style.display = "flex";
    host.style.flexDirection = "column";
    host.style.flex = "1 1 auto";
    host.style.minHeight = "0";
    host.style.height = "100%";

    host.classList.add("ekdp-profiles-panel");
    const style = doc.createElement("style");
    style.textContent = RIGHT_PANEL_CSS;

    const shell = doc.createElement("div");
    shell.className = "pf-shell ekdp-p-root";
    const head = doc.createElement("header");
    head.className = "pf-head";
    const scroll = doc.createElement("div");
    scroll.className = "pf-scroll";
    const footer = doc.createElement("footer");
    footer.className = "pf-footer";

    const noticeHost = el(doc, "div", { class: "pf-notice-host" });
    shell.append(head, noticeHost, scroll, footer);
    host.append(style, shell);
    container.append(host);

    const stopTheme = observeHostTheme(ctx, host);

    const modelObservers = new Set();
    const refreshChoices = () => { for (const update of modelObservers) update(); };
    state.modelChoiceObservers.add(refreshChoices);
    let renderedView;
    let renderedDraft;
    let historyOpen = false;
    function clearRenderedControls() {
      for (const control of scroll.querySelectorAll("[data-pf-kit-switch]")) control.dispose?.();
      modelObservers.clear();
    }
    function draw(reason) {
      if (!alive()) return;
      if (reason === "notice" || reason === undefined) paintNotice();
      if (reason === "notice") return;
      if (reason === "background" && state.view === "edit" && renderedView === "edit" && renderedDraft === state.draft) {
        const save = footer.querySelector("[data-pf-save]");
        if (save) save.disabled = state.savingDraft === state.draft;
        return;
      }
      clearRenderedControls();
      const scrollTop = renderedView === state.view ? scroll.scrollTop : 0;
      const oldHistory = scroll.querySelector(".pf-details");
      if (oldHistory) historyOpen = oldHistory.open;
      renderedView = state.view;
      renderedDraft = state.draft;

      const subText = state.activeCwd
        ? `当前：${displayBasename(state.activeCwd)}`
        : `${state.profiles.length} 个项目方案`;

      const headLeft = el(doc, "div", { class: "pf-head-left" }, [
        el(doc, "span", { class: "pf-head-icon" }, [createSvg(doc, ICONS.layers, 16)]),
        el(doc, "div", { class: "pf-title-wrap" }, [
          el(doc, "h3", { class: "pf-title", text: "项目配置方案" }),
          el(doc, "span", { class: "pf-sub", text: subText, title: state.activeCwd || "" }),
          el(doc, "p", { class: "pf-hint", text: "把这套模型和权限存给这个项目，下次打开可一键恢复。" }),
        ]),
      ]);

      const headActions = el(doc, "div", { class: "pf-head-actions" }, [
        el(doc, "button", {
          type: "button",
          class: "pf-icon-btn",
          title: "刷新当前项目与本机设置",
          "aria-label": "刷新当前项目与本机设置",
          disabled: state.liveLoading,
          onClick: () => void evaluateWorkspace({ refreshLive: true, silent: false }),
        }, [createSvg(doc, ICONS.refresh, 13)]),
        state.view === "list"
          ? el(doc, "button", {
            type: "button",
            class: "pf-btn is-xs",
            disabled: state.capturing,
            title: "把当前设置存为新方案",
            onClick: () => void captureCurrentConfigToEditor(),
          }, [createSvg(doc, ICONS.camera, 12), doc.createTextNode(state.capturing ? "读取中…" : "存当前设置")])
          : null,
        state.view === "list"
          ? el(doc, "button", {
            type: "button",
            class: "pf-btn is-xs is-primary",
            onClick: () => openNewEditor(),
          }, [createSvg(doc, ICONS.plus, 12), doc.createTextNode("新建")])
          : null,
      ]);

      head.replaceChildren(headLeft, headActions);
      scroll.replaceChildren();
      footer.replaceChildren();

      if (state.view === "edit") {
        renderEditorView(doc, scroll, footer, modelObservers);
      } else if (state.view === "inspect") {
        renderInspectView(doc, scroll, footer);
      } else {
        renderListView(doc, scroll);
      }

      footer.style.display = footer.childNodes.length > 0 ? "" : "none";
      const history = scroll.querySelector(".pf-details");
      if (history) history.open = historyOpen;
      scroll.scrollTop = scrollTop;
    }

    function paintNotice() {
      noticeHost.replaceChildren();
      if (state.notice) {
        const toneClass = state.notice.tone === "ok"
          ? "is-ok"
          : (state.notice.tone === "warn" ? "is-warn" : "is-danger");
        noticeHost.append(
          el(doc, "div", { class: `pf-banner ${toneClass}`, role: state.notice.tone === "danger" ? "alert" : "status" }, [
            el(doc, "div", { class: "pf-banner-head" }, [
              el(doc, "span", { text: state.notice.text }),
              el(doc, "button", {
                type: "button",
                class: "pf-icon-btn",
                "aria-label": "关闭提示",
                onClick: () => {
                  state.notice = null;
                  notifyUI("notice");
                },
              }, [createSvg(doc, ICONS.close, 12)]),
            ]),
          ]),
        );
      }

    }

    panelRenderers.add(draw);
    draw();

    return () => {
      clearRenderedControls();
      panelRenderers.delete(draw);
      state.modelChoiceObservers.delete(refreshChoices);
      stopTheme();
      host.remove();
    };
  }

  return { renderRightPanel };
}

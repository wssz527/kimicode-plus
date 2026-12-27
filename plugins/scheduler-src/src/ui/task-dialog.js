import DIALOG_CSS from '../styles/dialog.css';
import { createWorkspaceCheck, requiresWorkspaceConfirmation, workspaceRiskKey } from '../services/workspace.js';
import { SCHEDULER_ICON, READONLY_TEMPLATES, PERMISSION_MODES, getPermissionMode, requiresWorkspaceProtection, PROMPT_VARIABLES, WEEKDAY_ITEMS, SCHEDULE_TABS, LEGACY_SCHEDULE_LABELS, QUICK_TIMES, QUICK_MULTI_TIMES,
  INTERVAL_PRESETS, formatModelOptionLabel, effortOptionsForModel, previewPromptTemplate, localDateOffset, normalizeClock, parseTimesList,
  resolveDefaultCwd, formatSchedulePreview, defaultDraft, switchScheduleKind, buildScheduleRule } from '../model/schedule-rule.js';
import { estimateNextRun } from '../model/next-run.js';
import { FOLDER_ICON, formatDateTime, el, makeSvg, bindTheme } from './dom.js';

export function createTaskDialog({ ctx, state, isDisposed, refreshSessions, refreshModels, refreshAll }) {
  let dialogEl = null;
  let dialogStyleEl = null;
  let dialogCleanup;

  function closeDialog() {
    const dialog = dialogEl;
    if (!dialog) return;
    dialogEl = null;
    dialog.removeEventListener?.("close", closeDialog);
    dialogCleanup?.();
    dialogCleanup = undefined;
    if (dialog.open) dialog.close?.();
    dialog.remove();
  }

  function ensureDialogStyle() {
    if (dialogStyleEl && dialogStyleEl.isConnected) return;
    dialogStyleEl = document.createElement("style");
    dialogStyleEl.dataset.ekdSchedDialog = "1";
    dialogStyleEl.textContent = DIALOG_CSS;
    document.head.append(dialogStyleEl);
  }

  function openTaskDialog(prefill = {}, options = {}) {
    if (isDisposed()) return;
    closeDialog();
    ensureDialogStyle();
    const doc = document;
    const draft = defaultDraft(prefill);
    const activeSessionId = ctx.sessions?.activeId?.() || ctx.activeSessionId?.() || state.rightPanelSessionId || "";
    if (!draft.cwd) {
      draft.cwd = resolveDefaultCwd(prefill.cwd, state.sessions, draft.sessionId, activeSessionId);
    }
    let busy = false;
    let pickingDir = false;
    let dirPickerUnavailable = false;
    let dirPickerHint = "";
    let pendingTime = "12:00";
    let errorMsg = "";
    let refreshYoloRegion;
    let refreshDialogCatalog;
    let confirmedWorkspace = null;
    let cwdEditRevision = 0;
    let catalogPending = true;
    let pendingFocusYoloRisk = Boolean(options?.focusYoloRisk);
    const request = (...args) => ctx.core.request(...args);
    const workspace = createWorkspaceCheck(request, () => {
      if (isMounted()) refreshYoloRegion?.();
    });
    const isMounted = () => !isDisposed() && dialogEl === dialog && dialog.isConnected;
    function effectiveYoloCwd() {
      if (draft.mode === "bound_session") {
        return String(state.sessions.find(s => s.id === draft.sessionId)?.cwd || draft.cwd || "").trim();
      }
      return String(draft.cwd || "").trim();
    }
    function clearWorkspaceConfirmation() {
      confirmedWorkspace = null;
      draft.confirmDirtyYolo = false;
    }
    function currentConfirmationScope() {
      return {
        permissionMode: draft.permissionMode,
        mode: draft.mode,
        sessionId: draft.mode === "bound_session" ? draft.sessionId : "",
        cwd: effectiveYoloCwd(),
      };
    }
    function isWorkspaceConfirmed(scope, status) {
      if (!confirmedWorkspace || !requiresWorkspaceProtection(scope.permissionMode) || !status) return false;
      return confirmedWorkspace.permissionMode === scope.permissionMode
        && confirmedWorkspace.mode === scope.mode
        && confirmedWorkspace.sessionId === scope.sessionId
        && confirmedWorkspace.cwd === scope.cwd
        && confirmedWorkspace.risk === workspaceRiskKey(status);
    }
    function scheduleGitCheck(immediate = false) {
      const scope = currentConfirmationScope();
      if (
        confirmedWorkspace
        && (
          confirmedWorkspace.permissionMode !== scope.permissionMode
          || confirmedWorkspace.mode !== scope.mode
          || confirmedWorkspace.sessionId !== scope.sessionId
          || confirmedWorkspace.cwd !== scope.cwd
        )
      ) {
        clearWorkspaceConfirmation();
      }
      workspace.schedule(requiresWorkspaceProtection(scope.permissionMode) ? scope.cwd : null, immediate ? 0 : 320);
    }

    const dialog = doc.createElement("dialog");
    let dialogBody = null;
    dialog.className = "ekd-sched-dialog";
    dialog.setAttribute("aria-label", draft.id ? "编辑定时任务" : "新建定时任务");

    function createTimePicker(value, onChange) {
      const normalized = normalizeClock(value, "09:00");
      const [initH, initM] = normalized.split(":");
      const hourOptions = [];
      for (let h = 0; h < 24; h += 1) {
        const str = String(h).padStart(2, "0");
        hourOptions.push(el(doc, "option", { value: str, text: str }));
      }
      const minuteOptions = [];
      for (let m = 0; m < 60; m += 1) {
        const str = String(m).padStart(2, "0");
        minuteOptions.push(el(doc, "option", { value: str, text: str }));
      }
      const hourSel = el(doc, "select", {
        class: "ekd-sd-time-seg",
        "aria-label": "小时",
      }, hourOptions);
      hourSel.value = initH;
      const minSel = el(doc, "select", {
        class: "ekd-sd-time-seg",
        "aria-label": "分钟",
      }, minuteOptions);
      minSel.value = initM;
      const emit = () => onChange(`${hourSel.value}:${minSel.value}`);
      hourSel.addEventListener("change", emit);
      minSel.addEventListener("change", emit);
      return el(doc, "div", { class: "ekd-sd-time-picker" }, [
        hourSel,
        el(doc, "span", { class: "ekd-sd-time-colon", text: ":" }),
        minSel,
      ]);
    }

    function createWeekdayPicker(options = {}) {
      const allowEmpty = Boolean(options.allowEmpty);
      const selected = new Set(Array.isArray(draft.weekdays) ? draft.weekdays : []);
      const dayButtons = el(doc, "div", { class: "ekd-sd-days", role: "group", "aria-label": "选择星期" }, WEEKDAY_ITEMS.map(wd => {
        const active = selected.has(wd.value);
        return el(doc, "button", {
          type: "button",
          class: "ekd-sd-day-btn",
          text: wd.short,
          title: wd.label,
          "aria-label": wd.label,
          "aria-pressed": active ? "true" : "false",
          onClick: () => {
            draft.weekdaysAutoDefault = false;
            if (active) draft.weekdays = draft.weekdays.filter(v => v !== wd.value);
            else draft.weekdays = [...draft.weekdays, wd.value];
            renderDialog();
          },
        });
      }));

      const quickBtns = [
        el(doc, "button", {
          type: "button",
          class: "ekd-sd-mini-btn",
          text: "工作日",
          onClick: () => {
            draft.weekdaysAutoDefault = false;
            draft.weekdays = [1, 2, 3, 4, 5];
            renderDialog();
          },
        }),
        el(doc, "button", {
          type: "button",
          class: "ekd-sd-mini-btn",
          text: "周末",
          onClick: () => {
            draft.weekdaysAutoDefault = false;
            draft.weekdays = [0, 6];
            renderDialog();
          },
        }),
        el(doc, "button", {
          type: "button",
          class: "ekd-sd-mini-btn",
          text: allowEmpty ? "不限（每天）" : "全选",
          onClick: () => {
            draft.weekdaysAutoDefault = false;
            draft.weekdays = allowEmpty ? [] : [1, 2, 3, 4, 5, 6, 0];
            renderDialog();
          },
        }),
      ];

      return el(doc, "div", { class: "ekd-sd-day-row" }, [
        dayButtons,
        el(doc, "div", { class: "ekd-sd-chips" }, quickBtns),
      ]);
    }

    // 每个可聚焦控件带一个稳定键；重建时按它恢复焦点与光标，用户输入路径
    // 或改时间后不会因为整块 replaceChildren 而丢焦点。
    const focusKey = (node) => (node && node.getAttribute ? node.getAttribute("data-ekd-focus") : "") || "";
    function captureFocus(bodyEl) {
      const active = doc.activeElement;
      const key = focusKey(active);
      const scrollTop = bodyEl ? bodyEl.scrollTop : 0;
      if (!key) return { key: "", scrollTop, start: null, end: null };
      let start = null;
      let end = null;
      try {
        if (typeof active.selectionStart === "number") {
          start = active.selectionStart;
          end = active.selectionEnd;
        }
      } catch (error) {
        start = null;
      }
      return { key, scrollTop, start, end };
    }
    function restoreFocus(bodyEl, saved) {
      if (!bodyEl) return;
      if (saved.scrollTop) bodyEl.scrollTop = saved.scrollTop;
      if (!saved.key) return;
      const target = bodyEl.querySelector(`[data-ekd-focus="${saved.key}"]`);
      if (!target || typeof target.focus !== "function") return;
      target.focus({ preventScroll: true });
      if (saved.start != null && typeof target.setSelectionRange === "function") {
        try { target.setSelectionRange(saved.start, saved.end ?? saved.start); } catch (error) {}
      }
    }

    function renderDialog() {
      const selectedModel = state.models.find(m => m.id === draft.model) || null;
      const modelsReady = !catalogPending && !state.loadingModels && state.models.length > 0;
      const efforts = effortOptionsForModel(selectedModel);
      if (modelsReady && selectedModel && draft.effort && !efforts.some(e => e.value === draft.effort)) {
        draft.effort = "";
      }

      const bodyChildren = [];

      if (!draft.id) {
        const tplChips = el(doc, "div", { class: "ekd-sd-chips" }, READONLY_TEMPLATES.map(tpl =>
          el(doc, "button", {
            type: "button",
            class: "ekd-sd-chip",
            text: tpl.label,
            onClick: () => {
              draft.name = tpl.name;
              draft.prompt = tpl.prompt;
              if (draft.permissionMode !== "manual") clearWorkspaceConfirmation();
              draft.permissionMode = "manual";
              renderDialog();
              scheduleGitCheck(true);
            },
          }),
        ));
        bodyChildren.push(el(doc, "div", { class: "ekd-sd-field" }, [
          el(doc, "div", { class: "ekd-sd-label" }, [el(doc, "strong", { text: "只读分析模板" })]),
          tplChips,
        ]));
      }

      bodyChildren.push(el(doc, "div", { class: "ekd-sd-field" }, [
        el(doc, "label", { class: "ekd-sd-label" }, [el(doc, "strong", { text: "任务名称" })]),
        el(doc, "input", {
          type: "text",
          class: "ekd-sd-input",
          placeholder: "例如：每日代码变更摘要",
          "data-ekd-focus": "name",
          value: draft.name,
          onInput: e => { draft.name = e.target.value; },
        }),
      ]));

      const promptPreviewEl = el(doc, "div", {
        class: `ekd-sd-var-preview${draft.prompt.trim() ? "" : " empty"}`,
        "data-ekd-prompt-preview": "true",
        text: draft.prompt.trim()
          ? previewPromptTemplate(draft.prompt, { lastRunAt: draft.lastRunAt, lastRunSummary: draft.lastSummary })
          : "支持插入下方变量；输入提示词后在此实时预览实际发送内容。",
      });
      const updatePromptPreview = () => {
        if (draft.prompt.trim()) {
          promptPreviewEl.className = "ekd-sd-var-preview";
          promptPreviewEl.textContent = previewPromptTemplate(draft.prompt, {
            lastRunAt: draft.lastRunAt,
            lastRunSummary: draft.lastSummary,
          });
        } else {
          promptPreviewEl.className = "ekd-sd-var-preview empty";
          promptPreviewEl.textContent = "支持插入下方变量；输入提示词后在此实时预览实际发送内容。";
        }
      };

      const promptTextarea = el(doc, "textarea", {
        class: "ekd-sd-textarea",
        placeholder: "任务到点后将自动发送此提示词…",
        "data-ekd-focus": "prompt",
        value: draft.prompt,
        onInput: e => {
          draft.prompt = e.target.value;
          updatePromptPreview();
        },
      });

      const varBar = el(doc, "div", { class: "ekd-sd-var-bar", role: "group", "aria-label": "插入提示词变量" }, [
        el(doc, "span", { class: "ekd-sd-hint", text: "插入变量：" }),
        ...PROMPT_VARIABLES.map(variable => el(doc, "button", {
          type: "button",
          class: "ekd-sd-chip",
          text: `${variable.token} ${variable.label}`,
          title: `${variable.label}（${variable.hint}）`,
          "data-ekd-var-token": variable.token,
          onClick: () => {
            const current = String(draft.prompt || "");
            const hasSelection = typeof promptTextarea.selectionStart === "number" && typeof promptTextarea.selectionEnd === "number";
            if (hasSelection) {
              const start = promptTextarea.selectionStart;
              const end = promptTextarea.selectionEnd;
              const next = current.slice(0, start) + variable.token + current.slice(end);
              draft.prompt = next;
              promptTextarea.value = next;
              const caret = start + variable.token.length;
              if (typeof promptTextarea.setSelectionRange === "function") {
                promptTextarea.setSelectionRange(caret, caret);
              }
              if (typeof promptTextarea.focus === "function") {
                promptTextarea.focus();
              }
            } else {
              const next = current ? `${current}${current.endsWith(" ") || current.endsWith("\n") ? "" : " "}${variable.token}` : variable.token;
              draft.prompt = next;
              promptTextarea.value = next;
            }
            updatePromptPreview();
          },
        })),
      ]);

      bodyChildren.push(el(doc, "div", { class: "ekd-sd-field" }, [
        el(doc, "label", { class: "ekd-sd-label" }, [
          el(doc, "strong", { text: "提示词" }),
          el(doc, "span", { class: "ekd-sd-hint", text: "运行前自动展开变量" }),
        ]),
        promptTextarea,
        varBar,
        el(doc, "span", { class: "ekd-sd-hint", text: "提示词展开预览" }),
        promptPreviewEl,
      ]));

      const modeSeg = el(doc, "div", { class: "ekd-sd-seg", role: "group", "aria-label": "执行方式" }, [
        el(doc, "button", {
          type: "button",
          text: "新开会话",
          "aria-pressed": draft.mode === "new_session" ? "true" : "false",
          onClick: () => {
            if (draft.mode !== "new_session") clearWorkspaceConfirmation();
            draft.mode = "new_session";
            if (!draft.cwd) {
              draft.cwd = resolveDefaultCwd("", state.sessions, draft.sessionId, activeSessionId);
            }
            renderDialog();
            scheduleGitCheck(true);
          },
        }),
        el(doc, "button", {
          type: "button",
          text: "绑定已有会话",
          "aria-pressed": draft.mode === "bound_session" ? "true" : "false",
          onClick: () => {
            if (draft.mode !== "bound_session") clearWorkspaceConfirmation();
            draft.mode = "bound_session";
            renderDialog();
            scheduleGitCheck(true);
          },
        }),
      ]);

      bodyChildren.push(el(doc, "div", { class: "ekd-sd-field" }, [
        el(doc, "div", { class: "ekd-sd-label" }, [el(doc, "strong", { text: "执行方式" })]),
        modeSeg,
      ]));

      let updateSessions = () => {};
      if (draft.mode === "new_session") {
        const canPickDirectory = typeof ctx.ui?.pickDirectory === "function" && !dirPickerUnavailable;
        const cwdInput = el(doc, "input", {
          type: "text",
          class: "ekd-sd-input",
          placeholder: "/path/to/project",
          "data-ekd-focus": "cwd",
          value: draft.cwd,
          onInput: e => {
            const nextCwd = e.target.value;
            if (nextCwd.trim() !== draft.cwd.trim()) {
              clearWorkspaceConfirmation();
            }
            cwdEditRevision += 1;
            draft.cwd = nextCwd;
            scheduleGitCheck(false);
          },
        });
        const pickBtn = canPickDirectory
          ? el(doc, "button", {
              type: "button",
              class: "ekd-sd-pick-btn",
              disabled: pickingDir || busy,
              onClick: async () => {
                if (pickingDir || busy) return;
                const revision = cwdEditRevision;
                pickingDir = true;
                dirPickerHint = "";
                renderDialog();
                try {
                  const picked = await ctx.ui.pickDirectory({
                    title: "选择定时任务工作目录",
                    defaultPath: draft.cwd || undefined,
                  });
                  if (!isMounted() || revision !== cwdEditRevision) return;
                  if (typeof picked === "string" && picked.trim()) {
                    if (picked.trim() !== draft.cwd.trim()) {
                      clearWorkspaceConfirmation();
                    }
                    draft.cwd = picked.trim();
                  }
                } catch (err) {
                  if (!isMounted()) return;
                  const code = err && typeof err === "object" ? err.code : "";
                  if (code === "PLUGIN_DIRECTORY_PICKER_UNAVAILABLE") {
                    dirPickerUnavailable = true;
                    dirPickerHint = "当前环境不支持访达目录选择器，请直接输入或粘贴项目路径。";
                  } else {
                    dirPickerHint = err instanceof Error ? err.message : String(err);
                  }
                } finally {
                  if (isMounted()) {
                    pickingDir = false;
                    renderDialog();
                    scheduleGitCheck(true);
                  }
                }
              },
            }, [
              makeSvg(doc, FOLDER_ICON, 14),
              pickingDir ? "选择中…" : "选择文件夹…",
            ])
          : null;

        const archiveHint = el(doc, "p", { class: "ekd-sd-hint", "data-ekd-archive-hint": "true" });
        const updateArchiveHint = () => {
          archiveHint.textContent = draft.archiveOnRead
            ? "开启自动归档。运行记录标为已读后，归档对应会话。"
            : "关闭自动归档。运行记录标为已读后仍保留对应会话。";
        };
        updateArchiveHint();
        bodyChildren.push(el(doc, "div", { class: "ekd-sd-field" }, [
          el(doc, "label", { class: "ekd-sd-label" }, [el(doc, "strong", { text: "项目目录" })]),
          el(doc, "div", { class: "ekd-sd-path-row" }, [cwdInput, pickBtn]),
          dirPickerHint
            ? el(doc, "p", { class: "ekd-sd-hint", text: dirPickerHint })
            : !canPickDirectory
              ? el(doc, "p", { class: "ekd-sd-hint", text: "请输入或粘贴本机项目文件夹的绝对路径。" })
              : null,
          el(doc, "label", { class: "ekd-sd-check" }, [
            el(doc, "input", {
              type: "checkbox",
              role: "switch", class: "ekdp-p-switch",
              checked: draft.archiveOnRead,
              onChange: e => { draft.archiveOnRead = e.target.checked; updateArchiveHint(); },
            }),
            "运行记录标为已读后，自动归档对应会话到官方「已归档的会话」",
          ]),
          el(doc, "p", {
            class: "ekd-sd-hint",
            text: "新开会话标题将自动加上「[定时] 」前缀；可随时关闭自动归档。",
          }),
          archiveHint,
        ]));
      } else {
        const sessSelect = el(doc, "select", {
          class: "ekd-sd-select",
          onChange: e => {
            const nextSessionId = e.target.value;
            const found = state.sessions.find(s => s.id === nextSessionId);
            const nextCwd = found?.cwd || "";
            if (draft.sessionId !== nextSessionId || nextCwd.trim() !== draft.cwd.trim()) {
              clearWorkspaceConfirmation();
            }
            draft.sessionId = nextSessionId;
            draft.cwd = nextCwd;
            scheduleGitCheck(true);
          },
        }, [
          el(doc, "option", { value: "", text: state.sessions.length ? "选择目标会话" : "当前没有可选会话" }),
          ...state.sessions.map(s => el(doc, "option", {
            value: s.id,
            text: `${s.title || s.id}${s.cwd ? ` (${s.cwd})` : ""}`,
          })),
        ]);
        sessSelect.value = draft.sessionId;
        updateSessions = () => {
          const options = [el(doc, "option", { value: "", text: state.sessions.length ? "选择目标会话" : "当前没有可选会话" }),
            ...state.sessions.map(session => el(doc, "option", { value: session.id, text: `${session.title || session.id}${session.cwd ? ` (${session.cwd})` : ""}` }))];
          if (draft.sessionId && !state.sessions.some(session => session.id === draft.sessionId)) {
            options.push(el(doc, "option", { value: draft.sessionId, text: draft.sessionId }));
          }
          sessSelect.replaceChildren(...options);
          sessSelect.value = draft.sessionId;
        };
        bodyChildren.push(el(doc, "div", { class: "ekd-sd-field" }, [
          el(doc, "label", { class: "ekd-sd-label" }, [el(doc, "strong", { text: "绑定会话" })]),
          sessSelect,
          el(doc, "p", { class: "ekd-sd-hint", text: "到点时该会话若正忙，最多等待 10 分钟，超时记为跳过。" }),
        ]));
      }

      const modelSelect = el(doc, "select", {
        class: "ekd-sd-select",
        "data-ekd-model-select": "true",
        onChange: e => {
          draft.model = e.target.value;
          draft.effort = "";
          renderDialog();
        },
      });

      const effortSelect = el(doc, "select", {
        class: "ekd-sd-select",
        "data-ekd-effort-select": "true",
        onChange: e => { draft.effort = e.target.value; },
      });

      const syncModelAndEffortSelects = () => {
        const modelOptions = [
          el(doc, "option", { value: "", text: draft.mode === "bound_session" ? "跟随会话默认模型" : "使用客户端默认模型" }),
          ...state.models.map(model => el(doc, "option", { value: model.id, text: formatModelOptionLabel(model) })),
        ];
        if (draft.model && !state.models.some(model => model.id === draft.model)) {
          modelOptions.push(el(doc, "option", { value: draft.model, text: draft.model }));
        }
        modelSelect.replaceChildren(...modelOptions);
        modelSelect.value = draft.model;

        const currentModel = state.models.find(model => model.id === draft.model) || null;
        const catalogReady = !catalogPending && !state.loadingModels && state.models.length > 0;
        const availableEfforts = effortOptionsForModel(currentModel);
        if (catalogReady && currentModel && draft.effort && !availableEfforts.some(option => option.value === draft.effort)) {
          draft.effort = "";
        }
        if (availableEfforts.length > 0) {
          const effortOptions = availableEfforts.map(option => el(doc, "option", { value: option.value, text: option.label }));
          if (draft.effort && !availableEfforts.some(option => option.value === draft.effort)) {
            effortOptions.push(el(doc, "option", { value: draft.effort, text: draft.effort }));
          }
          effortSelect.replaceChildren(...effortOptions);
          effortSelect.value = draft.effort;
          effortSelect.disabled = false;
        } else if (draft.effort) {
          effortSelect.replaceChildren(el(doc, "option", {
            value: draft.effort,
            text: (catalogPending || state.loadingModels) ? `${draft.effort}（加载模型列表中…）` : draft.effort,
          }));
          effortSelect.value = draft.effort;
          effortSelect.disabled = true;
        } else {
          effortSelect.replaceChildren(el(doc, "option", {
            value: "",
            text: (catalogPending || state.loadingModels) && draft.model ? "正在加载模型推理选项…" : "当前模型无推理强度选项",
          }));
          effortSelect.value = "";
          effortSelect.disabled = true;
        }
      };
      syncModelAndEffortSelects();
      refreshDialogCatalog = () => {
        updateSessions();
        syncModelAndEffortSelects();
      };

      bodyChildren.push(el(doc, "div", { class: "ekd-sd-grid2" }, [
        el(doc, "div", { class: "ekd-sd-field" }, [
          el(doc, "label", { class: "ekd-sd-label" }, [el(doc, "strong", { text: "模型" })]),
          modelSelect,
        ]),
        el(doc, "div", { class: "ekd-sd-field" }, [
          el(doc, "label", { class: "ekd-sd-label" }, [el(doc, "strong", { text: "推理强度" })]),
          effortSelect,
        ]),
      ]));

      const permSelect = el(doc, "select", {
        class: "ekd-sd-select",
        onChange: e => {
          const nextPermissionMode = e.target.value;
          if (nextPermissionMode !== draft.permissionMode) {
            clearWorkspaceConfirmation();
          }
          draft.permissionMode = nextPermissionMode;
          renderDialog();
          scheduleGitCheck(true);
        },
      }, PERMISSION_MODES.map(m => el(doc, "option", { value: m.value, text: m.label })));
      permSelect.value = draft.permissionMode;
      const permNote = getPermissionMode(draft.permissionMode)?.note || "";

      const buildYoloNodes = () => {
        if (!requiresWorkspaceProtection(draft.permissionMode)) return [];
        if (workspace.pending()) return [el(doc, "p", { class: "ekd-sd-hint", text: "正在检查项目目录的 Git 工作区状态…" })];
        const status = workspace.status();
        if (!status) return [];
        const scope = currentConfirmationScope();
        const modeLabel = `${getPermissionMode(scope.permissionMode)?.label || scope.permissionMode}模式`;
        if (status.kind === "clean") return [];
        if (status.kind === "outside-git") return [el(doc, "p", { class: "ekd-sd-hint", text: "当前目录未检测到 Git 工作区。" })];
        const dirty = status.kind === "dirty";
        const sample = Array.isArray(status.sample) ? status.sample.join("\n") : "";
        return [el(doc, "div", { class: "ekd-sd-warn", "data-ekd-yolo-dirty": "true", role: "alert" }, [
          el(doc, "div", { text: dirty
            ? `项目目录是 Git 仓库，且当前存在 ${Math.max(1, Number(status.dirtyCount || 0))} 处未提交改动。${modeLabel}可能修改或覆盖这些文件。`
            : `未知工作区状态。${status.error || "无法确认目录状态"}，请核对目录并确认风险。` }),
          sample ? el(doc, "pre", { class: "ekd-sd-warn-sample", text: sample }) : null,
          el(doc, "label", { class: "ekd-sd-check" }, [
            el(doc, "input", { type: "checkbox", checked: isWorkspaceConfirmed(scope, status),
              "data-ekd-confirm-dirty-yolo": "true", onChange: e => {
                confirmedWorkspace = e.target.checked ? { ...scope, risk: workspaceRiskKey(status) } : null;
                draft.confirmDirtyYolo = Boolean(e.target.checked);
                errorMsg = "";
                errorNode.textContent = "";
                errorNode.hidden = true;
              },
            }),
            dirty ? `确认在有未提交改动的目录中使用${modeLabel}` : `确认在未知工作区状态下使用${modeLabel}`,
          ]),
        ])];
      };
      const yoloRegion = el(doc, "div", {
        "data-ekd-yolo-region": "true",
        ...(options?.focusYoloRisk ? { "data-ekd-focus-yolo-risk": "true" } : {}),
      });
      const focusYoloConfirmationIfNeeded = () => {
        if (!pendingFocusYoloRisk || !yoloRegion.isConnected) return;
        const confirmCheckbox = yoloRegion.querySelector?.("[data-ekd-confirm-dirty-yolo]");
        if (confirmCheckbox) {
          yoloRegion.scrollIntoView?.({ block: "center" });
          confirmCheckbox.focus?.();
          pendingFocusYoloRisk = false;
        }
      };
      const rebuildYoloRegion = () => {
        yoloRegion.replaceChildren(...buildYoloNodes());
        focusYoloConfirmationIfNeeded();
      };
      rebuildYoloRegion();
      refreshYoloRegion = () => {
        if (!yoloRegion.isConnected) return;
        rebuildYoloRegion();
      };
      bodyChildren.push(el(doc, "div", { class: "ekd-sd-field" }, [
        el(doc, "label", { class: "ekd-sd-label" }, [el(doc, "strong", { text: "权限模式" })]),
        permSelect,
        el(doc, "p", { class: "ekd-sd-hint", text: permNote }),
        yoloRegion,
      ]));

      bodyChildren.push(el(doc, "div", { class: "ekd-sd-grid2" }, [
        el(doc, "div", { class: "ekd-sd-field" }, [
          el(doc, "label", { class: "ekd-sd-label" }, [el(doc, "strong", { text: "单次超时（分钟）" })]),
          el(doc, "input", {
            type: "number",
            min: "1",
            max: "1440",
            class: "ekd-sd-input",
            style: "font-variant-numeric:tabular-nums",
            "aria-label": "单次超时（分钟）",
            "data-ekd-focus": "timeout",
            value: String(draft.timeoutMinutes),
            onInput: e => {
              const parsed = Number.parseInt(e.target.value, 10);
              if (Number.isFinite(parsed) && parsed >= 1) draft.timeoutMinutes = Math.min(1440, parsed);
            },
          }),
          el(doc, "p", { class: "ekd-sd-hint", text: "默认 30 分钟；超时将自动中止任务并记为失败。" }),
        ]),
        el(doc, "div", { class: "ekd-sd-field" }, [
          el(doc, "label", { class: "ekd-sd-label" }, [el(doc, "strong", { text: "最大回合数" })]),
          el(doc, "input", {
            type: "number",
            min: "0",
            max: "500",
            class: "ekd-sd-input",
            style: "font-variant-numeric:tabular-nums",
            "aria-label": "最大回合数",
            "data-ekd-focus": "maxTurns",
            value: String(draft.maxTurns),
            onInput: e => {
              const parsed = Number.parseInt(e.target.value, 10);
              if (Number.isFinite(parsed) && parsed >= 0) draft.maxTurns = Math.min(500, parsed);
            },
          }),
          el(doc, "p", { class: "ekd-sd-hint", text: "0 表示不限；达到上限后自动中止并记为失败。" }),
        ]),
      ]));

      const previewTextEl = el(doc, "span", { "data-ekd-preview-text": "true", text: formatSchedulePreview(draft) });
      const nextRunEl = el(doc, "span", {
        class: "ekd-sd-hint",
        "data-ekd-next-run": "true",
        text: previewNextRun(draft),
      });
      function previewNextRun(value) {
        const rule = buildScheduleRule(value);
        const next = estimateNextRun({ ...value, times: rule.times, daysOfMonth: rule.daysOfMonth });
        if (!next) return value.scheduleKind === "once" && value.date
          ? "这次执行时间已过或日期无效，请选择将来的时间。"
          : "当前计划没有下一次执行，请检查时间与有效期。";
        return `预计下次执行 ${formatDateTime(next.toISOString())}（估算，保存后按实际计划为准）`;
      }
      const previewBar = el(doc, "div", { class: "ekd-sd-preview", role: "status", "aria-live": "polite" }, [
        makeSvg(doc, SCHEDULER_ICON, 15),
        previewTextEl,
        nextRunEl,
      ]);
      const updatePreview = () => {
        previewTextEl.textContent = formatSchedulePreview(draft);
        nextRunEl.textContent = previewNextRun(draft);
        const live = dialog.querySelector("[data-ekd-preview-text]");
        if (live && live !== previewTextEl) live.textContent = previewTextEl.textContent;
        const liveNext = dialog.querySelector("[data-ekd-next-run]");
        if (liveNext && liveNext !== nextRunEl) liveNext.textContent = nextRunEl.textContent;
      };

      const tabItems = [...SCHEDULE_TABS];
      if (LEGACY_SCHEDULE_LABELS[draft.scheduleKind]) {
        tabItems.push({ value: draft.scheduleKind, label: LEGACY_SCHEDULE_LABELS[draft.scheduleKind] });
      }
      const freqTabs = el(doc, "div", { class: "ekd-sd-freq-seg", role: "group", "aria-label": "执行频率" }, tabItems.map(item =>
        el(doc, "button", {
          type: "button",
          class: "ekd-sd-freq-btn",
          text: item.label,
          "aria-pressed": draft.scheduleKind === item.value ? "true" : "false",
          onClick: () => {
            switchScheduleKind(draft, item.value);
            renderDialog();
          },
        }),
      ));

      const schedDetails = [];
      if (draft.scheduleKind === "daily" || draft.scheduleKind === "weekdays") {
        const quickChips = QUICK_TIMES.map(t => el(doc, "button", {
          type: "button",
          class: "ekd-sd-chip",
          text: t,
          "aria-pressed": normalizeClock(draft.time) === t ? "true" : "false",
          onClick: () => {
            draft.time = t;
            renderDialog();
          },
        }));
        schedDetails.push(el(doc, "div", { class: "ekd-sd-subblock" }, [
          el(doc, "span", { class: "ekd-sd-sublabel", text: "执行时间" }),
          el(doc, "div", { class: "ekd-sd-time-row" }, [
            createTimePicker(draft.time, next => {
              draft.time = next;
              renderDialog();
            }),
            el(doc, "div", { class: "ekd-sd-chips" }, quickChips),
          ]),
        ]));
      } else if (draft.scheduleKind === "weekly") {
        const quickChips = QUICK_TIMES.map(t => el(doc, "button", {
          type: "button",
          class: "ekd-sd-chip",
          text: t,
          "aria-pressed": normalizeClock(draft.time) === t ? "true" : "false",
          onClick: () => {
            draft.time = t;
            renderDialog();
          },
        }));
        schedDetails.push(
          el(doc, "div", { class: "ekd-sd-subblock" }, [
            el(doc, "span", { class: "ekd-sd-sublabel", text: "重复星期" }),
            createWeekdayPicker({ allowEmpty: false }),
          ]),
          el(doc, "div", { class: "ekd-sd-subblock" }, [
            el(doc, "span", { class: "ekd-sd-sublabel", text: "执行时间" }),
            el(doc, "div", { class: "ekd-sd-time-row" }, [
              createTimePicker(draft.time, next => {
                draft.time = next;
                renderDialog();
              }),
              el(doc, "div", { class: "ekd-sd-chips" }, quickChips),
            ]),
          ]),
        );
      } else if (draft.scheduleKind === "times") {
        const currentTimes = parseTimesList(draft.timesText);
        const timeTagNodes = currentTimes.map(t => el(doc, "span", { class: "ekd-sd-time-tag" }, [
          t,
          el(doc, "button", {
            type: "button",
            class: "ekd-sd-time-remove",
            "aria-label": `移除 ${t}`,
            text: "×",
            onClick: () => {
              const next = currentTimes.filter(item => item !== t);
              draft.timesText = next.join(", ");
              renderDialog();
            },
          }),
        ]));
        const multiQuickChips = QUICK_MULTI_TIMES.map(t => {
          const exists = currentTimes.includes(t);
          return el(doc, "button", {
            type: "button",
            class: "ekd-sd-chip",
            text: t,
            "aria-pressed": exists ? "true" : "false",
            onClick: () => {
              const next = exists
                ? currentTimes.filter(item => item !== t)
                : parseTimesList([...currentTimes, t]);
              draft.timesText = next.join(", ");
              renderDialog();
            },
          });
        });
        schedDetails.push(
          el(doc, "div", { class: "ekd-sd-subblock" }, [
            el(doc, "span", { class: "ekd-sd-sublabel", text: "已添加时点" }),
            currentTimes.length
              ? el(doc, "div", { class: "ekd-sd-times-list" }, timeTagNodes)
              : el(doc, "p", { class: "ekd-sd-hint", text: "暂未添加执行时点，请在下方选择并添加。" }),
          ]),
          el(doc, "div", { class: "ekd-sd-subblock" }, [
            el(doc, "span", { class: "ekd-sd-sublabel", text: "添加时点" }),
            el(doc, "div", { class: "ekd-sd-time-row" }, [
              createTimePicker(pendingTime, next => { pendingTime = next; }),
              el(doc, "button", {
                type: "button",
                class: "ekd-sd-btn",
                text: "+ 添加时点",
                onClick: () => {
                  const next = parseTimesList([...currentTimes, pendingTime]);
                  draft.timesText = next.join(", ");
                  renderDialog();
                },
              }),
              el(doc, "div", { class: "ekd-sd-chips" }, multiQuickChips),
            ]),
          ]),
          el(doc, "div", { class: "ekd-sd-subblock" }, [
            el(doc, "span", { class: "ekd-sd-sublabel", text: "星期筛选（可选）" }),
            createWeekdayPicker({ allowEmpty: true }),
            el(doc, "p", {
              class: "ekd-sd-hint",
              text: draft.weekdays.length === 0
                ? "不限星期（每天按上述时点运行）"
                : "仅在所选星期按上述时点运行",
            }),
          ]),
        );
      } else if (draft.scheduleKind === "interval") {
        const unitSel = el(doc, "select", {
          class: "ekd-sd-select",
          style: "width:96px",
          onChange: e => {
            const nextUnit = e.target.value === "hours" ? "hours" : "minutes";
            const curVal = Math.max(1, Number.parseInt(String(draft.intervalValue || 1), 10) || 1);
            if (draft.intervalUnit !== nextUnit) {
              if (nextUnit === "hours") {
                draft.intervalValue = curVal >= 60 && curVal % 60 === 0 ? curVal / 60 : Math.max(1, Math.round(curVal / 60));
              } else {
                draft.intervalValue = curVal * 60;
              }
              draft.intervalUnit = nextUnit;
            }
            renderDialog();
          },
        }, [
          el(doc, "option", { value: "minutes", text: "分钟" }),
          el(doc, "option", { value: "hours", text: "小时" }),
        ]);
        unitSel.value = draft.intervalUnit;

        const presetChips = INTERVAL_PRESETS.map(preset => {
          const active = Number(draft.intervalValue) === preset.value && draft.intervalUnit === preset.unit;
          return el(doc, "button", {
            type: "button",
            class: "ekd-sd-chip",
            text: preset.label,
            "aria-pressed": active ? "true" : "false",
            onClick: () => {
              draft.intervalValue = preset.value;
              draft.intervalUnit = preset.unit;
              renderDialog();
            },
          });
        });

        schedDetails.push(
          el(doc, "div", { class: "ekd-sd-subblock" }, [
            el(doc, "span", { class: "ekd-sd-sublabel", text: "间隔周期" }),
            el(doc, "div", { class: "ekd-sd-time-row" }, [
              el(doc, "span", { text: "每隔" }),
              el(doc, "input", {
                type: "number",
                min: "1",
                class: "ekd-sd-input",
                style: "width:90px;font-variant-numeric:tabular-nums",
                value: String(draft.intervalValue),
                onInput: e => {
                  draft.intervalValue = Math.max(1, Number.parseInt(e.target.value, 10) || 1);
                  updatePreview();
                },
              }),
              unitSel,
              el(doc, "div", { class: "ekd-sd-chips" }, presetChips),
            ]),
          ]),
          el(doc, "label", { class: "sched-check" }, [
            el(doc, "input", {
              type: "checkbox",
              role: "switch", class: "ekdp-p-switch",
              checked: draft.testMode,
              onChange: e => { draft.testMode = e.target.checked; updatePreview(); },
            }),
            "测试模式（允许低至每 1 分钟运行一次，建议仅用于短期验证）",
          ]),
        );
      } else if (draft.scheduleKind === "once") {
        const todayStr = localDateOffset(0);
        const tomorrowStr = localDateOffset(1);
        const quickChips = QUICK_TIMES.map(t => el(doc, "button", {
          type: "button",
          class: "ekd-sd-chip",
          text: t,
          "aria-pressed": normalizeClock(draft.time) === t ? "true" : "false",
          onClick: () => {
            draft.time = t;
            renderDialog();
          },
        }));
        schedDetails.push(
          el(doc, "div", { class: "ekd-sd-subblock" }, [
            el(doc, "span", { class: "ekd-sd-sublabel", text: "执行日期" }),
            el(doc, "div", { class: "ekd-sd-time-row" }, [
              el(doc, "input", {
                type: "date",
                class: "ekd-sd-input",
                style: "width:168px",
                value: draft.date,
                onInput: e => { draft.date = e.target.value; updatePreview(); },
              }),
              el(doc, "div", { class: "ekd-sd-chips" }, [
                el(doc, "button", {
                  type: "button",
                  class: "ekd-sd-chip",
                  text: "今天",
                  "aria-pressed": draft.date === todayStr ? "true" : "false",
                  onClick: () => { draft.date = todayStr; renderDialog(); },
                }),
                el(doc, "button", {
                  type: "button",
                  class: "ekd-sd-chip",
                  text: "明天",
                  "aria-pressed": draft.date === tomorrowStr ? "true" : "false",
                  onClick: () => { draft.date = tomorrowStr; renderDialog(); },
                }),
              ]),
            ]),
          ]),
          el(doc, "div", { class: "ekd-sd-subblock" }, [
            el(doc, "span", { class: "ekd-sd-sublabel", text: "执行时间" }),
            el(doc, "div", { class: "ekd-sd-time-row" }, [
              createTimePicker(draft.time, next => {
                draft.time = next;
                renderDialog();
              }),
              el(doc, "div", { class: "ekd-sd-chips" }, quickChips),
            ]),
          ]),
        );
      } else if (draft.scheduleKind === "hourly") {
        schedDetails.push(el(doc, "div", { class: "ekd-sd-row" }, [
          el(doc, "span", { text: "每小时第" }),
          el(doc, "input", {
            type: "number",
            min: "0",
            max: "59",
            class: "ekd-sd-input",
            style: "width:84px;font-variant-numeric:tabular-nums",
            value: String(draft.minute),
            onInput: e => { draft.minute = Number.parseInt(e.target.value, 10) || 0; updatePreview(); },
          }),
          el(doc, "span", { text: "分执行" }),
        ]));
      } else if (draft.scheduleKind === "monthly") {
        schedDetails.push(
          el(doc, "div", { class: "ekd-sd-grid2" }, [
            el(doc, "input", {
              type: "text",
              class: "ekd-sd-input",
              placeholder: "每月几号，如 1, 15, 31",
              "data-ekd-focus": "days",
              value: draft.daysText,
              onInput: e => { draft.daysText = e.target.value; updatePreview(); },
            }),
            createTimePicker(draft.time, next => {
              draft.time = next;
              renderDialog();
            }),
          ]),
          el(doc, "label", { class: "sched-check" }, [
            el(doc, "input", {
              type: "checkbox",
              role: "switch", class: "ekdp-p-switch",
              checked: draft.lastDay,
              onChange: e => { draft.lastDay = e.target.checked; updatePreview(); },
            }),
            "包含每月最后一天（自动适配 28/29/30/31 日）",
          ]),
        );
      }

      // 原生日期选择器在部分客户端只发 input 不发 change，而且没有整块重建。
      // 「清空」按钮的可用状态必须跟着输入立刻更新，否则选了日期它也一直是灰的。
      const syncDateClearButtons = () => {
        startClearBtn.disabled = !draft.startDate;
        endClearBtn.disabled = !draft.endDate;
      };
      const startDateInput = el(doc, "input", {
        type: "date",
        class: "ekd-sd-input",
        "data-ekd-focus": "startDate",
        value: draft.startDate,
        onInput: e => { draft.startDate = e.target.value; syncDateClearButtons(); updatePreview(); },
        onChange: e => { draft.startDate = e.target.value; syncDateClearButtons(); updatePreview(); },
      });
      const endDateInput = el(doc, "input", {
        type: "date",
        class: "ekd-sd-input",
        "data-ekd-focus": "endDate",
        value: draft.endDate,
        onInput: e => { draft.endDate = e.target.value; syncDateClearButtons(); updatePreview(); },
        onChange: e => { draft.endDate = e.target.value; syncDateClearButtons(); updatePreview(); },
      });
      const startClearBtn = el(doc, "button", {
        type: "button",
        class: "ekd-sd-mini-btn",
        text: "清空",
        disabled: !draft.startDate,
        onClick: () => {
          draft.startDate = "";
          startDateInput.value = "";
          syncDateClearButtons();
          updatePreview();
        },
      });
      const endClearBtn = el(doc, "button", {
        type: "button",
        class: "ekd-sd-mini-btn",
        text: "清空",
        disabled: !draft.endDate,
        onClick: () => {
          draft.endDate = "";
          endDateInput.value = "";
          syncDateClearButtons();
          updatePreview();
        },
      });

      if (draft.scheduleKind !== "once") {
        schedDetails.push(el(doc, "div", { class: "ekd-sd-validity" }, [
          el(doc, "div", { class: "ekd-sd-subblock" }, [
            el(doc, "span", { class: "ekd-sd-sublabel", text: "有效期范围（可选）" }),
            el(doc, "p", { class: "ekd-sd-hint", text: "留空表示保存后立即开始、按上述周期长期生效；仅在需要限定起止日期时填写" }),
          ]),
          el(doc, "div", { class: "ekd-sd-grid2" }, [
            el(doc, "div", { class: "ekd-sd-field" }, [
              el(doc, "span", { class: "ekd-sd-hint", text: "开始日期" }),
              el(doc, "div", { class: "ekd-sd-date-wrap" }, [
                startDateInput,
                startClearBtn,
              ]),
            ]),
            el(doc, "div", { class: "ekd-sd-field" }, [
              el(doc, "span", { class: "ekd-sd-hint", text: "结束日期" }),
              el(doc, "div", { class: "ekd-sd-date-wrap" }, [
                endDateInput,
                endClearBtn,
              ]),
            ]),
          ]),
        ]));
      }

      bodyChildren.push(el(doc, "div", { class: "ekd-sd-field" }, [
        el(doc, "div", { class: "ekd-sd-label" }, [el(doc, "strong", { text: "执行频率（按本机时区计算）" })]),
        el(doc, "div", { class: "ekd-sd-sched-card" }, [
          previewBar,
          freqTabs,
          ...schedDetails,
        ]),
      ]));

      const missedSeg = el(doc, "div", { class: "ekd-sd-seg", role: "group", "aria-label": "错过的运行" }, [
        el(doc, "button", {
          type: "button",
          text: "合并补跑一次（默认）",
          "aria-pressed": draft.missedPolicy === "catchup" ? "true" : "false",
          onClick: () => { draft.missedPolicy = "catchup"; renderDialog(); },
        }),
        el(doc, "button", {
          type: "button",
          text: "跳过",
          "aria-pressed": draft.missedPolicy === "skip" ? "true" : "false",
          onClick: () => { draft.missedPolicy = "skip"; renderDialog(); },
        }),
      ]);

      bodyChildren.push(el(doc, "div", { class: "ekd-sd-field" }, [
        el(doc, "div", { class: "ekd-sd-label" }, [el(doc, "strong", { text: "客户端离线时错过的运行" })]),
        missedSeg,
      ]));

      const errorNode = el(doc, "div", {
        class: "ekd-sd-error",
        role: "alert",
        "data-ekd-dialog-error": "true",
        text: errorMsg,
      });
      errorNode.hidden = !errorMsg;
      bodyChildren.push(errorNode);

      async function submit(andRunNow) {
        if (busy) return;
        busy = true;
        errorMsg = "";
        const scope = currentConfirmationScope();
        const checkedCwd = scope.cwd;
        const permissionMode = scope.permissionMode;
        const needsWorkspaceCheck = requiresWorkspaceProtection(permissionMode);
        let startingRun = false;
        try {
          const result = needsWorkspaceCheck ? await workspace.ensure(checkedCwd, { revalidate: true }) : null;
          if (!isMounted()) return;
          const nextScope = currentConfirmationScope();
          if (
            scope.permissionMode !== nextScope.permissionMode
            || scope.mode !== nextScope.mode
            || scope.sessionId !== nextScope.sessionId
            || (needsWorkspaceCheck && (!result || result.cwd !== nextScope.cwd))
          ) {
            throw new Error("项目目录或权限在检查期间发生变化，请再次保存。");
          }
          const needsConfirmation = requiresWorkspaceConfirmation(result?.status);
          const confirmed = needsConfirmation && isWorkspaceConfirmed(scope, result.status);
          if (needsConfirmation && !confirmed) {
            throw new Error(result.status.kind === "dirty"
              ? "项目目录存在未提交的 Git 改动，请先清理工作区或勾选上方风险确认后再保存。"
              : "未知工作区状态，请勾选上方风险确认后再保存或试运行。");
          }
          renderDialog();
          const timeoutMinutes = Math.max(1, Math.min(1440, Number.parseInt(String(draft.timeoutMinutes || 30), 10) || 30));
          const maxTurns = Math.max(0, Math.min(500, Number.parseInt(String(draft.maxTurns ?? 0), 10) || 0));
          const payload = {
            id: draft.id || undefined,
            name: draft.name,
            prompt: draft.prompt,
            cwd: needsWorkspaceCheck ? checkedCwd : draft.cwd,
            mode: draft.mode,
            sessionId: draft.mode === "bound_session" ? draft.sessionId : "",
            model: draft.model,
            effort: draft.effort,
            permissionMode: draft.permissionMode,
            missedPolicy: draft.missedPolicy,
            archiveOnRead: draft.mode === "new_session" ? Boolean(draft.archiveOnRead) : false,
            timeoutMinutes,
            maxTurns,
            confirmDirtyYolo: Boolean(confirmed),
            enabled: draft.enabled,
            schedule: buildScheduleRule(draft),
          };
          const saved = await ctx.core.request("schedule.save", payload);
          // 新建时 draft.id 还是空的；先回写保存返回的 id，之后再点「保存」
          // 才是更新同一条任务，而不是再创建一条重复任务，试运行也才有目标。
          if (saved?.id) draft.id = saved.id;
          if (!isMounted()) return;
          if (andRunNow) {
            if (!saved?.id) throw new Error("任务已保存，但未取得任务编号，无法立即试运行。");
            startingRun = true;
            await ctx.core.request("schedule.runNow", { id: saved.id });
            state.activeTab = "runs";
          }
          if (isMounted()) closeDialog();
          await refreshAll();
        } catch (error) {
          if (!isMounted()) return;
          const detail = error instanceof Error ? error.message : String(error);
          const status = Number(error?.status || error?.statusCode || 0);
          errorMsg = startingRun && (status >= 500 || !status)
            ? `任务已保存，试运行送达状态未知。请先查看运行记录。${detail}`
            : startingRun ? `任务已保存，试运行请求被拒绝。${detail}` : detail;
          busy = false;
          renderDialog();
        }
      }

      const head = el(doc, "div", { class: "ekd-sd-head" }, [
        el(doc, "div", {}, [
          el(doc, "h2", { text: draft.id ? "编辑定时任务" : "新建定时任务" }),
          el(doc, "p", { text: "仅在官方客户端已打开并连接时自动执行。" }),
        ]),
        el(doc, "button", {
          type: "button",
          class: "ekd-sd-close",
          "aria-label": "关闭对话框",
          onClick: closeDialog,
        }, [makeSvg(doc, "M18 6 6 18M6 6l12 12", 16)]),
      ]);

      const foot = el(doc, "div", { class: "ekd-sd-foot" }, [
        el(doc, "span", {
          class: "ekd-sd-foot-note",
          text: state.kapConnected
            ? "建议先用低频配置「立即试运行」一次，确认输出与权限符合预期。"
            : "客户端未连接，可先保存任务。打开官方客户端并保持登录后再试运行。",
        }),
        el(doc, "button", { type: "button", class: "ekd-sd-btn", text: "取消", disabled: busy, onClick: closeDialog }),
        el(doc, "button", {
          type: "button",
          class: "ekd-sd-btn",
          text: busy ? "执行中…" : "立即试运行",
          // 核心只在 KAP 连通时执行任务；离线状态下点了也只会失败，
          // 所以直接禁用并把原因写在提示里。
          disabled: busy || !state.kapConnected,
          title: state.kapConnected ? "" : "客户端未连接，无法执行任务。请打开官方客户端并保持登录后再试运行。",
          onClick: () => void submit(true),
        }),
        el(doc, "button", {
          type: "button",
          class: "ekd-sd-btn primary",
          text: busy ? "保存中…" : "保存",
          disabled: busy,
          onClick: () => void submit(false),
        }),
      ]);

      // The body node is built here so focus/scroll are read from and written to
      // the same element instead of a querySelector the host document may not
      // support on a detached dialog.
      const previousBody = dialog.querySelector && typeof dialog.querySelector === "function"
        ? dialog.querySelector(".ekd-sd-body")
        : dialogBody;
      const focusState = captureFocus(previousBody);
      const body = el(doc, "div", { class: "ekd-sd-body" }, bodyChildren);
      dialogBody = body;
      dialog.replaceChildren(head, body, foot);
      restoreFocus(body, focusState);
    }

    const stopTheme = bindTheme(ctx, dialog);
    dialogCleanup = () => {
      stopTheme();
      workspace.dispose();
    };
    renderDialog();
    dialog.addEventListener("close", closeDialog);
    doc.body.append(dialog);
    dialogEl = dialog;
    if (typeof dialog.showModal === "function") {
      dialog.showModal();
    } else {
      dialog.setAttribute("open", "true");
    }
    if (requiresWorkspaceProtection(draft.permissionMode)) scheduleGitCheck(true);
    const originalCwd = effectiveYoloCwd();
    void Promise.all([refreshSessions(), refreshModels()]).finally(() => {
      catalogPending = false;
      if (!isMounted()) return;
      refreshDialogCatalog?.();
      if (effectiveYoloCwd() !== originalCwd && draft.mode === "bound_session") scheduleGitCheck(true);
    });
  }

  return { open: openTaskDialog, dispose() {
    closeDialog();
    dialogStyleEl?.remove();
    dialogStyleEl = null;
  } };
}

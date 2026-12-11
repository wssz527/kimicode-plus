import { formatClock, formatDuration, formatTokens, truncateText } from "../model/format.js";

export function taskKindLabel(kind) {
  return kind === "subagent" ? "子代理" : kind === "shell" ? "命令" : "后台任务";
}

export function progressActionLabel(item) {
  if (item.level === "suspected_stall") return "打开对话排查";
  if (item.reasonCode === "approval") return "去确认";
  if (["quota_exhausted", "rate_limited"].includes(item.reasonCode)) return "查看限制";
  return "查看进展";
}

export function issueEvidence(item) {
  return [item.lastProgressMs ? `最后进展 ${formatClock(item.lastProgressMs)}` : "", item.evidenceSource ? `依据：${item.evidenceSource}` : ""].filter(Boolean).join(" · ");
}

import { el } from "./dom.js";
import { COMMAND_GUARD_OPEN } from "../model/guard-alerts.js";

export function createCockpitCards({ ctx, state, clearConfirm, armConfirm, notifyRender, submitApproval, jumpToSession, stopBackgroundTask, setNotice, abortSession, showHudHint, openRelayRunner }) {
  function renderConfirmableButton(doc, { confirmKey, busyKey, label, confirmLabel, busyLabel, variantClass = "is-danger", extraClass = "", stopPropagation = false, onConfirm }) {
    const isBusy = state.busyActions.has(busyKey);
    const isArmed = state.confirmKey === confirmKey;
    if (isArmed && !isBusy) {
      return el(doc, "span", { class: "ekdp-ck-actions" }, [
        el(doc, "button", {
          type: "button",
          class: `ekdp-ck-btn is-danger-solid ${extraClass}`.trim(),
          text: confirmLabel,
          onClick: event => {
            if (stopPropagation) event?.stopPropagation?.();
            void onConfirm();
          },
        }),
        el(doc, "button", {
          type: "button",
          class: `ekdp-ck-btn is-ghost ${extraClass}`.trim(),
          text: "取消",
          onClick: event => {
            if (stopPropagation) event?.stopPropagation?.();
            clearConfirm();
            notifyRender();
          },
        }),
      ]);
    }
    return el(doc, "button", {
      type: "button",
      class: `ekdp-ck-btn ${variantClass} ${extraClass}`.trim(),
      disabled: isBusy,
      text: state.readback.has(busyKey) ? "回读中…" : isBusy ? busyLabel : label,
      onClick: event => {
        if (stopPropagation) event?.stopPropagation?.();
        armConfirm(confirmKey);
      },
    });
  }

  function renderApprovalCard(doc, item, { closeMain }) {
    const busyKey = `approve:${item.key}`;
    const isBusy = state.busyActions.has(busyKey);
    const isExpanded = state.expandedSummaries.has(item.key);
    const cardError = state.cardErrors.get(item.key) || state.cardErrors.get(item.sessionId) || "";
    const isLongSummary = item.summary.length > 140 || item.summary.includes("\n");

    const isRelayGate = item.source === "relay";
    const actionButtons = [];
    if (isRelayGate) {
      actionButtons.push(
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-primary",
          text: "去任务接力确认",
          onClick: () => void openRelayRunner({ closeMain }),
        }),
      );
      if (item.sessionId) {
        actionButtons.push(
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn",
            disabled: state.busyActions.has(`open:${item.sessionId}`),
            text: "打开对话",
            onClick: () => void jumpToSession(item.sessionId, { closeMain }),
          }),
        );
      }
    } else if (item.canDirectApprove) {
      actionButtons.push(
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-approve",
          disabled: isBusy,
          text: isBusy ? "处理中…" : "批准",
          onClick: () => void submitApproval(item, "approved"),
        }),
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-danger",
          disabled: isBusy,
          text: isBusy ? "处理中…" : "拒绝",
          onClick: () => void submitApproval(item, "rejected"),
        }),
      );
    } else if (item.kind === "question") {
      actionButtons.push(
        el(doc, "span", { class: "ekdp-ck-badge is-warning", text: "请打开对话直接回复" }),
      );
    } else {
      actionButtons.push(
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-approve",
          disabled: true,
          title: "请打开对话直接回复",
          text: "批准",
        }),
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-danger",
          disabled: true,
          title: "请打开对话直接回复",
          text: "拒绝",
        }),
      );
    }

    if (!isRelayGate) {
      actionButtons.push(
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn",
          disabled: state.busyActions.has(`open:${item.sessionId}`),
          text: "打开对话",
          onClick: () => void jumpToSession(item.sessionId, { closeMain }),
        }),
      );
      if (item.relayTag) {
        actionButtons.push(
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn",
            text: "看接力",
            onClick: () => void openRelayRunner({ closeMain }),
          }),
        );
      }
    }

    const detailNodes = [
      el(doc, "div", { class: "ekdp-ck-tool-row" }, [
        el(doc, "span", { class: "ekdp-ck-badge is-warning is-mono", text: item.toolName }),
        isRelayGate ? el(doc, "span", { class: "ekdp-ck-badge is-warning", text: "等待交棒确认" }) : null,
        !isRelayGate && item.relayTag ? el(doc, "span", { class: "ekdp-ck-badge is-accent", text: item.relayTag }) : null,
        item.keepaliveTag ? el(doc, "span", { class: "ekdp-ck-badge is-accent", text: item.keepaliveTag }) : null,
        item.recoveryTag ? el(doc, "span", { class: "ekdp-ck-badge is-warning", text: item.recoveryTag }) : null,
        item.kind === "question" ? el(doc, "span", { class: "ekdp-ck-badge", text: "等待回复" }) : null,
        item.model ? el(doc, "span", { class: "ekdp-ck-badge", text: item.model }) : null,
      ]),
      el(doc, "pre", {
        class: `ekdp-ck-summary${isExpanded ? " is-expanded" : ""}`,
        text: isExpanded ? item.summary : truncateText(item.summary, 280),
      }),
      isLongSummary
        ? el(doc, "button", {
            type: "button",
            class: "ekdp-ck-link-btn",
            style: "align-self:flex-start",
            text: isExpanded ? "收起详情" : "展开完整参数",
            onClick: () => {
              if (isExpanded) state.expandedSummaries.delete(item.key);
              else state.expandedSummaries.add(item.key);
              notifyRender();
            },
          })
        : null,
    ];

    return el(doc, "article", { class: "ekdp-ck-card is-approval", "data-ekdp-approval-id": item.interactionId || item.key }, [
      el(doc, "div", { class: "ekdp-ck-card-top" }, [
        el(doc, "div", { class: "ekdp-ck-card-ident" }, [
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-session-title",
            title: item.sessionTitle,
            text: item.sessionTitle,
            onClick: () => {
              if (isRelayGate) void openRelayRunner({ closeMain });
              else void jumpToSession(item.sessionId, { closeMain });
            },
          }),
          item.cwdShort
            ? el(doc, "span", { class: "ekdp-ck-badge is-mono", title: item.cwd, text: item.cwdShort })
            : null,
        ]),
        el(doc, "span", {
          class: "ekdp-ck-timer",
          "data-ekdp-live-since": String(item.waitingSinceMs),
          "data-ekdp-live-prefix": "已等 ",
          text: `已等 ${formatDuration(item.waitingMs)}`,
        }),
      ]),
      el(doc, "div", { class: "ekdp-ck-detail-box" }, detailNodes),
      cardError ? el(doc, "p", { class: "ekdp-ck-card-error", role: "alert", text: cardError }) : null,
      el(doc, "div", { class: "ekdp-ck-actions" }, actionButtons),
    ]);
  }

  function renderStalledCard(doc, item, { closeMain }) {
    const cardError = state.cardErrors.get(item.sessionId) || "";
    const suspected = item.level === "suspected_stall";
    const tasksToShow = item.stalledTasks?.filter(task => task.active && !suspected && task.reasonCode !== "approval") || [];

    const subtaskList = tasksToShow.length > 0
      ? el(doc, "div", { class: "ekdp-ck-subtasks" }, tasksToShow.map(task => {
          const confirmKey = `stop-task:${item.sessionId}:${task.taskId}`;
          const busyKey = confirmKey;
          return el(doc, "div", { class: "ekdp-ck-subtask-row" }, [
            el(doc, "div", { class: "ekdp-ck-subtask-main" }, [
              el(doc, "span", { class: "ekdp-ck-subtask-title", title: task.description, text: `${taskKindLabel(task.kind)} · ${task.description}` }),
              el(doc, "span", {
                class: "ekdp-ck-subtask-meta",
                "data-ekdp-live-since": task.startedAtMs ? String(task.startedAtMs) : "",
                "data-ekdp-live-prefix": "后台任务已运行 ",
                text: task.startedAtMs ? `后台任务已运行 ${formatDuration(task.elapsedMs)}` : `状态：${task.status}`,
              }),
            ]),
            renderConfirmableButton(doc, {
              confirmKey,
              busyKey,
              label: "停止后台任务",
              confirmLabel: "确认停止？",
              busyLabel: "停止中…",
              extraClass: "is-xs",
              onConfirm: () => stopBackgroundTask(item.sessionId, task),
            }),
          ]);
        }))
      : null;

    const isRelayFailed = item.source === "relay";
    const actions = isRelayFailed
      ? [
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn is-primary",
            text: "去任务接力处理",
            onClick: () => void openRelayRunner({ closeMain }),
          }),
          ...(item.sessionId ? [el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn",
            disabled: state.busyActions.has(`open:${item.sessionId}`),
            text: "打开对话",
            onClick: () => void jumpToSession(item.sessionId, { closeMain }),
          })] : []),
        ]
      : [
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn is-primary",
            disabled: state.busyActions.has(`open:${item.sessionId}`),
            text: progressActionLabel(item),
            onClick: () => void jumpToSession(item.sessionId, { closeMain }),
          }),
        ];

    if (!isRelayFailed && item.relayTag) {
      actions.push(el(doc, "button", {
        type: "button",
        class: "ekdp-ck-btn",
        text: "看接力",
        onClick: () => void openRelayRunner({ closeMain }),
      }));
    }

    if (item.source === "guard" || item.guardDetails) {
      actions.push(el(doc, "button", {
        type: "button",
        class: "ekdp-ck-btn",
        title: "查看完整告警、延后提醒或停止对应任务",
        text: "防卡死详情",
        onClick: () => {
          void ctx.commands?.invoke?.(COMMAND_GUARD_OPEN).catch(() => {
            setNotice("防卡死提醒暂不可用", "warning");
          });
        },
      }));
    } else if (item.canAbortSession) {
      actions.push(renderConfirmableButton(doc, {
        confirmKey: `abort:${item.sessionId}`,
        busyKey: `abort:${item.sessionId}`,
        label: "中止回合",
        confirmLabel: "确认中止？",
        busyLabel: "中止中…",
        onConfirm: () => abortSession(item.sessionId, item.sessionTitle),
      }));
    }

    return el(doc, "article", { class: `ekdp-ck-card ${suspected ? "is-suspected" : "is-stalled"}`, "data-view-key": item.key, "data-ekdp-session-id": item.sessionId }, [
      el(doc, "div", { class: "ekdp-ck-card-top" }, [
        el(doc, "div", { class: "ekdp-ck-card-ident" }, [
          el(doc, "span", { class: `ekdp-ck-badge ${item.level === "suspected_stall" ? "is-warning" : "is-danger"}`, text: item.badgeLabel }),
          !isRelayFailed && item.relayTag ? el(doc, "span", { class: "ekdp-ck-badge is-accent", text: item.relayTag }) : null,
          item.keepaliveTag ? el(doc, "span", { class: "ekdp-ck-badge is-accent", text: item.keepaliveTag }) : null,
          item.recoveryTag ? el(doc, "span", { class: "ekdp-ck-badge is-warning", text: item.recoveryTag }) : null,
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-session-title",
            title: item.sessionTitle,
            text: item.sessionTitle,
            onClick: () => {
              if (isRelayFailed) void openRelayRunner({ closeMain });
              else void jumpToSession(item.sessionId, { closeMain });
            },
          }),
          item.cwdShort
            ? el(doc, "span", { class: "ekdp-ck-badge is-mono", title: item.cwd, text: item.cwdShort })
            : null,
        ]),
        item.sinceMs
          ? (() => {
              const isSilentLike = item.reasonCode === "silent" || item.reasonCode === "retrying"
                || (!item.reasonCode && item.kind === "TASK_STALLED");
              const prefix = isSilentLike ? "静默 " : "已持续 ";
              return el(doc, "span", {
                class: "ekdp-ck-timer",
                "data-ekdp-live-since": String(item.sinceMs),
                "data-ekdp-live-prefix": prefix,
                text: `${prefix}${formatDuration(item.durationMs)}`,
              });
            })()
          : null,
      ]),
      el(doc, "p", { class: "ekdp-ck-reason", text: item.reason }),
      issueEvidence(item) ? el(doc, "p", { class: "ekdp-ck-reason", text: issueEvidence(item) }) : null,
      subtaskList,
      cardError ? el(doc, "p", { class: "ekdp-ck-card-error", role: "alert", text: cardError }) : null,
      el(doc, "div", { class: "ekdp-ck-actions" }, actions),
    ]);
  }

  function renderRunningCard(doc, item, { closeMain }) {
    const isRelayOnly = item.source === "relay";
    const cardError = state.cardErrors.get(item.sessionId) || "";
    const metaBadges = [];
    if (item.relayTag) {
      metaBadges.push(el(doc, "span", { class: "ekdp-ck-badge is-accent", text: item.relayTag }));
    }
    if (item.keepaliveTag) {
      metaBadges.push(el(doc, "span", { class: "ekdp-ck-badge is-accent", text: item.keepaliveTag }));
    }
    if (item.recoveryTag) {
      metaBadges.push(el(doc, "span", { class: "ekdp-ck-badge is-warning", text: item.recoveryTag }));
    }
    if (item.model) {
      metaBadges.push(el(doc, "span", { class: "ekdp-ck-badge is-mono", text: item.model }));
    }
    if (item.activeTool) {
      metaBadges.push(el(doc, "span", { class: "ekdp-ck-badge is-accent is-mono", text: `工具 ${item.activeTool}` }));
    }
    if (item.isBackground || item.activeTaskCount > 0) {
      const label = item.activeTaskCount > 0 ? `后台任务 ${item.activeTaskCount}` : "后台任务";
      metaBadges.push(el(doc, "span", { class: "ekdp-ck-badge is-tabular", text: label }));
    }
    if (item.usage) {
      const ctxLabel = item.usage.percent !== null
        ? `上下文 ${item.usage.percent}% (${formatTokens(item.usage.contextTokens)}/${formatTokens(item.usage.contextLimit)})`
        : `上下文 ${formatTokens(item.usage.contextTokens)}`;
      const fillClass = item.usage.percent !== null && item.usage.percent >= 85
        ? " is-high"
        : (item.usage.percent !== null && item.usage.percent >= 65 ? " is-warn" : "");
      metaBadges.push(
        el(doc, "span", { class: "ekdp-ck-badge is-tabular" }, [
          el(doc, "span", { class: "ekdp-ck-context-wrap" }, [
            ctxLabel,
            item.usage.percent !== null
              ? el(doc, "span", { class: "ekdp-ck-context-bar", "aria-hidden": "true" }, [
                  el(doc, "span", {
                    class: `ekdp-ck-context-fill${fillClass}`,
                    style: `width:${Math.max(2, Math.min(100, item.usage.percent))}%`,
                  }),
                ])
              : null,
          ]),
        ]),
      );
    }

    const taskRows = item.activeTasks.map(task => el(doc, "div", { class: "ekdp-ck-subtask-row", "data-view-key": task.taskId }, [
      el(doc, "div", { class: "ekdp-ck-subtask-main" }, [
        el(doc, "span", { class: "ekdp-ck-subtask-title", text: `${taskKindLabel(task.kind)} · ${task.description}`, title: task.description }),
        el(doc, "span", { class: "ekdp-ck-subtask-meta", text: task.lastProgressMs ? `${task.label} · 最近进展 ${formatClock(task.lastProgressMs)}` : task.label }),
      ]),
      el(doc, "span", { class: "ekdp-ck-timer", "data-ekdp-live-since": task.startedAtMs, text: formatDuration(task.elapsedMs) }),
    ]));
    return el(doc, "article", { class: "ekdp-ck-card is-running", "data-ekdp-session-id": item.sessionId }, [
      el(doc, "div", { class: "ekdp-ck-card-top" }, [
        el(doc, "div", { class: "ekdp-ck-card-ident" }, [
          el(doc, "span", { class: "ekdp-ck-dot is-accent is-live", "aria-hidden": "true" }),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-session-title",
            title: item.sessionTitle,
            text: item.sessionTitle,
            onClick: () => {
              if (isRelayOnly) void openRelayRunner({ closeMain });
              else void jumpToSession(item.sessionId, { closeMain });
            },
          }),
          item.cwdShort
            ? el(doc, "span", { class: "ekdp-ck-badge is-mono", title: item.cwd, text: item.cwdShort })
            : null,
        ]),
        el(doc, "span", {
          class: "ekdp-ck-timer",
          "data-ekdp-live-since": String(item.startedAtMs),
          "data-ekdp-live-prefix": "已运行 ",
          text: `已运行 ${formatDuration(item.elapsedMs)}`,
        }),
      ]),
      metaBadges.length > 0 ? el(doc, "div", { class: "ekdp-ck-meta-strip" }, metaBadges) : null,
      isRelayOnly && item.relaySummary ? el(doc, "p", { class: "ekdp-ck-reason", text: item.relaySummary }) : null,
      taskRows.length > 0 ? el(doc, "div", { class: "ekdp-ck-subtasks" }, taskRows) : null,
      cardError ? el(doc, "p", { class: "ekdp-ck-card-error", role: "alert", text: cardError }) : null,
      el(doc, "div", { class: "ekdp-ck-actions" }, isRelayOnly
        ? [
            el(doc, "button", {
              type: "button",
              class: "ekdp-ck-btn is-xs is-primary",
              text: "看接力",
              onClick: () => void openRelayRunner({ closeMain }),
            }),
            ...(item.sessionId ? [el(doc, "button", {
              type: "button",
              class: "ekdp-ck-btn is-xs",
              disabled: state.busyActions.has(`open:${item.sessionId}`),
              text: "打开对话",
              onClick: () => void jumpToSession(item.sessionId, { closeMain }),
            })] : []),
          ]
        : [
            el(doc, "button", {
              type: "button",
              class: "ekdp-ck-btn is-xs",
              disabled: state.busyActions.has(`open:${item.sessionId}`),
              text: item.activeTaskCount ? "查看实时进展" : "打开对话",
              onClick: () => void jumpToSession(item.sessionId, { closeMain }),
            }),
            item.relayTag ? el(doc, "button", {
              type: "button",
              class: "ekdp-ck-btn is-xs",
              text: "看接力",
              onClick: () => void openRelayRunner({ closeMain }),
            }) : null,
            !item.isBackground ? renderConfirmableButton(doc, {
              confirmKey: `abort:${item.sessionId}`,
              busyKey: `abort:${item.sessionId}`,
              label: "中止回合",
              confirmLabel: "确认中止？",
              busyLabel: "中止中…",
              extraClass: "is-xs",
              onConfirm: () => abortSession(item.sessionId, item.sessionTitle),
            }) : null,
          ]),
    ]);
  }

  function renderHudApprovalRow(doc, item) {
    const isRelayGate = item.source === "relay";
    const busyKey = `approve:${item.key}`;
    const isBusy = state.busyActions.has(busyKey);
    const cardError = state.cardErrors.get(item.key) || state.cardErrors.get(item.sessionId) || "";
    const btns = [];
    if (isRelayGate) {
      btns.push(
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-primary is-xs",
          title: "打开任务接力确认交棒",
          text: "去确认",
          onClick: event => {
            event.stopPropagation();
            void openRelayRunner({ closeMain: false });
          },
        }),
      );
    } else {
      if (item.canDirectApprove) {
        btns.push(
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn is-approve is-xs",
            disabled: isBusy,
            text: isBusy ? "…" : "批准",
            onClick: event => {
              event.stopPropagation();
              void submitApproval(item, "approved");
            },
          }),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn is-danger is-xs",
            disabled: isBusy,
            text: isBusy ? "…" : "拒绝",
            onClick: event => {
              event.stopPropagation();
              void submitApproval(item, "rejected");
            },
          }),
        );
      }
      btns.push(
        el(doc, "button", {
          type: "button",
          class: `ekdp-ck-btn is-xs${item.canDirectApprove ? " ekdp-ck-hud-open-secondary" : ""}`,
          disabled: state.busyActions.has(`open:${item.sessionId}`),
          title: "打开对话",
          text: item.canDirectApprove ? "打开" : "打开对话",
          onClick: event => {
            event.stopPropagation();
            void jumpToSession(item.sessionId, { closeMain: false });
          },
        }),
      );
      if (item.relayTag) {
        btns.push(
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn is-xs",
            title: "打开任务接力",
            text: "接力",
            onClick: event => {
              event.stopPropagation();
              void openRelayRunner({ closeMain: false });
            },
          }),
        );
      }
    }

    const snippetText = cardError || truncateText(item.summary.replace(/\s+/g, " "), 120);
    return el(doc, "div", {
      class: "ekdp-ck-hud-item is-approval",
      title: isRelayGate ? "点击打开任务接力确认交棒" : "点击打开对话",
      "data-ekdp-approval-id": item.interactionId || item.key,
      "data-ekdp-session-id": item.sessionId,
      "data-ekdp-relay-item": isRelayGate ? "gate" : undefined,
      onClick: () => {
        if (isRelayGate) void openRelayRunner({ closeMain: false });
        else void jumpToSession(item.sessionId, { closeMain: false });
      },
    }, [
      el(doc, "div", { class: "ekdp-ck-hud-info" }, [
        el(doc, "div", { class: "ekdp-ck-hud-title-line" }, [
          el(doc, "span", { class: "ekdp-ck-badge is-warning is-mono", text: item.toolName }),
          !isRelayGate && item.relayTag ? el(doc, "span", { class: "ekdp-ck-badge is-accent", text: item.relayTag }) : null,
        item.keepaliveTag ? el(doc, "span", { class: "ekdp-ck-badge is-accent", text: item.keepaliveTag }) : null,
        item.recoveryTag ? el(doc, "span", { class: "ekdp-ck-badge is-warning", text: item.recoveryTag }) : null,
          item.kind === "question" ? el(doc, "span", { class: "ekdp-ck-badge", text: "等待回复" }) : null,
          el(doc, "span", { class: "ekdp-ck-hud-session", title: item.sessionTitle, text: item.sessionTitle }),
          el(doc, "span", {
            class: "ekdp-ck-timer",
            "data-ekdp-live-since": String(item.waitingSinceMs),
            text: formatDuration(item.waitingMs),
          }),
        ]),
        el(doc, "div", {
          class: `ekdp-ck-hud-snippet${cardError ? " is-error" : ""}`,
          title: cardError || item.summary,
          text: snippetText,
        }),
      ]),
      el(doc, "div", {
        class: "ekdp-ck-hud-btns",
        onClick: event => event.stopPropagation(),
      }, btns),
    ]);
  }

  function renderHudStalledRow(doc, item) {
    const isRelayFailed = item.source === "relay";
    const cardError = state.cardErrors.get(item.sessionId) || "";
    const snippetText = cardError || truncateText([item.reason, issueEvidence(item)].filter(Boolean).join(" · "), 160);
    return el(doc, "div", {
      class: `ekdp-ck-hud-item ${item.level === "suspected_stall" ? "is-suspected" : "is-stalled"}`,
      "data-view-key": item.key,
      title: isRelayFailed ? "点击打开任务接力处理" : "点击打开对话",
      "data-ekdp-session-id": item.sessionId,
      "data-ekdp-relay-item": isRelayFailed ? "failed" : undefined,
      onClick: () => {
        if (isRelayFailed) void openRelayRunner({ closeMain: false });
        else void jumpToSession(item.sessionId, { closeMain: false });
      },
    }, [
      el(doc, "div", { class: "ekdp-ck-hud-info" }, [
        el(doc, "div", { class: "ekdp-ck-hud-title-line" }, [
          el(doc, "span", { class: `ekdp-ck-badge ${item.level === "suspected_stall" ? "is-warning" : "is-danger"}`, text: item.badgeLabel }),
          !isRelayFailed && item.relayTag ? el(doc, "span", { class: "ekdp-ck-badge is-accent", text: item.relayTag }) : null,
          item.keepaliveTag ? el(doc, "span", { class: "ekdp-ck-badge is-accent", text: item.keepaliveTag }) : null,
          item.recoveryTag ? el(doc, "span", { class: "ekdp-ck-badge is-warning", text: item.recoveryTag }) : null,
          el(doc, "span", { class: "ekdp-ck-hud-session", title: item.sessionTitle, text: item.sessionTitle }),
          item.sinceMs
            ? el(doc, "span", {
                class: "ekdp-ck-timer",
                "data-ekdp-live-since": String(item.sinceMs),
                text: formatDuration(item.durationMs),
              })
            : null,
        ]),
        el(doc, "div", {
          class: `ekdp-ck-hud-snippet${cardError ? " is-error" : ""}`,
          title: cardError || [item.reason, issueEvidence(item)].filter(Boolean).join(" · "),
          text: snippetText,
        }),
      ]),
      el(doc, "div", {
        class: "ekdp-ck-hud-btns",
        onClick: event => event.stopPropagation(),
      }, isRelayFailed
        ? [
            el(doc, "button", {
              type: "button",
              class: "ekdp-ck-btn is-primary is-xs",
              title: "打开任务接力处理异常",
              text: "去处理",
              onClick: event => {
                event.stopPropagation();
                void openRelayRunner({ closeMain: false });
              },
            }),
          ]
        : [
            el(doc, "button", {
              type: "button",
              class: "ekdp-ck-btn is-xs",
              disabled: state.busyActions.has(`open:${item.sessionId}`),
              title: progressActionLabel(item),
              text: item.reasonCode === "approval" ? "去确认" : "打开",
              onClick: event => {
                event.stopPropagation();
                void jumpToSession(item.sessionId, { closeMain: false });
              },
            }),
            item.relayTag ? el(doc, "button", {
              type: "button",
              class: "ekdp-ck-btn is-xs",
              title: "打开任务接力",
              text: "接力",
              onClick: event => {
                event.stopPropagation();
                void openRelayRunner({ closeMain: false });
              },
            }) : null,
            item.source === "guard" || item.guardDetails ? el(doc, "button", {
              type: "button", class: "ekdp-ck-btn is-xs", text: "详情", title: "打开防卡死提醒详情",
              onClick: event => {
                event.stopPropagation();
                void ctx.commands?.invoke?.(COMMAND_GUARD_OPEN)?.catch(() => showHudHint("防卡死提醒暂不可用"));
              },
            }) : item.evidenceSource ? el(doc, "button", {
              type: "button", class: "ekdp-ck-btn is-xs", text: "证据", title: "查看异常证据",
              onClick: event => { event.stopPropagation(); showHudHint([item.reason, issueEvidence(item)].filter(Boolean).join(" · ")); },
            }) : item.canAbortSession
              ? renderConfirmableButton(doc, {
                  confirmKey: `abort:${item.sessionId}`,
                  busyKey: `abort:${item.sessionId}`,
                  label: "中止",
                  confirmLabel: "确认？",
                  busyLabel: "…",
                  extraClass: "is-xs",
                  stopPropagation: true,
                  onConfirm: () => abortSession(item.sessionId, item.sessionTitle),
                })
              : null,
          ]),
    ]);
  }

  function renderHudRunningRow(doc, item) {
    const isRelayOnly = item.source === "relay";
    const cardError = state.cardErrors.get(item.sessionId) || "";
    const hasBg = Boolean(item.isBackground || item.activeTaskCount > 0);
    const bgLabel = item.activeTaskCount > 0 ? `后台任务 ${item.activeTaskCount}` : "后台任务";
    const meta = [
      item.model || "",
      item.activeTool ? `执行 ${item.activeTool}` : "",
      item.activeTaskCount > 0 ? `${item.activeTaskCount} 个后台任务` : "",
    ].filter(Boolean).join(" · ") || (item.isBackground ? "后台任务运行中" : "对话运行中");
    const task = item.activeTasks.find(task => task.elapsedMs >= (task.thresholdMs || 15 * 60_000)) || item.activeTasks[0];
    const snippetText = cardError || (isRelayOnly ? (item.relaySummary || meta) : (task ? `${taskKindLabel(task.kind)} · ${task.label}` : meta));
    return el(doc, "div", {
      class: `ekdp-ck-hud-item is-running${item.isBackground ? " is-background" : ""}`,
      title: isRelayOnly ? "点击打开任务接力" : "点击打开对话",
      "data-ekdp-session-id": item.sessionId,
      "data-ekdp-relay-item": isRelayOnly ? "running" : undefined,
      onClick: () => {
        if (isRelayOnly) void openRelayRunner({ closeMain: false });
        else void jumpToSession(item.sessionId, { closeMain: false });
      },
    }, [
      el(doc, "div", { class: "ekdp-ck-hud-info" }, [
        el(doc, "div", { class: "ekdp-ck-hud-title-line" }, [
          el(doc, "span", { class: "ekdp-ck-dot is-accent is-live", "aria-hidden": "true" }),
          item.relayTag ? el(doc, "span", { class: "ekdp-ck-badge is-accent", text: item.relayTag }) : null,
          hasBg ? el(doc, "span", { class: "ekdp-ck-badge is-accent is-tabular", text: bgLabel }) : null,
          el(doc, "span", { class: "ekdp-ck-hud-session", title: item.sessionTitle, text: item.sessionTitle }),
          el(doc, "span", {
            class: "ekdp-ck-timer",
            "data-ekdp-live-since": String(item.startedAtMs),
            text: formatDuration(item.elapsedMs),
          }),
        ]),
        el(doc, "div", {
          class: `ekdp-ck-hud-snippet${cardError ? " is-error" : ""}`,
          title: snippetText,
          text: snippetText,
        }),
      ]),
      el(doc, "div", {
        class: "ekdp-ck-hud-btns",
        onClick: event => event.stopPropagation(),
      }, isRelayOnly
        ? [
            el(doc, "button", {
              type: "button",
              class: "ekdp-ck-btn is-xs",
              title: "打开任务接力",
              text: "看接力",
              onClick: event => {
                event.stopPropagation();
                void openRelayRunner({ closeMain: false });
              },
            }),
          ]
        : [
            el(doc, "button", {
              type: "button",
              class: "ekdp-ck-btn is-xs",
              disabled: state.busyActions.has(`open:${item.sessionId}`),
              title: item.activeTaskCount ? "查看实时进展" : "打开对话",
              text: item.activeTaskCount ? "进展" : "打开",
              onClick: event => {
                event.stopPropagation();
                void jumpToSession(item.sessionId, { closeMain: false });
              },
            }),
            item.relayTag ? el(doc, "button", {
              type: "button",
              class: "ekdp-ck-btn is-xs",
              title: "打开任务接力",
              text: "接力",
              onClick: event => {
                event.stopPropagation();
                void openRelayRunner({ closeMain: false });
              },
            }) : null,
          ]),
    ]);
  }

  return { renderApprovalCard, renderStalledCard, renderRunningCard, renderHudApprovalRow, renderHudStalledRow, renderHudRunningRow };
}

import { formatClock, formatDuration, formatTokens, parseTimestampMs, truncateText } from "../model/format.js";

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
import { reconcileViewChildren } from "../state/store.js";
import { COMMAND_GUARD_OPEN } from "../model/guard-alerts.js";
import { canDismissIssue, canSnoozeIssue } from "../state/ignored-issues.js";
import { taskInstanceKey } from "../model/task-failure.js";

export function hudRunningSnippet(item) {
  const meta = [
    item.model || "",
    item.activeTool ? `执行 ${item.activeTool}` : "",
    item.coverageLimited ? "详情覆盖不足" : "",
    item.activeTaskCount > 0 ? `${item.activeTaskCount} 个后台任务` : "",
  ].filter(Boolean).join(" · ") || (item.isBackground ? "后台任务运行中" : "对话运行中");
  const task = item.activeTasks.find(task => task.elapsedMs >= (task.thresholdMs || 15 * 60_000)) || item.activeTasks[0];
  return (item.source === "relay" ? (item.relaySummary || meta) : (task ? `${taskKindLabel(task.kind)} · ${task.label}` : meta));
}

function liveClock(sinceMs, prefix = "", fallback = "0s") {
  if (!(sinceMs > 0)) return { text: fallback };
  return {
    "data-ekdp-live-since": String(sinceMs),
    "data-ekdp-live-prefix": prefix || undefined,
    text: `${prefix}${formatDuration(Math.max(0, Date.now() - sinceMs))}`,
  };
}

export function stoppableTasks(item) {
  return item.level === "suspected_stall" ? [] : (item.stalledTasks || [])
    .filter(task => task.active && task.detached !== false && task.reasonCode !== "approval");
}

export function stopTaskKey(sessionId, task) {
  return "stop-task:" + taskInstanceKey({ ...task, sessionId, reasonCode: task.reasonCode || "error" });
}

export const HOLD_SCOPE_ON = "仅暂停本会话的自动保活、自动压缩、限流后自动继续和绑定定时投递，1 小时后自动恢复。不停止已有任务，不拦手动输入或续跑，不影响官方自身、其他插件或新会话。";
export const HOLD_SCOPE_OFF = "仅恢复本会话的自动保活、自动压缩、限流后自动继续和绑定定时投递。";

export function canHoldSession(item) {
  return Boolean(item && item.sessionId && item.source !== "relay");
}

function readActiveSessionId(ctx) {
  try {
    const id = typeof ctx?.sessions?.activeId === "function" ? ctx.sessions.activeId() : ctx?.activeSessionId?.();
    return typeof id === "string" ? id.trim() : "";
  } catch {
    return "";
  }
}

export function canOpenBeside(ctx, item) {
  if (typeof ctx?.sessions?.openBeside !== "function") return false;
  if (!item || item.source === "relay") return false;
  const targetId = typeof item.sessionId === "string" ? item.sessionId.trim() : "";
  if (!targetId) return false;
  const activeId = readActiveSessionId(ctx);
  return Boolean(activeId && activeId !== targetId);
}

export function holdBusyKey(sessionId) {
  return `hold:${sessionId}`;
}

export function holdConfirmKey(sessionId, held, revision) {
  return `hold:${encodeURIComponent(String(revision))}:${held ? "1" : "0"}:${encodeURIComponent(String(sessionId))}`;
}

export function shortSessionId(sessionId) {
  const s = typeof sessionId === "string" ? sessionId.trim() : "";
  if (!s) return "";
  return s.length <= 14 ? s : `${s.slice(0, 8)}…${s.slice(-4)}`;
}

export function formatHoldUntil(raw) {
  const ms = parseTimestampMs(raw);
  if (!(ms > 0)) return "";
  const now = new Date();
  const target = new Date(ms);
  const sameDay = now.getFullYear() === target.getFullYear()
    && now.getMonth() === target.getMonth()
    && now.getDate() === target.getDate();
  const pad = v => String(v).padStart(2, "0");
  const hhmm = `${pad(target.getHours())}:${pad(target.getMinutes())}`;
  return sameDay ? hhmm : `${pad(target.getMonth() + 1)}-${pad(target.getDate())} ${hhmm}`;
}

export function getSessionHoldState(state, sessionId) {
  const snapshot = state?.sessionHolds;
  const available = Boolean(
    snapshot && typeof snapshot === "object"
    && typeof snapshot.revision === "string"
    && Array.isArray(snapshot.items),
  );
  const busyKey = holdBusyKey(sessionId);
  if (!available) {
    return { available: false, revision: null, held: false, until: "", busyKey };
  }
  const entry = snapshot.items.find(item => item && typeof item.id === "string" && item.id === sessionId) || null;
  return {
    available: true,
    revision: snapshot.revision,
    held: Boolean(entry),
    until: entry && typeof entry.until === "string" ? entry.until : "",
    busyKey,
  };
}

export function renderHoldConfirmBox(doc, { targetHeld, onConfirm, onCancel, stopPropagation = false }) {
  return el(doc, "div", {
    class: "ekdp-ck-hold-confirm",
    role: "group",
    "aria-label": targetHeld ? "确认暂停 1 小时" : "确认恢复自动",
    onKeyDown: event => {
      if (event?.key === "Escape") {
        event.stopPropagation?.();
        onCancel();
      }
    },
  }, [
    el(doc, "p", {
      class: "ekdp-ck-hold-confirm-text",
      text: targetHeld ? HOLD_SCOPE_ON : HOLD_SCOPE_OFF,
    }),
    el(doc, "div", { class: "ekdp-ck-actions" }, [
      el(doc, "button", {
        type: "button",
        class: "ekdp-ck-btn is-primary is-xs",
        text: targetHeld ? "确认暂停" : "确认恢复",
        onClick: event => {
          if (stopPropagation) event?.stopPropagation?.();
          onConfirm();
        },
      }),
      el(doc, "button", {
        type: "button",
        class: "ekdp-ck-btn is-ghost is-xs",
        text: "取消",
        onClick: event => {
          if (stopPropagation) event?.stopPropagation?.();
          onCancel();
        },
      }),
    ]),
  ]);
}

function renderVerificationReceipt(doc, item) {
  const v = item?.verification;
  if (!v || typeof v !== "object") return null;
  const label = typeof v.label === "string" ? v.label.trim() : "";
  if (!label) return null;
  const tone = v.tone === "ok" || v.tone === "error" || v.tone === "unknown" ? v.tone : "unknown";
  const toneClass = tone === "ok" ? "is-success" : tone === "error" ? "is-danger" : "";
  const badgeText = tone === "ok" ? "验证通过" : tone === "error" ? "验证失败" : "验证待核";
  const note = tone === "ok"
    ? "仅最近一次检查"
    : tone === "error"
      ? "仅最近一次检查"
      : "结果未确认";
  const title = tone === "ok"
    ? "仅表示最近一次检查通过，不代表整个任务完成。"
    : tone === "error"
      ? "最近一次检查失败，请看输出。"
      : "最近一次检查结果未知，请再核对。";
  return el(doc, "div", { class: `ekdp-ck-verify ${toneClass}`.trim(), title }, [
    el(doc, "span", { class: `ekdp-ck-badge ${toneClass}`.trim(), text: badgeText }),
    el(doc, "span", { class: "ekdp-ck-verify-label", text: label }),
    el(doc, "span", { class: "ekdp-ck-verify-note", text: note }),
  ]);
}

// Keep evidence by reference, never serialize a session view. The clocks are
// live nodes: their start times, rather than their ticking values, affect DOM.
const rowVersions = new WeakMap();
function rowSignature(item, state, ctx = null) {
  const { evidence, activeTasks, stalledTasks, elapsedMs, durationMs, waitingMs, ...fields } = item;
  const action = key => [state.confirmKey === key, state.busyActions.has(key), state.readback.has(key)];
  const active = activeTasks && !stalledTasks ? activeTasks.map(task => [
    task.agentId, task.taskId, task.kind, task.description, task.label, task.lastProgressMs, task.startedAtMs,
    task.elapsedMs >= (task.thresholdMs || 15 * 60_000),
  ]) : null;
  const stops = stoppableTasks(item).map(task => {
    const key = stopTaskKey(item.sessionId, task);
    return [key, task.description, task.kind, task.status, action(key)];
  });
  const holdState = canHoldSession(item) ? getSessionHoldState(state, item.sessionId) : null;
  const holdUntilMs = holdState?.held ? parseTimestampMs(holdState.until) : 0;
  const holdExpired = holdUntilMs > 0 && holdUntilMs <= Date.now();
  const holdSig = holdState ? [
    holdState.available,
    holdState.revision,
    holdState.held,
    holdState.until,
    holdExpired,
    holdState.held && holdState.available && state.confirmKey === holdConfirmKey(item.sessionId, false, holdState.revision),
    state.busyActions.has(holdState.busyKey),
    state.readback.has(holdState.busyKey),
  ] : null;
  const besideEligible = ctx ? canOpenBeside(ctx, item) : false;
  return JSON.stringify([fields, active, stops, canDismissIssue(item), canSnoozeIssue(item),
    state.cardErrors.get(item.key), state.cardErrors.get(item.sessionId), state.expandedSummaries.has(item.key),
    action("open:" + item.sessionId), action("beside:" + item.sessionId), action("approve:" + item.key), action("abort:" + item.sessionId), holdSig, besideEligible]);
}

// Pass connected rows directly to the shared coordinator. Never move them
// through a detached staging parent (which would drop focus and selection).
export function reconcileCardRows(parent, prefix, rows, state, closeMain = false, ctx = null) {
  const existing = new Map([...parent.children].map(node => [node.getAttribute("data-view-key"), node]));
  const versions = [];
  const nodes = rows.map(([item, render]) => {
    const previous = existing.get(item.key);
    const version = rowVersions.get(previous);
    const signature = rowSignature(item, state, ctx);
    versions.push({ signature, evidence: item.evidence, render });
    if (version?.signature === signature && version.render === render && version.evidence === item.evidence) {
      return previous;
    }
    const node = render(parent.ownerDocument, item, { closeMain });
    node.setAttribute("data-view-key", item.key);
    return node;
  });
  reconcileViewChildren(parent, [...prefix, ...nodes]);
  // The coordinator may have patched the old node with the new handlers.
  versions.forEach((version, i) => rowVersions.set(parent.children[prefix.length + i], version));
}

export function createCockpitCards({ ctx, state, clearConfirm, armConfirm, notifyRender, submitApproval, jumpToSession, stopBackgroundTask, setNotice, abortSession, showHudHint, openRelayRunner, dismissIssue, snoozeIssue, setSessionHold }) {
  async function openSessionBeside(sessionId) {
    const busyKey = `beside:${sessionId}`;
    if (state.busyActions.has(busyKey)) return;
    if (typeof ctx?.sessions?.openBeside !== "function") {
      setNotice?.("当前环境不支持与当前会话并排打开", "warning");
      return;
    }
    state.busyActions.add(busyKey);
    notifyRender();
    try {
      const result = await ctx.sessions.openBeside(sessionId);
      if (result === false || (result && typeof result === "object" && result.ok === false)) {
        const reason = typeof result?.error === "string"
          ? result.error.trim()
          : typeof result?.message === "string"
            ? result.message.trim()
            : typeof result?.reason === "string"
              ? result.reason.trim()
              : "";
        setNotice?.(reason ? `并排打开失败：${reason}` : "无法与当前会话并排打开", "warning");
      }
    } catch (error) {
      const message = typeof error?.message === "string"
        ? error.message.trim()
        : (typeof error === "string" ? error.trim() : "");
      setNotice?.(message ? `并排打开失败：${message}` : "无法与当前会话并排打开", "danger");
    } finally {
      state.busyActions.delete(busyKey);
      notifyRender();
    }
  }

  function buildOpenBesideButton(doc, item, { extraClass = "" } = {}) {
    if (!canOpenBeside(ctx, item)) return null;
    const busyKey = `beside:${item.sessionId}`;
    return el(doc, "button", {
      type: "button",
      class: `ekdp-ck-btn ${extraClass}`.trim(),
      disabled: state.busyActions.has(busyKey),
      title: "与当前会话并排打开",
      text: "并排",
      onClick: event => {
        event?.stopPropagation?.();
        void openSessionBeside(item.sessionId);
      },
      onDblClick: event => {
        event?.stopPropagation?.();
      },
    });
  }

  function renderHoldBadge(doc, item) {
    if (!canHoldSession(item)) return null;
    const holdState = getSessionHoldState(state, item.sessionId);
    if (!holdState.held) return null;
    const untilText = formatHoldUntil(holdState.until);
    const ms = parseTimestampMs(holdState.until);
    const expired = ms > 0 && ms <= Date.now();
    const label = untilText ? (expired ? `暂停已到 ${untilText}` : `已暂停至 ${untilText}`) : "已暂停";
    const note = expired
      ? `暂停已到 ${untilText}，可点恢复自动。`
      : untilText
        ? `已暂停至 ${untilText}，到期自动恢复，也可提前恢复。`
        : "已暂停，可随时恢复自动。";
    return el(doc, "span", {
      class: "ekdp-ck-badge is-warning",
      title: `${note}${HOLD_SCOPE_ON}`,
      text: label,
    });
  }

  function buildHoldControls(doc, item, { extraClass = "is-xs" } = {}) {
    if (!canHoldSession(item)) return { button: null, confirm: null };
    const id = item.sessionId;
    const holdState = getSessionHoldState(state, id);
    const busyKey = holdState.busyKey;
    const isBusy = state.busyActions.has(busyKey);
    const isReadback = state.readback.has(busyKey);
    if (!holdState.available) {
      return {
        button: el(doc, "button", {
          type: "button",
          class: `ekdp-ck-btn is-ghost ${extraClass}`.trim(),
          disabled: true,
          title: "暂停状态未就绪，暂不可操作",
          text: isReadback ? "更新中…" : isBusy ? "处理中…" : "暂停 1h",
        }),
        confirm: null,
      };
    }
    const armedRevision = holdState.revision;
    if (!holdState.held) {
      const label = isReadback ? "更新中…" : isBusy ? "暂停中…" : "暂停 1h";
      const button = el(doc, "button", {
        type: "button",
        class: `ekdp-ck-btn is-ghost ${extraClass}`.trim(),
        disabled: isBusy,
        title: `点击立即暂停 1 小时。${HOLD_SCOPE_ON}`,
        text: label,
        onClick: () => {
          const latest = getSessionHoldState(state, id);
          if (!latest.available || state.busyActions.has(busyKey) || state.readback.has(busyKey)) return;
          if (latest.revision !== armedRevision || latest.held) {
            clearConfirm();
            notifyRender();
            return;
          }
          if (state.confirmKey) clearConfirm();
          void setSessionHold?.(id, true);
        },
      });
      return { button, confirm: null };
    }
    const untilText = formatHoldUntil(holdState.until);
    const untilMs = parseTimestampMs(holdState.until);
    const expired = untilMs > 0 && untilMs <= Date.now();
    const confirmKey = holdConfirmKey(id, false, armedRevision);
    const isArmed = state.confirmKey === confirmKey && !isBusy && !isReadback;
    const idleLabel = untilText && !expired ? "提前恢复" : "恢复自动";
    const label = isReadback ? "更新中…" : isBusy ? "恢复中…" : idleLabel;
    const heldTitle = expired
      ? `暂停已到 ${untilText}，点击确认后恢复。${HOLD_SCOPE_OFF}`
      : untilText
        ? `已暂停至 ${untilText}，点击确认后提前恢复。${HOLD_SCOPE_OFF}`
        : `点击确认后恢复自动。${HOLD_SCOPE_OFF}`;
    const button = el(doc, "button", {
      type: "button",
      class: `ekdp-ck-btn is-ghost ${extraClass}${isArmed ? " is-active" : ""}`.trim(),
      disabled: isBusy,
      "aria-expanded": isArmed ? "true" : "false",
      title: heldTitle,
      text: label,
      onClick: () => {
        const latest = getSessionHoldState(state, id);
        if (!latest.available || state.busyActions.has(busyKey) || state.readback.has(busyKey)) return;
        if (!latest.held) {
          clearConfirm();
          notifyRender();
          return;
        }
        const nextKey = holdConfirmKey(id, false, latest.revision);
        if (state.confirmKey === nextKey) {
          clearConfirm();
          notifyRender();
          return;
        }
        armConfirm(nextKey);
      },
    });
    const confirm = isArmed ? renderHoldConfirmBox(doc, {
      targetHeld: false,
      onConfirm: () => {
        const latest = getSessionHoldState(state, id);
        if (!latest.available || latest.revision !== armedRevision || !latest.held) {
          clearConfirm();
          notifyRender();
          return;
        }
        if (state.confirmKey !== confirmKey || state.busyActions.has(busyKey) || state.readback.has(busyKey)) return;
        void setSessionHold?.(id, false);
      },
      onCancel: () => {
        clearConfirm();
        notifyRender();
      },
    }) : null;
    return { button, confirm };
  }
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
      text: state.readback.has(busyKey) ? "更新中…" : isBusy ? busyLabel : label,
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
      const besideBtn = buildOpenBesideButton(doc, item);
      if (besideBtn) actionButtons.push(besideBtn);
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
    const holdParts = isRelayGate ? { button: null, confirm: null } : buildHoldControls(doc, item);
    if (holdParts.button) actionButtons.push(holdParts.button);

    const detailNodes = [
      el(doc, "div", { class: "ekdp-ck-tool-row" }, [
        el(doc, "span", { class: "ekdp-ck-badge is-warning is-mono", text: item.toolName }),
        isRelayGate ? el(doc, "span", { class: "ekdp-ck-badge is-warning", text: "等待交棒确认" }) : null,
        !isRelayGate && item.relayTag ? el(doc, "span", { class: "ekdp-ck-badge is-accent", text: item.relayTag }) : null,
        item.keepaliveTag ? el(doc, "span", { class: "ekdp-ck-badge is-accent", text: item.keepaliveTag }) : null,
        item.recoveryTag ? el(doc, "span", { class: "ekdp-ck-badge is-warning", text: item.recoveryTag }) : null,
        renderHoldBadge(doc, item),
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
        el(doc, "span", { class: "ekdp-ck-timer", ...liveClock(item.waitingSinceMs, "已等 ") }),
      ]),
      el(doc, "div", { class: "ekdp-ck-detail-box" }, detailNodes),
      item.overlap ? el(doc, "div", { class: "ekdp-ck-meta", text: `另有会话编辑过其中 ${item.overlap} 个文件`, title: "根据各会话最近回合的编辑记录核对，未判断 Git 冲突。" }) : null,
      renderVerificationReceipt(doc, item),
      cardError ? el(doc, "p", { class: "ekdp-ck-card-error", role: "alert", text: cardError }) : null,
      el(doc, "div", { class: "ekdp-ck-actions" }, actionButtons),
      holdParts.confirm,
    ]);
  }

  function renderStalledCard(doc, item, { closeMain }) {
    const cardError = state.cardErrors.get(item.sessionId) || "";
    const suspected = item.level === "suspected_stall";
    const tasksToShow = stoppableTasks(item);

    const subtaskList = tasksToShow.length > 0
      ? el(doc, "div", { class: "ekdp-ck-subtasks" }, tasksToShow.map(task => {
          const confirmKey = stopTaskKey(item.sessionId, task);
          const busyKey = confirmKey;
          return el(doc, "div", { class: "ekdp-ck-subtask-row" }, [
            el(doc, "div", { class: "ekdp-ck-subtask-main" }, [
              el(doc, "span", { class: "ekdp-ck-subtask-title", title: task.description, text: `${taskKindLabel(task.kind)} · ${task.description}` }),
              el(doc, "span", {
                class: "ekdp-ck-subtask-meta",
                ...liveClock(task.startedAtMs, "后台任务已运行 ", `状态：${task.status}`),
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
    const besideBtn = isRelayFailed ? null : buildOpenBesideButton(doc, item);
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
          ...(besideBtn ? [besideBtn] : []),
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

    if (!isRelayFailed && canDismissIssue(item)) {
      actions.push(el(doc, "button", {
        type: "button",
        class: "ekdp-ck-btn is-ghost is-xs ekdp-ck-hud-nodrag",
        "data-ekdp-hud-action": "dismiss-issue",
        title: "忽略此报错（同一次故障不再提示）",
        "aria-label": `忽略此报错：${item.taskId || item.sessionTitle}`,
        text: "忽略",
        onClick: event => {
          event?.stopPropagation?.();
          void dismissIssue?.(item);
        },
      }));
    } else if (!isRelayFailed && canSnoozeIssue(item)) {
      actions.push(el(doc, "button", {
        type: "button",
        class: "ekdp-ck-btn is-ghost is-xs ekdp-ck-hud-nodrag",
        "data-ekdp-hud-action": "snooze-issue",
        title: "暂缓提醒 15 分钟，到期后自动恢复",
        "aria-label": "暂缓 15 分钟",
        text: "暂缓 15 分钟",
        onClick: event => {
          event?.stopPropagation?.();
          void snoozeIssue?.(item);
        },
      }));
    }
    const holdParts = isRelayFailed ? { button: null, confirm: null } : buildHoldControls(doc, item);
    if (holdParts.button) actions.push(holdParts.button);

    return el(doc, "article", { class: `ekdp-ck-card ${suspected ? "is-suspected" : "is-stalled"}`, "data-view-key": item.key, "data-ekdp-session-id": item.sessionId }, [
      el(doc, "div", { class: "ekdp-ck-card-top" }, [
        el(doc, "div", { class: "ekdp-ck-card-ident" }, [
          el(doc, "span", { class: `ekdp-ck-badge ${item.level === "suspected_stall" ? "is-warning" : "is-danger"}`, text: item.badgeLabel }),
          !isRelayFailed && item.relayTag ? el(doc, "span", { class: "ekdp-ck-badge is-accent", text: item.relayTag }) : null,
          item.keepaliveTag ? el(doc, "span", { class: "ekdp-ck-badge is-accent", text: item.keepaliveTag }) : null,
          item.recoveryTag ? el(doc, "span", { class: "ekdp-ck-badge is-warning", text: item.recoveryTag }) : null,
          renderHoldBadge(doc, item),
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
              return el(doc, "span", { class: "ekdp-ck-timer", ...liveClock(item.sinceMs, prefix) });
            })()
          : null,
      ]),
      el(doc, "p", { class: "ekdp-ck-reason", text: item.reason }),
      issueEvidence(item) ? el(doc, "p", { class: "ekdp-ck-reason", text: issueEvidence(item) }) : null,
      item.overlap ? el(doc, "div", { class: "ekdp-ck-meta", text: `另有会话编辑过其中 ${item.overlap} 个文件`, title: "根据各会话最近回合的编辑记录核对，未判断 Git 冲突。" }) : null,
      renderVerificationReceipt(doc, item),
      subtaskList,
      cardError ? el(doc, "p", { class: "ekdp-ck-card-error", role: "alert", text: cardError }) : null,
      el(doc, "div", { class: "ekdp-ck-actions" }, actions),
      holdParts.confirm,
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
    const runningHoldBadge = renderHoldBadge(doc, item);
    if (runningHoldBadge) {
      metaBadges.push(runningHoldBadge);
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
    if (item.coverageLimited) {
      metaBadges.push(el(doc, "span", { class: "ekdp-ck-badge is-warning", text: "详情覆盖不足" }));
    }
    if (item.subtaskErrorCount > 0) {
      metaBadges.push(el(doc, "span", { class: "ekdp-ck-badge is-danger is-tabular", text: `子任务异常 ${item.subtaskErrorCount}` }));
    }
    if (item.subtaskConcernCount > 0) {
      metaBadges.push(el(doc, "span", { class: "ekdp-ck-badge is-warning is-tabular", text: `关注 ${item.subtaskConcernCount}` }));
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
      el(doc, "span", { class: "ekdp-ck-timer", ...liveClock(task.startedAtMs) }),
    ]));
    const holdParts = isRelayOnly ? { button: null, confirm: null } : buildHoldControls(doc, item);
    const besideBtn = isRelayOnly ? null : buildOpenBesideButton(doc, item, { extraClass: "is-xs" });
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
        el(doc, "span", { class: "ekdp-ck-timer", ...liveClock(item.startedAtMs, "已运行 ") }),
      ]),
      metaBadges.length > 0 ? el(doc, "div", { class: "ekdp-ck-meta-strip" }, metaBadges) : null,
      item.overlap ? el(doc, "div", { class: "ekdp-ck-meta", text: `另有会话编辑过其中 ${item.overlap} 个文件`, title: "根据各会话最近回合的编辑记录核对，未判断 Git 冲突。" }) : null,
      renderVerificationReceipt(doc, item),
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
            besideBtn,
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
            holdParts.button,
          ]),
      holdParts.confirm,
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
          el(doc, "span", { class: "ekdp-ck-timer", ...liveClock(item.waitingSinceMs) }),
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
            ? el(doc, "span", { class: "ekdp-ck-timer", ...liveClock(item.sinceMs) })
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
            canDismissIssue(item) ? el(doc, "button", {
              type: "button",
              class: "ekdp-ck-btn is-ghost is-xs ekdp-ck-hud-nodrag",
              "data-ekdp-hud-action": "dismiss-issue",
              title: "忽略此报错（同一次故障不再提示）",
              "aria-label": `忽略此报错：${item.taskId || item.sessionTitle}`,
              text: "忽略",
              onClick: event => {
                event.stopPropagation();
                void dismissIssue?.(item);
              },
            }) : canSnoozeIssue(item) ? el(doc, "button", {
              type: "button",
              class: "ekdp-ck-btn is-ghost is-xs ekdp-ck-hud-nodrag",
              "data-ekdp-hud-action": "snooze-issue",
              title: "暂缓提醒 15 分钟，到期后自动恢复",
              "aria-label": "暂缓 15 分钟",
              text: "暂缓 15 分钟",
              onClick: event => {
                event.stopPropagation();
                void snoozeIssue?.(item);
              },
            }) : null,
          ]),
    ]);
  }

  function renderHudRunningRow(doc, item) {
    const isRelayOnly = item.source === "relay";
    const cardError = state.cardErrors.get(item.sessionId) || "";
    const hasBg = Boolean(item.isBackground || item.activeTaskCount > 0);
    const bgLabel = item.activeTaskCount > 0 ? `后台任务 ${item.activeTaskCount}` : "后台任务";
    const snippetText = cardError || hudRunningSnippet(item);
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
          item.keepaliveTag ? el(doc, "span", { class: "ekdp-ck-badge is-accent", text: item.keepaliveTag }) : null,
          item.recoveryTag ? el(doc, "span", { class: "ekdp-ck-badge is-warning", text: item.recoveryTag }) : null,
          hasBg ? el(doc, "span", { class: "ekdp-ck-badge is-accent is-tabular", text: bgLabel }) : null,
          item.subtaskErrorCount > 0 ? el(doc, "span", { class: "ekdp-ck-badge is-danger is-tabular", text: `子任务异常 ${item.subtaskErrorCount}` }) : null,
          item.subtaskConcernCount > 0 ? el(doc, "span", { class: "ekdp-ck-badge is-warning is-tabular", text: `关注 ${item.subtaskConcernCount}` }) : null,
          el(doc, "span", { class: "ekdp-ck-hud-session", title: item.sessionTitle, text: item.sessionTitle }),
          el(doc, "span", { class: "ekdp-ck-timer", ...liveClock(item.startedAtMs) }),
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

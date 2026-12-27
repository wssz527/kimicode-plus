import STYLES from "../styles/guard.css";
import { formatDuration, formatTokens, formatClock, formatDateTime, truncateText, formatHitRateLabel } from "../model/format.js";
import { el, createSvg, observeHostTheme, ICONS } from "./dom.js";
import { GUARD_INTRO, guardEmptyTitle } from "./onboarding.js";
import { taskActionLabel } from "../services/actions.js";
import { reconcileViewChildren } from "../../../build/shared/view.js";

function summarizeScanError(scanError) {
  const raw = typeof scanError === "string" ? scanError : "";
  if (/^巡检失败/.test(raw)) return "本次检查未完成，请稍后重试。";
  const labels = [];
  if (/会话列表|sessions\.list/i.test(raw)) labels.push("会话列表");
  if (/对话|历史|sessions\.(?:view|history)/i.test(raw)) labels.push("对话内容");
  if (/任务|tasks\.list/i.test(raw)) labels.push("后台任务");
  if (/缓存|cache\./i.test(raw)) labels.push("缓存数据");
  if (labels.length === 0) return "部分数据暂时未获取，请稍后重试。";
  const unique = [...new Set(labels)];
  return `${unique.slice(0, 2).join("、")}${unique.length > 2 ? "等" : ""}暂时未获取，请稍后重试。`;
}

export function createGuardPanel({ ctx, state, panelRenderers, setPanelRoot, getVisibleAlerts, getMutedCount, runScan, auditLimit,
  abortSessionTurn, stopTaskAction, openSession, dismissAlert, snoozeTaskAlert, toggleBanner, toggleCockpitLink, restoreMutedAlerts, persistAuditLog, notifyUI }) {
  function renderAlertCard(doc, alert) {
    const busy = state.busyKeys.has(alert.id);
    const isHigh = alert.severity === "high";
    const kindLabel = alert.kind === "TOOL_LOOP" ? "工具连续失败"
      : alert.kind === "TASK_STALLED" ? alert.label : "缓存命中下降";

    const top = el(doc, "div", { class: "guard-card-top" }, [
      el(doc, "div", { class: "guard-card-badges" }, [
        el(doc, "span", {
          class: `guard-badge ${isHigh ? "is-high" : "is-warning"}`,
          text: isHigh ? "已确认异常" : "关注",
        }),
        el(doc, "span", { class: "guard-badge is-neutral", text: kindLabel }),
      ]),
      el(doc, "span", { class: "guard-card-time", text: formatClock(alert.at) }),
    ]);

    const bodyNodes = [];
    const actionNodes = [];

    if (alert.kind === "TOOL_LOOP") {
      bodyNodes.push(
        el(doc, "div", { class: "guard-card-title", text: `${alert.toolName} 连续失败 ${alert.failCount} 次` }),
        el(doc, "dl", { class: "guard-kv" }, [
          el(doc, "dt", { text: "所属会话" }),
          el(doc, "dd", { text: alert.sessionTitle }),
          el(doc, "dt", { text: "失败次数" }),
          el(doc, "dd", { text: `${alert.failCount} 次（阈值 ${alert.threshold} 次）` }),
        ]),
        el(doc, "div", { class: "guard-summary-box", text: alert.summary }),
      );
      actionNodes.push(
        el(doc, "button", {
          type: "button",
          class: "guard-btn is-ghost",
          disabled: busy,
          onClick: () => { void abortSessionTurn(alert); },
        }, [createSvg(doc, ICONS.stop, 13), busy ? "中止中…" : "中止当前回合"]),
        el(doc, "button", {
          type: "button",
          class: "guard-btn",
          onClick: () => { void openSession(alert.sessionId); },
        }, [createSvg(doc, ICONS.open, 13), taskActionLabel(alert)]),
        el(doc, "button", {
          type: "button",
          class: "guard-btn is-ghost",
          text: "本轮忽略",
          onClick: () => dismissAlert(alert),
        }));
    } else if (alert.kind === "TASK_STALLED") {
      bodyNodes.push(
        el(doc, "div", { class: "guard-card-title", text: alert.title }),
        el(doc, "dl", { class: "guard-kv" }, [
          el(doc, "dt", { text: "任务 ID" }),
          el(doc, "dd", {}, [el(doc, "span", { class: "guard-code", text: alert.taskId })]),
          el(doc, "dt", { text: "所属 Agent" }),
          el(doc, "dd", { text: `${alert.agentId} · ${alert.sessionTitle}` }),
          el(doc, "dt", { text: "持续 / 无进展" }),
          el(doc, "dd", { text: `已运行 ${formatDuration(alert.elapsedMs)}${alert.lastProgressMs ? ` · 静默 ${formatDuration(alert.stalledMs)}` : ""}` }),
          el(doc, "dt", { text: "最后活动" }),
          el(doc, "dd", { text: alert.lastProgressMs ? formatDateTime(alert.lastProgressMs) : "暂未观测到" }),
          el(doc, "dt", { text: "原因和依据" }),
          el(doc, "dd", { text: `${alert.reason} · ${alert.evidenceSource}` }),
          alert.command
            ? el(doc, "dt", { text: "命令" })
            : null,
          alert.command
            ? el(doc, "dd", {}, [el(doc, "span", { class: "guard-code", text: alert.command })])
            : null,
        ]),
      );
      actionNodes.push(
        ...(alert.active && isHigh && alert.reasonCode !== "approval" ? [el(doc, "button", {
          type: "button", class: "guard-btn is-ghost", disabled: busy,
          onClick: () => { void stopTaskAction(alert); },
        }, [createSvg(doc, ICONS.stop, 13), busy ? "停止中…" : "停止任务"])] : []),
        el(doc, "button", {
          type: "button",
          class: "guard-btn",
          onClick: () => { void openSession(alert.sessionId); },
        }, [createSvg(doc, ICONS.open, 13), taskActionLabel(alert)]),
        el(doc, "button", {
          type: "button",
          class: "guard-btn is-ghost",
          text: "延后 15 分钟",
          onClick: () => snoozeTaskAlert(alert),
        }));
    } else if (alert.kind === "CACHE_MISS_SPIKE") {
      const tableRows = alert.highMissTurns.map(step => el(doc, "tr", {}, [
        el(doc, "td", { text: formatClock(step.at) }),
        el(doc, "td", { text: truncateText(step.model, 22) }),
        el(doc, "td", { text: formatTokens(step.totalInput) }),
        el(doc, "td", { text: `${step.missRatePct}%` }),
      ]));

      bodyNodes.push(
        el(doc, "div", { class: "guard-card-title", text: `${alert.sessionTitle} · 失效率 ${alert.aggregateMissPct}%` }),
        el(doc, "dl", { class: "guard-kv" }, [
          el(doc, "dt", { text: "异常轮次" }),
          el(doc, "dd", {
            text: `高未命中 ${alert.highMissCount}/${alert.eligibleCount} 轮（连续 ${alert.consecutiveHighMiss} 轮 ≥ ${alert.thresholdPct}%）`,
          }),
          el(doc, "dt", { text: "统计基线" }),
          el(doc, "dd", { text: `历史可比回合命中 ${Math.round(alert.baselineHitRate * 100)}% · 当前相对下降 ${alert.relativeDropPct}%` }),
        ]),
        tableRows.length > 0
          ? el(doc, "div", { class: "guard-turn-wrap" }, [
              el(doc, "table", { class: "guard-turn-table" }, [
                el(doc, "thead", {}, [
                  el(doc, "tr", {}, [
                    el(doc, "th", { text: "时间" }),
                    el(doc, "th", { text: "模型" }),
                    el(doc, "th", { text: "输入" }),
                    el(doc, "th", { text: "失效率" }),
                  ]),
                ]),
                el(doc, "tbody", {}, tableRows),
              ]),
            ])
          : null,
        el(doc, "p", { class: "guard-tip", text: alert.advice }),
      );
      actionNodes.push(
        el(doc, "button", {
          type: "button",
          class: "guard-btn",
          onClick: () => { void openSession(alert.sessionId); },
        }, [createSvg(doc, ICONS.open, 13), taskActionLabel(alert)]),
        el(doc, "button", {
          type: "button",
          class: "guard-btn is-ghost",
          text: "本轮忽略",
          onClick: () => dismissAlert(alert),
        }));
    }

    return el(doc, "article", { class: `guard-card ${isHigh ? "is-high" : "is-warning"}`, "data-view-key": alert.id, "data-guard-kind": alert.kind }, [
      top,
      ...bodyNodes,
      el(doc, "div", { class: "guard-actions" }, [
        ...actionNodes.filter(button => !button.classList.contains("is-ghost")),
        ...actionNodes.filter(button => button.classList.contains("is-ghost")),
      ]),
    ]);
  }

  function renderRightPanel(element) {
    setPanelRoot(element);
    const doc = element.ownerDocument || document;
    const host = doc.createElement("div");
    host.style.cssText = "display:flex;flex-direction:column;flex:1 1 auto;min-width:0;min-height:0;height:100%";
    host.classList.add("ekdp-guard-panel");
    const style = doc.createElement("style");
    style.textContent = STYLES;

    const shell = doc.createElement("div");
    shell.className = "guard-shell ekdp-p-root";

    const headEl = doc.createElement("header");
    headEl.className = "guard-head";

    const stripEl = doc.createElement("div");
    stripEl.className = "guard-strip";
    stripEl.setAttribute("role", "tablist");
    stripEl.setAttribute("aria-label", "按提醒类别筛选");

    const bodyEl = doc.createElement("div");
    bodyEl.className = "guard-body";

    const noticeSlot = doc.createElement("div");
    const alertsSection = doc.createElement("section");
    alertsSection.className = "guard-section";
    const alertHeader = doc.createElement("div");
    const alertList = doc.createElement("div");
    alertList.className = "guard-list";
    const alertFooter = doc.createElement("div");
    alertsSection.append(alertHeader, alertList, alertFooter);
    let alertSignatures = new Map();
    const intro = el(doc, "p", { class: "guard-intro", text: GUARD_INTRO });

    const inspectedDetails = el(doc, "details", {
      class: "guard-details",
      open: state.detailsOpen.inspected,
      onToggle: e => { state.detailsOpen.inspected = Boolean(e.currentTarget.open); },
    });
    const inspectedSummary = doc.createElement("summary");
    const inspectedBody = doc.createElement("div");
    inspectedBody.className = "guard-details-body";
    inspectedDetails.append(inspectedSummary, inspectedBody);

    const thresholdDetails = el(doc, "details", {
      class: "guard-details",
      open: state.detailsOpen.thresholds,
      onToggle: e => { state.detailsOpen.thresholds = Boolean(e.currentTarget.open); },
    });
    const thresholdSummary = doc.createElement("summary");
    const thresholdBody = doc.createElement("div");
    thresholdBody.className = "guard-details-body";
    thresholdDetails.append(thresholdSummary, thresholdBody);

    const auditDetails = el(doc, "details", {
      class: "guard-details",
      open: state.detailsOpen.audit,
      onToggle: e => { state.detailsOpen.audit = Boolean(e.currentTarget.open); },
    });
    const auditSummary = doc.createElement("summary");
    const auditBody = doc.createElement("div");
    auditBody.className = "guard-details-body";
    auditDetails.append(auditSummary, auditBody);

    bodyEl.append(noticeSlot, alertsSection, inspectedDetails, thresholdDetails, auditDetails);
    shell.append(headEl, intro, stripEl, bodyEl);
    host.append(style, shell);
    element.append(host);

    const stopTheme = observeHostTheme(ctx, host);

    thresholdSummary.textContent = "提醒设置";
    function renderThresholdsSection() {
      thresholdBody.replaceChildren(
        el(doc, "p", { class: "guard-tip", text: `连续失败 ${state.settings.toolFailThreshold} 次 · 任务静默 ${state.settings.taskStallMinutes} 分钟 · 子代理静默 ${state.settings.subagentStallMinutes} 分钟 · 缓存失效 ${state.settings.cacheMissThresholdPct}%` }),
        el(doc, "label", { class: "guard-check-row" }, [
          el(doc, "span", { text: "卡死或报错打转时在顶部弹出提醒条" }),
          el(doc, "input", { type: "checkbox", role: "switch", class: "ekdp-p-switch", checked: state.settings.showFloatingBanner,
            onChange: e => { void toggleBanner(Boolean(e.target.checked)); } }),
        ]),
        el(doc, "label", { class: "guard-check-row" }, [
          el(doc, "span", { text: "任务总览显示时，将紧急提醒同步到「异常」分类" }),
          el(doc, "input", { type: "checkbox", role: "switch", class: "ekdp-p-switch", checked: state.settings.linkCockpit,
            onChange: e => { void toggleCockpitLink(Boolean(e.target.checked)); } }),
        ]),
        ...(ctx.ui?.openSettings ? [el(doc, "button", { type: "button", class: "guard-btn is-xs", text: "打开插件设置",
          onClick: () => { void ctx.ui.openSettings("plugins-ekd"); } })] : []),
      );
    }

    function draw({ filterOnly = false } = {}) {
      const visibleAlerts = getVisibleAlerts();
      const mutedCount = getMutedCount();
      const toolCount = visibleAlerts.filter(a => a.kind === "TOOL_LOOP").length;
      const taskCount = visibleAlerts.filter(a => a.kind === "TASK_STALLED").length;
      const cacheCount = visibleAlerts.filter(a => a.kind === "CACHE_MISS_SPIKE").length;
      const highCount = visibleAlerts.filter(alert => alert.severity === "high").length;
      const concerns = visibleAlerts.length - highCount;
      const filteredAlerts = state.alertFilter
        ? visibleAlerts.filter(a => a.kind === state.alertFilter)
        : visibleAlerts;

      const healthClass = highCount > 0 ? "is-danger" : (concerns || state.scanError ? "is-warn" : "");
      const healthLabel = highCount > 0
        ? `紧急 ${highCount}`
        : (concerns ? `关注 ${concerns}` : (state.scanError ? "检查未完成" : guardEmptyTitle(state)));

      if (!filterOnly) reconcileViewChildren(headEl, [
        el(doc, "div", { class: "guard-head-left" }, [
          el(doc, "span", { class: "guard-head-icon" }, [createSvg(doc, ICONS.shield, 17)]),
          el(doc, "div", { class: "guard-title-wrap" }, [
            el(doc, "div", { class: "guard-title-row" }, [
              el(doc, "h2", { class: "guard-title", text: "防卡死提醒" }),
              el(doc, "span", { class: `guard-status-pill ${healthClass}`, role: "status" }, [
                el(doc, "span", { class: `guard-dot ${healthClass}`, "aria-hidden": "true" }),
                healthLabel,
              ]),
            ]),
            el(doc, "span", {
              class: "guard-meta",
              text: state.lastScanAt ? `上次检查 ${formatClock(state.lastScanAt)}` : "等待首次检查…",
            }),
          ]),
        ]),
        el(doc, "button", {
          type: "button",
          class: `guard-btn ${state.scanning ? "guard-spin" : ""}`,
          disabled: state.scanning,
          onClick: () => { void runScan("manual"); },
        }, [createSvg(doc, ICONS.refresh, 13), state.scanning ? "体检中…" : "立即体检当前任务"]),
      ]);

      const statTabs = [
        { kind: "TOOL_LOOP", label: "反复报错", count: toolCount, tone: toolCount > 0 ? "is-danger" : "" },
        { kind: "TASK_STALLED", label: "任务进展", count: taskCount, tone: taskCount ? "is-warn" : "" },
        { kind: "CACHE_MISS_SPIKE", label: "缓存异常", count: cacheCount, tone: cacheCount > 0 ? "is-warn" : "" },
      ];
      reconcileViewChildren(stripEl, statTabs.map(tab => {
          const selected = state.alertFilter === tab.kind;
          return el(doc, "button", {
            type: "button",
            role: "tab",
            "data-view-key": tab.kind,
            "aria-selected": selected ? "true" : "false",
            "aria-pressed": selected ? "true" : "false",
            class: `guard-stat ${tab.tone} ${selected ? "is-selected" : ""}`.trim(),
            title: selected ? "再次点击显示全部提醒" : `仅查看「${tab.label}」提醒`,
            onClick: () => {
              state.alertFilter = selected ? "" : tab.kind;
              draw({ filterOnly: true });
            },
          }, [
            el(doc, "span", { class: "guard-stat-label", text: tab.label }),
            el(doc, "span", { class: "guard-stat-value", text: String(tab.count) }),
          ]);
        }));

      const noticeNodes = [];
      if (state.notice && !(state.scanError && state.notice.tone === "ok")) {
        noticeNodes.push(
          el(doc, "div", {
            class: `guard-notice ${state.notice.tone === "error" ? "is-error" : "is-ok"}`,
            role: state.notice.tone === "error" ? "alert" : "status",
            text: state.notice.text,
          }),
        );
      }
      if (state.scanError) {
        noticeNodes.push(
          el(doc, "div", {
            class: "guard-notice is-error",
            role: "alert",
            text: summarizeScanError(state.scanError),
          }),
        );
      }
      if (!filterOnly) reconcileViewChildren(noticeSlot, noticeNodes);
      noticeSlot.hidden = noticeNodes.length === 0;

      const filterLabel = statTabs.find(t => t.kind === state.alertFilter)?.label || "";
      const alertNodes = [
        el(doc, "div", { class: "guard-sec-head" }, [
          el(doc, "h3", { class: "guard-sec-title", text: filterLabel ? `当前提醒 · ${filterLabel}` : "当前提醒" }),
          el(doc, "div", { style: "display:flex;align-items:center;gap:6px" }, [
            filterLabel
              ? el(doc, "button", {
                  type: "button",
                  class: "guard-btn is-ghost is-xs",
                  text: "显示全部",
                  onClick: () => {
                    state.alertFilter = "";
                    draw({ filterOnly: true });
                  },
                })
              : null,
            el(doc, "span", {
              class: "guard-sec-sub",
              text: filterLabel ? `${filteredAlerts.length}/${visibleAlerts.length} 项` : `${visibleAlerts.length} 项`,
            }),
          ]),
        ]),
      ];

      if (visibleAlerts.length === 0) {
        const hasScanError = Boolean(state.scanError);
        alertNodes.push(
          el(doc, "div", { class: "guard-empty" }, [
            el(doc, "div", { class: "guard-empty-head" }, [
              ...(hasScanError ? [] : [createSvg(doc, ICONS.check, 14)]),
              hasScanError ? "本次检查未完成" : guardEmptyTitle(state),
            ]),
            el(doc, "p", {
              class: "guard-empty-desc",
              text: hasScanError
                ? "暂未拿到完整结果，可点击「立即体检当前任务」重试。"
                : (state.lastScanAt ? `已检查 ${state.inspectedSessions.length} 个对话、${state.runningTasks.filter(task => task.active).length} 个运行中的后台任务。` : "点击「立即体检当前任务」读取最新状态。"),
            }),
          ]),
        );
      } else if (filteredAlerts.length === 0) {
        alertNodes.push(
          el(doc, "div", { class: "guard-empty" }, [
            el(doc, "div", { class: "guard-empty-head" }, [
              createSvg(doc, ICONS.check, 14),
              `没有「${filterLabel}」类提醒`,
            ]),
            el(doc, "p", {
              class: "guard-empty-desc",
              text: `其他分类共有 ${visibleAlerts.length} 条提醒，点击上方选中卡片或「显示全部」即可查看。`,
            }),
          ]),
        );
      }

      if (mutedCount > 0) {
        alertNodes.push(
          el(doc, "div", { class: "guard-muted-bar" }, [
            el(doc, "span", { text: `已忽略或延后 ${mutedCount} 条告警` }),
            el(doc, "button", {
              type: "button",
              class: "guard-btn is-ghost is-xs",
              text: "恢复显示",
              onClick: restoreMutedAlerts,
            }),
          ]),
        );
      }
      const [header, ...footer] = alertNodes;
      reconcileViewChildren(alertHeader, [header]);
      reconcileViewChildren(alertFooter, footer);
      if (!filterOnly) {
        const existing = new Map([...alertList.children].map(node => [node.getAttribute("data-view-key"), node]));
        const signatures = new Map();
        const cards = visibleAlerts.map(alert => {
          const signature = JSON.stringify([alert, state.busyKeys.has(alert.id)]);
          signatures.set(alert.id, signature);
          return signature === alertSignatures.get(alert.id) && existing.has(alert.id) ? existing.get(alert.id) : renderAlertCard(doc, alert);
        });
        reconcileViewChildren(alertList, cards);
        alertSignatures = signatures;
      }
      for (const card of alertList.children) card.hidden = Boolean(state.alertFilter && card.getAttribute("data-guard-kind") !== state.alertFilter);
      if (filterOnly) return;

      inspectedSummary.replaceChildren(
        el(doc, "span", { text: "巡检会话与后台任务" }),
        el(doc, "span", {
          class: "guard-sec-sub",
          text: `${state.inspectedSessions.length} 会话 · ${state.runningTasks.length} 任务`,
        }));

      const inspectedNodes = [];
      if (state.cacheSummary) {
        inspectedNodes.push(
          el(doc, "div", { class: "guard-cache-bar" }, [
            el(doc, "div", { class: "guard-cache-cell" }, [
              el(doc, "span", { text: "今日缓存命中率" }),
              el(doc, "strong", { text: formatHitRateLabel(state.cacheSummary.today) }),
            ]),
            el(doc, "div", { class: "guard-cache-cell" }, [
              el(doc, "span", { text: "近 1 小时命中率" }),
              el(doc, "strong", { text: formatHitRateLabel(state.cacheSummary.hour) }),
            ]),
          ]),
        );
      }

      if (state.inspectedSessions.length === 0) {
        inspectedNodes.push(el(doc, "p", {
          class: "guard-tip",
          text: state.scanError ? "暂未获取到会话列表。" : "暂无可巡检的活跃会话。",
        }));
      } else {
        inspectedNodes.push(
          el(doc, "div", { class: "guard-list" }, state.inspectedSessions.map(s => {
            const parts = [];
            if (s.busy) parts.push("执行中");
            if (s.coverage === "limited") parts.push("覆盖受限");
            if (s.runningTaskCount > 0) parts.push(`${s.runningTaskCount} 个后台任务`);
            if (s.toolLoopCount > 0) parts.push(`${s.toolLoopName} 连续失败 ${s.toolLoopCount} 次`);
            parts.push(`缓存失效 ${s.cacheMissLabel}`);
            return el(doc, "div", { class: "guard-row" }, [
              el(doc, "div", { class: "guard-row-main" }, [
                el(doc, "div", { class: "guard-row-title", title: s.title }, [
                  s.isActive ? el(doc, "span", { class: "guard-badge is-accent", text: "当前" }) : null,
                  s.isActive ? " " : "",
                  s.title,
                ]),
                el(doc, "div", { class: "guard-row-sub", text: parts.join(" · ") }),
              ]),
              el(doc, "button", {
                type: "button",
                class: "guard-btn is-xs",
                text: "查看",
                onClick: () => { void openSession(s.sessionId); },
              }),
            ]);
          })),
        );
      }

      if (state.runningTasks.length > 0) {
        inspectedNodes.push(
          el(doc, "div", { class: "guard-sec-head" }, [
            el(doc, "span", { class: "guard-sec-title", text: "后台任务状态" }),
            el(doc, "span", { class: "guard-sec-sub", text: `${state.runningTasks.length} 个` }),
          ]),
          el(doc, "div", { class: "guard-list" }, state.runningTasks.map(task => {

            return el(doc, "div", { class: "guard-row" }, [
              el(doc, "div", { class: "guard-row-main" }, [
                el(doc, "div", { class: "guard-row-title", text: task.title, title: task.title }),
                el(doc, "div", {
                  class: "guard-row-sub",
                  text: task.terminal && !task.stalled ? `已结束 · ${task.status}` : `${task.label} · 已运行 ${formatDuration(task.elapsedMs)}${task.coverage === "limited" ? " · 覆盖受限" : ""}`,
                }),
              ]),
              el(doc, "button", {
                type: "button",
                class: "guard-btn is-xs",
                text: task.active ? "查看实时进展" : "打开对话",
                onClick: () => { void openSession(task.sessionId); },
              }),
            ]);
          })),
        );
      }

      inspectedBody.replaceChildren(...inspectedNodes);
      renderThresholdsSection();

      auditSummary.replaceChildren(
        el(doc, "span", { text: "告警审计记录" }),
        el(doc, "span", { class: "guard-sec-sub", text: `近 ${state.auditLog.length}/${auditLimit} 条` }),
      );

      if (state.auditLog.length === 0) {
        auditBody.replaceChildren(el(doc, "p", { class: "guard-tip", text: "暂无告警与处置记录。" }));
      } else {
        auditBody.replaceChildren(
          el(doc, "div", { class: "guard-list" }, state.auditLog.map(item => el(doc, "div", { class: "guard-audit-row" }, [
            el(doc, "div", { class: "guard-audit-top" }, [
              el(doc, "span", { class: "guard-badge is-neutral", text: item.type || "记录" }),
              el(doc, "span", { class: "guard-card-time", text: formatDateTime(item.at) }),
            ]),
            el(doc, "div", { class: "guard-audit-msg", text: item.message }),
            item.sessionTitle
              ? el(doc, "div", { class: "guard-row-sub", text: item.sessionTitle })
              : null,
          ]))),
          el(doc, "div", { class: "guard-actions" }, [
            el(doc, "button", {
              type: "button",
              class: "guard-btn is-ghost is-xs",
              text: "清空记录",
              onClick: () => {
                state.auditLog = [];
                void persistAuditLog();
                notifyUI();
              },
            }),
          ]),
        );
      }
    }

    panelRenderers.add(draw);
    draw();

    return () => {
      panelRenderers.delete(draw);
      setPanelRoot(null, element);
      stopTheme();
      host.remove();
    };
  }

  return renderRightPanel;
}

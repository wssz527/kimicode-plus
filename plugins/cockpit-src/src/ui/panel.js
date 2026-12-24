import { formatClock, formatDuration } from "../model/format.js";
import { isNativeHudSurface } from "../services/hud-bridge.js";
import { reconcileCardRows } from "./cards.js";
import { reconcileViewChildren } from "../state/store.js";
import { cockpitEmptyTitle, COCKPIT_INTRO } from "./onboarding.js";
import { canDismissIssue } from "../state/ignored-issues.js";
import { el, svgIcon, applyThemeToElement, ACTIVITY_ICON_PATH, REFRESH_ICON_PATH, HUD_ICON_PATH, CLOSE_ICON_PATH, EXPAND_ICON_PATH, BACK_ICON_PATH } from "./dom.js";

export function createCockpitPanel({ ctx, state, isDisposed, getTheme, styleRegistry, surfaceListeners, renderedRoots, watchSurface, hudControllers, surfaceRegistry,
  renderNativeHudBody, hasNativeHudApi, toggleHud, dismissHudHints, dismissAllIssues, openMainArea, refreshAll, closeMainArea, notifyRender, jumpToSession,
  renderApprovalCard, renderStalledCard, renderRunningCard }) {
  function renderCockpitSurface(element, { compact, isMainArea }) {
    const doc = element.ownerDocument || document;
    const removeStyle = styleRegistry.acquire(doc, element);

    const root = doc.createElement("div");
    root.className = `ekdp-ck-root ekdp-p-root${compact ? " is-compact" : ""}`;
    if (element.dataset?.ekdpHud === "true") {
      root.dataset.ekdpHud = "true";
    }
    applyThemeToElement(root, getTheme() || ctx.ui?.theme?.(), ctx);
    element.replaceChildren(root);
    renderedRoots.add(root);
    const stopWatching = watchSurface(root);
    const inner = el(doc, "div", { class: "ekdp-ck-inner" });
    const bodyEl = el(doc, "div", { class: "ekdp-ck-body" });
    const sections = new Map();
    function cardSection(group, label, heading, items, render) {
      let parts = sections.get(group);
      if (!parts) {
        const section = el(doc, "section", { class: "ekdp-ck-section", "data-view-key": "section:" + group });
        const list = el(doc, "div", { class: "ekdp-ck-list" });
        sections.set(group, parts = { section, list });
      }
      parts.section.setAttribute("aria-label", label);
      reconcileCardRows(parts.list, [], items.map(item => [item, render]), state, isMainArea);
      reconcileViewChildren(parts.section, [heading, parts.list]);
      return parts.section;
    }

    const draw = () => {
      if (isDisposed() || !root.isConnected) return;
      if (isNativeHudSurface(ctx, root) || isNativeHudSurface(ctx, element)) {
        renderNativeHudBody(doc, root);
        return;
      }

      root.className = `ekdp-ck-root ekdp-p-root${compact ? " is-compact" : ""}`;
      root.removeAttribute("data-ekdp-hud");

      const hudActive = state.nativeHudOpen || state.nativeHudOpening || state.floatingHudOpen;
      const hudLabel = hudActive ? "关闭悬浮小窗" : "悬浮小窗";
      const hudTitle = hasNativeHudApi()
        ? "开启或关闭置顶悬浮小窗"
        : "开启或关闭应用内右下角悬浮小窗";

      const headActions = [
        el(doc, "button", {
          type: "button",
          class: `ekdp-ck-btn${hudActive ? " is-active" : ""}`,
          "aria-pressed": String(hudActive),
          title: hudTitle,
          onClick: () => void toggleHud(),
        }, [svgIcon(doc, HUD_ICON_PATH, 13), hudLabel]),
      ];
      if (compact && ctx?.mainArea) {
        headActions.push(
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn",
            title: "在主视图打开完整任务总览",
            onClick: () => openMainArea(),
          }, [svgIcon(doc, EXPAND_ICON_PATH, 13), "展开"]),
        );
      }
      headActions.push(
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn",
          disabled: state.refreshing,
          title: "刷新对话状态",
          onClick: () => void refreshAll({ manual: true, forceViews: true }),
        }, [svgIcon(doc, REFRESH_ICON_PATH, 13), state.refreshing ? "刷新中…" : "刷新"]),
      );
      if (isMainArea) {
        headActions.push(
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn is-ghost",
            title: "返回聊天会话",
            onClick: () => closeMainArea(),
          }, [svgIcon(doc, BACK_ICON_PATH, 13), "返回"]),
        );
      }

      const statusSummary = state.disconnected
        ? "核心暂未连接"
        : state.approvals.length > 0
          ? `${state.approvals.length} 项待审批`
          : state.stalledOrError.length > 0
            ? `${state.stalledOrError.length} 项异常需排查`
            : state.suspected.length > 0 ? `${state.suspected.length} 项需关注`
            : state.running.length > 0
              ? `${state.running.length} 个对话运行中`
              : state.hasBlockedSessions ? "等待处理或恢复" : "运行平稳";

      const header = el(doc, "header", { class: "ekdp-ck-head" }, [
        el(doc, "div", { class: "ekdp-ck-head-left" }, [
          el(doc, "span", { class: "ekdp-ck-title-icon" }, [svgIcon(doc, ACTIVITY_ICON_PATH, 14)]),
          el(doc, "div", { class: "ekdp-ck-title-wrap" }, [
            el(doc, "div", { class: "ekdp-ck-title-row" }, [
              el(doc, "h2", { class: "ekdp-ck-title", text: "任务总览" }),
              el(doc, "span", {
                class: `ekdp-ck-badge ${state.disconnected || state.stalledOrError.length > 0 ? "is-danger" : state.approvals.length > 0 || state.suspected.length > 0 ? "is-warning" : state.running.length > 0 ? "is-accent" : "is-success"}`,
                text: statusSummary,
              }),
            ]),
            el(doc, "p", {
              class: "ekdp-ck-subtitle",
              text: COCKPIT_INTRO,
            }),
          ]),
        ]),
        el(doc, "div", { class: "ekdp-ck-head-actions" }, headActions),
      ]);

      const makeTriagePill = (bucketKey, label, count, toneClass) => {
        const active = state.filter === bucketKey;
        return el(doc, "button", {
          type: "button",
          class: `ekdp-ck-pill-btn ${toneClass}${count > 0 ? " has-items" : ""}`,
          "aria-pressed": String(active),
          "data-view-key": bucketKey,
          title: active ? "点击恢复显示全部分组" : `只看「${label}」`,
          onClick: () => {
            state.filter = active ? "all" : bucketKey;
            notifyRender();
          },
        }, [
          el(doc, "span", { class: "ekdp-ck-pill-label" }, [
            el(doc, "span", {
              class: `ekdp-ck-dot ${count > 0 ? (toneClass === "tone-warning" ? "is-warning" : toneClass === "tone-danger" ? "is-danger" : "is-accent is-live") : ""}`,
              "aria-hidden": "true",
            }),
            label,
          ]),
          el(doc, "span", { class: "ekdp-ck-pill-count", text: String(count) }),
        ]);
      };

      const triage = el(doc, "div", { class: `ekdp-ck-triage${state.suspected.length ? " has-concerns" : ""}`, role: "group", "aria-label": "对话状态计数" }, [
        makeTriagePill("approvals", "等你确认", state.approvals.length, "tone-warning"),
        makeTriagePill("stalled", "已确认异常", state.stalledOrError.length, "tone-danger"),
        ...(state.suspected.length ? [makeTriagePill("suspected", "疑似无进展", state.suspected.length, "tone-warning")] : []),
        makeTriagePill("running", "运行中", state.running.length, "tone-accent"),
      ]);

      const bannerNodes = [];
      if (state.notice) {
        bannerNodes.push(el(doc, "div", {
          class: `ekdp-ck-banner${state.noticeTone === "danger" ? " is-danger" : state.noticeTone === "warning" ? " is-warning" : state.noticeTone === "success" ? " is-success" : ""}`,
          role: state.noticeTone === "danger" ? "alert" : "status",
        }, [
          el(doc, "span", { class: "ekdp-ck-banner-text", text: state.notice }),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-icon-btn",
            "aria-label": "关闭提示",
            onClick: () => {
              state.notice = "";
              notifyRender();
            },
          }, [svgIcon(doc, CLOSE_ICON_PATH, 12)]),
        ]));
      }
      if (state.guardSyncError) {
        bannerNodes.push(el(doc, "div", { class: "ekdp-ck-banner is-warning", role: "status" }, [
          el(doc, "span", { class: "ekdp-ck-banner-text", text: state.guardSyncError }),
          el(doc, "button", {
            type: "button", class: "ekdp-ck-icon-btn", "aria-label": "关闭同步提示",
            onClick: dismissHudHints,
          }, [svgIcon(doc, CLOSE_ICON_PATH, 12)]),
        ]));
      }
      if (state.error && state.lastUpdatedMs) {
        bannerNodes.push(el(doc, "div", { class: "ekdp-ck-banner is-warning", role: "status", text: `刷新暂不可用 · 显示 ${formatClock(state.lastUpdatedMs)} 的快照` }));
      }
      if (state.partialErrorCount > 0) {
        bannerNodes.push(el(doc, "div", { class: "ekdp-ck-banner is-warning", role: "status" }, [
          el(doc, "span", {
            class: "ekdp-ck-banner-text",
            text: `${state.partialErrorCount} 个对话的详情或任务状态获取失败。`,
          }),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn is-xs",
            text: "重试",
            onClick: () => void refreshAll({ manual: true, forceViews: true }),
          }),
        ]));
      }
      if (state.floatingHudOpen && !state.nativeHudOpen && !hasNativeHudApi()) {
        bannerNodes.push(el(doc, "div", { class: "ekdp-ck-banner" }, [
          el(doc, "span", {
            class: "ekdp-ck-banner-text",
            text: "悬浮小窗当前在应用内右下角展示。",
          }),
        ]));
      }

      const banners = el(doc, "div", { class: "ekdp-ck-banners" }, bannerNodes);

      const bodyChildren = [];
      if (state.loading && !state.lastUpdatedMs && !state.guardAlerts.length && !state.relayRun) {
        bodyChildren.push(el(doc, "div", { class: "ekdp-ck-state" }, [
          el(doc, "p", { class: "ekdp-ck-state-title", text: "正在读取所有对话状态…" }),
          el(doc, "p", { class: "ekdp-ck-state-desc", text: "正在读取等你确认和需要排查的对话。" }),
        ]));
      } else if (state.disconnected && !state.lastUpdatedMs) {
        bodyChildren.push(el(doc, "div", { class: "ekdp-ck-state", role: "alert" }, [
          el(doc, "p", { class: "ekdp-ck-state-title", text: "核心服务暂未连接" }),
          el(doc, "p", { class: "ekdp-ck-state-desc", text: state.error || "无法从本地核心读取对话状态，请确认 KimiCode+ 核心服务正在运行。" }),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn is-primary",
            disabled: state.refreshing,
            text: state.refreshing ? "重试中…" : "重新连接",
            onClick: () => void refreshAll({ manual: true, forceViews: true }),
          }),
        ]));
      } else if (state.error && state.scannedCount === 0) {
        bodyChildren.push(el(doc, "div", { class: "ekdp-ck-state", role: "alert" }, [
          el(doc, "p", { class: "ekdp-ck-state-title", text: "刷新暂不可用" }),
          el(doc, "p", { class: "ekdp-ck-state-desc", text: state.error }),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn is-primary",
            text: "重试",
            onClick: () => void refreshAll({ manual: true, forceViews: true }),
          }),
        ]));
      } else {
        const showApprovals = (state.filter === "all" || state.filter === "approvals") && state.approvals.length > 0;
        const showStalled = (state.filter === "all" || state.filter === "stalled") && state.stalledOrError.length > 0;
        const showSuspected = (state.filter === "all" || state.filter === "suspected") && state.suspected.length > 0;
        const showRunning = (state.filter === "all" || state.filter === "running") && state.running.length > 0;
        const totalActionable = state.approvals.length + state.stalledOrError.length + state.suspected.length + state.running.length;
        const filterNames = { approvals: "等你确认", stalled: "已确认异常", suspected: "疑似无进展", running: "运行中" };

        const renderRecentList = items => el(doc, "div", { class: "ekdp-ck-recent-list" }, items.map(item => el(doc, "button", {
          type: "button",
          class: "ekdp-ck-recent-row",
          title: `打开对话：${item.sessionTitle}`,
          "data-view-key": item.key,
          onClick: () => void jumpToSession(item.sessionId, { closeMain: isMainArea }),
        }, [
          el(doc, "div", { class: "ekdp-ck-recent-main" }, [
            el(doc, "span", { class: "ekdp-ck-recent-title", text: item.sessionTitle }),
            el(doc, "div", { class: "ekdp-ck-recent-meta" }, [
              item.keepaliveTag ? el(doc, "span", { class: "ekdp-ck-badge is-accent", text: item.keepaliveTag }) : null,
              item.recoveryTag ? el(doc, "span", { class: "ekdp-ck-badge is-warning", text: item.recoveryTag }) : null,
              item.cwdShort ? el(doc, "span", { class: "ekdp-ck-badge is-mono", text: item.cwdShort }) : null,
              item.model ? el(doc, "span", { text: item.model }) : null,
              item.updatedAtMs > 0
                ? el(doc, "span", { text: `最近活动：${item.idleMs < 60000 ? "刚刚" : `${formatDuration(item.idleMs)}前`}` })
                : null,
            ]),
          ]),
          el(doc, "span", { class: "ekdp-ck-link-btn", text: "打开对话" }),
        ])));

        if (state.filter !== "all" && totalActionable > 0 && (showApprovals || showStalled || showSuspected || showRunning)) {
          bodyChildren.push(el(doc, "div", { class: "ekdp-ck-filter-bar" }, [
            el(doc, "span", { text: `当前仅显示「${filterNames[state.filter] || state.filter}」分组（共 ${totalActionable} 个活跃项）` }),
            el(doc, "button", {
              type: "button",
              class: "ekdp-ck-link-btn",
              text: "显示全部",
              onClick: () => {
                state.filter = "all";
                notifyRender();
              },
            }),
          ]));
        }

        if (showApprovals) {
          bodyChildren.push(cardSection("approvals", "等你确认",
            el(doc, "div", { class: "ekdp-ck-section-head" }, [
              el(doc, "h3", { class: "ekdp-ck-section-title" }, [
                el(doc, "span", { class: "ekdp-ck-dot is-warning", "aria-hidden": "true" }),
                "等你确认",
                el(doc, "span", { class: "ekdp-ck-section-count", text: String(state.approvals.length) }),
              ]),
            ]),
            state.approvals, renderApprovalCard));
        }

        if (showStalled) {
          const dismissable = state.stalledOrError.filter(item => canDismissIssue(item));
          const stalledSessions = new Set(state.stalledOrError.map(item => item?.sessionId).filter(Boolean)).size;
          const stalledLabel = `${stalledSessions} 个会话，${state.stalledOrError.length} 条异常`;
          bodyChildren.push(cardSection("stalled", `已确认异常（${stalledLabel}）`,
            el(doc, "div", { class: "ekdp-ck-section-head" }, [
              el(doc, "h3", { class: "ekdp-ck-section-title", title: stalledLabel }, [
                el(doc, "span", { class: "ekdp-ck-dot is-danger", "aria-hidden": "true" }),
                "已确认异常",
                el(doc, "span", { class: "ekdp-ck-section-count", title: stalledLabel, text: String(state.stalledOrError.length) }),
              ]),
              dismissable.length > 0 ? el(doc, "button", {
                type: "button",
                class: "ekdp-ck-btn is-ghost is-xs",
                "data-ekdp-hud-action": "dismiss-all-issues",
                title: "忽略当前列出的全部已结束报错",
                text: `全部忽略（${dismissable.length}）`,
                onClick: () => {
                  const snapshot = dismissable.slice();
                  void dismissAllIssues?.(snapshot);
                },
              }) : null,
            ]),
            state.stalledOrError, renderStalledCard));
        }

        if (showSuspected) {
          bodyChildren.push(cardSection("suspected", "疑似无进展",
            el(doc, "h3", { class: "ekdp-ck-section-title" }, [
              el(doc, "span", { class: "ekdp-ck-dot is-warning", "aria-hidden": "true" }), "疑似无进展",
              el(doc, "span", { class: "ekdp-ck-section-count", text: String(state.suspected.length) }),
            ]),
            state.suspected, renderStalledCard));
        }

        if (showRunning) {
          bodyChildren.push(cardSection("running", "运行中",
            el(doc, "div", { class: "ekdp-ck-section-head" }, [
              el(doc, "h3", { class: "ekdp-ck-section-title" }, [
                el(doc, "span", { class: "ekdp-ck-dot is-accent is-live", "aria-hidden": "true" }),
                "运行中",
                el(doc, "span", { class: "ekdp-ck-section-count", text: String(state.running.length) }),
              ]),
            ]),
            state.running, renderRunningCard));
        }

        if (totalActionable === 0) {
          const hudNotOpen = !hudActive;
          bodyChildren.push(el(doc, "div", { class: "ekdp-ck-state" }, [
            el(doc, "span", { class: "ekdp-ck-dot is-success", style: "width:10px;height:10px", "aria-hidden": "true" }),
            el(doc, "p", { class: "ekdp-ck-state-title", text: cockpitEmptyTitle(state) }),
            el(doc, "p", {
              class: "ekdp-ck-state-desc",
              text: "同时跑多个对话时，这里会自动集中展示进行中的任务和等你点允许的操作；开启「悬浮小窗」后切到其他窗口也能随时盯盘。",
            }),
            hudNotOpen
              ? el(doc, "div", { class: "ekdp-ck-state-actions" }, [
                  el(doc, "button", {
                    type: "button",
                    class: "ekdp-ck-btn is-primary",
                    onClick: () => void toggleHud(),
                  }, [svgIcon(doc, HUD_ICON_PATH, 13), "打开悬浮小窗试试"]),
                ])
              : null,
          ]));
          if (state.recentIdle.length > 0) {
            bodyChildren.push(el(doc, "section", { class: "ekdp-ck-section", "aria-label": "最近活跃对话" }, [
              el(doc, "div", { class: "ekdp-ck-section-head" }, [
                el(doc, "h3", { class: "ekdp-ck-section-title" }, [
                  "最近对话（点击快速打开）",
                  el(doc, "span", { class: "ekdp-ck-section-count", text: String(state.recentIdle.length) }),
                ]),
              ]),
              renderRecentList(state.recentIdle.slice(0, 5)),
            ]));
          }
        } else if (!showApprovals && !showStalled && !showSuspected && !showRunning) {
          bodyChildren.push(el(doc, "div", { class: "ekdp-ck-state" }, [
            el(doc, "p", { class: "ekdp-ck-state-title", text: "当前筛选分组下暂无条目" }),
            el(doc, "button", {
              type: "button",
              class: "ekdp-ck-btn",
              text: "查看全部",
              onClick: () => {
                state.filter = "all";
                notifyRender();
              },
            }),
          ]));
        } else if (state.filter === "all" && state.recentIdle.length > 0) {
          bodyChildren.push(el(doc, "section", { class: "ekdp-ck-section", "aria-label": "最近空闲对话" }, [
            el(doc, "div", { class: "ekdp-ck-section-head" }, [
              el(doc, "h3", { class: "ekdp-ck-section-title" }, [
                "最近空闲对话",
                el(doc, "span", { class: "ekdp-ck-section-count", text: String(state.recentIdle.length) }),
              ]),
              el(doc, "button", {
                type: "button",
                class: "ekdp-ck-link-btn",
                text: state.showRecentInActive ? "收起" : "展开查看",
                onClick: () => {
                  state.showRecentInActive = !state.showRecentInActive;
                  notifyRender();
                },
              }),
            ]),
            state.showRecentInActive ? renderRecentList(state.recentIdle.slice(0, 5)) : null,
          ]));
        }
      }

      const footer = el(doc, "footer", { class: "ekdp-ck-foot" }, [
        el(doc, "span", {
          text: `已检查 ${state.scannedCount} 个对话${state.lastUpdatedMs ? ` · ${formatClock(state.lastUpdatedMs)} 更新` : ""} · 静默阈值 ${state.settings.stallMinutes}/${state.settings.subagentStallMinutes} 分钟`,
        }),
        typeof ctx?.ui?.openSettings === "function"
          ? el(doc, "button", {
              type: "button",
              class: "ekdp-ck-link-btn",
              text: "调整卡住时间与悬浮小窗设置",
              onClick: () => {
                void ctx.ui.openSettings("plugins-ekd").catch(() => {});
              },
            })
          : null,
      ]);

      reconcileViewChildren(bodyEl, bodyChildren);
      for (const [key, parts] of sections) {
        if (parts.section.parentNode !== bodyEl) sections.delete(key);
      }
      reconcileViewChildren(inner, [header, triage, banners, bodyEl, footer]);
      if (inner.parentNode !== root) root.replaceChildren(inner);
    };

    surfaceListeners.add(draw);
    draw();

    return surfaceRegistry.track(() => {
      surfaceListeners.delete(draw);
      stopWatching();
      hudControllers.get(root)?.dispose?.();
      renderedRoots.delete(root);
      root.remove();
      removeStyle();
    });
  }

  return renderCockpitSurface;
}

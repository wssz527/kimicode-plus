import { el, svgIcon, applyThemeToElement, CLOSE_ICON_PATH, PIN_ICON_PATH, CHEVRON_DOWN_PATH, CHEVRON_UP_PATH, EXPAND_ICON_PATH } from "./dom.js";
import { HUD_MAX_VISIBLE_CARDS } from "../services/hud-bridge.js";
import { reconcileViewChildren } from "../state/store.js";
import { canDismissIssue } from "../state/ignored-issues.js";
import { issueEvidence, hudRunningSnippet, reconcileCardRows } from "./cards.js";
import { cockpitEmptyTitle } from "./onboarding.js";

export function createFrameScheduler(run) {
  let frame = null;
  let latest;
  return {
    schedule(input) {
      latest = input;
      if (typeof globalThis.requestAnimationFrame !== "function") {
        run(input);
        return;
      }
      if (frame !== null) return;
      frame = globalThis.requestAnimationFrame(() => {
        frame = null;
        const target = latest;
        latest = null;
        run(target);
      });
    },
    dispose() {
      if (frame !== null) globalThis.cancelAnimationFrame?.(frame);
      frame = null;
      latest = null;
    },
  };
}

export function createCockpitHud({ ctx, state, isDisposed, getTheme, styleRegistry, renderedRoots, visibleRoots, surfaceListeners,
  surfaceRegistry, watchSurface, hudControllers, observedHeights, scheduleHudResizeFromDom, consumeImmediateResize, applyCollapsedLayoutClass,
  persistFloatingPrefs, dismissHudHints, dismissAllIssues, notifyRender, refreshAll, setHudCollapsed, toggleHudPin, openCockpitFromHud, closeNativeHud,
  openMainArea, closeFloatingHud, hasNativeHudApi, updateLiveClocks, renderHudApprovalRow, renderHudStalledRow, renderHudRunningRow }) {
  function countDistinctSessions(items) {
    return new Set((items || []).map(item => item?.sessionId).filter(Boolean)).size;
  }

  function buildListSignature(filter) {
    const common = row => [row.key, row.sessionId, row.sessionTitle, row.source, row.relayTag, row.keepaliveTag, row.recoveryTag];
    const issue = row => [common(row), row.badgeLabel, row.level, row.reasonCode, row.reason, issueEvidence(row),
      row.sinceMs, row.terminalError, row.guardDetails, row.guardGeneration, row.runId, row.startedAtMs, row.endedAtMs,
      row.turnId, row.turnStartedMs, row.sessionUpdatedAtMs, row.canAbortSession, canDismissIssue(row)];
    const theme = getTheme();
    return JSON.stringify([
      filter, state.loading, state.disconnected, state.error, state.hudHint, state.guardSyncError,
      state.confirmKey, theme?.scheme ?? theme?.theme ?? theme, [...state.busyActions], [...state.readback], [...state.cardErrors],
      cockpitEmptyTitle(state),
      (filter === "all" || filter === "approvals") && state.approvals.map(row => [
        common(row), row.interactionId, row.kind, row.canDirectApprove, row.toolName, row.summary, row.waitingSinceMs,
      ]),
      (filter === "all" || filter === "stalled") && state.stalledOrError.map(issue),
      (filter === "all" || filter === "suspected") && state.suspected.map(issue),
      (filter === "all" || filter === "running") && state.running.map(row => [
        common(row), row.isBackground, row.coverageLimited, row.activeTaskCount, row.subtaskErrorCount,
        row.subtaskConcernCount, row.startedAtMs, hudRunningSnippet(row),
      ]),
    ]);
  }

  function renderHudListContent(doc) {
    const nodes = [];
    const notice = [state.hudHint, state.guardSyncError].filter(Boolean).join(" · ");
    if (notice) {
      nodes.push(el(doc, "div", { class: "ekdp-ck-hud-notice", role: "status" }, [
        el(doc, "span", { text: notice }),
        el(doc, "button", {
          type: "button", class: "ekdp-ck-hud-icon-btn ekdp-ck-hud-nodrag", "aria-label": "关闭提示",
          onClick: dismissHudHints,
        }, [svgIcon(doc, CLOSE_ICON_PATH, 11)]),
      ]));
    }
    if (state.loading && !state.lastUpdatedMs && !state.guardAlerts.length && !state.relayRun) {
      nodes.push(el(doc, "div", { class: "ekdp-ck-hud-calm", text: "正在读取所有对话状态…" }));
      return { nodes, visibleCount: 0 };
    }
    if (state.disconnected || (state.error && state.scannedCount === 0)) {
      nodes.push(el(doc, "div", { class: "ekdp-ck-hud-row" }, [
        el(doc, "span", { class: "ekdp-ck-hud-calm", text: state.disconnected ? "核心暂未连接，等待重连…" : (state.error || "刷新暂不可用") }),
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-xs",
          text: "重试",
          onClick: () => void refreshAll({ manual: true, forceViews: true }),
        }),
      ]));
      return { nodes, visibleCount: 0 };
    }
    if (state.error) {
      nodes.push(el(doc, "div", { class: "ekdp-ck-hud-notice", role: "status" }, [
        el(doc, "span", { text: `刷新失败（保留上次状态）：${state.error}` }),
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-xs ekdp-ck-hud-nodrag",
          text: "重试",
          onClick: () => void refreshAll({ manual: true, forceViews: true }),
        }),
      ]));
    }

    const filter = state.hudFilter;
    if (filter === "stalled" && state.stalledOrError.length > 0) {
      const dismissable = state.stalledOrError.filter(item => canDismissIssue(item));
      if (dismissable.length > 0) {
        const snapshot = dismissable.slice();
        const sessionCount = countDistinctSessions(state.stalledOrError);
        nodes.push(el(doc, "div", { class: "ekdp-ck-hud-batch-bar ekdp-ck-hud-nodrag" }, [
          el(doc, "span", { text: `${sessionCount} 个会话，${state.stalledOrError.length} 条异常` }),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-btn is-ghost is-xs ekdp-ck-hud-nodrag",
            "data-ekdp-hud-action": "dismiss-all-issues",
            title: "忽略当前列出的全部已结束报错",
            text: `全部忽略（${snapshot.length}）`,
            onClick: event => {
              event?.stopPropagation?.();
              void dismissAllIssues?.(snapshot);
            },
          }),
        ]));
      }
    }

    const rows = [];
    if (filter === "all" || filter === "approvals") {
      for (const item of state.approvals) {
        rows.push([item, renderHudApprovalRow]);
      }
    }
    if (filter === "all" || filter === "stalled") {
      for (const item of state.stalledOrError) {
        rows.push([item, renderHudStalledRow]);
      }
    }
    if (filter === "all" || filter === "suspected") {
      for (const item of state.suspected) rows.push([item, renderHudStalledRow]);
    }
    if (filter === "all" || filter === "running") {
      for (const item of state.running) {
        rows.push([item, renderHudRunningRow]);
      }
    }

    if (rows.length > 0) {
      return { nodes, rows, visibleCount: rows.length };
    }

    if (filter !== "all") {
      nodes.push(el(doc, "button", {
        type: "button",
        class: "ekdp-ck-hud-empty-filter",
        text: "当前无此类对话 · 点击查看全部",
        onClick: () => {
          state.hudFilter = "all";
          notifyRender();
        },
      }));
      return { nodes, visibleCount: 0 };
    }

    nodes.push(el(doc, "div", { class: "ekdp-ck-hud-calm" }, [
      el(doc, "span", { class: "ekdp-ck-dot is-success", "aria-hidden": "true" }),
      el(doc, "span", { text: cockpitEmptyTitle(state) }),
    ]));
    return { nodes, visibleCount: 0 };
  }

  function renderStatusCapsules(doc, { collapsed = false, onSelect } = {}) {
    if (collapsed && state.disconnected) {
      return el(doc, "span", { class: "ekdp-ck-hud-calm-tag is-danger", text: "未连接" });
    }
    const allZero = state.approvals.length === 0 && state.stalledOrError.length === 0 && state.suspected.length === 0 && state.running.length === 0;
    const makeCapsule = (key, label, count, toneClass, extraTitle = "") => {
      const selected = !collapsed && state.hudFilter === key;
      const cls = [
        "ekdp-ck-hud-pill",
        "ekdp-ck-hud-nodrag",
        count > 0 ? toneClass : (allZero ? "is-calm" : ""),
        selected ? "is-selected" : "",
      ].filter(Boolean).join(" ");
      const baseTitle = collapsed
        ? (count ? `展开并只看「${label}」对话` : "展开查看全部对话")
        : (selected ? "点击恢复查看全部" : `只看「${label}」对话`);
      const fullTitle = extraTitle ? `${extraTitle} · ${baseTitle}` : baseTitle;
      return el(doc, "button", {
        type: "button",
        role: "tab",
        class: cls,
        "data-ekdp-hud-filter": key,
        "aria-selected": String(selected),
        "aria-label": extraTitle ? `${label} ${count}（${extraTitle}）` : `${label} ${count}`,
        title: fullTitle,
        text: `${label} ${count}`,
        onClick: () => {
          if (collapsed) {
            state.hudFilter = count ? key : "all";
            if (typeof onSelect === "function") onSelect(state.hudFilter);
            else notifyRender();
            return;
          }
          state.hudFilter = selected ? "all" : key;
          if (typeof onSelect === "function") onSelect(key);
          else notifyRender();
        },
      });
    };

    const errorSessions = countDistinctSessions(state.stalledOrError);
    const errorTitle = state.stalledOrError.length > 0 ? `${errorSessions} 个会话，${state.stalledOrError.length} 条异常` : "";
    return el(doc, "div", {
      class: "ekdp-ck-hud-pills",
      role: "tablist",
      "aria-label": "按状态筛选对话",
    }, [
      makeCapsule("approvals", "审批", state.approvals.length, "is-warning"),
      makeCapsule("stalled", "异常", state.stalledOrError.length, "is-danger", errorTitle),
      ...(state.suspected.length ? [makeCapsule("suspected", "关注", state.suspected.length, "is-warning")] : []),
      makeCapsule("running", "运行", state.running.length, "is-accent"),
    ]);
  }

  function ensureHudController(root, doc) {
    let ctrl = hudControllers.get(root);
    if (ctrl) return ctrl;

    const barHost = doc.createElement("header");
    barHost.className = "ekdp-ck-hud-bar";

    const bodyEl = doc.createElement("div");
    bodyEl.className = "ekdp-ck-hud-body";

    const contentEl = doc.createElement("div");
    contentEl.className = "ekdp-ck-hud-content";
    bodyEl.append(contentEl);

    let ro = null;
    if (typeof globalThis.ResizeObserver === "function") {
      ro = new globalThis.ResizeObserver(entries => {
        if (isDisposed() || !root.isConnected) return;
        for (const entry of entries || []) {
          const h = entry?.contentRect?.height;
          if (entry?.target && Number.isFinite(h) && h > 0) {
            observedHeights.set(entry.target, h);
          }
        }
        if (!state.hudCollapsed) {
          scheduleHudResizeFromDom(root);
        }
      });
      ro.observe(contentEl);
      ro.observe(barHost);
    }

    ctrl = {
      barHost,
      bodyEl,
      contentEl,
      cachedSig: "",
      cachedVisibleCount: 0,
      enterFrame: null,
      wasCollapsed: state.hudCollapsed,
      dispose() {
        if (ctrl.enterFrame !== null) {
          globalThis.cancelAnimationFrame?.(ctrl.enterFrame);
          ctrl.enterFrame = null;
        }
        try {
          ro?.disconnect?.();
        } catch {
          // ignore
        }
        ctrl.cachedSig = "";
        hudControllers.delete(root);
      },
    };
    hudControllers.set(root, ctrl);
    return ctrl;
  }

  function renderNativeHudBody(doc, root) {
    root.className = "ekdp-ck-root ekdp-p-root is-hud";
    root.setAttribute("data-ekdp-hud", "true");
    const ctrl = ensureHudController(root, doc);

    const collapsed = state.hudCollapsed;
    const totalActionable = state.approvals.length + state.stalledOrError.length + state.suspected.length + state.running.length;
    const allCalm = !state.disconnected && totalActionable === 0;
    const pulseClass = state.disconnected
      ? "is-danger"
      : state.approvals.length > 0
        ? "is-warning is-live"
        : state.stalledOrError.length > 0
          ? "is-danger"
          : state.suspected.length > 0 ? "is-warning"
          : state.running.length > 0
            ? "is-accent is-live"
            : "is-success";
    const pinTitle = state.hudPinned ? "已置顶，点击取消置顶" : "未置顶，点击置顶窗口";
    const collapseTitle = collapsed ? "展开悬浮小窗" : "收起悬浮小窗";

    ctrl.barHost.setAttribute("data-ekdp-hud-calm", String(allCalm));
    const leftNodes = [
      el(doc, "span", {
        class: `ekdp-ck-dot ${pulseClass}`,
        title: state.disconnected ? "核心暂未连接" : (allCalm ? "所有对话运行平稳" : "任务状态指示"),
        "aria-hidden": "true",
      }),
    ];

    const expandCollapseBtn = el(doc, "button", {
      type: "button",
      class: "ekdp-ck-hud-icon-btn ekdp-ck-hud-nodrag",
      "data-ekdp-hud-action": "toggle-collapse",
      title: collapseTitle,
      "aria-label": collapseTitle,
      "aria-expanded": String(!collapsed),
      onClick: () => setHudCollapsed(!state.hudCollapsed, { persist: true, immediateResize: true }),
    }, [svgIcon(doc, collapsed ? CHEVRON_DOWN_PATH : CHEVRON_UP_PATH, 13)]);

    const controlButtons = collapsed
      ? [expandCollapseBtn]
      : [
        el(doc, "button", {
          type: "button",
          class: `ekdp-ck-hud-icon-btn ekdp-ck-hud-pin ekdp-ck-hud-nodrag${state.hudPinned ? " is-pinned" : ""}`,
          "data-ekdp-hud-action": "pin",
          title: pinTitle,
          "aria-label": pinTitle,
          "aria-pressed": String(state.hudPinned),
          disabled: state.hudPinBusy,
          onClick: () => void toggleHudPin(),
        }, [svgIcon(doc, PIN_ICON_PATH, 13)]),
        expandCollapseBtn,
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-hud-icon-btn ekdp-ck-hud-nodrag",
          "data-ekdp-hud-action": "open-full",
          title: "打开完整任务总览",
          "aria-label": "打开完整任务总览",
          onClick: () => void openCockpitFromHud(),
        }, [svgIcon(doc, EXPAND_ICON_PATH, 13)]),
      ];
    controlButtons.push(el(doc, "button", {
      type: "button",
      class: "ekdp-ck-hud-icon-btn ekdp-ck-hud-nodrag",
      "data-ekdp-hud-action": "close",
      title: "关闭悬浮小窗",
      "aria-label": "关闭悬浮小窗",
      onClick: () => void closeNativeHud(),
    }, [svgIcon(doc, CLOSE_ICON_PATH, 13)]));

    reconcileViewChildren(ctrl.barHost, [
      el(doc, "div", { class: "ekdp-ck-hud-left" }, leftNodes),
      renderStatusCapsules(doc, {
        collapsed,
        onSelect: () => {
          if (state.hudCollapsed) {
            setHudCollapsed(false, { persist: true, immediateResize: true });
          } else {
            notifyRender();
          }
        },
      }),
      el(doc, "div", { class: "ekdp-ck-hud-grip", "aria-hidden": "true" }),
      el(doc, "div", { class: "ekdp-ck-hud-controls ekdp-ck-hud-nodrag" }, controlButtons),
    ]);

    if (collapsed) {
      if (ctrl.enterFrame !== null) {
        globalThis.cancelAnimationFrame?.(ctrl.enterFrame);
        ctrl.enterFrame = null;
      }
      ctrl.bodyEl.classList.remove("is-entering");
      // Detach bodyEl from DOM (removes display, focus, hit testing) while
      // retaining at most one cached list tree for instant unchanged re-expand.
      if (root.children.length !== 1 || root.children[0] !== ctrl.barHost) {
        ctrl.bodyEl.remove();
        if (ctrl.barHost.parentNode !== root) root.append(ctrl.barHost);
      }
      ctrl.wasCollapsed = true;
      root.setAttribute("data-ekdp-hud-scrollable", "false");
      applyCollapsedLayoutClass(root);
    } else {
      const nextSig = buildListSignature(state.hudFilter);
      // A new view can carry the same text and id. Recheck approval evidence
      // separately so a stale handler cannot survive a detached refresh.
      const hasApprovals = state.approvals.length > 0 && (state.hudFilter === "all" || state.hudFilter === "approvals");
      const canReuseList = !hasApprovals && ctrl.cachedSig === nextSig;
      let visibleCount = ctrl.cachedVisibleCount;
      if (!canReuseList) {
        const rendered = renderHudListContent(doc);
        visibleCount = rendered.visibleCount;
        reconcileCardRows(ctrl.contentEl, rendered.nodes, rendered.rows || [], state);
        ctrl.cachedSig = nextSig;
        ctrl.cachedVisibleCount = visibleCount;
      }
      if (root.children.length !== 2 || root.children[0] !== ctrl.barHost || root.children[1] !== ctrl.bodyEl) {
        if (ctrl.barHost.parentNode !== root) root.append(ctrl.barHost);
        if (ctrl.bodyEl.parentNode !== root) root.append(ctrl.bodyEl);
      }
      if (canReuseList && ctrl.wasCollapsed) {
        updateLiveClocks?.();
      }
      if (ctrl.wasCollapsed) {
        ctrl.wasCollapsed = false;
        ctrl.bodyEl.classList.add("is-entering");
        if (typeof globalThis.requestAnimationFrame === "function") {
          if (ctrl.enterFrame !== null) globalThis.cancelAnimationFrame?.(ctrl.enterFrame);
          ctrl.enterFrame = globalThis.requestAnimationFrame(() => {
            ctrl.enterFrame = null;
            ctrl.bodyEl.classList.remove("is-entering");
          });
        } else {
          ctrl.bodyEl.classList.remove("is-entering");
        }
      }
      const scrollable = visibleCount > HUD_MAX_VISIBLE_CARDS;
      root.setAttribute("data-ekdp-hud-scrollable", String(scrollable));
      ctrl.bodyEl.classList.toggle("is-scrollable", scrollable);
      applyCollapsedLayoutClass(root);
    }

    const immediate = consumeImmediateResize();
    scheduleHudResizeFromDom(root, { immediate });
  }

  function renderFloatingHud(element) {
    const doc = element.ownerDocument || document;
    const removeStyle = styleRegistry.acquire(doc, element);

    const root = doc.createElement("aside");
    root.className = "ekdp-ck-float";
    root.setAttribute("role", "region");
    root.setAttribute("aria-label", "任务总览悬浮小窗");
    applyThemeToElement(root, getTheme() || ctx.ui?.theme?.(), ctx);
    element.replaceChildren(root);
    renderedRoots.add(root);
    const stopWatching = watchSurface(root);
    const card = el(doc, "div", { class: "ekdp-ck-float-card" });
    const body = el(doc, "div", { class: "ekdp-ck-float-body ekdp-ck-hud-nodrag" });
    root.append(card);

    const draw = () => {
      if (isDisposed() || !root.isConnected) return;
      const collapsed = state.floatingHudCollapsed;
      const expanded = !collapsed;
      const bar = el(doc, "div", { class: "ekdp-ck-float-bar" }, [
        el(doc, "div", { class: "ekdp-ck-float-left" }, [
          el(doc, "span", {
            class: `ekdp-ck-dot ${state.disconnected ? "is-danger" : state.approvals.length > 0 ? "is-warning is-live" : state.stalledOrError.length > 0 ? "is-danger" : state.suspected.length > 0 ? "is-warning" : state.running.length > 0 ? "is-accent is-live" : "is-success"}`,
            "aria-hidden": "true",
          }),
          renderStatusCapsules(doc, {
            collapsed,
            onSelect: () => {
              if (state.floatingHudCollapsed) {
                state.floatingHudCollapsed = false;
                persistFloatingPrefs();
              }
              notifyRender();
            },
          }),
        ]),
        el(doc, "div", { class: "ekdp-ck-hud-controls ekdp-ck-hud-nodrag" }, [
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-hud-icon-btn ekdp-ck-hud-nodrag",
            title: expanded ? "收起悬浮小窗" : "展开悬浮小窗",
            "aria-label": expanded ? "收起悬浮小窗" : "展开悬浮小窗",
            "aria-expanded": String(expanded),
            onClick: () => {
              state.floatingHudCollapsed = !state.floatingHudCollapsed;
              persistFloatingPrefs();
              notifyRender();
            },
          }, [svgIcon(doc, expanded ? CHEVRON_UP_PATH : CHEVRON_DOWN_PATH, 13)]),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-hud-icon-btn ekdp-ck-hud-nodrag",
            title: "打开完整任务总览",
            "aria-label": "打开完整任务总览",
            onClick: () => openMainArea(),
          }, [svgIcon(doc, EXPAND_ICON_PATH, 13)]),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-hud-icon-btn ekdp-ck-hud-nodrag",
            title: "关闭悬浮小窗",
            "aria-label": "关闭悬浮小窗",
            onClick: () => closeFloatingHud(true),
          }, [svgIcon(doc, CLOSE_ICON_PATH, 13)]),
        ]),
      ]);

      const cardChildren = [bar];
      if (expanded) {
        const modeText = hasNativeHudApi()
          ? "应用内悬浮模式（可随时切换为独立置顶小窗）"
          : "应用内悬浮模式";
        const { nodes, rows } = renderHudListContent(doc);
        const mode = el(doc, "div", { class: "ekdp-ck-float-mode-note" }, [
          el(doc, "span", { text: modeText }),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-link-btn",
            text: state.refreshing ? "刷新中…" : "刷新",
            onClick: () => void refreshAll({ manual: true, forceViews: true }),
          }),
        ]);
        reconcileCardRows(body, [mode, ...nodes], rows || [], state);
        cardChildren.push(body);
      }

      card.classList.toggle("is-expanded", expanded);
      reconcileViewChildren(card, cardChildren);
    };

    surfaceListeners.add(draw);
    draw();

    return surfaceRegistry.track(() => {
      surfaceListeners.delete(draw);
      stopWatching();
      renderedRoots.delete(root);
      root.remove();
      removeStyle();
    });
  }

  return { renderNativeHudBody, renderFloatingHud };
}

import { formatClock } from "../model/format.js";
import { el, svgIcon, applyThemeToElement, CLOSE_ICON_PATH, PIN_ICON_PATH, CHEVRON_DOWN_PATH, CHEVRON_UP_PATH, EXPAND_ICON_PATH } from "./dom.js";
import { HUD_MAX_VISIBLE_CARDS } from "../services/hud-bridge.js";
import { reconcileViewChildren } from "../state/store.js";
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
  persistFloatingPrefs, showHudHint, notifyRender, refreshAll, setHudCollapsed, toggleHudPin, openCockpitFromHud, closeNativeHud,
  openMainArea, closeFloatingHud, hasNativeHudApi, renderHudApprovalRow, renderHudStalledRow, renderHudRunningRow }) {
  function renderHudListContent(doc, { inNativeHud }) {
    const nodes = [];
    const syncHint = state.guardSyncError || (state.guardSnapshotUpdatedAt && state.guardAlerts.length ? `防卡死提醒同步于 ${formatClock(state.guardSnapshotUpdatedAt)}` : "");
    if ((inNativeHud && state.hudHint) || syncHint) {
      nodes.push(el(doc, "div", { class: "ekdp-ck-hud-notice", role: "status" }, [
        el(doc, "span", { text: state.hudHint || syncHint }),
        state.hudHint ? el(doc, "button", {
          type: "button", class: "ekdp-ck-icon-btn ekdp-ck-hud-icon-btn", "aria-label": "关闭提示",
          onClick: () => showHudHint(""),
        }, [svgIcon(doc, CLOSE_ICON_PATH, 11)]) : null,
      ]));
    }
    if (state.loading && !state.lastUpdatedMs && !state.guardAlerts.length && !state.relayRun) {
      nodes.push(el(doc, "div", { class: "ekdp-ck-hud-calm", text: "正在读取所有对话状态…" }));
      return { nodes, visibleCount: 0 };
    }
    if (state.disconnected) {
      nodes.push(el(doc, "div", { class: "ekdp-ck-hud-row" }, [
        el(doc, "span", { class: "ekdp-ck-hud-calm", text: "核心暂未连接，等待重连…" }),
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-btn is-xs",
          text: "重试",
          onClick: () => void refreshAll({ manual: true, forceViews: true }),
        }),
      ]));
      return { nodes, visibleCount: 0 };
    }

    const filter = state.hudFilter;
    const rows = [];
    if (filter === "all" || filter === "approvals") {
      for (const item of state.approvals) {
        rows.push(renderHudApprovalRow(doc, item));
      }
    }
    if (filter === "all" || filter === "stalled") {
      for (const item of state.stalledOrError) {
        rows.push(renderHudStalledRow(doc, item));
      }
    }
    if (filter === "all" || filter === "suspected") {
      for (const item of state.suspected) rows.push(renderHudStalledRow(doc, item));
    }
    if (filter === "all" || filter === "running") {
      for (const item of state.running) {
        rows.push(renderHudRunningRow(doc, item));
      }
    }

    if (rows.length > 0) {
      nodes.push(...rows);
      return { nodes, visibleCount: rows.length };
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
    const allZero = state.approvals.length === 0 && state.stalledOrError.length === 0 && state.suspected.length === 0 && state.running.length === 0;
    const makeCapsule = (key, label, count, toneClass) => {
      const selected = !collapsed && state.hudFilter === key;
      const cls = [
        "ekdp-ck-hud-pill",
        "ekdp-ck-hud-nodrag",
        count > 0 ? toneClass : (allZero ? "is-calm" : ""),
        selected ? "is-selected" : "",
      ].filter(Boolean).join(" ");
      return el(doc, "button", {
        type: "button",
        role: "tab",
        class: cls,
        "data-ekdp-hud-filter": key,
        "aria-selected": String(selected),
        title: collapsed
          ? `展开并只看「${label}」对话`
          : (selected ? "点击恢复查看全部" : `只看「${label}」对话`),
        text: `${label} ${count}`,
        onClick: () => {
          if (collapsed) {
            state.hudFilter = key;
            if (typeof onSelect === "function") onSelect(key);
            else notifyRender();
            return;
          }
          state.hudFilter = selected ? "all" : key;
          if (typeof onSelect === "function") onSelect(key);
          else notifyRender();
        },
      });
    };

    return el(doc, "div", {
      class: "ekdp-ck-hud-pills",
      role: "tablist",
      "aria-label": "按状态筛选对话",
    }, [
      makeCapsule("approvals", "审批", state.approvals.length, "is-warning"),
      makeCapsule("stalled", "异常", state.stalledOrError.length, "is-danger"),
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
      dispose() {
        try {
          ro?.disconnect?.();
        } catch {
          // ignore
        }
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
    if (collapsed && state.disconnected) {
      leftNodes.push(el(doc, "span", { class: "ekdp-ck-hud-calm-tag is-danger", text: "未连接" }));
    }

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
        el(doc, "button", {
          type: "button",
          class: "ekdp-ck-hud-icon-btn ekdp-ck-hud-nodrag",
          "data-ekdp-hud-action": "close",
          title: "关闭悬浮小窗",
          "aria-label": "关闭悬浮小窗",
          onClick: () => void closeNativeHud(),
        }, [svgIcon(doc, CLOSE_ICON_PATH, 13)]),
      ];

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
      el(doc, "div", { class: "ekdp-ck-hud-controls" }, controlButtons),
    ]);

    if (collapsed) {
      reconcileViewChildren(ctrl.contentEl, []);
      if (root.children.length !== 1 || root.children[0] !== ctrl.barHost) {
        ctrl.bodyEl.remove();
        if (ctrl.barHost.parentNode !== root) root.append(ctrl.barHost);
      }
      root.setAttribute("data-ekdp-hud-scrollable", "false");
      applyCollapsedLayoutClass(root);
    } else {
      const { nodes, visibleCount } = renderHudListContent(doc, { inNativeHud: true });
      reconcileViewChildren(ctrl.contentEl, nodes);
      if (root.children.length !== 2 || root.children[0] !== ctrl.barHost || root.children[1] !== ctrl.bodyEl) {
        if (ctrl.barHost.parentNode !== root) root.append(ctrl.barHost);
        if (ctrl.bodyEl.parentNode !== root) root.append(ctrl.bodyEl);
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

    const draw = () => {
      if (isDisposed() || !root.isConnected) return;
      const collapsed = state.floatingHudCollapsed;
      const expanded = !collapsed;
      const bar = el(doc, "div", { class: "ekdp-ck-float-bar" }, [
        el(doc, "div", { class: "ekdp-ck-float-left" }, [
          el(doc, "span", {
            class: `ekdp-ck-dot ${state.approvals.length > 0 ? "is-warning is-live" : state.stalledOrError.length > 0 ? "is-danger" : state.suspected.length > 0 ? "is-warning" : state.running.length > 0 ? "is-accent is-live" : "is-success"}`,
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
        el(doc, "div", { class: "ekdp-ck-hud-controls" }, [
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-hud-icon-btn",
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
            class: "ekdp-ck-hud-icon-btn",
            title: "打开完整任务总览",
            "aria-label": "打开完整任务总览",
            onClick: () => openMainArea(),
          }, [svgIcon(doc, EXPAND_ICON_PATH, 13)]),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ck-hud-icon-btn",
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
        const { nodes } = renderHudListContent(doc, { inNativeHud: false });
        cardChildren.push(
          el(doc, "div", { class: "ekdp-ck-float-body" }, [
            el(doc, "div", { class: "ekdp-ck-float-mode-note" }, [
              el(doc, "span", { text: modeText }),
              el(doc, "button", {
                type: "button",
                class: "ekdp-ck-link-btn",
                text: state.refreshing ? "刷新中…" : "刷新",
                onClick: () => void refreshAll({ manual: true, forceViews: true }),
              }),
            ]),
            ...nodes,
          ]),
        );
      }

      reconcileViewChildren(root, [el(doc, "div", { class: `ekdp-ck-float-card${expanded ? " is-expanded" : ""}` }, cardChildren)]);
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

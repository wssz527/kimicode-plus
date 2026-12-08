import STYLES from "../styles/guard.css";
import { el, createSvg, observeHostTheme, ICONS } from "./dom.js";
import { taskActionLabel } from "../services/actions.js";
import { reconcileViewChildren } from "../../../cockpit-src/src/state/store.js";

export function createGuardFloating({ ctx, state, isDisposed, getPanel, getUnackedHighAlerts, guardAlertSnapshot, cockpitLink, linkedCockpitAlerts, openSession, runScan }) {
  let floatingHandle = null;
  let floatingRender = null;
  function disposeFloatingBanner() {
    if (floatingHandle) {
      const h = floatingHandle;
      floatingHandle = null;
      floatingRender = null;
      try { h.dispose(); } catch {}
    }
  }

  function syncFloatingBanner({ link = true } = {}) {
    if (isDisposed()) {
      disposeFloatingBanner();
      return;
    }
    if (link) cockpitLink?.sync(guardAlertSnapshot());
    const highAlerts = getUnackedHighAlerts().filter(alert => !linkedCockpitAlerts.has(alert.id));
    if (!state.settings.showFloatingBanner || highAlerts.length === 0) {
      disposeFloatingBanner();
      return;
    }
    if (floatingHandle && floatingRender) {
      floatingRender(highAlerts);
      return;
    }
    if (typeof ctx?.ui?.mount !== "function") return;

    floatingHandle = ctx.ui.mount("floating", container => {
      const doc = container.ownerDocument || document;
      container.style.pointerEvents = "none";

      const host = doc.createElement("div");
      host.setAttribute("data-ekdp-guard-banner", "true");
      host.classList.add("ekdp-guard-banner");
      const style = doc.createElement("style");
      style.textContent = STYLES;
      const box = doc.createElement("div");
      box.className = "guard-banner";
      box.setAttribute("role", "alert");
      box.setAttribute("aria-live", "assertive");
      host.append(style, box);
      container.append(host);

      const stopTheme = observeHostTheme(ctx, host);

      const render = alerts => {
        if (isDisposed() || !alerts.length) return;
        let activeIdx = alerts.findIndex(item => item.id === state.bannerSelectedId);
        if (activeIdx < 0) {
          activeIdx = Math.max(0, Math.min(state.bannerIndex || 0, alerts.length - 1));
        }
        const primary = alerts[activeIdx];
        state.bannerIndex = activeIdx;
        state.bannerSelectedId = primary.id;

        const busy = state.busyKeys.has(primary.id);
        const headline = primary.kind === "TOOL_LOOP"
          ? `反复报错 · ${primary.toolName} (${primary.failCount} 次)`
          : `后台任务异常 · ${primary.label}`;
        const subtitle = primary.kind === "TOOL_LOOP"
          ? `${primary.sessionTitle} · ${primary.summary}`
          : `${primary.sessionTitle} · ${primary.summary}`;

        const pagerNode = alerts.length > 1
          ? el(doc, "div", { class: "guard-banner-pager", role: "group", "aria-label": "切换提醒" }, [
              el(doc, "button", {
                type: "button",
                class: "guard-banner-page-btn",
                "aria-label": "上一条提醒",
                title: "上一条提醒",
                text: "‹",
                onClick: () => {
                  const nextIdx = (activeIdx - 1 + alerts.length) % alerts.length;
                  state.bannerIndex = nextIdx;
                  state.bannerSelectedId = alerts[nextIdx].id;
                  render(alerts);
                },
              }),
              el(doc, "span", { class: "guard-banner-count", text: `${activeIdx + 1}/${alerts.length}` }),
              el(doc, "button", {
                type: "button",
                class: "guard-banner-page-btn",
                "aria-label": "下一条提醒",
                title: "下一条提醒",
                text: "›",
                onClick: () => {
                  const nextIdx = (activeIdx + 1) % alerts.length;
                  state.bannerIndex = nextIdx;
                  state.bannerSelectedId = alerts[nextIdx].id;
                  render(alerts);
                },
              }),
            ])
          : null;

        const topRow = el(doc, "div", { class: "guard-banner-top" }, [
          el(doc, "div", { class: "guard-banner-head" }, [
            el(doc, "span", { class: "guard-banner-dot", "aria-hidden": "true" }),
            el(doc, "span", { class: "guard-banner-title", text: headline }),
            pagerNode,
          ]),
          el(doc, "button", {
            type: "button",
            class: "guard-b-close",
            "aria-label": "忽略当前提醒条",
            title: "忽略这一条提醒（可在右侧「防卡死提醒」面板查看）",
            onClick: () => {
              state.dismissedBannerFingerprints.add(primary.fingerprint);
              state.bannerSelectedId = "";
              syncFloatingBanner();
            },
          }, [createSvg(doc, ICONS.close, 13)]),
        ]);

        const subLine = el(doc, "p", { class: "guard-banner-sub", text: subtitle, title: subtitle });

        const actionsRow = el(doc, "div", { class: "guard-banner-actions" }, [
          el(doc, "button", {
            type: "button", class: "guard-b-btn is-primary", disabled: busy,
            text: taskActionLabel(primary),
            onClick: () => { void openSession(primary.sessionId); },
          }),
          el(doc, "button", {
            type: "button",
            class: "guard-b-btn",
            text: "查看详情",
            onClick: () => {
              getPanel()?.open?.();
              void runScan("open");
            },
          }),
        ]);

        reconcileViewChildren(box, [topRow, subLine, actionsRow]);
      };

      floatingRender = render;
      render(highAlerts);

      return () => {
        stopTheme();
        if (floatingRender === render) floatingRender = null;
        host.remove();
      };
    });
  }

  return { disposeFloatingBanner, syncFloatingBanner };
}

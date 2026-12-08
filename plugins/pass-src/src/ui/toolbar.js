import { el, svgIcon, applyThemeToElement } from './dom.js';
import { KEY_ICON_PATH } from './icons.js';
import { EXPIRING_SOON_MS, formatRemaining } from '../state/expiry.js';

function shortWorkdir(cwd) {
  const raw = typeof cwd === "string" ? cwd.trim() : "";
  if (!raw) return "";
  const normalized = raw.replace(/\\/g, "/").replace(/\/+$/, "");
  if (!normalized) return raw;
  const parts = normalized.split("/").filter(Boolean);
  if (parts.length <= 2) return normalized;
  return `${parts[parts.length - 2]}/${parts[parts.length - 1]}`;
}

export { shortWorkdir };

export function createToolbar({ ctx, state, styleRegistry, themedRoots, countdownViews, toolbarRenderers,
  isDisposed, getActivePass, openPanel, revokePass }) {
  function renderToolbarWidget(element) {
    const doc = element.ownerDocument || document;
    const removeStyle = styleRegistry.acquire(doc);
    const wrap = doc.createElement("div");
    wrap.className = "ekdp-ps-toolbar";
    applyThemeToElement(wrap, ctx.ui?.theme?.());
    element.replaceChildren(wrap);
    themedRoots.add(wrap);

    let renderedMode = "";
    let renderedSessionId = "";
    let pillGroup = null;
    let pillText = null;
    function updateCountdown(pass, now) {
      const remaining = Math.max(0, pass.expiresAt - now);
      pillGroup?.classList.toggle("is-expiring", remaining <= EXPIRING_SOON_MS);
      if (pillText) pillText.textContent = `免确认 ${formatRemaining(remaining)} · 已放行 ${pass.approvedCount}`;
    }

    const draw = () => {
      if (isDisposed() || !wrap.isConnected) return;
      const now = Date.now();
      const sid = state.currentSessionId;
      const pass = getActivePass(sid, now);

      if (!pass) {
        if (renderedMode === "idle" && renderedSessionId === sid) return;
        countdownViews.delete(wrap);
        renderedMode = "idle";
        renderedSessionId = sid;
        wrap.replaceChildren(
          el(doc, "button", {
            type: "button",
            class: "ekdp-ps-pill",
            title: "为当前对话开启限时免确认（只对当前对话生效，危险命令照拦）",
            "aria-label": "打开临时免确认",
            onClick: event => {
              event.preventDefault();
              event.stopPropagation();
              openPanel();
            },
          }, [svgIcon(doc, KEY_ICON_PATH, 12), el(doc, "span", { text: "免确认" })]),
        );
        return;
      }

      const remainingMs = Math.max(0, pass.expiresAt - now);
      const isExpiring = remainingMs <= EXPIRING_SOON_MS;
      const pillLabel = `免确认 ${formatRemaining(remainingMs)} · 已放行 ${pass.approvedCount}`;

      if (renderedMode === "active" && renderedSessionId === sid) {
        updateCountdown(pass, now);
        return;
      }

      renderedMode = "active";
      renderedSessionId = sid;
      wrap.replaceChildren(
        el(doc, "div", {
          class: `ekdp-ps-pill-group${isExpiring ? " is-expiring" : ""}`,
          "data-ekdp-pass-pill-group": "true",
        }, [
          el(doc, "button", {
            type: "button",
            class: "ekdp-ps-pill-main",
            title: `查看当前对话的免确认状态与自动放行记录（目录：${pass.cwd}）`,
            onClick: event => {
              event.preventDefault();
              event.stopPropagation();
              openPanel();
            },
          }, [
            el(doc, "span", { class: "ekdp-ps-pill-dot", "aria-hidden": "true" }),
            svgIcon(doc, KEY_ICON_PATH, 12),
            el(doc, "span", { "data-ekdp-pass-pill-text": "true", text: pillLabel }),
          ]),
          el(doc, "span", { class: "ekdp-ps-pill-sep", "aria-hidden": "true" }),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ps-pill-revoke",
            title: "立即关闭当前对话临时免确认",
            "aria-label": "立即关闭当前对话临时免确认",
            onClick: event => {
              event.preventDefault();
              event.stopPropagation();
              void revokePass(sid);
            },
          }, ["× 关闭"]),
        ]),
      );
      pillGroup = wrap.querySelector("[data-ekdp-pass-pill-group]");
      pillText = wrap.querySelector("[data-ekdp-pass-pill-text]");
      countdownViews.set(wrap, updateCountdown);
    };

    toolbarRenderers.add(draw);
    draw();

    return () => {
      toolbarRenderers.delete(draw);
      countdownViews.delete(wrap);
      themedRoots.delete(wrap);
      wrap.remove();
      removeStyle();
    };
  }

  return renderToolbarWidget;
}

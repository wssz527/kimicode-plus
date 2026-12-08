import { createSvg, displayBasename, el, ICONS, observeHostTheme } from "./common.js";
import FLOATING_PROMPT_CSS from "../styles/banner.css";

export function mountProfileBanner(ctx, container, { alive, showProfile, ignorePrompt, dismiss }) {
  const doc = container.ownerDocument || document;
  container.style.pointerEvents = "none";

  const host = doc.createElement("div");
  host.setAttribute("data-ekdp-profiles-banner", "true");
  host.classList.add("ekdp-profiles-banner");
  const style = doc.createElement("style");
  style.textContent = FLOATING_PROMPT_CSS;
  const card = doc.createElement("div");
  card.className = "pf-float-card";
  card.setAttribute("role", "status");
  card.setAttribute("aria-live", "polite");
  host.append(style, card);
  container.append(host);

  const stopTheme = observeHostTheme(ctx, host);

  const render = data => {
    if (!alive() || !data) return;
    const { profile, matchType, diff: currentDiff, cwd, sessionId } = data;
    const dirName = displayBasename(cwd) || cwd;
    const modeHint = matchType === "exact" ? "精确匹配目录" : "目录及子目录匹配";

    const topRow = el(doc, "div", { class: "pf-float-top" }, [
      el(doc, "div", { class: "pf-float-head" }, [
        el(doc, "span", { class: "pf-float-icon" }, [createSvg(doc, ICONS.layers, 14)]),
        el(doc, "span", {
          class: "pf-float-title",
          text: `检测到项目配置方案《${profile.name}》`,
          title: `检测到项目配置方案《${profile.name}》`,
        }),
      ]),
      el(doc, "button", {
        type: "button",
        class: "pf-f-close",
        "aria-label": "忽略本次方案提示",
        title: "本次忽略",
        onClick: () => {
          ignorePrompt(profile.id, sessionId, cwd);
          dismiss();
        },
      }, [createSvg(doc, ICONS.close, 13)]),
    ]);

    const sub = el(doc, "p", {
      class: "pf-float-sub",
      text: `${dirName} · ${modeHint} · ${currentDiff.changedCount} 项配置存在差异`,
      title: cwd,
    });

    const chips = el(doc, "div", { class: "pf-float-chips" }, currentDiff.changedLabels.map(label =>
      el(doc, "span", { class: "pf-float-chip", text: label }),
    ));

    const actions = el(doc, "div", { class: "pf-float-actions" }, [
      el(doc, "button", {
        type: "button",
        class: "pf-f-btn is-primary",
        text: "一键套用",
        onClick: () => {
          showProfile(profile.id, "apply");
        },
      }),
      el(doc, "button", {
        type: "button",
        class: "pf-f-btn",
        text: "查看差异",
        onClick: () => {
          showProfile(profile.id, "diff");
        },
      }),
      el(doc, "button", {
        type: "button",
        class: "pf-f-btn is-ghost",
        text: "本次忽略",
        onClick: () => {
          ignorePrompt(profile.id, sessionId, cwd);
          dismiss();
        },
      }),
    ]);

    card.replaceChildren(topRow, sub, chips, actions);
  };

  return { render, dispose() { stopTheme(); host.remove(); } };
}

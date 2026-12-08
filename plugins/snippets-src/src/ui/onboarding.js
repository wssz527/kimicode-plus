import { button, el } from "./dom.js";

const example = {
  title: "提炼下一步行动",
  body: "请把上面的讨论整理成一份行动清单，标明每项行动的目标、负责人和待确认事项。",
};

export function createOnboarding(doc) {
  return el(doc, "p", "ekdp-snip-intro", "常用提示词存一次，以后点一下直接插进正在写的聊天。好回答可脱敏收藏和导出分享。");
}

export function createPromptEmptyState(doc, store) {
  const root = el(doc, "section", "ekdp-snip-card");
  root.append(
    el(doc, "div", "ekdp-snip-card-title", `试用示例 · ${example.title}`),
    el(doc, "div", "ekdp-snip-preview", example.body),
    button(doc, "试用示例，插入输入框", () => void store.handleUsePrompt(doc, example), "ekdp-snip-btn--primary"),
  );
  return root;
}

import { CLOSE_ICON_PATH } from "../model/constants.js";
import { svgIcon } from "./dom.js";

export function createFloatingBubble({ doc, onOpenSession, onDismiss } = {}) {
  const bubbleEl = doc.createElement("div");
  bubbleEl.className = "pet-bubble";

  const bubbleMain = doc.createElement("button");
  bubbleMain.type = "button";
  bubbleMain.className = "pet-bubble-main";

  const bubblePulse = doc.createElement("span");
  bubblePulse.className = "pet-bubble-pulse";
  bubblePulse.setAttribute("aria-hidden", "true");

  const bubbleText = doc.createElement("span");
  bubbleText.className = "pet-bubble-text";

  bubbleMain.append(bubblePulse, bubbleText);

  const bubbleClose = doc.createElement("button");
  bubbleClose.type = "button";
  bubbleClose.className = "pet-bubble-close";
  bubbleClose.setAttribute("aria-label", "暂时关闭提示气泡");
  bubbleClose.append(svgIcon(doc, CLOSE_ICON_PATH, 12));

  bubbleEl.append(bubbleMain, bubbleClose);

  let activeBubble = null;

  bubbleMain.addEventListener("click", e => {
    e.stopPropagation?.();
    if (activeBubble?.sessionId) {
      onOpenSession?.(activeBubble.sessionId);
    }
  });

  bubbleClose.addEventListener("click", e => {
    e.stopPropagation?.();
    if (activeBubble?.key) {
      onDismiss?.(activeBubble.key);
    }
  });

  function sync(bubble, { onLeftHalf = false, nearTop = false } = {}) {
    activeBubble = bubble || null;
    if (activeBubble) {
      const toneClass = activeBubble.tone === "approve"
        ? " is-approve"
        : (activeBubble.tone === "error" ? " is-error" : "");
      bubbleEl.className = `pet-bubble is-visible ${onLeftHalf ? "align-left" : "align-right"}${nearTop ? " pos-below" : ""}${toneClass}`;
      bubbleMain.classList.toggle("is-clickable", Boolean(activeBubble.sessionId));
      bubbleMain.title = activeBubble.title || activeBubble.text;
      bubbleText.textContent = activeBubble.text;
      bubblePulse.style.display = (activeBubble.tone === "approve" || activeBubble.tone === "error") ? "inline-block" : "none";
      bubbleClose.style.display = activeBubble.dismissible ? "inline-flex" : "none";
    } else {
      bubbleEl.className = "pet-bubble";
      bubbleMain.classList.remove("is-clickable");
      bubbleText.textContent = "";
    }
  }

  return {
    element: bubbleEl,
    mainButton: bubbleMain,
    closeButton: bubbleClose,
    sync,
    getActiveBubble() {
      return activeBubble;
    },
  };
}

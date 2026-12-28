import css from "../styles/context-images.css";
import { createContextImages } from "../ui/controller.js";

export { createContextImages } from "../ui/controller.js";

export function activate(ctx) {
  const doc = typeof document !== "undefined" ? document : null;
  if (!doc || !doc.body) return () => {};
  const win = typeof window !== "undefined" ? window : undefined;
  const style = doc.createElement("style");
  style.setAttribute("data-ekd-context-images-style", "1");
  style.setAttribute("data-ekdp-managed", "true");
  style.setAttribute("data-ekdp-plugin", "kimicode-plus.context-images");
  style.textContent = css;
  (doc.head || doc.body).append(style);

  const hasHostSession = typeof ctx?.activeSessionId === "function";
  const controller = createContextImages({
    doc,
    win,
    getSessionId: hasHostSession
      ? () => String(ctx.activeSessionId() || "").trim()
      : undefined,
    callAction: (action, payload) => ctx.core.request(action, payload),
  });
  controller.start();

  return () => {
    controller.dispose();
    style.remove();
  };
}

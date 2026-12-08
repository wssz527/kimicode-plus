import styles from "../styles/snippets.css";
import { createStore } from "../state/store.js";
import { BOOKMARK_ICON_PATH } from "../ui/dom.js";
import { mountPanel } from "../ui/panel.js";
import { mountToolbar } from "../ui/popover.js";

export { redactLocalPaths, redactExtraSecrets, redactContent, privacyStatus } from "../model/redact-rules.js";
export { extractTemplateVariables, renderTemplate, normalizeSnippetStore } from "../state/prompts.js";
export { createBookmark, normalizeBookmarks } from "../state/bookmarks.js";
export { buildRedactedMarkdown } from "../state/export.js";
export { createItemShardStore } from "../services/chunk-store.js";
export { findActiveComposerInput, insertIntoComposer } from "../services/composer.js";
export { renderShareCardToCanvas } from "../ui/share-card.js";

const PLUGIN_ID = "kimicode-plus.snippets";
const STYLE_ATTR = "data-ekdp-snippets-style";

export async function activate(ctx) {
  const store = createStore(ctx);
  const stylesByDocument = new Map();
  const cleanups = [];
  let panel;

  function track(cleanup) {
    if (typeof cleanup === "function") cleanups.push(cleanup);
    else if (typeof cleanup?.dispose === "function") cleanups.push(() => cleanup.dispose());
  }

  function ensureStyles(element) {
    const doc = element.ownerDocument || document;
    if (!doc.head || stylesByDocument.has(doc)) return;
    const style = doc.createElement("style");
    style.setAttribute(STYLE_ATTR, "1");
    style.textContent = styles;
    doc.head.appendChild(style);
    stylesByDocument.set(doc, style);
  }

  function openPanel(tab) {
    if (store.disposed) return;
    if (tab) store.state.activeTab = tab;
    if (store.state.activeTab !== "prompts") void store.loadCurrentSession();
    panel?.open?.();
    store.notifyAll();
  }

  if (ctx.rightPanel?.mount) {
    panel = ctx.rightPanel.mount({
      title: "提示词与收藏",
      render(element) {
        ensureStyles(element);
        return mountPanel(element, store);
      },
    });
    track(panel);
    track(ctx.entry?.add?.({ id: "snippets-panel", title: "提示词与收藏", icon: BOOKMARK_ICON_PATH, open: () => openPanel() }));
  }
  track(ctx.ui?.mount?.("composer-toolbar", element => {
    ensureStyles(element);
    return mountToolbar(element, store, openPanel);
  }));
  track(ctx.ui?.onThemeChange?.(theme => {
    store.state.scheme = theme?.scheme === "dark" ? "dark" : "light";
    store.notifyAll();
  }));
  store.start();

  const commands = [
    ["open", "打开提示词与收藏", () => { openPanel("prompts"); return { opened: true }; }],
    ["export", "导出当前对话（自动打码）", () => {
      openPanel("export");
      return { opened: true, tab: "export", sessionId: store.getActiveSessionId() };
    }],
  ];
  if (ctx.commands?.register) {
    for (const [name, title, run] of commands) {
      const id = `${PLUGIN_ID}.${name}`;
      try {
        await ctx.commands.register(id, { title, run });
        track(() => void ctx.commands.unregister?.(id)?.catch?.(() => {}));
      } catch {
        ctx.log?.("warn", `注册命令 ${id} 失败`);
      }
    }
  }
  return {
    dispose() {
      const pending = store.dispose();
      while (cleanups.length) {
        try { cleanups.pop()(); } catch {}
      }
      for (const style of stylesByDocument.values()) style.remove();
      stylesByDocument.clear();
      return pending;
    },
  };
}

export default { id: PLUGIN_ID, activate };

import { button, createIcon, el, setPressed } from "./dom.js";
import { mountExportView } from "./export-view.js";
import { mountLibrary } from "./list.js";
import { createOnboarding } from "./onboarding.js";

export function mountPanel(element, store) {
  const doc = element.ownerDocument || document;
  const { state } = store;
  const root = el(doc, "div", "ekdp-snip-root");
  const header = el(doc, "header", "ekdp-snip-header");
  const title = el(doc, "div", "ekdp-snip-title");
  title.append(createIcon(doc, "bookmark", 15), el(doc, "span", "", "提示词与收藏"));
  const tabs = el(doc, "nav", "ekdp-snip-tabs");
  tabs.setAttribute("role", "tablist");
  const tabDefs = [
    ["prompts", "提示词库", () => state.prompts.length, () => true],
    ["bookmarks", "消息书签", () => state.bookmarks.length, () => true],
    ["export", "脱敏导出", () => state.exportSource === "session" ? state.exportSelectedIds.size : state.bookmarks.length, () => state.exportSource !== "session"],
  ];
  const tabButtons = tabDefs.map(([id, label, count, needsStorage]) => {
    const node = button(doc, "", () => {
      if (unmounted || store.disposed) return;
      state.activeTab = id;
      if (id !== "prompts") void store.loadCurrentSession();
      store.notifyAll();
    }, "ekdp-snip-tab");
    node.setAttribute("role", "tab");
    const badge = el(doc, "span", "ekdp-snip-count");
    node.append(el(doc, "span", "", label), badge);
    tabs.appendChild(node);
    return { id, node, badge, count, needsStorage };
  });
  header.append(title, createOnboarding(doc), tabs);
  const notice = el(doc, "div", "ekdp-snip-notice");
  notice.setAttribute("role", "status");
  const content = el(doc, "main", "ekdp-snip-body");
  root.append(header, notice, content);
  element.replaceChildren(root);
  let unmounted = false;
  let view;
  let tab;
  let lastNotice;

  function update() {
    if (unmounted || store.disposed) return;
    root.dataset.ekdpScheme = root.dataset.colorScheme = state.scheme;
    const hasLoadedStorage = store.hasLoadedStorage ?? (store.storageReady && !store.storageLoadFailed);
    for (const entry of tabButtons) {
      setPressed(entry.node, state.activeTab === entry.id, "selected");
      const hideCount = entry.needsStorage() && !hasLoadedStorage;
      entry.badge.hidden = hideCount;
      entry.badge.textContent = hideCount ? "" : String(entry.count());
    }
    if (lastNotice !== state.notice) {
      lastNotice = state.notice;
      notice.hidden = !lastNotice;
      if (lastNotice) {
        notice.className = `ekdp-snip-notice is-${lastNotice.tone}`;
        const actions = el(doc, "div", "ekdp-snip-actions");
        if (lastNotice.action) {
          const runAction = lastNotice.action.run;
          actions.appendChild(button(doc, lastNotice.action.label, () => {
            if (unmounted || store.disposed) return;
            runAction();
          }));
        }
        const dismiss = button(doc, "", () => {
          if (unmounted || store.disposed) return;
          state.notice = null;
          store.notifyAll();
        }, "ekdp-snip-btn--ghost");
        dismiss.setAttribute("aria-label", "关闭提示");
        dismiss.appendChild(createIcon(doc, "close", 12));
        actions.appendChild(dismiss);
        notice.replaceChildren(el(doc, "span", "", lastNotice.text), actions);
      } else {
        notice.replaceChildren();
      }
    }
    if (tab !== state.activeTab) {
      tab = state.activeTab;
      content.replaceChildren();
      content.scrollTop = 0;
      view = tab === "export" ? mountExportView(doc, content, store) : mountLibrary(doc, content, store, tab, { hasNoticeBar: true });
    }
    view.update();
  }

  const onActive = () => { if (!unmounted && !store.disposed) void store.loadCurrentSession(); };
  const onSelection = () => { if (!unmounted && !store.disposed) store.rememberComposerSelection(doc); };
  const onPointerDown = () => { if (!unmounted && !store.disposed) store.rememberComposerSelection(doc); };
  doc.addEventListener("ekd:active-session", onActive);
  doc.addEventListener("selectionchange", onSelection);
  root.addEventListener("pointerdown", onPointerDown, true);
  const unsubscribe = store.subscribe(update);
  update();
  return () => {
    unmounted = true;
    unsubscribe();
    doc.removeEventListener("ekd:active-session", onActive);
    doc.removeEventListener("selectionchange", onSelection);
    root.removeEventListener("pointerdown", onPointerDown, true);
    root.remove();
  };
}

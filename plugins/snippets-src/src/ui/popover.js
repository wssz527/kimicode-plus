import { searchPrompts } from "../model/search.js";
import { extractTemplateVariables } from "../state/prompts.js";
import { button, createIcon, el } from "./dom.js";
import { bindSearch, createKeyedList } from "./list.js";

function applyTheme(element, store) {
  element.dataset.ekdpScheme = element.dataset.colorScheme = store.state.scheme;
}

export function mountToolbar(element, store, openPanel) {
  const doc = element.ownerDocument || document;
  const win = doc.defaultView || globalThis;
  const { state } = store;
  let closePopover;
  const anchor = button(doc, "", event => {
    if (closePopover) closePopover();
    else openPopover();
    event.preventDefault();
    event.stopPropagation();
  });
  anchor.className = "ekdp-snip-toolbar-pill";
  anchor.setAttribute("aria-haspopup", "dialog");
  anchor.setAttribute("aria-expanded", "false");
  anchor.title = "快捷插入常用提示词";
  anchor.append(createIcon(doc, "spark", 13), el(doc, "span", "", "提示词"));
  const remember = () => store.rememberComposerSelection(doc, anchor);
  anchor.addEventListener("pointerdown", remember);
  doc.addEventListener("selectionchange", remember);
  element.appendChild(anchor);

  function openPopover() {
    remember();
    const pop = el(doc, "div", "ekdp-snip-popover");
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", "快捷提示词库");
    anchor.setAttribute("aria-expanded", "true");
    const head = el(doc, "div", "ekdp-snip-pop-head");
    const search = el(doc, "input", "ekdp-snip-input");
    search.type = "search";
    search.placeholder = "搜索提示词或标签…";
    search.setAttribute("aria-label", search.placeholder);
    const close = button(doc, "", () => {
      closePopover();
      anchor.focus();
    }, "ekdp-snip-icon-btn ekdp-snip-btn--ghost");
    close.setAttribute("aria-label", "关闭提示词弹窗");
    close.appendChild(createIcon(doc, "close"));
    head.append(search, close);
    const list = el(doc, "div", "ekdp-snip-pop-list");
    const empty = el(doc, "div", "ekdp-snip-empty");
    const foot = el(doc, "div", "ekdp-snip-pop-foot");
    const count = el(doc, "span", "ekdp-snip-card-meta");
    foot.append(count, button(doc, "管理提示词与收藏", () => {
      closePopover();
      openPanel("prompts");
    }));
    pop.append(head, list, empty, foot);
    (doc.getElementById?.("ekdp-floating-layer") || doc.body).appendChild(pop);

    function position() {
      const rect = anchor.getBoundingClientRect();
      const width = pop.getBoundingClientRect().width || 312;
      pop.style.left = `${Math.max(12, Math.min(win.innerWidth - width - 12, Math.round(rect.left)))}px`;
      const above = rect.top - 12;
      const below = win.innerHeight - rect.bottom - 12;
      if (above >= 160 || above >= below) {
        pop.style.top = "";
        pop.style.bottom = `${Math.max(12, Math.round(win.innerHeight - rect.top + 8))}px`;
      } else {
        pop.style.bottom = "";
        pop.style.top = `${Math.max(12, Math.round(rect.bottom + 8))}px`;
      }
      pop.style.maxHeight = `${Math.max(160, Math.min(380, Math.floor(Math.max(above, below) - 8)))}px`;
    }
    const updateRows = createKeyedList(list, item => {
      const row = button(doc, "", () => {
        closePopover();
        const result = store.handleUsePrompt(doc, item, { anchorEl: anchor });
        if (result === null) openPanel("prompts");
        else void result.then(() => { if (state.notice?.tone !== "ok") openPanel("prompts"); });
      });
      row.className = "ekdp-snip-pop-item";
      const line = el(doc, "div", "ekdp-snip-card-head");
      line.append(el(doc, "span", "ekdp-snip-card-title", `${item.pinned ? "★ " : ""}${item.title}`));
      const vars = extractTemplateVariables(item.body);
      line.appendChild(el(doc, "span", "ekdp-snip-badge", vars.length > 0 ? `${vars.length} 个变量` : item.category));
      row.append(line, el(doc, "div", "ekdp-snip-card-meta", item.body.slice(0, 68) + (item.body.length > 68 ? "…" : "")));
      return row;
    });
    let query = "";
    function render() {
      applyTheme(pop, store);
      const filtered = searchPrompts(state.prompts, query, "全部", true).slice(0, 14);
      updateRows(filtered);
      empty.hidden = filtered.length > 0;
      empty.textContent = !store.storageReady ? "正在读取提示词…" : store.storageLoadFailed ? store.storageLoadNotice
        : state.prompts.length ? "没有匹配的提示词。" : "还没有提示词，可以打开管理面板试用示例。";
      count.textContent = `${state.prompts.length} 条提示词`;
      position();
    }
    bindSearch(search, value => { query = value; render(); });
    const outside = event => {
      if (!pop.contains(event.target) && !anchor.contains(event.target)) closePopover();
    };
    const keydown = event => {
      if (event.key === "Escape") {
        closePopover();
        anchor.focus();
      }
    };
    const unsubscribe = store.subscribe(render);
    doc.addEventListener("mousedown", outside, true);
    doc.addEventListener("keydown", keydown, true);
    win.addEventListener?.("resize", position);
    closePopover = () => {
      closePopover = null;
      unsubscribe();
      doc.removeEventListener("mousedown", outside, true);
      doc.removeEventListener("keydown", keydown, true);
      win.removeEventListener?.("resize", position);
      pop.remove();
      anchor.setAttribute("aria-expanded", "false");
    };
    render();
    search.focus();
  }

  applyTheme(anchor, store);
  const unsubscribe = store.subscribe(() => applyTheme(anchor, store));
  return () => {
    closePopover?.();
    unsubscribe();
    doc.removeEventListener("selectionchange", remember);
    anchor.remove();
  };
}

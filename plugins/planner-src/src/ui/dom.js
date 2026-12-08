/** Only a reader already at the bottom should be carried along by new output. */
function nearBottom(element) {
  if (!element) return true;
  return element.scrollHeight - element.scrollTop - element.clientHeight < 48;
}

function clockText(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
}

export { nearBottom, clockText };

export function createDom(getDocument) {
  function node(tag, className = "", text = "") {
    const element = getDocument().createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }
  
  function icon(name) {
    const paths = {
      back: "M10 5l-5 5 5 5M5 10h9",
      reload: "M4 8a6 6 0 1 1 2 4.4M4 4v4h4",
      more: "M4 4h8M4 8h8M4 12h8",
      extract: "M7 3h4l3 3v7a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1M8 3v3h3",
      close: "M4 4l8 8M12 4l-8 8",
      send: "M3 8h9M8 4l4 4-4 4",
      stop: "M5 5h6v6H5z",
      check: "M3 8l3 3 5-6",
      plus: "M8 4v8M4 8h8",
      copy: "M5 5h6v7H5zM3 3h6v2",
    };
    const svg = getDocument().createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    const path = getDocument().createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", paths[name] || paths.more);
    svg.append(path);
    return svg;
  }
  
  function button(label, className = "", title = "") {
    const element = node("button", className);
    element.type = "button";
    element.textContent = label;
    if (title) element.title = title;
    return element;
  }
  
  function iconButton(name, label) {
    const element = button("", "ekd-icon");
    element.setAttribute("aria-label", label);
    element.title = label;
    element.append(icon(name));
    return element;
  }
  
  function field(label, control) {
    const wrapper = node("label", "ekd-field");
    wrapper.append(node("span", "", label), control);
    return wrapper;
  }
  

  function appendPlanInline(element, text) {
    const inline = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/g;
    let index = 0;
    for (const match of text.matchAll(inline)) {
      element.append(getDocument().createTextNode(text.slice(index, match.index)));
      const code = match[0][0] === "`";
      element.append(node(code ? "code" : "strong", "", match[0].slice(code ? 1 : 2, code ? -1 : -2)));
      index = match.index + match[0].length;
    }
    element.append(getDocument().createTextNode(text.slice(index)));
  }
  
  function planBlockView(block, onCode) {
    if (block.type === "code") {
      const pre = node("pre", "ekd-code");
      pre.append(node("code", "", block.code));
      const send = button("交接此段");
      send.addEventListener("click", () => onCode(block.code));
      pre.append(send);
      return pre;
    }
    if (block.type === "table") {
      const frame = node("div", "ekd-plan-table");
      frame.tabIndex = 0;
      frame.setAttribute("aria-label", "规划表格");
      const table = node("table");
      const header = node("thead");
      const body = node("tbody");
      const appendRow = (parent, tag, cells) => {
        const row = node("tr");
        for (const text of cells) {
          const cell = node(tag);
          if (tag === "th") cell.scope = "col";
          appendPlanInline(cell, text);
          row.append(cell);
        }
        parent.append(row);
      };
      appendRow(header, "th", block.header);
      for (const row of block.rows) appendRow(body, "td", row);
      table.append(header, body);
      frame.append(table);
      return frame;
    }
    if (block.type === "list") {
      const lists = node("div", "ekd-plan-lists");
      const stack = [];
      for (const item of block.items) {
        while (stack.length && stack.at(-1).indent > item.indent) stack.pop();
        let level = stack.at(-1);
        if (level?.indent === item.indent && level.ordered !== Boolean(item.order)) {
          stack.pop();
          level = stack.at(-1);
        }
        if (!level || level.indent < item.indent) {
          const list = node(item.order ? "ol" : "ul");
          if (item.order) list.start = item.order;
          (level?.last || lists).append(list);
          level = { indent: item.indent, ordered: Boolean(item.order), list, last: null };
          stack.push(level);
        }
        const entry = node("li");
        if (item.order) entry.value = item.order;
        appendPlanInline(entry, item.text);
        level.list.append(entry);
        level.last = entry;
      }
      return lists;
    }
    const element = node(block.type === "heading" ? "h" + Math.min(6, block.level + 1) : "p");
    appendPlanInline(element, block.text);
    return element;
  }

  return { node, button, iconButton, field, planBlockView };
}

/**
 * Decides whether a captured host interaction should close the "更多" menu so
 * the underlying WebContentsView is not kept hidden behind an abandoned menu.
 */
export function shouldCloseMenuOnInteraction(event, menu, moreBtn) {
  if (!menu || menu.hidden) return false;
  if (event?.type === "keydown") return event.key === "Escape";
  if (event?.type !== "pointerdown" && event?.type !== "focusin") return false;
  const path = typeof event.composedPath === "function" ? event.composedPath() : [];
  if (path.length) return !path.includes(menu) && !(moreBtn && path.includes(moreBtn));
  const target = event.target;
  if (!target) return false;
  if (typeof menu.contains === "function" && menu.contains(target)) return false;
  if (moreBtn && typeof moreBtn.contains === "function" && moreBtn.contains(target)) return false;
  return true;
}

import SHARED_CSS from '../styles/scheduler.css';

const FOLDER_ICON = "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z";
const REFRESH_ICON = "M4 4v5h5M20 20v-5h-5M4 9a9 9 0 0 1 14.85-3.36L20 7M20 15a9 9 0 0 1-14.85 3.36L4 17";
const BACK_ICON = "M19 12H5m6-6-6 6 6 6";


function formatDateTime(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

function el(doc, tag, props, children) {
  const node = doc.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || (tag === "select" && key === "value")) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = String(value);
    else if (key === "value") node.value = String(value);
    else if (key === "checked") node.checked = Boolean(value);
    else if (key === "disabled") node.disabled = Boolean(value);
    else if (key === "hidden") node.hidden = Boolean(value);
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
    else node.setAttribute(key, String(value));
  }
  for (const child of children || []) {
    if (child === null || child === undefined || child === false) continue;
    node.append(typeof child === "string" ? doc.createTextNode(child) : child);
  }
  if (tag === "select" && props?.value != null) node.value = String(props.value);
  return node;
}

function makeSvg(doc, pathD, size = 14) {
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.7");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const path = doc.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", pathD);
  svg.append(path);
  return svg;
}


function bindTheme(ctx, root) {
  const applyTheme = (theme) => {
    const scheme = theme?.scheme === "dark" ? "dark" : "light";
    root.dataset.ekdpScheme = scheme;
    root.dataset.colorScheme = scheme;
  };
  applyTheme(ctx.ui?.theme?.());
  const themeSub = ctx.ui?.onThemeChange?.(applyTheme);
  return () => themeSub?.dispose?.();
}

function mountShell(ctx, element, compact = false) {
  const doc = element.ownerDocument;
  const host = doc.createElement("div");
  const shadow = host.attachShadow({ mode: "open" });
  const style = doc.createElement("style");
  style.textContent = SHARED_CSS;
  const shell = doc.createElement("div");
  shell.className = compact ? "sched-shell compact" : "sched-shell";
  const stopTheme = bindTheme(ctx, host);
  shadow.append(style, shell);
  element.append(host);
  return { shell, dispose() { stopTheme(); host.remove(); } };
}

export { FOLDER_ICON, REFRESH_ICON, BACK_ICON, formatDateTime, el, makeSvg, bindTheme, mountShell };

export function syncChildren(parent, nodes) {
  const existing = Array.from(parent.childNodes || parent.children);
  if (existing.length === nodes.length && existing.every((node, index) => node === nodes[index])) return;
  if (typeof parent.insertBefore !== "function") {
    parent.replaceChildren(...nodes);
    return;
  }
  const wanted = new Set(nodes);
  for (const node of existing) if (!wanted.has(node)) node.remove();
  let cursor = parent.firstChild || parent.children[0] || null;
  for (const node of nodes) {
    if (node === cursor) cursor = cursor.nextSibling || cursor.nextElementSibling || null;
    else parent.insertBefore(node, cursor);
  }
}

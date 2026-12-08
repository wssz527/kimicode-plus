export const SLIDERS_ICON_PATHS = [
  "M3.7 5.1h6.4a1 1 0 0 1 0 2H3.7a1 1 0 0 1 0-2Z",
  "M15.5 4.2a3.7 3.7 0 1 0 0 7.4 3.7 3.7 0 0 0 0-7.4Zm0 2a1.7 1.7 0 1 1 0 3.4 1.7 1.7 0 0 1 0-3.4Z",
  "M13.9 15.1h6.4a1 1 0 0 1 0 2h-6.4a1 1 0 0 1 0-2Z",
  "M8.5 12.4a3.7 3.7 0 1 0 0 7.4 3.7 3.7 0 0 0 0-7.4Zm0 2a1.7 1.7 0 1 1 0 3.4 1.7 1.7 0 0 1 0-3.4Z",
];
export const CHEVRON_DOWN_PATHS = ["M6.7 9.3a1 1 0 0 1 1.4 0L12 13.2l3.9-3.9a1 1 0 1 1 1.4 1.4l-4.6 4.6a1 1 0 0 1-1.4 0l-4.6-4.6a1 1 0 0 1 0-1.4Z"];

export function createNode(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function createSvgIcon(doc, paths, size = 12) {
  if (typeof doc.createElementNS !== "function") {
    const fallback = doc.createElement("span");
    fallback.setAttribute("aria-hidden", "true");
    return fallback;
  }
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "currentColor");
  svg.setAttribute("aria-hidden", "true");
  for (const d of paths) {
    const path = doc.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

export function insertBeforeNode(ref, node) {
  if (!ref) return;
  if (typeof ref.before === "function") ref.before(node);
  else ref.parentElement?.insertBefore?.(node, ref);
}

export function insertAfterNode(ref, node) {
  if (!ref) return;
  if (typeof ref.after === "function") ref.after(node);
  else if (ref.parentElement) {
    if (ref.nextElementSibling && typeof ref.parentElement.insertBefore === "function") {
      ref.parentElement.insertBefore(node, ref.nextElementSibling);
    } else {
      ref.parentElement.append(node);
    }
  }
}

export function prependChild(parent, child) {
  const first = parent.children?.[0];
  if (first) insertBeforeNode(first, child);
  else parent.append(child);
}

export function setTextIfChanged(node, text) {
  if (node && node.textContent !== text) node.textContent = text;
}

export function setHiddenFlag(node, hidden) {
  const next = Boolean(hidden);
  if (node && node.hidden !== next) node.hidden = next;
}

export function errorMessage(err, fallback = "操作失败，请重试。") {
  if (!err) return fallback;
  if (typeof err === "string" && err.trim()) return err.trim();
  if (typeof err.message === "string" && err.message.trim()) return err.message.trim();
  return fallback;
}

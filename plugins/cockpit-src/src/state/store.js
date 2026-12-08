const handlers = new WeakMap();

export function bindViewEvent(node, type, listener) {
  let byType = handlers.get(node);
  if (!byType) handlers.set(node, byType = new Map());
  if (!byType.has(type)) node.addEventListener(type, event => byType.get(type)?.(event));
  byType.set(type, listener);
}

function attributeNames(node) {
  return node.getAttributeNames?.() ?? [...(node.attributes?.keys?.() || [])];
}

function key(node) {
  if (!node?.getAttribute) return "";
  for (const name of ["data-view-key", "data-ekdp-hud-action", "data-ekdp-hud-filter", "data-ekdp-approval-id", "data-ekdp-session-id", "aria-label"]) {
    const value = node.getAttribute(name);
    if (value) return `${name}:${value}`;
  }
  return "";
}

function compatible(current, next) {
  return current && current.nodeType === next.nodeType && current.nodeName === next.nodeName
    && current.tagName === next.tagName && key(current) === key(next);
}

function patchNode(current, next) {
  if (current === next) return;
  if (current.nodeType === 3) {
    if (current.nodeValue !== next.nodeValue) current.nodeValue = next.nodeValue;
    return;
  }
  if (current.className !== next.className && typeof next.className === "string") current.className = next.className;
  const names = new Set(attributeNames(next));
  for (const name of attributeNames(current)) if (!names.has(name)) current.removeAttribute(name);
  for (const name of names) {
    const value = next.getAttribute(name);
    if (current.getAttribute(name) !== value) current.setAttribute(name, value);
  }
  if (next.style?.cssText !== undefined && current.style.cssText !== next.style.cssText) current.style.cssText = next.style.cssText;
  for (const property of ["disabled", "checked", "hidden"]) {
    if (property in current && current[property] !== Boolean(next[property])) current[property] = Boolean(next[property]);
  }
  for (const [type, listener] of handlers.get(next) || []) bindViewEvent(current, type, listener);
  const oldHandlers = handlers.get(current);
  const newHandlers = handlers.get(next);
  for (const type of oldHandlers?.keys() || []) {
    if (!newHandlers?.has(type)) oldHandlers.set(type, null);
  }
  if (next.childNodes.length === 0 && current.childNodes.length === 0) {
    if (current.textContent !== next.textContent) current.textContent = next.textContent;
  } else {
    if (!current.childNodes.length && current.textContent && !next.textContent) current.textContent = "";
    const children = [...next.childNodes];
    reconcileViewChildren(current, children);
    if (!children.length && current.textContent !== next.textContent) current.textContent = next.textContent;
  }
}

export function reconcileViewChildren(parent, nextNodes) {
  const currentNodes = [...parent.childNodes];
  const document = parent.ownerDocument;
  const focus = document?.activeElement;
  const selection = document?.getSelection?.();
  const anchorNode = selection?.anchorNode;
  const focusNode = selection?.focusNode;
  const anchorOffset = selection?.anchorOffset;
  const focusOffset = selection?.focusOffset;
  const keyed = new Map(currentNodes.flatMap(node => key(node) ? [[key(node), node]] : []));
  const kept = new Set();
  const desired = nextNodes.map((next, index) => {
    const identity = key(next);
    const candidate = identity ? keyed.get(identity) : currentNodes[index];
    if (kept.has(candidate) || !compatible(candidate, next)) return next;
    kept.add(candidate);
    patchNode(candidate, next);
    return candidate;
  });
  for (const node of currentNodes) if (!kept.has(node)) node.remove();
  for (const [index, node] of desired.entries()) {
    const anchor = parent.childNodes[index];
    if (anchor === node) continue;
    const wasFocused = focus && node.contains?.(focus);
    const hadSelection = anchorNode && focusNode && (node.contains?.(anchorNode) || node.contains?.(focusNode));
    if (node.parentNode === parent && typeof parent.moveBefore === "function") parent.moveBefore(node, anchor || null);
    else if (anchor) parent.insertBefore(node, anchor);
    else parent.append(node);
    if (wasFocused && document.activeElement !== focus) focus.focus?.({ preventScroll: true });
    if (hadSelection && anchorNode.isConnected && focusNode.isConnected
      && (selection.anchorNode !== anchorNode || selection.focusNode !== focusNode)) {
      selection.setBaseAndExtent?.(anchorNode, Math.min(anchorOffset, selectionLimit(anchorNode)), focusNode, Math.min(focusOffset, selectionLimit(focusNode)));
    }
  }
}

function selectionLimit(node) {
  return node.nodeType === 3 ? node.length : node.childNodes.length;
}

export function createSurfaceRegistry() {
  const disposers = new Set();
  return {
    track(dispose) {
      const cleanup = () => { if (disposers.delete(cleanup)) dispose(); };
      disposers.add(cleanup);
      return cleanup;
    },
    dispose() {
      for (const cleanup of disposers) cleanup();
    },
  };
}

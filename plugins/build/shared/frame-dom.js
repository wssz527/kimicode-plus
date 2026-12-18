export function createFrameDom(surfaceClasses) {
  const propsByNode = new WeakMap();
  const listenersByNode = new WeakMap();
  const iconKeys = new WeakMap();
  const properties = new Set(["disabled", "value", "readOnly", "checked", "selected"]);

  function applyProps(node, props, previous = {}) {
    for (const key of new Set([...Object.keys(previous), ...Object.keys(props)])) {
      const value = props[key];
      if (key.startsWith("on")) {
        let listeners = listenersByNode.get(node);
        if (!listeners) listenersByNode.set(node, listeners = new Map());
        const existing = listeners.get(key);
        if (existing) existing.handler = value;
        else if (typeof value === "function") {
          const listener = { handler: value };
          listeners.set(key, listener);
          node.addEventListener(key.slice(2).toLowerCase(), event => listener.handler?.(event));
        }
        continue;
      }
      if (key === "text") continue;
      if (key === "className") {
        if (value !== previous[key]) node.className = surfaceClasses(value || "");
      } else if (properties.has(key)) {
        const next = key === "value" ? String(value ?? "") : Boolean(value);
        if (node[key] !== next || (key === "value" && String(node.tagName || "").toUpperCase() === "SELECT")) node[key] = next;
      } else if (value !== previous[key]) {
        if (value == null || value === false) node.removeAttribute(key);
        else node.setAttribute(key, value === true ? "" : String(value));
      }
    }
    propsByNode.set(node, props);
  }

  function el(doc, tag, props = {}, children = []) {
    const node = doc.createElement(tag);
    for (const child of Array.isArray(children) ? children : [children]) {
      if (child == null || child === false) continue;
      if (typeof child === "string" || typeof child === "number") {
        const text = String(child);
        node.append(typeof doc.createTextNode === "function" ? doc.createTextNode(text) : el(doc, "span", { text }));
      } else {
        node.append(child);
      }
    }
    applyProps(node, props ?? {});
    if (props?.text != null) node.textContent = String(props.text);
    return node;
  }

  function nodeKey(node) {
    return node?.getAttribute?.("data-render-key");
  }

  function sameKind(current, next) {
    if (current?.nodeType !== next.nodeType || current?.tagName !== next.tagName) return false;
    const icon = iconKeys.get(next);
    if (icon) return icon === iconKeys.get(current);
    const key = nodeKey(next);
    if (key != null || nodeKey(current) != null) return key === nodeKey(current);
    const firstClass = node => propsByNode.get(node)?.className?.split(" ", 1)[0];
    return firstClass(current) === firstClass(next);
  }

  function patchNode(current, next) {
    if (current === next) return;
    if (current.nodeType === 3) {
      if (current.nodeValue !== next.nodeValue) current.nodeValue = next.nodeValue;
      return;
    }
    const props = propsByNode.get(next);
    if (!props) return;
    const previous = propsByNode.get(current);
    if (props.text != null) {
      if (String(props.text) !== current.textContent) current.textContent = String(props.text);
    } else {
      if (previous?.text != null) current.textContent = "";
      patchChildren(current, Array.from(next.childNodes));
    }
    applyProps(current, props, previous);
  }

  function patchChildren(host, desired) {
    const current = Array.from(host.childNodes);
    const keyed = new Map(current.filter(node => nodeKey(node) != null).map(node => [nodeKey(node), node]));
    const retained = new Set();
    const nodes = [];
    for (const next of desired) {
      if (!next) continue;
      const key = nodeKey(next);
      const match = key != null ? keyed.get(key) : current.find(node => !retained.has(node) && sameKind(node, next));
      if (match && sameKind(match, next)) {
        retained.add(match);
        patchNode(match, next);
        nodes.push(match);
      } else {
        nodes.push(next);
      }
    }
    for (const old of current) if (!retained.has(old)) old.remove();
    for (const [index, node] of nodes.entries()) {
      const reference = host.childNodes[index];
      if (node === reference) continue;
      if (reference) host.insertBefore(node, reference);
      else host.append(node);
    }
  }

  return { el, patchNode, patchChildren, iconKeys };
}

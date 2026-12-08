import STYLES from "../styles/cache-guard.css";

const PLUGIN_ID = "kimicode-plus.cache-guard";
const STYLE_ATTR = "data-ekdp-cg-style";
const STYLE_VALUE = "renderer";

export function createNode(doc, tag, className, text) {
  const node = doc.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function bindTheme(ctx, root) {
  const applyTheme = (theme) => {
    const scheme = theme?.scheme === "dark" ? "dark" : "light";
    root.dataset.ekdpScheme = scheme;
    root.dataset.colorScheme = scheme;
  };
  applyTheme(ctx.ui?.theme?.());
  const themeSub = ctx.ui?.onThemeChange?.(applyTheme);
  return () => themeSub?.dispose?.();
}

const styleRefs = globalThis[Symbol.for(`${PLUGIN_ID}.styles`)] ??= new WeakMap();

export function acquireStyles(target) {
  const doc = target.ownerDocument || document;
  const rootNode = target.getRootNode();
  const ShadowRootType = doc.defaultView?.ShadowRoot ?? globalThis.ShadowRoot;
  const root = ShadowRootType && rootNode instanceof ShadowRootType ? rootNode : doc.head;
  if (!root) return () => {};
  let entry = styleRefs.get(root);
  if (!entry) {
    const style = doc.createElement("style");
    style.setAttribute(STYLE_ATTR, STYLE_VALUE);
    style.textContent = STYLES;
    root.append(style);
    entry = { style, refs: 0 };
    styleRefs.set(root, entry);
  }
  entry.refs += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--entry.refs === 0) {
      entry.style.remove();
      styleRefs.delete(root);
    }
  };
}

export function disposeKitList(list) {
  for (const item of list.splice(0, list.length)) {
    try {
      if (typeof item === "function") item();
      else item?.dispose?.();
    } catch {
      // ignore cleanup failures
    }
  }
}

export function createCleanup() {
  const items = new Set();
  let closed = false;
  return {
    get closed() { return closed; },
    add(item) {
      if (!item) return;
      if (closed) {
        disposeKitList([item]);
        return;
      }
      items.add(item);
      return () => {
        if (items.delete(item)) disposeKitList([item]);
      };
    },
    dispose() {
      if (closed) return;
      closed = true;
      const pending = [...items];
      items.clear();
      disposeKitList(pending);
    },
  };
}

export function listen(target, type, listener, options) {
  target?.addEventListener?.(type, listener, options);
  return () => target?.removeEventListener?.(type, listener, options);
}

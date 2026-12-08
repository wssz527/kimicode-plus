import styles from "./models.css";

const STYLE_ATTR = "data-ekdp-mc-styles";
const stylesByContainer = new WeakMap();
const [PANEL_STYLES, TABLE_STYLES] = styles.split("/* Provider table and shared editor */");

function resolveStyleContainer(targetEl) {
  const isDoc = targetEl && targetEl.nodeType === 9;
  const doc = isDoc ? targetEl : (targetEl?.ownerDocument || (typeof document !== "undefined" ? document : null));
  if (!doc) return null;
  const rootNode = !isDoc && typeof targetEl?.getRootNode === "function" ? targetEl.getRootNode() : doc;
  const isShadow = Boolean(
    rootNode
    && rootNode !== doc
    && ((typeof ShadowRoot !== "undefined" && rootNode instanceof ShadowRoot)
      || (rootNode.nodeType === 11 && "host" in rootNode)),
  );
  if (isShadow) {
    return { doc, container: rootNode };
  }
  const container = doc.head || doc.documentElement || doc.body;
  return container ? { doc, container } : null;
}

export function acquireStyles(targetEl, scope = "panel") {
  const resolved = resolveStyleContainer(targetEl);
  if (!resolved) return () => {};
  const { doc, container } = resolved;
  let scopedMap = stylesByContainer.get(container);
  if (!scopedMap) {
    scopedMap = new Map();
    stylesByContainer.set(container, scopedMap);
  }
  let entry = scopedMap.get(scope);
  if (!entry || entry.style.isConnected === false) {
    const style = doc.createElement("style");
    style.setAttribute(STYLE_ATTR, scope);
    style.textContent = scope === "table" ? TABLE_STYLES : PANEL_STYLES + TABLE_STYLES.slice(TABLE_STYLES.indexOf("[data-ekdp-mc-mount][hidden]"));
    container.append(style);
    entry = { style, refs: 0 };
    scopedMap.set(scope, entry);
  }
  entry.refs += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    entry.refs -= 1;
    if (entry.refs <= 0) {
      entry.style.remove?.();
      scopedMap.delete(scope);
      if (scopedMap.size === 0) stylesByContainer.delete(container);
    }
  };
}

export function observeTheme(ctx, root) {
  const applyTheme = (theme) => {
    const scheme = theme?.scheme === "dark" ? "dark" : "light";
    root.dataset.ekdpScheme = scheme;
    root.dataset.colorScheme = scheme;
  };
  applyTheme(ctx.ui?.theme?.());
  const themeSub = ctx.ui?.onThemeChange?.(applyTheme);
  return () => themeSub?.dispose?.();
}

export function createNode(doc, tag, className, text) {
  const node = doc.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function observeTheme(ctx, root, applyScheme = () => {}) {
  const applyTheme = theme => {
    const scheme = theme?.scheme === "dark" ? "dark" : "light";
    root.dataset.ekdpScheme = scheme;
    root.dataset.colorScheme = scheme;
    applyScheme(scheme);
  };
  applyTheme(ctx.ui?.theme?.());
  const themeSub = ctx.ui?.onThemeChange?.(applyTheme);
  return () => themeSub?.dispose?.();
}

export function surfaceClasses(mapping, value) {
  const classes = String(value);
  const names = classes.split(/\s+/);
  const shared = names.map(name => Object.hasOwn(mapping, name) ? mapping[name] : "").filter(Boolean);
  if (shared.some(name => name.startsWith("ekdp-p-btn "))) {
    if (names.some(name => /(?:^|--|is-)primary$/.test(name))) shared.push("ekdp-p-btn-primary");
    else if (names.some(name => /(?:^|--|is-)danger$/.test(name))) shared.push("ekdp-p-btn-danger");
    else if (names.some(name => /(?:^|--|is-)(?:ghost|quiet)$/.test(name))) shared.push("ekdp-p-btn-ghost");
  }
  return shared.length ? classes + " " + shared.join(" ") : classes;
}

export function drawIcon(doc, paths, size, stroke = "1.9") {
  const create = tag => typeof doc.createElementNS === "function"
    ? doc.createElementNS("http://www.w3.org/2000/svg", tag)
    : doc.createElement(tag);
  const svg = create("svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", stroke);
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  for (const d of paths) {
    const path = create("path");
    path.setAttribute("d", d);
    if (typeof svg.append === "function") svg.append(path);
    else svg.appendChild(path);
  }
  return svg;
}

export function styleRegistry(attribute, value, css) {
  const entries = new Map();
  return {
    acquire(doc, targetEl = null) {
      const targetDoc = doc || targetEl?.ownerDocument || (typeof document !== "undefined" ? document : null);
      const rootNode = typeof targetEl?.getRootNode === "function" ? targetEl.getRootNode() : null;
      const isShadow = typeof ShadowRoot !== "undefined" && rootNode instanceof ShadowRoot;
      const container = isShadow ? rootNode : targetDoc?.head;
      if (!targetDoc || !container) return () => {};
      let entry = entries.get(container);
      if (!entry || !entry.style.isConnected) {
        const existing = container.querySelector?.(`style[${attribute}="${value}"]`);
        if (existing) existing.remove();
        const style = targetDoc.createElement("style");
        style.setAttribute(attribute, value);
        style.textContent = css;
        container.append(style);
        entry = { style, refs: 0 };
        entries.set(container, entry);
      }
      entry.refs += 1;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        const cur = entries.get(container);
        if (!cur || cur !== entry) return;
        cur.refs = Math.max(0, cur.refs - 1);
        if (cur.refs === 0) {
          cur.style.remove();
          entries.delete(container);
        }
      };
    },
    disposeAll() {
      for (const entry of entries.values()) {
        try {
          entry.style.remove();
        } catch {
          // ignore
        }
      }
      entries.clear();
    },
  };
}

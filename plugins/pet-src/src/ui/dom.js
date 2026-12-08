const SHARED_CLASSES = {
  "pet-title": "ekdp-p-title",
  "pet-card": "ekdp-p-card",
  "pet-badge": "ekdp-kit-badge",
  "pet-btn": "ekdp-p-btn ekdp-p-btn-sm",
  "pet-input": "ekdp-p-input",
  "pet-select": "ekdp-p-select",
};

export function surfaceClasses(value) {
  const classes = String(value);
  const names = classes.split(/\s+/);
  const shared = names.map(name => (Object.hasOwn(SHARED_CLASSES, name) ? SHARED_CLASSES[name] : "")).filter(Boolean);
  if (shared.some(name => name.startsWith("ekdp-p-btn "))) {
    if (names.some(name => /(?:^|--|is-)primary$/.test(name))) shared.push("ekdp-p-btn-primary");
    else if (names.some(name => /(?:^|--|is-)danger$/.test(name))) shared.push("ekdp-p-btn-danger");
    else if (names.some(name => /(?:^|--|is-)(?:ghost|quiet)$/.test(name))) shared.push("ekdp-p-btn-ghost");
  }
  return shared.length ? `${classes} ${shared.join(" ")}` : classes;
}

export function el(doc, tag, attrs = {}, children = []) {
  const node = doc.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "text") {
      node.textContent = String(value);
    } else if (key === "class") {
      node.className = surfaceClasses(value);
    } else if (key === "style" && typeof value === "string") {
      node.setAttribute("style", value);
    } else if (key === "checked" || key === "disabled" || key === "selected" || key === "open" || key === "multiple") {
      node[key] = Boolean(value);
    } else if (key === "value") {
      node.value = String(value);
    } else if (key.startsWith("on") && typeof value === "function") {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else {
      node.setAttribute(key, String(value));
    }
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === undefined || child === null || child === false) continue;
    if (typeof child === "string" || typeof child === "number") {
      node.append(doc.createTextNode(String(child)));
    } else {
      node.append(child);
    }
  }
  return node;
}

export function svgIcon(doc, pathD, size = 15) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = doc.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.9");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const path = doc.createElementNS(ns, "path");
  path.setAttribute("d", pathD);
  svg.append(path);
  return svg;
}

export function observeHostTheme(ctx, root, applyScheme = () => {}) {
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

export function splitPetStyles(cssText) {
  const marker = "/* === PET_PANEL_CSS === */";
  const idx = String(cssText || "").indexOf(marker);
  if (idx < 0) return { floatingCss: String(cssText || ""), panelCss: String(cssText || "") };
  return {
    floatingCss: cssText.slice(0, idx).trim(),
    panelCss: cssText.slice(idx + marker.length).trim(),
  };
}

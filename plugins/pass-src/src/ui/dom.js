import STYLES from '../styles/pass.css';
const STYLE_ATTR = "data-ekdp-pass-style";
const STYLE_VALUE = "renderer";

const SHARED_CLASSES = {
  "ekdp-ps-btn": "ekdp-p-btn ekdp-p-btn-sm",
  "ekdp-ps-icon-btn": "ekdp-kit-icon-btn",
  "ekdp-ps-textarea": "ekdp-p-textarea",
  "ekdp-ps-title": "ekdp-p-title",
  "ekdp-ps-card": "ekdp-p-card",
  "ekdp-ps-empty": "ekdp-p-empty",
};

function surfaceClasses(value) {
  const classes = String(value);
  const names = classes.split(/\s+/);
  const shared = names.map(name => Object.hasOwn(SHARED_CLASSES, name) ? SHARED_CLASSES[name] : "").filter(Boolean);
  if (shared.some(name => name.startsWith("ekdp-p-btn "))) {
    if (names.some(name => /(?:^|--|is-)primary$/.test(name))) shared.push("ekdp-p-btn-primary");
    else if (names.some(name => /(?:^|--|is-)danger$/.test(name))) shared.push("ekdp-p-btn-danger");
    else if (names.some(name => /(?:^|--|is-)(?:ghost|quiet)$/.test(name))) shared.push("ekdp-p-btn-ghost");
  }
  return shared.length ? classes + " " + shared.join(" ") : classes;
}

function el(doc, tag, attrs, children) {
  const node = doc.createElement(tag);
  if (attrs && typeof attrs === "object") {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === "text") {
        node.textContent = String(value);
      } else if (key === "class") {
        node.className = surfaceClasses(value);
      } else if (key === "style" && typeof value === "string") {
        node.style.cssText = value;
      } else if (key === "disabled") {
        node.disabled = Boolean(value);
      } else if (key === "checked") {
        node.checked = Boolean(value);
      } else if (key === "value") {
        node.value = String(value);
      } else if (key.startsWith("on") && typeof value === "function") {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else {
        node.setAttribute(key, String(value));
      }
    }
  }
  if (Array.isArray(children)) {
    for (const child of children) {
      if (child === null || child === undefined || child === false) continue;
      if (typeof child === "string" || typeof child === "number") {
        node.append(doc.createTextNode(String(child)));
      } else {
        node.append(child);
      }
    }
  } else if (typeof children === "string" || typeof children === "number") {
    node.textContent = String(children);
  } else if (children) {
    node.append(children);
  }
  return node;
}

function svgIcon(doc, pathD, size = 14) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = doc.createElementNS(ns, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const path = doc.createElementNS(ns, "path");
  path.setAttribute("d", pathD);
  svg.append(path);
  return svg;
}

function applyThemeToElement(element, theme) {
  const scheme = theme?.scheme === "dark" ? "dark" : "light";
  element.dataset.ekdpScheme = scheme;
  element.dataset.colorScheme = scheme;
}

function createStyleRegistry() {
  const entries = new Map();
  return {
    acquire(doc) {
      const targetDoc = doc || (typeof document !== "undefined" ? document : null);
      if (!targetDoc || !targetDoc.head) return () => {};
      let entry = entries.get(targetDoc);
      if (!entry || !entry.style.isConnected) {
        const existing = targetDoc.head.querySelector(`style[${STYLE_ATTR}="${STYLE_VALUE}"]`);
        if (existing) existing.remove();
        const style = targetDoc.createElement("style");
        style.setAttribute(STYLE_ATTR, STYLE_VALUE);
        style.textContent = STYLES;
        targetDoc.head.append(style);
        entry = { style, refs: 0 };
        entries.set(targetDoc, entry);
      }
      entry.refs += 1;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        const cur = entries.get(targetDoc);
        if (!cur || cur !== entry) return;
        cur.refs = Math.max(0, cur.refs - 1);
        if (cur.refs === 0) {
          cur.style.remove();
          entries.delete(targetDoc);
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

export { STYLE_ATTR, STYLE_VALUE, el, svgIcon, applyThemeToElement, createStyleRegistry };

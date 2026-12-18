import { surfaceClasses as mapClasses, styleRegistry, drawIcon } from "../../../build/shared/dom.js";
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

const surfaceClasses = value => mapClasses(SHARED_CLASSES, value);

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
  return drawIcon(doc, [pathD], size, "1.8");
}

function applyThemeToElement(element, theme) {
  const scheme = theme?.scheme === "dark" ? "dark" : "light";
  element.dataset.ekdpScheme = scheme;
  element.dataset.colorScheme = scheme;
}

function createStyleRegistry() {
  return styleRegistry(STYLE_ATTR, STYLE_VALUE, STYLES);
}

export { STYLE_ATTR, STYLE_VALUE, el, svgIcon, applyThemeToElement, createStyleRegistry };

export function safeQuery(root, selector) {
  if (!root || typeof root.querySelector !== "function") return null;
  try {
    return root.querySelector(selector);
  } catch {
    return null;
  }
}

export function safeQueryAll(root, selector) {
  if (!root || typeof root.querySelectorAll !== "function") return [];
  try {
    return [...root.querySelectorAll(selector)];
  } catch {
    return [];
  }
}

export function safeQueryFirst(root, selectors) {
  for (const selector of selectors) {
    const found = safeQuery(root, selector);
    if (found) return { selector, element: found };
  }
  return null;
}

export function setCssVar(node, name, value) {
  if (!node?.style) return;
  if (typeof node.style.setProperty === "function") {
    node.style.setProperty(name, value);
  } else {
    node.style[name] = value;
  }
}

export function removeCssVar(node, name) {
  if (!node?.style) return;
  if (typeof node.style.removeProperty === "function") {
    node.style.removeProperty(name);
  } else {
    delete node.style[name];
  }
}

export function el(doc, tag, props = null, ...children) {
  const node = doc.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === "class" || k === "className") {
        node.className = String(v);
      } else if (k === "text") {
        node.textContent = String(v);
      } else if (k === "style" && typeof v === "object") {
        Object.assign(node.style, v);
      } else if (k === "attrs" && typeof v === "object") {
        for (const [ak, av] of Object.entries(v)) {
          if (av !== undefined && av !== null) node.setAttribute(ak, String(av));
        }
      } else if (k.startsWith("on") && typeof v === "function") {
        node.addEventListener(k.slice(2).toLowerCase(), v);
      } else if (k === "hidden" || k === "disabled" || k === "checked" || k === "open") {
        node[k] = Boolean(v);
        if (k === "open" && v) node.setAttribute("open", "");
      } else if (k === "value" || k === "type" || k === "placeholder" || k === "title" || k === "accept" || k === "min" || k === "max" || k === "step" || k === "rows" || k === "alt" || k === "src") {
        node[k] = v;
        if (k !== "value") node.setAttribute(k, String(v));
      } else {
        node.setAttribute(k, String(v));
      }
    }
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === "string" || typeof child === "number") {
      if (typeof doc.createTextNode === "function") {
        node.append(doc.createTextNode(String(child)));
      } else {
        node.textContent = (node.textContent || "") + String(child);
      }
    } else {
      node.append(child);
    }
  }
  return node;
}

export function prefersReducedMotion() {
  try {
    if (globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return true;
    return Boolean(globalThis.navigator?.connection?.saveData);
  } catch {
    return false;
  }
}

// Preference-observation layer for prefersReducedMotion()'s two inputs:
// the reduced-motion media query and navigator.connection.saveData. Both
// changes retrigger the same listener; the freeze state machine itself lives
// in the caller (updateWindowActivity), never here.
export function watchMotionPreference(listener) {
  let media = null;
  let connection = null;
  try {
    media = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
    media?.addEventListener?.("change", listener);
  } catch {}
  try {
    connection = globalThis.navigator?.connection;
    connection?.addEventListener?.("change", listener);
  } catch {}
  return () => {
    try { media?.removeEventListener?.("change", listener); } catch {}
    try { connection?.removeEventListener?.("change", listener); } catch {}
  };
}

const warnedKeys = new Set();

export function warnOnce(key, message) {
  if (warnedKeys.has(key)) return;
  warnedKeys.add(key);
  try {
    console.warn(`[KimiCode+][tweaks] ${message}`);
  } catch {}
}

// Low-power gate: navigator.getBattery() level <= 20% while discharging.
// Unsupported environments simply never report low power and keep the other
// motion gates (hidden/blur/reduced-motion/saveData) intact.
export function watchLowPowerBattery(listener) {
  let battery = null;
  let disposed = false;
  let lastLow = false;
  const evaluate = () => {
    if (disposed || !battery) return;
    const level = Number(battery.level);
    const low = Number.isFinite(level) && level <= 0.2 && battery.charging === false;
    if (low === lastLow) return;
    lastLow = low;
    listener(low);
  };
  try {
    const getBattery = globalThis.navigator?.getBattery;
    if (typeof getBattery !== "function") return () => {};
    Promise.resolve(getBattery.call(globalThis.navigator)).then((resolved) => {
      if (disposed || !resolved) return;
      battery = resolved;
      battery.addEventListener?.("levelchange", evaluate);
      battery.addEventListener?.("chargingchange", evaluate);
      evaluate();
    }).catch(() => {});
  } catch {}
  return () => {
    disposed = true;
    try {
      battery?.removeEventListener?.("levelchange", evaluate);
      battery?.removeEventListener?.("chargingchange", evaluate);
    } catch {}
    battery = null;
  };
}

export async function copyTextToClipboard(text) {
  if (globalThis.navigator?.clipboard?.writeText) {
    try {
      await globalThis.navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through to textarea fallback
    }
  }
  const doc = globalThis.document;
  if (!doc?.body || typeof doc.execCommand !== "function") return false;
  const ta = doc.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  doc.body.append(ta);
  ta.select?.();
  let ok = false;
  try {
    ok = doc.execCommand("copy");
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

export function triggerFileDownload(bytes, filename, mime = "application/octet-stream") {
  const doc = globalThis.document;
  if (!doc?.body || typeof URL === "undefined" || typeof Blob === "undefined") return false;
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = doc.createElement("a");
  a.href = url;
  a.download = filename;
  doc.body.append(a);
  a.click?.();
  a.remove();
  setTimeout(() => {
    try { URL.revokeObjectURL(url); } catch {}
  }, 1500);
  return true;
}

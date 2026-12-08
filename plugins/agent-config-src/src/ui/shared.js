import AC_STYLES from "../styles/settings.css";
import { PLUGIN_ID } from "../model/ids.js";

const STYLE_ATTR = "data-ekdp-ac-styles";
export const STYLE_SCOPE = "renderer";
export const READBACK_MISMATCH_MESSAGE = "官方核心读回的值与刚提交的不一致，可能被当前版本忽略。请核对后再修改其他项。";

export const TIMING = {
  derive: {
    label: "下次派生",
    tone: "info",
    note: "已有的子代理保持旧值，新派生的子代理使用新配置。",
  },
  turn: {
    label: "下一轮",
    tone: "neutral",
    note: "当前回合继续使用旧上限，下一轮开始生效。",
  },
  now: {
    label: "即时生效",
    tone: "success",
    note: "保存后下一次权限判定立即使用新配置，运行中的会话也适用。",
  },
};

export const DECISIONS = [
  { value: "allow", label: "允许" },
  { value: "ask", label: "询问" },
  { value: "deny", label: "拒绝" },
];

export const SCOPES = [
  { value: "user", label: "用户级" },
  { value: "project", label: "项目级" },
];
export const styleRefsByRoot = globalThis[Symbol.for(`${PLUGIN_ID}.styles`)] ??= new WeakMap();
let rowSeq = 0;
let panelSeq = 0;

export function createNode(doc, tag, className, text) {
  const node = doc.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function nextRowId(prefix) {
  rowSeq += 1;
  return `${prefix}-${rowSeq}`;
}

export function nextPanelId(settings) {
  panelSeq += 1;
  return `${settings ? "settings" : "slot"}-${panelSeq}`;
}

export function acquireStyles(target) {
  const doc = target.ownerDocument || document;
  const rootNode = target.getRootNode();
  const ShadowRootType = doc.defaultView?.ShadowRoot ?? globalThis.ShadowRoot;
  const root = ShadowRootType && rootNode instanceof ShadowRootType ? rootNode : doc.head;
  if (!root) return () => {};
  let entry = styleRefsByRoot.get(root);
  if (!entry) {
    const styleEl = doc.createElement("style");
    styleEl.setAttribute(STYLE_ATTR, STYLE_SCOPE);
    styleEl.textContent = AC_STYLES;
    root.append(styleEl);
    entry = { el: styleEl, count: 0 };
    styleRefsByRoot.set(root, entry);
  }
  entry.count += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--entry.count === 0) {
      entry.el.remove();
      styleRefsByRoot.delete(root);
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

export function setButtonDisabled(button, disabled) {
  if (!button) return;
  const flag = Boolean(disabled);
  button.disabled = flag;
  if (flag) button.setAttribute("disabled", "");
  else button.removeAttribute("disabled");
}

export function createSvgIcon(doc, kind) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = doc.createElementNS(ns, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  if (kind === "grip") {
    svg.setAttribute("width", "14");
    svg.setAttribute("height", "14");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("fill", "currentColor");
    const points = [
      [5.5, 3.5], [10.5, 3.5],
      [5.5, 8], [10.5, 8],
      [5.5, 12.5], [10.5, 12.5],
    ];
    for (const [cx, cy] of points) {
      const c = doc.createElementNS(ns, "circle");
      c.setAttribute("cx", String(cx));
      c.setAttribute("cy", String(cy));
      c.setAttribute("r", "1.15");
      svg.append(c);
    }
    return svg;
  }
  svg.setAttribute("width", "13");
  svg.setAttribute("height", "13");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.6");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  const path = doc.createElementNS(ns, "path");
  if (kind === "up") {
    path.setAttribute("d", "M3.5 10L8 5.5L12.5 10");
  } else if (kind === "down") {
    path.setAttribute("d", "M3.5 6L8 10.5L12.5 6");
  } else if (kind === "trash") {
    path.setAttribute("d", "M2.5 4.25H13.5M5.5 4.25V2.75H10.5V4.25M4.5 4.25L5.2 13.25H10.8L11.5 4.25");
  }
  svg.append(path);
  return svg;
}

export function buildBanner(doc, kit, disposerBag, { tone, title, message, actionLabel, onAction, actions: choices }) {
  const box = doc.createElement("div");
  box.className = `ekdp-ac-banner is-${tone}`;
  box.setAttribute("role", tone === "error" || tone === "warning" ? "alert" : "status");

  const copy = createNode(doc, "div", "ekdp-ac-banner-copy ekdp-p-col");
  if (title) {
    const titleEl = createNode(doc, "div", "ekdp-ac-banner-title", title);
    copy.append(titleEl);
  }
  if (message) {
    const msgEl = doc.createElement("div");
    msgEl.textContent = message;
    copy.append(msgEl);
  }
  box.append(copy);

  if (choices?.length || (actionLabel && typeof onAction === "function")) {
    const actions = createNode(doc, "div", "ekdp-ac-banner-actions");
    for (const choice of choices ?? [{ label: actionLabel, run: onAction }]) {
      const btn = kit.createButton({
        label: choice.label, variant: "secondary", size: "sm",
        onClick: () => void choice.run(box),
      });
      disposerBag.push(() => btn.dispose?.());
      actions.append(btn);
    }
    box.append(actions);
  }
  return box;
}

export function disposeAllIn(bag) {
  for (const fn of bag.splice(0, bag.length)) {
    try {
      fn();
    } catch {
      // ignore cleanup failures
    }
  }
}

export function renderSectionHeader(doc, kit, options, state, refreshAll, disposers) {
  const header = createNode(doc, "div", "ekdp-ac-section-head ekdp-p-row ekdp-p-between ekdp-p-wrap");
  const copy = doc.createElement("div");
  const title = createNode(doc, "h3", "ekdp-ac-section-title ekdp-p-title", options.sectionHeading);
  copy.append(title);
  if (options.description) {
    const description = createNode(doc, "p", "ekdp-ac-purpose", options.description);
    copy.append(description);
  }
  const button = kit.createButton({
    label: options.refreshLabel || "刷新配置",
    variant: "ghost",
    size: "sm",
    disabled: Boolean(state.saving) || state.refreshing || state.loading,
    onClick: () => void refreshAll(),
  });
  disposers.push(() => button.dispose?.());
  header.append(copy, button);
  return header;
}


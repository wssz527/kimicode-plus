/**
 * Monitor 测试用的最小 DOM 桩：MiniNode 是仅支持本测试所需操作的元素树，
 * 支持类、属性、data-*、子树、innerHTML 解析、click 派发与 querySelector。
 */

export type MiniNode = {
  tag: string;
  attrs: Record<string, string>;
  children: MiniNode[];
  parent: MiniNode | null;
  style: Record<string, string>;
  dataset: Record<string, string>;
  hidden: boolean;
  id: string;
  className: string;
  classList: {
    add(...cls: string[]): void;
    remove(...cls: string[]): void;
    toggle(cls: string, force?: boolean): boolean;
    contains(cls: string): boolean;
  };
  innerHTML: string;
  textContent: string;
  title: string;
  listeners: Map<string, Array<(event?: any) => void>>;
  append(...nodes: any[]): void;
  appendChild(node: any): any;
  replaceChildren(...nodes: any[]): void;
  prepend(...nodes: any[]): void;
  insertBefore(node: any, ref?: any): any;
  remove(): void;
  addEventListener(type: string, fn: (event?: any) => void): void;
  removeEventListener(type: string, fn: (event?: any) => void): void;
  dispatchClick(): void;
  setAttribute(k: string, v: string): void;
  getAttribute(k: string): string | null;
  removeAttribute(k: string): void;
  querySelector(sel: string): MiniNode | null;
  querySelectorAll(sel: string): MiniNode[];
  closest(sel: string): MiniNode | null;
  getClientRects(): any[];
  getBoundingClientRect(): any;
  offsetHeight: number;
  offsetWidth: number;
  isConnected: boolean;
  firstElementChild: MiniNode | null;
  nextElementSibling: MiniNode | null;
  parentElement: MiniNode | null;
  childNodes: MiniNode[];
  attachShadow(): MiniNode;
};

const parseHtmlFragment = (markup: string, parent: MiniNode): MiniNode[] => {
  const roots: MiniNode[] = [];
  const stack: MiniNode[] = [parent];
  const tokenRe = /<(\/?)([a-zA-Z0-9-]+)([^>]*)>|([^<]+)/g;
  for (const m of markup.matchAll(tokenRe)) {
    if (m[4] !== undefined) {
      const text = m[4].trim();
      if (text && stack.length > 1) stack[stack.length - 1].textContent += m[4];
      continue;
    }
    const closing = m[1] === "/";
    const tag = m[2].toLowerCase();
    const attrRaw = m[3] || "";
    if (closing) {
      while (stack.length > 1) {
        const top = stack.pop()!;
        if (top.tag === tag) break;
      }
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const am of attrRaw.matchAll(/([a-zA-Z0-9_:-]+)(?:="([^"]*)")?/g)) {
      if (am[1] === "/") continue;
      attrs[am[1]] = am[2] ?? "";
    }
    const el = makeMiniNode(tag, attrs);
    const cur = stack[stack.length - 1];
    el.parent = cur;
    if (cur === parent) roots.push(el);
    else cur.children.push(el);
    if (!attrRaw.trim().endsWith("/") && tag !== "path" && tag !== "br" && tag !== "img") {
      stack.push(el);
    }
  }
  return roots;
};

const matchesSingle = (el: MiniNode, single: string) => {
  const idMatch = single.match(/#([A-Za-z0-9_-]+)/);
  if (idMatch && el.id !== idMatch[1]) return false;
  for (const cls of single.matchAll(/\.([A-Za-z0-9_-]+)/g)) {
    if (!el.classList.contains(cls[1])) return false;
  }
  for (const attr of single.matchAll(/\[([^\]=]+)(?:="([^"]*)")?\]/g)) {
    if (!(attr[1] in el.attrs)) return false;
    if (attr[2] !== undefined && el.attrs[attr[1]] !== attr[2]) return false;
  }
  return true;
};

const collect = (root: MiniNode, parts: string[]): MiniNode[] => {
  const out: MiniNode[] = [];
  const walk = (cur: MiniNode) => {
    for (const child of cur.children) {
      if (parts.some((p) => matchesSingle(child, p))) out.push(child);
      walk(child);
    }
  };
  walk(root);
  return out;
};

export function makeMiniNode(tag = "div", attrs: Record<string, string> = {}): MiniNode {
  let htmlText = "";
  let rawText = "";
  const node: MiniNode = {
    tag: tag.toLowerCase(),
    attrs: { ...attrs },
    children: [],
    parent: null,
    style: {},
    dataset: {},
    hidden: false,
    get id() { return node.attrs.id || ""; },
    set id(v: string) { node.attrs.id = v; },
    get className() { return node.attrs.class || ""; },
    set className(v: string) { node.attrs.class = String(v); },
    classList: {
      add(...cls: string[]) {
        const set = new Set((node.attrs.class || "").split(/\s+/).filter(Boolean));
        for (const c of cls) if (c) set.add(c);
        node.attrs.class = [...set].join(" ");
      },
      remove(...cls: string[]) {
        const rm = new Set(cls);
        node.attrs.class = (node.attrs.class || "").split(/\s+/).filter((c) => c && !rm.has(c)).join(" ");
      },
      toggle(cls: string, force?: boolean) {
        const has = node.classList.contains(cls);
        const next = force === undefined ? !has : Boolean(force);
        if (next) node.classList.add(cls);
        else node.classList.remove(cls);
        return next;
      },
      contains(cls: string) {
        return (node.attrs.class || "").split(/\s+/).includes(cls);
      },
    },
    get innerHTML() { return htmlText; },
    set innerHTML(markup: string) {
      htmlText = String(markup ?? "");
      node.children = parseHtmlFragment(htmlText, node);
    },
    get textContent() {
      if (node.children.length === 0) return rawText;
      return rawText + node.children.map((c) => c.textContent).join("");
    },
    set textContent(v: string) {
      rawText = String(v ?? "");
      node.children = [];
      htmlText = rawText;
    },
    title: "",
    listeners: new Map(),
    append(...nodes: any[]) {
      for (const child of nodes) {
        if (child && typeof child === "object" && "tag" in child) {
          child.parent = node;
          node.children.push(child);
        }
      }
    },
    appendChild(child: any) { node.append(child); return child; },
    replaceChildren(...nodes: any[]) { node.children = []; node.append(...nodes); },
    prepend(...nodes: any[]) {
      for (const child of [...nodes].reverse()) {
        if (child && typeof child === "object" && "tag" in child) {
          child.parent = node;
          node.children.unshift(child);
        }
      }
    },
    insertBefore(child: any) { node.append(child); return child; },
    remove() {
      if (!node.parent) return;
      const idx = node.parent.children.indexOf(node);
      if (idx >= 0) node.parent.children.splice(idx, 1);
      node.parent = null;
    },
    addEventListener(type: string, fn: (event?: any) => void) {
      const list = node.listeners.get(type) || [];
      list.push(fn);
      node.listeners.set(type, list);
    },
    removeEventListener(type: string, fn: (event?: any) => void) {
      const list = node.listeners.get(type) || [];
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchClick() {
      // 冒泡：先到自身，再沿 parent 链向上，模拟浏览器 click 委托
      const walk = (current: MiniNode | null) => {
        if (!current) return;
        const event = { isTrusted: true, target: node, stopPropagation() { walked = true; } };
        let walked = false;
        for (const fn of current.listeners.get("click") || []) {
          fn(event);
          if (walked) return;
        }
        walk(current.parent);
      };
      walk(node);
    },
    setAttribute(k: string, v: string) {
      node.attrs[k] = String(v);
      if (k.startsWith("data-")) node.dataset[k.slice(5)] = String(v);
    },
    getAttribute(k: string) { return k in node.attrs ? node.attrs[k] : null; },
    removeAttribute(k: string) { delete node.attrs[k]; },
    querySelector(sel: string) { return node.querySelectorAll(sel)[0] ?? null; },
    querySelectorAll(sel: string) {
      return collect(node, sel.split(",").map((s) => s.trim()).filter(Boolean));
    },
    closest(sel: string) {
      let cur: MiniNode | null = node;
      while (cur) {
        for (const single of sel.split(",").map((s) => s.trim()).filter(Boolean)) {
          if (matchesSingle(cur, single)) return cur;
        }
        cur = cur.parent;
      }
      return null;
    },
    getClientRects: () => [],
    getBoundingClientRect: () => ({ top: 0, left: 0, width: 0, height: 0, bottom: 0, right: 0 }),
    offsetHeight: 0,
    offsetWidth: 0,
    isConnected: true,
    get firstElementChild() { return node.children[0] ?? null; },
    get nextElementSibling() { return null; },
    get parentElement() { return node.parent; },
    get childNodes() { return node.children; },
    attachShadow: () => makeMiniNode("shadow"),
  };
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("data-")) node.dataset[k.slice(5)] = v;
  }
  // 宠物生命周期以画布尺寸为零做门控：桩 DOM 默认全是 0×0，会让面板永远停在
  // 「挂载但无尺寸」状态。canvas 一律给真实外观尺寸，模拟布局完成后的侧栏；
  // 需要零尺寸场景的测试自行覆盖 getBoundingClientRect。
  if (node.tag === "canvas") {
    node.getBoundingClientRect = () => ({ top: 0, left: 0, width: 79, height: 79, bottom: 79, right: 79 });
  }
  return node;
}

type Harness = {
  restore(): void;
};

/**
 * 把 mini DOM 接到 globalThis 上（document / requestAnimationFrame / Event /
 * ResizeObserver / MutationObserver）。同一进程内的其他测试文件各自安装并恢复。
 */
export function installMiniDomHarness(runtime: Record<string, any>): Harness {
  const saved: Record<string, any> = {};
  const save = (key: string) => { saved[key] = runtime[key]; };
  save("document");
  save("requestAnimationFrame");
  save("cancelAnimationFrame");
  save("Event");
  save("ResizeObserver");
  save("MutationObserver");
  save("HTMLCanvasElement");
  save("panel");
  save("localStorage");
  save("chrome");

  const docRoot = makeMiniNode("div");
  const docListenerCounts = new Map<string, number>();
  const windowListenerCounts = new Map<string, number>();

  runtime.document = {
    documentElement: makeMiniNode("html"),
    head: makeMiniNode("head"),
    body: makeMiniNode("body"),
    createElement: (tag: string) => makeMiniNode(tag),
    getElementById: (id: string) => docRoot.querySelector(`#${id}`),
    querySelector: (sel: string) => docRoot.querySelector(sel),
    querySelectorAll: (sel: string) => docRoot.querySelectorAll(sel),
    addEventListener(type: string) {
      docListenerCounts.set(type, (docListenerCounts.get(type) || 0) + 1);
    },
    removeEventListener(type: string) {
      const n = (docListenerCounts.get(type) || 0) - 1;
      if (n <= 0) docListenerCounts.delete(type);
      else docListenerCounts.set(type, n);
    },
    getListenerCount() {
      let total = 0;
      for (const n of docListenerCounts.values()) total += n;
      return total;
    },
  };
  runtime.document.__docRoot = docRoot;
  runtime.requestAnimationFrame = (fn: () => void) => setTimeout(fn, 0);
  runtime.cancelAnimationFrame = (id: any) => clearTimeout(id);
  runtime.Event = class { type: string; constructor(type: string) { this.type = type; } };
  runtime.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  runtime.MutationObserver = class { observe() {} disconnect() {} };
  runtime.HTMLCanvasElement = class {};
  runtime.windowEventCounts = () => {
    let total = 0;
    for (const n of windowListenerCounts.values()) total += n;
    return total;
  };

  const globalAddEventListener = globalThis.addEventListener;
  const globalRemoveEventListener = globalThis.removeEventListener;
  globalThis.addEventListener = ((type: string, ...rest: any[]) => {
    windowListenerCounts.set(type, (windowListenerCounts.get(type) || 0) + 1);
    if (globalAddEventListener) (globalAddEventListener as any).call(globalThis, type, ...rest);
  }) as typeof globalThis.addEventListener;
  globalThis.removeEventListener = ((type: string, ...rest: any[]) => {
    const n = (windowListenerCounts.get(type) || 0) - 1;
    if (n <= 0) windowListenerCounts.delete(type);
    else windowListenerCounts.set(type, n);
    if (globalRemoveEventListener) (globalRemoveEventListener as any).call(globalThis, type, ...rest);
  }) as typeof globalThis.removeEventListener;

  return {
    restore() {
      if (globalRemoveEventListener) {
        for (const [type, n] of windowListenerCounts) {
          for (let i = 0; i < n; i += 1) {
            (globalRemoveEventListener as any).call(globalThis, type, () => {});
          }
        }
      }
      globalThis.addEventListener = globalAddEventListener!;
      globalThis.removeEventListener = globalRemoveEventListener!;
      runtime.windowEventCounts = undefined;
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete runtime[key];
        else runtime[key] = value;
      }
    },
  };
}

/** quota.balances 的 kimiCode.windows -> datasource 的 quota 消息形状。 */
export function quotaWindowsFor(windows: Array<Record<string, any>>): Record<string, any> {
  const quota: Record<string, any> = {};
  for (const window of windows) {
    const key = String(window.key || "").toLowerCase();
    const entry = { usedRatio: window.usedRatio, resetAt: window.resetAt || "" };
    if (key.includes("5h")) quota.limit5h = entry;
    else if (key.includes("7d")) quota.limit7d = entry;
    else if (key.includes("month")) quota.monthTotal = entry;
  }
  return quota;
}

export function pickQuotaMsg(messages: any[]): any {
  return messages.find((m) => m.type === "quota");
}

export function miniQuotaBalancesPayload(windows: Array<Record<string, any>>): any {
  return {
    schemaVersion: 1,
    cards: [],
    kimiCode: {
      status: "ok",
      observedAt: "2026-12-02T08:00:00Z",
      windows,
      wallet: { balanceCents: 1975, totalCents: 2500, currency: "CNY" },
    },
  };
}

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

type Listener = (ev: FakeEvt) => void;
type FakeEvt = {
  type: string;
  target?: StubEl | null;
  key?: string;
  shiftKey?: boolean;
  preventDefault(): void;
  stopPropagation(): void;
  _stopped?: boolean;
  _defaultPrevented?: boolean;
};

type StubEl = {
  tagName: string;
  className: string;
  type?: string;
  title?: string;
  alt?: string;
  href?: string;
  download?: string;
  tabIndex?: number;
  clientWidth?: number;
  textContent: string;
  innerHTML: string;
  src: string;
  isConnected: boolean;
  offsetHeight: number;
  rect: { left: number; top: number; right: number; bottom: number; width: number; height: number };
  style: Record<string, string>;
  children: StubEl[];
  parentElement: StubEl | null;
  readonly parentNode: StubEl | null;
  readonly nextElementSibling: StubEl | null;
  listeners: Array<{ type: string; fn: Listener; capture: boolean }>;
  attrs: Map<string, string>;
  classList: { contains(n: string): boolean; add(...n: string[]): void; remove(...n: string[]): void };
  setAttribute(k: string, v: string): void;
  getAttribute(k: string): string | null;
  removeAttribute(k: string): void;
  append(...kids: StubEl[]): void;
  prepend(...kids: StubEl[]): void;
  replaceChildren(...kids: StubEl[]): void;
  remove(): void;
  focus(): void;
  click(): void;
  querySelector(sel: string): StubEl | null;
  querySelectorAll(sel: string): StubEl[];
  matches(sel: string): boolean;
  closest(sel: string): StubEl | null;
  addEventListener(type: string, fn: Listener, opts?: boolean | { capture?: boolean; passive?: boolean }): void;
  removeEventListener(type: string, fn: Listener, opts?: boolean | { capture?: boolean; passive?: boolean }): void;
  dispatchEvent(ev: FakeEvt): void;
  getBoundingClientRect(): { left: number; top: number; right: number; bottom: number; width: number; height: number };
};

const plugin: {
  activate(ctx: unknown): () => void;
  createContextImages(opts: Record<string, unknown>): {
    start(): void;
    sync(): void;
    dispose(): void;
    stats(): {
      strips: number;
      spare: number;
      modalOpen: boolean;
      sessionId: string;
      items: number;
      turns: number;
    };
  };
} = await import(pathToFileURL(resolve("../plugins/context-images/renderer.js")).href) as never;

function isCapture(opts?: boolean | { capture?: boolean }): boolean {
  return opts === true || Boolean(opts && typeof opts === "object" && opts.capture);
}

function matchesOne(sel: string, n: StubEl): boolean {
  sel = sel.trim();
  if (!sel) return false;
  let i = 0;
  if (sel[i] === "*") i++;
  else {
    const m = /^[a-zA-Z][\w-]*/.exec(sel.slice(i));
    if (m) {
      if (n.tagName.toLowerCase() !== m[0].toLowerCase()) return false;
      i += m[0].length;
    }
  }
  while (i < sel.length) {
    const c = sel[i];
    if (c === ".") {
      const m = /^\.([\w-]+)/.exec(sel.slice(i));
      if (!m) return false;
      if (!n.className.split(/\s+/).includes(m[1])) return false;
      i += m[0].length;
    } else if (c === "[") {
      const end = sel.indexOf("]", i);
      if (end < 0) return false;
      const body = sel.slice(i + 1, end);
      const eq = body.indexOf("=");
      const attr = eq < 0 ? body : body.slice(0, eq);
      const val = eq < 0 ? null : body.slice(eq + 1).replace(/^"|"$/g, "");
      const actual = n.getAttribute(attr);
      if (actual === null) return false;
      if (val !== null && actual !== val) return false;
      i = end + 1;
    } else {
      return false;
    }
  }
  return true;
}

function matchesDescendant(n: StubEl, part: string): boolean {
  const segs = part.trim().split(/\s+/).filter(Boolean);
  if (!segs.length) return false;
  if (!matchesOne(segs[segs.length - 1]!, n)) return false;
  let cur = n.parentElement;
  for (let i = segs.length - 2; i >= 0; i--) {
    while (cur && !matchesOne(segs[i]!, cur)) cur = cur.parentElement;
    if (!cur) return false;
    cur = cur.parentElement;
  }
  return true;
}

function matchesSelector(n: StubEl, sel: string): boolean {
  return sel.split(",").some(part => matchesDescendant(n, part));
}

function setConnected(n: StubEl, val: boolean): void {
  n.isConnected = val;
  for (const c of n.children) setConnected(c, val);
}

function makeEnv() {
  const docListeners: Array<{ type: string; fn: Listener; capture: boolean }> = [];
  const winListeners = new Map<string, Array<{ fn: Listener; capture: boolean }>>();
  const rafQueue = new Map<number, () => void>();
  let rafSeq = 1;
  let activeElement: StubEl | null = null;
  const clickedDownloads: Array<{ href: string; download: string }> = [];

  function makeEl(tag: string): StubEl {
    const el: StubEl = {
      tagName: tag.toUpperCase(),
      className: "",
      textContent: "",
      innerHTML: "",
      src: "",
      isConnected: false,
      offsetHeight: 175,
      rect: { left: 0, top: 0, right: 120, bottom: 28, width: 120, height: 28 },
      style: {},
      children: [],
      parentElement: null,
      get parentNode() { return el.parentElement; },
      get nextElementSibling() {
        if (!el.parentElement) return null;
        const idx = el.parentElement.children.indexOf(el);
        return idx >= 0 && idx + 1 < el.parentElement.children.length
          ? el.parentElement.children[idx + 1]!
          : null;
      },
      listeners: [],
      attrs: new Map(),
      classList: {
        contains(name) { return el.className.split(/\s+/).includes(name); },
        add(...names) { const s = new Set(el.className.split(/\s+/).filter(Boolean)); names.forEach(x => s.add(x)); el.className = [...s].join(" "); },
        remove(...names) { const s = new Set(el.className.split(/\s+/).filter(Boolean)); names.forEach(x => s.delete(x)); el.className = [...s].join(" "); },
      },
      setAttribute(k, v) { el.attrs.set(k, String(v)); },
      getAttribute(k) { return el.attrs.has(k) ? el.attrs.get(k)! : null; },
      removeAttribute(k) { el.attrs.delete(k); },
      append(...kids) {
        for (const k of kids) {
          if (k.parentElement) k.parentElement.children = k.parentElement.children.filter(c => c !== k);
          k.parentElement = el;
          el.children.push(k);
          setConnected(k, el.isConnected);
        }
      },
      prepend(...kids) {
        el.append(...kids);
        el.children = [...kids, ...el.children.filter(c => !kids.includes(c))];
      },
      replaceChildren(...kids) {
        for (const c of el.children) { c.parentElement = null; setConnected(c, false); }
        el.children = [];
        el.append(...kids);
      },
      remove() {
        if (el.parentElement) el.parentElement.children = el.parentElement.children.filter(c => c !== el);
        el.parentElement = null;
        setConnected(el, false);
      },
      focus() {
        activeElement = el;
      },
      click() {
        if (el.tagName === "A" && el.download) {
          clickedDownloads.push({ href: el.href || "", download: el.download });
        }
        el.dispatchEvent({
          type: "click",
          target: el,
          preventDefault() { this._defaultPrevented = true; },
          stopPropagation() { this._stopped = true; },
        });
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out: StubEl[] = [];
        const parts = sel.split(",").map(p => p.trim()).filter(Boolean);
        if (parts.every(p => p.startsWith(":scope > "))) {
          for (const p of parts) {
            const rest = p.slice(9).trim();
            for (const c of el.children) if (matchesOne(rest, c)) out.push(c);
          }
          return out;
        }
        const visit = (n: StubEl) => {
          for (const c of n.children) {
            if (parts.some(p => !p.startsWith(":scope") && matchesDescendant(c, p))) out.push(c);
            visit(c);
          }
        };
        visit(el);
        return out;
      },
      matches(sel) { return matchesSelector(el, sel); },
      closest(sel) {
        let p: StubEl | null = el;
        while (p) {
          if (matchesSelector(p, sel)) return p;
          p = p.parentElement;
        }
        return null;
      },
      addEventListener(type, fn, opts) {
        el.listeners.push({ type, fn, capture: isCapture(opts) });
      },
      removeEventListener(type, fn, opts) {
        const cap = isCapture(opts);
        el.listeners = el.listeners.filter(l => !(l.type === type && l.fn === fn && l.capture === cap));
      },
      dispatchEvent(ev) {
        if (!ev.target) ev.target = el;
        const origStop = ev.stopPropagation;
        ev.stopPropagation = () => { origStop.call(ev); ev._stopped = true; };
        const ancestors: StubEl[] = [];
        let cur: StubEl | null = el;
        while (cur) { ancestors.push(cur); cur = cur.parentElement; }
        // Capture phase: doc -> outermost -> ... -> target
        for (const l of [...docListeners]) {
          if (ev._stopped) return;
          if (l.type === ev.type && l.capture) l.fn(ev);
        }
        for (let i = ancestors.length - 1; i >= 0; i--) {
          if (ev._stopped) return;
          for (const l of [...ancestors[i]!.listeners]) {
            if (l.type === ev.type && l.capture) l.fn(ev);
          }
        }
        // Bubble phase: target -> ... -> outermost -> doc
        for (let i = 0; i < ancestors.length; i++) {
          if (ev._stopped) return;
          for (const l of [...ancestors[i]!.listeners]) {
            if (l.type === ev.type && !l.capture) l.fn(ev);
          }
        }
        for (const l of [...docListeners]) {
          if (ev._stopped) return;
          if (l.type === ev.type && !l.capture) l.fn(ev);
        }
      },
      getBoundingClientRect() { return el.rect; },
    };
    return el;
  }

  const documentElement = makeEl("html");
  documentElement.isConnected = true;

  const body = makeEl("body");
  body.isConnected = true;
  body.rect = { left: 0, top: 0, right: 1200, bottom: 800, width: 1200, height: 800 };

  const head = makeEl("head");
  head.isConnected = true;
  documentElement.append(head, body);

  const doc = {
    documentElement,
    body,
    head,
    hidden: false,
    visibilityState: "visible",
    get activeElement() { return activeElement; },
    set activeElement(v: StubEl | null) { activeElement = v; },
    createElement: makeEl,
    querySelector: (sel: string) => body.querySelector(sel) || head.querySelector(sel),
    querySelectorAll: (sel: string) => [...body.querySelectorAll(sel), ...head.querySelectorAll(sel)],
    addEventListener(type: string, fn: Listener, opts?: boolean | { capture?: boolean }) {
      docListeners.push({ type, fn, capture: isCapture(opts) });
    },
    removeEventListener(type: string, fn: Listener, opts?: boolean | { capture?: boolean }) {
      const cap = isCapture(opts);
      for (let i = docListeners.length - 1; i >= 0; i--) {
        if (docListeners[i]!.type === type && docListeners[i]!.fn === fn && docListeners[i]!.capture === cap) {
          docListeners.splice(i, 1);
        }
      }
    },
    dispatchDocEvent(ev: FakeEvt) {
      for (const l of [...docListeners]) {
        if (l.type === ev.type) l.fn(ev);
      }
    },
  };

  const win = {
    innerWidth: 1200,
    innerHeight: 800,
    location: { pathname: "/sessions/s1" },
    requestAnimationFrame(fn: () => void) { const id = rafSeq++; rafQueue.set(id, fn); return id; },
    cancelAnimationFrame(id: number) { rafQueue.delete(id); },
    addEventListener(type: string, fn: Listener, opts?: boolean | { capture?: boolean }) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type)!.push({ fn, capture: isCapture(opts) });
    },
    removeEventListener(type: string, fn: Listener, opts?: boolean | { capture?: boolean }) {
      const cap = isCapture(opts);
      const list = winListeners.get(type);
      if (!list) return;
      winListeners.set(type, list.filter(l => !(l.fn === fn && l.capture === cap)));
    },
    dispatchEvent(ev: FakeEvt) {
      for (const l of [...(winListeners.get(ev.type) || [])]) {
        if (ev._stopped) break;
        l.fn(ev);
      }
    },
  };

  function pumpRaf(times = 1): void {
    for (let i = 0; i < times; i++) {
      const batch = [...rafQueue.values()];
      rafQueue.clear();
      for (const fn of batch) fn();
    }
  }

  return { doc, documentElement, body, head, win, docListeners, winListeners, pumpRaf, clickedDownloads };
}

function mountChatShell(doc: ReturnType<typeof makeEnv>["doc"], body: StubEl, opts?: { scLeft?: number; scRight?: number; scTop?: number; scBottom?: number; chatLeft?: number; chatTop?: number }) {
  const scLeft = opts?.scLeft ?? 200;
  const scRight = opts?.scRight ?? 1200;
  const scTop = opts?.scTop ?? 50;
  const scBottom = opts?.scBottom ?? 750;
  const chatLeft = opts?.chatLeft ?? 240;
  const chatTop = opts?.chatTop ?? 60;

  const scroller = doc.createElement("div");
  scroller.className = "chat-scroll";
  scroller.rect = { left: scLeft, top: scTop, right: scRight, bottom: scBottom, width: scRight - scLeft, height: scBottom - scTop };
  scroller.clientWidth = scRight - scLeft;

  const chat = doc.createElement("div");
  chat.className = "chat";
  chat.rect = { left: chatLeft, top: chatTop, right: scRight - 20, bottom: 2000, width: scRight - 20 - chatLeft, height: 1940 };

  scroller.append(chat);
  body.append(scroller);
  return { scroller, chat };
}

function makeToolRow(doc: ReturnType<typeof makeEnv>["doc"], id: string, top: number, left = 260, right = 800) {
  const r = doc.createElement("div");
  r.className = "tool-line";
  r.setAttribute("data-block-key", id);
  r.rect = { left, top, right, bottom: top + 22, width: right - left, height: 22 };
  const h = doc.createElement("div");
  h.className = "tl-head";
  h.rect = { left, top, right, bottom: top + 22, width: right - left, height: 22 };
  const tail = doc.createElement("div");
  tail.className = "tl-tail";
  tail.rect = { left: right - 40, top, right, bottom: top + 22, width: 40, height: 22 };
  h.append(tail);
  r.append(h);
  return r;
}

function makeActivityGroup(doc: ReturnType<typeof makeEnv>["doc"], hk: string, top: number, left = 260, right = 760) {
  const groupRow = doc.createElement("div");
  groupRow.className = "history-row";
  groupRow.setAttribute("data-history-key", hk);
  groupRow.rect = { left, top, right, bottom: top + 24, width: right - left, height: 24 };
  const ar = doc.createElement("div");
  ar.className = "activity-run";
  ar.rect = { left, top, right, bottom: top + 24, width: right - left, height: 24 };
  const topRow = doc.createElement("div");
  topRow.className = "ar-top";
  const arHead = doc.createElement("button");
  arHead.className = "ar-head";
  arHead.rect = { left, top, right, bottom: top + 24, width: right - left, height: 24 };
  const tip = doc.createElement("span");
  tip.className = "ui-tip";
  tip.append(arHead);
  topRow.append(tip);
  ar.append(topRow);
  groupRow.append(ar);
  return { groupRow, ar, arHead };
}

function fakePage(turns: Array<Record<string, unknown>>, hasMore = false, nextBefore: number | null = 5) {
  return { turns, hasMore, nextBefore };
}

function makeFakeEvt(type: string, extra: Partial<FakeEvt> = {}): FakeEvt {
  return {
    type,
    preventDefault() { this._defaultPrevented = true; },
    stopPropagation() { this._stopped = true; },
    ...extra,
  };
}

test("activate uses ctx.activeSessionId (never falls back to last session on home), mounts in .chat, manages lightbox focus, and cleans everything on dispose", async () => {
  const { doc, body, head, win, docListeners, winListeners, pumpRaf } = makeEnv();
  const { chat } = mountChatShell(doc, body);
  const blockList = doc.createElement("div");
  blockList.className = "block-list";
  blockList.setAttribute("data-turn-id", "t1");
  chat.append(blockList);
  const row = makeToolRow(doc, "call_1", 120);
  blockList.append(row);

  const triggerBefore = doc.createElement("button");
  body.append(triggerBefore);
  triggerBefore.focus();

  const observed: Array<{ target: unknown; options: Record<string, unknown>; disposed: boolean }> = [];
  const domObserverKey = Symbol.for("ekdp.dom-observer.v1");
  const prevBus = (globalThis as Record<PropertyKey, unknown>)[domObserverKey];
  (globalThis as Record<PropertyKey, unknown>)[domObserverKey] = {
    version: 1,
    observe(options: Record<string, unknown>, _cb: unknown) {
      const rec = { target: options.target, options, disposed: false };
      observed.push(rec);
      return () => { rec.disposed = true; };
    },
  };

  let activeSid = "s1";
  const prevDoc = (globalThis as Record<string, unknown>).document;
  const prevWin = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).document = doc;
  (globalThis as Record<string, unknown>).window = win;
  try {
    let docBubbleClicks = 0;
    doc.addEventListener("click", () => { docBubbleClicks++; });

    const ctx = {
      activeSessionId: () => activeSid,
      core: {
        async request(action: string) {
          if (action === "sessions.contextMedia") {
            return fakePage([{
              turnId: "t1", ordinal: 5,
              items: [{ index: 0, id: "call_1", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_one" }] }],
            }]);
          }
          return { mimeType: "image/jpeg", base64: "AAAA" };
        },
      },
    };

    const deactivate = plugin.activate(ctx);
    pumpRaf(1);
    await new Promise(r => setTimeout(r, 25));
    pumpRaf(1);

    const styleEl = head.querySelector("style[data-ekd-context-images-style]");
    assert.ok(styleEl, "style mounted in head");
    assert.equal(styleEl!.getAttribute("data-ekdp-managed"), "true", "style marked data-ekdp-managed");

    assert.equal(chat.querySelector(".ekd-ctx-layer"), null);
    const strip = row.querySelector(".tl-head .ekd-side-strip")!;
    assert.equal(strip.parentElement, row.querySelector(".tl-head"));
    assert.equal(strip.getAttribute("data-ekdp-chat-only"), "1");
    assert.equal(strip.getAttribute("data-ekdp-managed"), "true");
    assert.equal(strip.getAttribute("data-ekdp-owned"), "");
    assert.deepEqual(observed.map(o => o.target === chat ? "chat" : o.target === body ? "body" : "root").sort(), ["body", "chat", "root"]);
    const btn = strip.children[0]!;
    await new Promise(r => setTimeout(r, 10));
    assert.ok(btn.querySelector("img")!.src.startsWith("data:image/jpeg"), "thumbnail loaded");

    btn.click();
    const lb = body.querySelector(".ekd-img-lb")!;
    assert.ok(lb, "lightbox opened in body float root");
    assert.equal(docBubbleClicks, 0, "clicks inside the inline strip never bubble to document");
    assert.equal(doc.activeElement, lb.querySelector(".lb-close"), "lightbox moves focus to close button");

    const tabEvt = makeFakeEvt("keydown", { key: "Tab" });
    win.dispatchEvent(tabEvt);
    assert.equal(tabEvt._defaultPrevented, true, "Tab trapped inside lightbox");
    assert.equal(tabEvt._stopped, true, "Tab stops propagation");

    const arrowEvt = makeFakeEvt("keydown", { key: "ArrowRight" });
    win.dispatchEvent(arrowEvt);
    assert.equal(arrowEvt._stopped, true, "ArrowRight stops propagation");

    win.dispatchEvent(makeFakeEvt("keydown", { key: "Escape" }));
    assert.equal(body.querySelector(".ekd-img-lb"), null, "Escape closes lightbox");
    assert.equal(doc.activeElement, triggerBefore, "closing lightbox restores previous focus");

    // Navigate to home page (empty activeSessionId while location.pathname still looks like /sessions/s1):
    // must NOT fall back to previous session or location.pathname.
    activeSid = "";
    win.dispatchEvent(makeFakeEvt("ekd:active-session"));
    assert.equal(chat.querySelectorAll(".ekd-side-strip").length, 0, "home page empty sessionId clears all strips without falling back");

    deactivate();
    assert.equal(chat.querySelector(".ekd-ctx-layer"), null, "no layer left in .chat");
    assert.equal(body.querySelector(".ekd-ctx-float-root"), null, "no float root left in body");
    assert.equal(head.querySelector("style[data-ekd-context-images-style]"), null, "style tag removed");
    assert.equal((winListeners.get("keydown")?.length || 0), 0, "no window keydown listener left");
    assert.equal((winListeners.get("scroll")?.length || 0), 0, "no window scroll listener left");
    assert.equal((winListeners.get("ekd:active-session")?.length || 0), 0, "no ekd:active-session listener left");
    assert.equal(docListeners.filter(l => l.type === "transitionend" || l.type === "visibilitychange").length, 0, "no doc listeners left");
    assert.ok(observed.every(o => o.disposed), "all shared DOM observer subscriptions disposed");
  } finally {
    (globalThis as Record<string, unknown>).document = prevDoc;
    (globalThis as Record<string, unknown>).window = prevWin;
    if (prevBus === undefined) delete (globalThis as Record<PropertyKey, unknown>)[domObserverKey];
    else (globalThis as Record<PropertyKey, unknown>)[domObserverKey] = prevBus;
  }
});

test("multi-turn data-turn-id binding separates same-name activity-run-0, handles uuid:0 & msg_, supports single-block turn, respects nextElementSibling boundary, and never guesses unloaded turns", async () => {
  const { doc, body, win } = makeEnv();
  const { chat } = mountChatShell(doc, body);

  // Turn 1: explicit t1, activity-run-0 bounded by text-2 (must NOT include item 3)
  const bl1 = doc.createElement("div");
  bl1.className = "block-list";
  bl1.setAttribute("data-turn-id", "t1");
  const g1 = makeActivityGroup(doc, "activity-run-0", 120);
  const t1End = doc.createElement("div");
  t1End.className = "history-row";
  t1End.setAttribute("data-history-key", "text-2");
  bl1.append(g1.groupRow, t1End);

  // Turn 2: explicit t2, SAME activity-run-0 key, SINGLE-BLOCK turn (no text sibling)
  const bl2 = doc.createElement("div");
  bl2.className = "block-list";
  bl2.setAttribute("data-turn-id", "t2");
  const g2 = makeActivityGroup(doc, "activity-run-0", 200);
  bl2.append(g2.groupRow);

  // Turn 3: official data-turn-id has ":0" suffix while KAP turnId is bare UUID
  const uuid = "6c49b9c7-30cb-4dc7-aec1-8a7d770c4cff";
  const bl3 = doc.createElement("div");
  bl3.className = "block-list";
  bl3.setAttribute("data-turn-id", uuid + ":0");
  const g3 = makeActivityGroup(doc, "activity-run-0", 280);
  bl3.append(g3.groupRow);

  // Turn 4: official data-turn-id is msg_* matching an item id in turn.items
  const bl4 = doc.createElement("div");
  bl4.className = "block-list";
  bl4.setAttribute("data-turn-id", "msg_5624c533");
  const g4 = makeActivityGroup(doc, "activity-run-1", 360);
  bl4.append(g4.groupRow);

  // Turn 5: explicit data-turn-id NOT loaded in KAP, same shape as Turn 1 — MUST NOT guess Turn 1!
  const bl5 = doc.createElement("div");
  bl5.className = "block-list";
  bl5.setAttribute("data-turn-id", "t5_unloaded");
  const g5 = makeActivityGroup(doc, "activity-run-0", 440);
  const t5End = doc.createElement("div");
  t5End.className = "history-row";
  t5End.setAttribute("data-history-key", "text-2");
  bl5.append(g5.groupRow, t5End);

  chat.append(bl1, bl2, bl3, bl4, bl5);

  const ctl = plugin.createContextImages({
    doc, win, getSessionId: () => "s1", pollMs: 100000,
    callAction: async (action: string, payload?: Record<string, unknown>) => {
      if (action === "sessions.contextMedia") {
        return fakePage([
          {
            turnId: "t1", ordinal: 1,
            items: [
              { index: 0, id: "c1_0", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_t1_a" }] },
              { index: 2, id: "txt1_2", type: "assistant_message" },
              { index: 3, id: "c1_3", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_t1_after_boundary" }] },
            ],
          },
          {
            turnId: "t2", ordinal: 2,
            items: [
              { index: 0, id: "c2_0", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_t2_solo" }] },
            ],
          },
          {
            turnId: uuid, ordinal: 3,
            items: [
              { index: 0, id: "c3_0", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_uuid_0" }] },
            ],
          },
          {
            turnId: "t4", ordinal: 4,
            items: [
              { index: 0, id: "msg_5624c533", type: "user_message" },
              { index: 1, id: "c4_1", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_msg_4" }] },
            ],
          },
        ], false, 1);
      }
      return { mimeType: "image/jpeg", base64: Buffer.from(String(payload?.fileId || "x")).toString("base64") };
    },
  });
  try {
    ctl.start();
    await new Promise(r => setTimeout(r, 25));
    ctl.sync();

    const byKey = new Map(chat.querySelectorAll(".ekd-side-strip").map(c => [c.getAttribute("data-ekd-ctx-key")!, c]));

    assert.equal(byKey.size, 4, "exactly 4 turns bound; unloaded t5_unloaded must not steal any turn");
    const s1 = byKey.get("ar:t1:activity-run-0")!;
    assert.ok(s1, "t1 strip keyed with turnId");
    assert.equal(s1.children.length, 1, "nextElementSibling text-2 bounded activity-run-0 to exclude item 3");
    assert.equal(s1.children[0]!.getAttribute("data-item-key"), "f:f_t1_a");

    const s2 = byKey.get("ar:t2:activity-run-0")!;
    assert.ok(s2, "t2 single-block turn bound without colliding with t1 activity-run-0");
    assert.equal(s2.children[0]!.getAttribute("data-item-key"), "f:f_t2_solo");

    const s3 = byKey.get(`ar:${uuid}:activity-run-0`)!;
    assert.ok(s3, "uuid:0 DOM turn id matched bare uuid KAP turnId");
    assert.equal(s3.children[0]!.getAttribute("data-item-key"), "f:f_uuid_0");

    const s4 = byKey.get("ar:t4:activity-run-1")!;
    assert.ok(s4, "msg_ DOM turn id matched via itemTurnMap");
    assert.equal(s4.children[0]!.getAttribute("data-item-key"), "f:f_msg_4");
  } finally {
    ctl.dispose();
  }
});

test("activity offsets start at the assistant item, keeping the last screenshot before each text block", async () => {
  const { doc, body, win } = makeEnv();
  const { chat } = mountChatShell(doc, body);
  const anchor = doc.createElement("div");
  anchor.setAttribute("data-turn-id", "answer:0");
  const block = doc.createElement("div");
  block.className = "block-list";
  const groups = [0, 3].map(start => {
    const g = makeActivityGroup(doc, `activity-run-${start}`, 120 + start * 40);
    const text = doc.createElement("div");
    text.setAttribute("data-history-key", `text-${start + 2}`);
    block.append(g.groupRow, text);
    return g;
  });
  anchor.append(block);
  chat.append(anchor);
  const items = ["user_message", "reasoning", "tool_call", "assistant_message", "reasoning", "tool_call", "assistant_message"].map((type, index) => ({
    index, type, id: index === 1 ? "answer:0" : `item-${index}`,
    media: type === "tool_call" ? [{ kind: "image", file_id: `file-${index}` }] : [],
  }));
  const ctl = plugin.createContextImages({
    doc, win, getSessionId: () => "s1", pollMs: 100000,
    callAction: async (action: string) => action === "sessions.contextMedia"
      ? fakePage([{ turnId: "t_1", items }])
      : { mimeType: "image/jpeg", base64: "AQ==" },
  });
  try {
    ctl.start();
    await new Promise(r => setTimeout(r, 25));
    for (const anchorID of ["answer:0", "item-0"]) {
      anchor.setAttribute("data-turn-id", anchorID);
      ctl.sync();
      for (const [i, group] of groups.entries()) {
        const key = `ar:t_1:${group.groupRow.getAttribute("data-history-key")}`;
        const strip = chat.querySelectorAll(".ekd-side-strip").find(el => el.getAttribute("data-ekd-ctx-key") === key);
        assert.deepEqual(strip?.children.map(btn => btn.getAttribute("data-item-key")), [`f:file-${2 + 3 * i}`]);
      }
    }
  } finally {
    ctl.dispose();
  }
});

test("collapsed activity indexes span consecutive notification turns, including notification-only turns and open siblings", async () => {
  const { doc, body, win } = makeEnv();
  const { chat } = mountChatShell(doc, body);
  const bl = doc.createElement("div");
  bl.className = "block-list";
  bl.setAttribute("data-turn-id", "10.0");
  const group = (start: number, end: string) => {
    const g = makeActivityGroup(doc, `activity-run-${start}`, 120);
    const boundary = doc.createElement("div");
    boundary.setAttribute("data-history-key", end);
    bl.append(g.groupRow, boundary);
    return g;
  };
  const early = group(22, "notification-28");
  const target = group(108, "notification-129");
  const last = group(132, "text-134");
  chat.append(bl);
  const images = new Set(["13.2", "13.3", "13.4", "17.7", "17.8", "17.9", "17.10", "17.16", "19.2", "19.5"]);
  const turns = [1, 16, 4, 7, 25, 37, 17, 22, 1, 6].map((length, i) => ({
    turnId: `turn-${10 + i}`, ordinal: 10 + i,
    items: Array.from({ length }, (_, index) => {
      const id = `${10 + i}.${index}`;
      const type = index === 0 ? "notification" : id === "19.4" ? "assistant_message" : "tool_call";
      return { id, index, type, name: "Read", media: images.has(id) ? [{ kind: "image", file_id: id }] : [] };
    }),
  }));
  const ctl = plugin.createContextImages({
    doc, win, getSessionId: () => "s1", pollMs: 100000,
    callAction: async (action: string) => action === "sessions.contextMedia"
      ? fakePage([...turns].reverse()) : { mimeType: "image/jpeg", base64: "AQ==" },
  });
  const ids = (g: typeof target) => g.ar.querySelectorAll(".st-thumb").map(b => b.getAttribute("data-item-key"));
  const expected = ["f:17.7", "f:17.8", "f:17.9", "f:17.10", "f:17.16"];
  try {
    ctl.start();
    await new Promise(r => setTimeout(r, 25));
    assert.deepEqual(ids(target), expected);
    assert.deepEqual(ids(early), ["f:13.2", "f:13.3", "f:13.4"]);
    assert.deepEqual(ids(last), ["f:19.2"]);
    target.ar.classList.add("open");
    const row = makeToolRow(doc, "17.7", 160);
    target.ar.append(row);
    ctl.sync();
    assert.deepEqual(ids(target), ["f:17.7"]);
    assert.deepEqual(ids(early), ["f:13.2", "f:13.3", "f:13.4"]);
    assert.deepEqual(ids(last), ["f:19.2"]);
    target.ar.classList.remove("open");
    ctl.sync();
    assert.deepEqual(ids(target), expected);
    row.remove();
    ctl.sync();
    assert.deepEqual(ids(target), expected);
  } finally {
    ctl.dispose();
  }
});

test("a reply skips its user item and stops counting at a new user, missing or duplicate ordinal, or separate reply", async () => {
  const { doc, body, win } = makeEnv();
  const { chat } = mountChatShell(doc, body);
  const groups = [0, 10, 20, 30, 40].map(n => {
    const bl = doc.createElement("div");
    bl.className = "block-list";
    bl.setAttribute("data-turn-id", `start-${n}`);
    const g = makeActivityGroup(doc, "activity-run-2", 150);
    bl.append(g.groupRow);
    chat.append(bl);
    return g;
  });
  const separate = doc.createElement("div");
  separate.setAttribute("data-turn-id", "notification-separate");
  chat.append(separate);
  const turns = groups.map((_, i) => ({
    ordinal: 10 * i, turnId: `t-${10 * i}`, items: [
      { index: 0, id: `user-${10 * i}`, type: "user_message" },
      { index: 1, id: `start-${10 * i}`, type: "assistant_message" },
    ],
  }));
  const follow = (ordinal: number, label: string, type = "notification") => ({
    ordinal, turnId: `t-${label}`, items: [
      { index: 0, id: `notification-${label}`, type },
      { index: 1, id: `call-${label}`, type: "tool_call", media: [{ kind: "image", file_id: label }] },
    ],
  });
  const ctl = plugin.createContextImages({
    doc, win, getSessionId: () => "s1", pollMs: 100000,
    callAction: async (action: string) => action === "sessions.contextMedia"
      ? fakePage([...turns, follow(1, "ok"), follow(2, "next"), follow(11, "user", "user_message"), follow(22, "gap"),
        follow(31, "a"), follow(31, "b"), follow(41, "separate")]) : { mimeType: "image/jpeg", base64: "AQ==" },
  });
  try {
    ctl.start();
    await new Promise(r => setTimeout(r, 25));
    assert.deepEqual(groups.map(g => g.ar.querySelectorAll(".st-thumb").map(b => b.getAttribute("data-item-key"))), [["f:ok"], [], [], [], []]);
  } finally {
    ctl.dispose();
  }
});

test("collapsed group and expanded rows are mutually exclusive, reuse DOM, and dynamically update veil & lightbox across 5 -> 6 -> 8 -> 5 images", async () => {
  const { doc, body, win, pumpRaf } = makeEnv();
  const { chat } = mountChatShell(doc, body);
  const blockList = doc.createElement("div");
  blockList.className = "block-list";
  blockList.setAttribute("data-turn-id", "t1");
  const { groupRow, ar } = makeActivityGroup(doc, "activity-run-2", 200);
  const nextText = doc.createElement("div");
  nextText.className = "history-row";
  nextText.setAttribute("data-history-key", "text-9");
  blockList.append(groupRow, nextText);
  chat.append(blockList);

  let currentItems: Array<Record<string, unknown>> = [
    { index: 2, id: "call_a", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_1" }, { kind: "image", file_id: "f_2" }] },
    { index: 3, id: "call_b", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_3" }, { kind: "image", file_id: "f_4" }, { kind: "image", file_id: "f_5" }] },
  ];

  const ctl = plugin.createContextImages({
    doc, win, getSessionId: () => "s1", pollMs: 100000,
    callAction: async (action: string, payload?: Record<string, unknown>) => {
      if (action === "sessions.contextMedia") {
        return fakePage([{ turnId: "t1", ordinal: 5, items: currentItems }]);
      }
      return { mimeType: "image/jpeg", base64: Buffer.from(String(payload?.fileId || "x")).toString("base64") };
    },
  });
  try {
    ctl.start();
    await new Promise(r => setTimeout(r, 25));
    pumpRaf(2);
    ctl.sync();

    const groupStrip = chat.querySelectorAll(".ekd-side-strip").find(c => c.getAttribute("data-ekd-ctx-key") === "ar:t1:activity-run-2")!;
    assert.equal(groupStrip.parentElement, ar.querySelector(".ar-top"));
    assert.equal(groupStrip.closest("button"), null, "strip is a sibling of the disclosure button");
    assert.equal(groupStrip.children.length, 5);
    assert.equal(groupStrip.children[4]!.querySelector(".st-veil"), null, "5 images has no +N veil");
    const fifthBtn = groupStrip.children[4]!;

    // Expand group -> mutual exclusion + synchronous cached thumbs on row strips
    ar.classList.add("open");
    const r1 = makeToolRow(doc, "call_a", 250);
    const r2 = makeToolRow(doc, "call_b", 280);
    ar.append(r1, r2);
    ctl.sync();
    assert.equal(chat.querySelectorAll(".ekd-side-strip").some(c => c.getAttribute("data-ekd-ctx-key") === "ar:t1:activity-run-2"), false);
    const rowStrip1 = chat.querySelectorAll(".ekd-side-strip").find(c => c.getAttribute("data-ekd-ctx-key") === "row:call_a")!;
    assert.equal(rowStrip1.parentElement, r1.querySelector(".tl-head"));
    assert.equal(rowStrip1.children[0]!.querySelector("img")!.src, "data:image/jpeg;base64," + Buffer.from("f_1").toString("base64"));

    // Collapse group -> exact DOM reused from spare
    ar.classList.remove("open");
    r1.remove();
    r2.remove();
    ctl.sync();
    const restored = chat.querySelectorAll(".ekd-side-strip").find(c => c.getAttribute("data-ekd-ctx-key") === "ar:t1:activity-run-2")!;
    assert.equal(restored, groupStrip, "group strip DOM reused from spare");

    // Helper to trigger refresh by changing session data + calling refresh path via re-sync on same turn
    // Grow 5 -> 6 images (add f_6)
    currentItems = [
      ...currentItems,
      { index: 4, id: "call_c", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_6" }] },
    ];
    // Simulate turn refresh by advancing clock past REFRESH_MIN_MS
    const realNow = Date.now;
    let fakeNow = realNow() + 6000;
    Date.now = () => fakeNow;
    try {
      ctl.sync();
      await new Promise(r => setTimeout(r, 20));
      assert.equal(restored.children[4], fifthBtn, "5th button DOM reused on 5 -> 6 growth");
      assert.equal(fifthBtn.querySelector(".st-veil")?.textContent, "+2", "5 -> 6 creates +2 veil");
      assert.match(fifthBtn.getAttribute("aria-label") || "", /共 6 张/);

      // Clicking reused 5th button opens lightbox with all 6 images and navigates to #6
      fifthBtn.click();
      const lb6 = body.querySelector(".ekd-img-lb")!;
      assert.equal(lb6.querySelector(".lb-pos")?.textContent, "第 5 / 6 张");
      win.dispatchEvent(makeFakeEvt("keydown", { key: "ArrowRight" }));
      assert.equal(lb6.querySelector(".lb-pos")?.textContent, "第 6 / 6 张");
      win.dispatchEvent(makeFakeEvt("keydown", { key: "Escape" }));

      // Grow 6 -> 8 images
      currentItems = [
        ...currentItems,
        { index: 5, id: "call_d", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_7" }, { kind: "image", file_id: "f_8" }] },
      ];
      fakeNow += 6000;
      ctl.sync();
      await new Promise(r => setTimeout(r, 20));
      assert.equal(restored.children[4], fifthBtn, "5th button DOM reused on 6 -> 8 growth");
      assert.equal(fifthBtn.querySelector(".st-veil")?.textContent, "+4", "6 -> 8 updates veil to +4");

      // Shrink 8 -> 5 images
      currentItems = currentItems.slice(0, 2);
      fakeNow += 6000;
      ctl.sync();
      await new Promise(r => setTimeout(r, 20));
      assert.equal(restored.children[4], fifthBtn, "5th button DOM reused on 8 -> 5 shrink");
      assert.equal(fifthBtn.querySelector(".st-veil"), null, "8 -> 5 removes +N veil");
      assert.match(fifthBtn.getAttribute("aria-label") || "", /第 5 \/ 5 张/);
      fifthBtn.click();
      assert.equal(body.querySelector(".ekd-img-lb .lb-pos")?.textContent, "第 5 / 5 张");
      win.dispatchEvent(makeFakeEvt("keydown", { key: "Escape" }));
    } finally {
      Date.now = realNow;
    }
  } finally {
    ctl.dispose();
  }
});

test("inline strips rebind after a host repaint, coalesce actual row changes, and isolate tool controls", async () => {
  const { doc, body, win, pumpRaf } = makeEnv();
  const { chat, scroller } = mountChatShell(doc, body);
  const row = makeToolRow(doc, "call_1", 120);
  chat.append(row);
  const watchers = new Map<StubEl, (records: unknown[]) => void>();
  let scans = 0;
  const ctl = plugin.createContextImages({
    doc, win, pollMs: 100000,
    getSessionId: () => { scans++; return "s1"; },
    domObserver: {
      observe({ target }: { target: StubEl }, cb: (records: unknown[]) => void) {
        watchers.set(target, cb);
        return () => watchers.delete(target);
      },
    },
    callAction: async (action: string) => action === "sessions.contextMedia"
      ? fakePage([{ turnId: "t1", ordinal: 1, items: [{ index: 0, id: "call_1", type: "tool_call", name: "kimi-cu", media: [{ kind: "image", file_id: "f_1" }] }] }])
      : { mimeType: "image/jpeg", base64: "AAAA" },
  });
  try {
    ctl.start();
    await new Promise(r => setTimeout(r, 25));
    const strip = row.querySelector(".ekd-side-strip")!;
    const btn = strip.children[0]!;
    let toggles = 0;
    for (const type of ["click", "pointerdown", "pointerup", "mousedown", "mouseup", "dblclick", "keydown", "keyup"]) {
      row.addEventListener(type, () => { toggles++; });
      btn.dispatchEvent(makeFakeEvt(type, { key: "Enter" }));
    }
    assert.equal(toggles, 0);
    win.dispatchEvent(makeFakeEvt("keydown", { key: "Escape" }));
    const before = scans;
    const notify = watchers.get(chat)!;
    notify([{ type: "childList", addedNodes: [], removedNodes: [strip] }]);
    notify([{ type: "attributes", attributeName: "class", target: doc.createElement("span") }]);
    pumpRaf(3);
    assert.equal(scans, before);
    strip.remove();
    notify([{ type: "childList", addedNodes: [], removedNodes: [strip] }]);
    pumpRaf(2);
    assert.equal(strip.parentElement === row.querySelector(".tl-head"), true, "restore a detached strip before polling");
    assert.equal(scans, before + 1);
    const replacement = makeToolRow(doc, "call_1", 160);
    chat.replaceChildren(replacement);
    notify([{ type: "childList", addedNodes: [replacement], removedNodes: [row] }]);
    notify([{ type: "attributes", attributeName: "class", target: replacement }]);
    pumpRaf(8);
    assert.equal(scans, before + 2);
    assert.equal(row.querySelector(".ekd-side-strip"), null);
    assert.equal(replacement.querySelector(".tl-head .ekd-side-strip"), strip);
    const head = replacement.querySelector(".tl-head")!;
    head.setAttribute("role", "button");
    ctl.sync();
    assert.equal(strip.parentElement, replacement);
    assert.equal(head.querySelector("button"), null);
    scroller.remove();
    const next = mountChatShell(doc, body).chat;
    next.append(makeToolRow(doc, "call_1", 200));
    ctl.sync();
    assert.equal(watchers.has(chat), false);
    assert.equal(next.querySelector(".tl-head .ekd-side-strip"), strip);
    watchers.get(next)!([{ type: "attributes", attributeName: "data-turn-id", target: next }]);
    const finalScans = scans;
    ctl.dispose();
    pumpRaf();
    assert.equal(scans, finalScans);
    assert.equal(watchers.size, 0);
    assert.equal(body.querySelector(".ekd-side-strip"), null);
  } finally {
    ctl.dispose();
  }
});

test("scroll dismisses an active or pending hover without remeasuring row positions", async () => {
  const { doc, body, win, winListeners } = makeEnv();
  const { chat } = mountChatShell(doc, body);
  const row = makeToolRow(doc, "call_hover", 120);
  const details = doc.createElement("div");
  details.className = "tl-body";
  details.rect.height = 0;
  let measures = 0;
  details.getBoundingClientRect = () => { measures++; return details.rect; };
  row.append(details);
  chat.append(row);
  const ctl = plugin.createContextImages({
    doc, win, pollMs: 100000, getSessionId: () => "s1",
    callAction: async (action: string) => action === "sessions.contextMedia"
      ? fakePage([{ turnId: "t1", ordinal: 1, items: [{ index: 0, id: "call_hover", type: "tool_call", name: "Read", media: [{ kind: "image", file_id: "f_1" }] }] }])
      : { mimeType: "image/jpeg", base64: "AAAA" },
  });
  try {
    ctl.start();
    await new Promise(r => setTimeout(r, 25));
    const btn = row.querySelector(".st-thumb")!;
    btn.dispatchEvent(makeFakeEvt("mouseenter"));
    await new Promise(r => setTimeout(r, 260));
    const card = body.querySelector(".ekd-hover-card")!;
    assert.equal(card.style.display, "block");
    win.dispatchEvent(makeFakeEvt("scroll"));
    assert.equal(card.style.display, "none");
    btn.dispatchEvent(makeFakeEvt("mouseenter"));
    win.dispatchEvent(makeFakeEvt("scroll"));
    await new Promise(r => setTimeout(r, 260));
    assert.equal(card.style.display, "none");
    assert.equal(winListeners.get("scroll")?.length, 0);
    ctl.sync();
    ctl.sync();
    assert.equal(measures, 0, "closed native rows need no geometry checks");
    btn.dispatchEvent(makeFakeEvt("mouseenter"));
  } finally {
    ctl.dispose();
    assert.equal(winListeners.get("scroll")?.length || 0, 0);
  }
});

test("native Read / ReadMediaFile suppresses on open/aria-expanded, stays hidden during collapse, and restores cleanly even with 1px residual .tl-body", async () => {
  const { doc, body, win } = makeEnv();
  const { chat } = mountChatShell(doc, body);
  const row = makeToolRow(doc, "call_read", 120);
  const mediaRow = makeToolRow(doc, "call_media", 160);
  const nonNative = makeToolRow(doc, "call_kimi_cu", 200);
  chat.append(row, mediaRow, nonNative);

  const ctl = plugin.createContextImages({
    doc, win, getSessionId: () => "s1", pollMs: 100000,
    callAction: async (action: string) => action === "sessions.contextMedia"
      ? fakePage([{
        turnId: "t1", ordinal: 1,
        items: [
          { index: 0, id: "call_read", type: "tool_call", name: "Read", media: [{ kind: "image", file_id: "f_r" }] },
          { index: 1, id: "call_media", type: "tool_call", name: "ReadMediaFile", media: [{ kind: "image", file_id: "f_m" }] },
          { index: 2, id: "call_kimi_cu", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_k" }] },
        ],
      }])
      : { mimeType: "image/jpeg", base64: "AAAA" },
  });
  try {
    ctl.start();
    await new Promise(r => setTimeout(r, 25));
    assert.equal(ctl.stats().strips, 3);

    // Open Read via .open and ReadMediaFile via aria-expanded="true"
    row.classList.add("open");
    mediaRow.querySelector(".tl-head")!.setAttribute("aria-expanded", "true");
    ctl.sync();
    assert.equal(ctl.stats().strips, 1, "both Read and ReadMediaFile hidden; kimi-cu stays visible");

    // Start closing Read with 30px animated .tl-body
    row.classList.remove("open");
    const bodyEl = doc.createElement("div");
    bodyEl.className = "tl-body";
    bodyEl.rect = { left: 260, top: 142, right: 800, bottom: 172, width: 540, height: 30 };
    row.append(bodyEl);
    ctl.sync();
    assert.equal(ctl.stats().strips, 1, "still suppressed while collapse animation height > 2px");

    // Collapse finishes leaving a 1px border residual .tl-body
    bodyEl.rect = { left: 260, top: 142, right: 800, bottom: 143, width: 540, height: 1 };
    mediaRow.querySelector(".tl-head")!.setAttribute("aria-expanded", "false");
    ctl.sync();
    assert.equal(ctl.stats().strips, 3, "strips restore cleanly with 1px residual .tl-body");

    // Subsequent syncs must NOT re-arm closing suppression
    for (let i = 0; i < 5; i++) ctl.sync();
    assert.equal(ctl.stats().strips, 3, "no infinite 300ms suppression loop");
  } finally {
    ctl.dispose();
  }
});

test("session switch isolates same fileId caches, drops queued stale requests, closes lightbox, clears spare, and dispose revokes late full-image Blob URLs", async () => {
  const { doc, body, win } = makeEnv();
  const { chat } = mountChatShell(doc, body);
  for (let i = 0; i < 8; i++) {
    chat.append(makeToolRow(doc, `c_${i}`, 100 + i * 30));
  }

  let currentSid = "s1";
  const mediaCalls: Array<{ id: string; fileId: string; thumb: boolean }> = [];
  const pendingS1: Array<() => void> = [];
  let releaseLateFull!: () => void;
  const createdUrls: string[] = [];
  const revokedUrls: string[] = [];
  const origCreateObj = URL.createObjectURL;
  const origRevokeObj = URL.revokeObjectURL;
  let seqUrl = 0;
  URL.createObjectURL = () => { const u = `blob:test/${++seqUrl}`; createdUrls.push(u); return u; };
  URL.revokeObjectURL = (u: string) => { revokedUrls.push(u); };

  const ctl = plugin.createContextImages({
    doc, win, getSessionId: () => currentSid, pollMs: 100000,
    callAction: async (action: string, payload: Record<string, unknown>) => {
      if (action === "sessions.contextMedia") {
        const sid = String(payload.id);
        if (sid === "s1") {
          return fakePage([{
            turnId: "t1", ordinal: 1,
            items: Array.from({ length: 8 }, (_, i) => ({
              index: i, id: `c_${i}`, type: "tool_call", name: "mcp__kimi-cu__js",
              media: [{ kind: "image", file_id: i === 0 ? "f_shared" : `f_s1_${i}` }],
            })),
          }]);
        }
        return fakePage([{
          turnId: "t2", ordinal: 1,
          items: [{ index: 0, id: "c_0", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_shared" }] }],
        }]);
      }
      mediaCalls.push({ id: String(payload.id), fileId: String(payload.fileId), thumb: Boolean(payload.thumb) });
      if (payload.id === "s1" && payload.thumb === true && payload.fileId !== "f_shared") {
        await new Promise<void>(r => pendingS1.push(r));
      }
      if (payload.id === "s2" && payload.thumb === false) {
        await new Promise<void>(r => { releaseLateFull = r; });
      }
      return { mimeType: "image/png", base64: Buffer.from(`${payload.id}:${payload.fileId}`).toString("base64") };
    },
  });

  try {
    ctl.start();
    await new Promise(r => setTimeout(r, 25));
    const strip0 = chat.querySelectorAll(".ekd-side-strip").find(c => c.getAttribute("data-ekd-ctx-key") === "row:c_0")!;
    strip0.children[0]!.click();
    assert.ok(body.querySelector(".ekd-img-lb"), "lightbox opened in s1");

    // Switch to s2 while s1 has queued/in-flight media calls
    currentSid = "s2";
    ctl.sync();
    assert.equal(body.querySelector(".ekd-img-lb"), null, "lightbox closed on session switch");
    assert.equal(ctl.stats().spare, 0, "spare pool cleared on session switch");

    // Unblock s1 requests and let s2 settle
    while (pendingS1.length) pendingS1.shift()!();
    await new Promise(r => setTimeout(r, 35));

    // No s1-only fileId may ever be requested against s2
    assert.equal(
      mediaCalls.some(c => c.id === "s2" && c.fileId.startsWith("f_s1_")),
      false,
      "queued s1 fileIds must never fire with s2 sessionId",
    );
    const s2Strip = chat.querySelectorAll(".ekd-side-strip").find(c => c.getAttribute("data-ekd-ctx-key") === "row:c_0")!;
    assert.equal(
      s2Strip.children[0]!.querySelector("img")!.src,
      "data:image/png;base64," + Buffer.from("s2:f_shared").toString("base64"),
      "same fileId in s2 must not receive s1 cached thumbnail",
    );

    // Trigger full image load in s2, then dispose BEFORE it resolves -> zero leaked Blob URLs
    s2Strip.children[0]!.click();
    await new Promise(r => setTimeout(r, 10));
    ctl.dispose();
    releaseLateFull();
    await new Promise(r => setTimeout(r, 20));
    assert.deepEqual(new Set(revokedUrls), new Set(createdUrls), "every created Blob URL revoked even on late resolution after dispose");
  } finally {
    ctl.dispose();
    URL.createObjectURL = origCreateObj;
    URL.revokeObjectURL = origRevokeObj;
  }
});

test("failed thumbnail shows error badge while still opening original in lightbox, and inline data images allowlist safe rasters only", async () => {
  const { doc, body, win } = makeEnv();
  const { chat } = mountChatShell(doc, body);
  const rowFail = makeToolRow(doc, "call_fail", 120);
  const rowSvg = makeToolRow(doc, "call_svg", 160);
  const rowDup = makeToolRow(doc, "call_dup", 200);
  chat.append(rowFail, rowSvg, rowDup);

  const pngA = "data:image/png;base64,AAAA";
  const pngB = "data:image/png;base64,BBBB"; // same length as pngA!
  const svgEvil = "data:image/svg+xml;base64,PHN2Zy8+";

  const origCreateObj = URL.createObjectURL;
  const origRevokeObj = URL.revokeObjectURL;
  URL.createObjectURL = () => "blob:test/full-ok";
  URL.revokeObjectURL = () => {};

  const ctl = plugin.createContextImages({
    doc, win, getSessionId: () => "s1", pollMs: 100000,
    callAction: async (action: string, payload: Record<string, unknown>) => {
      if (action === "sessions.contextMedia") {
        return fakePage([{
          turnId: "t1", ordinal: 1,
          items: [
            { index: 0, id: "call_fail", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_fail" }] },
            { index: 1, id: "call_svg", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", url: svgEvil }] },
            { index: 2, id: "call_dup", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", url: pngA }, { kind: "image", url: pngB }] },
          ],
        }]);
      }
      if (payload.thumb === true) throw new Error("thumb-failed");
      return { mimeType: "image/png", base64: "AAAA" };
    },
  });
  try {
    ctl.start();
    await new Promise(r => setTimeout(r, 30));

    // SVG inline data URL rejected completely
    assert.equal(chat.querySelectorAll(".ekd-side-strip").some(c => c.getAttribute("data-ekd-ctx-key") === "row:call_svg"), false, "data:image/svg+xml must be rejected");

    // Two same-length raster data URLs preserved distinctly
    const dupStrip = chat.querySelectorAll(".ekd-side-strip").find(c => c.getAttribute("data-ekd-ctx-key") === "row:call_dup")!;
    assert.equal(dupStrip.children.length, 2, "two same-length raster data URLs keep distinct keys");
    assert.notEqual(dupStrip.children[0]!.getAttribute("data-item-key"), dupStrip.children[1]!.getAttribute("data-item-key"));

    // Failed thumb shows error badge & class, yet click still opens original full image
    const failStrip = chat.querySelectorAll(".ekd-side-strip").find(c => c.getAttribute("data-ekd-ctx-key") === "row:call_fail")!;
    const failBtn = failStrip.children[0]!;
    assert.equal(failBtn.getAttribute("data-thumb-failed"), "1");
    assert.ok(failBtn.classList.contains("is-error"));
    assert.equal(failBtn.querySelector(".st-err")?.textContent, "!");
    assert.match(failBtn.title || "", /缩略图加载失败/);

    failBtn.click();
    await new Promise(r => setTimeout(r, 20));
    const lbImg = body.querySelector(".ekd-img-lb .lb-img")!;
    assert.equal(lbImg.src, "blob:test/full-ok", "clicking failed thumbnail still loads original image in lightbox");
  } finally {
    ctl.dispose();
    URL.createObjectURL = origCreateObj;
    URL.revokeObjectURL = origRevokeObj;
  }
});

test("lightbox blocks out-of-order async overwrite, copyCur reports failure & closes bitmap, and saveCur uses real MIME extension", async () => {
  const { doc, body, win, clickedDownloads } = makeEnv();
  const { chat } = mountChatShell(doc, body);
  chat.append(makeToolRow(doc, "call_lb", 120));

  let resolveSlow!: (v: { mimeType: string; base64: string }) => void;
  let urlIdx = 0;
  const origCreateObj = URL.createObjectURL;
  const origRevokeObj = URL.revokeObjectURL;
  const origFetch = globalThis.fetch;
  const origCreateBitmap = (globalThis as Record<string, unknown>).createImageBitmap;
  const origCreateEl = doc.createElement.bind(doc);

  let bitmapClosed = false;
  URL.createObjectURL = () => `blob:test/img-${++urlIdx}`;
  URL.revokeObjectURL = () => {};
  (globalThis as Record<string, unknown>).fetch = async () => ({
    blob: async () => ({ type: "image/jpeg" }),
  });
  (globalThis as Record<string, unknown>).createImageBitmap = async () => ({
    width: 10,
    height: 10,
    close() { bitmapClosed = true; },
  });
  doc.createElement = (tag: string) => {
    const el = origCreateEl(tag) as StubEl & { width?: number; height?: number; getContext?: () => unknown; toBlob?: (cb: (b: unknown) => void) => void };
    if (tag === "canvas") {
      el.getContext = () => ({ drawImage() {} });
      el.toBlob = (cb: (b: unknown) => void) => cb(null); // force PNG conversion failure
    }
    return el;
  };

  const ctl = plugin.createContextImages({
    doc, win, getSessionId: () => "s1", pollMs: 100000,
    callAction: async (action: string, payload: Record<string, unknown>) => {
      if (action === "sessions.contextMedia") {
        return fakePage([{
          turnId: "t1", ordinal: 1,
          items: [{
            index: 0, id: "call_lb", type: "tool_call", name: "tool.v1/bad:name",
            media: [{ kind: "image", file_id: "f_slow" }, { kind: "image", file_id: "f_fast" }],
          }],
        }]);
      }
      if (payload.thumb === true) return { mimeType: "image/jpeg", base64: "AAAA" };
      if (payload.fileId === "f_slow") {
        return await new Promise(r => { resolveSlow = r; });
      }
      return { mimeType: "image/jpeg", base64: "BBBB" };
    },
  });

  try {
    ctl.start();
    await new Promise(r => setTimeout(r, 25));
    const strip = chat.querySelector(".ekd-side-strip")!;
    strip.children[0]!.click(); // starts f_slow (seq 1)
    await new Promise(r => setTimeout(r, 10));

    // Switch immediately to f_fast (seq 2)
    win.dispatchEvent(makeFakeEvt("keydown", { key: "ArrowRight" }));
    await new Promise(r => setTimeout(r, 15));
    const lbImg = body.querySelector(".ekd-img-lb .lb-img")!;
    const fastSrc = lbImg.src;
    assert.equal(fastSrc, "blob:test/img-1", "fast image displayed first");

    // Resolve slow image late -> must NOT overwrite fast image
    resolveSlow({ mimeType: "image/png", base64: "AAAA" });
    await new Promise(r => setTimeout(r, 20));
    assert.equal(lbImg.src, fastSrc, "stale slow image must not overwrite current lightbox image");
    assert.equal(body.querySelector(".ekd-img-lb .lb-pos")?.textContent, "第 2 / 2 张");

    // Copy with failed PNG conversion must show 复制失败 (never 已复制) and close ImageBitmap
    const copyBtn = body.querySelector('.ekd-img-lb [data-act="copy"]')!;
    copyBtn.click();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(bitmapClosed, true, "ImageBitmap.close() called on non-PNG copy");
    assert.equal(copyBtn.textContent, "复制失败", "null pngBlob must report failure, never 已复制");

    // Save JPEG uses .jpg extension and sanitized filename (not .png or .v1)
    const saveBtn = body.querySelector('.ekd-img-lb [data-act="save"]')!;
    saveBtn.click();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(clickedDownloads.length, 1);
    assert.equal(clickedDownloads[0]!.download, "tool.v1_bad_name.jpg");
  } finally {
    ctl.dispose();
    URL.createObjectURL = origCreateObj;
    URL.revokeObjectURL = origRevokeObj;
    globalThis.fetch = origFetch;
    (globalThis as Record<string, unknown>).createImageBitmap = origCreateBitmap;
  }
});

test("inline strips stay in flow without measuring or tracking scroll and respect modal, full-page and background state", async () => {
  const { doc, documentElement, body, win, winListeners, pumpRaf } = makeEnv();
  const { scroller, chat } = mountChatShell(doc, body);
  const rowBottom = makeToolRow(doc, "call_bottom", 735);
  const rowBuffer = makeToolRow(doc, "call_buffer", 980);
  const rowFar = makeToolRow(doc, "call_far", 3000);
  const rowMulti = makeToolRow(doc, "call_multi", 300, 260, 500);
  chat.append(rowBottom, rowBuffer, rowFar, rowMulti);
  let measures = 0;
  for (const node of [scroller, chat, ...chat.querySelectorAll("*")]) {
    node.getBoundingClientRect = () => { measures++; return node.rect; };
  }

  let contextCalls = 0;
  const ctl = plugin.createContextImages({
    doc, win, getSessionId: () => "s1", pollMs: 30,
    callAction: async (action: string) => {
      if (action === "sessions.contextMedia") {
        contextCalls++;
        return fakePage([{
          turnId: "t1", ordinal: 1,
          items: [
            { index: 0, id: "call_bottom", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_b" }] },
            { index: 1, id: "call_buffer", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_buf" }] },
            { index: 2, id: "call_far", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_far" }] },
            { index: 3, id: "call_multi", type: "tool_call", name: "mcp__kimi-cu__js", media: [
              { kind: "image", file_id: "f_m1" }, { kind: "image", file_id: "f_m2" },
              { kind: "image", file_id: "f_m3" }, { kind: "image", file_id: "f_m4" }, { kind: "image", file_id: "f_m5" },
            ] },
          ],
        }]);
      }
      return { mimeType: "image/jpeg", base64: "AAAA" };
    },
  });

  try {
    ctl.start();
    await new Promise(r => setTimeout(r, 25));
    const stripOf = (k: string) => chat.querySelectorAll(".ekd-side-strip").find(c => c.getAttribute("data-ekd-ctx-key") === k)!;

    for (const row of [rowBottom, rowBuffer, rowFar, rowMulti]) {
      const strip = stripOf("row:" + row.getAttribute("data-block-key"));
      assert.equal(strip.parentElement, row.querySelector(".tl-head"));
      assert.deepEqual(strip.style, {});
    }
    assert.equal(stripOf("row:call_multi").children.length, 5);
    for (const type of ["scroll", "resize"]) {
      assert.equal(winListeners.get(type)?.length || 0, 0);
      win.dispatchEvent(makeFakeEvt(type));
    }
    rowMulti.querySelector(".tl-head")!.click();
    pumpRaf(10);
    ctl.sync();
    assert.equal(measures, 0);
    const visibility = () => chat.querySelectorAll(".ekd-side-strip").map(el => el.style.visibility);

    const dlg = doc.createElement("dialog");
    dlg.setAttribute("open", "");
    dlg.rect = { left: 100, top: 100, right: 600, bottom: 500, width: 500, height: 400 };
    body.append(dlg);
    ctl.sync();
    assert.deepEqual(visibility(), Array(4).fill("hidden"), "<dialog open> hides side strips");
    assert.equal(ctl.stats().modalOpen, true);
    dlg.remove();
    ctl.sync();
    assert.deepEqual(visibility(), Array(4).fill(""), "removing <dialog open> restores side strips");

    documentElement.setAttribute("data-ekdp-main-page", "1");
    ctl.sync();
    assert.deepEqual(visibility(), Array(4).fill("hidden"), "plugin main-area page hides side strips");
    documentElement.removeAttribute("data-ekdp-main-page");
    ctl.sync();
    assert.deepEqual(visibility(), Array(4).fill(""), "leaving main-area page restores side strips");

    // Background pause: when doc.hidden is true, poll timer must not scan/poll
    doc.hidden = true;
    doc.visibilityState = "hidden";
    const callsBeforeHidden = contextCalls;
    await new Promise(r => setTimeout(r, 80));
    assert.equal(contextCalls, callsBeforeHidden, "background tab pauses polling");

    // CSS contract: .ekd-ctx-float-root has NO z-index trap; .ekd-img-lb z-index > 9550
    const builtBundle = readFileSync(resolve("../plugins/context-images/renderer.js"), "utf8");
    assert.doesNotMatch(builtBundle, /ekd-ctx-layer|positionAll|trackFrame/);
    assert.match(builtBundle, /\.ekd-ctx-float-root\{display:contents/, "a fixed wrapper would trap the lightbox even with auto z-index");
    assert.match(builtBundle, /\.ekd-img-lb\{[^}]*z-index:9560/, "lightbox z-index sits above host modals");
  } finally {
    ctl.dispose();
  }
});

test("msg_ synthetic data-turn-id fallback binds unique unclaimed turn only when all pages loaded, refuses ties/unloaded, and fast s1->s2->s1 rejects stale fetchPages", async () => {
  const { doc, body, win } = makeEnv();
  const { chat } = mountChatShell(doc, body);

  // Two blocks with synthetic msg_* ids (not present anywhere in KAP turns/items):
  // blUnique has unique shape [activity-run-0, text-3];
  // blTieA & blTieB both have [activity-run-0, text-1] matching two tied turns -> MUST NOT cross-guess.
  const blUnique = doc.createElement("div");
  blUnique.className = "block-list";
  blUnique.setAttribute("data-turn-id", "msg_synth_unique");
  const gU = makeActivityGroup(doc, "activity-run-0", 120);
  const tU = doc.createElement("div");
  tU.className = "history-row";
  tU.setAttribute("data-history-key", "text-3");
  blUnique.append(gU.groupRow, tU);

  const blTieA = doc.createElement("div");
  blTieA.className = "block-list";
  blTieA.setAttribute("data-turn-id", "msg_synth_tie_a");
  const gTA = makeActivityGroup(doc, "activity-run-0", 200);
  const tTA = doc.createElement("div");
  tTA.className = "history-row";
  tTA.setAttribute("data-history-key", "text-1");
  blTieA.append(gTA.groupRow, tTA);

  const blTieB = doc.createElement("div");
  blTieB.className = "block-list";
  blTieB.setAttribute("data-turn-id", "msg_synth_tie_b");
  const gTB = makeActivityGroup(doc, "activity-run-0", 280);
  const tTB = doc.createElement("div");
  tTB.className = "history-row";
  tTB.setAttribute("data-history-key", "text-1");
  blTieB.append(gTB.groupRow, tTB);

  chat.append(blUnique, blTieA, blTieB);

  let currentSid = "s1";
  let resolveStaleS1!: (v: unknown) => void;
  let s1FetchCount = 0;

  const ctl = plugin.createContextImages({
    doc, win, getSessionId: () => currentSid, pollMs: 100000,
    callAction: async (action: string, payload: Record<string, unknown>) => {
      if (action === "sessions.contextMedia") {
        if (payload.id === "s1") {
          s1FetchCount++;
          if (s1FetchCount === 1) {
            return await new Promise(r => { resolveStaleS1 = r; });
          }
          return fakePage([
            {
              turnId: "uuid-unique", ordinal: 1,
              items: [
                { index: 0, id: "cu0", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_u" }] },
                { index: 3, id: "tu3", type: "assistant_message" },
              ],
            },
            {
              turnId: "uuid-tie-1", ordinal: 2,
              items: [
                { index: 0, id: "ct1", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_t1" }] },
                { index: 1, id: "tt1", type: "assistant_message" },
              ],
            },
            {
              turnId: "uuid-tie-2", ordinal: 3,
              items: [
                { index: 0, id: "ct2", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_t2" }] },
                { index: 1, id: "tt2", type: "assistant_message" },
              ],
            },
          ], false, 1);
        }
        return fakePage([], false, null);
      }
      return { mimeType: "image/jpeg", base64: "AAAA" };
    },
  });

  try {
    // Start in s1 (fetch #1 hangs), switch s1 -> s2 -> s1 (fetch #2 returns real data), then resolve stale #1 with poison data!
    ctl.start();
    await new Promise(r => setTimeout(r, 10));
    currentSid = "s2";
    ctl.sync();
    currentSid = "s1";
    ctl.sync();
    await new Promise(r => setTimeout(r, 25));

    // Resolve stale first s1 fetch with bogus turn -> must be ignored by sessionEpoch guard
    resolveStaleS1(fakePage([
      { turnId: "stale-poison", ordinal: 99, items: [{ index: 0, id: "cp", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_poison" }] }] },
    ], true, 99));
    await new Promise(r => setTimeout(r, 20));
    ctl.sync();

    const keys = chat.querySelectorAll(".ekd-side-strip").map(c => c.getAttribute("data-ekd-ctx-key"));
    assert.deepEqual(keys, ["ar:uuid-unique:activity-run-0"], "unique msg_ fallback matched; tied turns refused; stale epoch ignored");
    assert.equal(ctl.stats().turns, 3, "stale poison turn was never ingested");
  } finally {
    ctl.dispose();
  }
});

test("fallback MutationObserver ignores self-managed mutations and unrelated animations do not trigger modal scan storm", async () => {
  const { doc, body, win } = makeEnv();
  const { chat } = mountChatShell(doc, body);
  chat.append(makeToolRow(doc, "call_1", 120));

  let observerCb: ((records: unknown[]) => void) | null = null;
  class FakeMO {
    constructor(cb: (records: unknown[]) => void) { observerCb = cb; }
    observe() {}
    disconnect() { observerCb = null; }
  }
  (win as Record<string, unknown>).MutationObserver = FakeMO;

  const origQueryAll = doc.querySelectorAll.bind(doc);
  let modalQueryCount = 0;
  doc.querySelectorAll = (sel: string) => {
    if (sel.includes(".ui-dialog__overlay")) modalQueryCount++;
    return origQueryAll(sel);
  };

  const ctl = plugin.createContextImages({
    doc, win, getSessionId: () => "s1", pollMs: 100000,
    callAction: async (action: string) => action === "sessions.contextMedia"
      ? fakePage([{ turnId: "t1", ordinal: 1, items: [{ index: 0, id: "call_1", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_1" }] }] }])
      : { mimeType: "image/jpeg", base64: "AAAA" },
  });

  try {
    ctl.start();
    await new Promise(r => setTimeout(r, 25));
    const beforeCount = modalQueryCount;

    // 1) Self-managed node mutation on body must be ignored by fallback observer
    const selfNode = doc.createElement("div");
    selfNode.setAttribute("data-ekdp-managed", "true");
    observerCb!([{ addedNodes: [selfNode], removedNodes: [] }]);

    // 2) Unrelated animation outside chat/modals must NOT schedule modal scan
    const spinner = doc.createElement("div");
    spinner.className = "sidebar-spinner";
    body.append(spinner);
    spinner.dispatchEvent(makeFakeEvt("animationstart", { target: spinner }));
    spinner.dispatchEvent(makeFakeEvt("transitionend", { target: spinner }));

    await new Promise(r => setTimeout(r, 90));
    assert.equal(modalQueryCount, beforeCount, "neither self-managed mutations nor unrelated animations triggered modal scans");

    // 3) Unmanaged external modal node on body DOES trigger modal check
    const extModal = doc.createElement("div");
    extModal.className = "ui-dialog__overlay";
    extModal.rect = { left: 0, top: 0, right: 1200, bottom: 800, width: 1200, height: 800 };
    body.append(extModal);
    observerCb!([{ addedNodes: [extModal], removedNodes: [] }]);
    await new Promise(r => setTimeout(r, 90));
    assert.ok(modalQueryCount > beforeCount, "external unmanaged body mutation triggers modal check");
    assert.equal(ctl.stats().modalOpen, true, "external modal hides strips");
  } finally {
    ctl.dispose();
  }
});

test("incremental page diff updates same-count replacements (file_id, tool name, item id, same-length inline data), cleans stale base/removed entries, updates turnBaseMap, and protects older pages", async () => {
  const { doc, body, win } = makeEnv();
  const { chat } = mountChatShell(doc, body);

  const blOld = doc.createElement("div");
  blOld.className = "block-list";
  blOld.setAttribute("data-turn-id", "t_old");
  const gOld = makeActivityGroup(doc, "activity-run-0", 100);
  blOld.append(gOld.groupRow);

  const blAged = doc.createElement("div");
  blAged.className = "block-list";
  blAged.setAttribute("data-turn-id", "t_aged");
  const gAged = makeActivityGroup(doc, "activity-run-0", 140);
  blAged.append(gAged.groupRow);

  // Uses base turnId without ":0" suffix to verify turnBaseMap updates in place
  const blLatest = doc.createElement("div");
  blLatest.className = "block-list";
  blLatest.setAttribute("data-turn-id", "uuid-latest");
  const gLatest = makeActivityGroup(doc, "activity-run-0", 180);
  blLatest.append(gLatest.groupRow);

  // Standalone rows: call_a resolves via __ base key; call_b__1 appears after id change; call_inline tests same-length data URL; call_regen tests removal
  const rowOldBase = makeToolRow(doc, "call_a", 240);
  const rowRenamed = makeToolRow(doc, "call_b__1", 280);
  const rowInline = makeToolRow(doc, "call_inline", 320);
  const rowRegen = makeToolRow(doc, "call_regen", 360);
  chat.append(blOld, blAged, blLatest, rowOldBase, rowRenamed, rowInline, rowRegen);

  // Same-length >5KB inline PNGs differing only in middle bytes
  const head = "A".repeat(2500);
  const tail = "Z".repeat(2500);
  const inlineA = "data:image/png;base64," + head + "BBBB" + tail;
  const inlineB = "data:image/png;base64," + head + "BCBB" + tail;
  assert.equal(inlineA.length, inlineB.length);

  let phase = 1;
  const ctl = plugin.createContextImages({
    doc, win, getSessionId: () => "s1", pollMs: 100000,
    callAction: async (action: string, payload: Record<string, unknown>) => {
      if (action === "sessions.contextMedia") {
        if (payload.before === 9) {
          return fakePage([
            { turnId: "t_old", ordinal: 5, items: [{ index: 0, id: "c_old", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_old" }] }] },
          ], false, null);
        }
        if (phase === 1) {
          return fakePage([
            { turnId: "t_aged", ordinal: 9, items: [{ index: 0, id: "c_aged", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_aged" }] }] },
            {
              turnId: "uuid-latest:0", ordinal: 10,
              items: [
                { index: 0, id: "call_a__1", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_v1" }] },
                { index: 1, id: "call_inline", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", url: inlineA }] },
              ],
            },
            { turnId: "t_regen_old", ordinal: 11, items: [{ index: 0, id: "call_regen", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_regen" }] }] },
          ], true, 9);
        }
        // Phase 2: exact same turn count (3), item count (4), media count (3), but:
        // - t_aged (ordinal 9) aged out below minLatestOrdinal (10) while hasMore=true -> must stay protected!
        // - uuid-latest:0 updated in place: call_a__1 -> call_b__1, name -> Read, file_id f_v1 -> f_v2, inlineA -> same-length inlineB
        // - t_regen_old (ordinal 11) replaced by t_regen_new with call_regen media removed
        // - t_new (ordinal 12) added
        return fakePage([
          {
            turnId: "uuid-latest:0", ordinal: 10,
            items: [
              { index: 0, id: "call_b__1", type: "tool_call", name: "Read", media: [{ kind: "image", file_id: "f_v2" }] },
              { index: 1, id: "call_inline", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", url: inlineB }] },
            ],
          },
          { turnId: "t_regen_new", ordinal: 11, items: [{ index: 0, id: "call_regen", type: "tool_call", name: "mcp__kimi-cu__js", media: [] }] },
          { turnId: "t_new", ordinal: 12, items: [{ index: 0, id: "c_new", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_new" }] }] },
        ], true, 10);
      }
      return { mimeType: "image/jpeg", base64: Buffer.from(String(payload.fileId)).toString("base64") };
    },
  });

  const realNow = Date.now;
  let fakeNow = realNow();
  Date.now = () => fakeNow;
  try {
    ctl.start();
    await new Promise(r => setTimeout(r, 35));
    const stripOf = (k: string) => chat.querySelectorAll(".ekd-side-strip").find(c => c.getAttribute("data-ekd-ctx-key") === k);

    // Phase 1 baseline checks
    assert.ok(stripOf("ar:t_old:activity-run-0"), "older page turn rendered");
    assert.ok(stripOf("ar:t_aged:activity-run-0"), "ordinal 9 turn rendered");
    assert.ok(stripOf("row:call_a"), "base key call_a resolves from call_a__1");
    assert.equal(stripOf("row:call_a")!.children[0]!.getAttribute("data-item-key"), "f:f_v1");
    assert.ok(stripOf("row:call_regen"), "initial call_regen rendered");

    const inlineStrip1 = stripOf("row:call_inline")!;
    const inlineKey1 = inlineStrip1.children[0]!.getAttribute("data-item-key") || "";
    assert.equal(inlineStrip1.children[0]!.querySelector("img")!.src, inlineA);
    assert.equal(inlineKey1.includes("data:image/"), false, "data-item-key must not embed raw inline data URL");
    assert.ok(inlineKey1.length < 120, "data-item-key must remain compact");

    // Advance past REFRESH_MIN_MS and trigger refreshLatest with phase 2 same-count replacements
    phase = 2;
    fakeNow += 6000;
    ctl.sync();
    await new Promise(r => setTimeout(r, 35));

    // 1) Stale __ base key call_a cleaned; renamed call_b__1 picked up with replaced file_id f_v2
    assert.equal(stripOf("row:call_a"), undefined, "stale __ base key call_a must be cleaned from itemMap");
    assert.ok(stripOf("row:call_b__1"), "renamed tool call_b__1 rendered");
    assert.equal(stripOf("row:call_b__1")!.children[0]!.getAttribute("data-item-key"), "f:f_v2");
    assert.equal(
      stripOf("row:call_b__1")!.children[0]!.querySelector("img")!.src,
      "data:image/jpeg;base64," + Buffer.from("f_v2").toString("base64"),
    );

    // 2) Changed tool name (mcp__kimi-cu__js -> Read) takes effect immediately on open
    rowRenamed.classList.add("open");
    ctl.sync();
    assert.equal(stripOf("row:call_b__1"), undefined, "tool name updated to native Read suppresses when open");
    rowRenamed.classList.remove("open");
    ctl.sync();
    assert.ok(stripOf("row:call_b__1"), "restores when closed");

    // 3) Same-length inline image updated cleanly without embedding raw URL in data-item-key
    const inlineStrip2 = stripOf("row:call_inline")!;
    const inlineKey2 = inlineStrip2.children[0]!.getAttribute("data-item-key") || "";
    assert.equal(inlineStrip2.children[0]!.querySelector("img")!.src, inlineB);
    assert.notEqual(inlineKey2, inlineKey1, "same-length inline image change produces a new revision");
    assert.equal(inlineKey2.includes("data:image/"), false, "updated data-item-key stays compact without raw URL");

    // 4) turnBaseMap updated in place so base data-turn-id="uuid-latest" reflects new f_v2 & inlineB
    const latestGroup = stripOf("ar:uuid-latest:0:activity-run-0")!;
    assert.equal(latestGroup.children[0]!.getAttribute("data-item-key"), "f:f_v2");
    assert.equal(latestGroup.children[1]!.querySelector("img")!.src, inlineB);

    // 5) Removed media/turn cleaned up
    assert.equal(stripOf("row:call_regen"), undefined, "removed media from regenerated turn disappears");

    // 6) Older loaded page (ordinal 5) AND aged-out turn (ordinal 9 < 10) remain protected!
    assert.ok(stripOf("ar:t_old:activity-run-0"), "older loaded page remains intact after refreshLatest");
    assert.ok(stripOf("ar:t_aged:activity-run-0"), "aged-out turn below minLatestOrdinal remains protected while hasMore=true");
  } finally {
    Date.now = realNow;
    ctl.dispose();
  }
});

test("fast A->B->A isolates inflight thumb/full rejections by epoch, and page fetch mutex prevents duplicate reads while retrying initial failure for nextBefore", async () => {
  const { doc, body, win } = makeEnv();
  const { chat } = mountChatShell(doc, body);
  chat.append(makeToolRow(doc, "call_shared", 120));
  chat.append(makeToolRow(doc, "call_p1", 160));
  chat.append(makeToolRow(doc, "call_p2", 200));

  let currentSid = "sA";
  let rejectThumbEpoch1!: (e: Error) => void;
  let rejectFullEpoch1!: (e: Error) => void;
  let resolveThumbEpoch3!: (v: { mimeType: string; base64: string }) => void;
  let resolveFullEpoch3!: (v: { mimeType: string; base64: string }) => void;
  let sAThumbCalls = 0;
  let sAFullCalls = 0;

  let sCInitAttempts = 0;
  let sCPage2Calls = 0;
  let resolveSCPage2!: (v: unknown) => void;

  const origCreateObj = URL.createObjectURL;
  const origRevokeObj = URL.revokeObjectURL;
  let urlSeq = 0;
  URL.createObjectURL = () => `blob:test/epoch-${++urlSeq}`;
  URL.revokeObjectURL = () => {};

  const ctl = plugin.createContextImages({
    doc, win, getSessionId: () => currentSid, pollMs: 100000,
    callAction: async (action: string, payload: Record<string, unknown>) => {
      if (action === "sessions.contextMedia") {
        if (payload.id === "sA") {
          return fakePage([{
            turnId: "tA", ordinal: 1,
            items: [{ index: 0, id: "call_shared", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_shared" }] }],
          }], false, null);
        }
        if (payload.id === "sB") {
          return fakePage([], false, null);
        }
        if (payload.id === "sC") {
          if (payload.before === 30) {
            sCPage2Calls++;
            return await new Promise(r => { resolveSCPage2 = r; });
          }
          sCInitAttempts++;
          if (sCInitAttempts === 1) throw new Error("transient-init-error");
          return fakePage([{
            turnId: "tC1", ordinal: 30,
            items: [{ index: 0, id: "call_p1", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_p1" }] }],
          }], true, 30);
        }
      }
      if (payload.id === "sA" && payload.fileId === "f_shared") {
        if (payload.thumb === true) {
          sAThumbCalls++;
          if (sAThumbCalls === 1) return await new Promise((_, rej) => { rejectThumbEpoch1 = rej; });
          return await new Promise(res => { resolveThumbEpoch3 = res; });
        }
        sAFullCalls++;
        if (sAFullCalls === 1) return await new Promise((_, rej) => { rejectFullEpoch1 = rej; });
        return await new Promise(res => { resolveFullEpoch3 = res; });
      }
      return { mimeType: "image/jpeg", base64: "AAAA" };
    },
  });

  const realNow = Date.now;
  let fakeNow = realNow();
  Date.now = () => fakeNow;
  try {
    // Part A: fast A -> B -> A with epoch 1 inflight thumb + full rejecting late
    ctl.start();
    await new Promise(r => setTimeout(r, 20));
    const stripEpoch1 = chat.querySelectorAll(".ekd-side-strip").find(c => c.getAttribute("data-ekd-ctx-key") === "row:call_shared")!;
    stripEpoch1.children[0]!.click(); // starts epoch 1 full request
    await new Promise(r => setTimeout(r, 15));
    assert.equal(sAThumbCalls, 1);
    assert.equal(sAFullCalls, 1);

    // Rapid switch sA -> sB -> sA (epoch 1 -> 2 -> 3)
    currentSid = "sB";
    ctl.sync();
    currentSid = "sA";
    ctl.sync();
    await new Promise(r => setTimeout(r, 20));

    const stripEpoch3 = chat.querySelectorAll(".ekd-side-strip").find(c => c.getAttribute("data-ekd-ctx-key") === "row:call_shared")!;
    stripEpoch3.children[0]!.click(); // starts epoch 3 full request
    await new Promise(r => setTimeout(r, 15));
    assert.equal(sAThumbCalls, 2, "epoch 3 thumb must not share epoch 1 inflight");
    assert.equal(sAFullCalls, 2, "epoch 3 full must not share epoch 1 inflight");

    // Late rejections from epoch 1 arrive BEFORE epoch 3 resolves
    rejectThumbEpoch1(new Error("late-epoch1-thumb-fail"));
    rejectFullEpoch1(new Error("late-epoch1-full-fail"));
    await new Promise(r => setTimeout(r, 20));

    // Resolve epoch 3 cleanly
    resolveThumbEpoch3({ mimeType: "image/jpeg", base64: Buffer.from("epoch3-thumb").toString("base64") });
    resolveFullEpoch3({ mimeType: "image/png", base64: Buffer.from("epoch3-full").toString("base64") });
    await new Promise(r => setTimeout(r, 25));

    const btn3 = stripEpoch3.children[0]!;
    assert.notEqual(btn3.getAttribute("data-thumb-failed"), "1", "late epoch 1 thumb rejection must not poison epoch 3");
    assert.equal(btn3.querySelector("img")!.src, "data:image/jpeg;base64," + Buffer.from("epoch3-thumb").toString("base64"));
    const lbImg = body.querySelector(".ekd-img-lb .lb-img")!;
    assert.equal(lbImg.src, "blob:test/epoch-1", "late epoch 1 full rejection must not kill epoch 3 lightbox");

    // Part B: initial fetchPages failure retries and obtains nextBefore; mutex prevents duplicate before:30 read
    currentSid = "sC";
    ctl.sync();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(sCInitAttempts, 1, "initial attempt fired and failed");
    assert.equal(sCPage2Calls, 0);

    // Within cooldown: must not retry immediately
    fakeNow += 500;
    ctl.sync();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(sCInitAttempts, 1, "cooldown prevents immediate retry storm");

    // After INIT_RETRY_MS: retries page 1, captures nextBefore=30, enters page 2 (hangs on resolveSCPage2)
    fakeNow += 1500;
    ctl.sync();
    await new Promise(r => setTimeout(r, 25));
    assert.equal(sCInitAttempts, 2, "initial load retried cleanly after cooldown");
    assert.equal(sCPage2Calls, 1, "captured nextBefore=30 and started page 2");

    // While page 2 is still in-flight, multiple sync() calls with missingVisible row call_p2 must NOT fire concurrent before:30
    ctl.sync();
    ctl.sync();
    ctl.sync();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(sCPage2Calls, 1, "loadingPage mutex prevents duplicate concurrent reads of page 2");

    // Resolve page 2 -> call_p2 strip renders
    resolveSCPage2(fakePage([{
      turnId: "tC2", ordinal: 29,
      items: [{ index: 0, id: "call_p2", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_p2" }] }],
    }], false, null));
    await new Promise(r => setTimeout(r, 25));
    assert.ok(chat.querySelectorAll(".ekd-side-strip").find(c => c.getAttribute("data-ekd-ctx-key") === "row:call_p2"), "page 2 turn rendered after mutex completes");
  } finally {
    Date.now = realNow;
    ctl.dispose();
    URL.createObjectURL = origCreateObj;
    URL.revokeObjectURL = origRevokeObj;
  }
});

test("loadFull prefers Uint8Array.fromBase64 with atob fallback, enforces byte-budgeted LRU eviction, and protects active lightbox image from late requests", async () => {
  const { doc, body, win } = makeEnv();
  const { chat } = mountChatShell(doc, body);
  chat.append(makeToolRow(doc, "call_cache", 120));

  const b64_60 = (ch: string) => Buffer.alloc(60, ch).toString("base64");
  const b64_150 = Buffer.alloc(150, "H").toString("base64");

  const createdUrls: string[] = [];
  const revokedUrls: string[] = [];
  let urlSeq = 0;
  const origCreateObj = URL.createObjectURL;
  const origRevokeObj = URL.revokeObjectURL;
  URL.createObjectURL = () => { const u = `blob:test/lru-${++urlSeq}`; createdUrls.push(u); return u; };
  URL.revokeObjectURL = (u: string) => { revokedUrls.push(u); };

  const u8Ctor = Uint8Array as unknown as { fromBase64?: (s: string) => Uint8Array };
  const origFromBase64 = u8Ctor.fromBase64;
  let fromBase64Calls = 0;
  u8Ctor.fromBase64 = (s: string) => {
    fromBase64Calls++;
    return new Uint8Array(Buffer.from(s, "base64"));
  };

  let deferF1 = false;
  let resolveDeferredF1: ((v: { mimeType: string; base64: string }) => void) | null = null;

  const ctl = plugin.createContextImages({
    doc, win, getSessionId: () => "s1", pollMs: 100000,
    fullCacheMaxEntries: 24,
    fullCacheMaxBytes: 100, // 60 + 60 = 120 > 100 forces byte-budget eviction well below 24 entries
    callAction: async (action: string, payload: Record<string, unknown>) => {
      if (action === "sessions.contextMedia") {
        return fakePage([{
          turnId: "t1", ordinal: 1,
          items: [{
            index: 0, id: "call_cache", type: "tool_call", name: "mcp__kimi-cu__js",
            media: [
              { kind: "image", file_id: "f_1" },
              { kind: "image", file_id: "f_2" },
              { kind: "image", file_id: "f_3" },
              { kind: "image", file_id: "f_huge" },
            ],
          }],
        }], false, null);
      }
      if (payload.thumb === true) return { mimeType: "image/jpeg", base64: "AAAA" };
      if (payload.fileId === "f_1") {
        if (deferF1) return await new Promise(r => { resolveDeferredF1 = r; });
        return { mimeType: "image/png", base64: b64_60("1") };
      }
      if (payload.fileId === "f_2") return { mimeType: "image/png", base64: b64_60("2") };
      if (payload.fileId === "f_3") return { mimeType: "image/png", base64: b64_60("3") };
      return { mimeType: "image/png", base64: b64_150 };
    },
  });

  try {
    ctl.start();
    await new Promise(r => setTimeout(r, 25));
    const strip = chat.querySelector(".ekd-side-strip")!;

    // 1) Prefers Uint8Array.fromBase64 when available
    strip.children[0]!.click(); // f_1 (60B) -> blob:test/lru-1
    await new Promise(r => setTimeout(r, 20));
    assert.equal(fromBase64Calls, 1, "Uint8Array.fromBase64 called when supported");
    assert.equal(body.querySelector(".ekd-img-lb .lb-img")!.src, "blob:test/lru-1");

    // 2) Fallback to atob when Uint8Array.fromBase64 is unavailable + byte-budget LRU evicts f_1 (60+60 > 100)
    delete u8Ctor.fromBase64;
    win.dispatchEvent(makeFakeEvt("keydown", { key: "ArrowRight" })); // f_2 (60B) -> blob:test/lru-2
    await new Promise(r => setTimeout(r, 20));
    assert.equal(fromBase64Calls, 1, "fallback decoded without Uint8Array.fromBase64");
    assert.equal(body.querySelector(".ekd-img-lb .lb-img")!.src, "blob:test/lru-2");
    assert.ok(revokedUrls.includes("blob:test/lru-1"), "byte-budget LRU evicted oldest 60B entry when total exceeded 100B");
    assert.equal(revokedUrls.includes("blob:test/lru-2"), false, "active lightbox image stays valid");
    win.dispatchEvent(makeFakeEvt("keydown", { key: "Escape" }));

    // 3) Late/expired lightbox request (f_1) resolving after switching to f_3 must NOT decode/create/evict active f_3
    deferF1 = true;
    strip.children[0]!.click(); // f_1 starts & hangs
    await new Promise(r => setTimeout(r, 15));
    win.dispatchEvent(makeFakeEvt("keydown", { key: "ArrowRight" })); // f_2
    win.dispatchEvent(makeFakeEvt("keydown", { key: "ArrowRight" })); // f_3 (60B) -> blob:test/lru-3
    await new Promise(r => setTimeout(r, 20));
    const activeSrc = body.querySelector(".ekd-img-lb .lb-img")!.src;
    assert.equal(activeSrc, "blob:test/lru-3");
    const createdBeforeLate = createdUrls.length;

    // Resolve stale f_1 now -> aborted via anyWanted() before creating Blob URL or touching active f_3
    resolveDeferredF1!({ mimeType: "image/png", base64: b64_60("1") });
    await new Promise(r => setTimeout(r, 20));
    assert.equal(createdUrls.length, createdBeforeLate, "abandoned lightbox request must not allocate Blob URL or evict cache");
    assert.equal(revokedUrls.includes(activeSrc), false, "active lightbox image must never be revoked by stale request");

    // 4) Even if an earlier slide's save action keeps f_1 alive while user switches to f_3, active f_3 is STILL protected until lightbox closes!
    win.dispatchEvent(makeFakeEvt("keydown", { key: "Escape" }));
    resolveDeferredF1 = null;
    strip.children[0]!.click(); // f_1 hangs again
    await new Promise(r => setTimeout(r, 10));
    body.querySelector('.ekd-img-lb [data-act="save"]')!.click(); // keeps f_1 wanted via saveCur
    win.dispatchEvent(makeFakeEvt("keydown", { key: "ArrowRight" })); // f_2
    win.dispatchEvent(makeFakeEvt("keydown", { key: "ArrowRight" })); // f_3 (cached as activeSrc)
    await new Promise(r => setTimeout(r, 15));
    assert.equal(body.querySelector(".ekd-img-lb .lb-img")!.src, activeSrc);

    resolveDeferredF1!({ mimeType: "image/png", base64: b64_60("1") });
    await new Promise(r => setTimeout(r, 25));
    assert.equal(revokedUrls.includes(activeSrc), false, "activeLbCacheKey protects displayed image even when over byte budget");

    // Closing lightbox immediately reclaims over-budget entry
    win.dispatchEvent(makeFakeEvt("keydown", { key: "Escape" }));
    assert.ok(revokedUrls.includes(activeSrc), "closing lightbox evicts over-budget LRU entry");

    // 5) Oversized single image (> fullCacheMaxBytes) renders as ephemeral URL and revokes on close
    strip.children[3]!.click(); // f_huge (150B > 100B)
    await new Promise(r => setTimeout(r, 20));
    const hugeSrc = body.querySelector(".ekd-img-lb .lb-img")!.src;
    assert.ok(hugeSrc.startsWith("blob:test/lru-"), "oversized image still displays in lightbox");
    assert.equal(revokedUrls.includes(hugeSrc), false);
    win.dispatchEvent(makeFakeEvt("keydown", { key: "Escape" }));
    assert.ok(revokedUrls.includes(hugeSrc), "ephemeral URL revoked immediately on lightbox close");
  } finally {
    ctl.dispose();
    if (origFromBase64 === undefined) delete u8Ctor.fromBase64;
    else u8Ctor.fromBase64 = origFromBase64;
    URL.createObjectURL = origCreateObj;
    URL.revokeObjectURL = origRevokeObj;
  }
});

test("fallback derives origin past leading user_message, unwrapped .activity-run honors sibling boundary, and multi-assistant turn avoids key collision & range bleed", async () => {
  const { doc, body, win } = makeEnv();
  const { chat } = mountChatShell(doc, body);

  // 1) Fallback synthetic msg_* turn with leading user_message at index 0 -> origin derived as 1
  const blFallback = doc.createElement("div");
  blFallback.className = "block-list";
  blFallback.setAttribute("data-turn-id", "msg_synth_lead");
  const gFb = makeActivityGroup(doc, "activity-run-0", 100);
  const tFb = doc.createElement("div");
  tFb.className = "history-row";
  tFb.setAttribute("data-history-key", "text-2");
  blFallback.append(gFb.groupRow, tFb);

  // 2) Unwrapped .activity-run (no wrapper with data-history-key; key on .activity-run data-block-key)
  const blUnwrap = doc.createElement("div");
  blUnwrap.className = "block-list";
  blUnwrap.setAttribute("data-turn-id", "t_unwrap");
  const arUnwrap = doc.createElement("div");
  arUnwrap.className = "activity-run";
  arUnwrap.setAttribute("data-block-key", "activity-run-0");
  const headUnwrap = doc.createElement("div");
  headUnwrap.className = "ar-head";
  headUnwrap.rect = { left: 260, top: 180, right: 620, bottom: 202, width: 360, height: 22 };
  arUnwrap.append(headUnwrap);
  const sibUnwrap = doc.createElement("div");
  sibUnwrap.className = "history-row";
  sibUnwrap.setAttribute("data-history-key", "text-2");
  blUnwrap.append(arUnwrap, sibUnwrap);

  const userRow = doc.createElement("div");
  userRow.setAttribute("data-turn-id", "s_u0");
  const blSingle = doc.createElement("div");
  blSingle.className = "block-list";
  blSingle.setAttribute("data-turn-id", "solo:0");
  const gSingle = makeActivityGroup(doc, "activity-run-0", 260);
  blSingle.append(gSingle.groupRow);

  // 4) Multi-assistant-block turn (two assistant anchors ans:0 at index 1 and ans:1 at index 3 in same KAP turn)
  // Block 1 has NO trailing text sibling -> must still stop before ans:1 (index 3) and must not collide with Block 2!
  const blMulti1 = doc.createElement("div");
  blMulti1.className = "block-list";
  blMulti1.setAttribute("data-turn-id", "ans:0");
  const gM1 = makeActivityGroup(doc, "activity-run-0", 340);
  blMulti1.append(gM1.groupRow);

  const blMulti2 = doc.createElement("div");
  blMulti2.className = "block-list";
  blMulti2.setAttribute("data-turn-id", "ans:1");
  const gM2 = makeActivityGroup(doc, "activity-run-0", 420);
  blMulti2.append(gM2.groupRow);

  chat.append(blFallback, blUnwrap, userRow, blSingle, blMulti1, blMulti2);

  const ctl = plugin.createContextImages({
    doc, win, getSessionId: () => "s1", pollMs: 100000,
    callAction: async (action: string) => action === "sessions.contextMedia"
      ? fakePage([
        {
          turnId: "t_lead_user", ordinal: 1,
          items: [
            { index: 0, id: "u0", type: "user_message" },
            { index: 1, id: "r1", type: "reasoning" },
            { index: 2, id: "c2", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_fb_last" }] },
            { index: 3, id: "a3", type: "assistant_message" },
            { index: 4, id: "c4", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_fb_after" }] },
          ],
        },
        {
          turnId: "t_unwrap", ordinal: 2,
          items: [
            { index: 0, id: "u_c0", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_u0" }] },
            { index: 2, id: "u_t2", type: "assistant_message" },
            { index: 3, id: "u_c3", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_u3_bleed" }] },
          ],
        },
        {
          turnId: "t_single", ordinal: 3,
          items: [
            { index: 0, id: "s_u0", type: "user_message" },
            { index: 1, id: "solo:0", type: "reasoning" },
            { index: 2, id: "s_c2", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_solo" }] },
          ],
        },
        {
          turnId: "t_multi", ordinal: 4,
          items: [
            { index: 0, id: "m_u0", type: "user_message" },
            { index: 1, id: "ans:0", type: "reasoning" },
            { index: 2, id: "m_c2", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_seg1" }] },
            { index: 3, id: "ans:1", type: "reasoning" },
            { index: 4, id: "m_c4", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_seg2" }] },
          ],
        },
      ], false, 1)
      : { mimeType: "image/jpeg", base64: "AAAA" },
  });

  try {
    ctl.start();
    await new Promise(r => setTimeout(r, 30));
    const byKey = new Map(chat.querySelectorAll(".ekd-side-strip").map(c => [c.getAttribute("data-ekd-ctx-key")!, c]));

    // 1) Fallback matched with origin=1 past leading user_message, kept f_fb_last and excluded f_fb_after
    const fbStrip = byKey.get("ar:t_lead_user:activity-run-0")!;
    assert.ok(fbStrip, "fallback probe matched leading-user_message turn");
    assert.deepEqual(fbStrip.children.map(b => b.getAttribute("data-item-key")), ["f:f_fb_last"]);

    // 2) Unwrapped .activity-run respected sibling text-2 inside .block-list
    const unwrapStrip = byKey.get("ar:t_unwrap:activity-run-0")!;
    assert.ok(unwrapStrip, "unwrapped .activity-run rendered");
    assert.deepEqual(unwrapStrip.children.map(b => b.getAttribute("data-item-key")), ["f:f_u0"]);

    // 3) Single-assistant turn preserved legacy key ar:t_single:activity-run-0
    const singleStrip = byKey.get("ar:t_single:activity-run-0")!;
    assert.ok(singleStrip, "single-assistant turn keeps legacy DOM key");
    assert.deepEqual(singleStrip.children.map(b => b.getAttribute("data-item-key")), ["f:f_solo"]);

    // 4) Multi-assistant turn separated both blocks with zero collision and zero range bleed
    const m1Strip = byKey.get("ar:t_multi:activity-run-0")!;
    const m2Strip = byKey.get("ar:t_multi@3:activity-run-0")!;
    assert.ok(m1Strip, "first assistant block keeps primary key");
    assert.ok(m2Strip, "second assistant block uses disambiguated @origin key");
    assert.deepEqual(m1Strip.children.map(b => b.getAttribute("data-item-key")), ["f:f_seg1"], "segment 1 must not bleed into segment 2");
    assert.deepEqual(m2Strip.children.map(b => b.getAttribute("data-item-key")), ["f:f_seg2"], "segment 2 owns its own image");

    // 5) Even when block 2 is expanded/open, block 1 still stops at ans:1 (index 3) and does not bleed f_seg2
    gM2.ar.classList.add("open");
    ctl.sync();
    const m1AfterOpen = chat.querySelectorAll(".ekd-side-strip").find(c => c.getAttribute("data-ekd-ctx-key") === "ar:t_multi:activity-run-0")!;
    assert.deepEqual(m1AfterOpen.children.map(b => b.getAttribute("data-item-key")), ["f:f_seg1"], "segment 1 still bounded when segment 2 is open");
  } finally {
    ctl.dispose();
  }
});

test("live new tool row refreshes promptly out of 15s idle throttle without storming on permanently missing rows", async () => {
  const { doc, body, win } = makeEnv();
  const { chat } = mountChatShell(doc, body);
  chat.append(makeToolRow(doc, "call_init", 120));

  let contextCalls = 0;
  let includeLive = false;
  const ctl = plugin.createContextImages({
    doc, win, getSessionId: () => "s1", pollMs: 100000,
    callAction: async (action: string) => {
      if (action === "sessions.contextMedia") {
        contextCalls++;
        const items = [
          { index: 0, id: "call_init", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_init" }] },
        ];
        if (includeLive) {
          items.push({ index: 1, id: "call_live_new", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_live" }] });
        }
        return fakePage([{ turnId: "t1", ordinal: 1, items }], false, 1);
      }
      return { mimeType: "image/jpeg", base64: "AAAA" };
    },
  });

  const realNow = Date.now;
  let fakeNow = realNow();
  Date.now = () => fakeNow;
  try {
    ctl.start();
    await new Promise(r => setTimeout(r, 25));
    assert.equal(contextCalls, 1);

    // Push controller into 15s idle throttle (2 unchanged refreshes)
    fakeNow += 5500;
    ctl.sync();
    await new Promise(r => setTimeout(r, 20));
    fakeNow += 5500;
    ctl.sync();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(contextCalls, 3);

    // Confirm idle throttle is active (6s later without new rows -> no refresh)
    fakeNow += 6000;
    ctl.sync();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(contextCalls, 3, "idle throttle skips 6s refresh when no new row");

    // Brand-new live tool row arrives -> refreshes immediately after >=1.5s without waiting 15s
    includeLive = true;
    chat.append(makeToolRow(doc, "call_live_new", 160));
    ctl.sync();
    await new Promise(r => setTimeout(r, 25));
    assert.equal(contextCalls, 4, "new live row bypassed 15s idle wait");
    assert.ok(chat.querySelectorAll(".ekd-side-strip").find(c => c.getAttribute("data-ekd-ctx-key") === "row:call_live_new"), "live row strip rendered");

    // Permanently missing row triggers at most one fast check, then stays on normal cadence (no storm)
    chat.append(makeToolRow(doc, "call_ghost", 200));
    fakeNow += 2000;
    ctl.sync();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(contextCalls, 5, "one prompt check for newly seen missing row");

    fakeNow += 2000;
    ctl.sync();
    fakeNow += 1000;
    ctl.sync();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(contextCalls, 5, "permanently missing row does not storm every 1.5s");
  } finally {
    Date.now = realNow;
    ctl.dispose();
  }
});

test("stale epoch page failure does not block new session paging, persistent failures back off with cap & reset on success, and PLUGIN_CAPABILITY_DENIED stops repeated requests", async () => {
  const { doc, body, win } = makeEnv();
  const { chat } = mountChatShell(doc, body);
  chat.append(makeToolRow(doc, "call_s2_p3", 120));

  // Part A: stale epoch page failure must NOT block current session's next page fetch
  let currentSid = "s1";
  let rejectS1!: (e: Error) => void;
  let s2Before10Calls = 0;

  // Part B: persistent error backoff with cap (1.5s -> 3s -> 6s -> ... -> 60s) and reset on success
  let s3InitCalls = 0;
  let s3Page2Calls = 0;
  let s3ShouldSucceed = false;

  const ctl = plugin.createContextImages({
    doc, win, getSessionId: () => currentSid, pollMs: 100000,
    callAction: async (action: string, payload: Record<string, unknown>) => {
      if (action !== "sessions.contextMedia") return { mimeType: "image/jpeg", base64: "AAAA" };
      if (payload.id === "s1") {
        return await new Promise((_, rej) => { rejectS1 = rej; });
      }
      if (payload.id === "s2") {
        if (payload.before === 20) {
          return fakePage([{ turnId: "s2_t2", ordinal: 10, items: [] }], true, 10);
        }
        if (payload.before === 10) {
          s2Before10Calls++;
          return fakePage([{ turnId: "s2_t3", ordinal: 5, items: [{ index: 0, id: "call_s2_p3", type: "tool_call", name: "mcp__kimi-cu__js", media: [{ kind: "image", file_id: "f_p3" }] }] }], false, null);
        }
        return fakePage([{ turnId: "s2_t1", ordinal: 20, items: [] }], true, 20);
      }
      if (payload.id === "s3") {
        if (payload.before === 50) {
          s3Page2Calls++;
          if (s3Page2Calls === 1) {
            const err = Object.assign(new Error("transient-p2"), { code: "MEDIA_TURN_TOO_LARGE" });
            throw err;
          }
          return fakePage([{ turnId: "s3_t2", ordinal: 40, items: [] }], false, null);
        }
        s3InitCalls++;
        if (!s3ShouldSucceed) {
          const err = Object.assign(new Error("turn too large"), { code: "MEDIA_TURN_TOO_LARGE" });
          throw err;
        }
        return fakePage([{ turnId: "s3_t1", ordinal: 50, items: [] }], true, 50);
      }
      return fakePage([], false, null);
    },
  });

  const realNow = Date.now;
  let fakeNow = realNow();
  Date.now = () => fakeNow;
  try {
    // Part A: s1 hangs -> switch to s2 (loads 2 pages, leaving hasMore=true nextBefore=10) -> reject s1 late!
    ctl.start();
    await new Promise(r => setTimeout(r, 15));
    currentSid = "s2";
    // Remove row before initial s2 load so s2 stops after 2 pages (before: 20), then reject s1, then add missing row!
    const p3Row = chat.querySelector('[data-block-key="call_s2_p3"]')!;
    p3Row.remove();
    ctl.sync();
    await new Promise(r => setTimeout(r, 30));
    assert.equal(s2Before10Calls, 0);

    // Late rejection from stale epoch s1
    rejectS1(new Error("stale-s1-fail"));
    await new Promise(r => setTimeout(r, 15));

    // Add missing visible row in s2 at SAME timestamp (0ms elapsed) -> must NOT be blocked by stale s1 error!
    chat.append(p3Row);
    ctl.sync();
    await new Promise(r => setTimeout(r, 25));
    assert.equal(s2Before10Calls, 1, "stale epoch error did not block current session page fetch");

    // Part B: persistent failure exponential backoff (1.5s -> 3s -> 6s -> ... -> capped 60s) & reset on success
    currentSid = "s3";
    ctl.sync();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(s3InitCalls, 1, "initial attempt #1");

    // First transient retry at 1500ms still works
    fakeNow += 1400;
    ctl.sync();
    await new Promise(r => setTimeout(r, 10));
    assert.equal(s3InitCalls, 1, "not yet 1500ms");
    fakeNow += 100; // +1500ms total
    ctl.sync();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(s3InitCalls, 2, "first retry fired at 1.5s");

    // 2nd failure backs off to 3000ms (must NOT retry at +1500ms!)
    fakeNow += 2000;
    ctl.sync();
    await new Promise(r => setTimeout(r, 10));
    assert.equal(s3InitCalls, 2, "2nd failure backed off past 1.5s");
    fakeNow += 1000; // +3000ms total
    ctl.sync();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(s3InitCalls, 3, "2nd retry fired at 3s");

    // Drive failures to cap (6s, 12s, 24s, 48s, 60s)
    for (const step of [6000, 12000, 24000, 48000]) {
      fakeNow += step;
      ctl.sync();
      await new Promise(r => setTimeout(r, 10));
    }
    const callsBeforeCap = s3InitCalls;
    fakeNow += 59000;
    ctl.sync();
    await new Promise(r => setTimeout(r, 10));
    assert.equal(s3InitCalls, callsBeforeCap, "capped backoff waits full 60s");

    // Succeed at 60s -> resets backoff; page 2 fails once inside same fetch -> retries back at 1.5s (not 60s)!
    s3ShouldSucceed = true;
    fakeNow += 1000; // +60000ms
    ctl.sync();
    await new Promise(r => setTimeout(r, 25));
    assert.equal(s3InitCalls, callsBeforeCap + 1, "succeeded at 60s cap");
    assert.equal(s3Page2Calls, 1, "page 2 ran once and failed");

    fakeNow += 1500;
    ctl.sync();
    await new Promise(r => setTimeout(r, 25));
    assert.equal(s3Page2Calls, 2, "backoff reset after page 1 success so page 2 first retry ran at 1.5s");
  } finally {
    Date.now = realNow;
    ctl.dispose();
  }

  // Part C: PLUGIN_CAPABILITY_DENIED stops all repeated contextMedia requests
  let deniedCalls = 0;
  let deniedSid = "s_denied_1";
  const ctlDenied = plugin.createContextImages({
    doc, win, getSessionId: () => deniedSid, pollMs: 100000,
    callAction: async () => {
      deniedCalls++;
      throw Object.assign(new Error("插件没有 sessions:media 能力，已拒绝 sessions.contextMedia"), { code: "PLUGIN_CAPABILITY_DENIED" });
    },
  });
  let fakeNow2 = realNow();
  Date.now = () => fakeNow2;
  try {
    ctlDenied.start();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(deniedCalls, 1);

    for (const dt of [2000, 10000, 120000]) {
      fakeNow2 += dt;
      ctlDenied.sync();
      await new Promise(r => setTimeout(r, 10));
    }
    deniedSid = "s_denied_2";
    ctlDenied.sync();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(deniedCalls, 1, "PLUGIN_CAPABILITY_DENIED must stop repeated requests permanently for this activation");
  } finally {
    Date.now = realNow;
    ctlDenied.dispose();
  }
});

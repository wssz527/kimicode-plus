import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const rendererSource = readFileSync("../plugins/browser-ext/renderer.js", "utf8");
const rendererUrl = `data:text/javascript;base64,${Buffer.from(rendererSource).toString("base64")}`;
const runtime = globalThis as unknown as Record<string, any>;

type AnyNode = any;

function makeNode(tag: string, id = ""): AnyNode {
  const node: AnyNode = {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    id,
    className: "",
    dataset: {},
    style: {},
    attributes: new Map<string, string>(),
    listeners: new Map<string, Array<(event?: any) => void>>(),
    childNodes: [] as AnyNode[],
    parentNode: null as AnyNode | null,
    disabled: false,
    open: false,
    hidden: false,
    _text: "",
    appendChild(child: AnyNode) {
      if (child === null || child === undefined || child === false) return child;
      const next = typeof child === "string" ? { nodeType: 3, textContent: child } : child;
      if (next.nodeType === 1) next.parentNode = node;
      node.childNodes.push(next);
      return next;
    },
    append(...children: AnyNode[]) {
      for (const child of children) node.appendChild(child);
    },
    replaceChildren(...children: AnyNode[]) {
      for (const child of node.childNodes) {
        if (child.nodeType === 1) child.parentNode = null;
      }
      node.childNodes = [];
      node.append(...children);
    },
    remove() {
      const parent = node.parentNode;
      if (!parent) return;
      parent.childNodes = parent.childNodes.filter((child: AnyNode) => child !== node);
      node.parentNode = null;
    },
    setAttribute(key: string, value: unknown) {
      node.attributes.set(key, String(value));
      if (key === "id") node.id = String(value);
      if (key.startsWith("data-")) node.dataset[key.slice(5)] = String(value);
    },
    getAttribute(key: string) {
      return node.attributes.get(key) ?? null;
    },
    addEventListener(type: string, fn: (event?: any) => void) {
      const list = node.listeners.get(type) || [];
      list.push(fn);
      node.listeners.set(type, list);
    },
    querySelector(selector: string) {
      return allNodes(node).find((child: AnyNode) => child !== node && matchesSelector(child, selector)) || null;
    },
  };
  Object.defineProperty(node, "textContent", {
    get() {
      return node.childNodes.length
        ? node.childNodes.map((child: AnyNode) => child.textContent || "").join("")
        : node._text;
    },
    set(value: unknown) {
      node.childNodes = [];
      node._text = String(value ?? "");
    },
  });
  return node;
}

function matchesSelector(node: AnyNode, selector: string): boolean {
  if (node?.nodeType !== 1) return false;
  if (selector.startsWith("#")) return node.id === selector.slice(1);
  if (selector.startsWith(".")) {
    return String(node.className || "").split(/\s+/).includes(selector.slice(1));
  }
  return node.tagName === selector.toUpperCase();
}

function allNodes(root: AnyNode): AnyNode[] {
  const out: AnyNode[] = [];
  const walk = (node: AnyNode) => {
    if (!node) return;
    out.push(node);
    for (const child of node.childNodes || []) walk(child);
  };
  walk(root);
  return out;
}

function findByClass(root: AnyNode, className: string): AnyNode | null {
  return allNodes(root).find((node) => node !== root && matchesSelector(node, `.${className}`)) || null;
}

function findButton(root: AnyNode, text: string): AnyNode | null {
  return allNodes(root).find((node) => node.tagName === "BUTTON" && node.textContent === text) || null;
}

function click(node: AnyNode) {
  assert.ok(node, "click target exists");
  for (const fn of node.listeners.get("click") || []) {
    fn({ target: node, preventDefault() {}, stopPropagation() {} });
  }
}

function hasAncestor(node: AnyNode, tagName: string): boolean {
  for (let cur = node?.parentNode; cur; cur = cur.parentNode) {
    if (cur.tagName === tagName) return true;
  }
  return false;
}

async function waitFor(predicate: () => boolean, message: string) {
  for (let i = 0; i < 40; i += 1) {
    if (predicate()) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  assert.ok(predicate(), message);
}

function makeState({ enabled = true, active = true } = {}) {
  return {
    enabled,
    autoSystemProxy: true,
    injectModels: true,
    models: [{ id: "kimi-for-coding", displayName: "Kimi for Coding" }],
    runtime: {
      running: enabled,
      port: 28767,
      cert: { exists: true, trusted: true },
      systemProxy: {
        supported: true,
        active,
        configuredUrl: active ? "http://127.0.0.1:28767/kcp-extbridge.pac" : "",
      },
    },
  };
}

async function mountPlugin({
  initialState,
  warning = "",
  mode,
}: {
  initialState: ReturnType<typeof makeState>;
  warning?: string;
  mode: "activate" | "settings";
}) {
  const previousDocument = runtime.document;
  const document: AnyNode = {
    head: makeNode("head"),
    body: makeNode("body"),
    documentElement: makeNode("html"),
    createElement: (tag: string) => makeNode(tag),
    createTextNode: (text: string) => ({ nodeType: 3, textContent: String(text) }),
    querySelector: (selector: string) => {
      for (const root of [document.head, document.body]) {
        const found = root.querySelector(selector);
        if (found) return found;
      }
      return null;
    },
    querySelectorAll: () => [],
    getElementById: (id: string) => document.querySelector(`#${id}`),
    addEventListener() {},
  };
  document.body.parentNode = document.documentElement;
  runtime.document = document;

  let state: AnyNode = structuredClone(initialState);
  const calls: Array<{ action: string; params: AnyNode }> = [];
  const core = {
    async request(action: string, params: AnyNode = {}) {
      calls.push({ action, params });
      if (action === "extbridge.status") {
        return { ok: true, state: structuredClone(state) };
      }
      if (action === "extbridge.takeover") {
        const enabled = params.enabled !== false;
        state.enabled = enabled;
        state.runtime.running = enabled;
        if (!enabled && warning.length === 0) {
          state.runtime.systemProxy = { supported: true, active: false, configuredUrl: "" };
        }
        return {
          ok: true,
          takeover: {
            ok: true,
            warning,
            systemProxy: structuredClone(state.runtime.systemProxy),
          },
          state: structuredClone(state),
        };
      }
      if (action === "extbridge.sysproxy.restore") {
        state.runtime.systemProxy = { supported: true, active: false, configuredUrl: "" };
        return {
          ok: true,
          systemProxy: structuredClone(state.runtime.systemProxy),
          state: structuredClone(state),
        };
      }
      return { ok: true, state: structuredClone(state) };
    },
  };

  let host: AnyNode = makeNode("div");
  document.body.appendChild(host);
  const ctx: AnyNode = {
    core,
    events: { on: () => () => {} },
    commands: { register: async () => {}, unregister: async () => {} },
    onDispose() {},
    ui: {
      mountSettingsSlot(_slot: string, callback: (element: AnyNode) => AnyNode) {
        const element = makeNode("div");
        document.body.appendChild(element);
        host = element;
        const unmount = callback(element);
        return {
          dispose() {
            if (typeof unmount === "function") unmount();
            element.remove();
          },
        };
      },
    },
  };

  const mod = await import(rendererUrl);
  let cleanup: AnyNode;
  if (mode === "activate") {
    cleanup = await mod.activate(ctx);
  } else {
    cleanup = mod.renderSettings(ctx, host);
  }

  return {
    host,
    calls,
    dispose() {
      try {
        cleanup?.();
      } finally {
        runtime.document = previousDocument;
      }
    },
  };
}

test("any non-empty disable warning stays visible instead of reporting success and offers direct restore", async () => {
  const cases = [
    { warning: "sysproxy_restore_cancelled", detail: "取消" },
    { warning: "sysproxy_restore_failed", detail: "失败" },
    { warning: "   ", detail: "操作失败" },
    { warning: "unexpected_restore_warning", detail: "unexpected_restore_warning" },
  ];

  for (const { warning, detail } of cases) {
    const harness = await mountPlugin({ initialState: makeState(), warning, mode: "activate" });
    try {
      await waitFor(() => Boolean(findButton(harness.host, "关闭接入")), "enabled card should render close action");
      click(findButton(harness.host, "关闭接入"));
      await waitFor(() => Boolean(findButton(harness.host, "还原系统分流")), "warning should expose restore action");

      const banner = findByClass(harness.host, "kcp-eb-banner");
      assert.equal(banner?.dataset.tone, "warn");
      assert.match(banner.textContent, /系统分流还原未完成/);
      assert.ok(banner.textContent.includes(detail));
      assert.doesNotMatch(banner.textContent, /已关闭浏览器扩展桥接并按共存规则释放系统分流/);
      assert.equal(findByClass(harness.host, "kcp-eb-badge")?.textContent, "未开启 · 系统分流待还原");
      assert.ok(harness.calls.some((call) => call.action === "extbridge.takeover" && call.params.enabled === false));

      click(findButton(harness.host, "还原系统分流"));
      await waitFor(
        () => harness.calls.some((call) => call.action === "extbridge.sysproxy.restore") && !findButton(harness.host, "还原系统分流"),
        "direct restore should succeed and clear the recovery action",
      );
      assert.equal(findByClass(harness.host, "kcp-eb-badge")?.textContent, "未开启");
    } finally {
      harness.dispose();
    }
  }
});

test("a warning-free disable keeps the existing success message", async () => {
  const harness = await mountPlugin({ initialState: makeState(), warning: "", mode: "activate" });
  try {
    await waitFor(() => Boolean(findButton(harness.host, "关闭接入")), "enabled card should render close action");
    click(findButton(harness.host, "关闭接入"));
    await waitFor(
      () => findByClass(harness.host, "kcp-eb-banner")?.dataset.tone === "info",
      "warning-free disable should show the existing info banner",
    );
    const banner = findByClass(harness.host, "kcp-eb-banner");
    assert.equal(banner.textContent, "已关闭浏览器扩展桥接并按共存规则释放系统分流。");
    assert.equal(findButton(harness.host, "还原系统分流"), null);
  } finally {
    harness.dispose();
  }
});

test("settings panel keeps restore visible outside the collapsed advanced section when disabled PAC remains", async () => {
  const harness = await mountPlugin({
    initialState: makeState({ enabled: false, active: true }),
    mode: "settings",
  });
  try {
    await waitFor(
      () => findByClass(harness.host, "kcp-eb-badge")?.textContent === "未开启 · 系统分流待还原",
      "disabled state with own PAC should render pending restore status",
    );
    const restoreButtons = allNodes(harness.host).filter(
      (node) => node.tagName === "BUTTON" && node.textContent === "还原系统分流",
    );
    const visibleButton = restoreButtons.find((node) => !hasAncestor(node, "DETAILS"));
    assert.ok(visibleButton, "status card must show the restore action without expanding advanced settings");

    click(visibleButton);
    await waitFor(
      () => harness.calls.some((call) => call.action === "extbridge.sysproxy.restore") && !findButton(harness.host, "还原系统分流"),
      "status-card restore should clear the pending state",
    );
    assert.equal(findByClass(harness.host, "kcp-eb-badge")?.textContent, "未开启");
  } finally {
    harness.dispose();
  }
});

for (const mode of ["activate", "settings"] as const) {
  test(mode + " explicitly enables automatic routing only when switching from Work", async () => {
    const initialState = makeState({ active: false });
    initialState.autoSystemProxy = false;
    Object.assign(initialState.runtime.systemProxy, { siblingOwner: { appId: "kimiwork-plus" } });
    const harness = await mountPlugin({ initialState, mode });
    try {
      const button = () => findButton(harness.host, "切回 KimiCode+ 代理");
      await waitFor(() => Boolean(button()), "handover action");
      click(button());
      const action = () => harness.calls.find(call => call.action === "extbridge.takeover");
      await waitFor(() => !!action(), "takeover request");
      assert.equal(action()?.params.allowHandover, true);
      assert.equal(action()?.params.autoSystemProxy, true);
    } finally { harness.dispose(); }
  });
}

for (const mode of ["activate", "settings"] as const) {
  test(mode + " can restore just the local interface when another service uses Work", async () => {
    const initialState = makeState();
    Object.assign(initialState.runtime.systemProxy, { ownService: true, siblingOwner: { appId: "kimiwork-plus" } });
    const harness = await mountPlugin({ initialState, mode });
    try {
      const button = () => findButton(harness.host, "还原系统分流");
      await waitFor(() => Boolean(button()), "restore own service");
      click(button());
      await waitFor(() => harness.calls.some(c => c.action === "extbridge.sysproxy.restore"), "restore request");
      assert.ok(!harness.calls.some(c => c.action === "extbridge.takeover"));
    } finally { harness.dispose(); }
  });
}

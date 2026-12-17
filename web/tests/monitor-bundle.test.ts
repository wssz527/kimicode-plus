/**
 * 打包冒烟测试：证明真实的 renderer.js 满足宿主 loader 的加载条件。
 *
 * 宿主用 blob URL import 入口（web/src/plugin-runtime/loader.ts），模块内不能
 * 有相对 import；上游又在模块求值期就读取 chrome.runtime.getURL 与
 * globalThis.rive。这三件事一旦破坏，插件在客户端里会静默不激活，所以用
 * 最小 DOM 桩在 Node 里把它们钉住。
 *
 * 面板的真实渲染与交互由隔离宿主的界面验收覆盖，这里不做 DOM 级断言：
 * 上游 createWidget 依赖 innerHTML 解析，桩实现无法忠实模拟。
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// 路径解析从 web/ 出发：npm test 从该包运行，与其他读文件的测试同一约定
const source = readFileSync("../plugins/monitor/renderer.js", "utf8");
const settingsSource = readFileSync("../plugins/monitor/settings.js", "utf8");
const riveJsSource = readFileSync("../plugins/monitor/assets/rive/rive.js", "utf8");
const riveWasmBytes = readFileSync("../plugins/monitor/assets/rive/rive.wasm");
const riveRivBytes = readFileSync("../plugins/monitor/assets/rive/kimi_avatar_web-PnsTWI-X.riv");
const url = `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;

const runtime = globalThis as unknown as Record<string, any>;

class StubElement {
  tagName: string;
  children: StubElement[] = [];
  style: Record<string, string> = {};
  dataset: Record<string, string> = {};
  attributes: Record<string, string> = {};
  className = "";
  textContent = "";
  classList = { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false };
  constructor(tag = "div") {
    this.tagName = tag.toUpperCase();
  }
  append(...nodes: StubElement[]) { this.children.push(...nodes); }
  appendChild(node: StubElement) { this.children.push(node); return node; }
  prepend(node: StubElement) { this.children.unshift(node); }
  insertBefore(node: StubElement) { this.children.unshift(node); return node; }
  replaceChildren(...nodes: StubElement[]) { this.children = nodes; }
  replaceWith() {}
  remove() {}
  setAttribute(key: string, value: unknown) { this.attributes[key] = String(value); }
  getAttribute(key: string) { return this.attributes[key] ?? null; }
  removeAttribute(key: string) { delete this.attributes[key]; }
  addEventListener() {}
  removeEventListener() {}
  querySelector() { return null; }
  querySelectorAll() { return []; }
  closest() { return null; }
  getClientRects() { return []; }
  getBoundingClientRect() { return { top: 0, left: 0, width: 0, height: 0, bottom: 0, right: 0 }; }
  get offsetHeight() { return 0; }
  get offsetWidth() { return 0; }
  get isConnected() { return true; }
  get firstElementChild() { return null; }
  get nextElementSibling() { return null; }
  get parentElement() { return null; }
  get childNodes() { return this.children; }
  attachShadow() { return new StubElement(); }
}

function installDOM() {
  runtime.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  runtime.MutationObserver = class { observe() {} disconnect() {} };
  runtime.document = {
    documentElement: new StubElement("html"),
    head: new StubElement("head"),
    body: new StubElement("body"),
    createElement: (tag: string) => new StubElement(tag),
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {},
  };
  runtime.window = globalThis;
  runtime.requestAnimationFrame = (fn: () => void) => setTimeout(fn, 0);
  runtime.cancelAnimationFrame = clearTimeout;
  runtime.HTMLElement = StubElement;
  runtime.Element = StubElement;
  runtime.Node = StubElement;
  runtime.Event = class { type: string; constructor(type: string) { this.type = type; } };
  runtime.CustomEvent = class {
    type: string;
    detail: unknown;
    constructor(type: string, options?: { detail?: unknown }) {
      this.type = type;
      this.detail = options?.detail;
    }
  };
}

test("the bundled renderer imports the way the host loader imports it", async () => {
  installDOM();
  const module = await import(url);
  assert.equal(typeof module.activate, "function");
  // 产物必须是自包含模块：宿主从 blob URL 导入，相对 import 无法解析
  assert.doesNotMatch(source, /^\s*import\s[^;]*from\s*["']\./m);
  // settings 入口由 loader 以 renderSettings 导出加载（esbuild 会把
  // `function renderSettings` 收成尾部的 export 列表，所以查导出而不是签名）
  const settingsUrl = `data:text/javascript;base64,${Buffer.from(settingsSource).toString("base64")}`;
  const settingsModule = await import(settingsUrl);
  assert.equal(typeof settingsModule.renderSettings, "function");
});

test("importing the renderer has no side effect and activate lazy-loads Rive only when pet mounts", async () => {
  installDOM();
  delete runtime.chrome;
  delete runtime.rive;
  await import(url);
  // 模块求值只注册入口：不安装 chrome 替身、也不提前加载或污染 globalThis.rive。
  assert.equal(runtime.chrome as unknown, undefined, "importing the renderer installed the chrome shim");
  assert.equal(runtime.rive as unknown, undefined, "importing the renderer eagerly loaded globalThis.rive");

  // 独立的 assets/rive/rive.js 必须是自包含 ESM 且导出 rive.Rive / RuntimeLoader
  assert.doesNotMatch(riveJsSource, /^\s*import\s[^;]*from\s*["']\./m);
  const riveModUrl = `data:text/javascript;base64,${Buffer.from(riveJsSource).toString("base64")}`;
  const riveMod = await import(riveModUrl);
  assert.equal(typeof riveMod.rive?.Rive, "function");
  assert.equal(typeof riveMod.rive?.RuntimeLoader, "function");

  // 未挂载宠物画布激活时，不应拉取任何 Rive 静态资产。
  const module = await import(url);
  const releases: Array<() => void> = [];
  const fetchedAssets: string[] = [];
  const ctx = {
    plugin: { id: "kimicode-plus.monitor", version: "1.1.10", surface: "host" },
    storage: {
      list: async () => [],
      get: async () => undefined,
      set: async () => {},
      delete: async () => {},
    },
    core: { request: async () => null },
    events: { on: () => ({ dispose() {} }) },
    ui: { mount: () => ({ dispose() {} }) },
    assets: {
      readText: async (path: string) => {
        fetchedAssets.push(path);
        if (path === "assets/rive/rive.js") return riveJsSource;
        throw new Error(`unexpected text asset: ${path}`);
      },
      readDataURL: async (path: string, mime: string) => {
        fetchedAssets.push(path);
        if (path === "assets/rive/rive.wasm") return `data:${mime};base64,${riveWasmBytes.toString("base64")}`;
        if (path === "assets/rive/kimi_avatar_web-PnsTWI-X.riv") return `data:${mime};base64,${riveRivBytes.toString("base64")}`;
        throw new Error(`unexpected binary asset: ${path}`);
      },
    },
    log: () => {},
    onDispose: (fn: () => void) => { releases.push(fn); },
    activeSessionId: () => "",
  };
  const active = await module.activate(ctx);
  assert.equal(active?.status, "active");
  assert.deepEqual(fetchedAssets, [], "Rive assets must not load before pet canvas mounts");
  const shim = runtime.chrome as { runtime?: { getURL?: (path: string) => string } } | undefined;
  assert.equal(typeof shim?.runtime?.getURL, "function");
  for (const release of releases.reverse()) {
    try {
      release();
    } catch {
      // teardown best effort in the stub environment
    }
  }
  assert.equal(runtime.chrome as unknown, undefined, "dispose left the chrome shim installed");
});

test("renderer stays lean and Rive assets live in separate files within host limit", () => {
  const limit = 8 << 20;
  assert.ok(Buffer.byteLength(source, "utf8") <= 300 * 1024, `renderer.js should stay lean (<300 KiB), got ${Buffer.byteLength(source, "utf8")} bytes`);
  assert.ok(Buffer.byteLength(settingsSource, "utf8") <= limit, `settings.js exceeds ${limit} bytes`);
  assert.ok(Buffer.byteLength(riveJsSource, "utf8") <= limit, `assets/rive/rive.js exceeds ${limit} bytes`);
  assert.ok(riveWasmBytes.length > 0 && riveWasmBytes.length <= limit, "rive.wasm must be present");
  assert.ok(riveRivBytes.length > 0 && riveRivBytes.length <= limit, "kimi_avatar_web-PnsTWI-X.riv must be present");
  // WASM 不再以 base64 内联在 renderer.js 中
  assert.ok(!source.includes("data:application/wasm;base64,"), "renderer.js must not inline rive.wasm as base64");
  assert.ok(!source.includes("data:application/octet-stream;base64,"), "renderer.js must not inline .riv as base64");
});

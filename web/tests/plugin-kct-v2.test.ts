import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { test, type TestContext } from "node:test";
import { FakeDocument, FakeElement } from "./helpers/fake-dom.js";

const load = (path: string) => import(new URL(`../../../../plugins/${path}`, import.meta.url).href);
const renderer = await load("kct/renderer.js");
const settingsPanel = await load("kct/settings.js");
const { createCacheStore, CACHE_INDEX_KEY, CACHE_ENTRY_PREFIX } = await load("kct-src/src/services/cache-store.js");
const { SETTINGS_KEY } = await load("kct-src/src/state/settings.js");
const { analyzeMarkdownSegments, translationPieces } = await load("kct-src/src/model/segments.js");
const { describeDestination } = await load("kct-src/src/services/providers.js");

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

function createStorage() {
  const values = new Map<string, unknown>();
  return {
    values,
    get: async (key: string) => structuredClone(values.get(key)),
    set: async (key: string, value: unknown) => { values.set(key, structuredClone(value)); },
    delete: async (key: string) => { values.delete(key); },
    list: async (prefix: string) => [...values.keys()].filter(key => key.startsWith(prefix)),
  };
}

class Field extends FakeElement {
  value = "";
  appendChild(child: FakeElement) { this.append(child); return child; }
  get options() { return this.children as Field[]; }
  get selectedIndex() { return this.options.findIndex(option => option.value === this.value); }
}

class Document extends FakeDocument {
  constructor() {
    super();
    this.head = this.createElement("head");
    this.head.setConnected(true);
  }
  override createElement(tag: string) {
    const node = new Field(tag);
    node.ownerDocument = this;
    return node;
  }
}

function setupDom(t: TestContext) {
  const doc = new Document();
  const win = new EventTarget();
  Object.assign(win, { setTimeout, clearTimeout });
  const globals = globalThis as unknown as Record<string, unknown>;
  const previous = { document: globals.document, window: globals.window };
  Object.assign(globals, { document: doc, window: win });
  const handlers: Array<() => void> = [];
  t.after(() => {
    try { for (const run of handlers) run(); }
    finally { Object.assign(globals, previous); }
  });
  return { doc, dispose: (run: () => void) => handlers.push(run) };
}

function change(element: FakeElement, type: string) {
  element.dispatchEvent({ type, preventDefault() {}, stopPropagation() {} });
}

test("standalone settings retain the hidden custom credential preference and merge unrelated changes", async t => {
  const { doc, dispose: onCleanup } = setupDom(t);
  const storage = createStorage();
  await storage.set(SETTINGS_KEY, {
    targetLanguage: "zh", provider: "custom", autoTranslate: false,
    customEndpoint: "http://localhost:1234/v1/chat/completions", customModel: "saved", useCredential: true,
  });
  const cleanup = await settingsPanel.renderSettings({ storage, plugin: { version: "1.0.12" }, core: { request: async () => ({ items: [{ name: "translator", stored: true, unlocked: true }] }) } }, doc.body);
  onCleanup(cleanup);
  const service = doc.body.querySelector('select[aria-label="翻译服务"]') as Field;
  const credential = doc.body.querySelector('button[aria-label="请求时由核心注入凭据"]')!;
  const save = doc.body.querySelector(".ekdp-button-primary")!;
  service.value = "bing";
  change(service, "change");
  await storage.set(SETTINGS_KEY, { ...(await storage.get(SETTINGS_KEY) as object), customModel: "updated elsewhere" });
  save.click();
  await setImmediate();
  assert.deepEqual(await storage.get(SETTINGS_KEY), {
    targetLanguage: "zh", provider: "bing", autoTranslate: false,
    customEndpoint: "http://localhost:1234/v1/chat/completions", customModel: "updated elsewhere", useCredential: true,
  });
  service.value = "custom";
  change(service, "change");
  assert.equal(credential.getAttribute("aria-checked"), "true");
  assert.match(doc.body.querySelectorAll(".ekdp-hint").map(node => node.textContent).join(" "), /本机服务 http:\/\/localhost:1234\/v1\/chat\/completions/);
  save.click();
  await setImmediate();
  assert.equal((await storage.get(SETTINGS_KEY) as { provider: string }).provider, "custom");
});

test("cache hit coalesces its write and survives restart and missing shards", async t => {
  let now = 25000;
  t.mock.method(Date, "now", () => now);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const storage = createStorage();
  await storage.set(CACHE_INDEX_KEY, [["valid", 1000], ["missing", 1001]]);
  await storage.set(CACHE_ENTRY_PREFIX + "valid", "译文");
  const cache = createCacheStore({ storage });
  t.after(() => cache.dispose());
  await cache.load();
  assert.equal(cache.count, 1);
  assert.equal(cache.get("valid"), "译文");
  now += 500;
  assert.equal(cache.get("valid"), "译文");
  assert.deepEqual(await storage.get(CACHE_INDEX_KEY), [["valid", 1000], ["missing", 1001]]);
  t.mock.timers.tick(1000);
  await setImmediate();
  assert.deepEqual(await storage.get(CACHE_INDEX_KEY), { entries: [["valid", now]] });
  const restart = createCacheStore({ storage });
  t.after(() => restart.dispose());
  await restart.load();
  assert.equal(restart.get("valid"), "译文");
});

test("cache flush is single-flight, retries failed shards and publishes an empty index before deleting old shards", async t => {
  const storage = createStorage();
  const firstWrite = deferred<void>();
  const writes: string[] = [];
  const set = storage.set;
  let fail = true;
  storage.set = async (key, value) => {
    writes.push(key);
    if (key === CACHE_ENTRY_PREFIX + "a" && fail) await firstWrite.promise;
    if (key === CACHE_ENTRY_PREFIX + "b" && fail) throw new Error("shard failed");
    await set(key, value);
  };
  const remove = storage.delete;
  storage.delete = async key => {
    assert.deepEqual(await storage.get(CACHE_INDEX_KEY), { entries: [] });
    await remove(key);
  };
  const cache = createCacheStore({ storage });
  t.after(() => cache.dispose());
  cache.remember("a", "甲");
  cache.remember("b", "乙");
  const first = cache.flush();
  assert.equal(cache.flush(), first);
  assert.deepEqual(writes, [CACHE_ENTRY_PREFIX + "a"]);
  firstWrite.resolve();
  await assert.rejects(first, /shard failed/);
  assert.equal(await storage.get(CACHE_INDEX_KEY), undefined);
  fail = false;
  await cache.flush();
  assert.deepEqual(writes.slice(-3), [CACHE_ENTRY_PREFIX + "a", CACHE_ENTRY_PREFIX + "b", CACHE_INDEX_KEY]);
  await cache.clear();
  assert.deepEqual(await storage.get(CACHE_INDEX_KEY), { entries: [] });
  assert.deepEqual(await storage.list(CACHE_ENTRY_PREFIX), []);
});

test("Markdown protects balanced URL ranges and translates mixed prose without sending code", () => {
  const source = "请先核对本地项目中的全部配置 and check the cache. `aVeryLongCodeIdentifier` 查看 (https://example.test/a(b)).";
  const analysis = analyzeMarkdownSegments(source);
  assert.equal(analysis.pieces.find((piece: { url: boolean }) => piece.url)?.text, "https://example.test/a(b)");
  assert.equal(analysis.pieces.at(-1).text, ").");
  const send = (text: string) => translationPieces(text, "zh").filter((piece: { skip: boolean }) => !piece.skip).map((piece: { text: string }) => piece.text);
  assert.deepEqual(send("请检查 `aVeryLongCodeIdentifier` 缓存配置。"), []);
  assert.deepEqual(send(source), ["请先核对本地项目中的全部配置 and check the cache."]);
  assert.match(describeDestination({ provider: "custom", customEndpoint: "https://test.example/v1?key=private-example" }), /外发至 https:\/\/test.example\/v1（含已配置的查询参数）/);
});

test("mixed thinking DOM translates both prose segments, reports code validation failure, and clears rendered content", async t => {
  const { doc, dispose: onCleanup } = setupDom(t);
  const storage = createStorage();
  await storage.set(SETTINGS_KEY, { targetLanguage: "zh", autoTranslate: true });
  const dispose: Array<() => void> = [];
  let mount!: (node: FakeElement, info: object) => { update(value: object): void };
  let broken = true;
  const sent: string[] = [];
  await renderer.activate({
    storage, onDispose: (fn: () => void) => dispose.push(fn), log() {},
    ui: { decorate: (_target: string, callback: typeof mount) => { mount = callback; return { dispose() {} }; } },
    net: { fetch: async (_url: string, { body }: { body: string }) => ({ status: 200, body: JSON.stringify(JSON.parse(body).map((text: string) => {
      sent.push(text);
      return { translations: [{ text: text.startsWith("First") ? "先读。" : broken ? "```js\nwrong\n```" : "最后确认。" }] };
    })) }) },
  });
  onCleanup(() => { for (const fn of dispose) fn(); });
  const block = Object.assign(doc.createElement("div"), { getRootNode: () => doc });
  const head = doc.createElement("button");
  head.className = "think-head";
  const body = doc.createElement("div");
  body.className = "think-body";
  const first = doc.createElement("p");
  first.textContent = "First inspect the configuration.";
  const pre = doc.createElement("pre");
  pre.textContent = "const preserved = true;";
  const last = doc.createElement("p");
  last.textContent = "Then check the result.";
  const pluginNode = doc.createElement("p");
  pluginNode.setAttribute("data-ekdp-owned", "1");
  pluginNode.textContent = "Never send this injected content";
  body.append(first, pre, last, pluginNode);
  block.append(head, body);
  doc.body.append(block);
  const thinking = mount(block, { open: true, streaming: false });
  await setImmediate();
  assert.deepEqual(sent, ["First inspect the configuration.", "Then check the result."]);
  const status = block.querySelector(".ekdp-kct-status")!;
  assert.equal(status.dataset.state, "error");
  assert.match(status.textContent, /代码校验失败/);
  assert.match(body.querySelector(".ekdp-kct-translated")!.textContent, /const preserved = true;[\s\S]*Then check the result/);
  broken = false;
  status.click();
  await setImmediate();
  assert.match(body.querySelector(".ekdp-kct-translated")!.textContent, /最后确认/);
  const detail: { source: string; clear: Promise<void> | null } = { source: "settings", clear: null };
  (globalThis.window as Window).dispatchEvent(new CustomEvent("ekdp-kct:cache", { detail }));
  assert.ok(detail.clear);
  await detail.clear;
  thinking.update({ open: true, streaming: false });
  await setImmediate();
  assert.equal(body.querySelector(".ekdp-kct-translated"), null);
  assert.equal(block.getAttribute("data-ekdp-kct-view"), "original");
  assert.deepEqual(await storage.get(CACHE_INDEX_KEY), { entries: [] });
});

function fakeComment(value: string) {
  const node = new Field("#comment");
  Object.defineProperty(node, "nodeType", { value: 8 });
  node.textContent = value;
  return node;
}

function fakeText(value: string) {
  const node = new Field("#text");
  Object.defineProperty(node, "nodeType", { value: 3 });
  node.textContent = value;
  return node;
}

test("comment nodes are ignored by pickSource and sourceFromBody in bundled renderer", async t => {
  const { doc, dispose: onCleanup } = setupDom(t);
  const storage = createStorage();
  await storage.set(SETTINGS_KEY, { targetLanguage: "zh", autoTranslate: true });
  const dispose: Array<() => void> = [];
  let mount!: (node: FakeElement, info: object) => { update(value: object): void };
  const sent: string[] = [];
  await renderer.activate({
    storage, onDispose: (fn: () => void) => dispose.push(fn), log() {},
    ui: { decorate: (_target: string, callback: typeof mount) => { mount = callback; return { dispose() {} }; } },
    net: { fetch: async (_url: string, { body }: { body: string }) => ({ status: 200, body: JSON.stringify(JSON.parse(body).map((text: string) => {
      sent.push(text);
      return { translations: [{ text: `译：${text}` }] };
    })) }) },
  });
  onCleanup(() => { for (const fn of dispose) fn(); });

  const singleBlock = Object.assign(doc.createElement("div"), { getRootNode: () => doc });
  const singleHead = doc.createElement("button");
  singleHead.className = "think-head";
  const singleBody = doc.createElement("div");
  singleBody.className = "think-body-inner";
  const singlePre = doc.createElement("pre");
  singlePre.className = "think-text";
  singlePre.textContent = "Inspect the cache before updating.";
  singleBody.append(fakeComment("v-if"), fakeText("\n  "), singlePre, fakeComment("v-if"));
  singleBlock.append(singleHead, singleBody);
  doc.body.append(singleBlock);

  mount(singleBlock, { open: true, streaming: false });
  await setImmediate();
  assert.deepEqual(sent, ["Inspect the cache before updating."]);
  const singleTranslated = singleBody.querySelector(".ekdp-kct-translated");
  assert.ok(singleTranslated);
  assert.equal(singleTranslated.classList.contains("think-text"), true);
  assert.equal(singleTranslated.textContent, "译：Inspect the cache before updating.");

  sent.length = 0;
  const mixedBlock = Object.assign(doc.createElement("div"), { getRootNode: () => doc });
  const mixedHead = doc.createElement("button");
  mixedHead.className = "think-head";
  const mixedBody = doc.createElement("div");
  mixedBody.className = "think-body";
  const para = doc.createElement("p");
  para.textContent = "Check the logs.";
  const codePre = doc.createElement("pre");
  codePre.textContent = "const x = 1;";
  mixedBody.append(para, fakeComment("v-if"), codePre);
  mixedBlock.append(mixedHead, mixedBody);
  doc.body.append(mixedBlock);

  mount(mixedBlock, { open: true, streaming: false });
  await setImmediate();
  assert.deepEqual(sent, ["Check the logs."]);
  const mixedTranslated = mixedBody.querySelector(".ekdp-kct-translated");
  assert.ok(mixedTranslated);
  assert.doesNotMatch(mixedTranslated.textContent, /v-if/);
  assert.match(mixedTranslated.textContent, /译：Check the logs\./);
  assert.match(mixedTranslated.textContent, /const x = 1;/);
});

test("mixed DOM pre containing markdown fences never leaks code lines to translator", async t => {
  const { doc, dispose: onCleanup } = setupDom(t);
  const storage = createStorage();
  await storage.set(SETTINGS_KEY, { targetLanguage: "zh", autoTranslate: true });
  const dispose: Array<() => void> = [];
  let mount!: (node: FakeElement, info: object) => { update(value: object): void };
  const sent: string[] = [];
  await renderer.activate({
    storage, onDispose: (fn: () => void) => dispose.push(fn), log() {},
    ui: { decorate: (_target: string, callback: typeof mount) => { mount = callback; return { dispose() {} }; } },
    net: { fetch: async (_url: string, { body }: { body: string }) => ({ status: 200, body: JSON.stringify(JSON.parse(body).map((text: string) => {
      sent.push(text);
      return { translations: [{ text: `译：${text}` }] };
    })) }) },
  });
  onCleanup(() => { for (const fn of dispose) fn(); });

  const block = Object.assign(doc.createElement("div"), { getRootNode: () => doc });
  const head = doc.createElement("button");
  head.className = "think-head";
  const body = doc.createElement("div");
  body.className = "think-body";
  const p1 = doc.createElement("p");
  p1.textContent = "Review this example.";
  const pre = doc.createElement("pre");
  pre.textContent = "const outerSecret = \"keep-me-local\";\n```js\nconst inner = 1;\n```\nconst trailingSecret = \"also-local\";";
  const p2 = doc.createElement("p");
  p2.textContent = "Done reviewing.";
  body.append(p1, pre, p2);
  block.append(head, body);
  doc.body.append(block);

  mount(block, { open: true, streaming: false });
  await setImmediate();
  assert.deepEqual(sent, ["Review this example.", "Done reviewing."]);
  const translated = body.querySelector(".ekdp-kct-translated");
  assert.ok(translated);
  assert.match(translated.textContent, /outerSecret/);
  assert.match(translated.textContent, /trailingSecret/);
  assert.match(translated.textContent, /译：Review this example\./);
  assert.match(translated.textContent, /译：Done reviewing\./);
});

test("total CODE_VALIDATION failure keeps toggle button visible and retryable", async t => {
  const { doc, dispose: onCleanup } = setupDom(t);
  const storage = createStorage();
  await storage.set(SETTINGS_KEY, { targetLanguage: "zh", autoTranslate: true });
  const dispose: Array<() => void> = [];
  let mount!: (node: FakeElement, info: object) => { update(value: object): void };
  let broken = true;
  await renderer.activate({
    storage, onDispose: (fn: () => void) => dispose.push(fn), log() {},
    ui: { decorate: (_target: string, callback: typeof mount) => { mount = callback; return { dispose() {} }; } },
    net: { fetch: async (_url: string, { body }: { body: string }) => ({ status: 200, body: JSON.stringify(JSON.parse(body).map(() => ({
      translations: [{ text: broken ? "```js\nwrong\n```" : "先检查配置对象。" }],
    }))) }) },
  });
  onCleanup(() => { for (const fn of dispose) fn(); });

  const block = Object.assign(doc.createElement("div"), { getRootNode: () => doc });
  const head = doc.createElement("button");
  head.className = "think-head";
  const body = doc.createElement("div");
  body.className = "think-body-inner";
  const pre = doc.createElement("pre");
  pre.className = "think-text";
  pre.textContent = "Inspect the configuration object first.";
  body.append(pre);
  block.append(head, body);
  doc.body.append(block);

  mount(block, { open: true, streaming: false });
  await setImmediate();
  const status = block.querySelector(".ekdp-kct-status")!;
  const toggle = block.querySelectorAll(".ekdp-kct-btn").find(btn => btn.textContent === "翻译")!;
  assert.equal(status.dataset.state, "error");
  assert.match(status.textContent, /代码校验失败/);
  assert.ok(toggle, "toggle button should remain present");
  assert.equal(toggle.hidden, false, "toggle button must not be hidden on total CODE_VALIDATION failure");
  assert.equal(body.querySelector(".ekdp-kct-translated"), null);

  broken = false;
  toggle.click();
  await setImmediate();
  assert.equal(status.dataset.state, "ok");
  assert.equal(toggle.hidden, false);
  assert.equal(toggle.textContent, "原文");
  assert.equal(body.querySelector(".ekdp-kct-translated")?.textContent, "先检查配置对象。");
});

test("cache store backs off exponentially on write failures, stops after max retries, and resets on activity or manual flush", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const storage = createStorage();
  const baseSet = storage.set;
  let attempts = 0;
  let fail = true;
  storage.set = async (key, value) => {
    if (key.startsWith(CACHE_ENTRY_PREFIX)) attempts += 1;
    if (fail) throw new Error("disk full");
    await baseSet(key, value);
  };
  const cache = createCacheStore({ storage });
  t.after(() => cache.dispose());

  cache.remember("k", "值");
  const expectedDelays = [1000, 2000, 4000, 8000, 16000, 30000];
  for (let i = 0; i < expectedDelays.length; i += 1) {
    const delay = expectedDelays[i]!;
    t.mock.timers.tick(delay - 1);
    await setImmediate();
    assert.equal(attempts, i, `should not fire before ${delay}ms backoff`);
    t.mock.timers.tick(1);
    await setImmediate();
    assert.equal(attempts, i + 1, `attempt ${i + 1} should fire at ${delay}ms`);
  }

  t.mock.timers.tick(120_000);
  await setImmediate();
  assert.equal(attempts, expectedDelays.length, "auto retries must stop after exceeding max retries");

  await assert.rejects(cache.flush(), /disk full/);
  assert.equal(attempts, expectedDelays.length + 1, "manual flush must retry even after cap");
  t.mock.timers.tick(1999);
  await setImmediate();
  assert.equal(attempts, expectedDelays.length + 1);
  t.mock.timers.tick(1);
  await setImmediate();
  assert.equal(attempts, expectedDelays.length + 2, "manual flush must reset backoff schedule");

  fail = false;
  assert.equal(cache.get("k"), "值");
  t.mock.timers.tick(1000);
  await setImmediate();
  assert.ok(await storage.get(CACHE_INDEX_KEY), "touch must resume persistence after failure");

  fail = true;
  const before = attempts;
  cache.remember("k2", "值2");
  t.mock.timers.tick(1000);
  await setImmediate();
  assert.equal(attempts, before + 1);
  t.mock.timers.tick(2000);
  await setImmediate();
  assert.equal(attempts, before + 2, "successful write must have reset failure counter");
});

test("balancedBareUrl strips trailing ASCII quotes and nested punctuation in model and bundled renderer", async t => {
  const cases = [
    { input: 'Check "https://example.com/api" now.', expectedUrl: "https://example.com/api" },
    { input: "Check 'https://example.com/api' now.", expectedUrl: "https://example.com/api" },
    { input: 'See ("https://example.com/api").', expectedUrl: "https://example.com/api" },
    { input: 'See ("https://example.com/a(b)").', expectedUrl: "https://example.com/a(b)" },
    { input: "Read https://en.wikipedia.org/wiki/O'Reilly today.", expectedUrl: "https://en.wikipedia.org/wiki/O'Reilly" },
  ];
  for (const item of cases) {
    const urlPiece = analyzeMarkdownSegments(item.input).pieces.find((piece: { url?: boolean }) => piece.url);
    assert.equal(urlPiece?.text, item.expectedUrl, `failed for ${item.input}`);
  }

  const { doc, dispose: onCleanup } = setupDom(t);
  const storage = createStorage();
  await storage.set(SETTINGS_KEY, { targetLanguage: "zh", autoTranslate: true });
  const dispose: Array<() => void> = [];
  let mount!: (node: FakeElement, info: object) => { update(value: object): void };
  const sent: string[] = [];
  await renderer.activate({
    storage, onDispose: (fn: () => void) => dispose.push(fn), log() {},
    ui: { decorate: (_target: string, callback: typeof mount) => { mount = callback; return { dispose() {} }; } },
    net: { fetch: async (_url: string, { body }: { body: string }) => ({ status: 200, body: JSON.stringify(JSON.parse(body).map((text: string) => {
      sent.push(text);
      return { translations: [{ text: `译(${text})` }] };
    })) }) },
  });
  onCleanup(() => { for (const fn of dispose) fn(); });

  const block = Object.assign(doc.createElement("div"), { getRootNode: () => doc });
  const head = doc.createElement("button");
  head.className = "think-head";
  const body = doc.createElement("div");
  body.className = "think-body-inner";
  const pre = doc.createElement("pre");
  pre.className = "think-text";
  pre.textContent = 'Open ("https://example.com/api"). Then read \'https://example.com/docs\'.';
  body.append(pre);
  block.append(head, body);
  doc.body.append(block);

  mount(block, { open: true, streaming: false });
  await setImmediate();
  assert.ok(sent.every(item => !item.includes("https://example.com/")));
  const translated = body.querySelector(".ekdp-kct-translated")!.textContent;
  assert.match(translated, /https:\/\/example\.com\/api/);
  assert.match(translated, /https:\/\/example\.com\/docs/);
  assert.match(translated, /"\)\./);
});

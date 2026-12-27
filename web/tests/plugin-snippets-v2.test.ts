import assert from "node:assert/strict";
import test from "node:test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createRedactor } from "../src/plugin-sdk/redact.js";
import { FakeDocument, FakeElement, type FakeEvent } from "./helpers/fake-dom.js";

const snippets = await import(pathToFileURL(resolve("../plugins/snippets/renderer.js")).href);
const nextTurn = () => new Promise<void>(resolve => setImmediate(resolve));
const mask = "[REDACTED]";
const indexKey = "snippets_prompt_index_v1";
const legacyKey = "snippets_prompts_v1";
const bookmarkKey = "snippets_bookmarks_v1";
const bookmarkIndexKey = "snippets_bookmark_index_v1";
const preferencesKey = "snippets_prefs_v1";
const itemOptions = { indexKey, legacyKey, label: "提示词" };

function assertHidden(value: string, ...raw: string[]) {
  for (const piece of raw) assert.ok(!value.includes(piece), `unexpected text ${JSON.stringify(piece)} in ${JSON.stringify(value)}`);
}

function createStorage(seed: Record<string, unknown> = {}) {
  const data = new Map(Object.entries(seed));
  const writes: string[] = [];
  const failures = new Set<string>();
  const readFailures = new Set<string>();
  const afterCommit = new Set<string>();
  return {
    data, writes, failures, readFailures, afterCommit,
    async get(key: string) {
      if (readFailures.has(key)) throw new Error("fixture read unavailable");
      return structuredClone(data.get(key));
    },
    async set(key: string, value: unknown) {
      writes.push(key);
      if (failures.has(key)) throw new Error("fixture write unavailable");
      data.set(key, structuredClone(value));
      if (afterCommit.has(key)) throw new Error("fixture response lost");
    },
    async delete(key: string) { data.delete(key); },
    async list(prefix = "") { return [...data.keys()].filter(key => key.startsWith(prefix)); },
  };
}

test("path tokenizer covers spaced local paths, home paths, relative paths, added roots and internal endpoints", () => {
  const paths = [
    "/Users/me/My Documents/secret.txt", '"/Users/fixture/My Docs/report.txt"',
    String.raw`C:\Users\fixture\My Docs\notes.txt`, String.raw`"D:\Research Data\2026\memo.txt"`,
    String.raw`\\server\share\dir\file.txt`, String.raw`\\server\Shared Space\report.txt`,
    "~/Projects/app/.env", "~alice/.ssh/id_rsa", "../../config/prod.env", "./secrets/key.json",
    ...["data", "app", "Library", "Applications", "proc", "run"].map(root => `/${root}/folder/private.txt`),
    "https://git.corp.internal/team/repo", "http://10.4.30.20:5432/admin", "http://192.168.3.14/a",
    "http://172.16.21.42:81/notes", "172.31.100.17:8080", "lab-host.local", "file.lan/notes", "proxy.corp",
    "https://[::1]:3000/health", "127.0.0.1", "http://[fd00::1]", "file:///Users/me/My Documents/secret.txt",
  ];
  for (const path of paths) {
    const { text, pathHits } = snippets.redactLocalPaths(`open ${path}, then continue`);
    assert.equal(pathHits, 1, path);
    assert.equal(text, path.startsWith('"') ? 'open "[PATH]", then continue' : "open [PATH], then continue", path);
  }
  const bare = String.raw`open /Users/me/My Documents/secret.txt and C:\Users\me\My Docs\notes.txt`;
  assert.deepEqual(snippets.redactLocalPaths(bare), { text: "open [PATH] and [PATH]", pathHits: 2 });
  const publicText = "see https://example.com/app/assets, 172.32.1.2 and docs.corp.example.com";
  assert.deepEqual(snippets.redactLocalPaths(publicText), { text: publicText, pathHits: 0 });
});

test("Windows Chinese paths with spaces are fully redacted without swallowing surrounding Chinese prose", () => {
  const source = String.raw`输出在 C:\项目\工作 副本\说明.txt 和 C:\work space\说明.txt`;
  assert.deepEqual(snippets.redactLocalPaths(source), {
    text: "输出在 [PATH] 和 [PATH]",
    pathHits: 2,
  });
  for (const path of [
    String.raw`C:\项目\资料\年度 报告.docx`,
    String.raw`.\项目 工作\说明.txt`,
    String.raw`..\资料 备份\说明.txt`,
    String.raw`\\server\共享 文件夹\说明.txt`,
  ]) {
    assert.deepEqual(snippets.redactLocalPaths(`打开 ${path} 后继续检查`), {
      text: "打开 [PATH] 后继续检查",
      pathHits: 1,
    }, path);
  }
  for (const [source, expected] of [
    [String.raw`打开 C:\项目 检查/修复 日志`, "打开 [PATH] 检查/修复 日志"],
    [String.raw`打开 C:\项目\源码 读/写 说明`, "打开 [PATH] 读/写 说明"],
    [String.raw`修改 C:\项目 文档/说明 内容`, "修改 [PATH] 文档/说明 内容"],
    [String.raw`检查 C:\项目 中文/英文 混排`, "检查 [PATH] 中文/英文 混排"],
    [String.raw`打开 C:\项目 与说明`, "打开 [PATH] 与说明"],
    [String.raw`打开 C:\项目 并说明`, "打开 [PATH] 并说明"],
    [String.raw`C:\Users\Alice\dir name`, "[PATH]"],
    [String.raw`\\server\共享 文件夹`, "[PATH]"],
    ["/Users/me/My Documents", "[PATH]"],
    [String.raw`C:\Users\Alice\dir name 后继续检查`, "[PATH] 后继续检查"],
    [String.raw`\\server\共享 文件夹 并检查 src/app.js`, "[PATH] 并检查 src/app.js"],
    [String.raw`打开 C:\项目\工作 这个目录里的问题`, "打开 [PATH] 这个目录里的问题"],
    [String.raw`修改 C:\项目\工作 并检查 src/app.js`, "修改 [PATH] 并检查 src/app.js"],
    [String.raw`打开 C:\项目\工作 查看 文档/说明.txt`, "打开 [PATH] 查看 文档/说明.txt"],
    [String.raw`输出 C:\项目\说明.txt 并检查 文档/说明.txt`, "输出 [PATH] 并检查 文档/说明.txt"],
    [String.raw`输出 C:\项目\说明.txt 并检查 src/app.js`, "输出 [PATH] 并检查 src/app.js"],
    [String.raw`修改 /Users/alice/project 并检查 src/app.js`, "修改 [PATH] 并检查 src/app.js"],
  ]) {
    assert.deepEqual(snippets.redactLocalPaths(source), { text: expected, pathHits: 1 }, source);
  }
  assert.equal(snippets.redactLocalPaths("看下 /Users/alice/project 这个目录里的问题").text, "看下 [PATH] 这个目录里的问题");
});

test("extended-length Windows path prefixes redact the complete local path", () => {
  for (const path of [
    String.raw`\\?\C:\Users\Alice\secret.txt`,
    String.raw`\\?\UNC\server\share\secret.txt`,
    String.raw`\\?\C:\Users\Alice\dir name`,
    String.raw`\\?\UNC\server\共享 文件夹\说明.txt`,
    String.raw`//?/C:/Users/Alice/secret.txt`,
    String.raw`//?/UNC/server/share/secret.txt`,
  ]) {
    assert.deepEqual(snippets.redactLocalPaths(`打开 ${path} 后继续检查`), {
      text: "打开 [PATH] 后继续检查",
      pathHits: 1,
    }, path);
  }
  assert.deepEqual(snippets.redactLocalPaths(String.raw`file://\\?\C:\Users\Alice\secret.txt`), {
    text: "[PATH]",
    pathHits: 1,
  });
});

test("local credential coverage redacts qualified URIs, known tokens, headers and keys", () => {
  const schemes = ["postgres", "postgresql", "mysql", "redis", "rediss", "mongodb", "mongodb+srv", "amqp", "amqps", "mssql", "ftp"];
  const tokens = ["glpat-", "GOCSPX-", "pypi-", "dckr_pat_", "xoxs-", "ghp_", "sk-", "npm_"]
    .map(prefix => `${prefix}Fixture12345678901234567890`);
  tokens.push("ASIA" + "0".repeat(16), "SG." + "T".repeat(22) + "." + "F".repeat(43));
  for (const scheme of schemes) {
    assert.deepEqual(snippets.redactExtraSecrets(`${scheme}://fake-user:fake%20value@example.test/database`), {
      text: `${scheme}://${mask}@example.test/database`, secretHits: 1,
    });
  }
  const text = tokens.join("\n");
  assert.deepEqual(snippets.redactExtraSecrets(text), { text: tokens.map(() => mask).join("\n"), secretHits: tokens.length });
  const extra = snippets.redactExtraSecrets("Authorization: Bearer fixture.header.value\npassword='two words'\ntotal_tokens=9");
  assert.equal(extra.secretHits, 2);
  assertHidden(extra.text, "fixture.header.value", "two words");
  assert.match(extra.text, /total_tokens=9/);
  assert.equal(snippets.redactExtraSecrets(extra.text).secretHits, 0);
});

test("SDK and local rules count only new replacements and leave literal masks alone", () => {
  const source = [mask, "password=" + mask, "password=fixture value", "glpat-fixture1234567", "[PATH]", "see /data/work/final.txt"].join("\n");
  const result = snippets.redactContent(createRedactor(), source);
  assert.equal(result.secretHits, 2);
  assert.equal(result.pathHits, 1);
  assert.equal(result.hostAvailable, true);
  assertHidden(result.text, "fixture value", "glpat-fixture1234567", "/data/work/final.txt");
  assert.equal(snippets.redactContent(createRedactor(), result.text).secretHits, 0);
  const fallback = snippets.redactContent({ text() { throw new Error("host unavailable"); } }, "glpat-fixture1234567 /data/work/final.txt");
  assert.equal(fallback.secretHits, 1);
  assert.equal(fallback.pathHits, 1);
  assert.equal(fallback.hostAvailable, false);
  const markdown = snippets.buildRedactedMarkdown({ messages: [{ text: "[internal](https://git.corp.internal/repo)" }] });
  assert.match(markdown.markdown, /internal \[PATH\]/);
  assert.match(markdown.markdown, /仅完成本地基础规则脱敏，建议人工复核/);
  assertHidden(markdown.markdown, "git.corp.internal");
});

test("bookmark creation honors preference and old records permanently mask visible fields", () => {
  const input = { id: "old", sessionId: "session", messageId: "message", sessionTitle: "工作计划", createdAt: 42,
    note: "保留备注", tags: ["归档", "结论"], role: "user", excerpt: "open /data/team/report.txt" };
  const bookmark = snippets.normalizeBookmarks([input], createRedactor())[0];
  assert.deepEqual(bookmark, { ...input, excerpt: "open [PATH]", redactionVersion: 1, pathsRedacted: true });
  const item = { sessionId: "active", sessionTitle: "计划", message: { id: "message", role: "assistant", text: input.excerpt } };
  assert.equal(snippets.createBookmark(item).item.excerpt, "open [PATH]");
  const unmasked = snippets.createBookmark({ ...item, redactPaths: false }).item;
  assert.equal(unmasked.excerpt, input.excerpt);
  assert.equal(snippets.normalizeBookmarks([unmasked])[0].excerpt, input.excerpt);
});

test("item storage reads legacy generations and ID shards before switching the index", async () => {
  const oldItem = { id: "a b", body: "old prompt" };
  for (const seed of [
    { [legacyKey]: { items: [oldItem] } },
    { [indexKey]: { initialized: true, ids: [oldItem.id] }, [`${indexKey}:a-b`]: oldItem },
    { [indexKey]: { v: 2, initialized: true, gen: "old", count: 1, keys: [oldItem.id] }, [`${indexKey}:chunk:old:0`]: oldItem },
  ]) {
    const storage = createStorage(seed);
    const library = snippets.createItemShardStore(storage, itemOptions);
    assert.deepEqual(await library.read(), { items: [oldItem], exists: true, needsMigration: true });
    await library.persist([oldItem], { verify: true });
    assert.equal(storage.writes.length, 2);
    assert.equal(storage.writes[1], indexKey);
    assert.equal(storage.data.has(legacyKey), false);
    assert.equal(storage.data.has(`${indexKey}:a-b`), false);
    assert.equal(storage.data.has(`${indexKey}:chunk:old:0`), false);
    const loaded = await snippets.createItemShardStore(storage, itemOptions).read();
    assert.deepEqual(loaded, { items: [oldItem], exists: true, needsMigration: false });
  }
});

test("single-item updates write one shard and one index and survive failed commits and retries", async () => {
  const storage = createStorage();
  const library = snippets.createItemShardStore(storage, itemOptions);
  await library.read();
  const items = Array.from({ length: 100 }, (_, i) => ({ id: `prompt-${i}`, body: "常用" }));
  await library.persist(items);
  storage.writes.length = 0;
  const next = items.map((item, i) => i === 1 ? { ...item, body: "修订" } : item);
  storage.failures.add(indexKey);
  await assert.rejects(library.persist(next), /fixture write unavailable/);
  assert.equal(storage.writes.length, 2);
  assert.match(storage.writes[0]!, /:item:prompt-1:/);
  assert.deepEqual((await snippets.createItemShardStore(storage, itemOptions).read()).items, items);
  storage.failures.clear();
  storage.writes.length = 0;
  await Promise.all([library.persist(next), library.persist(next)]);
  assert.deepEqual(storage.writes, [`${indexKey}:item:prompt-1:1`, indexKey]);
  assert.deepEqual((await snippets.createItemShardStore(storage, itemOptions).read()).items, next);
  storage.afterCommit.add(indexKey);
  await library.persist(items);
  assert.deepEqual((await snippets.createItemShardStore(storage, itemOptions).read()).items, items);
});

test("storage uses strict serialized UTF-8 budgets and rejects a missing committed shard", async () => {
  const storage = createStorage();
  const library = snippets.createItemShardStore(storage, itemOptions);
  await library.read();
  const prefixBytes = Buffer.byteLength(JSON.stringify({ id: "😀".repeat(65), body: "" }));
  const budget = 28 * 1024;
  const id = "😀".repeat(65);
  const emoji = "😀".repeat(Math.floor((budget - 1 - prefixBytes) / 4));
  const inside = { id, body: emoji + "x".repeat(budget - 1 - prefixBytes - Buffer.byteLength(emoji)) };
  await library.persist([inside]);
  assert.ok(Buffer.byteLength(storage.writes[0]!) <= 200);
  const before = storage.writes.length;
  await assert.rejects(library.persist([{ ...inside, body: inside.body + "x" }]), /28 KiB/);
  assert.equal(storage.writes.length, before);
  storage.data.delete(storage.writes[0]!);
  await assert.rejects(snippets.createItemShardStore(storage, itemOptions).read(), /未能完整读取/);
});

class SnippetsElement extends FakeElement {
  value = "";
  type = "";
  checked = false;
  disabled = false;
  scrollTop = 0;
  selectionStart = 0;
  selectionEnd = 0;

  constructor(tag: string) {
    super(tag);
    let raw = "";
    Object.defineProperty(this, "textContent", {
      get: () => raw + this.children.map(child => child.textContent).join(""),
      set: (text: string) => { raw = text; this.replaceChildren(); },
    });
  }

  appendChild(node: FakeElement) { this.append(node); return node; }
  focus() { (this.ownerDocument as SnippetsDocument).activeElement = this; }
  override click() { if (!this.disabled) super.click(); }
  override matches(selector: string) {
    return selector.split(",").some(part => {
      const exclusions = [...part.matchAll(/:not\(([^)]+)\)/g)];
      const positive = part.replace(/:not\([^)]+\)/g, "").trim();
      if (positive === '[class*="composer"]' || positive === "[class*=composer]") return this.className.includes("composer");
      if (positive === '[class*="ekdp-slot"]') return this.className.includes("ekdp-slot");
      return super.matches(positive) && !exclusions.some(match => super.matches(match[1]!));
    });
  }
}

class SnippetsDocument extends FakeDocument {
  activeElement: SnippetsElement | null = null;
  clipboard: string[] = [];
  labels: string[] = [];
  urls: string[] = [];
  revoked: string[] = [];
  clipboardBlocked = false;
  blobCallbacks: Array<(blob: Blob | null) => void> = [];
  defaultView = {
    navigator: { clipboard: { writeText: async (text: string) => {
      if (this.clipboardBlocked) throw new Error("clipboard unavailable");
      this.clipboard.push(text);
    } } },
    URL: {
      createObjectURL: () => { const url = `blob:fixture-${this.urls.length}`; this.urls.push(url); return url; },
      revokeObjectURL: (url: string) => this.revoked.push(url),
    },
  };

  constructor() {
    super();
    this.head = this.createElement("head");
    this.head.setConnected(true);
    this.body = this.createElement("body");
    this.body.setConnected(true);
  }

  override createElement(tag: string) {
    const node = new SnippetsElement(tag);
    node.ownerDocument = this;
    if (tag === "canvas") {
      const noop = () => {};
      Object.assign(node, {
        getContext: () => ({
          measureText: (s: string) => ({ width: s.length * 7 }), fillText: (s: string) => this.labels.push(s),
          createLinearGradient: () => ({ addColorStop: noop }),
          scale: noop, fillRect: noop, beginPath: noop, moveTo: noop, arcTo: noop, closePath: noop, fill: noop, stroke: noop,
        }),
        toBlob: (handler: (blob: Blob | null) => void) => this.blobCallbacks.push(handler),
      });
    }
    return node;
  }
}

function event(type: string, isComposing = false): FakeEvent {
  return { type, preventDefault() {}, stopPropagation() {}, ...{ isComposing } };
}

function lookupButton(root: FakeElement, label: string) {
  const found = root.querySelectorAll("button").find(node => node.textContent.startsWith(label));
  assert.ok(found, `button not found: ${label}`);
  return found as SnippetsElement;
}

function lookupCheckbox(root: FakeElement, label: string) {
  const found = root.querySelectorAll("label").find(node => node.textContent.includes(label))?.querySelector("input");
  assert.ok(found, `checkbox not found: ${label}`);
  return found as SnippetsElement;
}

function change(checkbox: SnippetsElement, checked: boolean) {
  checkbox.checked = checked;
  checkbox.dispatchEvent(event("change"));
}

async function activateFixture(options: Record<string, unknown> = {}, storage = createStorage()) {
  const doc = new SnippetsDocument();
  const panel = doc.createElement("section");
  doc.body.append(panel);
  const handle = await snippets.activate({
    storage,
    rightPanel: { mount: ({ render }: { render(root: FakeElement): () => void }) => ({ dispose: render(panel) }) },
    ...options,
  });
  await nextTurn();
  return { handle, doc, panel, storage };
}

test("panel search retains input, focus, selection, scroll and keyed rows across IME and chip updates", async () => {
  const { handle, panel, doc } = await activateFixture();
  try {
    const input = panel.querySelector("input") as SnippetsElement;
    const body = panel.querySelector("main") as SnippetsElement;
    const first = panel.querySelector("article");
    assert.ok(input && body && first);
    input.focus();
    input.selectionStart = 1;
    input.selectionEnd = 2;
    body.scrollTop = 87;
    input.dispatchEvent(event("compositionstart"));
    input.value = "严格代码";
    input.dispatchEvent(event("input", true));
    await nextTurn();
    assert.equal(panel.querySelectorAll("article").length, 5);
    input.dispatchEvent(event("compositionend"));
    await nextTurn();
    assert.equal(panel.querySelectorAll("article").length, 1);
    input.value = "严格代码审查";
    input.dispatchEvent(event("input"));
    lookupButton(panel, "审查").click();
    await nextTurn();
    assert.equal(panel.querySelector("input"), input);
    assert.equal(doc.activeElement, input);
    assert.equal(input.selectionStart, 1);
    assert.equal(input.selectionEnd, 2);
    assert.equal(body.scrollTop, 87);
    assert.equal(panel.querySelector("article"), first);
  } finally { await handle.dispose(); }
});

test("activation migrates old bookmarks and requires review before Markdown or PNG output", async () => {
  const legacy = { id: "saved", role: "assistant", sessionTitle: "研究记录", tags: ["研究"], createdAt: 17,
    note: "保留", excerpt: "open /Users/me/My Documents/secret.txt\nglpat-fixture1234567" };
  const storage = createStorage({ [bookmarkKey]: [legacy], [preferencesKey]: { exportRedactPaths: false } });
  const { handle, panel, doc } = await activateFixture({}, storage);
  try {
    assert.equal(storage.data.has(bookmarkKey), false);
    const shard = [...storage.data.entries()].find(([key]) => key.startsWith(`${bookmarkIndexKey}:item:`));
    assert.deepEqual(shard?.[1], { ...legacy, excerpt: `open [PATH]\n${mask}`, sessionId: "", messageId: "", redactionVersion: 1, pathsRedacted: true });
    lookupButton(panel, "消息书签").click();
    assert.match(panel.querySelector(".ekdp-snip-preview")?.textContent || "", /open \[PATH\]/);
    lookupButton(panel, "脱敏导出").click();
    lookupButton(panel, "已藏书签").click();
    const pathBox = lookupCheckbox(panel, "遮盖文件路径");
    assert.equal(pathBox.checked, false);
    assert.match(panel.textContent, /仅完成本地基础规则脱敏，建议人工复核/);
    assert.match(panel.textContent, /原文命中摘要/);
    assert.match(panel.textContent, /覆盖规则与人工复核范围/);
    const copy = lookupButton(panel, "复制脱敏 Markdown");
    const review = lookupCheckbox(panel, "我已复核");
    assert.equal(copy.disabled, true);
    copy.click();
    assert.equal(doc.clipboard.length, 0);
    change(review, true);
    copy.click();
    await nextTurn();
    assert.match(doc.clipboard[0]!, /open \[PATH\]/);
    assertHidden(doc.clipboard[0]!, "/Users/me", "glpat-fixture1234567", "内容里没有密钥或密码");
    assert.deepEqual(panel.querySelectorAll("mark").map(mark => mark.textContent), ["[PATH]", mask]);
    change(pathBox, true);
    await nextTurn();
    assert.equal(lookupCheckbox(panel, "遮盖文件路径"), pathBox);
    assert.equal(review.checked, false);
    lookupButton(panel, "对话分享卡 PNG").click();
    assert.ok(doc.labels.some(text => text.includes("[PATH]")));
    assert.ok(doc.labels.some(text => text.includes("仅完成本地基础规则脱敏")));
    assertHidden(doc.labels.join("\n"), "内容里没有密钥或密码", "glpat-fixture1234567", "/Users/me");
    const image = lookupButton(panel, "下载分享卡 PNG");
    assert.equal(image.disabled, true);
    change(review, true);
    image.click();
    assert.equal(doc.blobCallbacks.length, 1);
    lookupButton(panel, "脱敏 Markdown").click();
    doc.blobCallbacks[0]!(new Blob(["test"]));
    assert.deepEqual(doc.urls, []);
  } finally { await handle.dispose(); }
});

test("live bookmark collection masks paths by default and retains export checkboxes across selection changes", async () => {
  const { handle, panel, storage } = await activateFixture({
    redact: createRedactor(),
    sessions: { activeId: () => "current", history: async () => ({ messages: [{ id: "m1", role: "assistant", text: "open /run/team/note.txt" }] }) },
    core: { request: async () => ({ title: "会话标题" }) },
  });
  try {
    lookupButton(panel, "消息书签").click();
    assert.match(panel.textContent, /保存前会遮盖已知凭据、文件路径和内网地址/);
    lookupButton(panel, "脱敏收藏该消息").click();
    await nextTurn();
    assert.match(panel.querySelector(".ekdp-snip-preview")?.textContent || "", /open \[PATH\]/);
    const written = [...storage.data.values()].find(value => typeof value === "object" && value !== null && Object.hasOwn(value, "excerpt"));
    assert.match(JSON.stringify(written), /open \[PATH\]/);
    lookupButton(panel, "脱敏导出").click();
    const sessionCheck = lookupCheckbox(panel, "[助手]");
    change(sessionCheck, false);
    assert.equal(lookupCheckbox(panel, "[助手]"), sessionCheck);
    assert.equal(sessionCheck.checked, false);
  } finally { await handle.dispose(); }
});

test("composer failure copies after an unsuccessful host and DOM attempt, and dispose flushes use counts", async () => {
  const prompt = { id: "saved", title: "常用回答", category: "通用", body: "请总结核心进展", tags: [], useCount: 0, updatedAt: 1 };
  const storage = createStorage({ [legacyKey]: { items: [prompt] } });
  let attempted = 0;
  const { handle, panel, doc } = await activateFixture({ composer: { insertText: () => { attempted++; return false; } } }, storage);
  try {
    storage.writes.length = 0;
    lookupButton(panel, "插入输入框").click();
    lookupButton(panel, "插入输入框").click();
    await nextTurn();
    assert.equal(attempted, 2);
    assert.deepEqual(doc.clipboard, [prompt.body, prompt.body]);
    assert.match(panel.textContent, /已复制到剪贴板，可直接粘贴/);
    assert.deepEqual(storage.writes, []);
    doc.clipboardBlocked = true;
    lookupButton(panel, "插入输入框").click();
    await nextTurn();
    assert.match(panel.textContent, /剪贴板写入受限/);
    doc.clipboardBlocked = false;
    lookupButton(panel, "重试复制").click();
    await nextTurn();
    assert.equal(doc.clipboard.length, 3);
  } finally { await handle.dispose(); }
  assert.deepEqual(storage.writes, [`${indexKey}:item:saved:1`, indexKey]);
  const reloaded = await snippets.createItemShardStore(storage, itemOptions).read();
  assert.equal(reloaded.items[0].useCount, 3);
});

test("dispose revokes all outstanding download URLs using the creating document", async () => {
  const bookmark = { id: "saved", excerpt: "合成摘录" };
  const { handle, panel, doc } = await activateFixture({ redact: createRedactor() }, createStorage({ [bookmarkKey]: [bookmark] }));
  try {
    lookupButton(panel, "脱敏导出").click();
    lookupButton(panel, "已藏书签").click();
    assert.match(panel.textContent, /未匹配到已知密钥\/路径模式（导出前请人工复核）/);
    change(lookupCheckbox(panel, "我已复核"), true);
    lookupButton(panel, "下载 .md").click();
    lookupButton(panel, "下载 .md").click();
    assert.equal(doc.urls.length, 2);
    assert.deepEqual(doc.revoked, []);
  } finally { await handle.dispose(); }
  await handle.dispose();
  assert.deepEqual(doc.revoked, doc.urls);
});

function richComposerFixture() {
  const doc = new SnippetsDocument();
  const target = Object.assign(doc.createElement("div"), { isContentEditable: true });
  const before = doc.createElement("#text");
  before.textContent = "before";
  const mention = doc.createElement("span");
  mention.setAttribute("contenteditable", "false");
  mention.setAttribute("data-mention", "fixture");
  mention.textContent = "@mention";
  const attachment = doc.createElement("span");
  attachment.setAttribute("data-attachment", "fixture");
  attachment.textContent = "attachment";
  const after = doc.createElement("#text");
  after.textContent = " after";
  target.append(before, mention, attachment, after);
  doc.body.append(target);

  class RangeFixture {
    startContainer: SnippetsElement = target;
    endContainer: SnippetsElement = target;
    startOffset = 0;
    endOffset = 0;
    get commonAncestorContainer() { return target; }
    get collapsed() { return this.startContainer === this.endContainer && this.startOffset === this.endOffset; }
    cloneRange() { return Object.assign(new RangeFixture(), this); }
    selectNodeContents(node: SnippetsElement) { this.setStart(node, 0); this.setEnd(node, node.children.length); }
    setStart(node: SnippetsElement, offset: number) { this.startContainer = node; this.startOffset = offset; }
    setEnd(node: SnippetsElement, offset: number) { this.endContainer = node; this.endOffset = offset; }
    setStartAfter(node: FakeElement) { this.setStart(target, target.children.indexOf(node) + 1); }
    collapse(start: boolean) {
      if (start) this.setEnd(this.startContainer, this.startOffset);
      else this.setStart(this.endContainer, this.endOffset);
    }
    absolute(node: SnippetsElement, offset: number) {
      const index = node === target ? offset : target.children.indexOf(node);
      return target.children.slice(0, index).map(child => child.textContent).join("").length + (node === target ? 0 : offset);
    }
    toString() { return target.textContent.slice(this.absolute(this.startContainer, this.startOffset), this.absolute(this.endContainer, this.endOffset)); }
    intersectsNode(node: SnippetsElement) {
      const at = this.absolute(node, 0);
      return this.absolute(this.startContainer, this.startOffset) < at + node.textContent.length && this.absolute(this.endContainer, this.endOffset) > at;
    }
    deleteContents() {
      assert.equal(this.startContainer, this.endContainer);
      const node = this.startContainer;
      node.textContent = node.textContent.slice(0, this.startOffset) + node.textContent.slice(this.endOffset);
      this.collapse(true);
    }
    insertNode(node: SnippetsElement) {
      const current = this.startContainer;
      const remainder = doc.createElement("#text");
      remainder.textContent = current.textContent.slice(this.startOffset);
      current.textContent = current.textContent.slice(0, this.startOffset);
      current.after(node, remainder);
    }
  }
  const selection = {
    range: new RangeFixture() as RangeFixture | null,
    get rangeCount() { return this.range ? 1 : 0; },
    getRangeAt: () => selection.range,
    removeAllRanges: () => { selection.range = null; },
    addRange: (range: RangeFixture) => { selection.range = range; },
  };
  selection.range!.setStart(before, 1);
  selection.range!.setEnd(before, 3);
  class InputFixture extends Event {
    readonly inputType: string;
    readonly data?: string;
    constructor(type: string, init: EventInit & { inputType: string; data?: string }) {
      super(type, init);
      this.inputType = init.inputType;
      this.data = init.data;
    }
  }
  const events: InputFixture[] = [];
  let cancelled = false;
  Object.assign(doc, { createRange: () => new RangeFixture(), createTextNode: (text: string) => {
    const node = doc.createElement("#text");
    node.textContent = text;
    return node;
  } });
  Object.assign(doc.defaultView, { getSelection: () => selection, InputEvent: InputFixture });
  Object.assign(target, { dispatchEvent: (input: InputFixture) => {
    events.push(input);
    if (cancelled && input.type === "beforeinput") input.preventDefault();
    return !input.defaultPrevented;
  } });
  return { doc, target, before, after, mention, attachment, events, selection, cancel: () => { cancelled = true; } };
}

test("contenteditable inserts at the selection and keeps mention and attachment nodes", async () => {
  const { doc, target, mention, attachment, events } = richComposerFixture();
  assert.equal(await snippets.insertIntoComposer(doc, "中文", { target }), true);
  assert.equal(target.textContent, "b中文ore@mentionattachment after");
  assert.equal(target.querySelector("[data-mention]"), mention);
  assert.equal(target.querySelector("[data-attachment]"), attachment);
  assert.deepEqual(events.map(e => [e.type, e.data, e.inputType]), [["beforeinput", "中文", "insertText"], ["input", "中文", "insertText"]]);
});

test("composer honors host API, canceled beforeinput and a selection crossing a mention", async () => {
  const { doc, target, before, after, events, selection, cancel } = richComposerFixture();
  assert.equal(await snippets.insertIntoComposer(doc, "example", { target, composer: { insertText: () => true } }), true);
  assert.equal(events.length, 0);
  selection.range!.setEnd(after, 2);
  assert.equal(await snippets.insertIntoComposer(doc, "example", { target }), false);
  assert.equal(events.length, 0);
  selection.range!.setStart(before, 0);
  selection.range!.setEnd(before, 0);
  cancel();
  assert.equal(await snippets.insertIntoComposer(doc, "example", { target }), false);
  assert.deepEqual(events.map(e => e.type), ["beforeinput"]);
  assert.equal(target.textContent, "before@mentionattachment after");
});


async function waitForLibrary(ready: () => boolean) {
  const end = Date.now() + 2500;
  while (!ready() && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(ready(), "library did not reach the expected state");
}

test("a transient read failure recovers without replacing existing prompts", async () => {
  const storage = createStorage({ [legacyKey]: { items: [{ id: "old", title: "原有提示", body: "保留" }] } });
  storage.readFailures.add(indexKey);
  const { handle, panel } = await activateFixture({}, storage);
  try {
    assert.deepEqual(storage.writes, []);
    storage.readFailures.clear();
    await waitForLibrary(() => panel.querySelectorAll("article").length === 1);
    assert.match(panel.textContent, /原有提示/);
    assert.doesNotMatch(panel.textContent, /暂时无法读取/);
    assert.ok(!panel.querySelectorAll("button").some(b => !b.hidden && b.textContent === "重新加载"));
  } finally { await handle.dispose(); }
});

test("a queued prompt write completes before the next reload", { timeout: 2500 }, async () => {
  const { createStore } = await import(pathToFileURL(resolve("../plugins/snippets-src/src/state/store.js")).href);
  const store = createStore({ storage: createStorage() });
  try {
    store.start();
    await waitForLibrary(() => store.storageReady);
    const save = store.mutatePrompts((items: object[]) => [{ ...items[0], title: "修改后重新载入" }]);
    const reload = store.reloadPersistedState();
    await Promise.all([save, reload]);
    assert.equal(store.state.prompts[0].title, "修改后重新载入");
  } finally { await store.dispose(); }
});

test("an initial read failure cannot seed or overwrite saved prompts, and reload recovers", async () => {
  const prompt = { id: "old", title: "保存的提示词", body: "已存内容" };
  const storage = createStorage({ [legacyKey]: { items: [prompt] } });
  storage.readFailures.add(indexKey);
  const { handle, panel } = await activateFixture({}, storage);
  try {
    assert.deepEqual(storage.writes, []);
    assert.equal(panel.querySelectorAll("article").length, 0);
    assert.doesNotMatch(panel.textContent, /暂时无法读取/);
    assert.ok(!panel.querySelectorAll("button").some(b => !b.hidden && b.textContent === "重新加载"));
    await waitForLibrary(() => panel.textContent.includes("暂时无法读取"));
    assert.deepEqual(storage.writes, []);
    assert.equal(panel.textContent.split("暂时无法读取").length, 2);
    assert.equal(panel.querySelectorAll("button").filter(button => !button.hidden && button.textContent === "重新加载").length, 1);
    storage.readFailures.clear();
    panel.querySelectorAll("button").find(button => !button.hidden && button.textContent === "重新加载")!.click();
    await nextTurn();
    assert.equal(panel.querySelectorAll("article").length, 1);
    assert.match(panel.querySelector("article")?.textContent || "", /保存的提示词/);
  } finally { await handle.dispose(); }
});

test("fallback hides full multiword values and cookie headers without recounting existing markers", () => {
  const source = `password=arbitrary opaque value\nCookie: demo=opaque; second=fixture\npassword=${mask}`;
  const result = snippets.redactContent(undefined, source);
  assert.equal(result.secretHits, 2);
  assertHidden(result.text, "arbitrary opaque value", "second=fixture");
  assert.equal(snippets.redactContent(undefined, result.text).secretHits, 0);
  const host = snippets.redactContent(createRedactor(), `${mask} Bearer\topaque.sample`);
  assert.equal(host.secretHits, 1);
  assertHidden(host.text, "opaque.sample");
});

test("4N review regressions: empty-user URIs, extended internal IPs, directory path boundaries, escaped quotes, natural pass:/key:, multiline contenteditable, and dispose wait", async () => {
  const uriSample = "redis://:redisSecret123@redis.example.com:6379/0\nDATABASE_URL=postgres://:pgSecret456@db.prod.example.com:5432/app";
  const uriRes = snippets.redactExtraSecrets(uriSample);
  assertHidden(uriRes.text, "redisSecret123", "pgSecret456");
  assert.equal(uriRes.secretHits, 2);

  const netSample = "http://[::ffff:127.0.0.1]:8080/admin\nhttp://0.0.0.0:3000/debug\nhttp://100.64.1.5:9000/metrics";
  const netRes = snippets.redactLocalPaths(netSample);
  assert.equal(netRes.pathHits, 3);
  assertHidden(netRes.text, "127.0.0.1", "0.0.0.0", "100.64.1.5");

  assert.equal(snippets.redactLocalPaths("cd /Users/alice/workspace and run tests").text, "cd [PATH] and run tests");
  assert.equal(snippets.redactLocalPaths("Open /var/log/nginx to inspect errors").text, "Open [PATH] to inspect errors");
  assert.equal(snippets.redactLocalPaths("看下 /Users/alice/project 这个目录里的问题").text, "看下 [PATH] 这个目录里的问题");
  assert.equal(snippets.redactLocalPaths('open "/Users/alice/Bob\\"s Report.txt" now').text, 'open "[PATH]" now');
  assert.equal(snippets.redactLocalPaths("open /Users/me/My Documents/secret.txt now").text, "open [PATH] now");

  const prose = "pass: all 12 unit tests succeeded\nkey: make sure we keep backward compatibility\napi_key: sk_live_demo_secret_99";
  const proseRes = snippets.redactExtraSecrets(prose);
  assert.ok(proseRes.text.includes("pass: all 12 unit tests succeeded"));
  assert.ok(proseRes.text.includes("key: make sure we keep backward compatibility"));
  assertHidden(proseRes.text, "sk_live_demo_secret_99");

  const { doc, target, selection } = richComposerFixture();
  let richHandled = false;
  target.dispatchEvent = (input: any) => {
    if (input.type === "beforeinput") {
      richHandled = true;
      input.preventDefault();
      const lines = String(input.data || "").split("\n");
      const first = doc.createElement("p");
      first.textContent = "b" + lines[0];
      const second = doc.createElement("p");
      second.textContent = lines[1] + "ore@mentionattachment after";
      target.replaceChildren(first, second);
    }
    return !input.defaultPrevented;
  };
  const ok = await snippets.insertIntoComposer(doc, "line one\nline two", { target, selection: selection.range! });
  assert.equal(richHandled, true);
  assert.equal(ok, true);

  const canceledFixture = richComposerFixture();
  const existingText = canceledFixture.doc.createElement("#text");
  existingText.textContent = "Step 1\nStep 2";
  canceledFixture.target.replaceChildren(existingText);
  canceledFixture.cancel();
  canceledFixture.selection.range!.setStart(existingText, existingText.textContent.length);
  canceledFixture.selection.range!.setEnd(existingText, existingText.textContent.length);
  const canceledOk = await snippets.insertIntoComposer(canceledFixture.doc, "Step 1\nStep 2", { target: canceledFixture.target, selection: canceledFixture.selection.range! });
  assert.equal(canceledOk, false, "canceled beforeinput with unchanged duplicate lines must return false");
  assert.equal(canceledFixture.target.textContent, "Step 1\nStep 2");

  let releaseWrite!: () => void;
  const writeGate = new Promise<void>(resolve => { releaseWrite = resolve; });
  const baseStorage = createStorage({ [legacyKey]: { items: [{ id: "p1", title: "示例", body: "hello", useCount: 0 }] } });
  let gateActive = false;
  let slowWriteStarted = false;
  const slowStorage = {
    ...baseStorage,
    async set(key: string, value: unknown) {
      if (gateActive && key.includes(":item:p1")) {
        slowWriteStarted = true;
        await writeGate;
      }
      return baseStorage.set(key, value);
    },
  };
  const { handle, panel } = await activateFixture({}, slowStorage);
  gateActive = true;
  const insertBtn = lookupButton(panel, "插入输入框");
  insertBtn.click();
  await nextTurn();
  let disposedDone = false;
  const disposePromise = handle.dispose().then(() => { disposedDone = true; });
  await nextTurn();
  assert.equal(slowWriteStarted, true, "dispose flush must initiate shard write for p1");
  assert.equal(disposedDone, false, "dispose must await in-flight writes");
  releaseWrite();
  await disposePromise;
  assert.equal(disposedDone, true);
});

test("variable insertion stays with its source session and preserves typed values", async () => {
  const prompt = { id: "bound", title: "核对", category: "通用", body: "核对 {{范围}}", tags: [], useCount: 0, updatedAt: 1 };
  let sid = "source";
  const sent: string[] = [];
  const { handle, panel, doc } = await activateFixture({ sessions: { activeId: () => sid },
    composer: { insertText: (value: string) => { sent.push(value); return true; } } }, createStorage({ [legacyKey]: { items: [prompt] } }));
  try {
    lookupButton(panel, "填空插入").click();
    const input = panel.querySelector(".ekdp-snip-form")?.querySelector("input") as SnippetsElement;
    assert.ok(input);
    input.value = "工作区";
    input.dispatchEvent(event("input"));
    sid = "other";
    lookupButton(panel, "填充并插入输入框").click();
    await nextTurn();
    assert.equal(sent.length, 0);
    assert.equal(doc.clipboard.length, 0);
    sid = "source";
    lookupButton(panel, "填充并插入输入框").click();
    await nextTurn();
    assert.deepEqual(sent, ["核对 工作区"]);
  } finally { await handle.dispose(); }
});

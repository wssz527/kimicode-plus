import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createPluginRuntime } from "../src/plugin-runtime/runtime.js";
import { buildSandboxSrcdoc } from "../src/plugin-runtime/sandbox.js";
import { createRedactor, redactSensitiveText, redactSensitiveValue } from "../src/plugin-sdk/index.js";
import { FakeDocument, type FakeElement } from "./helpers/fake-dom.js";

const mask = "[REDACTED]";

function assertHidden(output: string, ...secrets: string[]): void {
  for (const secret of secrets) assert.ok(!output.includes(secret), `Output contains fixture ${JSON.stringify(secret)}`);
}

test("redacts complete sensitive values recursively and preserves statistics", () => {
  const statistics = {
    max_tokens: 100, input_tokens: 7, output_tokens: 2, total_tokens: 9, prompt_tokens: 7,
    completion_tokens: 2, token_count: 9, cache_read_tokens: 3, cache_creation_tokens: 4, maxOutputTokens: 20,
  };
  const sensitive = [
    "token", "key", "secret", "password", "passwd", "pwd", "Authorization", "auth", "cookie", "set-cookie",
    "credentials", "private_key", "access_key", "client_secret", "apiKey", "apikey", "webhookUrl", "bearer", "dsn",
    "connection_string", "x-api-key", "x-ekd-bridge", "DATABASE_PASSWORD", "MY_SECRET", "OPENAI_API_KEY",
  ];
  const config = Object.fromEntries(sensitive.map((key, i) => [key, i % 2 ? [true, i] : { hidden: i }]));
  const raw = {
    config,
    statistics,
    entries: [{ token: 42, api_key: false, clientSecret: null }, { note: "token=plain fixture with spaces" }],
    payload: JSON.stringify([{ password: { old: "hunter2", new: "hunter3" }, encoded: '{"secret":[1,2],"max_tokens":8}' }]),
    self: null as unknown,
  };
  raw.self = raw;
  const result = redactSensitiveValue(raw);
  assert.deepEqual(result.config, Object.fromEntries(sensitive.map(key => [key, mask])));
  assert.deepEqual(result.statistics, statistics);
  assert.deepEqual(result.entries, [{ token: mask, api_key: mask, clientSecret: mask }, { note: `token=${mask}` }]);
  assert.deepEqual(JSON.parse(result.payload), [{ password: mask, encoded: '{"secret":"[REDACTED]","max_tokens":8}' }]);
  assert.equal(result.self, mask);
  assert.equal(raw.self, raw);
  assert.notDeepEqual(result.config, raw.config);
  const array: unknown[] = [];
  array.push(array);
  assert.deepEqual(redactSensitiveValue(array), [mask]);
});

test("redacts PEM blocks and recognizable credential shapes", () => {
  const pem = "-----BEGIN RSA PRIVATE KEY-----\nYXJ0aWZpY2lhbC1maXh0dXJl\n-----END RSA PRIVATE KEY-----";
  assert.equal(redactSensitiveText(`before\n${pem}\nafter`), `before\n${mask}\nafter`);
  assert.equal(redactSensitiveText(`before\n-----BEGIN PGP PRIVATE KEY BLOCK-----\nfixture\ncontinuation`), `before\n${mask}`);
  assert.equal(redactSensitiveText("Bearer opaque.value~123\nBasic dXNlcjpmaXh0dXJl"), `Bearer ${mask}\nBasic ${mask}`);
  const shapes = [
    "sk-proj-synthetic_0123456789", "ghp_" + "Z".repeat(36), "github_pat_" + "a_0".repeat(20),
    "xoxb-1111111111-2222222222-fixture", "AKIA" + "0".repeat(16), "AIza" + "z0_".repeat(11),
    "hf_" + "a".repeat(34), "npm_" + "0".repeat(36), "ya29." + "x-0".repeat(12),
    "/bot123456789:synthetic-0123456789_Fixture", "eyJhbGciOiJub25lIn0.eyJzdWIiOiJmaXh0dXJlIn0.synthetic",
  ];
  assert.equal(redactSensitiveText(shapes.join("\n")), shapes.map(() => mask).join("\n"));
  const queryKeys = "access_token api_key apikey token secret password passwd pwd key auth sig signature sign credential".split(" ");
  const query = queryKeys.map((key, index) => `${key}=fixture${index}`).join("&");
  const safeQuery = queryKeys.map(key => `${key}=${mask}`).join("&");
  const url = `https://test-user:test-pass@example.test/path?${query}&page=2#pair=opaque-pair&keep=1`;
  const safeUrl = `https://${mask}@example.test/path?${safeQuery}&page=2#pair=${mask}&keep=1`;
  assert.equal(redactSensitiveText(url), safeUrl);
  assert.equal(redactSensitiveText(safeUrl), safeUrl);
});

test("redacts sensitive line values and CLI arguments without parsing quotes", () => {
  const lines = [
    ["OPENAI_API_KEY=arbitrary opaque value, next=visible", "OPENAI_API_KEY="],
    ["MY_SECRET='caterpillar'possum", "MY_SECRET="],
    ["DATABASE_PASSWORD = {[value]} rest", "DATABASE_PASSWORD = "],
    ['{"nested":{"apiKey":{"old":"opaque","new":"opaque"}}}', '{"nested":{"apiKey":'],
    ["input_tokens=9 password: 'one' note: extra", "input_tokens=9 password: "],
    ["Authorization: Bearer opaque-value", "Authorization: "],
    ["curl --api-key=abc fixture endpoint", "curl --api-key="],
    ['curl --pairing-token "tail marker" --verbose', "curl --pairing-token "],
    ["curl --private-key 'alpha'beta", "curl --private-key "],
    ["curl -H 'Authorization: Bearer one two' https://example.test", "curl -H 'Authorization: "],
    ['curl --header="Cookie: sid=opaque" trailing', 'curl --header="Cookie: '],
    ["curl --header 'X-API-Key: opaque' --verbose", "curl --header 'X-API-Key: "],
    ["docker run -e MY_SECRET=opaque image", "docker run -e MY_SECRET="],
    ["docker run --env='MY_SECRET=opaque' next", "docker run --env='MY_SECRET="],
  ];
  for (const [input = "", prefix = ""] of lines) {
    const expected = `${prefix}${mask}\r\nstatus: failed`;
    assert.equal(redactSensitiveText(`${input}\r\nstatus: failed`), expected);
    assert.equal(redactSensitiveText(expected), expected);
  }
  const ordinary = 'input_tokens=7 max_tokens: 100 --total-tokens 7 -H "Content-Type: test" -e LANGUAGE=en';
  assert.equal(redactSensitiveText(ordinary), ordinary);

  for (const [input = "", ...secrets] of [
    ["password: 'first\nTAIL:'suffix from the users', note: failed", "first\nTAIL:'suffix"],
    ['password: "first\nTAIL: " after', "first\nTAIL: "],
    ['password: "unclosed-fixture\nMY_SECRET=second-line-fixture', "unclosed-fixture", "second-line-fixture"],
    ['password: \'piece\'tail and it\'s failed near 5"', "piece", "tail"],
    ['curl "--token=joined"suffix --verbose', "joined", "suffix"],
  ]) assertHidden(redactSensitiveText(input), ...secrets);
});

test("redacts 4,000 nested key/value log lines within 200 ms", () => {
  const log = Array.from({ length: 4000 }, (_, i) =>
    `first: ${"{level: ".repeat(8)}'password': 'fixture-${i}' extra: (x)`,
  ).join("\n");
  redactSensitiveText(log);
  const started = performance.now();
  const clean = redactSensitiveText(log);
  const elapsed = performance.now() - started;
  assert.equal(clean.match(/\[REDACTED\]/g)?.length, 4000);
  assertHidden(clean, "fixture-");
  assert.ok(elapsed < 200, `4,000 lines required ${elapsed.toFixed(1)} ms`);
});

test("host and settings contexts expose synchronous SDK redaction without RPC", async () => {
  const runtime = createPluginRuntime({ slots: {}, request: async () => assert.fail("redaction called the core") });
  try {
    const active = await runtime.activate({
      activate(ctx) {
        assert.ok(ctx.redact);
        assert.equal(ctx.redact.text("passwd=host-fixture"), `passwd=${mask}`);
      },
    }, { id: "redact.test", version: "1", granted: ["ui:settings"], token: "fixture" });
    const page = new FakeDocument().createElement("div");
    const settings = await active.mountSettings({
      renderSettings(ctx, element) {
        assert.ok(ctx.redact);
        element.textContent = ctx.redact.value({ password: "settings-fixture" }).password;
      },
    }, page as unknown as HTMLElement);
    assert.equal(page.children[0]?.textContent, mask);
    settings.dispose();
  } finally {
    runtime.dispose();
  }
});

const sandboxEntries: Array<[string, typeof buildSandboxSrcdoc]> = [["source", buildSandboxSrcdoc]];
if (process.env.PLUGIN_REDACT_TEST_HOST === "1") {
  Object.defineProperty(globalThis, "document", { configurable: true, value: new FakeDocument() });
  try {
    const host = await import(pathToFileURL(resolve("dist-host/enhancement.js")).href) as { buildSandboxSrcdoc: typeof buildSandboxSrcdoc };
    sandboxEntries.push(["minified host", host.buildSandboxSrcdoc]);
  } finally {
    Reflect.deleteProperty(globalThis, "document");
  }
}

for (const [name, buildSrcdoc] of sandboxEntries) {
  test(`iframe bootstrap injects synchronous SDK redaction (${name})`, async () => {
    const srcdoc = buildSrcdoc(`export function mount(ctx, root) {
      const circular = { apiKey: ["array-fixture"], input_tokens: 3 };
      circular.self = circular;
      root.result = JSON.stringify([ctx.redact.text("MY_SECRET=iframe fixture"), ctx.redact.value(circular)]);
    }`, { nonce: "redact-test" });
    const listeners = new Map<string, (event?: unknown) => void>();
    const parent = { postMessage() {} };
    const root: { result?: string } = {};
    const messages: Array<{ type: string }> = [];
    const window = {
      parent,
      addEventListener: (name: string, handler: (event?: unknown) => void) => listeners.set(name, handler),
      removeEventListener: (name: string) => listeners.delete(name),
    };
    const document = { getElementById: () => root };
    const sandbox = vm.createContext({ window, document });
    const scripts = [...srcdoc.matchAll(/<script(?: type="module")?>([\s\S]*?)<\/script>/g)];
    assert.equal(scripts.length, 2);
    for (const [, script = ""] of scripts) vm.runInContext(script, sandbox);
    listeners.get("message")?.({
      source: parent, data: { type: "ekdp:init", nonce: "redact-test" },
      ports: [{ postMessage: (message: { type: string }) => messages.push(message) }],
    });
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.deepEqual(messages.map(event => event.type), ["ekdp:mounted"]);
    assert.deepEqual(JSON.parse(root.result ?? "null"), [`MY_SECRET=${mask}`, { apiKey: mask, input_tokens: 3, self: mask }]);
  });
}

test("Diagnostics uses ctx.redact for session history and report, and accepts sanitized MCP responses", async () => {
  const diagnostics = await import(pathToFileURL(resolve("../plugins/diagnostics/frame.js")).href);
  const runtime = createPluginRuntime({ slots: {}, request: async () => assert.fail("unexpected core call") });
  try {
    await runtime.activate({
      activate(ctx) {
        const page = { messages: [{ id: "m1", role: "assistant", toolCalls: [
          { id: "r1", name: "shell", status: "failed", input: { command: "curl --token=cli-fixture", config: { apiKey: ["nested-fixture"] }, max_tokens: 100 }, error: "permission denied\npassword: history-error-fixture" },
          { id: "r2", name: "shell", status: "failed", retryOf: "r1", input: { command: "curl --token=retry-fixture" }, error: "permission denied\nAuthorization: Bearer retry-error-fixture" },
        ] }] };
        const timeline = diagnostics.extractFailureTimeline({}, [page], [], ctx.redact);
        assert.equal(timeline.length, 2);
        assert.equal(timeline[0].input.config.apiKey, mask);
        assert.equal(timeline[0].input.max_tokens, 100);
        assertHidden(JSON.stringify(timeline), "cli-fixture", "retry-fixture", "nested-fixture", "history-error-fixture", "retry-error-fixture");
        const clusters = diagnostics.clusterFailures(timeline);
        assert.equal(clusters[0].retries.length, 1);
        const coreError = "Authorization: [REDACTED:SECRET_ASSIGNMENT] status: denied";
        const server = diagnostics.normalizeMcpServer({ name: "fixture-mcp", error: coreError });
        const probe = diagnostics.normalizeProbeResult("fixture-mcp", "", { ok: false, error: coreError }, 10);
        assert.equal(server.lastError, coreError);
        assert.equal(probe.error, coreError);
        const report = diagnostics.buildDiagnosticsMarkdown({ session: { title: "token=report-title-fixture" }, clusters, mcpServers: [server] }, ctx.redact);
        assert.match(report, /fixture-mcp/);
        assert.match(report, /折叠重试/);
        assert.match(report, /status: denied/);
        assertHidden(report, "report-title-fixture", "cli-fixture", "retry-fixture", "nested-fixture", "history-error-fixture", "retry-error-fixture");
      },
    }, { id: "redact.diagnostics", version: "1", granted: [], token: "fixture" });
  } finally {
    runtime.dispose();
  }
});

test("Snippets Markdown redacts credentials with the local path toggle on and off", async () => {
  const snippets = await import(pathToFileURL(resolve("../plugins/snippets/renderer.js")).href);
  const redactor = createRedactor();
  const messages = [{
    sessionTitle: "secret=snippet-title-fixture",
    note: "password: 'bookmark-fixture' rest",
    text: 'open "/Users/fixture/My Docs/report.txt" and `C:\\Users\\fixture\\My Docs\\notes.txt`\n--token=snippet-cli-fixture',
  }];
  const withPaths = snippets.buildRedactedMarkdown({ messages }, redactor);
  const withoutPaths = snippets.buildRedactedMarkdown({ messages, redactPaths: false }, redactor);
  for (const { markdown, stats } of [withPaths, withoutPaths]) {
    assertHidden(markdown, "snippet-title-fixture", "bookmark-fixture", "snippet-cli-fixture");
    assert.equal(stats.secretHits, 3);
  }
  assert.equal(withPaths.stats.pathHits, 2);
  assertHidden(withPaths.markdown, "/Users/fixture", "C:\\Users\\fixture");
  assert.equal(withoutPaths.stats.pathHits, 0);
  assert.ok(withoutPaths.markdown.includes("/Users/fixture"));
  assert.ok(withoutPaths.markdown.includes("C:\\Users\\fixture"));
});


test("Snippets activation uses ctx.redact in the bookmark, clipboard and share card flows", async () => {
  const snippets = await import(pathToFileURL(resolve("../plugins/snippets/renderer.js")).href);
  const clipboard: string[] = [];
  const canvasLabels: string[] = [];
  const noop = () => {};
  const context2d = {
    measureText: (label: string) => ({ width: label.length * 7 }),
    fillText: (label: string) => canvasLabels.push(label),
    createLinearGradient: () => ({ addColorStop: noop }),
    scale: noop, fillRect: noop, beginPath: noop, moveTo: noop, arcTo: noop, closePath: noop, fill: noop, stroke: noop,
  };
  class SnippetsDocument extends FakeDocument {
    defaultView = { navigator: { clipboard: { writeText: async (text: string) => { clipboard.push(text); } } } };

    createElement(tag: string): FakeElement {
      const element = super.createElement(tag);
      let value = "";
      Object.defineProperty(element, "textContent", {
        get: () => value,
        set(text: string) {
          value = text;
          element.replaceChildren();
        },
      });
      return Object.assign(element, { appendChild: element.append.bind(element) }, tag === "canvas" ? { getContext: () => context2d } : {});
    }
  }
  const doc = new SnippetsDocument();
  Object.assign(doc.head, { appendChild: doc.head.append.bind(doc.head) });
  const panel = doc.createElement("section");
  doc.body.append(panel);
  const storage = new Map<string, unknown>([["snippets_bookmarks_v1", [
    { id: "saved", sessionTitle: "token=legacy-title", note: "cookie=legacy-note", excerpt: "open /Users/fixture/report.txt\npassword=legacy-value" },
  ]]]);
  const ctx = {
    redact: createRedactor(),
    rightPanel: {
      mount: ({ render }: { render: (root: FakeElement) => () => void }) => ({ dispose: render(panel) }),
    },
    storage: {
      get: async (key: string) => storage.get(key),
      set: async (key: string, value: unknown) => { storage.set(key, value); },
      delete: async (key: string) => { storage.delete(key); },
    },
  };
  let handle = await snippets.activate(ctx);
  const button = (label: string) => {
    const found = panel.querySelectorAll("button").find(element =>
      element.textContent.startsWith(label) || element.children.some(child => child.textContent === label),
    );
    assert.ok(found, `Missing button ${label}`);
    return found;
  };
  const checkbox = (label: string) => {
    const found = panel.querySelectorAll("label").find(element =>
      element.children.some(child => child.textContent.startsWith(label)),
    )?.querySelector("input");
    assert.ok(found, `Missing checkbox ${label}`);
    return found as FakeElement & { checked: boolean };
  };
  const change = (input: ReturnType<typeof checkbox>, checked: boolean) => {
    input.checked = checked;
    input.dispatchEvent({ type: "change", preventDefault: noop, stopPropagation: noop });
  };
  const copyButton = () => button("复制脱敏 Markdown") as FakeElement & { disabled: boolean };
  const reviewCheckbox = () => checkbox("我已复核上方预览");
  try {
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(storage.has("snippets_bookmarks_v1"), false, "migration removes the raw legacy record");
    const index = storage.get("snippets_bookmark_index_v1") as { keys: string[]; slots: string } | undefined;
    assert.deepEqual(index?.keys, ["saved"]);
    const migrated = storage.get(`snippets_bookmark_index_v1:item:saved:${index.slots[0]}`) as { pathsRedacted: boolean; excerpt: string } | undefined;
    assert.ok(migrated);
    assert.equal(migrated.pathsRedacted, true);
    assert.match(migrated.excerpt, /open \[PATH\]/);
    assertHidden(JSON.stringify(migrated), "legacy-title", "legacy-note", "legacy-value", "/Users/fixture");

    button("消息书签").click();
    assert.match(panel.querySelector(".ekdp-snip-preview")?.textContent || "", /password=\[REDACTED\]/);
    button("脱敏导出").click();
    button("已藏书签").click();
    assert.equal(reviewCheckbox().checked, false);
    assert.equal(copyButton().disabled, true);
    copyButton().click();
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(clipboard.length, 0, "unreviewed content must never reach the clipboard");
    change(reviewCheckbox(), true);
    assert.equal(copyButton().disabled, false);
    copyButton().click();
    assert.equal(clipboard.length, 1);
    assert.match(clipboard[0]!, /open \[PATH\]/);
    assertHidden(clipboard[0]!, "legacy-title", "legacy-note", "legacy-value", "/Users/fixture");

    const toggle = checkbox("遮盖文件路径和内网地址");
    assert.equal(toggle.checked, true);
    change(toggle, false);
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(reviewCheckbox().checked, false, "changing export preferences invalidates the review");
    change(reviewCheckbox(), true);
    copyButton().click();
    assert.equal(clipboard.length, 2);
    assert.match(clipboard[1]!, /open \[PATH\]/);
    assertHidden(clipboard[1]!, "legacy-title", "legacy-note", "legacy-value", "/Users/fixture");
    button("对话分享卡 PNG").click();
    assert.ok(canvasLabels.some(label => label.includes("password=[REDACTED]")));
    assertHidden(canvasLabels.join("\n"), "legacy-title", "legacy-note", "legacy-value", "/Users/fixture");

    handle.dispose();
    handle = await snippets.activate(ctx);
    await new Promise<void>(resolve => setImmediate(resolve));
    button("脱敏导出").click();
    assert.equal(checkbox("遮盖文件路径和内网地址").checked, false, "the preference survives reactivation");
  } finally {
    handle.dispose();
  }
});


test("mounted Diagnostics probes MCP and copies a redacted history report", async () => {
  const diagnostics = await import(pathToFileURL(resolve("../plugins/diagnostics/frame.js")).href);
  const doc = new FakeDocument();
  const root = doc.createElement("section");
  doc.body.append(root);
  const requests: string[] = [];
  let clipboard = "";
  let persisted = "";
  const cleanup = diagnostics.mount({
    redact: createRedactor(),
    activeSessionId: () => "session-fixture",
    core: {
      async request(action: string) {
        requests.push(action);
        switch (action) {
          case "sessions.list": return { items: [{ id: "session-fixture", title: "Diagnostics fixture" }] };
          case "sessions.view": return { session: { id: "session-fixture" }, turns: [] };
          case "sessions.history": return { messages: [{
            role: "error", text: "password: history-opaque value", errorCode: "turns.failed",
          }] };
          case "mcp.servers": return { servers: [{ name: "fixture-mcp", transport: "stdio", command: "example", status: "connected" }] };
          case "mcp.test": return { ok: false, error: "Authorization: [REDACTED:SECRET_ASSIGNMENT] diagnostic evidence" };
          case "tools.list": return { items: [] };
          default: return assert.fail(`Unexpected core action ${action}`);
        }
      },
    },
    storage: {
      get: async () => undefined,
      set: async (_key: string, data: unknown) => { persisted = JSON.stringify(data); },
    },
    ui: { copyText: async (value: string) => { clipboard = value; } },
  }, root);
  const click = (label: string) => {
    const button = root.querySelectorAll("button").find(element => element.children.some(child => child.textContent === label));
    assert.ok(button, `Missing button ${label}`);
    button.click();
  };
  try {
    await new Promise<void>(resolve => setImmediate(resolve));
    click("连通测试");
    await new Promise<void>(resolve => setImmediate(resolve));
    click("复制报告");
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(requests.filter(action => action === "mcp.test").length, 1);
    assert.match(persisted, /diagnostic evidence/);
    assert.match(clipboard, /diagnostic evidence/);
    assert.match(clipboard, /password: \[REDACTED\]/);
    assertHidden(clipboard, "history-opaque");
  } finally {
    cleanup();
  }
});

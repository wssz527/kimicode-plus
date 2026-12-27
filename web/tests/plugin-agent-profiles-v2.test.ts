import assert from "node:assert/strict";
import { setImmediate as tick } from "node:timers/promises";
import { test, type TestContext } from "node:test";
import { FakeDocument, FakeElement } from "./helpers/fake-dom.js";

const file = (path: string) => new URL(`../../../../plugins/${path}`, import.meta.url).href;
const agent = await import(file("agent-config/renderer.js"));
const profiles = await import(file("profiles/renderer.js"));
const models = await import(file("agent-config-src/src/model/models.js"));
const rules = await import(file("agent-config-src/src/model/rules.js"));
const timeout = await import(file("agent-config-src/src/model/timeout.js"));
const stores = await import(file("profiles-src/src/services/storage.js"));
const agentSync = await import(file("agent-config-src/src/state/sync.js"));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

class Element extends FakeElement {
  disabled = false;
  draggable = false;
  value = "";
  open = false;
  scrollTop = 0;
  override append(...nodes: (FakeElement | string)[]) {
    super.append(...nodes.map(node => typeof node === "string" ? (this.ownerDocument as Document).createTextNode(node) : node));
  }
  getRootNode() { return this.ownerDocument; }
  focus() { (this.ownerDocument as Document).activeElement = this; }
}

class Document extends FakeDocument {
  activeElement: Element | null = null;
  override createElement(tag: string) {
    const element = new Element(tag);
    element.ownerDocument = this;
    return element;
  }
  createTextNode(text: string) {
    const node = this.createElement("#text");
    node.textContent = text;
    return node;
  }
}

const text = (element: FakeElement): string => element.textContent + element.children.map(text).join("");
function button(root: FakeElement, label: string) {
  const match = root.querySelectorAll("button").find(element => text(element) === label);
  assert.ok(match, `missing ${label}\n${text(root)}`);
  return match as Element;
}
function field(root: FakeElement, label: string) {
  const match = root.querySelectorAll("[aria-label]").find(element => element.getAttribute("aria-label") === label);
  assert.ok(match, `missing ${label}\n${text(root)}`);
  return match as Element;
}
function input(element: Element, value: string) {
  element.value = value;
  element.dispatchEvent({ type: "input", preventDefault() {}, stopPropagation() {} });
}

function kit(doc: Document) {
  type Options = { label?: string; ariaLabel?: string; value?: string; disabled?: boolean; title?: string; description?: string;
    body?: FakeElement; footer?: FakeElement; checked?: boolean; onInput?(value: string): void;
    onChange?(value: string | boolean): void; onClick?(): void };
  function create(tag: string, options: Options = {}) {
    const node = doc.createElement(tag);
    node.textContent = options.label ?? options.title ?? "";
    node.value = options.value ?? "";
    node.disabled = Boolean(options.disabled);
    if (options.ariaLabel) node.setAttribute("aria-label", options.ariaLabel);
    if (options.body) node.append(options.body);
    if (options.footer) node.append(options.footer);
    if (options.onInput) node.addEventListener("input", () => options.onInput?.(node.value));
    if (options.onChange) node.addEventListener("change", () => options.onChange?.(node.value));
    node.addEventListener("click", () => {
      if (node.disabled) return;
      options.onClick?.();
      if (typeof options.checked === "boolean") options.onChange?.(!options.checked);
    });
    return node;
  }
  return {
    createButton: (options: Options) => create("button", options),
    createBadge: (options: Options) => create("span", options),
    createCard: (options: Options) => create("div", options),
    createEmptyState: (options: Options) => create("p", options),
    createInput: (options: Options) => create("input", options),
    createLoadingState: (options: Options) => create("p", options),
    createSelect: (options: Options) => create("select", options),
    createSwitch: (options: Options) => create("button", options),
  };
}

function memory(initial: [string, unknown][] = []) {
  const values = new Map(initial);
  const operations: [string, string][] = [];
  let rejectKey: string | null = null;
  return {
    values, operations,
    reject(key: string) { rejectKey = key; },
    async get(key: string) { operations.push(["get", key]); return structuredClone(values.get(key)); },
    async set(key: string, value: unknown) {
      operations.push(["set", key]);
      if (key === rejectKey) throw new Error("fixture write failed");
      values.set(key, structuredClone(value));
    },
    async delete(key: string) { operations.push(["delete", key]); values.delete(key); },
    async compareAndSet(key: string, previous: unknown, next: unknown) {
      operations.push(["cas", key]);
      if (key === rejectKey) throw new Error("fixture index failed");
      const swapped = JSON.stringify(values.get(key)) === JSON.stringify(previous);
      if (swapped) values.set(key, structuredClone(next));
      return { swapped };
    },
  };
}

const sample = { id: "team", name: "Team", directory: "/repo", applyDefaultModel: true,
  defaultModel: "openrouter/anthropic/claude-sonnet", applyAgentPool: true, applyRules: true,
  agentPool: { entries: [], timeoutSeconds: 1.501 }, rules: [{ decision: "deny", scope: "user", pattern: "write(tmp/*)" }] };
const permission = (revision = "rules-1") => ({ revision, rules: [{ decision: "ask", scope: "user", pattern: "read" }], dangerousCommandGuard: false });
const pool = (revision = "pool-1") => ({ revision, entries: [], defaultModel: "", timeoutMs: 1001, maxStepsPerTurn: 10 });

test("plugin models preserve provider-qualified nested IDs and provider-less keys", () => {
  const index = models.normalizeModelOptions([
    { provider: "openrouter", id: "openrouter/anthropic/claude-sonnet" },
    { provider: "openrouter", id: "anthropic/claude-sonnet" },
    { id: "another/vendor/folder/model" }, { id: "local" },
  ]);
  assert.deepEqual(new Map(index.map((entry: { key: string; model: string }) => [entry.key, entry.model])), new Map([
    ["openrouter/anthropic/claude-sonnet", "anthropic/claude-sonnet"], ["another/vendor/folder/model", "vendor/folder/model"], ["local", "local"],
  ]));
});

test("permission grammar reports the original character and simulates the first matching rule", () => {
  assert.deepEqual(rules.parseRulePattern('  bash(echo "(" && (pwd)) '), { tool: "bash", argument: 'echo "(" && (pwd)' });
  assert.equal(rules.parseRulePattern("  read(()").error.position, 6);
  assert.equal(rules.parseRulePattern("bash(ls))").error.position, 8);
  assert.equal(rules.parseRulePattern("read('x)").error.position, 5);
  assert.equal(rules.parseRulePattern("read(foo\\").error.position, 8);
  assert.ok(rules.validateRulePattern("read(  )"));
  assert.ok(rules.validateRulePattern("wri te(*)"));
  const ordered = [{ pattern: "bash(git *)", decision: "ask" }, { pattern: "bash", decision: "deny" }];
  assert.deepEqual(rules.simulateRules(ordered, "git status"), { index: 0, decision: "ask" });
  assert.deepEqual(rules.simulateRules([...ordered].reverse(), "bash(git status)"), { index: 0, decision: "deny" });
  assert.equal(rules.simulateRules(ordered, "read(src/main.js)").index, -1);
});

test("profiles preserves UNC shares and only matches whole directory components", () => {
  assert.equal(profiles.normalizeDirectoryPath("\\\\SERVER\\SHARE\\..\\Folder\\.\\repo"), "//server/share/folder/repo");
  assert.equal(profiles.normalizeDirectoryPath("//Server/Share"), "//server/share");
  assert.equal(profiles.normalizeDirectoryPath("//server"), "");
  assert.equal(profiles.isDirectoryMatch("//server/share2/repo", "//server/share"), null);
  assert.equal(profiles.isDirectoryMatch("//server/share/repo", "/"), null);
  assert.equal(profiles.isDirectoryMatch("/repo-other", "/repo"), null);
  assert.equal(profiles.isDirectoryMatch("D:\\repo", "C:\\repo"), null);
  assert.equal(profiles.isDirectoryMatch("//Server/Share/Repo", "\\\\server\\share").kind, "prefix");
  assert.equal(profiles.matchProfileForDirectory([{ ...sample, id: "prefix" }, { ...sample, id: "exact", matchMode: "exact" }], "/repo").profile.id, "exact");
});

test("timeout uses exact milliseconds in migration, bounds, diff, write and clear semantics", () => {
  for (const [value, expected] of [["1.5s", 1500], ["1001ms", 1001], ["7200", 7_200_000]]) {
    assert.deepEqual(timeout.parseTimeout(value), { value: expected, error: null });
  }
  for (const value of ["999ms", "7200.001s", "1.5001s", "1.2ms"]) assert.ok(timeout.parseTimeout(value).error);
  assert.equal(timeout.formatTimeout(1501), "1.501 秒");
  const migrated = profiles.normalizeProfile(sample);
  assert.equal(migrated.agentPool.timeoutMs, 1501);
  assert.equal(profiles.buildAgentPoolSetPayload(migrated, "r").timeoutMs, 1501);
  assert.equal(profiles.resolvePoolTimeoutMs({ timeoutMs: 0, timeoutMinutes: 60 }), 0);
  const live = { defaultModel: sample.defaultModel, pool: pool(), rules: permission() };
  assert.equal(profiles.computeProfileDiff(migrated, live).agentPool.targetTimeoutMs, 1501);
  const clear = { ...migrated, agentPool: { entries: [], clearTimeout: true } };
  assert.equal(profiles.computeProfileDiff(clear, live).agentPool.targetTimeoutMs, 0);
  assert.equal(profiles.buildAgentPoolSetPayload(clear, "r").clearTimeout, true);
});

test("storage migrates records before deleting legacy and serializes concurrent changes", async () => {
  const backend = memory([[stores.LEGACY_KEY, [sample]]]);
  const storage = stores.createProfileStorage(backend, profiles.normalizeProfile);
  const loaded = await storage.load();
  assert.equal(loaded.profiles[0].agentPool.timeoutMs, 1501);
  const deletion = backend.operations.findIndex(([op, key]) => op === "delete" && key === stores.LEGACY_KEY);
  assert.ok(deletion > backend.operations.findIndex(([op, key]) => op === "cas" && key === stores.INDEX_KEY));
  assert.deepEqual(backend.operations[deletion - 1], ["get", stores.INDEX_KEY]);
  const recordKey = loaded.index.records[0].key;
  await Promise.all([
    storage.update((items: typeof loaded.profiles) => [...items, profiles.normalizeProfile({ ...sample, id: "copy" })]),
    storage.update((items: typeof loaded.profiles) => items.filter((item: typeof sample) => item.id !== "copy")),
  ]);
  assert.equal((await storage.load()).index.records[0].key, recordKey);
  assert.equal((await storage.load()).profiles.length, 1);
});

test("storage budgets UTF-8 and preserves legacy data when migration fails", async () => {
  const emoji = "😀".repeat(7168);
  assert.equal(stores.serializedBytes(emoji), 28 * 1024 + 2);
  const backend = memory([[stores.LEGACY_KEY, [sample]]]);
  backend.reject(stores.INDEX_KEY);
  const storage = stores.createProfileStorage(backend, profiles.normalizeProfile);
  assert.ok((await storage.load()).migrationError);
  assert.deepEqual(backend.values.get(stores.LEGACY_KEY), [sample]);
  const clean = memory();
  const writer = stores.createProfileStorage(clean, profiles.normalizeProfile);
  await assert.rejects(writer.update(() => [{ ...sample, note: emoji }]), /28 KiB/);
  assert.equal(clean.values.size, 0);
  await writer.update(() => [{ ...sample, note: "界".repeat(8000) }]);
  assert.equal((await writer.load()).profiles.length, 1);
});

async function mountAgent(t: TestContext, request: (action: string, body?: unknown) => Promise<unknown>) {
  const doc = new Document();
  const root = doc.createElement("div");
  doc.body.append(root);
  const cleanup = await agent.renderSettings({ core: { request }, ui: { kit: kit(doc) } }, root);
  t.after(cleanup);
  await tick();
  return { doc, root };
}

test("Agent Config preserves draft revision and contents across another view and a 409", async t => {
  let remote = permission();
  const writes: { revision: string; rules: typeof remote.rules }[] = [];
  const request = async (action: string, body?: unknown) => {
    if (action === "agents.pool.get") return pool();
    if (action === "agents.rules.get") return remote;
    if (action === "models.list") return [];
    assert.equal(action, "agents.rules.set");
    const write = body as (typeof writes)[number];
    writes.push(write);
    if (write.revision !== remote.revision) throw Object.assign(new Error("revision conflict"), { status: 409 });
    remote = { ...remote, revision: "rules-2", rules: write.rules };
    return remote;
  };
  const one = await mountAgent(t, request);
  const two = await mountAgent(t, request);
  assert.equal(button(one.root, "保存权限规则").disabled, true);
  const onePattern = field(one.root, "模式表达式");
  input(onePattern, "read(src/*)");
  assert.equal(button(one.root, "保存权限规则").disabled, false);
  input(field(two.root, "模式表达式"), "read(docs/*)");
  button(two.root, "保存权限规则").click();
  await tick();
  assert.equal(field(one.root, "模式表达式"), onePattern);
  assert.equal(onePattern.value, "read(src/*)");
  button(one.root, "保存权限规则").click();
  await tick();
  assert.deepEqual(writes.map(write => write.revision), ["rules-1", "rules-1"]);
  assert.equal(field(one.root, "模式表达式").value, "read(src/*)");
  button(one.root, "对比差异").click();
  await tick();
  assert.match(text(one.root), /read\(docs\/\*\)/);
  button(one.root, "强制确认：用我的草稿覆盖此版本").click();
  await tick();
  assert.equal(writes.at(-1)?.revision, "rules-2");
  assert.equal(writes.at(-1)?.rules[0]?.pattern, "read(src/*)");
});

test("Agent Config keeps drafts through late reads, validates on input and clears old success messages", async t => {
  const late = deferred<ReturnType<typeof permission>>();
  let useLate = false;
  let modelPayloadWrites = 0;
  const request = async (action: string, body?: unknown) => {
    if (action === "agents.pool.get") return pool();
    if (action === "agents.rules.get") return useLate ? late.promise : permission();
    if (action === "models.list") return [{ provider: "openrouter", id: "anthropic/claude-sonnet" }];
    if (action === "agents.pool.set") {
      modelPayloadWrites += 1;
      assert.equal((body as { timeoutMs: number }).timeoutMs, 1501);
      return { ...pool("pool-2"), timeoutMs: 1501 };
    }
    throw new Error(action);
  };
  const { root } = await mountAgent(t, request);
  useLate = true;
  button(root, "刷新全部").click();
  assert.equal(button(root, "刷新全部").disabled, true);
  input(field(root, "模式表达式"), "read(src/*)");
  late.resolve(permission("rules-2"));
  await tick();
  assert.equal(field(root, "模式表达式").value, "read(src/*)");
  input(field(root, "模式表达式"), "read(()");
  assert.equal(button(root, "保存权限规则").disabled, true);
  assert.match(text(root), /第 5 个字符/);
  input(field(root, "子代理超时"), "1.501s");
  const timeoutSection = root.querySelector('[data-ekdp-ac-section="settings-subagent"]')!;
  const timeoutButton = timeoutSection.querySelectorAll("button").find(candidate => text(candidate) === "保存" && !(candidate as Element).disabled)!;
  timeoutButton.click();
  await tick();
  assert.equal(modelPayloadWrites, 1);
  assert.match(text(root), /已保存为 1.501 秒/);
  input(field(root, "子代理超时"), "1.502s");
  assert.doesNotMatch(text(root), /已保存为 1.501 秒/);
});

function profilesHarness(t: TestContext, initial = [sample], modern = false) {
  const doc = new Document();
  const root = doc.createElement("div");
  doc.body.append(root);
  const storage = memory([[stores.LEGACY_KEY, initial]]);
  const commands = new Map<string, { run(): Promise<unknown> }>();
  const calls: [string, unknown][] = [];
  let model = "old/default";
  const modernPool = {
    poolVersion: 2, revision: "pool-v2", timeoutMs: 1501, maxStepsPerTurn: 10, defaultModel: "",
    entries: [{ key: "openrouter/anthropic/claude-sonnet", desc: "Review", effort: "high" }],
    providers: ["openrouter"], rule: "review first", followMain: true,
  };
  let remotePool: ReturnType<typeof pool> | typeof modernPool = modern ? modernPool : pool();
  let remoteRules = permission();
  const ctx = {
    storage,
    ui: { kit: kit(doc) },
    core: { async request(action: string, body?: unknown) {
      calls.push([action, body]);
      if (action === "sessions.list") return [{ id: "session-1", cwd: "/repo" }];
      if (action === "models.list") return [{ provider: "openrouter", id: "anthropic/claude-sonnet" }];
      if (action === "config.get") return { default_model: model };
      if (action === "config.save") {
        const input = body as { expectedDefaultModel: string; patch: { default_model: string } };
        assert.equal(input.expectedDefaultModel, model);
        model = input.patch.default_model;
        return { default_model: model };
      }
      if (action === "agents.pool.get") return remotePool;
      if (action === "agents.pool.set") {
        const input = body as { revision: string; timeoutMs?: number; clearTimeout?: boolean };
        if (input.revision !== remotePool.revision) throw Object.assign(new Error("revision conflict"), { status: 409 });
        if (modern) {
          const patch = body as Partial<typeof modernPool>;
          assert.equal(patch.poolVersion, 2);
          assert.equal("defaultModel" in patch, false);
          remotePool = { ...modernPool, ...remotePool, ...patch, revision: `${input.revision}+` };
          return { ...remotePool, readbackMatched: true };
        }
        remotePool = { ...pool("pool-applied"), timeoutMs: input.clearTimeout ? 0 : input.timeoutMs ?? remotePool.timeoutMs };
        return remotePool;
      }
      if (action === "agents.rules.get") return remoteRules;
      if (action === "agents.rules.set") {
        const input = body as typeof remoteRules;
        if (input.revision !== remoteRules.revision) throw Object.assign(new Error("revision conflict"), { status: 409 });
        remoteRules = { ...input, revision: "rules-applied" };
        return remoteRules;
      }
      throw new Error(action);
    } },
    rightPanel: { mount(options: { render(element: Element): () => void }) {
      const release = options.render(root);
      return { open() {}, dispose: release };
    } },
    commands: {
      async register(id: string, command: { run(): Promise<unknown> }) { commands.set(id, command); },
      async unregister(id: string) { commands.delete(id); },
    },
  };
  return { doc, root, calls, commands, storage,
    async mount() { const activation = await profiles.activate(ctx); t.after(activation.dispose); await tick(); },
    changePool() { remotePool = pool("pool-external"); },
    state: () => ({ model, remotePool, remoteRules }),
  };
}

test("Profiles stops after a revision conflict and names the already effective scope", async t => {
  const host = profilesHarness(t);
  await host.mount();
  button(host.root, "立即套用").click();
  await tick();
  host.changePool();
  host.calls.length = 0;
  button(host.root, "确认套用预设").click();
  await tick();
  assert.deepEqual(host.calls.slice(0, 4).map(([action]) => action), ["config.get", "config.save", "config.get", "agents.pool.get"]);
  assert.ok(!host.calls.some(([action]) => action === "agents.rules.set" || action === "agents.pool.set"));
  assert.equal(host.state().model, sample.defaultModel);
  assert.match(text(host.root), /已核实生效：默认模型/);
  assert.match(text(host.root), /前一项发生冲突，未写入/);
});

test("Profiles capture notification expires without replacing the active editor field", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const host = profilesHarness(t, []);
  await host.mount();
  await host.commands.get("kimicode-plus.profiles.captureCurrent")!.run();
  const name = field(host.root, "预设名称");
  name.focus();
  input(name, "继续编辑");
  assert.match(text(host.root), /已采集/);
  t.mock.timers.tick(4501);
  assert.equal(field(host.root, "预设名称"), name);
  assert.equal(host.doc.activeElement, name);
  assert.equal(name.value, "继续编辑");
  assert.doesNotMatch(text(host.root), /已采集/);
});

for (const [name, plugin] of [["agent-config", agent], ["profiles", profiles]] as const) {
  test(`${name} cleans up commands that register after deactivation`, async () => {
    const arrived = deferred<undefined>();
    const started = deferred<string>();
    let cleanup!: () => void;
    const registered: string[] = [];
    const removed: string[] = [];
    const activating = plugin.activate({
      onDispose(release: () => void) { cleanup = release; },
      commands: {
        async register(id: string) { registered.push(id); started.resolve(id); await arrived.promise; },
        async unregister(id: string) { removed.push(id); },
      },
    });
    const id = await started.promise;
    cleanup();
    arrived.resolve(undefined);
    await activating;
    assert.deepEqual(registered, [id]);
    assert.deepEqual(removed, [id]);
  });
}


test("Agent Config updates rule order and simulated outcome without rendering a pool list", async t => {
  const { root } = await mountAgent(t, async action => {
    if (action === "agents.pool.get") return { ...pool(), entries: [{ key: "absent/model", desc: "用途" }] };
    if (action === "agents.rules.get") return { ...permission(), rules: [
      { decision: "ask", scope: "user", pattern: "write(src/*)" },
      { decision: "allow", scope: "user", pattern: "write" },
    ] };
    throw new Error(action);
  });
  assert.equal(root.querySelector(".ekdp-ac-pool-card"), null);
  input(field(root, "模拟命令或工具调用"), "write(src/app.js)");
  assert.match(text(root), /命中第 1 条 · 确认/);
  const initialRows = root.querySelectorAll(".ekdp-ac-rule-row");
  assert.equal(initialRows[0]!.classList.contains("is-rule-match"), true);
  assert.equal(button(initialRows[0]!, "上移").disabled, true);
  button(initialRows[0]!, "下移").click();
  await tick();
  assert.match(text(root), /命中第 1 条 · 放行/);
  assert.equal((root.querySelectorAll('[aria-label="模式表达式"]')[0] as Element).value, "write");
});

test("Profiles writes and independently reads back clearTimeout and ordered rules", async t => {
  const host = profilesHarness(t, [{ ...sample, agentPool: { entries: [], timeoutSeconds: 1.501, clearTimeout: true } } as typeof sample]);
  await host.mount();
  button(host.root, "立即套用").click();
  await tick();
  host.calls.length = 0;
  button(host.root, "确认套用预设").click();
  await tick();
  assert.deepEqual(host.calls.slice(0, 9).map(([action]) => action), [
    "config.get", "config.save", "config.get", "agents.pool.get", "agents.pool.set", "agents.pool.get",
    "agents.rules.get", "agents.rules.set", "agents.rules.get",
  ]);
  assert.equal(host.state().remotePool.timeoutMs, 0);
  assert.equal(host.state().remoteRules.rules[0]?.pattern, "write(tmp/*)");
  assert.match(text(host.root), /已核对超时已清除（模型池未改动）/);
});

test("Profiles reports a failed preference save, rolls the switch back, and retains the open history", async t => {
  const host = profilesHarness(t);
  await host.mount();
  host.storage.reject(stores.SETTINGS_KEY);
  const details = host.root.querySelector(".pf-details") as Element;
  details.open = true;
  const scroll = host.root.querySelector(".pf-scroll") as Element;
  scroll.scrollTop = 18;
  button(host.root, "切项目自动提示").click();
  await tick();
  assert.match(text(host.root), /开关保存失败，已恢复为开启/);
  assert.equal((host.root.querySelector(".pf-details") as Element).open, true);
  assert.equal(scroll.scrollTop, 18);
});

test("Profiles stops activation before mounting when a storage read resolves after disposal", async () => {
  const pending = deferred<undefined>();
  let cleanup!: () => void;
  let mounted = false;
  const activation = profiles.activate({
    onDispose(release: () => void) { cleanup = release; },
    storage: { get: () => pending.promise },
    rightPanel: { mount() { mounted = true; } },
  });
  cleanup();
  pending.resolve(undefined);
  assert.equal((await activation).status, "disposed");
  assert.equal(mounted, false);
});

test("4N review regressions: profiles editor focus on fetchModels, list diff badge, empty computeProfileDiff ms fields, and agent-config same-panel sequential save", async t => {
  const emptyDiff = profiles.computeProfileDiff(null, null);
  assert.equal(emptyDiff.agentPool.currentTimeoutMs, 0);
  assert.equal(emptyDiff.agentPool.targetTimeoutMs, null);

  let releaseModels: (() => void) | null = null;
  let delayModels = false;
  const doc = new Document();
  const root = doc.createElement("div");
  doc.body.append(root);
  const storage = memory([[stores.LEGACY_KEY, [sample]]]);
  const ctx = {
    storage,
    ui: { kit: kit(doc) },
    core: {
      async request(action: string) {
        if (action === "sessions.list") return [{ id: "session-1", cwd: "/repo" }];
        if (action === "models.list") {
          if (delayModels) {
            return await new Promise(resolve => {
              releaseModels = () => resolve([{ provider: "openrouter", id: "anthropic/claude-sonnet" }]);
            });
          }
          return [{ provider: "openrouter", id: "anthropic/claude-sonnet" }];
        }
        if (action === "config.get") return { default_model: "old/default" };
        if (action === "agents.pool.get") return pool();
        if (action === "agents.rules.get") return permission();
        throw new Error(action);
      },
    },
    rightPanel: {
      mount(options: { render(element: Element): () => void }) {
        const release = options.render(root);
        return { open() {}, dispose: release };
      },
    },
    commands: { async register() {}, async unregister() {} },
  };
  const activation = await profiles.activate(ctx);
  t.after(activation.dispose);
  await tick();
  assert.match(text(root), /项差异|已一致/, "list card must render cached diff badge");
  delayModels = true;
  button(root, "编辑").click();
  await tick();
  const nameInput = root.querySelector("input") as Element | null;
  assert.ok(nameInput);
  nameInput.focus();
  (releaseModels as (() => void) | null)?.();
  await tick();
  assert.equal(root.querySelector("input"), nameInput, "async fetchModels must not replace editor input DOM");

  let remote = permission("rev-1");
  let revSeq = 1;
  let conflicts = 0;
  const agentView = await mountAgent(t, async (action, body) => {
    if (action === "agents.pool.get") return pool();
    if (action === "agents.rules.get") return remote;
    if (action === "models.list") return [];
    if (action === "agents.rules.set") {
      const write = body as { revision: string; rules?: typeof remote.rules; dangerousCommandGuard?: boolean };
      if (write.revision !== remote.revision) {
        conflicts += 1;
        throw Object.assign(new Error("revision conflict"), { status: 409 });
      }
      revSeq += 1;
      remote = {
        ...remote,
        revision: `rev-${revSeq}`,
        rules: write.rules ?? remote.rules,
        dangerousCommandGuard: write.dangerousCommandGuard ?? remote.dangerousCommandGuard,
      };
      return remote;
    }
    throw new Error(action);
  });
  const patternInput = field(agentView.root, "模式表达式");
  input(patternInput, "Bash(git diff*)");
  button(agentView.root, "启用危险命令防护").click();
  await tick();
  button(agentView.root, "保存权限规则").click();
  await tick();
  assert.equal(conflicts, 0, "same-panel toggleGuard then saveRules must not self-conflict");
});

test("4N re-review regression: BroadcastChannel filters same-window echo but delivers cross-window updates with matching sourceId", async t => {
  const channels = new Set<FakeBC>();
  const posted: unknown[] = [];
  class FakeBC {
    name: string;
    onmessage: ((ev: { data: unknown }) => void) | null = null;
    closed = false;
    constructor(name: string) {
      this.name = name;
      channels.add(this);
    }
    postMessage(data: unknown) {
      posted.push(data);
      for (const peer of [...channels]) {
        if (peer !== this && !peer.closed && peer.name === this.name) {
          peer.onmessage?.({ data });
        }
      }
    }
    close() {
      this.closed = true;
      channels.delete(this);
    }
  }
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    BroadcastChannel: FakeBC,
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() { return true; },
  };
  t.after(() => {
    if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = prevWindow;
    channels.clear();
  });

  let agentNotified = 0;
  const unsub = agentSync.subscribeToChanges("pool", "slot-1", () => { agentNotified += 1; });
  t.after(unsub);
  agentSync.notifyChange("pool", "slot-1");
  assert.equal(agentNotified, 0, "same-window self-echo must be filtered");
  const foreign = new FakeBC("kimicode-plus.config-refresh");
  foreign.postMessage({ scope: "pool", sourceId: "slot-1", originId: "ac-other-window" });
  foreign.close();
  assert.equal(agentNotified, 1, "cross-window update with same sourceId must still be delivered");

  const host = profilesHarness(t);
  await host.mount();
  posted.length = 0;
  button(host.root, "立即套用").click();
  await tick();
  button(host.root, "确认套用预设").click();
  await tick();
  const pfBroadcast = posted.find(item => (item as { sourceId?: string })?.sourceId === profiles.PLUGIN_ID) as { sourceId?: string; originId?: string } | undefined;
  assert.ok(pfBroadcast?.originId, "profiles broadcast must include per-window originId");
  const afterApplyReads = host.calls.filter(([action]) => action === "sessions.list").length;
  await new Promise(resolve => setTimeout(resolve, 420));
  assert.equal(host.calls.filter(([action]) => action === "sessions.list").length, afterApplyReads, "profiles same-window broadcast must not self-refresh");
  const foreignPf = new FakeBC("kimicode-plus.config-refresh");
  foreignPf.postMessage({ sourceId: profiles.PLUGIN_ID, originId: "pf-other-window" });
  foreignPf.close();
  await new Promise(resolve => setTimeout(resolve, 420));
  assert.ok(host.calls.filter(([action]) => action === "sessions.list").length > afterApplyReads, "profiles cross-window broadcast with same PLUGIN_ID must refresh");
});

test("Final audit regression: discarding rules preserves top-level unknown fields without id/rest injection, and discarding one limit draft preserves the other", async t => {
  let remotePool = {
    revision: "pool-r1",
    entries: [{ key: "openrouter/anthropic/claude-sonnet", desc: "主力" }],
    defaultModel: "openrouter/anthropic/claude-sonnet",
    timeoutMs: 120_000,
    maxStepsPerTurn: 50,
  };
  let remoteRules = {
    revision: "rules-r1",
    rules: [{
      decision: "ask",
      scope: "user",
      pattern: "read",
      reason: "原始说明",
      customMeta: { source: "team", level: 2 },
      priority: 99,
    }],
    dangerousCommandGuard: true,
  };
  const savedRulesPayloads: Array<Record<string, unknown>> = [];

  const view = await mountAgent(t, async (action, body) => {
    if (action === "agents.pool.get") return structuredClone(remotePool);
    if (action === "agents.rules.get") return structuredClone(remoteRules);
    if (action === "models.list") return [{ provider: "openrouter", id: "anthropic/claude-sonnet" }];
    if (action === "agents.rules.set") {
      const write = body as { revision: string; rules: Array<Record<string, unknown>> };
      savedRulesPayloads.push(...write.rules);
      remoteRules = { ...remoteRules, revision: "rules-r2", rules: write.rules as typeof remoteRules.rules };
      return structuredClone(remoteRules);
    }
    throw new Error(action);
  });

  // Editing or discarding one runtime limit draft must not wipe the other limit draft or touch pool fields.
  const limitSection = view.root.querySelector('[data-ekdp-ac-section="settings-subagent"]')!;
  assert.ok(limitSection);
  assert.equal(limitSection.querySelector(".ekdp-ac-pool-list"), null);
  assert.equal(limitSection.querySelector(".ekdp-ac-pool-card"), null);
  const timeoutInput = () => field(limitSection, "子代理超时");
  const stepsInput = () => field(limitSection, "单轮最大步数");
  assert.equal(timeoutInput().value, "120");
  assert.equal(stepsInput().value, "50");

  input(stepsInput(), "80");
  assert.equal(field(limitSection, "单轮最大步数"), stepsInput());
  const stepsDiscardBtn = limitSection.querySelectorAll("button").find(btn => text(btn).trim() === "放弃修改" && !(btn as Element).disabled);
  assert.ok(stepsDiscardBtn, "steps discard button should be enabled after editing steps");
  stepsDiscardBtn.click();
  await tick();
  assert.equal(field(limitSection, "单轮最大步数").value, "50");

  input(timeoutInput(), "240");
  input(stepsInput(), "80");
  const discardButtons = limitSection.querySelectorAll("button").filter(btn => text(btn).trim() === "放弃修改" && !(btn as Element).disabled);
  assert.equal(discardButtons.length, 2);
  discardButtons[0]!.click();
  await tick();
  assert.equal(field(limitSection, "子代理超时").value, "120", "discarding timeout draft restores saved timeout");
  assert.equal(field(limitSection, "单轮最大步数").value, "80", "discarding timeout draft must not wipe steps draft");
  const remainingDiscard = limitSection.querySelectorAll("button").find(btn => text(btn).trim() === "放弃修改" && !(btn as Element).disabled) as Element;
  remainingDiscard.click();
  await tick();
  assert.equal(field(limitSection, "单轮最大步数").value, "50");

  // P1-1: Edit rule pattern, click rules "放弃修改", then edit & save -> verify top-level customMeta/priority intact with no id/rest
  const rulesSection = view.root.querySelector('[data-ekdp-ac-section="settings-permissions"]');
  assert.ok(rulesSection);
  input(field(rulesSection, "模式表达式"), "write(tmp/*)");
  const rulesDiscardBtn = button(rulesSection, "放弃修改");
  assert.equal(rulesDiscardBtn.disabled, false);
  rulesDiscardBtn.click();
  await tick();
  assert.equal(field(rulesSection, "模式表达式").value, "read");
  assert.match(text(rulesSection), /customMeta/);
  assert.match(text(rulesSection), /priority/);
  assert.doesNotMatch(text(rulesSection), /保留扩展字段：[^]*\bid\b/);

  // Now make a real edit and save to verify serialized payload sent to agents.rules.set
  input(field(rulesSection, "模式表达式"), "read(src/*)");
  button(rulesSection, "保存权限规则").click();
  await tick();
  assert.equal(savedRulesPayloads.length, 1);
  const saved = savedRulesPayloads[0]!;
  assert.equal(saved.pattern, "read(src/*)");
  assert.deepEqual(saved.customMeta, { source: "team", level: 2 });
  assert.equal(saved.priority, 99);
  assert.equal("id" in saved, false, "internal row id must never leak into agents.rules.set payload");
  assert.equal("rest" in saved, false, "internal rest wrapper must never nest into agents.rules.set payload");
});


test("Agent Config activate mounts only agent-permissions and never agent-subagent", async t => {
  const slots: string[] = [];
  const commands = new Map<string, { title: string; run(): Promise<void> }>();
  const mountedRoots: FakeElement[] = [];
  const dispose = await agent.activate({
    ui: {
      kit: kit(new Document()),
      mountSettingsSlot(name: string, render: (el: FakeElement) => (() => void) | void) {
        slots.push(name);
        const doc = new Document();
        const el = doc.createElement("div");
        doc.body.append(el);
        const release = render(el);
        mountedRoots.push(el);
        return { dispose: () => release?.() };
      },
      async openSettings() {},
    },
    commands: {
      async register(id: string, command: { title: string; run(): Promise<void> }) { commands.set(id, command); },
      async unregister(id: string) { commands.delete(id); },
    },
  });
  t.after(dispose);
  assert.deepEqual(slots, ["agent-permissions"]);
  assert.equal(slots.includes("agent-subagent"), false);
  assert.ok(commands.has("kimicode-plus.agent-config.open"));
});

test("Agent Config renderSettings renders only runtime limits and permission rules without pool controls", async t => {
  const actions: string[] = [];
  const { root } = await mountAgent(t, async (action: string) => {
    actions.push(action);
    if (action === "agents.pool.get") {
      return { ...pool("pool-live"), entries: [{ key: "provider/model-a", desc: "主力" }, { key: "provider/model-b", desc: "审查" }], defaultModel: "provider/model-a" };
    }
    if (action === "agents.rules.get") return permission("rules-live");
    throw new Error(`unexpected request: ${action}`);
  });

  assert.equal(text(root).includes("子代理模型池"), false);
  assert.doesNotMatch(text(root), /配置子代理可用模型池|优先级顺位/);
  assert.equal(root.querySelector(".ekdp-ac-pool-list"), null);
  assert.equal(root.querySelector(".ekdp-ac-pool-card"), null);
  assert.equal(root.querySelectorAll("select").filter(node => text(node).includes("选择模型")).length, 0);
  assert.throws(() => button(root, "保存模型池"), /missing 保存模型池/);
  assert.throws(() => button(root, "添加模型"), /missing 添加模型/);

  assert.equal(field(root, "子代理超时").value, String(pool().timeoutMs / 1000));
  assert.equal(field(root, "单轮最大步数").value, "10");
  assert.ok(root.querySelector('[data-ekdp-ac-section="settings-permissions"]'));
  assert.match(text(root), /危险命令防护/);
  assert.match(text(root), /权限规则与运行上限/);
  assert.match(text(root), /模型选择请使用官方「子智能体」设置/);
  assert.deepEqual([...new Set(actions)].sort(), ["agents.pool.get", "agents.rules.get"]);
});

test("Agent Config runtime limit saves never send entries, defaultModel or clearPool and keep sibling drafts", async t => {
  let remote = { ...pool("pool-1"), timeoutMs: 60_000, maxStepsPerTurn: 40 };
  const payloads: Array<Record<string, unknown>> = [];
  const { root } = await mountAgent(t, async (action, body) => {
    if (action === "agents.pool.get") return structuredClone(remote);
    if (action === "agents.rules.get") return permission();
    if (action === "agents.pool.set") {
      const patch = body as Record<string, unknown>;
      payloads.push(structuredClone(patch));
      assert.equal("entries" in patch, false);
      assert.equal("defaultModel" in patch, false);
      assert.equal("clearPool" in patch, false);
      assert.equal("models.list" in patch, false);
      remote = {
        ...remote,
        revision: `pool-${payloads.length + 1}`,
        timeoutMs: patch.clearTimeout ? 0 : typeof patch.timeoutMs === "number" ? patch.timeoutMs : remote.timeoutMs,
        maxStepsPerTurn: typeof patch.maxStepsPerTurn === "number" ? patch.maxStepsPerTurn : remote.maxStepsPerTurn,
      };
      return structuredClone(remote);
    }
    throw new Error(action);
  });

  const limits = root.querySelector('[data-ekdp-ac-section="settings-subagent"]')!;
  input(field(limits, "单轮最大步数"), "77");
  input(field(limits, "子代理超时"), "2.5s");
  const saveButtons = limits.querySelectorAll("button").filter(btn => text(btn) === "保存" && !(btn as Element).disabled);
  assert.equal(saveButtons.length, 2);
  saveButtons[0]!.click();
  await tick();
  assert.deepEqual(payloads, [{ revision: "pool-1", timeoutMs: 2500 }]);
  assert.equal(field(limits, "子代理超时").value, "2.5");
  assert.equal(field(limits, "单轮最大步数").value, "77", "saving timeout must preserve unsaved steps draft");

  const stepsSave = limits.querySelectorAll("button").find(btn => text(btn) === "保存" && !(btn as Element).disabled) as Element;
  stepsSave.click();
  await tick();
  assert.deepEqual(payloads[1], { revision: "pool-2", maxStepsPerTurn: 77 });
  assert.match(text(limits), /已保存为 77 步并读回核对/);

  input(field(limits, "子代理超时"), "");
  const timeoutSectionButtons = limits.querySelectorAll("button").filter(btn => text(btn) === "保存" && !(btn as Element).disabled);
  timeoutSectionButtons[0]!.click();
  await tick();
  assert.deepEqual(payloads[2], { revision: "pool-3", clearTimeout: true });
  assert.equal(field(limits, "子代理超时").value, "");
});

for (const conflict of [false, true]) test(`Agent Config ${conflict ? "stops after a same-field timeout conflict" : "retries timeout once after an unrelated 409"} and preserves other drafts`, async t => {
  let remote: { revision: string; entries: Array<{ key: string; desc: string }>; defaultModel: string; timeoutMs: number; maxStepsPerTurn: number } = { ...pool("pool-1"), timeoutMs: 30_000, maxStepsPerTurn: 20 };
  const setPayloads: Array<Record<string, unknown>> = [];
  let poolReads = 0;
  const { root } = await mountAgent(t, async (action, body) => {
    if (action === "agents.pool.get") {
      poolReads += 1;
      return structuredClone(remote);
    }
    if (action === "agents.rules.get") return permission();
    if (action === "agents.pool.set") {
      const patch = body as Record<string, unknown>;
      setPayloads.push(structuredClone(patch));
      if (patch.revision !== remote.revision) {
        throw Object.assign(new Error("revision conflict"), { status: 409, code: "AGENT_CONFIG_CONFLICT" });
      }
      remote = {
        ...remote,
        revision: "pool-after-retry",
        timeoutMs: patch.clearTimeout ? 0 : typeof patch.timeoutMs === "number" ? patch.timeoutMs : remote.timeoutMs,
      };
      return structuredClone(remote);
    }
    throw new Error(action);
  });

  const limits = root.querySelector('[data-ekdp-ac-section="settings-subagent"]')!;
  input(field(limits, "单轮最大步数"), "99");

  remote = {
    ...remote,
    revision: "pool-official-changed",
    entries: [{ key: "provider/official-model", desc: "官方设置改的新模型" }],
    defaultModel: "provider/official-model",
    timeoutMs: conflict ? 45_000 : 30_000,
  };

  input(field(limits, "子代理超时"), "3.25s");
  const timeoutSave = limits.querySelectorAll("button").find(btn => text(btn) === "保存" && !(btn as Element).disabled) as Element;
  timeoutSave.click();
  await tick();

  if (conflict) {
    assert.deepEqual(setPayloads, [{ revision: "pool-1", timeoutMs: 3250 }]);
    assert.equal(remote.timeoutMs, 45_000);
    assert.equal(field(limits, "单轮最大步数").value, "99");
    return;
  }
  assert.deepEqual(setPayloads, [
    { revision: "pool-1", timeoutMs: 3250 },
    { revision: "pool-official-changed", timeoutMs: 3250 },
  ]);
  assert.equal(poolReads, 2, "409 retry must re-read agents.pool.get exactly once before the single retry");
  for (const patch of setPayloads) {
    assert.equal("entries" in patch, false);
    assert.equal("defaultModel" in patch, false);
    assert.equal("clearPool" in patch, false);
  }
  assert.equal(remote.entries[0]?.key, "provider/official-model", "retry must not overwrite the official pool model");
  assert.match(text(limits), /已保存为 3.25 秒并读回核对/);
  assert.equal(field(limits, "单轮最大步数").value, "99", "unsaved steps draft survives timeout save and 409 retry");
});

test("Agent Config 409 retry never loops when concurrent writers keep advancing revision and clears timeout cleanly", async t => {
  let remote = { ...pool("pool-1"), timeoutMs: 30_000, maxStepsPerTurn: 20 };
  const setPayloads: Array<Record<string, unknown>> = [];
  let poolReads = 0;
  const { root } = await mountAgent(t, async (action, body) => {
    if (action === "agents.pool.get") {
      poolReads += 1;
      if (poolReads > 1) remote = { ...remote, revision: `pool-read-${poolReads}` };
      return structuredClone(remote);
    }
    if (action === "agents.rules.get") return permission();
    if (action === "agents.pool.set") {
      const patch = body as Record<string, unknown>;
      setPayloads.push(structuredClone(patch));
      throw Object.assign(new Error("409 conflict"), { status: 409 });
    }
    throw new Error(action);
  });

  const limits = root.querySelector('[data-ekdp-ac-section="settings-subagent"]')!;
  input(field(limits, "子代理超时"), "");
  const timeoutSave = limits.querySelectorAll("button").find(btn => text(btn) === "保存" && !(btn as Element).disabled) as Element;
  timeoutSave.click();
  await tick();

  assert.equal(setPayloads.length, 2, "must attempt initial save plus at most one retry");
  assert.deepEqual(setPayloads[0], { revision: "pool-1", clearTimeout: true });
  assert.deepEqual(setPayloads[1], { revision: "pool-read-2", clearTimeout: true });
  assert.equal(poolReads, 2);
  assert.equal(field(limits, "子代理超时").value, "", "unsaved clear draft stays in input on repeated conflict");
  assert.match(text(limits), /版本冲突/);
});

// Exercise the source-level profile transactions alongside the built plugins.
await import(new URL("../../../tests/profiles-pool-v2.mjs", import.meta.url).href);

test("Profiles capture, edit, preview, apply and undo an ordered v2 pool from the panel", async t => {
  const host = profilesHarness(t, [], true);
  await host.mount();
  await host.commands.get("kimicode-plus.profiles.captureCurrent")!.run();
  const original = structuredClone(host.state().remotePool);
  input(field(host.root, "预设名称"), "Review profile");
  input(field(host.root, "第 1 个候选用途说明"), "Code review");
  input(field(host.root, "第 1 个候选思考档位"), "medium");
  button(host.root, "保存预设").click();
  await tick();
  button(host.root, "立即套用").click();
  await tick();
  assert.match(text(host.root), /Code review/);
  assert.match(text(host.root), /medium/);
  assert.deepEqual(host.state().remotePool, original);
  button(host.root, "确认套用预设").click();
  await tick();
  assert.deepEqual(host.state().remotePool.entries, [{key: "openrouter/anthropic/claude-sonnet", desc: "Code review", effort: "medium"}]);
  button(host.root, "撤销这次切换").click();
  await tick();
  button(host.root, "确认撤销这次切换").click();
  await tick();
  assert.deepEqual({ ...host.state().remotePool, revision: original.revision }, original);
  assert.equal(host.calls.filter(([name]) => name === "agents.pool.set").length, 2);
});

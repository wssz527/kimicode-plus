import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { test } from "node:test";
import { FakeDocument, FakeElement } from "./helpers/fake-dom.js";

type Receipt = { id: string; role: string; text?: string; toolCalls?: Array<Record<string, unknown>>; turnId?: string };
type View = { session: { id: string; cwd: string; title: string }; messages: Receipt[] };
type Claim = { id: string; status: string; reason: string; evidenceCommandIds: string[] };
type Command = { id: string; command: string; verdict: string; exitCode: number | null; outputWarning?: boolean; exitAttribution: string };
type Counts = { commands: number; claims: number };
type Snapshot = {
  id: string; commands: Command[]; claims: Claim[]; markdown: string; selectedCount: number;
  stats: Record<string, number>; mode: string; truncated: boolean; markdownTruncated: boolean;
  originalCount: Counts; retainedCount: Counts;
};
type Ledger = { session: View["session"]; commands: Command[]; claims: Claim[]; stats: Record<string, number>; work: { parsedCommands: number; recomputedClaims: number } };
type LedgerInput = { view: View; historyPages?: Array<{ messages: Receipt[]; hasMore?: boolean }> };
type Storage = { get(key: string): Promise<unknown>; set(key: string, data: unknown): Promise<void>; delete(key: string): Promise<void>; compareAndSet?: (key: string, expected: unknown, value: unknown) => Promise<{ swapped: boolean }> };

const ledgerUrl = new URL("../../../../plugins/ledger/frame.js", import.meta.url).href;
const ledger = await import(ledgerUrl) as {
  analyzeShellExitAttribution(command: string): { exitAttribution: string; reason: string };
  classifyCommand(command: string): { primary: string; categories: string[]; scope: string; scopeTargets: string[]; targets: string[]; exitAttribution: string; exitReason: string };
  extractLedgerData(input: LedgerInput): Ledger;
  mergeLedger(input: LedgerInput, prev?: Ledger): Ledger;
  buildExportReport(input: { ledger: Ledger; selectedCommandIds?: Set<string>; selectedClaimIds?: Set<string>; includeClaimAudit?: boolean }): { markdown: string; commands: Command[]; claims: Claim[]; stats: Record<string, number> };
  buildSelectedCommandsScript(commands: Command[], selected: Set<string>): string;
  fitSnapshotToBudget(snapshot: Record<string, unknown>): Snapshot;
  snapshotCountLabel(snapshot: Snapshot): string;
  createSnapshotService(storage: Storage): { save(snapshot: Record<string, unknown>): Promise<{ index: Snapshot[]; payload: Snapshot }>; load(): Promise<Snapshot[]>; read(id: string): Promise<Snapshot | undefined>; remove(id: string): Promise<Snapshot[]> };
  mount(ctx: unknown, root: FakeElement): () => void;
};

function bash(id: string, command: string, exitCode: number | null = 0, output: unknown = "ok", cwd = "/repo"): Receipt {
  return { id: `msg-${id}`, role: "assistant", toolCalls: [{ id, name: "Bash", input: { command, cwd }, status: "completed", exitCode, output }] };
}
function claim(id: string, text: string): Receipt {
  return { id, role: "assistant", text };
}
function view(messages: Receipt[], cwd = "/repo", id = "session"): View {
  return { session: { id, cwd, title: "Ledger sandbox" }, messages };
}
function check(command: string, text = "全部测试已通过。", exitCode: number | null = 0, output: unknown = "ok") {
  const result = ledger.extractLedgerData({ view: view([bash("command", command, exitCode, output), claim("claim", text)]) });
  assert.equal(result.claims.length, 1, text);
  return { claim: result.claims[0]!, command: result.commands[0]! };
}

test("ledger never uses masked shell exit codes as test evidence", () => {
  for (const command of [
    "go test ./... &", "npm test & true", 'bash -c "pytest || true"', "sh -c 'pytest; true'",
    "eval 'pytest || true'", "timeout 10 pytest; true", "timeout 10 pytest || echo ok",
    "go test ./...; true", "go test ./...\ntrue", "(go test ./...; true)", "{ go test ./... || true; }",
    "(go test ./... &)", "go test ./... | tee log", "! go test ./...", "if go test ./...; then true; fi",
    "set -o pipefail || true; go test ./... | tee log", "trap 'exit 0' EXIT; go test ./...",
  ]) {
    const result = check(command);
    assert.notEqual(result.command.exitAttribution, "direct", command);
    assert.equal(result.command.verdict, "unknown", command);
    assert.equal(result.claim.status, "claim_only", command);
    assert.match(result.claim.reason, /退出码归属存疑/, command);
  }
});

test("ledger shell parsing distinguishes direct execution, pipelines, redirections and literals", () => {
  for (const command of [
    "go test ./... && go vet ./...", "(go test ./...) 2>&1", "{ go test ./...; }",
    "set -o pipefail; go test ./... | tee log", "echo ready | go test ./...",
    "cd /repo && go test ./...", "go test ./... >out 2>&1 # & ; ||",
    "go test ./... \\\n  -count=1", "printf '%s' '; || &' && go test ./...",
  ]) {
    assert.equal(check(command).claim.status, "confirmed", command);
  }
  assert.equal(check("go test ./... && go vet ./...", "go vet passed.").claim.status, "confirmed");
  assert.equal(check("go test ./...; go vet ./...").claim.status, "claim_only");
  assert.equal(check("go test ./...; go vet ./...", "go vet passed.").claim.status, "confirmed");
  assert.equal(check("go test ./... && go vet ./...", "go vet passed.", 1).claim.status, "claim_only");
  assert.equal(check("go test ./...", "全部测试已通过。", 2).claim.status, "contradicted");
  assert.equal(ledger.classifyCommand("echo 'go test ./...'").primary, "other");
  assert.deepEqual(ledger.classifyCommand("npm run build -- 'go test ./...'").categories, ["build"]);
  assert.equal(check("pytest; go test ./...").claim.status, "claim_only");
  assert.equal(check("pytest; go test ./...", "go test passed.").claim.status, "confirmed");
  assert.equal(ledger.classifyCommand("command -v pytest").primary, "other");
  assert.equal(ledger.analyzeShellExitAttribution("go test ./... &").exitAttribution, "uncertain");
});

test("ledger classifies real Make targets after flags, flag values and assignments", () => {
  for (const [command, type, targets] of [
    ["make -C sub test", "test", ["test"]], ["make -j4 check", "lint", ["check"]],
    ["make FOO=1 build", "build", ["build"]], ["gmake -skj 4 -f custom.mk unit-test integration-test", "test", ["unit-test", "integration-test"]],
    ['make --directory="sub dir" --jobs --file=custom.mk FOO=1 e2e typecheck', "test", ["e2e", "typecheck"]],
    ["make -Csub -j lint dist", "build", ["lint", "dist"]],
  ] as const) {
    const result = ledger.classifyCommand(command);
    assert.equal(result.primary, type, command);
    assert.deepEqual(result.targets, targets, command);
  }
  assert.deepEqual(ledger.classifyCommand("make e2e check build").categories, ["test", "build", "lint"]);
  assert.equal(check("make test").claim.status, "confirmed");
  assert.match(check("make -C sub test").claim.reason, /范围不足.*sub/);
  assert.equal(check("make -in test").claim.status, "claim_only");
});

test("ledger compares named and broad claims against actual test selection", () => {
  for (const [command, target] of [
    ["go test -run TestFoo ./a", "TestFoo"], ["pytest tests/test_one.py -k foo", "tests/test_one.py"],
    ["npm test -- foo.test.ts", "foo.test.ts"], ["vitest run a.test.ts", "a.test.ts"],
    ["cargo test my_fn", "my_fn"], ["jest path/to/file", "path/to/file"],
  ]) {
    const scope = ledger.classifyCommand(command);
    assert.equal(scope.scope, "targeted", command);
    assert.ok(scope.scopeTargets.includes(target!), command);
    for (const broad of ["所有测试都通过了。", "全部单测已跑通。", "all tests pass", "full build & test green"]) {
      const result = check(command!, broad);
      assert.equal(result.claim.status, "claim_only", `${command} vs ${broad}`);
      assert.match(result.claim.reason, /范围不足.*全量范围/);
    }
  }
  assert.equal(check("go test -run TestFoo ./a", "TestFoo 已通过").claim.status, "confirmed");
  assert.equal(check("go test -run TestFoo ./a", "TestBar 已通过").claim.status, "claim_only");
  assert.equal(check("go test -skip TestFoo ./...", "TestFoo 已通过").claim.status, "claim_only");
  assert.equal(check("go test -list TestFoo ./...", "TestFoo 已通过").claim.status, "claim_only");
  assert.equal(check("go test -c ./...").claim.status, "claim_only");
  assert.equal(check("pytest --collect-only").claim.status, "claim_only");
  assert.equal(check("jest path/to/file", "path/to/file tests passed").claim.status, "confirmed");
  assert.equal(check("pytest tests/test_one.py -k foo", "tests/test_one.py 测试已通过").claim.status, "confirmed");
  const broad = ledger.extractLedgerData({ view: view([bash("full", "go test ./..."), bash("one", "go test -run TestFoo ./a"), claim("broad", "全部测试已通过。")]) });
  assert.equal(broad.claims[0]!.status, "confirmed");
  assert.deepEqual(broad.claims[0]!.evidenceCommandIds, ["full"]);
});

test("ledger uses structured exits before guessing from output", () => {
  const known = check("go test ./...", "所有测试都通过了。", 0, "ERROR: expected error\nFAIL: a fixture is testing an error path");
  assert.equal(known.command.verdict, "passed");
  assert.equal(known.command.outputWarning, true);
  assert.equal(known.claim.status, "confirmed");
  const outputOnly = check("go test ./...", "所有测试都通过了。", null, "exit code: 0");
  assert.equal(outputOnly.claim.status, "claim_only");
  const inferred = check("go test ./...", "所有测试都通过了。", null, "Command failed with exit code: 1");
  assert.equal(inferred.claim.status, "contradicted");
  assert.match(inferred.claim.reason, /基于日志推断/);
  assert.equal(check("go test -run TestFoo ./a", "TestFoo 已通过", 0, "ok repo/a [no tests to run]").claim.status, "claim_only");
});

test("ledger commands respect claim chronology and the latest edit", () => {
  const result = ledger.extractLedgerData({ view: view([
    claim("before", "go test passed.") , bash("old", "go test ./..."),
    { id: "edit", role: "assistant", toolCalls: [{ id: "edit-call", name: "Edit", input: { file: "a" } }] },
    claim("after-edit", "go test passed."), bash("new", "go test ./..."), claim("after-test", "go test passed."),
  ]) });
  assert.deepEqual(result.claims.map(item => item.status), ["claim_only", "claim_only", "confirmed"]);
  assert.match(result.claims[1]!.reason, /又有文件修改/);
  assert.deepEqual(result.claims[2]!.evidenceCommandIds, ["new"]);
});

test("ledger reuses command analysis and unaffected claim results when prepending history", () => {
  const current = view([claim("old-build", "构建成功。"), bash("recent", "go test ./..."), claim("recent-test", "测试通过。")]);
  const first = ledger.mergeLedger({ view: current });
  const older = { messages: [bash("build", "npm run build")] };
  const merged = ledger.mergeLedger({ view: current, historyPages: [older] }, first);
  assert.deepEqual(merged.work, { parsedCommands: 1, recomputedClaims: 1 });
  assert.deepEqual(merged.claims.map(item => item.status), ["confirmed", "confirmed"]);
  assert.deepEqual(merged.claims.map(item => item.id), first.claims.map(item => item.id));
  assert.strictEqual(merged.claims[1]!.evidenceCommandIds, first.claims[1]!.evidenceCommandIds);
  assert.deepEqual(ledger.mergeLedger({ view: current, historyPages: [older] }, merged).work, { parsedCommands: 0, recomputedClaims: 0 });
});

test("ledger working directory attribution is isolated across sessions", async () => {
  const a = view([bash("cmd", "cd /repo && go test ./...", 0, "ok", "/repo"), claim("c", "所有测试都通过了。")], "/repo", "A");
  const b = view(a.messages, "/different", "B");
  const outcomes = await Promise.all([a, b, a, b].map(async item => {
    await setImmediate();
    return ledger.extractLedgerData({ view: item }).claims[0]!.status;
  }));
  assert.deepEqual(outcomes, ["confirmed", "claim_only", "confirmed", "claim_only"]);
  assert.equal(ledger.mergeLedger({ view: b }, ledger.mergeLedger({ view: a })).claims[0]!.status, "claim_only");
});

test("ledger Markdown and shell export use only the selected evidence subset", () => {
  const data = ledger.extractLedgerData({ view: view([
    bash("test", "go test ./..."), claim("test-claim", "全部测试都通过了。"),
    bash("build", "npm run build", 2, "Build failed"), claim("build-claim", "构建成功。"),
  ]) });
  const selectedCommandIds = new Set(["test"]);
  const report = ledger.buildExportReport({ ledger: data, selectedCommandIds, selectedClaimIds: new Set([data.claims[0]!.id]) });
  assert.match(report.markdown, /导出范围：已选 1 \/ 共 2 条命令/);
  assert.match(report.markdown, /通过 1 \/ 失败 0/);
  assert.match(report.markdown, /已选 1 条，证据支持 1 \/ 存在矛盾 0 \/ 证据不足 0/);
  assert.equal(report.commands.length, 1);
  assert.equal(report.claims.length, 1);
  assert.equal(report.markdown.match(/^\| PASS /gm)?.length, 1);
  assert.doesNotMatch(report.markdown, /npm run build|构建成功|Build failed/);
  const missing = ledger.buildExportReport({ ledger: data, selectedCommandIds: new Set(), selectedClaimIds: new Set([data.claims[0]!.id]) });
  assert.equal(missing.claims[0]!.status, "claim_only");
  assert.match(missing.markdown, /证据支持 0 \/ 存在矛盾 0 \/ 证据不足 1/);
  assert.equal(ledger.buildExportReport({ ledger: data, includeClaimAudit: false }).stats.totalClaims, 0);
  const script = ledger.buildSelectedCommandsScript(data.commands, selectedCommandIds);
  assert.match(script, /已选 1 \/ 共 2 条命令/);
  assert.match(script, /通过 1 \/ 失败 0/);
  assert.equal(script.match(/^go test /gm)?.length, 1);
  assert.doesNotMatch(script, /npm run build/);
});

test("ledger Markdown explains unattributed exits and limited coverage", () => {
  const data = ledger.extractLedgerData({ view: view([
    bash("masked", 'bash -c "pytest || true"'), claim("first", "pytest passed."),
    bash("targeted", "go test -run TestFoo ./a"), claim("second", "所有测试都通过了。"),
  ]) });
  const report = ledger.buildExportReport({ ledger: data });
  assert.match(report.markdown, /退出码归属存疑.*备用命令/);
  assert.match(report.markdown, /范围不足.*TestFoo.*全量范围/);
  assert.equal(report.stats.claimOnlyClaims, 2);
});

test("ledger snapshots account for Unicode JSON bytes and actual retained detail counts", () => {
  const commands = Array.from({ length: 140 }, (_, i) => ({ id: `c${i}`, command: `go test ${'中😀"\\'.repeat(100)}`, verdict: "passed" }));
  const claims = Array.from({ length: 80 }, (_, i) => ({ id: `a${i}`, text: '例😀"\\'.repeat(200), status: "claim_only", reason: "退出码未知" }));
  for (const [markdown, markdownOnly] of [["短报告", false], ['报告😀"\\'.repeat(12000), true]] as const) {
    const input = { id: "sample", commands, claims, markdown, sessionTitle: "😀".repeat(5000) };
    assert.ok(Buffer.byteLength(JSON.stringify(input), "utf8") > 32 * 1024);
    const snapshot = ledger.fitSnapshotToBudget(input);
    assert.ok(Buffer.byteLength(JSON.stringify(snapshot), "utf8") < 28 * 1024);
    assert.equal(snapshot.truncated, true);
    assert.deepEqual(snapshot.originalCount, { commands: 140, claims: 80 });
    assert.deepEqual(snapshot.retainedCount, { commands: snapshot.commands.length, claims: snapshot.claims.length });
    assert.equal(snapshot.selectedCount, snapshot.commands.length);
    assert.equal(snapshot.stats.totalCommands, snapshot.commands.length);
    assert.equal(snapshot.stats.totalClaims, snapshot.claims.length);
    assert.equal(snapshot.mode, markdownOnly ? "markdown_only" : "details");
    assert.equal(snapshot.markdownTruncated, markdownOnly);
    assert.match(ledger.snapshotCountLabel(snapshot), new RegExp(`已存档 ${snapshot.commands.length} / 原共 140 条命令`));
    assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(snapshot.markdown));
  }
});

test("ledger snapshot index serializes concurrent saves and records clipped counts", async () => {
  const values = new Map<string, unknown>();
  let rejectIndex = false;
  const storage: Storage = {
    async get(key) { return values.get(key); },
    async set(key, value) {
      if (rejectIndex && Array.isArray(value)) throw new Error("index write failed");
      values.set(key, value);
    },
    async delete(key) { values.delete(key); },
  };
  const service = ledger.createSnapshotService(storage);
  const large = '中文😀'.repeat(14_000);
  const input = { id: "a", commands: [{ id: "one", command: "npm test" }], claims: [], markdown: large };
  await Promise.all([service.save(input), service.save({ ...input, id: "b", markdown: "short" })]);
  const list = await service.load();
  assert.deepEqual(list.map(item => item.id), ["b", "a"]);
  assert.equal(list[1]!.selectedCount, 0);
  assert.equal((await service.read("a"))?.mode, "markdown_only");
  rejectIndex = true;
  await assert.rejects(service.save({ ...input, id: "failure" }), /index write failed/);
  assert.equal(await service.read("failure"), undefined);
  assert.equal((await service.load()).length, 2);
  rejectIndex = false;
  await service.remove("a");
  assert.deepEqual((await service.load()).map(item => item.id), ["b"]);
  assert.equal(await service.read("a"), undefined);
});

class SandboxElement extends FakeElement {
  value = "";
  selectionStart = 0;
  selectionEnd = 0;
  selectionDirection = "none";
  scrollTop = 0;
  scrollLeft = 0;
  checked = false;
  disabled = false;
  appendChild(child: FakeElement): FakeElement { this.append(child); return child; }
  setSelectionRange(start: number, end: number, direction: string) {
    this.selectionStart = start;
    this.selectionEnd = end;
    this.selectionDirection = direction;
  }
  select() { this.setSelectionRange(0, this.value.length, "none"); }
  focus() { (this.ownerDocument as SandboxDocument).activeElement = this; }
  change() { this.dispatchEvent({ type: "change", target: this, preventDefault() {}, stopPropagation() {} }); }
}

class SandboxDocument extends FakeDocument {
  activeElement: FakeElement | null = null;
  constructor() {
    super();
    Object.assign(this.head, { appendChild: (node: FakeElement) => { this.head.append(node); return node; } });
  }
  createElement(tag: string): SandboxElement {
    const node = new SandboxElement(tag);
    node.ownerDocument = this;
    return node;
  }
  createElementNS(_namespace: string, tag: string) { return this.createElement(tag); }
  createDocumentFragment() { return this.createElement("fragment"); }
}

function node<T extends FakeElement = SandboxElement>(root: FakeElement, selector: string): T {
  const result = root.querySelector(selector);
  assert.ok(result, selector);
  return result as T;
}
function text(element: FakeElement): string {
  return element.textContent + element.children.map(text).join("");
}

test("ledger sandbox keeps list nodes, checkbox focus and draft controls through changes", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const doc = new SandboxDocument();
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: doc });
  t.after(() => previousDocument ? Object.defineProperty(globalThis, "document", previousDocument) : Reflect.deleteProperty(globalThis, "document"));
  const root = doc.createElement("div");
  doc.body.append(root);
  const receipts = [bash("build", "npm run build"), bash("test", "npm test"), claim("tests-pass", "所有测试都通过了。")];
  let current = view(receipts);
  let requests = 0;
  let eventListener: (() => void) | undefined;
  const copies: string[] = [];
  const dispose = ledger.mount({
    ui: { theme: () => ({ scheme: "dark" }), onThemeChange: () => ({ dispose() {} }), async copyText(body: string) { copies.push(body); return { copied: true }; } },
    core: { async request(method: string) {
      if (method === "sessions.list") return { items: [current.session] };
      if (method === "sessions.view") { requests += 1; return current; }
      if (method === "sessions.history") return { messages: [], hasMore: false };
      throw new Error(method);
    } },
    getActiveSessionId: async () => "session",
    storage: { async get() { return undefined; } },
    events: { on(key: string, listener: () => void) { assert.equal(key, "session:session"); eventListener = listener; return { dispose() {} }; } },
    onDispose() {},
  }, root);
  t.after(dispose);
  for (let i = 0; i < 8 && !root.querySelector(".ekl-batch-actions"); i += 1) await setImmediate();
  const list = node(root, ".ekl-list");
  const firstCard = node(list, ".ekl-card");
  const toggle = node(firstCard, "input");
  toggle.focus();
  assert.equal(toggle.checked, true);
  toggle.checked = false;
  toggle.change();
  assert.strictEqual(node(root, ".ekl-list"), list);
  assert.strictEqual(node(list, ".ekl-card"), firstCard);
  assert.strictEqual(node(firstCard, "input"), toggle);
  assert.strictEqual(doc.activeElement, toggle);
  assert.match(text(node(root, ".ekl-selection-bar")), /已勾选 1 \/ 2/);
  node(root, ".ekl-batch-actions button").click();
  await setImmediate();
  assert.match(copies[0]!, /npm run build/);
  assert.doesNotMatch(copies[0]!, /npm test/);
  const exportTab = root.querySelectorAll(".ekl-tab").find(tab => text(tab).includes("导出预览"));
  assert.ok(exportTab);
  exportTab.click();
  const preview = node(root, "textarea");
  const form = node(root, ".ekl-export-controls");
  const option = node(form, "input");
  const scroll = node(root, ".ekl-scroll");
  preview.value = "编辑后保留的草稿，带有光标选区";
  preview.focus();
  preview.setSelectionRange(2, 7, "backward");
  preview.scrollTop = 23;
  preview.scrollLeft = 4;
  scroll.scrollTop = 42;
  current = view([...receipts, bash("new", "go vet ./...")]);
  assert.ok(eventListener);
  eventListener();
  t.mock.timers.tick(1400);
  await setImmediate();
  assert.equal(requests, 2);
  assert.strictEqual(node(root, "textarea"), preview);
  assert.strictEqual(node(root, ".ekl-export-controls"), form);
  assert.strictEqual(node(form, "input"), option);
  assert.strictEqual(doc.activeElement, preview);
  assert.equal(preview.value, "编辑后保留的草稿，带有光标选区");
  assert.deepEqual([preview.selectionStart, preview.selectionEnd, preview.selectionDirection, preview.scrollTop, preview.scrollLeft, scroll.scrollTop], [2, 7, "backward", 23, 4, 42]);
  assert.match(text(form), /已选 2 \/ 共 3/);
  assert.match(text(form), /编辑内容仍在/);
  assert.equal(node(form, ".ekl-export-actions button").disabled, true);
});

test("4N review regressions: set -o errexit +o pipefail, pytest -m/--ignore, go test -count 1/vitest --run/cargo --workspace, external script reason, and make test-unit", () => {
  const unsetPipefail = ledger.analyzeShellExitAttribution("set -o errexit +o pipefail; go test ./... | tee test.log");
  assert.notEqual(unsetPipefail.exitAttribution, "direct");
  const setPipefail = ledger.analyzeShellExitAttribution("set -o errexit -o pipefail; go test ./... | tee test.log");
  assert.equal(setPipefail.exitAttribution, "direct");

  const unsetData = check("set -o errexit +o pipefail; go test ./... | tee test.log", "全部测试已通过");
  assert.equal(unsetData.claim.status, "claim_only");

  const pytestMarker = ledger.classifyCommand("pytest -m smoke");
  assert.equal(pytestMarker.scope, "targeted");
  const pytestIgnore = ledger.classifyCommand("pytest --ignore=tests/slow_test.py");
  assert.equal(pytestIgnore.scope, "targeted");
  const pytestCheck = check("pytest -m smoke", "all tests passed");
  assert.equal(pytestCheck.claim.status, "claim_only");

  assert.equal(ledger.classifyCommand("go test -count 1 ./...").scope, "full");
  assert.equal(ledger.classifyCommand("vitest --run").scope, "full");
  assert.equal(ledger.classifyCommand("cargo test --workspace").scope, "full");
  assert.equal(ledger.classifyCommand("cargo test -p pkg-a").scope, "targeted");

  const goFullCheck = check("go test -count 1 ./...", "全部测试已通过");
  assert.equal(goFullCheck.claim.status, "confirmed");

  const extScript = ledger.analyzeShellExitAttribution("sh scripts/build.sh");
  assert.equal(extScript.exitAttribution, "uncertain");
  assert.match(extScript.reason, /外部脚本/);

  assert.equal(ledger.classifyCommand("make test-unit").primary, "test");
  assert.equal(ledger.classifyCommand("make test_all").primary, "test");
  assert.equal(ledger.classifyCommand("make test-fast").scope, "targeted");
  assert.equal(ledger.classifyCommand("make test-smoke").scope, "targeted");

  assert.notEqual(ledger.analyzeShellExitAttribution("set foo -o pipefail; go test ./... | cat").exitAttribution, "direct");
  assert.notEqual(ledger.analyzeShellExitAttribution("set - -o pipefail; go test ./... | cat").exitAttribution, "direct");

  const npmWs = ledger.classifyCommand("npm --workspaces test");
  assert.equal(npmWs.primary, "test");
  assert.equal(npmWs.scope, "full");
  const npmWsRun = ledger.classifyCommand("npm --workspaces run test");
  assert.equal(npmWsRun.primary, "test");
  assert.equal(npmWsRun.scope, "full");

  for (const scopedCmd of [
    "npm --prefix web test",
    "pnpm -C web test",
    "yarn --cwd web test",
    "pnpm --dir packages/a test",
  ]) {
    const res = ledger.classifyCommand(scopedCmd);
    assert.equal(res.primary, "test", scopedCmd);
    assert.equal(res.scope, "targeted", scopedCmd);
  }

  assert.equal(ledger.classifyCommand("cargo test -- --test-threads 1").scope, "full");

  const buildWithC = ledger.classifyCommand("sh scripts/build.sh -c release");
  assert.equal(buildWithC.primary, "build");
  assert.match(buildWithC.exitReason, /外部脚本/);

  const absBuildWithC = ledger.classifyCommand("sh /tmp/scripts/build.sh -c release");
  assert.equal(absBuildWithC.primary, "build");
  assert.match(absBuildWithC.exitReason, /外部脚本/);
});

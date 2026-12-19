import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { test, type TestContext } from "node:test";
import { FakeDocument, type FakeElement } from "./helpers/fake-dom.js";

const pass = await import(new URL("../../../../plugins/pass/renderer.js", import.meta.url).href);
const cwd = "/workspace/project";
const rule = { cwd, presets: ["tests", "readonly", "build_lint"] };
const verdict = (command: string) => pass.evaluateCommand(command, { pass: rule, targetCwd: cwd });

test("literal filters reach the appropriate policy while expansions and operators require manual approval", () => {
  for (const [command, expression] of [
    ['go test -run "TestA|TestB"', "TestA|TestB"],
    ['pytest -k "foo or bar"', "foo or bar"],
  ]) {
    assert.equal(pass.tokenizeCommand(command).tokens.at(-1).value, expression);
    assert.equal(verdict(command).code, "PROJECT_EXECUTION_REQUIRES_CONFIRMATION");
  }
  assert.equal(verdict("rg 'alpha|beta' .").allowed, true);
  assert.equal(verdict("rg 'literal $(text)' .").allowed, true);
  for (const command of [
    "rg $(whoami)", 'rg "${PATTERN}"', 'rg "`date`"', "rg $PATTERN", "rg x | rg y",
    "rg x || pwd", "rg x && pwd", "rg x; pwd", "rg x 2> out", "rg <(pwd)", "rg *", "rg x\npwd", "rg [a-z]",
  ]) {
    assert.equal(verdict(command).code, "SHELL_METACHAR_BLOCKED", command);
  }
  for (const command of ['rg "unfinished', "rg x \\"]) assert.equal(verdict(command).code, "PARSE_ERROR", command);
  assert.equal(verdict("rg x /workspace/other").code, "PATH_ESCAPE_BLOCKED");
});

test("Git uses subcommand-specific read-only flags and denies external helpers even through custom rules", () => {
  for (const command of [
    "git --version", "git --no-pager rev-parse --verify HEAD", "git --no-pager remote get-url origin",
    "git --no-pager branch --list --remotes", "git --no-pager log --no-show-signature --oneline -3",
    "git --no-pager diff --cached --no-ext-diff --no-textconv --ignore-submodules=all --stat",
  ]) assert.equal(verdict(command).allowed, true, command);
  for (const command of [
    "git -c core.fsmonitor=false --no-optional-locks status", "git --exec-path=/tmp/bin --version",
    "git --no-pager log --oneline", "git --no-pager log --ext-diff", "git --no-pager show --no-patch --textconv",
    "git --no-pager grep --open-files-in-pager hit", "git --no-pager branch --delete old",
    "git --no-pager difftool --no-ext-diff --no-textconv", "git --no-pager mergetool --no-ext-diff --no-textconv",
    "git --no-pager remote --list", "git --no-pager diff --cached --ext-diff --no-textconv --ignore-submodules=all",
  ]) {
    assert.equal(verdict(command).allowed, false, command);
    assert.equal(pass.sanitizeCustomPrefixes(command).rejected.length, 1, command);
  }
  for (const command of ["npm test", "make", "pytest", "go build", "cargo test", "npm run lint", "node --check x.js"]) {
    assert.equal(verdict(command).code, "PROJECT_EXECUTION_REQUIRES_CONFIRMATION", command);
    assert.equal(pass.sanitizeCustomPrefixes(command).rejected.length, 1, command);
  }
});

test("custom prefixes preserve literal token boundaries and enforce count and byte limits", () => {
  const text = `rg -e 'one two'`;
  const check = pass.sanitizeCustomPrefixes([text, `rg '中${"🙂".repeat(70)}'`]);
  assert.deepEqual(check.valid, [text]);
  assert.match(check.rejected[0].reason, /UTF-8/);
  const custom = { cwd, presets: [], customPrefixes: check.valid };
  assert.equal(pass.evaluateCommand(`rg -e 'one two' README.md`, { pass: custom }).allowed, true);
  assert.equal(pass.evaluateCommand("rg -e one two README.md", { pass: custom }).allowed, false);
  const many = pass.sanitizeCustomPrefixes(Array.from({ length: 30 }, (_, index) => `rg q${index}`));
  assert.equal(many.valid.length, 24);
  assert.match(many.rejected[0].reason, /24/);
});

type Value = Record<string, unknown>;
class PassDocument extends FakeDocument {
  visibilityState = "visible";
  createTextNode(text: string) {
    const element = this.createElement("text-node");
    element.textContent = text;
    return element;
  }
}

const key = "pass.guardState:s1";
const safe = { id: "read", toolName: "Shell", command: "rg 'one|two' .", cwd };
function startStorage() {
  const records = new Map<string, unknown>();
  let conflicts = 0;
  const storage = {
    async get(name: string) { return structuredClone(records.get(name)); },
    async list(prefix: string) { return [...records.keys()].filter(name => name.startsWith(prefix)); },
    async set(name: string, value: unknown) { records.set(name, structuredClone(value)); },
    async delete(name: string) { records.delete(name); },
    async compareAndSet(name: string, expected: unknown, value: unknown) {
      let current = records.get(name);
      if (name === key && conflicts > 0) {
        conflicts -= 1;
        current = { ...current as Value, approvedCount: Number((current as Value).approvedCount) + 1 };
        records.set(name, current);
      }
      const swapped = JSON.stringify(expected) === JSON.stringify(current);
      if (swapped) records.set(name, structuredClone(value));
      return { swapped, current: structuredClone(records.get(name)), found: records.has(name) };
    },
  };
  return { storage, records, conflict(count: number) { conflicts = count; } };
}

async function mount(t: TestContext, storage: unknown, approvals: Value[], approvalError?: Error, plugin = pass, sessionCwd = cwd) {
  const doc = new PassDocument();
  const panel = doc.createElement("div");
  doc.body.append(panel);
  const submitted: Value[] = [];
  const commands = new Map<string, (value: unknown) => Promise<unknown>>();
  const instance = await plugin.activate({
    storage,
    activeSessionId: () => "s1",
    core: { async request(action: string, payload: Value) {
      if (action === "sessions.view") return { session: { id: "s1", cwd: sessionCwd, title: "Project" }, approvals };
      assert.equal(action, "sessions.approve");
      submitted.push(payload);
      if (approvalError) throw approvalError;
      return {};
    } },
    rightPanel: { mount(def: { render(element: FakeElement): () => void }) { return { dispose: def.render(panel) }; } },
    commands: { async register(id: string, command: { run(value: unknown): Promise<unknown> }) { commands.set(id, command.run); } },
  });
  t.after(() => instance.dispose());
  await setImmediate();
  return {
    doc, panel, submitted, instance,
    async issue() { panel.querySelector("[data-ekdp-pass-issue-btn]")!.click(); await setImmediate(); },
    async revoke() { return commands.get(pass.COMMAND_REVOKE)!({ sessionId: "s1" }); },
    async refresh() { panel.querySelector('[aria-label="刷新"]')!.click(); await setImmediate(); },
  };
}

const findButton = (node: FakeElement, label: string) => node.querySelectorAll("button").find(button => button.textContent === label);

test("issue only auto-approves the read-only command and sends the full host guard", async t => {
  const shared = startStorage();
  const ui = await mount(t, shared.storage, [safe, { ...safe, id: "test", command: 'go test -run "TestA|TestB"' }]);
  await ui.issue();
  assert.deepEqual(ui.submitted.map(item => item.interactionId), ["read"]);
  const active = shared.records.get(key) as Value;
  const guard = ui.submitted[0].passGuard as Value;
  assert.equal(guard.storageKey, key);
  assert.equal(guard.passId, active.passId);
  assert.equal(guard.allowedRoot, cwd);
  assert.equal(guard.workingDir, cwd);
  assert.equal(guard.truncated, false);
  assert.equal(active.approvedCount, 1);
  assert.equal(active.blockedCount, 1);
});

test("an exhausted CAS writes a shared revoked record and restart never restores the stale active guard", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const shared = startStorage();
  const first = await mount(t, shared.storage, []);
  await first.issue();
  shared.conflict(12);
  assert.deepEqual(await first.revoke(), { revoked: false, sessionId: "s1" });
  const before = shared.records.get(key) as Value;
  assert.equal(before.status, "active");
  const markerKey = `pass.revoked:${encodeURIComponent(String(before.passId))}`;
  assert.equal((shared.records.get(markerKey) as Value).revoked, true);
  first.instance.dispose();
  const freshPlugin = await import(new URL("../../../../plugins/pass/renderer.js?fresh-window", import.meta.url).href);
  const restarted = await mount(t, shared.storage, [safe], undefined, freshPlugin);
  assert.equal(restarted.submitted.length, 0);
  assert.ok(findButton(restarted.panel, "重试同步"));
  t.mock.timers.tick(1000);
  await setImmediate();
  assert.equal((shared.records.get(key) as Value).status, "active");
  t.mock.timers.tick(2000);
  await setImmediate();
  assert.equal((shared.records.get(key) as Value).status, "revoked");
  assert.equal(shared.records.has(markerKey), false);
});

test("storage probe failure blocks issuance and legacy restoration, while metadata refresh preserves the editor", async t => {
  const shared = startStorage();
  const first = await mount(t, shared.storage, []);
  const input = first.panel.querySelector("textarea");
  assert.ok(input);
  await first.refresh();
  assert.equal(first.panel.querySelector("textarea"), input);
  await first.issue();
  first.instance.dispose();
  const noCAS = { ...shared.storage, compareAndSet: undefined };
  const legacy = await mount(t, noCAS, [safe]);
  const issue = legacy.panel.querySelector("[data-ekdp-pass-issue-btn]") as FakeElement & { disabled: boolean };
  assert.equal(issue.disabled, true);
  assert.equal(legacy.submitted.length, 0);
  assert.ok(legacy.panel.querySelectorAll("div").some(node => node.textContent.includes("缺少存储 CAS")));
});

test("an unknown approval receipt suppresses retries and appears in the audit", async t => {
  const shared = startStorage();
  const error = Object.assign(new Error("delivery unknown"), { status: 504 });
  const ui = await mount(t, shared.storage, [safe], error);
  await ui.issue();
  await ui.refresh();
  assert.equal(ui.submitted.length, 1);
  assert.ok(ui.panel.querySelectorAll("p").some(node => node.textContent.includes("审批提交结果未知")));
});


test("timer text updates in place, and hidden panels still expire once", async t => {
  t.mock.timers.enable({ apis: ["Date", "setInterval", "setTimeout"], now: new Date("2026-11-18T08:30:00Z") });
  const shared = startStorage();
  const ui = await mount(t, shared.storage, []);
  const tenMinutes = findButton(ui.panel, "10 分钟");
  assert.ok(tenMinutes);
  tenMinutes.click();
  await ui.issue();
  const timer = ui.panel.querySelector("[data-ekdp-pass-hero-timer]");
  assert.ok(timer);
  const initial = timer.textContent;
  t.mock.timers.tick(1000);
  assert.equal(ui.panel.querySelector("[data-ekdp-pass-hero-timer]"), timer);
  assert.notEqual(timer.textContent, initial);
  ui.doc.visibilityState = "hidden";
  const hiddenLabel = timer.textContent;
  t.mock.timers.tick(1000);
  assert.equal(timer.textContent, hiddenLabel);
  t.mock.timers.setTime(Date.now() + 600_000);
  t.mock.timers.tick(1000);
  await setImmediate();
  assert.equal(ui.panel.querySelector("[data-ekdp-pass-hero-timer]"), null);
  const audit = shared.records.get("pass.auditLog") as Value[];
  assert.equal(audit.filter(entry => entry.outcome === "expired").length, 1);
});

test("Windows lexer preserves backslashes, blocks escaped/UNC/drive-relative paths, and forwards intact Windows paths to passGuard", async t => {
  const winCwd = "C:\\workspace\\project";
  const winPass = { cwd: winCwd, presets: ["readonly"] };
  const winVerdict = (command: string) => pass.evaluateCommand(command, { pass: winPass, targetCwd: winCwd });

  const tokenized = pass.tokenizeCommand("cat C:\\Windows\\win.ini", { windows: true });
  assert.equal(tokenized.ok, true);
  assert.deepEqual(tokenized.tokens.map((item: { value: string }) => item.value), ["cat", "C:\\Windows\\win.ini"]);

  for (const command of [
    "cat C:\\Windows\\win.ini",
    "cat ..\\secret.txt",
    "rg foo \\\\evil-server\\share\\file",
    "cat \\Windows\\win.ini",
    "cat D:secret.txt",
  ]) {
    const res = winVerdict(command);
    assert.equal(res.allowed, false, command);
    assert.equal(res.code, "PATH_ESCAPE_BLOCKED", command);
  }
  for (const command of [
    'cat "C:\\workspace\\project\\a.txt"',
    "cat 'src\\a.txt'",
    "cat %USERPROFILE%\\secret.txt",
  ]) {
    const res = winVerdict(command);
    assert.equal(res.allowed, false, command);
    assert.equal(res.code, "SHELL_METACHAR_BLOCKED", command);
  }

  assert.equal(winVerdict("cat src\\app.ts").allowed, true);
  assert.equal(winVerdict("cat C:\\workspace\\project\\src\\app.ts").allowed, true);

  const shared = startStorage();
  const ui = await mount(t, shared.storage, [
    { id: "win-escape", toolName: "Shell", command: "cat C:\\Windows\\win.ini", cwd: winCwd },
    { id: "win-dotdot", toolName: "Shell", command: "cat ..\\secret.txt", cwd: winCwd },
    { id: "win-unc", toolName: "Shell", command: "rg foo \\\\evil-server\\share\\file", cwd: winCwd },
    { id: "win-safe", toolName: "Shell", command: "cat src\\app.ts", cwd: winCwd },
  ], undefined, pass, winCwd);
  await ui.issue();
  assert.deepEqual(ui.submitted.map(item => item.interactionId), ["win-safe"]);
  const guard = ui.submitted[0].passGuard as { paths: string[]; workingDir: string; allowedRoot: string };
  assert.equal(guard.allowedRoot, winCwd);
  assert.equal(guard.workingDir, winCwd);
  assert.ok(guard.paths.includes("src\\app.ts"), `expected raw backslash path in ${JSON.stringify(guard.paths)}`);
});

test("Windows custom prefixes keep backslashes through sanitizing, rule compilation, saving and reloading", async t => {
  const winCwd = "C:\\workspace\\project";
  const customText = "cat src\\app.ts\ncat C:\\workspace\\project\\src\\app.ts";
  const expectedRules = ["cat src\\app.ts", "cat C:\\workspace\\project\\src\\app.ts"];

  const sanitized = pass.sanitizeCustomPrefixes(customText, { windows: true });
  assert.deepEqual(sanitized.valid, expectedRules);
  assert.equal(sanitized.rejected.length, 0);
  assert.deepEqual(pass.sanitizeCustomPrefixes(customText).valid, expectedRules);
  const customPass = { cwd: winCwd, presets: [], customPrefixes: sanitized.valid };
  const verdict = (command: string) => pass.evaluateCommand(command, { pass: customPass, targetCwd: winCwd });
  assert.equal(verdict("cat src\\app.ts").allowed, true);
  assert.equal(verdict("cat C:\\workspace\\project\\src\\app.ts").allowed, true);
  for (const command of [
    "cat ..\\secret.txt",
    "cat C:\\Windows\\win.ini",
    "rg foo \\\\evil-server\\share\\file",
    "cat D:secret.txt",
  ]) {
    assert.equal(verdict(command).allowed, false, command);
    assert.equal(verdict(command).code, "PATH_ESCAPE_BLOCKED", command);
  }

  const bad = pass.sanitizeCustomPrefixes([
    'cat "src\\\\app.ts"',
    "cat src\\app.ts & whoami",
    "rg --file=src\\app.ts",
  ], { windows: true });
  assert.equal(bad.valid.length, 0);
  assert.equal(bad.rejected.length, 3);
  assert.match(bad.rejected[0].reason, /Windows Shell/);
  assert.match(bad.rejected[1].reason, /Shell/);
  assert.match(bad.rejected[2].reason, /外部程序|读取外部路径|手动确认/);

  const shared = startStorage();
  const approvals = [
    { id: "win-custom-rel", toolName: "Shell", command: "cat src\\app.ts", cwd: winCwd },
    { id: "win-custom-abs", toolName: "Shell", command: "cat C:\\workspace\\project\\src\\app.ts", cwd: winCwd },
    { id: "win-custom-escape", toolName: "Shell", command: "cat C:\\Windows\\win.ini", cwd: winCwd },
    { id: "win-custom-dotdot", toolName: "Shell", command: "cat ..\\secret.txt", cwd: winCwd },
    { id: "win-custom-unc", toolName: "Shell", command: "rg foo \\\\evil-server\\share\\file", cwd: winCwd },
  ];
  const ui = await mount(t, shared.storage, approvals, undefined, pass, winCwd);
  const input = ui.panel.querySelector("textarea") as FakeElement & { value: string };
  assert.ok(input);
  input.value = customText;
  input.dispatchEvent({ type: "input", target: input, preventDefault() {}, stopPropagation() {} });
  await new Promise(resolve => setTimeout(resolve, 300));
  await setImmediate();
  await ui.issue();

  const saved = shared.records.get(key) as Value;
  assert.deepEqual(saved.customPatterns, expectedRules);
  assert.deepEqual(ui.submitted.map(item => item.interactionId), ["win-custom-rel", "win-custom-abs"]);
  ui.instance.dispose();

  const restarted = await mount(t, shared.storage, approvals, undefined, pass, winCwd);
  await setImmediate();
  assert.deepEqual(restarted.submitted.map(item => item.interactionId), ["win-custom-rel", "win-custom-abs"]);
});

test("blocks compound short-option path escapes, symlink-following flags, and file-list options while extracting bare relative targets", () => {
  for (const command of [
    "grep -if/etc/passwd .",
    "rg -if/etc/passwd .",
    "rg -nf/etc/passwd .",
    "rg --file=escape_link .",
    "rg --ignore-file=escape_link .",
    "rg --ignore-file-case-insensitive=escape_link .",
    "grep --file=escape_link haystack.txt",
    "grep -fescape_link haystack.txt",
    "grep -rS TOP_SECRET .",
    "find -PL .",
    "find -HL .",
    "find -EPL .",
    "find -files0-from=list",
    "find -files0-from list",
  ]) {
    assert.equal(verdict(command).allowed, false, command);
  }

  assert.equal(verdict("rg -n 'alpha|beta' .").allowed, true);
  assert.equal(verdict("grep -rn pattern src").allowed, true);
  assert.equal(verdict("find . -name '*.ts' -type f").allowed, true);

  assert.ok(pass.extractCandidatePaths({ command: "grep -if/etc/passwd .", targetCwd: cwd }).paths.includes("/etc/passwd"));
  assert.ok(pass.extractCandidatePaths({ command: "rg -nf/etc/passwd .", targetCwd: cwd }).paths.includes("/etc/passwd"));
  assert.ok(pass.extractCandidatePaths({ command: "rg --file=escape_link .", targetCwd: cwd }).paths.includes("escape_link"));
  assert.ok(pass.extractCandidatePaths({ command: "rg --ignore-file=escape_link .", targetCwd: cwd }).paths.includes("escape_link"));
  assert.ok(pass.extractCandidatePaths({ command: "grep --file=escape_link haystack.txt", targetCwd: cwd }).paths.includes("escape_link"));
  assert.ok(pass.extractCandidatePaths({ command: "grep -fescape_link haystack.txt", targetCwd: cwd }).paths.includes("escape_link"));
  assert.ok(pass.extractCandidatePaths({ command: "find -files0-from=list", targetCwd: cwd }).paths.includes("list"));
});

test("revocation localStorage cache stays synced after removal so a re-appearing identical tombstone never fails open", async t => {
  const prevStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const store = new Map<string, string>();
  const mockLocalStorage = {
    getItem(name: string) { return store.has(name) ? store.get(name)! : null; },
    setItem(name: string, val: string) { store.set(name, String(val)); },
    removeItem(name: string) { store.delete(name); },
  };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: mockLocalStorage });
  t.after(() => prevStorage ? Object.defineProperty(globalThis, "localStorage", prevStorage) : Reflect.deleteProperty(globalThis, "localStorage"));

  const freshPlugin = await import(new URL("../../../../plugins/pass/renderer.js?tombstone-cache", import.meta.url).href);
  const localKey = "ekdp:pass:revokedTombstones:v1";
  const passId = "s1:1700000000000:reappear";
  const rawTombstone = JSON.stringify({
    [passId]: { sessionId: "s1", passId, revokedAt: "2026-11-18T08:00:00.000Z" },
  });

  // Step 1: read tombstone A while shared storage has no active record, then trigger sync so it removes localStorage.
  store.set(localKey, rawTombstone);
  const shared = startStorage();
  const first = await mount(t, shared.storage, [], undefined, freshPlugin);
  const retryBtn = findButton(first.panel, "重试同步");
  assert.ok(retryBtn);
  retryBtn.click();
  await setImmediate();
  assert.equal(store.has(localKey), false);
  first.instance.dispose();

  // Step 2: the exact same tombstone payload re-appears in localStorage alongside a stale active guard in shared storage.
  store.set(localKey, rawTombstone);
  shared.records.set(key, {
    passId,
    sessionId: "s1",
    sessionTitle: "Project",
    status: "active",
    revoked: false,
    allowedRoot: cwd,
    issuedAt: Date.now(),
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
    durationMinutes: 10,
    presets: ["readonly"],
    customPatterns: [],
    approvedCount: 0,
    blockedCount: 0,
  });

  const second = await mount(t, shared.storage, [safe], undefined, freshPlugin);
  assert.equal(second.submitted.length, 0, "re-appearing identical tombstone must still block auto-approval");
  const retrySecond = findButton(second.panel, "重试同步");
  assert.ok(retrySecond);
  retrySecond.click();
  await setImmediate();
  assert.equal((shared.records.get(key) as Value).status, "revoked");
});

test("manual-confirmation presets are separated from auto-approved rules in both the form and the active hero", async t => {
  const shared = startStorage();
  const ui = await mount(t, shared.storage, []);
  const autoPresetSection = ui.panel.querySelector("[data-ekdp-pass-auto-presets]");
  const manualPresetSection = ui.panel.querySelector("[data-ekdp-pass-manual-presets]");
  assert.ok(autoPresetSection);
  assert.ok(manualPresetSection);
  assert.ok(autoPresetSection.querySelector('[data-ekdp-pass-preset="readonly"]'));
  assert.ok(manualPresetSection.querySelector('[data-ekdp-pass-preset="tests"][data-ekdp-pass-manual-only="true"]'));
  assert.ok(manualPresetSection.querySelector('[data-ekdp-pass-preset="build_lint"][data-ekdp-pass-manual-only="true"]'));

  await ui.issue();
  const hero = ui.panel.querySelector("[data-ekdp-pass-hero]");
  assert.ok(hero);
  const activeRules = hero.querySelector("[data-ekdp-pass-active-rules]");
  const manualRules = hero.querySelector("[data-ekdp-pass-manual-rules]");
  assert.ok(activeRules);
  assert.ok(manualRules);

  const activeTags = activeRules.querySelectorAll(".ekdp-ps-tag");
  assert.ok(activeTags.some(tag => tag.classList.contains("is-success") && tag.textContent.includes("只读检查")));
  assert.equal(activeTags.some(tag => /测试命令|构建与检查/.test(tag.textContent)), false);

  const manualTags = manualRules.querySelectorAll(".ekdp-ps-tag");
  assert.ok(manualTags.some(tag => tag.classList.contains("is-warning") && !tag.classList.contains("is-success") && tag.textContent.includes("测试命令")));
});

test("forwards literal paths after -- terminator and URL-scheme-like relative paths, and blocks ls symlink traversal and GNU getopt_long prefixes", () => {
  const activePass = { cwd, presets: ["readonly"], customPrefixes: [] };
  const verdict = (command: string) => pass.evaluateCommand(command, { pass: activePass, targetCwd: cwd });

  // P0-1: tokens after -- are literal positional paths (never skipped or prefix-stripped as flags)
  for (const [command, expectedPath] of [
    ["cat -- -escape_link", "-escape_link"],
    ["head -- -escape_link", "-escape_link"],
    ["tail -- -escape_link", "-escape_link"],
    ["wc -- -escape_link", "-escape_link"],
    ["cat -- --escape_link", "--escape_link"],
    ["rg foo -- -escape_link", "-escape_link"],
    ["grep foo -- -escape_link", "-escape_link"],
    ["cat -- -fescape_link", "-fescape_link"],
    ["cat -- -foo=bar", "-foo=bar"],
  ]) {
    const extracted = pass.extractCandidatePaths({ command, targetCwd: cwd });
    assert.ok(extracted.paths.includes(expectedPath), `${command} must forward ${expectedPath}, got ${JSON.stringify(extracted.paths)}`);
  }
  assert.equal(verdict("cat -- ../secret.txt").allowed, false);
  assert.equal(verdict("cat -- /etc/passwd").allowed, false);

  // P0-2: POSIX URL-scheme-like relative symlinks (e.g. ab://escape_link) must reach core passGuard.paths
  for (const [command, expectedPath] of [
    ["cat ab://escape_link", "ab://escape_link"],
    ["head ab://escape_link", "ab://escape_link"],
    ["cat http://escape_link", "http://escape_link"],
    ["rg SECRET ab://escape_link", "ab://escape_link"],
    ["grep SECRET ab://escape_link", "ab://escape_link"],
  ]) {
    const extracted = pass.extractCandidatePaths({ command, targetCwd: cwd });
    assert.ok(extracted.paths.includes(expectedPath), `${command} must forward ${expectedPath}, got ${JSON.stringify(extracted.paths)}`);
  }

  // P1-3 & P1-4: block ls symlink traversal and GNU getopt_long unique prefix abbreviations
  for (const command of [
    "ls -L .",
    "ls -H .",
    "ls -RL .",
    "ls -R -L .",
    "ls -R --dereference .",
    "ls --deref .",
    "ls --de .",
    "grep --dereference-r TOP_SECRET .",
    "grep --deref TOP_SECRET .",
    "grep --de TOP_SECRET .",
    "grep --exclude-f=escape_link foo .",
    "grep --include-f=escape_link foo .",
    "wc --files0=escape_link",
    "wc --f=escape_link",
    "find -files0=escape_link",
    "find --files0=escape_link",
  ]) {
    assert.equal(verdict(command).allowed, false, `${command} must be blocked`);
  }

  // Safe flags remain allowed
  assert.equal(verdict("ls -la --directory .").allowed, true);
  assert.equal(verdict("grep --files-with-matches --exclude-dir=node_modules foo .").allowed, true);
  assert.equal(verdict("wc --lines README.md").allowed, true);

  // Structural hardening: -- consumed by option values cannot smuggle dangerous flags or out-of-bounds paths
  for (const command of [
    "rg -e -- --pre=/bin/sh evil.sh",
    "rg -g -- --pre=/bin/sh pat evil.sh",
    "rg --regexp -- --pre=sh evil.sh",
    "rg -e -- --hostname-bin=/bin/sh .",
    "rg -e -- --follow .",
    "rg -e -- -L .",
    "rg -e -- -f/etc/passwd a.txt",
    "rg -e -- --file=/etc/passwd a.txt",
    "rg -e -- --ignore-file=/etc/passwd .",
    "grep -e -- -f/etc/passwd a.txt",
    "grep -ie -- -f/etc/passwd a.txt",
    "grep -e -- -S -r -e SECRET .",
    "grep -e -- -R -e SECRET .",
    "grep -e -- --dereference-recursive -e SECRET .",
    "ls -D -- -RL .",
    "ls -I -- -RL .",
    "ls --ignore -- -RL .",
    "find -f -escape_link/",
    "find -f -escape_link",
  ]) {
    assert.equal(verdict(command).allowed, false, `${command} must be blocked`);
  }

  // Whitespace-only POSIX symlink filenames and dash-prefixed arguments to find predicates reach passGuard.paths intact
  for (const [command, expectedPath] of [
    ["cat ' '", " "],
    ['cat " "', " "],
    ["cat \\ ", " "],
    ["head '  '", "  "],
    ["find . -samefile -escape_link", "-escape_link"],
    ["find . -samefile --", "--"],
    ["cat -- --", "--"],
  ]) {
    const extracted = pass.extractCandidatePaths({ command, targetCwd: cwd });
    assert.ok(extracted.paths.includes(expectedPath), `${command} must forward ${JSON.stringify(expectedPath)}, got ${JSON.stringify(extracted.paths)}`);
  }
});

test("approval request preserves whitespace-only symlink paths in passGuard.paths", async t => {
  const shared = startStorage();
  const ui = await mount(t, shared.storage, [{ id: "ws-file", toolName: "Shell", command: "cat ' '", cwd }]);
  await ui.issue();
  assert.equal(ui.submitted.length, 1);
  const guard = ui.submitted[0].passGuard as { paths: string[] };
  assert.ok(guard.paths.includes(" "), `expected whitespace filename in passGuard.paths, got ${JSON.stringify(guard.paths)}`);
});

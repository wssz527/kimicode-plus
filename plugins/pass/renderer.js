export const PLUGIN_ID = "kimicode-plus.pass";
export const COMMAND_OPEN = "kimicode-plus.pass.open";
export const COMMAND_REVOKE = "kimicode-plus.pass.revoke";

const STYLE_ATTR = "data-ekdp-pass-style";
const STYLE_VALUE = "renderer";

const STORAGE_PASSES = "pass.activePasses";
const STORAGE_REVOKING = "pass.revokingPasses";
// 宿主侧（Go）可直接原子读取的单一通行证守卫状态键：
// { passId, status: "active" | "revoked", revoked: boolean, revokedAt, expiresAt }。
// Go 在执行 sessions.approve 边界时复检该键，撤销时更新，签发时写入。
export const PASS_STORAGE_KEY = "pass.guardState";

export function passGuardStorageKey(sessionId) {
  const sid = String(sessionId || "").trim();
  if (!sid) return PASS_STORAGE_KEY;
  return `${PASS_STORAGE_KEY}:${encodeURIComponent(sid).slice(0, 80)}`;
}
const STORAGE_AUDIT_LOG = "pass.auditLog";
const STORAGE_FORM_PREFS = "pass.formPrefs";

const MAX_AUDIT_ENTRIES = 50;
const MAX_COMMAND_LENGTH = 4096;
const EXPIRING_SOON_MS = 5 * 60 * 1000;
const SAFETY_POLL_MS = 3000;

export const DURATION_OPTIONS = Object.freeze([10, 15, 30, 60]);
export const DEFAULT_DURATION_MINUTES = 30;

export const PRESETS = Object.freeze({
  tests: Object.freeze({
    id: "tests",
    label: "测试命令",
    summary: "go test、npm/pnpm/yarn test、vitest、jest、pytest、cargo/mvn/gradle test",
    prefixes: Object.freeze([
      "go test",
      "npm test",
      "npm run test",
      "pnpm test",
      "yarn test",
      "vitest",
      "jest",
      "pytest",
      "python -m pytest",
      "python3 -m pytest",
      "cargo test",
      "mvn test",
      "gradle test",
    ]),
  }),
  readonly: Object.freeze({
    id: "readonly",
    label: "只读检查",
    summary: "git status 仅放行显式携带 -c core.fsmonitor=false --no-optional-locks 的禁钩子形式（防止仓库配置 core.fsmonitor 在刷新索引时触发任意外部程序）、git branch --list/rev-parse/remote -v、git diff/log/show/blame 仅在显式携带 --no-ext-diff --no-textconv 时放行（防止执行仓库配置的外部 diff 或 textconv 程序）、ls、pwd、cat、head/tail、wc、rg/grep、find、node --check 等",
    prefixes: Object.freeze([
      "git -c core.fsmonitor=false --no-optional-locks status",
      "git branch --list",
      "git rev-parse",
      "git remote -v",
      "git diff --no-ext-diff --no-textconv",
      "git log --no-ext-diff --no-textconv",
      "git show --no-ext-diff --no-textconv",
      "git blame --no-ext-diff --no-textconv",
      "ls",
      "pwd",
      "cat",
      "head",
      "tail",
      "wc",
      "rg",
      "grep",
      "find",
      "which",
      "node --check",
      "python3 -m json.tool",
    ]),
  }),
  build_lint: Object.freeze({
    id: "build_lint",
    label: "构建与静态检查",
    summary: "go vet/build、tsc、npm run typecheck/build/lint、eslint、cargo check/clippy",
    prefixes: Object.freeze([
      "go vet",
      "go build",
      "tsc",
      "npm run typecheck",
      "npm run build",
      "npm run lint",
      "eslint",
      "cargo check",
      "cargo clippy",
    ]),
  }),
});

const PRESET_ORDER = Object.freeze(["tests", "readonly", "build_lint"]);

const KEY_ICON_PATH =
  "M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4";
const SHIELD_ICON_PATH = "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z";
const REFRESH_ICON_PATH = "M4 4v5h5M20 20v-5h-5M4 9a9 9 0 0 1 14.85-3.36L20 7M20 15a9 9 0 0 1-14.85 3.36L4 17";
const CLOSE_ICON_PATH = "M18 6 6 18M6 6l12 12";
const TRASH_ICON_PATH = "M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6";
const CHECK_ICON_PATH = "M20 6 9 17l-5-5";
const ALERT_ICON_PATH = "M12 9v4M12 17h.01M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z";

const ENDED_INTERACTION_STATUSES = new Set([
  "ended",
  "completed",
  "resolved",
  "approved",
  "rejected",
  "cancelled",
  "canceled",
  "dismissed",
  "closed",
]);

const ALLOWED_SHELL_TOOLS = new Set([
  "shell",
  "bash",
  "sh",
  "zsh",
  "cmd",
  "command",
  "runcommand",
  "executecommand",
  "execcommand",
  "terminal",
  "runshell",
  "shellcommand",
  "powershell",
]);

const WRITE_TOOL_NAMES = new Set([
  "writefile",
  "editfile",
  "deletefile",
  "strreplacefile",
  "replacefile",
  "multiedit",
  "patchfile",
  "applypatch",
  "notebookedit",
  "createfile",
  "removefile",
  "movefile",
  "renamefile",
  "updatefile",
  "savefile",
  "appendfile",
  "write",
  "edit",
  "delete",
  "patch",
  "replace",
  "unlinkfile",
]);

const WRITE_TOOL_KEYWORDS = [
  "write",
  "edit",
  "delete",
  "replace",
  "patch",
  "remove",
  "create",
  "rename",
  "move",
  "save",
  "append",
  "mkdir",
  "touch",
  "unlink",
];

const DANGEROUS_EXECUTABLES = new Set([
  "rm",
  "sudo",
  "su",
  "chmod",
  "chown",
  "chgrp",
  "dd",
  "mkfs",
  "curl",
  "wget",
  "nc",
  "ncat",
  "netcat",
  "ssh",
  "scp",
  "sftp",
  "kill",
  "pkill",
  "killall",
  "eval",
  "exec",
  "sh",
  "bash",
  "zsh",
  "dash",
  "ksh",
  "fish",
  "csh",
  "tcsh",
  "doas",
  "rmdir",
  "unlink",
  "shred",
  "truncate",
  "xargs",
  "env",
  "nohup",
  "tee",
  "osascript",
  "launchctl",
  "systemctl",
  "reboot",
  "shutdown",
  "halt",
  "mount",
  "umount",
  "fdisk",
  "diskutil",
  "crontab",
  "source",
  ".",
]);

const DANGEROUS_EMBEDDED_TOKENS = new Set([
  "rm",
  "sudo",
  "su",
  "chmod",
  "chown",
  "dd",
  "mkfs",
  "curl",
  "wget",
  "nc",
  "ssh",
  "scp",
  "kill",
  "pkill",
  "eval",
  "exec",
  "sh",
  "bash",
  "zsh",
]);

const DANGEROUS_GIT_SUBCOMMANDS = new Set([
  "push",
  "reset",
  "clean",
  "checkout",
  "rm",
  "mv",
  "add",
  "commit",
  "rebase",
  "merge",
  "stash",
  "tag",
  "config",
  "remote",
  "fetch",
  "pull",
  "clone",
  "switch",
  "restore",
  "apply",
  "am",
  "cherry-pick",
  "revert",
  "gc",
  "prune",
  "submodule",
  "worktree",
  "filter-branch",
  "init",
]);

const DANGEROUS_GIT_GLOBAL_FLAGS = new Set([
  "-c",
  "--config-env",
  "--exec-path",
  "--super-prefix",
  "--namespace",
  "--git-dir",
  "--work-tree",
  "--upload-pack",
]);

// 这些 Git 子命令在默认配置下可能执行仓库配置里的外部程序
// （diff.*.external / diff.*.textconv / diff.*.tool、pager.*、interactive.diffFilter 等）。
const GIT_EXTERNAL_PROGRAM_SUBCOMMANDS = new Set(["diff", "log", "show", "blame", "grep", "difftool", "mergetool"]);

// 显式安全旗标：同时携带 --no-ext-diff 与 --no-textconv 才视为不会触发外部 diff/textconv 程序。
// 仍会被 pager.* 钩子影响的残余风险由分页器旗标熔断兜底。
const GIT_SAFE_READONLY_REQUIRED_FLAGS = new Set(["--no-ext-diff", "--no-textconv"]);

const MUTATING_GIT_BRANCH_FLAGS = new Set([
  "-d",
  "-D",
  "-m",
  "-M",
  "-c",
  "-C",
  "-f",
  "-u",
  "--delete",
  "--move",
  "--copy",
  "--force",
  "--set-upstream-to",
  "--unset-upstream",
  "--edit-description",
  "--track",
  "--no-track",
]);

const READONLY_GIT_BRANCH_ARG_FLAGS = new Set([
  "--list",
  "-l",
  "--contains",
  "--no-contains",
  "--merged",
  "--no-merged",
  "--points-at",
  "--sort",
  "--format",
  "--color",
]);

const DANGEROUS_FIND_FLAGS = new Set([
  "-exec",
  "-execdir",
  "-ok",
  "-okdir",
  "-delete",
  "-fls",
  "-fprint",
  "-fprint0",
  "-fprintf",
]);

const DANGEROUS_NPM_SUBCOMMANDS = new Set([
  "publish",
  "unpublish",
  "install",
  "i",
  "ci",
  "add",
  "remove",
  "rm",
  "uninstall",
  "exec",
  "x",
  "dlx",
  "link",
  "login",
  "adduser",
  "logout",
  "token",
  "init",
  "create",
  "upgrade",
  "update",
  "set-script",
  "pkg",
  "config",
]);

const MULTI_PURPOSE_RUNNERS = new Set([
  "git",
  "npm",
  "pnpm",
  "yarn",
  "npx",
  "python",
  "python3",
  "python2",
  "node",
  "go",
  "cargo",
  "mvn",
  "gradle",
  "docker",
  "kubectl",
]);

const SAFE_EXEC_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const SHELL_VAR_EXPANSION_RE = /\$(?:[A-Za-z_][A-Za-z0-9_]*|[0-9@*?#!-])/;
const CONTROL_CHAR_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;
const WINDOWS_ABS_RE = /^[A-Za-z]:[\\/]/;

const STYLES = `
.ekdp-ps-root,
.ekdp-ps-toolbar {
  --ps-bg: var(--ekdp-bg, var(--color-bg, #ffffff));
  --ps-bg-2: var(--ekdp-bg-secondary, var(--color-bg-secondary, #f5f5f5));
  --ps-surface: var(--ekdp-surface, var(--color-surface, #ffffff));
  --ps-elevated: var(--ekdp-surface-elevated, var(--color-surface-elevated, #ffffff));
  --ps-text: var(--ekdp-text, var(--color-text, rgba(0, 0, 0, 0.9)));
  --ps-text-2: var(--ekdp-text-secondary, var(--color-text-secondary, #626262));
  --ps-muted: var(--ekdp-text-muted, var(--color-text-muted, #6e6e6e));
  --ps-line: var(--ekdp-line, var(--color-line, rgba(0, 0, 0, 0.12)));
  --ps-border: var(--ekdp-border, var(--color-border, rgba(0, 0, 0, 0.16)));
  --ps-hover: var(--ekdp-hover, var(--color-hover, rgba(0, 0, 0, 0.05)));
  --ps-active: var(--ekdp-active, var(--color-active, rgba(0, 0, 0, 0.09)));
  --ps-accent: var(--ekdp-accent, var(--color-accent, var(--blue, #1783ff)));
  --ps-success: var(--ekdp-success, var(--color-success, #27865a));
  --ps-warning: var(--ekdp-warning, var(--color-warning, #b4761f));
  --ps-danger: var(--ekdp-danger, var(--color-danger, #c64b52));
  --ps-radius-sm: var(--ekdp-radius-sm, 6px);
  --ps-radius-md: var(--ekdp-radius-md, 8px);
  --ps-font-ui: var(--ekdp-font-ui, var(--font-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, "PingFang SC", sans-serif));
  --ps-font-mono: var(--ekdp-font-mono, var(--font-mono, ui-monospace, "SF Mono", Menlo, Consolas, monospace));

  color: var(--ps-text);
  font-family: var(--ps-font-ui);
  font-size: 13px;
  line-height: 1.45;
  box-sizing: border-box;
}

.ekdp-ps-root *,
.ekdp-ps-toolbar * {
  box-sizing: border-box;
}

.ekdp-ps-root[data-ekdp-scheme="dark"],
.ekdp-ps-toolbar[data-ekdp-scheme="dark"],
html[data-color-scheme="dark"] .ekdp-ps-root,
html[data-color-scheme="dark"] .ekdp-ps-toolbar,
.ekd-root[data-color-scheme="dark"] .ekdp-ps-root,
.ekd-root[data-color-scheme="dark"] .ekdp-ps-toolbar {
  --ps-bg: var(--ekdp-bg, var(--color-bg, #121212));
  --ps-bg-2: var(--ekdp-bg-secondary, var(--color-bg-secondary, #1a1a1a));
  --ps-surface: var(--ekdp-surface, var(--color-surface, #1f1f1f));
  --ps-elevated: var(--ekdp-surface-elevated, var(--color-surface-elevated, #252525));
  --ps-text: var(--ekdp-text, var(--color-text, rgba(255, 255, 255, 0.86)));
  --ps-text-2: var(--ekdp-text-secondary, var(--color-text-secondary, #b4b4b4));
  --ps-muted: var(--ekdp-text-muted, var(--color-text-muted, #8f8f8f));
  --ps-line: var(--ekdp-line, var(--color-line, rgba(255, 255, 255, 0.12)));
  --ps-border: var(--ekdp-border, var(--color-border, rgba(255, 255, 255, 0.16)));
  --ps-hover: var(--ekdp-hover, var(--color-hover, rgba(255, 255, 255, 0.06)));
  --ps-active: var(--ekdp-active, var(--color-active, rgba(255, 255, 255, 0.11)));
  --ps-accent: var(--ekdp-accent, var(--color-accent, var(--blue, #1a88ff)));
  --ps-success: var(--ekdp-success, var(--color-success, #5ec98b));
  --ps-warning: var(--ekdp-warning, var(--color-warning, #e3b654));
  --ps-danger: var(--ekdp-danger, var(--color-danger, #ff8a8c));
}

/* --- Composer toolbar capsule --- */
.ekdp-ps-toolbar {
  display: inline-flex;
  align-items: center;
}

.ekdp-ps-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 9px;
  border: 1px solid var(--ps-line);
  border-radius: 999px;
  background: var(--ps-surface);
  color: var(--ps-text-2);
  font-family: var(--ps-font-ui);
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
}

.ekdp-ps-pill:hover {
  background: var(--ps-hover);
  color: var(--ps-text);
  border-color: var(--ps-border);
}

.ekdp-ps-pill:focus-visible,
.ekdp-ps-pill-main:focus-visible,
.ekdp-ps-pill-revoke:focus-visible,
.ekdp-ps-btn:focus-visible,
.ekdp-ps-icon-btn:focus-visible,
.ekdp-ps-dur-btn:focus-visible,
.ekdp-ps-filter-btn:focus-visible,
.ekdp-ps-textarea:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--ps-accent) 45%, transparent);
}

.ekdp-ps-pill-group {
  display: inline-flex;
  align-items: center;
  height: 26px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--ps-success) 48%, transparent);
  background: color-mix(in srgb, var(--ps-success) 13%, var(--ps-surface));
  color: var(--ps-success);
  overflow: hidden;
  transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
}

.ekdp-ps-pill-group.is-expiring {
  border-color: color-mix(in srgb, var(--ps-warning) 54%, transparent);
  background: color-mix(in srgb, var(--ps-warning) 14%, var(--ps-surface));
  color: var(--ps-warning);
}

.ekdp-ps-pill-main {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 100%;
  padding: 0 8px 0 9px;
  border: 0;
  background: transparent;
  color: inherit;
  font-family: var(--ps-font-ui);
  font-size: 11.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  cursor: pointer;
  white-space: nowrap;
}

.ekdp-ps-pill-main:hover {
  background: color-mix(in srgb, currentColor 10%, transparent);
}

.ekdp-ps-pill-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: currentColor;
  flex-shrink: 0;
  animation: ekdp-ps-pulse 2s ease-in-out infinite;
}

.ekdp-ps-pill-sep {
  width: 1px;
  height: 14px;
  background: color-mix(in srgb, currentColor 28%, transparent);
  flex-shrink: 0;
}

.ekdp-ps-pill-revoke {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  height: 100%;
  padding: 0 8px 0 7px;
  border: 0;
  background: transparent;
  color: inherit;
  font-family: var(--ps-font-ui);
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  cursor: pointer;
  white-space: nowrap;
}

.ekdp-ps-pill-revoke:hover {
  background: color-mix(in srgb, var(--ps-danger) 16%, transparent);
  color: var(--ps-danger);
}

@keyframes ekdp-ps-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.38; }
}

/* --- Right Panel surface --- */
.ekdp-ps-root {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  min-width: 0;
  width: 100%;
  background: var(--ps-bg);
  overflow: hidden;
}

.ekdp-ps-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 11px 14px;
  border-bottom: 1px solid var(--ps-line);
  background: var(--ps-bg);
  flex-shrink: 0;
}

.ekdp-ps-head-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1 1 auto;
}

.ekdp-ps-head-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: var(--ps-radius-sm);
  background: color-mix(in srgb, var(--ps-accent) 12%, transparent);
  color: var(--ps-accent);
  flex-shrink: 0;
}

.ekdp-ps-head-icon.is-active {
  background: color-mix(in srgb, var(--ps-success) 14%, transparent);
  color: var(--ps-success);
}

.ekdp-ps-head-icon.is-expiring {
  background: color-mix(in srgb, var(--ps-warning) 16%, transparent);
  color: var(--ps-warning);
}

.ekdp-ps-head-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.ekdp-ps-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--ps-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ekdp-ps-subtitle {
  margin: 0;
  font-size: 11.5px;
  color: var(--ps-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ekdp-ps-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.ekdp-ps-notice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-radius: var(--ps-radius-sm);
  border: 1px solid var(--ps-line);
  background: var(--ps-bg-2);
  color: var(--ps-text-2);
  font-size: 12px;
  word-break: break-word;
}

.ekdp-ps-notice.is-success {
  border-color: color-mix(in srgb, var(--ps-success) 42%, transparent);
  background: color-mix(in srgb, var(--ps-success) 10%, var(--ps-surface));
  color: var(--ps-success);
}

.ekdp-ps-notice.is-warning {
  border-color: color-mix(in srgb, var(--ps-warning) 44%, transparent);
  background: color-mix(in srgb, var(--ps-warning) 10%, var(--ps-surface));
  color: var(--ps-warning);
}

.ekdp-ps-notice.is-danger {
  border-color: color-mix(in srgb, var(--ps-danger) 44%, transparent);
  background: color-mix(in srgb, var(--ps-danger) 10%, var(--ps-surface));
  color: var(--ps-danger);
}

/* --- Session info bar --- */
.ekdp-ps-session-card {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 9px 11px;
  border-radius: var(--ps-radius-md);
  border: 1px solid var(--ps-line);
  background: var(--ps-bg-2);
}

.ekdp-ps-meta-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
  font-size: 12px;
}

.ekdp-ps-meta-label {
  color: var(--ps-muted);
  flex-shrink: 0;
  font-size: 11.5px;
}

.ekdp-ps-meta-val {
  color: var(--ps-text);
  font-weight: 500;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ekdp-ps-meta-val.is-mono {
  font-family: var(--ps-font-mono);
  font-size: 11.5px;
  font-weight: 400;
}

/* --- Active pass hero card --- */
.ekdp-ps-hero {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border-radius: var(--ps-radius-md);
  border: 1px solid color-mix(in srgb, var(--ps-success) 48%, transparent);
  background: color-mix(in srgb, var(--ps-success) 7%, var(--ps-surface));
}

.ekdp-ps-hero.is-expiring {
  border-color: color-mix(in srgb, var(--ps-warning) 54%, transparent);
  background: color-mix(in srgb, var(--ps-warning) 8%, var(--ps-surface));
}

.ekdp-ps-hero-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.ekdp-ps-hero-clock-wrap {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.ekdp-ps-hero-badge-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.ekdp-ps-hero-timer {
  font-size: 28px;
  font-weight: 700;
  line-height: 1.1;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
  color: var(--ps-success);
}

.ekdp-ps-hero.is-expiring .ekdp-ps-hero-timer {
  color: var(--ps-warning);
}

.ekdp-ps-progress-track {
  width: 100%;
  height: 5px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--ps-text) 10%, transparent);
  overflow: hidden;
}

.ekdp-ps-progress-fill {
  height: 100%;
  border-radius: 999px;
  background: var(--ps-success);
  transition: width 300ms linear;
}

.ekdp-ps-hero.is-expiring .ekdp-ps-progress-fill {
  background: var(--ps-warning);
}

.ekdp-ps-hero-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.ekdp-ps-stat-box {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 8px;
  border-radius: var(--ps-radius-sm);
  border: 1px solid var(--ps-line);
  background: var(--ps-surface);
}

.ekdp-ps-stat-label {
  font-size: 11px;
  color: var(--ps-muted);
}

.ekdp-ps-stat-value {
  font-size: 13.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--ps-text);
}

.ekdp-ps-stat-value.is-success {
  color: var(--ps-success);
}

.ekdp-ps-stat-value.is-warning {
  color: var(--ps-warning);
}

.ekdp-ps-tags {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.ekdp-ps-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: 4px;
  border: 1px solid var(--ps-line);
  background: var(--ps-surface);
  color: var(--ps-text-2);
  font-size: 11px;
  font-weight: 500;
  line-height: 1.3;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ekdp-ps-tag.is-mono {
  font-family: var(--ps-font-mono);
}

.ekdp-ps-tag.is-success {
  border-color: color-mix(in srgb, var(--ps-success) 42%, transparent);
  background: color-mix(in srgb, var(--ps-success) 12%, transparent);
  color: var(--ps-success);
}

.ekdp-ps-tag.is-warning {
  border-color: color-mix(in srgb, var(--ps-warning) 44%, transparent);
  background: color-mix(in srgb, var(--ps-warning) 12%, transparent);
  color: var(--ps-warning);
}

.ekdp-ps-tag.is-danger {
  border-color: color-mix(in srgb, var(--ps-danger) 44%, transparent);
  background: color-mix(in srgb, var(--ps-danger) 12%, transparent);
  color: var(--ps-danger);
}

.ekdp-ps-tag.is-accent {
  border-color: color-mix(in srgb, var(--ps-accent) 44%, transparent);
  background: color-mix(in srgb, var(--ps-accent) 12%, transparent);
  color: var(--ps-accent);
}

/* --- Issuance form --- */
.ekdp-ps-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ekdp-ps-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.ekdp-ps-section-title {
  margin: 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--ps-text-2);
  display: flex;
  align-items: center;
  gap: 6px;
}

.ekdp-ps-card {
  display: flex;
  flex-direction: column;
  gap: 11px;
  padding: 12px;
  border-radius: var(--ps-radius-md);
  border: 1px solid var(--ps-line);
  background: var(--ps-surface);
}

.ekdp-ps-field-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--ps-text);
  margin: 0 0 6px;
}

.ekdp-ps-preset-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ekdp-ps-preset-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 9px;
  border-radius: var(--ps-radius-sm);
  border: 1px solid var(--ps-line);
  background: var(--ps-bg-2);
  cursor: pointer;
  transition: border-color 120ms ease, background-color 120ms ease;
}

.ekdp-ps-preset-item:hover {
  background: var(--ps-hover);
}

.ekdp-ps-preset-item.is-checked {
  border-color: color-mix(in srgb, var(--ps-accent) 52%, transparent);
  background: color-mix(in srgb, var(--ps-accent) 7%, var(--ps-surface));
}

.ekdp-ps-preset-item input[type="checkbox"] {
  margin: 2px 0 0;
  accent-color: var(--ps-accent);
  cursor: pointer;
  flex-shrink: 0;
}

.ekdp-ps-preset-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1 1 auto;
}

.ekdp-ps-preset-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.ekdp-ps-preset-name {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ps-text);
}

.ekdp-ps-preset-count {
  font-size: 11px;
  color: var(--ps-muted);
  font-variant-numeric: tabular-nums;
}

.ekdp-ps-preset-desc {
  font-size: 11.5px;
  color: var(--ps-muted);
  font-family: var(--ps-font-mono);
  word-break: break-word;
}

.ekdp-ps-textarea {
  width: 100%;
  min-height: 62px;
  padding: 7px 9px;
  border-radius: var(--ps-radius-sm);
  border: 1px solid var(--ps-border);
  background: var(--ps-bg);
  color: var(--ps-text);
  font-family: var(--ps-font-mono);
  font-size: 11.5px;
  line-height: 1.45;
  resize: vertical;
}

.ekdp-ps-textarea::placeholder {
  color: var(--ps-muted);
}

.ekdp-ps-hint {
  margin: 4px 0 0;
  font-size: 11.5px;
  color: var(--ps-muted);
}

.ekdp-ps-hint.is-danger {
  color: var(--ps-danger);
}

.ekdp-ps-dur-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
}

.ekdp-ps-dur-btn {
  height: 30px;
  border-radius: var(--ps-radius-sm);
  border: 1px solid var(--ps-border);
  background: var(--ps-bg-2);
  color: var(--ps-text-2);
  font-family: var(--ps-font-ui);
  font-size: 12px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition: border-color 120ms ease, background-color 120ms ease, color 120ms ease;
}

.ekdp-ps-dur-btn:hover {
  background: var(--ps-hover);
  color: var(--ps-text);
}

.ekdp-ps-dur-btn.is-selected {
  border-color: var(--ps-accent);
  background: color-mix(in srgb, var(--ps-accent) 12%, var(--ps-surface));
  color: var(--ps-accent);
  font-weight: 600;
}

.ekdp-ps-scope-box {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 10px;
  border-radius: var(--ps-radius-sm);
  border: 1px solid color-mix(in srgb, var(--ps-accent) 28%, var(--ps-line));
  background: color-mix(in srgb, var(--ps-accent) 6%, var(--ps-bg-2));
  color: var(--ps-text-2);
  font-size: 11.5px;
  line-height: 1.45;
}

.ekdp-ps-scope-icon {
  color: var(--ps-accent);
  margin-top: 1px;
  flex-shrink: 0;
}

.ekdp-ps-scope-title {
  color: var(--ps-text);
  font-weight: 600;
  margin-bottom: 2px;
}

/* --- Buttons --- */
.ekdp-ps-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 30px;
  padding: 0 11px;
  border-radius: var(--ps-radius-sm);
  border: 1px solid var(--ps-border);
  background: var(--ps-surface);
  color: var(--ps-text);
  font-family: var(--ps-font-ui);
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 120ms ease, border-color 120ms ease, opacity 120ms ease;
}

.ekdp-ps-btn:hover:not(:disabled) {
  background: var(--ps-hover);
}

.ekdp-ps-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.ekdp-ps-btn.is-primary {
  width: 100%;
  height: 34px;
  border-color: transparent;
  background: var(--ps-accent);
  color: #ffffff;
  font-weight: 600;
}

.ekdp-ps-btn.is-primary:hover:not(:disabled) {
  background: color-mix(in srgb, var(--ps-accent) 88%, #000000);
}

.ekdp-ps-btn.is-danger {
  border-color: color-mix(in srgb, var(--ps-danger) 46%, transparent);
  background: color-mix(in srgb, var(--ps-danger) 10%, var(--ps-surface));
  color: var(--ps-danger);
  font-weight: 600;
}

.ekdp-ps-btn.is-danger:hover:not(:disabled) {
  background: color-mix(in srgb, var(--ps-danger) 18%, var(--ps-surface));
}

.ekdp-ps-btn.is-xs {
  height: 24px;
  padding: 0 8px;
  font-size: 11.5px;
}

.ekdp-ps-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border-radius: var(--ps-radius-sm);
  border: 1px solid transparent;
  background: transparent;
  color: var(--ps-text-2);
  cursor: pointer;
  flex-shrink: 0;
}

.ekdp-ps-icon-btn:hover:not(:disabled) {
  background: var(--ps-hover);
  color: var(--ps-text);
}

.ekdp-ps-icon-btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

/* --- Audit log --- */
.ekdp-ps-audit-controls {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  flex-wrap: wrap;
}

.ekdp-ps-filter-group {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.ekdp-ps-filter-btn {
  height: 23px;
  padding: 0 8px;
  border-radius: 999px;
  border: 1px solid var(--ps-line);
  background: var(--ps-bg-2);
  color: var(--ps-text-2);
  font-family: var(--ps-font-ui);
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
}

.ekdp-ps-filter-btn.is-active {
  border-color: color-mix(in srgb, var(--ps-accent) 48%, transparent);
  background: color-mix(in srgb, var(--ps-accent) 12%, var(--ps-surface));
  color: var(--ps-accent);
}

.ekdp-ps-audit-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ekdp-ps-audit-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 10px;
  border-radius: var(--ps-radius-sm);
  border: 1px solid var(--ps-line);
  border-left-width: 3px;
  background: var(--ps-surface);
  min-width: 0;
}

.ekdp-ps-audit-item.is-approved {
  border-left-color: var(--ps-success);
}

.ekdp-ps-audit-item.is-blocked {
  border-left-color: var(--ps-danger);
}

.ekdp-ps-audit-item.is-issued {
  border-left-color: var(--ps-accent);
}

.ekdp-ps-audit-item.is-revoked,
.ekdp-ps-audit-item.is-expired {
  border-left-color: var(--ps-muted);
}

.ekdp-ps-audit-item.is-error {
  border-left-color: var(--ps-warning);
}

.ekdp-ps-audit-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.ekdp-ps-audit-top-left {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  flex-wrap: wrap;
}

.ekdp-ps-audit-time {
  font-size: 11px;
  color: var(--ps-muted);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}

.ekdp-ps-audit-cmd {
  margin: 0;
  padding: 4px 7px;
  border-radius: 4px;
  background: var(--ps-bg-2);
  font-family: var(--ps-font-mono);
  font-size: 11.5px;
  color: var(--ps-text);
  white-space: pre-wrap;
  word-break: break-all;
}

.ekdp-ps-audit-reason {
  margin: 0;
  font-size: 11.5px;
  color: var(--ps-text-2);
  word-break: break-word;
}

.ekdp-ps-empty {
  padding: 18px 12px;
  border-radius: var(--ps-radius-md);
  border: 1px dashed var(--ps-border);
  background: var(--ps-bg-2);
  text-align: center;
  font-size: 12px;
  color: var(--ps-muted);
}

.ekdp-ps-other-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 10px;
  border-radius: var(--ps-radius-sm);
  border: 1px solid var(--ps-line);
  background: var(--ps-bg-2);
  font-size: 11.5px;
  color: var(--ps-text-2);
}

@media (prefers-reduced-motion: reduce) {
  .ekdp-ps-pill-dot {
    animation: none;
  }
  .ekdp-ps-progress-fill,
  .ekdp-ps-pill,
  .ekdp-ps-pill-group,
  .ekdp-ps-btn,
  .ekdp-ps-dur-btn,
  .ekdp-ps-preset-item {
    transition: none;
  }
}
`;

function errorText(cause) {
  if (!cause) return "未知错误";
  if (typeof cause === "string") return cause;
  if (cause instanceof Error && cause.message) return cause.message;
  if (typeof cause === "object" && typeof cause.message === "string" && cause.message) {
    return cause.message;
  }
  return String(cause);
}

function firstNonEmptyString(...values) {
  for (const val of values) {
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return "";
}

// 路径/工作目录提取专用：空值判断用 trim 后长度，但原样返回不 trim——
// 带首尾空格是合法 POSIX 目录名，trim 会改写并破坏路径边界校验。
function firstNonEmptyRawString(...values) {
  for (const val of values) {
    if (typeof val === "string" && val.trim().length > 0) return val;
  }
  return "";
}

// 512 上限按 UTF-8 字节计（与宿主 Go 侧 utf8 字节校验对齐），
// JavaScript .length 是 UTF-16 码元数，中文等多字节字符会漏判。
const sharedTextEncoder = typeof TextEncoder === "function" ? new TextEncoder() : null;
export function utf8ByteLength(str) {
  const text = String(str ?? "");
  if (sharedTextEncoder) return sharedTextEncoder.encode(text).length;
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length
      && text.charCodeAt(i + 1) >= 0xdc00 && text.charCodeAt(i + 1) <= 0xdfff) {
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

function shortWorkdir(cwd) {
  const raw = typeof cwd === "string" ? cwd.trim() : "";
  if (!raw) return "";
  const normalized = raw.replace(/\\/g, "/").replace(/\/+$/, "");
  if (!normalized) return raw;
  const parts = normalized.split("/").filter(Boolean);
  if (parts.length <= 2) return normalized;
  return `${parts[parts.length - 2]}/${parts[parts.length - 1]}`;
}

export function formatRemaining(ms) {
  const totalSec = Number.isFinite(ms) ? Math.max(0, Math.ceil(ms / 1000)) : 0;
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = n => String(n).padStart(2, "0");
  if (hours > 0) {
    return `${hours}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

function formatClock(ms) {
  if (!ms || !Number.isFinite(ms)) return "--:--:--";
  const d = new Date(ms);
  const pad = v => String(v).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function isWindowsPath(raw) {
  return typeof raw === "string" && (/^[A-Za-z]:[\\/]/.test(raw) || raw.startsWith("\\\\"));
}

export function normalizePath(rawPath) {
  if (typeof rawPath !== "string" || !rawPath.trim()) return "";

  const isWinAbs = WINDOWS_ABS_RE.test(rawPath);
  const isUnc = rawPath.startsWith("\\\\");
  if (isUnc) return "";

  const unified = isWinAbs ? rawPath.replace(/\\/g, "/") : rawPath;
  let prefix = "";
  let rest = unified;
  if (isWinAbs) {
    prefix = `${unified[0].toLowerCase()}:/`;
    rest = unified.slice(3);
  } else if (unified.startsWith("/")) {
    prefix = "/";
    rest = unified.slice(1);
  }

  const segments = rest.split("/");
  const stack = [];
  for (const seg of segments) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (stack.length > 0 && stack[stack.length - 1] !== "..") {
        stack.pop();
      } else if (!prefix) {
        stack.push("..");
      }
      continue;
    }
    stack.push(seg);
  }

  if (prefix) {
    return stack.length > 0 ? `${prefix}${stack.join("/")}` : prefix;
  }
  return stack.length > 0 ? stack.join("/") : ".";
}

function isAbsolutePath(rawPath) {
  if (typeof rawPath !== "string" || !rawPath.trim()) return false;
  return rawPath.startsWith("/") || WINDOWS_ABS_RE.test(rawPath);
}

function isRootPath(normalized) {
  return normalized === "/" || /^[a-z]:\/$/.test(normalized);
}

function hasDotDotSegment(rawPath, { windows = false } = {}) {
  if (typeof rawPath !== "string" || !rawPath.trim()) return false;
  const unified = (windows || isWindowsPath(rawPath)) ? rawPath.replace(/\\/g, "/") : rawPath;
  return unified.split("/").some(seg => seg === "..");
}

function isHomeReference(rawPath) {
  if (typeof rawPath !== "string") return false;
  const trimmed = rawPath.trim();
  return trimmed === "~" || trimmed.startsWith("~/") || trimmed.startsWith("~\\") || /^~[A-Za-z0-9._-]+(?:[\\/]|$)/.test(trimmed);
}

export function isPathWithinCwd(targetPath, sessionCwd) {
  if (typeof targetPath !== "string" || typeof sessionCwd !== "string") return false;
  if (!targetPath.trim() || !sessionCwd.trim()) return false;
  const targetRaw = targetPath;
  const baseRaw = sessionCwd;
  if (isHomeReference(targetRaw) || targetRaw.startsWith("\\\\")) return false;
  if (!isAbsolutePath(baseRaw)) return false;

  const baseNorm = normalizePath(baseRaw);
  if (!baseNorm || isRootPath(baseNorm)) return false;

  if (hasDotDotSegment(targetRaw, { windows: isWindowsPath(baseRaw) || isWindowsPath(targetRaw) })) return false;
  if (isWindowsPath(baseRaw) !== isWindowsPath(targetRaw) && isAbsolutePath(targetRaw)) return false;

  let resolved;
  const isWinBase = /^[a-z]:\//.test(baseNorm);
  if (isAbsolutePath(targetRaw)) {
    resolved = normalizePath(targetRaw);
  } else {
    const relPart = isWinBase ? targetRaw.replace(/\\/g, "/") : targetRaw;
    const joined = `${baseNorm.replace(/\/+$/, "")}/${relPart}`;
    resolved = normalizePath(joined);
  }

  if (!resolved) return false;
  const cmpBase = isWinBase ? baseNorm.toLowerCase() : baseNorm;
  const cmpResolved = isWinBase ? resolved.toLowerCase() : resolved;
  return cmpResolved === cmpBase || cmpResolved.startsWith(`${cmpBase}/`);
}

export function tokenizeCommand(command) {
  if (typeof command !== "string") {
    return { ok: false, tokens: [], error: "命令内容不是字符串" };
  }
  const tokens = [];
  let current = "";
  let inToken = false;
  let hasQuote = false;
  let quote = "";

  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i];
    if (quote) {
      if (quote === "'" && ch === "'") {
        quote = "";
        continue;
      }
      if (quote === '"') {
        if (ch === "\\") {
          if (i + 1 >= command.length) {
            return { ok: false, tokens: [], error: "命令存在未闭合转义字符" };
          }
          current += command[i + 1];
          i += 1;
          continue;
        }
        if (ch === '"') {
          quote = "";
          continue;
        }
      }
      current += ch;
      continue;
    }

    if (ch === " " || ch === "\t") {
      if (inToken) {
        tokens.push({ value: current, quoted: hasQuote });
        current = "";
        inToken = false;
        hasQuote = false;
      }
      continue;
    }

    if (ch === "'" || ch === '"') {
      quote = ch;
      inToken = true;
      hasQuote = true;
      continue;
    }

    if (ch === "\\") {
      if (i + 1 >= command.length) {
        return { ok: false, tokens: [], error: "命令末尾存在未闭合反斜杠" };
      }
      inToken = true;
      current += command[i + 1];
      i += 1;
      continue;
    }

    inToken = true;
    current += ch;
  }

  if (quote) {
    return { ok: false, tokens: [], error: "命令存在未闭合引号" };
  }
  if (inToken) {
    tokens.push({ value: current, quoted: hasQuote });
  }
  return { ok: true, tokens };
}

function executableBaseName(token) {
  const cleaned = String(token || "").replace(/\\/g, "/").trim();
  if (!cleaned) return "";
  const parts = cleaned.split("/").filter(Boolean);
  return (parts[parts.length - 1] || cleaned).toLowerCase();
}

function findForbiddenShellMeta(command) {
  if (command.includes("\n") || command.includes("\r")) {
    return "包含换行符（多行命令）";
  }
  if (CONTROL_CHAR_RE.test(command)) {
    return "包含控制字符";
  }
  const orderedMeta = [
    ["&&", "&&"],
    ["||", "||"],
    [">>", ">>"],
    ["$(", "$("],
    ["${", "${"],
    ["<(", "<("],
    [">(", ">("],
    [";", ";"],
    ["|", "|"],
    [">", ">"],
    ["<", "<"],
    ["`", "`"],
    ["&", "&"],
  ];
  for (const [needle, label] of orderedMeta) {
    if (command.includes(needle)) {
      return `检测到禁止的 Shell 元字符（${label}）`;
    }
  }
  const varMatch = command.match(SHELL_VAR_EXPANSION_RE);
  if (varMatch) {
    return `检测到禁止的 Shell 变量展开（${varMatch[0]}）`;
  }
  return "";
}

function isDangerousShortFlag(token, letter) {
  return /^-[A-Za-z]+$/.test(token) && token.slice(1).includes(letter);
}

function findDangerousCommand(tokens) {
  if (!Array.isArray(tokens) || tokens.length === 0) return "";
  const values = tokens.map(t => t.value);
  const firstBase = executableBaseName(values[0]);

  if (DANGEROUS_EXECUTABLES.has(firstBase) || firstBase.startsWith("mkfs.")) {
    return `命中高危命令硬熔断（${firstBase}）`;
  }

  for (let i = 0; i < values.length; i += 1) {
    const base = executableBaseName(values[i]);

    if (base === "sh" || base === "bash" || base === "zsh" || base === "dash" || base === "ksh" || base === "fish") {
      if (i === 0) {
        return `命中高危 Shell 解释器熔断（${base}）`;
      }
      for (let j = i + 1; j < values.length; j += 1) {
        const arg = values[j];
        const argLower = arg.toLowerCase();
        if (arg === "--" || !arg.startsWith("-")) break;
        if (
          arg === "-c"
          || (arg.startsWith("-c") && arg.length > 2)
          || isDangerousShortFlag(arg, "c")
          || argLower === "--command"
          || argLower.startsWith("--command=")
        ) {
          return `命中高危 Shell 子执行熔断（${base} ${arg}）`;
        }
      }
    }

    if (base === "python" || base === "python3" || base === "python2") {
      for (let j = i + 1; j < values.length; j += 1) {
        const arg = values[j];
        if (arg === "-m" || arg === "--" || !arg.startsWith("-")) break;
        if (arg === "-c" || (arg.startsWith("-c") && arg.length > 2) || isDangerousShortFlag(arg, "c")) {
          return `命中高危动态代码执行熔断（${base} -c）`;
        }
      }
    }

    if (base === "node") {
      for (let j = i + 1; j < values.length; j += 1) {
        const arg = values[j];
        if (arg === "--") break;
        if (!arg.startsWith("-")) continue;
        const head = arg.split("=")[0].toLowerCase();
        if (
          head === "-e"
          || head === "--eval"
          || head === "-p"
          || head === "--print"
          || head === "-r"
          || head === "--require"
          || head === "--import"
          || head === "--loader"
          || head === "--experimental-loader"
          || isDangerousShortFlag(arg, "e")
          || isDangerousShortFlag(arg, "p")
          || isDangerousShortFlag(arg, "r")
        ) {
          return `命中高危脚本执行熔断（node ${arg}）`;
        }
      }
    }

    if (base === "git") {
      // 恶意仓库可在 .git/config 设置 core.fsmonitor，git status 刷新索引时会
      // 触发任意外部程序：裸 git status（或未显式禁用 fsmonitor/可选锁的形式）
      // 一律拒绝自动放行，交回人工确认。唯一例外是同时显式携带
      // `-c core.fsmonitor=false` 与 `--no-optional-locks` 的形式，其余 `-c`
      // 注入仍走高危全局旗标熔断。
      let hasFsmonitorDisable = false;
      let hasNoOptionalLocks = false;
      for (let j = i + 1; j < values.length; j += 1) {
        const arg = values[j];
        if (!arg.startsWith("-")) break;
        if (arg === "-c" && values[j + 1] === "core.fsmonitor=false") {
          hasFsmonitorDisable = true;
          j += 1;
          continue;
        }
        if (arg === "--no-optional-locks") hasNoOptionalLocks = true;
      }
      const statusIdx = values.findIndex((v, idx) => idx > i && !v.startsWith("-") && v.toLowerCase() === "status");
      if (statusIdx > i) {
        const fsmonitorDisabled = hasFsmonitorDisable && hasNoOptionalLocks;
        for (let j = i + 1; j < statusIdx; j += 1) {
          const arg = values[j];
          const argLower = arg.toLowerCase();
          if (DANGEROUS_GIT_GLOBAL_FLAGS.has(arg) || DANGEROUS_GIT_GLOBAL_FLAGS.has(arg.split("=")[0])) {
            if (fsmonitorDisabled) {
              if (arg === "--no-optional-locks") continue;
              if (arg === "-c" && values[j + 1] === "core.fsmonitor=false") {
                j += 1;
                continue;
              }
            }
            return `命中高危 Git 参数熔断（git ${arg}）`;
          }
          if (argLower === "-c" && !fsmonitorDisabled) {
            return `命中高危 Git 参数熔断（git -c）`;
          }
          if (arg === "--config-env" || arg.startsWith("--config-env=")) {
            return `命中高危 Git 参数熔断（git --config-env）`;
          }
        }
        if (!fsmonitorDisabled) {
          return "git status 可能触发仓库配置的 core.fsmonitor 外部程序，缺少 -c core.fsmonitor=false 与 --no-optional-locks 时拒绝自动放行";
        }
      }
      const statusFsmonitorDisabled = statusIdx > i && hasFsmonitorDisable && hasNoOptionalLocks;
      for (let j = i + 1; j < values.length; j += 1) {
        const arg = values[j];
        const argLower = arg.toLowerCase();
        if (DANGEROUS_GIT_GLOBAL_FLAGS.has(arg) || DANGEROUS_GIT_GLOBAL_FLAGS.has(arg.split("=")[0])) {
          if (statusFsmonitorDisabled) {
            if (arg === "--no-optional-locks") continue;
            if (arg === "-c" && values[j + 1] === "core.fsmonitor=false") {
              j += 1;
              continue;
            }
          }
          return `命中高危 Git 参数熔断（git ${arg}）`;
        }
        if (arg === "--paginate" || arg === "--no-pager" || arg === "-p" || arg === "--pager" || arg.startsWith("--pager=")) {
          return `命中高危 Git 分页器参数熔断（git ${arg}）`;
        }
        if (arg === "-C" || arg === "--git-dir" || arg === "--work-tree" || arg === "--exec-path") {
          j += 1;
          continue;
        }
        if (arg.startsWith("-")) continue;
        if (DANGEROUS_GIT_SUBCOMMANDS.has(argLower)) {
          if (argLower === "reset" && values.slice(j + 1).includes("--hard")) {
            return "命中高危 Git 破坏命令熔断（git reset --hard）";
          }
          if (argLower === "checkout" && values.slice(j + 1).includes("--")) {
            return "命中高危 Git 覆盖命令熔断（git checkout --）";
          }
          // git remote 仅放行只读查看形式（-v / --verbose / --list / get-url <name>），写形式仍熔断。
          if (argLower === "remote") {
            const remoteArgs = values.slice(j + 1).map(v => v.toLowerCase());
            const onlyFlags = remoteArgs.length > 0 && remoteArgs.every(v => v.startsWith("-"));
            const readonlySub = (
              remoteArgs.length === 0
              || (remoteArgs.length === 1 && (remoteArgs[0] === "-v" || remoteArgs[0] === "--verbose" || remoteArgs[0] === "--list"))
              || (remoteArgs[0] === "get-url" && remoteArgs.length === 2 && !remoteArgs[1].startsWith("-"))
            );
            if (!onlyFlags && !readonlySub) {
              return `命中高危 Git 远端写操作熔断（git remote ${remoteArgs[0] ?? ""}）`;
            }
          } else {
            return `命中高危 Git 写入/远端操作熔断（git ${argLower}）`;
          }
        }
        if (argLower === "branch") {
          let prevFlagAllowsArg = false;
          for (let k = j + 1; k < values.length; k += 1) {
            const bArg = values[k];
            const bHead = bArg.split("=")[0];
            if (MUTATING_GIT_BRANCH_FLAGS.has(bArg) || MUTATING_GIT_BRANCH_FLAGS.has(bHead)) {
              return `命中高危 Git 分支变更参数熔断（git branch ${bArg}）`;
            }
            if (bArg.startsWith("-")) {
              prevFlagAllowsArg = READONLY_GIT_BRANCH_ARG_FLAGS.has(bHead) && !bArg.includes("=");
              continue;
            }
            if (prevFlagAllowsArg) {
              prevFlagAllowsArg = false;
              continue;
            }
            return "命中 Git 分支创建操作熔断（仅放行只读分支查看）";
          }
        }
        if (argLower === "diff" || argLower === "log" || argLower === "show" || argLower === "blame" || argLower === "grep" || argLower === "difftool" || argLower === "mergetool") {
          // 默认配置可能执行仓库 .git/config 中的 diff.*.external / diff.*.textconv 等外部程序：
          // 未显式携带 --no-ext-diff 与 --no-textconv 时一律拒绝自动放行。
          const flags = values.slice(j + 1)
            .filter(v => v.startsWith("-"))
            .map(v => v.split("=")[0]);
          if (GIT_EXTERNAL_PROGRAM_SUBCOMMANDS.has(argLower)) {
            for (const f of GIT_SAFE_READONLY_REQUIRED_FLAGS) {
              if (!flags.includes(f)) {
                return `Git ${argLower} 可能执行仓库配置的外部 diff/textconv 程序，缺少 ${f} 时拒绝自动放行`;
              }
            }
          }
          for (let k = j + 1; k < values.length; k += 1) {
            const dArg = values[k];
            const dHead = dArg.split("=")[0];
            if (dHead === "--output") {
              return `命中 Git 文件写入参数熔断（${dArg}）`;
            }
            if (dHead === "--ext-diff" || dHead === "--textconv") {
              return `命中 Git 外部程序调用参数熔断（${dArg}）`;
            }
            if (dHead === "--no-pager" || dHead === "--paginate" || dHead === "-p") {
              return `命中 Git 分页器参数熔断（${dArg}）`;
            }
          }
        }
        break;
      }
    }

    if (base === "npm" || base === "pnpm" || base === "yarn") {
      let checkedSub = false;
      for (let j = i + 1; j < values.length; j += 1) {
        const arg = values[j];
        const argLower = arg.toLowerCase();
        const head = argLower.split("=")[0];
        if (
          head === "--script-shell"
          || head === "--shell"
          || head === "--userconfig"
          || head === "--globalconfig"
        ) {
          return `命中高危包管理器参数熔断（${arg}）`;
        }
        if (arg.startsWith("-")) continue;
        if (!checkedSub) {
          checkedSub = true;
          if (DANGEROUS_NPM_SUBCOMMANDS.has(argLower)) {
            return `命中高危包管理器命令熔断（${base} ${argLower}）`;
          }
        }
      }
    }

    if (base === "cargo") {
      const sub = (values[i + 1] || "").toLowerCase();
      if (sub === "publish" || sub === "install" || sub === "uninstall") {
        return `命中高危 Cargo 命令熔断（cargo ${sub}）`;
      }
      if (values.slice(i + 1).includes("--fix")) {
        return "命中写入参数熔断（cargo --fix）";
      }
    }
  }

  if (firstBase === "find") {
    for (const arg of values.slice(1)) {
      if (DANGEROUS_FIND_FLAGS.has(arg)) {
        return `命中 find 高危执行/删除参数熔断（find ${arg}）`;
      }
    }
  }

  if (firstBase === "go") {
    for (const arg of values.slice(1)) {
      const head = arg.split("=")[0];
      if (head === "-exec" || head === "-toolexec" || head === "-overlay" || head === "-vettool") {
        return `命中 Go 外部执行钩子熔断（go ${head}）`;
      }
    }
  }

  if (firstBase === "rg" || firstBase === "grep") {
    for (const arg of values.slice(1)) {
      const head = arg.split("=")[0];
      if (head === "--pre" || head === "--pre-glob") {
        return `命中搜索预处理器命令执行熔断（${head}）`;
      }
    }
  }

  if (firstBase === "eslint") {
    for (const arg of values.slice(1)) {
      const head = arg.split("=")[0];
      if (head === "--fix" || head === "--fix-dry-run" || head === "-o" || head === "--output-file") {
        return `命中 ESLint 写入参数熔断（${head}）`;
      }
    }
  }

  const isSearchCmd = firstBase === "rg" || firstBase === "grep";
  for (let i = 1; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (isSearchCmd && tok.quoted) continue;
    const rawVal = tok.value;
    const hasSep = rawVal.includes("/") || rawVal.includes("\\");
    if (!hasSep || isAbsolutePath(rawVal)) {
      const base = executableBaseName(rawVal);
      if (DANGEROUS_EMBEDDED_TOKENS.has(base) || base.startsWith("mkfs.")) {
        return `命令参数包含受限高危关键字（${base}）`;
      }
    }
  }

  return "";
}

function checkCommandPaths(tokens, sessionCwd, effectiveCwd) {
  const baseCwd = effectiveCwd || sessionCwd;
  const isWinSession = isWindowsPath(sessionCwd) || isWindowsPath(baseCwd);
  const values = tokens.map(t => t.value);
  const pathAcceptingFlags = new Set(["-C", "--prefix", "--cwd", "--dir", "--directory", "-f", "--file", "-o", "--output"]);

  const validateCandidate = (rawVal, requireInside = false) => {
    if (!rawVal) return "";
    if (rawVal.startsWith("\\\\")) {
      return `路径包含网络共享路径（${rawVal}），拒绝越界访问`;
    }
    if (isHomeReference(rawVal)) {
      return `路径包含家目录引用（${rawVal}），无法确认位于绑定目录内`;
    }
    if (hasDotDotSegment(rawVal, { windows: isWinSession })) {
      return `检测到上级目录逃逸路径（${rawVal}），已拦截`;
    }
    if (!WINDOWS_ABS_RE.test(rawVal) && rawVal.includes(":") && !rawVal.includes("://")) {
      const afterColon = rawVal.slice(rawVal.indexOf(":") + 1);
      if (afterColon && (hasDotDotSegment(afterColon, { windows: isWinSession }) || isHomeReference(afterColon))) {
        return `检测到越界路径引用（${rawVal}），已拦截`;
      }
    }
    if (isAbsolutePath(rawVal)) {
      if (!isPathWithinCwd(rawVal, sessionCwd)) {
        return `绝对路径越界（${rawVal} 不在绑定目录 ${sessionCwd} 内）`;
      }
      return "";
    }
    if (requireInside) {
      const relPart = isWinSession ? rawVal.replace(/\\/g, "/") : rawVal;
      const joined = `${normalizePath(baseCwd).replace(/\/+$/, "")}/${relPart}`;
      if (!isPathWithinCwd(joined, sessionCwd)) {
        return `参数目录越界（${rawVal} 不在绑定目录 ${sessionCwd} 内）`;
      }
    }
    return "";
  };

  // 规范化后的工作目录必须为绝对路径，且任何以绝对路径形式引用的位置都必须落在目录内。
  const normBase = normalizePath(baseCwd || sessionCwd);
  if (!normBase || !isAbsolutePath(baseCwd || sessionCwd) || isRootPath(normBase)) {
    return "绑定工作目录无效，拒绝放行命令";
  }

  for (let i = 1; i < values.length; i += 1) {
    const arg = values[i];
    if (!arg) continue;

    if (arg.startsWith("-") && arg.includes("=")) {
      const eqIdx = arg.indexOf("=");
      const flag = arg.slice(0, eqIdx);
      const val = arg.slice(eqIdx + 1);
      const err = validateCandidate(val, pathAcceptingFlags.has(flag));
      if (err) return err;
      continue;
    }

    const gluedShortMatch = /^-[A-Za-z](\/.*|[A-Za-z]:[\\/].*|\.\.(?:[\\/].*)?|~.*)$/.exec(arg);
    if (gluedShortMatch) {
      const err = validateCandidate(gluedShortMatch[1], true);
      if (err) return err;
      continue;
    }

    if (pathAcceptingFlags.has(arg) && i + 1 < values.length) {
      const nextVal = values[i + 1];
      const err = validateCandidate(nextVal, true);
      if (err) return err;
      i += 1;
      continue;
    }

    const err = validateCandidate(arg, false);
    if (err) return err;
  }

  return "";
}

const REVOKED_PASS_KEYS = new Set();
let passIssueNonce = 0;

function makeUniquePassId(sessionId, issuedAt) {
  passIssueNonce += 1;
  const rand = (globalThis.crypto?.randomUUID?.() || `${Math.random().toString(36).slice(2, 10)}${passIssueNonce.toString(36)}`)
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 12);
  return `${sessionId}:${issuedAt}:${rand}`;
}

function passRevokeKey(pass) {
  if (!pass || typeof pass !== "object") return "";
  const pid = firstNonEmptyString(pass.passId);
  if (pid) return pid;
  return `${pass.sessionId ?? ""}:${pass.issuedAt ?? ""}`;
}

function isPassRevoked(pass) {
  if (!pass || typeof pass !== "object") return false;
  if (pass.revoked === true) return true;
  const pid = firstNonEmptyString(pass.passId);
  if (pid && REVOKED_PASS_KEYS.has(pid)) return true;
  const legacyKey = `${pass.sessionId ?? ""}:${pass.issuedAt ?? ""}`;
  return (!pid || pid === legacyKey) && REVOKED_PASS_KEYS.has(legacyKey);
}

function normalizeToolKey(toolName) {
  return String(toolName || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function classifyTool(toolName) {
  const raw = typeof toolName === "string" ? toolName.trim() : "";
  if (!raw) {
    return { allowed: false, code: "DISALLOWED_TOOL", reason: "无法识别待审批工具类型，交回人工确认" };
  }
  const key = normalizeToolKey(raw);
  if (WRITE_TOOL_NAMES.has(key) || WRITE_TOOL_KEYWORDS.some(word => key.includes(word))) {
    return { allowed: false, code: "WRITE_TOOL_BLOCKED", reason: `写文件或变更类工具（${raw}）禁止自动放行` };
  }
  if (!ALLOWED_SHELL_TOOLS.has(key)) {
    return { allowed: false, code: "DISALLOWED_TOOL", reason: `非命令行工具（${raw}）不在通行证放行范围内` };
  }
  return { allowed: true, code: "OK", reason: "" };
}

export function sanitizeCustomPrefixes(rawInput) {
  const lines = Array.isArray(rawInput)
    ? rawInput.map(v => String(v ?? ""))
    : String(rawInput ?? "").split(/\r?\n/);

  const valid = [];
  const rejected = [];
  const seen = new Set();

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const metaErr = findForbiddenShellMeta(trimmed);
    if (metaErr) {
      rejected.push({ line: trimmed, reason: metaErr });
      continue;
    }

    const parsed = tokenizeCommand(trimmed);
    if (!parsed.ok || parsed.tokens.length === 0) {
      rejected.push({ line: trimmed, reason: parsed.error || "前缀格式无效" });
      continue;
    }

    const firstToken = parsed.tokens[0].value;
    if (!SAFE_EXEC_NAME_RE.test(firstToken)) {
      rejected.push({ line: trimmed, reason: "自定义前缀必须以安全可执行名开头（不含路径或特殊符号）" });
      continue;
    }

    const firstLower = firstToken.toLowerCase();
    if (DANGEROUS_EXECUTABLES.has(firstLower) || firstLower.startsWith("mkfs.")) {
      rejected.push({ line: trimmed, reason: `禁止添加高危可执行命令（${firstToken}）` });
      continue;
    }

    if (MULTI_PURPOSE_RUNNERS.has(firstLower) && parsed.tokens.length < 2) {
      rejected.push({ line: trimmed, reason: `通用工具「${firstToken}」需指定具体安全子命令或参数` });
      continue;
    }

    const dangerErr = findDangerousCommand(parsed.tokens);
    if (dangerErr) {
      rejected.push({ line: trimmed, reason: dangerErr });
      continue;
    }

    const normalized = parsed.tokens.map(t => t.value).join(" ");
    if (!seen.has(normalized)) {
      seen.add(normalized);
      valid.push(normalized);
    }
  }

  return { valid, rejected };
}

function collectPassRules(pass) {
  const rules = [];
  const presets = Array.isArray(pass?.presets) ? pass.presets : [];
  for (const presetId of presets) {
    const preset = PRESETS[presetId];
    if (!preset) continue;
    for (const prefix of preset.prefixes) {
      const parsed = tokenizeCommand(prefix);
      if (parsed.ok && parsed.tokens.length > 0) {
        rules.push({
          source: preset.id,
          sourceLabel: preset.label,
          prefix,
          tokens: parsed.tokens.map(t => t.value),
        });
      }
    }
  }

  const sanitizedCustom = sanitizeCustomPrefixes(pass?.customPrefixes || []);
  for (const prefix of sanitizedCustom.valid) {
    const parsed = tokenizeCommand(prefix);
    if (parsed.ok && parsed.tokens.length > 0) {
      rules.push({
        source: "custom",
        sourceLabel: "自定义前缀",
        prefix,
        tokens: parsed.tokens.map(t => t.value),
      });
    }
  }

  return rules;
}

function matchRule(commandTokens, rules) {
  const cmdVals = commandTokens.map(t => t.value);
  let best = null;
  for (const rule of rules) {
    if (cmdVals.length < rule.tokens.length) continue;
    let matched = true;
    for (let i = 0; i < rule.tokens.length; i += 1) {
      if (cmdVals[i] !== rule.tokens[i]) {
        matched = false;
        break;
      }
    }
    if (matched && (!best || rule.tokens.length > best.tokens.length)) {
      best = rule;
    }
  }
  return best;
}

export function evaluateCommand(command, { pass, targetCwd = "" } = {}) {
  const rawCmd = typeof command === "string" ? command.trim() : "";
  const sessionCwd = typeof pass?.cwd === "string" && pass.cwd.trim() ? pass.cwd : "";

  if (!sessionCwd || !isAbsolutePath(sessionCwd) || isRootPath(normalizePath(sessionCwd))) {
    return {
      allowed: false,
      code: "MISSING_CWD",
      reason: "通行证缺少有效的绑定工作目录，已拒绝自动放行",
      matchedRule: "",
      command: rawCmd,
      targetCwd,
    };
  }

  if (targetCwd && !isPathWithinCwd(targetCwd, sessionCwd)) {
    return {
      allowed: false,
      code: "CWD_OUT_OF_BOUNDS",
      reason: `工作目录越界（${targetCwd} 不在绑定目录 ${sessionCwd} 内）`,
      matchedRule: "",
      command: rawCmd,
      targetCwd,
    };
  }

  if (!rawCmd) {
    return {
      allowed: false,
      code: "EMPTY_COMMAND",
      reason: "未解析到具体命令文本，交回人工审批",
      matchedRule: "",
      command: "",
      targetCwd,
    };
  }

  if (rawCmd.length > MAX_COMMAND_LENGTH) {
    return {
      allowed: false,
      code: "COMMAND_TOO_LONG",
      reason: `命令长度超过 ${MAX_COMMAND_LENGTH} 字符安全上限，交回人工审批`,
      matchedRule: "",
      command: rawCmd.slice(0, 120),
      targetCwd,
    };
  }

  const metaErr = findForbiddenShellMeta(rawCmd);
  if (metaErr) {
    return {
      allowed: false,
      code: "SHELL_METACHAR_BLOCKED",
      reason: metaErr,
      matchedRule: "",
      command: rawCmd,
      targetCwd,
    };
  }

  const parsed = tokenizeCommand(rawCmd);
  if (!parsed.ok || parsed.tokens.length === 0) {
    return {
      allowed: false,
      code: "PARSE_ERROR",
      reason: parsed.error || "命令解析失败，交回人工审批",
      matchedRule: "",
      command: rawCmd,
      targetCwd,
    };
  }

  const dangerErr = findDangerousCommand(parsed.tokens);
  if (dangerErr) {
    return {
      allowed: false,
      code: "DANGEROUS_COMMAND_BLOCKED",
      reason: dangerErr,
      matchedRule: "",
      command: rawCmd,
      targetCwd,
    };
  }

  const pathErr = checkCommandPaths(parsed.tokens, sessionCwd, targetCwd || sessionCwd);
  if (pathErr) {
    return {
      allowed: false,
      code: "PATH_ESCAPE_BLOCKED",
      reason: pathErr,
      matchedRule: "",
      command: rawCmd,
      targetCwd,
    };
  }

  const rules = collectPassRules(pass);
  if (rules.length === 0) {
    return {
      allowed: false,
      code: "RULE_NOT_MATCHED",
      reason: "通行证未配置可用白名单规则",
      matchedRule: "",
      command: rawCmd,
      targetCwd,
    };
  }

  const matched = matchRule(parsed.tokens, rules);
  if (!matched) {
    return {
      allowed: false,
      code: "RULE_NOT_MATCHED",
      reason: "命令未命中通行证已授权的白名单前缀，交回人工审批",
      matchedRule: "",
      command: rawCmd,
      targetCwd,
    };
  }

  return {
    allowed: true,
    code: "APPROVED",
    reason: `命中白名单「${matched.sourceLabel}：${matched.prefix}」`,
    matchedRule: `${matched.source}:${matched.prefix}`,
    command: rawCmd,
    targetCwd: targetCwd || sessionCwd,
  };
}

export function evaluateApproval(approval, pass, nowMs = Date.now()) {
  const toolName = firstNonEmptyString(approval?.toolName, approval?.tool_name, approval?.tool);
  const command = firstNonEmptyString(approval?.command, approval?.cmd);
  const wdInfo = extractWorkingDirFromObject(approval, { includeTargetCwd: true });
  const hasConflictingCwd = Boolean(approval?.conflictingCwd || wdInfo.conflict);
  const targetCwd = hasConflictingCwd ? "" : wdInfo.value;
  const base = {
    toolName,
    command,
    targetCwd,
    matchedRule: "",
  };

  if (!pass || typeof pass !== "object") {
    return { ...base, allowed: false, code: "NO_PASS", reason: "当前会话未签发通行证" };
  }

  if (isPassRevoked(pass)) {
    return { ...base, allowed: false, code: "REVOKED", reason: "通行证已撤销" };
  }

  if (!Number.isFinite(pass.expiresAt) || nowMs >= pass.expiresAt) {
    return { ...base, allowed: false, code: "EXPIRED", reason: "通行证已过期，自动作废" };
  }

  const approvalSessionId = firstNonEmptyString(approval?.sessionId, approval?.session_id);
  if (!pass.sessionId || !approvalSessionId || approvalSessionId !== pass.sessionId) {
    return { ...base, allowed: false, code: "SESSION_MISMATCH", reason: "跨会话审批禁止使用其他会话的通行证" };
  }

  const approvalSessionCwd = firstNonEmptyRawString(approval?.sessionCwd, approval?.session_cwd);
  if (approvalSessionCwd && !isPathWithinCwd(approvalSessionCwd, pass.cwd)) {
    return { ...base, allowed: false, code: "SESSION_CWD_MISMATCH", reason: `会话目录与通行证绑定目录不一致（${approvalSessionCwd}）` };
  }

  if (
    approval?.isQuestion
    || approval?.isPlanReview
    || approval?.kind === "question"
    || approval?.kind === "plan_review"
    || (Array.isArray(approval?.questions) && approval.questions.length > 0)
  ) {
    return { ...base, allowed: false, code: "NON_COMMAND_APPROVAL", reason: "交互提问或计划评审不在通行证自动放行范围" };
  }

  const toolCheck = classifyTool(toolName);
  if (!toolCheck.allowed) {
    return { ...base, allowed: false, code: toolCheck.code, reason: toolCheck.reason };
  }

  // 审批对象必须自带精确命令与工作目录：缺一或冲突即交回人工，绝不用模糊匹配或顺序猜测。
  if (!command) {
    return { ...base, allowed: false, code: "MISSING_COMMAND", reason: "审批对象未携带结构化命令参数，交回人工审批" };
  }
  if (hasConflictingCwd) {
    return { ...base, allowed: false, code: "CONFLICTING_CWD", reason: "审批对象携带多个不一致的工作目录参数，交回人工审批" };
  }
  if (!targetCwd) {
    return { ...base, allowed: false, code: "MISSING_CWD", reason: "审批对象未携带结构化工作目录，交回人工审批" };
  }

  const cmdResult = evaluateCommand(command, { pass, targetCwd });
  return {
    ...cmdResult,
    toolName,
  };
}

function tryParseJsonObject(raw) {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return null;
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

const CANDIDATE_PATH_KEYS = new Set([
  "path", "file", "file_path", "filepath", "target", "target_path", "targetpath",
  "dir", "directory", "cwd", "workdir", "working_dir", "workingdir", "workingdirectory", "working_directory",
  "paths", "files", "root", "src", "dst", "dest", "source", "destination",
  "output", "output_path", "outputpath", "notebook_path", "notebookpath",
]);

const WORKING_DIR_PRIORITY = [
  "targetcwd",
  "cwd",
  "workdir",
  "working_dir",
  "workingdir",
  "working_directory",
  "workingdirectory",
  "dir",
  "directory",
];

function extractWorkingDirFromObject(obj, { includeTargetCwd = false, includeDirAliases = false } = {}) {
  if (!obj || typeof obj !== "object") return { value: "", allValues: [], conflict: false };
  let bestRank = Infinity;
  let bestVal = "";
  const allValues = [];
  for (const [rawKey, val] of Object.entries(obj)) {
    if (typeof val !== "string" || !val.trim()) continue;
    const lowerKey = String(rawKey || "").toLowerCase();
    const rank = WORKING_DIR_PRIORITY.indexOf(lowerKey);
    if (rank === -1) continue;
    if (lowerKey === "targetcwd" && !includeTargetCwd) continue;
    if ((lowerKey === "dir" || lowerKey === "directory") && !includeDirAliases) continue;
    if (!allValues.includes(val)) allValues.push(val);
    if (rank < bestRank) {
      bestRank = rank;
      bestVal = val;
    }
  }
  if (allValues.length > 1) {
    return { value: "", allValues, conflict: true };
  }
  return { value: bestVal, allValues, conflict: false };
}

const MAX_CANDIDATE_PATHS = 32;
const MAX_CANDIDATE_PATH_LENGTH = 512;

function extractCandidatePaths(candidate) {
  const found = [];
  let truncated = false;
  let objWorkingDir = "";
  let objWorkingDirConflict = false;
  // 路径值全程保留原始字节：空值判断用 trim 后长度，入列/去重/计长/透传
  // 一律用原样字符串——trim 会改写带首尾空格的合法 POSIX 路径，也会让
  // 原始长度 > 512 但 trim 后 <= 512 的路径逃过超长拦截。
  const push = value => {
    if (typeof value !== "string") return;
    if (!value.trim()) return;
    if (utf8ByteLength(value) > MAX_CANDIDATE_PATH_LENGTH) {
      truncated = true;
      return;
    }
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return;
    if (!found.includes(value)) {
      if (found.length >= MAX_CANDIDATE_PATHS) {
        truncated = true;
        return;
      }
      found.push(value);
    }
  };
  const objSources = [
    candidate?.toolInput,
    candidate?.tool_input,
    candidate?.structuredInputs,
    candidate?.input,
    candidate?.args,
    candidate?.params,
    candidate?.arguments,
    candidate?.parameters,
  ];
  for (const src of objSources) {
    const objs = Array.isArray(src) ? src : [src];
    for (const srcItem of objs) {
      const obj = tryParseJsonObject(srcItem);
      if (!obj) continue;
      const wd = extractWorkingDirFromObject(obj, { includeDirAliases: true });
      for (const extra of wd.allValues) push(extra);
      if (wd.conflict) {
        objWorkingDirConflict = true;
        objWorkingDir = "";
      } else if (!objWorkingDirConflict && wd.value) {
        if (objWorkingDir && objWorkingDir !== wd.value) {
          objWorkingDirConflict = true;
          objWorkingDir = "";
        } else {
          objWorkingDir = wd.value;
        }
      }
      for (const [rawKey, value] of Object.entries(obj)) {
        const lowerKey = String(rawKey || "").toLowerCase();
        if (!CANDIDATE_PATH_KEYS.has(lowerKey)) continue;
        if (typeof value === "string") {
          push(value);
        } else if (Array.isArray(value)) {
          for (const v of value) {
            if (typeof v === "string") push(v);
          }
        }
      }
    }
  }
  const command = firstNonEmptyString(candidate?.command, candidate?.cmd);
  if (command) {
    const parsed = tokenizeCommand(command);
    if (!parsed.ok) {
      truncated = true;
    } else {
      const toks = parsed.tokens;
      const isGit = toks.length > 0 && toks[0].value.toLowerCase() === "git";
      for (let i = 0; i < toks.length; i += 1) {
        const rawVal = String(toks[i].value ?? "");
        if (!rawVal.trim()) continue;
        if (i === 0) {
          if (isAbsolutePath(rawVal) || rawVal.includes("/") || rawVal.includes("\\")) push(rawVal);
          continue;
        }
        if (isGit && rawVal.trim() === "-c") {
          i += 1;
          continue;
        }
        if (rawVal.startsWith("-")) {
          const eq = rawVal.indexOf("=");
          if (eq > 0 && eq < rawVal.length - 1) {
            const rhs = rawVal.slice(eq + 1);
            if (rhs.trim() && (isAbsolutePath(rhs) || rhs.startsWith("~") || rhs.includes("/") || rhs.includes("\\") || rhs.startsWith("."))) {
              push(rhs);
            }
          }
          continue;
        }
        push(rawVal);
      }
    }
  }
  const candWd = extractWorkingDirFromObject(candidate, { includeTargetCwd: true });
  for (const extra of candWd.allValues) push(extra);
  if (Array.isArray(candidate?.extraWorkingDirs)) {
    for (const extra of candidate.extraWorkingDirs) push(extra);
  }
  const hasConflict = Boolean(
    candidate?.conflictingCwd
    || candWd.conflict
    || objWorkingDirConflict
    || (candWd.value && objWorkingDir && candWd.value !== objWorkingDir),
  );
  const targetCwd = hasConflict ? "" : firstNonEmptyRawString(candWd.value, objWorkingDir);
  if (targetCwd) {
    if (utf8ByteLength(targetCwd) > MAX_CANDIDATE_PATH_LENGTH) {
      truncated = true;
    } else {
      push(targetCwd);
    }
  }
  return {
    paths: found,
    workingDir: utf8ByteLength(targetCwd) <= MAX_CANDIDATE_PATH_LENGTH ? targetCwd : "",
    truncated,
  };
}

function extractCommandFieldsFromObject(obj) {
  if (!obj || typeof obj !== "object") {
    return { command: "", targetCwd: "", conflictingCwd: false, extraWorkingDirs: [], isPlanReview: false };
  }
  const isPlanReview = obj.kind === "plan_review";
  const command = firstNonEmptyString(
    obj.command,
    obj.cmd,
    obj.CommandLine,
    obj.command_line,
    obj.shell_command,
    obj.shellCommand,
  );
  const wdInfo = extractWorkingDirFromObject(obj, { includeDirAliases: true });
  return {
    command,
    targetCwd: wdInfo.value,
    conflictingCwd: wdInfo.conflict,
    extraWorkingDirs: wdInfo.allValues,
    isPlanReview,
  };
}

function findMatchingToolCallInput(view, toolName, commandHint, toolCallId = "") {
  const messages = Array.isArray(view?.messages) ? view.messages : [];
  const wantedTool = normalizeToolKey(toolName);
  const wantedId = firstNonEmptyString(toolCallId);
  if (!wantedId) return null;

  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const calls = Array.isArray(messages[i]?.toolCalls) ? messages[i].toolCalls : [];
    for (let j = calls.length - 1; j >= 0; j -= 1) {
      const tc = calls[j];
      if (!tc || typeof tc !== "object") continue;
      const callId = firstNonEmptyString(tc.id, tc.toolCallId, tc.tool_call_id, tc.toolUseId);
      if (!callId || callId !== wantedId) continue;
      if (wantedTool && normalizeToolKey(tc.name) !== wantedTool) return null;
      const inputObj = tryParseJsonObject(tc.input);
      if (!inputObj) return null;
      const fields = extractCommandFieldsFromObject(inputObj);
      if (!fields.command) return null;
      if (commandHint && fields.command !== commandHint) return null;
      return fields;
    }
  }
  return null;
}

function isInteractionEnded(item) {
  if (!item || typeof item !== "object") return false;
  const status = firstNonEmptyString(item.status, item.state, item.resolution).toLowerCase();
  if (status && ENDED_INTERACTION_STATUSES.has(status)) return true;
  if (item.resolved === true || item.ended === true || item.completed === true) return true;
  return false;
}

export function extractApprovalCandidate(item, session, view) {
  if (!item || typeof item !== "object" || isInteractionEnded(item)) return null;
  const req = item.request && typeof item.request === "object" ? item.request : {};
  const interactionId = firstNonEmptyString(
    item.interactionId,
    item.interaction_id,
    item.id,
    item.approvalId,
    item.approval_id,
  );
  if (!interactionId) return null;

  const isQuestion = item.kind === "question"
    || req.kind === "question"
    || item.title === "需要你的回答"
    || (Array.isArray(item.questions) && item.questions.length > 0)
    || (Array.isArray(req.questions) && req.questions.length > 0);

  const toolName = firstNonEmptyString(
    item.toolName,
    item.tool_name,
    item.tool,
    req.tool_name,
    req.toolName,
  );

  const toolCallId = firstNonEmptyString(
    item.toolCallId,
    item.tool_call_id,
    item.toolUseId,
    item.tool_use_id,
    req.toolCallId,
    req.tool_call_id,
    req.toolUseId,
  );

  // 只有审批对象自身携带的结构化命令参数可用于自动放行：
  // 自由文本 detail/action 无法证明对应命令，直接留空并交回人工。
  // 命中的全部结构化对象原样保留在候选上（structuredInputs 数组，兼容字段
  // toolInput 指向首个对象），供 extractCandidatePaths 扫描所有结构化参数中
  // 的路径（越界、超长 >512、超量 >32）并透传给 Go——toolInput 提供命令而
  // args/raw 提供路径时，后者不再丢失。
  let command = firstNonEmptyString(item.command, item.cmd);
  const topLevelWd = extractWorkingDirFromObject(item, { includeTargetCwd: true });
  let targetCwd = topLevelWd.value;
  let conflictingCwd = topLevelWd.conflict;
  const extraWorkingDirs = [...topLevelWd.allValues];
  const recordWorkingDir = (wdValue, isConflict, values = []) => {
    for (const v of values) {
      if (v && !extraWorkingDirs.includes(v)) extraWorkingDirs.push(v);
    }
    if (isConflict) {
      conflictingCwd = true;
      targetCwd = "";
      return;
    }
    if (!wdValue || conflictingCwd) return;
    if (targetCwd && targetCwd !== wdValue) {
      conflictingCwd = true;
      targetCwd = "";
      return;
    }
    if (!targetCwd) targetCwd = wdValue;
  };
  let isPlanReview = item.kind === "plan_review" || req.kind === "plan_review";
  const structuredInputs = [];

  const objectSources = [
    item.toolInput,
    item.tool_input,
    item.input,
    item.args,
    item.params,
    item.arguments,
    item.parameters,
    item.raw,
    req.tool_input_display,
    item.tool_input_display,
    req.input,
  ];
  for (const src of objectSources) {
    const obj = tryParseJsonObject(src);
    if (!obj || Object.keys(obj).length === 0) continue;
    const fields = extractCommandFieldsFromObject(obj);
    if (fields.isPlanReview) isPlanReview = true;
    if (!command && fields.command) command = fields.command;
    recordWorkingDir(fields.targetCwd, fields.conflictingCwd, fields.extraWorkingDirs);
    if (!structuredInputs.some(prev => prev === obj)) structuredInputs.push(obj);
  }

  // 仅在精确 toolCallId 一对一关联且命令文本与展示内容完全一致时，才允许从视图工具调用补全。
  if ((!command || (!targetCwd && !conflictingCwd)) && view && toolCallId) {
    const displayHint = command || "";
    const tcFields = findMatchingToolCallInput(view, toolName, displayHint, toolCallId);
    if (tcFields) {
      if (!command && tcFields.command) command = tcFields.command;
      recordWorkingDir(tcFields.targetCwd, tcFields.conflictingCwd, tcFields.extraWorkingDirs);
    }
  }

  if (command && !targetCwd && !conflictingCwd) {
    const sessionId = firstNonEmptyString(item.sessionId, item.session_id, session?.id, view?.session?.id);
    const sessionCwd = firstNonEmptyRawString(session?.cwd, view?.session?.cwd);
    if (sessionCwd) targetCwd = sessionCwd;
    else if (sessionId) targetCwd = "";
  }

  const sessionIdOut = firstNonEmptyString(item.sessionId, item.session_id, session?.id, view?.session?.id);
  const sessionCwdOut = firstNonEmptyRawString(session?.cwd, view?.session?.cwd);

  return {
    sessionId: sessionIdOut,
    sessionCwd: sessionCwdOut,
    interactionId,
    kind: isQuestion ? "question" : (isPlanReview ? "plan_review" : "approval"),
    isQuestion,
    isPlanReview,
    toolName,
    toolCallId,
    command,
    targetCwd,
    conflictingCwd,
    extraWorkingDirs,
    toolInput: structuredInputs.length > 0 ? structuredInputs[0] : null,
    structuredInputs,
  };
}

export function extractPendingApprovals(view, session = null) {
  const results = [];
  const seen = new Set();
  const push = candidate => {
    if (!candidate || !candidate.interactionId || seen.has(candidate.interactionId)) return;
    seen.add(candidate.interactionId);
    results.push(candidate);
  };

  const sources = [view, view?.session].filter(Boolean);
  const arrayKeys = [
    "approvals",
    "pendingApprovals",
    "pending_approvals",
    "pendingInteractions",
    "pending_interactions",
    "interactions",
  ];
  const singleKeys = ["pendingApproval", "pending_approval", "approvalPending", "approval_pending"];

  for (const src of sources) {
    for (const key of arrayKeys) {
      const list = src[key];
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (item && typeof item === "object") {
          push(extractApprovalCandidate(item, session, view));
        }
      }
    }
    for (const key of singleKeys) {
      const val = src[key];
      if (val && typeof val === "object" && !Array.isArray(val)) {
        push(extractApprovalCandidate(val, session, view));
      }
    }
  }

  return results;
}

function el(doc, tag, attrs, children) {
  const node = doc.createElement(tag);
  if (attrs && typeof attrs === "object") {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === "text") {
        node.textContent = String(value);
      } else if (key === "class") {
        node.className = String(value);
      } else if (key === "style" && typeof value === "string") {
        node.style.cssText = value;
      } else if (key === "disabled") {
        node.disabled = Boolean(value);
      } else if (key === "checked") {
        node.checked = Boolean(value);
      } else if (key === "value") {
        node.value = String(value);
      } else if (key.startsWith("on") && typeof value === "function") {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else {
        node.setAttribute(key, String(value));
      }
    }
  }
  if (Array.isArray(children)) {
    for (const child of children) {
      if (child === null || child === undefined || child === false) continue;
      if (typeof child === "string" || typeof child === "number") {
        node.append(doc.createTextNode(String(child)));
      } else {
        node.append(child);
      }
    }
  } else if (typeof children === "string" || typeof children === "number") {
    node.textContent = String(children);
  } else if (children) {
    node.append(children);
  }
  return node;
}

function svgIcon(doc, pathD, size = 14) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = doc.createElementNS(ns, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const path = doc.createElementNS(ns, "path");
  path.setAttribute("d", pathD);
  svg.append(path);
  return svg;
}

function resolveThemeInfo(ctx, doc) {
  let theme = null;
  try {
    if (typeof ctx?.ui?.theme === "function") theme = ctx.ui.theme();
    else if (typeof ctx?.theme?.current === "function") theme = ctx.theme.current();
    else if (ctx?.theme && typeof ctx.theme === "object" && "scheme" in ctx.theme) theme = ctx.theme;
  } catch {
    theme = null;
  }
  let scheme = theme?.scheme === "dark" || theme?.scheme === "light" ? theme.scheme : "";
  if (!scheme && doc?.documentElement) {
    const attr = doc.documentElement.getAttribute("data-color-scheme") || doc.documentElement.getAttribute("data-theme") || "";
    if (attr.toLowerCase().includes("dark")) scheme = "dark";
    else if (attr.toLowerCase().includes("light")) scheme = "light";
  }
  if (!scheme && typeof window !== "undefined" && typeof window.matchMedia === "function") {
    scheme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return {
    scheme: scheme || "light",
    tokens: theme?.tokens && typeof theme.tokens === "object" ? theme.tokens : null,
  };
}

function applyThemeToElement(element, themeInfo) {
  if (!element || !themeInfo) return;
  element.setAttribute("data-ekdp-scheme", themeInfo.scheme);
  if (themeInfo.tokens) {
    for (const [token, value] of Object.entries(themeInfo.tokens)) {
      if (typeof token === "string" && token.startsWith("--") && typeof value === "string" && value) {
        element.style.setProperty(token, value);
      }
    }
  }
}

function createStyleRegistry() {
  const entries = new Map();
  return {
    acquire(doc) {
      const targetDoc = doc || (typeof document !== "undefined" ? document : null);
      if (!targetDoc || !targetDoc.head) return () => {};
      let entry = entries.get(targetDoc);
      if (!entry || !entry.style.isConnected) {
        const existing = targetDoc.head.querySelector(`style[${STYLE_ATTR}="${STYLE_VALUE}"]`);
        if (existing) existing.remove();
        const style = targetDoc.createElement("style");
        style.setAttribute(STYLE_ATTR, STYLE_VALUE);
        style.textContent = STYLES;
        targetDoc.head.append(style);
        entry = { style, refs: 0 };
        entries.set(targetDoc, entry);
      }
      entry.refs += 1;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        const cur = entries.get(targetDoc);
        if (!cur || cur !== entry) return;
        cur.refs = Math.max(0, cur.refs - 1);
        if (cur.refs === 0) {
          cur.style.remove();
          entries.delete(targetDoc);
        }
      };
    },
    disposeAll() {
      for (const entry of entries.values()) {
        try {
          entry.style.remove();
        } catch {
          // ignore
        }
      }
      entries.clear();
    },
  };
}

function safeSubscribe(ctx, scopeName, listener) {
  const subscribeFn = typeof ctx?.events?.on === "function"
    ? ctx.events.on.bind(ctx.events)
    : (typeof ctx?.events?.subscribe === "function" ? ctx.events.subscribe.bind(ctx.events) : null);
  if (!subscribeFn) return { dispose() {} };
  try {
    const handle = subscribeFn(scopeName, listener);
    if (handle && typeof handle.dispose === "function") return handle;
    if (typeof handle === "function") return { dispose: handle };
  } catch (cause) {
    ctx.log?.("warn", `订阅 ${scopeName} 事件失败：${errorText(cause)}`);
  }
  return { dispose() {} };
}

function normalizeStoredPass(raw, nowMs) {
  if (!raw || typeof raw !== "object") return null;
  const sessionId = firstNonEmptyString(raw.sessionId);
  const cwd = firstNonEmptyRawString(raw.cwd);
  const issuedAt = Number(raw.issuedAt);
  const expiresAt = Number(raw.expiresAt);
  if (!sessionId || !cwd || !Number.isFinite(issuedAt) || !Number.isFinite(expiresAt) || nowMs >= expiresAt) {
    return null;
  }
  const presets = Array.isArray(raw.presets) ? raw.presets.filter(id => Boolean(PRESETS[id])) : [];
  const customPrefixes = sanitizeCustomPrefixes(raw.customPrefixes || []).valid;
  if (presets.length === 0 && customPrefixes.length === 0) return null;
  const passId = firstNonEmptyString(raw.passId) || `${sessionId}:${issuedAt}`;
  if (raw.revoked === true || firstNonEmptyString(raw.status) === "revoked") return null;
  return {
    passId,
    sessionId,
    sessionTitle: firstNonEmptyString(raw.sessionTitle) || `会话 ${sessionId.slice(0, 8)}`,
    cwd,
    issuedAt,
    expiresAt,
    durationMinutes: Number.isFinite(Number(raw.durationMinutes)) ? Number(raw.durationMinutes) : DEFAULT_DURATION_MINUTES,
    presets,
    customPrefixes,
    approvedCount: Math.max(0, Number(raw.approvedCount) || 0),
    blockedCount: Math.max(0, Number(raw.blockedCount) || 0),
    guardRequired: raw.guardRequired === true,
  };
}

function normalizeAuditList(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(item => item && typeof item === "object")
    .slice(0, MAX_AUDIT_ENTRIES)
    .map(item => ({
      id: firstNonEmptyString(item.id) || `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      at: Number.isFinite(Number(item.at)) ? Number(item.at) : Date.now(),
      sessionId: firstNonEmptyString(item.sessionId),
      sessionTitle: firstNonEmptyString(item.sessionTitle),
      interactionId: firstNonEmptyString(item.interactionId),
      outcome: firstNonEmptyString(item.outcome) || "blocked",
      toolName: firstNonEmptyString(item.toolName),
      command: typeof item.command === "string" ? item.command : "",
      targetCwd: firstNonEmptyString(item.targetCwd),
      rule: firstNonEmptyString(item.rule),
      code: firstNonEmptyString(item.code),
      reason: firstNonEmptyString(item.reason),
    }));
}

export async function activate(ctx) {
  let disposed = false;
  const cleanupHandles = [];
  const activeTimeouts = new Set();
  const themedRoots = new Set();
  const panelRenderers = new Set();
  const toolbarRenderers = new Set();
  const styleRegistry = createStyleRegistry();

  let panelHandle = null;
  let tickTimer = null;
  let safetyPollTimer = null;
  let sessionMetaSeq = 0;

  const passes = new Map();
  const pendingRevokeSync = new Map();
  const inFlightRevokes = new Set();
  const revokedPassIds = REVOKED_PASS_KEYS;
  const sessionMetaCache = new Map();
  const inFlightApprovals = new Set();
  const approvedInteractions = new Set();
  const uncertainApprovals = new Set();
  const blockedInteractions = new Set();
  const checkingSessions = new Set();
  const pendingRecheckSessions = new Set();
  let storageWriteChain = Promise.resolve();

  function enqueueStorageWrite(label, writeFn) {
    const run = storageWriteChain.then(writeFn).then(() => ({ ok: true, label })).catch(cause => ({
      ok: false,
      label,
      error: cause,
    }));
    storageWriteChain = run.then(() => {});
    return run;
  }

  const state = {
    currentSessionId: "",
    loadingSession: false,
    sessionError: "",
    notice: "",
    noticeTone: "neutral",
    auditLog: [],
    auditFilter: "all",
    form: {
      presets: new Set(["tests", "readonly"]),
      durationMinutes: DEFAULT_DURATION_MINUTES,
      customText: "",
    },
  };

  function trackCleanup(handle) {
    if (handle) cleanupHandles.push(handle);
  }

  function scheduleTimeout(fn, delayMs) {
    if (disposed) return null;
    const id = setTimeout(() => {
      activeTimeouts.delete(id);
      if (!disposed) fn();
    }, delayMs);
    activeTimeouts.add(id);
    return id;
  }

  function getActiveSessionId(eventDetail) {
    const fromEvent = typeof eventDetail === "string"
      ? eventDetail.trim()
      : (eventDetail && typeof eventDetail === "object"
          ? firstNonEmptyString(eventDetail.sessionId, eventDetail.id)
          : "");
    const fromCtx = firstNonEmptyString(
      typeof ctx?.activeSessionId === "function" ? ctx.activeSessionId() : "",
      typeof ctx?.sessions?.activeId === "function" ? ctx.sessions.activeId() : "",
    );
    return fromEvent || fromCtx;
  }

  function getActivePass(sessionId, nowMs = Date.now()) {
    if (!sessionId) return null;
    const pass = passes.get(sessionId);
    if (!pass) return null;
    if (nowMs >= pass.expiresAt) {
      expirePass(sessionId, pass);
      return null;
    }
    return pass;
  }

  function canonicalPassId(record) {
    const explicit = firstNonEmptyString(record?.passId);
    if (explicit) return explicit;
    const sid = firstNonEmptyString(record?.sessionId);
    const issued = Number(record?.issuedAt);
    return sid && Number.isFinite(issued) && issued > 0 ? `${sid}:${issued}` : "";
  }

  // Cross-window atomic CAS merge for STORAGE_PASSES: revoking/expiring an old
  // pass in one window must never erase a newer pass issued for the same (or
  // another) session in a second window.
  async function persistPasses({ upsertPass = null, removeKeys = null, onlyUpdateExisting = false, allowWhileDisposed = false } = {}) {
    if (!ctx?.storage?.get || (disposed && !allowWhileDisposed)) {
      return { ok: false, error: new Error("宿主存储不可用或插件已停用") };
    }
    if (typeof ctx?.storage?.compareAndSet !== "function") {
      return {
        ok: false,
        error: new Error("宿主不支持原子条件写入 compareAndSet，已拒绝非原子覆写活跃通行证列表"),
      };
    }
    const removeSet = removeKeys
      ? new Set(removeKeys.map(k => `${firstNonEmptyString(k?.sessionId)}\n${canonicalPassId(k)}`))
      : null;
    const result = await enqueueStorageWrite("passes", async () => {
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const currentRaw = await ctx.storage.get(STORAGE_PASSES);
        const currentList = Array.isArray(currentRaw) ? currentRaw : [];
        const keyOf = r => `${firstNonEmptyString(r?.sessionId)}\n${canonicalPassId(r)}`;
        const merged = [];
        const seen = new Set();
        for (const record of currentList) {
          if (!record || typeof record !== "object") continue;
          const key = keyOf(record);
          if (removeSet && removeSet.has(key)) continue;
          if (seen.has(key)) continue;
          seen.add(key);
          merged.push(record);
        }
        if (upsertPass && upsertPass.sessionId) {
          const upsertId = canonicalPassId(upsertPass);
          const sharedIdx = merged.findIndex(r => r.sessionId === upsertPass.sessionId);
          if (sharedIdx === -1) {
            if (onlyUpdateExisting) {
              return true;
            }
            merged.push(upsertPass);
          } else {
            const shared = merged[sharedIdx];
            const sharedId = canonicalPassId(shared);
            if (onlyUpdateExisting) {
              if (sharedId !== upsertId) {
                return true;
              }
              merged[sharedIdx] = upsertPass;
            } else if (sharedId === upsertId) {
              merged[sharedIdx] = upsertPass;
            } else if ((Number(upsertPass.issuedAt) || 0) > (Number(shared.issuedAt) || 0)) {
              merged[sharedIdx] = upsertPass;
            } else {
              throw new Error("其他窗口已签发更新的会话通行证，本次签发已取消");
            }
          }
        }
        const res = await ctx.storage.compareAndSet(
          STORAGE_PASSES,
          currentRaw === undefined || currentRaw === null ? undefined : currentRaw,
          merged,
        );
        if (res && res.swapped) {
          return true;
        }
      }
      throw new Error("活跃通行证列表合并写入冲突重试次数已用尽");
    });
    return result.ok ? { ok: true } : { ok: false, error: result.error };
  }

  function serializeRevokingRecord(sessionId, record) {
    return {
      sessionId,
      passId: record.passId || "",
      sessionTitle: record.sessionTitle || "",
      cwd: record.cwd || "",
      issuedAt: Number(record.issuedAt) || 0,
      expiresAt: Number(record.expiresAt) || 0,
      approvedCount: Math.max(0, Number(record.approvedCount) || 0),
      blockedCount: Math.max(0, Number(record.blockedCount) || 0),
      revokedAt: Number(record.revokedAt) || Date.now(),
      reasonText: record.reasonText || "",
      status: "revoking",
      pendingRevokeSync: true,
    };
  }

  // H2-3：跨窗口原子合并。persistRevokingList 不再整份覆写共享数组——
  // 读当前数组 → 仅对本窗口目标条目 upsert/remove → compareAndSet 写回，
  // 冲突则基于 res.current 重新合并重试（最多 6 次）。宿主无 CAS 或写失败
  // 时报错返回，绝不盲写抹掉另一窗口已落盘的待撤销记录。
  async function persistRevokingList({ upsertSessionId = null, explicitRecord = null, removeKeys = null, allowWhileDisposed = false } = {}) {
    if (!ctx?.storage?.get || (disposed && !allowWhileDisposed)) {
      return { ok: false, error: new Error("宿主存储不可用或插件已停用") };
    }
    const hasCas = typeof ctx?.storage?.compareAndSet === "function";
    if (!hasCas) {
      return {
        ok: false,
        error: new Error("宿主不支持原子条件写入 compareAndSet，已拒绝非原子覆写共享待撤销记录"),
      };
    }
    const removeSet = removeKeys
      ? new Set(removeKeys.map(k => `${k.sessionId}\n${k.passId}`))
      : null;
    try {
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const currentRaw = await ctx.storage.get(STORAGE_REVOKING);
        const currentList = Array.isArray(currentRaw) ? currentRaw : [];
        const keyOf = r => `${r?.sessionId ?? ""}\n${r?.passId ?? ""}`;
        const merged = [];
        const seen = new Set();
        for (const record of currentList) {
          if (!record || typeof record !== "object") continue;
          const key = keyOf(record);
          if (removeSet && removeSet.has(key)) continue;
          if (seen.has(key)) continue;
          seen.add(key);
          merged.push(record);
        }
        const recordToUpsert = explicitRecord || (upsertSessionId ? pendingRevokeSync.get(upsertSessionId) : null);
        if (recordToUpsert) {
          const targetSid = firstNonEmptyString(recordToUpsert.sessionId, upsertSessionId);
          if (targetSid) {
            const serialized = serializeRevokingRecord(targetSid, recordToUpsert);
            // 同会话较新条目（issuedAt 更大）已在共享数组时保留共享版本。
            const shared = merged.find(r => r.sessionId === targetSid);
            if (!shared || (Number(serialized.issuedAt) || 0) >= (Number(shared.issuedAt) || 0)) {
              if (shared) {
                const idx = merged.indexOf(shared);
                merged.splice(idx, 1);
              }
              merged.push(serialized);
            }
          }
        }
        const res = await ctx.storage.compareAndSet(
          STORAGE_REVOKING,
          currentRaw === undefined || currentRaw === null ? undefined : currentRaw,
          merged,
        );
        if (res && res.swapped) {
          return { ok: true };
        }
        // 冲突：基于 res.current 重新合并重试。
      }
      return { ok: false, error: new Error("待同步撤销记录合并写入冲突重试次数已用尽") };
    } catch (cause) {
      return { ok: false, error: cause };
    }
  }

  async function persistAuditLog() {
    if (!ctx?.storage?.set || disposed) {
      return { ok: false, error: new Error("宿主存储不可用或插件已停用") };
    }
    const result = await enqueueStorageWrite("audit", () => ctx.storage.set(STORAGE_AUDIT_LOG, state.auditLog));
    return result.ok ? { ok: true } : { ok: false, error: result.error };
  }

  async function persistFormPrefs() {
    if (!ctx?.storage?.set || disposed) return { ok: false, error: new Error("宿主存储不可用") };
    const result = await enqueueStorageWrite("formPrefs", () => ctx.storage.set(STORAGE_FORM_PREFS, {
      presets: Array.from(state.form.presets),
      durationMinutes: state.form.durationMinutes,
      customText: state.form.customText,
    }));
    return result.ok ? { ok: true } : { ok: false, error: result.error };
  }

  function appendAudit(entry) {
    const record = {
      id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      at: Date.now(),
      sessionId: entry.sessionId || "",
      sessionTitle: entry.sessionTitle || "",
      interactionId: entry.interactionId || "",
      outcome: entry.outcome || "blocked",
      toolName: entry.toolName || "",
      command: entry.command || "",
      targetCwd: entry.targetCwd || "",
      rule: entry.rule || "",
      code: entry.code || "",
      reason: entry.reason || "",
    };
    state.auditLog = [record, ...state.auditLog].slice(0, MAX_AUDIT_ENTRIES);
    persistAuditLog();
  }

  function setNotice(text, tone = "neutral") {
    state.notice = text;
    state.noticeTone = tone;
    notifyAllUI();
  }

  function notifyPanels() {
    if (disposed) return;
    for (const draw of panelRenderers) {
      try {
        draw();
      } catch (cause) {
        ctx.log?.("warn", `刷新通行证面板失败：${errorText(cause)}`);
      }
    }
  }

  function notifyToolbars() {
    if (disposed) return;
    for (const draw of toolbarRenderers) {
      try {
        draw();
      } catch (cause) {
        ctx.log?.("warn", `刷新工具栏徽章失败：${errorText(cause)}`);
      }
    }
  }

  function notifyAllUI() {
    notifyToolbars();
    notifyPanels();
  }

  function applyThemeAll() {
    if (disposed) return;
    for (const root of themedRoots) {
      applyThemeToElement(root, resolveThemeInfo(ctx, root.ownerDocument));
    }
  }

  function stopActiveTimers() {
    if (tickTimer !== null) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
    if (safetyPollTimer !== null) {
      clearInterval(safetyPollTimer);
      safetyPollTimer = null;
    }
  }

  function syncActiveTimers() {
    if (disposed) {
      stopActiveTimers();
      return;
    }
    if (passes.size === 0) {
      stopActiveTimers();
      return;
    }
    if (tickTimer === null) {
      tickTimer = setInterval(onCountdownTick, 1000);
    }
    if (safetyPollTimer === null) {
      safetyPollTimer = setInterval(() => {
        if (disposed) return;
        const now = Date.now();
        pruneExpiredPasses(now);
        for (const sid of Array.from(passes.keys())) {
          void checkSessionApprovals(sid);
        }
      }, SAFETY_POLL_MS);
    }
  }

  function expirePass(sessionId, pass) {
    if (!passes.has(sessionId)) return;
    passes.delete(sessionId);
    // Use atomic CAS guard revocation so an expiring old pass in one window
    // never overwrites a newer pass's active guard (and never blind-writes on
    // hosts without compareAndSet).
    void casWritePassGuardRevoked(sessionId, { ...pass, revokedAt: Date.now() }, undefined);
    void persistPasses({ removeKeys: [{ sessionId, passId: pass.passId }] });
    appendAudit({
      sessionId,
      sessionTitle: pass.sessionTitle,
      outcome: "expired",
      targetCwd: pass.cwd,
      code: "EXPIRED",
      reason: `通行证到期已自动作废（累计自动放行 ${pass.approvedCount} 次，拦截 ${pass.blockedCount} 次）`,
    });
    if (sessionId === state.currentSessionId) {
      state.notice = "当前会话通行证已到期并自动作废。";
      state.noticeTone = "warning";
    }
    syncActiveTimers();
    notifyAllUI();
  }

  function pruneExpiredPasses(nowMs = Date.now()) {
    let changed = false;
    for (const [sid, pass] of Array.from(passes.entries())) {
      if (nowMs >= pass.expiresAt) {
        expirePass(sid, pass);
        changed = true;
      }
    }
    return changed;
  }

  function updateLiveCountdowns(nowMs) {
    for (const root of themedRoots) {
      if (!root.isConnected) continue;

      const curPass = passes.get(state.currentSessionId);
      const remainingMs = curPass ? Math.max(0, curPass.expiresAt - nowMs) : 0;
      const totalMs = curPass ? Math.max(1000, curPass.expiresAt - curPass.issuedAt) : 1000;
      const isExpiring = curPass ? remainingMs <= EXPIRING_SOON_MS : false;

      const pillTextNodes = root.querySelectorAll("[data-ekdp-pass-pill-text]");
      for (const node of pillTextNodes) {
        if (curPass) {
          node.textContent = `通行证 ${formatRemaining(remainingMs)} · 已放行 ${curPass.approvedCount}`;
        }
      }
      const pillGroups = root.querySelectorAll("[data-ekdp-pass-pill-group]");
      for (const grp of pillGroups) {
        grp.classList.toggle("is-expiring", isExpiring);
      }

      const heroTimers = root.querySelectorAll("[data-ekdp-pass-hero-timer]");
      for (const node of heroTimers) {
        if (curPass) {
          node.textContent = formatRemaining(remainingMs);
        }
      }
      const progressFills = root.querySelectorAll("[data-ekdp-pass-progress]");
      for (const bar of progressFills) {
        if (curPass) {
          const pct = Math.max(0, Math.min(100, (remainingMs / totalMs) * 100));
          bar.style.width = `${pct.toFixed(1)}%`;
        }
      }
      const heroCards = root.querySelectorAll("[data-ekdp-pass-hero]");
      for (const card of heroCards) {
        const wasExpiring = card.classList.contains("is-expiring");
        if (wasExpiring !== isExpiring) {
          notifyAllUI();
          return;
        }
      }
    }
  }

  function onCountdownTick() {
    if (disposed) return;
    const now = Date.now();
    const expiredAny = pruneExpiredPasses(now);
    if (passes.size === 0) {
      stopActiveTimers();
      return;
    }
    if (!expiredAny) {
      updateLiveCountdowns(now);
    }
  }

  async function fetchSessionMeta(sessionId, { silent = false } = {}) {
    if (disposed || !sessionId) return null;
    const seq = ++sessionMetaSeq;
    if (!silent) {
      state.loadingSession = true;
      state.sessionError = "";
      notifyPanels();
    }
    try {
      const view = await ctx.core.request("sessions.view", { id: sessionId });
      if (disposed) return null;
      const sess = view?.session && typeof view.session === "object" ? view.session : {};
      const meta = {
        id: sessionId,
        title: firstNonEmptyString(sess.title, sess.name) || `会话 ${sessionId.slice(0, 8)}`,
        cwd: firstNonEmptyRawString(sess.cwd, sess.workspace, sess.workdir),
        updatedAt: Date.now(),
      };
      sessionMetaCache.set(sessionId, meta);
      if (seq === sessionMetaSeq && sessionId === state.currentSessionId) {
        state.loadingSession = false;
        state.sessionError = "";
      }
      notifyAllUI();
      return { meta, view };
    } catch (cause) {
      if (disposed) return null;
      if (seq === sessionMetaSeq && sessionId === state.currentSessionId) {
        state.loadingSession = false;
        state.sessionError = `读取当前会话信息失败：${errorText(cause)}`;
        notifyPanels();
      }
      return null;
    }
  }

  function parseGuardIssuedAt(rec) {
    if (!rec || typeof rec !== "object") return 0;
    const direct = Number(rec.issuedAt);
    if (Number.isFinite(direct) && direct > 0) return direct;
    const embedded = Number(rec.pass?.issuedAt);
    if (Number.isFinite(embedded) && embedded > 0) return embedded;
    const pid = firstNonEmptyString(rec.passId);
    const parts = pid.split(":");
    for (let i = parts.length - 1; i >= 1; i -= 1) {
      const parsed = Number(parts[i]);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    return 0;
  }

  function isGuardCurrentlyLiveActive(raw, nowMs = Date.now()) {
    if (!raw || typeof raw !== "object") return false;
    if (raw.revoked === true || raw.status === "revoked") return false;
    if (raw.status !== "active") return false;
    const expMs = Date.parse(String(raw.expiresAt || ""));
    if (Number.isFinite(expMs) && expMs > 0 && expMs <= nowMs) return false;
    return true;
  }

  function isGuardFreshPending(raw, nowMs = Date.now(), ttlMs = 15000) {
    if (!raw || typeof raw !== "object") return false;
    if (raw.status !== "pending" || raw.revoked === true) return false;
    const issued = parseGuardIssuedAt(raw);
    return issued > 0 && (nowMs - issued) < ttlMs;
  }

  async function casWritePassGuardPending(sessionId, pass) {
    if (!ctx?.storage?.get || disposed) {
      return { ok: false, error: new Error("宿主存储不可用或插件已停用"), rejectedBeforeWrite: true };
    }
    if (typeof ctx?.storage?.compareAndSet !== "function") {
      return {
        ok: false,
        error: new Error("宿主不支持原子条件写入 compareAndSet，已拒绝非原子签发共享守卫"),
        rejectedBeforeWrite: true,
      };
    }
    const storageKey = passGuardStorageKey(sessionId);
    const pendingRecord = buildPassGuardCasRecord("pending", {
      passId: pass.passId,
      issuedAt: pass.issuedAt,
      expiresAt: pass.expiresAt,
      allowedRoot: pass.cwd,
    });
    if (!pendingRecord) {
      return { ok: false, error: new Error("守卫缺少绑定的允许目录，已拒绝写入"), rejectedBeforeWrite: true };
    }
    let uncertainWrite = false;
    const result = await enqueueStorageWrite(`passGuard:${storageKey}`, async () => {
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const currentRaw = await ctx.storage.get(storageKey);
        const checkNow = Date.now();
        if (currentRaw && typeof currentRaw === "object") {
          if (isGuardCurrentlyLiveActive(currentRaw, checkNow)) {
            throw new Error("该会话已存在有效通行证，请先撤销现有通行证后再签发");
          }
          if (isGuardFreshPending(currentRaw, checkNow)) {
            throw new Error("其他窗口正在签发该会话通行证，请稍候刷新");
          }
          const curIssuedAt = parseGuardIssuedAt(currentRaw);
          if (curIssuedAt >= pass.issuedAt) {
            throw new Error("其他窗口已签发或撤销更新的会话通行证，本次签发已取消以避免覆盖");
          }
        }
        const expected = currentRaw === undefined || currentRaw === null ? undefined : currentRaw;
        let res;
        try {
          res = await ctx.storage.compareAndSet(storageKey, expected, pendingRecord);
        } catch (cause) {
          uncertainWrite = true;
          throw cause;
        }
        if (res && res.swapped) {
          return true;
        }
      }
      throw new Error("共享守卫原子写入冲突重试次数已用尽");
    });
    return result.ok
      ? { ok: true, pendingRecord }
      : { ok: false, error: result.error, rejectedBeforeWrite: !uncertainWrite };
  }

  async function casActivatePendingPassGuard(sessionId, pendingRecord, pass) {
    if (!ctx?.storage?.compareAndSet) {
      return { ok: false, superseded: false, uncertain: false, error: new Error("宿主不支持原子条件写入 compareAndSet") };
    }
    const storageKey = passGuardStorageKey(sessionId);
    const activeRecord = buildPassGuardCasRecord("active", {
      passId: pass.passId,
      issuedAt: pass.issuedAt,
      expiresAt: pass.expiresAt,
      allowedRoot: pass.cwd,
    });
    if (!activeRecord) {
      return { ok: false, superseded: false, uncertain: false, error: new Error("active 守卫缺少绑定的允许目录") };
    }
    let casResult = null;
    let casErr = null;
    const run = await enqueueStorageWrite(`passGuard:${storageKey}`, async () => {
      try {
        casResult = await ctx.storage.compareAndSet(storageKey, pendingRecord, activeRecord);
      } catch (cause) {
        casErr = cause;
        throw cause;
      }
      return true;
    });
    if (casErr || !run.ok) {
      return { ok: false, superseded: false, uncertain: true, error: casErr || run.error };
    }
    if (casResult && casResult.swapped) {
      return { ok: true };
    }
    return { ok: false, superseded: true, uncertain: false, current: casResult?.current };
  }

  function isGuardRecordRevokedForPass(guardRaw, sessionId, pass) {
    if (!guardRaw || typeof guardRaw !== "object") return false;
    const isRevoked = guardRaw.revoked === true || guardRaw.status === "revoked";
    if (!isRevoked) return false;
    const gid = firstNonEmptyString(guardRaw.passId);
    if (!gid) return true;
    const legacyId = `${sessionId}:${pass.issuedAt}`;
    return gid === pass.passId || (pass.passId === legacyId && gid === legacyId) || gid === sessionId;
  }

  async function requestApprove(sessionId, interactionId, pass = null, extractedInfo = null) {
    const payload = {
      id: sessionId,
      interactionId,
      value: { decision: "approved" },
    };
    const passExpiresAt = Number(pass?.expiresAt);
    if (Number.isFinite(passExpiresAt) && passExpiresAt > 0) {
      payload.expiresAt = passExpiresAt;
    }
    if (pass) {
      const info = Array.isArray(extractedInfo)
        ? { paths: extractedInfo, workingDir: "", truncated: false }
        : (extractedInfo && typeof extractedInfo === "object" ? extractedInfo : { paths: [], workingDir: "", truncated: false });
      payload.passGuard = {
        passId: pass.passId || "",
        storageKey: passGuardStorageKey(sessionId),
        allowedRoot: pass.cwd || "",
        workingDir: typeof info.workingDir === "string" && info.workingDir.trim() ? info.workingDir : "",
        truncated: Boolean(info.truncated),
        paths: (Array.isArray(info.paths) ? info.paths : [])
          .filter(p => typeof p === "string" && p.trim().length > 0),
      };
    }
    if (typeof ctx?.core?.request === "function") {
      return ctx.core.request("sessions.approve", payload);
    }
    if (typeof ctx?.sessions?.approve === "function") {
      return ctx.sessions.approve(payload);
    }
    throw new Error("当前宿主未提供 sessions.approve 能力");
  }

  async function checkSessionApprovals(sessionId, preloadedView = null) {
    if (disposed || !sessionId) return;
    const pass = getActivePass(sessionId, Date.now());
    if (!pass) return;

    if (checkingSessions.has(sessionId)) {
      pendingRecheckSessions.add(sessionId);
      return;
    }
    checkingSessions.add(sessionId);

    try {
      const view = preloadedView || await ctx.core.request("sessions.view", { id: sessionId });
      if (disposed) return;

      const freshPass = getActivePass(sessionId, Date.now());
      if (!freshPass) return;

      const sessObj = view?.session && typeof view.session === "object" ? view.session : {};
      const meta = {
        id: sessionId,
        title: firstNonEmptyString(sessObj.title, sessObj.name, freshPass.sessionTitle) || `会话 ${sessionId.slice(0, 8)}`,
        cwd: firstNonEmptyRawString(sessObj.cwd, freshPass.cwd),
        updatedAt: Date.now(),
      };
      sessionMetaCache.set(sessionId, meta);
      if (meta.title && freshPass.sessionTitle !== meta.title) {
        freshPass.sessionTitle = meta.title;
      }

      const pendingList = extractPendingApprovals(view, meta);
      const liveIds = new Set(pendingList.map(item => `${sessionId}:${item.interactionId}`));
      for (const key of Array.from(approvedInteractions)) {
        if (key.startsWith(`${sessionId}:`) && !liveIds.has(key)) {
          approvedInteractions.delete(key);
        }
      }
      for (const key of Array.from(uncertainApprovals)) {
        if (key.startsWith(`${sessionId}:`) && !liveIds.has(key)) {
          uncertainApprovals.delete(key);
        }
      }

      for (const candidate of pendingList) {
        if (disposed) return;
        const stillValidPass = getActivePass(sessionId, Date.now());
        if (!stillValidPass) return;

        const approvalKey = `${sessionId}:${candidate.interactionId}`;
        if (
          inFlightApprovals.has(approvalKey)
          || approvedInteractions.has(approvalKey)
          || uncertainApprovals.has(approvalKey)
        ) {
          continue;
        }

        const verdict = evaluateApproval(candidate, stillValidPass, Date.now());
        const extracted = verdict.allowed ? extractCandidatePaths(candidate) : null;
        if (!verdict.allowed || extracted?.truncated) {
          const blockKey = `${approvalKey}:${stillValidPass.issuedAt}`;
          if (!blockedInteractions.has(blockKey)) {
            blockedInteractions.add(blockKey);
            stillValidPass.blockedCount += 1;
            void persistPasses({ upsertPass: stillValidPass, onlyUpdateExisting: true });
            appendAudit({
              sessionId,
              sessionTitle: stillValidPass.sessionTitle,
              interactionId: candidate.interactionId,
              outcome: "blocked",
              toolName: verdict.toolName || candidate.toolName,
              command: verdict.command || candidate.command,
              targetCwd: verdict.targetCwd || candidate.targetCwd,
              code: !verdict.allowed ? verdict.code : "PASS_PATH_TRUNCATED",
              reason: !verdict.allowed
                ? `安全拦截（已交回人工审批）：${verdict.reason}`
                : "安全拦截（已交回人工审批）：候选路径超长或数量超过上限（32），无法完成完整路径安全校验。",
            });
            notifyAllUI();
          }
          continue;
        }

        inFlightApprovals.add(approvalKey);
        try {
          if (disposed) return;
          const recheckPass = getActivePass(sessionId, Date.now());
          if (
            !recheckPass
            || recheckPass.passId !== stillValidPass.passId
            || isPassRevoked(recheckPass)
            || Date.now() >= recheckPass.expiresAt
          ) return;

          if (ctx?.storage?.get) {
            const perSessionKey = passGuardStorageKey(sessionId);
            const [sessionGuardRaw, legacyGuardRaw] = await Promise.all([
              ctx.storage.get(perSessionKey).catch(() => undefined),
              perSessionKey !== PASS_STORAGE_KEY
                ? ctx.storage.get(PASS_STORAGE_KEY).catch(() => undefined)
                : Promise.resolve(undefined),
            ]);
            const revokedElsewhere = isGuardRecordRevokedForPass(sessionGuardRaw, sessionId, recheckPass)
              || isGuardRecordRevokedForPass(legacyGuardRaw, sessionId, recheckPass);
            if (revokedElsewhere) {
              revokedPassIds.add(passRevokeKey(recheckPass));
              passes.delete(sessionId);
              syncActiveTimers();
              notifyAllUI();
              appendAudit({
                sessionId,
                sessionTitle: recheckPass.sessionTitle,
                interactionId: candidate.interactionId,
                outcome: "blocked",
                code: "REVOKED_ELSEWHERE",
                reason: "其他窗口已撤销该通行证（共享存储守卫状态复检），已拦截本次自动放行。",
              });
              return;
            }
          }

          await requestApprove(sessionId, candidate.interactionId, recheckPass, extracted);
          if (disposed) return;
          // 审批已提交且宿主返回成功：即便在途期间用户点击了撤销，宿主侧
          // 执行结果不可撤回，审计必须如实记录为 approved。
          approvedInteractions.add(approvalKey);
          recheckPass.approvedCount += 1;
          void persistPasses({ upsertPass: recheckPass, onlyUpdateExisting: true });
          appendAudit({
            sessionId,
            sessionTitle: recheckPass.sessionTitle,
            interactionId: candidate.interactionId,
            outcome: "approved",
            toolName: verdict.toolName,
            command: verdict.command,
            targetCwd: verdict.targetCwd,
            rule: verdict.matchedRule,
            code: verdict.code,
            reason: passes.has(sessionId)
              ? `自动放行：${verdict.reason}`
              : `自动放行：${verdict.reason}（审批在撤销前已提交并生效）`,
          });
          notifyAllUI();
        } catch (cause) {
          if (disposed) return;
          const errCode = firstNonEmptyString(cause?.code, cause?.data?.code);
          const errStatus = Number(cause?.status || cause?.statusCode || 0);
          if (errCode === "APPROVAL_OUTCOME_UNKNOWN" || errStatus === 504) {
            uncertainApprovals.add(approvalKey);
            appendAudit({
              sessionId,
              sessionTitle: stillValidPass.sessionTitle,
              interactionId: candidate.interactionId,
              outcome: "error",
              toolName: verdict.toolName,
              command: verdict.command,
              targetCwd: verdict.targetCwd,
              rule: verdict.matchedRule,
              code: "APPROVAL_OUTCOME_UNKNOWN",
              reason: `审批提交结果未知（504）：已锁定该交互不再重复自动放行，请先复核官方交互状态（${errorText(cause)}）。`,
            });
          } else if (errCode === "PASS_REVOKED") {
            const currentLocal = passes.get(sessionId);
            if (currentLocal && currentLocal.passId === stillValidPass.passId) {
              revokedPassIds.add(passRevokeKey(currentLocal));
              passes.delete(sessionId);
              if (passes.size === 0) stopActiveTimers();
              void persistPasses({ removeKeys: [{ sessionId, passId: currentLocal.passId }] });
            }
            appendAudit({
              sessionId,
              sessionTitle: stillValidPass.sessionTitle,
              interactionId: candidate.interactionId,
              outcome: "blocked",
              toolName: verdict.toolName,
              command: verdict.command,
              targetCwd: verdict.targetCwd,
              rule: verdict.matchedRule,
              code: "PASS_REVOKED",
              reason: `宿主拒绝自动放行（通行证已撤销、过期或未激活）：${errorText(cause)}`,
            });
          } else if (errCode === "APPROVAL_EXPIRED" || errStatus === 409) {
            uncertainApprovals.add(approvalKey);
            appendAudit({
              sessionId,
              sessionTitle: stillValidPass.sessionTitle,
              interactionId: candidate.interactionId,
              outcome: "blocked",
              toolName: verdict.toolName,
              command: verdict.command,
              targetCwd: verdict.targetCwd,
              rule: verdict.matchedRule,
              code: errCode || "APPROVAL_EXPIRED",
              reason: `审批已过期或已被处理（409）：已停止对该交互重复自动放行（${errorText(cause)}）。`,
            });
          } else {
            appendAudit({
              sessionId,
              sessionTitle: stillValidPass.sessionTitle,
              interactionId: candidate.interactionId,
              outcome: "error",
              toolName: verdict.toolName,
              command: verdict.command,
              targetCwd: verdict.targetCwd,
              rule: verdict.matchedRule,
              code: errCode || "APPROVE_RPC_ERROR",
              reason: `自动放行提交失败（请手动审批）：${errorText(cause)}`,
            });
          }
          notifyAllUI();
        } finally {
          inFlightApprovals.delete(approvalKey);
        }
      }
    } catch (cause) {
      ctx.log?.("warn", `检查会话 ${sessionId} 待审批交互失败：${errorText(cause)}`);
    } finally {
      checkingSessions.delete(sessionId);
      if (!disposed && pendingRecheckSessions.has(sessionId)) {
        pendingRecheckSessions.delete(sessionId);
        if (passes.has(sessionId)) {
          scheduleTimeout(() => void checkSessionApprovals(sessionId), 150);
        }
      }
    }
  }

  async function issuePassForCurrentSession() {
    if (disposed) return;
    const sessionId = state.currentSessionId || getActiveSessionId();
    if (!sessionId) {
      setNotice("请先打开或选中一个会话后再签发通行证。", "warning");
      return;
    }

    let meta = sessionMetaCache.get(sessionId);
    let preloadedView = null;
    if (!meta || !meta.cwd) {
      const fetched = await fetchSessionMeta(sessionId, { silent: false });
      if (disposed) return;
      meta = fetched?.meta || sessionMetaCache.get(sessionId);
      preloadedView = fetched?.view || null;
    }

    const cwd = firstNonEmptyRawString(meta?.cwd);
    if (!cwd || !isAbsolutePath(cwd) || isRootPath(normalizePath(cwd))) {
      setNotice("当前会话未绑定有效工作目录（或为系统根目录），为保障路径安全无法签发通行证。", "danger");
      return;
    }

    const selectedPresets = PRESET_ORDER.filter(id => state.form.presets.has(id));
    const customCheck = sanitizeCustomPrefixes(state.form.customText);
    if (selectedPresets.length === 0 && customCheck.valid.length === 0) {
      setNotice("请至少勾选一个安全预设规则，或填写至少一条合法的自定义安全前缀。", "warning");
      return;
    }

    const durationMinutes = DURATION_OPTIONS.includes(state.form.durationMinutes)
      ? state.form.durationMinutes
      : DEFAULT_DURATION_MINUTES;
    const now = Date.now();
    const pass = {
      passId: makeUniquePassId(sessionId, now),
      sessionId,
      sessionTitle: meta?.title || `会话 ${sessionId.slice(0, 8)}`,
      cwd,
      issuedAt: now,
      expiresAt: now + durationMinutes * 60 * 1000,
      durationMinutes,
      presets: selectedPresets,
      customPrefixes: customCheck.valid,
      approvedCount: 0,
      blockedCount: 0,
      guardRequired: true,
    };

    const rollbackCommittedIssue = async reason => {
      const revokingRecord = {
        ...pass,
        revokedAt: Date.now(),
        reasonText: reason,
        status: "revoking",
        pendingRevokeSync: true,
      };
      const guardOutcome = await casWritePassGuardRevoked(sessionId, revokingRecord, undefined);
      let compensationFailed = false;
      if (guardOutcome === "keep") {
        revokedPassIds.add(passRevokeKey(pass));
        if (!disposed) {
          pendingRevokeSync.set(sessionId, revokingRecord);
          syncActiveTimers();
        }
        const compRes = await persistRevokingList({ explicitRecord: revokingRecord, allowWhileDisposed: true });
        if (!compRes.ok) {
          compensationFailed = true;
        }
      }
      await persistPasses({
        removeKeys: [{ sessionId, passId: pass.passId }],
        allowWhileDisposed: true,
      });
      return { guardOutcome, compensationFailed };
    };

    // 两阶段原子签发：
    // 1) CAS 写入惰性 pending 守卫（拒绝覆写任何已有未过期 active 或并发 pending 守卫）；
    // 2) 持久化 activePasses 索引；
    // 3) 唯一最终原子提交点：CAS(pending -> active)，彻底消除提交后冗余 get 读超时分裂。
    const pendingWrite = await casWritePassGuardPending(sessionId, pass);
    if (!pendingWrite.ok) {
      if (!pendingWrite.rejectedBeforeWrite) {
        const rb = await rollbackCommittedIssue(`签发期间预留守卫写入异常回滚（${errorText(pendingWrite.error)}）`);
        if (rb.compensationFailed && !disposed) {
          setNotice("签发通行证失败：预留守卫状态不确定且清理补偿失败，请点击「重试撤销同步」清理。", "danger");
          notifyAllUI();
          return;
        }
      }
      if (!disposed) {
        setNotice(`签发通行证失败：共享守卫状态写入失败（${errorText(pendingWrite.error)}）。`, "danger");
      }
      return;
    }
    if (disposed) {
      await rollbackCommittedIssue("插件在签发提交期间停用，已回滚预留通行证");
      return;
    }

    const listWrite = await persistPasses({ upsertPass: pass });
    if (disposed) {
      await rollbackCommittedIssue("插件在签发提交期间停用，已回滚预留通行证");
      return;
    }
    if (!listWrite.ok) {
      let latestGuard = null;
      let guardReadOk = false;
      try {
        latestGuard = await ctx.storage.get(passGuardStorageKey(sessionId));
        guardReadOk = true;
      } catch {
        guardReadOk = false;
      }
      const supersededByOther = Boolean(
        guardReadOk
        && latestGuard
        && typeof latestGuard === "object"
        && (latestGuard.revoked === true
          || latestGuard.status === "revoked"
          || (firstNonEmptyString(latestGuard.passId) && firstNonEmptyString(latestGuard.passId) !== pass.passId)),
      );
      if (supersededByOther) {
        if (!disposed) {
          setNotice(`签发通行证失败：其他窗口已签发或撤销更新的会话通行证（${errorText(listWrite.error)}）。`, "danger");
        }
        return;
      }
      const rb = await rollbackCommittedIssue(
        disposed
          ? "插件在签发提交期间停用，已回滚预留通行证"
          : `活跃通行证列表持久化失败回滚（${errorText(listWrite.error)}）`,
      );
      if (!disposed) {
        if (rb.compensationFailed) {
          setNotice(
            `签发通行证失败：活跃列表持久化失败且预留守卫回滚与待撤销补偿均失败（预留守卫未激活），请点击「重试撤销同步」清理（${errorText(listWrite.error)}）。`,
            "danger",
          );
          notifyAllUI();
        } else {
          setNotice(`签发通行证失败：活跃通行证列表持久化失败（${errorText(listWrite.error)}）。`, "danger");
        }
      }
      return;
    }

    const activateRes = await casActivatePendingPassGuard(sessionId, pendingWrite.pendingRecord, pass);
    if (!activateRes.ok) {
      if (activateRes.superseded) {
        await persistPasses({
          removeKeys: [{ sessionId, passId: pass.passId }],
          allowWhileDisposed: true,
        });
        if (!disposed) {
          setNotice("签发通行证失败：提交期间其他窗口已变更或撤销该会话通行证。", "danger");
        }
        return;
      }
      const rb = await rollbackCommittedIssue(`原子激活共享守卫异常回滚（${errorText(activateRes.error)}）`);
      if (!disposed) {
        if (rb.compensationFailed) {
          setNotice(
            `签发结果未确认（通行证可能已在后台生效）：原子提交响应丢失且回滚与待撤销补偿均失败，请点击「重试撤销同步」或刷新状态确认（${errorText(activateRes.error)}）。`,
            "danger",
          );
          notifyAllUI();
        } else {
          setNotice(`签发通行证失败：原子激活共享守卫失败，已回滚或登记待撤销补偿（${errorText(activateRes.error)}）。`, "danger");
          notifyAllUI();
        }
      }
      return;
    }

    if (disposed) {
      await rollbackCommittedIssue("插件在签发提交期间停用，已回滚通行证");
      return;
    }

    passes.set(sessionId, pass);
    pendingRevokeSync.delete(sessionId);
    void persistRevokingList({ removeKeys: [{ sessionId, passId: pass.passId }] });
    void persistFormPrefs();

    const ruleSummary = [
      ...selectedPresets.map(id => PRESETS[id]?.label).filter(Boolean),
      ...(customCheck.valid.length > 0 ? [`自定义 ${customCheck.valid.length} 条`] : []),
    ].join("、");

    appendAudit({
      sessionId,
      sessionTitle: pass.sessionTitle,
      outcome: "issued",
      targetCwd: cwd,
      code: "ISSUED",
      reason: `已签发 ${durationMinutes} 分钟临时通行证（规则：${ruleSummary}；到期：${formatClock(pass.expiresAt)}）`,
    });

    const rejectedHint = customCheck.rejected.length > 0
      ? `（已自动忽略 ${customCheck.rejected.length} 条不安全自定义前缀）`
      : "";
    state.notice = `已为当前会话签发 ${durationMinutes} 分钟限时通行证${rejectedHint}。`;
    state.noticeTone = "success";

    syncActiveTimers();
    notifyAllUI();
    void checkSessionApprovals(sessionId, preloadedView);
  }

  async function revokePass(targetSessionId, reasonText = "用户手动撤销当前会话通行证") {
    const sid = firstNonEmptyString(targetSessionId, state.currentSessionId, getActiveSessionId());
    if (!sid) {
      setNotice("当前没有选中的会话。", "neutral");
      return false;
    }
    if (inFlightRevokes.has(sid)) {
      return false;
    }
    const existing = passes.get(sid);
    const pending = pendingRevokeSync.get(sid);
    const target = existing || pending;
    if (!target) {
      setNotice("当前会话没有生效中的通行证。", "neutral");
      return false;
    }

    // 撤销是单向操作：先在内存立即拦截自动放行（revokedPassIds），再把
    // 「待同步撤销」记录持久化成功后，才把该通行证从 passes/pass.activePasses
    // 移除。revoking 记录写失败时保留 passes 条目，重载后用户仍能看到并重试
    // 撤销；记录写失败绝不等于撤销完成。
    const revokeKey = passRevokeKey(target);
    revokedPassIds.add(revokeKey);
    pendingRevokeSync.set(sid, {
      ...target,
      status: "revoking",
      pendingRevokeSync: true,
      revokedAt: Date.now(),
      reasonText: existing ? reasonText : (pending?.reasonText || reasonText),
    });
    inFlightRevokes.add(sid);
    syncActiveTimers();
    notifyAllUI();

    try {
      // 待同步撤销记录是撤销持久性的载体：先原子合并落盘成功，再移除活跃列表。
      const revokingRes = await persistRevokingList({ upsertSessionId: sid });
      if (!revokingRes.ok) {
        const cause = revokingRes.error;
        appendAudit({
          sessionId: sid,
          sessionTitle: target.sessionTitle,
          outcome: "revoked",
          targetCwd: target.cwd,
          code: "REVOKED",
          reason: `${pendingRevokeSync.get(sid)?.reasonText || reasonText}（本次共放行 ${target.approvedCount} 次，拦截 ${target.blockedCount} 次）。注意：待同步撤销记录持久化失败（${errorText(cause)}），请重试撤销以确保其他窗口同步。`,
        });
        state.notice = "本地已强制拦截该通行证，但待同步撤销记录持久化失败，请重试撤销以确保其他窗口同步。";
        state.noticeTone = "danger";
        notifyAllUI();
        return false;
      }
      passes.delete(sid);
      await persistPasses({ removeKeys: [{ sessionId: sid, passId: target.passId }] });
      // H2-2：守卫写入走原子 CAS 路径——先读当前守卫；已 revoked 或同会话
      // 已换新 passId 时绝不覆写（superseded 清理旧待撤销记录，不伤害新
      // 通行证）；属于当前 target.passId（或不存在）才原子过渡到 revoked。
      const revokeOutcome = await casWritePassGuardRevoked(sid, target, undefined);
      if (revokeOutcome === "keep") {
        const cause = new Error("共享守卫 CAS 未完成（冲突或宿主不支持原子条件写入）");
        appendAudit({
          sessionId: sid,
          sessionTitle: target.sessionTitle,
          outcome: "revoked",
          targetCwd: target.cwd,
          code: "REVOKED",
          reason: `${pendingRevokeSync.get(sid)?.reasonText || reasonText}（本次共放行 ${target.approvedCount} 次，拦截 ${target.blockedCount} 次）。注意：共享存储撤销写回失败（${errorText(cause)}），请重试撤销以确保其他窗口同步。`,
        });
        state.notice = "本地已强制拦截该通行证，但共享存储撤销写回失败，请重试撤销以确保其他窗口同步。";
        state.noticeTone = "danger";
        notifyAllUI();
        return false;
      }
      pendingRevokeSync.delete(sid);
      await persistRevokingList({ removeKeys: [{ sessionId: sid, passId: target.passId }] });
      if (revokeOutcome === "superseded") {
        appendAudit({
          sessionId: sid,
          sessionTitle: target.sessionTitle,
          outcome: "revoked",
          targetCwd: target.cwd,
          code: "REVOKED",
          reason: "该会话守卫已被撤销或同会话已签发新通行证，本次旧撤销无需补写，新授权不受影响。",
        });
        state.notice = "该会话守卫已被撤销或已签发新通行证，本次撤销无需补写。";
        state.noticeTone = "neutral";
        syncActiveTimers();
        notifyAllUI();
        return true;
      }

      appendAudit({
        sessionId: sid,
        sessionTitle: target.sessionTitle,
        outcome: "revoked",
        targetCwd: target.cwd,
        code: "REVOKED",
        reason: `${reasonText}（本次共放行 ${target.approvedCount} 次，拦截 ${target.blockedCount} 次）`,
      });
      state.notice = "已立即撤销当前会话通行证，后续审批将恢复人工确认。";
      state.noticeTone = "neutral";
      syncActiveTimers();
      notifyAllUI();
      return true;
    } finally {
      inFlightRevokes.delete(sid);
    }
  }

  function clearAuditLog() {
    state.auditLog = [];
    void persistAuditLog();
    setNotice("已清空审计日志。", "neutral");
  }

  function openPanel() {
    if (disposed) return;
    const sid = getActiveSessionId();
    if (sid && sid !== state.currentSessionId) {
      state.currentSessionId = sid;
    }
    panelHandle?.open?.();
    notifyAllUI();
    if (state.currentSessionId) {
      void fetchSessionMeta(state.currentSessionId, { silent: Boolean(sessionMetaCache.get(state.currentSessionId)) });
    }
  }

  function handleActiveSessionChange(event) {
    if (disposed) return;
    const nextId = getActiveSessionId(event?.detail);
    if (nextId === state.currentSessionId) return;
    state.currentSessionId = nextId;
    state.sessionError = "";
    state.notice = "";
    notifyAllUI();
    if (nextId && (panelRenderers.size > 0 || passes.has(nextId))) {
      void fetchSessionMeta(nextId, { silent: Boolean(sessionMetaCache.get(nextId)) });
    }
  }

  function renderToolbarWidget(element) {
    const doc = element.ownerDocument || document;
    const removeStyle = styleRegistry.acquire(doc);
    const wrap = doc.createElement("div");
    wrap.className = "ekdp-ps-toolbar";
    applyThemeToElement(wrap, resolveThemeInfo(ctx, doc));
    element.replaceChildren(wrap);
    themedRoots.add(wrap);

    let renderedMode = "";
    let renderedSessionId = "";

    const draw = () => {
      if (disposed || !wrap.isConnected) return;
      const now = Date.now();
      const sid = state.currentSessionId;
      const pass = getActivePass(sid, now);

      if (!pass) {
        if (renderedMode === "idle" && renderedSessionId === sid) return;
        renderedMode = "idle";
        renderedSessionId = sid;
        wrap.replaceChildren(
          el(doc, "button", {
            type: "button",
            class: "ekdp-ps-pill",
            title: "为当前会话签发限时安全命令通行证（仅当前会话生效，不修改全局配置）",
            "aria-label": "打开会话限时通行证",
            onClick: event => {
              event.preventDefault();
              event.stopPropagation();
              openPanel();
            },
          }, [svgIcon(doc, KEY_ICON_PATH, 12), el(doc, "span", { text: "通行证" })]),
        );
        return;
      }

      const remainingMs = Math.max(0, pass.expiresAt - now);
      const isExpiring = remainingMs <= EXPIRING_SOON_MS;
      const pillLabel = `通行证 ${formatRemaining(remainingMs)} · 已放行 ${pass.approvedCount}`;

      if (renderedMode === "active" && renderedSessionId === sid) {
        const grp = wrap.querySelector("[data-ekdp-pass-pill-group]");
        const textNode = wrap.querySelector("[data-ekdp-pass-pill-text]");
        if (grp && textNode) {
          grp.classList.toggle("is-expiring", isExpiring);
          textNode.textContent = pillLabel;
          return;
        }
      }

      renderedMode = "active";
      renderedSessionId = sid;
      wrap.replaceChildren(
        el(doc, "div", {
          class: `ekdp-ps-pill-group${isExpiring ? " is-expiring" : ""}`,
          "data-ekdp-pass-pill-group": "true",
        }, [
          el(doc, "button", {
            type: "button",
            class: "ekdp-ps-pill-main",
            title: `点击查看当前会话通行证详情与审计日志（目录：${pass.cwd}）`,
            onClick: event => {
              event.preventDefault();
              event.stopPropagation();
              openPanel();
            },
          }, [
            el(doc, "span", { class: "ekdp-ps-pill-dot", "aria-hidden": "true" }),
            svgIcon(doc, KEY_ICON_PATH, 12),
            el(doc, "span", { "data-ekdp-pass-pill-text": "true", text: pillLabel }),
          ]),
          el(doc, "span", { class: "ekdp-ps-pill-sep", "aria-hidden": "true" }),
          el(doc, "button", {
            type: "button",
            class: "ekdp-ps-pill-revoke",
            title: "立即撤销当前会话通行证",
            "aria-label": "立即撤销当前会话通行证",
            onClick: event => {
              event.preventDefault();
              event.stopPropagation();
              void revokePass(sid);
            },
          }, ["× 撤销"]),
        ]),
      );
    };

    toolbarRenderers.add(draw);
    draw();

    return () => {
      toolbarRenderers.delete(draw);
      themedRoots.delete(wrap);
      wrap.remove();
      removeStyle();
    };
  }

  function renderActiveHero(doc, pass, nowMs) {
    const remainingMs = Math.max(0, pass.expiresAt - nowMs);
    const totalMs = Math.max(1000, pass.expiresAt - pass.issuedAt);
    const pct = Math.max(0, Math.min(100, (remainingMs / totalMs) * 100));
    const isExpiring = remainingMs <= EXPIRING_SOON_MS;

    const ruleTags = [];
    for (const pid of pass.presets) {
      const preset = PRESETS[pid];
      if (preset) {
        ruleTags.push(el(doc, "span", { class: "ekdp-ps-tag is-success", text: preset.label }));
      }
    }
    for (const prefix of pass.customPrefixes) {
      ruleTags.push(el(doc, "span", { class: "ekdp-ps-tag is-mono is-accent", text: prefix }));
    }

    return el(doc, "section", {
      class: `ekdp-ps-hero${isExpiring ? " is-expiring" : ""}`,
      "data-ekdp-pass-hero": "true",
    }, [
      el(doc, "div", { class: "ekdp-ps-hero-top" }, [
        el(doc, "div", { class: "ekdp-ps-hero-clock-wrap" }, [
          el(doc, "div", { class: "ekdp-ps-hero-badge-row" }, [
            el(doc, "span", {
              class: `ekdp-ps-tag ${isExpiring ? "is-warning" : "is-success"}`,
              text: isExpiring ? "即将到期" : "当前会话生效中",
            }),
            el(doc, "span", {
              class: "ekdp-ps-tag",
              text: `${pass.durationMinutes} 分钟`,
            }),
          ]),
          el(doc, "div", {
            class: "ekdp-ps-hero-timer",
            "data-ekdp-pass-hero-timer": "true",
            text: formatRemaining(remainingMs),
          }),
        ]),
        el(doc, "button", {
          type: "button",
          class: "ekdp-ps-btn is-danger",
          onClick: () => void revokePass(pass.sessionId),
        }, [svgIcon(doc, CLOSE_ICON_PATH, 13), "立即撤销"]),
      ]),
      el(doc, "div", { class: "ekdp-ps-progress-track", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(Math.round(pct)) }, [
        el(doc, "div", {
          class: "ekdp-ps-progress-fill",
          "data-ekdp-pass-progress": "true",
          style: `width: ${pct.toFixed(1)}%`,
        }),
      ]),
      el(doc, "div", { class: "ekdp-ps-hero-stats" }, [
        el(doc, "div", { class: "ekdp-ps-stat-box" }, [
          el(doc, "span", { class: "ekdp-ps-stat-label", text: "已自动放行" }),
          el(doc, "span", { class: "ekdp-ps-stat-value is-success", text: `${pass.approvedCount} 次` }),
        ]),
        el(doc, "div", { class: "ekdp-ps-stat-box" }, [
          el(doc, "span", { class: "ekdp-ps-stat-label", text: "安全拦截" }),
          el(doc, "span", { class: `ekdp-ps-stat-value${pass.blockedCount > 0 ? " is-warning" : ""}`, text: `${pass.blockedCount} 次` }),
        ]),
        el(doc, "div", { class: "ekdp-ps-stat-box" }, [
          el(doc, "span", { class: "ekdp-ps-stat-label", text: "到期作废" }),
          el(doc, "span", { class: "ekdp-ps-stat-value", text: formatClock(pass.expiresAt) }),
        ]),
      ]),
      el(doc, "div", { class: "ekdp-ps-session-card" }, [
        el(doc, "div", { class: "ekdp-ps-meta-row" }, [
          el(doc, "span", { class: "ekdp-ps-meta-label", text: "绑定会话" }),
          el(doc, "span", { class: "ekdp-ps-meta-val", title: `${pass.sessionTitle} (${pass.sessionId})`, text: pass.sessionTitle }),
        ]),
        el(doc, "div", { class: "ekdp-ps-meta-row" }, [
          el(doc, "span", { class: "ekdp-ps-meta-label", text: "绑定目录" }),
          el(doc, "span", { class: "ekdp-ps-meta-val is-mono", title: pass.cwd, text: pass.cwd }),
        ]),
        el(doc, "div", { class: "ekdp-ps-meta-row" }, [
          el(doc, "span", { class: "ekdp-ps-meta-label", text: "生效规则" }),
          el(doc, "div", { class: "ekdp-ps-tags" }, ruleTags),
        ]),
      ]),
      el(doc, "div", { class: "ekdp-ps-scope-box" }, [
        el(doc, "span", { class: "ekdp-ps-scope-icon" }, [svgIcon(doc, SHIELD_ICON_PATH, 14)]),
        el(doc, "div", {}, [
          "仅对当前会话有效，到期自动失效，不修改全局配置。Shell 链式/管道/重定向、高危命令、写文件工具及越界路径一律硬熔断并交回人工审批。",
        ]),
      ]),
    ]);
  }

  function renderIssueForm(doc, sessionId, meta) {
    const customCheck = sanitizeCustomPrefixes(state.form.customText);
    const hasValidCwd = Boolean(meta?.cwd && isAbsolutePath(meta.cwd) && !isRootPath(normalizePath(meta.cwd)));
    const hasRule = state.form.presets.size > 0 || customCheck.valid.length > 0;
    const canIssue = Boolean(sessionId && hasValidCwd && hasRule);

    const presetNodes = PRESET_ORDER.map(id => {
      const preset = PRESETS[id];
      const checked = state.form.presets.has(id);
      return el(doc, "label", { class: `ekdp-ps-preset-item${checked ? " is-checked" : ""}` }, [
        el(doc, "input", {
          type: "checkbox",
          checked,
          onChange: event => {
            if (event.target.checked) state.form.presets.add(id);
            else state.form.presets.delete(id);
            void persistFormPrefs();
            notifyPanels();
          },
        }),
        el(doc, "div", { class: "ekdp-ps-preset-body" }, [
          el(doc, "div", { class: "ekdp-ps-preset-top" }, [
            el(doc, "span", { class: "ekdp-ps-preset-name", text: preset.label }),
            el(doc, "span", { class: "ekdp-ps-preset-count", text: `${preset.prefixes.length} 条前缀` }),
          ]),
          el(doc, "span", { class: "ekdp-ps-preset-desc", text: preset.summary }),
        ]),
      ]);
    });

    const durationButtons = DURATION_OPTIONS.map(mins =>
      el(doc, "button", {
        type: "button",
        class: `ekdp-ps-dur-btn${state.form.durationMinutes === mins ? " is-selected" : ""}`,
        "aria-pressed": String(state.form.durationMinutes === mins),
        text: `${mins} 分钟`,
        onClick: () => {
          state.form.durationMinutes = mins;
          void persistFormPrefs();
          notifyPanels();
        },
      }),
    );

    const customFeedback = [];
    if (customCheck.rejected.length > 0) {
      const preview = customCheck.rejected
        .slice(0, 3)
        .map(item => `「${item.line}」：${item.reason}`)
        .join("；");
      customFeedback.push(
        el(doc, "p", {
          class: "ekdp-ps-hint is-danger",
          text: `已拦截 ${customCheck.rejected.length} 条不安全自定义前缀：${preview}`,
        }),
      );
    } else if (customCheck.valid.length > 0) {
      customFeedback.push(
        el(doc, "p", {
          class: "ekdp-ps-hint",
          text: `已识别 ${customCheck.valid.length} 条受控自定义安全前缀（仍受危险命令与路径硬熔断约束）。`,
        }),
      );
    }

    const sessionRows = [
      el(doc, "div", { class: "ekdp-ps-meta-row" }, [
        el(doc, "span", { class: "ekdp-ps-meta-label", text: "当前会话" }),
        el(doc, "span", {
          class: "ekdp-ps-meta-val",
          title: meta ? `${meta.title} (${sessionId})` : "",
          text: !sessionId
            ? "未选中会话"
            : (state.loadingSession && !meta ? "正在读取会话信息…" : (meta?.title || `会话 ${sessionId.slice(0, 8)}`)),
        }),
      ]),
      el(doc, "div", { class: "ekdp-ps-meta-row" }, [
        el(doc, "span", { class: "ekdp-ps-meta-label", text: "绑定目录" }),
        el(doc, "span", {
          class: "ekdp-ps-meta-val is-mono",
          title: meta?.cwd || "",
          text: meta?.cwd || (sessionId ? (state.loadingSession ? "读取中…" : "未检测到工作目录（无法签发）") : "--"),
        }),
      ]),
    ];

    const customTextarea = el(doc, "textarea", {
      class: "ekdp-ps-textarea",
      rows: "3",
      value: state.form.customText,
      placeholder: "可选：每行一条安全命令前缀（仅允许安全可执行名开头）\n例如：make test\nruff check",
      "aria-label": "自定义安全命令前缀",
      onInput: event => {
        state.form.customText = event.target.value;
        void persistFormPrefs();
        const formBox = event.target.closest("[data-ekdp-pass-form]");
        if (formBox) {
          const check = sanitizeCustomPrefixes(state.form.customText);
          const submitBtn = formBox.querySelector("[data-ekdp-pass-issue-btn]");
          const feedbackSlot = formBox.querySelector("[data-ekdp-pass-custom-feedback]");
          if (submitBtn) {
            submitBtn.disabled = !(sessionId && hasValidCwd && (state.form.presets.size > 0 || check.valid.length > 0));
          }
          if (feedbackSlot) {
            feedbackSlot.replaceChildren();
            if (check.rejected.length > 0) {
              const preview = check.rejected.slice(0, 3).map(it => `「${it.line}」：${it.reason}`).join("；");
              feedbackSlot.append(
                el(doc, "p", { class: "ekdp-ps-hint is-danger", text: `已拦截 ${check.rejected.length} 条不安全自定义前缀：${preview}` }),
              );
            } else if (check.valid.length > 0) {
              feedbackSlot.append(
                el(doc, "p", { class: "ekdp-ps-hint", text: `已识别 ${check.valid.length} 条受控自定义安全前缀（仍受危险命令与路径硬熔断约束）。` }),
              );
            }
          }
        }
      },
    });

    const otherPassesCount = Array.from(passes.keys()).filter(sid => sid !== sessionId).length;
    const children = [
      el(doc, "div", { class: "ekdp-ps-session-card" }, sessionRows),
    ];

    if (otherPassesCount > 0) {
      children.push(
        el(doc, "div", { class: "ekdp-ps-other-strip" }, [
          el(doc, "span", { text: `其他会话有 ${otherPassesCount} 张生效中的通行证（严格隔离，不对当前会话生效）` }),
        ]),
      );
    }

    children.push(
      el(doc, "div", { class: "ekdp-ps-card", "data-ekdp-pass-form": "true" }, [
        el(doc, "div", {}, [
          el(doc, "p", { class: "ekdp-ps-field-label", text: "1. 选择放行安全预设（可多选）" }),
          el(doc, "div", { class: "ekdp-ps-preset-list" }, presetNodes),
        ]),
        el(doc, "div", {}, [
          el(doc, "p", { class: "ekdp-ps-field-label", text: "2. 自定义安全前缀（可选）" }),
          customTextarea,
          el(doc, "div", { "data-ekdp-pass-custom-feedback": "true" }, customFeedback),
        ]),
        el(doc, "div", {}, [
          el(doc, "p", { class: "ekdp-ps-field-label", text: "3. 通行证有效期" }),
          el(doc, "div", { class: "ekdp-ps-dur-grid" }, durationButtons),
        ]),
        el(doc, "div", { class: "ekdp-ps-scope-box" }, [
          el(doc, "span", { class: "ekdp-ps-scope-icon" }, [svgIcon(doc, SHIELD_ICON_PATH, 14)]),
          el(doc, "div", {}, [
            el(doc, "div", { class: "ekdp-ps-scope-title", text: "仅对当前会话有效，到期自动失效，不修改全局配置" }),
            el(doc, "div", {
              text: "硬熔断不可绕过：含 ; && || | > < $() 的命令、rm/sudo/curl/git push/eval/exec 等高危命令、写文件工具及目录越界一律拦截并交回人工审批。",
            }),
          ]),
        ]),
        el(doc, "button", {
          type: "button",
          class: "ekdp-ps-btn is-primary",
          "data-ekdp-pass-issue-btn": "true",
          disabled: !canIssue,
          onClick: () => void issuePassForCurrentSession(),
        }, [
          svgIcon(doc, KEY_ICON_PATH, 14),
          `签发当前会话通行证（${state.form.durationMinutes} 分钟）`,
        ]),
      ]),
    );

    return el(doc, "section", { class: "ekdp-ps-section" }, children);
  }

  function renderAuditSection(doc) {
    const filters = [
      { id: "all", label: "全部" },
      { id: "current", label: "当前会话" },
      { id: "blocked", label: "仅拦截" },
    ];

    const filtered = state.auditLog.filter(item => {
      if (state.auditFilter === "current") {
        return Boolean(state.currentSessionId && item.sessionId === state.currentSessionId);
      }
      if (state.auditFilter === "blocked") {
        return item.outcome === "blocked" || item.outcome === "error";
      }
      return true;
    });

    const outcomeMeta = {
      approved: { label: "已放行", cls: "is-success", icon: CHECK_ICON_PATH },
      blocked: { label: "已拦截", cls: "is-danger", icon: ALERT_ICON_PATH },
      issued: { label: "已签发", cls: "is-accent", icon: KEY_ICON_PATH },
      revoked: { label: "已撤销", cls: "", icon: CLOSE_ICON_PATH },
      expired: { label: "已到期", cls: "", icon: CLOSE_ICON_PATH },
      error: { label: "提交失败", cls: "is-warning", icon: ALERT_ICON_PATH },
    };

    const listBody = filtered.length === 0
      ? el(doc, "div", {
          class: "ekdp-ps-empty",
          text: state.auditLog.length === 0
            ? "暂无审计记录。签发通行证后，每次自动放行与安全拦截都会实时记录于此（最近 50 条）。"
            : "当前筛选条件下暂无审计记录。",
        })
      : el(doc, "div", { class: "ekdp-ps-audit-list" }, filtered.map(entry => {
          const meta = outcomeMeta[entry.outcome] || outcomeMeta.blocked;
          const badges = [
            el(doc, "span", { class: `ekdp-ps-tag ${meta.cls}`.trim(), text: meta.label }),
          ];
          if (entry.toolName) {
            badges.push(el(doc, "span", { class: "ekdp-ps-tag is-mono", text: entry.toolName }));
          }
          if (state.auditFilter !== "current" && entry.sessionTitle) {
            badges.push(el(doc, "span", { class: "ekdp-ps-tag", text: entry.sessionTitle }));
          }

          const rows = [
            el(doc, "div", { class: "ekdp-ps-audit-top" }, [
              el(doc, "div", { class: "ekdp-ps-audit-top-left" }, badges),
              el(doc, "span", { class: "ekdp-ps-audit-time", text: formatClock(entry.at) }),
            ]),
          ];
          if (entry.command) {
            rows.push(el(doc, "pre", { class: "ekdp-ps-audit-cmd", text: entry.command }));
          }
          if (entry.reason) {
            rows.push(el(doc, "p", { class: "ekdp-ps-audit-reason", text: entry.reason }));
          }
          return el(doc, "article", { class: `ekdp-ps-audit-item is-${entry.outcome}` }, rows);
        }));

    return el(doc, "section", { class: "ekdp-ps-section" }, [
      el(doc, "div", { class: "ekdp-ps-section-head" }, [
        el(doc, "h3", { class: "ekdp-ps-section-title" }, [
          "实时审计日志",
          el(doc, "span", { class: "ekdp-ps-tag", text: `${state.auditLog.length}/${MAX_AUDIT_ENTRIES}` }),
        ]),
        el(doc, "button", {
          type: "button",
          class: "ekdp-ps-btn is-xs",
          disabled: state.auditLog.length === 0,
          onClick: () => clearAuditLog(),
        }, [svgIcon(doc, TRASH_ICON_PATH, 12), "清空"]),
      ]),
      el(doc, "div", { class: "ekdp-ps-audit-controls" }, [
        el(doc, "div", { class: "ekdp-ps-filter-group" }, filters.map(f =>
          el(doc, "button", {
            type: "button",
            class: `ekdp-ps-filter-btn${state.auditFilter === f.id ? " is-active" : ""}`,
            "aria-pressed": String(state.auditFilter === f.id),
            text: f.label,
            onClick: () => {
              state.auditFilter = f.id;
              notifyPanels();
            },
          }),
        )),
      ]),
      listBody,
    ]);
  }

  function renderPanelSurface(element) {
    const doc = element.ownerDocument || document;
    const removeStyle = styleRegistry.acquire(doc);
    const root = doc.createElement("div");
    root.className = "ekdp-ps-root";
    applyThemeToElement(root, resolveThemeInfo(ctx, doc));
    element.replaceChildren(root);
    themedRoots.add(root);

    const draw = () => {
      if (disposed || !root.isConnected) return;
      const now = Date.now();
      const sid = state.currentSessionId;
      const activePass = getActivePass(sid, now);
      const meta = sid ? sessionMetaCache.get(sid) : null;
      const isExpiring = activePass ? (activePass.expiresAt - now <= EXPIRING_SOON_MS) : false;

      const subtitle = activePass
        ? `${activePass.sessionTitle} · ${shortWorkdir(activePass.cwd)}`
        : (meta ? `${meta.title}${meta.cwd ? ` · ${shortWorkdir(meta.cwd)}` : ""}` : (sid ? `会话 ${sid.slice(0, 8)}` : "未选中会话"));

      const head = el(doc, "header", { class: "ekdp-ps-head" }, [
        el(doc, "div", { class: "ekdp-ps-head-left" }, [
          el(doc, "span", {
            class: `ekdp-ps-head-icon${activePass ? (isExpiring ? " is-expiring" : " is-active") : ""}`,
          }, [svgIcon(doc, KEY_ICON_PATH, 14)]),
          el(doc, "div", { class: "ekdp-ps-head-text" }, [
            el(doc, "h2", { class: "ekdp-ps-title", text: "会话限时通行证" }),
            el(doc, "p", { class: "ekdp-ps-subtitle", title: meta?.cwd || activePass?.cwd || "", text: subtitle }),
          ]),
        ]),
        el(doc, "button", {
          type: "button",
          class: "ekdp-ps-icon-btn",
          title: "刷新当前会话信息并检查待审批命令",
          "aria-label": "刷新",
          disabled: !sid || state.loadingSession,
          onClick: () => {
            if (!sid) return;
            void fetchSessionMeta(sid, { silent: false }).then(res => {
              if (!disposed && passes.has(sid)) {
                void checkSessionApprovals(sid, res?.view || null);
              }
            });
          },
        }, [svgIcon(doc, REFRESH_ICON_PATH, 14)]),
      ]);

      const bodyChildren = [];
      if (sid && pendingRevokeSync.has(sid)) {
        bodyChildren.push(
          el(doc, "div", { class: "ekdp-ps-notice is-danger" }, [
            el(doc, "span", { text: "当前会话通行证本地已拦截，但共享守卫撤销尚未同步成功。" }),
            el(doc, "button", {
              type: "button",
              class: "ekdp-ps-btn is-xs is-danger",
              text: "重试撤销同步",
              onClick: () => void revokePass(sid),
            }),
          ]),
        );
      }
      if (state.notice) {
        bodyChildren.push(
          el(doc, "div", { class: `ekdp-ps-notice is-${state.noticeTone}` }, [
            el(doc, "span", { text: state.notice }),
            el(doc, "button", {
              type: "button",
              class: "ekdp-ps-icon-btn",
              "aria-label": "关闭提示",
              onClick: () => {
                state.notice = "";
                notifyPanels();
              },
            }, [svgIcon(doc, CLOSE_ICON_PATH, 12)]),
          ]),
        );
      }
      if (state.sessionError) {
        bodyChildren.push(
          el(doc, "div", { class: "ekdp-ps-notice is-danger" }, [
            el(doc, "span", { text: state.sessionError }),
          ]),
        );
      }

      if (activePass) {
        bodyChildren.push(renderActiveHero(doc, activePass, now));
      } else {
        bodyChildren.push(renderIssueForm(doc, sid, meta));
      }

      bodyChildren.push(renderAuditSection(doc));

      const body = el(doc, "div", { class: "ekdp-ps-body" }, bodyChildren);
      root.replaceChildren(head, body);
    };

    panelRenderers.add(draw);
    draw();
    if (state.currentSessionId && !sessionMetaCache.has(state.currentSessionId)) {
      void fetchSessionMeta(state.currentSessionId, { silent: false });
    }

    return () => {
      panelRenderers.delete(draw);
      themedRoots.delete(root);
      root.remove();
      removeStyle();
    };
  }

  // 宿主 compareAndSet 平滑回退封装：expected === undefined 表示仅在键不存在
  // 时写入。宿主未提供 CAS 时回退为 set 前重读核对（弱原子性）。
  function buildPassGuardCasRecord(status, { passId, issuedAt = 0, expiresAt = 0, revokedAt = 0, allowedRoot = "" } = {}) {
    const normalizedStatus = status === "revoked"
      ? "revoked"
      : (status === "pending" ? "pending" : "active");
    const record = {
      passId: String(passId || ""),
      status: normalizedStatus,
      revoked: normalizedStatus === "revoked",
    };
    if (normalizedStatus !== "revoked") {
      if (!allowedRoot) return null;
      record.allowedRoot = allowedRoot;
    }
    if (Number.isFinite(Number(issuedAt)) && Number(issuedAt) > 0) record.issuedAt = Number(issuedAt);
    if (revokedAt > 0) record.revokedAt = new Date(revokedAt).toISOString();
    if (expiresAt > 0) record.expiresAt = new Date(expiresAt).toISOString();
    return record;
  }

  async function compareAndSetGuard(storageKey, expected, record) {
    if (typeof ctx?.storage?.compareAndSet !== "function") {
      // H2-1：宿主不支持原子条件写入时 fail-closed——get+set 弱原子回退在
      // 跨窗口/旧核心场景下会覆写另一窗口刚写入的 revoked 或新通行证，
      // 绝不执行盲写。
      return {
        swapped: false,
        found: false,
        unsupported: true,
        error: new Error("宿主不支持原子条件写入 compareAndSet，已拒绝非原子覆写共享守卫"),
      };
    }
    try {
      return await ctx.storage.compareAndSet(storageKey, expected, record);
    } catch (cause) {
      return { swapped: false, found: false, error: cause };
    }
  }

  // H2-4：CAS 冲突后的现值判定——另一窗口写入了与本通行证完全相同的合法
  // active 守卫（同 passId、同 allowedRoot、未撤销）视为迁移成功。
  function casUnsupportedGuardEqualsActive(restored, current) {
    if (!current || typeof current !== "object") return false;
    if (current.revoked === true || current.status === "revoked") return false;
    if (firstNonEmptyString(current.passId) !== restored.passId) return false;
    if (typeof current.allowedRoot !== "string" || current.allowedRoot !== restored.cwd) return false;
    return current.status === "active";
  }

  // 待同步撤销记录补写：返回 "written"（本窗口补写成功）、"superseded"
  // （守卫已被撤销或同会话已换新通行证，revoking 记录视为已完成清理）或
  // "keep"（CAS 失败但守卫仍属于本记录，保留待重试）。
  async function casWritePassGuardRevoked(sessionId, record, legacyGuardRaw) {
    const storageKey = passGuardStorageKey(sessionId);
    let guardRaw;
    try {
      guardRaw = storageKey !== PASS_STORAGE_KEY
        ? await ctx.storage.get(storageKey)
        : legacyGuardRaw;
    } catch {
      return "keep";
    }
    if (guardRaw && typeof guardRaw === "object") {
      const guardRevoked = isGuardRecordRevokedForPass(guardRaw, sessionId, record);
      const guardPassId = firstNonEmptyString(guardRaw.passId);
      if (guardRevoked || (guardPassId && guardPassId !== record.passId)) {
        return "superseded";
      }
    } else if (guardRaw !== undefined && guardRaw !== null) {
      return "superseded";
    }
    const revokedRecord = buildPassGuardCasRecord("revoked", {
      passId: record.passId,
      issuedAt: record.issuedAt,
      expiresAt: record.expiresAt,
      revokedAt: record.revokedAt,
    });
    if (!revokedRecord) return "keep";
    const expectedGuard = guardRaw === undefined || guardRaw === null ? undefined : guardRaw;
    const res = await compareAndSetGuard(storageKey, expectedGuard, revokedRecord);
    if (res.swapped) return "written";
    const current = res.current;
    if (current && typeof current === "object") {
      const currentRevoked = isGuardRecordRevokedForPass(current, sessionId, record);
      const currentPassId = firstNonEmptyString(current.passId);
      if (currentRevoked || (currentPassId && currentPassId !== record.passId)) {
        return "superseded";
      }
    }
    return "keep";
  }

  async function restorePersistedState() {
    if (!ctx?.storage?.get) return;
    try {
      const [savedPasses, savedAudit, savedPrefs] = await Promise.all([
        ctx.storage.get(STORAGE_PASSES).catch(() => undefined),
        ctx.storage.get(STORAGE_AUDIT_LOG).catch(() => undefined),
        ctx.storage.get(STORAGE_FORM_PREFS).catch(() => undefined),
      ]);
      if (disposed) return;

      state.auditLog = normalizeAuditList(savedAudit);

      if (savedPrefs && typeof savedPrefs === "object") {
        if (Array.isArray(savedPrefs.presets)) {
          const validPresets = savedPrefs.presets.filter(id => Boolean(PRESETS[id]));
          state.form.presets = new Set(validPresets);
        }
        if (DURATION_OPTIONS.includes(Number(savedPrefs.durationMinutes))) {
          state.form.durationMinutes = Number(savedPrefs.durationMinutes);
        }
        if (typeof savedPrefs.customText === "string") {
          state.form.customText = savedPrefs.customText;
        }
      }

      const now = Date.now();
      let hadExpiredOnLoad = false;
      let savedRevoking;
      try {
        savedRevoking = await ctx.storage.get(STORAGE_REVOKING);
      } catch (revReadErr) {
        ctx.log?.("warn", `读取待同步撤销通行证记录失败，已中止恢复：${errorText(revReadErr)}`);
        return;
      }
      if (disposed) return;
      let legacyGuardRaw;
      try {
        legacyGuardRaw = await ctx.storage.get(PASS_STORAGE_KEY);
      } catch (guardReadErr) {
        ctx.log?.("warn", `读取共享通行证守卫状态失败，已中止恢复：${errorText(guardReadErr)}`);
        return;
      }

      // 待同步撤销记录：内存立即拦截（revokedPassIds + pendingRevokeSync），
      // 并自动尝试向共享守卫补写 revoked；补写成功前始终保留记录与重试入口。
      if (Array.isArray(savedRevoking)) {
        for (const raw of savedRevoking) {
          if (!raw || typeof raw !== "object") continue;
          const sid = firstNonEmptyString(raw.sessionId);
          if (!sid || !firstNonEmptyString(raw.passId)) continue;
          const record = {
            passId: firstNonEmptyString(raw.passId),
            sessionId: sid,
            sessionTitle: firstNonEmptyString(raw.sessionTitle) || `会话 ${sid.slice(0, 8)}`,
            cwd: firstNonEmptyRawString(raw.cwd),
            issuedAt: Number(raw.issuedAt) || 0,
            expiresAt: Number(raw.expiresAt) || 0,
            approvedCount: Math.max(0, Number(raw.approvedCount) || 0),
            blockedCount: Math.max(0, Number(raw.blockedCount) || 0),
            revokedAt: Number(raw.revokedAt) || now,
            reasonText: firstNonEmptyString(raw.reasonText) || "用户撤销会话通行证",
            status: "revoking",
            pendingRevokeSync: true,
          };
          pendingRevokeSync.set(sid, record);
          revokedPassIds.add(passRevokeKey(record));
          const perSessionKey = passGuardStorageKey(sid);
          // 竞态防护：读取后与写入之间，同会话可能已签发新通行证或已被撤销。
          // 仅当守卫属于 record.passId（或不存在）时才原子补写 revoked；
          // CAS 失败后按 current 重新判定，绝不用旧撤销覆写新授权。
          const casOutcome = await casWritePassGuardRevoked(sid, record, legacyGuardRaw);
          if (casOutcome === "written" || casOutcome === "superseded") {
            if (casOutcome === "written" && !disposed) {
              appendAudit({
                sessionId: sid,
                sessionTitle: record.sessionTitle,
                outcome: "revoked",
                targetCwd: record.cwd,
                code: "REVOKED",
                reason: `${record.reasonText}（本次共放行 ${record.approvedCount} 次，拦截 ${record.blockedCount} 次）。共享守卫撤销已在重新激活后补写完成。`,
              });
            }
            pendingRevokeSync.delete(sid);
          }
        }
        // H2-3：恢复阶段已清理的本窗口条目（superseded/written）按 sessionId+passId
        // 原子移除，其他窗口的其他会话记录一律保留。
        if (!disposed) {
          const removedKeys = [];
          for (const raw of Array.isArray(savedRevoking) ? savedRevoking : []) {
            if (raw && typeof raw === "object"
              && firstNonEmptyString(raw.sessionId)
              && firstNonEmptyString(raw.passId)
              && !pendingRevokeSync.has(firstNonEmptyString(raw.sessionId))) {
              removedKeys.push({ sessionId: firstNonEmptyString(raw.sessionId), passId: firstNonEmptyString(raw.passId) });
            }
          }
          if (removedKeys.length > 0) {
            void persistRevokingList({ removeKeys: removedKeys });
          }
        }
      }

      if (Array.isArray(savedPasses)) {
        const expiredPassKeys = [];
        const markExpired = item => {
          if (!item || typeof item !== "object") return;
          const sid = firstNonEmptyString(item.sessionId);
          if (!sid) return;
          expiredPassKeys.push({ sessionId: sid, passId: canonicalPassId(item), issuedAt: item.issuedAt });
        };
        for (const raw of savedPasses) {
          const restored = normalizeStoredPass(raw, now);
          if (restored) {
            const alreadyActive = passes.get(restored.sessionId);
            if (alreadyActive) {
              if (alreadyActive.passId === restored.passId) {
                alreadyActive.approvedCount = Math.max(alreadyActive.approvedCount, restored.approvedCount);
                alreadyActive.blockedCount = Math.max(alreadyActive.blockedCount, restored.blockedCount);
              } else {
                markExpired(restored);
              }
              continue;
            }
            const perSessionKey = passGuardStorageKey(restored.sessionId);
            let sessionGuardRaw;
            if (perSessionKey !== PASS_STORAGE_KEY) {
              try {
                sessionGuardRaw = await ctx.storage.get(perSessionKey);
              } catch (guardReadErr) {
                ctx.log?.("warn", `读取会话 ${restored.sessionId} 守卫状态失败，已跳过恢复：${errorText(guardReadErr)}`);
                continue;
              }
            }
            const hostExplicitlyRevoked = Boolean(
              (sessionGuardRaw && typeof sessionGuardRaw === "object"
                && (sessionGuardRaw.revoked === true || sessionGuardRaw.status === "revoked"))
              || isGuardRecordRevokedForPass(sessionGuardRaw, restored.sessionId, restored)
              || isGuardRecordRevokedForPass(legacyGuardRaw, restored.sessionId, restored),
            );
            if (hostExplicitlyRevoked) {
              revokedPassIds.add(passRevokeKey(restored));
              markExpired(restored);
              continue;
            }
            if (sessionGuardRaw && typeof sessionGuardRaw === "object") {
              if (sessionGuardRaw.status === "pending" && sessionGuardRaw.revoked !== true) {
                if (!isGuardFreshPending(sessionGuardRaw, now)) {
                  const revokePending = buildPassGuardCasRecord("revoked", {
                    passId: firstNonEmptyString(sessionGuardRaw.passId) || restored.passId,
                    issuedAt: parseGuardIssuedAt(sessionGuardRaw) || restored.issuedAt,
                    expiresAt: restored.expiresAt,
                    revokedAt: now,
                  });
                  if (revokePending) {
                    const cas = await compareAndSetGuard(perSessionKey, sessionGuardRaw, revokePending);
                    if (cas.swapped) {
                      revokedPassIds.add(passRevokeKey(restored));
                      markExpired(restored);
                    } else if (casUnsupportedGuardEqualsActive(restored, cas.current)) {
                      passes.set(restored.sessionId, restored);
                    } else if (cas.current && typeof cas.current === "object"
                      && (isGuardRecordRevokedForPass(cas.current, restored.sessionId, restored)
                        || (firstNonEmptyString(cas.current.passId) && firstNonEmptyString(cas.current.passId) !== restored.passId))) {
                      revokedPassIds.add(passRevokeKey(restored));
                      markExpired(restored);
                    }
                  }
                }
                continue;
              }
              const guardMatchesRestored = sessionGuardRaw.passId === restored.passId
                && sessionGuardRaw.status === "active"
                && sessionGuardRaw.revoked !== true;
              if (guardMatchesRestored) {
                const existingRoot = typeof sessionGuardRaw.allowedRoot === "string" ? sessionGuardRaw.allowedRoot : "";
                if (existingRoot) {
                  if (existingRoot === restored.cwd) {
                    passes.set(restored.sessionId, restored);
                  } else {
                    markExpired(restored);
                  }
                } else {
                  const upgraded = buildPassGuardCasRecord("active", {
                    passId: restored.passId,
                    issuedAt: restored.issuedAt,
                    expiresAt: restored.expiresAt,
                    allowedRoot: restored.cwd,
                  });
                  const cas = upgraded
                    ? await compareAndSetGuard(perSessionKey, sessionGuardRaw, upgraded)
                    : { swapped: false };
                  if (cas.swapped) {
                    passes.set(restored.sessionId, restored);
                  } else if (cas.error) {
                    const reread = await ctx.storage.get(perSessionKey).catch(() => undefined);
                    if (casUnsupportedGuardEqualsActive(restored, reread)) {
                      passes.set(restored.sessionId, restored);
                    } else if (reread && typeof reread === "object"
                      && (isGuardRecordRevokedForPass(reread, restored.sessionId, restored)
                        || (firstNonEmptyString(reread.passId) && firstNonEmptyString(reread.passId) !== restored.passId))) {
                      revokedPassIds.add(passRevokeKey(restored));
                      markExpired(restored);
                    } else {
                      ctx.log?.("warn", `迁移旧守卫 allowedRoot 失败且重读未确认激活，已跳过恢复：${errorText(cas.error)}`);
                    }
                  } else if (casUnsupportedGuardEqualsActive(restored, cas.current)) {
                    passes.set(restored.sessionId, restored);
                  } else {
                    const current = cas.current;
                    const nowRevoked = current && typeof current === "object"
                      && (isGuardRecordRevokedForPass(current, restored.sessionId, restored)
                        || (firstNonEmptyString(current.passId) && firstNonEmptyString(current.passId) !== restored.passId));
                    if (nowRevoked) {
                      revokedPassIds.add(passRevokeKey(restored));
                    }
                    markExpired(restored);
                  }
                }
              } else {
                markExpired(restored);
              }
              continue;
            }
            if (restored.guardRequired) {
              markExpired(restored);
              continue;
            }
            const upgraded = buildPassGuardCasRecord("active", {
              passId: restored.passId,
              issuedAt: restored.issuedAt,
              expiresAt: restored.expiresAt,
              allowedRoot: restored.cwd,
            });
            if (!upgraded) {
              markExpired(restored);
              continue;
            }
            const cas = await compareAndSetGuard(perSessionKey, undefined, upgraded);
            if (cas.swapped) {
              passes.set(restored.sessionId, restored);
            } else if (cas.error) {
              const reread = await ctx.storage.get(perSessionKey).catch(() => undefined);
              if (casUnsupportedGuardEqualsActive(restored, reread)) {
                passes.set(restored.sessionId, restored);
              } else if (reread && typeof reread === "object"
                && (isGuardRecordRevokedForPass(reread, restored.sessionId, restored)
                  || (firstNonEmptyString(reread.passId) && firstNonEmptyString(reread.passId) !== restored.passId))) {
                revokedPassIds.add(passRevokeKey(restored));
                markExpired(restored);
              } else {
                ctx.log?.("warn", `迁移旧通行证守卫失败且重读未确认激活，已跳过恢复：${errorText(cas.error)}`);
              }
            } else if (casUnsupportedGuardEqualsActive(restored, cas.current)) {
              passes.set(restored.sessionId, restored);
            } else {
              const current = cas.current;
              const nowRevokedOrReplaced = current && typeof current === "object"
                && (isGuardRecordRevokedForPass(current, restored.sessionId, restored)
                  || (firstNonEmptyString(current.passId) && firstNonEmptyString(current.passId) !== restored.passId));
              if (nowRevokedOrReplaced) {
                revokedPassIds.add(passRevokeKey(restored));
              }
              markExpired(restored);
            }
          } else if (raw && typeof raw === "object" && raw.sessionId) {
            markExpired(raw);
          }
        }
        if (expiredPassKeys.length > 0) {
          void persistPasses({ removeKeys: expiredPassKeys });
        }
      }
    } catch (cause) {
      ctx.log?.("warn", `恢复通行证持久化状态失败：${errorText(cause)}`);
    }
  }

  state.currentSessionId = getActiveSessionId();
  await restorePersistedState();
  if (disposed) {
    return { status: "disposed", dispose() {} };
  }

  trackCleanup(safeSubscribe(ctx, "theme", applyThemeAll));

  globalThis.addEventListener?.("ekd:active-session", handleActiveSessionChange);
  trackCleanup(() => {
    globalThis.removeEventListener?.("ekd:active-session", handleActiveSessionChange);
  });

  if (ctx?.rightPanel?.mount) {
    panelHandle = ctx.rightPanel.mount({
      title: "限时通行证",
      render: element => renderPanelSurface(element),
    });
    trackCleanup(panelHandle);
    if (ctx?.entry?.add) {
      trackCleanup(
        ctx.entry.add({
          id: "pass-panel",
          title: "限时通行证",
          icon: KEY_ICON_PATH,
          open: () => openPanel(),
        }),
      );
    }
  }

  if (typeof ctx?.ui?.mount === "function") {
    trackCleanup(ctx.ui.mount("composer-toolbar", element => renderToolbarWidget(element)));
  }

  if (ctx?.commands?.register) {
    try {
      await ctx.commands.register(COMMAND_OPEN, {
        title: "打开会话限时通行证",
        run: () => {
          openPanel();
          return { opened: true, sessionId: state.currentSessionId };
        },
      });
      trackCleanup(() => {
        void ctx.commands?.unregister?.(COMMAND_OPEN)?.catch?.(() => {});
      });
    } catch (cause) {
      ctx.log?.("warn", `注册命令 ${COMMAND_OPEN} 失败：${errorText(cause)}`);
    }

    try {
      await ctx.commands.register(COMMAND_REVOKE, {
        title: "立即撤销当前会话通行证",
        run: async args => {
          const explicit = typeof args === "string"
            ? args.trim()
            : (args && typeof args === "object" && typeof args.sessionId === "string" ? args.sessionId.trim() : "");
          const targetId = explicit || state.currentSessionId || getActiveSessionId();
          const revoked = await revokePass(targetId);
          return { revoked, sessionId: targetId };
        },
      });
      trackCleanup(() => {
        void ctx.commands?.unregister?.(COMMAND_REVOKE)?.catch?.(() => {});
      });
    } catch (cause) {
      ctx.log?.("warn", `注册命令 ${COMMAND_REVOKE} 失败：${errorText(cause)}`);
    }
  }

  syncActiveTimers();
  if (passes.size > 0) {
    for (const sid of Array.from(passes.keys())) {
      void checkSessionApprovals(sid);
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    stopActiveTimers();
    for (const id of activeTimeouts) {
      clearTimeout(id);
    }
    activeTimeouts.clear();
    panelHandle = null;

    for (const handle of cleanupHandles.splice(0, cleanupHandles.length)) {
      try {
        if (typeof handle === "function") handle();
        else handle?.dispose?.();
      } catch {
        // ignore cleanup errors
      }
    }

    styleRegistry.disposeAll();
    if (typeof document !== "undefined" && document.head) {
      for (const node of Array.from(document.head.querySelectorAll(`style[${STYLE_ATTR}="${STYLE_VALUE}"]`))) {
        node.remove();
      }
    }

    panelRenderers.clear();
    toolbarRenderers.clear();
    themedRoots.clear();
    passes.clear();
    sessionMetaCache.clear();
    inFlightApprovals.clear();
    approvedInteractions.clear();
    blockedInteractions.clear();
    checkingSessions.clear();
    pendingRecheckSessions.clear();
  }

  ctx?.onDispose?.(dispose);

  return {
    status: "active",
    dispose,
  };
}

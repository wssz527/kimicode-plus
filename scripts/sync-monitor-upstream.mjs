#!/usr/bin/env node
/**
 * Monitor 插件上游同步脚手架（半自动）。
 *
 * 从上游 bfjnbvf/kimi-code-monitor 的目标 ref 提取纯净文件到临时候选树，
 * 审计差异与供应链风险，试应用 patches/*.patch，全部通过后写回
 * vendor/、vendor.lock、plugin.json、NOTICE 并重打包。
 *
 * 用法：
 *   node scripts/sync-monitor-upstream.mjs --check-only                 # 只读检测当前状态
 *   node scripts/sync-monitor-upstream.mjs --ref v3.9.0                 # 同步到指定 tag/commit
 *   node scripts/sync-monitor-upstream.mjs --ref <sha> --tag v3.9.0     # 按 SHA 拉取并锁定 tag 名
 *   node scripts/sync-monitor-upstream.mjs --ref <sha> --source-dir /path/to/clone
 *   node scripts/sync-monitor-upstream.mjs --ref v3.9.0 --bump-version --report-md out.md
 *
 * 安全约束：
 * - 上游文件只经 `git show`/`--source-dir` 读取，绝不执行上游任何安装器或 JS；
 * - 补丁在临时目录试应用，冲突时不动仓库里的任何已跟踪文件；
 * - 审计命中阻断项（外联原语、许可变更、可疑模块）时默认不写回。
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
let repoRoot = resolve(scriptDir, "..");
let monitorSrc = join(repoRoot, "plugins", "monitor-src");

const UPSTREAM_REPO = "bfjnbvf/kimi-code-monitor";
const LICENSE_FILE = "LICENSE";

function parseArgs(argv) {
  const options = {
    ref: null,
    tag: null,
    sourceDir: null,
    checkOnly: false,
    bumpVersion: false,
    reportJson: null,
    reportMd: null,
    projectRoot: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--ref") options.ref = argv[++i] ?? null;
    else if (arg === "--tag") options.tag = argv[++i] ?? null;
    else if (arg === "--source-dir") options.sourceDir = argv[++i] ?? null;
    else if (arg === "--check-only") options.checkOnly = true;
    else if (arg === "--bump-version") options.bumpVersion = true;
    else if (arg === "--report-json") options.reportJson = argv[++i] ?? null;
    else if (arg === "--report-md") options.reportMd = argv[++i] ?? null;
    else if (arg === "--project-root") options.projectRoot = argv[++i] ?? null;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else throw new Error(`未知参数：${arg}`);
  }
  if (options.projectRoot) {
    repoRoot = resolve(options.projectRoot);
    monitorSrc = join(repoRoot, "plugins", "monitor-src");
  }
  return options;
}

function readLock() {
  return JSON.parse(readFileSync(join(monitorSrc, "vendor.lock"), "utf8"));
}

const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");

function listFiles(root) {
  const out = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else out.push(path);
    }
  };
  if (existsSync(root)) walk(root);
  return out;
}

/** 上游文件读取器：本地 clone（只读）或远程浅克隆到临时目录后读取。 */
function makeUpstreamReader(options) {
  if (options.sourceDir) {
    const source = resolve(options.sourceDir);
    if (!existsSync(join(source, ".git"))) {
      throw new Error(`--source-dir 不是 git 仓库：${source}`);
    }
    return localReader(source);
  }
  // GitHub 不支持 git-archive 协议，`git show <owner/repo>:<path>` 也不是合法
  // 引用：远程模式先 --depth 1 拉取目标 ref 到临时目录，之后全部走本地读取。
  const cloneDir = mkdtempSync(join(tmpdir(), "ekdp-monitor-upstream-"));
  const repoUrl = `https://github.com/${UPSTREAM_REPO}.git`;
  const run = (args) =>
    spawnSync("git", args, { cwd: cloneDir, encoding: "utf8" });
  const init = run(["init", "-q"]);
  if (init.status !== 0) throw new Error(`git init 失败：${init.stderr}`);
  run(["remote", "add", "origin", repoUrl]);
  const fetchRef = options.ref || "HEAD";
  const fetch = run(["fetch", "--depth", "1", "--quiet", "origin", fetchRef]);
  if (fetch.status !== 0) {
    rmSync(cloneDir, { recursive: true, force: true });
    throw new Error(`浅克隆上游 ${repoUrl}@${fetchRef} 失败：${(fetch.stderr || "").trim()}`);
  }
  options.sourceDir = cloneDir;
  options.ref = "FETCH_HEAD";
  options.remoteTag = /^(?:refs\/tags\/)?(v\d[^/]*)$/.exec(fetchRef)?.[1] ?? null;
  options.tempClone = cloneDir;
  return localReader(cloneDir);
}

function localReader(source) {
  return {
    cat(ref, path) {
      const result = spawnSync("git", ["show", `${ref}:${path}`], { cwd: source, encoding: "buffer", maxBuffer: 64 * 1024 * 1024 });
      if (result.status !== 0) return null;
      return result.stdout;
    },
    exists(ref, path) {
      return this.cat(ref, path) != null;
    },
  };
}

/** 解析上游 ref：返回 { ref, sha, tag }。--tag 显式给出的 tag 优先于
 *  git describe：浅克隆只有 FETCH_HEAD 一个对象，describe 往往解析不出，
 *  而工作流用精确 SHA 拉取时 tag 只能来自调用方，否则报告与 vendor.lock
 *  会退化成裸 SHA，tag 一移动就对不上内容。 */
function resolveUpstreamRef(options) {
  const source = resolve(options.sourceDir);
  const refSpec = options.ref || "HEAD";
  const result = spawnSync("git", ["rev-parse", `${refSpec}^{commit}`], { cwd: source, encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`上游仓库解析不了 ref ${refSpec}：${(result.stderr || "").trim()}`);
  }
  const sha = result.stdout.trim();
  const tagOut = spawnSync("git", ["describe", "--tags", "--exact-match", sha], { cwd: source, encoding: "utf8" });
  const described = tagOut.status === 0 ? tagOut.stdout.trim() : null;
  const tag = options.tag || described || options.remoteTag || null;
  return { ref: options.originalRef || refSpec, sha, tag };
}

function normalizeVendorKey(key) {
  const cleaned = String(key).replaceAll("\\", "/").replace(/^\.\//, "");
  return cleaned.startsWith("vendor/") ? cleaned : `vendor/${cleaned}`;
}

function stripVendorPrefix(key) {
  return normalizeVendorKey(key).slice("vendor/".length);
}

/** vendored 路径 -> 上游仓库路径映射。 */
function vendorToUpstream(lockKey) {
  const vendorRel = stripVendorPrefix(lockKey);
  if (vendorRel.startsWith("content/") || vendorRel.startsWith("panel-app/")) return `src/${vendorRel}`;
  if (["cache-hint-rules.js", "i18n.js", "metrics.js", "quota-plans.js", "refresh.js", "transcript.js"].includes(vendorRel)) {
    return `src/${vendorRel}`;
  }
  if (vendorRel.startsWith("rive/")) return vendorRel;
  if (vendorRel === "content.css") return vendorRel;
  return null;
}

const SUSPICIOUS_DIR_PATTERNS = [/wasm/i, /native/i, /binary/i, /vendor/i, /third[-_]?party/i];
const FORBIDDEN_SNIPPETS = [
  { label: "eval(", pattern: /\beval\s*\(/ },
  { label: "new Function(", pattern: /new\s+Function\s*\(/ },
  { label: "WebSocket", pattern: /\bWebSocket\s*\(/ },
  { label: "fetch(", pattern: /\bfetch\s*\(/ },
];

function scanRisk(content, lockKey) {
  const findings = [];
  const relPath = stripVendorPrefix(lockKey);
  const text = content.toString("utf8");
  const isJs = /\.(js|mjs|cjs)$/.test(relPath);
  for (const { label, pattern } of FORBIDDEN_SNIPPETS) {
    if (!pattern.test(text)) continue;
    if (relPath === "rive/rive.js" && (label === "fetch(" || label === "WebSocket")) {
      findings.push({ path: relPath, kind: "info", label: `${label}（Rive 官方运行时，已审计基线允许）` });
      continue;
    }
    findings.push({
      path: relPath,
      kind: isJs ? "blocking" : "warning",
      label,
    });
  }
  const urls = [...text.matchAll(/https?:\/\/[^\s"'`)\]]+/g)].map((m) => m[0]);
  findings.push({ path: relPath, kind: "info", label: `外联 URL ${urls.length} 个`, urls: [...new Set(urls)].slice(0, 20) });
  return findings;
}

/** 主流程。返回报告对象；processExit 非零由调用方按 status 决定。 */
export async function runSync(options) {
  options.originalRef = options.ref;
  const reader = makeUpstreamReader(options);
  const target = resolveUpstreamRef(options);
  try {
    return runSyncInner(options, reader, target);
  } finally {
    if (options.tempClone) rmSync(options.tempClone, { recursive: true, force: true });
  }
}

function runSyncInner(options, reader, target) {
  const lock = readLock();
  const report = {
    upstream: { repo: UPSTREAM_REPO },
    current: { tag: lock.upstream.tag, commit: lock.upstream.commit, files: Object.keys(lock.files).length },
    target,
    status: "ok",
    patches: {},
    audit: { changed: [], added: [], removed: [], licenseChanged: null, suspiciousModules: [], riskFindings: [], blocking: [] },
    writes: null,
  };
  if (target.sha === lock.upstream.commit) {
    report.status = "up_to_date";
    return report;
  }

  // 1) 提取纯净候选树
  const candidate = mkdtempSync(join(tmpdir(), "ekdp-monitor-sync-"));
  try {
    const vendored = Object.keys(lock.files);
    // v4 将面板和宠物共用的刷新计时器拆到 src/refresh.js。旧锁只补这项已审查的依赖。
    if (!vendored.includes("vendor/refresh.js") && reader.cat(target.sha, "src/refresh.js") != null) {
      vendored.push("vendor/refresh.js");
    }
    const blobs = new Map();
    for (const rawKey of vendored) {
      const lockKey = normalizeVendorKey(rawKey);
      const upstreamPath = vendorToUpstream(lockKey);
      if (!upstreamPath) throw new Error(`vendor.lock 里的文件无法映射到上游路径：${rawKey}`);
      const blob = reader.cat(target.sha, upstreamPath);
      if (blob == null) {
        report.audit.removed.push(lockKey);
        continue;
      }
      blobs.set(lockKey, blob);
      report.audit.changed.push({
        path: lockKey,
        changed: sha256(blob) !== lock.files[rawKey],
      });
    }
    report.audit.changed = report.audit.changed.filter((item) => item.changed).map((item) => item.path);

    // 上游是否新增了我们未 vendored 的可疑模块/资产（浅克隆/本地仓库都能 ls-tree）
    const lsTree = spawnSync("git", ["ls-tree", "-r", "--name-only", target.sha, "src/", "rive/"], {
      cwd: resolve(options.sourceDir),
      encoding: "utf8",
    });
    let targetUpstreamFiles = null;
    if (lsTree.status !== 0) {
      report.audit.blocking.push("无法枚举上游 src/ 与 rive/ 文件清单，需人工核对上游变更");
    } else {
      targetUpstreamFiles = lsTree.stdout.trim().split("\n").filter(Boolean);
      const vendoredUpstream = new Set(vendored.map(vendorToUpstream).filter(Boolean));
      // 与上一次锁定时的文件清单对比：新增文件即使没被 vendored 也要进报告，
      // 浅克隆没有历史 commit，唯一的可靠基线就是 lock 里留存的 upstreamFiles。
      const prevUpstreamFiles = new Set(Array.isArray(lock.upstreamFiles) ? lock.upstreamFiles : []);
      report.audit.added = targetUpstreamFiles.filter((path) => !prevUpstreamFiles.has(path));
      for (const path of report.audit.added) {
        if (vendoredUpstream.has(path)) continue;
        if (!SUSPICIOUS_DIR_PATTERNS.some((pattern) => pattern.test(path))) continue;
        report.audit.suspiciousModules.push(path);
        report.audit.blocking.push(`上游新增需人工核对的模块或资源：${path}`);
      }
    }

    // 2) 审计风险项：变更文件的内容扫描 + 许可变更
    for (const [lockKey, blob] of blobs) {
      if (!report.audit.changed.includes(lockKey)) continue;
      report.audit.riskFindings.push(...scanRisk(blob, lockKey));
    }
    const licenseBlob = reader.cat(target.sha, LICENSE_FILE);
    if (licenseBlob == null) {
      report.audit.licenseChanged = "missing";
      report.audit.blocking.push("上游 LICENSE 文件缺失");
    } else {
      const upstreamLicenseSha = sha256(licenseBlob);
      if (lock.upstream.licenseSha256) {
        // 纯上游 LICENSE 摘要是锁定的基线：本地的 plugins/monitor/LICENSE 带
        // 适配版权归属行，哈希天然不同，不能拿它当比对对象。
        if (upstreamLicenseSha !== lock.upstream.licenseSha256) {
          report.audit.licenseChanged = "content";
          report.audit.blocking.push("上游 LICENSE 内容与 vendor.lock 锁定的纯上游摘要不一致，需要人工核对许可条款");
        }
      } else {
        // 旧 lock 没有摘要：退回与当前发布副本比对，并在写回时补上锁定值
        const localLicense = readFileSync(join(monitorSrc, "..", "monitor", LICENSE_FILE));
        if (upstreamLicenseSha !== sha256(localLicense)) {
          report.audit.licenseChanged = "content";
          report.audit.blocking.push("上游 LICENSE 内容与当前发布副本不一致，需要人工核对许可条款");
        }
      }
    }
    for (const finding of report.audit.riskFindings) {
      if (finding.kind === "blocking") {
        report.audit.blocking.push(`${finding.path} 出现 ${finding.label}`);
      }
    }

    // 3) 试应用补丁：把候选文件写进 candidate/vendor，再逐个 git apply --check
    mkdirSync(join(candidate, "vendor"), { recursive: true });
    for (const [lockKey, blob] of blobs) {
      const out = join(candidate, lockKey);
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, blob);
    }
    const patchDir = join(monitorSrc, "patches");
    const patchNames = existsSync(patchDir)
      ? readdirSync(patchDir).filter((name) => name.endsWith(".patch")).sort()
      : [];
    if (patchNames.length) {
      spawnSync("git", ["init", "-q"], { cwd: candidate });
      spawnSync("git", ["add", "-A", "vendor"], { cwd: candidate });
      for (const name of patchNames) {
        const check = spawnSync("git", ["apply", "-p1", "--check", "--whitespace=nowarn", join(patchDir, name)], {
          cwd: candidate,
          encoding: "utf8",
        });
        if (check.status !== 0) {
          const detail = (check.stderr || check.stdout || "").trim();
          report.patches[name] = { status: "conflict", detail };
        } else {
          const applied = spawnSync("git", ["apply", "-p1", "--whitespace=nowarn", join(patchDir, name)], {
            cwd: candidate,
            encoding: "utf8",
          });
          report.patches[name] = { status: applied.status === 0 ? "applied" : "conflict", detail: applied.status === 0 ? "" : (applied.stderr || "").trim() };
        }
      }
    }
    const failedPatch = Object.entries(report.patches).find(([, info]) => info.status !== "applied");
    if (report.audit.blocking.length > 0) {
      // 审计阻断优先：供应链风险与补丁成败无关，都不允许自动写回
      report.status = "blocked_by_audit";
    } else if (failedPatch) {
      report.status = "needs_manual_adaptation";
    } else if (options.checkOnly) {
      report.status = "ready";
    } else {
      // 4) 写回：vendor/、vendor.lock、plugin.json、NOTICE、bundle
      for (const lockKey of report.audit.removed) {
        rmSync(join(monitorSrc, lockKey), { force: true });
      }
      for (const [lockKey, blob] of blobs) {
        const out = join(monitorSrc, lockKey);
        mkdirSync(dirname(out), { recursive: true });
        writeFileSync(out, blob);
      }
      const newFiles = {};
      for (const [lockKey, blob] of blobs) newFiles[lockKey] = sha256(blob);
      // 补丁清单随锁重建：从本地 patches/ 目录的实际文件重算 SHA-256。
      // 补丁是本地已提交、已审查的适配层，上游同步永不生成、改写或接纳新补丁；
      // 重算只保证下一次构建的 verifyPatches 不会因缺清单而静默跳过哈希校验。
      const patches = patchNames.map((name) => ({
        file: name,
        sha256: sha256(readFileSync(join(patchDir, name))),
      }));
      // 与旧清单的差异只进报告：补丁漂移是正常的人工适配演进（补丁编辑后
      // 重算哈希），新增补丁文件必须经正常提交审查，这里不接纳也不阻断。
      if (Array.isArray(lock.patches)) {
        const previous = new Map(lock.patches.map((entry) => [entry.file, entry.sha256]));
        const drift = [];
        for (const entry of patches) {
          if (previous.get(entry.file) !== entry.sha256) drift.push(entry.file);
        }
        for (const file of previous.keys()) {
          if (!patches.some((entry) => entry.file === file)) drift.push(file);
        }
        if (drift.length) report.audit.patchDrift = drift;
      }
      const licenseAfter = reader.cat(target.sha, LICENSE_FILE);
      const newLock = {
        upstream: {
          repo: UPSTREAM_REPO,
          tag: target.tag,
          commit: target.sha,
          license: lock.upstream.license,
          // 纯上游 LICENSE 的摘要锁定：本地发布副本带适配版权行，哈希不同是预期
          licenseSha256: licenseAfter != null ? sha256(licenseAfter) : null,
        },
        // 目标 commit 的 src/ 与 rive/ 文件清单：下一次同步据此精确算出新增文件
        upstreamFiles: targetUpstreamFiles ?? (Array.isArray(lock.upstreamFiles) ? lock.upstreamFiles : []),
        patches,
        vendoredAt: new Date().toISOString().slice(0, 10),
        files: newFiles,
      };
      writeFileSync(join(monitorSrc, "vendor.lock"), JSON.stringify(newLock, null, 2) + "\n");
      const manifestPath = join(monitorSrc, "..", "monitor", "plugin.json");
      const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
      if (options.bumpVersion) {
        const [maj, min, patch] = String(manifest.version).split(".").map(Number);
        manifest.version = `${maj}.${min}.${patch + 1}`;
      }
      // plugin.json 的 upstream 走 DisallowUnknownFields 严格解析：不能加
      // tag 等额外字段，tag 只记录在 vendor.lock 与 NOTICE（bundle.mjs 生成）里
      manifest.upstream = { repo: UPSTREAM_REPO, commit: target.sha, license: lock.upstream.license };
      writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
      report.status = "synced";
      const bundleScript = join(monitorSrc, "build", "bundle.mjs");
      if (!existsSync(bundleScript)) {
        // 沙箱/单测环境没有完整构建管线：写回本身已验证，打包留给真实项目
        report.writes = { vendorFiles: blobs.size, lockUpdated: true, bundleExit: "skipped" };
        return report;
      }
      const bundle = spawnSync("node", [bundleScript], { cwd: repoRoot, encoding: "utf8" });
      report.writes = {
        vendorFiles: blobs.size,
        lockUpdated: true,
        bundleExit: bundle.status,
        bundleOutput: (bundle.stdout || bundle.stderr || "").trim().split("\n").slice(-6),
      };
      if (bundle.status !== 0) {
        report.status = "bundle_check_failed";
        return report;
      }
      const verify = spawnSync("node", [join(monitorSrc, "build", "bundle.mjs"), "--check"], { cwd: repoRoot, encoding: "utf8" });
      if (verify.status !== 0) {
        report.status = "bundle_check_failed";
        report.writes.bundleCheck = (verify.stderr || verify.stdout || "").trim().split("\n").slice(-6);
      }
    }
    return report;
  } finally {
    rmSync(candidate, { recursive: true, force: true });
  }
}

function renderMarkdown(report) {
  const lines = [];
  lines.push(`# Monitor 上游同步报告`);
  lines.push("");
  lines.push(`- 上游仓库：${report.upstream.repo}`);
  lines.push(`- 当前基线：${report.current.tag ?? "?"} @ ${report.current.commit.slice(0, 12)}`);
  lines.push(`- 目标：${report.target ? `${report.target.tag ?? report.target.ref} @ ${report.target.sha.slice(0, 12)}` : "?"}`);
  lines.push(`- 状态：**${report.status}**`);
  lines.push("");
  if (report.audit.changed.length) {
    lines.push(`## 变更的 vendored 文件（${report.audit.changed.length}）`);
    for (const path of report.audit.changed) lines.push(`- \`${path}\``);
    lines.push("");
  }
  if (report.audit.added.length) {
    lines.push(`## 上游新增文件（${report.audit.added.length}）`);
    for (const path of report.audit.added) lines.push(`- \`${path}\``);
    lines.push("");
  }
  if (report.audit.removed.length) {
    lines.push(`## 上游已删除（${report.audit.removed.length}）`);
    for (const path of report.audit.removed) lines.push(`- \`${path}\``);
    lines.push("");
  }
  if (report.audit.suspiciousModules.length) {
    lines.push(`## 可疑新增模块（${report.audit.suspiciousModules.length}）`);
    for (const path of report.audit.suspiciousModules) lines.push(`- \`${path}\``);
    lines.push("");
  }
  if (report.audit.blocking.length) {
    lines.push(`## 阻断项`);
    for (const item of report.audit.blocking) lines.push(`- ${item}`);
    lines.push("");
  }
  if (report.audit.riskFindings.length) {
    lines.push(`## 风险扫描`);
    for (const finding of report.audit.riskFindings) {
      lines.push(`- ${finding.kind === "blocking" ? "⛔" : finding.kind === "warning" ? "⚠️" : "ℹ️"} \`${finding.path}\`：${finding.label}`);
      // 具体外联地址直接列出，人工核对时不用再翻上游源码
      if (Array.isArray(finding.urls) && finding.urls.length) {
        for (const url of finding.urls) lines.push(`  - ${url}`);
      }
    }
    lines.push("");
  }
  const patchEntries = Object.entries(report.patches);
  if (patchEntries.length) {
    lines.push(`## 补丁试应用`);
    for (const [name, info] of patchEntries) {
      lines.push(`- ${info.status === "applied" ? "✅" : "❌"} \`${name}\`${info.detail ? ` — ${info.detail.split("\n")[0]}` : ""}`);
    }
    lines.push("");
  }
  if (report.audit.patchDrift?.length) {
    lines.push(`## 补丁清单漂移（哈希已按本地现状重算进 lock）`);
    for (const name of report.audit.patchDrift) lines.push(`- \`${name}\``);
    lines.push("");
  }
  if (report.writes) {
    lines.push(`## 写回与打包`);
    lines.push(`- vendor 文件：${report.writes.vendorFiles}`);
    lines.push(`- bundle 退出码：${report.writes.bundleExit}`);
    if (report.writes.bundleCheck) lines.push(`- bundle --check 失败：${JSON.stringify(report.writes.bundleCheck)}`);
    lines.push("");
  }
  return lines.join("\n");
}

export function renderReport(report, format) {
  if (format === "md") return renderMarkdown(report);
  return JSON.stringify(report, null, 2);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) {
      console.log("Usage: node scripts/sync-monitor-upstream.mjs [--ref <tag|sha>] [--tag <release-tag>] [--source-dir <dir>] [--check-only] [--bump-version] [--report-json <file>] [--report-md <file>] [--project-root <dir>]");
      process.exit(0);
    }
    const report = await runSync(options);
    if (options.reportJson) writeFileSync(resolve(options.reportJson), renderReport(report, "json") + "\n");
    if (options.reportMd) writeFileSync(resolve(options.reportMd), renderReport(report, "md") + "\n");
    console.log(renderReport(report, options.reportMd ? "md" : "json"));
    const exitCodes = {
      up_to_date: 0,
      ok: 0,
      ready: 0,
      synced: 0,
      needs_manual_adaptation: 3,
      blocked_by_audit: 4,
      bundle_check_failed: 5,
    };
    process.exit(exitCodes[report.status] ?? 1);
  } catch (error) {
    console.error(`sync-monitor-upstream: ${error?.message || error}`);
    process.exit(2);
  }
}

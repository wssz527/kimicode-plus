import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { assetLimit, assertSelfContained, loadEsbuild, verifyOutputs, writeOutputs } from "./cli.mjs";

const pluginDir = resolve(dirname(fileURLToPath(import.meta.url)), "../monitor");

const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");

function readLock(sourceDir) {
  const lock = JSON.parse(readFileSync(join(sourceDir, "vendor.lock"), "utf8"));
  if (lock?.upstream?.commit == null || typeof lock.files !== "object" || lock.files === null) {
    throw new Error("vendor.lock 缺少 upstream.commit 或 files 清单");
  }
  return lock;
}

function listVendorFiles(root, sourceDir) {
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

function verifyVendor(lock, sourceDir) {
  const expected = Object.keys(lock.files).sort();
  const actual = listVendorFiles(join(sourceDir, "vendor"))
    .map((path) => path.slice(sourceDir.length + 1).replaceAll("\\", "/"))
    .sort();
  const missing = expected.filter((rel) => !actual.includes(rel));
  const extra = actual.filter((rel) => !expected.includes(rel));
  if (missing.length || extra.length) {
    throw new Error(
      `vendor/ 文件清单与 vendor.lock 不符。缺少：${missing.join(", ") || "无"}；多出：${extra.join(", ") || "无"}`
    );
  }
  for (const rel of expected) {
    const contents = readFileSync(join(sourceDir, rel));
    const digest = sha256(contents);
    if (digest !== lock.files[rel]) {
      const crlfCount = contents.toString("utf8").split("\r\n").length - 1;
      throw new Error(`vendor/${rel} 与 vendor.lock 的 SHA-256 不符：实际 ${digest}，期望 ${lock.files[rel]}，CRLF ${crlfCount} 处；vendor/ 必须保持纯净上游，桌面适配请写入 patches/ 或 src/`);
    }
  }
}

function verifyPatches(lock, sourceDir) {
  // vendor.lock 声明 patches 清单后，补丁就是 vendor 之上唯一允许的适配层：
  // 目录与清单一一对应、逐补丁锁哈希，同一 lock 到处构建出同一产物。
  // 旧 lock 尚未登记补丁清单时跳过，保持既有构建可用。
  const listed = lock.patches;
  if (listed === undefined) return;
  if (!Array.isArray(listed)) {
    throw new Error("vendor.lock 的 patches 必须是清单数组：补丁必须一并锁哈希");
  }
  const actual = readdirSync(join(sourceDir, "patches"))
    .filter((name) => name.endsWith(".patch"))
    .sort();
  const listedNames = listed.map((entry) => entry.file).sort();
  const missing = listedNames.filter((name) => !actual.includes(name));
  const extra = actual.filter((name) => !listedNames.includes(name));
  if (missing.length || extra.length) {
    throw new Error(
      `patches/ 目录与 vendor.lock 的补丁清单不符。缺少：${missing.join(", ") || "无"}；多出：${extra.join(", ") || "无"}`
    );
  }
  for (const { file, sha256: expected } of listed) {
    const digest = sha256(readFileSync(join(sourceDir, "patches", file)));
    if (digest !== expected) {
      throw new Error(`patches/${file} 与 vendor.lock 的 SHA-256 不符：实际 ${digest}，期望 ${expected}；改动补丁请同步更新 vendor.lock`);
    }
  }
}

function buildCandidateTree(sourceDir) {
  const workDir = mkdtempSync(join(tmpdir(), "ekdp-monitor-bundle-"));
  try {
    cpSync(join(sourceDir, "vendor"), join(workDir, "vendor"), { recursive: true });
    cpSync(join(sourceDir, "src"), join(workDir, "src"), { recursive: true });
    const patches = readdirSync(join(sourceDir, "patches"))
      .filter((name) => name.endsWith(".patch"))
      .sort();
    for (const name of patches) {
      const applyGit = (args) =>
        spawnSync("git", ["-c", "core.autocrlf=false", "-c", "core.eol=lf", "apply", "-p1", "--whitespace=nowarn", ...args, join(sourceDir, "patches", name)], {
          cwd: workDir,
          encoding: "utf8",
          // 候选树可能落在某个 git 仓库内（如仓库内 TMPDIR）：仓库子目录里的
          // git apply 会按仓库相对路径静默跳过 cwd 前缀之外的补丁并 exit 0。
          // 用 GIT_CEILING_DIRECTORIES 封顶目录发现，强制按普通目录语义应用。
          // 显式关闭 core.autocrlf 并锁定 core.eol=lf，防止 Windows 上 git apply
          // 把 rive.js / content.css 重写成 CRLF 导致产物与校验失配。
          env: { ...process.env, GIT_CEILING_DIRECTORIES: dirname(workDir) }
        });
      const applied = applyGit([]);
      if (applied.status !== 0) {
        throw new Error(`补丁 ${name} 应用失败：${(applied.stderr || applied.stdout || "").trim()}`);
      }
      // exit 0 不代表补丁生效：反向 --check 断言补丁后像确实在候选树里，
      // 任何静默跳过/半途失败在这里立即报错，而不是等 esbuild 缺导出才暴露。
      const reverse = applyGit(["--check", "-R"]);
      if (reverse.status !== 0) {
        throw new Error(
          `补丁 ${name} 未实际生效（git apply 报告成功但候选树不包含补丁后像）：${(reverse.stderr || reverse.stdout || "").trim()}`
        );
      }
    }
    return { workDir, patches };
  } catch (error) {
    rmSync(workDir, { recursive: true, force: true });
    throw error;
  }
}

export async function runMonitor({ sourceDir, check }) {
  const here = join(sourceDir, "build");
  const lock = readLock(sourceDir);
  verifyVendor(lock, sourceDir);
  verifyPatches(lock, sourceDir);
  const build = await loadEsbuild();
  const { workDir, patches } = buildCandidateTree(sourceDir);
  try {
    const readText = (relative) => readFileSync(join(workDir, relative), "utf8");

    const riveSource = readText("vendor/rive/rive.js").replace(/\n\/\/# sourceMappingURL=.*\s*$/, "\n");
    const riveWrapped = riveSource.replace(/\}\)\(this, \(\) => \{/, "})(__riveRoot, () => {");
    if (riveWrapped === riveSource) throw new Error("rive.js UMD root differs from vendor.lock baseline");

    const contentCSSRaw = readText("vendor/content.css");
    const sections = contentCSSRaw.split(/(?=^\/\* ===== )/m);
    const isBrowserOnly = (section) => /(^|[\s,])\.kbm-|codex-roam-pet/.test(section);
    const contentCSS = sections.filter((section) => !isBrowserOnly(section)).join("");
    if (/\bkbm-|codex-roam-pet/.test(contentCSS)) {
      throw new Error("裁剪后仍残留 kbm-/codex-roam-pet 选择器：段落切分与上游结构不符，请人工核对 content.css");
    }
    const sidebarCss = readText("src/styles/sidebar.css");
    const tidyBefore = (contentCSSRaw.match(/html\.ksb-sidebar-tidy/g) || []).length;
    const tidyAfter = (contentCSS.match(/html\.ksb-sidebar-tidy/g) || []).length;
    if (tidyBefore === 0) {
      // 侧栏整理已移交宿主共享总线（补丁移除 vendor 规则、src 移除自带样式）：
      // 流水线内容已无 tidy 规则时拒绝回流——漏删说明补丁没套上或上游挪了规则位置。
      if (/ksb-sidebar-tidy/.test(contentCSS + sidebarCss)) {
        throw new Error("产物 CSS 仍包含 ksb-sidebar-tidy 规则：侧栏整理已移交宿主共享总线，请核对补丁是否完整移除");
      }
    } else if (tidyAfter !== tidyBefore) {
      throw new Error(`侧栏整理规则裁剪前后不一致（${tidyBefore} -> ${tidyAfter}）：段落切分误伤规则块`);
    }

    const define = {
      MONITOR_CSS: JSON.stringify(contentCSS + sidebarCss),
      MONITOR_SETTINGS_CSS: JSON.stringify(readText("src/styles/settings.css"))
    };

    const targets = [
      { entry: "src/main.js", outfile: "renderer.js", banner: "" },
      { entry: "src/settings.js", outfile: "settings.js", banner: "" }
    ];
    const outputs = new Map();
    for (const target of targets) {
      const result = await build({
        entryPoints: [join(workDir, target.entry)],
        outfile: join(pluginDir, target.outfile),
        bundle: true,
        write: false,
        format: "esm",
        platform: "browser",
        target: ["chrome110", "safari16"],
        treeShaking: true,
        minify: true,
        legalComments: "inline",
        charset: "utf8",
        define,
        banner: {
          js: `/* KimiCode+ Monitor · 结构源自 bfjnbvf/kimi-code-monitor (MIT)，见同目录 LICENSE */\n${target.banner}`
        },
        plugins: [
          {
            name: "vendor-private-storage",
            setup(builder) {
              builder.onLoad({ filter: /(?:i18n|accumulate|widget-structure|pet-panel)\.js$/ }, (args) => {
                if (!/[\\/]vendor[\\/]/.test(args.path.replaceAll("\\", "/"))) return;
                const source = readFileSync(args.path, "utf8").replace(/\bglobalThis\.localStorage\b/g, "localStorage");
                return {
                  contents: `import { monitorChrome as chrome, monitorLocalStorage as localStorage } from ${JSON.stringify(join(workDir, "src", "host.js"))};\n${source}`,
                  loader: "js"
                };
              });
            }
          },
          {
            name: "vendor-pet-stub",
            setup(builder) {
              builder.onResolve({ filter: /\/pet\/sprites\.js$/ }, () => ({
                path: join(sourceDir, "src", "pet-sprites-stub.js")
              }));
            }
          }
        ],
        logLevel: "warning"
      });
      assertSelfContained(result, target.outfile);
      const contents = Buffer.from(result.outputFiles[0].contents);
      if (contents.length > assetLimit) {
        throw new Error(`${target.outfile} 有 ${contents.length} 字节，超过宿主上限 ${assetLimit}`);
      }
      outputs.set(target.outfile, contents);
      console.log(`${target.outfile.padEnd(14)} ${(contents.length / 1024).toFixed(1)} KiB`);
    }

    // Emit minified lazy-loadable Rive runtime + raw binary WASM/RIV under assets/rive/
    // instead of inlining ~1.6 MiB into renderer.js.
    const riveEntryPath = join(workDir, "rive-esm-entry.js");
    writeFileSync(
      riveEntryPath,
      `const __riveRoot = {};\n((module, exports, define) => {\n${riveWrapped}\n})(undefined, undefined, undefined);\nexport const rive = __riveRoot.rive;\n`,
      "utf8"
    );
    const riveResult = await build({
      entryPoints: [riveEntryPath],
      outfile: join(pluginDir, "assets/rive/rive.js"),
      bundle: true,
      write: false,
      format: "esm",
      platform: "browser",
      target: ["chrome110", "safari16"],
      minify: true,
      legalComments: "inline",
      charset: "utf8",
      banner: {
        js: "/* Rive runtime (MIT) — see ../../LICENSE */\n"
      },
      logLevel: "warning"
    });
    assertSelfContained(riveResult, "assets/rive/rive.js");
    const riveContents = Buffer.from(riveResult.outputFiles[0].contents);
    if (riveContents.length > assetLimit) {
      throw new Error(`assets/rive/rive.js 有 ${riveContents.length} 字节，超过宿主上限 ${assetLimit}`);
    }
    outputs.set("assets/rive/rive.js", riveContents);
    outputs.set("assets/rive/rive.wasm", readFileSync(join(workDir, "vendor/rive/rive.wasm")));
    outputs.set("assets/rive/kimi_avatar_web-PnsTWI-X.riv", readFileSync(join(workDir, "vendor/rive/kimi_avatar_web-PnsTWI-X.riv")));
    console.log(`${"assets/rive/rive.js".padEnd(22)} ${(riveContents.length / 1024).toFixed(1)} KiB`);

    const tagLabel = lock.upstream.tag || lock.upstream.commit.slice(0, 12);
    const notice = `KimiCode+ Monitor
=================

界面结构、样式、交互与中文文案移植自 bfjnbvf/kimi-code-monitor
(tag ${tagLabel}, commit ${lock.upstream.commit}, MIT License)。
上游版权声明见同目录的 LICENSE。

Rive 运行时（rive.js / rive.wasm）与形象资源
kimi_avatar_web-PnsTWI-X.riv 沿用上游的分发方式；素材为 Kimi 官方形象，
来源与上游相同。

余额数据层的读取模型移植自用户自有项目 Kimi Work+（internal/quota/），
端点、解析规则与测试数据见 internal/quota/ 的源码。
`;
    outputs.set("NOTICE", Buffer.from(notice));
    publishOutputs(outputs, check, here);
    if (!check) {
      console.log(`NOTICE 已更新（上游 ${tagLabel} @ ${lock.upstream.commit.slice(0, 12)}）`);
      console.log(`补丁：${patches.join(", ") || "无"}`);
    }
    return [...outputs].map(([filename, contents]) => ({ filename, contents, outfile: join(pluginDir, filename) }));
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

function publishOutputs(outputs, check, here) {
  const entries = [...outputs].map(([filename, contents]) => ({
    filename,
    contents,
    outfile: join(pluginDir, filename),
  }));
  if (check) {
    verifyOutputs(entries);
    return;
  }
  const staging = mkdtempSync(join(here, ".output-"));
  try {
    writeOutputs(entries.map(({ outfile, contents }) => ({ outfile, contents })), staging);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

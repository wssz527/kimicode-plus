#!/usr/bin/env node
/**
 * 把 plugins/monitor 打成单文件 renderer.js / settings.js。
 *
 * 宿主的插件 loader 用 blob URL import 入口（web/src/plugin-runtime/loader.ts），
 * 模块内不能有相对 import；/assets 也只下发 manifest 点名的文件
 * （internal/plugins/manager.go）。所以面板的全部依赖必须在构建期合进一个文件：
 * - vendor/ 下的上游 ES 模块由 esbuild 打包进同一作用域；
 * - content.css 作为字符串常量（装配时注入 <style>）；
 * - rive.wasm 与 .riv 转 data URL（宿主 CSP 允许 data:，且不依赖扩展资源目录）；
 * - rive.js 是 UMD 包，绑定到 bundle 私有对象，由 pet-panel 读取。
 *
 * vendor/ 保持纯净上游（基线见 vendor.lock），桌面适配只存在于两处，都在
 * 构建期套用、不回写仓库：
 * - patches/*.patch 在临时目录里对 vendor/ 副本 git apply；
 * - src/styles/sidebar.css 拼接在裁剪后的 content.css 之后。
 *
 * 产物上限 8 MiB（internal/plugins/manager.go 的 assetLimit），超出直接失败。
 */

import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

const here = dirname(fileURLToPath(import.meta.url));
const sourceDir = resolve(here, "..");
// 发布目录：宿主只 embed plugins/monitor/，源码与 vendor 不进二进制
const pluginDir = resolve(sourceDir, "..", "monitor");
const repoRoot = resolve(sourceDir, "..", "..");
const assetLimit = 8 << 20;
const check = process.argv.includes("--check");

const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");

/** vendor.lock：上游基线 + vendor/ 全文件清单。 */
function readLock() {
  const lock = JSON.parse(readFileSync(join(sourceDir, "vendor.lock"), "utf8"));
  if (lock?.upstream?.commit == null || typeof lock.files !== "object" || lock.files === null) {
    throw new Error("vendor.lock 缺少 upstream.commit 或 files 清单");
  }
  return lock;
}

function listVendorFiles(root) {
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

/** 构建前校验 vendor/ 未被手工篡改：文件集合与逐字节哈希都要对上。 */
function verifyVendor(lock) {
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

/** 临时候选树：vendor/ + src/ 副本 + patches 逐个干净应用。调用方负责清理。 */
function buildCandidateTree() {
  const workDir = mkdtempSync(join(tmpdir(), "ekdp-monitor-bundle-"));
  try {
    cpSync(join(sourceDir, "vendor"), join(workDir, "vendor"), { recursive: true });
    cpSync(join(sourceDir, "src"), join(workDir, "src"), { recursive: true });
    const patches = readdirSync(join(sourceDir, "patches"))
      .filter((name) => name.endsWith(".patch"))
      .sort();
    for (const name of patches) {
      const applied = spawnSync("git", ["apply", "-p1", "--whitespace=nowarn", join(sourceDir, "patches", name)], {
        cwd: workDir,
        encoding: "utf8"
      });
      if (applied.status !== 0) {
        throw new Error(`补丁 ${name} 应用失败：${(applied.stderr || applied.stdout || "").trim()}`);
      }
    }
    return { workDir, patches };
  } catch (error) {
    rmSync(workDir, { recursive: true, force: true });
    throw error;
  }
}

async function main() {
  const lock = readLock();
  verifyVendor(lock);

  // esbuild 已经随 web/ 的 devDependencies 装好（vite 的依赖），这里复用同一份，
  // 不再为插件构建引入第二个打包器版本。找不到时明确报错，不静默跳过。
  const esbuildEntry = join(repoRoot, "web", "node_modules", "esbuild", "lib", "main.js");
  let build;
  try {
    ({ build } = await import(pathToFileURL(esbuildEntry).href));
  } catch (error) {
    throw new Error(
      `找不到 esbuild（期望 ${esbuildEntry}）。先在 web/ 下运行 npm ci 再构建插件。原始错误：${error?.message || error}`
    );
  }

  const { workDir, patches } = buildCandidateTree();
  try {
    const readText = (relative) => readFileSync(join(workDir, relative), "utf8");
    const dataURL = (relative, mime) =>
      `data:${mime};base64,${readFileSync(join(workDir, relative)).toString("base64")}`;

    // rive.js 的 webpack 包装用 `this` 当全局对象；末尾的 sourceMappingURL 指向
    // 未随包分发的 .map，留着只会在控制台报 404。
    const riveSource = readText("vendor/rive/rive.js").replace(/\n\/\/# sourceMappingURL=.*\s*$/, "\n");

    const assets = {
      "rive/rive.wasm": dataURL("vendor/rive/rive.wasm", "application/wasm"),
      "rive/kimi_avatar_web-PnsTWI-X.riv": dataURL("vendor/rive/kimi_avatar_web-PnsTWI-X.riv", "application/octet-stream")
    };

    // 上游 content.css 同时服务网页版：书签面板（content/bookmarks.js）与 Codex
    // 漫游宠物（pet/pet-sprites.js）都只在浏览器里注入，桌面面板既没有对应 DOM
    // 也没有对应模块。按段落标题分块，凡出现浏览器专属选择器（.kbm- 前缀或
    // codex-roam-pet）的整段裁掉；段落标题改名不影响裁剪，兜底检查在拼接后兜住。
    const contentCSSRaw = readText("vendor/content.css");
    const sections = contentCSSRaw.split(/(?=^\/\* ===== )/m);
    const isBrowserOnly = (section) => /(^|[\s,])\.kbm-|codex-roam-pet/.test(section);
    const contentCSS =
      sections.filter((section) => !isBrowserOnly(section)).join("");
    if (/\bkbm-|codex-roam-pet/.test(contentCSS)) {
      throw new Error("裁剪后仍残留 kbm-/codex-roam-pet 选择器：段落切分与上游结构不符，请人工核对 content.css");
    }
    // 侧栏整理规则必须存活：它们和面板一起决定桌面侧栏的外观。
    // 数量不写死——只要求裁剪一条不少（段落被误切会立刻体现为数量下降）。
    const tidyBefore = (contentCSSRaw.match(/html\.ksb-sidebar-tidy/g) || []).length;
    const tidyAfter = (contentCSS.match(/html\.ksb-sidebar-tidy/g) || []).length;
    if (!(tidyAfter > 0 && tidyAfter === tidyBefore)) {
      throw new Error(`侧栏整理规则裁剪前后不一致（${tidyBefore} -> ${tidyAfter}）：段落切分误伤规则块`);
    }

    const define = {
      MONITOR_CSS: JSON.stringify(contentCSS + readText("src/styles/sidebar.css")),
      MONITOR_SETTINGS_CSS: JSON.stringify(readText("src/styles/settings.css")),
      MONITOR_ASSETS: JSON.stringify(assets)
    };

    // Rive UMD draws from a module-local root. Legacy embedding surfaces also look up
    // the runtime globally when they provide no browser extension namespace.
    const riveRuntime = riveSource.replace(/\}\)\(this, \(\) => \{/, "})(monitorRiveRoot, () => {");
    if (riveRuntime === riveSource) throw new Error("rive.js UMD root differs from vendor.lock baseline");
    const riveBanner = `/* Rive runtime (MIT) — see ../LICENSE */
const monitorRiveRoot = {};
${riveRuntime}
const monitorLegacyRive = !("chrome" in globalThis);
const monitorOwnsRive = monitorLegacyRive && !("rive" in globalThis);
if (monitorOwnsRive) Object.defineProperty(globalThis, "rive", { value: monitorRiveRoot.rive, configurable: true, writable: true });
function getMonitorRive() { return (monitorLegacyRive && globalThis.rive) || monitorRiveRoot.rive; }
function releaseMonitorRive() {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "rive");
  if (monitorOwnsRive && descriptor?.value === monitorRiveRoot.rive && descriptor.configurable) delete globalThis.rive;
}
`;

    const targets = [
      { entry: "src/main.js", outfile: "renderer.js", banner: riveBanner },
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
              // 上游 pet-panel.js 引用浏览器独有的 page-level 桌宠素材模块
              builder.onResolve({ filter: /\/pet\/sprites\.js$/ }, () => ({
                path: join(sourceDir, "src", "pet-sprites-stub.js")
              }));
            }
          }
        ],
        logLevel: "warning"
      });
      const contents = Buffer.from(result.outputFiles[0].contents);
      const size = contents.length;
      if (size > assetLimit) {
        throw new Error(`${target.outfile} 有 ${size} 字节，超过宿主上限 ${assetLimit}`);
      }
      outputs.set(target.outfile, contents);
      console.log(`${target.outfile.padEnd(14)} ${(size / 1024).toFixed(1)} KiB`);
    }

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
    publishOutputs(outputs);
    if (!check) {
      console.log(`NOTICE 已更新（上游 ${tagLabel} @ ${lock.upstream.commit.slice(0, 12)}）`);
      console.log(`补丁：${patches.join(", ") || "无"}`);
    }
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

function publishOutputs(outputs) {
  if (check) {
    for (const [filename, contents] of outputs) {
      if (!readFileSync(join(pluginDir, filename)).equals(contents)) {
        throw new Error(`${filename} 与源码构建结果不一致。请运行 node plugins/monitor-src/build/bundle.mjs`);
      }
    }
    return;
  }
  const staging = mkdtempSync(join(here, ".output-"));
  try {
    for (const [filename, contents] of outputs) writeFileSync(join(staging, filename), contents, { flag: "wx" });
    for (const filename of outputs.keys()) renameSync(join(staging, filename), join(pluginDir, filename));
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

await main();

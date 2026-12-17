import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { commonBanner, commonBuild, plugins } from "./config.mjs";

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const assetLimit = 8 * 1024 * 1024;

export async function loadEsbuild() {
  const entry = join(repoRoot, "web/node_modules/esbuild/lib/main.js");
  try {
    const { build } = await import(pathToFileURL(entry).href);
    return build;
  } catch (error) {
    throw new Error("构建插件前请在 web/ 安装现有依赖（npm ci）。", { cause: error });
  }
}

export function assertSelfContained(result, filename) {
  if (result.outputFiles.length !== 1) {
    throw new Error(`${filename} 必须是自包含的单个 ESM 文件。`);
  }
  if (result.metafile) {
    if (Object.values(result.metafile.outputs).some((output) => output.imports.length !== 0)) {
      throw new Error(`${filename} 必须是自包含的单个 ESM 文件。`);
    }
    return;
  }
  if (/^\s*(?:import\s|export\s[^;]*?\sfrom\s)/m.test(result.outputFiles[0].text)) {
    throw new Error(`${filename} 必须是自包含的单个 ESM 文件。`);
  }
}

export function plannerOutput(text) {
  // Keep the source forms checked by older host and core regression tests.
  return text
    .replace(/^async function activate\(ctx\)/m, "export async function activate(ctx)")
    .replace(/^  activate,\n/m, "")
    .replace(
      'const windowHost = supported("window.popout") ? ctx.window : void 0;',
      'const windowHost = supported("window.popout") ? ctx.window : undefined;',
    );
}

export function schedulerOutput(text) {
  const activateDecl = "\nasync function activate(";
  const exportActivateLine = "  activate,\n";
  if (!text.includes(activateDecl) || !text.includes(exportActivateLine)) {
    throw new Error("未在构建产物中找到预期的 activate 导出声明。");
  }
  return text.replace(activateDecl, "\nexport async function activate(").replace(exportActivateLine, "");
}

export function publishAtomically(outfile, contents, stagingDir) {
  mkdirSync(dirname(outfile), { recursive: true });
  const temporary = join(stagingDir, `.${basename(outfile)}-${randomUUID()}.tmp`);
  try {
    writeFileSync(temporary, contents, { flag: "wx" });
    renameSync(temporary, outfile);
  } finally {
    rmSync(temporary, { force: true });
  }
}

export function verifyOutputs(outputs) {
  for (const { outfile, contents } of outputs) {
    if (!readFileSync(outfile).equals(contents)) throw new Error(`${outfile} 与构建结果不一致。`);
  }
}

export function writeOutputs(outputs, stagingDir) {
  for (const { outfile, contents } of outputs) publishAtomically(outfile, contents, stagingDir);
}

export async function buildDeclaredPlugin(name, { check = false } = {}) {
  const config = plugins[name];
  if (!config) throw new Error(`未找到 ${name} 的插件构建配置。`);
  const sourceDir = join(repoRoot, "plugins", `${name}-src`);
  const build = await loadEsbuild();
  const staged = [];
  for (const target of config.outputs) {
    const outfile = join(repoRoot, "plugins", name, target.outfile);
    const result = await build({
      ...commonBuild,
      absWorkingDir: repoRoot,
      entryPoints: [join(sourceDir, target.entry)],
      outfile,
      banner: { js: target.banner ?? commonBanner(name) },
      ...(target.legalComments === undefined ? {} : { legalComments: target.legalComments }),
    });
    assertSelfContained(result, `${name}/${target.outfile}`);
    let text = result.outputFiles[0].text;
    if (config.transform === "planner") text = plannerOutput(text);
    if (config.transform === "scheduler") text = schedulerOutput(text);
    const contents = Buffer.from(text);
    if (contents.length > assetLimit) throw new Error(`插件入口 ${name}/${target.outfile} 超过 8 MiB。`);
    staged.push({ outfile, contents });
  }
  if (check) verifyOutputs(staged);
  else writeOutputs(staged, join(sourceDir, "build"));
  for (const { outfile, contents } of staged) {
    console.log(`${name}/${basename(outfile)} · ${contents.length} bytes${check ? " · verified" : ""}`);
  }
  return staged;
}

export async function runCLI(args) {
  const unsupported = args.filter((arg) => arg !== "--check");
  if (unsupported.length) throw new Error(`Usage: node plugins/<name>-src/build/bundle.mjs [--check]（不支持的参数：${unsupported.join(" ")}）`);
  const check = args.includes("--check");
  const sourceDir = resolve(dirname(process.argv[1]), "..");
  const name = basename(sourceDir).replace(/-src$/, "");
  const config = plugins[name];
  if (!config) throw new Error(`未找到 ${name} 的插件构建配置。`);
  if (config.prepare === "monitor") {
    const { runMonitor } = await import("./monitor.mjs");
    return runMonitor({ sourceDir, check });
  }
  return buildDeclaredPlugin(name, { check });
}

import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";

const source = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repo = resolve(source, "../..");
const name = "planner";
const destination = join(repo, "plugins", name, "renderer.js");
const esbuild = join(repo, "web/node_modules/esbuild/lib/main.js");
const { build } = await import(pathToFileURL(esbuild).href).catch(error => {
  throw new Error("构建插件前请在 web/ 安装现有依赖（npm ci）。", { cause: error });
});
const result = await build({
  absWorkingDir: repo,
  entryPoints: [join(source, "src/entry/renderer.js")],
  outfile: destination,
  bundle: true,
  format: "esm",
  platform: "browser",
  target: ["chrome110", "safari16"],
  charset: "utf8",
  legalComments: "inline",

  minify: false,
  loader: { ".css": "text" },
  metafile: true,
  write: false,
  banner: { js: `/* 由 plugins/${name}-src/build/bundle.mjs 生成 */` },
});
if (result.outputFiles.length !== 1 || Object.values(result.metafile.outputs).some(output => output.imports.length)) {
  throw new Error("插件入口必须是自包含的单个 ESM 文件。");
}
// Keep the source forms checked by older host and core regression tests.
const code = result.outputFiles[0].text
  .replace(/^async function activate\(ctx\)/m, "export async function activate(ctx)")
  .replace(/^  activate,\n/m, "")
  .replace(
    'const windowHost = supported("window.popout") ? ctx.window : void 0;',
    'const windowHost = supported("window.popout") ? ctx.window : undefined;',
  );
const bytes = Buffer.from(code);
if (bytes.length > 8 * 1024 * 1024) throw new Error("插件入口超过 8 MiB。");
if (process.argv.includes("--check")) {
  if (!readFileSync(destination).equals(bytes)) throw new Error(`${name}/renderer.js 与构建结果不一致。`);
} else {
  const temporary = join(source, "build", `.renderer-${randomUUID()}.tmp`);
  try {
    writeFileSync(temporary, bytes, { flag: "wx" });
    renameSync(temporary, destination);
  } finally {
    rmSync(temporary, { force: true });
  }
}
console.log(`${name}/renderer.js · ${bytes.length} bytes${process.argv.includes("--check") ? " · verified" : ""}`);

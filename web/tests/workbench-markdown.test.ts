import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const path = "src/components/workbench/pieces.tsx";
const source = readFileSync(path, "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  fileName: path,
});
const require = createRequire(import.meta.url);
const exports: { MarkdownBlock?: ComponentType<{ text: string }> } = {};
new Function("require", "exports", outputText)(
  (name: string) => name === "../Icon" ? { Icon: () => null } : name.startsWith(".") ? {} : require(name),
  exports,
);
const MarkdownBlock = exports.MarkdownBlock!;
const render = (text: string) => renderToStaticMarkup(createElement(MarkdownBlock, { text }));

test("session Markdown renders code, headings, GFM task lists and tables", () => {
  const html = render([
    "# Result", "", "**bold**, *italic*, ~~deleted~~, and `a<b`.", "", "---", "", "> a quote", "",
    "3. third", "4. fourth", "", "- [x] done", "- [ ] next", "", "| Item | Cost |", "| :--- | ---: |", "| hello\\|world | 5 |", "",
    "```ts", "const x = 1;", "```",
  ].join("\n"));
  assert.match(html, /<h1>Result<\/h1>/);
  assert.match(html, /<strong>bold<\/strong>.*<em>italic<\/em>.*<del>deleted<\/del>.*<code>a&lt;b<\/code>/);
  assert.match(html, /<hr\/><blockquote><p>a quote<\/p><\/blockquote>/);
  assert.match(html, /<ol start="3"><li>third<\/li><li>fourth<\/li><\/ol>/);
  assert.equal((html.match(/type="checkbox"/g) ?? []).length, 2);
  assert.match(html, /<li class="task-list-item"><input type="checkbox" disabled="" checked=""\/> done<\/li>/);
  assert.match(html, /<table><thead><tr><th style="text-align:left">Item<\/th><th style="text-align:right">Cost<\/th>/);
  assert.match(html, /<td style="text-align:left">hello\|world<\/td>/);
  assert.match(html, /<span>ts<\/span>.*aria-label="复制代码".*<pre><code>const x = 1;<\/code><\/pre>/);
});

test("session Markdown escapes HTML, blocks unsafe destinations, and never loads images", () => {
  const html = render("[ok](https://example.com/a_(b)) [bad](javascript:alert(1)) [relative](/home) [network](//example.com) <https://example.org> ![alt](https://example.com/tracker.png) ![](https://example.com/tracker.png) <script>alert(1)</script>");
  assert.match(html, /href="https:\/\/example\.com\/a_\(b\)" target="_blank" rel="noopener noreferrer">ok/);
  assert.equal((html.match(/wb-link-blocked/g) ?? []).length, 3);
  assert.match(html, /href="https:\/\/example\.org"/);
  assert.match(html, /<span>alt<\/span> <span>图片<\/span>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script|<img|href="javascript:/);
});

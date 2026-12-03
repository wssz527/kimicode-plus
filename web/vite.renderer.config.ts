import { resolve } from "node:path";
import ts from "typescript";
import { defineConfig, type Plugin } from "vite";

interface RemovalSpan {
  start: number;
  end: number;
}

function findPrevTokenStart(text: string, beforePos: number, ch: string): number {
  let cursor = beforePos - 1;
  while (cursor >= 0 && /\s/.test(text[cursor]!)) cursor -= 1;
  return text[cursor] === ch ? cursor : -1;
}

function findNextTokenEnd(text: string, fromPos: number, ch: string): number {
  let cursor = fromPos;
  while (cursor < text.length && /\s/.test(text[cursor]!)) cursor += 1;
  return text[cursor] === ch ? cursor + 1 : -1;
}

function stripTypeScriptSyntax(code: string, filename: string): string {
  const sf = ts.createSourceFile(filename, code, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  const removals: RemovalSpan[] = [];

  const removeRange = (start: number, end: number) => {
    if (start >= 0 && end > start) removals.push({ start, end });
  };

  const removeTypeAnnotation = (typeNode: ts.TypeNode | undefined) => {
    if (!typeNode) return;
    const colonPos = findPrevTokenStart(code, typeNode.getStart(sf), ":");
    if (colonPos >= 0) removeRange(colonPos, typeNode.end);
  };

  const removeTypeList = (list: ts.NodeArray<ts.Node> | undefined) => {
    if (!list || list.length === 0) return;
    const openPos = findPrevTokenStart(code, list.pos, "<");
    const closeEnd = findNextTokenEnd(code, list.end, ">");
    if (openPos >= 0 && closeEnd > openPos) removeRange(openPos, closeEnd);
  };

  const visit = (node: ts.Node): void => {
    if (
      ts.isInterfaceDeclaration(node)
      || ts.isTypeAliasDeclaration(node)
      || ts.isModuleDeclaration(node)
    ) {
      removeRange(node.getStart(sf), node.end);
      return;
    }

    if (
      ts.canHaveModifiers(node)
      && ts.getModifiers(node)?.some(mod => mod.kind === ts.SyntaxKind.DeclareKeyword)
    ) {
      removeRange(node.getStart(sf), node.end);
      return;
    }

    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      if (clause?.isTypeOnly) {
        removeRange(node.getStart(sf), node.end);
        return;
      }
      if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) {
        const elems = clause.namedBindings.elements;
        if (elems.length > 0 && elems.every(elem => elem.isTypeOnly)) {
          if (!clause.name) {
            removeRange(node.getStart(sf), node.end);
            return;
          }
          const commaPos = findPrevTokenStart(code, clause.namedBindings.getStart(sf), ",");
          removeRange(commaPos >= 0 ? commaPos : clause.namedBindings.getStart(sf), clause.namedBindings.end);
          return;
        }
        for (let i = 0; i < elems.length; i += 1) {
          const elem = elems[i]!;
          if (!elem.isTypeOnly) continue;
          const afterComma = findNextTokenEnd(code, elem.end, ",");
          if (afterComma > 0) {
            removeRange(elem.getStart(sf), afterComma);
          } else {
            const beforeComma = findPrevTokenStart(code, elem.getStart(sf), ",");
            removeRange(beforeComma >= 0 ? beforeComma : elem.getStart(sf), elem.end);
          }
        }
      }
      return;
    }

    if (ts.isExportDeclaration(node)) {
      if (node.isTypeOnly) {
        removeRange(node.getStart(sf), node.end);
        return;
      }
      if (node.exportClause && ts.isNamedExports(node.exportClause)) {
        const elems = node.exportClause.elements;
        if (elems.length > 0 && elems.every(elem => elem.isTypeOnly)) {
          removeRange(node.getStart(sf), node.end);
          return;
        }
        for (const elem of elems) {
          if (!elem.isTypeOnly) continue;
          const afterComma = findNextTokenEnd(code, elem.end, ",");
          if (afterComma > 0) {
            removeRange(elem.getStart(sf), afterComma);
          } else {
            const beforeComma = findPrevTokenStart(code, elem.getStart(sf), ",");
            removeRange(beforeComma >= 0 ? beforeComma : elem.getStart(sf), elem.end);
          }
        }
      }
      return;
    }

    if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) {
      removeRange(node.expression.end, node.end);
      visit(node.expression);
      return;
    }

    if (ts.isNonNullExpression(node)) {
      removeRange(node.expression.end, node.end);
      visit(node.expression);
      return;
    }

    if (ts.isTypeAssertionExpression(node)) {
      removeRange(node.getStart(sf), node.expression.getStart(sf));
      visit(node.expression);
      return;
    }

    if (ts.isParameter(node)) {
      if (node.questionToken) {
        removeRange(node.questionToken.getStart(sf), node.questionToken.end);
      }
      removeTypeAnnotation(node.type);
    } else if (ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node)) {
      removeTypeAnnotation(node.type);
    } else if (
      ts.isFunctionDeclaration(node)
      || ts.isFunctionExpression(node)
      || ts.isArrowFunction(node)
      || ts.isMethodDeclaration(node)
      || ts.isGetAccessorDeclaration(node)
      || ts.isSetAccessorDeclaration(node)
    ) {
      if ("typeParameters" in node) removeTypeList(node.typeParameters);
      removeTypeAnnotation(node.type);
    } else if (
      ts.isCallExpression(node)
      || ts.isNewExpression(node)
      || ts.isTaggedTemplateExpression(node)
    ) {
      removeTypeList(node.typeArguments);
    }

    ts.forEachChild(node, visit);
  };

  ts.forEachChild(sf, visit);

  if (removals.length === 0) return code;
  removals.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: RemovalSpan[] = [];
  for (const span of removals) {
    const prev = merged[merged.length - 1];
    if (!prev || span.start > prev.end) {
      merged.push({ ...span });
    } else if (span.end > prev.end) {
      prev.end = span.end;
    }
  }

  let out = "";
  let cursor = 0;
  for (const span of merged) {
    out += code.slice(cursor, span.start);
    cursor = span.end;
  }
  out += code.slice(cursor);
  return out;
}

function stripHostTypeScriptPlugin(): Plugin {
  return {
    name: "ekd-strip-host-ts",
    enforce: "pre",
    transform(code, id) {
      const cleanId = id.split("?")[0] ?? id;
      if (!cleanId.endsWith(".ts") || cleanId.endsWith(".d.ts")) return null;
      return {
        code: stripTypeScriptSyntax(code, cleanId),
        map: null,
      };
    },
  };
}

function unwrapSingleFunctionBundlePlugin(): Plugin {
  return {
    name: "ekd-unwrap-renderer-single-function",
    generateBundle(_options, bundle) {
      for (const item of Object.values(bundle)) {
        if (item.type !== "chunk") continue;
        const sf = ts.createSourceFile("renderer.js", item.code, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);
        const exportSpans: RemovalSpan[] = [];
        let hasInstallFn = false;
        for (const stmt of sf.statements) {
          if (ts.isExportDeclaration(stmt) || ts.isExportAssignment(stmt)) {
            exportSpans.push({ start: stmt.getFullStart(), end: stmt.end });
          } else if (ts.isImportDeclaration(stmt)) {
            throw new Error(`renderer.js must not contain top-level import statements: ${stmt.getText(sf)}`);
          } else if (ts.isFunctionDeclaration(stmt) && stmt.name?.text === "installNativeRenderer") {
            hasInstallFn = true;
          }
        }
        if (!hasInstallFn) {
          throw new Error("renderer.js bundle must define top-level async function installNativeRenderer(options)");
        }
        let unwrapped = item.code;
        for (const span of exportSpans.sort((a, b) => b.start - a.start)) {
          unwrapped = unwrapped.slice(0, span.start) + unwrapped.slice(span.end);
        }
        unwrapped = `// Generated from web/src/host/ via \`npm run build:renderer\`. Do not edit directly.\n${unwrapped.trim()}\n`;

        // Validate that the final output has zero top-level import/export syntax
        // and compiles inside a single function expression body.
        const checkSf = ts.createSourceFile("renderer.js", unwrapped, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);
        for (const stmt of checkSf.statements) {
          if (
            ts.isImportDeclaration(stmt)
            || ts.isExportDeclaration(stmt)
            || ts.isExportAssignment(stmt)
            || (ts.canHaveModifiers(stmt) && ts.getModifiers(stmt)?.some(mod => mod.kind === ts.SyntaxKind.ExportKeyword))
          ) {
            throw new Error(`renderer.js still contains top-level ESM syntax: ${stmt.getText(checkSf)}`);
          }
        }
        new Function("options", `${unwrapped}\nreturn installNativeRenderer;`);
        item.code = unwrapped;
      }
    },
  };
}

export default defineConfig({
  publicDir: false,
  esbuild: false,
  plugins: [stripHostTypeScriptPlugin(), unwrapSingleFunctionBundlePlugin()],
  build: {
    copyPublicDir: false,
    minify: false,
    outDir: resolve(__dirname, "../internal/desktop/assets"),
    emptyOutDir: false,
    target: "es2022",
    sourcemap: false,
    rollupOptions: {
      input: resolve(__dirname, "src/host/index.ts"),
      preserveEntrySignatures: "exports-only",
      treeshake: {
        moduleSideEffects: false,
        propertyReadSideEffects: false,
      },
      output: {
        format: "es",
        entryFileNames: "renderer.js",
        inlineDynamicImports: true,
      },
    },
  },
});

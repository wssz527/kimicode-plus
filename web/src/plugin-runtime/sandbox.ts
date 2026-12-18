import type { Bridge } from "./bridge.js";
import {
  createRedactor,
  PluginError,
  type Disposable,
  type PluginContext,
  type PluginIdentity,
  type PluginNetDownloadInit,
  type PluginTheme,
  type ProxyRequestInit,
} from "./context.js";
import { DEFAULT_KIT_STYLES } from "./ui/kit.js";

export const SANDBOX_ATTR = "allow-scripts";

export const SANDBOX_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none';";

const SANDBOX_MAX_CONCURRENT_RPCS = 32;
const SANDBOX_DEFAULT_READY_TIMEOUT_MS = 10_000;
const SANDBOX_EXPORT_MAX_BYTES = 4 * 1024 * 1024;
const SANDBOX_EXPORT_MAX_FILENAME_CHARS = 120;
const SANDBOX_COPY_MAX_CHARS = 2 * 1024 * 1024;
const SANDBOX_EXPORT_ALLOWED_MIME = new Set(["text/markdown", "text/plain", "application/json", "text/csv"]);
const SANDBOX_DEFAULT_EXPORT_REVOKE_MS = 1_000;

type SandboxCallOptions = { signal?: AbortSignal };

export interface SandboxExportTextFileInput {
  filename: string;
  content: string;
  mimeType?: string;
}

export interface SandboxUserActionRequest {
  action: "exportTextFile" | "copyText";
  pluginId: string;
  iframe: HTMLIFrameElement;
  signal?: AbortSignal;
  filename?: string;
  mimeType?: string;
  bytes: number;
}

function normalizeSandboxMime(raw: unknown): string {
  const base = String(raw ?? "").split(";")[0]!.trim().toLowerCase();
  return SANDBOX_EXPORT_ALLOWED_MIME.has(base) ? base : "";
}

function sanitizeSandboxFilename(raw: unknown): string {
  const withoutControls = String(raw ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]+/g, "");
  const segments = withoutControls
    .split(/[\\/]+/)
    .map(part => part.trim())
    .filter(part => part.length > 0 && part !== "." && part !== "..");
  const last = (segments[segments.length - 1] ?? "").replace(/^\.+/, "").trim();
  if (!last) return "export.txt";
  return last.length > SANDBOX_EXPORT_MAX_FILENAME_CHARS
    ? last.slice(0, SANDBOX_EXPORT_MAX_FILENAME_CHARS)
    : last;
}

export type SandboxSlot = "right-panel" | "main-area" | "settings" | (string & {});

export interface SandboxSrcdocOptions {
  frameSource: string;
  theme?: PluginTheme;
  title?: string;
  baseStyles?: string;
  nonce?: string;
}

export interface SandboxFrameOptions {
  container: HTMLElement;
  frameSource: string;
  plugin: Pick<PluginIdentity, "id" | "version" | "dataVersion" | "surface">;
  slot: SandboxSlot;
  entryId?: string;
  granted: readonly string[];
  theme: PluginTheme | (() => PluginTheme);
  context: PluginContext;
  bridge?: Bridge;
  activeSessionId?: () => string;
  onFault?: (error: Error) => void;
  title?: string;
  baseStyles?: string;
  readyTimeoutMs?: number;
  document?: Document;
  window?: Window;
  createMessageChannel?: () => MessageChannel;
  /** Test or custom-host hook replacing the default host-document file export. */
  exportTextFile?: (input: { filename: string; content: string; mimeType: string }) => Promise<void> | void;
  /** Test or custom-host hook replacing the default host clipboard write. */
  copyText?: (text: string) => Promise<void> | void;
  /** Host gate authorizing sensitive side effects (file export / clipboard write) initiated by a sandboxed frame. */
  authorizeUserAction?: (request: SandboxUserActionRequest) => Promise<boolean> | boolean;
  /** How long the host keeps an exported object URL alive before revoking it. Defaults to 1000ms. */
  exportRevokeDelayMs?: number;
}

export interface SandboxFrameHandle {
  readonly iframe: HTMLIFrameElement;
  readonly ready: Promise<void>;
  updateTheme(theme: PluginTheme): void;
  dispose(): void;
}

interface SerializedError {
  code: string;
  status: number;
  message: string;
  stack?: string;
}

interface ExportRewriteResult {
  code: string;
  namedMountExpr: string | null;
  defaultExpr: string | null;
}

const REGEX_PREV_KEYWORDS = new Set([
  "return",
  "case",
  "throw",
  "typeof",
  "void",
  "delete",
  "in",
  "instanceof",
  "new",
  "of",
  "yield",
  "await",
  "else",
  "do",
  "export",
  "default",
]);

function isIdentStart(ch: string): boolean {
  return (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_" || ch === "$";
}

function isIdentContinue(ch: string): boolean {
  return isIdentStart(ch) || (ch >= "0" && ch <= "9");
}

function isWhitespace(ch: string): boolean {
  return ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "\f" || ch === "\v";
}

function skipWsAndComments(source: string, start: number): number {
  let i = start;
  const len = source.length;
  while (i < len) {
    const ch = source[i]!;
    if (isWhitespace(ch)) {
      i += 1;
      continue;
    }
    if (ch === "/" && source[i + 1] === "/") {
      i += 2;
      while (i < len && source[i] !== "\n" && source[i] !== "\r") i += 1;
      continue;
    }
    if (ch === "/" && source[i + 1] === "*") {
      i += 2;
      while (i < len && !(source[i] === "*" && source[i + 1] === "/")) i += 1;
      i = Math.min(len, i + 2);
      continue;
    }
    break;
  }
  return i;
}

function readWord(source: string, start: number): { word: string; end: number } | null {
  if (start >= source.length || !isIdentStart(source[start]!)) return null;
  let end = start + 1;
  while (end < source.length && isIdentContinue(source[end]!)) end += 1;
  return { word: source.slice(start, end), end };
}

function escapeInlineScript(source: string): string {
  return source.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
}

function escapeInlineStyle(css: string): string {
  return css.replace(/<\/(style)/gi, "<\\/$1").replace(/<!--/g, "");
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Rewrites top-level ESM `export` declarations inside a single-file sandbox
 * module so an inline `<script type="module">` can hand `mount` / `default`
 * directly to `window.__ekdpSandboxReady` without dynamic code evaluation or
 * `blob:` script URLs.
 */
function rewriteSandboxModuleExports(source: string): ExportRewriteResult {
  const len = source.length;
  let out = "";
  let i = 0;
  let braceDepth = 0;
  let parenDepth = 0;
  let bracketDepth = 0;
  const templateBraceStack: number[] = [];
  let prevTokenKind: "none" | "punct" | "ident" | "number" | "string" | "close" = "none";
  let prevTokenText = "";
  let namedMountExpr: string | null = null;
  let defaultExpr: string | null = null;

  const canStartRegex = () => {
    if (prevTokenKind === "none") return true;
    if (prevTokenKind === "ident") return REGEX_PREV_KEYWORDS.has(prevTokenText);
    if (prevTokenKind === "punct") return prevTokenText !== "++" && prevTokenText !== "--";
    return false;
  };

  while (i < len) {
    const ch = source[i]!;

    if (isWhitespace(ch)) {
      out += ch;
      i += 1;
      continue;
    }

    if (ch === "/" && source[i + 1] === "/") {
      const start = i;
      i += 2;
      while (i < len && source[i] !== "\n" && source[i] !== "\r") i += 1;
      out += source.slice(start, i);
      continue;
    }

    if (ch === "/" && source[i + 1] === "*") {
      const start = i;
      i += 2;
      while (i < len && !(source[i] === "*" && source[i + 1] === "/")) i += 1;
      i = Math.min(len, i + 2);
      out += source.slice(start, i);
      continue;
    }

    if (ch === "'" || ch === "\"") {
      const start = i;
      const quote = ch;
      i += 1;
      while (i < len) {
        if (source[i] === "\\") {
          i += 2;
          continue;
        }
        if (source[i] === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      out += source.slice(start, i);
      prevTokenKind = "string";
      prevTokenText = quote;
      continue;
    }

    if (ch === "`") {
      const start = i;
      i += 1;
      while (i < len) {
        if (source[i] === "\\") {
          i += 2;
          continue;
        }
        if (source[i] === "$" && source[i + 1] === "{") {
          i += 2;
          templateBraceStack.push(braceDepth);
          braceDepth += 1;
          break;
        }
        if (source[i] === "`") {
          i += 1;
          break;
        }
        i += 1;
      }
      out += source.slice(start, i);
      prevTokenKind = "string";
      prevTokenText = "`";
      continue;
    }

    if (ch === "/" && canStartRegex()) {
      const start = i;
      i += 1;
      let inClass = false;
      while (i < len) {
        const cur = source[i]!;
        if (cur === "\\") {
          i += 2;
          continue;
        }
        if (cur === "\n" || cur === "\r") break;
        if (cur === "[") {
          inClass = true;
          i += 1;
          continue;
        }
        if (cur === "]") {
          inClass = false;
          i += 1;
          continue;
        }
        if (cur === "/" && !inClass) {
          i += 1;
          while (i < len && isIdentStart(source[i]!)) i += 1;
          break;
        }
        i += 1;
      }
      out += source.slice(start, i);
      prevTokenKind = "string";
      prevTokenText = "/";
      continue;
    }

    if (ch === "{") {
      braceDepth += 1;
      out += ch;
      i += 1;
      prevTokenKind = "punct";
      prevTokenText = "{";
      continue;
    }

    if (ch === "}") {
      braceDepth = Math.max(0, braceDepth - 1);
      if (
        templateBraceStack.length > 0
        && templateBraceStack[templateBraceStack.length - 1] === braceDepth
      ) {
        templateBraceStack.pop();
        const start = i;
        i += 1;
        while (i < len) {
          if (source[i] === "\\") {
            i += 2;
            continue;
          }
          if (source[i] === "$" && source[i + 1] === "{") {
            i += 2;
            templateBraceStack.push(braceDepth);
            braceDepth += 1;
            break;
          }
          if (source[i] === "`") {
            i += 1;
            break;
          }
          i += 1;
        }
        out += source.slice(start, i);
        prevTokenKind = "string";
        prevTokenText = "`";
        continue;
      }
      out += ch;
      i += 1;
      prevTokenKind = "close";
      prevTokenText = "}";
      continue;
    }

    if (ch === "(") {
      parenDepth += 1;
      out += ch;
      i += 1;
      prevTokenKind = "punct";
      prevTokenText = "(";
      continue;
    }

    if (ch === ")") {
      parenDepth = Math.max(0, parenDepth - 1);
      out += ch;
      i += 1;
      prevTokenKind = "close";
      prevTokenText = ")";
      continue;
    }

    if (ch === "[") {
      bracketDepth += 1;
      out += ch;
      i += 1;
      prevTokenKind = "punct";
      prevTokenText = "[";
      continue;
    }

    if (ch === "]") {
      bracketDepth = Math.max(0, bracketDepth - 1);
      out += ch;
      i += 1;
      prevTokenKind = "close";
      prevTokenText = "]";
      continue;
    }

    if (isIdentStart(ch)) {
      const token = readWord(source, i)!;
      const atTopLevel =
        braceDepth === 0
        && parenDepth === 0
        && bracketDepth === 0
        && prevTokenText !== ".";

      if (atTopLevel && token.word === "export") {
        const nextPos = skipWsAndComments(source, token.end);
        const nextToken = readWord(source, nextPos);

        if (nextToken && nextToken.word === "default") {
          const afterDefault = skipWsAndComments(source, nextToken.end);
          const declFirst = readWord(source, afterDefault);
          let namedDecl: string | null = null;

          if (declFirst && declFirst.word === "async") {
            const afterAsync = skipWsAndComments(source, declFirst.end);
            const fnTok = readWord(source, afterAsync);
            if (fnTok && fnTok.word === "function") {
              let afterFn = skipWsAndComments(source, fnTok.end);
              if (source[afterFn] === "*") afterFn = skipWsAndComments(source, afterFn + 1);
              const fnName = readWord(source, afterFn);
              if (fnName) namedDecl = fnName.word;
            }
          } else if (declFirst && declFirst.word === "function") {
            let afterFn = skipWsAndComments(source, declFirst.end);
            if (source[afterFn] === "*") afterFn = skipWsAndComments(source, afterFn + 1);
            const fnName = readWord(source, afterFn);
            if (fnName) namedDecl = fnName.word;
          } else if (declFirst && declFirst.word === "class") {
            const afterClass = skipWsAndComments(source, declFirst.end);
            const clsName = readWord(source, afterClass);
            if (clsName) namedDecl = clsName.word;
          }

          if (namedDecl) {
            defaultExpr = namedDecl;
            i = afterDefault;
            prevTokenKind = "none";
            prevTokenText = "";
            continue;
          }

          defaultExpr = "__ekdpDefaultExport";
          out += "const __ekdpDefaultExport = ";
          i = afterDefault;
          prevTokenKind = "punct";
          prevTokenText = "=";
          continue;
        }

        if (
          nextToken
          && (
            nextToken.word === "function"
            || nextToken.word === "async"
            || nextToken.word === "class"
            || nextToken.word === "const"
            || nextToken.word === "let"
            || nextToken.word === "var"
          )
        ) {
          i = nextPos;
          prevTokenKind = "none";
          prevTokenText = "";
          continue;
        }

        if (source[nextPos] === "{") {
          let closePos = nextPos + 1;
          while (closePos < len && source[closePos] !== "}") closePos += 1;
          if (closePos < len) {
            const body = source.slice(nextPos + 1, closePos);
            for (const rawItem of body.split(",")) {
              const cleaned = rawItem.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n\r]*/g, "").trim();
              if (!cleaned) continue;
              const match = /^([A-Za-z_$][A-Za-z0-9_$]*)(?:\s+as\s+([A-Za-z_$][A-Za-z0-9_$]*))?$/.exec(cleaned);
              if (!match) continue;
              const local = match[1]!;
              const exported = match[2] ?? local;
              if (exported === "mount") namedMountExpr = local;
              if (exported === "default") defaultExpr = local;
            }
            let afterClose = skipWsAndComments(source, closePos + 1);
            if (source[afterClose] === ";") afterClose += 1;
            i = afterClose;
            prevTokenKind = "punct";
            prevTokenText = ";";
            continue;
          }
        }
      }

      out += token.word;
      i = token.end;
      prevTokenKind = "ident";
      prevTokenText = token.word;
      continue;
    }

    if (ch >= "0" && ch <= "9") {
      const start = i;
      i += 1;
      while (i < len && (isIdentContinue(source[i]!) || source[i] === ".")) i += 1;
      out += source.slice(start, i);
      prevTokenKind = "number";
      prevTokenText = source.slice(start, i);
      continue;
    }

    if ((ch === "+" && source[i + 1] === "+") || (ch === "-" && source[i + 1] === "-")) {
      const op = source.slice(i, i + 2);
      out += op;
      i += 2;
      prevTokenKind = "punct";
      prevTokenText = op;
      continue;
    }

    out += ch;
    i += 1;
    prevTokenKind = "punct";
    prevTokenText = ch;
  }

  return { code: out, namedMountExpr, defaultExpr };
}

function buildInitialThemeCss(theme?: PluginTheme): string {
  if (!theme?.tokens) return "";
  const lines: string[] = [];
  for (const [key, rawValue] of Object.entries(theme.tokens)) {
    if (!/^--[A-Za-z0-9_-]+$/.test(key)) continue;
    const value = String(rawValue ?? "").replace(/[{};<>]/g, "").trim();
    if (!value) continue;
    lines.push(`${key}:${value};`);
  }
  return lines.length > 0 ? `:root{${lines.join("")}}` : "";
}

function createSandboxNonce(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
    }
  } catch {}
  return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}`;
}

function buildSandboxBootstrapScript(nonce = ""): string {
  const nonceLiteral = JSON.stringify(nonce);
  return `(function(){
  "use strict";
  var HANDSHAKE_NONCE = ${nonceLiteral};
  const redact = (${createRedactor.toString()})();
  var port = null;
  var initPayload = null;
  var mountFn = null;
  var mountRegistered = false;
  var started = false;
  var disposed = false;
  var rpcSeq = 0;
  var subSeq = 0;
  var faultSeq = 0;
  var pendingRpcs = new Map();
  var eventSubs = new Map();
  var themeListeners = new Set();
  var cleanups = [];
  var earlyFaults = [];
  var currentTheme = { scheme: "dark", tokens: {} };
  var currentActiveSessionId = "";

  function serializeError(err, fallbackCode) {
    if (err && typeof err === "object") {
      return {
        code: typeof err.code === "string" && err.code ? err.code : (fallbackCode || "PLUGIN_SANDBOX_ERROR"),
        status: typeof err.status === "number" ? err.status : 500,
        message: typeof err.message === "string" && err.message ? err.message : String(err),
        stack: typeof err.stack === "string" ? err.stack : undefined
      };
    }
    return {
      code: fallbackCode || "PLUGIN_SANDBOX_ERROR",
      status: 500,
      message: String(err == null ? (fallbackCode || "Sandbox error") : err)
    };
  }

  function makeRpcError(info) {
    var msg = info && typeof info.message === "string" ? info.message : "Sandbox RPC failed";
    var err = new Error(msg);
    err.name = "PluginError";
    err.code = info && typeof info.code === "string" && info.code ? info.code : "PLUGIN_RPC_ERROR";
    err.status = info && typeof info.status === "number" ? info.status : 500;
    return err;
  }

  function reportFault(err, fallbackCode) {
    if (disposed) return;
    var payload = {
      type: "ekdp:fault",
      nonce: HANDSHAKE_NONCE,
      faultId: "fault-" + (++faultSeq),
      error: serializeError(err, fallbackCode)
    };
    if (port && !disposed) {
      try { port.postMessage(payload); } catch (_) {}
      return;
    }
    earlyFaults.push(payload);
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(payload, "*");
      }
    } catch (_) {}
  }

  function applyTheme(theme) {
    if (!theme || typeof theme !== "object") return;
    var scheme = theme.scheme === "light" ? "light" : "dark";
    var tokens = theme.tokens && typeof theme.tokens === "object" ? Object.assign({}, theme.tokens) : {};
    var previousTokens = currentTheme.tokens;
    currentTheme = { scheme: scheme, tokens: tokens };
    var rootEl = document.documentElement;
    if (rootEl) {
      if (rootEl.dataset) {
        rootEl.dataset.colorScheme = scheme;
        rootEl.dataset.ekdpScheme = scheme;
      }
      if (rootEl.setAttribute) {
        rootEl.setAttribute("data-color-scheme", scheme);
        rootEl.setAttribute("data-ekdp-scheme", scheme);
      }
      if (rootEl.style) {
        rootEl.style.colorScheme = scheme;
        Object.keys(previousTokens).forEach(function(key) {
          if (key.indexOf("--") === 0 && !Object.prototype.hasOwnProperty.call(tokens, key) && rootEl.style.removeProperty) {
            rootEl.style.removeProperty(key);
          }
        });
        var keys = Object.keys(tokens);
        for (var i = 0; i < keys.length; i += 1) {
          var key = keys[i];
          if (key.indexOf("--") === 0) {
            rootEl.style.setProperty(key, String(tokens[key]));
          }
        }
      }
    }
    themeListeners.forEach(function(listener) {
      try { listener({ scheme: scheme, tokens: Object.assign({}, tokens) }); } catch (_) {}
    });
  }

  function callRpc(method, params) {
    if (disposed || !port) {
      return Promise.reject(makeRpcError({ code: "PLUGIN_SANDBOX_DISPOSED", status: 409, message: "沙箱通道未就绪或已销毁" }));
    }
    var callId = "rpc-" + (++rpcSeq);
    return new Promise(function(resolve, reject) {
      pendingRpcs.set(callId, { resolve: resolve, reject: reject });
      try {
        port.postMessage({ type: "ekdp:rpc", callId: callId, method: method, params: params || {} });
      } catch (err) {
        pendingRpcs.delete(callId);
        reject(err);
      }
    });
  }

  function addCleanup(cleanup) {
    if (!cleanup) return;
    if (typeof cleanup === "function") {
      if (disposed) { try { cleanup(); } catch (_) {} return; }
      cleanups.push(cleanup);
    } else if (typeof cleanup === "object" && typeof cleanup.dispose === "function") {
      var fn = function() { cleanup.dispose(); };
      if (disposed) { try { fn(); } catch (_) {} return; }
      cleanups.push(fn);
    }
  }

  function disposeSandbox() {
    if (disposed) return;
    disposed = true;
    var cancelErr = makeRpcError({ code: "PLUGIN_SANDBOX_DISPOSED", status: 409, message: "沙箱已销毁" });
    pendingRpcs.forEach(function(entry) {
      try { entry.reject(cancelErr); } catch (_) {}
    });
    pendingRpcs.clear();
    eventSubs.clear();
    themeListeners.clear();
    for (var i = cleanups.length - 1; i >= 0; i -= 1) {
      try { cleanups[i](); } catch (_) {}
    }
    cleanups.length = 0;
    if (port) {
      try { port.postMessage({ type: "ekdp:disposed" }); } catch (_) {}
      try { port.onmessage = null; } catch (_) {}
      try { if (typeof port.close === "function") port.close(); } catch (_) {}
      port = null;
    }
  }

  function createSandboxContext(init) {
    var granted = Array.isArray(init.granted) ? init.granted.slice() : [];
    var hasGrant = function(cap) { return granted.indexOf(cap) >= 0; };
    var hasNet = granted.some(function(cap) { return typeof cap === "string" && cap.indexOf("net:") === 0; });

    var storageApi = {
      get: function(key) { return callRpc("storage.get", { key: key }); },
      set: function(key, value) { return callRpc("storage.set", { key: key, value: value }).then(function() {}); },
      delete: function(key) { return callRpc("storage.delete", { key: key }).then(function() {}); },
      list: function(prefix) { return callRpc("storage.list", { prefix: prefix || "" }); },
      claimLease: function(key, owner, ttlMs) { return callRpc("storage.claimLease", { key: key, owner: owner, ttlMs: ttlMs }); },
      renewLease: function(key, owner, ttlMs) { return callRpc("storage.renewLease", { key: key, owner: owner, ttlMs: ttlMs }); },
      releaseLease: function(key, owner) { return callRpc("storage.releaseLease", { key: key, owner: owner }); },
      compareAndSet: function(key, expected, value) {
        return callRpc("storage.compareAndSet", {
          key: key,
          expectedExists: expected !== undefined,
          expected: expected,
          value: value,
        });
      }
    };
    if (hasGrant("storage:blob")) {
      storageApi.blobs = {
        put: function(input) { return callRpc("storage.blobs.put", input || {}); },
        get: function(id) { return callRpc("storage.blobs.get", { id: id }); },
        delete: function(id) { return callRpc("storage.blobs.delete", { id: id }); },
        list: function(prefix) { return callRpc("storage.blobs.list", { prefix: prefix || "" }); },
        importZip: function(input) { return callRpc("storage.blobs.importZip", input || {}); }
      };
    }

    var netApi = {
      fetch: function(url, reqInit) { return callRpc("net.fetch", { url: url, init: reqInit }); }
    };
    if (hasNet && hasGrant("storage:blob")) {
      netApi.download = function(url, reqInit) { return callRpc("net.download", { url: url, init: reqInit }); };
    }

    var ctx = {
      redact,
      plugin: Object.freeze({
        id: init.plugin && init.plugin.id ? String(init.plugin.id) : "",
        version: init.plugin && init.plugin.version ? String(init.plugin.version) : "",
        dataVersion: init.plugin && typeof init.plugin.dataVersion === "number" ? init.plugin.dataVersion : 2,
        surface: init.plugin && init.plugin.surface === "popout" ? "popout" : "host"
      }),
      slot: typeof init.slot === "string" ? init.slot : "",
      entryId: typeof init.entryId === "string" ? init.entryId : "",
      granted: Object.freeze(granted),
      core: {
        request: function(action, params) { return callRpc("core.request", { action: action, params: params }); }
      },
      activeSessionId: function() { return currentActiveSessionId; },
      getActiveSessionId: function() {
        return callRpc("activeSessionId", {}).then(function(id) {
          currentActiveSessionId = typeof id === "string" ? id : "";
          return currentActiveSessionId;
        });
      },
      sessions: {
        open: function(sessionId) { return callRpc("sessions.open", { id: String(sessionId == null ? "" : sessionId) }); }
      },
      events: {
        on: function(name, listener) {
          var subId = "sub-" + (++subSeq);
          eventSubs.set(subId, { name: name, listener: listener });
          callRpc("events.subscribe", { name: name, subId: subId }).catch(function() {
            eventSubs.delete(subId);
          });
          return {
            dispose: function() {
              if (!eventSubs.delete(subId)) return;
              callRpc("events.unsubscribe", { subId: subId }).catch(function() {});
            }
          };
        }
      },
      ui: {
        theme: function() {
          return { scheme: currentTheme.scheme, tokens: Object.assign({}, currentTheme.tokens) };
        },
        onThemeChange: function(listener) {
          themeListeners.add(listener);
          return { dispose: function() { themeListeners.delete(listener); } };
        },
        exportTextFile: function(input) {
          return callRpc("ui.exportTextFile", {
            filename: input && typeof input === "object" ? String(input.filename == null ? "" : input.filename) : "",
            content: input && typeof input === "object" ? String(input.content == null ? "" : input.content) : "",
            mimeType: input && typeof input === "object" ? String(input.mimeType == null ? "" : input.mimeType) : ""
          });
        },
        copyText: function(text) { return callRpc("ui.copyText", { text: String(text == null ? "" : text) }); }
      },
      net: netApi,
      storage: storageApi,
      log: function(level, message) {
        callRpc("log", { level: level, message: String(message == null ? "" : message) }).catch(function() {});
      },
      onDispose: function(cleanup) { addCleanup(cleanup); }
    };

    if (init.host) {
      Object.defineProperty(ctx, "host", {
        enumerable: true,
        value: Object.freeze({
          version: init.host.version,
          features: Object.freeze(init.host.features.slice())
        })
      });
    }

    if (hasGrant("commands")) {
      ctx.commands = {
        list: function() { return callRpc("commands.list", {}); },
        invoke: function(name, args) { return callRpc("commands.invoke", { name: name, args: args }); }
      };
    }
    if (init.assets) {
      ctx.assets = {
        readText: function(assetPath) {
          return callRpc("assets.readText", { path: String(assetPath == null ? "" : assetPath) });
        },
        readDataURL: function(assetPath, mimeType) {
          return callRpc("assets.readDataURL", {
            path: String(assetPath == null ? "" : assetPath),
            mimeType: String(mimeType == null ? "" : mimeType)
          });
        }
      };
    }

    return ctx;
  }

  function tryStart() {
    if (started || disposed || !port || !initPayload || !mountRegistered) return;
    started = true;
    var root = document.getElementById("ekdp-sandbox-root") || document.body;
    if (typeof mountFn !== "function") {
      reportFault(
        Object.assign(new Error("沙箱插件未导出 mount(ctx, root)"), {
          code: "PLUGIN_SANDBOX_ENTRY_INVALID",
          status: 400
        }),
        "PLUGIN_SANDBOX_ENTRY_INVALID"
      );
      return;
    }
    var ctx = createSandboxContext(initPayload);
    Promise.resolve()
      .then(function() { return mountFn(ctx, root); })
      .then(function(cleanup) {
        if (disposed) {
          addCleanup(cleanup);
          return;
        }
        addCleanup(cleanup);
        if (port) {
          try { port.postMessage({ type: "ekdp:mounted" }); } catch (_) {}
        }
      })
      .catch(function(err) {
        reportFault(err, "PLUGIN_SANDBOX_MOUNT_FAILED");
      });
  }

  function onPortMessage(event) {
    var msg = event && event.data;
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "ekdp:rpc-result") {
      var entry = pendingRpcs.get(msg.callId);
      if (!entry) return;
      pendingRpcs.delete(msg.callId);
      if (msg.ok) entry.resolve(msg.value);
      else entry.reject(makeRpcError(msg.error));
      return;
    }
    if (msg.type === "ekdp:theme") {
      applyTheme(msg.theme);
      return;
    }
    if (msg.type === "ekdp:event") {
      var sub = eventSubs.get(msg.subId);
      if (!sub || typeof sub.listener !== "function") return;
      try {
        sub.listener(msg.payload);
      } catch (err) {
        reportFault(err, "PLUGIN_SANDBOX_EVENT_ERROR");
      }
      return;
    }
    if (msg.type === "ekdp:dispose") {
      disposeSandbox();
    }
  }

  function onWindowMessage(event) {
    if (!event || event.source !== window.parent) return;
    var msg = event.data;
    if (!msg || typeof msg !== "object" || msg.type !== "ekdp:init") return;
    if (HANDSHAKE_NONCE && msg.nonce !== HANDSHAKE_NONCE) return;
    if (!event.ports || !event.ports[0] || port || disposed) return;
    window.removeEventListener("message", onWindowMessage);
    port = event.ports[0];
    initPayload = msg;
    currentActiveSessionId = typeof msg.activeSessionId === "string" ? msg.activeSessionId : "";
    port.onmessage = onPortMessage;
    if (typeof port.start === "function") port.start();
    if (msg.theme) applyTheme(msg.theme);
    while (earlyFaults.length > 0) {
      var queued = earlyFaults.shift();
      try { port.postMessage(queued); } catch (_) {}
    }
    tryStart();
  }

  window.addEventListener("error", function(event) {
    reportFault(event.error || new Error(event.message || "Sandbox uncaught error"), "PLUGIN_SANDBOX_ERROR");
  });
  window.addEventListener("unhandledrejection", function(event) {
    reportFault(event.reason, "PLUGIN_SANDBOX_REJECTION");
  });
  window.addEventListener("message", onWindowMessage);

  window.__ekdpSandboxReady = function(fn) {
    if (typeof fn === "function") {
      mountFn = fn;
    } else if (typeof globalThis.__ekdpMount === "function") {
      mountFn = globalThis.__ekdpMount;
    }
    mountRegistered = true;
    tryStart();
  };

  try {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: "ekdp:boot", nonce: HANDSHAKE_NONCE }, "*");
    }
  } catch (_) {}
})();`;
}

export function buildSandboxSrcdoc(
  frameSourceOrOptions: string | SandboxSrcdocOptions,
  extraOptions?: Omit<SandboxSrcdocOptions, "frameSource">,
): string {
  const opts: SandboxSrcdocOptions =
    typeof frameSourceOrOptions === "string"
      ? { frameSource: frameSourceOrOptions, ...extraOptions }
      : frameSourceOrOptions;

  const scheme = opts.theme?.scheme === "light" ? "light" : "dark";
  const themeCss = buildInitialThemeCss(opts.theme);
  const kitCss = opts.baseStyles?.trim() ? escapeInlineStyle(opts.baseStyles) : DEFAULT_KIT_STYLES;
  const titleTag = opts.title ? `<title>${escapeHtmlText(opts.title)}</title>` : "";

  const rewritten = rewriteSandboxModuleExports(opts.frameSource ?? "");
  const epilogueLines: string[] = [
    ";(() => {",
    "  const __ekdpPick = (candidate) => {",
    "    if (typeof candidate === \"function\") return candidate;",
    "    if (candidate && typeof candidate.mount === \"function\") return candidate.mount.bind(candidate);",
    "    return null;",
    "  };",
    "  let __ekdpEntry = null;",
  ];
  if (rewritten.namedMountExpr) {
    epilogueLines.push(`  try { __ekdpEntry = __ekdpPick(${rewritten.namedMountExpr}); } catch {}`);
  }
  epilogueLines.push(
    "  if (!__ekdpEntry) { try { if (typeof mount !== \"undefined\") __ekdpEntry = __ekdpPick(mount); } catch {} }",
  );
  if (rewritten.defaultExpr) {
    epilogueLines.push(
      `  if (!__ekdpEntry) { try { __ekdpEntry = __ekdpPick(${rewritten.defaultExpr}); } catch {} }`,
    );
  }
  epilogueLines.push(
    "  if (!__ekdpEntry) { try { __ekdpEntry = __ekdpPick(globalThis.__ekdpMount); } catch {} }",
    "  if (typeof window.__ekdpSandboxReady === \"function\") { window.__ekdpSandboxReady(__ekdpEntry); }",
    "})();",
  );

  const bootstrapScript = escapeInlineScript(buildSandboxBootstrapScript(opts.nonce ?? ""));
  const pluginModuleScript = escapeInlineScript(`${rewritten.code}\n${epilogueLines.join("\n")}`);

  return [
    "<!doctype html>",
    `<html data-color-scheme="${scheme}" data-ekdp-scheme="${scheme}">`,
    "<head>",
    "<meta charset=\"utf-8\">",
    `<meta http-equiv="Content-Security-Policy" content="${SANDBOX_CSP}">`,
    "<meta name=\"referrer\" content=\"no-referrer\">",
    titleTag,
    "<style>",
    themeCss,
    "html,body,#ekdp-sandbox-root{margin:0;padding:0;width:100%;height:100%;box-sizing:border-box;background:transparent;color:var(--color-text,inherit);font-family:var(--font-ui,system-ui,sans-serif);}",
    "*,*::before,*::after{box-sizing:inherit;}",
    kitCss,
    "</style>",
    "</head>",
    "<body>",
    "<div id=\"ekdp-sandbox-root\"></div>",
    `<script>${bootstrapScript}</script>`,
    `<script type="module">${pluginModuleScript}</script>`,
    "</body>",
    "</html>",
  ]
    .filter(Boolean)
    .join("\n");
}

function toSerializedError(error: unknown, defaultCode = "PLUGIN_RPC_ERROR"): SerializedError {
  if (error instanceof PluginError) {
    return { code: error.code, status: error.status, message: error.message };
  }
  if (error && typeof error === "object") {
    const candidate = error as { code?: unknown; status?: unknown; message?: unknown; stack?: unknown };
    return {
      code: typeof candidate.code === "string" && candidate.code ? candidate.code : defaultCode,
      status: typeof candidate.status === "number" ? candidate.status : 500,
      message: typeof candidate.message === "string" && candidate.message ? candidate.message : String(error),
      stack: typeof candidate.stack === "string" ? candidate.stack : undefined,
    };
  }
  return {
    code: defaultCode,
    status: 500,
    message: String(error ?? defaultCode),
  };
}

function toFaultError(raw: unknown): Error {
  const meta = toSerializedError(raw, "PLUGIN_SANDBOX_FAULT");
  const err = new PluginError(meta.status, meta.code, meta.message);
  if (meta.stack) err.stack = meta.stack;
  return err;
}

export function mountSandboxFrame(options: SandboxFrameOptions): SandboxFrameHandle {
  const doc = options.document ?? options.container.ownerDocument ?? document;
  const win = options.window ?? doc.defaultView ?? (typeof window !== "undefined" ? window : undefined);
  const readTheme = typeof options.theme === "function" ? options.theme : () => options.theme as PluginTheme;
  let latestTheme: PluginTheme = readTheme();

  const iframe = doc.createElement("iframe") as HTMLIFrameElement;
  iframe.setAttribute("sandbox", SANDBOX_ATTR);
  iframe.referrerPolicy = "no-referrer";
  iframe.setAttribute("referrerpolicy", "no-referrer");
  iframe.style.width = "100%";
  iframe.style.height = "100%";
  iframe.style.border = "0";
  iframe.style.display = "block";
  iframe.style.background = "transparent";
  iframe.setAttribute("data-ekdp-sandbox-plugin", options.plugin.id);
  iframe.setAttribute("data-ekdp-sandbox-slot", options.slot);
  if (options.title) {
    iframe.setAttribute("title", options.title);
  }

  const handshakeNonce = createSandboxNonce();
  const srcdoc = buildSandboxSrcdoc(options.frameSource, {
    theme: latestTheme,
    title: options.title,
    baseStyles: options.baseStyles,
    nonce: handshakeNonce,
  });
  const iframeRecord = iframe as unknown as HTMLElement & { srcdoc?: string };
  if ("srcdoc" in iframeRecord) {
    iframeRecord.srcdoc = srcdoc;
  } else {
    iframeRecord.srcdoc = srcdoc;
    iframeRecord.setAttribute("srcdoc", srcdoc);
  }

  const channel = options.createMessageChannel ? options.createMessageChannel() : new MessageChannel();
  const port1 = channel.port1;
  const port2 = channel.port2;

  let disposed = false;
  let initSent = false;
  let readySettled = false;
  let initialLoadSeen = false;
  const abortController = typeof AbortController === "function" ? new AbortController() : null;
  let readyTimer: ReturnType<typeof setTimeout> | null = null;
  let disposeCloseTimer: ReturnType<typeof setTimeout> | null = null;
  const subscriptions = new Map<string, Disposable>();
  const pendingRpcs = new Map<string, { cancel: (err: Error) => void }>();
  const seenFaultIds = new Set<string>();
  const activeExportRevokes = new Set<{ revoke(): void }>();

  const clearReadyTimer = () => {
    if (readyTimer !== null) {
      clearTimeout(readyTimer);
      readyTimer = null;
    }
  };

  const closePort1 = () => {
    if (disposeCloseTimer !== null) {
      clearTimeout(disposeCloseTimer);
      disposeCloseTimer = null;
    }
    port1.onmessage = null;
    try {
      port1.close?.();
    } catch {}
  };
  let resolveReady!: () => void;
  let rejectReady!: (err: unknown) => void;
  const ready = new Promise<void>((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  ready.catch(() => {});

  const handleFault = (rawError: unknown, faultId?: unknown) => {
    if (typeof faultId === "string" && faultId) {
      if (seenFaultIds.has(faultId)) return;
      seenFaultIds.add(faultId);
    }
    clearReadyTimer();
    const err = toFaultError(rawError);
    if (!readySettled) {
      readySettled = true;
      rejectReady(err);
    }
    if (!disposed) {
      options.onFault?.(err);
    }
  };

  /**
   * The slice of the plugin context the sandbox RPC dispatcher reaches beyond
   * PluginContext, widened with the optional abort options the runtime forwards
   * into the bridge. The runtime's implementations accept the extra argument;
   * older hosts and test doubles simply ignore it.
   */
  interface SandboxHostExtras {
    core?: { request(action: string, params?: unknown, callOptions?: SandboxCallOptions): Promise<unknown> };
    net?: {
      fetch(url: string, init?: ProxyRequestInit, callOptions?: SandboxCallOptions): Promise<unknown>;
      download?(url: string, init?: PluginNetDownloadInit, callOptions?: SandboxCallOptions): Promise<unknown>;
    };
    sessions?: { open(sessionId: string, callOptions?: SandboxCallOptions): Promise<void> | void };
    storage?: {
      get<T = unknown>(key: string, callOptions?: SandboxCallOptions): Promise<T | undefined>;
      set(key: string, value: unknown, callOptions?: SandboxCallOptions): Promise<void>;
      delete(key: string, callOptions?: SandboxCallOptions): Promise<void>;
      list(prefix?: string, callOptions?: SandboxCallOptions): Promise<string[]>;
      claimLease?(key: string, owner: string, ttlMs: number, callOptions?: SandboxCallOptions): Promise<{ acquired: boolean; owner?: string; expiresAt?: number }>;
      renewLease?(key: string, owner: string, ttlMs: number, callOptions?: SandboxCallOptions): Promise<{ renewed: boolean; owner?: string; expiresAt?: number }>;
      releaseLease?(key: string, owner: string, callOptions?: SandboxCallOptions): Promise<{ released: boolean; owner?: string; expiresAt?: number }>;
      compareAndSet?<T = unknown>(key: string, expected: unknown, value: unknown, callOptions?: SandboxCallOptions): Promise<{ swapped: boolean; found: boolean; current?: T }>;
      blobs?: {
        put(input: { name: string; contentType: string; dataBase64: string }, callOptions?: SandboxCallOptions): Promise<unknown>;
        get(id: string, callOptions?: SandboxCallOptions): Promise<unknown>;
        delete(id: string, callOptions?: SandboxCallOptions): Promise<unknown>;
        list(prefix?: string, callOptions?: SandboxCallOptions): Promise<unknown>;
        importZip(input: { dataBase64: string; prefix?: string }, callOptions?: SandboxCallOptions): Promise<unknown>;
      };
    };
    assets?: {
      readText(path: string, callOptions?: SandboxCallOptions): Promise<string>;
      readDataURL(path: string, mimeType: string, callOptions?: SandboxCallOptions): Promise<string>;
    };
  }

  type SandboxHostContext = Omit<PluginContext, "storage" | "sessions" | "net" | "core" | "assets"> & SandboxHostExtras & {
    core: NonNullable<SandboxHostExtras["core"]>;
    net: NonNullable<SandboxHostExtras["net"]>;
    storage: NonNullable<SandboxHostExtras["storage"]>;
  };

  const ensureTrustedUserAction = async (request: SandboxUserActionRequest): Promise<void> => {
    if (options.authorizeUserAction) {
      let allowed = false;
      try {
        allowed = (await options.authorizeUserAction(request)) === true;
      } catch {
        allowed = false;
      }
      if (!allowed) {
        throw new PluginError(403, "PLUGIN_USER_GESTURE_REQUIRED", "该操作需要用户主动触发或宿主确认");
      }
      return;
    }
    const hostDoc = options.document ?? doc ?? (typeof document !== "undefined" ? document : null);
    const activeEl = (hostDoc as (Document & { activeElement?: unknown }) | null)?.activeElement ?? null;
    const isFocused = activeEl === iframe;
    const navCandidate =
      (win as { navigator?: { userActivation?: { isActive?: boolean } } } | null)?.navigator
      ?? (typeof navigator !== "undefined" ? (navigator as { userActivation?: { isActive?: boolean } }) : null)
      ?? null;
    const hasActivation = navCandidate?.userActivation?.isActive === true;
    if (!isFocused || !hasActivation) {
      throw new PluginError(403, "PLUGIN_USER_GESTURE_REQUIRED", "仅可在用户主动点击插件界面时导出文件或复制内容");
    }
  };

  const dispatchRpc = async (method: string, rawParams: unknown): Promise<unknown> => {
    const params =
      rawParams && typeof rawParams === "object" ? (rawParams as Record<string, unknown>) : {};
    const ctx = options.context as unknown as SandboxHostContext;
    const signal = abortController?.signal;
    if (disposed || signal?.aborted) {
      throw new PluginError(409, "PLUGIN_SANDBOX_DISPOSED", "沙箱已销毁");
    }

    switch (method) {
      case "core.request": {
        const action = typeof params.action === "string" ? params.action : "";
        if (!action) {
          throw new PluginError(400, "PLUGIN_RPC_INVALID", "缺少 action 参数");
        }
        return options.bridge
          ? options.bridge.call(action, params.params, { signal })
          : ctx.core.request(action, params.params, { signal });
      }
      case "sessions.open": {
        const sessionId = typeof params.id === "string" ? params.id : "";
        if (!ctx.sessions?.open) {
          throw new PluginError(403, "PLUGIN_CAPABILITY_DENIED", "插件没有 sessions:read 能力");
        }
        await ctx.sessions.open(sessionId, { signal });
        return { opened: true, id: sessionId };
      }
      case "ui.exportTextFile": {
        const content = typeof params.content === "string" ? params.content : null;
        if (content === null) {
          throw new PluginError(400, "PLUGIN_RPC_INVALID", "导出内容必须是字符串");
        }
        const contentBytes =
          typeof TextEncoder === "function" ? new TextEncoder().encode(content).length : content.length;
        if (contentBytes > SANDBOX_EXPORT_MAX_BYTES) {
          throw new PluginError(413, "PLUGIN_EXPORT_TOO_LARGE", "导出内容超过 4 MiB 上限");
        }
        const rawMime = typeof params.mimeType === "string" ? params.mimeType.trim() : "";
        let mimeType = "text/plain";
        if (rawMime) {
          const normalized = normalizeSandboxMime(rawMime);
          if (!normalized) {
            throw new PluginError(400, "PLUGIN_EXPORT_MIME_DENIED", `不支持的导出类型：${rawMime.split(";")[0]!.trim().toLowerCase()}`);
          }
          mimeType = normalized;
        }
        const filename = sanitizeSandboxFilename(params.filename);
        await ensureTrustedUserAction({
          action: "exportTextFile",
          pluginId: options.plugin.id,
          iframe,
          signal,
          filename,
          mimeType,
          bytes: contentBytes,
        });
        if (disposed || signal?.aborted) {
          throw new PluginError(409, "PLUGIN_SANDBOX_DISPOSED", "沙箱已销毁");
        }
        if (options.exportTextFile) {
          await options.exportTextFile({ filename, content, mimeType });
          return { exported: true, filename, mimeType };
        }
        const hostDoc =
          options.document
          ?? (typeof document !== "undefined" ? document : null)
          ?? null;
        const urlFactory = typeof URL === "function" ? URL : null;
        if (
          !hostDoc
          || typeof Blob === "undefined"
          || !urlFactory
          || typeof urlFactory.createObjectURL !== "function"
        ) {
          throw new PluginError(501, "PLUGIN_EXPORT_UNAVAILABLE", "当前宿主不支持文件导出");
        }
        const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
        const objectUrl = urlFactory.createObjectURL(blob);
        const anchor = hostDoc.createElement("a");
        anchor.setAttribute("download", filename);
        anchor.setAttribute("href", objectUrl);
        anchor.setAttribute("rel", "noopener");
        hostDoc.body?.append?.(anchor);
        try {
          (anchor as unknown as { click?: () => void }).click?.();
        } finally {
          try {
            (anchor as unknown as { remove?: () => void }).remove?.();
          } catch {}
        }
        const revokeDelayMs = Math.max(0, options.exportRevokeDelayMs ?? SANDBOX_DEFAULT_EXPORT_REVOKE_MS);
        let revoked = false;
        let revokeTimer: ReturnType<typeof setTimeout> | null = null;
        const record: { revoke(): void } = {
          revoke: () => {
            if (revoked) return;
            revoked = true;
            if (revokeTimer !== null) {
              clearTimeout(revokeTimer);
              revokeTimer = null;
            }
            activeExportRevokes.delete(record);
            try {
              urlFactory.revokeObjectURL(objectUrl);
            } catch {}
          },
        };
        revokeTimer = setTimeout(() => {
          revokeTimer = null;
          record.revoke();
        }, revokeDelayMs);
        activeExportRevokes.add(record);
        (revokeTimer as unknown as { unref?: () => void }).unref?.();
        return { exported: true, filename, mimeType };
      }
      case "ui.copyText": {
        const text = typeof params.text === "string" ? params.text : null;
        if (text === null) {
          throw new PluginError(400, "PLUGIN_RPC_INVALID", "复制内容必须是字符串");
        }
        if (text.length > SANDBOX_COPY_MAX_CHARS) {
          throw new PluginError(413, "PLUGIN_COPY_TOO_LARGE", "复制内容超过 2 Mi 字符上限");
        }
        const textBytes =
          typeof TextEncoder === "function" ? new TextEncoder().encode(text).length : text.length;
        await ensureTrustedUserAction({
          action: "copyText",
          pluginId: options.plugin.id,
          iframe,
          signal,
          bytes: textBytes,
        });
        if (disposed || signal?.aborted) {
          throw new PluginError(409, "PLUGIN_SANDBOX_DISPOSED", "沙箱已销毁");
        }
        if (options.copyText) {
          await options.copyText(text);
          return { copied: true };
        }
        const navCandidate =
          (typeof navigator !== "undefined" ? navigator : null)
          ?? (win as { navigator?: { clipboard?: { writeText?: (value: string) => Promise<void> } } } | null)?.navigator
          ?? null;
        const clipboard = navCandidate?.clipboard;
        if (clipboard && typeof clipboard.writeText === "function") {
          try {
            await clipboard.writeText(text);
            return { copied: true };
          } catch {}
        }
        const hostDoc =
          options.document
          ?? (typeof document !== "undefined" ? document : null)
          ?? null;
        const execCommand = hostDoc
          ? (hostDoc as Document & { execCommand?: (command: string) => boolean }).execCommand
          : undefined;
        if (hostDoc && typeof execCommand === "function") {
          const textarea = hostDoc.createElement("textarea");
          textarea.value = text;
          textarea.setAttribute("readonly", "true");
          try {
            hostDoc.body?.append?.(textarea);
            (textarea as unknown as { select?: () => void }).select?.();
            if (execCommand.call(hostDoc, "copy") === true) {
              return { copied: true };
            }
          } catch {} finally {
            try {
              (textarea as unknown as { remove?: () => void }).remove?.();
            } catch {}
          }
        }
        throw new PluginError(501, "PLUGIN_CLIPBOARD_UNAVAILABLE", "当前宿主无法写入剪贴板");
      }
      case "storage.get":
        return ctx.storage.get(String(params.key ?? ""), { signal });
      case "storage.set":
        await ctx.storage.set(String(params.key ?? ""), params.value, { signal });
        return { saved: true };
      case "storage.delete":
        await ctx.storage.delete(String(params.key ?? ""), { signal });
        return { deleted: true };
      case "storage.list":
        return ctx.storage.list(typeof params.prefix === "string" ? params.prefix : "", { signal });
      case "storage.claimLease":
        if (!ctx.storage.claimLease) {
          throw new PluginError(501, "PLUGIN_STORAGE_UNAVAILABLE", "当前宿主不支持原子租约");
        }
        return ctx.storage.claimLease(String(params.key ?? ""), String(params.owner ?? ""), Number(params.ttlMs ?? 0), { signal });
      case "storage.renewLease":
        if (!ctx.storage.renewLease) {
          throw new PluginError(501, "PLUGIN_STORAGE_UNAVAILABLE", "当前宿主不支持原子租约");
        }
        return ctx.storage.renewLease(String(params.key ?? ""), String(params.owner ?? ""), Number(params.ttlMs ?? 0), { signal });
      case "storage.releaseLease":
        if (!ctx.storage.releaseLease) {
          throw new PluginError(501, "PLUGIN_STORAGE_UNAVAILABLE", "当前宿主不支持原子租约");
        }
        return ctx.storage.releaseLease(String(params.key ?? ""), String(params.owner ?? ""), { signal });
      case "storage.compareAndSet":
        if (!ctx.storage.compareAndSet) {
          throw new PluginError(501, "PLUGIN_STORAGE_UNAVAILABLE", "当前宿主不支持原子条件写入");
        }
        return ctx.storage.compareAndSet(
          String(params.key ?? ""),
          params.expectedExists ? params.expected : undefined,
          params.value,
          { signal },
        );
      case "storage.blobs.put":
        if (!ctx.storage.blobs) {
          throw new PluginError(403, "PLUGIN_CAPABILITY_DENIED", "插件没有 storage:blob 能力");
        }
        return ctx.storage.blobs.put({
          name: String(params.name ?? ""),
          contentType: String(params.contentType ?? ""),
          dataBase64: String(params.dataBase64 ?? ""),
        }, { signal });
      case "storage.blobs.get":
        if (!ctx.storage.blobs) {
          throw new PluginError(403, "PLUGIN_CAPABILITY_DENIED", "插件没有 storage:blob 能力");
        }
        return ctx.storage.blobs.get(String(params.id ?? ""), { signal });
      case "storage.blobs.delete":
        if (!ctx.storage.blobs) {
          throw new PluginError(403, "PLUGIN_CAPABILITY_DENIED", "插件没有 storage:blob 能力");
        }
        return ctx.storage.blobs.delete(String(params.id ?? ""), { signal });
      case "storage.blobs.list":
        if (!ctx.storage.blobs) {
          throw new PluginError(403, "PLUGIN_CAPABILITY_DENIED", "插件没有 storage:blob 能力");
        }
        return ctx.storage.blobs.list(typeof params.prefix === "string" ? params.prefix : "", { signal });
      case "storage.blobs.importZip":
        if (!ctx.storage.blobs) {
          throw new PluginError(403, "PLUGIN_CAPABILITY_DENIED", "插件没有 storage:blob 能力");
        }
        return ctx.storage.blobs.importZip({
          dataBase64: String(params.dataBase64 ?? ""),
          prefix: typeof params.prefix === "string" ? params.prefix : undefined,
        }, { signal });
      case "net.fetch":
        return ctx.net.fetch(
          String(params.url ?? ""),
          params.init && typeof params.init === "object"
            ? (params.init as ProxyRequestInit)
            : undefined,
          { signal },
        );
      case "net.download":
        if (!ctx.net.download) {
          throw new PluginError(403, "PLUGIN_CAPABILITY_DENIED", "插件需要网络访问与 storage:blob 能力");
        }
        return ctx.net.download(
          String(params.url ?? ""),
          params.init && typeof params.init === "object"
            ? (params.init as PluginNetDownloadInit)
            : undefined,
          { signal },
        );
      case "commands.list":
        if (!ctx.commands) {
          throw new PluginError(403, "PLUGIN_CAPABILITY_DENIED", "插件没有 commands 能力");
        }
        return ctx.commands.list();
      case "commands.invoke":
        if (!ctx.commands) {
          throw new PluginError(403, "PLUGIN_CAPABILITY_DENIED", "插件没有 commands 能力");
        }
        return ctx.commands.invoke(String(params.name ?? ""), params.args);
      case "events.subscribe": {
        const name = typeof params.name === "string" ? params.name : "";
        const subId = typeof params.subId === "string" ? params.subId : "";
        if (!name || !subId) {
          throw new PluginError(400, "PLUGIN_RPC_INVALID", "缺少事件订阅参数");
        }
        const existing = subscriptions.get(subId);
        if (existing) {
          subscriptions.delete(subId);
          existing.dispose();
        }
        const handle = ctx.events.on(name, payload => {
          if (disposed) return;
          try {
            port1.postMessage({ type: "ekdp:event", name, subId, payload });
          } catch {}
        });
        subscriptions.set(subId, handle);
        return { subscribed: true, subId };
      }
      case "events.unsubscribe": {
        const subId = typeof params.subId === "string" ? params.subId : "";
        const existing = subscriptions.get(subId);
        if (existing) {
          subscriptions.delete(subId);
          existing.dispose();
        }
        return { unsubscribed: Boolean(existing) };
      }
      case "log": {
        const level = params.level === "error" || params.level === "warn" ? params.level : "info";
        ctx.log(level, String(params.message ?? ""));
        return { logged: true };
      }
      case "assets.readText": {
        if (!ctx.assets) {
          throw new PluginError(403, "PLUGIN_CAPABILITY_DENIED", "插件未配置静态资源读取");
        }
        return ctx.assets.readText(String(params.path ?? ""), { signal });
      }
      case "assets.readDataURL": {
        if (!ctx.assets) {
          throw new PluginError(403, "PLUGIN_CAPABILITY_DENIED", "插件未配置静态资源读取");
        }
        return ctx.assets.readDataURL(String(params.path ?? ""), String(params.mimeType ?? ""), { signal });
      }
      case "activeSessionId":
        return options.activeSessionId ? options.activeSessionId() : ctx.activeSessionId();
      default:
        throw new PluginError(403, "PLUGIN_CAPABILITY_DENIED", `不支持的沙箱 RPC 方法：${method}`);
    }
  };

  const onPortMessage = (event: MessageEvent) => {
    const msg = event?.data as Record<string, unknown> | null | undefined;
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "ekdp:disposed") {
      if (disposed) finishDispose();
      return;
    }
    if (disposed) return;

    if (msg.type === "ekdp:mounted") {
      clearReadyTimer();
      if (!readySettled) {
        readySettled = true;
        resolveReady();
      }
      return;
    }

    if (msg.type === "ekdp:fault") {
      handleFault(msg.error, msg.faultId);
      return;
    }

    if (msg.type === "ekdp:rpc") {
      const callId = typeof msg.callId === "string" ? msg.callId : "";
      const method = typeof msg.method === "string" ? msg.method : "";
      if (!callId) return;
      if (abortController?.signal.aborted) return;
      if (pendingRpcs.has(callId)) {
        try {
          port1.postMessage({
            type: "ekdp:rpc-result",
            callId,
            ok: false,
            error: {
              code: "PLUGIN_RPC_DUPLICATE_ID",
              status: 400,
              message: "沙箱 RPC callId 重复，且已有同名请求在途",
            },
          });
        } catch {}
        return;
      }
      if (pendingRpcs.size >= SANDBOX_MAX_CONCURRENT_RPCS) {
        try {
          port1.postMessage({
            type: "ekdp:rpc-result",
            callId,
            ok: false,
            error: {
              code: "PLUGIN_SANDBOX_RPC_LIMIT",
              status: 429,
              message: "沙箱并发 RPC 请求超出上限",
            },
          });
        } catch {}
        return;
      }

      let cancelReject: ((err: Error) => void) | null = null;
      const cancelPromise = new Promise<never>((_, reject) => {
        cancelReject = reject;
      });
      cancelPromise.catch(() => {});

      const pendingEntry = {
        cancel(err: Error) {
          cancelReject?.(err);
        },
      };
      pendingRpcs.set(callId, pendingEntry);

      void Promise.race([
        Promise.resolve().then(() => {
          if (disposed || abortController?.signal.aborted) {
            throw new PluginError(409, "PLUGIN_SANDBOX_DISPOSED", "沙箱已销毁");
          }
          return dispatchRpc(method, msg.params);
        }),
        cancelPromise,
      ]).then(
        value => {
          pendingRpcs.delete(callId);
          if (disposed || abortController?.signal.aborted) return;
          try {
            port1.postMessage({ type: "ekdp:rpc-result", callId, ok: true, value });
          } catch {}
        },
        error => {
          pendingRpcs.delete(callId);
          if (disposed || abortController?.signal.aborted) return;
          const serialized = toSerializedError(error);
          try {
            port1.postMessage({
              type: "ekdp:rpc-result",
              callId,
              ok: false,
              error: {
                code: serialized.code,
                status: serialized.status,
                message: serialized.message,
              },
            });
          } catch {}
        },
      );
    }
  };

  const sendInit = () => {
    if (disposed || initSent) return;
    const targetWindow = iframe.contentWindow;
    if (!targetWindow || typeof targetWindow.postMessage !== "function") return;
    initSent = true;
    const initMessage = {
      type: "ekdp:init",
      nonce: handshakeNonce,
      plugin: {
        id: options.plugin.id,
        version: options.plugin.version,
        dataVersion: options.plugin.dataVersion,
        surface: options.plugin.surface ?? "host",
      },
      slot: options.slot,
      entryId: options.entryId ?? "",
      theme: latestTheme,
      host: options.context.host,
      granted: [...options.granted],
      assets: Boolean(options.context.assets),
      activeSessionId: options.activeSessionId
        ? options.activeSessionId()
        : options.context.activeSessionId(),
    };
    targetWindow.postMessage(initMessage, "*", [port2]);
  };

  const onWindowMessage = (event: MessageEvent) => {
    if (disposed) return;
    if (!iframe.contentWindow || event.source !== iframe.contentWindow) return;
    const data = event.data as Record<string, unknown> | null | undefined;
    if (!data || typeof data !== "object") return;
    if (data.nonce !== handshakeNonce) return;
    if (data.type === "ekdp:boot") {
      if (initSent) {
        // A second boot from the same frame means the srcdoc re-executed: an
        // unauthorized reload/navigation in disguise. The first boot already
        // produced a live channel, so this one cannot be trusted.
        handleFault(new PluginError(403, "PLUGIN_SANDBOX_NAVIGATED", "沙箱页面发生了未授权导航"));
        dispose();
        return;
      }
      sendInit();
    } else if (data.type === "ekdp:fault" && !initSent) {
      handleFault(data.error, data.faultId);
    }
  };

  const onIframeLoad = () => {
    if (disposed) return;
    if (!initialLoadSeen) {
      // The first load event is the normal completion of the srcdoc document,
      // whether the inline scripts already booted (early boot order) or not.
      initialLoadSeen = true;
      return;
    }
    handleFault(new PluginError(403, "PLUGIN_SANDBOX_NAVIGATED", "沙箱页面发生了未授权导航"));
    dispose();
  };

  port1.onmessage = onPortMessage;
  port1.start?.();
  win?.addEventListener?.("message", onWindowMessage);
  iframe.addEventListener?.("load", onIframeLoad);
  options.container.append(iframe);

  const readyTimeoutMs = options.readyTimeoutMs ?? SANDBOX_DEFAULT_READY_TIMEOUT_MS;
  if (Number.isFinite(readyTimeoutMs) && readyTimeoutMs > 0) {
    readyTimer = setTimeout(() => {
      readyTimer = null;
      if (disposed || readySettled) return;
      handleFault(
        new PluginError(504, "PLUGIN_SANDBOX_TIMEOUT", `沙箱插件在 ${readyTimeoutMs}ms 内未完成挂载`),
      );
      dispose();
    }, readyTimeoutMs);
    (readyTimer as unknown as { unref?: () => void }).unref?.();
  }

  const updateTheme = (nextTheme: PluginTheme) => {
    if (disposed) return;
    latestTheme = nextTheme;
    if (initSent) {
      try {
        port1.postMessage({ type: "ekdp:theme", theme: nextTheme });
      } catch {}
    }
  };

  const finishDispose = () => {
    if (disposeCloseTimer !== null) {
      clearTimeout(disposeCloseTimer);
      disposeCloseTimer = null;
    }
    closePort1();
    try {
      port2.close?.();
    } catch {}
    iframe.remove();
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    clearReadyTimer();
    const cancelError = new PluginError(409, "PLUGIN_SANDBOX_DISPOSED", "沙箱已销毁");
    abortController?.abort(cancelError);
    if (!readySettled) {
      readySettled = true;
      rejectReady(cancelError);
    }
    for (const sub of subscriptions.values()) {
      try {
        sub.dispose();
      } catch {}
    }
    subscriptions.clear();
    for (const pending of pendingRpcs.values()) {
      try {
        pending.cancel(cancelError);
      } catch {}
    }
    pendingRpcs.clear();
    seenFaultIds.clear();
    for (const record of [...activeExportRevokes]) record.revoke();
    activeExportRevokes.clear();
    win?.removeEventListener?.("message", onWindowMessage);
    iframe.removeEventListener?.("load", onIframeLoad);
    if (!initSent) {
      finishDispose();
      return;
    }
    try {
      port1.postMessage({ type: "ekdp:dispose" });
    } catch {}
    // The frame's cleanups run in its own JS context, so the iframe stays
    // attached until it ACKs or a 50ms deadline passes — whichever first —
    // and only then leaves the DOM and closes the channel.
    const deadline = setTimeout(() => {
      disposeCloseTimer = null;
      finishDispose();
    }, 50);
    (deadline as unknown as { unref?: () => void }).unref?.();
    disposeCloseTimer = deadline;
  };

  return {
    iframe,
    ready,
    updateTheme,
    dispose,
  };
}

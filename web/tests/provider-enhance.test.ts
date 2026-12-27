import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

interface MiniNode {
  tagName: string;
  nodeType: number;
  textContent: string;
  className: string;
  classList: { contains(token: string): boolean };
  disabled: boolean;
  checked: boolean;
  hidden: boolean;
  type: string;
  style: Record<string, string>;
  value: string;
  dataset: Record<string, string>;
  attributes: Map<string, string>;
  children: MiniNode[];
  parentElement: MiniNode | null;
  isConnected: boolean;
  matches(selector: string): boolean;
  closest(selector: string): MiniNode | null;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
  removeAttribute(name: string): void;
  before(...nodes: Array<MiniNode | string>): void;
  append(...nodes: Array<MiniNode | string>): void;
  remove(): void;
  querySelectorAll(selector: string): MiniNode[];
  querySelector(selector: string): MiniNode | null;
}

function createMiniDocument() {
  let createCalls = 0;
  let attributeWrites = 0;
  let trackingWrites = false;

  function matchesSingle(node: MiniNode, selector: string): boolean {
    if (node.nodeType !== 1) return false;
    const trimmed = selector.trim();
    if (!trimmed) return false;
    let rest = trimmed;
    const tagMatch = rest.match(/^[a-zA-Z0-9_-]+/);
    if (tagMatch) {
      if (node.tagName !== tagMatch[0].toUpperCase()) return false;
      rest = rest.slice(tagMatch[0].length);
    }
    while (rest.length > 0) {
      if (rest.startsWith(".")) {
        const clsMatch = rest.slice(1).match(/^[a-zA-Z0-9_-]+/);
        if (!clsMatch) return false;
        if (!node.className.split(/\s+/).includes(clsMatch[0])) return false;
        rest = rest.slice(1 + clsMatch[0].length);
      } else if (rest.startsWith("#")) {
        const idMatch = rest.slice(1).match(/^[a-zA-Z0-9_-]+/);
        if (!idMatch) return false;
        if (node.getAttribute("id") !== idMatch[0]) return false;
        rest = rest.slice(1 + idMatch[0].length);
      } else if (rest.startsWith("[")) {
        const end = rest.indexOf("]");
        if (end === -1) return false;
        const inner = rest.slice(1, end);
        const eq = inner.indexOf("=");
        if (eq === -1) {
          if (!node.attributes.has(inner)) return false;
        } else {
          const attr = inner.slice(0, eq).trim();
          const rawVal = inner.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
          if (node.getAttribute(attr) !== rawVal) return false;
        }
        rest = rest.slice(end + 1);
      } else {
        return false;
      }
    }
    return true;
  }

  function hasAncestorMatching(node: MiniNode, parts: string[]): boolean {
    if (parts.length === 0) return true;
    const target = parts[parts.length - 1]!;
    let cur = node.parentElement;
    while (cur) {
      if (matchesSingle(cur, target)) return hasAncestorMatching(cur, parts.slice(0, -1));
      cur = cur.parentElement;
    }
    return false;
  }

  function matches(node: MiniNode, selectorGroup: string): boolean {
    for (const selector of selectorGroup.split(",")) {
      const parts = selector.trim().split(/\s+/).filter(Boolean);
      if (parts.length === 0) continue;
      if (matchesSingle(node, parts[parts.length - 1]!) && hasAncestorMatching(node, parts.slice(0, -1))) {
        return true;
      }
    }
    return false;
  }

  function connectTree(node: MiniNode, connected: boolean) {
    node.isConnected = connected;
    node.children.forEach(child => connectTree(child, connected));
  }

  function makeNode(tagName: string, textContent = ""): MiniNode {
    if (trackingWrites) createCalls += 1;
    const node: MiniNode = {
      tagName: tagName.toUpperCase(),
      nodeType: tagName === "#text" ? 3 : 1,
      textContent,
      className: "",
      classList: {
        contains(token: string) {
          return node.className.split(/\s+/).includes(token);
        },
      },
      disabled: false,
      checked: false,
      hidden: false,
      type: "",
      style: {},
      value: "",
      dataset: {},
      attributes: new Map<string, string>(),
      children: [],
      parentElement: null,
      isConnected: false,
      matches(selector: string) {
        return matches(this, selector);
      },
      closest(selector: string) {
        for (let current: MiniNode | null = this; current; current = current.parentElement) {
          if (matches(current, selector)) return current;
        }
        return null;
      },
      setAttribute(name: string, value: string) {
        if (trackingWrites) attributeWrites += 1;
        this.attributes.set(name, String(value));
        if (name === "value") this.value = value;
        if (name === "type") this.type = value;
      },
      getAttribute(name: string) {
        return this.attributes.get(name) ?? null;
      },
      removeAttribute(name: string) {
        if (trackingWrites) attributeWrites += 1;
        this.attributes.delete(name);
      },
      before(...nodes: Array<MiniNode | string>) {
        const parent = this.parentElement;
        if (!parent) return;
        const idx = parent.children.indexOf(this);
        if (idx === -1) return;
        const inserted: MiniNode[] = [];
        for (const child of nodes) {
          const item = typeof child === "string" ? makeNode("#text", child) : child;
          item.parentElement = parent;
          connectTree(item, parent.isConnected);
          inserted.push(item);
        }
        parent.children.splice(idx, 0, ...inserted);
      },
      append(...nodes: Array<MiniNode | string>) {
        for (const child of nodes) {
          const item = typeof child === "string" ? makeNode("#text", child) : child;
          item.parentElement = this;
          connectTree(item, this.isConnected);
          this.children.push(item);
        }
      },
      remove() {
        connectTree(this, false);
        if (!this.parentElement) return;
        this.parentElement.children = this.parentElement.children.filter(item => item !== this);
        this.parentElement = null;
      },
      querySelectorAll(selector: string) {
        const out: MiniNode[] = [];
        const visit = (current: MiniNode) => {
          for (const child of current.children) {
            if (matches(child, selector)) out.push(child);
            visit(child);
          }
        };
        visit(this);
        return out;
      },
      querySelector(selector: string) {
        return this.querySelectorAll(selector)[0] ?? null;
      },
    };
    return node;
  }

  const head = makeNode("head");
  const body = makeNode("body");
  head.isConnected = true;
  body.isConnected = true;

  return {
    head,
    body,
    createElement: (tag: string) => makeNode(tag),
    createElementNS: (_ns: string, tag: string) => makeNode(tag),
    createTextNode: (text: string) => makeNode("#text", text),
    querySelector: (selector: string) => body.querySelector(selector) ?? head.querySelector(selector),
    querySelectorAll: (selector: string) => [...head.querySelectorAll(selector), ...body.querySelectorAll(selector)],
    startWriteTracking() {
      createCalls = 0;
      attributeWrites = 0;
      trackingWrites = true;
    },
    stopWriteTracking() {
      trackingWrites = false;
    },
    getCreateCalls: () => createCalls,
    getAttributeWrites: () => attributeWrites,
  };
}

type Model = Record<string, unknown>;
type Action = { action: string; payload?: Record<string, unknown> };

interface FixtureEnv {
  location?: Record<string, unknown> | null;
  sessionStorage?: { getItem(key: string): string | null } | (() => never);
  officialOrigin?: string | (() => string | null);
  excludeOrigins?: string[];
  installExcludeOrigins?: string[];
  provideResponse?: boolean;
  readOfficialConfig?: (() => unknown) | null;
  installReadOfficialConfig?: (() => unknown) | null;
  officialConfig?: Record<string, unknown> | null;
  installEnabled?: boolean | null;
  mountForm?: boolean;
}

interface SaveOfficialFormCall {
  providerId: string;
  expectedOrigin: string;
  payload: { new_id?: string; models: Array<Record<string, unknown>>; [key: string]: unknown };
  opening: Record<string, { raw: Record<string, unknown>; merged?: Record<string, unknown> | null }>;
  mergedPayload?: { new_id?: string; models: Array<Record<string, unknown>>; [key: string]: unknown };
  preserveCatalogImport?: boolean;
}

function cleanWireList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((v): v is string => typeof v === "string").map(v => v.trim()).filter(Boolean);
}

function uniqueWireEfforts(raw: unknown): string[] {
  return [...new Set(cleanWireList(raw).filter(v => v.toLowerCase() !== "no"))];
}

function sameWireList(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function wireSnapshotOf(model: Record<string, unknown> = {}) {
  const rawCaps = Object.hasOwn(model, "capabilities") ? model.capabilities : undefined;
  const rawEfforts = Object.hasOwn(model, "support_efforts")
    ? model.support_efforts
    : Object.hasOwn(model, "supportEfforts")
      ? model.supportEfforts
      : undefined;
  const rawAdaptive = Object.hasOwn(model, "adaptive_thinking")
    ? model.adaptive_thinking
    : Object.hasOwn(model, "adaptiveThinking")
      ? model.adaptiveThinking
      : undefined;
  const rawDefault = Object.hasOwn(model, "default_effort")
    ? model.default_effort
    : Object.hasOwn(model, "defaultEffort")
      ? model.defaultEffort
      : undefined;
  const rawOff = Object.hasOwn(model, "off_effort")
    ? model.off_effort
    : Object.hasOwn(model, "offEffort")
      ? model.offEffort
      : undefined;
  return {
    capabilities: cleanWireList(rawCaps),
    support_efforts: cleanWireList(rawEfforts),
    adaptive_thinking: typeof rawAdaptive === "boolean" ? rawAdaptive : undefined,
    default_effort: typeof rawDefault === "string" ? rawDefault.trim() : "",
    off_effort: typeof rawOff === "string" ? rawOff.trim() : "",
  };
}

function sameWireSnapshotField(field: string, left: unknown, right: unknown): boolean {
  if (field === "capabilities") return sameWireList(cleanWireList(left), cleanWireList(right));
  if (field === "support_efforts") {
    return sameWireList(cleanWireList(left), cleanWireList(right))
      || sameWireList(uniqueWireEfforts(left), uniqueWireEfforts(right));
  }
  if (field === "adaptive_thinking") return Boolean(left) === Boolean(right);
  return String(left ?? "") === String(right ?? "");
}

function hasWireKey(item: Record<string, unknown>, snake: string, camel?: string): boolean {
  return Object.hasOwn(item, snake) || Boolean(camel && Object.hasOwn(item, camel));
}

function isFieldUnchangedFromOpening(
  opening: { raw?: Record<string, unknown>; merged?: Record<string, unknown> | null } | undefined,
  field: string,
  itemValue: unknown,
): boolean {
  if (!opening?.raw) return true;
  const candidates = opening.merged ? [opening.raw, opening.merged] : [opening.raw];
  return candidates.some(candidate => sameWireSnapshotField(field, itemValue, candidate[field]));
}

function applyTestModelEdit(base: Model, edit: Record<string, unknown>): Model {
  const next: Model = structuredClone(base);
  const existingCaps = Array.isArray(next.capabilities) ? (next.capabilities as string[]) : [];
  if (Array.isArray(edit.capabilities) || typeof edit.thinking === "string") {
    const known = new Set(["image_in", "video_in", "tool_use", "thinking", "always_thinking"]);
    const custom = existingCaps.filter(cap => !known.has(cap));
    const nonThinking = Array.isArray(edit.capabilities)
      ? (edit.capabilities as string[]).filter(cap => cap !== "thinking" && cap !== "always_thinking")
      : existingCaps.filter(cap => known.has(cap) && cap !== "thinking" && cap !== "always_thinking");
    const thinking = typeof edit.thinking === "string"
      ? edit.thinking
      : existingCaps.includes("always_thinking")
        ? "always"
        : existingCaps.includes("thinking")
          ? "toggle"
          : "none";
    const merged = [...nonThinking];
    if (thinking === "toggle") merged.push("thinking");
    if (thinking === "always") merged.push("always_thinking");
    merged.push(...custom);
    next.capabilities = merged;
  }
  if (edit.thinking === "always" || edit.thinking === "none") {
    delete next.adaptiveThinking;
    delete next.adaptive_thinking;
  } else if (typeof edit.adaptive_thinking === "boolean") {
    next.adaptiveThinking = edit.adaptive_thinking;
    delete next.adaptive_thinking;
  }
  if (edit.thinking === "none") {
    delete next.supportEfforts;
    delete next.support_efforts;
  } else if (Array.isArray(edit.support_efforts)) {
    next.supportEfforts = [...(edit.support_efforts as string[])];
    delete next.support_efforts;
  }
  if (typeof edit.max_context_size === "number") {
    next.maxContextSize = edit.max_context_size;
    delete next.max_context_size;
  }
  if (Object.hasOwn(edit, "max_output_size")) {
    delete next.max_output_size;
    if (edit.max_output_size === null) delete next.maxOutputSize;
    else next.maxOutputSize = edit.max_output_size;
  }
  return next;
}

function applyOfficialPutToConfig(
  activeConfig: { providers: Record<string, Record<string, unknown>>; models: Record<string, Model> },
  providerId: string,
  body: { new_id?: string; models: Array<Record<string, unknown>> },
) {
  const targetId = typeof body.new_id === "string" && body.new_id.trim() ? body.new_id.trim() : providerId;
  if (targetId !== providerId) {
    activeConfig.providers[targetId] = activeConfig.providers[providerId] ?? { type: "openai", base_url: "https://example.com/v1" };
    delete activeConfig.providers[providerId];
  }
  for (const key of Object.keys(activeConfig.models)) {
    if (key.startsWith(`${providerId}/`) || key.startsWith(`${targetId}/`)) delete activeConfig.models[key];
  }
  for (const item of body.models) {
    const modelId = String(item.model);
    const next: Model = { maxContextSize: item.max_context_size };
    if (typeof item.display_name === "string" && item.display_name) next.displayName = item.display_name;
    if (typeof item.max_output_size === "number") next.maxOutputSize = item.max_output_size;
    if (Array.isArray(item.capabilities) && item.capabilities.length) next.capabilities = [...item.capabilities];
    if (Array.isArray(item.support_efforts) && item.support_efforts.length) next.supportEfforts = [...item.support_efforts];
    if (typeof item.adaptive_thinking === "boolean") next.adaptiveThinking = item.adaptive_thinking;
    if (typeof item.default_effort === "string" && item.default_effort) next.defaultEffort = item.default_effort;
    if (typeof item.off_effort === "string" && item.off_effort) next.offEffort = item.off_effort;
    activeConfig.models[`${targetId}/${modelId}`] = next;
  }
}

function simulateBackendSaveOfficialForm(
  activeConfig: { providers: Record<string, Record<string, unknown>>; models: Record<string, Model> },
  providerId: string,
  payload: { new_id?: string; models: Array<Record<string, unknown>>; [key: string]: unknown },
  opening: Record<string, { raw?: Record<string, unknown>; merged?: Record<string, unknown> | null }> = {},
) {
  const merged = structuredClone(payload);
  const mergedModels: Record<string, ReturnType<typeof wireSnapshotOf>> = {};
  for (const item of merged.models) {
    if (!item || typeof item !== "object") continue;
    const modelId = String(item.model ?? "").trim();
    if (!modelId) continue;
    const qualified = `${providerId}/${modelId}`;
    const stored = Object.hasOwn(activeConfig.models, qualified)
      ? activeConfig.models[qualified]
      : (Object.hasOwn(activeConfig.models, modelId) ? activeConfig.models[modelId] : null);
    if (stored) {
      const storedWire = wireSnapshotOf(stored);
      const storedOutput = (stored.maxOutputSize ?? stored.max_output_size) as number | undefined;
      const nextContext = Number(item.max_context_size ?? item.maxContextSize);
      if (!hasWireKey(item, "max_output_size", "maxOutputSize")) {
        if (typeof storedOutput === "number" && Number.isSafeInteger(storedOutput) && storedOutput > 0
          && Number.isSafeInteger(nextContext) && storedOutput <= nextContext) {
          item.max_output_size = storedOutput;
        }
      }
      const rawSnap = wireSnapshotOf(item);
      const openEntry = Object.hasOwn(opening, modelId) ? opening[modelId] : undefined;
      if (!hasWireKey(item, "capabilities") || isFieldUnchangedFromOpening(openEntry, "capabilities", rawSnap.capabilities)) {
        if (storedWire.capabilities.length) item.capabilities = [...storedWire.capabilities];
        else delete item.capabilities;
      }
      if (!hasWireKey(item, "support_efforts", "supportEfforts") || isFieldUnchangedFromOpening(openEntry, "support_efforts", rawSnap.support_efforts)) {
        delete item.supportEfforts;
        if (storedWire.support_efforts.length) item.support_efforts = [...storedWire.support_efforts];
        else delete item.support_efforts;
      }
      if (!hasWireKey(item, "adaptive_thinking", "adaptiveThinking") || isFieldUnchangedFromOpening(openEntry, "adaptive_thinking", rawSnap.adaptive_thinking)) {
        delete item.adaptiveThinking;
        // Mirror mergeOfficialFormExistingModel when the edited mode loses the toggle.
        const removedToggle = storedWire.capabilities.includes("thinking") && !cleanWireList(item.capabilities).includes("thinking");
        if (typeof storedWire.adaptive_thinking === "boolean" && !(removedToggle && storedWire.adaptive_thinking)) {
          item.adaptive_thinking = storedWire.adaptive_thinking;
        } else delete item.adaptive_thinking;
      }
      if (!hasWireKey(item, "default_effort", "defaultEffort") || isFieldUnchangedFromOpening(openEntry, "default_effort", rawSnap.default_effort)) {
        delete item.defaultEffort;
        if (storedWire.default_effort) item.default_effort = storedWire.default_effort;
        else delete item.default_effort;
      }
      if (!hasWireKey(item, "off_effort", "offEffort") || isFieldUnchangedFromOpening(openEntry, "off_effort", rawSnap.off_effort)) {
        delete item.offEffort;
        if (storedWire.off_effort) item.off_effort = storedWire.off_effort;
        else delete item.off_effort;
      }
    }
    mergedModels[modelId] = wireSnapshotOf(item);
  }
  applyOfficialPutToConfig(activeConfig, providerId, merged);
  return {
    merged,
    result: {
      data: { status: "ok", providerId: typeof merged.new_id === "string" && merged.new_id.trim() ? merged.new_id.trim() : providerId },
      mergedModels,
    },
  };
}

function loadFixture(
  request?: (action: string, payload?: Record<string, unknown>) => Promise<unknown>,
  providerId = "team",
  env: FixtureEnv = {},
) {
  const doc = createMiniDocument();
  const dispatchedEvents: string[] = [];
  const windowListeners = new Map<string, Set<EventListenerOrEventListenerObject>>();
  const windowTarget = new EventTarget();
  const origAdd = windowTarget.addEventListener.bind(windowTarget);
  const origRemove = windowTarget.removeEventListener.bind(windowTarget);
  const origDispatch = windowTarget.dispatchEvent.bind(windowTarget);
  windowTarget.addEventListener = (type, listener, options) => {
    if (listener) {
      const set = windowListeners.get(type) ?? new Set();
      set.add(listener);
      windowListeners.set(type, set);
    }
    origAdd(type, listener, options);
  };
  windowTarget.removeEventListener = (type, listener, options) => {
    if (listener) windowListeners.get(type)?.delete(listener);
    origRemove(type, listener, options);
  };
  windowTarget.dispatchEvent = (event: Event) => {
    dispatchedEvents.push(event.type);
    return origDispatch(event);
  };

  let observerCreated = 0;
  let observerActive = 0;
  let observerObserveCalls = 0;
  let observerDisconnectCalls = 0;
  const activeObserverCallbacks = new Set<(records: unknown[]) => void>();
  class TrackedMutationObserver {
    #cb: (records: unknown[]) => void;
    #observing = false;
    constructor(cb: (records: unknown[]) => void) {
      observerCreated += 1;
      this.#cb = cb;
    }
    observe() {
      observerObserveCalls += 1;
      if (!this.#observing) {
        this.#observing = true;
        observerActive += 1;
        activeObserverCallbacks.add(this.#cb);
      }
    }
    disconnect() {
      observerDisconnectCalls += 1;
      if (this.#observing) {
        this.#observing = false;
        observerActive -= 1;
        activeObserverCallbacks.delete(this.#cb);
      }
    }
  }
  const triggerMutations = (records: unknown[] = []) => {
    for (const cb of [...activeObserverCallbacks]) cb(records);
  };

  const calls: Action[] = [];
  const fetchCalls: Array<{ url: string; init?: Record<string, unknown> }> = [];
  const saveCalls: SaveOfficialFormCall[] = [];
  const config = {
    providers: { [providerId]: { type: "openai", base_url: "https://example.com/v1" } } as Record<string, Record<string, unknown>>,
    models: {
      [`${providerId}/family/alpha`]: {
        maxContextSize: 262144,
        capabilities: ["audio_in", "image_in", "tool_use", "thinking"],
        supportEfforts: ["no", "high", "high"],
        adaptiveThinking: true,
      },
      [`${providerId}/beta`]: { max_context_size: 65536, max_output_size: 1024 },
    } as Record<string, Model>,
  };
  let officialConfig: Record<string, unknown> | null = env.officialConfig === undefined
    ? structuredClone(config)
    : env.officialConfig;
  let fetchResponder: ((url: string, init?: Record<string, unknown>) => Promise<{ ok: boolean; status: number; clone?: () => unknown; json?: () => Promise<unknown> }>) | null = null;
  const baseFetch = async (input: unknown, init?: Record<string, unknown>) => {
    const url = typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : String((input as { url?: string } | null)?.url ?? "");
    fetchCalls.push({ url, init: init ? { ...init } : undefined });
    if (fetchResponder) return fetchResponder(url, init);
    return { ok: true, status: 200, json: async () => ({ status: "ok" }) };
  };
  const location = env.location === undefined
    ? { href: "http://127.0.0.1:54321/settings/providers", origin: "http://127.0.0.1:54321", search: "" }
    : env.location;

  class FakeCustomEvent extends Event {
    detail: unknown;
    constructor(type: string, init?: { detail?: unknown }) {
      super(type);
      this.detail = init?.detail;
    }
  }

  const sandbox: Record<string, unknown> = {
    document: doc,
    window: windowTarget,
    URL,
    URLSearchParams,
    Request,
    DOMException,
    AbortController,
    AbortSignal,
    fetch: baseFetch,
    Event,
    CustomEvent: FakeCustomEvent,
    setTimeout,
    clearTimeout,
    MutationObserver: TrackedMutationObserver,
  };
  if (location !== null) sandbox.location = location;
  if (env.provideResponse) sandbox.Response = Response;
  if (typeof env.sessionStorage === "function") {
    const thrower = env.sessionStorage;
    Object.defineProperty(sandbox, "sessionStorage", {
      configurable: true,
      get() {
        return thrower();
      },
    });
  } else if (env.sessionStorage !== undefined) {
    sandbox.sessionStorage = env.sessionStorage;
  }

  const context = vm.createContext(sandbox);
  vm.runInContext(readFileSync("../internal/desktop/assets/provider_enhance.js", "utf8"), context);

  let failSaveOfficialFormError: Error | null = null;
  let saveOfficialFormOverride: ((payload: Record<string, unknown>, reqOptions?: { signal?: AbortSignal | null }) => Promise<unknown> | unknown) | null = null;
  let backendLock: Promise<void> = Promise.resolve();

  const resolveExpectedBoundOrigin = (): string => {
    const parseOrigin = (raw: unknown): string => {
      if (typeof raw !== "string" || !raw.trim()) return "";
      try {
        const parsed = new URL(raw.trim());
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
        return parsed.origin;
      } catch {
        return "";
      }
    };
    if (env.officialOrigin !== undefined) {
      const raw = typeof env.officialOrigin === "function" ? env.officialOrigin() : env.officialOrigin;
      return parseOrigin(raw);
    }
    const loc = location as { search?: string; href?: string; origin?: string } | null;
    if (loc?.search) {
      const q = new URLSearchParams(loc.search).get("kimi_origin");
      if (q) return parseOrigin(q);
    }
    if (typeof env.sessionStorage === "object" && env.sessionStorage !== null) {
      const stored = env.sessionStorage.getItem("kimi-desktop-server-origin");
      if (stored) return parseOrigin(stored);
    }
    if (loc?.origin && loc.origin !== "null") return parseOrigin(loc.origin);
    if (loc?.href) return parseOrigin(loc.href);
    return "";
  };

  const withBackendLock = async <T>(fn: () => Promise<T> | T, signal?: AbortSignal | null): Promise<T> => {
    const abortErr = () => signal?.reason ?? new DOMException("The operation was aborted.", "AbortError");
    if (signal?.aborted) throw abortErr();
    const prev = backendLock;
    let release!: () => void;
    backendLock = new Promise<void>(resolve => { release = resolve; });
    let abortedWhileQueued = false;
    let onAbort: (() => void) | undefined;
    try {
      if (signal) {
        await new Promise<void>((resolve, reject) => {
          onAbort = () => {
            abortedWhileQueued = true;
            reject(abortErr());
          };
          signal.addEventListener("abort", onAbort, { once: true });
          prev.then(() => {
            if (onAbort) signal.removeEventListener("abort", onAbort);
            resolve();
          });
        });
      } else {
        await prev;
      }
      if (signal?.aborted) throw abortErr();
      return await fn();
    } finally {
      if (onAbort) signal?.removeEventListener("abort", onAbort);
      if (abortedWhileQueued) prev.finally(() => release());
      else release();
    }
  };

  const enhanceOptions: Record<string, unknown> = {
    request: async (action: string, payload?: Record<string, unknown>, reqOptions?: { signal?: AbortSignal | null }) => {
      const signal = reqOptions?.signal ?? null;
      if (signal?.aborted) {
        throw signal.reason ?? new DOMException("The operation was aborted.", "AbortError");
      }
      calls.push(JSON.parse(JSON.stringify({ action, payload })) as Action);
      if (action === "providers.saveOfficialForm" && payload) {
        assert.equal(typeof payload.expectedOrigin, "string", "providers.saveOfficialForm must always include expectedOrigin");
        assert.ok(payload.expectedOrigin, "expectedOrigin must be non-empty");
        const boundOrigin = resolveExpectedBoundOrigin();
        if (boundOrigin) {
          assert.equal(payload.expectedOrigin, boundOrigin, "expectedOrigin must match the bound official origin");
        }
        return withBackendLock(async () => {
          if (signal?.aborted) throw signal.reason ?? new DOMException("The operation was aborted.", "AbortError");
          if (failSaveOfficialFormError) throw failSaveOfficialFormError;
          if (saveOfficialFormOverride) return await saveOfficialFormOverride(payload, reqOptions);
          const recorded: SaveOfficialFormCall = {
            providerId: String(payload.providerId),
            expectedOrigin: String(payload.expectedOrigin),
            payload: structuredClone(payload.payload) as SaveOfficialFormCall["payload"],
            opening: structuredClone(payload.opening ?? {}) as SaveOfficialFormCall["opening"],
            preserveCatalogImport: Boolean(payload.preserveCatalogImport),
          };
          const { merged, result } = simulateBackendSaveOfficialForm(
            config,
            recorded.providerId,
            recorded.payload,
            recorded.opening,
          );
          recorded.mergedPayload = merged;
          saveCalls.push(recorded);
          return result;
        }, signal);
      }
      if (action === "providers.updateModel" && payload) {
        return withBackendLock(() => (request ? request(action, payload) : {}), signal);
      }
      return request ? request(action, payload) : {};
    },
  };
  if (env.officialOrigin !== undefined) enhanceOptions.officialOrigin = env.officialOrigin;
  if (env.excludeOrigins !== undefined) enhanceOptions.excludeOrigins = env.excludeOrigins;
  if (env.readOfficialConfig !== null) {
    enhanceOptions.readOfficialConfig = env.readOfficialConfig ?? (() => officialConfig);
  }

  const enhance = context.createProviderEnhance(enhanceOptions) as {
    install(opts?: Record<string, unknown>): void;
    remove(): void;
    clearDecorations(): void;
    scan(): void;
    setEnabled(next: boolean): void;
  };

  function node(tag: string, className = "") {
    const element = doc.createElement(tag);
    element.className = className;
    return element;
  }

  const official = node("section", "ui-dialog");
  official.setAttribute("role", "dialog");
  const form = node("div", "pf");
  const field = node("div", "pf-field");
  const nameInput = node("input", "ui-input");
  nameInput.value = providerId;
  field.append(nameInput);
  const table = node("div", "pmt");
  const heading = node("div", "pmt-grid pmt-head");
  heading.append("模型 ID", "上下文", "移除");
  table.append(heading);
  function addRow(modelID: string) {
    const row = node("div", "pmt-grid");
    const id = node("input");
    id.value = modelID;
    const ctxInput = node("input");
    ctxInput.value = "128000";
    row.append(id, ctxInput, node("button"));
    table.append(row);
    return { row, idInput: id, ctxInput };
  }
  const alpha = addRow("family/alpha");
  const beta = addRow("beta");
  const backBtn = node("button", "pf-back");
  backBtn.textContent = "返回";
  const saveBtn = node("button", "ui-btn ui-btn-primary");
  saveBtn.textContent = "保存";
  form.append(backBtn, field, table, saveBtn);
  official.append(form);
  if (env.mountForm !== false) {
    doc.body.append(official);
  }

  doc.startWriteTracking();

  const installOpts: Record<string, unknown> = {};
  if (env.installReadOfficialConfig !== undefined) installOpts.readOfficialConfig = env.installReadOfficialConfig;
  if (env.installExcludeOrigins !== undefined) installOpts.excludeOrigins = env.installExcludeOrigins;
  if (env.installEnabled === null) {
    // Omit enabled option to test default enabled=false behavior.
  } else {
    installOpts.enabled = env.installEnabled ?? true;
  }
  enhance.install(Object.keys(installOpts).length > 0 ? installOpts : undefined);

  const countWindowListeners = () => {
    let total = 0;
    for (const set of windowListeners.values()) total += set.size;
    return total;
  };

  return {
    doc,
    window: windowTarget,
    context,
    baseFetch,
    fetchCalls,
    saveCalls,
    dispatchedEvents,
    setFetchResponder: (fn: typeof fetchResponder) => { fetchResponder = fn; },
    setSaveOfficialFormError: (err: Error | null) => { failSaveOfficialFormError = err; },
    setSaveOfficialFormOverride: (fn: typeof saveOfficialFormOverride) => { saveOfficialFormOverride = fn; },
    setOfficialConfig: (next: Record<string, unknown> | null) => { officialConfig = next; },
    request: enhanceOptions.request as (action: string, payload?: Record<string, unknown>) => Promise<unknown>,
    official,
    form,
    table,
    alpha,
    beta,
    backBtn,
    saveBtn,
    nameInput,
    config,
    calls,
    enhance,
    addRow,
    triggerMutations,
    observerStats: () => ({
      created: observerCreated,
      active: observerActive,
      observeCalls: observerObserveCalls,
      disconnectCalls: observerDisconnectCalls,
    }),
    countWindowListeners,
  };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 10));

test("provider_enhance.js compiles as a standalone non-ESM function with zero legacy UI or style code", () => {
  const source = readFileSync("../internal/desktop/assets/provider_enhance.js", "utf8");
  const factory = new Function(`${source}\nreturn createProviderEnhance;`)();
  assert.equal(typeof factory, "function");

  for (const forbidden of [
    "ensureStyle",
    "data-ekd-px-mount",
    "data-ekd-provider-enhance-style",
    "ekd-px-inspector",
    "decorateToolbar",
    "showDrawer",
    "runCatalogBackfill",
    "providers.modelSuggestion",
    "providers.updateModels",
    "config.get",
    "document.createElement",
    "export ",
    "import ",
  ]) {
    assert.equal(source.includes(forbidden), false, `slimmed provider_enhance.js must not contain ${forbidden}`);
  }
});

test("defaults to disabled (enabled=false) with zero fetch wrapping, zero MutationObserver, zero listeners, and zero DOM/RPC side effects", async () => {
  const fixture = loadFixture(undefined, "team", { installEnabled: null });
  const { doc, context, baseFetch, fetchCalls, saveCalls, calls, enhance, observerStats, countWindowListeners } = fixture;

  assert.equal(context.fetch, baseFetch, "default install must not wrap window.fetch");
  assert.equal(observerStats().created, 0, "default install must not construct MutationObserver");
  assert.equal(observerStats().active, 0, "default install must not observe DOM");
  assert.equal(countWindowListeners(), 0, "default install must not attach window event listeners");
  assert.equal(doc.getCreateCalls(), 0, "must never create DOM nodes");
  assert.equal(doc.getAttributeWrites(), 0, "must never write DOM attributes");
  assert.equal(doc.head.children.length, 0, "must never inject <style>");
  assert.equal(calls.length, 0, "must never invoke backend RPC while disabled");

  // Official PUT passes straight through untouched while disabled.
  const rawBody = JSON.stringify({ type: "openai", models: [{ model: "beta", max_context_size: 65536 }] });
  await context.fetch("http://127.0.0.1:54321/api/v1/providers/team", { method: "PUT", body: rawBody });
  assert.equal(saveCalls.length, 0);
  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0]!.init?.body, rawBody);

  // Explicit enabled=false stays completely inert as well.
  enhance.install({ enabled: false });
  enhance.scan();
  assert.equal(context.fetch, baseFetch);
  assert.equal(observerStats().active, 0);
  assert.equal(countWindowListeners(), 0);
  assert.equal(calls.length, 0);

  // Enabling activates observer + fetch + listeners without touching DOM or calling config.get.
  enhance.setEnabled(true);
  assert.notEqual(context.fetch, baseFetch);
  assert.equal(observerStats().active, 1);
  assert.equal(countWindowListeners(), 2);
  assert.equal(doc.getCreateCalls(), 0);
  assert.equal(doc.getAttributeWrites(), 0);
  assert.equal(doc.head.children.length, 0);
  assert.equal(calls.length, 0);

  // Disabling cleanly restores fetch, disconnects observer, removes listeners, and clears state.
  enhance.setEnabled(false);
  assert.equal(context.fetch, baseFetch);
  assert.equal(observerStats().active, 0);
  assert.equal(countWindowListeners(), 0);

  // clearDecorations is idempotent with zero DOM operations.
  enhance.clearDecorations();
  enhance.clearDecorations();
  assert.equal(doc.getCreateCalls(), 0);
  assert.equal(doc.getAttributeWrites(), 0);

  // remove() permanently disables the handle.
  enhance.remove();
  enhance.setEnabled(true);
  enhance.scan();
  assert.equal(context.fetch, baseFetch);
  assert.equal(observerStats().active, 0);
  assert.equal(countWindowListeners(), 0);
});

test("maintains zero DOM and style injection across MutationObserver ticks, saves, and lifecycle transitions", async () => {
  const fixture = loadFixture(undefined, "team", { mountForm: false, installEnabled: true });
  const { doc, context, official, form, table, enhance, triggerMutations, saveCalls, calls } = fixture;

  // Unrelated DOM mutations outside dialogs must be ignored without writing DOM or issuing RPCs.
  doc.stopWriteTracking();
  const chatMsg = doc.createElement("div");
  chatMsg.className = "a-msg";
  doc.body.append(chatMsg);
  doc.startWriteTracking();
  triggerMutations([{ type: "childList", target: doc.body, addedNodes: [chatMsg], removedNodes: [] }]);
  await settle();
  assert.equal(doc.getCreateCalls(), 0);
  assert.equal(doc.getAttributeWrites(), 0);
  assert.equal(calls.length, 0);

  // Mount official provider edit form and notify MutationObserver.
  doc.stopWriteTracking();
  doc.body.append(official);
  doc.startWriteTracking();
  triggerMutations([{ type: "childList", target: doc.body, addedNodes: [official], removedNodes: [] }]);
  await settle();

  const res = await context.fetch("http://127.0.0.1:54321/api/v1/providers/team", {
    method: "PUT",
    body: JSON.stringify({
      type: "openai",
      models: [{ model: "beta", max_context_size: 65536, display_name: "Beta Saved" }],
    }),
  });
  assert.equal(res.ok, true);
  assert.equal(saveCalls.length, 1);
  assert.equal(saveCalls[0]!.mergedPayload!.models[0]!.max_output_size, 1024);

  enhance.clearDecorations();
  enhance.setEnabled(false);
  enhance.setEnabled(true);
  enhance.remove();

  assert.equal(doc.getCreateCalls(), 0, "provider_enhance must never create any DOM node");
  assert.equal(doc.getAttributeWrites(), 0, "provider_enhance must never mutate any DOM attribute");
  assert.equal(doc.head.children.length, 0, "provider_enhance must never inject any <style>");
  assert.equal(doc.querySelectorAll("style, [data-ekd-px-mount], [data-ekd-provider-enhance-style], #ekd-px-inspector").length, 0);
  assert.equal(table.getAttribute("data-ekd-px-table"), null);
  assert.equal(form.querySelector("[data-ekd-px-mount]"), null);
  assert.equal(calls.filter(c => c.action === "config.get").length, 0);
});

test("merges max_output_size, capabilities, and thinking atomically via providers.saveOfficialForm and dispatches ekd:official-config-changed", async () => {
  const fixture = loadFixture();
  const { context, config, calls, fetchCalls, saveCalls, dispatchedEvents, enhance } = fixture;

  // Simulate kimicode-plus.model-config updating alpha while the official ProviderForm is already open.
  config.models["team/family/alpha"] = applyTestModelEdit(config.models["team/family/alpha"]!, {
    capabilities: ["image_in", "video_in"],
    thinking: "always",
    max_context_size: 393216,
    max_output_size: 131072,
  });

  // Official ProviderForm submits its stale opening capabilities and omits max_output_size.
  const officialBody = {
    type: "openai",
    base_url: "https://example.com/v1",
    models: [
      {
        model: "family/alpha",
        max_context_size: 393216,
        display_name: "Alpha Official",
        capabilities: ["audio_in", "image_in", "tool_use", "thinking"],
        support_efforts: ["no", "high", "high"],
        adaptive_thinking: true,
      },
      {
        model: "beta",
        max_context_size: 65536,
        display_name: "Beta Official",
      },
      {
        model: "gamma",
        max_context_size: 32768,
        display_name: "Brand New",
      },
    ],
  };

  const response = await context.fetch("http://127.0.0.1:54321/api/v1/providers/team", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(officialBody),
  });
  assert.equal(response.ok, true);
  assert.equal(response.status, 200);
  const envelope = await response.json() as { code: number; msg: string; data: { status: string; providerId: string } };
  assert.equal(envelope.code, 0);
  assert.equal(envelope.msg, "");
  assert.equal(envelope.data.providerId, "team");

  assert.equal(calls.filter(call => call.action === "providers.updateModels").length, 0);
  assert.equal(fetchCalls.length, 0, "intercepted official PUT must route through providers.saveOfficialForm instead of baseFetch");
  assert.equal(saveCalls.length, 1);
  assert.equal(
    dispatchedEvents.filter(type => type === "ekd:official-config-changed").length,
    1,
    "successful merged save must dispatch ekd:official-config-changed for model-config sync",
  );

  const sent = saveCalls[0]!.mergedPayload!;
  const sentAlpha = sent.models.find(item => item.model === "family/alpha")!;
  const sentBeta = sent.models.find(item => item.model === "beta")!;
  const sentGamma = sent.models.find(item => item.model === "gamma")!;

  assert.equal(sentAlpha.display_name, "Alpha Official");
  assert.equal(sentAlpha.max_context_size, 393216);
  assert.equal(sentAlpha.max_output_size, 131072);
  assert.deepEqual(sentAlpha.capabilities, ["image_in", "video_in", "always_thinking", "audio_in"]);
  assert.equal(Object.hasOwn(sentAlpha, "adaptive_thinking"), false, "cleared adaptive_thinking must be deleted from stale copy");
  assert.equal(sentBeta.display_name, "Beta Official");
  assert.equal(sentBeta.max_output_size, 1024);
  assert.equal(Object.hasOwn(sentGamma, "max_output_size"), false, "brand-new model must not be mutated");
  assert.equal(config.models["team/family/alpha"]?.maxOutputSize, 131072);
  assert.equal(config.models["team/beta"]?.maxOutputSize, 1024);
  enhance.remove();
});

test("preserves external config edits and clearings across ekd:config-saved/ekd:official-config-changed and clears stale opening on form close", async () => {
  const fixture = loadFixture();
  const { window, context, form, config, fetchCalls, saveCalls, setOfficialConfig, enhance } = fixture;

  // External entry clears beta.maxOutputSize, replaces alpha capabilities, clears adaptive/efforts, and sets default/off effort.
  config.models["team/beta"] = { maxContextSize: 65536 };
  config.models["team/family/alpha"] = {
    maxContextSize: 131072,
    capabilities: ["video_in"],
    defaultEffort: "medium",
    offEffort: "none",
  };
  window.dispatchEvent(new Event("ekd:official-config-changed"));
  window.dispatchEvent(new Event("ekd:config-saved"));
  await settle();

  // Official PUT still carries stale form-open copy; authoritative external changes and clearings must win.
  await context.fetch("http://127.0.0.1:54321/api/v1/providers/team", {
    method: "PUT",
    body: JSON.stringify({
      type: "openai",
      models: [
        {
          model: "family/alpha",
          max_context_size: 131072,
          display_name: "Alpha Kept",
          capabilities: ["audio_in", "image_in", "tool_use", "thinking"],
          support_efforts: ["no", "high", "high"],
          adaptive_thinking: true,
        },
        {
          model: "beta",
          max_context_size: 65536,
          display_name: "Beta Kept",
        },
      ],
    }),
  });
  assert.equal(fetchCalls.length, 0);
  const sent1 = saveCalls[0]!.mergedPayload!;
  const alpha1 = sent1.models.find(item => item.model === "family/alpha")!;
  const beta1 = sent1.models.find(item => item.model === "beta")!;
  assert.deepEqual(alpha1.capabilities, ["video_in"]);
  assert.equal(Object.hasOwn(alpha1, "adaptive_thinking"), false);
  assert.equal(Object.hasOwn(alpha1, "support_efforts"), false);
  assert.equal(alpha1.default_effort, "medium");
  assert.equal(alpha1.off_effort, "none");
  assert.equal(Object.hasOwn(beta1, "max_output_size"), false, "external clearing of maxOutputSize must never be resurrected");

  // External entry sets a new beta.maxOutputSize before another official PUT -> preserved.
  config.models["team/beta"] = { maxContextSize: 65536, maxOutputSize: 4096 };
  await context.fetch("http://127.0.0.1:54321/api/v1/providers/team", {
    method: "PUT",
    body: JSON.stringify({
      type: "openai",
      models: [{ model: "beta", max_context_size: 65536 }],
    }),
  });
  assert.equal(saveCalls[1]!.mergedPayload!.models[0]!.max_output_size, 4096);

  // Closing the form and firing ekd:config-saved drops stale opening snapshots cleanly.
  form.remove();
  setOfficialConfig(null);
  window.dispatchEvent(new Event("ekd:config-saved"));
  await context.fetch("http://127.0.0.1:54321/api/v1/providers/team", {
    method: "PUT",
    body: JSON.stringify({
      type: "openai",
      models: [{ model: "beta", max_context_size: 65536 }],
    }),
  });
  assert.deepEqual(saveCalls[2]!.opening, {}, "opening snapshot must be cleared once the form closes");
  enhance.remove();
});

test("omits oversized max_output_size when context shrinks and respects explicit official capability edits", async () => {
  const fixture = loadFixture(undefined, "team", {
    location: { href: "http://localhost:54321/settings/providers", origin: "http://localhost:54321", search: "" },
  });
  const { context, fetchCalls, saveCalls, enhance } = fixture;

  await context.fetch("http://localhost:54321/api/v1/providers/team", {
    method: "PUT",
    body: JSON.stringify({
      type: "openai",
      models: [
        { model: "beta", max_context_size: 512 },
        {
          model: "family/alpha",
          max_context_size: 262144,
          capabilities: ["image_in", "video_in"],
          support_efforts: ["low", "high"],
          adaptive_thinking: false,
        },
      ],
    }),
  });

  assert.equal(fetchCalls.length, 0);
  const sent = saveCalls[0]!.mergedPayload!;
  const beta = sent.models.find(item => item.model === "beta")!;
  const alpha = sent.models.find(item => item.model === "family/alpha")!;
  assert.equal(Object.hasOwn(beta, "max_output_size"), false, "must omit max_output_size exceeding new max_context_size");
  assert.deepEqual(alpha.capabilities, ["image_in", "video_in"], "must respect explicit official capability changes");
  assert.deepEqual(alpha.support_efforts, ["low", "high"]);
  assert.equal(alpha.adaptive_thinking, false);
  enhance.remove();
});

test("serializes concurrent official PUT and providers.updateModel clearing max_output_size without resurrecting cleared value", async () => {
  let releaseUpdateModel!: () => void;
  const updateEntered = new Promise<void>(resolve => { releaseUpdateModel = resolve; });
  let allowUpdateCommit!: () => void;
  const updateCommitGate = new Promise<void>(resolve => { allowUpdateCommit = resolve; });

  let activeConfig: { providers: Record<string, Record<string, unknown>>; models: Record<string, Model> };
  const fixture = loadFixture(async (action, payload) => {
    if (action === "providers.updateModel" && payload) {
      releaseUpdateModel();
      await updateCommitGate;
      const key = String(payload.model);
      activeConfig.models[key] = applyTestModelEdit(activeConfig.models[key]!, payload.edit as Record<string, unknown>);
      return { key, model: structuredClone(activeConfig.models[key]) };
    }
    return {};
  });
  activeConfig = fixture.config;
  const { context, request, fetchCalls, saveCalls, enhance } = fixture;
  assert.equal(activeConfig.models["team/beta"]?.max_output_size, 1024);

  const clearPromise = request("providers.updateModel", {
    providerId: "team",
    model: "team/beta",
    edit: { max_output_size: null },
  });
  await updateEntered;

  const putPromise = context.fetch("http://127.0.0.1:54321/api/v1/providers/team", {
    method: "PUT",
    body: JSON.stringify({
      type: "openai",
      models: [{ model: "beta", max_context_size: 65536, display_name: "Beta Concurrent" }],
    }),
  });

  allowUpdateCommit();
  const [, putResponse] = await Promise.all([clearPromise, putPromise]);
  assert.equal(putResponse.ok, true);
  assert.equal(fetchCalls.length, 0);
  assert.equal(saveCalls.length, 1);
  assert.equal(Object.hasOwn(saveCalls[0]!.mergedPayload!.models[0]!, "max_output_size"), false, "cleared 1024 must never be resurrected");
  assert.equal(activeConfig.models["team/beta"]?.maxOutputSize, undefined);
  assert.equal(activeConfig.models["team/beta"]?.max_output_size, undefined);
  enhance.remove();
});

test("captures Pinia snapshot synchronously, handles 1.5.0 forms and routed models, ignores hidden/.ap forms, and never calls config.get", async () => {
  // 1. Pinia cache at form open vs newer backend config.
  const piniaConfig: Record<string, unknown> = {
    providers: { team: { type: "openai", base_url: "https://example.com/v1" } },
    models: { "team/beta": { maxContextSize: 65536, capabilities: [] } },
  };
  const fixture = loadFixture(undefined, "team", { readOfficialConfig: () => piniaConfig });
  fixture.config.models["team/beta"] = {
    maxContextSize: 65536,
    maxOutputSize: 1024,
    capabilities: ["video_in"],
    supportEfforts: ["high"],
    adaptiveThinking: true,
    defaultEffort: "high",
    offEffort: "low",
  };

  const omittedRes = await fixture.context.fetch("http://127.0.0.1:54321/api/v1/providers/team", {
    method: "PUT",
    body: JSON.stringify({
      type: "openai",
      models: [{ model: "beta", max_context_size: 65536, display_name: "Beta Omitted" }],
    }),
  });
  assert.equal(omittedRes.ok, true);
  assert.deepEqual(fixture.saveCalls[0]!.opening.beta?.raw.capabilities, []);
  const mergedOmitted = fixture.saveCalls[0]!.mergedPayload!.models[0]!;
  assert.deepEqual(mergedOmitted.capabilities, ["video_in"]);
  assert.deepEqual(mergedOmitted.support_efforts, ["high"]);
  assert.equal(mergedOmitted.adaptive_thinking, true);
  assert.equal(mergedOmitted.default_effort, "high");
  assert.equal(mergedOmitted.off_effort, "low");
  assert.equal(mergedOmitted.max_output_size, 1024);
  assert.equal(fixture.calls.filter(c => c.action === "config.get").length, 0);

  const explicitRes = await fixture.context.fetch("http://127.0.0.1:54321/api/v1/providers/team", {
    method: "PUT",
    body: JSON.stringify({
      type: "openai",
      models: [{ model: "beta", max_context_size: 65536, capabilities: ["image_in", "video_in"] }],
    }),
  });
  assert.equal(explicitRes.ok, true);
  assert.deepEqual(fixture.saveCalls[1]!.mergedPayload!.models[0]!.capabilities, ["image_in", "video_in"]);
  fixture.enhance.remove();

  // 2. When readOfficialConfig is unavailable, opening stays empty and omitted capabilities still preserve stored values.
  const noPiniaFixture = loadFixture(undefined, "team", { readOfficialConfig: null });
  noPiniaFixture.config.models["team/beta"] = { maxContextSize: 65536, capabilities: ["video_in"] };
  await noPiniaFixture.context.fetch("http://127.0.0.1:54321/api/v1/providers/team", {
    method: "PUT",
    body: JSON.stringify({
      type: "openai",
      models: [{ model: "beta", max_context_size: 65536 }],
    }),
  });
  assert.deepEqual(noPiniaFixture.saveCalls[0]!.opening, {});
  assert.deepEqual(noPiniaFixture.saveCalls[0]!.mergedPayload!.models[0]!.capabilities, ["video_in"]);
  assert.equal(noPiniaFixture.calls.filter(c => c.action === "config.get").length, 0);
  noPiniaFixture.enhance.remove();

  // 3. install({ readOfficialConfig }) hook captures Pinia synchronously and handles 1.5.0 edit form without .pf-back + routed models.
  let readCalls = 0;
  const routedConfig = {
    providers: {
      magpie: { base_url: "http://127.0.0.1:3425/v1" },
      "magpie-route-chat": { base_url: "http://127.0.0.1:3425/v1" },
    },
    models: {
      "magpie/auto/gemini-4-neon": {
        provider: "magpie",
        model: "auto/gemini-4-neon",
        maxContextSize: 500000,
        capabilities: ["thinking", "image_in"],
      },
      "magpie/group/glm-5-3-flash": {
        provider: "magpie-route-chat",
        model: "group/glm-5-3-flash",
        maxContextSize: 500000,
        maxOutputSize: 131072,
        capabilities: ["thinking", "image_in", "tool_use"],
      },
    },
  };
  const routedFixture = loadFixture(undefined, "magpie-route-chat", {
    readOfficialConfig: null,
    installReadOfficialConfig: () => {
      readCalls += 1;
      return routedConfig;
    },
  });
  // Replace .pf-back with 1.5.0 .pf-head-sticky > .pf-nav and prepend hidden + .ap forms.
  routedFixture.doc.stopWriteTracking();
  routedFixture.backBtn.remove();
  const brand = routedFixture.doc.createElement("div");
  brand.className = "pf-brand pf-head-sticky";
  const nav = routedFixture.doc.createElement("button");
  nav.className = "pf-nav";
  brand.append(nav);
  routedFixture.form.children.unshift(brand);
  brand.parentElement = routedFixture.form;
  brand.isConnected = true;
  nav.isConnected = true;

  const ap = routedFixture.doc.createElement("div");
  ap.className = "ap";
  const hiddenPf = routedFixture.doc.createElement("div");
  hiddenPf.className = "pf";
  hiddenPf.setAttribute("style", "display: none;");
  const hiddenTable = routedFixture.doc.createElement("div");
  hiddenTable.className = "pmt";
  hiddenPf.append(hiddenTable);
  ap.append(hiddenPf);
  routedFixture.form.before(ap);
  routedFixture.doc.startWriteTracking();

  routedFixture.enhance.clearDecorations();
  routedFixture.enhance.scan();
  assert.ok(readCalls >= 1);

  await routedFixture.context.fetch("http://127.0.0.1:54321/api/v1/providers/magpie-route-chat", {
    method: "PUT",
    body: JSON.stringify({
      type: "openai",
      models: [{ model: "group/glm-5-3-flash", max_context_size: 500000 }],
    }),
  });
  assert.deepEqual(
    routedFixture.saveCalls[0]!.opening["group/glm-5-3-flash"]?.raw.capabilities,
    ["thinking", "image_in", "tool_use"],
  );
  assert.equal(
    Object.hasOwn(routedFixture.saveCalls[0]!.opening, "auto/gemini-4-neon"),
    false,
    "model owned by sibling provider magpie must not leak into magpie-route-chat opening snapshot",
  );
  assert.equal(routedFixture.doc.getCreateCalls(), 0);
  routedFixture.enhance.remove();
});

test("supports consecutive official PUTs, provider rename new_id, strict route/origin passthrough, fail-closed error envelope, and fetch restoration", async () => {
  const fixture = loadFixture();
  const {
    context,
    baseFetch,
    fetchCalls,
    saveCalls,
    setSaveOfficialFormError,
    setSaveOfficialFormOverride,
    config,
    calls,
    enhance,
  } = fixture;

  // 1. Official PUT #1 renames provider team -> team-v2 and adds gamma.
  const renameRes = await context.fetch("http://127.0.0.1:54321/api/v1/providers/team", {
    method: "PUT",
    body: JSON.stringify({
      type: "openai",
      new_id: "team-v2",
      models: [
        {
          model: "family/alpha",
          max_context_size: 262144,
          capabilities: ["audio_in", "image_in", "tool_use", "thinking"],
          support_efforts: ["no", "high", "high"],
          adaptive_thinking: true,
        },
        { model: "beta", max_context_size: 65536 },
        { model: "gamma", max_context_size: 32768 },
      ],
    }),
  });
  assert.equal(renameRes.ok, true);
  assert.equal(fetchCalls.length, 0);
  assert.equal(config.models["team-v2/beta"]?.maxOutputSize, 1024);

  // 2. Subsequent external edit followed by consecutive official PUT #2 without closing form.
  config.models["team-v2/gamma"] = {
    maxContextSize: 32768,
    maxOutputSize: 2048,
    capabilities: ["image_in", "thinking"],
  };
  config.models["team-v2/family/alpha"] = {
    maxContextSize: 262144,
    maxOutputSize: 16384,
    capabilities: ["audio_in", "image_in", "always_thinking"],
  };
  await context.fetch("http://127.0.0.1:54321/api/v1/providers/team-v2", {
    method: "PUT",
    body: JSON.stringify({
      type: "openai",
      models: [
        {
          model: "family/alpha",
          max_context_size: 262144,
          display_name: "Alpha Second Save",
          capabilities: ["audio_in", "image_in", "tool_use", "thinking"],
          support_efforts: ["no", "high", "high"],
          adaptive_thinking: true,
        },
        { model: "beta", max_context_size: 65536, display_name: "Beta Second Save" },
        { model: "gamma", max_context_size: 32768, display_name: "Gamma Second Save" },
      ],
    }),
  });
  const sentSecond = saveCalls[1]!.mergedPayload!;
  const gamma2 = sentSecond.models.find(item => item.model === "gamma")!;
  const alpha2 = sentSecond.models.find(item => item.model === "family/alpha")!;
  assert.equal(gamma2.max_output_size, 2048);
  assert.deepEqual(gamma2.capabilities, ["image_in", "thinking"]);
  assert.equal(alpha2.max_output_size, 16384);
  assert.deepEqual(alpha2.capabilities, ["audio_in", "image_in", "always_thinking"]);
  assert.equal(Object.hasOwn(alpha2, "adaptive_thinking"), false);

  // 3. Fail-closed Daemon error envelope when providers.saveOfficialForm fails or returns non-object.
  config.models["team-v2/beta"] = { maxContextSize: 65536 };
  const fetchCountBeforeFail = fetchCalls.length;
  setSaveOfficialFormError(new Error("bridge busy"));
  const abortRes = await context.fetch("http://127.0.0.1:54321/api/v1/providers/team-v2", {
    method: "PUT",
    body: JSON.stringify({ type: "openai", models: [{ model: "beta", max_context_size: 65536 }] }),
  });
  assert.equal(fetchCalls.length, fetchCountBeforeFail, "must not fall back to baseFetch on saveOfficialForm error");
  assert.equal(abortRes.ok, false);
  assert.equal(abortRes.status, 503);
  assert.equal(abortRes.statusText, "Service Unavailable");
  assert.match(String(abortRes.headers.get("Content-Type")), /application\/json/i);
  const envelopeFromText = JSON.parse(await abortRes.clone().text()) as { code: number; msg: string; data: unknown };
  const envelopeFromJson = await abortRes.json() as { code: number; msg: string; data: unknown };
  assert.equal(envelopeFromText.code, 50300);
  assert.equal(envelopeFromText.msg, "bridge busy");
  assert.equal(envelopeFromText.data, null);
  assert.equal(envelopeFromJson.code, envelopeFromText.code);
  assert.equal(envelopeFromJson.msg, envelopeFromText.msg);
  assert.equal(envelopeFromJson.data, envelopeFromText.data);

  setSaveOfficialFormError(Object.assign(new Error("provider conflict"), { status: 409, kapCode: 40901 }));
  const conflictRes = await context.fetch("http://127.0.0.1:54321/api/v1/providers/team-v2", {
    method: "PUT",
    body: JSON.stringify({ type: "openai", models: [{ model: "beta", max_context_size: 65536 }] }),
  });
  assert.equal(conflictRes.status, 409);
  const conflictBody = await conflictRes.json() as { code: number; msg: string; data: unknown };
  assert.equal(conflictBody.code, 40901);
  assert.equal(conflictBody.msg, "provider conflict");
  assert.equal(conflictBody.data, null);
  setSaveOfficialFormError(null);

  setSaveOfficialFormOverride(() => null);
  const badResultRes = await context.fetch("http://127.0.0.1:54321/api/v1/providers/team-v2", {
    method: "PUT",
    body: JSON.stringify({ type: "openai", models: [{ model: "beta", max_context_size: 65536 }] }),
  });
  assert.equal(fetchCalls.length, fetchCountBeforeFail);
  assert.equal(badResultRes.status, 503);
  assert.match((await badResultRes.json()).msg, /无法读取或合并最新增强模型配置/);
  setSaveOfficialFormOverride(null);

  const saveCountBeforeRetry = saveCalls.length;
  const retryRes = await context.fetch("http://127.0.0.1:54321/api/v1/providers/team-v2", {
    method: "PUT",
    body: JSON.stringify({ type: "openai", models: [{ model: "beta", max_context_size: 65536 }] }),
  });
  assert.equal(retryRes.ok, true);
  assert.equal(saveCalls.length, saveCountBeforeRetry + 1);
  assert.equal(Object.hasOwn(saveCalls[saveCountBeforeRetry]!.mergedPayload!.models[0]!, "max_output_size"), false);

  // 4. Non-matching routes, origins, proxy paths, managed providers, and non-PUT methods pass straight through.
  const rpcCallsBefore = calls.filter(call => call.action === "providers.saveOfficialForm").length;
  const rawPassBody = JSON.stringify({ models: [{ model: "beta", max_context_size: 65536 }] });
  const passthroughUrls: Array<[string, string]> = [
    ["PUT", "http://127.0.0.1:54321/providers/team-v2"],
    ["PUT", "http://127.0.0.1:59999/api/v1/providers/team-v2"],
    ["PUT", "http://localhost:54321/api/v1/providers/team-v2"],
    ["PUT", "http://127.0.0.1:54321/api/v1/hosts/h1/proxy/api/v1/providers/team-v2"],
    ["PUT", "https://api.example.com/api/v1/providers/team-v2"],
    ["PUT", "http://127.0.0.1:54321/api/v1/providers/team-v2/models"],
    ["PUT", "http://127.0.0.1:54321/api/v1/providers/managed%3Akimi-code"],
    ["POST", "http://127.0.0.1:54321/api/v1/providers/team-v2"],
  ];
  const callsBeforePassthrough = fetchCalls.length;
  for (const [method, url] of passthroughUrls) {
    await context.fetch(url, { method, body: rawPassBody });
  }
  assert.equal(calls.filter(call => call.action === "providers.saveOfficialForm").length, rpcCallsBefore);
  assert.equal(fetchCalls.length, callsBeforePassthrough + passthroughUrls.length);
  for (let i = 0; i < passthroughUrls.length; i += 1) {
    assert.equal(fetchCalls[callsBeforePassthrough + i]!.init?.body, rawPassBody);
  }

  // 5. setEnabled(false) and remove() cleanly restore original fetch.
  assert.notEqual(context.fetch, baseFetch);
  enhance.setEnabled(false);
  assert.equal(context.fetch, baseFetch);
  enhance.setEnabled(true);
  assert.notEqual(context.fetch, baseFetch);
  enhance.remove();
  assert.equal(context.fetch, baseFetch);
});

test("binds official origin via ?kimi_origin=, sessionStorage, location.href fallback, honors excludeOrigins, and uses global Response", async () => {
  const rawBody = JSON.stringify({ type: "openai", models: [{ model: "beta", max_context_size: 65536 }] });

  // 1. ?kimi_origin= with trailing /v1/ takes precedence over location and returns global Response.
  const queryFixture = loadFixture(undefined, "team", {
    location: {
      href: "http://127.0.0.1:5173/settings?kimi_origin=http%3A%2F%2F127.0.0.1%3A58627%2Fv1%2F",
      origin: "http://127.0.0.1:5173",
      search: "?kimi_origin=http%3A%2F%2F127.0.0.1%3A58627%2Fv1%2F",
    },
    provideResponse: true,
  });
  const okRes = await queryFixture.context.fetch("http://127.0.0.1:58627/api/v1/providers/team", { method: "PUT", body: rawBody });
  assert.equal(okRes instanceof Response, true);
  assert.equal(okRes.status, 200);
  assert.equal((await okRes.json()).code, 0);
  assert.equal(queryFixture.saveCalls.length, 1);
  assert.equal(queryFixture.saveCalls[0]!.mergedPayload!.models[0]!.max_output_size, 1024);
  assert.equal(queryFixture.fetchCalls.length, 0);

  await queryFixture.context.fetch("http://127.0.0.1:5173/api/v1/providers/team", { method: "PUT", body: rawBody });
  assert.equal(queryFixture.saveCalls.length, 1);
  assert.equal(queryFixture.fetchCalls.length, 1);
  queryFixture.enhance.remove();

  // 2. sessionStorage origin binding.
  const storageFixture = loadFixture(undefined, "team", {
    location: { href: "file:///index.html", origin: "null", search: "" },
    sessionStorage: { getItem: key => (key === "kimi-desktop-server-origin" ? "http://127.0.0.1:58628" : null) },
  });
  await storageFixture.context.fetch("http://127.0.0.1:58628/api/v1/providers/team", { method: "PUT", body: rawBody });
  assert.equal(storageFixture.saveCalls.length, 1);
  assert.equal(storageFixture.saveCalls[0]!.mergedPayload!.models[0]!.max_output_size, 1024);
  storageFixture.enhance.remove();

  // 3. excludeOrigins (both constructor and install options) prevents interception.
  const excludedFixture = loadFixture(undefined, "team", {
    location: { href: "http://127.0.0.1:58628/settings", origin: "http://127.0.0.1:58628", search: "" },
    excludeOrigins: ["http://127.0.0.1:58628/ekd/native/v1"],
  });
  await excludedFixture.context.fetch("http://127.0.0.1:58628/api/v1/providers/team", { method: "PUT", body: rawBody });
  assert.equal(excludedFixture.saveCalls.length, 0);
  assert.equal(excludedFixture.fetchCalls[0]!.init?.body, rawBody);
  excludedFixture.enhance.remove();

  const installExcludedFixture = loadFixture(undefined, "team", {
    location: { href: "http://127.0.0.1:58630/settings", origin: "http://127.0.0.1:58630", search: "" },
    installExcludeOrigins: ["http://127.0.0.1:58630/bridge"],
  });
  await installExcludedFixture.context.fetch("http://127.0.0.1:58630/api/v1/providers/team", { method: "PUT", body: rawBody });
  assert.equal(installExcludedFixture.saveCalls.length, 0);
  assert.equal(installExcludedFixture.fetchCalls.length, 1);
  installExcludedFixture.enhance.remove();

  // 4. location.href fallback with throwing sessionStorage, plus opaque file:// passthrough.
  const hrefOnlyFixture = loadFixture(undefined, "team", {
    location: { href: "http://127.0.0.1:58629/app/settings" },
    sessionStorage: () => { throw new Error("SecurityError"); },
  });
  await hrefOnlyFixture.context.fetch("http://127.0.0.1:58629/api/v1/providers/team", { method: "PUT", body: rawBody });
  assert.equal(hrefOnlyFixture.saveCalls.length, 1);
  hrefOnlyFixture.enhance.remove();

  const opaqueFixture = loadFixture(undefined, "team", {
    location: { href: "file:///Applications/Kimi%20Code.app/index.html", origin: "null", search: "" },
    sessionStorage: () => { throw new Error("SecurityError"); },
  });
  await opaqueFixture.context.fetch("http://127.0.0.1:54321/api/v1/providers/team", { method: "PUT", body: rawBody });
  assert.equal(opaqueFixture.saveCalls.length, 0);
  assert.equal(opaqueFixture.fetchCalls[0]!.init?.body, rawBody);
  opaqueFixture.enhance.remove();
});

test("rejects origin drift between form open and submit with 409 and passes through reverse-proxied subpath origins", async () => {
  let currentOrigin = "http://127.0.0.1:54321";
  const fixture = loadFixture(undefined, "team", { officialOrigin: () => currentOrigin });

  currentOrigin = "http://127.0.0.1:59998";
  const driftRes = await fixture.context.fetch("http://127.0.0.1:59998/api/v1/providers/team", {
    method: "PUT",
    body: JSON.stringify({
      type: "openai",
      models: [{ model: "beta", max_context_size: 65536, display_name: "Drifted Save" }],
    }),
  });
  assert.equal(driftRes.ok, false);
  assert.equal(driftRes.status, 409);
  const driftBody = await driftRes.json() as { code: number; msg: string; data: unknown };
  assert.equal(driftBody.code, 40900);
  assert.equal(driftBody.msg, "当前窗口连接的官方服务实例已变化，请关闭表单后重新打开再保存。");
  assert.equal(driftBody.data, null);
  assert.equal(fixture.saveCalls.length, 0);
  assert.equal(fixture.fetchCalls.length, 0);
  assert.equal(fixture.calls.filter(call => call.action === "providers.saveOfficialForm").length, 0);
  fixture.enhance.remove();

  const subpathFixture = loadFixture(undefined, "team", { officialOrigin: "http://127.0.0.1:54321/proxy" });
  const rawBody = JSON.stringify({ type: "openai", models: [{ model: "beta", max_context_size: 65536 }] });
  await subpathFixture.context.fetch("http://127.0.0.1:54321/proxy/api/v1/providers/team", { method: "PUT", body: rawBody });
  assert.equal(subpathFixture.saveCalls.length, 0);
  assert.equal(subpathFixture.fetchCalls.length, 1);
  assert.equal(subpathFixture.fetchCalls[0]!.init?.body, rawBody);
  subpathFixture.enhance.remove();
});

test("honors Fetch AbortSignal end-to-end without calling backend on pre-aborted, queued, or Request-like aborts", async () => {
  const fixture = loadFixture();
  const { context, calls, fetchCalls, saveCalls, config, setSaveOfficialFormOverride, enhance } = fixture;

  const body1 = JSON.stringify({ type: "openai", models: [{ model: "beta", max_context_size: 65536, display_name: "Save 1" }] });
  const body2 = JSON.stringify({ type: "openai", models: [{ model: "beta", max_context_size: 65536, display_name: "Save 2" }] });

  // (a) Pre-aborted signal never invokes backend or baseFetch.
  const rpcCountBefore = calls.filter(call => call.action === "providers.saveOfficialForm").length;
  await assert.rejects(
    () => context.fetch("http://127.0.0.1:54321/api/v1/providers/team", {
      method: "PUT",
      body: body1,
      signal: AbortSignal.abort(),
    }),
    (err: unknown) => (err as { name?: string })?.name === "AbortError",
  );
  assert.equal(calls.filter(call => call.action === "providers.saveOfficialForm").length, rpcCountBefore);
  assert.equal(fetchCalls.length, 0);

  // (b) Queued Save #2 aborted while Save #1 holds backend lock.
  let notifySave1Entered!: () => void;
  const save1Entered = new Promise<void>(resolve => { notifySave1Entered = resolve; });
  let releaseSave1!: () => void;
  const save1Gate = new Promise<void>(resolve => { releaseSave1 = resolve; });
  const executedDisplayNames: string[] = [];

  setSaveOfficialFormOverride(async payload => {
    const body = payload.payload as { models: Array<Record<string, unknown>> };
    const name = String(body.models[0]?.display_name ?? "");
    executedDisplayNames.push(name);
    if (name === "Save 1") {
      notifySave1Entered();
      await save1Gate;
    }
    const recorded: SaveOfficialFormCall = {
      providerId: String(payload.providerId),
      expectedOrigin: String(payload.expectedOrigin),
      payload: structuredClone(payload.payload) as SaveOfficialFormCall["payload"],
      opening: structuredClone(payload.opening ?? {}) as SaveOfficialFormCall["opening"],
    };
    const { merged, result } = simulateBackendSaveOfficialForm(
      config,
      recorded.providerId,
      recorded.payload,
      recorded.opening,
    );
    recorded.mergedPayload = merged;
    saveCalls.push(recorded);
    return result;
  });

  const save1Promise = context.fetch("http://127.0.0.1:54321/api/v1/providers/team", { method: "PUT", body: body1 });
  await save1Entered;

  const controller2 = new AbortController();
  const save2Promise = context.fetch("http://127.0.0.1:54321/api/v1/providers/team", {
    method: "PUT",
    body: body2,
    signal: controller2.signal,
  });
  controller2.abort();
  await assert.rejects(() => save2Promise, (err: unknown) => (err as { name?: string })?.name === "AbortError");

  releaseSave1();
  const save1Res = await save1Promise;
  assert.equal(save1Res.ok, true);
  assert.deepEqual(executedDisplayNames, ["Save 1"]);
  assert.equal(saveCalls.length, 1);

  // (c) Request-like input carrying .signal rejects immediately on abort.
  setSaveOfficialFormOverride(() => new Promise(() => {}));
  const controller3 = new AbortController();
  const pendingReqPromise = context.fetch(
    { url: "http://127.0.0.1:54321/api/v1/providers/team", method: "PUT", signal: controller3.signal },
    { body: body2 },
  );
  controller3.abort();
  await assert.rejects(() => pendingReqPromise, (err: unknown) => (err as { name?: string })?.name === "AbortError");
  setSaveOfficialFormOverride(null);
  enhance.remove();
});

test("intercepts post-import_catalog follow-up PUT with preserveCatalogImport and empty opening", async () => {
  const { context, form, setFetchResponder, setSaveOfficialFormOverride, calls, enhance } = loadFixture();
  // Remove edit form to simulate AddProviderPage context.
  form.remove();
  enhance.scan();

  setFetchResponder(async (url, init) => {
    if (url.endsWith("/api/v1/providers:import_catalog") && init?.method === "POST") {
      const payload = { code: 0, msg: "", data: { provider: { id: "deepseek" } } };
      return {
        ok: true,
        status: 200,
        clone() { return this; },
        json: async () => payload,
      };
    }
    return { ok: true, status: 200, json: async () => ({ code: 0, msg: "", data: {} }) };
  });

  let capturedSavePayload: Record<string, unknown> | null = null;
  setSaveOfficialFormOverride(async payload => {
    capturedSavePayload = structuredClone(payload);
    return { data: { provider: { id: "deepseek" } }, mergedModels: {} };
  });

  const importRes = await context.fetch("http://127.0.0.1:54321/api/v1/providers:import_catalog", {
    method: "POST",
    body: JSON.stringify({ catalog_id: "deepseek", api_key: "sk-test" }),
  });
  assert.equal(importRes.ok, true);
  assert.equal((await importRes.json()).data.provider.id, "deepseek");

  const putRes = await context.fetch("http://127.0.0.1:54321/api/v1/providers/deepseek", {
    method: "PUT",
    body: JSON.stringify({
      type: "openai",
      models: [{ model: "deepseek-reasoner", max_context_size: 131072, capabilities: ["tool_use", "thinking"], adaptive_thinking: true }],
    }),
  });
  assert.equal(putRes.ok, true);
  assert.ok(capturedSavePayload, "follow-up PUT must be routed through providers.saveOfficialForm");
  assert.equal(capturedSavePayload!["providerId"], "deepseek");
  assert.equal(capturedSavePayload!["preserveCatalogImport"], true);
  assert.deepEqual(capturedSavePayload!["opening"], {});
  assert.ok(calls.some(call => call.action === "providers.saveOfficialForm"));
  enhance.remove();
});


test("fetch(Request) snapshots opening limits, surfaces conflicting saves, and rejects daemon drift", async () => {
  const openedAt = "http://127.0.0.1:54321";
  let origin = openedAt;
  const fixture = loadFixture(undefined, "team", { officialOrigin: () => origin, provideResponse: true });
  const path = "/api/v1/providers/team";
  const put = (at = origin, signal?: AbortSignal) => new Request(at + path, {
    method: "PUT",
    signal,
    body: JSON.stringify({ models: [{ model: "beta", max_context_size: 32768 }] }),
  });
  let crossedBridge = 0;
  fixture.setSaveOfficialFormOverride((payload) => {
    crossedBridge += 1;
    const opening = (payload.opening as SaveOfficialFormCall["opening"]).beta;
    assert.equal(payload.expectedOrigin, openedAt);
    assert.equal(opening?.raw.max_context_size, 65536);
    assert.equal(opening?.raw.max_output_size, 1024);
    throw Object.assign(new Error("max_context_size changed after the form opened"), { status: 409 });
  });
  try {
    const request = put();
    const result = await fixture.context.fetch(request);
    assert.equal(result.status, 409);
    assert.match((await result.json()).msg, /max_context_size changed/);
    assert.equal(crossedBridge, 1);
    assert.equal(request.bodyUsed, false);

    const controller = new AbortController();
    controller.abort();
    await assert.rejects(fixture.context.fetch(put(origin, controller.signal)), { name: "AbortError" });
    assert.equal(crossedBridge, 1);

    origin = "http://127.0.0.1:54322";
    assert.equal((await fixture.context.fetch(put(openedAt))).status, 409);
    assert.equal((await fixture.context.fetch(put())).status, 409);
    assert.equal(crossedBridge, 1);
    assert.deepEqual(fixture.fetchCalls, []);
  } finally {
    fixture.enhance.remove();
  }
});

test("merges pending model capabilities into POST /api/v1/providers and PUT /api/v1/providers/{id} without adding window listeners or DOM writes", async () => {
  const pendingKey = Symbol.for("ekd.providerPendingModels");
  const fixture = loadFixture();
  const { context, doc, fetchCalls, saveCalls, countWindowListeners, enhance } = fixture;
  try {
    assert.equal(countWindowListeners(), 2, "pending model channel must not add extra window listeners");

    // 1. POST without pending drafts passes straight through untouched.
    const plainPostBody = JSON.stringify({
      id: "fresh-p",
      type: "openai",
      models: [{ model: "plain-m", max_context_size: 32768 }],
    });
    await context.fetch("http://127.0.0.1:54321/api/v1/providers", { method: "POST", body: plainPostBody });
    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0]!.init?.body, plainPostBody);

    // 2. POST with pending drafts under __new__ merges capabilities/efforts/max_output_size and clears on 200 OK.
    const store = new Map<string, Map<string, Record<string, unknown>>>();
    store.set("__new__", new Map([
      ["claude-sonnet-4-5", {
        capabilities: ["image_in", "tool_use"],
        thinking: "toggle",
        adaptive_thinking: true,
        support_efforts: ["low", "medium", "high"],
        max_output_size: 64000,
      }],
    ]));
    (context as Record<PropertyKey, unknown>)[pendingKey] = store;

    const postRes = await context.fetch("http://127.0.0.1:54321/api/v1/providers", {
      method: "POST",
      body: JSON.stringify({
        id: "new-prov",
        type: "openai",
        models: [{ model: "claude-sonnet-4-5", max_context_size: 200000, display_name: "Claude Sonnet 4.5" }],
      }),
    });
    assert.equal(postRes.ok, true);
    assert.equal(fetchCalls.length, 2);
    const sentPost = JSON.parse(String(fetchCalls[1]!.init?.body));
    assert.deepEqual(sentPost.models[0].capabilities, ["image_in", "tool_use", "thinking"]);
    assert.deepEqual(sentPost.models[0].support_efforts, ["low", "medium", "high"]);
    assert.equal(sentPost.models[0].adaptive_thinking, true);
    assert.equal(sentPost.models[0].max_output_size, 64000);
    assert.equal(store.size, 0, "consumed pending entries must be cleared on POST 200 OK");

    // 3. PUT with pending draft on a newly added row merges into payload and omits stale opening.
    store.set("team", new Map([
      ["brand-new", {
        capabilities: ["tool_use"],
        thinking: "always",
        max_output_size: 32768,
      }],
    ]));
    const putRes = await context.fetch("http://127.0.0.1:54321/api/v1/providers/team", {
      method: "PUT",
      body: JSON.stringify({
        type: "openai",
        models: [
          { model: "beta", max_context_size: 65536 },
          { model: "brand-new", max_context_size: 131072 },
        ],
      }),
    });
    assert.equal(putRes.ok, true);
    assert.equal(saveCalls.length, 1);
    const mergedNew = saveCalls[0]!.mergedPayload!.models.find(m => m.model === "brand-new")!;
    assert.deepEqual(mergedNew.capabilities, ["tool_use", "always_thinking"]);
    assert.equal(mergedNew.max_output_size, 32768);
    assert.equal(store.size, 0, "consumed pending entries must be cleared on PUT 200 OK");
    assert.equal(doc.getCreateCalls(), 0);
    assert.equal(doc.getAttributeWrites(), 0);
  } finally {
    delete (context as Record<PropertyKey, unknown>)[pendingKey];
    enhance.remove();
  }
});

test("pending PUT keeps its opening context for conflicts, and a late response cannot consume a newer draft", async () => {
  const f = loadFixture();
  const key = Symbol.for("ekd.providerPendingModels");
  const drafts = new Map([["beta", {max_context_size: 131072, capabilities:["dynamically_loaded_tools"], originalModelId:"beta", expectedRevision:"old"}]]);
  (f.context as Record<PropertyKey, unknown>)[key] = new Map([["team", drafts]]);
  const put = () => f.context.fetch("http://127.0.0.1:54321/api/v1/providers/team", {
    method:"PUT", body:JSON.stringify({models:[{model:"beta",max_context_size:65536}]}),
  });
  try {
    f.setSaveOfficialFormOverride(payload => {
      const opening = (payload.opening as SaveOfficialFormCall["opening"]).beta;
      assert.equal(opening?.raw.max_context_size, 65536);
      const sent = (payload.payload as SaveOfficialFormCall["payload"]).models[0]!;
      assert.deepEqual(structuredClone(payload.expectedModels), [{ modelId: "beta", originalModelId: "beta", expectedRevision: "old" }]);
      assert.equal(Object.hasOwn(sent, "expectedRevision"), false);
      assert.equal(Object.hasOwn(sent, "originalModelId"), false);
      assert.equal(sent.max_context_size, 131072);
      assert.deepEqual(structuredClone(sent.capabilities), ["dynamically_loaded_tools"]);
      throw Object.assign(new Error("max_context_size changed"), {status:409});
    });
    assert.equal((await put()).status, 409);
    assert.ok(drafts.has("beta"));
    f.setSaveOfficialFormOverride(async payload => {
      const result = simulateBackendSaveOfficialForm(f.config, "team", payload.payload as SaveOfficialFormCall["payload"],
        payload.opening as SaveOfficialFormCall["opening"]).result;
      drafts.set("beta", {max_context_size:262144,capabilities:[],originalModelId:"beta",expectedRevision:"new"});
      return result;
    });
    assert.equal((await put()).status, 200);
    assert.equal(f.config.models["team/beta"]!.maxContextSize ?? f.config.models["team/beta"]!.max_context_size, 131072);
    assert.equal(drafts.get("beta")?.max_context_size, 262144);
  } finally { f.enhance.remove(); }
});

test("a new-provider draft cannot overwrite an unrelated existing provider PUT with a matching model ID", async () => {
  const f = loadFixture();
  const drafts = new Map([["beta", {max_context_size:8192, thinking:"always"}]]);
  (f.context as Record<PropertyKey, unknown>)[Symbol.for("ekd.providerPendingModels")] = new Map([["__new__", drafts]]);
  try {
    await f.context.fetch("http://127.0.0.1:54321/api/v1/providers/team", {
      method:"PUT", body:JSON.stringify({models:[{model:"beta",max_context_size:65536}]}),
    });
    assert.equal(f.saveCalls[0]!.payload.models[0]!.max_context_size, 65536);
    assert.ok(drafts.has("beta"));
  } finally { f.enhance.remove(); }
});

test("pending PUT leaves the thinking protocol to the provider when the draft only sets mode and limits", async () => {
  for (const thinking of ["none", "always", "toggle"]) {
    for (const stored of [{}, { adaptiveThinking: false }, ...(thinking === "toggle" ? [{ adaptiveThinking: true }] : [])]) {
      const beta = { maxContextSize: 65536, capabilities: thinking === "none" ? [] : [thinking === "always" ? "always_thinking" : "thinking"], ...stored };
      const f = loadFixture(undefined, "team", { readOfficialConfig: () => ({
        providers: { team: { type: "openai" } }, models: { "team/beta": beta },
      }) });
      f.config.models["team/beta"] = structuredClone(beta);
      (f.context as Record<PropertyKey, unknown>)[Symbol.for("ekd.providerPendingModels")] =
        new Map([["team", new Map([["beta", { thinking, max_context_size: 131072 }]])]]);
      try {
        const res = await f.context.fetch("http://127.0.0.1:54321/api/v1/providers/team", {
          method: "PUT", body: JSON.stringify({ models: [{ model: "beta", max_context_size: 65536 }] }),
        });
        assert.equal(res.status, 200);
        const sent = f.saveCalls[0]!.payload.models[0]!;
        assert.equal(Object.hasOwn(sent, "adaptive_thinking"), false);
        assert.equal(sent.max_context_size, 131072);
        assert.equal(f.config.models["team/beta"]?.adaptiveThinking, stored.adaptiveThinking);
      } finally { f.enhance.remove(); }
    }
  }
});

test("pending PUT clears writable fields on a model without effort defaults", async () => {
  const beta = {
    maxContextSize: 65536, maxOutputSize: 1024, capabilities: ["thinking", "dynamically_loaded_tools"],
    supportEfforts: ["high"], adaptiveThinking: true,
  };
  const f = loadFixture(undefined, "team", { readOfficialConfig: () => ({
    providers: { team: { type: "openai" } }, models: { "team/beta": beta },
  }) });
  f.config.models["team/beta"] = structuredClone(beta);
  const edit = {
    thinking: "none", capabilities: [], support_efforts: [], default_effort: "", off_effort: "", max_output_size: null,
  };
  (f.context as Record<PropertyKey, unknown>)[Symbol.for("ekd.providerPendingModels")] =
    new Map([["team", new Map([["beta", edit]])]]);
  try {
    const response = await f.context.fetch("http://127.0.0.1:54321/api/v1/providers/team", {
      method: "PUT", body: JSON.stringify({ models: [{ model: "beta", max_context_size: 65536 }] }),
    });
    assert.equal(response.status, 200);
    const sent = f.saveCalls[0]!.payload.models[0]!;
    assert.equal(Object.hasOwn(sent, "default_effort"), false);
    assert.equal(Object.hasOwn(sent, "off_effort"), false);
    assert.equal(Object.hasOwn(sent, "adaptive_thinking"), false);
    assert.deepEqual(f.config.models["team/beta"], { maxContextSize: 65536 });
  } finally { f.enhance.remove(); }
});

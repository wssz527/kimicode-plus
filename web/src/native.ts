import { createContext, useContext } from "react";
export interface PlannerOptions {
  context: boolean;
  skills: boolean;
  tools: boolean;
  readOnly: boolean;
}
export interface DemoMessage {
  id: string;
  role: string;
  text: string;
  at?: string;
  attachments?: { kind: string; name?: string }[];
  tool?: string;
  reasoning?: string;
  toolCalls?: { id: string; function: { name: string; arguments: string } }[];
}
export interface PlannerThread {
  id: string;
  title: string;
  model: string;
  options: PlannerOptions;
  messages: DemoMessage[];
  status: "idle" | "running" | "quota" | "error";
  revision?: number;
  error?: string;
  approval?: { id: string; title: string; detail: string };
}
export interface NativeSession {
  id: string;
  title: string;
  cwd?: string;
  busy?: boolean;
  main_turn_active?: boolean;
  pending_interaction?: string;
}
export interface NativeToolCall {
  id: string;
  name: string;
  status: string;
  input?: unknown;
  output?: unknown;
  duration?: number;
}
export interface NativeTurnOrigin {
  kind: string;
  intentId?: string;
  leaseId?: string;
  state?: string;
  anomalous?: boolean;
  anomalyReason?: string;
}
export interface NativeMessage extends Omit<DemoMessage, "toolCalls"> {
  turnId?: string;
  streaming?: boolean;
  toolCalls?: NativeToolCall[];
  origin?: NativeTurnOrigin;
}
export interface NativeTurnMeta {
  turn_id: string;
  ordinal?: number;
  kind?: string;
  status?: string;
  outcome?: string;
  end_reason?: string;
  continuation?: string;
  started_at?: string;
  ended_at?: string;
  duration_ms?: number;
  error?: unknown;
  usage?: unknown;
  steps?: unknown[];
  retry?: unknown;
  origin?: NativeTurnOrigin;
}
export type NativeApprovalDecision = "approved" | "rejected" | "cancelled";
export interface NativeQuestion {
  id: string;
  question: string;
  header?: string;
  body?: string;
  options: { id: string; label: string }[];
  multi_select?: boolean;
  allow_other?: boolean;
  other_label?: string;
}
export interface NativeApproval {
  id: string;
  title: string;
  detail?: string;
  options?: { label: string; value: string; decision?: NativeApprovalDecision }[];
  questions?: NativeQuestion[];
}
export interface SessionView {
  session: NativeSession;
  messages: NativeMessage[];
  approvals: NativeApproval[];
  goal?: { status?: string; [key: string]: unknown };
  turns?: NativeTurnMeta[];
}
export interface RecoveryState {
  enabled: boolean;
  intervalSeconds: number;
  entries: { id: string; kind: string; title: string; status: string; nextAt?: string; note?: string }[];
}
/** Optional addons frozen out of the core product; both default to false. */
export interface AddonFeatures {
  planner: boolean;
  multiSession: boolean;
}
export const addonFeatureKeys = ["planner", "multiSession"] as const;
export type AddonFeatureKey = typeof addonFeatureKeys[number];
export function normalizeAddonFeatures(value: unknown): AddonFeatures {
  const source = (value ?? {}) as Partial<Record<AddonFeatureKey, unknown>>;
  return { planner: source.planner === true, multiSession: source.multiSession === true };
}
export async function readAddonFeatures(host: Pick<NativeHost, "request">): Promise<AddonFeatures> {
  return normalizeAddonFeatures(await host.request<AddonFeatures>("features.get"));
}
export async function writeAddonFeatures(host: Pick<NativeHost, "request">, next: AddonFeatures): Promise<AddonFeatures> {
  const target = normalizeAddonFeatures(next);
  return normalizeAddonFeatures(await host.request<AddonFeatures>("features.set", { planner: target.planner, multiSession: target.multiSession }));
}
export interface DemoBootstrap {
  cwd: string;
  models: { id: string; name: string }[];
  nativeModels: { id: string; name: string }[];
  threads: PlannerThread[];
  sessions: NativeSession[];
  recovery: RecoveryState;
  features?: AddonFeatures;
}
export interface NativeHooks {
  onActiveSession?: (listener: (id: string) => void) => () => void;
  onAddSession?: (listener: () => void) => () => void;
  activeSession: () => string;
  close: () => void;
  pickSession?: (exclude: string[]) => Promise<string>;
  localFilePath?: (file: File) => string;
}
export interface NativeTransport {
  request: <T = unknown>(action: string, payload?: Record<string, unknown>, options?: { signal?: AbortSignal }) => Promise<T>;
}
export interface NativeHost {
  onActiveSession?: NativeHooks["onActiveSession"];
  onAddSession?: NativeHooks["onAddSession"];
  request: <T = unknown>(action: string, payload?: Record<string, unknown>) => Promise<T>;
  subscribe: <T = unknown>(scope: string, listener: (value: T) => void) => () => void;
  activeSession: () => string;
  openSession: (id: string) => Promise<void>;
  openBrowser: (url: string, mode?: "plan" | "exec") => Promise<void>;
  browserBounds: (bounds: { visible: boolean; x?: number; y?: number; width?: number; height?: number }) => Promise<void>;
  extractBrowser: (mode?: "plan" | "exec") => Promise<string>;
  ensureWidth: (width: number) => Promise<void>;
  openSettings: (tab?: string) => Promise<void>;
  pickSession: (exclude: string[]) => Promise<string>;
  localFilePath?: NativeHooks["localFilePath"];
  close: () => void;
}
export function followNativeSession(ids: string[], id: string): string[] {
  if (!id || ids[0] === id) return ids;
  const previous = ids[0];
  return [id, ...ids.slice(1).map(item => item === id ? previous : item).filter((item): item is string => Boolean(item))];
}

export type DemoHost = NativeHost;

/**
 * Per-mount host scope. A module-level singleton was installed and then cleared
 * by whichever panel unmounted first, so opening and closing the settings tab
 * detached every other panel. Each mount now owns its own scope.
 */
export interface HostScopeValue {
  host: NativeHost | null;
}

export const detachedHostScope: HostScopeValue = { host: null };

export const HostScopeContext = createContext<HostScopeValue>(detachedHostScope);

/** The host of the surface currently rendering; null outside a native mount. */
export function useHost(): NativeHost | null {
  return useContext(HostScopeContext).host;
}

export function requireHost(host: NativeHost | null): NativeHost {
  if (!host) throw new Error("请从 Kimi Code 的增强入口打开此功能。");
  return host;
}

interface EventPage {
  events: { sequence: number; scope: string; value: unknown }[];
  next: number;
  reset?: boolean;
}

type Listener = (value: unknown) => void;

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export interface EventChannel {
  subscribe: (scope: string, listener: Listener) => () => void;
  close: () => void;
}

/**
 * One poll loop per host scope. Every surface of that scope shares it, so the
 * renderer never runs several overlapping `events.poll` requests and a scope
 * that unmounts stops its loop.
 */
export function createEventChannel(transport: NativeTransport, retryMs = 1500): EventChannel {
  const listeners = new Map<string, Set<Listener>>();
  let cursor = -1;
  let primed = false;
  let polling = false;
  let scheduled = false;
  let activeGen = 0;
  let inFlightScopes: ReadonlySet<string> | null = null;
  let pollController: AbortController | undefined;
  function cancelPoll() {
    activeGen += 1;
    polling = false;
    inFlightScopes = null;
    pollController?.abort();
    pollController = undefined;
    wake?.();
  }
  let disposed = false;
  let wake: (() => void) | null = null;
  let wakeTimer: ReturnType<typeof setTimeout> | null = null;
  // A broken hop must not turn into permanent 1.5s error spam: back off up to a
  // 10s ceiling and reset as soon as a page arrives again.
  let failures = 0;
  const retryCeilingMs = 10_000;

  function notifyError(cause: unknown) {
    const message = cause instanceof Error ? cause.message : String(cause);
    for (const listener of [...(listeners.get("native:error") ?? [])]) {
      try {
        listener(message);
      } catch {
        // Isolate individual error listener failures.
      }
    }
  }

  function nextScopes(): string[] {
    return [...listeners.keys()].filter(scope => scope !== "native:error" && (listeners.get(scope)?.size ?? 0) > 0);
  }

  async function poll(gen: number) {
    polling = true;
    try {
      while (!disposed && gen === activeGen) {
        const scopes = nextScopes();
        if (!scopes.length) break;
        inFlightScopes = new Set(scopes);
        const initial = !primed && cursor < 0;
        const started = Date.now();
        try {
          pollController = new AbortController();
          const page = await transport.request<EventPage>("events.poll", {
            after: cursor,
            scopes,
            waitMs: initial ? 0 : 8000,
          }, { signal: pollController.signal });
          if (disposed || gen !== activeGen) return;
          failures = 0;
          primed = true;
          cursor = page.next;
          if (page.reset && page.events.length) cursor = page.events[page.events.length - 1]!.sequence;
          for (const event of page.events) {
            for (const listener of [...(listeners.get(event.scope) ?? [])]) {
              try {
                listener(event.value);
              } catch {
                // Isolate individual listener exceptions so remaining listeners and
                // subsequent events in the batch still deliver without triggering backoff.
              }
            }
          }
          // The server long-polls, so an immediate empty answer means the wait
          // was cut short. Yielding keeps a broken hop from spinning the loop.
          if (!initial && !page.events.length && Date.now() - started < 50) await sleep(50);
        } catch (cause) {
          if (disposed || gen !== activeGen) return;
          notifyError(cause);
          const delay = Math.min(retryCeilingMs, retryMs * 2 ** Math.min(failures, 4));
          failures += 1;
          await new Promise<void>(resolve => {
            const release = () => {
              if (wakeTimer !== null) {
                clearTimeout(wakeTimer);
                wakeTimer = null;
              }
              if (wake === release) wake = null;
              resolve();
            };
            wake = release;
            wakeTimer = setTimeout(release, delay);
          });
        }
      }
    } finally {
      if (gen === activeGen) {
        polling = false;
        inFlightScopes = null;
      }
    }
  }

  function ensurePolling() {
    if (scheduled || disposed) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (disposed) return;
      const scopes = nextScopes();
      if (!scopes.length) return;
      if (!polling) {
        void poll(++activeGen);
        return;
      }
      if (inFlightScopes && scopes.some(scope => !inFlightScopes!.has(scope))) {
        cancelPoll();
        void poll(++activeGen);
      }
    });
  }

  return {
    subscribe(scope, listener) {
      let group = listeners.get(scope);
      if (!group) {
        group = new Set();
        listeners.set(scope, group);
      }
      group.add(listener);
      if (scope !== "native:error") ensurePolling();
      return () => {
        const current = listeners.get(scope);
        current?.delete(listener);
        if (current?.size === 0) listeners.delete(scope);
        if (polling && !nextScopes().length) cancelPoll();
      };
    },
    close() {
      if (disposed) return;
      disposed = true;
      cancelPoll();
      listeners.clear();
    },
  };
}

export function createNativeHost(transport: NativeTransport, hooks: NativeHooks, scope?: EventChannel): NativeHost {
  const channel = scope ?? createEventChannel(transport);
  let disposed = false;

  const host: NativeHost = {
    onActiveSession: hooks.onActiveSession,
    onAddSession: hooks.onAddSession,
    localFilePath: hooks.localFilePath,
    request: transport.request,
    subscribe: (scopeName, listener) => channel.subscribe(scopeName, listener as Listener),
    activeSession: hooks.activeSession,
    openSession: async id => { await transport.request("host.openSession", { id }); },
    openBrowser: async (url, mode = "plan") => { await transport.request("host.openBrowser", { url, mode }); },
    browserBounds: async bounds => { await transport.request("host.browserBounds", bounds); },
    extractBrowser: async (mode = "plan") => transport.request<string>("host.extractBrowser", { mode }),
    ensureWidth: async width => { await transport.request("window.ensureWidth", { width }); },
    openSettings: async (tab?: string) => { await transport.request("window.openSettings", tab ? { tab } : {}); },
    pickSession: hooks.pickSession ?? (async exclude => transport.request<string>("host.pickSession", { exclude })),
    close: () => {
      if (disposed) return;
      disposed = true;
      // A shared channel belongs to the scope: one surface closing must not cut
      // the event stream the remaining surfaces still use.
      if (!scope) channel.close();
      hooks.close();
    },
  };
  return host;
}

interface CoreFetchResult {
  status: number;
  headers: [string, string][];
  bodyBase64: string;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}

export interface AccountQuotaSummary {
  status: "ok" | "unknown" | "auth_rejected";
  limit5hUsed?: number;
  limit7dUsed?: number;
  limit5hReset?: string;
  limit7dReset?: string;
  checkedAt?: string;
  error?: string;
}

export interface AccountProfile {
  userId: string;
  nickname: string;
  avatar?: string;
  plan?: string;
  region?: string;
  email?: string;
}

export interface AccountSummary {
  id: string;
  userId: string;
  label: string;
  nickname: string;
  avatar?: string;
  plan?: string;
  region?: string;
  current: boolean;
  status: "ready" | "relogin_required" | string;
  statusReason?: string;
  quota?: AccountQuotaSummary | null;
  credentialSaved: boolean;
  updatedAt: string;
}

export interface AccountsState {
  vaultUnlocked: boolean;
  vaultOsKeychain?: boolean;
  vaultOsKeychainAvailable?: boolean;
  vaultOsKeychainBackend?: string;
  legacyPasswordVault?: boolean;
  signedIn: boolean;
  currentAccountId?: string;
  currentProfile?: AccountProfile | null;
  accounts: AccountSummary[];
  cliRunning: boolean;
}

/** Clears the old encrypted tokens and immediately provisions a fresh
 * system-managed vault, so a forgotten legacy password stops being a dead end. */
export function resetAccountVault(host: NativeHost): Promise<AccountsState> {
  return host.request<AccountsState>("accounts.resetVault", { confirm: true });
}

export function createCoreTransport(host: NativeHost) {
  return async (path: string, init: RequestInit): Promise<Response> => {
    let body = "";
    if (typeof init.body === "string") body = bytesToBase64(new TextEncoder().encode(init.body));
    else if (init.body instanceof ArrayBuffer) body = bytesToBase64(new Uint8Array(init.body));
    else if (ArrayBuffer.isView(init.body)) body = bytesToBase64(new Uint8Array(init.body.buffer, init.body.byteOffset, init.body.byteLength));
    else if (init.body) throw new Error("当前宿主桥只支持文本或二进制请求体");
    const headers: Record<string, string> = {};
    new Headers(init.headers).forEach((value, key) => { headers[key] = value; });
    const signal = init.signal;
    let onAbort: (() => void) | null = null;
    let result: CoreFetchResult;
    try {
      result = await new Promise<CoreFetchResult>((resolve, reject) => {
        if (signal?.aborted) {
          reject(new DOMException("请求已取消", "AbortError"));
          return;
        }
        void host
          .request<CoreFetchResult>("core.fetch", { path, method: init.method ?? "GET", headers, bodyBase64: body })
          .then(resolve, reject);
        if (!signal) return;
        onAbort = () => reject(new DOMException("请求已取消", "AbortError"));
        signal.addEventListener("abort", onAbort, { once: true });
      });
    } finally {
      if (onAbort && signal) signal.removeEventListener("abort", onAbort);
    }
    const bytes = result.bodyBase64 ? Uint8Array.from(atob(result.bodyBase64), char => char.charCodeAt(0)) : new Uint8Array();
    const nullBody = result.status === 204 || result.status === 205 || result.status === 304;
    return new Response(nullBody || bytes.length === 0 ? null : bytes, { status: result.status, headers: result.headers });
  };
}

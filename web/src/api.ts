import type {
  AdapterStatus,
  SessionReference,
} from "../../adapters/types.js";
import type {
  PluginActivationEvent,
  PluginContributes,
  PluginPlatformLimitation,
} from "./plugin-sdk/index.js";

export type { AdapterStatus, PluginPlatformLimitation, SessionReference };

export interface ApiList<T> {
  items: T[];
  total: number;
}

export interface ApiErrorBody {
  error: { code: string; message: string };
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly plugin?: PluginRecord;

  constructor(status: number, code: string, message: string, plugin?: PluginRecord) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.plugin = plugin;
  }
}

export interface PairResult {
  sessionToken: string;
  permissions: string[];
  expiresAt?: string;
}

const BRIDGE_CREDENTIAL_CODES = new Set([
  "TOKEN_EXPIRED",
  "BRIDGE_SESSION_EXPIRED",
  "RPC_DENIED",
  "RPC_OWNER",
  "PAIRING_EXPIRED",
]);

/**
 * True for a refreshed or reconnecting local enhancement-bridge credential.
 * The official Kimi account login is a separate credential and is untouched by
 * these, so the UI must not push the user to re-pair or re-login for them. The
 * core's own `AUTH_REQUIRED` / `PERMISSION_DENIED` keep their own message: those
 * are real authorization decisions, not a rotated local channel.
 */
export function isBridgeCredentialError(error: unknown): boolean {
  const candidate = error as { code?: unknown; status?: unknown } | null | undefined;
  if (!candidate || typeof candidate !== "object") return false;
  const code = typeof candidate.code === "string" ? candidate.code : "";
  if (BRIDGE_CREDENTIAL_CODES.has(code)) return true;
  if (candidate.status !== 401 && candidate.status !== 403) return false;
  // The bridge refused the request before any action ran: no semantic code, a
  // bare HTTP status, or one of the two bridge-ownership codes. A real core
  // answer such as AUTH_REQUIRED, PERMISSION_DENIED or PLUGIN_PRIVILEGE_DENIED
  // keeps its own message - it is not a rotated local channel.
  return !code || code.startsWith("HTTP_") || code === "RPC_DENIED" || code === "RPC_OWNER";
}

export const BRIDGE_RECONNECT_TEXT =
  "增强核心本地通信凭据已刷新或正在重新连接；你的官方 Kimi 账号登录未受影响。稍后重试即可。";

/** What `session.watch` answers. A core that predates the split answers with an
 * error only, so the pane treats "no result" as "history read, live link not
 * established". */
export interface SessionWatchOutcome<V> {
  view?: V;
  watching?: boolean;
  watchError?: string;
}

export interface SessionWatchBinding {
  /** Reads and subscribes once. Resolves when the outcome is applied. */
  start(): Promise<void>;
  /** Releases the reference at most once, and only if one was acquired. */
  dispose(): Promise<void>;
  /** Whether this binding currently holds a live-subscription reference. */
  held(): boolean;
}

/**
 * The session pane's live-link lifecycle. A read and a subscribe fail for
 * different reasons and must not be conflated: a transient official WebSocket
 * drop makes the subscribe fail while the history was already read, so the pane
 * renders the history, says the live link is down, and offers a retry. A retry
 * never clears what is on screen, and exactly one `unwatch` is sent per
 * acquired reference - a failed subscribe holds none and must not release
 * another pane's.
 */
export function createSessionWatchBinding<V>(options: {
  watch: () => Promise<SessionWatchOutcome<V> | undefined>;
  /** Fallback read used when the core answers `session.watch` with an error. */
  read: () => Promise<V | undefined>;
  unwatch: () => Promise<unknown>;
  onView: (view: V) => void;
  /** Non-blocking live-link status; `null` means the link is up. */
  onNote: (note: string | null) => void;
  onError: (message: string) => void;
  describeError: (error: unknown) => string;
  /** False once the owning pane unmounted; suppresses every late callback. */
  attached?: () => boolean;
}): SessionWatchBinding {
  const attached = options.attached ?? (() => true);
  let held = false;
  let disposed = false;
  let started = false;

  async function start(): Promise<void> {
    if (started || disposed) return;
    started = true;
    let outcome: SessionWatchOutcome<V> | undefined;
    try {
      outcome = await options.watch();
    } catch (cause) {
      if (!attached() || disposed) return;
      // An older core has no history-preserving answer. Read the view directly
      // so the pane still shows what is stored, and report only the live link.
      options.onNote(options.describeError(cause));
      try {
        const fallback = await options.read();
        if (attached() && !disposed && fallback !== undefined) options.onView(fallback);
      } catch {
        if (attached() && !disposed) {
          options.onNote(null);
          options.onError(options.describeError(cause));
        }
      }
      return;
    }
    if (!attached() || disposed) {
      // The pane went away while the request was on the wire. A reference that
      // was acquired anyway has to be released here, or the official stream
      // stays open for a pane that no longer exists.
      if (outcome !== undefined && outcome.watching !== false) {
        held = true;
        await release();
      }
      return;
    }
    if (outcome?.view !== undefined) options.onView(outcome.view);
    if (outcome?.watching === false) {
      options.onNote(outcome.watchError || "实时同步暂未连接");
      return;
    }
    held = true;
    options.onNote(null);
  }

  async function release(): Promise<void> {
    if (!held) return;
    held = false;
    try {
      await options.unwatch();
    } catch {
      // A core that already dropped the subscription refuses the release; the
      // pane is going away either way, so an error here has no reader.
    }
  }

  return {
    start,
    held: () => held,
    async dispose() {
      disposed = true;
      await release();
    },
  };
}

export interface AuthSnapshot {
  status: "unpaired" | "pairing" | "paired" | "expired";
  permissions: string[];
  expiresAt: string | null;
  message: string | null;
}

export interface ModuleState {
  id: string;
  state: string;
  message?: string;
}

export interface Health {
  status: string;
  safeMode: boolean;
  adapter: AdapterStatus;
  modules: ModuleState[];
  version: string;
  uptimeMs?: number;
  compaction?: string;
  credentials?: string;
}

export interface Settings {
  revision: number;
  safeMode: boolean;
  compactionIdleMinutes: number;
  defaultChatSource: string;
  modules: Record<string, boolean>;
}

export interface UsagePrice {
  input: number | null;
  output: number | null;
  cacheRead: number | null;
  cacheWrite: number | null;
  currency: string | null;
  source: string;
  fetchedAt: string | null;
  unit?: string;
}

export interface UsageEvent {
  observationState?: "PARTIAL" | "FINAL" | "CORRECTION";
  sequence?: number;
  conflictStatus?: string;
  id?: number;
  canonicalKey?: string;
  providerId: string;
  model: string;
  requestId: string;
  attemptId: string;
  sessionId: string;
  projectId: string;
  agentId: string;
  role: string;
  requestKind?: string;
  protocol: string;
  source: string;
  authoritative?: boolean;
  kind?: string;
  at: string;
  fresh?: number | null;
  input?: number | null;
  output?: number | null;
  cacheRead?: number | null;
  cacheWrite?: number | null;
  price?: UsagePrice | null;
  raw: unknown;
  observedAt?: string;
}

export interface FieldTotal {
  sum: number | null;
  known: number;
  total: number;
  complete: boolean;
}

export interface UsageCoverage {
  input: FieldTotal;
  fresh: FieldTotal;
  output: FieldTotal;
  cacheRead: FieldTotal;
  cacheWrite: FieldTotal;
}

export interface UsageEstimate {
  kind: string;
  amount: number | null;
  currency: string | null;
  currencies: string[];
  complete: boolean;
  pricedEvents: number;
  unpricedEvents: number;
  unknownUsageEvents: number;
  partialKnown: boolean;
  priceSources: string[];
  priceFetchedAt: string | null;
  costBasis?: string;
  latePriceFallbackEvents?: number;
  unknownProtocolEvents?: number;
  unit?: string;
  note?: string;
}

export interface ActualBilling {
  kind: string;
  amount: number | null;
  currency: string | null;
  currencies: string[];
  attribution?: string;
  note?: string;
}

export interface SubscriptionLedger {
  kind: string;
  remaining: string | null;
  resetAt: string | null;
  source: string | null;
  observedAt: string | null;
  note: string;
}

export interface UsageSummary {
  requests: number;
  knownRequests: number;
  partialKnownRequests?: number;
  unknownRequests: number;
  input: number | null;
  output: number | null;
  fresh?: number | null;
  cacheRead: number | null;
  cacheWrite: number | null;
  coverage?: Record<string, number>;
  partialKnown?: UsageCoverage;
  estimate: UsageEstimate;
  actual: ActualBilling;
  subscription: SubscriptionLedger;
  filters?: Record<string, unknown>;
  generatedAt?: string;
  note?: string;
}

export interface QuotaSnapshot {
  id: number;
  ledger: string;
  providerId: string;
  scope: string;
  remaining: string | null;
  limit: string | null;
  unit: string | null;
  resetAt: string | null;
  currency: string | null;
  source: string;
  observedAt: string;
  note: string;
}

export interface LedgerOverview {
  ledger: string;
  label: string;
  remaining: number | null;
  known: boolean;
  note: string;
}

export interface QuotaResponse extends ApiList<QuotaSnapshot> {
  ledgers: LedgerOverview[];
}

export interface Gateway {
  id: string;
  name: string;
  kind: string;
  balance: number | null;
  currency: string | null;
  checkedAt: string | null;
  note: string;
  readOnly: boolean;
}

export interface PluginUpstream {
  upstreamRepo?: string;
  upstreamUrl?: string;
  upstreamCommit?: string;
  upstreamLicense?: string;
}

export interface PluginRecord extends PluginUpstream {
  platformLimitations?: PluginPlatformLimitation[];
  id: string;
  name: string;
  version?: string;
  description?: string;
  author?: string;
  license?: string;
  source?: "BUNDLED" | "LOCAL";
  state: string;
  enabled?: boolean;
  error?: string;
  capabilities?: string[];
  privilegedCapabilities?: string[];
  declaredCapabilities?: string[];
  slots?: string[];
  hostVersions?: string[];
  compatible?: boolean;
  hasSettings?: boolean;
  apiVersion?: number;
  official?: boolean;
  hasNotice?: boolean;
  category?: string;
  entryHint?: string;
  upstream?: string;
  contributes?: PluginContributes;
  activationEvents?: PluginActivationEvent[];
  revision?: number;
  installedAt?: string;
  updatedAt?: string;
  /** Only present in the enable response: the renderer identity token. */
  token?: string;
  /**
   * A bundled plugin the user uninstalled. It is listed only so the page can
   * offer to restore the embedded copy; it has no files, no capabilities and is
   * never running.
   */
  restorable?: boolean;
}

/** A validated package, before the user grants anything. Mirrors plugins.PackagePreview. */
export interface PluginPreview extends PluginUpstream {
  platformLimitations?: PluginPlatformLimitation[];
  packageDigest: string;
  id: string;
  name: string;
  version: string;
  description?: string;
  author?: string;
  license?: string;
  hostVersions: string[];
  capabilities: string[];
  privilegedCapabilities?: string[];
  apiVersion: number;
  hasNotice?: boolean;
  compatible: boolean;
  installed: boolean;
  source: string;
  upstream?: string;
}

export interface PluginLegal extends Required<PluginUpstream> {
  id: string;
  license: string;
  licenseText: string;
  licenseTruncated: boolean;
  noticeFile: string;
  noticeText: string;
  noticeTruncated: boolean;
}

export interface PluginActivity {
  id: number;
  pluginId: string;
  kind: string;
  detail: string;
  at: string;
}

export interface PluginList {
  items: PluginRecord[];
  platformLimitations?: PluginPlatformLimitation[] | null;
  total: number;
  safeMode: boolean;
  hostVersion?: string;
  apiVersion?: number;
}

export interface PluginUpdateItem {
  pluginId: string;
  name?: string;
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  canApply: boolean;
  cannotApplyReason?: string;
  needsConsent: boolean;
  addedCapabilities?: string[];
  addedPrivileged?: string[];
  archiveBytes?: number;
  publishedAt?: string;
  releaseNotes?: string;
  minCoreVersion?: string;
  hostCompatible: boolean;
  installed?: boolean;
  installAvailable?: boolean;
  description?: string;
  capabilities?: string[];
  apiVersion?: number;
  category?: string;
  entryHint?: string;
  defaultInstalled?: boolean;
}

export interface PluginUpdateStatus {
  state: "idle" | "checking" | "ready" | "error";
  checkedAt?: string;
  source?: string;
  error?: string;
  availableCount: number;
  items: Record<string, PluginUpdateItem>;
}

export interface PluginUpdateRequest {
  expectedVersion?: string;
  confirmCapabilities?: boolean;
  confirmPrivileged?: boolean;
}

export type HostUISource = "embedded" | "hot-update" | "external" | (string & {});

export interface HostUIStatus {
  source: HostUISource;
  activeVersion?: string;
  activeDigest: string;
  fallbackReason?: string;
  latestVersion?: string;
  minCoreVersion?: string;
  coreCompatible: boolean;
  updateAvailable: boolean;
  archiveBytes?: number;
  publishedAt?: string;
  releaseNotes?: string;
  checkedAt?: string;
  checkSource?: string;
  error?: string;
}

export function isHostUIHotUpdate(status: Pick<HostUIStatus, "source"> | null | undefined): boolean {
  return status?.source === "hot-update" || status?.source === "external";
}

export interface HostUIDisplaySummary {
  isHotUpdate: boolean;
  digestPrefix: string;
  label: string;
  showResetButton: boolean;
  resetButtonLabel: string;
}

export function describeHostUIStatus(status: HostUIStatus): HostUIDisplaySummary {
  const isHotUpdate = isHostUIHotUpdate(status);
  const digestPrefix = status.activeDigest ? status.activeDigest.slice(0, 12) : "";
  const label = isHotUpdate
    ? `热更包 v${status.activeVersion || "未知"}${digestPrefix ? ` · ${digestPrefix}` : ""}`
    : `核心内嵌版${digestPrefix ? ` · ${digestPrefix}` : ""}`;
  return {
    isHotUpdate,
    digestPrefix,
    label,
    showResetButton: isHotUpdate,
    resetButtonLabel: "重置回内嵌版",
  };
}

export interface PluginDevWatchState {
  pluginId: string;
  sourceDir: string;
  startedAt: string;
  lastChange?: string;
  lastError?: string;
}

/** Mirrors kctmigration.Report: the handover state, with no secret in it. */
export interface KctMigrationReport {
  pluginId: string;
  label: string;
  dataDir: string;
  detected: boolean;
  plistPresent: boolean;
  dataDirPresent: boolean;
  migrated: boolean;
  needsConfirmation: boolean;
  settings: Record<string, string>;
  migratedAt?: string;
  detail?: string;
}

/** Mirrors kctmigration.Result. */
export interface KctMigrationResult {
  report: KctMigrationReport;
  stoppedLoader: boolean;
  disabledPlist: boolean;
  migratedKeys: string[];
  alreadyMigrated: boolean;
  message: string;
}

/** Mirrors monitormigration.Report: the handover state, with no secret in it. */
export interface MonitorMigrationReport {
  pluginId: string;
  distDir: string;
  payloadDir: string;
  backupPath: string;
  detected: boolean;
  payloadPresent: boolean;
  indexPatched: boolean;
  backupPresent: boolean;
  migrated: boolean;
  needsConfirmation: boolean;
  migratedAt?: string;
  detail?: string;
}

/** Mirrors monitormigration.Result. */
export interface MonitorMigrationResult {
  report: MonitorMigrationReport;
  restoredIndex: boolean;
  removedPayload: boolean;
  alreadyMigrated: boolean;
  message: string;
}

export interface ChatSource {
  id: string;
  name: string;
  url: string;
  adapterStatus?: string;
}

export interface ChatMessage {
  id: string;
  role: string;
  text: string;
  at: string;
}

export interface ChatThread {
  id: string;
  title: string;
  sourceId: string;
  model?: string;
  messages?: ChatMessage[];
  mode?: string;
}

export interface UsageFilters {
  projectId?: string;
  sessionId?: string;
  agentId?: string;
  model?: string;
  from?: string;
  to?: string;
}

const API_BASE = "/enhance/v1";
const REQUEST_TIMEOUT_MS = 20_000;
const DEFAULT_LIMIT = 100;

let sessionToken: string | null = null;
let sessionExpiresAt: string | null = null;
let sessionPermissions: string[] = [];
let authStatus: AuthSnapshot["status"] = "unpaired";
let authMessage: string | null = null;
const authListeners = new Set<() => void>();

let authSnapshot: AuthSnapshot = { status: "unpaired", permissions: [], expiresAt: null, message: null };

function publishAuth(): void {
  authSnapshot = {
    status: authStatus,
    permissions: [...sessionPermissions],
    expiresAt: sessionExpiresAt,
    message: authMessage,
  };
  for (const listener of authListeners) listener();
}

export function subscribeAuth(listener: () => void): () => void {
  authListeners.add(listener);
  return () => authListeners.delete(listener);
}

export function authSnapshotValue(): AuthSnapshot {
  return authSnapshot;
}

export function hasPermission(permission: string): boolean {
  return sessionPermissions.includes(permission);
}


export function clearSession(message: string | null = null): void {
  coreTransport = null;
  sessionToken = null;
  sessionPermissions = [];
  sessionExpiresAt = null;
  authStatus = "unpaired";
  authMessage = message;
  publishAuth();
}

export function consumePairingFragment(): string | null {
  if (typeof window === "undefined") return null;
  const hash = window.location.hash;
  if (!hash.startsWith("#pair=")) return null;
  const raw = hash.slice("#pair=".length);
  const clean = window.location.pathname + window.location.search;
  window.history.replaceState(null, "", clean);
  try {
    const value = decodeURIComponent(raw).trim();
    return value.length > 0 ? value : null;
  } catch {
    return null;
  }
}

export async function pair(pairingToken: string): Promise<PairResult> {
  const token = pairingToken.trim();
  if (!token) throw new ApiError(400, "PAIRING_EMPTY", "请输入配对凭据");
  authStatus = "pairing";
  authMessage = null;
  publishAuth();
  try {
    const result = await request<PairResult>("/pair", {
      method: "POST",
      body: { pairingToken: token },
      anonymous: true,
    });
    if (!result.sessionToken) throw new ApiError(500, "PAIRING_INVALID", "核心返回了空会话凭据");
    sessionToken = result.sessionToken;
    sessionPermissions = Array.isArray(result.permissions) ? result.permissions : [];
    sessionExpiresAt = result.expiresAt ?? null;
    authStatus = "paired";
    authMessage = null;
    publishAuth();
    return result;
  } catch (error) {
    sessionToken = null;
    sessionPermissions = [];
    sessionExpiresAt = null;
    authStatus = "unpaired";
    authMessage = error instanceof Error ? error.message : "配对失败";
    publishAuth();
    throw error;
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown;
  query?: Record<string, string | number | undefined | null>;
  headers?: Record<string, string>;
  anonymous?: boolean;
  signal?: AbortSignal;
}

function buildQuery(query: Record<string, string | number | undefined | null> | undefined): string {
  if (!query) return "";
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

function friendlyNetworkMessage(error: unknown): string {
  if (error instanceof DOMException && error.name === "AbortError") {
    return "请求超时。请确认本地核心仍在运行，然后重试。";
  }
  return "无法连接本地核心服务。请确认增强程序已启动，并保持同一地址访问。";
}

async function parseError(response: Response): Promise<ApiError> {
  let code = `HTTP_${response.status}`;
  let message = response.statusText || "请求失败";
  let plugin: PluginRecord | undefined;
  try {
    const data = (await response.json()) as Partial<ApiErrorBody> & { plugin?: PluginRecord };
    if (data?.error?.code) code = data.error.code;
    if (data?.error?.message) message = data.error.message;
    if (data?.plugin && typeof data.plugin === "object") plugin = data.plugin;
    if (data?.error === null || data?.error === undefined) {
      const anyBody = data as { code?: unknown; message?: unknown };
      if (typeof anyBody.code === "string") code = anyBody.code;
      if (typeof anyBody.message === "string") message = anyBody.message;
    }
  } catch {
    // 非 JSON 错误体保留状态码与通用说明
  }
  return new ApiError(response.status, code, message, plugin);
}

export type CoreTransport = (path: string, init: RequestInit) => Promise<Response>;
let coreTransport: CoreTransport | null = null;
export function connectHostTransport(transport: CoreTransport | null, permissions: string[] = []) {
  sessionToken = null;
  coreTransport = transport;
  sessionExpiresAt = null;
  authMessage = null;
  sessionPermissions = permissions;
  authStatus = transport ? "paired" : "unpaired";
  publishAuth();
}
export async function coreRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  return request<T>(path, options);
}
async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, query, headers: extraHeaders, anonymous = false, signal } = options;
  if (!anonymous && !sessionToken && !coreTransport) {
    throw new ApiError(401, "AUTH_REQUIRED", "尚未连接本地核心，请先完成配对");
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const abortFromCaller = () => controller.abort();
  signal?.addEventListener("abort", abortFromCaller, { once: true });
  try {
    const headers: Record<string, string> = { Accept: "application/json", ...extraHeaders };
    if (body !== undefined || method !== "GET") headers["Content-Type"] = "application/json";
    if (!anonymous && sessionToken) headers.Authorization = `Bearer ${sessionToken}`;
    let response: Response;
    try {
      response = await (coreTransport ?? fetch)(`${API_BASE}${path}${buildQuery(query)}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
      });
    } catch (error) {
      // A host bridge failure already carries the transport's own code (for
      // example BRIDGE_SESSION_EXPIRED); flattening it into NETWORK would hide
      // the reconnect hint the surfaces show for a rotated credential.
      const candidate = error as { code?: unknown; status?: unknown; message?: unknown } | null | undefined;
      if (candidate && typeof candidate === "object" && typeof candidate.code === "string" && candidate.code) {
        const status = typeof candidate.status === "number" ? candidate.status : 0;
        const message = typeof candidate.message === "string" && candidate.message
          ? candidate.message
          : friendlyNetworkMessage(error);
        throw new ApiError(status, candidate.code, message);
      }
      throw new ApiError(0, "NETWORK", friendlyNetworkMessage(error));
    }
    if (!response.ok) {
      const apiError = await parseError(response);
      if (apiError.status === 401 && !anonymous) {
        // In host bridge mode the transport belongs to the official host, not to
        // this page's pairing session. Clearing it would drop every later request
        // the whole surface still needs; only the standalone browser token is
        // cleared here.
        if (coreTransport === null) {
          clearSession("会话已过期或未获授权，请重新配对。凭证只保存在当前页面内存中。");
        }
      }
      throw apiError;
    }
    if (response.status === 204) return undefined as T;
    const text = await response.text();
    if (!text) return undefined as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new ApiError(502, "INVALID_RESPONSE", "核心返回了无法解析的响应。请检查版本是否匹配。");
    }
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abortFromCaller);
  }
}

function asList<T>(value: unknown): ApiList<T> {
  if (Array.isArray(value)) return { items: value as T[], total: value.length };
  if (value && typeof value === "object") {
    const record = value as { items?: unknown; total?: unknown };
    if (Array.isArray(record.items)) {
      return {
        items: record.items as T[],
        total: typeof record.total === "number" ? record.total : record.items.length,
      };
    }
  }
  return { items: [], total: 0 };
}

function pageQuery(offset = 0, limit = DEFAULT_LIMIT): Record<string, number> {
  return { offset, limit };
}


function installPlugin(root: string, packageDigest: string, capabilities: string[], confirmPrivileged?: boolean) {
  return request<PluginRecord>("/plugins/install", { method: "POST", body: { root, packageDigest, capabilities, confirmPrivileged } });
}

export function installOfficialPlugin(id: string, body?: PluginUpdateRequest): Promise<PluginRecord> {
  return request<PluginRecord>(`/plugins/${encodeURIComponent(id)}/install-official`, {
    method: "POST",
    body: body ?? {},
  });
}

async function desktopAction<T>(action: string, body: unknown = {}): Promise<T> {
  const result = await request<{ value: T }>(`/desktop/actions/${encodeURIComponent(action)}`, {
    method: "POST",
    body,
  });
  return result.value;
}

export function hostUIStatus(): Promise<HostUIStatus> {
  return desktopAction<HostUIStatus>("hostui.status");
}

export function checkHostUI(): Promise<HostUIStatus> {
  return desktopAction<HostUIStatus>("hostui.check");
}

export function applyHostUI(): Promise<HostUIStatus> {
  return desktopAction<HostUIStatus>("hostui.apply");
}

export function resetHostUI(): Promise<HostUIStatus> {
  return desktopAction<HostUIStatus>("hostui.reset");
}

export const devWatch = {
  list: async () => asList<PluginDevWatchState>(await request<unknown>("/plugins/dev-watch")),
  start: (id: string, sourceDir: string) =>
    request<PluginDevWatchState>(`/plugins/${encodeURIComponent(id)}/dev-watch`, {
      method: "POST",
      body: { sourceDir },
    }),
  stop: (id: string) =>
    request<PluginDevWatchState>(`/plugins/${encodeURIComponent(id)}/dev-watch`, {
      method: "DELETE",
    }),
};

export const api = {
  pair,
  installPlugin,
  installOfficialPlugin,
  hostUIStatus,
  checkHostUI,
  applyHostUI,
  resetHostUI,
  hostUI: {
    status: hostUIStatus,
    check: checkHostUI,
    apply: applyHostUI,
    reset: resetHostUI,
  },
  devWatch,
  pluginLegal: (id: string) => request<PluginLegal>(`/plugins/${encodeURIComponent(id)}/legal`),
  auth: {
    snapshot: authSnapshotValue,
    subscribe: subscribeAuth,
    clear: clearSession,
    hasPermission,
  },
  health: () => request<Health>("/health"),
  settings: {
    get: () => request<Settings>("/settings"),
    put: (settings: Settings) => request<Settings>("/settings", { method: "PUT", body: settings }),
  },
  gateways: async () => asList<Gateway>(await request<unknown>("/gateways")),
  usage: {
    list: async (filters: UsageFilters = {}, offset = 0, limit = DEFAULT_LIMIT) =>
      asList<UsageEvent>(
        await request<unknown>("/usage", {
          query: { ...filters, ...pageQuery(offset, limit) },
        }),
      ),
    add: (events: UsageEvent[]) =>
      request<{ added: number; duplicates: number; updated: number; unresolved: number }>("/usage", {
        method: "POST",
        body: { events },
      }),
    summary: (filters: UsageFilters = {}) =>
      request<UsageSummary>("/usage/summary", { query: { ...filters } }),
    quotas: async () => {
      const value = await request<unknown>("/quotas");
      const base = asList<QuotaSnapshot>(value);
      const ledgers =
        value && typeof value === "object" && Array.isArray((value as { ledgers?: unknown }).ledgers)
          ? ((value as { ledgers: LedgerOverview[] }).ledgers)
          : [];
      return { ...base, ledgers };
    },
    clearDemo: () => request<{events:number;unlinked:number;quotas:number;preserved:number}>("/usage/demo/clear", {method:"POST",body:{}}),
    demo: () =>
      request<{ added: number; duplicates: number; updated: number; unresolved: number }>("/usage/demo", {
        method: "POST",
        body: {},
      }),
  },
  adapter: {
    get: () => request<AdapterStatus>("/adapter"),
    setMode: (mode: "AVAILABLE" | "UNAVAILABLE" | "CHANGED") =>
      request<AdapterStatus>("/adapter", { method: "PUT", body: { mode } }),
  },
  sessions: async () => asList<SessionReference>(await request<unknown>("/sessions")),
  plugins: {
    list: () => request<PluginList>("/plugins"),
    get: (id: string) => request<PluginRecord>(`/plugins/${encodeURIComponent(id)}`),
    enable: (id: string) => request<PluginRecord>(`/plugins/${encodeURIComponent(id)}/enable`, { method: "POST", body: {} }),
    disable: (id: string) => request<PluginRecord>(`/plugins/${encodeURIComponent(id)}/disable`, { method: "POST", body: {} }),
    uninstall: (id: string, options?: { deleteData?: boolean }) =>
      request<{ id: string; uninstalled: boolean }>(`/plugins/${encodeURIComponent(id)}/uninstall`, {
        method: "POST",
        body: options?.deleteData ? { deleteData: true } : {},
      }),
    preview: (root: string) => request<PluginPreview>("/plugins/preview", { method: "POST", body: { root } }),
    install: installPlugin,
    restore: (id: string) => request<PluginRecord>(`/plugins/${encodeURIComponent(id)}/restore`, { method: "POST", body: {} }),
    forceEnable: (id: string) =>
      request<PluginRecord>(`/plugins/${encodeURIComponent(id)}/force-enable`, { method: "POST", body: {} }),
    updates: () => request<PluginUpdateStatus>("/plugins/updates"),
    checkUpdates: () => request<PluginUpdateStatus>("/plugins/updates/check", { method: "POST", body: {} }),
    update: (id: string, body?: PluginUpdateRequest) =>
      request<PluginRecord>(`/plugins/${encodeURIComponent(id)}/update`, { method: "POST", body: body ?? {} }),
    installOfficial: installOfficialPlugin,
    devWatch,
    activity: async (id: string, before = 0) =>
      asList<PluginActivity>(await request<unknown>(`/plugins/${encodeURIComponent(id)}/activity`, { query: { before, limit: 50 } })),
    /** The standalone KCT handover. It is a core route because the adapter plugin
     * is disabled at the moment the page needs it. */
    kctMigration: () => request<KctMigrationReport>("/kct/migration"),
    confirmKctMigration: () => request<KctMigrationResult>("/kct/migration/confirm", { method: "POST", body: {} }),
    /** The standalone Monitor handover, routed through the core while the plugin is blocked. */
    monitorMigration: () => request<MonitorMigrationReport>("/plugins/monitor/migration"),
    confirmMonitorMigration: () => request<MonitorMigrationResult>("/plugins/monitor/migration/confirm", { method: "POST", body: {} }),
  },
  chat: {
    sources: async () => asList<ChatSource>(await request<unknown>("/chat/sources")),
    addSource: (body: { id: string; name: string; url: string }) =>
      request<ChatSource>("/chat/sources", { method: "POST", body }),
    threads: async (offset = 0, limit = DEFAULT_LIMIT) =>
      asList<ChatThread>(await request<unknown>("/chat/threads", { query: pageQuery(offset, limit) })),
    createThread: (body: { title: string; sourceId: string; model?: string }) =>
      request<ChatThread>("/chat/threads", { method: "POST", body }),
    thread: (id: string) => request<ChatThread>(`/chat/threads/${encodeURIComponent(id)}`),
    send: (id: string, text: string, intent = randomKey()) =>
      request<ChatThread>(`/chat/threads/${encodeURIComponent(id)}/messages`, {
        method: "POST",
        body: { text },
        headers: { "Idempotency-Key": intent },
      }),
  },
};

function randomKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

